// 実行: npx tsx scripts/lib/__tests__/exam-material-effect.test.ts（台帳 #683・統括の材料の目録から スイッチ→効く材料→効く問題）
import assert from "node:assert/strict";
import { matsOfRow, materialDiff, inferSwitchMaterialEffects, matMarkDisagreements, matMarkDisagreeWhy, type MatRun } from "../exam-material-effect";

const M = (o: Record<string, number>) => new Map(Object.entries(o));
// 結果の1行の目録
assert.deepEqual([...matsOfRow({ brain: { conductor_brief: { extra: { materials: [{ k: "status", n: 56 }, { k: "timing", n: 311 }] } } } })!], [["status", 56], ["timing", 311]]);
assert.equal(matsOfRow({ brain: null }), null);
// 違い: on にだけある・字数が違う（off にだけある材料は数えない）
assert.deepEqual(materialDiff(M({ a: 1, b: 2, c: 3 }), M({ a: 1, b: 5, d: 9 })), ["b", "c"]);

const off = new Map([["q1", M({ status: 50, timing: 10, customerState: 100 })], ["q2", M({ status: 50, timing: 10, customerState: 80 })], ["q3", M({ status: 50, timing: 10, customerState: 90 })]]);
const runs: MatRun[] = [
  // SW_A: customerState が伸びる（2問）・時刻はいつも変わる
  { label: "a", switches: ["SW_A"], rows: [{ id: "q1", mats: M({ status: 50, timing: 11, customerState: 140 }) }, { id: "q2", mats: M({ status: 50, timing: 12, customerState: 120 }) }, { id: "q3", mats: M({ status: 50, timing: 13, customerState: 90 }) }] },
  // SW_B: 新しい材料 applyRoute（2問）・印は数えない
  { label: "b", switches: ["SW_B"], rows: [{ id: "q1", mats: M({ status: 50, timing: 14, customerState: 100, applyRoute: 30, "mark.x": 5 }) }, { id: "q2", mats: M({ status: 50, timing: 15, customerState: 80, applyRoute: 31, "mark.x": 5 }) }] },
  // 同時に on が多すぎる回は数えない
  { label: "c", switches: ["S1", "S2", "S3", "S4"], rows: [{ id: "q1", mats: M({ status: 50, timing: 16, customerState: 100, zz: 1 }) }, { id: "q2", mats: M({ status: 50, timing: 16, customerState: 80, zz: 1 }) }] },
  // 1問だけの効きは数えない（minN=2）
  { label: "d", switches: ["SW_D"], rows: [{ id: "q3", mats: M({ status: 50, timing: 17, customerState: 90, solo: 1 }) }] },
];
const r = inferSwitchMaterialEffects(runs, (id) => off.get(id));
assert.ok(r.noise.includes("timing") && r.noise.includes("mark.x"), r.noise.join(","));
assert.deepEqual(r.effects.SW_A, { materials: [{ k: "customerState", n: 2 }], problems: ["q1", "q2"] });
assert.deepEqual(r.effects.SW_B, { materials: [{ k: "applyRoute", n: 2 }], problems: ["q1", "q2"] });
assert.equal(r.effects.S1, undefined); assert.equal(r.effects.SW_D, undefined);
// off の回が無い問題は比べない
assert.deepEqual(inferSwitchMaterialEffects(runs, () => undefined).effects, {});
// 朝の1枚: 目録の推定と印の推定の食い違い（記録だけ）
const ds = matMarkDisagreements({
  A: { marks: [], matEffect: { materials: [{ k: "applyRoute", n: 5 }], problems: ["q1", "q2"] } },
  B: { marks: [{ mark: "x" }], marked: ["q9"], matEffect: { materials: [{ k: "customerState", n: 2 }], problems: ["q1", "q2"] } },
  C: { marks: [{ mark: "y" }], marked: ["q1"], matEffect: { materials: [{ k: "aixHistory", n: 2 }], problems: ["q1", "q3"] } },
  D: { marks: [{ mark: "z" }], marked: ["q1"] },
});
assert.deepEqual(ds.map((d) => [d.sw, d.kind]), [["A", "no_mark"], ["B", "apart"]]);
assert.ok(matMarkDisagreeWhy(ds)!.startsWith("2件: A（印なしで材料が動く・applyRoute）"));
assert.equal(matMarkDisagreeWhy([]), null);
console.log("exam-material-effect: PASS");
