// scripts/lib/four-counts-flow.ts — 連携の4つの数（持つ→届く→使う→反映）が毎晩出ているか（仕組みの部品⑦ four_counts_tool・台帳 #1838・#1770）
// 2026-12-26 統括役（竹内さん 12/26 20時台「最優先で整える／かんりょうするまでちゃんとおこなう」・KB 4b0a6d3c ⑦・f06c2a00・bbf36ee2）:
//   4つの数の道具は作業員W1 の #1770（scripts/audit-conductor-ownership.ts --days=7 --write・晩の仕事 exam-night-jobs「統括の受け持ち表」）で、
//   quality_daily に全体の1行 own:_reach:summary と部品ごとの own:<部品>:delivered・lift を書く。
//   12/26 21時の本番では own:_reach:summary が1行も無い（W1 の直しが main に入ったのは 12/26 10:08＝最初の晩の回は 12/26 の晩）。
//   部品⑦は「数の無い閉じが 0」（closed_without_measure）と「4つの数が毎晩出ている」（ここ）の両方で緑。
//   ここは道具が毎晩動いて数が出ているかだけを見る。使うの目印・反映の目当ての無い部品を 0 にするのは #1770 の済みの線（数は理由の文に出す）。

const H = 3_600_000;
export const FOUR_COUNTS_METRIC = "own:_reach:summary";
/** 最後の行がこの日数より古ければ止まり（晩の回は毎晩） */
export const FOUR_COUNTS_STALE_DAYS = 2;
/** 最初の晩の回の後の朝（JST の日付）。この日の正午より前に行が無いのは「次の回待ち」・後は「一度も出ていない」 */
export const FOUR_COUNTS_FIRST_DUE = "2026-12-27";

export type FourCountsFact = {
  day: string;
  parts: number | null; held: number | null;
  usedCounted: number | null; gapUsed: number | null;
  reflectCounted: number | null; reflectLiftOnly: number | null;
  liftJudged: number | null; liftUp: number | null; liftDown: number | null;
};
export type FourCountsVerdict = { state: "ok" | "bad" | "unknown"; why: string; stall?: "wait_next_run" | "owner_stalled" };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

/** quality_daily の1行（day・value・n・detail）から。detail は partReachSummary の形（parts・held・usedCounted・gapUsed・reflectCounted・reflectLiftOnly・liftJudged・liftUp・liftDown） */
export function fourCountsFactOf(row: { day: string; value?: unknown; n?: unknown; detail?: unknown } | null | undefined): FourCountsFact | null {
  if (!row || !row.day) return null;
  const d = (row.detail && typeof row.detail === "object" ? row.detail : {}) as Record<string, unknown>;
  return {
    day: String(row.day).slice(0, 10),
    parts: num(d.parts), held: num(d.held) ?? num(row.n),
    usedCounted: num(d.usedCounted) ?? num(row.value), gapUsed: num(d.gapUsed),
    reflectCounted: num(d.reflectCounted), reflectLiftOnly: num(d.reflectLiftOnly),
    liftJudged: num(d.liftJudged), liftUp: num(d.liftUp), liftDown: num(d.liftDown),
  };
}

const jstDay = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 10);
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / (24 * H));
const md = (day: string) => day.slice(5).replace("-", "/");

/** 流れの点検の判定。facts: null＝読めなかった／{ row: null }＝行が無い */
export function fourCountsVerdict(facts: { row: FourCountsFact | null } | null | undefined, nowMs: number): FourCountsVerdict {
  if (!facts) return { state: "unknown", why: "quality_daily の own:_reach:summary を読めなかった" };
  const today = jstDay(nowMs);
  const r = facts.row;
  if (!r) {
    const firstDueAt = Date.parse(`${FOUR_COUNTS_FIRST_DUE}T12:00:00+09:00`);
    if (nowMs < firstDueAt) {
      return { state: "unknown", why: `4つの数の行（${FOUR_COUNTS_METRIC}）はまだ1行も無い＝最初の晩の回（晩の仕事「統括の受け持ち表」）待ち（${md(FOUR_COUNTS_FIRST_DUE)} の朝に見る）`, stall: "wait_next_run" };
    }
    return { state: "bad", why: `4つの数の行（${FOUR_COUNTS_METRIC}）が一度も出ていない＝晩の仕事「統括の受け持ち表」が回っていないか書けていない（${md(FOUR_COUNTS_FIRST_DUE)} が最初の朝の見込みだった）`, stall: "owner_stalled" };
  }
  const age = dayDiff(today, r.day);
  if (age > FOUR_COUNTS_STALE_DAYS) {
    return { state: "bad", why: `4つの数の最後の行が ${md(r.day)}（${age}日前）＝晩の回が止まっている（毎晩書く）`, stall: "owner_stalled" };
  }
  if (!r.held) {
    return { state: "bad", why: `4つの数の行（${md(r.day)}）で持つ部品が 0＝番の記録（判断の digest）を読めていない・数が空`, stall: "owner_stalled" };
  }
  const part = (v: number | null) => (v == null ? "?" : String(v));
  const lift = r.liftJudged ? `・一致に近づいた ${part(r.liftUp)}・遠のいた ${part(r.liftDown)}（判定 ${r.liftJudged}）` : "・一致の差はまだ判定できる番が無い";
  return {
    state: "ok",
    why: `4つの数（${md(r.day)}）: 持つ部品 ${r.held}${r.parts != null ? `/${r.parts}` : ""}・使うを番で数えた ${part(r.usedCounted)}（使うの目印なし ${part(r.gapUsed)}）・反映を番で数えた ${part(r.reflectCounted)}（差だけ ${part(r.reflectLiftOnly)}）${lift}`,
  };
}
