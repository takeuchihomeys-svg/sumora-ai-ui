// scripts/lib/stage-up-candidates-load.ts — 段上げの候補（app/lib/stage-up-candidates.ts）の材料を集める口（DB は rollout_overrides と ops_anomalies の rollout_down の軽い読みだけ・LLM なし）
//   単独で回す: npx tsx --env-file=.env.local scripts/lib/stage-up-candidates-load.ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { stageUpCandidates, stageUpMorningLines, ROLLBACK_LOOKBACK_DAYS, type OverrideRow, type RollbackRecord, type StageUpResult } from "../../app/lib/stage-up-candidates";
import { noCtxOfTable, noCtxVerdicts, readNoCtxSeen } from "./settings-reach";
import { loadTimeOnlyRefusal, STAGED_SWITCHES } from "../../app/lib/switch-stage";
import { stageText } from "../../app/lib/rollout";
import { shadowGateBlocks, shadowOnLost, prodBrainProviderOf, type ShadowHitRow, type ShadowOnLost, type ShadowGateOpts } from "../../app/lib/shadow-stage-gate"; // 2027-01-01 統括役（#2183）
import { fetchAllRowsResult } from "./fetch-all-rows";
import { sharedClockStageRefusal } from "../../app/lib/linkage-map";
import { clientGlobalOnlyStageRefusal } from "../../app/lib/client-stages";

/**
 * 2026-12-23 作業員W2（統括役の頼み⑤・#1481）: 毎朝の点検 settings_reach と同じ読み（コードの読み × 本番ログの印）で、段が効かない／要確認の名前と理由。
 *   読めない時（app の下が無い等）は空＝今まで通り候補に出す（止めすぎない）
 */
export function stageUpHold(rows: ReadonlyArray<OverrideRow>, root: string = process.cwd(), nowMs: number = Date.now()): Map<string, string> {
  const out = new Map<string, string>();
  // 2026-12-23 作業員W1（統括役の決め C・台帳 #1473 の続き）: 読み込み時の定数の名は表で上げない（段上げの候補・試験からの自動 on の両方がこの口を通る）
  for (const r of rows) { const why = loadTimeOnlyRefusal(r.switch_name); if (why) out.set(r.switch_name, why); }
  // 2026-12-26 作業員W1（#1830 ㋐・統括役の決め）: 共有の時計（入口の intakeDoneGet）をブレインの前で呼ぶ所のスイッチは上げない（名前は連携の地図の時計の表から）
  for (const r of rows) { if (out.has(r.switch_name)) continue; const why = sharedClockStageRefusal(r.switch_name); if (why) out.set(r.switch_name, why); }
  // 2026-12-30 統括役（#2112）: 画面が会話なしに読む名は yuma・pct にしても画面で全員 off＝段上げの候補にも試験からの自動 on にもしない
  for (const r of rows) { if (out.has(r.switch_name)) continue; const why = clientGlobalOnlyStageRefusal(r.switch_name); if (why) out.set(r.switch_name, why); }
  try {
    const v = noCtxVerdicts(noCtxOfTable(rows, root), readNoCtxSeen(root, nowMs));
    for (const x of v) if (x.verdict !== "ok" && !out.has(x.name)) out.set(x.name, `settings_reach ${x.verdict === "bad" ? "赤" : "要確認"}: ${x.why}`);
  } catch { /* 読めない時は止めない */ }
  return out;
}

/**
 * 2027-01-01 統括役（#2183・KB ef2faeff）: 本番の影の比べの採点済みの行（off_hit と on_hit の両方あり・全期間）。頁で全部読む（.limit は 1000行で静かに切れる）。
 *   読めない時は null（呼ぶ側は関所を外して今まで通り・止めすぎない）
 */
export async function loadShadowHitRows(sb: SupabaseClient): Promise<ShadowHitRow[] | null> {
  const r = await fetchAllRowsResult<ShadowHitRow>((from, to) => sb.from("shadow_brain_runs").select("switch_name,off_hit,on_hit,created_at,provider").not("off_hit", "is", null).not("on_hit", "is", null).order("created_at").range(from, to), { max: 20000, label: "shadow_brain_runs（採点済み）" });
  if (r.error) return null;
  // 2027-01-01 10時台 統括役（#2183 ②）: 影の対象の印（shadow_targets.target_mark）と、その印を持つ対象の本数を行に付ける（印が広い物は止めない）。
  //   shadow_targets は対象の表（数十行）＝軽い。読めない時は印を付けない（今まで通り）
  const marks = new Map<string, string>();
  try {
    // 2027-01-01 統括役: .limit(1000) ちょうどは 1,000行で静かに切れる形（supabase-limit-guard の赤）＝頁で読む（switch_name が鍵）
    const { data: tg, error } = await fetchAllRowsResult<{ switch_name: string | null; target_mark: string | null }>((a, b) => sb.from("shadow_targets").select("switch_name,target_mark").order("switch_name").range(a, b), { label: "stage-up（影の対象）" });
    if (!error) for (const t of (tg ?? []) as Array<{ switch_name: string | null; target_mark: string | null }>) {
      const name = String(t.switch_name ?? "").trim(), mark = String(t.target_mark ?? "").trim();
      if (name && mark) marks.set(name, mark);
    }
  } catch { /* 印なし＝今まで通り */ }
  return attachShadowMarks(r.data ?? [], marks);
}

/** 行に対象の印とその印の共有の本数を付ける（純関数・試験用に外へ） */
export function attachShadowMarks(rows: ReadonlyArray<ShadowHitRow>, markOf: ReadonlyMap<string, string>): ShadowHitRow[] {
  const shared = new Map<string, number>();
  for (const m of markOf.values()) shared.set(m, (shared.get(m) ?? 0) + 1);
  return rows.map((x) => {
    const mark = markOf.get(String(x.switch_name ?? "").trim());
    return mark ? { ...x, target_mark: mark, mark_shared_n: shared.get(mark) ?? 1 } : { ...x };
  });
}

/** 影の関所の分け方（01/01 10時台 #2183 ①）: 本番のブレインの送り先は段の表の BRAIN_PROVIDER_OPENAI の行で決める。行が無い時は分けない（コードの既定は見ない＝表を渡さない呼び方で claude と取り違えない） */
export function shadowGateOptsOf(rows: ReadonlyArray<OverrideRow>): ShadowGateOpts {
  const row = rows.find((x) => x.switch_name === "BRAIN_PROVIDER_OPENAI");
  return { prodProvider: row ? prodBrainProviderOf(String(row.stage ?? "")) : null };
}

/** 本番の段（rollout_overrides の行 → 無ければコードの既定）。env の上書きは見ない（表とコードだけ・#2183 の一覧の読み） */
export function prodStageMap(rows: ReadonlyArray<OverrideRow>): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of STAGED_SWITCHES) out.set(s.name, stageText(s.defaultStage));
  for (const r of rows) if (r.switch_name) out.set(r.switch_name, String(r.stage ?? ""));
  return out;
}

/** 影の関所の材料（段上げで上げない名前・on のまま負け）。影が読めない時は関所なし */
export function shadowGateOf(rows: ReadonlyArray<OverrideRow>, hits: ReadonlyArray<ShadowHitRow> | null, nowMs: number): { blocks: Map<string, string>; onLost: ShadowOnLost[] } {
  if (!hits) return { blocks: new Map(), onLost: [] };
  const opts = shadowGateOptsOf(rows); // 2027-01-01 10時台 統括役（#2183 ①）
  return { blocks: shadowGateBlocks(hits, nowMs, undefined, opts), onLost: shadowOnLost(hits, prodStageMap(rows), opts) };
}

export async function runStageUpCandidates(sb: SupabaseClient, nowMs: number = Date.now()): Promise<StageUpResult> {
  const since = new Date(nowMs - ROLLBACK_LOOKBACK_DAYS * 864e5).toISOString();
  const [{ data: ro, error: e1 }, { data: an, error: e2 }] = await Promise.all([
    sb.from("rollout_overrides").select("switch_name,stage,reason,set_by,updated_at").limit(3000),
    sb.from("ops_anomalies").select("first_seen_at,detail").eq("kind", "rollout_down").gte("first_seen_at", since).limit(500),
  ]);
  if (e1) throw new Error(e1.message);
  // 戻しの知らせが読めなくても、行の set_by="rollout-watch" で見分けられる（候補は出す）
  const rb: RollbackRecord[] = e2 ? [] : ((an ?? []) as Array<{ first_seen_at: string; detail: { switch?: string; from?: string; to?: string } | null }>)
    .filter((a) => a.detail?.switch)
    .map((a) => ({ switch_name: String(a.detail!.switch), at: a.first_seen_at, from: a.detail?.from ?? null, to: a.detail?.to ?? null }));
  const rows = (ro ?? []) as OverrideRow[];
  const gate = shadowGateOf(rows, await loadShadowHitRows(sb), nowMs); // 2027-01-01 統括役（#2183）
  const out = stageUpCandidates(rows, nowMs, rb, stageUpHold(rows, process.cwd(), nowMs), gate.blocks);
  out.shadowOnLost = gate.onLost;
  return out;
}

if (process.argv[1] && /stage-up-candidates-load\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  (async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    console.log(stageUpMorningLines(await runStageUpCandidates(sb), { withSql: !process.argv.includes("--no-sql") }).join("\n"));
  })().catch((e) => { console.error(e); process.exit(1); });
}
