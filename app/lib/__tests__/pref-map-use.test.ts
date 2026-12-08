// npx tsx app/lib/__tests__/pref-map-use.test.ts
// 2026-12-09 作業員L2: こだわりの地図を使う側 ⑤⑥⑦（判定の保留・送れる候補の必須の数・設備の強さ・物件についての設備の先入れ・🌟の1行）
import assert from "node:assert/strict";
import { prefMapJudgeAdjust, missesPrefMust, prefMustFitLine, prefMapEquipWants, prefMapAboutEquipment, prefMapRankLine, PREF_MAP_MUST_DROP, PREF_SOFT_SUFFIX } from "../pref-map-use";
import { readPrefMap, type PrefItem, type PrefMap } from "../pref-map";
import { buildCustomerProfile, judgeProperty, parsePropertyFacts, reasonJa, reasonPoints, summarizeFit, DROP_REASON_CODES } from "../property-brain";
import { equipmentFromQuestion } from "../aix-sent-equipment";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const it = (x: Partial<PrefItem> & Pick<PrefItem, "item" | "strength">): PrefItem => ({ emphasis: false, relax_rank: null, quote: "", src: "message", at: "2026-12-09T00:00:00Z", ...x });
const mapOf = (items: PrefItem[]): PrefMap => readPrefMap({ condition_tiers: { pref_map: { v: 1, at: "2026-12-09T00:00:00Z", conv: "yuma0000", items, disagree: [] } } })!;

t("地図が無い時は何も変えない", () => {
  const r = prefMapJudgeAdjust(["BUILDING_AGE_OVER"], [], null);
  assert.deepEqual(r.holds, ["BUILDING_AGE_OVER"]); assert.deepEqual(r.drops, []); assert.deepEqual(r.rename, {});
});
t("第二の外れは保留にしない（札は _PREF_SOFT）", () => {
  const r = prefMapJudgeAdjust(["BUILDING_AGE_OVER", "AD_UNDER_1M"], [], mapOf([it({ item: "building_age", strength: "second", relax_rank: 1 })]));
  assert.deepEqual(r.holds, ["AD_UNDER_1M"]); // お客様の希望でない札はそのまま
  assert.equal(r.rename.BUILDING_AGE_OVER, `BUILDING_AGE_OVER${PREF_SOFT_SUFFIX}`);
});
t("必須の外れは外す候補", () => {
  const r = prefMapJudgeAdjust(["INITIAL_COST_NOT_ZERO"], [], mapOf([it({ item: "initial_cost", strength: "must", quote: "初期費用は絶対抑えたい" })]));
  assert.ok(r.drops.includes(PREF_MAP_MUST_DROP)); assert.ok(DROP_REASON_CODES.has(PREF_MAP_MUST_DROP));
});
t("第一・要確認に下げた項目は今まで通り保留", () => {
  for (const x of [it({ item: "walk", strength: "first" }), it({ item: "walk", strength: "second", needs_check: true })]) {
    const r = prefMapJudgeAdjust(["WALK_OVER"], [], mapOf([x]));
    assert.deepEqual(r.holds, ["WALK_OVER"]); assert.deepEqual(r.drops, []);
  }
});

console.log("── judgeProperty に通す");
const AGE_OLD = "【1】X\n70,000円\n1K\n敷なし 礼なし\n徒歩5分\n築35年\nAD 2ヶ月";
const prof = buildCustomerProfile({ rent_max: 80_000, floor_plan: "1K", building_age: 20 });
t("地図なしは今まで通り保留（築年超過）", () => {
  const j = judgeProperty(parsePropertyFacts(AGE_OLD), prof);
  assert.ok(j.reasonCodes.includes("BUILDING_AGE_OVER")); assert.equal(j.verdict, "hold");
});
t("築年数が第二なら保留にしない・点は同じ", () => {
  const base = judgeProperty(parsePropertyFacts(AGE_OLD), prof);
  const j = judgeProperty(parsePropertyFacts(AGE_OLD), prof, 0, { prefMap: mapOf([it({ item: "building_age", strength: "second", relax_rank: 1 })]) });
  assert.ok(j.reasonCodes.includes("BUILDING_AGE_OVER_PREF_SOFT"), j.reasonCodes.join(","));
  assert.equal(j.verdict, "pass", j.reasonCodes.join(","));
  assert.equal(reasonPoints("BUILDING_AGE_OVER_PREF_SOFT"), reasonPoints("BUILDING_AGE_OVER"));
  assert.ok(reasonJa("BUILDING_AGE_OVER_PREF_SOFT").includes("第二"));
  // 「全部合う」には入れない（少し外れ）
  assert.ok(!summarizeFit(j.reasonCodes).code?.startsWith("FIT_ALL"));
  void base;
});
t("築年数が必須なら外す候補", () => {
  const j = judgeProperty(parsePropertyFacts(AGE_OLD), prof, 0, { prefMap: mapOf([it({ item: "building_age", strength: "must", emphasis: true })]) });
  assert.equal(j.verdict, "drop"); assert.ok(j.reasonCodes.includes(PREF_MAP_MUST_DROP));
});

console.log("── ⑥ 送れる候補の必須の数");
t("必須の外れを数える", () => {
  const m = mapOf([it({ item: "initial_cost", strength: "must" }), it({ item: "building_age", strength: "second" })]);
  assert.deepEqual(missesPrefMust(["INITIAL_COST_NOT_ZERO", "BUILDING_AGE_OVER"], m), ["initial_cost"]);
  assert.deepEqual(missesPrefMust(["BUILDING_AGE_OVER_PREF_SOFT"], m), []);
  const line = prefMustFitLine([{ reason_codes: ["INITIAL_COST_NOT_ZERO"] }, { reason_codes: ["BUILDING_AGE_OVER"] }, { reason_codes: [] }], m);
  assert.ok(line.includes("3件のうち") && line.includes("2件") && line.includes("初期費用の外れ 1件"), line);
});
t("必須が無い地図・候補0件は空", () => {
  assert.equal(prefMustFitLine([{ reason_codes: [] }], mapOf([it({ item: "walk", strength: "second" })])), "");
  assert.equal(prefMustFitLine([], mapOf([it({ item: "walk", strength: "must" })])), "");
});

console.log("── ⑦ 設備");
type W = { mode: "must" | "ng"; strong: boolean; soft: boolean; text: string; label: string };
const ws: W[] = [{ mode: "must", strong: false, soft: false, text: "宅配ボックス", label: "宅配ボックス" }, { mode: "must", strong: true, soft: false, text: "オートロック必須", label: "オートロック" }];
t("地図の設備が必須なら強い・第二ならできれば（語が当たる希望だけ）", () => {
  const a = prefMapEquipWants(ws, mapOf([it({ item: "equipment", strength: "must", quote: "宅配ボックスは絶対" })]), (w) => w.label);
  assert.equal(a[0].strong, true); assert.equal(a[1].strong, true);
  const b = prefMapEquipWants(ws, mapOf([it({ item: "equipment", strength: "second", quote: "オートロックあれば" })]), (w) => w.label);
  assert.equal(b[0].strong, false); assert.equal(b[0].soft, false); // 語が当たらない＝そのまま
  assert.equal(b[1].strong, false); assert.equal(b[1].soft, true);
  assert.deepEqual(prefMapEquipWants(ws, null, (w) => w.label), ws);
});
t("物件についての設備の先入れ: 問いが先・無ければ必須か強く言った設備", () => {
  const m = mapOf([it({ item: "equipment", strength: "first", emphasis: true, quote: "温水洗浄便座付きがいい" })]);
  assert.equal(prefMapAboutEquipment("浴室乾燥機", m, equipmentFromQuestion), "浴室乾燥機");
  assert.equal(prefMapAboutEquipment("", m, equipmentFromQuestion), "温水洗浄便座");
  assert.equal(prefMapAboutEquipment("", mapOf([it({ item: "equipment", strength: "second", quote: "温水洗浄便座" })]), equipmentFromQuestion), "");
});

console.log("── 🌟の1行");
t("地図があれば1行・無ければ空", () => {
  assert.equal(prefMapRankLine(null), "");
  assert.ok(prefMapRankLine(mapOf([it({ item: "rent", strength: "must", value: "8万まで", quote: "8万以内" })])).startsWith("こだわりの地図: 家賃=必須"));
});

console.log(`pref-map-use: ${n} OK`);
