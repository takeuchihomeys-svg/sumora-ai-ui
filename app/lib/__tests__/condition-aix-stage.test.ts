// 実行: npx tsx app/lib/__tests__/condition-aix-stage.test.ts
import assert from "node:assert/strict";
import { AIX_STAGE_TABLE, aixLeafKey, aixStageOf, aixStageRates } from "../condition-aix-stage";
import { moveInKindCode, moveInWantKindsScoreOn } from "../move-in-want-score";
import { parseMoveInWant } from "../move-in-want";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG ${name}`); throw e; } };

t("15欄（L2 の condition-map と同じ名前）", () => assert.equal(new Set(AIX_STAGE_TABLE.map((r) => r.field)).size, 15));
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
t("スイッチは既定 off", () => assert.equal(moveInWantKindsScoreOn({}), false));
console.log(`condition-aix-stage ok ${ok}`);
