// app/lib/first-contact-area-ask.ts（純関数・DB/LLM 依存なし）
// 初回にフォームが来た番で、エリアが「指定なし」の時は物件ピックアップの約束にせず、エリアを聞き直す返信にする。
//
// 2026-12-02 夜 作業員D（試験 d-tiers-keep-1202-night の q481・A と分担: D が部品、A がスイッチ FIRST_CONTACT_AREA_ASK と brain-core の1行）:
//   q481 は初回の条件フォームで ⑤エリアが「駅チカであれば問わない」。pickup_ready=false（PICKUP_AREA_UNSPECIFIED で効いている）なのに、
//   初回のガード（guard:first_contact）の resolveFirstContactPickup がフォーム受領＝property_send を返し 2段:pickup になった。
//   この道は pickupConditionsReady を見ない。LLM 自体は返信を選んだが、文はピックアップの約束だけでエリアの聞き直しが抜けた。
//   竹内さんの決め 12/02 昼: エリアの指定が無い言い方＝要確認（聞き直す）。
//
// 【決まり】
//   - フォームが来ていない初回は何もしない（今までの道のまま）。
//   - エリアが指定なし＝フォームの⑤（または登録の希望エリア）が AREA_NONE_RE に当たる、
//     または pickupConditionsReady の missing にエリアがある（エリアの語がどこにも無い）。
//   - その時だけ skipPickup=true と、返信の方向の材料の1行（エリアを聞き直す）を返す。
import { analyzeSumoraForm } from "./condition-format";
import { areaUnspecified } from "./condition-tiers";
import { pickupConditionsReady, type HearingKnown } from "./hearing-form";

export type FirstContactAreaAsk = { skipPickup: boolean; line: string; why?: "area_none" | "area_missing" };

export const FIRST_CONTACT_AREA_ASK_LINE =
  "【初回のエリアの聞き直し】ご希望のエリアが「指定なし（駅チカなら問わない等）」で、探す場所が決まらない。物件をピックアップする約束はせず、ほかのご条件を受け止めた上で、通勤・通学先や住みたい辺り（沿線・区・最寄りにしたい駅）を一言で聞き直す返信にする（竹内さんの決め 12/02: エリアの指定なし＝聞き直す）";

/** フォームの⑤エリアの答え（無ければ null） */
export function formAreaOf(texts: ReadonlyArray<string>): string | null {
  for (const t of texts) {
    const a = analyzeSumoraForm(t) as { values?: Record<string, string> };
    const v = a?.values?.area;
    if (v && v.trim()) return v.trim();
  }
  return null;
}

export function firstContactAreaAsk(input: {
  formSent: boolean;
  /** お客様の初回の発言（新しい順でも古い順でもよい） */
  conditionTexts: ReadonlyArray<string>;
  known?: HearingKnown | null;
  env?: Record<string, string | undefined>;
}): FirstContactAreaAsk {
  const none: FirstContactAreaAsk = { skipPickup: false, line: "" };
  if (!input.formSent) return none;
  const formArea = formAreaOf(input.conditionTexts);
  const rowArea = input.known?.desired_area ?? null;
  // フォームの⑤があればそれを先に見る（登録の欄は LLM の要約で「駅チカ」等に書き換わっている事がある）
  const areaText = formArea ?? rowArea;
  if (areaText && areaUnspecified(areaText)) return { skipPickup: true, line: FIRST_CONTACT_AREA_ASK_LINE, why: "area_none" };
  if (!areaText) {
    const r = pickupConditionsReady(input.known ?? null, input.conditionTexts, input.env);
    if (r.missing.includes("area")) return { skipPickup: true, line: FIRST_CONTACT_AREA_ASK_LINE, why: "area_missing" };
  }
  return none;
}
