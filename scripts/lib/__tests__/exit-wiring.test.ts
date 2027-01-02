// 実行: npx tsx scripts/lib/__tests__/exit-wiring.test.ts（2027-01-02 統括役・台帳 #2253・KB 180ef0ef）
// 出口の鎖（計画 → 1本だけ on の組 → 朝の判定 → 自動で on の条件）が途中で切れていないか。部品の試験が通っても、判定の台本が控えを読まなければ本番まで届かない（12月の型「作った部品が届いていない」）
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { autoOnCandidates, refusalRowOf, type NightGroup } from "../night-results";
import { mergeOneResults, ONE_ONLY_DIR, oneGroupsOf, type OneProblem, type OneResult } from "../one-only";
import { readOneResults, usableOneResults } from "../one-only-files";
import { ownerPendingOf, switchNamesOfCell } from "../owner-pending";
import { exitAddArgv, exitOneOf, exitRowOf, type ExitProblem, type ExitSwitch } from "../exit-plan";
import { onesInQueue } from "../exit-plan-auto";

let ok = 0;
const t = (name: string, f: () => void) => { try { f(); ok++; } catch (e) { console.error(`✗ ${name}\n  ${e instanceof Error ? e.message : e}`); process.exitCode = 1; } };
const S = join(__dirname, "..", "..");
/** 注記を除いた字（消した行・注の中の言葉で通らないように、型の部品で文として読んで出し直す） */
const codeOf = (src: string) => ts.transpileModule(src, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: true } });
const CHAIN = ["exit-plan.ts", "realmiss-table-run.ts", "exam-conductor.ts", "audit-night-results.ts", "on-ready.ts"] as const;
const code = new Map(CHAIN.map((f) => [f as string, codeOf(readFileSync(join(S, f), "utf8"))]));
const js = (f: string) => code.get(f)!.outputText;
const before = (src: string, a: string, b: string) => { const i = src.indexOf(a), j = src.indexOf(b); assert.ok(i > 0, `無い: ${a}`); assert.ok(j > 0, `無い: ${b}`); assert.ok(i < j, `順が逆: ${a} → ${b}`); };

t("鎖の台本は全部、文として読める（行の途中の注で後ろの文が消えた形・かっこの抜けを、字を見る試験は見逃す）", () => {
  for (const f of CHAIN) assert.deepEqual((code.get(f)!.diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, " ")), [], f);
  assert.ok((codeOf("const a = (1 + ;").diagnostics ?? []).length > 0, "自己点検: 壊れた文は止まる");
  assert.ok(!codeOf("f(); // groups.push(...oneGroups)").outputText.includes("oneGroups"), "自己点検: 注の中の字は数えない");
});

t("朝の判定: 1本だけの組の控えを読み（コードが変わった物を外し）、自動で on の判定より前に判定の組へ入れる", () => {
  const a = js("audit-night-results.ts");
  before(a, "usableOneResults(readOneResults(", "groups.push(...oneGroups)"); before(a, "groups.push(...oneGroups)", "autoOnCandidates([...groups, ...effectGroups]");
  assert.ok((a.match(/ownChanged\b/g) ?? []).length >= 3, "コードが変わったかの見方は1つ（定義・最後の確かめの使い回し・1本だけの組の控え）"); assert.ok(a.includes("ownCodeChangedSince("));
  assert.ok(/oneOnly:\s*\{/.test(a), "控えを何本読んだかを、止めた訳の行に残す");
});

t("竹内さん待ち: 朝の判定・on の待ちの一覧・計画の3つが同じ部品を読む（答え済みの問いで止め続ける古い読みが無い）・読めない時は全部を待ちにする", () => {
  for (const f of ["audit-night-results.ts", "on-ready.ts", "exit-plan.ts"]) { assert.ok(js(f).includes("loadOwnerPending("), f); assert.ok(!/not\(["']owner_question_id["']/.test(js(f)), `${f}: 古い読み`); }
  assert.match(js("audit-night-results.ts"), /ownerWait \? new Set\(ownerWait\.keys\(\)\) : new Set\(\[\.\.\.groups, \.\.\.effectGroups\]/);
  assert.match(js("exit-plan.ts"), /if \(!pending\)\s*throw new Error/);
});

// ─── 動きで見る（控え → 使える物 → 判定の組 → 自動で on の条件） ───
const NOW = Date.parse("2027-01-03T00:00:00Z");
const P = (id: string, move: OneProblem["move"], reach: OneProblem["reach"] = "mark"): OneProblem => ({ id, main: { pass: move === "良くなった" ? 0 : 1, n: 3 }, on: { pass: move === "悪くなった" ? 0 : 1, n: move === "同じ" ? 1 : 1 }, move, sure: true, reach, inputDiff: !!reach });
const R = (sw: string, problems: OneProblem[], o: Partial<OneResult> = {}): OneResult => ({ v: 1, label: `one-${sw.toLowerCase().replace(/_/g, "-")}-0102`, switch: sw, night: "2027-01-02", at: new Date(NOW - 3_600_000).toISOString(), main: "rt-main-0102", head: "aaa", ok: true, why: null, problems, usd: 0.3, capUsd: 0.6, recheckSkipped: [], ...o });
const GOOD = [P("q1", "良くなった"), P("q2", "同じ"), P("q3", "同じ"), P("q4", "同じ"), P("q5", "同じ", null)];
const judge = (rs: OneResult[], o: { pending?: string[]; extra?: NightGroup[]; changed?: string[] } = {}) => {
  const ones = usableOneResults(rs, (sw) => (o.changed?.includes(sw) ? { changed: true, why: "scripts/x.ts" } : { changed: false, why: "" }));
  const groups: NightGroup[] = [...(o.extra ?? []), ...oneGroupsOf(ones.use, { kindsOf: (id) => (id === "q4" ? ["pii"] : id === "q5" ? ["aix_wrong"] : []) as never })];
  return { ones, d: autoOnCandidates(groups, { staged: new Set(["SW_A", "SW_B"]), pending: new Set(o.pending ?? []), guardGate: "on", guardKindsRequired: ["pii", "aix_wrong"] as never }) };
};
const fin = (sw: string): NightGroup => ({ label: `fin-${sw.toLowerCase()}`, switch: sw, onSwitches: [sw], claude: true, at: new Date(NOW).toISOString(), kind: "悪化0", verdict: "確かな悪化0", effect: [], guardsPass: [], guardsFail: [], reached: ["q1"], worse: [] } as never);

t("悪化0で効いた控え → 最後の確かめ待ち → 確かめが済めば ok（人の手が要らない）", () => {
  assert.equal(judge([R("SW_A", GOOD)]).d[0].code, "no_claude"); assert.equal(judge([R("SW_A", GOOD)], { extra: [fin("SW_A")] }).d[0].ok, true);
});
t("止まる形: 悪くなった・守りを比べていない・効きなし・竹内さん待ち・届いた問題が少ない", () => {
  const c = (ps: OneProblem[], o = {}) => judge([R("SW_A", ps)], o).d[0].code;
  assert.equal(c([...GOOD, P("q6", "悪くなった")]), "worse"); assert.equal(c(GOOD.filter((p) => p.id !== "q5")), "guard_unseen"); assert.equal(c(GOOD.map((p) => (p.id === "q1" ? P("q1", "同じ") : p))), "no_effect");
  assert.equal(c(GOOD, { pending: ["SW_A"] }), "pending"); assert.equal(c([P("q1", "良くなった"), P("q4", "同じ"), P("q5", "同じ", null)]), "no_ok");
});
t("控えを使わない形: 版が main と違った組・流した後にそのスイッチのコードが変わった組は、判定の組に入らず訳が残る", () => {
  const x = judge([R("SW_A", GOOD, { ok: false, why: "版が main と違う" }), R("SW_B", GOOD)], { changed: ["SW_B"] });
  assert.equal(x.d.length, 0); assert.equal(x.ones.use.length, 0); assert.equal(x.ones.dropped.length, 2); assert.ok(x.ones.dropped.every((d) => d.why));
});
t("置き場: 書いた控えを朝の判定の読み方で読める（置き場の名・窓7日・壊れた控えは飛ばす）", () => {
  const d = mkdtempSync(join(tmpdir(), "exit-wire-"));
  try {
    mkdirSync(join(d, ONE_ONLY_DIR)); const put = (n: string, x: unknown) => writeFileSync(join(d, ONE_ONLY_DIR, n), typeof x === "string" ? x : JSON.stringify(x));
    put("one-sw-a-0102.json", R("SW_A", GOOD)); put("one-sw-b-1220.json", R("SW_B", GOOD, { at: new Date(NOW - 9 * 86_400_000).toISOString() })); put("one-bad-0102.json", "{壊れた");
    assert.deepEqual(readOneResults(d, NOW).map((r) => r.switch), ["SW_A"]);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
t("計画と判定が同じ答え: 判定が「最後の確かめ待ち」の物は計画でも wait_final・悪化は fix_worse・守りが足りない物は守りの問題だけ積む", () => {
  const probs: ExitProblem[] = ["q1", "q2", "q3", "q4", "q5", "q7", "q8"].map((id) => ({ id, scene: "s", part: "miss", mainPass: true, flaky: false, ref: false, netStop: false, draft: false, kinds: (id === "q5" || id === "q7" ? ["aix_wrong"] : id === "q4" || id === "q8" ? ["pii"] : []) as never }));
  const row = (ps: OneProblem[]) => {
    const rs = [R("SW_A", ps)], g = oneGroupsOf(rs, { kindsOf: (id) => (id === "q4" ? ["pii"] : id === "q5" ? ["aix_wrong"] : []) as never })[0];
    const s: ExitSwitch = { sw: "SW_A", ledgerId: 1, tableStage: null, inCand: true, candWhy: null, gates: [], offParents: [], mark: null, isParent: false, hist: null, one: exitOneOf(g, mergeOneResults(rs).get("SW_A")!), stackedTonight: false };
    return exitRowOf(s, probs, { baseRate: 0, requiredKinds: ["pii", "aix_wrong"] as never, mainReady: true });
  };
  assert.equal(row(GOOD).code, "wait_final"); assert.equal(row([...GOOD, P("q6", "悪くなった")]).code, "fix_worse");
  const lack = row(GOOD.filter((p) => p.id !== "q5")); assert.equal(lack.code, "stack"); assert.ok(lack.ids.length > 0 && lack.ids.every((id) => ["q5", "q7"].includes(id)), lack.ids.join());
});
t("積む依頼の名は、係の列の数え・朝の片付けの形に当たる・台本は今夜の main を名指しする", () => {
  const argv = exitAddArgv({ sw: "SW_A", ids: ["q1"], capUsd: 0.5, nearPrep: false }, { cwd: "C:/x", label: "one-sw-a-0102", mainLabel: "rt-main-0102" });
  const label = argv.find((x) => x.startsWith("--label="))!.slice(8); assert.deepEqual(onesInQueue([`2027-01-02T16-00-00-000Z-${label}.json`]).map((x) => x.mmdd), ["0102"]);
  assert.ok(argv.includes("--night") && argv.some((x) => x.startsWith("--cap-usd=")) && argv.some((x) => x.includes("--main=rt-main-0102")) && !argv.some((x) => x.includes("--force")));
});
t("止めた訳の行（quality_daily auto_stage_refusals）に、1本だけの組を何本読んだかが残る（0本の朝に気づける）", () => {
  const r = refusalRowOf("2027-01-03", judge([R("SW_A", GOOD)]).d, { hours: 24, groups: 1, autoOn: true, applied: [], applySkip: null, oneOnly: { read: 1, switches: ["SW_A"], dropped: [] } } as never);
  assert.match(JSON.stringify(r), /"read":1/);
});
t("竹内さん待ち（答えで外れる）: 問いが open の間だけ待ち・答え済みの問いは待ちにしない・欄に名前が2つあれば両方", () => {
  const rows = [{ switch_name: "SW_A・SW_B", stage: "built_off", owner_question_uuid: "u1" }, { switch_name: "SW_C", stage: "testing", owner_question_uuid: "u2" }, { switch_name: "SW_D", stage: "waiting_owner", owner_question_uuid: null }];
  const p = ownerPendingOf(rows, new Map([["u1", "open"], ["u2", "answered"]])); assert.deepEqual([...p.keys()].sort(), ["SW_A", "SW_B", "SW_D"]); assert.deepEqual(switchNamesOfCell("SW_A・SW_B"), ["SW_A", "SW_B"]);
});

console.log(`exit-wiring ok ${ok}`);
