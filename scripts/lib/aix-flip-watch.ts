// scripts/lib/aix-flip-watch.ts — 行き過ぎの見張り（AIX の順番・台帳 #1729 A）の夜の書きの行と朝の行（純関数・LLM 0・DB なし）
//
// 2026-12-25 作業員W1（統括役 12/25「flipLine（行き過ぎの見張りの1行）は朝の頁に入れてよい。記録だけ」）:
//   前の直しが反対側へ越えていないか（9〜10月は遅れ、11月からは先へ出すぎ、という型）を、組ごとに月ごとの数で残す。
//     先へ＝ブレインは先の駅の AIX、実際は前の駅の AIX を先に押した（skip の形 skip・skip_back・skip_quiet）
//     遅れ＝ブレインは前の駅の AIX、実際は先の駅の AIX を押した（behind）
//   鎖（どこか1つが欠けると朝に出ない。試験 scripts/lib/__tests__/aix-flip-watch.test.ts が全部そろっているかを見る）:
//     夜  scripts/aix-miss-layers.ts --write が quality_daily に aix_flip:<先の駅の AIX>:<前の駅の AIX> を書く（scope all／takeuchi・晩の費用0の仕事 qualityChainNightSteps）
//     朝  scripts/lib/aix-root-block.ts の aixRootBlock が読み、aixFlipLines で行にする（self-improve の AIX のブロックの中）
//     見張りの見張り  scripts/lib/quality-chain-health.ts の NIGHT_JOBS（/^aix_flip:/）が、昨夜書いたかを見る
//   記録だけ: 判断に使わない・朝の行で赤にしない（越えたかどうかは月の数を読んで人が決める）
import { flipByMonth, type FlipRow } from "../../app/lib/aix-miss-layer";
import { AIX_BUTTON_LABELS } from "../../app/lib/aix-taxonomy";

export const FLIP_METRIC_HEAD = "aix_flip:";
/** 見張る組（先の駅の AIX, 前の駅の AIX）。#1727 で順番の外れの多い組（見積書↔物件確認した・内覧日調整↔物件確認した・待ち合わせ↔内覧日調整） */
export const FLIP_PAIRS: ReadonlyArray<readonly [ahead: string, back: string]> = [
  ["estimate_sheet", "property_check_result"],
  ["viewing_invite", "property_check_result"],
  ["meeting_place", "viewing_invite"],
];
/** 書く書き手（全部の番・竹内さんの番） */
export const FLIP_SCOPES = ["all", "takeuchi"] as const;
export type FlipScope = (typeof FLIP_SCOPES)[number];
/** 朝に出す月の数（新しい方から） */
export const FLIP_MORNING_MONTHS = 4;
export const flipMetricOf = (ahead: string, back: string): string => `${FLIP_METRIC_HEAD}${ahead}:${back}`;

export type FlipMonth = { month: string; ahead: number; lag: number };
export type FlipQualityRow = { metric: string; scope: FlipScope; value: number; n: number; detail: { months: FlipMonth[]; ahead_total: number; lag_total: number; month: string } };

/**
 * 夜の書きの行（組×書き手）。value＝その月（month＝JST の YYYY-MM）の「先へ」の数・n＝全部の月の先へ＋遅れ・detail.months＝月ごと（全部の月・古い順）。
 * 書き手の行が無い（undefined）時はその書き手を書かない。行が0本でも組の行は書く（0 の月も「書いた」と分かる）
 */
export function flipQualityRows(byScope: Partial<Record<FlipScope, readonly FlipRow[]>>, month: string): FlipQualityRow[] {
  const out: FlipQualityRow[] = [];
  for (const scope of FLIP_SCOPES) {
    const rows = byScope[scope];
    if (!rows) continue;
    for (const [ahead, back] of FLIP_PAIRS) {
      const months = flipByMonth(rows, ahead, back);
      const aheadTotal = months.reduce((a, m) => a + m.ahead, 0);
      const lagTotal = months.reduce((a, m) => a + m.lag, 0);
      out.push({ metric: flipMetricOf(ahead, back), scope, value: months.find((m) => m.month === month)?.ahead ?? 0, n: aheadTotal + lagTotal, detail: { months, ahead_total: aheadTotal, lag_total: lagTotal, month } });
    }
  }
  return out;
}

export type FlipQd = { day: string; metric: string; scope: string; value: number | null; n: number | null; detail: Record<string, unknown> | null };
const MONTH_RE = /^\d{4}-\d{2}$/;
/** detail.months を読む（形の違う物は捨てる・古い順） */
export function flipMonthsOf(detail: Record<string, unknown> | null | undefined): FlipMonth[] {
  const xs = detail && Array.isArray(detail.months) ? (detail.months as unknown[]) : [];
  const out: FlipMonth[] = [];
  for (const x of xs) {
    const o = (x ?? {}) as { month?: unknown; ahead?: unknown; lag?: unknown };
    const ahead = Number(o.ahead), lag = Number(o.lag);
    if (typeof o.month === "string" && MONTH_RE.test(o.month) && Number.isInteger(ahead) && ahead >= 0 && Number.isInteger(lag) && lag >= 0) out.push({ month: o.month, ahead, lag });
  }
  return out.sort((a, b) => a.month.localeCompare(b.month));
}
/** 1つの組の月の並び（新しい方から keep 個・古い順に出す） */
export function flipCellText(months: readonly FlipMonth[], keep = FLIP_MORNING_MONTHS): string {
  if (!months.length) return "該当なし";
  return months.slice(Math.max(0, months.length - keep)).map((m) => `${m.month} 先へ ${m.ahead}・遅れ ${m.lag}`).join("｜");
}
const label = (k: string) => AIX_BUTTON_LABELS[k] ?? k;

/** 朝の行（読めない時は readError を渡す＝「まだ無い」と取り違えない）。一番新しい晩の行だけ使う */
export function aixFlipLines(rows: ReadonlyArray<FlipQd>, o: { readError?: string | null; keep?: number } = {}): string[] {
  const head = "- 行き過ぎの見張り（AIX の順番・#1729 A・記録だけ）";
  if (o.readError) return [`${head}: 読めない（${o.readError.slice(0, 60)}）`];
  const xs = rows.filter((r) => typeof r.metric === "string" && r.metric.startsWith(FLIP_METRIC_HEAD));
  const days = [...new Set(xs.map((r) => r.day))].sort();
  const day = days.length ? days[days.length - 1] : null;
  if (!day) return [`${head}: まだ夜の数えが無い（scripts/aix-miss-layers.ts --write）`];
  const at = (metric: string, scope: FlipScope) => xs.find((r) => r.day === day && r.metric === metric && r.scope === scope);
  const out = [`${head}（${day}）: 先へ＝ブレインは先の駅・実際は前の駅が先／遅れ＝ブレインは前の駅・実際は先の駅（月ごと・JST・今の月は途中）`];
  for (const [ahead, back] of FLIP_PAIRS) {
    const m = flipMetricOf(ahead, back);
    const all = at(m, "all"), tk = at(m, "takeuchi");
    out.push(`  - ${label(ahead)}↔${label(back)}: ${all ? flipCellText(flipMonthsOf(all.detail), o.keep) : "—（この晩の行なし）"}${tk ? `／竹内さん ${flipCellText(flipMonthsOf(tk.detail), o.keep)}` : ""}`);
  }
  return out;
}
