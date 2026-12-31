// npx tsx scripts/lib/__tests__/map-tree.test.ts
// 2026-12-28 作業員W1（台帳 #2004）: 地図の木（scripts/lib/map-tree.ts）と書き手（scripts/map-tree-build.ts）の試験（作り物の行だけ・お客様の文は入れない）
//   構造を見る: 4段の節と親・当てはまる番の分母（申込以降を外す・駅なし・地図に無い駅）・穴の数・通なし・終わり（申込・失注・止まり・まだ）・
//   薄い節＝番と会話の両方と上の段へ戻す読み・次の駅の数 [番, 申込まで, 会話]・一手の後の返事・ゴールへの一手／
//   網（合流・後退・繰り返し・申込への一番太い道・鎖の見込み・葉）／当てはまり（その会話を除く・段ごと・2手先・申込30日の Brier。
//   2026-12-31 #2098 から正は時刻をそろえた数え＝fit・その会話を除く数えは参考＝fitLoo・時刻の中身は map-time-cut.test.ts）／
//   表の行と記録の番の結び（送信の時刻・本人と確かめた一手・従業員の行は入れない）／木にも行にも会話 id が入らない／夜だけ書く門
import assert from "node:assert/strict";
import { buildMapTree, mapTreeAdvancedOf, mapTreeApplicable, mapTreeFitOf, mapTreeLinesOf, mapTreeNetworkOf, mapTreeNextOf, mapTreeQualityRow, mapTreeNamesOf, mapTreeSnapshotOf, mapTreeSnapshotFileOf, type MapTreeFitSample, type MapTreeRow,
  MAP_TREE_NODES_COLS, MAP_TREE_NODES_CONFLICT, MAP_TREE_NODES_TABLE, mapTreeFollowupOf, mapTreeNodeRecordsOf, mapTreeNodesMissing, writeMapTreeNodes, type MapTreeNodesClient, mapTreeRowKeysOf,
  MAP_TREE_NODES_OPT_COLS, mapTreeNodesColMissing, mapTreeByConvInOf } from "../map-tree";
import { MAP_TREE_BY_CONV_IN_TABLE, MAP_TREE_FOLLOWUP_SCENE, MAP_TREE_JOIN, MAP_TREE_NODES_TABLE as KEY_NODES_TABLE, MAP_TREE_V, mapTreeDayOf } from "../../../app/lib/map-tree-key";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROUTE_NODES } from "../../../app/lib/apply-route-map";
import { MAP_TREE_METRIC, MAP_TREE_NO_KIND, MAP_TREE_NO_SCENE, MAP_TREE_REPLY_OPEN, mapTreeThick, type MapTreeNode } from "../../../app/lib/map-tree-key";
import { mapTreeJsonOf, mapTreeRowsOf, mapVersionOf, MAP_TREE_TABLE_COLS, type MapTreeTableRow } from "../../map-tree-build";
import { nightWriteOk } from "../../station-expect-build";

const T0 = Date.parse("2026-12-01T00:00:00.000Z");
const R = (o: Partial<MapTreeRow> & { conv: string }): MapTreeRow => ({
  atMs: T0, station: "pickup", scene: "cost", ck: "question", nck: "thanks", act: "reply:answer", actOwn: true,
  actKind: "reply", aixType: null, later: [], stage: "open", ap30: false, direction: "前進", linked: true, ...o,
});
const node = (b: ReturnType<typeof buildMapTree>, key: string) => b.nodes.find((x) => x.key === key);

// 次の駅・前に進んだ・当てはまる番（純関数）
{
  assert.equal(mapTreeNextOf({ later: ["proposing", "estimate"], stage: "lost" }), "proposing", "実際に変わった駅が先");
  assert.equal(mapTreeNextOf({ later: [], stage: "won" }), "applying");
  assert.equal(mapTreeNextOf({ later: [], stage: "applied" }), "applying");
  assert.equal(mapTreeNextOf({ later: [], stage: "lost" }), "end:lost");
  assert.equal(mapTreeNextOf({ later: [], stage: "stalled" }), "end:stalled");
  for (const s of ["open", "viewed", "viewing_set", null]) assert.equal(mapTreeNextOf({ later: [], stage: s }), "end:open", `まだ ${s}`);
  assert.equal(mapTreeAdvancedOf("pickup", "proposing"), true);
  assert.equal(mapTreeAdvancedOf("proposing", "pickup"), false, "後退");
  assert.equal(mapTreeAdvancedOf("viewed", "applying"), true);
  assert.equal(mapTreeAdvancedOf("pickup", "end:lost"), false);
  assert.equal(mapTreeApplicable({ direction: "申込以降" }), false);
  assert.equal(mapTreeApplicable({ direction: null }), true);
}

// 木の形・分母・穴・通なし・終わり
{
  const rows: MapTreeRow[] = [
    R({ conv: "c1", later: ["proposing"] }),
    R({ conv: "c1", station: null, linked: false }), // 駅なし（結べない）
    R({ conv: "c1", station: null }), // 駅なし（結べた）
    R({ conv: "c2", direction: "申込以降" }), // 当てはまらない
    R({ conv: "c2", station: "nowhere" }), // 地図に無い駅
    R({ conv: "c3", scene: "other", ck: null, act: "aix:property_send", actOwn: false, actKind: "aix", aixType: null }), // 場面なし・通なし・本人と確かめていない一手・AIX の種類なし
    R({ conv: "c3", stage: "won", ap30: true, actKind: "both", aixType: "property_send" }),
    R({ conv: "c4", stage: "lost", act: null }), // 一手なし
    R({ conv: "c4", stage: "stalled", nck: null, ap30: null }),
    R({ conv: "c5", stage: "viewed" }),
  ];
  const b = buildMapTree(rows);
  assert.deepEqual(b.fill, {
    rows: 10, afterApply: 1, applicable: 9, noStation: 2, noStationUnlinked: 1, unknownStation: 1, placed: 6,
    noScene: 1, noKind: 1, noAct: 1, actNoise: 1, aixTurns: 2, aixNoType: 1, linked: 8,
  });
  assert.deepEqual(b.record, { from: "2026-12-01", to: "2026-12-01", rows: 10, convs: 5 });
  const st = node(b, "pickup")!;
  assert.equal(st.depth, 1);
  assert.equal(st.parent, null);
  assert.equal(st.n, 6);
  assert.equal(st.convs, 4);
  assert.deepEqual(st.next, { proposing: [1, 0, 1], "end:lost": [1, 0, 1], applying: [1, 1, 1], "end:stalled": [1, 0, 1], "end:open": [2, 0, 2] });
  assert.equal(st.reached, 1);
  assert.equal(st.finished, 3, "won・lost・stalled");
  assert.equal(st.advanced, 2, "proposing と申込");
  assert.equal(st.ap30N, 5);
  assert.equal(st.ap30, 1);
  // 2段目: 場面なしは「駅:（場面なし）」・3段目: 通なし・4段目: 本人と確かめた一手だけ
  const ns = node(b, `pickup:${MAP_TREE_NO_SCENE}`)!;
  assert.equal(ns.depth, 2);
  assert.equal(ns.scene, MAP_TREE_NO_SCENE);
  assert.equal(ns.parent, "pickup");
  const nk = node(b, `pickup:${MAP_TREE_NO_SCENE} > ${MAP_TREE_NO_KIND}`)!;
  assert.equal(nk.depth, 3);
  assert.equal(nk.ck, MAP_TREE_NO_KIND, "竹内さんが続けて送った番は通なしで数える（落とさない）");
  assert.equal(b.nodes.filter((x) => x.depth === 4 && x.key.startsWith(`pickup:${MAP_TREE_NO_SCENE}`)).length, 0, "本人と確かめていない一手は4段目に入れない");
  const leaf = node(b, "pickup:cost > question > reply:answer")!;
  assert.equal(leaf.depth, 4);
  assert.equal(leaf.parent, "pickup:cost > question");
  assert.equal(leaf.act, "reply:answer");
  assert.equal(leaf.n, 4, "一手なしの番は4段目に入らない");
  assert.deepEqual(leaf.nextReply, { thanks: 3, [MAP_TREE_REPLY_OPEN]: 1 });
  assert.deepEqual(node(b, "pickup:cost")!.nextReply, {}, "一手の後の返事は4段目だけ");
  assert.equal(node(b, "pickup:cost")!.goalAct, "reply:answer", "申込まで行った番の本人の一手");
  assert.equal(leaf.goalAct, null);
  // 厚い節（駅 6番・駅:場面 と通 5番・4会話）はそのまま読み、薄い節は数の足りる一番細かい上の段へ戻して読む
  assert.deepEqual(Object.fromEntries(b.nodes.map((x) => [x.key, x.readKey])), {
    pickup: "pickup", "pickup:cost": "pickup:cost", "pickup:cost > question": "pickup:cost > question",
    "pickup:cost > question > reply:answer": "pickup:cost > question", // 4番＝薄い
    [`pickup:${MAP_TREE_NO_SCENE}`]: "pickup", [`pickup:${MAP_TREE_NO_SCENE} > ${MAP_TREE_NO_KIND}`]: "pickup",
  });
  assert.deepEqual(b.depth.map((d) => [d.thick, d.backoff]), [[1, 0], [1, 1], [1, 1], [0, 1]]);
  // 会話 id は木にも行にも入らない
  const json = JSON.stringify(b), lines = mapTreeLinesOf(b).join("\n");
  for (const c of ["c1", "c2", "c3", "c4", "c5"]) { assert.ok(!json.includes(`"${c}"`), c); assert.ok(!lines.includes(c), c); }
  assert.ok(lines.includes("当てはまる番 9（申込以降 1 は外す）・木に入った番 6（66.7%）・駅なし 2（うち記録の番に結べない 1）・地図に無い駅 1"), lines);
  assert.ok(lines.includes("通なし 1・一手なし 1・本人と確かめていない一手 1（4段目に入れない）・AIX の種類なし 1/2"), lines);
}

// 薄い節＝番と会話の両方・上の段へ戻す読み・会話が足りない節の数
{
  const rows: MapTreeRow[] = [];
  for (let i = 0; i < 6; i++) rows.push(R({ conv: "h1", station: "hearing", scene: "cost", later: ["pickup"] })); // 1つの会話で6番
  for (const c of ["h2", "h3", "h4"]) for (let i = 0; i < 2; i++) rows.push(R({ conv: c, station: "hearing", scene: "conditions", later: ["pickup"] }));
  const b = buildMapTree(rows);
  assert.equal(node(b, "hearing")!.readKey, "hearing");
  assert.ok(mapTreeThick(node(b, "hearing")!.n, node(b, "hearing")!.convs));
  assert.equal(node(b, "hearing:cost")!.readKey, "hearing", "1つの会話の6番は薄い＝駅へ戻す");
  assert.equal(node(b, "hearing:cost > question")!.readKey, "hearing", "2段上へ戻す");
  assert.equal(node(b, "hearing:conditions")!.readKey, "hearing:conditions", "3会話の6番は厚い");
  assert.equal(node(b, "hearing:conditions > question > reply:answer")!.readKey, "hearing:conditions > question > reply:answer");
  const d2 = b.depth.find((d) => d.depth === 2)!;
  assert.deepEqual(d2, { depth: 2, nodes: 2, thick: 1, turns: 12, thickTurns: 6, backoff: 1, thinByConvs: 1 });
  assert.deepEqual(node(b, "hearing")!.next, { pickup: [12, 0, 4] });
  // 会話の線を 1 にすると、1つの会話の節も厚い
  const b1 = buildMapTree(rows, { thinConvs: 1 });
  assert.equal(b1.thinConvs, 1);
  assert.equal(node(b1, "hearing:cost")!.readKey, "hearing:cost");
  assert.equal(b1.depth.find((d) => d.depth === 2)!.thinByConvs, 0);
  // 厚い節だけ quality_daily の行に入る・作った時刻
  const q = mapTreeQualityRow(b, "2026-12-28", "2026-12-28T13:00:00.000Z");
  assert.equal(q.metric, MAP_TREE_METRIC);
  assert.equal(q.scope, "all");
  assert.equal(q.source, "map-tree-build");
  assert.equal(q.n, 12);
  assert.equal((q.detail as { built_at: string }).built_at, "2026-12-28T13:00:00.000Z");
  const qn = (q.detail as { nodes: MapTreeNode[] }).nodes;
  assert.ok(qn.length > 0 && qn.every((x) => mapTreeThick(x.n, x.convs)), "厚い節だけ");
  assert.ok(!qn.some((x) => x.key.startsWith("hearing:cost")));
  assert.equal(q.value, Math.round((qn.length / b.nodes.length) * 1000) / 10);
}

// 網: 合流・後退・繰り返し・申込への一番太い道・鎖の見込み
{
  const nd = (station: string, n: number, convs: number, next: Record<string, [number, number, number]>, reached = 0): MapTreeNode => ({
    key: station, origin: "takeuchi", depth: 1, station, scene: null, ck: null, act: null, parent: null, n, convs, advanced: 0, reached, finished: 0, ap30: 0, ap30N: 0,
    next, nextReply: {}, goalAct: null, readKey: station,
  });
  const nodes = [
    nd("pickup", 20, 6, { proposing: [12, 3, 5], estimate: [5, 2, 4], "end:lost": [3, 0, 3] }, 5),
    nd("proposing", 20, 6, { pickup: [10, 2, 5], estimate: [6, 3, 4], applying: [4, 4, 3] }),
    nd("estimate", 10, 5, { applying: [5, 5, 4], proposing: [5, 1, 3] }),
    nd("hearing", 4, 2, { pickup: [4, 0, 2] }), // 薄い駅
  ];
  const n = mapTreeNetworkOf(nodes);
  assert.equal(n.edges, 9);
  assert.equal(n.thickEdges, 6, "番が5未満の枝（end:lost・proposing→applying・hearing→pickup）は厚くない");
  assert.deepEqual(n.merges, [{ to: "estimate", from: ["pickup", "proposing"] }, { to: "proposing", from: ["estimate", "pickup"] }]);
  assert.deepEqual(n.backEdges, [["proposing", "pickup", 10], ["estimate", "proposing", 5]]);
  assert.deepEqual(n.traces.map((t) => [t.from, t.path.join(">"), t.end]), [
    ["pickup", "pickup>proposing>pickup", "loop"],
    ["proposing", "proposing>pickup>proposing", "loop"],
    ["estimate", "estimate>applying", "applying"],
  ], "薄い駅（hearing）はたどらない・同じ番の枝は鍵の順");
  assert.deepEqual(n.best, [
    { from: "pickup", path: ["pickup", "estimate", "applying"], steps: 2, p: 0.125 },
    { from: "proposing", path: ["proposing", "estimate", "applying"], steps: 2, p: 0.15 },
    { from: "estimate", path: ["estimate", "applying"], steps: 1, p: 0.5 },
  ]);
  assert.deepEqual(n.reach, {
    hearing: { chain: 0.738, actual: 0, n: 4 }, pickup: { chain: 0.738, actual: 0.25, n: 20 },
    proposing: { chain: 0.846, actual: 0, n: 20 }, estimate: { chain: 0.923, actual: 0, n: 10 },
  });
  assert.deepEqual(n.leaves, { thick: 0, reachApply: 0, stepsMedian: null, stepsMax: 0 });
  // 会話の線: 会話が足りない枝は厚くない
  const n2 = mapTreeNetworkOf([nd("estimate", 10, 5, { applying: [5, 5, 2], proposing: [5, 1, 3] })]);
  assert.equal(n2.thickEdges, 1);
  assert.deepEqual(n2.best, [], "申込への枝が2会話だけ＝道にしない");
}

// 当てはまり（その会話を除く）: 駅だけでは外れ、場面の段で当たる作り
{
  const rows: MapTreeRow[] = [];
  for (const c of ["a1", "a2", "a3", "a4"]) for (let i = 0; i < 5; i++) rows.push(R({ conv: c, station: "proposing", scene: "cost", later: ["estimate", "viewing_arrange"], ap30: true }));
  for (const c of ["b1", "b2", "b3", "b4"]) for (let i = 0; i < 5; i++) rows.push(R({ conv: c, station: "proposing", scene: "viewing", later: ["interested", "pickup"], ap30: false }));
  const b = buildMapTree(rows);
  // 2026-12-31 #2098（KB b1092e9e）: 正は時刻をそろえた数え（b.fit）。ここの行は全部同じ時刻＝その番の時に本番が読めた表は空＝全部読めない
  //   （時刻をそろえた数えの中身は scripts/lib/__tests__/map-time-cut.test.ts）。下はその会話を除く古い数え（参考・b.fitLoo）の確かめ
  assert.deepEqual([b.fit.cut, b.fit.lag], ["time-cut@1", "作り直し 22:25・表 01:50（JST）"]);
  assert.deepEqual(b.fit.next1["駅"], { n: 40, hit: 0, pct: 0, noPred: 40 }, "同じ時刻の行だけ＝本番の表に前の番が無い");
  assert.deepEqual([b.fit.ap30["駅"].n, b.fit.ap30["駅"].noPred], [0, 40]);
  const f = b.fitLoo!;
  assert.equal(f.cut, "loo");
  assert.deepEqual(f.next1["駅"], { n: 40, hit: 0, pct: 0, noPred: 0 }, "その会話を除くと駅の段は逆の答え（自分の会話で当てない）");
  for (const l of ["駅:場面", "お客様の通", "一手"]) assert.deepEqual(f.next1[l], { n: 40, hit: 40, pct: 100, noPred: 0 }, l);
  assert.deepEqual(f.next2.naive, { n: 40, hit: 0, pct: 0, noPred: 0 });
  assert.deepEqual(f.next2.treeDirect, { n: 40, hit: 40, pct: 100, noPred: 0 });
  assert.deepEqual(f.next2.treeChain, { n: 40, hit: 0, pct: 0, noPred: 40 }, "1手先の駅に番が無い＝読めない");
  assert.equal(f.ap30["全部"].brier, 0.3265);
  assert.equal(f.ap30["駅"].brier, 0.3265);
  for (const l of ["駅:場面", "お客様の通", "一手"]) assert.equal(f.ap30[l].brier, 0, l);
  assert.equal(f.ap30["駅"].n, 40);
  assert.equal(f.ap30["駅"].convs, 8);
  // 会話が足りない段は使わない: 場面ごとに3会話（除くと2会話）なら駅の段へ戻す
  const few = rows.filter((r) => r.conv !== "a4" && r.conv !== "b4");
  const g = buildMapTree(few).fitLoo!;
  assert.equal(g.next1["駅:場面"].hit, 0, "除いた後に2会話＝薄い＝駅の段（逆の答え）");
  assert.equal(buildMapTree(few, { thinConvs: 2 }).fitLoo!.next1["駅:場面"].hit, 30, "会話の線を 2 にすると場面の段で当たる");
  // 申込以降の番・駅の無い番は当てはまりに入らない（時刻をそろえた数えも、その会話を除く数えも）
  const hb = buildMapTree([...rows, R({ conv: "z1", direction: "申込以降", later: ["estimate"] }), R({ conv: "z1", station: null, later: ["estimate"] })]);
  assert.deepEqual([hb.fit.next1["駅"].n, hb.fitLoo!.next1["駅"].n], [40, 40]);
  // 純関数を直接: 鍵の無い番・y の無い番
  const s: MapTreeFitSample[] = [{ conv: "x", keys: ["pickup", "pickup:cost", "pickup:cost > question", null], y1: null, y2: null, ap30: null }];
  const e = mapTreeFitOf(s);
  assert.equal(e.next1["駅"].n, 0);
  assert.equal(e.ap30["駅"].brier, null);
}

// 表の行と記録の番の結び（送信の時刻 ±2分）・本人と確かめた一手・従業員の行は入れない・地図の版
{
  const cid = "abcdef12-0000-4000-8000-000000000001";
  const base: MapTreeTableRow = {
    conversation_id: cid, turn_at: "2026-12-01T00:00:00.000Z", route_node: "pickup", scene: "cost", customer_kind: "question", next_customer_kind: "thanks",
    act_kind: "reply", aix_type: null, outcome_stage: "open", outcome: { at: "2026-12-01T00:05:00.000Z", win: { apply30: false } }, direction: "前進", later: [{ n: "proposing" }, null, { n: "estimate" }],
  };
  const trows: MapTreeTableRow[] = [
    { ...base, map_version: "m1" },
    { ...base, writer: "employee", turn_at: "2026-12-01T01:00:00.000Z", outcome: { at: "2026-12-01T01:05:00.000Z", win: null } }, // 従業員の行は入れない
    { ...base, map_version: "m1", turn_at: "2026-12-02T00:00:00.000Z", outcome: { at: "2026-12-02T00:05:00.000Z", win: null }, later: null },
    { ...base, map_version: "m2", conversation_id: "zzzzzzzz-0000-4000-8000-000000000002", outcome: { at: "2026-12-01T00:05:00.000Z", win: { apply30: true } } },
  ];
  const turns = [
    { conv: "abcdef12", at: "2026-12-01T00:05:30.000Z", act: "reply:answer", writerSrc: "device", moves: { sent_line: 1 } },
    { conv: "abcdef12", at: "2026-12-02T00:05:10.000Z", act: "reply:promise", writerSrc: "style" }, // 書き手が推定＝本人と確かめていない
    { conv: "abcdef12", at: "2026-12-01T01:05:00.000Z", act: "reply:wait", writerSrc: "device" }, // 従業員の行の番（結ばない）
  ];
  const { rows, link } = mapTreeRowsOf(trows, turns);
  assert.equal(rows.length, 3);
  assert.deepEqual(link, { rows: 3, linked: 2, send: 2, fallback: 0, unmatched: { noConv: 1, noSendAt: 0, noTurnNear: 0, collision: 0 } });
  assert.deepEqual(rows.map((r) => [r.conv, r.act, r.actOwn, r.linked, r.ap30, r.later.join(">")]), [
    ["abcdef12", "reply:answer", true, true, false, "proposing>estimate"],
    ["abcdef12", "reply:promise", false, true, null, ""],
    ["zzzzzzzz", null, false, false, true, "proposing>estimate"],
  ]);
  assert.equal(rows[0].atMs, Date.parse("2026-12-01T00:00:00.000Z"));
  assert.equal(rows[0].origin, "takeuchi");
  assert.equal(mapVersionOf(trows, "fb"), "m1");
  assert.equal(mapVersionOf([{ ...base }], "fb"), "fb");
  // 昼の写しの行（conv＝頭8字）も同じに読む
  const { rows: r2 } = mapTreeRowsOf([{ ...base, conversation_id: undefined, conv: "abcdef12" }], turns);
  assert.equal(r2[0].act, "reply:answer");
  // 木の json に会話 id も会話の頭も入らない・要る列に本文や埋め込みが無い
  const json = mapTreeJsonOf(buildMapTree(rows), "2026-12-28T13:00:00.000Z", { rows: "file", link });
  assert.ok(!json.includes("abcdef12") && !json.includes("zzzzzzzz") && !json.includes(cid));
  assert.ok(json.startsWith('{"built_at":"2026-12-28T13:00:00.000Z"'));
  for (const c of MAP_TREE_TABLE_COLS) assert.ok(!/situation|embedding|text|staff_reason/.test(c), c);
}

// 書く門: JST 22〜8時だけ（昼の書き込みをしない・時刻を渡す純関数で見る）
{
  const jst = (h: number, m = 0) => Date.parse(`2026-12-28T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`);
  for (const h of [9, 12, 15, 21]) assert.equal(nightWriteOk(jst(h)), false, `${h}時は書かない`);
  for (const h of [22, 23, 0, 3, 8]) assert.equal(nightWriteOk(jst(h, 30)), true, `${h}時台は書く`);
}
// 2026-12-28 #2004 ④: 駅の名前（木に出る駅と次の駅だけ・地図の名前・名前の無い駅は入れない）と試験の写し（厚い節だけ・除いた会話の数・会話 id なし）
{
  const rows: MapTreeRow[] = Array.from({ length: 6 }, (_, i) => R({ conv: `cv-n${i}`, later: i < 4 ? ["proposing"] : [] }));
  const b = buildMapTree(rows, { thinN: 5, thinConvs: 3 });
  assert.deepEqual(mapTreeNamesOf(b.nodes, { pickup: { name: "ピ" }, proposing: { name: "提" }, x: { name: "外" }, applying: { name: "" } }), { pickup: "ピ", proposing: "提" }, "木に出る駅だけ・名前の無い駅は入れない");
  assert.equal(b.names.pickup, ROUTE_NODES.pickup.name, "既定は今の地図の名前");
  assert.equal(b.names.proposing, ROUTE_NODES.proposing.name, "次の駅の名前も");
  assert.equal(Object.prototype.hasOwnProperty.call(b.names, "end:open"), false, "終わりは名前に入れない（読む側の MAP_TREE_END_JA）");
  assert.deepEqual((mapTreeQualityRow(b, "2026-12-28", "2026-12-28T13:00:00.000Z").detail as { names?: unknown }).names, b.names, "quality_daily の detail にも名前");
  const snap = mapTreeSnapshotOf(b, "2026-12-28T13:00:00.000Z", 7);
  assert.equal(snap.excludedConvs, 7);
  const sn = snap.nodes as MapTreeNode[];
  assert.ok(sn.length > 0 && sn.every((x) => mapTreeThick(x.n, x.convs, b.thinN, b.thinConvs)), "厚い節だけ");
  const file = mapTreeSnapshotFileOf(snap);
  assert.ok(file.includes("export const MAP_TREE_SNAPSHOT: unknown = {") && !file.includes("cv-n"), "会話 id を入れない");
  const body = file.split("\n").filter((l) => !l.startsWith("//")).join("\n").replace("export const MAP_TREE_SNAPSHOT: unknown = ", "return ");
  assert.deepEqual(new Function(body)(), JSON.parse(JSON.stringify(snap)), "ファイルの中身は写しと同じ物");
}
// 2026-12-28 #2004 ⑦: 表 map_tree_nodes（竹内さんの OK・当てるのは統括役）。列は migrate-schema の CREATE TABLE と同じ順・RLS 有効と取り上げ・本線の全部の節＋同じ晩の追客の枝
{
  const src = readFileSync(join(__dirname, "..", "..", "..", "app", "api", "migrate-schema", "route.ts"), "utf8");
  const i = src.indexOf(`CREATE TABLE IF NOT EXISTS ${MAP_TREE_NODES_TABLE} (`);
  assert.ok(i > 0, "migrate-schema に表がある");
  const body = src.slice(i, src.indexOf(");", i));
  const cols = body.split(/\r?\n/).slice(1).map((l) => l.trim()).filter((l) => l && !l.startsWith("PRIMARY KEY")).map((l) => l.split(/\s+/)[0]);
  assert.deepEqual(cols, [...MAP_TREE_NODES_COLS], "列は DDL と同じ順");
  assert.ok(body.includes("PRIMARY KEY (day, origin, key)") && MAP_TREE_NODES_CONFLICT === "day,origin,key", "upsert の鍵＝主の鍵");
  assert.ok(src.includes(`ALTER TABLE ${MAP_TREE_NODES_TABLE} ENABLE ROW LEVEL SECURITY;`) && src.includes(`REVOKE ALL ON ${MAP_TREE_NODES_TABLE} FROM anon, authenticated;`), "RLS 有効・anon と authenticated から取り上げ");
  assert.ok(!new RegExp(`ALTER TABLE ${MAP_TREE_NODES_TABLE} DISABLE`).test(src));
  for (const c of MAP_TREE_NODES_COLS) assert.ok(!/text$|situation|embedding|customer|conversation/.test(c), `本文・会話の列を作らない: ${c}`);

  const rows: MapTreeRow[] = Array.from({ length: 6 }, (_, k) => R({ conv: `cv-r${k}`, later: k < 4 ? ["proposing"] : [] }));
  const b = buildMapTree(rows, { thinN: 5, thinConvs: 3, mapFp: "fx" });
  const BUILT = "2026-12-28T14:00:00.000Z", NOW = Date.parse(BUILT) + 3_600_000;
  const fuNode = (key: string, depth: 2 | 3 | 4, o: Partial<MapTreeNode> = {}): MapTreeNode => ({
    key, origin: "takeuchi", depth, station: "pickup", scene: MAP_TREE_FOLLOWUP_SCENE, ck: depth >= 3 ? "黙って3〜7日" : null, act: depth === 4 ? "aix:property_recommendation" : null,
    parent: depth === 2 ? "pickup" : key.split(" > ").slice(0, -1).join(" > "), n: 8, convs: 4, advanced: 2, reached: 1, finished: 3, ap30: 1, ap30N: 6,
    next: { proposing: [3, 1, 2] }, nextReply: { "返した（48時間内）": 5, "返さない": 3 }, goalAct: null, readKey: key, ...o,
  });
  const k2 = `pickup:${MAP_TREE_FOLLOWUP_SCENE}`;
  const fuJson = (o: Record<string, unknown> = {}) => JSON.stringify({ v: MAP_TREE_V, built_at: BUILT, mapFp: "fx", thinN: 5, thinConvs: 3, nodes: [
    fuNode(k2, 2), fuNode(`${k2} > 黙って3〜7日`, 3), fuNode(`${k2} > 黙って3〜7日 > aix:property_recommendation`, 4, { n: 2, convs: 2 }),
    { ...fuNode("pickup:cost", 2), scene: "cost" }, { key: "broken" },
  ], ...o });
  // 追客の枝の json: 同じ版・同じ地図の指紋・同じ晩の時だけ・形が合って追客の枝の節だけ
  const fu = mapTreeFollowupOf(fuJson(), { nowMs: NOW, mapFp: "fx" });
  assert.ok("nodes" in fu && fu.nodes.length === 3, JSON.stringify("why" in fu ? fu : fu.nodes.length));
  for (const [why, t, fp] of [["無い", null, "fx"], ["読めない", "{", "fx"], ["版", fuJson({ v: "x" }), "fx"], ["指紋", fuJson(), "fy"], ["古い", fuJson({ built_at: "2026-12-27T00:00:00.000Z" }), "fx"], ["頭", fuJson({ thinN: 0 }), "fx"]] as const) {
    const r = mapTreeFollowupOf(t, { nowMs: NOW, mapFp: fp });
    assert.ok("why" in r, `${why} は入れない`);
  }
  // 表の行: 列は全部・本線の全部の節（厚いかの印）＋追客の枝・同じ鍵と追客でない節は捨てて数える・会話 id なし
  const recs = mapTreeNodeRecordsOf(b, { day: "2026-12-28", builtAt: BUILT, followup: "nodes" in fu ? { ...fu, nodes: [...fu.nodes, { ...fu.nodes[0] }, { ...fuNode("pickup:x", 2), scene: "x" }] } : null });
  assert.equal(recs.rows.length, b.nodes.length + 3);
  assert.deepEqual([recs.followup, recs.dropped], [3, 2], "同じ鍵（1）と追客でない節（1）を捨てる");
  // 2026-12-28 #2003: 後から足す列（by_conv＝会話で数えた申込）も行に入る（列が無い晩は書き手が外す）。後から足す列は CREATE TABLE の列と重ならない
  for (const r of recs.rows) assert.deepEqual(Object.keys(r).sort(), [...MAP_TREE_NODES_COLS, ...MAP_TREE_NODES_OPT_COLS].sort());
  assert.ok(MAP_TREE_NODES_OPT_COLS.every((c) => !(MAP_TREE_NODES_COLS as readonly string[]).includes(c) && !(cols as readonly string[]).includes(c)), "後から足す列は CREATE TABLE に無い（足すのは ADD COLUMN の1行）");
  assert.deepEqual(recs.rows.find((r) => r.key === "pickup")!.by_conv, node(b, "pickup")!.byConv, "本線の節は会話で数えた申込をそのまま");
  assert.ok(recs.rows.filter((r) => r.branch === "followup").every((r) => r.by_conv === null), "追客の枝の json の節（会話で数えた申込が無い）は null");
  assert.ok(recs.rows.filter((r) => r.branch === "reply").length === b.nodes.length && recs.rows.filter((r) => r.branch === "followup").every((r) => r.scene === MAP_TREE_FOLLOWUP_SCENE));
  assert.ok(recs.rows.every((r) => r.day === "2026-12-28" && r.built_at === BUILT && r.is_current && r.v === MAP_TREE_V && r.map_fp === "fx"));
  const leaf = recs.rows.find((r) => r.depth === 4 && r.branch === "followup")!;
  assert.deepEqual([leaf.thick, leaf.next_reply["返さない"]], [false, 3], "追客の枝の厚さは枝の json の線で・返事の数はそのまま");
  assert.equal(recs.rows.find((r) => r.key === "pickup")!.thick, true);
  assert.ok(!JSON.stringify(recs.rows).includes("cv-r"), "会話 id を入れない");
  assert.equal(mapTreeNodeRecordsOf(b, { day: "2026-12-28", builtAt: BUILT }).rows.length, b.nodes.length, "追客の枝が無い晩は本線だけ");
  // 書く: 表が無い時は書かない（訳）・ある時は組を upsert して前の組を is_current=false（消さない）・書けない時は投げる
  type Call = [string, ...unknown[]];
  const mk = (o: { probe?: { message: string; code?: string } | null; probeCol?: Record<string, { message: string; code?: string }>; upsert?: { message: string } | null; update?: { message: string } | null }) => {
    const calls: Call[] = [];
    const res = (e: { message: string; code?: string } | null | undefined) => Promise.resolve({ error: e ?? null });
    const client: MapTreeNodesClient = { from: (t: string) => ({
      select: (c: string) => ({ limit: (n: number) => { calls.push(["select", t, c, n]); return res(c === "day" ? o.probe : o.probeCol?.[c]); } }),
      upsert: (rows: unknown[], q: { onConflict: string }) => { calls.push(["upsert", t, rows.length, q.onConflict, rows.every((r) => Object.prototype.hasOwnProperty.call(r, "by_conv"))]); return res(o.upsert); },
      update: (v: Record<string, unknown>) => ({ eq: (c: string, x: unknown) => ({ lt: (c2: string, x2: string) => { calls.push(["update", t, JSON.stringify(v), c, x, c2, x2]); return res(o.update); } }) }),
    }) };
    return { calls, client };
  };
  const run = async () => {
    const miss = mk({ probe: { message: 'relation "public.map_tree_nodes" does not exist', code: "42P01" } });
    assert.deepEqual(await writeMapTreeNodes(miss.client, recs.rows, BUILT), { wrote: 0, skipped: "表 map_tree_nodes がまだ無い" });
    assert.deepEqual(miss.calls.map((c) => c[0]), ["select"], "表が無い時は書かない");
    assert.ok(mapTreeNodesMissing({ message: "Could not find the table 'public.map_tree_nodes' in the schema cache", code: "PGRST205" }) && !mapTreeNodesMissing({ message: "timeout" }));
    const ok = mk({});
    assert.deepEqual(await writeMapTreeNodes(ok.client, recs.rows, BUILT, 4), { wrote: recs.rows.length });
    const ups = ok.calls.filter((c) => c[0] === "upsert");
    assert.equal(ups.length, Math.ceil(recs.rows.length / 4));
    assert.ok(ups.every((c) => c[1] === MAP_TREE_NODES_TABLE && c[3] === MAP_TREE_NODES_CONFLICT));
    assert.deepEqual(ok.calls.at(-1), ["update", MAP_TREE_NODES_TABLE, JSON.stringify({ is_current: false }), "is_current", true, "built_at", BUILT], "前の組は is_current=false だけ");
    await assert.rejects(writeMapTreeNodes(mk({ upsert: { message: "x" } }).client, recs.rows, BUILT), /map_tree_nodes: x/);
    await assert.rejects(writeMapTreeNodes(mk({ probe: { message: "timeout" } }).client, recs.rows, BUILT), /読めない/);
    await assert.rejects(writeMapTreeNodes(mk({ update: { message: "y" } }).client, recs.rows, BUILT), /前の組: y/);
    // 2026-12-28 #2003: 後から足す列は表の確かめの後に1列ずつ確かめる。列がある晩は行のまま・無い晩は行から外して書く（noCols に名前）・読めない時は投げる
    assert.deepEqual(ok.calls.filter((c) => c[0] === "select").map((c) => c[2]), ["day", ...MAP_TREE_NODES_OPT_COLS], "表の確かめ → 後から足す列");
    assert.ok(ups.every((c) => c[4] === true), "列がある晩は by_conv も書く");
    const noCol = mk({ probeCol: { by_conv: { message: "column map_tree_nodes.by_conv does not exist", code: "42703" } } });
    assert.deepEqual(await writeMapTreeNodes(noCol.client, recs.rows, BUILT), { wrote: recs.rows.length, noCols: ["by_conv"] });
    assert.ok(noCol.calls.filter((c) => c[0] === "upsert").every((c) => c[4] === false), "列が無い晩は by_conv を外して書く");
    assert.equal(noCol.calls.at(-1)![0], "update", "列が無くても前の組は is_current=false");
    await assert.rejects(writeMapTreeNodes(mk({ probeCol: { by_conv: { message: "timeout" } } }).client, recs.rows, BUILT), /読めない（by_conv）: timeout/);
    assert.ok(mapTreeNodesColMissing({ message: "Could not find the 'by_conv' column of 'map_tree_nodes' in the schema cache", code: "PGRST204" }) && mapTreeNodesColMissing({ message: "column map_tree_nodes.by_conv does not exist" }));
    assert.ok(!mapTreeNodesColMissing({ message: "timeout" }) && !mapTreeNodesColMissing({ message: 'relation "public.map_tree_nodes" does not exist', code: "42P01" }) && !mapTreeNodesColMissing(null), "表が無い・時間切れは列の無さではない");
  };
  run().then(() => { console.log("map-tree: ok"); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
}
// 2026-12-28 #2012 ①: 返信＋AIX の番（表の act_kind both・記録の一手 aix）は4段目が both:<種類> の別の枝・AIX だけの番と混ざらない・ゴールへの一手も同じ札
{
  const rows = [
    ...Array.from({ length: 3 }, (_, i) => R({ conv: `b${i}`, act: "aix:estimate_sheet", actKind: "both", aixType: "estimate_sheet", stage: "won", ap30: true })),
    ...Array.from({ length: 2 }, (_, i) => R({ conv: `a${i}`, act: "aix:estimate_sheet", actKind: "aix", aixType: "estimate_sheet" })),
    R({ conv: "r0", act: "reply:answer", actKind: "both", aixType: "estimate_sheet" }),
  ];
  const b = buildMapTree(rows, { thinN: 1, thinConvs: 1 });
  const k3 = `pickup:cost${MAP_TREE_JOIN}question`;
  assert.equal(node(b, `${k3}${MAP_TREE_JOIN}both:estimate_sheet`)?.n, 3);
  assert.equal(node(b, `${k3}${MAP_TREE_JOIN}both:estimate_sheet`)?.act, "both:estimate_sheet");
  assert.equal(node(b, `${k3}${MAP_TREE_JOIN}aix:estimate_sheet`)?.n, 2, "AIX だけの番と分ける");
  assert.equal(node(b, `${k3}${MAP_TREE_JOIN}reply:answer`)?.n, 1, "記録に AIX が無い番は記録の一手のまま");
  assert.equal(node(b, k3)?.goalAct, "both:estimate_sheet", "ゴールへの一手も同じ札");
  assert.deepEqual(mapTreeRowKeysOf(rows[0])?.[3], `${k3}${MAP_TREE_JOIN}both:estimate_sheet`, "数える所（#2012 ②）と同じ鍵");
  assert.equal(rows[0].act, "aix:estimate_sheet", "入れた行は書き換えない");
}
// 2026-12-28 #2003: 会話で数えた申込（節の会話のうち申込まで行った会話・次の駅ごとの同じ数・申込まで行かなかった駅は入れない）。番で数えた申込（reached・next の2つ目）は今のまま
{
  const rows = [
    ...Array.from({ length: 2 }, () => R({ conv: "ca", later: ["estimate"], stage: "applied" })),
    R({ conv: "cb", later: ["proposing"], stage: "won" }),
    R({ conv: "cc", later: ["estimate"] }),
    R({ conv: "cd", later: ["viewing_arrange"], stage: "lost" }),
  ];
  const b = buildMapTree(rows);
  const p = node(b, "pickup")!;
  assert.equal(p.reached, 3, "番で数えた申込は今のまま（同じ会話の2番は2）");
  assert.deepEqual(p.byConv, { reached: 2, next: { estimate: 1, proposing: 1 } }, "会話で数えた申込・申込まで行かなかった駅は入れない");
  assert.deepEqual(p.next.estimate, [3, 2, 2], "次の駅の数 [番, 申込まで, 会話] は今のまま");
  assert.deepEqual(Object.keys(p.byConv!.next), [...Object.keys(p.byConv!.next)].sort(), "次の駅は名の順（晩ごとに同じ json）");
  assert.ok(b.nodes.every((x) => !!x.byConv && x.byConv.reached <= x.convs && x.byConv.reached <= x.reached
    && Object.entries(x.byConv.next).every(([k, v]) => v >= 1 && v <= (x.next[k]?.[2] ?? 0) && v <= (x.next[k]?.[1] ?? 0))), "自己点検: 会話で数えた申込は会話の数と番で数えた申込を超えない");
  const js = JSON.stringify(b.nodes);
  assert.ok(!js.includes("\"convSet\"") && !js.includes("reachedConv") && !js.includes("nextConv"), "数えの入れ物（会話の集合）は節に残さない");
}
// 2026-12-28 #2003（竹内さんの OK 問い 5a11a98c「足す（オススメ）」・KB 008d55cd）: 会話で数えた申込の列 by_conv（migrate-schema の ADD COLUMN の1行・当てるのは統括役）と、
//   列に書けた晩だけ quality_daily の detail の節から外して印を置く（正本は列の1つ）。列が無い晩（DDL の前）・表が無い・表に書けない晩は今まで通り
{
  const src = readFileSync(join(__dirname, "..", "..", "..", "app", "api", "migrate-schema", "route.ts"), "utf8");
  const iT = src.indexOf(`CREATE TABLE IF NOT EXISTS ${MAP_TREE_NODES_TABLE} (`);
  for (const c of MAP_TREE_NODES_OPT_COLS) {
    const line = `ALTER TABLE ${MAP_TREE_NODES_TABLE} ADD COLUMN IF NOT EXISTS ${c} JSONB;`;
    assert.ok(src.includes(line) && src.indexOf(line) > iT, `migrate-schema に後から足す列の1行（表の後）: ${c}`);
  }
  assert.ok(src.lastIndexOf("SELECT pg_notify('pgrst', 'reload schema');") > src.indexOf(`ADD COLUMN IF NOT EXISTS by_conv`), "列を足した後にスキーマの読み直し");
  assert.equal(MAP_TREE_NODES_TABLE, KEY_NODES_TABLE, "表の名の正本は map-tree-key（読み手と同じ物）");
  // 置き場の決め: 表に書けて列もある晩だけ列
  assert.equal(mapTreeByConvInOf({ wrote: 12 }), MAP_TREE_BY_CONV_IN_TABLE);
  assert.equal(mapTreeByConvInOf({ wrote: 12, noCols: ["by_conv"] }), undefined, "列が無い晩（DDL の前）は detail の節");
  assert.equal(mapTreeByConvInOf({ wrote: 0, skipped: "表 map_tree_nodes がまだ無い" }), undefined, "表が無い晩は detail の節");
  assert.equal(mapTreeByConvInOf(null), undefined, "表に書けなかった晩は detail の節");
  assert.equal(mapTreeByConvInOf({ wrote: 0 }), undefined, "1節も書いていない晩は detail の節");
  // quality_daily の1行: 列の晩は節から外して印・それ以外は今まで通り（印なし・節に byConv）
  const rows = Array.from({ length: 6 }, (_, k) => R({ conv: `cv-q${k}`, later: k < 4 ? ["proposing"] : [], stage: k < 2 ? "applied" : "open" }));
  const b = buildMapTree(rows, { thinN: 5, thinConvs: 3, mapFp: "fx" });
  const BUILT = "2026-12-28T14:00:00.000Z";
  const old = mapTreeQualityRow(b, "2026-12-28", BUILT);
  const same = mapTreeQualityRow(b, "2026-12-28", BUILT, { byConvIn: undefined });
  const moved = mapTreeQualityRow(b, "2026-12-28", BUILT, { byConvIn: MAP_TREE_BY_CONV_IN_TABLE });
  assert.deepEqual(same, old, "印を渡さない晩は今までと同じ1行");
  const oldNodes = old.detail.nodes as MapTreeNode[], movedNodes = moved.detail.nodes as MapTreeNode[];
  assert.ok(oldNodes.length > 0 && oldNodes.every((x) => !!x.byConv) && !("byConvIn" in old.detail), "今まで: 節に byConv・印なし");
  assert.equal(moved.detail.byConvIn, MAP_TREE_BY_CONV_IN_TABLE);
  assert.ok(movedNodes.every((x) => x.byConv === undefined), "列の晩: 節から外す");
  assert.deepEqual(movedNodes, oldNodes.map(({ byConv: _b, ...x }) => x), "外すのは byConv だけ（ほかの数は同じ）");
  const { nodes: _n1, byConvIn: _i1, ...headMoved } = moved.detail as Record<string, unknown>;
  const { nodes: _n2, ...headOld } = old.detail as Record<string, unknown>;
  assert.deepEqual(headMoved, headOld, "頭（版・時刻・数）は同じ");
  assert.ok(JSON.stringify(moved.detail).length < JSON.stringify(old.detail).length);
  // 表の1組の日＝作った時刻の JST の日（書き手と読み手が同じ物）
  assert.equal(mapTreeDayOf("2026-12-28T14:00:00.000Z"), "2026-12-28");
  assert.equal(mapTreeDayOf("2026-12-28T15:30:00.000Z"), "2026-12-29", "UTC 15時を過ぎたら JST の次の日");
  assert.equal(mapTreeDayOf("2026-12-28T15:30:00.000+00:00"), "2026-12-29", "表の時刻の書き方でも同じ日");
  assert.equal(mapTreeDayOf("x"), null);
  // 書き手の順（構造）: 表を先に書いて置き場を決め、その印で quality_daily の1行を作る・表に書けない時は1行を書いてから投げる・日は mapTreeDayOf
  const SRC = readFileSync(join(__dirname, "..", "..", "map-tree-build.ts"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const fnAt = SRC.indexOf("async function writeMapTree(");
  const body = SRC.slice(fnAt, SRC.indexOf("\n}", fnAt));
  const at = (re: RegExp) => { const m = re.exec(body); assert.ok(m, `書き手に ${re}`); return m!.index; };
  const iDay = at(/const day = mapTreeDayOf\(builtAt\)/);
  const iNodes = at(/await writeMapTreeNodes\(/);
  const iIn = at(/const byConvIn = mapTreeByConvInOf\(w\)/);
  const iRow = at(/mapTreeQualityRow\(b, day, builtAt, \{ byConvIn \}\)/);
  const iUp = at(/from\("quality_daily"\)\.upsert\(row,/);
  const iThrow = at(/if \(tableErr \|\| !w\) throw/);
  assert.ok(iDay < iNodes && iNodes < iIn && iIn < iRow && iRow < iUp && iUp < iThrow, "日 → 表 → 置き場 → 1行 → quality_daily → 表の失敗を投げる の順");
  assert.ok(/try \{ w = await writeMapTreeNodes\(/.test(body) && /catch \(e\) \{ tableErr = e; \}/.test(body), "表の失敗は受け止めて1行を先に書く");
  assert.equal((body.match(/mapTreeQualityRow\(/g) ?? []).length, 1, "quality_daily の1行は1か所で作る");
}
