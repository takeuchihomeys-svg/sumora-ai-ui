// npx tsx app/lib/__tests__/ack-head-addon-ask.test.ts
// 2026-12-09 作業員F（q567）: 了承の頭＋条件の言い足しの番で、ブレインの asks に無い言い足しを ask に足す。文は実物（q567 は YUMA の会話・試験 c-cond-kinds-more-1209d の答え）
import assert from "node:assert/strict";
import { ackHeadAddOnOf, missingAddOnLines, applyAckHeadAddOnAsks } from "../ack-head-addon-ask";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const ON = { ACK_HEAD_ADDON_ASK: "on" };
const OFF = {};

const Q567 = "お願いします🙇‍♀️\n子供が3人いるので少し広めがいいです！";
// 試験の答えのブレインの asks（前の番の問いの quote だけ）
const Q567_ASKS = [{ quote: "粉浜駅付近とかはないですか!?", kind: "question", route: "promise", answer: "粉浜駅周辺で広めの間取りの物件をピックアップしてお送りする", basis: "conversation", aix: "property_send", about: "search_condition" }];

t("q567: 了承の頭＋広めの言い足しを読む", () => {
  const d = ackHeadAddOnOf(Q567);
  assert.ok(d);
  assert.deepEqual(d!.head, ["お願いします🙇‍♀️"]);
  assert.deepEqual(d!.addOn, ["子供が3人いるので少し広めがいいです！"]);
});
t("q567: ブレインの asks に言い足しが無い→足りない行に出る", () => {
  assert.deepEqual(missingAddOnLines(Q567, Q567_ASKS), ["子供が3人いるので少し広めがいいです！"]);
});
t("q567: on で asks に reply の ask を足し、元の ask は変えない・印", () => {
  const parsed: Record<string, unknown> = { action: null, turn_contract: { asks: Q567_ASKS.map((a) => ({ ...a })) } };
  const marks: Record<string, number> = {};
  applyAckHeadAddOnAsks(parsed, Q567, marks, "dd34f5b0", ON);
  const asks = (parsed.turn_contract as { asks: Array<Record<string, unknown>> }).asks;
  assert.equal(asks.length, 2);
  assert.deepEqual(asks[0], Q567_ASKS[0]);
  assert.equal(asks[1].quote, "子供が3人いるので少し広めがいいです！");
  assert.equal(asks[1].route, "reply");
  assert.equal(asks[1].about, "search_condition");
  assert.equal(marks.ack_head_addon_ask, 1);
  assert.equal(parsed.action, null); // 道は変えない
});
t("off では何もしない", () => {
  const parsed: Record<string, unknown> = { turn_contract: { asks: Q567_ASKS.map((a) => ({ ...a })) } };
  const marks: Record<string, number> = {};
  applyAckHeadAddOnAsks(parsed, Q567, marks, "dd34f5b0", OFF);
  assert.equal((parsed.turn_contract as { asks: unknown[] }).asks.length, 1);
  assert.equal(marks.ack_head_addon_ask, undefined);
});
t("ブレインが言い足しを quote にしていれば足さない（別の rep の答え・quote が前の問い＋今の番を1つにした形）", () => {
  const asks = [{ quote: "粉浜駅付近とかはないですか！？お願いします🙇‍♀️ 子供が3人いるので少し広め", route: "promise" }];
  assert.deepEqual(missingAddOnLines(Q567, asks), []);
  assert.deepEqual(missingAddOnLines(Q567, [{ quote: "子供が3人いるので少し広めがいいです！" }]), []);
});
t("了承だけの番は当たらない（q567 の前の了承・uran. の実物）", () => {
  assert.equal(ackHeadAddOnOf("よろしくお願いします！"), null);
  assert.equal(ackHeadAddOnOf("お願いします🙇‍♀️"), null);
  assert.equal(ackHeadAddOnOf("よろしくお願いいたします🙇🏼‍♀️"), null);
});
t("了承の頭が無い言い足し・問いの番は当たらない（ブレインがそのまま ask にする番）", () => {
  assert.equal(ackHeadAddOnOf("子供が3人いるので少し広めがいいです！"), null);
  assert.equal(ackHeadAddOnOf("粉浜駅付近とかはないですか！？"), null);
  assert.equal(ackHeadAddOnOf("お願いします\n広めのお部屋ってありますか？"), null);
});
t("了承の頭の後が条件でない（事情・お礼）は当たらない", () => {
  assert.equal(ackHeadAddOnOf("ありがとうございます！\n今日は仕事なので夜に見ます"), null);
  assert.equal(ackHeadAddOnOf("了解です\nまた連絡します"), null);
});
t("条件の用紙は当たらない（90日の数えの実物の形・本文は伏せて形だけ）", () => {
  assert.equal(ackHeadAddOnOf("ありがとうございます🙇‍♂️\nよろしくお願いいたします！\n▶︎【お部屋お探し中！】\n（ご希望のお部屋探しご条件）\n①【ご入居の時期】⇒10月\n③【希望の広さ・間取り】⇒1K\n⑧【その他ご要望あれば】⇒広めがいいです"), null);
});
t("実送信の形: 了承2行＋駅近（5dd2d456・スタッフは駅近も含めてピックアップの約束）", () => {
  assert.deepEqual(ackHeadAddOnOf("ありがとうございます！\nお願いいたします！\nあと駅近がいいです！")?.addOn, ["あと駅近がいいです！"]);
});
t("築浅・駅近の言い足しも読む（同じ形）", () => {
  assert.deepEqual(ackHeadAddOnOf("ありがとうございます！\nできれば築浅がいいです")?.addOn, ["できれば築浅がいいです"]);
  assert.deepEqual(ackHeadAddOnOf("お願いします！駅近だと嬉しいです")?.addOn, ["駅近だと嬉しいです"]);
});
t("asks が空の番は足さない（足すと aix-follows-contract の全部返信が当たり道が変わる）", () => {
  const parsed: Record<string, unknown> = { action: "property_send", turn_contract: { asks: [] } };
  const marks: Record<string, number> = {};
  applyAckHeadAddOnAsks(parsed, Q567, marks, "x", ON);
  assert.equal((parsed.turn_contract as { asks: unknown[] }).asks.length, 0);
  assert.equal(marks.ack_head_addon_ask, undefined);
});
t("turn_contract が無い答えは触らない", () => {
  const parsed: Record<string, unknown> = { action: null };
  applyAckHeadAddOnAsks(parsed, Q567, {}, "x", ON);
  assert.equal(parsed.turn_contract, undefined);
});
console.log(`ack-head-addon-ask: ${n} ok`);
