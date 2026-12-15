// npx tsx app/lib/__tests__/promise-pickup-property-only.test.ts
// 2026-12-15 作業員W2（台帳 #671・竹内さんの決め 12/02 7ea473e8）: 見張りの探す約束の閉じ方をカレンダー（properties_sent だけ）に揃える
//   PROMISE_PICKUP_PROPERTY_ONLY_CLOSE 既定 off＝今と同じ
import assert from "node:assert/strict";
import { promiseFulfilledBy, promisePickupPropertyOnlyCloseOn, aixFulfilsPromise, PICKUP_CLOSE_AIX_RE } from "../promise-drop-watch";
import { STAGED_SWITCHES } from "../switch-stage";

const RE = /property|recommend|check_result|estimate|pickup/;
const ON = { PROMISE_PICKUP_PROPERTY_ONLY_CLOSE: "on" }, OFF = {};
let n = 0;
const ok = (f: () => void) => { f(); n++; };

ok(() => assert.equal(promisePickupPropertyOnlyCloseOn(OFF), false, "既定 off"));
ok(() => assert.equal(promisePickupPropertyOnlyCloseOn(ON), true));
ok(() => assert.equal(STAGED_SWITCHES.some((s) => s.name === "PROMISE_PICKUP_PROPERTY_ONLY_CLOSE" && s.defaultStage.kind === "off"), true, "段の表に載っている"));
// カレンダーの properties_sent（action-ledger）の AIX 4つは閉じる
for (const t of ["property_send", "property_recommendation", "property_send_new_arrival", "property_send_widen"]) ok(() => assert.equal(aixFulfilsPromise(t, RE, true, true), true, t));
// それ以外は閉じない
for (const t of ["estimate_sheet", "property_check_result", "property_inquiry", "pickup_reminder", "viewing_schedule"]) ok(() => assert.equal(aixFulfilsPromise(t, RE, true, true), false, t));
// off は今と同じ（見積書でも閉じる）
ok(() => assert.equal(aixFulfilsPromise("estimate_sheet", RE, true), true, "off: 見積書で閉じる（今）"));
ok(() => assert.equal(PICKUP_CLOSE_AIX_RE.test("property_check_result"), false));

const pk = { at: "2026-11-22T05:26:00Z", kind: "pickup" as const, text: "条件に合うお部屋お探しさせて頂きます。" };
const estOnly = { msgs: [], aix: [{ aix_type: "estimate_sheet", sent_at: "2026-11-22T09:00:00Z", created_at: "2026-11-22T09:00:00Z" }], sent: [] };
ok(() => assert.deepEqual(promiseFulfilledBy(pk, estOnly as never, { env: OFF }), { by: "aix:estimate_sheet", at: "2026-11-22T09:00:00Z" }, "off: 見積書で探す約束が閉じる（今）"));
ok(() => assert.equal(promiseFulfilledBy(pk, estOnly as never, { env: ON }), null, "on: 見積書では探す約束は閉じない"));
const withSend = { ...estOnly, aix: [...estOnly.aix, { aix_type: "property_send_new_arrival", sent_at: "2026-11-22T11:00:00Z", created_at: "2026-11-22T11:00:00Z" }] };
ok(() => assert.deepEqual(promiseFulfilledBy(pk, withSend as never, { env: ON }), { by: "aix:property_send_new_arrival", at: "2026-11-22T11:00:00Z" }, "on: 物件を送れば閉じる"));
// 見積の約束は変えない
const es = { at: "2026-11-22T05:26:00Z", kind: "estimate" as const, text: "見積書お送りさせて頂きます。" };
ok(() => assert.deepEqual(promiseFulfilledBy(es, estOnly as never, { env: ON }), { by: "aix:estimate_sheet", at: "2026-11-22T09:00:00Z" }, "見積の約束は見積書で閉じる（変えない）"));
console.log(`promise-pickup-property-only ok ${n}`);
