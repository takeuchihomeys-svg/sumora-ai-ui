// 実行: npx tsx scripts/lib/__tests__/night-checks-1130.test.ts
import assert from "node:assert/strict";
import { floorResetSideOf, sendsAfterEstimate, isOtherAsk, otherAskActOf } from "../night-checks-1130";

// ① 次の一手の側
assert.equal(floorResetSideOf("property_send"), "before_estimate");
assert.equal(floorResetSideOf("estimate_sheet"), "before_estimate"); // 新しい部屋の見積＝気に入った の駅の一手
assert.equal(floorResetSideOf("property_check_result"), "before_estimate");
assert.equal(floorResetSideOf("viewing_invite"), "estimate_or_after");
assert.equal(floorResetSideOf("meeting_place"), "estimate_or_after");
assert.equal(floorResetSideOf("zenryoku_support"), "unknown");
assert.equal(floorResetSideOf(null), "unknown");
// 見積の後の新しい送付（30日の内・1つの見積につき1回）
const d = (n: number) => new Date(Date.parse("2026-11-01T00:00:00Z") + n * 864e5).toISOString();
assert.deepEqual(sendsAfterEstimate([{ aix_type: "property_send", at: d(0) }, { aix_type: "estimate_sheet", at: d(1) }, { aix_type: "property_recommendation", at: d(2) }, { aix_type: "property_send", at: d(3) }, { aix_type: "estimate_sheet", at: d(4) }, { aix_type: "property_send", at: d(40) }]), [d(2)]);
// ② 他にありますか
for (const t of ["ありがとうございます。\n他まだありますでしょうか？", "他に物件ありますか？", "ほかにもありますか", "他の物件も見たいです"]) assert.ok(isOtherAsk(t), t);
for (const t of ["他社で内見しました", "ありがとうございます", "他の方の申込はありますか"]) assert.ok(!isOtherAsk(t), t);
assert.equal(otherAskActOf(["property_recommendation", "zenryoku_support"]), "左右");
assert.equal(otherAskActOf(["property_send"]), "左だけ");
assert.equal(otherAskActOf(["zenryoku_support"]), "右だけ");
assert.equal(otherAskActOf([]), "返信");
assert.equal(otherAskActOf(["estimate_sheet"]), "ほかの AIX");
console.log("night-checks-1130: PASS");
