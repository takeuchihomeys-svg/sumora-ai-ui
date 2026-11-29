// scripts/lib/count-change-days.ts — 記録・数えだけの部品を on にした日（数え方の変わり目）の表（2026-11-29 作業員A・統括役の決め）
//   記録だけの部品は試験なしで on にする（竹内さんの決まり「記録だけは試験しない」）。その代わり、on にした日の前後で見張り・毎朝の数の土台が変わるので、
//   朝の1枚に「数え方の変わり目」として出す（前の日との比べに段差が出ても、直しの効きと取り違えないため）。
//   day は本番に出る push の日（JST）。後から足す時はこの表に1行足す（純関数・DB なし）
export type CountChange = { switch: string; day: string; what: string; item: number };
export const COUNT_CHANGE_DAYS: readonly CountChange[] = [
  { switch: "WATCH_AIX_RECORD_V2", day: "2026-11-29", what: "見張りの行（staff_aix）に AIX の下の種類・状態の欄・verdict_detail.staff_aix_state", item: 245 },
  { switch: "WATCH_WRITER_DEVICE_FIRST", day: "2026-11-29", what: "見張りの書き手を端末の記録で（竹内さん本人の番の数が変わる）", item: 611 },
  { switch: "DECISION_SOURCE_UNLABELED", day: "2026-11-29", what: "AIX を名札なしで落とした番に名札（decision_source_no_aix）", item: 365 },
  { switch: "BRAIN_HEALTH_LEDGER", day: "2026-11-29", what: "朝の1枚のブレインの健康の悪い所を台帳の候補に積む", item: 817 },
  { switch: "CONDUCTOR_TODOS", day: "2026-11-29", what: "番ごとのやる事の一覧と考える力の配分（meta.conductor_todos・digest の td・tb）", item: 366 },
];
/** 今日（JST の日付）から days 日の内に on にした物 */
export function recentCountChanges(todayJst: string, days = 2, table: readonly CountChange[] = COUNT_CHANGE_DAYS): CountChange[] {
  const t = Date.parse(`${todayJst}T00:00:00+09:00`);
  return table.filter((c) => { const d = Date.parse(`${c.day}T00:00:00+09:00`); return Number.isFinite(d) && t - d >= 0 && t - d <= days * 86_400_000; });
}
