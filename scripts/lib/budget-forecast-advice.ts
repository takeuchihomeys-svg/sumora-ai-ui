// scripts/lib/budget-forecast-advice.ts — 月末の見込みが特典（枠）を越えそうな時の「線を前に動かす案」（純関数・2026-11-30 作業員A）
// 竹内さんの決め 11/30（統括役から）: 案だけ出す＝朝の1枚に1行・線（CLAUDE_SWITCH_AT_USD）は自動で動かさない。BUDGET_FORECAST_ADVICE（段階で読む・既定 off）。
//   L の #670（LLM_BUDGET_ROUTE の決め）には触らない＝見込みは朝の1枚の monthSpendLine と同じ日割り。
//   案の線: 今の線から「見込みが枠を越える分」だけ前へ（今の使用額より前には出さない）。線が未設定・見込みが枠の内なら案の線は出さない
export type ForecastAdvice = { over: boolean; proposedLineUsd: number | null; line: string | null };
const r2 = (x: number) => Math.round(x * 100) / 100;
export function budgetForecastAdvice(o: { provider: string; spendUsd: number; forecastUsd: number; creditUsd: number; lineUsd: number | null }): ForecastAdvice {
  if (!(o.creditUsd > 0) || o.forecastUsd <= o.creditUsd) return { over: false, proposedLineUsd: null, line: null };
  const head = "- 線の案（BUDGET_FORECAST_ADVICE・案だけ・線は自動では動かさない）: ";
  if (o.lineUsd == null) return { over: true, proposedLineUsd: null, line: `${head}${o.provider} の月末の見込み ${o.forecastUsd} ドルが特典 ${o.creditUsd} ドルを越える見込み・線が未設定＝先に線を決める` };
  const p = Math.max(r2(o.spendUsd), r2(o.lineUsd - (o.forecastUsd - o.creditUsd)));
  if (p >= o.lineUsd) return { over: true, proposedLineUsd: null, line: null };
  return { over: true, proposedLineUsd: p, line: `${head}${o.provider} の月末の見込み ${o.forecastUsd} ドルが特典 ${o.creditUsd} ドルを ${r2(o.forecastUsd - o.creditUsd)} ドル越える見込み（今 ${o.spendUsd} ドル）。線を ${o.lineUsd} → ${p} ドルに前へ動かす案（動かすかは人が決める）` };
}
