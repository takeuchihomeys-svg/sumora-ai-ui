// 実行: npx tsx scripts/lib/__tests__/backplan-gap.test.ts（#745 逆算の計画と竹内さんの一手）
import assert from "node:assert/strict";
import { backplanFitOf, moveAixOf, toBackplanTurns } from "../backplan-gap";

assert.equal(backplanFitOf("pickup", "aix:property_send"), "合う");
assert.equal(backplanFitOf("proposing", "AIX:estimate_sheet"), "合う");
assert.equal(backplanFitOf("estimate", "AIX:viewing_invite"), "合う");
assert.equal(backplanFitOf("estimate", "AIX:application_push"), "内覧なしの道");
assert.equal(backplanFitOf("proposing", "AIX:property_send"), "同じ駅");
assert.equal(backplanFitOf("viewing_scheduled", "AIX:meeting_place"), "同じ駅");
assert.equal(backplanFitOf("hearing", "返信"), "一手でない");
assert.equal(backplanFitOf(null, "AIX:estimate_sheet"), "一手でない");
assert.equal(moveAixOf("reply:invite_viewing"), "viewing_invite");
assert.equal(moveAixOf("2段:check"), "property_check_result");
const ts = toBackplanTurns([{ conv: "a", act: "aix:property_send", axes: {}, node: "pickup" }, { conv: "b", act: "返信", axes: {}, node: "pickup" }]);
assert.deepEqual(ts.map((t) => t.act), ["合う"]);
console.log("backplan-gap: PASS");
