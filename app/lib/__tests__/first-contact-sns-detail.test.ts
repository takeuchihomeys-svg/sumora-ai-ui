// 実行: npx tsx app/lib/__tests__/first-contact-sns-detail.test.ts
// 2026-12-15 作業員W1: FIRST_CONTACT_SNS_DETAIL_CHECK（竹内さんの決め b13a287b・会話 58c6fcc5「難波の物件の詳細送って下さい。」→ AIX【物件確認した】・既定 off）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { firstContactSnsDetailOn, isFirstContactSnsDetailAsk, firstContactSnsDetailCheck, firstContactSnsDetailTwoStage, SNS_DETAIL_DIRECTION, SNS_DETAIL_AVOID, SNS_DETAIL_STEP } from "../first-contact-sns-detail";
import { isConditionFormMessage } from "../reply-context";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const ON = { FIRST_CONTACT_SNS_DETAIL_CHECK: "on" };
const REAL = "難波の物件の詳細送って下さい。"; // 58c6fcc5 12/10 の最初の通そのまま
const msgs = (...cust: string[]) => cust.map((text) => ({ sender: "customer", text }));

console.log("スイッチ");
t("既定 off", firstContactSnsDetailOn({}) === false);
t("=on で on", firstContactSnsDetailOn(ON) === true);
t("段階の名簿に既定 off で載っている", /\{ name: "FIRST_CONTACT_SNS_DETAIL_CHECK", defaultStage: \{ kind: "off" \} \}/.test(readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8")));

console.log("当てる形（初回・フォームなし・画像／URL なし）");
t("58c6fcc5「難波の物件の詳細送って下さい。」", isFirstContactSnsDetailAsk([REAL], false));
for (const s of ["この物件の詳細を教えてください", "TikTokで見た物件まだ空いてますか？", "インスタに載ってた部屋気になります", "動画の物件の詳細知りたいです", "詳細送ってください！"]) t(`当てる: ${s}`, isFirstContactSnsDetailAsk([s], false));

console.log("当てない形");
for (const s of ["難波で物件探してます", "1LDKで家賃10万以内の物件ありますか？", "お部屋探しをお願いしたいです", "初期費用安い物件ありますか", "よろしくお願いします"]) t(`当てない: ${s}`, !isFirstContactSnsDetailAsk([s], false));
t("条件フォームが来ている初回は当てない（今の道＝物件ピックアップ）", !isFirstContactSnsDetailAsk([REAL], true));
t("画像／URL の指名は今の道に任せる（resolveFirstContactPickup の property_nomination）", !isFirstContactSnsDetailAsk(["[画像] 【物件の画面（ポータル）】 …", REAL], false) && !isFirstContactSnsDetailAsk(["https://www.tiktok.com/@x/video/1 この物件の詳細を教えてください"], false));
t("本物のフォームは isConditionFormMessage で読めている（呼ぶ側の formSent）", isConditionFormMessage("①【ご入居の時期】⇒2月 ②【ご希望の家賃】⇒8万 ⑤【ご希望のエリア・駅名】⇒難波"));

console.log("初回の一手（off は同じ値・on で【物件確認した】と材料の向き）");
const parsedOf = () => ({ reply_direction: "お客様の今の発言に先に一言で応え、物件のご紹介が要る時だけ…ピックアップしてお送りする約束", avoid_topics: ["申込の催促"], key_topics: ["難波エリアで物件をピックアップしてお送りする約束"], next_steps: ["Step1: 難波で物件をピックアップしてお送りする"], turn_contract: { asks: [{ about: "search_condition", route: "promise", answer: "地域でピックアップしてお送りする", aix: "property_send" }] } });
{
  const p = parsedOf(); const marks: Record<string, number> = {};
  t("off: 今の値（null）のまま・材料も触らない", firstContactSnsDetailCheck(null, { formSent: false, messagesNewestFirst: msgs(REAL), parsed: p }, marks, {}) === null && p.reply_direction === parsedOf().reply_direction && !marks.first_contact_sns_detail);
}
{
  const p = parsedOf(); const marks: Record<string, number> = {};
  const r = firstContactSnsDetailCheck(null, { formSent: false, messagesNewestFirst: msgs(REAL), parsed: p }, marks, ON);
  t("on: 58c6fcc5 → property_check_result", r === "property_check_result");
  t("on: 返信の方向を【物件確認した】へ・避ける話題に物件番号／ピックアップの約束", p.reply_direction === SNS_DETAIL_DIRECTION && (p.avoid_topics as string[]).includes(SNS_DETAIL_AVOID));
  t("on: key_topics・next_steps のピックアップの約束を替える", (p.key_topics as string[])[0] === SNS_DETAIL_STEP && !(p.key_topics as string[]).some((x) => /ピックアップしてお送り/.test(x)) && !(p.next_steps as string[]).some((x) => /ピックアップしてお送り/.test(x)));
  t("on: 本質の依頼（turn_contract）もピックアップの約束から AIX【物件確認した】へ", (p.turn_contract as { asks: Array<{ route: string; aix: string }> }).asks[0].route === "aix" && (p.turn_contract as { asks: Array<{ aix: string }> }).asks[0].aix === "property_check_result");
  t("on: 印 first_contact_sns_detail", marks.first_contact_sns_detail === 1);
}
t("on: LLM がピックアップ（property_send）でも【物件確認した】へ", firstContactSnsDetailCheck("property_send", { formSent: false, messagesNewestFirst: msgs(REAL) }, undefined, ON) === "property_check_result");
t("on: 当てない文は今の値のまま", firstContactSnsDetailCheck("property_send", { formSent: false, messagesNewestFirst: msgs("難波で物件探してます") }, undefined, ON) === "property_send");
t("on: フォームありは今の値のまま", firstContactSnsDetailCheck("property_send", { formSent: true, messagesNewestFirst: msgs(REAL) }, undefined, ON) === "property_send");

console.log("ピックアップの2段");
const pickup = { kind: "pickup" };
t("off: 2段はそのまま", firstContactSnsDetailTwoStage(pickup, { isIncremental: false, messagesNewestFirst: msgs(REAL), isConditionForm: isConditionFormMessage }, undefined, {}) === pickup);
t("on: SNS の物件の詳細の初回はピックアップの2段を外す", firstContactSnsDetailTwoStage(pickup, { isIncremental: false, messagesNewestFirst: msgs(REAL), isConditionForm: isConditionFormMessage }, undefined, ON) === null);
t("on: スタッフがもう話した会話は触らない", firstContactSnsDetailTwoStage(pickup, { isIncremental: false, messagesNewestFirst: [{ sender: "customer", text: REAL }, { sender: "staff", text: "はじめまして！" }], isConditionForm: isConditionFormMessage }, undefined, ON) === pickup);
t("on: 差分の層・ピックアップでない2段は触らない", firstContactSnsDetailTwoStage(pickup, { isIncremental: true, messagesNewestFirst: msgs(REAL), isConditionForm: isConditionFormMessage }, undefined, ON) === pickup && firstContactSnsDetailTwoStage({ kind: "check" }, { isIncremental: false, messagesNewestFirst: msgs(REAL), isConditionForm: isConditionFormMessage }, undefined, ON)?.kind === "check");

console.log("つなぎ（brain-core は行を足さず既存の行で通す）");
const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
t("初回の一手を firstContactSnsDetailCheck に通す", /firstContactPickup = firstContactSnsDetailCheck\(firstContactPickupAreaAsk\(resolveFirstContactPickup\(/.test(bc));
t("2段を firstContactSnsDetailTwoStage に通す", /twoStage = firstContactSnsDetailTwoStage\(firstContactTwoStageAreaAsk\(twoStageRes\.verdict/.test(bc));
t("読み込みは既存の first-contact-area-wire の行から", /import \{ firstContactPickupAreaAsk, firstContactTwoStageAreaAsk, firstContactSnsDetailCheck, firstContactSnsDetailTwoStage \} from "@\/app\/lib\/first-contact-area-wire";/.test(bc));

console.log(`first-contact-sns-detail: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
