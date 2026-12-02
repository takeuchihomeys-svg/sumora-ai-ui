// 2026-12-02 作業員L 2代目（統括役の頼み: 正解が変わった問題は前の成績と比べない・q415 は揺れの疑いから外す）
// 実行: npx tsx scripts/lib/__tests__/exam-answer-changed.test.ts
import assert from "node:assert/strict";
import { scoredBeforeAnswerChange, ANSWER_CHANGED_AT } from "../exam-answer-changed";
import { splitWorse, type RowLite } from "../exam-conductor-core";
import { flakySuspectsOf, switchReasonOf, type ExamGroup } from "../not-on-subdivide";

for (const id of ["q415", "q428", "q439", "q520", "q530", "q038", "q039", "q466"]) assert.ok(ANSWER_CHANGED_AT[id], id);
assert.equal(scoredBeforeAnswerChange("q415", "2026-12-01T17:00:00Z"), true, "12/02 2時（JST）の答えは前");
assert.equal(scoredBeforeAnswerChange("q415", "2026-12-02T13:00:00Z"), false, "12/02 22時（JST）の答えは後");
assert.equal(scoredBeforeAnswerChange("q415", null), true, "時刻の無い答えは前とみる");
assert.equal(scoredBeforeAnswerChange("q999", "2026-12-01T00:00:00Z"), false, "正解が変わっていない問題");
// 係の比べ: 前の答えが正解の変わる前なら比べない
const R = (id: string, pass: boolean, at: string): RowLite => ({ id, rep: 1, score: { pass }, at });
const sw = splitWorse([R("q415", false, "2026-12-02T14:00:00Z"), R("q100", false, "2026-12-02T14:00:00Z")], [R("q415", true, "2026-12-01T16:00:00Z"), R("q100", true, "2026-12-01T16:00:00Z")], new Set());
assert.deepEqual(sw.sure.map((x) => x.id), ["q100"], "q415 は比べない・q100 は今まで通り");
// not-on: 12/01 の夜の2組の q415 の悪化は揺れの疑いに数えない・悪化の理由にもしない
const G = (label: string, sw2: string, ids: string[]): ExamGroup => ({ label, switch: sw2, at: "2026-12-01T17:00:00Z", only: ids.join(","), verdict: `確かな悪化 ${ids.length}（…）`, worse: ids.length, worseSure: ids.map((id) => ({ id })) });
assert.deepEqual(flakySuspectsOf([G("a", "A", ["q415"]), G("b", "B", ["q415"])]), [], "q415 は揺れの疑いから外す");
assert.notEqual(switchReasonOf("B", [G("b", "B", ["q415"])], [G("b", "B", ["q415"])]).reason, "worse", "q415 だけの悪化は悪化にしない");
assert.deepEqual(switchReasonOf("A", [G("a", "A", ["q415", "q341"])], []).worseIds, ["q341"]);
console.log("exam-answer-changed ok 9");
