// 実行: npx tsx app/lib/__tests__/implicit-move-back.test.ts（台帳 #882・竹内さんの決定 11/29 b12dfc4b・実物の形）
import assert from "node:assert/strict";
import { implicitMoveBackAt, CANCEL_TEXT_RE } from "../implicit-move-back";

// 331b0338: 8/23 申込へ＋本人確認書類 → 8/31 お客様の辞退・スタッフのキャンセル → 10/03 段階の記録（提案→内覧）・今は内覧
const r331 = implicitMoveBackAt({
  status: "viewing", isPostApply: false, statusManualBackAt: null, deepseekCutoffAt: null, applicationAt: "2026-08-23T13:45:32.890Z",
  messages: [
    { at: "2026-08-30T05:31:00Z", sender: "staff", text: "無事審査も通過出来ましたので" },
    { at: "2026-08-31T08:44:00Z", sender: "customer", text: "ご連絡おそくなってすいません。 少し考えたいので今回は辞退させていただきます。" },
    { at: "2026-08-31T10:52:00Z", sender: "staff", text: "かしこまりました。 お部屋のお申込みキャンセルさせていただきます。" },
  ],
  stageHistory: [{ at: "2026-10-03T08:29:00Z", toStatus: "viewing" }],
});
assert.ok(r331); assert.equal(r331!.basis, "cancel_text"); assert.equal(r331!.backAt, "2026-08-31T08:44:00.000Z", "取りやめの文と段階の記録の早い方");
assert.ok(CANCEL_TEXT_RE.test("無事審査も通過出来ましたので") === false, "審査通過の知らせは取りやめではない");
// 8b260f7e: 申込へだけ・取りやめの文も段階の記録も無い＝戻さない（推測で時刻を作らない）
assert.equal(implicitMoveBackAt({ status: "viewing", applicationAt: "2026-07-17T02:53:09Z", messages: [{ at: "2026-07-20T00:00:00Z", sender: "staff", text: "新着のお部屋お送りします" }], stageHistory: [] }), null);
// 2026-11-30（竹内さんの答え 11/29 夜）: 段階の記録だけでは戻さない（根拠は取りやめの文だけ・段階は参考に残す）
assert.equal(implicitMoveBackAt({ status: "proposing", applicationAt: "2026-07-17T02:53:09Z", messages: [], stageHistory: [{ at: "2026-07-25T00:00:00Z", toStatus: "proposing" }, { at: "2026-07-10T00:00:00Z", toStatus: "proposing" }] }), null);
// 段階の記録が取りやめの文より早くても、戻す時刻は取りやめの文（331b0338 の形）
assert.equal(implicitMoveBackAt({ status: "viewing", applicationAt: "2026-08-23T13:45:32.890Z", messages: [{ at: "2026-08-31T08:44:00Z", sender: "customer", text: "少し考えたいので今回は辞退させていただきます。" }], stageHistory: [{ at: "2026-08-25T00:00:00Z", toStatus: "viewing" }] })!.backAt, "2026-08-31T08:44:00.000Z");
// 審査落ちの知らせ
assert.equal(implicitMoveBackAt({ status: "proposing", applicationAt: "2026-07-17T00:00:00Z", messages: [{ at: "2026-07-22T00:00:00Z", sender: "staff", text: "誠に恐れ入りますが審査否決となりました" }], stageHistory: [] })!.basis, "cancel_text");
// 当てない: まだ申込の段・スタッフの印・もう戻しの記録がある・申込の記録が無い
const base = { applicationAt: "2026-07-17T00:00:00Z", messages: [{ at: "2026-07-22T00:00:00Z", sender: "staff", text: "お申込みキャンセルさせていただきます" }], stageHistory: [] };
assert.equal(implicitMoveBackAt({ ...base, status: "applying" }), null);
assert.equal(implicitMoveBackAt({ ...base, status: "viewing", isPostApply: true }), null);
assert.equal(implicitMoveBackAt({ ...base, status: "viewing", statusManualBackAt: "2026-07-23T00:00:00Z" }), null);
assert.equal(implicitMoveBackAt({ ...base, status: "viewing", applicationAt: null }), null);
// 申込の記録より前の取りやめの文は数えない
assert.equal(implicitMoveBackAt({ status: "viewing", applicationAt: "2026-07-17T00:00:00Z", messages: [{ at: "2026-07-01T00:00:00Z", sender: "staff", text: "お申込みキャンセルさせていただきます" }], stageHistory: [] }), null);
console.log("implicit-move-back: PASS");

// 2026-11-29 夜（shadow の本文の読み）: 取りやめを確かめる約束は取りやめではない（217a4b44）
import { isCancelText } from "../implicit-move-back";
assert.equal(isCancelText("かしこまりました！！ 管理会社営業時間外となりましたので、明日お申込みやキャンセル可能か含め確認させていただきます！！"), false);
assert.ok(isCancelText("かしこまりました。 お部屋のお申込みキャンセルさせていただきます。"));
assert.ok(isCancelText("松本マンション管理会社より、ライフ安心保証の保証会社審査否決で審査継続不可能とのご連絡がございました。"));
assert.ok(isCancelText("お手数をおかけいたしますが飯田ビルのお申込みはキャンセルとなります。"));
assert.ok(isCancelText("大変申し訳ございませんが、ジオナ塚本708号室につきましては、今回はキャンセルでお願いいたします。"));
console.log("implicit-move-back cancel-check: PASS");
