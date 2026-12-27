// app/lib/search-widen-chain-server.ts（サーバー専用・DB。画面側から import しない）
// 「まずピンポイント → 足りなければ広げて（1回だけ）」の決まり（search-widen-chain.ts の decideWiden）を DB の値で回し、
//   広げる時は web_brain のコマンド（is_wide:true・payload.chain）を1つ積む。ブレインの PC が拾って広げて検索する（拡張の変更なし）。
// 呼ぶ所（どれも同じ関数・同じお客様×サイトで冪等＝2つ目は already_chained／queued で止まる）:
//   ① まとめ（pickup-complete-server.finishCompleteGroup の最後）… 物件が届いた回。判定・画像の読み取りの後の「通す」で数える
//   ② 検索の点検の finished（/api/search-audits）… 送れる物件が0件の回（物件が届かない＝まとめが来ない）
//   ③ Cron（/api/cron/pickup-auto-complete・2分おき）… ②の取りこぼし（全部送付済みで行が作られなかった回・点検が遅れて閉じた回）
// 止める: 環境変数 SEARCH_WIDEN_CHAIN=off（決めるだけで積まない＝ログに残る）
// 2026-09-27 竹内「まずピンポイント検索して、なければ広げて検索する形（おススメの物件や新着物件がなければ）」
import { supabase } from "@/app/lib/supabase-server";
import { listingDealStatus } from "@/app/lib/listing-deal-status";
import {
  decideWiden, commandSiteOf, pickupSiteOf, pinpointSession, LOOKBACK_MS, ROWS_WAIT_MS, CUMULATIVE_LOOKBACK_DAYS,
  type AuditLite, type PickupLite, type ChainCommandLite, type WidenDecision, type DecideInput,
} from "@/app/lib/search-widen-chain";
import { searchNextStepOn } from "@/app/lib/search-next-step";
import { WEB_BRAIN_SOURCE } from "@/app/lib/web-brain-search";
import { CHAIN_PICKER_AIX_OR_BRAIN } from "@/app/lib/automation-sources";
import { mayEnqueueAutomation } from "@/app/lib/automation-pause-gate";
import { planOfPayload } from "@/app/lib/auto-search-plan";
import { firstProposalAtFor } from "@/app/lib/auto-search-plan-server";

export type ChainTrigger = "complete" | "audit" | "sweep";
export type ChainResult = { site: string; decision: WidenDecision; commandId: string | null; error: string | null; dry: boolean };

export const AUDIT_COLS = "run_id, created_at, finished_at, status, site, mode, trigger, is_wide, pass, command_id, result, customer_snapshot, intended, ext_version, error, error_kind";

export function widenChainEnabled(): boolean {
  return process.env.SEARCH_WIDEN_CHAIN !== "off";
}
/** 2026-09-30 v2.5.44 送った後の累計の線（off で今までの「1回ごとに0件なら」） */
export function widenCumulativeEnabled(): boolean {
  return process.env.SEARCH_WIDEN_CUMULATIVE !== "off";
}

/** web_brain のコマンドのうち、そのお客様の物（直近 LOOKBACK＋6時間・累計の線の時は7日） */
async function loadCommands(pcid: string, nowMs: number, cumulative = false): Promise<ChainCommandLite[]> {
  const since = new Date(nowMs - (cumulative ? CUMULATIVE_LOOKBACK_DAYS * 86400_000 : LOOKBACK_MS + 6 * 3600_000)).toISOString();
  const { data, error } = await supabase.from("automation_commands")
    .select("id, created_at, status, sites, customer_ids, payload")
    .contains("customer_ids", [pcid]).eq("payload->>source", WEB_BRAIN_SOURCE).gte("created_at", since)
    .order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(`コマンドを読めない: ${error.message}`);
  return (data ?? []) as ChainCommandLite[];
}

/** 広げるかを決める材料（DB から読んだ物・decideWiden の入力の site・nowMs 以外）＋ピンポイントの回を積んだ命令の出どころ */
export type WidenInputLoaded = Omit<DecideInput, "site" | "nowMs"> & { origin: { source: string | null; state: string | null; widenChain: boolean | null } };

/**
 * そのお客様×サイトの広げての材料を読む（maybeChainWiden と次の検索を決める所 search-next-step-server の共通・2026-12-27 統括役が切り出した。中身は今まで通り）。
 *   読めない時は投げる（呼ぶ側が拾う）
 */
export async function loadWidenInput(propertyCustomerId: string, siteIn: string, nowMs: number, opts: { fromAuditFinish?: boolean } = {}): Promise<WidenInputLoaded> {
  const site = pickupSiteOf(siteIn) ?? String(siteIn);
  const since = new Date(nowMs - LOOKBACK_MS).toISOString();
  // 2026-09-30 v2.5.44 累計の線は7日分の回・行・広げてを見る（決まりの中の1回分の判定は今まで通り3時間で切る）
  const cumulative = widenCumulativeEnabled();
  const histSince = cumulative ? new Date(nowMs - CUMULATIVE_LOOKBACK_DAYS * 86400_000).toISOString() : since;
  const [au, pk, cmds, firstProposalAt] = await Promise.all([
    supabase.from("search_audits").select(AUDIT_COLS).eq("property_customer_id", propertyCustomerId).gte("created_at", histSince).order("created_at", { ascending: false }).limit(cumulative ? 200 : 40),
    supabase.from("property_pickups").select("id, created_at, site, verdict, search_mode, complete_group_id, terms").eq("property_customer_id", propertyCustomerId).gte("created_at", histSince).order("created_at", { ascending: false }).limit(cumulative ? 2000 : 500),
    loadCommands(propertyCustomerId, nowMs, cumulative),
    // 新規か送った後かは実際にお客様へ届けた送付で（読めない時は undefined＝今までの写し）
    firstProposalAtFor(supabase, propertyCustomerId),
  ]);
  if (au.error) throw new Error(`検索の点検を読めない: ${au.error.message}`);
  if (pk.error) throw new Error(`売上サポを読めない: ${pk.error.message}`);
  const audits = (au.data ?? []) as AuditLite[];
  // 写し（customer_snapshot）が無い回の予備: その回より前の送付の記録の件数
  let sentBefore: number | null = null;
  const first = audits.filter((a) => pickupSiteOf(a.site) === site && a.created_at >= since).slice(-1)[0];
  if (first && !first.customer_snapshot) {
    const { count } = await supabase.from("sent_properties").select("id", { count: "exact", head: true })
      .eq("property_customer_id", propertyCustomerId).lt("sent_at", first.created_at);
    sentBefore = count ?? null;
  }
  // 2026-09-29 見張り: 条件が入り切っていない・0件の疑いの印の付いた回（読めない時は []＝今まで通り）
  const watchBlocked = await import("@/app/lib/screen-watch-server").then((m) => m.watchBlockedRunIds(propertyCustomerId, site, since)).catch(() => [] as string[]);
  // 2026-09-30 v2.5.44 ピンポイントの回を積んだ命令（自動便か・その人の計画の状態）
  const origin = await originOf(audits, site, propertyCustomerId, nowMs);
  return {
    // 2026-10-01 資料の現況が商談中・審査中の行に印（送れないので「通す」の数に入れない・チンシャンの通す1件は商談中だった）
    audits, rows: ((pk.data ?? []) as Array<PickupLite & { terms?: { evidence?: { moveIn?: string | null } | null } | null }>)
      .map(({ terms, ...r }) => ({ ...r, deal: listingDealStatus({ evidenceMoveIn: terms?.evidence?.moveIn ?? null }) != null })),
    commands: cmds,
    sentBeforeSession: sentBefore, fromAuditFinish: !!opts.fromAuditFinish, watchBlocked,
    firstProposalAt, originState: origin.state, originWidenChain: origin.widenChain, cumulative,
    origin,
  };
}

/**
 * そのお客様×サイトで、ピンポイントの回が足りなければ広げてを積む。失敗しても投げない。
 * site は売上サポ・検索の点検の呼び名（realpro / itandi）でもコマンドの呼び名（realnetpro）でもよい
 */
export async function maybeChainWiden(input: { propertyCustomerId: string; site: string; trigger: ChainTrigger; nowMs?: number }): Promise<ChainResult> {
  const nowMs = input.nowMs ?? Date.now();
  const site = pickupSiteOf(input.site) ?? String(input.site);
  const dry = !widenChainEnabled();
  const out: ChainResult = { site, decision: { action: "skip", reason: "init" }, commandId: null, error: null, dry };
  try {
    if (!commandSiteOf(site)) { out.decision = { action: "skip", reason: "site" }; return out; }
    const { origin, ...material } = await loadWidenInput(input.propertyCustomerId, site, nowMs, { fromAuditFinish: input.trigger === "audit" });
    const decision = decideWiden({
      ...material, site, nowMs,
      // 2026-12-27 統括役（SEARCH_NEXT_STEP）: スイッチが on の間、次の検索を決める所に従った回（印 next_step）は別の命令の広げてを積まない（同じ PC が順に広げる）。
      //   off（既定）の間は今まで通り（印があっても積む＝拡張を戻した時も広げてが抜けない）
      mayDecideOwnedRuns: !searchNextStepOn(),
    });
    out.decision = decision;
    if (decision.action !== "widen" || dry) return out;
    // 積む（AIXツールの一括検索と同じ形）。更新日はピンポイントの回と同じ値（decision.chain.rp_update_days・sessionRpUpdateDays）
    const rp = decision.chain.rp_update_days;
    const row = {
      command_type: "batch_property_search",
      customer_ids: [input.propertyCustomerId],
      sites: [commandSiteOf(site)],
      // 2026-09-29 v2.5.41 更新日はピンポイントの回と同じ値を「決めた値」として渡す（拡張は update_days_plan を popup の経路でも使う）
      // 2026-09-30 v2.5.44 並び（新規＝ad・送った後＝updated）とページの上限を上にも載せる。自動便から続いた広げては AIX モードの PC も拾える印
      payload: { source: WEB_BRAIN_SOURCE, is_wide: true, rp_update_days: rp, chain: decision.chain,
        sort: decision.chain.sort, max_pages: decision.chain.max_pages,
        ...(origin.source === "auto_schedule" ? { chain_picker: CHAIN_PICKER_AIX_OR_BRAIN, chain_origin: "auto_schedule" } : {}),
        update_days_plan: { v: 1, by_customer: { [input.propertyCustomerId]: { days: rp, base_days: rp, gap_hours: null, last_search_at: null, widened: false } } } },
      status: "pending",
    };
    // 2026-11-10 止めの印（automation_settings.paused）の間は積まない（記録だけ）
    if (!(await mayEnqueueAutomation(supabase, { by: "search-widen-chain", customerId: input.propertyCustomerId, sites: row.sites, source: WEB_BRAIN_SOURCE, note: decision.chain.kind }))) {
      out.decision = { action: "skip", reason: "paused" };
      return out;
    }
    const { data: ins, error } = await supabase.from("automation_commands").insert(row).select("id").single();
    if (error) throw new Error(`コマンドを積めない: ${error.message}`);
    out.commandId = (ins as { id: string } | null)?.id ?? null;
    return out;
  } catch (e) {
    out.error = e instanceof Error ? e.message : String(e);
    return out;
  } finally {
    // 見回り（sweep）の「足りている」は2分おきに何度も出るので書かない
    if (out.decision.action === "widen" || (out.decision.action === "enough" && input.trigger !== "sweep") || out.error) {
      console.log(JSON.stringify({ tag: "search-widen-chain", trigger: input.trigger, customer: input.propertyCustomerId.slice(0, 8), site, action: out.decision.action, reason: out.decision.reason, command: out.commandId, dry, error: out.error,
        ...(out.decision.action === "widen" ? { kind: out.decision.chain.kind, pass: out.decision.chain.pass_count, threshold: out.decision.chain.threshold } : out.decision.action === "enough" ? { kind: out.decision.kind, pass: out.decision.passCount } : {}) }));
    }
  }
}

/**
 * そのお客様×サイトの一番新しいピンポイントの回（3時間以内）を積んだ命令の出どころと計画の状態。読めない時は両方 null（今まで通り）
 */
async function originOf(audits: ReadonlyArray<AuditLite>, site: string, pcid: string, nowMs: number): Promise<{ source: string | null; state: string | null; widenChain: boolean | null }> {
  const none = { source: null, state: null, widenChain: null };
  try {
    const sess = pinpointSession(audits, site, nowMs);
    const ids = [...new Set((sess?.runs ?? []).map((r) => r.command_id).filter((x): x is string => !!x))];
    if (!ids.length) return none;
    const { data, error } = await supabase.from("automation_commands").select("id, created_at, payload").in("id", ids);
    if (error || !data?.length) return none;
    const newest = (data as Array<{ created_at: string; payload: Record<string, unknown> | null }>).sort((a, z) => z.created_at.localeCompare(a.created_at))[0];
    const src = typeof newest.payload?.source === "string" ? (newest.payload.source as string) : null;
    const plan = planOfPayload(newest.payload, pcid);
    // 2026-09-30 午後の便の計画は widen_chain=false（自動の広げてを積まない）
    return { source: src, state: plan?.state ?? null, widenChain: typeof plan?.widen_chain === "boolean" ? plan.widen_chain : null };
  } catch { return none; }
}

/** まとめの行のサイトごとに決める（finishCompleteGroup の最後） */
export async function chainAfterComplete(propertyCustomerId: string, sites: ReadonlyArray<string | null>): Promise<ChainResult[]> {
  const uniq = [...new Set(sites.map((s) => pickupSiteOf(s)).filter((s): s is "realpro" | "itandi" => s === "realpro" || s === "itandi"))];
  const out: ChainResult[] = [];
  for (const s of uniq) out.push(await maybeChainWiden({ propertyCustomerId, site: s, trigger: "complete" }));
  return out;
}

/**
 * Cron: 終わったピンポイントの回（ブレイン・スタッフ以外・リアプロ／itandi）で、まだ決まっていないお客様×サイトを拾う。
 *   物件が届いた回はまとめ（①）が決めるので、ここでは「行が届かない回」の取りこぼしを拾うだけ（decideWiden が not_complete で待つ）
 */
export async function sweepWidenChains(opts: { nowMs?: number; limit?: number } = {}): Promise<{ checked: number; widened: number; errors: number }> {
  const nowMs = opts.nowMs ?? Date.now();
  const res = { checked: 0, widened: 0, errors: 0 };
  try {
    const { data, error } = await supabase.from("search_audits")
      .select("property_customer_id, site, created_at")
      .eq("status", "finished").eq("is_wide", false).neq("mode", "brain_staff").in("site", ["realpro", "itandi"])
      // 行が届くのを待つ長さ（ROWS_WAIT_MS＝8分）を過ぎた回だけ・その後 8分の間（2分おきに4回）見る＝同じ回を何度も読まない
      .gte("finished_at", new Date(nowMs - ROWS_WAIT_MS - 8 * 60_000).toISOString()).lte("finished_at", new Date(nowMs - ROWS_WAIT_MS).toISOString())
      .order("finished_at", { ascending: false }).limit(60);
    if (error) { console.warn("[search-widen-chain] Cron の読み取りに失敗:", error.message); res.errors++; return res; }
    const keys = new Map<string, { pcid: string; site: string }>();
    for (const r of (data ?? []) as Array<{ property_customer_id: string | null; site: string | null }>) {
      if (!r.property_customer_id || !r.site) continue;
      keys.set(`${r.property_customer_id}::${r.site}`, { pcid: r.property_customer_id, site: r.site });
    }
    for (const k of [...keys.values()].slice(0, opts.limit ?? 10)) {
      const r = await maybeChainWiden({ propertyCustomerId: k.pcid, site: k.site, trigger: "sweep", nowMs });
      res.checked++;
      if (r.commandId) res.widened++;
      if (r.error) res.errors++;
    }
  } catch (e) {
    console.warn("[search-widen-chain] Cron の例外:", e instanceof Error ? e.message : String(e));
    res.errors++;
  }
  return res;
}
