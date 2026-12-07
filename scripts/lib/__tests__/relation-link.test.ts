// 2026-12-01 作業員D（#878 ④つなぎ・⑤閉じる の数）
// 実行: npx tsx scripts/lib/__tests__/relation-link.test.ts
import assert from "node:assert/strict";
import { relationLinkOf, relationLinkQuality, marksOfDigest, pathOk, RELATION_MARKS } from "../relation-link";
import { LOOP_TABLE } from "../loop-table";
import { nightZeroCostSteps } from "../exam-night-jobs";

assert.deepEqual(RELATION_MARKS, ["relation_promise", "relation_reply_speed", "relation_deep", "relation_effect"]);
assert.deepEqual(marksOfDigest("a,relation_deep,b,relation_effect"), ["relation_deep", "relation_effect"]);
assert.deepEqual(marksOfDigest(null), []);
// 道の一致（check-conductor と同じ）
assert.equal(pathOk({ marks: [], decMode: "aix", decAction: "property_recommendation", staffAix: ["property_send"] }), true);
assert.equal(pathOk({ marks: [], decMode: "reply", decAction: null, staffAix: ["estimate_sheet"] }), false);
assert.equal(pathOk({ marks: [], decMode: "aix", decAction: "estimate_sheet", staffAix: [] }), false);
assert.equal(pathOk({ marks: [], decMode: "reply", decAction: null, staffAix: [] }), true);
const s = relationLinkOf(["x,relation_promise", "relation_promise,relation_deep", null], [
  { marks: ["relation_promise"], decMode: "aix", decAction: "estimate_sheet", staffAix: ["estimate_sheet"] },
  { marks: ["relation_promise", "relation_deep"], decMode: "reply", decAction: null, staffAix: ["estimate_sheet"] },
  { marks: [], decMode: "reply", decAction: null, staffAix: [] },
]);
assert.equal(s.rows.find((r) => r.mark === "relation_promise")?.held, 2);
assert.deepEqual(s.rows.find((r) => r.mark === "relation_promise"), { mark: "relation_promise", held: 2, heldTurns: 2, heldOk: 1 });
assert.deepEqual(s.anyHeld, { n: 2, ok: 1 });
assert.deepEqual(s.notHeld, { n: 1, ok: 1 });
const q = relationLinkQuality(s, "2026-12-01", "t");
assert.equal(q.find((r) => r.metric === "relation:path_match_held")?.value, 50);
assert.equal(q.find((r) => r.metric === "relation:held:relation_deep")?.value, 1);
// 輪の表の関係の地図 ②④ は晩の費用0の仕事の台本（自動）
const auto = new Set(nightZeroCostSteps("x.json").map((x) => x.args[0].replace(/^scripts\//, "").replace(/\.ts$/, "")));
for (const st of ["subdivide", "link"] as const) {
  const sc = LOOP_TABLE["関係の地図"][st];
  assert.ok(sc.length && sc.every((n) => auto.has(n)), `${st}: ${sc.join(",")}`);
}
console.log("relation-link: ok");
