// 実行: npx tsx app/lib/__tests__/prorated-rent.test.ts（台帳 #882 ③）
import assert from "node:assert/strict";
import { proratedRent, daysInMonth } from "../prorated-rent";

assert.equal(daysInMonth(2026, 12), 31); assert.equal(daysInMonth(2026, 11), 30); assert.equal(daysInMonth(2028, 2), 29);
// bb8af82a 11-12「12月分の日割り家賃は￥2870円/1日」（管理費込み 89,000 と見た時）
const dec = proratedRent(89_000, "2026-12-31")!;
assert.equal(dec.perDay, 2_870); assert.equal(dec.days, 1); assert.equal(dec.amount, 2_870);
// 1日入居は日割なし（会社の事実 prorated_rent）
assert.deepEqual(proratedRent(89_000, "2027-01-01"), { perDay: 2_870, days: 0, amount: 0, monthDays: 31 });
// 月の途中
assert.deepEqual(proratedRent(90_000, "2026-11-16"), { perDay: 3_000, days: 15, amount: 45_000, monthDays: 30 });
// 読めない
assert.equal(proratedRent(0, "2026-12-01"), null); assert.equal(proratedRent(80_000, "2026-02-30"), null); assert.equal(proratedRent(80_000, "12/31"), null);
console.log("prorated-rent: PASS");
