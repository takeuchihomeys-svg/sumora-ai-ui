// app/lib/__tests__/reply-hint-note.test.ts — ✨ 指定生成モードの欄（REPLY_HINT_RESPECT_SAID・effba46a 22003）
import assert from "node:assert/strict";
import { buildReplyHintNote, rewriteHintForSaid, replyHintRespectSaidOn } from "../reply-hint-note";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };
// 画面（page.tsx）の ✨「ピックアップ（約束）」のヒントそのまま
const PICKUP_HINT = "【物件ピックアップ約束文】会話を読み取り、物件をピックアップして送る旨の短い約束メッセージを生成する。必須:「物件ピックアップ出来ましたらお送りさせて頂きます！！」を軸に、会話から重要なポイント（エリア・条件変更・お客様の気持ちなど）があれば自然に1〜2文追加する。合計5行以内・シンプルに。余分な挨拶・長い説明は不要";
const LEGACY = (h: string) => `\n\n【🔴✨ 指定生成モード（通常の生成ルールをすべて上書き）】
以下の指定内容のみに従い返信を生成すること。フェーズ別の行動パターン・物件送る・ピックアップ・長い説明は一切不要。
【長さ制限（絶対）】2〜3行に収めること。物件詳細・費用・比較・勧誘を書いてはいけない。
【文脈制限（絶対）】過去の会話にある家賃・号室・費用などの数値は今回のメッセージと直接関係ない限り一切使わない。
【本質】お客様のメッセージを一言で受け止め → 指定通りのアクションを宣言 → 完結させる（3ステップのみ）。
指定内容: ${h}`;

t("既定 off", () => { assert.equal(replyHintRespectSaidOn({}), false); assert.equal(replyHintRespectSaidOn({ REPLY_HINT_RESPECT_SAID: "on" }), true); });
t("off は今までと1字も違わない", () => { assert.equal(buildReplyHintNote(PICKUP_HINT), LEGACY(PICKUP_HINT)); assert.equal(buildReplyHintNote("x", { respectSaid: false }), LEGACY("x")); });
t("ヒントが空・テンプレの時は空", () => { assert.equal(buildReplyHintNote(""), ""); assert.equal(buildReplyHintNote("x", { templateNote: "t", respectSaid: true }), ""); });
t("on: 上書きは形と行動だけ・もう言った事は上書きしない", () => {
  const n = buildReplyHintNote(PICKUP_HINT, { respectSaid: true });
  assert.doesNotMatch(n, /通常の生成ルールをすべて上書き/);
  assert.match(n, /もう言った事」と安全の線は上書きしない/);
  assert.match(n, /【もう言った事（絶対）】こちらが直前までに送った条件・エリア・約束は言い直さない/);
});
t("on: こだまの開口にしない（引用・〜なのですね）", () => {
  const n = buildReplyHintNote(PICKUP_HINT, { respectSaid: true });
  assert.doesNotMatch(n, /お客様のメッセージを一言で受け止め/);
  assert.match(n, /「はい😊！！」/);
  assert.match(n, /「」で引用したり「〜とのことで」「〜なのですね」と言い直したりしない/);
});
t("on: 約束文の「1〜2文追加」を新しく変わった事だけに読み替える", () => {
  const h = rewriteHintForSaid(PICKUP_HINT);
  assert.doesNotMatch(h, /1〜2文追加/);
  assert.match(h, /新しく変わった条件・今のお気持ちがあれば1文だけ/);
  assert.match(h, /必須:「物件ピックアップ出来ましたらお送りさせて頂きます！！」/);
  assert.match(buildReplyHintNote(PICKUP_HINT, { respectSaid: true }), /指定内容: 【物件ピックアップ約束文】.*1文だけ添える/);
});
t("on: 他のヒントはそのまま渡す", () => {
  const h = "【キーワード必須指示】「急ぎ」のテーマで返信を作ること。";
  assert.equal(rewriteHintForSaid(h), h);
  assert.match(buildReplyHintNote(h, { respectSaid: true }), /指定内容: 【キーワード必須指示】「急ぎ」/);
});

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
