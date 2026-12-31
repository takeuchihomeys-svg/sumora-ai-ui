// npx tsx app/lib/__tests__/condition-tiers-store.test.ts
// 2026-12-08 作業員L 2代目（竹内さんの依頼 12/08）: 条件の段の保存の形・GET で返す段の選び方。実例の条件フォーム（第一・第二が書いてある／無い／言い換え）
import assert from "node:assert/strict";
import { buildConditionTiers } from "../condition-tiers";
import { analyzeSumoraForm } from "../condition-format";
import { storedConditionTiersOf, isStoredConditionTiers, sameStoredTiers, tiersForResponse, conditionTiersStoreOn, listStoredTiersOf } from "../condition-tiers-store";

const ON = { PROPERTY_CONDITION_TIERS: "on" };
const AT = "2026-12-08T03:00:00.000Z";
let n = 0;
const t = (name: string, f: () => void) => { f(); n++; void name; };
const formOf = (lines: string[]) => analyzeSumoraForm(lines.join("\n")).values;

// 拡張の condition-tiers-ext.js と同じ読み（tiers[].rank・floor_plans・floor_area_min・room_jo_min・retry.minResults）
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ext = require("../../../chrome-extension/condition-tiers-ext.js") as { apply: (c: Record<string, unknown>, rank: number) => { customer: Record<string, unknown>; label: string | null; minResults: number | null; hasRetry: boolean } };

t("第一・第二が書いてある（1DK／1K で洋室5帖以上）", () => {
  const v = formOf([
    "②【ご希望の家賃（◯万円〜◯万円）】⇒6万円台前半",
    "③【希望の広さ・間取り】⇒1dkあれば嬉しいが1k5など、8畳あれば助かる",
    "⑤【ご希望のエリア・駅名】⇒京橋行きやすいエリア、東淀川なども",
  ]);
  const s = storedConditionTiersOf(buildConditionTiers({ form: v, env: ON }), AT)!;
  assert.equal(s.v, 1); assert.equal(s.at, AT); assert.equal(s.source, "form");
  assert.deepEqual(s.tiers.map((x) => [x.rank, x.floor_plans, x.room_jo_min]), [[1, ["1DK"], null], [2, ["1K"], 5]]);
  assert.equal(s.retry.minResults, 5);
  assert.equal(isStoredConditionTiers(s), true);
  // エリアの駅は入れない（desired_area 側）
  assert.equal("area" in s, false); assert.equal(JSON.stringify(s).includes("京橋"), false);
  // 拡張がそのまま読める
  const a1 = ext.apply({ condition_tiers: s, floor_plan: "1DK" }, 1), a2 = ext.apply({ condition_tiers: s, floor_plan: "1DK" }, 2);
  assert.equal(a1.customer.floor_plan, "1DK"); assert.equal(a1.label, "第1希望"); assert.equal(a1.hasRetry, true);
  assert.equal(a2.customer.floor_plan, "1K"); assert.match(String(a2.customer.other_requests), /洋室5帖以上/);
});

t("第一・第二が無い（1つの段）", () => {
  const v = formOf(["②【ご希望の家賃（◯万円〜◯万円）】⇒7万円まで", "③【希望の広さ・間取り】⇒1LDK"]);
  const s = storedConditionTiersOf(buildConditionTiers({ form: v, env: ON }), AT)!;
  assert.equal(s.tiers.length, 1); assert.deepEqual(s.tiers[0].floor_plans, ["1LDK"]);
  assert.equal(ext.apply({ condition_tiers: s }, 1).hasRetry, false);
});

t("言い換え（最大で1LDK＝1K〜1LDK）", () => {
  const s = storedConditionTiersOf(buildConditionTiers({ form: { floor_plan: "最大で1LDK" } }), AT)!;
  assert.deepEqual(s.tiers[0].floor_plans, ["1K", "1DK", "1LDK"]);
});

t("列から（フォームが無い）", () => {
  const s = storedConditionTiersOf(buildConditionTiers({ columns: { floor_plan: "1DK希望（1Kでも8畳あれば可）", rent_max: 63000 }, env: ON }), AT)!;
  assert.equal(s.source, "columns"); assert.equal(s.tiers.length >= 1, true);
});

t("段が無い・読めない時は保存しない", () => {
  assert.equal(storedConditionTiersOf(null, AT), null);
  assert.equal(storedConditionTiersOf({ tiers: [] } as never, AT), null);
});

t("同じ中身は書かない（時刻だけ違う）", () => {
  const s = storedConditionTiersOf(buildConditionTiers({ form: { floor_plan: "1LDK" } }), AT)!;
  assert.equal(sameStoredTiers({ ...s, at: "2026-12-01T00:00:00.000Z" }, s), true);
  assert.equal(sameStoredTiers({ ...s, tiers: [{ ...s.tiers[0], floor_plans: ["1K"] }] }, s), false);
  assert.equal(sameStoredTiers(null, s), false);
});

t("壊れた保存は使わない", () => {
  assert.equal(isStoredConditionTiers({ v: 1, tiers: [] }), false);
  assert.equal(isStoredConditionTiers({ v: 2, tiers: [{ rank: 1, floor_plans: [] }] }), false);
  // 2026-12-28 #2024 ③: 段3（第三希望）は保存してよい形・段4は無い
  assert.equal(isStoredConditionTiers({ v: 1, tiers: [{ rank: 1, floor_plans: [] }, { rank: 3, floor_plans: ["2K"] }] }), true);
  assert.equal(isStoredConditionTiers({ v: 1, tiers: [{ rank: 4, floor_plans: [] }] }), false);
  assert.equal(JSON.stringify((listStoredTiersOf({ v: 1, at: "x", source: "form", tiers: [{ rank: 1, floor_plans: [], floor_area_min: null, room_jo_min: null, rent_max: null, changed: [], line: "" }, { rank: 3, floor_plans: ["2K"], floor_area_min: null, room_jo_min: null, rent_max: null, changed: ["floor_plan"], line: "" }], retry: { minResults: 5 }, renovated_first: false, unsure: [] }, true) as { tiers: Array<{ rank: number }> }).tiers.map((x) => x.rank)), "[1]");
  assert.equal(isStoredConditionTiers("x"), false);
});

t("GET で返す段の選び方", () => {
  const stored = storedConditionTiersOf(buildConditionTiers({ form: { floor_plan: "1LDK" } }), AT)!;
  const live = { v: 1, tiers: [{ rank: 1, floor_plans: ["1K"] }], retry: { minResults: 5 }, area: { stations: ["京橋"] } };
  // off: 今まで通り（その場の段）
  assert.equal(tiersForResponse(live, stored, false), live);
  assert.equal(tiersForResponse(null, stored, false), null);
  // on・両方: その場の段（エリア）に保存した tiers・retry を重ねる
  const both = tiersForResponse(live, stored, true)!;
  assert.deepEqual(both.tiers, stored.tiers); assert.deepEqual(both.area, live.area); assert.equal(both.stored_at, AT);
  // on・その場で作れなかった（時間切れ）: 保存した段だけ
  const only = tiersForResponse(null, stored, true)!;
  assert.equal(only.stored, true); assert.deepEqual(only.tiers, stored.tiers);
  // on・保存が無い・壊れている: その場の段
  assert.equal(tiersForResponse(live, null, true), live);
  assert.equal(tiersForResponse(live, { v: 1, tiers: [] }, true), live);
});

t("スイッチは既定 off", () => {
  assert.equal(conditionTiersStoreOn({}), false);
  assert.equal(conditionTiersStoreOn({ CONDITION_TIERS_STORE: "on" }), true);
});

console.log(`condition-tiers-store ok ${n}`);
