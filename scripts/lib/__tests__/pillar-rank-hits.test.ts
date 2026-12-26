// scripts/lib/__tests__/pillar-rank-hits.test.ts — 柱の並べの当たり（部品④ pillar_rank_hits・台帳 #1837 ③・KB e237c114・4b0a6d3c）
// 実行: npx tsx scripts/lib/__tests__/pillar-rank-hits.test.ts
// 行の id・題・段・並び・近さは 12/26 21時の本番の台帳と下見（題の埋め込み）から。作った時刻と言う前の写しは形を合わせた物。
import assert from "node:assert/strict";
import {
  appendSnap, frontSnapOf, hitItemOf, hitItemsOf, mergeHitDay, olderOpenRows, rankHitsVerdict, requestGroupsOf, snapBefore, snapsOf,
  RANK_FRONT_METRIC, RANK_FRONT_PER, RANK_HITS_FIRST_DUE, SAME_TOPIC_MIN, SAME_TOPIC_UNSURE, SNAP_KEEP,
  type FrontSnap, type HitItem, type RankRow,
} from "../pillar-rank-hits";
import { IMPROVE_FLOW_BOTTLENECKS, MECHANISM_PARTS } from "../improve-flow-bottlenecks";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const iso = (s: string) => new Date(Date.parse(`2026-${s.replace(" ", "T")}:00+09:00`)).toISOString(); // "12-26 21:15" JST
const at = (s: string) => Date.parse(iso(s));
const row = (id: number, title: string, parent_id: number | null, pillar_order: number | null, o: Partial<RankRow> = {}): RankRow => ({
  id, title, parent_id, pillar_order, stage: "todo", origin: "found_gap", created_at: iso("12-10 10:00"), requested_at: iso("12-10 10:00"), requested_quote: null, done_at: null, ...o,
});

// 柱（実物の id と題の頭）
const P1 = row(1776, "【絶対・柱1】バックデータの DB", null, null, { stage: "building", origin: "owner_request" });
const P6 = row(1781, "【絶対・柱6】AIX の土台", null, null, { stage: "building", origin: "owner_request" });
const P9 = row(1785, "【絶対・柱9】DB の整理整頓", null, null, { stage: "building", origin: "owner_request" });
// 柱6 の子（12/26 21時の始めの表示: 今 #1491・次 #1771 → #598 → #1727 → #478）と後ろの行
const C6 = [
  row(1491, "answerableDirectRule（turn-…）", 1781, 0),
  row(1771, "AIX をデータベースで管理する: 画面の19個のボタン×ピッカーに1行", 1781, 1, { origin: "owner_request" }),
  row(598, "AIX の番の判断（統括の道の一致 AIX の番 22.2%）を、土台と連携の切れ目から徹底的に直す", 1781, 2, { origin: "owner_request" }),
  row(1727, "AIX の判断が弱い根本の原因を、外れの全部を層（H1〜H8）に分けて数える", 1781, 3, { origin: "owner_request" }),
  row(478, "AIX の番の行き先（柱6 の次）", 1781, 4),
  row(688, "ブレインが AIX の機能を細かく分かるようにする: AIX の種類ごとの「使う時・前提・隣の AIX との境目・竹内さんの手本」の辞書", 1781, 101, { origin: "owner_request" }),
  row(1585, "AIX のボタンの種類を全部把握する（画面・コードの一覧・本番の押し方の3つを突き合わせ）", 1781, 111, { origin: "owner_request" }),
  row(827, "【11/27 竹内さん】AIX ボタン（物件確認した 等）の文作りをブレインとつなぐ", 1781, 137, { stage: "built_off", origin: null }),
  row(1463, "閉じた行（前に柱6 の先頭だった）", 1781, 0, { stage: "done", done_at: iso("12-26 20:40") }),
];
// 柱1 の子（今 #1835・次 #1893 → #1769 → #1736 → #1764）と後ろの #450
const C1 = [
  row(1835, "問題集と物差しは竹内さんの全部の記録から", 1776, 0, { stage: "testing", origin: "owner_request" }),
  row(1893, "柱1 の次", 1776, 1), row(1769, "把握の辞書", 1776, 2, { stage: "built_off" }), row(1736, "柱1 の次の次", 1776, 3), row(1764, "バックデータの DB（最重要）", 1776, 4, { stage: "built_off" }),
  row(450, "試験の問題の正解を竹内さんの番だけに（41dadfe6）: 従業員の番の27問＋不明1問を外す／竹内さんの番に置き換える", 1776, 106, { origin: "owner_request" }),
];
// 柱9 の子（今 #1886・次 #1636 → #1884 → #1788 → #1623）
const C9 = [
  row(1886, "整理を仕組みにする", 1785, 0, { origin: "owner_request", created_at: iso("12-26 19:08") }),
  row(1636, "柱9 の次", 1785, 1), row(1884, "柱9 の次の次", 1785, 2), row(1788, "柱9 の4番目", 1785, 3),
  row(1623, "試験の問題の目録と決めのつなぎを毎晩作り直し、決めが退役したらその決めを持つ問題の正解を「見直し待ち」に出す", 1785, 4, { origin: "owner_request" }),
];
const OUT = row(860, "exam_runs の cost_usd と llm_calls が空になる（11/15 以降 1,328行のうち cost_usd が空）", null, null);
const ROWS: RankRow[] = [P1, P6, P9, ...C6, ...C1, ...C9, OUT];

t("写し: 柱ごとに今と次4本（始めの表示と同じ選び・閉じた行は入らない・並びの無い行は後ろ）", () => {
  assert.equal(RANK_FRONT_PER, 5);
  const s = frontSnapOf(ROWS, iso("12-26 21:13"));
  assert.equal(s.at, iso("12-26 21:13"));
  assert.deepEqual(s.fronts["1781"], [1491, 1771, 598, 1727, 478]);
  assert.deepEqual(s.fronts["1776"], [1835, 1893, 1769, 1736, 1764]);
  assert.deepEqual(s.fronts["1785"], [1886, 1636, 1884, 1788, 1623]);
  assert.deepEqual(Object.keys(s.fronts).sort(), ["1776", "1781", "1785"]);
  assert.ok(!Object.values(s.fronts).flat().includes(1463), "閉じた #1463 が写しに入った");
});

t("写しの行: 同じ時刻は置き換え・古い物から捨てて SNAP_KEEP 回・壊れた物は読まない・言う前の写しは時刻の前で一番新しい物", () => {
  let d: unknown = null;
  for (let h = 0; h < 14; h++) d = appendSnap(d, { at: new Date(at("12-27 00:13") + h * 3_600_000).toISOString(), fronts: { "1781": [h] } });
  const runs = snapsOf(d);
  assert.equal(runs.length, SNAP_KEEP);
  assert.deepEqual(runs[0].fronts["1781"], [2]);
  d = appendSnap(d, { at: runs[runs.length - 1].at, fronts: { "1781": [99] } });
  assert.equal(snapsOf(d).length, SNAP_KEEP);
  assert.deepEqual(snapsOf(d)[SNAP_KEEP - 1].fronts["1781"], [99]);
  assert.deepEqual(snapsOf({ runs: [{ at: "x", fronts: {} }, { at: iso("12-27 03:13") }, null, { at: iso("12-27 06:13"), fronts: { "1": ["5", "a"] } }] }), [{ at: iso("12-27 06:13"), fronts: { "1": [5] } }]);
  assert.deepEqual(snapsOf(null), []);
  const ss: FrontSnap[] = [{ at: iso("12-27 09:13"), fronts: {} }, { at: iso("12-27 03:13"), fronts: {} }, { at: iso("12-27 06:13"), fronts: {} }];
  assert.equal(snapBefore(ss, at("12-27 08:00"))?.at, iso("12-27 06:13"));
  assert.equal(snapBefore(ss, at("12-27 09:13"))?.at, iso("12-27 09:13"));
  assert.equal(snapBefore(ss, at("12-27 03:00")), null);
});

// 竹内さんの頼みの行（実物: 12/24 10:19 に1つの頼みから「材料に下げる」を何本も作った・12/24 19:52 の #1649）
const REQ = [
  row(1535, "材料に下げる: W02（conditionDirection（条件提示の固定の3〜4行））", 1777, 110, { origin: "owner_request", created_at: iso("12-24 10:19"), requested_at: iso("12-24 10:19") }),
  row(1549, "材料に下げる: W16（前の発言の方針（last_brain_meta））", 1777, 111, { origin: "owner_request", created_at: iso("12-24 10:19"), requested_at: iso("12-24 10:19") }),
  row(1543, "材料に下げる: W10（検討中の型（consideringDirectionFor））", 1777, 112, { origin: "owner_request", created_at: iso("12-24 10:20"), requested_at: iso("12-24 10:19") }),
  row(1649, "試験の問題に書き手の札: 全595問に「竹内さん／スタッフ／分からない」を付ける", 1776, 108, { origin: "owner_request", created_at: iso("12-24 19:52"), requested_at: iso("12-24 19:51"), requested_quote: "試験の問題の書き手を分けて" }),
  // 古い頼みを後から並べた行（頼みから6時間を超えて作った）＝新しい頼みでない
  row(1446, "投げ出したままの作業の棚卸し", 1783, 120, { origin: "owner_request", created_at: iso("12-24 12:00"), requested_at: iso("12-20 09:00") }),
  // 柱の行・見つけた行は頼みでない
  row(1890, "【絶対・柱10】仮の柱", null, null, { origin: "owner_request", created_at: iso("12-24 12:00"), requested_at: iso("12-24 12:00") }),
  row(1650, "見つけた穴", 1783, 130, { origin: "found_gap", created_at: iso("12-24 12:00"), requested_at: iso("12-24 12:00") }),
];

t("頼み: 1つの頼みから作った何本もの行は1件（頼みの時刻の分と言葉の頭）・古い頼みを後から並べた行・柱の行・見つけた行は数えない", () => {
  const gs = requestGroupsOf([...ROWS, ...REQ], at("12-24 00:00"), at("12-25 00:00"));
  assert.equal(gs.length, 2);
  assert.deepEqual(gs[0].ids, [1535, 1543, 1549]);
  assert.equal(gs[0].atMs, at("12-24 10:19"));
  assert.deepEqual(gs[1].ids, [1649]);
  assert.ok(gs[1].key.endsWith("|試験の問題の書き手を分けて"), gs[1].key);
  // 窓の外（since ちょうどまで）は入らない: 10:19 に作った2本は外・10:20 に作った1本だけが同じ頼みとして残る
  assert.deepEqual(requestGroupsOf([...ROWS, ...REQ], at("12-24 10:19"), at("12-25 00:00")).map((g) => g.ids), [[1543], [1649]]);
});

t("前からの開いた行: 24時間より前に作った・その時に開いていた（後で閉じた物は入る）・柱の行と頼みの親子は入らない", () => {
  const g = requestGroupsOf([...ROWS, ...REQ], at("12-24 19:00"), at("12-25 00:00"))[0]; // #1649
  const child = row(1700, "#1649 の子", 1649, null, { created_at: iso("12-20 10:00") });
  const young = row(1701, "頼みの12時間前に作った行", 1776, 120, { created_at: iso("12-24 07:52") });
  const closedBefore = row(1702, "頼みの前に閉じた行", 1776, 121, { stage: "done", done_at: iso("12-20 10:00") });
  const closedAfter = row(1703, "頼みの後に閉じた行", 1776, 122, { stage: "done", done_at: iso("12-25 10:00") });
  const onNoDate = row(1704, "on にした行（閉じた時が分からない）", 1776, 123, { stage: "on" });
  const ids = olderOpenRows([...ROWS, ...REQ, child, young, closedBefore, closedAfter, onNoDate], g).map((r) => r.id);
  // #1463 は 12/26 20:40 に閉じた＝12/24 の頼みの時は開いていた（入る）
  assert.ok(ids.includes(450) && ids.includes(1703) && ids.includes(860) && ids.includes(1463));
  for (const x of [1649, 1700, 1701, 1702, 1704, 1776, 1781, 1785]) assert.ok(!ids.includes(x), `#${x} が入った`);
});

const snapBeforeReq: FrontSnap = { at: iso("12-24 18:13"), fronts: { "1776": [1835, 1893, 1769, 1736, 1764], "1781": [1491, 1771, 598, 1727, 478], "1785": [1886, 1636, 1884, 1788, 1623] } };
const pillarOf = (id: number) => (C1.some((r) => r.id === id) ? 1776 : C6.some((r) => r.id === id) ? 1781 : C9.some((r) => r.id === id) ? 1785 : null);
const g1649 = { key: "2026-12-24T10:51|試験の問題の書き手を分けて", ids: [1649], atMs: at("12-24 19:52"), title: REQ[3].title };

t("判定（実物の近さ）: #1649→#450 0.787 は同じ話で、言う前に柱1 の前5本にいなかった＝外れ（自動の帯）・#1787→#1623 0.732 が前5本の4番目なら当たり", () => {
  assert.equal(SAME_TOPIC_MIN, 0.72); assert.equal(SAME_TOPIC_UNSURE, 0.68);
  const miss = hitItemOf(g1649, { row: C1.find((r) => r.id === 450)!, sim: 0.7871 }, snapBeforeReq, pillarOf)!;
  assert.deepEqual(miss, { key: g1649.key, req: [1649], at: iso("12-24 19:52"), verdict: "外れ", row: 450, sim: 0.787, pillar: 1776, pos: null, band: "自動", snapAt: iso("12-24 18:13") });
  const g1787 = { key: "2026-12-25T16:53|", ids: [1787], atMs: at("12-26 01:53"), title: "試験の整理整頓" };
  const hit = hitItemOf(g1787, { row: C9.find((r) => r.id === 1623)!, sim: 0.732 }, { ...snapBeforeReq, at: iso("12-26 00:13") }, pillarOf)!;
  assert.equal(hit.verdict, "当たり"); assert.equal(hit.pos, 4); assert.equal(hit.pillar, 1785); assert.equal(hit.band, "手"); assert.equal(hit.row, 1623);
  // 柱の外の行が同じ話＝外れ（柱の外）
  const out = hitItemOf({ ...g1649, key: "k", ids: [1625] }, { row: OUT, sim: 0.75 }, snapBeforeReq, pillarOf)!;
  assert.equal(out.verdict, "外れ"); assert.equal(out.band, "柱の外"); assert.equal(out.pillar, null);
});

t("判定: 線の下は新しい話（#1727→#598 0.694 は迷いに出すだけ）・同じ話でも言う前の写しが無ければ数えない（null）", () => {
  const g1727 = { key: "2026-12-25T01:20|", ids: [1727], atMs: at("12-25 10:20"), title: "AIX の判断が弱い根本" };
  const fresh = hitItemOf(g1727, { row: C6.find((r) => r.id === 598)!, sim: 0.6941 }, snapBeforeReq, pillarOf)!;
  assert.equal(fresh.verdict, "新しい話"); assert.deepEqual(fresh.unsure, { row: 598, sim: 0.694 });
  assert.equal(hitItemOf(g1727, { row: C6[0], sim: 0.61 }, snapBeforeReq, pillarOf)!.unsure, null);
  assert.equal(hitItemOf(g1727, null, null, pillarOf)!.verdict, "新しい話");
  assert.equal(hitItemOf(g1649, { row: C1.find((r) => r.id === 450)!, sim: 0.787 }, null, pillarOf), null);
});

const item = (key: string, verdict: HitItem["verdict"], o: Partial<HitItem> = {}): HitItem => ({ key, req: [Number(key.replace(/\D/g, "")) || 1], at: iso("12-27 10:00"), verdict, ...o });

t("日の行: 同じ頼みは置き換え（2回数えない）・value＝当たり÷（当たり＋外れ）・n＝当たり＋外れ・壊れた物は読まない", () => {
  const m1 = mergeHitDay(null, [item("a1", "外れ", { row: 450 }), item("b2", "新しい話")]);
  assert.equal(m1.n, 1); assert.equal(m1.value, 0);
  const m2 = mergeHitDay(m1.detail, [item("a1", "当たり", { row: 450 }), item("c3", "外れ", { row: 860 })]);
  assert.equal(m2.detail.items.length, 3); assert.equal(m2.n, 2); assert.equal(m2.value, 0.5);
  assert.equal(mergeHitDay({ items: [{ key: 1 }, null, { key: "z", verdict: "?" }] }, []).detail.items.length, 0);
  assert.equal(hitItemsOf(m2.detail).filter((x) => x.verdict === "当たり").length, 1);
});

t("流れの点検の判定: 写しが無い＝最初の回待ち（12/27 18:00 まで ？・後は赤 出せていない）・26時間より古い＝赤・動いていれば緑で数を出す", () => {
  assert.equal(rankHitsVerdict(null, at("12-26 22:00")).state, "unknown");
  const wait = rankHitsVerdict({ snapAt: null, items: [] }, at("12-26 22:00"));
  assert.equal(wait.state, "unknown"); assert.equal(wait.stall, "wait_next_run");
  assert.ok(wait.why.includes(RANK_FRONT_METRIC) && wait.why.includes("まだ1回も無い") && wait.why.includes("12/27 18:00"), wait.why);
  assert.equal(RANK_HITS_FIRST_DUE, "2026-12-27T18:00:00+09:00");
  const late = rankHitsVerdict({ snapAt: null, items: [] }, at("12-27 18:01"));
  assert.equal(late.state, "bad"); assert.equal(late.stall, "not_shipped");
  const stale = rankHitsVerdict({ snapAt: iso("12-27 09:13"), items: [] }, at("12-28 12:00"));
  assert.equal(stale.state, "bad"); assert.equal(stale.stall, "owner_stalled"); assert.ok(stale.why.includes("26時間前"), stale.why);
  const items: HitItem[] = [
    item("k1787", "当たり", { row: 1623, req: [1787], band: "手", pos: 4 }),
    item("k1649", "外れ", { row: 450, req: [1649], band: "自動" }),
    item("k1625", "外れ", { row: 860, req: [1625], band: "柱の外" }),
    item("k1727", "新しい話", { req: [1727], unsure: { row: 598, sim: 0.694 } }),
    item("k1888", "新しい話", { req: [1888], unsure: null }),
    item("k1000", "外れ", { row: 1, req: [1000], at: iso("12-19 10:00") }), // 7日の窓の外
  ];
  const v = rankHitsVerdict({ snapAt: iso("12-27 12:13"), items }, at("12-27 13:00"));
  assert.equal(v.state, "ok");
  assert.equal(v.why, "並べの当たり（7日）: 竹内さんがもう一度言った事 3件のうち 言う前に柱の前5本にあった 1・後ろに埋もれていた 2（自動の帯 1・柱の外 1・#450←#1649・#860←#1625）・新しい話 2（迷い 1）・写し 12/27 12:13");
  assert.ok(rankHitsVerdict({ snapAt: iso("12-27 12:13"), items: [] }, at("12-27 13:00")).why.startsWith("並べの当たり（7日）: 竹内さんがもう一度言った事 0件のうち"));
});

t("流れの点検の行と部品④: pillar_rank_hits の行があり、④は並べ・決まり・当たりの3つで決まる・台帳 #1837", () => {
  const r = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === "pillar_rank_hits");
  assert.ok(r, "pillar_rank_hits の行が無い");
  assert.equal(r!.ledgerItem, 1837);
  assert.ok(r!.label.includes(RANK_FRONT_METRIC));
  const p4 = MECHANISM_PARTS.find((p) => p.no === "④")!;
  assert.deepEqual(p4.rows, ["pillar_next_ranked", "pillar_head_rules", "pillar_rank_hits"]);
  const base = { nowMs: at("12-26 22:00") } as Parameters<NonNullable<typeof r>["judge"]>[0];
  assert.equal(r!.judge({ ...base, rankHits: null }).state, "unknown");
  assert.equal(r!.judge({ ...base, rankHits: { snapAt: null, items: [] } }).state, "unknown");
});

console.log(`pillar-rank-hits ok ${ok}`);
