// app/lib/first-contact-sns-detail.ts — 初回（SNS の投稿を見て来た最初の通）で「難波の物件の詳細送って」と物件の詳細を求められた番を、AIX【物件確認した】の道にする
//
// 2026-12-15 作業員W1（統括役の頼み・竹内さんの決め 12/15 b13a287b P1・会話 58c6fcc5）:
//   問い「SNS から来た最初の通で『難波の物件の詳細送って』と言われた時は？」→ 竹内さん「AIXの物件確認したからおくる」。
//   物件番号を聞く返信（実送信）にも、地域でピックアップする約束（今の AI）にもしない。
//   今のブレインがピックアップの約束になる道（コードで特定・本番 58c6fcc5 12/10 の判断の記録: decision_source=guard:first_contact・suggested_action=null・rdir=promise）:
//     ① 初回の守り（brain-core の guard:first_contact）が LLM の AIX を捨てる
//     ② resolveFirstContactPickup（first-contact-pickup.ts）は、物件の画像／URL の指名（scene の property_nomination）が無いと property_check_result にしない
//        → 文だけの「難波の物件の詳細送って」は null（AIX要対応なし）
//     ③ 返信の方向（parsed.reply_direction・rdir=promise）は LLM の「物件のご紹介…ピックアップしてお送り」のまま＝地域でピックアップする約束の下書き
//     （LLM が2段（kind=pickup）を作った番は firstContactTwoStageAreaAsk の後の twoStage もピックアップの約束になる）
//   直し（既定 off・FIRST_CONTACT_SNS_DETAIL_CHECK）: 初回・フォームなし・画像／URL なしで、お客様の文が「（地域の）物件の詳細を送って／教えて」
//     「投稿・動画の物件」の形の時だけ、初回の一手を property_check_result にし、返信の方向・避ける話題・次の一手・本質の依頼をピックアップの約束から外す。
//     ピックアップの2段も外す。brain-core は今の値をこの関数に通すだけ（行は増やさない・off は同じ値）。印 first_contact_sns_detail
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const firstContactSnsDetailOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("FIRST_CONTACT_SNS_DETAIL_CHECK", env, STAGE_OFF);

/**
 * 物件の詳細を求める形（初回の文だけ・NFKC）。
 *   ・「（難波の／その／この）物件の詳細（を）送って／教えて／知りたい／お願い」「詳細（を）送って」
 *   ・「（TikTok・インスタ・投稿・動画）の物件（の詳細・について・気になる）」
 * 条件で探す頼み（「難波で物件探してます」「1LDK の物件ありますか」）は当てない＝「詳細」か SNS の語が要る
 */
export const SNS_DETAIL_ASK_RE = /(?:物件|お?部屋|マンション)の詳細(?:を|が)?(?:送|教え|知り|お願い|下さ|ください|頂|いただ|ほし|欲し)|詳細(?:を)?(?:送って|お送り|教えて)|(?:TikTok|tiktok|ティックトック|インスタ|Instagram|instagram|投稿|動画|リール)(?:で|に)?(?:見た|載って(?:い|た)|出て(?:い|た)|紹介(?:され|して)(?:い|た)?)?[^。\n]{0,6}(?:物件|お?部屋)/;
const IMAGE_OR_URL_RE = /https?:\/\/|^\s*\[画像\]|^\s*\[動画\]/;

export function isFirstContactSnsDetailAsk(customerTextsNewestFirst: readonly string[], formSent: boolean): boolean {
  if (formSent) return false;
  const texts = customerTextsNewestFirst.map((t) => String(t ?? "").normalize("NFKC"));
  if (!texts.some((t) => t.trim())) return false;
  if (texts.some((t) => IMAGE_OR_URL_RE.test(t))) return false; // 画像・URL の指名は今の道（resolveFirstContactPickup の property_nomination）が受け持つ
  return texts.some((t) => SNS_DETAIL_ASK_RE.test(t));
}

export const SNS_DETAIL_DIRECTION = "SNS の投稿で見た物件の詳細を求められている。物件番号を聞いたり、地域で物件をピックアップしてお送りする約束はせず、AIX【物件確認した】で物件を確かめて詳細をお送りする（竹内さんの決め 12/15 b13a287b）";
export const SNS_DETAIL_AVOID = "物件番号を聞く・地域で物件をピックアップしてお送りする約束（SNS の物件の詳細の依頼）";
export const SNS_DETAIL_STEP = "Step（今すぐ）: AIX【物件確認した】で、お客様が SNS で見た物件を確かめて詳細をお送りする";
const PICKUP_PROMISE_RE = /ピックアップ(?:して|し)?(?:お送り|送)|ピックアップの約束|お探しして(?:お送り|送)|物件番号/;
function alignList(v: unknown, repl: string): unknown {
  if (!Array.isArray(v)) return v;
  const out = (v as unknown[]).map((x) => (typeof x === "string" && PICKUP_PROMISE_RE.test(x) ? repl : x));
  if (!out.includes(repl)) out.unshift(repl);
  return out.filter((x, i) => typeof x !== "string" || out.indexOf(x) === i);
}
function alignContract(tc: unknown): unknown {
  const c = tc && typeof tc === "object" ? (tc as { asks?: unknown }) : null;
  if (!c || !Array.isArray(c.asks)) return tc;
  return { ...c, asks: (c.asks as Array<Record<string, unknown>>).map((a) => (a && (a.about === "search_condition" || PICKUP_PROMISE_RE.test(String(a.answer ?? "")))
    ? { ...a, route: "aix", answer: SNS_DETAIL_STEP, aix: "property_check_result" }
    : a)) };
}

/** 初回の一手（resolveFirstContactPickup → firstContactPickupAreaAsk の答え）を通す。当たれば property_check_result・材料の向きもそろえる */
export function firstContactSnsDetailCheck<P extends string | null>(
  pick: P,
  i: { formSent: boolean; messagesNewestFirst: ReadonlyArray<{ sender: string; text: string | null }>; parsed?: unknown },
  marks?: Record<string, number>,
  env?: Env,
): P | "property_check_result" {
  if (!firstContactSnsDetailOn(env) || pick === "property_check_result") return pick;
  try {
    const cust = i.messagesNewestFirst.filter((m) => m.sender === "customer").map((m) => m.text ?? "");
    if (!isFirstContactSnsDetailAsk(cust, i.formSent)) return pick;
    const pw = (i.parsed && typeof i.parsed === "object" ? i.parsed : null) as { reply_direction?: unknown; avoid_topics?: unknown; key_topics?: unknown; next_steps?: unknown; turn_contract?: unknown } | null;
    if (pw) {
      pw.reply_direction = SNS_DETAIL_DIRECTION;
      const av = Array.isArray(pw.avoid_topics) ? (pw.avoid_topics as unknown[]).map(String) : [];
      if (!av.includes(SNS_DETAIL_AVOID)) pw.avoid_topics = [...av, SNS_DETAIL_AVOID];
      pw.key_topics = alignList(pw.key_topics, SNS_DETAIL_STEP);
      pw.next_steps = alignList(pw.next_steps, SNS_DETAIL_STEP);
      pw.turn_contract = alignContract(pw.turn_contract);
    }
    if (marks) marks.first_contact_sns_detail = 1;
    console.log(JSON.stringify({ tag: "brain:first-contact-sns-detail", from: pick }));
    return "property_check_result";
  } catch { return pick; }
}

/** LLM が作ったピックアップの2段（kind=pickup）を、SNS の物件の詳細の依頼の初回では外す（firstContactTwoStageAreaAsk の答えを通す） */
export function firstContactSnsDetailTwoStage<V extends { kind?: string } | null>(
  verdict: V,
  i: { isIncremental: boolean; messagesNewestFirst: ReadonlyArray<{ sender: string; text: string | null }>; isConditionForm: (text: string) => boolean },
  marks?: Record<string, number>,
  env?: Env,
): V | null {
  if (!firstContactSnsDetailOn(env) || !verdict || verdict.kind !== "pickup" || i.isIncremental) return verdict;
  try {
    if (i.messagesNewestFirst.some((m) => m.sender === "staff" && !!m.text && m.text !== "[画像]" && m.text !== "[動画]")) return verdict;
    const cust = i.messagesNewestFirst.filter((m) => m.sender === "customer").map((m) => m.text ?? "");
    if (!isFirstContactSnsDetailAsk(cust, cust.some((t) => i.isConditionForm(t)))) return verdict;
    if (marks) marks.first_contact_sns_detail_two_stage = 1;
    console.log(JSON.stringify({ tag: "brain:first-contact-sns-detail-two-stage" }));
    return null;
  } catch { return verdict; }
}
