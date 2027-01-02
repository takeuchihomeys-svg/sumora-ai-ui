// 実行: npx tsx scripts/lib/__tests__/exit-plan.test.ts
// 2027-01-02 統括役（#2253・KB 180ef0ef・出口の鎖 c）: 作ったまま off の1本ごとに次の手が1つ・今夜試す物は外れに効く順・どの分かれ道にも行き先がある
import assert from "node:assert/strict";
import { EXIT_CODES, EXIT_JA, EXIT_LIMITS, EXIT_NEXT, EXIT_PRIORITY, exitAddArgv, exitCapUsdOf, exitBaseRateOf, exitGatesOf, exitHistOf, exitNeverFiredOf, exitOffParents, exitOneOf, exitPlanLine, exitProblemsOf, exitRowOf, exitScoreOf, exitStackedOf, planExit, type ExitHist, type ExitOne, type ExitProblem, type ExitSwitch } from "../exit-plan";
import { mergeOneResults, oneGroupsOf, type OneProblem, type OneResult } from "../one-only";
import { splitCmdArgs } from "../exam-plan";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`  OK  ${name}`); };
const prob = (id: string, o: Partial<ExitProblem> = {}): ExitProblem => ({ id, scene: "場面1", part: "miss", mainPass: false, flaky: false, ref: false, netStop: false, draft: false, kinds: [], ...o });
const hist = (o: Partial<ExitHist> = {}): ExitHist => ({ better: [], worse: [], touched: [], touchedN: 0, betterN: 0, worseN: 0, nights: 1, ...o });
const one = (o: Partial<ExitOne> = {}): ExitOne => ({ kind: "悪化0", effect: [], worse: [], compared: [], unsure: [], reached: 5, nights: 1, matMiss: 0, ...o });
const sw = (name: string, o: Partial<ExitSwitch> = {}): ExitSwitch => ({ sw: name, ledgerId: 1, tableStage: null, inCand: true, candWhy: null, gates: [], offParents: [], mark: null, isParent: false, hist: null, one: null, stackedTonight: false, ...o });
const PROBS: ExitProblem[] = [
  ...Array.from({ length: 30 }, (_, i) => prob(`q${100 + i}`, { scene: `場面${i % 6}`, mainPass: i % 3 === 0 })),
  prob("q900", { mainPass: true, kinds: ["pii", "promise_drop"], part: "added", scene: "守り" }), prob("q901", { mainPass: true, kinds: ["pii"], part: "added", scene: "守り" }), prob("q902", { mainPass: true, kinds: ["aix_wrong"], scene: "守り" }), prob("q903", { mainPass: true, kinds: ["aix_wrong"], scene: "守り" }),
  prob("q904", { mainPass: true, kinds: ["promise_drop"], scene: "守り" }), prob("q905", { mainPass: false, kinds: ["pii"], scene: "守り" }),
  prob("qF", { flaky: true }), prob("qR", { ref: true }), prob("qN", { netStop: true }), prob("qX", { mainPass: null }),
];
const O = { baseRate: 0.05, requiredKinds: ["aix_wrong", "pii", "promise_drop"] as const, mainReady: true };

t("どの分かれ道にも名と次の手がある（行き先の無い物を作らない）", () => { for (const c of EXIT_CODES) { assert.ok(EXIT_JA[c]); assert.ok(EXIT_NEXT[c].length > 4, c); } });
t("効く見込み: 触れた分だけ全体の動きを引く・歴史が無ければ 0・全部 on の中にいただけの物は 0 の近く", () => {
  assert.equal(exitScoreOf(hist({ touchedN: 41, betterN: 11, worseN: 5 }), 0.05), 3.95);
  assert.equal(exitScoreOf(hist({ touchedN: 100, betterN: 10, worseN: 5 }), 0.05), 0);
  assert.equal(exitScoreOf(null, 0.05), 0);
});
t("分かれ道: もう本番・後の関所・悪くなった・最後の確かめ待ち・やめる候補・届かない・候補に無い・親が先・今夜もう積んだ・main がまだ", () => {
  const code = (s: ExitSwitch, o = O) => exitRowOf(s, PROBS, o).code;
  assert.equal(code(sw("A", { tableStage: "pct:10" })), "live");
  assert.equal(code(sw("A", { gates: [{ code: "shadow_lost", why: "影で負け" }] })), "gate");
  assert.equal(code(sw("A", { one: one({ kind: "悪化", worse: ["q1"] }) })), "fix_worse");
  assert.equal(code(sw("A", { one: one({ effect: ["q1"] }) })), "wait_final");
  assert.equal(code(sw("A", { one: one({ nights: 2 }) })), "quit");
  assert.equal(code(sw("A", { one: one({ nights: 1 }) })), "stack", "1晩だけの差なしでやめる候補にしない（別の問題でもう一度）");
  assert.equal(code(sw("A", { one: one({ nights: 2, kind: "届かず" }) })), "reach_fix");
  assert.equal(code(sw("A", { inCand: false, candWhy: "竹内さん待ち" })), "not_cand");
  assert.equal(code(sw("A", { offParents: ["P"] })), "parent_first");
  assert.equal(code(sw("A", { stackedTonight: true })), "stacked");
  assert.equal(code(sw("A"), { ...O, mainReady: false }), "no_problem");
  const cd = exitRowOf(sw("A", { gates: [{ code: "code_default", why: "段が効かない" }] }), PROBS, O);
  assert.equal(cd.code, "stack"); assert.equal(cd.exit, "code_default", "段が効かない物も試す（通ったらコードの既定で on の一覧へ）");
});
t("問題の選び方: 動いた問題→触れた問題→守りの種類（今夜の main が合格の物）・揺れる／参考／網／答え無しは選ばない", () => {
  const s = sw("A", { hist: hist({ better: ["q101", "qF"], worse: ["q102", "qR"], touched: ["q101", "q102", "q104", "q105", "qN", "qX"], touchedN: 6, betterN: 2, worseN: 2 }) });
  const ids = exitProblemsOf(s, PROBS, O.requiredKinds);
  assert.deepEqual(ids.slice(0, 2), ["q102", "q101"], "悪くなった問題を先に確かめる");
  for (const id of ["q104", "q105"]) assert.ok(ids.includes(id));
  for (const id of ["qF", "qR", "qN", "qX"]) assert.ok(!ids.includes(id), `${id} を選んだ`);
  for (const k of O.requiredKinds) assert.ok(ids.some((id) => PROBS.find((p) => p.id === id)!.kinds.includes(k) && PROBS.find((p) => p.id === id)!.mainPass), `守りの種類 ${k} が無い＝段上げの関所 guard_unseen で止まる`);
  assert.equal(new Set(ids).size, ids.length); assert.ok(ids.length <= EXIT_LIMITS.noHistIds);
});
t("歴史の無い物は場面をばらす・前の晩に比べた問題は外して別の問題に・確かめ直せていない問題は先に", () => {
  const a = exitProblemsOf(sw("A"), PROBS, O.requiredKinds);
  assert.equal(a.length, EXIT_LIMITS.noHistIds); assert.ok(new Set(a.map((id) => PROBS.find((p) => p.id === id)!.scene)).size >= 6);
  const b = exitProblemsOf(sw("A", { one: one({ kind: "少ない", compared: a.slice(0, 10), unsure: [a[0]] }) }), PROBS, O.requiredKinds);
  assert.equal(b[0], a[0]); for (const id of a.slice(1, 10)) assert.ok(!b.includes(id), `${id} をもう一度選んだ`);
});
t("off でも立つ印の物は、今夜の main で印が立った問題（＝狙いの型の番）から選ぶ: 外れを先に・当たりも少し・守りの種類も入る・訳に出る・歴史の無い物の中で先に流す", () => {
  const fired = ["q100", "q101", "q102", "q103", "q104", "q105", "q107", "q108", "q109", "q110", "q111", "q113", "q114", "q116", "q117", "qF", "qX"], s = sw("A", { mainFired: fired });
  const ids = exitProblemsOf(s, PROBS, O.requiredKinds), pass = (id: string) => PROBS.find((p) => p.id === id)!.mainPass;
  assert.ok(ids.slice(0, EXIT_LIMITS.mainFired).every((id) => fired.includes(id)), ids.join()); assert.ok(ids.slice(0, EXIT_LIMITS.mainFail).every((id) => pass(id) === false)); assert.ok(ids.slice(EXIT_LIMITS.mainFail, EXIT_LIMITS.mainFired).some((id) => pass(id) === true), "当たりの問題が無い＝悪くなるのが見えない");
  assert.ok(!ids.includes("qF") && !ids.includes("qX")); for (const k of O.requiredKinds) assert.ok(ids.some((id) => PROBS.find((p) => p.id === id)!.kinds.includes(k)), k);
  const r = exitRowOf(s, PROBS, O); assert.equal(r.code, "stack"); assert.match(r.why, /この型の番 17問/); assert.ok(r.capUsd >= exitRowOf(sw("A"), PROBS, O).capUsd, "印の立つ問題は答え直すので重く見積もる");
  const plan = planExit([sw("OLD", { ledgerId: 9999 }), sw("AIM", { ledgerId: 5, mainFired: fired }), sw("FEW", { ledgerId: 10, mainFired: ["q100"] })], PROBS, { ...O, slots: 3 });
  assert.deepEqual(plan.stack.map((x) => x.sw), ["AIM", "OLD", "FEW"], "狙いの問題が4問以上分かっている物を先に・1問だけは今まで通り");
  assert.deepEqual(exitProblemsOf(sw("A", { mainFired: [] }), PROBS, O.requiredKinds), exitProblemsOf(sw("A"), PROBS, O.requiredKinds), "印の立った問題が無ければ今まで通り");
});
t("同じ印の仲間は1晩に1本（親が先）・効く見込みの順・4本に1本は歴史の無い物・マイナスは最後・枠まで", () => {
  const H = (b: number, w: number, k: number) => hist({ better: ["q101"], worse: [], touched: ["q101", "q104", "q105", "q107"], touchedN: k, betterN: b, worseN: w });
  const p = planExit([
    sw("BACKPLAN_CHILD", { mark: "bp", hist: H(20, 12, 76) }), sw("BACKPLAN", { mark: "bp", isParent: true, hist: H(20, 12, 76) }), sw("GOOD1", { mark: "g1", hist: H(12, 2, 48) }), sw("GOOD2", { mark: "g2", hist: H(8, 1, 44) }),
    sw("BAD", { mark: "b", hist: H(0, 4, 20) }), sw("FRESH1", { ledgerId: 9 }), sw("FRESH2", { ledgerId: 5 }), sw("LIVE", { tableStage: "all" }),
  ], PROBS, { ...O, slots: 6 });
  assert.equal(p.rows.find((r) => r.sw === "BACKPLAN_CHILD")!.code, "family"); assert.match(p.rows.find((r) => r.sw === "BACKPLAN_CHILD")!.why, /^BACKPLAN を先に（同じ印 bp/);
  assert.deepEqual(p.stack.map((r) => r.sw), ["GOOD1", "GOOD2", "BACKPLAN", "FRESH1", "FRESH2", "BAD"]);
  assert.equal(p.counts.live, 1); assert.equal(Object.values(p.counts).reduce((a, b) => a + b, 0), 8, "1本に次の手は1つ");
  assert.match(exitPlanLine(p), /8本 ＝ 今夜試す 6・もう本番の段にある 1・同じ印の仲間が先 1/);
  assert.equal(planExit([sw("A")], PROBS, { ...O, slots: 0 }).stack.length, 0);
});
t("係に渡す引数: 1本だけ on・main の組の名・問題・上限が流す台本にそのまま渡る・--force は付けない", () => {
  const p = planExit([sw("TIME_MAP_LINE")], PROBS, { ...O, slots: 1 }).stack[0];
  const argv = exitAddArgv(p, { cwd: "C:/x y/exam-night", label: "one-time-map-line-0102", mainLabel: "rt-main-0102" });
  assert.ok(argv.includes("--env=LLM_TEST_MODE=deepseek-all,TIME_MAP_LINE=on") && argv.includes("--night") && argv.includes("--runner=cmd"));
  assert.ok(!argv.some((a) => /--force/.test(a)));
  const cmd = splitCmdArgs(argv.find((a) => a.startsWith("--cmd="))!.slice(6));
  assert.equal(cmd[0], "scripts/realmiss-table-run.ts"); assert.ok(cmd.includes("--just=TIME_MAP_LINE") && cmd.includes("--main=rt-main-0102") && cmd.includes(`--only=${p.ids.join(",")}`));
  assert.ok(p.capUsd >= EXIT_LIMITS.minUsd && p.capUsd <= EXIT_LIMITS.maxUsd);
});
t("もう本番で on（表に行は無いが既定・本番の組）の物は試さない・表の off は本番の組より先に見る", () => {
  assert.equal(exitRowOf(sw("A", { prodOn: "コードの既定で on" }), PROBS, O).code, "live");
  assert.equal(exitRowOf(sw("A", { prodOn: "本番の組で on", tableStage: "off", gates: [{ code: "table_off", why: "段の表に off の行がある" }] }), PROBS, O).code, "gate");
});
t("毎晩の全部 on の組だけで効きありの物は最後の確かめへ（1本だけの組にお金を使わない）・1本だけの組の悪化はそれより強い", () => {
  assert.equal(exitRowOf(sw("A", { effectOk: "悪化0・良3" }), PROBS, O).code, "wait_final");
  assert.equal(exitRowOf(sw("A", { effectOk: "悪化0・良3", one: one({ kind: "悪化", worse: ["q1"] }) }), PROBS, O).code, "fix_worse");
});
t("効いたが守りの種類を前と今で比べていない物は、守りの問題だけもう1本（guard_unseen で止まり続けない）", () => {
  const r = exitRowOf(sw("A", { one: one({ effect: ["q101"], compared: ["q101"], guardSeen: ["aix_wrong"] }) }), PROBS, O);
  assert.equal(r.code, "stack"); assert.match(r.why, /pii,promise_drop/);
  for (const id of r.ids) assert.ok(PROBS.find((p) => p.id === id)!.kinds.some((k) => k === "pii" || k === "promise_drop"), `守りでない ${id}`);
  assert.equal(exitRowOf(sw("A", { one: one({ effect: ["q101"], guardSeen: ["aix_wrong", "pii", "promise_drop"] }) }), PROBS, O).code, "wait_final");
  assert.equal(exitRowOf(sw("A", { one: one({ effect: ["q101"], guardSeen: [] }) }), PROBS.map((p) => ({ ...p, kinds: [] })), O).code, "no_problem", "守りの問題が無い時は空の組を積まない");
});
t("少ないまま何晩も回り続けない（3晩で届かない側へ）", () => {
  assert.equal(exitRowOf(sw("A", { one: one({ kind: "少ない", nights: 2, reached: 2 }) }), PROBS, O).code, "stack");
  assert.equal(exitRowOf(sw("A", { one: one({ kind: "少ない", nights: 3, reached: 2 }) }), PROBS, O).code, "reach_fix");
});
t("晩の効きの行 → 歴史（@日付を外す・触れていない物は歴史なし）・全体の動きは使った晩の揺れない問題だけ", () => {
  const h = exitHistOf({ touched: 5, better: ["q1@12-30", "q1@12-31", "q2@12-31"], worse: ["q3@12-31"], ids: ["q1", "q2", "q3", "q4"], touchedNights: ["a", "b"] })!;
  assert.deepEqual([h.better, h.worse, h.touchedN, h.betterN, h.worseN, h.nights], [["q1", "q2"], ["q3"], 5, 3, 1, 2]);
  assert.equal(exitHistOf({ touched: 0, better: [], worse: [], ids: [], touchedNights: [] }), null); assert.equal(exitHistOf(undefined), null);
  const nights = [{ on: "n1", problems: [{ id: "a", move: "良くなった" }, { id: "b", move: "同じ" }, { id: "F", move: "悪くなった" }, { id: "c", move: "比べられない" }] }, { on: "古い", problems: [{ id: "a", move: "悪くなった" }] }];
  assert.equal(exitBaseRateOf(nights, new Set(["n1"]), (id) => id === "F"), 0.5); assert.equal(exitBaseRateOf([], new Set(), () => false), 0);
});
t("1本だけの組の控え → 朝の判定と同じ組から ExitOne（晩の数・材料の欠け・見た守りの種類）", () => {
  const p = (id: string, o: Partial<OneProblem> = {}): OneProblem => ({ id, main: { pass: 0, n: 1 }, on: { pass: 0, n: 1 }, move: "同じ", sure: true, reach: "mark", inputDiff: true, ...o });
  const r = (night: string, problems: OneProblem[]): OneResult => ({ v: 1, label: `one-a-${night}`, switch: "A", night, at: `2027-01-${night}T00:00:00Z`, main: "m", head: "abcdef123", ok: true, why: null, problems, usd: 0.1, capUsd: 0.5, recheckSkipped: [] });
  const rs = [r("02", [p("q1", { move: "良くなった", main: { pass: 0, n: 3 }, on: { pass: 3, n: 3 } }), p("q2"), p("q3")]), r("03", [p("q4"), p("q5", { move: "比べられない", reach: null, why: "材料が欠けた（on だけ）" })])];
  const g = oneGroupsOf(rs, { kindsOf: (id) => (id === "q2" ? ["pii"] : []) })[0], e = exitOneOf(g, mergeOneResults(rs).get("A")!);
  assert.equal(e.kind, "悪化0"); assert.deepEqual(e.effect, ["q1"]); assert.equal(e.nights, 2); assert.equal(e.matMiss, 1); assert.deepEqual(e.guardSeen, ["pii"]); assert.ok(!e.compared.includes("q5"));
});
t("後の関所: 止める物と、試してよい物（段が効かない＝コードの既定）を分ける", () => {
  const f = { staged: new Set(["A", "AIX_X"]), pending: new Map<string, string>(), tableStage: null, hold: null, shadow: null, duty: { ok: true, why: "" } };
  assert.deepEqual(exitGatesOf("A", f), []);
  assert.deepEqual(exitGatesOf("AIX_X", f).map((g) => g.code), ["aix_text"]);
  assert.deepEqual(exitGatesOf("B", { ...f, pending: new Map([["B", "問いに答え待ち"]]), tableStage: "off", shadow: "増0・減4", duty: { ok: false, why: "無い" } }).map((g) => g.code), ["owner_wait", "not_staged", "no_duty", "table_off", "shadow_lost"]);
  assert.deepEqual(exitGatesOf("A", { ...f, hold: "読み込み時の定数" }).map((g) => g.code), ["code_default"]);
  assert.deepEqual(exitGatesOf("A", { ...f, hold: "A は共有の時計 intakeDoneGet をブレインの前で呼ぶ" }).map((g) => g.code), ["stage_hold"], "呼ぶ所を直すまで試験に出さない");
});
t("親が本番で on でない子: main で =off に落とした親・on と分からない親は off とみる", () => {
  const pre = { CHILD: { needs: { P1: "on", P2: "on" } } };
  assert.deepEqual(exitOffParents("CHILD", pre, { mainOff: new Set(["P1"]), prodOn: () => true }), ["P1"]);
  assert.deepEqual(exitOffParents("CHILD", pre, { mainOff: new Set(), prodOn: (n) => n === "P1" }), ["P2"]);
  assert.deepEqual(exitOffParents("X", pre, { mainOff: new Set(), prodOn: () => false }), []);
});
t("今夜もう積んだ: 人の1本ずつの組は数える・全部 on の組と束の組は数えない", () => {
  const N = new Set(["A", "B", "C", "D", "E"]);
  const got = exitStackedOf([{ label: "w1-sitA-on", env: { A: "on", LLM_TEST_MODE: "deepseek-all" } }, { label: "rt-on-0102", env: { B: "on" } }, { label: "bundle", env: { B: "on", C: "on", D: "on", E: "on" } }, { label: "off", env: { C: "off" } }], N);
  assert.deepEqual([...got], ["A"]);
});
t("別の名の印でも、同じ問題で一緒に立つ物は1晩に1本・触れた問題が少ない物は仲間とみない", () => {
  const H = (k: number, ids = ["q101", "q104", "q105", "q107"]) => hist({ touched: ids, touchedN: k, betterN: 3, worseN: 0 });
  const p = planExit([sw("READ_FIRST", { mark: "a", hist: H(21) }), sw("READ_INTAKE", { mark: "b", hist: H(21) }), sw("OTHER", { mark: "c", hist: H(21, ["q101", "q104", "q105", "q108"]) }), sw("FEW1", { mark: "d", hist: H(3) }), sw("FEW2", { mark: "e", hist: H(3) })], PROBS, { ...O, slots: 9 });
  assert.deepEqual(p.stack.map((r) => r.sw).sort(), ["FEW1", "FEW2", "OTHER", "READ_FIRST"]); assert.match(p.rows.find((r) => r.sw === "READ_INTAKE")!.why, /READ_FIRST を先に（同じ問題で一緒に立つ/);
});
t("印が一度も立たない物は流さずに「届かない」へ・1晩だけ・印の無い物・1本だけの組で見た物は今まで通り", () => {
  const never = exitNeverFiredOf({ verdict: "届いていない", nights: ["a", "b"], seen: ["q1", "q2"] });
  assert.match(String(never), /2晩・2問/); assert.equal(exitNeverFiredOf({ verdict: "届いていない", nights: ["a"], seen: [] }), null); assert.equal(exitNeverFiredOf({ verdict: "印なし", nights: ["a", "b"], seen: [] }), null); assert.equal(exitNeverFiredOf(undefined), null);
  assert.equal(exitRowOf(sw("A", { neverFired: never }), PROBS, O).code, "reach_fix"); assert.equal(exitRowOf(sw("A", { neverFired: never, offParents: ["P"] }), PROBS, O).code, "parent_first");
  assert.equal(exitRowOf(sw("A", { neverFired: never, one: one({ effect: ["q101"] }) }), PROBS, O).code, "wait_final");
});
t("1組の上限の額: 触れた問題は1・触れない問題は0.6で見積もる・下と上の線の中（試験のブレインが問題を入れ替えた後も同じ数え方）", () => {
  const ids = Array.from({ length: 14 }, (_, i) => `q${i}`), all = new Set(ids);
  assert.ok(exitCapUsdOf(ids, all, () => true) > exitCapUsdOf(ids, new Set(), () => true)); assert.ok(exitCapUsdOf(ids, all, () => true) >= exitCapUsdOf(ids, all, () => false));
  assert.equal(exitCapUsdOf([], all, () => true), EXIT_LIMITS.minUsd); assert.equal(exitCapUsdOf(Array.from({ length: 90 }, (_, i) => `q${i}`), new Set(), () => true), EXIT_LIMITS.maxUsd);
});
t("優先は既定と同じ（夜の基準 8・9 より先）", () => { assert.ok(EXIT_PRIORITY < 8); assert.ok(exitAddArgv({ sw: "A", ids: ["q1"], capUsd: 0.5, nearPrep: false }, { cwd: "x", label: "l", mainLabel: "m" }).includes(`--priority=${EXIT_PRIORITY}`)); });
console.log(`exit-plan: ${n}本 OK`);
