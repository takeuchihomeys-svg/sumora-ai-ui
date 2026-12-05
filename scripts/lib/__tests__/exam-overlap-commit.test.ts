// npx tsx scripts/lib/__tests__/exam-overlap-commit.test.ts
// 2026-12-05 作業員D: コードを直した後の積み直しは重なりと見ない（同じ commit の重ね流しと待ちの依頼だけ断る）
import { findOverlaps, overlapBlocks, codeChangedSince, type OverlapJob } from "../exam-overlap";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, detail ?? ""); } };
const E = {};
const done = (o: Partial<OverlapJob>): OverlapJob => ({ label: "prev", owner: "D", switch: "SW", only: "q1,q2", state: "済み", ...o });

t("同じ commit の重ね流しは断る", overlapBlocks(findOverlaps(["q1"], { label: "me", switch: "SW", headCommit: "aaa" }, [done({ headCommit: "aaa" })], E)).length === 1);
t("commit が違う（直した後）は断らない", overlapBlocks(findOverlaps(["q1"], { label: "me", switch: "SW", headCommit: "bbb" }, [done({ headCommit: "aaa" })], E)).length === 0);
t("commit の記録が無い古い依頼: 今の commit の時刻が前の依頼より新しければ断らない（今朝の3件の形）",
  overlapBlocks(findOverlaps(["q1"], { label: "me", switch: "SW", headCommit: "bbb", headCommitAtMs: Date.parse("2026-12-05T00:30:00Z") }, [done({ createdAt: "2026-12-04T14:34:00Z" })], E)).length === 0);
t("commit の記録が無く、今の commit が前の依頼より古ければ断る（同じコードの重ね流し）",
  overlapBlocks(findOverlaps(["q1"], { label: "me", switch: "SW", headCommit: "bbb", headCommitAtMs: Date.parse("2026-12-04T10:00:00Z") }, [done({ createdAt: "2026-12-04T14:34:00Z" })], E)).length === 1);
t("待っている依頼との重なりは commit が違っても断る", overlapBlocks(findOverlaps(["q1"], { label: "me", switch: "SW", headCommit: "bbb" }, [done({ state: "待ち", headCommit: "aaa" })], E)).length === 1);
t("違うスイッチは今まで通り断らない", overlapBlocks(findOverlaps(["q1"], { label: "me", switch: "OTHER", headCommit: "aaa" }, [done({ headCommit: "aaa" })], E)).length === 0);
t("EXAM_OVERLAP_SAME_COMMIT_ONLY=off で今まで通り全部断る", overlapBlocks(findOverlaps(["q1"], { label: "me", switch: "SW", headCommit: "bbb" }, [done({ headCommit: "aaa" })], { EXAM_OVERLAP_SAME_COMMIT_ONLY: "off" })).length === 1);
t("知らせの行には残る（codeChanged の印）", findOverlaps(["q1"], { label: "me", switch: "SW", headCommit: "bbb" }, [done({ headCommit: "aaa" })], E)[0]?.codeChanged === true);
t("codeChangedSince: 今の commit が分からない時は変わっていない扱い", codeChangedSince({ state: "済み", headCommit: "aaa" }, {}, E) === false);

console.log(`\nexam-overlap-commit: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
