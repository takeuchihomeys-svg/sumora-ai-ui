// 2026-12-02 夜 作業員A: 初回の物件ピックアップの道にエリアの指定なしの聞き直しをつなぐ（first-contact-area-wire・q481）の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { firstContactPickupAreaAsk, firstContactAreaAskOn, AREA_ASK_DIRECTION, AREA_ASK_AVOID } from "../first-contact-area-wire";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const ON = { FIRST_CONTACT_AREA_ASK: "on" };
const form = (area: string) => `（ご希望のお部屋探しご条件）\n①【ご入居の時期】⇒1月\n②【ご希望の家賃（◯万円〜◯万円）】7万円\n③【希望の広さ・間取り】⇒1K\n⑤【ご希望のエリア・駅名】⇒${area}\n⑥【ご希望の駅徒歩分数】⇒10分`;
const msgs = (area: string) => [{ sender: "customer", text: form(area) }];

t("off は今まで通り（物件の道のまま）", () => firstContactPickupAreaAsk("property_send", { formSent: true, messagesNewestFirst: msgs("駅チカであれば問わない") }, undefined, {}) === "property_send" && !firstContactAreaAskOn({}));
t("on: エリアの指定なしは道を出さず・返信の方向は聞き直し・避ける話題・印", () => {
  const parsed: Record<string, unknown> = { reply_direction: "ピックアップの約束", avoid_topics: [] };
  const m: Record<string, number> = {};
  const r = firstContactPickupAreaAsk("property_send", { formSent: true, messagesNewestFirst: msgs("駅チカであれば問わない"), parsed }, m, ON);
  return r === null && parsed.reply_direction === AREA_ASK_DIRECTION && (parsed.avoid_topics as string[]).includes(AREA_ASK_AVOID) && m.first_contact_area_ask === 1;
});
t("on: 具体的なエリアは今まで通り", () => firstContactPickupAreaAsk("property_send", { formSent: true, messagesNewestFirst: msgs("難波周辺") }, undefined, ON) === "property_send");
t("on: 物件の道でない（募集状況の確認）は触らない", () => firstContactPickupAreaAsk("property_check_result", { formSent: true, messagesNewestFirst: msgs("駅チカであれば問わない") }, undefined, ON) === "property_check_result");
t("on: 道が無ければ null のまま", () => firstContactPickupAreaAsk(null, { formSent: true, messagesNewestFirst: msgs("駅チカであれば問わない") }, undefined, ON) === null);
t("on: フォームが無い初回は触らない", () => firstContactPickupAreaAsk("property_send", { formSent: false, messagesNewestFirst: msgs("駅チカであれば問わない") }, undefined, ON) === "property_send");
const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
t("配線: brain-core は今までの値を部品に通すだけ（1行）", () => core.includes("firstContactPickup = firstContactPickupAreaAsk(resolveFirstContactPickup({ finalAix, custSentConditionForm,") && core.includes("{ formSent: custSentConditionForm, messagesNewestFirst: typedMessages, known: pc, parsed }, markSink)"));

console.log(`first-contact-area-wire: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
