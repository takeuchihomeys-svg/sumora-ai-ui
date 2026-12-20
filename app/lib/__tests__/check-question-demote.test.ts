// npx tsx app/lib/__tests__/check-question-demote.test.ts
// 2026-12-09 作業員F（竹内さん 7c426287「確認の約束はブレインにまかせてよい」・BRAIN_DEMOTE_CHECK_PROMISE）。
// お客様の文は本番の check_question の番の実物。ブレインの依頼（asks）は、その番の digest.tc（約束1つ）と生の AIX（la）に合わせた形
import assert from "node:assert/strict";
import { checkQuestionKeepSrc, checkQuestionKeepStep } from "../check-question-brain-first";
import type { DemotedOverride } from "../override-demote";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const ON = { BRAIN_DEMOTE_CHECK_PROMISE: "on" };
const OFF = {};

t("ac34b364 11/18「ネット回線を電柱直引きしていいか確認しといて頂けると」: ブレインが管理会社への確認を約束 → 書き換えのまま（on でも null）", () => {
  const contract = { asks: [{ q: "ネット回線を電柱直引きしていいか確認しといて頂けると幸いです", route: "promise", aix: "property_check_result", answer: "管理会社に電柱直引きの可否を確認してご連絡する" }] };
  assert.equal(checkQuestionKeepSrc({ finalAix: "property_check_result", rawAix: null, contract }, ON), null);
});
t("851a4789 12/02「買ってるの猫でして行けますでしょうか？」: ブレインが可否の確認を約束 → 書き換えのまま", () => {
  const contract = { asks: [{ q: "買ってるの猫でして行けますでしょうか？", route: "promise", aix: null, answer: "猫の飼育の可否を管理会社に確認してご連絡する" }] };
  assert.equal(checkQuestionKeepSrc({ finalAix: "property_check_result", rawAix: null, contract }, ON), null);
});
t("2cc8695b 12/09「プレサンスとlideaの物件も見に行けたら行きたいです」: ブレインの約束は内覧の調整（確認ではない）・生の AIX は内覧へ誘う → on はブレインのまま", () => {
  const contract = { asks: [{ q: "プレサンスとlideaの物件も見に行けたら行きたいです🙇‍♂️", route: "promise", aix: "viewing_invite", answer: "2件も一緒にご案内できるよう日程を調整する" }] };
  assert.deepEqual(checkQuestionKeepSrc({ finalAix: "property_check_result", rawAix: "viewing_invite", contract }, ON), { src: "brain_no_check_promise", aix: "viewing_invite" });
  assert.equal(checkQuestionKeepSrc({ finalAix: "property_check_result", rawAix: "viewing_invite", contract }, OFF), null);
});
t("ブレインの約束が確認でなく生の AIX が空 → 返信（aix null）で、場面の信号の 物件確認した は使わない", () => {
  const contract = { asks: [{ q: "引き落とされてないので確認です", route: "promise", aix: null, answer: "引き落とし日をお伝えし、次回の流れをご案内する" }] };
  assert.deepEqual(checkQuestionKeepSrc({ finalAix: "property_check_result", rawAix: null, contract }, ON), { src: "brain_no_check_promise", aix: null });
});
t("依頼が空の番は今まで通り（書き換える）", () => {
  assert.equal(checkQuestionKeepSrc({ finalAix: "property_check_result", rawAix: null, contract: { asks: [] } }, ON), null);
  assert.equal(checkQuestionKeepSrc({ finalAix: "property_check_result", rawAix: null, contract: null }, ON), null);
});
t("keep_aix（既定 on）は今まで通り先に効く: ブレインが route=aix で 物件確認した を送ると決めた番", () => {
  const contract = { asks: [{ q: "鍵交換代は必須ですか", route: "aix", aix: "property_check_result" }] };
  assert.deepEqual(checkQuestionKeepSrc({ finalAix: "property_check_result", rawAix: "property_check_result", contract }, OFF), { src: "keep_aix", aix: "property_check_result" });
});
t("checkQuestionKeepStep（brain-core の1文）: 当たらない番は値をそのまま・2cc8695b は on でブレインの 内覧へ誘う に戻し demoted に積む", () => {
  const contract = { asks: [{ q: "プレサンスとlideaの物件も見に行けたら行きたいです", route: "promise", aix: null, answer: "内覧の日程を調整してご連絡する" }] };
  const ts = { source: "rule:two_stage_promise(check_question)" };
  const d: DemotedOverride[] = [];
  const base = { twoStage: ts, direct: false, postApply: false, finalAix: "property_check_result", decisionSource: "rule:x", rawAix: "viewing_invite", contract, demoted: d, conversationId: "2cc8695b" };
  assert.deepEqual(checkQuestionKeepStep(base, OFF), { finalAix: "property_check_result", twoStage: ts, decisionSource: "rule:x" });
  assert.deepEqual(checkQuestionKeepStep({ ...base, twoStage: { source: "rule:two_stage_promise(check)" } }, ON).finalAix, "property_check_result");
  assert.deepEqual(checkQuestionKeepStep({ ...base, postApply: true }, ON).twoStage, ts);
  assert.deepEqual(checkQuestionKeepStep(base, ON), { finalAix: "viewing_invite", twoStage: null, decisionSource: "rule:x" });
  assert.equal(d[0]?.src, "rule:two_stage_promise(check_question)/brain_no_check_promise");
});
console.log(`check-question-demote: ${n} ok`);
