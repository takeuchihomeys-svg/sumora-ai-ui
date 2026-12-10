// app/lib/promise-restate.ts — 下書きが「前にこちらがした約束」をもう一度言い直しているかを見分ける（純関数・LLM なし・既定 off）
//
// 2026-11-21 作業員K2（台帳 #442「2通目や次の返信で同じ事を何度も言う」・統括役の頼み）。
//   今朝の表（ai_reply_examples 979番）: 前の塊と同じ文を書いた番は AI の下書き 75・竹内さんたちが送った文 47・AI だけ 32。
//   AI だけ 32 のうち 15 が約束の言い直し（「ピックアップ出来次第お送りさせて頂きます」等を、前の番で言ったのにまた書く）。
//   竹内さんが同じ約束を言い直すのは、お客様が進み具合を聞いた（催促）時と、お客様が新しい条件・物件を足した時（その条件で探す約束＝新しい約束）だけ（0527d63f の分け）。
// 見分け方: draft-repeat.topicRepeats（前のこちらの文に同じ中身の約束がある下書きの約束の文）を元に、
//   ①お客様のこの番が催促（まだ・どうなり・進捗・いつ頃）→ 言い直してよい（reminder）
//   ②お客様のこの番が新しい条件・物件（条件の語・URL・号室・画像）→ 新しい約束（new_scope）
//   ③それ以外 → 約束の言い直し（restate）＝竹内さんは書かない
// 使い方（これから）: 書き手への注記（言い直さない約束の中身）か、最終チェックの印。出口で本文を消すのは監査で誤削除0を確かめてから。
// ■ スイッチ PROMISE_RESTATE_MARK: 既定 off（何もしない）／on（呼ぶ側が印・注記に使う）
// テスト: app/lib/__tests__/promise-restate.test.ts（実物の言い回しを伏せた形）
import { topicRepeats, promiseTopics, splitSentencesJa, type PromiseTopic } from "@/app/lib/draft-repeat";
import { stagedOnGlobal } from "@/app/lib/staged-global";

type Env = Record<string, string | undefined>;
export function promiseRestateMarkOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-12-11 作業員D（統括役・(b)）: 段の表は 12/09 から all なのに env だけで読んでいて効いていなかった（根本①）→段階で読む
  return stagedOnGlobal("PROMISE_RESTATE_MARK", env);
}

const REMINDER_RE = /まだ(?:です|でしょう|ですか|かな)|どう(?:なり|なって)|進捗|いつ頃|いつごろ|いつになり|ご連絡(?:まだ|お待ち)|待って(?:ます|います|おります)|その後/;
const NEW_SCOPE_RE = /https?:\/\/|号室|\[画像\]|家賃|万円|間取り|[1-5]\s*(?:LDK|DK|K)|ワンルーム|エリア|駅|徒歩|築|ペット|駐車場|オートロック|バス.?トイレ|独立洗面|カウンターキッチン|条件|に変更|も(?:探して|見たい|いい)|他(?:に|の)(?:物件|お部屋)/;

export type RestateKind = "restate" | "reminder" | "new_scope";
export type RestateHit = { kind: RestateKind; topic: PromiseTopic; sentence: string; ref: string; back: number };

/**
 * @param draft 下書き
 * @param priorOurTexts 前のこちらの通（新しい順・AIX の文を含む）
 * @param customerTurn お客様のこの番の発言（束）
 */
export function promiseRestates(draft: string, priorOurTexts: ReadonlyArray<string>, customerTurn: ReadonlyArray<string>): RestateHit[] {
  const reps = topicRepeats(draft, priorOurTexts.map((text, i) => ({ text, back: i + 1 })));
  if (!reps.length) return [];
  const cust = customerTurn.join("\n").normalize("NFKC");
  const kind: RestateKind = REMINDER_RE.test(cust) ? "reminder" : NEW_SCOPE_RE.test(cust) ? "new_scope" : "restate";
  return reps.map((r) => ({ kind, ...r }));
}

const TOPIC_JA: Record<PromiseTopic, string> = { pickup: "物件のピックアップ", vacancy: "募集状況の確認", estimate: "御見積書", viewing: "内覧のご案内", mgmt: "管理会社への確認", screening: "審査", contact: "確認できた時のご連絡" };
/**
 * 注記に出す約束の中身（2026-11-21 夜 実物に当てた結果・scripts/audit-promise-restate.ts 30日 338番）:
 *   下書きが言い直した 47番のうち、送った文（竹内さんたち）も同じ中身を言い直した 31番・AI だけ 16番。中身ごとに
 *   確認できた時のご連絡（contact）: AI だけ 9・両方 2／管理会社（mgmt）: AI だけ 2・両方 0／審査（screening）: AI だけ 1・両方 0
 *   ピックアップ（pickup）: AI だけ 4・両方 15／内覧（viewing）: AI だけ 5・両方 11／募集状況（vacancy）: AI だけ 0・両方 4
 *   → ピックアップ・内覧・募集状況の約束は竹内さんたちも言い直す方が多い（言い直しを止めると外れる）ので注記に出さない。
 *     確認できた時のご連絡・管理会社・審査だけ（AI だけ 12・両方 2＝拾った物の 86% が AI だけ）。
 */
export const RESTATE_NOTE_TOPICS: ReadonlySet<PromiseTopic> = new Set<PromiseTopic>(["contact", "mgmt", "screening"]);
/**
 * 書く前の注記（下書きが無い所で使う・generate-reply の書き手への材料）。2026-11-23 作業員K2（台帳 #442）。
 *   前のこちらの通（新しい順）に RESTATE_NOTE_TOPICS の約束があり、お客様のこの番が催促でも新しい条件でもない時だけ、
 *   promiseRestateNote と同じ注記を返す。別の事を確かめる新しい約束まで止めないよう、注記に一言足す。
 *   見込み（30日 338番の当て・40fbbf6fc）: AI だけが言い直した 12番（確認できた時のご連絡 9・管理会社 2・審査 1）が対象。
 *   竹内さんたちも言い直した 2番は、この注記で外れうる側。
 */
export function promiseRestatePreNote(priorOurTexts: ReadonlyArray<string>, customerTurn: ReadonlyArray<string>): string {
  const cust = customerTurn.join("\n").normalize("NFKC");
  if (!cust.trim() || REMINDER_RE.test(cust) || NEW_SCOPE_RE.test(cust)) return "";
  const topics = new Set<PromiseTopic>();
  for (const p of priorOurTexts) for (const s of splitSentencesJa(p)) for (const t of promiseTopics(s)) if (RESTATE_NOTE_TOPICS.has(t)) topics.add(t);
  if (!topics.size) return "";
  const xs = [...topics].map((t) => TOPIC_JA[t]);
  return `【前にした約束（言い直さない）】${xs.join("・")}は前の通でもう約束している。この番は同じ約束を書き直さない（お客様が進み具合を聞いた時・新しい条件や物件を足した時だけ言い直す）。別の事を確かめる新しい約束は書いてよい。`;
}
/** 書き手への注記（restate だけ・RESTATE_NOTE_TOPICS の中身だけ・無ければ ""） */
export function promiseRestateNote(hits: ReadonlyArray<RestateHit>): string {
  const xs = [...new Set(hits.filter((h) => h.kind === "restate" && RESTATE_NOTE_TOPICS.has(h.topic)).map((h) => TOPIC_JA[h.topic]))];
  if (!xs.length) return "";
  return `【前にした約束（言い直さない）】${xs.join("・")}は前の通でもう約束している。この番は同じ約束を書き直さない（お客様が進み具合を聞いた時・新しい条件や物件を足した時だけ言い直す）。`;
}
