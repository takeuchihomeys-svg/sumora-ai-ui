// app/lib/general-movein-question.ts（純関数・DB/ネットに触れない）
// ═════════════════════════════════════════════════════════════════════════════
// 2026-12-09 作業員F（台帳 #876・竹内さんの決め 11/29 fact_general_movein_question・KB a9f6477a）:
//   物件を指さない「最短でいつ入居できますか」は、その場で返信で目安（「お申込日から10日程」「1〜2週間」）を答える。探す・確かめるの2段にしない。
//   特定の物件の入居日を聞かれた時だけ確かめる（AIX・管理会社）。
//   実物 q065（会話 cc657974・09/05）「ありがとうございます\n最速で入居できるとしていつくらいになりそうですか？」:
//     竹内さん「最短でのご入居日は物件の室内状況、審査状況によりますが、お申込日から10日程でご入居できます！！」（返信）。
//     ブレインは依頼を about=vacancy・route=promise（管理会社に確認）と書き、two-stage が募集状況の確認（check）→ A1 で AIX【物件確認した】直接（今の main で 1/4）。
//   外れの元②場面の読み違い（物件を指していないのに物件の募集状況の確認と読んだ）。送った物件も持ち込みも無い番。
//   直し（スイッチ GENERAL_MOVEIN_ANSWER・段の表・既定 off。off は1字も変えない）:
//     入口: ブレインの材料に「物件を指していない入居時期の問い」の事実の1行（決め直させない置き方・決めるのはブレイン）
//     出口: それでも2段の募集状況の確認（check・聞かれた事の確認を含む）に倒れた番だけ、2段と AIX 直接を外して返信にする。
//       物件を指すかは決まった計算: 今の番に画像・URL・引用が無い・指し示しの語（この物件・ここ・そちら・号室…）が無い・
//       今の番の前 72時間にこちらが物件を送っていない（送った直後の「いつ入居できますか」は送った物件を指す主語の抜けの恐れ＝外す）。
// ═════════════════════════════════════════════════════════════════════════════
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const generalMoveInAnswerOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("GENERAL_MOVEIN_ANSWER", env, STAGE_OFF);

/** 最短・最速の入居の時期を聞く形 */
const MOVEIN_ASK_RE = /(?:最短|最速|一番早く|いちばん早く|早くて|早ければ|最も早く)[^。\n？?]{0,20}(?:入居|住め|住み始め|引っ?越|入れ)|(?:入居|住め|引っ?越し?|入れ)[^。\n？?]{0,16}(?:最短|最速|いつ|何日|何週|どのくらい|どれくらい|どれぐらい|どのぐらい)/;
const QUESTION_RE = /[？?]|ですか|ますか|でしょうか|かな|そうですか/;
/** 物件を指す語（1件を指す・名指し・号室・URL） */
const POINT_RE = /この(?:物件|マンション|お?部屋|建物)|その(?:物件|マンション|お?部屋|建物)|ここ|そこ|そちら|こちらの|こちらは|あちら|号室|https?:\/\/|[0-9０-９]{3,4}(?:号|室)|[ァ-ヶー]{4,}[一-龥]{0,4}(?:の|は|って|も)|[A-Za-zＡ-Ｚａ-ｚ]{4,}|(?:階|番目|番上|番下)の|やつ|(?:上|下)の(?:物件|お?部屋)/;
/** 費用の問い（「最短入居いくら」＝入居時期ではなく費用）は外す */
const COST_RE = /いくら|費用|[0-9０-９,，]+\s*円|見積/;

/** お客様の文が物件を指さない入居時期の問いか（文だけで見る） */
export function isGeneralMoveInQuestion(text: string | null | undefined): boolean {
  const own = String(text ?? "").normalize("NFKC").split(/\r?\n/).filter((l) => !/^\s*\[(?:画像|ファイル|動画|スタンプ)\]/.test(l)).join("\n");
  if (!own.trim()) return false;
  if (!MOVEIN_ASK_RE.test(own) || !QUESTION_RE.test(own)) return false;
  return !POINT_RE.test(own) && !COST_RE.test(own);
}

export type GeneralMoveInTurnInput = {
  text: string | null | undefined;
  /** 今の番に画像（物件の画像・スクショ）がある */
  hasImage: boolean;
  /** 今の番に引用（物件カードへの返事）がある */
  quoted: boolean;
  /** 今の番の最初のお客様の発言の時刻 */
  turnStartAt: string | null;
  /** こちらが最後に物件を送った時刻（送った物件の記録の一番新しい sent_at） */
  lastPropertySentAt: string | null;
};
const RECENT_SENT_MS = 72 * 3600_000;
/** この番が物件を指さない入居時期の問いか（決まった計算） */
export function isGeneralMoveInTurn(i: GeneralMoveInTurnInput): boolean {
  if (i.hasImage || i.quoted) return false;
  if (!isGeneralMoveInQuestion(i.text)) return false;
  // 「どの物件も」「一般的に」等の全体を言う言い方（q490）は、送った直後でも物件を指していない
  if (i.lastPropertySentAt && !/どの(?:物件|お?部屋)も|どこも|どれも|一般的に|基本的に|普通は|大体|だいたい/.test(String(i.text ?? ""))) {
    const t0 = i.turnStartAt ? Date.parse(i.turnStartAt) : Date.now();
    const s = Date.parse(i.lastPropertySentAt);
    if (Number.isFinite(s) && Number.isFinite(t0) && s <= t0 && t0 - s < RECENT_SENT_MS) return false;
  }
  return true;
}

/** brain-core の材料から入力を組む（messages は新しい順・今の番＝最後のスタッフ発言より後のお客様の発言） */
export function generalMoveInInputOf(
  msgsNewestFirst: ReadonlyArray<{ sender: string; text: string | null; created_at: string; quoted_message_id?: string | null }>,
  turn: { text: string | null | undefined; hasImage: boolean },
  sentAts: ReadonlyArray<string | null | undefined>,
): GeneralMoveInTurnInput {
  const cur: typeof msgsNewestFirst[number][] = [];
  for (const m of msgsNewestFirst) { if (m.sender !== "customer") break; cur.push(m); }
  const ats = sentAts.filter((x): x is string => !!x && Number.isFinite(Date.parse(x))).sort((a, b) => Date.parse(a) - Date.parse(b));
  return {
    text: turn.text, hasImage: turn.hasImage, quoted: cur.some((m) => !!m.quoted_message_id),
    turnStartAt: cur.length ? cur[cur.length - 1].created_at : null,
    lastPropertySentAt: ats.length ? ats[ats.length - 1] : null,
  };
}

/** ブレインへの材料の1行（off・当たらない時は空） */
export function generalMoveInMaterial(i: GeneralMoveInTurnInput, env?: Env): { line: string; marks: Record<string, number> } {
  if (!generalMoveInAnswerOn(env) || !isGeneralMoveInTurn(i)) return { line: "", marks: {} };
  const line = "\n\n【物件を指していない入居時期の問い（決定論の読み）】お客様の今の発言は、物件を指さずに最短の入居の時期を聞いている（画像・引用・物件名・「この部屋」等の指し示しが無く、直前72時間にこちらが送った物件も無い）。"
    + "竹内さんの決め（11/29）: この問いはその場で返信で目安を答える（実際の送信の形「最短でのご入居日は物件の室内状況、審査状況によりますが、お申込日から10日程でご入居できます！！」・1〜2週間の幅でよい）。"
    + "管理会社に確認する約束・物件の募集状況の確認（AIX【物件確認した】）にしない。特定の物件の入居日を聞かれた時だけ確かめる。同じ発言の他の依頼（探す約束の続き等）は今まで通り。";
  return { line, marks: { general_movein_material: 1 } };
}

/**
 * 出口: 2段の募集状況の確認（check）に倒れた番を返信にするか。
 * check の verdict（source が two_stage_promise(check) / (check_question)）の時だけ・持ち込みの番は外す。
 */
export function generalMoveInExit(i: GeneralMoveInTurnInput & { verdictKind: string | null | undefined; verdictSource: string | null | undefined; brought: boolean }, env?: Env): boolean {
  if (!generalMoveInAnswerOn(env)) return false;
  if (i.brought || i.verdictKind !== "check") return false;
  if (!/^rule:two_stage_promise\((?:check|check_question)\)$/.test(String(i.verdictSource ?? ""))) return false;
  return isGeneralMoveInTurn(i);
}

/** 出口で返信にした時の返信の方向（ブレインの reply_direction の前に足す） */
export const GENERAL_MOVEIN_REPLY_DIRECTION = "物件を指していない最短の入居時期の問いには、その場で目安を答える（「最短でのご入居日は物件の室内状況、審査状況によりますが、お申込日から10日程でご入居できます！！」の形・管理会社に確認すると保留しない・物件の募集状況の確認の約束をしない）。";

/** brain-core の材料（新しい順の発言・今の番・送った物件）から入力を組む（brain-core では式の中で呼ぶだけ） */
export function generalMoveInFrom(
  msgsNewestFirst: ReadonlyArray<{ sender: string; text: string | null; created_at: string; quoted_message_id?: string | null }>,
  turn: { text: string | null | undefined; hasImage: boolean; nonPropertyImagesOnly?: boolean },
  sentProps: ReadonlyArray<{ shared_only?: boolean | null; sent_at?: string | null }>,
): GeneralMoveInTurnInput {
  return generalMoveInInputOf(msgsNewestFirst, { text: turn.text, hasImage: turn.hasImage && !turn.nonPropertyImagesOnly }, sentProps.filter((p) => !p.shared_only).map((p) => p.sent_at));
}

/**
 * 2026-12-09 作業員F: 出口の置き場（aix-follows-contract.alignAixToContract の中で呼ぶ・brain-core の大きな関数は TS2563 の余白が無い）。
 *   物件を指さない入居時期の問いの番で、ブレインの依頼が「物件を指さない問い」だけ（property が空・探す条件でない・AIX の依頼でない）なら返信にする。
 *   ブレインが探す依頼（about=search_condition）を一緒に書いた番は変えない（探す約束の道のまま）。
 */
export function generalMoveInAlignToReply(
  input: GeneralMoveInTurnInput | null | undefined,
  asks: ReadonlyArray<{ route?: unknown; about?: unknown; aix?: unknown; property?: unknown }>,
  env?: Env,
): boolean {
  if (!input || !generalMoveInAnswerOn(env) || !isGeneralMoveInTurn(input)) return false;
  if (!asks.length || asks.length > 2) return false;
  return asks.every((a) => !String(a.property ?? "").trim() && a.about !== "search_condition" && a.route !== "aix");
}
