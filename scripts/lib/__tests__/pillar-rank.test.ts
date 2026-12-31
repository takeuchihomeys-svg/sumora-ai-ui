// scripts/lib/__tests__/pillar-rank.test.ts — 柱の列の並べ（第2の竹内の仕事の重み＋決めの重さ）の試験（台帳 #1837 ④・#1881 ①・KB 4b0a6d3c・931ffc7f）
import assert from "node:assert/strict";
import { rankScore, rankAutoZone, promoteCandidates, rankFactsOf, rankCtxOf, kbWeight, kbInfoOf, decisionRowCounts, RANK_WEIGHTS, PROMOTE_MIN_SCORE, AUTO_ZONE, type RankRow } from "../pillar-rank";
import { IMPROVE_FLOW_BOTTLENECKS, type FlowFacts } from "../improve-flow-bottlenecks";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const NOW = Date.parse("2026-12-26T09:00:00Z");
const P = (id: number, n: number): RankRow => ({ id, title: `【絶対・柱${n}】柱 ${n}`, origin: "owner_request", stage: "todo", parent_id: null, pillar_order: null, created_at: "2026-12-26T00:00:00Z" });
const R = (id: number, parent: number, order: number | null, x: Partial<RankRow> = {}): RankRow => ({ id, title: `行 ${id}`, origin: "found_gap", stage: "todo", parent_id: parent, pillar_order: order, created_at: "2026-12-26T00:00:00Z", ...x });
// 設計知見: P0 の決め・【決定】の P1・決めでない P1（汎用の題）・P2
const KB = [
  { id: "aaaaaaaa-0000-0000-0000-000000000000", priority: 0, title: "【絶対・最優先】根本的に考えて強化する" },
  { id: "bbbbbbbb-0000-0000-0000-000000000000", priority: 1, title: "【決定】見つけた弱い所を放置しない輪" },
  { id: "cccccccc-0000-0000-0000-000000000000", priority: 1, title: "【汎用】RAG の精度の監査の手順" },
  { id: "dddddddd-0000-0000-0000-000000000000", priority: 2, title: "【決定】古い段の行" },
];

t("件数は桁で数える（10件 26・100件 50・1,000件 75 が上限）・外れでない大きな数で他の重みを押しのけない", () => {
  const base = { origin: "found_gap", created_at: "2026-12-26T09:00:00Z" };
  assert.equal(rankScore({ ...base, title: "外れ 10番" }, NOW), 26);
  assert.equal(rankScore({ ...base, title: "外れ 100番" }, NOW), 50);
  assert.equal(rankScore({ ...base, title: "1時間 54,296本の読み" }, NOW), RANK_WEIGHTS.countCap);
  assert.equal(rankScore({ ...base, title: "件数の無い題" }, NOW), 0);
});

t("根本・つなぐ（題か段が built_off）・竹内さんの頼み・古さ（2/週・上限10）", () => {
  const base = { origin: "found_gap", created_at: "2026-12-26T09:00:00Z" };
  assert.equal(rankScore({ ...base, title: "材料が届いていない" }, NOW), RANK_WEIGHTS.root);
  assert.equal(rankScore({ ...base, title: "部品 X", stage: "built_off" }, NOW), RANK_WEIGHTS.connect, "段が built_off の行もつなぐ");
  assert.equal(rankScore({ ...base, title: "作ったまま off の束", stage: "built_off" }, NOW), RANK_WEIGHTS.connect, "題と段で二重に数えない");
  assert.equal(rankScore({ ...base, title: "x", origin: "owner_request" }, NOW), RANK_WEIGHTS.ownerRequest);
  assert.equal(rankScore({ ...base, title: "x", created_at: "2026-10-01T00:00:00Z" }, NOW), RANK_WEIGHTS.weekCap);
});

t("決めの重さ: P0 と【決定】の P1 だけ・汎用の P1 と P2 は数えない・P0 は全部決め", () => {
  const kb = kbInfoOf(KB);
  assert.deepEqual([...kb.keys()], ["aaaaaaaa", "bbbbbbbb", "cccccccc"], "P2 は入れない");
  assert.deepEqual(kb.get("aaaaaaaa"), { p: 0, decision: true });
  assert.deepEqual(kb.get("cccccccc"), { p: 1, decision: false });
  const rows = [R(1, 9, 100, { kb_ids: ["aaaaaaaa-0000-0000-0000-000000000000"] }), R(2, 9, 101, { kb_ids: ["cccccccc"] }), R(3, 9, 102, { kb_ids: ["dddddddd"] }), R(4, 9, 103, { kb_ids: ["bbbbbbbb", "bbbbbbbb-0000-0000-0000-000000000000"] })];
  const ctx = rankCtxOf(rows, KB);
  assert.equal(kbWeight(rows[0], ctx), RANK_WEIGHTS.p0Sole);
  assert.equal(kbWeight(rows[1], ctx), 0, "汎用の P1 は決めでない");
  assert.equal(kbWeight(rows[2], ctx), 0, "P2 は数えない");
  assert.equal(kbWeight(rows[3], ctx), RANK_WEIGHTS.decisionSole, "同じ決めを頭8字と全部で2回書いても1回");
  assert.equal(kbWeight(rows[0], undefined), 0, "設計知見を読めない時は足さない");
});

t("傘の決め（開いた行が soleMax 本より多い）は少しだけ・閉じた行は数えない・一番重い決めを採る", () => {
  const kids = Array.from({ length: 5 }, (_, i) => R(10 + i, 9, 100 + i, { kb_ids: ["bbbbbbbb"] }));
  const closed = R(20, 9, null, { stage: "done", kb_ids: ["aaaaaaaa"] });
  const both = R(21, 9, 110, { kb_ids: ["bbbbbbbb", "aaaaaaaa"] });
  const rows = [...kids, closed, both];
  const ctx = rankCtxOf(rows, KB);
  assert.equal(decisionRowCounts(rows, ctx.kb!).get("bbbbbbbb"), 6);
  assert.equal(decisionRowCounts(rows, ctx.kb!).get("aaaaaaaa"), 1, "done の行は数えない");
  assert.equal(kbWeight(kids[0], ctx), RANK_WEIGHTS.decisionShared);
  assert.equal(kbWeight(both, ctx), RANK_WEIGHTS.p0Sole, "P0 の唯一の行（傘の決めより重い）");
});

t("並べ直し: 手の帯（0〜99）は動かさない・作り中／試験中は自動の帯の先頭のまま・残りは点の順", () => {
  const rows = [P(9, 1),
    R(1, 9, 0, { title: "手で決めた先頭" }), R(2, 9, 1, { title: "手で決めた2番目" }),
    R(3, 9, 100, { title: "軽い" }), R(4, 9, 101, { title: "作り中", stage: "building" }),
    R(5, 9, 102, { title: "外れ 100番・根本" }), R(6, 9, null, { title: "外れ 10番" }), R(7, 9, 103, { title: "済み", stage: "done" })];
  const moves = rankAutoZone(rows, NOW);
  const order = new Map(rows.map((r) => [r.id, r.pillar_order]));
  for (const m of moves) order.set(m.id, m.to);
  assert.equal(order.get(1), 0); assert.equal(order.get(2), 1);
  assert.equal(order.get(4), AUTO_ZONE, "作り中は先頭");
  assert.equal(order.get(5), AUTO_ZONE + 1); assert.equal(order.get(6), AUTO_ZONE + 2); assert.equal(order.get(3), AUTO_ZONE + 3);
  assert.equal(order.get(7), 103, "閉じた行は触らない");
  assert.deepEqual(rankAutoZone(rows.map((r) => ({ ...r, pillar_order: order.get(r.id) ?? r.pillar_order })), NOW), [], "並べた後はもう動かない");
});

t("前に出す候補: 線以上で手の帯の一番軽い行より重い・「並べ: 後でよい」は外す・手の帯が無い柱は出さない・決めにつながる物に印", () => {
  const heavy = "外れ 1,000番・根本・材料が届いていない";
  const rows = [P(9, 1), P(8, 2),
    R(1, 9, 0, { title: "手で決めた軽い行" }),
    R(2, 9, 100, { title: heavy, kb_ids: ["bbbbbbbb"] }),
    R(3, 9, 101, { title: heavy, next_step: "…\n[12/26 統括役] 並べ: 後でよい（#1 の後に一緒に）" }),
    R(4, 9, 102, { title: "外れ 10番" }),
    R(5, 8, 100, { title: heavy })];
  const ctx = rankCtxOf(rows, KB);
  const c = promoteCandidates(rows, NOW, { ctx });
  assert.deepEqual(c.map((x) => [x.id, x.decision, x.over]), [[2, true, 1]]);
  assert.ok(c[0].score >= PROMOTE_MIN_SCORE);
  const heavyManual = rows.map((r) => (r.id === 1 ? { ...r, title: `${heavy}・竹内さんの頼み`, origin: "owner_request" } : r));
  assert.deepEqual(promoteCandidates(heavyManual, NOW, { ctx }), [], "手の帯の行が重ければ追い越しは無い");
  const f = rankFactsOf(rows, NOW, ctx);
  assert.equal(f.decisionBehind, 1); assert.equal(f.candidates.length, 1); assert.equal(f.unsorted, 0, "この並びはもう点の順");
});

t("流れの点検 pillar_next_ranked: 候補なし＝緑・候補あり＝赤（決めの数を出す）・読めない＝？・点の順を待つ行は見せるだけ", () => {
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "pillar_next_ranked")!;
  const f = (x: Partial<FlowFacts>) => ({ nowMs: NOW, ...x }) as FlowFacts;
  assert.equal(row.ledgerItem, 1837);
  assert.equal(row.judge(f({ pillarRank: null })).state, "unknown");
  const g = row.judge(f({ pillarRank: { candidates: [], unsorted: 3, decisionBehind: 0 } }));
  assert.equal(g.state, "ok"); assert.match(g.why, /点の順を待つ行 3本/);
  const b = row.judge(f({ pillarRank: { candidates: [{ id: 1874, pillar: 1780, score: 133, title: "弱い所の表", decision: true }], unsorted: 0, decisionBehind: 1 } }));
  assert.equal(b.state, "bad"); assert.match(b.why, /重い行 1本（うち竹内さんの決めにつながる 1本・#1874 点 133）/);
});

console.log(`pillar-rank（柱の列の並べ）: ok ${ok}`);
