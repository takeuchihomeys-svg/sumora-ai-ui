// app/lib/nanisotsu-end-role.ts — 2回目以降の返信の「何卒よろしくお願い致します！！」を通の終わり方（最後の文の役目）と長さで決める（純関数・DB/LLM なし）
//
// 2026-12-24 作業員W1（竹内さんの決め KB 8ab7558d・親 8a8f4004「状況による・締め・約束・サポートの姿勢」・owner_questions 181a653a）:
//   「誘いで終える通と確認の約束で終える通には付けない・了承だけと『新着で募集に出次第お送り』で続ける通には付ける・
//    探す約束とサポートの姿勢で終える通はご条件の復唱から探し始める長い通（140字以上）だけ付ける」
//   根拠（竹内さんの60日の返信91通・初回と AIX を除く）: 誘いで終える 0/11・了承だけ 5/5・新着で続ける 6/7・確認の約束 1/11・
//   探す約束と姿勢 18/37（140字以上 14/19・60〜139字 6/28）。
//   今までの入口（takeuchi-reply-form-r13.nanisotsuNote）は「全力でサポートで締める時は何卒を続けない（初回以外 27%）」で、長い通の 14/19 と食い違っていた
//   ＝古い決まりが新しい決めを上書きする型（CLAUDE.md 1.5 ③）。下の3つを NANISOTSU_BY_END_ROLE（既定 off・段の表で読む）1本で入れ替える:
//     ① 入口の注記（nanisotsuEndRoleNote）  ② 姿勢の🔚の行の何卒（closer の文から何卒を外して①に任せる）  ③ 出口（applyNanisotsuByEndRole）
//   出口で変えるのは**通の最後の1行が何卒だけの行**（足す・外す）だけ。文の中の何卒（「〜ので何卒よろしくお願い致します」）・お手数の何卒・初回は触らない。
//   決めに無い終わり方（答え・扉・問いかけ・ご査収・その他の約束）は触らない（決めが無い所は推測で変えない）。
//   長さは何卒の行を除いた最後の1通（画面で2通に分かれる時は後ろの通）の字数（足す・外すで線をまたいで行き来しないように）。
//
// 2026-12-29 作業員W1（台帳 #2058・竹内さんの決め KB 8a0894d7・統括役の決め 12/29「作る」）: 2回目以降・物件を送った後にお客様が条件を言い直した番
//   （往復文脈のセル PS_CONDITION_CHANGE）だけ、上の①②（入口の注記・🔚の行）と③の出口の「足す」側を当てる（NANISOTSU_END_ROLE_PS_COND・既定 off）。
//   ① 形: 分かれ道1つ（2回目以降 かつ セルが PS_CONDITION_CHANGE → 通の終わり方の決め・出口は足すだけ／それ以外 → 今のまま）。
//      NANISOTSU_BY_END_ROLE が on の時はそちらが先（全部の2回目以降・足す・外す）＝このスイッチは何も変えない。
//   ② 前提: 入口＝往復文脈のセルの id（resolveTurnPair の ruleId）と初回か（初回は NANISOTSU_FIRST_ENTRANCE の決め・ここは触らない）。
//      出口は足すだけ（外さない）: このセルの竹内さんの 44番（7/10〜12/26）で、下書きの何卒を竹内さんが外した番は 0/4。
//      外す側も当てると、竹内さんが残した何卒を外す番が1つ出る（cc09617f）＝「出口は誤削除0でなければ入れない」。
//      足すのは決めが「付ける」（了承だけ・新着で続ける・140字以上の探す約束と姿勢）の通で、本文に締めのあいさつ（「よろしくお願い」の言い方の違い全部・
//      お願い申し上げます）が無く、最後の行に「お願い」が無い時だけ（重ねない・統括役 12/29）。足す場所は竹内さんの形どおり最後の行。
//      お手数の何卒・決めに無い終わり方（答え・問いかけ・ご査収）は今のまま触らない。
//      全件監査（12/29・セルの過去の下書き 117番）で、最後の文が姿勢の語（最大限割引）と確認の約束の語（確認出来次第）の両方を持つ通に足す番が1つ出た
//      （44番の組には 0）＝最後の文に確認の約束・内覧・申込の語がある通にも足さない（lastSentenceMixedPromise・迷う通は足さない）。
//   ③ 入れ物: スイッチ1つ（段の表）・決めの口 nanisotsuEndRoleMode（full＝全体の決め／add_only＝このセル／null＝今のまま）・
//      出口の印 nanisotsu_ps_cond・出口の控えの名前 nanisotsuPsCond（毎晩の phrase-source-count が数える）。
//   ④ 言い直し: 「物件を送った後の条件の言い直しの返信（2回目以降）だけ、何卒を通の終わり方で決める注記と締めの行を書き手に渡し、
//      出口は決めが付けるの通に締めのあいさつも確認・内覧・申込の語も最後に無い時だけ最後の行に足す（外さない）」。
//   on の後の戻しの合図（統括役 12/29）: 竹内さんが出口の足した何卒を消して送った番（quality_daily phrase_nanisotsu:ps_cond_removed_by_sender）。
import { splitDraftBubbles } from "./draft-bubbles";
import { stagedOnGlobal } from "./staged-global";

type SwEnv = Record<string, string | undefined>;
export function nanisotsuEndRoleOn(env: SwEnv = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: SwEnv, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("NANISOTSU_BY_END_ROLE", env, { kind: "off" }) : (env.NANISOTSU_BY_END_ROLE ?? "").trim().toLowerCase() === "on";
}
export const NANISOTSU_PS_COND_SWITCH = "NANISOTSU_END_ROLE_PS_COND";
export const NANISOTSU_PS_COND_CELL = "PS_CONDITION_CHANGE";
/** 段で読む（既定 off）。画面からも読める（switch-stage を import しない） */
export function nanisotsuPsCondOn(env?: SwEnv): boolean {
  return stagedOnGlobal(NANISOTSU_PS_COND_SWITCH, env);
}
/** 2回目以降の何卒をどの決めで扱うか: full＝NANISOTSU_BY_END_ROLE（全部の2回目以降・足す・外す）／add_only＝このセルだけ（足すだけ）／null＝今のまま */
export function nanisotsuEndRoleMode(o: { cell?: string | null; isFirstContact: boolean }, env?: SwEnv): "full" | "add_only" | null {
  if (o.isFirstContact) return null;
  if (nanisotsuEndRoleOn(env)) return "full";
  return o.cell === NANISOTSU_PS_COND_CELL && nanisotsuPsCondOn(env) ? "add_only" : null;
}

export const NANISOTSU_LONG_CHARS = 140;
export const NANISOTSU_LINE = "何卒よろしくお願い致します！！";
/** 何卒だけの行（記号・絵文字の揺れは許す） */
const NANISOTSU_ONLY_LINE_RE = /^[ \t　]*何卒(?:よろしく|宜しく)お願い(?:致します|いたします|します)[！!。😊😌🙇‍♂️🙇‍♀️🙇🙏\s]*$/u;
const NANISOTSU_ANY_RE = /何卒(?:よろしく|宜しく)お願い/;
/** お手数＋何卒・依頼の何卒は別の決まり（顧客への依頼で終える返信）＝触らない */
const TASK_NANISOTSU_RE = /お手数|ご記入|ご提出|お送り(?:頂|いただ)けますと/;
/** 締めのあいさつ（「よろしくお願い」の言い方の違い全部・お願い申し上げます）。このセルの足すだけの出口は、本文のどこかにあれば足さない（重ねない・統括役 12/29） */
export const CLOSING_GREETING_RE = /(?:よろしく|宜しく|ヨロシク|よろしゅう)[\s　]*(?:お願い|おねがい)|お願い申し上げ/u;

export type EndRole = "viewing_invite" | "apply_invite" | "check_promise" | "keep" | "uke" | "search_promise" | "support" | "other";
export const END_ROLE_JA: Record<EndRole, string> = {
  viewing_invite: "内覧へのお誘い", apply_invite: "申込へのお誘い", check_promise: "確認の約束", keep: "新着で続ける",
  uke: "了承だけ", search_promise: "探す約束", support: "サポートの姿勢", other: "決めに無い終わり方",
};

const strip = (s: string) => s.replace(/[\s　]/g, "").replace(/[！!。、😊😌🙇🙏✨👍]|\p{Extended_Pictographic}|\u{FE0F}|‍/gu, "");
/** 文の区切り（！！・。・改行） */
const sentencesOf = (t: string): string[] => t.split(/\n|(?<=[！!。])(?![！!])/u).map((x) => x.trim()).filter((x) => strip(x).length > 0);
const NAME_ONLY_RE = /^[^\s、。！!]{1,12}(?:さん|様)[、,]?$/u;

const UKE_RE = /^(?:[^\s、。！!]{1,12}(?:さん|様)[、,]?)?(?:かしこまりました|承知(?:いた|致)しました|承知しました|はい|もちろんです|全然大丈夫です|大丈夫です|了解(?:致|いた)しました)$/u;
const VIEWING_RE = /ご案内させて|ご案内(?:致|いた)します|ご内覧|ご内見|内覧|内見|ご都合(?:の)?よろしい|お日にち/;
const APPLY_RE = /お申込|お申し込み|抑えさせて|押さえさせて|仮抑え|仮押さえ/;
const CHECK_RE = /確認(?:させて(?:頂|いただ)きます|(?:致|いた)します)|確認(?:出来|でき)次第|お調べし(?:て)?ご連絡/;
const KEEP_RE = /新着|募集に出次第|募集にで次第|随時/;
const SUPPORT_RE = /全力で(?:サポート|お探し|お手伝い|お部屋探し)|ご満足(?:頂|いただ)(?:け|く)(?:る)?お部屋が見つかるまで|最大限(?:割引|抑え)|(?:出来|でき)る限り抑え/;
const SEARCH_RE = /(?:ピックアップ|お探し|探させて|探し|お調べ)[^\n。！!]{0,20}(?:させて(?:頂|いただ)きます|(?:致|いた)します)/;

/** 安心させる一言（キャンセル料・審査の通りやすさ・不要）＝決めの数えでは別の役目（触らない） */
const BARRIER_RE = /キャンセル料|かかりません|かからない|通りやす|通過しやす|ご安心|安心して|不要(?:です|となります|で)/;
/**
 * 1文の役目（何卒に関わる物だけ）。判定の順は決めの根拠の数え（scripts/lib/takeuchi-style-diff.ts の ROLE_RES）と同じ:
 *   姿勢＞安心＞申込＞内覧＞新着＞約束（確認／探す）＞問いかけ＞了承。ご査収は先に外す
 */
export function endRoleOfSentence(sent: string): EndRole {
  const x = strip(sent);
  if (!x) return "other";
  if (/ご査収/.test(x)) return "other";
  if (SUPPORT_RE.test(x)) return "support";
  if (BARRIER_RE.test(x)) return "other";
  if (APPLY_RE.test(x)) return "apply_invite";
  if (VIEWING_RE.test(x)) return "viewing_invite";
  if (KEEP_RE.test(x)) return "keep";
  if (CHECK_RE.test(x)) return "check_promise";
  if (SEARCH_RE.test(x)) return "search_promise";
  if (/[？?]|でしょうか|ますか$/.test(x)) return "other";
  if (UKE_RE.test(x)) return "uke";
  return "other";
}

export type EndRoleVerdict = { role: EndRole; chars: number; want: boolean | null; hasTrailingLine: boolean; hasAny: boolean; why: string };
/** 下書きの終わり方と何卒を付けるか（want: true 付ける／false 付けない／null 決めに無い＝触らない） */
export function nanisotsuByEndRole(draft: string): EndRoleVerdict {
  const t = String(draft ?? "").replace(/\r\n/g, "\n").replace(/\s+$/u, "");
  const lines = t.split("\n");
  let end = lines.length;
  while (end > 0 && !lines[end - 1].trim()) end--;
  const hasTrailingLine = end > 0 && NANISOTSU_ONLY_LINE_RE.test(lines[end - 1]);
  const body = (hasTrailingLine ? lines.slice(0, end - 1) : lines.slice(0, end)).join("\n").replace(/\s+$/u, "");
  const hasAny = NANISOTSU_ANY_RE.test(body);
  const sp = splitDraftBubbles(body);
  const lastBubble = sp ? sp[1] : body;
  const chars = strip(lastBubble).length;
  const sents = sentencesOf(body).filter((s) => !NAME_ONLY_RE.test(s.trim()) && !/^(?:何卒|よろしくお願い|宜しくお願い)/.test(strip(s)));
  const all = sents.map(endRoleOfSentence);
  const last = all[all.length - 1] ?? "other";
  // 了承だけ＝本文の文が全部「了承」（「かしこまりました！！」だけの返事）
  const role: EndRole = all.length > 0 && all.every((r) => r === "uke") ? "uke" : last === "uke" ? "other" : last;
  const want: boolean | null =
    role === "viewing_invite" || role === "apply_invite" || role === "check_promise" ? false
    : role === "uke" || role === "keep" ? true
    : role === "search_promise" || role === "support" ? chars >= NANISOTSU_LONG_CHARS
    : null;
  const why = want === null ? `${END_ROLE_JA[role]}で終える（決めに無い＝触らない）`
    : `${END_ROLE_JA[role]}で終える${role === "search_promise" || role === "support" ? `・${chars}字（${NANISOTSU_LONG_CHARS}字${chars >= NANISOTSU_LONG_CHARS ? "以上" : "未満"}）` : ""}→${want ? "付ける" : "付けない"}`;
  return { role, chars, want, hasTrailingLine, hasAny, why };
}

/**
 * 2026-12-29 作業員W1（#2058 の全件監査で見つけた）: 最後の文が姿勢・新着の語と、確認の約束・内覧・申込の語の両方を持つ通。
 *   例「確認出来次第、最大限割引させて頂いた初期費用の御見積書をお送りさせて頂きます」＝決めの数えの順（姿勢＞…＞約束）では姿勢と読むが、確認の約束で締める通でもある。
 *   本番のセルの過去の下書き 117番で 1番（44番の組には 0）。足すだけの口は迷う通に足さない（全体の決めの答えは変えない）
 */
export function lastSentenceMixedPromise(draft: string): boolean {
  const sents = sentencesOf(String(draft ?? "").replace(/\r\n/g, "\n").replace(/\s+$/u, "")).filter((s) => !NAME_ONLY_RE.test(s.trim()) && !/^(?:何卒|よろしくお願い|宜しくお願い)/.test(strip(s)));
  const last = strip(sents[sents.length - 1] ?? "");
  return last.length > 0 && (CHECK_RE.test(last) || VIEWING_RE.test(last) || APPLY_RE.test(last));
}

/**
 * 出口: 最後の1行の何卒を決めに合わせる（足す・外す）。初回・お手数の何卒・文の中の何卒は触らない。
 *   外すのは最後の行が何卒だけの時だけ。足すのは本文のどこにも何卒が無い時だけ（文の中の何卒を重ねない）
 *   addOnly（2026-12-29 #2058・PS_CONDITION_CHANGE の2回目以降）: 外さない。足すのは本文に締めのあいさつ（CLOSING_GREETING_RE）が無く、最後の行に「お願い」が無く、
 *     最後の文に確認の約束・内覧・申込の語が無い時だけ（lastSentenceMixedPromise・迷う通は足さない）
 */
export function applyNanisotsuByEndRole(draft: string, o: { isFirstContact: boolean; addOnly?: boolean }): { text: string; change: string | null; verdict: EndRoleVerdict | null } {
  const src = String(draft ?? "");
  if (!src.trim() || o.isFirstContact) return { text: src, change: null, verdict: null };
  if (TASK_NANISOTSU_RE.test(src)) return { text: src, change: null, verdict: null };
  const v = nanisotsuByEndRole(src);
  if (v.want === false && v.hasTrailingLine && !o.addOnly) {
    const lines = src.replace(/\r\n/g, "\n").split("\n");
    let end = lines.length;
    while (end > 0 && !lines[end - 1].trim()) end--;
    const kept = lines.slice(0, end - 1);
    while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
    return { text: kept.join("\n"), change: `何卒の行を外した（${v.why}）`, verdict: v };
  }
  if (v.want === true && !v.hasTrailingLine && !v.hasAny && !(o.addOnly && (CLOSING_GREETING_RE.test(src) || /お願い/.test(src.replace(/\s+$/u, "").split("\n").pop() ?? "") || lastSentenceMixedPromise(src)))) {
    return { text: `${src.replace(/\s+$/u, "")}\n${NANISOTSU_LINE}`, change: `何卒の行を足した（${v.why}${o.addOnly ? "・このセルは足すだけ" : ""}）`, verdict: v };
  }
  return { text: src, change: null, verdict: v };
}

/** 入口: 書き手への注記（2回目以降の番だけ。初回は今までの注記のまま） */
export const NANISOTSU_END_ROLE_NOTE = "- 🙏 締めの「何卒よろしくお願い致します！！」は通の終わり方で決める（竹内さんの決め 8ab7558d）: "
  + "内覧・申込へのお誘い、または「確認させて頂きます」等の確認の約束で終える時は付けない。"
  + "了承だけの短い返事、または「新着で募集に出次第お送りさせて頂きます」等で探し続ける事を伝えて終える時は最終行に付ける。"
  + "探す約束（ピックアップ・お探し）やサポートの姿勢（全力でサポート 等）で終える時は、ご条件の復唱から探し始める長い通（140字以上）の時だけ付ける（短い通は付けない）。"
  + "問いかけ・ご査収・事実で終える時は付けない";
