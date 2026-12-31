// npx tsx scripts/lib/__tests__/map-tree-routes-cover.test.ts
// 2026-12-28 作業員W1（台帳 #2003）: 逆算の道の物差し（scripts/lib/map-tree-routes-cover.ts）の試験（作り物の行だけ・お客様の文は入れない）
//   構造を見る: 会話を1つずつ外して木を作り直す（自分の答えを見ない＝その会話だけで厚い節は道にならない）／
//   当てはまる番＝申込以降でない・駅と1手先がある番（1手先の無い番・申込以降の番は数えない）／道の無い番は別に数える／
//   1手先・2手先（道のまま・駅）を木の道と駅の段だけの道で並べる／k の頭を切る（k=1 は1つ目だけ）／k の上限は 1〜5 に丸める／
//   数だけ（会話 id は行にも quality_daily の行にも出ない）
//   2026-12-28 17時台（統括役の決め・地図の案1・2）: 2つ目の作り物で、k の外の申込の1手（案1）で1手先が入る番と、
//   その次（案2＝1手先の駅の次に一番多い駅）で2手先が入る番を数え、案の前（hop1K・hop2PathNet・hop2AnyNet）と並べる
//   2026-12-29 作業員W1（#2003 手5）: 道の当てはめ（fit・線の組4つ）も同じ外し方で数える。3つ目の作り物で、実際の次の駅が
//   数で外せる（今の節 14番で 0・親の段も 0）／少ない（外す線 20 では外さない）／駅の道に無い に入る番と、申込へ直に行った番の外し過ぎを数える
//   2026-12-29 20時台（統括役「申込へ直に外した…を (d) で別の数として毎晩出してください」）: 申込へ直に外した の別の1行（quality_daily の2本目・字の1行）と、
//   裏の向き（申込への道を数で外した番のうち実際に申込＝外し間違い）を数える。台本は同じ upsert で2行を書く（字の印で止める）
//   同日 20時台の統括役の決め（申込への道は数だけでは外さない）の後: 今の形では 0（夜の見張り）・数え方は決めの前の形（fitNeverOut: []）で確かめる
//   2026-12-31 #2098（KB b1092e9e）: 既定の数え方は時刻をそろえた形（cut "time"）になった。ここの作り物は全部同じ時刻（その番の時に本番が読めた表は空）なので、
//   会話を1つずつ外す古い数え（cut "loo"・参考）を名指しで確かめる。時刻をそろえた数えの中身は scripts/lib/__tests__/map-time-cut.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildMapTree, mapTreeQualityRow, type MapTreeRow } from "../map-tree";
import { MAP_TREE_ROUTE_FIT_GRID, MAP_TREE_ROUTES_APPLY_OUT_METRIC, MAP_TREE_ROUTES_COVER_V, MAP_TREE_ROUTES_METRIC, mapTreeRoutesApplyOutQualityRow, mapTreeRoutesCoverLinesOf, mapTreeRoutesCoverOfRows, mapTreeRoutesCoverQualityRow, type MapTreeRouteFitCoverCell } from "../map-tree-routes-cover";
import { MAP_TREE_ROUTE_FIT_OUT_MIN_N, MAP_TREE_ROUTE_FIT_SHARE } from "../../../app/lib/map-tree-route-fit";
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

const c = mapTreeRoutesCoverOfRows(rows, { nowMs: NOW, cut: "loo" });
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
  assert.deepEqual([k1.hop1K, k1.hop2PathNet, k1.hop2AnyNet], [k1.hop1, k1.hop2Path, k1.hop2Any], "ピックアップに申込の枝が無く、その次は網の2手目と同じ＝案の前と同じ");
  assert.deepEqual([k1.applyAvg, k1.thenAvg], [0, 0.33], "k の外の申込は無い・その次は 見積の道だけ（内覧調整・申込は無し）");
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
    assert.deepEqual([x.hop1K.hit, x.hop2PathNet.hit, x.hop2AnyNet.hit, x.applyAvg, x.thenAvg], [18, 6, 6, 0, 0.67], `k=${x.k}`);
  }
});
t("k の上限: 9 は 5 に・2 は 2 つ・0 は 1 に・数でない時は 5（頭は同じ数）", () => {
  assert.equal(mapTreeRoutesCoverOfRows(rows, { nowMs: NOW, cut: "loo", kMax: 9 }).byK.length, 5);
  const k2 = mapTreeRoutesCoverOfRows(rows, { nowMs: NOW, cut: "loo", kMax: 2 });
  assert.deepEqual(k2.byK, c.byK.slice(0, 2));
  assert.equal(mapTreeRoutesCoverOfRows(rows, { nowMs: NOW, cut: "loo", kMax: 0 }).byK.length, 1);
  assert.equal(mapTreeRoutesCoverOfRows(rows, { nowMs: NOW, cut: "loo", kMax: Number.NaN }).byK.length, 5);
});
t("空の行: 数えない（割合は —）", () => {
  const e = mapTreeRoutesCoverOfRows([], { nowMs: NOW, cut: "loo" });
  assert.deepEqual([e.convs, e.samples, e.withRoutes], [0, 0, 0]);
  assert.ok(e.byK.every((x) => x.hop1.pct === null && x.routesAvg === null));
  assert.ok(mapTreeRoutesCoverLinesOf(e)[1].includes("1手先 —"));
  const et = mapTreeRoutesCoverOfRows([], { nowMs: NOW });
  assert.deepEqual([et.cut, et.convs, et.samples, et.withRoutes, et.trees], ["time", 0, 0, 0, 0], "時刻をそろえた数え（既定）も空なら木を作らない");
  // 同じ時刻の行だけ＝どの番の時にも本番の表は空＝道が作れない（1つ抜きは 18番に道がある）
  const ct = mapTreeRoutesCoverOfRows(rows, { nowMs: NOW });
  assert.deepEqual([ct.cut, ct.samples, ct.withRoutes, ct.noRoutes, ct.trees], ["time", 26, 0, 26, 1]);
});
t("行: 1行目に数・k=3 に「今の既定」・木の当てはまりの行・会話 id は出ない", () => {
  const ls = mapTreeRoutesCoverLinesOf(c, { naive: 29.9, treeDirect: 26.1, treeChain: 24.4, n: 598 });
  assert.equal(ls.length, 8 + MAP_TREE_ROUTE_FIT_GRID.length, "木の当てはまりの後に道の当てはめの線の組ごとの行・最後に申込へ直に外した の別の1行");
  assert.ok(ls[0].includes("会話 22・番 26（道あり 18・道なし 8）・2手先の分かる番 6"), ls[0]);
  assert.ok(ls[0].includes("読めた段 駅 0／場面 0／通 18（上の段へ戻した 0・木の1つ目がある 18）"), ls[0]);
  assert.ok(ls[1].startsWith("- k=1: 1手先 100%（案1 の前 100%・駅の段だけ 33.3%）・2手先 道のまま 100%（案2 の前 100%・駅の段だけ 0%）"), ls[1]);
  assert.ok(ls[1].endsWith("・道の数 1（申込まで道 0.67・k の外の申込 0・次は 0.33）"), ls[1]);
  assert.ok(ls[3].startsWith("- k=3（今の既定）: "), ls[3]);
  assert.ok(ls[6].includes("2手先 素朴 29.9%・木で直接 26.1%・木で1手先から 24.4%（598番）"), ls[6]);
  assert.equal(mapTreeRoutesCoverLinesOf(c).length, 7 + MAP_TREE_ROUTE_FIT_GRID.length, "木の当てはまりが無い時は6行＋道の当てはめ＋申込へ直に外した");
  assert.equal(ls[ls.length - 1], "- 申込へ直に外した（#2003 の見張り・申込への道は数だけでは外さない＝0 が続くはず・今の既定 線 5%・外す 10番以上）: 申込へ直に 6番のうち 数で外した 0番（0%）・申込への道を数で外した 0番のうち 実際に申込へ直に 0番（—）"
    + "｜ほかの線 5%・20番 0%（外した 0番のうち 0番）／10%・10番 0%（外した 0番のうち 0番）／10%・20番 0%（外した 0番のうち 0番）");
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
// 2つ目の作り物（案1・案2 が効く形）:
//   X: ピックアップ（費用・質問）→ 見積 → 内覧調整（6会話）。見積の駅は 内覧調整 6（その次）と 申込 5（網の太い道）＝網の2手目（申込）と その次（内覧調整）が違う
//   PA: ピックアップ（場面なし）→ 申込（3会話）＝ピックアップの申込の枝（k=1・2 の外）。PV: ピックアップ（場面なし）→ 内覧調整（6会話）
//   EV: 見積 → 内覧調整（6会話）・EA: 見積 → 申込（5会話）
const rows2: MapTreeRow[] = [
  ...rep(6, (i) => R({ conv: `cv-x${i}`, later: ["estimate", "viewing_arrange"] })),
  ...rep(3, (i) => R({ conv: `cv-y${i}`, scene: "other", later: ["applying"], stage: "applied" })),
  ...rep(6, (i) => R({ conv: `cv-z${i}`, scene: "other", later: ["viewing_arrange"] })),
  ...rep(6, (i) => R({ conv: `cv-q${i}`, station: "estimate", later: ["viewing_arrange"] })),
  ...rep(5, (i) => R({ conv: `cv-r${i}`, station: "estimate", later: ["applying"], stage: "applied" })),
];
const c2 = mapTreeRoutesCoverOfRows(rows2, { nowMs: NOW, cut: "loo" });
t("案1: k の外の申込の1手で 1手先が入る（k=1 は 申込へ行った PA 3・EA 5 が入る・案の前は入らない）", () => {
  assert.deepEqual([c2.convs, c2.samples, c2.withRoutes, c2.noRoutes, c2.with2], [26, 26, 26, 0, 6]);
  const [k1, k2, k3] = c2.byK;
  assert.deepEqual([k1.hop1.hit, k1.hop1K.hit, k1.base1.hit], [20, 12, 8], "k=1: X 6・PV 6 は木の1つ目・EA 5・PA 3 は k の外の申込で入る");
  assert.deepEqual([k2.hop1.hit, k2.hop1K.hit, k2.base1.hit], [26, 23, 26], "k=2: PA 3 は k の外の申込だけで入る");
  assert.deepEqual([k3.hop1.hit, k3.hop1K.hit], [26, 26], "k=3 は申込が k の内（足さない）");
  assert.equal(k1.applyAvg, 0.77, "k=1 で k の外の申込を足した番 20/26（X・EA・PA・PV）");
  assert.equal(k3.applyAvg, 0, "k=3 は足さない");
  assert.equal(k1.routesAvg, 1.77);
});
t("案2: その次（見積の駅の次に一番多い 内覧調整）で 2手先が入る・網の2手目（申込）だけでは入らない", () => {
  for (const x of c2.byK) {
    assert.deepEqual([x.hop2Path.hit, x.hop2PathNet.hit, x.hop2Any.hit, x.hop2AnyNet.hit, x.hop2Path.n], [6, 0, 6, 0, 6], `k=${x.k}`);
  }
  assert.deepEqual([c2.byK[0].base2Path.hit, c2.byK[1].base2Path.hit], [0, 6], "駅の段だけは k=2 で見積の道が入ってから");
  assert.equal(c2.byK[0].thenAvg, 0.23, "その次がある道は X の見積の道だけ（内覧調整・申込の道は無し）");
  const ls = mapTreeRoutesCoverLinesOf(c2);
  assert.ok(ls[1].startsWith("- k=1: 1手先 76.9%（案1 の前 46.2%・駅の段だけ 30.8%）・2手先 道のまま 100%（案2 の前 0%・駅の段だけ 0%）"), ls[1]);
  assert.ok(!ls.join("\n").includes("cv-"));
});

// 2026-12-29 #2003 手5: 道の当てはめの物差し
const fitBrief = (f: MapTreeRouteFitCoverCell) => [f.n, f.noFit, f.inFit.hit, f.inFew.hit, f.inOut.hit, f.none.hit, f.inDetail.hit, f.applyFit.n, f.applyFit.hit, f.applyOut.hit, f.hop2Path.n, f.hop2Path.hit, f.hop2Any.hit, f.fitAvg, f.fewAvg, f.outAvg, f.detailAvg, f.applyOutAt.n, f.applyOutAt.hit];
t("道の当てはめ: 線の組は4つ（頭＝今の既定）・1つ目の作り物は どの組も 当てはまりそうに全部入る（道の無い 8番は作れない）・申込へ直に 6/6・2手先 6/6", () => {
  assert.deepEqual(MAP_TREE_ROUTE_FIT_GRID.map((g) => [g.share, g.outMinN]), [[MAP_TREE_ROUTE_FIT_SHARE, MAP_TREE_ROUTE_FIT_OUT_MIN_N], [0.05, 20], [0.1, 10], [0.1, 20]]);
  assert.deepEqual(c.fit.map((f) => [f.share, f.outMinN]), MAP_TREE_ROUTE_FIT_GRID.map((g) => [g.share, g.outMinN]));
  for (const f of c.fit) assert.deepEqual(fitBrief(f), [18, 8, 18, 0, 0, 0, 18, 6, 6, 0, 6, 6, 6, 1, 0.67, 0, 1, 0, 0], `${f.share}/${f.outMinN}`);
  assert.deepEqual([c.fit[0].inFit.pct, c.fit[0].applyOut.pct, c.fit[0].applyOutAt.pct], [100, 0, null], "数で外した道が無い＝外し間違いの割合は —");
});
t("道の当てはめ: 2つ目の作り物は 申込へ直に 8/8・その次（見積の駅の次の 内覧調整）で2手先 6/6・番あたり 当てはまりそう 1.77本・少ない 0.81本", () => {
  for (const f of c2.fit) assert.deepEqual(fitBrief(f), [26, 0, 26, 0, 0, 0, 26, 8, 8, 0, 6, 6, 6, 1.77, 0.81, 0, 1.77, 0, 0], `${f.share}/${f.outMinN}`);
});
// 3つ目の作り物（外せる・少ない・駅の道に無い・申込へ直に の外し過ぎが分かれる形）:
//   A: ピックアップ（費用・質問）→ 見積（12会話）・H: 同じ節 → ヒアリング（1会話＝外すと今の節にも親の段にも無い）・N: 同じ節 → 提案（1会話＝外すと駅の道に無い）
//   X: 同じ節 → 申込（1会話＝外すと今の節にも親の段にも無い・駅の段には Y の申込がある）・O: ピックアップ（場面なし・質問）→ ヒアリング（6会話）・Y: ピックアップ（場面なし・お礼）→ 申込（3会話）
const rows3: MapTreeRow[] = [
  ...rep(12, (i) => R({ conv: `cv-a${i}`, later: ["estimate"] })),
  R({ conv: "cv-h0", later: ["hearing"] }),
  R({ conv: "cv-n0", later: ["proposing"] }),
  R({ conv: "cv-x0", later: ["applying"], stage: "applied" }),
  ...rep(6, (i) => R({ conv: `cv-o${i}`, scene: "other", later: ["hearing"] })),
  ...rep(3, (i) => R({ conv: `cv-y${i}`, scene: "other", ck: "thanks", later: ["applying"], stage: "applied" })),
];
const c3 = mapTreeRoutesCoverOfRows(rows3, { nowMs: NOW, cut: "loo" });
// 決めの前の形（申込も数で外す・fitNeverOut: []）＝数え方そのものの試験（本番の夜は渡さない）
const c3raw = mapTreeRoutesCoverOfRows(rows3, { nowMs: NOW, cut: "loo", fitNeverOut: [] });
const APPLY_OUT_HEAD = "- 申込へ直に外した（#2003 の見張り・申込への道は数だけでは外さない＝0 が続くはず・今の既定 線 5%・外す 10番以上）: ";
t("道の当てはめ: 外す線 10 は H を数で外す（今の節 14番で 0・親の段も 0）＝外し過ぎ 1/24・X の申込は同じ数の形でも少ない（統括役 12/29 の決め）・外す線 20 は外さず少ない・N は駅の道に無い", () => {
  assert.equal(c3.samples, 24);
  const [d, d20, s10, s20] = c3.fit;
  assert.deepEqual(fitBrief(d), [24, 0, 21, 1, 1, 1, 21, 4, 3, 0, 0, 0, 0, 2.88, 1.04, 0.04, 2.38, 0, 0], "今の既定（5%・10番）: X の申込は少ない・外すのは H のヒアリングだけ");
  assert.deepEqual(fitBrief(d20), [24, 0, 21, 2, 0, 1, 21, 4, 3, 0, 0, 0, 0, 2.88, 1.08, 0, 2.38, 0, 0], "外す線 20: 14番の節では外さない（少ない）");
  assert.deepEqual(fitBrief(s10), [24, 0, 21, 1, 1, 1, 21, 4, 3, 0, 0, 0, 0, 1.13, 2.79, 0.04, 1.13, 0, 0], "割合の線 10%: 1/14 の道は少ない（当てはまりそうの本数が減る）・申込は外さない");
  assert.deepEqual(fitBrief(s20), [24, 0, 21, 2, 0, 1, 21, 4, 3, 0, 0, 0, 0, 1.13, 2.83, 0, 1.13, 0, 0]);
  assert.deepEqual([d.inFit.pct, d.inOut.pct, d.none.pct, d.applyFit.pct, d.applyOut.pct, d.hop2Path.pct], [87.5, 4.2, 4.2, 75, 0, null], "2手先の分かる番が無ければ —");
  assert.ok(c3.fit.every((f) => f.applyOut.hit === 0 && f.applyOutAt.n === 0), "どの線でも申込へ直に外した 0・申込への道を数で外した番 0（夜の見張りは 0）");
  const ls = mapTreeRoutesCoverLinesOf(c3);
  const fl = ls.filter((l) => l.startsWith("- 道の当てはめ"));
  assert.equal(fl.length, 4);
  assert.equal(fl[0], "- 道の当てはめ（#2003 手5・数だけ）線 5%・外す 10番以上（今の既定）: 番 24（作れない 0）・実際の次の駅が 当てはまりそう 87.5%（2.88本）・少ない 4.2%（1.04本）"
    + "・数で外せる 4.2%（0.04本・線は 2% 以下）・駅の道に無い 4.2%・詳しく書く道 87.5%（2.38本）・申込へ直に 4番のうち当てはまりそう 75%・外した 0%・2手先 道のまま —・どれかのその次 —");
  assert.ok(fl[1].startsWith("- 道の当てはめ（#2003 手5・数だけ）線 5%・外す 20番以上: "), fl[1]);
  const al = ls.filter((l) => l.startsWith("- 申込へ直に外した"));
  assert.deepEqual(al, [APPLY_OUT_HEAD + "申込へ直に 4番のうち 数で外した 0番（0%）・申込への道を数で外した 0番のうち 実際に申込へ直に 0番（—）"
    + "｜ほかの線 5%・20番 0%（外した 0番のうち 0番）／10%・10番 0%（外した 0番のうち 0番）／10%・20番 0%（外した 0番のうち 0番）"], "別の1行・道の当てはめの行の後（最後）");
  assert.equal(ls[ls.length - 1], al[0]);
  assert.ok(!ls.join("\n").includes("cv-"));
  const q = mapTreeRoutesCoverQualityRow(c3, "2026-12-29", "2026-12-29T13:00:00.000Z");
  assert.equal((q.detail.fit as unknown[]).length, 4, "1日1行の detail に道の当てはめ");
  assert.ok(!JSON.stringify(q).includes("cv-"));
});
t("決めの前の形（申込も数で外す・fitNeverOut: []）で数え方を確かめる: X の申込を数で外す＝申込へ直に外した 1/4（25%）・裏の向き 1/1（100%）・外す線 20 は外さない", () => {
  const [d, d20, s10, s20] = c3raw.fit;
  assert.deepEqual(fitBrief(d), [24, 0, 21, 0, 2, 1, 21, 4, 3, 1, 0, 0, 0, 2.88, 1, 0.08, 2.38, 1, 1], "今の既定の線: 申込への道を数で外したのは X の番だけ（ほかの番は X の申込 1/14＝7.1% で当てはまりそう）");
  assert.deepEqual(fitBrief(d20), fitBrief(c3.fit[1]), "外す線 20 は決めの前でも外さない（同じ数）");
  assert.deepEqual(fitBrief(s10), [24, 0, 21, 0, 2, 1, 21, 4, 3, 1, 0, 0, 0, 1.13, 2.75, 0.08, 1.13, 1, 1], "割合の線 10%: 申込を外すのは X の番だけ");
  assert.deepEqual(fitBrief(s20), fitBrief(c3.fit[3]));
  assert.deepEqual([d.inOut.pct, d.applyOut.pct, d.applyOutAt, d20.applyOutAt], [8.3, 25, { n: 1, hit: 1, pct: 100 }, { n: 0, hit: 0, pct: null }], "裏の向き: 申込へ直に行った番の 25% でも、数で外した番のうちでは 100%（外した番が少ない）");
  const al = mapTreeRoutesCoverLinesOf(c3raw).filter((l) => l.startsWith("- 申込へ直に外した"));
  assert.deepEqual(al, [APPLY_OUT_HEAD + "申込へ直に 4番のうち 数で外した 1番（25%）・申込への道を数で外した 1番のうち 実際に申込へ直に 1番（100%）"
    + "｜ほかの線 5%・20番 0%（外した 0番のうち 0番）／10%・10番 25%（外した 1番のうち 1番）／10%・20番 0%（外した 0番のうち 0番）"]);
  assert.deepEqual([c3raw.convs, c3raw.samples, c3raw.withRoutes, c3raw.byK], [c3.convs, c3.samples, c3.withRoutes, c3.byK], "逆算の道（k ごと）は道の当てはめの決めに依らない");
});
t("申込へ直に外した の別の1行（quality_daily の2本目）: 名 route:map_tree_routes_apply_out・value＝今の既定の外した割合・n＝申込へ直に行った番・detail に線の組ごと・会話 id は出ない", () => {
  assert.equal(MAP_TREE_ROUTES_APPLY_OUT_METRIC, "route:map_tree_routes_apply_out");
  assert.notEqual(MAP_TREE_ROUTES_APPLY_OUT_METRIC, MAP_TREE_ROUTES_METRIC, "1本目と別の行（同じ日・同じ scope で upsert しても上書きしない）");
  const qr = mapTreeRoutesApplyOutQualityRow(c3raw, "2026-12-29", "2026-12-29T13:00:00.000Z");
  assert.deepEqual([qr.value, qr.n], [25, 4], "決めの前の形なら 25%（数え方そのもの）");
  const q = mapTreeRoutesApplyOutQualityRow(c3, "2026-12-29", "2026-12-29T13:00:00.000Z", { src: { rows: "file" } });
  assert.deepEqual([q.day, q.metric, q.scope, q.value, q.n, q.source], ["2026-12-29", "route:map_tree_routes_apply_out", "all", 0, 4, "map-tree-routes-cover"], "今の決め（申込への道は数で外さない）では 0");
  assert.deepEqual(q.detail.src, { rows: "file" });
  assert.deepEqual([q.detail.built_at, q.detail.v, q.detail.samples, q.detail.fitDefault], ["2026-12-29T13:00:00.000Z", MAP_TREE_ROUTES_COVER_V, 24, { share: MAP_TREE_ROUTE_FIT_SHARE, outMinN: MAP_TREE_ROUTE_FIT_OUT_MIN_N }]);
  const cells = q.detail.cells as Array<{ share: number; outMinN: number; n: number; applyOut: unknown; applyFit: unknown; applyOutAt: unknown }>;
  assert.deepEqual(cells.map((x) => [x.share, x.outMinN, x.n]), MAP_TREE_ROUTE_FIT_GRID.map((g) => [g.share, g.outMinN, 24]), "頭＝今の既定");
  assert.deepEqual(cells.map((x) => [x.applyOut, x.applyFit, x.applyOutAt]), c3.fit.map((f) => [f.applyOut, f.applyFit, f.applyOutAt]));
  assert.ok(!JSON.stringify(q).includes("cv-"));
  const q1 = mapTreeRoutesApplyOutQualityRow(c, "2026-12-28", "2026-12-28T13:00:00.000Z");
  assert.deepEqual([q1.value, q1.n], [0, 6], "1つ目の作り物: 申込へ直に 6番・外した 0");
  const qe = mapTreeRoutesApplyOutQualityRow(mapTreeRoutesCoverOfRows([], { nowMs: NOW, cut: "loo" }), "2026-12-29", "2026-12-29T13:00:00.000Z");
  assert.deepEqual([qe.value, qe.n], [null, 0], "空の行: 申込へ直に行った番が無ければ —・0");
  const qo = mapTreeRoutesApplyOutQualityRow({ ...c3, fit: undefined as unknown as MapTreeRouteFitCoverCell[] }, "2026-12-29", "2026-12-29T13:00:00.000Z");
  assert.deepEqual([qo.value, qo.n, qo.detail.cells], [null, 0, []], "道の当てはめの無い古い形でも落ちない");
});
t("台本（scripts/map-tree-routes-cover.ts）は --write で2本を同じ upsert で書く（JST 22〜8時の門の後・同じ日と作った時刻・同じ src）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "map-tree-routes-cover.ts"), "utf8").replace(/\r\n/g, "\n");
  const gate = src.indexOf("if (!nightWriteOk(nowMs)) { console.log(\"書かない:");
  const up = src.indexOf(".upsert([row, ao], { onConflict: \"day,metric,scope\" })");
  assert.ok(gate > 0 && up > gate, "門の後に2本の upsert");
  // 2026-12-31 #2098: 値は時刻をそろえた数え（c）・会話を1つずつ外す古い数え（cLoo）は detail の参考だけ
  assert.ok(src.includes("const c = mapTreeRoutesCoverOfRows(rows, { nowMs, thinN: MAP_TREE_THIN_N, thinConvs, mapFp, kMax, cut: \"time\" });"));
  assert.ok(src.includes("const cLoo = mapTreeRoutesCoverOfRows(rows, { nowMs, thinN: MAP_TREE_THIN_N, thinConvs, mapFp, kMax, cut: \"loo\" });"));
  assert.ok(src.includes("const row = mapTreeRoutesCoverQualityRow(c, day, builtAt, { src, fit2, loo: mapTreeRoutesCoverLooRefOf(cLoo) });"));
  assert.ok(src.includes("const ao = mapTreeRoutesApplyOutQualityRow(c, day, builtAt, { src, cut: c.cut, looCells: "));
  assert.equal(src.split(".upsert(").length - 1, 1, "書く所は1か所だけ");
});
t("道の当てはめ: 空の行は数えない（割合は —）", () => {
  const e = mapTreeRoutesCoverOfRows([], { nowMs: NOW, cut: "loo" });
  assert.ok(e.fit.every((f) => f.n === 0 && f.inFit.pct === null && f.fitAvg === null && f.applyOutAt.pct === null));
});
console.log(`map-tree-routes-cover: ok（${n}）`);
