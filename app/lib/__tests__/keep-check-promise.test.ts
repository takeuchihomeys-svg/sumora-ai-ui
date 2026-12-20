// keep-check-promise.ts のテスト（実物の本文・名前は〇〇に伏せた）
// 実行: npx tsx app/lib/__tests__/keep-check-promise.test.ts
import { keepCheckPromise, isCheckPromiseSentence } from "../keep-check-promise";

let passed = 0, failed = 0;
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function eq<T>(a: T, b: T, m = "") { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${m}\n   got ${x}\n  want ${y}`); }

// ① 82c4d3e8（turn 16952・11/21）: ESTIMATE_NO_TRIGGER・TIMING_VOCAB_MISMATCH（御見積書）で確認＋見積の約束が消えた。スタッフはこの文を送った
const B82 = "ご条件お送り頂きありがとうございます😊！！\n全然大丈夫です！！\nお送り頂きました物件の募集状況確認させて頂きます！！確認出来次第、最大限割引させて頂いた初期費用の御見積書を作成しお送りさせて頂きます！！\n大阪市の堀江・難波・桜川・四ツ橋周辺全域から家賃7万円〜11万円・1LDK、1DKで〇〇さんにオススメできるお部屋ピックアップしてお送りさせて頂きます！！\n何卒よろしくお願いいたします！！";
const A82 = "ご条件お送り頂きありがとうございます😊！！\n全然大丈夫です！！\n大阪市の堀江・難波・桜川・四ツ橋周辺全域から家賃7万円〜11万円・1LDK、1DKで〇〇さんにオススメできるお部屋ピックアップしてお送りさせて頂きます！！\n何卒よろしくお願いいたします！！";
// ② 8739fa57（turn 14556・11/15）: RULE_VIOLATION（空行の書式）の作り直しで、送られた物件の確認の約束が落ちて pickup だけ残った
const B87 = "〇〇さん、はじめまして😊！！この度ご連絡頂きありがとうございます！！お部屋探しを担当させて頂きます鈴木と申します！！\nお送り頂きました物件の募集状況確認させて頂きます！！確認出来次第ご連絡させて頂きます！！\n堺市堺区周辺全域から〇〇さんご希望の2DKのお部屋をピックアップしてお送りさせて頂きます！！";
const A87 = "〇〇さん、はじめまして😊！！この度ご連絡頂きありがとうございます！！お部屋探しを担当させて頂きます鈴木と申します！！\n\n堺市堺区周辺全域から〇〇さんご希望の2DKのお部屋をピックアップしてお送りさせて頂きます！！";
// ③ 5760594f（turn 15365・11/17）: SENSITIVE_CASE で「管理会社に確認します」が消え、受けだけになった。スタッフは確認の約束を送った
const B57 = "はい！！\nお送り頂きましたお申込番号で完了しているか、管理会社に確認させて頂きます！！\nよろしくお願い致します！！";
const A57 = "はい！！\nよろしくお願い致します！！";
// ④ 110b3053（turn 15286・11/19）: RULE_VIOLATION で「確認出来次第、内覧前にご連絡」が消え、内覧の受けだけになった
const B11 = "はい😊！！\n明日14:30、お待ちしております！！\n管理会社に募集状況を確認させて頂き、確認出来次第、内覧前にご連絡させて頂きます！！\n何卒よろしくお願い致します！！";
const A11 = "はい😊！！\n明日14:30、お待ちしております！！\n何卒よろしくお願い致します！！";

console.log("keepCheckPromise（戻す）");
it("① 82c4d3e8: 確認＋見積の約束の行が元の位置（受けの後・pickup の前）に戻る", () => {
  const r = keepCheckPromise({ before: B82, after: A82, codes: ["ESTIMATE_NO_TRIGGER:block", "TIMING_VOCAB_MISMATCH:block"], brainCheck: true });
  eq(r.reason, "kept"); eq(r.text, B82);
});
it("② 8739fa57: 名乗りの行の後ろに戻る（空行はそのまま）", () => {
  const r = keepCheckPromise({ before: B87, after: A87, codes: ["RULE_VIOLATION:warning"], brainCheck: true });
  eq(r.reason, "kept");
  eq(r.text.split("\n")[1], "お送り頂きました物件の募集状況確認させて頂きます！！確認出来次第ご連絡させて頂きます！！");
});
it("③ 5760594f: SENSITIVE_CASE の消しは戻す", () => {
  const r = keepCheckPromise({ before: B57, after: A57, codes: ["SENSITIVE_CASE:block", "MISSED_QUESTION:block", "FACT_DEFERRED_ANSWER:warning"], brainCheck: true });
  eq(r.reason, "kept"); eq(r.text, B57);
});
it("④ 110b3053: 内覧の受けの後に戻る", () => {
  const r = keepCheckPromise({ before: B11, after: A11, codes: ["RULE_VIOLATION:warning"], brainCheck: true });
  eq(r.reason, "kept"); eq(r.text, B11);
});
it("AIX_BOUNDARY_PROMISE（3ec3e8a4 の形）も戻す・続けて消えた2行は元の順", () => {
  const b = "かしこまりました！！\n駐車場の空き状況と内覧可否も合わせて募集状況確認させて頂きます！！\n明日確認させて頂き、確認出来次第ご連絡させて頂きます！！\n何卒よろしくお願い致します！！";
  const a = "かしこまりました！！\n何卒よろしくお願い致します！！";
  const r = keepCheckPromise({ before: b, after: a, codes: ["AIX_BOUNDARY_PROMISE:warning"], brainCheck: true });
  eq(r.text, b);
});

console.log("keepCheckPromise（戻さない）");
it("ブレインが確認の約束を決めていない番は戻さない", () => {
  eq(keepCheckPromise({ before: B82, after: A82, codes: ["ESTIMATE_NO_TRIGGER:block"], brainCheck: false }).reason, "no_brain_check");
});
it("引き金が5つに無い（MISSED_QUESTION だけ）は戻さない", () => {
  eq(keepCheckPromise({ before: B57, after: A57, codes: ["MISSED_QUESTION:block"], brainCheck: true }).reason, "no_trigger");
});
it("提案禁止の物件・物件の捏造が一緒にある時は戻さない（2cc8695b・a8c55dde の形）", () => {
  const b = "はい！！\nお送り頂きましたメゾン〇〇 202号室の募集状況とお取り扱いの可否を確認させて頂きます！！";
  const a = "はい！！";
  eq(keepCheckPromise({ before: b, after: a, codes: ["RULE_VIOLATION:warning", "FABRICATED_PROPERTY:block"], brainCheck: true }).reason, "never_code");
  eq(keepCheckPromise({ before: b, after: a, codes: ["RULE_VIOLATION:warning", "NG_PROPERTY_MENTION:block"], brainCheck: true }).reason, "never_code");
});
it("82c4d3e8 の実際の番は前の点検に FABRICATED_PROPERTY（どの文か記録が無い）があったので戻さない（誤って戻さない側）", () => {
  eq(keepCheckPromise({ before: B82, after: A82, codes: ["EXCLAMATION_OVERUSE:warning", "ESTIMATE_NO_TRIGGER:block", "TIMING_VOCAB_MISMATCH:block", "FABRICATED_PROPERTY:block"], brainCheck: true }).reason, "never_code");
});
it("同じ見積の約束の繰り返し（ESTIMATE_REPEAT_PROMISE・4bd00c61 の形）は戻さない", () => {
  const b = "かしこまりました！！\n確認出来次第、最大限割引させていただいた御見積書を作成しPDFでお送りさせて頂きます！！";
  eq(keepCheckPromise({ before: b, after: "かしこまりました！！", codes: ["ESTIMATE_REPEAT_PROMISE:block", "RULE_VIOLATION:warning"], brainCheck: true }).reason, "never_code");
});
it("直した後にもう確認の約束があれば二重にしない", () => {
  const a = "はい！！\n管理会社に確認させて頂きます！！";
  eq(keepCheckPromise({ before: B57, after: a, codes: ["SENSITIVE_CASE:block"], brainCheck: true }).reason, "after_has_check");
});
it("消えたのが確認の約束でなければ何もしない", () => {
  const b = "はい！！\n審査面も全力でサポートさせて頂きます！！\n何卒よろしくお願い致します！！";
  const a = "はい！！\n何卒よろしくお願い致します！！";
  eq(keepCheckPromise({ before: b, after: a, codes: ["TIMING_VOCAB_MISMATCH:block"], brainCheck: true }).reason, "none_removed");
});

console.log("isCheckPromiseSentence");
it("約束の形だけ・結果の言い切りと金額は違う", () => {
  eq(isCheckPromiseSentence("お送り頂きました3件、募集状況確認させて頂きます！！"), true);
  eq(isCheckPromiseSentence("確認させて頂きましたが現在募集されていないお部屋となっております！！"), false);
  eq(isCheckPromiseSentence("確認致しましたところ家賃は8万円となります"), false);
  eq(isCheckPromiseSentence("お部屋をピックアップしてお送りさせて頂きます！！"), false);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
