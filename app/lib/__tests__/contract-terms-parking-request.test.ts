// CONTRACT_TERMS_PARKING_REQUEST（送った物件で「駐車場借りたい」と頼む文も資料の駐車場の行で答える）のテスト
// 実行: npx tsx app/lib/__tests__/contract-terms-parking-request.test.ts
// 実物（物件名は伏せた）: af78236a 12/11「〇〇で、駐車場ひとつ借りたいです」→ スタッフ「〇〇の駐車場につきましては空き1台・月額3,850円で備わっております！！」
//   外す物は本番180日の「駐車場＋借り／使い／契約／必須」の実物（別に借りてる・近くで借りれる所を探す・必須でお願い）
import assert from "node:assert/strict";
import { detectContractTermTopics, PARKING_REQUEST_RE } from "../contract-terms-question";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok ${name}`); };
const on = (s: string) => detectContractTermTopics(s, { parkingRequest: true });

t("名簿: 既定 off", () => {
  assert.ok(STAGED_SWITCHES.some((s) => s.name === "CONTRACT_TERMS_PARKING_REQUEST" && s.defaultStage.kind === "off"));
});
t("off は今まで通り（頼む文は拾わない）", () => {
  assert.deepEqual(detectContractTermTopics("〇〇で、駐車場ひとつ借りたいです"), []);
  assert.deepEqual(detectContractTermTopics("駐車場も借りたいです", { parkingRequest: false }), []);
});
t("on: 頼む文を parking に（実物 af78236a と同じ形）", () => {
  for (const s of ["〇〇で、駐車場ひとつ借りたいです", "駐車場も借りたいです", "駐車場も 契約出来たらと思います☺️！！", "駐輪場も使いたいです", "駐車場1台契約したいです"]) {
    assert.deepEqual(on(s), ["parking"], s);
  }
});
t("on: 探す・条件・既に借りている・近く・必須は外す", () => {
  for (const s of ["駐車場は別に借りてるので", "駐車場近くで借りれるところ探してるみたいで。", "駐車場は必須でお願いします🙇", "駐車場借りたいので駐車場付きのお部屋で探して頂きたいです", "駐車場を借りたい希望があります", "駐車場利用あり ペット無し です！"]) {
    assert.deepEqual(on(s), [], s);
  }
});
t("on: 聞く形の文は今まで通り（重ねて足さない）", () => {
  assert.deepEqual(on("ここ駐車場ありますか？"), ["parking"]);
  assert.deepEqual(detectContractTermTopics("ここ駐車場ありますか？"), ["parking"]);
});
t("RE: 書き起こしの行・URL の文は拾わない", () => {
  assert.deepEqual(on("駐車場: 借りたい方は要相談"), []);
  assert.deepEqual(on("駐車場借りたい https://suumo.jp/chintai/bc_000/"), []);
  assert.ok(PARKING_REQUEST_RE.test("駐車場ひとつ借りたい"));
});
console.log(`\n${n} 件 ok`);
