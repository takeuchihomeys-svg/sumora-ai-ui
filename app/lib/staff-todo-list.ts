// app/lib/staff-todo-list.ts — スタッフのグループに出す【やることリスト】を組み立てる（純関数・DB も fetch も LLM も持たない）
//
// 2026-10-20 竹内さん（設計知見 1d7ac7f4・72d92e4f）「LINE グループにやることリストを共有するようにする。【やることリスト】と入れて、
//   下にお客さんのアカウント名・AIX の種類・やるべき事を具体的に入れていく。お客さん毎に箇条書きで優先度の高い順に入れていく。
//   完了したと確認が取れたら✅を付けていく。…完了していなければ（●日）と経過の日付を入れておく」
//   ＝つなぎのブレイン（管理者）がスタッフに出す指示。段1はここ（読むだけの組み立て）＋見本（scripts/preview-staff-todo.ts）だけ。送らない。
//
// 材料（今ある物を1か所に寄せる・新しく判断しない）:
//   ① AIX 要対応（aix_action_items）… ブレインの依頼・約束の続き（promise_queue）・内覧当日の朝の挨拶。済み＝AIX の送信／返信の本文で済ませた（done_by）
//   ② お客様への約束（calendar_events の【必ず】）… ピックアップ・御見積書・確認→ご連絡・連絡の日。済み＝履行の送信（sent_facts の done を
//      promise-calendar.planPromiseCompletion で照らす＝カレンダーを閉じるのと同じ判定）。待ちの約束（新着待ち 等・連絡の日がまだ先）は今日のやる事にしない
//   ③ 今日の内覧（viewing_history）… 済み＝内覧済み・内覧の記録
//   ④ まだ返していないお客様の発言（messages）… 48時間以内・30分以上返していない・お礼や了承だけでない・AIX 要対応が立っていない
// 優先度（1d7ac7f4「お客様に約束した期日が近い・経過が長い・申込に近い順」）: 期限を過ぎた日数 → 経過日数 → 申込までの地図（apply-route-map）の近さ
// テスト: app/lib/__tests__/staff-todo-list.test.ts
import { aixButtonText } from "./aix-action-text";
import { AIX_BUTTON_LABELS } from "./aix-taxonomy";
import { MAIN_ROUTE, ROUTE_NODES, ROUTE_BRANCHES, type RouteNodeId } from "./apply-route-map";
import { STATUS_STAGE_RANK, DRAFT_SKIP_STATUSES } from "./conversation-status";
import { jstDayStartMs, jstMDHm, JST_OFFSET_MS } from "./jst-date";
import { LINE_ACCOUNT_LABELS, normalizeLineAccountKey } from "./line-accounts";
import { planPromiseCompletion, promiseAixActionOf, promiseCheckPatternOf, PROMISE_MUST_MARK, TODAY_MARK } from "./promise-calendar";
import { isWaitPromiseNotes } from "./promise-timing";
import { isTestConversation } from "./test-conversations";
import { stagedOn, STAGE_OFF, runWithSwitchStage } from "./switch-stage";
import type { RolloutOverride } from "./rollout";
import { MORNING_GREETING_NOTE_PREFIX } from "./viewing-day-greeting";
import { PROMISE_QUEUE_NOTE_PREFIX } from "./promise-queue";
import type { LedgerKind } from "./action-ledger";
import type { TargetTier } from "./brain-attention";
import type { TodoSnapshot } from "./staff-todo-reply";
import { todoInstruction, conditionShort, type TodoConditionRow } from "./staff-todo-instruction";
import {
  todoGroupOf, todoScore, compareTodoPriority, applyConductor, TODO_GROUP_LABEL,
  type TodoGroup, type TodoPrioritySignal, type TodoConductor,
} from "./staff-todo-priority";
import { TARGET_SCHEDULE_LINES } from "./target-list-format";
import { farMoveInOfTurns, farMoveInWaitText, contactYmdOf, type MoveInTurn } from "./far-move-in-todo";
import { todoTwoLineEnabled, todoItemTitle, todoItemNextStep } from "./staff-todo-two-line";
import { staffTodoFormatV2On, v2TaskLine, v2Header, v2DueSuffix, conductorSituationLine, nextStepShort, todoVsConductor, type ConductorView } from "./staff-todo-format-v2";

const DAY = 86_400_000;

/**
 * 切替（2026-10-21 竹内さんの決定 f87ccb7e で既定 on）。on の間は staff-todo-list の cron が1時間ごとにグループへ送り、
 * 被っていた AIX要対応リスト（announce-aix-actions）と朝の報告の約束・AIX要対応・未返信の節は出さない。
 * 戻す: STAFF_TODO_LIST=off（AIX要対応リストと朝の報告の節が元どおり出る）。組み立て・見本は off でも動く
 */
export function staffTodoListEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.STAFF_TODO_LIST ?? "").trim().toLowerCase() !== "off";
}

/**
 * AIX要対応の1件ずつの即時通知（ブレインが立てた時・内覧当日の朝の挨拶・約束の続き）をグループに送るか。
 * 2026-10-21 竹内さん「やることリストが on の間は1件ずつの通知は止めて一覧に入れる」→ STAFF_TODO_LIST が on の間は送らない。
 * 戻す: STAFF_TODO_INSTANT_NOTICE=on（一覧と併用）／STAFF_TODO_LIST=off（一覧ごと元に戻る）
 */
export function aixInstantNoticeEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  if (!staffTodoListEnabled(env)) return true;
  return (env.STAFF_TODO_INSTANT_NOTICE ?? "").trim().toLowerCase() === "on";
}

/**
 * 🌟ターゲット🌟を【やることリスト】にまとめるか（2026-10-21 竹内さんの決定 268a904a・既定 on）。
 *   on かつ STAFF_TODO_LIST が on の間: 一覧にターゲットの毎日の「新着の物件確認」の行・【審査中】の1行・朝の時間割を入れ、
 *   announce-hot-customers は別のターゲットの投稿を出さない（hot の外しだけ続ける）。
 *   戻す: TODO_TARGET_MERGE=off（ターゲットの投稿が元どおり出て、一覧はターゲットを持たない）
 */
export function todoTargetMergeEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return staffTodoListEnabled(env) && (env.TODO_TARGET_MERGE ?? "").trim().toLowerCase() !== "off";
}
/**
 * 【その他 本日のリスト】（announce-sonota・ターゲットでない人の物件出しの一覧）を【やることリスト】にまとめるか（2026-10-21 竹内さん・既定 on）。
 *   on かつ STAFF_TODO_LIST が on の間: その一覧の上位（TODO_OTHER_DAILY_MAX 人）を「⑤その他の新着確認」の行として一番下に入れ、announce-sonota は出さない。
 *   戻す: TODO_SONOTA_MERGE=off（その他の投稿が元どおり出て、一覧は⑤を持たない）
 */
export function todoSonotaMergeEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return staffTodoListEnabled(env) && (env.TODO_SONOTA_MERGE ?? "").trim().toLowerCase() !== "off";
}
/**
 * 朝・夕・締切の「しょーへいのターゲット（要対応）」の便（daily-brief）を止めるか（2026-10-21 竹内さん「ターゲットは【やることリスト】の中だけ」・既定 on）。
 *   中身（ターゲット・新規問い合わせ・返信あり）は【やることリスト】の①②③④と同じ。戻す: TODO_DAILY_BRIEF_MERGE=off
 */
export function todoDailyBriefMergeEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return staffTodoListEnabled(env) && (env.TODO_DAILY_BRIEF_MERGE ?? "").trim().toLowerCase() !== "off";
}
/** ⑤その他の新着確認に入れる人数の上限（多いと一覧が LINE の1通に入らない） */
export const TODO_OTHER_DAILY_MAX = 10;

// ─── 入力（DB の行のまま・読み手は staff-todo-list-server.ts） ─────────────────────────
export type TodoConversation = {
  id: string; customer_name: string | null; account: string | null; status: string | null; is_post_apply?: boolean | null;
  /**
   * 2026-10-21 竹内さんの決定（70193195）: 申込歴あり（再探し）＝一度申込まで進んで物件探しに戻ったアツいお客様（reapply-customer.resolveReapply・読み手が付ける）。
   *   印（is_post_apply）が残ったまま戻した会話も約束・未返信をやる事にする・並びを上げる・見出しに「申込歴あり」を付ける
   */
  reapply?: boolean;
  /**
   * 2026-10-21 2番手で申込中（並行で探す）＝申込しながら並行して物件を探している（post-apply.judgeParallelSecond・下書き・ブレイン・司令塔と同じ判定・読み手が付ける）。
   *   下書き・ブレインを止めないのと同じく、約束・未返信・新着確認をやる事にする（申込以降として外さない）
   */
  parallelSecond?: boolean;
  /** 会話を作った時（新規の問い合わせの見分け・無ければ見分けない） */
  created_at?: string | null;
};
export type TodoAixItemRow = {
  id: string; conversation_id: string; customer_name: string | null; action: string; check_pattern: string | null;
  status: "pending" | "done" | "dismissed"; created_at: string; updated_at?: string | null;
  done_at: string | null; done_aix_type: string | null; done_by?: string | null; resolution_note?: string | null;
};
export type TodoPromiseRow = {
  id: number; conversation_id: string | null; customer_name: string | null; event_type: string | null;
  start_at: string; created_at: string; notes: string | null; is_done: boolean | null;
};
export type TodoFactRow = { conversation_id: string; kind: string; sent_at: string; detail?: { object?: string | null; checkPattern?: string | null } | null };
export type TodoViewingRow = {
  id: string | number; conversation_id: string | null; scheduled_date: string | null; scheduled_time: string | null;
  status: string | null; property_name: string | null; actual_date?: string | null; viewing_report_at?: string | null;
};
export type TodoMessageRow = { conversation_id: string; sender: string; text: string | null; created_at: string };
/** スタッフのグループの✅（staff_todo_marks・表がまだ無い間は空） */
export type TodoMarkRow = { item_key: string; conversation_id: string | null; marked_at: string; via?: string | null };
/** グループの「☑3」「〇〇さん なし」＝確かめたが物件が無い（色の無いチェック）の印（staff_todo_marks.via） */
export const TODO_MARK_VIA_NONE = "group_reply_none";
/** ターゲットのお客様（brain-attention.loadBrainTargets から読み手が作る） */
export type TodoTargetRow = {
  conversationId: string; tier: TargetTier | null; name?: string | null; account?: string | null; lastCustomerAt?: string | null;
  /** 【その他 本日のリスト】（announce-sonota）から入れた人＝ターゲットでない毎日の新着確認（いちばん下の組・🌟を付けない） */
  other?: boolean;
};
/** 物件を実際に送った事実（AIX 物件ピックアップした／物件オススメ・sent_facts の properties_sent）の時刻 */
export type TodoDeliveryRow = { conversation_id: string; at: string };
/** お客様の発言の時刻だけ（約束の後にお客様が返したか＝条件待ちの約束の見分け） */
export type TodoCustomerTurnRow = { conversation_id: string; created_at: string };

export type TodoInput = {
  atMs: number;
  /** 2026-11-29 作業員A（#870）: rollout_overrides（段階で読むスイッチの表）。会話ごとの段（pct）を会話 id で分けるのに使う。無ければ env だけ（今と同じ） */
  stageOverrides?: ReadonlyArray<RolloutOverride>;
  conversations: ReadonlyArray<TodoConversation>;
  aixItems: ReadonlyArray<TodoAixItemRow>;
  promises: ReadonlyArray<TodoPromiseRow>;
  /** 履行の送信（sent_facts の done）。AIX 要対応・約束のある会話の分 */
  facts: ReadonlyArray<TodoFactRow>;
  viewings: ReadonlyArray<TodoViewingRow>;
  messages: ReadonlyArray<TodoMessageRow>;
  marks?: ReadonlyArray<TodoMarkRow>;
  /** 約束のある会話のお客様の発言（時刻だけ）。無ければ条件待ちの見分けをしない */
  customerTurns?: ReadonlyArray<TodoCustomerTurnRow>;
  /** 🌟ターゲット（todoTargetMergeEnabled の時だけ読み手が入れる）。無ければ新着確認の行を作らない */
  targets?: ReadonlyArray<TodoTargetRow>;
  /** 物件を実際に送った時刻（新着確認の行の✅） */
  deliveries?: ReadonlyArray<TodoDeliveryRow>;
  /** 物件を一度でも送った会話（新規の問い合わせ・初回まとめ／新着まとめの見分け）。無ければ見分けない */
  everSent?: ReadonlyArray<string>;
  /** お客様の条件の欄（会話 ID → property_customers の列） */
  conditions?: Readonly<Record<string, TodoConditionRow>>;
  /** お客様ごとの並びの材料（ハブ等から・無い物は行と状態から数える） */
  signals?: Readonly<Record<string, TodoPrioritySignal>>;
  /** 【審査中】の名前（ターゲットをまとめた時だけ） */
  screening?: ReadonlyArray<string>;
  /**
   * 入居の時期を言ったお客様の発言（TODO_FAR_MOVE_IN=on の時だけ読み手が入れる・far-move-in-todo）。
   * 入れた時だけ、連絡の日がまだ先のお客様の物件を送る行を「⏳連絡の日まで待つ」行にする
   */
  moveInTurns?: ReadonlyArray<MoveInTurn & { conversation_id: string }>;
  /** お客様の要約の「次にする事」（会話 ID → property_customers.ai_summary_json.next_action・TODO_TWO_LINE=on の時だけ読み手が入れる） */
  nextActions?: Readonly<Record<string, string>>;
  /** 2026-11-24 #667（STAFF_TODO_CLOSE_BY_SENT=on の時だけ読み手が入れる）: お客様に物件を送った時刻（sent_properties・グループへの共有と確認の結果の AIX は除く） */
  propertySends?: ReadonlyArray<TodoDeliveryRow>;
  /** 2026-12-08 作業員A（案 B・WORKPLACE_AREA_CUE=on の時だけ読み手が入れる・workplace-area-cue）: お客様の地域の手がかりから作った条件の変更の案（スタッフが確かめる） */
  conditionCues?: ReadonlyArray<TodoConditionCue>;
};
export type TodoConditionCue = { conversation_id: string; message_at: string; line: string; evidence: string };
/** 組み立ての任意の入れ口（司令塔＝将来つなぎのブレインが迷う所の順を決める） */
export type TodoBuildOptions = { conductor?: TodoConductor | null; /** 2026-11-24 #667: 14営業日を過ぎて外した約束を list.stalePromises に集める（古い約束の段・数え） */ collectStale?: boolean };
/**
 * 2026-11-24 作業員L（台帳 #667・統括役の頼み）: やることリストは期日から14営業日（TODO_MAX_AGE_DAYS）を過ぎた約束を外す（promise_stale）。見張りは記録だけなので、
 *   古い未履行がどこにも出なかった（10/28 から27日開いたままの約束の見本）。直しは2つ・どちらも既定 off:
 *   ① STAFF_TODO_CLOSE_BY_SENT=on: 物件ピックアップの約束は、約束の後にお客様へ物件を送った記録（sent_properties）があれば済み（閉じ忘れ）。確認の結果の AIX は数えない（#671 の竹内さんの答え待ち）
 *   ② STAFF_TODO_OLD_PROMISES=on: 外した古い未履行の約束を、リストの末尾に「古い約束」としてまとめて出す（スタッフに見える変わり＝竹内さんの確認の後）
 */
export const todoCloseBySentOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.STAFF_TODO_CLOSE_BY_SENT ?? "").trim().toLowerCase() === "on";
export const todoOldPromisesOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.STAFF_TODO_OLD_PROMISES ?? "").trim().toLowerCase() !== "off"; // 2026-11-29 作業員L（竹内さん 11/29「全部推奨で」・確認の一覧 【2】果たすまで残す）: 既定 on（=off で止まる）
export type StalePromise = { id: number; conversationId: string; header: string; eventType: string | null; kindLabel: string; task: string; createdAt: string; dueAt: string; openDays: number };
export const OLD_PROMISES_MAX = 10;

// ─── 出力 ─────────────────────────────────────────────────────────────
export type TodoSource = "aix_item" | "promise" | "viewing" | "unanswered" | "target_new_arrival" | "silent_followup" | "condition_cue";
export type TodoItem = {
  key: string;
  conversationId: string;
  source: TodoSource;
  /** AIX のボタン（無ければ null＝返信・内覧） */
  action: string | null;
  checkPattern: string | null;
  /** 行頭の種類（AIX【物件確認した（募集状況）】／返信／内覧） */
  kindLabel: string;
  /** やる事（具体） */
  task: string;
  /** 仕事が立った時（経過日数の起点） */
  originAt: string;
  /** 期限（この時刻までに）。日の中の時刻が無い物はその日の終わり */
  dueAt: string;
  /** 期限に時刻があるか（内覧 13:00 等） */
  dueHasTime: boolean;
  doneAt: string | null;
  /** 済みの印の種類: none＝確かめたが物件が無い（☑・グループの「☑3」「〇〇さん なし」） */
  doneVia?: "none" | null;
  /** 的確な指示（ボタン→ピッカー→何を入れる／確かめる）。分からない時は無し＝kindLabel：task のまま */
  instruction?: string | null;
  /** 入居の時期が先で連絡の日まで待つ（番号を振らない・残りに数えない・far-move-in-todo）。text は「11月15日に連絡（12月末〜1月前半入居）・それまで物件は探さない」 */
  waiting?: { untilYmd: string; text: string } | null;
  /** お客様の要約の「次にする事」（2行の形の2行目の予備・staff-todo-two-line） */
  nextAction?: string | null;
  /** 2026-11-24 新しい形（STAFF_TODO_FORMAT_V2=on の時だけ）: 動詞から始まる短い1行（何をする→どのボタンで） */
  v2?: string | null;
};
export type TodoCustomer = {
  conversationId: string; name: string; accountLabel: string; status: string | null;
  items: TodoItem[];
  /** 申込歴あり（再探し）（TodoConversation.reapply） */
  reapply?: boolean;
  /** 並びの組（①ターゲット×やること ②新規 ③やること ④ターゲットの新着確認） */
  group?: TodoGroup;
  score?: number;
  /** なぜ上か（15字まで） */
  why?: string;
  /** 🌟ターゲットの段（ターゲットでなければ無し） */
  target?: TargetTier | null;
  /** 2026-11-24 新しい形（STAFF_TODO_FORMAT_V2=on の時だけ）: 一番過ぎた期限の日数と、統括ブレインの判断の欄（読み手 staff-todo-list-server が入れる・リストの側で作らない） */
  maxOverdueDays?: number;
  conductor?: ConductorView | null;
};
/** 見出しに付ける印（申込歴あり＝アツいお客様） */
// 2026-10-21 竹内さんの決定（414dc9d4）: 印は【申込歴あり】（旧「🔥申込歴あり（再探し）」）。札・ターゲットと同じ文字（reapply-customer.REAPPLY_MARK_TEXT）
export const REAPPLY_HEADER_MARK = "【申込歴あり】";
export type TodoList = { /** 2026-11-30 作業員L（#664 ⑤）: 期限が近い約束・週末の約束の段（PROMISE_DUE_SOON_TODO・PROMISE_WEEKEND_TODO が on の時だけ読み手が入れる） */ promiseReminders?: string[]; atMs: number; customers: TodoCustomer[]; openCount: number; doneCount: number; skipped: Record<string, number>; screening?: string[]; targetsMerged?: boolean; /** #667: 14営業日を過ぎて外した約束（collectStale か STAFF_TODO_OLD_PROMISES=on の時だけ） */ stalePromises?: StalePromise[] };

// ─── 小さな道具 ────────────────────────────────────────────────────────
const t = (iso: string | null | undefined) => { const v = Date.parse(iso ?? ""); return Number.isFinite(v) ? v : NaN; };
/** JST の日の番号（同じ日なら同じ値） */
const jstYmdOf = (ms: number) => new Date(ms + JST_OFFSET_MS).toISOString().slice(0, 10);
/**
 * スタッフの営業日（2026-10-21 竹内さん「営業時間外のお客様の連絡は翌営業日の今日として扱う」）:
 *   その日の最後の一覧（20:30）より後に立った物は翌日の物（翌朝の一覧で「期限 今日中」・経過はその日から数える）。
 *   営業日 n ＝ JST の [前日 20:30, 当日 20:30)。期限・経過・「今日済んだ」はこの営業日で数える（内覧・朝の挨拶の時刻は JST のまま）
 */
export const STAFF_BIZ_DAY_END_MIN = 20 * 60 + 30;
const BIZ_SHIFT_MS = (24 * 60 - STAFF_BIZ_DAY_END_MIN) * 60_000;
export const bizDayNo = (ms: number) => Math.floor((ms + JST_OFFSET_MS + BIZ_SHIFT_MS) / DAY);
const bizDayStartMs = (ms: number) => bizDayNo(ms) * DAY - JST_OFFSET_MS - BIZ_SHIFT_MS;
const endOfBizDayIso = (ms: number) => new Date(bizDayStartMs(ms) + DAY - 1).toISOString();
/** 営業日の日付（M/D） */
const bizMd = (ms: number) => { const d = new Date(bizDayNo(ms) * DAY); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };

/** スタッフのグループでのお客様の出し方: 今ある通知（AIX要対応リスト・ターゲット）と同じ「名前さん」＋アカウント名（社内のグループなので伏せない） */
export function customerHeader(name: string | null | undefined, account: string | null | undefined): string {
  const n = (name ?? "").trim() || "お客様";
  const key = normalizeLineAccountKey(account);
  const acc = key ? LINE_ACCOUNT_LABELS[key] : (account ?? "").trim();
  return `${n}さん${acc ? `（${acc}）` : ""}`;
}

/** AIX ボタンごとの「やる事」の言葉（具体の中身＝物件名・確認の中身は約束の行から足す） */
const ACTION_TASK: Record<string, string> = {
  property_send: "ご条件に合うお部屋をピックアップしてお送りする",
  property_recommendation: "1件に絞ったオススメのお部屋をお送りする",
  property_check_result: "管理会社に募集状況を確認して結果をお伝えする",
  estimate_sheet: "御見積書を作ってお送りする",
  viewing_invite: "内覧の候補日をお送りする",
  meeting_place: "待ち合わせの場所と時間をお送りする",
  greeting_viewing: "内覧の前にご挨拶を送る",
  condition_hearing: "ご希望の条件を伺う",
  application_push: "お申込みのご案内をする",
  followup_revive: "追客のご連絡をする",
  acknowledge_check: "代表に初期費用の割引を確認するとお伝えする",
  cost_explain: "初期費用の仕組みをご説明する",
  cost_breakdown: "初期費用の内訳をご説明する",
  phone_call: "お電話する",
  phone_followup: "お電話の内容をまとめて送る",
  guarantor_info: "保証会社のご案内をする",
  zenryoku_support: "新着が出次第お送りするとお伝えする",
  property_search: "お部屋を探す",
};
const CHECK_TOPIC: Record<string, string> = {
  nearby_parking: "近隣の月極駐車場", mgmt_initial_cost: "初期費用・礼金等の交渉", mgmt_guarantor: "保証会社・審査",
  mgmt_company: "管理会社", mgmt_pet: "ペット可否", vacate_date: "退去予定日", mgmt_move_in: "入居可能日",
  mgmt_parking: "駐車場", mgmt_equipment: "設備",
};
export function actionTask(action: string, checkPattern?: string | null): string {
  if (action === "property_check_result" && checkPattern && CHECK_TOPIC[checkPattern]) return `管理会社に${CHECK_TOPIC[checkPattern]}を確認して結果をお伝えする`;
  return ACTION_TASK[action] ?? `${AIX_BUTTON_LABELS[action] ?? action}を送る`;
}

/** 申込までの地図での近さ（大きいほど申込に近い）: AIX が指す駅と会話の状態の段階の大きい方 */
export function routeRank(action: string | null, status: string | null): number {
  let fromAction = -1;
  if (action) {
    MAIN_ROUTE.forEach((id: RouteNodeId, i) => { if (ROUTE_NODES[id].next.aix.includes(action)) fromAction = Math.max(fromAction, i); });
  }
  // 状態の段階（0〜7）を地図の駅の数に寄せる（viewing=3 → 内覧予定の辺り）
  const st = STATUS_STAGE_RANK[(status ?? "").trim()];
  const fromStatus = st === undefined ? -1 : Math.round((st / 4) * (MAIN_ROUTE.indexOf("applying")));
  return Math.max(fromAction, fromStatus);
}

/** お礼・了承・挨拶だけの発言（返信が要らないことが多い・やる事にしない） */
const CLOSER_PHRASES = /ありがとうございます|ありがとうございました|ありがとう|有難うございます|了解(?:です|しました|致しました)?|承知(?:しました|致しました|いたしました)?|かしこまりました|よろしくお願い(?:します|致します|いたします)|宜しくお願い(?:します|致します|いたします)|お願いします|分かりました|わかりました|はい|OKです|ok|おけです|\[(?:スタンプ|画像|動画)\]/gi;
export function isCloserOnly(text: string | null | undefined): boolean {
  const s = (text ?? "").replace(CLOSER_PHRASES, "").replace(/[\s!！?？。、.,…~〜ー\-♪☺️😊🙇‍♀️🙇‍♂️🙇🙏✨😌😭🥺👍]/gu, "").replace(/\p{Extended_Pictographic}/gu, "");
  return s.length <= 2;
}

/** 約束の行の見出しからやる事（【必ず】・【今日中】・【連絡日 …】・待ちの印を外す） */
export function promiseTaskOf(notes: string | null | undefined): string {
  const head = ((notes ?? "").trimStart().split("\n")[0] ?? "");
  return head.replace(PROMISE_MUST_MARK, "").split(TODAY_MARK).join("").replace(/【連絡日 [0-9-]+】/, "").replace(/【[^】]*待ち】/g, "").trim();
}
/** 約束の行の AIX の言葉（「AIX: 【確認した（条件・交渉）→駐車場】を送ったら完了」→ AIX【確認した（条件・交渉）→駐車場】） */
export function promiseAixLabelOf(notes: string | null | undefined): string | null {
  const m = String(notes ?? "").match(/AIX: 【([^】]+)】/);
  return m ? `AIX【${m[1].replace(/（または[^）]*）/, "").trim()}】` : null;
}

const UNANSWERED_MIN_MS = 30 * 60_000;
/**
 * 約束の行を今日のやる事に載せる上限（約束の日から）。カレンダーの【必ず】は履行するまで閉じない＝お客様が黙って失注した会話の約束も残る
 *   （10/20 の本番: 開いている約束のうち 14日より前の物の多くは会話が 2週間以上動いていない）。
 *   ピックアップの宣言の履行は 14日以内が 79.8%（announce-aix-actions の根拠）→ 14日を過ぎた約束は一覧に出さない（数は skipped に残す）
 */
export const TODO_MAX_AGE_DAYS = 14;
/** 申込より後（審査管理の領分）・失注の会話は、約束と未返信をやる事にしない（AIX 要対応は今の一覧と同じく出す） */
function postApplyOrClosed(c: TodoConversation | undefined): boolean {
  return !!c && !c.parallelSecond && ((!!c.is_post_apply && !c.reapply) || DRAFT_SKIP_STATUSES.has((c.status ?? "").trim()) || c.status === "closed_lost");
}
const UNANSWERED_MAX_MS = 48 * 3600_000;
// 2026-11-28 作業員A（#805）: 返事が止まった会話の追いの候補（STAFF_TODO_SILENT_FOLLOWUP・既定 off）。窓は messages の読み（49時間）の内
export const silentFollowupOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => stagedOn("STAFF_TODO_SILENT_FOLLOWUP", env, STAGE_OFF); // 2026-11-29 作業員A（L の stage-coverage）: 段階で読む（今の答えと同じ）
export const SILENT_FOLLOWUP_MIN_MS = 24 * 3600_000;
export const SILENT_FOLLOWUP_MAX_MS = 48 * 3600_000;
/** 前のこちらの通が約束（確認・見積・ピックアップしてお送り 等）＝次は約束を果たす通（お約束の行の仕事）。scripts/audit-followup-timing.ts の PROMISE_BEFORE_RE と同じ線 */
export const SILENT_PROMISE_BEFORE_RE = /(?:確認|お調べ|お問い合わせ|交渉|ピックアップ|お探し|作成|お送り)(?:させて(?:頂|いただ)き|いたし|致し)ます|(?:確認|分かり|わかり)次第|ご連絡させて(?:頂|いただ)きます|お待ちください/;
const FULFIL_KINDS: ReadonlySet<string> = new Set(["properties_sent", "estimate_sent", "confirmation_reported", "guarantor_explained"]);

/** 約束の行が済んだ時刻: 行を作った後の履行の送信を古い順に照らし、カレンダーを閉じる判定（planPromiseCompletion）が閉じる最初の送信 */
export function promiseDoneAt(row: TodoPromiseRow, facts: ReadonlyArray<TodoFactRow>): string | null {
  const created = t(row.created_at);
  const mine = facts.filter((f) => f.conversation_id === row.conversation_id && FULFIL_KINDS.has(f.kind) && t(f.sent_at) >= created)
    .sort((a, b) => t(a.sent_at) - t(b.sent_at));
  for (const f of mine) {
    const ids = planPromiseCompletion([{ kind: f.kind as LedgerKind, object: f.detail?.object ?? null, checkPattern: f.detail?.checkPattern ?? null }],
      [{ id: row.id, event_type: row.event_type, notes: row.notes, is_done: false }]);
    if (ids.includes(row.id)) return f.sent_at;
    // 連絡の日の約束は物件の送付で閉じる（contact-promise.planContactPromiseSync と同じ）
    if (/【連絡日 /.test(row.notes ?? "") && f.kind === "properties_sent") return f.sent_at;
  }
  return null;
}

// ─── LINE から済みを読む（2026-10-21 竹内さん G3「基本は LINE から自動で判断出来れば理想」）───────────
/**
 * AIX 要対応の仕事を済ませる送信（sent_facts の done）。AIX のボタンを押さずに送った（物件のリンクを貼った・御見積書の画像を送った）時も、
 * 送信の記録が立てば済み。10/15〜10/20 の見本で「AIX 要対応が開いたまま、4分後に物件を送っていた」型の「まだ」を減らす
 */
export const AIX_FULFIL_FACT: Readonly<Record<string, readonly string[]>> = {
  property_send: ["properties_sent"], property_recommendation: ["properties_sent"],
  estimate_sheet: ["estimate_sent"], property_check_result: ["confirmation_reported"],
  viewing_invite: ["viewing_invited"], meeting_place: ["meeting_place_sent"], condition_hearing: ["condition_asked"],
  application_push: ["application_guided"], cost_explain: ["cost_explained"], cost_breakdown: ["cost_breakdown_explained"],
  guarantor_info: ["guarantor_explained"], phone_call: ["call_requested"], phone_followup: ["call_followup_sent"],
  followup_revive: ["followup_sent"],
};
function factsOf(facts: ReadonlyArray<TodoFactRow>, cid: string, fromMs: number, toMs: number, kinds?: readonly string[]): TodoFactRow[] {
  return facts.filter((f) => f.conversation_id === cid && t(f.sent_at) >= fromMs && t(f.sent_at) <= toMs && (!kinds || kinds.includes(f.kind)))
    .sort((a, b) => t(a.sent_at) - t(b.sent_at));
}
/** AIX 要対応が送信で済んだ時刻（立った後・at まで）。無ければ null */
export function aixDoneByFact(r: Pick<TodoAixItemRow, "conversation_id" | "action" | "created_at">, facts: ReadonlyArray<TodoFactRow>, atMs: number): string | null {
  const kinds = AIX_FULFIL_FACT[r.action];
  if (!kinds) return null;
  return factsOf(facts, r.conversation_id, t(r.created_at), atMs, kinds)[0]?.sent_at ?? null;
}
const CONDITION_WAIT_MS = 10 * 60_000;
const COST_CONFIRM_RE = /初期費用|交渉|割引|値引|見積|仲介手数料|礼金/;
/**
 * もう要らなくなった約束（済みではなく、やる事から外す）。理由の札を返す（無ければ null）
 *   apply   … 約束の後に申込のご案内をした（物件出し・確認・御見積書の前の段の約束は申込に進めば終わり）
 *   cond    … 「ご条件を頂いたらピックアップします」の約束（条件を伺った送信と同じ時に立った物件の約束）で、まだお客様が返していない＝お客様待ち
 *   gone    … 初期費用・交渉の確認の約束の後に、そのお部屋の募集終了・別のお部屋の報告をした（確かめる対象が無くなった）
 */
export function promiseMootReason(p: TodoPromiseRow, input: Pick<TodoInput, "facts" | "customerTurns">, atMs: number): "apply" | "cond" | "gone" | null {
  if (!p.conversation_id) return null;
  const created = t(p.created_at);
  if (factsOf(input.facts, p.conversation_id, created, atMs, ["application_guided"]).length) return "apply";
  const action = promiseAixActionOf(p.event_type);
  if (action === "property_send" && input.customerTurns) {
    const asked = input.facts.some((f) => f.conversation_id === p.conversation_id && f.kind === "condition_asked" && Math.abs(t(f.sent_at) - created) <= CONDITION_WAIT_MS);
    const replied = input.customerTurns.some((m) => m.conversation_id === p.conversation_id && t(m.created_at) > created && t(m.created_at) <= atMs);
    if (asked && !replied) return "cond";
  }
  if (action === "property_check_result" && COST_CONFIRM_RE.test(promiseTaskOf(p.notes))) {
    const gone = factsOf(input.facts, p.conversation_id, created, atMs, ["confirmation_reported"])
      .some((f) => f.detail?.checkPattern === "unavailable" || f.detail?.checkPattern === "alternative");
    if (gone) return "gone";
  }
  return null;
}
const VIEWING_DONE_TEXT_RE = /内覧|ご案内|お越し/;
/** 内覧が済んだ時刻: 内覧の記録 → 内覧の時刻の後のスタッフの送信（内覧のお礼・ご案内の話）→ 時刻の後の申込のご案内 */
export function viewingDoneAt(v: TodoViewingRow, dueMs: number, input: Pick<TodoInput, "facts" | "messages">, atMs: number): string | null {
  const reportMs = t(v.viewing_report_at);
  if (Number.isFinite(reportMs) && reportMs <= atMs) return v.viewing_report_at!;
  if (!v.conversation_id || dueMs > atMs) return null;
  const staff = input.messages.filter((m) => m.conversation_id === v.conversation_id && m.sender !== "customer"
    && t(m.created_at) > dueMs && t(m.created_at) <= atMs && VIEWING_DONE_TEXT_RE.test(m.text ?? ""))
    .sort((a, b) => t(a.created_at) - t(b.created_at))[0];
  const applied = factsOf(input.facts, v.conversation_id, dueMs, atMs, ["application_guided"])[0];
  const cands = [staff?.created_at, applied?.sent_at].filter((x): x is string => !!x).sort((a, b) => t(a) - t(b));
  if (cands[0]) return cands[0];
  return v.status === "done" ? new Date(dueMs).toISOString() : null;
}
/** グループの✅の印（at まで・最初の物） */
function markOf(key: string, marks: ReadonlyArray<TodoMarkRow> | undefined, atMs: number): TodoMarkRow | null {
  return (marks ?? []).filter((x) => x.item_key === key && t(x.marked_at) <= atMs).sort((a, b) => t(a.marked_at) - t(b.marked_at))[0] ?? null;
}
/** グループの✅の時刻（at まで） */
function markedAt(key: string, marks: ReadonlyArray<TodoMarkRow> | undefined, atMs: number): string | null {
  return markOf(key, marks, atMs)?.marked_at ?? null;
}
/** ターゲットの毎日の新着確認の行の鍵（営業日ごと） */
export function newArrivalKey(conversationId: string, atMs: number): string {
  return `newarrival:${conversationId}:${new Date(bizDayNo(atMs) * DAY).toISOString().slice(0, 10)}`;
}
export const NEW_ARRIVAL_KIND_LABEL = "新着の物件確認";
const PROPERTY_SEND_ACTIONS: ReadonlySet<string> = new Set(["property_send", "property_recommendation"]);
const earliest = (...xs: Array<string | null | undefined>): string | null =>
  xs.filter((x): x is string => !!x && Number.isFinite(t(x))).sort((a, b) => t(a) - t(b))[0] ?? null;

// ─── 組み立て ───────────────────────────────────────────────────────────
export function buildStaffTodoList(input: TodoInput, opts: TodoBuildOptions = {}): TodoList {
  const at = input.atMs;
  const dayStart = bizDayStartMs(at); // 「今日済んだ」の起点＝営業日の始まり（前日 20:30）
  const jstStart = jstDayStartMs(at); // 内覧・朝の挨拶の時刻の起点（JST の 0:00）
  const today = bizDayNo(at);
  const skipped: Record<string, number> = {};
  const skip = (k: string) => { skipped[k] = (skipped[k] ?? 0) + 1; };
  const convById = new Map(input.conversations.map((c) => [c.id, c]));
  const closeBySent = todoCloseBySentOn();
  const collectStale = !!opts.collectStale || todoOldPromisesOn();
  const stale: StalePromise[] = [];
  const items: TodoItem[] = [];

  // ① AIX 要対応（その時点で未完了だった物＋今日済んだ物）
  const openAixConv = new Set<string>();
  for (const r of input.aixItems) {
    if (isTestConversation(r.conversation_id)) { skip("test"); continue; }
    const created = t(r.created_at);
    if (!(created <= at)) continue;
    const doneMs = r.status === "done" ? t(r.done_at) : NaN;
    const closedMs = r.status === "done" ? doneMs : r.status === "dismissed" ? t(r.updated_at) : NaN;
    let openAtAt = r.status === "pending" || (Number.isFinite(closedMs) && closedMs > at);
    let doneToday = r.status === "done" && Number.isFinite(doneMs) && doneMs >= dayStart && doneMs <= at;
    let doneAtShown: string | null = r.done_at;
    if (openAtAt) {
      // AIX のボタンを押さずに済ませた（送信の記録）・グループの✅
      const auto = earliest(aixDoneByFact(r, input.facts, at), markedAt(`aix:${r.id}`, input.marks, at));
      if (auto) {
        if (t(auto) < dayStart) { skip("aix_done_by_send_before"); continue; }
        openAtAt = false; doneToday = true; doneAtShown = auto;
      }
    }
    if (!openAtAt && !doneToday) continue;
    // 14日より前に立って開いたままの要対応（台帳に未履行のピックアップ宣言があると取り下げない物）も、約束と同じく今日のやる事にしない
    if (openAtAt && today - bizDayNo(created) > TODO_MAX_AGE_DAYS) { skip("aix_stale"); continue; }
    const morning = (r.resolution_note ?? "").startsWith(MORNING_GREETING_NOTE_PREFIX);
    const appt = morning ? (r.resolution_note ?? "").slice(MORNING_GREETING_NOTE_PREFIX.length).trim() : "";
    const shownAction = doneToday && r.done_aix_type && r.done_aix_type !== r.action ? r.done_aix_type : r.action;
    const task = morning ? `本日${appt ? ` ${appt} ` : ""}の内覧の前にご挨拶を送る` : actionTask(r.action, r.check_pattern);
    // 期限: その日のうち（ブレインが要ると判断した番・約束の続き）。朝の挨拶は内覧の時刻
    const hm = appt.match(/(\d{1,2}):(\d{2})/);
    const dueAt = morning && hm ? new Date(jstStart + (+hm[1] * 60 + +hm[2]) * 60_000).toISOString() : endOfBizDayIso(created);
    if (openAtAt) openAixConv.add(r.conversation_id);
    items.push({
      key: `aix:${r.id}`, conversationId: r.conversation_id, source: "aix_item", action: r.action, checkPattern: r.check_pattern,
      kindLabel: aixButtonText(shownAction, shownAction === r.action ? r.check_pattern : null),
      task: (r.resolution_note ?? "").startsWith(PROMISE_QUEUE_NOTE_PREFIX) ? `${task}（約束の続き）` : task,
      originAt: r.created_at, dueAt, dueHasTime: !!(morning && hm), doneAt: openAtAt ? null : doneAtShown,
    });
  }

  // ② お客様への約束（【必ず】）
  for (const p of input.promises) {
    if (!p.conversation_id || isTestConversation(p.conversation_id)) { skip("test"); continue; }
    const created = t(p.created_at);
    if (!(created <= at)) continue;
    if (isWaitPromiseNotes(p.notes, at)) { skip("promise_wait"); continue; }
    const due = t(p.start_at);
    if (bizDayNo(due) > today) { skip("promise_future"); continue; }
    if (postApplyOrClosed(convById.get(p.conversation_id))) { skip("promise_post_apply"); continue; }
    // 済み: 履行の送信（カレンダーを閉じるのと同じ判定・カレンダーがまだ開いていても送信が立てば済み）・グループの✅
    let doneAt: string | null = earliest(promiseDoneAt(p, input.facts), markedAt(`promise:${p.id}`, input.marks, at));
    // #667 ①（STAFF_TODO_CLOSE_BY_SENT=on）: 物件ピックアップの約束は、約束の後にお客様へ物件を送った記録があれば済み（閉じ忘れ）
    if (!doneAt && closeBySent && p.event_type === "property_send") {
      const sentAfter = (input.propertySends ?? []).filter((d) => d.conversation_id === p.conversation_id && t(d.at) > created && t(d.at) <= at).sort((a, b) => t(a.at) - t(b.at))[0];
      if (sentAfter) doneAt = sentAfter.at;
    }
    // 閉じたのに履行の送信も✅も見つからない（画面で手で完了・別の判定）＝いつ済んだか分からないので出さない
    if (p.is_done && !doneAt) { skip("promise_closed_unknown"); continue; }
    if (doneAt && t(doneAt) > at && !p.is_done) doneAt = null;
    // もう要らない約束（申込に進んだ・お客様のご条件待ち・確かめるお部屋が無くなった）はやる事から外す
    if (!(doneAt && t(doneAt) <= at)) {
      const moot = promiseMootReason(p, input, at);
      if (moot) { skip(`promise_moot_${moot}`); continue; }
    }
    const doneMs = doneAt ? t(doneAt) : NaN;
    if (doneAt && doneMs <= at && doneMs < dayStart) continue; // 今日より前に済んだ
    if (!(doneAt && doneMs <= at) && today - bizDayNo(due) > TODO_MAX_AGE_DAYS) {
      skip("promise_stale");
      if (collectStale) { const cv = convById.get(p.conversation_id); const act = promiseAixActionOf(p.event_type); stale.push({ id: p.id, conversationId: p.conversation_id, header: customerHeader(cv?.customer_name ?? null, cv?.account ?? null), eventType: p.event_type, kindLabel: promiseAixLabelOf(p.notes) ?? (act ? aixButtonText(act) : "約束"), task: promiseTaskOf(p.notes), createdAt: p.created_at, dueAt: endOfBizDayIso(due), openDays: Math.max(0, Math.floor((at - created) / DAY)) }); }
      continue;
    }
    const isDoneNow = !!doneAt && doneMs <= at;
    const action = promiseAixActionOf(p.event_type);
    items.push({
      key: `promise:${p.id}`, conversationId: p.conversation_id, source: "promise", action, checkPattern: promiseCheckPatternOf(p.notes),
      kindLabel: promiseAixLabelOf(p.notes) ?? (action ? aixButtonText(action) : "約束"),
      task: `${promiseTaskOf(p.notes)}（お約束）`,
      originAt: p.created_at, dueAt: endOfBizDayIso(due), dueHasTime: false, doneAt: isDoneNow ? doneAt : null,
    });
  }

  // ③ 今日の内覧
  const todayYmd = jstYmdOf(at);
  for (const v of input.viewings) {
    if (!v.conversation_id || isTestConversation(v.conversation_id)) continue;
    if (v.scheduled_date !== todayYmd || /cancel/.test(v.status ?? "")) continue;
    const hm = (v.scheduled_time ?? "").match(/(\d{1,2}):(\d{2})/);
    const dueMs = hm ? jstStart + (+hm[1] * 60 + +hm[2]) * 60_000 : jstStart + DAY - 1;
    const doneAt = earliest(viewingDoneAt(v, dueMs, input, at), markedAt(`viewing:${v.id}`, input.marks, at));
    items.push({
      key: `viewing:${v.id}`, conversationId: v.conversation_id, source: "viewing", action: null, checkPattern: null, kindLabel: "内覧",
      task: `${hm ? `${hm[1]}:${hm[2]} ` : ""}${v.property_name ? `${v.property_name}の` : ""}ご案内（終わったら内覧の記録）`,
      originAt: new Date(jstStart).toISOString(), dueAt: new Date(dueMs).toISOString(), dueHasTime: !!hm, doneAt,
    });
  }

  // ④ まだ返していないお客様の発言（AIX 要対応が立っている会話は①が持つ）
  const lastByConv = new Map<string, TodoMessageRow[]>();
  for (const m of input.messages) {
    if (!(t(m.created_at) <= at)) continue;
    const arr = lastByConv.get(m.conversation_id) ?? []; arr.push(m); lastByConv.set(m.conversation_id, arr);
  }
  for (const [cid, msgs] of lastByConv) {
    if (isTestConversation(cid) || openAixConv.has(cid)) continue;
    const conv = convById.get(cid);
    if (!conv || postApplyOrClosed(conv)) continue;
    msgs.sort((a, b) => t(a.created_at) - t(b.created_at));
    const last = msgs[msgs.length - 1];
    if (last.sender !== "customer") continue;
    // 続けて送られた発言のまとまり（最後のこちらの発言の後）
    let i = msgs.length - 1; while (i > 0 && msgs[i - 1].sender === "customer") i--;
    const turn = msgs.slice(i);
    const first = t(turn[0].created_at), lastMs = t(last.created_at);
    if (at - lastMs < UNANSWERED_MIN_MS || at - first > UNANSWERED_MAX_MS) { skip("unanswered_window"); continue; }
    if (turn.every((m) => isCloserOnly(m.text))) { skip("unanswered_closer"); continue; }
    const key = `reply:${cid}:${turn[0].created_at}`;
    const marked = markedAt(key, input.marks, at);
    if (marked && t(marked) < dayStart) continue;
    items.push({
      key, conversationId: cid, source: "unanswered", action: null, checkPattern: null, kindLabel: "返信",
      task: `${jstMDHm(turn[0].created_at)} のご連絡に返信する`,
      originAt: turn[0].created_at, dueAt: endOfBizDayIso(first), dueHasTime: false, doneAt: marked,
    });
  }

  // ④-2 2026-11-28 作業員A（#805 の続き・統括役の決め・STAFF_TODO_SILENT_FOLLOWUP=on の時だけ・既定 off）: こちらの連絡の後、お客様の返事が1日止まっている会話の追いの候補。
  //   120日の数え（scripts/audit-followup-timing.ts・前の通が約束でない本当の追い）: 1〜2日の追いで 72時間以内に戻った 45/59（76%）・3〜4日 22/34（65%）・5〜7日 9/19（47%）＝早いほど戻る。
  //   読みは今の 49時間の窓のまま（足さない）＝24〜48時間の止まりだけ。AIX 要対応・お約束の行がある会話・前のこちらの通が約束（約束を果たすのはお約束の行の仕事）は作らない。
  //   決めるのはスタッフ・自動では送らない・人だけが知る事（確認の結果・金額）は書かない
  // 2026-11-29 作業員A（#870）: 会話ごとに段を読む（pct の段で会話 id で分かれる・off と all は今と同じ）。名簿が off の時は会話を回さない
  const silentOnFor = (cid: string) => runWithSwitchStage({ conversationId: cid, overrides: [...(input.stageOverrides ?? [])], loadedAt: 0, fellBack: false }, () => silentFollowupOn());
  if (silentFollowupOn() || (input.stageOverrides ?? []).some((o) => o.switch_name === "STAFF_TODO_SILENT_FOLLOWUP") || /^pct:/i.test(String(process.env.STAFF_TODO_SILENT_FOLLOWUP_STAGE ?? ""))) {
    const busy = new Set(items.filter((x) => x.source === "aix_item" || x.source === "promise").map((x) => x.conversationId));
    for (const [cid, msgs] of lastByConv) {
      if (isTestConversation(cid) || openAixConv.has(cid) || busy.has(cid)) continue;
      if (!silentOnFor(cid)) continue;
      const conv = convById.get(cid);
      if (!conv || postApplyOrClosed(conv)) continue;
      msgs.sort((a, b) => t(a.created_at) - t(b.created_at));
      const last = msgs[msgs.length - 1];
      if (last.sender === "customer") continue;
      const gap = at - t(last.created_at);
      if (!(gap >= SILENT_FOLLOWUP_MIN_MS && gap < SILENT_FOLLOWUP_MAX_MS)) continue;
      if (!msgs.some((m) => m.sender === "customer")) { skip("silent_no_customer_in_window"); continue; } // 窓の中にお客様の通が無い会話（ずっと前から止まっている）は数えない
      if (SILENT_PROMISE_BEFORE_RE.test(last.text ?? "")) { skip("silent_after_promise"); continue; }
      const key = `silent:${cid}:${last.created_at}`;
      const marked = markedAt(key, input.marks, at);
      if (marked && t(marked) < dayStart) continue;
      items.push({
        key, conversationId: cid, source: "silent_followup", action: null, checkPattern: null, kindLabel: "追い",
        task: `${jstMDHm(last.created_at)} のこちらの連絡から返事が1日ありません。新着の物件か内覧のご案内で一言お送りする（送るかはスタッフが決める）`,
        originAt: last.created_at, dueAt: endOfBizDayIso(at), dueHasTime: false, doneAt: marked,
      });
    }
  }

  // ④-3 2026-12-08 作業員A（案 B・統括役の決め・WORKPLACE_AREA_CUE＝読み手が conditionCues を入れた時だけ・既定 off）: 「職場が〇〇」「〇〇寄り」「〇〇線も視野」から
  //   作った条件の変更の案を1会話1行で出す（far-move-in-todo と同じく読み手の手前で決める）。登録の条件は書き換えない＝確かめて直すのはスタッフ
  if (input.conditionCues?.length) {
    const seen = new Set<string>();
    for (const c of [...input.conditionCues].sort((a, b) => t(b.message_at) - t(a.message_at))) {
      const cid = c.conversation_id;
      if (seen.has(cid) || isTestConversation(cid)) continue;
      const conv = convById.get(cid);
      if (conv && postApplyOrClosed(conv)) { skip("condition_cue_post_apply"); continue; }
      seen.add(cid);
      const key = `cue:${cid}:${c.message_at}`;
      const marked = markedAt(key, input.marks, at);
      if (marked && t(marked) < dayStart) continue;
      items.push({
        key, conversationId: cid, source: "condition_cue", action: null, checkPattern: null, kindLabel: "条件の確認",
        task: `${c.line}（お客様「${c.evidence.slice(0, 40)}」）・合っていれば条件の欄を直す`,
        originAt: c.message_at, dueAt: endOfBizDayIso(at), dueHasTime: false, doneAt: marked,
      });
    }
  }

  // ⑤ 🌟ターゲットの毎日の「新着の物件確認」（2026-10-21 竹内さんの決定 268a904a）: 申込になるまで毎日。
  //   ✅＝その営業日に物件を実際に送った（AIX 物件ピックアップした／物件オススメ・sent_facts の物件送付）／☑＝グループの「☑3」「〇〇さん なし」（確かめたが物件が無い）
  //   同じお客様に物件を送る AIX 要対応・約束が開いている時は、その行が同じ仕事なので作らない
  const targetBy = new Map((input.targets ?? []).map((x) => [x.conversationId, x]));
  for (const tg of input.targets ?? []) {
    const cid = tg.conversationId;
    if (isTestConversation(cid)) continue;
    const conv = convById.get(cid);
    if (conv && !conv.parallelSecond && ((conv.is_post_apply && !conv.reapply) || DRAFT_SKIP_STATUSES.has((conv.status ?? "").trim()) || conv.status === "closed_lost" || conv.status === "applying")) { skip("target_post_apply"); continue; }
    const key = newArrivalKey(cid, at);
    const delivered = (input.deliveries ?? []).filter((d) => d.conversation_id === cid && t(d.at) >= dayStart && t(d.at) <= at).sort((a, b) => t(a.at) - t(b.at))[0]?.at ?? null;
    const mk = markOf(key, input.marks, at);
    if (!delivered && items.some((i) => i.conversationId === cid && !i.doneAt && i.action && PROPERTY_SEND_ACTIONS.has(i.action))) { skip("target_covered_by_send"); continue; }
    const doneAt = earliest(delivered, mk?.marked_at);
    items.push({
      key, conversationId: cid, source: "target_new_arrival", action: "property_send", checkPattern: null, kindLabel: NEW_ARRIVAL_KIND_LABEL,
      task: "新着の物件を確認して送る（無ければ☑）",
      originAt: new Date(dayStart).toISOString(), dueAt: endOfBizDayIso(at), dueHasTime: false, doneAt,
      ...(doneAt && !delivered && mk?.via === TODO_MARK_VIA_NONE ? { doneVia: "none" as const } : {}),
    });
    if (tg.other) skip("other_daily");
  }

  // 重なり: 同じ会話・同じ AIX の要対応と約束は1行に（約束の言葉＝中身が具体・経過は古い方から）
  const merged: TodoItem[] = [];
  for (const it of items.sort((a, b) => (a.source === "promise" ? -1 : 0) - (b.source === "promise" ? -1 : 0))) {
    const same = it.action && it.source !== "target_new_arrival" ? merged.find((m) => m.source !== "target_new_arrival" && m.conversationId === it.conversationId && m.action === it.action && !!m.doneAt === !!it.doneAt
      && (it.action !== "property_check_result" || !m.checkPattern || !it.checkPattern || m.checkPattern === it.checkPattern)) : undefined;
    if (!same) { merged.push({ ...it }); continue; }
    if (t(it.originAt) < t(same.originAt)) same.originAt = it.originAt;
    if (t(it.dueAt) < t(same.dueAt)) { same.dueAt = it.dueAt; same.dueHasTime = it.dueHasTime; }
    if (it.source === "aix_item" && it.checkPattern && !same.checkPattern) { same.checkPattern = it.checkPattern; same.kindLabel = it.kindLabel; }
    skip("merged");
  }

  // ☑（確かめたが物件が無い）の印: その行を済ませたのがグループの「☑3」「〇〇さん なし」の時
  for (const it of merged) {
    if (!it.doneAt || it.doneVia) continue;
    const mk = markOf(it.key, input.marks, at);
    if (mk?.via === TODO_MARK_VIA_NONE && mk.marked_at === it.doneAt) it.doneVia = "none";
  }

  // 2026-10-28 入居の時期が先（TODO_FAR_MOVE_IN・読み手が moveInTurns を入れた時だけ）: 連絡の日がまだ先のお客様の物件を送る行は
  //   「⏳〇月〇日に連絡（〇〇入居）・それまで物件は探さない」の待ちの行に（1会話1行・番号を振らない・残りに数えない）
  if (input.moveInTurns) {
    const turnsBy = new Map<string, MoveInTurn[]>();
    for (const m of input.moveInTurns) { const a = turnsBy.get(m.conversation_id) ?? []; a.push(m); turnsBy.set(m.conversation_id, a); }
    const waitingConv = new Set<string>();
    for (let i = merged.length - 1; i >= 0; i--) {
      const it = merged[i];
      if (it.doneAt || !it.action || !PROPERTY_SEND_ACTIONS.has(it.action)) continue;
      const turns = turnsBy.get(it.conversationId);
      const plan = turns ? farMoveInOfTurns(turns, at) : null;
      if (!plan) continue;
      skip("far_move_in_wait");
      if (waitingConv.has(it.conversationId)) { merged.splice(i, 1); continue; }
      waitingConv.add(it.conversationId);
      it.waiting = { untilYmd: contactYmdOf(plan), text: farMoveInWaitText(plan) };
    }
  }

  // 的確な指示（2026-10-21 竹内さんの決定 c0a91198）: ボタン→ピッカー→何を入れる／確かめる。分からない時は今までの文のまま
  const everSent = input.everSent ? new Set(input.everSent) : null;
  const formatV2 = staffTodoFormatV2On(); // 2026-11-24 作業員A（竹内さん 11/24・既定 off）
  for (const it of merged) {
    if (formatV2 && !it.action && !it.waiting) it.v2 = v2TaskLine({ action: null, checkPattern: null, source: it.source, task: it.task, kindLabel: it.kindLabel });
    if (!it.action || it.waiting) continue;
    const ins = todoInstruction({
      action: it.action, checkPattern: it.checkPattern, source: it.source, taskText: it.task,
      everSent: everSent ? everSent.has(it.conversationId) : null,
      conditions: conditionShort(input.conditions?.[it.conversationId]),
    });
    if (ins) it.instruction = ins;
    if (formatV2) it.v2 = v2TaskLine({ action: it.action, checkPattern: it.checkPattern, source: it.source, task: it.task, kindLabel: it.kindLabel, conditions: conditionShort(input.conditions?.[it.conversationId]), everSent: everSent ? everSent.has(it.conversationId) : null });
  }
  if (input.nextActions) for (const it of merged) { const na = input.nextActions[it.conversationId]; if (na) it.nextAction = na; }

  // お客様ごと
  const byConv = new Map<string, TodoItem[]>();
  for (const it of merged) { const a = byConv.get(it.conversationId) ?? []; a.push(it); byConv.set(it.conversationId, a); }
  const customers: TodoCustomer[] = [];
  const created = (cid: string) => t(convById.get(cid)?.created_at);
  for (const [cid, its] of byConv) {
    const conv = convById.get(cid);
    const tg = targetBy.get(cid);
    const name = conv?.customer_name ?? tg?.name ?? input.aixItems.find((r) => r.conversation_id === cid)?.customer_name ?? input.promises.find((p) => p.conversation_id === cid)?.customer_name ?? null;
    its.sort((a, b) => compareItems(a, b, at, conv?.status ?? null));
    // 並び（2026-10-21 竹内さんの決定 268a904a・cb760598・1214dc48）: 組 → 点。材料が無い物は行と状態から数える
    const open = its.filter((i) => !i.doneAt && !i.waiting);
    const openTasks = open.filter((i) => i.source !== "target_new_arrival");
    const sig0 = input.signals?.[cid] ?? {};
    const newInquiry = sig0.newInquiry ?? (everSent ? !everSent.has(cid) && Number.isFinite(created(cid)) && at - created(cid) <= NEW_INQUIRY_DAYS * DAY : false);
    const sig: TodoPrioritySignal = {
      tier: sig0.tier ?? tg?.tier ?? null, reapply: sig0.reapply ?? !!conv?.reapply, newInquiry,
      // 新着確認の行（物件を送る AIX）は地図の近さに数えない（やる事の AIX と状態だけ）
      routeIndex: sig0.routeIndex ?? Math.max(-1, ...its.filter((i) => i.source !== "target_new_arrival").map((i) => routeRank(i.action, conv?.status ?? null))),
      lastCustomerAt: sig0.lastCustomerAt ?? tg?.lastCustomerAt ?? null, goodReactions: sig0.goodReactions, profitYen: sig0.profitYen ?? null,
      otherDaily: !!tg?.other,
    };
    const facts = {
      hasOpenTask: openTasks.length > 0, hasOpenNewArrival: open.length > openTasks.length,
      maxOverdueDays: openTasks.reduce((m, i) => Math.max(m, overdueDays(i, at)), 0),
      maxElapsedDays: openTasks.reduce((m, i) => Math.max(m, elapsedDays(i, at)), 0),
      firstOriginMs: its.reduce((m, i) => Math.min(m, t(i.originAt)), Infinity),
    };
    const group = todoGroupOf(sig, facts);
    const sc = todoScore(sig, facts, at);
    const isTarget = !!sig.tier;
    customers.push({
      conversationId: cid, name: (name ?? "").trim() || "お客様",
      accountLabel: `${isTarget ? "🌟" : ""}${customerHeader(name, conv?.account ?? tg?.account ?? null)}${conv?.reapply ? REAPPLY_HEADER_MARK : ""}`,
      status: conv?.status ?? null, items: its, ...(conv?.reapply ? { reapply: true } : {}),
      group, score: sc.score, why: sc.why, target: sig.tier ?? null,
      ...(formatV2 ? { maxOverdueDays: facts.maxOverdueDays } : {}),
    });
  }
  const keyed = customers.map((c) => ({
    c, conversationId: c.conversationId, group: c.group ?? 3, score: c.score ?? 0,
    done: !c.items.some((i) => !i.doneAt && !i.waiting), firstOriginMs: c.items.reduce((m, i) => Math.min(m, t(i.originAt)), Infinity),
  }));
  keyed.sort(compareTodoPriority);
  const ordered = applyConductor(keyed, opts.conductor).map((k) => k.c);
  const openCount = merged.filter((i) => !i.doneAt && !i.waiting).length;
  const waitingCount = merged.filter((i) => !i.doneAt && i.waiting).length;
  return {
    atMs: at, customers: ordered, openCount, doneCount: merged.length - openCount - waitingCount, skipped,
    ...(collectStale ? { stalePromises: stale.sort((a, b) => b.openDays - a.openDays) } : {}),
    ...(input.targets?.some((x) => !x.other) ? { targetsMerged: true, screening: [...(input.screening ?? [])] } : {}),
  };
}
/**
 * 新規の問い合わせ（物件をまだ一度も送っていない・会話を作って何日以内）。
 *   2026-10-21 確かめる人: 14日だと「13日放置・期限過ぎ」のターゲットでない人まで②（新規）に上がるので7日（ターゲットの「新規」は3日・brain-attention.TARGET_NEW_DAYS）
 */
export const NEW_INQUIRY_DAYS = 7;

/** 期限を過ぎた日数（その日の終わりが期限の物は翌日から 1） */
export function overdueDays(it: Pick<TodoItem, "dueAt">, atMs: number): number {
  return Math.max(0, bizDayNo(atMs) - bizDayNo(t(it.dueAt)));
}
/** 仕事が立ってからの経過日数（JST の日付で数える・今日立った物は 0） */
export function elapsedDays(it: Pick<TodoItem, "originAt">, atMs: number): number {
  return Math.max(0, bizDayNo(atMs) - bizDayNo(t(it.originAt)));
}
function compareItems(a: TodoItem, b: TodoItem, at: number, status: string | null): number {
  if (!!a.doneAt !== !!b.doneAt) return a.doneAt ? 1 : -1;
  if (a.doneAt && b.doneAt) return t(a.doneAt) - t(b.doneAt);
  // ターゲットの毎日の新着確認はそのお客様の他のやる事の後
  const na = a.source === "target_new_arrival" ? 1 : 0, nb = b.source === "target_new_arrival" ? 1 : 0;
  if (na !== nb) return na - nb;
  return overdueDays(b, at) - overdueDays(a, at)
    || t(a.dueAt) - t(b.dueAt)
    || elapsedDays(b, at) - elapsedDays(a, at)
    || routeRank(b.action, status) - routeRank(a.action, status);
}
// お客様の並びは staff-todo-priority.ts（組 → 点 → 決まった順）。旧の決まった順（期限超過→申込歴あり→経過→地図）は点の中に入った

// ─── LINE の文 ─────────────────────────────────────────────────────────
function dueLabel(it: TodoItem, atMs: number): string {
  const od = overdueDays(it, atMs);
  const due = new Date(t(it.dueAt) + JST_OFFSET_MS);
  const md = it.dueHasTime ? `${due.getUTCMonth() + 1}/${due.getUTCDate()}` : bizMd(t(it.dueAt)); // 期限が日の物は営業日の日付
  if (od > 0) return `期限 ${md} 過ぎ`;
  if (it.dueHasTime) return `期限 ${String(due.getUTCHours())}:${String(due.getUTCMinutes()).padStart(2, "0")}まで`;
  return "期限 今日中";
}
/** 残りの行の番号（グループで「✅3」と返すための番号・①〜㊿、51 からは (51)） */
export function todoNumberMark(n: number): string {
  if (n >= 1 && n <= 20) return String.fromCodePoint(0x2460 + n - 1);
  if (n >= 21 && n <= 35) return String.fromCodePoint(0x3251 + n - 21);
  if (n >= 36 && n <= 50) return String.fromCodePoint(0x32b1 + n - 36);
  return `(${n})`;
}
/** 残りの行に上から番号を振る（文と、グループの✅を読む控え（スナップショット）で同じ番号） */
export function numberTodoItems(list: TodoList): Array<{ n: number; item: TodoItem; customer: TodoCustomer }> {
  const out: Array<{ n: number; item: TodoItem; customer: TodoCustomer }> = [];
  for (const c of list.customers) for (const i of c.items) if (!i.doneAt && !i.waiting) out.push({ n: out.length + 1, item: i, customer: c });
  return out;
}
/**
 * 1行: ①AIX【種類】：やる事（期限）（●日）／済みは ✅AIX【種類】：やる事。
 * 経過が0日（今日立った）の物は（0日）を書かない（2026-10-21 竹内さん G5「０にちいれない」）
 */
export function renderTodoItem(it: TodoItem, atMs: number, n?: number, twoLine = false): string {
  if (it.doneAt) {
    if (it.doneVia === "none") return `☑${it.kindLabel}：確認済み・物件なし`;
    if (it.source === "target_new_arrival") return `✅${it.kindLabel}：物件をお送りした`;
    return `✅${it.kindLabel}：${it.task}`;
  }
  if (it.waiting) return `⏳${it.waiting.text}`;
  const d = elapsedDays(it, atMs);
  // 2026-10-28 TODO_TWO_LINE: 1行目＝タイトル（期限）（経過）・2行目＝次にする事（決まった形の指示 → 要約の次にする事 → やる事）
  if (twoLine) return `${n ? todoNumberMark(n) : "・"}${todoItemTitle(it)}（${dueLabel(it, atMs)}）${d > 0 ? `（${d}日）` : ""}\n　→ ${todoItemNextStep(it, it.nextAction)}`;
  const body = it.instruction ?? `${it.kindLabel}：${it.task}`;
  return `${n ? todoNumberMark(n) : "・"}${body}（${dueLabel(it, atMs)}）${d > 0 ? `（${d}日）` : ""}`;
}
/** ターゲットの新着確認だけのお客様の1行（長すぎる時の詰めた形）: ⑳🌟名前さん（スモラ）新着確認〔条件〕／✅・☑ */
export function renderCompactNewArrival(c: TodoCustomer, atMs: number, nums: ReadonlyMap<string, number>, tight = false): string {
  const it = c.items.find((i) => i.source === "target_new_arrival") ?? c.items[0];
  if (it.waiting) return `・${c.accountLabel} ⏳${it.waiting.text}`;
  if (it.doneAt) return `${it.doneVia === "none" ? "☑" : "✅"}${c.accountLabel} ${it.doneVia === "none" ? "物件なし" : "お送りした"}`;
  const n = nums.get(it.key);
  const cond = tight ? null : it.instruction?.match(/条件（([^）]*)）/)?.[1];
  return `${n ? todoNumberMark(n) : "・"}${c.accountLabel} 新着確認${cond ? `〔${cond}〕` : ""}${c.why && !tight ? ` ▶${c.why}` : ""}`;
}
/** 詰めた④⑤の見出しの下のやり方（1回だけ） */
export const COMPACT_DAILY_HOWTO = "（AIX【物件ピックアップした】→新着まとめ でご条件の新着を確認して送る・無ければ☑）";
/** LINE の1通の上限（5000字）より少し短く */
export const TODO_LIST_MAX_CHARS = 4900;
/** 一覧の重複防止（1時間ごとの便は通し、手動実行・再試行の連投は止める） */
export const STAFF_TODO_COOLDOWN_MS = 50 * 60_000;
/** 朝の時間割を入れる便（ターゲットの投稿と同じ・JST 10 時台＝10:30 の便） */
const SCHEDULE_HOUR_JST = 10;
/**
 * その日の最初の便（10:30）の一番上の掛け声（2026-10-21 竹内さん「オススメでおねがい」）。
 *   旧 daily-brief の朝の便の締めの言葉と同じ文（app/api/cron/daily-brief/route.ts）
 */
export const MORNING_CALL_LINE = "全員に物件出して返信して！！それがしょーへいの今日の全仕事！！";
/**
 * その日（JST の暦の日）の最初に送る便か。前の便の控え（送れた便だけ残る）に今日の分が無ければ最初＝10:30 が送れず 11:30 になった日もそこで1回出す。
 *   10:30 の再試行・手動は控えが今日の分を持つので2回出ない。控えが無い（読めない）時は JST 10 時台の便だけ（毎便に出さない）
 */
export function isFirstPostOfDay(atMs: number, snapshots?: ReadonlyArray<TodoSnapshot>): boolean {
  if (!snapshots?.length) return new Date(atMs + JST_OFFSET_MS).getUTCHours() === SCHEDULE_HOUR_JST;
  const day = jstDayStartMs(atMs);
  return !snapshots.some((s) => { const ms = Date.parse(s.sentAt); return Number.isFinite(ms) && ms <= atMs && jstDayStartMs(ms) === day; });
}
/** 次の便に回した④⑤の人数の1行 */
export function carriedLine(group: 4 | 5, n: number): string {
  return `（${TODO_GROUP_LABEL[group]}）の残り ${n}人は次の便で`;
}

/** 1便の中身（出す一覧＝番号はこの一覧だけで振る・控えもこれで作る） */
export type TodoPost = {
  /** この便に出す一覧（次の便に回した④⑤のお客様と、回した時の済みの④⑤は除いてある） */
  list: TodoList;
  text: string | null;
  /** 次の便に回した人数（④・⑤） */
  carried: { 4: number; 5: number };
};
type RenderMode = { compact: 0 | 1 | 2; carried?: { 4: number; 5: number }; morning?: boolean; twoLine?: boolean };

/**
 * 1便を組む（2026-10-21 竹内さん「オススメでおねがい」）。
 *   収まる時は今まで通り（詰めない → ④⑤を1人1行・条件つき）。それでも長い時は条件を外さず（スタッフが「何も考えず」動けるように）、
 *   ④⑤の新着確認を入るだけ出して残りは次の便に回す。回す順は「今日の前の便で出ていない人が先 → 出たのが古い人が先」、同じなら並びの点の順。
 *   今日もう✅・☑の人は回す組から外す（出さない）。出た人は控え（snapshots）の新着確認の行の鍵で分かる（鍵に日付が入るので今日の分だけ当たる）
 */
export function composeStaffTodoPost(list: TodoList, opts: { snapshots?: ReadonlyArray<TodoSnapshot>; compact?: boolean } = {}): TodoPost {
  const none = { 4: 0, 5: 0 };
  if (list.customers.length === 0 && !(list.screening?.length)) return { list, text: null, carried: none };
  const morning = isFirstPostOfDay(list.atMs, opts.snapshots);
  if (!opts.compact) {
    const full = renderList(list, { compact: 0, morning });
    if (full.length <= TODO_LIST_MAX_CHARS) return { list, text: full, carried: none };
  }
  const compact = renderList(list, { compact: 1, morning });
  if (compact.length <= TODO_LIST_MAX_CHARS) return { list, text: compact, carried: none };

  // 回す: ④⑤の新着確認だけのお客様（済みは外す）を、出ていない順に並べて入るだけ
  const isDaily = (c: TodoCustomer) => c.group === 4 || c.group === 5;
  const isDone = (c: TodoCustomer) => !c.items.some((i) => !i.doneAt);
  const pool = rotationOrder(list.customers.filter((c) => isDaily(c) && !isDone(c)), opts.snapshots ?? [], list.atMs);
  const build = (k: number): TodoPost => {
    const chosen = new Set(pool.slice(0, k).map((c) => c.conversationId));
    const carried = { 4: 0, 5: 0 };
    for (const c of pool.slice(k)) carried[c.group as 4 | 5]++;
    const shown: TodoList = { ...list, customers: list.customers.filter((c) => !isDaily(c) || chosen.has(c.conversationId)) };
    return { list: shown, text: renderList(shown, { compact: 1, carried, morning }), carried };
  };
  // 行の長さはほぼ足し算なので二分で入る人数を探す（0人でも長い時はそのまま返す＝送る側が後ろを切る）
  let lo = 0, hi = pool.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((build(mid).text ?? "").length <= TODO_LIST_MAX_CHARS) lo = mid; else hi = mid - 1;
  }
  return build(lo);
}
/**
 * 回す順: 今日の控えに新着確認の行が無い人（まだ出ていない）が先 → 最後に出たのが古い人 → 同じなら今の並び（点の順）。
 *   今より後の控え・別の日の鍵は数えない
 */
export function rotationOrder(pool: ReadonlyArray<TodoCustomer>, snapshots: ReadonlyArray<TodoSnapshot>, atMs: number): TodoCustomer[] {
  const lastShown = new Map<string, number>();
  for (const s of snapshots) {
    const sMs = Date.parse(s.sentAt);
    if (!Number.isFinite(sMs) || sMs > atMs) continue;
    for (const it of s.items) {
      if (!it.key.startsWith("newarrival:")) continue;
      if (sMs > (lastShown.get(it.key) ?? -Infinity)) lastShown.set(it.key, sMs);
    }
  }
  const shownAt = (c: TodoCustomer) => lastShown.get(newArrivalKey(c.conversationId, atMs)) ?? -Infinity;
  return pool.map((c, i) => ({ c, i, s: shownAt(c) })).sort((a, b) => a.s - b.s || a.i - b.i).map((x) => x.c);
}
/**
 * グループに出す文（やる事が1つも無ければ null＝送らない）。
 *   組の見出し（①〜④）・お客様の見出しに「▶なぜ上か」・ターゲットに🌟。ターゲットをまとめた時は【審査中】の1行と朝の便の時間割。
 *   長すぎる（TODO_LIST_MAX_CHARS 超え）時は ④ターゲットの新着確認だけのお客様を1人1行に詰め、それでも長い時は入るだけ出して残りを次の便に回す
 *   （回す順に前の便の控えを使う時は composeStaffTodoPost。番号と控えは返った list で振ること）
 */
// ─── 2026-11-24 作業員A（竹内さん 11/24「読みやすく・何をすべきか・状況を分かりやすく」・STAFF_TODO_FORMAT_V2・既定 off）──
const ROUTE_NAMES = { node: (id: string) => (ROUTE_NODES as Record<string, { name: string }>)[id]?.name ?? null, branch: (id: string) => (ROUTE_BRANCHES as Record<string, { name: string }>)[id]?.name ?? null };
/** 1人分（見出し ▶急ぐ理由・今の状況の1行・今日やる事を1行ずつ）。番号・済みの印は今と同じ */
export function renderCustomerV2(c: TodoCustomer, atMs: number, nums: ReadonlyMap<string, number>): string[] {
  const hasOpen = c.items.some((i) => !i.doneAt && !i.waiting);
  const out = [v2Header(c.accountLabel, { maxOverdueDays: c.maxOverdueDays ?? 0, why: c.why, hasOpen })];
  // 状況・次の一手は統括ブレインの判断から（リストの側で作らない・古い時は印だけ）
  // 2026-11-24 統括役の直し②: 統括の次の手がやる事と合う時は出さない。食い違う時だけ「⚠統括は別の手」を①②より上に（スタッフが迷わないように）
  if (hasOpen) {
    const cv = c.conductor ?? null;
    const mismatch = !!cv && todoVsConductor(c.items.filter((i) => !i.doneAt && !i.waiting).map((i) => ({ action: i.action, checkPattern: i.checkPattern })), cv) === "mismatch";
    const nx = mismatch ? nextStepShort(cv!.nextSteps[0]) : null;
    // 食い違うのに何を確かめるか読めない時は ⚠ の行を出さず、状況の行に印だけ（2026-11-24 統括役の直し）
    out.push(`　${conductorSituationLine(cv, atMs, ROUTE_NAMES)}${mismatch && !nx ? "・統括の手は読めない" : ""}`);
    if (nx) out.push(`⚠統括は別の手: ${nx}`);
  }
  for (const i of c.items) {
    if (i.doneAt || i.waiting) { out.push(renderTodoItem(i, atMs)); continue; }
    const n = nums.get(i.key);
    out.push(`${n ? todoNumberMark(n) : "・"}${i.v2 ?? i.instruction ?? `${i.kindLabel}：${i.task}`}${v2DueSuffix({ dueHasTime: i.dueHasTime, dueAt: i.dueAt, done: false })}`);
  }
  return out;
}
/** #667 ② 古い約束の段（純関数）。上限を超えた分は件数だけ */
export function oldPromisesLines(st: ReadonlyArray<StalePromise>, max = OLD_PROMISES_MAX): string[] {
  if (!st.length) return [];
  const shown = st.slice(0, max);
  return ["", `【古い約束（期日から2週間を過ぎて開いたまま・${st.length}件）】`, ...shown.map((x) => `・${x.header} ${x.task}（${x.openDays}日）`),
    ...(st.length > max ? [`ほか ${st.length - max}件`] : []), "済んでいる・もう要らない約束は、カレンダーの予定を完了にしてください（この段は番号の✅の外です）"];
}
/** #667: 外した約束だけを数える（数えの道具・audit-todo-stale-promises） */
export function stalePromisesOf(input: TodoInput): StalePromise[] { return buildStaffTodoList(input, { collectStale: true }).stalePromises ?? []; }
export function renderStaffTodoList(list: TodoList, opts: { compact?: boolean } = {}): string | null {
  return composeStaffTodoPost(list, opts).text;
}
/**
 * compact: 0=詰めない／1=④⑤を1人1行（条件・理由つき）／2=④⑤を1人1行（名前と番号だけ・今は使わない＝条件は外さず次の便に回す）。
 * carried: 次の便に回した人数（その組の最後に「④の残り N人は次の便で」）。その日の最初の便（10:30）は一番上に朝の掛け声
 */
function renderList(list: TodoList, mode: RenderMode): string {
  const { compact, carried, morning } = mode;
  const twoLine = mode.twoLine ?? todoTwoLineEnabled();
  const nums = new Map(numberTodoItems(list).map((x) => [x.item.key, x.n]));
  const out = [
    ...(morning ? [MORNING_CALL_LINE] : []),
    `【やることリスト】${jstMDHm(list.atMs)}`,
  ];
  const hasDaily = list.customers.some((c) => c.items.some((i) => i.source === "target_new_arrival"));
  const showGroups = !!list.targetsMerged || hasDaily;
  const carriedDone = new Set<number>();
  const flushCarried = (g: number | null) => {
    if (!carried || (g !== 4 && g !== 5) || carriedDone.has(g) || !carried[g]) return;
    out.push(carriedLine(g, carried[g]));
    carriedDone.add(g);
  };
  let lastGroup: number | null = null;
  for (const c of list.customers) {
    if (showGroups && c.group && c.group !== lastGroup) {
      flushCarried(lastGroup);
      out.push("", `━ ${TODO_GROUP_LABEL[c.group]} ━`);
      // 詰めた形の④⑤は1人1行なので、やり方を見出しの下に1回だけ書く
      if (compact && (c.group === 4 || c.group === 5)) out.push(COMPACT_DAILY_HOWTO);
      lastGroup = c.group;
    }
    if (compact && (c.group === 4 || c.group === 5)) { out.push(renderCompactNewArrival(c, list.atMs, nums, compact === 2)); continue; }
    if (staffTodoFormatV2On()) { out.push("", ...renderCustomerV2(c, list.atMs, nums)); continue; } // 2026-11-24 作業員A（竹内さん 11/24・既定 off）
    const head = `${c.accountLabel}${c.why && c.items.some((i) => !i.doneAt) ? ` ▶${c.why}` : ""}`;
    out.push("", head, ...c.items.map((i) => renderTodoItem(i, list.atMs, nums.get(i.key), twoLine)));
  }
  flushCarried(lastGroup);
  // 組ごと次の便に回した時（見出しが出なかった組）も1行
  if (carried && (carried[4] && !carriedDone.has(4) || carried[5] && !carriedDone.has(5))) {
    out.push("");
    flushCarried(4);
    flushCarried(5);
  }
  if (list.targetsMerged) {
    out.push("", `【審査中】${list.screening?.length ? list.screening.join("、") : "（なし）"}`);
    const hour = new Date(list.atMs + JST_OFFSET_MS).getUTCHours();
    if (hour === SCHEDULE_HOUR_JST) out.push("", "【時間割】", ...TARGET_SCHEDULE_LINES.filter((l) => l.trim()));
  }
  // #667 ②（STAFF_TODO_OLD_PROMISES=on）: 14営業日を過ぎて外した未履行の約束を末尾にまとめて（古い順・上限 OLD_PROMISES_MAX）
  if (todoOldPromisesOn() && list.stalePromises?.length) out.push(...oldPromisesLines(list.stalePromises));
  if (list.promiseReminders?.length) out.push(...list.promiseReminders); // 2026-11-30 作業員L（#664 ⑤・既定 off＝読み手が入れない）
  out.push("", list.openCount === 0 ? "🎉 全部✅！" : `残り ${list.openCount}件／済み ${list.doneCount}件（✅=済み・☑=確認済み物件なし・（●日）=経過日数）`);
  if (list.openCount > 0) {
    out.push("済んだら「✅3」「✅3 5」や「〇〇さん 完了」とこのグループに返すと✅になります（LINE で送った物は自動で✅）");
    if (hasDaily) out.push("新着を確かめて物件が無かった時は「☑3」か「〇〇さん なし」で☑になります");
  }
  return out.join("\n");
}

// ─── 【その他 本日のリスト】から⑤その他の新着確認へ（announce-sonota と同じ選び方・純関数）─────────────
export type OtherConvRow = { id: string; customer_name: string | null; property_customer_id: string | null; account?: string | null };
export type OtherPcRow = { id: string; customer_name?: string | null; last_property_sent_at: string | null; property_viewed_at: string | null };
/**
 * announce-sonota の「その他」（ターゲットでない・申込前・物件出しの顧客あり）のうち今日出す人を、同じ並び（☑確認済み追跡中 → ・未送信 → ✅再送時期・
 * 同じ印の中は最後に送ったのが古い順）で上から max 人。7日以内に送って確認もされていない人は出さない（その投稿と同じ）
 */
export function pickOtherDaily(convs: ReadonlyArray<OtherConvRow>, pcs: ReadonlyArray<OtherPcRow>, targetIds: ReadonlySet<string>, nowMs: number, max = TODO_OTHER_DAILY_MAX): { rows: TodoTargetRow[]; total: number } {
  const pcBy = new Map(pcs.map((p) => [p.id, p]));
  const seven = nowMs - 7 * DAY;
  const rank = (p: OtherPcRow) => (p.property_viewed_at ? 0 : !p.last_property_sent_at ? 1 : 2);
  const cand = convs.filter((c) => !targetIds.has(c.id) && !isTestConversation(c.id) && c.property_customer_id && pcBy.has(c.property_customer_id))
    .map((c) => ({ c, p: pcBy.get(c.property_customer_id!)! }))
    .filter(({ p }) => !(p.last_property_sent_at && t(p.last_property_sent_at) > seven) || !!p.property_viewed_at)
    .sort((a, b) => rank(a.p) - rank(b.p) || (t(a.p.last_property_sent_at) || 0) - (t(b.p.last_property_sent_at) || 0) || (a.c.id < b.c.id ? -1 : 1));
  return {
    total: cand.length,
    rows: cand.slice(0, max).map(({ c, p }) => ({ conversationId: c.id, tier: null, name: c.customer_name ?? p.customer_name ?? null, account: c.account ?? null, other: true })),
  };
}
