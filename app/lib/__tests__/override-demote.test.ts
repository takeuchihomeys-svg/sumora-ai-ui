// app/lib/__tests__/override-demote.test.ts — 2026-10-13 決定論の上書きを材料＋食い違いのログに下げる
//   実行: npx tsx app/lib/__tests__/override-demote.test.ts
import { overrideDemoted, applyOverride, compactDemoted, DEMOTE_ENV, pickupReadyMaterialLine, brainContractSaysDirectPropertyAix, brainContractPromisesPickup, brainContractRejectsPromise, twoStageSourceDemotable, rawContractRouteDigest, closedAckMaterialLine, viewingDayAckMaterialLine, subFamilyOf, markDemotedFamilies, customerWillSendOverrides, roomPhotoMaterialLine, staffPromiseMaterialLine, staffPromiseCNoteFollowOn, type DemotedOverride } from "../override-demote";
import { ackAfterPromiseMaterial } from "../ack-exhausted-reply";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };

t("既定は下げる（signal）", overrideDemoted("signal", {}));
t("BRAIN_DEMOTE_SIGNAL=off で旧の上書き", !overrideDemoted("signal", { BRAIN_DEMOTE_SIGNAL: "off" }));
t("家族ごとに別の環境変数", new Set(Object.values(DEMOTE_ENV)).size === Object.keys(DEMOTE_ENV).length);

// 本番の形: ブレインは AIX なし・信号は 物件ピックアップ（signal:property_send 0/20）
const list: DemotedOverride[] = [];
t("下げている時は上書きしない（false）", applyOverride(list, "signal", "signal:property_send", "property_send", null, {}) === false);
t("食い違いを残す", list.length === 1 && list[0].would === "property_send" && list[0].brain === null);
t("同じ src は1回", (applyOverride(list, "signal", "signal:property_send", "property_send", null, {}), list.length === 1));
t("ブレインと同じ答えは食い違いにしない", (applyOverride(list, "signal", "signal:scene_S10_phone_request", "phone_call", "phone_call", {}), list.length === 1));
t("戻した時は上書きする（true）・記録しない", applyOverride(list, "signal", "signal:scene_S8_cost_doubt", "cost_explain", null, { BRAIN_DEMOTE_SIGNAL: "off" }) === true && list.length === 1);
t("meta の形", JSON.stringify(compactDemoted(list)) === JSON.stringify([{ f: "signal", src: "signal:property_send", would: "property_send", brain: null }]));
t("空なら undefined", compactDemoted([]) === undefined);

// 4-3: 2段の約束
t("材料の行（候補あり／無し）", /直接出せる/.test(pickupReadyMaterialLine(true)) && /約束の返信/.test(pickupReadyMaterialLine(false)));
const direct = { asks: [{ quote: "新しいお部屋ありますか", route: "aix", aix: "property_send", topic: "物件の紹介" }] };
const promised = { asks: [{ quote: "大国町で1Kで", route: "promise", answer: "ご条件でピックアップしお送り", aix: "property_send" }] };
t("route=aix の物件の項目だけ → 直接", brainContractSaysDirectPropertyAix(direct, "property_send"));
t("約束の項目がある → 直接ではない", !brainContractSaysDirectPropertyAix({ asks: [...direct.asks, ...promised.asks] }, "property_send"));
t("約束だけ → 直接ではない", !brainContractSaysDirectPropertyAix(promised, "property_send"));
t("物件以外の AIX は対象外", !brainContractSaysDirectPropertyAix({ asks: [{ route: "aix", aix: "estimate_sheet" }] }, "estimate_sheet"));
t("turn_contract が無い → 直接ではない（安全側）", !brainContractSaysDirectPropertyAix(null, "property_send"));
// 棚卸しの表 2（10/13）: ブレインの本質が「約束しない」なら2段は上書きしない
t("閉じる番（close_only・約束なし）→ 下げる・close", (() => { const v = brainContractRejectsPromise({ asks: [{ route: "none" }], close_only: true }, {}); return v.reject && v.close; })());
t("答えるだけ（reply・閉じない）→ 既定は下げない（本番の例が無い）", !brainContractRejectsPromise({ asks: [{ route: "reply" }], close_only: false }, {}).reject);
t("答えるだけ（reply）→ TWO_STAGE_BRAIN_NO_PROMISE_REPLY=on で下げる・close でない", (() => { const v = brainContractRejectsPromise({ asks: [{ route: "reply" }], close_only: false }, { TWO_STAGE_BRAIN_NO_PROMISE_REPLY: "on" }); return v.reject && !v.close; })());
t("asks 空でも close_only → 下げる", brainContractRejectsPromise({ asks: [], close_only: "true" }, {}).reject);
t("約束の項目がある → 下げない", !brainContractRejectsPromise({ asks: [{ route: "reply" }, { route: "promise" }] }, {}).reject);
t("AIX の項目がある → 下げない（別の関所）", !brainContractRejectsPromise({ asks: [{ route: "aix", aix: "property_send" }] }, {}).reject);
t("本質が無い・中身が空 → 下げない（安全側）", !brainContractRejectsPromise(null, {}).reject && !brainContractRejectsPromise({ asks: [] }, {}).reject);
t("TWO_STAGE_BRAIN_NO_PROMISE=off で戻す", !brainContractRejectsPromise({ asks: [{ route: "none" }], close_only: true }, { TWO_STAGE_BRAIN_NO_PROMISE: "off" }).reject);
t("対象の種類", twoStageSourceDemotable("rule:two_stage_promise(pickup_unless_ack)") && twoStageSourceDemotable("rule:two_stage_promise(brought_both)") && !twoStageSourceDemotable("rule:two_stage_promise(work_support)") && !twoStageSourceDemotable("rule:two_stage_promise(viewing_check)") && !twoStageSourceDemotable("rule:two_stage_promise(room_photo_shoot)"));
t("生の道の数", rawContractRouteDigest({ asks: [{ route: "aix" }, { route: "promise" }], close_only: true }) === "2:r0p1a1n0:c" && rawContractRouteDigest(null) === null);
// 4-4: 締めの後のお礼
t("締めの材料の行に締めの文と実データ", /何時でもお気軽に/.test(closedAckMaterialLine("気になる点出てきましたら何時でもお気軽にご連絡ください😊")) && /返信しなかった 8/.test(closedAckMaterialLine("x")));
t("内覧当日の材料の行", /お気をつけて/.test(viewingDayAckMaterialLine("お気をつけてお越しください😊")) && /60件/.test(viewingDayAckMaterialLine("x")));
t("BRAIN_DEMOTE_VIEWING_DAY_ACK=off で戻す", !overrideDemoted("viewing_day_ack", { BRAIN_DEMOTE_VIEWING_DAY_ACK: "off" }) && overrideDemoted("viewing_day_ack", {}));
t("BRAIN_DEMOTE_CLOSED_ACK=off で戻す", !overrideDemoted("closed_ack_wait", { BRAIN_DEMOTE_CLOSED_ACK: "off" }) && overrideDemoted("closed_ack_wait", {}));




// 2026-10-15（q153）: ブレインが AIX を空にしてピックアップの約束（route=promise）を言った番
t("約束（送った物件への反応・ピックアップして送る）→ true", brainContractPromisesPickup({ asks: [{ route: "promise", about: "reaction_to_sent", answer: "予算10万円以内の物件を再度ピックアップして送ります" }] }, {}));
t("約束（探す条件・お部屋をお送り）→ true", brainContractPromisesPickup({ asks: [{ route: "promise", about: "search_condition", answer: "ペット可を外したお部屋をお送りする" }] }, {}));
t("確認・見積の約束・返信・about 無しは false", !brainContractPromisesPickup({ asks: [{ route: "promise", about: "vacancy", answer: "募集状況を確認する" }] }, {})
  && !brainContractPromisesPickup({ asks: [{ route: "promise", about: "reaction_to_sent", answer: "御見積書をお送りする" }] }, {})
  && !brainContractPromisesPickup({ asks: [{ route: "promise", about: "reaction_to_sent", answer: "物件資料をお送りします" }] }, {})
  && !brainContractPromisesPickup({ asks: [{ route: "promise", about: "reaction_to_sent", answer: "お部屋の写真をお送りします" }] }, {})
  && !brainContractPromisesPickup({ asks: [{ route: "reply", about: "search_condition", answer: "ピックアップします" }] }, {})
  && !brainContractPromisesPickup({ asks: [{ route: "promise", answer: "ピックアップします" }] }, {}));
t("BRAIN_PROMISE_PICKUP=off で false", !brainContractPromisesPickup({ asks: [{ route: "promise", about: "search_condition", answer: "ピックアップします" }] }, { BRAIN_PROMISE_PICKUP: "off" }));
// 2026-11-10 弱い所 q367（BRAIN_PROMISE_PICKUP_WIDE・既定 off）: 試験の答案の実物の答え
const q367 = { asks: [{ route: "promise", about: "search_condition", answer: "以前の条件で新着を検索し、お送りする" }] };
const q116 = { asks: [{ route: "promise", about: "search_condition", answer: "追加条件で新着が出次第お送りする" }] };
t("q367 既定（off）は今まで通り false", !brainContractPromisesPickup(q367, {}) && !brainContractPromisesPickup(q116, {}));
t("q367 WIDE=on で true（検索・新着…お送り）", brainContractPromisesPickup(q367, { BRAIN_PROMISE_PICKUP_WIDE: "on" }) && brainContractPromisesPickup(q116, { BRAIN_PROMISE_PICKUP_WIDE: "on" }));
t("WIDE=on でも見積・確認・資料・route=reply・about 無しは false", !brainContractPromisesPickup({ asks: [{ route: "promise", about: "search_condition", answer: "再検索して空室を確認する" }] }, { BRAIN_PROMISE_PICKUP_WIDE: "on" })
  && !brainContractPromisesPickup({ asks: [{ route: "promise", about: "reaction_to_sent", answer: "新着の御見積書をお送りする" }] }, { BRAIN_PROMISE_PICKUP_WIDE: "on" })
  && !brainContractPromisesPickup({ asks: [{ route: "reply", about: "search_condition", answer: "新着が出次第お送りする" }] }, { BRAIN_PROMISE_PICKUP_WIDE: "on" })
  && !brainContractPromisesPickup({ asks: [{ route: "promise", answer: "再検索してお送りする" }] }, { BRAIN_PROMISE_PICKUP_WIDE: "on" }));
t("WIDE=on でも BRAIN_PROMISE_PICKUP=off が先", !brainContractPromisesPickup(q367, { BRAIN_PROMISE_PICKUP: "off", BRAIN_PROMISE_PICKUP_WIDE: "on" }));
// 2026-11-27 竹内さんの決め「ブレインに任せる」: すぐ AIX（answerable_direct）と 内覧の日の希望・保証人 S3 は既定 off（今まで通り上書き）・on で下げる
t("answerable_direct・signal_date_wish_s3 は既定 off（上書き）", !overrideDemoted("answerable_direct", {}) && !overrideDemoted("signal_date_wish_s3", {}) && DEMOTE_ENV.answerable_direct === "BRAIN_DEMOTE_ANSWERABLE_DIRECT" && DEMOTE_ENV.signal_date_wish_s3 === "BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3");
t("on で下げる＝ブレインの答えのまま・食い違いを記録", (() => { const l: DemotedOverride[] = []; const r = applyOverride(l, "answerable_direct", "rule:answerable_direct(check)", "property_check_result", null, { BRAIN_DEMOTE_ANSWERABLE_DIRECT: "on" }); return r === false && l.length === 1 && l[0].would === "property_check_result" && l[0].brain === null; })());
{
  const bc = (require("node:fs") as typeof import("node:fs")).readFileSync((require("node:path") as typeof import("node:path")).join(__dirname, "..", "brain-core.ts"), "utf8");
  t("配線: すぐ AIX は applyOverride（answerable_direct）を通る・下げた番に印", bc.includes('applyOverride(demotedOverrides, "answerable_direct"') && bc.includes("materialMarks.demote_answerable_direct = 1"));
  t("配線: 内覧の日の希望・S3 は on の時だけ別の家族・off は signal_decided のまま", bc.includes('overrideDemoted("signal_date_wish_s3") ? "signal_date_wish_s3" : "signal_decided"') && bc.includes("materialMarks.demote_date_wish_s3 = 1"));
}
// 2026-12-16 作業員W1（竹内さんの決め「決め打ち→ブレイン基準に揃える」）: 出所1つだけの子の家族・持込の予告の内覧
{
  t("子の家族: 保証会社の信号だけ", subFamilyOf("signal", "signal:scene_S3_guarantor") === "signal_guarantor" && subFamilyOf("signal", "signal:scene_S8_cost_doubt") === null && subFamilyOf("signal_decided", "signal:scene_S3_guarantor") === null);
  const offEnv = { BRAIN_DEMOTE_SIGNAL: "off" };
  const l1: DemotedOverride[] = [];
  t("子 off・親 off → 今まで通り上書き（true）・記録なし", applyOverride(l1, "signal", "signal:scene_S3_guarantor", "guarantor_info", null, offEnv) === true && l1.length === 0);
  const m1: Record<string, number> = {}; markDemotedFamilies(m1, l1);
  t("子 off でも当たった印は付く（食い違いの印は無い）", m1.guarantor_signal_fired === 1 && !m1.demote_signal_guarantor);
  const l2: DemotedOverride[] = [];
  t("子 on・親 off → 下げる（false）・子の名で記録", applyOverride(l2, "signal", "signal:scene_S3_guarantor", "guarantor_info", null, { ...offEnv, BRAIN_DEMOTE_SIGNAL_GUARANTOR: "on" }) === false && l2[0]?.family === "signal_guarantor");
  const m2: Record<string, number> = {}; markDemotedFamilies(m2, l2);
  t("子 on の印", m2.guarantor_signal_fired === 1 && m2.demote_signal_guarantor === 1);
  const l3: DemotedOverride[] = [];
  t("子 on でも他の信号は親のまま（上書き）", applyOverride(l3, "signal", "signal:scene_S8_cost_doubt", "cost_explain", null, { ...offEnv, BRAIN_DEMOTE_SIGNAL_GUARANTOR: "on" }) === true && l3.length === 0);
  const l4: DemotedOverride[] = [];
  t("親 on（既定）なら子 off でも下げる・親の名で記録（今と同じ）", applyOverride(l4, "signal", "signal:scene_S3_guarantor", "guarantor_info", null, {}) === false && l4[0]?.family === "signal");
  const m0: Record<string, number> = {}; markDemotedFamilies(m0, [{ family: "signal", src: "signal:property_send", would: "property_send", brain: null }]);
  t("既存の家族は印を足さない", Object.keys(m0).length === 0);
  // 持込の予告（q045）
  const c1: DemotedOverride[] = [];
  t("持込の予告: 既定 off は内覧調整も消す（今と同じ）", customerWillSendOverrides(c1, "viewing_invite", {}) === true && c1.length === 0);
  const cm: Record<string, number> = {}; markDemotedFamilies(cm, c1);
  t("持込の予告: off でも当たった印", cm.cws_viewing_fired === 1 && !cm.demote_cws_viewing);
  const c2: DemotedOverride[] = [];
  t("持込の予告: on は内覧調整を残す・記録", customerWillSendOverrides(c2, "viewing_invite", { BRAIN_DEMOTE_CUSTOMER_WILL_SEND_VIEWING: "on" }) === false && c2[0]?.src === "rule:customer_will_send" && c2[0]?.brain === "viewing_invite");
  t("持込の予告: on でも待ち合わせ以外（見積書）は今まで通り消す", customerWillSendOverrides([], "estimate_sheet", { BRAIN_DEMOTE_CUSTOMER_WILL_SEND_VIEWING: "on" }) === true);
  t("持込の予告: on で待ち合わせは残す", customerWillSendOverrides([], "meeting_place", { BRAIN_DEMOTE_CUSTOMER_WILL_SEND_VIEWING: "on" }) === false);
  const bc2 = (require("node:fs") as typeof import("node:fs")).readFileSync((require("node:path") as typeof import("node:path")).join(__dirname, "..", "brain-core.ts"), "utf8");
  t("配線: 持込の予告の条件に customerWillSendOverrides", bc2.includes("customerWillSendFirst && customerWillSendOverrides(demotedOverrides, finalAix)"));
  t("配線: 印を写す（保存の前）", bc2.indexOf("markDemotedFamilies(materialMarks, demotedOverrides)") > 0 && bc2.indexOf("markDemotedFamilies(materialMarks, demotedOverrides)") < bc2.indexOf("material_marks: Object.keys(materialMarks).length"));
}
// 2026-12-16 作業員W1（KB d4d7b2cf 室内写真もブレインに任せる）
{
  t("子の家族: 室内写真の信号（signal_decided の中だけ）", subFamilyOf("signal_decided", "signal:scene_S11_room_photo") === "signal_room_photo" && subFamilyOf("signal_decided", "signal:viewing_flow_date_time") === null);
  const r1: DemotedOverride[] = [];
  t("室内写真: 既定 off は今まで通り上書き", applyOverride(r1, "signal_decided", "signal:scene_S11_room_photo", "property_check_result", null, {}) === true && r1.length === 0);
  const r2: DemotedOverride[] = [];
  t("室内写真: on は下げる・子の名", applyOverride(r2, "signal_decided", "signal:scene_S11_room_photo", "property_check_result", null, { BRAIN_DEMOTE_SIGNAL_ROOM_PHOTO: "on" }) === false && r2[0]?.family === "signal_room_photo");
  const rm: Record<string, number> = {}; markDemotedFamilies(rm, r2);
  t("室内写真: 印", rm.room_photo_signal_fired === 1 && rm.demote_signal_room_photo === 1);
  t("室内写真: on でも signal_decided の他（内覧の流れ）は上書きのまま", applyOverride([], "signal_decided", "signal:viewing_flow_date_time", "meeting_place", null, { BRAIN_DEMOTE_SIGNAL_ROOM_PHOTO: "on" }) === true);
  t("室内写真の材料: off は空", roomPhotoMaterialLine({}) === "");
  const ml = roomPhotoMaterialLine({ BRAIN_DEMOTE_SIGNAL_ROOM_PHOTO: "on" });
  t("室内写真の材料: on はピッカーと撮影の約束の両方（q017）・決めるのはブレイン", /室内写真を確認した/.test(ml) && /撮影してお送りする約束/.test(ml) && /あなたが会話から決める/.test(ml));
}
// ── 2026-12-27 作業員W1（台帳 #598・柱6）: 約束の材料の行に、退役した決定 C の1文と 10/21 A2 の1文が同じ行に並ばない
{
  const C = "竹内さんの決定 C で返信"; const A2 = "竹内さんの決定 10/21 A2";
  const pickup = { pickupPromisedUnfulfilled: true };
  // brain-core 3863 行と同じつなぎ方（約束の行＋ackAfterPromiseMaterial）
  const joined = (env: Record<string, string | undefined>) => staffPromiseMaterialLine(pickup, env) + ackAfterPromiseMaterial(env);
  const clash = (t: string) => t.includes(C) && t.includes(A2);
  t("#598 スイッチは既定 off・段の表で on", !staffPromiseCNoteFollowOn({}) && staffPromiseCNoteFollowOn({ STAFF_PROMISE_C_NOTE_FOLLOW: "on" }));
  t("#598 off は今まで通り（ピックアップの約束が開くと決定 C の1文が入る）", staffPromiseMaterialLine(pickup, {}).includes(C));
  t("#598 自己点検: off で env が無い本番の形は、同じ行に決定 C と A2 が並ぶ（直す前の食い違いを試験で持つ）", clash(joined({})));
  const on = { STAFF_PROMISE_C_NOTE_FOLLOW: "on" };
  t("#598 on・REPLY 無し: 決定 C の1文は入らない・約束を果たす AIX の番は残る", !staffPromiseMaterialLine(pickup, on).includes(C) && /約束を果たす AIX の番/.test(staffPromiseMaterialLine(pickup, on)));
  t("#598 on・決定 C に戻した時（REPLY=on）は1文が入る（ackAfterPromiseMaterial も C の形）", staffPromiseMaterialLine(pickup, { ...on, ACK_AFTER_PROMISE_REPLY: "on" }).includes(C) && ackAfterPromiseMaterial({ ACK_AFTER_PROMISE_REPLY: "on" }).includes("決定 10/14 C"));
  t("#598 on・BRAIN=off は1文なし", !staffPromiseMaterialLine(pickup, { ...on, ACK_AFTER_PROMISE_BRAIN: "off" }).includes(C));
  // 構造: on の時、REPLY×BRAIN のどの組でも同じ行に C と A2 が並ばない
  let ok = true;
  for (const r of [undefined, "on", "off", "ON ", "shadow"]) for (const b of [undefined, "off", "on"]) {
    const env: Record<string, string | undefined> = { ...on, ACK_AFTER_PROMISE_REPLY: r, ACK_AFTER_PROMISE_BRAIN: b };
    if (clash(joined(env))) ok = false;
  }
  t("#598 on: REPLY×BRAIN の15組どれも同じ行に決定 C と A2 が並ばない", ok);
  t("#598 ピックアップでない約束（見積だけ）は on/off とも決定 C の1文なし", !staffPromiseMaterialLine({ estimatePromisedUnfulfilled: true }, {}).includes(C) && !staffPromiseMaterialLine({ estimatePromisedUnfulfilled: true }, on).includes(C));
  t("#598 約束なしは空のまま", staffPromiseMaterialLine({}, on) === "" && staffPromiseMaterialLine({}, {}) === "");
}
console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
