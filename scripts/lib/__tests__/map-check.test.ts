// scripts/lib/__tests__/map-check.test.ts — 地図の枝とステータスの毎朝の物差し（#1966 ⓪-0・LLM 0・DB 0）
//   構造を見る: 地図の形（どの駅も申込に着く・分かれ道は止まりか申込に合流・置き場は地図にある・状態の無い駅には訳か作る行）・
//   対象の分け方（申込以降は分母に入れない）・その会話を除いた次の駅の当たり（同じ会話の答えが漏れない）・赤の線の境目・悪い入力で止まる
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chainHitOf, chainHitTimeOf, nextHitTimeOf, nextValueOf, shapeDailyTimeOf, MAP_ALL_LEVEL, MAP_TIME_LEVELS, MAP_CHAIN_READ, mapCheckOf, mapMetricRows, mapCanonLinesOf, mapShapeIssuesOf, nextHitOf, MAP_CANON_THIN_LIST_MAX, MAP_SHAPE, MAP_GOAL, MAP_GOAL_FRONT, MAP_NO_SUB_OK, MAP_SUB_TODO, MAP_THIN_N, MAP_FINISHED, MAP_AFTER_APPLY_DIRECTION, MAP_PRIVACY_KIND, MAP_RULE_OUT_KINDS, MAP_LABEL_KINDS, MAP_SUB_LEVEL, MAP_CHECK_VERSION, goalFrontSideOf, type MapRow, type MapTurn, type ShapeInput } from "../map-check";
import { BACKDATA_COLS, DIRECTIONS, DIRECTION_AFTER_APPLY } from "../turn-backdata";
import { shapeDailyOf, shapeFoldOf, shapeReadHitOf, SHAPE_DAILY_SEEDS, SHAPE_READ_LEVEL, SHAPE_SCENE, SHAPE_STATION, type ShapeSample } from "../map-shape-compare";
import { mapFlowVerdict, mapRedOf, MAP_METRIC, MAP_RED_GROUP, MAP_RED_LEDGER, MAP_RED_LINE } from "../map-red";
import { backdataCheckOf, backdataQualityRows, flowKindOf, type CheckRow } from "../backdata-check";
import { MAIN_ROUTE, ROUTE_BRANCHES, ROUTE_NODES } from "../../../app/lib/apply-route-map";
import { SUBSTATES } from "../../../app/lib/apply-route-substate";
import { FLOW_LINE_AFTER, FLOW_LINE_BETWEEN, flowLinePlaceOf } from "../../../app/lib/turn-flow-line";
import type { BackdataMetricRow } from "../backdata-red";
import { MAP_TIME_CUT_V, MAP_TIME_LAG, mapTimeCutOf, mapTimeLagLabelOf, mapTimeLaterAtOf } from "../map-time-cut";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const M = 60_000, H = 3_600_000, D = 86_400_000;
const T0 = Date.parse("2026-12-01T03:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const cv = (i: number) => `c${String(i).padStart(7, "0")}-0000-0000-0000-000000000000`;
const row = (o: Partial<MapRow> & { source_key: string; turn_at: string }): MapRow => ({ conversation_id: cv(1), route_node: "proposing", route_branch: null, route_substate: null, direction: "前進", direction_detail: null, outcome: null, outcome_stage: "open", episode_no: 1, ...o });
const later = (...ns: string[]) => ({ later: ns.map((n) => ({ n, d: 1, br: 0 })) });
const shapeWith = (f: (s: { nodes: Record<string, unknown>; branches: Record<string, unknown>; substates: Array<{ id: string; at: string }>; alsoAt: Record<string, string[]>; noSubOk: Record<string, string>; subTodo: Record<string, string> }) => void, extra: Partial<ShapeInput> = {}): ShapeInput => {
  const s = {
    nodes: JSON.parse(JSON.stringify(MAP_SHAPE.nodes)) as Record<string, unknown>,
    branches: JSON.parse(JSON.stringify(MAP_SHAPE.branches)) as Record<string, unknown>,
    substates: MAP_SHAPE.substates.map((x) => ({ id: x.id, at: x.at })),
    alsoAt: Object.fromEntries(Object.entries(MAP_SHAPE.alsoAt).map(([k, v]) => [k, [...v]])),
    noSubOk: { ...MAP_SHAPE.noSubOk }, subTodo: { ...MAP_SHAPE.subTodo },
  };
  f(s);
  return { ...MAP_SHAPE, ...(s as unknown as ShapeInput), goal: MAP_SHAPE.goal, goalFront: MAP_SHAPE.goalFront, ...extra };
};
type N = { nextNode: string | null; altNext?: { node: string } | null; arms?: Array<{ to: string }> };
type B = { wayBack: { to: string | null } };

// ─── 地図の形 ─────────────────
t("形（実物）: 問題 0・ゴールは本線の最後の駅（申込）・ゴールの手前は本線のゴールの前の2駅", () => {
  assert.deepEqual(mapShapeIssuesOf(MAP_SHAPE), []);
  assert.equal(MAIN_ROUTE[MAIN_ROUTE.length - 1], MAP_GOAL);
  assert.deepEqual([...MAP_GOAL_FRONT], (MAIN_ROUTE as readonly string[]).slice(-3, -1));
});
t("形（悪い入力で止まる）: 分かれ道の戻り先が駅に無い・申込に着かない輪・行き先の無い駅・腕の先が駅に無い・内覧なしの道の先が駅に無い", () => {
  const a = mapShapeIssuesOf(shapeWith((s) => { (s.branches.silent as B).wayBack.to = "nowhere"; }));
  assert.ok(a.some((x) => x.includes("分かれ道 silent の戻り先 nowhere が駅に無い")), a.join("|"));
  // 内覧調整 ⇄ 内覧予定 の輪（申込に着かない）＝その2駅とそこへ向かう駅が全部止まる
  const b = mapShapeIssuesOf(shapeWith((s) => { (s.nodes.viewing_scheduled as N).nextNode = "viewing_arrange"; (s.nodes.viewing_scheduled as N).arms = []; (s.nodes.viewing_arrange as N).arms = []; }));
  assert.ok(b.some((x) => x.includes("駅 viewing_scheduled から申込（applying）に着かない")), b.join("|"));
  assert.ok(b.some((x) => x.includes("駅 viewing_arrange から申込")), "輪の両方");
  const c = mapShapeIssuesOf(shapeWith((s) => { (s.nodes.viewed as N).nextNode = null; (s.nodes.viewed as N).arms = []; }));
  assert.ok(c.some((x) => x.includes("駅 viewed から申込（applying）に着かない")), c.join("|"));
  assert.ok(c.some((x) => x.includes("ゴールの手前の viewed が申込に着く駅に無い")), "ゴールの手前も止まる");
  const d = mapShapeIssuesOf(shapeWith((s) => { const n = s.nodes.proposing as N; n.arms = [...(n.arms ?? []), { to: "ghost" }]; }));
  assert.ok(d.some((x) => x.includes("駅 proposing の行き先 ghost が駅に無い")), d.join("|"));
  const e = mapShapeIssuesOf(shapeWith((s) => { (s.nodes.estimate as N).altNext = { node: "ghost2" }; }));
  assert.ok(e.some((x) => x.includes("駅 estimate の行き先 ghost2 が駅に無い")), e.join("|"));
  // 分かれ道の戻り先が申込に着かない駅（行き先を消した駅）
  const f = mapShapeIssuesOf(shapeWith((s) => { (s.nodes.hearing as N).nextNode = null; (s.nodes.hearing as N).arms = []; }));
  assert.ok(f.some((x) => x.includes("分かれ道 postponed の戻り先 hearing から申込に着かない")), f.join("|"));
});
t("形（悪い入力で止まる）: ゴールが駅に無い・駅と分かれ道の名が重なる・状態の置き場が地図に無い・足した駅が地図に無い・一覧に無い状態を足した・同じ状態が2つ", () => {
  assert.ok(mapShapeIssuesOf({ ...MAP_SHAPE, goal: "ghost" }).some((x) => x.includes("ゴール ghost が駅に無い")));
  assert.ok(mapShapeIssuesOf(shapeWith((s) => { s.branches.proposing = { wayBack: { to: null } }; })).some((x) => x.includes("proposing が駅にも分かれ道にもある")));
  assert.ok(mapShapeIssuesOf(shapeWith((s) => { s.substates.push({ id: "x_new", at: "ghost" }); })).some((x) => x.includes("細かい状態 x_new の置き場 ghost が地図に無い")));
  assert.ok(mapShapeIssuesOf(shapeWith((s) => { s.alsoAt.proposing_liked_one = ["pickup", "ghost"]; })).some((x) => x.includes("細かい状態 proposing_liked_one の足した駅 ghost が地図に無い")));
  assert.ok(mapShapeIssuesOf(shapeWith((s) => { s.alsoAt.no_such_sub = ["pickup"]; })).some((x) => x.includes("足した駅の表の no_such_sub が細かい状態の一覧に無い")));
  assert.ok(mapShapeIssuesOf(shapeWith((s) => { s.substates.push({ ...s.substates[0] }); })).some((x) => x.includes(`細かい状態 ${SUBSTATES[0].id} が2つある`)));
});
t("形（どの駅にも細かい状態か「無しでよい訳」か「作る行」）: 無い駅・作ったのに残った作る行・訳・両方・空・駅でない名で止まる", () => {
  // 作る行を消すと、状態の無い駅が止まる
  const a = mapShapeIssuesOf(shapeWith((s) => { delete s.subTodo.viewed; }));
  assert.ok(a.some((x) => x.includes("駅 viewed に細かい状態も「無しでよい訳」も「作る行」も無い")), a.join("|"));
  // 状態を作った駅（置き場ができた）に作る行が残ると止まる＝作ったら外す
  const b = mapShapeIssuesOf(shapeWith((s) => { s.substates.push({ id: "viewed_new", at: "viewed" }); }));
  assert.ok(b.some((x) => x.includes("駅 viewed は細かい状態を作ったのに「作る行」が残っている")), b.join("|"));
  // 12/28 #1966 ⓪-1 で状態を作った駅（物件ピックアップ・内覧予定）に作る行を戻すと止まる
  const b2 = mapShapeIssuesOf(shapeWith((s) => { s.subTodo.pickup = "#1966"; s.subTodo.viewing_scheduled = "#1966"; s.subTodo.inquiry = "#1966"; }));
  assert.ok(["pickup", "viewing_scheduled", "inquiry"].every((n) => b2.some((x) => x.includes(`駅 ${n} は細かい状態を作ったのに「作る行」が残っている`))), b2.join("|"));
  const c = mapShapeIssuesOf(shapeWith((s) => { s.noSubOk.hearing = "訳"; }));
  assert.ok(c.some((x) => x.includes("駅 hearing は細かい状態があるのに「無しでよい訳」が残っている")), c.join("|"));
  const d = mapShapeIssuesOf(shapeWith((s) => { s.subTodo.applying = "#1"; }));
  assert.ok(d.some((x) => x.includes("駅 applying に「無しでよい訳」と「作る行」の両方がある")), d.join("|"));
  const e = mapShapeIssuesOf(shapeWith((s) => { s.noSubOk.won = " "; s.subTodo.viewed = ""; }));
  assert.ok(e.some((x) => x.includes("駅 won の「無しでよい訳」が空")) && e.some((x) => x.includes("駅 viewed の「作る行」が空")), e.join("|"));
  const f = mapShapeIssuesOf(shapeWith((s) => { s.subTodo.silent = "#1"; }));
  assert.ok(f.some((x) => x.includes("「無しでよい訳」「作る行」の silent が駅に無い")), f.join("|"));
  // 足した駅（SUBSTATE_ALSO_AT）だけの駅も置き場は無い扱い: 問い合わせの置き場の状態を外すと（足した駅の apply_screening_worry だけが残る）作る行が要る
  const g = mapShapeIssuesOf(shapeWith((s) => { for (let i = s.substates.length - 1; i >= 0; i--) if (s.substates[i].at === "inquiry") s.substates.splice(i, 1); }));
  assert.ok(g.some((x) => x.includes("駅 inquiry に細かい状態も「無しでよい訳」も「作る行」も無い")), g.join("|"));
  // 12/28 に物件ピックアップ・内覧予定・問い合わせは作った（作る行は内覧後だけ）
  assert.deepEqual(Object.keys(MAP_SUB_TODO), ["viewed"]);
  assert.ok(["pickup", "viewing_scheduled", "inquiry"].every((n) => !Object.prototype.hasOwnProperty.call(MAP_SUB_TODO, n)));
});
t("作る行・訳とコードの数えが一致（状態の無い駅＝作る行の駅・訳の駅＝申込中と成約だけ）", () => {
  const m = mapCheckOf([row({ source_key: "msg:1", turn_at: iso(T0) })], null)!;
  assert.deepEqual([...m.nodesNoSub.todo].sort(), Object.keys(MAP_SUB_TODO).sort());
  assert.deepEqual([...m.nodesNoSub.ok].sort(), Object.keys(MAP_NO_SUB_OK).sort());
  assert.deepEqual(Object.keys(MAP_NO_SUB_OK).sort(), ["applying", "won"], "無しでよいのは申込以降の結末だけ（ゴールは申込）");
  assert.deepEqual([...m.nodesNoSub.borrowed].sort(), [], "物件ピックアップ・問い合わせは 12/28 に置き場の状態ができた（足した駅だけの駅は無くなった）");
  assert.equal(m.nodesNoSub.stations, Object.keys(ROUTE_NODES).length);
  assert.equal(m.nodesNoSub.branchesNoHome, Object.keys(ROUTE_BRANCHES).filter((b) => !SUBSTATES.some((s) => s.at === b)).length);
});

// ─── 表の行 ─────────────────
t("対象の分け方: 向きが申込以降の行は分母に入れない（名前の点検には入れる）・駅なし・細かい状態なし・置けない状態・置き場の駅と同じ／違う／駅なし", () => {
  const rows = [
    row({ source_key: "msg:1", turn_at: iso(T0), route_node: "proposing", route_substate: "proposing_detail_question" }), // 置き場の駅＝同じ
    row({ source_key: "msg:2", turn_at: iso(T0 + H), route_node: "estimate", route_substate: "proposing_detail_question" }), // 違う駅＝置けない
    row({ source_key: "msg:3", turn_at: iso(T0 + 2 * H), route_node: "estimate", route_branch: "brought_property", route_substate: "brought_vacancy" }), // 分かれ道に置ける
    row({ source_key: "msg:4", turn_at: iso(T0 + 3 * H), route_node: "pickup", route_substate: "proposing_liked_one" }), // 足した駅に置ける・置き場は駅（違う）
    row({ source_key: "msg:5", turn_at: iso(T0 + 4 * H), route_node: "hearing" }), // 細かい状態なし
    row({ source_key: "msg:6", turn_at: iso(T0 + 5 * H), route_node: null, direction: null, route_substate: "hearing_many_conditions" }), // 駅なし（置き場は駅＝駅なしに数える）
    row({ source_key: "msg:7", turn_at: iso(T0 + 6 * H), route_node: null, direction: "申込以降", route_substate: "ghost_sub" }), // 対象外・名前は数える
  ];
  const m = mapCheckOf(rows, null)!;
  assert.deepEqual([m.rows, m.inScope, m.afterApply], [7, 6, 1]);
  assert.deepEqual(m.noNode, { n: 6, noNode: 1, noDirection: 1, recordHasStation: null });
  assert.deepEqual([m.noSub.n, m.noSub.noSub], [5, 1]);
  assert.deepEqual([m.mismatch.n, m.mismatch.mismatch, m.mismatch.bySub], [4, 1, { proposing_detail_question: 1 }]);
  assert.deepEqual(m.mismatch.atNode, { same: 1, other: 2, noNode: 1 });
  assert.equal(m.unknown.rows, 1); assert.deepEqual(m.unknown.substate, { ghost_sub: 1 });
  const q = mapMetricRows(m), g = (k: string) => q.find((r) => r.metric === k)!;
  assert.deepEqual([g(MAP_METRIC.noNode).value, g(MAP_METRIC.noNode).n], [16.7, 6]);
  assert.deepEqual([g(MAP_METRIC.noSub).value, g(MAP_METRIC.subMismatch).value], [20, 25]);
});
t("正本に無い名前: 駅・分かれ道・細かい状態・後の駅・向きのどれかが無い行を1つと数える（名前ごとの数も）", () => {
  const rows = [
    row({ source_key: "msg:1", turn_at: iso(T0), route_node: "ghost_node" }),
    row({ source_key: "msg:2", turn_at: iso(T0 + H), route_branch: "ghost_branch", route_substate: "ghost_sub" }),
    row({ source_key: "msg:3", turn_at: iso(T0 + 2 * H), direction_detail: later("estimate", "ghost_later") }),
    row({ source_key: "msg:4", turn_at: iso(T0 + 3 * H), direction_detail: later("estimate", "viewing_arrange") }),
    row({ source_key: "msg:5", turn_at: iso(T0 + 4 * H), direction: "申込以後" }), // 向きの字の違い（申込以降の行として外れず、名前の点検で止まる）
    row({ source_key: "msg:6", turn_at: iso(T0 + 5 * H), direction: null }), // 向きなし＝名前の点検に入れない
  ];
  const m = mapCheckOf(rows, null)!;
  assert.equal(m.unknown.rows, 4);
  assert.deepEqual([m.unknown.node, m.unknown.branch, m.unknown.substate, m.unknown.later, m.unknown.direction], [{ ghost_node: 1 }, { ghost_branch: 1 }, { ghost_sub: 1 }, { ghost_later: 1 }, { "申込以後": 1 }]);
  assert.deepEqual(mapMetricRows(m).find((r) => r.metric === MAP_METRIC.unknownNames)?.detail.direction, { "申込以後": 1 }, "朝の行にも向きの名");
  assert.equal(m.noSub.n, 5, "正本に無い駅の行（msg:1）は地図の数に入れない・向きは地図の軸でないので msg:5・msg:6 は数える（向きの字の違いは名前の点検の赤で止める）");
});
t("細い枝: 駅か駅:細かい状態ごとに数え、5番未満は細い・20番以上は太い・細い枝にいる番の割合", () => {
  const rows: MapRow[] = [];
  let k = 0;
  const add = (n: number, o: Partial<MapRow>) => { for (let i = 0; i < n; i++) rows.push(row({ source_key: `msg:${++k}`, turn_at: iso(T0 + k * M), ...o })); };
  add(20, { route_node: "proposing" }); add(4, { route_node: "proposing", route_substate: "proposing_detail_question" }); add(MAP_THIN_N, { route_node: "estimate" }); add(1, { route_node: "hearing", route_substate: "hearing_many_conditions" });
  const m = mapCheckOf(rows, null)!;
  assert.deepEqual(m.thin, { branches: 4, thin: 2, thick: 1, rows: 30, thinRows: 5, thickRows: 20 });
  const th = mapMetricRows(m).find((r) => r.metric === MAP_METRIC.thin)!;
  // 12/29（#1966 ③ の決め）: value・n・赤の欄は枝の正本（駅×場面・場面なしは駅だけの枝＝proposing 24・estimate 5・hearing 1）・前の段（駅×札）は sub に残す
  assert.deepEqual([th.value, th.n, th.detail.thin_rows_pct, th.detail.value_level], [33.3, 3, 3.3, SHAPE_SCENE]);
  const sub = th.detail.sub as Record<string, unknown>;
  assert.deepEqual([sub.level, sub.branches, sub.thin, sub.thin_rows_pct], [MAP_SUB_LEVEL, 4, 2, 16.7], "前の段の数は消さない");
  assert.deepEqual([th.detail.to_station, th.detail.record_fill], [{ branches: 0, rows: 0 }, null], "場面なしの駅だけの枝は駅へ束ねない（束ねる先が自分）・記録の無い日は null");
});
t("次の駅（その会話を除く）: 同じ会話だけが持つ枝は答えを漏らさない（その番だけ除くと甘い）", () => {
  // 会話1 が6番とも proposing:a→見積・ほかの5会話は細かい状態なしで→気に入った
  const s = [...Array.from({ length: 6 }, () => ({ conv: "c1", node: "proposing", fine: "proposing:a", y: "estimate" })), ...[2, 3, 4, 5, 6].map((i) => ({ conv: `c${i}`, node: "proposing", fine: null, y: "interested" }))];
  const h = nextHitOf(s, 1);
  assert.deepEqual([h.n, h.convs, h.fine, h.naive, h.overall], [11, 6, 0, 0, 0], "会話を除くと会話1 の枝は 0番＝駅へ戻り、駅も他の会話だけ（気に入った 5）で外れる");
  assert.deepEqual(h.loo, { fine: 6, naive: 6 }, "その番だけ除くと同じ会話の5番が残って当たる（甘い）");
  assert.equal(h.naiveIn, 6, "自分も入れた素朴な基準（同じ数は名の順＝estimate が先）");
  assert.deepEqual(h.paired, { n: 0, naive: 0, fine: 0 });
  assert.deepEqual(h.used, { fine: 0, node: 11, all: 0 });
});
t("その番だけ除く（loo）は自分の答えを1つ引く: 同じ数で割れた駅では、自分を引くと相手の答えになり当たらない", () => {
  const s = [..."abc"].map((c) => ({ conv: `a${c}`, node: "hearing", fine: null, y: "pickup" })).concat([..."abc"].map((c) => ({ conv: `b${c}`, node: "hearing", fine: null, y: "proposing" })));
  const h = nextHitOf(s, 1);
  assert.deepEqual([h.loo.naive, h.loo.fine], [0, 0], "自分を引かないと同じ数＝名の順で pickup が当たってしまう（甘い）");
  assert.equal(h.naiveIn, 3, "自分も入れると同じ数＝名の順で pickup");
});
t("次の駅（その会話を除く）: ほかの会話が同じ枝を持てば細かい段が当たり、素朴な基準を上回る・5番未満の段は戻す", () => {
  const s = [...[1, 2, 3, 4, 5, 6].map((i) => ({ conv: `c${i}`, node: "proposing", fine: "proposing:a", y: "estimate" })), ...[7, 8, 9, 10, 11, 12].map((i) => ({ conv: `c${i}`, node: "proposing", fine: null, y: "interested" }))];
  const h = nextHitOf(s, 2);
  assert.deepEqual([h.step, h.n, h.fine, h.naive, h.naiveIn], [2, 12, 6, 0, 6]);
  assert.deepEqual(h.paired, { n: 6, naive: 0, fine: 6 });
  assert.deepEqual(h.used, { fine: 6, node: 6, all: 0 });
  // 同じ枝が4会話だけ（その会話を除くと3番＜5）なら細かい段を使わずに戻す
  const few = nextHitOf([...s.slice(0, 4), ...s.slice(6)], 1);
  assert.equal(few.used.fine, 0); assert.equal(few.fine, few.naive, "戻した先は駅だけと同じ当たり");
  // 駅も5番未満なら全体へ（全体もその会話を除く）
  const tiny = nextHitOf([{ conv: "a", node: "hearing", fine: null, y: "pickup" }, { conv: "b", node: "hearing", fine: null, y: "pickup" }], 1);
  assert.deepEqual([tiny.used.all, tiny.fine, tiny.overall], [2, 2, 2]);
});
t("次の駅の行: 後の駅の位置で1手先・2手先を取り、後の駅の無い行は分母に入れない・申込以降は入れない", () => {
  const rows = [
    row({ source_key: "msg:1", turn_at: iso(T0), direction_detail: later("interested", "estimate") }),
    row({ source_key: "msg:2", turn_at: iso(T0 + H), direction_detail: later("interested") }),
    row({ source_key: "msg:3", turn_at: iso(T0 + 2 * H), direction_detail: { later: [] } }),
    row({ source_key: "msg:4", turn_at: iso(T0 + 3 * H), direction: "申込以降", route_node: null, direction_detail: later("applying") }),
  ];
  const m = mapCheckOf(rows, null)!;
  assert.deepEqual(m.next.map((h) => h.n), [2, 1]);
  const q = mapMetricRows(m);
  assert.ok(q.some((r) => r.metric === MAP_METRIC.next1) && q.some((r) => r.metric === MAP_METRIC.next2));
  assert.equal(mapMetricRows(mapCheckOf([row({ source_key: "msg:9", turn_at: iso(T0) })], null)!).some((r) => r.metric === MAP_METRIC.next1), false, "分母 0 の日は書かない");
});
// #1966 ④（統括役 12/28 5時台「下がる駅は外さない。代わりに毎朝の数に駅ごとの差（1つの段−駅だけ）を並べて見張る。strict も朝の数に並べる（#1964 の材料）」）
const sceneRows = (sc: (i: number) => string | null): MapRow[] => Array.from({ length: 24 }, (_, i) => row({
  source_key: `msg:s${i}`, conversation_id: cv(100 + i), turn_at: iso(T0 + i * H), route_node: i < 16 ? "proposing" : "hearing", route_substate: i % 3 ? null : "rent_check",
  scene: sc(i), direction_detail: later(i % 2 ? "interested" : "estimate", i % 4 < 2 ? "pickup" : "viewing_arrange"),
}));
/** #2098 ⑧: sceneRows と同じ形を1日1番にした表（後の駅は 0.1日後に分かる＝番 i の時に本番が読めた表は番 0〜i−2＝夜の作り直しの遅れ）。時刻そろえの数が 0 でない形 */
const laterD = (d: number, ...ns: string[]) => ({ later: ns.map((n) => ({ n, d, br: 0 })) });
const daySceneRows = (sc: (i: number) => string | null): MapRow[] => Array.from({ length: 24 }, (_, i) => row({
  source_key: `msg:d${i}`, conversation_id: cv(700 + i), turn_at: iso(T0 + i * D), route_node: i < 16 ? "proposing" : "hearing", route_substate: i % 3 ? null : "rent_check",
  scene: sc(i), direction_detail: laterD(0.1, i % 2 ? "interested" : "estimate", i % 4 < 2 ? "pickup" : "viewing_arrange"),
}));
t("1つの段の朝の数（#1966 ④）: 表の scene 列から駅×場面の鍵を作り、next と同じ番を ⓪-2 と同じ数え方（shapeDailyOf）で数える", () => {
  const rows = sceneRows((i) => (i % 2 ? "ack" : "price"));
  const m = mapCheckOf(rows, null)!;
  const want = (step: 0 | 1): ShapeSample[] => rows.map((r) => ({ conv: r.conversation_id, node: String(r.route_node), y: ((r.direction_detail as { later: Array<{ n: string }> }).later[step]).n, keys: { [SHAPE_SCENE]: `${r.route_node}:${r.scene}` } }));
  // #2098 ⑧: ⓪-2 と同じ数え方（その会話を除く）は参考（nextShapeLoo）・正は時刻そろえ（nextTime と同じ表・同じ番）
  assert.deepEqual(m.nextShapeLoo, [shapeDailyOf(want(0), SHAPE_SCENE), shapeDailyOf(want(1), SHAPE_SCENE)]);
  assert.deepEqual(m.nextShape, [shapeDailyTimeOf(m.nextTime[0], SHAPE_SCENE), shapeDailyTimeOf(m.nextTime[1], SHAPE_SCENE)]);
  assert.deepEqual([m.nextShape[0]!.n, m.nextShape[1]!.n, m.nextShapeLoo[0]!.n, m.nextShapeLoo[1]!.n], [m.next[0].n, m.next[1].n, m.next[0].n, m.next[1].n], "next と同じ番");
  assert.ok(m.nextShapeLoo[0]!.one.whole > m.nextShapeLoo[0]!.station, "場面で次の駅が分かれる番は1つの段が駅だけより当たる（古い数え・分けずに）");
  // 24番とも同じ日の昼〜夜＝本番はその日の番をまだ表に持っていない（切りは前の晩の作り直しが読んだ 01:50 の表）＝最初の晩と同じ＝全部当てられない番
  assert.deepEqual([m.nextShape[0]!.station, m.nextShape[0]!.one.split, m.nextShape[0]!.noPred, m.nextTime[0].used[SHAPE_SCENE].none], [0, 0, 24, 24], "表が空の番は外れに数える");
});
t("1つの段の朝の数（#1966 ④）: 場面の other・空は場面なし（同じ数）・場面は next（細かい状態の段）を動かさない・場面の無い日は差 0", () => {
  const withOther = mapCheckOf(sceneRows((i) => (i % 2 ? "ack" : "other")), null)!;
  const withNull = mapCheckOf(sceneRows((i) => (i % 2 ? "ack" : null)), null)!;
  const withBlank = mapCheckOf(sceneRows((i) => (i % 2 ? "ack" : "")), null)!;
  assert.deepEqual(withOther.nextShapeLoo, withNull.nextShapeLoo);
  assert.deepEqual(withBlank.nextShapeLoo, withNull.nextShapeLoo);
  const a = mapCheckOf(sceneRows((i) => (i % 2 ? "ack" : "price")), null)!, b = mapCheckOf(sceneRows(() => null), null)!;
  assert.deepEqual(a.next, b.next, "next は細かい状態の段のまま（場面で動かない）");
  const flat = (sc: (i: number) => string | null) => sceneRows(sc).map((r) => ({ ...r, route_substate: null }));
  const fa = mapCheckOf(flat((i) => (i % 2 ? "ack" : "price")), null)!, fb = mapCheckOf(flat(() => null), null)!;
  assert.deepEqual(fa.next, fb.next, "細かい状態の無い番でも next は場面で動かない（場面の段は shape だけ）");
  assert.ok(fa.nextShapeLoo[0]!.one.whole > fb.nextShapeLoo[0]!.one.whole, "場面は shape では効く");
  const none = b.nextShapeLoo[0]!;
  assert.deepEqual([none.gain, none.inflation, none.useLine, none.picked, none.down], [0, 0, false, 0, []]);
  assert.ok(Object.values(none.byNode).every((x) => x.diff === 0));
  // #2098 ⑧ 時刻そろえ（1日1番の表）: other・空は場面なしと同じ数・場面は駅×札と駅だけの当たりを動かさない・場面は1つの段では効く・場面の無い日は差 0
  const tOther = mapCheckOf(daySceneRows((i) => (i % 2 ? "ack" : "other")), null)!, tNull = mapCheckOf(daySceneRows((i) => (i % 2 ? "ack" : null)), null)!;
  assert.deepEqual(tOther.nextShape, tNull.nextShape);
  assert.deepEqual(tOther.nextTime, tNull.nextTime);
  const ta = mapCheckOf(daySceneRows((i) => (i % 2 ? "ack" : "price")), null)!, tb = mapCheckOf(daySceneRows(() => null), null)!;
  for (const s of [0, 1] as const) for (const l of [MAP_ALL_LEVEL, SHAPE_STATION, MAP_SUB_LEVEL]) assert.equal(ta.nextTime[s].hit[l], tb.nextTime[s].hit[l], `${s + 1}手先 ${l} は場面で動かない`);
  assert.ok(ta.nextShape[0]!.one.split > tb.nextShape[0]!.one.split, `場面は時刻そろえの1つの段でも効く（${ta.nextShape[0]!.one.split} 対 ${tb.nextShape[0]!.one.split}）`);
  const tNone = tb.nextShape[0]!;
  assert.deepEqual([tNone.gain, tNone.inflation, tNone.useLine, tNone.picked, tNone.down], [0, 0, false, 0, []]);
  assert.ok(Object.values(tNone.byNode).every((x) => x.diff === 0));
});
t("1つの段の朝の数（#1966 ④）: next1・next2 の detail.shape に並べる（読む段は 1手先 駅×場面・2手先 駅だけ）・行の名前は増えない・赤にしない", () => {
  // #2098 ⑧: shape は時刻そろえ（1日1番の表で数が 0 でない形）・⓪-2 と同じ数え方は detail.loo.shape（参考・同じ欄名）
  const m = mapCheckOf(daySceneRows((i) => (i % 2 ? "ack" : "price")), null)!;
  const q = mapMetricRows(m);
  const n1 = q.find((r) => r.metric === MAP_METRIC.next1)!, n2 = q.find((r) => r.metric === MAP_METRIC.next2)!;
  const s1 = n1.detail.shape as Record<string, unknown>, s2 = n2.detail.shape as Record<string, unknown>;
  const base = ["level", "read", "seeds", "folds", "picked", "n", "convs", "station", "one", "strict", "gain", "inflation", "use_line", "by_node", "down"];
  assert.deepEqual(Object.keys(s1), [...base, "cut", "lag", "no_pred"]);
  assert.deepEqual([s1.level, s1.read, s2.level, s2.read, s1.cut, s2.cut], [SHAPE_SCENE, SHAPE_SCENE, SHAPE_SCENE, SHAPE_STATION, MAP_TIME_CUT_V, MAP_TIME_CUT_V]);
  assert.deepEqual([s1.n, s2.n, s1.seeds, s1.folds, s1.picked, s1.inflation], [n1.n, n2.n, 0, 0, 0, 0], "時刻そろえは段を選ばない・組に分けない");
  const l1 = (n1.detail.loo as { shape: Record<string, unknown> }).shape;
  assert.deepEqual([Object.keys(l1), l1.seeds, l1.folds, l1.n], [base, 5, 10, n1.n], "古い数えの shape は ⓪-2 と同じ数え方（印なし）");
  assert.deepEqual(s1.by_node, m.nextShape[0]!.byNode);
  assert.deepEqual(s2.by_node, m.nextShape[1]!.byNode, "2手先の行には2手先の数");
  assert.notDeepEqual(s1.by_node, s2.by_node);
  assert.equal(s1.use_line, m.nextShape[0]!.useLine);
  assert.match(String(n1.detail.note), /shape＝1つの段（駅×場面・場面は表の scene 列）を同じ表・同じ番で数えた駅ごとの差と使う線.*loo＝その会話を除く古い数え.*（この手先で読む段は 駅×場面）$/);
  assert.match(String(n2.detail.note), /この手先で読む段は 駅だけ）$/);
  assert.deepEqual(q.map((r) => r.metric), mapMetricRows(mapCheckOf(daySceneRows(() => null), null)!).map((r) => r.metric), "行の名前は場面の有無で変わらない");
  // 赤にしない: shape を消しても赤の訳は同じ（下がる駅・使う線を通らない日も赤を足さない）
  const day = (xs: typeof q) => xs.map((r) => ({ ...r, day: "2026-12-28" }));
  const bad = q.map((r) => (r.metric === MAP_METRIC.next1 ? { ...r, detail: { ...r.detail, shape: { ...s1, use_line: false, down: ["proposing"], gain: -5 } } } : r));
  const bare = q.map((r) => { const { shape: _s, ...rest } = r.detail; return { ...r, detail: rest }; });
  assert.deepEqual(mapRedOf(day(bad), []).reasons, mapRedOf(day(bare), []).reasons);
  assert.ok(!/c0000/.test(JSON.stringify([s1, s2, n1.detail.loo, n2.detail.loo])), "会話の id を写さない（古い数えの欄も）");
});
t("配線（#1966 ④）: 朝の点検は scene を読む（今ある列・BACKDATA_COLS には入れない＝backdata:fill:scene を作らない）・1手先と2手先の1つの段の1行を出す", () => {
  const audit = readFileSync(join(__dirname, "..", "..", "audit-backdata-daily.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(/const cols = \["source_key", "conversation_id", "turn_at", "stage", "scene", /.test(audit), "朝の点検が scene を読む");
  assert.equal((BACKDATA_COLS as readonly string[]).includes("scene"), false, "埋めた列（BACKDATA_COLS）には入れない");
  assert.ok(/for \(const step of \[1, 2\] as const\) \{ const d = c\.map\?\.nextShape\[step - 1\]; if \(d\) console\.log\(shapeDailyLineOf\(d, step\)\); \}/.test(audit), "1手先・2手先の1行");
  assert.ok(audit.indexOf("shapeDailyLineOf(d, step)") < audit.indexOf("if (!WRITE)"), "dry でも出す（書く前に出す）");
  // #2098 ⑧: 古い数え（その会話を除く）の1つの段も参考に並べる（書く前に出す）
  assert.ok(audit.includes("const d = c.map?.nextShapeLoo[step - 1]; if (d) console.log(`参考 その会話を除く（旧・甘い）: ${shapeDailyLineOf(d, step)}`);"), "参考の古い数えの1行");
  assert.ok(audit.indexOf("nextShapeLoo[step - 1]") < audit.indexOf("if (!WRITE)"));
});
// ─── #1966 ③ 枝の正本（駅×場面）・札を場面に束ねる・記録で数え直す（A・統括役 12/28 7時台・detail に足すだけ＝value と赤は今のまま） ─────────────────
const canonRows = (): MapRow[] => {
  const xs: MapRow[] = [];
  let k = 0;
  const add = (n: number, o: Partial<MapRow>) => { for (let i = 0; i < n; i++) { xs.push(row({ source_key: `c:${k}`, conversation_id: cv(300 + k), turn_at: iso(T0 + k * M), ...o })); k++; } };
  add(5, { route_node: "proposing", scene: "ack" }); // proposing:ack 5（細い枝の線ちょうど＝細くない）
  add(2, { route_node: "proposing", scene: "cost" }); // proposing:cost 2（細い）
  add(3, { route_node: "proposing", scene: null }); // 場面なし＝駅だけの枝 proposing
  add(1, { route_node: "proposing", scene: "other" }); // other も場面なし（proposing 4＝細い）
  add(20, { route_node: "hearing", scene: "conditions" }); // 太い（太い枝の線ちょうど）
  add(2, { route_node: "hearing", scene: "ack", direction: MAP_AFTER_APPLY_DIRECTION }); // 申込以降は数えない
  add(1, { route_node: null, scene: "ack" }); // 駅なしは数えない
  add(1, { route_node: "ghost", scene: "ack" }); // 正本に無い駅は数えない
  return xs;
};
/** 記録の番（scene が undefined の時は欄そのものを作らない＝古い形の記録） */
const recTurn = (conv: string, ms: number, station: string | null, scene: string | null | undefined, o: Partial<MapTurn> = {}): MapTurn => ({ conv, at: iso(ms), scope: "in", station, ...(scene === undefined ? {} : { scene }), ...o });
const noSceneField = (ts: MapTurn[]): MapTurn[] => ts.map((x) => { const y = { ...x }; delete y.scene; return y; });
t("枝の正本（#1966 ③）: 表の駅×場面の枝（場面なし・other は駅だけの枝）・細い枝・太い枝・場面なしの数＝申込以降・駅なし・正本に無い駅は数えない・前の段の thin（駅:札）は場面で動かない・駅へ束ねるのは細い駅×場面の枝だけ", () => {
  const m = mapCheckOf(canonRows(), null)!;
  assert.deepEqual({ ...m.canon }, { branches: 4, thin: 2, thick: 1, rows: 31, thinRows: 6, thickRows: 20, noScene: 4, toStation: 1, toStationRows: 2, record: null }, "細い枝 2（proposing:cost 2・駅だけの proposing 4）のうち駅へ束ねるのは proposing:cost だけ");
  assert.equal(m.canon.rows, m.thin.rows, "数える番は thin と同じ");
  const flat = mapCheckOf(canonRows().map((r) => ({ ...r, scene: null })), null)!;
  assert.deepEqual(flat.thin, m.thin, "thin（駅:札）は場面で動かない");
  assert.deepEqual([flat.canon.branches, flat.canon.noScene, flat.canon.thin], [2, 31, 0], "場面の無い日は駅だけの枝");
  const blank = mapCheckOf(canonRows().map((r) => (r.scene === null ? { ...r, scene: "  " } : r)), null)!;
  assert.deepEqual(blank.canon, m.canon, "空白だけの場面も場面なし");
});
t("札を場面に束ねる（#1966 ③）: 札の話題＝番の場面・番に場面なし・場面に当たらない札・辞書に無い札（束ねない・名と数を出す＝静かに消さない）・置けない札のうち同じ話題・分かれ道に置ける札は置ける", () => {
  let k = 0;
  const r = (node: string | null, sub: string, scene: string | null, o: Partial<MapRow> = {}) => row({ source_key: `l:${k}`, conversation_id: cv(400 + k), turn_at: iso(T0 + k++ * M), route_node: node, route_substate: sub, scene, ...o });
  const rows = [
    r("proposing", "cost_over_budget", "cost"), // 同じ・置けない（見積の札）＝別の駅の同じ話題
    r("estimate", "cost_over_budget", "cost"), // 同じ・置ける
    r("estimate", "cost_too_cheap", "ack"), // 違う・置ける
    r("estimate", "proposing_liked_one", "ack"), // 場面に当たらない札・置けない
    r("estimate", "proposing_liked_one", null), // 場面に当たらない札・置けない・番に場面なし（null どうしを同じと数えない）
    r("proposing", "rent_check", "cost"), // 辞書に無い札（正本にも無い名）
    r("hearing", "hearing_many_conditions", null), // 番に場面なし
    r("viewing_arrange", "viewing_dates", "viewing"), // 同じ・置ける
    r("proposing", "viewing_dates", "viewing"), // 同じ・置けない
    r("proposing", "viewing_dates", "question"), // 違う・置けない
    r("hearing", "proposing_considering", "considering", { route_branch: "considering" }), // 分かれ道に置ける・同じ
    r("hearing", "cost_over_budget", "cost", { direction: MAP_AFTER_APPLY_DIRECTION }), // 申込以降は数えない
    r(null, "cost_over_budget", "cost"), // 駅なしは数えない
  ];
  const m = mapCheckOf(rows, null)!;
  assert.deepEqual(m.labelScene, { labeled: 11, agree: 5, noTurnScene: 2, none: 2, noneIds: { proposing_liked_one: 2 }, missing: 1, missingIds: { rent_check: 1 }, mismatch: 5, mismatchSame: 2 });
  assert.equal(m.labelScene.mismatch, m.mismatch.mismatch, "置けない札は subMismatch と同じ数");
  assert.equal(m.unknown.substate.rent_check, 1, "辞書に無い札は正本に無い名でも数える");
  const more = mapCheckOf([...rows, r("proposing", "new_topic_x", "cost"), r("proposing", "new_topic_x", "cost")], null)!;
  assert.deepEqual([more.labelScene.missing, more.labelScene.missingIds, more.labelScene.agree], [3, { rent_check: 1, new_topic_x: 2 }, 5], "辞書に無い札が増えても束ねない（agree に入らない）");
  const q = mapMetricRows(m), mm = q.find((x) => x.metric === MAP_METRIC.subMismatch)!;
  assert.deepEqual(mm.detail.label_scene, { labeled: 11, agree: 5, agree_pct: 45.5, no_turn_scene: 2, none: 2, none_ids: { proposing_liked_one: 2 }, missing: 1, missing_ids: { rent_check: 1 }, mismatch: 5, mismatch_same: 2, mismatch_same_pct: 40 });
});
t("記録で数え直す（#1966 ③）: 記録の対象の番（scope in・駅が正本）の駅×場面の枝・表の細い枝のうち記録で5番以上（filled）・記録でも細い枝の名と番（番の少ない順）・場面の欄の無い記録と記録の無い日は null", () => {
  const rows = canonRows();
  const c = "c0000300";
  const turns: MapTurn[] = [
    ...Array.from({ length: 5 }, (_, i) => recTurn(c, T0 + i * H, "proposing", "cost")), // 表で細い proposing:cost が記録で5番＝埋まる
    recTurn(c, T0 + 6 * H, "proposing", "ack"),
    recTurn(c, T0 + 7 * H, "hearing", null), recTurn(c, T0 + 8 * H, "hearing", null),
    ...Array.from({ length: 5 }, (_, i) => recTurn(c, T0 + (20 + i) * H, "hearing", "conditions")), // 表で太い枝は記録で5番以上でも埋まりに数えない
    recTurn(c, T0 + 9 * H, "proposing", "cost", { scope: "post_apply" }), // 申込以降は数えない
    recTurn(c, T0 + 10 * H, "ghost", "cost"), recTurn(c, T0 + 11 * H, null, "cost"), // 正本に無い駅・駅なしは数えない
  ];
  const m = mapCheckOf(rows, turns)!;
  assert.deepEqual(m.canon.record, { turns: 13, branches: 4, thin: 2, thinRows: 3, thick: 0, noScene: 2, filled: 1, filledRows: 2, toStationFilled: 1, toStationFilledRows: 2, thinList: [["proposing:ack", 1], ["hearing", 2]] });
  const old = mapCheckOf(rows, noSceneField(turns))!;
  assert.deepEqual([old.canon.record, old.nextShapeRecord], [null, null], "場面の欄の無い古い記録は数え直さない");
  assert.deepEqual(old.canon, { ...m.canon, record: null }, "表の数は記録の有無で変わらない");
  assert.deepEqual([mapCheckOf(rows, null)!.canon.record, mapCheckOf(rows, null)!.nextShapeRecord], [null, null], "記録の無い日");
  const many = Array.from({ length: MAP_CANON_THIN_LIST_MAX + 5 }, (_, i) => recTurn(c, T0 + i * M, "proposing", `s${String(i).padStart(2, "0")}`));
  const mr = mapCheckOf(rows, many)!.canon.record!;
  assert.deepEqual([mr.thin, mr.thinList.length, mr.thinList[0], mr.thinList[MAP_CANON_THIN_LIST_MAX - 1]], [MAP_CANON_THIN_LIST_MAX + 5, MAP_CANON_THIN_LIST_MAX, ["proposing:s00", 1], [`proposing:s${MAP_CANON_THIN_LIST_MAX - 1}`, 1]], "名と番は上限まで（同じ数は名の順）");
});
/** 記録の会話の番の並び（提案中→同じ駅→見積→分かれ道の番→内覧調整か見積の後→申込以降）。i で場面と行き先を変える＝組分けで当たりが動く */
const recSeq = (conv: string, t0: number, i: number): MapTurn[] => {
  const sc = i % 3 ? "cost" : "ack", nx = i % 4 === 1 ? "viewing_arrange" : "estimate";
  return [
    recTurn(conv, t0, "proposing", sc), recTurn(conv, t0 + H, "proposing", "ack"), recTurn(conv, t0 + 2 * H, nx, sc),
    recTurn(conv, t0 + 3 * H, nx, "considering", { branch: "considering" }), recTurn(conv, t0 + 4 * H, nx === "estimate" ? "viewing_arrange" : "viewed", "viewing"),
    recTurn(conv, t0 + 5 * H, "apply_prep", "apply", { scope: i % 2 ? "post_apply" : "in" }),
  ];
};
/** recSeq の後の駅を手で書いた物（laterStationsOf の決まり: 同じ駅は飛ばす・分かれ道の番は駅に数えない・申込以降の番で申込・2つまで） */
const recWant = (conv: string, i: number): [ShapeSample[], ShapeSample[]] => {
  const sc = i % 3 ? "cost" : "ack", nx = i % 4 === 1 ? "viewing_arrange" : "estimate", n4 = nx === "estimate" ? "viewing_arrange" : "viewed", post = i % 2 === 1;
  const last = post ? "applying" : "apply_prep";
  const s = (node: string, scene: string, y: string): ShapeSample => ({ conv, node, y, keys: { [SHAPE_SCENE]: `${node}:${scene}` } });
  const one = [s("proposing", sc, nx), s("proposing", "ack", nx), s(nx, sc, n4), s(nx, "considering", n4), s(n4, "viewing", last)];
  const two = [s("proposing", sc, n4), s("proposing", "ack", n4), s(nx, sc, last), s(nx, "considering", last)];
  return [one, two];
};
t("記録の番の1つの段（#1966 ③）: 後の駅は laterStationsOf（同じ駅を飛ばす・分かれ道の番は駅に数えない・申込以降の番で申込）・nextShape と同じ数え方（shapeDailyOf）・会話は表の id に引き直す（表に無い・頭8字が同じ別の会話がある会話は頭8字のまま）", () => {
  const N = 24;
  const fulls = Array.from({ length: N }, (_, i) => cv(600 + i));
  const rows: MapRow[] = fulls.slice(0, 20).map((id, i) => row({ source_key: `r:${i}`, conversation_id: id, turn_at: iso(T0 + i * D) }));
  // 頭8字が同じ別の会話（表に2つ）＝記録の会話 22 は頭8字のまま
  rows.push(row({ source_key: "r:twin", conversation_id: `${fulls[22].slice(0, 8)}-9999-9999-9999-999999999999`, turn_at: iso(T0) }), row({ source_key: "r:twin2", conversation_id: fulls[22], turn_at: iso(T0 + H) }));
  const turns = fulls.flatMap((id, i) => recSeq(id.slice(0, 8), T0 + i * D, i));
  const m = mapCheckOf(rows, turns)!;
  const convOf = (i: number) => (i < 20 ? fulls[i] : fulls[i].slice(0, 8));
  const want = fulls.map((_, i) => recWant(convOf(i), i));
  const w1 = want.flatMap((x) => x[0]), w2 = want.flatMap((x) => x[1]);
  // #2098 ⑧: 古い数え（その会話を除く）は stepsLoo・正の steps は記録の番の時刻と後の駅の d で時刻そろえ（会話は1日ずつ・番は5時間の内＝
  //   答えはその日の夜までに分かる＝番 i の会話の時に本番が読めたのは 2日前までの会話）。答えの分かった時刻はその日の内ならどこでも同じ数＝+0.3日で作る
  assert.deepEqual([m.nextShapeRecord!.stepsLoo, m.nextShapeRecord!.convs], [[shapeDailyOf(w1, SHAPE_SCENE), shapeDailyOf(w2, SHAPE_SCENE)], { full: 20, head8: 4 }]);
  const tw = (step: 0 | 1) => want.flatMap((x, i) => x[step].map((s, k) => ({ conv: s.conv, node: s.node, fine: null, scene: (s.keys?.[SHAPE_SCENE] as string | undefined) ?? null, y: s.y, atMs: T0 + i * D + k * H, yAt: T0 + i * D + k * H + 0.3 * D })));
  assert.deepEqual(m.nextShapeRecord!.steps, [shapeDailyTimeOf(nextHitTimeOf(tw(0), 1), SHAPE_SCENE), shapeDailyTimeOf(nextHitTimeOf(tw(1), 2), SHAPE_SCENE)]);
  assert.deepEqual([m.nextShapeRecord!.steps[0]!.cut, m.nextShapeRecord!.steps[0]!.n, m.nextShapeRecord!.steps[1]!.n], [MAP_TIME_CUT_V, w1.length, w2.length]);
  assert.ok(m.nextShapeRecord!.steps[0]!.noPred! >= 10 && m.nextShapeRecord!.steps[0]!.noPred! < w1.length, "最初の2日の会話は表が空（当てられない）・その後は当てる");
  // 引き直しが効いている（組分けが頭8字のままと違う＝この例では分けての数が動く）
  const head = (xs: ShapeSample[]) => xs.map((x) => ({ ...x, conv: x.conv.slice(0, 8) }));
  assert.notDeepEqual(shapeDailyOf(head(w1), SHAPE_SCENE), shapeDailyOf(w1, SHAPE_SCENE), "この例は組分けで数が動く（引き直しを外すと止まる）");
  assert.deepEqual([shapeDailyOf(head(w1), SHAPE_SCENE)!.one.whole, shapeDailyOf(head(w1), SHAPE_SCENE)!.station], [m.nextShapeRecord!.stepsLoo[0]!.one.whole, m.nextShapeRecord!.stepsLoo[0]!.station], "その会話を除く whole と駅だけは頭8字でも同じ");
  // 同じ会話の番は対象の外の番も後の駅に使う（申込以降の番を落とすと申込が数えられない）
  const inOnly = mapCheckOf(rows, turns.filter((x) => x.scope === "in"))!;
  assert.notDeepEqual(inOnly.nextShapeRecord!.stepsLoo[1], m.nextShapeRecord!.stepsLoo[1]);
  assert.notDeepEqual(inOnly.nextShapeRecord!.steps[1], m.nextShapeRecord!.steps[1], "時刻そろえでも同じ");
});
t("組分けは会話 id を全部使う（#1966 ③・統括役 12/28 7時台）: 表の番は頭8字が同じでも別の会話・頭8字に縮めると whole と駅だけは同じで組分け（分けて・strict）だけが変わりうる＝写しの比べの数とのずれ", () => {
  const rows = sceneRows((i) => (i % 2 ? "ack" : "price"));
  const twin = rows.map((r) => ({ ...r, source_key: `${r.source_key}t`, conversation_id: `${String(r.conversation_id).slice(0, 8)}-1111-1111-1111-111111111111` }));
  assert.equal(mapCheckOf([...rows, ...twin], null)!.nextShape[0]!.convs, 48, "頭8字が同じでも別の会話");
  assert.equal(mapCheckOf([...rows, ...twin].map((r) => ({ ...r, conversation_id: String(r.conversation_id).slice(0, 8) })), null)!.nextShape[0]!.convs, 24, "頭8字に縮めると混ざる");
  const a = mapCheckOf(rows, null)!, b = mapCheckOf(rows.map((r) => ({ ...r, conversation_id: String(r.conversation_id).slice(0, 8) })), null)!;
  for (const s of [0, 1] as const) assert.deepEqual([b.nextShape[s]!.one.whole, b.nextShape[s]!.station, b.nextShape[s]!.n, b.nextShape[s]!.convs], [a.nextShape[s]!.one.whole, a.nextShape[s]!.station, a.nextShape[s]!.n, a.nextShape[s]!.convs]);
  assert.ok(rows.some((r) => SHAPE_DAILY_SEEDS.some((sd) => shapeFoldOf(String(r.conversation_id), sd) !== shapeFoldOf(String(r.conversation_id).slice(0, 8), sd))), "組は会話 id の字で決まる（頭8字と全部で組が違う会話がある）");
});
t("③ の detail（#1966 ③）: 細い枝の行に canon・置けない札の行に label_scene・next1/next2 に shape_record を足すだけ＝value・n・赤は今のまま・行の名前は増えない・会話の id を写さない", () => {
  const rows = sceneRows((i) => (i % 2 ? "ack" : "price")).map((r, i) => ({ ...r, route_substate: i % 3 ? null : i % 2 ? "cost_over_budget" : "rent_check" }));
  const turns = rows.flatMap((r, i) => recSeq(String(r.conversation_id).slice(0, 8), Date.parse(String(r.turn_at)), i));
  const m = mapCheckOf(rows, turns)!, q = mapMetricRows(m);
  const plain = mapMetricRows(mapCheckOf(rows.map((r) => ({ ...r, scene: null })), noSceneField(turns))!);
  assert.deepEqual(q.map((r) => r.metric), plain.map((r) => r.metric), "行の名前は増えない");
  // 12/29（#1966 ③⑤ の決め）: thin と next1 の value は決めた段（駅×場面）＝場面で動く。ほかの行の value・n は今のまま・next2 は駅で読む＝場面で動かない
  const moves = new Set<string>([MAP_METRIC.thin, MAP_METRIC.next1]);
  assert.deepEqual(q.filter((r) => !moves.has(r.metric)).map((r) => [r.metric, r.value, r.n]), plain.filter((r) => !moves.has(r.metric)).map((r) => [r.metric, r.value, r.n]), "ほかの行の value・n は場面と記録の場面で動かない");
  const th = q.find((r) => r.metric === MAP_METRIC.thin)!, mm = q.find((r) => r.metric === MAP_METRIC.subMismatch)!, n1 = q.find((r) => r.metric === MAP_METRIC.next1)!, n2 = q.find((r) => r.metric === MAP_METRIC.next2)!;
  const cn = th.detail.canon as Record<string, unknown>;
  assert.deepEqual(Object.keys(cn), ["level", "branches", "thin", "thick", "rows", "thin_rows", "thin_rows_pct", "thick_rows", "no_scene", "record"]);
  assert.deepEqual(Object.keys(cn.record as object), ["turns", "branches", "thin", "thin_rows", "thin_rows_pct", "thick", "no_scene", "filled", "filled_rows", "thin_list"]);
  assert.deepEqual([cn.level, cn.branches, cn.thin, cn.rows], [SHAPE_SCENE, m.canon.branches, m.canon.thin, m.canon.rows]);
  assert.equal(th.value, Math.round((1000 * m.canon.thin) / m.canon.branches) / 10, "細い枝の value は枝の正本（駅×場面）");
  assert.deepEqual(th.detail.sub, plain.find((r) => r.metric === MAP_METRIC.thin)!.detail.sub, "前の段（駅×札）の数は場面で動かない");
  assert.ok(mm.detail.label_scene && (mm.detail.label_scene as { labeled: number }).labeled === m.labelScene.labeled);
  const sr1 = n1.detail.shape_record as Record<string, unknown>, sr2 = n2.detail.shape_record as Record<string, unknown>;
  assert.deepEqual(Object.keys(sr1), [...Object.keys(n1.detail.shape as object), "conv_ids"]);
  assert.deepEqual([sr1.n, sr2.n, sr1.read, sr2.read, sr1.conv_ids], [m.nextShapeRecord!.steps[0]!.n, m.nextShapeRecord!.steps[1]!.n, SHAPE_SCENE, SHAPE_STATION, { full: 24, head8: 0 }]);
  assert.equal(plain.find((r) => r.metric === MAP_METRIC.next1)!.detail.shape_record, null, "場面の欄の無い記録の日は null");
  assert.match(String(n1.detail.note), /shape_record＝同じ数え方を竹内さんの全部の記録の番で（#1966 ③/);
  // 赤にしない: 足した欄を消しても、悪い数に替えても赤の訳は同じ
  const day = (xs: typeof q) => xs.map((r) => ({ ...r, day: "2026-12-28" }));
  const strip = q.map((r) => { const { canon: _c, label_scene: _l, shape_record: _s, ...rest } = r.detail; return { ...r, detail: rest }; });
  const worse = q.map((r) => (r.metric === MAP_METRIC.thin ? { ...r, detail: { ...r.detail, canon: { ...cn, thin_rows_pct: 99, thin: 99 } } } : r.metric === MAP_METRIC.subMismatch ? { ...r, detail: { ...r.detail, label_scene: { missing: 50, mismatch: 99 } } } : r.metric === MAP_METRIC.next1 ? { ...r, detail: { ...r.detail, shape_record: { ...sr1, use_line: false, gain: -9, naive: 99 } } } : r));
  assert.deepEqual(mapRedOf(day(q), []).reasons, mapRedOf(day(strip), []).reasons);
  assert.deepEqual(mapRedOf(day(worse), []).reasons, mapRedOf(day(strip), []).reasons);
  const blob = JSON.stringify([cn, mm.detail.label_scene, sr1, sr2]);
  assert.ok(!/c0000/.test(blob), "会話の id を写さない");
});
t("③ の朝の行（#1966 ③）: 枝の正本・札を場面に束ねる・記録の番の1つの段（1手先・2手先）を出す・記録が無い日はそう書く・会話の id を写さない", () => {
  const rows = sceneRows((i) => (i % 2 ? "ack" : "price"));
  const turns = rows.flatMap((r, i) => recSeq(String(r.conversation_id).slice(0, 8), Date.parse(String(r.turn_at)), i));
  const ls = mapCanonLinesOf(mapCheckOf(rows, turns)!);
  assert.equal(ls.length, 4);
  assert.match(ls[0], /^地図の枝の正本（#1966 ③・駅×場面・表 24番）: 枝 \d+・細い枝 \d+（その番 [\d.]+%）・場面なし 0番／記録 \d+番で数え直すと 枝 \d+・細い枝 \d+（その番 [\d.]+%）・表の細い枝 \d+ のうち記録で5番以上 \d+（表の \d+番）／駅へ束ねた \d+（その番 \d+・5番未満の駅×場面の枝は駅で読む）・記録で埋まる \d+（表の \d+番）（thin の value と赤はこの段＝細い枝にいる番 20% を越えたら赤・#1966 ③ 12\/29 の決め）$/);
  assert.match(ls[1], /^札を場面に束ねる（#1966 ③・名前の辞書）: 札のある番 8・/);
  assert.match(ls[2], /^地図の先読みの1つの段（#1966 ③・記録の番・1手先・読むのは 駅×場面・\d+番・時刻そろえ time-cut@1）: 駅×場面 [\d.]+%・駅だけ [\d.]+%（上がり分 [-+\d.]+・使う線 (通る|通らない)・段は選ばない＝膨らみ 0・表が空で当てられない \d+番）.*（会話は表の id 24・頭8字のまま 0）$/);
  assert.match(ls[3], /^地図の先読みの1つの段（#1966 ③・記録の番・2手先・読むのは 駅だけ・/);
  assert.ok(!/c0000/.test(ls.join("\n")), "会話の id を写さない");
  const none = mapCanonLinesOf(mapCheckOf(rows, null)!);
  assert.equal(none.length, 2);
  assert.match(none[0], /／記録に場面の欄が無い日（数え直さない）／駅へ束ねた \d+（その番 \d+・5番未満の駅×場面の枝は駅で読む）・記録で埋まる -（thin の value と赤はこの段/);
});
t("配線（#1966 ③）: 朝の点検は記録の場面（欄が無い時は undefined のまま）と分かれ道を渡し、③ の行を書く前に出す（dry でも出る）", () => {
  const audit = readFileSync(join(__dirname, "..", "..", "audit-backdata-daily.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(/end: o\.end, scene: o\.scene, branch: o\.branch \?\? null, station: o\.station,/.test(audit), "記録の場面と分かれ道を渡す");
  assert.ok(/import \{ mapCanonLinesOf \} from "\.\/lib\/map-check";/.test(audit));
  assert.ok(/if \(c\.map\) for \(const line of mapCanonLinesOf\(c\.map\)\) console\.log\(line\);/.test(audit), "③ の行");
  const i = audit.indexOf("mapCanonLinesOf(c.map)");
  assert.ok(i > 0 && i < audit.indexOf("if (!WRITE)"), "書く前に出す");
});
t("申込に届いた割合: 終わった結末（成約・申込・失注・止まり）だけ・行ごとと回ごと（回の最後の行の結末）・枝は5番以上", () => {
  const c2 = cv(2);
  const rows = [
    row({ source_key: "msg:1", turn_at: iso(T0), route_node: "hearing", outcome_stage: "applied" }),
    row({ source_key: "msg:2", turn_at: iso(T0 + H), route_node: "proposing", outcome_stage: "applied" }),
    row({ source_key: "msg:3", turn_at: iso(T0 + 2 * H), route_node: "proposing", outcome_stage: "applied" }),
    row({ source_key: "msg:4", turn_at: iso(T0), conversation_id: c2, route_node: "proposing", outcome_stage: "lost" }),
    row({ source_key: "msg:5", turn_at: iso(T0), conversation_id: cv(3), route_node: "proposing", outcome_stage: "open" }), // 終わっていない
    row({ source_key: "msg:6", turn_at: iso(T0), conversation_id: cv(4), route_node: null, direction: "申込以降", outcome_stage: "won" }), // 対象外
  ];
  const m = mapCheckOf(rows, null)!;
  assert.deepEqual([m.reach.finished, m.reach.reached], [4, 3]);
  assert.deepEqual(m.reach.byNode.proposing, { rows: 3, reached: 2, eps: 2, epsReached: 1 });
  assert.deepEqual(m.reach.byNode.hearing, { rows: 1, reached: 1, eps: 1, epsReached: 1 });
  assert.equal(m.reach.byBranch.length, 0, "5番未満の枝は出さない");
  assert.deepEqual([...MAP_FINISHED].sort(), ["applied", "lost", "stalled", "won"]);
});
t("回の結末は時刻で最後の行の結末（最初の行・並びの順で取らない）", () => {
  const rows = [
    // 会話5: 先に止まり→後で申込（回の結末＝申込）
    row({ source_key: "msg:1", turn_at: iso(T0), conversation_id: cv(5), route_node: "proposing", outcome_stage: "stalled" }),
    row({ source_key: "msg:2", turn_at: iso(T0 + H), conversation_id: cv(5), route_node: "estimate", outcome_stage: "applied" }),
    // 会話6: 並びは後の行が先（回の結末＝時刻で最後の失注）
    row({ source_key: "msg:3", turn_at: iso(T0 + H), conversation_id: cv(6), route_node: "interested", outcome_stage: "lost" }),
    row({ source_key: "msg:4", turn_at: iso(T0), conversation_id: cv(6), route_node: "hearing", outcome_stage: "applied" }),
  ];
  const m = mapCheckOf(rows, null)!;
  assert.deepEqual([m.reach.finished, m.reach.reached], [4, 2], "行ごとは行の結末のまま");
  assert.deepEqual(m.reach.byNode.proposing, { rows: 1, reached: 0, eps: 1, epsReached: 1 }, "止まりの行でも回は申込に届いた");
  assert.deepEqual(m.reach.byNode.estimate, { rows: 1, reached: 1, eps: 1, epsReached: 1 });
  assert.deepEqual(m.reach.byNode.interested, { rows: 1, reached: 0, eps: 1, epsReached: 0 });
  assert.deepEqual(m.reach.byNode.hearing, { rows: 1, reached: 1, eps: 1, epsReached: 0 }, "並びで先の行の結末を回の結末にしない");
});

// ─── 記録の番との結び ─────────────────
const turn = (o: Partial<MapTurn> & { conv: string; at: string }): MapTurn => ({ scope: "in", station: "proposing", joined: "first", writerSrc: "device", ...o });
t("送信から離れた結び（#1996 から結びの正本で作りの上で 0・崩れた時の見張り）: 行の番が記録に無い行は7日の内の後の番に結ばない（当たらない行の no_turn_near）・境目 2分ちょうどは結ぶ・1ms 超えは結ばない・送信の時刻の無い行だけお客様の通で結ぶ（no_send_at）", () => {
  const c = cv(1).slice(0, 8);
  const rows = [
    row({ source_key: "msg:1", turn_at: iso(T0), outcome: { at: iso(T0 + 5 * M) } }), // 記録の番（T0+5分）と同じ
    row({ source_key: "msg:2", turn_at: iso(T0 + D), outcome: { at: iso(T0 + D + 3 * M) } }), // 記録の番は T0+D+3分+2分ちょうど
    row({ source_key: "msg:3", turn_at: iso(T0 + 2 * D), outcome: { at: iso(T0 + 2 * D + M) } }), // 自分の番が無い＝3日目の番（1,449分後）には結ばない（#1996 の前の2段は離れた結びにした）
    row({ source_key: "msg:4", turn_at: iso(T0 + 3 * D + 15 * M) }), // 送信の時刻なし（お客様の通から: 3日目の2つ目の番に結ぶ）
  ];
  const turns = [turn({ conv: c, at: iso(T0 + 5 * M) }), turn({ conv: c, at: iso(T0 + D + 5 * M) }), turn({ conv: c, at: iso(T0 + 3 * D + 10 * M) }), turn({ conv: c, at: iso(T0 + 3 * D + 20 * M) })];
  const m = mapCheckOf(rows, turns)!;
  assert.deepEqual(m.far, { linked: 3, far: 0, noSendAt: 1, maxGapMin: 2 });
  assert.deepEqual(m.unmatched, { rows: 4, unmatched: 1, noConv: 0, noSendAt: 0, noTurnNear: 1, collision: 0, late: 0, fallback: 1 }, "自分の番が無い行は当たらない行（表にあると数えない）");
  const edge = mapCheckOf([row({ source_key: "msg:1", turn_at: iso(T0), outcome: { at: iso(T0 + 2 * M + 1) } })], [turn({ conv: c, at: iso(T0) })])!;
  assert.deepEqual([edge.far!.linked, edge.far!.far, edge.unmatched!.noTurnNear], [0, 0, 1], "2分を 1ms 超えると結ばない（離れた結びにしない）");
  const edge0 = mapCheckOf([row({ source_key: "msg:1", turn_at: iso(T0), outcome: { at: iso(T0 + 2 * M) } })], [turn({ conv: c, at: iso(T0) })])!;
  assert.deepEqual([edge0.far!.linked, edge0.far!.far, edge0.far!.maxGapMin], [1, 0, 2], "2分ちょうどは結ぶ（fill の守り turnNearSendOf と同じ境目）");
});
t("記録の番に当たらない行（結びの正本 tableTurnLinksOf の訳・#1996）: 遅い返事は送信の時刻 ±2分の番に結ぶ（late）・7日の窓は広げない・会話が記録に無い・送信 ±2分に番が無い・送信の番を送信により近い別の行に取られた", () => {
  const c = cv(1).slice(0, 8);
  const rows = [
    row({ source_key: "msg:1", turn_at: iso(T0), outcome: { at: iso(T0 + 8 * D) } }), // お客様の通から8日後の返事＝送信の時刻（30秒後の番）に結ぶ＝late（#1966 の 18行の型）
    row({ source_key: "msg:2", turn_at: iso(T0 + 10 * D), conversation_id: cv(9), outcome: { at: iso(T0 + 10 * D) } }), // 会話が記録に無い
    row({ source_key: "msg:3", turn_at: iso(T0 + 20 * D), outcome: { at: iso(T0 + 20 * D + M) } }), // 送信 ±2分に番が無い（39分後の番は msg:4 の番・#1996 の前はお客様の通で後の行に取られた扱い）
    row({ source_key: "msg:4", turn_at: iso(T0 + 20 * D + 30 * M), outcome: { at: iso(T0 + 20 * D + 40 * M) } }),
    row({ source_key: "msg:5", turn_at: iso(T0 + 30 * D), outcome: { at: iso(T0 + 39 * D) } }), // 7日の外・送信の時刻にも番が無い（15日後の番には結ばない＝窓を広げない）
    row({ source_key: "msg:6", turn_at: iso(T0 + 50 * D), outcome: { at: iso(T0 + 60 * D + M) } }), // 送信 ±2分の番は、送信により近い msg:7 が取る＝collision
    row({ source_key: "msg:7", turn_at: iso(T0 + 60 * D - H), outcome: { at: iso(T0 + 60 * D) } }),
  ];
  const turns = [turn({ conv: c, at: iso(T0 + 8 * D + 30_000) }), turn({ conv: c, at: iso(T0 + 20 * D + 40 * M) }), turn({ conv: c, at: iso(T0 + 45 * D) }), turn({ conv: c, at: iso(T0 + 60 * D) })];
  const m = mapCheckOf(rows, turns)!;
  assert.deepEqual(m.unmatched, { rows: 7, unmatched: 4, noConv: 1, noSendAt: 0, noTurnNear: 2, collision: 1, late: 1, fallback: 0 });
  assert.deepEqual([m.far!.linked, m.far!.far], [3, 0], "送信の時刻で結んだ行は離れた結びにならない");
  const q = mapMetricRows(m);
  const u = q.find((r) => r.metric === MAP_METRIC.unmatched)!;
  assert.deepEqual([u.value, u.n, u.detail.no_conv, u.detail.no_send_at, u.detail.no_turn_near, u.detail.collision, u.detail.late, u.detail.fallback, u.detail.send_max_min], [4, 7, 1, 0, 2, 1, 1, 0, 2]);
  for (const k of ["outside", "late_reply", "by_send", "by_send_outside", "by_send_collision"]) assert.equal(k in u.detail, false, `消した欄 ${k} を出さない`);
  assert.ok(String(u.detail.note).endsWith("前の日より増えたら赤"), "赤の線の文は今のまま");
  // 送信の時刻（outcome.at）が無い行は、お客様の通から7日の内の番だけ（8日後の番には結ばない）
  const noSend = mapCheckOf([row({ source_key: "msg:1", turn_at: iso(T0) })], [turn({ conv: c, at: iso(T0 + 8 * D) })])!;
  assert.deepEqual([noSend.unmatched!.unmatched, noSend.unmatched!.noSendAt, noSend.unmatched!.late, noSend.unmatched!.fallback], [1, 1, 0, 0]);
  const noSend7 = mapCheckOf([row({ source_key: "msg:1", turn_at: iso(T0) })], [turn({ conv: c, at: iso(T0 + 7 * D - M) })])!;
  assert.deepEqual([noSend7.unmatched!.unmatched, noSend7.unmatched!.fallback, noSend7.far!.noSendAt, noSend7.far!.far], [0, 1, 1, 0]);
});
t("ゴールの手前: 表の内覧後・申込準備の対象の番と、記録の同じ駅の番（申込の前）のうち表に無い番を形ごとに・表の最初より前", () => {
  const c = cv(1).slice(0, 8);
  const rows = [
    row({ source_key: "msg:1", turn_at: iso(T0 + D), route_node: "viewed", outcome: { at: iso(T0 + D + M) } }),
    row({ source_key: "msg:2", turn_at: iso(T0 + 2 * D), route_node: "apply_prep", conversation_id: cv(2) }),
    row({ source_key: "msg:3", turn_at: iso(T0 + 3 * D), route_node: "viewed", direction: "申込以降" }), // 対象外
  ];
  const turns = [
    turn({ conv: c, at: iso(T0 + D + M), station: "viewed" }), // 表にある
    turn({ conv: c, at: iso(T0 + 5 * D), station: "viewed", writerSrc: "style" }), // 表に無い・書き手が確かでない
    turn({ conv: c, at: iso(T0 + 6 * D), station: "apply_prep", joined: "followup" }), // 表に無い・追客
    turn({ conv: c, at: iso(T0 - D), station: "viewed" }), // 表の最初より前
    turn({ conv: c, at: iso(T0 + 3 * D + M), station: "applying", scope: "post_apply" }), // msg:3 の番（申込以降）
    turn({ conv: c, at: iso(T0 + 7 * D), station: "viewed", scope: "post_apply" }), // 申込以降は数えない
  ];
  const m = mapCheckOf(rows, turns, { kindOf: flowKindOf })!;
  assert.deepEqual([m.goalFront.rows, m.goalFront.convs, m.goalFront.byNode], [2, 2, { viewed: 1, apply_prep: 1 }]);
  assert.deepEqual(m.goalFront.record, { total: 4, inScope: 4, between: 0, byNode: { viewed: 3, apply_prep: 1 }, inTable: 1, missing: 3, byKind: { writer_unsure: 1, followup: 1, buildable: 1 }, privacy: 0, ruleOut: 2, label: 0, buildMiss: 0, beforeTable: 1 });
  assert.equal(m.flow, null, "流れの線の印の無い記録は flow を出さない（今まで通り）");
  const nokind = mapCheckOf(rows, turns)!;
  assert.deepEqual(nokind.goalFront.record?.byKind, { unknown: 3 }, "形の読みを渡さない時は unknown");
  assert.deepEqual([nokind.goalFront.record?.ruleOut, nokind.goalFront.record?.buildMiss], [0, 2], "形が分からない番は作り漏れの側（表の最初より前は除く）");
});
t("ゴールの手前（#1966 ⓪-4）: 流れの線で申込の前と分かった番（between）はゴールの手前の駅だけ記録に足す・申込の後（after）とほかの駅の番は足さない・表に無い between は伏せの線の形（赤にしない）", () => {
  const c = cv(1).slice(0, 8), c2 = cv(2).slice(0, 8);
  const rows = [
    row({ source_key: "msg:1", turn_at: iso(T0), route_node: "viewing_scheduled" }),
    row({ source_key: "msg:2", turn_at: iso(T0 + 2 * D), route_node: null, direction: "申込以降" }), // 流れの線の番の行（伏せの線のまま・駅なし）
  ];
  const turns = [
    turn({ conv: c, at: iso(T0 + M), station: "viewing_scheduled" }), // msg:1 の番
    turn({ conv: c, at: iso(T0 + 2 * D + M), station: "viewed", scope: "post_apply", flowMark: FLOW_LINE_BETWEEN }), // msg:2 の番＝表にある between
    turn({ conv: c, at: iso(T0 + 3 * D), station: "apply_prep", scope: "post_apply", flowMark: FLOW_LINE_BETWEEN }), // 表に無い between（申込の書類の門）
    turn({ conv: c, at: iso(T0 + 3 * D + H), station: "apply_prep", scope: "post_apply", flowMark: FLOW_LINE_BETWEEN, writerSrc: "style" }), // 書き手が確かでなくても伏せの線の形
    turn({ conv: c, at: iso(T0 + 4 * D), station: "estimate", scope: "post_apply", flowMark: FLOW_LINE_BETWEEN }), // ほかの駅＝足さない
    turn({ conv: c, at: iso(T0 + 4 * D + H), station: null, scope: "post_apply", flowMark: FLOW_LINE_BETWEEN }), // 画像だけ等で駅なし＝足さない
    turn({ conv: c, at: iso(T0 + 5 * D), station: "applying", scope: "post_apply", flowMark: FLOW_LINE_AFTER }), // 申込の後＝埋めない
    turn({ conv: c2, at: iso(T0 + 5 * D), station: "won", scope: "post_apply", flowMark: FLOW_LINE_AFTER }), // 成約の後＝埋めない
    turn({ conv: c2, at: iso(T0 + 6 * D), station: "viewed", scope: "post_apply", flowMark: "Between" }), // 字の違う印＝足さない
    turn({ conv: c2, at: iso(T0 + 6 * D + H), station: "viewed", scope: "post_apply" }), // 印なし（流れの線 off）＝足さない
    turn({ conv: c2, at: iso(T0 + 7 * D), station: "apply_prep", scope: "in", writerSrc: "style" }), // 伏せの線の中・表に無い・決まりで外す（書き手が確かでない）
    turn({ conv: c2, at: iso(T0 + 7 * D + H), station: "viewed", scope: "in" }), // 伏せの線の中・表に無い・作り漏れ
  ];
  const m = mapCheckOf(rows, turns, { kindOf: flowKindOf })!;
  assert.deepEqual(m.goalFront.record, { total: 5, inScope: 2, between: 3, byNode: { viewed: 2, apply_prep: 3 }, inTable: 1, missing: 4, byKind: { [MAP_PRIVACY_KIND]: 2, writer_unsure: 1, buildable: 1 }, privacy: 2, ruleOut: 1, label: 0, buildMiss: 1, beforeTable: 0 });
  assert.deepEqual(m.flow, { between: 5, atGoalFront: 3, elsewhere: { estimate: 1, "(駅なし)": 1 }, after: 2 });
  assert.deepEqual([m.goalFront.rows, m.afterApply], [0, 1], "表の行の数え（伏せの線の向き）は変えない");
  const gf = mapMetricRows(m).find((r) => r.metric === MAP_METRIC.goalFront)!;
  assert.deepEqual([gf.value, gf.n], [0, 5]);
  assert.deepEqual(gf.detail.record, { total: 5, in_scope: 2, between: 3, by_node: { viewed: 2, apply_prep: 3 }, in_table: 1, missing: 4, by_kind: { [MAP_PRIVACY_KIND]: 2, writer_unsure: 1, buildable: 1 }, privacy: 2, rule_out: 1, label: 0, build_miss: 1, before_table: 0 });
  assert.deepEqual(gf.detail.flow, { between: 5, at_goal_front: 3, elsewhere: { estimate: 1, "(駅なし)": 1 }, after: 2 });
  // 赤: 作れるのに表に無い番だけ（伏せの線 2・決まりで外す 1 は数だけ）
  const red = mapRedOf([{ ...gf, day: "2026-12-28" }], []); // 朝の行は日を足して読む（BackdataMetricRow）
  assert.equal(red.reasons.length, 1);
  assert.match(red.reasons[0], /竹内さんの番 5 のうち作れるのに表に無い番 1（決まりで外す 1・伏せの線 2・流れの線の番 3）/);
  // 作り漏れが無ければ、伏せの線の番が何番あっても赤にしない
  const noMiss = mapCheckOf(rows, turns.slice(0, -1), { kindOf: flowKindOf })!;
  assert.equal(noMiss.goalFront.record?.buildMiss, 0);
  assert.equal(mapRedOf(mapMetricRows(noMiss).filter((r) => r.metric === MAP_METRIC.goalFront).map((r) => ({ ...r, day: "2026-12-28" })), []).red, false, "伏せの線・決まりで外す番だけなら緑");
});
t("ゴールの手前（#1966 ⓪-4 印）: 作り手の申込の書類の門の番は決まりで外す・送信の書き手の札の穴は数だけ（作り漏れにしない・赤にしない）", () => {
  const c = cv(1).slice(0, 8);
  const rows = [row({ source_key: "msg:1", turn_at: iso(T0), route_node: "viewed" })];
  const turns = [
    turn({ conv: c, at: iso(T0 + M), station: "viewed" }), // 表にある
    turn({ conv: c, at: iso(T0 + D), station: "viewed", docsGate: true }), // 書類の門＝決まりで外す
    turn({ conv: c, at: iso(T0 + 2 * D), station: "apply_prep", writerLabel: "missing" }), // 札の抜け＝数だけ
    turn({ conv: c, at: iso(T0 + 3 * D), station: "apply_prep", writerLabel: "other" }), // 札の食い違い＝数だけ
    turn({ conv: c, at: iso(T0 + 4 * D), station: "viewed", docsGate: false, writerLabel: "sure" }), // 作り漏れ（赤）
  ];
  const m = mapCheckOf(rows, turns, { kindOf: flowKindOf })!;
  assert.deepEqual(m.goalFront.record, { total: 5, inScope: 5, between: 0, byNode: { viewed: 3, apply_prep: 2 }, inTable: 1, missing: 4, byKind: { docs_gate: 1, writer_label_missing: 1, writer_label_other: 1, buildable: 1 }, privacy: 0, ruleOut: 1, label: 2, buildMiss: 1, beforeTable: 0 });
  const gf = mapMetricRows(m).find((r) => r.metric === MAP_METRIC.goalFront)!;
  assert.equal((gf.detail.record as Record<string, unknown>).label, 2, "朝の行に札の穴の数");
  assert.match(mapRedOf([{ ...gf, day: "2026-12-28" }], []).reasons.join(), /作れるのに表に無い番 1（決まりで外す 1・伏せの線 0・流れの線の番 0）/);
  const noMiss = mapCheckOf(rows, turns.slice(0, -1), { kindOf: flowKindOf })!;
  assert.deepEqual([noMiss.goalFront.record?.label, noMiss.goalFront.record?.buildMiss], [2, 0]);
  assert.equal(mapRedOf(mapMetricRows(noMiss).filter((r) => r.metric === MAP_METRIC.goalFront).map((r) => ({ ...r, day: "2026-12-28" })), []).red, false, "札の穴と書類の門だけなら緑（数は朝の行に出る）");
});
t("ゴールの手前（#1975 印）: 会話の表に行が無い番・作り手の窓の外の番は決まりで外す（作り漏れにしない・赤にしない）", () => {
  const c = cv(1).slice(0, 8);
  const rows = [row({ source_key: "msg:1", turn_at: iso(T0), route_node: "viewed" })];
  const turns = [
    turn({ conv: c, at: iso(T0 + M), station: "viewed" }), // 表にある
    turn({ conv: c, at: iso(T0 + D), station: "viewed", convRow: false }), // 会話の表に行が無い＝決まりで外す
    turn({ conv: c, at: iso(T0 + 2 * D), station: "apply_prep", windowOut: true }), // 作り手の窓の外＝決まりで外す
    turn({ conv: c, at: iso(T0 + 3 * D), station: "apply_prep", convRow: true, windowOut: false }), // 作り漏れ（赤）
  ];
  const m = mapCheckOf(rows, turns, { kindOf: flowKindOf })!;
  assert.deepEqual([m.goalFront.record?.byKind, m.goalFront.record?.ruleOut, m.goalFront.record?.buildMiss, m.goalFront.record?.label], [{ no_conv: 1, window_out: 1, buildable: 1 }, 2, 1, 0]);
  const ok = mapCheckOf(rows, turns.slice(0, -1), { kindOf: flowKindOf })!;
  assert.deepEqual([ok.goalFront.record?.ruleOut, ok.goalFront.record?.buildMiss], [2, 0]);
  assert.equal(mapRedOf(mapMetricRows(ok).filter((r) => r.metric === MAP_METRIC.goalFront).map((r) => ({ ...r, day: "2026-12-28" })), []).red, false, "決まりで外す番だけなら緑");
});
t("ゴールの手前（#1966 ⓪-4）: 番の分けは書き手の印の名を使う・申込の後の番は印 after の駅（申込中・成約）＝ゴールの手前に入らない・決まりで外す形は flowKindOf の名", () => {
  assert.equal(FLOW_LINE_BETWEEN, flowLinePlaceOf("post_apply", "pre_apply").mark);
  assert.equal(FLOW_LINE_AFTER, flowLinePlaceOf("post_apply", "applied").mark);
  assert.equal(FLOW_LINE_AFTER, flowLinePlaceOf("post_apply", "won").mark);
  for (const st of [flowLinePlaceOf("post_apply", "applied").station, flowLinePlaceOf("post_apply", "won").station]) {
    assert.ok(st && !MAP_GOAL_FRONT.includes(st), "申込の後の駅はゴールの手前でない");
    assert.equal(goalFrontSideOf({ scope: "post_apply", station: st, flowMark: FLOW_LINE_AFTER }), null);
  }
  assert.equal(goalFrontSideOf({ scope: "post_apply", station: "apply_prep", flowMark: FLOW_LINE_AFTER }), null, "印 after はゴールの手前の駅でも数えない");
  assert.equal(goalFrontSideOf({ scope: "in", station: "apply_prep", flowMark: null }), "in");
  assert.equal(goalFrontSideOf({ scope: "post_apply", station: "viewed", flowMark: FLOW_LINE_BETWEEN }), "between");
  assert.equal(goalFrontSideOf({ scope: "post_apply", station: "viewed", flowMark: null }), null, "流れの線 off の記録は今まで通り");
  assert.equal(goalFrontSideOf({ scope: "timed_greeting", station: "viewed", flowMark: undefined }), null);
  assert.equal(goalFrontSideOf({ scope: "in", station: "viewing_scheduled", flowMark: null }), null);
  const kinds = ["writer_unsure", "followup", "after_other"].map((k) => flowKindOf({ joined: k === "writer_unsure" ? "first" : k, writerSrc: k === "writer_unsure" ? "style" : "device" }));
  kinds.push(flowKindOf({ joined: "first", writerSrc: "device", docsGate: true })); // #1966 ⓪-4 印: 作り手の申込の書類の門
  kinds.push(flowKindOf({ joined: "first", writerSrc: "device", convRow: false }), flowKindOf({ joined: "first", writerSrc: "device", windowOut: true })); // #1975 印: 会話の表に行が無い・作り手の窓の外
  assert.deepEqual(kinds, [...MAP_RULE_OUT_KINDS], "決まりで外す形の名は flowKindOf と同じ");
  assert.deepEqual([flowKindOf({ joined: "first", writerSrc: "device", writerLabel: "missing" }), flowKindOf({ joined: "first", writerSrc: "device", writerLabel: "other" })], [...MAP_LABEL_KINDS], "札の穴の形の名も flowKindOf と同じ");
  assert.ok(!MAP_RULE_OUT_KINDS.some((k) => MAP_LABEL_KINDS.includes(k)) && !MAP_LABEL_KINDS.includes("buildable") && !MAP_RULE_OUT_KINDS.includes("buildable"), "札の穴は決まりで外す形でも作れる形でもない");
  assert.equal(flowKindOf({ joined: "first", writerSrc: "device" }), "buildable", "作れる形は決まりで外す形に入らない");
  assert.ok(!MAP_RULE_OUT_KINDS.includes(MAP_PRIVACY_KIND));
  // 朝の点検は記録の番の印を map-check に渡す（落とすと流れの線の番が静かに数えられない）
  const audit = readFileSync(join(__dirname, "..", "..", "audit-backdata-daily.ts"), "utf8");
  assert.ok(/station: o\.station, flowMark: o\.flowMark \?\? null, docsGate: o\.docsGate \?\? null, writerLabel: o\.writerLabel \?\? null, convRow: o\.convRow \?\? null, windowOut: o\.windowOut \?\? null \}/.test(audit), "朝の点検が流れの線の印を渡す");
});
t("記録の無い日: 記録の要る行（送信から離れた結び・当たらない行）を書かず、ゴールの手前の分母は 0・記録の駅の数は null", () => {
  const m = mapCheckOf([row({ source_key: "msg:1", turn_at: iso(T0), route_node: "viewed" })], null)!;
  const q = mapMetricRows(m);
  assert.equal(q.some((r) => r.metric === MAP_METRIC.farMatch || r.metric === MAP_METRIC.unmatched), false);
  const gf = q.find((r) => r.metric === MAP_METRIC.goalFront)!;
  assert.deepEqual([gf.value, gf.n, gf.detail.record], [1, 0, null]);
  assert.equal(q.find((r) => r.metric === MAP_METRIC.noNode)!.detail.record_has_station, null);
  assert.equal(mapCheckOf([], null), null, "表が空の日は数えない");
});
t("駅の無い行のうち、結んだ記録の番に駅がある行（写しを作り直せば入る）", () => {
  const c = cv(1).slice(0, 8);
  const rows = [row({ source_key: "msg:1", turn_at: iso(T0), route_node: null, direction: null }), row({ source_key: "msg:2", turn_at: iso(T0 + D), route_node: null, direction: null })];
  const m = mapCheckOf(rows, [turn({ conv: c, at: iso(T0 + M), station: "pickup" }), turn({ conv: c, at: iso(T0 + D + M), station: null })])!;
  assert.equal(m.noNode.recordHasStation, 1);
});
t("行の名前は1つずつ・全部 backdata:map:*・版と線を持つ・本文や会話の id を写さない", () => {
  const c = cv(1).slice(0, 8);
  const rows = [row({ source_key: "msg:secret-1", turn_at: iso(T0), direction_detail: later("interested", "estimate"), outcome: { at: iso(T0) } })];
  const q = mapMetricRows(mapCheckOf(rows, [turn({ conv: c, at: iso(T0) })])!);
  const names = q.map((r) => r.metric);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.every((n) => n.startsWith("backdata:map:")));
  assert.deepEqual(names, Object.values(MAP_METRIC), "記録のある日は 12行（並びも名の表と同じ）");
  assert.ok(q.every((r) => r.detail.version === "map-check@3") && MAP_CHECK_VERSION === "map-check@3", "12/29 #1966 ③⑤ で @2・01/01 #2098 ⑧ で next1・next2 の数を時刻そろえに替えた＝版を上げる");
  const js = JSON.stringify(q);
  assert.ok(!js.includes("secret") && !js.includes(cv(1)), "鍵・会話の id は写さない");
});

// ─── 赤の線 ─────────────────
const R = (metric: string, value: number, n: number, detail: Record<string, unknown> = {}, day = "2026-12-28"): BackdataMetricRow => ({ day, metric, value, n, detail });
/** map-check@2 の次の駅の行の印（value の段・読む段・素朴な基準の段） */
const nxD = (naive: unknown, read: string, value_level: string = read) => ({ naive, value_level, read, naive_level: SHAPE_STATION });
const greenRows = (): BackdataMetricRow[] => [
  R(MAP_METRIC.noNode, 2, 1290, { no_node: 26 }), R(MAP_METRIC.noSub, 20, 1178, { no_sub: 235 }), R(MAP_METRIC.subMismatch, 10, 808, { mismatch: 81 }),
  R(MAP_METRIC.nodesNoSub, 0, 12, { todo: [] }), R(MAP_METRIC.unknownNames, 0, 1578), R(MAP_METRIC.thin, 37, 73, { value_level: SHAPE_SCENE, rows: 1194, thin_rows: 238, thin_rows_pct: 20, thin_n: 5, to_station: { branches: 27, rows: 73 }, record_fill: { branches: 10, rows: 31 } }),
  R(MAP_METRIC.goalFront, 25, 25, { record: { total: 25, in_table: 25, missing: 0 } }), R(MAP_METRIC.next1, 40.7, 939, nxD(36.2, SHAPE_SCENE)), R(MAP_METRIC.next2, 30.2, 595, nxD(30.1, SHAPE_STATION)),
  R(MAP_METRIC.reach, 50.3, 937), R(MAP_METRIC.farMatch, 0, 1560), R(MAP_METRIC.unmatched, 18, 1578),
];
const swap = (k: string, f: (r: BackdataMetricRow) => BackdataMetricRow) => greenRows().map((r) => (r.metric === k ? f(r) : r));
t("赤の線の境目: 線ちょうどは緑・越えたら赤（駅なし 2%・細かい状態なし 20%・置けない 10%・細い枝の番 20%）", () => {
  assert.deepEqual(mapRedOf(greenRows(), []), { red: false, reasons: [], rows: 12, byGroup: { build: [], foresight: [] } });
  const cases: Array<[string, (r: BackdataMetricRow) => BackdataMetricRow, RegExp]> = [
    [MAP_METRIC.noNode, (r) => ({ ...r, value: 2.1 }), /駅の無い番 2\.1%.*線 2%/],
    [MAP_METRIC.noSub, (r) => ({ ...r, value: 20.1 }), /細かい状態の無い番 20\.1%.*線 20%/],
    [MAP_METRIC.subMismatch, (r) => ({ ...r, value: 10.1 }), /置けない状態 10\.1%.*線 10%/],
    [MAP_METRIC.thin, (r) => ({ ...r, detail: { ...r.detail, thin_rows_pct: 20.1 } }), /細い枝（駅×場面・5番未満）にいる番 20\.1%/],
  ];
  for (const [k, f, re] of cases) { const x = mapRedOf(swap(k, f), []); assert.equal(x.red, true, k); assert.equal(x.reasons.length, 1, k); assert.match(x.reasons[0], re); }
  assert.deepEqual([MAP_RED_LINE.noNodePct, MAP_RED_LINE.noSubPct, MAP_RED_LINE.mismatchPct, MAP_RED_LINE.thinRowsPct, MAP_RED_LINE.nextMinN], [2, 20, 10, 20, 50]);
});
t("赤の線: 状態の無い駅 1以上・名前 1以上・ゴールの手前の抜け 1以上・送信から離れた結び 1以上・分母 0 の行は当てない", () => {
  const one = (k: string, f: (r: BackdataMetricRow) => BackdataMetricRow) => mapRedOf(swap(k, f), []);
  assert.match(one(MAP_METRIC.nodesNoSub, (r) => ({ ...r, value: 1, detail: { todo: ["pickup"] } })).reasons.join(), /細かい状態の無い駅 1（pickup/);
  assert.match(one(MAP_METRIC.unknownNames, (r) => ({ ...r, value: 1 })).reasons.join(), /正本に無い名前の行 1/);
  assert.match(one(MAP_METRIC.goalFront, (r) => ({ ...r, detail: { record: { total: 25, missing: 1 } } })).reasons.join(), /25 のうち表に無い番 1/);
  assert.equal(one(MAP_METRIC.goalFront, (r) => ({ ...r, detail: { record: null } })).red, false, "記録の無い日は抜けを当てない");
  assert.match(one(MAP_METRIC.farMatch, (r) => ({ ...r, value: 1 })).reasons.join(), /送信から2分より離れた記録の番に結んだ行 1/);
  assert.equal(one(MAP_METRIC.noNode, (r) => ({ ...r, value: 50, n: 0 })).red, false, "分母 0");
  assert.equal(one(MAP_METRIC.noSub, (r) => ({ ...r, value: 50, n: 0 })).red, false, "分母 0");
  assert.equal(one(MAP_METRIC.subMismatch, (r) => ({ ...r, value: 50, n: 0 })).red, false, "分母 0");
  assert.equal(one(MAP_METRIC.thin, (r) => ({ ...r, detail: { ...r.detail, rows: 0, thin_rows_pct: 90 } })).red, false, "分母 0");
});
// 2026-12-29（#1966 ⑤・統括役 12/29 12時台の決め「赤は「読む段が駅でなく、素朴を下回る時」だけ」・W2 の地図の案「読む段と赤の段の食い違いを赤にする」）
t("赤の線: 次の駅は読む段で当てる（読む段が駅でない手先だけ素朴な基準を下回ったら赤・同じは緑・駅で読む手先は比べない）・value の段が読む段と食い違えば赤・前の版の行は比べない・分母 50 未満は比べない", () => {
  const nx = (k: string, value: number, n: number, detail: Record<string, unknown>) => mapRedOf(swap(k, (r) => ({ ...r, value, n, detail })), []);
  // 1手先（読む段 駅×場面）: 下回ると赤・同じ・上回るは緑
  assert.match(nx(MAP_METRIC.next1, 36.1, 939, nxD(36.2, SHAPE_SCENE)).reasons.join(), /^1手先の次の駅の当たり: 読む段 駅×場面 36\.1% が素朴な基準（駅だけ）36\.2% を下回る（939番・その会話を除いて数える）$/);
  assert.match(nx(MAP_METRIC.next1, 36.1, 939, { ...nxD(36.2, SHAPE_SCENE), cut: MAP_TIME_CUT_V }).reasons.join(), /（939番・時刻をそろえて数える）$/, "#2098 ⑧: 行の cut が time-cut なら訳の字も時刻そろえ");
  assert.match(nx(MAP_METRIC.next1, 36.1, 939, { ...nxD(36.2, SHAPE_SCENE), cut: "loo" }).reasons.join(), /（939番・その会話を除いて数える）$/);
  assert.equal(nx(MAP_METRIC.next1, 36.2, 939, nxD(36.2, SHAPE_SCENE)).red, false, "同じは下回らない（済みの字の 上回る とは別・赤は下回る時だけ）");
  assert.equal(nx(MAP_METRIC.next1, 40.4, 939, nxD(36.0, SHAPE_SCENE)).red, false, "12/29 06:33 の本番 40.4 対 36.0");
  // 2手先（読む段 駅だけ＝素朴な基準そのもの）: 下回っても比べない
  assert.equal(nx(MAP_METRIC.next2, 28.1, 595, nxD(30.1, SHAPE_STATION)).red, false, "駅で読む手先は素朴な基準と同じ物＝赤にしない");
  assert.equal(nx(MAP_METRIC.next2, 29.9, 598, nxD(29.9, SHAPE_STATION)).red, false, "12/29 06:33 の本番 29.9 対 29.9");
  // 2手先を駅でない段で読む日（読む段を替えた時）は下回ると赤
  assert.match(nx(MAP_METRIC.next2, 28.1, 595, nxD(30.1, SHAPE_SCENE)).reasons.join(), /^2手先の次の駅の当たり: 読む段 駅×場面 28\.1% が素朴な基準（駅だけ）30\.1% を下回る（595番/);
  // 読む段と value の段の食い違い（地図の案）: 下回らなくても赤・訳に両方の段
  const mis = nx(MAP_METRIC.next1, 40.7, 939, nxD(36.2, SHAPE_SCENE, MAP_SUB_LEVEL));
  assert.deepEqual([mis.red, mis.byGroup.foresight.length], [true, 1]);
  assert.match(mis.reasons.join(), /^1手先の次の駅の当たり: 赤を当てる value の段 駅×札 が読む段 駅×場面 と食い違う（読む段で数えていない＝赤が読む物を見ていない・939番）$/);
  assert.match(nx(MAP_METRIC.next2, 30.2, 595, { naive: 30.1, value_level: SHAPE_STATION, naive_level: SHAPE_STATION }).reasons.join(), /2手先の.*読む段 - と食い違う/, "読む段の印が無い＠2 の行も食い違い");
  // 前の版の行（map-check@1・value_level なし＝value は駅×札）: 比べない（流れの点検は ？）
  assert.equal(nx(MAP_METRIC.next2, 28.1, 595, { naive: 30.1 }).red, false, "前の版の行は比べない");
  assert.equal(nx(MAP_METRIC.next1, 30, 939, { naive: 36.2 }).red, false, "前の版の行は比べない（1手先も）");
  // 分母・素朴な基準
  assert.equal(nx(MAP_METRIC.next1, 30, 49, nxD(36.2, SHAPE_SCENE)).red, false, "分母 49");
  assert.equal(nx(MAP_METRIC.next1, 30, 50, nxD(36.2, SHAPE_SCENE)).red, true, "分母 50");
  assert.equal(nx(MAP_METRIC.next1, 30, 939, nxD(undefined, SHAPE_SCENE)).red, false, "素朴な基準の無い行は比べない");
  assert.deepEqual(SHAPE_READ_LEVEL, { 1: SHAPE_SCENE, 2: SHAPE_STATION }, "決めた段（1手先 駅×場面・2手先 駅）");
});
t("赤の線: 記録の番に当たらない行は前の日（前の7日の一番新しい日）より増えたら赤・同じは緑・前の日の行が無い朝は比べない・同じ日の行は前の日にしない", () => {
  const um = (v: number) => swap(MAP_METRIC.unmatched, (r) => ({ ...r, value: v }));
  const prev = [{ day: "2026-12-26", metric: MAP_METRIC.unmatched, value: 30 }, { day: "2026-12-27", metric: MAP_METRIC.unmatched, value: 18 }];
  assert.equal(mapRedOf(um(18), prev).red, false);
  assert.match(mapRedOf(um(19), prev).reasons.join(), /記録の番に当たらない行 19（前の日 2026-12-27 の 18 より増えた）/);
  assert.equal(mapRedOf(um(19), []).red, false, "前の日の行が無い");
  assert.equal(mapRedOf(um(19), [{ day: "2026-12-28", metric: MAP_METRIC.unmatched, value: 1 }]).red, false, "同じ日の行は前の日ではない");
});
t("12/28 03時の本番の形（map-check@1 の行）: 作りの5つで赤（駅なし・細かい状態なし・置けない状態・状態の無い駅・ゴールの手前）・次の駅は前の版の行＝比べない（先読みは ？・12/29 の決めの前は 2手先が赤だった）", () => {
  const live: BackdataMetricRow[] = [
    R(MAP_METRIC.noNode, 8.7, 1290, { no_node: 112, record_has_station: 89 }), R(MAP_METRIC.noSub, 31.4, 1178, { no_sub: 370 }), R(MAP_METRIC.subMismatch, 46.3, 808, { mismatch: 374 }),
    R(MAP_METRIC.nodesNoSub, 4, 12, { todo: ["inquiry", "pickup", "viewing_scheduled", "viewed"] }), R(MAP_METRIC.unknownNames, 0, 1578), R(MAP_METRIC.thin, 54.1, 109, { rows: 1178, thin_rows: 125, thin_rows_pct: 10.6, thin_n: 5 }),
    R(MAP_METRIC.goalFront, 16, 25, { record: { total: 25, in_table: 18, missing: 7 } }), R(MAP_METRIC.next1, 40.7, 939, { naive: 36.2 }), R(MAP_METRIC.next2, 28.1, 595, { naive: 30.1 }),
    R(MAP_METRIC.reach, 50.3, 937), R(MAP_METRIC.farMatch, 0, 1560), R(MAP_METRIC.unmatched, 18, 1578),
  ];
  const r = mapRedOf(live, []);
  assert.equal(r.reasons.length, 5, r.reasons.join("|"));
  assert.match(r.reasons.join("／"), /駅の無い番 8\.7%（112\/1290・線 2%・記録には駅がある番 89）.*細かい状態の無い番 31\.4%.*置けない状態 46\.3%.*細かい状態の無い駅 4（inquiry・pickup・viewing_scheduled・viewed.*表に無い番 7/);
  // 結び先を2つに分ける（統括役 12/28 3時台）: 作りの赤 5（#1966）・先読みの赤 0（前の版の行は比べない）。訳は全部どちらかの組に1回ずつ
  assert.deepEqual([r.byGroup.build.length, r.byGroup.foresight.length], [5, 0], r.reasons.join("|"));
  assert.deepEqual([...r.byGroup.build, ...r.byGroup.foresight].sort(), [...r.reasons].sort());
  const fact = { today: "2026-12-28", latest: live, prev: [] };
  const vb = mapFlowVerdict(fact, "build"), vf = mapFlowVerdict(fact, "foresight");
  assert.equal(vb.state, "bad"); assert.ok(!/手先/.test(vb.why), "作りの判定に先読みの赤を混ぜない");
  assert.equal(vf.state, "unknown");
  assert.match(vf.why, /^2026-12-28: 次の駅の行が前の版（value の段の印 value_level が無い＝value は駅×札の段・map-check@1）＝読む段で比べられない（次の朝の map-check@2 の行から比べる）$/);
  // 12/29 06:33 の本番を決めた段で書いた形（map-check@2）: 1手先 駅×場面 40.4 対 36.0・2手先 駅 29.9 対 29.9 ＝ 先読みは緑
  const now = live.map((x) => (x.metric === MAP_METRIC.next1 ? R(MAP_METRIC.next1, 40.4, 945, nxD(36.0, SHAPE_SCENE)) : x.metric === MAP_METRIC.next2 ? R(MAP_METRIC.next2, 29.9, 598, nxD(29.9, SHAPE_STATION)) : x));
  const vn = mapFlowVerdict({ today: "2026-12-29", latest: now, prev: [] }, "foresight");
  assert.equal(vn.state, "ok", vn.why);
  assert.match(vn.why, /1手先 40\.4%（駅×場面・素朴 36%・945番）・2手先 29\.9%（駅だけ・素朴 29\.9%・598番）/);
});
t("赤の組と結び先: 物差しの名は全部どちらかの組・先読みは 1手先・2手先・申込に届いた割合・作りは #1966・先読みは #1964", () => {
  assert.deepEqual(Object.keys(MAP_RED_GROUP).sort(), Object.keys(MAP_METRIC).sort());
  assert.deepEqual(Object.entries(MAP_RED_GROUP).filter(([, g]) => g === "foresight").map(([k]) => k).sort(), ["next1", "next2", "reach"]);
  assert.deepEqual(MAP_RED_LEDGER, { build: 1966, foresight: 1964 });
  // 申込に届いた割合は数だけ（赤の線なし）: 0% でも赤にしない
  assert.equal(mapRedOf(swap(MAP_METRIC.reach, (r) => ({ ...r, value: 0 })), []).red, false);
});
t("流れの点検の判定（組ごと）: 集めていない・読めない・map の行が無い日は ？（止まりの赤は backdata_turns）・緑は数を出す・先読みは比べられる行が無い日も ？", () => {
  for (const grp of ["build", "foresight"] as const) {
    assert.equal(mapFlowVerdict(undefined, grp).state, "unknown");
    assert.equal(mapFlowVerdict(null, grp).state, "unknown");
    const old = mapFlowVerdict({ today: "2026-12-28", latest: [R("backdata:rows", 1578, 1578)], prev: [] }, grp);
    assert.deepEqual([old.state, /backdata:map:\* が無い/.test(old.why)], ["unknown", true]);
  }
  const fact = { today: "2026-12-28", latest: [R("backdata:rows", 1578, 1578), ...greenRows()], prev: [] };
  const gb = mapFlowVerdict(fact, "build"), gf = mapFlowVerdict(fact, "foresight");
  assert.equal(gb.state, "ok");
  assert.equal(gb.why, "2026-12-28: 駅なし 2%・細かい状態なし 20%・置けない状態 10%・状態の無い駅 0・細い枝にいる番 20%（駅×場面・駅へ束ねた 27・記録で埋まる 10）・記録に当たらない行 18");
  const noRec = { ...fact, latest: fact.latest.map((r) => (r.metric === MAP_METRIC.thin ? { ...r, detail: { ...r.detail, record_fill: null } } : r)) };
  assert.match(mapFlowVerdict(noRec, "build").why, /駅へ束ねた 27・記録で埋まる -）/, "記録の無い日");
  const oldThin = { ...fact, latest: fact.latest.map((r) => (r.metric === MAP_METRIC.thin ? R(MAP_METRIC.thin, 54.1, 109, { rows: 1178, thin_rows: 235, thin_rows_pct: 20, thin_n: 5 }) : r)) };
  assert.ok(!/細い枝/.test(mapFlowVerdict(oldThin, "build").why), "前の版の細い枝の行（to_station なし）は足さない");
  assert.equal(gf.state, "ok");
  assert.equal(gf.why, "2026-12-28: 1手先 40.7%（駅×場面・素朴 36.2%・939番）・2手先 30.2%（駅だけ・素朴 30.1%・595番）・申込に届いた 50.3%（数だけ・赤の線なし）");
  const half = { ...fact, latest: fact.latest.map((r) => (r.metric === MAP_METRIC.next2 ? { ...r, detail: { naive: 30.1 } } : r)) };
  assert.match(mapFlowVerdict(half, "foresight").why, /・2手先 前の版の行（比べない）・/, "片方だけ前の版");
  // 先読み: 比べられる行（分母 50 以上・素朴な基準あり）が無い日は ？（作りの判定は緑のまま）・片方だけ比べられれば判定する
  const withNext = (f: (r: BackdataMetricRow) => BackdataMetricRow | null) => ({ ...fact, latest: fact.latest.map((r) => (r.metric === MAP_METRIC.next1 || r.metric === MAP_METRIC.next2 ? f(r) : r)).filter((r): r is BackdataMetricRow => r !== null) });
  const few = withNext((r) => ({ ...r, n: 49 }));
  assert.deepEqual([mapFlowVerdict(few, "foresight").state, /比べられない/.test(mapFlowVerdict(few, "foresight").why), mapFlowVerdict(few, "build").state], ["unknown", true, "ok"]);
  assert.equal(mapFlowVerdict(withNext(() => null), "foresight").state, "unknown", "次の駅の行が無い");
  assert.equal(mapFlowVerdict(withNext((r) => ({ ...r, detail: {} })), "foresight").state, "unknown", "素朴な基準の無い行は比べられない");
  assert.equal(mapFlowVerdict({ ...fact, latest: fact.latest.map((r) => (r.metric === MAP_METRIC.next2 ? { ...r, n: 10 } : r)) }, "foresight").state, "ok", "1手先だけ比べられる");
  // 作りの赤は先読みの判定を赤にしない・逆も
  const bRed = { ...fact, latest: swap(MAP_METRIC.noNode, (r) => ({ ...r, value: 9 })) };
  assert.deepEqual([mapFlowVerdict(bRed, "build").state, mapFlowVerdict(bRed, "foresight").state], ["bad", "ok"]);
  const fRed = { ...fact, latest: swap(MAP_METRIC.next1, (r) => ({ ...r, value: 36.1 })) };
  assert.deepEqual([mapFlowVerdict(fRed, "build").state, mapFlowVerdict(fRed, "foresight").state], ["ok", "bad"]);
});

// ─── 配線 ─────────────────
t("配線: backdataCheckOf が map を数え、backdataQualityRows が backdata:map:* を足す（名前は全部で1つずつ・表が空の日は書かない）・朝の点検は記録の駅を渡し判定を出す", () => {
  const rows = [{ ...row({ source_key: "msg:1", turn_at: iso(T0), direction_detail: later("interested", "estimate") }), backdata_at: iso(T0 + D), backdata_src: "x" } as CheckRow];
  const c = backdataCheckOf({ rows, ownerTurns: [{ conv: cv(1).slice(0, 8), at: iso(T0), station: "proposing", scope: "in", joined: "first", writerSrc: "device" }], deals: new Map(), nowMs: T0 + 2 * D });
  assert.ok(c.map && c.map.unmatched && c.map.unmatched.unmatched === 0);
  const q = backdataQualityRows(c, "2026-12-28");
  const names = q.map((r) => r.metric);
  assert.equal(new Set(names).size, names.length, "1回の upsert に同じ metric が2行あると書き込みが落ちる");
  assert.equal(names.filter((n) => n.startsWith("backdata:map:")).length, 12);
  assert.ok(q.filter((r) => r.metric.startsWith("backdata:map:")).every((r) => r.source === "audit-backdata-daily" && r.scope === "all" && r.day === "2026-12-28"));
  assert.equal(backdataQualityRows(backdataCheckOf({ rows: [], ownerTurns: null, deals: new Map(), nowMs: T0 }), "2026-12-28").some((r) => r.metric.startsWith("backdata:map:")), false);
  const audit = readFileSync(join(__dirname, "..", "..", "audit-backdata-daily.ts"), "utf8");
  assert.ok(/station: o\.station[,}\s]/.test(audit), "朝の点検が記録の番の駅を渡す");
  assert.ok(/const mf = pv\.error \? null : \{ today: day, latest: q,/.test(audit) && /mapFlowVerdict\(mf, grp\)/.test(audit) && /\["build", "地図の作り（#1966）"\], \["foresight", "地図の先読み（#1964）"\]/.test(audit), "朝の点検が書く前の数で組ごとの判定を出す");
});

t("名前の辞書（#1966 ⓪-3）: 申込以降の向きの名は書き手（turn-backdata）の1つ・読む側は字を書かない", () => {
  assert.equal(MAP_AFTER_APPLY_DIRECTION, DIRECTION_AFTER_APPLY);
  assert.ok(DIRECTIONS.includes(DIRECTION_AFTER_APPLY), "向きの一覧にある名");
  for (const f of ["map-check.ts", "backdata-check.ts"]) {
    const src = readFileSync(join(__dirname, "..", f), "utf8");
    for (const d of DIRECTIONS) assert.ok(!src.includes(`"${d}"`), `${f} に向きの字 "${d}" をそのまま書かない（turn-backdata の名を使う）`);
  }
});
t("名前の辞書（#1966 ⓪-3）: 表に書かれた名（2026-12-28 の表 1,578行）は今も正本にある＝消す・名を変える時は表の行も 控え→dry→OK で直す（退役は消さない）", () => {
  const seen = {
    node: ["proposing", "pickup", "estimate", "viewing_arrange", "hearing", "inquiry", "interested", "viewing_scheduled", "viewed", "apply_prep"],
    branch: ["condition_change", "brought_property", "screening_concern", "considering", "cannot_come_soon", "negotiation", "rank_offered", "postponed", "competing_estimate", "new_arrival_wait", "move_in_later", "other_agent_viewing", "rank_waiting", "declined"],
    substate: ["hearing_many_conditions", "brought_vacancy", "viewing_dates", "proposing_mismatch", "proposing_considering", "proposing_detail_question", "proposing_liked_one", "cost_over_budget", "apply_screening_worry", "apply_timing", "cost_initial_question", "apply_intent", "cost_too_cheap", "cost_installment", "viewing_cannot", "viewing_no_view_doubt"],
    later: ["applying", "proposing", "pickup", "estimate", "viewing_arrange", "viewing_scheduled", "interested", "viewed", "hearing"],
    direction: ["前進", "足踏み", "申込以降", "最初", "後退", "再開", "止まりそう"],
  };
  for (const n of [...seen.node, ...seen.later]) assert.ok(n in ROUTE_NODES, `駅 ${n}`);
  for (const b of seen.branch) assert.ok(b in ROUTE_BRANCHES, `分かれ道 ${b}`);
  for (const id of seen.substate) assert.ok(SUBSTATES.some((x) => x.id === id), `細かい状態 ${id}`);
  for (const d of seen.direction) assert.ok((DIRECTIONS as readonly string[]).includes(d), `向き ${d}`);
  // 朝の名前の点検も同じ答え（1つの名に1行）
  let k = 0;
  const rows = [
    ...seen.node.map((n) => row({ source_key: `n:${k++}`, turn_at: iso(T0 + k * M), route_node: n })),
    ...seen.branch.map((b) => row({ source_key: `b:${k++}`, turn_at: iso(T0 + k * M), route_branch: b })),
    ...seen.substate.map((id) => row({ source_key: `s:${k++}`, turn_at: iso(T0 + k * M), route_substate: id })),
    row({ source_key: `l:${k++}`, turn_at: iso(T0 + k * M), direction_detail: later(...seen.later) }),
    ...seen.direction.map((d) => row({ source_key: `d:${k++}`, turn_at: iso(T0 + k * M), direction: d })),
  ];
  assert.equal(mapCheckOf(rows, null)!.unknown.rows, 0);
});

// ─── #1966 ③⑤ 決めた段で数える（2026-12-29 作業員W2・統括役 12/29 12時台の決め）─────────────────
t("読む段の当たり（shapeReadHitOf）: 駅だけ＝station・読む段＝1つの段の level の時＝分けて測った one.split・違う段・数が無い時は null", () => {
  const d = { level: SHAPE_SCENE, station: 29.9, one: { whole: 42.2, split: 40.4, strict: 40.1 } };
  assert.equal(shapeReadHitOf(d, SHAPE_STATION), 29.9);
  assert.equal(shapeReadHitOf(d, SHAPE_SCENE), 40.4, "分けて測った数（whole の 42.2 は膨らむ）");
  assert.equal(shapeReadHitOf(d, "駅×札"), null, "数えていない段");
  assert.equal(shapeReadHitOf(null, SHAPE_STATION), null);
  assert.equal(shapeReadHitOf(undefined, SHAPE_SCENE), null);
});
t("書く側（map-check@3・#2098 ⑧）: next1 の value は読む段（駅×場面）の時刻そろえの当たり・next2 は駅だけ・前の段（駅×札）は sub（同じ表）・印は value_level＝read・naive_level＝駅だけ・cut＝time-cut・古い数えは loo", () => {
  // 1日1会話1番の24番（後の駅は 0.1日後に分かる＝番 i の時に本番が読めたのは番 0〜i−2）: 1手先は場面で決まる（ack→気に入った・price→見積）・札は1手先を分けない／
  //   2手先は札で決まる（札ありの後半＝内覧調整・札なしの前半＝物件ピックアップ）＝読む段と前の段の数が違う番（同じ数の番では value を前の段のままにしても通ってしまう）
  const readRows = Array.from({ length: 24 }, (_, i) => row({
    source_key: `msg:r${i}`, conversation_id: cv(500 + i), turn_at: iso(T0 + i * D), route_node: "proposing", route_substate: i >= 12 ? "rent_check" : null,
    scene: i % 2 ? "ack" : "price", direction_detail: laterD(0.1, i % 2 ? "interested" : "estimate", i < 12 ? "pickup" : "viewing_arrange"),
  }));
  const m = mapCheckOf(readRows, null)!;
  const q = mapMetricRows(m), n1 = q.find((r) => r.metric === MAP_METRIC.next1)!, n2 = q.find((r) => r.metric === MAP_METRIC.next2)!;
  assert.deepEqual([n1.value, n1.detail.value_level, n1.detail.read, n1.detail.naive_level, n1.detail.cut], [m.nextShape[0]!.one.split, SHAPE_SCENE, SHAPE_SCENE, SHAPE_STATION, MAP_TIME_CUT_V]);
  assert.deepEqual([n2.value, n2.detail.value_level, n2.detail.read, n2.detail.naive_level, n2.detail.cut], [m.nextShape[1]!.station, SHAPE_STATION, SHAPE_STATION, SHAPE_STATION, MAP_TIME_CUT_V]);
  const s1 = (n1.detail.sub as { value: number }).value, s2 = (n2.detail.sub as { value: number }).value;
  // 1手先: 場面の段は 11日目から当たる（ack の番が5つ表に入る）＝13＋前の偶数 5＝18/24・駅だけと札は名の順で見積＝偶数の日 11/24
  // 2手先: 駅だけは物件ピックアップのまま（2〜11日目 10/24）・札は 18日目から内覧調整（6）＋10＝16/24
  assert.deepEqual([n1.value, s1, n1.detail.naive, n2.value, s2, n2.detail.naive], [75, 45.8, 45.8, 41.7, 66.7, 41.7]);
  assert.deepEqual([n1.detail.no_pred, n2.detail.no_pred, n1.detail.untimed, n1.detail.no_known], [2, 2, 0, 0], "最初の2日は表が空＝外れに数える");
  assert.ok(n1.value > s1 && n2.value < s2, `読む段と前の段が違う番で試す（1手先 ${n1.value} 対 ${s1}・2手先 ${n2.value} 対 ${s2}）`);
  const pc = (a: number, b: number) => Math.round(((100 * a) / b) * 10) / 10;
  for (const [x, h] of [[n1, m.nextTime[0]], [n2, m.nextTime[1]]] as const) {
    const sub = x.detail.sub as Record<string, unknown>;
    assert.deepEqual([sub.level, sub.value, sub.beats_naive], [MAP_SUB_LEVEL, pc(h.hit[MAP_SUB_LEVEL], h.n), h.hit[MAP_SUB_LEVEL] > h.hit[SHAPE_STATION]], "前の段の数は sub（同じ表）");
    assert.deepEqual([x.n, x.detail.naive, x.detail.margin, x.detail.beats_naive, x.detail.overall], [h.n, pc(h.hit[SHAPE_STATION], h.n), Math.round(10 * (x.value - pc(h.hit[SHAPE_STATION], h.n))) / 10, x.value > pc(h.hit[SHAPE_STATION], h.n), pc(h.hit[MAP_ALL_LEVEL], h.n)], "margin と beats_naive は読む段の value で");
  }
  // 古い数え（その会話を除く）は loo に同じ欄名で（@2 の value の数え方＝1つの段は組に分けた one.split・札は nextHitOf の fine・その番だけ除くは one_out）
  for (const [x, h, s] of [[n1, m.next[0], 0], [n2, m.next[1], 1]] as const) {
    const lo = x.detail.loo as Record<string, unknown>, sh = m.nextShapeLoo[s]!;
    assert.deepEqual([lo.cut, lo.n, lo.value, lo.value_level, lo.naive, (lo.sub as { value: number }).value, lo.one_out], ["loo", h.n, s === 0 ? sh.one.split : sh.station, SHAPE_READ_LEVEL[s === 0 ? 1 : 2], pc(h.naive, h.n), pc(h.fine, h.n), { fine: pc(h.loo.fine, h.n), naive: pc(h.loo.naive, h.n) }]);
  }
  // 古い 1つの段（one.split）は組に分けた数え＝その会話を除く数えより甘いとは限らない（甘さは後から分かった答えの混ざり＝下の「時刻そろえ」の試験で見る）
  assert.equal(mapRedOf(q.map((r) => ({ ...r, n: 600, day: "2026-12-29" })), []).byGroup.foresight.some((x) => /食い違う/.test(x)), false, "書く側の行は読む段と食い違わない（分母を足して比べる）");
});
t("書く側（#2098 ⑧）: 会話の id が空の番でも時刻そろえは読む段で数える（会話は数の convs だけ）・古い数えは1つの段が無い＝loo は前の段・読む段を数えていない段の名なら value は前の段で value_level＝駅×札＝赤は食い違い", () => {
  const rows = daySceneRows((i) => (i % 2 ? "ack" : "price")).map((r) => ({ ...r, conversation_id: "" }));
  const m = mapCheckOf(rows, null)!;
  assert.deepEqual([m.nextShapeLoo[0], m.next[0].n > 0, m.nextShape[0] !== null], [null, true, true], "古い数えの1つの段は無い・時刻そろえはある");
  const q = mapMetricRows(m), n1 = q.find((r) => r.metric === MAP_METRIC.next1)!;
  assert.deepEqual([n1.detail.value_level, n1.detail.read, n1.value], [SHAPE_SCENE, SHAPE_SCENE, m.nextShape[0]!.one.split]);
  assert.deepEqual([(n1.detail.loo as { value_level: string }).value_level, n1.detail.convs], [MAP_SUB_LEVEL, 1]);
  // 読む段を数えていない段（例 駅×一手）は前の段へ戻す＝行の value_level で分かる → map-red の食い違いの赤
  const h = m.nextTime[0];
  assert.deepEqual(nextValueOf(h, "駅×一手"), { value: Math.round((1000 * h.hit[MAP_SUB_LEVEL]) / h.n) / 10, level: MAP_SUB_LEVEL });
  assert.deepEqual(nextValueOf(h, MAP_ALL_LEVEL).level, MAP_SUB_LEVEL, "全体は読む段にしない");
  assert.deepEqual(nextValueOf(h, SHAPE_SCENE), { value: m.nextShape[0]!.one.split, level: SHAPE_SCENE });
  const big = q.map((r) => (r.metric === MAP_METRIC.next1 ? { ...r, n: 600, day: "2026-12-29", detail: { ...r.detail, value_level: MAP_SUB_LEVEL } } : { ...r, n: 600, day: "2026-12-29" }));
  assert.match(mapRedOf(big, []).byGroup.foresight.join("／"), /1手先の次の駅の当たり: 赤を当てる value の段 駅×札 が読む段 駅×場面 と食い違う/);
});
t("駅へ束ねた・記録で埋まる（#1966 ③）: 5番未満の駅×場面の枝だけ駅へ束ねる（場面なしの駅だけの枝は入れない）・記録で5番以上になる枝はそのうち記録で埋まる・行と朝の1行に出る", () => {
  const rows: MapRow[] = [];
  let k = 0;
  const add = (n: number, node: string, scene: string | null) => { for (let i = 0; i < n; i++) rows.push(row({ source_key: `msg:b${++k}`, conversation_id: cv(200 + k), turn_at: iso(T0 + k * H), route_node: node, scene })); };
  add(6, "proposing", "ack"); add(2, "proposing", "price"); add(3, "hearing", "cost"); add(2, "estimate", null);
  // 記録: hearing:cost を5番に（表では3番＝細い）・estimate（駅だけの枝・表で2番）も5番に＝駅だけの枝は束ねる数にも埋まる数にも入れない
  const turns: MapTurn[] = [...Array.from({ length: 5 }, (_, i) => recTurn(cv(300 + i).slice(0, 8), T0 + i * D, "hearing", "cost")), ...Array.from({ length: 5 }, (_, i) => recTurn(cv(400 + i).slice(0, 8), T0 + i * D, "estimate", "other"))];
  const m = mapCheckOf(rows, turns)!;
  assert.deepEqual([m.canon.branches, m.canon.thin, m.canon.toStation, m.canon.toStationRows], [4, 3, 2, 5], "細い枝 3（proposing:price・hearing:cost・estimate）のうち駅×場面の2本を駅へ束ねる");
  assert.deepEqual([m.canon.record!.filled, m.canon.record!.toStationFilled, m.canon.record!.toStationFilledRows], [2, 1, 3], "記録で埋まるのは駅×場面の hearing:cost だけ（estimate は駅だけの枝）");
  const th = mapMetricRows(m).find((r) => r.metric === MAP_METRIC.thin)!;
  assert.deepEqual([th.detail.to_station, th.detail.record_fill], [{ branches: 2, rows: 5 }, { branches: 1, rows: 3 }]);
  assert.match(mapCanonLinesOf(m)[0], /／駅へ束ねた 2（その番 5・5番未満の駅×場面の枝は駅で読む）・記録で埋まる 1（表の 3番）（/);
  assert.match(mapRedOf(mapMetricRows(m).map((r) => ({ ...r, day: "2026-12-29" })), []).byGroup.build.join("／"), /細い枝（駅×場面・5番未満）にいる番 53\.8%（7\/13・線 20%/, "赤の訳に段");
  // 緑の日の1行（ほかの行は線の内・細い枝の行の束ねた数と埋まる数だけこの数）
  const latest = greenRows().map((r) => (r.metric === MAP_METRIC.thin ? { ...r, detail: { ...r.detail, to_station: th.detail.to_station, record_fill: th.detail.record_fill } } : r));
  assert.match(mapFlowVerdict({ today: "2026-12-28", latest, prev: [] }, "build").why, /・細い枝にいる番 20%（駅×場面・駅へ束ねた 2・記録で埋まる 1）・記録に当たらない行/);
});
t("配線（#1966 ③⑤）: 朝の点検の地図の1行は細い枝を枝の正本で・次の駅を書く行の value（読む段）で出す・流れの点検の先読みの決まりの文は読む段と食い違いを書く", () => {
  const audit = readFileSync(join(__dirname, "..", "..", "audit-backdata-daily.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(audit.includes("細い枝（駅×場面）${mp.canon.thin}/${mp.canon.branches}") && audit.includes("駅へ束ねた ${mp.canon.toStation}・記録で埋まる ${mp.canon.record?.toStationFilled ?? \"-\"}"), "細い枝は枝の正本");
  assert.ok(audit.includes("1手先 ${nxLine(\"backdata:map:next1\")}・2手先 ${nxLine(\"backdata:map:next2\")}") && /const nxLine = \(k: string\) => \{ const r = mq\(k\);/.test(audit), "次の駅は書く行の value");
  assert.ok(!audit.includes("pc(n1.fine, n1.n)"), "前の段（駅×札）の数を朝の1行に出さない");
  const flow = readFileSync(join(__dirname, "..", "improve-flow-bottlenecks.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(flow.includes("読む段が駅でない手先は素朴な基準（駅だけ・同じ表・同じ番）を下回らない・value の段（value_level）が読む段（read）と同じ") && flow.includes("（時刻をそろえて数える＝その番の時に本番が読めた表だけ・"), "先読みの決まりの文（#2098 ⑧ から時刻そろえ）");
  assert.ok(flow.includes('label: "地図の先読み（駅＋細かい状態からの次の駅の当たり）が素朴な基準（駅だけ）を上回っている"'), "題は台帳 #2052 の題の鍵＝変えない");
});

// #2065（2026-12-31 統括役）: 2手先を連鎖で読む当たり。構造を見る＝薄い駅で1手先の表を2回たどる・2つ目のたどりもその会話を除く・同じ重みは名の順・
//   駅だけは朝の value と同じ戻し方・朝の next2 の行にだけ並べる（value・赤・版は替えない）。悪い入力（2手先の番が無い）は null
const smp = (conv: string, node: string, y: string) => ({ conv, node, fine: null, y });
t("2手先の連鎖（#2065）: 2手先の表が薄い駅は、1手先の表を2回たどると当たる（駅だけは全体へ戻して外れる）・駅だけは朝の value と同じ戻し方", () => {
  const one = [...[1, 2, 3, 4, 5, 6].map((i) => smp(`a${i}`, "hearing", "pickup")), ...[1, 2, 3, 4, 5, 6].map((i) => smp(`b${i}`, "pickup", "proposing"))];
  const two = [...[1, 2, 3, 4].map((i) => smp(`a${i}`, "hearing", "proposing")), ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => smp(`w${i}`, "estimate", "viewing_arrange"))];
  const c = chainHitOf(one, two)!;
  assert.deepEqual([c.n, c.convs, c.chain, c.station, c.used, c.onlyChain, c.onlyStation], [12, 12, 12, 8, 4, 4, 0]);
  assert.deepEqual(c.byNode.hearing, { n: 4, station: 0, chain: 4 }, "hearing の2手先は4番（その会話を除くと3番＜5）＝駅だけは全体（viewing_arrange 8）へ戻して外れる");
  assert.deepEqual(c.byNode.estimate, { n: 8, station: 8, chain: 8 }, "1手先の表に estimate が無い＝連鎖は使わず駅だけ");
  const d = shapeDailyOf(two.map((x) => ({ conv: x.conv, node: x.node, y: x.y })), SHAPE_SCENE)!;
  assert.equal(Math.round((1000 * c.station) / c.n) / 10, d.station, "駅だけは朝の value（shapeDailyOf の station）と同じ戻し方");
});
t("2手先の連鎖（#2065）: 2つ目のたどりもその会話を除く（自分の会話だけが持つ道で当てない）・2手先の番が無ければ null", () => {
  const one = [...[1, 2, 3, 4, 5, 6].map((i) => smp(`a${i}`, "hearing", "pickup")), ...Array.from({ length: 6 }, () => smp("a1", "pickup", "proposing"))];
  const two = [smp("a1", "hearing", "proposing"), ...[1, 2, 3, 4, 5, 6].map((i) => smp(`w${i}`, "estimate", "viewing_arrange"))];
  const c = chainHitOf(one, two)!;
  assert.deepEqual(c.byNode.hearing, { n: 1, station: 0, chain: 0 }, "pickup→proposing は a1 だけ＝除くと たどれない＝駅だけ（全体 viewing_arrange）へ戻して外れる");
  assert.equal(c.used, 0);
  assert.equal(chainHitOf(one, []), null);
});
t("2手先の連鎖（#2065）: 重みが同じ駅は名の順で先（毎朝同じ）・今の駅の1手先がその会話を除いて5番未満なら使わない", () => {
  const one = [...[1, 2, 3, 4, 5, 6].map((i) => smp(`a${i}`, "hearing", "pickup")), ...[1, 2, 3].map((i) => smp(`b${i}`, "pickup", "proposing")), ...[4, 5, 6].map((i) => smp(`b${i}`, "pickup", "estimate"))];
  const two = [smp("a1", "hearing", "estimate")];
  const c = chainHitOf(one, two)!;
  assert.deepEqual([c.chain, c.used], [1, 1], "estimate と proposing が同じ重み＝名の順で estimate（e < p）");
  const thin = chainHitOf(one.filter((x) => x.node !== "hearing" || x.conv !== "a6"), two)!;
  assert.equal(thin.used, 0, "hearing の1手先がその会話を除いて4番＜5＝連鎖は使わない");
});
t("2手先の連鎖（#2065・#2098 ⑧）: 朝の next2 の行にだけ detail.chain（read＝連鎖・station＝value・時刻そろえ）・古い数えは loo.chain・value・赤は替えない", () => {
  // 1日1番（後の駅は 0.1日後に分かる）: 番 i の時に読めたのは番 1〜i−2 ＝ 1・2日目は表が空（外れ）・3日目からは全体へ戻して当たる
  const rows = [1, 2, 3, 4, 5, 6].map((i) => row({ source_key: `msg:${i}`, conversation_id: cv(i), turn_at: iso(T0 + i * D), route_node: "hearing", direction_detail: laterD(0.1, "pickup", "proposing") }));
  const m = mapCheckOf(rows, null)!;
  assert.ok(m.nextChain && m.nextChain.n === 6 && m.nextChainLoo && m.nextChainLoo.n === 6, "mapCheckOf が両方数える");
  const q = mapMetricRows(m);
  const n2 = q.find((r) => r.metric === MAP_METRIC.next2)!, n1 = q.find((r) => r.metric === MAP_METRIC.next1)!;
  const ch = n2.detail.chain as Record<string, unknown>;
  assert.deepEqual([ch.read, ch.station, ch.value, ch.margin, ch.used, ch.cut, ch.no_pred], [MAP_CHAIN_READ, n2.value, 66.7, 0, 0, MAP_TIME_CUT_V, 2], "1手先の駅（pickup）の1手先が無い＝たどれず駅だけ・最初の2日は表が空");
  const lc = (n2.detail.loo as { chain: Record<string, unknown> }).chain;
  assert.deepEqual([lc.read, lc.value, lc.used, "cut" in lc], [MAP_CHAIN_READ, 100, 0, false], "古い数え（その会話を除く・後の番も入る）は 100%＝甘い");
  assert.ok(!("chain" in n1.detail) && !("chain" in (n1.detail.loo as object)), "1手先の行には足さない");
  assert.equal(n2.detail.version, MAP_CHECK_VERSION);
  const src = readFileSync(join(__dirname, "..", "map-check.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(src.includes("m.next = [nextHitOf(samples[0], 1), nextHitOf(samples[1], 2)];\n  m.nextTime = [nextHitTimeOf(samples[0], 1, lag), nextHitTimeOf(samples[1], 2, lag)];"), "正と古い数えは同じ見本");
  assert.ok(src.includes("m.nextChain = chainHitTimeOf(samples[0], samples[1], lag);") && src.includes("m.nextChainLoo = chainHitOf(samples[0], samples[1]);"), "連鎖も同じ見本で両方");
  assert.ok(!/SHAPE_READ_LEVEL[^\n]*連鎖/.test(src), "読む段にはまだ入れない（並べて見張る）");
});

// #2098 ⑧（KB b1092e9e の3つ）: 時刻そろえの数えが後から分かった答えを混ぜないか・同じ会話の前の番を使うか・夜の作り直しの遅れ・読めない番の扱いを、見本を直に作って確かめる
type TS = Parameters<typeof nextHitTimeOf>[0][number];
const tsm = (o: { conv: string; node?: string; y: string; day: number; d?: number | null; fine?: string | null; scene?: string | null }): TS => {
  const atMs = T0 + o.day * D;
  return { conv: o.conv, node: o.node ?? "hearing", fine: o.fine ?? null, scene: o.scene ?? null, y: o.y, atMs, yAt: mapTimeLaterAtOf(atMs, o.d === undefined ? 0.1 : o.d) };
};
t("時刻そろえ（#2098 ⑧）: 後から分かった答えは表に入れない（d=10日＝数える番の時はまだ分からない＝全部当てられない）・古い数え（その会話を除く）は同じ番を全部当てる＝甘い", () => {
  const late = [0, 1, 2, 3, 4, 5, 6].map((i) => tsm({ conv: cv(i), y: "pickup", day: i, d: 10 }));
  const h = nextHitTimeOf(late, 1, null);
  assert.deepEqual([h.n, h.hit[MAP_ALL_LEVEL], h.hit[SHAPE_STATION], h.used[SHAPE_STATION].none, h.noKnown, h.cut], [7, 0, 0, 7, 0, MAP_TIME_CUT_V], "10日後に分かる答えは7日の内の番の表に入らない");
  const old = nextHitOf(late, 1);
  assert.equal(old.naive, 7, "古い数えは後の番の答えも使う＝7番とも当たる");
  // 同じ番の並びで答えが 0.1日後に分かる形: 最初の番だけ表が空・後は全部当たる（5番より前は全体へ戻す・5番からは駅）
  const soon = [0, 1, 2, 3, 4, 5, 6].map((i) => tsm({ conv: cv(i), y: "pickup", day: i }));
  const s = nextHitTimeOf(soon, 1, null);
  assert.deepEqual([s.hit[SHAPE_STATION], s.used[SHAPE_STATION]], [6, { key: 0, node: 2, all: 4, none: 1 }]);
});
t("時刻そろえ（#2098 ⑧）: 同じ会話の前の番も使う（本番の表にも入っている）・古い数えはその会話を除くので1会話だけだと当てられない", () => {
  const one = [0, 1, 2, 3, 4, 5].map((i) => tsm({ conv: cv(1), y: "pickup", day: i }));
  const h = nextHitTimeOf(one, 1, null);
  assert.deepEqual([h.n, h.convs, h.hit[SHAPE_STATION], h.used[SHAPE_STATION].none], [6, 1, 5, 1]);
  assert.equal(nextHitOf(one, 1).naive, 0, "その会話を除くと表が空");
});
t("時刻そろえ（#2098 ⑧）: 夜の作り直しの遅れ（作り直し 22:25・表 01:50 JST）＝同じ日の昼の番の答えは次の晩の作り直しまで表に入らない・lag=null は番の時刻そのもの", () => {
  // T0＝JST 12/01 12:00。番 r1＝翌日 12:00（その時の木は 12/01 22:25 の作り直し＝表は 12/01 01:50 まで＝r0 は入らない）・r2＝12/04 0:00（12/03 22:25 の作り直し＝表は 12/03 01:50 まで＝r0 と r1 が入る）
  const xs = [tsm({ conv: cv(1), y: "pickup", day: 0 }), tsm({ conv: cv(2), y: "pickup", day: 1 }), tsm({ conv: cv(3), y: "pickup", day: 2.5 })];
  assert.equal(mapTimeCutOf(T0 + D), T0 - 10 * H - 10 * M, "r1 の切り＝12/01 01:50 JST（T0 より前）");
  const lagged = nextHitTimeOf(xs, 1);
  const raw = nextHitTimeOf(xs, 1, null);
  assert.deepEqual([lagged.hit[SHAPE_STATION], lagged.used[SHAPE_STATION].none, lagged.lag], [1, 2, mapTimeLagLabelOf(MAP_TIME_LAG)], "遅れありは r2 だけ当たる");
  assert.deepEqual([raw.hit[SHAPE_STATION], raw.used[SHAPE_STATION].none, raw.lag], [2, 1, "遅れなし"], "遅れなしは r1 から当たる");
});
t("時刻そろえ（#2098 ⑧）: 答えの分かった時刻が読めない番（d が無い）は表に入れない＝noKnown（答え合わせには数える）・番の時刻の無い番は数えない＝untimed", () => {
  const xs: TS[] = [tsm({ conv: cv(1), y: "pickup", day: 0, d: null }), tsm({ conv: cv(2), y: "pickup", day: 1 }), tsm({ conv: cv(3), y: "pickup", day: 2 }), { conv: cv(4), node: "hearing", fine: null, y: "pickup" }];
  const h = nextHitTimeOf(xs, 1, null);
  assert.deepEqual([h.n, h.untimed, h.noKnown, h.hit[SHAPE_STATION], h.used[SHAPE_STATION].none], [3, 1, 1, 1, 2], "r0 は表に入らない＝r1 も表が空・r2 は r1 で当たる");
  assert.equal(mapTimeLaterAtOf(T0, -1), null, "負の d は分からない扱い");
  assert.ok(Math.abs((mapTimeLaterAtOf(T0, 0.1) ?? 0) - (T0 + 0.15 * D)) < 1, "丸めの分 0.05日を遅い側に足す");
});
t("時刻そろえ（#2098 ⑧）: 2手先の連鎖も後から分かった1手先は使わない（1手先 d=10 なら連鎖は1度も使わない・d=0.1 なら5番たまってから使う）・2手先の番が無ければ null", () => {
  const mk = (d1: number) => {
    const one: TS[] = [], two: TS[] = [];
    for (let i = 0; i < 12; i++) {
      const hearing = i % 2 === 1;
      one.push(tsm({ conv: cv(i), node: hearing ? "hearing" : "pickup", y: hearing ? "pickup" : "proposing", day: i, d: d1 }));
      if (hearing) two.push(tsm({ conv: cv(i), node: "hearing", y: "proposing", day: i, d: 0.1 }));
    }
    return chainHitTimeOf(one, two, null)!;
  };
  const soon = mk(0.1), late = mk(10);
  assert.deepEqual([soon.n, soon.used, soon.cut, soon.noPred], [6, 1, MAP_TIME_CUT_V, 1], "hearing の1手先が5番そろう最後の番だけ連鎖");
  assert.deepEqual([late.n, late.used, late.noPred], [6, 0, 1], "1手先が分からないうちは駅だけ");
  assert.equal(chainHitTimeOf([], [{ conv: cv(1), node: "hearing", fine: null, y: "pickup" }], null), null, "時刻の読める2手先の番が無い");
});
t("時刻そろえの1つの段（#2098 ⑧・shapeDailyTimeOf）: 組に分けない（seeds・folds・picked 0・whole＝split＝strict・膨らみ 0）・使う線＝上がり分 > 0・駅だけ／全体／数えていない段／番 0 は null", () => {
  const rows = daySceneRows((i) => (i % 2 ? "ack" : "price"));
  const m = mapCheckOf(rows, null)!;
  const h = m.nextTime[0], d = shapeDailyTimeOf(h, SHAPE_SCENE)!;
  assert.deepEqual([d.seeds, d.folds, d.picked, d.inflation, d.one.whole === d.one.split && d.one.split === d.one.strict, d.useLine, d.cut, d.lag], [0, 0, 0, 0, true, d.gain > 0, MAP_TIME_CUT_V, h.lag]);
  assert.equal(d.noPred, h.used[SHAPE_SCENE].none);
  assert.deepEqual(m.nextShape[0], d, "朝の数の nextShape は時刻そろえ");
  for (const lv of [SHAPE_STATION, MAP_ALL_LEVEL, "駅×一手", ""]) assert.equal(shapeDailyTimeOf(h, lv), null, `段 ${lv || "空"} は null`);
  assert.equal(shapeDailyTimeOf({ ...h, n: 0 }, SHAPE_SCENE), null);
  assert.deepEqual(MAP_TIME_LEVELS, [MAP_ALL_LEVEL, SHAPE_STATION, MAP_SUB_LEVEL, SHAPE_SCENE], "数える段の並び");
});
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
