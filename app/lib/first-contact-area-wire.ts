// app/lib/first-contact-area-wire.ts — 初回の物件ピックアップの道（guard:first_contact）に、エリアの指定なしの聞き直し（D の firstContactAreaAsk）をつなぐ部品
//
// 2026-12-02 夜 作業員A（q481・D の見つけ・統括役の頼み・FIRST_CONTACT_AREA_ASK 既定 off）:
//   初回にフォームが来ている（custSentConditionForm）と、resolveFirstContactPickup が property_send を返し物件ピックアップの道になる。
//   この道は条件の揃い（pickupConditionsReady）を見ていないので、「駅チカであれば問わない」等のエリアの指定なしでも探す約束になっていた
//   （竹内さんの決め⑨: エリアの指定なし＝聞き直す）。LLM 自身は返信を選んでいたが、文はピックアップの約束だけで聞き直しが抜けた。
//   直し: エリアが指定なし（firstContactAreaAsk.skipPickup）の時は、初回の物件の道を出さず（null）、返信の方向をエリアの聞き直しにする（ピックアップの約束は避ける）。
//   brain-core は今までの値（resolveFirstContactPickup の答え）をこの関数に通すだけ＝ off の時は今までと同じ値。印 first_contact_area_ask。
import { firstContactAreaAsk } from "./first-contact-area-ask";
import type { HearingKnown } from "./hearing-form";
import { stagedOn, STAGE_OFF } from "./switch-stage";
export { firstContactSnsDetailCheck, firstContactSnsDetailTwoStage } from "./first-contact-sns-detail"; // 2026-12-15 作業員W1（FIRST_CONTACT_SNS_DETAIL_CHECK・既定 off・brain-core の読み込みの行を増やさないためここから出す）

type Env = Record<string, string | undefined>;
export const firstContactAreaAskOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("FIRST_CONTACT_AREA_ASK", env, STAGE_OFF);

export const AREA_ASK_DIRECTION = "ご希望のエリア（駅・地域）をお伺いする（エリアの指定が無く探す場所が決まらないため）。物件をピックアップしてお送りする約束はしない";
export const AREA_ASK_AVOID = "物件ピックアップの約束（エリアが決まる前）";

export const AREA_ASK_TOPIC = "ご希望のエリア（駅・地域）をお伺いする";
export const AREA_ASK_STEP = "Step（今すぐ）: ご希望のエリア（駅・地域）をお伺いする返信（物件をピックアップしてお送りする約束はエリアが決まってから）";
const PICKUP_PROMISE_RE = /ピックアップ(?:して|し)?(?:お送り|送)|ピックアップの約束|お探しして(?:お送り|送)/;
/** 一覧（key_topics・next_steps）のピックアップの約束の項目を、エリアを聞く項目に替える（無ければ先頭に足す・同じ物は1つ） */
/** 2026-12-03 試験 a-fcarea-1203-b（q481）: 道は返信なのに next_steps に「AIX【条件ヒアリング】で聞く」「AIX ボタン条件ヒアリングを押す」が残った＝次の一手の一覧では AIX を押す項目も返信でエリアを聞く項目にそろえる */
const AIX_STEP_RE = /条件ヒアリング|AIX\s*(?:ボタン|【)/;
export function alignAreaAskList(v: unknown, repl: string, alsoAix = false): unknown {
  if (!Array.isArray(v)) return v;
  const out = (v as unknown[]).map((x) => (typeof x === "string" && (PICKUP_PROMISE_RE.test(x) || (alsoAix && AIX_STEP_RE.test(x))) ? repl : x));
  if (!out.includes(repl)) out.unshift(repl);
  return out.filter((x, i) => typeof x !== "string" || out.indexOf(x) === i);
}
/** turn_contract の探す条件の依頼（約束の道）を、返信でエリアを聞く形にする */
export function alignAreaAskContract(tc: unknown): unknown {
  const c = tc && typeof tc === "object" ? (tc as { asks?: unknown }) : null;
  if (!c || !Array.isArray(c.asks)) return tc;
  return { ...c, asks: (c.asks as Array<Record<string, unknown>>).map((a) => (a && (a.about === "search_condition" || PICKUP_PROMISE_RE.test(String(a.answer ?? ""))) && a.route === "promise"
    ? { ...a, route: "reply", answer: AREA_ASK_TOPIC, aix: null }
    : a)) };
}

/**
 * 2026-12-03 作業員A（Claude の確かめ final-claude-fcarea-1203: q481 が ✕ 2段:pickup）:
 *   Claude のブレインは、初回の守り（guard:first_contact）より前に、自分の出力から2段（ピックアップの約束）を作っていた（brain:two-stage src=llm kind=pickup）。
 *   守りは初回の物件の道を消したが、2段は残った＝エリアの指定なしなのに約束の返信になった（DeepSeek の試験では2段が出ず通っていた）。
 *   直し: 2段が決まった所で、初回（スタッフの文がまだ無い・差分の層でない）・フォームあり・エリアの指定なし・入居が先でない時は、ピックアップの2段を外す（返信の方向は後の守りでエリアを聞く形になる）。
 *   brain-core は今の値（twoStageRes.verdict）をこの関数に通すだけ。印 first_contact_area_ask_two_stage
 */
export function firstContactTwoStageAreaAsk<V extends { kind?: string } | null>(
  verdict: V,
  i: { isIncremental: boolean; messagesNewestFirst: ReadonlyArray<{ sender: string; text: string | null }>; known?: unknown; farMoveIn?: boolean; isConditionForm: (text: string) => boolean },
  marks?: Record<string, number>,
  env?: Env,
): V | null {
  if (!firstContactAreaAskOn(env) || !verdict || verdict.kind !== "pickup" || i.isIncremental || i.farMoveIn) return verdict;
  try {
    const staffSpoke = i.messagesNewestFirst.some((m) => m.sender === "staff" && !!m.text && m.text !== "[画像]" && m.text !== "[動画]");
    if (staffSpoke) return verdict;
    const cust = i.messagesNewestFirst.filter((m) => m.sender === "customer").map((m) => m.text ?? "");
    const formSent = cust.some((t) => i.isConditionForm(t));
    const r = firstContactAreaAsk({ formSent, conditionTexts: cust, known: (i.known ?? null) as HearingKnown | null, env });
    if (!r.skipPickup) return verdict;
    if (marks) marks.first_contact_area_ask_two_stage = 1;
    console.log(JSON.stringify({ tag: "brain:first-contact-area-ask-two-stage", why: r.why ?? null }));
    return null;
  } catch { return verdict; }
}

export function firstContactPickupAreaAsk<P extends string | null>(
  pick: P,
  i: { formSent: boolean; messagesNewestFirst: ReadonlyArray<{ sender: string; text: string | null }>; known?: unknown; parsed?: unknown; farMoveIn?: boolean },
  marks?: Record<string, number>,
  env?: Env,
): P | null {
  if (!firstContactAreaAskOn(env) || !pick || !/^property_(?:send|recommendation|search)$/.test(String(pick))) return pick;
  // 2026-12-03 竹内さんの決め（昼・⑨と #737 の組み合わせ）: 入居が先（約110日より後）でエリアの指定が無い時は「時期の説明だけ」（〇月頃に改めてピックアップしてお送りする）。
  //   エリアはその時に聞く＝入居が先の番ではここは効かない（返信の方向も避ける話題も触らない＝食い違いを作らない）
  if (i.farMoveIn) return pick;
  try {
    const texts = i.messagesNewestFirst.filter((m) => m.sender === "customer").map((m) => m.text ?? "");
    const r = firstContactAreaAsk({ formSent: i.formSent, conditionTexts: texts, known: (i.known ?? null) as HearingKnown | null, env });
    if (!r.skipPickup) return pick;
    const pw = (i.parsed && typeof i.parsed === "object" ? i.parsed : null) as { reply_direction?: unknown; avoid_topics?: unknown; key_topics?: unknown; next_steps?: unknown; turn_contract?: unknown } | null;
    if (pw) {
      pw.reply_direction = AREA_ASK_DIRECTION;
      const av = Array.isArray(pw.avoid_topics) ? (pw.avoid_topics as unknown[]).map(String) : [];
      if (!av.includes(AREA_ASK_AVOID)) pw.avoid_topics = [...av, AREA_ASK_AVOID];
      // 2026-12-03 試験 a-fcarea-1203（q481）: 方向だけ替えても key_topics・next_steps・turn_contract に「ピックアップしてお送りする約束」が残り、
      //   採点が「エリア聞き直しでなくピックアップ約束を指示」と読んだ＝返信を書く材料の3か所も同じ向き（エリアを聞く・約束しない）にそろえる
      pw.key_topics = alignAreaAskList(pw.key_topics, AREA_ASK_TOPIC);
      pw.next_steps = alignAreaAskList(pw.next_steps, AREA_ASK_STEP, true);
      pw.turn_contract = alignAreaAskContract(pw.turn_contract);
    }
    if (marks) marks.first_contact_area_ask = 1;
    console.log(JSON.stringify({ tag: "brain:first-contact-area-ask", why: r.why ?? null, from: pick }));
    return null;
  } catch { return pick; }
}
