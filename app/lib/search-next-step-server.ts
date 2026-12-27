// app/lib/search-next-step-server.ts（サーバー専用・DB を読むだけ・書かない）— 次の検索を決める所の DB の口（SEARCH_NEXT_STEP・既定 off・2026-12-27 統括役）
//   決め方（純関数）は search-next-step.ts。ここは行（第一希望・第二希望）・この回のまとまりの点検・広げての材料を読んで渡すだけ。
//   拡張（AIX（自動）／AIX（選択））が1人の各手の後に GET /api/property-search-next で聞き、返った手を同じ PC で回す。
//   スイッチ off の時は enabled:false だけ返す（拡張は今まで通り・点検に印を書かない）。
import { supabase } from "@/app/lib/supabase-server";
import { loadWidenInput, AUDIT_COLS } from "@/app/lib/search-widen-chain-server";
import {
  decideNextSearch, neededWidenMaterials, searchNextStepOn, nextSiteOf, NEXT_STEP_VERSION,
  type NextInput, type NextResult, type NextSite, type PrefSide, type CycleTarget,
} from "@/app/lib/search-next-step";
import { SECOND_PREF_LABEL, FIRST_PREF_LABEL, ACTIVE_SEARCH_STATUSES, effectiveSecondPrefStatus } from "@/app/lib/second-pref-view";
import { secondPrefChildOn } from "@/app/lib/second-pref-child";
import { planOfPayload } from "@/app/lib/auto-search-plan";
import { firstProposalAtFor } from "@/app/lib/auto-search-plan-server";
import type { AuditLite } from "@/app/lib/search-widen-chain";

/** この回のまとまりの点検を見る長さ（1回の自動便は長くても数時間） */
export const CYCLE_LOOKBACK_MS = 12 * 3600_000;
/** 広げての材料を読み直す回数の上限（第一希望 → 第二希望で2回・余裕を見て4回） */
const MATERIAL_ROUNDS = 4;

/** press＝選択の時にスタッフが押したモード（ピンポイント／広げて・竹内さん 12/27 KB e31fe3b1）。自動では見ない */
export type NextQuery = { customerId: string; cycle: string; mode: "auto" | "select"; sites: ReadonlyArray<string>; commandId?: string | null; press?: "pinpoint" | "wide"; nowMs?: number };
export type NextResponse =
  | { ok: true; enabled: false; version: number }
  | ({ ok: true; enabled: true; version: number; target_label: string | null; cycle: { id: string; first_id: string | null; second_id: string | null; command_id: string | null } } & NextResult)
  | { ok: false; enabled: true; version: number; error: string };

type CustRow = { id: string; status: string | null; parent_customer_id: string | null; profile_label: string | null; hold?: string | null };
const CUST_COLS = "id, status, parent_customer_id, profile_label, hold:condition_tiers->second_pref->>hold";

/** 第一希望と第二希望の行（第二希望の行は SECOND_PREF_CHILD の時だけ見る＝ off の間は今まで通り第一希望だけ） */
async function familyOf(customerId: string): Promise<{ first: CustRow | null; second: CustRow | null; current: PrefSide }> {
  const { data, error } = await supabase.from("property_customers").select(CUST_COLS).eq("id", customerId).maybeSingle();
  if (error) throw new Error(`お客様を読めない: ${error.message}`);
  const row = data as CustRow | null;
  if (!row) throw new Error("お客様が見つからない");
  const childOn = secondPrefChildOn();
  if (childOn && row.profile_label === SECOND_PREF_LABEL && row.parent_customer_id) {
    const p = await supabase.from("property_customers").select(CUST_COLS).eq("id", row.parent_customer_id).maybeSingle();
    if (p.error) throw new Error(`第一希望の行を読めない: ${p.error.message}`);
    return { first: (p.data as CustRow | null) ?? null, second: row, current: "second" };
  }
  if (!childOn || row.parent_customer_id) return { first: row, second: null, current: "first" };
  const k = await supabase.from("property_customers").select(CUST_COLS).eq("parent_customer_id", row.id).eq("profile_label", SECOND_PREF_LABEL).order("created_at", { ascending: true }).limit(1);
  if (k.error) throw new Error(`第二希望の行を読めない: ${k.error.message}`);
  return { first: row, second: ((k.data ?? []) as CustRow[])[0] ?? null, current: "first" };
}

/** 第二希望の広げてで使う同じ人の状態（第一希望の行の最初のご提案・この回の命令の第一希望の計画）。読めない時は undefined／null（今まで通り） */
async function personOrigin(firstId: string, commandId: string | null): Promise<{ firstProposalAt: string | null | undefined; state: string | null; widenChain: boolean | null }> {
  const firstProposalAt = await firstProposalAtFor(supabase, firstId);
  if (!commandId) return { firstProposalAt, state: null, widenChain: null };
  const { data } = await supabase.from("automation_commands").select("id, payload").eq("id", commandId).maybeSingle();
  const plan = planOfPayload((data as { payload?: unknown } | null)?.payload ?? null, firstId);
  return { firstProposalAt, state: plan?.state ?? null, widenChain: typeof plan?.widen_chain === "boolean" ? plan.widen_chain : null };
}

export async function nextSearchFor(q: NextQuery): Promise<NextResponse> {
  const version = NEXT_STEP_VERSION;
  if (!searchNextStepOn()) return { ok: true, enabled: false, version };
  const nowMs = q.nowMs ?? Date.now();
  try {
    const fam = await familyOf(q.customerId);
    const firstId = fam.first?.id ? String(fam.first.id) : null;
    const secondId = fam.second?.id ? String(fam.second.id) : null;
    const ids = [firstId, secondId].filter((x): x is string => !!x);
    const { data: au, error } = await supabase.from("search_audits").select(`${AUDIT_COLS}, property_customer_id`)
      .in("property_customer_id", ids).eq("intended->>next_cycle", q.cycle)
      .gte("created_at", new Date(nowMs - CYCLE_LOOKBACK_MS).toISOString())
      .order("created_at", { ascending: false }).limit(60);
    if (error) throw new Error(`この回の点検を読めない: ${error.message}`);
    const audits = (au ?? []) as Array<AuditLite & { property_customer_id: string | null }>;
    const auditsOf = (id: string | null) => (id ? audits.filter((a) => String(a.property_customer_id) === id) : []);
    const first: CycleTarget | null = firstId ? { id: firstId, cycleAudits: auditsOf(firstId), widen: {} } : null;
    const second: NextInput["second"] = secondId && fam.second
      ? { id: secondId, cycleAudits: auditsOf(secondId), widen: {}, hold: fam.second.hold ?? null, status: effectiveSecondPrefStatus(fam.second.status ?? null, fam.first?.status ?? null) }
      : null;
    const sites = [...new Set(q.sites.map((s) => nextSiteOf(s)).filter((s): s is NextSite => !!s))];
    const commandId = q.commandId ?? null;
    const input: NextInput = {
      mode: q.mode, cycle: q.cycle, nowMs, sites, first, second, current: fam.current, hasSecond: !!second,
      activeStatuses: ACTIVE_SEARCH_STATUSES, commandId, press: q.mode === "select" ? (q.press ?? "pinpoint") : undefined,
    };
    // 広げるかを決める材料は要る対象×サイトだけ読む（第一希望が済んでから第二希望の分が要る＝読み直す）
    let origin: Awaited<ReturnType<typeof personOrigin>> | null = null;
    for (let i = 0; i < MATERIAL_ROUNDS; i++) {
      const need = neededWidenMaterials(input);
      if (!need.length) break;
      for (const n of need) {
        const t = n.side === "first" ? first : second;
        if (!t) continue;
        const { origin: _o, ...mat } = await loadWidenInput(t.id, n.site, nowMs);
        void _o;
        if (n.side === "second" && firstId) {
          // 第二希望は同じ人（第一希望の行の最初のご提案・この回の命令の第一希望の計画で、新規か送った後か・午後の便か を決める）
          origin = origin ?? await personOrigin(firstId, commandId);
          mat.firstProposalAt = origin.firstProposalAt;
          mat.originState = origin.state ?? mat.originState ?? null;
          mat.originWidenChain = origin.widenChain ?? mat.originWidenChain ?? null;
        }
        t.widen = { ...(t.widen ?? {}), [n.site]: mat };
      }
    }
    const r = decideNextSearch(input);
    const target_label = r.side && input.hasSecond ? (r.side === "first" ? FIRST_PREF_LABEL : SECOND_PREF_LABEL) : null;
    console.log(JSON.stringify({ tag: "search-next-step", customer: q.customerId.slice(0, 8), mode: q.mode, press: input.press, step: r.step, side: r.side, sites: r.sites, reason: r.reason_code, needs_check: r.needs_check.length ? r.needs_check : undefined }));
    return { ok: true, enabled: true, version, ...r, target_label, cycle: { id: q.cycle, first_id: firstId, second_id: secondId, command_id: commandId } };
  } catch (e) {
    return { ok: false, enabled: true, version, error: e instanceof Error ? e.message : String(e) };
  }
}
