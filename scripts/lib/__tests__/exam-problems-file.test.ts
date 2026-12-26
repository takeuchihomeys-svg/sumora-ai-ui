// scripts/lib/__tests__/exam-problems-file.test.ts — brain-exam の --problems=<path>（台帳 #1682 ②・統括役の決め 12/26 ③）の道の選び。LLM 0・DB 0
//   実行: npx tsx scripts/lib/__tests__/exam-problems-file.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PROBLEMS_FILE, problemsFileOf } from "../exam-problems-file";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };

t("付けない＝今まで通り（path null・断らない）", () => {
  assert.deepEqual(problemsFileOf(["--label=x", "--stage=brain"]), { path: null, refuse: null });
});
t("付ける＝その置き場（相対も絶対も・引用符は外す）", () => {
  assert.deepEqual(problemsFileOf(["--label=x", "--problems=C:/cache/full-record-solve/problems-2026-12-27.json"]), { path: "C:/cache/full-record-solve/problems-2026-12-27.json", refuse: null });
  assert.equal(problemsFileOf(["--problems=\"a/b.json\""]).path, "a/b.json");
});
t("problems.json そのもの（書き方の違いも）は付けないのと同じ＝道は1つ", () => {
  for (const p of [DEFAULT_PROBLEMS_FILE, "./scripts/brain-exam/problems.json", "scripts\\brain-exam\\problems.json"]) assert.deepEqual(problemsFileOf([`--problems=${p}`]), { path: null, refuse: null }, p);
});
t("悪い入力は断る（空・.json でない・spec.json・2つ）", () => {
  for (const a of [["--problems="], ["--problems"], ["--problems=x.txt"], ["--problems=scripts/brain-exam/spec.json"], ["--problems=a.json", "--problems=b.json"]]) {
    const r = problemsFileOf(a);
    assert.equal(r.path, null, a.join(" "));
    assert.ok(r.refuse && r.refuse.length > 5, a.join(" "));
  }
});
t("前の取り置き（--baseline の形のどれでも）と RAG の選びは一緒に使わない", () => {
  for (const b of ["--baseline=main", "--baseline-only", "--baseline-refresh", "--baseline=main@abc123"]) {
    const r = problemsFileOf(["--problems=a.json", b]);
    assert.equal(r.path, null, b); assert.match(String(r.refuse), /baseline/, b);
  }
  const s = problemsFileOf(["--problems=a.json", "--select=rag"]);
  assert.equal(s.path, null); assert.match(String(s.refuse), /select/);
  // 付けない時は今まで通り（--baseline も --select も断らない）
  assert.deepEqual(problemsFileOf(["--baseline=main", "--select=rag"]), { path: null, refuse: null });
});
t("brain-exam.ts の配線（構造）: 口を読む・読む関数が別の置き場を先に見る・main の頭で断る・meta に残す・前の取り置きの写しは problems.json のまま", () => {
  const src = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
  assert.match(src, /from "\.\/lib\/exam-problems-file"/);
  assert.match(src, /const PROBLEMS_PICK = problemsFileOf\(process\.argv\.slice\(2\)\)/);
  const load = src.slice(src.indexOf("function loadProblems(): ExamProblem[] {"));
  const iCustom = load.indexOf("PROBLEMS_PICK.path"), iShared = load.indexOf("sharedProblemsEnabled()");
  assert.ok(iCustom > 0 && iShared > 0 && iCustom < iShared, "別の置き場の道は共有の置き場の道より先");
  assert.match(load.slice(iCustom, iShared), /dropScenePii\(/, "別の置き場の道も場面の印の門を通す");
  const main = src.slice(src.indexOf("async function main() {"));
  assert.ok(main.indexOf("PROBLEMS_PICK.refuse") > 0 && main.indexOf("PROBLEMS_PICK.refuse") < main.indexOf("setupLlmTest"), "断りは LLM の入口より前");
  assert.match(src, /problemsFile: PROBLEMS_PICK\.path/);
  assert.match(src, /const PROBLEMS_FILE = DEFAULT_PROBLEMS_FILE;/);
});

console.log(`\n${pass} ok / ${fail} ng`);
if (fail) process.exit(1);
