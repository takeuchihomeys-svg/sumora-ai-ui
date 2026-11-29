// 実行: npx tsx app/lib/__tests__/contract-terms-screening-guarantor.test.ts（台帳 #882 ②・実物 c40e1625）
import assert from "node:assert/strict";
import { detectContractTermTopics, SCREENING_AT_PROPERTY_RE } from "../contract-terms-question";

const real = "ちなみにここの物件が審査厳しいって聞いたんですけど、やっぱり審査難しいんですかね😭"; // c40e1625 11-11
assert.equal(detectContractTermTopics(real).includes("guarantor_company"), false, "今（off）は保証会社の網に当たらない");
assert.ok(detectContractTermTopics(real, { screeningGuarantor: true }).includes("guarantor_company"), "on の時は保証会社の行を読む");
for (const t of ["こちらのお部屋って審査通りやすいですか？", "この物件審査ゆるいですか？", "審査厳しいですかね、ここ？"]) assert.ok(detectContractTermTopics(t, { screeningGuarantor: true }).includes("guarantor_company"), t);
// 物件を指さない一般の審査の問い・自分の事情の相談は当てない（保証会社の名前が決まらない）
for (const t of ["審査通りますか？", "ブラックでも審査通りますか？", "審査ってどのくらいかかりますか？", "ここに住みたいです"]) assert.equal(detectContractTermTopics(t, { screeningGuarantor: true }).includes("guarantor_company"), false, t);
// 前からの保証会社の問いは今まで通り当たる
assert.ok(detectContractTermTopics("保証会社はどこですか？").includes("guarantor_company"));
assert.ok(SCREENING_AT_PROPERTY_RE.test("ここの物件が審査厳しい"));
console.log("contract-terms-screening-guarantor: PASS");
