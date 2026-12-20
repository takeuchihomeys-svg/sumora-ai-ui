// npx tsx app/lib/__tests__/root3-stale-promise-range-pick.test.ts
// 2026-12-12 作業員R1（#688 根本③・統括役の決め）: 決め打ち2つの直し（どちらも既定 off）
//   (a) PROMISE_STALE_CHECK_SKIP: 確認（＋見積）の約束を結果で返した後の探す約束の番は、古い確認・見積の約束を先にしない（aix-task-link）
//   (b) VIEWING_MEETING_RANGE_PICK: 幅の候補日の中の時刻を選んだ番は、待ち合わせ場所を内覧調整に戻さない（viewing-range-pick）
// 文はこちらの送信の型（物件名・お名前は作り物）。お客様の字は作り物
import assert from "node:assert/strict";
import { resolveStaffPromiseAix, promiseStaleCheckSkipOn } from "../aix-task-link";
import { classifyStaffTextForLedger } from "../action-ledger";
import { rangePickAfterOffer, keepMeetingOnRangePick, viewingMeetingRangePickOn } from "../viewing-range-pick";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const S = (text: string) => ({ sender: "staff", text });
const C = (text: string) => ({ sender: "customer", text });
const withEnv = <T>(k: string, v: string | undefined, f: () => T): T => { const old = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; try { return f(); } finally { if (old === undefined) delete process.env[k]; else process.env[k] = old; } };

// (a) af1911b6 の形: 確認＋見積の約束 → 物件なかった → 探す約束 → お客様のお礼
const PROMISE_CE = "〇〇さんお世話になっております！！ お送り頂きましたお部屋の募集状況確認させて頂きます！！ 確認出来次第、最大限割引させて頂いた初期費用の御見積書とあわせてご連絡させて頂きます😌！！";
const RESULT_NG = "〇〇さん お送り頂きましたサンプルハイツ募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！";
const PICK = "〇〇さんお世話になっております！！ ご条件お送り頂きありがとうございます😊！！ 北区周辺全域から2LDK以上でオススメできるお部屋ピックアップしてお送りさせて頂きます！！";
const factsPick = () => {
  const e = classifyStaffTextForLedger(PICK, null);
  assert.equal(e?.kind, "pickup_declared");
  return { lastStaffEntry: e, estimatePromisedUnfulfilled: true, pickupPromisedUnfulfilled: true, confirmationPromisedUnfulfilled: true };
};
const msgsA = [S(PROMISE_CE), C("お願いします"), S(RESULT_NG), S(PICK), C("よろしくお願いします🙇")];

t("(a) 既定 off: 今まで通り古い見積の約束（見積書送る）", () => {
  withEnv("PROMISE_STALE_CHECK_SKIP", undefined, () => {
    assert.equal(promiseStaleCheckSkipOn(), false);
    assert.equal(resolveStaffPromiseAix(factsPick(), msgsA, { customerAckAfter: true, propertyInPlay: true })?.action ?? null, "estimate_sheet");
  });
});
t("(a) on: 結果を返した後の探す約束＝物件ピックアップした", () => {
  withEnv("PROMISE_STALE_CHECK_SKIP", "on", () => {
    const r = resolveStaffPromiseAix(factsPick(), msgsA, { customerAckAfter: true, propertyInPlay: true });
    assert.equal(r?.action ?? null, "property_send");
    assert.equal(r?.kind ?? null, "pickup");
  });
});
t("(a) on でも結果をまだ返していない（同じ時に確認と探すを約束・3783f340 の形）は今まで通り", () => {
  withEnv("PROMISE_STALE_CHECK_SKIP", "on", () => {
    const P = "〇〇さん、はじめまして😊！！ お送り頂きましたサンプル荘203号室の募集状況確認させて頂き、確認出来次第ご連絡させて頂きます！！";
    const B = "あわせて、ご希望の家賃5.5万以内・1Kのお部屋全てピックアップしてお送りさせて頂きます！！";
    const e = classifyStaffTextForLedger(B, null);
    const f = { lastStaffEntry: e, estimatePromisedUnfulfilled: false, pickupPromisedUnfulfilled: true, confirmationPromisedUnfulfilled: true };
    const ms = [C("[画像]"), S(P), S(B), C("よろしくお願いします")];
    const off = withEnv("PROMISE_STALE_CHECK_SKIP", undefined, () => resolveStaffPromiseAix(f, ms, { customerAckAfter: true, propertyInPlay: true })?.action ?? null);
    assert.equal(resolveStaffPromiseAix(f, ms, { customerAckAfter: true, propertyInPlay: true })?.action ?? null, off);
  });
});

// (b) fff5b6a3・36bb96d9 の形
const OFFER = "〇〇さん お世話になっております！！ かしこまりました😊！！ 15日は13:00〜17:00でご案内可能です！！ 〇〇さんご都合よろしいお時間御座いますでしょうか😌！！";
t("(b) 幅の候補日の後に時刻・その時間帯を選んだ", () => {
  assert.equal(rangePickAfterOffer([C("15日は厳しいでしょうか？"), S(OFFER), C("返事遅くなりました💦 13:00から可能でしょうか？")]), true);
  assert.equal(rangePickAfterOffer([S(OFFER), C("[スタンプ]"), C("その時間帯でお願いいたします")]), true);
});
t("(b) 当たらない: 別の日を尋ねた・最後がこちら・幅でない候補・お礼だけ", () => {
  assert.equal(rangePickAfterOffer([S(OFFER), C("土曜日は難しいでしょうか？")]), false);
  assert.equal(rangePickAfterOffer([C("13:00から可能でしょうか？"), S(OFFER)]), false);
  assert.equal(rangePickAfterOffer([S("〇〇さん お部屋ご案内可能です！！ 12/3(木) 13:00〜 12/4(金) 15:00〜 ご都合よろしいお日にちございますか"), C("13時からでお願いします")]), false); // 幅でない（開始時刻だけ）
  assert.equal(rangePickAfterOffer([S(OFFER), C("ありがとうございます！")]), false);
  assert.equal(rangePickAfterOffer([]), false);
});
t("(b) 既定 off（スイッチ off なら当たる形でも戻しの網はそのまま）", () => {
  const ms = [S(OFFER), C("13:00から可能でしょうか？")];
  assert.equal(viewingMeetingRangePickOn({}), false);
  assert.equal(keepMeetingOnRangePick(ms, {}), false);
  assert.equal(keepMeetingOnRangePick(ms, { VIEWING_MEETING_RANGE_PICK: "on" }), true);
});

console.log(`root3-stale-promise-range-pick: ${n} OK`);
