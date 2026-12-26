// scripts/lib/owner-window-ahead.ts — 竹内さんとの一致の物差しが窓の細りで止まる前に見つける見張り（台帳 #1835 ③・純関数・LLM 0・DB 0）
//
// 2026-12-26 作業員W2（台帳 #1835 ③「詰まりそうな所（窓・時間切れ・数えるだけで行が無い）を先に見つける見張り」・柱1・
//   竹内さん 12/26（KB 2c377b1d）「ボトルネックになるであろう部分は土台作って改善していく形で…自立していって」・流れの点検の決め KB 9e0ef8e5「見張りの 0 を信じない」）:
//   理解の書面:
//   ① 形: 毎朝（と3時間ごと）の流れの点検の1行の中の分かれ道。窓が近く（WINDOW_AHEAD_DAYS 日以内に）切れる・もう切れた → 替わりの物差し（全部の記録の夜の回）が
//        そろっているかで赤緑。窓が遠い間は、一度回した夜の回が止まった・数えるだけで行が無い時だけ赤（まだ回していない間は様子を添えるだけ）
//   ② 前提: 本番の完成の目安＝reply_match_28d（28日・30番から判定・scripts/lib/owner-model-metrics.ts の COMPLETION_*）。主の日＝JST の昨日（朝の1枚と同じ・12/26 の朝の行は 12/25）。
//        本番の DB（12/26 17時台に読んだ）: line_watch_turns の竹内さんの番は 12/20 の5番が最後で、12/21〜12/26 は従業員の番だけ（見張りは動いて従業員の番を判定している）。
//        reply_match_28d は主の日 12/25 に 51番。新しい番が 0 のままなら 12/10 の13番が窓から落ちる主の日 2027-01-07 に 20番＝30番を切る（あと12日）。
//        替わり＝全部の記録の物差し（#1835 ①・<exam-cache>/full-record-solve/summary.json の文 text の番＝竹内さんの昔の番を今のブレインに解かせて文を比べた番）。
//        例外: 日ごとの行が読めない・1行も無い（？＝朝の物差しの止まりは owner_turn_metric_readable の行が見る）／もう切れている（あと0日）／夜の回が一度も回っていない（要約が無い）
//   ③ 入れ物: 流れの点検の1行（scripts/lib/improve-flow-bottlenecks.ts の owner_window_ahead）。赤は台帳 #1835 に結ぶ（開いている間は新しい行を作らない・同じ型は同じ行 KB e237c114）。
//        時間切れは brain_clock_timeout の行（#1834・別の行・同じ数を2回赤にしない）。窓の数は owner-model-metrics と同じ線（試験で数の一致を確かめる・ここは重い import をしない）
//   ④ 言い直し: 本番の窓が細って完成の目安が「番が少ない」で止まる日を、竹内さんの新しい番が 0 のままの一番悪い見込みで前もって数え、その日までに
//        竹内さんの全部の番の文の一致（夜の回）が毎晩流れて 30番以上たまっていなければ赤。夜の回の要約があるのに解いた番が 0・文の番が 0（数えるだけで行が無い）も赤
import type { FlowState } from "./improve-flow-bottlenecks";

/** 窓の日数と判定の番の数（owner-model-metrics の COMPLETION_WINDOW_DAYS・COMPLETION_MIN_N と同じ＝試験で確かめる） */
export const WINDOW_SPAN_DAYS = 28;
export const WINDOW_MIN_N = 30;
/** 窓が切れる見込みの日がこの日数以内なら、替わりの物差しがそろっていないと赤（120番の晩なら1〜2晩で文の番が30を越える・週末を2回はさむ余り） */
export const WINDOW_AHEAD_DAYS = 14;
/** 全部の記録の物差しの要約の新しさ（full-record-solve の SOLVE_STALE_H と同じ＝試験で確かめる）と、最後の晩の古さ（2晩続けて行が増えなければ止まった） */
export const SOLVE_FRESH_H = 48;
export const SOLVE_NIGHT_GAP_DAYS = 2;

const D = 86_400_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (day: string, k: number) => new Date(Date.parse(`${day}T00:00:00Z`) + k * D).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / D);
/** 主の日の窓の初めの日（主の日を含めて span 日＝owner-model-metrics の replyCompletionFrom と同じ線） */
export const windowFromOf = (mainDay: string, span = WINDOW_SPAN_DAYS) => addDays(mainDay, -(span - 1));

export type WindowDayN = { day: string; n: number | null };
/** 窓の見込み。already＝主の日でもう minN を切っている（cutDay＝主の日・daysLeft 0） */
export type WindowCut = { main: string; nowN: number; already: boolean; cutDay: string; cutN: number; daysLeft: number };
/**
 * 窓の見込み（純）: 主の日＝today の前の日。行の無い日・n の無い日・主の日より後の行は 0番（竹内さんの新しい番が 0 のまま＝一番悪い見込み）。
 *   主の日の窓の番 nowN と、窓が minN を切る一番早い主の日（cutDay・その日の窓の番 cutN・today からの日数 daysLeft）。行が1つも無い・today が日付でなければ null
 */
export function windowCutOf(daily: ReadonlyArray<WindowDayN>, today: string, o: { span?: number; minN?: number } = {}): WindowCut | null {
  const span = Math.max(1, Math.floor(o.span ?? WINDOW_SPAN_DAYS)), minN = Math.max(1, Math.floor(o.minN ?? WINDOW_MIN_N));
  if (!daily.length || !DAY_RE.test(today)) return null;
  const main = addDays(today, -1);
  const byDay = new Map<string, number>();
  for (const r of daily) {
    if (!DAY_RE.test(String(r.day)) || r.day > main || byDay.has(r.day)) continue;
    const n = Number(r.n ?? 0);
    byDay.set(r.day, Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
  }
  const nOf = (end: string) => { const from = windowFromOf(end, span); let s = 0; for (const [d, n] of byDay) if (d >= from && d <= main) s += n; return s; };
  const nowN = nOf(main);
  if (nowN < minN) return { main, nowN, already: true, cutDay: main, cutN: nowN, daysLeft: 0 };
  // 主の日から span 日たてば今の窓の番は全部落ちる（minN≥1 なので必ずこの中で切れる）
  for (let k = 1; k <= span; k++) {
    const d = addDays(main, k), n = nOf(d);
    if (n < minN) return { main, nowN, already: false, cutDay: d, cutN: n, daysLeft: daysBetween(today, d) };
  }
  return { main, nowN, already: false, cutDay: addDays(main, span), cutN: 0, daysLeft: daysBetween(today, addDays(main, span)) };
}

/** 全部の記録の物差しの要約（full-record-solve の SolveSummary）のうち、ここが見る欄だけ（形が崩れていても読める所だけ読む） */
export type SolveSummaryLike = {
  at?: unknown; solved?: unknown; rows?: unknown;
  nights?: { last?: unknown } | null;
  items?: { text?: { n?: unknown; pct?: unknown } | null; route?: { n?: unknown } | null } | null;
  missKeys?: unknown; worseKeys?: unknown;
};
export type SolveFlowFact = { at: string | null; solved: number; rows: number; lastNight: string | null; textN: number; textPct: number | null; routeN: number; missKeys: number; worseKeys: number };
/** 要約を数の形にそろえる（純）。要約が無ければ null（＝夜の回がまだ一度も回っていない） */
export function solveFlowOf(s: SolveSummaryLike | null | undefined): SolveFlowFact | null {
  if (!s || typeof s !== "object") return null;
  const num = (x: unknown) => { const n = Number(x ?? 0); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
  const pct = Number(s.items?.text?.pct);
  const lastRaw = s.nights?.last;
  const last = typeof lastRaw === "string" && DAY_RE.test(lastRaw) ? lastRaw : null;
  return {
    at: typeof s.at === "string" ? s.at : null, solved: num(s.solved), rows: num(s.rows), lastNight: last,
    textN: num(s.items?.text?.n), textPct: s.items?.text?.pct == null || !Number.isFinite(pct) ? null : pct, routeN: num(s.items?.route?.n),
    missKeys: Array.isArray(s.missKeys) ? s.missKeys.length : 0, worseKeys: Array.isArray(s.worseKeys) ? s.worseKeys.length : 0,
  };
}

export type SolveReadyState = "ready" | "thin" | "none" | "no_rows" | "stale" | "stalled" | "no_text";
/** 替わりの物差しがそろっているか（純）。ready＝文の番が WINDOW_MIN_N 以上・要約が新しい・最後の晩が近い／thin＝流れているが文の番が足りない／
 *  none＝まだ一度も回っていない／no_rows・no_text＝数えるだけで行が無い／stale・stalled＝回し始めた夜の回が止まった */
export function solveReadyOf(s: SolveFlowFact | null, nowMs: number, today: string): { state: SolveReadyState; why: string } {
  if (!s) return { state: "none", why: "夜の回（#1835 ①）がまだ一度も回っていない（exam-cache/full-record-solve/summary.json が無い）" };
  if (!s.solved) return { state: "no_rows", why: `数えるだけで行が無い（要約はあるが解いた番 0・行 ${s.rows}）` };
  const atMs = Date.parse(String(s.at ?? ""));
  const ageH = Number.isFinite(atMs) ? Math.max(0, Math.floor((nowMs - atMs) / 3_600_000)) : null;
  if (ageH == null || ageH > SOLVE_FRESH_H) return { state: "stale", why: ageH == null ? "要約の時刻が読めない（古いと読む）" : `要約が古い（${ageH}時間前・線 ${SOLVE_FRESH_H}時間＝--summarize が回っていない）` };
  const gap = s.lastNight ? daysBetween(s.lastNight, today) : null;
  if (gap == null || gap > SOLVE_NIGHT_GAP_DAYS) return { state: "stalled", why: `解いた行が増えていない（最後の晩 ${s.lastNight ?? "—"}${gap != null ? `＝${gap}日前・線 ${SOLVE_NIGHT_GAP_DAYS}日` : ""}＝夜の回が係に積まれていない）` };
  const head = `文 ${s.textPct == null ? "—" : `${s.textPct}%`}（${s.textN}番）・解いた番 ${s.solved}・最後の晩 ${s.lastNight}`;
  if (!s.textN) return { state: "no_text", why: `数えるだけで文の行が無い（解いた番 ${s.solved}・文の判定 0＝--collect が下書きを竹内さんの文と比べていない）` };
  if (s.textN < WINDOW_MIN_N) return { state: "thin", why: `${head}・文の番が ${WINDOW_MIN_N} に足りない（窓の替わりはまだ）` };
  return { state: "ready", why: head };
}

/** 流れの点検の事実（check-improve-flow の ownerWindowFacts が集める）。daily＝quality_daily reply_match（scope takeuchi）の日ごとの n・読めなければ null */
export type OwnerWindowFact = { today: string; daily: WindowDayN[] | null; w28: { day: string; value: number | null; n: number | null } | null; solve: SolveFlowFact | null };

/**
 * 判定（純）: 窓が WINDOW_AHEAD_DAYS 日以内に切れる（もう切れた）のに替わりがそろっていない → 赤／一度回した夜の回が止まった・数えるだけで行が無い → 窓が遠くても赤／
 *   それ以外は緑（窓の見込みと替わりの様子を添える）。日ごとの行が読めない・1行も無い → ？
 */
export function ownerWindowAheadVerdict(f: OwnerWindowFact | null | undefined, nowMs: number): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null || f.daily === null) return { state: "unknown", why: "竹内さんとの一致の日ごとの行（quality_daily reply_match・scope takeuchi）を読めなかった" };
  const cut = windowCutOf(f.daily, f.today);
  if (!cut) return { state: "unknown", why: "竹内さんとの一致の日ごとの行が1つも無い（朝の物差しの止まりは owner_turn_metric_readable の行が見る）" };
  const w28 = f.w28 && f.w28.n != null ? `・reply_match_28d ${f.w28.value == null ? "—" : `${f.w28.value}%`}（${f.w28.n}番・${f.w28.day}）` : "";
  const win = cut.already
    ? `窓（${WINDOW_SPAN_DAYS}日・${WINDOW_MIN_N}番から判定）はもう ${WINDOW_MIN_N}番を切っている（主の日 ${cut.main} ${cut.nowN}番${w28}）`
    : `窓（${WINDOW_SPAN_DAYS}日・${WINDOW_MIN_N}番から判定）: 主の日 ${cut.main} ${cut.nowN}番${w28}・竹内さんの新しい番が0のままなら主の日 ${cut.cutDay} に ${cut.cutN}番＝${WINDOW_MIN_N}番を切る（あと${cut.daysLeft}日）`;
  const sv = solveReadyOf(f.solve, nowMs, f.today);
  const names = f.solve && (f.solve.missKeys || f.solve.worseKeys) ? `・学びに渡す名簿 外れ ${f.solve.missKeys}・前の版より悪くなった ${f.solve.worseKeys}` : "";
  const sol = `替わりの全部の記録の物差し: ${sv.why}${names}`;
  if (sv.state === "no_rows" || sv.state === "no_text" || sv.state === "stale" || sv.state === "stalled") return { state: "bad", why: `${win}｜${sol}＝一度回した物差しが止まった・数えるだけで行が無い（窓が遠くても赤）` };
  const near = cut.already || cut.daysLeft <= WINDOW_AHEAD_DAYS;
  if (near && sv.state !== "ready") return { state: "bad", why: `${win}｜${sol}＝窓が切れる前に替わりがそろわない（${WINDOW_AHEAD_DAYS}日前の線）` };
  return { state: "ok", why: `${win}｜${sol}` };
}
