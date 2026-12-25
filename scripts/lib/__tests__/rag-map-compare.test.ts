// scripts/lib/__tests__/rag-map-compare.test.ts — 統括の判断の引き方の比べ A0／A1（#1726・LLM 0・DB 0）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brierTable, compareRecords, convBootstrap, hitAt, hitTable, missTypeCore, missTypeOf, shareTop, sliceTable, DEFAULT_OPTS, type CmpTurn, type EvalRec } from "../rag-map-compare";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const H = 3_600_000, D = 86_400_000;
const T0 = Date.parse("2026-09-01T00:00:00Z");
const mk = (i: number, conv: string, act: string, o: Partial<CmpTurn> = {}): CmpTurn => ({ conv, n: i, at: new Date(T0 + i * 2 * D).toISOString(), act, station: "proposing", branch: null, scene: "ack", signal: [], nextCustH: 2, scope: "in", ...o });
const OPTS = { ...DEFAULT_OPTS, warmup: 2, minPast: 2, minResolved: 1 };
const SNAP = T0 + 400 * D;

t("時間で分ける: 候補はその番より前の番だけ（後の番の手は入らない）", () => {
  const xs = [mk(0, "a", "reply:answer"), mk(1, "b", "reply:promise"), mk(2, "c", "aix:estimate_sheet"), mk(3, "d", "aix:viewing_invite")];
  const r = compareRecords(xs, new Map(), SNAP, OPTS);
  const third = r.find((x) => x.truth.kind === "aix:estimate_sheet")!;
  assert.deepEqual([...third.cand.A0.kind].sort(), ["reply:answer", "reply:promise"]);
  assert.ok(!third.cand.A1.kind.includes("aix:viewing_invite"));
});
t("他の会話だけ: 同じ会話の前の番は引かない（otherConvOnly）・引く版では入る", () => {
  const xs = [mk(0, "a", "reply:answer"), mk(1, "b", "reply:answer"), mk(2, "c", "aix:estimate_sheet"), mk(3, "c", "aix:estimate_sheet")];
  const only = compareRecords(xs, new Map(), SNAP, OPTS).find((x) => x.at === xs[3].at)!;
  assert.ok(!only.cand.A0.kind.includes("aix:estimate_sheet"), "同じ会話の手は入らない");
  const all = compareRecords(xs, new Map(), SNAP, { ...OPTS, otherConvOnly: false }).find((x) => x.at === xs[3].at)!;
  assert.ok(all.cand.A0.kind.includes("aix:estimate_sheet"));
});
t("地図の位置: 細かい段に事例が足りれば、その段の多い手を先に・足りなければ上の段へ・4つまで全体で埋める", () => {
  const xs = [
    mk(0, "a", "reply:answer", { station: "hearing" }), mk(1, "b", "reply:answer", { station: "hearing" }), mk(2, "c", "reply:answer", { station: "hearing" }),
    mk(3, "d", "aix:viewing_invite", { station: "viewing_arrange", scene: "viewing" }), mk(4, "e", "aix:viewing_invite", { station: "viewing_arrange", scene: "viewing" }),
    mk(5, "f", "aix:meeting_place", { station: "viewing_arrange", scene: "ack" }), mk(6, "g", "aix:meeting_place", { station: "viewing_arrange", scene: "ack" }),
    mk(7, "h", "aix:viewing_invite", { station: "viewing_arrange", scene: "viewing" }),
  ];
  const r = compareRecords(xs, new Map(), SNAP, OPTS).find((x) => x.at === xs[7].at)!;
  assert.equal(r.level, "L3");
  assert.equal(r.cand.A1.kind[0], "aix:viewing_invite", "同じ駅・場面の手が先");
  assert.equal(r.cand.A1.kind[1], "aix:meeting_place", "同じ駅（上の段）の手が次");
  assert.equal(r.cand.A1.kind.length, 3, "過去の手は3種類だけ");
  assert.equal(r.cand.A0.kind[0], "reply:answer", "引かない時は全体の多さ");
  assert.equal(hitAt("A1", "kind", 1)([r]), 100);
  assert.equal(hitAt("A0", "kind", 1)([r]), 0);
  // #1721 当てはめの輪の P2 の塊: 揃えた段の事例の数と一手の割合（一番細かい使えた段・全体へ戻した時は G）
  assert.deepEqual(r.cases, { level: "L3", n: 2, top: [{ act: "aix:viewing_invite", share: 1 }] });
  const g = compareRecords(xs, new Map(), SNAP, OPTS).find((x) => x.at === xs[2].at)!;
  assert.equal(g.cases?.level, g.level, "事例の段は候補の段と同じ");
  assert.ok((g.cases?.n ?? 0) >= 2 && (g.cases?.top ?? []).every((x) => x.share > 0 && x.share <= 1));
  assert.deepEqual(shareTop(["a", "b", "a", "c", "a", "b"], 2), [{ act: "a", share: 0.5 }, { act: "b", share: 0.333 }], "多い順・小数3桁・k まで");
});
t("行き先の割合は、その番の時刻までに窓が閉じた番だけ（先の結末を覗かない）", () => {
  // 最後の番の 1時間前の番は 24時間の窓が閉じていない＝割合に入れない
  const xs = [mk(0, "a", "reply:answer", { nextCustH: 1 }), mk(1, "b", "reply:answer", { nextCustH: 1 }),
    { ...mk(2, "c", "reply:answer", { nextCustH: null }), at: new Date(T0 + 6 * D - H).toISOString() }, mk(3, "d", "reply:answer", { nextCustH: 1 })];
  const r = compareRecords(xs, new Map(), SNAP, OPTS).find((x) => x.at === xs[3].at)!;
  assert.equal(r.pred.A0.reply24, 1, "閉じた2番（どちらも返事あり）だけ");
  // 30日の申込は窓が閉じた番が無い＝出さない
  assert.equal(r.pred.A0.apply30, undefined);
});
t("Brier と技量: 小さいほど良い・技量＝1−B(A1)/B(A0)", () => {
  const rec = (y: boolean, p0: number, p1: number): EvalRec => ({ conv: "x", at: "", station: "s", scene: "s", writerSrc: "device", noise: [], aim: [], level: "G",
    truth: { path: "reply", button: "reply", kind: "reply:answer" }, cand: { A0: { path: [], button: [], kind: [] }, A1: { path: [], button: [], kind: [] } },
    pred: { A0: { viewing14: p0 }, A1: { viewing14: p1 } }, y: { reply24: null, viewing14: y, apply30: null, stop7: null }, near: { next: [], prev: [] } });
  const b = brierTable([rec(true, 0.5, 0.9), rec(false, 0.5, 0.1)]);
  assert.equal(b.viewing14.n, 2);
  assert.equal(b.viewing14.A0, 0.25);
  assert.equal(b.viewing14.A1, 0.01);
  assert.equal(b.viewing14.skill, 96);
  assert.equal(b.reply24.n, 0);
});
t("外れの型: 約束と出たが手元の材料・一手が早い・もう済んだ・返信と AIX・別の AIX・返信の型", () => {
  const rec = (p: string, y: string, near: { next: string[]; prev: string[] } = { next: [], prev: [] }, aim: string[] = []): EvalRec => ({ conv: "x", at: "", station: "s", scene: "s", writerSrc: "device", noise: [], aim, level: "G",
    truth: { path: y.startsWith("aix:") ? "aix" : "reply", button: y.startsWith("aix:") ? y : "reply", kind: y }, cand: { A0: { path: [], button: [], kind: [p] }, A1: { path: [], button: [], kind: [p] } },
    pred: { A0: {}, A1: {} }, y: { reply24: null, viewing14: null, apply30: null, stop7: null }, near });
  assert.equal(missTypeOf(rec("reply:promise", "aix:property_send")), "promise_but_onhand");
  assert.equal(missTypeOf(rec("reply:promise", "reply:wait", { next: [], prev: [] }, ["確かめた結果"])), "promise_but_onhand");
  assert.equal(missTypeOf(rec("aix:estimate_sheet", "reply:invite_estimate", { next: ["aix:estimate_sheet"], prev: [] })), "early");
  assert.equal(missTypeOf(rec("aix:estimate_sheet", "reply:answer", { next: [], prev: ["aix:estimate_sheet"] })), "done");
  assert.equal(missTypeOf(rec("reply:invite_viewing", "aix:property_recommendation")), "reply_vs_aix");
  assert.equal(missTypeOf(rec("aix:viewing_invite", "aix:meeting_place")), "other_aix");
  assert.equal(missTypeOf(rec("reply:answer", "reply:wait")), "reply_kind");
  assert.equal(missTypeOf(rec("reply:answer", "reply:answer")), null);
  // #1721 当てはめの輪は同じ決まりを missTypeCore で使う（比べの行が無くても数えられる）
  for (const [p, y] of [["reply:promise", "aix:property_send"], ["aix:viewing_invite", "aix:meeting_place"], ["reply:answer", "reply:wait"], ["reply:invite_viewing", "aix:property_recommendation"]] as const) {
    assert.equal(missTypeCore(p, y, [], { next: [], prev: [] }), missTypeOf(rec(p, y)), `${p}→${y}`);
  }
  assert.equal(missTypeCore(undefined, "reply:answer", [], { next: [], prev: [] }), null, "答えが無ければ外れの型も無い");
});
t("会話で束ねたブートストラップ: 同じ種で同じ幅・1つの会話だけなら幅は点", () => {
  const xs = [mk(0, "a", "reply:answer"), mk(1, "b", "reply:answer"), mk(2, "c", "reply:answer"), mk(3, "d", "reply:promise"), mk(4, "e", "reply:answer")];
  const r = compareRecords(xs, new Map(), SNAP, OPTS);
  const a = convBootstrap(r, hitAt("A0", "kind", 1), 200, 7), b = convBootstrap(r, hitAt("A0", "kind", 1), 200, 7);
  assert.deepEqual(a, b);
  const one = r.filter((x) => x.conv === r[0].conv);
  const c = convBootstrap(one, hitAt("A0", "kind", 1), 50, 1);
  assert.equal(c.lo, c.hi);
  assert.equal(hitTable(r).A0.kind.length, 4);
  assert.equal(sliceTable(r, (x) => x.station, 3)[0].n, r.length);
});
t("台本は表だけを読む（LLM の口・DB を読み込まない）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "rag-map-compare.ts"), "utf8");
  assert.ok(!/supabase|llm-alt-provider|llm-cassette|anthropic|openai|deepseek/i.test(src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), "読み込みが無い");
  const lib = readFileSync(join(__dirname, "..", "rag-map-compare.ts"), "utf8");
  assert.ok(!/supabase|fetch\(|anthropic|openai/i.test(lib.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
