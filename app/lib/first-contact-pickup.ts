// app/lib/first-contact-pickup.ts
// 真の初回（スタッフの送信が1件も無い会話）で、ブレインが「action は出さない（初回の挨拶下書きが最優先）」代わりに
// 残す「最初の一手」（first_contact_pickup）を決める純関数。brain-core の初回ガード（decision_source=guard:first_contact）から呼ぶ。
//
// 2026-09-23 課題③（竹内「順に改善する。実際の成約データや直近のLINEを参考にずれをなくす」）:
//   audit-brain-funnel で「最初の段階でブレインが AIX を出していない 43.5%」→ 正体は LLM の判断ではなく、この初回ガードが
//   LLM の AIX を捨てたうえで first_contact_pickup を条件フォームの時にしか残さず、しかも brain_decision_logs には
//   first_contact_pickup が書かれていなかった（測り方の穴）。監査: scripts/audit-first-move.ts F（09-12 以降の初回ガード 44会話）
//
// 【実送信で引いた線】（必須にしてよいのは過半数が守っている形だけ）
//   1) 条件フォーム → property_send:
//        要対応 15/17・返信したスタッフの最初の返信はピックアップ宣言 14/14・押した AIX は property_send 10/12 → 原則（現行のまま）
//   2) 物件の画像／URL を送ってきた（業者 DM 以外）→ property_check_result（募集状況の確認。見積は物件が届いて確認してから）:
//        返信した会話の最初の返信は募集状況確認の宣言 3/4・押した AIX は estimate_sheet 3/3（property_check_result 0・監査 F の数字）。
//        09-12 以前の同じ場面も同じ。ガードの行には scene_evidence（S1_vacancy・property_nomination・property_by=image）が
//        既に入っているのに捨てていた（fresh 層は mode=incremental でガードを通らないので、1分後の行にだけ AIX が付いていた）
//        → 新規。check_pattern は null（募集状況の確認）
//   3) 初回に AIX【条件ヒアリング】: 実送信の初回返信で条件のお願いは 4.6%・会話ごとの最初の AIX が condition_hearing は 8.6%
//        → 線が引けない（20%帯にも届かない）。挨拶下書き（first_reply ガイド「条件が無ければお聞かせ」）が受け持つので null のまま【入れない】
//   4) 業者 DM（「公式LINEへ突然失礼します」等）・既存入居者・入金相談: scene_evidence が無く条件フォームでもない → null（要対応を立てない）
//   5) LLM が estimate_sheet 等を選んでも scene の物件指名が無ければ null（見積る物件が届いていない）
//
// 【触らない物】「物件送付直後の反応待ち aix:null」「お客様が自分で送る予告だけ aix:null」は初回ガードとは別の場面（この関数は通らない）。

import { widenFirstContactPickup } from "./first-contact-followup";
import { stagedOn, STAGE_OFF } from "./switch-stage"; // 2026-12-24 作業員W2（統括役・作ったのに届いていない形）: FIRST_CONTACT_SELF_SEND_REPLY を段階で読む
export { hasPropertySiteUrl } from "./first-contact-followup";

export type FirstContactPickup = "property_send" | "property_check_result" | null;

/** brain-aix-feedback.compactSceneEvidence の形（brain_decision_logs.scene_evidence にもこの形で入っている） */
export type FirstContactSceneLite = { scene?: string | null; reason?: string | null; property_by?: string | null } | null | undefined;

export type FirstContactPickupInput = {
  /** LLM／規則が選んだ AIX（初回ガードで捨てる前の値）。property_send / property_search の時だけ材料にする */
  finalAix: string | null;
  /** 初回の顧客発言のどれかが条件フォーム（reply-context.isConditionFormMessage） */
  custSentConditionForm: boolean;
  /** 今回の顧客発言の場面の証拠（決定論）。無ければ null */
  sceneEvidence: FirstContactSceneLite;
  /** 初回の顧客画像の種類（messages.image_type・Vision の分類。読み取り前は null） */
  imageType?: string | null;
  /** 初回の顧客発言のどれかに物件サイトの URL（hasPropertySiteUrl）。場面の証拠が null の時に使う（FIRST_CONTACT_PAIR の時だけ・2026-12-16 作業員W4） */
  customerPropertyUrl?: boolean;
};

/**
 * 画像の指名でも「物件の画像ではない」と分かっている種類は募集状況の確認にしない（反証者が120日を全件当てて見つけた1件:
 * 電子契約完了画面のスクショ＋名乗りで契約段階のお客様に要対応が立つ）。
 * ⚠ other は除外しない（TikTok のスクショは other で、直る4件の3件がそれ）。null（未読み取り）も除外しない
 */
// 2026-09-26 income_document（収入・身元の証明書類・personal-document-guard）も物件の画像ではない
const NON_PROPERTY_IMAGE_TYPES = new Set(["id_document", "income_document", "estimate"]);

/** 物件の画像／URL で物件を指名してきた（S1 空室確認・property_nomination）。文の物件名だけ（property_word・room_no）は初回では材料にしない */
export function isFirstContactPropertyNomination(scene: FirstContactSceneLite): boolean {
  if (!scene) return false;
  if (scene.reason !== "property_nomination") return false;
  return scene.property_by === "image" || scene.property_by === "url";
}

/**
 * 2026-12-16 作業員W4（FIRST_CONTACT_PAIR・既定 off・竹内さんの決め「物件の画像や URL の初回は 挨拶で返信→AIX【物件確認した】＋2枚目」）:
 *   本番14日の画像／URL の初回 8会話のうち 3会話で最初の一手が【物件確認した】でなかった（間取りの画像で場面の証拠なし・URL の空き確認）。
 *   間取り・物件写真の画像は場面の証拠が無くても【物件確認した】。空きを聞く URL も同じ流れ（竹内さんの答え③ 12/16）。
 *   本人確認・収入の書類・見積書の画像は今まで通り広げない（widen は floor_plan・property_photo だけを見る）
 */
export function resolveFirstContactPickup(i: FirstContactPickupInput): FirstContactPickup {
  const base = resolveFirstContactPickupBase(i);
  // 本人確認・収入の書類・見積書の画像は物件の指名にしない（下の 2026-09-26 の決まりと同じ）
  if (NON_PROPERTY_IMAGE_TYPES.has((i.imageType ?? "").trim().toLowerCase())) return base;
  const w = widenFirstContactPickup(base, { custSentConditionForm: i.custSentConditionForm, imageType: i.imageType, scene: i.sceneEvidence ?? null, customerPropertyUrl: !!i.customerPropertyUrl });
  if (w.widened) console.log(JSON.stringify({ tag: "first-contact-pickup:widened", from: base, to: w.pickup, by: w.widened }));
  return w.pickup;
}

function resolveFirstContactPickupBase(i: FirstContactPickupInput): FirstContactPickup {
  // 2026-10-13 竹内さん（いしのまさや: 初回に TikTok の物件の画像2件＋「良い物件ありますか」→ ブレインが物件ピックアップを選び、約束を全部詰めた）
  //   「まず送って頂いた物件の募集状況を確認する（約束）→確認の結果を AIX で伝えた後に条件は AIX【条件ヒアリング】」:
  //   条件フォームが無い初回で物件の画像／URL の指名がある時は、LLM が物件送付を選んでも最初の一手は募集状況の確認（物件確認した）。
  //   竹内さんの実送信（scripts/audit-first-turn-split.ts・初回に物件（フォームなし）22番）: 約束は 確認 8・見積→確認 4・見積 2・確認→見積 1・ピックアップ 2 ほか。戻す FIRST_CONTACT_NOMINATION_FIRST=off
  if (!i.custSentConditionForm && isFirstContactPropertyNomination(i.sceneEvidence) && (typeof process === "undefined" || (process.env?.FIRST_CONTACT_NOMINATION_FIRST ?? "").toLowerCase() !== "off")) {
    if (!(i.sceneEvidence?.property_by === "image" && NON_PROPERTY_IMAGE_TYPES.has((i.imageType ?? "").trim().toLowerCase()))) return "property_check_result";
  }
  // 1) 条件フォーム（または LLM が物件送付／検索を選んだ）→ 物件ピックアップ（2026-09-12 竹内方針・現行のまま）
  if (i.custSentConditionForm || i.finalAix === "property_send" || i.finalAix === "property_search") return "property_send";
  // 2) 物件の画像／URL の指名 → 募集状況の確認（2026-09-23 追加）
  //    ⚠ 線は薄い（n=3〜6）: 最初の返信は募集状況確認の宣言 3/4 だが、押した AIX は estimate_sheet 3/3（property_check_result 0）。
  //      設計知見「費用を聞かれても実務は先に募集状況の確認を報告してから見積書」に沿って要対応は「物件確認した」にし、
  //      効いたかは aix_action_items.done_matched で測る（反証者の指摘: brain_decision_logs.matched では測れない）
  if (isFirstContactPropertyNomination(i.sceneEvidence)) {
    if (i.sceneEvidence?.property_by === "image" && NON_PROPERTY_IMAGE_TYPES.has((i.imageType ?? "").trim().toLowerCase())) return null;
    return "property_check_result";
  }
  // 3)〜5) それ以外は null（挨拶下書きだけ）。condition_hearing は線が引けないので足さない（監査で止めた判断）
  return null;
}

/**
 * brain_decision_logs に残す suggested_action。action が無い初回ガードの行は first_contact_pickup を書く
 * （2026-09-23: これが無かったので「提案なし」に数えられていた。decision_source=guard:first_contact で見分けられる）
 */
export function firstContactSuggestedAction(action: string | null | undefined, pickup: string | null | undefined): string | null {
  if (typeof action === "string" && action) return action;
  if (typeof pickup === "string" && pickup) return pickup;
  return null;
}

/**
 * 2026-11-12 作業員4（弱い所 brain:question-first-then-condition-hearing・統括役「問い・不安がある初回は先に返信で答え、条件ヒアリングはその後」）:
 *   真の初回でお客様が「（気になる物件を）こちらから送ってもいいか」と自分で物件を送る申し出をした番は、AIX【条件ヒアリング】を残さず返信にする。
 *   実送信（11/12 に会話ごとに最初の8通を読んだ・初回6会話）:
 *     - q432（11/05 tomo「スモ割適用になるか、随時お送りさせていただいてもよろしいでしょうか」）: 竹内さんは返信だけ（最大限割引・いつでもお送りください・
 *       確認と御見積書）→ フォームはお客様のお礼の後の番（50分後）。＝この番の正解は返信
 *     - q020・q101・q021・q433・q434: どれも挨拶（＋問い・不安への答え）の返信の 6秒〜1分半後に AIX【条件ヒアリング】のフォーム＝1つの番で「返信→AIX」。
 *       この5つは同じ形なので、ここでは触らない（問いへの答えは挨拶の文に入れる・q021 の 10/09 竹内さんの答えと同じ）
 *   止めた線: 「送ってもらえますか」「送ってくださると嬉しい」（こちらに送ってほしい）は当てない。申し出は「送っても（いい・よろしい・大丈夫）」
 *   「お送りさせて頂いても」「こちらから送ります」の形だけ。既定 off（FIRST_CONTACT_SELF_SEND_REPLY=on）
 */
const SELF_SEND_RE = /(?:お?送り?させて(?:頂|いただ)(?:いて|け)|(?:お?送り|送っ)ても(?:いい|良い|よろし|大丈夫|問題|OK|ok|宜し)|(?:こちらから(?:も)?|(?:物件|お部屋|URL|リンク)を?)(?:随時|どんどん|また)?(?:物件|お部屋|URL|リンク)?を?(?:お送りします|送ります|お送りさせて))/;
export function customerOffersToSendProperties(customerTexts: ReadonlyArray<string>): boolean {
  return customerTexts.some((t) => SELF_SEND_RE.test((t ?? "").replace(/\s+/g, "")));
}
// 2026-12-24 作業員W2（統括役の頼み・14回の読み 3690ac6d＝q432 の実物）: 11/12 に作ってから env だけで読み、段の名簿にも rollout_overrides にも無かった＝段で上げられなかった。
//   名簿（switch-stage・既定 off）に入れて段階で読む（=on は all・=off／無しは off＝今と同じ答え）。段は上げない（試験は統括役が積む）
export const firstContactSelfSendReplyOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) =>
  stagedOn("FIRST_CONTACT_SELF_SEND_REPLY", env, STAGE_OFF);
