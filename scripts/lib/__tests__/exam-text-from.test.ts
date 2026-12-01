// 正解の文が従業員の番の問題の採点の扱い（scripts/lib/exam-text-from.ts）
// 実行: npx tsx scripts/lib/__tests__/exam-text-from.test.ts（全 PASS で exit 0）
import { textFromEmployeeIds, stageWithTextFrom, textJudgeForScore } from "../exam-text-from";
import { problemScore } from "../brain-exam-score";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean) => { if (ok) pass++; else { fail++; console.error("FAIL", n); } };
const ids = textFromEmployeeIds([{ id: "q1", textFrom: "employee" }, { id: "q2" }, { id: "q3", writer: "employee" }, { id: "q4", textFrom: "employee", writer: "employee" }]);
t("textFrom:employee の問題だけ（writer:employee は入れない＝今まで通り丸ごと外す）", ids.has("q1") && !ids.has("q2") && !ids.has("q3") && !ids.has("q4"));
t("下書きの段にしない（他の問題は段のまま）", stageWithTextFrom("draft", "q1", ids) === "brain" && stageWithTextFrom("draft", "q2", ids) === "draft" && stageWithTextFrom("brain", "q2", ids) === "brain");
// 道は数える・文の判定は外す
const pathOk = { ok: true, acceptHit: ["返信"], mustNotHit: [] } as never;
const pathNg = { ok: false, acceptHit: [], mustNotHit: ["AIX:viewing_invite"] } as never;
const tj1 = textJudgeForScore("q1", ids, [false], [true]);
t("文の判定（要点の外れ・言ってはいけない事）があっても道が合えば合格", tj1.asks === null && tj1.ng === null && problemScore(pathOk, tj1.asks, tj1.ng).pass === true);
t("道が外れれば不合格（道は数える）", problemScore(pathNg, tj1.asks, tj1.ng).pass === false);
const tj2 = textJudgeForScore("q2", ids, [false], [false]);
t("印の無い問題は今まで通り文の判定も合否に入る", tj2.asks?.length === 1 && problemScore(pathOk, tj2.asks, tj2.ng).pass === false);
console.log(`exam-text-from: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exitCode = 1;
