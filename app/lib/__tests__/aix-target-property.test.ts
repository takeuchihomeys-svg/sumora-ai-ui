// app/lib/__tests__/aix-target-property.test.ts — AIX の対象の物件（2026-12-10 作業員D・実例 54f412ce）
//   実行: npx tsx app/lib/__tests__/aix-target-property.test.ts
//   見る形: 今までの先入れが先／ブレインの物件は「新しい」かつ「お客様の側に名前がある」時だけ／こちらが送った文だけでは入れない／スイッチは既定 off
import assert from "node:assert/strict";
import { aixTargetProperty, aixTargetPropertyOn } from "../aix-target-property";

const brain = { name: "スプランディッド大阪EAST 902号室", analyzedMsgTs: "2026-12-09T09:54:00Z" };
const latest = "2026-12-09T09:54:00Z";
let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };

t("スイッチ: 既定 off・on だけ on", () => {
  assert.equal(aixTargetPropertyOn(undefined), false);
  assert.equal(aixTargetPropertyOn(""), false);
  assert.equal(aixTargetPropertyOn("pct:50"), false);
  assert.equal(aixTargetPropertyOn(" ON "), true);
});

t("54f412ce: 最新の発言に名前が無くても、前の発言に名前があり新しいブレインの物件なら入れる", () => {
  const p = aixTargetProperty({
    staffSent: ["スプランディッド大阪EAST 902号室"],
    customerTurnText: "最短の入居はいつになりますか？",
    brain, latestCustomerAt: latest,
    customerTexts: ["スプランディッド大阪EAST気になってます", "最短の入居はいつになりますか？"],
  });
  assert.equal(p?.value, "スプランディッド大阪EAST 902号室");
  assert.equal(p?.source, "brain");
});

t("今までの先入れ（売上サポの物件）が先", () => {
  const p = aixTargetProperty({ pickupNames: ["エスリード本町 305号室"], brain, latestCustomerAt: latest, customerTexts: ["スプランディッド大阪EASTで"] });
  assert.equal(p?.source, "pickup");
  assert.equal(p?.value, "エスリード本町 305号室");
});

t("ブレインの判断が古い（最新の発言より前）なら入れない", () => {
  const p = aixTargetProperty({ brain: { ...brain, analyzedMsgTs: "2026-12-08T20:17:00Z" }, latestCustomerAt: latest, customerTexts: ["スプランディッド大阪EAST気になってます"] });
  assert.equal(p, null);
});

t("こちらが送った文にしか名前が無いなら入れない（自分たちの送った文だけで決めない）", () => {
  const p = aixTargetProperty({ staffSent: ["スプランディッド大阪EAST 902号室"], customerTurnText: "最短の入居はいつ？", brain, latestCustomerAt: latest, customerTexts: ["最短の入居はいつ？"] });
  assert.equal(p, null);
});

t("お客様が送ってきた物件の候補にあれば入れる", () => {
  const p = aixTargetProperty({ brain, latestCustomerAt: latest, customerTexts: ["こちらどうですか？"], customerShared: ["スプランディッド大阪EAST"] });
  assert.equal(p?.source, "brain");
  assert.match(p?.reason ?? "", /送ってきた/);
});

t("ブレインが物件を決めなかった（name 空）・短すぎる名は入れない", () => {
  assert.equal(aixTargetProperty({ brain: { name: null, analyzedMsgTs: latest }, latestCustomerAt: latest, customerTexts: ["何でも"] }), null);
  assert.equal(aixTargetProperty({ brain: { name: "A棟", analyzedMsgTs: latest }, latestCustomerAt: latest, customerTexts: ["A棟がいい"] }), null);
});

t("全角半角・空白の揺れは同じに見る", () => {
  const p = aixTargetProperty({ brain, latestCustomerAt: latest, customerTexts: ["ｽﾌﾟﾗﾝﾃﾞｨｯﾄﾞ 大阪 ＥＡＳＴ の件"] });
  assert.equal(p?.source, "brain");
});

console.log(`${n} pass`);
