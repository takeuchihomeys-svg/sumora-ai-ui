// scripts/lib/exam-result-line.ts — 試験の答案の行（scripts/brain-exam/results/*.jsonl）を、行の中の鍵の並びに頼らず JSON の id で読む（2026-12-25 作業員W2）
//   11/24（#670 8ee916587）から brain-exam.ts の答案の行は先頭が {"profiles":… になった。行の頭の id を /^\{"id":"(q\d+)"/ で読んでいた5か所
//   （compose-gold の loadBrains・audit-asks-facts・audit-compose-brief・audit-compose-understanding・audit-main-role-decided）は、
//   それから全部の行を飛ばし、答案 0番で黙って終わっていた（エラーにならない）。行は JSON で読み、id で選ぶ。
//   見張り: scripts/lib/__tests__/exam-result-line.test.ts（行の頭の id を読む形を倉庫の全部で 0 で止める）
export type ExamResultLine = { id: string; at?: string; brain?: Record<string, unknown> | null };

/** 答案の1行を JSON で読み、id が問題の番号（q＋数字）で ids にある時だけ返す（ids を渡さなければ id だけ確かめる）。壊れた行・配列・id の無い行は null */
export function examResultLineOf<T extends { id: string } = ExamResultLine>(line: string, ids?: ReadonlySet<string>): T | null {
  const s = line.trim();
  if (!s.startsWith("{")) return null;
  let r: unknown;
  try { r = JSON.parse(s); } catch { return null; }
  if (!r || typeof r !== "object" || Array.isArray(r)) return null;
  const id = (r as { id?: unknown }).id;
  if (typeof id !== "string" || !/^q\d+$/.test(id)) return null;
  if (ids && !ids.has(id)) return null;
  return r as T;
}
