// scripts/lib/exam-lessons-back.ts — 流れの点検の行 exam_lessons_back（試験の外れが毎晩、統括の学びの下書きに返っているか）の決め（純関数・LLM 0・DB 0）
//
// 2027-01-02 作業員W2（台帳 #1661・統括役 01/02「exam_lessons_back の行を足す（36時間より古い＝赤・悪化があるのに下書き 0＝赤で訳を出す・7日の悪化が 0 のまま＝黄）」）:
//   なぜ: 学びの下書きの控え（exam-cache/exam-lessons-shadow.json・晩の鎖の最後の手 scripts/exam-lessons-shadow.ts が書く）は、12/31 まで
//     results 0・drafts 0 のまま毎晩書かれ、誰も気づかなかった（書く口が空のまま回っていた＝見張りの穴）。外れから学ぶ輪（CLAUDE.md 絶対ルール 9）の
//     「外れ→学び」の手が切れても赤にならなかった。
//   理解の書面（決まり8）:
//     ①形＝順に行う手の見張り（晩の鎖が控えを書く → 朝の点検が控えを読む）。入口は2つ（係の組・作業員の対の確かな悪化／本物の外れの表の比べ）で、
//       入口ごとに「外れがあるのに下書き 0」を見る（片方の下書きで、もう片方の切れを隠さない）。
//     ②前提: 控えの欄 at・days・worse（係と対の確かな悪化・7日）・skipped（書かなかった訳）・drafts（下書きの行）・realmiss（#1661 C2 の summary:
//       window＝窓の中に数えた物・drafts＝表の下書き・skipped・ledger）。例外: 控えが無い（晩の鎖の手が一度も回っていない）＝赤／読めない＝赤／
//       数の欄が無い前の版の控え（12/31 まで）＝鮮度だけ見て「？」（入口の切れは次の晩から見る）／NIGHT_LESSONS_REALMISS=off の控え（realmiss.off）＝表の入口を見ない（黄）。
//     ③入れ物: 流れの点検の行（FlowRow・state ok／bad／unknown）。黄は ok の頭に「黄・」（realmiss_nightly と同じ書き方）。
//     ④言い直し（私の要約）: 「控えが36時間より古いか無ければ赤。係と対の悪化があるのにその下書きが0、または表の外れがあるのにその下書きが0なら赤で、
//       書かなかった訳を出す。7日で外れが1つも来ていなければ黄。」
// 試験: scripts/lib/__tests__/exam-lessons-back.test.ts
import type { FlowVerdict } from "./problem-field-reach";

export const EXAM_LESSONS_FILE = "exam-lessons-shadow.json";
export const EXAM_LESSONS_STALE_H = 36;
export type ExamLessonsWindow = { nights?: number; entries?: number; worse?: number; bothFail?: number; waiting?: number };
export type ExamLessonsFileLite = {
  at?: string; days?: number; results?: number; worse?: number; fromPairs?: number; skipped?: Record<string, number | undefined>; drafts?: unknown[];
  realmiss?: { off?: boolean; nightsNew?: string[]; added?: number; leftover?: number; skipped?: Record<string, number | undefined>; owner?: boolean; drafts?: number; window?: ExamLessonsWindow; ledger?: { entries?: number; drafted?: number; waiting?: number; gateReady?: number } };
};
/** 控えの読み（check-improve-flow の readCacheJson の json と missing）。null＝控えが無い */
export type ExamLessonsFact = { file: ExamLessonsFileLite | null; error?: string | null } | null;

/** readCacheJson の答えから読み口へ（純・無ければ null・読めなければ error） */
export function examLessonsFactOf(json: unknown, missing: string | null): ExamLessonsFact {
  if (missing) return null;
  if (!json || typeof json !== "object" || Array.isArray(json)) return { file: null, error: "中身が読めない" };
  return { file: json as ExamLessonsFileLite };
}

const SKIP_JA: Record<string, string> = { route: "答えの道が読めない", accept: "正解が分からない", pathOk: "道は正解（文の外れ）", noMiss: "外れの段の記録が無い", noRows: "答えの行が無い" };
const skipText = (s: Record<string, number | undefined> | undefined) => Object.entries(s ?? {}).filter(([, n]) => (n ?? 0) > 0).map(([k, n]) => `${SKIP_JA[k] ?? k} ${n}`).join("・");
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const jst = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(5, 16).replace("-", "/").replace("T", " ");

/** 決め（純） */
export function examLessonsBackVerdict(f: ExamLessonsFact | undefined, nowMs: number): FlowVerdict {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "bad", why: `${EXAM_LESSONS_FILE} が無い＝晩の鎖の最後の手「試験の外れ→統括の学びの下書き」（scripts/exam-lessons-shadow.ts）が一度も書いていない` };
  if (f.error || !f.file) return { state: "bad", why: `${EXAM_LESSONS_FILE} が読めない（${f.error ?? "空"}）` };
  const x = f.file;
  const at = Date.parse(String(x.at ?? ""));
  if (!Number.isFinite(at)) return { state: "bad", why: `${EXAM_LESSONS_FILE} の時刻が読めない` };
  const ageH = (nowMs - at) / 3_600_000;
  const days = num(x.days) ?? 7;
  const head = `最後 ${jst(at)}（${Math.max(0, Math.round(ageH))}時間前）`;
  const drafts = Array.isArray(x.drafts) ? x.drafts.length : 0;
  const worse = num(x.worse);
  const rm = x.realmiss;
  const rmOff = !!rm?.off;
  const rmIn = num(rm?.window?.entries);
  const rmDrafts = num(rm?.drafts) ?? 0;
  const examDrafts = Math.max(0, drafts - rmDrafts);
  const rmText = rm && !rmOff && rmIn != null
    ? `・本物の外れ ${rmIn}（悪くなった ${num(rm.window?.worse) ?? 0}・両脚とも外れ ${num(rm.window?.bothFail) ?? 0}）→ 下書き ${rmDrafts}（台帳: 下書き ${num(rm.ledger?.drafted) ?? 0}・数だけ ${num(rm.ledger?.waiting) ?? 0}・3晩以上 ${num(rm.ledger?.gateReady) ?? 0}）`
    : "";
  const body = `${days}日: 係と作業員の対の確かな悪化 ${worse ?? "?"} → 下書き ${examDrafts}${rmText}`;
  if (ageH > EXAM_LESSONS_STALE_H) return { state: "bad", why: `${head}＝${EXAM_LESSONS_STALE_H}時間を過ぎた（晩の鎖の最後の手が回っていない）・${body}` };
  if (worse == null) return { state: "unknown", why: `${head}・前の版の控え（確かな悪化の数と書かなかった訳の欄が無い）＝入口の切れは次の晩から見る・下書き ${drafts}` };
  const cuts: string[] = [];
  if (worse > 0 && examDrafts === 0) cuts.push(`係と作業員の対の確かな悪化 ${worse} があるのに下書き 0（書かなかった訳: ${skipText(x.skipped) || "出ていない"}）`);
  if (rm && !rmOff && (rmIn ?? 0) > 0 && rmDrafts === 0) cuts.push(`本物の外れ ${rmIn} があるのに下書き 0（書かなかった訳: ${skipText(rm.skipped) || "出ていない"}・上限で数だけ ${num(rm.leftover) ?? 0}）`);
  if (cuts.length) return { state: "bad", why: `${head}・${cuts.join("／")}・${body}` };
  const tail = rm && !rmOff && rmIn == null ? "・本物の外れの表の数の欄が無い（前の版）" : "";
  if (rmOff) return { state: "ok", why: `黄・本物の外れの表を入口にしていない（NIGHT_LESSONS_REALMISS=off）・${head}・${body}` };
  if (worse + (rmIn ?? 0) === 0) return { state: "ok", why: `黄・${days}日で外れの入口が 0（学ぶ外れが来ていない＝係の組・作業員の対・本物の外れの表が流れているかを見る）・${head}・${body}${tail}` };
  return { state: "ok", why: `${head}・${body}${tail}` };
}
