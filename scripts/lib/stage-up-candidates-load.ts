// scripts/lib/stage-up-candidates-load.ts — 段上げの候補（app/lib/stage-up-candidates.ts）の材料を集める口（DB は rollout_overrides と ops_anomalies の rollout_down の軽い読みだけ・LLM なし）
//   単独で回す: npx tsx --env-file=.env.local scripts/lib/stage-up-candidates-load.ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { stageUpCandidates, stageUpMorningLines, ROLLBACK_LOOKBACK_DAYS, type OverrideRow, type RollbackRecord, type StageUpResult } from "../../app/lib/stage-up-candidates";
import { noCtxOfTable, noCtxVerdicts, readNoCtxSeen } from "./settings-reach";
import { loadTimeOnlyRefusal } from "../../app/lib/switch-stage";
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
  return stageUpCandidates(rows, nowMs, rb, stageUpHold(rows, process.cwd(), nowMs));
}

if (process.argv[1] && /stage-up-candidates-load\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  (async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    console.log(stageUpMorningLines(await runStageUpCandidates(sb), { withSql: !process.argv.includes("--no-sql") }).join("\n"));
  })().catch((e) => { console.error(e); process.exit(1); });
}
