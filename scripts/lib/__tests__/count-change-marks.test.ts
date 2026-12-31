// npx tsx scripts/lib/__tests__/count-change-marks.test.ts
import assert from "node:assert/strict";
import { countChangeMorningLine } from "../count-change-marks";
const m = [{ day: "2026-11-30", what: "x", switches: ["A", "B"] }];
assert.match(countChangeMorningLine("2026-11-30", m)!, /11-30 x（A・B）/);
assert.ok(countChangeMorningLine("2026-12-02", m), "3日の内");
assert.equal(countChangeMorningLine("2026-12-03", m), null, "3日を過ぎたら出さない");
assert.equal(countChangeMorningLine("2026-11-29", m), null, "前の日は出さない");
// 2026-12-31 統括役（#907 ②）: 下書きに入った割合の数え方の印は夕方の束の push の後の朝（1/1）から3日出る・前の日には出ない
assert.match(countChangeMorningLine("2027-01-01")!, /growth:writer_link:in_draft/, "1/1 の朝の1枚に出る");
assert.ok(!(countChangeMorningLine("2026-12-31") ?? "").includes("growth:writer_link:in_draft"), "12/31 の朝には出ない");
console.log("count-change-marks ok 6");
