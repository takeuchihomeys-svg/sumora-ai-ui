// npx tsx app/lib/__tests__/promise-owner-1202.test.ts
// 2026-12-02 作業員L 2代目（竹内さんの決め 12/02 昼）: #78 確認の結果で探す約束は閉じない（PROMISE_PICKUP_NO_CHECK_CLOSE）／
//   #69 見積の約束の後に募集終了＝別のお部屋の見積として残す（PROMISE_ESTIMATE_KEEP_ALT）。どちらも既定 off は今と同じ
import assert from "node:assert/strict";
import { promiseFulfilledBy, promisePickupNoCheckCloseOn, aixFulfilsPromise } from "../promise-drop-watch";
import { planPromiseCompletion, planEstimateCarryOver, promiseEstimateKeepAltOn, ESTIMATE_ALT_HEADLINE, PROMISE_MUST_MARK } from "../promise-calendar";

// ── #78 ──
const ON78 = { PROMISE_PICKUP_NO_CHECK_CLOSE: "on" }, OFF = {};
assert.equal(promisePickupNoCheckCloseOn(OFF), false, "既定 off");
assert.equal(aixFulfilsPromise("property_check_result", /property|recommend|check_result|estimate|pickup/, true), false, "探す約束（on）は確認の結果で閉じない（property の語にも当たらない）");
assert.equal(aixFulfilsPromise("property_check_result", /property|recommend|check_result|estimate|pickup/, false), true, "off は今と同じ");
assert.equal(aixFulfilsPromise("property_send", /property|recommend|check_result|estimate|pickup/, true), true, "物件の AIX は今まで通り閉じる");
const pk = { at: "2026-11-22T05:26:00Z", kind: "pickup" as const, text: "条件に合うお部屋お探しさせて頂きます。" };
const checkOnly = { msgs: [], aix: [{ aix_type: "property_check_result", sent_at: "2026-11-22T09:00:00Z", created_at: "2026-11-22T09:00:00Z" }], sent: [] };
assert.deepEqual(promiseFulfilledBy(pk, checkOnly as never, { env: OFF }), { by: "aix:property_check_result", at: "2026-11-22T09:00:00Z" }, "off: 物件確認したで探す約束が閉じる（今）");
assert.equal(promiseFulfilledBy(pk, checkOnly as never, { env: ON78 }), null, "on: 物件確認したでは探す約束は閉じない");
const withSend = { ...checkOnly, aix: [...checkOnly.aix, { aix_type: "property_send", sent_at: "2026-11-22T11:00:00Z", created_at: "2026-11-22T11:00:00Z" }] };
assert.deepEqual(promiseFulfilledBy(pk, withSend as never, { env: ON78 }), { by: "aix:property_send", at: "2026-11-22T11:00:00Z" }, "on: 物件を送れば閉じる");
const ck = { at: "2026-11-22T05:26:00Z", kind: "check" as const, text: "募集状況確認させて頂きます。" };
assert.deepEqual(promiseFulfilledBy(ck, checkOnly as never, { env: ON78 }), { by: "aix:property_check_result", at: "2026-11-22T09:00:00Z" }, "確認の約束は物件確認したで閉じる（変えない）");
console.log("promise-owner-1202 #78 ok 9");

// ── #69 ──
const ON69 = { PROMISE_ESTIMATE_KEEP_ALT: "on" };
assert.equal(promiseEstimateKeepAltOn(OFF), false, "既定 off");
const est = { id: 7, event_type: "estimate_sheet", notes: `${PROMISE_MUST_MARK}御見積書送付\n2026-11-22 の約束`, is_done: false };
const estNamed = { id: 8, event_type: "estimate_sheet", notes: `${PROMISE_MUST_MARK}御見積書送付（Aマンション）`, is_done: false };
const gone = [{ kind: "confirmation_reported" as const, checkPattern: "unavailable" }];
assert.deepEqual(planPromiseCompletion(gone, [est, estNamed], OFF), [7], "off: 募集終了で物件名の無い見積の約束を閉じる（今）");
assert.deepEqual(planEstimateCarryOver(gone, [est, estNamed], OFF), [], "off は付け替えない");
assert.deepEqual(planPromiseCompletion(gone, [est, estNamed], ON69), [], "on: 閉じない");
const carry = planEstimateCarryOver(gone, [est, estNamed], ON69);
assert.deepEqual(carry.map((c) => c.id), [7], "物件名のある見積の約束は付け替えない");
assert.equal(carry[0].notes, `${PROMISE_MUST_MARK}${ESTIMATE_ALT_HEADLINE}\n2026-11-22 の約束`, "【必ず】と2行目は残し、見出しだけ「別のお部屋」に");
// 付け替えた後の行は、次の募集終了の報告でも閉じない（見出しに（）がある）・付け替えもしない
const after = { ...est, notes: carry[0].notes };
assert.deepEqual(planPromiseCompletion(gone, [after], OFF), [], "付け替えた行は off に戻しても募集終了では閉じない");
assert.deepEqual(planEstimateCarryOver(gone, [after], ON69), []);
assert.deepEqual(planEstimateCarryOver([{ kind: "confirmation_reported" as const, checkPattern: "available" }], [est], ON69), [], "募集中の報告では付け替えない");
console.log("promise-owner-1202 #69 ok 9");
