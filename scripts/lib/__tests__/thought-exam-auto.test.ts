// scripts/lib/__tests__/thought-exam-auto.test.ts — 2027-01-02 作業員W1（#1915）考えの試験の両方の脚の後に係が採点と予想の行を dry で回す口
//   実行: npx tsx scripts/lib/__tests__/thought-exam-auto.test.ts
//   見る事: 脚の名の読み／off が済んだら済んだ on 全部と組む・on が済んだら off が済んでいる時だけ／落ちた脚・もう控えのある組・計画に無い回は組まない／
//   引数に --write が無い・空白のある道は囲む／係の1本ごとの後の口から本当に呼ぶ
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { thoughtLegOf, legDoneOk, thoughtPairsReady, thoughtScoreArgv, thoughtPredictArgv, thoughtAutoOn, thoughtAutoLineOf, thoughtScoreDryFile } from "../thought-exam-auto";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };

t("脚の名: off・r<n>・ほかの名は null", () => {
  assert.deepEqual(thoughtLegOf("thx0102-1131-off"), { plan: "thx0102-1131", side: "off", run: null });
  assert.deepEqual(thoughtLegOf("thx0102-1131-r2"), { plan: "thx0102-1131", side: "on", run: 2 });
  for (const x of ["rt-main-0101", "thx0102-off", "thx0102-1131-r", "thx0102-1131-offx", ""]) assert.equal(thoughtLegOf(x), null, x);
});
t("済み＝codes が1つ以上で全部 0", () => {
  assert.ok(legDoneOk({ codes: [0] })); assert.ok(legDoneOk({ codes: [0, 0] }));
  for (const r of [{ codes: [1] }, { codes: [0, null] }, { codes: [] }, {}, null]) assert.ok(!legDoneOk(r as never));
});
const done = (xs: string[]) => (l: string) => xs.includes(l);
const none = () => false;
t("off が済んだら、済んだ on 全部と組む（済んでいない on は待つ）", () => {
  const ps = thoughtPairsReady("thx0102-1131-off", done(["thx0102-1131-off", "thx0102-1131-r1"]), [1, 2], none);
  assert.deepEqual(ps, [{ plan: "thx0102-1131", run: 1, on: "thx0102-1131-r1", off: "thx0102-1131-off" }]);
});
t("on が済んでも off が済んでいなければ組まない・off が済んでいれば組む", () => {
  assert.deepEqual(thoughtPairsReady("thx0102-1131-r2", done(["thx0102-1131-r2"]), [1, 2], none), []);
  assert.equal(thoughtPairsReady("thx0102-1131-r2", done(["thx0102-1131-r2", "thx0102-1131-off"]), [1, 2], none).length, 1);
});
t("落ちた脚（済みでない）・もう控えのある組・計画に無い回は組まない", () => {
  assert.deepEqual(thoughtPairsReady("thx0102-1131-r1", done(["thx0102-1131-off"]), [1, 2], none), []); // r1 が落ちた
  assert.deepEqual(thoughtPairsReady("thx0102-1131-off", done(["thx0102-1131-off", "thx0102-1131-r1"]), [1], (on) => on === "thx0102-1131-r1"), []); // もう回した
  assert.deepEqual(thoughtPairsReady("thx0102-1131-r3", done(["thx0102-1131-off", "thx0102-1131-r3"]), [1, 2], none), []); // 計画に r3 が無い
  assert.deepEqual(thoughtPairsReady("rt-main-0101", done(["rt-main-0101"]), [1], none), []);
});
t("引数: 採点と予想の行は dry（--write も --replace も無い）・空白のある道は \"\" で囲む", () => {
  const p = { plan: "thx0102-1131", run: 1, on: "thx0102-1131-r1", off: "thx0102-1131-off" };
  const dir = "C:/Users/架空 太郎/exam-cache/thought-exam/thx0102-1131";
  const a = thoughtScoreArgv(p, dir), b = thoughtPredictArgv(p, dir);
  for (const xs of [a, b]) { assert.ok(!xs.includes("--write") && !xs.includes("--replace")); assert.ok(xs.includes("scripts/thought-exam.ts")); for (const x of xs) if (/\s/.test(x)) assert.ok(x.startsWith("\"") && x.endsWith("\""), x); }
  assert.ok(a.includes("--score") && a.includes("--on=thx0102-1131-r1") && a.includes("--off=thx0102-1131-off") && a.some((x) => x.includes("run-1.manifest.json")));
  assert.ok(b.includes("--predict") && b.includes("--side=on") && b.some((x) => x.includes("problems.json")));
});
t("止める: EXAM_THOUGHT_SCORE_AUTO=off・既定は on", () => { assert.ok(thoughtAutoOn({})); assert.ok(!thoughtAutoOn({ EXAM_THOUGHT_SCORE_AUTO: "off" })); assert.ok(thoughtAutoOn({ EXAM_THOUGHT_SCORE_AUTO: "on" })); });
t("係の1行: 書かない事と控えの名・統括役の OK の後に --write", () => {
  const l = thoughtAutoLineOf({ plan: "p", run: 1, on: "thx0102-1131-r1", off: "thx0102-1131-off" }, { score: 0, predict: 2, sec: 12 });
  assert.ok(l.includes("dry・書かない") && l.includes("採点 済み") && l.includes("予想の行 落ちた（終わりの番号 2）") && l.includes(thoughtScoreDryFile("thx0102-1131-r1")) && l.includes("統括役の OK"));
  assert.ok(thoughtAutoLineOf({ plan: "p", run: 1, on: "a", off: "b" }, { score: null, predict: 0, sec: 180 }).includes("時間切れ"));
});
t("係（exam-conductor）が1本ごとの後にこの口を呼ぶ", () => {
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  assert.ok(src.includes("async function thoughtScoreAfterExam(") && src.includes("await thoughtScoreAfterExam(picked)"));
  const a = src.indexOf("nearResolveHook(picked, \"after\");"), k = src.indexOf("await thoughtScoreAfterExam(picked)"), i = src.indexOf("await reviewAfterExam(picked)");
  const once = src.indexOf("if (flag(\"once\")) return;", i);
  assert.ok(a > 0 && k > a && i > k, "解きの後・振り返りの前に呼ぶ（振り返りと --once は隣り合わせのまま）");
  assert.ok(once > i && src.slice(i, once).split("\n").length <= 2, "--once の前（1本だけ流す時も採点が出る）");
  assert.equal(src.split("await thoughtScoreAfterExam(").length, 2, "呼び出しは1か所だけ");
  assert.ok(!/thoughtScoreArgv\([^)]*\)[^;\n]*--write/.test(src), "係が --write を付けない");
});

console.log(`thought-exam-auto ok ${ok}`);
