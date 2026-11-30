// 実行: npx tsx app/lib/__tests__/move-in-general-question.test.ts
// 本文は竹内さん本人の番の実物（9/1 以降・名前は入っていない文だけ）
import assert from "node:assert/strict";
import { isMoveInTimingAsk, moveInAskPointsToProperty, moveInGeneralQuestionLine, moveInGeneralQuestionLineOn } from "../move-in-general-question";

const general: Array<[string, string]> = [
  ["cc657974 09-06（q065）", "ありがとうございます\n最速で入居できるとしていつくらいになりそうですか？"],
  ["f568a14b 09-11", "こんばんは。\nどの物件もそうなんですが、最短でいつ頃入居できますでしょうか？"],
  ["c024b7b9 10-20", "ありがとうございます😭\n最短でどのくらいで入居までいけますか"],
  ["c024b7b9 10-26", "最短入居日どのくらいですね"],
  // 監査（9/1〜・639通）で付いた他のスタッフの番（どれもその場で目安を答えた）
  ["ab7ea742 09-25", "最短いつ入居可能ですか？"],
  ["7f73dc32 11-05", "8日に内覧したら最短いつから住めますか？"],
];
for (const [k, t] of general) {
  assert.ok(isMoveInTimingAsk(t), `入居の時期の問い: ${k}`);
  assert.ok(moveInGeneralQuestionLine({ text: t }).startsWith("【お客様の問いの形（事実）】"), `1行が付く: ${k}`);
}
// 物件を指す問い（竹内さんは確かめてから答えた）＝1行は付かない
const points: Array<[string, { text: string; quoted?: boolean; propertyNames?: string[] }]> = [
  ["fb8ab8d5 09-10「こちらの物件」", { text: "こちらの物件今申し込みすると\n最短でいつから入居できますか？" }],
  ["8590144d 09-23 引用＋〇階", { text: "４階の物件は早くて何日から入居できるかはわからないですよね？", quoted: true }],
  ["d88bc551 10-24 物件名", { text: "色々検討したんですけど、シーズンフラッツ第一候補なんですけど最短入居日っていつになりますか？", propertyNames: ["シーズンフラッツ心斎橋EAST"] }],
  ["2cb0feb7 11-21「↑」", { text: "12/10日ご入居は難しいとの\nご返事でした。\n↑最短でいつ入居可能ですか？" }],
  ["a8c55dde 11-06 URL", { text: "なんば 1LDK 6階 https://suumo.jp/chintai/bc_100535532624/ by SUUMO\n何日から入居可能かお調べ頂けますでしょうか？" }],
];
for (const [k, i] of points) {
  assert.ok(moveInAskPointsToProperty(i), `物件を指す: ${k}`);
  assert.equal(moveInGeneralQuestionLine(i), "", `1行は付かない: ${k}`);
}
// d88bc551 は物件名が無くても「第一候補」で指す
assert.ok(moveInAskPointsToProperty({ text: points[2][1].text }));
// 入居の時期の問いでない（条件の用紙・探す依頼・費用・日付を伝えただけ）
for (const t of [
  "【ご希望条件】\n入居時期⇒最短\nエリア⇒難波",
  "最短入居できる物件教えてください",
  "最短入居で初期費用出して欲しいです",
  "カシータで決めようと思っています。\n10月にもらえる給料でその日お支払いになるので最短10月9日になると思います。。",
  "見てきました。\nここは最短11月中旬でしょうか？",
]) assert.equal(moveInGeneralQuestionLine({ text: t }), "", `付かない: ${t.slice(0, 20)}`);
// 既定 off
assert.equal(moveInGeneralQuestionLineOn({}), false);
assert.equal(moveInGeneralQuestionLineOn({ MOVE_IN_GENERAL_QUESTION_LINE: "on" }), true);
console.log("move-in-general-question: PASS");
