// npx tsx app/lib/__tests__/equip-want-alias-wide.test.ts
// 2026-12-11 作業員D: お客様の設備の言い方の言い換え（EQUIP_WANT_ALIAS_WIDE・既定 off・listing-equipment.WANT_ALIAS_WIDE）
//   本番 438人に当てて変わるのは5人（足すだけ・消える希望0）。資料の読み（unlisted は ng にしない）は変えない
import assert from "node:assert/strict";
import { parseEquipmentWants, parseListingEquipment, matchEquipment } from "../listing-equipment";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0;
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const keys = (c: Record<string, string>) => parseEquipmentWants(c).wants.map((w) => `${w.key}:${w.mode}`);
const withEnv = <T>(v: string, f: () => T): T => { const prev = process.env.EQUIP_WANT_ALIAS_WIDE; process.env.EQUIP_WANT_ALIAS_WIDE = v; try { return f(); } finally { if (prev == null) delete process.env.EQUIP_WANT_ALIAS_WIDE; else process.env.EQUIP_WANT_ALIAS_WIDE = prev; } };

// ── off は今のまま（uncovered に残る）
withEnv("off", () => {
  eq(keys({ preferences: "洗面所とトイレ別希望" }), [], "off: 洗面所とトイレ別は今まで通り拾わない");
  eq(keys({ preferences: "屋内洗濯機置き場" }), [], "off: 屋内洗濯機置き場");
});
// ── on: 本番の言い方（伏せた形）
withEnv("on", () => {
  eq(keys({ preferences: "洗面所とトイレ別希望" }), ["washbasin:must"], "洗面所とトイレ別＝独立洗面台（竹内さん 11/30 の言い方）");
  eq(keys({ preferences: "洗面所とトイレ別希望" }).includes("bath_toilet:must"), false, "バス・トイレ別にはしない");
  eq(keys({ preferences: "屋内洗濯機置き場" }), ["laundry_in:must"], "屋内洗濯機置き場");
  eq(keys({ preferences: "炊飯器を置けるスペースが必要なためアイランドキッチンを希望" }), ["counter_kitchen:must"], "アイランドキッチン");
  eq(keys({ preferences: "トイレシャワー付" }), ["washlet:must"], "トイレシャワー付");
  eq(keys({ preferences: "キッチンはガス" }), ["gas_stove:must"], "キッチンはガス");
  eq(keys({ preferences: "ガス代が安い" }), [], "ガス代は拾わない");
  eq(keys({ ng_points: "屋内洗濯機置き場なし" }), keys({ ng_points: "室内洗濯機置き場なし" }), "NG欄の向きは今の言い方（室内洗濯機）と同じ扱い");
  // 今の読みは変えない
  eq(keys({ preferences: "バストイレ別・独立洗面台" }), ["bath_toilet:must", "washbasin:must"], "今の言い方はそのまま");
  // ── 資料の側: 書いていない物は unlisted（ng にしない）・独立洗面台は資料の「独立」の言葉で読む（洗面化粧台だけでは ok にしない＝11/30）
  const wants = parseEquipmentWants({ preferences: "洗面所とトイレ別希望" });
  const doc = (eqLine: string) => `仲介\nエステムコート〇〇 907 号室\n所在地 大阪府大阪市〇〇区\n賃料 60,000 円 管理費・共益費 8,000 円\n間取り 1K 専有面積 20.8 ㎡\n構造 鉄筋コンクリート 階建 / 総戸数 15 階建 / 180 戸\n所在階 9 階 主要採光面 東向き\n設備\n${eqLine}\n備考\nなし`;
  const unl = matchEquipment(wants, parseListingEquipment(doc("都市ガス , バス・トイレ別 , エアコン , オートロック")));
  eq(unl.rows.map((r) => r.result), ["unlisted"], "資料に書いていない＝unlisted");
  const vanity = matchEquipment(wants, parseListingEquipment(doc("都市ガス , 洗面化粧台 , エアコン , オートロック")));
  eq(vanity.rows.map((r) => r.result), ["unlisted"], "洗面化粧台の語だけでは独立洗面台にしない");
  const okRow = matchEquipment(wants, parseListingEquipment(doc("都市ガス , 独立洗面台 , エアコン , オートロック")));
  eq(okRow.rows.map((r) => r.result), ["ok"], "独立洗面台と書いてあれば ok");
});
// ── スイッチの行
const row = STAGED_SWITCHES.find((s) => s.name === "EQUIP_WANT_ALIAS_WIDE");
ok(row && row.defaultStage.kind === "off", "EQUIP_WANT_ALIAS_WIDE 既定 off");

console.log(`equip-want-alias-wide: ${n} OK`);
