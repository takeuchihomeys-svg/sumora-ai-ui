// scripts/lib/shadow-morning.ts — 朝の段上げの1枚（scripts/audit-night-results.ts）に「影の比べ」の行を出す（純関数・2026-12-06 作業員L 2代目・統括役の決め）
//   採点の cron（/api/cron/brain-shadow-score）は呼ばない＝読むだけ。判定と文は A の brain-shadow.ts の1か所（shadowVerdictOf・shadowMorningLine）をそのまま使い、
//   cron の返りの lines と同じ文を作る（窓・数の線・Claude の確かめの文を L 側で作り直さない）。work_items の欄には書かない（関所は D が shadowVerdictOf を直接読む）
import { shadowVerdictOf, shadowMorningLine, type ShadowRunLite } from "../../app/lib/brain-shadow";

export const SHADOW_MORNING_EMPTY = "影の比べ: 記録なし";

/** rows＝shadow_brain_runs の直近7日・marked・error なしの行（cron と同じ絞り）／checks＝shadow_targets の switch_name→claude_check */
export function shadowMorningSection(rows: ReadonlyArray<ShadowRunLite>, checks: ReadonlyMap<string, string | null>, nowMs: number = Date.now()): string[] {
  const verdicts = shadowVerdictOf(rows, nowMs);
  if (!verdicts.length) return [SHADOW_MORNING_EMPTY];
  return verdicts.map((v) => shadowMorningLine(v, checks.get(v.switch_name) ?? null));
}
