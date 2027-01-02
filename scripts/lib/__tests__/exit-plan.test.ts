// 実行: npx tsx scripts/lib/__tests__/exit-plan.test.ts
// 2027-01-02 統括役（#2253・KB 180ef0ef・出口の鎖 c）: 作ったまま off の1本ごとに次の手が1つ・今夜試す物は外れに効く順・どの分かれ道にも行き先がある
import assert from "node:assert/strict";
import { EXIT_CODES, EXIT_JA, EXIT_LIMITS, EXIT_NEXT, exitAddArgv, exitPlanLine, exitProblemsOf, exitRowOf, exitScoreOf, planExit, type ExitHist, type ExitOne, type ExitProblem, type ExitSwitch } from "../exit-plan";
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
t("同じ印の仲間は1晩に1本（親が先）・効く見込みの順・4本に1本は歴史の無い物・マイナスは最後・枠まで", () => {
  const H = (b: number, w: number, k: number) => hist({ better: ["q101"], worse: [], touched: ["q101", "q104", "q105", "q107"], touchedN: k, betterN: b, worseN: w });
  const p = planExit([
    sw("BACKPLAN_CHILD", { mark: "bp", hist: H(20, 12, 76) }), sw("BACKPLAN", { mark: "bp", isParent: true, hist: H(20, 12, 76) }), sw("GOOD1", { mark: "g1", hist: H(12, 2, 48) }), sw("GOOD2", { mark: "g2", hist: H(8, 1, 44) }),
    sw("BAD", { mark: "b", hist: H(0, 4, 20) }), sw("FRESH1", { ledgerId: 9 }), sw("FRESH2", { ledgerId: 5 }), sw("LIVE", { tableStage: "all" }),
  ], PROBS, { ...O, slots: 6 });
  assert.equal(p.rows.find((r) => r.sw === "BACKPLAN_CHILD")!.code, "family"); assert.match(p.rows.find((r) => r.sw === "BACKPLAN_CHILD")!.why, /BACKPLAN を先に/);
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
console.log(`exit-plan: ${n}本 OK`);
