// 2026-12-02 作業員L 2代目（統括役の決め②: 鍵が要る読みの欠けが前と今で違う問題は「悪化」と言わず「材料の差」）
// 実行: npx tsx scripts/lib/__tests__/exam-material-diff.test.ts
import assert from "node:assert/strict";
import { splitWorse, materialDiffOf, type RowLite } from "../exam-conductor-core";
import { switchReasonOf, planDraftOf, notOnGapsOf, type ExamGroup } from "../not-on-subdivide";

const R = (id: string, rep: number, pass: boolean, matGap?: number): RowLite => ({ id, rep, score: { pass }, ...(matGap == null ? {} : { matGap }) });
// 前は欠け無しで合格・今は欠けありで外れ＝材料の差
assert.equal(materialDiffOf("q1", [R("q1", 1, false, 3)], [R("q1", 1, true, 0)]), true);
// 両方とも欠けあり＝比べは公平
assert.equal(materialDiffOf("q1", [R("q1", 1, false, 2)], [R("q1", 1, true, 4)]), false);
// 両方とも欠け無し
assert.equal(materialDiffOf("q1", [R("q1", 1, false, 0)], [R("q1", 1, true, 0)]), false);
// 前に印が無い（古い答案）・今に欠けあり＝材料の差とみる／今も欠け無し＝差にしない
assert.equal(materialDiffOf("q1", [R("q1", 1, false, 1)], [R("q1", 1, true)]), true);
assert.equal(materialDiffOf("q1", [R("q1", 1, false, 0)], [R("q1", 1, true)]), false);
// 前だけ欠けあり（前は材料が無いのに合格・今は材料が入って外れ）も差
assert.equal(materialDiffOf("q1", [R("q1", 1, false, 0)], [R("q1", 1, true, 2)]), true);
console.log("exam-material-diff 見分け ok 6");

const sw = splitWorse([R("q1", 1, false, 3), R("q2", 1, false, 0)], [R("q1", 1, true, 0), R("q2", 1, true, 0)], new Set());
assert.deepEqual(sw.sure.map((x) => x.id), ["q2"], "欠けが同じ q2 は確かな悪化のまま");
assert.deepEqual(sw.material.map((x) => x.id), ["q1"], "q1 は材料の差（悪化と言わない）");
assert.ok(sw.material[0].why.includes("鍵が要る読みの欠けが前と今で違う"));
process.env.EXAM_MATERIAL_DIFF = "off";
assert.deepEqual(splitWorse([R("q1", 1, false, 3)], [R("q1", 1, true, 0)], new Set()).sure.map((x) => x.id), ["q1"], "=off で今まで通り");
delete process.env.EXAM_MATERIAL_DIFF;
console.log("exam-material-diff 悪化の分け ok 4");

// not-on-subdivide の理由の型「材料の差」
const G: ExamGroup = { label: "a", switch: "SW", owner: "作業員A", at: "2026-12-02T15:00:00Z", only: "q1,q2,q3", guards: ["q3"], repeat: 2, env: { SW: "on" }, verdict: "確かな悪化0（比べた 3/3問）・材料の差 1（q1 …）", worse: 0, better: 0, pass: "2→2", materialDiff: [{ id: "q1" }] };
const v = switchReasonOf("SW", [G], [G]);
assert.equal(v.reason, "material_diff"); assert.deepEqual(v.worseIds, ["q1"]);
const d = planDraftOf(v, [G], "2026-12-03")!;
assert.equal(d.label, "n-s-mat-1203"); assert.ok(d.args.includes("--only=q1,q3") && d.args.includes("--repeat=2"));
assert.deepEqual(notOnGapsOf([v], [], "2026-12-03").map((g) => [g.what, g.cause, g.examIds.join(",")]), [["材料の差: SW", "material", "q1"]]);
// 悪化がある組は悪化が先
assert.equal(switchReasonOf("SW", [G, { ...G, label: "b", verdict: "確かな悪化 1（q2 …）", worse: 1, worseSure: [{ id: "q2" }] }], [G]).reason, "worse");
console.log("exam-material-diff 理由の型 ok 6");
