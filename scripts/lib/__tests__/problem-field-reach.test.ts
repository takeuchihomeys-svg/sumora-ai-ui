// 2026-12-26 作業員W2（台帳 #1887・柱1）: 問題集の欄の届き（scripts/lib/problem-field-reach.ts・毎晩の台本 scripts/exam-problem-fields.ts・作り直し・流れの点検 problem_fields_reach）の試験
// 実行: npx tsx scripts/lib/__tests__/problem-field-reach.test.ts（LLM も DB も使わない・ファイルは一時の置き場だけ）
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  ANSWER_KEYS, COUNT_FIELDS, FIELD_JA, MIRROR_FIELDS, PROBLEM_FIELDS_FILE, PROBLEM_FIELDS_STALE_H, STRATEGY_KEYS, THOUGHTS_FIELD,
  fieldCountsOf, gapOf, keepUnsafeAsIs, mirrorSafe, mirrorSpecFields, otherSpecFieldsOf, problemFieldsLine, problemFieldsOn, problemFieldsVerdict,
  type FieldCounts, type ProblemFieldsFact, type ProblemFieldsFile,
} from "../problem-field-reach";
import { STRATEGY_FIELD_KEYS } from "../exam-strategy-fields";
import { PROBLEM_THOUGHTS_FIELD } from "../exam-problem-thoughts";
import { problemHash as baselineHash } from "../brain-exam-baseline";
import { problemHash as w1Hash } from "../exam-writer-labels";
import { writerLabelHash as ownerStdHash } from "../exam-owner-standard";
import { SPEC_KEYS, specHashOf } from "../exam-problems-store";
import { nightZeroCostSteps } from "../exam-night-jobs";
import { IMPROVE_FLOW_BOTTLENECKS, judgeFlow } from "../improve-flow-bottlenecks";
import { problemFieldFacts } from "../../check-improve-flow";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) pass++; else { fail++; console.error(`✗ ${name}${detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
type Row = Record<string, unknown>;
const P = (id: string, extra: Row = {}): Row => ({ id, type: "守り", accept: ["返信"], context: [{ s: "customer", t: "はい", ago: 1 }], builtAt: "2026-12-26T00:00:00.000Z", staffDelayMin: 3, ...extra });
const DEC = [{ kb: "4d192a1b", move: "返信", polarity: "allow", quote: "試験の土台" }];
const STRAT: Row = { strategy: { goal: "内覧" }, station: "内覧の打診", aimStation: "申込", nextMoves: ["返信"], outcome: "won" };

console.log("写す欄と数える欄（名と、問題の中身の印 3つが全部外すか）");
t("作戦の欄の名は exam-strategy-fields.STRATEGY_FIELD_KEYS と同じ（写した名がずれたら止まる）", JSON.stringify(STRATEGY_KEYS) === JSON.stringify(STRATEGY_FIELD_KEYS));
t("写す欄＝試す決め＋作戦の欄 5つ・数える欄＝写す欄＋考え", JSON.stringify(MIRROR_FIELDS) === JSON.stringify(["decisions", ...STRATEGY_FIELD_KEYS]) && JSON.stringify(COUNT_FIELDS) === JSON.stringify([...MIRROR_FIELDS, "thoughts"]));
t("考えの欄の名は exam-problem-thoughts と同じ（W1 の採点が読む名）", THOUGHTS_FIELD === PROBLEM_THOUGHTS_FIELD);
t("写す欄・考えの欄は正解の欄（SPEC_KEYS）に無い（写しても正解の hash と共有の置き場の選びは変わらない）", COUNT_FIELDS.every((f) => !(SPEC_KEYS as readonly string[]).includes(f)));
t("どの欄にも日本語の名がある", COUNT_FIELDS.every((f) => !!FIELD_JA[f]));
t("正解の欄の名は exam-problems-store.SPEC_KEYS と同じ（写した名がずれたら止まる）", JSON.stringify(ANSWER_KEYS) === JSON.stringify(SPEC_KEYS));
{
  const hashes: Array<[string, (p: unknown) => string]> = [["前の取り置き（brain-exam-baseline）", baselineHash], ["W1 の書き手の札（exam-writer-labels）", w1Hash], ["夜の判定の数え（exam-owner-standard）", ownerStdHash]];
  const ignores = (h: (p: unknown) => string, f: string) => { const a = P("q1"), b = P("q1", { [f]: f === "thoughts" ? ["pr:aa"] : f === "decisions" ? DEC : STRAT[f] }); return h(a) === h(b); };
  for (const [name, h] of hashes) for (const f of COUNT_FIELDS) t(`${name} の印は ${f} を足しても同じ`, ignores(h, f));
  const samples: Row[] = [P("q1"), P("q2", { decisions: DEC }), P("q3", { ...STRAT, thoughts: ["pr:aa"] }), { id: "q4", accept: ["返信"] }, P("q5", { staffText: "確認いたします" })];
  t("3つの式は同じ値（欄のある問題・無い問題・builtAt の無い問題）", samples.every((s) => baselineHash(s) === w1Hash(s) && w1Hash(s) === ownerStdHash(s)), samples.map((s) => [baselineHash(s), w1Hash(s), ownerStdHash(s)]));
  t("中身（会話）を変えれば印は変わる（外しすぎない）", hashes.every(([, h]) => h(P("q5")) !== h(P("q5", { context: [{ s: "customer", t: "いいえ", ago: 1 }] }))));
  const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);
  t("自己点検: 欄込みの式（旧の owner-standard の形）は「足しても同じ」に落ちる", !ignores((p) => sha(JSON.stringify(p)), "strategy") && !ignores((p) => sha(JSON.stringify(p)), "decisions"));
  t("写しても正解の hash（specHashOf）は同じ", specHashOf(P("q1")) === specHashOf(P("q1", { decisions: DEC, ...STRAT, thoughts: ["pr:aa"] })));
}
t("止める env は off だけ（大文字・空白でも）", problemFieldsOn({}) && problemFieldsOn({ EXAM_PROBLEM_FIELDS: "on" }) && !problemFieldsOn({ EXAM_PROBLEM_FIELDS: " OFF " }));

console.log("spec の欄を写す（足りない欄を入れる・同じ物は触らない・外した欄は消す・builtAt の無い問題と spec に無い問題は触らない）");
{
  const spec: Row[] = [{ id: "q1", decisions: DEC, ...STRAT }, { id: "q2", decisions: DEC }, { id: "q3" }, { id: "q4", decisions: DEC }, { id: "q6", ...STRAT }];
  const q2 = P("q2", { decisions: DEC });
  const problems: Row[] = [P("q1"), q2, P("q3", { decisions: DEC, strategy: { goal: "古い" } }), { id: "q4", accept: ["返信"] }, P("q5", { decisions: DEC }), P("q6", { ...STRAT, outcome: "lost" })];
  const before = JSON.stringify(problems);
  const m = mirrorSpecFields(problems, spec);
  t("入れた物は書き換えない（元の配列はそのまま）", JSON.stringify(problems) === before);
  t("並びと数は変えない", m.problems.length === problems.length && m.problems.every((p, i) => (p as Row).id === problems[i].id));
  t("足りない欄を入れる（q1 に決めと作戦の欄 5つ）", JSON.stringify((m.problems[0] as Row).decisions) === JSON.stringify(DEC) && STRATEGY_KEYS.every((k) => JSON.stringify((m.problems[0] as Row)[k]) === JSON.stringify(STRAT[k])));
  t("同じ値の問題は同じ物（q2 は触らない）", m.problems[1] === q2);
  t("spec から外した欄は消す（q3 の決め・作戦）", !("decisions" in (m.problems[2] as Row)) && !("strategy" in (m.problems[2] as Row)));
  t("builtAt の無い問題は写さない（q4）", m.problems[3] === problems[3] && m.noBuiltAt === 1);
  t("spec に無い問題は触らない（q5）", m.problems[4] === problems[4] && m.noSpec === 1);
  t("値が違えば spec の値に（q6 の結果 lost → won）", (m.problems[5] as Row).outcome === "won");
  t("数: 変えた問題 3・入れた欄と消した欄", m.changed === 3 && m.set.decisions === 1 && m.set.strategy === 1 && m.set.outcome === 2 && m.cleared.decisions === 1 && m.cleared.strategy === 1, m);
  ((m.problems[0] as Row).decisions as Array<Row>)[0].kb = "xxxxxxxx";
  t("写した値は spec と別の物（後で書き換えても spec は変わらない）", (spec[0].decisions as Array<Row>)[0].kb === "4d192a1b");
  const again = mirrorSpecFields(mirrorSpecFields(problems, spec).problems, spec);
  t("2回目は変わらない（毎晩流しても書かない）", again.changed === 0);
  t("builtAt の有無が写す線", mirrorSafe(P("q1")) && !mirrorSafe({ id: "q1" }));
  const k = keepUnsafeAsIs([P("q1"), { id: "q4" }], [P("q1", { thoughts: ["pr:aa"] }), { id: "q4", thoughts: ["pr:aa"] }]);
  t("考えの写しも builtAt の無い問題は元のまま", k.kept === 1 && !("thoughts" in (k.problems[1] as Row)) && Array.isArray((k.problems[0] as Row).thoughts));
  let threw = false; try { keepUnsafeAsIs([P("q1")], []); } catch { threw = true; }
  t("前と後で数が違えば止める（並びが崩れた写しを書かない）", threw);
}

console.log("欄ごとの届き（want・has・same・足りない・違う・余る）");
{
  const spec: Row[] = [{ id: "q1", decisions: DEC, ...STRAT }, { id: "q2", decisions: DEC }, { id: "q3" }, { id: "q9", decisions: DEC }];
  const problems: Row[] = [P("q1", { decisions: DEC }), P("q2", { decisions: [{ ...DEC[0], move: "なし" }] }), P("q3", { strategy: { goal: "x" }, thoughts: ["pr:aa"] }), { id: "q4", decisions: DEC }];
  const links = new Map<string, string[]>([["q1", ["pr:aa", "st:bb"]], ["q3", ["pr:aa"]]]);
  const c = fieldCountsOf(problems, spec, { thoughts: links });
  const f = (n: string) => c.fields.find((x) => x.field === n)!;
  t("両方にある 3問（q4 は spec に無い・q9 は問題集に無い）", c.both === 3 && c.specOnlyIds === 1 && c.problems === 4 && c.spec === 4, c);
  t("試す決め: want 2・same 1・違う 1", f("decisions").want === 2 && f("decisions").same === 1 && f("decisions").differ === 1 && gapOf(f("decisions")) === 1, f("decisions"));
  t("作戦: want 1・足りない 1・余る 1（q3）", f("strategy").want === 1 && f("strategy").missing === 1 && f("strategy").extra === 1, f("strategy"));
  t("考え: 表の結び 2問・q1 は足りない・q3 は同じ", f("thoughts").want === 2 && f("thoughts").missing === 1 && f("thoughts").same === 1, f("thoughts"));
  t("考えの表が無い時は考えの欄を数えない", !fieldCountsOf(problems, spec, { thoughts: null }).fields.some((x) => x.field === "thoughts"));
  const o = otherSpecFieldsOf([P("q1", { watch: ["a"] }), P("q2", { writer: "employee" })], [{ id: "q1", watch: ["b"], kb: ["x"], accept: ["AIX:x"], decisions: DEC }, { id: "q2", watch: ["a"], writer: "employee" }]);
  t("写さない欄: 正解の欄・写す欄は数えない・spec にあって無い／違う物を多い順", JSON.stringify(o) === JSON.stringify([{ field: "watch", missing: 1, differ: 1 }, { field: "kb", missing: 1, differ: 0 }]), o);
}

console.log("流れの点検の判定（problem_fields_reach）");
const NOW = Date.parse("2026-12-27T00:00:00Z");
const counts = (gap = 0): FieldCounts => ({ problems: 623, spec: 669, both: 623, specOnlyIds: 46, noBuiltAt: 0, fields: [
  { field: "decisions", want: 118, has: 118 - gap, same: 118 - gap, missing: gap, differ: 0, extra: 0 },
  ...STRATEGY_KEYS.map((k) => ({ field: k, want: 420, has: 420, same: 420, missing: 0, differ: 0, extra: 0 })),
  { field: "thoughts", want: 68, has: 68, same: 68, missing: 0, differ: 0, extra: 0 },
] });
const file = (o: Partial<ProblemFieldsFile> = {}): ProblemFieldsFile => ({
  version: 1, builtAt: "2026-12-26T13:10:00.000Z", problemsFile: "x", mirrorOn: true, wrote: true, before: counts(111), after: counts(0),
  thoughts: { off: false, read: true, why: null, rows: 77, notInProblems: ["q591"] }, other: [{ field: "watch", missing: 87, differ: 0 }], ...o,
});
const fact = (o: Partial<ProblemFieldsFile> = {}, f: Partial<ProblemFieldsFact> = {}): ProblemFieldsFact => ({ dir: "d", file: file(o), error: null, problemsMtimeMs: Date.parse("2026-12-26T13:10:00.000Z"), ...f });
{
  const ok = problemFieldsVerdict(fact(), NOW);
  t("全部届いた＝緑・欄ごとの数・写さない欄は知らせるだけ", ok.state === "ok" && ok.why.includes("試す決め 118/118") && ok.why.includes("作戦 420/420") && ok.why.includes("考え 68/68") && ok.why.includes("watch 87"), ok);
  t("集めていない＝？", problemFieldsVerdict(undefined, NOW).state === "unknown");
  t("まだ数えていない（表が無い）＝？", problemFieldsVerdict(null, NOW).state === "unknown");
  t("読めない＝赤", problemFieldsVerdict({ dir: "d", file: null, error: "Unexpected token", problemsMtimeMs: null }, NOW).state === "bad");
  const old = problemFieldsVerdict(fact({ builtAt: new Date(NOW - (PROBLEM_FIELDS_STALE_H + 1) * 3_600_000).toISOString() }), NOW);
  t(`${PROBLEM_FIELDS_STALE_H}時間を過ぎた＝赤（夜の手が止まっている）`, old.state === "bad" && old.why.includes("時間を過ぎた"), old);
  t(`${PROBLEM_FIELDS_STALE_H}時間以内＝緑のまま`, problemFieldsVerdict(fact({ builtAt: new Date(NOW - (PROBLEM_FIELDS_STALE_H - 1) * 3_600_000).toISOString() }), NOW).state === "ok");
  const gap = problemFieldsVerdict(fact({ after: counts(111) }), NOW);
  t("写した後も足りない欄＝赤（欄の名と数）", gap.state === "bad" && gap.why.includes("写した後も届いていない欄: 試す決め 7/118"), gap);
  t("写していない（EXAM_PROBLEM_FIELDS=off）＝赤", problemFieldsVerdict(fact({ mirrorOn: false }), NOW).state === "bad");
  const th = problemFieldsVerdict(fact({ thoughts: { off: false, read: false, why: "表が無い", rows: null, notInProblems: [] } }), NOW);
  t("考えの表が読めない晩＝赤", th.state === "bad" && th.why.includes("考えの表が読めない（表が無い）"), th);
  const off = problemFieldsVerdict(fact({ thoughts: { off: true, read: false, why: "EXAM_PROBLEM_THOUGHTS=off", rows: null, notInProblems: [] } }), NOW);
  t("考えの欄を止めた時は赤にしない（止めてあると出す）", off.state === "ok" && off.why.includes("考えの欄は止めてある"), off);
  const later = problemFieldsVerdict(fact({}, { problemsMtimeMs: Date.parse("2026-12-26T20:00:00Z") }), NOW);
  t("数えた後に問題集が書き直された＝知らせる（赤にしない）", later.state === "ok" && later.why.includes("数えた後に問題集が書き直された"), later);
  t("時刻が読めない＝赤", problemFieldsVerdict(fact({ builtAt: "x" }), NOW).state === "bad");
  const line = problemFieldsLine(file(), false);
  t("晩の記録の1行: 欄ごとの 前→後・書いた", line.startsWith("問題集の欄（#1887）: 両方にある 623問 試す決め 7→118/118・作戦 420→420/420") && line.endsWith("書いた"), line);
  t("下見・写していない・変わりなし", problemFieldsLine(file(), true).endsWith("書いていない（下見）") && problemFieldsLine(file({ mirrorOn: false }), false).endsWith("写していない（EXAM_PROBLEM_FIELDS=off）") && problemFieldsLine(file({ wrote: false }), false).endsWith("変わりなし"));
}

console.log("流れの点検の行・事実の読み・夜の手・作り直し・台本の形");
{
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "problem_fields_reach");
  t("行がある・窓の見込みの行の後・台帳 #1887・持ち主 W2", !!row && ids.indexOf("problem_fields_reach") === ids.indexOf("owner_window_ahead") + 1 && row.ledgerItem === 1887 && row.owner === "作業員W2", { i: ids.indexOf("problem_fields_reach"), j: ids.indexOf("owner_window_ahead") });
  const j = (pf: ProblemFieldsFact | null | undefined) => judgeFlow({ nowMs: NOW, problemFields: pf } as Parameters<typeof judgeFlow>[0], row ? [row] : []).find((r) => r.id === "problem_fields_reach") ?? { state: "missing" };
  t("判定は正本の関数そのまま（緑・赤・？）", j(fact()).state === "ok" && j(fact({ after: counts(3) })).state === "bad" && j(undefined).state === "unknown" && j(null).state === "unknown");
  const dir = mkdtempSync(join(tmpdir(), "pfr-"));
  try {
    t("事実の読み: 表が無い置き場＝null", problemFieldFacts([dir]) === null);
    writeFileSync(join(dir, "problems.json"), "[]");
    writeFileSync(join(dir, PROBLEM_FIELDS_FILE), JSON.stringify(file()));
    const got = problemFieldFacts([join(dir, "none"), dir]);
    t("事実の読み: 先に見つかった置き場の表と問題集の時刻（問題集は読まない）", !!got && got.file?.after.both === 623 && typeof got.problemsMtimeMs === "number" && got.error === null && got.dir === dir, got && { ...got, file: !!got.file });
    writeFileSync(join(dir, PROBLEM_FIELDS_FILE), "{");
    const bad = problemFieldFacts([dir]);
    t("事実の読み: 壊れた表＝error 付き（赤に回る）", !!bad && bad.file === null && !!bad.error && problemFieldsVerdict(bad, NOW).state === "bad");
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const cif = src("scripts/check-improve-flow.ts");
  t("流れの点検が集める（problemFields: problemFieldFacts()）", /\n\s+problemFields: problemFieldFacts\(\), \/\//.test(cif));
  const xs = nightZeroCostSteps("x.json", { env: {} });
  const i = xs.findIndex((s) => s.args[0] === "scripts/exam-problem-fields.ts"), w = xs.findIndex((s) => s.args[0] === "scripts/exam-writer-labels.ts");
  t("夜の手: 1本・旗なし・5分以下・書き手の札より前（札は写した後の問題集で付ける）", i >= 0 && xs.filter((s) => s.args[0] === "scripts/exam-problem-fields.ts").length === 1 && xs[i].args.length === 1 && xs[i].timeoutMin <= 5 && w > i, { i, w });
  const add = src("scripts/brain-exam-add.ts");
  const reb = add.slice(add.indexOf("async function rebuild("), add.indexOf("async function exactCustomerAt("));
  t("作り直し: spec の欄を写してから考えの欄・断り・書き込み", reb.indexOf("mirrorSpecFields(out, spec)") > 0 && reb.indexOf("mirrorSpecFields(out, spec)") < reb.indexOf("readThoughtLinks(sb)") && reb.indexOf("readThoughtLinks(sb)") < reb.indexOf("writeFileSync(PROBLEMS_FILE") && reb.includes("if (problemFieldsOn()) {"));
  const cli = src("scripts/exam-problem-fields.ts"), lib = src("scripts/lib/problem-field-reach.ts");
  t("DB に書かない（台本と部品に insert・upsert・update・delete・rpc が無い）", ![cli, lib].some((s) => /\.(insert|upsert|update|delete|rpc)\s*\(/.test(s)));
  t("部品は import なし（流れの点検が軽く読む）", !/^import /m.test(lib));
  t("台本: 写した時だけ問題集を書く・数の表は問題集の隣・下見は何も書かない", /const wrote = !dry && mirrorOn && changed;\n  if \(wrote\) atomicWriteJson\(problemsPath, final, true\);/.test(cli) && /if \(!dry\) try \{ atomicWriteJson\(join\(dirname\(problemsPath\), PROBLEM_FIELDS_FILE\), out, true\); \}/.test(cli));
  t("台本: spec.json が無い・配列でない時は触らずに 1", /if \(!existsSync\(specPath\)\) \{[^\n]*process\.exitCode = 1; return; \}/.test(cli) && /if \(!Array\.isArray\(rawSpec\) \|\| !Array\.isArray\(raw\)\) \{[^\n]*process\.exitCode = 1; return; \}/.test(cli));
  t("台本: 考えだけの古い台本は無い（1本にまとめた）", !existsSync(join(ROOT, "scripts/exam-problem-thoughts.ts")));
  t(".gitignore: 数の表は倉庫に入れない", /^scripts\/brain-exam\/problem-fields\.json$/m.test(src(".gitignore")));
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
