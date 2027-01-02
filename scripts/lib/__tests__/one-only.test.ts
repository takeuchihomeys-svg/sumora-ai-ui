// 実行: npx tsx scripts/lib/__tests__/one-only.test.ts
// 2027-01-02 統括役（#2253・KB 180ef0ef・出口の鎖 b）: 1本だけ on の組の読み方（今夜の main の答えを off の側に・届いた問題・確かめ直しの過半数・段上げの組）
import assert from "node:assert/strict";
import { halfPathOf, groupEnv, pickHalf } from "../realmiss-candidates";
import { sameVersionPartners, decidePairPin } from "../exam-worktree-sync";
import { mergeOneResults, oneGroupsOf, oneLabelOf, oneLineOf, oneProblemsOf, oneTallyOf, ONE_MIN_REACHED, recheckIdsOf, type OneProblem, type OneResult } from "../one-only";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`  OK  ${name}`); };
const specs = new Map(["q1", "q2", "q3", "q4", "q5", "q6"].map((id) => [id, { id, accept: ["AIX:見積書送る"] }]));
const row = (id: string, rep: number, ok: boolean, marks: Record<string, number> = {}, extra: Record<string, unknown> = {}) =>
  ({ id, rep, brain: { reply_mode: "aix", recommended_aix: ok ? "見積書送る" : "物件ピックアップした", action: ok ? "見積書送る" : "物件ピックアップした", material_marks: marks }, ...extra }) as never;
const MARK = () => ({ marks: ["m_x"], metaKey: null }), NOMARK = () => ({ marks: [], metaKey: null });
const P = (id: string, move: OneProblem["move"], sure = true, reach: OneProblem["reach"] = "mark", on = move !== "悪くなった"): OneProblem =>
  ({ id, main: { pass: move === "良くなった" ? 0 : move === "悪くなった" ? 1 : on ? 1 : 0, n: 1 }, on: { pass: on ? 1 : 0, n: 1 }, move, sure, reach, inputDiff: !!reach });
const R = (sw: string, at: string, problems: OneProblem[], o: Partial<OneResult> = {}): OneResult =>
  ({ v: 1, label: `one-${sw.toLowerCase()}-${at.slice(5, 10).replace("-", "")}`, switch: sw, night: at.slice(0, 10), at, main: "rt-main-0102", head: "h", ok: true, why: null, problems, usd: 0.3, capUsd: 0.6, recheckSkipped: [], ...o });

t("半分分けを1本まで深く降ろす道: どの名前でも on はその1本だけ・ほかは全部 =off・名簿に無ければ null・1本の名簿は空", () => {
  for (const len of [1, 2, 3, 7, 40, 41]) {
    const names = Array.from({ length: len }, (_, i) => `SW_${String((i * 37) % 101).padStart(3, "0")}`);
    for (const sw of names) {
      const p = halfPathOf(names, sw); assert.notEqual(p, null);
      const g = groupEnv({ group: "on", set: { on: names, keepOff: ["KEEP_OFF"] }, half: p || undefined });
      assert.deepEqual(g.on, [sw], `${len}本の ${sw}`);
      assert.deepEqual(pickHalf(names, p!).on, [sw]);
      assert.equal(Object.values(g.env).filter((v) => v === "on").length, 1);
      assert.equal(g.env.EXAM_STAGE_TABLE_DROP, groupEnv({ group: "main", set: { on: names, keepOff: ["KEEP_OFF"] } }).env.EXAM_STAGE_TABLE_DROP, "DROP は main の組と同じ");
    }
  }
  assert.equal(halfPathOf(["A", "B"], "C"), null);
  assert.equal(halfPathOf(["A"], "A"), "");
});
t("依頼の名: 同じ頭の長い名どうしが重ならない・rt- で始まらない（本物の外れの表の数えに混ざらない）", () => {
  const a = oneLabelOf("BRAIN_AIX_FOLLOWS_PROMISE_ONLY_ALPHA", "0102"), b = oneLabelOf("BRAIN_AIX_FOLLOWS_PROMISE_ONLY_BETA", "0102");
  assert.notEqual(a, b); assert.match(a, /^one-[a-z0-9-]+-0102$/); assert.ok(a.length <= 36, a);
  assert.equal(oneLabelOf("TIME_MAP_LINE", "0102"), "one-time-map-line-0102");
});
t("同じ版で流す相手: one-… は今夜の main の組・対の数えは今まで通り・相手が古い版なら固定しない", () => {
  assert.ok(sameVersionPartners("one-time-map-line-0102").includes("rt-main-0102"));
  assert.deepEqual(sameVersionPartners("rt-on-0102").sort(), ["rt-main-0102", "rt-off-0102"]);
  assert.deepEqual(sameVersionPartners("night-base-2027-01-02"), []);
  const now = Date.parse("2027-01-02T18:00:00Z"), at = "2027-01-02T15:00:00Z";
  assert.equal(decidePairPin({ partners: [{ label: "rt-main-0102", at, runHead: "h1" }], head: "h1", nowMs: now, enabled: true }).pin, true);
  assert.equal(decidePairPin({ partners: [{ label: "rt-main-0102", at, runHead: "h0" }], head: "h1", nowMs: now, enabled: true }).pin, false);
});
t("問題ごとの動き: 印が on の側にだけ立った問題＝届いた・両側に立つ問題は届きにしない（入力が違えば届き）・答えの無い問題は比べない", () => {
  const ps = oneProblemsOf({
    ids: ["q1", "q2", "q3", "q4", "q5"], sw: "X", specs, defOf: MARK,
    mainRows: [row("q1", 1, false), row("q2", 1, true), row("q3", 1, true, { m_x: 1 }), row("q4", 1, true), row("q5", 1, true, { m_x: 1 })],
    onRows: [row("q1", 1, true, { m_x: 2 }, { inputSame: false }), row("q2", 1, false, { m_x: 1 }, { inputSame: false }), row("q3", 1, true, { m_x: 1 }, { inputSame: true }), row("q5", 1, true, { m_x: 3 }, { inputSame: false })],
  });
  const by = new Map(ps.map((p) => [p.id, p]));
  assert.equal(by.get("q1")!.move, "良くなった"); assert.equal(by.get("q1")!.reach, "mark"); assert.equal(by.get("q1")!.sure, false, "1回ずつは確かめ直しの前");
  assert.equal(by.get("q2")!.move, "悪くなった"); assert.equal(by.get("q3")!.reach, null, "main でも立つ印で入力も同じ＝届いていない");
  assert.equal(by.get("q5")!.reach, "input"); assert.equal(by.get("q4")!.move, "比べられない"); assert.match(by.get("q4")!.why!, /答えが無い（on）/);
  assert.deepEqual(recheckIdsOf(ps), ["q2", "q1"], "悪くなった方を先に確かめる");
});
t("印の無いスイッチ: main と入力が違った問題＝届いた・入力が同じ問題は届いていない", () => {
  const ps = oneProblemsOf({ ids: ["q1", "q2"], sw: "X", specs, defOf: NOMARK, mainRows: [row("q1", 1, true), row("q2", 1, true)], onRows: [row("q1", 1, true, {}, { inputSame: false }), row("q2", 1, true, {}, { inputSame: true })] });
  assert.deepEqual(ps.map((p) => p.reach), ["input", null]);
});
t("確かめ直し: 3回の過半数で決める・揺れだった悪化は「同じ」に・main の揺れも「同じ」に・続けて悪ければ確かな悪化", () => {
  const ps = oneProblemsOf({
    ids: ["q1", "q2", "q3"], sw: "X", specs, defOf: MARK,
    mainRows: [row("q1", 1, true), row("q1", 2, true), row("q1", 3, true), row("q2", 1, true), row("q2", 2, false), row("q2", 3, false), row("q3", 1, true), row("q3", 2, true)],
    onRows: [row("q1", 1, false, { m_x: 1 }), row("q1", 2, true, { m_x: 1 }), row("q1", 3, true, { m_x: 1 }), row("q2", 1, false, { m_x: 1 }), row("q3", 1, false, { m_x: 1 }), row("q3", 2, false, { m_x: 1 })],
  });
  assert.deepEqual(ps.map((p) => [p.id, p.move, p.sure]), [["q1", "同じ", true], ["q2", "同じ", true], ["q3", "悪くなった", true]]);
});
t("材料の欠け: 入力が違った問題で片方だけ欠ければ比べない・入力が main と同じ問題は比べてよい", () => {
  const ps = oneProblemsOf({ ids: ["q1", "q2"], sw: "X", specs, defOf: MARK, mainRows: [row("q1", 1, true), row("q2", 1, true)], onRows: [row("q1", 1, false, { m_x: 1 }, { inputSame: false }), row("q2", 1, true, {}, { inputSame: true })], matMiss: { main: new Set(["q2"]), on: new Set(["q1"]) } });
  assert.equal(ps[0].move, "比べられない"); assert.equal(ps[1].move, "同じ");
});
t("段上げの組: 悪化0＝届いて比べた問題が線以上・確かな悪化があれば悪化・届かず・少ない（確かめ直せていない悪化が残る）", () => {
  const many = ["q1", "q2", "q3", "q4"].map((id) => P(id, "同じ")); assert.ok(many.length >= ONE_MIN_REACHED);
  const kind = (ps: OneProblem[]) => oneGroupsOf([R("X", "2027-01-02T18:00:00Z", ps)])[0].kind;
  assert.equal(kind([...many, P("q5", "良くなった")]), "悪化0");
  assert.equal(kind([...many, P("q5", "悪くなった")]), "悪化");
  assert.equal(kind([...many, P("q5", "悪くなった", false)]), "少ない", "確かめ直せていない悪化を悪化0にしない");
  assert.equal(kind(many.slice(0, 2)), "少ない");
  assert.equal(kind(many.map((p) => ({ ...p, reach: null }))), "届かず");
  const g = oneGroupsOf([R("X", "2027-01-02T18:00:00Z", [...many, P("q5", "良くなった"), P("q6", "良くなった", false)])])[0];
  assert.deepEqual(g.effect, ["q5"], "確かめ直していない良い動きは効いた数に入れない"); assert.deepEqual(g.onSwitches, ["X"]); assert.equal(g.claude, false);
  const noReach = oneGroupsOf([R("X", "2027-01-02T18:00:00Z", [...many, { ...P("q5", "良くなった"), reach: null }])])[0];
  assert.deepEqual(noReach.effect, [], "届いていない問題の良い動きは揺れ＝効いた数に入れない");
});
t("揺れる問題・参考の問題の悪化は止める側に数えず別の欄・守りの種類は前と今で比べた物だけ", () => {
  const many = ["q1", "q2", "q3", "q4"].map((id) => P(id, "同じ"));
  const g = oneGroupsOf([R("X", "2027-01-02T18:00:00Z", [...many, P("q5", "悪くなった"), P("q6", "悪くなった")])], { flaky: (id) => id === "q5", ownerOf: (id) => (id === "q6" ? "ref" : "owner"), kindsOf: (id) => (id === "q1" ? ["pii"] : id === "q5" ? ["promise_drop"] : []) })[0];
  assert.equal(g.kind, "悪化0"); assert.deepEqual(g.worseFlaky, ["q5"]); assert.deepEqual(g.worseRef, ["q6"]);
  assert.deepEqual(g.guardKindsSeen, ["pii", "promise_drop"]); assert.deepEqual(g.guardWorse, ["q5"], "種類の付いた守りは揺れる問題でも悪化に数える（今の決まり）");
});
t("晩をまたいで足し上げる: 同じ問題は新しい晩・比べられない回や確かめ直せていない回で前の確かな回を消さない・使えない控えは入れない", () => {
  const a = R("X", "2027-01-02T18:00:00Z", [P("q1", "同じ"), P("q2", "良くなった"), P("q3", "同じ")]);
  const b = R("X", "2027-01-03T18:00:00Z", [P("q2", "比べられない"), P("q3", "悪くなった", false), P("q4", "同じ"), P("q5", "同じ")]);
  const bad = R("X", "2027-01-04T18:00:00Z", [P("q1", "悪くなった")], { ok: false, why: "版が違う" });
  const m = mergeOneResults([b, bad, a]).get("X")!;
  assert.equal(m.results.length, 2); assert.equal(m.problems.find((p) => p.id === "q2")!.move, "良くなった"); assert.equal(m.problems.find((p) => p.id === "q3")!.move, "同じ");
  const g = oneGroupsOf([b, bad, a])[0]; assert.equal(g.kind, "悪化0"); assert.equal(g.reached.length, 5); assert.equal(g.at, b.at);
  const tl = oneTallyOf(m.problems); assert.equal(tl.reached, 5); assert.deepEqual(tl.better, ["q2"]);
  assert.match(oneLineOf(a), /確かな良 q2・確かな悪 0/); assert.match(oneLineOf(bad), /判定に使わない（版が違う）/);
});
console.log(`one-only: ${n}本 OK`);
