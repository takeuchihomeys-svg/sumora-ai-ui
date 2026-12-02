// 2026-12-02 作業員L 2代目（地図の型の表）
// 実行: npx tsx scripts/lib/__tests__/map-type-table.test.ts
import assert from "node:assert/strict";
import { mapTypeCellsOf, mapTypeCountsOf, mapTypeGapsOf, mapTypeMorningLine, missingByStep, mapTypeStageOf, evidenceState, MAP_TYPE_TABLE, MAP_STEPS, LINE_MAPS, type MapEnv, type MapRow } from "../map-type-table";
import { LOOP_TABLE, LOOP_TABLE_EXTRA } from "../loop-table";
import { DOMAIN_CLOSE_METRICS, DOMAIN_CLOSE_METRICS_NEW } from "../domain-close";
import { DOMAIN_OWNER_PROVISIONAL } from "../handoff-drafts";

const env: MapEnv = {
  exists: (p) => p !== "gone.ts",
  scriptSrc: (n) => ({ night1: "x", hand1: "x", w1: 'metric: "m:a"', w2: 'metric: "m:a"', g1: "x", g2: "x" } as Record<string, string>)[n] ?? null,
  nightScripts: new Set(["night1", "w1", "g1"]),
  gapIntakeSrc: 'rd(join(C, "g1.json"))',
  foundationIds: new Set(["n.x"]),
  usedInApp: (sym, except) => sym === "used" && except !== "app/x.ts",
};
// 証拠ごとの確かめ
assert.equal(evidenceState({ k: "file", path: "a.ts" }, env), "ある");
assert.equal(evidenceState({ k: "file", path: "gone.ts" }, env), "無い");
assert.equal(evidenceState({ k: "foundation", id: "n.x" }, env), "ある");
assert.equal(evidenceState({ k: "foundation", id: "n.y" }, env), "無い");
assert.equal(evidenceState({ k: "night", script: "night1" }, env), "ある");
assert.equal(evidenceState({ k: "night", script: "hand1" }, env), "途中", "台本はあるが晩に無い");
assert.equal(evidenceState({ k: "night", script: "nope" }, env), "無い");
assert.equal(evidenceState({ k: "metric", metric: "m:", writer: "w1" }, env), "ある");
assert.equal(evidenceState({ k: "metric", metric: "m:", writer: "w2" }, env), "途中", "物差しを持つが晩に無い");
assert.equal(evidenceState({ k: "metric", metric: "z:", writer: "w1" }, env), "途中", "晩にあるが物差しを書かない");
assert.equal(evidenceState({ k: "gap", script: "g1", file: "g1.json" }, env), "ある");
assert.equal(evidenceState({ k: "gap", script: "g2", file: "g2.json" }, env), "途中", "gap-intake が読まない");
assert.equal(evidenceState({ k: "wired", path: "app/y.ts", symbol: "used" }, env), "ある");
assert.equal(evidenceState({ k: "wired", path: "app/y.ts", symbol: "unused" }, env), "途中", "作ったが本番が使わない");
assert.equal(evidenceState({ k: "wired", path: "gone.ts", symbol: "used" }, env), "無い");
console.log("map-type-table 証拠 ok 15");

// 段の状態＝証拠のうち一番良い物・証拠の無い段は無い
const t: MapRow[] = [{ domain: "X", key: "x", owner: "作業員L", steps: { foundation: [{ k: "foundation", id: "n.y" }, { k: "file", path: "a.ts" }], subdivide: [{ k: "night", script: "hand1" }], meter: [], auto_weak: [{ k: "gap", script: "g1", file: "g1.json" }], conductor: [{ k: "wired", path: "app/y.ts", symbol: "unused" }] } }];
const cells = mapTypeCellsOf(env, t);
assert.deepEqual(cells.map((c) => c.state), ["ある", "途中", "無い", "ある", "途中"]);
assert.equal(cells[2].why, "証拠が表に無い（物が無い）");
assert.ok(cells[1].why.includes("晩に回っていない"));
assert.deepEqual(mapTypeCountsOf(cells), { ある: 2, 途中: 2, 無い: 1 });
assert.deepEqual(missingByStep(cells).meter, ["X"]);
assert.deepEqual(missingByStep(cells).subdivide, ["X(途中)"]);
const g = mapTypeGapsOf(cells, "2026-12-02");
assert.equal(g.length, 3);
assert.equal(g.find((x) => x.what.includes("⑤統括につなぐ"))?.cause, "linkage", "統括につなぐの欠け＝届いていない");
assert.ok(g.every((x) => x.what.length <= 30 && x.source === "found_gap"));
assert.ok(mapTypeMorningLine(cells).includes("ある 2・途中 2・無い 1・5段そろった地図 0/1"));
console.log("map-type-table 段 ok 10");

// 表の形: 地図9つ・どれも5段・分野の名前は輪の表と物差しと持ち主の表にある・LINE の地図4つは表の中
assert.equal(MAP_TYPE_TABLE.length, 10);
const loopAll = { ...LOOP_TABLE, ...LOOP_TABLE_EXTRA };
for (const r of MAP_TYPE_TABLE) {
  assert.deepEqual(Object.keys(r.steps).sort(), [...MAP_STEPS].sort(), `5段 ${r.domain}`);
  assert.ok(loopAll[r.domain], `輪の表に ${r.domain}`);
  assert.ok(DOMAIN_CLOSE_METRICS[r.domain] ?? DOMAIN_CLOSE_METRICS_NEW[r.domain], `物差しの案 ${r.domain}`);
  assert.equal(DOMAIN_OWNER_PROVISIONAL[r.domain], r.owner, `持ち主が持ち主の表と同じ ${r.domain}`);
}
for (const d of LINE_MAPS) assert.ok(MAP_TYPE_TABLE.some((r) => r.domain === d), d);
assert.equal(new Set(MAP_TYPE_TABLE.map((r) => r.key)).size, 10, "key は重ならない");
console.log("map-type-table 表 ok 4");

// 完成度の段
assert.deepEqual(mapTypeStageOf(null), { value: null, total: null });
const st = mapTypeStageOf({ cells: [{ domain: "時間の地図", state: "ある" }, { domain: "時間の地図", state: "途中" }, { domain: "道具の地図", state: "ある" }] });
assert.equal(st.value, 2); assert.equal(st.total, 3);
assert.equal(st.extra, "（LINE の地図: 時間 1/2）", "LINE の地図だけ地図ごとに");
console.log("map-type-table 完成度 ok 3");
// 2026-12-02 統括役の決め: 要らない段（skip）は数えない・道具の地図の⑤・自動返信の持ち主は A
{
  const c2 = mapTypeCellsOf(env, [{ ...t[0], skip: ["meter"] }]);
  assert.equal(c2.length, 4); assert.ok(!c2.some((x) => x.step === "meter"));
  assert.deepEqual(MAP_TYPE_TABLE.find((r) => r.domain === "道具の地図")?.skip, ["conductor"]);
  assert.equal(MAP_TYPE_TABLE.find((r) => r.domain === "自動返信の地図")?.owner, "作業員A");
  assert.ok(!MAP_TYPE_TABLE.find((r) => r.domain === "AIXの連携の地図")?.skip, "AIX の連携の⑤は要る");
  console.log("map-type-table 要らない段 ok 4");
}
