// scripts/lib/exam-switch-turns.ts — 作ったまま off のスイッチの「直したい外れの型」が本番で起きた番を、全部の記録から探す決まり（純関数・LLM 0）
//
// 2027-01-02 作業員W2（台帳 #2253 の5歩目・統括役の頼み・竹内さん 01/01 daf81c77「試験の部分もめっちゃこだわって、足りてない土台とかあるんやったら強化して」）。
//   on-ready の ①「効く問題の当て先が無い」49本（候補 144 のうち）を、台帳の題・次の一手から次の3つに分けた（SWITCH_EXAM_KIND）:
//     brain  … ブレインの一手（返信か AIX か・約束・材料の1行）を変える部品＝試験の問題（spec の accept）で測れる
//     writer … AIX の2通目・返信の文の書き方を変える部品＝一手の試験では測れない（文の試験の土台が要る）
//     tool   … 物差し・見張り・費用・片付け・物件出し・拡張など、ブレインの番に入らない道具
//   brain の型には、型の番を見つける網（SWITCH_TURN_TYPES）を置く。網はその部品が本番で使う判定（app/lib の関数・語の網）をそのまま使う
//   （写しを作らない＝部品の判定が変われば探し方も変わる）。
//
// 理解の書面（CLAUDE.md 8）
//   ① 形: 分かれ道＋合流。スイッチごとに「型の網 → 番の表に当てる → 外す門 → 今ある問題か → 新しい問題の元」。
//      分かれ道は (a) 今ある問題の番（結ぶだけ＝連携の切れ）／(b) 新しい番（竹内さんの番は竹内さんの一手を正解に・従業員と書き手なしは作り直す正解が要る＝ここでは作らない）。
//   ② 前提: 前＝番の表（<exam-cache>/full-record/turns.jsonl・竹内さんの全部の番・act＝竹内さんの一手）・spec.json・messages（お客様の通の字を網で絞って読む）。
//      後＝場面の地図 scene-map.json の only（off-backlog の効く問題の当て先）と brain-exam-add --add-batch の元。
//      例外: 申込の後・初回・続けての番（追客・ほかのスタッフの後）・取っておいた組（hold）・YUMA・一手が試験の符号にならない番は外す（exam-pick-turns の門と同じ）。
//      正解の直前にほかのスタッフの通がある番（#2254 のずれ）は外す＝問題はお客様の最後の通で切り、その次の通が竹内さんの正解。
//   ③ 入れ物: 網は型ごとの1行（語の下ごしらえ ilike・判定 test・番の表の合図 signal）。作る／数えるだけ（build）を行に持つ＝網が近い写しの型は数えるだけ。
//   ④ 竹内さんの言葉の言い直し: 「直す外れの型の本物の番が試験に無い」は、(a) 番は試験にあるのに当て先に結ばれていない と (b) 本当に無い に分けて数え、
//      (b) のうち竹内さんの番だけを正解つきの問題にする。一手の試験で測れない部品（書き手の文・道具）は「当て先が無い」と同じ数に混ぜない。
import { isGeneralMoveInQuestion } from "../../app/lib/general-movein-question";
import { isProratedAsk } from "../../app/lib/prorated-rent";
import { WORK_SUPPORT_ASK_RE } from "../../app/lib/two-stage";
import { OTHER_UNSENT_PROPERTY_RE } from "../../app/lib/cost-question-estimate";
import type { ExamSpec } from "../brain-exam-add";
import { acceptOfAct, PICK_TYPE, PICK_TAG, PICK_SOURCE, PICK_DEFAULT_DECISION } from "./exam-pick-turns";
import { solveEligible } from "./full-record-solve";
import { groupOfConv } from "./fit-loop";
import type { ProblemDecision } from "./exam-problem-decisions";

export type SwitchExamKind = "brain" | "writer" | "tool";
export const SWITCH_EXAM_KIND_JA: Readonly<Record<SwitchExamKind, string>> = {
  brain: "ブレインの一手・材料の部品（一手の試験で測れる）",
  writer: "AIX の2通目・返信の文の書き方の部品（一手の試験では測れない）",
  tool: "道具（物差し・見張り・費用・片付け・物件出し・拡張・試験）",
};
/** 01/02 の on-ready で「効く問題の当て先が無い」49本の分け（台帳の題・次の一手から。新しい行は足す・分けが変われば直す） */
export const SWITCH_EXAM_KIND: Readonly<Record<string, { kind: SwitchExamKind; why: string }>> = {
  COST_Q_OTHER_UNSENT: { kind: "brain", why: "費用の問いで見積を作るか・物件を頂くかの一手" },
  REAPPLY_FORM_ON_HAND_LINE: { kind: "brain", why: "申込から戻った番の返信の一手（申込の後に近い＝番が少ない）" },
  STAFF_CHECK_NOTE_MATERIAL: { kind: "brain", why: "スタッフの電話の控えをブレインの材料に" },
  SILENT_SINCE_OURS_LINE: { kind: "brain", why: "こちらの連絡の後の止まりの事実の1行（番は追客）" },
  CONDUCTOR_ACK_KEEP_FOCUS: { kind: "brain", why: "了承だけの番で開いた確認の約束を重点に" },
  AIX_LINK_TO_INTAKE: { kind: "brain", why: "入口の統括に場面ごとの AIX の割合の1行" },
  OVERDUE_NUDGE_RULE_LINE: { kind: "brain", why: "確認の約束の後の催促の番の一手" },
  AIX_CHECK_DIRECT_NOW: { kind: "brain", why: "資料に無い事の確認を約束を挟まずすぐ AIX に" },
  PRORATED_TARGET_WIDE: { kind: "brain", why: "日割の問いの材料の1行（当てる部屋を広げる）" },
  FOCUSED_ESTIMATE_LAST_SEND: { kind: "brain", why: "見積の当てる物件（主のお部屋が無い時）" },
  GENERAL_MOVEIN_ANSWER: { kind: "brain", why: "物件を指さない最短入居の問いを返信で答える一手" },
  PROPERTY_THREAD_SAME_BUILDING_FOCUS: { kind: "brain", why: "同じ建物の話の今の物件の読み" },
  BRAIN_PET_FALSE_WORDING: { kind: "brain", why: "ブレインの材料のペットの書き方" },
  BRAIN_DEMOTE_WORK_SUPPORT: { kind: "brain", why: "アリバイ会社の問いを AIX【確認した】に" },
  REPLY_NO_UNASKED_PROMISE_GAPS: { kind: "brain", why: "答えるだけの番に探す約束を足さない" },
  APPLICATION_LINE_STATUS_NEEDS_DOCS: { kind: "brain", why: "申込の状態でも書類が届くまでは申込前として開く（申込の線の近く）" },
  AIX_SECOND_LEAN: { kind: "writer", why: "AIX の2通目の入力を軽く" },
  AIX_SECOND_KNOWLEDGE: { kind: "writer", why: "2通目の文の知識" },
  AIX_SECOND_APPEAL_POINTS: { kind: "writer", why: "2通目の物件の良い所の並べ方" },
  SECOND_VACATING_ALL_AIX: { kind: "writer", why: "2通目に退去予定を渡す範囲" },
  COMPOSE_PHRASE_CATALOG_V2: { kind: "writer", why: "文の言い回しの帳面" },
  AIX_BRAIN_CONTRACT_TEMPLATE: { kind: "writer", why: "2通目の文の型" },
  AIX_SECOND_REREAD: { kind: "writer", why: "押された AIX を正として2通目を作る" },
  AIX_BRAIN_READ_CARD: { kind: "writer", why: "AIX ボタンの文作りにブレインの読み" },
  AIX_READ_CARD_NARROW: { kind: "writer", why: "2通目に渡す札を絞る" },
  PREF_MAP_RANK: { kind: "writer", why: "🌟の文にこだわりの地図" },
  PREF_MAP_EQUIP: { kind: "writer", why: "設備の希望の強さを文の材料に" },
  PROPERTY_UNDERSTAND_CARD: { kind: "writer", why: "物件ピックアップの2通目の物件ごとの欄" },
  PREF_MAP_AIX_ABOUT: { kind: "writer", why: "物件についての2通目の設備の先入れ" },
  PREF_MAP_AIX_PICKUP: { kind: "writer", why: "物件ピックアップの2通目にこだわりの1行" },
  AIX_RECOMMEND_ROOMS_JO: { kind: "writer", why: "物件オススメの2通目の広さの判定" },
  AIX_PICKUP_AREA_EXTRA_REASON: { kind: "writer", why: "物件ピックアップの2通目の足した場所の理由" },
  AIX_TIER_FIT_LINE: { kind: "writer", why: "2通目に物件が第何の段に合うか" },
  AIX_PROPERTY_FACTS_LINE: { kind: "writer", why: "物件オススメの2通目の資料の事実" },
  AIX_PROPERTY_FACTS_IMAGE: { kind: "writer", why: "物件オススメの2通目に画像の読みの設備" },
  AIX_TIERS_IMAGE_LAYOUTS: { kind: "writer", why: "2通目の段の照らしに画像の間取り" },
  AIX_HEARING_KNOWN_TIERS: { kind: "writer", why: "条件ヒアリングの導入文にもう聞いた条件" },
  AIX_REC_TIERS_MULTI: { kind: "writer", why: "物件オススメの2通目に物件ごとの段" },
  CONDITION_TIERS_IMAGE: { kind: "writer", why: "条件の段にお客様の画像の書き起こし（2通目の材料）" },
  AIX_BRAIN_AIM_NUDGE: { kind: "writer", why: "2通目の締めの前にブレインの狙い" },
  STAR_SENT_LIKE: { kind: "tool", why: "物件出しの🌟の並べ方" },
  SEARCH_NEXT_STEP: { kind: "tool", why: "拡張の次の検索の順" },
  BRAIN_BUDGET_AUTO_OPENAI: { kind: "tool", why: "費用の上限の自動の切り替え" },
  LEARN_DB_RETENTION_MODE: { kind: "tool", why: "拡張の学びの DB の片付け" },
  REPLY_MATCH_BURST_ROUTE: { kind: "tool", why: "返信の一致の物差し" },
  STAFF_TODO_FORMAT_V2: { kind: "tool", why: "やることリストの見た目" },
  LINE_WATCH_MONEY_SAME: { kind: "tool", why: "見張りの物差し（記録だけ）" },
  EXAM_LEDGER_CHECK_TASKS: { kind: "tool", why: "試験の会話にやることを写す試験の道具" },
  EXAM_SELECT_BY_MARK: { kind: "tool", why: "試験の問題を印で絞る試験の道具" },
};

/** 型の網（1行＝1つのスイッチの直したい外れの型） */
export type SwitchTurnType = {
  key: string; sw: string; ledger: number; ja: string;
  /** messages を絞る語（text ilike・どれか1つ） */
  ilike?: readonly string[];
  /** お客様の1通の判定（部品が本番で使う関数） */
  test?: (text: string) => boolean;
  /** 番の表の合図（full-record/turns.jsonl の signal）で探す型 */
  signal?: string;
  /** 新しい問題の元にする（false＝網が近い写し・番の形が問題にならない＝数えるだけ） */
  build: boolean;
  /** 試す決め（無ければ exam-pick-turns の既定 2c377b1d）。正解の1つ目がこの一手の時だけ付ける（違えば既定） */
  decision?: { kb: string; move: string; quote: string };
  note?: string;
};
export const COST_WORD_RE = /初期費用|見積|費用|いくら|おいくら|金額/;
export const WORK_VERIFY_RE = /アリバイ|在籍確認[^\n。？?]{0,4}代行|勤務先[^\n。]{0,12}(?:用意|工作|空欄)|お仕事(?:先|面)[^\n。]{0,8}(?:用意|サポート)/;
export const SWITCH_TURN_TYPES: readonly SwitchTurnType[] = [
  {
    key: "general_movein", sw: "GENERAL_MOVEIN_ANSWER", ledger: 1335, ja: "物件を指さない「最短でいつ入居」の問い",
    ilike: ["%入居%", "%住め%", "%引っ越%", "%引越%", "%住み始%"], test: (t) => isGeneralMoveInQuestion(t), build: true,
    decision: { kb: "a9f6477a", move: "返信", quote: "物件を指さない「最短でいつ入居できるか」は、その場で返信で目安を答える（探す・確かめるにしない）" },
  },
  { key: "prorated_ask", sw: "PRORATED_TARGET_WIDE", ledger: 1207, ja: "日割の問い", ilike: ["%日割%"], test: (t) => isProratedAsk(t), build: true },
  {
    key: "work_support", sw: "BRAIN_DEMOTE_WORK_SUPPORT", ledger: 1461, ja: "アリバイ会社（在籍確認の代行）・勤務先の用意の問い",
    ilike: ["%アリバイ%", "%勤務先%", "%お仕事%", "%在籍確認%"], test: (t) => WORK_SUPPORT_ASK_RE.test(t) || WORK_VERIFY_RE.test(t), build: true,
    note: "12/23 の決め 730c727e（AIX【確認した】）より前の竹内さんの返信は正解が決めと食い違う＝決めの門が外す",
  },
  {
    key: "cost_other_unsent", sw: "COST_Q_OTHER_UNSENT", ledger: 53, ja: "まだ送って頂いていない他の物件の費用の問い",
    ilike: ["%気にな%", "%見たい%", "%良さそう%", "%いいな%", "%検討して%"], test: (t) => OTHER_UNSENT_PROPERTY_RE.test(t) && COST_WORD_RE.test(t) && !/https?:\/\//.test(t), build: true,
  },
  {
    key: "check_direct", sw: "AIX_CHECK_DIRECT_NOW", ledger: 1188, ja: "資料に無い事（二人入居・ライフライン・入居者の条件）の問い",
    ilike: ["%二人%", "%2人%", "%同棲%", "%カップル%", "%ルームシェア%", "%ふたり%", "%ライフライン%", "%ガス%", "%電気%", "%水道%", "%子ども%", "%子供%", "%小学生%", "%未成年%"],
    test: (t) => /二人入居|2人入居|２人入居|二人で(?:住|入居)|ふたりで(?:住|入居)|同棲|カップル|ルームシェア|ライフライン|(?:ガス|電気|水道)[^。\n]{0,12}(?:会社|指定|契約|どこ|決ま)|(?:子ども|子供|小学生|未成年)[^。\n]{0,12}(?:入居|住め|可|OK|大丈夫|住んで)/.test(t) && /[？?]|ですか|ますか|でしょうか|可能|大丈夫|できます/.test(t),
    build: false, note: "本番の判定は場面の行の確認の種類（check_pattern）で、語の網は近い写し＝数えるだけ",
  },
  {
    key: "overdue_nudge", sw: "OVERDUE_NUDGE_RULE_LINE", ledger: 1183, ja: "確認の約束の後の催促",
    ilike: ["%まだ%", "%どうなり%", "%どうなって%", "%その後%", "%連絡%", "%返事%", "%確認%"],
    test: (t) => /まだ(?:ですか|でしょうか|かな)|どうなり(?:ました|ましたか)|どうなって(?:ます|いますか)|その後(?:いかが|どう)|確認(?:は|って)?[^。\n]{0,6}(?:取れ|どう)|(?:連絡|返事|返信)[^。\n]{0,6}(?:まだ|待って|頂け)/.test(t) && t.length <= 120,
    build: false, note: "約束が開いているかを見ていない近い写し＝数えるだけ",
  },
  { key: "silent_since_ours", sw: "SILENT_SINCE_OURS_LINE", ledger: 1152, ja: "こちらの連絡の後に止まってから戻った番（番の表の合図「返事が止まった」）", signal: "返事が止まった", build: false, note: "番は追客（続けての番）＝今の問題の作り方（お客様の最後の通で切る）では作れない" },
];

export type SwitchTurn = { conv: string; n?: number | null; at: string; scope?: string | null; status?: string | null; scene?: string | null; act?: string | null; handInvite?: string | null; writerLabel?: string | null; docsGate?: boolean | null; signal?: readonly string[] | null; joined?: string | null };
export const SWITCH_TURN_SKIP = {
  yuma: "YUMA（テストの会話）",
  scope: "申込の後",
  first: "初回",
  docs: "申込の書類の門",
  status: "作り直せない・一手が分からない",
  joined: "続けての番（追客・ほかのスタッフの後）",
  act: "一手が試験の符号にならない",
  hold: "取っておいた組（hold）",
} as const;
export type SwitchTurnSkip = (typeof SWITCH_TURN_SKIP)[keyof typeof SWITCH_TURN_SKIP];
const YUMA8 = "dd34f5b0";
/** 外す門（exam-pick-turns の pickSkipOf と同じ順の型＋初回・YUMA・申込の書類の門）。通れば null */
export function switchTurnSkipOf(t: SwitchTurn): SwitchTurnSkip | null {
  if (String(t.conv).slice(0, 8) === YUMA8) return SWITCH_TURN_SKIP.yuma;
  if (t.scope !== "in") return SWITCH_TURN_SKIP.scope;
  if ((t.n ?? 0) <= 1) return SWITCH_TURN_SKIP.first;
  if (t.docsGate) return SWITCH_TURN_SKIP.docs;
  if (!solveEligible(t as never)) return SWITCH_TURN_SKIP.status;
  if ((t.joined ?? "first") !== "first") return SWITCH_TURN_SKIP.joined;
  if (!acceptOfAct(t.act)) return SWITCH_TURN_SKIP.act;
  if (groupOfConv(String(t.conv).slice(0, 8)) === "hold") return SWITCH_TURN_SKIP.hold;
  return null;
}

/** お客様の1通（時刻）に当たる番＝同じ会話でその後の最初の送信（並びは時刻の順） */
export function turnOfHit<T extends { at: string }>(turnsAsc: readonly T[], hitAt: string): T | null {
  const h = Date.parse(hitAt);
  return turnsAsc.find((t) => Date.parse(t.at) > h) ?? null;
}
/** 今ある問題の番（お客様の時刻 at が lo より後・送信 hi まで） */
export function existingIdsOf(specOfConv: ReadonlyArray<{ id: string; at: string }>, loMs: number, hiMs: number): string[] {
  return specOfConv.filter((s) => { const a = Date.parse(s.at); return a > loMs && a <= hiMs; }).map((s) => s.id);
}

/** 新しい問題の元（brain-exam-add --add-batch の1行・id なし）。正解＝竹内さんがした一手 */
/** 正解が網の決めと食い違う番（竹内さんの一手が今の決めの一手と違う＝決めより前の番か、型の網が外れた番）。問題にせず名簿に残す。合えば null */
export function switchTurnConflictOf(ty: Pick<SwitchTurnType, "decision">, act: string | null | undefined): string | null {
  const accept = acceptOfAct(act);
  if (!accept?.length) return "一手が試験の符号にならない";
  if (ty.decision && accept[0] !== ty.decision.move) return `正解が今の決め（${ty.decision.kb}＝${ty.decision.move}）と食い違う`;
  return null;
}
export const SWITCH_TURN_ADDED_BY = "作業員W2 exam-switch-turns";
export function switchTurnSpecOf(ty: SwitchTurnType, r: { conv: string; custAt: string; act: string; scene?: string | null }): Omit<ExamSpec, "id"> {
  const accept = acceptOfAct(r.act) ?? [];
  const d = ty.decision && accept[0] === ty.decision.move ? ty.decision : { kb: PICK_DEFAULT_DECISION.kb, move: accept[0], quote: PICK_DEFAULT_DECISION.quote };
  const decisions: ProblemDecision[] = accept.length ? [{ kb: d.kb, move: accept[0], polarity: "allow", quote: d.quote }] : [];
  return {
    conv: r.conv, at: r.custAt, type: PICK_TYPE, accept, mustNot: [] as string[],
    why: `竹内さんの全部の記録の番（場面 ${r.scene ?? "なし"}）: ${ty.ja}に、竹内さんの一手 ${r.act}。正解は竹内さんがした一手（手で作らない）。${ty.sw}（#${ty.ledger}）の当て先（型の番を網で探した・LLM 0・scripts/exam-switch-turns.ts）`,
    tags: [PICK_TAG, `${PICK_TAG}:${ty.sw}`, "竹内さんの番", "書き手:竹内さん", ...(r.scene ? [`場面:${r.scene}`] : []), `当て先:${ty.sw}`],
    stage: "brain", source: `${PICK_SOURCE}・型の番の網（scripts/exam-switch-turns.ts）`, addedBy: SWITCH_TURN_ADDED_BY, decisions,
  } as Omit<ExamSpec, "id">;
}
