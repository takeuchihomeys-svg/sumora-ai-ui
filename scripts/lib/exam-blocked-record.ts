// scripts/lib/exam-blocked-record.ts — 試験の歯止めで止めた呼び出しを問題ごとに数える（台帳 #1835・LLM 0・DB 0・本文は持たない＝問題 id と名札と数だけ）
//
// 2026-12-27 作業員W2（#1835・統括役 12/27 08:5x の決め「歯止めで止めた番の印: 止まった段に頼る物差しだけ数えから外す」「印の名と数を朝の1行に出す」
//   ・「作業ツリーは exam-night（main の今の brain-exam で測る・止めた名札の <label>.blocked.json も出る版）」）:
//   brain-exam は止めた呼び出しを globalThis の控え（app/lib/llm-test-mode.ts の noteTestBlocked）に1行ずつ足すだけで、どの問題で止まったかを残していなかった。
//   12/26 の晩の全部の記録の解き直し（frs）の5本は全部 exit 1（止めた 7・3・14・8・12回）＝係の口のログの ⛔ をレーンで結んで当てるしかなかった。
//   → brain-exam が控えの配列の push を包み、レーンの今の問題 id（S().currentProblemId）と名札を数えて <label>.blocked.json に書く（止めた 0 回でも書く＝記録あり）。
//   読むのは scripts/full-record-solve.ts --collect（scripts/lib/full-record-solve-night.ts の solveBlockedOf）。
//   控えの配列の名は app/lib/llm-test-mode.ts の BLOCKED_KEY と同じ（変わったら包めない＝試験 exam-blocked-record.test.ts が source の揃いを見る）
//
// 理解の書面（私の要約）: ①形＝順に行う手を2つ足す（試験の LLM の包みを作った直後に包む／終わりの数の後で書く・今の matmiss.json と同じ2か所）
//   ②前提＝止める動き（例外を投げる・控えに足す・ログに1行）は変えない。包む前に止めた分は問題の外（unassigned）に数える。
//     レーンの今の問題で数える＝問題が終わった後に止まった後追いの呼び出しは次の問題に付くことがある（ログで結ぶ形と同じ限り）
//   ③入れ物＝results の <label>.blocked.json（DB の列は足さない）。続きの回（同じ label の結果がもうある）は前の分に足す（matmiss.json と同じ）
//   ④統括役の言葉「止まった段に頼る物差しだけ数えから外す」の段は名札で決める（full-record-solve.ts の solveBlockedItemsOf）＝ここは名札をそのまま残す
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** app/lib/llm-test-mode.ts の BLOCKED_KEY と同じ名（試験が source の揃いを見る） */
export const TEST_BLOCKED_KEY = "__sumoraLlmTestBlocked";
export type BlockedTally = { total: number; unassigned: number; byProblem: Record<string, Record<string, number>> };
export const newBlockedTally = (): BlockedTally => ({ total: 0, unassigned: 0, byProblem: {} });

/** 止めた行の名札（「（名札: <名>・経路: …・理由: …）」「（名札: <名>）」）。無い・空＝"?"（知らない名札＝返信か AIX か 以外を数えない側に倒れる） */
export function blockedTagOf(line: string): string {
  const m = /名札: ([^・）\r\n]+)/.exec(String(line ?? ""));
  return m?.[1]?.trim() || "?";
}
/** 1回を数える（問題 id が空＝問題の外で止まった＝unassigned・名札は数えない） */
export function tallyBlocked(t: BlockedTally, problemId: string | null | undefined, line: string): void {
  t.total++;
  const id = String(problemId ?? "").trim();
  if (!id) { t.unassigned++; return; }
  const m = (t.byProblem[id] ??= {});
  const tag = blockedTagOf(line);
  m[tag] = (m[tag] ?? 0) + 1;
}
const HOOKED = "__sumoraBlockedHooked";
/**
 * 控えの配列の push を包む（純関数に近い・g を変える）。今ある配列はそのまま使い、もう入っている行は問題の外（unassigned）に数える。
 *   push の動き（配列に足す・返す長さ）は今まで通り・数え損ねても止める動きは変えない（problemOf の例外は飲む）。
 *   包めた＝true／もう包んである・配列でない物が入っている＝false（数えない＝total が harness の「止めた N回」と合わないことで気づく）
 */
export function hookTestBlocked(g: Record<string, unknown>, problemOf: () => string | null | undefined, t: BlockedTally): boolean {
  const cur = g[TEST_BLOCKED_KEY];
  if (cur != null && !Array.isArray(cur)) return false;
  const arr: string[] = Array.isArray(cur) ? (cur as string[]) : [];
  if ((arr as unknown as Record<string, unknown>)[HOOKED]) return false;
  for (const it of arr) tallyBlocked(t, null, String(it));
  const push = arr.push.bind(arr);
  Object.defineProperty(arr, "push", {
    value: (...items: string[]) => {
      for (const it of items) { let id: string | null | undefined = null; try { id = problemOf(); } catch { id = null; } tallyBlocked(t, id, String(it)); }
      return push(...items);
    },
    writable: true, configurable: true, enumerable: false,
  });
  Object.defineProperty(arr, HOOKED, { value: true, enumerable: false });
  g[TEST_BLOCKED_KEY] = arr;
  return true;
}
/** 続きの回の前の分を今の回の分に足す（純関数）。prev は前の <label>.blocked.json（新しく始めた回・読めない＝null）。数でない・0 以下は捨てる */
export function mergeBlocked(prev: unknown, cur: BlockedTally): BlockedTally & { merged?: number } {
  const num = (x: unknown) => { const v = Number(x); return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0; };
  const now: BlockedTally = { total: cur.total, unassigned: cur.unassigned, byProblem: Object.fromEntries(Object.entries(cur.byProblem).map(([k, v]) => [k, { ...v }])) };
  if (!prev || typeof prev !== "object" || Array.isArray(prev)) return now;
  const p = prev as { total?: unknown; unassigned?: unknown; byProblem?: unknown; merged?: unknown };
  if (p.byProblem && typeof p.byProblem === "object" && !Array.isArray(p.byProblem)) {
    for (const [id, tags] of Object.entries(p.byProblem as Record<string, unknown>)) {
      if (!id || !tags || typeof tags !== "object" || Array.isArray(tags)) continue;
      for (const [tag, c] of Object.entries(tags as Record<string, unknown>)) { const n = num(c); if (tag && n) { const m = (now.byProblem[id] ??= {}); m[tag] = (m[tag] ?? 0) + n; } }
    }
  }
  return { total: now.total + num(p.total), unassigned: now.unassigned + num(p.unassigned), byProblem: now.byProblem, merged: (num(p.merged) || 1) + 1 };
}

// ─── brain-exam の1回の記録（1つの回に1つ・包む→書く）──────────────────────────────────
let REC: { tally: BlockedTally; prev: unknown; file: string; label: string } | null = null;
/**
 * brain-exam の試験の LLM の包みを作った直後に1回呼ぶ。continuing＝続きの回（同じ label の結果がもうある）なら前の <label>.blocked.json を読んで書く時に足す。
 *   包めない（もう包んである等）＝false（書く時は今までに数えた分だけ）
 */
export function installBlockedRecord(o: { file: string; label: string; problemOf: () => string | null | undefined; continuing: boolean; g?: Record<string, unknown> }): boolean {
  let prev: unknown = null;
  if (o.continuing) { try { prev = JSON.parse(readFileSync(o.file, "utf8")); } catch { prev = null; } }
  const tally = newBlockedTally();
  REC = { tally, prev, file: o.file, label: o.label };
  return hookTestBlocked(o.g ?? (globalThis as unknown as Record<string, unknown>), o.problemOf, tally);
}
/** 今までの数を書く（何度呼んでもよい＝終わりの比べの前と finally の2か所・書けなくても試験は続ける）。包んでいない回＝false */
export function writeBlockedRecord(nowIso: string = new Date().toISOString()): boolean {
  if (!REC) return false;
  try {
    mkdirSync(dirname(REC.file), { recursive: true });
    writeFileSync(REC.file, JSON.stringify({ at: nowIso, label: REC.label, ...mergeBlocked(REC.prev, REC.tally) }));
    return true;
  } catch { return false; }
}
