// scripts/lib/move-in-later-reach.ts の試験（#737・2026-12-16 作業員W3）
// 実行: npx tsx scripts/lib/__tests__/move-in-later-reach.test.ts
import assert from "node:assert/strict";
import { staffMoveOf, decidedMoveOf, moveInLaterReachSummary, bandOf } from "../move-in-later-reach";
assert.equal(staffMoveOf("property_send", ""), "search");
assert.equal(staffMoveOf(null, "条件に合うお部屋ピックアップさせて頂きます！！"), "search");
assert.equal(staffMoveOf(null, "1月頃から本格的にお探しさせて頂きます"), "search"); // 探す語があれば時期の約束でも search（語の重なりは search を先に）
assert.equal(staffMoveOf(null, "時期が近づきましたら改めてご連絡させて頂きます"), "tell");
assert.equal(staffMoveOf(null, "承知いたしました！！"), "other");
assert.equal(decidedMoveOf(40, false), "search");
assert.equal(decidedMoveOf(null, false), "search");
assert.equal(decidedMoveOf(200, false), "tell");
assert.equal(decidedMoveOf(200, true), "search");
assert.equal(bandOf(110), "≤110日"); assert.equal(bandOf(111), ">110日"); assert.equal(bandOf(null), "不明");
const s = moveInLaterReachSummary([
  { conv8: "a", days: 40, earlyOk: false, staff: "search", takeuchi: true },
  { conv8: "b", days: 200, earlyOk: false, staff: "tell", takeuchi: false },
  { conv8: "c", days: null, earlyOk: false, staff: "other", takeuchi: false },
]);
assert.deepEqual([s.n, s.nTakeuchi, s.judged, s.other, s.offAgree, s.onAgree, s.flips], [3, 1, 2, 1, 1, 2, 2]);
// 悪い入力: 空
assert.equal(moveInLaterReachSummary([]).judged, 0);
console.log("move-in-later-reach ok 16");
