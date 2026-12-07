// npx tsx scripts/lib/__tests__/count-change-marks.test.ts
import assert from "node:assert/strict";
import { countChangeMorningLine } from "../count-change-marks";
const m = [{ day: "2026-11-30", what: "x", switches: ["A", "B"] }];
assert.match(countChangeMorningLine("2026-11-30", m)!, /11-30 x（A・B）/);
assert.ok(countChangeMorningLine("2026-12-02", m), "3日の内");
assert.equal(countChangeMorningLine("2026-12-03", m), null, "3日を過ぎたら出さない");
assert.equal(countChangeMorningLine("2026-11-29", m), null, "前の日は出さない");
console.log("count-change-marks ok 4");
