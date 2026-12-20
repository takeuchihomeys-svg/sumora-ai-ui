// npx tsx app/lib/__tests__/property-understanding.test.ts
// 2026-12-09 作業員L2（台帳 #479）: 送る物件ごとの合う・外れ・読めていない欄。札は 12/08 の売上サポの実物の行（id 196113〜196115）のまま・物件名は伏せた
import assert from "node:assert/strict";
import { understandProperty, buildUnderstandingNote, understandingLine, verdictsByKey, PER_PROP_MAX, MAX_PROPS } from "../property-understanding";
import { readPrefMap, type PrefItem, type PrefMap } from "../pref-map";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const it = (x: Partial<PrefItem> & Pick<PrefItem, "item" | "strength">): PrefItem => ({ emphasis: false, relax_rank: null, quote: "", src: "message", at: "2026-12-09T00:00:00Z", ...x });
const mapOf = (items: PrefItem[]): PrefMap => readPrefMap({ condition_tiers: { pref_map: { v: 1, at: "2026-12-09T00:00:00Z", conv: "yuma0000", items, disagree: [] } } })!;

const R115 = { property_name: "物件A", summary_text: "物件A 101\n118,000円 8,000円\n2LDK 51.84㎡", location: { ward: "大阪市西区" },
  reason_codes: ["RENT_OK", "RENT_BAND_LOWER", "FLOOR_PLAN_MATCH", "BUILDING_AGE_OVER", "ALREADY_SENT_SAME_ROOM", "AD_1M_HELD", "MOVE_IN_OK", "EQUIP_BATH_TOILET_MUST_OK", "EQUIP_PET_UNLISTED", "EQUIP_AUTOLOCK_OK", "EQUIP_FLOOR2_OK", "EQUIP_STRUCTURE_OK", "AREA_STATION_WIDE", "WALK_NEAR_N", "SEARCH_PINPOINT_HELD"] };
const R114 = { property_name: "物件B", summary_text: "物件B 202\n140,000円 20,000円\n1LDK 45㎡", location: { ward: "大阪市西区" },
  reason_codes: ["RENT_WIDE", "RENT_ABOVE_USUAL", "ZERO_ZERO", "FLOOR_PLAN_MATCH", "BUILDING_AGE_OK", "AD_1M_HELD", "MOVE_IN_UNKNOWN", "CONTRACT_FIXED", "FREE_RENT", "EQUIP_BATH_TOILET_MUST_OK", "EQUIP_PET_OK", "EQUIP_AUTOLOCK_OK", "EQUIP_FLOOR2_OK", "EQUIP_STRUCTURE_OK_MAX", "AREA_STATION_2STOPS", "AGE_COL_W10", "WALK_NEAR_N"] };
const R113 = { property_name: "物件C", summary_text: "物件C 303\n133,000円 12,000円\n1LDK 45.51㎡", location: { ward: "大阪市中央区" },
  reason_codes: ["RENT_OK", "RENT_BAND_UPPER", "ZERO_ZERO", "FLOOR_PLAN_MATCH", "BUILDING_AGE_OK", "AD_HIGH", "MOVE_IN_UNKNOWN", "EQUIP_BATH_TOILET_UNLISTED", "EQUIP_PET_OK", "EQUIP_AUTOLOCK_OK", "EQUIP_FLOOR2_OK", "EQUIP_STRUCTURE_OK", "AREA_NEAR", "WALK_NEAR_N", "IMAGE_BATH_TOILET_SEPARATE_OK", "FIT_ALL"] };

const MAP = mapOf([
  it({ item: "building_age", strength: "must", emphasis: true, quote: "築浅じゃないと嫌" }),
  it({ item: "rent", strength: "first", quote: "13万まで" }),
  it({ item: "floor_plan", strength: "first", quote: "1LDKか2LDK" }),
  it({ item: "move_in", strength: "second", quote: "来月中くらい" }),
  it({ item: "floor_level", strength: "second", quote: "2階以上" }),
  it({ item: "equipment", strength: "first", quote: "オートロック" }),
  it({ item: "other", strength: "second", quote: "日当たり" }),
]);

t("地図あり: 必須の築年が外れ・家賃と間取りは合う・階は設備の札（FLOOR2）で合う", () => {
  const u = understandProperty(R115, { map: MAP });
  assert.equal(u.mapped, true);
  assert.deepEqual(u.facts, ["2LDK", "11.8万円", "西区"]);
  assert.deepEqual(u.misses.map((x) => x.item), ["building_age"]);
  assert.equal(u.misses[0].strength, "must");
  assert.ok(u.why.some((x) => x.item === "rent") && u.why.some((x) => x.item === "floor_plan") && u.why.some((x) => x.item === "floor_level"));
  assert.ok(!u.items.some((x) => x.item === "other"), "その他は札が無いので出さない");
});
t("地図あり: 入居が MOVE_IN_UNKNOWN なら読めていない・家賃の幅は合うの側（幅の内）", () => {
  const u = understandProperty(R114, { map: MAP });
  assert.ok(u.unread.some((x) => x.item === "move_in"));
  assert.equal(u.items.find((x) => x.item === "rent")?.verdict, "wide");
  assert.ok(understandingLine(u, 1).includes("家賃(第一・幅の内)"));
});
t("地図あり: 設備は地図の言葉（オートロック）に当たる札だけで見る", () => {
  const v = verdictsByKey(R113.reason_codes, ["オートロック"]);
  assert.equal(v.get("equipment")?.v, "ok");
  assert.deepEqual(v.get("equipment")?.by, ["EQUIP_AUTOLOCK_OK"]);
  const all = verdictsByKey(R113.reason_codes);
  assert.equal(all.get("equipment")?.v, "ok", "言葉が無ければ全部の設備の札で（BATH_TOILET の UNLISTED は読めた札があれば数えない）");
  assert.equal(all.get("pet")?.v, "ok", "EQUIP_PET はペットの項目");
});
t("地図なし: 条件の欄にある項目だけ・強さは付けない・読めていない欄は出す", () => {
  const cond = "エリア: 西区\n間取り: 1LDK\n家賃: 13万円以内\n入居: 1月中旬\n築年数: 10年以内";
  const u = understandProperty(R114, { map: null, conditionsText: cond });
  assert.equal(u.mapped, false);
  assert.deepEqual(u.items.map((x) => x.item), ["area", "floor_plan", "rent", "move_in", "building_age"]);
  assert.ok(u.items.every((x) => x.strength === null));
  assert.deepEqual(u.unread.map((x) => x.item), ["move_in"]);
  const note = buildUnderstandingNote([u]);
  assert.ok(note.startsWith("【送る物件ごとの合う・外れ・読めていない欄（条件の欄×資料の札・事実だけ）】"));
  assert.ok(note.includes("読めていない: 入居時期"));
});
t("地図も条件の欄も無い: 空（材料を出さない）", () => {
  assert.equal(buildUnderstandingNote([understandProperty(R113, { map: null, conditionsText: "" })]), "");
  assert.equal(buildUnderstandingNote([]), "");
});
t("上限: 1物件 PER_PROP_MAX 字・物件は MAX_PROPS 件まで（残りは「ほか N件」）", () => {
  const us = Array.from({ length: 11 }, (_, i) => understandProperty({ ...R115, property_name: `とても長い名前の物件${"ー".repeat(80)}${i}` }, { map: MAP }));
  const note = buildUnderstandingNote(us);
  const lines = note.split("\n").filter((l) => /^\d+\. /.test(l));
  assert.equal(lines.length, MAX_PROPS);
  assert.ok(lines.every((l) => l.length <= PER_PROP_MAX));
  assert.ok(note.includes(`ほか ${11 - MAX_PROPS}件`));
});
t("AD・点数の札（AD_1M_HELD・FIT_ALL・AD_HIGH）は文に出さない", () => {
  const note = buildUnderstandingNote([R115, R114, R113].map((r) => understandProperty(r, { map: MAP })));
  assert.ok(!/AD|点|利益|FIT/.test(note));
});
console.log(`property-understanding: ${n} ok`);
