// app/lib/__tests__/brain-core-flow-budget.test.ts — brain-core の大きな関数（analyzeConversationCore）の文と分かれ道の数の上限（TS2563 の手前・台帳 #1888）
//   実行: npx tsx app/lib/__tests__/brain-core-flow-budget.test.ts
//
// 2026-12-27 統括役（台帳 #1888 の止まりの型「合流の tsc が brain-core の大きさで落ちる」）:
//   束 810b55fed の tsc-remote が app/lib/brain-core.ts(2013,3) TS2563「The containing function or module body is too large for control flow analysis」で落ちた。
//   束の中で brain-core に足されたのは作業員W2 の1行の if（`if (appealTiming?.input.positiveGuard) materialMarks.appeal_positive_guard = 1;`）だけ（直し 67a6f9ab7）。
//   設計知見 ac338e01（P1）・dcde6f64（P2）に「足せるのは値を渡す1行だけ（式の置き換え・関数の呼び出し1つでも落ちる）」とあったが、手元で止める試験が無く、
//   統括役も合流の時に「1行の if は塊でない」と読み違えた＝ tsc（4分・1日50の枠）まで気づけなかった。
//   ここでは TypeScript の構文木で、大きな関数の中の文と分かれ道を数え、tsc 0 だった版の数を上限にする。
//   ・数えるのは大きな関数の中だけ。入れ子の関数（=> ・function・メソッド・class）の中は別の流れなので数えない
//   ・分かれ道＝ if・三項（? :）・&&・||・??・?.・論理の代入（&&= ||= ??=）・switch・繰り返し・try（どれも型の流れの節を足す）
//   ・上限を越えたら止める。足したい時は、分かれ道を外の関数に置き、brain-core は値を渡すだけにする
//     （入れ物を作る式に混ぜる・今ある呼び出しの引数に値を足す・putMarkIfAny 等。12/27 の直しは materialMarks を作る式に ...appealPositiveGuardMark(appealTiming)）
//   ・数が減った時は止めない（上限を下げてよい。下げなくても上限の版は tsc 0 なので落ちない）
//   brain-core.ts を名前で読む＝changed-tests が brain-core を変えた枝でこの試験を選ぶ。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/** tsc 0 の版の数（e05e51799 と 67a6f9ab7・12/27）。12/27 の束は 文 +2・分かれ道 +2（if と ?. が1つずつ）で TS2563 になった */
const CEILING = { statements: 3107, branches: 3385 } as const;
const FN = "analyzeConversationCore";

type FlowCount = { found: boolean; firstLine: number; lastLine: number; statements: number; branches: number; kinds: Record<string, number> };

function countFlow(src: string): FlowCount {
  const sf = ts.createSourceFile("brain-core.ts", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let fn: ts.FunctionDeclaration | null = null;
  const find = (n: ts.Node): void => {
    if (!fn && ts.isFunctionDeclaration(n) && n.name?.text === FN && n.body) fn = n;
    if (!fn) ts.forEachChild(n, find);
  };
  find(sf);
  const kinds: Record<string, number> = { if: 0, cond: 0, and: 0, or: 0, nullish: 0, optional: 0, logicalAssign: 0, switch: 0, loop: 0, try: 0 };
  let statements = 0;
  const found = fn as ts.FunctionDeclaration | null;
  if (!found || !found.body) return { found: false, firstLine: 0, lastLine: 0, statements: 0, branches: 0, kinds };
  const body = found.body;
  const K = ts.SyntaxKind;
  const walk = (n: ts.Node): void => {
    if (n !== body && (ts.isFunctionLike(n) || ts.isClassLike(n))) return; // 入れ子の関数・class は別の流れ
    if (ts.isStatement(n) && !ts.isBlock(n)) statements++;
    if (ts.isIfStatement(n)) kinds.if++;
    else if (ts.isConditionalExpression(n)) kinds.cond++;
    else if (ts.isBinaryExpression(n)) {
      const k = n.operatorToken.kind;
      if (k === K.AmpersandAmpersandToken) kinds.and++;
      else if (k === K.BarBarToken) kinds.or++;
      else if (k === K.QuestionQuestionToken) kinds.nullish++;
      else if (k === K.AmpersandAmpersandEqualsToken || k === K.BarBarEqualsToken || k === K.QuestionQuestionEqualsToken) kinds.logicalAssign++;
    }
    else if (ts.isSwitchStatement(n)) kinds.switch++;
    else if (ts.isForStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n) || ts.isWhileStatement(n) || ts.isDoStatement(n)) kinds.loop++;
    else if (ts.isTryStatement(n)) kinds.try++;
    if ((ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n) || ts.isCallExpression(n)) && n.questionDotToken) kinds.optional++;
    ts.forEachChild(n, walk);
  };
  walk(body);
  const branches = Object.values(kinds).reduce((a, b) => a + b, 0);
  return {
    found: true,
    firstLine: sf.getLineAndCharacterOfPosition(body.getStart(sf)).line + 1,
    lastLine: sf.getLineAndCharacterOfPosition(body.getEnd()).line + 1,
    statements, branches, kinds,
  };
}

/** 大きな関数の本体の最初の文の前に、1行を差し込む（自己点検用） */
function insertAtBodyStart(src: string, line: string): string {
  const sf = ts.createSourceFile("brain-core.ts", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let pos = -1;
  const find = (n: ts.Node): void => {
    if (pos < 0 && ts.isFunctionDeclaration(n) && n.name?.text === FN && n.body) pos = n.body.getStart(sf) + 1;
    if (pos < 0) ts.forEachChild(n, find);
  };
  find(sf);
  if (pos < 0) throw new Error("差し込む所が無い");
  return `${src.slice(0, pos)}\n  ${line}\n${src.slice(pos)}`;
}

let pass = 0, fail = 0;
function t(name: string, fn: () => void) {
  try { fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function ok(c: unknown, msg: string) { if (!c) throw new Error(msg); }

const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
const now = countFlow(src);

t(`${FN} が見つかる（名前が変わったらこの試験の FN を直す）`, () => ok(now.found, `brain-core.ts に function ${FN} が無い`));

t(`大きな関数の文と分かれ道が上限を越えない（今 文 ${now.statements}/${CEILING.statements}・分かれ道 ${now.branches}/${CEILING.branches}・${now.firstLine}〜${now.lastLine}行）`, () => {
  const over: string[] = [];
  if (now.statements > CEILING.statements) over.push(`文 +${now.statements - CEILING.statements}`);
  if (now.branches > CEILING.branches) over.push(`分かれ道 +${now.branches - CEILING.branches}`);
  ok(!over.length,
    `brain-core の大きな関数（${FN}）が tsc 0 の版より大きい（${over.join("・")}・内訳 ${JSON.stringify(now.kinds)}）。` +
    `型の流れの解析の上限（TS2563）の手前なので、分かれ道は外の関数に置き、brain-core は値を渡すだけにする（入れ物を作る式に混ぜる・今ある呼び出しの引数に値を足す・putMarkIfAny）。設計知見 dcde6f64・ac338e01`);
  if (now.statements < CEILING.statements || now.branches < CEILING.branches) console.log(`    （減った: 上限を 文 ${now.statements}・分かれ道 ${now.branches} に下げてよい）`);
});

// ── 自己点検（数え方が効くこと） ──
t("自己点検: 12/27 に落ちた形（1行の if と ?.）を足すと 文 +2・分かれ道 +2 で止まる", () => {
  const m = countFlow(insertAtBodyStart(src, "if (appealTiming?.input.positiveGuard) materialMarks.appeal_positive_guard = 1;"));
  ok(m.statements === now.statements + 2 && m.branches === now.branches + 2, `文 ${now.statements}→${m.statements}・分かれ道 ${now.branches}→${m.branches}`);
});
t("自己点検: 三項・&&・??・論理の代入も1つずつ数える", () => {
  const m = countFlow(insertAtBodyStart(src, "const zz1 = (aa1 && bb1) ? (cc1 ?? 0) : 1; zz2 ||= 1;"));
  ok(m.branches === now.branches + 4 && m.kinds.logicalAssign === now.kinds.logicalAssign + 1, `分かれ道 ${now.branches}→${m.branches}・論理の代入 ${now.kinds.logicalAssign}→${m.kinds.logicalAssign}`);
});
t("自己点検: 入れ子の関数の中の分かれ道は数えない（文は外の1つだけ）", () => {
  const m = countFlow(insertAtBodyStart(src, "const zz3 = () => { if (aa3) return bb3 ?? 1; return 0; };"));
  ok(m.statements === now.statements + 1 && m.branches === now.branches, `文 ${now.statements}→${m.statements}・分かれ道 ${now.branches}→${m.branches}`);
});
t("自己点検: 12/27 の直しの形（入れ物を作る式の中の値）は数が増えない", () => {
  const fixed = src.replace("...appealPositiveGuardMark(appealTiming) }", "...appealPositiveGuardMark(appealTiming), ...appealPositiveGuardMark(null) }");
  ok(fixed !== src, "直しの形（...appealPositiveGuardMark(appealTiming)）が brain-core に無い");
  const m = countFlow(fixed);
  ok(m.statements === now.statements && m.branches === now.branches, `文 ${now.statements}→${m.statements}・分かれ道 ${now.branches}→${m.branches}`);
});

console.log(`brain-core-flow-budget: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
