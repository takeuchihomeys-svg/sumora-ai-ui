// 実行: npx tsx app/lib/__tests__/route-brought-check.test.ts（台帳 #657・持ち込みの確認の約束が開いている番の分かれ道）
import assert from "node:assert/strict";
import { broughtCheckPendingOf, withBroughtCheckPending, broughtCheckPendingBranchOn } from "../route-brought-check";
import { locateApplyRoute, buildApplyRouteBrainText } from "../apply-route-map";

const t0 = Date.parse("2026-11-05T10:00:00Z");
const iso = (min: number) => new Date(t0 + min * 60_000).toISOString();
// q452 の型（名前・物件名は作り物）: お客様が物件の画像を送る → 初回の挨拶の中で確認の約束 → お客様「よろしくお願いします」
const q452 = [
  { sender: "customer", text: "よろしくお願いします", created_at: iso(30) },
  { sender: "staff", text: "テストさん、はじめまして😊！！お部屋探しを担当させて頂きます山田と申します！！\n\nお送り頂きましたテストハイツの募集状況確認させて頂きます！！確認出来次第ご連絡させて頂きます！！", created_at: iso(10) },
  { sender: "customer", text: "[画像] 【物件の資料】 物件名：テストハイツ 101", created_at: iso(0) },
];
assert.equal(broughtCheckPendingOf(q452, []), true);
// 約束の後に物件確認した を送った＝もう開いていない
assert.equal(broughtCheckPendingOf(q452, [{ aix_type: "property_check_result", created_at: iso(20) }]), false);
// 前のこちらの通が確認の約束でない（ピックアップの約束）
assert.equal(broughtCheckPendingOf([q452[0], { ...q452[1], text: "ご条件に合ったお部屋ピックアップしてお送りさせて頂きます！！" }, q452[2]], []), false);
// 持ち込みが24時間より前
assert.equal(broughtCheckPendingOf([q452[0], q452[1], { ...q452[2], created_at: iso(-60 * 30) }], []), false);
// 今のお客様の番が無い（最後がこちら）
assert.equal(broughtCheckPendingOf(q452.slice(1), []), false);

// 地図の位置: off は1文字も変えない・on で分かれ道が開いていない番だけ開く
const loc = locateApplyRoute({ stage: "searching", searching: { active: true, reason: null } as never, ledger: { propertiesSentCount: 0, pickupPromisedUnfulfilled: false, estimateSent: false, conditionAsked: false } as never, routeType: null, customerTurnText: "よろしくお願いします" });
assert.equal(loc.node, "hearing"); assert.equal(loc.branch, null);
const ar = { text: buildApplyRouteBrainText(loc), loc };
assert.deepEqual(withBroughtCheckPending(ar, { on: false, pending: true }), { ...ar, changed: false });
assert.deepEqual(withBroughtCheckPending(ar, { on: true, pending: false }), { ...ar, changed: false });
const r = withBroughtCheckPending(ar, { on: true, pending: true });
assert.equal(r.changed, true); assert.equal(r.loc?.branch, "brought_property"); assert.equal(r.loc?.node, "hearing");
assert.ok(r.text !== ar.text && r.loc!.evidence.includes("持ち込みの物件の確認を約束・結果はまだ"));
// 他の分かれ道が開いていれば上書きしない
const other = { ...ar, loc: { ...loc, branch: "considering" as never } };
assert.equal(withBroughtCheckPending(other, { on: true, pending: true }).changed, false);
// スイッチは既定 off
assert.equal(broughtCheckPendingBranchOn({}), false); assert.equal(broughtCheckPendingBranchOn({ BROUGHT_CHECK_PENDING_BRANCH: "on" }), true);
console.log("route-brought-check: PASS");
