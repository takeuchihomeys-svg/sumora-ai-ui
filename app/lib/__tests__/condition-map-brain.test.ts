// npx tsx app/lib/__tests__/condition-map-brain.test.ts
// 2026-12-27 作業員W1（#1759 柱4・CONDITION_MAP_LINE 既定 off）: 条件の地図の切れている葉の1行（値は全部作り物・名前なし）
import assert from "node:assert/strict";
import { brainConditionMapMaterial, changedSinceSearch, conditionCutsOf, conditionMapLineOn, conditionMapMaterialText, latestAuditPerSite } from "../condition-map-brain";
import { brainPickupTiersMaterial } from "../brain-pickup-tiers";
import type { AuditLike } from "../condition-map-measure";

const A = (snap: Record<string, unknown>, it: Record<string, unknown> | null, o: Partial<AuditLike> = {}): AuditLike =>
  ({ site: "realpro", area_mode: "ward", created_at: "2026-12-24T03:00:00Z", customer_snapshot: snap, intended: it, ...o });

// サイトごとの前回の検索（新しい順の先頭・入れようとした値の無い回は飛ばす）
{
  const rows = [A({}, null, { created_at: "2026-12-25T00:00:00Z" }), A({ rent_max: 80000 }, { rent_max: 80000 }), A({}, {}, { site: "itandi" }), A({}, {}, { created_at: "2026-12-01T00:00:00Z" })];
  const l = latestAuditPerSite(rows);
  assert.deepEqual(l.map((r) => [r.site, r.created_at]), [["realpro", "2026-12-24T03:00:00Z"], ["itandi", "2026-12-24T03:00:00Z"]]);
}

// 切れている葉: 本当の食い違いだけ（広げての上乗せは切れ目にしない）・向き・欄の順
{
  const wide = A({ rent_max: 85000, floor_plan: "1LDK以上" }, { rent_max: 90000, floor_plan: "1LDK", is_wide: true });
  assert.deepEqual(conditionCutsOf([wide]), [], "広げての家賃 +5,000円・「以上」の書き方は切れていない");
  const cut = A({ rent_max: 90000, floor_plan: "1LDK", desired_area: "大阪市" }, { rent_max: 80000, floor_plan: "1K", is_wide: false, station_names: ["大阪"] }, { area_mode: "station" });
  const cuts = conditionCutsOf([cut]);
  assert.deepEqual(cuts.map((c) => `${c.field}:${c.stage}:${c.site}:${c.narrow}`), ["area_station:search:realpro:false", "rent:search:realpro:true", "floor_plan:search:realpro:true"]);
  // その検索の後に条件が変わった欄は渡さない（今の行の値が写しと違う）
  const after = conditionCutsOf([cut], null, { rent_max: 80000, floor_plan: "1LDK", desired_area: "大阪市" });
  assert.deepEqual(after.map((c) => c.field), ["area_station", "floor_plan"], "家賃は検索の後に 8万に変わった＝次の検索は新しい値");
  assert.equal(changedSinceSearch("rent", { rent_max: 90000 }, { rent_max: "９００００" }), false, "全角でも同じ値");
  assert.equal(changedSinceSearch("rent", { rent_max: 90000 }, { floor_plan: "1K" }), false, "今の行に列が無い＝変わっていない扱い");
}

// 材料の1行: 欄・段・サイト・向きだけ（額・言葉は出さない）
{
  const t = conditionMapMaterialText([{ field: "rent", stage: "search", site: "realpro", narrow: true }, { field: "area_station", stage: "search", site: "realpro", narrow: false }], "2026-12-24T03:00:00Z");
  assert.match(t, /^\n【条件の地図（前回の検索 12\/24・事実だけ。/);
  assert.match(t, /条件の地図で切れている所: 家賃が「拡張が検索に使った値」で（realpro）・エリア（駅）が/);
  assert.match(t, /。狭い（欲しい物件が漏れるおそれ）: 家賃$/);
  assert.ok(!/\d{4,}/.test(t.replace(/12\/24/, "")), "額は出さない");
  assert.equal(conditionMapMaterialText([], "2026-12-24T03:00:00Z"), "");
}

// スイッチ・試験の回・読み・印
(async () => {
  const read = async () => [A({ rent_max: 90000 }, { rent_max: 80000, is_wide: false })];
  const marks: Record<string, number> = {};
  assert.equal(conditionMapLineOn({}), false, "既定 off");
  assert.equal(await brainConditionMapMaterial({} as never, "pc1", {}, marks, "c1", { env: {}, read }), "", "off は空");
  assert.equal(await brainConditionMapMaterial({} as never, "pc1", {}, marks, "c1", { env: { CONDITION_MAP_LINE: "on", LLM_TEST_MODE: "deepseek-all" }, read }), "", "試験の回は読まない（YUMA の本当の検索が混ざる）");
  assert.equal(await brainConditionMapMaterial({} as never, "pc1", {}, marks, "c1", { env: { CONDITION_MAP_LINE: "on", LLM_TEST_FINAL_CLAUDE: "1" }, read }), "");
  assert.deepEqual(marks, {}, "渡さない番は印なし");
  const on = await brainConditionMapMaterial({} as never, "pc1", {}, marks, "c1", { env: { CONDITION_MAP_LINE: "on" }, read });
  assert.match(on, /家賃が「拡張が検索に使った値」で（realpro）/);
  assert.equal(marks.condition_map, 1, "印＝渡した葉の数");
  const bad = await brainConditionMapMaterial({} as never, "pc1", {}, undefined, "c1", { env: { CONDITION_MAP_LINE: "on" }, read: async () => { throw new Error("db"); } });
  assert.equal(bad, "", "読めない時は無しで続ける");
  const sink: Array<[string, number]> = [];
  await brainConditionMapMaterial({} as never, "pc1", {}, (k, n) => sink.push([k, n]), "c1", { env: { CONDITION_MAP_LINE: "on" }, read });
  assert.deepEqual(sink, [["condition_map", 1]], "関数の印の口も使える");

  // 包み（brain-pickup-tiers）から: 段の1行の後に足す・段の読みが失敗でも足す・off は今までと同じ
  const tiersOff = { load: async () => null, lineOf: () => "" };
  const prev = process.env.CONDITION_MAP_LINE;
  delete process.env.CONDITION_MAP_LINE;
  assert.equal(await brainPickupTiersMaterial({} as never, "pc1", {}, {}, "c1", { ...tiersOff, conditionMap: { read } }), "", "off は今までと同じ（空）");
  const m2: Record<string, number> = {};
  const both = await brainPickupTiersMaterial({} as never, "pc1", {}, m2, "c1", { load: async () => { throw new Error("db"); }, lineOf: () => "", conditionMap: { env: { CONDITION_MAP_LINE: "on" }, read } });
  assert.match(both, /^\n【条件の地図/, "段の読みが失敗しても条件の地図は足す");
  assert.equal(m2.condition_map, 1);
  if (prev === undefined) delete process.env.CONDITION_MAP_LINE; else process.env.CONDITION_MAP_LINE = prev;
  console.log("condition-map-brain: ok");
})().catch((e) => { console.error(e); process.exit(1); });
