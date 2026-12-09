// 判断の手本の入口の網（brain-judge-examples の JUDGE_EXAMPLES_SKIP_SCREENING）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx app/lib/__tests__/judge-examples-screening.test.ts
import { JUDGE_EXAMPLES } from "../brain-judge-examples-data";
import { judgeExampleHitsScreening, judgeExamplesSkipScreeningOn, pickJudgeExamples, type JudgeExample } from "../brain-judge-examples";
let pass = 0, fail = 0;
const ok = (name: string, c: boolean, info = "") => { if (c) pass++; else { fail++; console.log(`FAIL ${name} ${info}`); } };

ok("スイッチは既定 off", !judgeExamplesSkipScreeningOn({}));
ok("スイッチ on で効く", judgeExamplesSkipScreeningOn({ JUDGE_EXAMPLES_SKIP_SCREENING: "on" }));
const hits = JUDGE_EXAMPLES.filter(judgeExampleHitsScreening);
console.log(`網に当たる手本 ${hits.length}/${JUDGE_EXAMPLES.length}`);
ok("実データ: 夜職の手本は網に当たる", JUDGE_EXAMPLES.some((e) => /夜職/.test(e.customer) && judgeExampleHitsScreening(e)));
ok("物件の条件の言い方（外国籍可）は当たらない", !judgeExampleHitsScreening({ customer: "外国籍可の物件はありますか", state: "段階 提案中" }));

const mk = (conv: string, customer: string, actual: string): JudgeExample => ({ conv, at: "2026-11-01T00:00:00Z", scene: "question", customer, state: "段階 提案中", brain: "返信", actual, reason: "x", writer: "takeuchi" });
const pool = [mk("a", "夜職なのですが審査は大丈夫ですか？", "AIX【screening_consult】"), mk("b", "審査は大丈夫ですか？通りやすい物件はありますか", "AIX【property_check_result】")];
const ctx = { customerText: "審査は大丈夫ですか？", conversationId: "z", scene: "question" as const };
const off = pickJudgeExamples(pool, { ...ctx, skipScreening: false });
const on = pickJudgeExamples(pool, { ...ctx, skipScreening: true });
ok("off: 選び方は今まで通り（網に当たる手本も選ぶ）", off.some((e) => e.conv === "a") && off.some((e) => e.conv === "b"), JSON.stringify(off.map((e) => e.conv)));
ok("on: 網に当たる手本は選ばない・残りから選ぶ", !on.some((e) => e.conv === "a") && on.some((e) => e.conv === "b"), JSON.stringify(on.map((e) => e.conv)));
ok("指定が無ければスイッチ（既定 off＝今まで通り）", pickJudgeExamples(pool, ctx).some((e) => e.conv === "a"));
console.log(fail ? `FAIL ${fail}（PASS ${pass}）` : `ALL PASS ${pass}`);
process.exit(fail ? 1 : 0);
