// npx tsx app/lib/__tests__/estimate-check-first.test.ts
// 2026-12-09 作業員F（竹内さんの決め a092eb66）: 確認＋見積の約束／7日以内にこちらが送り・確かめていない部屋の見積の依頼は【物件確認した】が先。
// 文は本番の実物（お名前・担当の名前だけ伏せた）。日時は本番の番の時刻
import assert from "node:assert/strict";
import { isCheckAndEstimatePromise, promiseEstimateCheckFirst, focusedEstimateCheckFirst, withFocusedEstimateCheckFirst, isCheckAndEstimatePromiseWide, openEstimatePromiseText, estimateCheckFirstWideOn } from "../estimate-check-first";
import { STAGED_SWITCHES } from "../switch-stage";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
// 2026-12-27 作業員W1（#1491・ESTIMATE_PROMISE_FIRST 既定 all）: この試験は ESTIMATE_CHECK_FIRST の道を見る＝見積の約束が先（ESTIMATE_PROMISE_FIRST）は off に揃える（on の道は estimate-promise-first.test）
const ON = { ESTIMATE_CHECK_FIRST: "on", ESTIMATE_PROMISE_FIRST: "off" };
const OFF = { ESTIMATE_PROMISE_FIRST: "off" };
const EST = { action: "estimate_sheet", kind: "estimate" } as const;

// 4132bbcc（11/25 の約束 → 11/28 お客様の絵文字だけ）: スタッフは【物件確認した】・ブレインは promise:estimate で【見積書送る】
const P4132 = "〇〇さん、はじめまして😊！！\nこの度ご連絡頂きありがとうございます！！\nお部屋探しを担当させて頂きます〇〇と申します！！\n\nお送り頂きましたLa-Crea高槻ロー ザ 3階の募集状況を確認させて頂き、最大限割引させて頂いた初期費用の御見積書を作成しお送りさせて頂きます😌！！\n\n確認出来次第ご連絡させて頂きますので、何卒よろしくお願い致します！！";
// 72dd34a6（11/17 18:01 の約束 → 18:03「どうぞよろしくお願い致します🙇」）: スタッフは【物件確認した】（御見積書同封）
const P72DD = "〇〇さん、はじめまして😊！！\nこの度ご連絡頂きありがとうございます！！\nお部屋探しを担当させて頂きます〇〇と申します！！\n\nお部屋お送り頂きありがとうございます！！\nお送り頂きました物件の募集状況確認と、小型犬の飼育が可能かどうかも合わせて管理会社に確認させて頂きます！！\n\n確認出来次第、最大限割引させて頂いた初期費用の御見積書とあわせてお送りさせて頂きますので、何卒よろしくお願い致します😌！！";
// 3d2b1f6a（11/24 11:54）: 見積だけの約束（a092eb66 ②＝すぐ見積書）
const PEST_ONLY = "かしこまりました！！\nラナップスクエア難波南とコンチネンタル難波東の最大限割引させて頂いた初期費用の御見積書を作成しお送りさせて頂きます！！";
// 3d2b1f6a（11/04 13:31）の AIX【物件確認した】の本文＝確かめた報告（約束ではない）
const DONE = "〇〇さん確認させていただきました！！\nレシオスなんばVOGUE募集中となります！！\n現在1番手でお申込みが入っている為、2番手以降でのお申込となります！！\n\n🌟最大限割引しました初期費用の御見積書同封させて頂きました！";

t("確認＋見積の約束を読む（4132bbcc・72dd34a6）", () => {
  assert.equal(isCheckAndEstimatePromise(P4132), true);
  assert.equal(isCheckAndEstimatePromise(P72DD), true);
});
t("見積だけの約束・確かめた報告は確認＋見積ではない", () => {
  assert.equal(isCheckAndEstimatePromise(PEST_ONLY), false);
  assert.equal(isCheckAndEstimatePromise(DONE), false);
  assert.equal(isCheckAndEstimatePromise("お送り頂きました物件の募集状況確認させて頂きます！！確認出来次第ご連絡させて頂きます！！"), false); // 確認だけ（見積の約束なし）
});

t("4132bbcc: 確認＋見積の約束の後は 物件確認した（on）・off は今のまま", () => {
  const msgs = [{ sender: "customer", text: "https://suumo.jp/chintai/xxx/" }, { sender: "staff", text: P4132 }, { sender: "customer", text: "(emoji)" }];
  assert.deepEqual(promiseEstimateCheckFirst(EST, msgs, null, ON), { action: "property_check_result", kind: "check" });
  assert.deepEqual(promiseEstimateCheckFirst(EST, msgs, null, OFF), EST);
});
t("72dd34a6: お客様が空きを聞いていなくても約束の中身で 物件確認した", () => {
  const msgs = [{ sender: "customer", text: "始めまして！\n\nこちらの物件の初期費用はいくらになりますでしょうか？？\n\n小型犬が一匹います！" }, { sender: "staff", text: P72DD }, { sender: "customer", text: "どうぞよろしくお願い致します🙇" }];
  assert.deepEqual(promiseEstimateCheckFirst(EST, msgs, null, ON), { action: "property_check_result", kind: "check" });
});
t("見積だけの約束は 見積書送る のまま（a092eb66 ②）", () => {
  const msgs = [{ sender: "staff", text: PEST_ONLY }, { sender: "customer", text: "よろしくお願いします" }];
  assert.deepEqual(promiseEstimateCheckFirst(EST, msgs, null, ON), EST);
});
t("確かめた結果を送った後（最後のこちらの文が報告）は 見積書送る のまま", () => {
  const msgs = [{ sender: "staff", text: P4132 }, { sender: "staff", text: "[画像]" }, { sender: "staff", text: DONE }, { sender: "customer", text: "ありがとうございます" }];
  assert.deepEqual(promiseEstimateCheckFirst(EST, msgs, null, ON), EST);
});
t("見積以外の約束の AIX は触らない", () => {
  const pick = { action: "property_send", kind: "pickup" } as const;
  assert.deepEqual(promiseEstimateCheckFirst(pick, [{ sender: "staff", text: P4132 }], null, ON), pick);
  assert.equal(promiseEstimateCheckFirst(null, [{ sender: "staff", text: P4132 }], null, ON), null);
});

// 主のお部屋の見積の依頼（signal:focused_estimate_request）。日時は本番の番
const at = (s: string) => Date.parse(s);
t("fecda03f 11/03 12:36: 10/13 に送った部屋（21日前）は 物件確認した が先", () => {
  assert.equal(focusedEstimateCheckFirst({ events: [{ kind: "sent", at: "2026-10-13T03:00:00Z" }, { kind: "customer_shared", at: "2026-11-03T03:36:21Z" }], nowMs: at("2026-11-03T03:36:30Z") }, ON), true);
});
t("fecda03f 11/03 13:21: 13:13 に空きを確かめた後の「初期費用は」は 見積書送る", () => {
  assert.equal(focusedEstimateCheckFirst({ events: [{ kind: "sent", at: "2026-10-13T03:00:00Z" }, { kind: "check_available", at: "2026-11-03T04:13:42Z" }], nowMs: at("2026-11-03T04:21:34Z") }, ON), false);
});
t("3d2b1f6a 11/24: 以前（7日より前）提案した部屋は 物件確認した が先", () => {
  assert.equal(focusedEstimateCheckFirst({ events: [{ kind: "sent", at: "2026-11-09T02:00:00Z" }, { kind: "customer_shared", at: "2026-11-24T02:47:19Z" }], nowMs: at("2026-11-24T02:47:30Z") }, ON), true);
});
t("3d2b1f6a 11/04: こちらが送っていない（お客様の共有だけ）部屋は 物件確認した が先", () => {
  assert.equal(focusedEstimateCheckFirst({ events: [{ kind: "customer_shared", at: "2026-11-04T04:26:31Z" }], nowMs: at("2026-11-04T04:26:40Z") }, ON), true);
});
t("3783f340 12/04: 同じ日に送った部屋は 見積書送る のまま（3db9db75 の2日前も同じ）", () => {
  assert.equal(focusedEstimateCheckFirst({ events: [{ kind: "sent", at: "2026-12-04T02:00:00Z" }], nowMs: at("2026-12-04T04:10:00Z") }, ON), false);
  assert.equal(focusedEstimateCheckFirst({ events: [{ kind: "sent", at: "2026-09-28T05:00:00Z" }], nowMs: at("2026-09-30T13:27:00Z") }, ON), false);
});
t("off・部屋が分からない時は今まで通り（false）", () => {
  assert.equal(focusedEstimateCheckFirst({ events: [{ kind: "sent", at: "2026-10-13T03:00:00Z" }], nowMs: at("2026-11-03T03:36:30Z") }, OFF), false);
  assert.equal(focusedEstimateCheckFirst({ events: null, nowMs: at("2026-11-03T03:36:30Z") }, ON), false);
});
t("withFocusedEstimateCheckFirst: brain-core が読む値（on で古い部屋は 物件確認した・off は今と同じ）", () => {
  const fe = { hit: true, reason: "focused_estimate_request", focusName: "ヴィレーラ南住吉", alsoVacancy: false };
  const o = { events: [{ kind: "sent", at: "2026-10-13T03:00:00Z" }], nowMs: at("2026-11-03T03:36:30Z") };
  const on = withFocusedEstimateCheckFirst(fe, o, ON);
  assert.equal(on.aix, "property_check_result"); assert.equal(on.source, "signal:focused_estimate_request+check_first"); assert.equal(on.overrideName, null);
  const off = withFocusedEstimateCheckFirst(fe, o, OFF);
  assert.equal(off.aix, "estimate_sheet"); assert.equal(off.source, "signal:focused_estimate_request"); assert.equal(off.overrideName, "ヴィレーラ南住吉");
  assert.equal(withFocusedEstimateCheckFirst({ ...fe, hit: false }, o, ON).aix, "estimate_sheet");
});

// ── 2026-12-24 作業員W2（ESTIMATE_CHECK_FIRST_WIDE・既定 off）: 30日の「AI 見積書送る・スタッフ 物件確認した」11番の 23460（12/14）
//   約束「お送り頂きました6件それぞれの募集状況を確認し、…御見積書をお部屋ごとに作成してお送り」→ こちらが「…ピックアップし、お送りいたします」→ お客様のお礼
//   ブレインは promise:estimate（順の決めで見積の約束）＝【見積書送る】・スタッフは翌日【物件確認した】（募集中2件＋御見積書同封）
const WIDE = { ESTIMATE_CHECK_FIRST: "on", ESTIMATE_CHECK_FIRST_WIDE: "on" };
const P23460 = "〇〇さんお世話になっております！！\nご条件お送り頂きありがとうございます😊！！\nお部屋探しを担当させて頂きます〇〇と申します。\n\n大国町・桜川・本町周辺全域から、ミナミ・なんばに徒歩で行ける範囲で、家賃を出来る限り抑えた1K〜1DKのお部屋をピックアップしてお送りします！！\n\nお送り頂きました6件それぞれの募集状況を確認し、最大限割引した初期費用の御見積書をお部屋ごとに作成してお送りさせて頂きます！！";
const PICK23460 = "早めのご入居に向けて、優先して進めさせて頂きます！！\nお送り頂いた6件も踏まえ、入居までの期間が短いお部屋を優先してピックアップし、お送りいたします😌！！";
const M23460 = [
  { sender: "customer", text: "https://suumo.jp/chintai/jnc_000000000001/" },
  { sender: "staff", text: P23460, is_aix_generated: false },
  { sender: "customer", text: "できればすぐにでも入居したいのでその予定で考えていただければ助かります🙇🏻‍♀️" },
  { sender: "staff", text: PICK23460, is_aix_generated: false },
  { sender: "customer", text: "ありがとうございます！ よろしくお願いします。" },
];
t("W2 広げ: スイッチは段の表に既定 off で載る・ESTIMATE_CHECK_FIRST_WIDE だけでは読まない", () => {
  const e = STAGED_SWITCHES.find((x) => x.name === "ESTIMATE_CHECK_FIRST_WIDE");
  assert.ok(e); assert.deepEqual(e!.defaultStage, { kind: "off" });
  assert.equal(estimateCheckFirstWideOn({}), false);
  assert.equal(estimateCheckFirstWideOn({ ESTIMATE_CHECK_FIRST_WIDE: "on" }), true);
});
t("W2 広げ: 「確認し、」の形を確認＋見積と読む（今の形は読まない＝off は今のまま）", () => {
  assert.equal(isCheckAndEstimatePromise(P23460), false);
  assert.equal(isCheckAndEstimatePromiseWide(P23460), true);
  // 試験の問題のこちらの文（q454・q709 の約束の一文・広げた形で当たる3通のうち2通）
  assert.equal(isCheckAndEstimatePromiseWide("募集状況を確認し、最大限割引した初期費用のお見積書を合わせてご連絡させて頂きます😊！！"), true);
  assert.equal(isCheckAndEstimatePromiseWide("募集状況を確認し、確認出来次第、募集中のお部屋は初期費用を最大限割引した御見積書とあわせてご連絡いたします！！"), true);
  // 今の形はそのまま読む・報告・見積だけ・確認だけは読まない
  assert.equal(isCheckAndEstimatePromiseWide(P4132), true);
  assert.equal(isCheckAndEstimatePromiseWide(DONE), false);
  assert.equal(isCheckAndEstimatePromiseWide(PEST_ONLY), false);
  assert.equal(isCheckAndEstimatePromiseWide("募集状況確認しましたところ、現在募集中となります！！最大限割引しました御見積書をお送りさせて頂きました！！"), false);
  assert.equal(isCheckAndEstimatePromiseWide("お送り頂きました物件の募集状況を確認し、確認出来次第ご連絡させて頂きます！！"), false);
});
t("W2 広げ 23460: 最後の文が別の約束でも、まだ果たしていない確認＋見積の約束なら 物件確認した（on と on+広げ の違い・off は今のまま）", () => {
  assert.deepEqual(promiseEstimateCheckFirst(EST, M23460, null, ON), EST); // 今の門（最後の文だけ）＝本番 12/14 と同じ
  assert.deepEqual(promiseEstimateCheckFirst(EST, M23460, null, WIDE), { action: "property_check_result", kind: "check" });
  assert.deepEqual(promiseEstimateCheckFirst(EST, M23460, null, { ESTIMATE_CHECK_FIRST_WIDE: "on" }), EST); // 親の門が off なら読まない
  assert.deepEqual(promiseEstimateCheckFirst(EST, M23460, null, OFF), EST);
  assert.equal(openEstimatePromiseText(M23460), P23460);
});
t("W2 広げ: 遡りは AIX で送った文・確かめた報告の手打ち・見積だけの新しい約束で止まる", () => {
  const afterAix = [...M23460.slice(0, 3), { sender: "staff", text: "[画像]", is_aix_generated: true }, { sender: "staff", text: PICK23460, is_aix_generated: false }, { sender: "customer", text: "ありがとうございます" }];
  assert.equal(openEstimatePromiseText(afterAix), null);
  assert.deepEqual(promiseEstimateCheckFirst(EST, afterAix, null, WIDE), EST);
  const afterReport = [...M23460.slice(0, 3), { sender: "staff", text: "確認させて頂きましたところ、2件現在募集中となります！！", is_aix_generated: false }, { sender: "customer", text: "ありがとうございます" }];
  assert.deepEqual(promiseEstimateCheckFirst(EST, afterReport, null, WIDE), EST);
  const afterEstOnly = [...M23460.slice(0, 3), { sender: "staff", text: PEST_ONLY, is_aix_generated: false }, { sender: "customer", text: "よろしくお願いします" }];
  assert.equal(openEstimatePromiseText(afterEstOnly), PEST_ONLY);
  assert.deepEqual(promiseEstimateCheckFirst(EST, afterEstOnly, null, WIDE), EST); // a092eb66 ②（見積だけ）
  const far = [M23460[1], ...Array.from({ length: 6 }, (_, i) => ({ sender: "staff", text: `ご連絡ありがとうございます${i}！！`, is_aix_generated: false })), { sender: "customer", text: "お願いします" }];
  assert.equal(openEstimatePromiseText(far), null); // こちらの文を6通見ても無い
});
t("W2 広げ: 今の門で当たる番・見積以外の約束の AIX は on+広げ でも今と同じ", () => {
  const msgs = [{ sender: "customer", text: "https://suumo.jp/chintai/xxx/" }, { sender: "staff", text: P4132 }, { sender: "customer", text: "(emoji)" }];
  assert.deepEqual(promiseEstimateCheckFirst(EST, msgs, null, WIDE), promiseEstimateCheckFirst(EST, msgs, null, ON));
  const pick = { action: "property_send", kind: "pickup" } as const;
  assert.deepEqual(promiseEstimateCheckFirst(pick, M23460, null, WIDE), pick);
  assert.equal(promiseEstimateCheckFirst(null, M23460, null, WIDE), null);
});
t("W2 広げ: brain-core は触らない（呼び出しは1か所のまま・messagesOldestFirst に is_aix_generated がある）", () => {
  const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  assert.equal((core.match(/promiseEstimateCheckFirst\(/g) ?? []).length, 1);
  assert.equal(/ESTIMATE_CHECK_FIRST_WIDE|openEstimatePromiseText|isCheckAndEstimatePromiseWide/.test(core), false);
  assert.ok(/const typedMessages = messages as Array<\{[^}]*is_aix_generated: boolean \| null/.test(core));
});
console.log(`estimate-check-first: ${n} ok`);
