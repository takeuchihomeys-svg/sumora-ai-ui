// npx tsx app/lib/__tests__/condition-map-brain.test.ts
// 2026-12-27 作業員W1（#1759 柱4・CONDITION_MAP_LINE 既定 off）: 条件の地図の切れている葉の1行（値は全部作り物・名前なし）
import assert from "node:assert/strict";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brainConditionMapMaterial, changedSinceSearch, conditionCutsOf, conditionMapLineOn, conditionMapMaterialText, examSideAudits, latestAuditPerSite, readExamSideFile } from "../condition-map-brain";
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

  // 2026-12-28 作業員W1（#1759 ②・統括役 12/28 9時台の条件 1・4）: 試験の回は横のファイルの場所（EXAM_SEARCH_AUDITS_FILE）と問題の id（EXAM_PROBLEM_ID）の両方がある時だけ、
  //   その問題の写しを読む（値は全部作り物）。env が無い時はファイルも DB も読まない・本番は今まで通り DB だけ・同じ会話の2問はそれぞれ自分の行
  {
    const calls = { db: 0, side: 0, path: "" };
    const dbRead = async () => { calls.db++; return [A({ rent_max: 90000 }, { rent_max: 80000, is_wide: false })]; };
    const file = { problems: {
      qA: [{ agoMin: 1440, site: "realpro", area_mode: "ward", intended: { rent_max: 80000, is_wide: false }, customer_snapshot: { rent_max: 90000 } }],
      qB: [{ agoMin: 30, site: "itandi", area_mode: "station", intended: { station_names: [] }, customer_snapshot: { desired_area: "作り物駅" } }],
    } };
    const readSide = (p: string) => { calls.side++; calls.path = p; return file; };
    const NOW = Date.parse("2027-01-03T03:00:00Z");
    const ex = (extra: Record<string, string>) => ({ env: { CONDITION_MAP_LINE: "on", LLM_TEST_MODE: "deepseek-all", ...extra }, read: dbRead, readSide, nowMs: NOW });
    for (const e of [{}, { EXAM_SEARCH_AUDITS_FILE: "side.json" }, { EXAM_PROBLEM_ID: "qA" }, { EXAM_SEARCH_AUDITS_FILE: " ", EXAM_PROBLEM_ID: "qA" }] as Record<string, string>[]) {
      assert.equal(await brainConditionMapMaterial({} as never, "pcY", {}, undefined, "cY", ex(e)), "", JSON.stringify(e));
    }
    assert.deepEqual([calls.db, calls.side], [0, 0], "試験の回で env が無い（片方だけも）時はファイルを読まない（DB も読まない）");
    const prodOn = await brainConditionMapMaterial({} as never, "pc1", {}, undefined, "c1", { env: { CONDITION_MAP_LINE: "on", EXAM_SEARCH_AUDITS_FILE: "side.json", EXAM_PROBLEM_ID: "qA" }, read: dbRead, readSide, nowMs: NOW });
    assert.match(prodOn, /家賃が/);
    assert.deepEqual([calls.db, calls.side], [1, 0], "試験でない回（本番）は env があっても今まで通り DB だけ");
    assert.equal(await brainConditionMapMaterial({} as never, "pcY", {}, undefined, "cY", { ...ex({}), env: { LLM_TEST_MODE: "deepseek-all", EXAM_SEARCH_AUDITS_FILE: "side.json", EXAM_PROBLEM_ID: "qA" } }), "");
    assert.deepEqual([calls.db, calls.side], [1, 0], "スイッチ off は env があっても何も読まない");
    const mA: Record<string, number> = {}, mB: Record<string, number> = {};
    const tA = await brainConditionMapMaterial({} as never, "pcY", {}, mA, "cY", ex({ EXAM_SEARCH_AUDITS_FILE: "side.json", EXAM_PROBLEM_ID: "qA" }));
    const tB = await brainConditionMapMaterial({} as never, "pcY", {}, mB, "cY", ex({ EXAM_SEARCH_AUDITS_FILE: "side.json", EXAM_PROBLEM_ID: "qB" }));
    assert.deepEqual([calls.db, calls.side, calls.path], [1, 2, "side.json"], "試験の回で両方ある時は横のファイルだけ（DB は読まない）");
    assert.ok(/家賃が/.test(tA) && !/エリア（駅）/.test(tA), "qA は自分の行（家賃）");
    assert.ok(/エリア（駅）/.test(tB) && !/家賃が/.test(tB), "qB は自分の行（駅）＝同じ会話の2問でも取り違えない");
    assert.deepEqual([mA.condition_map, mB.condition_map], [1, 1], "印は今まで通り");
    assert.match(tA, /前回の検索 1\/2・/, "日付は場面の今の1440分前（場面の日付）");
    assert.equal(await brainConditionMapMaterial({} as never, "pcY", {}, undefined, "cY", ex({ EXAM_SEARCH_AUDITS_FILE: "side.json", EXAM_PROBLEM_ID: "qZ" })), "", "写しの無い問題は無し");
    const old = { problems: { qA: [{ ...file.problems.qA[0], agoMin: 15 * 1440 }] } };
    assert.equal(await brainConditionMapMaterial({} as never, "pcY", {}, undefined, "cY", { ...ex({ EXAM_SEARCH_AUDITS_FILE: "side.json", EXAM_PROBLEM_ID: "qA" }), readSide: () => old }), "", "14日より前の写しは使わない");
    // 本物のファイルの読み（node:fs は process.getBuiltinModule で・読めない時は null で落ちない）
    const tmpf = join(tmpdir(), `w1-cmb-side-${process.pid}.json`);
    writeFileSync(tmpf, JSON.stringify(file));
    try { assert.equal(readExamSideFile(tmpf)?.problems?.qB?.[0]?.site, "itandi"); } finally { unlinkSync(tmpf); }
    assert.equal(readExamSideFile(join(tmpdir(), "w1-no-such-dir", "none.json")), null);
    assert.deepEqual(examSideAudits(null, "qA", NOW), []);
    const src = readFileSync("app/lib/condition-map-brain.ts", "utf8");
    assert.ok(!/^\s*import[^\n]*["']node:/m.test(src) && !/require\(["']node:/.test(src), "node: の静的な import が無い（画面の束に入らない・12/18 の型）");
  }
  console.log("condition-map-brain: ok");
})().catch((e) => { console.error(e); process.exit(1); });
