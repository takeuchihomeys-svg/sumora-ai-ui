// 2026-12-25 作業員W2（台帳 #1708 段2 ①②）: 試験の問題の作戦の欄（scripts/lib/exam-strategy-fields.ts）の試験
// 実行: npx tsx scripts/lib/__tests__/exam-strategy-fields.test.ts（LLM も DB も使わない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { indexStrategyTurns, turnForProblem, strategyFieldsOf, strategyGateRefusal, withStrategyFields, leafCoverageOf, STRATEGY_FIELD_KEYS, STRATEGY_MATCH_TOL_MIN, NEXT_MOVE_MAX_H, LEAF_MIN_PROBLEMS, type StrategyTurnRow } from "../exam-strategy-fields";
import { matchStrategyLeaf, STRATEGY_LEAVES } from "../../../app/lib/strategy-table";
import { problemHash as baselineHash } from "../brain-exam-baseline";
import { problemHash as writerLabelHash } from "../exam-writer-labels";
import { SPEC_KEYS } from "../exam-problems-store";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const H = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const T0 = Date.parse("2026-11-10T03:00:00Z");
const conv = "abcd1234-0000-0000-0000-000000000000";
// 番の時刻＝お客様の最後の通＋返しの遅れ（quietH は 0.1時間に丸め）
const turn = (o: Partial<StrategyTurnRow> & { n: number; custAt: number; quietH: number }): StrategyTurnRow => {
  const or = <K extends keyof StrategyTurnRow>(k: K, d: StrategyTurnRow[K]): StrategyTurnRow[K] => (k in o ? (o[k] as StrategyTurnRow[K]) : d); // null も「書いた値」
  return {
    conv: "abcd1234", n: o.n, at: iso(o.custAt + o.quietH * H), scope: or("scope", "in"), quietH: o.quietH,
    station: or("station", "interested"), branch: or("branch", null), signal: or("signal", ["その他"]), act: or("act", "aix:estimate_sheet"), aim: or("aim", ["見積"]),
    next: or("next", { kind: "申込", h: 50 }), end: or("end", "申込"),
  };
};
const rows: StrategyTurnRow[] = [
  turn({ n: 1, custAt: T0, quietH: 0.5 }),
  turn({ n: 2, custAt: T0 + 2 * 86_400_000, quietH: 1.2, act: "reply:answer", station: "estimate", aim: ["答えるだけ"] }),
  turn({ n: 3, custAt: T0 + 30 * 86_400_000, quietH: 0.1, scope: "post_apply", act: "reply:answer", station: null }),
];
const idx = indexStrategyTurns(rows, "2026-12-25");

t("番の当て: 同じ会話（頭8字）・番の時刻−返しの遅れがお客様の最後の通に5分以内の一番近い番", () => {
  const a = turnForProblem({ conv, at: iso(T0 + 2 * 60_000) }, idx);
  assert.ok(!("why" in a)); assert.equal(a.t.n, 1); assert.equal(Math.round(a.dMin), 2);
  const b = turnForProblem({ conv, at: iso(T0 + 2 * 86_400_000) }, idx);
  assert.ok(!("why" in b)); assert.equal(b.t.n, 2);
  assert.equal(STRATEGY_MATCH_TOL_MIN, 5);
});
t("番の当て: 当たらない訳（会話が表に無い・後に番が無い・時刻の合う番が無い・会話か時刻が無い）", () => {
  const w = (p: { conv?: string; at?: string }) => { const r = turnForProblem(p, idx); return "why" in r ? r.why : null; };
  assert.match(w({ conv: "ffff0000-1", at: iso(T0) })!, /会話が全部の記録の表に無い/);
  assert.match(w({ conv, at: iso(T0 + 60 * 86_400_000) })!, /この時刻の後に竹内さんの番が無い/);
  assert.match(w({ conv, at: iso(T0 + 3 * H) })!, /時刻の合う竹内さんの番が無い（一番近い番まで \d+分＞5分）/);
  assert.match(w({ conv: "", at: iso(T0) })!, /会話か時刻が無い/);
  assert.match(w({ conv, at: "x" })!, /会話か時刻が無い/);
});
t("欄: 葉（作戦の表 matchStrategyLeaf と同じ）・駅・めがけた所・次の1〜2手・結末", () => {
  const f = strategyFieldsOf({ conv, at: iso(T0) }, idx);
  assert.ok(!("why" in f));
  const m = matchStrategyLeaf({ station: "interested", branch: null, signals: ["その他"], act: "aix:estimate_sheet" });
  assert.ok(m, "下の型が作戦の表の葉に入る（入らなくなったら型を替える）");
  assert.deepEqual(f.strategy, { leaf: m!.leaf.id, id: m!.leaf.strategy, mode: m!.leaf.mode, push: m!.leaf.push, hole: null, turn: 1, dMin: 0, record: "2026-12-25" });
  assert.equal(f.station, "interested"); assert.equal(f.aimStation, "見積");
  assert.deepEqual(f.nextMoves, ["aix:estimate_sheet", "reply:answer"], "次の番が14日以内なら2つ目");
  assert.deepEqual(f.outcome, { end: "申込", next: { kind: "申込", h: 50 } });
});
t("欄: 次の番が14日より後なら1つだけ・申込以降の番は葉の外（scope:post_apply）・一手の無い番は穴", () => {
  const f2 = strategyFieldsOf({ conv, at: iso(T0 + 2 * 86_400_000) }, idx);
  assert.ok(!("why" in f2)); assert.deepEqual(f2.nextMoves, ["reply:answer"]); assert.ok(NEXT_MOVE_MAX_H === 14 * 24);
  const f3 = strategyFieldsOf({ conv, at: iso(T0 + 30 * 86_400_000) }, idx);
  assert.ok(!("why" in f3)); assert.equal(f3.strategy.leaf, null); assert.equal(f3.strategy.hole, "scope:post_apply"); assert.equal(f3.station, null);
  const noAct = indexStrategyTurns([turn({ n: 1, custAt: T0, quietH: 0.2, act: null })]);
  const f4 = strategyFieldsOf({ conv, at: iso(T0) }, noAct);
  assert.ok(!("why" in f4)); assert.equal(f4.strategy.leaf, null); assert.equal(f4.strategy.hole, "no_act"); assert.deepEqual(f4.nextMoves, []);
  const noNext = indexStrategyTurns([turn({ n: 1, custAt: T0, quietH: 0.2, next: null, end: null, aim: [] })]);
  const f5 = strategyFieldsOf({ conv, at: iso(T0) }, noNext);
  assert.ok(!("why" in f5)); assert.deepEqual(f5.outcome, { end: null, next: null }); assert.equal(f5.aimStation, null);
});
t("足す入口の門: 付けられない問題は断る・付けられる問題と従業員の番は通す・止める EXAM_ADD_STRATEGY_GATE=off", () => {
  const loaded = { idx, why: null };
  assert.equal(strategyGateRefusal({ conv, at: iso(T0) }, loaded, {}), null);
  assert.match(strategyGateRefusal({ conv, at: iso(T0 + 3 * H) }, loaded, {})!, /^作戦の欄を付けられない: 時刻の合う竹内さんの番が無い.*EXAM_ADD_STRATEGY_GATE=off/);
  assert.equal(strategyGateRefusal({ conv, at: iso(T0 + 3 * H), writer: "employee" }, loaded, {}), null, "正解が従業員の番は通す");
  assert.equal(strategyGateRefusal({ conv, at: iso(T0 + 3 * H) }, loaded, { EXAM_ADD_STRATEGY_GATE: "off" }), null);
  assert.match(strategyGateRefusal({ conv, at: iso(T0) }, { idx: null, why: "全部の記録の表が無い（x）" }, {})!, /全部の記録の表が無い（x）/, "表が無い時は推測で通さない");
});
t("欄を付ける: 付けた物は変わった印・同じなら変えない・当たらない時は元のまま（前の欄を消さない）", () => {
  const p0 = { id: "q1", conv, at: iso(T0), accept: ["x"] };
  const a = withStrategyFields(p0, idx);
  assert.equal(a.changed, true); for (const k of STRATEGY_FIELD_KEYS) assert.ok(k in a.p, k);
  const b = withStrategyFields(a.p, idx);
  assert.equal(b.changed, false); assert.equal(b.p, a.p);
  const old = { ...a.p, at: iso(T0 + 3 * H) };
  const c = withStrategyFields(old, idx);
  assert.equal(c.changed, false); assert.equal(c.p, old); assert.match(c.why!, /時刻の合う/);
  assert.equal(withStrategyFields(p0, null).changed, false);
});
t("葉ごとの数（⑥ 20問に足りない葉＝測れない）", () => {
  const ids = STRATEGY_LEAVES.slice(0, 2).map((l) => l.id);
  const f = (leaf: string | null) => ({ strategy: { leaf, id: null, mode: null, push: null, hole: null, turn: 1, dMin: 0, record: null } });
  const c = leafCoverageOf([...Array.from({ length: LEAF_MIN_PROBLEMS }, () => f(ids[0])), f(ids[1]), f(null), null], ids);
  assert.equal(c.byLeaf[ids[0]], LEAF_MIN_PROBLEMS); assert.equal(c.byLeaf[ids[1]], 1);
  assert.deepEqual(c.measurable, [ids[0]]); assert.deepEqual(c.short, [ids[1]]);
});
t("問題の中身の hash に入れない（取り置き brain-exam-baseline・書き手の札 exam-writer-labels・正解の hash SPEC_KEYS）", () => {
  const p = { id: "q9", type: "x", conv, at: iso(T0), accept: ["a"], builtAt: "2026-12-25T00:00:00Z", context: [{ s: "customer", t: "…" }] };
  const f = strategyFieldsOf(p, idx);
  assert.ok(!("why" in f));
  const withF = { ...p, ...f };
  assert.equal(baselineHash(withF), baselineHash(p));
  assert.equal(writerLabelHash(withF), writerLabelHash(p));
  for (const k of STRATEGY_FIELD_KEYS) assert.ok(!(SPEC_KEYS as readonly string[]).includes(k), `SPEC_KEYS に ${k} が無い`);
  for (const file of ["../brain-exam-baseline.ts", "../exam-writer-labels.ts"]) {
    const src = readFileSync(join(__dirname, file), "utf8");
    for (const k of STRATEGY_FIELD_KEYS) assert.ok(src.includes(`delete rest.${k};`), `${file} が ${k} を外す`);
  }
});
t("足す入口の作り: --add・--add-batch・realmiss-add-watch の3つで作戦の欄の門を通し、欄を付ける", () => {
  const add = readFileSync(join(__dirname, "..", "..", "brain-exam-add.ts"), "utf8");
  const watch = readFileSync(join(__dirname, "..", "..", "realmiss-add-watch.ts"), "utf8");
  assert.equal((add.match(/strategyGateRefusal\(/g) ?? []).length, 2, "brain-exam-add の --add と --add-batch");
  assert.equal((add.match(/withStrategyFields\(/g) ?? []).length, 2);
  assert.ok(/strategyGateRefusal\(it\.spec as never, strategyLoaded\)/.test(watch) && /withStrategyFields\(it\.spec/.test(watch), "realmiss-add-watch");
  // 決めの門の後（決めの欄が付いた問題に作戦の欄を足す）
  assert.ok(add.indexOf("strategyGateRefusal(s, st)") > add.indexOf("const refusal = await decisionGateRefusal(sb, s);"));
  for (const k of STRATEGY_FIELD_KEYS) assert.ok(new RegExp(`\\b${k}\\?:`).test(add), `ExamSpec に ${k}`);
});
console.log(`exam-strategy-fields ok ${ok}`);
