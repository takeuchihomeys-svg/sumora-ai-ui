// scripts/lib/__tests__/weak-leaf-ledger.test.ts — 弱い葉の台帳（統括役の決め ①②③・2026-12-07 作業員L 2代目）
// 実行: npx tsx scripts/lib/__tests__/weak-leaf-ledger.test.ts
import assert from "node:assert/strict";
import { isLeafKey, leafKeyOfTitle, holeLeafBackfill, holeLeafBackfillSql, weakLeafOwnerOf, weakLeafRowsOf, leafCoveredByOpen, weakLeafMorningLine, WEAK_LEAF_TITLE_HEAD } from "../weak-leaf-ledger";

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

console.log(`weak-leaf-ledger ok ${n}`);
