// npx tsx scripts/lib/__tests__/exam-miss-layer.test.ts — 試験の外れの層（2026-12-01 作業員L・純関数）
import assert from "node:assert/strict";
import { missLayerOf, routeClassOf, countMissLayers, missLayerGaps, missLayerMorningLine } from "../exam-miss-layer";

assert.equal(routeClassOf("返信"), "reply"); assert.equal(routeClassOf("AIX:estimate_sheet"), "aix"); assert.equal(routeClassOf("2段:check"), "promise"); assert.equal(routeClassOf(""), null);
const base = { id: "q1", score: { pass: false, path: false }, path: { code: "AIX:estimate_sheet", ok: false }, brain: { material_missing: [], conductor_focus: { focus: "answer" }, check_order_type: "T8_cost" } };
assert.equal(missLayerOf({ ...base, score: { pass: true, path: true } }, ["返信"]), null, "通った行は数えない");
assert.equal(missLayerOf({ ...base, score: { pass: false, path: true } }, ["返信"])?.layer, "writer", "道は合っている＝書き手");
assert.equal(missLayerOf({ ...base, brain: { ...base.brain, material_missing: ["見積の内訳"] } }, ["返信"])?.layer, "linkage", "材料の不足を書いた＝連携");
assert.equal(missLayerOf({ ...base, brain: { ...base.brain, conductor_focus: { focus: "propose" } } }, ["返信"])?.layer, "conductor", "統括の重点が外れの道（AIX）を指した＝統括");
const b = missLayerOf(base, ["返信"])!;
assert.deepEqual([b.layer, b.foundation, b.scene], ["brain", "n.asks", "T8_cost"], "統括は返信を指していたのに AIX＝ブレイン");
assert.equal(missLayerOf({ ...base, brain: null }, ["返信"]), null, "ブレインの無い行は数えない");
const c = countMissLayers([b, b, { ...b, id: "q2" }, { ...b, layer: "writer" }]);
assert.deepEqual(c.byLayer, { linkage: 0, conductor: 0, brain: 3, writer: 1 });
assert.deepEqual(c.cells[0].ids, ["q1", "q2"]);
const g = missLayerGaps(c.cells, "2026-12-01", 3);
assert.deepEqual(g.map((x) => [x.cause, x.count, x.foundation, x.scene, x.closeBy]), [["brain", 3, "n.asks", "T8_cost", "count_down"]], "3回以上の欄だけ穴・閉じ方は数が減ったか");
assert.match(missLayerMorningLine(c.byLayer, 10), /外れ 4）: 連携 0（0%）・統括 0（0%）・ブレイン 3（75%）・書き手 1（25%）/);
console.log("exam-miss-layer ok 13");
