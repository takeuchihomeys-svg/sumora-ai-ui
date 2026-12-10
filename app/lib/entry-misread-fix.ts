// 2026-12-10 作業員C（竹内さん 12/10 16時台・aya ae321772「年明けじゃないのに年明け・最大限割引した見積書送ると伝えるところ」）
//   入口の読み違い2つ（どちらも既定 off・stagedOnGlobal）:
//   A ESTIMATE_REQUEST_ITADAKITAI: 見積の依頼の網（CUSTOMER_ESTIMATE_REQUEST_RE）は「頂け／いただけ」だけで
//     「見積もりいただきたいです」に当たらず、estimate-context が手順2（9月に別の物件の見積を送った＝echo_only）に落ちた
//     → 最終チェックが ESTIMATE_REPEAT_PROMISE で「最大限割引…作成し」を消させた。
//   B IMAGE_READ_NOT_FORM: 物件の画面の画像の読み（[画像] 【物件の画面（ポータル）】…【初期費用項目】①②…）を
//     isConditionFormMessage が丸数字2つで「条件フォーム」と読み、開口「ご条件お送り頂き」と CONDITION_ECHO_MISSING が出た。
//     画像の読みの文（先頭が [画像] ＋読みの種類の札）はお客様が書いた条件フォームではない。
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;

export const estimateRequestItadakitaiOn = (env?: Env) => stagedOnGlobal("ESTIMATE_REQUEST_ITADAKITAI", env);
export const imageReadNotFormOn = (env?: Env) => stagedOnGlobal("IMAGE_READ_NOT_FORM", env);

/** 「見積（もり・書）〜いただきたい／頂きたい／もらいたい／お願いしたい」（今の網の言い方の抜け） */
export const ESTIMATE_REQUEST_WISH_RE =
  /(?:御|お)?見積(?:書|り|もり)?(?:を|も|が|は|の|だけ|の方)?[^\n。]{0,8}(?:(?:頂|いただ)き(?:たい|たく)|(?:貰|もら)い(?:たい|たく)|お願いしたい|お願い出来|お願いでき)/;

export function estimateRequestWish(text: string, env?: Env): boolean {
  return estimateRequestItadakitaiOn(env) && ESTIMATE_REQUEST_WISH_RE.test(text ?? "");
}

/** 画像の読みの文の先頭（読みの種類の札）。30日の実物: 物件の画面（ポータル／SNS・広告）・物件の資料・物件の写真・見積書・初期費用の明細・物件以外：…・書類：…・種類不明 */
export const IMAGE_READ_HEAD_RE = /^\s*\[画像\]\s*【(?:物件の|見積書|物件以外|書類|種類不明)[^】\n]{0,24}】/;

export function isImageReadText(text: string): boolean {
  return IMAGE_READ_HEAD_RE.test(text ?? "");
}

const IMAGE_READ_ANY_RE = /\[画像\]\s*【(?:物件の|見積書|物件以外|書類|種類不明)[^】\n]{0,24}】/;

/** B: 条件フォームの判定に渡す文から画像の読みを外す（読みは添えた文の最後に付く＝札から後ろを外す）。off は今まで通りそのまま返す */
export function textForFormCheck(text: string, env?: Env): string {
  const t = text ?? "";
  if (!imageReadNotFormOn(env)) return t;
  const m = IMAGE_READ_ANY_RE.exec(t);
  return m ? t.slice(0, m.index) : t;
}

/** C FC_REVISION_NOW: 最終チェックの書き直しに【現在時刻】と履歴の日付を渡す（aya の「年明けにご連絡いただき」） */
export const fcRevisionNowOn = (env?: Env) => stagedOnGlobal("FC_REVISION_NOW", env);
