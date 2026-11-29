// 実行: npx tsx scripts/lib/__tests__/exam-route-misread.test.ts（台帳 #657・試験の問題の今どこの読み違い）
import assert from "node:assert/strict";
import { goldAixOf, examRouteMisreadOf, examMisreadPairs, examMisreadSummary } from "../exam-route-misread";

assert.equal(goldAixOf(["2段:check", "AIX:estimate_sheet", "AIX:property_check_result"]), "estimate_sheet");
assert.equal(goldAixOf(["AIX:左右", "返信"]), null);

const at = "2026-11-20T03:00:00Z";
const ago = (d: number) => new Date(Date.parse(at) - d * 864e5).toISOString();
// 御見積書を送った後なのに 提案中＝送付の床の読み違い
const a = examRouteMisreadOf({ id: "q1", at, node: "proposing", branch: null, aix: [{ aix_type: "estimate_sheet", created_at: ago(2) }], accept: ["返信"] })!;
assert.equal(a.floor, "after_estimate"); assert.equal(a.move, "unknown");
// 30日より前の送付は数えない・問題より後の送付も数えない
assert.equal(examRouteMisreadOf({ id: "q2", at, node: "proposing", branch: null, aix: [{ aix_type: "estimate_sheet", created_at: ago(40) }, { aix_type: "estimate_sheet", created_at: ago(-1) }], accept: [] })!.floor, null);
// 駅が読めていない問題は数えない
assert.equal(examRouteMisreadOf({ id: "q3", at, node: null, branch: null, aix: [], accept: ["AIX:estimate_sheet"] }), null);
// 正解の一手で照らす（読んだ駅の次の一手なら match）
const b = examRouteMisreadOf({ id: "q4", at, node: "interested", branch: null, aix: [], accept: ["AIX:estimate_sheet"] })!;
assert.equal(b.goldAix, "estimate_sheet"); assert.equal(b.move, "match");
const c = examRouteMisreadOf({ id: "q5", at, node: "pickup", branch: null, aix: [], accept: ["AIX:estimate_sheet"] })!;
assert.notEqual(c.move, "match");
// 組の数え（match・unknown は数えない）
const pairs = examMisreadPairs([a, b, c, { ...c, id: "q6" }]);
assert.equal(pairs[0].n, 2); assert.ok(pairs[0].pair.startsWith("pickup｜正解 estimate_sheet:"), pairs[0].pair);
// 2026-11-30 ①: 提案中で正解が見積書は合う（読み違いに数えない）
assert.equal(examRouteMisreadOf({ id: "q7", at, node: "proposing", branch: null, aix: [], accept: ["AIX:estimate_sheet"] })!.move, "match");
assert.ok(pairs.some((p) => p.pair === "proposing｜送付の床: after_estimate" && p.ids.join() === "q1"));
assert.ok(!pairs.some((p) => p.pair.startsWith("interested")));
assert.deepEqual(examMisreadSummary([a, b, c]), { n: 3, moveJudged: 2, moveMatch: 1, floorMiss: 1 });
console.log("exam-route-misread: PASS");
