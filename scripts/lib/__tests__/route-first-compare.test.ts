// scripts/lib/__tests__/route-first-compare.test.ts — A8 道を先に決めてから引く（#1726 A8・LLM 0・DB 0）
import assert from "node:assert/strict";
import { compareRecords, type CmpTurn, type CompareOpts } from "../rag-map-compare";
import { SUBSETS, fixedBroken, pickOf, rfBrier, rfDiffCI, rfHitAt, routeFirstRecords, routeHit, turnKeyOf } from "../route-first-compare";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const D = 86_400_000;
const day = (n: number) => new Date(Date.parse("2026-10-01T03:00:00.000Z") + n * D).toISOString();
const mk = (conv: string, n: number, act: string, station = "S", nextCustH?: number): CmpTurn => ({ conv, n: 1, at: day(n), act, station, branch: "B", scene: "X", signal: [], scope: "in", nextCustH: nextCustH ?? (act.startsWith("aix:") ? 100 : 1) });
// 過去: 返信 5（答え3・約束2）・AIX 4（見積3・物件を送る1）。p9 の見積はピッカーが分からない
const turns: CmpTurn[] = [
  mk("p1aaaaaa", 1, "reply:answer"), mk("p2aaaaaa", 2, "reply:answer"), mk("p3aaaaaa", 3, "reply:answer"),
  mk("p4aaaaaa", 4, "reply:promise"), mk("p5aaaaaa", 5, "reply:promise"),
  mk("p6aaaaaa", 6, "aix:estimate_sheet"), mk("p7aaaaaa", 7, "aix:estimate_sheet"), mk("p8aaaaaa", 8, "aix:property_send"), mk("p9aaaaaa", 9, "aix:estimate_sheet"),
  mk("q1aaaaaa", 20, "reply:promise"), mk("q2aaaaaa", 21, "aix:property_send"),
  // 別の駅 S2（目当ての番より後）: 返信の聞く×3 → S2 の番は道の中でも位置で引く
  //   S2 の返信の番は 24時間の返事が無い（駅で行き先が違う）
  mk("r1aaaaaa", 30, "reply:ask", "S2", 100), mk("r2aaaaaa", 31, "reply:ask", "S2", 100), mk("r3aaaaaa", 32, "reply:ask", "S2", 100), mk("q3aaaaaa", 40, "reply:ask", "S2"),
];
const pick = new Map<string, string | null>([
  [turnKeyOf("p6aaaaaa", day(6)), "estimate_sheet/single"], [turnKeyOf("p7aaaaaa", day(7)), "estimate_sheet/multi"],
  [turnKeyOf("p8aaaaaa", day(8)), "property_send/normal"], [turnKeyOf("p9aaaaaa", day(9)), null],
  [turnKeyOf("q2aaaaaa", day(21)), "property_send/normal"],
]);
const brain = new Map<string, string>([[turnKeyOf("q2aaaaaa", day(21)), "aix:estimate_sheet"]]);
const o: CompareOpts = { otherConvOnly: true, minPast: 2, shrink: 1, warmup: 0, minResolved: 1 };
const snap = Date.parse(day(100));
const recs = routeFirstRecords(turns, new Map(), snap, { pick, brain }, o);
const at = (conv: string) => recs.find((r) => r.conv === conv)!;

t("数える番は A1（compareRecords）と同じ・A1 の道・ボタン・型の候補はそのまま", () => {
  const base = compareRecords(turns, new Map(), snap, o);
  assert.equal(recs.length, base.length);
  for (const b of base) {
    const r = recs.find((x) => x.conv === b.conv && x.at === b.at)!;
    assert.deepEqual(r.cand.A1!.kind, b.cand.A1.kind);
    assert.deepEqual(r.cand.A1!.button, b.cand.A1.button);
    assert.deepEqual(r.pred.A1, b.pred.A1);
  }
});
t("返信の番: A1 は AIX の手が混ざって返信の型の2つ目まで外れ・道を先に（返信）は2つ目で当たる＝直った", () => {
  const r = at("q1aaaaaa");
  assert.deepEqual(r.cand.A1!.kind, ["aix:estimate_sheet", "reply:answer", "reply:promise", "aix:property_send"]);
  assert.deepEqual(r.cand.A8a!.kind, ["reply:answer", "reply:promise"]);
  assert.equal(r.route.a, "reply");
  assert.equal(r.route.b, "reply");
  assert.equal(r.route.c, undefined, "ブレインの記録の無い番は (c) を作らない");
  assert.equal(r.cand.A8c, undefined);
});
t("AIX の番: 正しい道（AIX）の中ならボタンが2つ目で当たる・駅の多さの道（返信）は外れる＝壊れた（3つ目まで）", () => {
  const r = at("q2aaaaaa");
  assert.deepEqual(r.cand.A1!.button, ["reply", "aix:estimate_sheet", "aix:property_send"]);
  assert.equal(r.route.b, "reply");
  assert.equal(r.route.c, "aix");
  assert.deepEqual(r.cand.A8a!.button, ["aix:estimate_sheet", "aix:property_send"]);
  assert.deepEqual(r.cand.A8b!.button, ["reply"]);
  assert.deepEqual(r.cand.A8c!.button, r.cand.A8a!.button);
  assert.deepEqual(r.cand.A8a!.path, ["aix", "reply"]);
});
t("道の中でも位置（駅）で引く・足りない枠は道の中の全体で埋める", () => {
  const r = at("q3aaaaaa");
  assert.deepEqual(r.cand.A8a!.kind, ["reply:ask", "reply:answer", "reply:promise"]);
  assert.equal(r.level.A8a, "L3");
  assert.equal(r.cand.A1!.kind[0], "reply:ask");
  // 行き先: 道（返信）の割合 6/9 へ、その駅の 0/3 を縮めて寄せる＝(0＋1×6/9)/(3＋1)
  assert.ok(Math.abs(r.pred.A8a!.reply24! - (6 / 9) / 4) < 1e-9, String(r.pred.A8a!.reply24));
});
t("A1 のボタン＋ピッカー: 分からない鍵が多くても候補に入れない", () => {
  const xs: CmpTurn[] = [mk("u1aaaaaa", 1, "aix:estimate_sheet"), mk("u2aaaaaa", 2, "aix:estimate_sheet"), mk("u3aaaaaa", 3, "aix:estimate_sheet"), mk("u4aaaaaa", 4, "aix:estimate_sheet"), mk("u5aaaaaa", 5, "aix:estimate_sheet")];
  const pk = new Map<string, string | null>([[turnKeyOf("u1aaaaaa", day(1)), null], [turnKeyOf("u2aaaaaa", day(2)), null], [turnKeyOf("u3aaaaaa", day(3)), null], [turnKeyOf("u4aaaaaa", day(4)), "estimate_sheet/single"], [turnKeyOf("u5aaaaaa", day(5)), "estimate_sheet/single"]]);
  const r = routeFirstRecords(xs, new Map(), snap, { pick: pk }, o).find((x) => x.conv === "u5aaaaaa")!;
  assert.deepEqual(r.cand.A1!.pick, ["aix:estimate_sheet/single"]);
  assert.deepEqual(r.cand.A8a!.pick, ["aix:estimate_sheet/single"]);
});
t("ボタン＋ピッカー: 分からない鍵（null）は候補にも正解にも使わない・返信の番は reply", () => {
  const r = at("q2aaaaaa");
  assert.equal(r.truth.pick, "aix:property_send/normal");
  assert.deepEqual(r.cand.A8a!.pick, ["aix:estimate_sheet/multi", "aix:estimate_sheet/single", "aix:property_send/normal"]);
  assert.deepEqual(r.cand.A1!.pick, ["reply", "aix:estimate_sheet/multi", "aix:estimate_sheet/single", "aix:property_send/normal"]);
  assert.equal(at("q1aaaaaa").truth.pick, "reply");
  assert.equal(recs.find((x) => x.conv === "p9aaaaaa")!.truth.pick, null);
  assert.equal(pickOf("aix:estimate_sheet", null), null);
  assert.equal(pickOf("reply:answer", "x"), "reply");
});
t("直った・壊れた・道の当たり・切り分けの当たり", () => {
  const two = recs.filter((r) => r.conv === "q1aaaaaa" || r.conv === "q2aaaaaa");
  assert.deepEqual(fixedBroken(two, "A1", "A8a", "kind", 2), { n: 2, fixed: 2, broken: 0 });
  assert.deepEqual(fixedBroken(two, "A1", "A8b", "button", 3), { n: 2, fixed: 0, broken: 1 });
  assert.deepEqual(fixedBroken(two, "A1", "A8a", "pick", 3), { n: 2, fixed: 1, broken: 0 });
  assert.deepEqual(routeHit(two, "b"), { n: 2, pct: 50 });
  assert.deepEqual(routeHit(two, "c"), { n: 1, pct: 100 });
  assert.equal(rfHitAt(two.filter(SUBSETS.aix), "A8a", "button", 2), 100);
  assert.equal(rfHitAt(two.filter(SUBSETS.aix), "A1", "button", 2), 0);
  assert.equal(two.filter(SUBSETS.aixPick).length, 1);
});
t("行き先: 道の中の事例の割合へ（AIX の番は返事が遅い・返信の番は返事が早い）＝正しい道の方が Brier が小さい", () => {
  const r = at("q2aaaaaa");
  assert.equal(r.pred.A8a!.reply24, 0);
  assert.equal(r.pred.A8b!.reply24, 1);
  assert.equal(r.y.reply24, false);
  const b = rfBrier([r], ["A1", "A8a", "A8b"]);
  assert.equal(b.reply24.n, 1);
  assert.ok(b.reply24.by.A8a! < b.reply24.by.A1! && b.reply24.by.A1! < b.reply24.by.A8b!);
});
t("差の幅: 会話で束ねたブートストラップ（決まった乱数＝毎回同じ）", () => {
  const a = rfDiffCI(recs, "A1", "A8a", "kind", 2, 200), b = rfDiffCI(recs, "A1", "A8a", "kind", 2, 200);
  assert.deepEqual(a, b);
  assert.equal(a.n, recs.length);
  assert.ok(a.diff !== null && a.lo !== null && a.hi !== null && a.lo <= a.diff + 1e-9 && a.diff <= a.hi + 1e-9);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
