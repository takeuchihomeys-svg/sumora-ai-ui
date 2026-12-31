// npx tsx app/lib/__tests__/guide-measure.test.ts
// 2026-11-18 作業員L: 誘導の物差し（竹内さん本人の番・一手の前と後の駅・進んだ／止まった／戻った／離れた）
import assert from "node:assert/strict";
import { guideTurnsOf, guideTable, reactionTable, closeKindOf, nodeOfStage, outOfScopeAtOf, GUIDE_FIRST_MOVE_H } from "../../../scripts/lib/guide-measure";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const at = (h: number) => new Date(Date.UTC(2026, 10, 10, h)).toISOString();

t("締めの型", () => {
  assert.equal(closeKindOf("お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます"), "invite_viewing");
  assert.equal(closeKindOf("お申込みでお部屋抑えさせていただきます"), "invite_apply");
  assert.equal(closeKindOf("確認出来次第ご連絡させて頂きます"), "promise");
  assert.equal(nodeOfStage("estimate_sent"), "estimate");
});
t("番ごと: 返事の後の駅で 進んだ・止まった・離れた（48時間）・申込以降は外す・AIX の番は AIX の種類", () => {
  const msgs = [
    { sender: "customer", text: "見積お願いします", created_at: at(0) },
    { sender: "staff", text: "かしこまりました", created_at: at(1), staff_writer: "takeuchi" },
    { sender: "customer", text: "内覧したいです", created_at: at(3) },
    { sender: "staff", text: "ご都合よろしいお日にちございますでしょうか？", created_at: at(4), staff_writer: "takeuchi" },
    { sender: "customer", text: "ありがとうございます", created_at: at(5) },
    { sender: "staff", text: "ごゆっくりご検討ください", created_at: at(6), staff_writer: "employee" },
    { sender: "customer", text: "検討します", created_at: at(7) },
    { sender: "staff", text: "お気軽にご連絡ください", created_at: at(8), staff_writer: "takeuchi" },
  ];
  const aix = [{ aix_type: "estimate_sheet", sent_at: at(2), created_at: at(2) }];
  const ds = [{ created_at: at(0.5), stage: "interested" }, { created_at: at(3.5), stage: "estimate_sent" }, { created_at: at(5.5), stage: "viewing_arranging" }, { created_at: at(7.5), stage: "viewing_arranging" }];
  const r = guideTurnsOf("c1", msgs, aix, ds);
  assert.deepEqual(r.map((x) => `${x.act}:${x.before}->${x.after}:${x.outcome}:${x.reply}`), [
    "aix:estimate_sheet:interested->estimate:advanced:proceed",
    "reply:ask_schedule:estimate->viewing_arrange:advanced:thanks",
    "reply:wait:viewing_arrange->viewing_arrange:left:silent",
  ]);
  const tab = guideTable(r);
  assert.equal(tab.get("interested|aix:estimate_sheet|*")!.advanced, 1);
  assert.equal(tab.get("interested|aix:estimate_sheet|*")!.few, true);
  assert.deepEqual(reactionTable(r).get("reply:wait"), { silent: 1 });
  const applying = guideTurnsOf("c2", msgs.slice(0, 3), [], [{ created_at: at(0.5), stage: "applying" }]);
  assert.equal(applying.length, 0);
});
t("仮抑え・提携会社への引き継ぎの後は対象の外（2026-11-24）", () => {
  const M = (sender: string, text: string, created_at: string) => ({ sender, text, created_at });
  assert.equal(outOfScopeAtOf([M("customer", "仮抑えできますか", "2026-11-01T00:00:00Z"), M("staff", "無事お部屋募集でましたので仮抑えさせて頂きました！！", "2026-11-02T00:00:00Z")]), "2026-11-02T00:00:00Z");
  assert.equal(outOfScopeAtOf([M("staff", "提携会社の担当者がご担当させて頂きます！！", "2026-11-03T00:00:00Z")]), "2026-11-03T00:00:00Z");
  assert.equal(outOfScopeAtOf([M("staff", "お部屋の仮抑えをご希望でしたらお伝えください", "2026-11-03T00:00:00Z"), M("customer", "提携会社の方からご担当させて頂きます", "2026-11-04T00:00:00Z")]), null);
});
console.log(`${n} tests ok`);

import { estimateRecordsBlock, estimateRecordsBlockOn } from "../estimate-records-block";
t("送った御見積書の記録: 新しい順・同じ物件の出し直しは前の金額も・名前の無い行は落とす", () => {
  assert.equal(estimateRecordsBlockOn({}), true); // 2026-11-21 既定 on
  assert.equal(estimateRecordsBlockOn({ BRAIN_ESTIMATE_RECORDS: "off" }), false);
  const b = estimateRecordsBlock([
    { property_name: "Aマンション", room_no: "101号室", initial_cost_yen: 180000, created_at: "2026-11-10T03:00:00Z" },
    { property_name: "Aマンション", room_no: "101", initial_cost_yen: 220000, created_at: "2026-11-08T03:00:00Z" },
    { property_name: "Bハイツ", room_no: null, initial_cost_yen: "150,000", created_at: "2026-11-09T03:00:00Z" },
    { property_name: "", room_no: "1", initial_cost_yen: 1, created_at: "2026-11-09T03:00:00Z" },
  ]);
  assert.match(b, /- Aマンション 101号室: 11\/10送付・初期費用 180,000円（前の見積: 11\/8 220,000円）/);
  assert.match(b, /- Bハイツ: 11\/9送付・初期費用 150,000円/);
  assert.equal(estimateRecordsBlock([]), "");
});
console.log("estimate-records ok");

import { matchCompanyFacts } from "../company-facts";
import { estimateSentFlagOf } from "../estimate-sent-flag";
t("キャンセルの網: 申込の段の「辞退」だけ当てる（申込の前の物件のお断りは当てない）・既定 off", () => {
  const had = process.env.COMPANY_FACT_CANCEL_WIDE;
  try {
    delete process.env.COMPANY_FACT_CANCEL_WIDE;
    assert.ok(!matchCompanyFacts("申込を辞退したいです", { applying: true }).some((f) => f.id === "cancel"));
    process.env.COMPANY_FACT_CANCEL_WIDE = "on";
    assert.ok(matchCompanyFacts("申込を辞退したいです", { applying: true }).some((f) => f.id === "cancel"));
    assert.ok(!matchCompanyFacts("この物件はお断りして他を探したいです", { applying: false }).some((f) => f.id === "cancel"));
    assert.ok(matchCompanyFacts("キャンセル料はかかりますか", {}).some((f) => f.id === "cancel"));
  } finally { if (had === undefined) delete process.env.COMPANY_FACT_CANCEL_WIDE; else process.env.COMPANY_FACT_CANCEL_WIDE = had; }
});
t("見積書の AIX の印（AIX_ESTIMATE_SHEET_FLAG・既定 on）", () => {
  assert.equal(estimateSentFlagOf("estimate_sheet", null, {}), true); assert.equal(estimateSentFlagOf("estimate_sheet", null, { AIX_ESTIMATE_SHEET_FLAG: "off" }), false);
  assert.equal(estimateSentFlagOf("estimate_sheet", null, { AIX_ESTIMATE_SHEET_FLAG: "on" }), true);
  assert.equal(estimateSentFlagOf("property_check_result", true, {}), true);
  assert.equal(estimateSentFlagOf("property_send", null, { AIX_ESTIMATE_SHEET_FLAG: "on" }), false);
});
console.log("cancel-estflag ok");
import { cancelWideOnlyHit, companyFactCancelWideMode } from "../company-facts";
t("キャンセルの網の shadow: 既定 shadow・申込の段で広げた網だけに当たった時だけ記録", () => {
  assert.equal(companyFactCancelWideMode({}), "shadow");
  assert.equal(cancelWideOnlyHit("申込を辞退したいです", true), true);
  assert.equal(cancelWideOnlyHit("申込を辞退したいです", false), false);
  assert.equal(cancelWideOnlyHit("キャンセル料はかかりますか", true), false); // 今の網に当たる＝記録しない
});
console.log("cancel-shadow ok");
// 2026-11-21 作業員L（#414 の掘り・統括役の決め）: 物件提案中に送った物件へ質問が返る番は「止まった」でなく engaged
t("提案中に質問が返る番は engaged（止まったと分ける）", () => {
  const msgs = [
    { sender: "customer", text: "他にもありますか", created_at: at(1) },
    { sender: "staff", text: "ご条件でピックアップしてお送りさせて頂きます！！", created_at: at(2), staff_writer: "takeuchi", is_aix_generated: false },
    { sender: "customer", text: "この部屋は駐車場ありますか？", created_at: at(5) },
  ];
  const ds = [{ created_at: at(1.5), stage: "proposing" }, { created_at: at(5.5), stage: "proposing" }];
  const [g] = guideTurnsOf("c1", msgs, [], ds);
  assert.equal(g.outcome, "engaged");
  const [s] = guideTurnsOf("c2", [...msgs.slice(0, 2), { sender: "customer", text: "了解です", created_at: at(5) }], [], ds);
  assert.equal(s.outcome, "stuck");
  assert.equal(guideTable([g]).get("proposing|reply:promise|*")?.engaged, 1);
});
console.log("guide-engaged ok");
// 2026-11-21 作業員L（台帳 #414/#102）: 約束を待つお礼で窓が閉じた番を、果たした後の次の返事で測り直す（promiseWait・既定 false）
t("約束の番の測り直し（promiseWait）", () => {
  const msgs = [
    { sender: "customer", text: "梅田周辺で探しています", created_at: at(0) },
    { sender: "staff", text: "梅田周辺でピックアップしてお送りさせて頂きます！", created_at: at(1), staff_writer: "takeuchi" },
    { sender: "customer", text: "ありがとうございます", created_at: at(2) },
    { sender: "staff", text: "🌟物件のご紹介🌟", created_at: at(10), staff_writer: "takeuchi", is_aix_generated: true },
    { sender: "customer", text: "2件目内覧したいです", created_at: at(12) },
  ];
  const ds = [{ created_at: at(0.5), stage: "proposing" }, { created_at: at(2.5), stage: "proposing" }, { created_at: at(12.5), stage: "viewing_arranging" }];
  const aix = [{ aix_type: "property_send", sent_at: at(10), created_at: at(10) }];
  const [off] = guideTurnsOf("c1", msgs, aix, ds);
  assert.equal(off.outcome, "stuck"); assert.equal(off.promiseWait, undefined);
  const [on] = guideTurnsOf("c1", msgs, aix, ds, 48, { promiseWait: true });
  assert.equal(on.promiseWait, "fulfilled"); assert.equal(on.after, "viewing_arrange"); assert.equal(on.outcome, "advanced");
  const [nf] = guideTurnsOf("c1", msgs, [], ds, 48, { promiseWait: true });
  assert.equal(nf.promiseWait, "not_fulfilled"); assert.equal(nf.outcome, "left");
});
console.log("guide-promise-wait ok");
// 2026-11-22 作業員L（台帳 #102）: 内覧が決まった後に留まる番（viewingWait・既定 false）
t("内覧待ちは止まりに数えない（viewingWait）", () => {
  const msgs = [
    { sender: "customer", text: "当日は駐車場ありますか？", created_at: at(0) },
    { sender: "staff", text: "確認させて頂きます！", created_at: at(1), staff_writer: "takeuchi" },
    { sender: "customer", text: "当日よろしくお願いします", created_at: at(2) }, // 11/23: 聞き返し（質問）は駅を問わず engaged になったので、内覧待ちの確かめはお礼の返事で
  ];
  const ds = [{ created_at: at(0.5), stage: "viewing_scheduled" }, { created_at: at(2.5), stage: "viewing_scheduled" }];
  assert.equal(guideTurnsOf("c1", msgs, [], ds)[0].outcome, "stuck");
  assert.equal(guideTurnsOf("c1", msgs, [], ds, 48, { viewingWait: true })[0].outcome, "engaged");
});
console.log("guide-viewing-wait ok");
// 2026-11-23 作業員L（#583 の照らし・82c4d3e8・統括役の決め）: ①物件を送ってきた番の駅は見張りの scene_key で読む ②聞き返し（質問）は駅を問わず engaged
t("物件を送ってきた番の駅・聞き返しは engaged", () => {
  const msgs = [
    { sender: "customer", text: "[画像]", created_at: at(0) },
    { sender: "customer", text: "こちらも見積もりお願いしたいです", created_at: at(0.1) },
    { sender: "staff", text: "〇〇の募集状況と初期費用確認させて頂きます！！", created_at: at(0.3), staff_writer: "takeuchi" },
    { sender: "customer", text: "大体見積もりいつ頃ご連絡いただけそうですか？", created_at: at(0.5) },
  ];
  const ds = [{ created_at: at(0.2), stage: "searching" }, { created_at: at(0.6), stage: "searching" }];
  const [plain] = guideTurnsOf("c1", msgs, [], ds);
  assert.equal(plain.station, "pickup"); assert.equal(plain.outcome, "engaged");
  const [g] = guideTurnsOf("c1", msgs, [], ds, 48, { sceneOf: (from, to) => (from <= at(0.1) && to >= at(0.3) ? "返信:持ち込み物件" : null) });
  assert.equal(g.station, "brought_property"); assert.equal(g.before, "pickup");
  assert.equal(guideTable([g]).get("brought_property|reply:promise|*")?.engaged, 1);
});
t("見張りの番が無い時は物件の画面の見出しで読む", () => {
  const msgs = [
    { sender: "customer", text: "[画像] 【物件の画面（ポータル）】 suumo", created_at: at(0) },
    { sender: "staff", text: "募集状況確認させて頂きます！！", created_at: at(0.3), staff_writer: "takeuchi" },
    { sender: "customer", text: "ありがとうございます", created_at: at(0.5) },
  ];
  const ds = [{ created_at: at(0.2), stage: "searching" }];
  assert.equal(guideTurnsOf("c1", msgs, [], ds, 48, { sceneOf: () => null })[0].station, "brought_property");
  assert.equal(guideTurnsOf("c1", msgs, [], ds)[0].station, "brought_property");
});
console.log("guide-brought ok");
// 2026-11-23 作業員L（台帳 #102）: 返事の束の後の判断で見る（burstAfter・既定 false）
t("返事が続く番は束の後の判断（burstAfter）", () => {
  const msgs = [
    { sender: "customer", text: "この2件どうですか", created_at: at(0) },
    { sender: "staff", text: "募集状況確認させて頂きます！", created_at: at(1), staff_writer: "takeuchi" },
    { sender: "customer", text: "最短入居日どのくらいですか", created_at: at(2) },
    { sender: "customer", text: "申し込みたいです", created_at: at(2.5) },
    { sender: "staff", text: "かしこまりました！！", created_at: at(3), staff_writer: "takeuchi" },
  ];
  // 返事の始まりの直後の判断は提案中のまま・束の終わり（次のこちらの通の前）の判断は申込の準備
  const ds = [{ created_at: at(0.5), stage: "proposing" }, { created_at: at(2.1), stage: "proposing" }, { created_at: at(2.7), stage: "apply_prep" }];
  const [off] = guideTurnsOf("c1", msgs, [], ds);
  assert.equal(off.after, "proposing");
  const [on] = guideTurnsOf("c1", msgs, [], ds, 48, { burstAfter: true });
  assert.equal(on.after, "apply_prep"); assert.equal(on.outcome, "advanced");
});
console.log("guide-burst-after ok");
// 2026-11-23 作業員L（作業員R の見つけ）: cp の時代の判断は sgOnly で数えない
import { decisionOfDigest } from "../../../scripts/lib/guide-measure";
t("cp から取った駅は sgOnly で外す", () => {
  assert.deepEqual(decisionOfDigest("x", { sg: "proposing", cp: "proposing" }), { created_at: "x", stage: "proposing", from: "sg" });
  assert.deepEqual(decisionOfDigest("x", { cp: "viewing" }), { created_at: "x", stage: "viewing", from: "cp" });
  const msgs = [
    { sender: "customer", text: "この部屋どうですか", created_at: at(0) },
    { sender: "staff", text: "確認させて頂きます！", created_at: at(1), staff_writer: "takeuchi" },
    { sender: "customer", text: "ありがとうございます", created_at: at(2) },
  ];
  const ds = [decisionOfDigest(at(0.5), { cp: "proposing" }), decisionOfDigest(at(2.5), { cp: "proposing" })];
  assert.equal(guideTurnsOf("c1", msgs, [], ds).length, 1);
  assert.equal(guideTurnsOf("c1", msgs, [], ds, 48, { sgOnly: true }).length, 0);
});
console.log("guide-sg-only ok");

// 2026-11-23 作業員A: opts.firstMoveH＝番の一手の AIX を竹内さんの通から firstMoveH 時間以内に限り、後の AIX は laterAix に分ける
// 2026-12-31 作業員W1（台帳 #646）: 既定を 2時間（GUIDE_FIRST_MOVE_H・晩の鎖の --first-move と同じ）にした。窓なしの古い数えは firstMoveH: null
t("一手の窓（firstMoveH）: 何日も後に時刻で送った AIX を番の一手と数えない", () => {
  const ms = [
    { sender: "customer", text: "よろしくお願いします", created_at: at(0) },
    { sender: "staff", text: "はい！！何卒よろしくお願い致します！！", created_at: at(1), staff_writer: "takeuchi", is_aix_generated: false },
    { sender: "staff", text: "本日よろしくお願い致します", created_at: at(50), staff_writer: "takeuchi", is_aix_generated: true },
    { sender: "customer", text: "はい", created_at: at(51) },
  ];
  const ax = [{ aix_type: "greeting_viewing", sent_at: at(50), created_at: at(50) }];
  const ds = [{ created_at: at(0), stage: "viewing_scheduled", from: "sg" as const }];
  const old = guideTurnsOf("c1", ms, ax, ds, 72, { firstMoveH: null });
  assert.equal(old[0].act, "aix:greeting_viewing"); // 窓なしの古い数え（#646 の前の既定＝後から送ったご挨拶を一手と数えた）
  assert.equal(old[0].laterAix, undefined);
  const fm = guideTurnsOf("c1", ms, ax, ds, 72, { firstMoveH: 2 });
  assert.equal(GUIDE_FIRST_MOVE_H, 2);
  assert.deepEqual(guideTurnsOf("c1", ms, ax, ds, 72), fm, "#646: 既定＝窓 2時間（--first-move と同じ）");
  assert.deepEqual(guideTurnsOf("c1", ms, ax, ds, 72, { firstMoveH: undefined }), fm, "undefined も既定");
  assert.equal(fm[0].act.startsWith("reply:"), true);
  assert.equal(fm[0].actKind, "reply");
  assert.equal(fm[0].laterAix, "greeting_viewing");
  assert.equal(fm[0].laterAixH, 49);
  const quick = guideTurnsOf("c1", ms, [{ aix_type: "meeting_place", sent_at: at(2), created_at: at(2) }], ds, 72, { firstMoveH: 2 });
  assert.equal(quick[0].act, "aix:meeting_place"); // 窓の中の AIX はそのまま一手
});
console.log("guide-first-move ok");
