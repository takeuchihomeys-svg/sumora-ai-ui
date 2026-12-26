// scripts/lib/exam-all-records-flow.ts — 仕組みの部品⑤「試験の質（問題と物差しは竹内さんの全部の記録から）」の流れの点検の行 exam_from_all_records（台帳 #1835・純関数・LLM 0・DB 0）
//
// 2026-12-26 作業員W2（統括役 12/26 21時台「⑤の流れの点検の行 exam_from_all_records を作ることです…#1835 の全部の記録の物差しの行が新しいか、番の数が足りているかを見る形で、試験も付けて」・
//   「④⑦の行と同じく、最初の数が出る前は『次の回待ち（？）』」・KB 4b0a6d3c ⑤・2c377b1d・竹内さん 12/26 20時台「最優先で整える／かんりょうするまでちゃんとおこなう」）:
//   理解の書面:
//   ① 形: 毎朝（と3時間ごと）の流れの点検の1行の中の分かれ道（順に見る）。
//        読んでいない・読めない（？）→ 要約がまだ無い（最初の晩の後の朝の正午までは次の回待ち＝？・過ぎたら赤）→ 回し始めた物差しが止まった・数えるだけで行が無い（赤＝持ち主が止まっている）
//        → 新しいが番の数が線に届かない（赤＝数が線に届かない）→ 新しく番の数も足りる（緑）
//   ② 前提: 物差しの要約は <exam-cache>/full-record-solve*/summary.json（full-record-solve.ts --collect --write → --summarize --write・夜の回の後）。
//        読みは owner_window_ahead と同じ1回（check-improve-flow の ownerWindowFacts の solve＝solveFlowOf）。新しさと止まりの線も同じ関数（solveReadyOf: 要約 48時間・最後の晩 2日）。
//        最初の夜の回は 12/26 の晩＝最初の数は 12/27 の朝。番が少ない晩（10番）だけでは文の番が 30 に届かない＝その朝は「数が線に届かない」の赤が正しい。
//        例外: 要約の時刻が読めない（古いと読む）／解いた番はあるが文の判定 0（--collect が下書きを竹内さんの文と比べていない）／一手の番だけ足りない（要約の形の崩れ・赤）
//   ③ 入れ物: 流れの点検の1行（scripts/lib/improve-flow-bottlenecks.ts の exam_from_all_records）＝部品⑤の名簿（MECHANISM_PARTS）の行。赤は台帳 #1835 に結ぶ・止まりの型は判定が付ける（stall）。
//        owner_window_ahead は「窓が切れる日までに替わりがそろうか」（窓が遠ければ数が足りなくても緑）、ここは「部品⑤の物差しが今そろっているか」（窓に関わらない）。
//        止まった・数えるだけの赤は両方に出る（部品の行と窓の見張りは別の問い・朝の1枚では同じ型 owner_stalled に束ねて数える）。
//        ⑤の「問題も竹内さんの全部の記録から」（試験の問題の従業員の番が 0 か作り直し済み）はこの行では見ない（#450・be7569b1 の道・柱1 の子の候補）
//   ④ 言い直し: 竹内さんの全部の記録を今のブレインに解かせた物差し（文の一致・一手の一致）が、新しく（要約 48時間・最後の晩 2日）、番の数も足りて（文 30番・一手 30番）毎朝出ていれば緑
import type { StallType } from "./stall-types";
import { solveReadyOf, SOLVE_FRESH_H, SOLVE_NIGHT_GAP_DAYS, WINDOW_MIN_N, type SolveFlowFact } from "./owner-window-ahead";

/** 最初の夜の回（12/26 の晩）の後の朝（JST の日付）。この日の正午より前に要約が無いのは「次の回待ち」・後は「一度も出ていない」 */
export const EXAM_ALL_RECORDS_FIRST_DUE = "2026-12-27";
/** 文の一致・一手の一致の番の線（本番の完成の目安 reply_match_28d の判定の番と同じ 30＝owner-window-ahead の WINDOW_MIN_N） */
export const EXAM_ALL_RECORDS_MIN_N = WINDOW_MIN_N;
/** 新しさの線（要約の時間・最後の晩の日）は owner_window_ahead と同じ値（solveReadyOf の中で使う・試験で同じかを見る） */
export const EXAM_ALL_RECORDS_FRESH_H = SOLVE_FRESH_H;
export const EXAM_ALL_RECORDS_NIGHT_GAP_DAYS = SOLVE_NIGHT_GAP_DAYS;

/** 流れの点検の事実（owner_window_ahead と同じ読みの today と solve）。solve: null＝要約がまだ無い */
export type ExamAllRecordsFact = { today: string; solve: SolveFlowFact | null };
export type ExamAllRecordsVerdict = { state: "ok" | "bad" | "unknown"; why: string; stall?: StallType };

const md = (day: string) => day.slice(5).replace("-", "/");

/** 判定（純）。f: undefined＝集めていない／null＝読めなかった */
export function examFromAllRecordsVerdict(f: ExamAllRecordsFact | null | undefined, nowMs: number): ExamAllRecordsVerdict {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "unknown", why: "全部の記録の物差しの要約（exam-cache/full-record-solve*/summary.json）を読めなかった" };
  // 今日の日付が読めないと最後の晩の古さが NaN になり、止まりを見落とす（solveReadyOf は NaN を線の内と読む）＝判定しない
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(f.today ?? ""))) return { state: "unknown", why: `今日の日付が読めない（${String(f.today ?? "空")}）＝最後の晩の古さを数えられない` };
  const s = f.solve;
  if (!s) {
    const dueAt = Date.parse(`${EXAM_ALL_RECORDS_FIRST_DUE}T12:00:00+09:00`);
    if (nowMs < dueAt) {
      return { state: "unknown", why: `全部の記録の物差しの要約がまだ無い＝最初の夜の回（12/26 の晩）の次の回待ち（${md(EXAM_ALL_RECORDS_FIRST_DUE)} の朝に見る）`, stall: "wait_next_run" };
    }
    return { state: "bad", why: `全部の記録の物差しの要約が一度も出ていない＝夜の回（係の順番待ち）が回っていないか、--collect・--summarize --write が書けていない（${md(EXAM_ALL_RECORDS_FIRST_DUE)} の朝が最初の見込みだった）`, stall: "owner_stalled" };
  }
  const sv = solveReadyOf(s, nowMs, f.today);
  if (sv.state !== "ready" && sv.state !== "thin") return { state: "bad", why: `全部の記録の物差し: ${sv.why}`, stall: "owner_stalled" };
  const min = EXAM_ALL_RECORDS_MIN_N;
  const short = [...(s.textN < min ? [`文 ${s.textN}/${min}番`] : []), ...(s.routeN < min ? [`一手 ${s.routeN}/${min}番`] : [])];
  const head = `文 ${s.textPct == null ? "—" : `${s.textPct}%`}（${s.textN}番）・一手 ${s.routeN}番・解いた番 ${s.solved}・最後の晩 ${s.lastNight}`;
  if (short.length) {
    return { state: "bad", why: `全部の記録の物差しは新しいが、番の数が線に届かない（${short.join("・")}｜${head}）＝夜の回の番を足す（1晩の上限 FULL_RECORD_SOLVE_CAP の内）`, stall: "below_line" };
  }
  return { state: "ok", why: `全部の記録の物差し: ${head}` };
}
