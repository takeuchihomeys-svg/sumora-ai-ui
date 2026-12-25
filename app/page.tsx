"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { staffDeviceHeader } from "./lib/staff-device";
import AixModal, { type AixActionType } from "./components/AixModal";
import AixManualModal from "./components/AixManualModal";
// 2026-10-06 竹内（チンシャン事例）「内覧誘導の部分実際に送った物件のところ 読み取って選択できるようにする」
import SentPropertyPicker from "./components/SentPropertyPicker";
import { preselectViewingCandidates, toggleCandidateInSlots, latestCustomerTurnStartAt } from "./lib/viewing-property-candidates";
import BottomNav from "./components/BottomNav";
import CustomerStateBar from "./components/CustomerStateBar";
import CheckResultAixOffer from "./components/CheckResultAixOffer"; // 2026-12-11 作業員D（提案 86f45e86・既定 off）
import ConditionTiersPanel from "./components/ConditionTiersPanel";
import { areaNoteFresh } from "./lib/area-note-fresh"; // 2026-12-05 作業員L 2代目（FORM_AREA_NOTE） // 2026-12-05 作業員L 2代目（条件の段・既定 off）
import OutcomeConfirmBar from "./components/OutcomeConfirmBar";
import UndatedPromiseBar from "./components/UndatedPromiseBar";
import PromiseQueueBar from "./components/PromiseQueueBar";
import TopBandsFold, { FoldSlot } from "./components/TopBandsFold";
import ConditionHistoryBand from "./components/ConditionHistoryBand";
// 2026-10-13 未桜: 条件の更新の履歴（たたむ札・新しい順）。戻す NEXT_PUBLIC_CONDITION_HISTORY=off
const CONDITION_HISTORY_UI = (process.env.NEXT_PUBLIC_CONDITION_HISTORY ?? "").toLowerCase() !== "off";
import { splitDraftBubbles, draftBubblesEnabled } from "./lib/draft-bubbles";
import CustomerMemoBar from "./components/CustomerMemoBar";
import StaffDeviceWriterBar from "./components/StaffDeviceWriterBar";
import StaffReasonTap from "./components/StaffReasonTap"; // 2026-11-03 ⑦ スタッフの理由のワンタップ（NEXT_PUBLIC_STAFF_REASON_TAP=on の時だけ）
import { shouldAskStaffReason, staffReasonTapOn } from "./lib/staff-reason"; // 2026-10-08 決定11 端末の印（管理者／スタッフ）
import TemplateModal, { type Template as CachedTemplate } from "./components/TemplateModal";
import { supabase } from "./lib/supabase";
import { isApplicationFormMessage, applyFormJoinText, PRE_APPLY_STATUSES } from "./lib/application-form-detect";
import { aixApplyStatusOn, shouldPromoteOnApplyAix } from "./lib/apply-status-aix";
import { holdFloorPickerUiOn } from "./lib/aix-hold-floor-picker";
import { detectPlaceholders, canonOf } from "./lib/validate-reply";
import { pickCallName, sanOf } from "./lib/call-name-pick";
// 2026-09-18: 下書き→送る文の整形は画面と自動返信で同じ関数を使う（app/lib/draft-text.ts）
import { stripInternalTags as stripInternalTagsLib, draftToSendableText, isDraftSentinel } from "./lib/draft-text";
// 2026-10-08 竹内（未桜）「AI返信案がセットされていない事も多い」: 表示済みにした下書きの本文を DB に控え、別の端末・読み込み直しでも戻す
import { decideShownDraftRestore, shownDraftUpdate, shownDraftRestoreEnabled } from "./lib/shown-draft-restore";
import { latestCustomerAtOf, newerCustomerMessageSince, nextComposerBase, staleGuardEnabled, ackExemptEnabled, STALE_REPLY_ERROR_CODE } from "./lib/stale-reply";
import { isUncertainFetchError, newSendId, sendWithIdempotency, SendIdBook, splitByExistingLineIds, UNCERTAIN_SAFE_WINDOW_NOTE, UncertainSendError } from "./lib/send-idempotency";
import { isCustomerEcho, draftEchoGuardEnabled } from "./lib/draft-echo";
import { decideForeignSendDraft, foreignSendClearEnabled } from "./lib/foreign-send-draft";
import { refreshDraftGreetingForNow, draftGreetingRefreshEnabled } from "./lib/time-greeting";
import type { CheckIssue, CheckResult } from "./lib/final-check";
// 2026-09-09 Fable5: 未返信メッセージの結合区切り（1通内の改行と複数通を区別。generate-reply の splitMessageUnits と同名）
import { MSG_SEP, CUST_WILL_SEND_SELF_PRED } from "./lib/reply-context";
import { sentByStaffToday } from "./lib/daily-greeting";
import { resolvePostAixTurn, postAixTurnFromLogEnabled, postAixTurnState, buildAixTemplateRequestBody, postAixDirectTemplateOn, postAixNextEnabled, nextAixAfterAix, hasSearchConditions, customerTurnBeforeAix, freshContractAsks } from "./lib/post-aix-turn";
import { resolveTemplateSentMessage } from "./lib/aix-template-source";
import { taskTypesCompletedByAix } from "./lib/aix-task-link";
import { firstReplyStateOrNull, staffHasEngaged, resolveManualBackMark } from "./lib/conversation-status";
// 2026-09-21 竹内「個人とLINEのグループ分けて認識」: 送信停止の表示と、グループの会話で初回の挨拶を付けない判定
import { sendBlockedMessage, isMultiPersonTarget, isGroupConversationName } from "./lib/line-target";
import { SCREENING_BUTTON, SCREENING_TOPIC_OPTIONS, type ScreeningTopic } from "./lib/aix-owner-answers-1021";
import { BRAIN_AIX_LABELS, brainAixButtonLabel, sameAixAction, resolveAixButtonView, aixDismissKeys, pendingItemMeta, isAixListBadge, latestCustomerTs, type KeptAix, type PendingAixItem } from "./lib/aix-button-view";
import { morningGreetingCardDue, morningGreetingCardNote } from "./lib/viewing-day-greeting";
import { buildRequestLedger, applyBrainRequestStatus, TOPIC_JA as REQUEST_TOPIC_JA, ABOUT_JA as REQUEST_ABOUT_JA } from "./lib/request-ledger";
import { immediateAixOutcome, immediateTextOutcome } from "./lib/brain-outcome";
// 2026-10-08 竹内さんの決定「ブレイン最優先・判断はブレインに一本化」: 要対応・やること・ブレイン以外の帯をブレインの判断で（純関数・画面から import してよい）
import { brainNeedsStaff, flagOn, nonBrainBannerAllowed, extraBannerAllowed } from "./lib/brain-attention";
// 2026-10-08 竹内「一本化する」: 次の一手の推しをブレインの判断に（純関数・依存なし＝画面から import してよい）
import { brainTemplateSuggestion, brainCheckPatternFor, checkPatternTemplateCategory, nextActionFetchKey, reusableNextAction, type TemplateRec, type NextActionCacheEntry } from "./lib/next-action-unify";
import { fetchCalendarSlots } from "./lib/calendarSlots";
// 2026-09-27 竹内「AIXツールで採点された新着物件をトーク画面（スタッフだけ）に折りたたみで」: 表示だけ（messages に入れない）
import { useNewArrivalCards, useNewArrivalCounts, newArrivalElems, NewArrivalListBadge } from "./components/NewArrivalCard";
import { useRequestLedgerCounts, RequestLedgerListBadge } from "./components/RequestLedgerBadge";
import { searchResultChoiceCaption } from "./lib/search-result-choice";
import { searchSplitView } from "./lib/search-result-split";
import { QuotedReplyBanner, useQuotedMessages } from "./components/QuotedReplyBanner";
import { LIST_CHIP, LIST_CHIP_TONE, propertyCheckTone } from "./lib/list-row-chip";
import { latestCustomerTurnText, requestedViewingDatesFromMessages } from "./lib/viewing-date-request";
import { suggestViewing, suggestPropertySend, suggestEstimate, suggestApplication, suggestKoshoParent, suggestMgmtCheck, suggestCostOrOther, suggestGreeting, type PickerMaterial, type PickerMetaMaterial, type CheckTopic } from "./lib/picker-suggest";
// 2026-09-16 竹内（𝒮 さん事例）: 1日に出す時間は1つ。お客様が日にちを指定した日だけその日の空き時間を全部
import { limitSlotsPerDay } from "./lib/viewing-slots";
import { CALL_BUTTON_MESSAGE_TEXT } from "./lib/phone-call";
import { shouldShowCallTapBadge } from "./lib/call-tap-view";
import { meetingToJst, pendingViewingNotes, isReplaceableViewingNotes, VIEWING_METHOD_PENDING } from "./lib/meeting-calendar";
import { buildScreeningTaskPayload, isValidSyncKey } from "./lib/screening-calendar-sync";
// 2026-09-16 竹内（カイナ事例）: 内覧の候補日時をカレンダーに「時間確保」で置き、決まったら残りを消す
import { parseCandidateSlots, parseViewingHoldFromReply, holdEventRow, isViewingHoldNotes, planHoldCleanup, type HoldSlot } from "./lib/viewing-hold";
// 2026-09-16 竹内（𝒮❦ 事例）: お客様への約束（【必ず】）を会話画面・一覧に出す
// 2026-09-18 竹内（𝒮❦ 事例）: お客様への約束（【必ず】）を会話画面の赤帯と一覧のバッジに出す
import { cacheGet, cacheSet } from "./lib/page-cache";
import { lastCustomerTs, badgeMessages, pollPlan, deltaSinceIso, upsertConversationRows, deltaNeedsLastCustomerRefresh, listPollLeanEnabled, rtLeanEnabled, rtUpdatePlan, convUiFingerprint, convDraftSignature } from "./lib/conversation-list-sync";
import { listSnapshotOn, loadListSnapshot, saveListSnapshot, LIST_FIRST_PAGE_TIMEOUT_MS } from "@/app/lib/list-snapshot";
import { PROMISE_MUST_MARK, TODAY_MARK, promiseAixActionOf, promiseCheckPatternOf, promiseOverdueDays, splitPromisesForFreshInquiry } from "./lib/promise-calendar";
import { isWaitPromiseNotes, waitPromiseBadge } from "./lib/promise-timing";
// 一覧の並び: 直近やり取り順（新しい方が上）だけ。2026-09-18 竹内「本来のLINEのように時間最新順に戻す」
import { compareConversationOrder, sortMsOf } from "./lib/conversation-order";
import { jstYmd } from "./lib/jst-date";
import { registerSW, requestNotifPermission, showNotif, subscribePush } from "./lib/notifications";
import { retryFetch, retryFetchResponse } from "./lib/retry-fetch";
import { effectiveRpUpdateDays } from "./lib/rp-update-days";
import { parsePickupAixHandoff, planPickupMarkSent, handoffAccountMismatch, type PickupAixType } from "./lib/pickup-aix-handoff";
import type { CardSendAction } from "./lib/new-arrival-card";
// 2026-10-01 竹内「見積書きかれたら LINE のところに見積書のがでて押したら見積書のツールのところに連携」
import { buildEstimateHref, parseEstimateReturn, wantsLowInitialCostText } from "./lib/estimate-handoff";
import { parseOpenAixLink, type OpenAixType } from "@/app/lib/aix-open-link";
import { imageUrlsInRankOrder } from "./lib/sent-image-order";
import { decideApplySubMode } from "./lib/apply-sub-mode";
import { normalizePetWording } from "./lib/pet-wording";
import { isTestOnlyConversation } from "./lib/test-conversations";
import { sendSequenceUiOn, sequenceAnnounce, currentStepOf, splitDraftParts, type SendStep } from "./lib/send-sequence";
// 2026-11-05 竹内さん（KB b834d9f0）: この番の組み立て（何通・どの順）の知らせと AIX の後の返信の下書き
import { planMessages, planFromMeta, planAnnounce, remainingAfterAix, afterAixReplyBrief, afterAixDraftHint, twoMessageAnnounceVisible, twoMessageAfterAixAutoOn, type PlanAsk } from "./lib/two-message-plan";
// 2026-10-23 試験の通（入る通の約93%）の Realtime は、その会話を選んでいる時だけ当てる（戻す NEXT_PUBLIC_RT_IGNORE_TEST=off）
import { RT_IGNORE_TEST, shouldIgnoreTestRealtime, shouldIgnoreTestRealtimeForConvs } from "./lib/realtime-test-ignore";
/** 会話画面の紐付け（linkedEntryOf）に使う物件顧客の列（一覧の読み込み・テスト専用の会話を選んだ時の読み直しで同じ） */
const PC_LINK_COLUMNS = "id,customer_name,status,last_property_sent_at,property_viewed_at,desired_area,floor_plan,rent_min,rent_max,move_in_time,preferences,ng_points,walk_minutes,other_requests,building_age,initial_cost_limit,additional_conditions,ai_summary,floor_area_min,floor_area_max,pet,rp_update_days"
  // 2026-12-05 作業員L 2代目（FORM_AREA_NOTE）: エリアの意味の欄は列ができてから読む（NEXT_PUBLIC_FORM_AREA_NOTE=on・無い列を選ぶと読みが全部失敗するため）
  + (process.env.NEXT_PUBLIC_FORM_AREA_NOTE === "on" ? ",desired_area_note,desired_area_note_fp" : "");
import { brainPickFromMetas } from "./lib/brain-property-display";
import { aixTargetPropertyOn } from "./lib/aix-target-property";
import { calendarDonePatch } from "./lib/calendar-done-at";
import { VIEWING_MOOD_OPTIONS, VIEWING_LIKE_OPTIONS, VIEWING_CONCERN_OPTIONS, VIEWING_NEXT_OPTIONS, composeViewingReport, parseViewingReport, staffCaptureUiEnabled, type ViewingTaps } from "./lib/staff-capture";
import { aixPickerMove1219On, mgmtMenuVisible, koshoWhoVisible } from "@/app/lib/aix-picker-move-1219"; // 2026-12-19 作業員W1（AIX_PICKER_MOVE_1219 既定 off）

// 2026-10-23 送信の返事が来ず、同じ印での確かめも返事が無い（届いたか分からない）→ UncertainSendError（send-idempotency.ts）
//   AIX・電話ボタン等（帳簿の印）は10分で印を捨てるので、安全に押し直せる時間を添える（2026-10-23 見直し）
const UNCERTAIN_SEND_MSG = `⚠️ 送信の返事が来ませんでした（サーバーが混んでいます）。LINE に届いているか分かりません。LINE の画面で確かめてから、もう一度送ってください（同じ中身なら${UNCERTAIN_SAFE_WINDOW_NOTE}）`;

// LINE送信系API（send-line-message / notify-viewing / line-tasks/complete）の内部認証ヘッダ
// 環境変数 NEXT_PUBLIC_INTERNAL_API_SECRET にサーバー側 INTERNAL_API_SECRET と同じ値を設定すること
// 2026-10-08 竹内「端末で…竹内か従業員か」: 送った端末の印（x-staff-device・ブラウザごとの ID）を添える（app/lib/staff-device.ts）
/**
 * 2026-10-08 竹内さんの決定（ブレインに一本化）: 画面の要対応（絞り込み・橙・次に返信すべき1件）・やること帯・ブレイン以外の帯を
 * ブレインの判断（suggested_aix_meta・AIX要対応）で決める。戻す: NEXT_PUBLIC_BRAIN_ATTENTION=off（ビルド時に埋まる）
 */
const BRAIN_ATTENTION_UI = flagOn(process.env.NEXT_PUBLIC_BRAIN_ATTENTION);
/** 2026-10-18 竹内さん 10/16: 内覧挨拶のボタン（内覧当日の朝の行）は「内覧前」を最初から選んで開く。戻す NEXT_PUBLIC_GREETING_BEFORE_PRESELECT=off */
const GREETING_BEFORE_PRESELECT = (process.env.NEXT_PUBLIC_GREETING_BEFORE_PRESELECT ?? "").trim().toLowerCase() !== "off";
// 表示済みの下書きの控えと戻し（既定 on・戻す: NEXT_PUBLIC_SHOWN_DRAFT_RESTORE=off）
const SHOWN_DRAFT_RESTORE = shownDraftRestoreEnabled(process.env.NEXT_PUBLIC_SHOWN_DRAFT_RESTORE);
// 2026-10-20 竹内さん（設計知見 P1 54ec8c71・すれ違い）: 入力欄の文を作った後にお客様の新しい LINE が届いたら、送る前に知らせる（stale-reply.ts）。戻す NEXT_PUBLIC_STALE_REPLY_GUARD=off
const STALE_REPLY_GUARD = staleGuardEnabled(process.env.NEXT_PUBLIC_STALE_REPLY_GUARD);
// 2026-10-20 竹内さん（おすすめで決定）: 書き始めた後の新しい発言が短いお礼・了承だけ（決まった語・スタンプだけ）の時は確かめを出さない（stale-reply.ts isTrivialAckText）。戻す NEXT_PUBLIC_STALE_ACK_EXEMPT=off
const STALE_ACK_EXEMPT = ackExemptEnabled(process.env.NEXT_PUBLIC_STALE_ACK_EXEMPT);
// 2026-10-20 竹内さん（設計知見 P1 d3fe3a9f）: お客様の文と同じ（ほぼ同じ）下書きは入力欄に入れない（draft-echo.ts）。戻す NEXT_PUBLIC_DRAFT_ECHO_GUARD=off
const DRAFT_ECHO_GUARD = draftEchoGuardEnabled(process.env.NEXT_PUBLIC_DRAFT_ECHO_GUARD);
// 2026-10-20 竹内さん（12:42「文を送ったのにまだ下書きに同じのが出ている」）: 別の画面がこの会話に送ったら、この画面の入力欄の古い下書きを空にする（foreign-send-draft.ts）。戻す NEXT_PUBLIC_FOREIGN_SEND_CLEAR=off
const FOREIGN_SEND_CLEAR = foreignSendClearEnabled(process.env.NEXT_PUBLIC_FOREIGN_SEND_CLEAR);
// 2026-10-23 竹内「かなり重くなることもある LINE の画面」: 見ていない画面は定期の読み直しを休む・集計の取り直しは変わった時だけ（戻す NEXT_PUBLIC_LIST_POLL_LEAN=off）
const LIST_POLL_LEAN = listPollLeanEnabled(process.env.NEXT_PUBLIC_LIST_POLL_LEAN);
// 2026-10-28 一覧の端末の控え＋最初の読み込みの短い打ち切り（app/lib/list-snapshot.ts・既定 off）
const LIST_SNAPSHOT_ON = listSnapshotOn(process.env.NEXT_PUBLIC_LIST_SNAPSHOT);
// 2026-10-23 同上（Realtime）: 会話の更新で画面が使う列が変わっていない物は読み飛ばし・0.4秒の間はまとめて当てる（戻す NEXT_PUBLIC_RT_LEAN=off）
const RT_LEAN = rtLeanEnabled(process.env.NEXT_PUBLIC_RT_LEAN);
const pageHidden = () => LIST_POLL_LEAN && typeof document !== "undefined" && document.visibilityState === "hidden";
/** 下書きと比べるお客様の文: 最後のスタッフの発言より後の通（未返信）＋一番新しいお客様の通 */
function customerTextsForEcho(msgs: ReadonlyArray<{ sender: string; text?: string | null }>): string[] {
  const lastStaff = msgs.map((m, i) => (m.sender === "staff" ? i : -1)).filter((i) => i >= 0).at(-1);
  const after = (lastStaff !== undefined ? msgs.slice(lastStaff + 1) : msgs).filter((m) => m.sender === "customer").map((m) => m.text ?? "");
  const latest = [...msgs].reverse().find((m) => m.sender === "customer")?.text ?? "";
  return [...after, latest];
}
// 2026-10-08 竹内さん（り 8f705d16「こんばんは。この時間に送るのおかしい」）: 前に作った下書きを入力欄に出す時、送る今（JST の日）で挨拶を直す
//   （時刻の挨拶→今日まだ送っていなければお世話になっております・送っていれば外す。お世話になっておりますは足しも外しもしない）。戻す: NEXT_PUBLIC_DRAFT_GREETING_REFRESH=off
const DRAFT_GREETING_REFRESH = draftGreetingRefreshEnabled(process.env.NEXT_PUBLIC_DRAFT_GREETING_REFRESH);
// 2026-10-08 竹内さん「今日初めての連絡なら『お世話になっております』を付ける。2回目以降なら入れない」: 下書きを出す時にも足す・外す。戻す: NEXT_PUBLIC_DRAFT_GREETING_REQUIRED=off
const DRAFT_GREETING_REQUIRED = draftGreetingRefreshEnabled(process.env.NEXT_PUBLIC_DRAFT_GREETING_REQUIRED);
// 2026-10-13 竹内さん（ゆーた 969f0162「今日お世話になっておりますの挨拶は入っているのに、なぜ2回目の挨拶が生成されているのか」）:
//   サーバーの下書きは挨拶なし（今日挨拶済みと正しく判定）だったが、入力欄に出す時に開いた直後の一覧（conv.messages・読み込み前で空のことがある）で
//   「今日まだ送っていない」と決めて「〇〇さんお世話になっております！！」を足していた。足す向きは DB の今日のこちらの送信（手打ち・AIX・予約・グループ経由）で決める。
//   戻す: NEXT_PUBLIC_DRAFT_GREETING_DB=off（旧＝手元の一覧だけで足す）
const DRAFT_GREETING_DB = draftGreetingRefreshEnabled(process.env.NEXT_PUBLIC_DRAFT_GREETING_DB);
function refreshDraftGreeting(text: string, conv: { messages?: Message[]; customerName?: string; callName?: string | null }): string {
  if (!DRAFT_GREETING_REFRESH || !text) return text;
  const msgs = conv.messages || [];
  // 呼び名は生成の挨拶（resolveGreeting の canonOf）と同じ線で決める（「り」など1字は呼ばない）
  // 2026-10-20（P1 979a4c55）固定の呼び名を先に・絵文字だけの表示名は呼ばない（conversationCallName）
  const name = canonOf(conversationCallName(conv));
  const r = refreshDraftGreetingForNow(text, { messages: msgs.map((m) => ({ sender: m.sender, text: m.text, rawCreatedAt: m.rawCreatedAt ?? null })), name: name ? `${name}さん` : "", ensureDaily: DRAFT_GREETING_REQUIRED, allowAdd: !DRAFT_GREETING_DB });
  if (r.fixes.length) console.log(JSON.stringify({ tag: "draft:greeting-refresh", fixes: r.fixes }));
  return r.text;
}
/**
 * DB の今日（JST）のこちらの送信で、入力欄に出した下書きの挨拶を決め直す（足す・外す）。変わらない・読めない時は null（足さない＝安全側）。
 * 判定は refreshDraftGreetingForNow（staffTalkedToday＝会話文か挨拶の入った通）と同じ関数。
 */
async function refreshDraftGreetingFromDb(text: string, convId: string, conv: { messages?: Message[]; customerName?: string; callName?: string | null }): Promise<string | null> {
  if (!DRAFT_GREETING_REFRESH || !DRAFT_GREETING_REQUIRED || !DRAFT_GREETING_DB || !text || !convId) return null;
  try {
    const now = Date.now();
    const jst = new Date(now + 9 * 3600_000);
    const dayStartUtc = new Date(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate()) - 9 * 3600_000).toISOString();
    const { data, error } = await supabase.from("messages").select("sender,text,created_at").eq("conversation_id", convId)
      .eq("sender", "staff").gte("created_at", dayStartUtc).order("created_at", { ascending: false }).limit(200);
    if (error) return null;
    const name = canonOf(conversationCallName(conv));
    const r = refreshDraftGreetingForNow(text, {
      messages: ((data ?? []) as Array<{ sender: string; text: string | null; created_at: string }>).map((m) => ({ sender: m.sender, text: m.text, rawCreatedAt: m.created_at })),
      name: name ? `${name}さん` : "", ensureDaily: true, allowAdd: true, now,
    });
    if (r.text === text) return null;
    console.log(JSON.stringify({ tag: "draft:greeting-refresh-db", fixes: r.fixes }));
    return r.text;
  } catch {
    return null;
  }
}
const INTERNAL_AUTH_HEADER = { Authorization: `Bearer ${process.env.NEXT_PUBLIC_INTERNAL_API_SECRET ?? ""}`, ...staffDeviceHeader() };

// suggest-next-action APIが返すAIX初期化パラメータ
type NextActionParams = { imageUrl?: string; check_pattern?: string; send_mode?: string };

type Message = {
  id: string;
  sender: "customer" | "staff";
  text: string;
  imageUrl?: string;
  imageExpiresAt?: string;
  // 2026-09-17 竹内（友哉事例）: お客様が送った PDF 等のファイル（公式 LINE には出るのにアプリに出ていなかった）
  fileUrl?: string;
  fileName?: string;
  time: string;
  rawCreatedAt?: string;
  isAix?: boolean;
  quotedMessageId?: string | null;
  lineMessageId?: string | null;
  // 2026-09-21 竹内（黒明様お部屋探し）: LINE グループの発言者（グループは複数人が話す）。個人の会話では空
  speakerName?: string | null;
};

type Conversation = {
  id: string;
  customerName: string;
  /** 2026-10-20（P1 979a4c55）会話に固定した呼び名（conversations.call_name）。LINE の表示名が変わっても変わらない */
  callName?: string | null;
  lastMessage: string;
  lastSender?: string;
  status: string;
  lineUserId: string;
  profileImageUrl?: string;
  updatedAt?: string;
  account?: string;
  propertyCustomerId?: string;
  isPostApply?: boolean;
  isHot?: boolean;
  isFlagged?: boolean;
  hasViewed?: boolean;
  aiDraft?: string | null;
  suggestedAixMeta?: { action: string; note: string; source?: string; enforcement_level?: "required" | "recommended" | "optional"; closing_strategy?: string; template_hint?: string; next_steps?: string[]; reply_mode?: "aix" | "auto_reply"; two_choice_mode?: boolean; reply_direction_label?: string; alt_actions?: string[]; decision_source?: string | null } | null;
  suggestedNextAix?: string | null;
  // 2026-09-21 竹内「個人とLINEのグループ分けて認識」: 送信を止めている理由（グループから誤って個人として作られた会話）
  sendBlockedReason?: string | null;
  // 2026-10-02 竹内「不在の通知がはいるようにする」: お客様が「電話をかける」ボタンを最後に押した時刻（/api/call-tap が書く）
  callTappedAt?: string | null;
  messages: Message[];
};

type SupabaseConversationRow = {
  id: string;
  customer_name: string | null;
  call_name?: string | null;
  status: string | null;
  line_user_id: string;
  last_message?: string | null;
  last_sender?: string | null;
  updated_at?: string | null;
  profile_image_url?: string | null;
  account?: string | null;
  property_customer_id?: string | null;
  is_post_apply?: boolean | null;
  is_hot?: boolean | null;
  is_flagged?: boolean | null;
  has_viewed?: boolean | null;
  ai_draft?: string | null;
  suggested_aix_meta?: { action: string; note: string; closing_strategy?: string; template_hint?: string; next_steps?: string[]; enforcement_level?: "required" | "recommended" | "optional"; reply_mode?: "aix" | "auto_reply" } | null;
  suggested_next_aix?: string | null;
  send_blocked_reason?: string | null;
  call_tapped_at?: string | null;
};

/**
 * 一覧で読む会話の列（2026-09-21 竹内「読み込み中が重い原因はなにかな？」）。
 * 旧: select("*") で、一覧では使わない大きな列まで毎回運んでいた（会話336件で 2.9MB のうち 1.9MB がこの4列）:
 *   ai_draft_check（最終チェックの結果・開いた会話だけ別に読む）／last_brain_meta／conversation_direction／brain_strategy
 *   （ブレインの内部の記録・画面では使わない）。
 * ⚠ 一覧で新しい列を使う時は**ここに足す**（足さないと undefined になる）。
 */
const CONVERSATION_LIST_COLUMNS = "id,customer_name,status,line_user_id,last_message,last_sender,profile_image_url,updated_at,created_at,account,property_customer_id,is_post_apply,is_hot,is_flagged,ai_draft,draft_pending_at,has_viewed,auto_send_enabled,auto_sent_at,auto_sent_draft,success_pattern_at,loss_analyzed_at,draft_attempted_at,line_status,suggested_next_aix,draft_fail_count,draft_last_error,reply_mode_decision,suggested_aix_meta,brain_analyzed_at,learned_at,brain_full_analyzed_at,brain_full_msg_count,brain_deep_analyzed_at,brain_deep_msg_count,acquisition_source,applying_text_received,applying_image_received,screening_last_status,status_manual_back_at,auto_send_enabled_at,line_source_type,send_blocked_reason,call_tapped_at,call_name";

// AI下書きから内部メタタグ（<<<STOP_REASON:...>>> / <<<SUGGESTED_AIX:{...}>>>）を除去する。
// 2026-09-18: 実体は app/lib/draft-text.ts に移した（自動返信も同じ関数を使う＝画面に出ている文と送る文を必ず一致させる）
const stripInternalTags = stripInternalTagsLib;

// 最終チェックのハッシュ照合用 SHA-1（Web Crypto。secure context 以外では throw → 呼び出し側で fail-open）
async function sha1Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
// null許容版（DBから読んだ ai_draft の取り込み用）: 除去後に空文字なら null
// 2026-09-18: 実体は app/lib/draft-text.ts（自動返信の送信も同じ関数を通す）
const stripInternalTagsOrNull = draftToSendableText;

type SupabaseMessageRow = {
  id: string;
  conversation_id: string;
  sender: "customer" | "staff";
  text: string;
  image_url?: string | null;
  image_expires_at?: string | null;
  file_url?: string | null;
  file_name?: string | null;
  created_at: string;
  is_aix_generated?: boolean | null;
  quoted_message_id?: string | null;
  line_message_id?: string | null;
  speaker_name?: string | null;
};

// JST基準で今日の日付を YYYY-MM-DD で返す
function getTodayJST(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * 2026-10-20 竹内さん（P1 979a4c55）「お客さんが LINE のアカウント名を🎀に変えてから呼び方も🎀さんに変わってしまった…最初呼んでいた名前で連絡する」:
 *   画面の呼び名の唯一の入口。固定の呼び名（conversations.call_name）→ 会話でスタッフが呼んだ名前 → 表示名（絵文字の表示名も「🎀さん」＝2026-10-20 竹内さんの答え）→ ""。
 *   数字だけ・空の表示名・グループの会話名は呼ばない
 *   ピッカー（内覧誘導・物件成約した）・文の手直し・下書きの挨拶・AIX・テンプレートに渡す名前はここから取る（LINE の表示名をそのまま「〇〇さん」にしない）
 */
function conversationCallName(conv: { messages?: Array<{ sender: string; text?: string | null }>; customerName?: string | null; callName?: string | null }): string {
  const isGroup = isGroupConversationName(conv.customerName);
  const disp = isGroup ? "" : (conv.customerName || "");
  return pickCallName({ stored: conv.callName ?? null, conversational: extractPreferredName(conv.messages || [], disp), display: disp });
}

// 会話履歴からスタッフが実際に使っていた呼び名を抽出（LINE表示名より優先）
function extractPreferredName(messages: Array<{ sender: string; text?: string | null }>, lineDisplayName: string): string {
  // 部分一致で除外（^先頭一致だと「通過後にオーナー」等が素通りするため含有一致に変更）
  // 「よろし」等の接続表現も除外（「よろしければサさん…」→「よろしければサ」誤抽出防止）
  const NON_NAME_RE = /(お客様|オーナー|大家|管理|業者|保証|担当|スタッフ|弊社|不動産|審査|通過|契約|入居|退去|申込|内覧|皆|各位|こちら|まずは|引き続き|何卒|改めて|よろし|宜し|もしよ|できれば|出来れば|ぜひ|是非)/;
  // 名前の形のみ許可: ひらがな2〜6字 / カタカナ2〜6字 / 漢字1〜4字 / 英字2〜12字（スクリプト混在=「よろしければサ」「頂きサ」等の文断片を排除）
  const NAME_SHAPE_RE = /^[ぁ-ん]{2,6}$|^[ァ-ン]{2,6}$|^[一-鿿々]{1,4}$|^[A-Za-z]{2,12}$/;
  // 動詞・助詞に使われる文字が中間に混ざる候補は文断片とみなして拒否（先頭・末尾は名前でも使われるため対象外）
  const FRAGMENT_CHAR_RE = /[てでにをはがもやかなきしれめとのどこそあいう]/;
  for (const msg of [...messages].reverse()) {
    if (msg.sender !== "staff" || !msg.text) continue;
    // 冒頭の呼びかけのみ対象（文中の「オーナーさん」等の第三者言及は拾わない）
    // {1,8}: 「関さん」等の1文字漢字名も許可（形の妥当性はNAME_SHAPE_REが判定）
    const m = msg.text.match(/^[\s「]*([^\s、。！？\n【】「」（）・]{1,8}?)さん/);
    if (!m) continue;
    const name = m[1];
    if (NON_NAME_RE.test(name)) continue;
    if (name.length > 8) continue;
    // 名前の形（ひらがな/カタカナ/漢字/英字のみ）に一致しない候補は名前ではない
    if (!NAME_SHAPE_RE.test(name)) continue;
    if (name.length >= 3 && FRAGMENT_CHAR_RE.test(name.slice(1, -1))) continue;
    return name;
  }
  // フォールバック: 表示名側にも接続表現が混入し得るためサニタイズ＋末尾「さん」除去（二重さん防止）
  // また記号・絵文字を除去（例: "SATOKO♪" → "SATOKO"）
  // NFKC: 全角英字「ＭＩＫＡ」・半角カナ「ﾕｷ」・装飾文字「𝟑」を先に畳む
  //（正規化しないと丸ごと除去され、実名が取れるケースでも空文字になる）
  return lineDisplayName
    .normalize("NFKC")
    .replace(/^(もし)?(よろしければ|宜しければ|よければ|できれば|出来れば|ぜひ|是非)/, "")
    .replace(/さん$/, "")
    .replace(/[^ぁ-んゝゞァ-ヴヽヾー々〆一-鿿豈-﫿A-Za-z\s・]/g, "")
    .trim();
}

// ステータス（4段階）
// 2026-09-19 竹内「上の部分名前が左に行きすぎて崩れている。手動、自動ボタンとステータスボタンの
//   文字やボタンのサイズを小さくする等してデザインを整える」:
//   short = 会話ヘッダーのバッジ用の短い名前（メニューの一覧は label のまま。意味は変えずに幅だけ詰める）
const DETAIL_STATUSES = [
  { key: "hearing",    label: "初回対応",     short: "初回",   color: "bg-blue-100 text-blue-700",     dot: "bg-blue-400" },
  { key: "proposing",  label: "物件提案中",   short: "提案中", color: "bg-orange-100 text-orange-700", dot: "bg-orange-400" },
  { key: "applying",   label: "申込・審査中", short: "審査中", color: "bg-pink-100 text-pink-700",     dot: "bg-pink-500" },
  { key: "closed_won", label: "ご成約",       short: "成約",   color: "bg-yellow-100 text-yellow-700", dot: "bg-yellow-400" },
  { key: "closed_lost", label: "失注",        short: "失注",   color: "bg-gray-200 text-gray-600",     dot: "bg-gray-400" },
];

// 旧ステータスキーの後方互換マッピング
const STATUS_ALIAS: Record<string, string> = {
  first_reply:             "hearing",
  condition_hearing:       "hearing",
  property_search:         "hearing",
  property_recommendation: "proposing",
  viewing:                 "proposing",
  estimate_request:        "proposing",
  availability_check:      "proposing",
  application:             "applying",
  screening:               "applying",
  contract:                "applying",
};

function getDetailStatusMeta(statusKey: string) {
  const key = STATUS_ALIAS[statusKey] ?? statusKey;
  return DETAIL_STATUSES.find((s) => s.key === key) ?? {
    key: statusKey,
    label: statusKey,
    short: statusKey,   // 未知のキーはそのまま（ヘッダーの短縮名も同じ）
    color: "bg-gray-100 text-gray-700",
    dot: "bg-gray-400",
  };
}

// getGroupMeta は getDetailStatusMeta の別名（後方互換）
function getGroupMeta(statusKey: string) {
  return getDetailStatusMeta(statusKey);
}


function getInitial(name: string) {
  return name?.trim()?.charAt(0) || "?";
}

// \u30a2\u30ab\u30a6\u30f3\u30c8\u5b9a\u7fa9\uff08\u30d5\u30a3\u30eb\u30bf\u30fc\u30fb\u30d0\u30c3\u30b8\u30fb\u30d4\u30c3\u30ab\u30fc\u5171\u901a\uff09
const ACCOUNT_LIST = [
  { key: "sumora", label: "\u30b9\u30e2\u30e9",   icon: "\ud83e\udd95", image: "/images/sumora-mascot.png",  color: "bg-gray-100 text-gray-400" },
  { key: "ieyasu", label: "\u30a4\u30a8\u30e4\u30b9", icon: "\u26e9\ufe0f", image: "/images/ieyasu-mascot.png", color: "bg-gray-100 text-gray-400" },
  { key: "giga",   label: "\u30ae\u30ac\u8cc3\u8cb8", icon: "\ud83d\udc26", image: "/images/giga-mascot.png",   color: "bg-gray-100 text-gray-400" },
  { key: "hasu",   label: "\u30cf\u30b9",     icon: "\ud83c\udf38", image: null,                         color: "bg-gray-100 text-gray-400" },
] as const;
type AccountKey = typeof ACCOUNT_LIST[number]["key"];

function getAccountMeta(account?: string | null) {
  return ACCOUNT_LIST.find((a) => a.key === account) ?? ACCOUNT_LIST[0]; // \u672a\u8a2d\u5b9a\u306f\u30b9\u30e2\u30e9
}

// AIX\u30a2\u30af\u30b7\u30e7\u30f3\u3054\u3068\u306e\u30e1\u30bf\u60c5\u5831\uff08\u30dc\u30bf\u30f3\u30e9\u30d9\u30eb\u30fb\u8272\u30fb\u30c6\u30f3\u30d7\u30ec\u30fc\u30c8\u30ab\u30c6\u30b4\u30ea\uff09
/** この会話で最後に送った AIX（72時間以内）→ テンプレート一覧で開くカテゴリ。物件確認したは確認先（管理会社 等）のカテゴリ */
function templateCategoryForLatestAix(latest: { aixType: string; checkPattern: string | null; at: string } | undefined): string | undefined {
  if (!latest) return undefined;
  const t = Date.parse(latest.at);
  if (!Number.isFinite(t) || Date.now() - t > 72 * 3600 * 1000) return undefined;
  if (latest.aixType === "property_check_result") {
    // 確認先 → カテゴリの分け方は next-action-unify.checkPatternTemplateCategory の1か所（ブレインの推しと共用）
    const byCp = checkPatternTemplateCategory(latest.checkPattern);
    if (byCp) return byCp;
  }
  return AIX_ACTION_META[latest.aixType]?.templateCategory || undefined;
}

const AIX_ACTION_META: Record<string, { label: string; subtitle?: string; color: string; templateCategory: string }> = {
  condition_hearing:       { label: "\u30d2\u30a2\u30ea\u30f3\u30b0",           color: "#0288D1", templateCategory: "\u30d2\u30a2\u30ea\u30f3\u30b0\u3010AIX\u3011" },
  greeting_viewing:        { label: "\u5185\u89a7\u6328\u62f6",             color: "#00796B", templateCategory: "\u6328\u62f6\u3010AIX\u3011" },
  property_recommendation: { label: "\u7269\u4ef6\u30aa\u30b9\u30b9\u30e1",          color: "#2196F3", templateCategory: "\u7269\u4ef6\u30aa\u30b9\u30b9\u30e1\u3010AIX\u3011" },
  property_send:           { label: "\u7269\u4ef6\u30d4\u30c3\u30af\u30a2\u30c3\u30d7\u3057\u305f",   color: "#00897B", templateCategory: "\u7269\u4ef6\u30d4\u30c3\u30af\u30a2\u30c3\u30d7\u3057\u305f\u3010AIX\u3011" },
  property_check_result:   { label: "\u7269\u4ef6\u78ba\u8a8d\u3057\u305f",          color: "#4CAF50", templateCategory: "\u7269\u4ef6\u78ba\u8a8d\u3057\u305f\u3010AIX\u3011" },
  estimate_sheet:          { label: "\u898b\u7a4d\u66f8\u9001\u308b",            color: "#FF9800", templateCategory: "\u898b\u7a4d\u66f8\u9001\u308b\u3010AIX\u3011" },
  viewing_invite:          { label: "\u5185\u89a7\u65e5\u8abf\u6574",            subtitle: "\u65e5\u7a0b\u9078\u629e\u2192AI\u751f\u6210\u2192\u5185\u89a7\u6848\u5185LINE\u3092\u9001\u4fe1", color: "#9C27B0", templateCategory: "\u5185\u89a7\u3078\uff01\u3010AIX\u3011" },
  application_push:        { label: "\u7533\u8fbc\u3078\uff01",              color: "#E53935", templateCategory: "\u7533\u8fbc\u3078\uff01\u3010AIX\u3011" },
  meeting_place:           { label: "\u5f85\u3061\u5408\u308f\u305b",            color: "#00838F", templateCategory: "\u5185\u89a7\u3010AIX\u3011" },
  acknowledge_check:       { label: "\u78ba\u8a8d\u3057\u307e\u3059",           color: "#607D8B", templateCategory: "\u78ba\u8a8d\u3057\u307e\u3059\u3010AIX\u3011" },
  followup_revive:         { label: "\u8ffd\u5ba2\u3059\u308b",                 color: "#8E24AA", templateCategory: "\u8ffd\u5ba2\u3059\u308b\u3010AIX\u3011" },
  property_search:         { label: "\u7269\u4ef6\u3092\u63a2\u3059",           color: "#FF7043", templateCategory: "\u7269\u4ef6\u3092\u63a2\u3059\u3010AIX\u3011" },
  zenryoku_support:        { label: "\u5168\u529b\u30b5\u30dd\u30fc\u30c8",        color: "#F57C00", templateCategory: "\u5168\u529b\u30b5\u30dd\u30fc\u30c8\u3010AIX\u3011" },
  // 2026-09-12 \u7af9\u5185\uff08\u3042\u3084\u4e8b\u4f8b\uff09: \u8cbb\u7528\u306e\u5b89\u3055\u3092\u4e0d\u5be9\u306b\u601d\u308f\u308c\u305f\u30fb\u805e\u304b\u308c\u305f\u6642\u306e\u8aac\u660e\uff08\u30c6\u30f3\u30d7\u30ec\u6587\u30fbAI\u4e0d\u4f7f\u7528\u306a\u306e\u3067\u30c6\u30f3\u30d7\u30ec\u30ab\u30c6\u30b4\u30ea\u306a\u3057\uff09
  cost_explain:            { label: "\u521d\u671f\u8cbb\u7528\u3092\u8aac\u660e",        color: "#2E7D32", templateCategory: "" },
  // 2026-09-15 \u7af9\u5185\uff08\u3086\u3046\u3053\u4e8b\u4f8b\uff09: \u521d\u671f\u8cbb\u7528\u306e\u4e2d\u8eab\u306e\u8cea\u554f\u306b\u5fa1\u898b\u7a4d\u66f8\u306e\u5185\u8a33\u3067\u7b54\u3048\u308b\uff08\u4f1a\u8a71\u3092\u5408\u308f\u305b\u308b\u5c02\u7528\uff09
  cost_breakdown:          { label: "\u521d\u671f\u8cbb\u7528\u306b\u3064\u3044\u3066",        color: "#558B2F", templateCategory: "" },
  // 2026-09-15 \u7af9\u5185\uff08H \u4e8b\u4f8b\uff09: LINE\u30b3\u30fc\u30eb\u306e\u300c\u96fb\u8a71\u3092\u304b\u3051\u308b\u300d\u30dc\u30bf\u30f3\uff0b\u6848\u5185\u6587\uff0f\u96fb\u8a71\u3067\u304a\u8a71\u3057\u3057\u305f\u5185\u5bb9\u306e\u307e\u3068\u3081
  phone_call:              { label: "\u96fb\u8a71\u3092\u304b\u3051\u308b",        color: "#06C755", templateCategory: "" },
  phone_followup:          { label: "\u96fb\u8a71\u7d42\u4e86\u5f8c",          color: "#1B8A4B", templateCategory: "" },
  // 2026-09-15 \u7af9\u5185\uff08YUYA \u4e8b\u4f8b\uff09: \u7269\u4ef6\u3054\u3068\u306e\u4fdd\u8a3c\u4f1a\u793e\u540d\u30fb\u7a2e\u985e\u306e\u6848\u5185\uff08\u56fa\u5b9a\u6587\u9762\uff0f\u4f1a\u8a71\u3092\u5408\u308f\u305b\u308b\uff09
  guarantor_info:          { label: "\u4fdd\u8a3c\u4f1a\u793e\u306b\u3064\u3044\u3066",        color: "#3949AB", templateCategory: "" },
};
// 2026-09-27: BRAIN_AIX_LABELS・isBrainAixFresh・sameAixAction と AIX のボタンの表示の判定は app/lib/aix-button-view.ts に移した
//   （画面の表示を本番のデータ・お客様役の検査に当てられるように。決まり: AIX が要るか・どの AIX かはブレインだけが判断する）

// templateCategory \u2192 AixActionType \u306e\u9006\u5f15\u304d\uff08\u30c6\u30f3\u30d7\u30ec\u9078\u629e\u6642\u306e\u30a2\u30af\u30b7\u30e7\u30f3\u6c7a\u5b9a\u306b\u4f7f\u7528\uff09
const TEMPLATE_CATEGORY_TO_ACTION: Record<string, AixActionType> = Object.fromEntries(
  Object.entries(AIX_ACTION_META)
    // greeting_viewing は専用ピッカーで完結（AixModal非対応）のため除外。空カテゴリも除外
    .filter(([action, meta]) => meta.templateCategory && action !== "greeting_viewing")
    .map(([action, meta]) => [meta.templateCategory, action as AixActionType])
) as Record<string, AixActionType>;

type PropertyCustomerRow = {
  /** 2026-12-05 作業員L 2代目（FORM_AREA_NOTE）: エリアの元の言い方と読み（条件欄に出すだけ・返信の材料 formatConditions には入れない） */
  desired_area_note?: string | null;
  desired_area_note_fp?: string | null;
  id: string;
  customer_name: string;
  status?: string | null;
  last_property_sent_at?: string | null;
  /** 物件を確認した日時（更新日の自動計算は送った日と確認した日の新しい方・rp-update-days.ts） */
  property_viewed_at?: string | null;
  desired_area?: string | null;
  floor_plan?: string | null;
  rent_min?: number | null;
  rent_max?: number | null;
  move_in_time?: string | null;
  walk_minutes?: number | null;
  preferences?: string | null;
  ng_points?: string | null;
  other_requests?: string | null;
  building_age?: number | null;
  /** 入居人数（2026-10-02・条件ヒアリングの ⑨ご入居人数） */
  occupants?: number | null;
  initial_cost_limit?: number | null;
  additional_conditions?: string | null;
  ai_summary?: string | null;
  // ── 物件検索（Chrome拡張ブリッジ）用の追加カラム ──
  floor_area_min?: number | null;
  floor_area_max?: number | null;
  pet?: boolean | null;
  rp_update_days?: number | null;
};

// ── 物件検索ステータス（customers/page.tsx と同一定義） ──
// noext = 60秒 pending のまま（PC拡張が起動していない可能性）
// timeout = 6分経過しても done/error に到達しない（拡張クラッシュ・PC停止等）
type ScrapeCompareStatus = "idle" | "queued" | "running" | "done" | "error" | "noext" | "timeout";

// popup.js の parseAreaMin と同一ロジック
// "25㎡以上" / "25平米以上" / "25m2以上" 等の自由記述から面積下限を抽出
function parseAreaMin(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = text.match(/(\d+)\s*(?:平米|㎡|m2|m²)\s*以上/i);
  return m ? Number(m[1]) : null;
}

// 2026-09-25 竹内「更新日も拡張ツールと連動」: 旧 calcRpUpdateDays（送った日だけ・時刻の差）は拡張と食い違っていた
//   → app/lib/rp-update-days.ts の effectiveRpUpdateDays（手で決めた値 → 送った日と確認した日の新しい方・JST の日付）に1本化

// popup.js preloadAdjForm のペット判定と同一ロジック: pet=null時は自由記述フォールバック
function resolvePetOk(c: PropertyCustomerRow): boolean {
  if (c.pet === true) return true;
  if (c.pet === false) return false;
  const petFields = [c.preferences, c.other_requests, c.additional_conditions].filter(Boolean).join(" ");
  return /ペット|pet/i.test(petFields);
}

// 建物構造トークン (page-script.js の STRUCTURE_MAP キーと一致。長い順で部分一致誤検出を防ぐ)
const STRUCTURE_TOKENS = [
  "鉄骨鉄筋コンクリート造", "鉄筋コンクリート造", "木造一部RC造",
  "重量鉄骨造", "軽量鉄骨造", "SRC造", "鉄骨造", "RC造", "SRC", "S造", "RC", "木造",
];

// 自由記述から建物構造希望を抽出。否定表現(木造NG等)は除外（フィルターが反転するため）
function parseStructureTypes(...texts: (string | null | undefined)[]): string[] {
  let joined = texts.filter(Boolean).join("、");
  if (!joined) return [];
  const found: string[] = [];
  for (const tok of STRUCTURE_TOKENS) {
    const idx = joined.indexOf(tok);
    if (idx === -1) continue;
    const after = joined.slice(idx + tok.length, idx + tok.length + 6);
    joined = joined.split(tok).join(" ");
    if (/^(は|も)?(NG|ＮＧ|以外|不可|×|避け|嫌|ダメ|だめ)/.test(after)) continue;
    found.push(tok);
  }
  return found;
}

// 物件検索: /api/resolve-search-conditions で事前解決済みのフィールド群
type ResolvedSearchConditions = {
  station_names: string[];
  route_ids: string[];           // リアプロ用 route_id
  itandi_line_names: string[];   // itandi 用路線名（正式形式）
  reins_line_names: string[];    // レインズ用路線名
  city_codes: string[];
  detail_ward: string | null;
  detail_area: string | null;
  unknown_tokens: string[];
  rent_max_resolved?: number | null;
  building_age_resolved?: number | null;
  is_wide?: boolean;
};

// generate-reply に渡す構造化条件（未取得項目の計算用）
type CustomerStructuredForGen = {
  move_in_time: string | null;
  rent_max: number | null;
  desired_area: string | null;
  walk_minutes: number | null;
  floor_plan: string | null;
  initial_cost_limit: number | null;
  building_age: number | null;
  other_requests: string | null;
};

// 物件出しステータス（売上サポのStatusと対応）
const PROPERTY_STATUS_LABELS: Record<string, string> = {
  new_inquiry: "新規",
  hot: "毎日",
  property_search: "物件出し",
  pending: "検討中",
};
const PROPERTY_STATUS_COLORS: Record<string, string> = {
  new_inquiry: "bg-red-100 text-red-700",
  hot: "bg-orange-100 text-orange-700",
  property_search: "bg-blue-100 text-blue-700",
  pending: "bg-gray-100 text-gray-400",
};
function propertyNeedsAction(status: string, lastSentAt?: string | null): boolean {
  if (status === "pending") return false;
  if (status === "new_inquiry") return true;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (status === "hot") return !lastSentAt || new Date(lastSentAt) < todayStart;
  if (status === "property_search") {
    if (!lastSentAt) return true;
    return (now.getTime() - new Date(lastSentAt).getTime()) / 86400000 >= 3;
  }
  return false;
}

function parseCondLogLine(text: string): { isLog: boolean; content: string } {
  return /^【[^】]*】/.test(text) ? { isLog: true, content: text.replace(/^【[^】]*】/, "").trim() } : { isLog: false, content: text };
}

// パターン付き行解析（[MM/DD HH:MM|pattern] 形式・後方互換あり）
type CondPatternType = "add" | "change" | "exclude" | "url" | "format" | "auto" | null;
function parseCondLine(line: string): { isLog: boolean; timestamp: string; pattern: CondPatternType; content: string } {
  // 反映済みログ行: 【YYYY/MM/DD反映済み】...
  if (/^【[^】]*】/.test(line)) {
    const content = line.replace(/^【[^】]*】/, "").trim();
    const pmatch = content.match(/^\[([^\]|]+)(?:\|(\w+))?\]\s*(.*)/);
    return pmatch
      ? { isLog: true, timestamp: pmatch[1], pattern: (pmatch[2] ?? null) as CondPatternType, content: pmatch[3] }
      : { isLog: true, timestamp: "", pattern: null, content };
  }
  // 通常行: [MM/DD HH:MM|pattern] content  または旧フォーマット [MM/DD HH:MM] content
  const match = line.match(/^\[([^\]|]+)(?:\|(\w+))?\]\s*(.*)/);
  if (match) {
    return { isLog: false, timestamp: match[1], pattern: (match[2] ?? null) as CondPatternType, content: match[3] };
  }
  return { isLog: false, timestamp: "", pattern: null, content: line };
}

const PATTERN_CFG: Record<NonNullable<CondPatternType>, { label: string; badge: string; defaultMode: "add" | "replace" }> = {
  add:     { label: "AI: 追加",  badge: "bg-blue-100 text-blue-700 border-blue-300",     defaultMode: "add" },
  change:  { label: "AI: 変更",  badge: "bg-amber-200 text-amber-800 border-amber-400",  defaultMode: "replace" },
  exclude: { label: "AI: 除外",  badge: "bg-red-100 text-red-700 border-red-300",         defaultMode: "replace" },
  url:     { label: "URL条件",   badge: "bg-sky-100 text-sky-700 border-sky-300",         defaultMode: "add" },
  format:  { label: "条件受信",  badge: "bg-green-100 text-green-700 border-green-300",   defaultMode: "replace" },
  auto:    { label: "自動反映",  badge: "bg-indigo-100 text-indigo-700 border-indigo-300", defaultMode: "replace" },
};

// 確定履歴タイムライン（条件パネル下部に折りたたみ表示）
function ConditionHistory({ additionalConditions }: { additionalConditions: string | null }) {
  const [open, setOpen] = useState(false);
  if (!additionalConditions) return null;

  const logLines = additionalConditions.split("\n")
    .filter((l) => l.trim())
    .map(parseCondLine)
    .filter((l) => l.isLog);

  if (logLines.length === 0) return null;

  const PATTERN_ICON: Record<string, string> = { add: "＋", change: "↺", exclude: "✕", url: "🔗" };

  return (
    <div className="mt-1">
      <button onClick={() => setOpen((v) => !v)} className="text-[10px] text-gray-400 underline">
        {open ? "▲ 確定履歴を閉じる" : `▼ 確定履歴 (${logLines.length}件)`}
      </button>
      {open && (
        <div className="mt-1 space-y-0.5 border-l-2 border-gray-200 pl-2">
          {logLines.slice(-5).reverse().map((l, i) => (
            <div key={i} className="rounded bg-gray-50 px-2 py-0.5">
              <div className="flex items-center gap-1">
                {l.pattern && (
                  <span className="text-[9px] text-gray-400">{PATTERN_ICON[l.pattern] ?? "・"}</span>
                )}
                <span className="text-[9px] text-gray-400">{l.timestamp}</span>
              </div>
              <p className="text-[11px] text-gray-600 leading-snug">{l.content}</p>
            </div>
          ))}
          {logLines.length > 5 && <p className="text-[9px] text-gray-400">（最新5件のみ表示）</p>}
        </div>
      )}
    </div>
  );
}
function stripMarkdown(text: string): string {
  return text
    .replace(/^#{1,6}\s+/gm, "")          // ## 見出し
    .replace(/\*\*(.+?)\*\*/g, "$1")      // **太字**
    .replace(/\*(.+?)\*/g, "$1")          // *斜体*
    .replace(/^[-*]\s+/gm, "・")          // - 箇条書き
    .replace(/^---+$/gm, "")              // 水平線
    .replace(/`(.+?)`/g, "$1")            // `コード`
    .replace(/\n{3,}/g, "\n\n")           // 連続改行を圧縮
    .trim();
}
function fmtLogDate(): string {
  const d = new Date();
  return `${d.getFullYear()}/${String(d.getMonth()+1).padStart(2,"0")}/${String(d.getDate()).padStart(2,"0")}`;
}

function formatConditions(customer: PropertyCustomerRow): string {
  const lines: string[] = [];
  if (customer.desired_area) lines.push(`\u30a8\u30ea\u30a2: ${customer.desired_area}`);
  if (customer.floor_plan) lines.push(`\u9593\u53d6\u308a: ${customer.floor_plan}`);
  const rentParts: string[] = [];
  if (customer.rent_min) rentParts.push(`${customer.rent_min / 10000}\u4e07\u5186\u301c`);
  if (customer.rent_max) rentParts.push(`${customer.rent_max / 10000}\u4e07\u5186\u4ee5\u5185`);
  if (rentParts.length > 0) lines.push(`\u5bb6\u8cc3: ${rentParts.join("")}`);
  if (customer.walk_minutes) lines.push(`\u99c5\u5f92\u6b69: ${customer.walk_minutes}\u5206\u4ee5\u5185`);
  if (customer.move_in_time) lines.push(`\u5165\u5c45: ${customer.move_in_time}`);
  if (customer.building_age) lines.push(`\u7bc9\u5e74\u6570: ${customer.building_age}\u5e74\u4ee5\u5185`);
  if (customer.occupants) lines.push(`入居人数: ${customer.occupants}名`); // 2026-10-02 条件ヒアリング ⑨・申込の同居人の判定（co-resident）
  if (customer.preferences) lines.push(`\u5e0c\u671b: ${customer.preferences}`);
  if (customer.ng_points) lines.push(`NG: ${customer.ng_points}`);
  if (customer.other_requests) lines.push(`\u305d\u306e\u4ed6: ${customer.other_requests}`);
  if (customer.additional_conditions) {
    const cleanAdditional = customer.additional_conditions
      .split("\n")
      .map((line) => line.replace(/^\u3010[^\u3011]*\u3011/, "").trim())
      .filter(Boolean)
      .join("\u3001");
    if (cleanAdditional) lines.push(`\u8ffd\u52a0\u6761\u4ef6: ${cleanAdditional}`);
  }
  return lines.join("\n");
}

// \u6761\u4ef6\u30d1\u30cd\u30eb\u300c\u7269\u4ef6\u691c\u7d22\u300d\u30dc\u30bf\u30f3\u7528: lc \u306e structured \u6761\u4ef6\u3092 Chrome\u62e1\u5f35 autofill \u5f62\u5f0f\u306b\u5909\u63db\u3059\u308b
function lcToSearchConditions(lc: {
  structured?: CustomerStructuredForGen | null;
}) {
  const s = lc.structured ?? ({} as Partial<CustomerStructuredForGen>);
  return {
    rent_max:     s.rent_max     ?? null,
    rent_min:     null as number | null,
    walk_minutes: s.walk_minutes ?? null,
    building_age: s.building_age ?? null,
    floor_plan:   s.floor_plan   ?? null,
    areas:        s.desired_area ? [s.desired_area] : ([] as string[]),
    lines:        [] as string[],
    stations:     [] as string[],
    prefecture:   null as string | null,
    city:         null as string | null,
  };
}

// \u9023\u7d9a\u753b\u50cf\u30e1\u30c3\u30bb\u30fc\u30b8\u30921\u4ef6\u306b\u307e\u3068\u3081\u3066\u30b0\u30ea\u30c3\u30c9\u8868\u793a\u3059\u308b\uff08LINE\u98a8\uff09
// \u540c\u4e00\u9001\u4fe1\u8005\u30fb30\u79d2\u4ee5\u5185\u30fb[\u753b\u50cf]\u30c6\u30ad\u30b9\u30c8\u306e\u307f \u2192 imageUrl\u3092JSON\u914d\u5217\u306b\u7d71\u5408
function groupImageMessages(messages: Message[]): Message[] {
  const result: Message[] = [];
  let i = 0;
  const isImgOnly = (m: Message) => !!m.imageUrl && (m.text === "[\u753b\u50cf]" || m.text === "");
  const extractUrls = (url: string): string[] => {
    try { return url.startsWith("[") ? (JSON.parse(url) as string[]) : [url]; }
    catch { return [url]; }
  };
  while (i < messages.length) {
    const msg = messages[i];
    if (isImgOnly(msg)) {
      const urls = extractUrls(msg.imageUrl!);
      const sender = msg.sender;
      let j = i + 1;
      while (j < messages.length && urls.length < 9) {
        const nxt = messages[j];
        const diff = Math.abs(
          new Date(nxt.rawCreatedAt || "").getTime() -
          new Date(messages[j - 1].rawCreatedAt || "").getTime()
        );
        if (isImgOnly(nxt) && nxt.sender === sender && diff < 30000) {
          urls.push(...extractUrls(nxt.imageUrl!));
          j++;
        } else break;
      }
      result.push({ ...msg, imageUrl: urls.length === 1 ? urls[0] : JSON.stringify(urls) });
      i = j;
    } else {
      result.push(msg);
      i++;
    }
  }
  return result;
}

const URL_REGEX = /(https?:\/\/[^\s\u3000-\u9fff\uff00-\uffef]+)/g;

// 中7: 学習ログ（learn-action-patterns）用の顧客メッセージ要約。
// URLは n-gram 学習・過去例プロンプトを汚染するため、150字に切る前に除去する
function summarizeForLearning(msg: string): string {
  return msg.replace(/https?:\/\/\S+/g, "").trim().slice(0, 150);
}

function isVideoUrl(url: string) {
  return /\.(mp4|mov|webm|m4v)(\?|$)/i.test(url);
}

function renderTextWithLinks(text: string) {
  const parts = text.split(URL_REGEX);
  return parts.map((part, i) => {
    if (URL_REGEX.test(part)) {
      URL_REGEX.lastIndex = 0;
      return (
        <a key={i} href={part} target="_blank" rel="noopener noreferrer"
          className="text-[#1565C0] underline break-all">
          {part}
        </a>
      );
    }
    return part;
  });
}

/** 最初に一覧を出す件数・スクロールで足す件数（2026-09-21 竹内「公式LINEのように下までいかな読み取らん形に」） */
const FIRST_PAGE_CONVERSATIONS = 40;
// 2026-10-06 ⑫ 竹内「LINEツールからaixツールに…切り替える際にストレスかからないように」: 下のタブで戻ってきた時は
//   前に読んだ一覧（page-cache・画面をまたいで残る）をすぐ出し、裏で差分だけ読む（旧は戻るたびに 40件→全件・物件顧客を読み直していた）
const LINE_LIST_CACHE_KEY = "line:list";
const LINE_LIST_CACHE_MAX_AGE_MS = 30 * 60_000;
type LineListCache = {
  conversations: Conversation[]; selectedId: string; linkedCustomerMap: Record<string, unknown>; lastCustomerAt: Record<string, string>;
  postApply: string[]; hot: string[]; flagged: string[]; linkedLineUserIds: string[]; hasMore: boolean; lastFullAt: number | null; lastPollAt: number | null;
};
const lineListCache = (): LineListCache | null => cacheGet<LineListCache>(LINE_LIST_CACHE_KEY, LINE_LIST_CACHE_MAX_AGE_MS)?.value ?? null;
const LIST_RENDER_STEP = 40;

/**
 * DB の会話の行 → 一覧の1件（一覧の最初の40件と全件の読み込みで同じ関数を使う＝表示が食い違わない）。
 * relatedMessages が空の時（最初の40件はメッセージを読まない）は DB の last_message / last_sender をそのまま使う。
 */
function conversationRowToItem(conversation: SupabaseConversationRow, relatedMessages: Message[]): Conversation {
  const latestMsg = relatedMessages.length > 0 ? relatedMessages[relatedMessages.length - 1] : null;
  const lastMessage = latestMsg?.text || conversation.last_message || "メッセージなし";
  const lastSender = latestMsg?.sender || conversation.last_sender || undefined;
  const latestMsgTime = latestMsg?.rawCreatedAt || null;
  const dbUpdatedAt = conversation.updated_at || null;
  const effectiveUpdatedAt =
    latestMsgTime && (!dbUpdatedAt || latestMsgTime > dbUpdatedAt) ? latestMsgTime : (dbUpdatedAt || undefined);
  return {
    id: String(conversation.id),
    customerName: conversation.customer_name || "名称未設定",
    lastMessage,
    lastSender,
    status: conversation.status || "hearing",
    lineUserId: conversation.line_user_id,
    sendBlockedReason: conversation.send_blocked_reason ?? null,
    callName: conversation.call_name ?? null,
    callTappedAt: conversation.call_tapped_at ?? null,
    profileImageUrl: conversation.profile_image_url || undefined,
    updatedAt: effectiveUpdatedAt,
    account: conversation.account || undefined,
    propertyCustomerId: conversation.property_customer_id || undefined,
    isPostApply: conversation.is_post_apply ?? false,
    isHot: conversation.is_hot ?? false,
    isFlagged: conversation.is_flagged ?? false,
    hasViewed: conversation.has_viewed ?? false,
    aiDraft: stripInternalTagsOrNull(conversation.ai_draft ?? null),
    suggestedAixMeta: conversation.suggested_aix_meta ?? null,
    suggestedNextAix: conversation.suggested_next_aix ?? null,
    messages: relatedMessages,
  };
}

/** 2026-10-23 RT_LEAN: 行の「画面が使う列の指紋・下書きの印・電話の印」 */
function rowInfoOf(r: SupabaseConversationRow): { fp: string | null; draftSig: string | null; call: string | null } {
  const rec = r as unknown as Record<string, unknown>;
  return { fp: convUiFingerprint(rec), draftSig: convDraftSignature(rec), call: r.call_tapped_at ?? null };
}

function formatTime(dateString: string) {
  const date = new Date(dateString);
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

function formatListTime(dateString?: string) {
  if (!dateString) return "";
  const date = new Date(dateString);
  const now = new Date();

  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isSameDay) {
    return formatTime(dateString);
  }

  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export default function Home() {
  const [conversations, setConversations] = useState<Conversation[]>(() => lineListCache()?.conversations ?? []);
  const [selectedId, setSelectedId] = useState<string>(() => lineListCache()?.selectedId ?? "");
  const [replyDraft, setReplyDraft] = useState("");
  // A-6: テキストエリア表示テキストのソース排他管理（AI下書き / ✨最適化 / 手動=null）
  const [displaySource, setDisplaySource] = useState<"ai_draft" | "optimized" | null>(null);
  const draftIsAi = displaySource !== null; // AI生成の下書きがテキストエリアに入っているか（displaySourceから導出）
  const [replyQuality, setReplyQuality] = useState<{ auto_ok: boolean; is_applying_docs: boolean } | null>(null); // B-2: AI文案の品質判定バッジ
  // 最終チェック（前頭前野モデル・3重チェック）: 生成時の結果を保持し、送信時にハッシュ照合で再利用する
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
  // 送信確認モーダルに表示するblock指摘（最終チェック起因でモーダルを開いた場合のみ非null）
  const [checkModalIssues, setCheckModalIssues] = useState<CheckIssue[] | null>(null);
  // モーダルの「送信する」からの再実行時は再チェックせず送信を続行するフラグ
  const finalCheckSkipRef = useRef(false);
  // 送信時チェック中の二重実行防止（チェックの2.8s待ちの間の連打ガード）
  const finalCheckBusyRef = useRef(false);
  type KeptAixState = { action: string; note: string; source?: string; enforcement_level?: "required" | "recommended" | "optional"; closing_strategy?: string; template_hint?: string; analyzed_msg_ts?: string | null; turn_ts?: string | null };
  const [suggestedAix, setSuggestedAixRaw] = useState<KeptAixState | null>(null); // AIドラフト生成時のスタッフ向けガイドメモ
  // 2026-09-27 AIX のボタンのズレ（B）: 生成で届いた控え（SUGGESTED_AIX・aix_required）は analyzed_msg_ts を持たず、
  //   鮮度を見ずに次のお客様の発言の後も点滅・帯を出していた → 控えた時の最新のお客様の発言の時刻（turn_ts）を付ける
  const latestCustTsRef = useRef<string | null>(null);
  const setSuggestedAix = useCallback((v: KeptAixState | null) => {
    setSuggestedAixRaw(v ? { ...v, turn_ts: v.analyzed_msg_ts ?? latestCustTsRef.current } : null);
  }, []);
  const [draftNoEmoji, setDraftNoEmoji] = useState(false); // 絵文字なしモード
  const [draftOrigText, setDraftOrigText] = useState(""); // 絵文字なし切替前の原文（復元用）
  const [extraDraftMessages, setExtraDraftMessages] = useState<Array<{text: string; delaySec: number}>>([]);
  const multiSendTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  // 2通目専用タイマー（extrasのclearTimeoutに巻き添えされないよう分離）
  const secondMsgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // アンマウント時に全送信タイマーを解除（ページ遷移後の見えない送信・二重送信を防止）
  useEffect(() => {
    return () => {
      if (secondMsgTimerRef.current) {
        clearTimeout(secondMsgTimerRef.current);
        secondMsgTimerRef.current = null;
      }
      multiSendTimersRef.current.forEach((t) => clearTimeout(t));
      multiSendTimersRef.current = [];
    };
  }, []);
  // A-1: テンプレート一覧のSSoT（fetch責務を親に一本化。モーダルには templates + onRefresh を渡す）
  const [templateCache, setTemplateCache] = useState<CachedTemplate[]>([]);
  const fetchTemplates = useCallback(async () => {
    try {
      const res = await fetch("/api/templates");
      if (!res.ok) throw new Error(`fetch failed: ${res.status}`);
      const data = await res.json() as { ok: boolean; templates: CachedTemplate[] };
      if (data.ok) setTemplateCache(data.templates);
    } catch (e) {
      console.error("[fetchTemplates] テンプレート取得失敗:", e);
    }
  }, []);
  // 初回マウント時にプリフェッチ（初回モーダルオープンから即時表示にする）
  useEffect(() => { void fetchTemplates(); }, [fetchTemplates]);
  const pendingSecondMsgRef = useRef<{ type: string; delay: number } | null>(null);
  // 2026-10-28 竹内さん #30（ひめの 10/28）: 下書きの2通目・3通目を押したら大きな編集の画面で直せる（NEXT_PUBLIC_EXTRA_DRAFT_EDIT=on）
  const [extraEditIdx, setExtraEditIdx] = useState<number | null>(null);
  const extraDraftEditOn = (process.env.NEXT_PUBLIC_EXTRA_DRAFT_EDIT ?? "").trim().toLowerCase() !== "off";
  const [splitLoading, setSplitLoading] = useState(false);
  const [textareaHeightPx, setTextareaHeightPx] = useState(22);
  const [aiDraftExpanded, setAiDraftExpanded] = useState(false);
  const [pageLoading, setPageLoading] = useState(() => !lineListCache());
  const [generating, setGenerating] = useState(false);
  const [undoCondLoading, setUndoCondLoading] = useState(false); // 2026-10-06 ⑫ 条件の「元に戻す」
  const [hasMoreConversations, setHasMoreConversations] = useState(() => lineListCache()?.hasMore ?? false);
  const [loadingMoreConv, setLoadingMoreConv] = useState(false);
  // 2026-09-21 竹内「公式LINEのように下までスクロールしたときに読み取られる形に」:
  //   一覧は336行を一度に全部描いていた（1行ごとにバッジ・画像があるのでスマホで重い）。
  //   最初は40行だけ描き、一番下が見えたら40行ずつ足す（データは全件持っているので件数・検索・絞り込みは変わらない）
  const [listRenderCount, setListRenderCount] = useState(LIST_RENDER_STEP);
  const listSentinelObserver = useRef<IntersectionObserver | null>(null);
  const listSentinelRef = useCallback((el: HTMLDivElement | null) => {
    listSentinelObserver.current?.disconnect();
    if (!el) return;
    listSentinelObserver.current = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setListRenderCount((n) => n + LIST_RENDER_STEP);
    }, { rootMargin: "400px" });
    listSentinelObserver.current.observe(el);
  }, []);
  const [patternLoading, setPatternLoading] = useState(false);
  const [patternDrafts, setPatternDrafts] = useState<{ angle: string; label: string; text: string }[]>([]);
  const [showPatternSheet, setShowPatternSheet] = useState(false);
  const [draftPreparing, setDraftPreparing] = useState(false);
  const [draftRetryConvId, setDraftRetryConvId] = useState<string | null>(null);
  // 2026-09-24 反証: 再生成バナーの理由（fail_limit＝失敗 / night_defer＝22〜9時は自動作成を止めている）。文言を分ける
  const [draftRetryReason, setDraftRetryReason] = useState<"fail_limit" | "night_defer" | null>(null);
  const [sending, setSending] = useState(false);
  const [starredMsgIds, setStarredMsgIds] = useState<Set<string>>(new Set());
  const [statusSaving, setStatusSaving] = useState(false);
  const [error, setError] = useState("");
  // 2026-10-23 送信の二重防止（send-idempotency.ts）: 送信1回ごとの印（UUID）。押し直しでも同じ印 → LINE が二重に届けない。
  //   文は「会話＋文」、画像は「会話＋ファイル」ごと。届いたと分かったら消す（同じ文を後でわざと送る時は新しい印）。
  //   画像は上げ直さない（同じ URL で押し直す）
  const textSendIdRef = useRef<{ key: string; id: string } | null>(null);
  const imageSendRef = useRef<Map<string, { id: string; url: string | null }>>(new Map());
  // 2026-10-23 AIX・電話ボタン・AIX の2通目など、入力欄を持たない送信の印（同じ中身の押し直しだけ同じ印・届いたら消す・10分で捨てる）
  const aixSendBookRef = useRef(new SendIdBook());
  // 文が届くまで残す印（会話ごと・画像と電話ボタン）。文が届いたら releaseComposeKeys で消す（帳簿の10分でも消える）
  const composeHeldKeysRef = useRef<Map<string, Set<string>>>(new Map());
  // 返事が来なかった送信（届いたか分からない）の時だけ、エラーの「再試行」を「同じ印で送り直す」にする
  const [sendRetryable, setSendRetryable] = useState(false);
  // 返事は遅れたが、同じ印で確かめたら届いていた時の知らせ
  const [sendNotice, setSendNotice] = useState("");
  // 2026-11-03 ⑦ 下書きと違う文を送った直後に理由を1回押してもらう（任意・20秒で消える）
  const [staffReasonAsk, setStaffReasonAsk] = useState<{ logId: string; cid: string } | null>(null);
  const closeStaffReason = useCallback(() => setStaffReasonAsk(null), []);
  const [showStatusMenu, setShowStatusMenu] = useState(false);
  const [showAixMenu, setShowAixMenu] = useState(false);
  const [showAixHotPanel, setShowAixHotPanel] = useState(false);
  const [suggestedAixAction, setSuggestedAixAction] = useState<string | null>(null);
  const [showCondPanel, setShowCondPanel] = useState(false);
  const [aixInspectLabel, setAixInspectLabel] = useState<string | null>(null);
  const [activeAixFlow, setActiveAixFlow] = useState<string | null>(null);
  const [showPropertyPicker, setShowPropertyPicker] = useState(false);
  const [aixInitialIsNewArrival, setAixInitialIsNewArrival] = useState(false);
  const [aixInitialPickupType, setAixInitialPickupType] = useState<"新規ピックアップ" | "継続ピックアップ" | "条件広げピックアップ" | "新着1件" | "代替ピックアップ" | "現状伝えて1件" | null>(null);
  const propertyPickerOpenFnRef = useRef<"direct" | "withImage">("direct");
  const [showGroupFilter, setShowGroupFilter] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>(() => {
    try { return sessionStorage.getItem("statusFilter") || "all"; } catch { return "all"; }
  });
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  // 2026-10-06 ⑫ 本文の検索は DB 側（search_conversation_ids_by_message）。打ち終わって 300ms 後に1回
  const [messageSearchHit, setMessageSearchHit] = useState<{ q: string; ids: Set<string> } | null>(null);
  useEffect(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    if (!q) { setMessageSearchHit(null); return; }
    let cancelled = false;
    const t = setTimeout(() => {
      void supabase.rpc("search_conversation_ids_by_message", { q, max_n: 500 }).then(({ data, error }) => {
        if (cancelled || error || !data) return;
        setMessageSearchHit({ q, ids: new Set((data as Array<{ conversation_id: string }>).map((r) => String(r.conversation_id))) });
      });
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [deferredSearchQuery]);
  const [showAccountSwitcher, setShowAccountSwitcher] = useState(false);
  const [currentAccount, setCurrentAccount] = useState<{ id: string; name: string; icon: string; profileImage?: string }>(() => {
    if (typeof window === "undefined") return { id: "sumora", name: "スモラ", icon: "🦄" };
    const DEFAULT_PROFILE = { id: "sumora", name: "スモラ", icon: "🦄", profileImage: "/icon-192.png" };
    try {
      const saved = localStorage.getItem("sumora_account_profile");
      return saved ? JSON.parse(saved) : DEFAULT_PROFILE;
    } catch {
      return DEFAULT_PROFILE;
    }
  });
  const accountImageInputRef = useRef<HTMLInputElement | null>(null);
  const [mobileView, setMobileView] = useState<"list" | "chat">("list");
  const [inputFocused, setInputFocused] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);
  const [viewportTop, setViewportTop] = useState(0);
  const [pullStartY, setPullStartY] = useState(0);
  const [isPulling, setIsPulling] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const chatSwipeStart = useRef<{ x: number; y: number } | null>(null);
  const [chatSwipeDelta, setChatSwipeDelta] = useState(0);
  const swipeBlockClickRef = useRef(false); // スワイプ直後の合成クリックをブロック

  const [selectedImageFiles, setSelectedImageFiles] = useState<File[]>([]);
  const [selectedImagePreviews, setSelectedImagePreviews] = useState<string[]>([]);
  const [aixModalType, setAixModalType] = useState<AixActionType | null>(null);
  const [aixInitialFile, setAixInitialFile] = useState<File | null>(null);
  // 2026-10-01: 見積書作成から戻った時、AIX【物件オススメ】の ③見積書 にセットする画像
  const [aixInitialEstimateFile, setAixInitialEstimateFile] = useState<File | null>(null);
  const [delayedSendCountdown, setDelayedSendCountdown] = useState(0);
  const delayedSendIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const delayedSendTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [templateInitialSearch, setTemplateInitialSearch] = useState("");
  const [pendingAixFocusPoints, setPendingAixFocusPoints] = useState<string[]>([]);
  const [pendingTemplateSource, setPendingTemplateSource] = useState<{ id?: string; name: string; category: string } | null>(null);
  const [pendingTemplateStructure, setPendingTemplateStructure] = useState<Array<{ label: string; text: string }> | null>(null);
  const [pendingTemplateSample, setPendingTemplateSample] = useState<string | null>(null);
  const [suggest2ndHandMap, setSuggest2ndHandMap] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(sessionStorage.getItem("suggest2ndHandMap") || "{}") as Record<string, boolean>; } catch { return {}; }
  });
  const [suggestPropertySendMap, setSuggestPropertySendMap] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(sessionStorage.getItem("suggestPropertySendMap") || "{}") as Record<string, boolean>; } catch { return {}; }
  });
  const [dismissedPropertySendIds, setDismissedPropertySendIds] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedPropertySendIds") || "[]") as string[]); } catch { return new Set(); }
  });
  // estimate_sheet 後の申込AIX誘導バナー（見積書送付後 → 次は申込へ！）
  const [suggestApplicationPushMap, setSuggestApplicationPushMap] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(sessionStorage.getItem("suggestApplicationPushMap") || "{}") as Record<string, boolean>; } catch { return {}; }
  });
  const [dismissedApplicationPushIds, setDismissedApplicationPushIds] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedApplicationPushIds") || "[]") as string[]); } catch { return new Set(); }
  });
  const [suggestPropertyRecommendMap, setSuggestPropertyRecommendMap] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(sessionStorage.getItem("suggestPropertyRecommendMap") || "{}") as Record<string, boolean>; } catch { return {}; }
  });
  const [dismissedPropertyRecommendIds, setDismissedPropertyRecommendIds] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedPropertyRecommendIds") || "[]") as string[]); } catch { return new Set(); }
  });
  // property_recommendation 送信直後に「AIX 物件オススメ続ける」バナーを出す（P4.5）
  const [suggestPropertyRecommendFollowupMap, setSuggestPropertyRecommendFollowupMap] = useState<Record<string, boolean>>({});
  const [suggestViewingTemplateMap, setSuggestViewingTemplateMap] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(sessionStorage.getItem("suggestViewingTemplateMap") || "{}") as Record<string, boolean>; } catch { return {}; }
  });
  const [dismissedViewingTemplateIds, setDismissedViewingTemplateIds] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedViewingTemplateIds") || "[]") as string[]); } catch { return new Set(); }
  });
  const [dismissedViewingInviteIds, setDismissedViewingInviteIds] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedViewingInviteIds") || "[]") as string[]); } catch { return new Set(); }
  });
  const [dismissedMeetingPlaceIds, setDismissedMeetingPlaceIds] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedMeetingPlaceIds") || "[]") as string[]); } catch { return new Set(); }
  });
  const [dismissedNewListingIds, setDismissedNewListingIds] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedNewListingIds") || "[]") as string[]); } catch { return new Set(); }
  });
  const [dismissedViewingSpecificIds, setDismissedViewingSpecificIds] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedViewingSpecificIds") || "[]") as string[]); } catch { return new Set(); }
  });
  const [aixInitViewingSpecific, setAixInitViewingSpecific] = useState(false);
  const [aixInitViewingVacancy, setAixInitViewingVacancy] = useState(false);
  const [showViewingPicker, setShowViewingPicker] = useState(false);
  // 電話するピッカー（電話をかける／電話終了後・2026-09-15 竹内・H 事例）
  const [showPhonePicker, setShowPhonePicker] = useState(false);
  const [suggestedViewingMode, setSuggestedViewingMode] = useState<"通常" | "退去予定物件" | "内覧日指定あり" | "日程変更" | null>(null);
  // 追客ピッカー
  const [showFollowupPicker, setShowFollowupPicker] = useState(false);
  const [aixInitFollowupSubMode, setAixInitFollowupSubMode] = useState<"apply_supplement" | "search_continue" | null>(null);
  // 内覧誘導ピッカー
  const [showViewingGuidePicker, setShowViewingGuidePicker] = useState(false);
  const [viewingGuideProperties, setViewingGuideProperties] = useState<Array<{name: string; roomNumber: string}>>([{name:"",roomNumber:""},{name:"",roomNumber:""},{name:"",roomNumber:""}]);
  const [viewingGuideImagePreviews, setViewingGuideImagePreviews] = useState<string[]>(["","",""]);
  const [viewingGuideOcrLoadings, setViewingGuideOcrLoadings] = useState<boolean[]>([false,false,false]);
  const [viewingGuideLoading, setViewingGuideLoading] = useState(false);
  const [viewingGuideResult, setViewingGuideResult] = useState<{ type: "available" | "vacating"; vacateDate: string; text: string } | null>(null);
  const [viewingGuideAdaptLoading, setViewingGuideAdaptLoading] = useState(false);
  const viewingGuideImageRef = useRef<HTMLInputElement | null>(null);
  const viewingGuideUploadIdxRef = useRef<number>(0);
  // H1: 「会話を合わせる」adapt結果（手修正前）を送信時の差分学習に使うワンショットref
  const adaptedGreetingRef = useRef<string | null>(null);
  // 「会話を合わせる」結果への👍/👎フィードバック
  const [viewingAdaptFeedbackSent, setViewingAdaptFeedbackSent] = useState(false);
  const [viewingAdaptFeedbackBad, setViewingAdaptFeedbackBad] = useState(false);
  const [viewingAdaptFeedbackComment, setViewingAdaptFeedbackComment] = useState("");
  const [viewingAdaptFeedbackSending, setViewingAdaptFeedbackSending] = useState(false);
  const [showCompletePicker, setShowCompletePicker] = useState(false);
  const [showAixManual, setShowAixManual] = useState(false);
  const [showPropertySendPicker, setShowPropertySendPicker] = useState(false);
  const [suggestedPropertySendMode, setSuggestedPropertySendMode] = useState<"normal" | "new_arrival" | "widen" | "alternative" | null>(null);
  const [showEstimatePicker, setShowEstimatePicker] = useState(false);
  const [suggestedEstimateMode, setSuggestedEstimateMode] = useState<"single" | "multi" | null>(null);
  const [aixInitEstimateMulti, setAixInitEstimateMulti] = useState(false);
  const [showApplicationPicker, setShowApplicationPicker] = useState(false);
  const [suggestedAppMode, setSuggestedAppMode] = useState<"push" | "confirm" | "format" | null>(null);
  const [aixInitAppSubMode, setAixInitAppSubMode] = useState<"push" | "confirm" | "format" | "docs_request" | null>(null);
  const [aixInitAutoConvMatch, setAixInitAutoConvMatch] = useState(false);
  const [showPropertyCheckPicker, setShowPropertyCheckPicker] = useState(false);
  const [suggestedPropertyCheckMode, setSuggestedPropertyCheckMode] = useState<CheckTopic | null>(null);
  const [showDaihyoCheckPicker, setShowDaihyoCheckPicker] = useState(false);
  const [suggestedDaihyoCostMode, setSuggestedDaihyoCostMode] = useState<"initial_cost" | "other" | null>(null);
  const [showKoshoParentPicker, setShowKoshoParentPicker] = useState(false);
  // 2026-10-21 竹内さん C9: 新しいボタン【審査について】の選択肢シート・選んだ審査内容（AixModal に渡す）
  const [showScreeningPicker, setShowScreeningPicker] = useState(false);
  const [aixInitScreeningTopic, setAixInitScreeningTopic] = useState<ScreeningTopic | null>(null);
  const [suggestedKoshoMode, setSuggestedKoshoMode] = useState<"mgmt" | "daihyo" | "owner" | null>(null);
  const [showOwnerCheckPicker, setShowOwnerCheckPicker] = useState(false);
  const [suggestedOwnerCostMode, setSuggestedOwnerCostMode] = useState<"initial_cost" | "other" | null>(null);
  const [aixInitViewingReschedule, setAixInitViewingReschedule] = useState(false);
  const [aixInitInputText, setAixInitInputText] = useState("");
  // 管理会社に確認したピッカー: 選択した確認種別をAIXモーダルへ引き継ぐ
  const [aixInitCheckPattern, setAixInitCheckPattern] = useState<"available" | "unavailable" | "interior_photo" | "vacate_date" | "mgmt_move_in" | "mgmt_initial_cost" | "mgmt_proxy" | "mgmt_two_person" | "mgmt_occupant" | "mgmt_room_hold" | "mgmt_floor_color" | "mgmt_lifeline" | "mgmt_guarantor" | "mgmt_company" | "mgmt_parking" | "mgmt_pet" | "mgmt_equipment" | "mgmt_availability" | "nearby_parking" | "owner_other" | "mgmt_screening" | "mgmt_application_status" | "mgmt_contract_terms" | "mgmt_rent_negotiation" | "mgmt_surroundings" | "room_vacancies" | "sent_equipment" | null>(null);
  // オーナーに確認した（その他）: 中間フォーム用state
  const [showOwnerOtherForm, setShowOwnerOtherForm] = useState(false);
  const [ownerOtherWhat, setOwnerOtherWhat] = useState("");
  const [ownerOtherResult, setOwnerOtherResult] = useState("");
  // 物件成約した（管理会社確認ピッカーのサブ項目）: 中間フォーム用state
  const [showContractedForm, setShowContractedForm] = useState(false);
  const [contractedPropertyName, setContractedPropertyName] = useState("");
  const [contractedRoomNumber, setContractedRoomNumber] = useState("");
  const [contractedImagePreview, setContractedImagePreview] = useState<string | null>(null);
  const [contractedExtractLoading, setContractedExtractLoading] = useState(false);
  const [aixInitSendMode, setAixInitSendMode] = useState<"normal" | "new_arrival" | "widen" | "alternative" | null>(null);
  const [showGreetingViewingPicker, setShowGreetingViewingPicker] = useState(false);
  const [suggestedGreetingMode, setSuggestedGreetingMode] = useState<"before" | "after" | null>(null);
  const [greetingViewingMode, setGreetingViewingMode] = useState<"before" | "after" | null>(null);
  const [greetingViewingDate, setGreetingViewingDate] = useState("");
  const [greetingViewingTime, setGreetingViewingTime] = useState("");
  const [greetingViewingGenerating, setGreetingViewingGenerating] = useState(false);
  const [greetingViewingAutoFilling, setGreetingViewingAutoFilling] = useState(false);
  const [greetingViewingAfterType, setGreetingViewingAfterType] = useState<"apply" | "apply_guide" | "confirm" | "search" | null>(null);
  const [greetingViewingConfirmType, setGreetingViewingConfirmType] = useState<"estimate" | "freeword" | null>(null);
  const [greetingViewingSearchType, setGreetingViewingSearchType] = useState<"new" | "expand" | "change" | null>(null);
  const [greetingViewingPropertyInput, setGreetingViewingPropertyInput] = useState("");
  const [greetingViewingFreeword, setGreetingViewingFreeword] = useState("");
  // 2026-09-15 竹内（yasuki 事例）: 内覧の内容（内覧に行ったスタッフが分かったこと）。お客様には送らず、この後の返信・AIX・ブレインの前提にする
  const [greetingViewingReport, setGreetingViewingReport] = useState("");
  const [greetingViewingReportSaved, setGreetingViewingReportSaved] = useState<string | null>(null);
  // 2026-10-14（37af1885 取りこぼしの無い設計）: 内覧の結果のタップ（気に入った・迷っている・見送り・気になった点・次の動き）。内覧の内容の行に組んで保存（staff-capture.ts）
  const [greetingViewingTaps, setGreetingViewingTaps] = useState<ViewingTaps>({});
  const [aixInitialSendImages, setAixInitialSendImages] = useState<File[]>([]);
  // 2026-09-24: 売上サポから来た時の property_pickups 行 ID（aixInitialSendImages と同じ並び）
  const [aixInitialPickupIds, setAixInitialPickupIds] = useState<number[]>([]);
  const [dismissedEstimateSheetIds, setDismissedEstimateSheetIds] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedEstimateSheetIds") || "[]") as string[]); } catch { return new Set(); }
  });
  // 2026-10-06 竹内「アナウンスの枠でかすぎて画面がつぶれてしまっている」: AIX の説明（brainMeta.note）は2行で畳み、タップで全文
  const [expandedBrainNote, setExpandedBrainNote] = useState(false);
  const [dismissedBrainHintIds, setDismissedBrainHintIds] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedBrainHintIds") || "[]") as string[]); } catch { return new Set(); }
  });
  const [dismissedApplyStep1Ids, setDismissedApplyStep1Ids] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedApplyStep1Ids") || "[]") as string[]); } catch { return new Set(); }
  });
  const [suggestApplyStep2Map, setSuggestApplyStep2Map] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(sessionStorage.getItem("suggestApplyStep2Map") || "{}") as Record<string, boolean>; } catch { return {}; }
  });
  const [dismissedApplyStep2Ids, setDismissedApplyStep2Ids] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedApplyStep2Ids") || "[]") as string[]); } catch { return new Set(); }
  });
  const [templateOpenContext, setTemplateOpenContext] = useState<null | "apply_step1" | "apply_step2" | "viewing_follow" | "next_numbered" | "post_aix" | "chain_next">(null);
  // AIX物件オススメで退去予定が検知されたときに保持（テンプレート一覧ハイライト用）
  const [detectedVacatingDate, setDetectedVacatingDate] = useState<string | null>(null);
  const [suggestNextTemplateMap, setSuggestNextTemplateMap] = useState<Record<string, { num: string; category: string }>>(() => {
    try { return JSON.parse(sessionStorage.getItem("suggestNextTemplateMap") || "{}") as Record<string, { num: string; category: string }>; } catch { return {}; }
  });
  const [dismissedNextTemplateIds, setDismissedNextTemplateIds] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedNextTemplateIds") || "[]") as string[]); } catch { return new Set(); }
  });
  const [pendingNextTemplateInfo, setPendingNextTemplateInfo] = useState<{ num: string; category: string } | null>(null);
  // B5: AIX送信完了後に「同カテゴリのテンプレートを続けて送る」バナーを出す（会話ID → カテゴリ・色・AIXコンテキスト）
  // actionType / sentMessage は「AIおすすめテンプレ」（recommend-templates API）のコンテキストとして使用
  const [postAixTemplateMap, setPostAixTemplateMap] = useState<Record<string, { category: string; color: string; actionType?: string; sentMessage?: string }>>({});
  const [dismissedPostAixTemplateIds, setDismissedPostAixTemplateIds] = useState<Set<string>>(new Set());
  // 2026-10-18 弱い所B-2: ブレインの本質（turn_contract）の控え。下書きを出すと suggested_aix_meta が消えるので、見えた時の物を会話ごとに覚える（鮮度は freshContractAsks が見る）
  const brainContractSeenRef = useRef<Record<string, unknown>>({});
  // 2026-11-06 弱い所 305（作業員7・統括役の決め 案A）: AIX の後に自動で作った下書きは、スタッフが打ち始めたら書かない（上書きしない）
  const staffTypedRef = useRef(false);
  const afterAixAutoFiredRef = useRef<string>("");
  // 2026-09-14 竹内「申込の AIX 押したあとは AIX テンプレートも申込へのところにする」:
  //   会話ごとの最後に送った AIX（DB の aix_usage_logs・72時間以内）。postAixTemplateMap は画面の一時的な状態で、
  //   開き直し・別の端末からの送信では消えるため、テンプレート一覧の初期カテゴリの拠り所をこちらにも持つ
  const [latestAixByConv, setLatestAixByConv] = useState<Record<string, { aixType: string; checkPattern: string | null; at: string; noSecond?: boolean }>>({});
  // CHAIN-2: テンプレ送信後、学習済みシーケンス（recommended_template_sequence）の次テンプレを誘導するバナー（会話ID → 次テンプレID）
  const [chainNextTemplateMap, setChainNextTemplateMap] = useState<Record<string, string>>({});
  const [dismissedChainNextIds, setDismissedChainNextIds] = useState<Set<string>>(new Set());
  // A-2: テンプレートモーダルを閉じる処理の一本化（クローズ時のクリーンアップはここに集約）
  const closeTemplateModal = useCallback(() => {
    setShowTemplateModal(false);
    setTemplateOpenContext(null);
    setPendingNextTemplateInfo(null);
    setTemplateInitialSearch("");
  }, []);
  const [nextActionMap, setNextActionMap] = useState<Record<string, { action: string | null; reason: string; source?: string; params?: NextActionParams; recommendedTemplateId?: string | null; recommendedTemplateSequence?: Array<{ id: string; seq: number }> | null; sub_mode_stats?: Record<string, { rate: number; n: number }> } | null>>({});
  const [dismissedNextActionIds, setDismissedNextActionIds] = useState<Set<string>>(() => {
    try { return new Set<string>(JSON.parse(sessionStorage.getItem("dismissedNextActionIds") || "[]") as string[]); } catch { return new Set(); }
  });
  // 案5: AIX提案バナー✕タップ後に却下理由3択チップを表示する対象の会話ID（nullなら非表示）
  const [dismissReasonFor, setDismissReasonFor] = useState<string | null>(null);
  const [dismissedApplyFormIds, setDismissedApplyFormIds] = useState<Set<string>>(new Set());
  const nextActionFetchingRef = useRef<Set<string>>(new Set());
  // 2026-10-08 竹内「一本化する」: テンプレート一覧の推しをブレインの判断の AIX で引くため、AIX ごとの推奨テンプレを会話ごとに持つ
  const [templateRecByConv, setTemplateRecByConv] = useState<Record<string, Record<string, TemplateRec>>>({});
  // 2026-10-08: 次の一手の重ね呼び（同じ会話・同じ最新のお客様の発言・同じ last_aix・空室・最後の送り手・ステータス）は前の結果を使い回す
  type NextActionCached = { entry: { action: string | null; reason: string; source?: string; params?: NextActionParams; recommendedTemplateId?: string | null; recommendedTemplateSequence?: Array<{ id: string; seq: number }> | null; sub_mode_stats?: Record<string, { rate: number; n: number }> } | null; rec: Record<string, TemplateRec> };
  const nextActionCacheRef = useRef<Map<string, NextActionCacheEntry<NextActionCached>>>(new Map());
  // 選択中の会話の今の番（鍵づくり用。購読のコールバックの古い閉包でも最新を読めるよう ref に置く）
  const nextActionTurnRef = useRef<{ convId: string; custTs: string | null; lastSender: string | null; status: string | null } | null>(null);
  const lastAixByConvRef = useRef<Map<string, string>>(new Map());
  // 会話ごとの直近AIX送信テキスト（sendMessageTextが設定・post_aixテンプレのAIおすすめコンテキストに使用）
  const lastAixSentTextRef = useRef<Map<string, string>>(new Map());
  // property_check_result のサブフロー追跡（管理会社=mgmt / 代表=daihyo）→ postAixTemplateMap のカテゴリ上書きに使用
  const propertyCheckSubTypeRef = useRef<"mgmt" | "daihyo" | "owner" | "nearby_parking" | null>(null);
  // P4: 直近のLINE送信のmessage id・送信時刻（aix_usage_logsに記録して送信メッセージを厳密特定）
  // sendMessageTextが設定し、onAfterSendのlog-aix-usageで消費するワンショットref
  const lastLineSendRef = useRef<{ messageId: string | null; sentAt: string } | null>(null);
  // AIX生成文案ログ: onSendで取得し onAfterSendのlog-aix-usageに渡すワンショットref（既存lastAixSentTextRefとは別用途）
  const lastAixLogTextRef = useRef<string | null>(null);
  // 2026-10-07 竹内「そうする」: AIX【内覧挨拶】はピッカーが文を入力欄に入れてスタッフが普通の送信で送る＝aix_usage_logs に残っていなかった。
  //   生成した文・会話・ピッカーの選択を控え、executeSend でその下書き（aiDraftRef が同じ文のまま）を送った時だけ log-aix-usage に記録する。
  //   直して送った時は was_edited=true（押した・直して送った）。別の下書きに替わった・✕で消した時は aiDraftRef が変わるので記録しない
  const greetingViewingPendingRef = useRef<{ convId: string; generated: string; subMode: string } | null>(null);
  // 物件確認結果（空室か否か）を会話ごとに保持 → suggest-next-action のチェーンルール分岐に使用
  const propertyAvailableByConvRef = useRef<Map<string, boolean>>(new Map());
  // CHAIN-1: 会話ごとの直近AIXピッカーサブモード（check_pattern / app_sub_mode / send_mode）。
  // AixModalクローズで aixInit* がリセットされた後の post_aix テンプレ選択時に picker_mode を補完する
  const lastPickerModeByConvRef = useRef<Map<string, string | null>>(new Map());
  // 「1件特にオススメ」訴求シナリオ判定用（aix-template-generate へ渡す）:
  // 会話ごとの直近ピックアップ種別（代替ピックアップ等）と物件確認結果の生値（unavailable等）。
  // propertyAvailableByConvRef は boolean 化していて「募集なし」の理由が消えるため生値を別途保持する
  const lastPickupTypeByConvRef = useRef<Map<string, string>>(new Map());
  const lastCheckPatternByConvRef = useRef<Map<string, string>>(new Map());
  // 2026-10-06 ⑫ 竹内（R）: LINE の言葉で自動で変えた検索の条件を1押しで戻す（一番新しい変更の束・履歴に undo で残る）
  const undoConditionChangeInChat = async (convId: string) => {
    const lc = linkedCustomerMap[convId];
    if (!lc || undoCondLoading) return;
    if (!window.confirm("自動で変えた検索の条件を、変更の前に戻しますか？")) return;
    setUndoCondLoading(true);
    try {
      const res = await fetch("/api/property-customers/undo-condition-change", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: lc.id }),
      });
      const j = await res.json() as { changed?: Record<string, unknown>; skipped?: string[]; customer?: Record<string, unknown> | null; error?: string };
      if (!res.ok) throw new Error(j.error ?? String(res.status));
      if (j.customer) setLinkedCustomerMap(prev => ({ ...prev, [convId]: { ...prev[convId], ...(j.customer as object) } }));
      if (!j.changed || !Object.keys(j.changed).length) setError(`戻す変更がありませんでした${j.skipped?.length ? `（${j.skipped.join("・")}）` : ""}`);
    } catch (err) {
      console.error("[undoConditionChangeInChat]", err);
      setError("⚠️ 条件を元に戻せませんでした");
    } finally {
      setUndoCondLoading(false);
    }
  };

  // CHAIN-2: テンプレ連続送信チェーンのセッション管理（会話ID → セッション）。
  // AIXボタン押下で新規セッションIDを発行し、そこから続く全テンプレ選択に同じIDを付与する。
  // sentCount = このセッションで実送信済みのテンプレ数（次の選択の sequence_no = sentCount + 1）
  // lastSentTemplateId = 直前に実送信したテンプレID（次の選択の prev_template_id）
  const aixSessionByConvRef = useRef<Map<string, { sessionId: string; sentCount: number; lastSentTemplateId: string | null; lastActivityAt: number }>>(new Map());
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(new Set());
  const [lightboxImages, setLightboxImages] = useState<string[]>([]);
  const [announcements, setAnnouncements] = useState<Message[]>([]);
  const [showAnnouncementList, setShowAnnouncementList] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ messageId: string; x: number; y: number; text: string; sender: string } | null>(null);
  const [targetOverrideMessage, setTargetOverrideMessage] = useState<{ id: string; text: string } | null>(null);
  // 2026-10-20 すれ違い（P1 54ec8c71）: 入力欄の文の「土台」＝作り始めた時点のお客様の最新の発言の時刻（stale-reply.ts nextComposerBase）
  const composerBaseAtRef = useRef<string | null>(null);
  /** 生成を始めた時点のお客様の最新の発言の時刻（生成の途中に届いた発言を「土台より新しい」と分かるように・入力欄が空→文の時に使う） */
  const genBaseAtRef = useRef<string | null>(null);
  /** スタッフが「このまま送る」を選んだ（新しい発言を見た上で送る）＝次の送信1回だけ知らせない */
  const allowStaleRef = useRef(false);
  /** 2026-10-20 別の画面の送信（foreign-send-draft.ts）: この画面が最後にスタッフの通を DB に入れた時刻（自分の通を見分ける） */
  const ownStaffInsertAtRef = useRef<number | null>(null);
  const markOwnStaffInsert = () => { ownStaffInsertAtRef.current = Date.now(); };
  /** Realtime の購読（最初の1回だけ張る）から最新の state で呼ぶため ref に入れる（中身は描画のたびに入れ替える） */
  const handleForeignStaffSendRef = useRef<(text: string, at: string | null) => void>(() => {});
  const [staleSend, setStaleSend] = useState<{ newerText: string; newerAt: string; mode: "send" | "schedule" } | null>(null);
  const [partialCopyMessageId, setPartialCopyMessageId] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const lightboxSwipeX = useRef(0);
  const [flaggedConvIds, setFlaggedConvIds] = useState<Set<string>>(() => new Set(lineListCache()?.flagged ?? []));
  // 2026-10-08: スタッフが手で「要対応にする」を押した会話（ブレインの要対応に足す・この端末の localStorage。担当者・メモと同じ置き方）。
  //   is_flagged は受信のたびに true になるので、手で立てた物と見分けられない → 手の分はここに持つ
  const [manualFlagIds, setManualFlagIds] = useState<Set<string>>(() => new Set());
  const [hotConvIds, setHotConvIds] = useState<Set<string>>(() => new Set(lineListCache()?.hot ?? []));
  const [manuallyReadAt, setManuallyReadAt] = useState<Record<string, string>>({});
  const convLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [memos, setMemos] = useState<Record<string, string>>({});
  const [memoModalConvId, setMemoModalConvId] = useState<string | null>(null);
  const [memoInput, setMemoInput] = useState("");
  const [viewingMemoConvId, setViewingMemoConvId] = useState<string | null>(null);
  const [calendarModalConvId, setCalendarModalConvId] = useState<string | null>(null);
  const [calendarTitle, setCalendarTitle] = useState("");
  const [calendarDate, setCalendarDate] = useState(getTodayJST());
  const [calendarTime, setCalendarTime] = useState("");
  const [calendarEndTime, setCalendarEndTime] = useState("");
  const [calendarNote, setCalendarNote] = useState("");
  const [calendarEventType, setCalendarEventType] = useState<"viewing"|"contract"|"key_handover"|"other"|"application">("viewing");
  const [calendarCustomerName, setCalendarCustomerName] = useState("");
  const [calendarSaving, setCalendarSaving] = useState(false);
  // 2026-09-15 竹内（隼斗事例）: AIX 待ち合わせの送信直後に作った内覧の予定を、予定を入れる画面で内覧方法を入れて更新する（null なら新規）
  const [calendarEditingEventId, setCalendarEditingEventId] = useState<number | null>(null);
  useEffect(() => { if (!calendarModalConvId) setCalendarEditingEventId(null); }, [calendarModalConvId]);
  const [viewingCount, setViewingCount] = useState(1);
  const [viewingProperties, setViewingProperties] = useState<Array<{
    name: string;
    keyType: "genchi" | "kanri" | "itandi" | "";
    autolock: string;
    dial: string;
    kanriName: string;
    kanriPhone: string;
    kanriAddress: string;
  }>>([{name: "", keyType: "", autolock: "", dial: "", kanriName: "", kanriPhone: "", kanriAddress: ""}]);
  const [convMenuConvId, setConvMenuConvId] = useState<string | null>(null);
  const [activeTasks, setActiveTasks] = useState<Record<string, Array<{ id: string; task_type: string; created_at: string; customer_name: string }>>>({});
  // 2026-09-16 竹内（𝒮❦ 事例）「こんな約束絶対に逃してはいけないので【必ず】といれてカレンダーに入れる。そうすればスタッフの抜けがない」:
  //   カレンダーの【必ず】（お客様への約束・未履行）を会話ごとに持ち、会話画面のバナーと一覧のバッジに出す（カレンダーを開かなくても届く）
  // 2026-09-27 竹内「それでおねがい」: 売上番長グループの AIX要対応（aix_action_items の pending）。返信の後もカードを残す元（aix-button-view の I）
  const [pendingAixItems, setPendingAixItems] = useState<Record<string, PendingAixItem>>({});
  // 2026-10-15 竹内さん「内覧日の10時には内覧挨拶がセットされるようにする」: 内覧当日の朝の行（ブレインの行とは別の行）。画面の主のボタン【内覧挨拶】の元
  const [morningGreetItems, setMorningGreetItems] = useState<Record<string, { created_at: string | null; resolution_note: string | null }>>({});
  const [openPromises, setOpenPromises] = useState<Record<string, Array<{ id: number; event_type: string | null; title: string; start_at: string; notes: string | null }>>>({});
  // 2026-09-18 竹内「自動ボタンをつける。デフォルトは自動ではない。自動モードにしていないお客さんは絶対に勝手に自動モードにしない」:
  //   自動に切り替えた会話の ID だけを持つ（入っていない＝手動。既定は必ず手動）
  const [autoSendIds, setAutoSendIds] = useState<Set<string>>(new Set());
  const [autoSendSaving, setAutoSendSaving] = useState(false);
  /** 最終確認のダイアログ（"on"＝自動にする / "off"＝手動に戻す / null＝出さない） */
  const [autoSendConfirm, setAutoSendConfirm] = useState<"on" | "off" | null>(null);
  const [showKnowledgeModal, setShowKnowledgeModal] = useState(false);
  const [knowledgeRules, setKnowledgeRules] = useState<Array<{ id: string; content: string; conversation_state: string; created_at: string; title: string; importance?: number }>>([]);
  const [knowledgeTotal, setKnowledgeTotal] = useState(0);
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);
  const [knowledgeToast, setKnowledgeToast] = useState<{ msg: string; synced: boolean } | null>(null);
  const [showTriggerRulesModal, setShowTriggerRulesModal] = useState(false);
  const [triggerRules, setTriggerRules] = useState<Array<{ id: string; action_type: string; keyword: string; confidence: number; occurrence_count: number; conversation_status: string | null }>>([]);
  const [triggerAcceptStats, setTriggerAcceptStats] = useState<Record<string, { accepted: number; dismissed: number }>>({});
  const [triggerRulesLoading, setTriggerRulesLoading] = useState(false);
  const [triggerRulesFilter, setTriggerRulesFilter] = useState("all");
  const [newRuleKeyword, setNewRuleKeyword] = useState("");
  const [newRuleAction, setNewRuleAction] = useState("viewing_invite");
  const [newRuleStatus, setNewRuleStatus] = useState("");
  const [newRuleAdding, setNewRuleAdding] = useState(false);
  const [showPromptModal, setShowPromptModal] = useState(false);
  const [promptItems, setPromptItems] = useState<Array<{ key: string; label: string; content: string; is_custom: boolean; readonly?: boolean; auto?: boolean; group?: string | null }>>([]);
  const [promptLoading, setPromptLoading] = useState(false);
  const [knowledgeCount, setKnowledgeCount] = useState<number | null>(null);
  const [editingPromptKey, setEditingPromptKey] = useState<string | null>(null);
  const [editingPromptContent, setEditingPromptContent] = useState("");
  const [promptSaving, setPromptSaving] = useState(false);
  const [aixLogicExpanded, setAixLogicExpanded] = useState(false);
  const aixLogicBtnRef = useRef<HTMLButtonElement | null>(null);
  const [accountChangeConvId, setAccountChangeConvId] = useState<string | null>(null);
  const [assignees, setAssignees] = useState<Record<string, string>>({});
  const [assigneeModalConvId, setAssigneeModalConvId] = useState<string | null>(null);
  const [assigneeInput, setAssigneeInput] = useState("");
  const [aiSearchLoading, setAiSearchLoading] = useState(false);
  const [aiSearchIds, setAiSearchIds] = useState<string[] | null>(null);
  const [aiSearchMessageIds, setAiSearchMessageIds] = useState<Record<string, string[]>>({});
  const [showHamburgerMenu, setShowHamburgerMenu] = useState(false);
  const [aixSearchMode, setAixSearchMode] = useState(false);
  const [showBrainView, setShowBrainView] = useState(false);
  const [brainConversations, setBrainConversations] = useState<Conversation[]>([]);
  const [brainLoading, setBrainLoading] = useState(false);
  const [expandedBrainConvId, setExpandedBrainConvId] = useState<string | null>(null);
  const [brainSentProperties, setBrainSentProperties] = useState<Record<string, Array<{property_name: string; room_no: string; sent_at: string}>>>({});
  const [sentPropsAlert, setSentPropsAlert] = useState<string | null>(null);
  const [accountFilter, setAccountFilter] = useState<"all" | "linked" | "sumora" | "ieyasu" | "giga">("all");
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>("default");
  const [replyExamplesCount, setReplyExamplesCount] = useState<number | null>(null);
  const [linkedLineUserIds, setLinkedLineUserIds] = useState<Set<string>>(() => new Set(lineListCache()?.linkedLineUserIds ?? []));
  const [postApplyConvIds, setPostApplyConvIds] = useState<Set<string>>(() => new Set<string>(lineListCache()?.postApply ?? []));
  const [showSendConfirm, setShowSendConfirm] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [scheduleDateTime, setScheduleDateTime] = useState("");
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [scheduleSuccessInfo, setScheduleSuccessInfo] = useState<{ month: string; day: string; time: string; imageCount: number; text: string } | null>(null);
  const sendLongPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendLongPressedRef = useRef(false);
  const [scheduledMsgsList, setScheduledMsgsList] = useState<{ id: string; text: string | null; image_urls: string[]; scheduled_at: string }[]>([]);
  const [showScheduledList, setShowScheduledList] = useState(false);
  const [cancellingScheduleId, setCancellingScheduleId] = useState<string | null>(null);
  const [editingScheduledMsgId, setEditingScheduledMsgId] = useState<string | null>(null);
  const [editSchedText, setEditSchedText] = useState("");
  const [editSchedAt, setEditSchedAt] = useState("");
  const [savingScheduledEdit, setSavingScheduledEdit] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [showSparkleModal, setShowSparkleModal] = useState(false);
  const [showSparkleMenu, setShowSparkleMenu] = useState(false);
  const sparkleMenuRef = useRef<HTMLDivElement | null>(null);
  const [sparkleKeywords, setSparkleKeywords] = useState<string[]>([]);
  const [sparkleKeywordInput, setSparkleKeywordInput] = useState("");
  const [sparkleKeywordHistory, setSparkleKeywordHistory] = useState<string[]>([]);
  const [showKeywordSuggest, setShowKeywordSuggest] = useState(false);
  const [sparkleSelectedSituations, setSparkleSelectedSituations] = useState<string[]>([]);
  const [sparkleAttitudes, setSparkleAttitudes] = useState<string[]>([]);
  const [sparkleSituations, setSparkleSituations] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try { return JSON.parse(localStorage.getItem("sparkleSituations") || "[]") as string[]; } catch { return []; }
  });
  const [sparkleAddingNew, setSparkleAddingNew] = useState(false);
  const [sparkleNewText, setSparkleNewText] = useState("");
  const [sparkleGenerating, setSparkleGenerating] = useState(false);
  const [sparkleMeetingPlaceOpen, setSparkleMeetingPlaceOpen] = useState(false);
  const [sparkleMeetingPlaceLoading, setSparkleMeetingPlaceLoading] = useState(false);
  const [sparkleMeetingPlace, setSparkleMeetingPlace] = useState("");
  const [sparkleMeetingPlaceName, setSparkleMeetingPlaceName] = useState("");
  const [sparkleMeetingPlaceAddr, setSparkleMeetingPlaceAddr] = useState("");
  const [sparkleNoEmoji, setSparkleNoEmoji] = useState(false);
  const [sparkleScreenshot, setSparkleScreenshot] = useState<{ base64: string; mediaType: string } | null>(null);
  const [sparkleScreenshotPreview, setSparkleScreenshotPreview] = useState("");
  const [linkModalConvId, setLinkModalConvId] = useState<string | null>(null);
  const [linkSearchQuery, setLinkSearchQuery] = useState("");
  const [condPanelSearchOpen, setCondPanelSearchOpen] = useState(false);
  // ── 物件検索（customers/page.tsx と同一実装） ──
  // 🔍 リアプロ自動スクレイプ比較 — Chrome拡張 / automation_commands 経由
  const [scrapeCompareStatus, setScrapeCompareStatus] = useState<Record<string, ScrapeCompareStatus>>({});
  // error時に automation_commands.error_message を保持して表示（未ログイン等が見える）
  const [scrapeCompareErrors, setScrapeCompareErrors] = useState<Record<string, string>>({});
  // 地域/駅 検索モード切替（リアプロ/itandi/レインズ共通・顧客ごと）。"auto" = 従来の自動判定
  const [areaModeByCustomer, setAreaModeByCustomer] = useState<Record<string, "auto" | "ward" | "station">>({});
  const getAreaMode = (id: string): "auto" | "ward" | "station" => areaModeByCustomer[id] ?? "auto";
  // itandi / レインズ キュー投入の「✓」フィードバック（キー: id + "-" + site [+ "-wide"]）
  const [searchQueued, setSearchQueued] = useState<string | null>(null);
  // キュー投入失敗を消えない赤色エラーとして保持
  const [queueErrors, setQueueErrors] = useState<Record<string, string>>({});
  // ポーリングinterval / idle復帰timeout / Realtimeチャンネル をアンマウント時に確実に停止
  const scrapePollIntervalsRef = useRef<Set<ReturnType<typeof setInterval>>>(new Set());
  const scrapeIdleTimeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const scrapeResultChannelsRef = useRef<Set<ReturnType<typeof supabase.channel>>>(new Set());
  useEffect(() => {
    const intervals = scrapePollIntervalsRef.current;
    const timeouts = scrapeIdleTimeoutsRef.current;
    const channels = scrapeResultChannelsRef.current;
    return () => {
      intervals.forEach((t) => clearInterval(t));
      intervals.clear();
      timeouts.forEach((t) => clearTimeout(t));
      timeouts.clear();
      channels.forEach((ch) => { supabase.removeChannel(ch).catch(() => {}); });
      channels.clear();
    };
  }, []);
  // タイムアウト/エラー/拡張なし → 1秒後にステータスをidleにリセット
  useEffect(() => {
    const terminalKeys = Object.entries(scrapeCompareStatus)
      .filter(([, st]) => st === "timeout" || st === "error" || st === "noext")
      .map(([k]) => k);
    if (terminalKeys.length === 0) return;
    const t = setTimeout(() => {
      setScrapeCompareStatus((prev) => {
        const next = { ...prev };
        for (const k of terminalKeys) {
          if (next[k] === "timeout" || next[k] === "error" || next[k] === "noext") next[k] = "idle";
        }
        return next;
      });
    }, 1000);
    return () => clearTimeout(t);
  }, [scrapeCompareStatus]);

  // 🔍 リアプロ自動スクレイプ比較
  // 優先: webapp-bridge → axlx-scrape-and-compare（拡張側でresolve: popupと同等）
  // フォールバック: Supabase automation_commands 経由（拡張なし・ACK未着時）
  const handleScrapeCompare = async (c: PropertyCustomerRow, isWide: boolean = false) => {
    const key = isWide ? `${c.id}-wide` : c.id;
    const cur = scrapeCompareStatus[key] ?? "idle";
    if (cur === "queued" || cur === "running" || cur === "noext") return;
    setScrapeCompareStatus((prev) => ({ ...prev, [key]: "queued" }));
    setScrapeCompareErrors((prev) => { const next = { ...prev }; delete next[key]; return next; });

    const scheduleIdle = (finalStatus: ScrapeCompareStatus) => {
      setScrapeCompareStatus((prev) => ({ ...prev, [key]: finalStatus }));
      const t = setTimeout(() => {
        scrapeIdleTimeoutsRef.current.delete(t);
        setScrapeCompareStatus((prev) => ({ ...prev, [key]: "idle" }));
      }, 4000);
      scrapeIdleTimeoutsRef.current.add(t);
    };

    // 拡張へ渡す生の顧客条件（resolve は拡張側で実施 = popupと同等）
    const rawConditions = {
      area_mode:    getAreaMode(c.id),
      rent_max:     c.rent_max      ?? null,
      rent_min:     c.rent_min      ?? null,
      walk_minutes: c.walk_minutes  ?? null,
      floor_plan:   c.floor_plan    ?? null,
      building_age: c.building_age  ?? null,
      area_min:     c.floor_area_min ?? parseAreaMin(c.floor_plan) ?? parseAreaMin(c.preferences) ?? parseAreaMin(c.other_requests) ?? null,
      area_max:     c.floor_area_max ?? null,
      pet_ok:       resolvePetOk(c),
      desired_area: c.desired_area  ?? null,
      lines:        [] as string[],
      stations:     [] as string[],
      structure_types: parseStructureTypes(c.preferences, c.other_requests),
      rp_update_days:  effectiveRpUpdateDays(c),
      is_wide:      isWide,
    };

    // ① 拡張への直接送信 → 1.5秒以内にACKが返れば直接パスで完結
    const ackReceived = await new Promise<boolean>((resolve) => {
      const handler = (e: MessageEvent) => {
        if (e.data?.from === "aixlinx-webapp-scrape-ack" && String(e.data?.customerId) === String(c.id)) {
          window.removeEventListener("message", handler);
          resolve(true);
        }
      };
      window.addEventListener("message", handler);
      window.postMessage({ from: "aixlinx-webapp-scrape", customerId: c.id, customerName: c.customer_name, isWide, conditions: rawConditions }, "*");
      setTimeout(() => { window.removeEventListener("message", handler); resolve(false); }, 1500);
    });

    if (ackReceived) {
      // ② 拡張直接パス: autofill→スクレイプ→LINE送信の完了を待つ（最大6分）
      setScrapeCompareStatus((prev) => ({ ...prev, [key]: "running" }));
      const result = await new Promise<{ ok: boolean; count?: number; error?: string }>((resolve) => {
        const handler = (e: MessageEvent) => {
          if (e.data?.from === "aixlinx-webapp-scrape-result" && String(e.data?.customerId) === String(c.id)) {
            window.removeEventListener("message", handler);
            resolve({ ok: !!e.data.ok, count: e.data.count, error: e.data.error });
          }
        };
        window.addEventListener("message", handler);
        setTimeout(() => { window.removeEventListener("message", handler); resolve({ ok: false, error: "timeout" }); }, 6 * 60_000);
      });
      if (result.ok) {
        scheduleIdle("done");
      } else {
        if (result.error) setScrapeCompareErrors((prev) => ({ ...prev, [key]: result.error!.slice(0, 200) }));
        scheduleIdle(result.error === "timeout" ? "timeout" : "error");
      }
      return;
    }

    // ③ フォールバック: Supabase automation_commands + Realtime broadcast（スマホ対応）
    try {
      let resolved: ResolvedSearchConditions | null = null;
      if (c.desired_area?.trim()) {
        try {
          const res = await fetch("/api/resolve-search-conditions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ desired_area: c.desired_area ?? "", lines: [], stations: [], is_wide: isWide, rent_max: c.rent_max ?? null, building_age: c.building_age ?? null }),
          });
          if (res.ok) {
            resolved = await res.json() as ResolvedSearchConditions;
            if (resolved.unknown_tokens?.length) {
              fetch("/api/token-resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tokens: resolved.unknown_tokens }) }).catch(() => {});
            }
          }
        } catch (e) { console.error("[handleScrapeCompare] resolve失敗:", e); }
      }

      const { data: inserted, error } = await supabase
        .from("automation_commands")
        .insert({
          command_type: "scrape_and_compare",
          payload: {
            customer_id: c.id, customer_name: c.customer_name, is_wide: isWide,
            conditions: {
              area_mode: getAreaMode(c.id),
              rent_max: c.rent_max ?? undefined,
              rent_min: c.rent_min ?? undefined,
              walk_minutes: c.walk_minutes ?? undefined,
              floor_plan: c.floor_plan ?? undefined,
              building_age: c.building_age ?? undefined,
              area_min: c.floor_area_min ?? parseAreaMin(c.floor_plan) ?? parseAreaMin(c.preferences) ?? parseAreaMin(c.other_requests) ?? undefined,
              area_max: c.floor_area_max ?? undefined,
              pet_ok: resolvePetOk(c),
              desired_area: c.desired_area ?? undefined,
              lines: [], stations: [],
              city_codes: resolved?.city_codes ?? [], station_names: resolved?.station_names ?? [],
              route_ids: resolved?.route_ids ?? [], itandi_line_names: resolved?.itandi_line_names ?? [],
              reins_line_names: resolved?.reins_line_names ?? [], detail_ward: resolved?.detail_ward ?? null,
              detail_area: resolved?.detail_area ?? null, unknown_tokens: resolved?.unknown_tokens ?? [],
              structure_types: parseStructureTypes(c.preferences, c.other_requests),
              rp_update_days: effectiveRpUpdateDays(c),
            },
          },
          status: "pending", created_at: new Date().toISOString(),
        })
        .select("id").single();
      if (error || !inserted) throw error ?? new Error("insert failed");

      window.postMessage({ from: "aixlinx-webapp-poll-now" }, "*");

      const cmdId = (inserted as { id: string | number }).id;
      const startedAt = Date.now();

      // ── Supabase Realtime broadcast: ext-results を購読して結果をリアルタイム受信 ──
      let sbResultDone = false;
      const resultCh = supabase.channel("ext-results");
      scrapeResultChannelsRef.current.add(resultCh);
      resultCh.on("broadcast", { event: "scrape_result" }, (event: { payload?: { customerId?: string; ok?: boolean; error?: string } }) => {
        if (sbResultDone) return;
        if (String(event.payload?.customerId) !== String(c.id)) return;
        sbResultDone = true;
        scrapeResultChannelsRef.current.delete(resultCh);
        supabase.removeChannel(resultCh).catch(() => {});
        if (event.payload?.ok) {
          scheduleIdle("done");
        } else {
          const em = event.payload?.error ?? "";
          if (em) setScrapeCompareErrors((prev) => ({ ...prev, [key]: em.slice(0, 200) }));
          scheduleIdle("error");
        }
      }).subscribe();

      // ── ext-commands broadcast で拡張ツールに即時配信 ──
      void (async () => {
        try {
          const cmdCh = supabase.channel("ext-commands");
          await new Promise<void>((res) => {
            cmdCh.subscribe((st) => { if (st === "SUBSCRIBED") res(); });
          });
          await cmdCh.send({
            type: "broadcast",
            event: "scrape_command",
            payload: {
              customerId: c.id, customerName: c.customer_name, isWide,
              commandId: cmdId,
              conditions: {
                ...rawConditions,
                city_codes: resolved?.city_codes ?? [], station_names: resolved?.station_names ?? [],
                route_ids: resolved?.route_ids ?? [], itandi_line_names: resolved?.itandi_line_names ?? [],
                reins_line_names: resolved?.reins_line_names ?? [],
              },
            },
          });
          await supabase.removeChannel(cmdCh);
        } catch (e) {
          console.warn("[WS] broadcast 失敗（polling で継続）:", e);
        }
      })();

      // ── 既存の 5秒ポーリング（broadcast で処理できなかった場合のバックアップ）──
      const timer = setInterval(() => {
        void (async () => {
          const finish = (finalStatus: ScrapeCompareStatus) => {
            clearInterval(timer); scrapePollIntervalsRef.current.delete(timer);
            if (!sbResultDone) {
              sbResultDone = true;
              scrapeResultChannelsRef.current.delete(resultCh);
              supabase.removeChannel(resultCh).catch(() => {});
              scheduleIdle(finalStatus);
            }
          };
          try {
            const elapsed = Date.now() - startedAt;
            const { data } = await supabase.from("automation_commands").select("status, error_message").eq("id", cmdId).maybeSingle();
            const st = (data?.status as string | undefined) ?? null;
            if (st === "running") { setScrapeCompareStatus((prev) => ({ ...prev, [key]: "running" })); }
            else if (st === "done" || st === "completed") { finish("done"); return; }
            else if (st === "error") {
              const em = (data?.error_message as string | undefined) ?? "";
              if (em) setScrapeCompareErrors((prev) => ({ ...prev, [key]: em.slice(0, 200) }));
              finish("error"); return;
            } else if (st === "pending" && elapsed > 90_000) { finish("noext"); return; }
            else if (st === "pending" && elapsed > 60_000) { setScrapeCompareStatus((prev) => ({ ...prev, [key]: "noext" })); }
            if (Date.now() - startedAt > 6 * 60_000) finish("timeout");
          } catch { /* 一時的な取得失敗は無視 */ }
        })();
      }, 5000);
      scrapePollIntervalsRef.current.add(timer);
    } catch (e) {
      console.error("[handleScrapeCompare]", e);
      setScrapeCompareStatus((prev) => ({ ...prev, [key]: "error" }));
      const t = setTimeout(() => { scrapeIdleTimeoutsRef.current.delete(t); setScrapeCompareStatus((prev) => ({ ...prev, [key]: "idle" })); }, 4000);
      scrapeIdleTimeoutsRef.current.add(t);
    }
  };

  // ── 物件検索: PC同一ブラウザ向けpostMessage ──
  // webapp-bridge.js（Chrome拡張）が受領すると { from: "aixlinx-webapp-received" } を返すため、
  // それを1.5秒待って「同一ブラウザに拡張が存在し処理を引き受けたか」を判定する。
  const firePropertySearch = (
    c: PropertyCustomerRow,
    sites: string[] = ["realnetpro", "itandi"],
    isWide: boolean = false,
  ): Promise<boolean> => {
    const ackPromise = new Promise<boolean>((resolve) => {
      let settled = false;
      const onAck = (e: MessageEvent) => {
        const d = e.data as { from?: string } | null;
        if (d?.from === "aixlinx-webapp-received" && !settled) {
          settled = true;
          window.removeEventListener("message", onAck);
          resolve(true);
        }
      };
      window.addEventListener("message", onAck);
      setTimeout(() => {
        if (!settled) {
          settled = true;
          window.removeEventListener("message", onAck);
          resolve(false);
        }
      }, 1500);
    });

    // 拡張ツール側に同じ顧客リストがあるため customerId だけ送れば十分
    // 条件の解決（エリア→コード変換等）は background.js 側で実施する
    const conditions = {
      customerId:   String(c.id),
      customerName: c.customer_name ?? null,
      is_wide:      isWide,
      area_mode:    getAreaMode(c.id),
    };
    let delay = 0;
    for (const site of sites) {
      const s = site;
      if (delay === 0) {
        window.postMessage({ from: "aixlinx-webapp", site: s, conditions }, "*");
      } else {
        setTimeout(() => window.postMessage({ from: "aixlinx-webapp", site: s, conditions }, "*"), delay);
      }
      delay += 3000;
    }
    return ackPromise;
  };

  // ── スマホ→PC遠隔物件検索: automationキュー経由 ──
  const queuePropertySearch = async (c: PropertyCustomerRow, sites: string[] = ["realnetpro", "itandi"], isWide: boolean = false) => {
    const extHandled = await firePropertySearch(c, sites, isWide);

    const key = c.id + "-" + sites[0] + (isWide ? "-wide" : "");
    setQueueErrors((prev) => { const next = { ...prev }; delete next[key]; return next; });

    if (extHandled) {
      // 同一ブラウザの拡張が処理を引き受けた → キュー投入をスキップして二重実行を防ぐ
      setSearchQueued(key);
      setTimeout(() => setSearchQueued(null), 3000);
      return;
    }

    // クロスデバイス対応（拡張未検出時のみ）: サーバー経由でキューに追加
    try {
      const res = await fetch("/api/automation/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer_ids: [c.id], sites, is_wide: isWide, area_mode: getAreaMode(c.id), force: true }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setSearchQueued(key);
      setTimeout(() => setSearchQueued(null), 3000);
    } catch (e) {
      console.error("[queue search] error:", e);
      setQueueErrors((prev) => ({
        ...prev,
        [key]: "検索依頼の送信に失敗しました。通信環境を確認して再度お試しください。",
      }));
    }
  };
  const [propertyCustomers, setPropertyCustomers] = useState<Array<{ id: string; customer_name: string; desired_area?: string | null; floor_plan?: string | null; rent_max?: number | null; move_in_time?: string | null; preferences?: string | null; ng_points?: string | null; walk_minutes?: number | null; other_requests?: string | null; rent_min?: number | null; building_age?: number | null }>>([]);
  // convId → linked property customer（条件テキスト含む）
  const [linkedCustomerMap, setLinkedCustomerMap] = useState<Record<string, { id: string; name: string; conditions: string; propertyStatus?: string; lastPropertySentAt?: string | null; ai_summary?: string | null; additional_conditions?: string | null; structured?: CustomerStructuredForGen; rawData?: PropertyCustomerRow | null }>>(() => (lineListCache()?.linkedCustomerMap ?? {}) as Record<string, { id: string; name: string; conditions: string }>);
  // チャット内 条件編集モーダル
  const [chatCondEditOpen, setChatCondEditOpen] = useState(false);
  const [chatCondEditId, setChatCondEditId] = useState<string | null>(null);
  const [chatCondEditFields, setChatCondEditFields] = useState<{ desired_area: string; floor_plan: string; rent_min: string; rent_max: string; walk_minutes: string; building_age: string; move_in_time: string; preferences: string; ng_points: string; other_requests: string } | null>(null);
  const [chatCondEditSaving, setChatCondEditSaving] = useState(false);
  // チャット内 条件追加モーダル
  const [chatCondAddOpen, setChatCondAddOpen] = useState(false);
  const [chatCondAddId, setChatCondAddId] = useState<string | null>(null);
  const [chatCondAddText, setChatCondAddText] = useState("");
  const [chatCondAddSaving, setChatCondAddSaving] = useState(false);
  // AIプロフィール分析テキストの折りたたみ
  const [condProfileExpanded, setCondProfileExpanded] = useState(false);
  const [reflectLoadingChat, setReflectLoadingChat] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const aixFileInputRef = useRef<HTMLInputElement | null>(null);
  const aixMultiFileInputRef = useRef<HTMLInputElement | null>(null);
  const accountLongPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingAixTypeRef = useRef<AixActionType | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const bottomPanelRef = useRef<HTMLDivElement | null>(null);
  const justOpenedRef = useRef(false); // 会話を開いた直後フラグ（メッセージ取得完了後に最下部強制スクロール）
  // 本文検索から会話を開いた時の着地先（ユーザーが触る or 期限切れまで、最下部の代わりにここへ飛ぶ）
  const searchJumpRef = useRef<{ id: string; until: number } | null>(null);
  const scrollAfterFetchRef = useRef<string>(""); // Effect1でfetch完了したconvId → Effect3でスクロール
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const notifiedCalendarIds = useRef<Set<string>>(new Set());
  const aiDraftRef = useRef<string>("");
  // 2026-10-13 竹内さん「要件に合わせて文を分けて送る」: AI の下書き（手で直す前）が「確認の約束／あわせまして…ピックアップ」の形なら2通目の欄に分ける（draft-bubbles・NEXT_PUBLIC_DRAFT_BUBBLES=off）。同じ下書きは1回だけ（✕で戻した後に分け直さない）
  const bubbleSplitDoneRef = useRef<string>("");
  useEffect(() => {
    if (!draftBubblesEnabled() || !replyDraft || replyDraft !== aiDraftRef.current || extraDraftMessages.length > 0 || bubbleSplitDoneRef.current === replyDraft) return;
    bubbleSplitDoneRef.current = replyDraft;
    const parts = splitDraftBubbles(replyDraft);
    if (!parts) return;
    aiDraftRef.current = parts[0];
    bubbleSplitDoneRef.current = parts[0];
    setReplyDraft(parts[0]);
    setExtraDraftMessages([{ text: parts[1], delaySec: 30 }]);
  }, [replyDraft, extraDraftMessages.length]);
  const selectedPatternAngleRef = useRef<string | null>(null);
  const replyTargetCustomerMsgRef = useRef<string>("");
  // G-10: 直近に選択したテンプレートID（送信成功時に使用回数をインクリメント）
  const selectedTemplateIdRef = useRef<string>("");
  // AIXカテゴリのテンプレートから選択した文は entry_source=aix_action で保存（通常返信学習に混入させない）
  const isAixTemplateDraftRef = useRef<boolean>(false);
  // テンプレート選択ログ（送信時に修正検知して記録）
  const templateSelectionMetaRef = useRef<{
    logId: string;
    originalText: string; // 選択時点のテキスト（適応後を含む）
    wasAdapted: boolean;
    conversationStatus: string;
    convId: string;
    templateId: string; // CHAIN-2: 送信確定時にチェーンセッションの lastSentTemplateId に反映
  } | null>(null);
  // Effect1（会話切替）がai_draft自動セット済みの場合、Effect2（Realtime）の二重処理を防ぐフラグ
  const suppressAiDraftAutoLoad = useRef(false);
  // 送信済みメッセージID → save-reply-example の ID（☆PATCH に使用）
  const savedExampleIdByMsgId = useRef<Map<string, string>>(new Map());
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const conversationsRef = useRef<Conversation[]>(lineListCache()?.conversations ?? []);
  // 選択中会話にお客様メッセージが届いたとき強制スクロールするフラグ
  const forceScrollForCustomerMsgRef = useRef(false);
  // リアルタイムハンドラ内でのstale closure防止（selectedIdを常に最新に保つ）
  const selectedIdRef = useRef("");
  selectedIdRef.current = selectedId; // レンダリングごとに最新値を反映
  // manuallyReadAt を effect 内で最新値として読むための ref
  const manuallyReadAtRef = useRef<Record<string, string>>({});
  manuallyReadAtRef.current = manuallyReadAt; // レンダリングごとに最新値を反映
  // memos を fetchConversationsAndMessages 内で最新値として読むための ref
  const memosRef = useRef<Record<string, string>>({});
  memosRef.current = memos; // レンダリングごとに最新値を反映
  // プリ生成中の conversation_id セット（重複リクエスト防止）
  const preGenInProgress = useRef<Set<string>>(new Set());
  // 下書き生成ポーリングタイマー（15秒間隔でDB確認・最大150秒でdraftPreparingをリセット）
  const draftTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // generate-reply ストリーミング中断用（会話切替時にabort）
  const generateAbortRef = useRef<AbortController | null>(null);
  // 表示済み（__SHOWN__化後）ドラフトの会話別キャッシュ（会話切替で下書きが消える問題の対策・クライアント側のみ）
  const shownDraftCacheRef = useRef<Record<string, { text: string; source?: "ai_draft" | "optimized"; aiDraft?: string }>>({});
  // この端末で ✕ で消した会話（表示済みの控えを DB から戻さない・お客様の新着で外す。2026-10-08 shown-draft-restore）
  const clearedShownDraftRef = useRef<Set<string>>(new Set());
  // 会話切替Effectで「直前の会話ID」を知るためのref（キャッシュ退避キーに使用）
  const prevConvIdRef = useRef("");
  const handleListScroll = () => {
    // スクロール時もBottomNavは常に表示（pull-to-refreshトリガー用）
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
  };

  // スワイプ直後の合成クリック（BottomNavリンク等への誤遷移）をドキュメントレベルでブロック
  // Next.js Linkはclickで動くのでclickのみブロック。touchstartは対象外（スクロール阻害を防ぐ）
  // お客さん一覧からのLINE画面直接遷移（?conv=<id>）
  const convParamRef = useRef<string | null>(null);
  useEffect(() => {
    const convParam = new URLSearchParams(window.location.search).get("conv");
    if (convParam) {
      convParamRef.current = convParam;
      setSelectedId(convParam);
      setMobileView("chat");
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    try { sessionStorage.setItem("suggest2ndHandMap", JSON.stringify(suggest2ndHandMap)); } catch {}
  }, [suggest2ndHandMap]);

  useEffect(() => {
    try { sessionStorage.setItem("suggestPropertySendMap", JSON.stringify(suggestPropertySendMap)); } catch {}
  }, [suggestPropertySendMap]);

  useEffect(() => {
    try { sessionStorage.setItem("dismissedPropertySendIds", JSON.stringify([...dismissedPropertySendIds])); } catch {}
  }, [dismissedPropertySendIds]);

  useEffect(() => {
    try { sessionStorage.setItem("suggestApplicationPushMap", JSON.stringify(suggestApplicationPushMap)); } catch {}
  }, [suggestApplicationPushMap]);

  useEffect(() => {
    try { sessionStorage.setItem("dismissedApplicationPushIds", JSON.stringify([...dismissedApplicationPushIds])); } catch {}
  }, [dismissedApplicationPushIds]);

  useEffect(() => {
    try { sessionStorage.setItem("statusFilter", statusFilter); } catch {}
  }, [statusFilter]);

  useEffect(() => {
    try { sessionStorage.setItem("suggestPropertyRecommendMap", JSON.stringify(suggestPropertyRecommendMap)); } catch {}
  }, [suggestPropertyRecommendMap]);

  useEffect(() => {
    try { sessionStorage.setItem("dismissedPropertyRecommendIds", JSON.stringify([...dismissedPropertyRecommendIds])); } catch {}
  }, [dismissedPropertyRecommendIds]);

  // モーダルが閉じたら送付済み警告バナーも消す
  useEffect(() => {
    if (!aixModalType) setSentPropsAlert(null);
  }, [aixModalType]);

  useEffect(() => {
    try { sessionStorage.setItem("suggestViewingTemplateMap", JSON.stringify(suggestViewingTemplateMap)); } catch {}
  }, [suggestViewingTemplateMap]);

  useEffect(() => {
    try { sessionStorage.setItem("dismissedViewingTemplateIds", JSON.stringify([...dismissedViewingTemplateIds])); } catch {}
  }, [dismissedViewingTemplateIds]);
  useEffect(() => {
    try { sessionStorage.setItem("dismissedViewingInviteIds", JSON.stringify([...dismissedViewingInviteIds])); } catch {}
  }, [dismissedViewingInviteIds]);
  useEffect(() => {
    try { sessionStorage.setItem("dismissedMeetingPlaceIds", JSON.stringify([...dismissedMeetingPlaceIds])); } catch {}
  }, [dismissedMeetingPlaceIds]);
  useEffect(() => {
    try { sessionStorage.setItem("dismissedViewingSpecificIds", JSON.stringify([...dismissedViewingSpecificIds])); } catch {}
  }, [dismissedViewingSpecificIds]);
  useEffect(() => {
    try { sessionStorage.setItem("dismissedNextActionIds", JSON.stringify([...dismissedNextActionIds])); } catch {}
  }, [dismissedNextActionIds]);

  useEffect(() => {
    try { sessionStorage.setItem("dismissedEstimateSheetIds", JSON.stringify([...dismissedEstimateSheetIds])); } catch {}
  }, [dismissedEstimateSheetIds]);

  useEffect(() => {
    try { sessionStorage.setItem("dismissedBrainHintIds", JSON.stringify([...dismissedBrainHintIds])); } catch {}
  }, [dismissedBrainHintIds]);

  useEffect(() => {
    try { sessionStorage.setItem("dismissedApplyStep1Ids", JSON.stringify([...dismissedApplyStep1Ids])); } catch {}
  }, [dismissedApplyStep1Ids]);

  useEffect(() => {
    try { sessionStorage.setItem("suggestApplyStep2Map", JSON.stringify(suggestApplyStep2Map)); } catch {}
  }, [suggestApplyStep2Map]);

  useEffect(() => {
    try { sessionStorage.setItem("dismissedApplyStep2Ids", JSON.stringify([...dismissedApplyStep2Ids])); } catch {}
  }, [dismissedApplyStep2Ids]);

  useEffect(() => {
    try { sessionStorage.setItem("suggestNextTemplateMap", JSON.stringify(suggestNextTemplateMap)); } catch {}
  }, [suggestNextTemplateMap]);

  useEffect(() => {
    try { sessionStorage.setItem("dismissedNextTemplateIds", JSON.stringify([...dismissedNextTemplateIds])); } catch {}
  }, [dismissedNextTemplateIds]);

  useEffect(() => {
    const block = (e: MouseEvent) => {
      if (swipeBlockClickRef.current) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    document.addEventListener("click", block, { capture: true });
    return () => document.removeEventListener("click", block, { capture: true });
  }, []);

  // ✨メニュー: 外タップで閉じる（バックドロップ不要・z-index問題を回避）
  useEffect(() => {
    if (!showSparkleMenu) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (sparkleMenuRef.current && !sparkleMenuRef.current.contains(e.target as Node)) {
        setShowSparkleMenu(false);
      }
    };
    const timer = setTimeout(() => {
      document.addEventListener("mousedown", close);
      document.addEventListener("touchstart", close);
    }, 50);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
    };
  }, [showSparkleMenu]);

  // Fix 1: Brain View リアルタイム自動更新
  // conversations が Realtime や 30 秒ポーリングで更新されるたびに
  // brainConversations を再フィルタリングして最新状態を反映する
  // FIX P1: Brain View リアルタイム自動更新 — merge ではなく上書き禁止
  // 30秒ポーリングで conversations が更新されるたびに呼ばれるが、
  // suggestedAixMeta が確定済みのエントリは既存値を保持して上書きしない
  useEffect(() => {
    if (!showBrainView) return;
    const customerConvs = conversations.filter((c) => c.lastSender === "customer");
    setBrainConversations((prev) => {
      const existingMap = new Map(prev.map((c) => [c.id, c]));
      return customerConvs.map((c) => {
        return c;
      });
    });
  }, [conversations, showBrainView]);

  useEffect(() => {
    // SW登録 + 通知許可 + Web Push登録
    if (typeof window !== "undefined" && "Notification" in window) {
      setNotifPermission(Notification.permission);
    }
    registerSW().then(async () => {
      const granted = await requestNotifPermission();
      if (granted) {
        setNotifPermission("granted");
        await subscribePush();
      }
    });

    // LINE返信AI学習データ件数
    supabase.from("ai_reply_examples").select("id", { count: "exact", head: true })
      .then(({ count }) => { if (count !== null) setReplyExamplesCount(count); });

    // 紐付け済フィルター用：property_customersのline_user_idを取得
    // 2026-10-06 ⑫ 竹内「AIXツールひらくとき重すぎる」: 旧は GET /api/property-customers（全員の全列＋要望の項目＋会話の結合・約1.1MB）を
    //   line_user_id のためだけに読んでいた → 列1つだけ（約14KB）
    void supabase.from("property_customers").select("line_user_id").not("line_user_id", "is", null)
      .then(({ data }) => {
        const ids = new Set(((data ?? []) as Array<{ line_user_id: string | null }>).map((c) => c.line_user_id).filter(Boolean) as string[]);
        setLinkedLineUserIds(ids);
      }, () => {});

    // 2026-10-06 ⑫: 控えがある時（下のタブで戻ってきた）は読み込み中を出さず差分だけ（5分たっていれば丸ごと）
    if (conversationsRef.current.length > 0 || lineListCache()) void fetchConversationsAndMessages(true);
    else fetchConversationsAndMessages();

    // アクティブなタスク一覧を取得（Realtime フォールバック兼用）
    const refreshActiveTasks = () =>
      fetch("/api/line-tasks")
        .then((r) => r.ok ? r.json() : { tasks: [] })
        .then((d: { tasks: Array<{ id: string; conversation_id: string; task_type: string; created_at: string; customer_name: string }> }) => {
          const map: Record<string, Array<{ id: string; task_type: string; created_at: string; customer_name: string }>> = {};
          for (const t of d.tasks ?? []) {
            if (!map[t.conversation_id]) map[t.conversation_id] = [];
            map[t.conversation_id].push({ id: t.id, task_type: t.task_type, created_at: t.created_at, customer_name: t.customer_name });
          }
          setActiveTasks(map);
        })
        .catch(() => {});
    // お客様への約束（【必ず】・未履行）も同じタイミングで取る（カレンダー画面・朝の報告と同じ条件）
    const refreshOpenPromises = () =>
      supabase.from("calendar_events").select("id, conversation_id, event_type, title, start_at, notes")
        .eq("is_done", false).like("notes", `${PROMISE_MUST_MARK}%`).neq("event_type", "viewing").order("start_at", { ascending: true }).limit(200)
        .then(({ data }) => {
          const map: Record<string, Array<{ id: number; event_type: string | null; title: string; start_at: string; notes: string | null }>> = {};
          for (const r of (data ?? []) as Array<{ id: number; conversation_id: string | null; event_type: string | null; title: string; start_at: string; notes: string | null }>) {
            if (!r.conversation_id) continue;
            (map[r.conversation_id] ??= []).push({ id: r.id, event_type: r.event_type, title: r.title, start_at: r.start_at, notes: r.notes });
          }
          setOpenPromises(map);
        }, () => {});

    // 2026-09-18: 自動に切り替えた会話（切り替えた物だけが返る＝既定は手動）
    const refreshAutoSend = () =>
      supabase.from("conversations").select("id").eq("auto_send_enabled", true).limit(500)
        .then(({ data }) => { setAutoSendIds(new Set((data ?? []).map((r) => String(r.id)))); }, () => {});

    // 2026-09-27 竹内「それでおねがい」: AIX要対応（pending）も30秒の読み直しで取る。返信の後もその判断のカードを残し、
    //   ✅（AIX を送った）・取り下げ（ブレインが AIX なしと判断し直した・48時間）になったら次の読み直しで消える
    const refreshPendingAixItems = () =>
      supabase.from("aix_action_items").select("conversation_id, action, check_pattern, brain_analyzed_msg_ts, resolution_note, created_at")
        .eq("status", "pending").limit(500)
        .then(({ data }) => {
          const map: Record<string, PendingAixItem> = {};
          const morning: Record<string, { created_at: string | null; resolution_note: string | null }> = {};
          for (const r of (data ?? []) as Array<{ conversation_id: string; action: string | null; check_pattern: string | null; brain_analyzed_msg_ts: string | null; resolution_note?: string | null; created_at?: string | null }>) {
            if (r.action === "greeting_viewing" && String(r.resolution_note ?? "").startsWith("rule:viewing_morning_greeting")) {
              morning[String(r.conversation_id)] = { created_at: r.created_at ?? null, resolution_note: r.resolution_note ?? null };
            }
            // 2026-10-08: 内覧当日の朝の挨拶の行（別の行）より、ブレインの依頼の行をカードに使う
            if (map[String(r.conversation_id)] && String(r.resolution_note ?? "").startsWith("rule:viewing_morning_greeting")) continue;
            map[String(r.conversation_id)] = { action: r.action, check_pattern: r.check_pattern, brain_analyzed_msg_ts: r.brain_analyzed_msg_ts };
          }
          setPendingAixItems(map);
          setMorningGreetItems(morning);
        }, () => {});

    refreshActiveTasks();
    refreshOpenPromises();
    refreshAutoSend();
    refreshPendingAixItems();

    // 2026-09-21 竹内「読み込み中が重い原因はなにかな？」:
    //   下の購読は会話の UPDATE が1件届くたびに全件（会話＋直近90日のメッセージ・数MB）を読み直す作り。
    //   ⚠ 調べた時点（9/21）では conversations / messages は Realtime の publication（supabase_realtime）に
    //     入っておらず、この購読には何も届いていない（一覧の更新は30秒ごとの再取得だけで動いている）。
    //     publication に入れた瞬間に書き込みのたび数MBの読み直しが連発するので、先に束ねておく。
    //   → 2.5秒の間に来た再取得の依頼は1回にまとめる
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleFullRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(() => { refreshTimer = null; void fetchConversationsAndMessages(true); }, 2500);
    };

    /** Realtime の会話の行の下書き・AIX を画面の行へ当てる（旧の UPDATE の即時の扱いをそのまま関数にした） */
    const patchDraftFromRow = (c: Conversation, upd: SupabaseConversationRow): Conversation => {
      const newAiDraft = stripInternalTagsOrNull(upd.ai_draft);
      // "__SHOWN__" = スタッフが既に返信案を読み込み済み。
      // brain-sweepがその後にsuggestedAixMetaを書き込んでもUIに反映しない（返信+AIX誘導同時表示バグ防止）
      if (upd.ai_draft === "__SHOWN__") return { ...c, aiDraft: newAiDraft };
      // reply_mode="aix" のとき: テキストドラフトがあっても aiDraft を null 扱いにしてAIXのみ表示
      // （バックエンドのチェックポイントBをすり抜けた場合の最終防衛ライン）
      const newAixMeta = upd.suggested_aix_meta ?? null;
      if (newAixMeta?.reply_mode === "aix") return { ...c, aiDraft: null, suggestedAixMeta: newAixMeta };
      return { ...c, aiDraft: newAiDraft, suggestedAixMeta: newAixMeta };
    };
    /** 下書きが届いた時の仕事（プリ生成の印・表示済みキャッシュ・準備中の解除・次の一手の取り直し）。RT_LEAN では下書きの印が変わった時だけ */
    const runDraftSideEffects = (upd: SupabaseConversationRow) => {
      // async プリ生成完了 → preGenInProgress をクリア（sentinelは実下書きではないため除外）
      // 2026-09-21 竹内「完全にしまってたら返信しなくて大丈夫」: [返信不要] も sentinel（実下書きではない）
      if (upd.ai_draft && !isDraftSentinel(upd.ai_draft)) preGenInProgress.current.delete(String(upd.id));
      // 新しいAIドラフトが届いたら旧表示済みキャッシュは陳腐化 → 破棄（sentinel は除外）
      if (upd.ai_draft && !isDraftSentinel(upd.ai_draft)) {
        delete shownDraftCacheRef.current[String(upd.id)];
      }
      // sentinel が届いたら即座に draftPreparing をリセット（60秒待ち防止）
      if (upd.ai_draft && isDraftSentinel(upd.ai_draft) && upd.ai_draft !== "__SHOWN__" && selectedIdRef.current === String(upd.id)) {
        if (draftTimeoutRef.current) { clearTimeout(draftTimeoutRef.current); draftTimeoutRef.current = null; }
        setDraftPreparing(false);
      }
      // 新規顧客メッセージ → AI次アクション提案を再取得（dismiss もリセット）
      // 2026-09-14 API の漏れ調査: 画面が下書きを表示した印（__SHOWN__）の書き込みでも再取得（Haiku）していた
      //   → 会話を開くたびに2回以上。表示の印は新しい状態ではないので除く
      if (upd.ai_draft && upd.ai_draft !== "__SHOWN__") {
        const convId = String(upd.id);
        setNextActionMap((prev) => { const n = { ...prev }; delete n[convId]; return n; });
        setDismissedNextActionIds((prev) => { const n = new Set(prev); n.delete(convId); return n; });
        // 選択中の会話は useEffect([selectedId]) が再実行されないため、削除だけだとバナーが消えたままになる → 即再フェッチ
        if (selectedIdRef.current === convId) {
          nextActionFetchingRef.current.delete(convId);
          void fetchNextAction(convId);
        }
      }
    };
    // 2026-10-23 RT_LEAN: まとめて当てる会話の行（id → 最新の行）。当てた後に同じ行の下書き・AIX を旧と同じ決まりで直す（1回の描き直し）
    const rtPending = new Map<string, SupabaseConversationRow>();
    let rtFlushTimer: ReturnType<typeof setTimeout> | null = null;
    const flushRtPending = () => {
      if (rtFlushTimer) { clearTimeout(rtFlushTimer); rtFlushTimer = null; }
      if (!rtPending.size) return;
      const rows = [...rtPending.values()];
      rtPending.clear();
      refreshStatsRef.current.rowPatch += rows.length;
      applyConversationRows(rows);
      const byId = new Map(rows.filter((r) => r.ai_draft !== undefined).map((r) => [String(r.id), r] as const));
      if (byId.size) setConversations((prev) => prev.map((c) => { const r = byId.get(c.id); return r ? patchDraftFromRow(c, r) : c; }));
    };

    // Supabase real-time: 新しいメッセージ・会話をリアルタイム反映
    const channel = supabase
      .channel("realtime-messages")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "conversations" },
        (payload) => {
          // 2026-10-06 ⑫: 新しい会話はその行だけ足す（旧: 全件の読み直し）
          const row = payload.new as SupabaseConversationRow | null;
          if (row?.id) { refreshStatsRef.current.rowPatch++; applyConversationRows([row]); }
          else scheduleFullRefresh();
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "conversations" },
        (payload) => {
          const upd = payload.new as SupabaseConversationRow | null;
          // 2026-10-23 試験の会話の更新は選んでいない時は当てない（NEXT_PUBLIC_RT_IGNORE_TEST）
          if (shouldIgnoreTestRealtime(upd?.id, selectedIdRef.current)) {
            // 画面には当てないが、新しい下書きが来たら表示済みの控え・プリ生成の印は捨てる（後で選んだ時に古い下書きを戻さない）
            if (upd?.ai_draft && !isDraftSentinel(upd.ai_draft)) {
              preGenInProgress.current.delete(String(upd.id));
              delete shownDraftCacheRef.current[String(upd.id)];
            }
            return;
          }
          // 2026-10-23 RT_LEAN: 画面が使う列が変わっていない更新（脳の分析・下書きの試み・学習の印など）は何もしない。
          //   変わった更新は 0.4 秒まとめて当てる。下書き・AIX・電話の印が変わった時はすぐ（下の即時の扱いはそのまま）
          let rtDraftChanged = true;
          if (RT_LEAN && upd?.id) {
            const id = String(upd.id);
            // まとめ待ちの行がある時はそれと比べる（当てた行と比べると、まとめ待ちの間に元に戻した更新を読み飛ばして古い行を当ててしまう）
            const pend = rtPending.get(id);
            const prev = pend ? rowInfoOf(pend) : appliedRowInfoRef.current.get(id);
            const plan = rtUpdatePlan(prev?.fp ?? undefined, prev?.draftSig ?? undefined, prev ? prev.call : undefined, upd as unknown as Record<string, unknown>);
            if (plan.skip) { refreshStatsRef.current.rtSkip++; return; }
            rtDraftChanged = plan.draftChanged;
            // 電話の印の通知は当てる前の値と比べる（旧と同じ before を先に取る）
            const before = conversationsRef.current.find((c) => c.id === id);
            rtPending.set(id, upd);
            if (plan.urgent) flushRtPending();
            else { refreshStatsRef.current.rtBatched++; if (!rtFlushTimer) rtFlushTimer = setTimeout(flushRtPending, 400); }
            if (upd.call_tapped_at && Date.now() - Date.parse(upd.call_tapped_at) < 2 * 60_000 && before && before.callTappedAt !== upd.call_tapped_at) {
              showNotif("📞 電話ボタンが押されました", `${upd.customer_name || before.customerName || ""}さん — 出られなかった時は折り返しを`, "/");
            }
            if (rtDraftChanged && upd.ai_draft !== undefined) runDraftSideEffects(upd);
            return;
          }
          // 2026-10-06 ⑫: 変わった行だけ直す（旧: 1件の更新ごとに2.5秒後の全件の読み直し＝会話・メッセージ・物件顧客で約2MB）。
          //   下の下書き・AIX の即時の扱いはこの後に当てる（旧も全件の読み直しの後は DB の行の値になっていた）
          if (upd?.id) { refreshStatsRef.current.rowPatch++; applyConversationRows([upd]); }
          // 2026-10-02 竹内「不在の通知がはいるようにする」: お客様が「電話をかける」ボタンを押した（/api/call-tap が call_tapped_at を今にした）
          if (upd?.id && upd.call_tapped_at && Date.now() - Date.parse(upd.call_tapped_at) < 2 * 60_000) {
            const before = conversationsRef.current.find((c) => c.id === String(upd.id));
            if (before && before.callTappedAt !== upd.call_tapped_at) {
              showNotif("📞 電話ボタンが押されました", `${upd.customer_name || before.customerName || ""}さん — 出られなかった時は折り返しを`, "/");
            }
          }
          // ai_draft が payload に含まれていればローカルStateを即時更新（バナー遅延ゼロに）
          if (upd?.id && upd.ai_draft !== undefined) {
            setConversations((prev) => prev.map((c) => (c.id !== String(upd.id) ? c : patchDraftFromRow(c, upd))));
            runDraftSideEffects(upd);
          }
          if (!upd?.id) scheduleFullRefresh();
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        (payload) => {
          // 2026-10-23: テスト専用の会話（YUMA・YUMA2〜5）の通は選んでいない限り読み飛ばす（一覧の作り直し・並べ替えをしない・30秒の読み直しで追いつく）
          {
            const ign = payload.new as { conversation_id?: string | number; sender?: string } | null;
            if (shouldIgnoreTestRealtime(ign?.conversation_id, selectedIdRef.current)) {
              // 画面には当てないが、お客様の新しい通で古くなった表示済みの下書きの控えは捨てる（後で選んだ時に古い下書きを戻さない）
              if (ign?.sender === "customer") {
                const cid = String(ign.conversation_id);
                delete shownDraftCacheRef.current[cid];
                clearedShownDraftRef.current.delete(cid);
              }
              return;
            }
          }
          // お客様メッセージが届いたら通知＋手動既読を解除
          if (payload.new && (payload.new as { sender: string }).sender === "customer") {
            const msgText = (payload.new as { text?: string }).text || "新しいメッセージが届きました";
            const cid = String((payload.new as { conversation_id: number }).conversation_id);
            // 2026-10-09 竹内さん「テストの通知は切っておく」: YUMA の再生・試験が入れるお客様の通で通知を出さない（10/09 からテスト専用の会話 YUMA2〜 も）
            if (!isTestOnlyConversation(cid)) showNotif("AIX LINX — 新着メッセージ", msgText, "/");
            // 新しい顧客メッセージで旧ドラフトは古くなる → 表示済みキャッシュを破棄
            delete shownDraftCacheRef.current[cid];
            clearedShownDraftRef.current.delete(cid);
            // 返信入力中でも選択中の会話に届いたなら強制スクロール
            if (cid === selectedIdRef.current) forceScrollForCustomerMsgRef.current = true;
          }
          const newMsg = payload.new as { id: number; conversation_id: number; sender: string; text: string; image_url?: string; file_url?: string; file_name?: string; created_at: string; quoted_message_id?: string | null; is_aix_generated?: boolean | null };
          if (!newMsg?.id) {
            scheduleFullRefresh();
            return;
          }

          if (newMsg.sender === "customer") {
            const cidStr = String(newMsg.conversation_id);
            const prevAt = lastCustomerAtRef.current[cidStr];
            if (!prevAt || newMsg.created_at > prevAt) {
              lastCustomerAtRef.current = { ...lastCustomerAtRef.current, [cidStr]: newMsg.created_at };
              setLastCustomerAtMap(lastCustomerAtRef.current);
            }
          }
          // refで会話が存在するか確認（setState内でfetchを呼ぶのを避けるため）
          const found = conversationsRef.current.some((c) => c.id === String(newMsg.conversation_id));
          if (!found) {
            // 2026-10-06 ⑫: 一覧に無い会話のメッセージ → その会話の行だけ取る（旧: 全件の読み直し）
            void supabase.from("conversations").select(CONVERSATION_LIST_COLUMNS).eq("id", String(newMsg.conversation_id)).maybeSingle()
              .then(({ data }) => { if (data) { refreshStatsRef.current.rowPatch++; applyConversationRows([data as unknown as SupabaseConversationRow]); } else scheduleFullRefresh(); });
            return;
          }

          const msg = {
            id: String(newMsg.id),
            sender: newMsg.sender as "customer" | "staff",
            text: newMsg.text,
            imageUrl: newMsg.image_url || undefined,
            fileUrl: newMsg.file_url || undefined,
            fileName: newMsg.file_name || undefined,
            time: formatTime(newMsg.created_at),
            rawCreatedAt: newMsg.created_at,
            // 2026-10-13 ゆなまる: 別の端末・Worker から届いた AIX も AIX として持つ（無いと確認事項の帯が AIX の結果を手打ち扱いにする）
            isAix: !!newMsg.is_aix_generated,
            quotedMessageId: newMsg.quoted_message_id || undefined,
          };

          setConversations((prev) => {
            const next = prev.map((c) => {
              if (c.id !== String(newMsg.conversation_id)) return c;
              if (c.messages.some((m) => m.id === String(newMsg.id))) {
                return { ...c, lastMessage: newMsg.text, lastSender: newMsg.sender, updatedAt: newMsg.created_at };
              }
              return { ...c, messages: [...c.messages, msg], lastMessage: newMsg.text, lastSender: newMsg.sender, updatedAt: newMsg.created_at };
            }).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
            conversationsRef.current = next;
            return next;
          });

          // 2026-10-20 竹内さん「文を送ったのにまだ下書きに同じのが出ている」: 別の画面（別のタブ・端末・スタッフ・自動送信）がこの会話に送った →
          //   この画面の入力欄の下書きが「直していない AI の下書き」か「送った文とほぼ同じ」なら空にする（foreign-send-draft.ts）。戻す NEXT_PUBLIC_FOREIGN_SEND_CLEAR=off
          if (FOREIGN_SEND_CLEAR && newMsg.sender === "staff" && String(newMsg.conversation_id) === selectedIdRef.current) {
            handleForeignStaffSendRef.current(newMsg.text ?? "", newMsg.created_at);
          }

          // 選択中の会話にお客様メッセージが届いた → 即ドラフト生成
          // （Effect1はid変更時のみ起動するためここで補完する）
          if (newMsg.sender === "customer" && String(newMsg.conversation_id) === selectedIdRef.current) {
            const conv = conversationsRef.current.find(c => c.id === selectedIdRef.current);
            // bg-async側のSKIP_STATUSESと必ず一致させる（closed_lost欠落で毎回待ちぼうけになるバグがあった）
            const skipStatuses = new Set(["applying", "screening", "contract", "closed_won", "closed_lost"]);
            const ns = conv ? (STATUS_ALIAS[conv.status] ?? conv.status) : "";
            if (conv && !conv.aiDraft && !skipStatuses.has(ns) && !draftTimeoutRef.current) {
              triggerBgDraftGeneration(selectedIdRef.current);
            }
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "messages" },
        (payload) => {
          // 2026-10-28 竹内さん「削除された部分に対しての返信が出ないように」: お客様が LINE で送信を取り消すと webhook が messages の行を消す。
          //   画面は INSERT しか見ていなかったので取り消した通が出たままだった → 取り消し済みと分かる形にする（読み直すと消える）。
          //   入れる NEXT_PUBLIC_UNSEND_DELETE_UI=on（既定 off）
          if ((process.env.NEXT_PUBLIC_UNSEND_DELETE_UI ?? "").trim().toLowerCase() !== "on") return;
          const oldId = (payload.old as { id?: string | number } | null)?.id;
          if (oldId === undefined || oldId === null) return;
          const mid = String(oldId);
          setConversations((prev) => {
            let hit = false;
            const next = prev.map((c) => {
              if (!c.messages.some((m) => m.id === mid)) return c;
              hit = true;
              return { ...c, messages: c.messages.map((m) => (m.id === mid ? { ...m, text: "（この通は送信が取り消されました）", imageUrl: undefined, fileUrl: undefined } : m)) };
            });
            if (!hit) return prev;
            conversationsRef.current = next;
            return next;
          });
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages" },
        (payload) => {
          // image_url / file_url が後から埋まったとき（画像・ファイルの非同期取得）に反映する
          const upd = payload.new as { id: number; conversation_id: number; image_url?: string; image_expires_at?: string; file_url?: string; file_name?: string };
          if (!upd?.id || (!upd.image_url && !upd.file_url)) return;
          if (shouldIgnoreTestRealtime(upd.conversation_id, selectedIdRef.current)) return;
          setConversations((prev) =>
            prev.map((c) => {
              if (c.id !== String(upd.conversation_id)) return c;
              return {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === String(upd.id)
                    ? {
                        ...m,
                        ...(upd.image_url ? { imageUrl: upd.image_url } : {}),
                        ...(upd.file_url ? { fileUrl: upd.file_url, fileName: upd.file_name || m.fileName } : {}),
                        imageExpiresAt: upd.image_expires_at || m.imageExpiresAt,
                      }
                    : m
                ),
              };
            })
          );
        }
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          scheduleFullRefresh();
        }
      });

    // フォールバック: 3秒ごとにポーリング（realtime漏れ対策・返信中に届いたメッセージも確実に反映）
    // タスクバッジも同期（Realtime publication 未設定 or 接続切れ時のフォールバック）
    // 2026-10-23 竹内「かなり重くなることもある LINE の画面」: 見ていない画面（裏のタブ・閉じたスマホ）は休む（1台で1分に約10回の読み取り）。
    //   見える画面に戻った時、前回から30秒たっていればすぐ1回読む（新着の通知は Realtime のまま届く）
    let lastPollTickAt = Date.now();
    const pollTick = () => {
      lastPollTickAt = Date.now();
      fetchConversationsAndMessages(true);
      refreshActiveTasks();
      refreshOpenPromises();
      refreshPendingAixItems();
    };
    const pollInterval = setInterval(() => {
      if (pageHidden()) return;
      pollTick();
    }, 30_000); // Realtimeが差分を拾うため30秒で十分（6秒は入力中ラグの原因）
    const onVisible = () => {
      if (!LIST_POLL_LEAN || document.visibilityState !== "visible") return;
      if (Date.now() - lastPollTickAt >= 30_000) pollTick();
    };
    document.addEventListener("visibilitychange", onVisible);

    // カレンダーアラーム（1分ごとに予定開始15分前・開始時刻を通知）
    const calendarAlarm = setInterval(async () => {
      const now = new Date();
      const from = now.toISOString();
      const to = new Date(now.getTime() + 16 * 60 * 1000).toISOString();
      const { data } = await supabase
        .from("calendar_events")
        .select("id, title, customer_name, start_at, event_type")
        .gte("start_at", from)
        .lte("start_at", to)
        .eq("all_day", false);
      if (!data) return;
      for (const ev of data) {
        const start = new Date(ev.start_at).getTime();
        const diff = start - now.getTime(); // ms
        const key15 = `15_${ev.id}`;
        const key0 = `0_${ev.id}`;
        const emoji = ev.event_type === "viewing" ? "🔍" : ev.event_type === "contract" ? "📝" : ev.event_type === "key_handover" ? "🔑" : "📌";
        if (diff >= 14 * 60 * 1000 && diff < 16 * 60 * 1000 && !notifiedCalendarIds.current.has(key15)) {
          notifiedCalendarIds.current.add(key15);
          showNotif(`${emoji} まもなく開始 — ${ev.title}`, `${ev.customer_name} の予定が15分後に始まります`, "/calendar");
        }
        if (diff >= 0 && diff < 2 * 60 * 1000 && !notifiedCalendarIds.current.has(key0)) {
          notifiedCalendarIds.current.add(key0);
          showNotif(`${emoji} 開始時刻です — ${ev.title}`, `${ev.customer_name} の予定が始まります`, "/calendar");
        }
      }
    }, 60 * 1000);

    // 2026-10-06 ⑫: 物件顧客（条件・追加条件の帯）は Realtime で変わった行だけ直す（publication に入っている）。
    //   一覧の静かな読み直しでは物件顧客を全部（233行・428KB）読み直さない
    const pcChannel = supabase
      .channel("realtime-property-customers")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "property_customers" }, (payload) => {
        const pc = payload.new as PropertyCustomerRow | null;
        if (!pc?.id) return;
        const convIds = conversationsRef.current.filter((c) => c.propertyCustomerId === pc.id).map((c) => c.id);
        if (!convIds.length) return;
        // 2026-10-23: 試験の片付けが戻すテスト専用の会話の条件の行は、その会話を選んでいない限り読み飛ばす
        if (shouldIgnoreTestRealtimeForConvs(convIds, selectedIdRef.current)) return;
        const entry = linkedEntryOf(pc);
        setLinkedCustomerMap((prev) => {
          const next = { ...prev };
          for (const id of convIds) next[id] = { ...(prev[id] ?? {}), ...entry };
          return next;
        });
      })
      .subscribe();

    // line_tasks リアルタイム購読（自動検知タスクをUIに即時反映）
    const taskChannel = supabase
      .channel("realtime-line-tasks")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "line_tasks" },
        (payload) => {
          const t = payload.new as { id: string; conversation_id: string; task_type: string; created_at: string; customer_name: string; status: string };
          if (t.status === "pending") {
            setActiveTasks((prev) => {
              const existing = prev[t.conversation_id] ?? [];
              if (existing.some((x) => x.id === t.id)) return prev;
              return { ...prev, [t.conversation_id]: [...existing, { id: t.id, task_type: t.task_type, created_at: t.created_at, customer_name: t.customer_name }] };
            });
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "line_tasks" },
        (payload) => {
          const t = payload.new as { id: string; conversation_id: string; status: string };
          if (t.status === "completed" || t.status === "cancelled") {
            setActiveTasks((prev) => {
              const filtered = (prev[t.conversation_id] ?? []).filter((x) => x.id !== t.id);
              if (filtered.length === 0) {
                const next = { ...prev }; delete next[t.conversation_id]; return next;
              }
              return { ...prev, [t.conversation_id]: filtered };
            });
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
      supabase.removeChannel(taskChannel);
      supabase.removeChannel(pcChannel);
      clearInterval(calendarAlarm);
      clearInterval(pollInterval);
      document.removeEventListener("visibilitychange", onVisible);
      if (refreshTimer) clearTimeout(refreshTimer);
      if (rtFlushTimer) clearTimeout(rtFlushTimer);
    };
  }, []);

  // 引用（リプライ）元メッセージの解決：quoted_message_id → messages.line_message_id でJOIN
  const quotedIdsKey = useMemo(() => {
    if (!selectedId) return "";
    const conv = conversations.find((c) => c.id === selectedId);
    const ids = Array.from(new Set(
      (conv?.messages || [])
        .map((m) => m.quotedMessageId)
        .filter((id): id is string => !!id)
    )).sort();
    return ids.join(",");
  }, [conversations, selectedId]);
  // 2026-10-07 竹内（Ryoichi kiritsuke）: 引用先の画像のサムネイル・どの物件の資料かも読む（app/components/QuotedReplyBanner.tsx）
  const quotedMessageMap = useQuotedMessages(selectedId, quotedIdsKey);

  // 会話を開いたとき：その会話の全メッセージを再取得（90日制限を超える古い履歴も表示）
  //   2026-10-06 ⑫: 一覧はメッセージを持たなくなったので、開いた会話のメッセージはここで1回だけ読む（下の「0件の会話」の取得と二重にしない）
  const messagesFetchedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedId) return;
    messagesFetchedForRef.current = selectedId; // 読んでいる最中（下の「0件の会話」の取得はしない）
    supabase
      .from("messages")
      .select("*")
      .eq("conversation_id", selectedId)
      .order("created_at", { ascending: true })
      .then(({ data, error }) => {
        if (error) {
          // 文字列IDで失敗した場合は数値IDでリトライ
          const convIdNum = Number(selectedId);
          if (!isNaN(convIdNum)) {
            supabase
              .from("messages")
              .select("*")
              .eq("conversation_id", convIdNum)
              .order("created_at", { ascending: true })
              .then(({ data: data2 }) => {
                if (!data2 || data2.length === 0) return;
                const msgs = data2.map((m: SupabaseMessageRow) => ({
                  id: String(m.id),
                  sender: m.sender,
                  text: m.text,
                  imageUrl: m.image_url || undefined,
                  imageExpiresAt: m.image_expires_at || undefined,
          fileUrl: m.file_url || undefined,
          fileName: m.file_name || undefined,
                  time: formatTime(m.created_at),
                  rawCreatedAt: m.created_at,
                  isAix: m.is_aix_generated || false,
                  quotedMessageId: m.quoted_message_id || undefined,
          speakerName: (m as { speaker_name?: string | null }).speaker_name || undefined,
                  lineMessageId: m.line_message_id || undefined,
                }));
                setConversations((prev) =>
                  prev.map((c) => (c.id === selectedId ? { ...c, messages: msgs } : c))
                );
                scrollAfterFetchRef.current = selectedId;
                // DOM描画後に追加スクロール（フォールバック。検索から開いた場合はヒット位置へ）
                setTimeout(() => scrollToBottom(), 80);
              });
          }
          return;
        }
        if (!data || data.length === 0) {
          // 空データで上書きしない（既存メッセージを保持）
          return;
        }
        const msgs = data.map((m: SupabaseMessageRow) => ({
          id: String(m.id),
          sender: m.sender,
          text: m.text,
          imageUrl: m.image_url || undefined,
          imageExpiresAt: m.image_expires_at || undefined,
          fileUrl: m.file_url || undefined,
          fileName: m.file_name || undefined,
          time: formatTime(m.created_at),
          rawCreatedAt: m.created_at,
          isAix: m.is_aix_generated || false,
          quotedMessageId: m.quoted_message_id || undefined,
          speakerName: (m as { speaker_name?: string | null }).speaker_name || undefined,
          lineMessageId: m.line_message_id || undefined,
        }));
        scrollAfterFetchRef.current = selectedId;
        // 一覧に会話が無い時に届いた（?conv= 直遷移で一覧より先）→ 印を外し、下の「0件の会話」の取得が一覧の読み込み後に補う
        if (!conversationsRef.current.some((c) => c.id === selectedId) && messagesFetchedForRef.current === selectedId) messagesFetchedForRef.current = null;
        setConversations((prev) =>
          prev.map((c) => (c.id === selectedId ? { ...c, messages: msgs } : c))
        );
        // DOM描画後に追加スクロール（長い履歴がレンダリングされた後を保証。検索から開いた場合はヒット位置へ）
        setTimeout(() => scrollToBottom(), 80);
      });
  }, [selectedId]);

  // 会話切り替え時に条件パネルを閉じる
  useEffect(() => { setShowCondPanel(false); }, [selectedId]);

  // AIドラフトがセットされたとき（draftIsAi=trueかつ内容あり）→ textareaを末尾にスクロール
  useEffect(() => {
    if (!draftIsAi || !replyDraft) return;
    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      const ta = textareaRef.current;
      ta.style.height = "auto";
      const newH = ta.scrollHeight; // CSSのmaxHeightで制御するのでJS上限なし
      ta.style.height = `${newH}px`;
      setTextareaHeightPx(newH);
      ta.scrollTop = ta.scrollHeight;
    });
  }, [replyDraft, draftIsAi]);

  // メッセージが0件の会話を選択したとき、個別に取得して補完する
  // conversations.length を依存に加えることで、?conv= 直遷移時（conversations未ロード状態でselectedId設定）
  // の race condition を修正: conversations初回ロード完了後に再発火してメッセージを補完する
  useEffect(() => {
    if (!selectedId) return;
    const conv = conversations.find(c => c.id === selectedId);
    if (!conv || (conv.messages && conv.messages.length > 0)) return;
    // 開いた時の取得（上）が既にこの会話を読んでいる → 二重に読まない（?conv= 直遷移で一覧より先に開いた時だけここで補う）
    if (messagesFetchedForRef.current === selectedId) return;
    void (async () => {
      const { data } = await supabase
        .from("messages")
        .select("*")
        .eq("conversation_id", selectedId)
        .order("created_at", { ascending: true })
        .limit(300);
      if (!data || data.length === 0) return;
      const msgs = (data as SupabaseMessageRow[]).map(m => ({
        id: String(m.id),
        sender: m.sender,
        text: m.text,
        imageUrl: m.image_url || undefined,
        imageExpiresAt: m.image_expires_at || undefined,
        fileUrl: m.file_url || undefined,
        fileName: m.file_name || undefined,
        time: formatTime(m.created_at),
        rawCreatedAt: m.created_at,
        isAix: m.is_aix_generated || false,
        quotedMessageId: m.quoted_message_id || undefined,
          speakerName: (m as { speaker_name?: string | null }).speaker_name || undefined,
        lineMessageId: m.line_message_id || undefined,
      }));
      setConversations(prev => prev.map(c =>
        c.id === selectedId ? { ...c, messages: msgs } : c
      ));
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, conversations.length]);

  // 受信直後でまだ取得中の画像（text が「[画像]…」で image_url 未設定）を3秒ごとに取り直す。
  // 画像は webhook が LINE から取得→読み取り→Storage 保存してから image_url を埋める（数秒〜20秒）。
  // messages は Realtime 配信の対象外で一覧の更新は30秒ごとのため、それまで空の枠だけが並んでいた（2026-09-12 Sさん事例）
  const pendingImageIdsKey = useMemo(() => {
    if (!selectedId) return "";
    const conv = conversations.find((c) => c.id === selectedId);
    const since = Date.now() - 10 * 60 * 1000;
    return (conv?.messages || [])
      // 2026-09-17 友哉事例: ファイル（[ファイル] 〜 で file_url 未設定）も同じ経路で埋め直す
      .filter((m) => m.sender === "customer"
        && ((!m.imageUrl && (m.text || "").startsWith("[画像]")) || (!m.fileUrl && (m.text || "").startsWith("[ファイル]")))
        && m.rawCreatedAt && new Date(m.rawCreatedAt).getTime() > since)
      .map((m) => m.id)
      .join(",");
  }, [conversations, selectedId]);
  useEffect(() => {
    if (!selectedId || !pendingImageIdsKey) return;
    const ids = pendingImageIdsKey.split(",");
    const convId = selectedId;
    const startedAt = Date.now();
    const timer = setInterval(async () => {
      if (Date.now() - startedAt > 3 * 60 * 1000) { clearInterval(timer); return; }
      if (pageHidden()) return; // 2026-10-23: 見ていない画面では読まない
      const { data } = await supabase
        .from("messages")
        .select("id, text, image_url, image_expires_at, file_url, file_name")
        .in("id", ids)
        .or("image_url.not.is.null,file_url.not.is.null");
      if (!data || data.length === 0) return;
      const filled = new Map((data as { id: string; text: string; image_url: string | null; image_expires_at?: string | null; file_url?: string | null; file_name?: string | null }[])
        .map((r) => [String(r.id), r]));
      setConversations((prev) => prev.map((c) => c.id !== convId ? c : {
        ...c,
        messages: c.messages.map((m) => {
          const r = filled.get(m.id);
          if (!r) return m;
          return {
            ...m,
            ...(r.image_url ? { imageUrl: r.image_url } : {}),
            ...(r.file_url ? { fileUrl: r.file_url, fileName: r.file_name || m.fileName } : {}),
            text: r.text || m.text,
            imageExpiresAt: r.image_expires_at || m.imageExpiresAt,
          };
        }),
      }));
    }, 3000);
    return () => clearInterval(timer);
  }, [selectedId, pendingImageIdsKey]);

  // 会話選択時にAI次アクション提案を取得（未取得の場合のみ）
  useEffect(() => {
    if (!selectedId) return;
    if (nextActionMap[selectedId] === undefined) {
      void fetchNextAction(selectedId);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // 会話切り替え時に予約送信一覧を取得
  useEffect(() => {
    if (!selectedId) { setScheduledMsgsList([]); return; }
    supabase.from("scheduled_messages")
      .select("id, text, image_urls, scheduled_at")
      .eq("conversation_id", selectedId)
      .eq("status", "pending")
      .order("scheduled_at", { ascending: true })
      .then(({ data }) => setScheduledMsgsList((data ?? []) as { id: string; text: string | null; image_urls: string[]; scheduled_at: string }[]));
  }, [selectedId]);

  // 予約送信リストを30秒ごとに自動更新（送信済みになったらバッジを自動消去 + 失敗通知）
  useEffect(() => {
    if (!selectedId) return;
    // 2026-10-23: 見ていない間に飛ばした回があれば、見える画面に戻った時にすぐ1回読む（失敗の知らせを最大30秒遅らせない）
    let skippedWhileHidden = false;
    let checking = false;
    const check = async () => {
      if (pageHidden()) { skippedWhileHidden = true; return; } // 見ていない画面では読まない（DB で上位の読み取り・1台で1分に4回）
      if (checking) return;
      checking = true;
      try { await checkOnce(); } finally { checking = false; }
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible" || !skippedWhileHidden) return;
      skippedWhileHidden = false;
      void check();
    };
    const checkOnce = async () => {
      const [{ data: pending }, { data: failed }] = await Promise.all([
        supabase.from("scheduled_messages")
          .select("id, text, image_urls, scheduled_at")
          .eq("conversation_id", selectedId)
          .eq("status", "pending")
          .order("scheduled_at", { ascending: true }),
        supabase.from("scheduled_messages")
          .select("id, error")
          .eq("conversation_id", selectedId)
          .eq("status", "failed")
          .order("scheduled_at", { ascending: false })
          .limit(1),
      ]);
      if (pending) setScheduledMsgsList(pending as { id: string; text: string | null; image_urls: string[]; scheduled_at: string }[]);
      if (failed && failed.length > 0) {
        const errMsg = (failed[0] as { id: string; error?: string }).error;
        setError(`⚠️ 予約送信が失敗しました: ${errMsg ?? "LINE送信エラー"}`);
        // 通知済みにしてDB上で acknowledged に更新（再通知防止）
        const { error: ackErr } = await supabase.from("scheduled_messages").update({ status: "failed_ack" }).eq("id", (failed[0] as { id: string }).id);
        if (ackErr) console.error("[scheduled] failed_ack更新失敗:", ackErr.message);
      }
    };
    const interval = setInterval(() => { void check(); }, 30000);
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(interval); document.removeEventListener("visibilitychange", onVisible); };
  }, [selectedId]);

  // キーワード履歴を localStorage から読み込む
  useEffect(() => {
    try {
      const saved = localStorage.getItem("sparkle_keyword_history");
      if (saved) setSparkleKeywordHistory(JSON.parse(saved) as string[]);
    } catch { /* ignore */ }
  }, []);

  const addKeywordToHistory = (kw: string) => {
    setSparkleKeywordHistory((prev) => {
      const next = [kw, ...prev.filter((h) => h !== kw)].slice(0, 20);
      try { localStorage.setItem("sparkle_keyword_history", JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  // scrollTop を直接セットする最確実スクロール（scrollIntoView より信頼性が高い）
  const scrollToBottom = () => {
    const el = chatScrollRef.current;
    if (!el) return;
    const jump = searchJumpRef.current;
    if (jump && Date.now() < jump.until) {
      const target = document.getElementById(`msg-${jump.id}`);
      if (target) { target.scrollIntoView({ block: "center" }); return; }
    }
    el.scrollTop = el.scrollHeight;
  };

  // 会話を開いたとき：DOM描画後に最下部へ（requestAnimationFrameで描画完了を待つ）
  useEffect(() => {
    if (!selectedId) return;
    // 本文検索から開いた場合は一番新しいヒットへ着地（以降の scrollToBottom はここへ飛ぶ）
    searchJumpRef.current = searchHitMsgIds.length > 0
      ? { id: searchHitMsgIds[searchHitMsgIds.length - 1], until: Date.now() + 10000 }
      : null;
    const matchedMsgIds = aiSearchMessageIds[selectedId] || [];
    if (matchedMsgIds.length > 0) {
      // AI検索マッチがあればそのメッセージへ
      setTimeout(() => {
        const el = document.getElementById(`msg-${matchedMsgIds[0]}`);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
        else scrollToBottom();
      }, 100);
    } else {
      // 描画完了後に最下部へ（hidden→flex切替後のレイアウト確定を待つため2段RAF+タイムアウト）
      justOpenedRef.current = true;
      requestAnimationFrame(() => requestAnimationFrame(() => scrollToBottom()));
      setTimeout(() => { if (justOpenedRef.current) { justOpenedRef.current = false; scrollToBottom(); } }, 120);
    }
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  // 2026-09-11: 会話を開いた時に必ず最新メッセージを表示する。
  // チャット面は常時DOMにあり hidden(display:none)⇔flex を切り替える構造のため、
  // 切替直後は scrollHeight=0 で「最下部へ」が空振りする。既存の rAF/80ms/120ms は
  // その待ち時間を当て推量で埋めていたが、履歴が長い（メッセージは件数制限なしで全件取得）
  // ほど描画が遅れて競争に負け、先頭付近に取り残されていた。画像（単一画像は max-h-56 で
  // 読み込み前の高さ0）は取り残される距離を広げる二次要因。
  // タイマーではなく「高さが変わったら最下部へ」に変え、伸びが続く限り追従を延長する。
  // ユーザーが操作したら即中止（読んでいる最中に引き戻さない）。
  useEffect(() => {
    if (!selectedId) return;
    if ((aiSearchMessageIds[selectedId] || []).length > 0) return; // AI検索は該当メッセージへ飛ばすので追従しない
    let active = true;
    let ro: ResizeObserver | null = null;
    let raf = 0;
    let attached: HTMLDivElement | null = null;
    let softUntil = Date.now() + 1500;
    const hardUntil = Date.now() + 10000;
    // ユーザーが触ったら追従を止め、検索ヒットへの着地指定も解除（以後は通常どおり最下部へ）
    const stop = () => { active = false; searchJumpRef.current = null; };
    const attach = () => {
      if (!active) return;
      const el = chatScrollRef.current;
      const content = el?.firstElementChild;
      // 切替直後は ref 未設定・中身未描画のことがあるので用意できるまで待つ
      if (!el || !content) {
        if (Date.now() < hardUntil) raf = requestAnimationFrame(attach);
        return;
      }
      attached = el;
      scrollToBottom(); // 検索から開いた場合はヒット位置へ
      ro = new ResizeObserver(() => {
        const now = Date.now();
        if (!active || now > softUntil || now > hardUntil) return;
        scrollToBottom();
        softUntil = now + 1500; // 描画・画像が順次入る間は追従を延長
      });
      ro.observe(content);
      el.addEventListener("wheel", stop, { passive: true });
      el.addEventListener("touchmove", stop, { passive: true });
    };
    attach();
    return () => {
      active = false;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      attached?.removeEventListener("wheel", stop);
      attached?.removeEventListener("touchmove", stop);
    };
    // mobileView も依存に入れる: hidden→flex に切り替わった時点で改めて追従し直す
  }, [selectedId, mobileView]); // eslint-disable-line react-hooks/exhaustive-deps

  // メッセージ更新時スクロール
  useEffect(() => {
    if (!chatScrollRef.current) return;
    if (scrollAfterFetchRef.current) {
      // Effect1のfetch完了 → 確実に最下部へ（全メッセージ描画後）
      scrollAfterFetchRef.current = "";
      justOpenedRef.current = false;
      scrollToBottom();
      return;
    }
    if (justOpenedRef.current) {
      // 既存メッセージが先に更新された場合のフォールバック
      justOpenedRef.current = false;
      scrollToBottom();
      return;
    }
    // 選択中の会話にお客様メッセージが届いたら返信中でも強制スクロール
    if (forceScrollForCustomerMsgRef.current) {
      forceScrollForCustomerMsgRef.current = false;
      scrollToBottom();
      return;
    }
    // リアルタイム受信・ポーリング：下部付近にいるときだけスクロール
    const el = chatScrollRef.current;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distFromBottom < 150) {
      el.scrollTop = el.scrollHeight;
    }
  }, [conversations]);

  // ── 2026-10-06 ⑫ 一覧の読み込みを変わった所だけに（app/lib/conversation-list-sync.ts）──
  const lastFullRefreshAtRef = useRef<number | null>(lineListCache()?.lastFullAt ?? null);
  const lastPollAtRef = useRef<number | null>(lineListCache()?.lastPollAt ?? null);
  /** 読み直しの回数（測る用・window.__aixListRefresh で見られる） */
  const refreshStatsRef = useRef<{ full: number; delta: number; rowPatch: number; rtSkip: number; rtBatched: number; startedAt: number }>({ full: 0, delta: 0, rowPatch: 0, rtSkip: 0, rtBatched: 0, startedAt: Date.now() });
  /** 2026-10-23 RT_LEAN: 最後に画面へ当てた行の「画面が使う列の指紋・下書きの印・電話の印」（Realtime・読み直しの両方で更新） */
  const appliedRowInfoRef = useRef<Map<string, { fp: string | null; draftSig: string | null; call: string | null }>>(new Map());
  useEffect(() => { (window as unknown as { __aixListRefresh?: unknown }).__aixListRefresh = refreshStatsRef.current; }, []);
  /** 会話ごとのお客様の最後の発言の時刻（DB の集計）。一覧の未読・AIX の鮮度・下書きの先回りに使う */
  const lastCustomerAtRef = useRef<Record<string, string>>(lineListCache()?.lastCustomerAt ?? {});
  const [lastCustomerAtMap, setLastCustomerAtMap] = useState<Record<string, string>>(() => lineListCache()?.lastCustomerAt ?? {});
  // 一覧の控えを画面をまたいで残す（下のタブで戻った時にすぐ出す）。読み込み中（空）の時は書かない
  useEffect(() => {
    if (!conversations.length) return;
    cacheSet<LineListCache>(LINE_LIST_CACHE_KEY, {
      conversations, selectedId, linkedCustomerMap, lastCustomerAt: lastCustomerAtMap,
      postApply: [...postApplyConvIds], hot: [...hotConvIds], flagged: [...flaggedConvIds], linkedLineUserIds: [...linkedLineUserIds],
      hasMore: hasMoreConversations, lastFullAt: lastFullRefreshAtRef.current, lastPollAt: lastPollAtRef.current,
    });
  }, [conversations, selectedId, linkedCustomerMap, lastCustomerAtMap, postApplyConvIds, hotConvIds, flaggedConvIds, linkedLineUserIds, hasMoreConversations]);
  const refreshLastCustomerAt = async () => {
    const { data, error } = await supabase.rpc("conversation_last_customer_at");
    if (error || !data) return;
    const map: Record<string, string> = {};
    for (const r of data as Array<{ conversation_id: string; last_customer_at: string }>) map[String(r.conversation_id)] = r.last_customer_at;
    lastCustomerAtRef.current = map;
    setLastCustomerAtMap(map);
  };
  const linkedCustomerMapRef = useRef(linkedCustomerMap);
  useEffect(() => { linkedCustomerMapRef.current = linkedCustomerMap; }, [linkedCustomerMap]);
  /** 2026-10-23 RT_LEAN: 画面へ当てた行の印を覚える（Realtime・差分・丸ごと・最初の40件のどれで当てても。覚えないと古い印と比べて読み飛ばしを誤る） */
  const recordAppliedRows = (rows: SupabaseConversationRow[]) => {
    if (!RT_LEAN) return;
    for (const r of rows) appliedRowInfoRef.current.set(String(r.id), rowInfoOf(r));
  };
  /** DB の会話の行（Realtime・差分の読み直し）を一覧に当てる。読み込み済みのメッセージは残す */
  const applyConversationRows = (rows: SupabaseConversationRow[]) => {
    if (!rows.length) return;
    recordAppliedRows(rows);
    setConversations((prev) => {
      const next = upsertConversationRows(prev, rows, (r) => String(r.id), (r, existing) => {
        const item = conversationRowToItem(r, existing?.messages ?? []);
        return existing ? { ...existing, ...item, messages: existing.messages } : item;
      });
      conversationsRef.current = next;
      return next;
    });
    const patchSet = (prev: Set<string>, pick: (r: SupabaseConversationRow) => boolean) => {
      let changed = false;
      const n = new Set(prev);
      for (const r of rows) {
        const id = String(r.id);
        const want = pick(r);
        if (want && !n.has(id)) { n.add(id); changed = true; }
        if (!want && n.has(id)) { n.delete(id); changed = true; }
      }
      return changed ? n : prev;
    };
    setPostApplyConvIds((prev) => patchSet(prev, (r) => !!r.is_post_apply));
    setHotConvIds((prev) => patchSet(prev, (r) => !!r.is_hot));
    setFlaggedConvIds((prev) => patchSet(prev, (r) => !!r.is_flagged));
  };

  /** 物件顧客の行 → 会話画面の紐付けの情報（一覧の読み込み・Realtime の両方で使う） */
  const linkedEntryOf = (pc: PropertyCustomerRow) => ({
    id: pc.id,
    name: pc.customer_name,
    conditions: formatConditions(pc),
    propertyStatus: pc.status || undefined,
    lastPropertySentAt: pc.last_property_sent_at || null,
    ai_summary: pc.ai_summary || null,
    additional_conditions: pc.additional_conditions ?? null,
    structured: {
      move_in_time: pc.move_in_time ?? null,
      rent_max: pc.rent_max ?? null,
      desired_area: pc.desired_area ?? null,
      walk_minutes: pc.walk_minutes ?? null,
      floor_plan: pc.floor_plan ?? null,
      initial_cost_limit: pc.initial_cost_limit ?? null,
      building_age: pc.building_age ?? null,
      other_requests: pc.other_requests ?? pc.preferences ?? null,
    } as CustomerStructuredForGen,
    rawData: pc,
  });

  // 2026-10-23 RT_IGNORE_TEST: テスト専用の会話の物件顧客の更新は選んでいない時は読み飛ばす。静かな読み直しは知っている物件顧客を読まないので、
  //   テスト専用の会話を選んだ時にその行だけ読み直す（読まないと条件の帯が古いまま）
  useEffect(() => {
    if (!RT_IGNORE_TEST || !selectedId || !isTestOnlyConversation(selectedId)) return;
    const pcId = conversationsRef.current.find((c) => c.id === selectedId)?.propertyCustomerId;
    if (!pcId) return;
    void supabase.from("property_customers").select(PC_LINK_COLUMNS).eq("id", pcId).maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        const pc = data as unknown as PropertyCustomerRow;
        const entry = linkedEntryOf(pc);
        const convIds = conversationsRef.current.filter((c) => c.propertyCustomerId === pc.id).map((c) => c.id);
        setLinkedCustomerMap((prev) => {
          const next = { ...prev };
          for (const id of convIds) next[id] = { ...(prev[id] ?? {}), ...entry };
          return next;
        });
      }, () => {});
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchConversationsAndMessages = async (silent = false, retries = 0) => {
    if (!silent) setPageLoading(true);
    if (!silent) setError("");

    // ── 2026-09-21 竹内「公式LINEは開くとき軽い。連絡来てないお客さんは下までいかな読み取らんようになっているのでは」──
    //   旧: 会話を全件＋直近90日のメッセージを読み終わるまで「読み込み中」だった。
    //   → 最初は**直近の会話40件だけ**（メッセージなし・一覧の行は DB の last_message で出せる）を読んで、すぐ一覧を出す。
    //     残り（全件の会話・メッセージ）はこの後に続けて読む（要対応・AIX の件数、検索、未読数が正しくなるように）。
    if (!silent) {
      // 2026-10-28 一覧の固まり（DB 全体が止まった時）: 端末の控え（直近40件・要る列だけ）を先に出し、最初の読み込みは短く打ち切る（app/lib/list-snapshot.ts・NEXT_PUBLIC_LIST_SNAPSHOT 既定 off）
      if (LIST_SNAPSHOT_ON && conversationsRef.current.length === 0) {
        const snap = loadListSnapshot<SupabaseConversationRow>(typeof window !== "undefined" ? window.localStorage : null);
        if (snap && snap.length) {
          const items = snap.map((r) => conversationRowToItem(r, []));
          conversationsRef.current = items;
          setConversations(items);
          setSelectedId((prev) => prev || String(snap[0].id));
          setPageLoading(false);
          console.log(JSON.stringify({ tag: "list:snapshot-shown", rows: snap.length }));
        }
      }
      const firstQuery = supabase
        .from("conversations")
        .select(CONVERSATION_LIST_COLUMNS)
        .order("updated_at", { ascending: false })
        .limit(FIRST_PAGE_CONVERSATIONS);
      const { data: firstRows, error: firstErr } = LIST_SNAPSHOT_ON && typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
        ? await firstQuery.abortSignal(AbortSignal.timeout(LIST_FIRST_PAGE_TIMEOUT_MS))
        : await firstQuery;
      if (firstErr && LIST_SNAPSHOT_ON) console.warn(JSON.stringify({ tag: "list:first-page-failed", error: String(firstErr.message ?? firstErr).slice(0, 120) }));
      if (!firstErr && firstRows && firstRows.length > 0) {
        const rows = firstRows as unknown as SupabaseConversationRow[];
        if (LIST_SNAPSHOT_ON) saveListSnapshot(typeof window !== "undefined" ? window.localStorage : null, rows);
        recordAppliedRows(rows);
        setConversations((prev) => {
          const prevMap = new Map(prev.map((c) => [c.id, c]));
          const firstIds = new Set(rows.map((r) => String(r.id)));
          const first = rows.map((r) => conversationRowToItem(r, prevMap.get(String(r.id))?.messages ?? []));
          const next = [...first, ...prev.filter((c) => !firstIds.has(c.id))]
            .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
          conversationsRef.current = next;
          return next;
        });
        setSelectedId((prev) => prev || String(rows[0].id));
        setPageLoading(false);
        console.log(JSON.stringify({ tag: "list:first-page", rows: rows.length }));
      }
    }

    // 2026-10-06 ⑫ 竹内「AIXツールひらくとき重すぎる…今全部見ている気がする」（app/lib/conversation-list-sync.ts）:
    //   旧は30秒ごとに 会話 全件（967KB）＋直近90日のメッセージ（max_rows で 1000行＝4日分・644KB）＋物件顧客（428KB）を丸ごと読み直していた。
    //   メッセージは開いた会話の分だけ（会話を開いた時の取得）。一覧に要る「お客様の最後の発言の時刻」は DB の集計（43KB）で取る。
    //   静かな読み直しは「更新時刻が新しい行だけ」（delta）、丸ごとは5分ごと（full）。変わった行は Realtime でも直す
    const plan: "full" | "delta" = silent ? pollPlan(Date.now(), lastFullRefreshAtRef.current) : "full";
    const CONV_LIMIT = 1000;
    if (plan === "delta") {
      // 起点は前回の読み直しの2分前（同じ行を毎回読み直さない）。前回が無ければ一番新しい更新時刻の90秒前
      const since = lastPollAtRef.current ? new Date(lastPollAtRef.current - 120_000).toISOString() : deltaSinceIso(conversationsRef.current);
      lastPollAtRef.current = Date.now();
      if (since) {
        const { data: deltaRows, error: deltaErr } = await supabase
          .from("conversations")
          .select(CONVERSATION_LIST_COLUMNS)
          // ブレイン・下書きの書き込みは updated_at を動かさない事があるので、その時刻の列でも拾う（Realtime が届かない時の保険）
          .or(`updated_at.gte.${since},brain_analyzed_at.gte.${since},draft_attempted_at.gte.${since},auto_sent_at.gte.${since},draft_pending_at.gte.${since}`)
          .order("updated_at", { ascending: false })
          .limit(200);
        refreshStatsRef.current.delta++;
        if (!deltaErr) {
          const rows = (deltaRows ?? []) as unknown as SupabaseConversationRow[];
          if (rows.length) {
            // 2026-10-23: 前回の2分前から読むので同じ行が毎回返る → お客様が書いた行が本当に変わった時だけ集計を取り直す（43KB・平均62ms）
            const knownUpdatedAt = new Map(conversationsRef.current.map((c) => [c.id, c.updatedAt] as [string, string | undefined]));
            const needLastCustomer = !LIST_POLL_LEAN || deltaNeedsLastCustomerRefresh(knownUpdatedAt, rows);
            applyConversationRows(rows);
            // お客様の新しい発言は会話の更新時刻も動くので、行が変わった時だけ集計を取り直す（43KB）
            if (needLastCustomer) void refreshLastCustomerAt();
          }
          setPageLoading(false);
          return;
        }
        // 失敗した時は丸ごとに落とす
      }
    }
    // 2026-10-07 竹内「たまにサーバーがかたまる」: 丸ごとの時刻は読めた後に入れる（下の成功の所）。
    //   旧はここで先に入れていたので、最初の丸ごとが失敗（Supabase の 522・打ち切り）→ 3秒後の静かな再試行が「差分」になり、
    //   差分は成功しても読み込み中を消さずに return → 5分後の丸ごとまで「読み込み中」のまま（一覧も直近2分の行だけ）だった
    const fullStartedAt = Date.now();
    lastPollAtRef.current = Date.now();
    refreshStatsRef.current.full++;
    const [{ data: conversationRows, error: conversationError }] = await Promise.all([
      supabase
        .from("conversations")
        .select(CONVERSATION_LIST_COLUMNS)
        .order("updated_at", { ascending: false })
        .limit(CONV_LIMIT),
      refreshLastCustomerAt(),
    ]);

    if (conversationError) {
      console.error(conversationError);
      if (retries < 2) {
        setTimeout(() => { void fetchConversationsAndMessages(true, retries + 1); }, 3000);
        return;
      }
      setError("会話一覧の取得に失敗しました。");
      setPageLoading(false);
      return;
    }

    lastFullRefreshAtRef.current = fullStartedAt;
    // 失敗の文（この関数が出した物だけ）は読めたら消す（静かな再試行・定期の読み直しで直った時に残さない）
    setError((prev) => (prev === "会話一覧の取得に失敗しました。" ? "" : prev));
    const conversationsData = (conversationRows || []) as unknown as SupabaseConversationRow[];

    // メッセージは持っている物だけ使う（開いた会話・Realtime で届いた分）。一覧の行は DB の last_message で出す
    const formatted: Conversation[] = conversationsData.map((conversation) => conversationRowToItem(conversation, []));
    recordAppliedRows(conversationsData);

    // 既存のメッセージ配列の方が長い場合は保持（ポーリングによる縮退を防ぐ）
    // メッセージを保持する場合もメタデータ（lastMessage等）は新しい値を使う
    setConversations((prev) => {
      const prevMap = new Map(prev.map((c) => [c.id, c]));
      const next = formatted.map((conv) => {
        const existing = prevMap.get(conv.id);
        if (existing && existing.messages.length > conv.messages.length) {
          // メッセージ数は既存を保持するが、lastMessage/lastSender/updatedAt は
          // 既存のメッセージ配列の末尾から再計算して常に最新を反映させる
          const latestExisting = existing.messages[existing.messages.length - 1];
          return {
            ...conv,
            messages: existing.messages,
            lastMessage: latestExisting?.text || conv.lastMessage,
            lastSender: latestExisting?.sender || conv.lastSender,
            updatedAt:
              latestExisting?.rawCreatedAt &&
              (!conv.updatedAt || latestExisting.rawCreatedAt > conv.updatedAt)
                ? latestExisting.rawCreatedAt
                : conv.updatedAt,
          };
        }
        return conv;
      }).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
      conversationsRef.current = next;
      return next;
    });

    setHasMoreConversations(conversationsData.length >= CONV_LIMIT);

    if (formatted.length > 0) {
      setSelectedId((prev) => prev || formatted[0].id);
    }

    // DBのis_post_applyをpostApplyConvIdsに反映
    setPostApplyConvIds(new Set(formatted.filter((c) => c.isPostApply).map((c) => c.id)));

    // DBのis_hotをhotConvIdsに反映（Supabaseが正）
    setHotConvIds(new Set(formatted.filter((c) => c.isHot).map((c) => c.id)));

    // DBのis_flaggedをflaggedConvIdsに反映（Supabaseが正）
    setFlaggedConvIds(new Set(formatted.filter((c) => c.isFlagged).map((c) => c.id)));

    // 紐付け済み物件顧客を取得してlinkedCustomerMapを構築
    // 物件顧客は開いた時に全部・その後は Realtime（property_customers は publication にある）で直す。静かな丸ごとの読み直しでは新しく紐付いた分だけ
    const knownPc = new Set(Object.values(linkedCustomerMapRef.current).map((v) => v?.id).filter(Boolean) as string[]);
    const propCustomerIds = [...new Set(
      formatted.map((c) => c.propertyCustomerId).filter(Boolean) as string[]
    )].filter((id) => !silent || !knownPc.has(id));
    if (propCustomerIds.length > 0) {
      const { data: pcData } = await supabase
        .from("property_customers")
        .select(PC_LINK_COLUMNS)
        .in("id", propCustomerIds);
      if (pcData) {
        const map: Record<string, { id: string; name: string; conditions: string; propertyStatus?: string; lastPropertySentAt?: string | null; ai_summary?: string | null; additional_conditions?: string | null; structured?: CustomerStructuredForGen; rawData?: PropertyCustomerRow | null }> = {};
        for (const conv of formatted) {
          if (!conv.propertyCustomerId) continue;
          const pc = (pcData as unknown as PropertyCustomerRow[]).find((d) => d.id === conv.propertyCustomerId);
          if (pc) map[conv.id] = linkedEntryOf(pc);
        }
        setLinkedCustomerMap((prev) => ({ ...prev, ...map }));
      }
    }

    // 未読かつai_draft未生成の会話を最大3件、バックグラウンドでプリ生成（毎回チェック・重複はpreGenInProgressで防止）
    // 同時発火を3件・2秒ずらしに制限してClaude API負荷を分散（旧10件同時は詰まりの原因）
    {
      // bg-async/SKIP_STATUSES・brain-core/BRAIN_SKIP_STATUSESと必ず一致させる
      const skipStatuses = new Set(["applying", "application", "screening", "contract", "closed_won", "closed_lost", "lost", "approved"]);
      const readAtMap = manuallyReadAtRef.current;
      // AIXタスク進行中（ai_draftが非null/非空）の会話はpreGenをスキップ
      // stripInternalTagsOrNullで[AIX誘導中]等のsentinelが除去されてaiDraft=nullになる場合も防ぐため、rawDBデータを参照
      const rawDraftNotNullIds = new Set(
        conversationsData
          .filter((c) => c.ai_draft != null && c.ai_draft !== "")
          .map((c) => String(c.id))
      );
      const targets = formatted
        .filter((c) => {
          if (c.id === selectedIdRef.current) return false; // 選択中は effect で別途処理
          if (c.lastSender !== "customer") return false;
          const ns = STATUS_ALIAS[c.status] ?? c.status;
          if (skipStatuses.has(ns)) return false;
          if (c.aiDraft || rawDraftNotNullIds.has(c.id)) return false;
          if (preGenInProgress.current.has(c.id)) return false;
          // 既読マーク済みチェック
          const rAt = readAtMap[c.id];
          if (!rAt) return true;
          const latestCustAt = lastCustomerTs(c.messages, lastCustomerAtRef.current[c.id]);
          return !!latestCustAt && latestCustAt > rAt;
        })
        .slice(0, 3);

      for (let i = 0; i < targets.length; i++) {
        const conv = targets[i];
        preGenInProgress.current.add(conv.id);
        // 即200返却のasyncエンドポイント → ブラウザ接続をブロックしない
        // 2分後に自動クリーンアップ（Realtimeが来なかった場合の保険）
        setTimeout(() => preGenInProgress.current.delete(conv.id), 120000);
        // 2秒ずつずらして同時Claude呼び出しを分散
        setTimeout(() => {
          fetch("/api/generate-draft-bg-async", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ conversation_id: conv.id, memo: memosRef.current[conv.id] || "" }),
          }).catch(() => { preGenInProgress.current.delete(conv.id); });
        }, i * 2000);
      }
    }

    // 2026-09-21 竹内「読み込み中が重い原因はなにかな？」:
    //   旧は `if (!silent)` の時だけ消していた。最初の読み込みが失敗（Supabase の 520・回線の途切れ）すると
    //   3秒後に**静かに**再試行し、成功しても「読み込み中」を消さないので、画面が読み込み中のまま止まっていた
    //   （30秒ごとの再取得も静かなので消えない）。読み込めたら必ず消す（既に消えていれば何も起きない）
    setPageLoading(false);
  };

  const loadMoreConversations = async () => {
    if (loadingMoreConv) return;
    setLoadingMoreConv(true);
    try {
      const oldest = conversations[conversations.length - 1]?.updatedAt ?? "";
      const { data } = await supabase
        .from("conversations")
        .select(CONVERSATION_LIST_COLUMNS)
        .order("updated_at", { ascending: false })
        .lt("updated_at", oldest)
        .limit(500);
      if (!data || data.length === 0) { setHasMoreConversations(false); return; }
      const extra = (data as SupabaseConversationRow[]).map((c) => {
        const autoStatus = c.status || "hearing";
        return {
          id: String(c.id),
          customerName: c.customer_name || "", // G30: 「名無し」デフォルトは実名として採用され「名無しの権兵衛さん」呼びかけの原因になっていた
          lastMessage: c.last_message || "メッセージなし",
          lastSender: (c.last_sender as "customer" | "staff" | undefined) ?? undefined,
          status: autoStatus,
          lineUserId: c.line_user_id || "",
          sendBlockedReason: c.send_blocked_reason ?? null,
          callTappedAt: c.call_tapped_at ?? null,
          updatedAt: c.updated_at || "",
          messages: [],
          account: c.account ?? "sumora",
          aiDraft: null,
          isPostApply: !!c.is_post_apply,
          isHot: !!c.is_hot,
          hasViewed: !!c.has_viewed,
          suggestedNextAix: c.suggested_next_aix ?? null,
        } as Conversation;
      });
      setConversations((prev) => {
        const ids = new Set(prev.map((c) => c.id));
        const merged = [...prev, ...extra.filter((c) => !ids.has(c.id))];
        conversationsRef.current = merged;
        return merged;
      });
      setHasMoreConversations(data.length >= 500);
    } finally {
      setLoadingMoreConv(false);
    }
  };

  // 一覧の「AIX」バッジ条件（次にAIXボタンで対応すべき顧客）。バッジ・絞り込み・件数で共有する
  // 2026-09-12 竹内方針: AIX が必要かどうかはブレインだけが判断する（売上番長グループの「AIX要対応」と同じ基準）。
  //   旧: suggested_next_aix（ブレイン外の AIX Worker が書く列）でもバッジを出していた → ブレインの判断のみに統一
  //   条件は aix-action-items.syncAixActionItem と同じ: 実在の AIX ボタン・reply_mode=aix・cached（今回の発言を見ていない判断）でない
  //   （6〜8月の旧形式 meta の action="follow_up"/"null" 等でバッジが出ていたのも止まる）
  //   2026-09-27（D）: 読み込み済みのメッセージがあれば鮮度も見る（分析中に届いた発言の前の判断でバッジを出さない。判定は aix-button-view.isAixListBadge）
  //   2026-10-06 ⑫: 鮮度はメッセージを読み込んでいない会話でも DB のお客様の最後の発言の時刻で見る（conversation-list-sync.badgeMessages）
  const isAixBadge = (c: Conversation) =>
    isAixListBadge({ meta: c.suggestedAixMeta as Parameters<typeof isAixListBadge>[0]["meta"], lastSender: c.lastSender ?? null, messages: badgeMessages(c.messages, lastCustomerAtMap[c.id]) as Conversation["messages"] });
  // 2026-10-08 竹内さんの決定「ブレインの判断に寄せる」: 画面の要対応（絞り込み・件数・橙・次に返信すべき1件）の元。
  //   旧: is_flagged（受信のたびに true＝実質 全員・外すのは時間のルールだけ）。新: ブレインの判断（AIX要対応の pending・今の判断の AIX・
  //   物件出しの約束）＋スタッフが手で立てた物（brain-attention brainNeedsStaff）。戻す: NEXT_PUBLIC_BRAIN_ATTENTION=off
  const attentionConvIds = useMemo(() => {
    if (!BRAIN_ATTENTION_UI) return flaggedConvIds;
    const out = new Set<string>(manualFlagIds);
    for (const c of conversations) {
      if (brainNeedsStaff({ meta: c.suggestedAixMeta as Parameters<typeof brainNeedsStaff>[0]["meta"], pendingAixAction: pendingAixItems[c.id]?.action ?? null, lastSender: c.lastSender ?? null, status: STATUS_ALIAS[c.status] ?? c.status }).needs) out.add(c.id);
    }
    return out;
  }, [conversations, pendingAixItems, manualFlagIds, flaggedConvIds]);
  // 一覧の「要対応」バッジ条件（手動フラグ or 顧客最終発言から12時間以上・未読）。バッジ・AIX絞り込みで共有する
  const isNeedsActionBadge = (c: Conversation) => {
    if (attentionConvIds.has(c.id)) return true;
    if (c.lastSender !== "customer") return false;
    const age = Date.now() - new Date(c.updatedAt || 0).getTime();
    if (age < 12 * 60 * 60 * 1000) return false;
    const readAt = manuallyReadAt[c.id];
    return !(readAt && new Date(readAt) >= new Date(c.updatedAt || 0));
  };

  const filteredConversations = useMemo(() => {
    let result = conversations;
    // アカウントフィルター
    if (accountFilter === "linked") {
      result = result.filter((c) => !!linkedCustomerMap[c.id]);
    } else if (accountFilter !== "all") {
      result = result.filter((c) => (c.account ?? "sumora") === accountFilter);
    }
    if (statusFilter === "hot_flag") {
      result = result.filter((c) => hotConvIds.has(c.id));
    } else if (statusFilter === "flagged") {
      const postApplyStatuses = new Set(["applying", "screening", "contract", "closed_won", "closed_lost"]);
      result = result.filter((c) => attentionConvIds.has(c.id) && !postApplyStatuses.has(STATUS_ALIAS[c.status] ?? c.status));
    } else if (statusFilter === "aix_target") {
      // AIXバッジ かつ 要対応バッジの両方が付いている顧客のみ
      result = result.filter((c) => isAixBadge(c) && isNeedsActionBadge(c));
    } else if (statusFilter !== "all") {
      // 5段階ステータスキーで直接フィルター（旧キーもエイリアスで統一）
      result = result.filter((c) => (STATUS_ALIAS[c.status] ?? c.status) === statusFilter);
    }
    // AI検索結果がある場合はそちらを優先
    if (aiSearchIds !== null) {
      return result.filter((c) => aiSearchIds.includes(c.id));
    }
    if (deferredSearchQuery.trim()) {
      const q = deferredSearchQuery.trim().toLowerCase();
      result = result.filter(
        (c) =>
          c.customerName.toLowerCase().includes(q) ||
          c.lastMessage.toLowerCase().includes(q) ||
          c.messages.some((m) => m.text?.toLowerCase().includes(q)) ||
          // 2026-10-06 ⑫: 本文の検索は DB 側（全期間・旧は読み込んだ4日分だけ）
          (messageSearchHit?.q === q && messageSearchHit.ids.has(c.id))
      );
    }
    // 2026-09-18 竹内「LINE時間系列バラバラになっているので、読みにくい。本来のLINEのように時間最新順に戻す」:
    //   同じ日に【必ず】を上に出す並べ替えを2段階で入れたが、画面では時刻が 19:37 → 17:37 → 20:19 → 18:08 と
    //   行ったり来たりして読めなくなった。一覧は「上から順に新しい」という読み方そのものが情報なので、
    //   並べ替えをやめて直近やり取り順だけに戻す。規則は conversation-order.ts の1か所（並びを2か所に書かない）。
    //   【必ず】は 🔴必ず バッジ・会話画面の赤帯・カレンダー・翌朝の日報の4か所で届いているので消えない。
    return [...result].sort((a, b) =>
      compareConversationOrder({ updatedAtMs: sortMsOf(a.updatedAt) }, { updatedAtMs: sortMsOf(b.updatedAt) })
    );
  }, [conversations, statusFilter, deferredSearchQuery, aiSearchIds, accountFilter, hotConvIds, attentionConvIds, manuallyReadAt, messageSearchHit, lastCustomerAtMap]); // eslint-disable-line react-hooks/exhaustive-deps

  // 絞り込み・検索を変えたら一覧の描画は先頭40行からやり直す（LINE と同じく上から）
  useEffect(() => { setListRenderCount(LIST_RENDER_STEP); }, [statusFilter, deferredSearchQuery, aiSearchIds, accountFilter]);

  // AIX送信対象（AIXバッジ かつ 要対応バッジ）の件数。AIXボタンの紫ドットに使う
  const aixTargetCount = useMemo(() => {
    return conversations.filter((c) => isAixBadge(c) && isNeedsActionBadge(c)).length;
  }, [conversations, attentionConvIds, manuallyReadAt, lastCustomerAtMap]); // eslint-disable-line react-hooks/exhaustive-deps

  const needsReplyCount = useMemo(() => {
    return conversations.filter((c) => {
      if (postApplyConvIds.has(c.id)) return false;
      const readAt = manuallyReadAt[c.id];
      if (readAt) {
        // 2026-10-06 ⑫: メッセージを読み込んでいない会話も DB のお客様の最後の発言の時刻で見る
        const lastCustTime = lastCustomerTs(c.messages, lastCustomerAtMap[c.id]);
        if (!lastCustTime || lastCustTime <= readAt) return false;
      }
      const sender = c.lastSender ?? c.messages[c.messages.length - 1]?.sender;
      return sender === "customer" && c.status !== "closed_won";
    }).length;
  }, [conversations, postApplyConvIds, manuallyReadAt, lastCustomerAtMap]);

  useEffect(() => {
    if (filteredConversations.length === 0) return;
    // URLパラメータ指定の会話は自動上書きしない
    if (convParamRef.current && convParamRef.current === selectedId) return;
    // 開いている会話が絞り込み条件から外れても（例: AIX絞り込み中に送信して要対応でなくなった）
    // 別の顧客へ勝手に切り替えない。会話自体が存在しない時だけ先頭を選ぶ
    if (selectedId && conversations.some((conversation) => conversation.id === selectedId)) return;
    const exists = filteredConversations.some((conversation) => conversation.id === selectedId);
    if (!exists) {
      setSelectedId(filteredConversations[0].id);
    }
  }, [filteredConversations, selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedConversation = useMemo(() => {
    if (filteredConversations.length === 0) {
      return {
        id: "",
        customerName: "",
        lastMessage: "",
        status: "hearing",
        lineUserId: "",
        updatedAt: "",
        messages: [],
      };
    }

    return (
      filteredConversations.find((conversation) => conversation.id === selectedId) ??
      conversations.find((conversation) => conversation.id === selectedId) ??
      filteredConversations[0]
    );
  }, [filteredConversations, conversations, selectedId]);
  // 2026-12-10 作業員D（竹内さん 12/10 P1・実例 54f412ce）: 返信を勧めた番は suggested_aix_meta が空でブレインの今の物件が AIX に届かなかった。
  //   NEXT_PUBLIC_AIX_TARGET_PROPERTY=on の時だけ、AIX を開いた時にブレインの今の物件を読む。
  //   2026-12-10 統括役の決め（二重に読まない）: ピッカーのおすすめの材料（/api/picker-suggest-material・last_brain_meta）と同じ1回の読みと控えを使う（loadPickerMeta）
  const pickerMetaCacheRef = useRef<Map<string, { at: number; mat: PickerMetaMaterial }>>(new Map());
  const pickerMetaInflightRef = useRef<Map<string, Promise<PickerMetaMaterial | null>>>(new Map());
  /** ピッカーのおすすめの材料（60秒の控え・同じ会話の読みは1本にまとめる） */
  const loadPickerMeta = (cid: string): Promise<PickerMetaMaterial | null> => {
    const cached = pickerMetaCacheRef.current.get(cid);
    if (cached && Date.now() - cached.at < 60_000) return Promise.resolve(cached.mat);
    const running = pickerMetaInflightRef.current.get(cid);
    if (running) return running;
    const pr = fetch(`/api/picker-suggest-material?conversation_id=${encodeURIComponent(cid)}`, { headers: INTERNAL_AUTH_HEADER, cache: "no-store" })
      .then((r) => r.json())
      .then((d: { ok?: boolean; material?: PickerMetaMaterial }) => {
        if (!d?.ok || !d.material) return null;
        pickerMetaCacheRef.current.set(cid, { at: Date.now(), mat: d.material });
        return d.material;
      })
      .catch(() => null)
      .finally(() => { pickerMetaInflightRef.current.delete(cid); });
    pickerMetaInflightRef.current.set(cid, pr);
    return pr;
  };
  // 2026-12-10 作業員D: 今の状況の「これからの内覧」（CustomerStateBar が読んだ物を受け取るだけ・AIX【待ち合わせ】の日時の先入れ・NEXT_PUBLIC_AIX_FIELD_PREFILL）
  const [stateViewing, setStateViewing] = useState<{ conv: string; v: { ymd: string | null; time: string | null; name: string | null; source: "viewing_history" | "meeting_place" | "customer_accepted" | "staff_meeting_text" } | null } | null>(null);
  const [aixBrainMeta, setAixBrainMeta] = useState<{ conv: string; meta: PickerMetaMaterial["brainPick"] } | null>(null);
  useEffect(() => {
    const convId = selectedConversation.id;
    if (!aixModalType || !convId || !aixTargetPropertyOn(process.env.NEXT_PUBLIC_AIX_TARGET_PROPERTY)) return;
    let alive = true;
    void loadPickerMeta(convId).then((mat) => { if (alive) setAixBrainMeta({ conv: convId, meta: mat?.brainPick ?? null }); });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aixModalType, selectedConversation.id]);
  const nacTalk = useNewArrivalCards(selectedConversation.id || null);
  const nacCounts = useNewArrivalCounts();
  const requestLedgerCounts = useRequestLedgerCounts(); // 2026-10-08 一覧の「確認事項 未対応 N」（NEXT_PUBLIC_REQUEST_LEDGER_BADGE=off）

  // 会話を開いた時に、その会話で最後に送った AIX を DB から読む（テンプレート一覧を送った AIX のカテゴリで開くため）
  useEffect(() => {
    const cid = selectedConversation.id;
    if (!cid) return;
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await supabase.from("aix_usage_logs").select("aix_type, check_pattern, created_at, sent_at, picker_choices")
          .eq("conversation_id", cid).order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (cancelled || !data?.aix_type) return;
        // noSecond: 「2通目を送らない」と決めて送った AIX（1通目に締め＝picker_choices.closing_in_first）は続きの番にしない（post-aix-turn.ts）
        const noSecond = !!(data.picker_choices as { closing_in_first?: unknown } | null)?.closing_in_first;
        const at = (data.sent_at ?? data.created_at) as string;
        // この画面で今送った AIX（記録の書き込みより先に読み直した時）を、前の AIX の記録で上書きしない
        setLatestAixByConv((prev) => (prev[cid] && Date.parse(prev[cid].at) > Date.parse(at) + 60_000 ? prev
          : { ...prev, [cid]: { aixType: data.aix_type as string, checkPattern: (data.check_pattern as string | null) ?? null, at, noSecond } }));
      } catch { /* 読めなければ従来どおり（前回見ていたカテゴリ） */ }
    })();
    return () => { cancelled = true; };
    // 2026-10-15: 別の端末から AIX を送った時も続きの番を出せるよう、スタッフの送信（メッセージの件数）でも読み直す（1行だけ）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedConversation.id, selectedConversation.messages?.length]);

  // 本文検索でヒットしたメッセージID（LINEと同じく、トークは全件表示してヒット位置へ飛ぶ・枠で強調する）。
  // 顧客名に一致する検索・AI検索中は対象外（それぞれ全件表示／AI検索のヒットを使う）
  const searchHitMsgIds = useMemo(() => {
    const sq = searchQuery.trim().toLowerCase();
    if (!sq || aiSearchIds !== null) return [] as string[];
    const sqBase = sq.replace(/さん$/, "").trim();
    const nameLower = selectedConversation.customerName?.toLowerCase() || "";
    if (nameLower.includes(sq) || (sqBase.length > 0 && nameLower.includes(sqBase))) return [] as string[];
    return (selectedConversation.messages || [])
      .filter((m) => m.text?.toLowerCase().includes(sq))
      .map((m) => m.id);
  }, [searchQuery, aiSearchIds, selectedConversation]);

  // line_message_id → message.id のルックアップ（引用スクロール用）
  const lineMessageIdToMsgId = useMemo(() => {
    const m = new Map<string, string>();
    for (const msg of (selectedConversation?.messages ?? [])) {
      if (msg.lineMessageId) m.set(msg.lineMessageId, msg.id);
    }
    return m;
  }, [selectedConversation?.messages]);

  // AixModal に渡す直近メッセージ。毎レンダーで新配列を作ると AixModal 内の
  // extract_datetime useEffect（deps: recentMessages）が6秒ポーリングのたびに再発火して
  // Claude が呼ばれ続けるため、messages の参照が変わった時のみ再計算する
  const aixRecentMessages = useMemo(
    () => (selectedConversation.messages || []).slice(-20).map((m: Message) => ({
      // imageUrl: スタッフが送った画像を AIX の生成で物件名に直すため（sent_properties・2026-09-15 みく事例）
      sender: m.sender, text: m.text || "", rawCreatedAt: m.rawCreatedAt, isAix: m.isAix, imageUrl: m.imageUrl,
    })),
    [selectedConversation.messages]
  );

  // ブレインが「今の顧客発言に対して AIX が必要」と判断した AIX（無ければ null）。
  // 2026-09-12 竹内方針: AIX が必要かどうかはブレインだけが判断する。ブレインが判断していない AIX を
  // バナーや点滅で出すと紛らわしく、誤った判断を学習で直せないため、画面の AIX 誘導はすべてこの値だけを見る。
  // 下書き表示時に suggestedAixMeta は null 化され、同じブレインの判断が suggestedAix に退避されるので、そちらも読む。
  useEffect(() => {
    latestCustTsRef.current = latestCustomerTs(selectedConversation.messages || []);
  }, [selectedConversation.messages]);
  // 次の一手の重ね呼びの鍵の材料（2026-10-08 一本化）。会話 id も持たせ、切り替え直後（別の会話の値が残っている間）は使い回さない
  useEffect(() => {
    const msgs = selectedConversation.messages || [];
    nextActionTurnRef.current = selectedConversation?.id
      ? { convId: selectedConversation.id, custTs: latestCustomerTs(msgs), lastSender: msgs.length ? (msgs[msgs.length - 1].sender ?? null) : (selectedConversation.lastSender ?? null), status: selectedConversation.status ?? null }
      : null;
  }, [selectedConversation?.id, selectedConversation.messages, selectedConversation.lastSender, selectedConversation.status]);
  // 2026-09-27 竹内「AIXのボタンが表示されるタイミングとかもズレや問題、違うのが出たりする場合そこのズレも修正する」:
  //   点滅・帯・ブレインのカード・2択・AIX ボタンを隠すか・メニューのおすすめ枠は resolveAixButtonView（app/lib/aix-button-view.ts）1つで決める。
  //   却下（✕・押下）の鍵は「会話＋判断」（aixDismissKey）。旧は会話 id だけで、同じタブの間は次の判断でも二度と出なかった（G）
  //   2026-09-27（I）: 返信の後も AIX要対応が pending ならその判断のカードを残す（pendingItem）。鍵もその判断で作る
  const selectedPendingAixItem = pendingAixItems[selectedConversation?.id ?? ""] ?? null;
  const aixDismissKeyList = useMemo(() => {
    const id = selectedConversation?.id ?? "";
    const meta = selectedConversation.suggestedAixMeta as { action?: string | null; analyzed_msg_ts?: string | null; two_choice_mode?: boolean } | null;
    const fromPending = pendingItemMeta({ meta, pending: selectedPendingAixItem, messages: selectedConversation.messages || [] });
    return aixDismissKeys(id, meta ?? fromPending ?? { analyzed_msg_ts: latestCustomerTs(selectedConversation.messages || []), action: "" });
  }, [selectedConversation?.id, selectedConversation.suggestedAixMeta, selectedConversation.messages, selectedPendingAixItem]);
  const aixDismissKeyNow = aixDismissKeyList[0];
  const aixView = useMemo(() => {
    const id = selectedConversation?.id ?? "";
    const has = (set: Set<string>) => aixDismissKeyList.some((k) => set.has(k));
    return resolveAixButtonView({
      meta: selectedConversation.suggestedAixMeta ?? null,
      kept: suggestedAix as KeptAix,
      messages: selectedConversation.messages || [],
      lastSender: selectedConversation.lastSender ?? null,
      activeAixFlow: activeAixFlow ?? null,
      viewingTemplatePending: !!suggestViewingTemplateMap[id],
      pendingItem: selectedPendingAixItem,
      searchSplitOff: process.env.NEXT_PUBLIC_SEARCH_SPLIT_CHOICE === "off",
      // 2026-10-15 竹内さん「内覧日の10時には内覧挨拶がセットされるようにする」: 朝の行がある間は主のボタン【内覧挨拶】（ブレインのカードがあれば2つ目）。
      //   戻す: NEXT_PUBLIC_VIEWING_GREETING_MAIN_BUTTON=off
      morningGreeting: (() => {
        const item = morningGreetItems[id];
        const due = morningGreetingCardDue({
          item: item ? { ...item, resolution_note: item.resolution_note } : null,
          staffMessages: (selectedConversation.messages || []).filter((m) => m.sender !== "customer").map((m) => ({ text: m.text, createdAt: m.rawCreatedAt ?? null })),
          nowMs: Date.now(),
          off: process.env.NEXT_PUBLIC_VIEWING_GREETING_MAIN_BUTTON === "off",
        });
        return due ? { due, note: morningGreetingCardNote(item?.resolution_note) } : null;
      })(),
      dismissed: {
        brainHint: has(dismissedBrainHintIds),
        viewingSpecific: has(dismissedViewingSpecificIds),
        meetingPlace: has(dismissedMeetingPlaceIds),
        newListing: has(dismissedNewListingIds),
        viewingInvite: has(dismissedViewingInviteIds),
        estimateSheet: has(dismissedEstimateSheetIds),
      },
    });
  }, [selectedConversation?.id, selectedConversation.suggestedAixMeta, selectedConversation.messages, selectedConversation.lastSender, suggestedAix, activeAixFlow,
      suggestViewingTemplateMap, aixDismissKeyList, selectedPendingAixItem, dismissedBrainHintIds, dismissedViewingSpecificIds, dismissedMeetingPlaceIds, dismissedNewListingIds, dismissedViewingInviteIds, dismissedEstimateSheetIds, morningGreetItems]);
  // ブレインが「今の顧客発言に対して AIX が必要」と判断した AIX（無ければ null）。
  // 2026-09-12 竹内方針: AIX が必要かどうかはブレインだけが判断する。画面の AIX 誘導はすべてこの値だけを見る。
  const brainAixAction = aixView.brainAixAction;

  // AIX「物件確認した」ボタンに誘導（点滅・「確認した」ショートカット）: ブレインが property_check_result と判断した時だけ
  // 旧: ステータス availability_check や直前のスタッフ文言（「確認出来次第」等）で点滅 → ブレインの判断と無関係に出ていたため廃止
  const guideToCheckResult = aixView.checkShortcut;
  // 2026-09-30 竹内「物件確認したと確認したがごっちゃになっている」: ショートカットの名前と開くピッカーをブレインの check_pattern で分ける。
  //   条件側（入居可能日・設備・管理会社・保証会社 等）＝「✓ 確認した」でそのピッカーを開く／それ以外（募集状況・室内写真・未定）＝「✓ 物件確認した」
  const guideCheckPattern = useMemo(() => {
    const m = (aixView.pendingMeta ?? selectedConversation.suggestedAixMeta ?? null) as { action?: string | null; check_pattern?: string | null } | null;
    const cp = m && sameAixAction(m.action, "property_check_result") ? m.check_pattern ?? null : null;
    return cp && brainAixButtonLabel("property_check_result", cp) === "AIX 確認した（条件・交渉）" ? cp : null;
  }, [aixView.pendingMeta, selectedConversation.suggestedAixMeta]);

  // 待ち合わせ・内覧（最後がお客様の時だけ）・物件ピックアップの帯もブレインの判断だけで出す（旧の guideTo* は aixView.earlyBanner に畳んだ）

  // P8（suggest-next-action）の AIX バナー: ブレインが同じ AIX を判断している時だけ出す。
  // ブレインが「AIX なし」や別の AIX と判断している時は出さない（生成ボタンのグレー化・注意文もこれに従う）
  const nextAixBannerBacked = useMemo(() => {
    const id = selectedConversation?.id ?? "";
    const sugg = nextActionMap[id];
    return !!(sugg?.action && !dismissedNextActionIds.has(id) && sameAixAction(sugg.action, brainAixAction));
  }, [selectedConversation?.id, nextActionMap, dismissedNextActionIds, brainAixAction]);

  // 2026-10-08 竹内「一本化する」: テンプレート一覧の「💡〇〇がオススメ」・推奨カテゴリ・色・推奨テンプレの順番は
  //   ブレインの判断の AIX（帯と同じ brainAixAction・確認先は同じ判断の check_pattern）から引く。ブレインが「AIX なし」なら 💡 を出さない。
  //   旧は suggest-next-action の答え（LLM・固定のチェーンルール）をそのまま出していて、ブレインの判断とずれていた（feedback_brain_owns_aix）
  const brainTemplateSugg = useMemo(() => {
    const id = selectedConversation?.id ?? "";
    const cp = brainCheckPatternFor(brainAixAction, [
      aixView.pendingMeta,
      selectedConversation.suggestedAixMeta as { action?: string | null; check_pattern?: string | null } | null,
      suggestedAix as { action?: string | null; check_pattern?: string | null } | null,
    ]);
    return brainTemplateSuggestion({
      brainAction: brainAixAction,
      checkPattern: cp,
      buttonLabel: brainAixButtonLabel(brainAixAction, cp) ?? null,
      actionMeta: AIX_ACTION_META,
      recByAction: templateRecByConv[id] ?? null,
    });
  }, [selectedConversation?.id, brainAixAction, aixView.pendingMeta, selectedConversation.suggestedAixMeta, suggestedAix, templateRecByConv]);

  // guideToEstimate: 削除済み（brain の action=estimate_sheet に一本化）

  // ── AI下書きバックグラウンド生成: DBポーリング（15秒間隔・最大150秒 = bg-asyncのgenerate-replyタイムアウトと一致） ──
  // 旧実装は60秒固定タイムアウトのみで、生成が60秒超かかると必ず「準備中...」→失敗扱いになるバグの原因だった。
  // 生成完了 / AIX誘導センチネル / 生成失敗（draft_attempted_at=null）を検知して表示を切り替える。
  const pollDraftFromDb = (convIdForGen: string, startedAt: number) => {
    draftTimeoutRef.current = setTimeout(async () => {
      draftTimeoutRef.current = null;
      if (selectedIdRef.current !== convIdForGen) return;
      const { data: convRow } = await supabase
        .from("conversations")
        .select("ai_draft, suggested_aix_meta, draft_attempted_at")
        .eq("id", convIdForGen)
        .single();
      if (selectedIdRef.current !== convIdForGen) return;
      const polledDraft = stripInternalTagsOrNull(convRow?.ai_draft ?? null);
      if (polledDraft) {
        // 生成済み（Realtime取りこぼし含む）→ セットしてDBをクリア
        supabase.from("conversations").update(shownDraftUpdate(polledDraft, SHOWN_DRAFT_RESTORE)).eq("id", convIdForGen).then(() => {});
        setConversations((prev) =>
          prev.map((c) => c.id === convIdForGen ? { ...c, aiDraft: polledDraft, suggestedAixMeta: (convRow?.suggested_aix_meta as { action: string; note: string } | null) ?? null } : c)
        );
        setDraftPreparing(false);
        return;
      }
      if (convRow?.ai_draft === "[AIX誘導中]" || convRow?.ai_draft === "[返信不要]") {
        // AIX誘導中 → 返信案は生成されない（AIXカード側で誘導表示）。エラー扱いにしない
        // 2026-09-21 竹内「完全にしまってたら返信しなくて大丈夫」: [返信不要] も同じ（失敗ではない）
        setDraftPreparing(false);
        return;
      }
      // draft_attempted_at=null は bg-async が生成失敗時にクリアした印 → 即再生成ボタンに切替
      const generationFailed = !!convRow && !convRow.ai_draft && !convRow.draft_attempted_at;
      if (generationFailed || Date.now() - startedAt >= 150000) {
        setDraftRetryConvId(convIdForGen);
        setDraftPreparing(false);
        return;
      }
      pollDraftFromDb(convIdForGen, startedAt);
    }, 15000);
  };

  // bg-async起動 + レスポンスの skipped 理由に応じて「準備中...」を即解除する
  // （旧実装はbg-async側の全スキップがサイレントで、UIが60秒待ちぼうけになっていた）
  const triggerBgDraftGeneration = (convIdForGen: string) => {
    setDraftPreparing(true);
    pollDraftFromDb(convIdForGen, Date.now());
    const stopDraftPolling = () => {
      if (draftTimeoutRef.current) { clearTimeout(draftTimeoutRef.current); draftTimeoutRef.current = null; }
    };
    fetch("/api/generate-draft-bg-async", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversation_id: convIdForGen, memo: memosRef.current[convIdForGen] || "" }),
    })
      .then(async (res) => {
        if (!res.ok) {
          stopDraftPolling();
          if (selectedIdRef.current === convIdForGen) setDraftPreparing(false);
          return;
        }
        const j = await res.json().catch(() => null) as { ok?: boolean; skipped?: string } | null;
        // 生成開始（started）or 他プロセスが生成中（in_progress）→ ポーリング継続で結果を待つ
        if (!j?.skipped || j.skipped === "in_progress") return;
        if (selectedIdRef.current !== convIdForGen) return;
        stopDraftPolling();
        if (j.skipped === "already_has_draft") {
          // 生成済みドラフトあり → DBから即取得してセット
          const { data: convRow } = await supabase
            .from("conversations").select("ai_draft, suggested_aix_meta").eq("id", convIdForGen).single();
          const existingDraft = stripInternalTagsOrNull(convRow?.ai_draft ?? null);
          if (existingDraft && selectedIdRef.current === convIdForGen) {
            supabase.from("conversations").update(shownDraftUpdate(existingDraft, SHOWN_DRAFT_RESTORE)).eq("id", convIdForGen).then(() => {});
            setConversations((prev) =>
              prev.map((c) => c.id === convIdForGen ? { ...c, aiDraft: existingDraft, suggestedAixMeta: (convRow?.suggested_aix_meta as { action: string; note: string } | null) ?? null } : c)
            );
          }
        }
        // 2026-09-14: 5回続けて失敗した会話は自動で作り直さない → 再生成ボタン（generate-reply 直接）を出す
        // 2026-09-24 竹内「22時〜9時のお客さんは分析せず」: 夜（night_defer）は自動の下書きを作らない → 再生成ボタン（手動＝夜も動く）を出す
        if (j.skipped === "fail_limit" || j.skipped === "night_defer") {
          setDraftRetryReason(j.skipped);
          setDraftRetryConvId(convIdForGen);
        }
        // status / no_text_message（画像・動画のみ）/ not_customer_turn 等 → 生成対象外。エラー表示なしで解除
        setDraftPreparing(false);
      })
      .catch(() => {
        stopDraftPolling();
        if (selectedIdRef.current === convIdForGen) setDraftPreparing(false);
      });
  };

  // 2026-10-08 表示済みの下書きの戻し（shown-draft-restore）: 読み込みの間に入力が始まっていたら上書きしない／✕ で消した会話は戻さない
  const replyDraftLiveRef = useRef("");
  replyDraftLiveRef.current = replyDraft;
  // 2026-10-20 竹内さん（12:42）: 別の画面（同じ PC の別のタブ・別の端末・自動送信）がこの会話に送った時、この画面の入力欄の古い下書きを空にする。
  //   本番: 同じ会話を2つのタブで開き、片方で直して送った後、もう片方に直す前の下書きが「⚡ AI下書き」のまま残った（判定は foreign-send-draft.ts）
  handleForeignStaffSendRef.current = (text: string, at: string | null) => {
    const decision = decideForeignSendDraft({
      replyDraft: replyDraftLiveRef.current, draftIsAi, aiDraft: aiDraftRef.current, staffText: text, staffAt: at,
      ownInsertAtMs: ownStaffInsertAtRef.current, sending, nowMs: Date.now(),
    });
    if (decision === "keep") return;
    const cid = selectedIdRef.current;
    console.log(JSON.stringify({ tag: "draft:foreign-send", conversationId: cid, decision }));
    if (decision === "clear") {
      setReplyDraft("");
      aiDraftRef.current = "";
      setDisplaySource(null);
      setCheckResult(null);
      setCheckModalIssues(null);
      setExtraDraftMessages([]);
      delete shownDraftCacheRef.current[cid];
      setError("別の画面からこの会話に送信されたため、入力欄の下書きを消しました。");
    } else {
      setError("別の画面からこの会話に送信されました。入力欄の文がまだ必要か確かめてください。");
    }
  };
  // 2026-10-20 すれ違い（P1 54ec8c71）: 入力欄が空→文になった時点のお客様の最新の発言を「土台」に控える（空に戻ったら外す）。
  //   送る前にこれより新しいお客様の発言があれば知らせる（executeSend）。生成を始めた時点の値があればそれを使う（生成の途中に届いた発言を拾う）
  const latestCustAtForComposer = latestCustomerAtOf(selectedConversation.messages);
  useEffect(() => {
    const wasEmpty = !composerBaseAtRef.current;
    composerBaseAtRef.current = nextComposerBase(composerBaseAtRef.current, replyDraft, genBaseAtRef.current ?? latestCustAtForComposer);
    if (replyDraft.trim() && wasEmpty) genBaseAtRef.current = null;
  }, [replyDraft, latestCustAtForComposer]);

  useEffect(() => {
    // 会話切替の直前状態を退避: 前の会話の未送信ドラフトをキャッシュ（__SHOWN__化でDBから消えても切替復帰で復元できるように）
    {
      const prevConvId = prevConvIdRef.current;
      if (prevConvId && prevConvId !== selectedConversation.id) {
        if (replyDraft && replyDraft !== "__SHOWN__") {
          shownDraftCacheRef.current[prevConvId] = {
            text: replyDraft,
            source: displaySource ?? undefined,
            aiDraft: aiDraftRef.current || undefined,
          };
        } else {
          // ✕クリア・手動削除で空のまま離脱 → 古いキャッシュを残さない
          delete shownDraftCacheRef.current[prevConvId];
        }
      }
      prevConvIdRef.current = selectedConversation.id;
    }
    setError("");
    setShowStatusMenu(false);
    setShowAixMenu(false);
    setShowPatternSheet(false);
    setPatternDrafts([]);
    setSelectedImageFiles([]);
    setSelectedImagePreviews([]);
    replyTargetCustomerMsgRef.current = "";
    selectedPatternAngleRef.current = null;
    selectedTemplateIdRef.current = "";
    templateSelectionMetaRef.current = null;
    composerBaseAtRef.current = null; // 2026-10-20 すれ違い: 土台は会話ごと
    genBaseAtRef.current = null;
    allowStaleRef.current = false;
    setStaleSend(null);
    // 会話切替時に前の generateReply ストリームを中断（別会話への下書き流入を防止）
    generateAbortRef.current?.abort();
    generateAbortRef.current = null;
    setTargetOverrideMessage(null);
    setAiDraftExpanded(false);
    setExtraDraftMessages([]);
    // 会話切替時は必ず準備中状態をリセット（前の会話のタイムアウト・fetch残留を防ぐ）
    if (draftTimeoutRef.current) { clearTimeout(draftTimeoutRef.current); draftTimeoutRef.current = null; }
    setDraftPreparing(false);
    setDraftRetryConvId(null);
    setDraftNoEmoji(false);
    setDraftOrigText("");
    setSuggestedAix(null);
    // 会話切替時は最終チェック結果をリセット（別会話のチェック結果を引き継がない）
    setCheckResult(null);
    setCheckModalIssues(null);
    finalCheckSkipRef.current = false;

    // 返信待ち + ai_draft あり → テキストエリアに自動セット（「使う」クリック不要）
    // 2026-10-20 竹内さん（設計知見 P1 d3fe3a9f）: お客様の文と同じ下書きは入力欄に入れない（draft-echo.ts）
    if (selectedConversation.aiDraft && selectedConversation.lastSender === "customer"
      && !(DRAFT_ECHO_GUARD && isCustomerEcho(selectedConversation.aiDraft, customerTextsForEcho(selectedConversation.messages)))) {
      suppressAiDraftAutoLoad.current = true; // Effect2の二重処理を防ぐ
      setDraftPreparing(false);
      const loadedDraft = refreshDraftGreeting(selectedConversation.aiDraft, selectedConversation);
      setReplyDraft(loadedDraft);
      aiDraftRef.current = loadedDraft;
      setDisplaySource("ai_draft");
      {
        // 2026-10-13 ゆーた: 挨拶の足す・外すは DB の今日の送信で決め直す（スタッフが書き換え始めていたら触らない）
        const greetConvId = selectedConversation.id;
        void refreshDraftGreetingFromDb(loadedDraft, greetConvId, selectedConversation).then((fixed) => {
          if (fixed && selectedIdRef.current === greetConvId && replyDraftLiveRef.current === loadedDraft) {
            setReplyDraft(fixed);
            aiDraftRef.current = fixed;
          }
        });
      }
      // 事前生成ドラフトの最終チェック結果をDBから復元（ハッシュ一致なら送信時0msで通過）
      // 取得失敗は fail-open（送信時の再チェックは行わない＝スタッフが編集した文は正解として扱う）
      {
        const hydrateConvId = selectedConversation.id;
        supabase.from("conversations").select("ai_draft_check").eq("id", hydrateConvId).single()
          .then(({ data }) => {
            const chk = (data as { ai_draft_check?: CheckResult | null } | null)?.ai_draft_check ?? null;
            if (chk && selectedIdRef.current === hydrateConvId) setCheckResult(chk);
          }, () => {});
      }
      // 事前生成ドラフトに suggested_aix_meta が付随していれば黄色メモ（AIX誘導）を復元
      if (selectedConversation.suggestedAixMeta) setSuggestedAix(selectedConversation.suggestedAixMeta);
      setConversations((prev) =>
        prev.map((c) => c.id === selectedConversation.id ? { ...c, aiDraft: null, suggestedAixMeta: null } : c)
      );
      supabase.from("conversations").update(shownDraftUpdate(selectedConversation.aiDraft, SHOWN_DRAFT_RESTORE)).eq("id", selectedConversation.id).then(() => {});
    } else {
      // 表示済みドラフトのキャッシュがあれば復元（__SHOWN__化済みでDBにないケース）→ bg再生成もスキップ
      const cached = shownDraftCacheRef.current[selectedConversation.id];
      if (cached?.text && selectedConversation.lastSender === "customer") {
        setReplyDraft(cached.text);
        aiDraftRef.current = cached.aiDraft ?? "";
        setDisplaySource(cached.source ?? null);
        setDraftPreparing(false);
        // 最終チェック結果もDBから復元（ハッシュ一致なら送信時0msで通過・fail-open）
        const hydrateConvId = selectedConversation.id;
        supabase.from("conversations").select("ai_draft_check").eq("id", hydrateConvId).single()
          .then(({ data }) => {
            const chk = (data as { ai_draft_check?: CheckResult | null } | null)?.ai_draft_check ?? null;
            if (chk && selectedIdRef.current === hydrateConvId) setCheckResult(chk);
          }, () => {});
        return;
      }
      setReplyDraft("");
      aiDraftRef.current = "";
      setDisplaySource(null);
      // 未読 + ai_draft未生成 → bg-async起動 + DBポーリングで下書きを受け取る（Realtimeは早期到着の高速パス）
      const startDraftForSelected = () => {
        if (selectedConversation.lastSender === "customer" && selectedConversation.id) {
          const rAt = manuallyReadAtRef.current[selectedConversation.id];
          const latestCust = selectedConversation.messages.filter((m) => m.sender === "customer").at(-1);
          // rawCreatedAtが未ロード（messages空）の場合は未読扱いにする
          const isActuallyUnread = !rAt || !latestCust?.rawCreatedAt || latestCust.rawCreatedAt > rAt;
          // bg-async/SKIP_STATUSES・brain-core/BRAIN_SKIP_STATUSESと必ず一致させる
          const skipStatuses = new Set(["applying", "application", "screening", "contract", "closed_won", "closed_lost", "lost", "approved"]);
          const ns = STATUS_ALIAS[selectedConversation.status] ?? selectedConversation.status;
          if (isActuallyUnread && !skipStatuses.has(ns)) {
            triggerBgDraftGeneration(selectedConversation.id);
          } else {
            setDraftPreparing(false);
          }
        } else {
          setDraftPreparing(false);
        }
      };
      // 2026-10-08 竹内（未桜）「AI返信案がセットされていない事も多い」: 下書きは作られていたが、別の端末・裏で選ばれていた会話・
      //   読み込み直し（iPhone の Safari）で先に「表示済み」（ai_draft='__SHOWN__'）になり、本文がこの端末に無かった（入力欄が空・作り直しもしない）。
      //   表示済みの時に DB の控え（ai_draft_shown）が今の番の物なら入力欄に戻す（判定は app/lib/shown-draft-restore.ts）。
      //   この端末で ✕ で消した会話は戻さない。戻す: NEXT_PUBLIC_SHOWN_DRAFT_RESTORE=off
      const restoreConvId = selectedConversation.id;
      if (SHOWN_DRAFT_RESTORE && restoreConvId && selectedConversation.lastSender === "customer" && !clearedShownDraftRef.current.has(restoreConvId)) {
        void (async () => {
          let restored = false;
          try {
            const [{ data: row }, { data: lastCust }] = await Promise.all([
              supabase.from("conversations").select("ai_draft, ai_draft_shown, ai_draft_shown_at, last_sender, ai_draft_check").eq("id", restoreConvId).maybeSingle(),
              supabase.from("messages").select("created_at").eq("conversation_id", restoreConvId).eq("sender", "customer")
                .order("created_at", { ascending: false }).limit(1).maybeSingle(),
            ]);
            const r = row as { ai_draft?: string | null; ai_draft_shown?: string | null; ai_draft_shown_at?: string | null; last_sender?: string | null; ai_draft_check?: CheckResult | null } | null;
            const decision = decideShownDraftRestore({
              aiDraft: r?.ai_draft ?? null,
              shownDraft: r?.ai_draft_shown ?? null,
              shownAt: r?.ai_draft_shown_at ?? null,
              latestCustomerAt: (lastCust as { created_at?: string } | null)?.created_at ?? null,
              lastSender: r?.last_sender ?? null,
            });
            const restoredText = decision.text ? stripInternalTagsOrNull(decision.text) : null;
            if (restoredText && selectedIdRef.current === restoreConvId && !replyDraftLiveRef.current) {
              restored = true;
              const restoredFixed = refreshDraftGreeting(restoredText, selectedConversation);
              setReplyDraft(restoredFixed);
              aiDraftRef.current = restoredFixed;
              const fixedByDb = await refreshDraftGreetingFromDb(restoredFixed, restoreConvId, selectedConversation);
              if (fixedByDb && selectedIdRef.current === restoreConvId && (!replyDraftLiveRef.current || replyDraftLiveRef.current === restoredFixed)) {
                setReplyDraft(fixedByDb);
                aiDraftRef.current = fixedByDb;
              }
              setDisplaySource("ai_draft");
              setDraftPreparing(false);
              if (r?.ai_draft_check) setCheckResult(r.ai_draft_check);
              console.log(JSON.stringify({ tag: "draft:shown-restore", conversationId: restoreConvId }));
            }
          } catch (e) {
            console.warn("[shown-draft-restore] 控えの読み込みに失敗（今までどおり続ける）:", e);
          }
          if (!restored && selectedIdRef.current === restoreConvId) startDraftForSelected();
        })();
      } else {
        startDraftForSelected();
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedConversation.id]);

  // Realtimeでai_draftが届いた時：textarea空なら自動セット、入力中ならバナー継続
  useEffect(() => {
    if (!selectedConversation.aiDraft) return;
    if (selectedConversation.lastSender !== "customer") return;
    if (DRAFT_ECHO_GUARD && isCustomerEcho(selectedConversation.aiDraft, customerTextsForEcho(selectedConversation.messages))) return; // 2026-10-20 P1 d3fe3a9f
    if (suppressAiDraftAutoLoad.current) {
      suppressAiDraftAutoLoad.current = false;
      return;
    }
    // 入力中は上書きしない（バナーで通知）
    if (replyDraft) return;
    if (draftTimeoutRef.current) { clearTimeout(draftTimeoutRef.current); draftTimeoutRef.current = null; }
    setDraftPreparing(false);
    setReplyDraft(selectedConversation.aiDraft);
    aiDraftRef.current = selectedConversation.aiDraft;
    setDisplaySource("ai_draft");
    // 事前生成ドラフトに suggested_aix_meta が付随していれば黄色メモ（AIX誘導）を復元
    if (selectedConversation.suggestedAixMeta) setSuggestedAix(selectedConversation.suggestedAixMeta);
    setDraftNoEmoji(false);
    setDraftOrigText("");
    // Realtime到着ドラフトの最終チェック結果もDBから復元（fail-open）
    {
      const hydrateConvId = selectedConversation.id;
      supabase.from("conversations").select("ai_draft_check").eq("id", hydrateConvId).single()
        .then(({ data }) => {
          const chk = (data as { ai_draft_check?: CheckResult | null } | null)?.ai_draft_check ?? null;
          if (chk && selectedIdRef.current === hydrateConvId) setCheckResult(chk);
        }, () => {});
    }
    setConversations((prev) =>
      prev.map((c) => c.id === selectedConversation.id ? { ...c, aiDraft: null, suggestedAixMeta: null } : c)
    );
    supabase.from("conversations").update(shownDraftUpdate(selectedConversation.aiDraft, SHOWN_DRAFT_RESTORE)).eq("id", selectedConversation.id).then(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedConversation.aiDraft]);

  // iOS キーボード対応: visualViewport.height で main の高さを追従させる
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const handler = () => {
      const kh = Math.max(0, window.innerHeight - vv.height);
      setKeyboardHeight(kh);
      setViewportHeight(vv.height);
      setViewportTop(vv.offsetTop); // iOSスクロール時にmainのtopも追従
      if (kh > 100) {
        // double-RAF: 1枚目のRAFはReactのstate更新（setViewportHeight等）が
        // DOMに反映される前に動くため、<main>の高さがまだ古い値のままになる。
        // 2枚目のRAFでReactの再描画後に確実に正しいサイズでスクロールする。
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            // iOSがキーボード出現時にページ本体をスクロールするのを防ぐ
            window.scrollTo(0, 0);
            if (chatScrollRef.current) chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
            const ta = textareaRef.current;
            if (ta && document.activeElement === ta) {
              ta.scrollTop = ta.scrollHeight;
            }
            const ae = document.activeElement;
            if (ae instanceof HTMLTextAreaElement && bottomPanelRef.current?.contains(ae)) {
              // bottomPanel自体を最下部にスクロール → textareaが常にキーボード直上に来る（LINE同等の動作）
              bottomPanelRef.current.scrollTop = bottomPanelRef.current.scrollHeight;
              // block: "end" でtextareaの下端をスクロールコンテナの下端に合わせる（"nearest"は既に見えている場合スキップするため不十分）
              ae.scrollIntoView({ behavior: "instant", block: "end" });
            }
          });
        });
      }
    };
    vv.addEventListener("resize", handler);
    vv.addEventListener("scroll", handler);
    return () => { vv.removeEventListener("resize", handler); vv.removeEventListener("scroll", handler); };
  }, []);

  // replyDraftが変わったらtextareaの高さを自動調整（iOS SafariでのscrollHeight誤算対策でrAF使用）
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.style.height = "auto";
      const newH = Math.min(el.scrollHeight, 250);
      el.style.height = `${newH}px`;
      setTextareaHeightPx(newH);
    });
  }, [replyDraft]);

  const latestCustomerMessage = useMemo(() => {
    const customerMessages = selectedConversation.messages.filter(
      (message) => message.sender === "customer"
    );
    return customerMessages[customerMessages.length - 1]?.text ?? "";
  }, [selectedConversation]);

  // スタッフが会話内で使っていた呼び名を優先（generate-reply-patterns / enhance-reply に渡す）
  // 2026-10-20（P1 979a4c55）固定の呼び名（call_name）を先に・絵文字だけの表示名は呼ばない（conversationCallName）
  const preferredCustomerName = useMemo(
    () => conversationCallName(selectedConversation),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedConversation.id, selectedConversation.messages?.length, selectedConversation.callName, selectedConversation.customerName]
  );

  // ===== AIX の続き（2通目）の番（2026-10-15 竹内悠馬・KAORI さん）=====
  //   帯「◯◯【AIX】の続きを送る」は画面の一時的な状態（postAixTemplateMap）だけで出ていた → 開き直し・別の端末の後も、
  //   会話の記録（最後の AIX の本文の後にお客様の発言もこちらの会話文も無い・今日）で番を決める（post-aix-turn.ts・戻す NEXT_PUBLIC_POST_AIX_TURN_FROM_LOG=off）
  const selectedPostAix = useMemo((): { category: string; color: string; actionType?: string; sentMessage?: string } | null => {
    const id = selectedConversation.id;
    if (!id) return null;
    const mem = postAixTemplateMap[id];
    if (mem) return mem;
    if (!postAixTurnFromLogEnabled(process.env.NEXT_PUBLIC_POST_AIX_TURN_FROM_LOG)) return null;
    const turn = resolvePostAixTurn({
      messages: (selectedConversation.messages || []).map((m: Message) => ({ sender: m.sender, text: m.text, isAix: m.isAix, rawCreatedAt: m.rawCreatedAt ?? null })),
      latestAix: latestAixByConv[id], nowMs: Date.now(),
    });
    if (!turn) return null;
    const category = templateCategoryForLatestAix(latestAixByConv[id]);
    if (!category) return null;
    return { category, color: AIX_ACTION_META[turn.actionType]?.color ?? "#607D8B", actionType: turn.actionType, sentMessage: turn.sentMessage };
  }, [selectedConversation.id, selectedConversation.messages, postAixTemplateMap, latestAixByConv]);

  // 帯の「AIX テンプレートを入れる」: テンプレート一覧の ✨ と同じ本文で生成して、入力欄をその文に切り替える（元の下書きに戻せる）。
  //   物件オススメだけ（確かめた物）。戻す NEXT_PUBLIC_POST_AIX_TEMPLATE_DIRECT=off（帯はテンプレート一覧を開くだけ）
  const [postAixGen, setPostAixGen] = useState<Record<string, { status: "loading" | "done" | "error"; error?: string; prevDraft?: string; prevAiDraft?: string; prevIsAix?: boolean; prevTemplateId?: string; prevTemplateMeta?: typeof templateSelectionMetaRef.current; prevSecondMsg?: typeof pendingSecondMsgRef.current }>>({});
  const selectedIdForPostAixRef = useRef<string>("");
  useEffect(() => { selectedIdForPostAixRef.current = selectedConversation.id ?? ""; }, [selectedConversation.id]);
  // レビュー 10/16: 生成中に打った下書きも「元の下書き」に残す（押した時の下書きではなく入れる直前の下書き）
  const replyDraftLatestRef = useRef<string>("");
  useEffect(() => { replyDraftLatestRef.current = replyDraft; }, [replyDraft]);
  const insertPostAixTemplate = async () => {
    const cid = selectedConversation.id;
    const tmpl = selectedPostAix;
    if (!cid || !tmpl?.actionType) return;
    setPostAixGen((prev) => ({ ...prev, [cid]: { status: "loading" } }));
    try {
      const recent = (selectedConversation.messages || []).slice(-25).map((m: Message) => ({
        sender: m.sender, text: m.text || "", imageUrl: m.imageUrl || undefined, rawCreatedAt: m.rawCreatedAt, isAix: m.isAix || false,
      }));
      const src = resolveTemplateSentMessage({ actionType: tmpl.actionType, postAixSent: tmpl.sentMessage ?? null, recent });
      const linked = linkedCustomerMap[cid];
      const res = await fetch("/api/aix-template-generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildAixTemplateRequestBody({
          actionType: tmpl.actionType, actionCategory: tmpl.category, conversationId: cid, customerName: preferredCustomerName,
          conversationState: selectedConversation.status, recentMessages: recent,
          customerConditions: linked?.conditions || memos[cid] || "", customerSummary: linked?.ai_summary ?? null, noEmoji: false,
          pendingScheduledMessages: scheduledMsgsList.filter((m) => m.text),
          staffMessagedToday: sentByStaffToday((selectedConversation.messages || []).map((m: Message) => ({ sender: m.sender, rawCreatedAt: m.rawCreatedAt ?? null }))),
          pickupType: lastPickupTypeByConvRef.current.get(cid) ?? null, lastAixCheckPattern: lastCheckPatternByConvRef.current.get(cid) ?? null,
          sentMessage: src.text, sentMessageSource: src.source, ctaPreference: null,
        })),
      });
      const data = await res.json() as { ok: boolean; text?: string; error?: string };
      if (!res.ok || !data.ok || !data.text) throw new Error(data.error || `生成エラー (${res.status})`);
      // 生成中に別の会話へ移っていたら入力欄は触らない（帯の状態だけ）
      if (selectedIdForPostAixRef.current !== cid) { setPostAixGen((prev) => ({ ...prev, [cid]: { status: "error", error: "別の会話に移ったので入れませんでした" } })); return; }
      const prev = { prevDraft: replyDraftLatestRef.current, prevAiDraft: aiDraftRef.current, prevIsAix: isAixTemplateDraftRef.current,
        prevTemplateId: selectedTemplateIdRef.current, prevTemplateMeta: templateSelectionMetaRef.current, prevSecondMsg: pendingSecondMsgRef.current };
      // テンプレート一覧の「📤 この文を使う」と同じ入れ方（AIX のテンプレートは通常の返信の学習に入れない・テンプレートの選択記録は無し）
      aiDraftRef.current = "";
      selectedTemplateIdRef.current = "";
      isAixTemplateDraftRef.current = true;
      templateSelectionMetaRef.current = null;
      pendingSecondMsgRef.current = null;
      setReplyDraft(normalizePetWording(data.text.replace(/アカウント名((?:さん|様)?)/g, (_m: string, h: string) => (preferredCustomerName ? `${preferredCustomerName}${h}` : "")), { PET_WORDING: process.env.NEXT_PUBLIC_PET_WORDING }).text);
      setPostAixGen((p) => ({ ...p, [cid]: { status: "done", ...prev } }));
    } catch (e) {
      setPostAixGen((prev) => ({ ...prev, [cid]: { status: "error", error: e instanceof Error ? e.message : "生成に失敗しました" } }));
    }
  };
  const restorePostAixPrevDraft = () => {
    const cid = selectedConversation.id;
    const st = postAixGen[cid];
    if (!cid || st?.status !== "done") return;
    aiDraftRef.current = st.prevAiDraft ?? "";
    isAixTemplateDraftRef.current = !!st.prevIsAix;
    // レビュー 10/16: 元の下書きがテンプレートだった時の選択の記録・2通目の設定も戻す
    selectedTemplateIdRef.current = st.prevTemplateId ?? "";
    templateSelectionMetaRef.current = st.prevTemplateMeta ?? null;
    pendingSecondMsgRef.current = st.prevSecondMsg ?? null;
    setReplyDraft(st.prevDraft ?? "");
    setPostAixGen((p) => { const n = { ...p }; delete n[cid]; return n; });
  };

  // ===== 各picker開く時の推奨サブモード自動検知 =====
  // 2026-12-10 竹内さん（54f412ce「入居日について聞かれているのに初期費用について」）: おすすめは app/lib/picker-suggest.ts の1か所で決める。
  //   元は上から ①開いている確認の約束（check_tag）②ブレインの今の番の読み（customer_questions・turn_contract）③お客様の今の番の言葉。
  //   こちらの文（見積・物件のご紹介）は材料にしない。割れた時・根拠が無い時はおすすめを付けない（旧は直近20通の両側に正規表現を上から当て、決め打ちで一番上にした）
  const runPickerSuggest = (apply: (m: PickerMaterial) => void): (() => void) => {
    const cid = selectedConversation.id;
    const msgs = (selectedConversation.messages ?? []).slice(-20).map((m) => ({ sender: m.sender, text: m.text ?? "" }));
    const base: PickerMaterial = {
      customerTurn: latestCustomerTurnText(msgs), messages: msgs, conversationId: cid, // 2026-12-25 #1664: おすすめの段（PICKER_SUGGEST_PROMISE）を会話つきで読む（yuma は YUMA だけ）
      decisionSource: (selectedConversation.suggestedAixMeta as { decision_source?: string } | null | undefined)?.decision_source ?? null,
    };
    const cached = cid ? pickerMetaCacheRef.current.get(cid) : undefined;
    if (cached && Date.now() - cached.at < 60_000) { apply({ ...base, ...cached.mat, decisionSource: base.decisionSource ?? cached.mat.decisionSource }); return () => {}; }
    apply(base);
    if (!cid) return () => {};
    let alive = true;
    void loadPickerMeta(cid).then((mat) => {
      if (mat && alive) apply({ ...base, ...mat, decisionSource: base.decisionSource ?? mat.decisionSource ?? null });
    });
    return () => { alive = false; };
  };
  // viewing picker（2026-09-15 隼斗事例: 日程の変更・内覧日指定はお客様の今の番だけで読む・退去予定もこちらの文では見ない）
  useEffect(() => {
    if (!showViewingPicker) { setSuggestedViewingMode(null); return; }
    return runPickerSuggest((m) => setSuggestedViewingMode(suggestViewing(m).key));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showViewingPicker]);

  // 物件ピックアップした picker
  useEffect(() => {
    if (!showPropertySendPicker) { setSuggestedPropertySendMode(null); return; }
    return runPickerSuggest((m) => setSuggestedPropertySendMode(suggestPropertySend(m).key));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPropertySendPicker]);

  // 見積書 picker
  useEffect(() => {
    if (!showEstimatePicker) { setSuggestedEstimateMode(null); return; }
    return runPickerSuggest((m) => setSuggestedEstimateMode(suggestEstimate(m).key));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showEstimatePicker]);

  // 申込へ！ picker（「お願いします」だけでは confirm にしない）
  useEffect(() => {
    if (!showApplicationPicker) { setSuggestedAppMode(null); return; }
    return runPickerSuggest((m) => setSuggestedAppMode(suggestApplication(m).key));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showApplicationPicker]);

  // 確認した（条件・交渉）親picker
  useEffect(() => {
    if (!showKoshoParentPicker) { setSuggestedKoshoMode(null); return; }
    return runPickerSuggest((m) => setSuggestedKoshoMode(suggestKoshoParent(m).key));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showKoshoParentPicker]);

  // 管理会社に確認した picker
  useEffect(() => {
    if (!showPropertyCheckPicker) { setSuggestedPropertyCheckMode(null); return; }
    return runPickerSuggest((m) => setSuggestedPropertyCheckMode(suggestMgmtCheck(m).key));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPropertyCheckPicker]);

  // 代表に確認した picker
  useEffect(() => {
    if (!showDaihyoCheckPicker) { setSuggestedDaihyoCostMode(null); return; }
    return runPickerSuggest((m) => setSuggestedDaihyoCostMode(suggestCostOrOther(m).key));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showDaihyoCheckPicker]);

  // オーナーに確認した picker
  useEffect(() => {
    if (!showOwnerCheckPicker) { setSuggestedOwnerCostMode(null); return; }
    return runPickerSuggest((m) => setSuggestedOwnerCostMode(suggestCostOrOther(m).key));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showOwnerCheckPicker]);

  // 挨拶（内覧前後）picker - Step1の前後判定（2026-09-16 YUYA 事例: ブレインの rule:viewing_day_ack は内覧後）
  useEffect(() => {
    if (!showGreetingViewingPicker) { setSuggestedGreetingMode(null); return; }
    return runPickerSuggest((m) => setSuggestedGreetingMode(suggestGreeting(m).key));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showGreetingViewingPicker]);

  // 申込フォーム自動検知（お客さんが氏名・フリガナ等を送ってきたとき）
  // 検知ロジックは app/lib/application-form-detect.ts に一元化（webhookサーバー側と共通・法人フォーム対応）
  // サーバー側で自動昇格するため、このバナーは画像フォーム等サーバーが拾えないケースのフォールバック
  const isApplyFormDetected = useMemo(() => {
    const ns = STATUS_ALIAS[selectedConversation.status] ?? selectedConversation.status;
    if (ns === "applying" || ns === "closed_won") return false;
    // 2026-12-10（KB 944f1baa→34c4e0e6・effba46a）: 送り返した物件の資料の書き起こし（[画像] 【物件の資料】）はつながない（保証会社名・法人契約対象で法人のフォームと誤検知した）
    const recentCustomerText = applyFormJoinText(selectedConversation.messages
      .filter((m) => m.sender === "customer")
      .slice(-10)
      .map((m) => m.text ?? ""));
    return isApplicationFormMessage(recentCustomerText).detected;
  }, [selectedConversation]);

  // バナー却下キー: 会話ID + 最新顧客メッセージID（新しいフォームが再送されたらバナーを再表示する）
  const applyFormDismissKey = useMemo(() => {
    const lastCustomerMsg = [...selectedConversation.messages].reverse().find((m) => m.sender === "customer");
    return `${selectedConversation.id}:${lastCustomerMsg?.id ?? ""}`;
  }, [selectedConversation]);

  const detailStatusMeta = getDetailStatusMeta(selectedConversation.status);

  // 2026-09-18 竹内: 自動返信の切替。**この関数以外から auto_send_enabled を true にしない**
  //   （勝手に自動モードにしないため、入口は最終確認つきのこの1か所だけ）
  const autoSendEnabled = autoSendIds.has(selectedConversation.id);
  const applyAutoSend = async (next: boolean) => {
    if (!selectedConversation.id) return;
    setAutoSendSaving(true);
    try {
      const { error } = await supabase
        .from("conversations")
        .update({ auto_send_enabled: next, auto_send_enabled_at: next ? new Date().toISOString() : null })
        .eq("id", selectedConversation.id);
      if (error) { alert(`切り替えに失敗しました: ${error.message}`); return; }
      // 手動に戻した時は、まだ送っていない自動返信の予約を取り消す（止めると言った以上その場で止める）
      if (!next) {
        await supabase
          .from("scheduled_messages")
          // status の綴りは DB の CHECK 制約に合わせる（cancelled・l が2つ）。canceled だと制約違反で黙って失敗する
          .update({ status: "cancelled", error: "自動返信を手動に戻したため取消" })
          .eq("conversation_id", selectedConversation.id)
          .eq("status", "pending")
          .eq("is_aix", false);
      }
      setAutoSendIds((prev) => {
        const s = new Set(prev);
        if (next) s.add(selectedConversation.id); else s.delete(selectedConversation.id);
        return s;
      });
    } finally {
      setAutoSendSaving(false);
      setAutoSendConfirm(null);
    }
  };

  const updateConversationStatus = async (nextStatus: string, trigger: "manual" | "aix_apply" = "manual") => {
    if (!selectedConversation.id) return;

    try {
      setStatusSaving(true);
      setError("");

      // B6(Fable5): クローズ系ステータスへの変更時は suggested_aix_meta もクリア
      // （skip-status チェックは新規分析を防ぐだけで、古い「次アクション」メタは残り続けていた）
      const isClosingStatus = ["contract", "closed_won", "closed_lost", "lost"].includes(nextStatus);
      // 2026-09-15 隼斗事例: 否決などで申込より前の状態に戻した時は、申込の受信印（申込フォーム・申込書画像）も外す。
      //   印が残ると、物件を探し直す間のお客様の画像や直近8件の結合判定で、揃ったとみなされ申込中へ自動で戻る（line-webhook tryPromoteToApplying）
      const isBackToPreApply = !isClosingStatus && !["applying", "application", "screening", "approved"].includes(nextStatus);
      // 2026-09-16 竹内（𝒮 さん事例）「一度審査中にしても物件提案中に戻すとそのまま物件提案中にする」:
      //   手で前の段階に戻した会話は、審査管理からの同期で自動的に前に進めない（印を付ける）。手で進め直したら印を外す
      const manualBack = resolveManualBackMark(selectedConversation.status, nextStatus);
      const { error: updateError } = await supabase
        .from("conversations")
        .update({
          status: nextStatus,
          updated_at: new Date().toISOString(),
          status_manual_back_at: manualBack === "set" ? new Date().toISOString() : null,
          ...(isClosingStatus ? { suggested_aix_meta: null } : {}),
          ...(isBackToPreApply ? { applying_text_received: false, applying_image_received: false } : {}),
        })
        .eq("id", selectedConversation.id);

      if (updateError) throw updateError;

      // H2: 手動ステータス変更を stage_history に記録（fire-and-forget）
      // 2026-09-14: supabase-js の問い合わせは then（await）されるまで送信されない。旧 `void supabase...insert()` は一度も送られず、
      //   手動の状態変更の記録が0件だった（タクミ事例で「誰が状態を戻したか」を追えなかった）→ then を付けて送る
      void supabase.from("conversation_stage_history").insert({
        conversation_id: selectedConversation.id,
        from_status: selectedConversation.status ?? null,
        to_status: nextStatus,
        trigger,
      }).then(() => {}, () => {});

      // 申込以降・成約になったとき: バックグラウンドで決まるパターンを自動学習
      if (nextStatus === "applying" || nextStatus === "closed_won") {
        void fetch("/api/learn-closing-pattern", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversation_id: selectedConversation.id,
            customer_name: selectedConversation.customerName ?? "",
            event_type: nextStatus === "closed_won" ? "contract" : "application",
          }),
        }).catch(() => {});

        // 会話全体を Opus 4.8 で分析し成約パターンを高品質蓄積（fire-and-forget・UIに影響なし）
        // 取りこぼしは cron/analyze-closed-conversations（毎日 JST 21:00）が拾う
        void fetch("/api/analyze-closed-conversation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversationId: selectedConversation.id,
            outcome: nextStatus,
          }),
        }).catch(() => {});
      }

      // 失注になったとき: 会話全体を分析し「なぜ失注したか」のパターンを学習（fire-and-forget）
      // 取りこぼしは cron/analyze-closed-conversations（毎日 JST 21:00）が拾う
      if (nextStatus === "closed_lost") {
        void (async () => {
          try {
            await fetch("/api/analyze-closed-conversation", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                conversationId: selectedConversation.id,
                outcome: nextStatus,
              }),
            });
          } catch {}
        })();
      }

      setConversations((prev) =>
        prev.map((conversation) =>
          conversation.id === selectedConversation.id
            ? {
                ...conversation,
                status: nextStatus,
                updatedAt: new Date().toISOString(),
              }
            : conversation
        )
      );

      setShowStatusMenu(false);
    } catch (updateError) {
      console.error(updateError);
      setError("状態の更新に失敗しました。");
    } finally {
      setStatusSaving(false);
    }
  };

  // 2026-10-28 その場の側の2択（TWO_CHOICE_NOW_SIDE）: 右の「返信する（〇〇の約束）」から呼ぶ時だけ promiseHint（ブレインが作った約束の指定）を受け取る。
  //   onClick={generateReply} はイベントを渡すので、文字列の promiseHint がある時だけ使う
  const generateReply = async (opts?: unknown) => {
    const promiseHint = opts && typeof opts === "object" && typeof (opts as { promiseHint?: unknown }).promiseHint === "string" ? String((opts as { promiseHint: string }).promiseHint) : "";
    // 2026-11-06 弱い所 305: AIX の後の自動の下書き（auto）は、スタッフが打ち始めたら下書き欄に書かない
    const autoRun = !!(opts && typeof opts === "object" && (opts as { auto?: unknown }).auto === true);
    if (autoRun) staffTypedRef.current = false;
    const putDraft = (v: string) => { if (autoRun && staffTypedRef.current) return; setReplyDraft(v); };
    if (!selectedConversation.id) return;
    const genConvId = selectedConversation.id; // finallyでdraftPreparingをリセットするために保存

    const msgs = selectedConversation.messages;

    // 長押しで指定したメッセージがある場合：そのメッセージまでの会話履歴のみ渡す
    // → AIが「それ以降の会話」を見て混乱しないようにする
    let targetMessage: string;
    let contextMsgs: typeof msgs;
    // 2026-09-09 Fable5: 通単位の配列（generate-reply body.customerMessages。分割相槌の根治）
    let customerMessageUnits: string[] = [];

    if (targetOverrideMessage?.text?.trim()) {
      targetMessage = targetOverrideMessage.text.trim();
      customerMessageUnits = [targetMessage];
      // IDで正確にメッセージ位置を特定してそれ以降を除外（テキスト一致より確実）
      const idx = msgs.findLastIndex(
        (m) => m.id === targetOverrideMessage.id
      );
      contextMsgs = idx >= 0 ? msgs.slice(0, idx + 1) : msgs;
    } else {
      // 最後のスタッフ返信以降のお客さんメッセージを全部連結（最大10件）
      // 例: お客さんが①「この物件は？」②「あとこっちも」③「予算変わりました」→全件まとめてAIへ
      // ※旧3件上限だと物件5件送信時に3件しか渡らず「お送り頂きました3件」と誤カウントされるバグがあった
      const lastStaffIdx = msgs.map((m, i) => m.sender === "staff" ? i : -1).filter(i => i >= 0).at(-1);
      const msgsAfterStaff = lastStaffIdx !== undefined ? msgs.slice(lastStaffIdx + 1) : msgs;
      const unrepliedCustomerMsgs = msgsAfterStaff
        .filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
        .slice(-10);
      // 2026-09-09 Fable5: "\n" 結合は1通内改行と複数通を区別できず「[1通目]ありがとう／[2通目]懸念」の分割相槌骨格を誘導していた → MSG_SEP
      targetMessage = unrepliedCustomerMsgs.length > 0
        ? unrepliedCustomerMsgs.map((m) => m.text).join(MSG_SEP)
        : latestCustomerMessage.trim() || msgs[msgs.length - 1]?.text || "";
      customerMessageUnits = unrepliedCustomerMsgs.length > 0
        ? unrepliedCustomerMsgs.map((m) => m.text)
        : (targetMessage ? [targetMessage] : []);
      contextMsgs = msgs;
    }

    // お客さんが画像だけ送ってきた場合 → 物件画像送信として扱う
    if (targetMessage === "[画像]" || targetMessage === "[動画]" || !targetMessage.trim()) {
      const hasImageMsg = msgs.some((m) => m.sender === "customer" && m.text === "[画像]");
      if (hasImageMsg) {
        targetMessage = "（物件画像を送信）";
      } else {
        setError("メッセージが読み込まれていません。しばらく待ってから再試行してください。");
        return;
      }
    }

    try {
      setGenerating(true);
      setError("");
      genBaseAtRef.current = latestCustomerAtOf(msgs); // 2026-10-20 すれ違い: この生成が見たお客様の最新の発言
      putDraft("");
      setReplyQuality(null);
      setSuggestedAix(null);

      // 前の生成ストリームを中断（高速切替で二重生成しない）
      generateAbortRef.current?.abort();
      const genAbortController = new AbortController();
      generateAbortRef.current = genAbortController;

      // こちらがまだ何も送っていない（AIX も含む・画像だけは除く）→ first_reply としてAPIに渡す（初回挨拶文を生成するため）
      //   status が proposing（条件フォームで自動で上がる）でも初回（2026-09-14 朱莉事例・conversation-status.firstReplyStateOrNull）
      const effectiveState = firstReplyStateOrNull(selectedConversation.status, staffHasEngaged(selectedConversation.messages) || isMultiPersonTarget(selectedConversation.lineUserId)) ?? selectedConversation.status;

      const linkedCustomerForGen = linkedCustomerMap[selectedConversation.id];
      // 紐付き条件 → なければメモをフォールバック（80%の非紐付き会話でも条件が渡る）
      const genConditions = linkedCustomerForGen?.conditions || memos[selectedConversation.id] || undefined;

      // bg-asyncと同じロジックでreplyHintを生成（first_replyは除外）
      const genMsgLines = targetMessage.split("\n").map((l) => l.trim()).filter(Boolean);
      const genShortLines = genMsgLines.filter((l) => l.length <= 25);
      const genIsBullet = genShortLines.length >= 3;
      const GEN_COND_RE = /[0-9０-９]+万|[0-9０-９]+LDK|[0-9０-９]+[KDk]|エリア|区|駅|間取り|家賃|広さ|㎡|ペット|駐車場|築/;
      const GEN_ACT_RE = /含めて|を外|に変え|以上|以下|でも可|気にしな|上げて|下げて|緩め|広げ|に絞|でお願い|から探|も探/;
      const GEN_PICKUP_RE = /ありませんか|ありますか|送って|ピックアップ|おすすめ|オススメ|出てます|教えて/;
      const genHasCond = genMsgLines.some((l) => GEN_COND_RE.test(l) && GEN_ACT_RE.test(l));
      const genHasPickup = genMsgLines.some((l) => GEN_PICKUP_RE.test(l));
      // 直近スタッフの見積書メッセージ（「【物件名 号室】」形式）から物件名を検出
      const estimatePropertyFromMsg = (() => {
        const recent = contextMsgs.filter(m => m.sender === "staff").slice(-8).reverse();
        for (const m of recent) {
          const match = (m.text || "").match(/^【([^\s】]+)/);
          if (match) return match[1];
        }
        return null;
      })();

      const latestCustomerMsgHasQuote = (() => {
        const lastCust = [...contextMsgs].reverse().find((m) => m.sender === "customer");
        return !!lastCust?.quotedMessageId;
      })();

      let genReplyHint = "";

      if (estimatePropertyFromMsg && !latestCustomerMsgHasQuote) {
        genReplyHint = (genReplyHint ? genReplyHint + "\n" : "") + `【見積書の物件名固定】直近に送った見積書の物件「${estimatePropertyFromMsg}」を使うこと。会話に出てくる他の物件名は絶対に使わない`;
      }
      if (targetMessage === "（物件画像を送信）") {
        // 条件未確認（初回対応/ヒアリング段階）なら空室確認 + 条件フォーム送付セット
        genReplyHint = "【お客様が物件画像を送信】お客様が特定物件の空室確認を依頼している。「かしこまりました！！お送り頂きました物件の募集状況確認させていただきます！！確認出来次第ご連絡させて頂きます！！」と返信し、条件がまだ未確認の場合はあわせて条件ヒアリングフォームを送る（①入居時期 ②ご希望家賃 ③間取り ④築年数 ⑤エリア・駅 ⑥駅徒歩 ⑦初期費用 ⑧その他）";
      } else if (effectiveState !== "first_reply") {
        if (genIsBullet) {
          genReplyHint = (genReplyHint ? genReplyHint + "\n" : "") + `【お客様が列挙した条件・要望（返信で具体的に言及すること）】${genShortLines.slice(0, 8).join("・")}`;
        } else if (genHasCond || genHasPickup) {
          genReplyHint = (genReplyHint ? genReplyHint + "\n" : "") + `【条件変更/ピックアップ依頼（追加質問禁止・変更内容を具体的に言葉にして即行動宣言）】${genMsgLines.join("・")}`;
        }
      }
      // 2択で返信（約束）を選んだ＝スタッフの指定（✨と同じ指定生成モード・自動の手がかりではない）
      const genHintIsStaffPick = !!promiseHint;
      if (promiseHint) genReplyHint = promiseHint;

      const res = await fetch("/api/generate-reply", {
        method: "POST",
        signal: genAbortController.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: targetMessage,
          customerMessages: customerMessageUnits,
          state: effectiveState,
          conversationId: selectedConversation.id,
          customerName: selectedConversation.customerName,
          customerConditions: genConditions,
          customerSummary: linkedCustomerForGen?.ai_summary ?? undefined,
          customerStructured: linkedCustomerForGen?.structured ?? undefined,
          replyHint: genReplyHint || undefined,
          replyHintAuto: !!genReplyHint && !genHintIsStaffPick, // 2026-10-15 #7: bg-async と同じ自動の手がかり（本質がブレインの番は材料に・✨のスタッフの指定は付けない）
          hasViewed: selectedConversation.hasViewed ?? false,
          activeTaskTypes: (activeTasks[selectedConversation.id] ?? []).map(t => t.task_type),
          recentMessages: (() => {
            const last20 = contextMsgs.slice(-25);
            // 直近20件にスタッフ返信がない場合のみ、最新のスタッフ返信を先頭に追加
            const hasStaffInLast20 = last20.some((m) => m.sender === "staff");
            const lastStaff = !hasStaffInLast20
              ? [...contextMsgs].reverse().find((m) => m.sender === "staff")
              : undefined;
            const finalMsgs = lastStaff ? [lastStaff, ...last20] : last20;
            return finalMsgs.map((m) => ({ sender: m.sender, text: m.text || "", imageUrl: m.imageUrl || undefined, createdAt: m.rawCreatedAt || undefined, isAix: m.isAix || false }));
          })(),
        }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({ error: "返信案取得失敗" })) as { error?: string };
        throw new Error(errData.error || "返信案取得失敗");
      }

      // JSON応答（skipped / non-streaming）を先に処理する
      const ct = res.headers.get("content-type") ?? "";
      if (ct.includes("application/json")) {
        const json = await res.json().catch(() => null) as { skipped?: boolean; reason?: string; error?: string } | null;
        if (json?.skipped) return; // 申込済み等でスキップされた場合はエラーではない
        throw new Error(json?.error || "返信案取得失敗");
      }

      // ストリーミング読み取り
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let metaDone = false;
      let fullText = "";
      let qualityFromMeta: { is_applying_docs?: boolean } | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });

        if (!metaDone) {
          buffer += chunk;
          const nl = buffer.indexOf("\n");
          if (nl >= 0) {
            const metaLine = buffer.slice(0, nl);
            const meta = JSON.parse(metaLine) as { ok: boolean; error?: string; reason?: string; aix?: { action: string; note: string }; quality?: { is_applying_docs?: boolean }; suggested_aix?: { action: string; note: string } | null };
            if (!meta.ok) {
              // aix_required はエラーではなくUIへのAIXバナー復元指示（bg-asyncと同じ設計）
              if (meta.reason === "aix_required" && meta.aix) {
                setSuggestedAix(meta.aix);
                return;
              }
              // 2026-09-20 竹内「ステータス申込以降は別の管理ツールで LINE しているので返信生成しなくて良い」
              //   エラーではなく「この段階では作らない」。審査落ちで物件提案中に戻れば次からまた作られる
              if (meta.reason === "post_apply_status") {
                setError("申込以降のため下書きは作成しません（別の管理ツールでご対応ください）。物件提案中に戻すと再開します。");
                return;
              }
              throw new Error(meta.error || "返信案取得失敗");
            }
            qualityFromMeta = meta.quality;
            if (meta.suggested_aix) setSuggestedAix(meta.suggested_aix);
            else setSuggestedAix(null);
            metaDone = true;
            fullText = buffer.slice(nl + 1);
            if (fullText) putDraft(fullText);
          }
        } else {
          fullText += chunk;
          putDraft(fullText);
        }
      }

      // metaDone=false はJSONメタ行が見つからなかったことを意味する（ストリーム内部エラー等）
      if (!metaDone) {
        // skipped応答がストリームとして届いた場合も無音でスキップ
        try {
          const parsed = JSON.parse(buffer.trim()) as { skipped?: boolean };
          if (parsed.skipped) return;
        } catch { /* ignore */ }
        throw new Error(buffer.trim() || "返信案の取得に失敗しました（ストリーム形式エラー）");
      }

      // <<<SUGGESTED_AIX:...>>> トレーラーを解析してUIに反映
      const aixTrailerMatch = fullText.match(/<<<SUGGESTED_AIX:([\s\S]+?)>>>/);
      if (aixTrailerMatch) {
        try { setSuggestedAix(JSON.parse(aixTrailerMatch[1])); } catch { /* ignore parse error */ }
      }

      // <<<FINAL_CHECK:...>>> トレーラー（最終チェック結果）を解析してバッジ・送信時ハッシュ照合に使う
      const checkTrailerMatch = fullText.match(/<<<FINAL_CHECK:([\s\S]+?)>>>/);
      // 2026-09-09 Fable5: autoOk 判定にも使うためローカルに保持（state の checkResult はこのクロージャでは古い値）
      let parsedCheck: CheckResult | null = null;
      if (checkTrailerMatch) {
        try { parsedCheck = JSON.parse(checkTrailerMatch[1]) as CheckResult; } catch { parsedCheck = null; }
      }
      setCheckResult(parsedCheck);

      // 内部タグ（STOP_REASON / SUGGESTED_AIX / FINAL_CHECK）は順序・有無を問わず全て除去してからテキストボックスへ
      const finalDraft = stripInternalTags(fullText);
      // 2026-10-20 竹内さん（設計知見 P1 d3fe3a9f）: お客様の文と同じ下書きは入力欄に残さない（サーバーの出口でも止める・draft-echo.ts）
      if (DRAFT_ECHO_GUARD && isCustomerEcho(finalDraft, customerTextsForEcho(msgs))) {
        aiDraftRef.current = "";
        putDraft("");
        setCheckResult(null);
        setError("AI の下書きがお客様の文と同じになったため出しませんでした。もう一度作り直してください。");
        return;
      }
      aiDraftRef.current = finalDraft;
      replyTargetCustomerMsgRef.current = targetMessage;
      if (autoRun && staffTypedRef.current) return; // スタッフが打ち始めた＝自動の下書きは出さない
      setDisplaySource("ai_draft");
      setReplyDraft(finalDraft);

      // B-2: 品質判定（生成完了後の静的チェック — プレースホルダー残存・短すぎ・申込書類フェーズ）
      const hasPlaceholder = /\[[^\]]{1,20}\]/.test(finalDraft);
      const isSuspiciouslyShort = finalDraft.length < 20;
      // 2026-09-09 Fable5: final-check の ok=false / block ありは「✅そのまま送信OK」にしない（旧実装は checkResult を一切見ていなかった）
      const autoOk = !hasPlaceholder && !isSuspiciouslyShort && !qualityFromMeta?.is_applying_docs
        && parsedCheck?.ok !== false && !(parsedCheck?.issues ?? []).some((i) => i.severity === "block");
      setReplyQuality({ auto_ok: autoOk, is_applying_docs: qualityFromMeta?.is_applying_docs ?? false });

      // 生成完了後にテキストエリアへフォーカスしてスクロール
      setTimeout(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }, 50);
    } catch (requestError) {
      if (requestError instanceof Error && requestError.name === "AbortError") return; // 会話切替による正常中断
      const msg = requestError instanceof Error ? requestError.message : "返信案の作成に失敗しました。";
      console.error("generateReply error:", msg);
      setError(`返信案の作成に失敗しました: ${msg}`);
    } finally {
      setGenerating(false);
      setTargetOverrideMessage(null); // 生成完了後にバナーをクリア
      // 手動生成が完了した会話と現在選択中の会話が一致する場合のみdraftPreparingをリセット
      // （会話切替によるAbort後は別会話のdraftPreparingを誤って消さないようにする）
      if (selectedIdRef.current === genConvId) setDraftPreparing(false);
    }
  };

  const generatePatterns = async () => {
    if (!selectedConversation.id || patternLoading) return;
    const msgs = selectedConversation.messages;
    // 画像・動画を除いた最後の顧客テキストメッセージを使う（画像送信後でも正しく動く）
    const latestCustomer = [...msgs].reverse().find(
      m => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]"
    );
    const targetMessage = latestCustomer?.text || "";
    if (!targetMessage) return;

    setPatternLoading(true);
    setPatternDrafts([]);
    setShowPatternSheet(true);

    const linkedCustomerForPattern = linkedCustomerMap[selectedConversation.id];
    const patternConditions = linkedCustomerForPattern?.conditions || memos[selectedConversation.id] || undefined;
    const patternSummary = linkedCustomerForPattern?.ai_summary ?? undefined;
    const recentMessages = msgs.slice(-25).map(m => ({ sender: m.sender, text: m.text || "", imageUrl: m.imageUrl, createdAt: m.rawCreatedAt || undefined }));

    try {
      const res = await fetch("/api/generate-reply-patterns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: targetMessage,
          state: selectedConversation.status,
          customerName: preferredCustomerName,
          recentMessages,
          customerConditions: patternConditions,
          customerSummary: patternSummary,
        }),
      });
      if (!res.ok) throw new Error("生成失敗");
      const data = await res.json() as { ok: boolean; patterns?: { angle: string; label: string; text: string }[] };
      if (data.ok && data.patterns) {
        setPatternDrafts(data.patterns);
        replyTargetCustomerMsgRef.current = targetMessage;
      }
    } catch (e) {
      console.error("generatePatterns error:", e);
      // シートは閉じない → エラー状態のまま再試行ボタンを見せる
    } finally {
      setPatternLoading(false);
    }
  };

  const handleEnhanceReply = async () => {
    if (!replyDraft.trim() || enhancing) return;
    try {
      setEnhancing(true);
      const msgs = selectedConversation.messages;
      const linkedCustomerForEnhance = linkedCustomerMap[selectedConversation.id];
      const enhanceConditions = linkedCustomerForEnhance?.conditions || memos[selectedConversation.id] || undefined;
      const activeTasksForConv = activeTasks[selectedConversation.id] ?? [];
      const activeTaskTypes = activeTasksForConv.map((t) => t.task_type);
      const res = await fetch("/api/enhance-reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentDraft: replyDraft,
          conversationState: selectedConversation.status,
          customerConditions: enhanceConditions,
          customerSummary: linkedCustomerForEnhance?.ai_summary ?? undefined,
          customerName: preferredCustomerName,
          recentMessages: msgs.slice(-25).map((m) => ({ sender: m.sender, text: m.text || "", imageUrl: m.imageUrl || undefined, createdAt: m.rawCreatedAt || undefined })),
          activeTasks: activeTaskTypes.length > 0 ? activeTaskTypes : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "改善失敗");
      const enhanced = data.enhanced || replyDraft;
      if (draftNoEmoji) {
        setDraftOrigText(enhanced);
        setReplyDraft(stripEmoji(enhanced));
      } else {
        setReplyDraft(enhanced);
      }
      // ✨が出した文をAI提案として記録（スタッフがさらに編集した差分を学習）
      aiDraftRef.current = enhanced;
      setTimeout(() => {
        const el = textareaRef.current;
        if (el) { el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 250)}px`; }
      }, 50);
    } catch (err) {
      console.error("enhance-reply error:", err);
    } finally {
      setEnhancing(false);
    }
  };

  const stripEmoji = (text: string) =>
    text
      .replace(/\p{Extended_Pictographic}[\u{FE0F}\u{FE0E}]?(\u200D\p{Extended_Pictographic}[\u{FE0F}\u{FE0E}]?)*/gu, "")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/^ /mg, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  const handleDraftEmojiToggle = (noEmoji: boolean) => {
    if (noEmoji === draftNoEmoji) return;
    if (noEmoji) {
      setDraftOrigText(replyDraft);
      setReplyDraft(stripEmoji(replyDraft));
      setDraftNoEmoji(true);
    } else {
      if (draftOrigText) setReplyDraft(draftOrigText);
      setDraftOrigText("");
      setDraftNoEmoji(false);
    }
  };

  const DEFAULT_SPARKLE_SITUATIONS = ["物件を特にオススメする", "内見を提案する", "初期費用の説明", "審査について", "申込を促す", "日程調整", "確認する", "ピックアップ（約束）"];

  // 向き合い方ボタン
  const ATTITUDE_OPTIONS = ["理解", "寄り添う", "感謝", "信頼"];
  const ATTITUDE_PROMPTS: Record<string, string> = {
    "理解": "【向き合い方：理解】お客様の言葉・状況・気持ちをしっかり理解していることを示す表現を自然に使うこと（「しっかり拝見しました！！」「おっしゃる通りですね！！」など）",
    "寄り添う": "【向き合い方：寄り添う】お客様の立場に立って共感・寄り添う言葉を使うこと（「〇〇なんですね！！」「お気持ちわかります！！」「ご不安なお気持ちお察しします」など）",
    "感謝": "【向き合い方：感謝】お客様への感謝の気持ちを自然に表現すること（「丁寧にお伝え頂きありがとうございます！！」など）",
    "信頼": "【向き合い方：信頼】「任せてください！！」「全力でサポートします！！」など力強く信頼感・安心感を与える言葉を使うこと",
    "選択できるように": "【向き合い方：選択できるように】お客様が自分で決められるよう選択肢を2〜3つ提示すること（「AかBどちらがよろしいでしょうか！！」など）",
  };

  // 各状況ボタンの専用プロンプト（ピックアップ（約束）のみ別途処理）
  const SITUATION_PROMPTS: Record<string, string> = {
    "物件を特にオススメする": "【特オススメ指示】提案中の物件の中でお客様の条件に最も合う1件を「特にこちらの物件がオススメです！！」と明示し、条件と照らし合わせた理由を1〜2文で述べること",
    "内見を提案する": "【内見提案指示】「ぜひ一度ご内覧いただけますと！！」の言葉を自然に盛り込み、実際に見て分かる良さを1文添えて内見を後押しすること",
    "初期費用の説明": "【初期費用指示】敷金・礼金・仲介手数料・保証料などの内訳を簡潔に触れ、お客様が不安に感じやすいポイントを先回りして説明して安心させること",
    "審査について": "【審査指示】審査の大まかな流れ（書類提出→審査→結果）を1〜2文で説明し、「全力でサポートします！！」など力強いサポートの言葉で締めること",
    "申込を促す": "【申込促進指示】「もしよろしければ申込のお手続きに進めます！！」と自然な流れでお申込みへ誘導し、次のステップ（必要書類など）を1文で添えること",
    "日程調整": "【日程調整指示】複数の候補日時を「〇日（曜）〇〇時〜」の形式で2〜3つ提示し、「ご都合如何でしょうか！！」で締めること",
    "確認する": "【確認指示・最優先】お客様の依頼・質問に対して、スタッフが「今から確認しに行く」アクションを宣言する返信を生成すること。パターン：「かしこまりました！！[お客様が聞いたこと・依頼内容]確認させて頂きご連絡させて頂きます！！」。物件関連なら「募集状況確認させて頂き物件資料お送りさせて頂きます！！」が基本形。長い説明・詳細な物件情報・比較・勧誘は一切不要。2〜3行で完結すること",
    "お礼・感謝": "【感謝指示】お客様への感謝の気持ちを自然に表現すること。過剰にならず、やり取りの流れに合った温かみのある1文にとどめること",
    "物件オススメ": "【物件オススメ指示】提案中の物件の魅力をお客様の希望条件と照らし合わせて訴求する返信を作成すること。敷金・礼金なしを説明する場合は必ず「敷金・礼金なしのため初期費用をかなり抑えてご入居頂けます！！」の表現を使うこと",
  };

  const handleSparkleGenerate = async () => {
    if (!selectedConversation?.id || sparkleGenerating) return;

    // ── targetMessage を先に計算（条件抽出のために replyHint より前に行う）──
    const msgs = selectedConversation.messages;
    const lastStaffIdx = msgs.map((m, i) => m.sender === "staff" ? i : -1).filter(i => i >= 0).at(-1);
    const msgsAfterStaff = lastStaffIdx !== undefined ? msgs.slice(lastStaffIdx + 1) : msgs;
    const targetMessage = msgsAfterStaff.filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]").slice(-10).map((m) => m.text).join("\n") || latestCustomerMessage.trim() || msgs.at(-1)?.text || "（メッセージなし）";

    // ── ① お客様メッセージから条件リストを自動抽出 ──
    // 改行区切りで短い行が3行以上 = 箇条書き条件リストと判定して抽出
    const extractedConditions = (() => {
      const lines = targetMessage.split("\n").map(l => l.trim()).filter(l => l.length > 0 && l.length <= 25);
      return lines.length >= 3 ? lines.slice(0, 8).join("・") : "";
    })();

    // ── ② キーワード意図の自動分類・指示拡張 ──
    const expandKeywordIntent = (kw: string): string => {
      if (/理解|把握|拝見|確認|姿勢/.test(kw))
        return "→ お客様の条件を2〜3個実際の名前を挙げて「しっかり拝見しました！！」の形で理解を示すこと";
      if (/安心|サポート|不安|心配|フォロー/.test(kw))
        return "→ 審査・手続きを全力でサポートする旨を明示して安心感を伝えること";
      if (/急ぎ|早く|すぐ|スピード|迅速/.test(kw))
        return "→「本日中に」「確認出来次第ご連絡させて頂きます」など即対応を示す言葉を含めること";
      if (/丁寧|親切|親身/.test(kw))
        return "→ お客様の状況に寄り添った温かみのある言葉で返すこと";
      return "→ お客様の最新メッセージの具体的な内容を引用・言及してこのテーマを表現すること";
    };

    const hasPickupPromise = sparkleSelectedSituations.includes("ピックアップ（約束）");
    const otherSituations = sparkleSelectedSituations.filter(s => s !== "ピックアップ（約束）");
    const replyHint = [
      sparkleKeywords.length > 0
        ? `【キーワード必須指示】「${sparkleKeywords.join("、")}」のテーマで返信を作ること。${sparkleKeywords.map(expandKeywordIntent).join(" ")}`
        : "",
      extractedConditions
        ? `【お客様が列挙した条件・要望（返信で具体的に言及すること）】${extractedConditions}`
        : "",
      // 向き合い方プロンプト
      ...sparkleAttitudes.map(a => ATTITUDE_PROMPTS[a] ?? ""),
      // 各状況ボタンを専用プロンプトに展開（定義なしのカスタムボタンは「状況: ○○」にフォールバック）
      ...otherSituations.map(s => SITUATION_PROMPTS[s] ?? `状況: ${s}`),
      hasPickupPromise ? "【物件ピックアップ約束文】会話を読み取り、物件をピックアップして送る旨の短い約束メッセージを生成する。必須:「物件ピックアップ出来ましたらお送りさせて頂きます！！」を軸に、会話から重要なポイント（エリア・条件変更・お客様の気持ちなど）があれば自然に1〜2文追加する。合計5行以内・シンプルに。余分な挨拶・長い説明は不要" : "",
      sparkleMeetingPlace
        ? sparkleMeetingPlaceName && sparkleMeetingPlaceAddr
          ? `集合場所あり。必ずこの形式で書くこと→「〇〇時に${sparkleMeetingPlaceName}現地エントランスお待ち合わせ何卒よろしくお願い致します！！（改行）（改行）住所: ${sparkleMeetingPlaceAddr}」/ 物件名: ${sparkleMeetingPlaceName} / 住所: ${sparkleMeetingPlaceAddr}`
          : `集合場所: ${sparkleMeetingPlace}。必ずこの形式で書くこと→「〇〇時に[物件名]現地エントランスお待ち合わせ何卒よろしくお願い致します！！（改行）（改行）住所: [住所]」`
        : "",
      sparkleNoEmoji ? "絵文字・顔文字は一切使わずテキストのみで書くこと" : "",
    ].filter(Boolean).join(" / ");

    try {
      setSparkleGenerating(true);
      const linkedCustomer = linkedCustomerMap[selectedConversation.id];
      // 初回対応かどうか（conversation-status.firstReplyStateOrNull・bg-async/cron と同じ関数・2026-09-14 朱莉事例）
      const effectiveState = firstReplyStateOrNull(selectedConversation.status, staffHasEngaged(msgs) || isMultiPersonTarget(selectedConversation.lineUserId)) ?? selectedConversation.status;

      // 直近スタッフの見積書メッセージから物件名を検出してhintに注入
      const sparkleEstimateProperty = (() => {
        const recent = msgs.filter((m: Message) => m.sender === "staff").slice(-8).reverse();
        for (const m of recent) {
          const match = (m.text || "").match(/^【([^\s】]+)/);
          if (match) return match[1];
        }
        return null;
      })();
      const replyHintWithEstimate = sparkleEstimateProperty
        ? `【見積書の物件名固定】直近に送った見積書の物件「${sparkleEstimateProperty}」を使うこと。会話に出てくる他の物件名は絶対に使わない` + (replyHint ? "\n" + replyHint : "")
        : replyHint;

      const res = await fetch("/api/generate-reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: selectedConversation.id,
          message: targetMessage,
          state: effectiveState,
          customerName: selectedConversation.customerName,
          customerConditions: linkedCustomer?.conditions || memos[selectedConversation.id] || undefined,
          customerSummary: linkedCustomer?.ai_summary ?? undefined,
          replyHint: replyHintWithEstimate,
          hasViewed: selectedConversation.hasViewed ?? false,
          activeTaskTypes: (activeTasks[selectedConversation.id] ?? []).map(t => t.task_type),
          recentMessages: msgs.slice(-25).map((m) => ({ sender: m.sender, text: m.text || "", imageUrl: m.imageUrl || undefined, createdAt: m.rawCreatedAt || undefined, isAix: m.isAix || false })),
          ...(sparkleScreenshot ? { screenshotBase64: sparkleScreenshot.base64, screenshotMediaType: sparkleScreenshot.mediaType } : {}),
        }),
      });

      if (!res.ok || !res.body) throw new Error("生成失敗");
      // JSON応答（skipped / non-streaming）を先に処理する（closed_lost等でスキップされた場合）
      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const json = await res.json().catch(() => null) as { skipped?: boolean } | null;
        if (json?.skipped) return;
      }

      genBaseAtRef.current = latestCustomerAtOf(msgs); // 2026-10-20 すれ違い: この生成が見たお客様の最新の発言
      setReplyDraft("");
      setReplyQuality(null);
      setSuggestedAix(null);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let metaDone = false;
      let fullText = "";
      let qualityFromMeta: { is_applying_docs?: boolean } | undefined;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        if (!metaDone) {
          buffer += chunk;
          const nl = buffer.indexOf("\n");
          if (nl >= 0) {
            const meta = JSON.parse(buffer.slice(0, nl)) as { ok: boolean; error?: string; quality?: { is_applying_docs?: boolean }; suggested_aix?: { action: string; note: string } | null };
            if (!meta.ok) throw new Error(meta.error || "生成失敗");
            qualityFromMeta = meta.quality;
            if (meta.suggested_aix) setSuggestedAix(meta.suggested_aix);
            else setSuggestedAix(null);
            metaDone = true;
            fullText = buffer.slice(nl + 1);
            if (fullText) setReplyDraft(fullText);
          }
        } else {
          fullText += chunk;
          setReplyDraft(fullText);
        }
      }
      // <<<SUGGESTED_AIX:...>>> トレーラーを解析してUIに反映（スパークルモーダル経由でも同じ処理）
      const aixTrailerMatchSparkle = fullText.match(/<<<SUGGESTED_AIX:([\s\S]+?)>>>/);
      if (aixTrailerMatchSparkle) {
        try { setSuggestedAix(JSON.parse(aixTrailerMatchSparkle[1])); } catch { /* ignore parse error */ }
      }

      // <<<FINAL_CHECK:...>>> トレーラー（最終チェック結果）を解析（スパークル経由でも同じ処理）
      const checkTrailerMatchSparkle = fullText.match(/<<<FINAL_CHECK:([\s\S]+?)>>>/);
      if (checkTrailerMatchSparkle) {
        try { setCheckResult(JSON.parse(checkTrailerMatchSparkle[1]) as CheckResult); } catch { setCheckResult(null); }
      } else {
        setCheckResult(null);
      }

      // 内部タグ（STOP_REASON / SUGGESTED_AIX / FINAL_CHECK）は順序・有無を問わず全て除去してからテキストボックスへ
      const finalDraft = stripInternalTags(fullText);
      // 2026-10-20 竹内さん（設計知見 P1 d3fe3a9f）: お客様の文と同じ下書きは入力欄に残さない（draft-echo.ts）
      if (DRAFT_ECHO_GUARD && isCustomerEcho(finalDraft, customerTextsForEcho(msgs))) {
        aiDraftRef.current = "";
        setReplyDraft("");
        setCheckResult(null);
        setError("AI の下書きがお客様の文と同じになったため出しませんでした。もう一度作り直してください。");
        return;
      }
      aiDraftRef.current = finalDraft;
      if (draftNoEmoji) {
        setDraftOrigText(finalDraft);
        setReplyDraft(stripEmoji(finalDraft));
      } else {
        setReplyDraft(finalDraft);
      }
      // B-2: 品質判定（生成完了後の静的チェック）
      const sparkleHasPlaceholder = /\[[^\]]{1,20}\]/.test(finalDraft);
      const sparkleTooShort = finalDraft.length < 20;
      setReplyQuality({
        auto_ok: !sparkleHasPlaceholder && !sparkleTooShort && !qualityFromMeta?.is_applying_docs,
        is_applying_docs: qualityFromMeta?.is_applying_docs ?? false,
      });
      setDisplaySource("ai_draft");
      setShowSparkleModal(false);
      setSparkleKeywords([]);
      setSparkleKeywordInput("");
      setSparkleSelectedSituations([]);
      setSparkleAttitudes([]);
      setTimeout(() => { textareaRef.current?.focus(); }, 50);
    } catch (err) {
      console.error("sparkle generate error:", err);
    } finally {
      setSparkleGenerating(false);
    }
  };

  const starMessage = (msgId: string, staffText: string) => {
    if (starredMsgIds.has(msgId)) return; // 既にスター済みはスキップ

    // このスタッフメッセージより前の最後のお客様メッセージを探す
    const msgs = selectedConversation.messages;
    const msgIdx = msgs.findIndex((m) => m.id === msgId);
    const prevCustomerMsg = msgs
      .slice(0, msgIdx)
      .filter((m) => m.sender === "customer")
      .slice(-1)[0];

    if (!prevCustomerMsg) return;

    setStarredMsgIds((prev) => new Set([...prev, msgId]));

    // 失敗時に500ms待って1回リトライする fetch（☆の学習データ消失防止）
    // リトライも失敗した場合は楽観的更新（☆）をロールバックしてエラー表示する
    const fetchWithRetry = async (url: string, method: string, body: unknown) => {
      const doFetch = () =>
        fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      try {
        const res = await doFetch();
        if (!res.ok) throw new Error(`status ${res.status}`);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500));
        try {
          const retryRes = await doFetch();
          if (!retryRes.ok) throw new Error(`status ${retryRes.status}`);
        } catch {
          // UX改善②: 保存失敗時は☆をロールバック（付いたままだと保存済みと誤認する）
          setStarredMsgIds((prev) => { const next = new Set(prev); next.delete(msgId); return next; });
          setError("☆の保存に失敗しました。もう一度お試しください。");
        }
      }
    };

    const existingExampleId = savedExampleIdByMsgId.current.get(msgId);
    if (existingExampleId) {
      // 送信時に記録した example を PATCH → aiDraft が正しく保存されたまま☆を付ける
      // ※ 差分の自動ナレッジ化（auto-knowledge）は PATCH ハンドラのサーバー側 after() で実行される
      //   （旧実装のブラウザからの /api/auto-knowledge fetch は CRON_SECRET なしで常に401だったため廃止）
      void fetchWithRetry("/api/save-reply-example", "PATCH", { id: existingExampleId, is_starred: true });
    } else {
      // 記録がない場合（古いメッセージや別セッション）は従来通り POST
      // T03: aiDraftRef.current は現在のドラフト（別メッセージ用の可能性）を指すため渡さない。
      //      diff 学習は existingExampleId パス（送信時に保存済み）のみで有効化する。
      void fetchWithRetry("/api/save-reply-example", "POST", {
        conversationState: selectedConversation.status,
        conversationId: selectedConversation.id,
        customerMessage: prevCustomerMsg.text,
        sentReply: staffText,
        isStarred: true,
      });
    }
  };

  const openImagePicker = () => {
    fileInputRef.current?.click();
  };

  const onSelectImage = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []).slice(0, 10);
    if (files.length === 0) return;
    const oversized = files.find((file) => file.size > 10 * 1024 * 1024);
    if (oversized) {
      setError(`「${oversized.name}」は10MBを超えています。LINE送信できません。`);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    setSelectedImageFiles(files);
    const previews: string[] = new Array(files.length).fill("");
    let loaded = 0;
    files.forEach((file, i) => {
      const reader = new FileReader();
      reader.onload = () => {
        previews[i] = String(reader.result || "");
        loaded++;
        if (loaded === files.length) setSelectedImagePreviews([...previews]);
      };
      reader.readAsDataURL(file);
    });
  };

  const removeSelectedImage = (index?: number) => {
    if (index !== undefined) {
      setSelectedImageFiles((prev) => prev.filter((_, i) => i !== index));
      setSelectedImagePreviews((prev) => prev.filter((_, i) => i !== index));
    } else {
      setSelectedImageFiles([]);
      setSelectedImagePreviews([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const toggleFlagged = (id: string) => {
    setFlaggedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const startLongPress = (messageId: string, messageText: string, sender: string, e?: React.TouchEvent) => {
    longPressTimerRef.current = setTimeout(() => {
      const touch = e?.touches[0];
      setContextMenu({ messageId, x: touch?.clientX ?? 200, y: touch?.clientY ?? 300, text: messageText, sender });
    }, 500);
  };
  const cancelLongPress = () => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
  };

  // メモ・担当者をlocalStorageから読み込む（🔥はSupabaseが正なので読み込まない）
  useEffect(() => {
    try {
      const stored = localStorage.getItem("conv_memos");
      if (stored) setMemos(JSON.parse(stored));
    } catch {}
    try {
      const stored = localStorage.getItem("conv_assignees");
      if (stored) setAssignees(JSON.parse(stored));
    } catch {}
    try {
      const stored = localStorage.getItem("conv_read_at");
      if (stored) setManuallyReadAt(JSON.parse(stored));
    } catch {}
    try {
      const stored = localStorage.getItem("conv_manual_flags");
      if (stored) setManualFlagIds(new Set(JSON.parse(stored) as string[]));
    } catch {}
  }, []);

  const saveMemo = (convId: string, text: string) => {
    const next = { ...memos };
    if (text.trim()) next[convId] = text.trim();
    else delete next[convId];
    setMemos(next);
    try { localStorage.setItem("conv_memos", JSON.stringify(next)); } catch {}
    setMemoModalConvId(null);
  };

  const saveAssignee = (convId: string, name: string) => {
    const next = { ...assignees };
    if (name.trim()) next[convId] = name.trim();
    else delete next[convId];
    setAssignees(next);
    try { localStorage.setItem("conv_assignees", JSON.stringify(next)); } catch {}
    setAssigneeModalConvId(null);
  };

  const toggleFlaggedConv = (id: string) => {
    if (BRAIN_ATTENTION_UI) {
      // ブレインの要対応はブレインが決める。手で押すのは「手の要対応」を足す／外すだけ（DB の is_flagged も今まで通り合わせる）
      const isNowFlagged = !manualFlagIds.has(id);
      setManualFlagIds((prev) => {
        const next = new Set(prev);
        if (isNowFlagged) next.add(id); else next.delete(id);
        try { localStorage.setItem("conv_manual_flags", JSON.stringify([...next])); } catch {}
        return next;
      });
      setFlaggedConvIds((prev) => { const next = new Set(prev); if (isNowFlagged) next.add(id); else next.delete(id); return next; });
      supabase.from("conversations").update({ is_flagged: isNowFlagged }).eq("id", id).then(() => {});
      return;
    }
    setFlaggedConvIds((prev) => {
      const next = new Set(prev);
      const isNowFlagged = !prev.has(id);
      if (isNowFlagged) next.add(id); else next.delete(id);
      // Supabaseが唯一のソース（is_hotと同じ方式）
      supabase.from("conversations").update({ is_flagged: isNowFlagged }).eq("id", id).then(() => {});
      return next;
    });
  };

  const toggleHotConv = (id: string) => {
    setHotConvIds((prev) => {
      const next = new Set(prev);
      const isNowHot = !prev.has(id);
      if (isNowHot) next.add(id); else next.delete(id);
      // Supabaseが唯一のソース（localStorageは使わない）
      supabase.from("conversations").update({ is_hot: isNowHot }).eq("id", id).then(() => {});
      return next;
    });
  };


  const startConvLongPress = (id: string) => {
    convLongPressTimerRef.current = setTimeout(() => {
      setConvMenuConvId(id);
    }, 500);
  };
  const cancelConvLongPress = () => {
    if (convLongPressTimerRef.current) clearTimeout(convLongPressTimerRef.current);
  };

  const createLineTask = async (taskType: "property_check" | "property_send") => {
    const conv = conversations.find((c) => c.id === convMenuConvId);
    if (!conv) return;
    setConvMenuConvId(null);
    try {
      const res = await fetch("/api/line-tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: conv.id, task_type: taskType, customer_name: conv.customerName }),
      });
      const data = await res.json() as { ok: boolean; id?: string; created_at?: string };
      if (data.ok && data.id && data.created_at) {
        setActiveTasks((prev) => {
          const existing = prev[conv.id] ?? [];
          if (existing.some((x) => x.task_type === taskType)) return prev;
          return { ...prev, [conv.id]: [...existing, { id: data.id!, task_type: taskType, created_at: data.created_at!, customer_name: conv.customerName }] };
        });
      }
    } catch (err) {
      console.error("[createLineTask]", err);
      setError("⚠️ タスクの作成に失敗しました");
    }
  };

  const cancelLineTask = async (taskType: "property_check" | "property_send") => {
    const convId = convMenuConvId;
    if (!convId) return;
    const task = (activeTasks[convId] ?? []).find((t) => t.task_type === taskType);
    if (!task) return;
    setConvMenuConvId(null);
    try {
      await fetch("/api/line-tasks", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: task.id }),
      });
      setActiveTasks((prev) => {
        const filtered = (prev[convId] ?? []).filter((x) => x.id !== task.id);
        if (filtered.length === 0) { const next = { ...prev }; delete next[convId]; return next; }
        return { ...prev, [convId]: filtered };
      });
    } catch (err) {
      console.error("[cancelLineTask]", err);
      setError("⚠️ タスクの解除に失敗しました");
    }
  };

  const sendReply = () => {
    if (sendLongPressedRef.current) { sendLongPressedRef.current = false; return; }
    if (!selectedConversation.id) return;
    if (!replyDraft.trim() && selectedImageFiles.length === 0) return;
    // 未編集のAI下書きに残った block 指摘は executeSend の送信確認モーダルで提示する（二重確認はしない）
    void executeSend();
  };

  // opts.lastSender: 送信の直後に呼ぶ所は "staff" を渡す（画面のメッセージがまだ送信前のままでも、鍵が送信前の結果と同じにならないように）
  const fetchNextAction = async (convId: string, opts?: { lastSender?: string }) => {
    if (nextActionFetchingRef.current.has(convId)) return;
    // 2026-10-08 一本化: 同じ番の重ね呼び（会話を開いた直後の下書きの通知・送信の後の2か所 等）は前の結果を使い回す
    const turn = nextActionTurnRef.current && nextActionTurnRef.current.convId === convId ? nextActionTurnRef.current : null;
    const fetchKey = turn ? nextActionFetchKey({
      convId,
      latestCustomerTs: turn.custTs,
      lastSender: opts?.lastSender ?? turn.lastSender,
      lastAixAction: lastAixByConvRef.current.get(convId) ?? null,
      available: propertyAvailableByConvRef.current.get(convId) ?? null,
      status: turn.status,
    }) : null;
    const reused = reusableNextAction(nextActionCacheRef.current.get(convId), fetchKey, Date.now());
    if (reused) {
      setNextActionMap((prev) => ({ ...prev, [convId]: reused.entry }));
      setTemplateRecByConv((prev) => ({ ...prev, [convId]: reused.rec }));
      return;
    }
    nextActionFetchingRef.current.add(convId);
    try {
      const res = await fetch("/api/suggest-next-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversation_id: convId,
          last_aix_action: lastAixByConvRef.current.get(convId) ?? null,
          available: propertyAvailableByConvRef.current.get(convId) ?? null,
          // 表示中の会話と一致する場合のみ最新の顧客メッセージを渡す（別会話のメッセージ混入防止。空ならサーバー側がDBから補完）
          customer_message: convId === selectedConversation.id ? (latestCustomerMessage || "") : "",
        }),
      });
      const data = await res.json() as { action: string | null; reason: string; source?: string; params?: NextActionParams; recommended_template_id?: string | null; recommended_template_sequence?: Array<{ id: string; seq: number }> | null; sub_mode_stats?: Record<string, { rate: number; n: number }>; template_rec_by_action?: Record<string, TemplateRec> };
      // action が null でも reason が有意義な場合（内覧確定等）はバナー表示できるよう保持
      // CHAIN-1: recommended_template_id（このAIXの後に最頻のテンプレ）も保持 → TemplateModal の priorityTemplateIds に使用
      // CHAIN-2: recommended_template_sequence（A→Bと続けて送る定番の順番）も保持 → 1枚送信後の「次はこれ」誘導に使用
      // H2: sub_mode_stats（サブモード別採択率）も保持 → AixModal を開く際のサブモードデフォルト選択に使用
      const entry = (data.action || data.reason?.trim()) ? { action: data.action ?? null, reason: data.reason, source: data.source, params: data.params, recommendedTemplateId: data.recommended_template_id ?? null, recommendedTemplateSequence: data.recommended_template_sequence ?? null, sub_mode_stats: data.sub_mode_stats } : null;
      const rec = data.template_rec_by_action ?? {};
      setNextActionMap((prev) => ({ ...prev, [convId]: entry }));
      setTemplateRecByConv((prev) => ({ ...prev, [convId]: rec }));
      if (res.ok && fetchKey) nextActionCacheRef.current.set(convId, { key: fetchKey, at: Date.now(), value: { entry, rec } });
    } catch {
      setNextActionMap((prev) => ({ ...prev, [convId]: null }));
    } finally {
      nextActionFetchingRef.current.delete(convId);
    }
  };

  const refreshScheduledMsgs = async () => {
    if (!selectedId) return;
    const { data } = await supabase.from("scheduled_messages")
      .select("id, text, image_urls, scheduled_at")
      .eq("conversation_id", selectedId)
      .eq("status", "pending")
      .order("scheduled_at", { ascending: true });
    if (data) setScheduledMsgsList(data as { id: string; text: string | null; image_urls: string[]; scheduled_at: string }[]);
  };

  const cancelScheduledMsg = async (id: string) => {
    if (!window.confirm("送信予約を取り消しますか？")) return;
    setCancellingScheduleId(id);
    await supabase.from("scheduled_messages").update({ status: "cancelled" }).eq("id", id);
    setScheduledMsgsList((prev) => prev.filter((m) => m.id !== id));
    setCancellingScheduleId(null);
  };

  const openScheduledMsgEdit = (msg: { id: string; text: string | null; scheduled_at: string }) => {
    const pad = (n: number) => String(n).padStart(2, "0");
    const jst = new Date(new Date(msg.scheduled_at).getTime() + 9 * 60 * 60 * 1000);
    const jstStr = `${jst.getUTCFullYear()}-${pad(jst.getUTCMonth() + 1)}-${pad(jst.getUTCDate())}T${pad(jst.getUTCHours())}:${pad(jst.getUTCMinutes())}`;
    setEditSchedText(msg.text ?? "");
    setEditSchedAt(jstStr);
    setEditingScheduledMsgId(msg.id);
  };

  const saveScheduledMsgEdit = async () => {
    if (!editingScheduledMsgId || savingScheduledEdit) return;
    setSavingScheduledEdit(true);
    const utcDate = new Date(editSchedAt + ":00+09:00");
    await supabase.from("scheduled_messages")
      .update({ text: editSchedText.trim() || null, scheduled_at: utcDate.toISOString() })
      .eq("id", editingScheduledMsgId);
    setScheduledMsgsList((prev) => prev
      .map((m) => m.id === editingScheduledMsgId
        ? { ...m, text: editSchedText.trim() || null, scheduled_at: utcDate.toISOString() }
        : m)
      .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime())
    );
    setEditingScheduledMsgId(null);
    setSavingScheduledEdit(false);
  };

  const openScheduleModal = () => {
    if (!selectedConversation.id) return;
    if (!replyDraft.trim() && selectedImageFiles.length === 0) return;
    const pad = (n: number) => String(n).padStart(2, "0");
    const lastAt = scheduledMsgsList.at(-1)?.scheduled_at;
    let baseTime: Date;
    if (lastAt) {
      const normalized = lastAt.replace(" ", "T").replace(/\+00$/, "+00:00");
      baseTime = new Date(Math.max(new Date(normalized).getTime() + 60 * 1000, Date.now() + 60 * 1000));
    } else {
      baseTime = new Date(Date.now() + 60 * 60 * 1000);
    }
    const d = new Date(baseTime.getTime() + 9 * 60 * 60 * 1000);
    const defaultDt = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
    setScheduleDateTime(defaultDt);
    setShowScheduleModal(true);
  };

  const executeScheduleSend = async () => {
    if (!selectedConversation.id || !scheduleDateTime) return;
    const leftover = detectPlaceholders(replyDraft);
    if (leftover.length > 0) {
      setShowScheduleModal(false);
      setError(`未置換のプレースホルダーがあります: ${leftover.join(" ")}`);
      return;
    }
    // 2026-09-20: 予約送信も同じ関門（生成失敗の表示・社内向けの文を予約してしまうと後で止められない）
    if (replyDraft.trim() && draftToSendableText(replyDraft) === null) {
      setShowScheduleModal(false);
      setError("この文はお客様への返信ではありません（生成失敗の表示・社内向けの文）。書き直してから予約してください。");
      return;
    }
    // 2026-10-20 すれ違い（P1 54ec8c71）: 予約も、文を作った後にお客様の新しい発言が届いていたら先に知らせる
    if (STALE_REPLY_GUARD && replyDraft.trim() && !allowStaleRef.current) {
      const newer = newerCustomerMessageSince(selectedConversation.messages, composerBaseAtRef.current, { skipTrivialAck: STALE_ACK_EXEMPT });
      if (newer) {
        setShowScheduleModal(false);
        setStaleSend({ newerText: newer.text, newerAt: newer.at, mode: "schedule" });
        return;
      }
    }
    allowStaleRef.current = false;
    setScheduleSaving(true);
    try {
      const textToSend = replyDraft.trim();
      // 画像をアップロードしてURLを取得
      const imageUrls: string[] = [];
      for (let i = 0; i < selectedImageFiles.length; i++) {
        const file = selectedImageFiles[i];
        const ext = file.name.split(".").pop() || "jpg";
        const path = `messages/${selectedConversation.id}/sched_${Date.now()}_${i}.${ext}`;
        const { error: uploadError } = await supabase.storage.from("property-images").upload(path, file, { upsert: true });
        if (uploadError) throw new Error(`画像アップロード失敗: ${uploadError.message}`);
        const { data } = supabase.storage.from("property-images").getPublicUrl(path);
        imageUrls.push(data.publicUrl);
      }
      // JSTのdatetime-local → UTC に変換（秒以降を除去してから +09:00 を付与）
      const cleanDt = scheduleDateTime.substring(0, 16); // "YYYY-MM-DDTHH:mm"
      const scheduledAt = new Date(`${cleanDt}:00+09:00`).toISOString();
      const { error: insertErr } = await supabase.from("scheduled_messages").insert({
        conversation_id: selectedConversation.id,
        line_user_id: selectedConversation.lineUserId,
        account: selectedConversation.account,
        text: textToSend || null,
        image_urls: imageUrls,
        scheduled_at: scheduledAt,
      });
      if (insertErr) throw insertErr;
      // 学習データ保存（予約送信もexecuteSendと同様に記録・fire-and-forget）
      if (textToSend) {
        const lastCustomerMsg = replyTargetCustomerMsgRef.current || latestCustomerMessage;
        const isAixTemplateScheduled = isAixTemplateDraftRef.current;
        isAixTemplateDraftRef.current = false;
        fetch("/api/save-reply-example", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversationId: selectedConversation.id,
            customerMessage: lastCustomerMsg || "（初回連絡）",
            sentReply: textToSend,
            aiDraft: aiDraftRef.current || undefined,
            conversationState: selectedConversation.status,
            isScheduled: true,
            tpoDebug: checkResult?.tpo_debug ?? null,
            // MED-05修正: 予約送信もtemplate_id を記録（通常送信と対称化）
            ...(selectedTemplateIdRef.current ? { template_id: selectedTemplateIdRef.current } : {}),
            // 🚫 AIXカテゴリのテンプレートは通常返信学習に混入させない
            ...(isAixTemplateScheduled ? { entry_source: "aix_action" } : {}),
          }),
        }).catch(() => {});
        // 予約送信後もtemplate_idをクリア（通常送信の line:3341 と対称化）
        selectedTemplateIdRef.current = "";
      }
      // 予約リストを即更新（DB再取得せずローカルに追加）
      const { data: inserted } = await supabase.from("scheduled_messages")
        .select("id, text, image_urls, scheduled_at")
        .eq("conversation_id", selectedConversation.id)
        .eq("status", "pending")
        .order("scheduled_at", { ascending: true });
      setScheduledMsgsList((inserted ?? []) as { id: string; text: string | null; image_urls: string[]; scheduled_at: string }[]);
      // ドラフトをクリア
      const savedText = replyDraft.trim();
      const savedImageCount = selectedImageFiles.length;
      const [datePart, timePart] = scheduleDateTime.split("T");
      const [, month, day] = datePart.split("-");
      setReplyDraft("");
      delete shownDraftCacheRef.current[selectedConversation.id]; // 予約送信済みドラフトのキャッシュ破棄
      setSelectedImageFiles([]);
      setSelectedImagePreviews([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setShowScheduleModal(false);
      setScheduleSuccessInfo({ month: String(parseInt(month)), day: String(parseInt(day)), time: timePart, imageCount: savedImageCount, text: savedText });
      setTimeout(() => setScheduleSuccessInfo(null), 3500);
    } catch (err) {
      setError(`予約失敗: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setScheduleSaving(false);
    }
  };

  // G-13: 送信確認ダイアログのキャンセル（キャンセルボタン・背景タップ共通）
  // AI下書きの送信を取りやめた場合は学習ログに記録（fire-and-forget）
  const cancelSendConfirm = () => {
    // 高1同種修正: 旧camelCase形式は unknown action で全件破棄されていたため snake_case + action:"log" に統一
    if (draftIsAi && replyDraft && selectedConversation?.id) {
      fetch("/api/learn-action-patterns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "log",
          conversation_status: selectedConversation.status,
          action_type: aixModalType || "unknown",
          source: "send_cancelled",
          customer_msg_summary: summarizeForLearning(replyTargetCustomerMsgRef.current || latestCustomerMessage || ""),
          conversation_id: selectedConversation.id,
        }),
      }).catch(() => {});
    }
    setShowSendConfirm(false);
    // 最終チェック起因でモーダルを開いていた場合はスキップフラグ・指摘表示をリセット
    setCheckModalIssues(null);
    finalCheckSkipRef.current = false;
  };

  // 2026-10-23 送信の二重防止の見直し: 入力欄の文・画像が印の中身と変わったら印を捨てる。
  //   （届いたか分からない送信の後に入力欄を空にし、後で同じ文「了解です」をわざと送る時、古い印が残ると
  //    LINE が「もう届いている」として送らない＝新しい送信が消える。押し直しは中身が同じなので印は残る）
  useEffect(() => {
    const cur = textSendIdRef.current;
    if (cur && cur.key !== `${selectedId}\u0001${replyDraft.trim()}`) textSendIdRef.current = null;
    const keep = new Set(selectedImageFiles.map((f) => `${selectedId}\u0001${f.name}:${f.size}:${f.lastModified}`));
    for (const k of [...imageSendRef.current.keys()]) if (!keep.has(k)) imageSendRef.current.delete(k);
  }, [selectedId, replyDraft, selectedImageFiles]);

  const executeSend = async () => {
    if (sending) return; // 二重送信防止（再入ガード）
    setShowSendConfirm(false);
    if (!selectedConversation.id) return;
    if (!replyDraft.trim() && selectedImageFiles.length === 0) return;
    // 未置換プレースホルダーの送信ブロック（[日付]等がそのまま顧客に届くのを防ぐ）
    if (replyDraft.trim()) {
      const leftover = detectPlaceholders(replyDraft);
      if (leftover.length > 0) {
        setError(`未置換のプレースホルダーがあります: ${leftover.join(" ")}。実際の内容に書き換えてから送信してください。`);
        return;
      }
      // 2026-09-20 竹内「他にも文生成の問題起きないか徹底的にテスト」:
      //   「（AI返信の生成に失敗しました。再生成をお試しください）」が実際にお客様へ送られていた（messages に2通）。
      //   プレースホルダと同じ**決定論**の関門（AI の再チェックではないので「スタッフが編集した文は再チェックしない」と矛盾しない）。
      if (draftToSendableText(replyDraft) === null) {
        setError("この文はお客様への返信ではありません（生成失敗の表示・社内向けの文）。書き直してから送信してください。");
        return;
      }
    }
    // 2026-10-20 竹内さん（設計知見 P1 54ec8c71「返信を送る前にお客様から新しい LINE が来たら、その新しい発言に返信する」）:
    //   入力欄の文を作り始めた後にお客様の新しい発言が届いていたら、送る前に知らせる（作り直す／このまま送る／やめる）。
    //   判定は時刻だけ（stale-reply.ts）。何に答えるかの作り直しはブレイン＋下書き（generateReply）
    if (STALE_REPLY_GUARD && replyDraft.trim() && !allowStaleRef.current) {
      const newer = newerCustomerMessageSince(selectedConversation.messages, composerBaseAtRef.current, { skipTrivialAck: STALE_ACK_EXEMPT });
      if (newer) {
        setStaleSend({ newerText: newer.text, newerAt: newer.at, mode: "send" });
        return;
      }
    }
    // ── 最終チェック（前頭前野モデル・3重チェック）──
    // チェックはAIが文を作った時（生成時）だけ行う（ハルシネーション防止）。
    // スタッフが編集・手入力した文はスタッフの判断が正解なので、送信時に再チェックしない。
    // 未編集のAI下書き（生成時チェックとハッシュ一致）に block 指摘が残っていれば、送信確認モーダルで提示する。
    if (replyDraft.trim() && !finalCheckSkipRef.current) {
      if (finalCheckBusyRef.current) return; // 連打ガード
      finalCheckBusyRef.current = true;
      let isUneditedAiDraft = false;
      try {
        isUneditedAiDraft = !!checkResult && checkResult.checked_text_hash === await sha1Hex(replyDraft.trim());
      } catch {
        isUneditedAiDraft = false;
      } finally {
        finalCheckBusyRef.current = false;
      }
      const blockIssues = isUneditedAiDraft ? (checkResult?.issues.filter((i) => i.severity === "block") ?? []) : [];
      if (blockIssues.length > 0) {
        setCheckModalIssues(blockIssues);
        finalCheckSkipRef.current = true; // モーダルの「送信する」では再チェックせず送信を続行する
        setShowSendConfirm(true);
        return;
      }
    }
    finalCheckSkipRef.current = false;
    setCheckModalIssues(null);
    // 会話切替の競合を防ぐため、関数開始時点の convId をキャプチャして非同期全体で使う
    const convId = selectedConversation.id;
    // 2通目設定をキャプチャ（非同期処理中に変わらないよう先に取得）
    const secondMsgCapture = pendingSecondMsgRef.current;
    pendingSecondMsgRef.current = null;
    // UX改善③: LINE送信が成功した後のDB保存で例外が起きた場合のエラーメッセージ切替用
    let lineDelivered = false;

    try {
      setSending(true);
      setError("");
      setSendRetryable(false);
      setSendNotice("");

      const now = new Date();
      const textToSend = replyDraft.trim();

      // 2026-10-23 送信の二重防止: 文・画像ごとの印（前の送信が「届いたか分からない」まま同じ中身なら同じ印）
      const textKey = `${convId}\u0001${textToSend}`;
      if (textToSend && textSendIdRef.current?.key !== textKey) textSendIdRef.current = { key: textKey, id: newSendId() };
      const textSendId = textToSend ? textSendIdRef.current?.id ?? null : null;
      const imageKeys = selectedImageFiles.map((f) => `${convId}\u0001${f.name}:${f.size}:${f.lastModified}`);
      for (const k of imageKeys) if (!imageSendRef.current.has(k)) imageSendRef.current.set(k, { id: newSendId(), url: null });
      // 送る: 30秒で返事が無ければ、同じ印でもう一度（届いていれば LINE は送らずに届いた通の id を返す＝届いたかの確かめ）
      let confirmedAfterTimeout = false;
      const postSendLine = async (body: Record<string, unknown>): Promise<Response> => {
        const once = (ms: number) => fetch("/api/send-line-message", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(ms),
        });
        try {
          return await once(30_000);
        } catch (e) {
          if (!body.send_id || !isUncertainFetchError(e)) throw e;
          let r: Response;
          try {
            r = await once(25_000);
          } catch {
            throw new UncertainSendError();
          }
          // 確かめが失敗（お客様の新しい発言で止まった・サーバーの 5xx 等）→ 前の送信が届いたかは分からないまま
          //   （「未送信」と出すと、届いていた時に別の文で送り直して二重になる。印は残すので「もう一度送る」は安全）
          if (!r.ok) throw new UncertainSendError();
          confirmedAfterTimeout = true;
          return r;
        }
      };

      // 全画像をアップロード（indexつきでパス衝突を防ぐ）
      const imageUrls: string[] = [];
      for (let i = 0; i < selectedImageFiles.length; i++) {
        const file = selectedImageFiles[i];
        const prevUp = imageSendRef.current.get(imageKeys[i]);
        if (prevUp?.url) { imageUrls.push(prevUp.url); continue; } // 押し直し: 上げ直さない（同じ URL・同じ印）
        const ext = file.name.split(".").pop() || "jpg";
        const path = `messages/${selectedConversation.id}/${Date.now()}_${i}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from("property-images")
          .upload(path, file, { upsert: false });
        if (uploadError) throw new Error(`画像アップロード失敗: ${uploadError.message}`);
        const { data } = supabase.storage.from("property-images").getPublicUrl(path);
        imageUrls.push(data.publicUrl);
        if (prevUp) prevUp.url = data.publicUrl;
      }

      // === UX改善③: LINEに先に送信し、成功した分だけDBに記録する ===
      // （旧実装は先にDB insertしていたため、LINE送信失敗時も「送信済み」として履歴・学習データに残っていた）
      const imageSentFlags: boolean[] = imageUrls.map(() => false);
      let firstImageLineMsgId: string | null = null;
      let textSent = false;
      let textLineMsgId: string | null = null;
      let lineErrorMsg = "";
      let lineErrorCode: string | null = null; // "monthly_limit" | "invalid_token" | "unknown"
      // 2026-10-20 すれ違い（P1 54ec8c71）: 文がある送信は「文の土台」を渡し、サーバーが DB で新しいお客様の発言を見る（画面の一覧が遅れていても止まる）
      const staleFields = textToSend && STALE_REPLY_GUARD
        ? { reply_based_on_customer_at: composerBaseAtRef.current, allow_stale: allowStaleRef.current }
        : {};
      allowStaleRef.current = false; // 「このまま送る」は1回だけ
      let staleBlockedAt: string | null = null;
      try {
        // 画像→テキストの順（LINEの表示順に合わせる）
        for (let i = 0; i < imageUrls.length; i++) {
          // 2026-09-20 竹内「どの物件をオススメしたのか分かるように」:
          //   conversation_id を渡さないとサーバ側の物件読み取り・記録が動かない（会話が分からないため）
          const lineRes = await postSendLine({
            line_user_id: selectedConversation.lineUserId, image_url: imageUrls[i],
            account: selectedConversation.account, conversation_id: convId, origin: "manual", ...staleFields,
            send_id: imageSendRef.current.get(imageKeys[i])?.id,
          });
          if (!lineRes.ok) {
            const lineErr = await lineRes.json().catch(() => ({ error: `HTTP ${lineRes.status}` })) as { error?: string; errorCode?: string; newerAt?: string };
            if (lineErr.errorCode === STALE_REPLY_ERROR_CODE) { staleBlockedAt = lineErr.newerAt ?? ""; break; }
            lineErrorMsg = `⚠️ LINE画像送信失敗: ${lineErr.error || lineRes.statusText}`;
            if (lineErr.errorCode) lineErrorCode = lineErr.errorCode;
          } else {
            imageSentFlags[i] = true;
            imageSendRef.current.delete(imageKeys[i]); // 届いた → 印を消す
            if (!firstImageLineMsgId) {
              // 引用リプライ検出用: 複数画像は1つのDB行にまとまるため、先頭画像のidを代表として記録する
              const imgJson = await lineRes.json().catch(() => null) as { sentMessageIds?: string[] } | null;
              firstImageLineMsgId = imgJson?.sentMessageIds?.[0] ?? null;
            }
          }
        }
        if (textToSend && staleBlockedAt === null) {
          // 送信時の記録（sent_facts・2026-09-14）: 何を送った・約束したかを送った時に1回だけ記録する
          const lineRes = await postSendLine({ line_user_id: selectedConversation.lineUserId, message: textToSend, account: selectedConversation.account, conversation_id: convId, origin: "manual", ...staleFields, send_id: textSendId });
          if (!lineRes.ok) {
            const lineErr = await lineRes.json().catch(() => ({ error: `HTTP ${lineRes.status}` })) as { error?: string; errorCode?: string; newerAt?: string };
            if (lineErr.errorCode === STALE_REPLY_ERROR_CODE) staleBlockedAt = lineErr.newerAt ?? "";
            else {
              lineErrorMsg = `⚠️ LINE送信失敗: ${lineErr.error || lineRes.statusText}`;
              if (lineErr.errorCode) lineErrorCode = lineErr.errorCode;
            }
          } else {
            textSent = true;
            if (textSendIdRef.current?.key === textKey) textSendIdRef.current = null; // 届いた → 印を消す
            const txtJson = await lineRes.json().catch(() => null) as { sentMessageIds?: string[] } | null;
            textLineMsgId = txtJson?.sentMessageIds?.[0] ?? null;
          }
        }
      } catch (lineEx) {
        console.error("LINE send error:", lineEx);
        if (lineEx instanceof UncertainSendError) {
          // 2026-10-23: 返事が来ず、同じ印での確かめも返事が無い → 届いたか分からない（「未送信」とは言わない）
          //   入力欄の印は入力欄の文・画像が変わるまで残る（時間では捨てない・LINE は24時間同じ鍵を覚える）→ 安全な押し直し方を添える
          lineErrorMsg = "⚠️ 送信の返事が来ませんでした（サーバーが混んでいます）。LINE に届いているか分かりません。LINE の画面で確かめてから「もう一度送る」を押してください（入力欄の文・画像を変えずに押せば二重には届きません。画面を開き直した後や文を変えた後は二重に届くことがあります）";
          lineErrorCode = "uncertain";
        } else {
          lineErrorMsg = `⚠️ LINE送信エラー: ${lineEx instanceof Error ? lineEx.message : "通信エラー"}`;
          if (isUncertainFetchError(lineEx)) lineErrorCode = "uncertain";
        }
      }
      if (confirmedAfterTimeout && !lineErrorMsg) setSendNotice("返事が遅れましたが、LINE には1回だけ届いています（二重には送っていません）");
      // 2026-10-20 すれ違い: サーバーが「文を作った後にお客様の新しい発言」を見て止めた → 何も送っていなければ確かめの画面を出す（入力欄・画像はそのまま）
      if (staleBlockedAt !== null && !textSent && !imageSentFlags.some(Boolean)) {
        const newer = newerCustomerMessageSince(selectedConversation.messages, composerBaseAtRef.current, { skipTrivialAck: STALE_ACK_EXEMPT });
        setStaleSend({ newerText: newer?.text ?? "", newerAt: newer?.at ?? staleBlockedAt, mode: "send" });
        pendingSecondMsgRef.current = secondMsgCapture;
        return;
      }
      if (staleBlockedAt !== null && !lineErrorMsg) lineErrorMsg = "⚠️ お客様から新しい LINE が届いたため、文は送っていません（画像だけ送りました）";

      const sentImageUrls = imageUrls.filter((_, i) => imageSentFlags[i]);
      const anyImageSent = sentImageUrls.length > 0;
      if (lineErrorMsg) {
        if (lineErrorCode === "monthly_limit") {
          // 月間上限は再試行しても解決しない → 専用メッセージ（エラーバナー側で再試行ボタンを非表示にする判定に使う文言）
          setError("⚠️ LINEの送信上限を超えました。未送信の内容は入力欄に残っています。今月の送信上限（200通）に達したため、プランをアップグレードするか翌月までお待ちください。");
        } else if (lineErrorCode === "uncertain") {
          setError(`${lineErrorMsg}。送る内容は入力欄に残っています。`);
          setSendRetryable(true);
        } else {
          setError(`${lineErrorMsg}。未送信の内容は入力欄に残っています。`);
        }
      }

      // 全て送信失敗 → DBに記録せず終了（下書き・画像・2通目設定を残して再送できるようにする）
      if (!textSent && !anyImageSent) {
        pendingSecondMsgRef.current = secondMsgCapture;
        return;
      }
      lineDelivered = true;

      // AIドラフトのSUGGESTED_AIXトレーラーを退避（直後の setSuggestedAix(null) で破棄されるため）
      // draftIsAi ガード: スタッフが📌メモを実際に見た状態（AIドラフト送信）のときのみ消費する
      const consumedAix = (textSent && draftIsAi && suggestedAix?.action) ? suggestedAix : null;
      // 2026-09-12 段1（明確なバグ修正）: action はキー（property_check_result 等）なので日本語ラベル /物件確認/ には一度も当たっていなかった
      const trailerSaysPropertyCheck = !!(consumedAix && (consumedAix.action === "property_check_result" || consumedAix.action === "acknowledge_check"));

      // 送信に成功した分だけ入力欄をクリア（失敗した分は残して再送できるようにする）
      // FIX #11: suggestedAix は送信後も30秒以上持続させる（スタッフへの指示を送信後も表示）
      // → 会話切替・新ドラフトロード・再生成・✕クリアのいずれかで自動クリアされる
      if (textSent || !textToSend) {
        setReplyDraft("");
        delete shownDraftCacheRef.current[selectedConversation.id]; // 送信済みドラフトのキャッシュ破棄
        setReplyQuality(null); // B-2: 送信後は品質判定をリセット
        setCheckResult(null); // 最終チェック結果も送信済みテキストに紐づくためリセット
        setCheckModalIssues(null);
        // setSuggestedAix(null) は意図的に省略: ドラフト送信後も📌指示を持続表示する
      }
      if (imageUrls.length > 0) {
        if (sentImageUrls.length === imageUrls.length) {
          removeSelectedImage();
        } else {
          setSelectedImageFiles((prev) => prev.filter((_, i) => !imageSentFlags[i]));
          setSelectedImagePreviews((prev) => prev.filter((_, i) => !imageSentFlags[i]));
          if (fileInputRef.current) fileInputRef.current.value = "";
        }
      }

      const newMessages: Message[] = [];

      // 画像が先・テキストが後（LINEの表示順に合わせる）
      // 画像は複数でも1メッセージ行にまとめて保存（JSON配列）
      if (anyImageSent) {
        const imageUrlData = sentImageUrls.length === 1 ? sentImageUrls[0] : JSON.stringify(sentImageUrls);
        // 引用リプライ検出用: LINE送信で確定した message id をそのままinsert（書き戻し不要）
        //   2026-10-23: 同じ印の押し直しで「もう届いていた通の id」が返った時は、もう入っている行を使う（二重の行にしない）
        const imgIns = await insertStaffMessageOnce({
          conversation_id: convId,
          sender: "staff",
          text: "[画像]",
          image_url: imageUrlData,
          created_at: now.toISOString(),
        }, firstImageLineMsgId);
        if (imgIns.error) throw imgIns.error;
        const imgRow = imgIns.id ? [{ id: imgIns.id }] : null;
        newMessages.push({
          id: String(imgRow?.[0]?.id || crypto.randomUUID()),
          sender: "staff",
          text: "[画像]",
          imageUrl: imageUrlData,
          time: formatTime(now.toISOString()),
          rawCreatedAt: now.toISOString(),
        });
      }

      // テキストメッセージを保存（画像の1秒後のタイムスタンプで後ろに表示）
      if (textSent && textToSend) {
        const textNow = anyImageSent ? new Date(now.getTime() + 1000) : now;
        const textIns = await insertStaffMessageOnce({
          conversation_id: convId,
          sender: "staff",
          text: textToSend,
          created_at: textNow.toISOString(),
        }, textLineMsgId);
        if (textIns.error) throw textIns.error;
        const textRow = textIns.id ? [{ id: textIns.id }] : null;
        newMessages.push({
          id: String(textRow?.[0]?.id || crypto.randomUUID()),
          sender: "staff",
          text: textToSend,
          time: formatTime(textNow.toISOString()),
          rawCreatedAt: textNow.toISOString(),
        });
      }

      // brain_decision_logs: 手動・AI下書き送信後の Brain判断 outcome を記録（fire-and-forget）
      if (textSent && textToSend) {
        const _brainCid = convId;
        const _brainDraftIsAi = draftIsAi;
        const _brainOrigDraft = aiDraftRef.current ?? "";
        const _brainSentText = textToSend;
        void (async () => {
          try {
            const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
            const { data: brainLog } = await supabase
              .from("brain_decision_logs")
              .select("id")
              .eq("conversation_id", _brainCid)
              .is("outcome", null)
              .gt("created_at", cutoff)
              .order("created_at", { ascending: false })
              .limit(1)
              .maybeSingle();
            if (!brainLog) return;
            // 2026-09-27: 下書きの控えが空の時に draft_followed と書いていた（旧）→ 書かない（cron が事実から決める）。手打ちは manual（旧 ignored）
            const outcome = immediateTextOutcome({ draftIsAi: _brainDraftIsAi, originalDraft: _brainOrigDraft, sentText: _brainSentText });
            if (!outcome) return;
            await supabase
              .from("brain_decision_logs")
              .update({ outcome, outcome_recorded_at: new Date().toISOString() })
              .eq("id", brainLog.id);
            if (staffReasonTapOn() && shouldAskStaffReason({ outcome, originalDraft: _brainOrigDraft })) setStaffReasonAsk({ logId: String(brainLog.id), cid: _brainCid });
          } catch (e) {
            console.warn("[executeSend] brain_decision_logs outcome update failed:", e);
          }
        })();
      }

      const lastText = (textSent && textToSend) ? textToSend : "[画像]";

      // ステータス自動制御
      const isFirstStaffReply = !selectedConversation.messages.some((m) => m.sender === "staff");
      const currentStatus = STATUS_ALIAS[selectedConversation.status] ?? selectedConversation.status;
      const isSendingImages = anyImageSent;
      // B6(Fable5): suggested_aix_meta も同時にクリア — スタッフが送信した時点で返信前の「次アクション」提案は
      // 陳腐化する。消さないと顧客の次メッセージまで古い指示が表示され続ける
      // （注: brain-sweep は last_sender 無条件で meta IS NULL の会話を再分析するが、
      //   brain-core 側の viewing_invite ガードが「顧客の反応待ち」中は null を返すため安全）
      const convUpdate: Record<string, unknown> = { last_message: lastText, last_sender: "staff", updated_at: now.toISOString(), ai_draft: null, suggested_aix_meta: null };
      if (isFirstStaffReply && (!selectedConversation.status || currentStatus === "hearing")) convUpdate.status = "hearing";
      // 画像送信時 & 初回対応中 → 物件提案中に自動昇格
      if (isSendingImages && currentStatus === "hearing") convUpdate.status = "proposing";
      const newStatus = convUpdate.status as string | undefined;

      await supabase
        .from("conversations")
        .update(convUpdate)
        .eq("id", convId);

      // H2: スタッフ返信起因の自動ステータス変更を stage_history に記録（fire-and-forget）
      if (newStatus && newStatus !== currentStatus) {
        void supabase.from("conversation_stage_history").insert({
          conversation_id: convId,
          from_status: selectedConversation.status ?? null,
          to_status: newStatus,
          trigger: "staff_reply",
        }).then(() => {}, () => {}); // then が無いと送信されない（上の手動記録と同じ）
      }

      setConversations((prev) =>
        prev
          .map((conversation) => {
            if (conversation.id !== convId) return conversation;
            // リアルタイムが既に追加済みの場合の重複防止（同じIDのメッセージを2回追加しない）
            const existingIds = new Set(conversation.messages.map((m) => m.id));
            const dedupedNew = newMessages.filter((m) => !existingIds.has(m.id));
            return {
              ...conversation,
              lastMessage: lastText,
              lastSender: "staff",
              ...(newStatus ? { status: newStatus } : {}),
              updatedAt: now.toISOString(),
              messages: [...conversation.messages, ...dedupedNew],
            };
          })
          .sort((a, b) => {
            const aTime = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
            const bTime = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
            return bTime - aTime;
          })
      );

      // 要対応フラグはユーザーが明示的にトグルするまで維持する（自動クリア禁止）
      // G-14: AI提案バナーを無視して手動送信した場合をログ記録（fire-and-forget）
      // 高1: APIが期待する snake_case + action:"log" 形式で送る（旧camelCase形式は unknown action で全件破棄されていた）
      {
        const bypassedAction = nextActionMap[selectedConversation.id]?.action;
        if (bypassedAction) {
          const _bypMsg = replyTargetCustomerMsgRef.current || latestCustomerMessage || "";
          fetch("/api/learn-action-patterns", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "log",
              conversation_status: newStatus ?? currentStatus,
              action_type: bypassedAction,
              source: "suggestion_bypassed",
              suggestion_source: nextActionMap[selectedConversation.id]?.source ?? null,
              customer_msg_summary: summarizeForLearning(_bypMsg),
              predicted_action: bypassedAction,
              previous_action_type: lastAixByConvRef.current.get(selectedConversation.id) ?? null,
              conversation_id: selectedConversation.id,
            }),
          }).catch(() => {});
        }
      }
      // 返信後はAI次アクション提案をリセット（状況が変わったため）
      setNextActionMap((prev) => { const n = { ...prev }; delete n[selectedConversation.id]; return n; });
      setDismissedNextActionIds((prev) => { const n = new Set(prev); n.delete(selectedConversation.id); return n; });
      // 同一会話を開いたままだと useEffect([selectedId]) が再実行されないため即再フェッチ（sendMessageText と同パターン）
      nextActionFetchingRef.current.delete(selectedConversation.id);
      void fetchNextAction(selectedConversation.id, { lastSender: "staff" });

      // 旧: スタッフの送信文に「初期費用」等があれば【追客】初期費用テンプレート（見積書を送る）バナーを出していた → 2026-09-12 廃止。
      //   竹内（じゅにあ事例）「見積書はお客さんから物件が送られてからセットされる形」。「お送り頂き次第…初期費用の御見積書とあわせてご連絡」
      //   のような受け口の返信でも見積書が誘導されていた。見積書の要否はお客様の発言を見てブレインが判断する（AIX要対応）

      // 2通目自動送信スケジュール（extrasClearと分離した専用refで管理・テキスト送信成功時のみ）
      if (textSent && secondMsgCapture) {
        const customerName = preferredCustomerName;
        const secondText = secondMsgCapture.type === "内覧誘導"
          // 2026-10-20 確かめる人: 名前が無い時に「さんお気に召されましたら」と崩れていた → sanOf（呼べる名前が無ければ名前なしで書く・絵文字は「🎀さん」）
          ? `${sanOf(customerName)}ご都合よろしいお日にちにご案内させて頂きます😊！！`
          : `${sanOf(customerName)}お気に召されましたらお申込みしお部屋抑えさせて頂きます！！\nお手隙の際にご査収ください😌！！`;
        // G-08: 2通目学習用にこの時点の顧客メッセージ・状態をキャプチャ（timer発火時にはrefがクリア済みのため）
        const secondLearnMsg = replyTargetCustomerMsgRef.current || latestCustomerMessage || "";
        const secondLearnState = (newStatus ?? selectedConversation.status);
        if (secondMsgTimerRef.current) clearTimeout(secondMsgTimerRef.current);
        secondMsgTimerRef.current = setTimeout(() => {
          secondMsgTimerRef.current = null;
          sendMessageText(secondText, undefined, undefined, { customerMessage: secondLearnMsg, conversationState: secondLearnState });
        }, secondMsgCapture.delay * 1000);
      }

      // 画像送信時: 物件送った自動記録（fire-and-forget）
      if (isSendingImages) {
        const pcId = linkedCustomerMap[selectedConversation.id]?.id;
        if (pcId) {
          fetch("/api/property-customers", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: pcId, last_property_sent_at: now.toISOString() }),
          }).catch(() => {});
        }
      }

      // 学習データ保存（テキスト送信がLINEに成功した時のみ・バックグラウンド）
      // UX改善③: LINE送信失敗時は学習データに記録しない（誤った「送信済み」学習の防止）
      if (textSent && textToSend) {
        // AI生成時はgenerate時点の顧客メッセージを使う（その後に新メッセージが届いても正しい対応先を記録）
        const lastCustomerMsg = replyTargetCustomerMsgRef.current || latestCustomerMessage;
        const capturedAiDraft = aiDraftRef.current || undefined;
        // 顧客メッセージがない場合（初回・プロアクティブ送信）も「（初回連絡）」として保存
        const customerMsgToSave = lastCustomerMsg || "（初回連絡）";
        // 直前のスタッフ返信をembeddingコンテキストとして保存（類似検索の精度向上）
        const prevStaffMsgForEmbed = selectedConversation.messages
          .filter(m => m.sender === "staff" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
          .at(-1)?.text || undefined;
        // 送信したメッセージの example ID を記録して、後で☆を押したとき PATCH で更新できるようにする
        // HIGH-04: retryFetchResponse でネットワーク障害時も学習データを確実に保存（最大2リトライ）
        const isAixTemplate = isAixTemplateDraftRef.current;
        isAixTemplateDraftRef.current = false;
        retryFetchResponse("/api/save-reply-example", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversationState: selectedConversation.status,
            conversationId: selectedConversation.id,
            customerMessage: customerMsgToSave,
            sentReply: textToSend,
            aiDraft: capturedAiDraft,
            replyAngle: selectedPatternAngleRef.current || undefined,
            previousStaffMessage: prevStaffMsgForEmbed,
            // 自動☆は廃止（☆はユーザーが明示的に付けた場合のみ深層分析）
            isStarred: false,
            sentAt: new Date().toISOString(),
            // 2026-09-09 Fable5: 往復文脈スナップショット（ai_draft_check.tpo_debug）を行単位で保存（reply_context_snapshot）
            tpoDebug: checkResult?.tpo_debug ?? null,
            // テンプレート経由の場合は template_id を記録（☆・差分学習をテンプレに紐付ける）
            ...(selectedTemplateIdRef.current ? { template_id: selectedTemplateIdRef.current } : {}),
            // 🚫 AIXカテゴリのテンプレートは通常返信学習に混入させない
            ...(isAixTemplate ? { entry_source: "aix_action" } : {}),
          }),
        }).then(async (r) => {
          if (!r || !r.ok) return;
          const saved = await r.json() as { id?: string };
          // 直近の送信メッセージIDが確定してから記録（newMessages の最初のテキストメッセージ）
          const textMsgId = newMessages.find((m) => m.sender === "staff" && m.text === textToSend)?.id;
          if (saved.id && textMsgId) {
            savedExampleIdByMsgId.current.set(textMsgId, saved.id);
          }
        }).catch(() => {});

        // 2026-10-07 竹内「そうする」: AIX【内覧挨拶】のピッカーで入れた下書きを送った → AIX の押下として記録（直して送ったら was_edited）
        const greetPending = greetingViewingPendingRef.current;
        if (greetPending && greetPending.convId === convId && capturedAiDraft === greetPending.generated) {
          greetingViewingPendingRef.current = null;
          fetch("/api/log-aix-usage", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              conversation_id: convId,
              aix_type: "greeting_viewing",
              conversation_status: selectedConversation.status ?? null,
              line_message_id: textLineMsgId,
              sent_at: now.toISOString(),
              app_sub_mode: greetPending.subMode,
              generated_text: textToSend,
              was_edited: textToSend !== greetPending.generated.trim(),
            }),
          }).catch(() => {});
        }

        aiDraftRef.current = "";
        setDisplaySource(null);
        selectedPatternAngleRef.current = null;
        replyTargetCustomerMsgRef.current = "";
      }

      // G-10: テンプレートから送信した場合は使用回数をインクリメント（fire-and-forget）
      // テキスト送信が失敗した場合は ref を保持して再送時にカウントする
      if (selectedTemplateIdRef.current && (textSent || !textToSend)) {
        fetch("/api/templates/increment-use", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // 2026-09-27: テスト用の会話（YUMA）は使用回数に数えない（サーバーで外す）
          body: JSON.stringify({ templateId: selectedTemplateIdRef.current, conversationId: selectedConversation.id }),
        }).catch(() => {});
        selectedTemplateIdRef.current = "";
      }
      // テンプレート選択ログ phase=sent：最終送信テキストと修正有無を記録
      // テキスト送信が失敗した場合は meta を保持して再送時に記録する
      if (templateSelectionMetaRef.current && (textSent || !textToSend)) {
        const meta = templateSelectionMetaRef.current;
        const finalText = textToSend ?? "";
        const wasModified = finalText.trim() !== meta.originalText.trim();
        // CRIT-01修正: PENDING（fetch未完了）でも conversation_id で送信してログを残す
        // T06: retryFetch でネットワーク障害時も修正ログを確実に記録（最大2リトライ）
        void retryFetch("/api/learn-template-selection", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phase: "sent",
            ...(meta.logId !== "PENDING" ? { log_id: meta.logId } : { conversation_id: meta.convId }),
            final_sent_text: finalText.slice(0, 2000),
            was_modified_after_adapt: wasModified,
          }),
        });
        // B5バナー経由でテンプレートを編集して送った場合 → テンプレート候補に登録（学習ループへ）
        if (wasModified && postAixTemplateMap[selectedConversation.id] && finalText.length >= 20) {
          const _postAixAction = postAixTemplateMap[selectedConversation.id]?.actionType ?? "general";
          fetch("/api/ai-template-candidates", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              actionType: _postAixAction,
              templateText: finalText,
              conversationId: selectedConversation.id,
              suggestedTitle: `[B5編集] ${finalText.split("\n").find(l => l.trim().length > 0)?.slice(0, 25) ?? finalText.slice(0, 25)}`,
              source: "template_edit",
              originalText: meta.originalText,
            }),
          }).catch(() => {});
        }
        // CHAIN-2: 送信確定 → チェーンセッションを進める（次のテンプレ選択の sequence_no / prev_template_id に反映）
        if (meta.templateId) {
          const chainSession = getOrCreateAixSession(meta.convId);
          chainSession.sentCount += 1;
          chainSession.lastSentTemplateId = meta.templateId;
          chainSession.lastActivityAt = Date.now();
          // CHAIN-2: AI推奨シーケンス（suggest-next-action の recommended_template_sequence）に沿って
          // 今送ったテンプレの「次」があれば誘導バナーをセット、シーケンス末尾ならバナーを消す
          const seqArr = nextActionMap[meta.convId]?.recommendedTemplateSequence;
          if (seqArr?.length) {
            const seqIdx = seqArr.findIndex((s) => s.id === meta.templateId);
            const nextTemplateId = seqIdx >= 0 ? seqArr[seqIdx + 1]?.id : undefined;
            if (nextTemplateId) {
              setChainNextTemplateMap((prev) => ({ ...prev, [meta.convId]: nextTemplateId }));
              setDismissedChainNextIds((prev) => { const n = new Set(prev); n.delete(meta.convId); return n; });
            } else if (seqIdx >= 0) {
              setChainNextTemplateMap((prev) => { const n = { ...prev }; delete n[meta.convId]; return n; });
            }
          } else if (chainNextTemplateMap[meta.convId] === meta.templateId) {
            // シーケンス情報が消えた後でも、誘導していたテンプレを送ったらバナーを消す
            setChainNextTemplateMap((prev) => { const n = { ...prev }; delete n[meta.convId]; return n; });
          }
        }
        templateSelectionMetaRef.current = null;
      }

      // （入力欄クリアはLINE送信成否の判定直後に移動済み・UX改善③）

      // 物件オススメ文（🌟物件名フォーマット）を送信 → P4「物件オススメ」誘導は役目を終えたので消す
      // （送信済みなのに「次のアクション → AIX 物件オススメ」が再表示される問題の修正）
      if (textSent && textToSend && textToSend.includes("🌟")) {
        const convId = selectedConversation.id;
        setSuggestPropertyRecommendMap((prev) => { if (!prev[convId]) return prev; const n = { ...prev }; delete n[convId]; return n; });
      }

      // 物件送り完了メッセージ検知 → P6「物件ピックアップした」を消してP4「物件オススメ」へ切り替え
      // ※「ご査収ください」だけでは判定しない：申込誘導・見積書カバーレター・物件オススメ続きテンプレ等の
      //   汎用の締め文にも含まれるため、送信のたびにP4「物件オススメ」誘導が誤発火していた。
      //   ピックアップ完了文特有の文言（ピックアップ / 募集にでました）を併せて要求する。
      if (textSent && textToSend && textToSend.includes("ご査収ください") && /ピックアップ|募集にでました/.test(textToSend)) {
        const convId = selectedConversation.id;
        setSuggestPropertyRecommendMap((prev) => ({ ...prev, [convId]: true }));
        setDismissedPropertyRecommendIds((prev) => { const n = new Set(prev); n.delete(convId); return n; });
        setSuggestPropertySendMap((prev) => { const n = { ...prev }; delete n[convId]; return n; });
        // property_sendタスクをローカルでも即時除去（リアルタイム到着前にバナーが再表示されないよう）
        setActiveTasks((prev) => {
          const tasks = (prev[convId] ?? []).filter((t) => t.task_type !== "property_send");
          if (tasks.length === 0) { const n = { ...prev }; delete n[convId]; return n; }
          return { ...prev, [convId]: tasks };
        });
      // 物件送付予告メッセージ検知 → AIX「物件ピックアップした」誘導
      // （「ご査収ください」を含む文は実際の送信であり予告ではないため除外・従来挙動を維持）
      // ※トレーラーが「次はAIX物件確認した」を示す場合は再アームしない（P5.5への遷移と競合するため）
      } else if (textSent && textToSend && !textToSend.includes("ご査収ください") && /ピックアップ|物件.*送|お送りさせて|物件をお送り/.test(textToSend) && !trailerSaysPropertyCheck) {
        setSuggestPropertySendMap((prev) => ({ ...prev, [selectedConversation.id]: true }));
      }

      // SUGGESTED_AIXトレーラー消費: 送信したAIドラフトが「次はAIX物件確認した」を示す場合、
      // property_checkタスクを作成してP5.5「物件確認した」バナーへ即時遷移する。
      // P5.5はP6「物件ピックアップした」より優先されるため、isCustomerFormatMsg等でP6が
      // 消えない問題も同時に解消される。タスクはDB保存なのでリロード後も持続し、
      // AIX物件確認した実行（タスク完了）でバナーが消える。
      // ※ピックアップ完了文（ご査収ください+ピックアップ/募集にでました）は上の明示キーワード
      //   ルール（P4物件オススメへの遷移）を優先し、矛盾するproperty_checkタスクは作らない。
      const _isPickupCompleteMsg = !!(textSent && textToSend && textToSend.includes("ご査収ください") && /ピックアップ|募集にでました/.test(textToSend));
      // 2026-10-08 竹内さんの決定1「タスクは、ブレインの判断（AIX要対応）から作る形に一本化する」: 生成の印（<<<SUGGESTED_AIX>>>）からは
      //   やることを作らない（送信の後のブレインが確認の約束を読んで置く・brain-attention-server）。戻す: NEXT_PUBLIC_BRAIN_ATTENTION=off
      if (!BRAIN_ATTENTION_UI && trailerSaysPropertyCheck && !_isPickupCompleteMsg) {
        const convId = selectedConversation.id;
        const customerName = selectedConversation.customerName;
        // P6「物件ピックアップした」トリガーを消去
        setSuggestPropertySendMap((prev) => { if (!prev[convId]) return prev; const n = { ...prev }; delete n[convId]; return n; });
        // property_checkタスクを自動作成（AIXモーダル完了コールバックと同一パターン）
        const alreadyHasCheck = (activeTasks[convId] ?? []).some((t) => t.task_type === "property_check");
        if (!alreadyHasCheck) {
          fetch("/api/line-tasks", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ conversation_id: convId, task_type: "property_check", customer_name: customerName, silent: true, source: "ai_draft" }),
          }).then(async (r) => {
            if (!r.ok) return;
            const d = await r.json() as { ok: boolean; id?: string; created_at?: string };
            if (d.ok && d.id && d.created_at) {
              setActiveTasks((prev) => {
                const existing = prev[convId] ?? [];
                if (existing.some((x) => x.task_type === "property_check")) return prev;
                return { ...prev, [convId]: [...existing, { id: d.id!, task_type: "property_check", created_at: d.created_at!, customer_name: customerName }] };
              });
            }
          }).catch(() => {});
        }
      }

      // 待ち合わせ確定メッセージ送信 → 内覧済みフラグをセット
      if (activeAixFlow === "meeting_place" || (textSent && textToSend && /現地エントランスお待ち合わせ/.test(textToSend))) {
        const convId = selectedConversation.id;
        supabase.from("conversations").update({ has_viewed: true }).eq("id", convId).then(() => {});
        setConversations((prev) => prev.map((c) => c.id === convId ? { ...c, hasViewed: true } : c));
      }

      // 内覧招待メッセージ検知 → 内覧テンプレート辞書を誘導（AIXフローのみ）
      const isViewingMsg = activeAixFlow === "viewing_invite";
      if (isViewingMsg) {
        setSuggestViewingTemplateMap((prev) => ({ ...prev, [selectedConversation.id]: true }));
        setDismissedViewingTemplateIds((prev) => { const n = new Set(prev); n.delete(selectedConversation.id); return n; });
      }

      // 送信完了後にAI要約をバックグラウンド更新（送信した文も含めた最新状態で要約）
      const linkedForSummary = linkedCustomerMap[selectedConversation.id];
      // 2026-10-13 竹内さん（ブレインの使い残し 1）: 要約はブレインの戦略の層だけが書く（お客様の発言10件ごとか72時間）。送信の後には呼ばない。
      //   戻す: NEXT_PUBLIC_BRAIN_ONLY_SUMMARY=off
      if (linkedForSummary?.id && (process.env.NEXT_PUBLIC_BRAIN_ONLY_SUMMARY ?? "").trim().toLowerCase() === "off") {
        const convIdForSummary = selectedConversation.id;
        fetch("/api/customer-summary", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customer_id:      linkedForSummary.id,
            previous_summary: linkedForSummary.ai_summary ?? null,
            conversation_id:  convIdForSummary,
            customer_name:    selectedConversation.customerName,
            fetch_from_db:    true,
          }),
        })
          .then((r) => r.json())
          .then((d: { summary?: string }) => {
            if (d.summary) {
              setLinkedCustomerMap((prev) => ({
                ...prev,
                [convIdForSummary]: { ...prev[convIdForSummary], ai_summary: d.summary },
              }));
            }
          })
          .catch(() => {});
      }

      // タスク自動完了はAIXボタン送信時のみ（onAfterSendで処理） → ここでは何もしない

      // 2026-09-17 竹内（Hina 事例）「まだ決まっていない場合、このように【確保】と時間入れてカレンダーにいれる。
      //   そうするとカレンダーで別の予定が入らないように確保する事が出来るから」:
      //   AIX【内覧日調整】だけでなく、手打ち・AI 下書きの返信で内覧の時間を伝えた時も確保する（Hina 18:51「18:00からのお部屋ご案内ですと…」）
      if (textSent && textToSend) {
        void createViewingHoldsFromReplyText({
          convId: selectedConversation.id,
          customerName: selectedConversation.customerName || preferredCustomerName || "",
          sentText: textToSend,
        });
      }

      // 送信完了後に1.5秒後フェッチ: 送信中に届いたお客様メッセージを確実に反映
      setTimeout(() => fetchConversationsAndMessages(true), 1500);

      // 時間差追加メッセージをスケジュール（extraDraftMessages が設定されていた場合）
      // UX改善③: 本文のLINE送信が失敗した場合は追加メッセージを流さない
      const extras = extraDraftMessages.filter(e => e.text.trim());
      if (extras.length > 0 && (textSent || !textToSend)) {
        setExtraDraftMessages([]);
        multiSendTimersRef.current.forEach(t => clearTimeout(t));
        multiSendTimersRef.current = [];
        // G-08: 2通目学習用にこの時点の顧客メッセージ・状態をキャプチャ
        const extrasLearnMsg = latestCustomerMessage || "";
        const extrasLearnState = (newStatus ?? selectedConversation.status);
        let cumulativeMs = 0;
        extras.forEach(extra => {
          cumulativeMs += extra.delaySec * 1000;
          const capturedText = extra.text;
          const t = setTimeout(() => sendMessageText(capturedText, undefined, undefined, { customerMessage: extrasLearnMsg, conversationState: extrasLearnState }), cumulativeMs);
          multiSendTimersRef.current.push(t);
        });
        handleDelayedSend(extras[0].delaySec, async () => {});
      }
    } catch (sendError) {
      console.error(sendError);
      // UX改善③: LINE送信成功後のDB保存失敗は「送信自体は完了」と分かるメッセージにする
      if (lineDelivered) {
        setError(`LINEへの送信は完了しましたが、履歴の保存に失敗しました: ${sendError instanceof Error ? sendError.message : String(sendError)}`);
      } else {
        setError(sendError instanceof Error ? sendError.message : "送信に失敗しました。");
      }
    } finally {
      setSending(false);
    }
  };

  const handleAiSearch = async () => {
    if (!searchQuery.trim() || aiSearchLoading) return;
    setAiSearchLoading(true);
    setAiSearchIds(null);
    setAiSearchMessageIds({});
    try {
      const convData = conversations.map((c) => ({
        id: c.id,
        customerName: c.customerName,
        status: c.status,
        lastMessage: c.lastMessage,
        messages: c.messages.slice(-20).map((m) => ({ id: m.id, sender: m.sender, text: m.text || "" })),
      }));
      const res = await fetch("/api/ai-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: searchQuery, conversations: convData }),
      });
      const data = await res.json();
      if (data.ok && Array.isArray(data.matchedIds)) {
        setAiSearchIds(data.matchedIds.map(String));
        setAiSearchMessageIds(data.matchedMessageIds || {});
      } else {
        setAiSearchIds([]);
      }
    } catch {
      setAiSearchIds([]);
    } finally {
      setAiSearchLoading(false);
    }
  };

  const cancelDelayedSend = () => {
    if (delayedSendTimeoutRef.current) { clearTimeout(delayedSendTimeoutRef.current); delayedSendTimeoutRef.current = null; }
    if (delayedSendIntervalRef.current) { clearInterval(delayedSendIntervalRef.current); delayedSendIntervalRef.current = null; }
    setDelayedSendCountdown(0);
  };

  const handleDelayedSend = (seconds: number, sendFn: () => Promise<void>) => {
    // 既存タイマーがあればキャンセル
    cancelDelayedSend();
    setDelayedSendCountdown(seconds);
    // 本体送信は親が管理（clearTimeout でキャンセル可能）
    delayedSendTimeoutRef.current = setTimeout(async () => {
      delayedSendTimeoutRef.current = null;
      if (delayedSendIntervalRef.current) { clearInterval(delayedSendIntervalRef.current); delayedSendIntervalRef.current = null; }
      setDelayedSendCountdown(0);
      // UX改善①: 遅延送信の失敗をスタッフに通知（旧実装は失敗しても無通知だった）
      try {
        await sendFn();
      } catch (delayedErr) {
        console.error("delayed send error:", delayedErr);
        setError("⚠️ 自動送信に失敗しました。手動で送信してください。");
      }
    }, seconds * 1000);
    // カウントダウン表示用インターバル
    delayedSendIntervalRef.current = setInterval(() => {
      setDelayedSendCountdown(prev => {
        if (prev <= 1) {
          clearInterval(delayedSendIntervalRef.current!);
          delayedSendIntervalRef.current = null;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  // 2026-09-15 竹内（隼斗事例）「AIX 待ち合わせ送ったらカレンダー画面開かれて登録する形。内覧方法をそこに入力すれば内覧担当はカレンダー見るだけで内覧が出来る」:
  //   送信直後に、画面で入れた日付・時刻・物件・住所で内覧の予定を作り（同じ会話・同じ日の自動の予定・内覧方法が未入力の予定があればそれを使う）、
  //   予定を入れる画面をその予定の編集で開く。閉じても予定は残る（「内覧方法: 未入力」）
  // 2026-09-16 竹内（カイナ事例）「内覧調整いれたらカレンダーで時間確保とする」:
  //   AIX【内覧日調整】で送った候補日時を、送った文から読んでカレンダーに「時間確保」（notes 先頭【時間確保】＝スタッフの手入力と同じ形）で入れる。
  //   確保した枠は空き時間の計算で埋まるので、他のお客様に同じ時間を出さない。同じ会話に送り直した時は前の確保を消してから入れ直す
  const createViewingHoldsFromSentText = async (o: { convId: string; customerName: string; sentText: string; slots?: HoldSlot[] }) => {
    const slots = o.slots ?? parseCandidateSlots(o.sentText);
    if (slots.length === 0) return;
    try {
      const todayIso = new Date(`${jstYmd(Date.now())}T00:00:00+09:00`).toISOString();
      const { data: prev } = await supabase.from("calendar_events")
        .select("id, notes")
        .eq("conversation_id", o.convId).eq("event_type", "viewing").eq("is_done", false)
        .gte("start_at", todayIso);
      const prevRows = (prev ?? []) as Array<{ id: number; notes: string | null }>;
      // 2026-09-17 竹内（Hina 事例）: 既に決まっている内覧（確保ではない予定）があれば確保は作らない＝「まだ決まっていない場合」だけ押さえる
      if (prevRows.some((e) => !isViewingHoldNotes(e.notes))) {
        console.info("[viewing-hold] 決まっている内覧があるので確保しない", JSON.stringify({ convId: o.convId }));
        return;
      }
      const prevHoldIds = prevRows.filter((e) => isViewingHoldNotes(e.notes)).map((e) => e.id);
      if (prevHoldIds.length > 0) await supabase.from("calendar_events").delete().in("id", prevHoldIds);
      await supabase.from("calendar_events").insert(slots.map((s) => holdEventRow(s, o.customerName, o.convId)));
      console.info("[viewing-hold] 時間確保を登録", JSON.stringify({ convId: o.convId, slots: slots.map((s) => `${s.ymd} ${s.start}`) }));
    } catch (e) {
      console.warn("[viewing-hold] 時間確保の登録に失敗:", e);
    }
  };

  /**
   * 2026-09-17 竹内（Hina 事例）: 通常の返信（手打ち・AI 下書き）で内覧の時間を伝えた時も【確保】でカレンダーに入れる。
   *   拾い方は AIX の候補リストと違う（日付が無い時刻・案内の申し出の文だけ）ので parseViewingHoldFromReply を使い、
   *   登録・既存の確保の消し方は AIX と同じ関数（入口は違っても1つの道を通る）
   */
  const createViewingHoldsFromReplyText = async (o: { convId: string; customerName: string; sentText: string }) => {
    const slots = parseViewingHoldFromReply(o.sentText);
    if (slots.length === 0) return;
    await createViewingHoldsFromSentText({ ...o, slots });
  };

  const openViewingCalendarAfterMeeting = async (o: { convId: string; customerName: string; meetingDate?: string; meetingTime?: string; propertyName?: string; address?: string }) => {
    const when = meetingToJst(o.meetingDate, o.meetingTime);
    if (!when) return;
    const startAt = new Date(`${when.ymd}T${when.start ?? "10:00"}:00+09:00`).toISOString();
    const endAt = when.end ? new Date(`${when.ymd}T${when.end}:00+09:00`).toISOString() : null;
    const title = o.customerName ? `${o.customerName} 内覧` : "内覧";
    let eventId: number | null = null;
    try {
      const { data: sameDay } = await supabase.from("calendar_events")
        .select("id, notes")
        .eq("conversation_id", o.convId).eq("event_type", "viewing").eq("is_done", false)
        .gte("start_at", new Date(`${when.ymd}T00:00:00+09:00`).toISOString())
        .lte("start_at", new Date(`${when.ymd}T23:59:59+09:00`).toISOString())
        .order("created_at", { ascending: false });
      const reuse = ((sameDay ?? []) as Array<{ id: number; notes: string | null }>).find((e) => isReplaceableViewingNotes(e.notes));
      const row = {
        title, event_type: "viewing", customer_name: o.customerName || null, conversation_id: o.convId,
        start_at: startAt, end_at: endAt, all_day: !when.start, notes: pendingViewingNotes(o.propertyName, o.address),
      };
      if (reuse) {
        await supabase.from("calendar_events").update(row).eq("id", reuse.id);
        eventId = reuse.id;
      } else {
        const { data: ins } = await supabase.from("calendar_events").insert(row).select("id").single();
        eventId = (ins as { id: number } | null)?.id ?? null;
      }
      // 待ち合わせが決まったので、この会話のそれまでの自動の内覧の予定（ブレインの「内覧調整」・候補日時の提示から自動で作られた予定）は済みにする
      //   （内覧担当がカレンダーで本当の内覧と見間違えない・空き枠を埋めない）。内覧方法を入れた予定・この日より後の予定は触らない
      // 2026-09-30 竹内「内覧カレンダー登録したら、申込ツールのカレンダーにも連動して入れる」:
      //   旧は予定の画面で「保存」を押した時だけ申込ツールに入った（閉じると入らない）。決まった内覧はここで入れる。
      //   行の鍵はこの予定の id（同じ内覧は何回送っても1行・日時を変えて送り直せば同じ行が変わる）。画面は待たせない
      if (eventId !== null) {
        const payload = buildScreeningTaskPayload({ eventId, eventType: "viewing", title, customerName: o.customerName, ymd: when.ymd, start: when.start, end: when.end, notes: row.notes });
        if (payload) {
          void fetch("/api/daily-tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15_000) })
            .then((r) => { if (!r.ok) console.warn("[meeting-calendar] 申込ツールへの連動に失敗:", r.status); })
            .catch((e) => console.warn("[meeting-calendar] 申込ツールへの連動に失敗:", e));
        }
      }
      const { data: olderAuto } = await supabase.from("calendar_events")
        .select("id, notes")
        .eq("conversation_id", o.convId).eq("event_type", "viewing").eq("is_done", false)
        .lt("start_at", new Date(`${when.ymd}T00:00:00+09:00`).toISOString());
      const staleIds = ((olderAuto ?? []) as Array<{ id: number; notes: string | null }>).filter((e) => /^件数:\s*\d+件\n物件:\s*（未確定）/.test(e.notes ?? "")).map((e) => e.id);
      if (staleIds.length > 0) await supabase.from("calendar_events").update(calendarDonePatch(true)).in("id", staleIds);
      // 2026-09-16 竹内（カイナ事例）「決定したら確保しているそのお客さんの候補時間他のは消える」:
      //   内覧が決まった（待ち合わせを送った）ので、このお客様の残りの「時間確保」は消す。決まった日時の確保は上で本当の内覧に書き換え済み
      const { data: holds } = await supabase.from("calendar_events")
        .select("id, start_at, notes")
        .eq("conversation_id", o.convId).eq("event_type", "viewing").eq("is_done", false);
      const plan = planHoldCleanup(((holds ?? []) as Array<{ id: number; start_at: string; notes: string | null }>).filter((h) => h.id !== eventId), when.ymd, when.start);
      if (plan.deleteIds.length > 0) {
        await supabase.from("calendar_events").delete().in("id", plan.deleteIds);
        console.log(JSON.stringify({ tag: "viewing-hold:cleared", conversationId: o.convId, deleted: plan.deleteIds.length }));
      }
    } catch (e) {
      console.warn("[meeting-calendar] 予定の作成に失敗（画面は開く）:", e);
    }
    setCalendarEventType("viewing");
    setCalendarCustomerName(o.customerName);
    setCalendarTitle(title);
    setCalendarDate(when.ymd);
    setCalendarTime(when.start ?? "");
    setCalendarEndTime(when.end ?? "");
    setCalendarNote(o.address ? `住所: ${o.address}` : "");
    setViewingCount(1);
    setViewingProperties([{ name: o.propertyName ?? "", keyType: "", autolock: "", dial: "", kanriName: "", kanriPhone: "", kanriAddress: "" }]);
    setCalendarModalConvId(o.convId);
    setCalendarEditingEventId(eventId);
  };

  // 2026-10-23 送信の二重防止（手動送信と同じ仕組み）: AIX・電話ボタン・2通目の送信にも印（send_id）を付ける。
  //   同じ中身（key）の押し直しは同じ印 → サーバーが LINE の X-Line-Retry-Key に入れる → 前の送信で届いていたら LINE は送らない。
  //   返事が firstMs 来なければ同じ印でもう一度送って確かめる（届いていれば届いた通の id が返る）。確かめも返事が無ければ UncertainSendError。
  //   届いたら（2xx）印を消す（後で同じ中身をわざと送る時に消えないように）
  //   2026-10-23 見直し: holdForCompose（画像・電話ボタン）は届いても印を残し、同じ会話の文が届いた時に消す。
  //   AIX の「画像 → 文」で文が届いたか分からないまま閉じ、同じ中身で送り直した時、届いた画像を同じ印で送る＝LINE は送らない
  //   （旧は画像が届いた時点で印を消していたので、押し直しで画像が二重に届いた）。印は帳簿の10分で必ず消える
  const postSendLineIdem = async (key: string, body: Record<string, unknown>, firstMs = 30_000, holdForCompose = false): Promise<Response> => {
    const { res, confirmedAfterTimeout } = await sendWithIdempotency(aixSendBookRef.current, key, (send_id, ms) => fetch("/api/send-line-message", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
      body: JSON.stringify({ ...body, send_id }),
      signal: AbortSignal.timeout(ms),
    }), firstMs, { keep: holdForCompose });
    if (holdForCompose && res.ok) {
      const cid = String(body.conversation_id ?? "");
      const held = composeHeldKeysRef.current.get(cid) ?? new Set<string>();
      held.add(key);
      composeHeldKeysRef.current.set(cid, held);
    }
    if (confirmedAfterTimeout && res.ok) setSendNotice("返事が遅れましたが、LINE には1回だけ届いています（二重には送っていません）");
    return res;
  };
  /** 同じ会話の文が届いた → ひとまとまり（画像・電話ボタン → 文）が終わったので、残していた印を消す */
  const releaseComposeKeys = (cid: string) => {
    const held = composeHeldKeysRef.current.get(cid);
    if (!held) return;
    for (const k of held) aixSendBookRef.current.done(k);
    composeHeldKeysRef.current.delete(cid);
  };
  /**
   * 2026-10-23 送信の二重防止の見直し: 同じ印の押し直しで LINE が「もう届いていた通の id」を返した時、messages の行を二重に入れない
   * （messages.line_message_id には一意の索引がある＝二重に入れると失敗する・旧は失敗を投げるか、仮の id で吹き出しが二重になった）。
   * もう入っている id は入れずに、その行の id を返す
   */
  const existingRowsByLineId = async (ids: Array<string | null | undefined>): Promise<Map<string, string>> => {
    const list = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    if (list.length === 0) return new Map();
    try {
      const { data } = await supabase.from("messages").select("id, line_message_id").in("line_message_id", list);
      return new Map((data ?? []).map((r: { id: unknown; line_message_id: unknown }) => [String(r.line_message_id), String(r.id)]));
    } catch {
      return new Map();
    }
  };
  /** 1行入れる（LINE の通の id がもう入っていれば入れずにその行の id・同時に入った時の一意の索引の失敗もその行の id） */
  const insertStaffMessageOnce = async (row: Record<string, unknown>, lineMsgId: string | null): Promise<{ id: string | null; existed: boolean; error: unknown }> => {
    if (lineMsgId) {
      const ex = (await existingRowsByLineId([lineMsgId])).get(lineMsgId);
      if (ex) return { id: ex, existed: true, error: null };
    }
    markOwnStaffInsert(); // 2026-10-20 別の画面の送信の見分け（foreign-send-draft.ts）
    const { data, error } = await supabase.from("messages").insert({ ...row, ...(lineMsgId ? { line_message_id: lineMsgId } : {}) }).select();
    if (error && lineMsgId && (error as { code?: string }).code === "23505") {
      const ex = (await existingRowsByLineId([lineMsgId])).get(lineMsgId);
      return { id: ex ?? null, existed: true, error: null };
    }
    return { id: data?.[0]?.id != null ? String(data[0].id) : null, existed: false, error };
  };

  // 2026-09-15 竹内（H 事例）: AIX【電話をかける】の「電話をかける」ボタン（LINEコール）のカードを送り、会話に記録する。
  //   失敗（通話URL 未登録・LINE エラー）は例外にして AIX 画面に出す（本文は送らない）
  const sendCallButton = async (): Promise<void> => {
    const cid = selectedConversation.id;
    if (!cid) throw new Error("会話が選択されていません");
    let res: Response;
    try {
      res = await postSendLineIdem(`call\u0001${cid}`, { line_user_id: selectedConversation.lineUserId, account: selectedConversation.account, call_button: true, conversation_id: cid, origin: "aix" }, undefined, true);
    } catch (e) {
      if (e instanceof UncertainSendError) throw new Error(UNCERTAIN_SEND_MSG);
      throw e;
    }
    const json = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; sentMessageIds?: string[] };
    if (!res.ok || !json.ok) throw new Error(json.error || `電話ボタンを送れませんでした（HTTP ${res.status}）`);
    const at = new Date();
    const lineMsgId = json.sentMessageIds?.[0] ?? null;
    const ins = await insertStaffMessageOnce({
      conversation_id: cid, sender: "staff", text: CALL_BUTTON_MESSAGE_TEXT, created_at: at.toISOString(), is_aix_generated: true,
    }, lineMsgId);
    const newMsg: Message = { id: String(ins.id || crypto.randomUUID()), sender: "staff", text: CALL_BUTTON_MESSAGE_TEXT, time: formatTime(at.toISOString()), rawCreatedAt: at.toISOString(), isAix: true };
    setConversations((prev) => prev.map((c) => c.id !== cid || c.messages.some((m) => m.id === newMsg.id) ? c : { ...c, messages: [...c.messages, newMsg] }));
  };

  /**
   * 複数の画像を1回の送信にまとめて送る（2026-09-22 竹内「公式LINEから送るような形で横並びに／
   * 物件ピックアップも10枚までまとめて」）。旧は1枚ごとに送っていたので LINE で1枚ずつ大きく出ていた。
   * 届いた画像だけを1枚ずつ会話に記録する（sendMessageText の画像の記録と同じ形）。本文はこの後に sendMessageText で送る。
   * @returns 届いた画像の URL（途中で失敗したら届いた分だけ。1枚も届かなければ例外）
   */
  const sendImagesBatch = async (imageUrls: string[], isAix: boolean): Promise<string[]> => {
    const urls = imageUrls.filter(Boolean);
    if (!selectedConversation.id || urls.length === 0) return [];
    let res: Response;
    try {
      // まとめて送る画像は push が複数回になり得るので最初の返事は 60秒待つ（塊ごとの鍵は retryKeyFor で別・同じ印なら毎回同じ）
      res = await postSendLineIdem(`imgs\u0001${selectedConversation.id}\u0001${urls.join("\u0002")}`, {
        line_user_id: selectedConversation.lineUserId, image_urls: urls,
        account: selectedConversation.account, conversation_id: selectedConversation.id,
        origin: isAix ? "aix" : "manual",
        ...(isAix && activeAixFlow ? { aix_type: activeAixFlow } : {}),
      }, 60_000, true);
    } catch (e) {
      if (e instanceof UncertainSendError) throw new Error(UNCERTAIN_SEND_MSG);
      throw e;
    }
    const json = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; sentMessageIds?: string[] };
    const ids = json.sentMessageIds ?? [];
    // 画像は送った順に1通ずつ id が返る。途中で失敗した時は返ってきた数だけ届いている
    const delivered = res.ok && json.ok ? urls : urls.slice(0, ids.length);
    if (delivered.length === 0) throw new Error(json.error || `画像を送れませんでした（HTTP ${res.status}）`);
    const cid = selectedConversation.id;
    const newMessages: Message[] = [];
    // 2026-10-23: 同じ印の押し直しで「もう届いていた通の id」が返ると、もう入っている行と同じ id になる → 入れずにその行を使う
    //   （束の中で同じ id が2回ある時も1回だけ。id の無い画像はそのまま入れる）
    const existing = await existingRowsByLineId(ids.slice(0, delivered.length));
    const items = delivered.map((url, i) => ({ url, i, lid: ids[i] ?? null }));
    const { toInsert } = splitByExistingLineIds(items, (it) => it.lid, new Set<string>());   // 束の中の重なりだけ外す
    for (const it of toInsert) {
      const at = new Date(Date.now() + it.i).toISOString();   // 送った順に並ぶよう1msずつずらす
      const exId = it.lid ? existing.get(it.lid) : undefined;
      const rowId = exId ?? (await insertStaffMessageOnce({
        conversation_id: cid, sender: "staff", text: "[画像]", image_url: it.url, created_at: at, is_aix_generated: isAix,
      }, it.lid)).id;
      // 物件名の読み取りは送信API（send-line-message）が1枚ずつ1回だけ行う（2026-09-22 二重読みをやめた）
      newMessages.push({ id: String(rowId || crypto.randomUUID()), sender: "staff", text: "[画像]", imageUrl: it.url, time: formatTime(at), rawCreatedAt: at, isAix });
    }
    const upgrade = (STATUS_ALIAS[selectedConversation.status] ?? selectedConversation.status) === "hearing";
    const nowIso = new Date().toISOString();
    await supabase.from("conversations").update({
      last_message: "[画像]", last_sender: "staff", updated_at: nowIso, ai_draft: null, suggested_aix_meta: null,
      ...(upgrade ? { status: "proposing" } : {}),
    }).eq("id", cid);
    setConversations((prev) => prev.map((c) => {
      if (c.id !== cid) return c;
      const have = new Set(c.messages.map((m) => m.id));
      return { ...c, lastMessage: "[画像]", lastSender: "staff", aiDraft: null, suggestedAixMeta: null, updatedAt: nowIso,
        ...(upgrade ? { status: "proposing" } : {}), messages: [...c.messages, ...newMessages.filter((m) => !have.has(m.id))] };
    }));
    if (!(res.ok && json.ok)) setError(`⚠️ 画像は${delivered.length}/${urls.length}枚まで送りました（${json.error ?? "LINE送信エラー"}）`);
    return delivered;
  };

  const sendMessageText = async (
    text: string,
    imageUrl?: string,
    isAix?: boolean,
    learnPayload?: { customerMessage?: string; conversationState?: string }
  ) => {
    if (!selectedConversation.id || (!text.trim() && !imageUrl)) return;
    // 未置換プレースホルダーの送信ブロック
    if (text.trim()) {
      const leftover = detectPlaceholders(text);
      if (leftover.length > 0) {
        setError(`未置換のプレースホルダーを検出したため送信を中止しました: ${leftover.join(" ")}`);
        return;
      }
      // 2026-09-20: AIX・テンプレ経由の送信にも同じ関門（生成失敗の表示・社内向けの文を送らない）
      if (draftToSendableText(text) === null) {
        setError("この文はお客様への返信ではありません（生成失敗の表示・社内向けの文）。送信を中止しました。");
        return;
      }
    }
    // AIX送信テキストを会話ごとに記録（post_aixテンプレのAIおすすめコンテキストに使用）
    if (isAix && text.trim()) lastAixSentTextRef.current.set(selectedConversation.id, text.trim());
    // AIX送信時も含めて、送信後は次アクション提案をリセット（状況が変わったため）
    setNextActionMap((prev) => { const n = { ...prev }; delete n[selectedConversation.id]; return n; });
    setDismissedNextActionIds((prev) => { const n = new Set(prev); n.delete(selectedConversation.id); return n; });
    const now = new Date();

    // === LINE先送信: handleSend と同じく成功した分だけDBに記録する ===
    // （旧実装はDB先書きのため、LINE送信失敗時も送信済み緑バブルとして残っていた）
    let imageSent = false;
    let textSent = false;
    let imageLineMsgId: string | null = null;
    let textLineMsgId: string | null = null;
    let lineErrorMsg = "";

    try {
      if (imageUrl) {
        const imgRes = await postSendLineIdem(`img\u0001${selectedConversation.id}\u0001${imageUrl}`,
          // 2026-09-20 竹内「どの物件をお客さんにたいしてオススメしたのか分かるように。
          //   お客さんに送った画像の中でも物件オススメで送ったと区別できるようにする」:
          //   conversation_id と AIX の種類を渡す。サーバは画像を読んで
          //   sent_image_properties に source="aix:<種類>" で記録する（区別できる）。
          //   ⚠ これを渡さないと記録処理そのものが動かない（会話が分からないため）
          {
            line_user_id: selectedConversation.lineUserId, image_url: imageUrl,
            account: selectedConversation.account,
            conversation_id: selectedConversation.id,
            origin: isAix ? "aix" : "manual",
            // 今開いている AIX の種類（"property_recommendation" など）。
            // onSend の引数を増やさずに済むよう、画面が持っている activeAixFlow をそのまま渡す
            ...(isAix && activeAixFlow ? { aix_type: activeAixFlow } : {}),
          }, undefined, true);   // 2026-10-23: 文が届くまで画像の印を残す（文が届いたか分からないまま押し直しても画像は二重に届かない）
        if (!imgRes.ok) {
          const imgErr = await imgRes.json().catch(() => ({ error: `HTTP ${imgRes.status}` })) as { error?: string };
          lineErrorMsg = `⚠️ LINE画像送信失敗: ${imgErr.error || imgRes.statusText}`;
        } else {
          imageSent = true;
          const imgJson = await imgRes.json().catch(() => null) as { sentMessageIds?: string[] } | null;
          imageLineMsgId = imgJson?.sentMessageIds?.[0] ?? null;
          lastLineSendRef.current = { messageId: imageLineMsgId, sentAt: now.toISOString() };
        }
      }
      if (text.trim()) {
        // 送信時の記録（sent_facts）: AIX の本文は log-aix-usage が AIX の種類・画面入力で記録するので origin で分ける
        const txtRes = await postSendLineIdem(`txt\u0001${selectedConversation.id}\u0001${text.trim()}`,
          { line_user_id: selectedConversation.lineUserId, message: text.trim(), account: selectedConversation.account, conversation_id: selectedConversation.id, origin: isAix ? "aix" : "manual" });
        if (!txtRes.ok) {
          const txtErr = await txtRes.json().catch(() => ({ error: `HTTP ${txtRes.status}` })) as { error?: string };
          lineErrorMsg = `⚠️ LINE送信失敗: ${txtErr.error || txtRes.statusText}`;
        } else {
          textSent = true;
          releaseComposeKeys(selectedConversation.id);   // 文が届いた → 画像・電話ボタンの印も消す（後で同じ画像をわざと送れるように）
          const txtJson = await txtRes.json().catch(() => null) as { sentMessageIds?: string[] } | null;
          textLineMsgId = txtJson?.sentMessageIds?.[0] ?? null;
          lastLineSendRef.current = { messageId: textLineMsgId, sentAt: now.toISOString() };
        }
      }
    } catch (lineEx) {
      // 2026-10-23: 返事が来ず確かめも返事が無い → 届いたか分からない（「未送信」とは言わない・同じ中身の押し直しは同じ印）
      lineErrorMsg = lineEx instanceof UncertainSendError
        ? UNCERTAIN_SEND_MSG
        : `⚠️ LINE送信エラー: ${lineEx instanceof Error ? lineEx.message : "通信エラー"}`;
    }

    // 全て送信失敗 → DBに記録せず終了
    if (!imageSent && !textSent) {
      setError(lineErrorMsg === UNCERTAIN_SEND_MSG ? lineErrorMsg : `${lineErrorMsg}。未送信の内容は入力欄に残っています。`);
      return;
    }
    if (lineErrorMsg) setError(lineErrorMsg);

    const newMessages: Message[] = [];

    // 画像が先、テキストが後の順で保存（LINE送信成功分のみ）
    if (imageSent && imageUrl) {
      const imgNow = new Date();
      // 2026-10-23: 同じ印の押し直しで「もう届いていた通の id」が返った時は、もう入っている行を使う（二重の行にしない）
      const imgIns = await insertStaffMessageOnce({
        conversation_id: selectedConversation.id,
        sender: "staff",
        text: "[画像]",
        image_url: imageUrl,
        created_at: imgNow.toISOString(),
        is_aix_generated: isAix ?? false,
      }, imageLineMsgId);
      if (imgIns.error) throw imgIns.error;
      const imgRow = imgIns.id ? [{ id: imgIns.id }] : null;
      // 2026-09-22 竹内「やる」: 物件名の読み取りは送信API（send-line-message の after）が1回だけ行う。
      //   旧はここでも /api/extract-property-info を呼び、同じ画像を2回読んでいた
      newMessages.push({
        id: String(imgRow?.[0]?.id || crypto.randomUUID()),
        sender: "staff",
        text: "[画像]",
        imageUrl,
        time: formatTime(imgNow.toISOString()),
        rawCreatedAt: imgNow.toISOString(),
        isAix: isAix ?? false,
      });
    }

    if (textSent && text.trim()) {
      const txtIns = await insertStaffMessageOnce({
        conversation_id: selectedConversation.id,
        sender: "staff",
        text: text.trim(),
        created_at: now.toISOString(),
        is_aix_generated: isAix ?? false,
      }, textLineMsgId);
      if (txtIns.error) throw txtIns.error;
      const insertedRows = txtIns.id ? [{ id: txtIns.id }] : null;
      newMessages.push({
        id: String(insertedRows?.[0]?.id || crypto.randomUUID()),
        sender: "staff",
        text: text.trim(),
        time: formatTime(now.toISOString()),
        rawCreatedAt: now.toISOString(),
        isAix: isAix ?? false,
      });

      // G-08: 2通目学習 — learnPayload が渡された場合のみ save-reply-example に記録（fire-and-forget）
      if (learnPayload) {
        fetch("/api/save-reply-example", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversationId: selectedConversation.id,
            customerMessage: learnPayload.customerMessage || "（初回連絡）",
            sentReply: text.trim(),
            conversationState: learnPayload.conversationState || selectedConversation.status,
            sentAt: new Date().toISOString(),
          }),
        }).catch(() => {});
      }
    }

    // brain_decision_logs: AIX/スタッフ送信後の Brain判断 outcome を記録（fire-and-forget）
    if (textSent || imageSent) {
      const _brainCid = selectedConversation.id;
      const _brainIsAix = isAix ?? false;
      // 2026-09-27 竹内「『提案と違う』と記録して、学習にもそう反映する」: 送った AIX の種類を提案と比べる（旧は種類を見ずに aix_followed）。
      //   種類が分からない AIX は書かない（cron/brain-aix-eval が事実から決める・app/lib/brain-outcome.ts）
      const _brainSentAix = _brainIsAix ? (activeAixFlow ?? null) : null;
      void (async () => {
        try {
          const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
          const { data: brainLog } = await supabase
            .from("brain_decision_logs")
            .select("id, suggested_action")
            .eq("conversation_id", _brainCid)
            .is("outcome", null)
            .gt("created_at", cutoff)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (!brainLog) return;
          const outcome = _brainIsAix ? immediateAixOutcome(brainLog.suggested_action as string | null, _brainSentAix) : "manual";
          if (!outcome) return;
          await supabase
            .from("brain_decision_logs")
            .update({ outcome, outcome_recorded_at: new Date().toISOString() })
            .eq("id", brainLog.id);
        } catch (e) {
          console.warn("[sendMessageText] brain_decision_logs outcome update failed:", e);
        }
      })();
    }

    const lastText = text.trim() || "[画像]";
    // 画像送信時 & 初回対応中 → 物件提案中に自動昇格
    const sendTextCurrentStatus = STATUS_ALIAS[selectedConversation.status] ?? selectedConversation.status;
    const sendTextUpgrade = imageSent && sendTextCurrentStatus === "hearing";
    // 診断修正(内覧バナー誤表示): 手動送信経路（B6）と同じく last_sender/ai_draft/suggested_aix_meta を
    // ここでもクリアする。旧実装は last_message/updated_at のみ更新していたため、AIX（物件オススメ等）
    // 送信後も古い viewing_invite メタがDB・ローカル両方に残留しバナーが表示され続けていた
    const sendTextUpdate: Record<string, unknown> = { last_message: lastText, last_sender: "staff", updated_at: now.toISOString(), ai_draft: null, suggested_aix_meta: null };
    if (sendTextUpgrade) sendTextUpdate.status = "proposing";
    await supabase
      .from("conversations")
      .update(sendTextUpdate)
      .eq("id", selectedConversation.id);

    setConversations((prev) =>
      prev
        .map((conversation) => {
          if (conversation.id !== selectedConversation.id) return conversation;
          // リアルタイムが既に追加済みの場合の重複防止
          const existingIds = new Set(conversation.messages.map((m) => m.id));
          const dedupedNew = newMessages.filter((m) => !existingIds.has(m.id));
          return {
            ...conversation,
            lastMessage: lastText,
            lastSender: "staff",
            aiDraft: null,
            suggestedAixMeta: null,
            ...(sendTextUpgrade ? { status: "proposing" } : {}),
            updatedAt: now.toISOString(),
            messages: [...conversation.messages, ...dedupedNew],
          };
        })
        .sort((a, b) => {
          const aTime = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
          const bTime = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
          return bTime - aTime;
        })
    );

    // 内覧キャンセル承諾 → 翌日リスケ提案タスクを自動生成
    if (text.trim() && /内覧.*キャンセル.*承り|キャンセル.*承り.*内覧|内見.*キャンセル.*承り|キャンセル.*承り.*内見/.test(text)) {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
      const customerLabel = selectedConversation.customerName || "お客様";
      fetch("/api/daily-tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_name: customerLabel,
          content: `${customerLabel} 内覧リスケ提案`,
          date: tomorrowStr,
          time: "10:00",
          end_time: "10:30",
        }),
      }).catch(() => {});
    }

    // 募集状況確認メッセージを送った → property_checkタスクを自動生成（AIX送信は除外: 確認結果報告のテキストにもキーワードが含まれるため再生成されてしまう）
    // 2026-09-12 竹内（じゅにあ事例）: お客様が「物件送ってもいいですか」と自分で送る予告をした直後の
    //   「お送り頂きました物件の募集状況確認させて頂き…」は、届いてからの約束（まだ確認するものが無い）→ タスクを作らない。
    //   判定は返信 AI と同じ CUST_WILL_SEND_SELF_PRED（直前の顧客発言のまとまり）
    const _msgsForPromise = selectedConversation.messages || [];
    const _lastCustTurn = (() => {
      const out: string[] = [];
      for (let i = _msgsForPromise.length - 1; i >= 0; i--) {
        const m = _msgsForPromise[i];
        if (m.sender === "customer") out.unshift(m.text || "");
        else if (out.length > 0) break;
      }
      return out.join("\n");
    })();
    const _custWillSendFirst = !!_lastCustTurn && !/https?:\/\/|\[画像\]/.test(_lastCustTurn) && CUST_WILL_SEND_SELF_PRED(_lastCustTurn).yes;
    // 2026-10-08 竹内さんの決定1: スタッフの送信の語（募集状況確認 等）でやることを作らない。送信の後のブレイン（send-line-message の
    //   確認の約束の再分析 → promise:check）が置く。戻す: NEXT_PUBLIC_BRAIN_ATTENTION=off
    if (!BRAIN_ATTENTION_UI && !isAix && text.trim() && /募集状況確認|空室確認|空き確認|募集確認/.test(text) && !_custWillSendFirst) {
      const convId = selectedConversation.id;
      const alreadyHasCheck = (activeTasks[convId] ?? []).some((t) => t.task_type === "property_check");
      if (!alreadyHasCheck) {
        fetch("/api/line-tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversation_id: convId, task_type: "property_check", customer_name: selectedConversation.customerName, silent: true, source: "staff_promise" }),
        }).then((r) => r.json()).then((data: unknown) => {
          const d = data as { ok: boolean; id?: string; created_at?: string };
          if (d.ok && d.id && d.created_at) {
            setActiveTasks((prev) => {
              const existing = prev[convId] ?? [];
              if (existing.some((x) => x.task_type === "property_check")) return prev;
              return { ...prev, [convId]: [...existing, { id: d.id!, task_type: "property_check" as const, created_at: d.created_at!, customer_name: selectedConversation.customerName }] };
            });
          }
        }).catch(() => {});
      }
    }

    // URLを含む送信 → property_sendタスク自動完了
    if (text.trim() && text.includes("http")) {
      const convId = selectedConversation.id;
      const sendTask = (activeTasks[convId] ?? []).find((t) => t.task_type === "property_send");
      if (sendTask) {
        fetch("/api/line-tasks/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
          body: JSON.stringify({ id: sendTask.id }),
        }).catch(() => {});
      }
    }

    // ai_draft をクリア（送信したので不要になった）
    setConversations((prev) =>
      prev.map((c) => c.id === selectedConversation.id ? { ...c, aiDraft: null } : c)
    );
    // AIX送信完了 → テキストボックスに残っているAI下書きをクリア（通常送信 handleSend の 送信後クリーンアップと対称化）
    // ・isAix ガード: 2通目自動送信タイマー等 isAix=undefined の呼び出しを巻き込まない
    // ・selectedIdRef ガード: 遅延送信（ヒアリングフォーム等）発火時に別会話へ切替済みなら表示中会話の下書きを誤消去しない
    if (isAix && selectedIdRef.current === selectedConversation.id) {
      setReplyDraft((cur) => {
        // 未編集のAI下書き由来のみクリア（スタッフ手入力中の別文は消さない）
        if (cur && cur === aiDraftRef.current) {
          aiDraftRef.current = "";
          setDisplaySource(null);
          setReplyQuality(null);
          setCheckResult(null);
          setCheckModalIssues(null);
          return "";
        }
        return cur;
      });
      // 会話切替時の退避キャッシュも破棄（残すと切替→復帰で残留下書きが復元されてしまう）
      delete shownDraftCacheRef.current[selectedConversation.id];
    }
    // 送信後に次アクション提案を再フェッチ（チェーンルール発火のため）
    const _convIdForNext = selectedConversation.id;
    nextActionFetchingRef.current.delete(_convIdForNext);
    void fetchNextAction(_convIdForNext, { lastSender: "staff" });
  };

  const onAccountImageSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const updated = { ...currentAccount, profileImage: String(reader.result) };
      setCurrentAccount(updated);
      try {
        localStorage.setItem("sumora_account_profile", JSON.stringify(updated));
      } catch (err) {
        console.warn("[onAccountImageSelected] localStorage save failed:", err);
        alert("画像が大きすぎて保存できませんでした。より小さい画像を選択してください");
      }
    };
    reader.readAsDataURL(file);
    if (accountImageInputRef.current) accountImageInputRef.current.value = "";
  };

  const applyCondInChat = async (convId: string, mode: "replace" | "add") => {
    const lc = linkedCustomerMap[convId];
    if (!lc?.additional_conditions || reflectLoadingChat) return;
    setReflectLoadingChat(true);
    try {
      const rawLines = lc.additional_conditions.split("\n")
        .filter(line => line.trim() && !parseCondLogLine(line).isLog);
      if (rawLines.length === 0) return;
      const rawText = rawLines[rawLines.length - 1];

      const res = await fetch("/api/parse-additional-conditions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: rawText }),
      });
      const data = await res.json() as { ok: boolean; parsed?: Record<string, unknown> };
      if (!data.ok || !data.parsed) return;

      const { data: pc } = await supabase
        .from("property_customers")
        .select("desired_area,floor_plan,rent_min,rent_max,walk_minutes,move_in_time,building_age,preferences,ng_points,other_requests")
        .eq("id", lc.id)
        .single();
      if (!pc) return;

      const p = data.parsed;
      const appendStr = (orig: string | null | undefined, add: string) => orig ? `${orig}、${add}` : add;
      const patch: Record<string, unknown> = { id: lc.id };
      if (p.desired_area)   patch.desired_area  = mode === "add" ? appendStr(pc.desired_area as string | null, String(p.desired_area)) : String(p.desired_area);
      if (p.floor_plan)     patch.floor_plan    = String(p.floor_plan);
      if (p.rent_min)       patch.rent_min      = Number(p.rent_min);
      if (p.rent_max)       patch.rent_max      = Number(p.rent_max);
      if (p.walk_minutes)   patch.walk_minutes  = Number(p.walk_minutes);
      if (p.move_in_time)   patch.move_in_time  = String(p.move_in_time);
      if (p.building_age)   patch.building_age  = Number(p.building_age);
      if (p.preferences)    patch.preferences   = mode === "add" ? appendStr(pc.preferences as string | null, String(p.preferences)) : String(p.preferences);
      if (p.ng_points)      patch.ng_points     = mode === "add" ? appendStr(pc.ng_points as string | null, String(p.ng_points)) : String(p.ng_points);
      if (p.other_requests) patch.other_requests = mode === "add" ? appendStr(pc.other_requests as string | null, String(p.other_requests)) : String(p.other_requests);

      if (Object.keys(patch).length > 1) {
        await fetch("/api/property-customers", {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
      }

      const logified = lc.additional_conditions.split("\n").map(line => {
        const pl = parseCondLogLine(line);
        return pl.isLog ? line : `【${fmtLogDate()}反映済み】${pl.content}`;
      }).filter(Boolean).join("\n");
      await fetch("/api/property-customers", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: lc.id, additional_conditions: logified || null }),
      });

      const updatedPc = { ...pc, ...patch } as PropertyCustomerRow;
      setLinkedCustomerMap(prev => ({
        ...prev,
        [convId]: { ...prev[convId], additional_conditions: logified || null, conditions: formatConditions(updatedPc) },
      }));
    } catch (err) {
      console.error("[applyCondInChat]", err);
      setError("⚠️ 条件の反映に失敗しました");
    } finally {
      setReflectLoadingChat(false);
    }
  };

  const handleReflectInChat = (convId: string) => applyCondInChat(convId, "add");
  const handleReplaceInChat = (convId: string) => applyCondInChat(convId, "replace");

  const clearAdditionalInChat = async (convId: string) => {
    const lc = linkedCustomerMap[convId];
    if (!lc) return;
    try {
      await fetch("/api/property-customers", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: lc.id, additional_conditions: null }),
      });
      setLinkedCustomerMap(prev => ({ ...prev, [convId]: { ...prev[convId], additional_conditions: null } }));
    } catch (err) {
      console.error("[clearAdditionalInChat]", err);
      setError("⚠️ 追加条件のクリアに失敗しました");
    }
  };

  // CHAIN-2: テンプレ連続送信チェーンのセッション管理
  // AIXボタン押下 → 新規セッション発行。テンプレ選択時はセッションが無い/30分無操作なら新規発行（AIXを経由しない連続テンプレも同一セッションで束ねる）
  const AIX_SESSION_IDLE_MS = 30 * 60 * 1000;
  const newAixSessionId = () =>
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
      ? crypto.randomUUID()
      : `s-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const startAixSession = (convId: string) => {
    const session = { sessionId: newAixSessionId(), sentCount: 0, lastSentTemplateId: null, lastActivityAt: Date.now() };
    aixSessionByConvRef.current.set(convId, session);
    return session;
  };
  const getOrCreateAixSession = (convId: string) => {
    const s = aixSessionByConvRef.current.get(convId);
    if (s && Date.now() - s.lastActivityAt < AIX_SESSION_IDLE_MS) {
      s.lastActivityAt = Date.now();
      return s;
    }
    return startAixSession(convId);
  };

  // H2: suggest-next-action の sub_mode_stats（キー形式: `{action_type}_{submode}_submode`）から
  // このアクションで最も採択率が高いサブモードを求め、AixModal の初期サブモードとしてセットする。
  // ※ 明示指定（openAixWithParams 等の直前 setState）を上書きしないよう functional update（prev ?? best）で適用
  const applySubModeDefaults = (type: AixActionType) => {
    const convId = selectedConversation?.id;
    if (!convId) return;
    const stats = nextActionMap[convId]?.sub_mode_stats;
    if (!stats) return;
    const prefix = `${type}_`;
    const suffix = "_submode";
    let best: { submode: string; rate: number } | null = null;
    for (const [key, v] of Object.entries(stats)) {
      if (!key.startsWith(prefix) || !key.endsWith(suffix)) continue;
      const submode = key.slice(prefix.length, key.length - suffix.length);
      if (!submode || typeof v?.rate !== "number") continue;
      if (!best || v.rate > best.rate) best = { submode, rate: v.rate };
    }
    if (!best) return;
    const sm = best.submode;
    if (type === "application_push" && (sm === "push" || sm === "confirm" || sm === "format" || sm === "docs_request")) {
      setAixInitAppSubMode((prev) => prev ?? sm);
    } else if (type === "property_check_result" && (sm === "available" || sm === "vacate_date" || sm === "mgmt_move_in" || sm === "mgmt_initial_cost" || sm === "mgmt_guarantor" || sm === "mgmt_parking" || sm === "mgmt_pet")) {
      setAixInitCheckPattern((prev) => prev ?? sm);
    } else if (sm === "normal" || sm === "new_arrival" || sm === "widen" || sm === "alternative") {
      setAixInitSendMode((prev) => prev ?? sm);
    }
  };

  const openAixWithImagePicker = (type: AixActionType) => {
    // CHAIN-2: AIXボタンを押した瞬間に新しいチェーンセッションを開始
    if (selectedConversation?.id) startAixSession(selectedConversation.id);
    // H2: 採択率最高のサブモードをデフォルト選択としてセット（明示指定があればそちらを優先）
    applySubModeDefaults(type);
    pendingAixTypeRef.current = type;
    setAixInitialFile(null);
    aixFileInputRef.current?.click();
  };

  /**
   * AIX【見積書送る】の入口（AIX メニュー・ブレインのカード・バナーで同じ道を通す）。
   * 2026-09-16 竹内（H さん事例）「ここで出てくる見積書ボタンおしたら、テンプレートに飛んでしまうバグがおきる。
   *   押したらAIXの見積書送るから、送る形とする」:
   *   AIX メニューの「見積書送る」は見積書ピッカー（1件＝画像を読み取る／複数）を開くのに、
   *   ブレインのカード（runBrainAix）と P4.5 バナーの2か所だけ setShowTemplateModal(true)＝テンプレート一覧を開いていた。
   *   見積書は画像を読み取って自動計算する AIX なので、テンプレートの文面選択では送れない（金額の手打ち・AI 生成は NG）
   */
  const openEstimateFlow = () => {
    if (!selectedConversation) return;
    setShowAixMenu(false);
    setAixInspectLabel(null);
    setActiveAixFlow("estimate_sheet");
    const cid = selectedConversation.id;
    const cname = selectedConversation.customerName;
    if (!(activeTasks[cid] ?? []).some((t) => t.task_type === "estimate_sheet")) {
      fetch("/api/line-tasks", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: cid, task_type: "estimate_sheet", customer_name: cname }),
      }).then(async (r) => {
        const d = await r.json() as { ok: boolean; id?: string; created_at?: string };
        if (d.ok && d.id && d.created_at) setActiveTasks((prev) => {
          const ex = prev[cid] ?? [];
          if (ex.some((x) => x.task_type === "estimate_sheet")) return prev;
          return { ...prev, [cid]: [...ex, { id: d.id!, task_type: "estimate_sheet", created_at: d.created_at!, customer_name: cname }] };
        });
      }).catch(() => {});
    }
    setShowEstimatePicker(true);
  };

  const openAixDirect = async (type: AixActionType, skipAutoTemplate?: boolean) => {
    // AUTO-TEMPLATE: AIXボタン直押し時、win_rate順でキャッシュからベストテンプレートを自動選択
    if (!skipAutoTemplate) {
      const autoCategory = AIX_ACTION_META[type]?.templateCategory;
      if (autoCategory) {
        const matching = templateCache
          .filter((t) => t.category === autoCategory)
          .sort((a, b) => (b.win_rate ?? 0) - (a.win_rate ?? 0) || (b.use_count ?? 0) - (a.use_count ?? 0));
        const best = matching[0] ?? null;
        if (best) {
          setPendingTemplateSource({ id: best.id, name: best.label, category: best.category });
          setPendingTemplateStructure(best.structure ?? null);
          setPendingTemplateSample(best.text ?? null);
        } else {
          setPendingTemplateSource(null);
          setPendingTemplateStructure(null);
          setPendingTemplateSample(null);
        }
      } else {
        setPendingTemplateSource(null);
        setPendingTemplateStructure(null);
        setPendingTemplateSample(null);
      }
    }
    // 送付済み物件警告（property_send / property_recommendation 押下時）
    if ((type === "property_send" || type === "property_recommendation") && selectedConversation?.id) {
      const _sid = selectedConversation.id;
      const _pcId = selectedConversation.propertyCustomerId;
      let _sentProps = brainSentProperties[_sid];
      if (!_sentProps && _pcId) {
        try {
          const _res = await fetch(`/api/check-property-duplicate?property_customer_id=${encodeURIComponent(_pcId)}`);
          const _json = await _res.json();
          _sentProps = (_json.list ?? []) as Array<{property_name: string; room_no: string; sent_at: string}>;
          setBrainSentProperties((prev) => ({ ...prev, [_sid]: _sentProps! }));
        } catch { /* ignore */ }
      }
      if (_sentProps && _sentProps.length > 0) {
        const _names = _sentProps.slice(0, 5).map((p) => p.property_name + (p.room_no ? ` ${p.room_no}` : "")).join("、");
        setSentPropsAlert(`送付済み物件が${_sentProps.length}件あります: ${_names}${_sentProps.length > 5 ? "…" : ""}`);
      } else {
        setSentPropsAlert(null);
      }
    }
    // CHAIN-2: AIXボタンを押した瞬間に新しいチェーンセッションを開始
    if (selectedConversation?.id) startAixSession(selectedConversation.id);
    // H2: 採択率最高のサブモードをデフォルト選択としてセット（明示指定があればそちらを優先）
    applySubModeDefaults(type);
    setAixInitialFile(null);
    setAixModalType(type);
  };

  // 次アクション提案バナー経由でAIXを開く（paramsからaixInit系stateを初期化してから開く）
  const openAixWithParams = (type: AixActionType, params?: NextActionParams) => {
    // 2026-10-06 ⑫: 設備・管理会社について・代理契約・募集状況（管理会社）も選んだ状態で開く（旧は8種類だけで、設備の確認の約束が素の画面で開いた）
    const CP_OK = ["available", "interior_photo", "vacate_date", "mgmt_move_in", "mgmt_initial_cost", "mgmt_proxy", "mgmt_two_person", "mgmt_occupant", "mgmt_room_hold", "mgmt_floor_color", "mgmt_lifeline", "mgmt_guarantor", "mgmt_company", "mgmt_parking", "mgmt_pet", "mgmt_equipment", "mgmt_availability", "nearby_parking", "owner_other", "mgmt_screening", "mgmt_application_status", "mgmt_contract_terms", "mgmt_rent_negotiation", "mgmt_surroundings", "room_vacancies", "sent_equipment"] as const;
    if (params?.check_pattern && (CP_OK as readonly string[]).includes(params.check_pattern)) {
      setAixInitCheckPattern(params.check_pattern as (typeof CP_OK)[number]);
    }
    if (params?.send_mode === "normal" || params?.send_mode === "new_arrival" || params?.send_mode === "widen" || params?.send_mode === "alternative") {
      setAixInitSendMode(params.send_mode);
    }
    // 申込へ！: 提案バナー経由はモード選択の1タップを省いて直接開く。
    // 2026-10-02 竹内「こんなかんじじゃない。実際の言い回しを確認する。AIっぽい文となっている」:
    //   旧は必ず「申込誘導」で開いていた → お客様が申込を決めた番でも後押しの文（お気に召していただけて大変嬉しく…／入金で押さえ…）を作っていた。
    //   お客様が申込を決めた番は「申込確定」（実送信の『かしこまりました！！／〇〇号室お申込みさせていただきます』の2行）で開く（app/lib/apply-sub-mode.ts）
    if (type === "application_push") {
      const msgs = selectedConversation?.messages ?? [];
      let k = msgs.length;
      while (k > 0 && msgs[k - 1]?.sender === "customer") k--;
      const customerTurn = msgs.slice(k).map((m) => m.text ?? "").join("\n");
      const staffTexts = msgs.slice(Math.max(0, k - 12), k).filter((m) => m.sender === "staff").map((m) => m.text ?? "");
      setAixInitAppSubMode(decideApplySubMode({ customerText: customerTurn, recentStaffTexts: staffTexts }).mode);
    }
    if (params?.imageUrl) {
      // AixModalはmount時にinitialSendImagesを読むため、画像取得完了後に開く（失敗時はそのまま開く）
      void fetch(params.imageUrl)
        .then((r) => r.blob())
        .then((blob) => {
          setAixInitialSendImages([new File([blob], "customer_image.jpg", { type: blob.type || "image/jpeg" })]);
        })
        .catch(() => {})
        .finally(() => openAixDirect(type));
      return;
    }
    openAixDirect(type);
  };

  // 2026-09-24 竹内「（売上サポの）AIX で送るを押したら、AIX の物件ピックアップに選択した画像がセットされた状態にする」:
  //   売上サポは /?conv=<会話>&aix=property_send&pickup=<行ID>&batch=<バッチ> で来る。会話が開いたら、選んだ物件の資料画像
  //   （PDF 1ページ目＝弊社帯替え。元付の資料は API が返さない）を File にして AIX【物件ピックアップした】を開く。
  //   送り終えたら（onAfterSend）売上サポの行に「送った」印を付ける
  // sentImageUrls: AIX で実際に届いた画像の URL（mark_sent で sent_properties の行と結ぶ・2026-09-24）
  // handoffFiles: handoff でモーダルにセットした File（並びがピックアップの並び）。送る直前の並び（sentFiles）がそれと同じ File の時だけ
  //   image_urls を結ぶ（スタッフが外した・足した時は結ばず、画像の読み取りの記録に任せる・2026-09-24 反証）
  // 2026-09-25 竹内「チェックして1件だけなら物件オススメでセットされてトークに移る・複数なら物件ピックアップ」:
  //   aix=property_recommendation（1件）も受ける。物件オススメは資料1枚を「② 物件資料」にセットして開く（pickup-aix-handoff.ts）
  // handoffIds: handoffFiles と同じ並びの行 ID（画像を取れた行だけ）。sentFiles: 送る直前の File の並び（AixModal の onPropertySendFiles）
  //   → 送った印は planPickupMarkSent（pickup-aix-handoff.ts）が「セットした画像が送る直前に残っていた行」だけに付ける（2026-09-25 E2E の反証）
  const pickupHandoffRef = useRef<{ conv: string; ids: string; batch: string; aix: PickupAixType; acct?: string | null; done: boolean; sentImageUrls?: string[]; handoffFiles?: File[]; handoffIds?: number[]; handoffNames?: string[]; handoffRanks?: number[]; sentFiles?: File[] | null } | null>(null);
  useEffect(() => {
    try {
      const h = parsePickupAixHandoff(window.location.search);
      if (h) pickupHandoffRef.current = { ...h, done: false };
    } catch { /* 無視 */ }
  }, []);
  useEffect(() => {
    const h = pickupHandoffRef.current;
    // 2026-09-24 反証: 別の会話に移ったら handoff を捨てる（別のお客様で送った AIX の画像を売上サポの物件に結ばない）
    if (h && h.done && selectedConversation?.id !== h.conv) { pickupHandoffRef.current = null; return; }
    if (!h || h.done || selectedConversation?.id !== h.conv) return;
    runPickupHandoff(h);
  }, [selectedConversation?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 2026-12-08 竹内さん「新着物件のカードから送る」: カードの送るボタン → 売上サポの handoff と同じ流れ（物件の資料を入れて AIX の送る画面を開く・
  //   送った後の送った印も同じ）。新しい送り方は作らない。送るのは必ずスタッフ（開くだけ）
  const startCardHandoff = (action: CardSendAction, batchKey: string) => {
    const conv = selectedConversation?.id;
    if (!conv || action.ids.length === 0) return;
    const h = { conv, ids: action.ids.join(","), batch: batchKey, aix: action.aix as PickupAixType, acct: null, done: false };
    pickupHandoffRef.current = h;
    runPickupHandoff(h);
  };
  const nacTalkSend = { ...nacTalk, onSend: startCardHandoff };

  function runPickupHandoff(h: NonNullable<typeof pickupHandoffRef.current>) {
    h.done = true;
    // 2026-10-20 竹内さん（P1 f9d261d4・アカウントの取り違え）: AIX ツールが決めた会話のアカウントと開いた会話のアカウントが違えば、AIX をセットしない
    {
      const mismatch = handoffAccountMismatch(h.acct, selectedConversation?.account);
      if (mismatch) {
        console.warn(JSON.stringify({ tag: "pickup-aix:account-mismatch", conv: h.conv, acct: h.acct, opened: selectedConversation?.account ?? null }));
        pickupHandoffRef.current = null;
        try { window.history.replaceState(null, "", `/?conv=${encodeURIComponent(h.conv)}`); } catch { /* 無視 */ }
        window.alert(mismatch);
        return;
      }
    }
    void (async () => {
      try {
        const res = await fetch(`/api/property-pickups?ids=${encodeURIComponent(h.ids)}`, { cache: "no-store" });
        const json = await res.json() as { ok: boolean; items?: Array<{ id: number; rank: number; property_name: string; room_no: string | null; image_url: string | null }> };
        const files: File[] = [];
        const fileIds: number[] = [];
        const fileNames: string[] = [];
        // 2026-10-01: 行の rank（送った印の記録が URL を rank 順で結ぶ・並び替えて渡すため）。GET は画面の並び（👑 が先頭）で返す
        const fileRanks: number[] = [];
        for (const it of json.items ?? []) {
          if (!it.image_url) continue;
          try {
            const blob = await (await fetch(it.image_url)).blob();
            files.push(new File([blob], `${it.rank}_${it.property_name}${it.room_no ? `_${it.room_no}` : ""}.jpg`, { type: blob.type || "image/jpeg" }));
            fileIds.push(it.id);
            // 2026-09-27: 送った物件の名前（資料の文字のまま・号室付き）を台帳の物件送付の記録に渡す
            fileNames.push(`${it.property_name}${it.room_no ? ` ${it.room_no}` : ""}`);
            fileRanks.push(it.rank);
          } catch { /* その1枚は飛ばす */ }
        }
        // 物件オススメは1枚だけセットする（送った印もその1件）
        h.handoffFiles = h.aix === "property_recommendation" ? files.slice(0, 1) : files;
        h.handoffIds = h.aix === "property_recommendation" ? fileIds.slice(0, 1) : fileIds;
        h.handoffNames = h.aix === "property_recommendation" ? fileNames.slice(0, 1) : fileNames;
        h.handoffRanks = h.aix === "property_recommendation" ? fileRanks.slice(0, 1) : fileRanks;
        if (h.aix === "property_recommendation" && files[0]) {
          // 物件オススメ: 1件の資料をセットして開く（ピッカーの「新規／継続…」は通さない＝売上サポで選んだ一番オススメの1件）
          setAixInitialPickupType(null);
          setAixInitialIsNewArrival(false);
          setActiveAixFlow("property_recommendation");
          await openAixDirect("property_recommendation");
          // 2026-09-27: 物件オススメにも行 ID を渡す（サーバーが資料の入居時期を読む・「即入居」が資料と合わない時は注意）
          setAixInitialPickupIds(fileIds.slice(0, 1));
          setAixInitialFile(files[0]);
          return;
        }
        if (files.length) {
          // 2026-09-24: 画像と同じ並びの行 ID（AIX が今回の物件の間取り・家賃を知るため）
          setAixInitialPickupIds(fileIds);
          setAixInitialSendImages(files);
        }
      } catch (e) {
        console.warn("[pickup→AIX] 画像を取れない:", e);
      } finally {
        if (h.aix === "property_recommendation") {
          // 画像が取れなかった時も物件オススメは開く（スタッフが資料を選べる）。取れた時は上で開き済み
          if (!h.handoffFiles?.length) { setActiveAixFlow("property_recommendation"); void openAixDirect("property_recommendation"); }
        } else {
          // 2026-09-24: 画面の状態（activeAixFlow）を自分で立てる。ページを開き直して来る handoff は通常の入口を通らないので、
          //   立てないと送った画像に aix_type が付かず、読み取りの経路が staff_image / vision に落ちていた（YUMA の3回が全部 vision）
          setActiveAixFlow("property_send");
          void openAixDirect("property_send");
        }
        try { window.history.replaceState(null, "", `/?conv=${encodeURIComponent(h.conv)}`); } catch { /* 無視 */ }
      }
    })();
  }

  // 2026-10-01 竹内「見積書きかれたら…見積書のツールのところに連携」: 見積書作成（/estimate?conv=…）で作った見積書の画像を持って戻る
  //   /?conv=<会話>&est_img=<Blob の URL>&est_aix=estimate_sheet|property_recommendation → 会話が開いたら AIX にセットして開く（送るのはスタッフ）
  const estimateReturnRef = useRef<{ conv: string; img: string; aix: "estimate_sheet" | "property_recommendation"; done: boolean } | null>(null);
  useEffect(() => {
    try {
      const r = parseEstimateReturn(window.location.search);
      if (r) estimateReturnRef.current = { conv: r.conversationId, img: r.imageUrl, aix: r.aix, done: false };
    } catch { /* 無視 */ }
  }, []);
  useEffect(() => {
    const r = estimateReturnRef.current;
    if (!r || r.done || selectedConversation?.id !== r.conv) return;
    r.done = true;
    void (async () => {
      try {
        const blob = await (await fetch(r.img)).blob();
        const file = new File([blob], `見積書_${Date.now()}.png`, { type: blob.type || "image/png" });
        if (r.aix === "property_recommendation") {
          setAixInitialEstimateFile(file);
          setActiveAixFlow("property_recommendation");
          await openAixDirect("property_recommendation");
        } else {
          setAixInitEstimateMulti(false);
          setActiveAixFlow("estimate_sheet");
          setAixInitialFile(file);
          setAixModalType("estimate_sheet");
        }
      } catch (e) {
        console.warn("[estimate→AIX] 画像を取れない:", e);
      } finally {
        try { window.history.replaceState(null, "", `/?conv=${encodeURIComponent(r.conv)}`); } catch { /* 無視 */ }
      }
    })();
  }, [selectedConversation?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 2026-12-16 作業員W4（竹内さん「AIX物件確認したまでおこなう」KB ad4efacc 案1）: AIX ツールのトークで持ち込み物件の印を押した
  //   /?conv=<会話>&open_aix=property_check_result → 会話が開いたら AIX【物件確認した】を開く（物件名は AIX の側が持ち込みの台帳から入れる・送るのはスタッフ）
  const openAixLinkRef = useRef<{ conv: string; aix: OpenAixType; done: boolean } | null>(null);
  useEffect(() => {
    try {
      const r = parseOpenAixLink(window.location.search);
      if (r) openAixLinkRef.current = { ...r, done: false };
    } catch { /* 無視 */ }
  }, []);
  useEffect(() => {
    const r = openAixLinkRef.current;
    if (!r || r.done || selectedConversation?.id !== r.conv) return;
    r.done = true;
    setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow(r.aix); void openAixDirect(r.aix);
    try { window.history.replaceState(null, "", `/?conv=${encodeURIComponent(r.conv)}`); } catch { /* 無視 */ }
  }, [selectedConversation?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 物件オススメ専用ピッカー（新規/追客/新着1件を選択してからAIXを開く）
  const openPropertyRecommendationPicker = (via: "direct" | "withImage") => {
    propertyPickerOpenFnRef.current = via;
    setAixInitialIsNewArrival(false);
    setAixInitialPickupType(null);
    setShowPropertyPicker(true);
  };

  const handlePropertyPickerSelect = (pickupType: "新規ピックアップ" | "継続ピックアップ" | "条件広げピックアップ" | "新着1件" | "代替ピックアップ" | "現状伝えて1件") => {
    setShowPropertyPicker(false);
    setAixInitialPickupType(pickupType);
    setAixInitialIsNewArrival(pickupType === "新着1件");
    // 訴求シナリオ判定用に会話単位でも保持（AixModalクローズで aixInitialPickupType がリセットされた後の
    // post_aix テンプレ生成でも「代替ピックアップだった」文脈を aix-template-generate へ渡せるようにする）
    if (selectedConversation?.id) lastPickupTypeByConvRef.current.set(selectedConversation.id, pickupType);
    setShowAixMenu(false);
    setAixInspectLabel(null);
    setActiveAixFlow("property_recommendation");
    if (propertyPickerOpenFnRef.current === "withImage") {
      openAixWithImagePicker("property_recommendation");
    } else {
      openAixDirect("property_recommendation");
    }
  };

  // 内覧前の日時をviewingsテーブル・会話履歴から自動補完
  const autoFillGreetingDateTime = async () => {
    if (!selectedConversation) return;
    setGreetingViewingAutoFilling(true);
    try {
      // 1. viewingsテーブルで予約済みの内覧を確認
      const jstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
      const todayStr = `${jstNow.getUTCFullYear()}-${String(jstNow.getUTCMonth() + 1).padStart(2, "0")}-${String(jstNow.getUTCDate()).padStart(2, "0")}`;
      const { data: viewingRow } = await supabase
        .from("viewings")
        .select("viewing_date, viewing_time")
        .eq("conversation_id", selectedConversation.id)
        .eq("status", "scheduled")
        .gte("viewing_date", todayStr)
        .order("viewing_date", { ascending: true })
        .limit(1)
        .maybeSingle();
      if ((viewingRow as { viewing_date?: string } | null)?.viewing_date) {
        setGreetingViewingDate((viewingRow as { viewing_date: string; viewing_time?: string }).viewing_date);
        if ((viewingRow as { viewing_time?: string }).viewing_time) {
          setGreetingViewingTime((viewingRow as { viewing_time: string }).viewing_time);
        }
        setGreetingViewingAutoFilling(false);
        return;
      }
      // 2. 会話履歴からAIで日時抽出
      // 発言の時刻を必ず渡す（前日の「明日10:30に」を翌日に読んで +1 日ずらさないため・YUYA 事例 2026-09-16）
      const recentMsgs = (selectedConversation.messages || [])
        .slice(-15)
        .map((m) => ({ sender: m.sender, text: m.text || "", rawCreatedAt: (m as { rawCreatedAt?: string; created_at?: string }).rawCreatedAt || (m as { created_at?: string }).created_at || "" }));
      const res = await fetch("/api/aix/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "extract_datetime",
          conversation_id: selectedConversation.id,
          recent_messages: recentMsgs,
        }),
      });
      const json = await res.json() as { ok: boolean; date?: string; time?: string };
      if (json.date) {
        // "7/3（金）" → "2026-07-03" に変換
        const match = json.date.match(/(\d+)\/(\d+)/);
        if (match) {
          const month = parseInt(match[1]);
          const day = parseInt(match[2]);
          const year = jstNow.getUTCFullYear();
          const candidate = new Date(year, month - 1, day);
          const today = new Date(jstNow.getUTCFullYear(), jstNow.getUTCMonth(), jstNow.getUTCDate());
          const finalYear = candidate < today ? year + 1 : year;
          setGreetingViewingDate(`${finalYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
        }
      }
      if (json.time) setGreetingViewingTime(json.time);
    } catch {
      // 失敗時は空のまま（手動入力で対応）
    }
    setGreetingViewingAutoFilling(false);
  };

  // 内覧前・後挨拶を生成してreplyDraftに反映
  // 内覧後を選んだ時: 直近3日に入れた内覧の内容があれば入力欄に戻す（作り直しで入力が消えない・同じ内容を二重に保存しない）
  const prefillGreetingViewingReport = async (conversationId: string) => {
    setGreetingViewingReport(""); setGreetingViewingTaps({});
    setGreetingViewingReportSaved(null);
    try {
      const r = await fetch(`/api/viewing-report?conversation_id=${encodeURIComponent(conversationId)}`, { headers: INTERNAL_AUTH_HEADER });
      const d = await r.json() as { ok?: boolean; report?: { report: string; reportedAt: string } | null };
      if (!d.ok || !d.report) return;
      if (Date.now() - Date.parse(d.report.reportedAt) > 3 * 86_400_000) return;
      if (selectedIdRef.current !== conversationId) return;
      if (staffCaptureUiEnabled()) {
        // 保存した内容のタップの行はタップに戻し、残りを自由入力に（作り直しで重ならない）
        const parsed = parseViewingReport(d.report.report);
        setGreetingViewingTaps((cur) => (Object.keys(cur).length ? cur : parsed.taps));
        setGreetingViewingReport((cur) => cur || parsed.free);
      } else {
        setGreetingViewingReport((cur) => cur || d.report!.report);
      }
      setGreetingViewingReportSaved(d.report.report);
    } catch { /* 初期値が入らないだけ */ }
  };

  const handleGreetingViewingGenerate = async () => {
    if (!selectedConversation || !greetingViewingMode) return;
    setGreetingViewingGenerating(true);
    try {
      const recentMsgs = (selectedConversation.messages || [])
        .slice(-15)
        .map((m) => ({ sender: m.sender, text: m.text || "", rawCreatedAt: (m as { created_at?: string }).created_at || "" }));

      // 内覧前かつ日付あり → viewingsテーブルに登録（アナウンス用）
      if (greetingViewingMode === "before" && greetingViewingDate) {
        fetch("/api/viewings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversation_id: selectedConversation.id,
            customer_name: selectedConversation.customerName,
            viewing_date: greetingViewingDate,
            viewing_time: greetingViewingTime || undefined,
          }),
        }).catch(console.error);
      }

      // 内覧後 → 内覧の内容をその日の内覧の記録に書く（実施済みにする）。生成とは別に保存する（下書きを消しても内覧の事実は残る）
      // 2026-10-14（37af1885）: タップの結果（内覧の結果・気に入った点・気になった点・次の動き）を内覧の内容の頭に組む
      const reportText = greetingViewingMode === "after"
        ? (staffCaptureUiEnabled() ? composeViewingReport(greetingViewingTaps, greetingViewingReport) : greetingViewingReport).trim()
        : "";
      const reportSave = reportText && reportText !== greetingViewingReportSaved
        ? fetch("/api/viewing-report", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
            body: JSON.stringify({
              conversation_id: selectedConversation.id,
              customer_name: selectedConversation.customerName,
              report: reportText,
              ...(greetingViewingPropertyInput.trim() ? { property_name: greetingViewingPropertyInput.trim() } : {}),
            }),
          }).then(async (r): Promise<string | null> => {
            const d = await r.json().catch(() => ({})) as { ok?: boolean; error?: string };
            return !r.ok || !d.ok ? (d.error ?? `HTTP ${r.status}`) : null;
          }).catch((e: unknown) => (e instanceof Error ? e.message : String(e)))
        : null;

      // 2026-10-14（37af1885）: 保存を待ってから文を作る（旧は保存と生成が同時に走り、作る文の材料に内覧の内容が届かない事があった）
      //   fix(review): 保存が遅い時に挨拶の生成を止めない（8秒で先へ・保存は裏で続き、結果は下の await で拾う）
      if (reportSave && staffCaptureUiEnabled()) await Promise.race([reportSave, new Promise<void>((res) => setTimeout(res, 8000))]);

      const afterTypeForApi = greetingViewingAfterType === "confirm"
        ? (greetingViewingConfirmType === "estimate" ? "confirm_estimate" : "confirm_freeword")
        : greetingViewingAfterType === "search"
          ? (greetingViewingSearchType === "new" ? "search_new" : greetingViewingSearchType === "expand" ? "search_expand" : "search_change")
          : greetingViewingAfterType ?? undefined;

      const res = await fetch("/api/aix/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "greeting_viewing",
          sub_mode: greetingViewingMode,
          ...(greetingViewingDate ? { viewing_date: greetingViewingDate } : {}),
          ...(greetingViewingTime ? { viewing_time: greetingViewingTime } : {}),
          ...(afterTypeForApi ? { after_type: afterTypeForApi } : {}),
          ...(greetingViewingPropertyInput ? { property_label: greetingViewingPropertyInput } : {}),
          ...(greetingViewingFreeword ? { freeword: greetingViewingFreeword } : {}),
          customer_name: selectedConversation.customerName,
          conversation_id: selectedConversation.id,
          recent_messages: recentMsgs,
        }),
      });

      const data = await res.json() as { ok: boolean; message_text?: string };
      if (data.ok && data.message_text) {
        setReplyDraft(data.message_text);
        aiDraftRef.current = data.message_text;
        setDisplaySource("ai_draft");
        // 送った時に AIX【内覧挨拶】として記録する（executeSend）。app_sub_mode に内覧前／内覧後の選択を残す
        greetingViewingPendingRef.current = {
          convId: selectedConversation.id,
          generated: data.message_text,
          subMode: greetingViewingMode === "before" ? "before" : `after${afterTypeForApi ? `:${afterTypeForApi}` : ""}`,
        };
      }
      if (reportSave) {
        const saveErr = await reportSave;
        if (saveErr) window.alert(`内覧の内容を保存できませんでした（${saveErr}）。もう一度「内覧後」から保存してください`);
        else setGreetingViewingReportSaved(reportText);
      }

      // 内覧前挨拶を生成した時点で inspection.done=true を直接セット（fire-and-forget）
      // キャンセル後に customer-summary が再実行されると AI がキャンセルを検知して false に戻す
      if (greetingViewingMode === "before" && selectedConversation.propertyCustomerId) {
        const _pcId = selectedConversation.propertyCustomerId;
        void (async () => {
          try {
            const { data: _pcRow } = await supabase
              .from("property_customers")
              .select("ai_summary_json")
              .eq("id", _pcId)
              .maybeSingle();
            if (!_pcRow) return;
            const _existing = ((_pcRow as Record<string, unknown>).ai_summary_json ?? {}) as Record<string, unknown>;
            const _existingInspection = ((_existing.inspection ?? {}) as Record<string, unknown>);
            const _existingActions = (_existing.our_actions ?? []) as string[];
            const _newActions = ["内覧前挨拶", ..._existingActions].slice(0, 3);
            await supabase
              .from("property_customers")
              .update({
                ai_summary_json: {
                  ..._existing,
                  inspection: { ..._existingInspection, requested: true, done: true },
                  our_actions: _newActions,
                },
              })
              .eq("id", _pcId);
          } catch { /* ignore - 本体フローに影響させない */ }
        })();
      }

      setShowGreetingViewingPicker(false);
      setGreetingViewingMode(null);
      setGreetingViewingDate("");
      setGreetingViewingTime("");
      setGreetingViewingAfterType(null);
      setGreetingViewingConfirmType(null);
      setGreetingViewingSearchType(null);
      setGreetingViewingPropertyInput("");
      setGreetingViewingFreeword("");
      setGreetingViewingReport(""); setGreetingViewingTaps({});
      setGreetingViewingReportSaved(null);
    } catch (err) {
      console.error("[greetingViewing]", err);
    } finally {
      setGreetingViewingGenerating(false);
    }
  };

  // 内覧・申込: ワンタップで生成→下書き反映→確認ダイアログ表示
  const triggerAixOneTap = async (action: "viewing_invite" | "application_push") => {
    if (!selectedConversation?.id) return;
    try {
      setGenerating(true);
      setError("");
      const recentMessages = selectedConversation.messages
        .slice(-20)
        .map((m) => ({ sender: m.sender, text: m.text || "" }));

      let calendarInfoStr: string | undefined;
      if (action === "viewing_invite") {
        try {
          // 2026-09-16 竹内（𝒮 さん事例）: お客様が日にちを1日だけ指定していれば、その日の空き時間を全部。
          //   こちらから日にちを出す日は1日1つ（旧: カレンダーの空き枠を全部そのまま渡していた）
          const req = requestedViewingDatesFromMessages(recentMessages);
          const { infoString } = await fetchCalendarSlots(supabase, req.map((r) => r.ymd));
          calendarInfoStr = limitSlotsPerDay(infoString, req.length === 1 ? req.map((r) => r.md) : []);
        } catch {
          // カレンダー取得失敗は無視して続行
        }
      }

      // 申込へ！: 直近会話から内覧済みかどうかを判定
      let viewingDone: boolean | undefined;
      if (action === "application_push") {
        const viewingKeywords = ["お越しいただき", "お越し頂き", "内覧", "ご案内させて頂きまし", "ご案内いたしまし", "本日は遠い中"];
        viewingDone = recentMessages.some(
          (m) => m.sender === "staff" && viewingKeywords.some((kw) => m.text.includes(kw))
        );
      }

      const res = await fetch("/api/aix/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          account: selectedConversation.account,
          customer_name: selectedConversation.customerName,
          conversation_id: selectedConversation.id,
          recent_messages: recentMessages,
          ...(calendarInfoStr ? { calendar_info: calendarInfoStr } : {}),
          ...(viewingDone !== undefined ? { viewing_done: viewingDone } : {}),
        }),
      });
      const data = await res.json() as { ok: boolean; message_text?: string; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || "生成に失敗しました");
      const draft = data.message_text || "";
      setReplyDraft(draft);
      aiDraftRef.current = draft;
      setShowSendConfirm(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成に失敗しました");
    } finally {
      setGenerating(false);
    }
  };

  const onAixImageSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !pendingAixTypeRef.current) return;
    setAixInitialFile(file);
    setAixModalType(pendingAixTypeRef.current);
    pendingAixTypeRef.current = null;
    if (aixFileInputRef.current) aixFileInputRef.current.value = "";
  };

  const onAixMultiImagesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setAixInitialPickupIds([]); // 手で選んだ画像は売上サポの行と結ばない
    setAixInitialSendImages(files);
    setAixModalType("property_send");
    if (aixMultiFileInputRef.current) aixMultiFileInputRef.current.value = "";
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (listRef.current && listRef.current.scrollTop === 0) {
      setPullStartY(e.touches[0].clientY);
    }
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (pullStartY > 0 && e.touches[0].clientY - pullStartY > 60) {
      setIsPulling(true);
    }
  };
  const handleTouchEnd = () => {
    if (isPulling) fetchConversationsAndMessages();
    setPullStartY(0);
    setIsPulling(false);
  };

  // チャット画面：右スワイプで一覧に戻る（LINEと同じ挙動・画面全体対応）
  const onChatTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement;
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable) {
      chatSwipeStart.current = null;
      return;
    }
    chatSwipeStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    setChatSwipeDelta(0);
  };
  const onChatTouchMove = (e: React.TouchEvent) => {
    if (!chatSwipeStart.current) return;
    const dx = e.touches[0].clientX - chatSwipeStart.current.x;
    const dy = e.touches[0].clientY - chatSwipeStart.current.y;
    // 右スワイプかつ水平が支配的なときだけ追跡（縦スクロールとの誤判定防止）
    if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.5 && dx > 8) {
      e.stopPropagation();
      setChatSwipeDelta(dx);
    }
  };
  const onChatTouchEnd = (e: React.TouchEvent) => {
    // 右に90px以上スワイプ → 一覧へ戻る
    if (chatSwipeDelta > 90) {
      // スワイプ後の合成クリック・タッチ（BottomNavリンク等）を500ms間ブロック
      swipeBlockClickRef.current = true;
      setTimeout(() => { swipeBlockClickRef.current = false; }, 500);
      e.preventDefault();
      setMobileView("list");
    }
    chatSwipeStart.current = null;
    setChatSwipeDelta(0);
  };

  const openConversation = (conversationId: string) => {
    setSelectedId(conversationId);
    setMobileView("chat");
    setActiveAixFlow(null);
  };

  const showListOnMobile = mobileView === "list";
  const showChatOnMobile = mobileView === "chat";

  // ── チャット内 条件編集保存 ──────────────────────────────────────────────────
  const saveChatCondEdit = async () => {
    if (!chatCondEditId || !chatCondEditFields || chatCondEditSaving) return;
    setChatCondEditSaving(true);
    const patch = {
      id: chatCondEditId,
      desired_area: chatCondEditFields.desired_area || null,
      floor_plan: chatCondEditFields.floor_plan || null,
      rent_min: chatCondEditFields.rent_min ? Number(chatCondEditFields.rent_min) * 10000 : null,
      rent_max: chatCondEditFields.rent_max ? Number(chatCondEditFields.rent_max) * 10000 : null,
      walk_minutes: chatCondEditFields.walk_minutes ? Number(chatCondEditFields.walk_minutes) : null,
      building_age: chatCondEditFields.building_age ? Number(chatCondEditFields.building_age) : null,
      move_in_time: chatCondEditFields.move_in_time || null,
      preferences: chatCondEditFields.preferences || null,
      ng_points: chatCondEditFields.ng_points || null,
      other_requests: chatCondEditFields.other_requests || null,
    };
    const res = await fetch("/api/property-customers", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
    if (res.ok) {
      const updated = await res.json() as PropertyCustomerRow;
      setLinkedCustomerMap((prev) => {
        const next = { ...prev };
        for (const [convId, entry] of Object.entries(next)) {
          if (entry.id === chatCondEditId) {
            const merged = { ...entry.rawData, ...updated } as PropertyCustomerRow;
            next[convId] = { ...entry, conditions: formatConditions(merged), rawData: merged, additional_conditions: merged.additional_conditions ?? null,
              structured: { move_in_time: merged.move_in_time ?? null, rent_max: merged.rent_max ?? null, desired_area: merged.desired_area ?? null, walk_minutes: merged.walk_minutes ?? null, floor_plan: merged.floor_plan ?? null, initial_cost_limit: merged.initial_cost_limit ?? null, building_age: merged.building_age ?? null, other_requests: merged.other_requests ?? merged.preferences ?? null } };
          }
        }
        return next;
      });
    }
    setChatCondEditOpen(false); setChatCondEditId(null); setChatCondEditFields(null); setChatCondEditSaving(false);
  };

  // ── チャット内 条件追加保存 ──────────────────────────────────────────────────
  const saveChatCondAdd = async () => {
    if (!chatCondAddId || !chatCondAddText.trim() || chatCondAddSaving) return;
    setChatCondAddSaving(true);
    const lc = Object.values(linkedCustomerMap).find((e) => e.id === chatCondAddId);
    const existing = lc?.additional_conditions || "";
    const d = new Date();
    const ds = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
    const newEntry = `【${ds} 追加】${chatCondAddText.trim()}`;
    const newVal = existing ? existing + "\n" + newEntry : newEntry;
    const res = await fetch("/api/property-customers", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: chatCondAddId, additional_conditions: newVal }) });
    if (res.ok) {
      setLinkedCustomerMap((prev) => {
        const next = { ...prev };
        for (const [convId, entry] of Object.entries(next)) {
          if (entry.id === chatCondAddId) {
            const merged = { ...entry.rawData, additional_conditions: newVal } as PropertyCustomerRow;
            next[convId] = { ...entry, conditions: formatConditions(merged), rawData: merged, additional_conditions: newVal };
          }
        }
        return next;
      });
    }
    setChatCondAddOpen(false); setChatCondAddId(null); setChatCondAddText(""); setChatCondAddSaving(false);
  };

  return (
    <main
      className="overflow-hidden bg-[#111b21]"
      style={{
        position: "fixed",
        top: `${viewportTop}px`,
        left: 0,
        right: 0,
        height: viewportHeight ? `${viewportHeight}px` : "100dvh",
        WebkitTextSizeAdjust: "100%",
        touchAction: "manipulation",
      }}
    >
      <StaffDeviceWriterBar authHeader={INTERNAL_AUTH_HEADER} />
      <div className="mx-auto flex h-full w-full max-w-[1600px] overflow-hidden bg-white shadow-2xl">
        <aside
          className={`${
            showListOnMobile ? "flex" : "hidden"
          } w-full flex-col bg-white md:flex md:w-[390px] md:min-w-[390px] md:border-r md:border-[#dfe5e7]`}
          style={{ paddingBottom: "52px" }}
        >
          <div className="border-b border-[#e9edef] bg-white px-3 pb-1.5 pt-[max(10px,env(safe-area-inset-top))]">
            {/* ステータスフィルター（上段）＋ハンバーガー左上 */}
            <div className="relative flex items-center justify-center mb-1.5">
              {/* 左端: ハンバーガー＋管理ツール切替 */}
              <div className="absolute left-0 flex items-center gap-1.5">
                <button
                  onClick={() => setShowHamburgerMenu(true)}
                  className="flex flex-col gap-[4px] px-1 py-1"
                >
                  <span className="block h-[2px] w-[18px] rounded-full bg-[#555]" />
                  <span className="block h-[2px] w-[18px] rounded-full bg-[#555]" />
                  <span className="block h-[2px] w-[18px] rounded-full bg-[#555]" />
                </button>
                {/* 申込管理ツール（sumora-screening-admin）へ同じウィンドウで切り替え。
                    遷移先は管理ツール PWA の manifest start_url と同じページ（ルートはダッシュボードになるため） */}
                <a
                  href="https://sumora-screening-admin.vercel.app/line-management"
                  className="rounded-lg border border-[#1565C0]/40 bg-[#e8f4fd] px-2 py-0.5 text-[11px] font-black leading-tight text-[#1565C0] active:opacity-60"
                  title="申込管理ツールへ切り替え"
                >
                  管理ツール
                </a>
              </div>
              {/* 右端ボタン群 */}
              <div className="absolute right-0 flex items-center">
                {/* AIX送信対象フィルター: トーク一覧を AIX バッジが付く顧客だけに絞る（もう一度押すと解除） */}
                <button
                  onClick={() => { setStatusFilter((prev) => prev === "aix_target" ? "all" : "aix_target"); setShowGroupFilter(false); }}
                  className="relative flex items-center justify-center px-2 py-1 mr-0.5"
                  title="AIXで送る必要があるお客様だけ表示"
                >
                  <span className={`rounded-lg border px-2 py-0.5 text-[11px] font-black leading-tight ${
                    statusFilter === "aix_target"
                      ? "border-[#7C3AED] bg-[#7C3AED] text-white"
                      : "border-[#1565C0]/40 bg-[#e8f4fd] text-[#1565C0]"
                  }`}>
                    AIX
                  </span>
                  {aixTargetCount > 0 && statusFilter !== "aix_target" && (
                    <span className="absolute right-0.5 top-0 h-2 w-2 rounded-full bg-[#7C3AED]" />
                  )}
                </button>
                {/* 要対応フィルターボタン（鈴木担当） */}
                <button
                  onClick={() => { setStatusFilter((prev) => prev === "flagged" ? "all" : "flagged"); setShowGroupFilter(false); }}
                  className="relative flex items-center justify-center p-1"
                  title="要対応リスト（鈴木担当）"
                >
                  <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
                    <circle cx="13" cy="13.5" r="10.5"
                      fill={statusFilter === "flagged" ? "#fff0f0" : "transparent"}
                      stroke={statusFilter === "flagged" ? "#ef4444" : "#aaaaaa"}
                      strokeWidth="1.8"
                    />
                    <circle cx="9.8" cy="12" r="1.3" fill={statusFilter === "flagged" ? "#ef4444" : "#aaaaaa"}/>
                    <circle cx="16.2" cy="12" r="1.3" fill={statusFilter === "flagged" ? "#ef4444" : "#aaaaaa"}/>
                    <path d="M9.5 15.5 Q13 19 16.5 15.5" stroke={statusFilter === "flagged" ? "#ef4444" : "#aaaaaa"} strokeWidth="1.5" fill="none" strokeLinecap="round"/>
                    <path d="M21 3.5 L21.55 5.2 L23.2 5.7 L21.55 6.2 L21 7.9 L20.45 6.2 L18.8 5.7 L20.45 5.2 Z"
                      fill={statusFilter === "flagged" ? "#ef4444" : "#cccccc"}
                    />
                  </svg>
                  {attentionConvIds.size > 0 && statusFilter !== "flagged" && (
                    <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-red-500" />
                  )}
                </button>
                {/* AI検索ボタン / Brainビュー */}
                <button
                  onClick={() => {
                    // Fix 3: (1) まず現在の conversations state から即座に表示
                    const flagged = conversations.filter((c) => c.lastSender === "customer");
                    setBrainConversations(flagged);
                    setShowBrainView(true);
                    // Fix 3: (2) バックグラウンドで /api/brain/list を叩き、最新の suggested_aix_meta をマージ
                    setBrainLoading(true);
                    // FIX P2: 全件自動処理 — 未処理が残っている限り最大5回繰り返し取得
                    const fetchBrain = (iter: number) => {
                      fetch("/api/brain/list")
                        .then((r) => (r.ok ? r.json() : null))
                        .then((list: Array<{ id: string; suggested_aix_meta: { action: string; note: string; source?: string; enforcement_level?: "required" | "recommended" | "optional"; closing_strategy?: string; next_steps?: string[]; reply_mode?: "aix" | "auto_reply" } | null }> | null) => {
                          if (!list) return;
                          setBrainConversations((prev) =>
                            prev.map((c) => {
                              const fresh = list.find((r) => r.id === c.id);
                              if (!fresh) return c;
                              // 診断修正: サーバーが null（=分析中 or「今は何も提案しない」が正解）の場合に
                              // 古いローカル値（viewing_invite等）へフォールバックしない。null はそのまま反映する
                              return { ...c, suggestedAixMeta: fresh.suggested_aix_meta ?? null };
                            })
                          );
                          // まだ未処理エントリがあれば3秒後に次のバッチを取得（最大5回）
                          if (iter < 5 && list.some((item) => !item.suggested_aix_meta)) {
                            setTimeout(() => fetchBrain(iter + 1), 3000);
                          }
                        })
                        .catch(() => { /* ネットワークエラーは無視。state は既に populated */ })
                        .finally(() => { if (iter === 1) setBrainLoading(false); });
                    };
                    fetchBrain(1);
                  }}
                  className="flex items-center justify-center p-1"
                  title="AIX-META"
                >
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
                    <circle cx="10" cy="10" r="7" stroke={aixSearchMode ? "#06C755" : "#aaaaaa"} strokeWidth="2.5"/>
                    <line x1="15.2" y1="15.2" x2="21" y2="21" stroke={aixSearchMode ? "#06C755" : "#aaaaaa"} strokeWidth="2.8" strokeLinecap="round"/>
                    <text x="10" y="10" textAnchor="middle" dominantBaseline="central" fontSize="6.5" fontWeight="bold" fill={aixSearchMode ? "#06C755" : "#aaaaaa"}>AI</text>
                  </svg>
                </button>
              </div>
              {(() => {
                const lbl = statusFilter === "all" ? "すべて" : statusFilter === "flagged" ? "要対応" : statusFilter === "aix_target" ? "AIX送信" : (DETAIL_STATUSES.find((s) => s.key === statusFilter)?.label ?? "すべて");
                const fs = lbl.length >= 5 ? "text-[10px]" : lbl.length >= 4 ? "text-[11px]" : "text-[12px]";
                return (
                  <button
                    onClick={() => setShowGroupFilter((v) => !v)}
                    className={`flex items-center gap-0.5 ${fs} font-bold transition-all`}
                    style={{ color: "#111b21" }}
                  >
                    {lbl}
                    <span className="text-[9px] text-[#aaa]">{showGroupFilter ? "▲" : "▼"}</span>
                  </button>
                );
              })()}
              {showGroupFilter && (
                <div className="absolute top-full z-30 mt-1 w-44 overflow-hidden rounded-2xl border border-[#d1d7db] bg-white shadow-xl">
                  <button
                    onClick={() => { setStatusFilter("all"); setShowGroupFilter(false); }}
                    className={`flex w-full items-center gap-2 px-4 py-2 text-left text-[13px] font-medium border-b border-[#f0f2f5] ${statusFilter === "all" ? "text-[#2196F3]" : "text-[#111b21]"}`}
                  >
                    <span className="h-2.5 w-2.5 rounded-full bg-gray-300" />
                    すべて
                  </button>
                  <button
                    onClick={() => { setStatusFilter("hot_flag"); setShowGroupFilter(false); }}
                    className={`flex w-full items-center gap-2 px-4 py-2 text-left text-[13px] font-medium border-b border-[#f0f2f5] ${statusFilter === "hot_flag" ? "text-[#2196F3]" : "text-[#111b21]"}`}
                  >
                    <span className="text-base leading-none">🔥</span>
                    あついお客さん
                    {hotConvIds.size > 0 && (
                      <span className="ml-auto text-[11px] font-bold text-orange-500">{hotConvIds.size}</span>
                    )}
                  </button>
                  <button
                    onClick={() => { setStatusFilter("flagged"); setShowGroupFilter(false); }}
                    className={`flex w-full items-center gap-2 px-4 py-2 text-left text-[13px] font-medium border-b border-[#f0f2f5] ${statusFilter === "flagged" ? "text-[#2196F3]" : "text-[#111b21]"}`}
                  >
                    <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
                    要対応
                    {attentionConvIds.size > 0 && (
                      <span className="ml-auto text-[11px] font-bold text-orange-500">{attentionConvIds.size}</span>
                    )}
                  </button>
                  {DETAIL_STATUSES.map((s) => (
                    <button
                      key={s.key}
                      onClick={() => { setStatusFilter(s.key); setShowGroupFilter(false); }}
                      className={`flex w-full items-center gap-2 px-4 py-2 text-left text-[13px] font-medium border-b border-[#f0f2f5] last:border-b-0 ${statusFilter === s.key ? "text-[#2196F3]" : "text-[#111b21]"}`}
                    >
                      <span className={`h-3 w-3 rounded-full ${s.dot}`} />
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 検索バー（スリム） */}
            <div className="flex items-center gap-2 rounded-2xl bg-[#f0f2f5] px-3 py-1.5">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (!aixSearchMode) { setAiSearchIds(null); setAiSearchMessageIds({}); }
                }}
                onKeyDown={(e) => { if (e.key === "Enter" && aixSearchMode) handleAiSearch(); }}
                placeholder={aixSearchMode ? "AIで検索（Enterで実行）" : "検索"}
                className={`min-w-0 flex-1 bg-transparent text-[13px] outline-none ${aixSearchMode ? "text-[#1565C0] font-medium placeholder:text-[#4BA8E8]" : "text-[#111b21] placeholder:text-[#aaa]"}`}
              />
              {aixSearchMode && aiSearchLoading && (
                <span className="shrink-0 text-[12px] text-[#4BA8E8] font-bold">…</span>
              )}
              {(searchQuery || aiSearchIds !== null || aixSearchMode) && (
                <button
                  onClick={() => { setSearchQuery(""); setAiSearchIds(null); setAiSearchMessageIds({}); setAixSearchMode(false); }}
                  className="shrink-0 text-[#aaa] text-sm"
                >✕</button>
              )}
            </div>

          </div>

          {/* アカウント名（検索欄とトーク一覧の間・左揃え） */}
          <div
            ref={listRef}
            className="flex-1 overflow-y-auto bg-white"
            onScroll={handleListScroll}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          >
            {isPulling && (
              <div className="py-2 text-center text-xs text-[#2196F3]">↓ 離して更新</div>
            )}
            {aiSearchIds !== null && (
              <div className="flex items-center gap-2 border-b border-[#d1d7db] bg-blue-50 px-4 py-2">
                <span className="text-[11px] font-bold text-[#2196F3]">✨ AI検索結果</span>
                <span className="text-[11px] text-[#667781]">「{searchQuery}」— {filteredConversations.length}件</span>
                <button
                  onClick={() => { setAiSearchIds(null); setAiSearchMessageIds({}); setAixSearchMode(false); setSearchQuery(""); }}
                  className="ml-auto text-[11px] text-[#aaa]"
                >クリア</button>
              </div>
            )}
            {/* 2026-10-16 竹内「一覧に戻るさいにたまに固まる」: 引っ張って更新・名前を押した読み直しでも pageLoading が true になり、
                出ている一覧を丸ごと「読み込み中」に置き換えていた（読み込みが止まると一覧が消えたまま）。一覧が1件でもあれば出したまま裏で読む */}
            {pageLoading && conversations.length === 0 ? (
              <div className="p-4 text-sm text-[#667781]">読み込み中...</div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-4 text-sm text-[#667781]">
                {aiSearchIds !== null ? "AIが条件に合う会話を見つけられませんでした" : "該当する会話がありません"}
              </div>
            ) : (
              (() => {
                // 次に返信すべき1件を計算（お客さんが最後に送った未返信のみ対象・要対応優先→直近順）
                const nextReplyConvId = (() => {
                  // ①要対応かつお客さんが最後に送った（スタッフ未返信）
                  for (const c of filteredConversations) {
                    const lsv = c.lastSender ?? c.messages[c.messages.length - 1]?.sender;
                    if (lsv !== "customer" || c.status === "closed_won") continue;
                    if (attentionConvIds.has(c.id)) return c.id;
                  }
                  // ②要対応なし：お客さんが最後に送った直近順
                  for (const c of filteredConversations) {
                    const lsv = c.lastSender ?? c.messages[c.messages.length - 1]?.sender;
                    if (lsv === "customer" && c.status !== "closed_won") return c.id;
                  }
                  return null;
                })();
                // 描くのは先頭から listRenderCount 行だけ（下の番兵が見えたら足す）。開いている会話は範囲外でも描く
                const visibleConversations = filteredConversations.slice(0, listRenderCount);
                if (selectedConversation.id && !visibleConversations.some((c) => c.id === selectedConversation.id)) {
                  const sel = filteredConversations.find((c) => c.id === selectedConversation.id);
                  if (sel) visibleConversations.push(sel);
                }
                return visibleConversations.map((conversation) => {
                const isActive = conversation.id === selectedConversation.id;
                const isNextReply = conversation.id === nextReplyConvId && !isActive;
                const groupMeta = getGroupMeta(conversation.status);

                const lastSenderVal = conversation.lastSender ?? conversation.messages[conversation.messages.length - 1]?.sender;
                const needsReply =
                  lastSenderVal === "customer" &&
                  conversation.status !== "closed_won";

                // 最後のスタッフ返信以降の連続するお客さんメッセージ数
                const unreadCount = (() => {
                  if (!needsReply) return 0;
                  if (postApplyConvIds.has(conversation.id)) return 0;
                  const readAt = manuallyReadAt[conversation.id];
                  if (readAt) {
                    const msgs = conversation.messages;
                    let lastCustTime: string | null = null;
                    for (let i = msgs.length - 1; i >= 0; i--) {
                      if (msgs[i].sender === "customer") { lastCustTime = msgs[i].rawCreatedAt ?? null; break; }
                    }
                    // 既読後に新しい顧客メッセージがなければ0
                    if (!lastCustTime || lastCustTime <= readAt) return 0;
                  }
                  const msgs = conversation.messages;
                  let count = 0;
                  for (let i = msgs.length - 1; i >= 0; i--) {
                    if (msgs[i].sender === "customer") count++;
                    else break;
                  }
                  return count || 1;
                })();

                return (
                  <button
                    key={conversation.id}
                    onClick={() => openConversation(conversation.id)}
                    onTouchStart={() => startConvLongPress(conversation.id)}
                    onTouchEnd={cancelConvLongPress}
                    onTouchMove={cancelConvLongPress}
                    onContextMenu={(e) => { e.preventDefault(); toggleFlaggedConv(conversation.id); }}
                    style={{ WebkitUserSelect: "none", userSelect: "none" }}
                    className={`flex w-full items-center gap-3 px-4 py-[23px] text-left transition ${isNextReply ? "border-[3px]" : "border-l-[3px]"} ${
                      (() => {
                        const isPostApply = postApplyConvIds.has(conversation.id);
                        const readAt = manuallyReadAt[conversation.id];
                        const isRead = !!(readAt && new Date(readAt) >= new Date(conversation.updatedAt || 0));
                        if (isNextReply && !isPostApply && !isRead) return "border-orange-600 bg-orange-100 hover:bg-orange-150";
                        const autoFlag = (() => {
                          if (isPostApply) return false;
                          if (isRead) return false;
                          if (conversation.lastSender !== "customer") return false;
                          const age = Date.now() - new Date(conversation.updatedAt || 0).getTime();
                          if (age < 12 * 60 * 60 * 1000) return false;
                          return true;
                        })();
                        const isFlagged = !isRead && !isPostApply && (attentionConvIds.has(conversation.id) || autoFlag);
                        return isFlagged
                          ? isActive
                            ? "border-orange-400 bg-orange-100"
                            : "border-orange-400 bg-orange-50 hover:bg-orange-100"
                          : isActive
                            ? "border-transparent bg-[#f0f2f5]"
                            : postApplyConvIds.has(conversation.id)
                              ? "border-transparent bg-[#e3f2fd] hover:bg-[#daeaf8]"
                              : "border-transparent bg-white hover:bg-[#f5f6f6]";
                      })()
                    }`}
                  >
                    {/* 2026-09-19 竹内「自動返信に切り替えているお客さんは、このアカウントの下の部分に
                        自動返信バッチつけてわかりやすいようにする」
                        名前行はバッジで既に一杯（アカウント・要対応・🔥・必ず・出し中…）なので、アイコンの下に置く。
                        （2026-10-01 名前行の札は整理して減らしたが、自動返信は送り方の安全に関わるのでアイコンの下のまま残す）
                        色はヘッダーの自動ボタン（#06C755）と同じ＝画面のどこで見ても同じ意味 */}
                    <div className="flex shrink-0 flex-col items-center gap-1">
                    <div className="relative">
                      {conversation.profileImageUrl ? (
                        <img
                          src={conversation.profileImageUrl}
                          alt={conversation.customerName}
                          className="h-12 w-12 rounded-full object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#d9fdd3] text-base font-bold text-[#0f8f44]">
                          {getInitial(conversation.customerName)}
                        </div>
                      )}
                      {(groupMeta.key === "applying" || groupMeta.key === "closed_won") && (
                        <span
                          className={`absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white ${groupMeta.dot}`}
                        />
                      )}
                      {memos[conversation.id] && (
                        <button
                          onClick={(e) => { e.stopPropagation(); setViewingMemoConvId(conversation.id); }}
                          className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white shadow-sm"
                          style={{ background: "linear-gradient(135deg, #1565C0, #2196F3)" }}
                        >
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                          </svg>
                        </button>
                      )}
                    </div>
                    {autoSendIds.has(conversation.id) && (
                      <span
                        className="w-12 whitespace-nowrap rounded-full bg-[#06C755] text-center text-[8px] font-bold leading-[13px] text-white"
                        title="自動返信オン（AIX以外・9:00〜21:00）"
                      >
                        自動返信
                      </span>
                    )}
                    </div>

                    {/* 2026-10-01 竹内「表示されている、要対応や毎日物件出しや🔥の絵文字を外に表示せずバックグラウンドにまわす。
                        AIXや新着の物件や未確認等の重要な部分だけをのこす。LINEトークの色等はこのまま連携された状態で、デザインを洗練させる」
                        行は2段に固定する（どの行も同じ高さ＝LINE と同じ読み方）:
                          1段目: 名前（太字）・アカウント・担当 …………………… 時刻
                          2段目: 印（新着の未確認・必ず・物件確認の待ち）＋本文 …… AIX・未読
                        行に出さなくなった物（データ・判定はそのまま。背景・絞り込み・件数は今まで通り動く）:
                          ・要対応 → 行の背景（橙）が同じ判定で既に出している。▼の絞り込み「要対応」と右上の顔ボタン・長押しメニュー
                          ・毎日／物件出し／新規／検討中（✓・!）→ 売上サポの「今日対応が必要 N名」・会話上部の条件パネル
                          ・🔥 → ▼の絞り込み「あついお客さん」・長押しメニュー
                          ・🏠出し中（物件を送る・見積書対応中の やること）→ 会話の中の帯・長押しメニュー
                          ・👀内覧済・管理ツールでやりとり中・✨AI返信案 → 会話の中（申込以降はアイコンの点と行の青で分かる）
                        札の形と色は app/lib/list-row-chip.ts の1か所 */}
                    <div className="min-w-0 flex-1">
                      {/* 1段目: 名前が主役。補足（アカウント・担当）は灰色の小さな札・時刻は右端 */}
                      <div className="flex h-5 min-w-0 items-center gap-1.5">
                        <span className="min-w-0 truncate text-[15px] font-semibold leading-5 text-[#111b21]">
                          {conversation.customerName}
                        </span>
                        <span className={`${LIST_CHIP} ${LIST_CHIP_TONE.muted}`}>
                          {getAccountMeta(conversation.account).label}
                        </span>
                        {assignees[conversation.id] && (
                          <span className={`${LIST_CHIP} ${LIST_CHIP_TONE.muted}`}>
                            {assignees[conversation.id]}
                          </span>
                        )}
                        {statusFilter === "flagged" && (() => {
                          // 要対応の絞り込みの中だけ: 今日返信したか（AIX／手動）。絞り込みの作業用なので他の一覧では出さない
                          const jstToday = new Date(Math.floor((Date.now() + 9 * 3600000) / 86400000) * 86400000 - 9 * 3600000);
                          let hasAixToday = false;
                          let hasStaffToday = false;
                          for (const m of conversation.messages) {
                            if (m.sender === "staff" && m.rawCreatedAt && new Date(m.rawCreatedAt) >= jstToday) {
                              if (m.isAix) hasAixToday = true;
                              else hasStaffToday = true;
                            }
                          }
                          if (hasAixToday) return <span key="today-reply-badge" className={`${LIST_CHIP} ${LIST_CHIP_TONE.muted}`} title="今日AIXで返信済み">AIX済</span>;
                          if (hasStaffToday) return <span key="today-reply-badge" className={`${LIST_CHIP} ${LIST_CHIP_TONE.muted}`} title="今日手動で返信済み">返信済</span>;
                          return null;
                        })()}
                        <span className="ml-auto shrink-0 pl-1 text-[11px] tabular-nums leading-5 text-[#8696a0]">
                          {formatListTime(conversation.updatedAt)}
                        </span>
                      </div>

                      {/* 2段目: 印 → 本文（残りの幅で1行に切る）→ 右端に AIX・未読 */}
                      <div className="mt-1 flex h-[18px] min-w-0 items-center gap-1">
                        <NewArrivalListBadge count={nacCounts[conversation.id]} />
                        {(() => {
                          // 並び（filteredConversations）と同じ関数で日数を出す。お客様への約束・未履行（カレンダーの【必ず】）
                          const days = promiseOverdueDays(openPromises[conversation.id], Date.now());
                          if (days === null) return null;
                          return (
                            <span className={`${LIST_CHIP} ${LIST_CHIP_TONE.promise}`} title="お客様への約束・未履行（カレンダーの【必ず】）">
                              必ず{days > 0 ? ` ${days}日` : ""}
                            </span>
                          );
                        })()}
                        <RequestLedgerListBadge count={requestLedgerCounts[conversation.id]} />
                        {(activeTasks[conversation.id] ?? []).map((task) => {
                          // 物件確認の待ち（お客様から依頼された確認）だけ残す。日数で色が強くなる
                          if (task.task_type !== "property_check") return null;
                          const days = Math.floor((Date.now() - new Date(task.created_at).getTime()) / 86400000);
                          return (
                            <span key={task.id} className={`${LIST_CHIP} ${propertyCheckTone(days)}`} title="物件確認の待ち（お客様から依頼）">
                              確認中{days > 0 ? ` ${days}日` : ""}
                            </span>
                          );
                        })}
                        <span className="min-w-0 flex-1 truncate text-[12.5px] leading-[18px] text-[#667781]">
                          {conversation.lastMessage}
                        </span>
                        {/* AIXバッジ: 次にAIXボタンで対応すべき顧客 */}
                        {/* action="" （ボタン写像不能）のメタではバッジを出さない: 押すボタンが無いのにAIX扱いされる誤誘導を防ぐ */}
                        {isAixBadge(conversation) && (
                          <span
                            className={`${LIST_CHIP} ${LIST_CHIP_TONE.aix} font-bold`}
                            title={`AIX推奨: ${
                              // 2026-10-08（C7）: バッジはブレインの判断で出しているので、名前もブレインの判断（suggested_aix_meta）を先に読む（旧の列 suggested_next_aix は無い時だけ）
                              AIX_ACTION_META[
                                conversation.suggestedAixMeta?.action ?? conversation.suggestedNextAix ?? ""
                              ]?.label ??
                              conversation.suggestedAixMeta?.action ??
                              conversation.suggestedNextAix ??
                              ""
                            }`}
                          >
                            AIX
                          </span>
                        )}
                        {unreadCount > 0 && (
                          <span className={`${LIST_CHIP} ${LIST_CHIP_TONE.unread} min-w-[18px] justify-center px-1 font-bold tabular-nums`}>
                            {unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              });
              })()
            )}
            {/* 番兵: ここが見えたら次の40行を描く（2026-09-21 公式LINE と同じく下までスクロールした時に出す） */}
            {!(pageLoading && conversations.length === 0) && filteredConversations.length > listRenderCount && (
              <div ref={listSentinelRef} className="py-3 text-center text-[11px] text-[#aab4ba]">
                さらに表示中…（残り {filteredConversations.length - listRenderCount} 件）
              </div>
            )}
            {hasMoreConversations && !(pageLoading && conversations.length === 0) && filteredConversations.length <= listRenderCount && (
              <button
                onClick={() => void loadMoreConversations()}
                disabled={loadingMoreConv}
                className="w-full py-3 text-[12px] text-[#667781] font-medium active:bg-gray-50 disabled:opacity-50"
              >
                {loadingMoreConv ? "読み込み中…" : "古い会話をもっと見る"}
              </button>
            )}
          </div>
        </aside>

        <section
          className={`${
            showChatOnMobile ? "flex" : "hidden"
          } min-w-0 flex-1 flex-col md:flex`}
          style={{
            background: "linear-gradient(180deg, #e8f4fd 0%, #f0f8ff 50%, #f8fbff 100%)",
            transform: chatSwipeDelta > 0 ? `translateX(${Math.min(chatSwipeDelta * 0.7, 200)}px)` : "none",
            transition: chatSwipeDelta === 0 ? "transform 0.25s cubic-bezier(0.25,0.46,0.45,0.94)" : "none",
            touchAction: "pan-y",
          }}
          onTouchStart={onChatTouchStart}
          onTouchMove={onChatTouchMove}
          onTouchEnd={onChatTouchEnd}
        >
          <header className="border-b border-[#e9edef] px-3 pb-3 pt-[max(14px,env(safe-area-inset-top))] backdrop-blur-md md:px-4"
            style={{ background: "rgba(218,238,253,0.88)" }}
          >
            {/* 2026-09-18 竹内「ステータスの部分の文字一回り小さくしてバランス整える綺麗に入るように。
                いまボタンとお客さん名被ってるから」:
                旧は名前を absolute left-0 right-0 で画面いっぱいに広げて中央寄せしており、
                右のボタン（手動／ステータス）と**重なっていた**（自動ボタンを足して右が広くなり表面化）。
                → 左・中央・右の3列にし、中央だけが伸び縮みする形にする。どの幅でも重なりようがない。

                2026-09-19 竹内「上の部分名前が左に行きすぎて崩れている」:
                flex の3列だと左（戻る＋未返信バッジ ≒46px）と右（手動＋ステータス ≒130px）の**幅が違う**ので、
                中央の flex-1 の真ん中が画面の中心から左へ40pxほどズレていた。
                → grid の `1fr auto 1fr` にして中央列を内容幅にすると、**左右が同じだけ伸びる＝名前が画面の中心**に来る。
                   左右は minmax(0,1fr) で、はみ出す時に潰れるようにする（中央の名前は max-w で頭打ち）。 */}
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
              {/* 左: 戻るボタン + 未返信バッジ */}
              <button
                onClick={() => setMobileView("list")}
                className="flex items-center gap-1.5 shrink-0 justify-self-start md:hidden"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#111b21" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
                {needsReplyCount > 0 && (
                  <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#06C755] px-1 text-[11px] font-bold text-white leading-none">
                    {needsReplyCount}
                  </span>
                )}
              </button>

              {/* 中央: 名前（紐付き客→条件パネル開閉 / 未紐付き→更新 / 長押し→カレンダー予定追加）
                  grid の中央列＝内容幅。長い名前で左右を潰さないよう max-w で頭打ちにする */}
              <div className="flex min-w-0 max-w-[52vw] justify-center md:max-w-[420px]">
                <button
                  onClick={() => {
                    if (linkedCustomerMap[selectedConversation.id]) {
                      setShowCondPanel((p) => !p);
                    } else {
                      fetchConversationsAndMessages();
                    }
                  }}
                  onTouchStart={() => {
                    if (!selectedConversation.id) return;
                    longPressTimerRef.current = setTimeout(() => {
                      const name = selectedConversation.customerName || "";
                      setCalendarCustomerName(name);
                      setCalendarTitle(name ? `${name} その他` : "その他");
                      setCalendarEventType("other");
                      setCalendarDate(getTodayJST());
                      setCalendarTime("");
                      setCalendarEndTime("");
                      setCalendarNote("");
                      setViewingCount(1);
                      setViewingProperties([{name: "", keyType: "", autolock: "", dial: "", kanriName: "", kanriPhone: "", kanriAddress: ""}]);
                      setCalendarModalConvId(selectedConversation.id);
                    }, 600);
                  }}
                  onTouchEnd={() => { if (longPressTimerRef.current) { clearTimeout(longPressTimerRef.current); longPressTimerRef.current = null; } }}
                  onMouseDown={() => {
                    if (!selectedConversation.id) return;
                    longPressTimerRef.current = setTimeout(() => {
                      const name = selectedConversation.customerName || "";
                      setCalendarCustomerName(name);
                      setCalendarTitle(name ? `${name} その他` : "その他");
                      setCalendarEventType("other");
                      setCalendarDate(getTodayJST());
                      setCalendarTime("");
                      setCalendarEndTime("");
                      setCalendarNote("");
                      setViewingCount(1);
                      setViewingProperties([{name: "", keyType: "", autolock: "", dial: "", kanriName: "", kanriPhone: "", kanriAddress: ""}]);
                      setCalendarModalConvId(selectedConversation.id);
                    }, 600);
                  }}
                  onMouseUp={() => { if (longPressTimerRef.current) { clearTimeout(longPressTimerRef.current); longPressTimerRef.current = null; } }}
                  onMouseLeave={() => { if (longPressTimerRef.current) { clearTimeout(longPressTimerRef.current); longPressTimerRef.current = null; } }}
                  className="flex min-w-0 max-w-full flex-col items-center active:opacity-60 transition-opacity"
                  title={linkedCustomerMap[selectedConversation.id] ? "タップして条件を表示 / 長押しで予定追加" : "タップして更新 / 長押しで予定追加"}
                >
                  <span className="block w-full truncate text-[15px] font-semibold text-[#111b21] text-center leading-tight">
                    {selectedConversation.id ? selectedConversation.customerName : "会話を選択"}
                  </span>
                  {selectedConversation.id && (
                    <span className="text-[8px] text-[#999] leading-none mt-0.5">
                      {getAccountMeta(selectedConversation.account).label}
                      {linkedCustomerMap[selectedConversation.id] && (
                        <span className={`ml-1 transition-transform duration-200 inline-block ${showCondPanel ? "rotate-180" : ""}`}>▾</span>
                      )}
                    </span>
                  )}
                </button>
              </div>

              {/* 右: 自動／ステータス（3列の右。名前の領域に食い込まない）
                  2026-09-19 竹内「ボタンのサイズを小さくする等して」: gap-1→0.5・px-1.5→1・ラベルは短縮（提案中／審査中） */}
              <div className="flex shrink-0 items-center justify-self-end gap-0.5">
                {/* 2026-09-18 竹内「自動ボタンをつける。デフォルトは自動ではない。自動ボタンに切り替えたお客さんは
                    AIX以外自動で返信される（9:00〜21:00）。自動ボタンにする際は最終確認をいれる。
                    自動モードにしていないお客さんは絶対に勝手に自動モードにしない」 */}
                <button
                  onClick={() => setAutoSendConfirm(autoSendEnabled ? "off" : "on")}
                  disabled={!selectedConversation.id || autoSendSaving}
                  title={autoSendEnabled
                    ? "自動返信オン（AIX以外・9:00〜21:00）。押すと手動に戻します"
                    : "手動（自動返信しません）。押すと自動返信に切り替えます"}
                  className={`shrink-0 whitespace-nowrap rounded-full border px-1 py-[2px] text-[9px] font-bold leading-none ${
                    autoSendEnabled
                      ? "border-transparent bg-[#06C755] text-white"
                      : "border-[#d1d7db] bg-white text-[#8696a0]"
                  }`}
                >
                  {/* 2026-09-19 竹内「自動返信のところ🤖の絵文字入っているの抜く」 */}
                  {autoSendSaving ? "..." : autoSendEnabled ? "自動" : "手動"}
                </button>
                <div className="relative shrink-0">
                  <button
                    onClick={() => {
                      setShowStatusMenu(!showStatusMenu);
                      setShowAixMenu(false);
                    }}
                    disabled={!selectedConversation.id || statusSaving}
                    className={`whitespace-nowrap rounded-full border px-1 py-[2px] text-[9px] font-bold leading-none shadow-none ${detailStatusMeta.color} border-transparent`}
                  >
                    {/* ヘッダーは短縮名（提案中／審査中…）。開いたメニューの一覧は正式名のまま */}
                    {statusSaving ? "..." : detailStatusMeta.short}
                  </button>

                  {showStatusMenu && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setShowStatusMenu(false)}
                      />
                      <div className="absolute right-0 top-full z-30 mt-2 w-44 overflow-hidden rounded-2xl border border-[#d1d7db] bg-white shadow-xl">
                        {DETAIL_STATUSES.map((s) => (
                          <button
                            key={s.key}
                            onClick={() => updateConversationStatus(s.key)}
                            className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-[13px] font-semibold hover:bg-[#f5f6f6] border-b border-[#f0f2f5] last:border-b-0 ${
                              (STATUS_ALIAS[selectedConversation.status] ?? selectedConversation.status) === s.key ? "bg-[#f0f2f5]" : ""
                            }`}
                          >
                            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${s.dot}`} />
                            <span>{s.label}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </header>

          {/* 2026-09-26 竹内「LINE のトークの上に今の状況を把握しているステータスのような物が表示されていたら、ズレがあった際にわかりやすい」:
              今の段階とお部屋ごとの状況（customer-state.ts の resolveCustomerState・LLM なし）を1行で。押すと中身、食い違いがある時だけ ⚠ずれ。
              取り直しの合図＝最後のメッセージ・状態（送信・AIX・お客様の発言・状態の変更で変わる。古いメッセージの読み足しでは変わらない） */}
          <CustomerStateBar
            conversationId={selectedConversation.id}
            refreshKey={`${selectedConversation.messages[selectedConversation.messages.length - 1]?.id ?? ""}:${selectedConversation.status}`}
            authHeader={INTERNAL_AUTH_HEADER}
            onState={(cid, st) => setStateViewing({ conv: cid, v: st?.upcomingViewing ?? null })}
          />

          {/* 2026-10-08 竹内さんの決定②④: 申込から30日たった案件の結果の確認（成約した／審査落ち・切り替え／キャンセル／まだ手続き中）と、
              審査に出した形跡があるのに段階が申込でない時の「申込にする」（/api/deal-outcomes/confirm・LLM なし・無い時は何も出さない）
              → 2026-10-13 下のたたむ帯（TopBandsFold）の中へ移した */}

          {/* 条件パネル: ▼ボタンで開閉 */}
          {showCondPanel && (() => {
            const lc = linkedCustomerMap[selectedConversation.id];
            if (!lc) return null;
            const condLines = lc.conditions.split("\n").filter(Boolean);
            return (
              <div className="border-b border-[#d1d7db] bg-white/95 backdrop-blur-md px-3 py-2.5 shadow-sm">
                <div className="flex items-start gap-2">
                  <div className="flex flex-wrap gap-1.5 flex-1">
                    {condLines.map((line, i) => {
                      const colonIdx = line.indexOf(": ");
                      const key = colonIdx >= 0 ? line.slice(0, colonIdx) : line;
                      const val = colonIdx >= 0 ? line.slice(colonIdx + 2) : "";
                      return (
                        <span key={i} className="flex items-center gap-1 rounded-xl bg-[#f0f2f5] px-2.5 py-1 text-[11px]">
                          <span className="text-[#8696a0] font-medium">{key}</span>
                          {val && <span className="text-[#1565C0] font-semibold">{val}</span>}
                        </span>
                      );
                    })}
                    {/* 2026-12-05 作業員L 2代目（FORM_AREA_NOTE）: エリアの意味（「京橋行きやすいエリア（乗り換え無しの電車15分）」）。列のエリアは範囲の駅・区。書いた後にエリアが変わったら出さない（area-note-fresh） */}
                    {areaNoteFresh(lc.rawData as PropertyCustomerRow | undefined) && (
                      <span className="flex items-center gap-1 rounded-xl bg-[#f0f2f5] px-2.5 py-1 text-[11px]">
                        <span className="text-[#8696a0] font-medium">エリアの意味</span>
                        <span className="text-[#1565C0] font-semibold">{(lc.rawData as PropertyCustomerRow).desired_area_note}</span>
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => { setChatCondAddId(lc.id); setChatCondAddText(""); setChatCondAddOpen(true); }}
                    className="shrink-0 flex items-center justify-center h-7 w-7 rounded-full bg-[#1565C0] text-white text-base font-bold shadow-sm active:scale-95 transition-transform"
                    title="条件を追加"
                  >
                    ＋
                  </button>
                </div>
                {/* 2026-12-05 作業員L 2代目（竹内さん「LINE のお客さんの条件のところもこれ理解できるように」）: 条件の段（第一希望・第二希望）・物件出しツールと同じ部品・NEXT_PUBLIC_CONDITION_TIERS_UI 既定 off */}
                <ConditionTiersPanel pcId={lc.id} refreshKey={selectedConversation.messages[selectedConversation.messages.length - 1]?.id ?? ""} />
                {(() => {
                  // 「どうやったら決まるか」: suggested_aix_meta.closing_strategy から読む（Step1 Sonnet分析 or Haiku brain）
                  const closingStrategy = selectedConversation.suggestedAixMeta?.closing_strategy ?? null;
                  // H5: 次の3ステップ（brain-core が生成・保存済みだが未表示だった）
                  const nextSteps = selectedConversation.suggestedAixMeta?.next_steps ?? [];
                  // AI分析 詳細（プロフィール）: 引き続き ai_summary から読む（★決まるパターン行を除外）
                  const profileBullets = lc.ai_summary
                    ? (lc.ai_summary as string)
                        .replace(/★決まるパターン[:：][\s\S]+?(?=・|$)/, "")
                        .replace(/・?次のアクション[\s\S]+?(?=・|$)/, "")
                        .replace(/\*+/g, "")
                        .trim()
                    : "";
                  if (!closingStrategy && !profileBullets && nextSteps.length === 0) return null;
                  return (
                    <div className="mt-2 border-t border-[#f0f2f5] pt-1.5 space-y-1.5">
                      {closingStrategy && (
                        <div className="rounded-lg border border-purple-200 bg-purple-50 p-2">
                          <div className="text-xs font-bold text-purple-700 mb-1">▶ どうやったら決まるか</div>
                          <p className="text-xs leading-snug text-purple-900">{closingStrategy}</p>
                        </div>
                      )}
                      {nextSteps.length > 0 && (
                        <div className="rounded-lg border border-blue-200 bg-blue-50 p-2">
                          <div className="text-xs font-bold text-blue-700 mb-1">次の3ステップ</div>
                          <ol className="text-xs text-blue-900 list-decimal list-inside space-y-0.5">
                            {nextSteps.map((s, i) => (<li key={i}>{s}</li>))}
                          </ol>
                        </div>
                      )}
                      {profileBullets && (
                        <div className="rounded-xl border border-[#e8e8e8] bg-[#fafafa] overflow-hidden">
                          <button
                            onClick={() => setCondProfileExpanded((v) => !v)}
                            className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] text-[#888] hover:bg-[#f0f0f0] active:bg-[#e8e8e8] transition-colors"
                          >
                            <span className="font-medium">AI分析 詳細</span>
                            <span className="text-[10px]">{condProfileExpanded ? "▲ 閉じる" : "▼ 開く"}</span>
                          </button>
                          {condProfileExpanded && (
                            <div className="px-3 pb-2 border-t border-[#efefef]">
                              <p className="text-[11px] leading-relaxed text-[#666] pt-1.5">{profileBullets}</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {/* 確定履歴タイムライン */}
                <ConditionHistory additionalConditions={lc.additional_conditions ?? null} />
                {/* ── 条件編集・追加・お客さん詳細 ボタン */}
                <div className="flex gap-1.5 mt-2 flex-wrap">
                  <button
                    onClick={() => {
                      if (!lc.rawData) return;
                      setChatCondEditId(lc.id);
                      setChatCondEditFields({
                        desired_area: lc.rawData.desired_area || "",
                        floor_plan: lc.rawData.floor_plan || "",
                        rent_min: lc.rawData.rent_min ? String(lc.rawData.rent_min / 10000) : "",
                        rent_max: lc.rawData.rent_max ? String(lc.rawData.rent_max / 10000) : "",
                        walk_minutes: lc.rawData.walk_minutes ? String(lc.rawData.walk_minutes) : "",
                        building_age: lc.rawData.building_age ? String(lc.rawData.building_age) : "",
                        move_in_time: lc.rawData.move_in_time || "",
                        preferences: lc.rawData.preferences || "",
                        ng_points: lc.rawData.ng_points || "",
                        other_requests: lc.rawData.other_requests || "",
                      });
                      setChatCondEditOpen(true);
                    }}
                    className="rounded-xl border border-[#1565C0]/30 bg-blue-50 px-3 py-1.5 text-xs font-bold text-[#1565C0] hover:bg-blue-100 active:bg-blue-200"
                  >
                    ✏️ 条件編集
                  </button>
                  <button
                    onClick={() => { setChatCondAddId(lc.id); setChatCondAddText(""); setChatCondAddOpen(true); }}
                    className="rounded-xl border border-green-200 bg-green-50 px-3 py-1.5 text-xs font-bold text-green-700 hover:bg-green-100 active:bg-green-200"
                  >
                    ＋ 条件追加
                  </button>
                  <button
                    onClick={() => { window.location.href = `/customers?id=${lc.id}`; }}
                    className="rounded-xl border border-purple-200 bg-purple-50 px-3 py-1.5 text-xs font-bold text-purple-700 hover:bg-purple-100 active:bg-purple-200"
                  >
                    👤 お客さん詳細
                  </button>
                </div>
                {/* ── 物件検索（Chrome拡張ブリッジ） */}
                <div className="relative mt-2">
                  <button
                    onClick={() => setCondPanelSearchOpen((v) => !v)}
                    className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-bold text-orange-700 hover:bg-orange-100 active:bg-orange-200"
                  >
                    🔍 物件検索
                  </button>
                  {condPanelSearchOpen && (
                    <>
                      {/* 透明オーバーレイ: 外側クリックで閉じる */}
                      <div className="fixed inset-0 z-40" onClick={() => setCondPanelSearchOpen(false)} />
                      <div className="absolute left-0 top-full mt-1 z-50 bg-white rounded-xl shadow-lg border border-gray-200 py-1 min-w-[150px]">
                        {(["realnetpro", "itandi"] as const).map((site) => (
                          <button
                            key={site}
                            onClick={() => {
                              setCondPanelSearchOpen(false);
                              window.postMessage(
                                { from: "aixlinx-webapp", site, conditions: lcToSearchConditions(lc) },
                                "*"
                              );
                            }}
                            className="block w-full px-4 py-2 text-left text-xs hover:bg-gray-50 text-gray-700"
                          >
                            {site === "realnetpro" ? "リアプロで検索" : "itandiで検索"}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
                {/* ── 物件検索ボタン群（customers/page.tsx と同一: 自動/地域/駅 + リアプロ/itandi/レインズ × 通常/広） */}
                {lc.rawData && (() => {
                  const c = lc.rawData;
                  return (
                    <div className="mt-2 flex gap-1.5 flex-wrap">
                      {/* 地域/駅モード切替（3セグメントピル・6ボタン共通） */}
                      <div
                        className="flex items-center self-start overflow-hidden rounded-xl border border-gray-200 bg-white"
                        title="地域で検索 or 駅で検索（リアプロ/itandi/レインズ共通）"
                      >
                        {([["auto", "自動"], ["ward", "地域"], ["station", "駅"]] as const).map(([m, lbl]) => (
                          <button
                            key={m}
                            onClick={() => {
                              setAreaModeByCustomer((prev) => ({ ...prev, [c.id]: m }));
                              fetch("/api/property-customers", {
                                method: "PATCH", headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ id: c.id, area_mode: m }),
                              }).catch(() => {});
                            }}
                            className={`px-1.5 py-1.5 text-[10px] font-bold transition-colors ${
                              getAreaMode(c.id) === m
                                ? "bg-blue-600 text-white"
                                : "bg-white text-gray-400"
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                      {/* リアプロ（状態表示 + 実行中の連打ガード。広は c.id+"-wide" で状態分離） */}
                      {(() => {
                        const stN = scrapeCompareStatus[c.id] ?? "idle";
                        const stW = scrapeCompareStatus[c.id + "-wide"] ?? "idle";
                        // noext（⚠️PC拡張未起動?）表示中も disabled にして重複INSERTを防ぐ
                        const busy = (s: ScrapeCompareStatus) => s === "queued" || s === "running" || s === "noext";
                        const errMsg = scrapeCompareErrors[c.id] ?? scrapeCompareErrors[c.id + "-wide"] ?? null;
                        const label = (s: ScrapeCompareStatus, idle: string) =>
                          s === "queued" ? "⏳ 依頼中…"
                          : s === "running" ? "実行中…"
                          : s === "done" ? "✅ LINE送信済み"
                          : s === "noext" ? "⚠️ PC拡張未起動?"
                          : s === "error" ? "❌ エラー"
                          : s === "timeout" ? "⏰ タイムアウト"
                          : idle;
                        // 状態別カラー（done=緑 / error=赤 / timeout・noext=オレンジ強調）
                        const tone = (s: ScrapeCompareStatus, base: string) =>
                          s === "done" ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                          : s === "error" ? "border-red-300 bg-red-50 text-red-600"
                          : s === "timeout" || s === "noext" ? "border-amber-400 bg-amber-50 text-amber-700"
                          : base;
                        return (
                          <div className="flex flex-col gap-0.5">
                            <div className="flex gap-0.5">
                              <button
                                onClick={() => void handleScrapeCompare(c, false)}
                                disabled={busy(stN)}
                                className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-bold active:scale-95 transition-transform disabled:opacity-50 ${tone(stN, "border-orange-200 bg-orange-50 text-orange-700")}`}
                              >
                                {label(stN, "🖥️ リアプロ")}
                              </button>
                              <button
                                onClick={() => void handleScrapeCompare(c, true)}
                                disabled={busy(stW)}
                                className={`rounded-xl border px-2 py-1 text-[10px] font-bold active:scale-95 transition-transform disabled:opacity-50 ${tone(stW, "border-orange-300 bg-orange-100 text-orange-600")}`}
                              >
                                {label(stW, "↔️ 広")}
                              </button>
                            </div>
                            {errMsg && (
                              <div className="max-w-[280px] break-words text-[10px] leading-tight text-red-600">
                                {errMsg}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {/* itandi */}
                      <div className="flex gap-0.5">
                        <button
                          onClick={() => void queuePropertySearch(c, ["itandi"])}
                          className="rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 active:scale-95 transition-transform"
                        >
                          {searchQueued === c.id + "-itandi" ? "✓" : "🖥️"} itandi
                        </button>
                        <button
                          onClick={() => void queuePropertySearch(c, ["itandi"], true)}
                          className="rounded-xl border border-blue-300 bg-blue-100 px-2 py-1 text-[10px] font-bold text-blue-600 active:scale-95 transition-transform"
                        >
                          {searchQueued === c.id + "-itandi-wide" ? "✓" : "↔️"} 広
                        </button>
                      </div>
                      {/* レインズ */}
                      <div className="flex gap-0.5">
                        <button
                          onClick={() => void queuePropertySearch(c, ["reins"])}
                          className="rounded-xl border border-purple-200 bg-purple-50 px-2.5 py-1.5 text-[11px] font-bold text-purple-600 active:scale-95 transition-transform"
                        >
                          {searchQueued === c.id + "-reins" ? "✓" : "🖥️"} レインズ
                        </button>
                        <button
                          onClick={() => void queuePropertySearch(c, ["reins"], true)}
                          className="rounded-xl border border-purple-300 bg-purple-100 px-2 py-1 text-[10px] font-bold text-purple-500 active:scale-95 transition-transform"
                        >
                          {searchQueued === c.id + "-reins-wide" ? "✓" : "↔️"} 広
                        </button>
                      </div>
                      {/* キュー投入失敗の消えない赤色エラー表示 */}
                      {Object.entries(queueErrors)
                        .filter(([k]) => k.startsWith(c.id + "-"))
                        .map(([k, msg]) => (
                          <div key={k} className="w-full text-[10px] font-bold text-red-600">
                            ⚠️ {msg}
                          </div>
                        ))}
                    </div>
                  );
                })()}
              </div>
            );
          })()}

          <TopBandsFold resetKey={selectedConversation.id}>
          {/* 2026-10-13 竹内さん（未桜）「ブレイン自動反映のところも大きくて枠を取りすぎている。ちゃんと折りたたんで、更新があった時に日時を入れて記憶していけば見やすい」:
              条件の更新（ブレインの自動反映・画面で直した・条件フォーム・元に戻した）は札「条件の更新 M/D HH:MM」にたたみ、押すと履歴を新しい順（行ごとに元に戻す・確認済み）。
              戻す NEXT_PUBLIC_CONDITION_HISTORY=off（下の今までの帯） */}
          <FoldSlot id="cond-history" label="条件の更新">
          {!inputFocused && CONDITION_HISTORY_UI && linkedCustomerMap[selectedConversation.id] && (() => {
            const lc = linkedCustomerMap[selectedConversation.id];
            const notices = String(lc.additional_conditions ?? "").split("\n").filter((line) => line.trim()).map(parseCondLine)
              .filter((l) => !l.isLog && (l.pattern === "auto" || l.pattern === "format")).map((l) => ({ timestamp: l.timestamp, content: stripMarkdown(l.content) }));
            const convId = selectedConversation.id;
            return (
              <ConditionHistoryBand
                pcId={lc.id}
                autoNotices={notices}
                refreshKey={`${selectedConversation.messages[selectedConversation.messages.length - 1]?.id ?? ""}:${lc.additional_conditions ?? ""}`}
                onCustomerPatched={(c) => setLinkedCustomerMap((prev) => ({ ...prev, [convId]: { ...prev[convId], ...(c as object) } }))}
                onNoticeCleared={() => setLinkedCustomerMap((prev) => ({ ...prev, [convId]: { ...prev[convId], additional_conditions: null } }))}
              />
            );
          })()}
          </FoldSlot>
          <FoldSlot id="cond-request" label="新着要望">
          {!inputFocused && (() => {
            const lc = linkedCustomerMap[selectedConversation.id];
            if (!lc?.additional_conditions) return null;
            const pendingLines = lc.additional_conditions.split("\n")
              .filter((line) => line.trim())
              .map(parseCondLine)
              .filter((l) => !l.isLog);
            if (pendingLines.length === 0) return null;
            const latest = pendingLines[pendingLines.length - 1];
            const patCfg = latest.pattern ? PATTERN_CFG[latest.pattern] ?? null : null;
            const recommendedMode = patCfg?.defaultMode ?? null;
            const isAutoReflected = latest.pattern === "auto" || latest.pattern === "format";
            // 10/13: 自動反映の知らせは上の「条件の更新」の履歴に出す（ここは人が入れ替える・追加するを決める「新着要望」だけ）
            if (isAutoReflected && CONDITION_HISTORY_UI) return null;
            return (
              <div className={`border-b px-3 py-1.5 md:px-4 ${isAutoReflected ? "border-indigo-200 bg-indigo-50" : "border-amber-200 bg-amber-50"}`}>
                {/* ヘッダー行: バッジ + クリア */}
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className={`text-[11px] font-bold ${isAutoReflected ? "text-indigo-700" : "text-amber-700"}`}>
                      {isAutoReflected ? "ブレイン自動更新" : "新着要望"}
                    </span>
                    {pendingLines.length > 1 && (
                      <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white ${isAutoReflected ? "bg-indigo-500" : "bg-amber-500"}`}>
                        {pendingLines.length}件
                      </span>
                    )}
                    {patCfg && (
                      <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${patCfg.badge}`}>
                        {patCfg.label}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => void clearAdditionalInChat(selectedConversation.id)}
                    className={`text-[10px] active:opacity-60 px-1 ${isAutoReflected ? "text-indigo-400" : "text-amber-400"}`}
                  >
                    確認済み
                  </button>
                </div>
                {/* 条件テキスト */}
                <p className={`text-[12px] leading-snug mb-1.5 ${isAutoReflected ? "text-indigo-800" : "text-amber-800"}`}>{stripMarkdown(latest.content)}</p>
                {isAutoReflected && (
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <p className="text-[10px] text-indigo-400">条件はブレインが自動でDBに反映済みです</p>
                    {latest.pattern === "auto" && (
                      <button
                        onClick={() => void undoConditionChangeInChat(selectedConversation.id)}
                        disabled={undoCondLoading}
                        className="shrink-0 rounded-md border border-indigo-300 bg-white px-2 py-0.5 text-[10px] font-bold text-indigo-600 active:opacity-60 disabled:opacity-50"
                      >
                        {undoCondLoading ? "戻しています…" : "元に戻す"}
                      </button>
                    )}
                  </div>
                )}
                {pendingLines.length > 1 && (
                  <p className={`text-[10px] mb-2 ${isAutoReflected ? "text-indigo-400" : "text-amber-500"}`}>
                    ほか{pendingLines.length - 1}件の{isAutoReflected ? "自動更新履歴" : "未反映条件"}があります
                  </p>
                )}
                {/* アクションボタン: auto（自動反映済み）・format（正式フォーマット受信）はボタン不要 */}
                {!isAutoReflected && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => void handleReplaceInChat(selectedConversation.id)}
                      disabled={reflectLoadingChat}
                      className={`flex-1 rounded-xl border py-1.5 text-[12px] font-bold active:opacity-70 disabled:opacity-50 ${
                        recommendedMode === "replace"
                          ? "border-amber-600 bg-amber-500 text-white shadow-sm"
                          : "border-amber-400 bg-white text-amber-700"
                      }`}
                    >
                      {reflectLoadingChat ? "解析中…" : "入れ替える"}
                    </button>
                    <button
                      onClick={() => void handleReflectInChat(selectedConversation.id)}
                      disabled={reflectLoadingChat}
                      className={`flex-1 rounded-xl py-1.5 text-[12px] font-bold text-white active:opacity-70 disabled:opacity-50 shadow-sm ${
                        recommendedMode === "add" ? "bg-amber-600" : "bg-amber-500"
                      }`}
                    >
                      追加する
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
          </FoldSlot>

          {/* 2026-10-13 竹内さん「メモや約束した事はツールに折りたたんで隠す…押したら展開する形にすれば見やすい」: 下の帯（必ず・メモ・日付の無い約束・確認事項・約束の続き・申込30日の確認）は
              既定で小さな札の1行にたたみ、押したら展開（会話ごとに覚えない）。急ぎ（申込30日の確認・期日を過ぎた必ず）だけ札を赤地に。戻す NEXT_PUBLIC_TOP_BANDS_FOLD=off
              （10/13 未桜: 条件の更新・新着要望も同じ入れ物へ＝ TopBandsFold の始まりは上の条件の帯の前） */}
          <FoldSlot id="must" label="必ず">
          {/* お客様への約束（【必ず】・未履行）: この会話を開いた瞬間に見える。タップでその AIX を開く（2026-09-16 竹内・𝒮❦ 事例） */}
          {/* 2026-10-01 竹内（和樹事例）: ブレインが今のお客様の発言に 物件確認した／見積書送る を判断している間は、
              それより前の物件ピックアップの約束を「後で」の1行に回す（消さない・完了にしない）。分け方は promise-calendar splitPromisesForFreshInquiry */}
          {!inputFocused && (openPromises[selectedConversation.id] ?? []).length > 0 && (() => {
            const split = splitPromisesForFreshInquiry(openPromises[selectedConversation.id] ?? [], {
              brainAction: brainAixAction, latestCustomerAt: latestCustomerTs(selectedConversation.messages || []),
            });
            // たたんだ札: 数＝今の約束＋後での約束・急ぎ＝待ちでない約束が1日以上たった／今日中
            const mustUrgent = split.now.some((p) => !waitPromiseBadge(p.notes) && (Date.now() - new Date(p.start_at).getTime() >= 86400000 || (p.notes ?? "").includes(TODAY_MARK)));
            return (
            <div className="border-b border-[#ef9a9a] px-3 py-1.5 md:px-4" style={{ background: "linear-gradient(90deg, #ffebee, #fff5f5)" }}
              data-fold-count={split.now.length + split.later.length} data-fold-tone="red" data-fold-urgent={mustUrgent ? "1" : undefined}>
              {split.later.length > 0 && (
                <p className="text-[11px] font-bold text-[#6a1b9a]">先に: お客様が送った物件の確認（{brainAixAction === "estimate_sheet" ? "AIX 見積書送る" : "AIX 物件確認した"}）</p>
              )}
              {split.now.map((p) => {
                const lines = (p.notes ?? "").split("\n");
                // 2026-10-01 竹内（和樹事例）「『引き続き新着で…お送り』は『新着が出たら送る』約束」: 待ちの約束（【新着待ち】等）は
                //   「必ず N日」ではなく「新着が出たら送る」の印で出す（期日が無い・promise-timing.waitPromiseBadge）
                const waitBadge = waitPromiseBadge(p.notes);
                const head = (lines[0] ?? "").replace(PROMISE_MUST_MARK, "").replace(TODAY_MARK, "").replace(/【[^】]*待ち】$/, "");
                const promiseLine = lines.find((l) => l.startsWith("約束: "))?.replace(/^約束: /, "") ?? "";
                const aixLine = lines.find((l) => l.startsWith("AIX: "))?.replace(/^AIX: /, "").replace(/を送ったら完了$/, "") ?? "";
                const days = Math.floor((Date.now() - new Date(p.start_at).getTime()) / 86400000);
                const action = promiseAixActionOf(p.event_type);
                return (
                  <button key={p.id} type="button" className="flex w-full items-start gap-2 text-left active:opacity-70"
                    onClick={() => {
                      if (!action) return;
                      // 2026-10-06 ⑫ チンシャン: 条件・設備の確認の約束は 管理会社に確認した→〈要件〉を選んだ状態で開く
                      const cp = action === "property_check_result" ? promiseCheckPatternOf(p.notes) : null;
                      if (cp) setAixInitCheckPattern(cp as NonNullable<typeof aixInitCheckPattern>);
                      setActiveAixFlow(action as AixActionType); openAixDirect(action as AixActionType);
                    }}>
                    {waitBadge
                      ? <span className="shrink-0 rounded-full bg-[#5c6bc0] px-1.5 py-0.5 text-[9px] font-bold text-white">{waitBadge}</span>
                      : <span className="shrink-0 rounded-full bg-[#d32f2f] px-1.5 py-0.5 text-[9px] font-bold text-white">必ず{days > 0 ? ` ${days}日` : ""}</span>}
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12px] font-bold text-[#b71c1c]">{head}{(lines[0] ?? "").includes(TODAY_MARK) ? "（今日中）" : ""}</span>
                      {promiseLine && <span className="block truncate text-[11px] text-[#c62828]">{promiseLine}</span>}
                      {aixLine && <span className="block text-[10px] text-[#8e24aa]">→ {aixLine}</span>}
                    </span>
                  </button>
                );
              })}
              {split.later.map((p) => {
                const head = ((p.notes ?? "").split("\n")[0] ?? "").replace(PROMISE_MUST_MARK, "").replace(TODAY_MARK, "");
                return (
                  <p key={p.id} className="truncate text-[10px] text-[#c62828] opacity-70">後で: {head}（確認を送った後も約束は残ります）</p>
                );
              })}
            </div>
            );
          })()}
          </FoldSlot>
          {/* 2026-10-08 竹内さん「人間でいうメモが必要」: お客様のメモ（芯・事情・気にしている事・伝えた事・聞かれた事・もう伝えた種類・気持ち）。直せる・手で直した物は上書きされない。戻す NEXT_PUBLIC_CUSTOMER_MEMO=off */}
          <FoldSlot id="memo" label="メモ">
          {!inputFocused && (
            <CustomerMemoBar
              conversationId={selectedConversation.id}
              refreshKey={selectedConversation.messages[selectedConversation.messages.length - 1]?.id ?? ""}
              authHeader={INTERNAL_AUTH_HEADER}
            />
          )}
          </FoldSlot>
          {/* 2026-10-08 竹内さん「約束してカレンダーに入れる」: 日付の無い約束（来年再相談・時期が来ましたら）は連絡の日をスタッフが選んで【必ず】に入れる（推測で日付を作らない） */}
          <FoldSlot id="undated" label="日付の無い約束">
          {!inputFocused && (
            <UndatedPromiseBar
              conversationId={selectedConversation.id}
              refreshKey={selectedConversation.messages[selectedConversation.messages.length - 1]?.id ?? ""}
              authHeader={INTERNAL_AUTH_HEADER}
            />
          )}
          </FoldSlot>
          <FoldSlot id="requests" label="確認事項">
          {/* 2026-10-08 竹内さん「お客さんからたくさんの確認事項を頼まれた場合のリスト…表示されるようになるか」: 連投の依頼・質問を1つずつ（request-ledger・14日）。
              約束のバナーと同じ見た目で、まだ結果を伝えていない行だけ（未対応／約束済み）。AIX で結果を送ったら消える。戻す NEXT_PUBLIC_REQUEST_LEDGER=off */}
          {!inputFocused && process.env.NEXT_PUBLIC_REQUEST_LEDGER !== "off" && (() => {
            // 2026-10-13 P0「判断はすべてブレイン基準」: 状態はブレインの判断（suggested_aix_meta.request_status）をそのまま使い、無い・古い項目だけ網（決定論）の見立て
            const rlMsgs = (selectedConversation.messages || []).map((m: Message) => ({ sender: m.sender, text: m.text, createdAt: m.rawCreatedAt ?? "", isAix: !!m.isAix }));
            const items = applyBrainRequestStatus(buildRequestLedger(rlMsgs, Date.now()), (selectedConversation.suggestedAixMeta as { request_status?: unknown } | null | undefined)?.request_status, rlMsgs)
              .filter((x) => x.status !== "done");
            if (!items.length) return null;
            const openN = items.filter((x) => x.status === "open").length;
            return (
              <div className="border-b border-[#ef9a9a] px-3 py-1.5 md:px-4" style={{ background: "linear-gradient(90deg, #ffebee, #fff5f5)" }}
                data-fold-count={openN > 0 ? openN : items.length} data-fold-tone={openN > 0 ? "red" : "blue"}>
                <p className="text-[11px] font-bold text-[#b71c1c]">お客様の確認事項{openN > 0 ? `（未対応 ${openN}）` : "（結果待ち）"}</p>
                {items.slice(0, 6).map((x, n) => (
                  <div key={`${x.saidAt}-${n}`} className="flex items-start gap-2">
                    <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white ${x.status === "open" ? "bg-[#d32f2f]" : "bg-[#5c6bc0]"}`}>{x.status === "open" ? "未対応" : "約束済み"}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-bold text-[#b71c1c]">{x.about && x.about !== "other" ? REQUEST_ABOUT_JA[x.about] : REQUEST_TOPIC_JA[x.topic]}「{x.quote}」</span>
                      <span className="block text-[10px] text-[#8e24aa]">→ {x.route === "aix" ? "AIX で送る" : x.route === "promise" ? "約束の返信→結果を AIX で送ったら完了" : "返信で答える"}</span>
                    </span>
                  </div>
                ))}
              </div>
            );
          })()}
          {/* 2026-10-09 竹内さん「約束した事を記録して、それを AIX で送っていけば」: 1通で複数を約束した時の次に送る AIX と残り（promise-queue・戻す NEXT_PUBLIC_PROMISE_QUEUE=off） */}
          </FoldSlot>
          <FoldSlot id="promise-queue" label="約束の続き">
          {!inputFocused && <PromiseQueueBar conversationId={selectedConversation.id} refreshKey={selectedConversation.messages[selectedConversation.messages.length - 1]?.id ?? ""} authHeader={INTERNAL_AUTH_HEADER} />}
          </FoldSlot>
          {/* 申込30日の確認（下の OutcomeConfirmBar の説明・2026-10-13 にここへ移した＝たたんでも札を赤地で出す） */}
          <FoldSlot id="outcome" label="申込30日の確認" urgent>
          <OutcomeConfirmBar
            conversationId={selectedConversation.id}
            status={selectedConversation.status}
            authHeader={INTERNAL_AUTH_HEADER}
            onSetApplying={() => { void updateConversationStatus("applying"); }}
          />
          </FoldSlot>
          </TopBandsFold>
          {!inputFocused && (() => {
            // 2026-10-08 竹内さんの決定1「タスクは、ブレインの判断（AIX要対応）から作る形に一本化する」: やることは
            //   ブレインが置いた／スタッフが手で作った やること（7日以内。7日より前は語で作られた残り）＋ブレインの AIX要対応（pending）。戻す: NEXT_PUBLIC_BRAIN_ATTENTION=off
            const allTasks = activeTasks[selectedConversation.id] ?? [];
            const tasks: Array<{ task_type: string }> = BRAIN_ATTENTION_UI
              ? allTasks.filter((t) => Date.now() - Date.parse(t.created_at) < 7 * 86_400_000)
              : allTasks;
            if (BRAIN_ATTENTION_UI) {
              const item = pendingAixItems[selectedConversation.id];
              const itemTask = item?.action === "property_check_result" ? "property_check" : item?.action === "estimate_sheet" ? "estimate_sheet" : (item?.action === "property_send" || item?.action === "property_recommendation") ? "property_send" : item?.action ? `aix:${item.action}` : null;
              if (itemTask && !tasks.some((t) => t.task_type === itemTask)) tasks.push({ task_type: itemTask });
            }
            const bannerAixMeta = selectedConversation.suggestedAixMeta;
            // AIXアクション（ボタンあり）の場合は下部AIXカードに指示ごと統合表示するため、上部バナーは出さない（二重表示防止）
            const isAixAction = !!(bannerAixMeta?.action && BRAIN_AIX_LABELS[bannerAixMeta.action]);
            // 2026-10-08（C7）: ブレインのメモは今の判断（最新のお客様の発言を見た判断）の時だけ（古い判断のメモを出さない）
            const brainNote = isAixAction || (BRAIN_ATTENTION_UI && !aixView.metaFresh) ? null : bannerAixMeta?.note;
            if (tasks.length > 0) return (
              <div className="flex items-center gap-2 border-b border-[#a5d6a7] px-3 py-1.5 md:px-4" style={{ background: "linear-gradient(90deg, #e8f5e9, #f1f8e9)" }}>
                <svg className="h-3.5 w-3.5 shrink-0 text-[#2e7d32]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M4 11a9 9 0 0 1 9 9" /><path d="M4 4a16 16 0 0 1 16 16" /><circle cx="5" cy="19" r="1" fill="currentColor" />
                </svg>
                <span className="text-[12px] font-bold text-[#1b5e20]">
                  やること: {(() => {
                    const TASK_LABEL_MAP: Record<string, string> = {
                      property_check: "物件確認",
                      property_send: "物件ピックアップした",
                      estimate_sheet: "見積書対応中",
                    };
                    const counts: Record<string, number> = {};
                    for (const t of tasks) {
                      const lbl = TASK_LABEL_MAP[t.task_type] ?? (t.task_type.startsWith("aix:") ? (BRAIN_AIX_LABELS[t.task_type.slice(4)] ?? t.task_type.slice(4)) : t.task_type);
                      counts[lbl] = (counts[lbl] ?? 0) + 1;
                    }
                    return Object.entries(counts).map(([lbl, n]) => n > 1 ? `${n}件${lbl}` : lbl).join("・");
                  })()}
                </span>
              </div>
            );
            if (brainNote) return (
              <div className="flex items-center gap-2 border-b border-[#c5cae9] px-3 py-1.5 md:px-4" style={{ background: "linear-gradient(90deg, #e8eaf6, #f3f4ff)" }}>
                <svg className="h-3.5 w-3.5 shrink-0 text-[#3949ab]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M4 11a9 9 0 0 1 9 9" /><path d="M4 4a16 16 0 0 1 16 16" /><circle cx="5" cy="19" r="1" fill="currentColor" />
                </svg>
                <span className="text-[12px] font-bold text-[#283593] truncate">{brainNote}</span>
              </div>
            );
            return null;
          })()}

          {/* 申込フォーム自動検知バナー */}
          {isApplyFormDetected && !dismissedApplyFormIds.has(applyFormDismissKey) && (
            <div className="flex items-center gap-2 border-b border-[#f8bbd0] px-4 py-2.5" style={{ background: "linear-gradient(90deg, #fce4ec, #fff0f5)" }}>
              <span className="text-base shrink-0">📝</span>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold text-[#c2185b]">申込フォームが届きました！</span>
                <span className="ml-1 text-[10px] text-[#e91e63]">ステータスを申込・審査中に変更しますか？</span>
              </div>
              <button
                onClick={() => setDismissedApplyFormIds((prev) => new Set([...prev, applyFormDismissKey]))}
                className="shrink-0 text-[10px] text-[#e91e63] active:opacity-60"
              >✕</button>
              <button
                onClick={async () => {
                  setDismissedApplyFormIds((prev) => new Set([...prev, applyFormDismissKey]));
                  await updateConversationStatus("applying");
                }}
                className="shrink-0 rounded-full bg-[#e91e63] px-2.5 py-1 text-[10px] font-bold text-white active:opacity-70"
              >申込に変更</button>
            </div>
          )}

          {announcements.length > 0 && (
            <button
              onClick={() => setShowAnnouncementList(true)}
              className="flex w-full items-center gap-2 border-b border-[#e9edef] bg-[#fffbe6] px-4 py-2.5 text-left"
            >
              <span className="shrink-0 text-base">📌</span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12px] text-[#8696a0]">
                  {announcements[announcements.length - 1].text !== "[画像]"
                    ? announcements[announcements.length - 1].text
                    : "📎 画像"}
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[#f0a500] px-2 py-0.5 text-[10px] font-bold text-white">
                {announcements.length}件
              </span>
            </button>
          )}

          <div ref={chatScrollRef} className="flex-1 overflow-y-auto px-3 py-4 md:px-6">
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-3.5">
              {(() => {
                // 検索中でもトークは絞り込まず全件表示する（LINEと同じ挙動）。
                // 本文ヒットは searchHitMsgIds で枠を付け、開いた時にヒット位置へスクロールする
                const displayMessages = groupImageMessages(selectedConversation.messages);
                if (displayMessages.length === 0) {
                  return (
                    <div className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-[#667781] shadow-sm">
                      メッセージがありません
                    </div>
                  );
                }
                let lastDate = "";
                return displayMessages.flatMap((message, idx) => {
                  const msgDate = message.rawCreatedAt
                    ? new Date(message.rawCreatedAt).toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" })
                    : "";
                  // 新着物件カード（スタッフだけ）を時系列の位置に・日付の区切り込みで先に入れる（2026-09-27）
                  const nac = newArrivalElems(nacTalkSend, idx > 0 ? displayMessages[idx - 1].rawCreatedAt : null, message.rawCreatedAt, lastDate, `nac-${idx}`);
                  lastDate = nac.lastDate;
                  const showDate = msgDate && msgDate !== lastDate;
                  if (showDate) lastDate = msgDate;
                  const isCustomer = message.sender === "customer";
                  const elems: ReactNode[] = [...nac.elems];
                  if (showDate) {
                    elems.push(
                      <div key={`date-${idx}`} className="flex items-center gap-3 py-2">
                        <div className="h-px flex-1 bg-[#e9edef]" />
                        <span className="rounded-full bg-[#e9edef] px-3 py-1 text-[11px] text-[#8696a0]">{msgDate}</span>
                        <div className="h-px flex-1 bg-[#e9edef]" />
                      </div>
                    );
                  }
                  const isAiMatch = (selectedId
                    ? (aiSearchMessageIds[selectedId] || []).includes(message.id)
                    : false) || searchHitMsgIds.includes(message.id);
                  elems.push(
                    <div
                      key={message.id}
                      id={`msg-${message.id}`}
                      className={`flex flex-col gap-0.5 ${isCustomer ? "items-start" : "items-end"} ${isAiMatch ? "rounded-2xl ring-2 ring-[#2196F3] ring-offset-2" : ""}`}
                    >
                      {flaggedIds.has(message.id) && (
                        <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-600">
                          ！要対応
                        </span>
                      )}
                      <div className={`flex items-end gap-1 ${isCustomer ? "justify-start" : "justify-end"}`}>
                        {!isCustomer && message.text && message.text !== "[画像]" && message.text !== "[動画]" && (
                          <button
                            onClick={() => starMessage(message.id, message.text)}
                            className={`mb-0.5 shrink-0 text-[15px] leading-none transition-all duration-150 active:scale-110 ${starredMsgIds.has(message.id) ? "text-yellow-400" : "text-[#ccc] hover:text-yellow-300"}`}
                            title="良い返信例として★登録"
                          >
                            {starredMsgIds.has(message.id) ? "★" : "☆"}
                          </button>
                        )}
                        {!isCustomer && (
                          <span className="mb-0.5 shrink-0 text-[10px] leading-none text-[#667781]">
                            {message.time}
                          </span>
                        )}
                        <div
                          className="max-w-[86%] md:max-w-[74%] select-none"
                          onTouchStart={(e) => startLongPress(message.id, message.text, message.sender, e)}
                          onTouchEnd={cancelLongPress}
                          onTouchMove={cancelLongPress}
                          onContextMenu={(e) => { e.preventDefault(); setContextMenu({ messageId: message.id, x: e.clientX, y: e.clientY, text: message.text, sender: message.sender }); }}
                        >
                          {/* 2026-09-21 竹内（黒明様お部屋探し）: LINE グループでは誰の発言かを出す */}
                          {isCustomer && message.speakerName && (
                            <div className="mb-1 text-[11px] font-semibold text-slate-500">{message.speakerName}</div>
                          )}
                          {/* 引用（リプライ）元メッセージの表示 */}
                          {isCustomer && message.quotedMessageId && (
                            <QuotedReplyBanner
                              source={quotedMessageMap.get(message.quotedMessageId)}
                              targetMsgId={lineMessageIdToMsgId.get(message.quotedMessageId)}
                              account={selectedConversation.account}
                              customerName={selectedConversation.customerName}
                              onOpenImage={(url) => { setLightboxImages([url]); setLightboxIndex(0); }}
                            />
                          )}
                          <div
                            className={`rounded-2xl text-[15px] leading-6 shadow-sm ${
                              isCustomer
                                ? "rounded-bl-md bg-white text-[#3d4a52]"
                                : "rounded-br-md text-[#3d4a52]"
                            } ${flaggedIds.has(message.id) ? "ring-2 ring-orange-300" : ""}`}
                            style={!isCustomer ? { backgroundColor: "rgba(220,248,198,0.55)" } : undefined}
                          >
                            {/* 2026-09-17 竹内（友哉事例）: お客様が送った PDF 等のファイル。
                                公式 LINE には出るのにアプリには何も出ていなかった（webhook が file を捨てていた） */}
                            {(message.text || "").startsWith("[ファイル]") && (() => {
                              const name = message.fileName || (message.text || "").replace(/^\[ファイル\]\s*/, "") || "ファイル";
                              const expired = !!message.imageExpiresAt && new Date(message.imageExpiresAt) < new Date();
                              const recent = message.rawCreatedAt && Date.now() - new Date(message.rawCreatedAt).getTime() < 10 * 60 * 1000;
                              return (
                                <div className="flex items-center gap-2 px-3 py-2.5">
                                  <span className="text-[20px] leading-none">📄</span>
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-[13px] font-medium text-[#3d4a52]">{name}</div>
                                    {message.fileUrl && !expired ? (
                                      <a
                                        href={message.fileUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[11px] text-blue-600 underline"
                                      >
                                        開く / ダウンロード
                                      </a>
                                    ) : (
                                      <div className="text-[11px] text-gray-400">
                                        {expired ? "保存期間が終了しました" : recent ? "ファイルを受信中…" : "ファイルを取得できませんでした"}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })()}
                            {/* 保存期間終了 */}
                            {/* 2026-09-22: 読み取り文付き（「[画像] 物件名…」）の画像も期限が切れたら同じ表示にする（旧は「[画像]」ちょうどの時だけ） */}
                            {!message.imageUrl && (message.text || "").startsWith("[画像]") && message.imageExpiresAt && new Date(message.imageExpiresAt) < new Date() && (
                              <div className="flex items-center gap-1.5 px-3 py-2 text-[13px] text-gray-400">
                                <span>🔒</span>
                                <span>保存期間が終了しました</span>
                              </div>
                            )}
                            {/* 受信直後で画像を取得中（空の枠だけにしない。10分たっても無ければ取得失敗） */}
                            {!message.imageUrl && (message.text || "").startsWith("[画像]")
                              && !(message.imageExpiresAt && new Date(message.imageExpiresAt) < new Date()) && (() => {
                              const recent = message.rawCreatedAt && Date.now() - new Date(message.rawCreatedAt).getTime() < 10 * 60 * 1000;
                              return (
                                <div className="flex items-center gap-1.5 px-3 py-2 text-[13px] text-gray-400">
                                  <span>🖼️</span>
                                  <span>{recent ? "画像を受信中…" : "画像を取得できませんでした"}</span>
                                </div>
                              );
                            })()}
                            {message.imageUrl && (() => {
                              // 期限切れチェック
                              if (message.imageExpiresAt && new Date(message.imageExpiresAt) < new Date()) {
                                return (
                                  <div className="flex items-center gap-1.5 px-3 py-2 text-[13px] text-gray-400">
                                    <span>🔒</span>
                                    <span>保存期間が終了しました</span>
                                  </div>
                                );
                              }
                              let imgs: string[];
                              try {
                                imgs = message.imageUrl!.startsWith("[")
                                  ? JSON.parse(message.imageUrl!)
                                  : [message.imageUrl!];
                              } catch {
                                imgs = [message.imageUrl!];
                              }
                              const hasText = message.text && message.text !== "[画像]" && message.text !== "[動画]";
                              const roundB = hasText ? "rounded-b-none" : "";
                              // 動画の場合
                              if (imgs.length === 1 && isVideoUrl(imgs[0])) {
                                return (
                                  <video
                                    src={imgs[0]}
                                    controls
                                    playsInline
                                    className={`max-h-72 w-full rounded-2xl object-cover ${roundB}`}
                                    style={{ background: "#000" }}
                                  />
                                );
                              }
                              const openLightbox = (idx: number) => {
                                setLightboxImages(imgs);
                                setLightboxIndex(idx);
                              };
                              if (imgs.length === 1) {
                                return (
                                  <img
                                    src={imgs[0]}
                                    alt="送信画像"
                                    onClick={() => openLightbox(0)}
                                    className={`max-h-56 w-full cursor-pointer rounded-2xl object-cover ${roundB}`}
                                  />
                                );
                              }
                              if (imgs.length === 2) {
                                return (
                                  <div className={`grid grid-cols-2 gap-0.5 overflow-hidden rounded-2xl ${roundB}`}>
                                    {imgs.map((url, idx) => (
                                      <img key={idx} src={url} alt={`画像${idx + 1}`} onClick={() => openLightbox(idx)} className="aspect-square w-full cursor-pointer object-cover" />
                                    ))}
                                  </div>
                                );
                              }
                              if (imgs.length === 3) {
                                // LINE風: 左1枚大きく(60%) + 右2枚縦並び(40%)
                                return (
                                  <div className={`flex gap-0.5 overflow-hidden rounded-2xl ${roundB}`} style={{ height: 200 }}>
                                    <img src={imgs[0]} alt="画像1" onClick={() => openLightbox(0)} className="w-[60%] cursor-pointer object-cover" style={{ objectFit: "cover" }} />
                                    <div className="flex w-[40%] flex-col gap-0.5">
                                      <img src={imgs[1]} alt="画像2" onClick={() => openLightbox(1)} className="h-1/2 w-full cursor-pointer object-cover" />
                                      <img src={imgs[2]} alt="画像3" onClick={() => openLightbox(2)} className="h-1/2 w-full cursor-pointer object-cover" />
                                    </div>
                                  </div>
                                );
                              }
                              // 4枚以上: LINE風2列グリッド（全枚数表示）
                              return (
                                <div className={`grid grid-cols-2 gap-0.5 overflow-hidden rounded-2xl ${roundB}`}>
                                  {imgs.map((url, idx) => (
                                    <img
                                      key={idx}
                                      src={url}
                                      alt={`画像${idx + 1}`}
                                      onClick={() => openLightbox(idx)}
                                      className="aspect-square w-full cursor-pointer object-cover"
                                    />
                                  ))}
                                </div>
                              );
                            })()}
                            {message.text && message.text !== "[画像]" && message.text !== "[動画]"
                              && !message.text.startsWith("[ファイル]") /* 2026-09-17 友哉事例: 上のファイルのカードで出しているので本文は二重に出さない */ && (
                              <div className="whitespace-pre-wrap break-words px-4 py-2.5">{renderTextWithLinks(message.text)}</div>
                            )}
                          </div>
                        </div>
                        {isCustomer && (
                          <span className="mb-0.5 shrink-0 text-[10px] leading-none text-[#667781]">
                            {message.time}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                  if (idx === displayMessages.length - 1) elems.push(...newArrivalElems(nacTalkSend, message.rawCreatedAt, null, lastDate, "nac-tail").elems);
                  return elems;
                });
              })()}
              {generating && (
                <div className="flex justify-end">
                  <div className="rounded-2xl rounded-br-md bg-white px-4 py-3 text-sm text-[#667781] shadow-sm">
                    返信案を生成中...
                  </div>
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          </div>

          <div
            ref={bottomPanelRef}
            className="border-t border-[#e9edef] bg-white px-2 pt-1.5 md:px-3"
            style={{
              flexShrink: 0,
              paddingBottom: keyboardHeight > 100 ? "4px" : "max(10px, env(safe-area-inset-bottom))",
              overflowY: keyboardHeight > 100 ? "auto" : "visible",
              maxHeight: keyboardHeight > 100 ? `${Math.min((viewportHeight ?? 500) - 160, 520)}px` : "none",
              touchAction: keyboardHeight > 100 ? "pan-y" : "auto",
            }}
          >
            {error ? (
              <div className="mb-2 flex items-center justify-between rounded-xl bg-red-50 px-3 py-2 text-xs text-red-600">
                <span>{error}</span>
                {error.includes("LINEの送信上限") ? (
                  // 月間上限は再試行しても解決しない → 再試行ボタンの代わりにLINE管理画面へのリンクを表示
                  <a href="https://manager.line.biz/" target="_blank" rel="noopener noreferrer" className="ml-3 shrink-0 font-bold text-[#1565C0] active:opacity-60">LINEプランを確認</a>
                ) : sendRetryable && error.startsWith("⚠️ 送信の返事が来ませんでした") ? (
                  // 2026-10-23 届いたか分からない送信: 同じ印で送り直す（届いていれば LINE は送らない＝二重にならない）
                  <button onClick={() => { void executeSend(); }} disabled={sending} className="ml-3 shrink-0 font-bold text-[#1565C0] active:opacity-60 disabled:opacity-40">もう一度送る</button>
                ) : (
                  <button onClick={() => { void fetchConversationsAndMessages(); }} className="ml-3 shrink-0 font-bold text-[#1565C0] active:opacity-60">再試行</button>
                )}
              </div>
            ) : staffReasonAsk && staffReasonAsk.cid === selectedConversation?.id ? (
              <StaffReasonTap ask={staffReasonAsk} onDone={closeStaffReason} />
            ) : sendNotice ? (
              <div className="mb-2 flex items-center justify-between rounded-xl bg-green-50 px-3 py-2 text-xs text-green-700">
                <span>✓ {sendNotice}</span>
                <button onClick={() => setSendNotice("")} className="ml-3 shrink-0 font-bold text-green-700 active:opacity-60">閉じる</button>
              </div>
            ) : null}

            {/* 2026-10-20 すれ違い（設計知見 P1 54ec8c71）: 文を作った後にお客様の新しい LINE が届いた時の確かめ */}
            {staleSend && (
              <div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/40 px-4 pb-6 sm:items-center" onClick={() => setStaleSend(null)}>
                <div className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
                  <p className="text-[14px] font-bold text-[#c2410c]">お客様から新しい LINE が届いています</p>
                  <p className="mt-1 text-[12px] text-[#555]">入力欄の文は、この発言より前に作った物です。新しい発言に答えているか確かめてください。</p>
                  {staleSend.newerText ? (
                    <p className="mt-2 max-h-28 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[#f0f2f5] px-3 py-2 text-[13px] text-[#111b21]">{staleSend.newerText}</p>
                  ) : null}
                  <div className="mt-3 flex flex-col gap-2">
                    <button
                      className="rounded-xl bg-[#1565C0] py-2.5 text-[13px] font-bold text-white active:opacity-80"
                      onClick={() => { setStaleSend(null); composerBaseAtRef.current = null; void generateReply(); }}
                    >新しい発言を含めて作り直す</button>
                    <button
                      className="rounded-xl border border-[#d0d7de] py-2.5 text-[13px] font-semibold text-[#111b21] active:bg-[#f0f2f5]"
                      onClick={() => { const mode = staleSend.mode; setStaleSend(null); allowStaleRef.current = true; if (mode === "schedule") void executeScheduleSend(); else void executeSend(); }}
                    >確認したのでこのまま送る</button>
                    <button
                      className="py-2 text-[12px] text-[#667781] active:opacity-60"
                      onClick={() => { composerBaseAtRef.current = staleSend.newerAt || composerBaseAtRef.current; setStaleSend(null); }}
                    >やめて書き直す</button>
                  </div>
                </div>
              </div>
            )}

            {/* 返信対象メッセージ指定インジケーター */}
            {targetOverrideMessage && (
              <div className="mb-2 flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] font-semibold text-blue-500">この文に返信</p>
                  <p className="truncate text-[12px] text-blue-700">{targetOverrideMessage.text}</p>
                </div>
                <button
                  onClick={() => setTargetOverrideMessage(null)}
                  className="shrink-0 text-blue-400 active:text-blue-600"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
              </div>
            )}

            {selectedImagePreviews.length > 0 && (
              <div className="mb-2 flex gap-2 overflow-x-auto">
                {selectedImagePreviews.map((preview, i) => (
                  <div key={i} className="relative shrink-0">
                    <img src={preview} alt="preview" className="h-14 w-14 rounded-lg object-cover" />
                    <button
                      onClick={() => removeSelectedImage(i)}
                      className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[9px] font-bold text-white"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* ✨ sparkleボトムシート（fixed・会話が上に見えるまま） */}
            {showSparkleModal && (
              <div
                className="fixed bottom-0 left-0 right-0 z-50 rounded-t-2xl bg-white shadow-[0_-6px_24px_rgba(0,0,0,0.13)] border-t border-[#e0d4ff] px-4 pt-3 pb-6"
                onClick={(e) => e.stopPropagation()}
              >
                {/* ドラッグハンドル */}
                <div className="flex justify-center mb-2">
                  <div className="h-1 w-10 rounded-full bg-[#d1d7db]" />
                </div>

                {/* ヘッダー */}
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[13px] font-bold text-[#6c3fc7]">✨ AI返信を指定生成</span>
                  <button
                    onClick={() => { setShowSparkleModal(false); setSparkleKeywords([]); setSparkleKeywordInput(""); setSparkleAddingNew(false); setSparkleNewText(""); setSparkleMeetingPlaceOpen(false); setSparkleMeetingPlace(""); setSparkleNoEmoji(false); setSparkleAttitudes([]); setSparkleScreenshot(null); setSparkleScreenshotPreview(""); }}
                    className="flex h-6 w-6 items-center justify-center rounded-full bg-[#f0f2f5] text-[#667781] text-[13px]"
                  >×</button>
                </div>

                {/* スクショ添付（任意） */}
                <div className="mb-3">
                  <label className="text-[11px] font-bold text-[#667781] mb-1 block">📎 トークのスクショ（任意）</label>
                  {sparkleScreenshotPreview ? (
                    <div className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={sparkleScreenshotPreview} alt="スクショ" className="w-full max-h-32 object-contain rounded-xl border border-[#e0d4ff] bg-[#faf5ff]" />
                      <button
                        onClick={() => { setSparkleScreenshot(null); setSparkleScreenshotPreview(""); }}
                        className="absolute top-1.5 right-1.5 rounded-full bg-black/50 w-5 h-5 flex items-center justify-center text-white text-[10px] font-bold"
                      >✕</button>
                      <span className="absolute bottom-1.5 left-2 rounded-full bg-[#6c3fc7]/80 text-white text-[9px] px-2 py-0.5">スクショを読み取り中...</span>
                    </div>
                  ) : (
                    <label className="flex items-center gap-2 w-full rounded-xl border border-dashed border-[#c5b0f0] bg-[#faf5ff] px-3 py-2 cursor-pointer active:bg-[#f3e8ff] transition-colors">
                      <span className="text-base">📱</span>
                      <span className="text-[11px] text-[#6c3fc7] font-medium">お客さんとのトークを添付する</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = () => {
                            const dataUrl = String(reader.result ?? "");
                            setSparkleScreenshotPreview(dataUrl);
                            const [header, base64] = dataUrl.split(",");
                            const mediaType = header.match(/data:([^;]+)/)?.[1] ?? "image/jpeg";
                            setSparkleScreenshot({ base64, mediaType });
                          };
                          reader.readAsDataURL(file);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                </div>

                {/* キーワード入力（タグ形式） */}
                <div className="relative mb-3">
                  <label className="text-[11px] font-bold text-[#667781] mb-1 block">キーワード（任意）</label>
                  <div className="min-h-[42px] w-full rounded-xl border border-[#d1d7db] px-2.5 py-1.5 flex flex-wrap gap-1.5 focus-within:border-[#b39ddb]">
                    {sparkleKeywords.map((kw, i) => (
                      <span key={i} className="flex items-center gap-1 rounded-full bg-[#ede7ff] border border-[#c5b0f0] px-2.5 py-0.5 text-[11px] font-medium text-[#6c3fc7]">
                        {kw}
                        <button
                          onClick={() => setSparkleKeywords(prev => prev.filter((_, j) => j !== i))}
                          className="text-[#9c7fcc] leading-none font-bold"
                        >×</button>
                      </span>
                    ))}
                    <input
                      type="text"
                      value={sparkleKeywordInput}
                      onChange={(e) => setSparkleKeywordInput(e.target.value)}
                      onFocus={() => setShowKeywordSuggest(true)}
                      onBlur={() => setTimeout(() => setShowKeywordSuggest(false), 150)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          if (sparkleKeywordInput.trim()) {
                            const kw = sparkleKeywordInput.trim();
                            setSparkleKeywords(prev => [...prev, kw]);
                            addKeywordToHistory(kw);
                            setSparkleKeywordInput("");
                          } else if (sparkleKeywords.length > 0 || sparkleSelectedSituations.length > 0) {
                            handleSparkleGenerate();
                          }
                        }
                        if (e.key === "Backspace" && !sparkleKeywordInput && sparkleKeywords.length > 0) {
                          setSparkleKeywords(prev => prev.slice(0, -1));
                        }
                      }}
                      placeholder={sparkleKeywords.length === 0 ? "例: フィレンツェ1109号室、駅近を強調（Enterで追加）" : "Enterで追加"}
                      className="flex-1 min-w-[100px] py-0.5 text-[12px] outline-none bg-transparent"
                    />
                  </div>
                  {/* 履歴サジェストドロップダウン */}
                  {showKeywordSuggest && (() => {
                    const suggestions = sparkleKeywordHistory.filter(
                      (h) => h.toLowerCase().includes(sparkleKeywordInput.toLowerCase()) && !sparkleKeywords.includes(h)
                    );
                    if (suggestions.length === 0) return null;
                    return (
                      <div className="absolute left-0 right-0 z-50 mt-1 overflow-hidden rounded-xl border border-[#d1d7db] bg-white shadow-lg">
                        {suggestions.slice(0, 8).map((h, i) => (
                          <button
                            key={i}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setSparkleKeywords((prev) => [...prev, h]);
                              addKeywordToHistory(h);
                              setSparkleKeywordInput("");
                              setShowKeywordSuggest(false);
                            }}
                            className="flex w-full items-center gap-2 border-b border-[#f0f2f5] px-3 py-2.5 text-left text-[12px] text-[#111b21] last:border-b-0 active:bg-[#f0f2f5]"
                          >
                            <span className="text-[11px] text-[#bbb]">🕐</span>
                            <span>{h}</span>
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                {/* 向き合い方ボタン */}
                <div className="mb-3">
                  <label className="mb-1.5 block text-[11px] font-bold text-[#667781]">向き合い方（複数OK）</label>
                  <div className="flex flex-wrap gap-1.5">
                    {ATTITUDE_OPTIONS.map((a) => {
                      const selected = sparkleAttitudes.includes(a);
                      return (
                        <button
                          key={a}
                          onClick={() => setSparkleAttitudes(prev => selected ? prev.filter(x => x !== a) : [...prev, a])}
                          className={`rounded-full border px-3 py-1 text-[12px] font-medium transition-all ${selected ? "border-[#2196f3] bg-[#e3f2fd] text-[#1565c0]" : "border-[#d1d7db] bg-white text-[#444]"}`}
                        >{a}</button>
                      );
                    })}
                  </div>
                </div>

                {/* 状況ボタン */}
                <div className="mb-3">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-[11px] font-bold text-[#667781]">訴求内容を選ぶ（複数OK）</label>
                    <div className="flex rounded-full border border-[#d1d7db] overflow-hidden text-[10px] font-bold">
                      <button
                        onClick={() => setSparkleNoEmoji(false)}
                        className={`px-2.5 py-0.5 transition-colors ${!sparkleNoEmoji ? "bg-[#6c3fc7] text-white" : "bg-white text-[#888]"}`}
                      >絵文字あり</button>
                      <button
                        onClick={() => setSparkleNoEmoji(true)}
                        className={`px-2.5 py-0.5 transition-colors ${sparkleNoEmoji ? "bg-[#6c3fc7] text-white" : "bg-white text-[#888]"}`}
                      >絵文字なし</button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[...DEFAULT_SPARKLE_SITUATIONS, ...sparkleSituations].map((s) => {
                      const selected = sparkleSelectedSituations.includes(s);
                      return (
                        <button
                          key={s}
                          onClick={() => setSparkleSelectedSituations((prev) => selected ? prev.filter((x) => x !== s) : [...prev, s])}
                          className={`rounded-full border px-3 py-1 text-[12px] font-medium transition-all ${selected ? "border-[#7c4dff] bg-[#ede7ff] text-[#6c3fc7]" : "border-[#d1d7db] bg-white text-[#444]"}`}
                        >
                          {s}
                        </button>
                      );
                    })}
                    {!sparkleAddingNew ? (
                      <button
                        onClick={() => { setSparkleAddingNew(true); setSparkleNewText(""); }}
                        className="rounded-full border border-dashed border-[#b39ddb] px-3 py-1 text-[12px] text-[#9c7fcc]"
                      >
                        ＋ 追加
                      </button>
                    ) : (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={sparkleNewText}
                          onChange={(e) => setSparkleNewText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && sparkleNewText.trim()) {
                              const newSit = sparkleNewText.trim();
                              const updated = [...sparkleSituations, newSit];
                              setSparkleSituations(updated);
                              localStorage.setItem("sparkleSituations", JSON.stringify(updated));
                              setSparkleSelectedSituations((prev) => [...prev, newSit]);
                              setSparkleNewText(""); setSparkleAddingNew(false);
                            }
                            if (e.key === "Escape") { setSparkleAddingNew(false); setSparkleNewText(""); }
                          }}
                          placeholder="新しい状況"
                          autoFocus
                          className="rounded-xl border border-[#b39ddb] px-2 py-1 text-[12px] w-28 outline-none"
                        />
                        <button
                          onClick={() => {
                            if (!sparkleNewText.trim()) { setSparkleAddingNew(false); return; }
                            const newSit = sparkleNewText.trim();
                            const updated = [...sparkleSituations, newSit];
                            setSparkleSituations(updated);
                            localStorage.setItem("sparkleSituations", JSON.stringify(updated));
                            setSparkleSelectedSituations((prev) => [...prev, newSit]);
                            setSparkleNewText(""); setSparkleAddingNew(false);
                          }}
                          className="rounded-full bg-[#7c4dff] px-2 py-1 text-[11px] font-bold text-white"
                        >追加</button>
                      </div>
                    )}
                    {/* 集合場所ボタン */}
                    <button
                      onClick={() => setSparkleMeetingPlaceOpen((v) => !v)}
                      className={`rounded-full border px-3 py-1 text-[12px] font-medium transition-all ${sparkleMeetingPlace ? "border-[#00897b] bg-[#e0f2f1] text-[#00695c]" : sparkleMeetingPlaceOpen ? "border-[#7c4dff] bg-[#ede7ff] text-[#6c3fc7]" : "border-[#d1d7db] bg-white text-[#444]"}`}
                    >
                      集合場所{sparkleMeetingPlace ? " ✓" : ""}
                    </button>

                  </div>

                  {/* 集合場所：テキスト入力＋画像読み取りUI */}
                  {sparkleMeetingPlaceOpen && (
                    <div className="mt-2 rounded-2xl border border-[#b2dfdb] bg-[#f0faf9] px-3 py-2.5">
                      <p className="mb-2 text-[11px] text-[#667781]">手入力 または 画像から自動読み取り</p>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={sparkleMeetingPlace}
                          onChange={(e) => { setSparkleMeetingPlace(e.target.value); setSparkleMeetingPlaceName(""); setSparkleMeetingPlaceAddr(""); }}
                          placeholder="例: フィレンツェ 〒532-0011 大阪府..."
                          className="flex-1 rounded-xl border border-[#b2dfdb] bg-white px-3 py-2 text-[12px] outline-none focus:border-[#00897b]"
                        />
                        <label className={`shrink-0 flex items-center gap-1 rounded-xl border px-2.5 py-2 text-[11px] font-bold cursor-pointer transition-all ${sparkleMeetingPlaceLoading ? "border-[#b2dfdb] text-[#aaa]" : "border-[#00897b] text-[#00695c] bg-white active:bg-[#e0f2f1]"}`}>
                          {sparkleMeetingPlaceLoading ? (
                            <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#00897b] border-t-transparent" />
                          ) : "画像"}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            disabled={sparkleMeetingPlaceLoading}
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              setSparkleMeetingPlaceLoading(true);
                              try {
                                const base64 = await new Promise<string>((resolve, reject) => {
                                  const reader = new FileReader();
                                  reader.onload = () => resolve((reader.result as string).split(",")[1]);
                                  reader.onerror = reject;
                                  reader.readAsDataURL(file);
                                });
                                const res = await fetch("/api/extract-meeting-place", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ image_base64: base64, media_type: file.type }),
                                });
                                const data = await res.json() as { ok: boolean; meeting_place?: string; name?: string; address?: string; error?: string };
                                if (data.ok && data.meeting_place) {
                                  setSparkleMeetingPlace(data.meeting_place);
                                  setSparkleMeetingPlaceName(data.name ?? "");
                                  setSparkleMeetingPlaceAddr(data.address ?? "");
                                } else {
                                  alert(data.error || "物件名・住所を読み取れませんでした。別の画像をお試しください。");
                                }
                              } catch {
                                alert("読み取りに失敗しました。再度お試しください。");
                              } finally {
                                setSparkleMeetingPlaceLoading(false);
                                e.target.value = "";
                              }
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>

                {/* 生成ボタン */}
                <button
                  onClick={handleSparkleGenerate}
                  disabled={sparkleGenerating}
                  className="w-full rounded-2xl bg-gradient-to-r from-[#7c4dff] to-[#3d9cf5] py-2.5 text-[13px] font-bold text-white shadow-md disabled:opacity-40 active:opacity-80 transition-opacity"
                >
                  {sparkleGenerating ? (
                    <span className="flex items-center justify-center gap-2">
                      <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      生成中...
                    </span>
                  ) : "✨ この指示で生成する"}
                </button>
              </div>
            )}

            {/* アクションボタン列（入力欄の上）- overflow-x-auto で幅固定・横スクロール */}
            <div className="mb-1.5 flex items-center gap-1.5 overflow-x-auto">


              <span className="shrink-0 flex flex-col items-start">
                <button
                  onClick={generateReply}
                  disabled={generating || !selectedConversation.id}
                  className={`shrink-0 flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm disabled:opacity-40 active:scale-95 transition-all duration-75 ${generating ? "border-blue-300 bg-blue-50 text-blue-600" : nextAixBannerBacked ? "border-gray-200 bg-gray-100 text-gray-400" : "border-[#d1d7db] bg-white text-[#111b21]"}`}
                >
                  {generating ? (
                    <>
                      <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-blue-400 border-t-transparent" />
                      作成中...
                    </>
                  ) : replyDraft ? (<><svg className="inline shrink-0 mr-1" style={{verticalAlign:"-2px"}} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M23 4v6h-6"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>再生成</>) : "AI文案を作成"}
                </button>
                {nextAixBannerBacked && (
                  <span className="text-[10px] text-gray-400 mt-0.5 whitespace-nowrap">AIXバナーの推薦を先にご確認ください</span>
                )}
              </span>


              {/* 2択モード中（two_choice_mode=true かつ カード未却下）は通常AIXボタンを非表示（重複操作防止） */}
              {/* 2026-09-27（F）: 隠すのは2択のカードを実際に出している時だけ（旧は判断に2択があれば鮮度・カードの有無を見ずに隠していた） */}
              {!aixView.aixMenuButtonHidden && (
              <button
                onClick={() => {
                  if (activeAixFlow) {
                    setActiveAixFlow(null);
                  } else {
                    setShowAixMenu(true); setShowStatusMenu(false);
                    setSuggestedAixAction(null);
                    if (selectedConversation?.id && selectedConversation?.status) {
                      const _brainAction = selectedConversation.suggestedAixMeta?.action;
                      const _brainEnforcement = selectedConversation.suggestedAixMeta?.enforcement_level;
                      const _aixParams = new URLSearchParams({ conversation_status: selectedConversation.status, conversation_id: selectedConversation.id });
                      if (_brainAction) _aixParams.set("brain_action", _brainAction);
                      if (_brainEnforcement) _aixParams.set("brain_enforcement", _brainEnforcement);
                      fetch(`/api/aix/suggest?${_aixParams.toString()}`)
                        .then((r) => r.json() as Promise<{ ok: boolean; suggested_action?: string | null }>)
                        .then((d) => { if (d.ok && d.suggested_action) setSuggestedAixAction(d.suggested_action); })
                        .catch(() => {});
                    }
                  }
                }}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold shadow-sm active:scale-95 transition-all duration-75 ${
                  activeAixFlow
                    ? "border-transparent text-white"
                    : aixView.pulse === "property_check_result"
                      ? "border-[#4CAF50] bg-white text-[#2E7D32] animate-pulse ring-2 ring-[#4CAF50] ring-offset-1"
                      : aixView.pulse === "meeting_place"
                        ? "border-[#00838F] bg-white text-[#00838F] animate-pulse ring-2 ring-[#00838F] ring-offset-1"
                        : aixView.pulse === "estimate_sheet"
                          ? "border-[#FF9800] bg-white text-[#E65100] animate-pulse ring-2 ring-[#FF9800] ring-offset-1"
                          : "border-[#d1d7db] bg-white text-[#111b21]"
                }`}
                style={activeAixFlow ? { backgroundColor: AIX_ACTION_META[activeAixFlow]?.color } : undefined}
                title={activeAixFlow ? `${AIX_ACTION_META[activeAixFlow]?.label}フロー中 — タップで解除` : "AIXメニュー"}
              >
                {activeAixFlow ? `${AIX_ACTION_META[activeAixFlow]?.label} ×` : "AIX"}
              </button>
              )}

              {/* 2026-12-10 昼 竹内さんの決定「電話の内容を入れるは電話完了した後に画面に表示・むきだしにしない」: 並びの「📞 電話の内容を入れる」は外した。
                  入口は AIX【電話する→電話終了後】（AixModal の phone_followup）だけ＝何を確かめたか／どの部屋／結果と、確認の札の初めの値はそちら */}

              {/* ✅ 確認したショートカットボタン（AIXフロー中・確認誘導なし時は非表示） */}
              {!activeAixFlow && guideToCheckResult && (
                <button
                  onClick={() => {
                    setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("property_check_result");
                    // 条件側はブレインのピッカーを開く（代表・オーナー・その他の時は AIX メニューの「確認した（条件・交渉）」から）
                    const CP_OK = ["vacate_date", "mgmt_move_in", "mgmt_initial_cost", "mgmt_proxy", "mgmt_two_person", "mgmt_occupant", "mgmt_room_hold", "mgmt_floor_color", "mgmt_lifeline", "mgmt_guarantor", "mgmt_company", "mgmt_parking", "mgmt_pet", "mgmt_equipment", "mgmt_availability", "nearby_parking", "owner_other", "mgmt_screening", "mgmt_application_status", "mgmt_contract_terms", "mgmt_rent_negotiation", "mgmt_surroundings", "room_vacancies", "sent_equipment"] as const;
                    if (guideCheckPattern && (CP_OK as readonly string[]).includes(guideCheckPattern)) setAixInitCheckPattern(guideCheckPattern as (typeof CP_OK)[number]);
                    openAixDirect("property_check_result");
                  }}
                  className="shrink-0 rounded-full border border-[#4CAF50] bg-white px-3 py-1.5 text-xs font-bold text-[#2E7D32] shadow-sm active:scale-95 transition-all duration-75"
                  title={guideCheckPattern ? "AIX「確認した（条件・交渉）」を直接開く" : "AIX「物件確認した（募集状況）」を直接開く"}
                >
                  {guideCheckPattern ? "✓ 確認した" : "✓ 物件確認した"}
                </button>
              )}

              {/* ✨ sparkleボタン（本文あり→メニュー・本文なし→スパークルモーダル） */}
              <div ref={sparkleMenuRef} className="relative shrink-0">
                {showSparkleMenu && (
                  <div className="fixed bottom-28 right-4 z-50 flex flex-col overflow-hidden rounded-2xl border border-[#e0d4ff] bg-white shadow-xl">
                    <button
                      onClick={async () => {
                        setShowSparkleMenu(false);
                        if (!selectedConversation?.id) return;
                        setGenerating(true);
                        try {
                          const recentMsgs = (selectedConversation.messages || []).slice(-10).map((m) => ({ sender: m.sender, text: m.text || "", createdAt: m.rawCreatedAt || undefined }));
                          const res = await fetch("/api/polish-draft", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ draft: replyDraft, customer_name: preferredCustomerName, recent_messages: recentMsgs, conversation_status: selectedConversation.status }),
                          });
                          const data = await res.json() as { ok: boolean; polished?: string };
                          if (data.ok && data.polished) { setReplyDraft(data.polished); aiDraftRef.current = data.polished; setDisplaySource("optimized"); }
                        } catch (err) { console.error("[polish-draft]", err); }
                        finally { setGenerating(false); }
                      }}
                      className="px-5 py-3 text-left text-[13px] font-bold text-[#6c3fc7] hover:bg-[#f5f0ff] active:bg-[#ede7ff]"
                    >文加工</button>
                    <div className="h-px bg-[#f0f0f0]" />
                    <button
                      onClick={async () => {
                        setShowSparkleMenu(false);
                        setSplitLoading(true);
                        try {
                          const res = await fetch("/api/split-draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: replyDraft }) });
                          const data = await res.json() as { msg1?: string; msg2?: string; error?: string };
                          if (data.msg1 && data.msg2) {
                            setReplyDraft(data.msg1);
                            setExtraDraftMessages([{ text: data.msg2, delaySec: 60 }]);
                            // ② split-draft学習: どのような場面で2通に分けるか記録
                            if (selectedConversation?.id) {
                              const _sdConvId = selectedConversation.id;
                              const _sdActionType = lastAixByConvRef.current.get(_sdConvId) ?? activeAixFlow ?? null;
                              const _sdStatus = STATUS_ALIAS[selectedConversation.status] ?? selectedConversation.status ?? "";
                              const _sdCustomerMsg = latestCustomerMessage ?? "";
                              fetch("/api/learn-action-patterns", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                keepalive: true,
                                body: JSON.stringify({ action: "log", conversation_status: _sdStatus, action_type: _sdActionType, source: "split_draft_used", customer_msg_summary: summarizeForLearning(_sdCustomerMsg), conversation_id: _sdConvId }),
                              }).catch(() => {});
                            }
                          }
                        } catch (err) { console.error("[split-draft]", err); }
                        finally { setSplitLoading(false); }
                      }}
                      disabled={splitLoading}
                      className="px-5 py-3 text-left text-[13px] font-bold text-blue-500 hover:bg-blue-50 active:bg-blue-100 disabled:opacity-50"
                    >{splitLoading ? "分割中..." : "2通に分ける"}</button>
                  </div>
                )}
                <button
                  onClick={() => {
                    if (!selectedConversation?.id) return;
                    if (replyDraft.trim()) {
                      setShowSparkleMenu(v => !v);
                    } else {
                      setShowSparkleModal(true);
                    }
                  }}
                  disabled={!selectedConversation?.id || generating || splitLoading}
                  className="flex h-8 w-8 shrink-0 flex-col overflow-hidden rounded-full border border-[#b8e4f9] shadow-sm active:scale-95 transition-transform duration-75 disabled:opacity-40"
                  title={replyDraft.trim() ? "文加工 / 2通に分ける" : "キーワード・状況を指定してAI生成"}
                >
                  {(generating && replyDraft.trim()) || splitLoading ? (
                    <div className="flex h-full w-full items-center justify-center bg-[#29B6F6]">
                      <span className="text-[10px] font-bold text-white">…</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex-1 w-full bg-white" />
                      <div className="h-px w-full bg-[#b8e4f9]" />
                      <div className="flex-1 w-full bg-[#29B6F6]" />
                    </>
                  )}
                </button>
              </div>

              {/* 文章クリアボタン（入力/AI文案があるときのみ表示） */}
              {replyDraft && (
                <button
                  onClick={() => { setReplyDraft(""); aiDraftRef.current = ""; setDisplaySource(null); setReplyQuality(null); setSuggestedAix(null); if (selectedConversation.id) clearedShownDraftRef.current.add(selectedConversation.id); }}
                  className="shrink-0 flex h-8 w-8 items-center justify-center rounded-full border border-[#d1d7db] bg-white text-[#54656f] shadow-sm active:scale-95 transition-transform duration-75"
                  title="文章を消す"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              )}

              {/* 辞書ボタン（本マークのみ） */}
              {(() => {
                const _status = selectedConversation?.status ?? "";
                const _msgs = selectedConversation?.messages || [];
                const _lastStaff = [..._msgs].reverse().find((m: Message) => m.sender === "staff");
                // 2026-10-08 竹内さんの決定5: 点滅はブレインの判断を先に。ブレインの今の判断が 申込へ！ なら点滅・別の AIX なら点滅しない・
                //   何も言っていない時だけ段階（申込・審査・契約）で点滅する。送った文の語（お申込み）だけでは点滅しない。戻す: NEXT_PUBLIC_BRAIN_ATTENTION=off
                const _applyGlow = !activeAixFlow && (BRAIN_ATTENTION_UI
                  ? (aixView.metaFresh && sameAixAction(aixView.brainAixAction, "application_push")) ||
                    (["applying", "screening", "contract"].includes(_status) && nonBrainBannerAllowed({ bannerAix: "application_push", brainFresh: aixView.metaFresh, brainAix: aixView.brainAixAction, postApply: true }))
                  : (
                    ["applying", "screening", "contract"].includes(_status) ||
                    !!(_lastStaff?.text && /お申込み|申込み|申込フォーム/.test(_lastStaff.text))
                  ));
                return (
                  <button
                    onClick={() => {
                      if (_applyGlow) setTemplateOpenContext("apply_step1");
                      setShowTemplateModal(true);
                    }}
                    className={`shrink-0 flex h-8 w-8 items-center justify-center rounded-full shadow-sm transition-colors${_applyGlow ? " animate-pulse" : ""}`}
                    style={_applyGlow
                      ? { backgroundColor: "#ec4899", borderColor: "transparent", color: "white", boxShadow: "0 0 0 4px rgba(236,72,153,0.25)" }
                      : activeAixFlow
                        ? { backgroundColor: AIX_ACTION_META[activeAixFlow]?.color, borderColor: "transparent", color: "white" }
                        : { backgroundColor: "white", border: "1px solid #d1d7db", color: "#54656f" }}
                    title={_applyGlow ? "申込フォーマット①を送る" : "テンプレート一覧"}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>
                      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
                    </svg>
                  </button>
                );
              })()}

              {/* 画像添付（＋のみ） */}
              <button
                onClick={openImagePicker}
                className="shrink-0 flex h-8 w-8 items-center justify-center rounded-full border border-[#d1d7db] bg-white text-[20px] font-light leading-none text-[#54656f] shadow-sm"
                title="画像を添付（最大10枚）"
              >
                +
              </button>

              <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={onSelectImage} className="hidden" />
              <input ref={aixFileInputRef} type="file" accept="image/*" onChange={onAixImageSelected} className="hidden" />
              <input ref={aixMultiFileInputRef} type="file" accept="image/*" multiple onChange={onAixMultiImagesSelected} className="hidden" />
            </div>

            {/* ===== 2026-11-05 竹内さん（KB b834d9f0）: この番の組み立て（何通・どの順・各通が答える事）の知らせ。最初は YUMA・テストの会話だけ（NEXT_PUBLIC_TWO_MESSAGE_PLAN=all で全員・off で出さない） ===== */}
            {/* 2026-11-07 竹内さん「下書きを通ごとに分けて出す」（作業員7・AI 提案 59c77e93）: この番で送る物の並び（ブレインの meta.send_sequence）を出し、今送る通を太字に。
                下書きが「---」で分かれていれば通ごとの欄を並べる（スタッフは上から順に送るだけ）。既定 off・on でも YUMA・テスト専用の会話だけ（NEXT_PUBLIC_TWO_MESSAGE_SEQUENCE） */}
            {!inputFocused && sendSequenceUiOn(process.env.NEXT_PUBLIC_TWO_MESSAGE_SEQUENCE, isTestOnlyConversation(selectedConversation.id)) && (() => {
              const meta = (selectedConversation.suggestedAixMeta ?? brainContractSeenRef.current[selectedConversation.id]) as { send_sequence?: SendStep[] } | null | undefined;
              const seq = meta?.send_sequence;
              if (!seq || !seq.length) return null;
              const msgs = selectedConversation.messages || [];
              const lastCust = msgs.map((m: Message, k: number) => (m.sender === "customer" ? k : -1)).filter((k: number) => k >= 0).pop() ?? -1;
              const sentAfter = msgs.slice(lastCust + 1).filter((m: Message) => m.sender !== "customer" && !/^\[(?:画像|動画)\]$/.test(String(m.text ?? "").trim()));
              // AIX の通（画像・本文が続く）は1通に数える
              const sentCount = sentAfter.reduce((n: number, m: Message, k: number) => (m.isAix && k > 0 && sentAfter[k - 1].isAix ? n : n + 1), 0);
              const cur = currentStepOf(seq, sentCount);
              const lines = sequenceAnnounce(seq);
              const parts = splitDraftParts(replyDraft);
              return (
                <div className="mx-1 mb-1 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-[11px] text-indigo-900">
                  <div className="font-semibold">この番で送る物の並び</div>
                  <div className="flex flex-wrap gap-x-2">{lines.map((t, i) => <span key={i} className={i === cur ? "font-bold underline" : "opacity-70"}>{t}{i < lines.length - 1 ? " →" : ""}</span>)}</div>
                  {parts.length > 1 && (
                    <div className="mt-1 space-y-1">
                      {parts.map((p, i) => (
                        <div key={i} className="rounded border border-indigo-200 bg-white px-2 py-1">
                          <div className="text-[10px] font-bold">返信の{i + 1}通目</div>
                          <div className="whitespace-pre-wrap text-[11px] text-slate-700">{p}</div>
                          <button onClick={() => { setReplyDraft(p); }} className="mt-0.5 rounded-full border border-indigo-400 px-2 text-[10px] font-bold">この通を入力欄へ</button>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* 2026-11-13 作業員7b（FIRST_HEARING_SEQUENCE）: 決まった文の通（条件ヒアリングのフォームの案内）はそのまま入力欄へ */}
                  {seq.filter((s) => s.slot === "reply" && !!s.text).map((s, i) => (
                    <div key={`fixed-${i}`} className="mt-1 rounded border border-indigo-200 bg-white px-2 py-1">
                      <div className="text-[10px] font-bold">決まった文（{s.role}）</div>
                      <div className="whitespace-pre-wrap text-[11px] text-slate-700">{s.text}</div>
                      <button onClick={() => { setReplyDraft(String(s.text)); }} className="mt-0.5 rounded-full border border-indigo-400 px-2 text-[10px] font-bold">この通を入力欄へ</button>
                    </div>
                  ))}
                </div>
              );
            })()}

            {!inputFocused && twoMessageAnnounceVisible(process.env.NEXT_PUBLIC_TWO_MESSAGE_PLAN, isTestOnlyConversation(selectedConversation.id)) && (() => {
              const id = selectedConversation.id;
              const msgs = selectedConversation.messages || [];
              const curMeta = selectedConversation.suggestedAixMeta as { turn_contract?: { asks?: PlanAsk[] }; action?: string | null } | null | undefined;
              if (curMeta?.turn_contract) brainContractSeenRef.current[id] = curMeta;
              const seen = brainContractSeenRef.current[id] as { turn_contract?: { asks?: PlanAsk[] }; action?: string | null } | undefined;
              const pmsgs = msgs.map((m: Message) => ({ sender: m.sender, text: m.text, isAix: m.isAix, rawCreatedAt: m.rawCreatedAt ?? null }));
              const asks = freshContractAsks(seen, pmsgs) as PlanAsk[] | null;
              if (!asks) return null;
              // 初回（こちらがまだ会話文を送っていない）・お客様の今の連投が画像だけ
              const lastStaffIdx = msgs.map((m: Message, k: number) => (m.sender !== "customer" ? k : -1)).filter((k: number) => k >= 0);
              const custTurn = msgs.slice((lastStaffIdx.length ? lastStaffIdx[lastStaffIdx.length - 1] : -1) + 1).filter((m: Message) => m.sender === "customer");
              const firstContact = !msgs.some((m: Message) => m.sender !== "customer" && String(m.text ?? "").trim() && !/^\[(?:画像|動画)\]$/.test(String(m.text ?? "").trim()));
              const imageOnly = custTurn.length > 0 && custTurn.every((m: Message) => /^\[画像\]/.test(String(m.text ?? "")));
              // 統括が置いた組み立て（meta.two_message_plan・1つの正）が先。無い時だけ画面で作る
              const plan = planFromMeta(seen, [...msgs].reverse().find((m: Message) => m.sender === "customer")?.rawCreatedAt ?? null) ?? planMessages({ asks, finalAix: seen?.action ?? null, firstContact, imageOnly });
              const head = planAnnounce(plan);
              if (!head) return null;
              const sentAix = latestAixByConv[id]?.aixType ?? null;
              const afterSent = sentAix && latestAixByConv[id]?.at && Date.parse(latestAixByConv[id].at) >= Date.parse(String((seen as { analyzed_msg_ts?: string | null } | undefined)?.analyzed_msg_ts ?? "")) ? remainingAfterAix(plan, sentAix) : null;
              const brief = afterSent ? afterAixReplyBrief(plan, sentAix, asks, { TWO_MESSAGE_AFTER_AIX_T_DRAFT: process.env.NEXT_PUBLIC_TWO_MESSAGE_AFTER_AIX_T_DRAFT }) : null; // 343 の続き: カードの AIX の後の続きの通も（既定 off）
              // 2026-11-06 弱い所 305（統括役の決め 案A）: AIX の後に返信が残る番は下書きを1回だけ自動で作る（送信はしない・打ち始めていたら作らない・既定 off・on でも YUMA だけ）
              if (brief && twoMessageAfterAixAutoOn(process.env.NEXT_PUBLIC_TWO_MESSAGE_AFTER_AIX_AUTO, isTestOnlyConversation(id))) {
                const autoKey = `${id}:${latestAixByConv[id]?.at ?? ""}`;
                if (afterAixAutoFiredRef.current !== autoKey && !replyDraft.trim() && !generating) {
                  afterAixAutoFiredRef.current = autoKey;
                  const hint = afterAixDraftHint(brief, sentAix);
                  setTimeout(() => { void generateReply({ promiseHint: hint, auto: true }); }, 0);
                }
              }
              return (
                <div className="mx-1 mb-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-700 flex flex-wrap items-center gap-2">
                  <span className="flex-1 min-w-0 font-semibold">
                    {head}
                    {afterSent && <span className="block text-[10px] font-bold text-slate-600">残り: {afterSent.map((m) => (m.slot === "reply" ? "返信" : "AIX テンプレート")).join(" → ")}</span>}
                  </span>
                  {brief && (
                    <button onClick={() => { void generateReply({ promiseHint: afterAixDraftHint(brief, sentAix) }); }}
                      className="shrink-0 rounded-full border border-slate-400 bg-white px-3 py-0.5 text-[11px] font-bold text-slate-700">返信の下書きを作る</button>
                  )}
                </div>
              );
            })()}

            {/* ===== アクション誘導バナー（優先度制御：1つだけ表示） — 入力中キーボード表示時は非表示 ===== */}
            {!inputFocused && (() => {
              const id = selectedConversation.id;
              const msgs = selectedConversation.messages || [];
              const lastCustomerText = [...msgs].reverse().find((m: Message) => m.sender === "customer")?.text || "";
              // 最後の発言者が顧客か（スタッフが返信済みの会話ではlastCustomerText由来のバナーを出さない）
              const customerIsLastSender = (selectedConversation.lastSender ?? msgs[msgs.length - 1]?.sender) === "customer";
              const hasPropertySendTask = (activeTasks[id] ?? []).some(t => t.task_type === "property_send");
              const isApplyStatus = ["applying", "screening", "contract"].includes(selectedConversation.status ?? "");
              // 2026-10-08 竹内さんの決定5「ブレインの2択に寄せる。ブレインが画面に反映させる」: ブレイン以外の決め方の帯（テンプレの連番・連続送信・
              //   申込・審査・契約・物件オススメの続き・AIX 後のテンプレ）は、ブレインの今の判断（最新のお客様の発言を見た判断）が別の AIX を言っている時は出さない
              //   （ブレインの AIX の帯・カードが出る）。ブレインが何も言っていない時は今まで通り（brain-attention nonBrainBannerAllowed）。戻す: NEXT_PUBLIC_BRAIN_ATTENTION=off
              // 2026-10-13: ブレインが「AIX なし」の時はブレイン以外の札も出さない（申込以降の札は postApply=true で今まで通り）
              const bannerOk = (bannerAix: string | null, postApply = false) => !BRAIN_ATTENTION_UI || nonBrainBannerAllowed({ bannerAix, brainFresh: aixView.metaFresh, brainAix: aixView.brainAixAction, postApply });
              // 2026-10-13 棚卸しの表 8: 関所を通っていなかった札（P3 内覧テンプレ・P7 2番手・P8 の AIX なしの提案＝suggest-next-action の独立の判断）も同じ関所に。
              //   ブレインの今の判断がある時はブレインの札だけ（判断が古い・無い時だけ規則の札で補う＝設計知見 0593a0aa）。P5.1（[AIX誘導中]）はブレインの reply_mode なので対象外。
              //   戻す: NEXT_PUBLIC_BANNER_GATE_ALL=off
              // 10/13 レビュー（重要2）: スタッフの最後の送信（AIX を含む）がブレインの見たお客様の発言より後なら、ブレインはまだ判断していない＝規則の札で補う
              const lastStaffAtForBanner = [...(selectedConversation.messages ?? [])].reverse().find((m) => m.sender !== "customer")?.rawCreatedAt ?? null;
              const brainAtForBanner = (selectedConversation.suggestedAixMeta as { analyzed_msg_ts?: string | null } | null)?.analyzed_msg_ts ?? null;
              const bannerOkExtra = (bannerAix: string | null) => !BRAIN_ATTENTION_UI || extraBannerAllowed({ bannerAix, brainFresh: aixView.metaFresh, brainAix: aixView.brainAixAction, lastStaffAt: lastStaffAtForBanner, brainAt: brainAtForBanner });

              // AIX鮮度チェック: analyzed_msg_ts が最新顧客メッセージより古い判断では帯・カードを出さない（aixView.metaFresh・resolveAixButtonView に一本化）

              // P0: 番号付きテンプレート連動 / 追客初期費用テンプレート誘導
              const nextTmpl = suggestNextTemplateMap[id];
              if (nextTmpl && !dismissedNextTemplateIds.has(id) && !customerIsLastSender && bannerOk(nextTmpl.num === "追客初期費用" ? "estimate_sheet" : null)) {
                const isFollowupCost = nextTmpl.num === "追客初期費用";
                // 追客初期費用バナーは「家賃が高い」系のメッセージがある場合はスキップ
                // （家賃懸念 → 物件を探す流れが正しい。初期費用テンプレより物件オススメが適切）
                const _latestCustMsg = [...msgs].reverse().find((m: Message) => m.sender === "customer")?.text ?? "";
                const _customerWorriedAboutRent = /家賃.*(高い|高め|少し高|ちょっと高|高くな)|高い.*家賃|高め.*家賃/.test(_latestCustMsg);
                // 物件ピック直後（suggestPropertyRecommendMap有 or FollowupMap有）はP4/P4.5を優先
                // property_recommendation送信後はFollowupMapがセットされるのでP4.5にフォールスルーさせる
                // （RecommendMapはonAfterSend内で削除されるため条件として使えない）
                if (!isFollowupCost || (!_customerWorriedAboutRent && !suggestPropertyRecommendMap[id] && !suggestPropertyRecommendFollowupMap[id])) {
                  return (
                    <div className="mx-1 mb-1 rounded-2xl border-2 border-teal-500 bg-teal-50 px-3 py-2 flex items-center gap-2">
                      <span className="text-[12px] font-bold text-teal-800 flex-1">
                        <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                        {isFollowupCost ? "【追客】初期費用テンプレートを送る" : `次のテンプレート ${nextTmpl.num} を送る`}
                      </span>
                      <button onClick={() => {
                          if (isFollowupCost) {
                            openAixWithImagePicker("estimate_sheet");
                          } else {
                            setPendingNextTemplateInfo(nextTmpl); setTemplateOpenContext("next_numbered"); setShowTemplateModal(true);
                          }
                        }}
                        className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                        style={{ background: "linear-gradient(135deg, #0d9488, #0f766e)" }}>
                        {isFollowupCost ? "見積書を送る" : `${nextTmpl.num} を送る`}
                      </button>
                      <button onClick={() => setDismissedNextTemplateIds((prev) => new Set([...prev, id]))}
                        className="shrink-0 text-teal-400 text-[11px] font-bold">✕</button>
                    </div>
                  );
                }
                // 家賃懸念 + 初期費用バナーの場合はフォールスルー
                // （re-renderは即時。次のP1〜P8が物件オススメを表示する）
              }

              // P0.6: CHAIN-2 テンプレ連続送信チェーン（1枚目送信後 → 学習済みシーケンスの次テンプレを誘導）
              const chainNextId = chainNextTemplateMap[id];
              if (chainNextId && !dismissedChainNextIds.has(id) && !customerIsLastSender && bannerOk(null)) {
                const chainNextTmpl = templateCache.find((t) => t.id === chainNextId);
                return (
                  <div className="mx-1 mb-1 rounded-2xl border-2 border-violet-500 bg-violet-50 px-3 py-2 flex items-center gap-2">
                    <span className="text-[12px] font-bold text-violet-800 flex-1">
                      <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                      次に続けて送る定番{chainNextTmpl ? `「${chainNextTmpl.label}」` : "テンプレ"}
                    </span>
                    <button onClick={() => { setTemplateOpenContext("chain_next"); setShowTemplateModal(true); }}
                      className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                      style={{ background: "linear-gradient(135deg, #7c3aed, #6d28d9)" }}>続きを送る</button>
                    <button onClick={() => setDismissedChainNextIds((prev) => new Set([...prev, id]))}
                      className="shrink-0 text-violet-400 text-[11px] font-bold">✕</button>
                  </div>
                );
              }

              // P1: 申込②（フロー途中 → 必ず完結させる）
              if (suggestApplyStep2Map[id] && !dismissedApplyStep2Ids.has(id) && bannerOk("application_push", true)) return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-pink-500 bg-pink-50 px-3 py-2 flex items-center gap-2">
                  <span className="text-[12px] font-bold text-pink-800 flex-1"><svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>申込フォーマット ② （続き）を送る</span>
                  <button onClick={() => { setTemplateOpenContext("apply_step2"); setShowTemplateModal(true); }}
                    className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                    style={{ background: "linear-gradient(135deg, #be185d, #9d174d)" }}>②続きを送る</button>
                  <button onClick={() => setDismissedApplyStep2Ids((prev) => new Set([...prev, id]))}
                    className="shrink-0 text-pink-400 text-[11px] font-bold">✕</button>
                </div>
              );

              // P2: 申込①（ステータス=applying のみ）
              // 診断修正(問題2・案1): 表示条件はステータス駆動のまま維持し、クリック先のみ
              // テンプレモーダル → AIX(application_push/format サブモード) に差し替え。
              // ②続きチェーンは onAfterSend の appSubMode==="format" 検知で発火する
              if (selectedConversation.status === "applying" && !suggestApplyStep2Map[id] && !dismissedApplyStep1Ids.has(id) && bannerOk("application_push", true)) return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-pink-400 bg-pink-50 px-3 py-2 flex items-center gap-2">
                  <span className="text-[12px] font-bold text-pink-700 flex-1"><svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>申込フォーマット ① を送る</span>
                  <button onClick={() => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("application_push"); setAixInitAppSubMode("format"); openAixDirect("application_push"); }}
                    className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                    style={{ background: "linear-gradient(135deg, #ec4899, #be185d)" }}>AIXで①フォーマット</button>
                  <button onClick={() => setDismissedApplyStep1Ids((prev) => new Set([...prev, id]))}
                    className="shrink-0 text-pink-400 text-[11px] font-bold">✕</button>
                </div>
              );

              // P2.5: 審査中バナー（書類催促・審査状況テンプレートへ誘導）
              if (selectedConversation.status === "screening" && !dismissedApplyStep1Ids.has(id) && bannerOk(null, true)) return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-orange-400 bg-orange-50 px-3 py-2 flex items-center gap-2">
                  <span className="text-[12px] font-bold text-orange-800 flex-1"><svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>審査中：書類確認・審査フォローテンプレートを送る</span>
                  <button onClick={() => { setTemplateOpenContext("apply_step1"); setShowTemplateModal(true); }}
                    className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                    style={{ background: "linear-gradient(135deg, #f97316, #ea580c)" }}>審査フォロー</button>
                  <button onClick={() => setDismissedApplyStep1Ids((prev) => new Set([...prev, id]))}
                    className="shrink-0 text-orange-400 text-[11px] font-bold">✕</button>
                </div>
              );

              // P2.6: 契約中バナー（契約手続きテンプレートへ誘導）
              if (selectedConversation.status === "contract" && !dismissedApplyStep1Ids.has(id) && bannerOk(null, true)) return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-purple-400 bg-purple-50 px-3 py-2 flex items-center gap-2">
                  <span className="text-[12px] font-bold text-purple-800 flex-1"><svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>契約手続き：案内テンプレートを送る</span>
                  <button onClick={() => { setTemplateOpenContext("apply_step1"); setShowTemplateModal(true); }}
                    className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                    style={{ background: "linear-gradient(135deg, #9c27b0, #7b1fa2)" }}>契約テンプレート</button>
                  <button onClick={() => setDismissedApplyStep1Ids((prev) => new Set([...prev, id]))}
                    className="shrink-0 text-purple-400 text-[11px] font-bold">✕</button>
                </div>
              );

              // P3: 内覧テンプレ（内覧LINE送信直後）
              if (suggestViewingTemplateMap[id] && !dismissedViewingTemplateIds.has(id) && !customerIsLastSender && bannerOkExtra(null)) return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-purple-400 bg-purple-50 px-3 py-2 flex items-center gap-2">
                  <span className="text-[12px] font-bold text-purple-700 flex-1"><svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>追加で訴求LINEを送る → 内覧テンプレート辞書</span>
                  <button onClick={() => { setDismissedViewingTemplateIds((prev) => new Set([...prev, id])); setTemplateOpenContext("viewing_follow"); setShowTemplateModal(true); }}
                    className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                    style={{ background: "linear-gradient(135deg, #9c27b0, #7b1fa2)" }}>内覧テンプレート</button>
                  <button onClick={() => setDismissedViewingTemplateIds((prev) => new Set([...prev, id]))}
                    className="shrink-0 text-purple-400 text-[11px] font-bold">✕</button>
                </div>
              );

              // P3.2.5: お客様が特定日を質問形で提案 → AIX 内覧へ！内覧日指定ありで時間調整
              // 診断修正: 「日付が届いた」は直近顧客メッセージに日付・時間帯表現が実際にある時のみ表示。
              // 旧実装はハードコード文言で、日付検知と無関係に表示され虚偽の説明になっていた
              // 2026-09-27: P3.2.5〜P4.5 の帯・P5 のカードは aixView（resolveAixButtonView）で決める。却下の鍵は aixKey（会話＋判断）
              const aixKey = aixDismissKeyNow;
              if (aixView.earlyBanner === "viewing_specific") {
                const customerSentDate = /[0-9０-９]{1,2}\s*月\s*[0-9０-９]{1,2}\s*日|[0-9０-９]{1,2}\s*日(?!曜)|来週|今週末?|週末|土日|祝日|[月火水木金土日]曜|午前|午後|[0-9０-９]{1,2}\s*時/.test(lastCustomerText);
                return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-blue-500 bg-blue-50 px-3 py-2 flex items-center gap-2">
                  <span className="text-[12px] font-bold text-blue-800 flex-1"><svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>{customerSentDate ? "日付が届いた → 内覧日指定ありで時間を返す" : "内覧の希望あり → AIX 内覧へ！で日程調整"}</span>
                  <button onClick={() => { setDismissedViewingSpecificIds((prev) => new Set([...prev, aixKey])); setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("viewing_invite"); setAixInitViewingSpecific(true); openAixDirect("viewing_invite"); }}
                    className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                    style={{ background: "linear-gradient(135deg, #1565C0, #1976D2)" }}>AIX 内覧へ！</button>
                  <button onClick={() => setDismissedViewingSpecificIds((prev) => new Set([...prev, aixKey]))}
                    className="shrink-0 text-blue-400 text-[11px] font-bold">✕</button>
                </div>
                );
              }

              // P3.3: お客様が内覧日時を確定 → AIX 待ち合わせへ！
              if (aixView.earlyBanner === "meeting_place_guide") return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-teal-600 bg-teal-50 px-3 py-2 flex items-center gap-2">
                  <span className="text-[12px] font-bold text-teal-800 flex-1"><svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>内覧日時が確定 → AIX 待ち合わせで確定文を送る</span>
                  <button onClick={() => { setDismissedMeetingPlaceIds((prev) => new Set([...prev, aixKey])); setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("meeting_place"); openAixWithImagePicker("meeting_place"); }}
                    className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                    style={{ background: "linear-gradient(135deg, #00838F, #006064)" }}>AIX 待ち合わせ</button>
                  <button onClick={() => setDismissedMeetingPlaceIds((prev) => new Set([...prev, aixKey]))}
                    className="shrink-0 text-teal-500 text-[11px] font-bold">✕</button>
                </div>
              );

              // P3.4: property_send → AIX物件ピックアップを直接起動
              if (aixView.earlyBanner === "property_send") return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-blue-500 bg-blue-50 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <button onClick={() => { setDismissedNewListingIds((prev) => new Set([...prev, aixKey])); setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("property_send"); setShowPropertySendPicker(true); }}
                      className="flex-1 rounded-full px-3 py-1.5 text-[12px] font-bold text-white text-left"
                      style={{ background: "linear-gradient(135deg, #1565C0, #1976D2)" }}>
                      <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                      AIX 物件ピックアップ
                    </button>
                    <button onClick={() => { setDismissedNewListingIds((prev) => { const n = new Set([...prev, aixKey]); sessionStorage.setItem("dismissedNewListingIds", JSON.stringify([...n])); return n; }) }}
                      className="shrink-0 text-blue-400 text-[11px] font-bold">✕</button>
                  </div>
                  <p className="text-[11px] text-blue-600 mt-1 pl-1">Chrome拡張（リアプロ/itandi/レインズ）で検索 → AIX物件オススメで送付</p>
                </div>
              );

              // P3.5: AIX-METAが viewing_invite を指示 → AIX 内覧へ！
              // 診断修正(内覧バナー誤表示): 最終送信者が顧客の場合のみ（物件送付・返信直後の残留メタで出さない）
              if (aixView.earlyBanner === "viewing_invite") return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-sky-400 bg-sky-50 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] font-bold text-sky-700 flex-1"><svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>お客様が興味あり → AIX 内覧へ！で日程調整</span>
                    <button onClick={() => { setDismissedViewingInviteIds((prev) => new Set([...prev, aixKey])); setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("viewing_invite"); openAixDirect("viewing_invite"); }}
                      className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                      style={{ background: "linear-gradient(135deg, #0288d1, #0277bd)" }}>AIX 内覧へ！</button>
                    <button onClick={() => setDismissedViewingInviteIds((prev) => new Set([...prev, aixKey]))}
                      className="shrink-0 text-sky-400 text-[11px] font-bold">✕</button>
                  </div>
                  {/* 2026-09-12 段1: 出どころはブレインの meta だけ（生成トレーラーの note を混ぜない） */}
                  {selectedConversation.suggestedAixMeta?.note && <p className="text-[10px] text-sky-600 mt-1 pl-1 leading-relaxed">{selectedConversation.suggestedAixMeta.note}</p>}
                </div>
              );

              // P3.6: AIX-METAが meeting_place を指示 → AIX 待ち合わせ！
              if (aixView.earlyBanner === "meeting_place_meta") return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-teal-500 bg-teal-50 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] font-bold text-teal-700 flex-1">
                      <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                      お客様が日程確定 → AIX 待ち合わせで場所を確認！
                    </span>
                    <button onClick={() => { setDismissedMeetingPlaceIds(prev => new Set([...prev, aixKey])); setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("meeting_place"); openAixDirect("meeting_place"); }}
                      className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                      style={{ background: "linear-gradient(135deg, #00838F, #006064)" }}>AIX 待ち合わせ</button>
                    <button onClick={() => setDismissedMeetingPlaceIds(prev => new Set([...prev, aixKey]))}
                      className="shrink-0 text-teal-500 text-[11px] font-bold">✕</button>
                  </div>
                  {selectedConversation.suggestedAixMeta?.note && <p className="text-[10px] text-teal-600 mt-1 pl-1 leading-relaxed">{selectedConversation.suggestedAixMeta.note}</p>}
                </div>
              );

              // P4.5: brain が estimate_sheet を指示 → 見積書で費用をご案内しましょう！
              // （P3.7フロントキーワード判定は削除済み。brain判断に一本化）
              if (aixView.earlyBanner === "estimate_sheet") return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-orange-500 bg-orange-50 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] font-bold text-orange-800 flex-1"><svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>見積書で費用をご案内しましょう！</span>
                    <button onClick={() => {
                      setDismissedEstimateSheetIds((prev) => new Set([...prev, aixKey]));
                      // 2026-09-16 竹内（H さん事例）: 旧はテンプレート一覧。AIX【見積書送る】の道に通す（やることタスクの作成も openEstimateFlow に集約）
                      openEstimateFlow();
                    }}
                      className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                      style={{ background: "linear-gradient(135deg, #E65100, #F57C00)" }}>AIX 見積書</button>
                    <button onClick={() => setDismissedEstimateSheetIds((prev) => new Set([...prev, aixKey]))}
                      className="shrink-0 text-orange-400 text-[11px] font-bold">✕</button>
                  </div>
                  {/* 2026-10-01 E2E で判明: ブレインが見積書送るの時はカードより先にこの帯が出る（aix-button-view の earlyBanner）＝カードの入口は出ない。
                      見積書がまだ無い時の入口をここにも置く（見積書ツール・物件セット済み） */}
                  <a href={buildEstimateHref(selectedConversation.id)}
                    className="mt-1.5 block w-full rounded-xl border border-orange-300 bg-white px-4 py-1.5 text-[12px] font-bold text-orange-700 text-center active:opacity-80">
                    🧾 見積書を作る（見積書ツールへ・物件セット済み）
                  </a>
                  {selectedConversation.suggestedAixMeta?.note && <p className="text-[10px] text-orange-600 mt-1 pl-1 leading-relaxed">{selectedConversation.suggestedAixMeta.note}</p>}
                </div>
              );

              // P4: 物件あり→物件オススメ / 物件なし→全力サポート の2択
              // 2026-10-08 竹内さんの決定5「ブレインの2択に寄せる」: 送った文の正規表現（ご査収ください＋ピックアップ）・物件ピックアップの送信で立てた2択は出さない。
              //   2択はブレインの判断（two_choice_mode・alt_actions）のカード（P5・aixView.card）が出す。戻す: NEXT_PUBLIC_BRAIN_ATTENTION=off
              if (!BRAIN_ATTENTION_UI && suggestPropertyRecommendMap[id] && !dismissedPropertyRecommendIds.has(id)) return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-indigo-500 bg-indigo-50 px-3 py-2">
                  <div className="flex items-center gap-1 mb-2">
                    <span className="text-[11px] font-bold text-indigo-700 flex-1">
                      <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                      次のアクションを選んでください
                    </span>
                    <button onClick={() => setDismissedPropertyRecommendIds((prev) => new Set([...prev, id]))}
                      className="shrink-0 text-indigo-400 text-[11px] font-bold">✕</button>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => { setSuggestPropertyRecommendMap((prev) => { const n = { ...prev }; delete n[id]; return n; }); openPropertyRecommendationPicker("withImage"); }}
                      className="flex-1 rounded-xl px-2 py-2 text-[11px] font-bold text-white text-center leading-tight active:opacity-80"
                      style={{ background: "linear-gradient(135deg, #4f46e5, #7c3aed)" }}>
                      <div>① 物件オススメ</div>
                      <div className="text-[9px] font-normal mt-0.5 opacity-90">物件がある場合</div>
                    </button>
                    <button
                      onClick={() => { setSuggestPropertyRecommendMap((prev) => { const n = { ...prev }; delete n[id]; return n; }); setActiveAixFlow("zenryoku_support"); openAixDirect("zenryoku_support"); }}
                      className="flex-1 rounded-xl px-2 py-2 text-[11px] font-bold text-white text-center leading-tight active:opacity-80"
                      style={{ background: "linear-gradient(135deg, #F57C00, #EF6C00)" }}>
                      <div>② 全力サポート</div>
                      <div className="text-[9px] font-normal mt-0.5 opacity-90">物件がない場合</div>
                    </button>
                  </div>
                </div>
              );

              // P4.5: 物件オススメ送信直後 → 「AIX 物件オススメ」を続けて使うよう促す
              // property_checkタスクがある場合はP5.5（物件確認した）を優先するためここをスキップ
              if (suggestPropertyRecommendFollowupMap[id] && !(activeTasks[id] ?? []).some(t => t.task_type === "property_check") && bannerOk("property_recommendation")) return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-blue-400 bg-blue-50 px-3 py-2 flex items-center gap-2">
                  <span className="text-[12px] font-bold text-blue-800 flex-1">
                    <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                    次のアクション → AIX 物件オススメ
                  </span>
                  <button onClick={() => { setSuggestPropertyRecommendFollowupMap((prev) => { const n = { ...prev }; delete n[id]; return n; }); openPropertyRecommendationPicker("withImage"); }}
                    className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                    style={{ background: "linear-gradient(135deg, #1565C0, #2196F3)" }}>AIX 物件オススメ</button>
                  <button onClick={() => setSuggestPropertyRecommendFollowupMap((prev) => { const n = { ...prev }; delete n[id]; return n; })}
                    className="shrink-0 text-blue-400 text-[11px] font-bold">✕</button>
                </div>
              );

              // P5: 脳駆動ヒントボックス（suggestedAixMeta から action+note を読んで提示）
              // 旧: 初期費用キーワードregex検知 → 廃止し、AI分析結果を使う
              // AIXアクション（ボタンあり）の場合: 上部バナーは非表示にし、このカードに
              // 「大きいAIXボタン（メイン）+ 小さい指示テキスト」を統合表示する
              // 2026-09-27（I）: 返信の後は DB の判断が消えるので、AIX要対応から戻した判断（aixView.pendingMeta・note なし）でカードを出す
              // 2026-10-15: 内覧当日の内覧挨拶を足したカード（主のボタン／2つ目のボタン）は aixView.cardMeta で描く（DB の判断は書き換えない）
              const brainMeta = (aixView.cardMeta ?? selectedConversation.suggestedAixMeta ?? aixView.pendingMeta) as Conversation["suggestedAixMeta"];
              // 診断修正P2(a): action が空でも note があればフォールバック表示する。
              // [AIX誘導中] センチネルでドラフトが非表示のとき、旧条件（action && note 必須）だと
              // brain が action="" を返した場合に何も表示されない完全空白状態になる穴を塞ぐ
              // 診断修正(内覧バナー誤表示): viewing_invite は顧客の反応が前提のアクション →
              // 最終送信者がスタッフ（物件送付直後等）の間は脳ヒントカードにも出さない
              // 診断修正P5(action=""占有): action が既知AIXボタンに写像できない場合は P5 を出さず
              // P5.1（[AIX誘導中]誘導）・P5.5 等の後続バナーへフォールスルーする。
              // brain の自由記述 note だけのカードが P5 枠を占有し、配下バナーを全部隠す問題の対処。
              // 2択モード（two_choice_mode）は action="" でも成立する独立UIのため例外的に通す。
              // 2026-09-27（E・F）: カードの有無は aixView.card（note が空でも出す・2択／2つ目の AIX がある時は単独の帯より先にカード）
              if (aixView.card && brainMeta) {
                // 2026-09-30 竹内「物件確認したと確認したがごっちゃになっている」: check_pattern が条件側なら「AIX 確認した（条件・交渉）」
                const brainBtnLabel = brainAixButtonLabel(brainMeta.action, (brainMeta as { check_pattern?: string | null }).check_pattern ?? null);
                const brainBtnColor = AIX_ACTION_META[brainMeta.action]?.color ?? "#7C3AED";
                const brainAction = brainMeta.action as AixActionType;
                const runBrainAix = () => {
                  setDismissedBrainHintIds((prev) => new Set([...prev, aixKey]));
                  setShowAixMenu(false);
                  setAixInspectLabel(null);
                  if (brainAction === "estimate_sheet") {
                    // 2026-09-16 竹内（H さん事例）: 旧はテンプレート一覧を開いていた。AIX【見積書送る】の道（見積書ピッカー→画像の読み取り）に通す
                    openEstimateFlow();
                  } else if (brainMeta.action === "greeting_viewing") {
                    // 挨拶は AixModal 非対応（専用ピッカーで完結）。ブレインのカードからもピッカーを開く（YUYA 事例 2026-09-16）
                    setActiveAixFlow(brainAction);
                    // 2026-10-18 竹内さん 10/16「内覧挨拶のボタンを押した時はテンプレートの『内覧前』を最初から選んでおく」: 内覧当日の朝の行（check_pattern=before）は内覧前で開く
                    const gvBefore = GREETING_BEFORE_PRESELECT && (brainMeta as { check_pattern?: string | null }).check_pattern === "before";
                    setGreetingViewingMode(gvBefore ? "before" : null);
                    setGreetingViewingDate(""); setGreetingViewingTime("");
                    setGreetingViewingReport(""); setGreetingViewingTaps({}); setGreetingViewingReportSaved(null);
                    setShowGreetingViewingPicker(true);
                    if (gvBefore) void autoFillGreetingDateTime();
                  } else if (Object.keys(AIX_ACTION_META).includes(brainAction)) {
                    setActiveAixFlow(brainAction);
                    // 2026-09-12 段1: ブレインが決めた check_pattern（mgmt_move_in 等）をそのままモーダルに渡す（判定し直さない）
                    const brainCp = (brainMeta as { check_pattern?: string | null }).check_pattern ?? null;
                    const BRAIN_CP_OK = ["available", "interior_photo", "vacate_date", "mgmt_move_in", "mgmt_initial_cost", "mgmt_proxy", "mgmt_two_person", "mgmt_occupant", "mgmt_lifeline", "mgmt_guarantor", "mgmt_company", "mgmt_parking", "mgmt_pet", "mgmt_equipment", "mgmt_availability", "nearby_parking", "owner_other", "mgmt_screening", "mgmt_application_status", "mgmt_contract_terms", "mgmt_rent_negotiation", "mgmt_surroundings", "room_vacancies", "sent_equipment"] as const;
                    if (brainAction === "property_check_result" && brainCp && (BRAIN_CP_OK as readonly string[]).includes(brainCp)) {
                      setAixInitCheckPattern(brainCp as (typeof BRAIN_CP_OK)[number]);
                    }
                    openAixDirect(brainAction);
                  }
                };
                // P5-TC: 2択モード（物件提案中・条件のトレードオフの相談／他のお部屋の依頼）
                // 成約データ分析(n=15): 条件トレードオフ質問 → property_send/recommendation が最多(5件) vs テキスト返信(2件)
                // 2026-09-16 竹内（慶次事例）: 左のボタンは**ブレインが選んだ AIX**にする（旧: 物件オススメ固定で、
                //   ブレインが物件ピックアップを選んでいても「物件オススメ」と出ていた）。どちらを押したかは学習に記録する
                if (brainMeta.two_choice_mode) {
                  const rdLabel = brainMeta.reply_direction_label;
                  const tcLabel = brainBtnLabel ? `AIXで${brainBtnLabel.replace(/^AIX\s*/, "")}` : "AIXで物件オススメ";
                  const logTwoChoice = (picked: "aix" | "reply") => {
                    if (!selectedConversation?.status) return;
                    void fetch("/api/learn-action-patterns", {
                      method: "POST", headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "log", conversation_status: selectedConversation.status, action_type: "two_choice",
                        predicted_action: `two_choice:${brainMeta.action || "property_recommendation"}`,
                        source: picked === "aix" ? "prediction_accepted" : "prediction_bypassed",
                        conversation_id: id, customer_msg_summary: picked,
                      }),
                    }).catch(() => {});
                  };
                  return (
                    <div className="mx-1 mb-1 rounded-2xl border-2 border-orange-400 bg-orange-50 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-1 mb-2">
                        <span className="text-[11px] font-bold text-orange-700">
                          <svg className="inline shrink-0" style={{marginRight:"3px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                          どちらで対応しますか？
                        </span>
                        <button onClick={() => setDismissedBrainHintIds((prev) => new Set([...prev, aixKey]))}
                          className="shrink-0 text-orange-400 text-[11px] font-bold">✕</button>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => {
                            logTwoChoice("aix");
                            // ブレインが AIX を選んでいればそのボタンを開く（物件ピックアップ・見積書送る 等）。
                            // 選んでいなければ従来どおり物件オススメ
                            if (brainBtnLabel) { runBrainAix(); return; }
                            setDismissedBrainHintIds((prev) => new Set([...prev, aixKey]));
                            setShowAixMenu(false);
                            setAixInspectLabel(null);
                            setActiveAixFlow("property_recommendation" as AixActionType);
                            openPropertyRecommendationPicker("withImage");
                          }}
                          className="flex-1 rounded-xl px-3 py-2 text-[12px] font-bold text-white text-center active:opacity-80 leading-tight"
                          style={{ background: "linear-gradient(135deg, #E65100, #FF9800)" }}>
                          {tcLabel}
                        </button>
                        <button
                          onClick={() => {
                            logTwoChoice("reply");
                            setDismissedBrainHintIds((prev) => new Set([...prev, aixKey]));
                            // その場の側の2択は、右の返信で約束の下書きを作る（brain-core の two_choice_reply_hint）
                            const tcHint = (brainMeta as { two_choice_reply_hint?: string | null }).two_choice_reply_hint;
                            void generateReply(tcHint ? { promiseHint: tcHint } : undefined);
                          }}
                          className="flex-1 rounded-xl px-3 py-2 text-[12px] font-bold text-white text-center active:opacity-80 leading-tight"
                          style={{ background: "linear-gradient(135deg, #1565C0, #29B6F6)" }}>
                          {rdLabel ? `返信する（${rdLabel}）` : "テキスト返信"}
                        </button>
                      </div>
                    </div>
                  );
                }
                // 2026-10-13 竹内さん（KAORI の画面）「左右にボタンを分ける。物件あった場合と物件なかった場合と上に小さく記載。
                //   複数あった場合が物件ピックアップ、1件の場合が物件オススメ、物件なかった場合が全力サポート」「物件あった場合のところは縦並び」「スマホで使いやすく」:
                //   ブレインの一手が物件を探す番（物件ピックアップした・物件オススメ・物件を探す・全力サポート）の時だけ（search-result-split・aixView.card.split）。
                //   ボタンの位置と色は一手に関係なく固定（押し間違えない）。押した時の動きは今の各 AIX と同じ。戻す: NEXT_PUBLIC_SEARCH_SPLIT_CHOICE=off
                const splitView = aixView.card?.split ? searchSplitView({ brainAction, altActions: brainMeta.alt_actions, twoChoiceMode: brainMeta.two_choice_mode }) : null;
                if (splitView) {
                  // 10/13 レビュー（軽微4）: 3つは AIX メニューの同じボタンと同じ動きにそろえる（一手かどうかで変えない）
                  //   物件ピックアップ＝ピッカー（初回／新着／条件広げ／代替・lastPickupTypeByConvRef をセット）・物件オススメ＝オススメのピッカー・全力サポート＝openAixDirect
                  const runSplit = (a: string) => {
                    setDismissedBrainHintIds((prev) => new Set([...prev, aixKey]));
                    setShowAixMenu(false);
                    setAixInspectLabel(null);
                    if (a === "property_send") { setActiveAixFlow("property_send"); setShowPropertySendPicker(true); return; }
                    if (a === "property_recommendation") { setActiveAixFlow("property_recommendation" as AixActionType); openPropertyRecommendationPicker("withImage"); return; }
                    if (a === brainAction) { runBrainAix(); return; }
                    setActiveAixFlow(a as AixActionType);
                    openAixDirect(a as AixActionType);
                  };
                  const splitBtn = (b: { action: string; label: string; sub: string }, grow: boolean) => {
                    const c = AIX_ACTION_META[b.action]?.color ?? "#7C3AED";
                    const [head, ...rest] = b.label.split(" ");
                    return (
                      <button key={b.action} onClick={() => runSplit(b.action)}
                        className={`${grow ? "flex-1 " : ""}flex w-full min-h-11 flex-col items-center justify-center rounded-xl px-2 py-1.5 text-white text-center leading-tight active:opacity-80`}
                        style={{ background: `linear-gradient(135deg, ${c}, ${c}cc)` }}>
                        <span className="text-[13px] font-bold">{head} <span className="whitespace-nowrap">{rest.join(" ")}</span></span>
                        <span className="mt-0.5 text-[10px] font-bold opacity-90">{b.sub}</span>
                      </button>
                    );
                  };
                  return (
                    <div className="mx-1 mb-1 rounded-2xl border-2 border-violet-400 bg-violet-50 px-3 py-2.5">
                      <div className="flex items-start gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="flex gap-2">
                            <div className="flex-3 min-w-0 flex flex-col">
                              <p className="mb-1 text-center text-[10px] font-bold text-teal-700">{splitView.foundHeading}</p>
                              <div className="flex flex-col gap-1.5">
                                {splitView.found.map((b) => splitBtn(b, false))}
                              </div>
                            </div>
                            {/* 2026-10-13 竹内さんの決定（B）: 右はブレインが全力サポートを候補にした番だけ（新規は左だけ・幅いっぱい） */}
                            {splitView.notFound && (<>
                            <div className="w-px self-stretch bg-violet-200" />
                            <div className="flex-2 min-w-0 flex flex-col">
                              <p className="mb-1 text-center text-[10px] font-bold text-orange-700">{splitView.notFoundHeading}</p>
                              {splitBtn(splitView.notFound, true)}
                            </div>
                            </>)}
                          </div>
                          <p className="mt-0.5 text-center" style={{ fontSize: "9px", opacity: 0.5, color: "#7C3AED" }}>テンプレ自動選択</p>
                          {brainAction === "property_recommendation" && selectedConversation.messages.some((m) => m.sender === "customer" && wantsLowInitialCostText(m.text)) && (
                            <a href={buildEstimateHref(selectedConversation.id, "with_property")}
                              className="mt-1.5 block w-full rounded-xl border border-orange-300 bg-white px-4 py-1.5 text-[12px] font-bold text-orange-700 text-center active:opacity-80">
                              🧾 御見積書も作って同封する（初期費用を抑えたいお客様）
                            </a>
                          )}
                          {splitView.others.filter((a) => BRAIN_AIX_LABELS[a]).map((alt) => (
                            <button key={alt} onClick={() => runSplit(alt)}
                              className="mt-1.5 block w-full min-h-11 rounded-xl px-4 py-2 text-[13px] font-bold text-white text-center active:opacity-80"
                              style={{ background: `linear-gradient(135deg, ${AIX_ACTION_META[alt]?.color ?? "#7C3AED"}, ${AIX_ACTION_META[alt]?.color ?? "#7C3AED"}cc)` }}>
                              {BRAIN_AIX_LABELS[alt]}
                            </button>
                          ))}
                        </div>
                        {/* 10/13 レビュー（軽微）: ✕ の押せる範囲を 44px 四方に（見た目の位置は枠の余白に寄せて変えない） */}
                        <button onClick={() => setDismissedBrainHintIds((prev) => new Set([...prev, aixKey]))} aria-label="閉じる"
                          className="shrink-0 -mr-3 -mt-2.5 flex min-h-11 min-w-11 items-center justify-center text-violet-400 text-[11px] font-bold">✕</button>
                      </div>
                      {brainMeta.note && (
                      <div className="mt-1.5 border-t border-violet-200 pt-1.5" onClick={() => setExpandedBrainNote((v) => !v)}>
                        <p className="text-xs text-violet-700 leading-relaxed"
                          style={expandedBrainNote ? undefined : { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                          <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                          {brainMeta.note}
                        </p>
                        <p className="text-[10px] text-violet-400 text-right">{expandedBrainNote ? "▲ たたむ" : "▼ 全文"}</p>
                      </div>
                      )}
                    </div>
                  );
                }
                if (brainBtnLabel) return (
                  <div className="mx-1 mb-1 rounded-2xl border-2 border-violet-400 bg-violet-50 px-3 py-2.5">
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <button onClick={runBrainAix}
                          className="block w-full rounded-xl px-4 py-2.5 text-[14px] font-bold text-white text-center active:opacity-80"
                          style={{ background: `linear-gradient(135deg, ${brainBtnColor}, ${brainBtnColor}cc)` }}>
                          {brainBtnLabel}
                        </button>
                        {/* 2026-10-08 竹内さん「下に『物件なかった場合』と小さく文字を入れて」: 検索の結果で選ぶ2択の番だけ（search-result-choice・NEXT_PUBLIC_SEARCH_RESULT_CAPTION=off） */}
                        {(() => { const c = searchResultChoiceCaption({ brainAction, altActions: brainMeta.alt_actions, button: brainAction ?? "", off: process.env.NEXT_PUBLIC_SEARCH_RESULT_CAPTION === "off" }); return c ? <p className="mt-0.5 text-center text-[10px] font-bold text-violet-700">{c}</p> : null; })()}
                        {brainAction !== "estimate_sheet" && (
                          <p className="mt-0.5 text-center" style={{ fontSize: "9px", opacity: 0.5, color: "#7C3AED" }}>テンプレ自動選択</p>
                        )}
                        {/* 2026-09-15 竹内（朱莉事例）: 2つ目の AIX（連絡待ちの時は 物件ピックアップ＋物件オススメ）。ブレインが alt_actions で渡した物だけ */}
                        {/* 2026-10-01 竹内「初期費用を抑えるのが希望で、いきなり見積書を送って費用を抑えていることを説明する際は場面を活かす」:
                            物件オススメに御見積書を同封した実送信 123/639（欄ができた 8/10 以降 28%）・同封の 73% が抑えたいお客様。強制しない（提案の小さな入口だけ） */}
                        {/* 2026-10-01: ブレインが AIX【見積書送る】→ 見積書がまだ無ければここから見積書ツールへ（会話のお部屋・資料・AD をセット済み） */}
                        {brainAction === "estimate_sheet" && (
                          <a href={buildEstimateHref(selectedConversation.id)}
                            className="mt-1.5 block w-full rounded-xl border border-orange-300 bg-white px-4 py-1.5 text-[12px] font-bold text-orange-700 text-center active:opacity-80">
                            🧾 見積書を作る（見積書ツールへ・物件セット済み）
                          </a>
                        )}
                        {brainAction === "property_recommendation" && selectedConversation.messages.some((m) => m.sender === "customer" && wantsLowInitialCostText(m.text)) && (
                          <a href={buildEstimateHref(selectedConversation.id, "with_property")}
                            className="mt-1.5 block w-full rounded-xl border border-orange-300 bg-white px-4 py-1.5 text-[12px] font-bold text-orange-700 text-center active:opacity-80">
                            🧾 御見積書も作って同封する（初期費用を抑えたいお客様）
                          </a>
                        )}
                        {(brainMeta.alt_actions ?? []).filter((a) => a !== brainAction && BRAIN_AIX_LABELS[a]).map((alt) => (
                          <div key={alt}>
                          <button
                            onClick={() => {
                              setDismissedBrainHintIds((prev) => new Set([...prev, aixKey]));
                              setShowAixMenu(false);
                              setAixInspectLabel(null);
                              setActiveAixFlow(alt as AixActionType);
                              if (alt === "property_recommendation") openPropertyRecommendationPicker("withImage");
                              else if (alt === "greeting_viewing") {
                                // 2026-10-15 内覧当日の内覧挨拶（2つ目のボタン）: 挨拶は AixModal 非対応＝メニューと同じ専用ピッカー
                                // 2026-10-18 竹内さん 10/16: 内覧当日の朝の行がある時の2つ目のボタンは内覧前で開く（NEXT_PUBLIC_GREETING_BEFORE_PRESELECT=off で旧）
                                const gvBeforeAlt = GREETING_BEFORE_PRESELECT && !!(selectedConversation?.id && morningGreetItems[selectedConversation.id]);
                                setGreetingViewingMode(gvBeforeAlt ? "before" : null);
                                setGreetingViewingDate(""); setGreetingViewingTime("");
                                setGreetingViewingReport(""); setGreetingViewingTaps({}); setGreetingViewingReportSaved(null);
                                setShowGreetingViewingPicker(true);
                                if (gvBeforeAlt) void autoFillGreetingDateTime();
                              }
                              else openAixDirect(alt as AixActionType);
                            }}
                            className="mt-1.5 block w-full rounded-xl px-4 py-2 text-[13px] font-bold text-white text-center active:opacity-80"
                            style={{ background: `linear-gradient(135deg, ${AIX_ACTION_META[alt]?.color ?? "#7C3AED"}, ${AIX_ACTION_META[alt]?.color ?? "#7C3AED"}cc)` }}>
                            {BRAIN_AIX_LABELS[alt]}
                          </button>
                          {(() => { const c = searchResultChoiceCaption({ brainAction, altActions: brainMeta.alt_actions, button: alt, off: process.env.NEXT_PUBLIC_SEARCH_RESULT_CAPTION === "off" }); return c ? <p className="mt-0.5 text-center text-[10px] font-bold text-violet-700">{c}</p> : null; })()}
                          </div>
                        ))}
                      </div>
                      <button onClick={() => setDismissedBrainHintIds((prev) => new Set([...prev, aixKey]))}
                        className="shrink-0 text-violet-400 text-[11px] font-bold">✕</button>
                    </div>
                    {brainMeta.note && (
                    <div className="mt-1.5 border-t border-violet-200 pt-1.5" onClick={() => setExpandedBrainNote((v) => !v)}>
                      <p className="text-xs text-violet-700 leading-relaxed"
                        style={expandedBrainNote ? undefined : { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                        <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                        {brainMeta.note}
                      </p>
                      <p className="text-[10px] text-violet-400 text-right">{expandedBrainNote ? "▲ たたむ" : "▼ 全文"}</p>
                    </div>
                    )}
                  </div>
                );
                // ボタンなし（未知アクション）: 従来どおり指示テキストのみのコンパクト表示
                return (
                  <div className="mx-1 mb-1 rounded-2xl border-2 border-violet-400 bg-violet-50 px-3 py-2 flex items-center gap-2">
                    <span className="text-[12px] font-bold text-violet-700 flex-1 min-w-0">
                      <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                      {brainMeta.note}
                    </span>
                    <button onClick={() => setDismissedBrainHintIds((prev) => new Set([...prev, aixKey]))}
                      className="shrink-0 text-violet-400 text-[11px] font-bold">✕</button>
                  </div>
                );
              }

              // P5.1: [AIX誘導中] フォールバック誘導（診断修正P2(a)）
              // reply_mode="aix" ゲート発動時、ai_draft="[AIX誘導中]" はテキストボックスに絶対表示されない
              // （stripInternalTagsOrNull で null 化）ため、脳ヒント（note）も無い場合は何も出ない。
              // その完全空白状態を塞ぎ「AIXから返信してください」と明示的に案内する
              if (
                selectedConversation.aiDraft === "[AIX誘導中]" &&
                selectedConversation.lastSender === "customer" &&
                !dismissedBrainHintIds.has(aixKey)
              ) return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-violet-400 bg-violet-50 px-3 py-2 flex items-center gap-2">
                  <span className="text-[12px] font-bold text-violet-700 flex-1 min-w-0">
                    <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                    スタッフ対応が必要です。AIXまたは手動で返信してください
                  </span>
                  <button onClick={() => { setDismissedBrainHintIds((prev) => new Set([...prev, aixKey])); setAixInspectLabel(null); setShowAixMenu(true); }}
                    className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                    style={{ background: "linear-gradient(135deg, #7C3AED, #6D28D9)" }}>AIXを開く</button>
                  <button onClick={() => setDismissedBrainHintIds((prev) => new Set([...prev, aixKey]))}
                    className="shrink-0 text-violet-400 text-[11px] font-bold">✕</button>
                </div>
              );

              // P5.5: 物件確認した（property_checkタスクがある場合は物件ピックアップしたより優先）
              // ただし suggestPropertyRecommendMap[id] がある場合は P4（物件オススメ）を優先する
              // property_recommendation の postAixTemplate がある場合も抑制（次はテンプレで決めにいく）
              const hasPropertyCheckTask = (activeTasks[id] ?? []).some(t => t.task_type === "property_check");
              const isPostRec = postAixTemplateMap[id]?.actionType === "property_recommendation";
              // 2026-09-12 竹内（あや・名無しの権兵衛事例）: 帯はブレインが同じ AIX を判断している時だけ（残っているやることだけでは出さない）。
              //   旧: やることの有無だけで出ていて、ブレインが見積書送る（または AIX なし）の時に「物件確認した／物件を送る」が出ていた
              if (hasPropertyCheckTask && sameAixAction(brainAixAction, "property_check_result") && (BRAIN_ATTENTION_UI || !suggestPropertyRecommendMap[id]) && !isPostRec) return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-[#4CAF50] bg-[#e8f5e9] px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] font-bold text-[#2e7d32] flex-1"><svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>次のアクション → AIX 物件確認した</span>
                    <button onClick={() => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("property_check_result"); openAixDirect("property_check_result"); }}
                      className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                      style={{ background: "linear-gradient(135deg, #388e3c, #4CAF50)" }}>AIX 物件確認した</button>
                  </div>
                  <p className="text-[10px] text-[#388e3c] mt-1 pl-1">✅ お客様への返信は不要です。AIXをセットしてください。</p>
                </div>
              );

              // P6: 物件ピックアップした（タスクあり or サジェスト）
              const isCustomerFormatMsg = false;
              const brainSaysPropertyDelivery = sameAixAction(brainAixAction, "property_send") || sameAixAction(brainAixAction, "property_recommendation");
              if ((suggestPropertySendMap[id] || hasPropertySendTask || isCustomerFormatMsg) && brainSaysPropertyDelivery && !suggest2ndHandMap[id] && !dismissedPropertySendIds.has(id)) return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-teal-500 bg-teal-50 px-3 py-2">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[12px] font-bold text-teal-700 leading-snug"><svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>次のアクション → 物件を送る or 募集状況を確認する</span>
                    <button onClick={() => setDismissedPropertySendIds((prev) => new Set([...prev, id]))}
                      className="shrink-0 text-teal-400 text-[11px] font-bold">✕</button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => { setDismissedPropertySendIds((prev) => { const n = new Set(prev); n.delete(id); return n; }); setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("property_send"); openAixDirect("property_send"); setSuggestPropertySendMap((prev) => { const n = { ...prev }; delete n[id]; return n; }); }}
                      className="flex-1 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                      style={{ background: "linear-gradient(135deg, #00897B, #26a69a)" }}>AIX 物件ピックアップした</button>
                    <button onClick={() => { setDismissedPropertySendIds((prev) => { const n = new Set(prev); n.delete(id); return n; }); setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("property_check_result"); openAixDirect("property_check_result"); setSuggestPropertySendMap((prev) => { const n = { ...prev }; delete n[id]; return n; }); }}
                      className="flex-1 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                      style={{ background: "linear-gradient(135deg, #4CAF50, #66BB6A)" }}>AIX 物件確認した</button>
                    {postAixTemplateMap[id]?.actionType === "condition_hearing" ? (
                      <button onClick={() => { setTemplateOpenContext("post_aix"); setShowTemplateModal(true); }}
                        className="flex-1 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                        style={{ background: postAixTemplateMap[id].color }}>テンプレ</button>
                    ) : null}
                  </div>
                </div>
              );

              // P6.5（見積書送付後 → 申込へ！バナー）は 2026-09-12 に廃止。
              //   竹内「見積書を送った後は申込へではない」。見積書の次の一手はお客様の反応を見てブレインが判断する
              //   （旧 sessionStorage に残った suggestApplicationPushMap でも表示しないよう、表示ブロックごと削除）

              // P7: 2番手
              if (suggest2ndHandMap[id] && bannerOkExtra(null)) return (
                <div className="mx-1 mb-1 rounded-2xl border-2 border-orange-400 bg-orange-50 px-3 py-2 flex items-center gap-2">
                  <span className="text-[12px] font-bold text-orange-600 flex-1"><svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>次のアクション → 2番手内覧誘いをする</span>
                  <button onClick={() => setShowTemplateModal(true)}
                    className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                    style={{ background: "linear-gradient(135deg, #f97316, #ea580c)" }}>テンプレートを使う</button>
                  <button onClick={() => setSuggest2ndHandMap((prev) => { const n = { ...prev }; delete n[id]; return n; })}
                    className="shrink-0 text-orange-400 text-[11px] font-bold">✕</button>
                </div>
              );

              // P7.5: B5 AIX送信完了後 → 同カテゴリのテンプレートを続けて送る（専用チェーンバナーが無い場合の汎用フォロー）
              // 2026-10-15 竹内悠馬（KAORI さん）: 帯は会話の記録からも出す（selectedPostAix）・2通目を送った／お客様が返した後は出さない（post-aix-turn.ts）
              const postAixTmpl = selectedPostAix;
              const postAixClosed = postAixTurnFromLogEnabled(process.env.NEXT_PUBLIC_POST_AIX_TURN_FROM_LOG)
                && postAixTurnState(msgs.map((m: Message) => ({ sender: m.sender, text: m.text, isAix: m.isAix }))).state === "closed";
              const postAixDirect = !!postAixTmpl && postAixDirectTemplateOn(postAixTmpl.actionType, process.env.NEXT_PUBLIC_POST_AIX_TEMPLATE_DIRECT);
              const postAixSt = postAixGen[id];
              // 2026-10-16 竹内悠馬（10/16 の事例 a・b）: 続きが「同じテンプレの2通目」でない AIX（物件ピックアップした→物件オススメ／募集に出ていない→ヒアリング・新しくピックアップ）は
              //   次の AIX を出して押すと開く（post-aix-turn.nextAixAfterAix・戻す NEXT_PUBLIC_POST_AIX_NEXT=off）
              const postAixNextAix = postAixTmpl && postAixNextEnabled(process.env.NEXT_PUBLIC_POST_AIX_NEXT)
                ? (() => {
                    // 2026-10-18 弱い所B-2（竹内さん 10/15 a71c2481）: 1つの発言に複数の依頼（内見＋初期費用）→ 確認の形が先・内覧日調整が次を続けて出す（NEXT_PUBLIC_POST_AIX_ORDER=off で旧）
                    const curMeta = selectedConversation.suggestedAixMeta as { turn_contract?: unknown } | null | undefined;
                    if (curMeta?.turn_contract) brainContractSeenRef.current[id] = curMeta;
                    const pmsgs = msgs.map((m: Message) => ({ sender: m.sender, text: m.text, isAix: m.isAix, rawCreatedAt: m.rawCreatedAt ?? null }));
                    return nextAixAfterAix({
                      aixType: postAixTmpl.actionType ?? latestAixByConv[id]?.aixType, checkPattern: latestAixByConv[id]?.checkPattern ?? null, hasConditions: hasSearchConditions(linkedCustomerMap[id]?.rawData ?? null),
                      order: {
                        contractAsks: freshContractAsks(brainContractSeenRef.current[id], pmsgs),
                        customerTurnText: customerTurnBeforeAix(pmsgs, latestAixByConv[id]?.at ?? null),
                        env: process.env.NEXT_PUBLIC_POST_AIX_ORDER ?? null,
                      },
                    });
                  })()
                : null;
              if (postAixTmpl && postAixNextAix && !postAixClosed && !dismissedPostAixTemplateIds.has(id) && bannerOk(null)) {
                const nm = AIX_ACTION_META[postAixNextAix.action];
                const color = nm?.color ?? postAixTmpl.color;
                return (
                  <div className="mx-1 mb-1 rounded-2xl border-2 px-3 py-2 flex flex-wrap items-center gap-2" style={{ borderColor: color, backgroundColor: `${color}14` }}>
                    <span className="text-[12px] font-bold flex-1 min-w-0" style={{ color }}>
                      <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                      次は AIX【{nm?.label ?? postAixNextAix.action}】
                      <span className="block text-[10px] font-semibold opacity-80">{postAixNextAix.why}</span>
                    </span>
                    <button onClick={() => {
                        setDismissedPostAixTemplateIds((prev) => new Set([...prev, id]));
                        setShowAixMenu(false);
                        setAixInspectLabel(null);
                        openAixWithParams(postAixNextAix.action as AixActionType);
                      }}
                      className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                      style={{ background: color }}>AIX {nm?.label ?? postAixNextAix.action}</button>
                    <button onClick={() => setDismissedPostAixTemplateIds((prev) => new Set([...prev, id]))}
                      className="shrink-0 text-[11px] font-bold" style={{ color, opacity: 0.6 }}>✕</button>
                  </div>
                );
              }
              if (postAixTmpl && !postAixClosed && !dismissedPostAixTemplateIds.has(id) && bannerOk(null)) return (
                <div className="mx-1 mb-1 rounded-2xl border-2 px-3 py-2 flex flex-wrap items-center gap-2" style={{ borderColor: postAixTmpl.color, backgroundColor: `${postAixTmpl.color}14` }}>
                  <span className="text-[12px] font-bold flex-1 min-w-0" style={{ color: postAixTmpl.color }}>
                    <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                    {postAixDirect && postAixSt?.status === "done" ? `✓ ${postAixTmpl.category}の続き（AIX テンプレート）を入れました` : `✉️ ${postAixTmpl.category}の続きを送る`}
                    {postAixDirect && postAixSt?.status === "error" && <span className="block text-[10px] font-bold text-red-600">{postAixSt.error}</span>}
                  </span>
                  {postAixDirect && postAixSt?.status !== "done" && (
                    <button onClick={() => { void insertPostAixTemplate(); }}
                      disabled={postAixSt?.status === "loading"}
                      className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white ${postAixSt?.status === "loading" ? "opacity-60" : ""}`}
                      style={{ background: postAixTmpl.color }}>{postAixSt?.status === "loading" ? "生成中…" : "AIX テンプレートを入れる"}</button>
                  )}
                  {postAixDirect && postAixSt?.status === "done" && (
                    <button onClick={restorePostAixPrevDraft}
                      className="shrink-0 rounded-full border px-3 py-1 text-[11px] font-bold bg-white"
                      style={{ borderColor: postAixTmpl.color, color: postAixTmpl.color }}>元の下書きに戻す</button>
                  )}
                  <button onClick={() => {
                      // バナーは消すがmapは残す（テンプレモーダルのinitialCategory参照用。次のAIX送信で上書きされる）
                      setDismissedPostAixTemplateIds((prev) => new Set([...prev, id]));
                      setTemplateOpenContext("post_aix");
                      setShowTemplateModal(true);
                    }}
                    className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold ${postAixDirect ? "border bg-white" : "text-white"}`}
                    style={postAixDirect ? { borderColor: postAixTmpl.color, color: postAixTmpl.color } : { background: postAixTmpl.color }}>テンプレを開く</button>
                  <button onClick={() => setDismissedPostAixTemplateIds((prev) => new Set([...prev, id]))}
                    className="shrink-0 text-[11px] font-bold" style={{ color: postAixTmpl.color, opacity: 0.6 }}>✕</button>
                </div>
              );

              // P8: AI次アクション提案（P1〜P7いずれも表示されない時のフォールバック）
              const nextSugg = nextActionMap[id];
              if (nextSugg && !dismissedNextActionIds.has(id)) {
                const AIX_ACTION_LABEL: Record<string, string> = {
                  property_send: "物件ピックアップした",
                  viewing_invite: "内覧へ！",
                  application_push: "申込へ！",
                  estimate_sheet: "見積書送る",
                  meeting_place: "待ち合わせ",
                  property_recommendation: "物件オススメ",
                  property_check_result: "物件確認した",
                  property_check: "物件確認した",
                  cost_explain: "初期費用を説明",
                  cost_breakdown: "初期費用について",
                  phone_call: "電話をかける",
                  guarantor_info: "保証会社について",
                };

                // action あり → AIXボタン。ただしブレインが同じ AIX を判断している時だけ（2026-09-12 竹内方針）。
                // ブレインが「AIX なし」や別の AIX と判断している時に固定ルールの AIX を出すと紛らわしいので出さない
                if (nextSugg.action && !nextAixBannerBacked) return null;
                if (nextSugg.action) {
                  // 案5: 却下ログ送信（却下理由付き）+ バナー閉じの共通処理
                  const logDismiss = (dismissedReason: string | null) => {
                    const ns = STATUS_ALIAS[selectedConversation.status] ?? selectedConversation.status;
                    const lastCustomerMsg = [...selectedConversation.messages]
                      .reverse()
                      .find((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
                      ?.text ?? "";
                    fetch("/api/learn-action-patterns", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true, body: JSON.stringify({ action: "log", conversation_status: ns, action_type: nextSugg.action, source: "suggestion_dismissed", predicted_action: nextSugg.action ?? null, dismissed_reason: dismissedReason, customer_msg_summary: summarizeForLearning(lastCustomerMsg), previous_action_type: lastAixByConvRef.current.get(id) ?? null, conversation_id: id }) }).catch(() => {});
                    setDismissedNextActionIds((prev) => new Set([...prev, id]));
                    setDismissReasonFor(null);
                  };

                  // 案5: ✕タップ後 → 却下理由3択チップ（理由は学習ログの dismissed_reason に記録される）
                  if (dismissReasonFor === id) {
                    return (
                      <div className="mx-1 mb-1 rounded-2xl border-2 border-amber-400 bg-amber-50 px-3 py-2 flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-amber-700">却下の理由は？</span>
                        <button onClick={() => logDismiss("timing_early")}
                          className="shrink-0 rounded-full border border-amber-400 bg-white px-2 py-1 text-[11px] font-bold text-amber-700">⏱️ タイミング早い</button>
                        <button onClick={() => logDismiss("wrong_action")}
                          className="shrink-0 rounded-full border border-amber-400 bg-white px-2 py-1 text-[11px] font-bold text-amber-700">🔀 アクション違う</button>
                        <button onClick={() => logDismiss("already_done")}
                          className="shrink-0 rounded-full border border-amber-400 bg-white px-2 py-1 text-[11px] font-bold text-amber-700">✅ もう対応済み</button>
                        <button onClick={() => logDismiss(null)}
                          className="shrink-0 px-1 text-[11px] font-bold text-amber-400">スキップ</button>
                      </div>
                    );
                  }
                  return (
                    <div className="mx-1 mb-1 rounded-2xl border-2 border-amber-400 bg-amber-50 px-3 py-2 flex items-center gap-2">
                      <span className="text-[12px] font-bold text-amber-700 flex-1">
                        <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                        {nextSugg.reason}
                      </span>
                      <button
                        onClick={() => {
                          // LX-5: P8バナーからの採択も学習ログに記録（keepalive付きfire-and-forget。awaitするとタップ後数秒無反応になる）
                          const ns = STATUS_ALIAS[selectedConversation.status] ?? selectedConversation.status;
                          const lastCustomerMsg = [...selectedConversation.messages]
                            .reverse()
                            .find((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
                            ?.text ?? "";
                          void fetch("/api/learn-action-patterns", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true, body: JSON.stringify({ action: "log", conversation_status: ns, action_type: nextSugg.action, source: "suggestion_accepted", predicted_action: nextSugg.action ?? null, suggestion_source: nextSugg.source ?? null, customer_msg_summary: summarizeForLearning(lastCustomerMsg), previous_action_type: lastAixByConvRef.current.get(id) ?? null, conversation_id: id }) }).catch(() => {});
                          setDismissedNextActionIds((prev) => new Set([...prev, id]));
                          // 二重カウント防止: 採択ログを送った時点でnextActionMapを消す（残すとAIX送信時にprediction_matchが再ログされ1タップで2行記録される）
                          setNextActionMap((prev) => { const next = { ...prev }; delete next[id]; return next; });
                          setShowAixMenu(false);
                          setAixInspectLabel(null);
                          openAixWithParams(nextSugg.action as AixActionType, nextSugg.params);
                        }}
                        className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                        style={{ background: "linear-gradient(135deg, #f59e0b, #d97706)" }}
                      >
                        AIX {AIX_ACTION_LABEL[nextSugg.action] ?? nextSugg.action}
                      </button>
                      <button
                        onClick={() => {
                          // LX-5 + 案5: ✕タップで却下理由3択チップを表示（理由選択 or スキップ時に学習ログを記録）
                          setDismissReasonFor(id);
                        }}
                        className="shrink-0 text-amber-400 text-[11px] font-bold"
                      >✕</button>
                    </div>
                  );
                }

                // action なし + reason が「内覧」関連 → カレンダー登録ボタン（10/13: ブレインの今の判断がある時はブレインの札だけ＝bannerOkExtra）
                if (nextSugg.reason && bannerOkExtra(null) && (nextSugg.reason.includes("内覧") || nextSugg.reason.includes("予約") || nextSugg.reason.includes("確定"))) {
                  const customerName = selectedConversation.customerName ?? "";
                  return (
                    <div className="mx-1 mb-1 rounded-2xl border-2 border-teal-400 bg-teal-50 px-3 py-2 flex items-center gap-2">
                      <span className="text-[12px] font-bold text-teal-700 flex-1">
                        <svg className="inline shrink-0" style={{marginRight:"4px",verticalAlign:"-1px"}} width="7" height="9" viewBox="0 0 7 9" fill="currentColor"><polygon points="0,0 7,4.5 0,9"/></svg>
                        {nextSugg.reason}
                      </span>
                      <button
                        onClick={() => {
                          setCalendarModalConvId(selectedConversation.id);
                          setCalendarTitle(`内覧 ${customerName}`.trim());
                          setCalendarEventType("viewing");
                          setCalendarCustomerName(customerName);
                          setDismissedNextActionIds((prev) => new Set([...prev, id]));
                        }}
                        className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white"
                        style={{ background: "linear-gradient(135deg, #0d9488, #0f766e)" }}
                      >
                        📅 カレンダーに登録
                      </button>
                      <button
                        onClick={() => setDismissedNextActionIds((prev) => new Set([...prev, id]))}
                        className="shrink-0 text-teal-400 text-[11px] font-bold"
                      >✕</button>
                    </div>
                  );
                }
              }

              return null;
            })()}

            {/* 2026-09-21 竹内「LINEのグループにおくるはずが個人のLINEにおくらないように」:
                グループの発言から誤って個人として作られた会話は送信を止めている（サーバー側 send-line-message でも止まる） */}
            {selectedConversation.sendBlockedReason && (
              <div className="mx-1 mb-1 rounded-2xl border border-red-300 bg-red-50 px-3 py-2 text-[12px] font-semibold text-red-700">
                ⛔ {sendBlockedMessage(selectedConversation.sendBlockedReason)}
              </div>
            )}
            {/* 2026-10-02 竹内「AIXの電話をかけるが、こっちが電話でれなくて不在だった場合 不在の通知がはいるようにする」:
                LINEコールは不在着信が届かないので、お客様がボタンを押した時刻（/api/call-tap）を出す。スタッフが送れば消える */}
            {shouldShowCallTapBadge(selectedConversation.callTappedAt, selectedConversation.messages ?? []) && (
              <div className="mx-1 mb-1 rounded-2xl border border-green-300 bg-green-50 px-3 py-2 text-[12px] font-semibold text-green-800">
                📞 {formatTime(selectedConversation.callTappedAt as string)} に電話ボタンが押されました。出られなかった時は折り返しを（出られた時は AIX【電話する】→電話終了後）
              </div>
            )}
            {/* AI文案生成失敗時の再生成バナー（2026-09-24: 22〜9時の見送りは「失敗」ではないので文言を分ける） */}
            {draftRetryConvId === selectedConversation.id && !replyDraft && (
              <div className={`mx-1 mb-1 rounded-2xl border px-3 py-2 flex items-center gap-2 ${draftRetryReason === "night_defer" ? "border-amber-200 bg-amber-50" : "border-red-200 bg-red-50"}`}>
                <span className={`text-[12px] flex-1 ${draftRetryReason === "night_defer" ? "text-amber-700" : "text-red-600"}`}>
                  {draftRetryReason === "night_defer" ? "🌙 22〜9時は自動作成を止めています。必要なら再生成で作れます" : "⚠️ AI文案の生成に失敗しました"}
                </span>
                <button
                  onClick={() => {
                    setDraftRetryConvId(null);
                    generateReply();
                  }}
                  className="shrink-0 rounded-full px-3 py-1 text-[11px] font-bold text-white bg-red-500"
                ><svg className="inline shrink-0 mr-1" style={{verticalAlign:"-2px"}} width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M23 4v6h-6"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>再生成</button>
                <button onClick={() => setDraftRetryConvId(null)} className="shrink-0 text-red-400 text-[11px] font-bold">✕</button>
              </div>
            )}

            {/* 送付済み物件警告バナー（property_send / property_recommendation 押下時） */}
            {sentPropsAlert && (
              <div className="mx-1 mb-1 rounded-2xl border border-amber-300 bg-amber-50 px-3 py-2 flex items-center gap-2">
                <span className="text-[11px]">⚠</span>
                <span className="flex-1 text-[11px] font-bold text-amber-800">{sentPropsAlert}</span>
                <button onClick={() => setSentPropsAlert(null)} className="shrink-0 text-[10px] text-[#aaa] active:text-[#555]">✕</button>
              </div>
            )}

            {/* AIドラフト提案バナー */}
            {selectedConversation.aiDraft && !replyDraft && selectedConversation.lastSender === "customer" && selectedConversation.aiDraft !== "[AIX誘導中]" && (BRAIN_ATTENTION_UI || !activeTasks[selectedConversation.id]?.some(t => ["property_send","estimate_sheet"].includes(t.task_type))) && !selectedConversation.suggestedAixMeta?.action && (
              <div className="mx-1 mb-1 rounded-2xl border border-blue-200 bg-blue-50 px-3 py-2">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[10px] font-bold text-blue-500 shrink-0">✨ AI返信案</span>
                  <div className="flex-1" />
                  <button
                    onClick={() => {
                      aiDraftRef.current = selectedConversation.aiDraft!;
                      setReplyDraft(selectedConversation.aiDraft!);
                      setDisplaySource("ai_draft");
                      // 事前生成ドラフトに suggested_aix_meta が付随していれば黄色メモ（AIX誘導）を復元
                      if (selectedConversation.suggestedAixMeta) setSuggestedAix(selectedConversation.suggestedAixMeta);
                      setAiDraftExpanded(false);
                      setConversations((prev) => prev.map((c) => c.id === selectedConversation.id ? { ...c, aiDraft: null, suggestedAixMeta: null } : c));
                      supabase.from("conversations").update(shownDraftUpdate(selectedConversation.aiDraft, SHOWN_DRAFT_RESTORE)).eq("id", selectedConversation.id).then(() => {});
                      textareaRef.current?.focus();
                    }}
                    className="shrink-0 rounded-xl bg-blue-500 px-2.5 py-1 text-[11px] font-bold text-white active:bg-blue-600"
                  >
                    使う
                  </button>
                  <button
                    onClick={() => {
                      setAiDraftExpanded(false);
                      setConversations((prev) => prev.map((c) => c.id === selectedConversation.id ? { ...c, aiDraft: null } : c));
                    }}
                    className="shrink-0 text-[10px] text-[#aaa] active:text-[#555]"
                  >
                    ✕
                  </button>
                </div>
                {/* ④ タップで全文展開 */}
                <button className="w-full text-left" onClick={() => setAiDraftExpanded((v) => !v)}>
                  <p className={`text-[11px] text-[#444] leading-relaxed ${aiDraftExpanded ? "whitespace-pre-wrap break-words" : "line-clamp-2"}`}>
                    {selectedConversation.aiDraft}
                  </p>
                  {!aiDraftExpanded && (
                    <p className="mt-0.5 text-[9px] text-blue-300">▼ 全文を見る</p>
                  )}
                </button>
              </div>
            )}

            {/* 予約送信バッジ */}
            {scheduledMsgsList.length > 0 && (() => {
              const next = scheduledMsgsList[0];
              // Supabase は "YYYY-MM-DD HH:mm:ss+00" 形式で返すことがある → ISO 8601 に正規化
              const ts = next.scheduled_at.replace(" ", "T").replace(/\+00$/, "Z");
              const jst = new Date(new Date(ts).getTime() + 9 * 60 * 60 * 1000);
              const timeLabel = `${jst.getUTCMonth() + 1}/${jst.getUTCDate()} ${String(jst.getUTCHours()).padStart(2, "0")}:${String(jst.getUTCMinutes()).padStart(2, "0")}`;
              return (
                <button
                  onClick={() => setShowScheduledList(true)}
                  className="flex items-center gap-1 self-start rounded-full px-2.5 py-1 text-[10px] font-bold text-white"
                  style={{ background: "#1565C0", boxShadow: "0 1px 4px rgba(21,101,192,0.5)" }}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                  予約中 {scheduledMsgsList.length}件 · {timeLabel}
                </button>
              );
            })()}

            {/* B-2: AI文案の品質判定バッジ（そのまま送信OK / 要確認）
                最終チェック3パス全完了かつ指摘ゼロなら「3重チェック済み」へ格上げ表示 */}
            {replyQuality && replyDraft.trim() && (
              <div className="mb-1 flex">
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                  replyQuality.auto_ok
                    ? "bg-green-100 text-green-700"
                    : "bg-yellow-100 text-yellow-700"
                }`}>
                  {/* 2026-09-09 Fable5: バッジは checkResult.ok と block/warning の有無から決める（ok=false or block →要修正、warning のみ →確認推奨） */}
                  {(() => {
                    const blockCount = (checkResult?.issues ?? []).filter((i) => i.severity === "block").length;
                    const warnCount = (checkResult?.issues ?? []).filter((i) => i.severity === "warning").length;
                    if (checkResult && (checkResult.ok === false || blockCount > 0)) return `⚠️ 要修正（${blockCount || checkResult.issues.length}件）`;
                    if (!replyQuality.auto_ok) return replyQuality.is_applying_docs ? "⚠️ 申込書類・要確認" : "⚠️ 要確認";
                    if (warnCount > 0) return `△ 確認推奨（${warnCount}件）`;
                    if (checkResult && checkResult.ok && (checkResult.revision_count ?? 0) > 0 && !checkResult.revision_exhausted) return `✅ ${checkResult.revision_count}回修正で問題解消`;
                    if (checkResult && checkResult.ok && checkResult.issues.length === 0 && checkResult.passes_completed.length === 3) return "✅ 3重チェック済み";
                    return "✅ そのまま送信OK";
                  })()}
                </span>
                {/* 2026-10-21 自信の気づき（draft-confidence.ts）: 自信が低い下書きだけ印を出す（理由の上位2つ）。サーバーの DRAFT_CONFIDENCE=on の時だけ値が来る */}
                {checkResult?.confidence?.band === "low" && (
                  <span
                    className="ml-1 text-[10px] px-1.5 py-0.5 rounded-full font-medium bg-orange-100 text-orange-700"
                    title={checkResult.confidence.reasons.filter((r) => r.delta < 0).map((r) => `${r.ja}（${r.delta}）`).join("\n")}
                  >
                    🤔 自信 低（{checkResult.confidence.reasons.filter((r) => r.delta < 0).slice(0, 2).map((r) => r.ja).join("・") || checkResult.confidence.score}）
                  </span>
                )}
              </div>
            )}
            {/* 2026-11-13 作業員5（conductor-staff-check）: 統括の自信が低く人に回した番の理由（スタッフ向けの注記・お客様には送らない・サーバーの CONDUCTOR_STAFF_CHECK の時だけ値が来る） */}
            {checkResult?.staff_check?.note && replyDraft.trim() && (
              <div className="mb-1 rounded-lg border border-orange-200 bg-orange-50 px-2 py-1 text-[10px] font-medium text-orange-800">{checkResult.staff_check.note}</div>
            )}

            {/* 🧠 最終チェック指摘リスト（block=🔴 / warning=🟡・折りたたみ式） */}
            {/* 2026-09-09 Fable5: brain action の有無で指摘リストを隠さない（隠すと final-check の block が「✅そのまま送信OK」の裏で素通りする） */}
            {/* 既定は折りたたみ（開いたままだと入力欄が画面外に押し出される）。AIが直せなかった block は
                サマリー行に「手動修正」を出して閉じたままでも分かるようにし、開いた時は高さを制限して内側でスクロール */}
            {checkResult && checkResult.issues.length > 0 && replyDraft.trim() && (
              <details
                className={`mb-1 rounded-lg border px-2 py-1 ${
                checkResult.issues.some((i) => i.severity === "block")
                  ? "border-red-200 bg-red-50"
                  : "border-yellow-200 bg-yellow-50"
              }`}>
                <summary className={`cursor-pointer select-none text-[10px] font-bold ${
                  checkResult.issues.some((i) => i.severity === "block") ? "text-red-700" : "text-yellow-800"
                }`}>
                  🧠 最終チェック指摘 {checkResult.issues.length}件
                  {checkResult.issues.some((i) => i.severity === "block") && `（🔴 ${checkResult.issues.filter((i) => i.severity === "block").length}件は要修正）`}
                  {checkResult.revision_exhausted && checkResult.issues.some((i) => i.severity === "block") && (
                    <span className="ml-1 text-red-600">🤖 手動修正</span>
                  )}
                  <span className="ml-1 opacity-50">▶ タップで展開</span>
                </summary>
                <div className="mt-1 max-h-[35vh] space-y-1.5 overflow-y-auto overscroll-contain pr-1">
                  {checkResult.issues.map((it, i) => (
                    <div key={i} className="text-[10px] leading-snug">
                      <div className="font-medium text-[#333]">{it.severity === "block" ? "🔴" : "🟡"} {it.message}</div>
                      {it.evidence && <div className="pl-4 text-[#999]">「{it.evidence}」</div>}
                      {it.suggestion && <div className="pl-4 text-[#667781]">💡 {it.suggestion}</div>}
                      {/* 2026-10-13 ブレイン基準: 直さなかった・直らなかった理由（final-check-brain-align.annotateUnfixed） */}
                      {it.unfixed_reason && <div className="pl-4 text-[#b45309]">↳ {it.unfixed_reason}</div>}
                    </div>
                  ))}
                  {checkResult.revision_exhausted && (
                    <div className="text-[10px] font-bold text-red-600">🤖 AIが自動修正を試みましたが解消できませんでした。手動で修正してください。</div>
                  )}
                </div>
              </details>
            )}

            {/* 2026-12-11 作業員D（竹内さん「交渉の結果とかはAIXから送る部分なぜAIXで送るようになっていないのか 管理会社確認したから」・提案 86f45e86）:
                確認の約束が開いている間の「確かめたらこちら」／返信の欄に結果を打ち始めた時の「AIX で送る」（CHECK_RESULT_AIX_OFFER・STAFF_RESULT_TYPED_NUDGE・既定 off） */}
            <CheckResultAixOffer conversationId={selectedConversation.id} messages={selectedConversation.messages || []} replyDraft={replyDraft} draftIsAi={draftIsAi}
              onOpen={(cp) => {
                setShowAixMenu(false);
                setAixInspectLabel(null);
                if (cp) setAixInitCheckPattern(cp as NonNullable<typeof aixInitCheckPattern>);
                setActiveAixFlow("property_check_result" as AixActionType);
                openAixDirect("property_check_result" as AixActionType);
              }} />
            {/* テキスト入力 */}
            <div className={`flex items-center gap-2 rounded-[24px] px-4 py-2 transition-all ${inputFocused ? "rounded-[16px]" : ""} ${draftIsAi && replyDraft ? "bg-[#e8f4ff] border border-blue-200" : "bg-[#f0f2f5]"}`}>
              <div className="flex flex-1 flex-col gap-0.5 min-w-0">
                {draftIsAi && replyDraft && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold text-blue-600 leading-none shrink-0">⚡ AI下書き — 確認して送信 or 編集OK</span>
                    <div className="flex rounded-full border border-blue-200 overflow-hidden text-[10px] font-bold shrink-0">
                      <button
                        onClick={() => handleDraftEmojiToggle(false)}
                        className={`px-2 py-0.5 transition-colors ${!draftNoEmoji ? "bg-blue-500 text-white" : "bg-white text-[#888]"}`}
                      >絵文字あり</button>
                      <button
                        onClick={() => handleDraftEmojiToggle(true)}
                        className={`px-2 py-0.5 transition-colors ${draftNoEmoji ? "bg-blue-500 text-white" : "bg-white text-[#888]"}`}
                      >絵文字なし</button>
                    </div>
                  </div>
                )}
                <textarea
                  ref={textareaRef}
                  value={replyDraft}
                  onChange={(e) => {
                    staffTypedRef.current = true;
                    setReplyDraft(e.target.value);
                    setDisplaySource(null); // 編集開始でAI下書きインジケーター解除
                    e.target.style.height = "auto";
                    const newH = e.target.scrollHeight; // CSSのmaxHeightで制御するのでJS上限なし
                    e.target.style.height = `${newH}px`;
                    setTextareaHeightPx(newH);
                    // 入力中もtextareaがキーボード直上に見え続けるようパネルを最下部に追従
                    if (keyboardHeight > 100 && bottomPanelRef.current) {
                      bottomPanelRef.current.scrollTop = bottomPanelRef.current.scrollHeight;
                    }
                  }}
                  onFocus={() => {
                    setInputFocused(true);
                    const scrollToTA = () => {
                      const ta = textareaRef.current;
                      if (!ta || document.activeElement !== ta) return;
                      window.scrollTo(0, 0);
                      const panel = bottomPanelRef.current;
                      if (panel) panel.scrollTop = panel.scrollHeight;
                      // block: "end" でtextarea下端をキーボード直上に合わせる
                      ta.scrollIntoView({ behavior: "instant", block: "end" });
                    };
                    setTimeout(scrollToTA, 200);
                    setTimeout(scrollToTA, 450);
                    setTimeout(scrollToTA, 650);
                    // 遅い端末向け追加フォールバック
                    setTimeout(scrollToTA, 900);
                  }}
                  onBlur={() => setInputFocused(false)}
                  rows={1}
                  placeholder={draftPreparing ? "AI返信案を準備中..." : "Aa"}
                  className="min-h-[22px] w-full resize-none bg-transparent text-[14px] leading-6 text-[#111b21] outline-none placeholder:text-[#aaa]"
                  style={{
                    height: `${textareaHeightPx}px`,
                    maxHeight: (inputFocused && keyboardHeight > 100)
                      ? `${Math.min((viewportHeight ?? 500) - 140, 400)}px`
                      : keyboardHeight > 100 ? "180px" : "320px",
                    // auto: maxHeightでclampされた時だけ内部スクロール（キーボード表示中の画面ジャンプ防止）
                    overflowY: "auto",
                    WebkitOverflowScrolling: "touch" as React.CSSProperties["WebkitOverflowScrolling"],
                    overscrollBehavior: "contain",
                    paddingBottom: keyboardHeight > 100 ? "8px" : "48px",
                  }}
                />
                {/* 追加メッセージスロット（時間差送信） */}
                {extraDraftMessages.map((extra, idx) => (
                  <div key={idx} className="mt-2 rounded-xl border border-blue-200 bg-white p-2">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[10px] font-bold text-blue-500">{idx + 2}通目</span>
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-[#8696a0]">遅延:</span>
                        {[30, 60, 120, 300].map(s => (
                          <button key={s} onClick={() => setExtraDraftMessages(prev => prev.map((e, i) => i === idx ? {...e, delaySec: s} : e))}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition ${extra.delaySec === s ? "bg-blue-500 text-white" : "bg-[#f0f2f5] text-[#54656f]"}`}>
                            {s < 60 ? `${s}秒` : `${s/60}分`}
                          </button>
                        ))}
                        {extraDraftEditOn && (
                          <button onClick={() => setExtraEditIdx(idx)} className="ml-1 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-600">✏️ 編集</button>
                        )}
                        <button onClick={() => setExtraDraftMessages(prev => prev.filter((_, i) => i !== idx))}
                          className="ml-1 text-[11px] text-red-400 font-bold">✕</button>
                      </div>
                    </div>
                    <textarea
                      value={extra.text}
                      onClick={() => { if (extraDraftEditOn) setExtraEditIdx(idx); }}
                      onChange={e => setExtraDraftMessages(prev => prev.map((em, i) => i === idx ? {...em, text: e.target.value} : em))}
                      onFocus={e => {
                        setInputFocused(true);
                        const el = e.currentTarget;
                        setTimeout(() => {
                          if (document.activeElement === el) {
                            const panel = bottomPanelRef.current;
                            if (panel) panel.scrollTop = panel.scrollHeight;
                          }
                        }, 700);
                      }}
                      onBlur={() => setInputFocused(false)}
                      rows={3}
                      placeholder={`${idx + 2}通目の内容を入力...`}
                      className="w-full resize-none rounded bg-[#f8f9fa] px-2 py-1 text-[13px] leading-5 text-[#111b21] outline-none placeholder:text-[#aaa]"
                    />
                  </div>
                ))}
                {/* 追加ボタン（すでに分けてある場合） */}
                {draftIsAi && replyDraft && extraDraftMessages.length > 0 && (
                  <button
                    onClick={() => setExtraDraftMessages(prev => [...prev, {text: "", delaySec: 60}])}
                    className="mt-1 w-full rounded-lg border border-dashed border-blue-200 py-1 text-[10px] font-bold text-blue-400"
                  >
                    ＋ {extraDraftMessages.length + 2}通目を追加
                  </button>
                )}
                {extraDraftEditOn && extraEditIdx !== null && extraDraftMessages[extraEditIdx] && (
                  <div className="fixed inset-0 z-[80] flex flex-col bg-white" style={{ paddingTop: "max(env(safe-area-inset-top), 0px)", paddingBottom: "max(env(safe-area-inset-bottom), 0px)" }}>
                    <div className="flex items-center justify-between border-b border-[#f0f2f5] px-4 py-3" style={{ background: "linear-gradient(135deg, #1565C0, #2196F3)" }}>
                      <span className="text-sm font-bold text-white">{extraEditIdx + 2}通目を編集</span>
                      <button onClick={() => setExtraEditIdx(null)} className="rounded-full bg-white px-4 py-1.5 text-sm font-bold text-[#1565C0] active:opacity-70">完了</button>
                    </div>
                    <textarea
                      value={extraDraftMessages[extraEditIdx].text}
                      onChange={(e) => { const v = e.target.value; const at = extraEditIdx; setExtraDraftMessages((prev) => prev.map((em, i) => (i === at ? { ...em, text: v } : em))); }}
                      autoFocus
                      className="min-h-0 flex-1 resize-none overflow-y-auto px-5 py-4 text-[15px] leading-7 text-[#111b21] outline-none"
                    />
                  </div>
                )}
              </div>
              <button
                onClick={sendReply}
                onTouchStart={() => { sendLongPressTimer.current = setTimeout(() => { sendLongPressedRef.current = true; openScheduleModal(); }, 600); }}
                onTouchEnd={() => { if (sendLongPressTimer.current) { clearTimeout(sendLongPressTimer.current); sendLongPressTimer.current = null; } }}
                onMouseDown={() => { sendLongPressTimer.current = setTimeout(() => { sendLongPressedRef.current = true; openScheduleModal(); }, 600); }}
                onMouseUp={() => { if (sendLongPressTimer.current) { clearTimeout(sendLongPressTimer.current); sendLongPressTimer.current = null; } }}
                onMouseLeave={() => { if (sendLongPressTimer.current) { clearTimeout(sendLongPressTimer.current); sendLongPressTimer.current = null; } }}
                disabled={sending || (!replyDraft.trim() && selectedImageFiles.length === 0)}
                className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#29B6F6] text-white shadow-sm disabled:opacity-50"
                title="送信（長押しで予約送信）"
              >
                {sending ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="22" y1="2" x2="11" y2="13"/>
                    <polygon points="22 2 15 22 11 13 2 9 22 2"/>
                  </svg>
                )}
                {/* 長押しで予約送信できることの可視化（時計バッジ） */}
                <span className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-white shadow-sm" aria-hidden="true">
                  <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="#0288D1" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10"/>
                    <polyline points="12 6 12 12 16 14"/>
                  </svg>
                </span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* チャット中(モバイル)は非表示、一覧表示中・PCは常に表示 */}
      <div className={showChatOnMobile ? "hidden md:block" : "block"}>
        <BottomNav unreadCount={needsReplyCount} hidden={false} />
      </div>

      {/* 2026-09-18 竹内「自動ボタンにする際は、最終確認をいれる。本当に切り替えますか？と」 */}
      {autoSendConfirm && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/40 px-6"
          onClick={(e) => { if (e.target === e.currentTarget) setAutoSendConfirm(null); }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <p className="text-[15px] font-bold text-[#111b21]">
              {autoSendConfirm === "on" ? "本当に自動返信に切り替えますか？" : "手動に戻しますか？"}
            </p>
            <p className="mt-1 text-[13px] font-semibold text-[#111b21]">{selectedConversation.customerName}さん</p>
            {autoSendConfirm === "on" ? (
              <ul className="mt-3 space-y-1 text-[12px] leading-relaxed text-[#667781]">
                <li>・このお客様には<b className="text-[#111b21]">セットされた返信がそのまま自動で送信</b>されます</li>
                <li>・送るのは <b className="text-[#111b21]">9:00〜21:00</b> の間だけ（返信は3〜21分あけて送ります）</li>
                <li>・<b className="text-[#111b21]">AIXが必要な場面は自動で送りません</b>。今までどおりAIXから送ってください</li>
                <li>・申込・審査以降になったら自動で止まります</li>
              </ul>
            ) : (
              <p className="mt-3 text-[12px] leading-relaxed text-[#667781]">
                このお客様への自動返信を止めます。まだ送っていない予約があれば取り消します。
              </p>
            )}
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setAutoSendConfirm(null)}
                className="flex-1 rounded-full border border-[#d1d7db] bg-white px-4 py-2 text-[13px] font-bold text-[#667781]"
              >
                キャンセル
              </button>
              <button
                onClick={() => applyAutoSend(autoSendConfirm === "on")}
                disabled={autoSendSaving}
                className={`flex-1 rounded-full px-4 py-2 text-[13px] font-bold text-white ${autoSendConfirm === "on" ? "bg-[#06C755]" : "bg-[#d32f2f]"}`}
              >
                {autoSendSaving ? "..." : autoSendConfirm === "on" ? "自動にする" : "手動に戻す"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* トーク一覧 長押しメニュー */}
      {convMenuConvId && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/20"
          onClick={() => setConvMenuConvId(null)}
        >
          <div
            className="overflow-hidden rounded-2xl bg-white shadow-2xl"
            style={{ minWidth: "270px", maxWidth: "310px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 pt-4 pb-3 text-center text-[13px] font-semibold text-[#111b21] border-b border-[#f0f2f5]">
              {conversations.find(c => c.id === convMenuConvId)?.customerName}
            </div>
            <div className="grid grid-cols-3">
              <button
                onClick={() => {
                  const name = conversations.find(c => c.id === convMenuConvId)?.customerName || "";
                  setCalendarCustomerName(name);
                  setCalendarTitle(name ? `${name} 内覧` : "内覧");
                  setCalendarEventType("viewing");
                  setCalendarDate(getTodayJST());
                  setCalendarTime("");
                  setCalendarEndTime("");
                  setCalendarNote("");
                  setViewingCount(1);
                  setViewingProperties([{name: "", keyType: "", autolock: "", dial: "", kanriName: "", kanriPhone: "", kanriAddress: ""}]);
                  setCalendarModalConvId(convMenuConvId);
                  setConvMenuConvId(null);
                }}
                className="flex flex-col items-center gap-1.5 px-2 py-4 active:bg-[#f0f2f5] border-r border-[#f0f2f5]"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#43A047]">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4" width="18" height="18" rx="2"/>
                    <line x1="16" y1="2" x2="16" y2="6"/>
                    <line x1="8" y1="2" x2="8" y2="6"/>
                    <line x1="3" y1="10" x2="21" y2="10"/>
                  </svg>
                </span>
                <div className="text-[11px] font-semibold text-[#111b21]">予定</div>
                <div className="text-[9px] text-[#8696a0] text-center leading-tight">入れる</div>
              </button>
              <button
                onClick={() => { setAssigneeModalConvId(convMenuConvId); setAssigneeInput(assignees[convMenuConvId] || ""); setConvMenuConvId(null); }}
                className="flex flex-col items-center gap-1.5 px-2 py-4 active:bg-[#f0f2f5] border-r border-[#f0f2f5]"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full" style={{ background: "linear-gradient(135deg, #1565C0, #2196F3)" }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                    <circle cx="12" cy="7" r="4"/>
                  </svg>
                </span>
                <div className="text-[11px] font-semibold text-[#111b21]">メモ</div>
                <div className="text-[9px] text-[#8696a0] text-center leading-tight">{assignees[convMenuConvId] ? assignees[convMenuConvId].slice(0, 8) : "入力"}</div>
              </button>
              <button
                onClick={async () => {
                  setConvMenuConvId(null);
                  const { data } = await import("./lib/supabase").then(m => m.supabase.from("property_customers").select("id,customer_name,desired_area,floor_plan,rent_min,rent_max,move_in_time,preferences,ng_points,walk_minutes,other_requests,building_age").order("updated_at", { ascending: false }).limit(100));
                  setPropertyCustomers((data as typeof propertyCustomers) ?? []);
                  setLinkSearchQuery("");
                  setLinkModalConvId(convMenuConvId);
                }}
                className="flex flex-col items-center gap-1.5 px-2 py-4 active:bg-[#f0f2f5]"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
                  </svg>
                </span>
                <div className="text-[11px] font-semibold text-[#111b21]">紐付け</div>
                <div className="text-[9px] text-[#8696a0] text-center leading-tight">
                  {linkedCustomerMap[convMenuConvId]?.name?.slice(0, 6) ?? "未設定"}
                </div>
              </button>
            </div>
            <div className="border-t border-[#f0f2f5]">
              <button
                onClick={() => {
                  const convId = convMenuConvId!;
                  const wasRead = !!manuallyReadAt[convId];
                  setManuallyReadAt(prev => {
                    const next = { ...prev };
                    if (next[convId]) {
                      delete next[convId];
                    } else {
                      next[convId] = new Date().toISOString();
                    }
                    try { localStorage.setItem("conv_read_at", JSON.stringify(next)); } catch {}
                    return next;
                  });
                  // 既読済みにした時: DB側のdraft_pending_atをクリア（Cronによる下書き生成をキャンセル）
                  if (!wasRead) {
                    void supabase.from("conversations")
                      .update({ draft_pending_at: null, ai_draft: null })
                      .eq("id", convId)
                      .then(() => {}, () => {}); // 2026-09-14: then が無いと送信されない（旧は一度も実行されていなかった）
                  }
                  // ③ 既読→未読に戻した時、プリ生成を即起動
                  if (wasRead) {
                    const conv = conversationsRef.current.find((c) => c.id === convId);
                    const skipStatuses = new Set(["applying", "screening", "contract", "closed_won"]);
                    const ns = conv ? (STATUS_ALIAS[conv.status] ?? conv.status) : "";
                    if (conv && conv.lastSender === "customer" && !conv.aiDraft && !skipStatuses.has(ns) && !preGenInProgress.current.has(convId)) {
                      preGenInProgress.current.add(convId);
                      fetch("/api/generate-draft-bg", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ conversation_id: convId, memo: memosRef.current[convId] || "" }),
                      })
                        .then(() => { preGenInProgress.current.delete(convId); })
                        .catch(() => { preGenInProgress.current.delete(convId); });
                    }
                  }
                  setConvMenuConvId(null);
                }}
                className="flex w-full items-center gap-3 px-5 py-3.5 active:bg-[#f0f2f5] border-b border-[#f0f2f5]"
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${manuallyReadAt[convMenuConvId ?? ""] ? "bg-[#06C755]" : "bg-[#f0f2f5]"}`}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={manuallyReadAt[convMenuConvId ?? ""] ? "white" : "#667781"} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6L9 17l-5-5"/>
                  </svg>
                </span>
                <div>
                  <div className="text-[13px] font-medium text-[#111b21]">
                    {manuallyReadAt[convMenuConvId ?? ""] ? "未読に戻す" : "既読済みにする"}
                  </div>
                  <div className="text-[11px] text-[#8696a0]">未読バッジを消す</div>
                </div>
              </button>
              <button
                onClick={() => { toggleFlaggedConv(convMenuConvId!); setConvMenuConvId(null); }}
                className="flex w-full items-center gap-3 px-5 py-3.5 active:bg-[#f0f2f5] border-b border-[#f0f2f5]"
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${(BRAIN_ATTENTION_UI ? manualFlagIds : flaggedConvIds).has(convMenuConvId ?? "") ? "bg-red-500" : "bg-[#f0f2f5]"}`}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill={(BRAIN_ATTENTION_UI ? manualFlagIds : flaggedConvIds).has(convMenuConvId ?? "") ? "white" : "#667781"} stroke="none">
                    <path d="M3 3h18v2H5v13.59L7.76 16H21v-2h1v4H7.24L3 21.41V3z"/>
                    <path d="M5 5v11.59L7.76 14H21V5H5z"/>
                  </svg>
                </span>
                <div>
                  <div className="text-[13px] font-medium text-[#111b21]">
                    {(BRAIN_ATTENTION_UI ? manualFlagIds : flaggedConvIds).has(convMenuConvId ?? "") ? "要対応を解除" : "要対応にする"}
                  </div>
                  <div className="text-[11px] text-[#8696a0]">フラグを立てる</div>
                </div>
              </button>
              <button
                onClick={() => { toggleHotConv(convMenuConvId!); setConvMenuConvId(null); }}
                className="flex w-full items-center gap-3 px-5 py-3.5 active:bg-[#f0f2f5]"
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[18px] leading-none ${hotConvIds.has(convMenuConvId ?? "") ? "bg-orange-500" : "bg-[#f0f2f5]"}`}>
                  🔥
                </span>
                <div>
                  <div className="text-[13px] font-medium text-[#111b21]">
                    {hotConvIds.has(convMenuConvId ?? "") ? "🔥を外す" : "🔥あついお客さんにする"}
                  </div>
                  <div className="text-[11px] text-[#8696a0]">優先返信リストに追加</div>
                </div>
              </button>
            </div>
            <div className="border-t border-[#f0f2f5] grid grid-cols-2">
              {(() => {
                const isActive = (activeTasks[convMenuConvId ?? ""] ?? []).some((t) => t.task_type === "property_check");
                return (
                  <button
                    onClick={() => isActive ? cancelLineTask("property_check") : createLineTask("property_check")}
                    className="flex flex-col items-center gap-1.5 px-2 py-4 active:bg-[#f0f2f5] border-r border-[#f0f2f5]"
                  >
                    <span className={`flex h-10 w-10 items-center justify-center rounded-full ${isActive ? "bg-purple-300" : "bg-purple-500"}`}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
                      </svg>
                    </span>
                    <div className="text-[11px] font-semibold text-[#111b21]">物件確認</div>
                    <div className={`text-[9px] text-center leading-tight ${isActive ? "text-purple-600 font-bold" : "text-[#8696a0]"}`}>
                      {isActive ? "依頼中・取消" : "依頼する"}
                    </div>
                  </button>
                );
              })()}
              {(() => {
                const isActive = (activeTasks[convMenuConvId ?? ""] ?? []).some((t) => t.task_type === "property_send");
                return (
                  <button
                    onClick={() => isActive ? cancelLineTask("property_send") : createLineTask("property_send")}
                    className="flex flex-col items-center gap-1.5 px-2 py-4 active:bg-[#f0f2f5]"
                  >
                    <span className={`flex h-10 w-10 items-center justify-center rounded-full ${isActive ? "bg-green-300" : "bg-green-500"}`}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>
                      </svg>
                    </span>
                    <div className="text-[11px] font-semibold text-[#111b21]">物件出し</div>
                    <div className={`text-[9px] text-center leading-tight ${isActive ? "text-green-600 font-bold" : "text-[#8696a0]"}`}>
                      {isActive ? "依頼中・取消" : "依頼する"}
                    </div>
                  </button>
                );
              })()}
            </div>
            <div className="grid grid-cols-2 border-t border-[#f0f2f5]">
              <button
                onClick={() => { setAccountChangeConvId(convMenuConvId); setConvMenuConvId(null); }}
                className="flex flex-col items-center gap-1.5 px-2 py-4 active:bg-[#f0f2f5] border-r border-[#f0f2f5]"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-500">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
                  </svg>
                </span>
                <div className="text-[11px] font-semibold text-[#111b21]">会社</div>
                <div className="text-[9px] text-[#8696a0] text-center leading-tight">
                  {getAccountMeta(conversations.find(c => c.id === convMenuConvId)?.account).label}
                </div>
              </button>
              <button
                onClick={async () => {
                  const id = convMenuConvId!;
                  const isNowPostApply = !postApplyConvIds.has(id);
                  const currentStatus = conversations.find(c => c.id === id)?.status ?? null;
                  const updatePayload: Record<string, unknown> = { is_post_apply: isNowPostApply };
                  // 解除時はステータスをproposingに戻す（applyingのままだと一覧から消えるため）
                  // 2026-09-23 竹内「否決となって再度物件提案中にもどる場合は（DeepSeek に）渡してよい」:
                  //   解除＝段階を戻した合図なので、戻した時刻も付ける（app/lib/post-apply.ts が申込へ押下・本人確認書類より後の戻しを見る）。
                  //   マークする時は外す（状態変更の resolveManualBackMark と同じ向き）
                  // 2026-09-23 竹内「①②おこなう」: マークした時は status も「申込・審査中」へ進める（段階を2か所で持って片方だけ進む根を断つ。
                  //   実物: マーク済み51件のうち status が申込前のまま 26件＝51%）。申込前の status の時だけ進め、成約・失注などは触らない
                  let nextStatus: string | null = null;
                  if (!isNowPostApply) { nextStatus = "proposing"; updatePayload.status_manual_back_at = new Date().toISOString(); }
                  else { updatePayload.status_manual_back_at = null; if (PRE_APPLY_STATUSES.includes(currentStatus ?? "")) nextStatus = "applying"; }
                  if (nextStatus) updatePayload.status = nextStatus;
                  await supabase.from("conversations").update(updatePayload).eq("id", id);
                  // 状態を動かした時は履歴に残す（手動の状態変更と同じ表・trigger で経路を分ける）
                  if (nextStatus && nextStatus !== currentStatus) {
                    void supabase.from("conversation_stage_history").insert({
                      conversation_id: id, from_status: currentStatus, to_status: nextStatus,
                      trigger: isNowPostApply ? "manual:post_apply_mark" : "manual:post_apply_unmark",
                    }).then(() => {}, () => {});
                  }
                  setPostApplyConvIds(prev => {
                    const next = new Set(prev);
                    if (next.has(id)) { next.delete(id); } else { next.add(id); }
                    return next;
                  });
                  if (nextStatus) {
                    const ns = nextStatus;
                    setConversations(prev => prev.map(c =>
                      c.id === id ? { ...c, status: ns } : c
                    ));
                  }
                  setConvMenuConvId(null);
                }}
                className="flex flex-col items-center gap-1.5 px-2 py-4 active:bg-[#f0f2f5]"
              >
                <span className={`flex h-10 w-10 items-center justify-center rounded-full ${postApplyConvIds.has(convMenuConvId ?? "") ? "bg-[#1565C0]" : "bg-[#90caf9]"}`}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 12h6m-6 4h6m2 5H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5.586a1 1 0 0 1 .707.293l5.414 5.414a1 1 0 0 1 .293.707V19a2 2 0 0 1-2 2z"/>
                  </svg>
                </span>
                <div className="text-[11px] font-semibold text-[#111b21]">申込以降</div>
                <div className="text-[9px] text-[#8696a0] text-center leading-tight">
                  {postApplyConvIds.has(convMenuConvId ?? "") ? "解除" : "マーク"}
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* アカウント変更モーダル */}
      {accountChangeConvId && (() => {
        const conv = conversations.find(c => c.id === accountChangeConvId);
        const currentAccount = conv?.account ?? "sumora";
        return (
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/30"
            onClick={() => setAccountChangeConvId(null)}
          >
            <div
              className="overflow-hidden rounded-2xl bg-white shadow-2xl"
              style={{ minWidth: "270px", maxWidth: "320px", width: "90vw" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 pt-4 pb-3 border-b border-[#f0f2f5]">
                <div className="text-[13px] font-bold text-[#111b21] text-center">アカウント変更</div>
                <div className="text-[11px] text-[#8696a0] text-center mt-0.5">{conv?.customerName}</div>
              </div>
              <div className="p-3 flex flex-col gap-2">
                {ACCOUNT_LIST.map((acc) => (
                  <button
                    key={acc.key}
                    onClick={async () => {
                      if (acc.key === currentAccount) { setAccountChangeConvId(null); return; }
                      const { error } = await supabase
                        .from("conversations")
                        .update({ account: acc.key, updated_at: new Date().toISOString() })
                        .eq("id", accountChangeConvId);
                      if (!error) {
                        setConversations(prev => prev.map(c =>
                          c.id === accountChangeConvId ? { ...c, account: acc.key } : c
                        ));
                      }
                      setAccountChangeConvId(null);
                    }}
                    className={`flex items-center gap-3 px-4 py-3 rounded-xl border-2 transition-all active:scale-95 ${
                      acc.key === currentAccount
                        ? "border-blue-500 bg-blue-50"
                        : "border-transparent bg-[#f0f2f5] active:bg-[#e9ecef]"
                    }`}
                  >
                    {"image" in acc && acc.image ? (
                      <img src={acc.image} alt={acc.label} className="rounded-full object-cover border border-white shadow-sm" style={{ width: 36, height: 36 }} />
                    ) : (
                      <span className="flex items-center justify-center rounded-full bg-[#e9edef] text-lg" style={{ width: 36, height: 36 }}>{acc.icon}</span>
                    )}
                    <span className="text-[14px] font-semibold text-[#111b21] flex-1 text-left">{acc.label}</span>
                    {acc.key === currentAccount && (
                      <svg className="text-blue-500" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12"/>
                      </svg>
                    )}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setAccountChangeConvId(null)}
                className="w-full py-3 text-[13px] text-[#8696a0] border-t border-[#f0f2f5] active:bg-[#f0f2f5]"
              >
                キャンセル
              </button>
            </div>
          </div>
        );
      })()}

      {/* 紐付けモーダル */}
      {linkModalConvId && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
          onClick={(e) => { if (e.target === e.currentTarget) setLinkModalConvId(null); }}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-4 flex items-center justify-between" style={{ background: "linear-gradient(135deg, #059669, #10b981)" }}>
              <div className="text-[16px] font-bold text-white">
                🔗 紐付け — {conversations.find((c) => c.id === linkModalConvId)?.customerName}
              </div>
              <button onClick={() => setLinkModalConvId(null)} className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20 text-white text-sm">✕</button>
            </div>

            {linkedCustomerMap[linkModalConvId] && (
              <div className="px-4 pt-3 pb-2 border-b border-[#f0f2f5]">
                <div className="mb-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5">
                  <div className="text-[12px] font-bold text-emerald-700">🔗 現在の紐付け</div>
                  <div className="text-[13px] text-[#111b21]">{linkedCustomerMap[linkModalConvId].name}</div>
                </div>
                <button
                  onClick={async () => {
                    const convId = linkModalConvId;
                    try {
                      const res = await fetch("/api/link-conversation", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ conversationId: convId, propertyCustomerId: null }),
                      });
                      if ((await res.json()).ok) {
                        setConversations((prev) => prev.map((c) => c.id === convId ? { ...c, propertyCustomerId: undefined } : c));
                        setLinkedCustomerMap((prev) => { const next = { ...prev }; delete next[convId]; return next; });
                        setLinkModalConvId(null);
                      }
                    } catch (err) {
                      console.error("[link-conversation]", err);
                      setError("⚠️ 紐付けの解除に失敗しました");
                    }
                  }}
                  className="w-full rounded-full border border-red-200 py-2 text-[13px] font-semibold text-red-500"
                >
                  紐付けを解除
                </button>
              </div>
            )}

            <div className="p-4">
              <input
                type="text"
                value={linkSearchQuery}
                onChange={(e) => setLinkSearchQuery(e.target.value)}
                placeholder="お客様名で検索..."
                className="mb-3 w-full rounded-2xl border border-[#e9edef] bg-[#f0f2f5] px-4 py-2.5 text-[13px] text-[#111b21] outline-none"
                autoFocus
              />
              <div className="max-h-[50vh] overflow-y-auto flex flex-col gap-2">
                {propertyCustomers
                  .filter((pc) => !linkSearchQuery.trim() || pc.customer_name.includes(linkSearchQuery.trim()))
                  .map((pc) => (
                    <button
                      key={pc.id}
                      onClick={async () => {
                        const convId = linkModalConvId;
                        try {
                          const res = await fetch("/api/link-conversation", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ conversationId: convId, propertyCustomerId: pc.id }),
                          });
                          if ((await res.json()).ok) {
                            setConversations((prev) => prev.map((c) => c.id === convId ? { ...c, propertyCustomerId: pc.id } : c));
                            const conds = formatConditions(pc);
                            setLinkedCustomerMap((prev) => ({ ...prev, [convId]: { id: pc.id, name: pc.customer_name, conditions: conds } }));
                            setLinkModalConvId(null);
                          }
                        } catch (err) {
                          console.error("[link-conversation]", err);
                          setError("⚠️ 紐付けに失敗しました");
                        }
                      }}
                      className="flex w-full items-start gap-3 rounded-2xl border border-[#e9edef] bg-[#f8f9fa] px-4 py-3 text-left active:scale-[0.98] transition-transform"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-base font-bold text-emerald-700">
                        {pc.customer_name?.charAt(0) ?? "?"}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-bold text-[#111b21]">{pc.customer_name}</div>
                        <div className="truncate text-[11px] text-[#8696a0]">
                          {[pc.desired_area, pc.floor_plan, pc.rent_max ? `〜${pc.rent_max / 10000}万円` : null].filter(Boolean).join(" / ")}
                        </div>
                      </div>
                      {linkedCustomerMap[linkModalConvId]?.id === pc.id && (
                        <span className="shrink-0 text-emerald-500 font-bold text-lg">✓</span>
                      )}
                    </button>
                  ))}
                {propertyCustomers.filter((pc) => !linkSearchQuery.trim() || pc.customer_name.includes(linkSearchQuery.trim())).length === 0 && (
                  <div className="py-8 text-center text-[13px] text-[#8696a0]">
                    {linkSearchQuery.trim() ? "該当するお客様がいません" : "AIXツールにお客様がいません"}
                  </div>
                )}
              </div>
            </div>
            <div className="pb-[max(20px,env(safe-area-inset-bottom))]" />
          </div>
        </div>
      )}

      {/* 担当者入力モーダル */}
      {assigneeModalConvId && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
          onClick={(e) => { if (e.target === e.currentTarget) setAssigneeModalConvId(null); }}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-4 flex items-center justify-between" style={{ background: "linear-gradient(135deg, #1565C0, #2196F3, #4BA8E8)" }}>
              <div className="text-[16px] font-bold text-white">👤 メモ</div>
              <button onClick={() => setAssigneeModalConvId(null)} className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20 text-white text-sm">✕</button>
            </div>
            <div className="p-4">
              <p className="mb-2 text-[12px] text-[#8696a0]">担当者の苗字を入力してください</p>
              <input
                value={assigneeInput}
                onChange={(e) => setAssigneeInput(e.target.value)}
                placeholder="例：竹内"
                className="w-full rounded-2xl border border-[#e9edef] bg-[#f0f2f5] px-4 py-3 text-[14px] text-[#111b21] outline-none"
                autoFocus
              />
              <div className="mt-3 flex gap-2">
                {assignees[assigneeModalConvId] && (
                  <button
                    onClick={() => saveAssignee(assigneeModalConvId, "")}
                    className="flex-1 rounded-full border border-[#e9edef] py-2.5 text-[13px] font-semibold text-[#667781]"
                  >
                    削除
                  </button>
                )}
                <button
                  onClick={() => saveAssignee(assigneeModalConvId, assigneeInput)}
                  className="flex-1 rounded-full py-2.5 text-[13px] font-bold text-white"
                  style={{ background: "linear-gradient(135deg, #1565C0, #2196F3)" }}
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* カレンダー予定モーダル */}
      {calendarModalConvId && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
          onClick={(e) => { if (e.target === e.currentTarget) setCalendarModalConvId(null); }}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl flex flex-col overflow-hidden" style={{ maxHeight: "90vh" }}>
            <div className="px-5 py-4 flex items-center justify-between shrink-0" style={{ background: "linear-gradient(135deg, #2E7D32, #43A047, #66BB6A)" }}>
              <div className="text-[16px] font-bold text-white flex items-center gap-2">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2"/>
                  <line x1="16" y1="2" x2="16" y2="6"/>
                  <line x1="8" y1="2" x2="8" y2="6"/>
                  <line x1="3" y1="10" x2="21" y2="10"/>
                </svg>
                {calendarEditingEventId ? "内覧の予定（内覧方法を入れて保存）" : "予定を入れる"}
              </div>
              <button onClick={() => setCalendarModalConvId(null)} className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20 text-white text-sm">✕</button>
            </div>
            <div className="p-4 flex flex-col gap-3 overflow-y-auto overflow-x-hidden flex-1 w-full min-w-0">
              {calendarEditingEventId && (
                <div className="rounded-xl border border-[#c8e6c9] bg-[#f1f8e9] px-3 py-2 text-[12px] leading-relaxed text-[#2E7D32]">
                  ✅ 待ち合わせの日時・物件・住所でカレンダーに登録しました。<b>鍵の開け方（内覧方法）</b>を入れて保存すると、内覧担当はカレンダーを見るだけで内覧できます（閉じても予定は残り「内覧方法 未入力」になります）
                </div>
              )}
              {/* 種別 */}
              <div className="flex gap-1.5 flex-wrap">
                {(["viewing","contract","key_handover","application","other"] as const).map((t) => {
                  const cfg = { viewing:{label:"内覧",color:"#2196F3"}, contract:{label:"契約",color:"#4CAF50"}, key_handover:{label:"鍵渡し",color:"#FF9800"}, application:{label:"申込",color:"#9C27B0"}, other:{label:"その他",color:"#9E9E9E"} }[t];
                  const active = calendarEventType === t;
                  return (
                    <button key={t} onClick={() => {
                      setCalendarEventType(t);
                      setCalendarTitle(calendarCustomerName ? `${calendarCustomerName} ${cfg.label}` : cfg.label);
                      if (t === "viewing") {
                        setViewingCount(1);
                        setViewingProperties([{name: "", keyType: "", autolock: "", dial: "", kanriName: "", kanriPhone: "", kanriAddress: ""}]);
                      }
                    }}
                      className="flex-1 rounded-xl py-2 text-[12px] font-bold border transition-all"
                      style={{ borderColor: active ? cfg.color : "#e9edef", background: active ? cfg.color : "transparent", color: active ? "white" : "#667781" }}>
                      {cfg.label}
                    </button>
                  );
                })}
              </div>
              {/* 内覧: 件数＋物件フォーム */}
              {calendarEventType === "viewing" && (
                <div className="flex flex-col gap-3">
                  {/* 件数セレクター */}
                  <div>
                    <div className="mb-1.5 text-[11px] font-bold text-[#54656f]">内覧件数</div>
                    <div className="flex gap-1.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          onClick={() => {
                            setViewingCount(n);
                            setViewingProperties((prev) =>
                              Array.from({length: n}, (_, i) => prev[i] ?? {name: "", keyType: "" as const, autolock: "", dial: "", kanriName: "", kanriPhone: "", kanriAddress: ""})
                            );
                          }}
                          className="flex-1 rounded-xl py-2 text-[12px] font-bold border transition-all"
                          style={{
                            borderColor: viewingCount === n ? "#2196F3" : "#e9edef",
                            background: viewingCount === n ? "#2196F3" : "transparent",
                            color: viewingCount === n ? "white" : "#667781",
                          }}
                        >
                          {n}件
                        </button>
                      ))}
                    </div>
                  </div>
                  {/* 各物件フォーム */}
                  {viewingProperties.map((prop, i) => {
                    const upd = (fields: Partial<typeof prop>) =>
                      setViewingProperties((prev) => prev.map((p, idx) => idx === i ? {...p, ...fields} : p));
                    return (
                      <div key={i} className="rounded-xl border border-[#c8e6ff] bg-[#f0f8ff] p-3 flex flex-col gap-2">
                        <div className="text-[11px] font-bold text-[#1565C0]">
                          {viewingCount > 1 ? `${i + 1}件目` : "内覧物件"}
                        </div>
                        {/* 物件名 */}
                        <div>
                          <div className="mb-1 text-[10px] text-[#54656f]">物件名</div>
                          <input type="text" value={prop.name} onChange={(e) => upd({name: e.target.value})}
                            placeholder="例: シティアーク天王寺"
                            className="w-full rounded-lg border border-[#e9edef] bg-white px-3 py-2 text-[13px] text-[#111b21] outline-none" />
                        </div>
                        {/* 鍵の開け方ラベル＋種別ボタン */}
                        <div>
                          <div className="flex items-center gap-2 mb-1.5">
                            <span className="text-[10px] text-[#54656f] shrink-0">鍵の開け方</span>
                            <div className="flex gap-1 flex-wrap">
                              {(["genchi","kanri","itandi"] as const).map((k) => {
                                const label = {genchi:"現地", kanri:"管理会社", itandi:"itandi"}[k];
                                const active = prop.keyType === k;
                                return (
                                  <button key={k} onClick={() => upd({keyType: active ? "" : k})}
                                    className="rounded-full px-2.5 py-0.5 text-[11px] font-bold border transition-all"
                                    style={{
                                      borderColor: active ? "#1565C0" : "#c8d8e8",
                                      background: active ? "#1565C0" : "white",
                                      color: active ? "white" : "#54656f",
                                    }}>
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          {/* 現地 */}
                          {prop.keyType === "genchi" && (
                            <div className="flex flex-col gap-2">
                              <input type="text" value={prop.autolock} onChange={(e) => upd({autolock: e.target.value})}
                                placeholder="オートロック番号（例: #1234）"
                                className="w-full rounded-lg border border-[#e9edef] bg-white px-3 py-2 text-[13px] text-[#111b21] outline-none" />
                              <input type="text" value={prop.dial} onChange={(e) => upd({dial: e.target.value})}
                                placeholder="ダイヤル番号（例: 0000）"
                                className="w-full rounded-lg border border-[#e9edef] bg-white px-3 py-2 text-[13px] text-[#111b21] outline-none" />
                            </div>
                          )}
                          {/* 管理会社 */}
                          {prop.keyType === "kanri" && (
                            <div className="flex flex-col gap-2">
                              <input type="text" value={prop.kanriName} onChange={(e) => upd({kanriName: e.target.value})}
                                placeholder="管理会社名"
                                className="w-full rounded-lg border border-[#e9edef] bg-white px-3 py-2 text-[13px] text-[#111b21] outline-none" />
                              <input type="tel" value={prop.kanriPhone} onChange={(e) => upd({kanriPhone: e.target.value})}
                                placeholder="電話番号"
                                className="w-full rounded-lg border border-[#e9edef] bg-white px-3 py-2 text-[13px] text-[#111b21] outline-none" />
                              <input type="text" value={prop.kanriAddress} onChange={(e) => upd({kanriAddress: e.target.value})}
                                placeholder="住所"
                                className="w-full rounded-lg border border-[#e9edef] bg-white px-3 py-2 text-[13px] text-[#111b21] outline-none" />
                            </div>
                          )}
                          {/* itandi */}
                          {prop.keyType === "itandi" && (
                            <div className="rounded-lg bg-[#e3f0ff] border border-[#b3d4f5] px-3 py-2 text-[12px] text-[#1565C0] leading-relaxed">
                              内見方法は、内見予約日の前日から当日の間、閲覧できます。
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* タイトル */}
              <div>
                <div className="mb-1 text-[11px] font-bold text-[#54656f]">タイトル</div>
                <input type="text" value={calendarTitle} onChange={(e) => setCalendarTitle(e.target.value)}
                  className="w-full rounded-xl border border-[#e9edef] bg-[#f0f2f5] px-3 py-2.5 text-[14px] text-[#111b21] outline-none" />
              </div>
              {/* 日付 */}
              <div>
                <div className="mb-1 text-[11px] font-bold text-[#54656f]">日付</div>
                <input type="date" value={calendarDate} onChange={(e) => setCalendarDate(e.target.value)}
                  className="w-full rounded-xl border border-[#e9edef] bg-[#f0f2f5] px-3 py-2.5 text-[14px] text-[#111b21] outline-none" />
              </div>
              {/* 時間 */}
              <div className="flex flex-col gap-3">
                <div>
                  <div className="mb-1 text-[11px] font-bold text-[#54656f]">開始時間</div>
                  <input type="time" value={calendarTime} onChange={(e) => setCalendarTime(e.target.value)}
                    className="w-full rounded-xl border border-[#e9edef] bg-[#f0f2f5] px-3 py-2.5 text-[14px] text-[#111b21] outline-none" />
                </div>
                <div>
                  <div className="mb-1 text-[11px] font-bold text-[#54656f]">終了時間 <span className="font-normal text-[#90a4ae]">（任意）</span></div>
                  <input type="time" value={calendarEndTime} onChange={(e) => setCalendarEndTime(e.target.value)}
                    className="w-full rounded-xl border border-[#e9edef] bg-[#f0f2f5] px-3 py-2.5 text-[14px] text-[#111b21] outline-none" />
                </div>
              </div>
              {/* メモ */}
              <div>
                <div className="mb-1 text-[11px] font-bold text-[#54656f]">メモ <span className="font-normal text-[#90a4ae]">（任意）</span></div>
                <textarea value={calendarNote} onChange={(e) => setCalendarNote(e.target.value)}
                  placeholder="物件名・住所など..."
                  className="w-full rounded-xl border border-[#e9edef] bg-[#f0f2f5] px-3 py-2.5 text-[14px] text-[#111b21] outline-none resize-none"
                  rows={2} />
              </div>
              {/* 保存ボタン */}
              <button
                disabled={!calendarDate || !calendarTitle.trim() || calendarSaving}
                onClick={async () => {
                  setCalendarSaving(true);
                  const isAllDay = !calendarTime.trim();
                  const startAt = isAllDay
                    ? new Date(`${calendarDate}T00:00:00+09:00`).toISOString()
                    : new Date(`${calendarDate}T${calendarTime}:00+09:00`).toISOString();
                  const endAt = calendarEndTime ? new Date(`${calendarDate}T${calendarEndTime}:00+09:00`).toISOString() : null;
                  const labelMap: Record<string, string> = { viewing:"内覧", contract:"契約", key_handover:"鍵渡し", application:"申込", other:"その他" };
                  const convId = calendarModalConvId!;

                  // 内覧の場合: 物件名・鍵情報をnotesに構造化
                  let builtNotes = calendarNote.trim() || labelMap[calendarEventType];
                  if (calendarEventType === "viewing" && viewingProperties.some(p => p.name || p.keyType)) {
                    const propLines = viewingProperties.map((p, i) => {
                      const label = viewingCount > 1 ? `【${i + 1}件目】` : "【物件】";
                      const parts: string[] = [];
                      if (p.name) parts.push(p.name);
                      if (p.keyType === "genchi") {
                        const sub: string[] = [];
                        if (p.autolock) sub.push(`オートロック: ${p.autolock}`);
                        if (p.dial) sub.push(`ダイヤル: ${p.dial}`);
                        if (sub.length) parts.push(`現地(${sub.join(" / ")})`);
                        else parts.push("現地");
                      } else if (p.keyType === "kanri") {
                        const sub: string[] = [];
                        if (p.kanriName) sub.push(p.kanriName);
                        if (p.kanriPhone) sub.push(p.kanriPhone);
                        if (p.kanriAddress) sub.push(p.kanriAddress);
                        parts.push(`管理会社(${sub.join(" / ")})`);
                      } else if (p.keyType === "itandi") {
                        parts.push("itandi: 内見予約日の前日から当日の間、閲覧可");
                      } else {
                        // 2026-09-15 隼斗事例: 内覧方法が未入力のまま保存した物件は印を残す（カレンダーの一覧で「内覧方法 未入力」）
                        parts.push(VIEWING_METHOD_PENDING);
                      }
                      return `${label}${parts.join(" / ")}`;
                    }).join("\n");
                    builtNotes = calendarNote.trim() ? `${propLines}\n${calendarNote.trim()}` : propLines;
                  }

                  try {
                    // 必須処理: カレンダー本体の登録のみを await（自プロジェクトSupabase・高速）。
                    // 以前は Promise.all で申込ツール同期(別プロジェクト)・LINE通知まで待っており、
                    // どれか1つでも応答が遅いと保存ボタンが「保存中...」のまま固まっていた。
                    // → 本体だけタイムアウト付きで確定し、付随処理は fire-and-forget にする。
                    // 2026-09-15 隼斗事例: 会話の ID も残す（旧: 入れておらず、会話の内覧の予定と結び付かなかった）。
                    //   待ち合わせの送信直後に作った予定（calendarEditingEventId）は更新する（二重に作らない）
                    const eventRow = {
                      title: calendarTitle.trim(),
                      event_type: calendarEventType,
                      customer_name: calendarCustomerName,
                      conversation_id: convId,
                      start_at: startAt,
                      end_at: endAt,
                      all_day: isAllDay,
                      notes: builtNotes,
                    };
                    // 2026-09-30: 申込ツールの行の鍵に使うので、入れた予定の id を受け取る
                    let savedEventId: number | string | null = calendarEditingEventId;
                    if (calendarEditingEventId) {
                      const { error: updateError } = await supabase.from("calendar_events").update(eventRow).eq("id", calendarEditingEventId).abortSignal(AbortSignal.timeout(15_000));
                      if (updateError) throw updateError;
                    } else {
                      const { data: inserted, error: insertError } = await supabase.from("calendar_events").insert(eventRow).select("id").abortSignal(AbortSignal.timeout(15_000)).maybeSingle();
                      if (insertError) throw insertError;
                      savedEventId = (inserted as { id: number | string } | null)?.id ?? null;
                    }

                    // 会話フラグ更新（失敗してもカレンダー登録は成立しているのでUIは進める）
                    void supabase
                      .from("conversations")
                      .update({ is_flagged: true })
                      .eq("id", convId)
                      .abortSignal(AbortSignal.timeout(15_000))
                      .then(undefined, (e: unknown) => console.error("[calendar-save] flag update failed", e));
                    setFlaggedConvIds((prev) => { const next = new Set(prev); next.add(convId); return next; });

                    // 付随処理（申込ツール同期・売上番長グループ通知）はUIをブロックしない。
                    // それぞれタイムアウト＋個別catchで、遅延・失敗してもモーダルは閉じる。
                    void fetch("/api/daily-tasks", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        customer_name: calendarCustomerName,
                        content: `【${labelMap[calendarEventType]}】${calendarTitle.trim()}${builtNotes ? ` — ${builtNotes}` : ""}`,
                        date: calendarDate,
                        time: calendarTime,
                        end_time: calendarEndTime || "",
                        // 2026-09-30 竹内「申込ツールのカレンダーにも連動」: 行の鍵＝この予定の id。
                        //   待ち合わせの送信直後に入れた行（同じ鍵）があれば直すだけ＝同じ内覧が申込ツールに2行にならない（旧は保存のたびに新しい行）
                        ...(savedEventId !== null && isValidSyncKey(savedEventId) ? { sync_key: String(savedEventId) } : {}),
                      }),
                      signal: AbortSignal.timeout(15_000),
                    }).catch((e) => console.error("[calendar-save] daily-tasks sync failed", e));

                    // 売上番長から物件出しグループへ通知（内覧・申込・契約は成功パターンも学習）
                    void fetch("/api/notify-viewing", {
                      method: "POST",
                      headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
                      body: JSON.stringify({
                        customer_name: calendarCustomerName,
                        event_type: calendarEventType,
                        date: calendarDate,
                        time: calendarTime || undefined,
                        notes: builtNotes || undefined,
                        conversation_id: convId,
                      }),
                      signal: AbortSignal.timeout(15_000),
                    }).catch((e) => console.error("[calendar-save] notify-viewing failed", e));

                    setCalendarModalConvId(null);
                  } catch (err) {
                    console.error("[calendar-save]", err);
                    setError("⚠️ カレンダー保存に失敗しました");
                  } finally {
                    setCalendarSaving(false);
                  }
                }}
                className="w-full rounded-full py-3 text-[14px] font-bold text-white disabled:opacity-40"
                style={{ background: "linear-gradient(135deg, #2E7D32, #43A047)" }}
              >
                {calendarSaving ? "保存中..." : "カレンダーに追加"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* メモ入力モーダル */}
      {memoModalConvId && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
          onClick={(e) => { if (e.target === e.currentTarget) setMemoModalConvId(null); }}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-4 flex items-center justify-between" style={{ background: "linear-gradient(135deg, #1565C0, #2196F3, #4BA8E8)" }}>
              <div className="text-[16px] font-bold text-white">
                📝 ノート — {conversations.find(c => c.id === memoModalConvId)?.customerName}
              </div>
              <button onClick={() => setMemoModalConvId(null)} className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20 text-white text-sm">✕</button>
            </div>
            <div className="p-4">
              <textarea
                value={memoInput}
                onChange={(e) => setMemoInput(e.target.value)}
                placeholder="ノートを入力..."
                className="w-full rounded-2xl border border-[#e9edef] bg-[#f0f2f5] px-4 py-3 text-[14px] text-[#111b21] outline-none resize-none"
                rows={5}
                autoFocus
              />
              <div className="mt-3 flex gap-2">
                {memos[memoModalConvId] && (
                  <button
                    onClick={() => saveMemo(memoModalConvId, "")}
                    className="flex-1 rounded-full border border-[#e9edef] py-2.5 text-[13px] font-semibold text-[#667781]"
                  >
                    削除
                  </button>
                )}
                <button
                  onClick={() => saveMemo(memoModalConvId, memoInput)}
                  className="flex-1 rounded-full py-2.5 text-[13px] font-bold text-white"
                  style={{ background: "linear-gradient(135deg, #1565C0, #2196F3)" }}
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* メモ全文表示ポップアップ */}
      {viewingMemoConvId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-6"
          onClick={() => setViewingMemoConvId(null)}
        >
          <div className="w-full max-w-sm rounded-3xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-3 flex items-center justify-between" style={{ background: "linear-gradient(135deg, #1565C0, #2196F3)" }}>
              <span className="text-[14px] font-bold text-white">
                📝 {conversations.find(c => c.id === viewingMemoConvId)?.customerName}
              </span>
              <button onClick={() => setViewingMemoConvId(null)} className="text-white/80 text-sm">✕</button>
            </div>
            <div className="px-5 py-4">
              <p className="text-[14px] text-[#111b21] leading-relaxed whitespace-pre-wrap">{memos[viewingMemoConvId]}</p>
              <button
                onClick={() => { setMemoModalConvId(viewingMemoConvId); setMemoInput(memos[viewingMemoConvId] || ""); setViewingMemoConvId(null); }}
                className="mt-4 w-full rounded-full border border-[#e9edef] py-2 text-[12px] font-semibold text-[#1565C0]"
              >
                編集
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 見積書テキスト送信後 30秒カウントダウンバナー */}
      {delayedSendCountdown > 0 && (
        <div className="fixed bottom-24 left-1/2 z-[200] flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-2xl bg-[#111b21]/90 pl-5 pr-3 py-3 text-sm font-bold text-white shadow-xl">
          <span>見積書送信済み ✓　本文まで {delayedSendCountdown}秒...</span>
          <button
            onClick={cancelDelayedSend}
            className="rounded-lg bg-red-500 px-3 py-1 text-xs font-bold text-white"
          >
            キャンセル
          </button>
        </div>
      )}

      {showTemplateModal && (
        <TemplateModal
          templates={templateCache.length > 0 ? templateCache : undefined}
          onRefresh={fetchTemplates}
          onCacheUpdate={setTemplateCache}
          onClose={closeTemplateModal}
          initialSearch={templateInitialSearch}
          postAixContext={
            selectedPostAix
              ? {
                  conversationId: selectedConversation.id,
                  actionType: selectedPostAix?.actionType ?? "",
                  sentMessage: selectedPostAix?.sentMessage ?? "",
                  // 2026-09-27: 直前の AIX のピッカー（テンプレ選択の記録 picker_mode と同じ値）を AI 最適化に渡す
                  pickerMode: lastPickerModeByConvRef.current.get(selectedConversation.id) ?? null,
                }
              : undefined
          }
          onOpenAixWithFocus={(fps, templateInfo) => {
            setPendingAixFocusPoints(fps);
            setPendingTemplateSource(templateInfo ?? null);
            setPendingTemplateStructure(templateInfo?.structure ?? null);
            setPendingTemplateSample(templateInfo?.sample ?? null);
            // 2通目設定をキャプチャ（AIX送信後に使用）
            pendingSecondMsgRef.current = templateInfo?.secondMsg ?? null;
            // 書類依頼テンプレは docs_request サブモードを自動セット
            if (templateInfo?.name?.includes("書類依頼")) {
              setAixInitAppSubMode("docs_request");
            } else {
              setAixInitAppSubMode(null);
            }
            closeTemplateModal();
            // テンプレのcategoryから優先でAIXアクションを決定（残留activeAixFlowの誤ルーティング防止）
            const categoryDerivedAction = templateInfo?.category ? TEMPLATE_CATEGORY_TO_ACTION[templateInfo.category] : undefined;
            // greeting_viewing はAixModal非対応（専用ピッカーで完結）のため除外
            const validActiveFlow = activeAixFlow && activeAixFlow !== "greeting_viewing" && Object.keys(AIX_ACTION_META).includes(activeAixFlow) ? activeAixFlow as AixActionType : undefined;
            const action: AixActionType = categoryDerivedAction ?? validActiveFlow ?? "property_recommendation";
            if (action === "estimate_sheet" || action === "property_check_result" || action === "property_send" || action === "meeting_place" || action === "condition_hearing") {
              openAixDirect(action, true); // skipAutoTemplate: ユーザーが明示選択したテンプレを上書きしない
            } else {
              openAixWithImagePicker(action);
            }
          }}
          onSelect={(text, imageFiles, label, category, secondMsg, templateId?: string, wasAdapted?: boolean, recommendedRank?: number | null) => {
            // テンプレート選択時はAI下書きをクリア（偽差分学習を防止）
            aiDraftRef.current = "";
            // G-10: 選択したテンプレートIDを記録（送信成功時に使用回数をインクリメント）
            selectedTemplateIdRef.current = templateId ?? "";
            // 🚫 AIXカテゴリのテンプレートは通常返信学習に含めない
            isAixTemplateDraftRef.current = !!(category?.includes("AIX"));
            // テンプレート内「アカウント名」→ preferredCustomerName に置換
            // 2026-10-09 竹内さん「ペットの部分だけペット飼育可能に統一」: テンプレートの「ペットの飼育も相談可能」「ペット（〇〇）飼育可」も入力欄に入れる時に揃える（pet-wording.ts・戻す NEXT_PUBLIC_PET_WORDING=off）
            const resolvedText = normalizePetWording(text.replace(/アカウント名((?:さん|様)?)/g, (_m: string, h: string) => (preferredCustomerName ? `${preferredCustomerName}${h}` : "")), { PET_WORDING: process.env.NEXT_PUBLIC_PET_WORDING }).text;
            setReplyDraft(resolvedText);
            // テンプレート選択ログ（phase=select）を記録。送信時に修正有無を追記
            // CRIT-01修正: 先に PENDING 状態をセットして race condition を防ぐ
            // (fetch の .then() より executeSend が先に動くと null のまま phase=sent が消滅する問題)
            // 2026-12-10 作業員D（竹内さん KB 1eba4f39・申込②のニュアンス）: 10/01 から【AIX】カテゴリの例のテンプレートは折りたたみ・✨の生成が主になったが、
            //   ✨の「この文を使う」は templateId を渡さない（TemplateModal の onSelect(…, undefined, true)）ので、この記録が 10/08 から実質止まり、
            //   テンプレート最適化の手本（template-optimize-examples-server）と週の学習に竹内さんの実送信が1件も届かなくなった。
            //   ✨で入れた【AIX】の文も template_id なし（＝✨の印）で記録する。template_id を見る集計は null を外す（記録だけ・判断と文は変えない）
            const aiGenPick = !templateId && !!category?.includes("AIX") && !!label?.startsWith("【AI生成】");
            if (templateId || aiGenPick) {
              // CHAIN-2: チェーンセッションを取得（AIX未経由の連続テンプレ送信もここで自動発行して束ねる）
              const chainSession = getOrCreateAixSession(selectedConversation.id);
              templateSelectionMetaRef.current = {
                logId: "PENDING",
                originalText: resolvedText,
                wasAdapted: wasAdapted ?? false,
                conversationStatus: selectedConversation.status ?? "unknown",
                convId: selectedConversation.id,
                templateId: templateId ?? "",
              };
              fetch("/api/learn-template-selection", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  phase: "select",
                  conversation_id: selectedConversation.id,
                  conversation_status: selectedConversation.status ?? "unknown",
                  template_id: templateId ?? null,
                  template_category: category ?? null,
                  recommended_rank: recommendedRank ?? null,
                  was_recommended: (recommendedRank ?? null) !== null,
                  was_adapted: wasAdapted ?? false,
                  original_text: resolvedText.slice(0, 2000),
                  adapted_text: (wasAdapted ?? false) ? resolvedText.slice(0, 2000) : null,
                  // B5バナー経由（AIXModal閉じた後）は postAixTemplateMap から actionType を補完
                  aix_action_type: activeAixFlow ?? selectedPostAix?.actionType ?? null,
                  // CHAIN-1: どのバナー/フローからテンプレモーダルを開いたか（AIXフロー中は aix_flow・単独オープンは direct）
                  open_context: templateOpenContext ?? (activeAixFlow ? "aix_flow" : "direct"),
                  // CHAIN-1: AIXピッカーのサブモード。AixModalクローズ後（post_aix）は直近AIX送信時の値で補完
                  picker_mode: aixInitCheckPattern ?? aixInitAppSubMode ?? aixInitSendMode ?? aixInitFollowupSubMode ?? aixInitialPickupType
                    ?? (templateOpenContext === "post_aix" ? (lastPickerModeByConvRef.current.get(selectedConversation.id) ?? null) : null),
                  // CHAIN-2: テンプレ連続送信チェーン（同一AIXセッション内の何番目か・直前に実送信したテンプレID）
                  aix_session_id: chainSession.sessionId,
                  sequence_no: chainSession.sentCount + 1,
                  prev_template_id: chainSession.lastSentTemplateId,
                  // HINT-1: brain の template_hint スナップショット。ドラフト復元後は DB 側 meta がワイプ済みのため
                  // 必ず suggestedAix state（復元先）を第一候補に読む
                  brain_template_hint: suggestedAix?.template_hint ?? selectedConversation.suggestedAixMeta?.template_hint ?? null,
                }),
              }).then((r) => r.json()).then((d: { ok: boolean; log_id?: string }) => {
                if (d.ok && d.log_id && templateSelectionMetaRef.current?.logId === "PENDING") {
                  templateSelectionMetaRef.current = { ...templateSelectionMetaRef.current, logId: d.log_id };
                }
              }).catch(() => {});
            } else {
              templateSelectionMetaRef.current = null;
            }
            if (imageFiles && imageFiles.length > 0) setSelectedImageFiles((prev) => [...prev, ...imageFiles]);
            // 2通目設定をキャプチャ（送信時に使用）
            pendingSecondMsgRef.current = secondMsg ?? null;
            // ①申込フォーマット選択 → ②を次に誘導
            if (label?.includes("①申込")) {
              setSuggestApplyStep2Map((prev) => ({ ...prev, [selectedConversation.id]: true }));
              setDismissedApplyStep2Ids((prev) => { const n = new Set(prev); n.delete(selectedConversation.id); return n; });
            }
            // 番号付きテンプレート（①②③...）→ 次の番号を誘導
            const NUM_NEXT: Record<string, string> = { "①": "②", "②": "③", "③": "④", "④": "⑤", "⑤": "⑥", "⑥": "⑦", "⑦": "⑧", "⑧": "⑨" };
            const numMatch = label?.match(/^([①②③④⑤⑥⑦⑧])/);
            if (numMatch && category && NUM_NEXT[numMatch[1]]) {
              const nextNum = NUM_NEXT[numMatch[1]];
              setSuggestNextTemplateMap((prev) => ({ ...prev, [selectedConversation.id]: { num: nextNum, category } }));
              setDismissedNextTemplateIds((prev) => { const n = new Set(prev); n.delete(selectedConversation.id); return n; });
            }
            closeTemplateModal();
          }}
          customerName={preferredCustomerName}
          conversationState={selectedConversation.status}
          recentMessages={(selectedConversation.messages || []).slice(-25).map((m: Message) => ({
            sender: m.sender, text: m.text || "", imageUrl: m.imageUrl || undefined, rawCreatedAt: m.rawCreatedAt, isAix: m.isAix || false,
          }))}
          // 2026-09-22 竹内「今日お客さんとやりとりしているのに AIX でお世話になっておりますが出る」: 旧は AIX の送信と画像を数えず、
          //   今日のやり取りが AIX だけだと「今日まだ送っていない」になっていた。AIX 本体・テンプレート生成と同じ関数で見る
          staffMessagedToday={sentByStaffToday((selectedConversation.messages || []).map((m: Message) => ({ sender: m.sender, rawCreatedAt: m.rawCreatedAt ?? null })))}
          pendingScheduledMessages={scheduledMsgsList.filter(m => m.text)}
          linkedCustomer={linkedCustomerMap[selectedConversation.id]}
          memo={memos[selectedConversation.id] || ""}
          initialCategory={
            // CHAIN-2: チェーン誘導経由は次テンプレのカテゴリで開く
            templateOpenContext === "chain_next" ? (templateCache.find((t) => t.id === chainNextTemplateMap[selectedConversation.id])?.category) :
            templateOpenContext === "next_numbered" ? (pendingNextTemplateInfo?.category) :
            templateOpenContext === "post_aix" ? (selectedPostAix?.category) :
            templateOpenContext === "viewing_follow" ? "内覧" :
            // 2026-09-14: 申込のテンプレート（①申込・②申込時フォーマット（続き））は「申込へ！【AIX】」にある（旧「申込・審査」カテゴリは存在しない＝空の一覧で開いていた）
            templateOpenContext === "apply_step1" || templateOpenContext === "apply_step2" ? "申込へ！【AIX】" :
            activeAixFlow ? AIX_ACTION_META[activeAixFlow]?.templateCategory :
            // AIX送信直後の手動テンプレートボタン押下 → 送信したAIXと同じカテゴリで開く
            // （バナー経由の post_aix と同じ体験を手動ボタンでも提供）
            selectedPostAix ? selectedPostAix?.category :
            // 2026-09-14 竹内「申込の AIX 押したあとは AIX テンプレートも申込へのところにする」:
            //   開き直し・別の端末から送った後でも、この会話で最後に送った AIX（DB・72時間以内）のカテゴリで開く。
            //   旧: 前回ほかの会話で見ていたカテゴリ（例: ヒアリング【AIX】）で開いていた
            templateCategoryForLatestAix(latestAixByConv[selectedConversation.id]) ??
            undefined
          }
          highlightKeyword={
            templateOpenContext === "next_numbered" ? (
              pendingNextTemplateInfo?.num === "追客初期費用" ? "初期費用" : pendingNextTemplateInfo?.num
            ) :
            templateOpenContext === "apply_step2" ? "②" :
            templateOpenContext === "apply_step1" ? "①申込" :
            suggest2ndHandMap[selectedConversation.id] ? "2番手" :
            // AIX物件オススメで退去予定が検知されていたら退去予定テンプレを優先ハイライト
            (activeAixFlow === "property_recommendation" && detectedVacatingDate) ? "退去予定" :
            (() => {
              // 会話パターンを自動検出してハイライトキーワードを決定
              const msgs = (selectedConversation.messages || []) as Message[];
              const customerText = msgs.filter((m) => m.sender === "customer").map((m) => m.text || "").join("");
              const rawStatus = selectedConversation.status ?? "hearing";
              const normStatus = STATUS_ALIAS[rawStatus] ?? rawStatus;
              // 条件ワードが来ていない（初回対応中）
              const condWords = ["万", "LDK", "1K", "2K", "1R", "エリア", "家賃", "間取り", "駅", "㎡", "築"];
              if (normStatus === "hearing" && !condWords.some((w) => customerText.includes(w))) return "条件送られていない";
              // 内覧後フォロー
              if (customerText.includes("内覧") || customerText.includes("見学") || customerText.includes("現地")) return "内覧後";
              // 申込意欲あり
              if (customerText.includes("申込") || customerText.includes("申し込") || customerText.includes("決め")) return "申込";
              return undefined;
            })()
          }
          highlightLabel={
            templateOpenContext === "post_aix" ? "💡 続きのテンプレート" :
            templateOpenContext === "next_numbered" ? `💡 次は${pendingNextTemplateInfo?.num ?? ""}` :
            templateOpenContext === "apply_step2" ? "💡 次のステップ" :
            templateOpenContext === "apply_step1" ? "💡 次のアクション" :
            suggest2ndHandMap[selectedConversation.id] ? "💡 2番手向け" :
            (activeAixFlow === "property_recommendation" && detectedVacatingDate) ? `💡 退去予定物件（${detectedVacatingDate}）` :
            (() => {
              const msgs = (selectedConversation.messages || []) as Message[];
              const customerText = msgs.filter((m) => m.sender === "customer").map((m) => m.text || "").join("");
              const rawStatus = selectedConversation.status ?? "hearing";
              const normStatus = STATUS_ALIAS[rawStatus] ?? rawStatus;
              const condWords = ["万", "LDK", "1K", "2K", "1R", "エリア", "家賃", "間取り", "駅", "㎡", "築"];
              if (normStatus === "hearing" && !condWords.some((w) => customerText.includes(w))) return "💡 条件未送信パターン";
              if (customerText.includes("内覧") || customerText.includes("見学") || customerText.includes("現地")) return "💡 内覧後パターン";
              if (customerText.includes("申込") || customerText.includes("申し込") || customerText.includes("決め")) return "💡 申込パターン";
              return undefined;
            })()
          }
          // 2026-10-08 一本化: 💡・推奨カテゴリ・色はブレインの判断の AIX から（brainTemplateSugg）。AIX なし＝出さない
          suggestedCategory={brainTemplateSugg.category}
          suggestedColor={brainTemplateSugg.color}
          suggestedLabel={brainTemplateSugg.label}
          conversationId={selectedConversation.id}
          // 「1件特にオススメ」訴求シナリオ判定用（比較選択型/代替新規提案型/初回提案型の分岐材料）
          pickupType={lastPickupTypeByConvRef.current.get(selectedConversation.id) ?? aixInitialPickupType ?? null}
          lastAixCheckPattern={lastCheckPatternByConvRef.current.get(selectedConversation.id) ?? null}
          priorityTemplateIds={(() => {
            // CHAIN-2: チェーン誘導バナー経由なら「次のテンプレ」を最優先で昇格
            const chainNext = chainNextTemplateMap[selectedConversation.id];
            // 2026-10-08 一本化: 推奨テンプレの順番もブレインの判断の AIX から（旧は suggest-next-action の答えの AIX の順番）
            const seq = brainTemplateSugg.priorityTemplateIds;
            if (templateOpenContext === "chain_next" && chainNext) {
              return [chainNext, ...(seq ?? []).filter((tid) => tid !== chainNext)];
            }
            // ブレインの AIX のシーケンス（1番目=この流れの定番、2番目以降=次に続けて送ることが多い）。AIX なし＝無し
            return seq?.length ? seq : undefined;
          })()}
        />
      )}

      {aixModalType && selectedConversation.id ? (
        <AixModal
          key={`${aixModalType}:${selectedConversation.id}`}
          actionType={aixModalType}
          conversationId={selectedConversation.id}
          customerName={preferredCustomerName}
          account={selectedConversation.account ?? currentAccount.id}
          lineUserId={selectedConversation.lineUserId}
          lastScheduledAt={scheduledMsgsList.at(-1)?.scheduled_at}
          conversationStatus={selectedConversation.status}
          onScheduled={refreshScheduledMsgs}
          onVacatingDetected={(date) => setDetectedVacatingDate(date)}
          initialImageFile={aixInitialFile ?? undefined}
          initialEstimateFile={aixInitialEstimateFile ?? undefined}
          linkedCustomer={(aixModalType === "property_recommendation" || aixModalType === "property_send") ? linkedCustomerMap[selectedConversation.id] : undefined}
          customerConditions={linkedCustomerMap[selectedConversation.id]?.conditions || memos[selectedConversation.id] || undefined}
          recentMessages={aixRecentMessages}
          lastMessageAt={(selectedConversation.messages || []).slice(-1)[0]?.rawCreatedAt}
          customerSummary={linkedCustomerMap[selectedConversation.id]?.ai_summary ?? null}
          initialFocusPoints={pendingAixFocusPoints.length > 0 ? pendingAixFocusPoints : undefined}
          initialTemplateStructure={pendingTemplateStructure ?? undefined}
          initialTemplateSample={pendingTemplateSample ?? undefined}
          initialSendMode={aixInitSendMode}
          initialSendImages={aixInitialSendImages.length > 0 ? aixInitialSendImages : undefined}
          initialPickupIds={aixModalType === "property_send" && aixInitialPickupIds.length > 0 && aixInitialPickupIds.length === aixInitialSendImages.length ? aixInitialPickupIds
            : aixModalType === "property_recommendation" && aixInitialPickupIds.length === 1 && aixInitialFile ? aixInitialPickupIds : undefined}
          initialViewingSpecificMode={aixInitViewingSpecific}
          initialViewingVacancy={aixInitViewingVacancy}
          initialViewingReschedule={aixInitViewingReschedule}
          initialIsNewArrival={aixInitialIsNewArrival}
          initialPickupType={aixInitialPickupType}
          initialEstimateMulti={aixInitEstimateMulti}
          initialAppSubMode={aixInitAppSubMode}
          autoConvMatch={aixInitAutoConvMatch}
          initialFollowupSubMode={aixInitFollowupSubMode ?? undefined}
          initialInputText={aixInitInputText || undefined}
          initialCheckPattern={aixInitCheckPattern ?? undefined}
          initialScreeningTopic={aixInitScreeningTopic ?? undefined}
          // 2026-10-01 竹内「AIX 開いたら…物件名等はセットされていて」: 売上サポで選んで渡した物件（同じ会話の時だけ）
          // 2026-10-13 当たり率の直し（区切り3・未桜 10/9・dd34f5b0 9/27）: 売上サポの handoff はその AIX（物件ピックアップ／オススメ）の1回分。
          //   旧は会話が同じなら別の AIX（物件確認した・待ち合わせ・見積書）にも handoff の物件名を先入れしていた → 送った本文と違う物件名が記録に残った。
          //   戻す: NEXT_PUBLIC_PICKUP_PREFILL_SAME_AIX=off
          prefillPropertyNames={pickupHandoffRef.current?.conv === selectedConversation.id
            && ((process.env.NEXT_PUBLIC_PICKUP_PREFILL_SAME_AIX ?? "").toLowerCase() === "off" || pickupHandoffRef.current?.aix === aixModalType)
            ? pickupHandoffRef.current?.handoffNames : undefined}
          // 2026-10-13 P1 0593a0aa（未桜）: ブレインの今の物件を物件名の候補の一番上に出す（下書き表示中は suggestedAixMeta が空で suggestedAix に退避されている）
          brainPropertyPick={brainPickFromMetas(
            selectedConversation.suggestedAixMeta as { current_property?: unknown; analyzed_msg_ts?: unknown } | null,
            suggestedAix as { current_property?: unknown; analyzed_msg_ts?: unknown } | null,
            // 2026-12-10 作業員D: last_brain_meta（返信を勧めた番も・NEXT_PUBLIC_AIX_TARGET_PROPERTY=on の時だけ読む）。新しい方を採る
            aixBrainMeta?.conv === selectedConversation.id ? aixBrainMeta.meta : null,
          )}
          viewingRecord={stateViewing?.conv === selectedConversation.id ? stateViewing.v : null}
          templateId={pendingTemplateSource?.id ?? undefined}
          onClose={() => {
            setAixModalType(null);
            setAixInitialFile(null);
            setAixInitialEstimateFile(null);
            setPendingAixFocusPoints([]);
            setPendingTemplateStructure(null);
            setPendingTemplateSample(null);
            setPendingTemplateSource(null);
            setDetectedVacatingDate(null);
            setAixInitViewingSpecific(false);
            setAixInitViewingVacancy(false);
            setAixInitViewingReschedule(false);
            setAixInitSendMode(null);
            setAixInitialSendImages([]);
            setAixInitialPickupIds([]);
            setAixInitEstimateMulti(false);
            setAixInitAppSubMode(null);
            setAixInitAutoConvMatch(false);
            setAixInitFollowupSubMode(null);
            setAixInitInputText("");
            setAixInitCheckPattern(null);
            setAixInitScreeningTopic(null);
            // 未使用の2通目設定をクリア（キャンセル時に手動送信で誤発火しないよう）
            pendingSecondMsgRef.current = null;
            setActiveAixFlow(null);
            // 2026-09-24 反証: 売上サポの handoff はモーダル1回分だけ（送らずに閉じた後の別の AIX 送信を結ばない）。
            //   送った時は onAfterSend が先に mark_sent を出してから onClose が来るので、ここで消してよい
            if (pickupHandoffRef.current?.done && aixModalType === pickupHandoffRef.current.aix) pickupHandoffRef.current = null;
          }}
          onOpenTemplateFiltered={(search) => {
            setTemplateInitialSearch(search);
            setShowTemplateModal(true);
          }}
          onSendImages={async (urls) => {
            const delivered = await sendImagesBatch(urls, true);
            // 2026-09-24: 売上サポから来た送信なら、実際に届いた画像の URL を貯める（mark_sent でピックアップの行と位置で対応させる）
            const h = pickupHandoffRef.current;
            if (h?.done && aixModalType === "property_send" && selectedConversation?.id === h.conv) h.sentImageUrls = [...(h.sentImageUrls ?? []), ...delivered];
            return delivered;
          }}
          onPropertySendFiles={(files) => {
            // 2026-09-24 反証: セットした画像（File）を外した・足した・並べ替えた時は、並び順で物件と結ぶ前提が崩れる
            //   2026-09-25: 物件オススメも送る直前の資料（1枚）を渡す（「変更」で別の物件に差し替えた時は印を付けない）
            const h = pickupHandoffRef.current;
            if (!h?.done || selectedConversation?.id !== h.conv || aixModalType !== h.aix) return;
            h.sentFiles = files;
          }}
          onSend={(text, imageUrl, isAix) => {
            lastAixLogTextRef.current = text || null;
            return sendMessageText(text, imageUrl, isAix);
          }}
          onSendCallButton={sendCallButton}
          onDelayedSend={handleDelayedSend}
          onAfterSend={(meta?: { suggestMgmtEquipment?: string[]; suggest2ndHand?: boolean; suggestViewingTemplate?: boolean; suggestViewing?: boolean; scheduled?: boolean; suggestInitialCostTemplate?: boolean; suggestAlternativeSend?: boolean; suggestPropertySend?: boolean; suggestApplicationPush?: boolean; suggestApplicationPushVacating?: boolean; checkPattern?: string; appSubMode?: string; sendMode?: string; wasEdited?: boolean; suggestTemplateCategory?: string; conversationMatch?: boolean; propertyNames?: string[]; propStatuses?: string[]; estimateSent?: boolean; propCostNotes?: string[]; sendKeyword?: string; meetingPropertyName?: string; meetingPropertyAddress?: string; meetingDate?: string; meetingTime?: string; guarantorProperties?: Array<{ name: string; company: string; type: string }>; parallelScreening?: boolean; pickerChoices?: Record<string, unknown>; prefill?: Record<string, unknown> | null; sentPropertyCount?: number; noSecondMessage?: boolean }) => {
            // 2026-09-24: 売上サポから来た AIX【物件ピックアップした】を送り終えたら、ピックアップの行に「送った」印を付ける（LINE には何も送らない）
            let _sentPickupNames: string[] | null = null;
            {
              const h = pickupHandoffRef.current;
              if (h && h.done && aixModalType === h.aix && !meta?.scheduled && selectedConversation?.id === h.conv) {
                pickupHandoffRef.current = null;
                // 画像を外した・足した・並べ替えた時は image_urls を渡さない → サーバーは sent_properties に書かず、
                //   画像の読み取り（recordSentImageProperty・経路 pickup）の記録に任せる。
                // 物件オススメは画像の URL を結ばない（送った印だけ・記録は画像の読み取り＝aix:property_recommendation に任せる）
                // 2026-09-25 E2E の反証: 送った印は「セットした画像が送る直前に残っていた行」だけ（旧は URL の ids 全部＝画像が取れなかった行・
                //   外した行・オススメで差し替えた物件にも付いていた）。1枚も残っていなければ印を付けない
                const plan = planPickupMarkSent({ aix: h.aix, handoffIds: h.handoffIds ?? [], handoffFiles: h.handoffFiles ?? [], sentFiles: h.sentFiles ?? null, sentImageUrls: h.sentImageUrls ?? [] });
                // 2026-09-27: 送った印を付けた行の物件名（台帳の物件送付の件数・名前）
                if (plan) _sentPickupNames = plan.itemIds.map((id) => h.handoffNames?.[(h.handoffIds ?? []).indexOf(id)] ?? "").filter(Boolean);
                if (plan) void fetch("/api/property-pickups/send", {
                  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.NEXT_PUBLIC_INTERNAL_API_SECRET ?? ""}` },
                  // image_urls: 届いた画像（送った順）。数がピックアップと合う時だけ sent_properties の行と結ぶ（合わなければサーバーが書かない）
                  // 2026-10-01: 画像は画面の並び（👑 が先頭）で送る。記録（pickup-sent-plan）は rank 順の行と位置で結ぶので、URL を rank 順に並べ直して渡す（並べ直せなければ渡さない＝結ばない）
                  body: JSON.stringify({ batch_id: h.batch, item_ids: plan.itemIds, action: "mark_sent", sent_by: "aix", image_urls: plan.imageUrls.length ? imageUrlsInRankOrder((h.handoffIds ?? []).map((id, i) => ({ id, rank: h.handoffRanks?.[i] })), plan.imageUrls) : [], conversation_id: h.conv }),
                }).catch(() => {});
              }
            }
            // 2通目自動送信スケジュール（AIXフロー用・予約送信は対象外）
            if (pendingSecondMsgRef.current) {
              const config = pendingSecondMsgRef.current;
              pendingSecondMsgRef.current = null; // 常に消費してクリア（予約送信・キャンセルいずれの経路でも残留しない）
              if (!meta?.scheduled) {
                const customerName = preferredCustomerName;
                const secondText = config.type === "内覧誘導"
                  // 2026-10-20 確かめる人: 名前が無い時の崩れ（「さんお気に召されましたら」）を防ぐ（sanOf）
                  ? `${sanOf(customerName)}ご都合よろしいお日にちにご案内させて頂きます😊！！`
                  : `${sanOf(customerName)}お気に召されましたらお申込みしお部屋抑えさせて頂きます！！\nお手隙の際にご査収ください😌！！`;
                // G-08: 2通目学習用にこの時点の顧客メッセージ・状態をキャプチャ
                const secondLearnMsg = [...selectedConversation.messages]
                  .reverse()
                  .find((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
                  ?.text ?? "";
                const secondLearnState = selectedConversation.status;
                if (secondMsgTimerRef.current) clearTimeout(secondMsgTimerRef.current);
                secondMsgTimerRef.current = setTimeout(() => {
                  secondMsgTimerRef.current = null;
                  sendMessageText(secondText, undefined, undefined, { customerMessage: secondLearnMsg, conversationState: secondLearnState });
                }, config.delay * 1000);
              }
            }
            // AIX送信をパターン学習データとして記録（半自動化ループ）
            if (aixModalType) {
              const _ns = STATUS_ALIAS[selectedConversation.status] ?? selectedConversation.status;
              // お客さんの直前メッセージ本文をキーワード抽出用に渡す
              const _lastCustomerMsg = [...selectedConversation.messages]
                .reverse()
                .find((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
                ?.text ?? "";
              const _prevAix = lastAixByConvRef.current.get(selectedConversation.id) ?? null;
              // LX-4: 直前のAI予測と実際に送信したAIXを突合して source を4値化
              const _predictedAction = nextActionMap[selectedConversation.id]?.action ?? null;
              // 中5: 提案経路（suggest-next-action の source）。予測があった場合のみ意味を持つ
              const _suggSource = _predictedAction ? (nextActionMap[selectedConversation.id]?.source ?? null) : null;
              const _learnSource = _predictedAction
                ? (_predictedAction === aixModalType ? "prediction_match" : "prediction_mismatch")
                : "manual";
              fetch("/api/learn-action-patterns", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                // PA-1: conversation_id を渡す → ref が空（リロード後）でもサーバー側で aix_usage_logs から前アクションを復元
                body: JSON.stringify({ action: "log", conversation_status: _ns, action_type: aixModalType, customer_msg_summary: summarizeForLearning(_lastCustomerMsg), previous_action_type: _prevAix, source: _learnSource, predicted_action: _predictedAction, suggestion_source: _suggSource, conversation_id: selectedConversation.id }),
              }).catch(() => {});
              lastAixByConvRef.current.set(selectedConversation.id, aixModalType);
              // テンプレート一覧の初期カテゴリ用（送った AIX を正にする・予約送信はまだ送っていないので除く）
              if (!meta?.scheduled) {
                const _latestCid = selectedConversation.id;
                setLatestAixByConv((prev) => ({ ...prev, [_latestCid]: { aixType: aixModalType, checkPattern: meta?.checkPattern ?? null, at: new Date().toISOString(), noSecond: !!meta?.noSecondMessage } }));
              }
              // 物件ピックアップ or 物件オススメ送信 → 「物件送った」を自動記録
              if ((aixModalType === "property_send" || aixModalType === "property_recommendation") && !meta?.scheduled) {
                const _linkedPcId = linkedCustomerMap[selectedConversation.id]?.id;
                if (_linkedPcId) {
                  const _now = new Date().toISOString();
                  fetch("/api/property-customers", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id: _linkedPcId, last_property_sent_at: _now }),
                  }).catch(() => {});
                  setLinkedCustomerMap((prev) => ({
                    ...prev,
                    [selectedConversation.id]: { ...prev[selectedConversation.id], lastPropertySentAt: _now },
                  }));
                }
              }
              // 物件確認結果の空室有無を保持（suggestViewing=空室あり / suggest2ndHand=空室ありだが申込あり）
              if (aixModalType === "property_check_result") {
                propertyAvailableByConvRef.current.set(selectedConversation.id, Boolean(meta?.suggestViewing || meta?.suggest2ndHand));
                // 訴求シナリオ判定用: 確認結果の生値（unavailable=募集なし等）を会話単位で保持。
                // 「募集なし→代替1件提案」の文脈を aix-template-generate に渡すためのソース
                if (meta?.checkPattern) lastCheckPatternByConvRef.current.set(selectedConversation.id, meta.checkPattern);
                // 新しい確認をした時点で前回フローのピックアップ種別は古い文脈になるためクリア
                lastPickupTypeByConvRef.current.delete(selectedConversation.id);
              }
              // AIXフロー使用ログ記録（テンプレート名・カテゴリ含む）
              // P4: LINE message id・送信時刻をワンショット消費（予約送信時は未送信なので使わない）
              const _lineSend = meta?.scheduled ? null : lastLineSendRef.current;
              lastLineSendRef.current = null;
              // CHAIN-1: このAIX送信のピッカーサブモードを保持（post_aixテンプレ選択時の picker_mode 補完用）
              lastPickerModeByConvRef.current.set(selectedConversation.id, meta?.checkPattern ?? meta?.appSubMode ?? meta?.sendMode ?? null);
              fetch("/api/log-aix-usage", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  conversation_id: selectedConversation.id,
                  aix_type: aixModalType,
                  template_id: pendingTemplateSource?.id ?? null,
                  template_name: pendingTemplateSource?.name ?? null,
                  template_category: pendingTemplateSource?.category ?? null,
                  conversation_status: _ns,
                  // 2026-09-27: suggested_action（ブレインの予想）は log-aix-usage が brain_decision_logs から決める。
                  //   旧はここで suggest-next-action の予想（_predictedAction）を送っていて、ブレインの判断と同じ値は 94件中1件だった
                  //   （P8 の予想は learn-action-patterns の predicted_action に残る）
                  line_message_id: _lineSend?.messageId ?? null,
                  sent_at: _lineSend?.sentAt ?? null,
                  // 予約送信（まだ送っていない）: 約束のカレンダーを予約時点で閉じない（実送信で同期）
                  scheduled: meta?.scheduled === true,
                  // PA-1: aix_usage_logs にも前アクションを記録（未指定時はサーバー側でDB復元）
                  previous_action_type: _prevAix,
                  // SUB-1: ピッカー選択のサブパターン記録（成果集計・学習精度向上）
                  check_pattern: meta?.checkPattern ?? null,
                  app_sub_mode: meta?.appSubMode ?? null,
                  send_mode: meta?.sendMode ?? null,
                  generated_text: lastAixLogTextRef.current,
                  // 断線④: AixModalで計算したwasEditedをそのまま渡す
                  was_edited: meta?.wasEdited ?? null,
                  // 「会話を合わせる」生成だったか（analyze-aix-adapt cron の学習対象抽出用）
                  conversation_match: meta?.conversationMatch ?? null,
                  // M1: 物件確認結果の永続化（どの物件がどういう状態だったか）。
                  // brain-core が【物件別空き状況（確定事実）】としてプロンプトへ注入する
                  property_names: meta?.propertyNames ?? null,
                  prop_statuses: meta?.propStatuses ?? null,
                  // M2: 御見積書の同封有無とOCRで読み取った費用情報。
                  // generate-reply の estimatePromised 判定 / brain-core の費用情報注入に使う
                  estimate_sent: meta?.estimateSent ?? null,
                  prop_cost_notes: meta?.propCostNotes ?? null,
                  // 改善3-c: スタッフ入力キーワード（続き文生成の ragQuery 強化に使う）
                  send_keyword: meta?.sendKeyword ?? null,
                  // M3: 待ち合わせ場所（viewing_history に保存してbrainが把握するための橋渡し）
                  meeting_property_name: meta?.meetingPropertyName ?? null,
                  meeting_property_address: meta?.meetingPropertyAddress ?? null,
                  // 2026-09-14: 待ち合わせの日付・時刻（送信時の記録 sent_facts と内覧の記録 viewing_history を作る）
                  meeting_date: meta?.meetingDate ?? null,
                  meeting_time: meta?.meetingTime ?? null,
                  // 2026-09-15 竹内（YUYA 事例）: 保証会社について の物件×保証会社×種類・並行審査ON（sent_facts の台帳でブレインが読む）
                  guarantor_properties: meta?.guarantorProperties ?? null,
                  parallel_screening: meta?.parallelScreening ?? null,
                  // 2026-09-27 竹内「ピッカー選択した部分の記録はない状態なのか／無ければそこも作っておく」: 画面で選んだピッカー・入力値
                  //   （check_pattern / app_sub_mode / send_mode 以外）。整えるのはサーバー（app/lib/aix-pickers.ts sanitizePickerChoices）。
                  //   誰に確認したか（管理会社／代表／オーナー／近隣月極）はこの画面の ref にしか無いのでここで足す
                  picker_choices: { ...(meta?.pickerChoices ?? {}), check_who: propertyCheckSubTypeRef.current },
                  // 2026-10-01 竹内「AIX 開いたら確認した要件以外は全てセット」: 自動で入れた欄と、そのまま使ったか（app/lib/aix-prefill.ts・整えるのはサーバー）
                  prefill: meta?.prefill ?? null,
                  // 2026-09-27: 物件ピックアップ・物件オススメで送った物件の数と名前（台帳の物件送付。旧は1通＝1件で10件送っても +1）
                  properties_sent_count: meta?.scheduled ? null : (meta?.sentPropertyCount ?? null),
                  properties_sent_names: _sentPickupNames && _sentPickupNames.length ? _sentPickupNames : null,
                }),
              }).catch(() => {});
              lastAixLogTextRef.current = null;
              // 2026-09-15 竹内（隼斗事例）: 待ち合わせを送ったら内覧の予定を作り、予定を入れる画面を開いて内覧方法を入れてもらう
              if (aixModalType === "meeting_place" && !meta?.scheduled && meta?.meetingDate) {
                void openViewingCalendarAfterMeeting({
                  convId: selectedConversation.id,
                  customerName: selectedConversation.customerName || preferredCustomerName || "",
                  meetingDate: meta.meetingDate,
                  meetingTime: meta.meetingTime,
                  propertyName: meta.meetingPropertyName,
                  address: meta.meetingPropertyAddress,
                });
              }
              // P1: AIX経由テンプレの使用回数をインクリメント（fire-and-forget）
              // ※通常テンプレ送信のselectedTemplateIdRef経路とは独立（AIX動線ではrefを使わないため二重加算なし）
              if (pendingTemplateSource?.id) {
                fetch("/api/templates/increment-use", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  // 2026-09-27: テスト用の会話（YUMA）は使用回数に数えない（サーバーで外す）
                  body: JSON.stringify({ templateId: pendingTemplateSource.id, conversationId: selectedConversation.id }),
                }).catch(() => {});
              }
              setPendingTemplateSource(null);
              // G-14: 提案と異なるAIXを送った場合はバイパスとしてログ記録（一致時はprediction_matchで記録済み）
              // 高1: APIが期待する snake_case + action:"log" 形式で送る（旧camelCase形式は unknown action で全件破棄されていた）
              if (_predictedAction && _predictedAction !== aixModalType) {
                fetch("/api/learn-action-patterns", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    action: "log",
                    conversation_status: _ns,
                    action_type: _predictedAction,
                    source: "suggestion_bypassed",
                    suggestion_source: _suggSource,
                    customer_msg_summary: summarizeForLearning(_lastCustomerMsg),
                    predicted_action: _predictedAction,
                    previous_action_type: _prevAix,
                    conversation_id: selectedConversation.id,
                  }),
                }).catch(() => {});
              }
              // AI提案バナーを消してチェーンルール再フェッチ（S-1修正: 送信直後に発火）
              setNextActionMap((prev) => { const n = { ...prev }; delete n[selectedConversation.id]; return n; });
              nextActionFetchingRef.current.delete(selectedConversation.id);
              // 物件あった → 即座に「内覧へ！」を次のAIX提案としてセット（再フェッチで上書きしない）
              if (meta?.suggestApplicationPushVacating) {
                // 退去予定（空室あり・申込あり）→ 内覧より先に申込で抑える提案
                setNextActionMap((prev) => ({ ...prev, [selectedConversation.id]: { action: "application_push", reason: "退去予定物件：申込で先に抑えることをご提案", source: "trigger_rule" } }));
              } else if (meta?.suggestMgmtEquipment && meta.suggestMgmtEquipment.length) {
                // 2026-12-08 作業員L2（竹内さんの答え① 12/08 夜）: 物件について→設備について で「資料に無い」を選んだ物件は文に入れず、
                //   管理会社に確かめて AIX【確認した→管理会社に確認した→設備について】（mgmt_equipment）で送る → 次の一手のバナーにセット
                setNextActionMap((prev) => ({ ...prev, [selectedConversation.id]: { action: "property_check_result", reason: `資料に設備の記載が無い物件（${meta.suggestMgmtEquipment!.join("・")}）は、管理会社に確かめて 確認した→設備について で送ってください`, source: "trigger_rule", params: { check_pattern: "mgmt_equipment" } } }));
              } else if (meta?.suggestViewing) {
                setNextActionMap((prev) => ({ ...prev, [selectedConversation.id]: { action: "viewing_invite", reason: "物件が空室でした", source: "trigger_rule" } }));
              } else if (meta?.suggestAlternativeSend) {
                // 物件なかった → 代替物件送りへ誘導（property_send ピッカーを自動表示）
                setActiveAixFlow("property_send");
                setShowPropertySendPicker(true);
              } else if (meta?.suggestPropertySend) {
                // condition_hearing 完了後 → 物件ピックアップAIXバナーを表示
                setSuggestPropertySendMap((prev) => ({ ...prev, [selectedConversation.id]: true }));
                setDismissedPropertySendIds((prev) => { const n = new Set(prev); n.delete(selectedConversation.id); return n; });
              } else if (meta?.suggestApplicationPush) {
                // estimate_sheet 送信直後は「顧客の反応待ち」。2026-09-12 竹内「見積書を送った後は申込へではない」:
                // 旧: 申込へ！バナーを固定で表示 → 実データでは見積書の次に申込へを押したのは 185件中18件（10%）で、
                //   スタッフの返信は「お気に召されたお部屋ご都合よろしいお日にちにご案内させて頂きます」等の内覧のご案内が中心。
                //   次の一手はお客様の反応を見てブレインが判断する（バナーも出さない・次アクションの再フェッチもしない）
              } else if (aixModalType !== "property_recommendation" && aixModalType !== "property_send") {
                // 診断修正(内覧バナー誤表示): 物件オススメ/ピックアップ送信直後は「顧客の反応待ち」。
                // 次アクションを再フェッチすると viewing_invite 等の先走り提案が再表示されるため抑制する
                // （顧客が返信すれば webhook 経由の再分析で正当な次アクションが提案される）
                void fetchNextAction(selectedConversation.id, { lastSender: "staff" });
              }
              // 診断修正(問題2): AIX 申込①フォーマット送信完了 → ②（続き）誘導バナーを発火。
              // 従来はテンプレラベル「①申込」検知（テンプレモーダル経由）のみで、
              // AixModal(format)経由では②誘導が発火しなかったため、②チェーンをここでも維持する。
              // 予約送信時は①がまだ未送信のため発火しない（②が①より先に送られるのを防ぐ）
              // 2026-10-28 竹内さん #13（勇気 10/27）: AIX【申込へ】で申込書・申込確定・書類依頼を送ったら status を申込・審査中に（予約送信は送った時ではないので上げない）
              //   NEXT_PUBLIC_AIX_APPLY_STATUS=on の時だけ（既定 off）。申込誘導（後押し）は上げない・申込より前の段の時だけ（apply-status-aix.ts）
              if (aixApplyStatusOn(process.env.NEXT_PUBLIC_AIX_APPLY_STATUS) && aixModalType === "application_push" && !meta?.scheduled && shouldPromoteOnApplyAix(meta?.appSubMode, selectedConversation.status)) {
                void updateConversationStatus("applying", "aix_apply");
              }
              if (aixModalType === "application_push" && meta?.appSubMode === "format" && !meta?.scheduled) {
                setSuggestApplyStep2Map((prev) => ({ ...prev, [selectedConversation.id]: true }));
                setDismissedApplyStep2Ids((prev) => { const n = new Set(prev); n.delete(selectedConversation.id); return n; });
              }
              // B5: AIX送信完了 → 同カテゴリのテンプレートを続けて送るバナーをセット（予約送信も含む）
              // ※専用チェーンバナー（P0/P3/P4/P5.5/P7）がある場合はそちらが優先表示される（バナー優先度P7.5）
              const _b5Meta = AIX_ACTION_META[aixModalType];
              // API主導のカテゴリ（/api/aix/action の suggest_template_category）を優先し、無ければ AIX_ACTION_META にフォールバック
              const _b5BaseCategory = meta?.suggestTemplateCategory ?? _b5Meta?.templateCategory;
              // 2026-10-01 竹内「(iii)『2通目を送らない』と決めた時だけ、1通目に締めを付ける」: 物件オススメをその切り替えで送った時は
              //   「物件オススメ【AIX】の続きを送る」のバナーを出さない（前の AIX のバナーが残っていれば消す）。テンプレートの画面は元々自動では開かない
              if (meta?.noSecondMessage) {
                const _nsConvId = selectedConversation.id;
                setPostAixTemplateMap((prev) => { if (!prev[_nsConvId]) return prev; const n = { ...prev }; delete n[_nsConvId]; return n; });
              } else if (_b5BaseCategory) {
                const _b5ConvId = selectedConversation.id;
                let _b5Category = _b5BaseCategory;
                if (aixModalType === "property_check_result") {
                  if (propertyCheckSubTypeRef.current === "mgmt") _b5Category = "管理会社に確認した【AIX】";
                  else if (propertyCheckSubTypeRef.current === "daihyo") _b5Category = "代表に確認した【AIX】";
                  else if (propertyCheckSubTypeRef.current === "owner") _b5Category = "オーナーに確認した【AIX】";
                  else if (propertyCheckSubTypeRef.current === "nearby_parking") _b5Category = "近隣の月極駐車場を確認した【AIX】";
                }
                setPostAixTemplateMap((prev) => ({ ...prev, [_b5ConvId]: { category: _b5Category, color: _b5Meta?.color ?? "#607D8B", actionType: aixModalType, sentMessage: lastAixSentTextRef.current.get(_b5ConvId) ?? "" } }));
                setDismissedPostAixTemplateIds((prev) => { const n = new Set(prev); n.delete(_b5ConvId); return n; });
                // 前の AIX の「AIX テンプレートを入れました」を残さない（新しい AIX の続きの番）
                setPostAixGen((prev) => { if (!prev[_b5ConvId]) return prev; const n = { ...prev }; delete n[_b5ConvId]; return n; });
              }
            }
            // AIXボタンからLINE送信 → その AIX に対応する未完了タスクだけを完了（対応表は aix-task-link.ts）
            // 2026-09-12 竹内: 旧は種類を問わず全部完了にしており、「内覧へ！」だけで「✅【物件出し 完了】」が流れていた
            {
              const _cid = selectedConversation.id;
              const _doneTypes = taskTypesCompletedByAix(aixModalType);
              const _tasks = (activeTasks[_cid] ?? []).filter((t) => _doneTypes.includes(t.task_type));
              for (const _t of _tasks) {
                fetch("/api/line-tasks/complete", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
                  // 2026-11-15 作業員H（案A・907c74b4）: AIX で選んだ確認の型も渡す（結果を付けるかはサーバーの TASK_RESULT_FROM_AIX・見た目は変わらない）
                  body: JSON.stringify({ id: _t.id, source: "aix", aix_type: aixModalType, check_pattern: meta?.checkPattern ?? null, prop_statuses: meta?.propStatuses ?? null, property_names: meta?.propertyNames ?? null, text: lastAixLogTextRef.current ?? null }),
                }).catch(() => {});
              }
              if (_tasks.length > 0) {
                const _doneIds = new Set(_tasks.map((t) => t.id));
                setActiveTasks((prev) => {
                  const rest = (prev[_cid] ?? []).filter((t) => !_doneIds.has(t.id));
                  const next = { ...prev };
                  if (rest.length > 0) next[_cid] = rest; else delete next[_cid];
                  return next;
                });
              }
            }
            (
            aixModalType === "property_check_result"
              ? (meta: { suggest2ndHand?: boolean; suggestViewingTemplate?: boolean; suggestViewing?: boolean; scheduled?: boolean; suggestAlternativeSend?: boolean } | undefined) => {
                  // タスク完了POSTは上の共通ブロック（全未完了タスク完了）で実施済み（二重POST防止）
                  if (meta?.suggest2ndHand) {
                    setSuggest2ndHandMap((prev) => ({ ...prev, [selectedConversation.id]: true }));
                  }
                  // availability_check → proposing に昇格（確認結果を送った = 物件提案フェーズへ）
                  if (selectedConversation.status === "availability_check") {
                    const _convId = selectedConversation.id;
                    void supabase.from("conversations").update({ status: "proposing" }).eq("id", _convId).eq("status", "availability_check").then(() => {
                      setConversations((prev) => prev.map((c) => c.id === _convId && c.status === "availability_check" ? { ...c, status: "proposing" } : c));
                    }, () => {});
                  }
                }
              : aixModalType === "property_send"
              ? (meta: { suggest2ndHand?: boolean; suggestViewingTemplate?: boolean; scheduled?: boolean } | undefined) => {
                  const convId = selectedConversation.id;
                  const customerName = selectedConversation.customerName;
                  // 物件ピックアップしたバナーを消去（dismissed も解除して次回のために備える）
                  setSuggestPropertySendMap((prev) => { const n = { ...prev }; delete n[convId]; return n; });
                  setDismissedPropertySendIds((prev) => { const n = new Set(prev); n.delete(convId); return n; });
                  if (!meta?.scheduled) {
                    // 物件オススメ誘導バナーを表示（即時送信時のみ）
                    setSuggestPropertyRecommendMap((prev) => ({ ...prev, [convId]: true }));
                    setDismissedPropertyRecommendIds((prev) => { const n = new Set(prev); n.delete(convId); return n; });
                  }
                  // property_sendタスクの完了POSTは上の共通ブロックで実施済み（二重POST防止）
                  // 物件確認タスクは作らない（2026-09-12 竹内「物件確認したもお客さんから物件確認の依頼があった場合となる」）。
                  //   旧: こちらが物件を送った直後に「次の工程」として自動作成 → お客様の依頼が無いのに「物件確認した」誘導が出ていた
                  // 紐付き顧客を「物件送った」状態に更新（即時・予約送信ともに実行）
                  // customers/page.tsx の「物件送った」(markSent) と同一経路。
                  // PATCH /api/property-customers に last_property_sent_at のみ送り、
                  // API側の自動ステータス昇格ロジック（new_inquiry→hot→property_search・
                  // property_send_count 管理）に委ねる。status はハードコードしない。
                  const pcId = selectedConversation.propertyCustomerId;
                  if (pcId) {
                    const sentAt = new Date().toISOString();
                    fetch("/api/property-customers", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ id: pcId, last_property_sent_at: sentAt }),
                    }).then(async (r) => {
                      if (!r.ok) return;
                      const updated = await r.json() as { status?: string; last_property_sent_at?: string | null };
                      setLinkedCustomerMap((prev) => {
                        const cur = prev[convId];
                        if (!cur) return prev;
                        return { ...prev, [convId]: { ...cur, propertyStatus: updated.status ?? cur.propertyStatus, lastPropertySentAt: updated.last_property_sent_at ?? sentAt } };
                      });
                    }).catch(() => {});
                  }
                }
              : aixModalType === "property_recommendation"
              ? (meta?: { suggestInitialCostTemplate?: boolean; scheduled?: boolean }) => {
                  const convId = selectedConversation.id;
                  const customerName = selectedConversation.customerName;
                  // 初期費用強調で送信 → 追客テンプレートバナーをセット
                  if (meta?.suggestInitialCostTemplate) {
                    setSuggestNextTemplateMap(prev => ({ ...prev, [convId]: { num: "追客初期費用", category: "追客" } }));
                    setDismissedNextTemplateIds(prev => { const n = new Set(prev); n.delete(convId); return n; });
                  }
                  // 物件ピックアップしたバナーを消去（property_send タスク完了 + ローカル state 即時クリア）
                  setSuggestPropertySendMap((prev) => { const n = { ...prev }; delete n[convId]; return n; });
                  setDismissedPropertySendIds((prev) => { const n = new Set(prev); n.delete(convId); return n; });
                  // 物件オススメを送信完了 → P4「物件オススメ」誘導バナーも消去
                  // （property_send完了時にセットされたまま残り、送信済みなのに再誘導される問題の修正）
                  setSuggestPropertyRecommendMap((prev) => { if (!prev[convId]) return prev; const n = { ...prev }; delete n[convId]; return n; });
                  // P4.5: 物件オススメ送信後 → 「AIX 物件オススメ」を続けて使うよう促すバナーをセット
                  setSuggestPropertyRecommendFollowupMap((prev) => ({ ...prev, [convId]: true }));
                  // 紐付き顧客を「物件送った」状態に更新（即時・予約送信ともに実行）
                  // customers/page.tsx の「物件送った」(markSent) と同一経路。
                  // property_recommendation は従来 property_customers を一切更新せず、
                  // 物件オススメ送信後も customers 画面で未送信のままだったため、
                  // property_send と同じく last_property_sent_at のみ PATCH して API の
                  // 自動ステータスロジックに委ねる。
                  const pcId2 = selectedConversation.propertyCustomerId;
                  if (pcId2) {
                    const sentAt = new Date().toISOString();
                    fetch("/api/property-customers", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ id: pcId2, last_property_sent_at: sentAt }),
                    }).then(async (r) => {
                      if (!r.ok) return;
                      const updated = await r.json() as { status?: string; last_property_sent_at?: string | null };
                      setLinkedCustomerMap((prev) => {
                        const cur = prev[convId];
                        if (!cur) return prev;
                        return { ...prev, [convId]: { ...cur, propertyStatus: updated.status ?? cur.propertyStatus, lastPropertySentAt: updated.last_property_sent_at ?? sentAt } };
                      });
                    }).catch(() => {});
                  }
                  // property_sendタスクの完了POST・ローカル除去は上の共通ブロックで実施済み（二重POST防止）
                  // 物件確認タスクは作らない（2026-09-12 竹内: 物件確認はお客様から依頼があった時だけ。物件オススメ送信は依頼ではない）
                }
              // estimate_sheet のタスク完了POSTは上の共通ブロックで実施済み（二重POST防止のため個別処理なし）
              : aixModalType === "viewing_invite"
              ? (meta: { suggest2ndHand?: boolean; suggestViewingTemplate?: boolean; scheduled?: boolean; viewingCandidateText?: string } | undefined) => {
                  if (meta?.suggestViewingTemplate) {
                    const convId = selectedConversation.id;
                    setSuggestViewingTemplateMap((prev) => ({ ...prev, [convId]: true }));
                    setDismissedViewingTemplateIds((prev) => { const n = new Set(prev); n.delete(convId); return n; });
                  }
                  // 2026-09-16 竹内（カイナ事例）: 送った候補日時をカレンダーに「時間確保」で入れる
                  if (meta?.viewingCandidateText) {
                    void createViewingHoldsFromSentText({
                      convId: selectedConversation.id,
                      customerName: selectedConversation.customerName || preferredCustomerName || "",
                      sentText: meta.viewingCandidateText,
                    });
                  }
                }
              : undefined
            )?.(meta);
          }}
        />
      ) : null}

      {showAnnouncementList && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
          onClick={(e) => { if (e.target === e.currentTarget) setShowAnnouncementList(false); }}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl">
            <div
              className="flex items-center justify-between rounded-t-3xl px-5 py-4"
              style={{ background: "linear-gradient(135deg, #f0a500, #f5c842)" }}
            >
              <div className="flex items-center gap-2 text-[17px] font-bold text-white">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
                </svg>
                アナウンス
              </div>
              <button
                onClick={() => setShowAnnouncementList(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-white"
              >✕</button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-4 flex flex-col gap-3">
              {announcements.map((ann) => (
                <div key={ann.id} className="flex items-start gap-3 rounded-2xl border border-[#e9edef] bg-[#fffbe6] px-4 py-3">
                  <span className="shrink-0 text-base">📌</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] text-[#111b21] whitespace-pre-wrap break-words">
                      {ann.text !== "[画像]" ? ann.text : "📎 画像"}
                    </div>
                    <div className="mt-1 text-[10px] text-[#8696a0]">{ann.time}</div>
                  </div>
                  <button
                    onClick={() => setAnnouncements(prev => prev.filter(a => a.id !== ann.id))}
                    className="shrink-0 text-[#aaa] text-xs"
                  >✕</button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* AIXパネル — アツい・次AIXで送るリスト */}
      {showAixHotPanel && (() => {
        const now = Date.now();
        const ms14d = 14 * 86400_000;
        const ACCT: Record<string, string> = { sumora: "スモラ", ieyasu: "イエヤス", giga: "ギガ", hasu: "ハス" };
        const hotList = conversations.filter((c) => c.isHot && !c.isPostApply && now - new Date(c.updatedAt ?? "").getTime() <= ms14d);
        const aixTargetList = conversations.filter(isAixBadge);
        const renderRow = (c: Conversation, onClose: () => void) => (
          <div
            key={c.id}
            className="flex items-center gap-3 px-5 py-3 border-b border-[#f0f2f5] last:border-b-0 active:bg-[#f5f6f6] cursor-pointer"
            onClick={() => { openConversation(c.id); onClose(); }}
          >
            <div className="w-9 h-9 rounded-full flex items-center justify-center text-white text-[13px] font-black shrink-0 overflow-hidden" style={{ background: "linear-gradient(135deg,#1565C0,#2196F3)" }}>
              {c.profileImageUrl
                ? <img src={c.profileImageUrl} alt="" className="w-full h-full object-cover" />
                : (c.customerName?.trim()?.charAt(0) ?? "?")}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0 mb-0.5">
                <span className="text-[13px] font-bold text-[#111b21] truncate">{c.customerName}</span>
                {c.account && <span className="text-[9px] font-bold text-[#8696a0] shrink-0">{ACCT[c.account] ?? c.account}</span>}
                {c.suggestedNextAix && <span className="rounded-full bg-[#1565C0] px-1.5 py-0.5 text-[9px] font-bold text-white shrink-0 truncate max-w-[80px]">{c.suggestedNextAix}</span>}
              </div>
              <div className="text-[11px] text-[#8696a0] truncate">{c.lastMessage ?? ""}</div>
            </div>
          </div>
        );
        const Section = ({ title, badge, color, items, onClose }: { title: string; badge: number; color: string; items: Conversation[]; onClose: () => void }) => (
          <div className="border-b border-[#f0f2f5] last:border-b-0">
            <div className="flex items-center gap-2 px-5 py-3 bg-[#f8f9fa] sticky top-0">
              <span className="text-[13px] font-black text-[#111b21]">{title}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold text-white ${color}`}>{badge}</span>
            </div>
            {items.length === 0
              ? <div className="px-5 py-4 text-[12px] text-[#8696a0]">該当なし</div>
              : items.map((c) => renderRow(c, onClose))}
          </div>
        );
        return (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={(e) => { if (e.target === e.currentTarget) setShowAixHotPanel(false); }}>
            <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl flex flex-col overflow-hidden" style={{ maxHeight: "75svh" }}>
              <div className="flex items-center justify-between px-5 py-4 flex-shrink-0" style={{ background: "linear-gradient(135deg,#0d1b3e 0%,#1565C0 100%)" }}>
                <span className="text-base font-black text-white tracking-tight">AIX</span>
                <button onClick={() => setShowAixHotPanel(false)} className="text-white/70 text-xl leading-none active:opacity-60">✕</button>
              </div>
              <div className="overflow-y-auto flex-1 pb-6">
                <Section title="🔥 アツい" badge={hotList.length} color="bg-orange-400" items={hotList} onClose={() => setShowAixHotPanel(false)} />
                <Section title="🎯 次AIXで送る" badge={aixTargetList.length} color="bg-[#1565C0]" items={aixTargetList} onClose={() => setShowAixHotPanel(false)} />
              </div>
            </div>
          </div>
        );
      })()}


      {/* ハンバーガーメニューモーダル */}
      {showHamburgerMenu && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60"
          onClick={(e) => { if (e.target === e.currentTarget) setShowHamburgerMenu(false); }}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl overflow-hidden flex flex-col" style={{ maxHeight: "90vh" }}>
            {/* ヘッダー */}
            <div
              className="px-6 pt-6 pb-5 shrink-0"
              style={{ background: "linear-gradient(135deg, #0d1b3e, #1565C0, #2196F3)" }}
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[22px] font-black tracking-tight text-white">AIXLINX</span>
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white border border-white/50"
                      style={{ background: "rgba(255,255,255,0.15)" }}
                    >Pro</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-white/60 tracking-widest uppercase">Intelligent CRM</div>
                </div>
                <button
                  onClick={() => setShowHamburgerMenu(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-white/70 hover:text-white"
                  style={{ background: "rgba(255,255,255,0.1)" }}
                >✕</button>
              </div>
            </div>

            {/* スクロール可能エリア */}
            <div className="overflow-y-auto flex-1">
            {/* アカウント選択 */}
            <div className="px-4 pt-4 pb-2">
              <p className="text-[11px] font-bold text-[#8696a0] mb-3 tracking-wide uppercase">表示アカウント</p>
              <div className="flex flex-col gap-2">
                {(
                  [
                    { key: "all",    label: "すべて",   icon: "🌐", image: null, sub: "全アカウントのトーク" },
                    { key: "linked", label: "紐付け済", icon: "🔗", image: null, sub: "物件出しツールと連携済み" },
                    ...ACCOUNT_LIST.map((a) => ({ key: a.key, label: a.label, icon: a.icon, image: "image" in a ? a.image : null, sub: `${a.label} LINEアカウント` })),
                  ] as { key: typeof accountFilter; label: string; icon: string; image: string | null; sub: string }[]
                ).map((item) => {
                  const isSelected = accountFilter === item.key;
                  const count = item.key === "all"
                    ? conversations.length
                    : item.key === "linked"
                    ? conversations.filter((c) => !!linkedCustomerMap[c.id]).length
                    : conversations.filter((c) => (c.account ?? "sumora") === item.key).length;
                  return (
                    <button
                      key={item.key}
                      onClick={() => { setAccountFilter(item.key); setShowHamburgerMenu(false); }}
                      className="flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-all active:scale-[0.98]"
                      style={{
                        borderColor: isSelected ? "#2196F3" : "#e9edef",
                        background: isSelected ? "#e3f2fd" : "#f8f9fa",
                      }}
                    >
                      {item.image ? (
                        <img
                          src={item.image}
                          alt={item.label}
                          className="shrink-0 rounded-full object-cover border-2 border-white shadow-sm"
                          style={{ width: 44, height: 44 }}
                        />
                      ) : (
                        <span className="shrink-0 flex items-center justify-center rounded-full bg-[#e9edef] text-xl" style={{ width: 44, height: 44 }}>{item.icon}</span>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-[14px] font-bold" style={{ color: isSelected ? "#1565C0" : "#111b21" }}>
                          {item.label}
                        </div>
                        <div className="text-[11px] text-[#8696a0]">{item.sub}</div>
                      </div>
                      <span className="shrink-0 rounded-full bg-[#e9edef] px-2 py-0.5 text-[11px] font-bold text-[#667781]">
                        {count}
                      </span>
                      {isSelected && (
                        <svg className="shrink-0 text-[#2196F3]" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12"/>
                        </svg>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            {/* 通知設定 */}
            <div className="px-4 pt-2 pb-4">
              <p className="text-[11px] font-bold text-[#8696a0] mb-3 tracking-wide uppercase">通知設定</p>
              {notifPermission === "granted" ? (
                <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                  <span className="text-xl">🔔</span>
                  <div>
                    <div className="text-[13px] font-bold text-emerald-700">通知オン</div>
                    <div className="text-[11px] text-emerald-600">LINEが届いたらプッシュ通知が来ます</div>
                  </div>
                </div>
              ) : notifPermission === "denied" ? (
                <div className="flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3">
                  <span className="text-xl">🔕</span>
                  <div>
                    <div className="text-[13px] font-bold text-red-700">通知がブロックされています</div>
                    <div className="text-[11px] text-red-600">ブラウザの設定から許可してください</div>
                  </div>
                </div>
              ) : (
                <button
                  onClick={async () => {
                    const granted = await requestNotifPermission();
                    if (granted) {
                      setNotifPermission("granted");
                      await subscribePush();
                    } else {
                      setNotifPermission(Notification.permission);
                    }
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-left active:scale-[0.98] transition-all"
                >
                  <span className="text-xl">🔔</span>
                  <div>
                    <div className="text-[13px] font-bold text-[#1565C0]">通知を有効にする</div>
                    <div className="text-[11px] text-[#1565C0]/70">タップして通知を許可する</div>
                  </div>
                </button>
              )}
            </div>
            {/* AI管理（プロンプト管理 + AIナレッジ管理） */}
            <div className="px-4 pt-2 pb-4 border-t border-[#f0f2f5]">
              <p className="text-[11px] font-bold text-[#8696a0] mb-3 tracking-wide uppercase">AI管理</p>
              {/* プロンプト管理 */}
              <button
                onClick={async () => {
                  setShowHamburgerMenu(false);
                  setShowPromptModal(true);
                  setEditingPromptKey(null);
                  setPromptLoading(true);
                  try {
                    const d = await fetch("/api/prompt-management").then((r) => r.json()) as { prompts: Array<{ key: string; label: string; content: string; is_custom: boolean; auto?: boolean }>; knowledgeCount: number };
                    setPromptItems(d.prompts ?? []);
                    setKnowledgeCount(d.knowledgeCount ?? null);
                  } catch (err) {
                    console.error("[prompt-management]", err);
                  } finally {
                    setPromptLoading(false);
                  }
                }}
                className="flex w-full items-center gap-3 rounded-2xl border border-[#e9edef] bg-[#f8f9fa] px-4 py-3 mb-2 text-left active:scale-[0.98] transition-all"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-purple-500">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                  </svg>
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] font-bold text-[#111b21]">プロンプト管理</div>
                  <div className="text-[11px] text-[#8696a0]">AI生成プロンプトを確認・編集</div>
                </div>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8696a0" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 18l6-6-6-6"/>
                </svg>
              </button>
              {/* AIナレッジ管理 */}
              <button
                onClick={async () => {
                  setShowHamburgerMenu(false);
                  setShowKnowledgeModal(true);
                  setKnowledgeLoading(true);
                  try {
                    const d = await fetch("/api/knowledge-review").then((r) => r.json()) as { rules: Array<{ id: string; content: string; conversation_state: string; created_at: string; title: string; importance?: number }>; total?: number };
                    setKnowledgeRules(d.rules ?? []);
                    setKnowledgeTotal(d.total ?? 0);
                  } catch (err) {
                    console.error("[knowledge-review]", err);
                  } finally {
                    setKnowledgeLoading(false);
                  }
                }}
                className="flex w-full items-center gap-3 rounded-2xl border border-[#e9edef] bg-[#f8f9fa] px-4 py-3 mb-2 text-left active:scale-[0.98] transition-all"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-500">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>
                  </svg>
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] font-bold text-[#111b21]">AIナレッジ管理</div>
                  <div className="text-[11px] text-[#8696a0]">自動抽出ルールを確認・削除・承認</div>
                </div>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8696a0" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 18l6-6-6-6"/>
                </svg>
              </button>
              {/* AIX誘導ルール管理 */}
              <button
                onClick={async () => {
                  setShowHamburgerMenu(false);
                  setShowTriggerRulesModal(true);
                  setTriggerRulesLoading(true);
                  setTriggerRulesFilter("all");
                  try {
                    const d = await fetch("/api/trigger-rules").then((r) => r.json()) as { rules: Array<{ id: string; action_type: string; keyword: string; confidence: number; occurrence_count: number; conversation_status: string | null }>; acceptStats?: Record<string, { accepted: number; dismissed: number }> };
                    setTriggerRules(d.rules ?? []);
                    setTriggerAcceptStats(d.acceptStats ?? {});
                  } catch (err) {
                    console.error("[trigger-rules]", err);
                  } finally {
                    setTriggerRulesLoading(false);
                  }
                }}
                className="flex w-full items-center gap-3 rounded-2xl border border-[#e9edef] bg-[#f8f9fa] px-4 py-3 text-left active:scale-[0.98] transition-all"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="5,3 19,12 5,21"/><line x1="19" y1="3" x2="19" y2="21"/>
                  </svg>
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] font-bold text-[#111b21]">AIX誘導ルール管理</div>
                  <div className="text-[11px] text-[#8696a0]">キーワード→AIXボタン自動提案ルール</div>
                </div>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8696a0" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 18l6-6-6-6"/>
                </svg>
              </button>
            </div>
            {replyExamplesCount !== null && (
              <div className="px-4 pt-1 pb-2 text-center">
                <span className="text-[10px] text-[#aaa]">🤖 LINE返信AI：{replyExamplesCount.toLocaleString()}件学習済み</span>
              </div>
            )}
            <div className="pb-[max(20px,env(safe-area-inset-bottom))]" />
            </div>{/* /スクロール可能エリア */}
          </div>
        </div>
      )}

      {/* AIナレッジ管理モーダル */}
      {showKnowledgeModal && (
        <div
          className="fixed inset-0 z-[95] flex items-end justify-center bg-black/60"
          onClick={(e) => { if (e.target === e.currentTarget) setShowKnowledgeModal(false); }}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl overflow-hidden flex flex-col" style={{ maxHeight: "85vh" }}>
            {/* ヘッダー */}
            <div className="px-5 pt-5 pb-4 flex items-center justify-between border-b border-[#f0f2f5]">
              <div>
                <div className="text-[16px] font-bold text-[#111b21]">AIナレッジ管理</div>
                <div className="text-[11px] text-[#8696a0]">自動抽出ルール — 確認して不要なものを削除</div>
              </div>
              <button onClick={() => setShowKnowledgeModal(false)} className="flex h-8 w-8 items-center justify-center rounded-full bg-[#f0f2f5] text-[#667781]">✕</button>
            </div>
            {/* ルール一覧 */}
            <div className="overflow-y-auto flex-1 px-4 py-3">
              {knowledgeLoading ? (
                <div className="flex items-center justify-center py-12 text-[13px] text-[#8696a0]">読み込み中...</div>
              ) : knowledgeRules.length === 0 ? (
                <div className="flex items-center justify-center py-12 text-[13px] text-[#8696a0]">自動抽出ルールはまだありません</div>
              ) : (
                <div className="flex flex-col gap-3">
                  {knowledgeRules.map((rule) => {
                    const stateLabel: Record<string, string> = { first_reply: "初回", hearing: "ヒアリング", proposing: "提案", applying: "申込" };
                    return (
                      <div key={rule.id} className="rounded-2xl border border-[#e9edef] bg-[#f8f9fa] px-4 py-3">
                        <div className="flex items-start gap-2 mb-2">
                          <span className="shrink-0 rounded-full bg-[#e9edef] px-2 py-0.5 text-[9px] font-bold text-[#667781]">
                            {stateLabel[rule.conversation_state] ?? rule.conversation_state}
                          </span>
                          {(rule.importance ?? 0) < 7 && (
                            <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold text-amber-700">imp {rule.importance ?? "?"}</span>
                          )}
                          <span className="ml-auto shrink-0 text-[10px] text-[#8696a0]">
                            {new Date(rule.created_at).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" })}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#111b21] leading-relaxed mb-3">{rule.content}</p>
                        <div className="flex gap-2">
                          <button
                            onClick={async () => {
                              try {
                                const res = await fetch("/api/knowledge-review", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: rule.id, action: "confirm" }) });
                                if (!res.ok) {
                                  const errData = await res.json().catch(() => ({})) as { error?: string };
                                  throw new Error(errData.error ?? `HTTP ${res.status}`);
                                }
                                const result = await res.json() as { synced?: boolean; importance?: number };
                                setKnowledgeRules((prev) => prev.filter((r) => r.id !== rule.id));
                                setKnowledgeTotal((prev) => Math.max(0, prev - 1));
                                const imp = result.importance ?? rule.importance ?? 0;
                                if (result.synced) {
                                  setKnowledgeToast({ msg: "承認しました。AIプロンプトに反映されました", synced: true });
                                } else {
                                  setKnowledgeToast({ msg: imp < 7 ? `承認しました（importance ${imp} < 7のためプロンプト未反映）` : "承認しました（プロンプト反映に失敗しました）", synced: false });
                                }
                                setTimeout(() => setKnowledgeToast(null), 4000);
                              } catch (err) {
                                console.error("[knowledge-review approve]", err);
                                setError("⚠️ ルールの承認に失敗しました");
                              }
                            }}
                            className="flex-1 rounded-xl bg-indigo-500 py-2 text-[12px] font-bold text-white active:opacity-80"
                          >
                            承認
                          </button>
                          <button
                            onClick={async () => {
                              try {
                                const res = await fetch("/api/knowledge-review", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: rule.id }) });
                                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                                setKnowledgeRules((prev) => prev.filter((r) => r.id !== rule.id));
                                setKnowledgeTotal((prev) => Math.max(0, prev - 1));
                              } catch (err) {
                                console.error("[knowledge-review delete]", err);
                                setError("⚠️ ルールの削除に失敗しました");
                              }
                            }}
                            className="flex-1 rounded-xl bg-[#f0f2f5] py-2 text-[12px] font-bold text-red-500 active:opacity-80"
                          >
                            削除
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            {knowledgeToast && (
              <div className={`mx-4 mb-2 rounded-xl px-3 py-2 text-[12px] font-bold ${knowledgeToast.synced ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>
                {knowledgeToast.synced ? "✓ " : "⚠ "}{knowledgeToast.msg}
              </div>
            )}
            <div className="px-4 py-3 border-t border-[#f0f2f5] text-center">
              <span className="text-[11px] text-[#8696a0]">
                {knowledgeRules.length}件表示 / 残り{knowledgeTotal}件の仮説 — 承認するとAIプロンプトに反映されます（importance 7以上のみ）
              </span>
            </div>
            <div className="pb-[max(12px,env(safe-area-inset-bottom))]" />
          </div>
        </div>
      )}

      {/* AIX誘導ルール管理モーダル */}
      {showTriggerRulesModal && (
        <div
          className="fixed inset-0 z-[95] flex items-end justify-center bg-black/60"
          onClick={(e) => { if (e.target === e.currentTarget) setShowTriggerRulesModal(false); }}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl overflow-hidden flex flex-col" style={{ maxHeight: "90vh" }}>
            {/* ヘッダー */}
            <div className="px-5 pt-5 pb-3 flex items-center justify-between border-b border-[#f0f2f5] shrink-0">
              <div>
                <div className="text-[16px] font-bold text-[#111b21]">AIX誘導ルール管理</div>
                <div className="text-[11px] text-[#8696a0]">キーワード一致でAIXボタンを自動提案するルール</div>
              </div>
              <button onClick={() => setShowTriggerRulesModal(false)} className="flex h-8 w-8 items-center justify-center rounded-full bg-[#f0f2f5] text-[#667781]">✕</button>
            </div>
            {/* フィルタータブ */}
            <div className="flex gap-1.5 px-4 py-2.5 overflow-x-auto shrink-0 border-b border-[#f0f2f5]" style={{ scrollbarWidth: "none" }}>
              {[
                { key: "all", label: "すべて" },
                { key: "property_send", label: "物件ピックアップした" },
                { key: "viewing_invite", label: "内覧へ！" },
                { key: "application_push", label: "申込へ！" },
                { key: "meeting_place", label: "待ち合わせ" },
                { key: "estimate_sheet", label: "見積書" },
                { key: "property_check", label: "物件確認" },
              ].map((tab) => {
                const cnt = tab.key === "all" ? triggerRules.length : triggerRules.filter((r) => r.action_type === tab.key).length;
                return (
                  <button
                    key={tab.key}
                    onClick={() => setTriggerRulesFilter(tab.key)}
                    className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${triggerRulesFilter === tab.key ? "bg-emerald-500 text-white" : "bg-[#f0f2f5] text-[#667781]"}`}
                  >
                    {tab.label} {cnt > 0 && <span className="opacity-70">({cnt})</span>}
                  </button>
                );
              })}
            </div>
            {/* ルール一覧 */}
            <div className="overflow-y-auto flex-1 px-4 py-3">
              {triggerRulesLoading ? (
                <div className="flex items-center justify-center py-12 text-[13px] text-[#8696a0]">読み込み中...</div>
              ) : (() => {
                const ACTION_COLOR: Record<string, string> = {
                  property_send: "bg-blue-100 text-blue-700",
                  viewing_invite: "bg-sky-100 text-sky-700",
                  application_push: "bg-pink-100 text-pink-700",
                  meeting_place: "bg-orange-100 text-orange-700",
                  estimate_sheet: "bg-purple-100 text-purple-700",
                  property_check: "bg-gray-100 text-gray-600",
                  property_recommendation: "bg-teal-100 text-teal-700",
                };
                const ACTION_LABEL: Record<string, string> = {
                  property_send: "物件ピックアップした",
                  viewing_invite: "内覧へ！",
                  application_push: "申込へ！",
                  meeting_place: "待ち合わせ",
                  estimate_sheet: "見積書",
                  property_check: "物件確認",
                  property_recommendation: "物件オススメ",
                };
                const STATUS_LABEL_MAP: Record<string, string> = {
                  hearing: "ヒアリング", proposing: "物件提案中", viewing: "内覧調整",
                  applying: "申込中", first_reply: "初回対応", property_recommendation: "物件提案中",
                };
                const filtered = triggerRulesFilter === "all"
                  ? triggerRules
                  : triggerRules.filter((r) => r.action_type === triggerRulesFilter);
                if (filtered.length === 0) {
                  return <div className="flex items-center justify-center py-12 text-[13px] text-[#8696a0]">ルールがありません</div>;
                }
                return (
                  <div className="flex flex-col gap-2">
                    {filtered.map((rule) => {
                      const stats = triggerAcceptStats[rule.action_type];
                      const total = stats ? stats.accepted + stats.dismissed : 0;
                      const acceptRate = total > 0 ? Math.round(stats!.accepted / total * 100) : null;
                      return (
                        <div key={rule.id} className="rounded-xl border border-[#e9edef] bg-[#f8f9fa] px-3 py-2.5">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ${ACTION_COLOR[rule.action_type] ?? "bg-gray-100 text-gray-600"}`}>
                              {ACTION_LABEL[rule.action_type] ?? rule.action_type}
                            </span>
                            {rule.conversation_status && (
                              <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold text-amber-700">
                                {STATUS_LABEL_MAP[rule.conversation_status] ?? rule.conversation_status}限定
                              </span>
                            )}
                            <span className="text-[10px] text-[#8696a0]">{Math.round(rule.confidence * 100)}%</span>
                            {rule.occurrence_count > 0 && <span className="text-[10px] text-[#aaa]">{rule.occurrence_count}件実績</span>}
                            {acceptRate !== null && (
                              <span className={`text-[10px] font-bold ${acceptRate >= 60 ? "text-emerald-600" : "text-red-400"}`}>
                                採用率{acceptRate}%
                              </span>
                            )}
                            <button
                              onClick={async () => {
                                try {
                                  await fetch("/api/trigger-rules", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: rule.id }) });
                                  setTriggerRules((prev) => prev.filter((r) => r.id !== rule.id));
                                } catch (err) {
                                  console.error("[trigger-rules delete]", err);
                                  setError("⚠️ ルールの削除に失敗しました");
                                }
                              }}
                              className="ml-auto shrink-0 rounded-lg bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-400 active:opacity-70"
                            >削除</button>
                          </div>
                          <div className="text-[13px] font-bold text-[#111b21]">「{rule.keyword}」</div>
                          <div className="mt-1.5 h-1 rounded-full bg-[#e9edef] overflow-hidden">
                            <div className="h-full rounded-full bg-emerald-400" style={{ width: `${Math.round(rule.confidence * 100)}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
            {/* ① ルール追加フォーム */}
            <div className="shrink-0 border-t border-[#f0f2f5] px-4 py-3 bg-[#f8f9fa]">
              <p className="text-[10px] font-bold text-[#8696a0] mb-2 uppercase tracking-wide">新しいルールを追加</p>
              <div className="flex flex-col gap-2">
                <input
                  type="text"
                  value={newRuleKeyword}
                  onChange={(e) => setNewRuleKeyword(e.target.value)}
                  placeholder="キーワード（例：内覧したい）"
                  className="rounded-xl border border-[#e9edef] bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-400"
                />
                <div className="flex gap-2">
                  <select
                    value={newRuleAction}
                    onChange={(e) => setNewRuleAction(e.target.value)}
                    className="flex-1 rounded-xl border border-[#e9edef] bg-white px-2 py-2 text-[12px] outline-none"
                  >
                    <option value="viewing_invite">内覧へ！</option>
                    <option value="application_push">申込へ！</option>
                    <option value="property_send">物件ピックアップした</option>
                    <option value="estimate_sheet">見積書</option>
                    <option value="meeting_place">待ち合わせ</option>
                    <option value="property_recommendation">物件オススメ</option>
                    <option value="property_check">物件確認</option>
                  </select>
                  <select
                    value={newRuleStatus}
                    onChange={(e) => setNewRuleStatus(e.target.value)}
                    className="flex-1 rounded-xl border border-[#e9edef] bg-white px-2 py-2 text-[12px] outline-none"
                  >
                    <option value="">全フェーズ共通</option>
                    <option value="hearing">ヒアリング限定</option>
                    <option value="proposing">物件提案中限定</option>
                    <option value="viewing">内覧調整限定</option>
                    <option value="applying">申込中限定</option>
                  </select>
                </div>
                <button
                  disabled={!newRuleKeyword.trim() || newRuleAdding}
                  onClick={async () => {
                    if (!newRuleKeyword.trim()) return;
                    setNewRuleAdding(true);
                    try {
                      const d = await fetch("/api/trigger-rules", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action_type: newRuleAction, keyword: newRuleKeyword.trim(), confidence: 0.9, conversation_status: newRuleStatus || null }),
                      }).then((r) => r.json()) as { ok: boolean; rule?: { id: string; action_type: string; keyword: string; confidence: number; occurrence_count: number; conversation_status: string | null } };
                      if (d.ok && d.rule) {
                        setTriggerRules((prev) => [d.rule!, ...prev]);
                        setNewRuleKeyword("");
                      }
                    } catch (err) {
                      console.error("[trigger-rules add]", err);
                      setError("⚠️ ルールの追加に失敗しました");
                    } finally {
                      setNewRuleAdding(false);
                    }
                  }}
                  className="rounded-xl bg-emerald-500 py-2 text-[13px] font-bold text-white active:opacity-80 disabled:opacity-40"
                >{newRuleAdding ? "追加中…" : "追加する"}</button>
              </div>
            </div>
            <div className="px-4 py-2 text-center shrink-0">
              <span className="text-[10px] text-[#aaa]">
                {triggerRulesFilter === "all" ? triggerRules.length : triggerRules.filter((r) => r.action_type === triggerRulesFilter).length}件表示
              </span>
            </div>
            <div className="pb-[max(12px,env(safe-area-inset-bottom))]" />
          </div>
        </div>
      )}

      {/* プロンプト管理モーダル */}
      {showPromptModal && (
        <div
          className="fixed inset-0 z-[95] flex items-end justify-center bg-black/60"
          onClick={(e) => { if (e.target === e.currentTarget) { setShowPromptModal(false); setEditingPromptKey(null); } }}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl overflow-hidden flex flex-col" style={{ maxHeight: "92vh" }}>
            {/* ヘッダー */}
            {editingPromptKey ? (
              <div className="px-5 pt-5 pb-4 flex items-center justify-between border-b border-[#f0f2f5]">
                <button
                  onClick={() => setEditingPromptKey(null)}
                  className="flex h-8 items-center gap-1 rounded-full bg-[#f0f2f5] px-3 text-[13px] text-[#667781]"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
                  戻る
                </button>
                <div className="text-[14px] font-bold text-[#111b21] flex-1 text-center mx-2 truncate">
                  {promptItems.find((p) => p.key === editingPromptKey)?.label ?? editingPromptKey}
                </div>
              </div>
            ) : (
              <div className="px-5 pt-5 pb-4 flex items-center justify-between border-b border-[#f0f2f5]">
                <div>
                  <div className="text-[16px] font-bold text-[#111b21]">プロンプト管理</div>
                  <div className="text-[11px] text-[#8696a0]">AI生成プロンプトを確認</div>
                </div>
                <button onClick={() => setShowPromptModal(false)} className="flex h-8 w-8 items-center justify-center rounded-full bg-[#f0f2f5] text-[#667781]">✕</button>
              </div>
            )}
            {/* コンテンツ */}
            <div className="overflow-y-auto flex-1 px-4 py-3">
              {promptLoading ? (
                <div className="flex items-center justify-center py-12 text-[13px] text-[#8696a0]">読み込み中...</div>
              ) : editingPromptKey ? (
                <div className="flex flex-col gap-3">
                  <div className="rounded-xl bg-gray-50 border border-gray-200 px-3 py-2 text-[11px] text-gray-500">
                    確認専用です。変更はAI（竹内AI）に依頼してください。
                  </div>
                  <textarea
                    value={editingPromptContent}
                    readOnly
                    className="w-full rounded-xl border border-[#e9edef] p-3 text-[12px] leading-relaxed resize-none focus:outline-none bg-gray-50 text-gray-600 cursor-default"
                    rows={20}
                    style={{ minHeight: "320px" }}
                  />
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {[
                    { key: "generation_system", label: "生成システムプロンプト", desc: "AI返信の基本ルール・禁止ワード・スタイル定義" },
                    { key: "phase_guide_first_reply", label: "初回返信ガイド", desc: "初めてのLINEへの返し方" },
                    { key: "phase_guide_hearing", label: "ヒアリングガイド", desc: "条件ヒアリング中の返し方（A〜Dパターン）" },
                    { key: "phase_guide_proposing", label: "提案フェーズガイド", desc: "物件提案・確認フェーズの返し方（A〜Eパターン）" },
                    { key: "phase_guide_applying", label: "申込フェーズガイド", desc: "内覧・申込手続きの返し方" },
                    { key: "real_estate_rules", label: "不動産ルール", desc: "仲介手数料・敷礼金・保証会社・申込フロー等" },
                    { key: "smora_rules", label: "スモラルール", desc: "初期費用が安い理由・TikTok流入ルール・割引表現ルール" },
                    { key: "smora_quick_patterns", label: "スモラ返信パターン集", desc: "実例から抽出した定型返信フレーズ一覧" },
                    { key: "template_adapt_rules", label: "テンプレートAI最適化ルール", desc: "テンプレートAI生成時のルール（物件名置換・禁止事項）" },
                    { key: "reply_content_rules", label: "返信ルール（内容について）", desc: "何を言う・言わないかの判断基準" },
                    { key: "customer_summary_system", label: "顧客サマリー（どうやったら決まるか）", desc: "★決まるパターン・お客様プロフィール生成ルール" },
                    { key: "aix_flow_guide", label: "AIXフロー誘導ガイド", desc: "どのAIXボタンを押すか・半自動化フロー（毎日AI自動更新）" },
                    { key: "management_company_hours", label: "管理会社の営業時間ルール", desc: "土日・18時以降の対応ルール（閲覧のみ）" },
                  ].map((meta) => {
                    const item = promptItems.find((p) => p.key === meta.key);
                    const isCustom = item?.is_custom ?? false;
                    const isReadonly = item?.readonly ?? false;
                    const isAuto = (item as { auto?: boolean } | undefined)?.auto ?? false;
                    return (
                      <button
                        key={meta.key}
                        onClick={() => {
                          setEditingPromptKey(meta.key);
                          setEditingPromptContent(item?.content ?? "");
                        }}
                        className="flex items-center gap-3 rounded-2xl border border-[#e9edef] bg-[#f8f9fa] px-4 py-3 text-left active:scale-[0.98] transition-all"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="text-[13px] font-bold text-[#111b21]">{meta.label}</span>
                            {isReadonly && (
                              <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[9px] font-bold text-gray-500">閲覧のみ</span>
                            )}
                            {isAuto && (
                              <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold text-emerald-700">AI自動更新</span>
                            )}
                            {isCustom && !isReadonly && !isAuto && (
                              <span className="shrink-0 rounded-full bg-purple-100 px-2 py-0.5 text-[9px] font-bold text-purple-700">カスタム</span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#8696a0]">{meta.desc}</div>
                        </div>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8696a0" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M9 18l6-6-6-6"/>
                        </svg>
                      </button>
                    );
                  })}

                  {/* AIX提案ロジック グループ */}
                  <button
                    ref={aixLogicBtnRef}
                    onClick={() => {
                      const next = !aixLogicExpanded;
                      setAixLogicExpanded(next);
                      if (next) {
                        setTimeout(() => {
                          aixLogicBtnRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                        }, 80);
                      }
                    }}
                    className="flex items-center gap-3 rounded-2xl border border-[#e9edef] bg-[#f8f9fa] px-4 py-3 text-left active:scale-[0.98] transition-all"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-[13px] font-bold text-[#111b21]">AIX提案ロジック</span>
                        <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-[9px] font-bold text-orange-700">9項目</span>
                      </div>
                      <div className="text-[11px] text-[#8696a0]">各AIXボタンの発動条件・キーワード管理</div>
                    </div>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8696a0" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: aixLogicExpanded ? "rotate(90deg)" : "none", transition: "transform 0.2s" }}>
                      <path d="M9 18l6-6-6-6"/>
                    </svg>
                  </button>
                  {aixLogicExpanded && (
                    <div className="flex flex-col gap-1.5 pl-4">
                      {[
                        { key: "aix_logic_estimate_sheet", label: "💰 見積書送る", desc: "費用・入居日指定・見積再送の発動条件" },
                        { key: "aix_logic_property_send", label: "🏠 物件ピックアップした", desc: "物件希望・追客の発動条件" },
                        { key: "aix_logic_property_check", label: "🔍 物件確認した", desc: "URL送付・空室確認依頼の発動条件" },
                        { key: "aix_logic_viewing_invite", label: "📅 内覧へ！", desc: "内覧希望・日程調整の発動条件" },
                        { key: "aix_logic_application_push", label: "✍️ 申込へ！", desc: "内覧後・申込意欲の発動条件" },
                        { key: "aix_logic_meeting_place", label: "📍 待ち合わせ", desc: "内覧日時確定後の発動条件" },
                        { key: "aix_logic_property_recommendation", label: "⭐ 物件オススメ", desc: "条件整理後・代替物件の発動条件" },
                        { key: "aix_property_recommendation_rules", label: "🚫 物件オススメ 絶対禁止ルール", desc: "物件オススメAIXの禁止事項・品質ルール" },
                        { key: "aix_property_send_rules", label: "🚫 物件ピックアップ 絶対禁止ルール", desc: "物件ピックアップAIXの禁止事項・品質ルール" },
                      ].map((sub) => {
                        const item = promptItems.find((p) => p.key === sub.key);
                        const isCustom = item?.is_custom ?? false;
                        return (
                          <button
                            key={sub.key}
                            onClick={() => {
                              setEditingPromptKey(sub.key);
                              setEditingPromptContent(item?.content ?? "");
                            }}
                            className="flex items-center gap-3 rounded-xl border border-[#e9edef] bg-white px-4 py-2.5 text-left active:scale-[0.98] transition-all"
                          >
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-0.5">
                                <span className="text-[12px] font-bold text-[#111b21]">{sub.label}</span>
                                {isCustom && (
                                  <span className="shrink-0 rounded-full bg-purple-100 px-2 py-0.5 text-[9px] font-bold text-purple-700">カスタム</span>
                                )}
                              </div>
                              <div className="text-[10px] text-[#8696a0]">{sub.desc}</div>
                            </div>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8696a0" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M9 18l6-6-6-6"/>
                            </svg>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
            {!editingPromptKey && (
              <div className="px-4 py-3 border-t border-[#f0f2f5]">
                {knowledgeCount !== null && (
                  <div className="mb-2 flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2">
                    <span className="text-[18px]">🧠</span>
                    <div>
                      <span className="text-[12px] font-bold text-emerald-700">学習済みナレッジ: {knowledgeCount.toLocaleString()}件</span>
                      <div className="text-[10px] text-emerald-600">AIが返信生成時にRAG検索で参照しています</div>
                    </div>
                  </div>
                )}
                <div className="text-center">
                  <span className="text-[11px] text-[#8696a0]">カスタム編集済み: {promptItems.filter((p) => p.is_custom && !p.readonly).length}件 / 保存後すぐ反映</span>
                </div>
              </div>
            )}
            <div className="pb-[max(12px,env(safe-area-inset-bottom))]" />
          </div>
        </div>
      )}

      {/* アカウント切替モーダル */}
      {showAccountSwitcher && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
          onClick={(e) => { if (e.target === e.currentTarget) setShowAccountSwitcher(false); }}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl">
            <div
              className="flex items-center justify-between rounded-t-3xl px-5 py-4"
              style={{ background: "linear-gradient(135deg, #1565C0, #2196F3, #4BA8E8)" }}
            >
              <div className="flex items-center gap-2">
                <div className="text-[17px] font-bold text-white">アカウント切替</div>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold text-white border border-white/40">AIX Pro</span>
              </div>
              <button
                onClick={() => setShowAccountSwitcher(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-white"
              >
                ✕
              </button>
            </div>
            <div className="p-5">
              <div className="mb-3 text-xs font-semibold text-[#8696a0]">使用中のアカウント</div>
              <div className={`flex w-full items-center gap-3 rounded-2xl border-2 px-4 py-3 mb-2 border-[#2196F3] bg-[#e3f2fd]`}>
                {/* プロフィール画像 */}
                <button
                  onClick={() => accountImageInputRef.current?.click()}
                  className="relative shrink-0"
                  title="画像を変更"
                >
                  {currentAccount.profileImage ? (
                    <img src={currentAccount.profileImage} alt={currentAccount.name} className="h-12 w-12 rounded-full object-cover" />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#e3f2fd] text-2xl border-2 border-[#2196F3]">
                      {currentAccount.icon}
                    </div>
                  )}
                  <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#2196F3] text-[9px] text-white font-bold">
                    ✎
                  </span>
                </button>
                <div className="flex-1">
                  <div className="text-sm font-bold text-[#1565C0]">{currentAccount.name}</div>
                  <div className="text-xs text-[#8696a0]">蓮産業株式会社 · 現在使用中</div>
                </div>
                <span className="text-[#2196F3] font-bold">✓</span>
              </div>
              <input
                ref={accountImageInputRef}
                type="file"
                accept="image/*"
                onChange={onAccountImageSelected}
                className="hidden"
              />
              <div className="mt-3 rounded-2xl bg-[#f0f2f5] px-4 py-3 text-center text-xs text-[#8696a0]">
                アカウントは順次追加予定です
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 物件オススメ 種類選択ピッカー */}
      {showPropertyPicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowPropertyPicker(false); setActiveAixFlow(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* イラスト */}
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#EEF2FF"/>
                <path d="M36 18L50 28V52H22V28L36 18Z" fill="#C7D2FE" stroke="#6366F1" strokeWidth="1.5" strokeLinejoin="round"/>
                <rect x="29" y="38" width="6" height="14" rx="1" fill="#6366F1"/>
                <rect x="37" y="34" width="8" height="6" rx="1" fill="#818CF8"/>
                <path d="M26 28H46" stroke="#6366F1" strokeWidth="1.2" strokeLinecap="round"/>
                <circle cx="50" cy="50" r="9" fill="#6366F1"/>
                <path d="M47 50h6M50 47v6" stroke="white" strokeWidth="1.8" strokeLinecap="round"/>
              </svg>
            </div>
            {/* タイトル */}
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">物件オススメ</p>
            <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">どの種類で送りますか？</p>
            {/* 選択肢 */}
            <div className="flex flex-col gap-2.5">
              {([
                { key: "新規ピックアップ" as const, label: "初回・1件訴求", desc: "初回のお客様へのピックアップから1件だけオススメ",
                  icon: <path d="M20 32h12M26 26v12M40 26h12v12H40z" stroke="#6366F1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/> },
                // 🚨 このキーは aix-template-generate の訴求シナリオ判定に直結する。
                //  「新着1件」＝ 新着型（「新着で1件〜募集に出ました！！」）
                //  「継続ピックアップ」＝ 比較選択型（「お送りした中でも〜」）
                //  ラベルとキーがずれると事実と異なる冒頭が生成される（2026-09-01 事故: ラベル"新着"にキー"継続"が紐付いていた）
                { key: "新着1件" as const, label: "新着・1件訴求", desc: "新着で募集に出たお部屋を1件だけオススメ",
                  icon: <><path d="M36 22l2.47 5.01 5.53.8-4 3.9.94 5.49L36 34.51l-4.94 2.69.94-5.49-4-3.9 5.53-.8z" stroke="#6366F1" strokeWidth="1.8" strokeLinejoin="round"/><path d="M26 48h20" stroke="#6366F1" strokeWidth="1.5" strokeLinecap="round"/></> },
                { key: "継続ピックアップ" as const, label: "送った中から・1件訴求", desc: "既にお送りした複数物件の中から1件を特にオススメ",
                  icon: <><path d="M22 30a10 10 0 0114.14-1.41" stroke="#6366F1" strokeWidth="1.8" strokeLinecap="round"/><path d="M50 42a10 10 0 01-14.14 1.41" stroke="#6366F1" strokeWidth="1.8" strokeLinecap="round"/><path d="M33 24l3 5-5 1M39 48l-3-5 5-1" stroke="#6366F1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></> },
                { key: "条件広げピックアップ" as const, label: "条件広げ・1件訴求", desc: "希望条件を少し広げたピックアップの中から1件オススメ",
                  icon: <><rect x="22" y="28" width="28" height="18" rx="3" stroke="#6366F1" strokeWidth="1.8"/><path d="M28 28v-4h16v4" stroke="#6366F1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/><path d="M28 37h16M28 42h10" stroke="#6366F1" strokeWidth="1.5" strokeLinecap="round"/><path d="M46 40l4-4 4 4" stroke="#6366F1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></> },
                { key: "代替ピックアップ" as const, label: "代替・1件訴求", desc: "元の物件が空室なし→代替物件の中から1件を特にオススメ",
                  icon: <><path d="M36 20L22 30v22h28V30z" stroke="#6366F1" strokeWidth="1.8" strokeLinejoin="round"/><path d="M30 36l4 4 8-8" stroke="#6366F1" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></> },
                // 2026-09-17 竹内: 探した現状を1文で伝えてから1件オススメ（実送信「〇〇周辺全域からご条件に合った物件すべて
                //   探させて頂きましたところ空室のお部屋で募集御座いませんでしたが、1件退去予定のお部屋で…」）。
                //   この型だけ🌟より前に文が入る（app/lib/recommendation-situation.ts）
                { key: "現状伝えて1件" as const, label: "現状伝えて・1件訴求", desc: "探した現状（空室なし等）を伝えてから1件オススメ",
                  icon: <><circle cx="36" cy="36" r="13" stroke="#6366F1" strokeWidth="1.8"/><path d="M36 29v8" stroke="#6366F1" strokeWidth="1.8" strokeLinecap="round"/><circle cx="36" cy="42" r="1.2" fill="#6366F1"/></> },
              ]).map(({ key, label, desc, icon }) => (
                <button
                  key={key}
                  onClick={() => handlePropertyPickerSelect(key)}
                  className="flex items-center gap-3.5 rounded-2xl border border-[#E5E7EB] bg-[#FAFAFA] px-4 py-3.5 text-left transition active:bg-[#EEF2FF] active:border-[#6366F1]"
                >
                  <div className="shrink-0">
                    <svg width="36" height="36" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <circle cx="36" cy="36" r="36" fill="#EEF2FF"/>
                      {icon}
                    </svg>
                  </div>
                  <div>
                    <p className="text-[13px] font-semibold text-[#111827]">{label}</p>
                    <p className="text-[11px] text-[#9CA3AF]">{desc}</p>
                  </div>
                </button>
              ))}
            </div>
            <button
              onClick={() => { setShowPropertyPicker(false); setActiveAixFlow(null); }}
              className="mt-4 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
      )}

      {/* 電話するピッカー（2026-09-15 竹内・H 事例）: 電話をかける（LINEコールのボタン＋案内文）／電話終了後（話した内容のまとめ） */}
      {showPhonePicker && (() => {
        // 直近に「電話をかける」ボタンを送っていれば電話終了後を勧める
        const recent = (selectedConversation.messages ?? []).slice(-8);
        const buttonIdx = recent.map((m) => m.text).lastIndexOf(CALL_BUTTON_MESSAGE_TEXT);
        const suggested: "phone_call" | "phone_followup" = buttonIdx >= 0 && !recent.slice(buttonIdx + 1).some((m) => m.sender === "staff" && /お電話(?:有難う|ありがとう)/.test(m.text ?? ""))
          ? "phone_followup" : "phone_call";
        const options: Array<{ key: "phone_call" | "phone_followup"; label: string; desc: string; icon: string }> = [
          { key: "phone_call", label: "電話をかける", desc: "「電話をかける」ボタン＋案内文を送る（お客様がボタンを押すと公式LINEに電話がつながる）", icon: "📞" },
          { key: "phone_followup", label: "電話終了後", desc: "電話でお話しした内容を入れると、お礼とまとめの1通を作る", icon: "☎️" },
        ];
        return (
          <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6" onClick={() => { setShowPhonePicker(false); setActiveAixFlow(null); }}>
            <div className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <div className="mb-5 flex justify-center">
                <div className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[#E8F8EE] text-[34px]">📞</div>
              </div>
              <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">電話する</p>
              <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">どちらを送りますか？</p>
              <div className="flex flex-col gap-2.5">
                {options.map((o) => {
                  const isSuggested = suggested === o.key;
                  return (
                    <button
                      key={o.key}
                      type="button"
                      onClick={() => {
                        setShowPhonePicker(false);
                        setActiveAixFlow(o.key);
                        openAixDirect(o.key);
                      }}
                      className="flex items-center gap-3.5 rounded-2xl px-4 py-3.5 text-left transition active:bg-[#E8F8EE]"
                      style={isSuggested ? { border: "2px solid #06C755", background: "#F0FBF4", boxShadow: "0 0 0 3px #06C75522" } : { border: "1px solid #E5E7EB", background: "#FAFAFA" }}
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E8F8EE] text-[18px]">{o.icon}</div>
                      <div className="flex-1">
                        <p className="text-[14px] font-bold text-[#111827]">{o.label}{isSuggested && <span className="ml-1.5 rounded-full bg-[#06C755] px-1.5 py-0.5 text-[10px] font-bold text-white">おすすめ</span>}</p>
                        <p className="text-[11px] text-[#9CA3AF]">{o.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
              <button type="button" onClick={() => { setShowPhonePicker(false); setActiveAixFlow(null); }} className="mt-4 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60">キャンセル</button>
            </div>
          </div>
        );
      })()}

      {/* 内覧へ！種類選択ピッカー */}
      {showViewingPicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowViewingPicker(false); setActiveAixFlow(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* イラスト */}
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#F3E8FF"/>
                <path d="M36 18L50 28V52H22V28L36 18Z" fill="#E9D5FF" stroke="#9333EA" strokeWidth="1.5" strokeLinejoin="round"/>
                <rect x="30" y="38" width="12" height="14" rx="1.5" fill="#9333EA"/>
                <rect x="32" y="40" width="3" height="3" rx="0.5" fill="white"/>
                <rect x="37" y="40" width="3" height="3" rx="0.5" fill="white"/>
                <circle cx="50" cy="24" r="8" fill="#9333EA"/>
                <path d="M47 24h6M50 21v6" stroke="white" strokeWidth="1.8" strokeLinecap="round"/>
              </svg>
            </div>
            {/* タイトル */}
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">内覧へ！</p>
            <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">どの種類で日程調整しますか？</p>
            {/* 選択肢 */}
            <div className="flex flex-col gap-2.5">
              {/* 内覧誘導ボタン（ピッカー上部） */}
              <button
                type="button"
                onClick={() => {
                  setShowViewingPicker(false);
                  setViewingGuideProperties([{name:"",roomNumber:""},{name:"",roomNumber:""},{name:"",roomNumber:""}]);
                  setViewingGuideImagePreviews(["","",""]);
                  setViewingGuideOcrLoadings([false,false,false]);
                  setViewingGuideResult(null);
                  adaptedGreetingRef.current = null;
                  setViewingAdaptFeedbackSent(false);
                  setViewingAdaptFeedbackBad(false);
                  setViewingAdaptFeedbackComment("");
                  setShowViewingGuidePicker(true);
                }}
                className="flex items-center gap-3.5 rounded-2xl border-2 border-[#7C3AED] bg-[#FAF5FF] px-4 py-3.5 text-left transition active:bg-[#F3E8FF]"
              >
                <div className="shrink-0">
                  <svg width="36" height="36" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="36" cy="36" r="36" fill="#F3E8FF"/>
                    <path d="M36 20L50 30V52H22V30L36 20Z" fill="#E9D5FF" stroke="#7C3AED" strokeWidth="1.8" strokeLinejoin="round"/>
                    <path d="M29 38h5v10h-5zM38 38h5v10h-5z" fill="#7C3AED"/>
                    <circle cx="36" cy="28" r="3" fill="#7C3AED"/>
                    <path d="M44 20l4 4M28 20l-4 4" stroke="#7C3AED" strokeWidth="1.5" strokeLinecap="round"/>
                  </svg>
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[14px] font-bold text-[#7C3AED]">内覧誘導</p>
                    <span className="rounded-full bg-[#7C3AED] px-1.5 py-0.5 text-[10px] font-bold text-white">NEW</span>
                  </div>
                  <p className="text-[11px] text-[#9CA3AF]">写真から物件名を読み取り・内覧誘導文をワンタップ生成</p>
                </div>
              </button>
              <div className="my-0.5 border-t border-[#E5E7EB]" />
              {([
                {
                  key: "通常" as const,
                  label: "内覧確定！（内覧日調整）",
                  desc: "カレンダーから日程を選択してAI生成",
                  icon: <><rect x="24" y="22" width="24" height="22" rx="3" stroke="#9333EA" strokeWidth="1.8"/><path d="M30 22v-4M42 22v-4M24 30h24" stroke="#9333EA" strokeWidth="1.8" strokeLinecap="round"/><path d="M29 38h4M39 38h4M29 44h4" stroke="#9333EA" strokeWidth="1.5" strokeLinecap="round"/></>
                },
                {
                  key: "退去予定物件" as const,
                  label: "退去予定物件（退去後の内覧日調整）",
                  desc: "退去予定物件として物件名・退去日を入力",
                  icon: <><path d="M36 20L50 30V52H22V30L36 20Z" stroke="#9333EA" strokeWidth="1.8" strokeLinejoin="round"/><path d="M30 44v-8h12v8" stroke="#9333EA" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/><path d="M26 30l10-7 10 7" stroke="#9333EA" strokeWidth="1.5" strokeLinecap="round"/><circle cx="36" cy="25" r="3" fill="#E9D5FF" stroke="#9333EA" strokeWidth="1.5"/></>
                },
                {
                  key: "内覧日指定あり" as const,
                  label: "内覧日指定あり（お客様から）",
                  desc: "お客様から届いた日付で時間を調整",
                  icon: <><rect x="24" y="22" width="24" height="22" rx="3" stroke="#9333EA" strokeWidth="1.8"/><path d="M30 22v-4M42 22v-4M24 30h24" stroke="#9333EA" strokeWidth="1.8" strokeLinecap="round"/><path d="M30 38l4 4 8-8" stroke="#9333EA" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></>
                },
                {
                  key: "日程変更" as const,
                  label: "日程変更",
                  desc: "内覧日程の変更をお客様にお伝えする",
                  icon: <><rect x="24" y="22" width="24" height="22" rx="3" stroke="#9333EA" strokeWidth="1.8"/><path d="M30 22v-4M42 22v-4M24 30h24" stroke="#9333EA" strokeWidth="1.8" strokeLinecap="round"/><path d="M33 36l-3 3 3 3M39 36l3 3-3 3" stroke="#9333EA" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></>
                },
              ]).map(({ key, label, desc, icon }) => {
                const isSuggested = suggestedViewingMode === key;
                return (
                <button
                  key={key}
                  onClick={() => {
                    // 予測 vs 実選択をログ（学習ループ）
                    if (suggestedViewingMode && selectedConversation?.id && selectedConversation?.status) {
                      fetch("/api/learn-action-patterns", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          action: "log",
                          conversation_status: selectedConversation.status,
                          action_type: "viewing_invite_submode",
                          predicted_action: `viewing_invite:${suggestedViewingMode}`,
                          source: key === suggestedViewingMode ? "prediction_accepted" : "prediction_bypassed",
                          conversation_id: selectedConversation.id,
                          customer_msg_summary: key,
                        }),
                      }).catch(() => {});
                    }
                    setShowViewingPicker(false);
                    if (key === "退去予定物件") {
                      setAixInitViewingVacancy(true);
                      setAixInitViewingSpecific(false);
                      setAixInitViewingReschedule(false);
                    } else if (key === "内覧日指定あり") {
                      setAixInitViewingSpecific(true);
                      setAixInitViewingVacancy(false);
                      setAixInitViewingReschedule(false);
                    } else if (key === "日程変更") {
                      setAixInitViewingReschedule(true);
                      setAixInitViewingVacancy(false);
                      setAixInitViewingSpecific(false);
                    } else {
                      setAixInitViewingVacancy(false);
                      setAixInitViewingSpecific(false);
                      setAixInitViewingReschedule(false);
                    }
                    openAixDirect("viewing_invite");
                  }}
                  className="flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition active:bg-[#F3E8FF] active:border-[#9333EA]"
                  style={isSuggested ? {
                    border: "2px solid #9333EA",
                    background: "#FAF5FF",
                    boxShadow: "0 0 0 3px #9333EA22",
                  } : {
                    border: "1px solid #E5E7EB",
                    background: "#FAFAFA",
                  }}
                >
                  <div className="shrink-0">
                    <svg width="36" height="36" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <circle cx="36" cy="36" r="36" fill="#F3E8FF"/>
                      {icon}
                    </svg>
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-[14px] font-semibold text-[#111827]">{label}</p>
                      {isSuggested && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0" style={{ background: "#9333EA" }}>おすすめ</span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#9CA3AF]">{desc}</p>
                  </div>
                </button>
                );
              })}
            </div>
            <button
              onClick={() => { setShowViewingPicker(false); setActiveAixFlow(null); }}
              className="mt-4 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
      )}

      {/* 内覧誘導ピッカー */}
      {showViewingGuidePicker && (() => {
        const conv = selectedConversation;
        // 2026-10-20（P1 979a4c55）内覧誘導の名前は会話の呼び名（LINE の表示名をそのまま「〇〇さん」にしない・無ければ名前なし）
        const custName = preferredCustomerName || "";
        const recentMsgs = (conv?.messages ?? []).slice(-10).map(m => ({ sender: m.sender, text: m.text ?? "" }));

        const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const idx = viewingGuideUploadIdxRef.current;
          setViewingGuideResult(null);
          const reader = new FileReader();
          reader.onload = async (ev) => {
            const dataUrl = ev.target?.result as string;
            setViewingGuideImagePreviews(prev => { const n = [...prev]; n[idx] = dataUrl; return n; });
            const base64 = dataUrl.split(",")[1];
            const mediaType = dataUrl.split(";")[0].split(":")[1] || "image/jpeg";
            setViewingGuideOcrLoadings(prev => { const n = [...prev]; n[idx] = true; return n; });
            try {
              const ocrRes = await fetch("/api/aix/viewing-guide", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "ocr_name", image: { base64, mediaType } }),
              });
              const ocrData = await ocrRes.json() as { ok: boolean; propertyName?: string; roomNumber?: string };
              if (ocrData.ok) {
                setViewingGuideProperties(prev => {
                  const n = [...prev];
                  if (!n[idx]) n[idx] = { name: "", roomNumber: "" };
                  if (ocrData.propertyName) n[idx] = { ...n[idx], name: ocrData.propertyName! };
                  if (ocrData.roomNumber) n[idx] = { ...n[idx], roomNumber: ocrData.roomNumber! };
                  return n;
                });
              }
            } catch { /* OCR失敗は無視 */ } finally {
              setViewingGuideOcrLoadings(prev => { const n = [...prev]; n[idx] = false; return n; });
            }
          };
          reader.readAsDataURL(file);
          // input値をリセット（同じファイルを再選択可能にする）
          e.target.value = "";
        };

        const handleAnalyze = async () => {
          setViewingGuideLoading(true);
          setViewingGuideResult(null);
          adaptedGreetingRef.current = null;
          setViewingAdaptFeedbackSent(false);
          setViewingAdaptFeedbackBad(false);
          setViewingAdaptFeedbackComment("");
          try {
            const validProps = viewingGuideProperties.filter(p => p.name.trim());
            const res = await fetch("/api/aix/viewing-guide", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "analyze",
                properties: validProps,
                customerName: custName,
              }),
            });
            const data = await res.json() as { ok: boolean; type?: string; vacateDate?: string; text?: string; status?: string };
            if (data.ok && data.text) {
              setViewingGuideResult({
                type: data.status === "vacating" ? "vacating" : "available",
                vacateDate: data.vacateDate ?? "",
                text: data.text,
              });
            }
          } finally {
            setViewingGuideLoading(false);
          }
        };

        const handleAdapt = async () => {
          if (!viewingGuideResult) return;
          setViewingGuideAdaptLoading(true);
          setViewingAdaptFeedbackSent(false);
          setViewingAdaptFeedbackBad(false);
          try {
            const res = await fetch("/api/aix/viewing-guide", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "adapt",
                baseText: viewingGuideResult.text,
                customerName: custName,
                recentMessages: recentMsgs,
              }),
            });
            const data = await res.json() as { ok: boolean; text?: string };
            if (data.ok && data.text) {
              setViewingGuideResult(prev => prev ? { ...prev, text: data.text! } : prev);
              // H1: adapt結果（手修正前）を保持 → 送信時に差分学習へ渡す
              adaptedGreetingRef.current = data.text;
            }
          } finally {
            setViewingGuideAdaptLoading(false);
          }
        };

        const sendAdaptFeedback = async (rating: "good" | "bad") => {
          if (!adaptedGreetingRef.current || viewingAdaptFeedbackSending) return;
          setViewingAdaptFeedbackSending(true);
          const recentConvText = recentMsgs
            .map((m) => `${m.sender === "customer" ? "お客様" : "スタッフ"}: ${m.text}`)
            .join("\n");
          try {
            await fetch("/api/aix/adapt-feedback", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                adaptedText: adaptedGreetingRef.current,
                baseText: viewingGuideResult?.text ?? "",
                recentConversation: recentConvText,
                rating,
                comment: rating === "bad" ? viewingAdaptFeedbackComment : undefined,
                // 学習カテゴリのアクション別分離: このフローは内覧誘導挨拶（viewing-guide）の adapt
                actionType: "greeting_viewing",
                // 2026-09-27: テスト用の会話（YUMA）の評価は学習に入れない（サーバーで外す）
                conversationId: selectedConversation?.id ?? null,
              }),
            });
            setViewingAdaptFeedbackSent(true);
            setViewingAdaptFeedbackBad(false);
            setViewingAdaptFeedbackComment("");
          } catch {
            // サイレントに失敗
          } finally {
            setViewingAdaptFeedbackSending(false);
          }
        };

        const handleSend = async () => {
          if (!viewingGuideResult?.text || !conv) return;
          const sentText = viewingGuideResult.text;
          setShowViewingGuidePicker(false);
          setActiveAixFlow(null);
          await sendMessageText(sentText, undefined, false);
          // H1: 会話を合わせた内覧誘導挨拶の学習（adapt結果 vs 実送信文の差分学習 + AIX使用ログ）
          if (adaptedGreetingRef.current) {
            const recentCustomerMessage = [...(conv.messages ?? [])]
              .reverse()
              .find((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
              ?.text ?? "";
            void fetch("/api/save-reply-example", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                conversationId: conv.id,
                conversationState: "greeting_viewing",
                customerMessage: recentCustomerMessage || "（初回連絡）",
                sentReply: sentText,
                aiDraft: adaptedGreetingRef.current, // adapt結果（手修正前）
                skipNormalize: true,
                sentAt: new Date().toISOString(),
                entry_source: "aix_action",
                aix_action: "greeting_viewing",
              }),
            }).catch(() => {});
            void fetch("/api/log-aix-usage", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                conversation_id: conv.id,
                aix_type: "greeting_viewing",
                conversation_status: conv.status ?? null,
                generated_text: adaptedGreetingRef.current,
              }),
            }).catch(() => {});
            adaptedGreetingRef.current = null; // リセット
          }
        };

        return (
          <div
            className="fixed inset-0 z-[150] flex items-end justify-center bg-black/50"
            onClick={() => { setShowViewingGuidePicker(false); setActiveAixFlow(null); }}
          >
            <div
              className="w-full max-w-sm rounded-t-3xl bg-white px-5 pb-8 pt-6 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* ヘッダー */}
              <div className="mb-4 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F3E8FF]">
                  <svg width="18" height="18" viewBox="0 0 72 72" fill="none">
                    <path d="M36 20L50 30V52H22V30L36 20Z" fill="#E9D5FF" stroke="#7C3AED" strokeWidth="3" strokeLinejoin="round"/>
                    <path d="M29 38h5v10h-5zM38 38h5v10h-5z" fill="#7C3AED"/>
                    <circle cx="36" cy="28" r="3.5" fill="#7C3AED"/>
                  </svg>
                </div>
                <div>
                  <p className="text-[15px] font-bold text-[#111827]">内覧誘導</p>
                  <p className="text-[11px] text-[#9CA3AF]">写真から物件名を自動読み取り・内覧誘導文を生成</p>
                </div>
              </div>

              {/* 2026-10-06 竹内（チンシャン事例）: この会話で送った物件の候補（見積書作成と同じ材料・複数選べる）。押すと空いている枠に物件名・号室・資料の画像 */}
              <SentPropertyPicker
                conversationId={conv?.id}
                multiple
                selected={viewingGuideProperties.filter((p) => p.name.trim()).map((p) => ({ name: p.name, room: p.roomNumber || null }))}
                onToggle={(c, select) => {
                  const next = toggleCandidateInSlots(viewingGuideProperties, viewingGuideImagePreviews, c, select);
                  setViewingGuideProperties(next.slots);
                  setViewingGuideImagePreviews(next.images);
                  setViewingGuideOcrLoadings(next.slots.map(() => false));
                  setViewingGuideResult(null);
                }}
                onLoaded={(cands) => {
                  // お客様の発言（引用・名前・持ち込み）で決まった物件だけ先に入れる（枠が全部空の時だけ）
                  if (viewingGuideProperties.some((p) => p.name.trim())) return;
                  const p = preselectViewingCandidates(cands, { mode: "guide", customerText: latestCustomerTurnText((conv?.messages ?? []).map((m) => ({ sender: m.sender, text: m.text ?? "" }))), turnStartAt: latestCustomerTurnStartAt(conv?.messages ?? []) });
                  let slots = viewingGuideProperties, images = viewingGuideImagePreviews;
                  for (const c of cands.filter((x) => p.keys.includes(x.key))) ({ slots, images } = toggleCandidateInSlots(slots, images, c, true));
                  if (slots !== viewingGuideProperties) { setViewingGuideProperties(slots); setViewingGuideImagePreviews(images); setViewingGuideOcrLoadings(slots.map(() => false)); }
                }}
                accent="purple"
              />
              {/* 物件スロット（複数対応） */}
              <div className="mb-2">
                {viewingGuideProperties.map((prop, idx) => (
                  <div key={idx} className="mb-2 rounded-xl border border-[#E5E7EB] bg-[#FAFAFA] p-2">
                    {viewingGuideImagePreviews[idx] ? (
                      <div className="relative mb-2 overflow-hidden rounded-lg border border-[#E5E7EB]">
                        <img src={viewingGuideImagePreviews[idx]} alt="物件写真" className="max-h-14 w-full object-contain bg-white" />
                        <button
                          onClick={() => {
                            setViewingGuideImagePreviews(prev => { const n = [...prev]; n[idx] = ""; return n; });
                            setViewingGuideProperties(prev => { const n = [...prev]; n[idx] = {name:"",roomNumber:""}; return n; });
                            setViewingGuideResult(null);
                          }}
                          className="absolute right-1 top-1 rounded-full bg-black/50 px-2 py-0.5 text-[10px] font-bold text-white"
                        >変更</button>
                      </div>
                    ) : (
                      <button
                        onClick={() => { viewingGuideUploadIdxRef.current = idx; viewingGuideImageRef.current?.click(); }}
                        className="mb-2 flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-[#7C3AED]/30 py-1.5 text-[11px] font-semibold text-[#7C3AED] hover:bg-[#FAF5FF]"
                      >📷 写真を選択</button>
                    )}
                    <div className="flex items-center gap-1.5">
                      <input
                        value={prop.name}
                        onChange={(e) => { setViewingGuideProperties(prev => { const n = [...prev]; n[idx] = {...n[idx], name: e.target.value}; return n; }); setViewingGuideResult(null); }}
                        placeholder={viewingGuideOcrLoadings[idx] ? "読み取り中..." : `物件名${idx + 1}`}
                        className="min-w-0 flex-1 rounded-lg border border-[#d1d7db] bg-white px-2.5 py-1.5 text-sm outline-none focus:border-[#7C3AED]"
                      />
                      <input
                        value={prop.roomNumber}
                        onChange={(e) => { setViewingGuideProperties(prev => { const n = [...prev]; n[idx] = {...n[idx], roomNumber: e.target.value}; return n; }); setViewingGuideResult(null); }}
                        placeholder="号室"
                        className="w-16 rounded-lg border border-[#d1d7db] bg-white px-2.5 py-1.5 text-sm outline-none focus:border-[#7C3AED]"
                      />
                      {viewingGuideProperties.length > 1 && (
                        <button
                          onClick={() => {
                            setViewingGuideProperties(prev => prev.filter((_, i) => i !== idx));
                            setViewingGuideImagePreviews(prev => prev.filter((_, i) => i !== idx));
                            setViewingGuideOcrLoadings(prev => prev.filter((_, i) => i !== idx));
                            setViewingGuideResult(null);
                          }}
                          className="shrink-0 text-[#9CA3AF] text-lg leading-none"
                        >×</button>
                      )}
                    </div>
                  </div>
                ))}
                <button
                  onClick={() => {
                    setViewingGuideProperties(prev => [...prev, {name:"",roomNumber:""}]);
                    setViewingGuideImagePreviews(prev => [...prev, ""]);
                    setViewingGuideOcrLoadings(prev => [...prev, false]);
                  }}
                  className="mb-1 flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-[#7C3AED]/40 py-2 text-xs font-semibold text-[#7C3AED] hover:bg-[#FAF5FF]"
                >＋ 物件を追加</button>
              </div>
              <input ref={viewingGuideImageRef} type="file" accept="image/*" onChange={handleImageSelect} className="hidden" />

              {/* 判定ボタン */}
              {!viewingGuideResult && (
                <button
                  onClick={handleAnalyze}
                  disabled={viewingGuideLoading || !viewingGuideProperties.some(p => p.name.trim())}
                  className="mb-3 w-full rounded-xl bg-[#7C3AED] py-3 text-sm font-bold text-white disabled:opacity-40"
                >
                  {viewingGuideLoading ? (
                    <span className="flex items-center justify-center gap-2"><span className="inline-block animate-spin">⏳</span> AI作成中...</span>
                  ) : "✉️ 内覧文を作成"}
                </button>
              )}

              {/* 生成テキスト（メイン） */}
              {viewingGuideResult && (
                <div className="mb-3">
                  <textarea
                    value={viewingGuideResult.text}
                    onChange={(e) => setViewingGuideResult(prev => prev ? { ...prev, text: e.target.value } : prev)}
                    rows={4}
                    className="w-full resize-none rounded-xl border border-[#7C3AED]/40 bg-[#FAF5FF] px-3 py-2.5 text-sm leading-relaxed outline-none focus:border-[#7C3AED]"
                  />
                  <div className="mt-1 flex justify-end">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${viewingGuideResult.type === "available" ? "bg-emerald-100 text-emerald-700" : "bg-orange-100 text-orange-700"}`}>
                      {viewingGuideResult.type === "available" ? "✅ 内覧可能" : `🏚️ 退去予定${viewingGuideResult.vacateDate ? "（" + viewingGuideResult.vacateDate + "）" : ""}`}
                    </span>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button
                      onClick={handleAdapt}
                      disabled={viewingGuideAdaptLoading}
                      className="flex-1 rounded-xl border border-[#7C3AED] py-2.5 text-xs font-bold text-[#7C3AED] disabled:opacity-40"
                    >
                      {viewingGuideAdaptLoading ? "⏳ 調整中..." : "💬 会話を合わせる"}
                    </button>
                    <button
                      onClick={() => { setViewingGuideResult(null); }}
                      className="rounded-xl border border-[#d1d7db] px-4 py-2.5 text-xs font-bold text-[#54656f]"
                    >再作成</button>
                  </div>
                  {/* adapt結果へのフィードバック（adaptedGreetingRef.currentがある場合のみ） */}
                  {adaptedGreetingRef.current && !viewingAdaptFeedbackSent && (
                    <div className="mt-2">
                      {!viewingAdaptFeedbackBad ? (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-gray-400">会話を合わせた結果：</span>
                          <button
                            onClick={() => void sendAdaptFeedback("good")}
                            disabled={viewingAdaptFeedbackSending}
                            className="text-xs px-2 py-1 rounded-full bg-green-50 text-green-600 hover:bg-green-100 border border-green-200"
                          >👍 よかった</button>
                          <button
                            onClick={() => setViewingAdaptFeedbackBad(true)}
                            className="text-xs px-2 py-1 rounded-full bg-red-50 text-red-500 hover:bg-red-100 border border-red-200"
                          >👎 イマイチ</button>
                        </div>
                      ) : (
                        <div className="flex gap-2 items-center">
                          <input
                            type="text"
                            value={viewingAdaptFeedbackComment}
                            onChange={e => setViewingAdaptFeedbackComment(e.target.value)}
                            placeholder="どこが気になった？（任意）"
                            className="flex-1 min-w-0 text-xs border border-gray-300 rounded-lg px-2 py-1"
                            onKeyDown={e => { if (e.key === "Enter") void sendAdaptFeedback("bad"); }}
                          />
                          <button
                            onClick={() => void sendAdaptFeedback("bad")}
                            disabled={viewingAdaptFeedbackSending}
                            className="shrink-0 text-xs px-2 py-1 rounded-full bg-red-500 text-white hover:bg-red-600"
                          >送信</button>
                          <button onClick={() => setViewingAdaptFeedbackBad(false)} className="shrink-0 text-xs text-gray-400">キャンセル</button>
                        </div>
                      )}
                    </div>
                  )}
                  {viewingAdaptFeedbackSent && (
                    <div className="mt-1 text-xs text-green-600">✅ フィードバックを受け取りました。学習に活用します。</div>
                  )}
                  <button
                    onClick={handleSend}
                    className="mt-2 w-full rounded-xl bg-[#7C3AED] py-3 text-sm font-bold text-white"
                  >送る</button>
                </div>
              )}

              <button
                onClick={() => { setShowViewingGuidePicker(false); setActiveAixFlow(null); }}
                className="w-full py-2.5 text-[13px] text-[#9CA3AF]"
              >キャンセル</button>
            </div>
          </div>
        );
      })()}

      {/* 物件ピックアップした 種類選択ピッカー */}
      {showPropertySendPicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowPropertySendPicker(false); setActiveAixFlow(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#E8F5E9"/>
                <path d="M36 18L50 28V52H22V28L36 18Z" fill="#C8E6C9" stroke="#2E7D32" strokeWidth="1.5" strokeLinejoin="round"/>
                <rect x="30" y="38" width="12" height="14" rx="1.5" fill="#2E7D32"/>
                <rect x="32" y="40" width="3" height="3" rx="0.5" fill="white"/>
                <rect x="37" y="40" width="3" height="3" rx="0.5" fill="white"/>
                <path d="M28 28h16" stroke="#2E7D32" strokeWidth="1.5" strokeLinecap="round"/>
                <circle cx="50" cy="50" r="9" fill="#2E7D32"/>
                <path d="M46 50h8M50 46v8" stroke="white" strokeWidth="1.8" strokeLinecap="round"/>
              </svg>
            </div>
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">物件ピックアップした</p>
            <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">どの種類で送りますか？</p>
            <div className="flex flex-col gap-2.5">
              {([
                {
                  key: "normal" as const,
                  label: "初回まとめ",
                  desc: "新規のお客様への物件ピックアップ",
                  icon: <><rect x="24" y="24" width="24" height="24" rx="3" stroke="#2E7D32" strokeWidth="1.8"/><path d="M30 36h12M36 30v12" stroke="#2E7D32" strokeWidth="1.8" strokeLinecap="round"/></>
                },
                {
                  key: "new_arrival" as const,
                  label: "新着まとめ",
                  desc: "新着物件として強調してピックアップ",
                  icon: <><path d="M36 22l2.47 5.01 5.53.8-4 3.9.94 5.49L36 34.51l-4.94 2.69.94-5.49-4-3.9 5.53-.8z" stroke="#2E7D32" strokeWidth="1.8" strokeLinejoin="round"/><path d="M26 46h20" stroke="#2E7D32" strokeWidth="1.5" strokeLinecap="round"/></>
                },
                {
                  key: "widen" as const,
                  label: "条件広げまとめ",
                  desc: "家賃・地域・築年数などを少し広げてピックアップ",
                  icon: <><rect x="22" y="26" width="28" height="20" rx="3" stroke="#2E7D32" strokeWidth="1.8"/><path d="M28 36h16M28 41h10" stroke="#2E7D32" strokeWidth="1.5" strokeLinecap="round"/><path d="M46 32l4-4" stroke="#2E7D32" strokeWidth="1.5" strokeLinecap="round"/><path d="M46 28h4v4" stroke="#2E7D32" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></>
                },
                {
                  key: "alternative" as const,
                  label: "代替物件送り",
                  desc: "元の物件が空室なし→代替物件をAIが紹介文生成",
                  icon: <><path d="M28 44h16M36 26v18" stroke="#2E7D32" strokeWidth="1.8" strokeLinecap="round"/><path d="M30 32l6-6 6 6" stroke="#2E7D32" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/><circle cx="44" cy="30" r="8" fill="#E8F5E9" stroke="#2E7D32" strokeWidth="1.5"/><path d="M41 30l2 2 4-4" stroke="#2E7D32" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></>
                },
              ]).map(({ key, label, desc, icon }) => {
                const isSuggested = suggestedPropertySendMode === key;
                return (
                <button
                  key={key}
                  onClick={() => {
                    if (suggestedPropertySendMode && selectedConversation?.id && selectedConversation?.status) {
                      fetch("/api/learn-action-patterns", { method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "log", conversation_status: selectedConversation.status, action_type: "property_send_submode", predicted_action: `property_send:${suggestedPropertySendMode}`, source: key === suggestedPropertySendMode ? "prediction_accepted" : "prediction_bypassed", conversation_id: selectedConversation.id, customer_msg_summary: key }),
                      }).catch(() => {});
                    }
                    setShowPropertySendPicker(false);
                    setAixInitSendMode(key);
                    setAixInitialSendImages([]);
                    // 続き文（aix-template-generate）に送付文脈を届ける（resolvePropertySendContext用）
                    if (selectedConversation?.id) {
                      const PICKUP_LABELS: Record<string, string> = { normal: "初回まとめ", new_arrival: "新着まとめ", widen: "条件広げまとめ", alternative: "代替ピックアップ" };
                      lastPickupTypeByConvRef.current.set(selectedConversation.id, PICKUP_LABELS[key] ?? key);
                    }
                    aixMultiFileInputRef.current?.click();
                  }}
                  className="flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition active:bg-[#E8F5E9] active:border-[#2E7D32]"
                  style={isSuggested ? { border: "2px solid #2E7D32", background: "#F1F8E9", boxShadow: "0 0 0 3px #2E7D3222" } : { border: "1px solid #E5E7EB", background: "#FAFAFA" }}
                >
                  <div className="shrink-0">
                    <svg width="36" height="36" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <circle cx="36" cy="36" r="36" fill="#E8F5E9"/>
                      {icon}
                    </svg>
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-[14px] font-semibold text-[#111827]">{label}</p>
                      {isSuggested && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0" style={{ background: "#2E7D32" }}>おすすめ</span>}
                    </div>
                    <p className="text-[11px] text-[#9CA3AF]">{desc}</p>
                  </div>
                </button>
                );
              })}
              {/* 新着1件のみ：property_recommendation APIを使用（物件オススメAIで1件訴求） */}
              <button
                onClick={() => {
                  propertyPickerOpenFnRef.current = "withImage";
                  handlePropertyPickerSelect("新着1件");
                }}
                className="flex items-center gap-3.5 rounded-2xl border border-[#E5E7EB] bg-[#FAFAFA] px-4 py-3.5 text-left transition active:bg-[#E8F5E9] active:border-[#2E7D32]"
              >
                <div className="shrink-0">
                  <svg width="36" height="36" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="36" cy="36" r="36" fill="#E8F5E9"/>
                    <path d="M36 22l2.47 5.01 5.53.8-4 3.9.94 5.49L36 34.51l-4.94 2.69.94-5.49-4-3.9 5.53-.8z" stroke="#2E7D32" strokeWidth="1.8" strokeLinejoin="round"/>
                    <path d="M26 48h20" stroke="#2E7D32" strokeWidth="1.5" strokeLinecap="round"/>
                    <path d="M30 43h12" stroke="#2E7D32" strokeWidth="1.2" strokeLinecap="round"/>
                  </svg>
                </div>
                <div>
                  <p className="text-[14px] font-semibold text-[#111827]">新着1件のみ</p>
                  <p className="text-[11px] text-[#9CA3AF]">新着物件を1件だけ強調して送る（物件オススメAI使用）</p>
                </div>
              </button>
            </div>
            <button
              onClick={() => { setShowPropertySendPicker(false); setActiveAixFlow(null); }}
              className="mt-4 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
      )}

      {/* 見積書送る 1件/複数件ピッカー */}
      {showEstimatePicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowEstimatePicker(false); setActiveAixFlow(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#FFF3E0"/>
                <rect x="24" y="20" width="24" height="30" rx="3" fill="#FFE0B2" stroke="#FF9800" strokeWidth="1.5"/>
                <path d="M30 30h12M30 35h12M30 40h8" stroke="#FF9800" strokeWidth="1.5" strokeLinecap="round"/>
                <circle cx="50" cy="50" r="9" fill="#FF9800"/>
                <path d="M47 50h6M50 47v6" stroke="white" strokeWidth="1.8" strokeLinecap="round"/>
              </svg>
            </div>
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">見積書送る</p>
            <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">何件分の見積書を送りますか？</p>
            <div className="flex flex-col gap-2.5">
              {([
                {
                  key: "single" as const,
                  label: "1件",
                  desc: "1枚の見積書から初期費用テキストを生成",
                  icon: <><rect x="28" y="22" width="16" height="22" rx="2" stroke="#FF9800" strokeWidth="1.8"/><path d="M31 30h10M31 34h10M31 38h7" stroke="#FF9800" strokeWidth="1.5" strokeLinecap="round"/></>
                },
                {
                  key: "multi" as const,
                  label: "複数件",
                  desc: "①②③の見積書をまとめて1メッセージに",
                  icon: <><rect x="22" y="26" width="13" height="18" rx="2" stroke="#FF9800" strokeWidth="1.6"/><rect x="27" y="22" width="13" height="18" rx="2" fill="#FFF3E0" stroke="#FF9800" strokeWidth="1.6"/><rect x="32" y="18" width="13" height="18" rx="2" fill="#FFF3E0" stroke="#FF9800" strokeWidth="1.6"/><path d="M35 24h7M35 28h7M35 32h5" stroke="#FF9800" strokeWidth="1.3" strokeLinecap="round"/></>
                },
              ]).map(({ key, label, desc, icon }) => {
                const isSuggested = suggestedEstimateMode === key;
                return (
                <button
                  key={key}
                  onClick={() => {
                    if (suggestedEstimateMode && selectedConversation?.id && selectedConversation?.status) {
                      fetch("/api/learn-action-patterns", { method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "log", conversation_status: selectedConversation.status, action_type: "estimate_submode", predicted_action: `estimate:${suggestedEstimateMode}`, source: key === suggestedEstimateMode ? "prediction_accepted" : "prediction_bypassed", conversation_id: selectedConversation.id, customer_msg_summary: key }),
                      }).catch(() => {});
                    }
                    setShowEstimatePicker(false);
                    setAixInitEstimateMulti(key === "multi");
                    // 2026-12-06 作業員A（NEXT_PUBLIC_AIX_PROPERTY_CHOICE 既定 off）: on の時は1件でも先に画像を選ばせず AIX を開く（中で AIX ツールの物件から選べる・画像の追加もできる）
                    if (key === "single" && (process.env.NEXT_PUBLIC_AIX_PROPERTY_CHOICE ?? "").trim().toLowerCase() !== "on") { openAixWithImagePicker("estimate_sheet"); } else { openAixDirect("estimate_sheet"); }
                  }}
                  className="flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition active:bg-[#FFF3E0] active:border-[#FF9800]"
                  style={isSuggested ? { border: "2px solid #FF9800", background: "#FFF8E7", boxShadow: "0 0 0 3px #FF980022" } : { border: "1px solid #E5E7EB", background: "#FAFAFA" }}
                >
                  <div className="shrink-0">
                    <svg width="36" height="36" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <circle cx="36" cy="36" r="36" fill="#FFF3E0"/>
                      {icon}
                    </svg>
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-[14px] font-semibold text-[#111827]">{label}</p>
                      {isSuggested && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0" style={{ background: "#FF9800" }}>おすすめ</span>}
                    </div>
                    <p className="text-[11px] text-[#9CA3AF]">{desc}</p>
                  </div>
                </button>
                );
              })}
            </div>
            {/* 2026-10-01 竹内「見積書きかれたら…押したら見積書のツールのところに連携」: 見積書がまだ無い時はツールで作る
                （会話のお部屋・資料・AD をセットして開く。作ったらツールの「AIX にセットして LINE へ」でここに戻る） */}
            {selectedConversation?.id && (
              <a href={buildEstimateHref(selectedConversation.id)}
                onClick={() => setShowEstimatePicker(false)}
                className="mt-3 flex items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-[#FF9800] bg-[#FFF8E7] px-4 py-3 text-[13px] font-bold text-[#E65100] active:opacity-70">
                🧾 見積書をまだ作っていない → 見積書ツールで作る（物件セット済み）
              </a>
            )}
            <button
              onClick={() => { setShowEstimatePicker(false); setActiveAixFlow(null); }}
              className="mt-4 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
      )}

      {/* 申込へ！ 申込誘導/申込確定ピッカー */}
      {showApplicationPicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowApplicationPicker(false); setActiveAixFlow(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#FFEBEE"/>
                <rect x="22" y="18" width="28" height="36" rx="3" fill="#FFCDD2" stroke="#E53935" strokeWidth="1.5"/>
                <path d="M28 28h16M28 34h16M28 40h10" stroke="#E53935" strokeWidth="1.5" strokeLinecap="round"/>
                <path d="M44 44l5 5M49 44l-5 5" stroke="#E53935" strokeWidth="1.8" strokeLinecap="round"/>
                <circle cx="50" cy="22" r="8" fill="#E53935"/>
                <path d="M47 22l2 2 4-4" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">申込へ！</p>
            <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">どちらのパターンで送りますか？</p>
            <div className="flex flex-col gap-2.5">
              {([
                {
                  key: "push" as const,
                  label: "申込誘導",
                  desc: "お申込みを後押しするメッセージを生成",
                  accentColor: "#E53935",
                  bgColor: "#FFF5F5",
                  circleFill: "#FFEBEE",
                  icon: <><rect x="24" y="22" width="24" height="28" rx="3" stroke="#E53935" strokeWidth="1.8"/><path d="M30 30h12M30 36h12M30 42h7" stroke="#E53935" strokeWidth="1.5" strokeLinecap="round"/><path d="M40 18l4 4-4 4" stroke="#E53935" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></>
                },
                {
                  key: "confirm" as const,
                  label: "申込確定",
                  desc: "お申込み確定のご連絡をするメッセージ",
                  accentColor: "#16A34A",
                  bgColor: "#F0FDF4",
                  circleFill: "#DCFCE7",
                  icon: <><rect x="24" y="22" width="24" height="28" rx="3" stroke="#16A34A" strokeWidth="1.8"/><path d="M30 38l4 4 8-8" stroke="#16A34A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></>
                },
                {
                  key: "format" as const,
                  label: "申込フォーマット送る",
                  desc: "申込書フォーマットをLINEで送信",
                  accentColor: "#7C3AED",
                  bgColor: "#F5F3FF",
                  circleFill: "#EDE9FE",
                  icon: <><rect x="24" y="20" width="24" height="32" rx="3" stroke="#7C3AED" strokeWidth="1.8"/><path d="M30 28h12M30 34h12M30 40h7" stroke="#7C3AED" strokeWidth="1.5" strokeLinecap="round"/><path d="M44 44l5 5M49 44l-5 5" stroke="#7C3AED" strokeWidth="1.8" strokeLinecap="round"/></>
                },
                {
                  key: "docs_request" as const,
                  label: "書類依頼",
                  desc: "不足書類の確認・依頼",
                  accentColor: "#D97706",
                  bgColor: "#FFFBEB",
                  circleFill: "#FEF3C7",
                  icon: <><rect x="24" y="20" width="24" height="32" rx="3" stroke="#D97706" strokeWidth="1.8"/><path d="M30 28h12M30 34h12M30 40h8" stroke="#D97706" strokeWidth="1.5" strokeLinecap="round"/><circle cx="47" cy="45" r="6" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.5"/><path d="M47 42v4M47 47.5v1" stroke="#D97706" strokeWidth="1.8" strokeLinecap="round"/></>
                },
              ]).map(({ key, label, desc, accentColor, bgColor, circleFill, icon }) => {
                const isSuggested = suggestedAppMode === key;
                return (
                <button
                  key={key}
                  onClick={() => {
                    if (suggestedAppMode && selectedConversation?.id && selectedConversation?.status) {
                      fetch("/api/learn-action-patterns", { method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "log", conversation_status: selectedConversation.status, action_type: "application_submode", predicted_action: `application:${suggestedAppMode}`, source: key === suggestedAppMode ? "prediction_accepted" : "prediction_bypassed", conversation_id: selectedConversation.id, customer_msg_summary: key }),
                      }).catch(() => {});
                    }
                    setShowApplicationPicker(false);
                    setAixInitAppSubMode(key);
                    openAixDirect("application_push");
                  }}
                  className="flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition"
                  style={isSuggested ? { border: `2px solid ${accentColor}`, background: bgColor, boxShadow: `0 0 0 3px ${accentColor}22` } : { border: "1px solid #E5E7EB", background: "#FAFAFA" }}
                >
                  <div className="shrink-0">
                    <svg width="36" height="36" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <circle cx="36" cy="36" r="36" fill={circleFill}/>
                      {icon}
                    </svg>
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-[14px] font-semibold text-[#111827]">{label}</p>
                      {isSuggested && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0" style={{ background: accentColor }}>おすすめ</span>}
                    </div>
                    <p className="text-[11px] text-[#9CA3AF]">{desc}</p>
                  </div>
                </button>
                );
              })}
            </div>
            <button
              onClick={() => { setShowApplicationPicker(false); setActiveAixFlow(null); }}
              className="mt-4 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
      )}

      {/* 完了した ピッカー */}
      {showCompletePicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => setShowCompletePicker(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#E8F5E9"/>
                <path d="M20 37l12 12L52 24" stroke="#4CAF50" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">完了した</p>
            <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">どちらの完了ですか？</p>
            <div className="flex flex-col gap-3">
              <button
                disabled={statusSaving}
                onClick={async () => {
                  setShowCompletePicker(false);
                  await updateConversationStatus("applying");
                }}
                className="flex items-center gap-4 rounded-2xl border border-[#E5E7EB] bg-[#FFFBEB] px-4 py-4 text-left transition active:opacity-80 disabled:opacity-40"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FEF3C7]">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="4" y="3" width="16" height="20" rx="2" stroke="#D97706" strokeWidth="2"/><path d="M8 8h8M8 12h8M8 16h5" stroke="#D97706" strokeWidth="1.8" strokeLinecap="round"/></svg>
                </div>
                <div>
                  <p className="text-[16px] font-bold text-[#111827]">申込完了</p>
                  <p className="text-[12px] text-[#9CA3AF]">ステータスを「申込」に変更</p>
                </div>
              </button>
              <button
                disabled={statusSaving}
                onClick={async () => {
                  setShowCompletePicker(false);
                  await updateConversationStatus("closed_won");
                }}
                className="flex items-center gap-4 rounded-2xl border-2 border-[#4CAF50] bg-[#F0FDF4] px-4 py-4 text-left transition active:opacity-80 disabled:opacity-40"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#DCFCE7]">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 17l-6.2 4.3 2.4-7.4L2 9.4h7.6z" fill="#16A34A"/></svg>
                </div>
                <div>
                  <p className="text-[16px] font-bold text-[#16A34A]">契約完了</p>
                  <p className="text-[12px] text-[#9CA3AF]">ステータスを「ご成約」に変更</p>
                </div>
              </button>
            </div>
            <button
              onClick={() => setShowCompletePicker(false)}
              className="mt-5 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
      )}

      {/* 追客する 種類選択ピッカー */}
      {showFollowupPicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowFollowupPicker(false); setActiveAixFlow(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#F3E8FF"/>
                <path d="M22 52V26l14-10 14 10v26H22z" fill="#E9D5FF" stroke="#8E24AA" strokeWidth="1.5" strokeLinejoin="round"/>
                <path d="M30 52V38h12v14" stroke="#8E24AA" strokeWidth="1.5" strokeLinejoin="round"/>
                <circle cx="50" cy="22" r="9" fill="#8E24AA"/>
                <path d="M46 22l3 3 5-5" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">追客する</p>
            <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">どの種類の追客を送りますか？</p>
            <div className="flex flex-col gap-2.5">
              {([
                {
                  key: "apply_push" as const,
                  label: "申込について催促",
                  desc: "申込誘導と同じ内容のメッセージを生成",
                  accentColor: "#E53935",
                  bgColor: "#FFF5F5",
                  circleFill: "#FFEBEE",
                  icon: <><rect x="24" y="22" width="24" height="28" rx="3" stroke="#E53935" strokeWidth="1.8"/><path d="M30 30h12M30 36h12M30 42h7" stroke="#E53935" strokeWidth="1.5" strokeLinecap="round"/><path d="M40 18l4 4-4 4" stroke="#E53935" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></>
                },
                {
                  key: "apply_supplement" as const,
                  label: "申込補足情報について催促",
                  desc: "不足書類・補足情報の提出をアナウンス",
                  accentColor: "#D97706",
                  bgColor: "#FFFBEB",
                  circleFill: "#FEF3C7",
                  icon: <><rect x="24" y="20" width="24" height="32" rx="3" stroke="#D97706" strokeWidth="1.8"/><path d="M30 28h12M30 34h12M30 40h8" stroke="#D97706" strokeWidth="1.5" strokeLinecap="round"/><circle cx="47" cy="45" r="6" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.5"/><path d="M47 42v4M47 47.5v1" stroke="#D97706" strokeWidth="1.8" strokeLinecap="round"/></>
                },
                {
                  key: "search_continue" as const,
                  label: "物件探し継続中か催促",
                  desc: "新着物件を添えてお部屋探しの継続を確認",
                  accentColor: "#16A34A",
                  bgColor: "#F0FDF4",
                  circleFill: "#DCFCE7",
                  icon: <><path d="M36 20L50 30V52H22V30L36 20Z" stroke="#16A34A" strokeWidth="1.8" strokeLinejoin="round"/><path d="M29 38h5v10h-5zM38 38h5v10h-5z" fill="#16A34A"/><circle cx="36" cy="27" r="3" fill="#16A34A"/><path d="M30 30l6-4 6 4" stroke="#16A34A" strokeWidth="1.3" strokeLinecap="round"/></>
                },
              ]).map(({ key, label, desc, accentColor, bgColor, circleFill, icon }) => (
                <button
                  key={key}
                  onClick={() => {
                    setShowFollowupPicker(false);
                    if (key === "apply_push") {
                      setAixInitAppSubMode("push");
                      setActiveAixFlow("application_push");
                      setAixInitAutoConvMatch(true);
                      openAixDirect("application_push");
                    } else {
                      setAixInitFollowupSubMode(key);
                      openAixDirect("followup_revive");
                    }
                  }}
                  className="flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition active:opacity-80"
                  style={{ border: "1px solid #E5E7EB", background: "#FAFAFA" }}
                >
                  <div className="shrink-0">
                    <svg width="36" height="36" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <circle cx="36" cy="36" r="36" fill={circleFill}/>
                      {icon}
                    </svg>
                  </div>
                  <div className="flex-1">
                    <p className="text-[14px] font-semibold text-[#111827]">{label}</p>
                    <p className="text-[11px] text-[#9CA3AF]">{desc}</p>
                  </div>
                </button>
              ))}
            </div>
            <button
              onClick={() => { setShowFollowupPicker(false); setActiveAixFlow(null); }}
              className="mt-4 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
      )}

      {/* 挨拶（内覧前・内覧後）ピッカー */}
      {showGreetingViewingPicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowGreetingViewingPicker(false); setActiveAixFlow(null); setGreetingViewingMode(null); setGreetingViewingDate(""); setGreetingViewingTime(""); setGreetingViewingAfterType(null); setGreetingViewingConfirmType(null); setGreetingViewingSearchType(null); setGreetingViewingPropertyInput(""); setGreetingViewingFreeword(""); setGreetingViewingReport(""); setGreetingViewingTaps({}); setGreetingViewingReportSaved(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex justify-center">
              <svg width="60" height="60" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#E0F2F1"/>
                <path d="M22 44c0-7.732 6.268-14 14-14s14 6.268 14 14" stroke="#00796B" strokeWidth="1.8" strokeLinecap="round"/>
                <circle cx="36" cy="24" r="8" fill="#B2DFDB" stroke="#00796B" strokeWidth="1.5"/>
                <path d="M28 54h16M36 44v10" stroke="#00796B" strokeWidth="1.8" strokeLinecap="round"/>
                <circle cx="50" cy="22" r="9" fill="#00796B"/>
                <path d="M46 22l3 3 5-5" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>

            {/* Step 1: 前/後 選択 */}
            {!greetingViewingMode && (
              <>
                <p className="mb-1 text-center text-[19px] font-bold text-[#111827]">挨拶</p>
                <p className="mb-5 text-center text-[13px] text-[#6B7280]">内覧前・後どちらの挨拶ですか？</p>
                <div className="flex gap-2.5 mb-4">
                  {([
                    { key: "before" as const, label: "内覧前", desc: "当日・前日の挨拶" },
                    { key: "after" as const, label: "内覧後", desc: "内覧終了後の挨拶" },
                  ]).map(({ key, label, desc }) => {
                    const isSuggested = suggestedGreetingMode === key;
                    return (
                    <button
                      key={key}
                      onClick={() => {
                        if (suggestedGreetingMode && selectedConversation?.id && selectedConversation?.status) {
                          fetch("/api/learn-action-patterns", { method: "POST", headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "log", conversation_status: selectedConversation.status, action_type: "greeting_submode", predicted_action: `greeting:${suggestedGreetingMode}`, source: key === suggestedGreetingMode ? "prediction_accepted" : "prediction_bypassed", conversation_id: selectedConversation.id, customer_msg_summary: key }),
                          }).catch(() => {});
                        }
                        setGreetingViewingMode(key);
                        if (key === "before") void autoFillGreetingDateTime();
                        if (key === "after" && selectedConversation?.id) void prefillGreetingViewingReport(selectedConversation.id);
                      }}
                      className="flex-1 rounded-2xl px-3 py-4 text-center transition-all active:bg-teal-50"
                      style={isSuggested ? { border: "2px solid #00796B", background: "#E0F2F1", boxShadow: "0 0 0 3px #00796B22" } : { border: "2px solid #E5E7EB", background: "#FAFAFA" }}
                    >
                      <div className="text-[15px] font-bold text-[#111827]">{label}</div>
                      <div className="text-[10px] mt-0.5" style={{ color: isSuggested ? "#00796B" : "#9CA3AF" }}>{isSuggested ? "おすすめ" : desc}</div>
                    </button>
                    );
                  })}
                </div>
                <button onClick={() => { setShowGreetingViewingPicker(false); setActiveAixFlow(null); }} className="mt-1 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60">キャンセル</button>
              </>
            )}

            {/* Step 2a: 内覧前 → 日時入力 */}
            {greetingViewingMode === "before" && (
              <>
                <p className="mb-1 text-center text-[18px] font-bold text-[#111827]">内覧前の挨拶</p>
                <div className="mb-4 rounded-2xl border border-[#E5E7EB] bg-[#F8FFFE] px-4 py-3 mt-4">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[11px] font-bold text-[#00796B]">日時を入力するとアナウンスが自動化されます</p>
                    {greetingViewingAutoFilling && (
                      <span className="text-[10px] text-[#00796B] animate-pulse">📅 読み取り中…</span>
                    )}
                    {!greetingViewingAutoFilling && (greetingViewingDate || greetingViewingTime) && (
                      <span className="text-[10px] text-[#00796B]">✓ 自動入力</span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <p className="mb-1 text-[10px] text-[#6B7280]">内覧日</p>
                      <input type="date" value={greetingViewingDate} onChange={(e) => setGreetingViewingDate(e.target.value)} disabled={greetingViewingAutoFilling} className="w-full rounded-xl border border-[#D1D5DB] px-2.5 py-2 text-[13px] focus:border-teal-400 focus:outline-none disabled:opacity-50" />
                    </div>
                    <div className="w-[100px]">
                      <p className="mb-1 text-[10px] text-[#6B7280]">時間（任意）</p>
                      <input type="time" value={greetingViewingTime} onChange={(e) => setGreetingViewingTime(e.target.value)} disabled={greetingViewingAutoFilling} className="w-full rounded-xl border border-[#D1D5DB] px-2.5 py-2 text-[13px] focus:border-teal-400 focus:outline-none disabled:opacity-50" />
                    </div>
                  </div>
                </div>
                <button onClick={handleGreetingViewingGenerate} disabled={greetingViewingGenerating || greetingViewingAutoFilling} className="w-full rounded-2xl bg-teal-600 py-3.5 text-[15px] font-bold text-white transition active:opacity-80 disabled:opacity-40">
                  {greetingViewingGenerating ? "生成中…" : "生成する"}
                </button>
                <button onClick={() => setGreetingViewingMode(null)} className="mt-3 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60">← 戻る</button>
              </>
            )}

            {/* Step 2b: 内覧後 → 4択 */}
            {greetingViewingMode === "after" && !greetingViewingAfterType && (
              <>
                <p className="mb-1 text-center text-[18px] font-bold text-[#111827]">内覧後の挨拶</p>
                {/* 2026-09-15 竹内（yasuki 事例）: 内覧に行ったスタッフが分かったことを残す（お客様には送らない・この後の返信・AIX・ブレインの前提） */}
                <div className="mt-3 mb-4 rounded-2xl border border-[#B2DFDB] bg-[#F3FBFA] px-3.5 py-3">
                  <p className="text-[12px] font-bold text-[#00796B]">内覧の内容（内覧に行ったスタッフが分かったこと）</p>
                  <p className="mt-0.5 mb-2 text-[10.5px] leading-snug text-[#4B6B67]">お客様には送られません。この後の返信・AIX・ブレインが前提として使います</p>
                  {/* 2026-10-14（37af1885 取りこぼしの無い設計）: 内覧の結果をタップで（入れなくても挨拶は送れる） */}
                  {staffCaptureUiEnabled() && (() => {
                    const chip = (on: boolean) => `rounded-full border px-2.5 py-1 text-[11.5px] font-bold transition ${on ? "border-[#00796B] bg-[#00796B] text-white" : "border-[#B2DFDB] bg-white text-[#00796B]"}`;
                    const toggle = (k: "likes" | "concerns" | "next", v: string) => setGreetingViewingTaps((t) => { const cur = t[k] ?? []; return { ...t, [k]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] }; });
                    const groups: Array<{ k: "likes" | "concerns" | "next"; label: string; opts: readonly string[] }> = [
                      { k: "likes", label: "気に入った点", opts: VIEWING_LIKE_OPTIONS },
                      { k: "concerns", label: "気になった点", opts: VIEWING_CONCERN_OPTIONS },
                      { k: "next", label: "次の動き", opts: VIEWING_NEXT_OPTIONS },
                    ];
                    return (
                      <div className="mb-2 flex flex-col gap-2">
                        <div>
                          <p className="mb-1 text-[11px] font-bold text-[#374151]">内覧の結果</p>
                          <div className="flex flex-wrap gap-1.5">
                            {VIEWING_MOOD_OPTIONS.map((m) => (
                              <button key={m} type="button" className={chip(greetingViewingTaps.mood === m)}
                                onClick={() => setGreetingViewingTaps((t) => ({ ...t, mood: t.mood === m ? null : m }))}>{m}</button>
                            ))}
                          </div>
                        </div>
                        {groups.map((g) => (
                          <div key={g.k}>
                            <p className="mb-1 text-[11px] font-bold text-[#374151]">{g.label}<span className="font-normal text-[#9CA3AF]">（複数可）</span></p>
                            <div className="flex flex-wrap gap-1.5">
                              {g.opts.map((v) => (
                                <button key={v} type="button" className={chip((greetingViewingTaps[g.k] ?? []).includes(v))} onClick={() => toggle(g.k, v)}>{v}</button>
                              ))}
                            </div>
                          </div>
                        ))}
                        <p className="text-[10.5px] text-[#4B6B67]">足りない事（誰が決めるか・気に入った部屋・細かい事情）は下に書いてください</p>
                      </div>
                    );
                  })()}
                  <textarea
                    value={greetingViewingReport}
                    onChange={(e) => setGreetingViewingReport(e.target.value)}
                    placeholder={"例: サウスゲート502を気に入っている。契約は息子様（代理契約・管理会社OK）。息子様に確認してから夕方にお客様から返事。駐車場の空きを気にしている"}
                    rows={4}
                    maxLength={600}
                    className="w-full rounded-xl border border-[#D1D5DB] bg-white px-3 py-2.5 text-[13px] leading-relaxed focus:border-teal-400 focus:outline-none resize-none"
                  />
                  {greetingViewingReportSaved && (staffCaptureUiEnabled() ? composeViewingReport(greetingViewingTaps, greetingViewingReport).trim() : greetingViewingReport.trim()) === greetingViewingReportSaved && (
                    <p className="mt-1 text-[10.5px] text-[#00796B]">✓ 保存済みの内容です（書き換えると保存し直します）</p>
                  )}
                </div>
                <p className="mb-2 text-center text-[12px] text-[#6B7280]">内覧後の状況を選んでください</p>
                <div className="flex flex-col gap-2 mb-4">
                  {([
                    { key: "apply" as const, label: "申込", desc: "お申込みでお部屋を抑える", color: "#1565C0" },
                    { key: "apply_guide" as const, label: "申込誘導", desc: "気に入ったら申込みを促す", color: "#7B1FA2" },
                    { key: "confirm" as const, label: "確認事項を確認した", desc: "見積書 or フリーワードで送る", color: "#E65100" },
                    { key: "search" as const, label: "引き続き物件探す", desc: "新着・条件広げる・条件変更", color: "#2E7D32" },
                  ]).map(({ key, label, desc, color }) => (
                    <button key={key} onClick={() => setGreetingViewingAfterType(key)}
                      className="flex items-center gap-3 rounded-2xl border border-[#E5E7EB] bg-[#FAFAFA] px-4 py-3.5 text-left transition active:bg-gray-100">
                      <span className="w-1.5 self-stretch rounded-full flex-shrink-0" style={{ background: color }} />
                      <div>
                        <div className="text-[14px] font-bold text-[#111827]">{label}</div>
                        <div className="text-[11px] text-[#6B7280] mt-0.5">{desc}</div>
                      </div>
                    </button>
                  ))}
                </div>
                <button onClick={() => setGreetingViewingMode(null)} className="w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60">← 戻る</button>
              </>
            )}

            {/* Step 3a: 申込 / 申込誘導 → 物件名入力 */}
            {greetingViewingMode === "after" && (greetingViewingAfterType === "apply" || greetingViewingAfterType === "apply_guide") && (
              <>
                <p className="mb-1 text-center text-[18px] font-bold text-[#111827]">{greetingViewingAfterType === "apply" ? "申込" : "申込誘導"}</p>
                <div className="mt-4 mb-4">
                  <p className="mb-1.5 text-[12px] font-bold text-[#374151]">物件名・号室（任意）</p>
                  <input
                    type="text"
                    value={greetingViewingPropertyInput}
                    onChange={(e) => setGreetingViewingPropertyInput(e.target.value)}
                    placeholder="例: ファーストプレイス國田 302号室"
                    className="w-full rounded-xl border border-[#D1D5DB] px-3 py-2.5 text-[13px] focus:border-teal-400 focus:outline-none"
                  />
                </div>
                <button onClick={handleGreetingViewingGenerate} disabled={greetingViewingGenerating} className="w-full rounded-2xl bg-teal-600 py-3.5 text-[15px] font-bold text-white transition active:opacity-80 disabled:opacity-40">
                  {greetingViewingGenerating ? "生成中…" : "生成する"}
                </button>
                <button onClick={() => setGreetingViewingAfterType(null)} className="mt-3 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60">← 戻る</button>
              </>
            )}

            {/* Step 3b: 確認事項 → 見積書 or フリーワード */}
            {greetingViewingMode === "after" && greetingViewingAfterType === "confirm" && !greetingViewingConfirmType && (
              <>
                <p className="mb-1 text-center text-[18px] font-bold text-[#111827]">確認事項を確認した</p>
                <p className="mb-4 text-center text-[12px] text-[#6B7280]">何を送りますか？</p>
                <div className="flex gap-2.5 mb-4">
                  {([
                    { key: "estimate" as const, label: "初期費用見積書", desc: "御見積書と一緒に送る" },
                    { key: "freeword" as const, label: "フリーワード", desc: "自由入力でメッセージ" },
                  ]).map(({ key, label, desc }) => (
                    <button key={key} onClick={() => setGreetingViewingConfirmType(key)}
                      className="flex-1 rounded-2xl border-2 border-[#E5E7EB] bg-[#FAFAFA] px-3 py-4 text-center transition active:bg-orange-50">
                      <div className="text-[13px] font-bold text-[#111827]">{label}</div>
                      <div className="text-[10px] text-[#9CA3AF] mt-0.5">{desc}</div>
                    </button>
                  ))}
                </div>
                <button onClick={() => setGreetingViewingAfterType(null)} className="w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60">← 戻る</button>
              </>
            )}

            {/* Step 4a: 確認事項/見積書 → 物件名入力 */}
            {greetingViewingMode === "after" && greetingViewingAfterType === "confirm" && greetingViewingConfirmType === "estimate" && (
              <>
                <p className="mb-1 text-center text-[18px] font-bold text-[#111827]">初期費用見積書</p>
                <p className="mb-3 text-center text-[11px] text-[#6B7280]">御見積書と一緒に送る2通目のメッセージを生成します</p>
                <div className="mb-4">
                  <p className="mb-1.5 text-[12px] font-bold text-[#374151]">物件名・号室（任意）</p>
                  <input
                    type="text"
                    value={greetingViewingPropertyInput}
                    onChange={(e) => setGreetingViewingPropertyInput(e.target.value)}
                    placeholder="例: ファーストプレイス國田 302号室"
                    className="w-full rounded-xl border border-[#D1D5DB] px-3 py-2.5 text-[13px] focus:border-teal-400 focus:outline-none"
                  />
                </div>
                <button onClick={handleGreetingViewingGenerate} disabled={greetingViewingGenerating} className="w-full rounded-2xl bg-teal-600 py-3.5 text-[15px] font-bold text-white transition active:opacity-80 disabled:opacity-40">
                  {greetingViewingGenerating ? "生成中…" : "生成する"}
                </button>
                <button onClick={() => setGreetingViewingConfirmType(null)} className="mt-3 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60">← 戻る</button>
              </>
            )}

            {/* Step 4b: 確認事項/フリーワード → テキスト入力 */}
            {greetingViewingMode === "after" && greetingViewingAfterType === "confirm" && greetingViewingConfirmType === "freeword" && (
              <>
                <p className="mb-1 text-center text-[18px] font-bold text-[#111827]">確認事項</p>
                <div className="mb-4 mt-3">
                  <p className="mb-1.5 text-[12px] font-bold text-[#374151]">確認内容を入力</p>
                  <textarea
                    value={greetingViewingFreeword}
                    onChange={(e) => setGreetingViewingFreeword(e.target.value)}
                    placeholder="例: 審査条件について確認済み。問題なし。"
                    rows={3}
                    className="w-full rounded-xl border border-[#D1D5DB] px-3 py-2.5 text-[13px] focus:border-teal-400 focus:outline-none resize-none"
                  />
                </div>
                <button onClick={handleGreetingViewingGenerate} disabled={!greetingViewingFreeword || greetingViewingGenerating} className="w-full rounded-2xl bg-teal-600 py-3.5 text-[15px] font-bold text-white transition active:opacity-80 disabled:opacity-40">
                  {greetingViewingGenerating ? "生成中…" : "生成する"}
                </button>
                <button onClick={() => setGreetingViewingConfirmType(null)} className="mt-3 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60">← 戻る</button>
              </>
            )}

            {/* Step 3c: 引き続き物件探す → 3択 */}
            {greetingViewingMode === "after" && greetingViewingAfterType === "search" && !greetingViewingSearchType && (
              <>
                <p className="mb-1 text-center text-[18px] font-bold text-[#111827]">引き続き物件探す</p>
                <p className="mb-4 text-center text-[12px] text-[#6B7280]">どのように探しますか？</p>
                <div className="flex flex-col gap-2 mb-4">
                  {([
                    { key: "new" as const, label: "新着探す", desc: "新着物件が出たらお送りします" },
                    { key: "expand" as const, label: "条件広げる", desc: "条件を広げてピックアップ" },
                    { key: "change" as const, label: "条件変更", desc: "新しい条件で物件を探す" },
                  ]).map(({ key, label, desc }) => (
                    <button key={key} onClick={() => setGreetingViewingSearchType(key)}
                      className="flex items-center gap-3 rounded-2xl border border-[#E5E7EB] bg-[#FAFAFA] px-4 py-3.5 text-left transition active:bg-gray-100">
                      <div>
                        <div className="text-[14px] font-bold text-[#111827]">{label}</div>
                        <div className="text-[11px] text-[#6B7280] mt-0.5">{desc}</div>
                      </div>
                    </button>
                  ))}
                </div>
                <button onClick={() => setGreetingViewingAfterType(null)} className="w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60">← 戻る</button>
              </>
            )}

            {/* Step 4c-new: 新着探す → 生成ボタン */}
            {greetingViewingMode === "after" && greetingViewingAfterType === "search" && greetingViewingSearchType === "new" && (
              <>
                <p className="mb-1 text-center text-[18px] font-bold text-[#111827]">新着探す</p>
                <p className="mb-5 text-center text-[12px] text-[#6B7280]">新着物件が出次第ご連絡する旨のメッセージを生成します</p>
                <button onClick={handleGreetingViewingGenerate} disabled={greetingViewingGenerating} className="w-full rounded-2xl bg-teal-600 py-3.5 text-[15px] font-bold text-white transition active:opacity-80 disabled:opacity-40">
                  {greetingViewingGenerating ? "生成中…" : "生成する"}
                </button>
                <button onClick={() => setGreetingViewingSearchType(null)} className="mt-3 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60">← 戻る</button>
              </>
            )}

            {/* Step 4c: 条件広げる / 条件変更 → フリーワード入力 */}
            {greetingViewingMode === "after" && greetingViewingAfterType === "search" && (greetingViewingSearchType === "expand" || greetingViewingSearchType === "change") && (
              <>
                <p className="mb-1 text-center text-[18px] font-bold text-[#111827]">{greetingViewingSearchType === "expand" ? "条件広げる" : "条件変更"}</p>
                <div className="mb-4 mt-3">
                  <p className="mb-1.5 text-[12px] font-bold text-[#374151]">{greetingViewingSearchType === "expand" ? "広げた条件を入力" : "変更後の条件を入力"}</p>
                  <textarea
                    value={greetingViewingFreeword}
                    onChange={(e) => setGreetingViewingFreeword(e.target.value)}
                    placeholder={greetingViewingSearchType === "expand" ? "例: 築年数を20年以内に広げる、エリアを大阪市内全域に" : "例: 浪速区・中央区、家賃8万以下、2LDK"}
                    rows={3}
                    className="w-full rounded-xl border border-[#D1D5DB] px-3 py-2.5 text-[13px] focus:border-teal-400 focus:outline-none resize-none"
                  />
                </div>
                <button onClick={handleGreetingViewingGenerate} disabled={!greetingViewingFreeword || greetingViewingGenerating} className="w-full rounded-2xl bg-teal-600 py-3.5 text-[15px] font-bold text-white transition active:opacity-80 disabled:opacity-40">
                  {greetingViewingGenerating ? "生成中…" : "生成する"}
                </button>
                <button onClick={() => { setGreetingViewingSearchType(null); }} className="mt-3 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60">← 戻る</button>
              </>
            )}
          </div>
        </div>
      )}

      {/* 代表に確認した 種類選択ピッカー */}
      {showDaihyoCheckPicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowDaihyoCheckPicker(false); setActiveAixFlow(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#EFEBE9"/>
                <circle cx="36" cy="28" r="9" fill="#BCAAA4" stroke="#5D4037" strokeWidth="1.5"/>
                <path d="M18 54c0-9.941 8.059-18 18-18s18 8.059 18 18" stroke="#5D4037" strokeWidth="1.8" strokeLinecap="round"/>
                <circle cx="50" cy="22" r="9" fill="#5D4037"/>
                <path d="M46 22l3 3 5-5" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">代表に確認した</p>
            <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">何について確認しましたか？</p>
            <div className="flex flex-col gap-2.5">
              {([
                {
                  key: "initial_cost",
                  label: "初期費用について確認した",
                  desc: "初期費用・礼金・敷金など代表に確認した結果を報告",
                  hint: "初期費用（代表確認）：",
                  icon: <><circle cx="36" cy="36" r="14" stroke="#5D4037" strokeWidth="1.8"/><path d="M36 28v16M31 32h7.5a2.5 2.5 0 010 5H31m0 0h7.5a2.5 2.5 0 010 5H31" stroke="#5D4037" strokeWidth="1.5" strokeLinecap="round"/></>
                },
                {
                  key: "other",
                  label: "その他",
                  desc: "その他の内容を代表に確認した結果を報告",
                  hint: "代表に確認しました。",
                  icon: <><rect x="24" y="22" width="24" height="28" rx="3" stroke="#5D4037" strokeWidth="1.8"/><path d="M30 32h12M30 38h8" stroke="#5D4037" strokeWidth="1.5" strokeLinecap="round"/></>
                },
              ]).map(({ key, label, desc, hint, icon }) => {
                const isSuggested = suggestedDaihyoCostMode === key;
                return (
                <button
                  key={key}
                  onClick={() => {
                    if (suggestedDaihyoCostMode && selectedConversation?.id && selectedConversation?.status) {
                      fetch("/api/learn-action-patterns", { method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "log", conversation_status: selectedConversation.status, action_type: "daihyo_check_submode", predicted_action: `daihyo_check:${suggestedDaihyoCostMode}`, source: key === suggestedDaihyoCostMode ? "prediction_accepted" : "prediction_bypassed", conversation_id: selectedConversation.id, customer_msg_summary: key }),
                      }).catch(() => {});
                    }
                    setShowDaihyoCheckPicker(false);
                    setAixInitInputText(hint);
                    openAixDirect("property_check_result");
                  }}
                  className="flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition active:bg-[#EFEBE9] active:border-[#5D4037]"
                  style={isSuggested ? { border: "2px solid #5D4037", background: "#EFEBE9", boxShadow: "0 0 0 3px #5D403722" } : { border: "1px solid #E5E7EB", background: "#FAFAFA" }}
                >
                  <div className="shrink-0">
                    <svg width="36" height="36" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <circle cx="36" cy="36" r="36" fill="#EFEBE9"/>
                      {icon}
                    </svg>
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-[14px] font-semibold text-[#111827]">{label}</p>
                      {isSuggested && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0" style={{ background: "#5D4037" }}>おすすめ</span>}
                    </div>
                    <p className="text-[11px] text-[#9CA3AF]">{desc}</p>
                  </div>
                </button>
                );
              })}
            </div>
            <button
              onClick={() => { setShowDaihyoCheckPicker(false); setActiveAixFlow(null); }}
              className="mt-4 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
      )}

      {/* 管理会社に確認した 種類選択ピッカー */}
      {showPropertyCheckPicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowPropertyCheckPicker(false); setActiveAixFlow(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#ECEFF1"/>
                <rect x="22" y="20" width="28" height="32" rx="3" fill="#CFD8DC" stroke="#546E7A" strokeWidth="1.5"/>
                <path d="M29 30h14M29 36h14M29 42h8" stroke="#546E7A" strokeWidth="1.5" strokeLinecap="round"/>
                <circle cx="50" cy="22" r="9" fill="#546E7A"/>
                <path d="M46 22l3 3 5-5" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">管理会社に確認した</p>
            <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">何について確認しましたか？</p>
            <div className="flex flex-col gap-2.5 max-h-[65vh] overflow-y-auto -mx-1 px-1">
              {([
                {
                  key: "mgmt_availability",
                  label: "募集状況について",
                  desc: "募集中か募集終了かを管理会社に確認した結果を報告",
                  hint: "",
                  icon: <><path d="M36 20L50 30V52H22V30L36 20Z" stroke="#546E7A" strokeWidth="1.8" strokeLinejoin="round"/><circle cx="40" cy="40" r="6" stroke="#546E7A" strokeWidth="1.8"/><path d="M44.5 44.5L49 49" stroke="#546E7A" strokeWidth="1.8" strokeLinecap="round"/></>
                },
                {
                  key: "vacate_date",
                  label: "退去予定日について",
                  desc: "退去予定日を管理会社に確認した結果を報告",
                  hint: "退去予定日：",
                  icon: <><rect x="24" y="22" width="24" height="22" rx="3" stroke="#546E7A" strokeWidth="1.8"/><path d="M30 22v-4M42 22v-4M24 30h24" stroke="#546E7A" strokeWidth="1.8" strokeLinecap="round"/><path d="M30 38h12M36 34v4" stroke="#546E7A" strokeWidth="1.5" strokeLinecap="round"/></>
                },
                {
                  key: "mgmt_move_in",
                  label: "入居日について",
                  desc: "入居可能日・入居日を管理会社に確認した結果を報告",
                  hint: "入居可能日：",
                  icon: <><path d="M36 20L50 30V52H22V30L36 20Z" stroke="#546E7A" strokeWidth="1.8" strokeLinejoin="round"/><rect x="30" y="38" width="12" height="14" rx="1.5" fill="#ECEFF1" stroke="#546E7A" strokeWidth="1.5"/><path d="M36 38v14" stroke="#546E7A" strokeWidth="1.3" strokeLinecap="round"/></>
                },
                {
                  key: "mgmt_initial_cost",
                  label: "初期費用について",
                  desc: "初期費用・礼金・敷金などを管理会社に確認した結果",
                  hint: "初期費用：",
                  icon: <><circle cx="36" cy="36" r="14" stroke="#546E7A" strokeWidth="1.8"/><path d="M36 28v16M31 32h7.5a2.5 2.5 0 010 5H31m0 0h7.5a2.5 2.5 0 010 5H31" stroke="#546E7A" strokeWidth="1.5" strokeLinecap="round"/></>
                },
                {
                  // 2026-09-16 竹内（カイナ事例）: 代理契約（ご本人以外が契約者）の可否を管理会社に確認した結果
                  key: "mgmt_proxy",
                  label: "代理契約について",
                  desc: "代理契約（親御様・お子様が契約者）が可能かを管理会社に確認した結果",
                  hint: "",
                  icon: <>
                    <circle cx="28" cy="29" r="7" stroke="#546E7A" strokeWidth="1.6"/>
                    <circle cx="45" cy="31" r="5.5" stroke="#546E7A" strokeWidth="1.6"/>
                    <path d="M17 50c0-6.075 4.925-11 11-11s11 4.925 11 11" stroke="#546E7A" strokeWidth="1.7" strokeLinecap="round"/>
                    <path d="M39 50c0-4.5 3-8 6-8s6 3.5 6 8" stroke="#546E7A" strokeWidth="1.5" strokeLinecap="round"/>
                  </>
                },
                {
                  // 2026-10-18 竹内さん 10/16「二人入居を聞かれたら、まず物件ごとに違うので管理会社に確認と約束→答えはこのピッカーから」
                  key: "mgmt_two_person",
                  label: "二人入居について",
                  desc: "二人入居が可能かを管理会社に確認した結果",
                  hint: "",
                  icon: <>
                    <circle cx="29" cy="29" r="6.5" stroke="#546E7A" strokeWidth="1.6"/>
                    <circle cx="43" cy="29" r="6.5" stroke="#546E7A" strokeWidth="1.6"/>
                    <path d="M19 50c0-5.5 4.5-10 10-10s10 4.5 10 10M33 50c0-5.5 4.5-10 10-10s10 4.5 10 10" stroke="#546E7A" strokeWidth="1.6" strokeLinecap="round"/>
                  </>
                },
                // 2026-10-28 竹内さんの指摘 #7・#27（aix-hold-floor-picker）: お部屋止めについて・床の色について（NEXT_PUBLIC_AIX_HOLD_FLOOR_PICKER=on の時だけ出す）
                ...(holdFloorPickerUiOn(process.env.NEXT_PUBLIC_AIX_HOLD_FLOOR_PICKER) ? [
                  {
                    key: "mgmt_room_hold" as const,
                    label: "お部屋止めについて",
                    desc: "お申込みでお部屋を押さえられるか管理会社に確認した結果",
                    hint: "",
                    icon: <>
                      <rect x="20" y="22" width="32" height="28" rx="3" stroke="#546E7A" strokeWidth="1.6"/>
                      <path d="M28 22v-4a8 8 0 0 1 16 0v4" stroke="#546E7A" strokeWidth="1.6" strokeLinecap="round"/>
                      <circle cx="36" cy="36" r="3" stroke="#546E7A" strokeWidth="1.6"/>
                    </>
                  },
                  {
                    key: "mgmt_floor_color" as const,
                    label: "床の色について",
                    desc: "お部屋の床の色を確認した結果",
                    hint: "",
                    icon: <>
                      <path d="M16 44l20-10 20 10-20 10z" stroke="#546E7A" strokeWidth="1.6" strokeLinejoin="round"/>
                      <path d="M26 39l20 10M36 34l-20 10" stroke="#546E7A" strokeWidth="1.2"/>
                    </>
                  },
                ] : []),
                {
                  // 2026-10-23 竹内さんの決定（2d860ddb・質問7）「入居者の条件（お子様・年齢）のピッカーを作る」
                  key: "mgmt_occupant",
                  label: "入居者の条件について",
                  desc: "お子様のご入居（年齢の条件）を管理会社に確認した結果",
                  hint: "",
                  icon: <>
                    <circle cx="28" cy="27" r="6.5" stroke="#546E7A" strokeWidth="1.6"/>
                    <circle cx="44" cy="33" r="4.5" stroke="#546E7A" strokeWidth="1.6"/>
                    <path d="M18 50c0-5.5 4.5-10 10-10s10 4.5 10 10M37 50c0-4 3-7 7-7s7 3 7 7" stroke="#546E7A" strokeWidth="1.6" strokeLinecap="round"/>
                  </>
                },
                {
                  // 2026-10-18 竹内さん 10/18「ライフラインを聞かれた時の返信は『別途ご案内させて頂きます』の約束→答えはこのピッカーから」
                  key: "mgmt_lifeline",
                  label: "ライフラインについて",
                  desc: "ライフラインの指定の有無・連絡先を管理会社に確認した結果",
                  hint: "",
                  icon: <>
                    <path d="M36 18l-8 16h8l-4 14 12-18h-8l4-12z" stroke="#546E7A" strokeWidth="1.6" strokeLinejoin="round"/>
                    <path d="M20 46c3-2 5-2 8 0s5 2 8 0 5-2 8 0" stroke="#546E7A" strokeWidth="1.6" strokeLinecap="round"/>
                  </>
                },
                {
                  key: "mgmt_guarantor",
                  label: "保証会社について（審査面）",
                  desc: "保証会社名・タイプ（独立系/信販系/信用系）を物件資料から確認",
                  hint: "",
                  icon: <>
                    <path d="M36 20L50 28V36C50 44.8 43.6 52.4 36 55C28.4 52.4 22 44.8 22 36V28L36 20Z" stroke="#546E7A" strokeWidth="1.8" strokeLinejoin="round"/>
                    <path d="M30 36l4 4 8-8" stroke="#546E7A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                  </>
                },
                // 2026-10-21 竹内さん C9: 「審査について（ご相談）」は新しいボタン【審査について】に移した（審査の答えは1か所から・値 mgmt_screening は今まで通り）
                {
                  // 2026-10-20 竹内さん（P1 ec545624）「申込状況についてのピッカーを作り…申込誘導を入れる」
                  key: "mgmt_application_status",
                  label: "申込状況について",
                  desc: "ほかの方の申込の有無・何番手かを管理会社に確認した結果＋申込への誘導",
                  hint: "",
                  icon: <>
                    <rect x="24" y="20" width="24" height="32" rx="3" stroke="#546E7A" strokeWidth="1.8"/>
                    <path d="M30 29h12M30 36h12M30 43h7" stroke="#546E7A" strokeWidth="1.6" strokeLinecap="round"/>
                  </>
                },
                {
                  // 2026-09-30 竹内（みこと事例）「管理会社の名前は『確認した』から送るようにする。物件確認したじゃなくて」
                  key: "mgmt_company",
                  label: "管理会社について",
                  desc: "管理会社の名前・連絡先を聞かれた時に、確かめた管理会社を報告",
                  hint: "",
                  icon: <>
                    <rect x="25" y="22" width="22" height="30" rx="2" stroke="#546E7A" strokeWidth="1.8"/>
                    <path d="M30 29h4M38 29h4M30 35h4M38 35h4M30 41h4M38 41h4M33 52v-5h6v5" stroke="#546E7A" strokeWidth="1.6" strokeLinecap="round"/>
                  </>
                },
                {
                  key: "mgmt_parking",
                  label: "駐車場について",
                  desc: "駐車場の有無・料金・空きを管理会社に確認した結果",
                  hint: "",
                  icon: <>
                    <path d="M24 38l3.5-8.5A4 4 0 0131.2 27h9.6a4 4 0 013.7 2.5L48 38" stroke="#546E7A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                    <rect x="21" y="38" width="30" height="9" rx="2.5" stroke="#546E7A" strokeWidth="1.8"/>
                    <circle cx="28" cy="47" r="3.5" fill="#ECEFF1" stroke="#546E7A" strokeWidth="1.8"/>
                    <circle cx="44" cy="47" r="3.5" fill="#ECEFF1" stroke="#546E7A" strokeWidth="1.8"/>
                  </>
                },
                {
                  key: "mgmt_pet",
                  label: "ペット飼育について",
                  desc: "ペット可否・飼育条件を管理会社に確認した結果",
                  hint: "",
                  icon: <>
                    <ellipse cx="28" cy="28" rx="3.2" ry="4.2" stroke="#546E7A" strokeWidth="1.8"/>
                    <ellipse cx="44" cy="28" rx="3.2" ry="4.2" stroke="#546E7A" strokeWidth="1.8"/>
                    <ellipse cx="21.5" cy="37" rx="2.8" ry="3.8" stroke="#546E7A" strokeWidth="1.8"/>
                    <ellipse cx="50.5" cy="37" rx="2.8" ry="3.8" stroke="#546E7A" strokeWidth="1.8"/>
                    <path d="M36 37c-4.8 0-8.5 4-8.5 7.7 0 2.8 2.3 4.8 5.2 4.8 1.4 0 2.3-.5 3.3-.5s1.9.5 3.3.5c2.9 0 5.2-2 5.2-4.8 0-3.7-3.7-7.7-8.5-7.7z" stroke="#546E7A" strokeWidth="1.8" strokeLinejoin="round"/>
                  </>
                },
                {
                  key: "mgmt_equipment",
                  label: "設備について",
                  desc: "エアコン・給湯器・バス・トイレなどの設備状況を管理会社に確認した結果",
                  hint: "",
                  icon: <>
                    <circle cx="36" cy="36" r="7" stroke="#546E7A" strokeWidth="1.8"/>
                    <path d="M36 22v-3M36 53v-3M50 36h3M19 36h3M45.9 26.1l2.1-2.1M24 48l2.1-2.1M45.9 45.9l2.1 2.1M24 24l2.1 2.1" stroke="#546E7A" strokeWidth="1.8" strokeLinecap="round"/>
                  </>
                },
                {
                  // 2026-10-18 竹内さん 10/18 夜の答え③: 短期解約の違約金・クリーニング代・フリーレント
                  key: "mgmt_contract_terms",
                  label: "契約の条件について",
                  desc: "短期解約の違約金・退去時のクリーニング代・フリーレントを管理会社に確認した結果",
                  hint: "",
                  icon: <>
                    <rect x="24" y="20" width="24" height="32" rx="3" stroke="#546E7A" strokeWidth="1.8"/>
                    <path d="M30 28h12M30 34h12M30 40h6M40 44l3 3 5-6" stroke="#546E7A" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
                  </>
                },
                {
                  // 2026-10-18 竹内さん 10/18 夜の答え⑤: お客様に頼まれて家賃を交渉した結果（こちらから交渉を言い出さない）
                  key: "mgmt_rent_negotiation",
                  label: "家賃の交渉について",
                  desc: "家賃の値下げを管理会社・オーナーに交渉した結果",
                  hint: "",
                  icon: <>
                    <circle cx="36" cy="36" r="14" stroke="#546E7A" strokeWidth="1.8"/>
                    <path d="M36 28v16M31 39l5 5 5-5" stroke="#546E7A" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
                  </>
                },
                {
                  // 2026-10-18 竹内さん 10/18 の答え④: 周辺・室内の様子（日当たり・音・騒音・周辺の様子）
                  key: "mgmt_surroundings",
                  label: "周辺の様子について",
                  desc: "日当たり・音・騒音・周辺の様子を現地で見た／管理会社に聞いた結果",
                  hint: "",
                  icon: <>
                    <circle cx="44" cy="28" r="5" stroke="#546E7A" strokeWidth="1.6"/>
                    <path d="M22 50l9-12 6 7 5-5 8 10z" stroke="#546E7A" strokeWidth="1.6" strokeLinejoin="round"/>
                  </>
                },
                {
                  key: "property_contracted",
                  label: "物件成約した",
                  desc: "1番手の方で成約となったことを報告し、別物件のピックアップを案内",
                  hint: "",
                  icon: <>
                    <path d="M36 20L50 30V52H24V30L36 20Z" stroke="#546E7A" strokeWidth="1.8" strokeLinejoin="round"/>
                    <path d="M30 39l4 4 9-9.5" stroke="#2E7D32" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
                  </>
                },
              ] as Array<{ key: "mgmt_availability" | "vacate_date" | "mgmt_move_in" | "mgmt_initial_cost" | "mgmt_proxy" | "mgmt_two_person" | "mgmt_occupant" | "mgmt_room_hold" | "mgmt_floor_color" | "mgmt_lifeline" | "mgmt_guarantor" | "mgmt_company" | "mgmt_parking" | "mgmt_pet" | "mgmt_equipment" | "mgmt_screening" | "mgmt_application_status" | "mgmt_contract_terms" | "mgmt_rent_negotiation" | "mgmt_surroundings" | "property_contracted"; label: string; desc: string; hint: string; icon: ReactNode }>).filter(({ key }) => mgmtMenuVisible(key, aixPickerMove1219On())).map(({ key, label, desc, hint, icon }) => { /* 2026-12-19 作業員W1（竹内さんの決め 8ede0717・AIX_PICKER_MOVE_1219 既定 off）: 募集状況について を外す */
                const isSuggested = suggestedPropertyCheckMode === key;
                return (
                <button
                  key={key}
                  onClick={() => {
                    if (key === "property_contracted") {
                      setShowPropertyCheckPicker(false);
                      setActiveAixFlow(null);
                      setContractedPropertyName("");
                      setContractedRoomNumber("");
                      setContractedImagePreview(null);
                      setContractedExtractLoading(false);
                      setShowContractedForm(true);
                      return;
                    }
                    if (suggestedPropertyCheckMode && selectedConversation?.id && selectedConversation?.status) {
                      fetch("/api/learn-action-patterns", { method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "log", conversation_status: selectedConversation.status, action_type: "mgmt_check_submode", predicted_action: `mgmt_check:${suggestedPropertyCheckMode}`, source: key === suggestedPropertyCheckMode ? "prediction_accepted" : "prediction_bypassed", conversation_id: selectedConversation.id, customer_msg_summary: key }),
                      }).catch(() => {});
                    }
                    setShowPropertyCheckPicker(false);
                    setAixInitCheckPattern(key);
                    setAixInitInputText(hint);
                    openAixDirect("property_check_result");
                  }}
                  className="flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition active:bg-[#ECEFF1] active:border-[#546E7A]"
                  style={isSuggested ? { border: "2px solid #546E7A", background: "#ECEFF1", boxShadow: "0 0 0 3px #546E7A22" } : { border: "1px solid #E5E7EB", background: "#FAFAFA" }}
                >
                  <div className="shrink-0">
                    <svg width="36" height="36" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <circle cx="36" cy="36" r="36" fill="#ECEFF1"/>
                      {icon}
                    </svg>
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-[14px] font-semibold text-[#111827]">{label}</p>
                      {isSuggested && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0" style={{ background: "#546E7A" }}>おすすめ</span>}
                    </div>
                    <p className="text-[11px] text-[#9CA3AF]">{desc}</p>
                  </div>
                </button>
                );
              })}
            </div>
            <button
              onClick={() => { setShowPropertyCheckPicker(false); setActiveAixFlow(null); }}
              className="mt-4 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
      )}

      {/* 物件成約した 入力フォーム（管理会社確認ピッカーのサブ項目） */}
      {showContractedForm && (() => {
        const conv = selectedConversation;
        // 2026-10-20（P1 979a4c55）会話の呼び名（ayaka→🎀 の時に「🎀さん」にしない・無ければ名前なしで書く）
        const custSan = sanOf(preferredCustomerName);

        const handleContractedImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = async (ev) => {
            const dataUrl = ev.target?.result as string;
            setContractedImagePreview(dataUrl);
            const base64 = dataUrl.split(",")[1];
            const mediaType = dataUrl.split(";")[0].split(":")[1] || "image/jpeg";
            setContractedExtractLoading(true);
            try {
              const ocrRes = await fetch("/api/aix/viewing-guide", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "ocr_name", image: { base64, mediaType } }),
              });
              const ocrData = await ocrRes.json() as { ok: boolean; propertyName?: string; roomNumber?: string };
              if (ocrData.ok) {
                if (ocrData.propertyName) setContractedPropertyName(ocrData.propertyName);
                if (ocrData.roomNumber) setContractedRoomNumber(ocrData.roomNumber);
              }
            } catch { /* OCR失敗は無視 */ } finally {
              setContractedExtractLoading(false);
            }
          };
          reader.readAsDataURL(file);
          e.target.value = "";
        };

        const handleContractedSubmit = () => {
          const name = contractedPropertyName.trim();
          const room = contractedRoomNumber.trim();
          const tmpl = `${custSan}お世話になっております！！\n${name}${room}\nですが1番手の方で契約がご成約となったとのことです。\n${custSan ? `${custSan}に` : ""}オススメできるお部屋ピックアップしお送りさせて頂きます！！\n何卒よろしくお願い致します！！`;
          // テンプレートをAIXの初期入力テキストとして渡してAIXで生成
          setAixInitInputText(tmpl);
          setShowContractedForm(false);
          setContractedImagePreview(null);
          setActiveAixFlow("property_check_result");
        };

        return (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowContractedForm(false); setActiveAixFlow(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#E8F5E9"/>
                <path d="M36 20L50 30V52H24V30L36 20Z" fill="#C8E6C9" stroke="#2E7D32" strokeWidth="1.5" strokeLinejoin="round"/>
                <path d="M30 39l4 4 9-9.5" stroke="#2E7D32" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">物件成約した</p>
            <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">1番手成約を報告し、別物件のご案内をします</p>

            {/* 物件資料画像アップロード */}
            <label className="mb-4 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#CFD8DC] bg-[#FAFAFA] px-4 py-5 active:bg-[#ECEFF1]">
              {contractedImagePreview ? (
                <img src={contractedImagePreview} alt="物件資料プレビュー" className="max-h-32 rounded-lg" />
              ) : (
                <>
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" className="mb-1.5">
                    <rect x="3" y="5" width="18" height="14" rx="2" stroke="#546E7A" strokeWidth="1.5"/>
                    <circle cx="8.5" cy="10" r="1.5" stroke="#546E7A" strokeWidth="1.3"/>
                    <path d="M4 17l5-4 4 3 3-2 4 3" stroke="#546E7A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                  <p className="text-[12px] font-bold text-[#546E7A]">物件資料の画像をアップロード</p>
                  <p className="text-[10px] text-[#9CA3AF]">物件名・号室を自動で読み取ります</p>
                </>
              )}
              <input type="file" accept="image/*" className="hidden" onChange={handleContractedImageSelect} />
            </label>
            {contractedExtractLoading && (
              <p className="mb-3 text-center text-[12px] font-bold text-[#546E7A] animate-pulse">読み取り中...</p>
            )}

            {/* 物件名 */}
            <label className="mb-1 block text-[12px] font-bold text-[#54656f]">物件名</label>
            <input
              value={contractedPropertyName}
              onChange={(e) => setContractedPropertyName(e.target.value)}
              placeholder="例：サンプルマンション"
              className="mb-3 w-full rounded-xl border border-[#E5E7EB] px-3 py-2.5 text-[14px] outline-none focus:border-[#546E7A]"
            />

            {/* 号室 */}
            <label className="mb-1 block text-[12px] font-bold text-[#54656f]">号室</label>
            <input
              value={contractedRoomNumber}
              onChange={(e) => setContractedRoomNumber(e.target.value)}
              placeholder="例：101号室"
              className="mb-5 w-full rounded-xl border border-[#E5E7EB] px-3 py-2.5 text-[14px] outline-none focus:border-[#546E7A]"
            />

            <button
              onClick={handleContractedSubmit}
              disabled={!contractedPropertyName.trim()}
              className="w-full rounded-2xl py-3 text-[15px] font-bold text-white active:opacity-80 disabled:opacity-40"
              style={{ background: "#546E7A" }}
            >返信文を作成</button>
            <button
              onClick={() => { setShowContractedForm(false); setActiveAixFlow(null); }}
              className="mt-3 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
        );
      })()}

      {/* 確認した（条件・交渉）親ピッカー */}
      {showKoshoParentPicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowKoshoParentPicker(false); setActiveAixFlow(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#ECEFF1"/>
                <rect x="22" y="20" width="28" height="32" rx="3" fill="#CFD8DC" stroke="#546E7A" strokeWidth="1.5"/>
                <path d="M29 30h14M29 36h14M29 42h8" stroke="#546E7A" strokeWidth="1.5" strokeLinecap="round"/>
                <circle cx="50" cy="22" r="9" fill="#546E7A"/>
                <path d="M46 22l3 3 5-5" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">確認した（条件・交渉）</p>
            <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">誰に確認しましたか？</p>
            <div className="flex flex-col gap-2.5">
              {([
                {
                  key: "mgmt" as const,
                  label: "管理会社に確認した",
                  desc: "空室・礼金・ペット可否など確認結果をAIが報告文を生成",
                  color: "#546E7A",
                  icon: <><rect x="22" y="20" width="28" height="32" rx="3" stroke="#546E7A" strokeWidth="1.8"/><path d="M29 30h14M29 36h14M29 42h8" stroke="#546E7A" strokeWidth="1.5" strokeLinecap="round"/></>
                },
                {
                  key: "daihyo" as const,
                  label: "代表に確認した",
                  desc: "代表への確認結果をAIが報告文を生成",
                  color: "#5D4037",
                  icon: <><circle cx="36" cy="28" r="9" stroke="#5D4037" strokeWidth="1.5"/><path d="M18 54c0-9.941 8.059-18 18-18s18 8.059 18 18" stroke="#5D4037" strokeWidth="1.8" strokeLinecap="round"/></>
                },
                {
                  key: "owner" as const,
                  label: "オーナーに確認した",
                  desc: "物件オーナーへの確認結果をAIが報告文を生成",
                  color: "#1565C0",
                  icon: <><path d="M36 20L50 30V52H22V30L36 20Z" stroke="#1565C0" strokeWidth="1.8" strokeLinejoin="round"/><rect x="30" y="38" width="12" height="14" rx="1.5" fill="#E3F2FD" stroke="#1565C0" strokeWidth="1.5"/><circle cx="50" cy="22" r="9" fill="#1565C0"/><path d="M46 22l3 3 5-5" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></>
                },
                {
                  key: "nearby_parking" as const,
                  label: "近隣の月極駐車場を確認した",
                  desc: "駐車場名・距離・料金・空き状況をAIが報告文を生成",
                  color: "#2E7D32",
                  icon: <><path d="M24 38l3.5-8.5A4 4 0 0131.2 27h9.6a4 4 0 013.7 2.5L48 38" stroke="#2E7D32" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/><rect x="21" y="38" width="30" height="9" rx="2.5" stroke="#2E7D32" strokeWidth="1.8"/><circle cx="28" cy="47" r="3.5" fill="#E8F5E9" stroke="#2E7D32" strokeWidth="1.8"/><circle cx="44" cy="47" r="3.5" fill="#E8F5E9" stroke="#2E7D32" strokeWidth="1.8"/></>
                },
              ]).filter(({ key }) => koshoWhoVisible(key, aixPickerMove1219On())).map(({ key, label, desc, color, icon }) => { /* 2026-12-19 作業員W1（竹内さんの決め 187445ce・AIX_PICKER_MOVE_1219 既定 off）: 近隣の月極駐車場 は 物件について へ移す */
                const isSuggested = suggestedKoshoMode === key;
                return (
                <button
                  key={key}
                  onClick={() => {
                    if (suggestedKoshoMode && selectedConversation?.id && selectedConversation?.status) {
                      fetch("/api/learn-action-patterns", { method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "log", conversation_status: selectedConversation.status, action_type: "kosho_who_submode", predicted_action: `kosho_who:${suggestedKoshoMode}`, source: key === suggestedKoshoMode ? "prediction_accepted" : "prediction_bypassed", conversation_id: selectedConversation.id, customer_msg_summary: key }),
                      }).catch(() => {});
                    }
                    setShowKoshoParentPicker(false);
                    setActiveAixFlow("property_check_result");
                    propertyCheckSubTypeRef.current = key;
                    if (key === "mgmt") setShowPropertyCheckPicker(true);
                    else if (key === "daihyo") setShowDaihyoCheckPicker(true);
                    else if (key === "owner") setShowOwnerCheckPicker(true);
                    else if (key === "nearby_parking") { setAixInitCheckPattern("nearby_parking"); openAixDirect("property_check_result"); }
                  }}
                  className="flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition active:bg-[#ECEFF1] active:border-[#546E7A]"
                  style={isSuggested ? { border: `2px solid ${color}`, background: "#F5F5F5", boxShadow: `0 0 0 3px ${color}22` } : { border: "1px solid #E5E7EB", background: "#FAFAFA" }}
                >
                  <div className="shrink-0">
                    <svg width="36" height="36" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <circle cx="36" cy="36" r="36" fill="#ECEFF1"/>
                      {icon}
                    </svg>
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-[14px] font-semibold text-[#111827]">{label}</p>
                      {isSuggested && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0" style={{ background: color }}>おすすめ</span>}
                    </div>
                    <p className="text-[11px] text-[#9CA3AF]">{desc}</p>
                  </div>
                </button>
                );
              })}
            </div>
            <button
              onClick={() => { setShowKoshoParentPicker(false); setActiveAixFlow(null); }}
              className="mt-4 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
      )}

      {/* 2026-10-21 竹内さん C9: AIX【審査について】の選択肢（保証会社について＝旧ボタンの流れ・他＝審査について（ご相談）に審査内容を付けて開く） */}
      {showScreeningPicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowScreeningPicker(false); setActiveAixFlow(null); }}
        >
          <div className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">{SCREENING_BUTTON}</p>
            <p className="mb-5 text-center text-[13px] leading-snug text-[#6B7280]">何についての審査のご相談ですか？</p>
            <div className="flex flex-col gap-2">
              {SCREENING_TOPIC_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  onClick={() => {
                    setShowScreeningPicker(false);
                    if (o.value === "guarantor") { setActiveAixFlow("guarantor_info"); openAixDirect("guarantor_info"); return; }
                    setActiveAixFlow("property_check_result");
                    propertyCheckSubTypeRef.current = "mgmt";
                    setAixInitCheckPattern("mgmt_screening");
                    setAixInitScreeningTopic(o.value);
                    openAixDirect("property_check_result");
                  }}
                  className="flex flex-col rounded-2xl border border-[#E5E7EB] bg-[#FAFAFA] px-4 py-3 text-left transition active:bg-[#E8EAF6] active:border-[#3949AB]"
                >
                  <span className="text-[14px] font-semibold text-[#111827]">{o.label}</span>
                  <span className="text-[11px] text-[#9CA3AF]">{o.desc}</span>
                </button>
              ))}
            </div>
            <button onClick={() => { setShowScreeningPicker(false); setActiveAixFlow(null); }} className="mt-4 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60">キャンセル</button>
          </div>
        </div>
      )}

      {/* オーナーに確認した 種類選択ピッカー */}
      {showOwnerCheckPicker && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowOwnerCheckPicker(false); setActiveAixFlow(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#E3F2FD"/>
                <path d="M36 20L50 30V52H22V30L36 20Z" fill="#BBDEFB" stroke="#1565C0" strokeWidth="1.5" strokeLinejoin="round"/>
                <rect x="30" y="38" width="12" height="14" rx="1.5" fill="#E3F2FD" stroke="#1565C0" strokeWidth="1.5"/>
                <circle cx="50" cy="22" r="9" fill="#1565C0"/>
                <path d="M46 22l3 3 5-5" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <p className="mb-1 text-center text-[20px] font-bold text-[#111827]">オーナーに確認した</p>
            <p className="mb-6 text-center text-[13px] leading-snug text-[#6B7280]">何について確認しましたか？</p>
            <div className="flex flex-col gap-2.5">
              {([
                {
                  key: "initial_cost",
                  label: "初期費用について確認した",
                  desc: "礼金・敷金などオーナーに確認した結果を報告",
                  hint: "初期費用（オーナー確認）：",
                  icon: <><circle cx="36" cy="36" r="14" stroke="#1565C0" strokeWidth="1.8"/><path d="M36 28v16M31 32h7.5a2.5 2.5 0 010 5H31m0 0h7.5a2.5 2.5 0 010 5H31" stroke="#1565C0" strokeWidth="1.5" strokeLinecap="round"/></>
                },
                {
                  key: "other",
                  label: "その他",
                  desc: "その他の内容をオーナーに確認した結果を報告",
                  hint: "オーナーに確認しました。",
                  icon: <><rect x="24" y="22" width="24" height="28" rx="3" stroke="#1565C0" strokeWidth="1.8"/><path d="M30 32h12M30 38h8" stroke="#1565C0" strokeWidth="1.5" strokeLinecap="round"/></>
                },
              ]).map(({ key, label, desc, hint, icon }) => {
                const isSuggested = suggestedOwnerCostMode === key;
                return (
                <button
                  key={key}
                  onClick={() => {
                    if (suggestedOwnerCostMode && selectedConversation?.id && selectedConversation?.status) {
                      fetch("/api/learn-action-patterns", { method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "log", conversation_status: selectedConversation.status, action_type: "owner_check_submode", predicted_action: `owner_check:${suggestedOwnerCostMode}`, source: key === suggestedOwnerCostMode ? "prediction_accepted" : "prediction_bypassed", conversation_id: selectedConversation.id, customer_msg_summary: key }),
                      }).catch(() => {});
                    }
                    setShowOwnerCheckPicker(false);
                    if (key === "other") {
                      setOwnerOtherWhat("");
                      setOwnerOtherResult("");
                      setShowOwnerOtherForm(true);
                    } else {
                      setAixInitInputText(hint);
                      openAixDirect("property_check_result");
                    }
                  }}
                  className="flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition active:bg-[#E3F2FD] active:border-[#1565C0]"
                  style={isSuggested ? { border: "2px solid #1565C0", background: "#EFF6FF", boxShadow: "0 0 0 3px #1565C022" } : { border: "1px solid #E5E7EB", background: "#FAFAFA" }}
                >
                  <div className="shrink-0">
                    <svg width="36" height="36" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <circle cx="36" cy="36" r="36" fill="#E3F2FD"/>
                      {icon}
                    </svg>
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-[14px] font-semibold text-[#111827]">{label}</p>
                      {isSuggested && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0" style={{ background: "#1565C0" }}>おすすめ</span>}
                    </div>
                    <p className="text-[11px] text-[#9CA3AF]">{desc}</p>
                  </div>
                </button>
                );
              })}
            </div>
            <button
              onClick={() => { setShowOwnerCheckPicker(false); setActiveAixFlow(null); }}
              className="mt-4 w-full py-2.5 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
      )}

      {/* オーナーに確認した（その他）フリーワードフォーム */}
      {showOwnerOtherForm && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-6"
          onClick={() => { setShowOwnerOtherForm(false); setActiveAixFlow(null); }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white px-6 pb-7 pt-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex justify-center">
              <svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="36" cy="36" r="36" fill="#E3F2FD"/>
                <path d="M36 20L50 30V52H22V30L36 20Z" fill="#BBDEFB" stroke="#1565C0" strokeWidth="1.5" strokeLinejoin="round"/>
                <rect x="30" y="38" width="12" height="14" rx="1.5" fill="#E3F2FD" stroke="#1565C0" strokeWidth="1.5"/>
                <circle cx="50" cy="22" r="9" fill="#1565C0"/>
                <path d="M46 22l3 3 5-5" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <p className="mb-1 text-center text-[18px] font-bold text-[#111827]">オーナーに確認した（その他）</p>
            <p className="mb-6 text-center text-[12px] leading-snug text-[#6B7280]">確認内容と結果を入力してください</p>
            <div className="flex flex-col gap-3.5">
              <div>
                <p className="mb-1.5 text-[12px] font-semibold text-[#374151]">何を確認しましたか？</p>
                <textarea
                  value={ownerOtherWhat}
                  onChange={(e) => setOwnerOtherWhat(e.target.value)}
                  placeholder="例：ペット飼育について確認しました"
                  rows={3}
                  className="w-full rounded-xl border border-[#D1D5DB] px-3 py-2.5 text-[13px] text-[#111827] outline-none focus:border-[#1565C0] resize-none"
                />
              </div>
              <div>
                <p className="mb-1.5 text-[12px] font-semibold text-[#374151]">確認した結果は？</p>
                <textarea
                  value={ownerOtherResult}
                  onChange={(e) => setOwnerOtherResult(e.target.value)}
                  placeholder="例：条件付きで可とのことでした"
                  rows={3}
                  className="w-full rounded-xl border border-[#D1D5DB] px-3 py-2.5 text-[13px] text-[#111827] outline-none focus:border-[#1565C0] resize-none"
                />
              </div>
            </div>
            <button
              disabled={!ownerOtherWhat.trim() || !ownerOtherResult.trim()}
              onClick={() => {
                const combined = `確認内容：${ownerOtherWhat.trim()}\n確認結果：${ownerOtherResult.trim()}`;
                setShowOwnerOtherForm(false);
                setAixInitInputText(combined);
                setAixInitCheckPattern("owner_other");
                openAixDirect("property_check_result");
              }}
              className="mt-5 w-full rounded-2xl py-3.5 text-[14px] font-bold text-white transition disabled:opacity-40"
              style={{ background: "#1565C0" }}
            >会話を合わせる</button>
            <button
              onClick={() => { setShowOwnerOtherForm(false); setActiveAixFlow(null); }}
              className="mt-3 w-full py-2 text-[13px] text-[#9CA3AF] active:opacity-60"
            >キャンセル</button>
          </div>
        </div>
      )}

      {/* 送信確認ダイアログ */}
      {showSendConfirm && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50"
          onClick={cancelSendConfirm}
        >
          <div
            className="mx-4 w-full max-w-xs rounded-2xl bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 pt-5 pb-4">
              <p className="text-[15px] font-bold text-[#111b21] mb-1.5">LINEに送信しますか？</p>
              {(() => {
                const acct = getAccountMeta(selectedConversation.account);
                return (
                  <p className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold mb-2 ${acct.color}`}>
                    送信元: {acct.label}
                  </p>
                );
              })()}
              {/* 🧠 最終チェックのblock指摘（このモーダルが最終チェック起因で開かれた場合のみ） */}
              {checkModalIssues && checkModalIssues.length > 0 && (
                <div className="mb-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 space-y-1.5">
                  <p className="text-[11px] font-bold text-red-700">🧠 最終チェックで重大な指摘があります</p>
                  {checkModalIssues.map((it, i) => (
                    <div key={i} className="text-[10px] leading-snug text-[#333]">
                      <div>🔴 {it.message}</div>
                      {it.evidence && <div className="pl-3 text-[#999]">「{it.evidence}」</div>}
                      {it.suggestion && <div className="pl-3 text-[#667781]">💡 {it.suggestion}</div>}
                    </div>
                  ))}
                  <p className="text-[10px] text-red-600">内容を確認のうえ、問題なければ「送信する」を押してください</p>
                </div>
              )}
              {replyDraft.trim() && (
                <p className="text-[13px] text-[#667781] bg-[#f0f2f5] rounded-xl px-3 py-2 max-h-24 overflow-y-auto whitespace-pre-wrap leading-snug">
                  {replyDraft.trim()}
                </p>
              )}
              {selectedImageFiles.length > 0 && (
                <p className="text-[12px] text-[#667781] mt-1.5 flex items-center gap-1">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
                  画像 {selectedImageFiles.length}枚
                </p>
              )}
              {extraDraftMessages.filter(e => e.text.trim()).length > 0 && (
                <div className="mt-2 rounded-lg bg-blue-50 px-3 py-2 text-[11px] text-blue-700">
                  ＋{extraDraftMessages.filter(e => e.text.trim()).map((e, i) => `${i+2}通目を${e.delaySec < 60 ? e.delaySec + "秒後" : e.delaySec/60 + "分後"}`).join("、")}に時間差送信
                </div>
              )}
            </div>
            <div className="flex border-t border-[#f0f2f5]">
              <button
                onClick={cancelSendConfirm}
                className="flex-1 py-3.5 text-[14px] font-semibold text-[#8696a0] border-r border-[#f0f2f5]"
              >
                キャンセル
              </button>
              <button
                onClick={executeSend}
                disabled={sending}
                className="flex-1 py-3.5 text-[14px] font-bold text-[#1565C0] disabled:opacity-50"
              >
                送信する
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 予約送信モーダル */}
      {showScheduleModal && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50"
          onClick={() => setShowScheduleModal(false)}
        >
          <div
            className="mx-4 w-full max-w-xs rounded-2xl bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 pt-5 pb-4">
              <p className="text-[15px] font-bold text-[#111b21] mb-1">📅 送信予約</p>
              <p className="text-[12px] text-[#8696a0] mb-3">指定した日時にLINEへ自動送信します</p>
              {replyDraft.trim() && (
                <p className="text-[13px] text-[#667781] bg-[#f0f2f5] rounded-xl px-3 py-2 max-h-20 overflow-y-auto whitespace-pre-wrap leading-snug mb-2">
                  {replyDraft.trim()}
                </p>
              )}
              {selectedImageFiles.length > 0 && (
                <p className="text-[12px] text-[#667781] mb-3 flex items-center gap-1">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
                  画像 {selectedImageFiles.length}枚
                </p>
              )}
              <label className="text-[12px] font-bold text-[#667781] block mb-1">送信日時（JST）</label>
              <input
                type="datetime-local"
                value={scheduleDateTime}
                step="60"
                onChange={(e) => setScheduleDateTime(e.target.value)}
                className="w-full rounded-xl border border-[#e0e0e0] px-3 py-2.5 text-[14px] text-[#111b21] focus:outline-none focus:border-[#29B6F6]"
              />
            </div>
            <div className="flex border-t border-[#f0f2f5]">
              <button
                onClick={() => setShowScheduleModal(false)}
                className="flex-1 py-3.5 text-[14px] font-semibold text-[#8696a0] border-r border-[#f0f2f5]"
              >
                キャンセル
              </button>
              <button
                onClick={executeScheduleSend}
                disabled={scheduleSaving || !scheduleDateTime}
                className="flex-1 py-3.5 text-[14px] font-bold text-[#1565C0] disabled:opacity-50"
              >
                {scheduleSaving ? "予約中…" : "完了"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 予約完了 センター通知 */}
      {scheduleSuccessInfo && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center"
          onClick={() => setScheduleSuccessInfo(null)}
        >
          <div className="mx-6 w-full max-w-xs rounded-2xl bg-white shadow-2xl overflow-hidden">
            <div className="px-5 pt-5 pb-5 text-center">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-blue-50">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#1565C0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                  <line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/>
                  <line x1="3" y1="10" x2="21" y2="10"/>
                  <polyline points="9 16 11 18 15 14"/>
                </svg>
              </div>
              <p className="text-[16px] font-bold text-[#111b21] mb-1">送信予約しました！</p>
              <p className="text-[14px] font-semibold text-[#1565C0] mb-4">
                {scheduleSuccessInfo.month}/{scheduleSuccessInfo.day}（JST）{scheduleSuccessInfo.time} 送信
              </p>
              {(scheduleSuccessInfo.imageCount > 0 || scheduleSuccessInfo.text) && (
                <div className="bg-[#f0f2f5] rounded-xl px-3 py-2.5 text-left">
                  {scheduleSuccessInfo.imageCount > 0 && (
                    <p className="text-[12px] text-[#667781] flex items-center gap-1 mb-1">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
                      画像 {scheduleSuccessInfo.imageCount}枚
                    </p>
                  )}
                  {scheduleSuccessInfo.text && (
                    <p className="text-[12px] text-[#667781] whitespace-pre-wrap leading-snug line-clamp-3">
                      {scheduleSuccessInfo.text}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 予約送信一覧モーダル */}
      {showScheduledList && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50"
          onClick={() => setShowScheduledList(false)}
        >
          <div
            className="w-full max-w-md rounded-t-2xl bg-white shadow-2xl overflow-hidden pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 pt-5 pb-2 flex items-center justify-between border-b border-[#f0f2f5]">
              <p className="text-[15px] font-bold text-[#111b21]">送信予約 {scheduledMsgsList.length}件</p>
              <button onClick={() => setShowScheduledList(false)} className="text-[#8696a0] text-[13px]">閉じる</button>
            </div>
            <div className="divide-y divide-[#f0f2f5] max-h-72 overflow-y-auto">
              {scheduledMsgsList.map((msg) => {
                const jstDate = new Date(new Date(msg.scheduled_at).getTime() + 9 * 60 * 60 * 1000);
                const pad = (n: number) => String(n).padStart(2, "0");
                const label = `${jstDate.getUTCMonth() + 1}/${jstDate.getUTCDate()} ${pad(jstDate.getUTCHours())}:${pad(jstDate.getUTCMinutes())}`;
                const isEditing = editingScheduledMsgId === msg.id;
                return (
                  <div key={msg.id} className="px-5 py-3 border-b border-[#f0f2f5] last:border-b-0">
                    {isEditing ? (
                      /* 編集モード */
                      <div className="flex flex-col gap-2">
                        <p className="text-[11px] font-bold text-[#8696a0]">送信時間（JST）</p>
                        <input
                          type="datetime-local"
                          value={editSchedAt}
                          onChange={(e) => setEditSchedAt(e.target.value)}
                          className="w-full rounded-lg border border-[#d1d7db] bg-[#f0f2f5] px-3 py-2 text-[13px] text-[#111b21]"
                        />
                        <p className="text-[11px] font-bold text-[#8696a0] mt-1">メッセージ</p>
                        <textarea
                          value={editSchedText}
                          onChange={(e) => setEditSchedText(e.target.value)}
                          rows={4}
                          className="w-full rounded-lg border border-[#d1d7db] bg-[#f0f2f5] px-3 py-2 text-[13px] text-[#111b21] resize-none leading-snug"
                        />
                        <div className="flex gap-2 mt-1">
                          <button
                            onClick={() => void saveScheduledMsgEdit()}
                            disabled={savingScheduledEdit}
                            className="flex-1 rounded-full bg-[#29B6F6] py-2 text-[12px] font-bold text-white disabled:opacity-50"
                          >
                            {savingScheduledEdit ? "保存中…" : "保存する"}
                          </button>
                          <button
                            onClick={() => setEditingScheduledMsgId(null)}
                            className="flex-1 rounded-full border border-[#d1d7db] py-2 text-[12px] font-bold text-[#8696a0]"
                          >
                            キャンセル
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* 通常表示 */
                      <div className="flex items-start gap-3">
                        <button
                          className="flex-1 min-w-0 text-left"
                          onClick={() => openScheduledMsgEdit(msg)}
                        >
                          <p className="text-[12px] font-bold text-[#29B6F6] mb-0.5 flex items-center gap-1">
                            <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="#29B6F6"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                            {label} 送信予定
                            <span className="ml-1 text-[10px] text-[#aaa] font-normal">✎ タップで編集</span>
                          </p>
                          {msg.image_urls?.length > 0 && (
                            <p className="text-[11px] text-[#8696a0]">📎 画像 {msg.image_urls.length}枚</p>
                          )}
                          {msg.text && (
                            <p className="text-[12px] text-[#444] line-clamp-2 whitespace-pre-wrap leading-snug">{msg.text}</p>
                          )}
                        </button>
                        <button
                          onClick={() => cancelScheduledMsg(msg.id)}
                          disabled={cancellingScheduleId === msg.id}
                          className="shrink-0 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-[11px] font-bold text-red-500 disabled:opacity-50"
                        >
                          {cancellingScheduleId === msg.id ? "取消中…" : "キャンセル"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              {scheduledMsgsList.length === 0 && (
                <p className="px-5 py-6 text-center text-[13px] text-[#8696a0]">予約はありません</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4パターン返信ピッカー（ボトムシート） */}
      {showPatternSheet && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
          onClick={(e) => { if (e.target === e.currentTarget) setShowPatternSheet(false); }}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl">
            {/* ヘッダー */}
            <div className="flex items-center justify-between border-b border-[#f0f0f0] px-5 py-3">
              <span className="text-sm font-bold text-[#111b21]">
                {patternLoading ? "✦ 生成中..." : patternDrafts.length > 0 ? `✦ ${patternDrafts.length}案` : "✦ 返信案"}
              </span>
              <div className="flex items-center gap-2">
                {!patternLoading && patternDrafts.length > 0 && (
                  <button
                    onClick={generatePatterns}
                    className="rounded-full border border-[#c8b8ff] bg-[#f5f0ff] px-3 py-1 text-[11px] font-semibold text-[#6c3fc7]"
                  >
                    再生成
                  </button>
                )}
                <button onClick={() => setShowPatternSheet(false)} className="text-[#aaa] text-lg leading-none">✕</button>
              </div>
            </div>

            {/* ローディング */}
            {patternLoading && (
              <div className="flex flex-col items-center justify-center gap-3 py-12">
                <span className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-purple-300 border-t-purple-600" />
                <p className="text-sm text-[#888]">返信案を並列生成中...</p>
              </div>
            )}

            {/* パターンカード一覧 */}
            {!patternLoading && patternDrafts.length > 0 && (
              <div className="max-h-[70vh] overflow-y-auto px-4 py-3 space-y-3">
                {patternDrafts.map((p) => (
                  <div key={p.angle} className="rounded-2xl border border-[#e8e0ff] bg-[#faf7ff] p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="rounded-full bg-[#ede7ff] px-2.5 py-0.5 text-[11px] font-bold text-[#6c3fc7]">
                        {p.label}
                      </span>
                      <button
                        onClick={() => {
                          aiDraftRef.current = p.text;
                          selectedPatternAngleRef.current = p.angle;
                          setReplyDraft(p.text);
                          setShowPatternSheet(false);
                          setTimeout(() => textareaRef.current?.focus(), 50);
                        }}
                        className="rounded-xl bg-[#6c3fc7] px-3 py-1 text-[11px] font-bold text-white active:opacity-80"
                      >
                        使う
                      </button>
                    </div>
                    <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-[#333]">
                      {p.text}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* エラー時 */}
            {!patternLoading && patternDrafts.length === 0 && (
              <div className="flex flex-col items-center gap-2 py-10 text-[#888]">
                <p className="text-sm">生成に失敗しました</p>
                <button onClick={generatePatterns} className="rounded-full border border-[#c8b8ff] bg-[#f5f0ff] px-4 py-1.5 text-[12px] font-semibold text-[#6c3fc7]">
                  再試行
                </button>
              </div>
            )}

            <div className="pb-safe h-4" />
          </div>
        </div>
      )}

      {/* AIXメニュー（ボトムシート） */}
      {showAixMenu && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
          onClick={(e) => { if (e.target === e.currentTarget) { setShowAixMenu(false); setAixInspectLabel(null); } }}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl flex flex-col overflow-hidden" style={{ height: "67vh", maxHeight: "67vh" }}>
            {/* ヘッダー（固定・スクロールしない） */}
            <div
              className="flex items-center justify-between px-5 py-5 flex-shrink-0"
              style={{ background: "linear-gradient(135deg, #1565C0, #2196F3, #4BA8E8)" }}
            >
              <button
                onClick={() => setShowAixManual(true)}
                className="text-[18px] font-bold text-white tracking-wide underline decoration-dotted underline-offset-4 active:opacity-80"
              >
                AIX
              </button>
              <button
                onClick={() => { setShowAixMenu(false); setAixInspectLabel(null); }}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-white text-[15px]"
              >
                ✕
              </button>
            </div>
            {/* ボタン一覧（ここだけスクロール・右にスクロールバー表示） */}
            <div
              className="aix-scroll-area px-3 pt-3 flex flex-col gap-2.5 overflow-y-scroll flex-1 pb-10"
              style={{ scrollbarWidth: "thin", scrollbarColor: "#90a4ae #eef1f5" }}
            >
              {(() => {
                const AIX_INSPECT: Record<string, { inputs: string; process: string; data: string }> = {
                  "1件特にオススメする": {
                    inputs: "物件資料画像（必須）/ お客様条件スクショ（任意）/ 室内イメージURL（任意）",
                    process: "Claude Vision で物件情報を読み取り → 🌟物件名・オススメポイント4〜5項目・退去予定対応の固定フォーマットで生成",
                    data: "☆実例（proposing）/ 差分学習ナレッジ / フレーズ辞書",
                  },
                  "物件ピックアップした": {
                    inputs: "物件画像（複数・任意）/ 内覧カレンダー（自動取得）/ 退去予定メモ（画像から自動読み取り）",
                    process: "内覧誘導 or 申込み誘導の2モードで生成。退去予定ありなら自動案内文を含める",
                    data: "☆実例（property_send）/ カレンダー情報 / お客様希望条件",
                  },
                  "物件確認した（募集状況）": {
                    inputs: "確認結果6パターン（物件あった / 別の部屋が募集してた / 物件なかった / 専任物件だった / 入居日確認した / 室内写真を確認した）/ 物件画像（任意）",
                    process: "パターン別プロンプトで生成。「物件あった」時はカレンダー自動取得して内覧日程を含める。専任・なかったは固定文（AI不使用）",
                    data: "パターン別実例 / ノウハウ（property_check_result）/ 差分学習ナレッジ",
                  },
                  "見積書送る": {
                    inputs: "見積書画像（必須）",
                    process: "Vision OCR で初期費用・割引額・仲介手数料を数値抽出 → 節約額を計算して固定フォーマット出力 + AIカバーレター生成（差分学習ループ対象）",
                    data: "固定テンプレート（計算値）+ AIカバーレター / ☆実例（estimate_sheet）",
                  },
                  "初期費用を説明": {
                    inputs: "貸主からの報酬（家賃1ヶ月分・半月分等＋金額）/ 初期費用への還元額（直近の見積書の割引額が入る）/ 手数料なしのお部屋は一般的な不動産業者との差額（任意）",
                    process: "費用の安さを不審に思われた・聞かれた時に、仕組み（オーナー様からの広告料を還元。仲介手数料はスモラ＝一律2,980円／イエヤス・ギガ＝0円）とこの物件の具体額（〇〇円を貸主から頂き〇〇円を還元）を1通で組み立て。金額が要らない時は「仕組みを説明（金額なし）」",
                    data: "AI不使用（クライアント側で生成・金額は入力値のみ）",
                  },
                  "初期費用について": {
                    inputs: "御見積書の画像（会話で最後に送った御見積書が自動で入る・貼り付け／選択で追加・最大3枚）/ 見積書に無い火災保険の金額（任意）",
                    process: "「家賃だけ払ったら住めるんですか？」「初期費用に何が含まれますか？」等の初期費用の中身の質問に、御見積書を読み取った項目と金額でご質問に答える1通を「会話を合わせる」で作成。日割家賃は「ご入居日によって発生・1日入居ならかからない」だけ（金額は書かない）",
                    data: "御見積書の画像の読み取り（Sonnet 5 Vision）→ 生成（Sonnet 5）。御見積書に無い金額は〇〇円に伏せ字になり送信前チェックで止まる",
                  },
                  "電話する": {
                    inputs: "電話をかける: 用件（任意）・通話URL（アカウントごとに1回登録）／電話終了後: 電話でお話しした内容（箇条書きでOK）",
                    process: "電話をかける: LINEコールの「電話をかける」ボタンのカード → 案内文の順で送信（お客様がボタンを押すと公式LINEに電話がつながる。お客様から電話の依頼があれば「お電話大丈夫です😊！！」から）。電話終了後: 話した内容から「お電話有難うございました😊！！」で始まるお礼とまとめの1通を生成",
                    data: "電話をかける: テンプレ（AI不使用）／電話終了後: 生成（Sonnet 5）。メモに無い金額・日付・時刻・号室は〇〇に伏せ字になり送信前チェックで止まる",
                  },
                  "お部屋探し条件ヒアリング": {
                    inputs: "なし（会話履歴を自動取得）",
                    process: "条件フォーム①〜⑧をワンタップ送信。会話に合わせたAI導入メッセージを添える",
                    data: "フレーズ辞書（hearing_followup）/ 直近会話履歴",
                  },
                  "内覧日を調整する": {
                    inputs: "候補日程をタップ選択（会話履歴・カレンダーを自動取得）",
                    process: "選択日程からAI文生成 → 確認画面を経て送信。カレンダー情報があれば内覧可能日時を全日程漏れなく含める",
                    data: "フレーズ辞書（viewing_invite）/ 差分学習ナレッジ / 直近会話履歴",
                  },
                  "申込（誘導・決定）": {
                    inputs: "空室状況（空室 / 退去予定）/ 退去予定日（任意）",
                    process: "ワンタップで即生成 → 確認後送信。見積書送信済みかを直近メッセージから自動検出してテンプレートを切り替え",
                    data: "☆実例（application_push）/ 直近会話履歴",
                  },
                  "待ち合わせ場所": {
                    inputs: "物件資料画像（任意）/ 物件名・住所 / 日程（必須）/ 時間（任意）",
                    process: "物件資料画像からOCRで物件名・住所を自動取得 → 日時を入力 → テンプレートを組み立て",
                    data: "AI不使用（クライアント側で生成）",
                  },
                  "挨拶（内覧前・内覧後）": {
                    inputs: "内覧前 / 内覧後の選択・内覧日時（内覧前のみ）",
                    process: "内覧前後の挨拶文をAI生成。内覧前は日時登録で viewings に保存 → 前後アナウンスを自動送信",
                    data: "☆実例（greeting_viewing）/ 差分学習ナレッジ / 直近会話履歴",
                  },
                  "確認した（条件・交渉）": {
                    inputs: "確認先（管理会社・代表・オーナー・近隣月極）/ 確認内容（退去予定日・入居可能日・初期費用・保証会社・駐車場・ペット等）",
                    process: "確認結果の報告文をパターン別プロンプトでAI生成 → 確認後送信",
                    data: "ノウハウ（property_check_result系）/ 直近会話履歴",
                  },
                  "確認します": {
                    inputs: "なし（会話履歴を自動取得）",
                    process: "ワンタップで「確認します」の旨をAI生成 → 確認後送信",
                    data: "フレーズ辞書（hearing_followup）/ 直近会話履歴",
                  },
                  "追客する": {
                    inputs: "補足情報（任意・新着物件あり / 条件変更の提案など）",
                    process: "近況確認から入る追客LINEをAI生成。押しつけがましくならないトーンで2〜4行",
                    data: "フレーズ辞書（urgency_push）/ 差分学習ナレッジ / 直近会話履歴",
                  },
                  "全力サポート": {
                    inputs: "探しているエリア（必須）/ 補足メモ（任意）/ 画像（任意）",
                    process: "査収お礼 → 全域でピックアップしたが条件を完全に満たす物件がない旨 → 新着次第即連絡の約束。Claude AIがスモラトーンで生成",
                    data: "直近会話履歴 / お客様希望条件",
                  },
                };
                return [
                  { color: "#00897B", label: "物件ピックアップした", actionType: "property_send", sub: "ピックアップした物件を送る・退去予定も自動案内", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("property_send"); setShowPropertySendPicker(true); } },
                  { color: "#2196F3", label: "1件特にオススメする", actionType: "property_recommendation", sub: "おすすめ物件をAIが提案", action: () => { openPropertyRecommendationPicker("withImage"); } },
                  { color: "#4CAF50", label: "物件確認した（募集状況）", actionType: "property_check_result", sub: "確認結果を6パターンでAIが報告文を生成", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("property_check_result"); openAixDirect("property_check_result"); } },
                  // 2026-10-20 竹内さん（P1 398b9781）新しいボタン「物件について」→ 募集号室について（建物の募集中の号室・間取り・家賃を一覧で返す・AI なし）
                  { color: "#6D4C41", label: "物件について", actionType: "property_info", sub: "募集号室について: 募集一覧で見た号室・間取り・家賃をそのまま一覧で送る／設備について: 送った物件から設備のある部屋を選んで答える", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("property_check_result"); setAixInitCheckPattern("room_vacancies"); openAixDirect("property_check_result"); } },
                  { color: "#FF9800", label: "見積書送る", actionType: "estimate_sheet", sub: "費用の見積書を作成", action: () => { openEstimateFlow(); } },
                  { color: "#2E7D32", label: "初期費用を説明", actionType: "cost_explain", sub: "安さを不審に思われた時に仕組み＋貸主からの報酬・還元額を1通で説明", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("cost_explain"); openAixDirect("cost_explain"); } },
                  { color: "#558B2F", label: "初期費用について", actionType: "cost_breakdown", sub: "御見積書の画像を貼り付け→会話を合わせるで初期費用の中身（含まれる項目・家賃だけで入居できるか）を説明", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("cost_breakdown"); openAixDirect("cost_breakdown"); } },
                  { color: "#06C755", label: "電話する", actionType: "phone_call", sub: "「電話をかける」ボタン＋案内文を送る／電話が終わったら話した内容からお礼とまとめを作る", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("phone_call"); setShowPhonePicker(true); } },
                  // 2026-10-21 竹内さん C9: 旧【保証会社について】は新しいボタン【審査について】の中の選択肢の1つ（審査内容: 職業・名義・保証人・外国籍・時期・その他）
                  { color: "#3949AB", label: SCREENING_BUTTON, actionType: "guarantor_info", sub: "保証会社について／職業・名義・保証人・外国籍・時期など審査の相談に、確認した結果で答える（必ず Claude）", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setShowScreeningPicker(true); } },
                  { color: "#0288D1", label: "お部屋探し条件ヒアリング", actionType: "condition_hearing", sub: "条件フォーム①〜⑧をワンタップで送信", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("condition_hearing"); openAixDirect("condition_hearing"); } },
                  { color: "#9C27B0", label: "内覧日を調整する", actionType: "viewing_invite", sub: "日程をタップして選択→AI文生成→内覧案内LINEを送信。内覧率UPに直結！", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("viewing_invite"); setShowViewingPicker(true); } },
                  { color: "#00838F", label: "待ち合わせ場所", actionType: "meeting_place", sub: "物件資料から物件名・住所を読み取り→日時指定→待ち合わせ文生成", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("meeting_place"); openAixWithImagePicker("meeting_place"); } },
                  { color: "#E53935", label: "申込（誘導・決定）", actionType: "application_push", sub: "物件名入力orシンプル送信→AI生成→確認後送信", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("application_push"); setShowApplicationPicker(true); } },
                  { color: "#00796B", label: "挨拶（内覧前・内覧後）", actionType: "greeting_viewing", sub: "内覧前後の挨拶をAI生成。内覧前は日時登録でアナウンス自動化・内覧後は内覧の内容を記録", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("greeting_viewing"); setGreetingViewingMode(null); setGreetingViewingDate(""); setGreetingViewingTime(""); setGreetingViewingReport(""); setGreetingViewingTaps({}); setGreetingViewingReportSaved(null); setShowGreetingViewingPicker(true); } },
                  { color: "#546E7A", label: "確認した（条件・交渉）", actionType: "acknowledge_result", sub: "管理会社・代表・オーナー・近隣月極の確認結果をAIが報告文を生成", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setShowKoshoParentPicker(true); } },
                  { color: "#607D8B", label: "確認します", actionType: "acknowledge_check", sub: "ワンタップで確認する旨をAI生成して送信", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("acknowledge_check"); openAixDirect("acknowledge_check"); } },
                  { color: "#8E24AA", label: "追客する", actionType: "followup_revive", sub: "反応が途絶えたお客様への追客LINEをAI生成", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("followup_revive"); setShowFollowupPicker(true); } },
                  { color: "#F57C00", label: "全力サポート", actionType: "zenryoku_support", sub: "物件が見つからない時の全力継続フォロー文をAIが生成", action: () => { setShowAixMenu(false); setAixInspectLabel(null); setActiveAixFlow("zenryoku_support"); openAixDirect("zenryoku_support"); } },
                ].map((item) => {
                  const info = AIX_INSPECT[item.label];
                  const isOpen = aixInspectLabel === item.label;
                  // 2026-09-27（H）: おすすめ枠はブレインの今の判断の AIX だけ（旧は頻度の推薦 /api/aix/suggest・古い判断の見積書でも光っていた）。
                  //   /api/aix/suggest の値（suggestedAixAction）は学習の記録（predicted_action）にだけ使う
                  const isHighlighted = sameAixAction(item.actionType, aixView.menuHighlight);
                  const highlightColor =
                    !isHighlighted ? "" :
                    item.actionType === "property_check_result" ? "#4CAF50" :
                    item.actionType === "meeting_place" ? "#00838F" :
                    item.actionType === "estimate_sheet" ? "#FF9800" : item.color;
                  return (
                    <div
                      key={item.label}
                      className="overflow-hidden rounded-xl transition-all"
                      style={isHighlighted ? {
                        border: `3px solid ${highlightColor}`,
                        boxShadow: `0 0 0 4px ${highlightColor}28, 0 2px 8px ${highlightColor}30`,
                      } : {
                        border: "1.5px solid #dde1e5",
                        boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
                      }}
                    >
                      <div className="flex items-center gap-0">
                        {/* メインボタン */}
                        <button
                          onClick={() => {
                            if (suggestedAixAction && selectedConversation?.id && selectedConversation?.status) {
                              fetch("/api/learn-action-patterns", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  action: "log",
                                  conversation_status: selectedConversation.status,
                                  action_type: item.actionType,
                                  predicted_action: suggestedAixAction,
                                  source: item.actionType === suggestedAixAction ? "suggestion_accepted" : "suggestion_bypassed",
                                  suggestion_source: suggestedAix?.source ?? null,
                                  conversation_id: selectedConversation.id,
                                }),
                              }).catch(() => {});
                            }
                            item.action();
                          }}
                          className="flex flex-1 items-center gap-0 text-left transition-all active:scale-[0.98] active:brightness-95"
                          style={{ background: isHighlighted ? `${highlightColor}08` : "white" }}
                        >
                          <span className="w-[10px] self-stretch flex-shrink-0 rounded-l-[10px]" style={{ background: item.color }} />
                          <div className="px-4 py-5 flex-1">
                            <div className="text-[15px] font-bold text-[#111b21] leading-snug flex items-center gap-2">
                              {item.label}
                              {isHighlighted && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white shrink-0" style={{ background: highlightColor || item.color }}>おすすめ</span>}
                            </div>
                            <div className="text-[12px] text-[#546e7a] leading-normal mt-1.5">{item.sub}</div>
                          </div>
                        </button>
                        {/* 確認ボタン（全アイテム共通） */}
                        <button
                          onClick={() => setAixInspectLabel(isOpen ? null : item.label)}
                          className={`flex h-full items-center px-3 py-7 text-[11px] font-bold transition-colors ${isOpen ? "text-[#1565c0]" : "text-[#b0bec5]"}`}
                        >
                          {isOpen ? "▲" : "確認"}
                        </button>
                      </div>
                      {/* 確認パネル */}
                      {isOpen && info && (
                        <div className="border-t border-[#f0f2f5] bg-[#f8f9ff] px-4 py-3 flex flex-col gap-2">
                          <div>
                            <span className="text-[10px] font-bold text-[#1565c0] uppercase tracking-wide">入力</span>
                            <p className="mt-0.5 text-[12px] text-[#333] leading-5">{info.inputs}</p>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold text-[#00897b] uppercase tracking-wide">処理</span>
                            <p className="mt-0.5 text-[12px] text-[#333] leading-5">{info.process}</p>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold text-[#e65100] uppercase tracking-wide">使用データ</span>
                            <p className="mt-0.5 text-[12px] text-[#333] leading-5">{info.data}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
              {/* 完了した ボタン（AIXメニュー末尾・ステータス変更専用） */}
              <div className="mt-1 overflow-hidden rounded-xl border border-[#E8F5E9]">
                <button
                  onClick={() => { setShowAixMenu(false); setShowCompletePicker(true); }}
                  className="flex w-full items-center gap-0 text-left transition-all active:scale-[0.98] active:brightness-95"
                >
                  <span className="w-[10px] self-stretch flex-shrink-0 rounded-l-[10px] bg-[#4CAF50]" />
                  <div className="flex flex-1 items-center gap-3 px-4 py-4">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E8F5E9]">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M5 12l5 5L19 7" stroke="#4CAF50" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                    </div>
                    <div>
                      <div className="text-[15px] font-bold text-[#2E7D32] leading-snug">完了した</div>
                      <div className="text-[12px] text-[#546e7a] leading-normal mt-0.5">申込完了・契約完了でステータスを更新</div>
                    </div>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AIXマニュアル（AIXメニューの「AIX」タイトルタップで開く） */}
      {showAixManual && <AixManualModal isOpen={showAixManual} onClose={() => setShowAixManual(false)} />}

      {contextMenu && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/20"
          onClick={() => setContextMenu(null)}
        >
          <div
            className="overflow-hidden rounded-2xl bg-white shadow-2xl"
            style={{ minWidth: "270px", maxWidth: "310px" }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* メッセージプレビュー */}
            {contextMenu.text && contextMenu.text !== "[画像]" && (
              <div className="border-b border-[#f0f2f5] px-4 py-3">
                <p className="line-clamp-2 text-[12px] leading-5 text-[#8696a0]">{contextMenu.text}</p>
              </div>
            )}
            {/* アクション横並び */}
            <div className="grid grid-cols-4 px-3 py-4">
              {[
                {
                  icon: (
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#f5f5f5]">
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#333" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/>
                        <line x1="4" y1="22" x2="4" y2="15"/>
                      </svg>
                    </div>
                  ),
                  label: "要対応",
                  action: () => { toggleFlagged(contextMenu.messageId); setContextMenu(null); },
                },
                {
                  icon: (
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#f5f5f5]">
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#333" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
                        <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>
                        <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
                      </svg>
                    </div>
                  ),
                  label: "アナウンス",
                  action: () => {
                    const msg = selectedConversation.messages.find(m => m.id === contextMenu.messageId);
                    if (msg && !announcements.find(a => a.id === msg.id)) setAnnouncements(prev => [...prev, msg]);
                    setContextMenu(null);
                  },
                },
                {
                  icon: (
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#f5f5f5]">
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#333" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
                      </svg>
                    </div>
                  ),
                  label: "コピー",
                  action: () => {
                    if (contextMenu.text && contextMenu.text !== "[画像]") navigator.clipboard.writeText(contextMenu.text);
                    setContextMenu(null);
                  },
                },
                {
                  icon: (
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#f5f5f5]">
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#333" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>
                      </svg>
                    </div>
                  ),
                  label: "部分コピー",
                  action: () => { setPartialCopyMessageId(contextMenu.messageId); setContextMenu(null); },
                },
              ].map((item) => (
                <button
                  key={item.label}
                  onClick={item.action}
                  className="flex flex-col items-center gap-2 rounded-xl px-1 py-2 active:bg-[#f0f2f5]"
                >
                  {item.icon}
                  <span className="text-[11px] font-medium text-[#444]">{item.label}</span>
                </button>
              ))}
            </div>
            {/* 顧客メッセージのみ：この文に返信ボタン */}
            {contextMenu.sender === "customer" && contextMenu.text && contextMenu.text !== "[画像]" && (
              <div className="border-t border-[#f0f2f5] px-3 pb-3 pt-2">
                <button
                  onClick={() => {
                    setTargetOverrideMessage({ id: contextMenu.messageId, text: contextMenu.text });
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-500 py-3 text-[13px] font-bold text-white active:bg-blue-600"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                  </svg>
                  この文に返信
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 部分コピーモーダル */}
      {partialCopyMessageId && (
        <div
          className="fixed inset-0 z-[91] flex items-center justify-center bg-black/60 px-6"
          onClick={() => setPartialCopyMessageId(null)}
        >
          <div
            className="w-full max-w-sm overflow-hidden rounded-3xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4" style={{ background: "linear-gradient(135deg, #1565C0, #2196F3)" }}>
              <div className="text-[15px] font-bold text-white">部分コピー</div>
              <div className="mt-0.5 text-[11px] text-white/70">テキストを長押しして選択→コピーしてください</div>
            </div>
            <div className="p-5">
              <p
                className="text-[15px] leading-6 text-[#111b21]"
                style={{ userSelect: "text", WebkitUserSelect: "text" }}
              >
                {selectedConversation.messages.find(m => m.id === partialCopyMessageId)?.text}
              </p>
            </div>
            <div className="px-5 pb-5">
              <button
                onClick={() => setPartialCopyMessageId(null)}
                className="w-full rounded-2xl py-3 text-[15px] font-bold text-white"
                style={{ background: "linear-gradient(135deg, #1565C0, #2196F3)" }}
              >閉じる</button>
            </div>
          </div>
        </div>
      )}

      {/* 画像ライトボックス（スワイプ対応） */}
      {lightboxImages.length > 0 && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90"
          onClick={() => setLightboxImages([])}
          onTouchStart={(e) => { lightboxSwipeX.current = e.touches[0].clientX; }}
          onTouchEnd={(e) => {
            const delta = e.changedTouches[0].clientX - lightboxSwipeX.current;
            if (delta < -50 && lightboxIndex < lightboxImages.length - 1) {
              setLightboxIndex((i) => i + 1);
            } else if (delta > 50 && lightboxIndex > 0) {
              setLightboxIndex((i) => i - 1);
            }
          }}
        >
          <img
            src={lightboxImages[lightboxIndex]}
            alt="拡大画像"
            className="max-h-[90svh] max-w-[96vw] rounded-xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
          {/* 左矢印 */}
          {lightboxIndex > 0 && (
            <button
              className="absolute left-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-white/20 text-white text-xl"
              onClick={(e) => { e.stopPropagation(); setLightboxIndex((i) => i - 1); }}
            >
              ‹
            </button>
          )}
          {/* 右矢印 */}
          {lightboxIndex < lightboxImages.length - 1 && (
            <button
              className="absolute right-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-white/20 text-white text-xl"
              onClick={(e) => { e.stopPropagation(); setLightboxIndex((i) => i + 1); }}
            >
              ›
            </button>
          )}
          {/* ドットインジケーター */}
          {lightboxImages.length > 1 && (
            <div className="absolute bottom-8 left-0 right-0 flex justify-center gap-1.5">
              {lightboxImages.map((_, i) => (
                <div
                  key={i}
                  className={`h-1.5 w-1.5 rounded-full transition-all ${i === lightboxIndex ? "bg-white scale-125" : "bg-white/40"}`}
                />
              ))}
            </div>
          )}
          {/* 閉じるボタン */}
          <button
            onClick={() => setLightboxImages([])}
            className="absolute right-4 top-[max(16px,env(safe-area-inset-top))] flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-white text-lg"
          >
            ✕
          </button>
        </div>
      )}

      {/* ── チャット内 条件編集モーダル ── */}
      {chatCondEditOpen && chatCondEditFields && (
        <div className="fixed inset-0 z-[60] flex items-end" style={{ background: "rgba(0,0,0,0.5)" }}
          onClick={(e) => { if (e.target === e.currentTarget) { setChatCondEditOpen(false); setChatCondEditId(null); setChatCondEditFields(null); } }}>
          <div className="w-full rounded-t-2xl bg-white overflow-y-auto"
            style={{ maxHeight: "85svh", paddingBottom: "max(env(safe-area-inset-bottom),20px)" }}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#f0f2f5] sticky top-0 bg-white z-10">
              <h2 className="font-bold text-[#111b21] text-[15px]">条件編集</h2>
              <button onClick={() => { setChatCondEditOpen(false); setChatCondEditId(null); setChatCondEditFields(null); }} className="text-[#aaa] text-xl leading-none">✕</button>
            </div>
            <div className="px-5 py-4 space-y-3">
              {([ ["エリア", "desired_area", "例: 大阪市内", "text"], ["間取り", "floor_plan", "例: 1LDK・2DK", "text"], ["家賃 下限（万）", "rent_min", "5", "number"], ["家賃 上限（万）", "rent_max", "7.5", "number"], ["駅徒歩（分）", "walk_minutes", "15", "number"], ["築年数以内", "building_age", "20", "number"], ["入居時期", "move_in_time", "例: 7月・なるべく早く", "text"] ] as [string, keyof typeof chatCondEditFields, string, string][]).map(([label, key, ph, type]) => (
                <div key={key}>
                  <label className="text-[11px] font-semibold text-[#8696a0] mb-1 block">{label}</label>
                  <input type={type} placeholder={ph} step={type === "number" && (key === "rent_min" || key === "rent_max") ? "0.5" : undefined} value={chatCondEditFields[key]} onChange={(e) => setChatCondEditFields((f) => f ? { ...f, [key]: e.target.value } : f)}
                    className="w-full border border-[#e9edef] rounded-xl px-3 py-2 text-sm text-[#111b21] focus:outline-none focus:border-[#2196F3]" />
                </div>
              ))}
              {([ ["こだわり", "preferences", "例: オートロック・ペット可"], ["NG条件", "ng_points", "例: 1階NG・木造NG"], ["その他", "other_requests", "その他の要望"] ] as [string, keyof typeof chatCondEditFields, string][]).map(([label, key, ph]) => (
                <div key={key}>
                  <label className="text-[11px] font-semibold text-[#8696a0] mb-1 block">{label}</label>
                  <textarea placeholder={ph} value={chatCondEditFields[key]} onChange={(e) => setChatCondEditFields((f) => f ? { ...f, [key]: e.target.value } : f)} rows={2}
                    className="w-full border border-[#e9edef] rounded-xl px-3 py-2 text-sm text-[#111b21] focus:outline-none focus:border-[#2196F3] resize-none" />
                </div>
              ))}
            </div>
            <div className="px-5 pb-2">
              <button onClick={saveChatCondEdit} disabled={chatCondEditSaving}
                className="w-full py-3 rounded-xl font-bold text-white text-sm disabled:opacity-40"
                style={{ background: "linear-gradient(135deg, #1565C0, #2196F3)" }}>
                {chatCondEditSaving ? "保存中..." : "保存する"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── チャット内 条件追加モーダル ── */}
      {chatCondAddOpen && (
        <div className="fixed inset-0 z-[60] flex items-end" style={{ background: "rgba(0,0,0,0.5)" }}
          onClick={(e) => { if (e.target === e.currentTarget) { setChatCondAddOpen(false); setChatCondAddId(null); setChatCondAddText(""); } }}>
          <div className="w-full rounded-t-2xl bg-white"
            style={{ paddingBottom: "max(env(safe-area-inset-bottom),20px)" }}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#f0f2f5]">
              <h2 className="font-bold text-[#111b21] text-[15px]">条件追加</h2>
              <button onClick={() => { setChatCondAddOpen(false); setChatCondAddId(null); setChatCondAddText(""); }} className="text-[#aaa] text-xl leading-none">✕</button>
            </div>
            <div className="px-5 py-4">
              <label className="text-[11px] font-semibold text-[#8696a0] mb-1 block">追加したい条件・メモ</label>
              <textarea
                value={chatCondAddText}
                onChange={(e) => setChatCondAddText(e.target.value)}
                placeholder="例: 南向き希望・ペット飼育予定あり"
                rows={4}
                className="w-full border border-[#e9edef] rounded-xl px-3 py-2 text-sm text-[#111b21] focus:outline-none focus:border-[#2196F3] resize-none"
                autoFocus
              />
            </div>
            <div className="px-5">
              <button onClick={saveChatCondAdd} disabled={chatCondAddSaving || !chatCondAddText.trim()}
                className="w-full py-3 rounded-xl font-bold text-white text-sm disabled:opacity-40"
                style={{ background: "linear-gradient(135deg, #388e3c, #43a047)" }}>
                {chatCondAddSaving ? "追加中..." : "追加する"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Brain View — 今日やること */}
      {showBrainView && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-white"
          style={{ maxHeight: "100dvh", overflowY: "auto" }}
        >
          {/* ヘッダー */}
          <div
            className="flex items-center justify-between px-4 py-3 shrink-0 border-b border-[#e9edef]"
            style={{ background: "linear-gradient(135deg,#0d1b3e 0%,#1565C0 100%)" }}
          >
            <span className="text-[17px] font-black text-white tracking-tight">🧠 AIX-META</span>
            <button
              onClick={() => setShowBrainView(false)}
              className="text-white/70 text-xl leading-none px-2 py-1 active:opacity-60"
            >
              ✕
            </button>
          </div>

          {/* カウント */}
          <div className="px-4 py-2 text-[11px] text-[#8696a0] shrink-0 border-b border-[#f0f2f5]">
            要対応 {brainConversations.length} 件
          </div>

          {/* リスト */}
          <div className="flex-1 overflow-y-auto">
            {brainLoading ? (
              <div className="flex items-center justify-center py-16 text-[13px] text-[#8696a0]">
                読み込み中...
              </div>
            ) : brainConversations.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-2">
                <span className="text-4xl">🎉</span>
                <span className="text-[14px] font-bold text-[#111b21]">すべて対応済み！</span>
                <span className="text-[12px] text-[#8696a0]">要対応の顧客はいません</span>
              </div>
            ) : (
              brainConversations.map((conv) => {
                const note = conv.suggestedAixMeta?.note ?? null;
                const action = conv.suggestedAixMeta?.action ?? conv.suggestedNextAix ?? null;
                const actionMeta = action ? AIX_ACTION_META[action as keyof typeof AIX_ACTION_META] : null;
                const isRequired = conv.suggestedAixMeta?.enforcement_level === "required";
                const actionColor = isRequired ? "#DC2626" : (actionMeta?.color ?? "#7C3AED");
                const isAixRequired = conv.suggestedAixMeta?.reply_mode === "aix";
                const firstStep = conv.suggestedAixMeta?.next_steps?.[0] ?? null;
                const allSteps = conv.suggestedAixMeta?.next_steps ?? [];
                const closingStrategy = conv.suggestedAixMeta?.closing_strategy ?? null;
                const enforcementLevel = conv.suggestedAixMeta?.enforcement_level ?? null;
                const replyMode = conv.suggestedAixMeta?.reply_mode ?? null;
                const brainAnalyzedAt = conv.updatedAt ?? null;
                const ageMins = conv.updatedAt
                  ? Math.floor((Date.now() - new Date(conv.updatedAt).getTime()) / 60000)
                  : null;
                const ageLabel = ageMins === null ? "" : ageMins < 60
                  ? `${ageMins}分前`
                  : ageMins < 1440
                  ? `${Math.floor(ageMins / 60)}時間前`
                  : `${Math.floor(ageMins / 1440)}日前`;
                const acct = getAccountMeta(conv.account);
                const linked = linkedCustomerMap[conv.id];
                const isExpanded = expandedBrainConvId === conv.id;

                return (
                  <div key={conv.id} className="border-b border-[#f0f2f5]">
                    {/* メインカード行 */}
                    <div className="flex items-center gap-3 px-4 py-3.5 bg-white">
                      {/* アバター（タップで会話を開く） */}
                      <button
                        className="shrink-0 active:opacity-70"
                        onClick={() => { setShowBrainView(false); openConversation(conv.id); }}
                      >
                        {conv.profileImageUrl ? (
                          <img src={conv.profileImageUrl} alt={conv.customerName} className="h-12 w-12 rounded-full object-cover" />
                        ) : (
                          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#d9fdd3] text-base font-bold text-[#0f8f44]">
                            {getInitial(conv.customerName)}
                          </div>
                        )}
                      </button>

                      {/* コンテンツ（タップで会話を開く） */}
                      <button
                        className="flex-1 min-w-0 text-left active:opacity-70 pr-8 relative"
                        onClick={() => { setShowBrainView(false); openConversation(conv.id); }}
                      >
                        {/* 右上: 時間・AIXバッジ */}
                        <div className="absolute right-0 top-0 flex flex-col items-end gap-0.5">
                          {ageLabel && <span className="text-[10px] text-[#667781]">{ageLabel}</span>}
                          {(conv.suggestedNextAix || conv.suggestedAixMeta) && (
                            <span className="rounded-full bg-[#7C3AED] px-1.5 py-0.5 text-[9px] font-bold text-white leading-none">AIX</span>
                          )}
                        </div>

                        {/* 名前行（要対応リストと同じ構成） */}
                        <div className="mb-0.5 flex h-5 items-center gap-1.5 overflow-hidden">
                          <span className="truncate text-[14px] font-medium text-[#111b21]">{conv.customerName}</span>
                          <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${acct.color}`}>{acct.label}</span>
                          {linked?.propertyStatus && PROPERTY_STATUS_LABELS[linked.propertyStatus] && (
                            <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${PROPERTY_STATUS_COLORS[linked.propertyStatus] ?? "bg-gray-100 text-gray-400"}`}>
                              {PROPERTY_STATUS_LABELS[linked.propertyStatus]}{propertyNeedsAction(linked.propertyStatus, linked.lastPropertySentAt) ? " !" : " ✓"}
                            </span>
                          )}
                          <span className="shrink-0 rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-600">要対応</span>
                          {hotConvIds.has(conv.id) && <span className="shrink-0 leading-none text-sm">🔥</span>}
                          {isAixRequired && <span className="shrink-0 rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold text-white">AIX必須</span>}
                          {/* 2026-10-01: 新着待ち等の約束（期日なし）だけの会話には 🔴必ず を付けない（promise-timing.isWaitPromiseNotes） */}
                          {(openPromises[conv.id] ?? []).some((p) => !isWaitPromiseNotes(p.notes)) && <span className="shrink-0 rounded-full bg-[#d32f2f] px-1.5 py-0.5 text-[9px] font-bold text-white">🔴必ず</span>}
                          {(activeTasks[conv.id] ?? []).map((task) => {
                            if (task.task_type === "property_check") {
                              const days = Math.floor((Date.now() - new Date(task.created_at).getTime()) / 86400000);
                              const color = days >= 7 ? "bg-red-100 text-red-700" : days >= 3 ? "bg-orange-100 text-orange-700" : "bg-purple-100 text-purple-700";
                              return <span key={task.id} className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${color}`}>🔍確認中{days > 0 ? ` ${days}日` : ""}</span>;
                            }
                            return <span key={task.id} className="shrink-0 rounded-full bg-purple-100 px-1.5 py-0.5 text-[9px] font-bold text-purple-700">🏠出し中</span>;
                          })}
                        </div>

                        {/* 脳メモ行 */}
                        {note ? (
                          <div className="truncate text-[11px] font-medium" style={{ color: actionColor }}>→ {note}</div>
                        ) : action && actionMeta ? (
                          <div className="truncate text-[11px] font-medium" style={{ color: actionColor }}>→ {actionMeta.label}</div>
                        ) : (
                          <div className="truncate text-[11px] text-[#b0b8be]">AI分析中...</div>
                        )}
                        {firstStep && <div className="truncate text-[11px] text-[#374151] mt-0.5">▶ {firstStep}</div>}
                        {closingStrategy && <div className="truncate text-[10px] text-[#8696a0] mt-0.5">🎯 {closingStrategy}</div>}
                      </button>

                      {/* 脳機能展開ボタン */}
                      <button
                        className="shrink-0 flex items-center justify-center w-8 h-8 rounded-full active:bg-gray-100"
                        onClick={() => {
                          const nextId = isExpanded ? null : conv.id;
                          setExpandedBrainConvId(nextId);
                          if (!isExpanded && linked?.id && !brainSentProperties[conv.id]) {
                            fetch(`/api/check-property-duplicate?property_customer_id=${encodeURIComponent(linked.id)}`)
                              .then((r) => r.json())
                              .then((d) => {
                                if (Array.isArray(d.list)) {
                                  setBrainSentProperties((prev) => ({ ...prev, [conv.id]: d.list }));
                                }
                              })
                              .catch(() => {});
                          }
                        }}
                        title="脳機能を確認"
                      >
                        <span className="text-[14px]">{isExpanded ? "▲" : "🧠"}</span>
                      </button>
                    </div>

                    {/* 脳機能詳細パネル（展開時のみ） */}
                    {isExpanded && (
                      <div className="bg-[#f8f9fa] px-4 py-3 text-[11px] border-t border-[#e9edef]">
                        <div className="text-[10px] font-bold text-[#8696a0] mb-2">🧠 脳機能確認</div>
                        <div className="space-y-1.5">
                          {/* reply_mode */}
                          <div className="flex items-start gap-2">
                            <span className="shrink-0 text-[#8696a0] w-24">reply_mode</span>
                            <span className={`font-bold ${replyMode === "aix" ? "text-red-600" : replyMode === "auto_reply" ? "text-green-600" : "text-gray-400"}`}>
                              {replyMode ?? "—（未分析）"}
                            </span>
                          </div>
                          {/* AIXアクション */}
                          <div className="flex items-start gap-2">
                            <span className="shrink-0 text-[#8696a0] w-24">AIXアクション</span>
                            <span className="font-bold" style={{ color: action ? actionColor : "#9ca3af" }}>
                              {action ? (actionMeta?.label ?? action) : "—"}
                              {action && <span className="ml-1 text-[#9ca3af] font-normal">({action})</span>}
                            </span>
                          </div>
                          {/* enforcement_level */}
                          <div className="flex items-start gap-2">
                            <span className="shrink-0 text-[#8696a0] w-24">優先度</span>
                            <span className={`font-bold ${enforcementLevel === "required" ? "text-red-600" : enforcementLevel === "recommended" ? "text-amber-600" : "text-gray-500"}`}>
                              {enforcementLevel === "required" ? "🔴 required（緊急）"
                                : enforcementLevel === "recommended" ? "🟡 recommended"
                                : enforcementLevel === "optional" ? "⚪ optional"
                                : "—"}
                            </span>
                          </div>
                          {/* note */}
                          {note && (
                            <div className="flex items-start gap-2">
                              <span className="shrink-0 text-[#8696a0] w-24">ノート</span>
                              <span className="text-[#374151]">{note}</span>
                            </div>
                          )}
                          {/* next_steps */}
                          <div className="flex items-start gap-2">
                            <span className="shrink-0 text-[#8696a0] w-24">次の一手</span>
                            <div className="flex-1">
                              {allSteps.length > 0
                                ? allSteps.map((s, i) => <div key={i} className="text-[#374151]">▶ {s}</div>)
                                : <span className="text-gray-400">—</span>}
                            </div>
                          </div>
                          {/* closing_strategy */}
                          <div className="flex items-start gap-2">
                            <span className="shrink-0 text-[#8696a0] w-24">成約戦略</span>
                            <span className="text-[#374151]">{closingStrategy ?? "—"}</span>
                          </div>
                          {/* 分析時刻 */}
                          <div className="flex items-start gap-2">
                            <span className="shrink-0 text-[#8696a0] w-24">脳分析時刻</span>
                            <span className="text-[#9ca3af]">
                              {brainAnalyzedAt
                                ? (() => {
                                    const mins = Math.floor((Date.now() - new Date(brainAnalyzedAt).getTime()) / 60000);
                                    return mins < 60 ? `${mins}分前` : mins < 1440 ? `${Math.floor(mins / 60)}時間前` : `${Math.floor(mins / 1440)}日前`;
                                  })()
                                : "未分析"}
                            </span>
                          </div>
                          {/* 送付済み物件 */}
                          <div className="flex items-start gap-2 pt-1 border-t border-[#e9edef] mt-1">
                            <span className="shrink-0 text-[#8696a0] w-24">送付済み物件</span>
                            <div className="flex-1">
                              {!brainSentProperties[conv.id] ? (
                                <span className="text-gray-400">読み込み中...</span>
                              ) : brainSentProperties[conv.id].length === 0 ? (
                                <span className="text-gray-400">—（送付履歴なし）</span>
                              ) : (
                                <div className="space-y-0.5">
                                  {brainSentProperties[conv.id].map((p, i) => {
                                    const d = new Date(p.sent_at);
                                    const label = `${d.getMonth() + 1}/${d.getDate()}`;
                                    return (
                                      <div key={i} className="text-[#374151]">
                                        🏠 {p.property_name}　<span className="font-medium">{p.room_no}</span>
                                        <span className="ml-1 text-[#9ca3af]">({label})</span>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

    </main>
  );
}
