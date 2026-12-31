// scripts/lib/__tests__/rag-vector-compare.test.ts — 統括の判断の引き方の比べ A2〜A6（#1726・LLM 0・DB 0・小さな作りの埋め込みで）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compareRecords, DEFAULT_OPTS, type CmpTurn } from "../rag-map-compare";
import {
  VEC_DEFAULT, VEC_METHODS, VEC_METHOD_NOTE, applyMix, brainActOf, brainOnly, commonOf, countBetween, decisionActsOf, dot, fitMixWeights, isOwnerDecision, knnScores, matchRowsToTurns, mixScores, rankOfScores, rowTurnLinksOf,
  sendLinksOf, turnKeyMs, unitize, vecBrierTable, vecDiffCI, vecHitTable, vecMissTable, vecStationTable, vectorRecords, withBrain, type DecisionEvent, type VecInput, type VecRec,
} from "../rag-vector-compare";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const H = 3_600_000, D = 86_400_000;
const T0 = Date.parse("2026-09-01T00:00:00Z");
const SNAP = T0 + 400 * D;
const mk = (i: number, conv: string, act: string, o: Partial<CmpTurn> = {}): CmpTurn => ({ conv, n: i, at: new Date(T0 + i * 2 * D).toISOString(), act, station: "proposing", branch: null, scene: "ack", signal: [], nextCustH: 2, scope: "in", ...o });
const CMP = { ...DEFAULT_OPTS, warmup: 2, minPast: 2, minResolved: 1 };
const VO = { ...VEC_DEFAULT, k: 3, minPast: 2 };
/** 番と埋め込み（長さ1に直す）から比べの行を作る */
function build(xs: CmpTurn[], vs: Array<number[] | null>, o = VO, extra: { stage?: Array<string | null>; brain?: Array<string | null> } = {}) {
  const recs = compareRecords(xs, new Map(), SNAP, CMP);
  const vec = new Map<string, VecInput>();
  const brain = new Map<string, string>();
  xs.forEach((x, i) => {
    const k = turnKeyMs(x.conv, Date.parse(x.at));
    if (vs[i]) vec.set(k, { stage: extra.stage?.[i] ?? null, v1: unitize(vs[i]!), v2: unitize(vs[i]!) });
    const b = extra.brain?.[i];
    if (b) brain.set(k, b);
  });
  return vectorRecords({ turns: xs, recs, vec, brain, ms: new Map(), snapshotMs: SNAP }, o);
}
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

t("表の行と番を結ぶ: 塊の後の最初の竹内さんの番（7日まで）・同じ番に2行なら近い方・会話が無い／7日を超える行は数える", () => {
  const turns = [{ conv: "aaaaaaaa", at: new Date(T0 + 10 * H).toISOString() }, { conv: "aaaaaaaa", at: new Date(T0 + 30 * H).toISOString() }, { conv: "bbbbbbbb", at: new Date(T0 + 20 * D).toISOString() }];
  const rows = [
    { conv: "aaaaaaaa", atMs: T0 + 1 * H }, // → 10時間の番
    { conv: "aaaaaaaa", atMs: T0 + 9 * H }, // → 10時間の番（こちらが近い＝勝つ）
    { conv: "aaaaaaaa", atMs: T0 + 30 * H + 500 }, // 番の時刻の 0.5 秒後（1秒の内）→ 30時間の番
    { conv: "bbbbbbbb", atMs: T0 + 10 * D }, // 10日前＝7日を超える
    { conv: "cccccccc", atMs: T0 }, // 会話が表に無い
  ];
  const m = matchRowsToTurns(rows, turns);
  assert.equal(m.byTurn.get(turnKeyMs("aaaaaaaa", T0 + 10 * H)), 1, "近い方の塊");
  assert.equal(m.byTurn.get(turnKeyMs("aaaaaaaa", T0 + 30 * H)), 2);
  assert.equal(m.byTurn.size, 2);
  assert.equal(m.outside, 1);
  assert.equal(m.noConv, 1);
});
// 2026-12-28 作業員W2（#1996・統括役 12/28 9時台「送信の時刻（source_key の通の時刻）の ±2分で結ぶ形に」「fill・流れの物差し・audit は同じ結びの関数を呼ぶ（正本は1つ）」）:
//   表の行の結びの正本 rowTurnLinksOf（前の2段 matchRowsToTurnsBySend は消した・#1966 の境目の試験はここに移した）
t("表の行の結びの正本（rowTurnLinksOf）: 送信 ±2分の番だけ・2分ちょうどは結ぶ・+1ms は結ばない・同じ近さは前の番・遅い返事は late・記録にその行の番が無ければ後の番に結ばない・お客様の通より前の番に結ばない・送信の時刻が無い行だけお客様の通から7日・訳の和", () => {
  const MIN = 60_000, SEND = 2 * MIN;
  const at = (ms: number) => new Date(ms).toISOString();
  const turns = [
    { conv: "aaaaaaaa", at: at(T0 + 10 * D) },
    { conv: "bbbbbbbb", at: at(T0 + H) },
    { conv: "cccccccc", at: at(T0 + 8 * D) },
    { conv: "dddddddd", at: at(T0 + 9 * D - SEND) }, { conv: "dddddddd", at: at(T0 + 9 * D + SEND) },
    { conv: "eeeeeeee", at: at(T0 + 9 * D + SEND + 1) },
    { conv: "ffffffff", at: at(T0 + 9 * D + SEND) },
    { conv: "gggggggg", at: at(T0 + 5 * H) },
    { conv: "hhhhhhhh", at: at(T0 + 3 * H - MIN) },
    { conv: "iiiiiiii", at: at(T0 + 2 * H) },
    { conv: "jjjjjjjj", at: at(T0 + 4 * H) },
    { conv: "llllllll", at: at(T0 + 6 * H - 1000) },
    { conv: "mmmmmmmm", at: at(T0 + 6 * H - 1001) },
    { conv: "nnnnnnnn", at: at(T0 + 7 * H) }, { conv: "nnnnnnnn", at: "時刻でない" },
  ];
  const rows = [
    { conv: "aaaaaaaa", atMs: T0, sendMs: T0 + 10 * D }, // 0: お客様の通から10日後の返事 → 送信の番・late
    { conv: "bbbbbbbb", atMs: T0, sendMs: T0 + H }, // 1: 送信ちょうど
    { conv: "bbbbbbbb", atMs: T0 - 20 * D, sendMs: T0 + H + MIN }, // 2: ±2分の番は送信により近い 1 が取る → collision
    { conv: "cccccccc", atMs: T0, sendMs: T0 + 8 * D + 3 * MIN }, // 3: 番は送信から3分 → 結ばない（noTurnNear）
    { conv: "dddddddd", atMs: T0, sendMs: T0 + 9 * D }, // 4: 前後2分に1つずつ → 前の番（9日後＝late）
    { conv: "eeeeeeee", atMs: T0, sendMs: T0 + 9 * D }, // 5: 2分 +1ms → 結ばない
    { conv: "ffffffff", atMs: T0, sendMs: T0 + 9 * D }, // 6: 2分ちょうど → 結ぶ（late）
    { conv: "aaaaaaaa", atMs: T0 + 30 * D, sendMs: Number.NaN }, // 7: 送信の時刻が無い・お客様の通から7日の内に番が無い → noSendAt
    { conv: "zzzzzzzz", atMs: T0, sendMs: T0 }, // 8: 会話が記録に無い → noConv
    { conv: "gggggggg", atMs: T0 + H, sendMs: T0 + 2 * H }, // 9: 記録にこの行の番が無い（前の1回目なら5時間後の番に結んだ＝A2 の 11行の型）→ 結ばない
    { conv: "hhhhhhhh", atMs: T0 + 3 * H, sendMs: T0 + 3 * H }, // 10: 送信の1分前の番はお客様の通より前＝前の番 → 結ばない
    { conv: "iiiiiiii", atMs: T0 + H, sendMs: Number.NaN }, // 11: 送信の時刻が無い → お客様の通から7日の内の最初の番（fallback）
    { conv: "jjjjjjjj", atMs: T0 + 3 * H, sendMs: Number.NaN }, // 12: 送信の時刻が無い・その番は 13 が送信で取る → noSendAt
    { conv: "jjjjjjjj", atMs: T0 + 3 * H + MIN, sendMs: T0 + 4 * H }, // 13: 送信ちょうど
    { conv: "llllllll", atMs: T0 + 6 * H, sendMs: T0 + 6 * H + 30_000 }, // 14: 番がお客様の通のちょうど1秒前 → 結ぶ（matchRowsToTurns と同じ線）
    { conv: "mmmmmmmm", atMs: T0 + 6 * H, sendMs: T0 + 6 * H + 30_000 }, // 15: 1秒と1ms前 → 結ばない
    { conv: "nnnnnnnn", atMs: Number.NaN, sendMs: T0 + 7 * H }, // 16: お客様の通の時刻が読めない → 送信だけで結ぶ（late にしない）・読めない番の時刻は飛ばす
  ];
  const m = rowTurnLinksOf(rows, turns, SEND, 7);
  const got = (c: string, ms: number) => m.byTurn.get(turnKeyMs(c, ms));
  assert.equal(got("aaaaaaaa", T0 + 10 * D), 0, "遅い返事は送信の番に");
  assert.equal(got("bbbbbbbb", T0 + H), 1, "送信ちょうど");
  assert.equal(got("cccccccc", T0 + 8 * D), undefined, "送信から3分の番には結ばない");
  assert.equal(got("dddddddd", T0 + 9 * D - SEND), 4, "同じ近さなら前の番");
  assert.equal(got("dddddddd", T0 + 9 * D + SEND), undefined);
  assert.equal(got("eeeeeeee", T0 + 9 * D + SEND + 1), undefined, "2分 +1ms は結ばない");
  assert.equal(got("ffffffff", T0 + 9 * D + SEND), 6, "2分ちょうどは結ぶ");
  assert.equal(got("gggggggg", T0 + 5 * H), undefined, "記録にその行の番が無い時は後の別の番に結ばない");
  assert.equal(matchRowsToTurns(rows, turns).byTurn.get(turnKeyMs("gggggggg", T0 + 5 * H)), 9, "前の1回目（お客様の通から7日の内の最初の番）なら結んでいた");
  assert.equal(got("hhhhhhhh", T0 + 3 * H - MIN), undefined, "お客様の通より前の番には結ばない");
  assert.equal(got("iiiiiiii", T0 + 2 * H), 11, "送信の時刻が無い行はお客様の通から7日の内の最初の番");
  assert.equal(got("jjjjjjjj", T0 + 4 * H), 13, "送信で結ぶ行が先・送信の時刻が無い行は取られた番を取らない");
  assert.equal(got("llllllll", T0 + 6 * H - 1000), 14, "お客様の通の1秒前ちょうどは結ぶ");
  assert.equal(got("mmmmmmmm", T0 + 6 * H - 1001), undefined, "1秒と1ms前は結ばない");
  assert.equal(got("nnnnnnnn", T0 + 7 * H), 16, "お客様の通の時刻が読めなくても送信で結ぶ");
  assert.deepEqual(m.linked, { send: 7, fallback: 1 });
  assert.deepEqual(m.lateRows, [0, 4, 6], "お客様の通から7日より後の番だけ（昇順・読めない時刻は late にしない）");
  assert.deepEqual(m.unmatched, { noConv: 1, noSendAt: 2, noTurnNear: 5, collision: 1 });
  const u = m.unmatched;
  assert.equal(u.noConv + u.noSendAt + u.noTurnNear + u.collision, rows.length - m.byTurn.size, "訳の和＝結べない行");
  assert.equal(new Set(m.byTurn.values()).size, m.byTurn.size, "1つの行は1つの番だけ");
  // 日数の線は結びを変えない（遅い返事の線と、送信の時刻が無い行のお客様の通の窓だけ）
  const m30 = rowTurnLinksOf(rows, turns, SEND, 30);
  const sendPairs = (x: typeof m) => [...x.byTurn].filter(([, ri]) => Number.isFinite(rows[ri].sendMs)).map(([k, ri]) => `${k}=${ri}`).sort();
  assert.deepEqual(sendPairs(m30), sendPairs(m), "送信で結ぶ行は日数の線に依らない");
  assert.deepEqual(m30.lateRows, [], "30日の線なら遅い返事なし");
  assert.equal(m30.byTurn.get(turnKeyMs("aaaaaaaa", T0 + 10 * D)), 0);
  // 遅い返事の線の境目: 番がお客様の通からちょうど7日は late にしない（お客様の通の窓 matchRowsToTurns もちょうど7日は内＝同じ線）・7日と1ms から late
  const turns7 = [{ conv: "pppppppp", at: new Date(T0 + 7 * D).toISOString() }, { conv: "qqqqqqqq", at: new Date(T0 + 7 * D + 1).toISOString() }];
  const r7 = rowTurnLinksOf([{ conv: "pppppppp", atMs: T0, sendMs: T0 + 7 * D }, { conv: "qqqqqqqq", atMs: T0, sendMs: T0 + 7 * D + 1 }], turns7, SEND, 7);
  assert.deepEqual([r7.linked.send, r7.lateRows], [2, [1]], "ちょうど7日は late にしない・7日と1ms は late");
  assert.equal(matchRowsToTurns([{ conv: "pppppppp", atMs: T0 }], turns7).byTurn.size, 1, "お客様の通の窓もちょうど7日は内（同じ線）");
  // 近い方: 送信の1分前と30秒後なら30秒後・取られた番は飛ばす・minMs（この時刻より前の番に結ばない・ちょうどは結ぶ・NaN は線なし）
  const one1 = (xs: number[], send: number, taken: (c: string, ms: number) => boolean, minMs?: number) => sendLinksOf([{ ri: 0, conv: "x", sendMs: send, minMs }], new Map([["x", xs]]), taken, SEND).get(0) ?? null;
  assert.equal(one1([T0 - MIN, T0 + 30_000], T0, () => false), T0 + 30_000);
  assert.equal(one1([T0 - MIN, T0 + 30_000], T0, (_c, x) => x === T0 + 30_000), T0 - MIN, "取られた番は飛ばす");
  assert.equal(one1([T0 - MIN, T0 + 90_000], T0, () => false, T0 - 30_000), T0 + 90_000, "minMs より前の番は飛ばす");
  assert.equal(one1([T0 - MIN], T0, () => false, T0 - MIN), T0 - MIN, "minMs ちょうどは結ぶ");
  assert.equal(one1([T0 - MIN], T0, () => false, Number.NaN), T0 - MIN, "minMs が NaN＝線なし");
  assert.equal(one1([T0], Number.NaN, () => false), null);
  assert.equal(one1([], T0, () => false), null);
  assert.equal(one1([T0 + SEND + 1], T0, () => false), null, "線の外");
});
t("表の行の結びの正本の取り合い: 同じ番の ±2分に2行なら差の小さい行（表の並びに依らない）・同じ差は送信の前の行・1つの番は1つの行・送信そのものの番・線 0 は送信と同じ時刻の番だけ", () => {
  const MIN = 60_000, SEND = 2 * MIN;
  const at = (ms: number) => new Date(ms).toISOString();
  const X = T0 + 12 * D;
  const turns = [{ conv: "hhhhhhhh", at: at(X) }, { conv: "iiiiiiii", at: at(X) }, { conv: "jjjjjjjj", at: at(X) }, { conv: "jjjjjjjj", at: at(X + 3 * MIN) }, { conv: "kkkkkkkk", at: at(T0 + H) }, { conv: "kkkkkkkk", at: at(T0 + H + MIN) }];
  const rows = [
    { conv: "hhhhhhhh", atMs: T0, sendMs: X + MIN }, // 0: 番から1分 → 負ける（collision）
    { conv: "hhhhhhhh", atMs: T0 + 1000, sendMs: X }, // 1: 番ちょうど → 勝つ（表では後ろでも）
    { conv: "iiiiiiii", atMs: T0, sendMs: X + MIN }, // 2: 番の1分後 → 同じ差なら送信の前の行が勝つ（collision）
    { conv: "iiiiiiii", atMs: T0, sendMs: X - MIN }, // 3: 番の1分前 → 勝つ
    { conv: "jjjjjjjj", atMs: T0, sendMs: X + MIN }, // 4: X（1分）と X+3分（2分）の両方に届く → 近い X
    { conv: "jjjjjjjj", atMs: T0, sendMs: X + 2 * MIN }, // 5: X（2分）と X+3分（1分）→ X+3分（4 と取り合わない）
    { conv: "kkkkkkkk", atMs: T0, sendMs: T0 + H + MIN }, // 6: 送信ちょうどの番 T0+H+1分（前の1回目ならお客様の通の後の最初の番 T0+H に結んだ）
  ];
  const m = rowTurnLinksOf(rows, turns, SEND, 7);
  assert.equal(m.byTurn.get(turnKeyMs("hhhhhhhh", X)), 1, "番ちょうどの行が勝つ");
  assert.equal(m.byTurn.get(turnKeyMs("iiiiiiii", X)), 3, "同じ差は送信の前の行");
  assert.equal(m.byTurn.get(turnKeyMs("jjjjjjjj", X)), 4);
  assert.equal(m.byTurn.get(turnKeyMs("jjjjjjjj", X + 3 * MIN)), 5);
  assert.equal(m.byTurn.get(turnKeyMs("kkkkkkkk", T0 + H + MIN)), 6, "送信そのものの番");
  assert.equal(m.byTurn.get(turnKeyMs("kkkkkkkk", T0 + H)), undefined);
  assert.equal(matchRowsToTurns(rows, turns).byTurn.get(turnKeyMs("kkkkkkkk", T0 + H)), 6, "前の1回目はお客様の通の後の最初の番だった");
  assert.deepEqual(m.unmatched, { noConv: 0, noSendAt: 0, noTurnNear: 0, collision: 2 });
  assert.deepEqual(m.lateRows, [1, 3, 4, 5]);
  assert.equal(new Set(m.byTurn.values()).size, m.byTurn.size, "1つの行は1つの番だけ");
  // 表の並びを逆にしても同じ組（行の番号は逆の並びの番号）
  const rev = [...rows].reverse();
  const back = (ri: number) => rows.length - 1 - ri;
  const pairs = (x: Map<string, number>, f: (ri: number) => number) => [...x].map(([k, ri]) => `${k}=${f(ri)}`).sort();
  assert.deepEqual(pairs(rowTurnLinksOf(rev, turns, SEND, 7).byTurn, back), pairs(m.byTurn, (ri) => ri), "並びに依らない");
  // 線 0 は送信と同じ時刻の番だけ（線は呼ぶ側が渡す＝turn-backdata.TURN_SEND_MAX_MS）
  assert.deepEqual([...rowTurnLinksOf(rows, turns, 0, 7).byTurn.values()].sort((a, b) => a - b), [1, 6]);
});
t("ブレインの記録の一手: 空＝返信・null＝回っていない・ほかは AIX の鍵", () => {
  assert.equal(brainActOf(""), "reply");
  assert.equal(brainActOf("  "), "reply");
  assert.equal(brainActOf(null), null);
  assert.equal(brainActOf(undefined), null);
  assert.equal(brainActOf("estimate_sheet"), "aix:estimate_sheet");
});
t("近さ: 長さ1に直して内積（cos）・点数は近い順の重みで和が1・足しの重みが効く", () => {
  const u = unitize([3, 4]);
  assert.ok(near(u[0], 0.6) && near(u[1], 0.8));
  assert.ok(near(dot(u, u), 1));
  const sc = knnScores([{ j: 0, s: 0.9 }, { j: 1, s: 0.85 }, { j: 2, s: 0.5 }], (j) => ["reply:answer", "reply:promise", "reply:answer"][j], 0.05);
  assert.ok(near(Object.values(sc).reduce((s, v) => s + v, 0), 1));
  assert.ok(sc["reply:answer"] > sc["reply:promise"], "一番近い事例が重い");
  const w1 = Math.exp(-0.05 / 0.05);
  assert.ok(near(sc["reply:promise"], w1 / (1 + w1 + Math.exp(-0.4 / 0.05))));
  const sc2 = knnScores([{ j: 0, s: 0.9 }, { j: 1, s: 0.9 }], (j) => ["reply:answer", "reply:promise"][j], 0.05, (j) => (j === 1 ? 3 : 1));
  assert.ok(near(sc2["reply:promise"], 0.75), "足しの重み 3 倍");
  assert.deepEqual(knnScores([], () => "x", 0.05), {});
});
t("点数→粒ごとの並び: 道・ボタン・返信の型にまとめて多い順・足りない枠は fill の順で4つまで", () => {
  const r = rankOfScores({ "reply:answer": 0.3, "reply:promise": 0.25, "aix:estimate_sheet": 0.45 }, { path: ["aix", "reply"], button: ["aix:viewing_invite"], kind: ["aix:viewing_invite", "reply:answer"] });
  assert.deepEqual(r.path, ["reply", "aix"], "返信 0.55 > AIX 0.45");
  assert.deepEqual(r.button, ["reply", "aix:estimate_sheet", "aix:viewing_invite"]);
  assert.deepEqual(r.kind, ["aix:estimate_sheet", "reply:answer", "reply:promise", "aix:viewing_invite"]);
});
t("ブレインの一手を足す: AIX はその鍵に・返信は返信の型の割合で分ける（返信の中の並びは変えない）・和は1", () => {
  const a = withBrain({ "reply:answer": 1 }, "aix:viewing_invite", 0.5);
  assert.ok(near(a["aix:viewing_invite"], 1 / 3) && near(a["reply:answer"], 2 / 3));
  const b = withBrain({ "reply:answer": 0.3, "reply:promise": 0.1, "aix:estimate_sheet": 0.6 }, "reply", 0.4);
  assert.ok(near(b["reply:answer"] / b["reply:promise"], 3), "返信の中の比は同じ");
  assert.ok(near(Object.values(b).reduce((s, v) => s + v, 0), 1));
  assert.ok(b["aix:estimate_sheet"] < 0.6, "返信の重みが上がった分 AIX は下がる");
  assert.deepEqual(withBrain({ "reply:answer": 1 }, null, 0.5), { "reply:answer": 1 }, "ブレインが無ければそのまま");
  assert.deepEqual(brainOnly("aix:meeting_place", { "reply:answer": 1 }), { "aix:meeting_place": 1 });
  const bo = brainOnly("reply", { "reply:answer": 0.2, "reply:promise": 0.6, "aix:x": 0.2 });
  assert.ok(near(bo["reply:promise"], 0.75) && near(bo["reply:answer"], 0.25) && bo["aix:x"] === undefined);
  assert.deepEqual(brainOnly("reply", { "aix:x": 1 }), { "reply:answer": 1 }, "返信の型が分からない時は答えるだけ");
});
t("先を覗かない: 候補はその番より前・ほかの会話の番だけ（後の番・同じ会話の前の番は入らない）・文の近さの順", () => {
  const xs = [
    mk(0, "a", "reply:answer"), mk(1, "b", "aix:estimate_sheet"), mk(2, "c", "reply:promise"),
    mk(3, "d", "aix:viewing_invite"), mk(4, "e", "aix:meeting_place"), mk(5, "d", "reply:wait"),
  ];
  const vs = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.9, 0.1, 0], [0.9, 0.1, 0], [1, 0, 0]];
  const { recs, stats } = build(xs, vs);
  const r3 = recs.find((r) => r.at === xs[3].at)!;
  assert.equal(r3.cand.A2!.kind[0], "reply:answer", "一番近い過去の事例");
  for (const m of ["A2v1", "A2", "A3", "A4"] as const) assert.ok(!r3.cand[m]!.kind.includes("aix:meeting_place"), `${m}: 後の番の手は入らない`);
  const r5 = recs.find((r) => r.at === xs[5].at)!;
  assert.deepEqual(r5.cand.A2!.kind.slice(0, 2), ["reply:answer", "aix:meeting_place"], "ほかの会話の近い順");
  for (const m of ["A2v1", "A2", "A3", "A4"] as const) assert.ok(!r5.cand[m]!.kind.includes("aix:viewing_invite"), `${m}: 同じ会話の前の番は入らない`);
  assert.equal(stats.built, recs.length);
  assert.ok(recs.every((r) => r.cand.A0 && r.cand.A1), "A0/A1 も同じ番に並ぶ（同じ分母）");
});
t("埋め込みの無い番は比べの行を作らない（数えに出す）・前の事例が少ない番も外す", () => {
  const xs = [mk(0, "a", "reply:answer"), mk(1, "b", "reply:answer"), mk(2, "c", "reply:promise"), mk(3, "d", "reply:answer"), mk(4, "e", "reply:answer")];
  const { recs, stats } = build(xs, [[1, 0, 0], null, [0, 1, 0], null, [1, 0, 0]]);
  assert.deepEqual(recs.map((r) => r.at), [xs[4].at], "前に埋め込みのある他の会話が2番以上ある番だけ");
  assert.equal(stats.withVec, 2, "埋め込みのある比べの行（番2・番4）");
  assert.equal(stats.fewPast, 1, "番2は前の事例が1つだけ");
});
t("A3 地図で絞って文の近さ: 同じ駅に事例が足りればその中で並べる・足りなければ文の近さだけ（A2）に戻す", () => {
  const xs = [
    mk(0, "a", "reply:answer"), mk(1, "b", "reply:answer"),
    mk(2, "c", "aix:meeting_place", { station: "viewing_arrange" }), mk(3, "d", "aix:meeting_place", { station: "viewing_arrange" }),
    mk(4, "e", "aix:viewing_invite", { station: "viewing_arrange" }), mk(5, "f", "reply:wait", { station: "contract" }),
  ];
  const vs = [[1, 0, 0], [1, 0, 0], [0, 1, 0], [0, 1, 0], [1, 0, 0], [1, 0, 0]];
  const { recs } = build(xs, vs);
  const r4 = recs.find((r) => r.at === xs[4].at)!;
  assert.equal(r4.cand.A2!.kind[0], "reply:answer", "文の近さだけなら別の駅の事例");
  assert.equal(r4.level3, "L3");
  assert.equal(r4.cand.A3!.kind[0], "aix:meeting_place", "同じ駅の中で並べる");
  const r5 = recs.find((r) => r.at === xs[5].at)!;
  assert.equal(r5.level3, "A2", "同じ駅の事例が無い");
  assert.deepEqual(r5.cand.A3!.kind.slice(0, 2), r5.cand.A2!.kind.slice(0, 2));
});
t("A3 の足りない枠（3〜4つ目）は 全体の近い事例（A2 の並び）→地図の多さ の順で埋める", () => {
  const xs = [
    mk(0, "a", "reply:answer"), mk(1, "b", "reply:wait"), mk(2, "c", "reply:wait"),
    mk(3, "d", "aix:meeting_place", { station: "viewing_arrange" }), mk(4, "e", "aix:meeting_place", { station: "viewing_arrange" }),
    mk(5, "f", "aix:viewing_invite", { station: "viewing_arrange" }),
  ];
  const vs = [[1, 0, 0], [0, 0, 1], [0, 0, 1], [0, 1, 0], [0, 1, 0], [1, 0, 0]];
  const r = build(xs, vs).recs.find((x) => x.at === xs[5].at)!;
  assert.deepEqual(r.cand.A1!.kind.slice(0, 3), ["aix:meeting_place", "reply:wait", "reply:answer"], "地図の多さの並び");
  assert.deepEqual(r.cand.A3!.kind.slice(0, 3), ["aix:meeting_place", "reply:answer", "reply:wait"], "絞った中の次は全体の近い事例");
  // 絞った中の遠い事例の名残（点数 2% 以下）は使わず、全体の近い事例に回す
  const ys = [
    mk(0, "a", "reply:answer"), mk(1, "b", "reply:wait"), mk(2, "c", "reply:wait"),
    mk(3, "d", "aix:meeting_place", { station: "viewing_arrange" }), mk(4, "e", "reply:promise", { station: "viewing_arrange" }),
    mk(5, "f", "aix:viewing_invite", { station: "viewing_arrange" }),
  ];
  const ws = [[0, 0.95, Math.sqrt(1 - 0.95 ** 2)], [0, 0, 1], [0, 0, 1], [0, 1, 0], [1, 0, 0], [0, 1, 0]];
  const q = build(ys, ws).recs.find((x) => x.at === ys[5].at)!;
  assert.equal(q.level3, "L3");
  assert.deepEqual(q.cand.A3!.kind.slice(0, 3), ["aix:meeting_place", "reply:answer", "reply:wait"], "名残の reply:promise は3つ目までに入らない");
  const raw = build(ys, ws, { ...VO, minShare: 0 }).recs.find((x) => x.at === ys[5].at)!;
  assert.equal(raw.cand.A3!.kind[1], "reply:promise", "切りを 0 にすると名残が2つ目に入る（比べの確かめ）");
  assert.deepEqual(rankOfScores({ a: 0.99, b: 0.01 }, { path: [], button: [], kind: ["c"] }, 0.02).kind, ["a", "c"]);
});
t("A4 手元の材料: 近さが同じなら 進みが同じ事例・この会話の前の一手が同じ事例を重く", () => {
  const xs = [mk(0, "a", "reply:wait"), mk(1, "b", "reply:ask"), mk(2, "c", "reply:promise"), mk(3, "d", "reply:wait")];
  const vs = [[1, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 0]];
  const { recs } = build(xs, vs, VO, { stage: ["hearing", "proposing", "x", "hearing"] });
  const r = recs.find((x) => x.at === xs[3].at)!;
  assert.equal(r.cand.A3!.kind[0], "reply:ask", "A3 は同じ点数なら名前の順");
  assert.equal(r.cand.A4!.kind[0], "reply:wait", "進みが同じ事例が重い");
  // 前の一手: 同じ会話の前の番の手が同じ事例
  const ys = [mk(0, "a", "aix:estimate_sheet"), mk(1, "d", "aix:estimate_sheet"), mk(2, "a", "reply:wait"), mk(3, "b", "reply:ask"), mk(4, "d", "reply:wait")];
  const ws = [[0, 1, 0], [0, 1, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0]];
  const q = build(ys, ws).recs.find((x) => x.at === ys[4].at)!;
  assert.equal(q.cand.A3!.kind[0], "reply:ask");
  assert.equal(q.cand.A4!.kind[0], "reply:wait", "前の一手（見積書）が同じ会話の事例が重い");
});
t("A5・B 本番のブレインの一手: A5 は点数に足す・B はブレインの一手を1つ目に（返信の型は A4 の並び）・ブレインの無い番は作らない", () => {
  const xs = [mk(0, "a", "reply:answer"), mk(1, "b", "reply:answer"), mk(2, "c", "reply:promise"), mk(3, "d", "aix:viewing_invite"), mk(4, "e", "reply:answer")];
  const vs = [[1, 0, 0], [1, 0, 0], [0, 1, 0], [1, 0, 0], [1, 0, 0]];
  const { recs, stats } = build(xs, vs, { ...VO, betaBrain: 2 }, { brain: [null, null, null, "aix:viewing_invite", null] });
  const r3 = recs.find((x) => x.at === xs[3].at)!;
  assert.equal(r3.cand.A4!.kind[0], "reply:answer");
  assert.equal(r3.cand.A5!.kind[0], "aix:viewing_invite", "重み 2 のブレインが上回る");
  assert.equal(r3.cand.B!.kind[0], "aix:viewing_invite");
  assert.equal(r3.brain, "aix:viewing_invite");
  const r4 = recs.find((x) => x.at === xs[4].at)!;
  assert.equal(r4.cand.A5, undefined, "ブレインの記録の無い番に A5 は無い");
  assert.equal(stats.withBrain, 1);
  const half = build(xs, vs, VO, { brain: [null, null, null, "aix:viewing_invite", null] }).recs.find((x) => x.at === xs[3].at)!;
  assert.deepEqual(half.cand.A5!.kind.slice(0, 2), ["reply:answer", "aix:viewing_invite"], "重み 0.5 なら2つ目");
});
t("行き先: 近い事例のうちその番の時刻までに窓が閉じた番だけ・A0 の割合へ縮める", () => {
  const xs = [
    mk(0, "a", "reply:answer", { nextCustH: 1 }), mk(1, "b", "reply:answer", { nextCustH: null }),
    { ...mk(2, "c", "reply:answer", { nextCustH: 1 }), at: new Date(T0 + 4 * D).toISOString() },
    { ...mk(3, "d", "reply:answer", { nextCustH: 1 }), at: new Date(T0 + 4 * D + H).toISOString() },
  ];
  const vs = [[1, 0, 0], [0, 1, 0], [1, 0, 0], [1, 0, 0]];
  const r = build(xs, vs).recs.find((x) => x.at === xs[3].at)!;
  assert.equal(r.pred.A0!.reply24, 0.5, "窓が閉じた2番（返事あり1・なし1）");
  const w1 = Math.exp(-1 / VO.tau);
  const expect = (1 + VO.shrink * 0.5) / (1 + w1 + VO.shrink);
  assert.ok(near(r.pred.A2!.reply24!, expect), `窓の閉じていない番2（近さ1・返事あり）は入らない ${r.pred.A2!.reply24} ≈ ${expect}`);
});
t("A7 決定の版: 竹内さんの決定を題と札の言葉で手に結ぶ・事例の後でこの番までのその手の決定の数だけ軽く・この番より後の決定は数えない", () => {
  assert.equal(isOwnerDecision("【決定】見積の催促はすぐ見積書", [], 1), true);
  assert.equal(isOwnerDecision("【絶対・最優先】AIX と返信の分け方", [], 0), true);
  assert.equal(isOwnerDecision("見送りの後は条件ヒアリング", ["竹内さんの決定"], 1), true);
  assert.equal(isOwnerDecision("【決定】段が P2 の行", [], 2), false, "P2 は決定に数えない");
  assert.equal(isOwnerDecision("ただの知見", ["汎用"], 1), false);
  assert.equal(isOwnerDecision("【決定】x", [], null), false);
  assert.ok(decisionActsOf("【決定】見積の催促はすぐ見積書の AIX", []).includes("aix:estimate_sheet"));
  assert.ok(decisionActsOf("【決定】確認後の内覧", ["場面:内覧"]).includes("aix:viewing_invite"));
  assert.deepEqual(decisionActsOf("【決定】作業の地図は今の場所の把握", ["地図"]), [], "手に結べない決定は使わない");
  assert.equal(countBetween([1, 2, 3, 5], 1, 3), 2);
  assert.equal(countBetween([1, 2, 3, 5], 3, 3), 0);
  assert.equal(countBetween([1, 2, 3, 5], 0, 10), 4);
  assert.equal(countBetween([], 0, 10), 0);
  const xs = [
    mk(0, "a", "aix:estimate_sheet"), mk(1, "b", "reply:ask"),
    { ...mk(2, "c", "reply:answer"), at: new Date(T0 + 4 * D).toISOString() }, { ...mk(3, "d", "reply:answer"), at: new Date(T0 + 6 * D).toISOString() },
  ];
  const vs = [[1, 0, 0], [0, 0, 1], [1, 0, 0], [1, 0, 0]];
  const recs = compareRecords(xs, new Map(), SNAP, CMP);
  const vec = new Map<string, VecInput>(xs.map((x, i) => [turnKeyMs(x.conv, Date.parse(x.at)), { stage: null, v1: unitize(vs[i]), v2: unitize(vs[i]) }]));
  const runWith = (ds: DecisionEvent[] | undefined, o = VO) => vectorRecords({ turns: xs, recs, vec, decisions: ds, ms: new Map(), snapshotMs: SNAP }, o);
  const target = (res: ReturnType<typeof runWith>) => res.recs.find((r) => r.at === xs[3].at)!;
  const before = { id8: "d1", atMs: T0 + D, acts: ["aix:estimate_sheet"] }, after = { id8: "d2", atMs: T0 + 7 * D, acts: ["aix:estimate_sheet"] };
  assert.equal(target(runWith(undefined)).cand.A4!.kind[0], "aix:estimate_sheet", "同じ点数なら名前の順");
  assert.equal(target(runWith(undefined)).cand.A7, undefined, "決定を渡さなければ A7 は作らない");
  const w = runWith([before]);
  assert.equal(target(w).cand.A7!.kind[0], "reply:answer", "見積の決定より前の見積の事例が軽くなる");
  assert.equal(w.stats.decisionTouched, 2, "番2（4日目）と番3（6日目）の両方で、決定（1日目）より前の見積の事例（0日目）が近い事例に入る");
  assert.equal(target(runWith([after])).cand.A7!.kind[0], "aix:estimate_sheet", "この番より後の決定は数えない");
  assert.equal(target(runWith([{ ...before, acts: ["aix:viewing_invite"] }])).cand.A7!.kind[0], "aix:estimate_sheet", "ほかの手の決定は効かない");
  // A7r: 新しい事例を重く（見積の古い事例2つ・答えの新しい事例1つ）
  const ys = [mk(0, "a", "aix:estimate_sheet"), mk(1, "b", "aix:estimate_sheet"), mk(2, "c", "reply:answer"), mk(3, "d", "reply:answer")];
  const recs2 = compareRecords(ys, new Map(), SNAP, CMP);
  const vec2 = new Map<string, VecInput>(ys.map((x) => [turnKeyMs(x.conv, Date.parse(x.at)), { stage: null, v1: unitize([1, 0, 0]), v2: unitize([1, 0, 0]) }]));
  const r2 = (o: typeof VO) => vectorRecords({ turns: ys, recs: recs2, vec: vec2, ms: new Map(), snapshotMs: SNAP }, o).recs.find((r) => r.at === ys[3].at)!;
  assert.equal(r2(VO).cand.A4!.kind[0], "aix:estimate_sheet", "A4 は数の多い見積");
  assert.equal(r2({ ...VO, halfLifeDays: 1 }).cand.A7r!.kind[0], "reply:answer", "半減期 1日なら新しい事例が勝つ");
  assert.equal(r2({ ...VO, halfLifeDays: 1e9 }).cand.A7r!.kind[0], "aix:estimate_sheet", "半減期がとても長ければ A4 と同じ");
});
const vr = (conv: string, kind: string, score: VecRec["score"], o: Partial<VecRec> = {}): VecRec => ({
  conv, at: "", group: "fit", station: "s", scene: "ack", aim: [], near: { next: [], prev: [] },
  truth: { path: kind.startsWith("aix:") ? "aix" : "reply", button: kind.startsWith("aix:") ? kind : "reply", kind }, y: { reply24: null, viewing14: null, apply30: null, stop7: null },
  cand: { A0: { path: ["reply"], button: ["reply"], kind: ["reply:promise"] }, A1: { path: ["reply"], button: ["reply"], kind: ["reply:promise", "reply:answer"] } },
  pred: {}, score, level3: "A2", brain: null, ...o,
});
t("A6 混ぜ: 重みは渡した組（当てはめる組）だけで決める・同じ当たりなら重みの和が小さい方・決めた重みで全部の行に足す", () => {
  const fit = [1, 2, 3, 4].map((i) => vr(`f${i}`, "reply:answer", { A1: { "reply:promise": 1 }, A2: { "reply:answer": 1 }, A4: { "reply:answer": 0.6, "reply:promise": 0.4 } }));
  const m = fitMixWeights(fit);
  assert.equal(m.w.A1, 0, "外れる A1 の重みは 0");
  assert.ok(m.w.A2 + m.w.A4 > 0);
  assert.equal(m.w.A1 + m.w.A2 + m.w.A4 + m.w.brain, 0.5, "一番小さい重みの組");
  assert.equal(m.kind1, 100);
  assert.equal(m.tried, 255);
  const hold = [vr("h1", "reply:promise", { A1: { "reply:promise": 1 }, A2: { "reply:answer": 1 }, A4: { "reply:answer": 1 } }, { group: "hold" })];
  assert.deepEqual(fitMixWeights(fit).w, m.w, "取っておいた組は渡さない＝重みは変わらない");
  applyMix([...fit, ...hold], m.w);
  assert.equal(fit[0].cand.A6!.kind[0], "reply:answer");
  assert.equal(hold[0].cand.A6!.kind[0], "reply:answer", "取っておいた組は外れのまま数える");
  assert.deepEqual(mixScores(fit[0], { A1: 0, A2: 0, A4: 0, brain: 1 }), {}, "ブレインの無い行にブレインの重みは効かない");
});
t("表は比べる方法が全部そろう番だけ（同じ分母）・差の幅は同じ種で同じ・外れの型と駅の表", () => {
  const a = vr("c1", "reply:answer", {}, { cand: { A0: { path: ["reply"], button: ["reply"], kind: ["reply:promise"] }, A1: { path: ["reply"], button: ["reply"], kind: ["reply:answer"] }, A2: { path: ["reply"], button: ["reply"], kind: ["reply:promise", "reply:answer"] } } });
  const b = vr("c2", "reply:answer", {}, { cand: { A0: { path: ["reply"], button: ["reply"], kind: ["reply:answer"] }, A1: { path: ["reply"], button: ["reply"], kind: ["reply:promise"] } } });
  assert.equal(commonOf([a, b], ["A0", "A1", "A2"]).length, 1);
  const h = vecHitTable([a, b], ["A0", "A1", "A2"]);
  assert.equal(h.n, 1);
  assert.deepEqual(h.hit.A1!.kind.slice(0, 2), [100, 100]);
  assert.deepEqual(h.hit.A2!.kind.slice(0, 2), [0, 100]);
  assert.deepEqual(h.hit.A0!.kind.slice(0, 1), [0]);
  const xs = [a, { ...a, conv: "c3" }, { ...a, conv: "c4" }];
  const c1 = vecDiffCI(xs, "A1", "A2", "kind", 1, 200, 7), c2 = vecDiffCI(xs, "A1", "A2", "kind", 1, 200, 7);
  assert.deepEqual(c1, c2);
  assert.equal(c1.diff, 100);
  assert.equal(c1.n, 3);
  assert.deepEqual(vecMissTable([a, b], "A2").map((x) => x.type), ["promise_but_onhand"], "約束と出たが竹内さんは答えた（A2 の無い行は数えない）");
  assert.equal(vecStationTable([a, b], ["A1", "A2"])[0].n, 1);
  const bt = vecBrierTable([{ ...a, y: { ...a.y, viewing14: true }, pred: { A0: { viewing14: 0.5 }, A1: { viewing14: 0.9 } } }], ["A0", "A1", "A2"]);
  assert.equal(bt.viewing14.n, 1);
  assert.equal(bt.viewing14.by.A0, 0.25);
  assert.equal(bt.viewing14.skillVsA0.A1, 96);
  assert.equal(bt.reply24.n, 0);
});
t("方法の名簿と説明がそろう", () => {
  for (const m of VEC_METHODS) assert.ok(VEC_METHOD_NOTE[m]?.length > 4, m);
});
t("台本の形: 純関数は DB・LLM を読み込まない／台本は DB を夜だけ・頁読みで・取っておいた組を重みに使わない", () => {
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const lib = strip(readFileSync(join(__dirname, "..", "rag-vector-compare.ts"), "utf8"));
  assert.ok(!/supabase|fetch\(|anthropic|openai|deepseek|llm-/i.test(lib), "純関数");
  const cli = strip(readFileSync(join(__dirname, "..", "..", "rag-vector-compare.ts"), "utf8"));
  assert.ok(!/llm-alt-provider|llm-cassette|anthropic|deepseek|embedBatch|embeddings\.create/i.test(cli), "LLM・埋め込みを呼ばない");
  const froms = cli.match(/(?<!\b(?:Array|Buffer))\.from\([^;]*;/g) ?? [];
  assert.ok(froms.length >= 3, "表を3つ読む（埋め込み・見張りの番・設計知見の決定）");
  for (const s of froms) assert.ok(/\.range\(|\.limit\(/.test(s), `頁読み: ${s.slice(0, 60)}`);
  assert.ok(/fitNightOk\(Date\.now\(\)\)/.test(cli), "読みは夜だけ");
  assert.ok(/fitMixWeights\(\s*\w+\.filter\(\(r\) => r\.group === "fit"\)/.test(cli), "重みは当てはめる組だけ");
  assert.ok(/slice\(0, 8\)/.test(cli), "会話 id は頭8字だけを手元に置く");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
