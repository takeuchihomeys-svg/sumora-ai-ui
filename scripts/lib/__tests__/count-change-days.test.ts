// scripts/lib/count-change-days.ts（数え方の変わり目の表）＋記録だけの4本を既定 on にした事（11/29 統括役の決め）
// 実行: npx tsx scripts/lib/__tests__/count-change-days.test.ts
import assert from "node:assert/strict";
import { recentCountChanges, COUNT_CHANGE_DAYS } from "../count-change-days";
import { watchAixRecordV2On } from "../../../app/lib/aix-record";
import { watchWriterDeviceFirstOn } from "../../../app/lib/staff-writer";
import { brainHealthLedgerOn } from "../brain-health";

assert.equal(recentCountChanges("2026-11-29").length, 5, "on にした当日");
assert.equal(recentCountChanges("2026-12-01").length, 5, "2日後まで出す");
assert.equal(recentCountChanges("2026-12-02").length, 0, "3日後は出さない");
assert.equal(recentCountChanges("2026-11-28").length, 0, "前の日には出さない");
// 既定 on・=off で止まる（記録だけ）
for (const [name, f] of [["WATCH_AIX_RECORD_V2", watchAixRecordV2On], ["WATCH_WRITER_DEVICE_FIRST", watchWriterDeviceFirstOn], ["BRAIN_HEALTH_LEDGER", brainHealthLedgerOn]] as const) {
  assert.equal(f({}), true, `${name} 既定 on`); assert.equal(f({ [name]: "off" }), false, `${name}=off で止まる`); assert.equal(f({ [name]: "OFF " }), false);
  assert.ok(COUNT_CHANGE_DAYS.some((c) => c.switch === name), `${name} は変わり目の表にある`);
}
console.log("count-change-days: PASS");
