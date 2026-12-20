// app/lib/__tests__/aix-field-prefill.test.ts — AIX の欄の先入れ（2026-12-10 作業員D）
//   実行: npx tsx app/lib/__tests__/aix-field-prefill.test.ts
//   見る形: 出どころの順（資料→前の AIX）・根拠が無ければ空・違う物件の値を入れない・複数物件の送信の値は使わない・順位で並べ替える・スイッチ既定 off
import assert from "node:assert/strict";
import { aixFieldPrefillOn, prefillVacateDate, prefillMoveInAvailable, prefillMeetingDateTime, prefillLandlordFeeYen, parseMoveInTiming, feeMonthsOf, planByRanking, FIELD_PREFILL_PLAN, sameProperty } from "../aix-field-prefill";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const target = "スプランディッド大阪EAST 902号室";

t("スイッチ: 既定 off・on だけ on", () => {
  assert.equal(aixFieldPrefillOn(undefined), false);
  assert.equal(aixFieldPrefillOn("pct:50"), false);
  assert.equal(aixFieldPrefillOn("on"), true);
});

t("同じ物件: 号室が両方ある時は号室も見る", () => {
  assert.equal(sameProperty("スプランディッド大阪EAST 902号室", "スプランディッド大阪ＥＡＳＴ"), true);
  assert.equal(sameProperty("スプランディッド大阪EAST 902号室", "スプランディッド大阪EAST 1003号室"), false);
});

t("① 退去予定日: 資料（物件名が同じ）→ 前の AIX → 空", () => {
  assert.deepEqual(prefillVacateDate({ target, doc: { vacateDate: "2026年12月下旬予定", moveInTiming: null, matchedName: true } })?.source, "material");
  // 資料の物件名が違う（matchedName false）なら資料は使わない
  assert.equal(prefillVacateDate({ target, doc: { vacateDate: "12月下旬", moveInTiming: null, matchedName: false } }), null);
  const prev = [{ at: "2026-12-08T10:00:00Z", aixType: "property_check_result", propertyNames: [target], choices: { vacate_date: "12月20日" } }];
  assert.equal(prefillVacateDate({ target, prevSends: prev })?.value, "12月20日");
  assert.equal(prefillVacateDate({ target, prevSends: prev })?.source, "aix_history");
  // 対象の物件が無ければ空
  assert.equal(prefillVacateDate({ target: null, prevSends: prev }), null);
});

t("① 前の AIX: 違う物件・複数物件をまとめた送信の値は使わない・新しい方を採る", () => {
  assert.equal(prefillVacateDate({ target, prevSends: [{ at: "2026-12-08T10:00:00Z", aixType: "property_check_result", propertyNames: ["エスリード本町 305号室"], choices: { vacate_date: "1月10日" } }] }), null);
  assert.equal(prefillVacateDate({ target, prevSends: [{ at: "2026-12-08T10:00:00Z", aixType: "property_check_result", propertyNames: [target, "エスリード本町 305号室"], choices: { vacate_date: "1月10日" } }] }), null);
  const p = prefillVacateDate({ target, prevSends: [
    { at: "2026-12-01T10:00:00Z", aixType: "property_check_result", propertyNames: [target], choices: { vacate_date: "12月10日" } },
    { at: "2026-12-08T10:00:00Z", aixType: "property_check_result", propertyNames: [target], choices: { vacate_date: "12月20日" } },
  ] });
  assert.equal(p?.value, "12月20日");
});

t("② 入居可能時期の読み", () => {
  assert.deepEqual(parseMoveInTiming("2026/12下旬"), { month: "12月", period: "下旬" });
  assert.deepEqual(parseMoveInTiming("2027年1月上旬予定"), { month: "1月", period: "上旬" });
  assert.deepEqual(parseMoveInTiming("12月末"), { month: "12月", period: "下旬" });
  assert.equal(parseMoveInTiming("即入居可"), null);
  assert.equal(parseMoveInTiming("相談"), null);
});

t("② 入居可能日: 資料 → 前の AIX（同じ送信の旬だけ）", () => {
  assert.deepEqual(prefillMoveInAvailable({ target, doc: { vacateDate: null, moveInTiming: "2026/12下旬", matchedName: true } })?.value, { month: "12月", period: "下旬" });
  const p = prefillMoveInAvailable({ target, prevSends: [{ at: "2026-12-08T10:00:00Z", aixType: "property_check_result", propertyNames: [target], choices: { move_in_month: "1", move_in_period: "上旬" } }] });
  assert.deepEqual(p?.value, { month: "1月", period: "上旬" });
  assert.equal(prefillMoveInAvailable({ target, doc: { vacateDate: null, moveInTiming: "即入居可", matchedName: true } }), null);
});

t("③ 待ち合わせ: 内覧の記録から・違う物件の記録は入れない・記録が無ければ空", () => {
  const p = prefillMeetingDateTime({ target, viewing: { ymd: "2026-12-13", time: "14:00", name: "スプランディッド大阪EAST", source: "viewing_history" } });
  assert.deepEqual(p?.value, { date: "12/13（日）", time: "14:00" });
  assert.equal(p?.source, "viewing_record");
  assert.equal(prefillMeetingDateTime({ target, viewing: { ymd: "2026-12-13", time: "14:00", name: "エスリード本町", source: "viewing_history" } }), null);
  assert.equal(prefillMeetingDateTime({ target, viewing: null }), null);
  assert.equal(prefillMeetingDateTime({ target: null, viewing: { ymd: "2026-12-13", time: "9:30", name: null, source: "staff_meeting_text" } })?.value.time, "09:30");
});

t("④ 報酬の円: 台帳の家賃×月数・割れる/無い/月数が読めない時は空", () => {
  const led = [{ name: target, rent: 67000 }];
  assert.equal(feeMonthsOf("家賃半月分"), 0.5);
  assert.equal(feeMonthsOf("家賃2ヶ月分"), 2);
  assert.equal(prefillLandlordFeeYen({ target, sentLedger: led }, "家賃1ヶ月分")?.value, "67,000");
  assert.equal(prefillLandlordFeeYen({ target, sentLedger: led }, "家賃半月分")?.value, "33,500");
  assert.equal(prefillLandlordFeeYen({ target, sentLedger: led }, ""), null);
  assert.equal(prefillLandlordFeeYen({ target, sentLedger: [...led, { name: "スプランディッド大阪EAST", rent: 69000 }] }, "家賃1ヶ月分"), null);
  assert.equal(prefillLandlordFeeYen({ target, sentLedger: [{ name: "エスリード本町 305号室", rent: 70000 }] }, "家賃1ヶ月分"), null);
});

t("順位で並べ替える（明朝に上から繋ぐ）", () => {
  assert.deepEqual(planByRanking({}), FIELD_PREFILL_PLAN.map((p) => p.key));
  assert.deepEqual(planByRanking({ "meeting_place.meeting_date": 40, "property_check_result.vacate_date": 12 })[0], "meetingDateTime");
});

console.log(`${n} pass`);

// 2026-12-10 作業員D: ほかの AIX へ広げた欄（まだつながない）
import { prefillRoomNo, prefillViewingArea, prefillRoomChoices, prefillSendKeyword, AIX_FIELDS_WITHOUT_MATERIAL } from "../aix-field-prefill";
let n2 = 0;
const t2 = (name: string, f: () => void) => { f(); n2++; console.log("ok", name); };
t2("号室: 対象の物件の号室・出どころは物件名と同じ・号室が無ければ空", () => {
  assert.equal(prefillRoomNo({ value: "見本館 902号室", source: "brain", reason: "ブレインの今の物件" })?.value, "902");
  assert.equal(prefillRoomNo({ value: "見本館 902号室", source: "pickup", reason: "売上サポ" })?.source, "pickup");
  assert.equal(prefillRoomNo({ value: "見本館", source: "brain", reason: "x" }), null);
  assert.equal(prefillRoomNo(null), null);
});
t2("内覧のエリア: 同じ建物の最寄り駅→区・割れたら空", () => {
  assert.equal(prefillViewingArea("見本館 902号室", [{ name: "見本館 902号室", station: "難波", ward: "浪速区" }])?.value, "難波");
  assert.equal(prefillViewingArea("見本館", [{ name: "見本館 902号室", station: null, ward: "浪速区" }])?.value, "浪速区");
  assert.equal(prefillViewingArea("見本館", [{ name: "見本館 902号室", station: "難波" }, { name: "見本館 1003号室", station: "大国町" }]), null);
  assert.equal(prefillViewingArea("別館", [{ name: "見本館 902号室", station: "難波" }]), null);
});
t2("申込の候補の号室: 号室が決まっていない時・同じ建物で2部屋以上", () => {
  assert.equal(prefillRoomChoices("見本館", ["見本館 902号室", "見本館 1003号室", "別館 101号室"])?.value, "902・1003");
  assert.equal(prefillRoomChoices("見本館 902号室", ["見本館 902号室", "見本館 1003号室"]), null);
  assert.equal(prefillRoomChoices("見本館", ["見本館 902号室"]), null);
});
t2("キーワード: 条件の行のこだわりをそのまま3つまで", () => {
  assert.equal(prefillSendKeyword(["築浅", "南向き", "ペット可", "2階以上"])?.value, "築浅・南向き・ペット可");
  assert.equal(prefillSendKeyword("築浅、独立洗面台")?.value, "築浅・独立洗面台");
  assert.equal(prefillSendKeyword(null), null);
});
t2("材料が無い欄の一覧: 2つの分けだけ・空でない", () => {
  assert.ok(AIX_FIELDS_WITHOUT_MATERIAL.length >= 10);
  assert.ok(AIX_FIELDS_WITHOUT_MATERIAL.every((r) => r.kind === "staff_only" || r.kind === "needs_material"));
});
console.log(`${n2} pass（広げた欄）`);

// 2026-12-10 作業員D: 材料の側から作った欄（ライフライン・管理会社の確認の側のペット・駐車場）
import { prefillLifeline, prefillPetParking } from "../aix-field-prefill";
import { propertyAboutFacts } from "../aix-check-about";
{
  const f = propertyAboutFacts("ガス会社指定業者（株）見本ガス\nペット: 猫1匹のみ可\n駐車場: 敷地内駐車場／空き1台／11,000円");
  const l = prefillLifeline({ ...f, matchedName: true });
  assert.deepEqual(l?.value, { designation: "指定あり", contacts: "(株)見本ガス" });
  assert.equal(prefillLifeline({ ...f, matchedName: false }), null); // 違う物件の資料
  assert.equal(prefillLifeline({ ...propertyAboutFacts("共用部: 都市ガス"), matchedName: true }), null); // 読めない→空
  const pp = prefillPetParking({ ...f, matchedName: true });
  assert.equal(pp.pet?.value.policy, "可");
  assert.equal(pp.parking?.value.fee, "11,000円");
  assert.deepEqual(prefillPetParking({ ...f, matchedName: false }), { pet: null, parking: null });
  console.log("ok 材料の側から作った欄（3）");
}
