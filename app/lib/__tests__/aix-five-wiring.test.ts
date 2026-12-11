// npx tsx app/lib/__tests__/aix-five-wiring.test.ts
// 2026-12-11 作業員D（竹内さんの決め 12/11「広さ以外は AIX ツールで分析した方が正確」・統括役 B・C）:
//   B  EQUIP_SCORE_TEXT_LOOSE: 採点の設備にも資料の言い換え（ok に上げるだけ・ng と設置可は触らない・独立洗面台は両方が読める時だけ）
//   C1 MOVE_IN_SET_AT_HISTORY: 入居時期の年の基準を条件を直した日に（move_in_set_at）
//   C2 MOVE_IN_RENT_EARLY_NOTE: 資料の入居できる日が入居の始まりより30日以上早い＝MOVE_IN_RENT_EARLY（0点）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { termsReasonCodes, buildCustomerProfile, reasonPoints, HOLD_REASON_CODES, DROP_REASON_CODES, MOVE_IN_RENT_EARLY_DAYS, type CustomerProfile } from "../property-brain";
import { parseListingTerms } from "../listing-terms";
import { parseMoveInWant } from "../move-in-want";
import { buildBatchEquipment } from "../pickup-equipment";
import { fillLooseEquipment } from "../listing-equipment-loose";
import type { ListingEquipment } from "../listing-equipment";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0;
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const today = "2026-12-11T03:00:00Z";

// ── C2: 家賃が先に発生の印
{
  const now = parseListingTerms("賃料 6.5万円 入居時期 即入居 間取り 1K 専有面積 25.0㎡ 構造 RC造 所在階 3階");
  const march = parseListingTerms("賃料 6.5万円 入居可能日 2027年3月上旬 間取り 1K 専有面積 25.0㎡");
  const prof = { moveInWant: parseMoveInWant("3月以降", { registeredAt: "2026-12-07T00:00:00Z", today }) } as unknown as CustomerProfile;
  ok(!termsReasonCodes(now, prof, { today }).includes("MOVE_IN_RENT_EARLY"), "渡さない時（off）は札なし");
  ok(termsReasonCodes(now, prof, { today, moveInRangeFrom: "2027-03-01" }).includes("MOVE_IN_RENT_EARLY"), "即入居で3月から＝80日早い→印");
  ok(!termsReasonCodes(march, prof, { today, moveInRangeFrom: "2027-03-01" }).includes("MOVE_IN_RENT_EARLY"), "3月上旬から入れる＝印なし");
  ok(!termsReasonCodes(now, prof, { today, moveInRangeFrom: "2027-01-09" }).includes("MOVE_IN_RENT_EARLY"), "29日早いだけ＝印なし");
  ok(termsReasonCodes(now, prof, { today, moveInRangeFrom: "2027-01-10" }).includes("MOVE_IN_RENT_EARLY"), "30日ちょうど＝印");
  eq(MOVE_IN_RENT_EARLY_DAYS, 30, "線は30日");
  eq(reasonPoints("MOVE_IN_RENT_EARLY"), 0, "0点");
  ok(!HOLD_REASON_CODES.has("MOVE_IN_RENT_EARLY") && !DROP_REASON_CODES.has("MOVE_IN_RENT_EARLY"), "保留・外すにしない");
  const unknown = parseListingTerms("賃料 6.5万円 間取り 1K 専有面積 25.0㎡ 構造 RC造 所在階 3階 駐輪場あり");
  ok(!termsReasonCodes(unknown, prof, { today, moveInRangeFrom: "2027-03-01" }).includes("MOVE_IN_RENT_EARLY"), "資料に入居時期が無い＝印なし（推測しない）");
}
// ── C1: 年の基準を条件を直した日に（5月に作り・11月に「4月」と直した人＝来年4月。作った日で読むと過ぎた月）
{
  const base = { move_in_time: "4月", created_at: "2026-05-10T00:00:00Z" };
  const old = buildCustomerProfile(base, [], [], null, { today });
  const fixed = buildCustomerProfile({ ...base, move_in_set_at: "2026-11-20T00:00:00Z" }, [], [], null, { today });
  eq(old.moveInWant?.kind, "past", "作った日（5月）で読むと 4月は過ぎた");
  eq([fixed.moveInWant?.kind, fixed.moveInWant?.wantBy], ["by", "2027-04-30"], "直した日（11月）で読むと来年4月");
}
// ── B: 採点の設備の補い（ok に上げるだけ・ng は触らない・設置可は拾わない・独立洗面台は両方）
{
  const doc = (line: string) => `仲介\nエステムコート〇〇 907 号室\n所在地 大阪府大阪市〇〇区\n賃料 60,000 円 管理費・共益費 8,000 円\n間取り 1K 専有面積 20.8 ㎡\n構造 鉄筋コンクリート 階建 / 総戸数 15 階建 / 180 戸\n所在階 9 階 主要採光面 東向き\n設備\n${line}\n備考\nなし`;
  const fill = (f: ListingEquipment, t: string | null) => ({ ...f, items: fillLooseEquipment(f.items, t).items });
  const cust = { preferences: "対面キッチン・宅配ボックス・独立洗面台" };
  const rows = [
    { key: "a", pdfText: doc("都市ガス , 対面型キッチン , 宅配便ボックス , 洗面化粧台 , バス・トイレ別") },
    { key: "b", pdfText: doc("都市ガス , 洗面化粧台 , エアコン") },
  ];
  const res = (fn: typeof fill | null, k: string) => Object.fromEntries(buildBatchEquipment(rows, cust, null, fn).rows.find((r) => r.key === k)!.match.rows.map((r) => [r.want.key, r.result]));
  eq(res(null, "a"), { counter_kitchen: "unlisted", delivery_box: "unlisted", washbasin: "unlisted" }, "off（補いなし）は今のまま");
  eq(res(fill, "a"), { counter_kitchen: "ok", delivery_box: "ok", washbasin: "ok" }, "on: 言い換えで ok・洗面化粧台＋バス・トイレ別＝独立洗面台");
  eq(res(fill, "b").washbasin, "unlisted", "洗面化粧台だけ（トイレと分かれているか読めない）は ok にしない");
  const install = [{ key: "c", pdfText: doc("都市ガス , ガスコンロ設置可 , エアコン") }];
  const instOf = (fn: typeof fill | null) => buildBatchEquipment(install, { preferences: "ガスコンロ・カウンターキッチン" }, null, fn).rows[0].match.rows.map((r) => `${r.want.key}:${r.result}`);
  eq(instOf(fill), instOf(null), "設置可の書き方は補いで変わらない（今の読み EQUIP_SCORE_INSTALL_ONLY のまま）");
  const inst2 = [{ key: "e", pdfText: doc("都市ガス , 対面キッチン設置可 , エアコン") }];
  eq(buildBatchEquipment(inst2, { preferences: "アイランドキッチン希望・カウンターキッチン" }, null, fill).rows[0].match.rows.map((r) => r.result).includes("ok") ? "ok" : "not", buildBatchEquipment(inst2, { preferences: "カウンターキッチン" }, null, null).rows[0].match.rows.map((r) => r.result).includes("ok") ? "ok" : "not", "補いは設置可の後の言い換えを ok に上げない");
  const ngDoc = [{ key: "d", pdfText: doc("都市ガス , 3点ユニット , エアコン") }];
  eq(buildBatchEquipment(ngDoc, { preferences: "バストイレ別" }, null, fill).rows[0].match.rows.map((r) => r.result), ["ng"], "ng は触らない");
}
// ── 配線（スイッチ3本 既定 off・サーバーの口が段で読む）
for (const name of ["EQUIP_SCORE_TEXT_LOOSE", "MOVE_IN_SET_AT_HISTORY", "MOVE_IN_RENT_EARLY_NOTE"]) {
  const row = STAGED_SWITCHES.find((s) => s.name === name);
  ok(row && row.defaultStage.kind === "off", `${name} 既定 off`);
}
const srv = readFileSync(join(__dirname, "..", "property-pickups-server.ts"), "utf8");
ok(srv.includes('stagedOn("EQUIP_SCORE_TEXT_LOOSE"') && srv.includes("prefMaps.equip, fillFacts)"), "B: 採点の口で補いを渡す");
ok(srv.includes('stagedOn("MOVE_IN_SET_AT_HISTORY"') && srv.includes("loadProfile(input.propertyCustomerId, searchOverride, { moveInSetAt })"), "C1: loadProfile に渡す");
ok(srv.includes('stagedOn("MOVE_IN_RENT_EARLY_NOTE"') && (srv.match(/moveInKinds, moveInRangeFrom,/g) ?? []).length === 2, "C2: 判定2か所に渡す");

console.log(`aix-five-wiring: ${n} OK`);
