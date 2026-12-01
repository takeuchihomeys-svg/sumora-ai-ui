// scripts/lib/owner-questions-metrics.ts — 竹内さんへの質問の閉じるの物差し（作業員D・2026-12-02・純関数・LLM/DB なし）
export type OqRow = { status: string; created_at: string; answered_at: string | null };
export function ownerQuestionMetricsOf(rows: readonly OqRow[], nowMs: number): { open: number; openOld: number; answered30: number; answerDaysMedian: number | null } {
  const open = rows.filter((r) => r.status === "open");
  const since = nowMs - 30 * 86_400_000;
  const days = rows.filter((r) => r.status === "answered" && r.answered_at && Date.parse(r.answered_at) >= since)
    .map((r) => (Date.parse(r.answered_at!) - Date.parse(r.created_at)) / 86_400_000).filter((d) => Number.isFinite(d) && d >= 0).sort((a, b) => a - b);
  const med = days.length ? (days.length % 2 ? days[days.length >> 1] : (days[days.length / 2 - 1] + days[days.length / 2]) / 2) : null;
  return { open: open.length, openOld: open.filter((r) => nowMs - Date.parse(r.created_at) > 7 * 86_400_000).length, answered30: days.length, answerDaysMedian: med == null ? null : Math.round(med * 10) / 10 };
}
