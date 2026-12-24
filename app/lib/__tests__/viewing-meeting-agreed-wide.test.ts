// npx tsx app/lib/__tests__/viewing-meeting-agreed-wide.test.ts
// 2026-12-24 作業員W2（VIEWING_MEETING_AGREED_WIDE・既定 off）: 網 meeting_too_early（待ち合わせ場所を内覧調整に戻す）を、日時が決まった2つの形では当てない。
//   文は本番の番（36bb96d9 12/17・cc5c9d1e 12/12）のこちらの送信の型とお客様の言い方（お名前・物件名は伏せた・作り物）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { keepMeetingOnRangePick, singleTimeAcceptAfterOffer, meetingAddressAskAfterTime, viewingMeetingAgreedWideOn, rangePickAfterOffer } from "../viewing-range-pick";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const S = (text: string) => ({ sender: "staff", text });
const C = (text: string) => ({ sender: "customer", text });
const WIDE = { VIEWING_MEETING_AGREED_WIDE: "on" };
const RANGE = { VIEWING_MEETING_RANGE_PICK: "on" };

// 36bb96d9 12/17: こちらが時刻1つで打診 → 「その時間帯でお願いいたします」→ スタッフは 待ち合わせ場所（網は内覧調整に戻した）
const M_SINGLE = [C("16時30分には行けます！"), S("前予定が入ってしまいましたので17：00ごろからお部屋ご案内させていただきたいのですがいかがでしょうか！！"), C("その時間帯でお願いいたします(おねがいいたします)")];
// cc5c9d1e 12/12: こちらが日時を書いた → お客様が住所を尋ねた → スタッフは 待ち合わせ場所（網は内覧調整に戻した）
const M_ADDR = [C("18日の16時ごろに 2部屋を内見したいのですが、ご予定いかがでしょうか？"), S("〇〇302号室の最大限割引させていただいたお見積書お送りさせていただきました\nかしこまりました！！\n12/18日16:00よりお部屋ご案内可能ですので2部屋ご案内させて頂きます！！"), C("ありがとうございます！\nお伺いしてもよいご住所を\nまた教えて下さい！\n宜しくお願い致します。")];
// 36bb96d9 12/02（幅の形・R1 の VIEWING_MEETING_RANGE_PICK が当てる）
const M_RANGE = [C("土曜日は難しいでしょうか？"), S("かしこまりました😊！！\n12/5(土) 13:00〜16:00にてご案内可能です！！\n〇〇さんご都合よろしいお時間御座いますでしょうか😌！！"), C("その時間帯でお願いいたします(おねがいいたします)")];

t("スイッチは段の表に既定 off で載る", () => {
  const e = STAGED_SWITCHES.find((x) => x.name === "VIEWING_MEETING_AGREED_WIDE");
  assert.ok(e); assert.deepEqual(e!.defaultStage, { kind: "off" });
  assert.equal(viewingMeetingAgreedWideOn({}), false);
  assert.equal(viewingMeetingAgreedWideOn(WIDE), true);
});
t("(1) 時刻1つの打診を受けた番: on だけ網を当てない・off と幅のスイッチだけは今のまま", () => {
  assert.equal(singleTimeAcceptAfterOffer(M_SINGLE), true);
  assert.equal(rangePickAfterOffer(M_SINGLE), false);
  assert.equal(keepMeetingOnRangePick(M_SINGLE, {}), false);
  assert.equal(keepMeetingOnRangePick(M_SINGLE, RANGE), false);
  assert.equal(keepMeetingOnRangePick(M_SINGLE, WIDE), true);
});
t("(2) 日時を書いた後に住所を尋ねた番: on だけ網を当てない", () => {
  assert.equal(meetingAddressAskAfterTime(M_ADDR), true);
  assert.equal(keepMeetingOnRangePick(M_ADDR, {}), false);
  assert.equal(keepMeetingOnRangePick(M_ADDR, WIDE), true);
});
t("幅の形は今まで通り RANGE_PICK だけで当たる（広げは幅の形を読まない）", () => {
  assert.equal(keepMeetingOnRangePick(M_RANGE, RANGE), true);
  assert.equal(singleTimeAcceptAfterOffer(M_RANGE), false);
  assert.equal(keepMeetingOnRangePick(M_RANGE, WIDE), false);
});
t("当たらない: 時刻が2つ・問い返し・別の日・こちらの文が内覧でない・最後がこちら・申込の住所", () => {
  const two = [S("12/3(木) 13:00 か 12/4(金) 15:00 でご案内可能です！！ご都合いかがでしょうか！！"), C("その時間でお願いします")];
  assert.equal(singleTimeAcceptAfterOffer(two), false);
  assert.equal(singleTimeAcceptAfterOffer([S("12/5(土) 13:00〜ご案内可能です！！ご都合いかがでしょうか！！"), C("その時間帯でお願いします")]), false); // 時刻1つでも「〜」は幅（どの時刻か決まっていない）
  assert.equal(singleTimeAcceptAfterOffer([M_SINGLE[1], C("その時間帯で大丈夫ですか？")]), false);
  assert.equal(singleTimeAcceptAfterOffer([M_SINGLE[1], C("その日は難しいので別の日でお願いします")]), false);
  assert.equal(singleTimeAcceptAfterOffer([S("17:00までに御見積書お送りさせて頂きます！！"), C("その時間でお願いします")]), false);
  assert.equal(singleTimeAcceptAfterOffer([C("その時間帯でお願いします"), M_SINGLE[1]]), false);
  assert.equal(meetingAddressAskAfterTime([M_ADDR[1], C("現住所は大阪市〇〇区です。住所の書き方これでお願いします")]), false);
  assert.equal(meetingAddressAskAfterTime([S("お見積書お送りさせていただきました！！"), C("住所を教えて下さい")]), false); // こちらの文に内覧の時刻が無い
});
t("brain-core は触らない（網の呼び出しは keepMeetingOnRangePick の1か所のまま・新しいスイッチの名前は無い）", () => {
  const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  assert.equal((core.match(/keepMeetingOnRangePick\(/g) ?? []).length, 1);
  assert.equal(/VIEWING_MEETING_AGREED_WIDE|singleTimeAcceptAfterOffer|meetingAddressAskAfterTime/.test(core), false);
});
console.log(`viewing-meeting-agreed-wide: ${n} OK`);
