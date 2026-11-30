// 2026-11-30 作業員L（輪の表）
// 実行: npx tsx scripts/lib/__tests__/loop-table.test.ts
import assert from "node:assert/strict";
import { loopCellsOf, loopCountsOf, loopGapsOf, loopMorningLine, scriptsReferencedIn, LOOP_TABLE } from "../loop-table";

assert.equal(Object.keys(LOOP_TABLE).length, 12, "分野12");
const t = { X: { find: ["a"], subdivide: ["b"], foundation: [], link: ["gone"], close: ["c"] } } as const;
const cells = loopCellsOf(new Set(["a", "c"]), (n) => n !== "gone", t);
assert.deepEqual(cells.map((x) => x.state), ["自動", "手", "無い", "無い", "自動"], "自動＝回っている・手＝あるが人・無い＝台本なし（消えた台本も無い）");
assert.deepEqual(loopCountsOf(cells), { 自動: 2, 手: 1, 無い: 2 });
const g = loopGapsOf(cells, "2026-11-30");
assert.equal(g.length, 3); assert.ok(g.every((x) => x.cause === "unknown" && x.source === "found_gap"));
assert.ok(g.some((x) => x.what === "輪の段が手: X②細分化の案"));
assert.ok(loopMorningLine(cells).includes("自動 2・手 1・無い 2"));
assert.deepEqual(scriptsReferencedIn('run("scripts/foo-bar.ts"); await import("./baz-q"); // scripts/foo-bar.ts'), ["foo-bar", "baz-q"]);
console.log("loop-table ok 5");
