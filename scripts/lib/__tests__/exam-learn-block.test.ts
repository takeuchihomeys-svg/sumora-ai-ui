// scripts/lib/__tests__/exam-learn-block.test.ts — 2027-01-02 作業員W1（#2283 の子・KB 599027c6）試験の結果の「外れから学ぶ」の塊
//   実行: npx tsx scripts/lib/__tests__/exam-learn-block.test.ts
//   値は全部つくり物。見る事: ✕があれば塊が出る（見出し・✕の id の頭8字・層・次の手の5行）／✕0は1行／答案の文・お客様らしい字が出ない／
//   読めない答案だけの回は「試験の組で」の1行／係の知らせは失敗ありの時だけ1語／brain-exam と exam-conductor が本当にこの部品を通す
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { examLearnLines, examLearnMarksOf, examLearnNotifyTail, EXAM_LEARN_HEAD, EXAM_LEARN_KB, EXAM_LEARN_STEPS, EXAM_LEARN_IDS_MAX, type LearnProblem } from "../exam-learn-block";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };

// お客様らしい字（作った物）を答案のあちこちに入れる＝塊に出てはいけない
const PII = ["架空太郎", "090-0000-0000", "taro@example.invalid", "架空マンション101"];
const brain = { reply_text: `${PII[0]}様 ${PII[3]}`, material_missing: [PII[1]], note: PII[2] };
const row = (id: string, pass: boolean, extra: Record<string, unknown> = {}) => ({ id, brain, raw: { text: PII.join(" ") }, score: { pass }, ...extra }) as unknown as LearnProblem["rows"][number];
const P = (id: string, pass: boolean, rows: LearnProblem["rows"]): LearnProblem => ({ id, pass, rows });
const noSpec = () => null;

t("✕0の回は1行だけ（見出しと ✕ 0）", () => {
  const L = examLearnLines(examLearnMarksOf([P("q100", true, [row("q100", true)])], noSpec));
  assert.equal(L.length, 1);
  assert.ok(L[0].startsWith(EXAM_LEARN_HEAD) && L[0].includes("✕ 0"), L[0]);
});

const ps: LearnProblem[] = [
  // 本質は正解・最後の道が外れ＝出口・書き手（exit_rewrite）
  P("3bc32fb5-aaaa", false, [row("3bc32fb5-aaaa", false, { essence: { ok: true }, path: { ok: false } })]),
  P("q200", false, [row("q200", true), row("q200", false, { essence: { ok: true }, path: { ok: false } })]),
  // 印の無い外れ＝分からない
  P("q300", false, [row("q300", false)]),
  // 答案の誤り＝読めない
  P("q400", false, [row("q400", false, { error: "timeout" })]),
  P("q500", true, [row("q500", true)]),
];
const lm = examLearnMarksOf(ps, noSpec);
const L = examLearnLines(lm);
const text = L.join("\n");

t("✕の問題だけを数える（合格は入れない）・読めない答案は unread", () => {
  assert.deepEqual(lm.fails, ["3bc32fb5-aaaa", "q200", "q300", "q400"]);
  assert.equal(lm.marks.length, 3);
  assert.equal(lm.unread, 1);
});
t("塊: 見出し・✕の数と id の頭8字・層の行・次の手の5行（KB の手の順）", () => {
  assert.equal(L[0], EXAM_LEARN_HEAD);
  assert.ok(EXAM_LEARN_HEAD.includes(`KB ${EXAM_LEARN_KB}`) && EXAM_LEARN_HEAD.includes("外れから学ぶ"));
  assert.ok(L[1].includes("✕ 4問") && L[1].includes("3bc32fb5 ") && !L[1].includes("3bc32fb5-aaaa"), L[1]);
  assert.ok(/層（この回の✕・決まった計算・LLM 0）: .*出口・書き手 2.*分からない 1.*読めない 1/.test(text), text);
  assert.ok(text.includes("一番多い切れ目 出口・書き手"), text);
  assert.ok(text.includes("audit-miss-layer --exam-table の試験の組"), text);
  assert.equal(EXAM_LEARN_STEPS.length, 5);
  const at = EXAM_LEARN_STEPS.map((s) => L.findIndex((l) => l.includes(s)));
  assert.ok(at.every((i, k) => i > 0 && (k === 0 || i > at[k - 1])), "5行が①〜⑤の順で全部ある");
  assert.ok(EXAM_LEARN_STEPS[0].startsWith("①") && EXAM_LEARN_STEPS[4].startsWith("⑤") && EXAM_LEARN_STEPS[4].includes("#2253"));
});
t("個人の情報の字が出ない（答案の文・material_missing・raw は使わない）", () => {
  for (const s of PII) assert.ok(!text.includes(s), s);
});
t("読めない答案だけの回は「層は audit-miss-layer の試験の組で」の1行", () => {
  const x = examLearnLines(examLearnMarksOf([P("q600", false, [row("q600", false, { error: "x" })])], noSpec));
  assert.ok(x.some((l) => l.includes("この回の答案では読めない（1問）") && l.includes("audit-miss-layer の試験の組で")), x.join("\n"));
  assert.ok(x.some((l) => l.includes(EXAM_LEARN_STEPS[0])), "読めない回でも次の手は出す");
});
t(`✕が多い回は id を ${EXAM_LEARN_IDS_MAX} まで・ほか N`, () => {
  const many = Array.from({ length: EXAM_LEARN_IDS_MAX + 3 }, (_, i) => P(`q${1000 + i}`, false, [row(`q${1000 + i}`, false)]));
  const x = examLearnLines(examLearnMarksOf(many, noSpec));
  assert.ok(x[1].includes(`✕ ${EXAM_LEARN_IDS_MAX + 3}問`) && x[1].endsWith("ほか3") && !x[1].includes(`q${1000 + EXAM_LEARN_IDS_MAX}`), x[1]);
});
t("係の知らせ: 失敗ありの時だけ KB の手を1語・流し終えた／空は足さない", () => {
  assert.equal(examLearnNotifyTail("試験 rt-main-0102: 失敗あり（終わりの番号 1）（01-02 03:10Z）"), `・✕の根は KB ${EXAM_LEARN_KB} の手で`);
  assert.equal(examLearnNotifyTail("試験 x: 流し終えた（採点は依頼者）"), "");
  assert.equal(examLearnNotifyTail(""), "");
});
t("brain-exam の要約が「## 問題ごと」の後・前との比べの前に塊を出す／係の知らせの行が examLearnNotifyTail を通す", () => {
  const root = join(__dirname, "..", "..", "..");
  const be = readFileSync(join(root, "scripts/brain-exam.ts"), "utf8");
  const a = be.indexOf("## 問題ごと（✕＝不合格）"), b = be.indexOf("examLearnLines(lm)"), c = be.indexOf("  if (baseline) {", a);
  assert.ok(a > 0 && b > a && c > b, `${a} ${b} ${c}`);
  const ec = readFileSync(join(root, "scripts/exam-conductor.ts"), "utf8");
  assert.ok(/const msg = `\$\{j\.label\} 終わり・\$\{status\}・[^\n]*\$\{examLearnNotifyTail\(status\)\}`;/.test(ec));
});

console.log(`exam-learn-block ok ${ok}`);
