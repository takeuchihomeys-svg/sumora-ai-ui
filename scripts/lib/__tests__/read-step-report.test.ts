// npx tsx scripts/lib/__tests__/read-step-report.test.ts
// 2026-12-29 作業員W1（台帳 #2064・統括役 12/29 17:56／18時台の頼み）: ② の形の3案を試験の答案で案ごとに数える表（scripts/lib/read-step-report.ts）。
//   構造を見る: rfs の読み（形が違う物は数えない）・案ごとの届く／使う／合流と訳・案1 の待った秒の中央と95%・上限で合流した数・
//   off との対（同じ問題・同じ回だけ・一手が動いた・合否）・表は数と駅の id だけ（本文を出さない）。答案は全部作り物
// 2026-12-29 作業員W1（統括役 12/29 20時台・--spec）: ② の読みの駅と決まりの駅を問題の駅（spec の station）と同じ番で比べる表（読みだけ当たり／決まりだけ当たり）・
//   spec は id と station の字だけ読む・組の番号（「0:」）を外して引く（外さないと 0 件＝自己点検）・台本は --spec の時だけ表を出す
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseRfs, problemIdOf, quantileOf, readStationLines, readStationReport, readStepLines, readStepOf, readStepReport, specStationMapOf } from "../read-step-report";
import { readFirstDigestOf, readFirstMsOf } from "../../../app/lib/brain-read-first";
import { READ_INTAKE_WAIT_MS } from "../../../app/lib/read-intake";
import type { ExamRow } from "../exam-part-reach";
import { PLAN_KEYS, planOf } from "../exam-plan-keys";

let n = 0;
const ok = (name: string, f: () => void) => { try { f(); n++; } catch (e) { console.error(`✗ ${name}`); throw e; } };

/** 作り物の答案（rfs・rft は brain-read-first の作り方で作る＝書く側と読む側の形が食い違えば止まる） */
const row = (id: string, o: { plan?: string; mark?: 1 | 2 | 3; why?: string | null; read?: string | null; rule?: string | null; ms?: number | null; aix?: string | null; pass?: boolean | null; rep?: number } = {}): ExamRow => ({
  id, rep: o.rep ?? 0,
  brain: {
    ...(o.plan ? { flow_marks: { rfs: readFirstDigestOf(o.plan, o.mark ?? 1, o.why ?? null, o.read ?? null, o.rule ?? "pickup"), ...(o.ms != null ? { rft: readFirstMsOf(o.ms) } : {}) } } : {}),
    ...(o.aix ? { reply_mode: "aix", action: o.aix } : { reply_mode: "reply" }),
  },
  score: { pass: o.pass ?? null },
});

ok("rfs の読み: 書く側（readFirstDigestOf）の全部の形を読む・形が違う物は null", () => {
  assert.deepEqual(parseRfs(readFirstDigestOf("p2", 1, null, "pickup", "pickup")), { plan: "p2", mark: 1, why: null, read: "pickup", rule: "pickup" });
  assert.deepEqual(parseRfs(readFirstDigestOf("p1", 3, null, "interested", "viewing_arrange")), { plan: "p1", mark: 3, why: null, read: "interested", rule: "viewing_arrange" });
  assert.deepEqual(parseRfs(readFirstDigestOf("p3", 2, "order_late", "pickup", null)), { plan: "p3", mark: 2, why: "order_late", read: "pickup", rule: null });
  assert.deepEqual(parseRfs(readFirstDigestOf("p1+p3", 2, "multi", null, "pickup")), { plan: "p1+p3", mark: 2, why: "multi", read: null, rule: "pickup" });
  assert.deepEqual(parseRfs(readFirstDigestOf("p2", 2, null, null, null)), { plan: "p2", mark: 2, why: null, read: null, rule: null });
  for (const bad of [undefined, null, 3, "", "1|pickup|pickup", "p2|4|a|b", "p2|x|a|b", "|1|a|b", "p2|1|a|b|c"]) assert.equal(parseRfs(bad), null, String(bad));
});

ok("答案の ② の記録: rfs が無い・形が違う番は null・rft は整数の字だけ ms", () => {
  assert.equal(readStepOf(row("q1")), null);
  assert.equal(readStepOf({ id: "q1", brain: { flow_marks: { rfs: "壊れ" } } }), null);
  assert.equal(readStepOf({ id: "q1", brain: { flow_marks: "壊れ" } }), null);
  assert.equal(readStepOf({ id: "q1", brain: null }), null);
  assert.equal(readStepOf(row("q1", { plan: "p1", ms: 4210.4 }))!.ms, 4210);
  assert.equal(readStepOf(row("q1", { plan: "p3" }))!.ms, null);
  assert.equal(readStepOf({ id: "q1", brain: { flow_marks: { rfs: "p1|1|-|-", rft: "4.2" } } })!.ms, null, "整数の字でない rft は数えない");
});

ok("答案に流れの印が載る（PLAN_KEYS に flow_marks・planOf が写す＝この表が答案から読める）・入口の読みの1行は答案に写さない", () => {
  assert.ok((PLAN_KEYS as readonly string[]).includes("flow_marks"));
  const fm = { rfs: readFirstDigestOf("p1", 1, null, "pickup", "pickup"), rft: readFirstMsOf(4210) };
  const brain = planOf({ flow_marks: fm, conductor_intake: { answer: { scene: "question", read: { station: "pickup", why: "訳（作り文）", note: "読みの1行（作り文）" } }, ms: 3000 } });
  assert.deepEqual(brain.flow_marks, fm);
  assert.deepEqual(readStepOf({ id: "q", brain }), { plan: "p1", mark: 1, why: null, read: "pickup", rule: "pickup", ms: 4210 });
  assert.ok(!JSON.stringify(brain).includes("読みの1行"), "入口の read.note は答案（試験のファイル）に入れない");
  assert.equal("flow_marks" in planOf({}), false, "無い番は欄なし＝答案は今と同じ");
});

ok("分位: 近い順位（並べ替えてから・空は null・端は最小と最大）", () => {
  assert.equal(quantileOf([], 0.5), null);
  assert.equal(quantileOf([5], 0.95), 5);
  const xs = [9, 1, 8, 2, 7, 3, 6, 4, 5, 10];
  assert.equal(quantileOf(xs, 0.5), 5);
  assert.equal(quantileOf(xs, 0.95), 10);
  assert.equal(quantileOf(xs, 0), 1);
  assert.equal(quantileOf(xs, 1), 10);
  assert.deepEqual(xs, [9, 1, 8, 2, 7, 3, 6, 4, 5, 10], "元の並びを変えない");
});

ok("案ごとの数: 届く（1・3）・使う（3）・合流（2）と訳・読みの駅（届いた番の上位3）・案1 の待った秒と上限で合流した数", () => {
  const on: ExamRow[] = [
    row("a", { plan: "p1", mark: 1, read: "pickup", ms: 1000 }),
    row("b", { plan: "p1", mark: 3, read: "interested", ms: 3000 }),
    row("c", { plan: "p1", mark: 2, why: "intake_timeout", ms: READ_INTAKE_WAIT_MS + 5 }),
    row("d", { plan: "p1", mark: 2, why: "intake_timeout", ms: READ_INTAKE_WAIT_MS + 9 }),
    row("e", { plan: "p1", mark: 2, why: "intake_read", ms: 2000 }),
    row("f", { plan: "p1", mark: 2, why: "no_intake" }),
    row("g", { plan: "p3", mark: 1, read: "pickup" }),
    row("h", { plan: "p3", mark: 2, why: "order_late", read: "pickup" }),
    row("i", { plan: "p1+p3", mark: 2, why: "multi" }),
    row("j"),
  ];
  const rep = readStepReport(on);
  assert.equal(rep.onRows, 10); assert.equal(rep.offRows, 0); assert.equal(rep.noMark, 1);
  assert.deepEqual(rep.rows.map((r) => r.plan), ["p1", "p3", "p1+p3"], "表の順（案の表の順・ほかは後ろ）");
  const p1 = rep.rows[0];
  assert.deepEqual({ rows: p1.rows, reached: p1.reached, diff: p1.diff, merged: p1.merged, capMerged: p1.capMerged }, { rows: 6, reached: 2, diff: 1, merged: 4, capMerged: 2 });
  assert.deepEqual(p1.why, [["intake_timeout", 2], ["intake_read", 1], ["no_intake", 1]]);
  assert.deepEqual(p1.stations, [["interested", 1], ["pickup", 1]], "読みの駅は届いた番だけ（合流の番は数えない）");
  assert.deepEqual(p1.ms, { n: 5, p50: 3000, p95: READ_INTAKE_WAIT_MS + 9, max: READ_INTAKE_WAIT_MS + 9 }, "待った ms は rft のある番だけ（no_intake は待っていない）");
  const p3 = rep.rows[1];
  assert.deepEqual({ rows: p3.rows, reached: p3.reached, merged: p3.merged, capMerged: p3.capMerged, msN: p3.ms.n }, { rows: 2, reached: 1, merged: 1, capMerged: 0, msN: 0 });
  assert.equal(rep.rows[2].ja, "2つ以上 on（今の1回）");
});

ok("off との対: 同じ問題・同じ回だけ対にする・一手（AIX の名・返信は空）が動いた／その内の使う（3）・合否が良くなった／悪くなった", () => {
  const on: ExamRow[] = [
    row("q1", { plan: "p2", mark: 3, read: "interested", aix: "viewing_invite", pass: true }),
    row("q2", { plan: "p2", mark: 1, read: "pickup", pass: false }),
    row("q3", { plan: "p2", mark: 2, why: "read_timeout", pass: true }),
    row("q3", { plan: "p2", mark: 1, read: "pickup", pass: true, rep: 1 }),
    row("q4", { plan: "p2", mark: 1, read: "pickup", aix: "pickup_sent", pass: true }),
  ];
  const off: ExamRow[] = [
    row("q1", { pass: false }),
    row("q2", { pass: true }),
    row("q3", { pass: true }),
    row("q9", { pass: false }),
    row("q4", { aix: "pickup_sent", pass: true }),
  ];
  const r = readStepReport(on, off).rows[0];
  assert.equal(r.pairs, 4, "q3 の2回目（rep 1）は off に無い＝対にしない・q9 は on に無い");
  assert.equal(r.moved, 1, "q1 だけ一手が動いた（返信→AIX）・q4 は同じ AIX");
  assert.equal(r.movedDiff, 1);
  assert.equal(r.better, 1, "q1 は外れ→当たり");
  assert.equal(r.worse, 1, "q2 は当たり→外れ");
  // 自己点検（悪い入力）: 対の鍵が id だけなら q3 の2回目も対になる＝数が変わる（回の番号で分けていることを止める）
  const noRep = readStepReport(on.map((x) => ({ ...x, rep: 0 })), off).rows[0];
  assert.equal(noRep.pairs, 5);
});

ok("表は数と駅の id だけ（本文の欄を読まない）・案1 の行だけ上限で合流の秒・答案が無い時も表の形", () => {
  const secret = "お客様の本文（作り文・出してはいけない）";
  const on: ExamRow[] = [{ ...row("a", { plan: "p1", mark: 2, why: "intake_timeout", ms: READ_INTAKE_WAIT_MS }), raw: { reason: secret, reply_text: secret } }, row("b", { plan: "p2", mark: 1, read: "pickup", ms: 6000 })];
  const lines = readStepLines(readStepReport(on), "作り物").join("\n");
  assert.ok(!lines.includes(secret));
  const head = lines.split("\n").find((l) => l.startsWith("| 案 |"))!;
  const cols = head.split("|").length;
  for (const l of lines.split("\n").filter((x) => x.startsWith("| p"))) assert.equal(l.split("|").length, cols, "行の欄の数は見出しと同じ");
  const p1 = lines.split("\n").find((l) => l.startsWith("| p1 "))!;
  assert.ok(p1.includes(`1（上限 ${(READ_INTAKE_WAIT_MS / 1000).toFixed(1)}秒）`));
  assert.ok(p1.includes("8.0／8.0／8.0（1）"), "待った秒 中央／95%／最大（件）");
  const p2 = lines.split("\n").find((l) => l.startsWith("| p2 "))!;
  assert.ok(p2.includes("6.0／6.0／6.0（1）") && p2.includes("pickup 1"));
  const empty = readStepLines(readStepReport([]), "空").join("\n");
  assert.ok(empty.includes("（② の印のある答案が無い）"));
});

ok("問題の駅（spec）: 配列の id と station の字だけ読む・字でない駅・空・id の無い物は入れない・配列でなければ空", () => {
  const spec: unknown[] = [
    { id: "q1", station: "pickup", conv: "会話の id（作り物）", why: "本文（作り文）" },
    { id: "q2", station: " interested " },
    { id: "q3", station: null },
    { id: "q4", station: { node: "pickup" } },
    { id: "q5", station: "  " },
    { id: "", station: "pickup" },
    { station: "pickup" },
    null, 3, "q6",
  ];
  const m = specStationMapOf(spec);
  assert.deepEqual([...m.entries()], [["q1", "pickup"], ["q2", "interested"]]);
  assert.ok(![...m.values()].some((v) => v.includes("作り")), "会話の id・本文の欄は読まない");
  for (const bad of [null, undefined, {}, { problems: spec }, "spec"]) assert.equal(specStationMapOf(bad).size, 0, String(bad));
});

ok("組の番号を外す: 「0:q1」「12:q9」→ 問題の id・番号の無い id はそのまま", () => {
  assert.equal(problemIdOf("0:q1"), "q1");
  assert.equal(problemIdOf("12:q9"), "q9");
  assert.equal(problemIdOf("q7"), "q7");
  assert.equal(problemIdOf("a:q7"), "a:q7", "数字でない頭は外さない");
  assert.equal(problemIdOf(undefined), "");
});

/** rfs を形のまま作る（row() は決まりの駅が null の番を作れない＝?? で既定の駅になる） */
const rowRfs = (id: string, plan: string, mark: 1 | 2 | 3, why: string | null, read: string | null, rule: string | null, extra: Partial<ExamRow> = {}): ExamRow =>
  ({ id, rep: 0, brain: { flow_marks: { rfs: readFirstDigestOf(plan, mark, why, read, rule) }, reply_mode: "reply" }, score: { pass: null }, ...extra });
const stOn: ExamRow[] = [
  rowRfs("a", "p1", 1, null, "pickup", "pickup"), // 両方当たり
  rowRfs("b", "p1", 3, null, "interested", "pickup"), // 読みだけ当たり
  rowRfs("c", "p1", 3, null, "proposing", "pickup"), // 決まりだけ当たり（読みの外れ pickup→proposing）
  rowRfs("d", "p1", 2, "intake_timeout", null, "pickup"), // 読みが無い（決まりだけ数える・外れ）
  rowRfs("e", "p1", 3, null, "proposing", "hearing"), // 両方外れ（estimate→proposing）
  rowRfs("f", "p1", 1, null, "pickup", "pickup"), // 問題の駅が無い＝数えない
  row("g"), // ② の印が無い（off の答案の形）＝数えない
  rowRfs("h", "p3", 2, "order_late", "pickup", null), // 合流でも読みの駅があれば数える・決まりが無い
  rowRfs("i", "p1", 3, null, "proposing", "pickup"), // 決まりだけ当たり（2本目）
];
const stSpec = new Map<string, string>([["a", "pickup"], ["b", "interested"], ["c", "pickup"], ["d", "estimate"], ["e", "estimate"], ["g", "pickup"], ["h", "pickup"], ["i", "pickup"]]);
const stOf = (r: ExamRow) => stSpec.get(String(r.id)) ?? null;

ok("② の読みの駅の当たり: 読み・決まりをそれぞれ問題の駅と比べる・両方ある番で読みだけ／決まりだけ／両方当たり／両方外れ・読みの外れの組", () => {
  const rows = readStationReport(stOn, stOf);
  assert.deepEqual(rows.map((r) => r.plan), ["p1", "p3"], "案の表の順");
  const nums = (r: (typeof rows)[number]) => ({ n: r.n, readN: r.readN, readHit: r.readHit, ruleN: r.ruleN, ruleHit: r.ruleHit, both: r.both, readOnly: r.readOnly, ruleOnly: r.ruleOnly, bothHit: r.bothHit, bothMiss: r.bothMiss });
  const p1 = nums(rows[0]);
  assert.deepEqual(p1, { n: 6, readN: 5, readHit: 2, ruleN: 6, ruleHit: 3, both: 5, readOnly: 1, ruleOnly: 2, bothHit: 1, bothMiss: 1 });
  assert.deepEqual(rows[0].readMiss, [["pickup→proposing", 2], ["estimate→proposing", 1]]);
  assert.deepEqual(nums(rows[1]), { n: 1, readN: 1, readHit: 1, ruleN: 0, ruleHit: 0, both: 0, readOnly: 0, ruleOnly: 0, bothHit: 0, bothMiss: 0 });
  assert.deepEqual(rows[1].readMiss, []);
  assert.equal(p1.readOnly + p1.ruleOnly + p1.bothHit + p1.bothMiss, p1.both, "両方ある番は4つのどれか1つ");
  assert.deepEqual(readStationReport(stOn, () => null), [], "問題の駅が無ければ表は空");
});

ok("自己点検（悪い入力）: 組の番号の付いた id のまま引くと 0 件＝problemIdOf で外して引く（台本と同じ引き方）", () => {
  const pre = stOn.map((r) => ({ ...r, id: `0:${r.id}` }));
  assert.equal(readStationReport(pre, stOf).length, 0, "番号を外さないと1件も引けない");
  assert.deepEqual(readStationReport(pre, (r) => stSpec.get(problemIdOf(r.id)) ?? null), readStationReport(stOn, stOf));
});

ok("当たりの表: 数と駅の id だけ（本文の欄を読まない）・欄の数は見出しと同じ・答案が無い時も表の形", () => {
  const secret = "お客様の本文（作り文・出してはいけない）";
  const on = [...stOn, rowRfs("s", "p2", 1, null, "pickup", "pickup", { raw: { reason: secret, reply_text: secret } } as Partial<ExamRow>)];
  const spec = new Map(stSpec); spec.set("s", "pickup");
  const lines = readStationLines(readStationReport(on, (r) => spec.get(String(r.id)) ?? null));
  const all = lines.join("\n");
  assert.ok(!all.includes(secret));
  const head = lines.find((l) => l.startsWith("| 案 |"))!;
  const cols = head.split("|").length;
  const body = lines.filter((x) => x.startsWith("| p"));
  assert.equal(body.length, 3);
  for (const l of body) assert.equal(l.split("|").length, cols, "行の欄の数は見出しと同じ");
  const p1 = body.find((l) => l.startsWith("| p1 "))!;
  assert.ok(p1.includes("| 6 | 2/5（40%） | 3/6（50%） | 5 | 1 | 2 | 1 | 1 | pickup→proposing 2・estimate→proposing 1 |"), p1);
  const p3 = body.find((l) => l.startsWith("| p3 "))!;
  assert.ok(p3.includes("| 1 | 1/1（100%） | 0/0（-） | 0 | 0 | 0 | 0 | 0 | - |"), p3);
  const empty = readStationLines([]).join("\n");
  assert.ok(empty.includes("（問題の駅と ② の印のある答案が無い）"));
});

ok("台本（audit-read-step.ts）: --spec の時だけ当たりの表・spec は specStationMapOf で読み・組の番号を problemIdOf で外して引く・--spec だけなら試験の spec", () => {
  const src = readFileSync(join(__dirname, "..", "..", "audit-read-step.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(src.includes('const specFlag = process.argv.find((a) => a === "--spec" || a.startsWith("--spec="));'));
  assert.ok(src.includes('specFlag === undefined ? null : specFlag === "--spec" ? join(process.cwd(), "scripts", "brain-exam", "spec.json") : specFlag.slice("--spec=".length)'));
  assert.ok(src.includes("if (specPath !== null) {"), "--spec が無い時は今の表だけ");
  assert.ok(src.includes('const spec = specStationMapOf(JSON.parse(readFileSync(specPath, "utf8")));'));
  assert.ok(src.includes("readStationReport(onRows, (r) => spec.get(problemIdOf(r.id)) ?? null)"), "組の番号を外して引く");
  assert.ok(src.includes("if (!specPath || !existsSync(specPath)) {") && src.includes("return 2; }"), "spec が無ければ止める");
});

console.log(`read-step-report: ${n} 件 OK`);
