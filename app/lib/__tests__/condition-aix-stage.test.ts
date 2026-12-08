// 実行: npx tsx app/lib/__tests__/condition-aix-stage.test.ts
import assert from "node:assert/strict";
import { AIX_STAGE_TABLE, aixLeafKey, aixStageOf, aixStageRates, wishOfCustomer } from "../condition-aix-stage";
import { moveInKindCode } from "../move-in-want-score";
import { termsReasonCodes, judgeProperty, buildCustomerProfile, parsePropertyFacts, type CustomerProfile } from "../property-brain";
import { parseListingTerms } from "../listing-terms";
import { STAGED_SWITCHES, stagedOn } from "../switch-stage";
import { parseMoveInWant } from "../move-in-want";
import { viewingTimeAsMoveIn } from "../condition-reading";
import { moveInPastLine } from "../move-in-line";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG ${name}`); throw e; } };

t("16欄（L2 の condition-map と同じ名前・12/08 に search_mode）", () => assert.equal(new Set(AIX_STAGE_TABLE.map((r) => r.field)).size, 16));
t("検索の形は決まった時だけ希望に数える", () => {
  assert.equal(wishOfCustomer({ condition_tiers: { search_mode: { mode: "station", needs_check: false } } }).search_mode, true);
  assert.equal(wishOfCustomer({ condition_tiers: { search_mode: { mode: "location", needs_check: true } } }).search_mode, false);
  assert.equal(wishOfCustomer({ condition_tiers: {} }).search_mode, false);
  assert.equal(aixLeafKey("search_mode"), "condition:match/field=search_mode/stage=aix");
});
t("階数の札（実物の札）", () => {
  assert.deepEqual(aixStageOf("floor_level", ["RENT_OK", "EQUIP_FLOOR2_OK", "IMAGE_FLOOR_2_PLUS_NG", "EQUIP_BATH_OK"]), ["EQUIP_FLOOR2_OK", "IMAGE_FLOOR_2_PLUS_NG"]);
  assert.deepEqual(aixStageOf("equipment", ["EQUIP_FLOOR2_OK", "EQUIP_BATH_OK", "IMAGE_STORAGE_OK"]), ["EQUIP_BATH_OK", "IMAGE_STORAGE_OK"]);
});
t("区と駅を分ける", () => {
  assert.deepEqual(aixStageOf("area_town", ["AREA_WARD_OK", "AREA_STATION_OK", "RENT_OK"]), ["AREA_WARD_OK", "AREA_STATION_OK"]);
  assert.deepEqual(aixStageOf("area_station", ["AREA_WARD_OK", "AREA_STATION_OK", "PROPOSAL_AREA_X"]), ["AREA_STATION_OK", "PROPOSAL_AREA_X"]);
});
t("入居時期は新しい札も入る", () => assert.deepEqual(aixStageOf("move_in", ["MOVE_IN_WANT_PAST", "RENT_OK"]), ["MOVE_IN_WANT_PAST"]));
t("葉の鍵", () => assert.equal(aixLeafKey("floor_level"), "condition:match/field=floor_level/stage=aix"));
t("割合", () => {
  const r = aixStageRates([
    { wish: { move_in: true }, reasonCodes: ["MOVE_IN_OK"] },
    { wish: { move_in: true }, reasonCodes: ["RENT_OK"] },
    { wish: { rent: true }, reasonCodes: ["RENT_OK"] },
  ]);
  const mv = r.find((x) => x.field === "move_in")!;
  assert.deepEqual([mv.wish, mv.hit, mv.rate], [2, 1, 0.5]);
  assert.equal(r.find((x) => x.field === "walk")!.rate, null);
});
// 実物の値（直近30日に札が付かなかった入居時期の希望・12月の物件）
t("入居時期の札: 実物の値", () => {
  const reg = "2026-10-20T00:00:00Z", today = "2026-12-05T00:00:00Z";
  const k = (v: string) => moveInKindCode(parseMoveInWant(v, { registeredAt: reg, today }).kind, v);
  assert.equal(k("いつでも"), "MOVE_IN_ANY");
  assert.equal(k("部屋があれば"), "MOVE_IN_ANY");
  assert.equal(k("冬"), "MOVE_IN_WANT_VAGUE");
  assert.equal(k("来年"), "MOVE_IN_WANT_VAGUE");
  assert.equal(k("21日16時希望"), "MOVE_IN_WANT_UNREAD");
  assert.equal(k("11月上旬"), "MOVE_IN_WANT_PAST");
  assert.equal(k("1月末"), null);
  assert.equal(moveInKindCode("by"), null);
  assert.equal(moveInKindCode("asap"), null);
  assert.equal(moveInKindCode(null), null);
  console.log("  実物の読み: 11月上旬=", parseMoveInWant("11月上旬", { registeredAt: reg, today }).kind, "・来年=", parseMoveInWant("来年", { registeredAt: reg, today }).kind, "・1月末=", parseMoveInWant("1月末", { registeredAt: reg, today }).kind, "・21日16時希望=", parseMoveInWant("21日16時希望", { registeredAt: reg, today }).kind);
});
t("段の名簿に既定 off で載る（サーバーの口で読む）", () => {
  assert.deepEqual(STAGED_SWITCHES.find((r) => r.name === "MOVE_IN_WANT_KINDS_SCORE")?.defaultStage, { kind: "off" });
  assert.equal(stagedOn("MOVE_IN_WANT_KINDS_SCORE", {}), false);
  assert.equal(stagedOn("MOVE_IN_WANT_KINDS_SCORE", { MOVE_IN_WANT_KINDS_SCORE: "on" }), true);
});
t("札は opts.moveInKinds の時だけ（既定は今のまま札なし）", () => {
  const reg = "2026-10-20T00:00:00Z", today = "2026-12-05T00:00:00Z";
  const terms = parseListingTerms("賃料 6.5万円 管理費 5000円 敷金なし 礼金1ヶ月 間取り 1K 専有面積 25.0㎡ 構造 RC造 所在階 3階 駐輪場あり");
  const prof = { moveInWant: parseMoveInWant("11月上旬", { registeredAt: reg, today }) } as unknown as CustomerProfile;
  assert.ok(terms.hasText);
  const off = termsReasonCodes(terms, prof, { today });
  const on = termsReasonCodes(terms, prof, { today, moveInKinds: true });
  assert.ok(!off.some((c) => c.startsWith("MOVE_IN_WANT")), off.join(","));
  assert.ok(on.includes("MOVE_IN_WANT_PAST"), on.join(","));
});
t("過ぎた入居の希望の1行（MOVE_IN_PAST_LINE）", () => {
  const now = "2026-12-08T03:00:00Z", set = "2026-10-20T00:00:00Z";
  const ln = moveInPastLine({ registered: "11月上旬", setAtIso: set, nowIso: now });
  assert.match(ln, /11月上旬/); assert.ok(ln.includes("12/8"), ln); assert.match(ln, /聞き直す候補/);
  assert.equal(moveInPastLine({ registered: "1月末", setAtIso: set, nowIso: now }), "", "先の希望は出さない");
  assert.equal(moveInPastLine({ registered: "いつでも", setAtIso: set, nowIso: now }), "");
  assert.equal(moveInPastLine({ registered: "", setAtIso: set, nowIso: now }), "");
  // 会話で先の入居を言い直していれば出さない
  assert.equal(moveInPastLine({ registered: "11月上旬", setAtIso: set, nowIso: now, customerMsgs: [{ text: "入居は1月中旬にしたいです", created_at: "2026-12-01T00:00:00Z" }] }), "");
  // 入居の語の無い通（内覧の日）は言い直しにしない
  assert.notEqual(moveInPastLine({ registered: "11月上旬", setAtIso: set, nowIso: now, customerMsgs: [{ text: "21日16時に内覧希望です", created_at: "2026-12-01T00:00:00Z" }] }), "");
  assert.deepEqual(STAGED_SWITCHES.find((r) => r.name === "MOVE_IN_PAST_LINE")?.defaultStage, { kind: "off" });
});
t("段の希望は強い・絶対の要望だけ（できれば は数えない）", () => {
  assert.equal(wishOfCustomer({ requirement_strength: { move_in: { strength: "nice", evidence: "なるべく" } } }).tier, false);
  assert.equal(wishOfCustomer({ requirement_strength: { move_in: { strength: "strong" } } }).tier, true);
  assert.equal(wishOfCustomer({ requirement_strength: JSON.stringify({ rent_max: { strength: "must" } }) }).tier, true);
  assert.equal(wishOfCustomer({}).tier, false);
});
t("内覧の日時を入居時期の欄に書かない（入口・実物の値）", () => {
  assert.equal(viewingTimeAsMoveIn("21日16時希望"), true);
  assert.equal(viewingTimeAsMoveIn("土曜の内覧希望"), true);
  for (const v of ["11月上旬", "12月20日入居", "即時入居", "1月末までに引っ越し", "入居時期は未定", "来年1〜2月頃", "いつでも", "3月1日から住みたい", null, 5]) assert.equal(viewingTimeAsMoveIn(v), false, String(v));
});
t("初期費用の上限内の観測の札（0点・verdict は変えない）", () => {
  const p = buildCustomerProfile({ rent_max: 80_000, floor_plan: "1LDK", initial_cost_limit: 300_000 });
  const j = judgeProperty(parsePropertyFacts(["【1】テスト", "7.2万円 管理費 5,000円", "1LDK", "敷1ヶ月 礼1ヶ月", "芦原橋駅 徒歩8分", "AD 1ヶ月"].join("\n")), p);
  assert.ok(j.reasonCodes.includes("INITIAL_COST_WITHIN_LIMIT"), j.reasonCodes.join(","));
  const over = judgeProperty(parsePropertyFacts(["【1】テスト", "7.2万円 管理費 5,000円", "1LDK", "敷2ヶ月 礼2ヶ月", "芦原橋駅 徒歩8分", "AD 1ヶ月"].join("\n")), buildCustomerProfile({ rent_max: 80_000, floor_plan: "1LDK", initial_cost_limit: 100_000 }));
  assert.ok(over.reasonCodes.includes("INITIAL_COST_OVER_LIMIT") && !over.reasonCodes.includes("INITIAL_COST_WITHIN_LIMIT"));
  assert.equal(wishOfCustomer({ initial_cost_limit: 0 }).initial_cost, false);
  assert.equal(wishOfCustomer({ initial_cost_limit: 0, preferences: "初期費用を抑えたい" }).initial_cost, true);
});
t("段は設備のできれば・必須の札も入る（#790）", () => {
  assert.deepEqual(aixStageOf("tier", ["EQUIP_AUTOLOCK_SOFT_OK", "EQUIP_BATH_TOILET_MUST_OK", "TIER_1", "EQUIP_AUTOLOCK_OK", "RENT_OK"]), ["EQUIP_AUTOLOCK_SOFT_OK", "EQUIP_BATH_TOILET_MUST_OK", "TIER_1"]);
});
console.log(`condition-aix-stage ok ${ok}`);
