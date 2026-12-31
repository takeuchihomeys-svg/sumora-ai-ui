// app/lib/turn-contract.ts — この番の「本質の仕様」（ブレインが決める・返信の最上位の決まり）（純関数・DB/LLM なし）
//
// 2026-10-08 竹内さん「頼まれている事の本質を理解できていない可能性が高い…ブレインが本質判断も一任できているか。そうすれば的外れが起きるはずがない」
//   ＋「もう言った事を言わないは人間の営業マンなら当たり前…他にも AI ならではのギャップがあるのでは」＋「とにかくここの部分も徹底的に強化する。細部までこだわる」
//
// 実測（不一致 194番を1番ずつ読んだ・中身の差 112番・scratchpad r12/r13）: ブレインが読み違えた A≒41／ブレインは正しいのに別の層に負けた B≒34・D≒15／材料が届かない C≒20。
//   それまでの作りでは「何に答える・何を約束する・何を言わない」をブレインが決めていなかった:
//   ①effectiveReplyDirection は早い者勝ちの型でブレインの方向は11番目 ②brain-specific-note は「型とぶつかる時は型を優先」
//   ③確認の約束の可否は語の正規表現（confirmation-context） ④【永久ルール（最上位・絶対厳守）】 ⑤最終チェックの書き直しがブレインの判断を見ない
// → この番の依頼の一覧と、それぞれの答え方（返信／約束／AIX／触れない）・言ってはいけない事・閉じる番か・もう言った事・決まった事を1つにし（これ）、
//   生成・確認の約束の関門・最終チェックの書き直しは全部これに従う（竹内さん Q1「本質を勝たせる・安全の線は上」）。
//   型・学習ルール・手本は「形」（開口語・字数・言い回し・締め）だけを決める。
// ⚠ ブレインが勝たない物（安全の線）: スタッフだけが知る事（空き・金額・内覧の確定・管理会社の回答 等＝aix-content-gate・staff-confirm-facts・AIX_BOUNDARY_*）・NG 物件・個人情報。
// 11巡目との関係（10/08）: reply-style-r11 の「質問は答えから（sceneStyleNote）」「直前2通の約束を繰り返さない（noRepeatNote）」は、本質がある番ではここに1つにまとめる
//   （leadWith・alreadySaid＝repeatCandidates をそのまま使う）。本質が無い番（夜の見送り・古い判断）は11巡目の注記のまま。
// 戻す: TURN_CONTRACT=off（全部）／TURN_CONTRACT_CONFIRM_GATE=off（確認の約束の関門だけ旧の語判定）／TURN_CONTRACT_FINAL_CHECK=off（最終チェックの書き直しの見送りだけ）
// テスト: app/lib/__tests__/turn-contract.test.ts

import { sendSequenceRule } from "./send-sequence";
import { askPartsSplitOn, askPartsRule, normalizeAskParts, ASK_PARTS_FIELD, type AskPart } from "./ask-parts"; // 11/13 作業員7b: 依頼を部分に分ける（ASK_PARTS_SPLIT・既定 off）
import type { RequestItem, RequestTopic, RequestAbout } from "./request-ledger";
import { ABOUT_VALUES, ABOUT_JA, topicOfAbout, aboutPromptValues } from "./request-ledger";
import { alreadySaidAllowance, ackFormBrainEnabled, normalizeAckForm, ackFormContractLine, isCompactWaitLine, ackFormFollowEnabled, ackFormDropTopic, type AckForm } from "./repeat-brain-align";
import { promiseTopics } from "./draft-repeat";
import { renderPrioritiesNote, type PriorityItem } from "./brain-priority";
import { renderMessagePlanNote, type MessagePlan } from "./message-plan";
import { guarantorWordingOn, guarantorWordingLine } from "./decisions-1103";
import { truncateAtBoundary } from "./brain-strategy-note";
import { composeDecidedOn, askPartsOf, CERTAINTY_JA } from "./compose-decided";
import { answerSourceLabel } from "./answer-source";
import { closeOnlyShape } from "./ack-form-takeuchi";
import { brainDeepCheckGapEnabled, BRAIN_DEEP_CHECK_ASK_FIELD, BRAIN_DEEP_CHECK_RULE } from "./brain-deep-check";
import { estimatePromiseFirstOn, replaceOnce } from "./estimate-promise-first"; // 2026-12-24 作業員W1（#1491・ce45f2ac・ESTIMATE_PROMISE_FIRST 既定 off・読み込み時の定数）

/** 1つの依頼への答え方 */
export type AnswerRoute =
  | "reply"     // 返信の本文で答える（会話・資料・会社の事実・一般的な事で答えられる）
  | "promise"   // 約束の返信（確認・作成・探す・交渉）→ 結果は後で AIX
  | "aix"       // AIX の番（スタッフだけが知る事）。返信は受けの一言だけ
  | "none";     // 触れない（もう答えた・お客様が自分でやる・触れない方がよい）

export type ContractAsk = {
  quote: string;
  topic: RequestTopic;
  kind: "request" | "question" | "concern" | "report" | "feeling";
  route: AnswerRoute;
  /** 答えの要点（reply）・約束の中身（promise）。60字まで */
  answer: string | null;
  basis: "conversation" | "material" | "company_fact" | "general" | "judgement" | null;
  /** route=aix の時の AIX（aix-catalog の鍵: "ボタン" か "ボタン/ピッカー"） */
  aixKey: string | null;
  /** 2026-10-15 軸（axis-brain-1015）: 何について・どの物件の・いつの・誰の事か・条件の向き（ブレインが決める・TURN_CONTRACT_AXIS=off で出さない） */
  axis?: AskAxis | null;
  /** 2026-11-13 作業員7b: 依頼の部分（今言える部分と確認が要る部分・ASK_PARTS_SPLIT=on の時だけ） */
  parts?: AskPart[];
};

/** 何について（about）: 種類と道を決めるのは語の網ではなくこれ（定義は request-ledger＝画面からも読む・ここは型の別名） */
export type AskAbout = RequestAbout;
export { ABOUT_VALUES, ABOUT_JA, topicOfAbout };
export type AskWhen = "now" | "viewing_day" | "after_move" | "future";
export type AskWhose = "customer" | "other_applicant" | "company";
export type AskPolarity = "add" | "relax" | "remove" | "ng";
export type AskAxis = { about: AskAbout; property: string | null; when: AskWhen | null; whose: AskWhose | null; polarity: AskPolarity | null };

/** 軸の欄を出させる（既定 on・TURN_CONTRACT_AXIS=off で前の形） */
export function turnContractAxisEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.TURN_CONTRACT_AXIS ?? "").trim().toLowerCase() !== "off";
}

export type TurnContract = {
  asks: ContractAsk[];
  leadWith: number | null;
  closeOnly: boolean;
  mustNot: string[];
  /** こちらから添える提案（抑える・オンライン内見・室内の撮影 等）。返信で消さない・最終チェックの段階の指摘で消させない（刺さりの基準の担当からの穴 10/08） */
  proposals: string[];
  alreadySaid: string[];
  settled: string[];
  feeling: { kind: FeelingKind | null; acknowledge: boolean };
  humanChecks: HumanCheckId[];
  /** 2026-10-13: 前の約束への了承の返事（ブレインが決めた時だけ・ACK_FORM_BRAIN=on）。receive_only＝受けだけ／wait_line＝待ちの形の短い1文 */
  ackForm?: AckForm | null;
  /** 2026-10-15 review: ackForm を本質の側の出口（答えの要点を外す・足させる指摘を見送る・確認の約束の指摘を見送る）にも当てる番か＝お客様の今の発言が了承だけの番（generate-reply が isAckOnlyTurn で立てる）。ack_form は「質問あり」「急ぎ」の番にも出うるので、中身のある番では立てない */
  ackFollow?: boolean;
  /** 2026-10-15 軸: 今の状況（ブレインが短く・例「2番手で申込＋並行して探す・お客様承諾済み」「物件確認の結果は募集に出ていない」）。無ければ null */
  situation?: string | null;
  /** 2026-10-16 この発言の背景（ブレインの答える前の整理・BRAIN_TURN_BACKGROUND=off で無し） */
  background?: string | null;
  /** 2026-10-16（事例 f）: 了承だけの番の、まだ果たしていない探す約束（brain-core の決まった処理）。ブレインが wait_line の時、待ちの1文を新着の形にする */
  openSearch?: string | null;
  /** 2026-12-13 作業員W1（VIEWING_ACK_DATE_CLOSE・既定 off）: 決まった内覧がこれからの了承だけの番の日付つきの締め（viewing-ack-date-close・無ければ今の締め） */
  viewingClose?: string | null;
  /** brain＝今の番を見たブレイン／ledger＝決定論の一覧だけ（予備） */
  source: "brain" | "ledger";
  /** 2026-10-23 優先順位の段（BRAIN_PRIORITY_STEP=on・ブレインの番だけ）: 聞かれた事・伝える事の順位と扱い（brain-priority.ts） */
  priorities?: PriorityItem[];
  /** 2026-10-28 1通の計画（BRAIN_MESSAGE_PLAN=on・ブレインの番だけ・message-plan.ts）。ある時は priorities の行の代わりに計画の行を出す */
  messagePlan?: MessagePlan;
};

export type FeelingKind = "anxious" | "apologetic" | "hurried" | "disappointed" | "positive";

/** 人の営業なら当たり前にする／しない事（194番の不一致の型・件数は scratchpad r13 の集計） */
export type HumanCheckId =
  | "H3_answer_first" | "H4_no_unasked_promise" | "H1_no_repeat" | "H9_feeling" | "H2_no_ignore"
  | "H14_exhausted" | "H5_close" | "H8_received" | "H7_consistent" | "H13_settled"
  | "H14_concern_to_action" | "H14_returning" | "H12_time";

export const HUMAN_CHECK_JA: Record<HumanCheckId, string> = {
  H3_answer_first: "聞かれた事に一番先に答える（前置き・別の話から入らない）",
  H4_no_unasked_promise: "頼まれていない確認・約束・説明を足さない（一般的な事・会社の事実で答えられる事を確認の約束にしない）",
  H1_no_repeat: "こちらがもう言った事を繰り返さない",
  H9_feeling: "気持ち（不安・恐縮・謝罪・落胆）を一言で受ける",
  H2_no_ignore: "お客様が言った事（条件・名前・日程）を落とさない・聞き返さない",
  H14_exhausted: "今の条件の物件は出し切った＝AIX【全力サポート】の番（本文に『改めてピックアップ』も『新着が出次第』も書かない）",
  H5_close: "返事の要らない番は短く閉じる（新しい約束・提案を足さない・『また連絡します』に押さない）",
  H8_received: "送ってくれた物（画像・URL・資料）を受け取った事に触れる",
  H7_consistent: "前にこちらが言った日付・金額・物件と食い違わない",
  H13_settled: "決まった事（内覧の日時・申込）を蒸し返さない",
  H14_concern_to_action: "不安・不満を次の手（交渉・探し方）に変える",
  H14_returning: "前にやり取りのある方を初回（はじめまして）扱いしない",
  H12_time: "時刻・曜日・相手の都合に合わせる（社内で済む事に『明日一番で管理会社』と書かない）",
};

export function turnContractEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}, override?: string | null): boolean {
  if (override === "off") return false;
  if (override === "on") return true;
  return (env.TURN_CONTRACT ?? "").trim().toLowerCase() !== "off";
}
export function turnContractConfirmGateEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.TURN_CONTRACT_CONFIRM_GATE ?? "").trim().toLowerCase() !== "off";
}
export function turnContractFinalCheckEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.TURN_CONTRACT_FINAL_CHECK ?? "").trim().toLowerCase() !== "off";
}

// ── ブレインへの指示（brain-core の出力の指定に入れる文）───────────────────────
/** 2026-10-15 軸（axis-brain-1015）: asks の1件ずつに足す欄（追加の LLM 呼び出しなし） */
export const BRAIN_AXIS_ASK_FIELD = `"about": "${aboutPromptValues().join("|")}（何について${aboutPromptValues().includes("move_in") ? "・move_in＝入居の時期（最短の入居・いつから入れる・住める）。設備・間取りにしない" : ""}）", "property": "どの物件の事か（会話・送った束に出た表記のまま。「ここ」「こちら」は引用・直前の送付の束から1件に決める。物件の話でなければ null）", "when": "now|viewing_day|after_move|future（いつの事か）", "whose": "customer|other_applicant|company（誰の事か）", "polarity": "add|relax|remove|ng|null（探す条件の変化の時だけ。add=足す・relax=ゆるめる（〜じゃなくてもいい）・remove=外す・ng=避けたい）"`;

/**
 * 2026-10-18 竹内さん 10/16「予算オーバーの別物件の依頼は AIX のピックアップで返す。この場面は物件オススメ／ピックアップ／全力サポートの3択で選べるように」。
 *   戻す BUDGET_OVER_PICKUP_CHOICE=off（受けて次の手だけ＝10/15 の形）
 */
const BUDGET_OVER_NEXT_RULE = (typeof process !== "undefined" ? (process.env.BUDGET_OVER_PICKUP_CHOICE ?? "") : "").trim().toLowerCase() === "off"
  ? ""
  : "。予算オーバーで別の物件を求められた（「他にありますか」「もう少し安い所」等）番は、本文の約束で返さず AIX【物件ピックアップした】（property_send）で返す。この場面は aix=property_send・alt_actions に property_recommendation と zenryoku_support を入れて、物件オススメ／物件ピックアップ／全力サポート の3択の札でスタッフが選べるようにする（送れる物件が無い時は全力サポートを主に）";
/** 軸の決め方（竹内さんの実送信の例・2026-10-15 の7件の原因調べから） */
export const BRAIN_AXIS_RULES = `- ★軸（何について・どの物件の・いつの・誰の事か）は語ではなく文の意味で決める。種類・道・材料・確認事項はこの軸に従う（語の網は候補の目安）:
  ・内覧の日が決まった後の「駐車場は近くのパーキングでよろしいですか」＝about=viewing_day・when=viewing_day（内覧当日の来方。物件の駐車場の空きではない）→ 返信（会社の事実「車で来る時」）。竹内さん「はい😊！！近くのコインパーキングにお停め頂けますと幸いです！！」の形
  ・束（資料・見積書・室内イメージの URL）を送った直後の「ここって洗面台とトイレ一緒な感じですか」＝about=property_equipment・property=引用した／直前に送った束の物件 → 資料（【送った束】・物件資料の読み取り）で答える。資料に無い時だけ確認の約束
  ・送った物件への「予算オーバーです」＝about=reaction_to_sent・property=その物件（探す条件の言い直しではない＝登録の条件は変えない）。竹内さんは「ご査収頂きありがとうございます」で受けて次の手${BUDGET_OVER_NEXT_RULE}
  ・「ペット可じゃなくてもいい」＝about=search_condition・polarity=relax（ペット可を外す。NG にしない）。「共益費込み10万」＝家賃の上限は共益費込みの額
  ・スタッフの文の「1番手の方審査否決…」は他の申込者の事（whose=other_applicant）。お客様の審査の事と取り違えない
  ・「4月等の繁忙期より今の方が家賃安いですか」＝about=company（一般の傾向）→ 返信で答える（会社の事実「繁忙期」・なぜそうなのかを入れる）
  ・募集に出ていない／空きが無いと伝えた後の「ありがとうございます！」＝about=reaction_to_sent・situation に「物件確認の結果は募集に出ていない」→ 受け＋何卒（内覧・申込に誘わない${(typeof process !== "undefined" ? (process.env.UNAVAILABLE_ACK_SUPPORT ?? "") : "").trim().toLowerCase() === "off" ? "" : "・竹内さん 10/16: 締めに「ご条件に合ったお部屋が見つかるまで全力でサポートさせて頂きます」の姿勢を入れる"}）
- situation: 今の状況を短く（例「2番手で申込＋並行して探す・お客様承諾済み」）。2番手の申込と並行探しをお客様が承諾した番は、申込フォーマットと「〇〇号室をお申込し、並行してお部屋お探しさせて頂きます」の番。`;
/**
 * 2026-10-16 竹内悠馬「どの物件のことを、どんな背景・意図で言っているかを読む」「隙のない精度の高い考え」（答える前に整理する）:
 *   turn_contract の先頭に background（この発言の背景＝なぜ今これを言ったか・これまでの流れを1〜2文）を書かせてから asks・route を決めさせる。
 *   同じ言葉でも背景で答えが変わる（こちらが数分前に送った物件の「気になります」＝内覧へ／お客様が持ち込んだ物件の「気になります」＝募集状況の確認）。
 *   画面のメモの帯（気持ち・見立て）にも1行で出す（suggested_aix_meta.turn_background）。追加の LLM 呼び出しなし。戻す BRAIN_TURN_BACKGROUND=off
 */
export function turnBackgroundEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.BRAIN_TURN_BACKGROUND ?? "").trim().toLowerCase() !== "off";
}
export const BRAIN_BACKGROUND_FIELD = `"background": "答える前に書く。この発言の背景（なぜ今これを言ったか・これまでの流れ＝審査否決・内覧の予定・こちらが送った物件・お客様が送った物件・お客様の事情・気持ち）を1〜2文・80字以内。例「審査否決の後で代理契約を気にし、月末の退去に間に合うか焦って物件を何件も送っている」「数分前にこちらが送った2件のうち1件を引用して気に入った（初期費用は伝え済み）」。推測で事情を作らない"`;
export const BRAIN_BACKGROUND_RULE = `- background（答える前の整理）: 先に background を書き、asks の property・route はその背景を踏まえて決める。同じ言葉でも背景で答えが変わる（こちらが今送った物件への「気になります」は内覧・費用の次の一手／お客様が持ち込んだ物件への「気になります」は募集状況の確認）。不安・焦りの背景（審査否決の後・退去日が迫る）の番は feeling を付ける。`;
/** ブレインの JSON に足す欄の説明（brain-core の出力の指定・今回の発言の層の出力の指定の両方に入れる） */
export const BRAIN_TURN_CONTRACT_FIELD = `"turn_contract": {${turnBackgroundEnabled() ? `${BRAIN_BACKGROUND_FIELD}, ` : ""}"asks": [{"quote": "お客様の今の連投の依頼・質問・懸念を1つずつ（お客様の言葉・40字以内）", "kind": "request|question|concern|report|feeling", "route": "reply|promise|aix|none", "answer": "reply なら答えの要点・promise なら約束の中身（40字以内）・aix/none は null", "basis": "conversation|material|company_fact|general|judgement", "aix": "route=aix の時だけ AIX のキー（上の能力マップ）。他は null"${askPartsSplitOn() ? `, ${ASK_PARTS_FIELD}` : ""}${turnContractAxisEnabled() ? `, ${BRAIN_AXIS_ASK_FIELD}` : ""}${brainDeepCheckGapEnabled() ? `, ${BRAIN_DEEP_CHECK_ASK_FIELD}` : ""}}], "lead_with": "先に答える asks の番号（0始まり）か null", "close_only": "true/false", "must_not": ["この返信で言ってはいけない事（最大4件・各20字）"], "proposals": ["こちらから添える提案（お申込みでお部屋を抑える・オンライン内見・室内の撮影 等。お客様の事情と刺さり具合で・最大2件・各30字。無ければ []）"], "feeling": {"kind": "anxious|apologetic|hurried|disappointed|positive|null", "acknowledge": "true/false"}${turnContractAxisEnabled() ? `, "situation": "今の状況を40字以内で（何がどこまで進み・お客様が何を承諾し・こちらが何を約束しているか。例「2番手で申込＋並行して探す・お客様承諾済み」「物件確認の結果は募集に出ていない」）"` : ""}${ackFormBrainEnabled() ? `, "ack_form": "receive_only|wait_line|null（【前の約束への了承】の材料がある番だけ。無ければ null）"` : ""}}`;

/**
 * 2026-10-18 弱い所B（q113「（待ち合わせの後の）承知しました」・q172 物件を1件送った後の「ありがとうございます💦」）: 閉じる番の answer の決まり。
 *   旧「受けの一言だけ（前にした約束・予定・日付を言い直さない）」は竹内さんの決定 3696fe20（了承だけは「はい😊！！」＋（約束の待ち か お気軽に）＋何卒）と
 *   実送信（q113 竹内さん「それでは〇/〇 〇:〇〇より何卒よろしくお願い致します」・q172「気になる点等出てきましたら何時でもお気軽にご連絡ください！！…募集に出次第お送り」）に反し、
 *   ブレインが真ん中の1文を落としていた（道は合うが依頼の抜け）。新しい約束・提案・物件を足さない線と、同じ約束・日付を2回目以降に言い直さない線は残す。
 *   戻す CLOSE_ONLY_MIDDLE_LINE=off（旧の1行）
 */
function closeOnlyAnswerRule(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if ((env.CLOSE_ONLY_MIDDLE_LINE ?? "").trim().toLowerCase() === "off") return "- close_only=true の番の answer は受けの一言だけ（前にした約束・予定・日付を言い直さない＝もう言った事）。";
  return "- close_only=true の番の answer は受けの一言＋竹内さんの真ん中の1文（決定 3696fe20「はい😊！！」＋1文＋何卒）: 内覧・待ち合わせが決まった直後の了承＝確定した日時で「それでは〇/〇 〇:〇〇より何卒よろしくお願い致します」（日時の確かめの1回だけ）／物件・資料を送った後のお礼＝送った直後（その後こちらがまだ会話文を送っていない）なら「お手隙の際にご査収ください」・送った物をもう話した後なら「気になる点等出てきましたら何時でもお気軽にご連絡ください」（新着を待つ番は「募集に出次第お送り」も）／まだ果たしていない約束への了承＝待ちの形の1文（ack_form で receive_only を選んだ番は受けの一言だけ）。新しい約束・提案・物件は足さない。同じ約束・日付を2回目以降に言い直さない。"
    // 10/18 試験（q172 物件1件＋「お気に召されましたらご案内」の直後の「ありがとうございます💦」）でブレインが「内覧を暗に希望」と読み AIX 内覧調整を選んだ回があった（決定 a7a7ae4c: 物件に触れないお礼だけは刺さっていない＝内覧に誘わない）
    + "物件を送った直後のお礼だけ（物件名・中身・内覧に触れない）は内覧の希望ではない＝close_only の返信（内覧調整の AIX にしない）。"
    // 2026-10-21 竹内さん A2・A3: ピックアップ・確認・見積・交渉の約束の直後のお礼・了承は約束を果たす AIX（answerableDirectRule の★）＝待ちの形の1文の返信にしない
    + ((env.ACK_AFTER_PROMISE_REPLY ?? "").trim().toLowerCase() !== "on" ? "ただしピックアップ・確認・見積・交渉の約束の直後のお礼・了承は close_only にせず約束を果たす AIX（下の★）。" : "");
}

// ─── 2026-12-24 作業員W1（#1491・竹内さんの決め ce45f2ac「初期費用はどれくらい？」「見積も見せて」は、返信（作成してお送りします）→あとで AIX【見積書】）───
//   ESTIMATE_PROMISE_FIRST（既定 off・読み込み時の定数＝名簿の loadTimeOnly）: on の時だけ、下の off の文の見積の部分を差し替える（off の文はそのまま＝1字も変えない）。
//   持ち込みの物件の見積（2つ目の★の前半・brought_estimate）は変えない。決まりと理由は app/lib/estimate-promise-first.ts
/** ①の★（退役した A1 5aa28356 の文）: 見積・初期費用と estimate_sheet を外す（空き・設備・条件は変えない）・見積は約束の側（下の費用の★）へ */
export function epfAnswerable(on: boolean, off: string): string {
  if (!on) return off;
  let t = replaceOnce(off, "（空き状況・募集状況・見積・初期費用・設備・入居条件・内覧できるか）", "（空き状況・募集状況・設備・入居条件・内覧できるか）");
  t = replaceOnce(t, "route=\"aix\"（空き・設備・条件＝property_check_result／費用・見積＝estimate_sheet）にする", "route=\"aix\"（空き・設備・条件＝property_check_result）にする");
  return replaceOnce(t, "約束（promise）は探す・交渉する・撮影する・退去予定の内覧開始日など", "約束（promise）は探す・交渉する・撮影する・退去予定の内覧開始日・見積（初期費用・見積の問いは下の費用の★＝約束の返信が先）など");
}
/** 持ち込みの★の最後の「こちらが送った物件の空き・見積の問いは上の★のまま route=aix」: 見積を外す（持ち込みの中身は変えない） */
export function epfBrought(on: boolean, off: string): string {
  if (!on) return off;
  return replaceOnce(off, "こちらが送った物件の空き・見積の問いは上の★のまま route=\"aix\"。", "こちらが送った物件の空きの問いは上の★のまま route=\"aix\"（費用・見積の問いは下の費用の★＝約束の返信が先）。");
}
/** 2通の★の「AIX の中身だけで答えが決まる事（その物件の空き・見積の金額）」: 見積の金額を外す */
export function epfTwoMessage(on: boolean, off: string): string {
  if (!on) return off;
  return replaceOnce(off, "AIX の中身だけで答えが決まる事（その物件の空き・見積の金額）は route=\"aix\" のまま。", "AIX の中身だけで答えが決まる事（その物件の空き）は route=\"aix\" のまま（見積・初期費用は費用の★＝約束の返信が先）。");
}
/** 費用の★（11/06 sentCostEstimateRule）: 送った物件でも約束の返信が先 → 後で AIX【見積書送る】（ce45f2ac の言葉） */
export function epfSentCost(on: boolean, off: string): string {
  if (!on) return off;
  const t = replaceOnce(off, "送った物件で御見積書をまだ送っていない番は、約束を挟まず route=\"aix\"・aix=estimate_sheet（about=property_cost・property にその物件名）。",
    "送った物件で御見積書をまだ送っていない番も、まず返信（御見積書を作成しお送りします）→ 後で AIX【見積書送る】（竹内さん 12/16 ce45f2ac「「初期費用はどれくらい？」「見積も見せて」は、返信（作成してお送りします）→あとで AIX【見積書】」・見積は数分で済む確かめと違い約束の返信を先に挟む）: route=\"promise\"・aix は空・about=property_cost・property にその物件名・answer は「最大限割引した初期費用の御見積書を作成してお送りする」。約束の後のお礼・了承と催促の番は上の★（約束を果たす AIX【見積書送る】）。");
  return replaceOnce(t, "竹内さんの一手（8/27・こちらが送った Zeus難波CUBE 1103号室の後の「初期費用119.000円ですか？」）: AIX【見積書送る】→「初期費用176,180円となります！！\\nZeus難波CUBE 1103号室最大限割引しました初期費用の御見積書となります！！」。",
    "約束の返信の形（30日の本番で見積書の AIX の前にスタッフが送った文）: 「最大限割引させて頂いた初期費用の御見積書を作成しお送りさせて頂きます！！」→ 見積書ができたら AIX【見積書送る】で金額を送る。");
}

/**
 * 2026-10-21 竹内さん A1「すぐAIXでかえす」（設計知見 5aa28356・10/02「いつも約束を先に」を改める）:
 *   管理会社に確かめれば分かる問い（空き状況・見積・設備・条件）は約束（promise）を挟まず route="aix"（物件確認した／見積書送る）。
 *   戻す TWO_STAGE_ANSWERABLE_DIRECT=off（two-stage の answerableDirectEnabled と同じスイッチ）
 * 2026-10-21 竹内さん A2「AIXでおくる」・A3「物件確認した」（決定 C『短く返信』を改める）: 約束の直後のお礼・了承だけの番は、約束を果たす AIX。
 *   戻す ACK_AFTER_PROMISE_REPLY=on（決定 C の返信に戻す・ack-exhausted-reply）
 */
export function answerableDirectRule(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  const lines: string[] = [];
  const epf = estimatePromiseFirstOn(env); // 2026-12-24 作業員W1（#1491・ESTIMATE_PROMISE_FIRST 既定 off）: on の時だけ見積・初期費用を★から外す（下の epfAnswerable／epfBrought・off は1字も変えない）
  if ((env.TWO_STAGE_ANSWERABLE_DIRECT ?? "").trim().toLowerCase() !== "off") {
    lines.push(epfAnswerable(epf, "- ★管理会社に確かめれば分かる問い（空き状況・募集状況・見積・初期費用・設備・入居条件・内覧できるか）は、確認の約束（promise）を挟まず route=\"aix\"（空き・設備・条件＝property_check_result／費用・見積＝estimate_sheet）にする。スタッフが確かめてその AIX で結果を送る（竹内さん 10/21・実送信もすぐ AIX が多数）。約束（promise）は探す・交渉する・撮影する・退去予定の内覧開始日など、すぐには結果が出ない事だけ。会話・送った資料・会社の事実で答えられる事は今まで通り reply。"));
    // 2026-11-05 竹内さん No.42 (c)（KB cf241dbd）: お客様が送ってきた物件は確認の約束 → AIX（既定 off・TWO_STAGE_BROUGHT_PROMISE=on の時だけ1行・off は1字も変えない）
    if ((env.TWO_STAGE_BROUGHT_PROMISE ?? "").trim().toLowerCase() !== "off") {
      lines.push(epfBrought(epf, "- ★ただしお客様が送ってきた（持ち込みの）物件の空き・募集状況・見積は、route=\"promise\"（「お送り頂きました物件の募集状況確認させて頂きます」の確認の約束）にし、結果はその後に AIX【物件確認した／見積書送る】で送る（竹内さん 11/05 No.42 (c)「物件を送ってきた時は約束して AIX から送る」）。こちらが送った物件の空き・見積の問いは上の★のまま route=\"aix\"。持ち込みとは、お客様が今の連投で URL・画像・物件名を自分で送ってきた物件だけ（こちらが送った物件・ピックアップの中の物件への「気になります」「ここいいですね」は持ち込みではなく送った物件への反応＝about=reaction_to_sent・確認の約束にしない）。"));
    }
  }
  if ((env.ACK_AFTER_PROMISE_REPLY ?? "").trim().toLowerCase() !== "on") {
    lines.push("- ★こちらの約束の直後にお客様がお礼・了承（「ありがとうございます」「よろしくお願いします」）だけを言った番は、返信で締めず約束を果たす AIX にする（竹内さん 10/21）: ピックアップの約束の後＝物件ピックアップした（property_send）／物件オススメ（property_recommendation）・確認・交渉の約束の後＝property_check_result・見積の約束の後＝estimate_sheet。close_only の受けの返信にしない。");
  }
  return lines.join("\n") + (lines.length ? "\n" : "");
}

/**
 * 2026-11-05 竹内さん（KB P1 b834d9f0「返信と AIX を分けて2通で答える」＋追記「複雑な番は AIX → AIX テンプレート → 返信の3通」）:
 *   竹内さんが AIX → 続けて返信 で答えた番 52 のうち、ブレインの asks に返信と AIX の両方があったのは 8（10/06〜・作業員7）。
 *   AIX の番でも、同じ連投の返信で答えられる質問を別の ask に書かせる（後ろの通で答える席＝two-message-plan）。
 *   既定 off（TWO_MESSAGE_PLAN=on の時だけ1行足す・off は1字も変えない・静的な前置きなので on でも並びは崩れない）
 */
/**
 * 2026-11-05 弱い所 343（作業員7・統括役の決め 3）: 文を書く AIX の番に、ブレインが確認の約束（promise）を足して2通にする。
 *   竹内さん本人の送信: 電話の AIX「審査通過するにあたりまして5分程お電話でお打ち合わせ…」（q332）・保証会社の AIX「保証会社は全保連となります…出来る限りのサポート」（q333）・
 *   待ち合わせの AIX「8日2物件ご案内させて頂きます」（q331）＝受け止めと答えを AIX の文の中で済ませた1通。
 *   既定 on（11/05・止める TWO_MESSAGE_TEXT_AIX_ROUTE=off＝1字も足さない）
 */
function textAixRouteRule(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if ((env.TWO_MESSAGE_TEXT_AIX_ROUTE ?? "").trim().toLowerCase() === "off") return ""; // 11/05 統括役の決め: tm6 悪化0・余計な2通目 35%→27% で既定 on（止める TWO_MESSAGE_TEXT_AIX_ROUTE=off）
  return "- ★文を書く AIX（電話・保証会社・内覧調整・待ち合わせ場所・当日の挨拶）で答えが決まる依頼は、確認の約束（route=\"promise\"）にせず route=\"aix\"（その AIX のキー）にする。その AIX の文の中で受け止めと答えを済ませる（竹内さん: 審査の相談→AIX【電話】「5分程お電話でお打ち合わせ」／審査が通るか→AIX【保証会社】「保証会社は〇〇となります…サポート」／もう1件も行けるか→AIX【待ち合わせ場所】「2物件ご案内」）。確認の約束は、管理会社に確かめないと答えが出ない事（空き・設備・入居日）だけ。\n";
}
/**
 * 2026-11-05 弱い所 343 の原因2（q332・作業員7）: ブレインが審査の相談（お客様自身の事情で借りられるか）に物件確認の約束（property_check_result・「確認しご連絡」）を付ける。
 *   竹内さん本人の90日（お客様自身の事情＋借りられるか・審査が通るかの問い 9番）: 返信で答えた（代理契約・保証人で通過の可能性・サポート）5・AIX【電話】が先 1・
 *   別の依頼の AIX（見積書・内覧調整）が先 2・確認の約束 0。＝審査の相談は管理会社に確かめる事ではない。
 *   既定 off（SCREENING_CONSULT_NO_CHECK=on の時だけ1行・off は1字も変えない）
 */
function screeningConsultRule(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if ((env.SCREENING_CONSULT_NO_CHECK ?? "").trim().toLowerCase() !== "on") return "";
  return "- ★お客様自身の事情（無職・収入・夜職・学生・ブラック・滞納 等）で借りられるか・審査が通るかの相談は、管理会社に確かめる事ではない＝確認の約束（route=\"promise\"・物件確認した）にしない。route=\"reply\" で答えとサポートの約束（代理契約・保証人・通りやすい保証会社で審査通過できるようサポート）を返す（竹内さん 90日 9番中 返信5・確認の約束0）。詳しい打ち合わせが要る時だけ AIX【電話】（竹内さん「審査通過するにあたりまして5分程お電話でお打ち合わせ」）。\n";
}
/**
 * 2026-11-06 弱い所 351（q055・作業員7・統括役の決め ③）: こちらが送った束・オススメの中の物件への「気になります」だけの反応を、ブレインが確認の約束（promise）・AIX【物件確認した】に寄せる。
 *   竹内さん本人の90日（送った束の中の物件に「気になります」「気に入りました」だけが返ってきた番 6・空き／費用／日時の問いの混ざる番は除く）:
 *   内覧の誘い 5（返信「ご査収頂きありがとうございます…よろしければご都合よろしいお日にちにお部屋ご案内」3・AIX【内覧調整】2）・AIX【見積書送る】1・確認の約束 0。
 *   既定 on（11/06・止める SENT_REACTION_VIEW_INVITE=off＝1字も足さない）
 */
export function sentReactionInviteOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.SENT_REACTION_VIEW_INVITE ?? "").trim().toLowerCase() !== "off"; // 11/06 統括役の決め: sr3-both 悪化0・誘いが過半数で既定 on（止める SENT_REACTION_VIEW_INVITE=off）
}
/**
 * 2026-11-06 統括役の頼み: 送った物件への反応の番で、内覧の誘いを返信（この網）と AIX【内覧調整】（ブレイン・2通の組み立て）が別々に持っていた。
 *   竹内さん本人の6番の分け目＝10/02「こちらから出す候補は直近の空いている日を3つ」の後は空室なら AIX【内覧調整】（10/15・10/18）／それより前は返信（9/04・9/10・9/19＝1件は退去予定）。
 *   on の時は、空室・退去予定とも AIX【内覧調整】で誘う（退去予定は内覧できる時期を AIX の中で・統括役の決め 11/06＝竹内さん 10/09 の新しい方の決め）。既定 on（11/06・止める VIEW_INVITE_ONE_PLACE=off）
 */
/**
 * 2026-11-06 統括役の頼み（作業員7）: 送った物件への「気になります」だけの番で、AIX の地図の除外（SENT_REACTION_VIEW_INVITE）があってもブレインが見積書を選ぶ（q055）。
 *   AIX の地図の estimate_sheet の1行に、読み方と竹内さんの一手（10/15 AIX【内覧調整】）を1組で足す。11/10 既定 on（止める SENT_REACTION_NO_ESTIMATE=off）・AIX の地図（brain-core の estimate_sheet）の同じ1組は外し、この turn-contract の SENT_REACTION の行だけに
 */
export function sentReactionNoEstimateOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.SENT_REACTION_NO_ESTIMATE ?? "").trim().toLowerCase() !== "off"; // 11/10 作業員7b: sne2-on 確かな悪化0・道/本質の悪化0（本質 8/12→10/11）で既定 on・AIX の地図の同じ1組は外した（止める SENT_REACTION_NO_ESTIMATE=off）
}
export function viewInviteOnePlaceOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.VIEW_INVITE_ONE_PLACE ?? "").trim().toLowerCase() !== "off"; // 11/06 統括役の決め: vio2-on 悪化0で既定 on（止める VIEW_INVITE_ONE_PLACE=off）
}
export function sentReactionInviteRule(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if (!sentReactionInviteOn(env)) return "";
  // 2026-11-06 統括役の頼み（q055 のぶつかり）: 誘いを1か所で決める（VIEW_INVITE_ONE_PLACE=on の時だけ・既定 off は今の返信の誘いのまま）
  if (viewInviteOnePlaceOn(env)) return "- ★こちらが送った物件（送った束・オススメの中の物件）に「気になります」「ここいいですね」「気に入りました」とだけ返ってきた番（空き・費用・日時の問いが無い）は、管理会社に確かめる事も AIX で送る結果も無い＝確認の約束・御見積書の約束（route=\"promise\"）にも AIX【物件確認した】にもしない（御見積書はお客様が費用を聞いた時・送ってきた時だけ）。about=reaction_to_sent で内覧に誘う。誘い方はここで1つに決める: 空室・退去予定とも AIX【内覧調整】（route=\"aix\"・aix=viewing_invite）で誘う。空室なら直近の空いている日の候補を出し、退去予定なら内覧できる時期を AIX の中で添える（退去予定の内覧はスタッフだけが知る中身＝竹内さん 10/09）。返信の締めの内覧の訴求は重ねない（竹内さん本人の90日 6番: 10/02 に候補日は直近の3つを出すと決めてからの番は AIX【内覧調整】2／それより前は返信 3・見積書 1・確認の約束 0）。空き・費用・日時を聞かれた時は上の★のまま。" + (sentReactionNoEstimateOn(env) ? "読み方の念押し: 費用の問いが無い「気になります」は気に入った表明で、見積の依頼ではない＝aix に estimate_sheet（AIX【見積書送る】）も入れない（竹内さん本人の6番で見積書は1番だけ＝費用に触れた番）。竹内さんの一手（10/15・送った物件を引用して「こちらの物件気になります」）: AIX【内覧調整】「かしこまりました😊！！〇〇よろしければ〇〇さんご都合よろしいお日にちにお部屋ご案内させて頂きます！！直近ですと〇/〇(〇) 〇:〇〜〇:〇にてご案内可能です！！」。" : "") + "\n";
  return "- ★こちらが送った物件（送った束・オススメの中の物件）に「気になります」「ここいいですね」「気に入りました」とだけ返ってきた番（空き・費用・日時の問いが無い）は、管理会社に確かめる事も AIX で送る結果も無い＝確認の約束・御見積書の約束（route=\"promise\"）にも AIX【物件確認した】にもしない（御見積書はお客様が費用を聞いた時・送ってきた時だけ）。about=reaction_to_sent・route=\"reply\" で「ご査収頂きありがとうございます」＋その物件を「よろしければご都合よろしいお日にちにお部屋ご案内させて頂きます」と内覧に誘う（竹内さん本人の90日 6番: 内覧の誘い 5・見積書 1・確認の約束 0）。空き・費用・日時を聞かれた時は上の★のまま。\n";
}
/**
 * 2026-11-06 弱い所 342（q141・作業員7・統括役の頼み）: 内覧の時刻だけ決まり、行き先（物件）が未定の番を AIX【待ち合わせ場所】にする。
 *   竹内さん本人の90日: こちらが枠を出した後にお客様が時刻を決めた番 24 のうち、AIX【待ち合わせ場所】17（どれも行き先の物件が決まっていた）・返信 5。
 *   お客様が「行きたい場所決まったら言います」「お気に召されたお部屋」と行き先を決めていない番（10/12 q141・9/17）は返信で受けた（待ち合わせの住所を出せない）。
 *   内覧の段階（feedback_viewing_flow_stages）: 内覧調整 → 日にち決定 → 待ち合わせ場所＝確定（行き先が要る）。既定 on（11/06・止める VIEWING_TIME_ONLY_NO_MEETING=off）
 */
export function viewingTimeOnlyNoMeetingOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.VIEWING_TIME_ONLY_NO_MEETING ?? "").trim().toLowerCase() !== "off"; // 11/06 統括役の決め: vto3-on 悪化0・q141 返信 3/4 で既定 on（止める VIEWING_TIME_ONLY_NO_MEETING=off）
}
export function viewingTimeOnlyRule(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if (!viewingTimeOnlyNoMeetingOn(env)) return "";
  return "- ★内覧の時刻だけ決まり、お客様自身が「行きたい場所決まったらまた言います」「どこにするか考えます」と行き先をまだ決めていないと言った番（日にちの変更・時刻の返事だけの番は当てない）。読み方: 「行きたい場所が決まったら言います」は、お客様が先に回した話＝その ask は route=\"none\"（今の番の約束にも AIX にもしない）。時刻の ask だけ route=\"reply\" で受け、aix は空（AIX【待ち合わせ場所】は行き先が決まってからの段＝内覧調整→日にち決定→待ち合わせ場所）。竹内さんの一手（10/12・本日17時の枠を出した後に「17時からお願いします！／行きたい場所決まったらまた言います！」と来た番の実際の返信）: 「かしこまりました😊！！\\n行きたいお部屋が決まりましたら、ご連絡ください！！\\n本日は何卒よろしくお願い致します！！」。行き先が決まっている番は今まで通り AIX【待ち合わせ場所】。\n";
}
/**
 * 2026-11-06 弱い所 299（作業員7・統括役の頼み）: 費用の問いで、どの物件の費用か（送った物件か持ち込みか）が決まらずに見積書の AIX か返信かに揺れる。
 *   竹内さん本人の90日（費用を聞かれた番）: 送った物件・まだ御見積書なし 60＝見積書の AIX が先 31・見積の約束 14・その他の返信 15／
 *   お客様が送ってきた物件 87＝見積の約束 43・AIX が先 23・その他 19／物件の指定なし 45＝その他の返信（初期費用を抑える等）28・AIX 10。
 *   今日の型（q174・q008・q141）: 読み方と竹内さんの一手を1組で渡す。既定 on（11/06・止める SENT_COST_ESTIMATE_AIX=off）
 */
export function sentCostEstimateAixOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.SENT_COST_ESTIMATE_AIX ?? "").trim().toLowerCase() !== "off"; // 11/06 統括役の決め: sce-on2 悪化0・q084 上がりで既定 on（止める SENT_COST_ESTIMATE_AIX=off）
}
export function sentCostEstimateRule(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if (!sentCostEstimateAixOn(env)) return "";
  return epfSentCost(estimatePromiseFirstOn(env), "- ★費用の問い（初期費用・いくら・見積）は、先に「どの物件の費用か」を決める。読み方: 主語が無くても、直前にこちらが送った物件（引用・物件名・送った束の中の1件）を指していれば「送った物件の費用」。送った物件で御見積書をまだ送っていない番は、約束を挟まず route=\"aix\"・aix=estimate_sheet（about=property_cost・property にその物件名）。お客様が今の連投で送ってきた物件なら上の★（見積の約束）のまま。物件の指定が無い費用の問いは返信（初期費用を抑える一言）。竹内さんの一手（8/27・こちらが送った Zeus難波CUBE 1103号室の後の「初期費用119.000円ですか？」）: AIX【見積書送る】→「初期費用176,180円となります！！\\nZeus難波CUBE 1103号室最大限割引しました初期費用の御見積書となります！！」。\n");
}
/**
 * 2026-11-07 統括役の頼み（作業員7・P0 8805bd74）: 申込の意思の番で、ブレインが AIX【申込】を先に選ぶ（今週の見張り 11番中 合ったのは 2〜3）。
 *   竹内さん本人の200日 21番: 返信で受けた 16・申込の AIX を先に 4。入居希望日が無ければ返信で聞き、フォーマットは後の番。読み方と竹内さんの一手を1組で渡す。
 *   11/10 既定 on（止める APPLY_INTENT_REPLY_FIRST=off）
 */
export function applyIntentReplyFirstOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.APPLY_INTENT_REPLY_FIRST ?? "").trim().toLowerCase() !== "off"; // 11/10 作業員7b: air-on 確かな悪化0・道/本質の悪化0（本質 4/12→5/12）で既定 on（止める APPLY_INTENT_REPLY_FIRST=off）
}
export function applyIntentReplyFirstRule(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if (!applyIntentReplyFirstOn(env)) return "";
  // 2026-11-11 作業員3（A2・弱い所 280/386/452/473）: 分かれ目は入居希望日でなく【申込の情報】が届いているか（apply-info-state.ts の数）。APPLY_INTENT_FORM_STATE=on の時だけ
  if ((env.APPLY_INTENT_FORM_STATE ?? "").trim().toLowerCase() !== "off") return APPLY_INTENT_FORM_STATE_RULE;
  return "- ★お客様が「申込したい」「ここ押さえられますか」と申込の意思を言った番。読み方: 先に返信で受ける番（竹内さん本人の200日 21番: 返信で受けた 16・申込の AIX を先に 4／返信で受けた番で同じ番にフォーマットを続けたのは 3/14）。route=\"reply\"・aix は空にして「かしこまりました！！〇〇号室お申込みさせていただきます！！」で受け、ご入居希望日がまだ会話に無ければ聞く。申込のフォーマット（AIX【申込】）は入居希望日が分かった後の番で送る。既にフォーマットを送り記入済みの時は「以前いただきましたご情報でお申し込み可能ですので追加で必要な書類は現時点でございません」と返す（竹内さん 11/03）。入居希望日も分かっていて「ここで審査通してください」と今すぐ審査を頼まれた番は今まで通り AIX【申込】（竹内さん 11/06）。竹内さんの一手（11/05・「この部屋でお申し込みさせていただきたいです！」）: 「かしこまりました！！\\nお部屋お申込みさせていただきます😊！！\\n\\n即日ご入居可能となり、審査通過次第ご入居可能となりますが、ご入居希望日は何日となりますでしょうか！！」。\n";
}
/** 2026-11-11 作業員3: 申込の意思の番の読み方（【申込の情報】の3つの状態ごとの竹内さんの一手・1行） */
const APPLY_INTENT_FORM_STATE_RULE = "- ★お客様が「申込したい」「ここ押さえたい」「審査通して」「契約させて頂きたい」と申込の意思を言った番は、【申込の情報】（記入・本人確認書類が届いているか）で一手が分かれる（竹内さん本人の200日）。①「まだ（フォーマットも送っていない）」: 返信で受けて同じ番に AIX【申込】のフォーマットを続ける＝aix=\"application_push\"・最初の1通は「かしこまりました！！\\n〇〇号室お申込みさせていただきます！！」の返信（12番中 同じ番にフォーマット 10＝返信が先 7・フォーマットが先 3／返信だけ 2＝夜の部屋止め・初期費用の問いに見積書）。入居希望日はフォーマットの欄にあるので先に聞かない。審査・流れの質問が一緒の時は流れを返信で答え、同じ番に AIX【申込】（電話の AIX にしない・竹内さん q106「かしこまりました！！審査の詳細についてご案内させて頂きます」＋フォーマット）。②「届いている」（審査落ちの後の切り替え・2部屋目・並行のお申込み）: route=\"reply\"・aix は空。前の情報でお申込みする（「かしこまりました！！〇〇号室お申込みさせていただきます！！」＋要る時だけ入居希望日の確認／営業時間外なら明日管理会社に確認の約束）。記入済みで「他に要る物は？」には「以前いただきましたご情報でお申し込み可能ですので追加で必要な書類は現時点でございません」（竹内さん 5番中 返信 5・全スタッフ 27番中 返信 25）。代理契約の親・転職先など新しい記入が要る時だけ AIX【申込】。③「フォーマットは送ったが記入はまだ」: route=\"reply\"・ご入力と本人確認書類のお願い（前に送ったフォーマットが会話に見えない時だけ AIX【申込】で送り直す）。【申込の情報】が無い番は会話から同じ順で読む。\n";

export function twoMessageAskRule(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string {
  if ((env.TWO_MESSAGE_PLAN ?? "").trim().toLowerCase() === "off") return ""; // 11/05 既定 on（止める TWO_MESSAGE_PLAN=off）
  return epfTwoMessage(estimatePromiseFirstOn(env), "- ★1つの連投に AIX の依頼（見積・空き・内覧の日時・申込 等）と、返信で答えられる質問（審査・入居日・手続き・その物件の資料にある設備・会社の事実）が混ざる番は、AIX の依頼に寄せて1つにまとめず、返信で答えられる質問を別の ask（route=\"reply\"・answer に答えの要点）として必ず書く（竹内さん 11/05: 返信で答えられる部分と AIX の部分は分けて答える＝AIX の後の通・返信で答える）。AIX の中身だけで答えが決まる事（その物件の空き・見積の金額）は route=\"aix\" のまま。お客様が自分で「内見の際に」「後で」と先に回した話は、今の番の約束にせず route=\"none\"（竹内さんは内覧調整の AIX の1通だけで、その話は内見の時にした）。\n");
}

/** ブレインの判断の仕方（出力の指定の後ろに置く短い規則・竹内さん 10/08 の答え Q1〜Q10 をそのまま） */
export const BRAIN_TURN_CONTRACT_RULES = `【この番の本質（turn_contract）の決め方 — 返信の中身はここだけで決まる】
- ★基本（P0・竹内さん 10/09）: スタッフしか分からない事・確認する必要がある事（管理会社の確認結果・募集状況・撮った写真・見積の金額・内覧の日程の可否や確定・資料に無い設備の有無・管理会社の回答）は AIX から送る。返信は確認・作成の約束まで（中身・結果を書かない）。中身を知らなくても「AIX の番」と判断する。逆に資料・会社の事実・一般的な事で答えられる事は確認にせず返信で答える。
- asks: 【お客様の依頼の一覧】があればその項目を1つも落とさない（足すのはよい）。無ければ今の連投から自分で数える。前の番の依頼を書き写さない（まだ答えていない前の依頼は【お客様の依頼の一覧】の「まだ答えていない確認事項」から入る）。
- route の決め方: スタッフだけが知る事（管理会社に確認した結果・募集状況・見積の金額・割引額・入居日の確定・内覧の日時の確定・撮影した写真・交渉の結果・審査の結果・探した結果）が答えに要る → "aix"（AIX のキーを付ける）。
  まだ結果が無く、これから確認・作成・探す・交渉する → "promise"。会話・送った物件の資料・会社の事実・一般的な事（虫・換気・二人で住める広さ・内覧の所要時間・手続きの流れ）で答えられる → "reply"（確認の約束にしない）。もう答えた・お客様が自分でやる → "none"。
${answerableDirectRule()}${twoMessageAskRule()}${textAixRouteRule()}${screeningConsultRule()}${sentReactionInviteRule()}${viewingTimeOnlyRule()}${sentCostEstimateRule()}${applyIntentReplyFirstRule()}${askPartsRule()}${sendSequenceRule()}- 不安・不満は次の手に変える（例: エアコンが無い→管理会社にエアコン設置を交渉／カードの滞納歴・審査が不安→審査の通りやすい保証会社の物件も探す／審査否決の歴→保証会社の切り替えを交渉／お風呂が狭い→その点を条件にして探す）。交渉・探す約束にするかは route=promise で自分で決める（例は決まりではない）。
${closeOnlyAnswerRule()}
- close_only=true:返事の要らない番（お礼・了承・あいさつだけ）／お客様が待ってと言った番（「決まったら連絡します」「また連絡します」「確認してから連絡します」）。待っての番は「お決まりになりましたらご連絡ください」の形で閉じ、物件を送り続ける約束・新しい提案をしない。
- 今の条件の物件を出し切った後（前に「全てピックアップ」・新着待ちの約束・全力サポートを送った後で条件が変わっていない）の「もう少し探して」等は route="aix"・aix="zenryoku_support"。
- 人生の出来事（出産・結婚・別れ・転職・同居 等）を話した時は、決まり文句で受けて終わらず、新しい状態（住む人数・広さ・時期・審査）の変化として読み、それに合わせた確かめ直し・探し方を asks の主にする（条件が変わるなら登録の条件そのものを直す）。出産・家族が増える時はこちらから広さ・間取りを聞き直す（竹内さん 10/09）。
- feeling: 不安・恐縮・謝罪・急ぎ・落胆がある時は kind を付け、受ける一言が要るなら acknowledge=true。${turnBackgroundEnabled() ? `
${BRAIN_BACKGROUND_RULE}` : ""}
- proposals: お客様がすぐ来られない事情（今週は無理・出張中・予定が詰まって・遠方）があり物件が刺さっている時の「お申込みでお部屋を抑える」「オンライン内見・室内の撮影」の申し出は proposals に入れる（返信で消さない・「ご内覧可否確認」に置き換えない）。内覧したいだけの依頼は aix=viewing_invite（確認の約束にしない）。
- must_not: 聞かれていない事・この場面で言うと外れる事（この番の会話から書く）。${ackFormBrainEnabled() ? `
- ack_form（竹内さん 10/13「ブレインに任せる」）: 【前の約束への了承】の材料がある番だけ、了承への返事を "receive_only"（受けだけ）か "wait_line"（待ちの形の短い1文）から選ぶ。材料の竹内さんの並びを読んで決める（答えは決まっていない）。日付の入った約束・言い切りの約束を言い直す返事は選ばない。ack_form の値はこの2つの語だけ（返事の文は入れない）。ack_form を選んだ番も reply_direction・closing_strategy は省かずに書く（10/15 確かめる人: ack_form に文を入れて reply_direction を落とすと取り直しで道が変わった）。` : ""}${brainDeepCheckGapEnabled() ? `
${BRAIN_DEEP_CHECK_RULE}` : ""}${turnContractAxisEnabled() ? `
${BRAIN_AXIS_RULES}` : ""}`;

// ── ブレインの出力を読む ─────────────────────────────────────────────
export type BrainTurnContractRaw = {
  asks?: Array<{ quote?: unknown; topic?: unknown; kind?: unknown; route?: unknown; answer?: unknown; basis?: unknown; aix?: unknown; about?: unknown; property?: unknown; when?: unknown; whose?: unknown; polarity?: unknown }>;
  situation?: unknown;
  background?: unknown;
  lead_with?: unknown;
  close_only?: unknown;
  must_not?: unknown;
  proposals?: unknown;
  feeling?: { kind?: unknown; acknowledge?: unknown } | null;
  ack_form?: unknown;
  /** 2026-10-16（事例 f・決まった処理）: 了承だけの番で、まだ果たしていない「引き続き探す・新着をお送り」のこちらの約束の文（brain-core が open-search-ack から入れる・LLM は書かない） */
  open_search?: unknown;
};

const ROUTES: ReadonlySet<string> = new Set(["reply", "promise", "aix", "none"]);
const KINDS: ReadonlySet<string> = new Set(["request", "question", "concern", "report", "feeling"]);
const BASES: ReadonlySet<string> = new Set(["conversation", "material", "company_fact", "general", "judgement"]);
const FEELINGS: ReadonlySet<string> = new Set(["anxious", "apologetic", "hurried", "disappointed", "positive"]);
/**
 * 本質の字数切り（棚卸しの表15・2026-10-13）: 上限で文の途中を切らず、文の区切り（・／、。括弧の閉じ）で切る（truncateAtBoundary）。
 *   区切りが無い・短くなりすぎる時は旧の slice。⚠ 既定 off（案）: 区切りの「・」で切ると must_not・proposals・asks の後ろの項目が落ちうる（試験 q025 の抜けと切り分けられない）。TURN_CONTRACT_CLIP_BOUNDARY=on で有効
 */
export function clipAtBoundary(s: unknown, n: number, env: Record<string, string | undefined> = process.env): string {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= n) return t;
  if ((env.TURN_CONTRACT_CLIP_BOUNDARY ?? "").toLowerCase() !== "on") return t.slice(0, n);
  return truncateAtBoundary(t, n) ?? t.slice(0, n);
}
const clip = (s: unknown, n: number) => clipAtBoundary(s, n);
const truthy = (v: unknown) => v === true || v === "true";

const WHENS: ReadonlySet<string> = new Set(["now", "viewing_day", "after_move", "future"]);
const WHOSES: ReadonlySet<string> = new Set(["customer", "other_applicant", "company"]);
const POLS: ReadonlySet<string> = new Set(["add", "relax", "remove", "ng"]);
const ABOUTS: ReadonlySet<string> = new Set(ABOUT_VALUES);
const nn = (v: unknown) => (v == null || v === "null" || v === "" ? null : String(v).trim());
/** 生の ask から軸の欄だけを取り出す（型の外れた値は落とす・about が無ければ何も足さない） */
function axisRawOf(a: { about?: unknown; property?: unknown; when?: unknown; whose?: unknown; polarity?: unknown } | null | undefined): { about?: string; property?: string | null; when?: string | null; whose?: string | null; polarity?: string | null } {
  if (!a || !turnContractAxisEnabled()) return {};
  const about = nn(a.about);
  if (!about || !ABOUTS.has(about)) return {};
  const w = nn(a.when), wh = nn(a.whose), p = nn(a.polarity);
  const prop = nn(a.property);
  return { about, property: prop ? clipAtBoundary(prop, 40) : null, when: w && WHENS.has(w) ? w : null, whose: wh && WHOSES.has(wh) ? wh : null, polarity: p && POLS.has(p) ? p : null };
}
/** 保存した生の ask の軸を型にする（無ければ null） */
export function askAxisOf(a: { about?: unknown; property?: unknown; when?: unknown; whose?: unknown; polarity?: unknown } | null | undefined): AskAxis | null {
  const r = axisRawOf(a);
  if (!r.about) return null;
  return { about: r.about as AskAbout, property: r.property ?? null, when: (r.when as AskWhen | null) ?? null, whose: (r.whose as AskWhose | null) ?? null, polarity: (r.polarity as AskPolarity | null) ?? null };
}

/** brain-core が保存する前にブレインの turn_contract を整える（型の外れた値は落とす・最大6件）。無ければ null */
export function normalizeBrainTurnContract(raw: unknown): BrainTurnContractRaw | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as BrainTurnContractRaw;
  const asks = (Array.isArray(r.asks) ? r.asks : []).map((a) => ({
    quote: clip(a?.quote, 40),
    kind: KINDS.has(String(a?.kind)) ? String(a?.kind) : "question",
    route: ROUTES.has(String(a?.route)) ? String(a?.route) : "reply",
    answer: a?.answer == null || a?.answer === "null" ? null : clip(a?.answer, 40) || null,
    basis: BASES.has(String(a?.basis)) ? String(a?.basis) : null,
    aix: typeof a?.aix === "string" && a.aix && a.aix !== "null" ? clip(a.aix, 60) : null,
    ...axisRawOf(a),
    ...(askPartsSplitOn() ? (() => { const ps = normalizeAskParts((a as { parts?: unknown })?.parts); return ps ? { parts: ps } : {}; })() : {}),
  })).filter((a) => a.quote).slice(0, 6);
  const situation = turnContractAxisEnabled() && typeof r.situation === "string" && r.situation.trim() && r.situation.trim() !== "null" ? clip(r.situation, 60) : null;
  const background = turnBackgroundEnabled() && typeof r.background === "string" && r.background.trim() && r.background.trim() !== "null" ? clip(r.background, 90) : null;
  const lw = typeof r.lead_with === "number" ? r.lead_with : typeof r.lead_with === "string" && /^\d+$/.test(r.lead_with) ? Number(r.lead_with) : null;
  const mustNot = (Array.isArray(r.must_not) ? r.must_not : []).map((s) => clip(s, 20)).filter(Boolean).slice(0, 4);
  const proposals = (Array.isArray(r.proposals) ? r.proposals : []).map((s) => clip(s, 30)).filter(Boolean).slice(0, 2);
  const fk = r.feeling && FEELINGS.has(String(r.feeling.kind)) ? String(r.feeling.kind) : null;
  const af = normalizeAckForm(r.ack_form);
  if (!asks.length && !truthy(r.close_only) && !mustNot.length && !fk && !proposals.length && !af && !situation && !background) return null;
  return {
    ...(situation ? { situation } : {}),
    ...(background ? { background } : {}),
    asks, lead_with: lw != null && lw >= 0 && lw < asks.length ? lw : null, close_only: truthy(r.close_only), must_not: mustNot, proposals,
    feeling: fk ? { kind: fk, acknowledge: truthy(r.feeling?.acknowledge) } : null,
    ...(af ? { ack_form: af } : {}),
    ...(typeof r.open_search === "string" && r.open_search.trim() ? { open_search: clip(r.open_search, 50) } : {}),
  };
}


export type TurnContractFacts = {
  /** 今の条件の物件を出し切った（search-exhausted） */
  exhausted?: boolean;
  /** 前にやり取りのある方（初回でない） */
  returning?: boolean;
  /** 今の番にお客様が画像・URL・資料を送った */
  sentMedia?: boolean;
  /** ブレインが無い時の予備: 語の場面が短いお礼・了承／一時保留 */
  closeOnlyByForm?: boolean;
  /** 夜（18時以降）・土日で管理会社に今は聞けない */
  nightOutsideHours?: boolean;
};

/**
 * ブレインの判断（今の番を見た物だけ）と決定論の一覧（request-ledger）・もう言った事・決まった事を合わせて、この番の本質の仕様を作る。
 * - 一覧の項目はブレインが落とせない（ブレインに無い項目は一覧の目安の道で残す＝取りこぼし防止）
 * - ブレインが答え方を付けた項目はブレインが勝つ
 * - alreadySaid / settled は決定論の材料だけ（LLM に作らせない）
 */
export function buildTurnContract(input: {
  brain: BrainTurnContractRaw | null | undefined;
  brainFresh: boolean;
  ledgerItems: ReadonlyArray<RequestItem>;
  alreadySaid: ReadonlyArray<string>;
  settled: ReadonlyArray<string>;
  facts?: TurnContractFacts;
}): TurnContract {
  const facts = input.facts ?? {};
  const b = input.brainFresh ? normalizeBrainTurnContract(input.brain) : null;
  const asks: ContractAsk[] = [];
  const keys: string[] = [];
  const keyOf = (q: string) => q.normalize("NFKC").replace(/[\s。、！!？?「」]/g, "").slice(0, 10);
  if (b) {
    for (const a of b.asks ?? []) {
      const quote = String(a.quote);
      const axis = askAxisOf(a);
      asks.push({ quote, topic: axis ? topicOfAbout(axis.about) ?? "other" : "other", kind: a.kind as ContractAsk["kind"], route: a.route as AnswerRoute, answer: (a.answer as string | null) ?? null, basis: (a.basis as ContractAsk["basis"]) ?? null, aixKey: (a.aix as string | null) ?? null, ...(axis ? { axis } : {}) });
      keys.push(keyOf(quote));
    }
  }
  for (const it of input.ledgerItems) {
    const k = keyOf(it.quote);
    const hit = keys.findIndex((x) => x && k && (x.includes(k.slice(0, 6)) || k.includes(x.slice(0, 6))));
    // 2026-10-15 軸: ブレインが about を出した項目は、網の種類（語の一致）で上書きしない（TURN_CONTRACT_AXIS=off で前の形）
    if (hit >= 0) { if (asks[hit].topic === "other" && !asks[hit].axis) asks[hit].topic = it.topic; continue; }
    asks.push({ quote: it.quote.slice(0, 40), topic: it.topic, kind: it.kind, route: it.route, answer: null, basis: null, aixKey: null });
    keys.push(k);
  }
  if (facts.exhausted) {
    for (const a of asks) if (a.topic === "pickup" && a.route !== "none") { a.route = "aix"; a.aixKey = "zenryoku_support"; a.answer = null; }
  }
  const closeOnly = b ? !!b.close_only : !!facts.closeOnlyByForm;
  const fk = (b?.feeling?.kind as FeelingKind | undefined) ?? null;
  const feeling = { kind: fk, acknowledge: !!b?.feeling?.acknowledge };
  const humanChecks: HumanCheckId[] = ["H1_no_repeat", "H4_no_unasked_promise"];
  if (asks.some((a) => a.kind === "question" && a.route === "reply")) humanChecks.push("H3_answer_first");
  if (asks.length) humanChecks.push("H2_no_ignore");
  if (closeOnly) humanChecks.push("H5_close");
  if (feeling.acknowledge) humanChecks.push("H9_feeling");
  if (facts.exhausted) humanChecks.push("H14_exhausted");
  if (facts.returning) humanChecks.push("H14_returning");
  if (facts.sentMedia) humanChecks.push("H8_received");
  if (input.settled.length) humanChecks.push("H13_settled");
  if (facts.nightOutsideHours) humanChecks.push("H12_time");
  if (asks.some((a) => a.kind === "concern")) humanChecks.push("H14_concern_to_action");
  const lwB = b?.lead_with;
  const lw = typeof lwB === "number" ? lwB : asks.findIndex((a) => a.kind === "question" && a.route === "reply");
  return {
    asks, leadWith: lw >= 0 && lw < asks.length ? lw : null, closeOnly,
    mustNot: (b?.must_not as string[] | undefined) ?? [],
    proposals: (b?.proposals as string[] | undefined) ?? [],
    alreadySaid: input.alreadySaid.map((s) => clip(s, 60)).filter(Boolean).slice(0, 6),
    settled: input.settled.map((s) => clip(s, 60)).filter(Boolean).slice(0, 4),
    feeling, humanChecks, source: b ? "brain" : "ledger",
    situation: b && typeof b.situation === "string" ? b.situation : null,
    background: b && typeof b.background === "string" ? b.background : null,
    // 2026-10-17 確かめる人: 出し切った番は H14（本文に新着待ちを書かない・AIX【全力サポート】）と新着の待ちの形がぶつかる → 出し切りを優先
    openSearch: b && typeof b.open_search === "string" && !facts.exhausted ? b.open_search : null,
    ackForm: b && ackFormBrainEnabled() ? normalizeAckForm(b.ack_form) : null,
  };
}

// AIX の番（スタッフだけが知る事）は、結果をまだ送っていなければ本文は「確認／作成しお送りさせて頂きます」の約束の一文で受ける（2段・P0 の分け方）（確認・作成の結果を送る AIX だけ＝canConfirm。内覧日調整・待ち合わせ・物件の送付は確認の約束にしない）
//   （10/08 YUMA の再生 m151: ブレインが AIX と付けた見積の依頼に、竹内さんは「御見積しお送りさせて頂きます」と約束していた）
/** 「確認させて頂きます」の約束になってよい項目（約束・確認や作成の結果を送る AIX）。内覧日調整・待ち合わせ・物件の送付の AIX は確認の約束ではない（10/08 刺さりの担当: 内覧したい→「ご内覧可否確認」に置き換わっていた） */
//   ⚠ 10/09 調査の担当（scripts/audit-brain-interference.ts）: 「見積の約束→『初期費用・募集状況確認させて頂きます』に変わる」が邪魔の主な型。
//     見積（作成しお送り）・ピックアップ（探してお送り）の約束は「確認」の約束ではない＝確認の関門を開けない（見積・探す約束の文は別の注記が書く）
const ESTIMATE_OR_PICKUP_RE = /見積|初期費用|ピックアップ|探|お送り|ご紹介/;
const CONFIRM_LIKE_RE = /確認|管理会社|聞いて|問い合わせ|伺/;
export function isConfirmPromiseAsk(a: Pick<ContractAsk, "route" | "aixKey" | "answer" | "topic">): boolean {
  if (a.route === "aix") return /^(?:property_check_result|guarantor_info|acknowledge_check)/.test(a.aixKey ?? "");
  if (a.route !== "promise") return false;
  const ans = a.answer ?? "";
  if (CONFIRM_LIKE_RE.test(ans)) return true;
  if (ESTIMATE_OR_PICKUP_RE.test(ans)) return false;
  return a.topic !== "cost" && a.topic !== "pickup";
}
const canConfirm = (a: ContractAsk) => isConfirmPromiseAsk(a);
/**
 * ブレインの背景の文に「入居・退去の期限に間に合うか」の事情がある。
 * 2026-10-17 確かめる人: 竹内さんの実送信で支える一言（最善を尽く・間に合いますよう）は 4266 番中 1 回だけ（q157＝審査否決の後・出産前の引越し期限）。
 *   旧の線（feeling が anxious/hurried/disappointed か 焦・不安・急ぎ・否決 の語）は、本番のブレインの気持ちの欄で 18% の番に当たり、
 *   否決は一度出ると以後の背景に残る（否決の後の番は全体の 15%）＝事務の番・申込以降にも締めの一言を必須にしてしまう。期限の事情に絞る
 */
const DEADLINE_BACKGROUND_RE = /間に合|(?:入居|退去|引越|引っ越|転居|出産)[^。、]{0,10}(?:期限|迫)|期限が迫|日が迫|迫って/;
/** 期限の事情の背景で一言支える番か（締めの行・必ず含める内容・最終チェックで消さない）。了承だけの返事の番（ack_form）は出さない */
export function turnNeedsSupport(c: TurnContract | null | undefined): boolean {
  if (!c || !c.background || !turnBackgroundEnabled() || c.closeOnly || c.ackFollow) return false;
  return DEADLINE_BACKGROUND_RE.test(c.background);
}
/**
 * 2026-10-16 下書きの関所（q157・5回のなぜ）: 支える一言が本質の帯にあっても、姿勢の「🔚 締め: 追加の締め文なし（…）・『全力でサポート』『何卒よろしく』を足さない」が
 *   同じ番に並び、生成は締めの指示に従って書かなかった（3回中0回）。支える番は締めの行そのものを支える一言にする（書けと書くなを並べない）。
 */
export const SUPPORT_CLOSER_LINE = "- 🔚 締め（不安・焦りの背景・ブレインの判断）: 本題（約束・答え）の後、最後に一言で支える「無事ご入居間に合いますように最善を尽くさせて頂きます！！」の形（お客様の事情に合わせて言い換えてよい・言い切り・新しい約束は足さない）";
const ROUTE_JA: Record<AnswerRoute, string> = { reply: "返信で答える", promise: "約束する（結果は後で AIX）", aix: "AIX の番（結果の中身は本文に書かない。まだ送っていなければ約束の一文で受ける＝確認・見積の AIX は「確認／作成しお送りさせて頂きます」・内覧日調整の AIX は確認の約束にしない）", none: "触れない" };

/** 生成プロンプトの最上位に置く1ブロック（場面と返信方針の一番上）。中身が無ければ空 */
export function renderTurnContractNote(c: TurnContract | null | undefined): string {
  if (!c) return "";
  if (!c.asks.length && !c.closeOnly && !c.alreadySaid.length && !c.settled.length) return "";
  const L: string[] = [];
  // 2026-10-13 繰り返し（repeat-brain-align）: 竹内さんが言い直す形だけ許す1行（戻す REPEAT_BRAIN_ALIGN=off）
  //   10/13 レビュー: もう言った事にピックアップ・撮影の約束がある時だけ（無い番に「ピックアップの1文は可」を付けない）
  const allowance = c.alreadySaid.some((s) => promiseTopics(s).includes("pickup") || /撮影/.test(s)) ? alreadySaidAllowance() : "";
  L.push(`【🧭 この番の本質（${c.source === "brain" ? "ブレインの判断" : "依頼の一覧"}・最上位）】中身（何に答える・何を約束する・何を言わない）はここで決まる。下の場面の型・学習ルール・手本・注記は**形**（開口語・字数・言い回し・締め）だけに使い、ここと違う中身を足さない・消さない。ただし安全の線（スタッフだけが知る事・金額・空き・内覧の確定を本文で言い切らない）はここより上。`);
  if (c.closeOnly) L.push(`- 返事の要らない番: ${closeOnlyShape(undefined, c.viewingClose)}。${c.viewingClose ? "前にした約束・予定を言い直さない（決まっている内覧の日の締めだけは書く）" : "前にした約束・予定・日付を言い直さない"}${c.ackForm === "wait_line" ? "（ただし下の「了承の返事」＝待ちの形の短い1文は可）" : allowance && c.ackForm !== "receive_only" ? "（ただし下の「もう言った事」の竹内さんの形＝待ちの形のピックアップの1文は可）" : ""}。新しい約束・提案・説明を足さない（お客様が『決まったら連絡します』等と待ってと言った時は「お決まりになりましたらご連絡ください」の形・物件を送り続ける約束をしない）。`);
  const ackLine = ackFormContractLine(c.ackForm, c.openSearch);
  if (ackLine) L.push(ackLine);
  // 2026-10-15: 了承の返事の形を決めた番は、答えの要点に前の約束の中身（ピックアップを進める・確認する）が入っていても渡さない（ack_form とぶつかる・ACK_FORM_FOLLOW=off で旧）
  const dropAns = (ans: string | null | undefined) => !!c.ackForm && !!c.ackFollow && !!ans && ackFormFollowEnabled() && ackFormDropTopic(ans);
  if (c.situation && turnContractAxisEnabled()) L.push(`- 今の状況（ブレイン）: ${c.situation}`);
  // 2026-10-16 背景（ブレインの答える前の整理）。不安・焦りの背景は最後に一言で支える（竹内さんの実送信「無事ご入居間に合いますように最善を尽くさせて頂きます」の形・新しい約束は足さない）
  if (c.background && turnBackgroundEnabled()) {
    L.push(`- この発言の背景（ブレイン）: ${c.background}`);
    // 2026-10-16 下書きの関所（q157 の揺れ）: ブレインが背景に焦り・不安（審査否決の後・期限が迫る）を書いたのに feeling を空にする回があり、支える一言が入ったり入らなかったりした。
    //   ブレイン自身の背景の言葉でも支える（ブレインの判断を下書きまで届ける）
    // 2026-10-17 確かめる人: 気持ちだけ（期限の事情なし）の番は前の通り本質の帯の1行だけ（締め・必ず含める内容にはしない）
    if (turnNeedsSupport(c) || c.feeling.kind === "anxious" || c.feeling.kind === "hurried" || c.feeling.kind === "disappointed") L.push("- 不安・焦りの背景がある番: 本題の後、締めの前に一言で支える（例の形「無事ご入居間に合いますように最善を尽くさせて頂きます」・言い切り・新しい約束・決まり文句の上乗せはしない）");
  }
  // 2026-10-23 優先順位の段: ブレインが原則と状況から決めた順（書く順・扱い）。無い番は今のまま
  const prNote = (c.messagePlan && c.priorities?.length ? renderMessagePlanNote(c.priorities, c.messagePlan) : "") || renderPrioritiesNote(c.priorities);
  if (prNote) L.push(prNote);
  // 2026-11-13 作業員22（COMPOSE_DECIDED・既定 off）: 答えに使う事実の出所（basis）を依頼ごとの行の後ろに（会社の事実／資料の値／会話で分かっている事／スタッフしか知らない）
  const srcOf = (a: ContractAsk) => { if (!composeDecidedOn()) return ""; const p = askPartsOf([a])[0]; if (!p) return ""; return `［出所: ${answerSourceLabel(p.source)}・${CERTAINTY_JA[p.certainty]}${p.now && p.check ? `／今言える: ${p.now.slice(0, 40)}／確認が要る: ${p.check.slice(0, 40)}` : ""}］`; };
  c.asks.forEach((a, i) => L.push(`- ${i === c.leadWith ? "★先に " : ""}${i + 1}. 「${a.quote}」${axisLabel(a.axis)}→ ${ROUTE_JA[a.route]}${a.answer && !dropAns(a.answer) ? `：${a.answer}` : ""}${srcOf(a)}${a.route === "aix" && a.aixKey ? `（AIX ${a.aixKey}）` : ""}`));
  if (c.alreadySaid.length) L.push(`- もう言った事（繰り返さない・言い直さない）: ${c.alreadySaid.map((s) => `「${s}」`).join(" ")}${allowance && !c.ackForm ? `\n${allowance}` : ""}`);
  if (c.settled.length) L.push(`- 決まった事（蒸し返さない・日付はこのまま）: ${c.settled.join(" ／ ")}`);
  if (c.mustNot.length) L.push(`- 言わない: ${c.mustNot.join(" ／ ")}`);
  // 2026-11-03 竹内さんの決定 No.20: 保証会社・審査の依頼がある番は言い方を限る（ブレインと同じ1行・BRAIN_GUARANTOR_WORDING 既定 off）
  if (guarantorWordingOn()) { const gw = guarantorWordingLine(c.asks.map((a) => `${a.quote} ${a.answer ?? ""}`).join(" ")); if (gw) L.push(`- ${gw}`); }
  // 2026-10-16（事例 f）: 探す約束の続きの待ちの形で締める了承の番は、申込・内覧の提案を添えない（竹内さんの実送信は締め＋新着の約束だけ）
  if (c.proposals.length && !(c.closeOnly && c.ackForm === "wait_line" && c.openSearch)) L.push(`- こちらから添える提案（消さない・確認の約束に置き換えない）: ${c.proposals.join(" ／ ")}`);
  if (c.feeling.acknowledge && c.feeling.kind) L.push(`- 気持ち（${FEELING_JA[c.feeling.kind]}）を本題の前に一言で受ける（お客様が書いた言葉に触れる・新しい言い回しを作らない）`);
  if (c.humanChecks.includes("H14_exhausted")) L.push("- 出し切った番: 物件の話は AIX【全力サポート】で送る（本文に新着待ち・再ピックアップを書かない）。");
  L.push(`- 人の当たり前: ${c.humanChecks.map((h) => HUMAN_CHECK_JA[h]).join("／")}`);
  if (c.source === "brain") L.push("- この一覧に無い確認・作成・探す・交渉の約束は書かない（route=約束 の項目だけ約束してよい）。");
  return L.join("\n");
}
/** 依頼1件の軸の短い札（「〔内覧の当日・物件: 〇〇・他の申込者の事〕」）。軸が無い・TURN_CONTRACT_AXIS=off なら空 */
export function axisLabel(x: AskAxis | null | undefined): string {
  if (!x || !turnContractAxisEnabled()) return "";
  const parts = [ABOUT_JA[x.about]];
  if (x.property) parts.push(`物件: ${x.property}`);
  if (x.when && x.when !== "now") parts.push(x.when === "viewing_day" ? "内覧当日の事" : x.when === "after_move" ? "入居後の事" : "先の事");
  if (x.whose && x.whose !== "customer") parts.push(x.whose === "other_applicant" ? "他の申込者の事" : "会社・管理会社の事");
  if (x.polarity) parts.push(x.polarity === "relax" ? "条件をゆるめる（NG にしない）" : x.polarity === "remove" ? "条件を外す" : x.polarity === "ng" ? "避けたい" : "条件を足す");
  return `〔${parts.join("・")}〕`;
}
const FEELING_JA: Record<FeelingKind, string> = { anxious: "不安", apologetic: "恐縮・謝罪", hurried: "急ぎ", disappointed: "落胆", positive: "前向き" };

/** 確認の約束を許すか（ブレインの本質がある時だけ判断する。null＝判断しない＝旧の語判定） */
export function contractAllowsConfirmPromise(c: TurnContract | null | undefined, env?: Record<string, string | undefined>): boolean | null {
  if (!c || c.source !== "brain" || !turnContractConfirmGateEnabled(env)) return null;
  return c.asks.some(canConfirm);
}

/**
 * 最終チェックの書き直しを本質の仕様で絞る（true＝この指摘は書き直しに渡さない。指摘は記録に残す）。
 * - 閉じる番に要素を足させる指摘（WE_DO・締め・往復の必須要素・段階）
 * - 本質に約束が無いのに確認の約束を足させる指摘
 * - 本質で触れない／AIX とした項目への「質問に答えていない」
 */
export function issueContradictsContract(issue: { code: string; message?: string; evidence?: string; suggestion?: string }, c: TurnContract | null | undefined, env?: Record<string, string | undefined>): boolean {
  return contractContradictBranch(issue, c, env) !== null;
}

/** 2026-12-10 作業員F（統括役の決め・held の contradicts_brain の目読みで、どの枝が効いたか記録に無く再現できなかった）: どの枝でぶつかると見たか（ぶつからなければ null）。中身は前の issueContradictsContract と同じ・記録だけに使う */
export type ContradictBranch = "close_only" | "ack_form" | "wait_line" | "no_confirm_add" | "proposal_stage" | "proposal_push" | "estimate_in_answer" | "aix_boundary" | "question_route";
export function contractContradictBranch(issue: { code: string; message?: string; evidence?: string; suggestion?: string }, c: TurnContract | null | undefined, env?: Record<string, string | undefined>): ContradictBranch | null {
  if (!c || c.source !== "brain" || !turnContractFinalCheckEnabled(env)) return null;
  // 2026-10-13: 本質そのものを物差しにした指摘（final-check-brain-align.contractConfirmMiss）は本質とぶつからない
  if (issue.code === "CONTRACT_UNASKED_CONFIRM" || issue.code === "BRAIN_ALREADY_SAID") return null;
  // 2026-10-14 区切り2（#8）: 閉じる番に文を足させる骨格の指摘（EMPTY_CLOSER・SPLIT_ACK_REPLY・PROMISE_ECHO_MISSING）も同じ（足すと閉じる番が開く）
  const ADD_CODES = /^(?:WE_DO_MISSING|WE_DO_MISSING_DET|CLOSER_MISSING|PAIR_ELEMENT_MISSING|STAGE_MISMATCH|EMPTY_CLOSER|SPLIT_ACK_REPLY|PROMISE_ECHO_MISSING)$/;
  if (c.closeOnly && ADD_CODES.test(issue.code)) return "close_only";
  // 2026-10-15: 了承の返事の形を決めた番も同じ（行動宣言・約束の復唱を足させない・ACK_FORM_FOLLOW=off で旧）
  if (c.ackForm && c.ackFollow && ackFormFollowEnabled(env) && ADD_CODES.test(issue.code)) return "ack_form";
  const msg = `${issue.message ?? ""} ${issue.evidence ?? ""} ${issue.suggestion ?? ""}`;
  // 2026-10-13（了承の返事はブレインに任せる）: ブレインが待ちの形の1文と決めた番は、その短い1文を言い直し・二重の宣言と見る指摘を書き直しに渡さない
  if (c.ackForm === "wait_line" && /DOUBLE_DECLARATION|REDECLAR|REPEAT|PAIR_AVOID|CELL_AVOID/.test(issue.code)
    && [issue.evidence, issue.message].some((x) => !!x && /次第/.test(x) && x.split(/[」「\n]/).some((p) => isCompactWaitLine(p)))) return "wait_line";
  if (!c.asks.some(canConfirm) && /確認(?:出来|でき)次第|確認の約束|確認させて|確認宣言/.test(msg) && /(?:足|入れ|加え|書|追加|挿入)/.test(msg)) return "no_confirm_add";
  // 刺さりの基準の担当から（10/08）: 段階・撮影の前提の指摘（STAGE_MISMATCH・STAGE_SKIP・PHOTO_NO_PREMISE）が、ブレインの決めた提案（抑える・オンライン内見・撮影）の文に付いて消させていた
  if (c.proposals.length && /^(?:STAGE_MISMATCH|STAGE_SKIP|PHOTO_NO_PREMISE)$/.test(issue.code) && /抑え|撮影|オンライン|動画|写真/.test(msg)) return "proposal_stage";
  // 10/09 調査の担当: 最終チェックのフィードバック再生成で本質の中身を消していた型
  //   提案を押しすぎと見る指摘（UNPROMPTED_PROPOSAL・APPLY_PUSH_NO_INTENT・CONSIDER_PUSH）は、ブレインが決めた提案（proposals）の文なら見送る
  if (/^(?:UNPROMPTED_PROPOSAL|APPLY_PUSH_NO_INTENT|CONSIDER_PUSH)$/.test(issue.code) && c.proposals.some((p) => { const k = p.replace(/[\s（）()「」]/g, "").slice(0, 6); return k.length >= 3 && /抑え|撮影|オンライン|申込/.test(p) && (msg.includes(k) || /抑え|撮影|オンライン|申込/.test(msg)); })) return "proposal_push";
  //   見積のきっかけが無いと見る指摘（ESTIMATE_NO_TRIGGER）は、ブレインが見積を答え方に入れていれば見送る
  if (issue.code === "ESTIMATE_NO_TRIGGER" && c.asks.some((a) => (a.route === "promise" || a.route === "aix") && /estimate_sheet|見積|初期費用/.test(`${a.aixKey ?? ""} ${a.answer ?? ""}`))) return "estimate_in_answer";
  //   AIX の関所の指摘（AIX_BOUNDARY_ESTIMATE・AIX_BOUNDARY_VIEWING）は、指摘の文が本質の約束の文（金額・結果の言い切りでない）の時だけ見送る（安全の線＝金額・結果の言い切りはそのまま）
  if (/^AIX_BOUNDARY_(?:ESTIMATE|VIEWING)$/.test(issue.code) && issue.evidence && contractProtectsSentence(c, issue.evidence, env ?? (typeof process !== "undefined" ? process.env : {}))) return "aix_boundary";
  if (issue.code === "MISSED_QUESTION") {
    const hit = c.asks.find((a) => { const k = a.quote.slice(0, 8); return k.length >= 4 && msg.includes(k); });
    if (hit && (hit.route === "none" || hit.route === "aix")) return "question_route";
  }
  return null;
}

/** 出口の確かめ（記録・監査用・本文は変えない）: 本質の仕様に対する下書きの抜け・はみ出し */
export function auditDraftAgainstContract(draft: string, c: TurnContract, lastStaffTexts: ReadonlyArray<string>): string[] {
  const out: string[] = [];
  const t = String(draft ?? "").normalize("NFKC");
  if (c.source === "brain" && !c.asks.some(canConfirm) && /確認(?:させて|出来次第|でき次第|しご連絡)/.test(t)) out.push("H4:本質に無い確認の約束");
  if (c.closeOnly && t.replace(/\s/g, "").length > 120) out.push("H5:閉じる番で長い");
  const split = (s: string) => s.split(/(?<=[。！!])\s*|\n+/).map((x) => x.trim()).filter((x) => x.length >= 15 && !/何卒|全力でサポート|お気軽に|ご査収/.test(x));
  const grams = (s: string) => new Set(Array.from({ length: Math.max(s.length - 1, 0) }, (_, i) => s.slice(i, i + 2)));
  const prev = lastStaffTexts.flatMap((p) => split(String(p ?? "").normalize("NFKC"))).map(grams);
  for (const s of split(t)) {
    const g = grams(s);
    if (prev.some((h) => { let hit = 0; for (const x of g) if (h.has(x)) hit++; return (2 * hit) / (g.size + h.size) >= 0.8; })) { out.push(`H1:もう言った文「${s.slice(0, 20)}」`); }
  }
  return [...new Set(out)];
}

/**
 * 確認の約束の関門（confirmation-context の語の判定）にブレインの本質を当てる（竹内さん Q1「本質を勝たせる」）。
 *   本質に約束（promise）が無い → 確認の約束を書かせない／本質に約束がある → 語の判定が「対象なし」でも許す（対象は約束の中身）。
 *   本質が無い・TURN_CONTRACT_CONFIRM_GATE=off は語の判定のまま。
 */
export function applyContractToConfirm<V extends { allowed: boolean; source: string; object: string | null; reason: string }>(v: V, c: TurnContract | null | undefined, env?: Record<string, string | undefined>): V {
  const allow = contractAllowsConfirmPromise(c, env);
  if (allow === null) return v;
  // 10/09: 全 source に当てる（直前の確認の約束の復唱 staff_confirm_promise も＝もう言った事）
  if (!allow && v.allowed) return { ...v, allowed: false, object: null, reason: `本質（ブレイン）に確認・作成の約束が無い（語の判定は ${v.source}）` };
  if (allow && !v.allowed && v.source !== "customer_self_confirm") {
    const p = c!.asks.find(canConfirm);
    return { ...v, allowed: true, source: "brain_confirm_action", object: v.object ?? CONFIRM_OBJECT_BY_TOPIC[p?.topic ?? "other"] ?? "ご質問の件", reason: "本質（ブレイン）が約束にした項目がある" };
  }
  return v;
}

/** 約束の項目の種類 → 確認の対象の言い方（confirmation-context の CONFIRM_OBJECT_LABELS と同じ語） */
const CONFIRM_OBJECT_BY_TOPIC: Partial<Record<RequestTopic, string>> = {
  cost: "初期費用", vacancy: "募集状況", viewing: "ご内覧可否", screening: "保証会社・審査条件", move_in: "ご入居可能日", equipment: "設備・利用条件", contract: "費用・条件交渉の可否",
};

/**
 * 2026-10-09 調査の担当（audit-brain-interference）: 出口の AIX の関所（validate-reply.enforceAixGates）が、本質（ブレイン）が決めた約束の文
 *   （空室の確認の約束・見積の作成の約束・探す約束）を「再宣言」として消し、「かしこまりました！！」だけにしていた（5中4 が邪魔）。
 *   本質に約束（promise・確認や見積の AIX）がある時は、その種類の約束の文を消さない（金額・結果の言い切りは消す＝安全の線はそのまま）。戻す TURN_CONTRACT_PROTECT=off
 */
const PROMISE_SENT_RE = /(?:させて|して)(?:頂|いただ)きます|お送り(?:させて|して)?(?:頂|いただ)?きます|ご連絡(?:させて)?(?:頂|いただ)?きます/;
const RESULT_CLAIM_RE = /[0-9０-９][0-9０-９,，]{2,}\s*円|募集(?:中|終了)(?:です|となります|でした|しております)|空いて(?:おります|います)|ございました/;
export function contractProtectsSentence(c: TurnContract | null | undefined, sentence: string, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  if (!c || c.source !== "brain" || (env.TURN_CONTRACT_PROTECT ?? "").toLowerCase() === "off") return false;
  const s = String(sentence ?? "");
  // 2026-10-16 不安・焦りの背景の番の支える一言（SUPPORT_CLOSER_LINE）は、最終チェックの「頼まれていない約束」で消さない
  if (turnNeedsSupport(c) && /最善を尽く|間に合いますよう/.test(s)) return true;
  if (!PROMISE_SENT_RE.test(s) || RESULT_CLAIM_RE.test(s)) return false;
  return c.asks.some((a) => {
    if (a.route !== "promise" && a.route !== "aix") return false;
    const kind = `${a.aixKey ?? ""} ${a.answer ?? ""} ${a.topic}`;
    if (/estimate_sheet|見積|初期費用|cost/.test(kind) && /見積/.test(s)) return true;
    if (/property_check_result|確認|vacancy|equipment|contract|move_in/.test(kind) && /確認/.test(s)) return true;
    if (/property_send|property_recommendation|ピックアップ|探|pickup/.test(kind) && /ピックアップ|お探し/.test(s)) return true;
    return false;
  });
}

/**
 * 2026-10-09 調査の担当: 出口で決定論に差し込む文（初期費用の割引の一文・連絡の日の約束・ポータルの説明）が、本質（ブレイン）の「閉じる番」「言わない事」と食い違っても差し込まれていた。
 *   本質がブレインの判断の時だけ見る（無い時は今まで通り差し込む）。戻す TURN_CONTRACT_POSTPROCESS=off
 */
export type ContractInsertKind = "initial_cost" | "waiting" | "portal";
export function contractSkipsInsertion(c: TurnContract | null | undefined, kind: ContractInsertKind, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  if (!c || c.source !== "brain" || (env.TURN_CONTRACT_POSTPROCESS ?? "").toLowerCase() === "off") return false;
  const ng = c.mustNot.join(" ");
  if (kind === "initial_cost") return c.closeOnly || /初期費用|割引|費用|見積/.test(ng);
  if (kind === "waiting") return /連絡|約束|日付|予定/.test(ng);
  if (kind === "portal") return /ポータル|SUUMO|オトリ|掲載/.test(ng);
  return false;
}

/**
 * 2026-10-09 調査の担当: brain-core の決定論の規則（2段の約束・出し切り・確認します→物件確認した 等）で最終の AIX を変えた時、本質の asks の AIX と食い違ったまま保存されていた。
 *   最終の AIX が無い（返信の番）のに route=aix の項目 → promise に（AIX は約束の後で立つ＝2段）。最終の AIX と違う AIX の項目は記録だけ。
 */
export function reconcileTurnContractWithAix(raw: BrainTurnContractRaw | null, finalAix: string | null, conversationId?: string): BrainTurnContractRaw | null {
  if (!raw || !Array.isArray(raw.asks)) return raw;
  let changed = 0;
  const asks = raw.asks.map((a) => {
    if (a?.route !== "aix") return a;
    if (!finalAix) {
      changed++;
      // 約束の種類が分かるように、元の AIX から約束の中身を足す（見積・探すは「確認」の約束ではない＝isConfirmPromiseAsk）
      const k = String(a.aix ?? "");
      const hint = /estimate_sheet|cost_/.test(k) ? "最大限割引の御見積書を作成しお送り" : /property_send|property_recommendation|property_search|zenryoku/.test(k) ? "ご条件でピックアップしお送り" : /property_check_result|guarantor_info|acknowledge_check/.test(k) ? "確認しご連絡" : null;
      return { ...a, route: "promise", answer: a.answer ?? hint };
    }
    if (a.aix && a.aix !== finalAix) console.log(JSON.stringify({ tag: "brain:tc-aix-mismatch", conversationId: conversationId ?? null, ask: a.aix, final: finalAix }));
    return a;
  });
  if (changed) console.log(JSON.stringify({ tag: "brain:tc-reconciled", conversationId: conversationId ?? null, toPromise: changed }));
  return { ...raw, asks };
}

/** 10/09 試験 q006 q007: 出し切りで全力サポートにした番は、探す・約束の項目を「AIX【全力サポート】（新着待ち）」に直す */
export function exhaustContract(raw: BrainTurnContractRaw | null, exhausted: boolean): BrainTurnContractRaw | null {
  if (!raw || !exhausted || !Array.isArray(raw.asks)) return raw;
  return {
    ...raw,
    asks: raw.asks.map((a) => (a?.route === "promise" || (a?.route === "aix" && /property_send|property_recommendation|property_search/.test(String(a.aix ?? ""))))
      && /探|ピックアップ|お送り|条件|希望|エリア|北側|方面|設備|コンロ/.test(`${a.quote ?? ""}${a.answer ?? ""}`)
      ? { ...a, route: "aix", aix: "zenryoku_support", answer: "そのご希望も含めて新着状況を随時確認し募集に出次第お送り" } : a),
  };
}
