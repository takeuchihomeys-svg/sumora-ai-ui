// app/lib/answer-only-brain-note.ts — 答えるだけの番を、ブレインの番ごとの材料に1行で渡す（BRAIN_ANSWER_ONLY_NOTE・既定 off）
//
// 竹内さんの決め（2026-12-13・KB P1 1ce03414）: お客様の質問に答えるだけの番は、次の約束（ピックアップ・見積）を付けないのが基本。
//   付けるのはお客様が探してほしい・見積がほしいと言った時だけ。
//
// なぜ（作業員W4 12/13〜12/15・本番 line_watch_turns 30日）:
//   返信の番の頼まれていない約束の外れ75番のうち49番はブレインの本質（key_topics・reply_direction・turn_contract）から出ていた。
//   元の1つは brain-core の固定の前置き（STATIC_BRAIN_SYSTEM）のルール⑨「懸念→条件変換した再ピックアップ」。
//   例に「古さ・費用の高さ」があり、迷った時は「対象語と迷い語が同じ文にあれば当てる」ので、「結構古くないですか？」のような
//   ただの問いにも当たる（決まった手順の concernRepickupTarget は問いを外しているが、LLM の読みは外れる）。
//   書き手の側の REPLY_NO_UNASKED_PROMISE（no-unasked-promise.ts）は文だけを直し、ブレインの道（2段:pickup・後の property_send）は残る。
//
// 直し方（統括役 12/15 の案 (b)）: ルール⑨の文（固定の前置き）は変えない＝全問の録音・本番の1時間キャッシュを崩さない。
//   書き手と同じ見分け（answerOnlyTurn）を、番ごとの材料（customerStateBlockText）に1行で足す。当たらない番は空＝off と1文字も変わらない。
//
// ブレインの前はブレインの condition_change_type が無い。代わりに「お客様の発言に条件の語（家賃・万・LDK・築・徒歩・エリア…）がある」を
//   条件を言った番に数える（相場・古さ・理由・審査を聞く問いの時だけ当てる＝書き手の側の悪化 12→0 にした線と同じ・控えめな側）。
//
// 守る線（当てない番）: 探して・ありますか・紹介・でもいけ・増えます…（探す依頼）／探している事を本人が言った（「部屋探し中」「探そうと」・竹内さんの決め 12/23＝頼まれた側）／
//   見積・初期費用を聞いた（見積の約束は外さない）／
//   了承だけ・申込以降・持ち込み・条件を並べた・後の連絡／問いでない（「2階はちょっと不安です」＝本当の懸念はルール⑨のまま）／
//   ピックアップの約束が台帳で開いている（言い直しは別の決まり）＝その時はピックアップの但し書きを出さない。
//   確認の約束（資料に無い事の「確認させて頂きます」）は答えなので止めない（fca0a40e）。
//
// スイッチ: BRAIN_ANSWER_ONLY_NOTE（既定 off・switch-stage の名簿）。印: materialMarks.answer_only_note（足した番だけ）
// テスト: npx tsx app/lib/__tests__/answer-only-brain-note.test.ts
import { stagedOnGlobal } from "./staged-global";
import { answerOnlyTurn, hasConditionWords, type AnswerOnlyVerdict } from "./no-unasked-promise";

type Env = Record<string, string | undefined>;

export const answerOnlyBrainNoteOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("BRAIN_ANSWER_ONLY_NOTE", env);

export const ANSWER_ONLY_NOTE_HEAD = "【この番の読み（答えるだけの番）】";

export type AnswerOnlyBrainInput = {
  /** 未返信のお客様の発言（連投をつないだ物） */
  customerText: string | null | undefined;
  /** 画像がある番（画像だけの番は持ち込みの読みが別＝当てない） */
  hasImage?: boolean;
  ackOnly?: boolean;
  postApply?: boolean;
  openPickupPromise?: boolean;
  /** 開いているピックアップの約束の種類（new_arrival は言い直さない・a8a116e1） */
  openPickupKind?: "new_arrival" | "pickup" | null;
};

/** ブレインの前の見分け（書き手と同じ answerOnlyTurn。condition_change_type の代わりに条件の語） */
export function answerOnlyBeforeBrain(i: AnswerOnlyBrainInput): AnswerOnlyVerdict {
  const text = i.customerText ?? "";
  if (i.hasImage) return { answerOnly: false, asked: new Set(), why: "has_image" };
  return answerOnlyTurn({
    customerText: text,
    conditionPresented: hasConditionWords(text),
    ackOnly: !!i.ackOnly,
    postApply: !!i.postApply,
    openPickupPromise: !!i.openPickupPromise,
    openPickupKind: i.openPickupKind ?? null,
  });
}

/** 材料の1行（当たらない番・off は空）。中身は決まった文（LLM に選ばせない） */
export function answerOnlyBrainText(v: AnswerOnlyVerdict): string {
  // ルール⑨（ピックアップ）が狙い＝探す依頼がある番（台帳でピックアップの約束が開いている番を含む）は出さない
  if (!v.answerOnly || v.asked.has("pickup")) return "";
  const notAsked: string[] = ["お部屋をピックアップ・新着でお送りする約束（ルール⑨の再ピックアップを含む）"];
  if (!v.asked.has("estimate")) notAsked.push("御見積書を作成しお送りする約束");
  return `
${ANSWER_ONLY_NOTE_HEAD}お客様の最新の発言は問い（探す依頼の語は無い）。問いに事実で答える番として読み、${notAsked.join("・")}は key_topics・reply_direction・turn_contract に入れない（竹内さんの決め 1ce03414）。「引き続き新着で募集に出ましたらお送り」の続きの一言も入れない（a8a116e1）。ルール⑨は、問いでなく迷い・不満を言い切った番にだけ当てる。問いの答えが資料に無い時の「確認させて頂きます」は答えなので書いてよい。`;
}

/** brain-core の口（1行で呼ぶ・印も書く）。off・当たらない番は空 */
export function answerOnlyBrainLine(i: AnswerOnlyBrainInput, marks?: Record<string, number> | null, env?: Env): string {
  if (!answerOnlyBrainNoteOn(env)) return "";
  const s = answerOnlyBrainText(answerOnlyBeforeBrain(i));
  if (s && marks) marks.answer_only_note = s.length;
  return s;
}
