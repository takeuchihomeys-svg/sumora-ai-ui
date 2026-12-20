// scripts/lib/exam-base-problems.ts — 共有の基準（brain-exam-main）の problems.json を減らさない（試験の道具だけ・本番に関係しない）
//
// 2026-12-16 作業員W4（統括役の頼み）: 12/15 夜に brain-exam-main の problems.json が 465問 → 6問 に減り、ほかの作業員の積みが
//   全部「前の写しが無い」で止まった。根は scripts/brain-exam.ts の prepareMainWorktree が、依頼の作業ツリーの problems.json
//   （--rebuild --only で4問・6問だけにした物）を copyFileSync で丸ごと上書きしていた事（前の回を作る度に依頼の組が共有の基準になる）。
//   → ① 写す時は基準を読み、依頼の問題を id で上書き・足すだけ（基準にだけある問題は残す）
//     ② brain-exam-add --rebuild の書き先が基準の作業ツリーで、問題数が減る時は書かずに断る
//   止める env: EXAM_BASE_PROBLEMS_MERGE=off（① を元の丸ごと写しに戻す）。② は止めない（減らすなら基準の作業ツリーの外で作って足す）。
import { resolve, sep } from "node:path";

type Env = Record<string, string | undefined>;
type P = { id?: unknown };

/** 依頼の問題を基準に id で上書き・足す。基準の並びを保ち、新しい id は後ろに足す。id の無い行は基準の物だけ残す */
export function mergeBaseProblems<T extends P>(base: ReadonlyArray<T>, incoming: ReadonlyArray<T>): { merged: T[]; replaced: number; added: number } {
  const inc = new Map<string, T>();
  for (const p of incoming) if (p && typeof p.id === "string") inc.set(p.id, p);
  let replaced = 0;
  const seen = new Set<string>();
  const merged = base.map((p) => {
    if (!p || typeof p.id !== "string") return p;
    seen.add(p.id);
    const n = inc.get(p.id);
    if (!n) return p;
    replaced++;
    return n;
  });
  let added = 0;
  for (const [id, p] of inc) if (!seen.has(id)) { merged.push(p); added++; }
  return { merged, replaced, added };
}

/** problems.json の中身を配列で読む（配列・{problems: []} のどちらでも。読めない時は null） */
export function problemsArrayOf(raw: unknown): P[] | null {
  if (Array.isArray(raw)) return raw as P[];
  const ps = (raw as { problems?: unknown } | null)?.problems;
  return Array.isArray(ps) ? (ps as P[]) : null;
}

export const baseMergeOn = (env: Env = process.env): boolean => (env.EXAM_BASE_PROBLEMS_MERGE ?? "").trim().toLowerCase() !== "off";

/** その場所が共有の基準の作業ツリー（.claude/worktrees/brain-exam-main・EXAM_MAIN_WORKTREE）か */
export function isBaseWorktree(dir: string, env: Env = process.env): boolean {
  const d = resolve(dir).toLowerCase();
  const custom = env.EXAM_MAIN_WORKTREE?.trim();
  if (custom && d === resolve(custom).toLowerCase()) return true;
  return d.endsWith(`${sep}.claude${sep}worktrees${sep}brain-exam-main`.toLowerCase()) || d.endsWith("/.claude/worktrees/brain-exam-main");
}

/** --rebuild の書き先が基準の作業ツリーで問題数が減る時の断りの文（減らない・基準でない時は null） */
export function baseShrinkRefusal(dir: string, before: number, after: number, env: Env = process.env): string | null {
  if (!isBaseWorktree(dir, env) || after >= before) return null;
  return `書かない: 共有の基準（${dir}）の problems.json が ${before}問 → ${after}問 に減る（ほかの作業員の前の写しが消える）。基準の作業ツリーの外で --rebuild し、基準へは足すだけにする（前の回を作る時に係が id で足す）`;
}
