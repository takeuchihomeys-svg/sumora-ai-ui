// app/lib/check-question-brain-first.ts — 「聞かれた事の確認の約束」（two-stage の check_question）をブレイン自身の答えより先に当てない
//   2026-11-11 作業員7（統括役の決め・P0 9eb6aa9c「判断はすべてブレイン基準」と同じ向き）。既定 off: TWO_STAGE_CHECK_QUESTION_BRAIN_FIRST=on
//
//   型（試験の答案 4日分・本質は正解で最後が外れた番の check_question 19）: ブレイン自身の生の aix が空なのに、場面の信号の
//   物件確認した（scene_evidence の候補）＋お客様の問いだけで「聞かれた事の確認の約束」（2段:check）に書き換えた。
//     q009・q090（ブレインはピックアップの約束・正解 2段:pickup／AIX:物件）・q145（ブレインは返信・正解 返信・mustNot 2段:check）。
//   弱い所 349（審査の問い）・351（送った物件への反応）はこの型の狭い場合（どちらも「ブレインの aix が空で返信」の時だけ外す）。
//   守り: ブレインが自分で aix を選んだ番（q177・q180・q015・q163 は aix=物件確認した で正解 2段:check／q092 は viewing_invite で正解 2段:check）は触らない。
//         依頼に確認の約束（管理会社・募集状況・可否…）がある番（q088・q100・q149）も触らない。
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { normalizeAixActionKey } from "./aix-taxonomy";
import { addDemoted, type DemotedOverride } from "./override-demote";
type Env = Record<string, string | undefined>;

export function checkQuestionBrainFirstOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.TWO_STAGE_CHECK_QUESTION_BRAIN_FIRST ?? "").trim().toLowerCase() !== "off"; // 2026-11-18 既定 on（k1115-cqbf-p2/p3・k1118-cqbf-p1a＝9問＋守り 悪化0）
}

type Ask = { route?: unknown; aix?: unknown; about?: unknown; answer?: unknown };
const CHECK_AIX = /^(?:property_check_result|acknowledge_check)/;
const CHECK_WORDS = /管理会社|募集状況|空き|空室|可否|問い合わせ|問合せ/;

/** 依頼の中に確認の約束があるか（ある番は今まで通り check_question を当てる） */
export function contractHasCheckPromise(asks: ReadonlyArray<Ask>): boolean {
  return asks.some((a) => a?.route === "promise" && (CHECK_AIX.test(String(a?.aix ?? "")) || CHECK_WORDS.test(String(a?.answer ?? ""))));
}

/**
 * check_question の代わりにブレインの道を取る時の種類。null＝今まで通り（書き換える）。
 *   pickup: ブレインがピックアップの約束（promisesPickup＝override-demote.brainContractPromisesPickup の答え）→ 2段:pickup
 *   reply : 依頼が全部 reply／none → AIX を外して返信
 */
export function checkQuestionBrainRoute(i: { rawAix: unknown; contract: unknown; promisesPickup: boolean }): "pickup" | "reply" | null {
  if (!/^(?:|null|none|undefined)$/i.test(String(i.rawAix ?? "").trim())) return null; // ブレインが自分で AIX を選んだ番は触らない
  const c = i.contract as { asks?: unknown; close_only?: unknown } | null;
  const asks = c && Array.isArray(c.asks) ? (c.asks as Ask[]) : [];
  if (!asks.length || contractHasCheckPromise(asks)) return null;
  if (i.promisesPickup) return "pickup";
  if (asks.every((a) => a?.route === "reply" || a?.route === "none")) return "reply";
  return null;
}

// ─── 2026-11-15 作業員H（統括役の頼み・試験の外れの台帳で通算一番多い「2段で道が変わる」の調べ）────────────────
//   上の型の反対側: ブレインが自分の依頼（turn_contract）で route="aix"（その AIX で結果を送る）と決めた番まで、
//   聞かれた事の確認の約束（check_question）に書き換えていた。試験の答案 14日（scripts/audit-exam-two-stage-essence.ts）:
//   check_question の書き換えが入った答案 18 のうち、本質（ブレインの道）が当たりで書き換えで外れた番 2・書き換えで当たりになった番 0。
//   実物: q411（物件確認した＋御見積書同封の後の「鍵交換代は必須ですか」→ 竹内さんは AIX【確認した】・ブレインは route=aix の物件確認した/設備）。
//   P0 ca55d42b（スタッフだけが知る事は AIX）と決定 0f4604a9（手元に無ければ約束・あればどのボタン）: 手元にあるかを決めるのはブレイン（P0 9eb6aa9c）。
//   守り: ブレインが route="promise" と書いた番（q177・q180・q015・q163・q092 の形＝aix の欄が物件確認したでも依頼は約束）は今まで通り書き換える。
//   11/18 から既定 on（止める TWO_STAGE_CHECK_QUESTION_KEEP_AIX=off）
export function checkQuestionKeepAixOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  // 11/18 統括役の決め: h1115-keepaix-on2-p2 悪化0（6/6）・p1 の q411 は揺れ（同じ木 h1118-keepaix-q411 で 4/4・合格 3→3）→ 既定 on（止める =off）
  return (env.TWO_STAGE_CHECK_QUESTION_KEEP_AIX ?? "").trim().toLowerCase() !== "off";
}
/** ブレインの依頼に route="aix" で今の AIX（または同じボタン）を送る ask があり、確認の約束（route=promise）の ask が無いか */
export function brainChoseAixForQuestion(i: { finalAix: unknown; contract: unknown }): boolean {
  const fa = String(i.finalAix ?? "").trim();
  if (!fa || /^(?:null|none|undefined)$/i.test(fa)) return false;
  const c = i.contract as { asks?: unknown } | null;
  const asks = c && Array.isArray(c.asks) ? (c.asks as Ask[]) : [];
  if (!asks.length || contractHasCheckPromise(asks)) return false;
  const btn = fa.split("/")[0];
  return asks.some((a) => a?.route === "aix" && String(a?.aix ?? "").split("/")[0] === btn);
}

// ─── 2026-12-09 作業員F（竹内さんの決め 12/09 深夜「確認の約束はブレインにまかせてよい」・KB 7c426287 P1）──────────────
//   聞かれた事の確認の約束（check_question）は、ブレイン自身の依頼（turn_contract）に確認の約束（route=promise＋確認の AIX／管理会社・募集状況・可否…）
//   がある時だけ当てる。無い時は書き換えず、ブレインの答えのまま（材料＋ログ＝demoted_overrides の src …/brain_no_check_promise）。
//   ブレインが同じ出力で確認の約束を言った番は今まで通り約束（その文は出口で FC_KEEP_CHECK_PROMISE が守る）。
//   効き目は小さい見込み: 90日の check_question 69番のうち 66番はブレイン自身が依頼に約束を書いていた（digest.tc の p≥1）。
//   変わるのは、ブレインの約束が確認ではない（例: 内覧の調整・ピックアップ以外）・AIX を選んだのに依頼が約束の番だけ。
//   既定 off: BRAIN_DEMOTE_CHECK_PROMISE（段の表）
export const demoteCheckPromiseOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("BRAIN_DEMOTE_CHECK_PROMISE", env, STAGE_OFF);

/**
 * check_question の書き換えをやめる時の印（brain-core は値を読むだけ）。null＝今まで通り書き換える。
 *   keep_aix: ブレインが route="aix" で今の AIX を送ると決めた（TWO_STAGE_CHECK_QUESTION_KEEP_AIX・既定 on）
 *   brain_no_check_promise: ブレインの依頼に確認の約束が無い（BRAIN_DEMOTE_CHECK_PROMISE・既定 off）
 */
export function checkQuestionKeepSrc(i: { finalAix: string | null; rawAix: unknown; contract: unknown }, env: Env = typeof process !== "undefined" ? process.env : {}): { src: "keep_aix" | "brain_no_check_promise"; aix: string | null } | null {
  if (checkQuestionKeepAixOn(env) && brainChoseAixForQuestion(i)) return { src: "keep_aix", aix: i.finalAix };
  if (!demoteCheckPromiseOn(env)) return null;
  const c = i.contract as { asks?: unknown } | null;
  const asks = c && Array.isArray(c.asks) ? (c.asks as Ask[]) : [];
  if (!asks.length || contractHasCheckPromise(asks)) return null;
  // ブレイン自身の生の AIX（空なら返信）。場面の信号が置いた 物件確認した 等は使わない（ブレインの答えのまま）
  const raw = String(i.rawAix ?? "").trim();
  return { src: "brain_no_check_promise", aix: /^(?:|null|none|undefined)$/i.test(raw) ? null : normalizeAixActionKey(raw) };
}

/**
 * brain-core の check_question の2段の「ブレインのまま」の段を1文にする包み（TS2563: brain-core に if と分かれた代入を足さない）。
 *   当たらない番は受け取った値をそのまま返す。当たった番は demoted に積み、ログを出し、finalAix・twoStage・decisionSource を返す
 */
export function checkQuestionKeepStep<T extends { source: string }>(i: {
  twoStage: T | null; direct: boolean; postApply: boolean; finalAix: string | null; decisionSource: string | null;
  rawAix: unknown; contract: unknown; demoted: DemotedOverride[]; conversationId: string;
}, env?: Env): { finalAix: string | null; twoStage: T | null; decisionSource: string | null } {
  const same = { finalAix: i.finalAix, twoStage: i.twoStage, decisionSource: i.decisionSource };
  if (!i.twoStage || !/check_question/.test(i.twoStage.source) || i.direct || i.postApply) return same;
  const k = checkQuestionKeepSrc({ finalAix: i.finalAix, rawAix: i.rawAix, contract: i.contract }, env);
  if (!k) return same;
  addDemoted(i.demoted, { family: "two_stage_promise", src: `rule:two_stage_promise(check_question)/${k.src}`, would: "check", brain: `aix:${k.aix}` });
  console.log(JSON.stringify({ tag: "brain:check-question-keep-aix", conversationId: i.conversationId, aix: k.aix, why: k.src }));
  return { finalAix: k.aix, twoStage: null, decisionSource: i.decisionSource ?? "llm" };
}
