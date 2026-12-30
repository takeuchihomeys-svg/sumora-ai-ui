// npx tsx app/lib/__tests__/brain-route-fit.test.ts
// 2026-12-30 作業員W1（台帳 #2003 L2・書面 v3・KB 5c06b451・3b3bacfb の手5）: ブレインが道ごとに判断する候補（app/lib/brain-route-fit.ts）の試験（作り物の行だけ・お客様の文は入れない）
//   構造を見る: 候補＝木の頭（逆算の道の並び・上限−1 本）＋似た番の頭1（木の頭に無い道の時だけ・最後）・最大 上限 本／
//   木の頭は L1 が数で外せるとした道でも残す／数で外すのは候補の外の L1 の out だけ（申込への道は外さない）・似た番の頭1 は外す判断に使わない／
//   候補と 外す・数だけ は重ならず、L1 の道は全部どれか1つに入る／木の道が無い番は null（off と同じ）／
//   札の時刻（行の時刻＋d 日が数える番より前の物だけ・d の無い札は分かっていない）／01:26 の数え（B＝木の頭4＋頭1）と同じ候補／
//   悪い形（木の頭の out を外す・似た番を先に置く・候補を外す側にも入れる）を点検が止める／会話 id は出ない・入力は変えない
// 2026-12-30 夜 2段目（統括役 19時台の OK）: スイッチ（既定 off）と名簿・判断する道の段（名前・候補の順・似た番の印）・根拠と数の読み・材料の印（落とした形）・
//   入る側の1行（L1 の詳しく書く道4本＋段・入らない時は L1 の縮め方→段を落とす→null）。地図の文の包みの試験は route-map-extras.test.ts
import assert from "node:assert/strict";
import { buildMapTree, mapTreeQualityRow, type MapTreeRow } from "../../../scripts/lib/map-tree";
import { MAP_TREE_APPLY } from "../map-tree-key";
import { mapTreeOf, type MapTreeRead, type MapTreeWhere } from "../map-tree-read";
import { MAP_TREE_ROUTES_K_MAX, mapTreeRoutesAt } from "../map-tree-routes";
import { MAP_TREE_ROUTE_FIT_LINE_MAX, mapTreeRouteFitAt, mapTreeRouteFitLineOf } from "../map-tree-route-fit";
import {
  BRAIN_ROUTE_FIT_MAX, brainRouteCandsAt, brainRouteCandsOf, brainRouteFitTreeKOf, brainRouteKnownLaterOf, brainRouteLabelAtOf,
  brainRouteSimilarHeadOf, brainRouteSimilarRowOf, type BrainRouteCands, type BrainRouteSimilarRow,
  BRAIN_ROUTE_FIT_DETAIL, BRAIN_ROUTE_FIT_EVIDENCE, BRAIN_ROUTE_FIT_MARK, BRAIN_ROUTE_FIT_SEG_HEAD, brainRouteFitCountOf, brainRouteFitEvidenceOf,
  brainRouteFitLineOf, brainRouteFitMarksOf, brainRouteFitOn, brainRouteFitSegOf,
} from "../brain-route-fit";
import { stationExpectMapFpOf } from "../station-expect";
import { MAIN_ROUTE, ROUTE_NODES } from "../apply-route-map";
import { ROUTE_EXTRA_DROPPED } from "../interest-leaf";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";
import { FLOW_PLACEMENT } from "../../../scripts/lib/flow-placement";
import { MAP_STATION_MARKS } from "../../../scripts/lib/map-axis-table";
import { PART_SPEC } from "../part-reach";

const DAY = 86_400_000;
const T0 = Date.parse("2026-12-01T00:00:00.000Z");
const R = (o: Partial<MapTreeRow> & { conv: string }): MapTreeRow => ({
  atMs: T0, station: "pickup", scene: "cost", ck: "question", nck: "thanks", act: "reply:answer", actOwn: true,
  actKind: "reply", aixType: null, later: [], stage: "open", ap30: false, direction: "前進", linked: true, ...o,
});
const rep = (n: number, f: (i: number) => MapTreeRow): MapTreeRow[] => Array.from({ length: n }, (_, i) => f(i));
// 作り物の木（会話 id は「cv-」で始める＝候補に入らない事を確かめる）
const rows: MapTreeRow[] = [
  // A＝pickup:cost > question（24番）: 提案 12・見積 6・気に入り 1（4%＝線より下）・失注 5（申込は無い）
  ...rep(24, (i) => R({ conv: `cv-q${i}`, later: i < 12 ? ["proposing"] : i < 18 ? ["estimate"] : i === 18 ? ["interested"] : [], stage: i >= 19 ? "lost" : "open" })),
  // B＝pickup:cost > thanks（4番＝薄い）: 内覧調整 4（親の段 pickup:cost と駅にだけ数が入る）
  ...rep(4, (i) => R({ conv: `cv-t${i}`, ck: "thanks", later: ["viewing_arrange"] })),
  // D＝pickup:cost > request（6番）: 提案 6
  ...rep(6, (i) => R({ conv: `cv-d${i}`, ck: "request", later: ["proposing"] })),
  // C＝pickup の場面なし（10番）: ヒアリング 6・申込 4（pickup:cost の段には無い＝A からは ヒアリング が数で外せる・申込は外さない）
  ...rep(10, (i) => R({ conv: `cv-c${i}`, scene: "other", later: i < 6 ? ["hearing"] : [MAP_TREE_APPLY], stage: i < 6 ? "open" : "applied" })),
];
const FP = stationExpectMapFpOf(ROUTE_NODES, MAIN_ROUTE);
const BUILT = "2026-12-29T13:00:00.000Z";
const NOW = Date.parse(BUILT) + 3_600_000;
const t: MapTreeRead = mapTreeOf(mapTreeQualityRow(buildMapTree(rows, { mapFp: FP }), "2026-12-29", BUILT).detail, { nowMs: NOW, mapFp: FP })!;
assert.ok(t, "作り物の木が読める");
const A: MapTreeWhere = { station: "pickup", scene: "cost", ck: "question" };
const fitA = mapTreeRouteFitAt(t, A);
const routes4 = mapTreeRoutesAt(t, A, { k: 4, apply: false, then: false });
const vias = <T extends { via: string }>(xs: readonly T[] | undefined) => (xs ?? []).map((x) => x.via);

// 前提の数（木と L1 そのまま・この試験の数の出どころ）
{
  assert.equal(t.nodes.get("pickup:cost > question")?.n, 24);
  assert.equal(t.nodes.has("pickup:cost > thanks"), false, "B は薄い（4番）＝木に無い");
  assert.equal(t.nodes.get("pickup:cost")?.n, 34);
  assert.equal(t.nodes.get("pickup")?.n, 44);
  assert.deepEqual(fitA?.paths.map((p) => [p.via, p.cls]), [
    ["proposing", "fit"], ["estimate", "fit"], [MAP_TREE_APPLY, "few"], ["viewing_arrange", "few"], ["interested", "few"], ["hearing", "out"],
  ], "L1: 申込は今の節と親の段の両方で 0 でも 少ない（NEVER_OUT）・ヒアリングは数で外せる");
  assert.deepEqual(vias(routes4?.routes), ["proposing", "estimate", "hearing", MAP_TREE_APPLY], "木の頭4（今の節の1つ目＋駅の段で埋める・同じ番は駅の id の順）");
  assert.equal(BRAIN_ROUTE_FIT_MAX, 5);
  assert.equal(MAP_TREE_ROUTES_K_MAX, 5);
}

// 上限と木の頭の本数: 木の頭＝上限−1（1 より少なくしない・逆算の道の上限で止める）
{
  assert.equal(brainRouteFitTreeKOf(), 4);
  assert.equal(brainRouteFitTreeKOf(5), 4);
  assert.equal(brainRouteFitTreeKOf(3), 2);
  assert.equal(brainRouteFitTreeKOf(2), 1);
  assert.equal(brainRouteFitTreeKOf(1), 1);
  assert.equal(brainRouteFitTreeKOf(0), 1);
  assert.equal(brainRouteFitTreeKOf(9), MAP_TREE_ROUTES_K_MAX);
  assert.equal(brainRouteFitTreeKOf(Number.NaN), 4, "読めない上限は既定");
}

// 札が分かった時刻（行の時刻＋d 日・d が数でない札は分かっていない）
{
  assert.equal(brainRouteLabelAtOf(T0, 1.5), T0 + 1.5 * DAY);
  assert.equal(brainRouteLabelAtOf(T0, 0), T0);
  assert.equal(brainRouteLabelAtOf(T0, null), null, "null は 0 日にしない");
  assert.equal(brainRouteLabelAtOf(T0, undefined), null);
  assert.equal(brainRouteLabelAtOf(T0, "1"), null, "字は数にしない");
  assert.equal(brainRouteLabelAtOf(T0, Number.NaN), null);
  assert.equal(brainRouteLabelAtOf(Number.NaN, 1), null);
  assert.equal(brainRouteLabelAtOf(null, 1), null);
}

// 木の行の札の頭（数える番より前に分かった所まで・分かっていない札で止める・名前の無い札は飛ばす）
{
  const L = [{ n: "estimate", d: 0.5 }, { n: "viewing_arrange", d: 3 }];
  assert.deepEqual(brainRouteKnownLaterOf(T0, L, T0 + DAY), { later: ["estimate"], cut: true });
  assert.deepEqual(brainRouteKnownLaterOf(T0, L, T0 + 5 * DAY), { later: ["estimate", "viewing_arrange"], cut: false });
  assert.deepEqual(brainRouteKnownLaterOf(T0, L, T0 + 0.5 * DAY), { later: [], cut: true }, "ちょうどの時刻は前ではない");
  assert.deepEqual(brainRouteKnownLaterOf(T0, L, T0), { later: [], cut: true });
  assert.deepEqual(brainRouteKnownLaterOf(T0, [{ n: "" }, null, { n: "estimate", d: 0.2 }], T0 + DAY), { later: ["estimate"], cut: false }, "名前の無い札は木の行と同じく飛ばす");
  assert.deepEqual(brainRouteKnownLaterOf(T0, [{ n: "estimate", d: 0.1 }, { n: "hearing" }, { n: "proposing", d: 0.3 }], T0 + DAY), { later: ["estimate"], cut: true }, "d の無い札で止める（後ろの札も入れない）");
  assert.deepEqual(brainRouteKnownLaterOf(T0, null, T0 + DAY), { later: [], cut: false });
  assert.deepEqual(brainRouteKnownLaterOf(Number.NaN, L, T0 + DAY), { later: [], cut: true }, "行の時刻が読めない札は分かっていない");
}

// 近い番の表の行 → 似た番の1行
{
  const at = "2026-12-01T00:00:00.000Z";
  assert.deepEqual(brainRouteSimilarRowOf({ route_node: "pickup", turn_at: at, later: [{ n: "estimate", d: 1.5 }, { n: MAP_TREE_APPLY, d: 3 }] }), { station: "pickup", next: "estimate", nextAtMs: T0 + 1.5 * DAY });
  assert.deepEqual(brainRouteSimilarRowOf({ route_node: "pickup", turn_at: at, later: [] }), { station: "pickup", next: null, nextAtMs: null });
  assert.deepEqual(brainRouteSimilarRowOf({ route_node: "pickup", turn_at: at, later: [{ n: "", d: 1 }] }), { station: "pickup", next: null, nextAtMs: null });
  assert.deepEqual(brainRouteSimilarRowOf({ route_node: "pickup", turn_at: at, later: [{ n: "estimate" }] }), { station: "pickup", next: "estimate", nextAtMs: null }, "d の無い札は分かっていない");
  assert.deepEqual(brainRouteSimilarRowOf({ route_node: "pickup", turn_at: "読めない", later: [{ n: "estimate", d: 1 }] }), { station: "pickup", next: "estimate", nextAtMs: null });
  assert.deepEqual(brainRouteSimilarRowOf({ route_node: "", turn_at: at, later: null }), { station: null, next: null, nextAtMs: null });
  assert.deepEqual(brainRouteSimilarRowOf({}), { station: null, next: null, nextAtMs: null });
}

// 似た番の頭1（同じ駅・札が数える番より前に分かった物だけ・番の多い順→駅の id の順・終わりは数えない）
const B4 = NOW;
const S = (station: string | null, next: string | null, nextAtMs: number | null): BrainRouteSimilarRow => ({ station, next, nextAtMs });
const sim: BrainRouteSimilarRow[] = [
  ...Array.from({ length: 3 }, () => S("pickup", "estimate", B4 - 3 * 3_600_000)),
  ...Array.from({ length: 2 }, () => S("pickup", MAP_TREE_APPLY, B4 - 3_600_000)),
  S("pickup", MAP_TREE_APPLY, B4 + 3_600_000), // 数える番より後に分かった札＝入れない
  S("pickup", "hearing", B4 - 5 * 3_600_000),
  S("pickup", "hearing", B4), // ちょうど数える番の時刻に分かった札＝前ではない（入れない）
  ...Array.from({ length: 5 }, () => S("pickup", "end:lost", B4 - DAY)), // 終わりは道でない
  ...Array.from({ length: 4 }, () => S("proposing", "viewing_arrange", B4 - DAY)), // 別の駅
  S("pickup", null, null), S("pickup", "viewing_arrange", null),
];
{
  assert.deepEqual(brainRouteSimilarHeadOf(sim, "pickup", B4), { via: "estimate", n: 3, of: 6 });
  assert.deepEqual(brainRouteSimilarHeadOf(sim, " pickup ", B4), { via: "estimate", n: 3, of: 6 }, "駅の前後の空白は木の読みと同じく外す");
  assert.deepEqual(brainRouteSimilarHeadOf(sim, "pickup", B4 + 2 * 3_600_000), { via: MAP_TREE_APPLY, n: 3, of: 8 }, "同じ番は駅の id の順（applying < estimate）・ちょうどの札も後なら入る");
  assert.deepEqual(brainRouteSimilarHeadOf(sim, "pickup", B4 - 4 * 3_600_000), { via: "hearing", n: 1, of: 1 }, "数える番が早いと前に分かった札だけ");
  assert.equal(brainRouteSimilarHeadOf(sim, "pickup", B4 - 6 * 3_600_000), null, "前に分かった札が無い");
  assert.deepEqual(brainRouteSimilarHeadOf(sim, "proposing", B4), { via: "viewing_arrange", n: 4, of: 4 });
  assert.equal(brainRouteSimilarHeadOf(sim, null, B4), null);
  assert.equal(brainRouteSimilarHeadOf(sim, "", B4), null);
  assert.equal(brainRouteSimilarHeadOf(sim, "pickup", Number.NaN), null);
  assert.equal(brainRouteSimilarHeadOf([], "pickup", B4), null);
}

// 構造の点検（どの候補にも当てる・悪い形を止める自己点検は下）
function checkShape(c: BrainRouteCands, o: { max: number; treeVias: string[]; fitPaths: Array<{ via: string; cls: string }> }): void {
  const cv = c.cands.map((x) => x.via);
  assert.ok(cv.length <= o.max, "候補は上限まで");
  assert.equal(new Set(cv).size, cv.length, "同じ道を2回並べない");
  const tree = c.cands.filter((x) => x.src === "tree").map((x) => x.via);
  assert.deepEqual(tree, o.treeVias.slice(0, tree.length), "木の頭は逆算の道の頭から順に");
  assert.ok(tree.length <= brainRouteFitTreeKOf(o.max), "木の頭は 上限−1 本まで");
  const simIdx = c.cands.findIndex((x) => x.src === "similar");
  assert.ok(simIdx === -1 || simIdx === c.cands.length - 1, "似た番の頭1 は最後に1つだけ");
  assert.ok(c.cands.filter((x) => x.src === "similar").length <= 1);
  const inC = new Set(cv);
  assert.ok(![...c.out, ...c.rest].some((v) => inC.has(v)), "候補は 外す・数だけ に入らない");
  assert.ok(!c.out.some((v) => c.rest.includes(v)), "外す と 数だけ は重ならない");
  const fitV = o.fitPaths.map((p) => p.via);
  assert.deepEqual(fitV.filter((v) => !inC.has(v)), fitV.filter((v) => c.out.includes(v) || c.rest.includes(v)), "候補の外の L1 の道は全部 外す か 数だけ に（L1 の並びのまま）");
  assert.ok([...c.out, ...c.rest].every((v) => fitV.includes(v)), "外す・数だけ は L1 の道だけ");
  assert.ok(c.out.every((v) => o.fitPaths.find((p) => p.via === v)?.cls === "out"), "外すのは L1 の out だけ");
  assert.ok(!c.out.includes(MAP_TREE_APPLY), "申込への道は外さない");
  for (const x of c.cands) assert.equal(x.cls, o.fitPaths.find((p) => p.via === x.via)?.cls ?? null, "候補の類は L1 のまま");
  assert.equal(c.keptOut, c.cands.filter((x) => x.src === "tree" && x.cls === "out").length);
}
const shapeOf = (max: number) => ({ max, treeVias: vias(routes4?.routes), fitPaths: (fitA?.paths ?? []).map((p) => ({ via: p.via, cls: p.cls })) });

// 候補（似た番なし）: 木の頭4・木の頭の out（ヒアリング）は残す・候補の外は 数だけ
{
  const c = brainRouteCandsOf(routes4, fitA, null)!;
  assert.deepEqual(c.cands, [
    { via: "proposing", src: "tree", cls: "fit" }, { via: "estimate", src: "tree", cls: "fit" },
    { via: "hearing", src: "tree", cls: "out" }, { via: MAP_TREE_APPLY, src: "tree", cls: "few" },
  ]);
  assert.deepEqual(c.out, [], "木の頭の out は外さない");
  assert.deepEqual(c.rest, ["viewing_arrange", "interested"]);
  assert.equal(c.keptOut, 1);
  assert.equal(c.similar, null);
  checkShape(c, shapeOf(5));
}
// 似た番の頭1 が木の頭に無い道 → 最後に足す（5本）
{
  const head = { via: "viewing_arrange", n: 3, of: 5 };
  const c = brainRouteCandsOf(routes4, fitA, head)!;
  assert.deepEqual(vias(c.cands), ["proposing", "estimate", "hearing", MAP_TREE_APPLY, "viewing_arrange"]);
  assert.deepEqual(c.cands[4], { via: "viewing_arrange", src: "similar", cls: "few" });
  assert.deepEqual(c.rest, ["interested"]);
  assert.deepEqual(c.similar, head);
  checkShape(c, shapeOf(5));
}
// 似た番の頭1 が木の頭と同じ道 → 足さない（4本のまま・似た番は持つ）
{
  const head = { via: "estimate", n: 4, of: 6 };
  const c = brainRouteCandsOf(routes4, fitA, head)!;
  assert.deepEqual(vias(c.cands), ["proposing", "estimate", "hearing", MAP_TREE_APPLY]);
  assert.ok(c.cands.every((x) => x.src === "tree"));
  assert.deepEqual(c.similar, head);
  checkShape(c, shapeOf(5));
}
// 似た番の頭1 が今の駅から本人の番で行った事の無い道 → 候補に入る（類は null）
{
  const c = brainRouteCandsOf(routes4, fitA, { via: "apply_prep", n: 2, of: 2 })!;
  assert.deepEqual(c.cands[4], { via: "apply_prep", src: "similar", cls: null });
  assert.deepEqual(c.rest, ["viewing_arrange", "interested"]);
  checkShape(c, shapeOf(5));
}
// 上限 2（木の頭1）: 候補の外の out は外す・申込への道は数だけ（外さない）
{
  const r1 = mapTreeRoutesAt(t, A, { k: 1, apply: false, then: false });
  const c = brainRouteCandsOf(r1, fitA, null, { max: 2 })!;
  assert.deepEqual(vias(c.cands), ["proposing"]);
  assert.deepEqual(c.out, ["hearing"], "候補の外の L1 の out は外す");
  assert.deepEqual(c.rest, ["estimate", MAP_TREE_APPLY, "viewing_arrange", "interested"], "申込への道は 数だけ（外さない）");
  checkShape(c, { ...shapeOf(2), treeVias: vias(r1?.routes) });
  // 似た番の頭1 が L1 の out の道 → 候補に入り、外さない（似た番は外す判断に使わない＝候補は外さない）
  const c2 = brainRouteCandsOf(r1, fitA, { via: "hearing", n: 1, of: 1 }, { max: 2 })!;
  assert.deepEqual(c2.cands, [{ via: "proposing", src: "tree", cls: "fit" }, { via: "hearing", src: "similar", cls: "out" }]);
  assert.deepEqual(c2.out, []);
  assert.equal(c2.keptOut, 0, "似た番の out は木の頭の残しに数えない");
  checkShape(c2, { ...shapeOf(2), treeVias: vias(r1?.routes) });
  // 上限 1: 木の頭1 だけ（似た番は足さない＝上限を超えない）
  const c3 = brainRouteCandsOf(r1, fitA, { via: "hearing", n: 1, of: 1 }, { max: 1 })!;
  assert.deepEqual(vias(c3.cands), ["proposing"]);
  assert.deepEqual(c3.out, ["hearing"]);
}
// 当てはめが無い時（木の道だけある作り物）: 類は null・外す／数だけ は空
{
  const c = brainRouteCandsOf(routes4, null, null)!;
  assert.ok(c.cands.every((x) => x.cls === null));
  assert.deepEqual([c.out, c.rest, c.keptOut], [[], [], 0]);
}
// 木の道が無い番は null（off と同じ）
{
  assert.equal(brainRouteCandsOf(null, fitA, { via: "estimate", n: 1, of: 1 }), null, "似た番だけでは候補を作らない（書面 ②）");
  assert.equal(brainRouteCandsAt(t, { station: null }, sim, B4), null, "駅が無い");
  assert.equal(brainRouteCandsAt(t, { station: "viewing_arrange" }, sim, B4), null, "木に駅の節が無い（木の無い早い番）");
  assert.equal(brainRouteCandsAt(t, { station: MAP_TREE_APPLY }, sim, B4), null, "申込から先");
}

// 入口（brainRouteCandsAt）＝木の頭（k＝上限−1・apply と then は false）・L1・似た番の頭1 から作った物と同じ
{
  const c = brainRouteCandsAt(t, A, sim, B4)!;
  assert.deepEqual(c, brainRouteCandsOf(routes4, fitA, brainRouteSimilarHeadOf(sim, "pickup", B4)));
  assert.deepEqual(vias(c.cands), ["proposing", "estimate", "hearing", MAP_TREE_APPLY], "似た番の頭1（見積）は木の頭と同じ＝足さない");
  const c2 = brainRouteCandsAt(t, A, sim, B4, { max: 3 })!;
  assert.deepEqual(vias(c2.cands), ["proposing", "estimate"], "上限 3＝木の頭2（似た番の頭1 の見積は木の頭にある）");
  const c3 = brainRouteCandsAt(t, A, [S("pickup", "interested", B4 - 1)], B4)!;
  assert.deepEqual(vias(c3.cands), ["proposing", "estimate", "hearing", MAP_TREE_APPLY, "interested"]);
  assert.deepEqual(c3.rest, ["viewing_arrange"]);
  // 浅い位置（場面まで・通が分からない）も同じ入口
  const c4 = brainRouteCandsAt(t, { station: "pickup", scene: "cost" }, [], B4)!;
  assert.deepEqual(vias(c4.cands), vias(mapTreeRoutesAt(t, { station: "pickup", scene: "cost" }, { k: 4, apply: false, then: false })?.routes));
  assert.deepEqual(c4.out, [], "場面の段（親は駅）では数で外さない");
}

// 01:26 の数え（B＝木の頭4＋同じ駅の頭1・木と違う時だけ）と同じ候補・同じ「候補の外の out」（数えの台本の形をそのまま当てる）
{
  const wheres: MapTreeWhere[] = [A, { station: "pickup", scene: "cost" }, { station: "pickup" }, { station: "pickup", scene: "other" }, { station: "pickup", scene: "cost", ck: "request" }];
  const heads = [null, "estimate", "viewing_arrange", "hearing", MAP_TREE_APPLY, "apply_prep", "interested"];
  let n = 0;
  for (const w of wheres) for (const h of heads) {
    const rowsH = h ? [S("pickup", h, B4 - 1)] : [];
    const c = brainRouteCandsAt(t, w, rowsH, B4);
    const r4 = mapTreeRoutesAt(t, w, { k: 4, apply: false, then: false });
    const f = mapTreeRouteFitAt(t, w, {});
    if (!r4) { assert.equal(c, null); continue; }
    const set = new Set(vias(r4.routes));
    const rg = brainRouteSimilarHeadOf(rowsH, w.station, B4)?.via ?? null;
    if (rg && !set.has(rg)) set.add(rg);
    assert.deepEqual(new Set(vias(c!.cands)), set, `B と同じ候補（${String(w.station)}:${String(w.scene)}:${String(w.ck)}・${h}）`);
    assert.deepEqual(c!.out, (f?.paths ?? []).filter((p) => p.cls === "out").map((p) => p.via).filter((v) => !set.has(v)), "候補の外の out＝数えの rest");
    checkShape(c!, { max: 5, treeVias: vias(r4.routes), fitPaths: (f?.paths ?? []).map((p) => ({ via: p.via, cls: p.cls })) });
    n++;
  }
  assert.ok(n >= 21, `比べた番 ${n}`);
}

// 悪い形を点検が止める（自己点検: 木の頭の out を外す・似た番を先に置く・候補を外す側にも入れる・上限を超える）
{
  const good = brainRouteCandsOf(routes4, fitA, { via: "viewing_arrange", n: 1, of: 1 })!;
  const bad: Array<[string, BrainRouteCands]> = [
    ["木の頭の out を外す", { ...good, cands: good.cands.filter((x) => x.via !== "hearing"), out: ["hearing"] }],
    ["似た番を先に置く", { ...good, cands: [good.cands[4], ...good.cands.slice(0, 4)] }],
    ["候補を外す側にも入れる", { ...good, rest: [...good.rest, "estimate"] }],
    ["上限を超える", { ...good, cands: [...good.cands, { via: "interested", src: "tree", cls: "few" }], rest: [] }],
    ["申込を外す", { ...good, cands: good.cands.filter((x) => x.via !== MAP_TREE_APPLY), out: [MAP_TREE_APPLY] }],
    ["類を書き換える", { ...good, cands: good.cands.map((x) => (x.via === "hearing" ? { ...x, cls: "few" as const } : x)) }],
  ];
  for (const [why, c] of bad) assert.throws(() => checkShape(c, shapeOf(5)), Error, `点検が止める: ${why}`);
  checkShape(good, shapeOf(5));
}

// 会話 id は出ない・入力は変えない
{
  const simCopy = JSON.parse(JSON.stringify(sim));
  const c = brainRouteCandsAt(t, A, sim, B4);
  assert.ok(!JSON.stringify(c).includes("cv-"), "会話 id が出ない");
  assert.deepEqual(sim, simCopy, "似た番の行を変えない");
  const r4copy = JSON.parse(JSON.stringify(routes4));
  brainRouteCandsOf(routes4, fitA, { via: "viewing_arrange", n: 1, of: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(routes4)), r4copy, "木の道を変えない");
}

// ─── 2段目: 入る側の1行（BRAIN_ROUTE_FIT・既定 off） ───
// スイッチ（既定 off・段で読む）と名簿（試験の脚の印・流れの手・地図の軸・届きの種類）。段の表に載るかは関所 stage-coverage が見る（switch-stage を import すると本番の段の表を読みに行くので、ここでは読まない）
{
  assert.equal(brainRouteFitOn({}), false, "既定 off");
  assert.equal(brainRouteFitOn({ BRAIN_ROUTE_FIT: "on" }), true);
  assert.equal(brainRouteFitOn({ BRAIN_ROUTE_FIT: "off" }), false);
  assert.equal(brainRouteFitOn({ MAP_TREE_ROUTES_FIT: "on" }), false, "道の当てはめのスイッチでは on にならない");
  assert.deepEqual([BRAIN_ROUTE_FIT_MARK, BRAIN_ROUTE_FIT_EVIDENCE, BRAIN_ROUTE_FIT_SEG_HEAD, BRAIN_ROUTE_FIT_DETAIL], ["brain_route_fit", "判断する道:", "／判断する道: ", 4]);
  assert.equal(SWITCH_TARGET_MARK.BRAIN_ROUTE_FIT, BRAIN_ROUTE_FIT_MARK, "試験の脚で on にした時に数える印");
  assert.equal(FLOW_PLACEMENT.BRAIN_ROUTE_FIT, "tree", "流れの手（道の当てはめと同じ ④）");
  assert.ok(MAP_STATION_MARKS.includes(BRAIN_ROUTE_FIT_MARK), "地図の軸（駅で引く行）の印");
  assert.deepEqual(PART_SPEC[BRAIN_ROUTE_FIT_MARK], { kind: "fact" }, "届きの種類＝事実の1行");
}

// 判断する道の段（駅の名前だけ・候補の順・似た番の頭1 は「似た番:」・申込と終わりは決まった名前・名前の無い駅は id）
const cTree = brainRouteCandsOf(routes4, fitA, null)!;
const cSim = brainRouteCandsOf(routes4, fitA, { via: "viewing_arrange", n: 3, of: 5 })!;
const cNew = brainRouteCandsOf(routes4, fitA, { via: "apply_prep", n: 2, of: 2 })!;
{
  assert.equal(brainRouteFitSegOf(t, cTree), "／判断する道: ①物件の提案（反応待ち）②見積③条件ヒアリング④申込");
  assert.equal(brainRouteFitSegOf(t, cSim), "／判断する道: ①物件の提案（反応待ち）②見積③条件ヒアリング④申込⑤似た番:内覧調整");
  assert.equal(brainRouteFitSegOf(t, cNew), "／判断する道: ①物件の提案（反応待ち）②見積③条件ヒアリング④申込⑤似た番:apply_prep", "木に名前の無い駅は id のまま");
  assert.equal(brainRouteFitSegOf(t, cTree, { names: { station: (id) => `<${id}>` } }), "／判断する道: ①<proposing>②<estimate>③<hearing>④申込", "名前は呼ぶ側が渡せる（申込は決まった名前）");
  assert.equal(brainRouteFitSegOf(t, { cands: [] }), BRAIN_ROUTE_FIT_SEG_HEAD);
  assert.ok(!brainRouteFitSegOf(t, cSim).includes("%"), "数は書かない（数は L1 の1行）");
}

// 根拠（判断する道:<本数>:<似た番を足した 0/1>:<木の頭の out を残した数>:<候補の外の out の数>）と数の読み
{
  assert.equal(brainRouteFitEvidenceOf(cTree), "判断する道:4:0:1:0");
  assert.equal(brainRouteFitEvidenceOf(cSim), "判断する道:5:1:1:0");
  const r1 = mapTreeRoutesAt(t, A, { k: 1, apply: false, then: false });
  assert.equal(brainRouteFitEvidenceOf(brainRouteCandsOf(r1, fitA, null, { max: 2 })!), "判断する道:1:0:0:1");
  assert.equal(brainRouteFitCountOf("判断する道:5:1:1:0"), 5);
  assert.equal(brainRouteFitCountOf("判断する道:1:0:0:1"), 1);
  for (const bad of ["判断する道:0:0:0:0", "判断する道:3:0:0", "判断する道:3:x:0:0", "判断する道:-1:0:0:0", "判断する道:2.5:0:0:0", "道の当てはめ:2:0:0:3:2:1", "", `${ROUTE_EXTRA_DROPPED}判断する道:4:0:1:0`]) {
    assert.equal(brainRouteFitCountOf(bad), 0, `読めない根拠は 0（${bad}）`);
  }
}

// 材料の印（見せた道の数・落とした形は _dropped だけ・ほかの印は触らない）
{
  const m1: Record<string, number> = { other: 7 };
  brainRouteFitMarksOf(["道の当てはめ:2:0:0:3:2:1", "判断する道:4:0:1:0", "木の節の読み:c:1"], m1, ROUTE_EXTRA_DROPPED);
  assert.deepEqual(m1, { other: 7, brain_route_fit: 4 });
  const m2: Record<string, number> = {};
  brainRouteFitMarksOf([`${ROUTE_EXTRA_DROPPED}判断する道:5:1:1:0`], m2, ROUTE_EXTRA_DROPPED);
  assert.deepEqual(m2, { brain_route_fit_dropped: 5 }, "落とした段は見ていない＝brain_route_fit を付けない");
  const m3: Record<string, number> = {};
  brainRouteFitMarksOf([`${ROUTE_EXTRA_DROPPED}判断する道:5:1:1:0`], m3, "");
  assert.deepEqual(m3, {}, "頭の無い呼び方では落とした形を読まない");
  const m4: Record<string, number> = {};
  brainRouteFitMarksOf(["判断する道:0:0:0:0", "道の当てはめ:2:0:0:3:2:1"], m4, ROUTE_EXTRA_DROPPED);
  assert.deepEqual(m4, {}, "読めない根拠・ほかの根拠は印にしない");
  const m5: Record<string, number> = {};
  brainRouteFitMarksOf([`${ROUTE_EXTRA_DROPPED}判断する道:5:1:1:0`, "判断する道:4:0:1:0"], m5, ROUTE_EXTRA_DROPPED);
  assert.deepEqual(m5, { brain_route_fit: 4, brain_route_fit_dropped: 5 }, "見せた形と落とした形は別々に読む（落とした形が先でも見せた形を読む）");
}

// 入る側の1行（作り物の広い木: 今の節の次の駅が5本とも当てはまりそう＝詳しく書く道が L1 の3本と4本で違う）
const nxW = (i: number) => (i < 8 ? "viewing_arrange" : i < 15 ? "proposing" : i < 21 ? "hearing" : i < 26 ? "interested" : MAP_TREE_APPLY);
const rowsW = rep(30, (i) => R({ conv: `cv-w${i}`, station: "estimate", later: [nxW(i)], stage: nxW(i) === MAP_TREE_APPLY ? "applied" : "open" }));
const tW: MapTreeRead = mapTreeOf(mapTreeQualityRow(buildMapTree(rowsW, { mapFp: FP }), "2026-12-29", BUILT).detail, { nowMs: NOW, mapFp: FP })!;
const WA: MapTreeWhere = { station: "estimate", scene: "cost", ck: "question" };
const fitW = mapTreeRouteFitAt(tW, WA)!;
const cW = brainRouteCandsAt(tW, WA, [], NOW)!;
const segW = brainRouteFitSegOf(tW, cW);
{
  assert.deepEqual(fitW.paths.map((p) => [p.via, p.cls]), [["viewing_arrange", "fit"], ["proposing", "fit"], ["hearing", "fit"], ["interested", "fit"], [MAP_TREE_APPLY, "fit"]], "前提: 5本とも当てはまりそう");
  assert.deepEqual(vias(cW.cands), ["viewing_arrange", "proposing", "hearing", "interested"]);
  assert.deepEqual([cW.rest, cW.out], [[MAP_TREE_APPLY], []]);
  assert.equal(segW, "／判断する道: ①内覧調整②物件の提案（反応待ち）③条件ヒアリング④気に入った物件あり");
  const l3 = mapTreeRouteFitLineOf(tW, fitW)!, l4 = mapTreeRouteFitLineOf(tW, fitW, { k: BRAIN_ROUTE_FIT_DETAIL })!;
  assert.deepEqual([l3.detail, l4.detail], [4, 5], "前提: L1 の既定は3本＋申込・on は4本＋申込");
  const b = brainRouteFitLineOf(tW, fitW, cW)!;
  assert.deepEqual(b, { fl: l4, line: `${l4.line}${segW}`, why: "判断する道:4:0:0:0", segDropped: false, vias: ["viewing_arrange", "proposing", "hearing", "interested"] }, "L1 の1行（詳しく書く道4本）の後ろに段・段の丸数字の順の駅の id（4段目）");
  assert.ok(b.line.length <= MAP_TREE_ROUTE_FIT_LINE_MAX);
  // 入らない時: 上限−段の字で L1 を縮める（段は残す）
  const b2 = brainRouteFitLineOf(tW, fitW, cW, { maxLen: 208 })!;
  const l2 = mapTreeRouteFitLineOf(tW, fitW, { k: BRAIN_ROUTE_FIT_DETAIL, maxLen: 208 - segW.length })!;
  assert.deepEqual([b2.line, b2.fl, b2.segDropped], [`${l2.line}${segW}`, l2, false]);
  assert.ok(b2.line.length <= 208 && b2.fl.detail < 5, "縮めて入れた");
  // それでも入らなければ段を落とす（L1 は詳しく書く道4本のまま上限で縮める・根拠は同じ）
  const b3 = brainRouteFitLineOf(tW, fitW, cW, { maxLen: 194 })!;
  const l3b = mapTreeRouteFitLineOf(tW, fitW, { k: BRAIN_ROUTE_FIT_DETAIL, maxLen: 194 })!;
  assert.deepEqual([b3.line, b3.fl, b3.why, b3.segDropped, b3.vias], [l3b.line, l3b, "判断する道:4:0:0:0", true, vias(cW.cands)]);
  assert.ok(!b3.line.includes(BRAIN_ROUTE_FIT_SEG_HEAD) && b3.line.length <= 194);
  assert.equal(mapTreeRouteFitLineOf(tW, fitW, { k: BRAIN_ROUTE_FIT_DETAIL, maxLen: 194 - segW.length }), null, "前提: この上限では段と並べられない");
  // L1 も入らなければ null（呼ぶ側は今の1行のまま）
  assert.equal(brainRouteFitLineOf(tW, fitW, cW, { maxLen: 151 }), null);
  assert.equal(mapTreeRouteFitLineOf(tW, fitW, { maxLen: 151 }), null, "前提: L1 の既定の1行も入らない");
  // 割合を外す（駅の想定が出た番）・名前は L1 と段の両方へ渡す
  const b4 = brainRouteFitLineOf(tW, fitW, cW, { withShare: false })!;
  assert.equal(b4.line, `${mapTreeRouteFitLineOf(tW, fitW, { k: BRAIN_ROUTE_FIT_DETAIL, withShare: false })!.line}${segW}`);
  const nm = { station: (id: string) => `<${id}>` };
  const b5 = brainRouteFitLineOf(tW, fitW, cW, { names: nm })!;
  assert.equal(b5.line, `${mapTreeRouteFitLineOf(tW, fitW, { k: BRAIN_ROUTE_FIT_DETAIL, names: nm, maxLen: MAP_TREE_ROUTE_FIT_LINE_MAX - brainRouteFitSegOf(tW, cW, { names: nm }).length })!.line}${brainRouteFitSegOf(tW, cW, { names: nm })}`);
  // 作らない番: 候補が無い・候補が空・当てはめが無い
  assert.equal(brainRouteFitLineOf(tW, fitW, null), null);
  assert.equal(brainRouteFitLineOf(tW, fitW, { ...cW, cands: [] }), null);
  assert.equal(brainRouteFitLineOf(tW, null, cW), null);
  // 細かい駅（A）: 当てはまりそうが2本＝詳しく書く道は L1 と同じ・段は候補4本
  const bA = brainRouteFitLineOf(t, fitA, cTree)!;
  assert.equal(bA.line, `${mapTreeRouteFitLineOf(t, fitA)!.line}${brainRouteFitSegOf(t, cTree)}`);
  assert.equal(bA.why, "判断する道:4:0:1:0");
  assert.ok(!JSON.stringify([b, b2, b3, bA]).includes("cv-"), "会話 id が出ない");
}

console.log("brain-route-fit: ok");
