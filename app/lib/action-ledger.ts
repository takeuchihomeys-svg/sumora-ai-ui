// ─────────────────────────────────────────────────────────────────────────────
// 2026-09-09 Fable5 G1「行動台帳（Action Ledger）」
//   我々が【何をしたか＝done】／【何をすると言ったか＝promised】を一次証拠から決定論で1回だけ構築し、
//   生成（【📒 我々の行動台帳】・staffContextNote・往復文脈 classifyLastStaffTurn・hedge.searched・aixDone）
//   ・検査（final-check runLedgerChecks / UNSENT_CLAIM / JUSHU_BEFORE_SEND / STAGE）
//   ・check-reply・brain-core・tpo_debug / reply_context_snapshot の四者が同一オブジェクトを参照する（四者同名）。
//   設計原則: ルールではなく証拠／state 非依存／宣言（未来形）と実行（過去形・成果物・AIX ログ）を分ける。
//   証拠の信頼度: aix_usage_logs(3) > line_tasks・brain last_aix_history(2) > スタッフ本文 regex(1)
//   ※ aix 行の ±3分にあるスタッフ発言は本文 regex を当てない（estimate_sheet 本文の「🌟割引」「[画像]」を物件送付と誤カウントしない）
//   依存方向: action-ledger → reply-context（runtime）。reply-context 側は `import type` のみ（循環 import による TDZ を構造的に回避）
// ─────────────────────────────────────────────────────────────────────────────
import { promiseDueTextOf, ledgerPromiseDueTextEnabled } from './promise-due-text';
import { isNotPropertyName } from "./not-property-words";
import { stagedOnGlobal } from "./staged-global";
import { checkTagOf, type CheckTag, type StaffCallNote } from "./check-tag";
import {
  analyzeSubstance, classifyCustomerResponse,
  STAFF_PICKUP_DECL_RE, STAFF_PROPERTIES_DONE_RE, STAFF_ESTIMATE_WORD_RE, STAFF_ESTIMATE_DECL_RE, staffEstimateDelivered,
  STAFF_NON_PROPERTY_RE, STAFF_CONFIRM_DECL_RE, STAFF_CONFIRM_REPORT_RE, STAFF_VIEWING_INVITE_RE,
  STAFF_APPLY_PUSH_RE, STAFF_CONDITION_ASK_RE, STAFF_QUESTION_RE, REDO_CLAIM_RE,
  LEDGER_OUTBOUND_SOURCES, pickupRound, redoWord, fixedViewingOfferLiteral,
  type StaffTurn, type StaffTurnKind, type CustomerResponseKind,
} from './reply-context';
import { ledgerResumeAdviceEnabled, isCustomerSearchAdvice } from './resume-advice';
// 2026-09-12 竹内方針D: JST の日付表示は jst-date に一本化
import { jstMDHm, jstParts, jstDayStartMs } from './jst-date';
// 2026-10-08 竹内さん（入居の時期が先・連絡の日の約束）: 「7月1日に…ピックアップしお送り」は連絡の日までは未履行の物件出しに数えない
import { parseContactPromise, ymdStr as contactYmd } from './contact-promise';
// 2026-09-21 竹内（まりあさん事例）: 「内覧が終わった」の判定は viewing-thread と同じ1か所
import { STAFF_VIEWING_DONE_RE } from './viewing-thread';
import { aixMgmtLifelineEnabled, LIFELINE_PROMISE_RE } from './aix-lifeline';
import { staffOnlyAix1020, findMgmtPendingSentence, stripPendingClause } from './staff-only-aix-1020';
import { ledgerAwaitCustomerPromiseOn, findAwaitCustomerConfirm, materialArrivedAt, awaitCustomerNote } from './await-customer-promise';
// 2026-10-20 竹内さんの新しいピッカー（審査について・申込状況について・バイク置き場・契約の条件・家賃の交渉）の約束の要件の網
import { aixOccupantPickerEnabled, OCCUPANT_COND_RE, OCCUPANT_CONFIRM_TOPIC, OCCUPANT_CHECK_PATTERN } from './aix-occupant-picker';
import { aixNewPickers1020Enabled, screeningPickerForBrain, APPLICATION_STATUS_Q_RE, CONTRACT_TERMS_RE, RENT_NEGOTIATION_RE, SURROUNDINGS_RE } from './aix-new-pickers';
import { findPrematureViewing, customerMentionsFixedViewing, findStaffViewingDeclaration } from './viewing-premature';
import { resolveViewingFlow, buildViewingFlowLedgerLine, buildViewingFlowBrainText, type ViewingFlow } from './viewing-flow';
// 2026-09-15 竹内（YUYA 事例）: 保証会社の種類の日本語は guarantor-companies の1表から（依存ゼロの純関数モジュールなので循環しない）
import { GUARANTOR_TYPE_SHORT, GUARANTOR_TYPE_LABELS, normalizeGuarantorType } from './guarantor-companies';
// 保存済みの旧 "licc" は信用系と読む（2026-09-26 種類は3つ）
const guarantorTypeJa = (t: string): string => { const n = normalizeGuarantorType(t); return n ? (GUARANTOR_TYPE_SHORT[n] || GUARANTOR_TYPE_LABELS[n]) : t; };
// 再 export（生成・検査が action-ledger 経由でも同じ定数を得る）
export { STAFF_PICKUP_DECL_RE, STAFF_PROPERTIES_DONE_RE, REDO_CLAIM_RE, LEDGER_OUTBOUND_SOURCES };
/** 約束の網を当てる本文。LEDGER_RESUME_ADVICE_NOT_PROMISE=on の時だけ「お客様にお部屋探しの再開を勧める文」を除く（off は本文そのまま＝今まで通り） */
function pickupTextWithoutAdvice(t: string, sentences: ReadonlyArray<string>): string {
  if (!ledgerResumeAdviceEnabled() || !sentences.some((s) => isCustomerSearchAdvice(s))) return t;
  return sentences.filter((s) => !isCustomerSearchAdvice(s)).join("\n");
}

export type LedgerKind =
  | 'pickup_declared' | 'properties_sent' | 'estimate_declared' | 'estimate_sent'
  | 'viewing_invited' | 'meeting_place_sent' | 'question_asked'
  | 'confirmation_promised' | 'confirmation_reported' | 'condition_asked'
  | 'application_guided' | 'followup_sent' | 'media_sent'
  /** 2026-09-12 竹内（あや事例）: AIX【初期費用を説明】で仕組み＋貸主からの報酬・還元額を説明した */
  | 'cost_explained'
  /** 2026-09-15 竹内（ゆうこ事例）: AIX【初期費用について】で御見積書の内訳（含まれる項目・家賃だけで入居できるか）を説明した */
  | 'cost_breakdown_explained'
  /** 2026-09-15 竹内（H 事例）: AIX【電話をかける】で LINEコールの「電話をかける」ボタンと案内文を送った（お客様からの電話待ち） */
  | 'call_requested'
  /** 2026-09-15 竹内（H 事例）: AIX【電話終了後】で電話でお話しした内容のまとめを送った（電話は済み） */
  | 'call_followup_sent'
  /** 2026-09-15 竹内（YUYA 事例）: AIX【保証会社について】で物件ごとの保証会社名・種類（と並行審査の勧め）を案内した */
  | 'guarantor_explained';
export type LedgerStatus = 'promised' | 'done';
export type LedgerSource = 'aix_log' | 'line_task' | 'aix_history' | 'staff_text';
export type ReactionKind = CustomerResponseKind | 'none';

export interface LedgerEntry {
  kind: LedgerKind;
  status: LedgerStatus;
  at: string | null;
  source: LedgerSource;
  /** 3=aix_usage_logs / 2=line_tasks・brain history / 1=本文 regex */
  confidence: 3 | 2 | 1;
  evidence: string;
  detail: {
    propertyCount?: number;
    propertyNames?: string[];
    estimateFor?: string[];
    checkPattern?: string | null;
    object?: string | null;
    /** confirmation_promised: 約束した文そのもの（カレンダーの【必ず】の行に「何を確認するか」を残す。2026-09-16 𝒮❦ 事例） */
    sentence?: string | null;
    /**
     * pickup_declared / confirmation_promised / estimate_declared: 期日を読むための文（2026-11-23 作業員L・found_gap・LEDGER_PROMISE_DUE_TEXT=on の時だけ）。
     *   その種類の約束の言葉がある文を全部、文の終わりまで（300字まで）。sentence（80字・型に当たった1文）は変えない（promise-due-text.ts）
     */
    dueText?: string | null;
    /**
     * pickup_declared: 「お客様に合うお部屋の募集を随時確認して出次第お送りします」型（探し続ける宣言）。
     * 2026-09-17 竹内（慶次事例）: この約束を果たすのは 物件ピックアップ（複数）か 物件オススメ（1件）。
     * 「今ピックアップします」の宣言と違い「次第」が入るが、押す AIX は決まっているので対象にする
     */
    watch?: boolean;
    /**
     * pickup_declared: 約束の種類（2026-10-21 つなぎ①⑤・LINK_PROMISE_PICKER）。new_arrival＝出し切った後に探し続ける『新着で出次第』／
     * pickup＝新しい条件でまだ探していない物件を探す『ピックアップ出来次第』（設計知見 81f0727b「別の約束」）。判定は pickupPromiseKindOf（約束の並びと同じ）
     */
    pickupKind?: "new_arrival" | "pickup";
    /**
     * pickup_declared / confirmation_promised: 約束の続きの AIX のピッカー（2026-10-21 LINK_PROMISE_PICKER・設計知見 408cf7bb「約束の続きにピッカーをセット」）。
     *   確認の約束＝check_pattern（mgmt_parking 等）／ピックアップの約束＝"pickup_type:新着1件"（新着）・"send_mode:normal"（ピックアップ）
     */
    pickerKey?: string | null;
    /**
     * confirmation_promised: 要件をお客様の直前の質問から読んだ（約束の文が「確認出来次第ご連絡させて頂きます」だけで要件が無い時）。
     * 2026-10-06 ⑫ 竹内（チンシャン事例）: 要件が無いと【必ず】は「確認事項」・AIX は 物件確認した（募集状況）になり、
     * お客様のお礼の番はブレインが約束の AIX を立てず返信（「気になる点等…」）にしていた
     */
    objectFrom?: "staff" | "customer";
    /** confirmation_promised: お客様の質問の文（AIX の画面で何を確認したかの手がかり） */
    question?: string | null;
    /** confirmation_promised: 約束の通にこちらが書いた物件名（【必ず】の行に残す・confirmPropertyNameOf。2026-10-13 未桜事例） */
    propertyName?: string | null;
    /** confirmation_promised: 【必ず】の行をブレインの物件にした時の本文の名前（カレンダーの notes に「本文の名前: 〇〇」で残すだけ・sent_facts には書かない。2026-10-13） */
    textPropertyName?: string | null;
    taskStatus?: string | null;
    /** meeting_place_sent: 案内した内覧の待ち合わせ（日付 M/D・時刻・場所）。AIX 待ち合わせ場所の本文・スタッフ本文から */
    appointment?: ViewingAppointment | null;
    /** guarantor_explained: 案内した物件ごとの保証会社（AIX 保証会社についての画面入力）と並行審査を勧めたか */
    guarantors?: Array<{ name: string; company: string; type: string }>;
    parallel?: boolean;
    /** confirmation_reported（AIX 物件確認した）: 物件ごとの結果（propertyNames と同じ順） */
    propStatuses?: string[];
    /** confirmation_promised: 管理会社の返事待ちを伝えた文から読んだ約束（STAFF_ONLY_AIX_1020 mgmt_pending・staff-only-aix-1020.ts） */
    mgmtPending?: boolean;
    /** 2026-12-06 作業員C（台帳 #976）: confirmation_promised: お客様の材料（物件名・URL 等）待ちの約束の材料の語（LEDGER_AWAIT_CUSTOMER_PROMISE=on の時だけ） */
    awaitingCustomer?: string;
    /** awaitingCustomer の約束の後に、お客様が材料を送った時刻（期日はここから・無ければ null） */
    materialAt?: string | null;
    /** 2026-11-07 弱い所 386（作業員7）: AIX【申込】の本文が申込のフォーマット（記入欄）だった＝フォーマットを送った（LEDGER_APPLY_FORM_LABEL） */
    applyForm?: boolean;
  };
  /** done 直後（次のスタッフ発言より前）の顧客返答（往復文脈の一般化） */
  customerReactionAfter?: ReactionKind;
  /** promised が後続の done で履行された場合、その entries index */
  fulfilledBy?: number | null;
}

/** 案内した内覧の待ち合わせ（M/D は日本時間。「本日」「明日」は案内した日から決める） */
export type ViewingAppointment = { dateMD: string | null; time: string | null; place: string | null };

export interface LedgerFacts {
  /** 2026-09-14 竹内（名無しの権兵衛事例）: 最後に案内した内覧の待ち合わせ（今日以降の分だけ）。
   *  「着きました」「遅れます」はこの内覧の当日連絡。旧: 台帳の要約に無く、当日の「着きました！」に新しい内覧日程を打診した */
  viewingAppointment: (ViewingAppointment & { day: 'today' | 'tomorrow' | 'later' | 'unknown'; sentAt: string | null }) | null;
  /**
   * 2026-09-21 竹内（まりあさん事例）: 最後に案内した内覧が**もう済んでいる**（済んだ内覧は viewingAppointment に入れない）。
   *   印は待ち合わせの案内の後のこちらの「内覧後のお礼」（viewing-thread の STAFF_VIEWING_DONE_RE と同じ判定）。
   *   旧: 待ち合わせを日付だけで見ていて、内覧が終わりお礼を送った後も当日中は「この内覧は決まっている」と渡していた
   */
  viewingDone: { appointment: ViewingAppointment; thankedAt: string } | null;
  /**
   * 2026-09-30（みことさん事例）: こちらの本文で内覧を確定と宣言した（待ち合わせの語が無い形・オンライン内覧 等）。今日以降・内覧後のお礼の前だけ。
   *   viewing_presumed の免除と「まだ決まっていない」の行を出さない判定だけに使う（viewingAppointment＝決まった内覧の注記には入れない）
   */
  viewingDeclared?: { dateMD: string; at: string } | null;
  /**
   * 2026-09-30 竹内さん「内覧調整→日にち決定→待ち合わせ場所＝確定 の流れを先走らないように」: 内覧の流れの今の段階（viewing-flow.ts の1関数）。
   *   ブレインの材料・返信生成の台帳の注記・画面の帯（customer-state）・出口の関所（viewing_presumed＝flow.confirmed）が同じ値を見る
   */
  viewingFlow?: ViewingFlow;
  propertiesSentCount: number;
  propertiesSentNames: string[];
  lastPropertiesSentAt: string | null;
  /** 顧客最新メッセージ以降に物件を送った（resolveHedgeAllowance.searched と同値にする） */
  propertiesSentSinceCustomerLatest: boolean;
  estimateSent: boolean;
  estimateSentFor: string[];
  pickupPromisedUnfulfilled: boolean;
  pickupPromisedAt: string | null;
  pickupPromisedCount: number;
  /** 最後の未履行のピックアップの約束の種類（LINK_PROMISE_PICKER=on の時だけ入る・無ければ undefined/null） */
  pickupPromisedKind?: "new_arrival" | "pickup" | null;
  estimatePromisedUnfulfilled: boolean;
  confirmationPromisedUnfulfilled: boolean;
  confirmationPromisedObject: string | null;
  confirmationReported: boolean;
  confirmationReportPattern: string | null;
  /**
   * 2026-09-26（穴2: 前に送った物の中身を知らない）: 最後に報告した確認結果の中身（物件名なし・件数と状態だけ。例「募集中1件・募集終了1件」）。
   *   旧: 「結果=available」だけで、4件のうち1件募集中（残りは空いていない）を報告した後に残りを「確認いたします」と約束した（7a7d6286 型）
   */
  confirmationReportDetail?: string | null;
  /** 2026-12-10 作業員F: 確認の札（最後の確認の約束: none/open/in_hand/closed・check-tag.ts）。記録と材料（BRAIN_CHECK_RESULT_TURN）だけに使う */
  checkTag?: CheckTag;
  viewingInvited: boolean;
  meetingPlaceSent: boolean;
  applicationGuided: boolean;
  conditionAsked: boolean;
  lastDoneKind: LedgerKind | null;
  lastDoneAt: string | null;
  lastPromisedKind: LedgerKind | null;
  lastPromisedAt: string | null;
  /** 直前スタッフ発言に対応するエントリ（classifyLastStaffTurn の一次証拠） */
  lastStaffEntry: LedgerEntry | null;
  /** 直前スタッフ発言が AIX の時、その本文に書き足された約束（送信時の記録・aixTextPromises）。約束の履行の AIX の判定だけが使う（2026-09-15 ゆうこ事例） */
  lastStaffAixTextPromise?: LedgerEntry | null;
  /** 72h 以内の done（route.ts aixDone 互換フラグ） */
  recentDone: { vacancyCheck: boolean; mgmtCheck: boolean; propertySend: boolean; viewingInvite: boolean; meetingPlace: boolean };
  /** 「再度／改めて／追加で／別の物件」が使えるか（= 物件送付実績あり） */
  redoAllowed: boolean;
}

export interface ActionLedger {
  entries: LedgerEntry[];
  facts: LedgerFacts;
  /** ログ・tpo_debug 用の1行要約 */
  summary: string;
}

export type LedgerAixRow = {
  aix_type: string | null;
  check_pattern?: string | null;
  created_at: string | null;
  sent_at?: string | null;
  line_message_id?: string | null;
  generated_text?: string | null;
  property_names?: string[] | null;
  estimate_sent?: boolean | null;
  template_name?: string | null;
  /** 2026-09-26（穴2）: AIX【物件確認した】の物件ごとの結果（property_names と同じ順。available/unavailable/vacating/alternative） */
  prop_statuses?: string[] | null;
};
export type LedgerMessage = { sender: string; text: string; createdAt?: string; isAix?: boolean; lineMessageId?: string | null };
export type LedgerTask = {
  task_type: string; status: string; created_at?: string | null; completed_at?: string | null;
  /** 2026-09-10 Fable5 Sさん事例: property_check の確認結果（available / taken / second_position / move_out_planned）。
   *  NULL は「AIX 送信で機械的に閉じられただけ＝顧客に報告していない」ことを意味する */
  result?: string | null;
};
export interface LedgerInput {
  recentAixRows?: LedgerAixRow[];
  /** oldest-first（route.ts recentMessages と同じ並び） */
  messages: LedgerMessage[];
  lineTasks?: LedgerTask[];
  lastAixHistory?: string | null;
  lastCustomerAt?: string | null;
  now?: number;
  /** 送信時の記録（sent_facts）。一次証拠として本文の読み直しより優先する。メッセージの取得範囲より古い記録も台帳に入る（範囲外でも忘れない） */
  recordedFacts?: RecordedFact[];
  /** 2026-12-10 作業員F（竹内さん 12/10「電話した後は内容をいれる」）: スタッフが電話の後に入れた内容。確認の札（facts.checkTag）を in_hand にするだけで、台帳の行には足さない（お客様にはまだ伝えていない） */
  callNotes?: StaffCallNote[];
}

// ─── 台帳固有の正規表現（往復文脈と共有する STAFF_* は reply-context.ts が定義・export する）──
/** 物件ラベル: 「🌟エストレーラ 305号室」「【エストレーラ 305号室】」 */
export const PROPERTY_LABEL_RE = /(?:🌟|【)\s*([^\n【】🌟]{2,40}?)\s*([0-9０-９]{1,4})\s*号室/g;
const MEDIA_ONLY_RE = /^\s*(?:\[(?:画像|動画|スタンプ|ファイル)\]\s*)+$/;
// 2026-09-16 竹内（𝒮❦ 事例）「こんな約束絶対に逃してはいけないので【必ず】といれてカレンダーに入れる」:
//   「改めて管理会社に11月中旬でのご入居が可能か交渉頂きます／確認出来次第ご連絡」の要件が「管理会社の確認」としか残らず、
//   何を確認するのかがカレンダーで読めなかった。旧 CONFIRM_OBJECT_RE は「誰に（管理会社・オーナー）」と「何を（募集状況・入居時期…）」が
//   1本の正規表現に混ざり、本文で先に出た語が勝っていた（実データ: object=管理会社 21件中 20件は本文に中身が書いてある）。
//   → 「何を」を先に探し、無ければ「誰に」。言い回しの揺れは1つの要件名に揃える（「ご入居が可能か」「11月中旬でのご入居」→ 入居時期）
// 2026-10-20: nw＝新しいピッカーの要件（AIX_NEW_PICKERS_1020=on の時だけ）／old＝その切替が off の時だけ使う今まで通りの行
const CONFIRM_TOPIC_RULES_ALL: ReadonlyArray<{ re: RegExp; label: string; nw?: true; old?: true; oc?: true }> = [
  // 2026-10-20 竹内さん（P1 ec545624）: ほかの方の申込の有無・何人待ち・何番手・1番手の方の審査の状況（AIX【管理会社に確認した→申込状況について】で閉じる）。
  //   募集状況より先に見る（「13階は何人待ちですか？」→「確認させて頂きます」）。ご本人の申込の進捗（「無事1番手でお申込完了しているか」「申込み番手」）は語が当たらない
  { re: APPLICATION_STATUS_Q_RE, label: '申込状況', nw: true },
  { re: /募集状況/, label: '募集状況' },
  { re: /空室|空き/, label: '空室' },
  { re: /番手/, label: '番手' },
  { re: /保証会社|保証人|信用保証/, label: '保証会社' },
  { re: /代理契約/, label: '代理契約' },
  // 2026-10-18 竹内さん 10/16: 二人入居の確認の約束（AIX【管理会社に確認した→二人入居について】で閉じる）。入居時期より先に見る
  { re: /(?:二人|2人|２人|ふたり)(?:での)?(?:入居|暮らし)/, label: '二人入居' },
  // 2026-10-23 竹内さんの決定（2d860ddb）: 入居者の条件（お子様の入居・年齢）の確認の約束（AIX【管理会社に確認した→入居者の条件について】で閉じる）。
  //   入居時期より先に見る（「子供のご入居が可能か確認いただいております」が 入居時期 に読まれていた）。AIX_OCCUPANT_PICKER=on の時だけ
  { re: OCCUPANT_COND_RE, label: OCCUPANT_CONFIRM_TOPIC, oc: true },
  // 2026-10-18 竹内さん 10/18: ライフラインの約束（「別途ご案内させて頂きます」→ AIX【確認した→ライフラインについて】で閉じる）。入居時期・設備より先に見る
  { re: /ライフライン|電気・?ガス・?水道/, label: 'ライフライン' },
  { re: /入居(?:可能)?(?:時期|日)|ご?入居が可能|入居可否|(?:上旬|中旬|下旬|[0-9０-９]{1,2}日)(?:での|から|の|まで)?ご?入居/, label: '入居時期' },
  // 2026-10-18 竹内さん 10/18 夜の答え③（P1 c2f49d5c）: 短期解約の違約金・解約予告（AIX【管理会社に確認した→契約の条件について】）。退去時費用・初期費用（フリーレント）より先
  { re: CONTRACT_TERMS_RE, label: '契約の条件', nw: true },
  { re: /退去時費用|クリーニング代|クリーニング費/, label: '退去時費用' },
  // 2026-10-18 竹内さん 10/18 夜の答え⑤: 家賃の値下げの交渉の結果（AIX【管理会社に確認した→家賃の交渉について】）。初期費用（割引）より先
  { re: RENT_NEGOTIATION_RE, label: '家賃の交渉', nw: true },
  { re: /初期費用|割引|礼金|敷金|フリーレント/, label: '初期費用' },
  { re: /退去/, label: '退去' },
  { re: /審査/, label: '審査' },
  { re: /ペット|飼育可能/, label: 'ペット' },
  { re: /駐車場|駐輪|バイク置/, label: '駐車場', old: true },
  { re: /駐車場/, label: '駐車場', nw: true },
  // 2026-10-20 竹内さん（P1 95d3831d）: バイク置き場（AIX【管理会社に確認した→駐車場について】の中のバイク置き場で閉じる）。駐車場の語がある時は駐車場（同じピッカー）
  { re: /駐輪|バイク|原付/, label: 'バイク置き場', nw: true },
  { re: /内覧可能|内覧可否|ご案内可能か/, label: '内覧可否' },
  // 2026-10-18 竹内さんの答え④: 周辺の様子（日当たり・音・騒音）（AIX【確認した→周辺の様子について】で閉じる）。設備より先
  { re: SURROUNDINGS_RE, label: '周辺の様子', nw: true },
  { re: /エアコン|宅配ボックス|コンロ|ウォシュレット|洗濯機置|インターネット|ネット無料|設備/, label: '設備' },
];
/** 確認の相手（何をか分からない時だけ要件にする）。閉じる時の照合ではワイルドカード扱い（promise-calendar） */
export const CONFIRM_PARTY_RE = /管理会社|オーナー|交渉/;
// on の時は 駐車場・バイク置き場 を 募集状況・空室 より先に見る（「駐車場の空き状況確認させて頂きます」は駐車場について＝2026-10-20 竹内さん「駐車場の約束は駐車場のピッカーへ」）
const PARKING_LABELS = new Set(['駐車場', 'バイク置き場']);
const CONFIRM_TOPIC_RULES_ON = [
  ...CONFIRM_TOPIC_RULES_ALL.filter((r) => !r.old && r.label === '申込状況'),
  ...CONFIRM_TOPIC_RULES_ALL.filter((r) => !r.old && PARKING_LABELS.has(r.label)),
  ...CONFIRM_TOPIC_RULES_ALL.filter((r) => !r.old && r.label !== '申込状況' && !PARKING_LABELS.has(r.label)),
];
const CONFIRM_TOPIC_RULES_OFF = CONFIRM_TOPIC_RULES_ALL.filter((r) => !r.nw && !r.oc);
const CONFIRM_TOPIC_RULES_OFF_OC = CONFIRM_TOPIC_RULES_ALL.filter((r) => !r.nw);
const CONFIRM_TOPIC_RULES_ON_NO_OC = CONFIRM_TOPIC_RULES_ON.filter((r) => !r.oc);
/** 確認の要件の語彙（AIX_NEW_PICKERS_1020=on の時だけ 申込状況・契約の条件・家賃の交渉・バイク置き場 を足す） */
function confirmTopicRules(): ReadonlyArray<{ re: RegExp; label: string }> {
  // 2026-10-23 入居者の条件（AIX_OCCUPANT_PICKER=on の時だけ・off は今まで通り）
  const oc = aixOccupantPickerEnabled();
  if (aixNewPickers1020Enabled()) return oc ? CONFIRM_TOPIC_RULES_ON : CONFIRM_TOPIC_RULES_ON_NO_OC;
  return oc ? CONFIRM_TOPIC_RULES_OFF_OC : CONFIRM_TOPIC_RULES_OFF;
}
const CONFIRM_OBJECT_RE = new RegExp(`${CONFIRM_TOPIC_RULES_OFF.map((r) => r.re.source).join('|')}|${CONFIRM_PARTY_RE.source}`);
/** 確認の要件が「相手」だけで中身が無い（管理会社・オーナー・確認事項…） */
export function isConfirmPartyObject(object: string | null | undefined): boolean {
  const o = (object ?? '').trim();
  return !o || o === '確認事項' || CONFIRM_PARTY_RE.test(o);
}
/** AIX の check_pattern → 確認の要件名（AIX【確認した（条件・交渉）】の送信で、どの約束を閉じるか） */
export function confirmTopicForCheckPattern(checkPattern: string | null | undefined): string | null {
  switch (checkPattern) {
    case 'mgmt_move_in': return '入居時期';
    case 'mgmt_initial_cost': return '初期費用';
    case 'mgmt_guarantor': return '保証会社';
    case 'mgmt_pet': return 'ペット';
    case 'vacate_date': return '退去';
    case 'mgmt_parking': case 'nearby_parking': return '駐車場';
    case 'mgmt_equipment': return '設備';
    case 'mgmt_proxy': return '代理契約';
    case 'mgmt_two_person': return '二人入居';
    case OCCUPANT_CHECK_PATTERN: return OCCUPANT_CONFIRM_TOPIC;
    case 'mgmt_lifeline': return 'ライフライン';
    // 2026-10-20 新しいピッカー
    case 'mgmt_screening': return '審査';
    case 'mgmt_application_status': return '申込状況';
    case 'mgmt_contract_terms': return '契約の条件';
    case 'mgmt_rent_negotiation': return '家賃の交渉';
    case 'mgmt_surroundings': return '周辺の様子';
    case 'available': case 'unavailable': case 'alternative': case 'mgmt_availability': return '募集状況';
    default: return null;
  }
}
// 2026-09-16 竹内（慶次事例）「今日約束した事はカレンダーに【必ず】と入れて…連絡漏れが多い」:
//   「〇〇（募集状況・番手・保証会社…）確認させて頂きます」だけの文（「ご連絡」「出来次第」が続かない）は約束として記録されず、
//   1通に「ピックアップ出来次第お送り」があると確認の約束が丸ごと落ちていた（通全体でピックアップの宣言を見て除外）。
//   実データ（120日・手打ち340通）: STAFF_CONFIRM_DECL_RE に当たるのは105通。当たらない235通のうち123通は3日以内に確認結果を報告していた＝本物の約束。
//   返信生成・最終チェックが共有する STAFF_CONFIRM_DECL_RE は変えず、送信時の記録（台帳）の分類だけ文単位で広げる
const BARE_CONFIRM_DECL_RE = /(?:確認|お調べ|問い合わせ)(?:させて(?:頂|いただ)き|いたし|致し)ます/;
/** お客様の行動が先に要る条件付き（「お送り頂き次第…確認させて頂きます」「ございましたら」）は約束ではない */
const CONDITIONAL_PROMISE_RE = /(?:頂け|いただけ)(?:ましたら|たら|れば|次第)|(?:頂|いただ)き次第|お送り(?:頂|いただ)(?:き|け)|ございましたら|御座いましたら|でしたら|あれば|(?:頂|いただ)けると/;
/**
 * お客様の質問の言い方の設備の語（スタッフの約束の文には要件が無い時だけ使う）。
 * 2026-10-06 ⑫ チンシャン「これは畳を新品に出来るかをお聞きしました！」→ スタッフ「確認出来次第ご連絡させて頂きます！！」
 */
const CUSTOMER_EQUIP_RE = /畳|表替|クロス|壁紙|フローリング|網戸|照明|鍵(?:の)?交換|リフォーム|和室|浴室乾燥|追い?焚|オートロック|モニター付|独立洗面|温水洗浄|ウォシュレット|室内洗濯|ガスコンロ|IH|エアコン|インターネット|Wi-?Fi|宅配ボックス|床暖|食洗|インターホン|給湯/i;
const CUSTOMER_QUESTION_RE = /[？?]|(?:です|ます|でしょう|ません|ない|出来る|できる|頂ける|いただける|もらえる)か|お聞き|教えて|知りたい|確認(?:して|お願い)/;
/**
 * お客様の連投（約束の直前）から確認の要件と質問の文を読む。要件の語が無い・質問の形が無ければ null。
 *   語彙は CONFIRM_TOPIC_RULES（スタッフの約束の文と同じ）→ 設備の言い方（CUSTOMER_EQUIP_RE）の順
 */
export function confirmObjectFromCustomerTurn(text: string | null | undefined): { object: string; question: string } | null {
  const t = String(text ?? '').normalize('NFKC');
  if (!t.trim() || !CUSTOMER_QUESTION_RE.test(t)) return null;
  const sentences = t.split(/\n|(?<=[。！!？?])(?![。！!？?])/).map((x) => x.trim()).filter(Boolean);
  // お客様の文は「駐車場って空きありますか」のように空き・募集の語が要件の語と一緒に出る → 要件（駐車場・ペット・設備…）を先に、募集状況・空室・番手は最後
  const VACANCY_LABELS = new Set(['募集状況', '空室', '番手']);
  const topicOf = (x: string): string | null => {
    for (const r of confirmTopicRules()) if (!VACANCY_LABELS.has(r.label) && r.re.test(x)) return r.label;
    if (/猫|犬|小動物|飼え|飼う|飼って/.test(x)) return 'ペット';
    if (CUSTOMER_EQUIP_RE.test(x)) return '設備';
    for (const r of confirmTopicRules()) if (VACANCY_LABELS.has(r.label) && r.re.test(x)) return r.label;
    return null;
  };
  // 質問の形の文を先に、無ければ要件の語のある文
  const ordered = [...sentences.filter((x) => CUSTOMER_QUESTION_RE.test(x)).reverse(), ...sentences.slice().reverse()];
  for (const x of ordered) {
    const o = topicOf(x);
    if (o) return { object: o, question: x.slice(0, 80) };
  }
  return null;
}
/**
 * お客様がその要件（設備・駐車場・ペット…）を頼んだか。約束の直前のお客様の連投（質問の形）か、約束の後のお客様の連投（「エアコンの件よろしくお願いします」＝
 * 質問の形が無くても要件の語）で見る。msgs は古い順・staffIdx は約束の発言の位置。
 * 2026-10-06 竹内（R 事例）: お客様「この物件はエアコン各部屋で2台付いているかも確認していただけると…」→ こちら「エアコンにつきまして…明日確認しご連絡」
 *   → お客様「見積もりありがとうございます。エアコンの件よろしくお願いします！」で、約束の文に要件があり（objectFrom=staff）お礼だけでもない番は
 *   「お客様の依頼が無い」扱いになり AIX【確認した→設備】が立たず、物件ピックアップ（未履行のピックアップの合図）になっていた
 */
export function customerAskedConfirmTopic(msgs: ReadonlyArray<{ sender: string; text?: string | null }>, staffIdx: number, object: string | null | undefined): boolean {
  const want = (object ?? '').trim();
  if (!want || isConfirmPartyObject(want)) return false;
  const turnBefore: string[] = [];
  let k = staffIdx - 1;
  while (k >= 0 && msgs[k].sender !== 'customer') k--;
  for (; k >= 0 && msgs[k].sender === 'customer'; k--) turnBefore.unshift(String(msgs[k].text ?? ''));
  if (confirmObjectFromCustomerTurn(turnBefore.join('\n'))?.object === want) return true;
  const after: string[] = [];
  for (let i = staffIdx + 1; i < msgs.length; i++) if (msgs[i].sender === 'customer') after.push(String(msgs[i].text ?? ''));
  const a = after.join('\n').normalize('NFKC');
  if (!a.trim()) return false;
  const rule = confirmTopicRules().find((r) => r.label === want);
  return !!rule?.re.test(a) || (want === '設備' && CUSTOMER_EQUIP_RE.test(a));
}
/** 確認の要件名 → AIX【確認した（条件・交渉）】のピッカー（check_pattern）。募集状況・空室・番手は 物件確認した 側＝null */
/**
 * AIX の check_pattern が閉じる確認の要件（1つのピッカーが2つ以上の要件を閉じる時: 駐車場について→駐車場・バイク置き場／契約の条件について→契約の条件・退去時費用）。
 *   約束カレンダーの閉じ方（planPromiseCompletion）が使う。先頭は confirmTopicForCheckPattern と同じ
 */
export function confirmTopicsForCheckPattern(checkPattern: string | null | undefined): string[] {
  const head = confirmTopicForCheckPattern(checkPattern);
  if (!head) return [];
  if (checkPattern === 'mgmt_parking') return [head, 'バイク置き場'];
  if (checkPattern === 'mgmt_contract_terms' && aixNewPickers1020Enabled()) return [head, '退去時費用'];
  return [head];
}
export function checkPatternForConfirmTopic(topic: string | null | undefined): string | null {
  const t = (topic ?? '').trim();
  if (aixNewPickers1020Enabled()) {
    switch (t) {
      case '審査': return screeningPickerForBrain() ? 'mgmt_screening' : null; // 2026-10-22 明示の on か brain の時だけ
      case '申込状況': return 'mgmt_application_status';
      case '契約の条件': case '退去時費用': return 'mgmt_contract_terms';
      case '家賃の交渉': return 'mgmt_rent_negotiation';
      case '周辺の様子': return 'mgmt_surroundings';
    }
  }
  if (t === 'バイク置き場') return 'mgmt_parking';
  switch (t) {
    case '入居時期': return 'mgmt_move_in';
    case '初期費用': return 'mgmt_initial_cost';
    case '保証会社': return 'mgmt_guarantor';
    case 'ペット': return 'mgmt_pet';
    case '退去': return 'vacate_date';
    case '駐車場': return 'mgmt_parking';
    case '設備': return 'mgmt_equipment';
    case '代理契約': return 'mgmt_proxy';
    case '二人入居': return 'mgmt_two_person';
    case OCCUPANT_CONFIRM_TOPIC: return aixOccupantPickerEnabled() ? OCCUPANT_CHECK_PATTERN : null;
    case 'ライフライン': return 'mgmt_lifeline';
    default: return null;
  }
}
/**
 * 約束の文が要件の語を持たない「確認（出来次第ご連絡）させて頂きます」だけか（頭の こちら・明日・管理会社に 等は飛ばす）。
 *   「Castle EastL'sの清掃完了日確認させていただきます」のように要件の言葉がある文は、お客様の質問で埋めない（監査 180日: 埋めると誤る型）
 */
export function isBareConfirmSentence(sentence: string | null | undefined): boolean {
  let x = String(sentence ?? '').normalize('NFKC').trim();
  const LEAD = /^(?:かしこまりました|承知しました|こちら|明日|本日|今日|改めて|再度|すぐに|至急|朝イチで|後ほど|[月火水木金土日]曜日?|[0-9]{1,2}\/[0-9]{1,2}日?|管理会社(?:様)?(?:に|へ)?|オーナー(?:様)?(?:に|へ)?|[!！😊😌✨🌟、,\s])+/u;
  x = x.replace(LEAD, '');
  return /^(?:確認|お調べ|問い合わせ)/.test(x);
}
/**
 * 約束の要件が無い（「確認出来次第ご連絡させて頂きます」だけ）時、直前のお客様の連投から要件を埋める（台帳・送信時の記録の両方で使う）。
 *   msgs は古い順。staffIdx はその約束の発言の位置。こちらの発言の束（画像・続きの文）を飛ばして、その前のお客様の連投を読む
 */
export function fillConfirmObjectFromCustomer(e: LedgerEntry, msgs: ReadonlyArray<{ sender: string; text?: string | null }>, staffIdx: number): void {
  if (e.kind !== 'confirmation_promised' || !isConfirmPartyObject(e.detail.object)) return;
  if (!isBareConfirmSentence(e.detail.sentence ?? e.evidence)) return;
  let k = staffIdx - 1;
  while (k >= 0 && msgs[k].sender !== 'customer') k--;
  const turn: string[] = [];
  for (; k >= 0 && msgs[k].sender === 'customer'; k--) turn.unshift(String(msgs[k].text ?? ''));
  const hit = confirmObjectFromCustomerTurn(turn.join('\n'));
  if (!hit) return;
  e.detail.object = hit.object;
  e.detail.objectFrom = 'customer';
  e.detail.question = hit.question;
  if (linkPromisePickerEnabled()) { delete e.detail.pickerKey; Object.assign(e.detail, withConfirmPickerKey(hit.object)); }
}

// ─── 2026-10-21 つなぎ① 約束→ピッカーを太くする（LINK_PROMISE_PICKER・既定 on・戻す =off）────────────────
//   見張り（scripts/audit-link-brain.ts・14日）で ①約束→ピッカーの切れ 53/74。読み違いの1つ: 「駐車場の空き状況確認させて頂きます」が
//   空室（募集状況）の確認に読まれ、駐車場のピッカーに結ばれなかった（AIX_NEW_PICKERS_1020=on の時だけ駐車場を先に見ていた）。
//   → 要件の語のすぐ後ろに空き・募集（状況）が付く言い方（駐車場の空き状況・バイク置き場の募集状況・ペット可の空き）は、空き・募集でなくその要件
//   （切替に関係なく）。物件そのものの募集状況（「お送り頂きました物件の募集状況と猫飼育可能か」）は今まで通り募集状況が先
/** 切替: つなぎ①⑤の読み直し・約束の記録の種類とピッカー（既定 on・戻す LINK_PROMISE_PICKER=off） */
export function linkPromisePickerEnabled(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): boolean {
  return (env.LINK_PROMISE_PICKER ?? '').trim().toLowerCase() !== 'off';
}
// 退去も外す（「9月末退去予定で募集されております」＝物件そのものの募集で退去の要件ではない。レビュー 2026-10-21: 直近30日の報告で 初期費用→退去 に化けた）
const VACANCY_TOPIC_LABELS = new Set(['募集状況', '空室', '番手', '申込状況', '退去']);
// 要件の語と空き・募集の間は3字まで（「バイク置き場の空き」）。お部屋・物件を挟む言い方（「退去予定のお部屋の募集状況」）・並べた言い方
// （「ご内覧可否と募集状況」＝2つの確認）は物件の募集状況のまま
const BOUND_VACANCY_TAIL = '[^\\n。！!？?、部屋物件と・や及]{0,3}?(?:の|は|が)?(?:空き|空室|募集)(?:状況|の有無|有無)?';
/** 要件の語のすぐ後ろに空き・募集が付いた言い方の要件（駐車場の空き状況→駐車場）。無ければ null */
export function boundObjectTopicOf(text: string | null | undefined): string | null {
  const t = String(text ?? '').normalize('NFKC');
  if (!/空き|空室|募集/.test(t)) return null;
  for (const r of confirmTopicRules()) {
    if (VACANCY_TOPIC_LABELS.has(r.label)) continue;
    if (new RegExp(`(?:${r.re.source})${BOUND_VACANCY_TAIL}`).test(t)) return r.label;
  }
  return null;
}
/** 要件に付いた空き・募集の句を外す（約束の並びの「募集状況の確認」の拾いが 駐車場の空き状況 を物件の募集状況と数えないように） */
export function stripObjectBoundVacancy(text: string | null | undefined): string {
  let t = String(text ?? '').normalize('NFKC');
  if (!linkPromisePickerEnabled() || !/空き|空室|募集/.test(t)) return t;
  for (const r of confirmTopicRules()) {
    if (VACANCY_TOPIC_LABELS.has(r.label)) continue;
    t = t.replace(new RegExp(`(?:${r.re.source})${BOUND_VACANCY_TAIL}`, 'g'), r.label);
  }
  return t;
}
/** ピックアップの約束の種類（新着で出次第／ピックアップ出来次第）。約束の並び（promise-queue）と台帳が同じ線で読む */
const NEW_ARRIVAL_PROMISE_RE = /新着|随時|出次第|出(?:て|た)?(?:き)?次第|見つかり次第|お部屋探し/;
export function pickupPromiseKindOf(sentence: string | null | undefined, evidence: string | null | undefined, watch?: boolean | null): 'new_arrival' | 'pickup' {
  return watch === true || NEW_ARRIVAL_PROMISE_RE.test(`${sentence ?? ''} ${evidence ?? ''}`) ? 'new_arrival' : 'pickup';
}
/**
 * ピックアップの約束の続きのピッカー。新着＝AIX【物件オススメ】の「新着・1件訴求」（設計知見 81f0727b: 新着の監視→物件オススメ）／ピックアップ＝AIX【物件ピックアップした】。
 *   実測（150日・約束の後に最初に送った物件の AIX）: 新着の約束 → 物件オススメ 64・物件ピックアップ 64（うち新着まとめ 41）／
 *   ピックアップの約束 → 物件ピックアップ 364・物件オススメ 87。send_mode（初回／新着まとめ）は約束の種類で決めない（前に送ったかで決める今の先入れが 363/416 で上）
 */
export function pickupPickerKey(kind: 'new_arrival' | 'pickup'): string {
  return kind === 'new_arrival' ? 'property_recommendation/pickup_type=新着1件' : 'property_send';
}
/** 確認の約束の記録に足すピッカー（check_pattern）。無ければ何も足さない */
function withConfirmPickerKey(object: string | null | undefined): { pickerKey?: string } {
  if (!linkPromisePickerEnabled()) return {};
  const cp = checkPatternForConfirmTopic(object);
  return cp ? { pickerKey: cp } : {};
}
/** ピックアップの約束の記録に足す種類とピッカー */
function withPickupKind(sentence: string | null | undefined, evidence: string | null | undefined, watch?: boolean): { pickupKind?: 'new_arrival' | 'pickup'; pickerKey?: string } {
  if (!linkPromisePickerEnabled()) return {};
  const k = pickupPromiseKindOf(sentence, evidence, watch);
  return { pickupKind: k, pickerKey: pickupPickerKey(k) };
}

/** 本文の確認の要件（何を: 入居時期・保証会社・募集状況…を先に、無ければ誰に: 管理会社）。AIX の本文からも同じ語彙で取る */
export function confirmObjectOf(text: string | null | undefined): string | null {
  const t = text ?? '';
  if (linkPromisePickerEnabled()) { const b = boundObjectTopicOf(t); if (b) return b; }
  for (const r of confirmTopicRules()) if (r.re.test(t)) return r.label;
  return t.match(CONFIRM_PARTY_RE)?.[0] ?? null;
}
/**
 * 確認結果の報告を約束に読まない（台帳専用・返信生成が共有する STAFF_CONFIRM_REPORT_RE は触らない）。
 *   実データ: 「確認させていただき、〜とのご連絡がございました」の報告文が confirmation_promised に誤分類（21件中3件）
 */
//   2026-10-06 竹内（R 事例）「ここは確認した で管理会社にエアコンを確認した事を入れる形となる」:
//   手打ち「管理会社にエアコンの件確認させていただき、リビング洋室共に備わっております。とのご返答でした！！」が報告として記録されず、
//   【必ず】設備の確認→ご連絡が開いたまま・台帳は「確認約束未履行」だった（「とのご返答でした／です」の形が無かった）。
//   監査（scripts/audit-confirm-report-reply-word.ts・365日）: この形 46通のうち記録なし 12通を全部読んで12通とも確認結果の報告（誤り0）。
//   旧の語彙（LEGACY＝通全体の要件を読む）には入れない（入れると既に報告だった通の要件が通全体の語に変わり、相手だけの要件＝何でも閉じるが増えた）。
//   新しい語彙として下の LEDGER_CONFIRM_REPORT_RE に足し、「。とのご返答でした」だけの文は前の文と合わせて要件を読む（findConfirmReportSentence）
const LEDGER_CONFIRM_REPORT_LEGACY_RE = /との(?:ご)?(?:連絡|返答|返事|回答)(?:が|を)?(?:ございました|御座いました|(?:頂|いただ)きました|ありました)|より(?:ご)?(?:返答|回答|連絡)(?:が)?(?:あり|ございました)/;
const LEDGER_CONFIRM_REPORT_RE = new RegExp([
  LEDGER_CONFIRM_REPORT_LEGACY_RE.source,
  // 2026-09-26 竹内「ここの部分改善する根本的に」（穴2: 前に送った物の中身を知らない）:
  //   手打ちの確認結果の報告（直近60日の広い候補118通）のうち、報告として記録されたのは65通（55.1%）だけだった。
  //   「確認させて頂きましたが無しとのことです」「調べさせて頂きましたが募集に出ていないお部屋」「との事です」（漢字）
  //   「お申込みが入り」「専任のお部屋」「〇〇のみ募集中となります」が何も記録されず、台帳は「確認約束未履行」のまま
  //   → ブレインの方向「〜を確認する旨」・生成の「確認します」の言い直しの材料になっていた。
  //   監査: scripts/audit-reply-context-fix.ts SEC=ledger（前後で変わった通を全部目で読む）
  //   2026-09-26 反証レビュー: 「探させて頂きましたが〇〇が1番オススメ」は物件探しの報告で確認結果ではない（初期費用・募集状況の確認の【必ず】を閉じていた bfd172e6）→「探」は外す
  /(?:確認|お調べ|問い合わせ|交渉)(?:させて(?:頂|いただ)き|いたし|致し|し)ました(?:ところ|所|が)|お?調べさせて(?:頂|いただ)きました(?:ところ|所|が)|確認させて(?:頂|いただ)き、[^\n。！!]{0,40}(?:(?:ました|ございません)[！!。😊😌]*$|との(?:こと|事))/.source,
  //   ⚠ 約束・条件の形（「審査結果出次第ご連絡」「お申込みが入りますと」「募集中となり次第」）は当てない
  /との事(?:です|でした|で)|との(?:ご)?(?:連絡|返答|返事|回答)(?:でした|です|となります)|募集に出ていない(?:お部屋|状況)|申込み?(?:が)?(?:入り(?:まし|、)|入って(?:おり|い)|はいって(?:おり|い))|専任の(?:お部屋|物件)|掲載(?:が)?終了し|募集(?:が)?終了して(?:おり|いるお部屋|いる物件|いました)|審査否決(?:とな|でし|との)|(?:号室|件|部屋|まだ|のみ|現在|現状|予定で|も)[^\n。！!]{0,12}?募集中(?:となり(?!次第)|でした|では(?:無|な)い)/.source,
].join('|'));
/** 報告に見えるが条件付き・推量（「募集に出ていない可能性もございます…お送り頂けますと確認させて頂きます」）は報告にしない */
const REPORT_HEDGE_RE = /可能性(?:も|が)(?:ございます|御座います|あります)|場合(?:が|も)?(?:ございます|御座います|あります)|ケース|かもしれ|と思われ|(?:頂け|いただけ)(?:ましたら|ますと|れば)|お送り(?:頂|いただ)け/;
/** お客様の言葉の復唱（「ご希望とのことですね」「審査期間がギリギリとのことでしたので」）は確認結果の報告ではない */
const REPORT_ECHO_RE = /とのことですね|ということですね|ご(?:希望|検討|要望)[^\n。！!]{0,8}とのこと/;
/** 確認結果の報告の文（報告の語がある文で、条件付き・推量でない物）。1通の中の最初の1文 */
export function findConfirmReportSentence(text: string | null | undefined): string | null {
  let prev = '';
  for (const s of (text ?? '').split(/\n|(?<=[。！!？?])(?![。！!？?])/)) {
    const x = s.trim();
    if (!x) continue;
    if (REPORT_HEDGE_RE.test(x) || REPORT_ECHO_RE.test(x)) { prev = x; continue; }
    // 2026-10-20 STAFF_ONLY_AIX_1020 mgmt_pending: 「担当者よりご返答あり次第ご連絡」の待ちの句は報告の語（よりご返答あり）に当てない
    const xr = stripPendingClause(x);
    if (STAFF_CONFIRM_REPORT_RE.test(xr) || LEDGER_CONFIRM_REPORT_RE.test(xr)) {
      // 2026-10-06 R 事例: 「…備わっております。とのご返答でした！！」の「とのご返答でした」だけの文は中身（要件）が前の文にある → 前の文と合わせて返す
      return /^との/.test(x) && prev ? `${prev}${x}` : x;
    }
    prev = x;
  }
  return null;
}
/** 募集状況の報告の語（募集中・募集に出ていない・専任・申込が入り・掲載終了） */
const RECRUIT_REPORT_RE = /募集|専任|申込み?(?:が)?(?:入|はい)|掲載/;
/** 要件が読めない新しい語彙の報告の要件（promise-calendar では相手・不明の約束の行だけに当たり、要件のある約束の行は閉じない） */
export const REPORT_OBJECT_UNKNOWN = '確認結果';
/**
 * 確認結果の報告の要件（送信時の約束カレンダー planPromiseCompletion が「どの【必ず】を閉じるか」に使う）。
 * 2026-09-26 反証レビュー（旧・新の分類器で直近90日の手打ちを再生し、閉じ方が変わった【必ず】を全部読んだ）:
 *   要件が空・相手だけ（管理会社・交渉）の報告は、その会話の開いている確認の約束を**全部**閉じる（isConfirmPartyObject＝ワイルドカード）。
 *   報告の語彙を広げた＋物件送付の通にも報告を足したことで、「募集中となります」でペット・初期費用の確認の【必ず】が閉じる誤りが出た
 *   （110b3053・ca571e21・d3f7f5f3・2ae0d94e 型）＝連絡漏れの見張りが外れる。
 *   → 旧の語彙で通全体が報告だった物は旧と同じ要件（閉じ方を変えない）。新しい語彙の報告は文の要件 → 募集の語なら「募集状況」→ それ以外は
 *     REPORT_OBJECT_UNKNOWN（相手・不明の約束の行だけ閉じる）
 */
export function reportObjectOf(sentence: string, text: string, primary: boolean): string | null {
  if (primary && (STAFF_CONFIRM_REPORT_RE.test(text) || LEDGER_CONFIRM_REPORT_LEGACY_RE.test(text))) return confirmObjectOf(text);
  const o = confirmObjectOf(sentence);
  if (o && !isConfirmPartyObject(o)) return o;
  if (RECRUIT_REPORT_RE.test(sentence)) return '募集状況';
  return REPORT_OBJECT_UNKNOWN;
}
/** 約束の文（カレンダーの「約束:」欄・80字）。末尾の記号・絵文字は落とす */
function promiseSentenceText(s: string | null | undefined): string | null {
  const t = (s ?? '').replace(/[！!。、\s]+$/g, '').replace(/[\p{Extended_Pictographic}️]/gu, '').trim();
  return t ? t.slice(0, 80) : null;
}
/**
 * 確認の約束の通にこちらが書いた物件名（「レジュールアッシュ難波MINAMIの件、かしこまりました…募集状況確認させて頂きます」
 * 「お送り頂きましたＭｖ．ｆｍ大阪大正の募集状況確認させて頂きます」）。【必ず】の行に物件名を残す（2026-10-13 竹内・未桜事例:
 * 帯が物件名なしの「募集状況の確認→ご連絡」だった）。こちらが打った名前を拾うだけ（判断ではない）。名前らしくない物
 * （「お部屋の件」「インターネットの件」）は拾わない。戻す: PROMISE_PROPERTY_NAME=off
 */
const CONFIRM_PROPERTY_RE = /([^\n、。！!？?「」『』（）()【】]{3,60}?)(?:の件|の募集状況|の空室状況|の空き状況|の空室|の空き|の初期費用|の入居(?:可能)?日)/g;
/** 1つの名前の候補が物件名らしいか（設備・SNS/ポータル・間取り・人の名前は not-property-words.ts の共通の表で外す） */
function confirmNamePart(raw: string): string | null {
  const name = raw.replace(/^[・\-ー.]+/, '').trim();
  if (Array.from(name).length < 3 || Array.from(name).length > 40) return null;
  if (!/[ァ-ヶー]{3,}|[A-Za-z][A-Za-z.]{2,}|マンション|ハイツ|コーポ|レジデンス|ハイム|メゾン|荘|ビル|タワー|コート|パレス|ヴィラ|ハウス/.test(name)) return null;
  if (isNotPropertyName(name) || /御見積|見積|初期費用|保証会社|管理会社|駐車場|物件|部屋|条件/.test(name)) return null;
  // 駅＋間取り（「森ノ宮1LDK3階」）は建物の名前ではない（60日の監査 b380d0e3）
  if (/[0-9](?:S?LDK|DK|K|R)(?![A-Za-z])/.test(name)) return null;
  return name;
}
export function confirmPropertyNameOf(text: string | null | undefined, env: Record<string, string | undefined> = process.env): string | null {
  if ((env.PROMISE_PROPERTY_NAME ?? '').toLowerCase() === 'off') return null;
  // 確認結果の報告の文（「エグゼ難波西Ⅱの募集状況確認させていただきましたが…」）の名前は約束の物件ではない＝報告の文は読まない（60日の監査 3db9db75）
  const t = String(text ?? '').normalize('NFKC').split(/\n|(?<=[。！!？?])(?![。！!？?])/)
    .filter((s) => !(STAFF_CONFIRM_REPORT_RE.test(s) || LEDGER_CONFIRM_REPORT_RE.test(s))).join('\n');
  for (const m of t.matchAll(CONFIRM_PROPERTY_RE)) {
    // 「Renuts新大阪の他のお部屋」→「Renuts新大阪」（同じ建物の別の部屋）
    const chars = Array.from(m[1].replace(/の(?:他|ほか)の(?:お)?部屋/g, ''));
    // 前の平仮名の語（「併せてお送り頂きました」）を外す＝最後の平仮名より後ろが名前。
    //   ただし両隣が平仮名でない「と」は2つの物件のつなぎ（「クレアート新大阪パンルループとエスリード大阪シティノース」2026-10-13 レビュー）
    const isHira = (i: number) => i >= 0 && i < chars.length && /[ぁ-ゖ]/.test(chars[i]);
    const isJoin = (i: number) => chars[i] === 'と' && i > 0 && i < chars.length - 1 && !isHira(i - 1) && !isHira(i + 1);
    let start = chars.length;
    while (start > 0 && (!isHira(start - 1) || isJoin(start - 1))) start--;
    const tail = chars.slice(start);
    const parts: string[] = [];
    let cur: string[] = [];
    tail.forEach((c, k) => { if (isJoin(start + k)) { parts.push(cur.join('')); cur = []; } else cur.push(c); });
    parts.push(cur.join(''));
    // 片方が物件名に見えなければその片方は落とす
    const names = parts.map(confirmNamePart).filter((x): x is string => !!x);
    if (names.length) return [...new Set(names)].join('・');
  }
  return null;
}
/** 物件名がある時だけ detail に足す（無い時は今までと同じ形） */
function confirmPropertyDetail(text: string): { propertyName?: string } {
  const n = confirmPropertyNameOf(text);
  return n ? { propertyName: n } : {};
}
/** 1通の中で「何を確認するか」が書かれた文（要件の語がある文）。無ければ約束の型に当たった文 */
function confirmTopicSentence(sentences: string[], fallback: string | null | undefined): string | null {
  const s = sentences.find((x) => confirmTopicRules().some((r) => r.re.test(x))) ?? sentences.find((x) => CONFIRM_PARTY_RE.test(x)) ?? fallback;
  return promiseSentenceText(s);
}
// 2026-09-17 竹内（慶次事例）「なんでこれ物件確認したがセットされているのか。物件募集見つかったら送る形なので、
//   物件ピックアップ（複数）と物件オススメ（1件）がセットされる形となる」:
//   「〇〇さんにオススメできるお部屋（の募集・新着状況）を随時／日々／引き続き確認させて頂きます」は
//   **物件を探し続ける宣言**であって、管理会社に何かを確認して報告する約束ではない。
//   慶次 9/17 21:31「ガスコンロ希望のご条件も含めて、慶次さんにオススメできるお部屋随時募集確認させて頂きます！！」
//   → 旧: confirmation_promised（object=設備。「ガスコンロ」から）が余分に付き、赤帯【必ず】が
//      「設備の確認→ご連絡 →【確認した（条件・交渉）→設備】」、ブレインが AIX【物件確認した】になっていた。
//   実データ（365日）: この型は8件で、その後スタッフが送るのは物件資料（[画像]）4件・ピックアップ宣言1件。
//   確認結果の報告は0件＝AIX【物件確認した】は使われない。
/** 確認の目的語が「お客様に合うお部屋」＝まだ無い物件を探す話（特定の物件・条件の確認ではない） */
const WATCH_TARGET_RE = /(?:オススメ|おすすめ|お勧め)(?:出来る|できる)?[^\n。！!？?]{0,12}お部屋|(?:ご?条件に合(?:った|う)|ご希望[^\n。！!？?]{0,6}(?:条件|お部屋))[^\n。！!？?]{0,10}お部屋/;
/** 探し続ける印（これが無ければ特定の物件の確認かもしれないので触らない） */
const WATCH_MARKER_RE = /新着|随時|日々|引き続き|募集/;
/**
 * 「お客様に合うお部屋の募集を確認し続ける」宣言か（＝物件探し。確認の約束にしない）。
 * 「Nicher'a 加美の募集状況確認させていただきます」「保証会社確認させて頂きます」
 * 「こちらのお部屋の駐車場の空き状況確認させて頂きます」は目的語が違うので当たらない。
 */
export function isPropertyWatchDeclaration(sentence: string | null | undefined): boolean {
  const s = sentence ?? '';
  if (!WATCH_TARGET_RE.test(s) || !WATCH_MARKER_RE.test(s)) return false;
  return /(?:確認|お調べ|チェック)/.test(s);
}

/** 文の中の確認の約束（ピックアップの宣言の文・物件を探し続ける宣言・条件付きの文・報告の文は除く） */
function findConfirmPromiseSentence(sentences: string[]): { sentence: string; evidence: string } | null {
  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i];
    if (STAFF_PICKUP_DECL_RE.test(s) || isPropertyWatchDeclaration(s) || CONDITIONAL_PROMISE_RE.test(s) || LEDGER_CONFIRM_REPORT_RE.test(s)) continue;
    // 2026-09-26: 相手の言葉の引用（「保証会社に一度審査可能か確認させていただきます。とのことですので」）はこちらの約束ではない
    if (/^\s*との(?:こと|事)/.test(sentences[i + 1] ?? '')) continue;
    const m = s.match(STAFF_CONFIRM_DECL_RE) ?? s.match(BARE_CONFIRM_DECL_RE);
    if (m) return { sentence: s, evidence: m[0] };
  }
  return null;
}
/** 手打ち送付の成果物マーカー（物件 URL・複数号室）。countSentProperties（estimate-context）と同じ一次証拠を採る */
const STAFF_URL_SEND_RE = /https?:\/\//;

/** 2026-12-10 作業員D: export（aix-map.ts の AIX_RECORDS.ledger の写しを試験で照らすため・中身は変えない） */
export const AIX_KIND: Record<string, { kind: LedgerKind; status: LedgerStatus }> = {
  property_send: { kind: 'properties_sent', status: 'done' },
  property_recommendation: { kind: 'properties_sent', status: 'done' },
  property_send_new_arrival: { kind: 'properties_sent', status: 'done' },
  property_send_widen: { kind: 'properties_sent', status: 'done' },
  estimate_sheet: { kind: 'estimate_sent', status: 'done' },
  property_check_result: { kind: 'confirmation_reported', status: 'done' },
  acknowledge_check: { kind: 'confirmation_promised', status: 'promised' },
  viewing_invite: { kind: 'viewing_invited', status: 'done' },
  meeting_place: { kind: 'meeting_place_sent', status: 'done' },
  condition_hearing: { kind: 'condition_asked', status: 'done' },
  application_push: { kind: 'application_guided', status: 'done' },
  followup_revive: { kind: 'followup_sent', status: 'done' },
  zenryoku_support: { kind: 'followup_sent', status: 'done' },
  cost_explain: { kind: 'cost_explained', status: 'done' },
  cost_breakdown: { kind: 'cost_breakdown_explained', status: 'done' },
  phone_call: { kind: 'call_requested', status: 'done' },
  phone_followup: { kind: 'call_followup_sent', status: 'done' },
  guarantor_info: { kind: 'guarantor_explained', status: 'done' },
};
/** promised → それを履行する done */
const FULFILLS: Partial<Record<LedgerKind, LedgerKind>> = {
  pickup_declared: 'properties_sent',
  estimate_declared: 'estimate_sent',
  confirmation_promised: 'confirmation_reported',
};
export const LEDGER_KIND_JA: Record<LedgerKind, string> = {
  pickup_declared: '物件ピックアップ', properties_sent: '物件送付', estimate_declared: '見積書作成', estimate_sent: '御見積書送付',
  viewing_invited: '内覧打診', meeting_place_sent: '待ち合わせ案内', question_asked: 'お客様への質問',
  confirmation_promised: '募集状況等の確認', confirmation_reported: '確認結果の報告', condition_asked: '条件ヒアリング',
  application_guided: '申込打診', followup_sent: 'フォロー', media_sent: '画像送付（内容不明）',
  cost_explained: '初期費用の説明（仕組み・還元額）',
  cost_breakdown_explained: '初期費用の内訳の説明（御見積書）',
  call_requested: '電話をかけるボタンの送付（お客様からの電話待ち）',
  call_followup_sent: '電話後のまとめの送付',
  guarantor_explained: '保証会社の案内（物件ごとの保証会社・種類）',
};
/** ledger kind → 往復文脈 StaffTurnKind（'pickup_declared' は reply-context 側 union に追加済み。reply-context の LEDGER_KIND_TO_STAFF と同値） */
const LEDGER_TO_STAFF: Record<LedgerKind, StaffTurnKind> = {
  pickup_declared: 'pickup_declared', properties_sent: 'property_send', estimate_declared: 'estimate_promised', estimate_sent: 'estimate_send',
  viewing_invited: 'viewing_invite', meeting_place_sent: 'viewing_invite', question_asked: 'question_to_customer',
  confirmation_promised: 'confirmation_promise', confirmation_reported: 'check_result', condition_asked: 'condition_ask',
  application_guided: 'apply_push', followup_sent: 'other', media_sent: 'other', cost_explained: 'other', cost_breakdown_explained: 'other',
  call_requested: 'other', call_followup_sent: 'other', guarantor_explained: 'other',
};
const STAFF_TO_LEDGER: Partial<Record<StaffTurnKind, LedgerKind>> = {
  property_send: 'properties_sent', pickup_declared: 'pickup_declared', estimate_send: 'estimate_sent', estimate_promised: 'estimate_declared', viewing_invite: 'viewing_invited', check_result: 'confirmation_reported',
  confirmation_promise: 'confirmation_promised', condition_ask: 'condition_asked', apply_push: 'application_guided', question_to_customer: 'question_asked',
};

const MIN = 60 * 1000;
const AIX_ATTACH_WINDOW_MS = 3 * MIN;
const DEDUP_WINDOW_MS = 3 * MIN;
const TASK_DONE_GUARD_MS = 10 * MIN;
const RECENT_DONE_WINDOW_MS = 72 * 60 * MIN;
const TASK_DONE_STATUSES = new Set(['completed', 'resolved', 'done']);

function ms(iso: string | null | undefined): number { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? t : NaN; }
function near(a: number, b: number, w: number): boolean { return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= w; }
function uniq(xs: string[]): string[] { return [...new Set(xs.map((s) => s.trim()).filter(Boolean))]; }

export function extractPropertyLabels(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of (text ?? '').matchAll(PROPERTY_LABEL_RE)) out.push(`${m[1].trim()} ${m[2]}号室`);
  return uniq(out);
}

// ─── 内覧の待ち合わせ（AIX 待ち合わせ場所の本文・スタッフ本文）───
//   AIX: 「9/14 12:00にメゾン加美北 305号室\n現地エントランスお待ち合わせで…」／スタッフ本文: 「本日12:00に昭和グランドハイツ恵美須現地エントランス前待ち合わせの程…」
const MEETING_WORD_RE = /待ち合わせ|現地(?:エントランス|集合)|集合場所/;
const MEETING_TIME_RE = /([0-9０-９]{1,2})\s*[:：]\s*([0-9０-９]{2})|([0-9０-９]{1,2})\s*時(?!間)(半|[0-9０-９]{1,2}分)?/;
const toHalf = (s: string) => s.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
/** 本文から内覧の待ち合わせの日付・時刻・場所を取り出す（待ち合わせの語＋時刻が無ければ null） */
export function extractViewingAppointment(text: string | null | undefined, sentAt: string | null): ViewingAppointment | null {
  const t = toHalf(text ?? '');
  if (!MEETING_WORD_RE.test(t) || !MEETING_TIME_RE.test(t)) return null;
  const lines = t.split('\n').map((l) => l.trim()).filter(Boolean);
  const mi = lines.findIndex((l) => MEETING_WORD_RE.test(l));
  // 待ち合わせの行と、その直前の行（「9/14 12:00にメゾン加美北 305号室」＋「現地エントランスお待ち合わせ」）
  const near2 = [lines[mi - 1] ?? '', lines[mi] ?? ''].join(' ');
  const scope = MEETING_TIME_RE.test(near2) ? near2 : t;
  // 時刻は待ち合わせの語の直前のもの（「9/9 15:00…リーダースパーク21から先にご案内…15:00にリーダースパーク21現地…」の2つ目）
  const meetIdx = scope.search(MEETING_WORD_RE);
  const allTimes = [...scope.matchAll(new RegExp(MEETING_TIME_RE.source, 'g'))];
  const tm = (allTimes.filter((x) => (x.index ?? 0) < meetIdx).at(-1) ?? allTimes[0]) as RegExpMatchArray;
  const min = tm[1] ? tm[2] : tm[4] === '半' ? '30' : tm[4] ? String(Number(tm[4].replace('分', ''))).padStart(2, '0') : '00';
  const time = `${Number(tm[1] ?? tm[3])}:${min}`;
  // 日付は待ち合わせの行を先に、無ければ1通全体から（「6/22（月）15:00よりご案内…」→「15:00にクラウンハイム夕陽丘現地…」）
  const dateScope = /([0-9]{1,2})\s*[\/月]\s*([0-9]{1,2})|本日|今日|明日|(?<![0-9\/月])[0-9]{1,2}\s*日(?!間)/.test(scope) ? scope : t;
  const md = dateScope.match(/([0-9]{1,2})\s*[\/月]\s*([0-9]{1,2})/);
  let dateMD: string | null = md ? `${Number(md[1])}/${Number(md[2])}` : null;
  if (!dateMD && Number.isFinite(Date.parse(sentAt ?? ''))) {
    const base = Date.parse(sentAt!);
    const dOnly = dateScope.match(/(?<![0-9\/月])([0-9]{1,2})\s*日(?!間)/);
    if (/本日|今日/.test(dateScope)) { const p = jstParts(base); dateMD = `${p.m}/${p.d}`; }
    else if (/明後日/.test(dateScope)) { const p = jstParts(base + 2 * 86_400_000); dateMD = `${p.m}/${p.d}`; }
    else if (/明日/.test(dateScope)) { const p = jstParts(base + 86_400_000); dateMD = `${p.m}/${p.d}`; }
    else if (dOnly) {
      // 「10日12時半に」: 月は案内した日から（案内日より前の日なら翌月）
      const p = jstParts(base); const d = Number(dOnly[1]);
      const m = d >= p.d ? p.m : p.m === 12 ? 1 : p.m + 1;
      if (d >= 1 && d <= 31) dateMD = `${m}/${d}`;
    }
  }
  // 場所: 時刻の後ろ「に〇〇」〜「現地／待ち合わせ／エントランス」の前（無ければ待ち合わせの行）
  const after = scope.slice((tm.index ?? 0) + tm[0].length).replace(/^\s*(?:分|半)?\s*(?:より|から|〜|~)?\s*に?\s*/, '');
  //   「11:50分に現地エントランス前」のように場所を書いていない時は null（行全体を場所にしない）
  const place = (after.split(/現地|待ち合わせ|お待ち合わせ|エントランス|集合|住所|〒/)[0] ?? '').replace(/[、。！!\s]+$/g, '').trim().slice(0, 40) || null;
  return { dateMD, time, place };
}

/**
 * 約束の記録に種類とピッカーを足す（2026-10-21 LINK_PROMISE_PICKER）。ピックアップの約束＝pickupKind（新着/ピックアップ）＋pickerKey・
 *   確認の約束＝pickerKey（check_pattern）。送信時の記録（sent_facts.detail）にそのまま残る。既にある値は上書きしない
 */
export function annotatePromiseRecord<T extends LedgerEntry | null>(e: T): T {
  if (!e || e.status !== 'promised' || !linkPromisePickerEnabled()) return e;
  if (e.kind === 'pickup_declared' && !e.detail.pickupKind) Object.assign(e.detail, withPickupKind(e.detail.sentence, e.evidence, e.detail.watch));
  if (e.kind === 'confirmation_promised' && !e.detail.pickerKey) Object.assign(e.detail, withConfirmPickerKey(e.detail.object));
  return e;
}
// 2026-11-30 作業員L: 見積の約束の続ける形（LEDGER_ESTIMATE_DECL_WIDE・既定 off）。画面からも読まれる＝switch-stage を読まず、サーバーで置かれる globalThis.__switchStagedOn を使う
type LedgerStagedFn = (name: string, env: Record<string, string | undefined>, d: { kind: "off" }) => boolean;
export function ledgerEstimateDeclWideOn(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: LedgerStagedFn }).__switchStagedOn;
  const name = 'LEDGER_ESTIMATE_DECL_WIDE';
  return g ? g(name, env, { kind: 'off' }) : (env[name] ?? '').trim().toLowerCase() === 'on';
}
/** 「御見積書も併せてお送りさせていただき、」（続ける形）。過去形（させていただきました）は当たらない */
export const STAFF_ESTIMATE_DECL_WIDE_RE = /(?:御|お)?見積(?:書|り|もり)[^\n。]{0,40}?(?:作成|お送り|お出し)させて(?:頂|いただ)き[、,]/;
/**
 * 2026-12-23 作業員W2（統括役の頼み C・竹内さんの決め fb9b0e79「探させて頂きます等の探す約束も、カレンダーとやることリストの【必ず】に出す」・台帳 #1488）:
 *   約束の網（reply-context.STAFF_PICKUP_DECL_RE）は「ピックアップ／お探し／お部屋探し…させて頂きます」だけで、
 *   スタッフの「（お部屋）探させて頂きます」（60日で未来形の手打ち 20通余り・「粉浜駅周辺全域から…お部屋探させていただきます」）を約束と読まず、
 *   台帳に探す約束が開かない＝カレンダー・やることの【必ず】にも、ブレインの「探す約束が開いている」にも届いていなかった。
 *   形: 分かれ道（網に当たらない通の追加の枝）。未来形の「探させて頂きます」の文だけ（過去形「探させて頂きましたが」・「探させて頂いております」は当たらない）。
 *   お客様の行動が先に要る条件の文（「フォームお送りいただけましたら…探させていただきます」「ご希望のエリア追加いただけましたら…」）は約束にしない
 *   （確認の約束と同じ CONDITIONAL_PROMISE_RE・統括役「条件つきの〜いただけましたら探させて頂きますは除く」）。
 *   送信時の記録（sent_facts）は送った時に1回だけ書く＝on にした後の送信と、記録の無い古い通の読み直しにだけ効く（過去の記録は書き換えない）。
 *   既定 off（LEDGER_SAGASU_PROMISE=on・段の表で上げる）。画面からも読まれる＝ledgerEstimateDeclWideOn と同じ口
 */
export function ledgerSagasuPromiseOn(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: LedgerStagedFn }).__switchStagedOn;
  const name = 'LEDGER_SAGASU_PROMISE';
  return g ? g(name, env, { kind: 'off' }) : (env[name] ?? '').trim().toLowerCase() === 'on';
}
/** 未来形の「探させて頂きます」（「探させていただきますので」も入る・過去形と「探させて頂いて」は入らない） */
export const STAFF_SAGASU_PROMISE_RE = /探させて(?:頂|いただ)きます/;
/** 探す約束の文（条件の文は飛ばす）。無ければ null */
export function findSagasuPromiseSentence(sentences: ReadonlyArray<string>): string | null {
  return sentences.find((s) => STAFF_SAGASU_PROMISE_RE.test(s) && !CONDITIONAL_PROMISE_RE.test(s)) ?? null;
}
/** 網（STAFF_PICKUP_DECL_RE）に当たらず、この枝だけが探す約束と読む通か（試験の印・監査の数え） */
export function sagasuPromiseOnlyText(text: string | null | undefined): boolean {
  const t = (text ?? '').trim();
  if (!t || STAFF_PICKUP_DECL_RE.test(t)) return false;
  return !!findSagasuPromiseSentence(t.split(/\n|(?<=[。！!？?])(?![。！!？?])/));
}
/**
 * 試験の印 sagasu_promise（brain-core は呼び出しの1行だけ・スイッチの読みと数えはここ＝KB ac338e01）:
 *   on の時だけ、窓のスタッフの通のうち網に当たらない探す約束の通の数を marks に入れる（0 の時・off の時は何もしない）
 */
export function sagasuPromiseMarkInto(marks: Record<string, number>, messages: ReadonlyArray<{ sender: string; text: string | null }>, env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): void {
  if (!ledgerSagasuPromiseOn(env)) return;
  const n = messages.filter((m) => m.sender !== 'customer' && sagasuPromiseOnlyText(m.text)).length;
  if (n) marks.sagasu_promise = n;
}
/** スタッフ本文1通 → 台帳エントリ（本文 regex＝confidence 1）。時制で promised / done を分ける */
export function classifyStaffTextForLedger(text: string, at: string | null): LedgerEntry | null {
  const e = annotatePromiseRecord(classifyStaffTextForLedgerRaw(text, at));
  // 2026-11-23 作業員L（found_gap）: 約束の行に期日を読む文（dueText）。既定 on（止める LEDGER_PROMISE_DUE_TEXT=off）
  if (e && e.status === 'promised' && e.detail.dueText == null && ledgerPromiseDueTextEnabled()) {
    const d = promiseDueTextOf(text, e.kind);
    if (d) e.detail.dueText = d;
  }
  return e;
}
function classifyStaffTextForLedgerRaw(text: string, at: string | null): LedgerEntry | null {
  const t = (text ?? '').trim();
  if (!t) return null;
  const base = (kind: LedgerKind, status: LedgerStatus, evidence: string, detail: LedgerEntry['detail'] = {}): LedgerEntry =>
    ({ kind, status, at, source: 'staff_text', confidence: 1, evidence: evidence.slice(0, 40), detail });
  if (MEDIA_ONLY_RE.test(t)) return base('media_sent', 'done', t);
  const lastLine = t.split('\n').filter(Boolean).slice(-1)[0] ?? '';
  const isEstimate = STAFF_ESTIMATE_WORD_RE.test(t);
  // 実行（過去形・成果物）を先に判定。見積語があれば物件ではなく見積の送付（staffEstimateDelivered: 見積の文そのものの時制・成果物の印。ゆうこ事例）
  if (isEstimate && staffEstimateDelivered(t)) {
    return base('estimate_sent', 'done', t.match(STAFF_ESTIMATE_WORD_RE)![0], { estimateFor: extractPropertyLabels(t) });
  }
  // 内覧の待ち合わせの案内（手打ちで場所・時刻を変えた時も AIX 待ち合わせ場所と同じ事実）。内覧打診より先に見る
  //   日程の打診（「ご都合よろしいお日にち」「いかがでしょうか」＝まだ決まっていない）は含めない
  const appt = /ご都合|いかが|でしょうか|ございますか/.test(t) ? null : extractViewingAppointment(t, at);
  if (appt) return base('meeting_place_sent', 'done',`${appt.dateMD ?? ''} ${appt.time ?? ''} ${appt.place ?? ''}`.trim(), { appointment: appt });
  // 2026-09-14: 文ごとに見る。物件を送った文（見積の語が無い文に完了形・URL）があれば物件送付。
  //   見積書の約束は条件なしの文だけ（「お気に召されましたら…御見積書もお送りさせていただきます」は案内で約束ではない）
  //   旧: 1通に見積の語があると物件送付に数えず、「お送りさせていただきました（物件）＋お気に召されましたら御見積書も」を見積書の送付にしていた
  const sentences = t.split(/\n|(?<=[。！!？?])(?![。！!？?])/);
  const propsDone = !STAFF_NON_PROPERTY_RE.test(t)
    && sentences.some((s) => (STAFF_PROPERTIES_DONE_RE.test(s) || STAFF_URL_SEND_RE.test(s)) && !STAFF_ESTIMATE_WORD_RE.test(s));
  const estDecl = sentences.find((s) => STAFF_ESTIMATE_DECL_RE.test(s) && !/お気に召され|ございましたら|ございますれば|でしたら|あれば|(?:頂|いただ)けましたら/.test(s));
  if (estDecl && !propsDone) return base('estimate_declared', 'promised', estDecl.match(STAFF_ESTIMATE_DECL_RE)![0], { estimateFor: extractPropertyLabels(t) });
  if (propsDone || (!isEstimate && !STAFF_NON_PROPERTY_RE.test(t) && (STAFF_PROPERTIES_DONE_RE.test(t) || STAFF_URL_SEND_RE.test(t)))) {
    const names = extractPropertyLabels(t);
    const ev = t.match(STAFF_PROPERTIES_DONE_RE)?.[0] ?? t.match(STAFF_URL_SEND_RE)![0];
    return base('properties_sent', 'done', ev, { propertyNames: names, propertyCount: Math.max(1, names.length) });
  }
  if (STAFF_VIEWING_INVITE_RE.test(t)) return base('viewing_invited', 'done', t.match(STAFF_VIEWING_INVITE_RE)![0]);
  if (STAFF_APPLY_PUSH_RE.test(t)) return base('application_guided', 'done', t.match(STAFF_APPLY_PUSH_RE)![0]);
  if (STAFF_CONDITION_ASK_RE.test(t)) return base('condition_asked', 'done', t.match(STAFF_CONDITION_ASK_RE)![0]);
  // 2026-09-26: 文単位で見る（条件付き・推量の文「募集に出ていない可能性もございます」は報告にしない）
  const reportSentence = findConfirmReportSentence(t);
  if (reportSentence) {
    const ev = reportSentence.match(STAFF_CONFIRM_REPORT_RE)?.[0] ?? reportSentence.match(LEDGER_CONFIRM_REPORT_RE)?.[0] ?? reportSentence;
    return base('confirmation_reported', 'done', ev, { object: reportObjectOf(reportSentence, t, true) });
  }
  // 宣言（未来形）。ピックアップ宣言は確認約束より先（「ピックアップ出来次第お送り」を確認約束にしない）
  const watchSentence = sentences.find((s) => isPropertyWatchDeclaration(s));
  // 2026-10-28（響夢さん）: 「（お客様が）お部屋探し再開いただくのをオススメ致します」は約束ではない（LEDGER_RESUME_ADVICE_NOT_PROMISE=on の時だけ外す・resume-advice.ts）
  const tPick = pickupTextWithoutAdvice(t, sentences);
  if (STAFF_PICKUP_DECL_RE.test(tPick)) {
    const pickupSentence = sentences.find((s) => STAFF_PICKUP_DECL_RE.test(s) && !(tPick !== t && isCustomerSearchAdvice(s)));
    return base('pickup_declared', 'promised', tPick.match(STAFF_PICKUP_DECL_RE)![0],
      { sentence: promiseSentenceText(pickupSentence), ...(watchSentence ? { watch: true } : {}) });
  }
  // 2026-12-23 作業員W2（fb9b0e79・LEDGER_SAGASU_PROMISE 既定 off）: 網に当たらない「（お部屋）探させて頂きます」の文も探す約束（条件の文は除く）
  const sagasuSentence = ledgerSagasuPromiseOn() ? findSagasuPromiseSentence(sentences) : null;
  if (sagasuSentence) {
    return base('pickup_declared', 'promised', sagasuSentence.match(STAFF_SAGASU_PROMISE_RE)![0],
      { sentence: promiseSentenceText(sagasuSentence), ...(watchSentence ? { watch: true } : {}) });
  }
  // 2026-09-17 竹内（慶次事例）: 「引き続き新着で〇〇さんにオススメできるお部屋確認させていただきます」だけの通も
  //   物件を探し続ける宣言＝ピックアップの約束（管理会社への確認ではない）。STAFF_PICKUP_DECL_RE に当たらない形を拾う
  if (watchSentence) {
    return base('pickup_declared', 'promised', watchSentence.match(/(?:確認|お調べ|チェック)[^\n。！!？?]{0,12}/)?.[0] ?? '確認',
      { sentence: promiseSentenceText(watchSentence), watch: true });
  }
  if (STAFF_CONFIRM_DECL_RE.test(t)) {
    const declSentence = sentences.find((s) => STAFF_CONFIRM_DECL_RE.test(s)) ?? null;
    return base('confirmation_promised', 'promised', t.match(STAFF_CONFIRM_DECL_RE)![0], { object: confirmObjectOf(t), sentence: confirmTopicSentence(sentences, declSentence), ...confirmPropertyDetail(t) });
  }
  // 「Nicher'a 加美の募集状況確認させていただきます！！」だけの通（ご連絡・出来次第が無い）も確認の約束（慶次事例 2026-09-16）
  const bare = findConfirmPromiseSentence(sentences);
  // 2026-10-18 竹内さん 10/18: 「ライフラインのお手続きにつきましては別途ご案内させて頂きます」も約束（答えは AIX【確認した→ライフラインについて】）。戻す AIX_MGMT_LIFELINE=off
  if (!bare && aixMgmtLifelineEnabled()) {
    const ls = sentences.find((x) => LIFELINE_PROMISE_RE.test(x));
    if (ls) return base('confirmation_promised', 'promised', ls.match(LIFELINE_PROMISE_RE)![0], { object: 'ライフライン', sentence: promiseSentenceText(ls) });
  }
  if (bare) return base('confirmation_promised', 'promised', bare.evidence, { object: confirmObjectOf(bare.sentence) ?? confirmObjectOf(t), sentence: confirmTopicSentence([bare.sentence, ...sentences], bare.sentence), ...confirmPropertyDetail(t) });
  // 2026-10-20 STAFF_ONLY_AIX_1020 mgmt_pending: 管理会社の返事待ち（「確認いただいております」「確認中」「ご返答あり次第ご連絡」）も確認の約束
  if (staffOnlyAix1020('mgmt_pending')) {
    const mp = findMgmtPendingSentence(sentences);
    if (mp) return base('confirmation_promised', 'promised', mp.evidence, { object: confirmObjectOf(mp.sentence) ?? confirmObjectOf(t), sentence: confirmTopicSentence([mp.sentence, ...sentences], mp.sentence), mgmtPending: true, ...confirmPropertyDetail(t) });
  }
  // 2026-12-06 作業員C（台帳 #976）: お客様の材料待ちの確認の約束（「物件名ご教授いただけましたら…お調べさせて頂きます」）。既定 off
  if (ledgerAwaitCustomerPromiseOn()) {
    const aw = findAwaitCustomerConfirm(sentences);
    if (aw) return base('confirmation_promised', 'promised', aw.evidence, { object: confirmObjectOf(aw.sentence) ?? confirmObjectOf(t), sentence: promiseSentenceText(aw.sentence), awaitingCustomer: aw.what });
  }
  if (STAFF_QUESTION_RE.test(lastLine)) return base('question_asked', 'done', lastLine.slice(-30));
  return null;
}

/**
 * スタッフ本文1通 → 台帳エントリの配列（1通に複数の行為があれば全部）。先頭が主な行為（classifyStaffTextForLedger と同じ）。
 * 2026-09-14 竹内（ゆうこ事例）: 1通に「お支払いの説明＋御見積書を作成しお送り（約束）＋お部屋ピックアップさせて頂きます（約束）」があっても
 *   1つの種類しか記録されず、ピックアップの約束が消えていた。見積書の約束・待ち合わせ・ピックアップの約束・確認の約束は、主な行為と別でも記録する。
 * 送信時の記録（sent_facts・send-line-message）と、記録の無い古いメッセージの読み直し（buildActionLedger ②）が同じ関数
 */
export function classifyStaffTextFacts(text: string, at: string | null): LedgerEntry[] {
  const primary = classifyStaffTextForLedger(text, at);
  if (!primary) return [];
  const out: LedgerEntry[] = [primary];
  if (primary.kind === 'media_sent') return out;
  const t = (text ?? '').trim();
  const has = (...ks: LedgerKind[]) => out.some((e) => ks.includes(e.kind));
  const add = (kind: LedgerKind, status: LedgerStatus, evidence: string, detail: LedgerEntry['detail'] = {}) =>
    out.push({ kind, status, at, source: 'staff_text', confidence: 1, evidence: evidence.slice(0, 40), detail });
  const sentences = t.split(/\n|(?<=[。！!？?])(?![。！!？?])/);
  if (!has('estimate_sent', 'estimate_declared')) {
    // 2026-11-30 作業員L（#878 ② の照らし a59bedf9・LEDGER_ESTIMATE_DECL_WIDE・段階で読む・既定 off）:
    //   「御見積書も併せてお送りさせていただき、明日中に…ピックアップ」＝続ける形（させていただき、）の見積の約束を取りこぼしていた
    const wide = ledgerEstimateDeclWideOn();
    const estDeclOf = (x: string) => x.match(STAFF_ESTIMATE_DECL_RE) ?? (wide ? x.match(STAFF_ESTIMATE_DECL_WIDE_RE) : null);
    const s = sentences.find((x) => !!estDeclOf(x) && !/お気に召され|ございましたら|ございますれば|でしたら|あれば|(?:頂|いただ)けましたら/.test(x));
    if (s) add('estimate_declared', 'promised', estDeclOf(s)![0], { estimateFor: extractPropertyLabels(t) });
  }
  if (!has('meeting_place_sent') && !/ご都合|いかが|でしょうか|ございますか/.test(t)) {
    const appt = extractViewingAppointment(t, at);
    if (appt) add('meeting_place_sent', 'done', `${appt.dateMD ?? ''} ${appt.time ?? ''} ${appt.place ?? ''}`.trim(), { appointment: appt });
  }
  const tPick = pickupTextWithoutAdvice(t, sentences);
  if (!has('pickup_declared', 'properties_sent', 'condition_asked') && STAFF_PICKUP_DECL_RE.test(tPick) && !STAFF_CONDITION_ASK_RE.test(t)) {
    add('pickup_declared', 'promised', tPick.match(STAFF_PICKUP_DECL_RE)![0], { sentence: promiseSentenceText(sentences.find((s) => STAFF_PICKUP_DECL_RE.test(s) && !(tPick !== t && isCustomerSearchAdvice(s)))) });
  }
  // 2026-12-23 作業員W2（fb9b0e79・LEDGER_SAGASU_PROMISE 既定 off）: 確認の結果の報告が主な行為の通（「〜探させて頂きましたが募集ございませんでした。引き続き探させて頂きます」）でも探す約束を残す
  //   網の約束と同じ所で止める（物件を送った通・条件を聞いた通には足さない）
  if (!has('pickup_declared', 'properties_sent', 'condition_asked') && !STAFF_CONDITION_ASK_RE.test(t) && ledgerSagasuPromiseOn()) {
    const ss = findSagasuPromiseSentence(sentences);
    if (ss) add('pickup_declared', 'promised', ss.match(STAFF_SAGASU_PROMISE_RE)![0], { sentence: promiseSentenceText(ss) });
  }
  // 2026-09-26: 報告が主な行為になった通（「確認させて頂きましたところ募集終了…／ご条件に合ったお部屋を新着物件併せて確認させて頂きます」）でも
  //   物件を探し続ける宣言は残す（旧は宣言が主な行為だった）
  if (!has('pickup_declared', 'properties_sent', 'condition_asked')) {
    const w = sentences.find((s) => isPropertyWatchDeclaration(s));
    if (w) add('pickup_declared', 'promised', w.match(/(?:確認|お調べ|チェック)[^\n。！!？?]{0,12}/)?.[0] ?? '確認', { sentence: promiseSentenceText(w), watch: true });
  }
  // 2026-09-26（穴2）: 主な行為が物件送付・見積書・待ち合わせでも、同じ通の確認結果の報告は別に記録する
  //   （「1件募集中でしたのでお送りさせて頂きました」「1番手でお申込みが入りましたので2番手…」「確認させて頂きましたが専任のお部屋…引き続き新着で」）。
  //   主な行為は変えない（送付件数を減らさない）。報告を足すと、その前の確認の約束が「履行済み」になる（⑥の履行リンク）
  if (!has('confirmation_reported')) {
    const r = findConfirmReportSentence(t);
    if (r) add('confirmation_reported', 'done', r.match(STAFF_CONFIRM_REPORT_RE)?.[0] ?? r.match(LEDGER_CONFIRM_REPORT_RE)?.[0] ?? r, { object: reportObjectOf(r, t, false) });
  }
  // 文ごとに見る（旧: 通全体にピックアップの宣言があると確認の約束を捨てた → 慶次「ピックアップ出来次第お送り＋保証会社の件も確認させて頂きます」の確認が落ちた）
  //   2026-09-26: 報告と同じ通の別の文の約束（「保証会社審査中とのご返事でした。月曜日に再度確認させていただきます」）も残す。
  //   報告の文そのものは findConfirmPromiseSentence が飛ばす（報告を約束に読まない）。並びは報告→約束なので、この約束は未履行のまま
  if (!has('confirmation_promised')) {
    const c = findConfirmPromiseSentence(sentences);
    if (c) add('confirmation_promised', 'promised', c.evidence, { object: confirmObjectOf(c.sentence) ?? confirmObjectOf(t), sentence: confirmTopicSentence([c.sentence, ...sentences], c.sentence), ...confirmPropertyDetail(t) });
    // 2026-10-20 STAFF_ONLY_AIX_1020 mgmt_pending: 同じ通に済みの行い（御見積書の送付 等）があっても、管理会社の返事待ちの文は確認の約束として残す（本番 2996）
    else if (staffOnlyAix1020('mgmt_pending')) {
      const mp = findMgmtPendingSentence(sentences);
      if (mp) add('confirmation_promised', 'promised', mp.evidence, { object: confirmObjectOf(mp.sentence) ?? confirmObjectOf(t), sentence: confirmTopicSentence([mp.sentence, ...sentences], mp.sentence), mgmtPending: true, ...confirmPropertyDetail(t) });
    }
  }
  return out.map(annotatePromiseRecord);
}

/** AIX 待ち合わせ場所の画面入力（「9/14（月）」「12:00〜14:00」）→ 待ち合わせ（送信時の記録 sent_facts・内覧の記録） */
export function appointmentFromMeetingInput(m: { date?: string | null; time?: string | null; propertyName?: string | null } | null | undefined): ViewingAppointment | null {
  if (!m?.date) return null;
  const md = m.date.normalize('NFKC').match(/(\d{1,2})\s*[\/月]\s*(\d{1,2})/);
  if (!md) return null;
  const tm = (m.time ?? '').normalize('NFKC').match(/(\d{1,2})\s*[:：時]\s*(\d{2})?/);
  return { dateMD: `${Number(md[1])}/${Number(md[2])}`, time: tm ? `${Number(tm[1])}:${tm[2] ?? '00'}` : null, place: (m.propertyName ?? '').trim() || null };
}

/** M/D → YYYY-MM-DD（日本時間。送った日から見て半年以上前の月なら翌年＝12月に 1/5 の案内） */
export function appointmentYmd(dateMD: string, sentAt: string): string | null {
  const [m, d] = dateMD.split('/').map(Number);
  if (!m || !d) return null;
  const p = jstParts(Number.isFinite(Date.parse(sentAt)) ? sentAt : Date.now());
  const y = m < p.m - 6 ? p.y + 1 : m > p.m + 6 ? p.y - 1 : p.y;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** AIX の種類 → 台帳の行為（log-aix-usage が送信時の記録 sent_facts を書く時と、台帳 ① が同じ対応表） */
export function aixLedgerKind(aixType: string | null | undefined): { kind: LedgerKind; status: LedgerStatus } | null {
  return aixType ? AIX_KIND[aixType] ?? null : null;
}

/**
 * AIX の本文に書き足された「これからやる約束」（ピックアップ・見積書・確認）。その AIX 自身が届けた物の約束は除く。
 * 2026-09-15 竹内（ゆうこ事例）: AIX【初期費用について】の末尾に「南向き・5階以上・御堂筋線沿線のご条件でも改めてオススメできるお部屋
 *   ピックアップさせて頂きます！！」と書き足して送った → 送信時の記録は「初期費用の説明」だけで約束が残らず、ブレインは約束の履行
 *   （AIX【物件ピックアップした】）と判定できなかった（一覧に AIX が出ない）。AIX の本文も手打ちと同じ分類で約束を読む
 */
export function aixTextPromises(aixType: string | null | undefined, text: string | null | undefined, at: string | null, opts: { estimateEnclosed?: boolean } = {}): LedgerEntry[] {
  const t = (text ?? '').trim();
  if (!t) return [];
  const self = aixLedgerKind(aixType)?.kind ?? null;
  return classifyStaffTextFacts(t, at).filter((e) => e.status === 'promised'
    && (e.kind === 'pickup_declared' || e.kind === 'estimate_declared' || e.kind === 'confirmation_promised')
    && !(e.kind === 'pickup_declared' && self === 'properties_sent')
    && !(e.kind === 'estimate_declared' && (self === 'estimate_sent' || opts.estimateEnclosed === true))
    && !(e.kind === 'confirmation_promised' && (self === 'confirmation_reported' || self === 'confirmation_promised')
      // 2026-10-20 STAFF_ONLY_AIX_1020 mgmt_pending: 【物件確認した】の本文の「管理会社に〜確認いただいております」（別の要件の返事待ち）は残す
      && !(self === 'confirmation_reported' && e.detail.mgmtPending && staffOnlyAix1020('mgmt_pending'))));
}

/**
 * 送信時の記録（sent_facts）の1行。送った時に1回だけ書く（2026-09-14 竹内「自分が送った内容を記憶して次の解析に引き継ぐ」）。
 *   origin=aix: log-aix-usage（AIX の種類・画面入力の待ち合わせの日時・物件・見積の同封）／origin=staff_text: send-line-message（手打ちの本文を classifyStaffTextFacts で1回分類）
 */
export type RecordedFact = {
  sent_at: string;
  origin: 'aix' | 'staff_text';
  aix_type?: string | null;
  kind: string;
  status: string;
  line_message_id?: string | null;
  detail?: LedgerEntry['detail'] | null;
  evidence?: string | null;
};
const LEDGER_KINDS = new Set<string>(['pickup_declared', 'properties_sent', 'estimate_declared', 'estimate_sent', 'viewing_invited', 'meeting_place_sent', 'question_asked',
  'confirmation_promised', 'confirmation_reported', 'condition_asked', 'application_guided', 'followup_sent', 'media_sent', 'cost_explained', 'cost_breakdown_explained',
  'call_requested', 'call_followup_sent', 'guarantor_explained']);
function entryFromRecorded(f: RecordedFact): LedgerEntry | null {
  if (!LEDGER_KINDS.has(f.kind) || (f.status !== 'done' && f.status !== 'promised')) return null;
  return {
    kind: f.kind as LedgerKind, status: f.status as LedgerStatus, at: f.sent_at,
    // 送信時の記録: AIX は aix_log（conf3）、手打ちは本文（送った時に1回分類して保存＝conf2）
    source: f.origin === 'aix' ? 'aix_log' : 'staff_text', confidence: f.origin === 'aix' ? 3 : 2,
    evidence: (f.evidence ?? `${f.origin}:${f.aix_type ?? f.kind}`).slice(0, 40), detail: { ...(f.detail ?? {}) },
  };
}

/** ブレインに渡す台帳の行（中身つき・新しい順に最大 max 件）。ブレインには物件名も渡す（返信生成の台帳注記は物件名を書かない＝竹内方針2） */
export function buildLedgerLinesForBrain(ledger: ActionLedger, max = 8): string {
  const rows = ledger.entries.filter((e) => e.kind !== 'media_sent').slice(-max);
  if (rows.length === 0) return '';
  const src = (e: LedgerEntry) => e.source === 'aix_log' ? 'AIX' : e.source === 'staff_text' ? (e.confidence >= 2 ? '手打ち・送信時の記録' : '手打ち') : e.source === 'line_task' ? 'やること' : '履歴';
  const det = (e: LedgerEntry) => {
    const d = e.detail ?? {};
    if (e.kind === 'meeting_place_sent' && d.appointment) return `${d.appointment.dateMD ?? '?'} ${d.appointment.time ?? ''} ${d.appointment.place ?? ''}`.trim();
    if (e.kind === 'properties_sent') return `${d.propertyCount ?? 1}件${d.propertyNames?.length ? `: ${d.propertyNames.slice(0, 3).join('・')}` : ''}`;
    if ((e.kind === 'estimate_sent' || e.kind === 'estimate_declared') && d.estimateFor?.length) return d.estimateFor.slice(0, 3).join('・');
    // 2026-09-15 竹内（YUYA 事例）: 保証会社の案内はブレインに物件名と会社名・種類も渡す（次の一手＝どの物件の審査に進むかの前提）
    //   種類は日本語（独立系／信販系／信用系・不明は「不明・その他」）＝ラベルの1表は guarantor-companies に置く
    if (e.kind === 'guarantor_explained' && d.guarantors?.length) return `${d.guarantors.slice(0, 5).map((g) => `${g.name}: ${g.company}（${guarantorTypeJa(g.type)}）`).join('／')}${d.parallel ? '／並行審査を勧めた' : ''}`;
    // 2026-09-26（穴2）: 物件ごとの確認結果（どの物件がどうだったか）。旧は「結果=available」だけで、報告済みの物件を「確認する旨」と方向に書いていた
    if (e.kind === 'confirmation_reported' && d.propStatuses?.length && d.propertyNames?.length) {
      return `結果: ${d.propertyNames.slice(0, 6).map((nm, i) => `${nm}=${REPORT_STATUS_JA[d.propStatuses![i] ?? ''] ?? d.propStatuses![i] ?? '?'}`).join('／')}`;
    }
    if (d.checkPattern) return `結果=${REPORT_STATUS_JA[d.checkPattern] ?? d.checkPattern}`;
    if (d.awaitingCustomer) return `${d.object ? `対象=${d.object}・` : ''}${awaitCustomerNote(d.awaitingCustomer, d.materialAt, (iso) => fmtJst(iso))}`;
    if (d.object) return `対象=${d.object}`;
    return '';
  };
  const lines = rows.map((e) => {
    const what = e.status === 'promised' ? `${ledgerKindJa(e)}を宣言（${e.fulfilledBy == null ? 'まだ履行していない' : '履行済み'}）` : `${ledgerKindJa(e)}を実行`;
    const d = det(e);
    return `・${fmtJst(e.at)} ${what}${d ? `（${d}）` : ''}［${src(e)}］`;
  });
  return `\n【こちらが送ったこと・約束したこと（行動台帳・古→新・確定事実）】\n${lines.join('\n')}`;
}

/** ブレインに渡す内覧の流れの段（毎回変わる側＝user 側。none・内覧後は空） */
export function buildViewingFlowForBrain(ledger: ActionLedger): string {
  return ledger.facts.viewingFlow ? buildViewingFlowBrainText(ledger.facts.viewingFlow) : '';
}

/** 直前スタッフ発言に対応する台帳エントリを選ぶ。
 *  2026-09-10 Fable5 Sさん事例: AIX 送信は page.tsx → line-tasks/complete により、その会話の全 pending タスクを
 *  直後に completed にするため `line_tasks.completed_at > aix.sent_at` が **構造上 常に成立**する
 *  （差は数百ms〜数秒＝必ず ±3分窓内）。旧実装は「at が後」というだけで conf2 の記帳行を採用し、
 *  AIX 自身を別の行動で上書きしていた（Sさん事例は 0.898 秒差で敗北）。さらに完全同時刻でも
 *  ⑤ の confidence 降順 → stable sort → .reverse() で低信頼が勝つ逆向きだった。
 *  優先順位: ①顧客に送られた証拠か ②confidence ③実発言時刻への近さ ④at（安定化） */
function pickLastStaffEntry(merged: LedgerEntry[], lastStaffAt: number): LedgerEntry | null {
  const win = merged.filter((e) => near(ms(e.at), lastStaffAt, AIX_ATTACH_WINDOW_MS));
  if (win.length === 0) return null;
  // 2026-10-20 STAFF_ONLY_AIX_1020 mgmt_pending: 最後の発言に管理会社の返事待ち（まだ果たしていない確認の約束）があれば、それを最後の行いにする
  //   （同じ通の御見積書の送付・確認の報告より先。お礼・了承の番に約束を果たす AIX を立てる resolveStaffPromiseAix が読む）
  if (staffOnlyAix1020('mgmt_pending')) {
    const pending = win.find((e) => e.kind === 'confirmation_promised' && e.status === 'promised' && e.detail.mgmtPending && e.fulfilledBy == null);
    if (pending) return pending;
  }
  const rank = (e: LedgerEntry): number[] => [
    LEDGER_OUTBOUND_SOURCES.has(e.source) ? 1 : 0,
    e.confidence,
    -Math.abs(ms(e.at) - lastStaffAt),
    ms(e.at) || 0,
  ];
  return [...win].sort((a, b) => {
    const x = rank(a), y = rank(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
    return 0;
  })[0] ?? null;
}

/** 確認結果の状態の日本語（AIX 物件確認した の prop_statuses / check_pattern / line_tasks.result） */
export const REPORT_STATUS_JA: Record<string, string> = {
  available: "募集中", unavailable: "募集終了", vacating: "退去予定", move_out_planned: "退去予定", alternative: "代わりのお部屋を案内",
  taken: "申込あり", second_position: "2番手", mgmt_availability: "募集状況",
};
/**
 * 報告した確認結果の中身（物件名なし）。物件ごとの状態があれば件数（「募集中1件・募集終了2件」）、無ければ check_pattern の日本語。
 * 生成プロンプト（竹内方針2: 物件名を渡さない）と連投の途中の注記で使う。ブレインには buildLedgerLinesForBrain が物件名つきで渡す
 */
export function reportDetailOf(e: LedgerEntry | null): string | null {
  if (!e || e.kind !== "confirmation_reported") return null;
  const st = e.detail.propStatuses ?? [];
  if (st.length) {
    const n = new Map<string, number>();
    for (const x of st) { const k = REPORT_STATUS_JA[x] ?? x; n.set(k, (n.get(k) ?? 0) + 1); }
    return [...n].map(([k, c]) => `${k}${c}件`).join("・");
  }
  const cp = e.detail.checkPattern ?? null;
  return cp ? (REPORT_STATUS_JA[cp] ?? null) : null;
}

export function buildActionLedger(input: LedgerInput): ActionLedger {
  const now = input.now ?? Date.now();
  const msgs = input.messages ?? [];
  const aixRows = (input.recentAixRows ?? []).filter((r) => !!r.aix_type);
  const entries: LedgerEntry[] = [];
  // 送信時の記録（sent_facts）: 使ったものに印を付け、最後に残りを足す（取得範囲より古い送信も忘れない）
  const recorded = (input.recordedFacts ?? []).map((f) => ({ f, used: false }));
  const recordedAixNear = (aixType: string, at: number) => recorded.filter((x) => x.f.origin === 'aix' && x.f.aix_type === aixType && near(ms(x.f.sent_at), at, AIX_ATTACH_WINDOW_MS));

  // ① aix_usage_logs（confidence 3）— 実行の一次証拠。sent_at > created_at
  for (const r of aixRows) {
    const map = AIX_KIND[r.aix_type as string];
    if (!map) continue;
    const at = r.sent_at ?? r.created_at ?? null;
    const names = uniq([...(r.property_names ?? []), ...extractPropertyLabels(r.generated_text)]);
    const e: LedgerEntry = {
      kind: map.kind, status: map.status, at, source: 'aix_log', confidence: 3,
      evidence: `${r.aix_type}${r.check_pattern ? '/' + r.check_pattern : ''}@${at ?? '?'}`,
      detail: { checkPattern: r.check_pattern ?? null },
    };
    if (map.kind === 'properties_sent') { e.detail.propertyNames = names; e.detail.propertyCount = Math.max(1, names.length); }
    if (map.kind === 'estimate_sent') e.detail.estimateFor = names;
    if (map.kind === 'application_guided' && APPLY_FORM_TEXT_RE.test(String(r.generated_text ?? ''))) e.detail.applyForm = true;
    if (map.kind === 'meeting_place_sent') e.detail.appointment = extractViewingAppointment(r.generated_text, at);
    if (map.kind === 'confirmation_reported' && names.length) {
      e.detail.propertyNames = names;
      if (Array.isArray(r.prop_statuses) && r.prop_statuses.length) e.detail.propStatuses = r.prop_statuses.map(String);
    }
    // 送信時の記録があれば中身（画面で入力した待ち合わせの日時・物件 等）はそちらを正にする
    for (const x of recordedAixNear(r.aix_type as string, ms(at))) {
      // AIX 本文に書き足した約束（aixTextPromises）はこの AIX の行とは別の行として ②' で入れる（2026-09-15 ゆうこ事例: ここで使用済みにして捨てていた）
      if (x.f.kind !== map.kind && !(x.f.kind === 'estimate_sent' && r.estimate_sent === true)) continue;
      x.used = true;
      if (x.f.kind === map.kind && x.f.detail) e.detail = { ...e.detail, ...x.f.detail };
    }
    entries.push(e);
    // 2026-10-20 STAFF_ONLY_AIX_1020 mgmt_pending: AIX の本文に書き足した管理会社の返事待ち（本番 2996: 【物件確認した】の本文に
    //   「管理会社担当さんに子供のご入居が可能か確認いただいております」）は、送信時の記録に無くても（記録前・旧の分け方）この AIX の本文から読む
    if (staffOnlyAix1020('mgmt_pending') && !recorded.some((x) => x.f.origin === 'aix' && x.f.kind === 'confirmation_promised' && near(ms(x.f.sent_at), ms(at), AIX_ATTACH_WINDOW_MS))) {
      for (const p of aixTextPromises(r.aix_type, r.generated_text, at, { estimateEnclosed: r.estimate_sent === true })) {
        if (p.kind === 'confirmation_promised' && p.detail.mgmtPending) entries.push({ ...p, source: 'aix_log' });
      }
    }
    // estimate_sent=true の別 aix_type（property_check_result 等に見積添付）→ estimate_sent も立てる
    if (map.kind !== 'estimate_sent' && r.estimate_sent === true) {
      entries.push({ kind: 'estimate_sent', status: 'done', at, source: 'aix_log', confidence: 3, evidence: `estimate_sent@${r.aix_type}`, detail: { estimateFor: names } });
    }
  }

  // ② スタッフ本文（confidence 1）— aix 行 ±3分 or line_message_id 一致の発言は regex を当てない（AIX 本文の誤カウント防止）
  //    時刻の無いメッセージ（check-reply 経路）は AIX 行が1件でもあれば「送付系」を本文から採らない（AIX ログと二重計上しない）
  const aixTimes = aixRows.map((r) => ms(r.sent_at ?? r.created_at));
  const aixIds = new Set(aixRows.map((r) => r.line_message_id).filter(Boolean));
  const staffEntryByMsgIdx = new Map<number, LedgerEntry>();
  msgs.forEach((m, i) => {
    if (m.sender !== 'staff') return;
    const t = ms(m.createdAt);
    const coveredByAix = (m.lineMessageId && aixIds.has(m.lineMessageId)) || aixTimes.some((a) => near(a, t, AIX_ATTACH_WINDOW_MS));
    if (coveredByAix) return;
    // 送信時の記録（この発言を送った時に1回分類して保存したもの）があればそれを使う。無ければ本文を読み直す（記録前の古いメッセージ）
    //   画像だけの行（本文の1秒前に保存される）には当てない。line_message_id の一致を優先し、無ければ送信時刻 ±2分
    const isMedia = MEDIA_ONLY_RE.test((m.text ?? '').trim());
    const byId = m.lineMessageId ? recorded.filter((x) => x.f.origin === 'staff_text' && !x.used && x.f.line_message_id === m.lineMessageId) : [];
    const rec = isMedia ? [] : byId.length > 0 ? byId
      : recorded.filter((x) => x.f.origin === 'staff_text' && !x.used && !x.f.line_message_id && near(ms(x.f.sent_at), t, 2 * MIN));
    if (rec.length > 0) {
      const recEntries = rec.map((x) => { x.used = true; return entryFromRecorded(x.f); }).filter((e): e is LedgerEntry => !!e);
      if (recEntries.length > 0) {
        // 時刻は実際の発言の時刻に揃える（直前スタッフ発言の対応づけ ±3分）
        for (const re of recEntries) { if (m.createdAt) re.at = m.createdAt; fillConfirmObjectFromCustomer(re, msgs, i); entries.push(re); }
        staffEntryByMsgIdx.set(i, recEntries[0]);
        return;
      }
    }
    const facts = classifyStaffTextFacts(m.text ?? '', m.createdAt ?? null);
    for (const f of facts) fillConfirmObjectFromCustomer(f, msgs, i);
    const e = facts[0];
    if (!e) return;
    if (!Number.isFinite(t) && aixRows.length > 0 && (e.kind === 'properties_sent' || e.kind === 'estimate_sent')) return;
    // [画像] 単独は隣接（±3分）のスタッフ本文エントリに吸収。孤立画像は media_sent（件数に数えない）
    if (e.kind === 'media_sent') {
      const sib = [...staffEntryByMsgIdx.values()].find((s) => near(ms(s.at), t, AIX_ATTACH_WINDOW_MS));
      if (sib) return;
    }
    staffEntryByMsgIdx.set(i, e);
    entries.push(e);
    // 1通に複数の行為（見積書の約束＋ピックアップの約束 等）があれば残りも記録する
    for (const extra of facts.slice(1)) entries.push(extra);
  });

  // ②' 送信時の記録で、上のメッセージに対応しなかったもの（取得範囲より古い送信・画面の保存に失敗した送信）も台帳に入れる
  for (const x of recorded) {
    if (x.used) continue;
    const e = entryFromRecorded(x.f);
    if (e) entries.push(e);
  }
  // 2026-12-06 作業員C（台帳 #976）: 材料待ちの約束は、約束の後にお客様が材料を送った時刻を付ける（期日はここから）
  for (const e of entries) if (e.detail?.awaitingCustomer && e.detail.materialAt === undefined) e.detail.materialAt = materialArrivedAt(e.at, msgs);

  // ③ line_tasks（confidence 2）— 宣言(pending)／履行(completed) の状態機械。completed property_send は「ご査収」キーワード由来なので見積送付 ±10分は除外
  for (const task of input.lineTasks ?? []) {
    const status = task.status;
    const isDone = TASK_DONE_STATUSES.has(status);
    if (task.task_type === 'property_send') {
      if (status === 'pending') entries.push({ kind: 'pickup_declared', status: 'promised', at: task.created_at ?? null, source: 'line_task', confidence: 2, evidence: 'line_tasks.property_send=pending', detail: { taskStatus: status } });
      else if (isDone && task.completed_at) {
        // 2026-09-11 統合設計（経路E3・みく/Aoi 事例）: AIX 送信は会話の pending タスクを全て閉じるため、condition_hearing /
        //   property_check_result / zenryoku_support で機械的に閉じられた property_send まで「物件送付」になっていた（偽送付→送付件数の水増し・
        //   ピックアップ約束の偽の履行）。近くに物件系 AIX または本文の物件送付がある時だけ記帳する（property_check result=NULL と同じ原則）
        const tc = ms(task.completed_at);
        const nearEstimate = entries.some((e) => e.kind === 'estimate_sent' && near(ms(e.at), tc, TASK_DONE_GUARD_MS));
        const nearPropertyExec =
          aixRows.some((r) => AIX_KIND[r.aix_type as string]?.kind === 'properties_sent' && near(ms(r.sent_at ?? r.created_at), tc, TASK_DONE_GUARD_MS)) ||
          entries.some((e) => e.kind === 'properties_sent' && e.source === 'staff_text' && near(ms(e.at), tc, TASK_DONE_GUARD_MS));
        if (!nearEstimate && nearPropertyExec) entries.push({ kind: 'properties_sent', status: 'done', at: task.completed_at, source: 'line_task', confidence: 2, evidence: `line_tasks.property_send=${status}`, detail: { propertyCount: 1, propertyNames: [], taskStatus: status } });
      }
    } else if (task.task_type === 'estimate_sheet' && isDone) {
      entries.push({ kind: 'estimate_sent', status: 'done', at: task.completed_at ?? task.created_at ?? null, source: 'line_task', confidence: 2, evidence: `line_tasks.estimate_sheet=${status}`, detail: { estimateFor: [], taskStatus: status } });
    } else if (task.task_type === 'property_check') {
      if (status === 'pending') entries.push({ kind: 'confirmation_promised', status: 'promised', at: task.created_at ?? null, source: 'line_task', confidence: 2, evidence: 'line_tasks.property_check=pending', detail: { object: '募集状況', taskStatus: status } });
      // 2026-09-10 Fable5 Sさん事例: 「顧客へ報告した」と言えるのは result（available/taken/second_position/
      //   move_out_planned）が入っている時だけ。AIX 送信が機械的に閉じた result=NULL 行は報告ではない。
      //   isDone && !task.result → 台帳に何も立てない（偽の直前発言を作らない）
      else if (isDone && task.result) entries.push({ kind: 'confirmation_reported', status: 'done', at: task.completed_at ?? null, source: 'line_task', confidence: 2, evidence: `line_tasks.property_check=${status}/result=${task.result}`, detail: { object: '募集状況', checkPattern: task.result, taskStatus: status } });
    }
  }

  // ④ brain last_aix_history（confidence 2・時刻なし）— aix 行もスタッフ本文も無い時だけの最終フォールバック（「最新:」のみ）
  if (aixRows.length === 0 && !msgs.some((m) => m.sender === 'staff' && (m.text ?? '').trim())) {
    const m = /最新:([a-z_]+)/.exec(input.lastAixHistory ?? '');
    const map = m ? AIX_KIND[m[1]] : undefined;
    if (m && map) entries.push({ kind: map.kind, status: map.status, at: null, source: 'aix_history', confidence: 2, evidence: m[0], detail: {} });
  }

  // ⑤ 重複除去: 同 kind+status で ±3分 → 高信頼を残し propertyNames は和集合
  //   2026-09-11 統合設計（経路E4・楓馬事例）: 顧客への送信証拠（LEDGER_OUTBOUND_SOURCES）を優先して残す。旧実装は confidence 降順のみで、
  //   手打ち宣言（staff_text, conf1）の約1秒後に webhook が作る line_task pending（conf2）が勝ち、送信の証拠が消えていた
  const rank = (e: LedgerEntry) => (LEDGER_OUTBOUND_SOURCES.has(e.source) ? 10 : 0) + e.confidence;
  const merged: LedgerEntry[] = [];
  for (const e of [...entries].sort((a, b) => rank(b) - rank(a))) {
    const dup = merged.find((x) => x.kind === e.kind && x.status === e.status && (x.at === e.at || near(ms(x.at), ms(e.at), DEDUP_WINDOW_MS)));
    if (dup) {
      dup.confidence = Math.max(dup.confidence, e.confidence) as 3 | 2 | 1;
      dup.detail.propertyNames = uniq([...(dup.detail.propertyNames ?? []), ...(e.detail.propertyNames ?? [])]);
      if (dup.detail.propertyNames.length) dup.detail.propertyCount = Math.max(dup.detail.propertyCount ?? 0, dup.detail.propertyNames.length);
      dup.detail.estimateFor = uniq([...(dup.detail.estimateFor ?? []), ...(e.detail.estimateFor ?? [])]);
      continue;
    }
    merged.push({ ...e, detail: { ...e.detail } });
  }
  merged.sort((a, b) => (ms(a.at) || Infinity) - (ms(b.at) || Infinity));

  // ⑥ 履行リンク: promised の後に同系 done があれば fulfilledBy
  merged.forEach((p, i) => {
    if (p.status !== 'promised') return;
    const doneKind = FULFILLS[p.kind];
    if (!doneKind) return;
    const j = merged.findIndex((d, k) => k > i && d.status === 'done' && d.kind === doneKind);
    p.fulfilledBy = j >= 0 ? j : null;
  });

  // ⑦ 顧客反応: done/promised 直後（次のスタッフ発言より前）の最初の顧客メッセージを classifyCustomerResponse
  for (const e of merged) {
    const t = ms(e.at);
    if (!Number.isFinite(t)) continue;
    const idx = msgs.findIndex((m) => m.sender === 'customer' && ms(m.createdAt) > t);
    if (idx < 0) { e.customerReactionAfter = 'none'; continue; }
    const staffBetween = msgs.slice(0, idx).some((m) => m.sender === 'staff' && ms(m.createdAt) > t + AIX_ATTACH_WINDOW_MS);
    if (staffBetween) { e.customerReactionAfter = 'none'; continue; }
    const staffTurn: StaffTurn = { kind: staffKindOf(e) ?? 'other', source: 'ledger', evidence: e.evidence };
    const sub = analyzeSubstance(msgs[idx].text ?? '', undefined, { staffAskedQuestion: e.kind === 'question_asked' });
    e.customerReactionAfter = classifyCustomerResponse(sub, staffTurn).kind;
  }

  // ⑧ facts
  const sentDone = merged.filter((e) => e.kind === 'properties_sent' && e.status === 'done');
  const custAt = ms(input.lastCustomerAt);
  const lastStaffMsg = [...msgs].reverse().find((m) => m.sender === 'staff' && (m.text ?? '').trim() && !MEDIA_ONLY_RE.test(m.text ?? ''));
  const lastStaffAt = ms(lastStaffMsg?.createdAt);
  const lastStaffEntry = Number.isFinite(lastStaffAt)
    ? pickLastStaffEntry(merged, lastStaffAt)
    : [...merged].reverse().find((e) => e.source === 'aix_history') ?? null;
  const promises = merged.filter((e) => e.status === 'promised');
  const unfulfilled = (k: LedgerKind) => promises.filter((p) => p.kind === k && p.fulfilledBy == null);
  // 2026-10-08: 連絡の日（2日以上先の日付）の約束は、その日が来るまで物件出しの番（pending_pickup）にしない（カレンダーの連絡の日の行が持つ）
  const todayYmdForContact = new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const pickupOpen = unfulfilled('pickup_declared').filter((p) => {
    const c = p.at ? parseContactPromise(p.detail?.sentence ?? p.evidence ?? '', p.at) : null;
    return !c || contactYmd(c.contact) <= todayYmdForContact;
  });
  const estimateOpen = unfulfilled('estimate_declared');
  const confirmOpen = unfulfilled('confirmation_promised');
  const reports = merged.filter((e) => e.kind === 'confirmation_reported');
  const recent = merged.filter((e) => e.status === 'done' && Number.isFinite(ms(e.at)) && now - ms(e.at) <= RECENT_DONE_WINDOW_MS);
  const lastDone = [...merged].reverse().find((e) => e.status === 'done' && e.kind !== 'media_sent') ?? null;
  const lastPromised = [...promises].reverse()[0] ?? null;
  // 最後に案内した内覧の待ち合わせ（今日以降の分だけ。日付が読めない時は案内から48時間以内）
  const lastMeeting = [...merged].reverse().find((e) => e.kind === 'meeting_place_sent' && e.detail.appointment) ?? null;
  // 待ち合わせの案内の後に、こちらが「内覧後のお礼」を送っていれば、その内覧は済んでいる
  const viewingThanks = lastMeeting && Number.isFinite(ms(lastMeeting.at))
    ? msgs.find((m) => m.sender === 'staff' && ms(m.createdAt) > ms(lastMeeting.at) && STAFF_VIEWING_DONE_RE.test((m.text ?? '').normalize('NFKC')))
    : undefined;
  const viewingDone: LedgerFacts['viewingDone'] = lastMeeting?.detail.appointment && viewingThanks
    ? { appointment: lastMeeting.detail.appointment, thankedAt: viewingThanks.createdAt ?? '' }
    : null;
  const viewingAppointment = ((): LedgerFacts['viewingAppointment'] => {
    const a = lastMeeting?.detail.appointment;
    if (!lastMeeting || !a) return null;
    if (viewingDone) return null;   // 済んだ内覧を「これからの内覧」として渡さない
    const today = jstDayStartMs(now);
    if (a.dateMD) {
      const [m, d] = a.dateMD.split('/').map(Number);
      const p = jstParts(now);
      // 年またぎ: 12月に 1/5 → 翌年
      const y = m < p.m - 6 ? p.y + 1 : m > p.m + 6 ? p.y - 1 : p.y;
      const day = Date.UTC(y, m - 1, d) - 9 * 3600 * 1000;
      if (day < today) return null;
      return { ...a, day: day === today ? 'today' : day === today + 86_400_000 ? 'tomorrow' : 'later', sentAt: lastMeeting.at };
    }
    return now - ms(lastMeeting.at) <= 48 * 3600 * 1000 ? { ...a, day: 'unknown', sentAt: lastMeeting.at } : null;
  })();
  // 2026-09-30（みことさん事例の監査）: 待ち合わせの語の無い、こちらの内覧の確定の宣言（オンライン内覧・お客様が日時を決めた返事）。
  //   今日以降の日付で、その後に内覧後のお礼が無いものだけ。viewing_presumed（決まっていない内覧を決まった予定として書く）の免除だけに使う
  const viewingDeclared = ((): LedgerFacts['viewingDeclared'] => {
    const today = jstDayStartMs(now);
    const p = jstParts(now);
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (m.sender !== 'staff') continue;
      const at = ms(m.createdAt);
      const dateMD = findStaffViewingDeclaration(m.text, at);
      if (!dateMD) continue;
      if (msgs.slice(i + 1).some((x) => x.sender === 'staff' && STAFF_VIEWING_DONE_RE.test((x.text ?? '').normalize('NFKC')))) return null;
      const [mo, d] = dateMD.split('/').map(Number);
      const y = mo < p.m - 6 ? p.y + 1 : mo > p.m + 6 ? p.y - 1 : p.y;
      if (Date.UTC(y, mo - 1, d) - 9 * 3600 * 1000 < today) return null;
      return { dateMD, at: m.createdAt ?? '' };
    }
    return null;
  })();
  // 内覧の流れの段階（候補日を出した→日にちが決まった→待ち合わせ場所＝確定→内覧後）。確定の線は上の viewingAppointment / viewingDeclared
  const viewingFlow = resolveViewingFlow({
    messages: msgs,
    inviteAts: merged.filter((e) => e.kind === 'viewing_invited' && e.source === 'aix_log').map((e) => e.at),
    meetings: merged.filter((e) => e.kind === 'meeting_place_sent').map((e) => ({ at: e.at, dateMD: e.detail.appointment?.dateMD ?? null, time: e.detail.appointment?.time ?? null })),
    appointment: viewingAppointment, declared: viewingDeclared, done: viewingDone, nowMs: now,
  });
  const facts: LedgerFacts = {
    viewingAppointment,
    viewingDone,
    viewingDeclared,
    viewingFlow,
    propertiesSentCount: sentDone.reduce((n, e) => n + (e.detail.propertyCount ?? 1), 0),
    propertiesSentNames: uniq(sentDone.flatMap((e) => e.detail.propertyNames ?? [])),
    lastPropertiesSentAt: sentDone.at(-1)?.at ?? null,
    propertiesSentSinceCustomerLatest: Number.isFinite(custAt) && sentDone.some((e) => ms(e.at) >= custAt),
    estimateSent: merged.some((e) => e.kind === 'estimate_sent'),
    estimateSentFor: uniq(merged.filter((e) => e.kind === 'estimate_sent').flatMap((e) => e.detail.estimateFor ?? [])),
    pickupPromisedUnfulfilled: pickupOpen.length > 0,
    pickupPromisedAt: pickupOpen.at(-1)?.at ?? null,
    pickupPromisedCount: pickupOpen.length,
    ...(linkPromisePickerEnabled() ? { pickupPromisedKind: pickupOpen.length ? (pickupOpen.at(-1)!.detail.pickupKind ?? pickupPromiseKindOf(pickupOpen.at(-1)!.detail.sentence, pickupOpen.at(-1)!.evidence, pickupOpen.at(-1)!.detail.watch)) : null } : {}),
    estimatePromisedUnfulfilled: estimateOpen.length > 0,
    confirmationPromisedUnfulfilled: confirmOpen.length > 0,
    confirmationPromisedObject: confirmOpen.at(-1)?.detail.object ?? null,
    confirmationReported: reports.length > 0,
    confirmationReportPattern: reports.at(-1)?.detail.checkPattern ?? null,
    confirmationReportDetail: reportDetailOf(reports.at(-1) ?? null),
    checkTag: checkTagOf(merged, { nowMs: now, callNotes: input.callNotes }),
    viewingInvited: merged.some((e) => e.kind === 'viewing_invited'),
    meetingPlaceSent: merged.some((e) => e.kind === 'meeting_place_sent'),
    applicationGuided: merged.some((e) => e.kind === 'application_guided'),
    conditionAsked: merged.some((e) => e.kind === 'condition_asked'),
    lastDoneKind: lastDone?.kind ?? null,
    lastDoneAt: lastDone?.at ?? null,
    lastPromisedKind: lastPromised?.kind ?? null,
    lastPromisedAt: lastPromised?.at ?? null,
    lastStaffEntry,
    // 同じ送信（最後のスタッフ発言の前後3分）に記録した AIX 本文の約束で、まだ履行していない物。
    //   AIX の行の時刻は AIX 記録の作成時刻（送信の1〜2秒後）のこともあるので、行の前後ではなく発言の時刻で見る
    lastStaffAixTextPromise: lastStaffEntry && lastStaffEntry.source === 'aix_log' && lastStaffEntry.status === 'done' && Number.isFinite(lastStaffAt)
      ? promises.find((p) => p.source === 'aix_log' && p.fulfilledBy == null && near(ms(p.at), lastStaffAt, AIX_ATTACH_WINDOW_MS)) ?? null
      : null,
    recentDone: {
      vacancyCheck: recent.some((e) => e.kind === 'confirmation_reported'),
      mgmtCheck: recent.some((e) => (e.detail.checkPattern ?? '').startsWith('mgmt_')),
      propertySend: recent.some((e) => e.kind === 'properties_sent'),
      viewingInvite: recent.some((e) => e.kind === 'viewing_invited'),
      meetingPlace: recent.some((e) => e.kind === 'meeting_place_sent'),
    },
    redoAllowed: sentDone.length > 0,
  };
  // 2026-09-11 竹内方針2（E3-e）: summary は {ledger} 経由で生成プロンプトに入るので物件名を含めない（件数だけ）。
  //   物件名（propertiesSentNames）は照合用の事実として facts に残す（前向き反応の指名照合・CONFIRM の対象照合）
  const summary =
    `物件送付${facts.propertiesSentCount}件` +
    // 見積書を送ったかの一次証拠は AIX 見積書送る（aix_log）。本文だけの時は（本文）と分ける。約束だけで未送付も書く（ゆうこ事例）
    `／見積${facts.estimateSent ? `送付済(${merged.some((e) => e.kind === 'estimate_sent' && e.source === 'aix_log') ? 'AIX' : '本文'})` : facts.estimatePromisedUnfulfilled ? '約束済み・未送付' : '未'}` +
    `／ピックアップ約束${facts.pickupPromisedUnfulfilled ? `未履行×${facts.pickupPromisedCount}` : 'なし'}` +
    `／確認約束${facts.confirmationPromisedUnfulfilled ? '未履行' : facts.confirmationReported ? '報告済' : 'なし'}` +
    `／直前=${lastStaffEntry ? `${ledgerKindJa(lastStaffEntry)}(${lastStaffEntry.status}/${lastStaffEntry.source})` : '不明'}` +
    (viewingAppointment ? `／内覧の待ち合わせ=${appointmentLabel(viewingAppointment)}` : '') +
    (viewingDone ? `／内覧=実施済み(${viewingDone.appointment.dateMD ?? ''} ${viewingDone.appointment.time ?? ''})` : '');
  return { entries: merged, facts, summary };
}

/** 内覧の待ち合わせの表示（生成プロンプトに入るので物件名＝場所は書かない・竹内方針2。場所は facts にだけ持つ） */
export function appointmentLabel(a: NonNullable<LedgerFacts['viewingAppointment']>): string {
  const day = a.day === 'today' ? '（本日）' : a.day === 'tomorrow' ? '（明日）' : '';
  return `${a.dateMD ?? ''} ${a.time ?? ''}${day} 現地待ち合わせ`.trim();
}

/** 直前スタッフ発言の往復文脈 kind（classifyLastStaffTurn の一次証拠。aix_log 行より先に見る） */
export function staffKindOf(e: LedgerEntry | null | undefined): StaffTurnKind | null {
  return e ? LEDGER_TO_STAFF[e.kind] : null;
}
export function ledgerKindOfStaffTurn(k: StaffTurnKind): LedgerKind | null { return STAFF_TO_LEDGER[k] ?? null; }

function fmtJst(iso: string | null): string {
  const t = ms(iso);
  if (!Number.isFinite(t)) return '時刻不明';
  return jstMDHm(t);
}

/**
 * 窓（直近 maxEntries 件）から落ちた種類の「最後の1回」を拾う。
 *
 * 2026-09-23 竹内「こちらから送っている文の部分等…同じことを何度も言うことも防げる」:
 *   実測（scripts/audit-ledger-window.ts・直近60日・245会話）で台帳の **59.7%（1,381件）が窓から落ち**、
 *   しかも **その種類の最後の1回まで落ちた**のが 御見積書の宣言40会話・ピックアップ宣言35・
 *   見積書送付31・確認の約束31・内覧の案内26・申込の案内25。＝「もう言った」がブレインに届いていなかった。
 *
 * 設計知見「繰り返しは禁止にできない — 既に言った締めと、まだ言っていない具体を材料として渡す」に従い、
 *   禁止は増やさず**事実を1行ずつ**足す。種類は LedgerKind の有限集合なので行数に上限がある（最大20行）。
 *   同じ種類が窓に1つでも残っていれば足さない（二重に見せない）。
 */
/**
 * 未履行の宣言を「まだ履行していない」と書いてよい上限（時間）。これを超えたら「その後の記録なし」に変える。
 *
 * 2026-09-23 全件監査（scripts/audit-ledger-digest-apply.ts）で止めた:
 *   足した行に「8/3 募集状況等の確認を**宣言**（まだ履行していない）」＝**50日前**の約束が出ていた。
 *   これを渡すと、今さら結果報告として蒸し返しかねない。
 * 線の根拠は promise-tracker.PROMISE_STATS の実測（果たすまでの時間の90%値）:
 *   見積書 48.1h ／ 物件探し 65.7h ／ 交渉 88.0h ／ 確認 116.5h ／ 資料の送付 185.4h ／ ご連絡 196.4h（＝8.2日）。
 *   一番遅いご連絡でも 8.2日なので、14日を超えた未履行は「流れた」とみなしてよい。
 *   14日は内覧の鮮度で既に使っている線と同じ（同じ事実に2つの線を作らない）。
 */
export const STALE_PROMISE_HOURS = 14 * 24;

export function droppedKindDigest(entries: LedgerEntry[], shown: LedgerEntry[]): LedgerEntry[] {
  const shownKinds = new Set(shown.map((e) => e.kind));
  const lastByKind = new Map<LedgerKind, LedgerEntry>();
  const cut = entries.length - shown.length;
  for (let i = 0; i < cut; i++) {
    const e = entries[i];
    if (!shownKinds.has(e.kind)) lastByKind.set(e.kind, e);   // 後勝ち＝その種類の最後の1回
  }
  return [...lastByKind.values()].sort((a, b) => ms(a.at) - ms(b.at));
}

/** dynamicBlock 注入用【📒 我々の行動台帳】（往復文脈ブロックの直前）。禁止語と代替表現をリテラルで渡す */
export function buildActionLedgerNote(ledger: ActionLedger, opts: { customerName?: string; maxEntries?: number; now?: number } = {}): string {
  // 2026-09-11 統合設計（経路B）: 名前不明時に「〇〇さん」を書かない（呼びかけごと省く）
  const name = opts.customerName ? `${opts.customerName}さん` : '';
  const nameNi = name ? `${name}に` : '';
  const f = ledger.facts;
  const nonMedia = ledger.entries.filter((e) => e.kind !== 'media_sent');
  const shown = nonMedia.slice(-(opts.maxEntries ?? 6));
  const lines: string[] = ['【📒 我々の行動台帳 — 確定事実（履歴の推測より上位・往復文脈の前提）】'];
  // 窓から落ちた種類の最後の1回（＝「もう言った」が消えるのを防ぐ。droppedKindDigest の説明を見る）
  // A/B と巻き戻しのため環境変数で切れるようにする（既定 on。止める時は LEDGER_DIGEST=off）
  const digestOff = (process.env.LEDGER_DIGEST ?? 'on').trim().toLowerCase() === 'off';
  const digest = digestOff ? [] : droppedKindDigest(nonMedia, shown);
  if (digest.length) {
    lines.push('これより前にお伝えしたこと（種類ごとに最後の1回だけ・古→新）:');
    const now = opts.now ?? Date.now();
    for (const e of digest) {
      const ageH = (now - ms(e.at)) / 3600_000;
      // 古い未履行は「まだ履行していない」と書かない（STALE_PROMISE_HOURS の説明を見る）
      const stale = e.status === 'promised' && e.fulfilledBy == null && Number.isFinite(ageH) && ageH > STALE_PROMISE_HOURS;
      const done = e.status === 'promised'
        ? `を**宣言**${e.fulfilledBy != null ? '（履行済み）' : stale ? '（14日以上前・その後の記録なし）' : '（まだ履行していない）'}`
        : 'を**実行**';
      lines.push(`・${fmtJst(e.at)} ${ledgerKindJa(e)}${done}`);
    }
    // 設計知見「繰り返しは禁止にできない」: 禁止ではなく、繰り返す時の条件と逃げ道を渡す
    lines.push('→ 同じ内容をもう一度伝える時は、前回から新しくなった具体（日程・時刻・物件の件数・金額・条件）を1つ足す。足せる物が無ければ短く受けるだけでよい。');
  }
  if (shown.length === 0) lines.push('これまでに我々がしたこと: 記録なし（物件0件・見積書未送付・約束なし）');
  else {
    lines.push('これまでに我々がしたこと（古→新）:');
    shown.forEach((e, i) => {
      const what = e.status === 'promised' ? `${ledgerKindJa(e)}を**宣言**（未実行）` : `${ledgerKindJa(e)}を**実行**`;
      // 2026-09-11 竹内方針2: 物件名は列挙しない（生成に物件名を持ち込む経路を断つ）
      const det = e.kind === 'properties_sent' ? `${e.detail.propertyCount ?? 1}件`
        : e.kind === 'estimate_sent' && e.detail.estimateFor?.length ? `${e.detail.estimateFor.length}件分`
        : e.kind === 'guarantor_explained' && e.detail.guarantors?.length ? `${e.detail.guarantors.length}件分`
        : e.detail.checkPattern ? `結果=${e.detail.checkPattern}` : e.detail.object ? `対象=${e.detail.object}` : '';
      const ful = e.status === 'promised' ? (e.fulfilledBy == null ? '→ まだ履行していない' : '→ 履行済み') : '';
      const react = e.customerReactionAfter && e.customerReactionAfter !== 'none' ? `／お客様の反応: ${e.customerReactionAfter}` : '';
      lines.push(`${['①', '②', '③', '④', '⑤', '⑥'][i] ?? i + 1} ${fmtJst(e.at)} ${what}${det ? `（${det}）` : ''}${ful}${react}`);
    });
  }
  lines.push(`確定: 物件はこれまで${f.propertiesSentCount === 0 ? '1件も送っていない' : `${f.propertiesSentCount}件送付済み`}。見積書は${f.estimateSent ? '送付済み' : f.estimatePromisedUnfulfilled ? '作成してお送りすると約束しただけで、まだ送っていない（AIX 見積書送るの記録なし）' : '未送付'}。${f.pickupPromisedUnfulfilled ? `ピックアップは${fmtJst(f.pickupPromisedAt)}に約束済みで未履行。` : ''}${f.confirmationPromisedUnfulfilled ? `「${f.confirmationPromisedObject ?? '確認'}」の確認を約束済みで未報告。` : ''}`);
  if (!f.redoAllowed) {
    lines.push('→ したがって「再度」「改めて」「もう一度」「追加で」「別の物件」「先ほどお送りした物件」「ご査収ください」は使えない（1件も送っていないため二度目は存在しない）。');
    lines.push(f.pickupPromisedUnfulfilled
      ? `→ 使える表現: 「${nameNi}オススメできるお部屋ピックアップ出来次第お送りさせて頂きます！！」／条件が変わった場合は「（追加条件）に絞らせて頂き、…ピックアップさせて頂きます！！」（宣言は1文・条件列挙の全文再掲はしない）`
      : `→ 使える表現: 「${nameNi}オススメできるお部屋ピックアップしてお送りさせて頂きます！！」`);
  } else {
    // 2026-09-11 竹内方針2: 物件名は書かない（「先にお送りしたお部屋」で受ける）
    lines.push(`→ 送付済みのお部屋（${f.propertiesSentCount}件）は「先にお送りしたお部屋」として言及可（物件名・号室は書かない）。新条件なら「再度ピックアップしてお送り」可。送付済み物件を「これからお送りします」と未来形で再宣言しない。`);
  }
  if (f.estimateSent) lines.push('→ 御見積書は送付済み。「御見積書を作成しお送りします」の再宣言は禁止（金額変更依頼がある場合のみ「再作成」）。');
  else lines.push('→ 御見積書は未送付。「先ほどお送りした御見積書」「ご検討の程」は使えない。');
  // 2026-09-26（穴2）: 報告の中身（件数と状態・物件名なし）も渡す。報告済みの結果で答えられる問いは確認の約束にしない（手打ちの報告も数える）
  if (f.recentDone.vacancyCheck || f.recentDone.mgmtCheck) lines.push(`→ 募集状況等の確認は実行・報告済み（結果=${f.confirmationReportDetail ?? f.confirmationReportPattern ?? '報告済'}）。報告済みの結果で答えられる問いには、その結果で答える（「確認します」「確認出来次第ご連絡」の再宣言は禁止。新しい物件・まだ確認していない事の時だけ正当）。`);
  // 2026-09-14 竹内（名無しの権兵衛事例）: 内覧の約束は送った内容の中でも鮮度が高い。当日の「着きました」に新しい内覧日程を打診しない
  //   （文例はスタッフの実送信: 着いた→「まもなく到着いたします！！少々お待ちください」／遅れる→「かしこまりました！！お気をつけてお越しください」）
  // 2026-09-21 竹内（まりあさん事例）「なんでここ明日会えるの楽しみ等今の分からない文がでているのか」:
  //   済んだ内覧を「決まっている内覧」として渡していた（上の viewingDone）。済んだ事をはっきり書き、
  //   内覧前・当日の段取りの言葉は**種類の名前だけ**で止める（設計知見「本文を引用して渡すと写す」）
  if (f.viewingDone) {
    lines.push(`→ 内覧は**実施済み**（${`${f.viewingDone.appointment.dateMD ?? ''} ${f.viewingDone.appointment.time ?? ''}`.trim()}・${fmtJst(f.viewingDone.thankedAt)} に内覧後のお礼も送付済み）。今は内覧後（お客様の検討・申込を待つ段階）。内覧前・当日の段取りの言葉（これから会う予定・楽しみにしている・道中の気遣い・ご案内の予告）は書かない。`);
  }
  // 2026-09-30 竹内さん（みことさん事例）: 内覧の打診はしたが、まだ決まっていない（待ち合わせ未案内）。
  //   旧は「決まっている」時の行しか無く、ブレインの方向「10/2の内覧へ進め」を生成が「決まった予定」と読んだ
  // 2026-09-30（続き）: 「内覧打診」の累積（何週間前の打診でも出ていた）ではなく、内覧の流れの段階（viewing-flow）で出し分ける。
  //   候補日のやり取り中／日にちは決まったが待ち合わせ場所は未案内／お客様が希望・候補日は未提示 の3つ。古い打診（7日動いていない・枠が過ぎた）は出さない
  { const fl = f.viewingFlow ? buildViewingFlowLedgerLine(f.viewingFlow) : ''; if (fl && !f.viewingDone) lines.push(fl); }
  if (f.viewingAppointment) {
    // 2026-09-20 竹内（まりあさん事例）: 旧注記は「ご案内させて頂きます」ごと禁止していたが、
    //   スタッフの実送信の正解はまさに「本日16時お部屋ご案内させて頂きます！」＝その語を使う。
    //   禁止すべきは「日時を決めずに新しく打診すること」だけ。丸ごと禁止したため、
    //   同時に「ご案内させて頂きますを1文入れよ」と必須を掛けるセル（ES_POSITIVE）と正面衝突し、
    //   LLM がどちらも避けた第三の文（「お申込み情報受け取りました」＝受け取っていない申込の捏造）を作っていた。
    lines.push(`→ 内覧の待ち合わせを案内済み: ${appointmentLabel(f.viewingAppointment)}。この内覧は決まっている。新しい日程の打診（「ご都合よろしいお日にちに」「ご都合よろしいお日にち御座いますでしょうか」）は書かない。ご案内の話をする時は決まっている日時をそのまま言う（「${fixedViewingOfferLiteral('', f.viewingAppointment)}」）。申込は受け取っていない（「お申込み情報受け取りました」等は書かない）。` +
      (f.viewingAppointment.day === 'today' ? (process.env.VIEWING_DAY_NOTICE_R7 === 'off'
        ? 'お客様の「着きました」「遅れます」「向かってます」はこの内覧の当日の連絡（着いた→「まもなく到着いたします！！少々お待ちください」／遅れる→「かしこまりました！！お気をつけてお越しください」）。'
        // 2026-10-07 7巡目（見張りの外れ W34「ギリギリに着くか少し遅れるかもです」→ AI「遅れて問題ございません😊！！⏎現地でお待ちしておりますので…」／
        //   W45「付き添いで1人着いてきます」→ AI「田邉さんもご一緒で…本日15時に安立荘203号室でお待ちしております」）:
        //   人の手打ち（365日・内覧の前に返した 遅れ・向かう・付き添いの連絡 17通）は「かしこまりました！！⏎お気をつけてお越しください😌！！」が 12通（😌 7・😊 3・なし 2）。
        //   残り5通は鍵・物件の順番などスタッフだけが知る段取り。AI は「遅れて問題ございません」「現地でお待ちしております」「〇時に〇〇でお待ちしております」を足していた＝文例を「この2行だけ」にする
        : 'お客様の「着きました」「遅れます」「向かってます」「付き添いで1人来ます」はこの内覧の当日の連絡。着いた→「まもなく到着いたします！！少々お待ちください」。遅れる・向かっている・付き添い（質問なし）→ 返事は「かしこまりました！！\nお気をつけてお越しください😌！！」の2行だけ（スタッフの実送信 12/17 がこの形。「遅れて問題ございません」「現地でお待ちしております」「〇時に〇〇でお待ちしております」は足さない）。') : ''));
  }
  return lines.join('\n') + '\n\n';
}

/** staffContextNote に付ける1行注記（直前スタッフ発言の宣言／実行の解釈） */
export function buildLastStaffAnnotation(ledger: ActionLedger): string {
  const e = ledger.facts.lastStaffEntry;
  if (!e) return '';
  // 2026-09-11 統合設計（経路E1）: 「再度」の可否は redoWord(ledger) の1関数だけで書く（旧実装は同じ台帳から buildActionLedgerNote が「再度可」、
  //   ここが「再度不成立」と逆の指示を出していた）。ラウンドの文言は pickupRound(ledger).note
  if (e.status === 'promised') return `※この発言は「${ledgerKindJa(e)}」の【宣言のみ】で、まだ履行していない（${pickupRound(ledger).note}）。${redoWord(ledger) ? '送付済み物件は以前のもの。この宣言を「完了した」と書かない。' : '「再度」「改めて」は成立しない（1件も送っていないため二度目は存在しない）。'}`;
  return `※この発言は「${ledgerKindJa(e)}」を【実行済み】（根拠: ${e.source}）。同じ行動を未来形で再宣言しない。`;
}

// ═════════════════════════════════════════════════════════════════════════════
// 実行前提語ゲート — DONE_PRESUPPOSING_VOCAB（2026-09-09 Fable5 みく事例）
//   「その行為を我々が1回完了した証拠（台帳 facts）がある時だけ使える語」を語＋行為対象で検出する。
//   四者同名: 生成 buildLedgerNote（禁止語＋代替リテラル）／検査 final-check runLedgerChecks／
//            修正ループ applyLedgerAutoFix（Sonnet 不使用の決定論置換）／tpo_debug.ledger.gated
//   根拠: ai_reply_examples 60日で「再度/改めて＋ピックアップ」が編集で削除された3件は全て送付実績0、
//        正解で使われた10件は全て同一行為の完了実績あり。裸の「改めてご連絡」（未来予告）は対象外。
//        顧客が主語の文（〜いただ／〜頂け／〜ください）は除外。
// ═════════════════════════════════════════════════════════════════════════════
export type LedgerFactKey = 'propertiesSent' | 'estimateSent' | 'viewingInvited' | 'applicationGuided' | 'confirmationReported' | 'meetingPlaceSent';
export const LEDGER_FACT_JA: Record<LedgerFactKey, string> = {
  propertiesSent: '物件送付', estimateSent: '見積書送付', viewingInvited: '内覧打診', applicationGuided: '申込打診', confirmationReported: '募集状況確認', meetingPlaceSent: '待ち合わせ案内',
};
export function hasFact(f: LedgerFacts, k: LedgerFactKey): boolean {
  switch (k) {
    case 'propertiesSent': return f.propertiesSentCount > 0;
    case 'estimateSent': return f.estimateSent;
    case 'viewingInvited': return f.viewingInvited;
    case 'applicationGuided': return f.applicationGuided;
    case 'confirmationReported': return f.confirmationReported;
    case 'meetingPlaceSent': return f.meetingPlaceSent;
  }
}
export type PresupCode = 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE' | 'UNSENT_CLAIM';
export interface DonePresupVocab {
  key: string;
  re: RegExp;
  /** 必要な実績（配列＝いずれか1つで充足／'by_object'＝語中の対象で決める／関数＝任意述語） */
  requires: LedgerFactKey[] | 'by_object' | ((f: LedgerFacts) => boolean);
  requiresLabel: string;
  code: PresupCode;
  severity: 'block' | 'warning';
  label: string;
  exemptOnCustomerRef?: boolean;
  exemptOnCustomerAsksMore?: boolean;
  exemptOnDeliverable?: boolean;
  /** 未実行時の代替。生成ノート・検査 suggestion・自動修正の三者で同じ文 */
  fix: (m: string, o: { name: string; ledger: ActionLedger }) => string;
  /** 2026-09-30: 正規表現1つで表せない語（過去・仮定の除外／語だけ外して文の中身は残す）。あれば re の代わりにこれで探し、fixed をそのまま使う */
  detect?: (sentence: string) => { evidence: string; fixed: string } | null;
  /** 2026-09-30: お客様の今回の発言で免除する時の理由（無ければ null） */
  exemptWhen?: (o: PresupOpts) => string | null;
}
const NX = '[^\\n。！!]';
const NOT_CUST = `(?!${NX}{0,24}(?:いただ|頂い|頂け|ください|下さい))`;
const REDO = /(?:再度|改めて|もう一度)/;
// 2026-09-11 統合設計（経路B）: name="" なら呼びかけごと省く（旧実装は呼び出し側の「〇〇さん」フォールバックを本文に書き込んでいた）
const DECL = (name: string) => `${name ? `${name}に` : ''}オススメできるお部屋ピックアップ出来次第お送りさせて頂きます！！`;
/** 顧客が先に既送付物へ言及（「先ほどの物件」「送ってもらった見積」）→ 復唱免除 */
export const CUSTOMER_PRIOR_REF_RE = /(?:先ほど|先程|さっき|前回|以前|こちら|上記|送って(?:いただい|もらっ|くれ)た|頂いた|届いた)[^\n]{0,8}(?:物件|お部屋|見積|資料|写真)|(?:物件|お部屋|見積書?)[^\n]{0,6}(?:ありがとう|拝見|見ました|確認しました|届きました)/;
/** 顧客が「他の／別の／追加で」を先に言った → 「他の物件も」免除 */
export const CUSTOMER_ASKS_MORE_RE = /(?:他|別|違う|もっと|追加)(?:の|に|で)?[^\n]{0,8}(?:物件|お部屋|候補|ピックアップ|探し)/;
/** この返信自体に成果物（物件ラベル・見積書）が添付されている（reply-context DELIVERABLE_RE から完了形動詞を除いた「添付物」だけの判定。
 *  「ピックアップさせて頂きました」だけの完了形は添付ではないので PROMISE_ECHO_MISMATCH / JUSHU_BEFORE_SEND の対象に残す） */
export const ATTACHED_DELIVERABLE_RE = /🌟|[0-9０-９]{2,4}号室|御見積書|お見積書|見積書同封|https?:\/\//;
/** 完了形の送付報告（約束未履行時に禁止） */
export const COMPLETED_SEND_RE = /お送り(?:させて(?:頂|いただ)き|いたし|致し|し)ました|ピックアップ(?:させて(?:頂|いただ)き|いたし|致し|し)ました|ご査収ください/;
/** 2026-10-02: お客様の発言が「その日の内覧・時間へのお礼」や「到着」に触れている（＝内覧が実際にあった）。viewing_thanks の免除だけに使う */
export const CUSTOMER_VIEWING_HAPPENED_RE = /(?:本日|今日|先ほど|先程|さっき)[^\n。]{0,24}(?:内覧|内見|ご案内|案内|お時間|見学)[^\n。]{0,24}(?:ありがとう|有難う|助かり)|(?:内覧|内見|ご案内|お時間)[^\n。]{0,16}(?:ありがとうございました|有難うございました)|(?:着きました|到着しました|向かっています|向かってます)/;
export const DONE_PRESUPPOSING_VOCAB: DonePresupVocab[] = [
  { key: 'redo_pickup', re: new RegExp(`(?:再度|改めて|もう一度)${NX}{0,16}?(?:ピックアップ|お探し|お調べ|お部屋(?:を)?探)${NOT_CUST}`),
    requires: ['propertiesSent'], requiresLabel: '物件送付 ≥1', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'block',
    label: '「再度／改めてピックアップ」（1回目の送付が完了している前提）', fix: (m) => m.replace(REDO, '') },
  { key: 'additional_pickup', re: new RegExp(`(?:追加で|さらに|更に|他にも)${NX}{0,12}(?:ピックアップ|お探し|お送りさせて|お送りし|ご提案)(?!(?:い?ただ|頂い|頂け))`),
    requires: ['propertiesSent'], requiresLabel: '物件送付 ≥1', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'block',
    label: '「追加で／さらにピックアップ」（初回送付済みの前提）', exemptOnCustomerAsksMore: true, fix: (m) => m.replace(/(?:追加で|さらに|更に|他にも)/, '') },
  { key: 'other_properties', re: new RegExp(`(?:他|別|ほか)の(?:お部屋|物件)(?:も|を)?${NX}{0,12}(?:ピックアップ|お探し|お送り|ご提案)`),
    requires: ['propertiesSent'], requiresLabel: '物件送付 ≥1（または顧客が「他の物件」を依頼）', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'block',
    label: '「他の／別の物件も」（既送付物件の存在が前提）', exemptOnCustomerAsksMore: true, fix: (m) => m.replace(/(?:他|別|ほか)の(?:お部屋|物件)(?:も|を)?/, 'お部屋') },
  { key: 'these_properties', re: /(?:こちら|上記|先ほど|先程)の(?:お部屋|物件)/,
    requires: ['propertiesSent'], requiresLabel: '物件送付 ≥1／顧客提示物件／この返信自体が送付文', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'block',
    label: '「こちらの／上記の物件」（指示対象が会話上に存在する前提）', exemptOnCustomerRef: true, exemptOnDeliverable: true, fix: (m) => m.replace(/(?:こちら|上記|先ほど|先程)の/, '') },
  { key: 'prior_sent_claim', re: /(?:先ほど|先程|先日|以前|前回)?お送り(?:させて(?:頂|いただ)い|し)た(?:御|お)?(?:見積(?:書)?|物件|お部屋|資料|写真)/,
    requires: 'by_object', requiresLabel: '対象の送付実績', code: 'UNSENT_CLAIM', severity: 'block',
    label: '「お送りした〇〇」（送付完了の前提）', exemptOnCustomerRef: true, exemptOnDeliverable: true,
    fix: (m, o) => /見積/.test(m) ? '御見積書作成しお送りさせて頂きます' : /写真/.test(m) ? '撮影出来次第お写真お送りさせて頂きます' : DECL(o.name) },
  { key: 'prior_proposed', re: /(?:ご提案|ご紹介|ピックアップ)(?:した|させて(?:頂|いただ)いた)(?:お部屋|物件)/,
    requires: ['propertiesSent'], requiresLabel: '物件送付 ≥1', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'block',
    label: '「ご提案した物件」（提案送付済みの前提）', exemptOnCustomerRef: true, exemptOnDeliverable: true, fix: (_m, o) => DECL(o.name) },
  { key: 'redo_estimate', re: new RegExp(`(?:再度|改めて|もう一度)${NX}{0,12}?(?:御見積|お見積|見積)`),
    requires: ['estimateSent'], requiresLabel: '見積書送付 ≥1', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'block',
    label: '「再度見積書」（見積書を1度送付済みの前提）', fix: (m) => m.replace(REDO, '') },
  { key: 'redo_viewing', re: new RegExp(`(?:再度|改めて|もう一度)${NX}{0,12}?(?:ご案内|ご内覧|内覧)`),
    requires: ['viewingInvited'], requiresLabel: '内覧打診 ≥1', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'block',
    label: '「再度ご案内」（内覧打診・案内が1度済んでいる前提）', fix: (m) => m.replace(REDO, '') },
  // 2026-09-19 竹内（慶次事例）「なんでこんな意味分からん文が生成されているのか？」:
  //   条件変更の場面（「中央大通りより北側で」「ミナミ方面は避けたい」）に
  //   「本日はご内覧頂きありがとうございました！！」が生成された。この会話に内覧の事実は無い。
  //   出所は**手本（ai_reply_examples）**で、proposing の手本4,292件のうち37件が内覧後のお礼。
  //   その手本の顧客メッセージは「つきました！」「お願いします！」「かしこまりました！」＝
  //   慶次さんの「ありがとうございます／よろしくお願いします」と埋め込みが近く、場面違いのまま引かれていた。
  //   実行前提語ゲートに「内覧が完了した前提のお礼」が無かったので素通りした（redo_viewing は「再度ご案内」だけ）。
  //   【線の引き方（実送信11,985通で測った）】当たる文は68通。
  //     ・待ち合わせ案内（meetingPlaceSent）だけを要求 → **5通が誤削除**（電話や来店で決めた本物の内覧後のお礼）
  //     ・待ち合わせ **または 内覧打診**（viewingInvited）に緩める → **誤削除0通**
  //   ＝「その会話で内覧の話が一度でも出ているか」が正しい線。慶次さんの会話は内覧の話が一度も無い。
  { key: 'viewing_thanks', re: /(?:本日|先日|昨日)[^\n。！!]{0,8}(?:ご内覧|内覧|ご見学|お時間)[^\n。！!]{0,10}(?:頂き|いただき|くださり|下さり)[^\n。！!]{0,8}(?:ありがとう|有難う)/,
    requires: (f) => f.meetingPlaceSent || f.viewingInvited,
    // 2026-10-02 竹内「改善する方向で」（実送信 988通の監査 scripts/audit-final-check-vs-staff.ts で人の文に当たった2通）:
    //   お客様自身が「本日はお時間を作っていただき、ありがとうございました」「本日も内覧をさせていただき、ありがとうございました」と書いている＝内覧は実際にあった。
    //   電話・紹介で決めた内覧は台帳（待ち合わせ・打診）に残らない事がある。お客様がその日の内覧・時間・到着に触れている時は免除する
    exemptWhen: (o) => CUSTOMER_VIEWING_HAPPENED_RE.test(o.customerMessage ?? '') ? 'customer_viewing_happened' : null,
    requiresLabel: '待ち合わせ案内 または 内覧打診 ≥1（その会話で内覧の話が一度でも出ている）', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'block',
    label: '「本日はご内覧頂きありがとうございました」（内覧が完了している前提）', fix: () => '' },
  // 2026-09-30 竹内さん（みことさん事例）「内覧確定していないのに内覧のこと自動返信で入れてしまっている。
  //   内覧のことについて伝えるのは内覧が確定（AIX の待ち合わせ場所）を行ったうえで行う形」:
  //   10/2 を打診しただけ（お客様は 3日を聞き返した＝未確定）の会話で「ご内覧時に内覧担当から詳しく打ち合わせ…」
  //   「内覧時に内覧担当より詳しくご案内…」が自動返信で2通送られた。
  //   【線】内覧が決まっている＝台帳の viewingAppointment（AIX 待ち合わせ場所・こちらの本文の待ち合わせの案内。今日以降・内覧後のお礼の前）。
  //   判定と直し方は viewing-premature.ts（過去の話・仮定の文は当てない・語だけ外して答えは残す）。
  //   実送信365日の監査は scripts/audit-viewing-premature.ts（結果は viewing-premature.ts の冒頭）
  { key: 'viewing_presumed', re: /(?:ご内覧|内覧|ご内見|内見|ご見学|見学|お会い)/,
    // 2026-09-30 見直し: ここの文の区切りは「？」で切らない（findPrematureViewing は切る）。当たった部分だけを差し替える
    //   （そのまま h.fixed を使うと「ご都合いかがでしょうか？ご内覧時に〜」の前半の質問ごと消えた）
    detect: (s) => { const h = findPrematureViewing(s)[0]; return h ? { evidence: h.evidence, fixed: s.replace(h.sentence, h.fixed).trim() } : null; },
    exemptWhen: (o) => customerMentionsFixedViewing(o.customerMessage) ? 'customer_fixed_viewing' : null,
    requires: (f) => f.viewingFlow ? f.viewingFlow.confirmed : (!!f.viewingAppointment || !!f.viewingDeclared),
    requiresLabel: '内覧が決まっている（AIX 待ち合わせ場所・本文の待ち合わせの案内・こちらの確定の宣言が今日以降にある）', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'block',
    label: '「ご内覧時に〜」「〇日のご内覧もよろしく」（内覧が決まっている前提）', fix: () => '' },
  { key: 'redo_apply', re: new RegExp(`(?:再度|改めて|もう一度)${NX}{0,12}?お申込`),
    requires: ['applicationGuided'], requiresLabel: '申込打診 ≥1', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'block',
    label: '「再度お申込み」（申込が1度成立している前提）', fix: (m) => m.replace(REDO, '') },
  { key: 'redo_vacancy', re: new RegExp(`(?:再度|改めて|もう一度)${NX}{0,12}?(?:空室|募集状況|管理会社)${NX}{0,8}確認`),
    requires: ['confirmationReported'], requiresLabel: '募集状況確認 ≥1（または顧客の再確認依頼）', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'warning',
    label: '「再度空室確認」（1回目の確認が完了している前提）', fix: (m) => m.replace(REDO, '') },
  { key: 'keep_sent_option', re: /(?:お部屋|物件|号室)[^\n。！!]{0,6}も(?:含め|選択肢|並行|候補)/,
    requires: ['propertiesSent'], requiresLabel: '物件送付 ≥1', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'warning',
    label: '「〇〇号室も含め／選択肢に」（残す送付済み物件の存在が前提）', exemptOnCustomerRef: true, fix: () => '' },
  { key: 'continue_marker', re: /引き続き(?:新着|お部屋|ピックアップ)|随時ピックアップ|募集に出次第/,
    requires: (f) => f.propertiesSentCount > 0 || f.pickupPromisedUnfulfilled, requiresLabel: '物件送付 ≥1 または未履行のピックアップ宣言（1回目の探索が存在）', code: 'DONE_PRESUPPOSED_WITHOUT_EVIDENCE', severity: 'warning',
    label: '継続語「引き続き新着／随時／募集に出次第」（1回目の探索が存在する前提）', fix: (_m, o) => DECL(o.name) },
];

function requiredKeys(v: DonePresupVocab, m: string): LedgerFactKey[] | ((f: LedgerFacts) => boolean) {
  if (v.requires !== 'by_object') return v.requires;
  return /見積/.test(m) ? ['estimateSent'] : /写真/.test(m) ? [] : ['propertiesSent']; // 写真は台帳外（従来 staffHist 判定を final-check に残す）
}

export interface PresupHit {
  key: string; code: PresupCode; severity: 'block' | 'warning'; label: string; requiresLabel: string;
  evidence: string; sentence: string; missing: LedgerFactKey[]; exempt: string | null; fixed: string;
}
export interface PresupOpts { customerMessage: string; name: string; isDeliverableReply?: boolean }

/** 生成側・検査側・修正ループが同じ結果を得る唯一の評価関数 */
export function checkDonePresupposition(text: string, ledger: ActionLedger, o: PresupOpts): PresupHit[] {
  const out: PresupHit[] = [];
  const sentences = (text ?? '').split(/(?<=[。！!\n])/).map((s) => s.trim()).filter(Boolean);
  const custRef = (o.customerMessage ?? '').match(CUSTOMER_PRIOR_REF_RE);
  const asksMore = CUSTOMER_ASKS_MORE_RE.test(o.customerMessage ?? '');
  for (const v of DONE_PRESUPPOSING_VOCAB) {
    for (const s of sentences) {
      // 2026-09-30: detect がある語は detect の結果（語と直した文）をそのまま使う
      const det = v.detect ? v.detect(s) : null;
      if (v.detect && !det) continue;
      const m: string[] | null = det ? [det.evidence] : s.match(v.re);
      if (!m) continue;
      const need = requiredKeys(v, m[0]);
      const missing = typeof need === 'function' ? (need(ledger.facts) ? [] : ['propertiesSent' as LedgerFactKey]) : need.filter((k) => !hasFact(ledger.facts, k));
      let exempt: string | null = null;
      if (missing.length === 0) exempt = 'evidence';
      else if (v.exemptOnDeliverable && o.isDeliverableReply) exempt = 'deliverable_reply';
      else if (v.exemptOnCustomerRef && custRef) exempt = `customer_ref:${custRef[0]}`;
      else if (v.exemptOnCustomerAsksMore && asksMore) exempt = 'customer_asks_more';
      else if (v.exemptWhen) exempt = v.exemptWhen(o);
      const rep = v.fix(m[0], { name: o.name, ledger });
      const fixed = det ? det.fixed : (rep === '' ? '' : s.replace(m[0], rep)).replace(/^[、,]/, '');
      out.push({ key: v.key, code: v.code, severity: v.severity, label: v.label, requiresLabel: v.requiresLabel, evidence: m[0], sentence: s, missing, exempt, fixed });
      break; // 語ごとに最初の1文だけ（修正ループの evidence 一意性）
    }
  }
  return out;
}

/** 決定論の自動修正（Sonnet を呼ばず「再度→削除／お送りした→未来形／完了形→出来次第」）。生成直後と検査修正ループが同じ関数 */
export function applyLedgerAutoFix(text: string, ledger: ActionLedger, o: PresupOpts): { text: string; applied: string[] } {
  let cur = text;
  const applied: string[] = [];
  for (const h of checkDonePresupposition(cur, ledger, o)) {
    if (h.exempt || h.severity !== 'block') continue;
    cur = cur.replace(h.sentence, h.fixed);
    applied.push(`${h.key}:「${h.evidence}」→「${h.fixed.slice(0, 40)}」`);
  }
  if (ledger.facts.pickupPromisedUnfulfilled && ledger.facts.propertiesSentCount === 0 && !o.isDeliverableReply) {
    const m = cur.match(COMPLETED_SEND_RE);
    if (m) { cur = cur.replace(m[0], 'ピックアップ出来次第お送りさせて頂きます'); applied.push(`promise_echo:「${m[0]}」→未来形`); }
  }
  // 2026-09-30: 文ごと外した後に残る「！」だけの行を落とす（文の区切りが1文字ずつのため「…😌！！」の2つ目の「！」が残る）
  if (applied.length) cur = cur.replace(/^[ \t]*[！!]+[ \t]*$/gm, '');
  return { text: cur.replace(/\n{3,}/g, '\n\n'), applied };
}

/** 現在ゲート中（実績が無いため使えない）の語キー */
export function gatedVocabKeys(ledger: ActionLedger): string[] {
  return DONE_PRESUPPOSING_VOCAB.filter((v) => {
    const need = v.requires === 'by_object' ? (['propertiesSent'] as LedgerFactKey[]) : v.requires;
    return typeof need === 'function' ? !need(ledger.facts) : need.some((k) => !hasFact(ledger.facts, k));
  }).map((v) => v.key);
}

/** dynamicBlock 注入用【📒 我々の行動台帳】＝ buildActionLedgerNote ＋ 語彙ゲート行。turnPairNote の直前に置く */
export function buildLedgerNote(ledger: ActionLedger, opts: { customerName?: string; maxEntries?: number; now?: number } = {}): string {
  const base = buildActionLedgerNote(ledger, opts).replace(/\n\n$/, '');
  const gated = gatedVocabKeys(ledger);
  const lines = [base];
  if (gated.length) lines.push(`→ 現在ゲート中の語（実績が無いので本文に書かない）: ${gated.join('／')}`);
  lines.push('→ 判断は上記の確定事実のみ。会話履歴の「ピックアップしてお送りします」は宣言であって実行ではない。');
  return lines.join('\n') + '\n\n';
}

/**
 * 2026-11-07 弱い所 386（作業員7・統括役の決め: 台帳の読み手は作業員7が持つ）: AIX【申込】は「申込打診（application_guided）」に畳まれ、
 *   申込のフォーマットを送った（記入をお願いした）事と、申込を勧めた事が見分けられなかった（本番 10261: 記入済みのフォーマットがある番）。
 *   on の時だけ、フォーマットを送った行の名前を「申込のフォーマット送付（記入のお願い）」にする。既定 off（LEDGER_APPLY_FORM_LABEL=on）
 */
export function ledgerApplyFormLabelOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-12-06 作業員D: 段階で読む（画面からも読まれる＝switch-stage を import しない口・既定 off・env の =on は今と同じ）
  return stagedOnGlobal("LEDGER_APPLY_FORM_LABEL", env);
}
export const APPLY_FORM_TEXT_RE = /お申込者様記入欄|申込(?:書|フォーマット)|緊急連絡先欄/;
export function ledgerKindJa(e: { kind: LedgerKind; detail?: { applyForm?: boolean } | null }): string {
  if (e.kind === 'application_guided' && e.detail?.applyForm && ledgerApplyFormLabelOn()) return '申込のフォーマット送付（記入のお願い）';
  return LEDGER_KIND_JA[e.kind];
}
