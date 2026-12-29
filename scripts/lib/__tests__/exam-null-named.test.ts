// 実行: npx tsx scripts/lib/__tests__/exam-null-named.test.ts
// 2026-12-29 作業員W2（台帳 #2036 ③）: 名前の無い試験の null を改善の流れの点検で赤にする（行の形は rs1893-1228.out.log の実物から）
import { mkdtempSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { examNullNamedFactOf, examNullNamedVerdict, type ExamNullNamedFact } from "../exam-null-named";
import { IMPROVE_FLOW_BOTTLENECKS, judgeFlow, type FlowFacts } from "../improve-flow-bottlenecks";
import { BRAIN_MSGS_EMPTY, NULL_REASON_NONE } from "../exam-null-watch";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

const NULL_ROW = (q: string) => `✕ ${q}#1 [画像] ブレイン=- 正解=2段:estimate 失敗: ブレインが null`;
const ABORT = "[brain-core] analyzeConversation abort: msgs fetch failed or empty d040f80a-4fae-4fd0-abca-66eb2630906f error: none";
const fact = (o: Partial<ExamNullNamedFact>): ExamNullNamedFact => ({ nights: ["2026-12-28", "2026-12-27"], runs: 1, nulls: 0, unnamed: 0, reasons: {}, unnamedLabels: [], ...o });

console.log("判定");
t("読めなければ ？", examNullNamedVerdict(null).state === "unknown");
t("数える回が無ければ緑", examNullNamedVerdict(fact({ runs: 0 })).state === "ok");
const bad = examNullNamedVerdict(fact({ nulls: 13, unnamed: 1, reasons: { [NULL_REASON_NONE]: 1, [BRAIN_MSGS_EMPTY]: 12 }, unnamedLabels: [{ label: "rs1893-1228", unnamed: 1, nulls: 13 }] }));
t("名前の無い null が1回でもあれば赤（組の名と数）", bad.state === "bad" && bad.why.includes("名前の無い null 1回") && bad.why.includes("rs1893-1228 1/13"), bad.why);
const ok = examNullNamedVerdict(fact({ nulls: 12, reasons: { [BRAIN_MSGS_EMPTY]: 12 } }));
t("全部名前があれば緑（名前の上位を出す）", ok.state === "ok" && ok.why.includes(`${BRAIN_MSGS_EMPTY} 12`), ok.why);
t("null が無ければ緑", examNullNamedVerdict(fact({ runs: 3 })).why.includes("null なし"));

console.log("事実を集める（晩の結果の置き場）");
const now = Date.parse("2026-12-29T00:30:00.000Z"); // JST 09:30 の朝
const dir = mkdtempSync(join(tmpdir(), "exam-null-named-"));
const put = (label: string, at: string, log: string, verdict = "悪化0") => { writeFileSync(join(dir, `${label}.json`), JSON.stringify({ label, at, verdict })); writeFileSync(join(dir, `${label}.out.log`), log); };
put("rs-a", "2026-12-28T10:12:30.000Z", [ABORT, NULL_ROW("q074"), NULL_ROW("q999")].join("\n")); // 名前あり1・名前なし1（abort の後の null で使った理由は次に持ち越さない）
put("rt-b", "2026-12-28T16:00:00.000Z", [ABORT, NULL_ROW("q1")].join("\n"));
put("tsc-c", "2026-12-28T16:00:00.000Z", NULL_ROW("q2"), "tsc 0");
put("old-d", "2026-12-28T16:00:00.000Z", NULL_ROW("q3"));
const oldT = new Date(now - 5 * 86_400_000);
utimesSync(join(dir, "old-d.json"), oldT, oldT);
put("far-e", "2026-12-20T16:00:00.000Z", NULL_ROW("q4")); // 2晩より前
put("prev-f", "2026-12-27T14:00:00.000Z", [ABORT, NULL_ROW("q5")].join("\n")); // 前の晩（JST 12/27 23時）も数える
const f = examNullNamedFactOf(dir, now)!;
t("今の晩と前の晩の試験の組だけ（tsc・古いファイル・2晩より前は数えない）", f.runs === 3 && f.nights.join() === "2026-12-28,2026-12-27", JSON.stringify(f));
t("null 4回・名前の無い null 1回", f.nulls === 4 && f.unnamed === 1, JSON.stringify(f));
t("名前の無い組は rs-a", f.unnamedLabels.length === 1 && f.unnamedLabels[0].label === "rs-a" && f.unnamedLabels[0].nulls === 2, JSON.stringify(f.unnamedLabels));
t("名前ごとの数（通が0 3回）", f.reasons[BRAIN_MSGS_EMPTY] === 3, JSON.stringify(f.reasons));
t("置き場が無ければ null（？）", examNullNamedFactOf(join(dir, "none"), now) === null);

console.log("改善の流れの点検の行");
const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
t("行がある（null の割合の行の次）", ids.indexOf("exam_null_named") === ids.indexOf("exam_brain_null") + 1, String(ids.indexOf("exam_null_named")));
const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "exam_null_named")!;
t("赤は台帳 #2036 に結ぶ", row.ledgerItem === 2036);
const res = judgeFlow({ examNullNamed: f } as FlowFacts, [row]);
t("集めた事実で赤", res.length === 1 && res[0].state === "bad" && res[0].why.includes("rs-a 1/2"), JSON.stringify(res));
t("事実が無ければ ？", judgeFlow({} as FlowFacts, [row])[0].state === "unknown");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
