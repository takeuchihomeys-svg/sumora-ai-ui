// 2026-12-02 夜 作業員A: 初回の物件ピックアップの道にエリアの指定なしの聞き直しをつなぐ（first-contact-area-wire・q481）の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { firstContactPickupAreaAsk, firstContactAreaAskOn, AREA_ASK_DIRECTION, AREA_ASK_AVOID, alignAreaAskList, firstContactTwoStageAreaAsk } from "../first-contact-area-wire";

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
// 2026-12-03 試験 a-fcarea-1203（q481）の答案の形: 方向だけ替えても key_topics・next_steps・turn_contract に約束が残った
t("on: key_topics・next_steps・turn_contract の約束もエリアを聞く形にそろえる", () => {
  const parsed: Record<string, unknown> = {
    reply_direction: "x", avoid_topics: [],
    key_topics: ["初回挨拶と担当者名乗り", "駅チカ・9万円以内・設備条件の確認", "ピックアップしてお送りする約束"],
    next_steps: ["Step1（今すぐ）: 初回挨拶＋条件の希望を確認し、ピックアップしてお送りする約束を返信する", "Step2: AIXボタン条件ヒアリングを押してフォームを送る"],
    turn_contract: { asks: [{ quote: "…", kind: "request", route: "promise", answer: "駅チカ15分以内・9万円以内で全力ピックアップしてお送りさせて頂きます", aix: "condition_hearing", about: "search_condition" }] },
  };
  firstContactPickupAreaAsk("property_send", { formSent: true, messagesNewestFirst: msgs("駅チカであれば問わない"), parsed }, undefined, ON);
  const kt = parsed.key_topics as string[], ns = parsed.next_steps as string[], a = (parsed.turn_contract as { asks: Array<Record<string, unknown>> }).asks[0];
  return !kt.some((x) => /ピックアップしてお送り/.test(x)) && kt.includes("ご希望のエリア（駅・地域）をお伺いする") && kt.includes("初回挨拶と担当者名乗り")
    && !ns.some((x) => /ピックアップしてお送りする約束を返信/.test(x)) && ns.some((x) => x.includes("エリア"))
    && a.route === "reply" && a.answer === "ご希望のエリア（駅・地域）をお伺いする" && a.aix === null;
});
t("on: next_steps の AIX【条件ヒアリング】を押す項目も返信でエリアを聞く形に（a-fcarea-1203-b の q481 の答案の形）", () => {
  const parsed: Record<string, unknown> = { next_steps: ["条件の不足（エリア）をAIX【条件ヒアリング】で聞く", "AIXボタン条件ヒアリングを押す", "初回の挨拶をする"] };
  firstContactPickupAreaAsk("property_send", { formSent: true, messagesNewestFirst: msgs("駅チカであれば問わない"), parsed }, undefined, ON);
  const ns = parsed.next_steps as string[];
  return !ns.some((x) => /条件ヒアリング/.test(x)) && ns.filter((x) => x.includes("エリア（駅・地域）をお伺いする")).length === 1 && ns.includes("初回の挨拶をする");
});
t("key_topics では AIX の語は替えない（次の一手の一覧だけ）", () => JSON.stringify(alignAreaAskList(["条件ヒアリングの内容"], "X")) === JSON.stringify(["X", "条件ヒアリングの内容"]));
t("on: 約束でない依頼（質問への返信）は触らない", () => {
  const parsed: Record<string, unknown> = { turn_contract: { asks: [{ route: "reply", about: "question", answer: "審査は…" }] } };
  firstContactPickupAreaAsk("property_send", { formSent: true, messagesNewestFirst: msgs("駅チカであれば問わない"), parsed }, undefined, ON);
  return (parsed.turn_contract as { asks: Array<Record<string, unknown>> }).asks[0].answer === "審査は…";
});
t("on: 入居が先の番は効かない（竹内さんの決め 12/03 昼・時期の説明だけ・避ける話題も足さない）", () => {
  const parsed: Record<string, unknown> = { reply_direction: "2月14日頃に改めてピックアップしてお送りする", avoid_topics: [] };
  const m: Record<string, number> = {};
  const r = firstContactPickupAreaAsk("property_send", { formSent: true, messagesNewestFirst: msgs("駅チカであれば問わない"), parsed, farMoveIn: true }, m, ON);
  return r === "property_send" && parsed.reply_direction === "2月14日頃に改めてピックアップしてお送りする" && (parsed.avoid_topics as string[]).length === 0 && !("first_contact_area_ask" in m);
});
// 2026-12-03 Claude の確かめ（q481 が 2段:pickup）: ブレインの2段も外す
const isForm = (s: string) => /ご希望のお部屋探しご条件/.test(s);
const PICK = { kind: "pickup", direction: "x" };
t("2段: off は今まで通り", () => firstContactTwoStageAreaAsk(PICK, { isIncremental: false, messagesNewestFirst: msgs("駅チカであれば問わない"), isConditionForm: isForm }, undefined, {}) === PICK);
t("2段: on・初回・フォーム・エリアの指定なしはピックアップの2段を外す・印", () => { const m: Record<string, number> = {}; return firstContactTwoStageAreaAsk(PICK, { isIncremental: false, messagesNewestFirst: msgs("駅チカであれば問わない"), isConditionForm: isForm }, m, ON) === null && m.first_contact_area_ask_two_stage === 1; });
t("2段: 入居が先・差分の層・スタッフが話した・具体的なエリア・ピックアップでない2段は外さない", () => {
  const base = { isIncremental: false, messagesNewestFirst: msgs("駅チカであれば問わない"), isConditionForm: isForm };
  return firstContactTwoStageAreaAsk(PICK, { ...base, farMoveIn: true }, undefined, ON) === PICK
    && firstContactTwoStageAreaAsk(PICK, { ...base, isIncremental: true }, undefined, ON) === PICK
    && firstContactTwoStageAreaAsk(PICK, { ...base, messagesNewestFirst: [...msgs("駅チカであれば問わない"), { sender: "staff", text: "はじめまして" }] }, undefined, ON) === PICK
    && firstContactTwoStageAreaAsk(PICK, { ...base, messagesNewestFirst: msgs("難波周辺") }, undefined, ON) === PICK
    && firstContactTwoStageAreaAsk({ kind: "check" }, base, undefined, ON)?.kind === "check";
});
const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
t("配線: 2段が決まる所で今の値を部品に通すだけ", () => /* 2026-12-15 作業員W1: 外側に firstContactSnsDetailTwoStage（FIRST_CONTACT_SNS_DETAIL_CHECK）が包む */ /twoStage = (?:firstContactSnsDetailTwoStage\()?firstContactTwoStageAreaAsk\(twoStageRes\.verdict,/.test(core) && core.includes("firstContactTwoStageAreaAsk(twoStageRes.verdict, { isIncremental, messagesNewestFirst: typedMessages, known: pc, farMoveIn: !!farMoveInEarly, isConditionForm: isConditionFormMessage }, markSink)"));
t("配線: brain-core は今までの値を部品に通すだけ（1行）", () => /* 2026-12-15 作業員W1: 外側に firstContactSnsDetailCheck が包む */ /firstContactPickup = (?:firstContactSnsDetailCheck\()?firstContactPickupAreaAsk\(resolveFirstContactPickup\(\{ finalAix, custSentConditionForm,/.test(core) && core.includes("{ formSent: custSentConditionForm, messagesNewestFirst: typedMessages, known: pc, parsed, farMoveIn: !!farMoveInEarly }, markSink)"));

console.log(`first-contact-area-wire: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
