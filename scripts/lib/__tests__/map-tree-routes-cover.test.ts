// npx tsx scripts/lib/__tests__/map-tree-routes-cover.test.ts
// 2026-12-28 作業員W1（台帳 #2003）: 逆算の道の物差し（scripts/lib/map-tree-routes-cover.ts）の試験（作り物の行だけ・お客様の文は入れない）
//   構造を見る: 会話を1つずつ外して木を作り直す（自分の答えを見ない＝その会話だけで厚い節は道にならない）／
//   当てはまる番＝申込以降でない・駅と1手先がある番（1手先の無い番・申込以降の番は数えない）／道の無い番は別に数える／
//   1手先・2手先（道のまま・駅）を木の道と駅の段だけの道で並べる／k の頭を切る（k=1 は1つ目だけ）／k の上限は 1〜5 に丸める／
//   数だけ（会話 id は行にも quality_daily の行にも出ない）
import assert from "node:assert/strict";
import { buildMapTree, mapTreeQualityRow, type MapTreeRow } from "../map-tree";
import { MAP_TREE_ROUTES_COVER_V, MAP_TREE_ROUTES_METRIC, mapTreeRoutesCoverLinesOf, mapTreeRoutesCoverOfRows, mapTreeRoutesCoverQualityRow } from "../map-tree-routes-cover";
import { DIRECTION_AFTER_APPLY } from "../turn-backdata";
import { mapTreeOf } from "../../../app/lib/map-tree-read";
import { mapTreeRoutesAt } from "../../../app/lib/map-tree-routes";

const T0 = Date.parse("2026-12-01T00:00:00.000Z");
const R = (o: Partial<MapTreeRow> & { conv: string }): MapTreeRow => ({
  atMs: T0, station: "pickup", scene: "cost", ck: "question", nck: "thanks", act: "reply:answer", actOwn: true,
  actKind: "reply", aixType: null, later: [], stage: "open", ap30: false, direction: "前進", linked: true, ...o,
});
const rep = (n: number, f: (i: number) => MapTreeRow): MapTreeRow[] => Array.from({ length: n }, (_, i) => f(i));
// 作り物の行（会話 id は「cv-」で始める＝数の行にも1日1行にも入らない事を確かめる）
const rows: MapTreeRow[] = [
  // P: ピックアップ（場面 費用・質問）→ 見積 → 申込（6会話・1番ずつ）
  ...rep(6, (i) => R({ conv: `cv-p${i}`, later: ["estimate", "applying"], stage: "applied" })),
  // V: ピックアップ（場面なし・質問）→ 内覧調整（6会話）。駅の段は P と V が 6 対 6＝1つ外すと多い方が入れ替わる（駅の段だけの道は1つ目を外す）
  ...rep(6, (i) => R({ conv: `cv-v${i}`, scene: "other", later: ["viewing_arrange"] })),
  // E: 見積 → 申込（6会話）
  ...rep(6, (i) => R({ conv: `cv-e${i}`, station: "estimate", later: ["applying"], stage: "applied" })),
  // W: 提案 → 申込。1つの会話の5番＋2会話の1番ずつ＝外すと薄い（自分の答えを見ない＝道なし）
  ...rep(5, () => R({ conv: "cv-w0", station: "proposing", later: ["applying"], stage: "applied" })),
  R({ conv: "cv-w1", station: "proposing", later: ["applying"], stage: "applied" }),
  R({ conv: "cv-w2", station: "proposing", later: ["applying"], stage: "applied" }),
  // S: ヒアリング（1番だけ＝節が薄い・道なし）と、1手先の無い番（数えない）
  R({ conv: "cv-s0", station: "hearing", later: ["proposing"] }),
  R({ conv: "cv-s0", station: "hearing", stage: "lost" }),
  // 申込以降の番（木にも物差しにも入らない）
  R({ conv: "cv-p0", station: "estimate", later: ["proposing"], direction: DIRECTION_AFTER_APPLY }),
];
const NOW = Date.parse("2026-12-28T13:00:00.000Z");
let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log(`ok - ${name}`); };

t("前提: 外さない木なら 提案 の節は厚い（3会話・7番）＝外すと道が無いのは会話を外したから", () => {
  const full = mapTreeOf(mapTreeQualityRow(buildMapTree(rows), "2026-12-28", new Date(NOW).toISOString()).detail, { nowMs: NOW, maxAgeHours: null })!;
  assert.ok(full);
  assert.ok(mapTreeRoutesAt(full, { station: "proposing", scene: "cost", ck: "question" }), "外さない木では道がある");
  assert.equal(mapTreeRoutesAt(full, { station: "hearing", scene: "cost", ck: "question" }), null, "ヒアリングは外さなくても薄い");
});

const c = mapTreeRoutesCoverOfRows(rows, { nowMs: NOW });
t("数: 会話 22・当てはまる番 26（1手先の無い番・申込以降の番は数えない）・道あり 18・道なし 8（提案の 7 とヒアリングの 1）・2手先の分かる番 6", () => {
  assert.equal(c.v, MAP_TREE_ROUTES_COVER_V);
  assert.deepEqual([c.convs, c.samples, c.withRoutes, c.noRoutes, c.with2], [22, 26, 18, 8, 6]);
  assert.deepEqual(c.depth, { 1: 0, 2: 0, 3: 18 });
  assert.equal(c.backoff, 0);
  assert.equal(c.tree1, 18, "道のある番は全部 木の1つ目がある（通の節まで読める）");
});
t("k=1: 木の道は1手先 18/18・駅の段だけは 6/18（外すと駅の段の多い方が入れ替わる）・2手先は木 6/6・駅の段だけ 0/6", () => {
  const k1 = c.byK[0];
  assert.equal(k1.k, 1);
  assert.deepEqual(k1.hop1, { n: 18, hit: 18, pct: 100 });
  assert.deepEqual(k1.base1, { n: 18, hit: 6, pct: 33.3 });
  assert.deepEqual(k1.hop2Path, { n: 6, hit: 6, pct: 100 });
  assert.deepEqual(k1.hop2Any, { n: 6, hit: 6, pct: 100 });
  assert.deepEqual(k1.base2Path, { n: 6, hit: 0, pct: 0 });
  assert.deepEqual(k1.base2Any, { n: 6, hit: 0, pct: 0 });
  assert.equal(k1.routesAvg, 1);
  assert.equal(k1.toApplyAvg, 0.67, "内覧調整の道は網に申込への太い道なし（12/18）");
});
t("k=2〜5: 駅の段だけでも2つ目で入る・道の数は P と V が 2・E が 1（同じ駅は1つ）", () => {
  assert.deepEqual(c.byK.map((x) => x.k), [1, 2, 3, 4, 5]);
  for (const x of c.byK.slice(1)) {
    assert.deepEqual([x.hop1.hit, x.base1.hit, x.hop2Path.hit, x.hop2Any.hit, x.base2Path.hit, x.base2Any.hit], [18, 18, 6, 6, 6, 6], `k=${x.k}`);
    assert.equal(x.routesAvg, 1.67, `k=${x.k}`);
    assert.equal(x.toApplyAvg, 1, `k=${x.k}`);
  }
});
t("k の上限: 9 は 5 に・2 は 2 つ・0 は 1 に・数でない時は 5（頭は同じ数）", () => {
  assert.equal(mapTreeRoutesCoverOfRows(rows, { nowMs: NOW, kMax: 9 }).byK.length, 5);
  const k2 = mapTreeRoutesCoverOfRows(rows, { nowMs: NOW, kMax: 2 });
  assert.deepEqual(k2.byK, c.byK.slice(0, 2));
  assert.equal(mapTreeRoutesCoverOfRows(rows, { nowMs: NOW, kMax: 0 }).byK.length, 1);
  assert.equal(mapTreeRoutesCoverOfRows(rows, { nowMs: NOW, kMax: Number.NaN }).byK.length, 5);
});
t("空の行: 数えない（割合は —）", () => {
  const e = mapTreeRoutesCoverOfRows([], { nowMs: NOW });
  assert.deepEqual([e.convs, e.samples, e.withRoutes], [0, 0, 0]);
  assert.ok(e.byK.every((x) => x.hop1.pct === null && x.routesAvg === null));
  assert.ok(mapTreeRoutesCoverLinesOf(e)[1].includes("1手先 —"));
});
t("行: 1行目に数・k=3 に「今の既定」・木の当てはまりの行・会話 id は出ない", () => {
  const ls = mapTreeRoutesCoverLinesOf(c, { naive: 29.9, treeDirect: 26.1, treeChain: 24.4, n: 598 });
  assert.equal(ls.length, 7);
  assert.ok(ls[0].includes("会話 22・番 26（道あり 18・道なし 8）・2手先の分かる番 6"), ls[0]);
  assert.ok(ls[0].includes("読めた段 駅 0／場面 0／通 18（上の段へ戻した 0・木の1つ目がある 18）"), ls[0]);
  assert.ok(ls[1].startsWith("- k=1: 1手先 100%（駅の段だけ 33.3%）・2手先 道のまま 100%（駅の段だけ 0%）"), ls[1]);
  assert.ok(ls[3].startsWith("- k=3（今の既定）: "), ls[3]);
  assert.ok(ls[6].includes("2手先 素朴 29.9%・木で直接 26.1%・木で1手先から 24.4%（598番）"), ls[6]);
  assert.equal(mapTreeRoutesCoverLinesOf(c).length, 6, "木の当てはまりが無い時は6行");
  assert.ok(!ls.join("\n").includes("cv-"));
});
t("quality_daily の1行: 名 route:map_tree_routes・value＝k=3 の1手先・n＝道のある番・detail に足した物と k ごとの数・会話 id は出ない", () => {
  const q = mapTreeRoutesCoverQualityRow(c, "2026-12-28", "2026-12-28T13:00:00.000Z", { src: { rows: "file" } });
  assert.equal(MAP_TREE_ROUTES_METRIC, "route:map_tree_routes");
  assert.deepEqual([q.day, q.metric, q.scope, q.value, q.n, q.source], ["2026-12-28", "route:map_tree_routes", "all", 100, 18, "map-tree-routes-cover"]);
  assert.equal(q.detail.kDefault, 3);
  assert.deepEqual(q.detail.src, { rows: "file" });
  assert.equal((q.detail.byK as unknown[]).length, 5);
  assert.ok(!JSON.stringify(q).includes("cv-"));
});
console.log(`map-tree-routes-cover: ok（${n}）`);
