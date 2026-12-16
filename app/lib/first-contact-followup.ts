// app/lib/first-contact-followup.ts
// 初回（真の初回・guard:first_contact）の「挨拶の返信 → AIX をセット」をつなぐ純関数（2026-12-16 作業員W4）。
//
// 竹内さんの決め（KB【決定】P1・2026-12-16）:
//   「初めての連絡で物件の画像や URL が届いた時は まずいつも通り挨拶で返信 → そのあと AIX（物件確認した＋条件ヒアリング等）をセット」
//   「返信したあとAIXセットするってところ弱い気がするのでここちからいれる」「まずは挨拶の返信をちゃんといれる」
//   2枚目は条件の有無で分ける: 条件が無ければ【条件ヒアリング】・条件フォームや条件の言葉があれば【物件ピックアップ】
//   返信→AIX の芯: 見積・ピックアップ・管理会社に確認した は 返信で約束→AIX で果たす（動いている事を分かってもらい信頼を得る）
//
// 本番 DB（14日・YUMA を除く・初回ガード 30会話）で分かった事（scripts は使わず SQL で数えた・2026-12-16 22:20 / 23:05）:
//   ・画像／URL の初回 8会話: 最後は 8/8 が【物件確認した】。返信から AIX まで中央約50分。その直後（0〜6分）に2枚目
//     （条件ヒアリング 3・物件ピックアップ＋オススメ 4）＝竹内さんの型は「物件確認した＋次の1枚」の2枚1組
//   ・要対応（aix_action_items）の【物件確認した】2件は、返信の後のブレインの判断（no_aix:rule:two_stage_promise）で
//     brain_no_aix として 4分で取り下げられていた（物件ピックアップは未履行の宣言 pending_pickup で残る＝14件 done）。←「セットが弱い」の正体の1つ
//   ・ブレインの初回の一手が【物件確認した】でなかった 3/8: 間取りの画像なのに場面の証拠が null（ブレインが物件送付を選んだ）1・
//     URL で場面の証拠なし 1・URL の空き確認（availability_question）1
//   ・一致率 26% の正体: 判断と押した AIX の対（brain-aix-feedback.pairBrainDecisions）の窓が「次の判断まで」で、
//     返信を送った直後の判断（31行のうち19行で同じお客様の番）で窓が閉じていた。24時間の最初の AIX と比べると 15/31（72時間で 18/31）
//
// スイッチ:
//   FIRST_CONTACT_FOLLOWUP_LOG（記録だけ・既定 on・戻す =off）: 印 first-contact-followup をログに出すだけ（DB・本文・判断は変えない）
//   FIRST_CONTACT_PAIR（既定 off）: ①返信の後の「AIX なし」で初回の【物件確認した】を取り下げない ②【物件確認した】を送ったら2枚目を要対応に置く
//     （通知しない・画面の要対応に出るだけ＝竹内さんの答え② 12/16）③間取り・物件写真の画像の初回は場面の証拠が無くても【物件確認した】を先に
//     ④空きを聞く URL（availability_question）も同じ流れ（竹内さんの答え③「はい、同じ流れ」12/16）
//   BRAIN_EVAL_FIRST_CONTACT_SPAN（既定 off）: 初回ガードの行は、AIX の提案が無い判断（返信の後の約束待ち等）を挟んでも24時間の最初の AIX と対にする

import { stagedOn, STAGE_OFF } from "./switch-stage";

const envOf = (env?: Record<string, string | undefined>): Record<string, string | undefined> =>
  env ?? (typeof process !== "undefined" ? process.env : {});
const val = (env: Record<string, string | undefined> | undefined, k: string) => (envOf(env)[k] ?? "").trim().toLowerCase();

/** 記録だけ（既定 on・FIRST_CONTACT_FOLLOWUP_LOG=off で止める） */
export function firstContactFollowupLogOn(env?: Record<string, string | undefined>): boolean {
  return val(env, "FIRST_CONTACT_FOLLOWUP_LOG") !== "off";
}
/** 返信の後の AIX のセット（既定 off・FIRST_CONTACT_PAIR=on） */
export function firstContactPairOn(env?: Record<string, string | undefined>): boolean {
  return stagedOn("FIRST_CONTACT_PAIR", envOf(env), STAGE_OFF);
}
/** 空きを聞く URL も物件確認を先に（竹内さんの答え③ 12/16「はい、同じ流れ」＝FIRST_CONTACT_PAIR と一緒に入る） */
export function firstContactPairUrlAskOn(env?: Record<string, string | undefined>): boolean {
  return firstContactPairOn(env);
}
/** 一致の測り方（既定 off・BRAIN_EVAL_FIRST_CONTACT_SPAN=on） */
export function brainEvalFirstContactSpanOn(env?: Record<string, string | undefined>): boolean {
  return val(env, "BRAIN_EVAL_FIRST_CONTACT_SPAN") === "on";
}

/** 2枚目の要対応の印（resolution_note の頭）。取り下げの判定と画面が読む */
export const FIRST_CONTACT_PAIR_NOTE_PREFIX = "rule:first_contact_pair";
/** 2枚目・残した【物件確認した】を残す長さ（約束の続きと同じ 72時間） */
export const FIRST_CONTACT_PAIR_MAX_AGE_MS = 72 * 3600_000;

/** 物件の画像と分かっている種類（Vision の分類）。other・null は入れない（何の画像か分からない） */
const PROPERTY_IMAGE_TYPES = new Set(["floor_plan", "property_photo"]);
export function isPropertyImageType(imageType: string | null | undefined): boolean {
  return PROPERTY_IMAGE_TYPES.has((imageType ?? "").trim().toLowerCase());
}

/**
 * 2枚目の AIX（竹内さんの決め 12/16）: 条件フォームや条件の言葉があれば【物件ピックアップ】・無ければ【条件ヒアリング】
 * @param conditionsKnown 条件フォームを送ってきた、または条件の言葉（エリアと家賃 = hearing-form.pickupConditionsReady）がある
 */
export function firstContactSecondAix(conditionsKnown: boolean): "property_send" | "condition_hearing" {
  return conditionsKnown ? "property_send" : "condition_hearing";
}

/**
 * 【物件確認した】を送った時に置く2枚目。初回の流れ（この会話でそれまでに AIX を1本も送っていない）の時だけ。
 *   それ以外（2本目以降の確認・初回でない）は null＝今まで通り（約束の続き promise-queue が受け持つ）
 */
export function firstContactPairNext(i: { sentAixType: string; priorAixCount: number; conditionsKnown: boolean }, env?: Record<string, string | undefined>): "property_send" | "condition_hearing" | null {
  if (!firstContactPairOn(env)) return null;
  const sent = i.sentAixType === "property_check" ? "property_check_result" : i.sentAixType;
  if (sent !== "property_check_result") return null;
  if (i.priorAixCount > 0) return null;
  return firstContactSecondAix(i.conditionsKnown);
}

export function firstContactPairNote(second: string): string {
  const ja = second === "property_send" ? "物件ピックアップした" : second === "condition_hearing" ? "条件ヒアリング" : second;
  return `${FIRST_CONTACT_PAIR_NOTE_PREFIX}｜次: 【${ja}】（物件確認した の2枚目・初回）`.slice(0, 200);
}

/**
 * 返信の後のブレインの「AIX なし」で、要対応を取り下げずに残すか。
 *   ・FIRST_CONTACT_PAIR が on
 *   ・お客様が止まった・断った（pause）は今まで通り取り下げる
 *   ・初回の【物件確認した】（この会話で AIX をまだ1本も送っていない）か、2枚目の印の行（72時間まで）
 */
export function keepFirstContactItem(
  i: { openAction: string | null | undefined; openNote?: string | null; openCreatedAt?: string | null; aixSentCount: number; paused: boolean; nowMs?: number },
  env?: Record<string, string | undefined>,
): { keep: boolean; why: string } {
  if (!firstContactPairOn(env)) return { keep: false, why: "off" };
  if (i.paused) return { keep: false, why: "paused" };
  if (String(i.openNote ?? "").startsWith(FIRST_CONTACT_PAIR_NOTE_PREFIX)) {
    const c = Date.parse(String(i.openCreatedAt ?? ""));
    const now = i.nowMs ?? Date.now();
    if (Number.isFinite(c) && now - c <= FIRST_CONTACT_PAIR_MAX_AGE_MS) return { keep: true, why: "pair_second" };
    return { keep: false, why: "pair_second_old" };
  }
  if (i.openAction === "property_check_result" && i.aixSentCount === 0) return { keep: true, why: "first_check" };
  return { keep: false, why: "not_first_contact" };
}

/**
 * 初回の最初の一手を広げる（FIRST_CONTACT_PAIR の③④）。
 *   resolveFirstContactPickup が【物件確認した】以外（物件送付・null）を返した時だけ見る。
 *   条件フォームと一緒に物件の画像／URL が来た初回も【物件確認した】が先（3783f340: 条件フォーム＋間取りの画像 → スタッフは物件確認した→1分後に物件ピックアップ。
 *   竹内さんの決め「物件の画像や URL が届いた時は 物件確認した＋2枚目（条件があれば物件ピックアップ）」）。フォームだけ（画像・URL なし）は物件送付のまま
 */
export function widenFirstContactPickup(
  base: "property_send" | "property_check_result" | null,
  i: { custSentConditionForm: boolean; imageType?: string | null; scene?: { reason?: string | null; property_by?: string | null } | null; customerPropertyUrl?: boolean },
  env?: Record<string, string | undefined>,
): { pickup: "property_send" | "property_check_result" | null; widened: null | "property_image" | "url_ask" | "property_url" | "nomination" } {
  if (base === "property_check_result" || !firstContactPairOn(env)) return { pickup: base, widened: null };
  if (isPropertyImageType(i.imageType)) return { pickup: "property_check_result", widened: "property_image" };
  // 条件フォームと一緒の物件の指名（画像／URL）: 今は条件フォームが先に物件送付を返していた
  if (i.scene?.reason === "property_nomination" && (i.scene?.property_by === "image" || i.scene?.property_by === "url")) return { pickup: "property_check_result", widened: "nomination" };
  if (firstContactPairUrlAskOn(env) && i.scene?.reason === "availability_question" && i.scene?.property_by === "url") return { pickup: "property_check_result", widened: "url_ask" };
  // 5f455f99 の型（suumo の URL を5本・場面の証拠が null＝場面は最後のお客様の番しか見ない）: 物件サイトの URL があれば物件確認を先に
  if (!i.scene && i.customerPropertyUrl) return { pickup: "property_check_result", widened: "property_url" };
  return { pickup: base, widened: null };
}

/**
 * 物件サイトの URL（本番14日の初回: suumo 7本・TikTok 1本）。会社の案内・業者 DM の URL（自社のサイト等）は入れない。
 * TikTok は物件の紹介動画で来る（4e457b81 は場面の証拠でも物件の指名）
 */
export const PROPERTY_SITE_URL_RE = /https?:\/\/[^\s]*(?:suumo\.jp|homes\.co\.jp|athome\.co\.jp|chintai\.net|itandi|rea-?pro|ietty|tiktok\.com|goodrooms?\.jp|canary-app|smocca|door\.ac|realnetpro)/i;
export function hasPropertySiteUrl(text: string | null | undefined): boolean {
  return PROPERTY_SITE_URL_RE.test(text ?? "");
}

/** 記録の印（ログの1行）。DB に書かない */
export type FirstContactFollowupMark = {
  tag: "first-contact-followup";
  at: "brain_no_aix" | "aix_sent";
  conversationId: string;
  /** 要対応の行の AIX（無ければ null） */
  open: string | null;
  /** その会話でそれまでに送った AIX の数 */
  aixSentCount: number;
  /** 取り下げた／残した／2枚目を置いた */
  result: "dismissed" | "kept" | "second_set" | "second_skip" | "none";
  why?: string;
  second?: string | null;
  pair: boolean;
};
export function firstContactFollowupMark(m: Omit<FirstContactFollowupMark, "tag" | "pair">, env?: Record<string, string | undefined>): FirstContactFollowupMark {
  return { tag: "first-contact-followup", ...m, pair: firstContactPairOn(env) };
}

/**
 * 一致の測り方（BRAIN_EVAL_FIRST_CONTACT_SPAN）: 初回ガードの行で、窓を閉じてよい次の判断か。
 *   初回ガードの行は「返信で挨拶→あとで AIX」が竹内さんの決めの形なので、AIX の提案が無い判断（返信の後の約束待ち・お礼だけ等）では窓を閉じない。
 *   次の判断が AIX を提案している時は、そちらに対を渡す（今まで通り閉じる）
 */
export function firstContactWindowCloses(guardSource: string | null | undefined, next: { suggested_action?: string | null }, env?: Record<string, string | undefined>): boolean {
  if (!brainEvalFirstContactSpanOn(env)) return true;
  if (!/^guard:first_contact/.test(String(guardSource ?? ""))) return true;
  return !!(next.suggested_action ?? "").trim();
}
