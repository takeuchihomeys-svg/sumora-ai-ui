// app/lib/__tests__/analyze-applying-trigger.test.ts
// 実行: npx tsx app/lib/__tests__/analyze-applying-trigger.test.ts（自己完結ハーネス。全 PASS で exit 0）
//
// 2027-01-02 流れの点検 ⑧「analyze-applying が 12-30 23:24 から止まっている（いつもは毎日）」の本番の DB:
//   analyze-applying は自分の cron が週1（日曜）で、毎日は analyze-diffs が「学んでいない申込の会話」がある時に起こす作り。
//   12/31〜01/01 の analyze-diffs は毎回「処理対象なし」（processed 0）で、起こす所より前の早く戻る道で終わっていた
//   （cron_run_logs の結果が短い形・Vercel の記録に /api/analyze-applying の呼び出し 0・学んでいない申込の会話 1件）。
// ＝ 起こす所が「差分がある回」の道にだけあった。差分0の日（年末年始・休み）に申込が入ると学びが遅れる。
// 構造の試験: POST の成功の出口（finishCronLog(runLogId, true ...)）のどれの前にも、前の出口から後に申込の学びを起こす所がある。
import { readFileSync } from "fs";
import { join } from "path";

let passed = 0, failed = 0; const failures: string[] = [];
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}

const ROUTE = join(__dirname, "..", "..", "api", "analyze-diffs", "route.ts");
const SRC = readFileSync(ROUTE, "utf8").replace(/\r\n/g, "\n");
const TRIGGER = "triggerApplyingLearn(";
const EXIT = "finishCronLog(runLogId, true";

/** POST の本体（GET の前まで）で、成功の出口ごとに「前の出口（無ければ POST の頭）から後・この出口の前」に起こす所があるか。覆われていない出口の行番号を返す。 */
function uncoveredExits(src: string): number[] {
  const head = src.indexOf("export async function POST(");
  const tail = src.indexOf("export async function GET(");
  if (head < 0) throw new Error("POST が無い");
  const body = src.slice(head, tail > head ? tail : undefined);
  const lineOf = (i: number) => src.slice(0, head + i).split("\n").length;
  const out: number[] = [];
  let from = 0;
  for (let i = body.indexOf(EXIT); i >= 0; i = body.indexOf(EXIT, i + 1)) {
    if (body.slice(from, i).indexOf(TRIGGER) < 0) out.push(lineOf(i));
    from = i + EXIT.length;
  }
  return out;
}

console.log("\n── ★ 差分0・maintain の回でも申込の学び（analyze-applying）を起こす（2027-01-02 流れの点検 ⑧）──");

it("★ POST の成功の出口は3つ以上（処理対象なし・maintain・本の道）で、どれも前に起こす所がある", () => {
  const n = SRC.slice(SRC.indexOf("export async function POST("), SRC.indexOf("export async function GET(")).split(EXIT).length - 1;
  if (n < 3) throw new Error(`成功の出口が ${n} 個（3つを想定）`);
  const bad = uncoveredExits(SRC);
  if (bad.length) throw new Error(`起こす所の無い出口: ${bad.join("・")} 行`);
});

it("★ 早く戻る道は after() で起こす（戻った後でも送り出しが切れない）・本の道は従来どおり待たない 0", () => {
  const afterCalls = SRC.split(`after(() => ${TRIGGER}cronSecret, 15_000))`).length - 1;
  if (afterCalls < 2) throw new Error(`after() で起こす所が ${afterCalls} か所（処理対象なし・maintain の2つを想定）`);
  if (!SRC.includes(`await ${TRIGGER}cronSecret, 0)`)) throw new Error("本の道の起こす所（待たない 0）が無い");
  if (!/import \{[^}]*\bafter\b[^}]*\} from "next\/server"/.test(SRC)) throw new Error("next/server から after を読んでいない");
});

it("★ 起こす所は1か所の関数（数え方の字が1つ・route から export しない＝Next の route の書き出しの決まり）", () => {
  const counts = SRC.split(`.in("status", ["applying", "approved", "application", "screening", "contract"])`).length - 1;
  if (counts !== 1) throw new Error(`申込の会話の数え方が ${counts} か所（1つにまとめる）`);
  if (/export\s+async\s+function\s+triggerApplyingLearn/.test(SRC)) throw new Error("triggerApplyingLearn を export している（route の決まりの外でビルドが落ちる）");
  if (!SRC.includes("/api/analyze-applying")) throw new Error("analyze-applying を呼んでいない");
});

console.log("\n── 自己点検（悪い形を止める）──");

it("自己点検: 処理対象なしの道から起こす所を抜くと、その出口が覆われていないと出る", () => {
  const broken = SRC.replace(`    after(() => ${TRIGGER}cronSecret, 15_000)); // 2027-01-02 差分0の回でも申込の学びを起こす\n`, "");
  if (broken === SRC) throw new Error("抜く字が見つからない（試験の前提が崩れた）");
  if (uncoveredExits(broken).length !== 1) throw new Error(`覆われていない出口 ${uncoveredExits(broken).length}（1を想定）`);
});

it("自己点検: 起こす所が本の道にしか無い形（直す前の形）は2つの出口が覆われていないと出る", () => {
  const before = SRC.split(`    after(() => ${TRIGGER}cronSecret, 15_000));`).map((s, i) => (i === 0 ? s : s.replace(/^[^\n]*\n/, ""))).join("");
  if (uncoveredExits(before).length !== 2) throw new Error(`覆われていない出口 ${uncoveredExits(before).length}（2を想定）`);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { for (const f of failures) console.log(`  - ${f}`); process.exit(1); }
