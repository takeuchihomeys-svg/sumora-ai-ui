// npx tsx scripts/lib/__tests__/exam-screening-mask.test.ts
import assert from "node:assert/strict";
import { maskProblemScreening } from "../exam-screening-mask";
import { screeningSensitiveSignal, maskScreeningSensitive } from "../../../app/lib/screening-sensitive";

assert.equal(screeningSensitiveSignal(maskScreeningSensitive("夜のお仕事をしていて審査が不安です")), null, "伏せた後は網に当たらない");
const p = { id: "q005", context: [{ s: "customer", t: "夜の仕事なんですが大丈夫ですか" }], pc: { other_requests: "水商売" }, staffText: "夜の仕事でも大丈夫です", asks: [{ q: "夜の仕事" }] };
const m = maskProblemScreening(p, {});
assert.equal(screeningSensitiveSignal(m.context[0].t), null);
assert.equal(screeningSensitiveSignal(m.pc.other_requests), null);
assert.equal(m.staffText, p.staffText, "竹内さんの実送信は伏せない");
assert.deepEqual(m.asks, p.asks, "正解は変えない");
assert.equal(maskProblemScreening({ ...p, id: "q999" }, {}).context[0].t, p.context[0].t, "名前の無い問題はそのまま");
assert.equal(maskProblemScreening(p, { EXAM_SCREENING_MASK: "off" }).context[0].t, p.context[0].t, "off でそのまま");
console.log("exam-screening-mask ok 7");
