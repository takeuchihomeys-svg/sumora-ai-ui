// scripts/lib/__tests__/weak-leaf-ledger.test.ts — 弱い葉の台帳（統括役の決め ①②③・2026-12-07 作業員L 2代目）
// 実行: npx tsx scripts/lib/__tests__/weak-leaf-ledger.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isLeafKey, leafKeyOfTitle, holeLeafBackfill, holeLeafBackfillSql, weakLeafOwnerOf, weakLeafRowsOf, leafCoveredByOpen, weakLeafMorningLine, WEAK_LEAF_TITLE_HEAD, HOLE_TITLE_HEAD, mapHoleLedgerClose, mapHoleCloseOn, MAP_HOLE_CLOSE_MIN_AGE_DAYS, idleHoleRowsOf, type HoleOpenRow, type HoleTree } from "../weak-leaf-ledger";
import { rankLeaves, holesOf, HOLE_MISSES, type MapNode, type ForecastItem } from "../../../app/lib/metric-map";
import { AUTO_GAP_CLOSE_RE } from "../pattern-book"; // 2026-12-31 統括役（#2162）: done の文が4点の門の「点検が自分で閉じた印」に当たる
import { DROP_REASON_RE } from "../stall-detectors";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; void name; };

// 実物の題（12/07 朝の開いている地図の穴の行）
const HOLES = [
  { id: 701, title: "地図の穴: pickup:understand/kind=equip/scene=counter_kitchen/miss=field_none", forecast_leaf: null },
  { id: 721, title: "地図の穴: promise:kept_true/kind=pickup", forecast_leaf: null },
  { id: 704, title: "地図の穴: route:progress_60d/station=proposing", forecast_leaf: null },
  { id: 911, title: "地図の穴: route:progress_60d/station=分:move_in_later/miss=left", forecast_leaf: null },
  { id: 642, title: "地図の穴: AIX の番（端末）› 物件 › 物件を送る場面（外れ3/19・返信にした2・先後1）", forecast_leaf: null },
  { id: 900, title: "地図の穴: appeal:by_scene/scene=considering", forecast_leaf: "appeal:by_scene/scene=considering" },
  { id: 990, title: "連携: 届いていない3つ", forecast_leaf: null },
];

t("鍵の形", () => {
  assert.equal(isLeafKey("route:progress_60d/station=分:move_in_later/miss=left"), true);
  assert.equal(isLeafKey("core:conductor_aix_60d/kind=property/scene=ack/miss=reply_not_aix/cause=material"), true);
  assert.equal(isLeafKey("AIX の番（端末）› 物件"), false);
  assert.equal(leafKeyOfTitle("地図の穴: promise:kept_true/kind=pickup"), "promise:kept_true/kind=pickup");
  assert.equal(leafKeyOfTitle(`${WEAK_LEAF_TITLE_HEAD}appeal:by_scene/scene=property_send`), "appeal:by_scene/scene=property_send");
  assert.equal(leafKeyOfTitle("連携: 届いていない3つ"), null);
});

t("② 後入れ: 空の地図の穴だけ・読めない題は一覧へ", () => {
  const r = holeLeafBackfill(HOLES);
  assert.deepEqual(r.updates.map((u) => u.id), [701, 721, 704, 911]);
  assert.deepEqual(r.unreadable.map((u) => u.id), [642]);
  const sql = holeLeafBackfillSql(r.updates);
  assert.equal(sql.split("\n").length, 4);
  assert.match(sql, /WHERE id = 701 AND forecast_leaf IS NULL;/);
});

t("持ち主は受け持ち表から", () => {
  assert.equal(weakLeafOwnerOf("promise:kept_true/kind=pickup/scene=conditions/miss=late", "作業員X").owner, "作業員L"); // n.promise
  assert.match(weakLeafOwnerOf("promise:kept_true/kind=pickup", "作業員X").why, /n\.promise/);
  assert.equal(weakLeafOwnerOf("appeal:by_scene/scene=property_send/miss=appeal_missed", "作業員X").owner, "作業員A"); // n.appeal
  assert.match(weakLeafOwnerOf("route:closing/kind=x", "作業員X").why, /n\.closing/); // 長い頭が先
  assert.match(weakLeafOwnerOf("route:progress_60d/station=proposing/miss=stuck", "作業員X").why, /route\.path/);
  // 根で当たらない時は材料の道（kind=property → read.on_hand 等）を持つ土台
  const duty = [{ id: "x.hand", owner: "作業員Q", have: ["read.on_hand"] }];
  assert.equal(weakLeafOwnerOf("core:conductor_aix_60d/kind=property/scene=ack", "作業員X", duty).owner, "作業員Q");
  // どちらも無ければ葉の持ち主の案→根の持ち主
  assert.equal(weakLeafOwnerOf("pickup:understand/kind=equip/scene=stove", "作業員R", duty).owner, "作業員R");
});

t("開いた行が葉かその上を指せば受け持ちあり", () => {
  assert.equal(leafCoveredByOpen("promise:kept_true/kind=pickup/scene=cost/miss=late", HOLES), true); // #721 の題が上
  assert.equal(leafCoveredByOpen("appeal:by_scene/scene=considering/miss=appeal_extra", HOLES), true); // forecast_leaf
  assert.equal(leafCoveredByOpen("appeal:by_scene/scene=property_send/miss=appeal_missed/cause=material", HOLES), false);
  assert.equal(leafCoveredByOpen("promise:kept_true/kind=pickup", [{ id: 1, title: "地図の穴: promise:kept_true/kind=pickup", stage: "done" }]), false); // 閉じた行は数えない
  // 下の葉だけを指す行は上の葉を受け持たない
  assert.equal(leafCoveredByOpen("route:progress_60d/station=pickup", [{ id: 2, title: "x", forecast_leaf: "route:progress_60d/station=pickup/miss=left" }]), false);
});

t("③ 足す行: 線以上・開いた行の無い葉・重ねない・多い順・上限", () => {
  const cands = [
    { key: "appeal:by_scene/scene=property_send/miss=appeal_missed/cause=material", n: 10, misses: 10, rootOwner: "作業員A" },
    { key: "appeal:by_scene/scene=property_send/miss=appeal_missed/cause=material", n: 10, misses: 10, rootOwner: "作業員A" }, // 同じ葉が2つの根から
    { key: "promise:kept_true/kind=pickup/scene=conditions/miss=late/cause=judgment", n: 5, misses: 5, rootOwner: "作業員L" }, // #721 が受け持つ
    { key: "route:progress_60d/station=分:screening_concern/miss=stuck", n: 7, misses: 7, rootOwner: "作業員A" },
    { key: "feeling:by_scene/scene=question/miss=feel_extra/cause=misread", n: 4, misses: 4, rootOwner: "作業員A" }, // 線の下
    { key: "AIX の番 › 物件", n: 9, misses: 9, rootOwner: "作業員A" }, // 鍵でない
  ];
  const rows = weakLeafRowsOf(cands, HOLES);
  assert.deepEqual(rows.map((r) => r.leaf), ["appeal:by_scene/scene=property_send/miss=appeal_missed/cause=material", "route:progress_60d/station=分:screening_concern/miss=stuck"]);
  assert.equal(rows[0].title, `${WEAK_LEAF_TITLE_HEAD}appeal:by_scene/scene=property_send/miss=appeal_missed/cause=material`);
  assert.equal(rows[0].owner, "作業員A");
  assert.match(rows[0].next, /外れ 10\/10/);
  // 開いた「弱い葉:」の行があれば作らない（二重防止）
  const again = weakLeafRowsOf(cands, [...HOLES, ...rows.map((r, i) => ({ id: 2000 + i, title: r.title }))]);
  assert.equal(again.length, 0);
  // 上限
  assert.equal(weakLeafRowsOf(cands, HOLES, { maxNew: 1 }).length, 1);
  // 線を変えられる
  assert.equal(weakLeafRowsOf(cands, HOLES, { minMisses: 4 }).some((r) => r.leaf.startsWith("feeling:")), true);
});

t("朝の1行", () => {
  const rows = weakLeafRowsOf([{ key: "appeal:by_scene/scene=property_send/miss=appeal_missed", n: 10, misses: 10, rootOwner: "作業員A" }], []);
  assert.match(weakLeafMorningLine(rows, 3), /今回足す 1（scene=property_send\/miss=appeal_missed→作業員A）・開いた行が既にある葉 3/);
  assert.match(weakLeafMorningLine([], 0), /今回足す 0・開いた行が既にある葉 0/);
});

// ④ 2026-12-31 統括役（台帳 #2162・柱9）: 地図の穴の行を作った点検が自分で閉じる（実物＝12/31 朝の開いた34本・今朝の木（metric_map_nodes 12/31）の n と外れ）
{
  const NOW = Date.parse("2026-12-31T07:03:00+09:00");
  const C = (d: string) => `2026-${d}T22:00:00+09:00`;
  const row = (id: number, key: string, d: string, stage = "todo", title?: string): HoleOpenRow => ({ id, title: title ?? `${HOLE_TITLE_HEAD}${key}`, stage, origin: "found_gap", created_at: C(d), forecast_leaf: key });
  const R = "route:progress_60d", P = "pickup:understand", A = "appeal:by_scene", K = "promise:kept_true", SI = "situation:match";
  const OPEN: HoleOpenRow[] = [
    row(641, "core:conductor_aix_60d/kind=zenryoku_support", "11-23", "on", "地図の穴: AIX の番（端末）› 全力サポート（外れ4/5・全部 手打ちの番を返信にした）"),
    row(701, `${P}/kind=equip/scene=counter_kitchen/miss=field_none`, "11-25"), row(702, `${P}/kind=equip/scene=stove/miss=field_none`, "11-25"),
    row(703, `${P}/kind=equip/scene=counter_kitchen/miss=field_gap`, "11-25"), row(704, `${R}/station=proposing`, "11-25"),
    row(705, `${A}/scene=property_send/miss=appeal_missed/cause=misread`, "11-25"), row(706, `${R}/station=pickup/miss=engaged`, "11-25"),
    row(707, `${A}/scene=property_send/miss=appeal_missed/cause=material`, "11-25"), row(708, `${R}/station=hearing/miss=left`, "11-25"),
    row(709, `${R}/station=viewing_scheduled/miss=engaged`, "11-25"), row(710, `${P}/kind=facts/scene=vacancy/miss=field_none`, "11-25"),
    row(711, `${P}/kind=facts`, "11-25"), row(712, `${R}/station=pickup/miss=stuck`, "11-25"), row(713, `${R}/station=pickup/miss=left`, "11-25"),
    row(714, `${R}/station=viewing_arrange/miss=stuck`, "11-25"), row(715, `${K}/kind=pickup/scene=conditions/miss=late/cause=judgment`, "11-25"),
    row(716, `${K}/kind=pickup/scene=conditions/miss=overdue/cause=judgment`, "11-25"), row(717, `${R}/station=分:brought_property`, "11-25"),
    row(718, `${R}/station=inquiry`, "11-25"), row(719, `${R}/station=viewing_arrange`, "11-25"), row(720, `${R}/station=分:screening_concern`, "11-25"),
    row(721, `${K}/kind=pickup`, "11-25"), row(722, `${K}/kind=check`, "11-25"), row(723, `${A}/scene=considering`, "11-25"),
    row(751, `${R}/station=hearing`, "11-26"), row(809, `${K}/kind=contact`, "11-27"), row(810, `${SI}/kind=tv`, "11-27"),
    row(909, `${R}/station=分:condition_change/miss=branch_stay`, "12-02"), row(910, `${R}/station=inquiry/miss=left`, "12-02"),
    row(911, `${R}/station=分:move_in_later/miss=left`, "12-02"), row(980, `${R}/station=viewing_scheduled`, "12-07"), row(1008, `${R}/station=estimate`, "12-08"),
    row(1511, `${SI}/kind=po`, "12-24"),
    { id: 1737, title: "地図の穴: AIX【確認します】acknowledge_check が地図の次の一手の候補（ROUTE_NODES・ROUTE_BRANCHES の aix）に一度も出ない", stage: "todo", origin: "found_gap", created_at: C("12-25"), forecast_leaf: null },
  ];
  // 今朝の木の [n, 外れ]（無い鍵＝木に葉が無い: 641・705・911）
  const NM: Record<string, [number, number]> = {
    [`${P}/kind=equip/scene=counter_kitchen/miss=field_none`]: [67, 67], [`${P}/kind=equip/scene=stove/miss=field_none`]: [20, 20], [`${P}/kind=equip/scene=counter_kitchen/miss=field_gap`]: [4, 4],
    [`${R}/station=proposing`]: [16, 14], [`${R}/station=pickup/miss=engaged`]: [2, 2], [`${A}/scene=property_send/miss=appeal_missed/cause=material`]: [5, 5],
    [`${R}/station=hearing/miss=left`]: [12, 12], [`${R}/station=viewing_scheduled/miss=engaged`]: [6, 6], [`${P}/kind=facts/scene=vacancy/miss=field_none`]: [2, 2],
    [`${P}/kind=facts`]: [840, 6], [`${R}/station=pickup/miss=stuck`]: [5, 5], [`${R}/station=pickup/miss=left`]: [3, 3], [`${R}/station=viewing_arrange/miss=stuck`]: [4, 4],
    [`${K}/kind=pickup/scene=conditions/miss=late/cause=judgment`]: [2, 2], [`${K}/kind=pickup/scene=conditions/miss=overdue/cause=judgment`]: [3, 3],
    [`${R}/station=分:brought_property`]: [21, 7], [`${R}/station=inquiry`]: [15, 7], [`${R}/station=viewing_arrange`]: [9, 7], [`${R}/station=分:screening_concern`]: [6, 2],
    [`${K}/kind=pickup`]: [41, 11], [`${K}/kind=check`]: [9, 0], [`${A}/scene=considering`]: [6, 1], [`${R}/station=hearing`]: [26, 14], [`${K}/kind=contact`]: [1, 1],
    [`${SI}/kind=tv`]: [79, 4], [`${R}/station=分:condition_change/miss=branch_stay`]: [1, 1], [`${R}/station=inquiry/miss=left`]: [7, 7],
    [`${R}/station=viewing_scheduled`]: [7, 7], [`${R}/station=estimate`]: [13, 11], [`${SI}/kind=po`]: [79, 4],
  };
  // 今朝の点検が穴にする鍵（穴の行が無いとして・n 5 以上で外れ 3 以上の葉・弱い駅）
  const HK = Object.entries(NM).filter(([, [nn, m]]) => nn >= 5 && m >= 3).map(([k]) => k);
  const treeOf = (root: string, o: { fresh?: boolean; holeKeys?: string[] } = {}): HoleTree => ({ root, day: "2026-12-31", fresh: o.fresh ?? true,
    nodes: Object.entries(NM).filter(([k]) => k.split("/")[0] === root).map(([key, [nn, m]]) => ({ key, n: nn, misses: m })), holeKeys: (o.holeKeys ?? HK).filter((k) => k.split("/")[0] === root) });
  const TREES = [R, P, A, K, SI, "core:conductor_aix_60d"].map((r) => treeOf(r));
  const got = mapHoleLedgerClose(OPEN, TREES, NOW);
  const by = new Map(got.map((c) => [c.id, c]));
  t("12/31 の朝: 34本のうち閉じる 14（葉が無い 2・番が5未満 9・線の下 3）", () => {
    assert.equal(got.length, 14);
    assert.deepEqual(got.filter((c) => c.stage === "done").map((c) => c.id), [720, 722, 723]);
    assert.deepEqual(got.filter((c) => c.stage === "dropped").map((c) => c.id), [703, 705, 706, 710, 713, 714, 715, 716, 809, 909, 911]);
  });
  t("まだ穴の 18本・段 on の #641・鍵の無い #1737・7日に届かない #1511 は残す", () => {
    for (const id of [701, 702, 704, 707, 708, 709, 711, 712, 717, 718, 719, 721, 751, 810, 910, 980, 1008, 1511, 641, 1737]) assert.ok(!by.has(id), `#${id} を閉じた`);
  });
  t("理由の字: 葉が無い・番が少ない・線の下（数と日の数）", () => {
    assert.match(by.get(705)!.why, /今朝の地図の木（appeal:by_scene・2026-12-31）に葉が無い・3\d日前の行/);
    assert.match(by.get(703)!.why, /今朝の地図で番 4（5 未満＝判断保留・穴の線の外）・外れ 4/);
    assert.match(by.get(722)!.why, /今朝の地図で外れ 0\/9（穴の線 3 の下）/);
  });
  t("今日の木が無い根は判断しない（昨日の木だけ）", () => {
    assert.equal(mapHoleLedgerClose(OPEN, [R, P, A, K, SI].map((r) => treeOf(r, { fresh: false })), NOW).length, 0);
    assert.equal(mapHoleLedgerClose(OPEN, [], NOW).length, 0);
  });
  t("今朝の点検が穴にする鍵は番が少なくても残す（作る側の答えが先）", () => {
    const k = `${P}/kind=equip/scene=counter_kitchen/miss=field_gap`;
    assert.ok(!mapHoleLedgerClose(OPEN, [treeOf(P, { holeKeys: [...HK, k] })], NOW).some((c) => c.id === 703));
  });
  t("外れが線の上で今朝の点検が穴にしない行は閉じない（人が見る）", () => {
    assert.equal(mapHoleLedgerClose(OPEN.filter((r) => r.id === 707), [treeOf(A, { holeKeys: [] })], NOW).length, 0);
  });
  t("todo でない行・7日より新しい行・found_gap でない行は触らない", () => {
    const k = `${K}/kind=check`;
    assert.equal(mapHoleLedgerClose([{ ...row(722, k, "11-25"), stage: "building" }], [treeOf(K)], NOW).length, 0);
    assert.equal(mapHoleLedgerClose([row(722, k, "12-28")], [treeOf(K)], NOW).length, 0);
    assert.equal(mapHoleLedgerClose([{ ...row(722, k, "11-25"), origin: "owner_request" }], [treeOf(K)], NOW).length, 0);
    assert.equal(mapHoleLedgerClose([row(722, k, "11-25")], [treeOf(K)], NOW).length, 1);
    assert.equal(MAP_HOLE_CLOSE_MIN_AGE_DAYS, 7);
  });
  t("1朝の上限（id の小さい順）・止める MAP_HOLE_LEDGER_CLOSE=off", () => {
    assert.deepEqual(mapHoleLedgerClose(OPEN, TREES, NOW, { max: 2 }).map((c) => c.id), [703, 705]);
    assert.equal(mapHoleCloseOn({}), true);
    assert.equal(mapHoleCloseOn({ MAP_HOLE_LEDGER_CLOSE: " OFF " }), false);
  });
  // 前提（作る側）: 地図の穴の行は forecast_leaf で葉の作業に数わる＝今朝の穴を数える時は穴の行を除く（除かないと、閉じた次の朝にまた穴になる行と区別できない）
  t("前提: 穴の行が葉を持つと穴にならない・除くと同じ葉が穴（mapDaily の holeKeys と同じ式）", () => {
    const leaf = `${R}/station=hearing/miss=left`;
    const nodes = [
      { key: R, parent: null, depth: 0, dim: null, val: null, label: "", n: 100, ok: 50, misses: 50, value: 50 },
      { key: `${R}/station=hearing`, parent: R, depth: 1, dim: "station", val: "hearing", label: "", n: 26, ok: 12, misses: 14, value: 46.2 },
      { key: leaf, parent: `${R}/station=hearing`, depth: 2, dim: "miss", val: "left", label: "", n: 12, ok: 0, misses: 12, value: 0 },
    ] as unknown as MapNode[];
    const holeRow = { id: 708, title: `${HOLE_TITLE_HEAD}${leaf}`, stage: "todo", forecast_leaf: leaf, forecast_metric: null } as unknown as ForecastItem;
    const keysOf = (its: ForecastItem[]) => holesOf(rankLeaves(nodes, its), nodes).filter((h) => !h.hold && h.misses >= HOLE_MISSES).map((h) => h.key);
    assert.deepEqual(keysOf([holeRow]), []);
    assert.deepEqual(keysOf([holeRow].filter((it) => !String((it as { title?: string }).title ?? "").startsWith(HOLE_TITLE_HEAD))), [leaf]);
  });
  // 配線（行の頭が // の注記は見ない）: 閉じてから足す・todo の行だけ書き換える・done は4点の門の印・dropped は理由の字・mapDaily が今朝の木と穴の鍵を返す
  const strip = (f: string) => readFileSync(join(__dirname, ...f.split("/")), "utf8").split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join("\n");
  const si = strip("../../self-improve.ts"), mms = strip("../metric-map-server.ts");
  t("配線: 閉じる→足すの順（新しい穴の数えより先）・todo の行だけ・書けた行だけ数える", () => {
    const ci = si.indexOf("mapHoleLedgerClose(mhRows, mp.holeTrees, at.getTime())"), ai = si.indexOf("const maxNew = holesMaxNew(now);");
    assert.ok(ci > 0 && ai > ci);
    assert.ok(si.includes('.eq("id", c.id).eq("stage", "todo").select("id")') && si.includes("if (!ce && (up ?? []).length) closedMh++;"));
    assert.ok(si.includes("flag(\"write\") && mapHoleCloseOn()"));
  });
  t("配線: done は「点検で線の下に戻った（」＝4点の門の点検の閉じ・dropped は理由の字（4点の門に数わらない）", () => {
    assert.ok(si.includes("点検で線の下に戻った（${stamp}・朝の自己改善・#2162）: ${c.why}") && si.includes("閉じた理由: ${c.why}（#2162・作った点検が自分で閉じる）") && si.includes("\\n${prev}"));
    assert.ok(AUTO_GAP_CLOSE_RE.test(`点検で線の下に戻った（12/31 07:03・朝の自己改善・#2162）: ${by.get(722)!.why}`));
    const dr = `[12/31 07:03 朝の自己改善] 閉じた理由: ${by.get(705)!.why}（#2162・作った点検が自分で閉じる）`;
    assert.ok(DROP_REASON_RE.test(dr) && !AUTO_GAP_CLOSE_RE.test(dr));
  });
  t("配線: mapDaily が穴の行を除いた作業で今朝の穴の鍵を数え、根ごとの木と一緒に返す", () => {
    assert.ok(mms.includes("startsWith(HOLE_TITLE_HEAD)") && mms.includes("holesOf(r0, nodes).filter((h) => !h.hold && h.misses >= HOLE_MISSES)"));
    assert.ok(mms.includes("fresh: built || prev.day === day") && mms.includes("...weak.map((w) => w.key)") && mms.includes("return { lines, fix, qd, holes, weakLeaves, holeTrees };"));
  });
}

// 2027-01-02 作業員W1（#2235）: 動いていない地図の穴の行（流れの点検の地図の行に「穴のまま・行だけ」と出す物）
t("動いていない地図の穴の行: todo で progress_at が空か14日より古い物だけ・日数の多い順・段が todo でない行と地図の穴でない行は出さない", () => {
  const NOW = Date.parse("2027-01-02T11:00:00.000Z");
  const ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
  const rows = [
    { id: 701, title: HOLES[0].title, stage: "todo", owner: "作業員W1", progress_at: null, created_at: ago(38) },
    { id: 704, title: HOLES[2].title, stage: "todo", owner: null, progress_at: ago(20), created_at: ago(38) },
    { id: 721, title: HOLES[1].title, stage: "todo", owner: null, progress_at: ago(3), created_at: ago(38) },
    { id: 911, title: HOLES[3].title, stage: "building", owner: null, progress_at: null, created_at: ago(38) },
    { id: 990, title: HOLES[6].title, stage: "todo", owner: null, progress_at: null, created_at: ago(38) },
    { id: 642, title: HOLES[4].title, stage: "todo", owner: null, progress_at: null, created_at: null },
    { id: 900, title: HOLES[5].title, stage: "todo", owner: null, progress_at: null, created_at: ago(0.2) },
  ];
  assert.deepEqual(idleHoleRowsOf(rows, NOW), [
    { id: 701, owner: "作業員W1", days: 38 },
    { id: 704, owner: null, days: 20 },
    { id: 900, owner: null, days: 0 },
    { id: 642, owner: null, days: null },
  ], "14日以内に進んだ #721・作り中の #911・地図の穴でない #990 は出さない／作ったばかりの行も進んでいなければ出す（0日）／時刻が読めない行は日数 null");
  assert.deepEqual(idleHoleRowsOf([], NOW), []);
  const flow = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(flow.includes("idleHoles: idleHoleRowsOf(rows, nowMs)") && flow.includes('import { idleHoleRowsOf } from "./lib/weak-leaf-ledger"'), "配線: 柱の読みの1回の行から数える（DB を2回読まない）");
});

console.log(`weak-leaf-ledger ok ${n}`);
