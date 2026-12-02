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

type Env = Record<string, string | undefined>;
export const firstContactAreaAskOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("FIRST_CONTACT_AREA_ASK", env, STAGE_OFF);

export const AREA_ASK_DIRECTION = "ご希望のエリア（駅・地域）をお伺いする（エリアの指定が無く探す場所が決まらないため）。物件をピックアップしてお送りする約束はしない";
export const AREA_ASK_AVOID = "物件ピックアップの約束（エリアが決まる前）";

export function firstContactPickupAreaAsk<P extends string | null>(
  pick: P,
  i: { formSent: boolean; messagesNewestFirst: ReadonlyArray<{ sender: string; text: string | null }>; known?: unknown; parsed?: unknown },
  marks?: Record<string, number>,
  env?: Env,
): P | null {
  if (!firstContactAreaAskOn(env) || !pick || !/^property_(?:send|recommendation|search)$/.test(String(pick))) return pick;
  try {
    const texts = i.messagesNewestFirst.filter((m) => m.sender === "customer").map((m) => m.text ?? "");
    const r = firstContactAreaAsk({ formSent: i.formSent, conditionTexts: texts, known: (i.known ?? null) as HearingKnown | null, env });
    if (!r.skipPickup) return pick;
    const pw = (i.parsed && typeof i.parsed === "object" ? i.parsed : null) as { reply_direction?: unknown; avoid_topics?: unknown } | null;
    if (pw) {
      pw.reply_direction = AREA_ASK_DIRECTION;
      const av = Array.isArray(pw.avoid_topics) ? (pw.avoid_topics as unknown[]).map(String) : [];
      if (!av.includes(AREA_ASK_AVOID)) pw.avoid_topics = [...av, AREA_ASK_AVOID];
    }
    if (marks) marks.first_contact_area_ask = 1;
    console.log(JSON.stringify({ tag: "brain:first-contact-area-ask", why: r.why ?? null, from: pick }));
    return null;
  } catch { return pick; }
}
