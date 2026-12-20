// npx tsx app/lib/__tests__/cond-text-numeric.test.ts
// 2026-12-09 作業員F: 書き込みで新しく足された文字から数の列を作る（COND_TEXT_NUMERIC_FILL）。文は実物（65c2df5b・969f0162・d99ab7e6 の列と発言・名前は無い）
import assert from "node:assert/strict";
import { numOf, addedText, numericFromText, textNumericFill, withTextNumericFill } from "../cond-text-numeric";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const ON = { COND_TEXT_NUMERIC_FILL: "on" };

t("漢数字・数字", () => {
  assert.equal(numOf("八"), 8); assert.equal(numOf("十二"), 12); assert.equal(numOf("15"), 15); assert.equal(numOf("7.5"), 7.5); assert.ok(Number.isNaN(numOf("数")));
});
t("足された文字だけ", () => {
  assert.equal(addedText("初期費用50000円以下の物件のみ希望", "初期費用50000円以下の物件のみ希望・築浅"), "・築浅");
  assert.equal(addedText("", "8畳程度"), "8畳程度");
  assert.equal(addedText("a・b", "b・c"), "c");
  assert.equal(addedText("同じ", "同じ"), "");
});

// 65c2df5b 11/20: 書き手 format の書き込み（other_requests に「・築浅」を足した）。今の building_age=20
t("65c2df5b: 築浅 → building_age 10（今の 20 を上書き）・初期費用の円は家賃にしない", () => {
  const current = { other_requests: "初期費用50000円以下の物件のみ希望", building_age: 20, rent_max: 80000 };
  const conds = { other_requests: "初期費用50000円以下の物件のみ希望・築浅", desired_area: "東灘区・灘区・中央区・新神戸・芦屋・須磨区・妙法寺・名谷駅" };
  const r = textNumericFill(conds, current);
  assert.deepEqual(r.updates, { building_age: 10 });
  const out = withTextNumericFill(conds, current, { env: ON });
  assert.equal(out.building_age, 10);
  assert.equal(out.desired_area, conds.desired_area);
  assert.equal(withTextNumericFill(conds, current, { env: {} }), conds); // off は同じ物
});
t("65c2df5b: 初期費用50000円以下だけが足された時は何も作らない", () => {
  const r = textNumericFill({ other_requests: "初期費用50000円以下の物件のみ希望" }, { other_requests: "" });
  assert.deepEqual(r.updates, {});
});

// 969f0162 9/19「花隈周辺だと8畳ぐらいで同じ条件ぐらいの家15万以内はありますか。敷金礼金無しです。」→ preferences「8畳程度」
t("969f0162: 8畳は値にしない（㎡の候補＝要確認）", () => {
  const r = textNumericFill({ preferences: "8畳程度" }, { preferences: "", floor_area_min: null });
  assert.deepEqual(r.updates, {});
  assert.equal(r.pending.length, 1);
  assert.equal(r.pending[0].kind, "size_jo");
  assert.equal(r.pending[0].candidateM2, 13);
});
t("969f0162: 発言そのものなら 15万以内 → rent_max 150000・敷金礼金の文は家賃にしない", () => {
  const r = numericFromText("花隈周辺だと8畳ぐらいで同じ条件ぐらいの家15万以内はありますか。敷金礼金無しです。");
  assert.equal(r.updates.rent_max, 150000);
  assert.equal(r.updates.building_age, undefined);
});
t("書き込みが rent_max を持っていればそちらが先（読みの答えを上書きしない）", () => {
  const r = textNumericFill({ other_requests: "家賃15万以内", rent_max: 140000 }, { other_requests: "" });
  assert.deepEqual(r.updates, {});
});

// d99ab7e6: other_requests「ペット可で追加料金なし、ペット猫2匹のため広めの物件」
t("d99ab7e6: 数の無い広め → 値にしない（要確認の印）", () => {
  const r = textNumericFill({ other_requests: "ペット可で追加料金なし、ペット猫2匹のため広めの物件" }, { other_requests: "" });
  assert.deepEqual(r.updates, {});
  assert.deepEqual(r.pending.map((p) => p.kind), ["size_vague"]);
  const conds = { other_requests: "ペット可で追加料金なし、ペット猫2匹のため広めの物件" };
  assert.equal(withTextNumericFill(conds, { other_requests: "" }, { env: ON }), conds);
});
// 過去分の一覧（backfill --list 12/09 夜）を目で読んで見つけた誤り（実物の列の文）
t("0a4086ed: 築浅にはこだわらない・築30年程度以上でも可 → 築を作らない", () => {
  assert.deepEqual(numericFromText("築浅にはこだわらない・築30年程度以上の物件でも可・もう少し物件を探してほしい").updates, {});
});
t("d649b9cf: 共益費込で7万円くらい → 上限にしない（幅）", () => {
  assert.deepEqual(numericFromText("共益費込で7万円くらい、6帖以上、浴室乾燥機とコンロ付き").updates, {});
});
t("ef13e20b: 1LDK(26.41m2)より広いお部屋を希望 → floor_area_min 26", () => {
  assert.deepEqual(numericFromText("現在提案されている1LDK(26.41m2)より広いお部屋を希望").updates, { floor_area_min: 26 });
});
t("㎡だけの説明文は値にしない", () => {
  assert.deepEqual(numericFromText("専有面積26.41㎡のお部屋です").updates, {});
});
t("2階以上で築浅 → 築浅は効く（以上は階の話）", () => {
  assert.deepEqual(numericFromText("2階以上で築浅がいい").updates, { building_age: 10 });
});
t("㎡以上・築〇年以内は値にする", () => {
  assert.deepEqual(numericFromText("25㎡以上・築15年以内").updates, { floor_area_min: 25, building_age: 15 });
});
t("今の値と同じなら作らない", () => {
  assert.deepEqual(textNumericFill({ other_requests: "築浅" }, { other_requests: "", building_age: 10 }).updates, {});
});
// 2026-12-10 L2 の過去分の一覧（統括役の中継）: 望みの言い方は線ではない
t("理想は2LDK45平米以上 → floor_area_min を作らない（望みの印だけ）", () => {
  const r = numericFromText("理想は2LDK45平米以上");
  assert.deepEqual(r.updates, {});
  assert.deepEqual(r.pending.map((p) => p.kind), ["wish"]);
});
t("なるべく8万以内 → 家賃は作らない／なるべく築浅 → 築10年は残す（竹内さん 12/09 築浅＝10年以内）", () => {
  assert.deepEqual(numericFromText("なるべく8万以内").updates, {});
  assert.deepEqual(numericFromText("なるべく築浅・できれば築15年以内").updates, { building_age: 10 });
  assert.deepEqual(numericFromText("なるべく新しめの築年数を希望").updates, { building_age: 10 });
});
t("望みの文と線の文が並ぶ時は線の文だけ値にする", () => {
  assert.deepEqual(numericFromText("家賃8万以内・理想は30㎡以上").updates, { rent_max: 80000 });
});
t("「希望」は線の言い方のまま（8万以内を希望 → 値にする）", () => {
  assert.deepEqual(numericFromText("家賃は8万以内を希望").updates, { rent_max: 80000 });
});
t("関所の入口（on）でも望みの文は数の列を足さない", () => {
  const conds = { preferences: "理想は2LDK45平米以上" };
  assert.equal(withTextNumericFill(conds, { preferences: "" }, { env: ON }), conds);
});
console.log(`cond-text-numeric: ${n} ok`);
