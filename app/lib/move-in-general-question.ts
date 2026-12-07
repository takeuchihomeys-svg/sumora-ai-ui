// app/lib/move-in-general-question.ts（純関数・サーバーの brain-core だけが読む）
//
// 2026-11-29 作業員A（台帳 #876・竹内さんの決め 11/29「その決まりでよい（推奨）」）:
//   お客様が物件を指さずに「最短でいつ入居できるか」と聞いた時は、その場で返信で目安を答える（探す・確かめるにしない）。特定の物件の入居日は確かめる。
//   竹内さん本人の 9/1 以降の番（本文を全部読んだ）: 物件を指さない入居時期の問い（cc657974 09-06・f568a14b 09-11・c024b7b9 10-20／10-26）は全部その場で目安
//   （「申込日から10日程」「お申込みから14日間程」「1週間〜2週間」）。物件を指す問い（fb8ab8d5「こちらの物件」・1191b1eb「ここは」＋引用・
//   a8c55dde URL・2cb0feb7「↑」＋物件名）は管理会社に確かめてから答えた。
//
// 【出所（#876 の外れ q065）】q065 の「最速で入居できるとしていつくらい」は手続きの質問の網（procedure-question の「最短」）に当たらず、
//   会社の事実も物件を指すかの読みも材料に届かなかった（原因1）。ブレインは 2段:pickup／2段:check に倒れた（1/4）。
//
// ここで作るのは「物件を指していない入居時期の問い」という**事実の1行だけ**（何をするかは書かない・決め直させない）。
//   物件を指すかは決まった計算: 引用返信・URL・号室／〇階・「ここ／こちら／この物件」等（procedure-question の PROCEDURE_POINTS_RE と同じ）・
//   「↑／上記／候補」・この会話の物件の名前（customer-state の建物名の先頭4字）。「どの物件も」は一般の問い。
//   ⚠ 直前にスタッフが物件を送ったかは使わない（一般の問い 4番のうち 3番は直前に物件か約束を送った後の問い＝送った事実では分けられない）。
// 切替: MOVE_IN_GENERAL_QUESTION_LINE（段階で読む・既定 off）。印 material_marks.move_in_general（1行を足した番の字数）。
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { EARLIEST_NOT_WIDE_RE, PROCEDURE_POINTS_RE } from "./procedure-question";

export function moveInGeneralQuestionLineOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("MOVE_IN_GENERAL_QUESTION_LINE", env, STAGE_OFF);
}

/** 「最短」の他に「最速・一番早く・早くて」も入居の時期の問いとして読む（q065「最速で入居できるとしていつくらい」） */
const FASTEST_MOVE_IN_RE = /(?:最短|最速|一番早く|いちばん早く|早くて)(?:で|の)?[^。\n？?]{0,14}(?:入居|住め|住む|入れ|引っ?越)|(?:最短|最速)入居日/;
/** 「いつから住めますか」「いつ頃入居できますか」 */
const SINCE_WHEN_RE = /(?:いつ|何日)(?:から|頃|ごろ|くらい|ぐらい)[^。\n？?]{0,6}(?:入居|住め|住む|入れ|引っ?越)/;
/** 問いの形（条件の用紙の「入居時期⇒最短」は問いではない） */
const ASK_FORM_RE = /[？?]|ますか|ですか|でしょうか|ますでしょう|いけますか|いつ|どの(?:くらい|ぐらい|位)|どれ(?:くらい|ぐらい|位)|何日/;
/** 物件を指す言い方（PROCEDURE_POINTS_RE に足す分） */
const EXTRA_POINTS_RE = /https?:\/\/|↑|上記|(?:第[一二三1-3]|本命の?)候補|候補の(?:物件|お部屋|部屋)/;
/** 日付の見込みを添えた問い（「いちばん早くて10月末入居ですか」「最短でも入居可能日は11月中旬でしょうか」）＝送った物件の資料の日付を聞いている（監査 749c5559 09-13・22b2511e 09-18） */
const DATE_GUESS_RE = /[0-9]{1,2}\s*月|[上中下]旬|月末|[0-9]{1,2}\s*\/\s*[0-9]{1,2}/;
/** 全部の物件についての問い（「どの物件もそうなんですが」）＝特定の物件を指していない */
const ALL_PROPS_RE = /どの(?:物件|お部屋|部屋)も|どれも|いずれも/;

/** 入居の時期を聞く問いか（行ごとに問いの形も見る） */
export function isMoveInTimingAsk(text: string | null | undefined): boolean {
  const t = String(text ?? "").normalize("NFKC");
  if (!t.trim() || EARLIEST_NOT_WIDE_RE.test(t)) return false;
  const lines = t.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  // ⚠ 手続きの質問の網（detectProcedureQuestion の move_in_lead）は使わない: 監査（9/1〜・639通）で「入居間に合いそうですか」（583171e6 11-25＝探す約束の進み具合）を拾った
  return lines.some((l) => (FASTEST_MOVE_IN_RE.test(l) || SINCE_WHEN_RE.test(l)) && ASK_FORM_RE.test(l));
}

/** 特定の物件を指しているか（決まった計算） */
export function moveInAskPointsToProperty(i: { text: string | null | undefined; quoted?: boolean; propertyNames?: readonly (string | null | undefined)[] }): boolean {
  if (i.quoted) return true;
  const t = String(i.text ?? "").normalize("NFKC");
  const flat = t.replace(/\s+/g, "");
  // 「どの物件も」の文の中の「ここ」等は指していない扱い（全部の物件の話）。URL・引用は上で先に見る
  const body = ALL_PROPS_RE.test(t) ? t.replace(/どの(?:物件|お部屋|部屋)も|どれも|いずれも/g, "") : t;
  if (EXTRA_POINTS_RE.test(body) || DATE_GUESS_RE.test(body)) return true;
  if (PROCEDURE_POINTS_RE.test(body)) return true;
  for (const n of i.propertyNames ?? []) {
    const head = String(n ?? "").normalize("NFKC").replace(/\s+/g, "").slice(0, 4);
    if (head.length >= 3 && flat.includes(head)) return true;
  }
  return false;
}

/** ブレインへ渡す事実の1行（当たらなければ空）。何をするかは書かない */
export function moveInGeneralQuestionLine(i: { text: string | null | undefined; quoted?: boolean; propertyNames?: readonly (string | null | undefined)[] }): string {
  if (!isMoveInTimingAsk(i.text)) return "";
  if (moveInAskPointsToProperty(i)) return "";
  return "【お客様の問いの形（事実）】入居の時期（最短でいつ入居できるか）を聞く問いで、特定の物件を指していない（物件名・号室・URL・引用・「ここ／この物件」等の言い方が無い）。";
}
