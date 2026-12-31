"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { prefetchAnswerFor } from "@/app/lib/prefetch-answer-cache";
import { staffDeviceHeader } from "@/app/lib/staff-device";
import { supabase } from "../lib/supabase";
import { IMAGE_BATCH_MAX } from "../lib/line-image-batch";
import { fetchCalendarSlots, VIEWING_DAY_START, VIEWING_DAY_END, type CalendarDayResult } from "../lib/calendarSlots";
// 2026-10-05 竹内（ゆいと事例）「日程はお客さんから指定がなければいれない」: 開いた時に入れる日（純関数・テストあり）
import { customerViewingDateSpec, resolveViewingInvitePrefill, specExtraYmds, noSpecBehaviorFromEnv, TIME_OF_DAY_WINDOW } from "../lib/viewing-invite-prefill";
// 2026-10-06 竹内（ゆいと・チンシャン事例）「送った物件選択してそこから おこなえるようにする（見積書作成の時のように）」: 内覧の AIX の送った物件の候補
import SentPropertyPicker from "./SentPropertyPicker";
import SentEquipmentRows from "./SentEquipmentRows";
import { equipmentFromQuestion, sentEquipmentFollowups, sentEquipmentInputError, sentEquipmentPickerChoices, type SentEquipmentAnswer } from "../lib/aix-sent-equipment";
import { ABOUT_MAIN_CHOICES, ABOUT_OTHER_CHOICES, ABOUT_PATTERNS, ABOUT_VIA_PATTERNS, ABOUT_MOVE_IN_STATUSES, aboutLabelOf, aboutMoveInInputError, type AboutMoveInStatus, type PropertyAboutFacts } from "../lib/aix-check-about";
import { aixPickerMove1219On, aboutOtherChoicesFor, aboutPatternHas } from "@/app/lib/aix-picker-move-1219"; // 2026-12-19 作業員W1（AIX_PICKER_MOVE_1219 既定 off）
import AixPropertyChoicePicker from "./AixPropertyChoicePicker";
import { aixPropertyChoiceOn, type AixPropertyChoice } from "../lib/aix-property-choices";
import { buildEstimateHref } from "../lib/estimate-handoff";
import { preselectViewingCandidates, latestCustomerTurnStartAt, preselectViewingInvite, splitViewingNames, toggleViewingNames, pickedViewingLabels, viewingInviteMultiEnabled, VIEWING_NAMES_SEP, type ViewingPropertyCandidate } from "../lib/viewing-property-candidates";
// 2026-09-19 竹内（a🤫 事例）: 退去予定物件の「内覧可能日時」は退去日の翌日から（純関数・テストあり）
import { viewableFromYmd, vacancyExtraYmds, resolveVacancySlotEnabled, isBeforeViewable } from "../lib/viewing-window";
import { meetingAddressProblem, meetingTextAddressProblem } from "../lib/meeting-address";
import { viewableFromVacancyDate, vacancyDateLabel } from "../lib/vacating-notice";
// 2026-09-16 竹内（カイナ事例）: 物件確認した — 内覧の流れの判定（サーバと同じ純関数で「流れを続ける」の初期値を出す）
import { resolveViewingThread } from "../lib/viewing-thread";
import { requestedViewingDatesFromMessages, buildViewingSpecificMessage, latestCustomerTurnText, type RequestedViewingDate } from "../lib/viewing-date-request";
// 2026-09-16 竹内（𝒮 さん事例）: 1日に出す時間は1つ。お客様が日にちを指定した日だけその日の空き時間を全部
import { pickDaySlots, limitSlotsPerDay } from "../lib/viewing-slots";
import { placeKeyOf } from "../lib/viewing-slot-plan";
// 2026-09-19 竹内（あい事例）: 2通目は既定で付けない。ボタンを押した時だけセットする
import { canOfferSecondMessage, buildSecondMessage } from "../lib/aix-second-message";
import { customerRequestsPhoneCall, buildCallText, customerAsksStaffCallTime, customerProposedCallTime, PHONE_PURPOSE_PRESETS } from "../lib/phone-call";
import { staffTalkedToday } from "../lib/daily-greeting";
import { countCustomerSentProperties } from "../lib/customer-property-count";
// 2026-09-16 竹内（YUYA 事例）: お客様が送ってくれた物件の名前（SUUMO の共有文等）を候補に出す
import { customerPropertyOptionsForAix, customerNameAfterShareEnvFromPublic } from "../lib/customer-property-names";
import { withBrainPropertyFirst, brainPropertyDisplayEnvFromPublic, brainPickRef, type BrainPropertyPick } from "../lib/brain-property-display";
import { cbImagesByPropertyEnabled, pickCostBreakdownImages, type CbSentRow, type CbMsg } from "../lib/cost-breakdown-images";
import { SCREENING_BUTTON, SCREENING_TOPIC_OPTIONS, SCREENING_RESULT_OPTIONS, screeningTopicLabel, type ScreeningTopic, type ScreeningResult } from "../lib/aix-owner-answers-1021";
// 2026-09-15 竹内（YUYA 事例）: 保証会社について。名寄せ・種類のマスタは lib に1表（画面とサーバで共用）
import { GUARANTOR_COMPANY_MASTER, GUARANTOR_TYPES, GUARANTOR_TYPE_LABELS, resolveGuarantor, resolveGuarantorForText, buildGuarantorListText, detectGuarantorFromMessages, parseGuarantorTypeJa, guarantorTypeJa, normalizeGuarantorType, type GuarantorType } from "../lib/guarantor-companies";
import { extractPropertyLabels } from "../lib/action-ledger";
// 2026-09-17 竹内（現状伝えて・1件訴求）: 探した現状の1文（実送信の骨組み）
import { SITUATION_PRESETS, type SituationKind } from "../lib/recommendation-situation";
// 2026-09-18 竹内: 見積書に添えるキャンペーンの1文（骨組みは実送信の形・中身はスタッフの言葉）
import { buildCampaignLine, CAMPAIGN_PLACEHOLDER } from "../lib/estimate-campaign";

// 2026-10-08 竹内「端末で…竹内か従業員か」: 送った端末の印（x-staff-device・ブラウザごとの ID）を添える（app/lib/staff-device.ts）
const INTERNAL_AUTH_HEADER = { Authorization: `Bearer ${process.env.NEXT_PUBLIC_INTERNAL_API_SECRET ?? ""}`, ...staffDeviceHeader() };
import { weekdayForMonthDay, jstParts } from "../lib/jst-date";
import { detectPlaceholders } from "../lib/validate-reply";
import { firstSentPickupId, pickupIdsForSentFiles } from "../lib/sent-image-order";
import { buildHearingForm, parseConditionText, hearingKnownFromCustomerTexts, mergeHearingKnown } from "../lib/hearing-form";
import { aixCheckStaffNoteEnabled, checkResultStaffNotes } from "../lib/aix-check-staff-note";
import { detectCoResidentWithOccupants } from "../lib/co-resident";
import { APP_FORMAT_SECTIONS } from "../lib/application-format";
import ZumenZipImport from "./ZumenZipImport";
import PickupListImport, { type PickedPickup } from "./PickupListImport";
import { viewingVacancyPickOn, aixToolPickOn, attachChoicesOf, vacateDateFromLines, sameAsPreferred } from "../lib/sent-property-pick";
import { isPlaceholderPropertyName, missingPropertyNameIndexes, missingPropertyNameMessage } from "../lib/property-name-required";
import { meetingSecondLine, meetingDayWordOn } from "../lib/meeting-place-form";
import { CHECK_RESULT_MAX_PROPS as CHECK_MAX_PROPS, circled, checkResultEstimateBundleOn, shouldUseEstimateBundle, buildCheckResultSendPlan, describeSendPlan, type BundlePropertyInput } from "../lib/check-result-estimate-bundle";
import { canonicalRoomNo } from "../lib/room-no";
import { alternativeCheckRecord, staffCaptureUiEnabled, CALL_RESULT_OPTIONS, composeCallReport } from "../lib/staff-capture";
// 2026-12-10 作業員D（竹内さん 12/10 19:15・提案 07f16c38/11e72a73・NEXT_PUBLIC_CHECK_ALT_ASSIST 既定 off）: 別の部屋が募集してた の部屋の読み取り＋残り1部屋
import { checkAltAssistOn, endedRoomFromConversation } from "../lib/check-alt-room";
const CHECK_ALT_ASSIST_ON = checkAltAssistOn();
import { CALL_NOTE_OBJECT_CHOICES, CALL_NOTE_OBJECT_CHARS, CALL_NOTE_PROPERTY_CHARS, composePhoneRecordText, type StaffCallNote } from "../lib/staff-call-note";
import { portalUrlsIn } from "../lib/portal-page-read";
// 2026-10-13 竹内さん（くれあ）: 物件確認した（物件あった）で見積書を同封する時は物件ごとに［資料・見積書 → 費用の文］→ 最後に確認の結果の文。
//   戻す: NEXT_PUBLIC_CHECK_RESULT_ESTIMATE_BUNDLE=off（今まで通りの並び）
const CHECK_ESTIMATE_BUNDLE_ON = checkResultEstimateBundleOn(process.env.NEXT_PUBLIC_CHECK_RESULT_ESTIMATE_BUNDLE);
import { aixTargetProperty, aixTargetPropertyOn } from "../lib/aix-target-property";
import { aixFieldPrefillOn, prefillMeetingDateTime, prefillVacateDate, prefillMoveInAvailable, type ViewingRecord, type PrevAixSend } from "../lib/aix-field-prefill";
import { propertyNamePrefill, meetingPropertyPrefill, areaFromConditions, customerTurnOf, sendModePrefill, prefillNote, summarizePrefillUse, type Prefilled } from "../lib/aix-prefill";import {
  buildCostExplainMessage, buildCostMechanismMessage, costExplainMissing, extractEstimateAmounts, mentionsBrokerFee, parseYen, LANDLORD_FEE_MONTH_OPTIONS,
} from "../lib/cost-explain-text";

export type AixActionType =
  | "condition_hearing"
  | "property_recommendation"
  | "property_send"
  | "viewing_invite"
  | "application_push"
  | "estimate_sheet"
  | "property_check_result"
  | "meeting_place"
  | "acknowledge_check"
  | "followup_revive"
  | "property_search"
  | "zenryoku_support"
  | "cost_explain"
  | "cost_breakdown"
  // 2026-09-15 竹内（H 事例）: 電話をかける（LINEコールの「電話をかける」ボタン＋案内文）／電話終了後（電話でお話しした内容のまとめ）
  | "phone_call"
  | "phone_followup"
  // 2026-09-15 竹内（YUYA 事例）: 保証会社について（物件ごとの保証会社名・種類を入れて一覧＋審査の通りやすさ＋並行審査の勧めを1通で送る）
  | "guarantor_info";

interface LinkedCustomer {
  id: string;
  name: string;
  conditions: string; // フォーマット済みテキスト
}

interface AixModalProps {
  actionType: AixActionType;
  conversationId: string;
  customerName: string;
  account?: string;
  initialImageFile?: File;
  /** 2026-10-01: 見積書作成から戻った時の見積書の画像（AIX【物件オススメ】の ③見積書 にセット） */
  initialEstimateFile?: File;
  linkedCustomer?: LinkedCustomer;
  customerConditions?: string;
  recentMessages?: Array<{ sender: string; text: string; imageUrl?: string; rawCreatedAt?: string }>;
  customerSummary?: string | null;
  lineUserId: string;
  lastScheduledAt?: string;
  lastMessageAt?: string;
  conversationStatus?: string;
  initialFocusPoints?: string[];
  initialTemplateStructure?: Array<{ label: string; text: string }>;
  initialTemplateSample?: string;
  initialSendMode?: "normal" | "new_arrival" | "widen" | "alternative" | null;
  initialViewingReschedule?: boolean;
  initialSendImages?: File[];
  /** 2026-09-24: 売上サポから来た時の property_pickups の行 ID（initialSendImages と同じ並び）。画像がそのままの時だけサーバーに渡す */
  initialPickupIds?: number[];
  initialViewingSpecificMode?: boolean;
  initialViewingVacancy?: boolean;
  initialIsNewArrival?: boolean;
  initialPickupType?: "新規ピックアップ" | "継続ピックアップ" | "条件広げピックアップ" | "新着1件" | "代替ピックアップ" | "現状伝えて1件" | null;
  initialEstimateMulti?: boolean;
  initialAppSubMode?: "push" | "confirm" | "format" | "docs_request" | null;
  initialFollowupSubMode?: "apply_supplement" | "search_continue" | null;
  initialInputText?: string;
  autoConvMatch?: boolean;
  // 2026-09-17 竹内（a🤫 事例）: interior_photo（室内写真を確認した）もブレインから初期値で渡る
  initialCheckPattern?: "available" | "unavailable" | "interior_photo" | "vacate_date" | "mgmt_move_in" | "mgmt_initial_cost" | "mgmt_proxy" | "mgmt_two_person" | "mgmt_occupant" | "mgmt_room_hold" | "mgmt_floor_color" | "mgmt_lifeline" | "mgmt_guarantor" | "mgmt_company" | "mgmt_parking" | "mgmt_pet" | "mgmt_equipment" | "mgmt_availability" | "nearby_parking" | "owner_other" | "mgmt_screening" | "mgmt_application_status" | "mgmt_contract_terms" | "mgmt_rent_negotiation" | "mgmt_surroundings" | "room_vacancies" | "sent_equipment" | "about_move_in";
  /** 2026-10-21 竹内さん C9: AIX【審査について】で選んだ審査内容（mgmt_screening の時だけ） */
  initialScreeningTopic?: ScreeningTopic;
  templateId?: string; // テンプレートモーダル経由で開いた場合のtemplate_id（学習ループ紐付け用）
  onClose: () => void;
  onSend: (text: string, imageUrl?: string, isAix?: boolean) => Promise<void>;
  /**
   * 2026-09-22 竹内「公式LINEから送るような形で物件資料と見積書を横並びに」:
   * 複数の画像を1回の送信にまとめて送る。戻り値は届いた画像（途中で失敗したら届いた分だけ）。
   * 無ければ従来どおり1枚ずつ onSend で送る
   */
  onSendImages?: (imageUrls: string[]) => Promise<string[]>;
  /**
   * 2026-09-24: AIX【物件ピックアップした】で送る直前に、送る画像の File の並びを渡す（売上サポの handoff が
   * 「セットした画像のまま送ったか」を File の同一性で確かめるため。外した・足した時は物件との対応付けをやめる）
   * 2026-09-25: AIX【物件オススメ】も送る直前の物件資料（1枚・無ければ空）を渡す（「変更」で差し替えた物件に送った印を付けない）
   */
  onPropertySendFiles?: (files: File[]) => void;
  /** AIX【電話をかける】: LINEコールの「電話をかける」ボタンのカードを送る（失敗時は例外）。本文はその後に onSend で送る */
  onSendCallButton?: () => Promise<void>;
  // M1: propertyNames / propStatuses = 「物件確認した」で確認した物件名と各物件の状態（同一index対応）
  // M2: estimateSent / propCostNotes = 御見積書の同封有無とOCRで読み取った物件別費用情報
  onAfterSend?: (meta?: { suggestMgmtEquipment?: string[]; suggest2ndHand?: boolean; suggestViewingTemplate?: boolean; suggestViewing?: boolean; scheduled?: boolean; suggestInitialCostTemplate?: boolean; suggestAlternativeSend?: boolean; suggestPropertySend?: boolean; suggestApplicationPush?: boolean; suggestApplicationPushVacating?: boolean; checkPattern?: string; appSubMode?: string; sendMode?: string; wasEdited?: boolean; suggestTemplateCategory?: string; conversationMatch?: boolean; propertyNames?: string[]; propStatuses?: string[]; estimateSent?: boolean; propCostNotes?: string[]; sendKeyword?: string; meetingPropertyName?: string; meetingPropertyAddress?: string; meetingDate?: string; meetingTime?: string; guarantorProperties?: Array<{ name: string; company: string; type: string }>; parallelScreening?: boolean; viewingCandidateText?: string; pickerChoices?: Record<string, unknown>; prefill?: Record<string, unknown> | null; sentPropertyCount?: number; noSecondMessage?: boolean }) => void;
  onDelayedSend?: (seconds: number, sendFn: () => Promise<void>) => void;
  onScheduled?: () => void;
  onVacatingDetected?: (date: string) => void;
  onOpenTemplateFiltered?: (search: string) => void;
  /**
   * 2026-10-01 竹内「AIX 開いたら、確認した要件以外は全てセットされていて…物件名等はセットされていて」:
   * 売上サポで選んで渡した物件（「物件名 号室」・選んだ並び）。物件名の欄の先入れ（aix-prefill.ts propertyNamePrefill）の一番の出所
   */
  prefillPropertyNames?: string[];
  /**
   * 2026-10-13 P1 0593a0aa: ブレインの今の物件（suggested_aix_meta の current_property と判断した顧客発言の時刻）。
   * 物件名の候補の一番上に出すだけ（先入れには使わない）
   */
  brainPropertyPick?: BrainPropertyPick | null;
  /** 2026-12-10 作業員D: 内覧の記録（今の状況の upcomingViewing・待ち合わせの日時の先入れ・NEXT_PUBLIC_AIX_FIELD_PREFILL） */
  viewingRecord?: ViewingRecord | null;
}

/** お客様が送った物件を畳まずに出す件数（これを超えた分だけ「他N件を見る」で畳む） */
const CUSTOMER_PROPERTY_VISIBLE = 5;
/** 2026-12-06 作業員A（竹内さん「物件確認した・見積書送る で、AIX ツールの物件から選択できるようにする」）: この会話の AIX ツールの物件の一覧（NEXT_PUBLIC_AIX_PROPERTY_CHOICE・既定 off） */
const AIX_PROPERTY_CHOICE_ON = aixPropertyChoiceOn(process.env.NEXT_PUBLIC_AIX_PROPERTY_CHOICE);

// 有効な物件ステータス（先頭 count 件）に退去予定("vacating")が含まれるか判定
function isVacating(propStatuses: string[], count: number): boolean {
  return propStatuses.slice(0, count).includes("vacating");
}

// 2026-09-21 竹内「申込ありボタンは物件毎につける」: 申込あり("unavailable")が1件でもあるか。
//   全体の「申込状況」を外したので、送信後の次アクションの判定もここから決める
function hasApplied(propStatuses: string[], count: number): boolean {
  return propStatuses.slice(0, count).includes("unavailable");
}

// 「7/21（月）」等の日付文字列の曜日を月/日から決定論的に再計算して正す
// （AI抽出・手入力の曜日ズレ対策。90日以上過去に見える日付は翌年として補正）
function fixDateWeekday(dateStr: string): string {
  const m = dateStr.match(/(\d{1,2})[\/月](\d{1,2})/);
  if (!m) return dateStr;
  const month = parseInt(m[1], 10);
  const day = parseInt(m[2], 10);
  const now = new Date();
  let year = now.getFullYear();
  if (new Date(year, month - 1, day).getTime() < now.getTime() - 90 * 24 * 3600 * 1000) year += 1;
  const wd = ["日", "月", "火", "水", "木", "金", "土"][new Date(year, month - 1, day).getDay()];
  return dateStr.replace(/[（(][日月火水木金土][）)]/, `（${wd}）`);
}

// 待ち合わせ送信後にカレンダーイベントを作成（fire-and-forget）
function createViewingCalendarEvent(params: {
  meetingDate: string;
  meetingTime: string;
  meetingPropertyName: string;
  meetingPropertyAddress: string;
  customerName: string;
}): void {
  const { meetingDate, meetingTime, meetingPropertyName, meetingPropertyAddress, customerName } = params;
  if (!meetingDate || !meetingTime || !meetingPropertyName) return;

  // 日付パース: "7/2（水）" / "7月2日（水）" → month, day
  const dateMatch = meetingDate.match(/(\d{1,2})[\/月](\d{1,2})/);
  if (!dateMatch) return;
  const month = parseInt(dateMatch[1], 10);
  const day = parseInt(dateMatch[2], 10);
  const now = new Date();
  const candidate = new Date(now.getFullYear(), month - 1, day);
  const year = candidate.getTime() < now.getTime() - 90 * 24 * 3600 * 1000
    ? now.getFullYear() + 1
    : now.getFullYear();

  // 時刻パース: "13:15〜13:45" / "13:15"
  const timeMatch = meetingTime.match(/(\d{1,2}):(\d{2})(?:[〜~-](\d{1,2}):(\d{2}))?/);
  if (!timeMatch) return;
  const startH = parseInt(timeMatch[1], 10);
  const startM = parseInt(timeMatch[2], 10);
  let endH: number, endM: number;
  if (timeMatch[3] && timeMatch[4]) {
    endH = parseInt(timeMatch[3], 10);
    endM = parseInt(timeMatch[4], 10);
  } else {
    const totalMin = startH * 60 + startM + 30;
    endH = Math.floor(totalMin / 60);
    endM = totalMin % 60;
  }

  // JST ISO文字列を直接構築（二重補正バグ修正: new Date(local).getTime() - 9h は誤り）
  const pad = (n: number) => String(n).padStart(2, '0');
  const startAt = `${year}-${pad(month)}-${pad(day)}T${pad(startH)}:${pad(startM)}:00+09:00`;
  const endAt   = `${year}-${pad(month)}-${pad(day)}T${pad(endH)}:${pad(endM)}:00+09:00`;

  supabase.from("calendar_events").insert({
    title: `${customerName} 内覧 ${meetingPropertyName}`,
    event_type: "viewing",
    customer_name: customerName || null,
    start_at: startAt,
    end_at: endAt,
    all_day: false,
    notes: meetingPropertyAddress ? `住所: ${meetingPropertyAddress}` : null,
  }).then(
    ({ error }) => { if (error) console.warn("[AixModal] カレンダーイベント作成失敗:", error.message); },
    (e) => { console.warn("[AixModal] カレンダーイベント作成失敗:", e); }
  );
}

// fetchレスポンスのHTTPエラー（4xx/5xx）を例外に変換する共通ヘルパー
// 呼び出し側の catch / .catch でエラー処理する（fire-and-forget系はログのみ、UI系はsetError）
async function ensureOk(res: Response): Promise<Response> {
  if (!res.ok) {
    const err = await res.json().catch(() => ({} as { error?: string }));
    throw new Error((err as { error?: string }).error ?? `HTTPエラー: ${res.status}`);
  }
  return res;
}

function stripEmoji(text: string): string {
  return text
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, "")
    .replace(/[\u{2600}-\u{27BF}]/gu, "")
    .replace(/[\u{FE00}-\u{FE0F}]/gu, "")
    .replace(/[ ]{2,}/g, " ")
    .replace(/\n /g, "\n")
    .trim();
}

// カレンダーの日（label「明日 9/16(水)」「9/18(金)」）が 月/日 と一致するか（「9/1」が「9/18」に一致しないよう数で比べる）
function calendarDayIs(label: string, m: number, d: number): boolean {
  const lm = label.match(/(\d{1,2})\/(\d{1,2})/);
  return !!lm && Number(lm[1]) === m && Number(lm[2]) === d;
}

// 日程の欄（「9月18日」「9/18・9/19」）の月日
function parseSpecificDates(text: string): Array<{ m: number; d: number }> {
  const out: Array<{ m: number; d: number }> = [];
  for (const mm of (text || "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).matchAll(/(\d{1,2})\s*[月\/／]\s*(\d{1,2})/g)) {
    const m = Number(mm[1]);
    const d = Number(mm[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && !out.some((x) => x.m === m && x.d === d)) out.push({ m, d });
  }
  return out;
}

// 採用した日付に一致するカレンダー日のみ true にする配列を返す
function slotsMatchingDates(days: Array<{ label: string }>, dateText: string): boolean[] {
  const dates = parseSpecificDates(dateText);
  return days.map((day) => dates.some((x) => calendarDayIs(day.label, x.m, x.d)));
}

// 内覧日指定モードの「日程・時間」の初期値をカレンダー空き枠から解決する（2026-09-15 隼斗事例で作り直し）
// - お客様の希望日（最新の発言・断りの文を除く）があれば、その日を必ず使う（別の日に置き換えない）。時間はその日の空き枠を全部（"11:00〜13:00 16:00〜18:00"）
//   希望日が予定で埋まっている時は時間を空欄にする（スタッフが判断する）
// - 2026-09-19 竹内（a🤫 事例）「お客さんから9月20日内覧希望と言われていないのに、ここ9月20日と出てしまっている。
//   ここは、お客さんからの日付指定が合った場合のみにする」
//   → 希望日が無い時は **null**（日程・時間とも空欄）。この欄は「お客様が希望した日付」を返す欄なので、
//     こちらが勝手に決めた日を入れると、言われていない日を「ご希望の日」として返してしまう。
//     こちらから日にちを出すのは通常モード（内覧可能日時のカレンダー）の役目。
// - 空き枠が全くない場合も null（日程・時間とも空欄のまま手動入力を促す）
function resolveViewingSpecificDefaults(
  days: Array<{ label: string; slots: string[]; fullyBooked: boolean }>,
  requested: ReadonlyArray<RequestedViewingDate>,
): { date: string; times: string } | null {
  if (requested.length === 0) return null;
  const date = requested.map((r) => `${r.m}月${r.d}日`).join("・");
  const first = days.find((d) => calendarDayIs(d.label, requested[0].m, requested[0].d));
  // 希望日が1日だけなら、その日の空き時間を全部（𝒮・隼斗の型）。複数日を並べる時は1日1つ（実送信の型は日付の数＝枠の数）
  const times = first && !first.fullyBooked ? pickDaySlots(first.slots, requested.length === 1).join(" ") : "";
  return { date, times };
}

const AIX_TEMPLATES: Record<AixActionType, { rules: string[]; template: string }> = {
  condition_hearing: {
    rules: ["挨拶ルールに従い冒頭を自動生成", "①〜⑧の条件フォームを固定テンプレで送信", "一言補足があれば任意入力"],
    template: "[名前]さんお世話になっております！！\nこの度はお問い合わせいただきありがとうございます😊！！\nお部屋探しのお手伝いをさせて頂きます！！\n\n（ご希望のお部屋探しご条件）\n①ご入居時期\n②ご希望家賃（管理費込み）\n③ご希望間取り\n④ご希望築年数\n⑤ご希望エリア・最寄り駅\n⑥駅からの徒歩分数\n⑦初期費用ご予算\n⑧その他こだわり条件\n\n何卒よろしくお願い致します😌！！",
  },
  property_recommendation: {
    rules: ["物件資料画像をVisionで読み取り", "お客様希望条件と照合", "退去予定あれば自動案内文を追加"],
    template: "🌟【物件名】\n築年数・間取り・面積・駅徒歩\nオススメ①②③④\n初期費用・退去予定（あれば）\n[お客様名]さんお気に召されましたらご案内させて頂きます！！",
  },
  property_send: {
    rules: ["物件画像（複数）を添付", "カレンダーから内覧可能日時を自動取得", "退去予定物件は画像から自動読み取り", "内覧誘導 or 申込み誘導モードで切替"],
    template: "○○から[お客様名]さんご希望のご条件に合ったお部屋ピックアップさせて頂きました！！\n[物件情報]\n[カレンダー or 申込み誘導]\n[お客様名]さんお気に召されましたらお部屋ご都合よろしいお日にちにご案内させて頂きます！！",
  },
  property_check_result: {
    rules: ["物件あった → カレンダー自動取得で内覧誘導", "見積書の下の「🏦 保証会社」に会社名を入れると、御見積書の直後に保証会社の説明が入る（種類は名前から自動・手で直せる）", "別の部屋（同じ間取り）→ 固定テンプレ厳守", "別の部屋（違う間取り）→ 固定テンプレ厳守", "物件なかった → お詫び＋引き続き探す旨"],
    template: "【同じ間取り】\nお送り頂きました[物件名]◯階部分ですが確認しましたところ募集終了しておりました！！\n別の階数となりますが、同じ間取りで\n[物件名]で現在募集中のお部屋御座いましたので、最大限割引しました御見積書と併せてお送りさせて頂きました！！\nお手隙の際にご査収ください！！\n\n【違う間取り】\nお送り頂きました[物件名]◯階部分ですが確認しましたところ募集終了しておりました！！\n別の階数となりますが\n同じ間取りのお部屋で現在募集中のお部屋が御座いますので、最大限割引しました御見積書と併せてお送りさせて頂きました！！\nお手隙の際にご査収ください！！",
  },
  estimate_sheet: {
    rules: ["見積書画像をVisionでOCR読み取り", "初期費用・割引額・節約額を計算", "固定フォーマットで出力（AI文は不使用）"],
    template: "【物件名 号室】\n初期費用さらに🌟〇〇円割引させて頂き\n初期費用：〇〇円\n[アカウント名]なら一般的な不動産業者より〇〇円節約出来ます！！",
  },
  viewing_invite: {
    rules: ["会話履歴とカレンダーを自動取得", "ワンタップで即生成 → 確認後送信", "カレンダーがあれば内覧可能日時を自動で含める"],
    template: "[お客様名]さんいかがでしょうか！！\nぜひご内覧させていただきたいのですが\n直近ですと\n[日程]\nご都合いかがでしょうか！！",
  },
  application_push: {
    rules: ["申込誘導（シンプル/退去予定/部屋抑えて内覧）or 申込確定を選択", "見積書送信済みか会話から自動検出", "初めての申込のお客様には審査・キャンセル無料の不安解消を1行追加", "ワンタップで即生成 → 確認後送信"],
    template: "[物件名]は[具体的な根拠]でかなりオススメのお部屋となります！！\n[お客様名]さんお気に召されましたらお申込み是非ご検討ください😊！！\n気になる点ございましたらお気軽にお申し付けください！！",
  },
  meeting_place: {
    rules: ["物件資料画像から物件名・住所をAIが自動読み取り", "日程・時間を入力して待ち合わせ文を生成", "時間あり→確定文 / 時間なし→調整文 の2パターン対応"],
    template: "かしこまりました！！\n〇〇日ご案内させて頂きます！！\n\n〇〇日〇〇時に[物件名]\n現地エントランスお待ち合わせで何卒よろしくお願い致します！！\n住所: [住所]",
  },
  acknowledge_check: {
    rules: ["確認する旨をシンプルに伝える", "補足があれば追加"],
    template: "[名前]確認いたします！！\nお待ちくださいませ！！",
  },
  followup_revive: {
    rules: ["反応が途絶えたお客様への追客メッセージ", "興味を再燃させる一言"],
    template: "[名前]その後いかがでしょうか！！\nお部屋お探しのお手伝いをさせて頂きます！！",
  },
  // 2026-10-07 竹内「文の質をあげてボタンとしてつかっていく」: 生成の分岐が無く押しても作れなかった → 手打ち 517通の型で作る（property-search-promise.ts）
  property_search: {
    rules: ["お客様のご希望（条件の追加・変更・お願い）を受けて、その条件でピックアップしてお送りすると約束する1通", "補足メモに今回探す条件を書くと最優先で入る（例：家賃上限を12万に・大国町に絞る）", "物件名・内覧・見積・確認の約束は書かない（入ると送信前に注意）"],
    template: "かしこまりました！！\n〇〇周辺全域から[お客様名]さんにオススメできるお部屋ピックアップしてお送りさせて頂きます😊！！",
  },
  zenryoku_support: {
    rules: ["査収お礼 → 全域ピックアップしたが条件を完全には満たせない旨 → 引き続き新着をお送りする約束", "丁寧・熱心・前向きなトーンで生成", "顧客名は〇〇さんと呼ぶ"],
    template: "ご査収頂きありがとうございます😊！！\n[エリア]全域を含めて[お客様名]さんのご条件に合った物件ピックアップさせて頂きましたところ…\n引き続き新着でオススメ出来るお部屋募集に出次第お送りさせて頂きます！！",
  },
  cost_explain: {
    rules: [
      "費用の安さを不審に思われた・聞かれた時に使う",
      "貸主からの報酬と還元額を入力 → 仕組みと具体額を1通で生成（AI不使用）",
      "💡 仕組みを説明（金額なし）を選べば、報酬額を入れずに仕組みだけの1通が作れる",
      "仲介手数料の書き方はアカウントで変わる: スモラ＝一律2,980円／イエヤス・ギガ＝0円",
      "貸主から手数料が無いお部屋は「割引出来ないが一般的な不動産業者より〇〇円お得」",
    ],
    template: "【スモラ】ご質問ありがとうございます😊！！\n弊社は仲介手数料2,980円のみでご案内させて頂いております！！オーナー様からの広告料をお客様に還元させて頂いている仕組みのため、初期費用を一般的な不動産業者様よりお安くご提案出来ております！！\n\n他社様との金額差はこの還元の有無によるものですので、ご安心ください😊！！\n\nこちらの物件は貸主から[家賃1ヶ月分の]手数料を弊社不動産仲介会社は頂く事が出来ます！！\n[報酬]円を貸主から頂き、そこから[還元額]円を[お客様名]さんの初期費用に還元させて頂きますので、弊社としましても利益残りますのでご安心頂けますと幸いです！！\n\n【イエヤス・ギガ】冒頭が「弊社は仲介手数料0円となります！！」に変わります",
  },
  cost_breakdown: {
    rules: ["お客様が初期費用の中身を聞いた時に使う（「家賃だけ払ったら住めるんですか？」「初期費用に何が含まれますか？」）", "御見積書の画像を貼り付けて「会話を合わせる」→ 読み取った項目と金額でご質問に答える1通", "金額は御見積書の数字だけ（無い金額は〇〇円になり送信前に止まる）", "日割家賃は「ご入居日によって発生・1日入居ならかからない」だけ（金額は書かない）"],
    template: "こちら鍵交換費用や必要な初期費用は御見積書に含めさせて頂いております😊！！\n火災保険費用が別途必要な金額となります！！\n\n日割家賃につきましては、1日ご入居の場合はかかりませんので、初期費用を出来る限り抑える場合は1日でのご入居でご契約頂くのがオススメです！！",
  },
  phone_call: {
    rules: ["お客様が電話で話したい・相談したいと言った時、またはこちらから電話でご説明する時に使う", "LINEコールの「電話をかける」ボタンのカード → 案内文の順で送る（お客様がボタンを押すと公式LINEに電話がつながる）", "お客様から電話の依頼があれば「お電話大丈夫です😊！！」から答える（AI不使用）", "通話URLはアカウントごとに1回登録（LINE公式アカウント管理画面 → 設定 → チャット → 通話 → LINEコールを告知）"],
    template: "お電話大丈夫です😊！！\nこちらの電話をかけるボタンよりお電話お願い致します！！",
  },
  phone_followup: {
    rules: ["電話が終わった後に使う", "電話でお話しした内容のメモを入れる → お礼＋決まったこと＋こちらがすること／お客様にお願いすることの1通を作る", "メモに無い金額・日付・時刻・号室は作らない（〇〇になり送信前に止まる）"],
    template: "お電話有難うございました😊！！\n[電話で決まったこと・こちらがすること]\n\n[お客様にお願いすること・補足]\n\n引き続き何卒よろしくお願い致します！！",
  },
  // 2026-09-15 竹内（YUYA 事例）: template は YUYA 9/15 17:31 の実送信の型
  guarantor_info: {
    rules: ["管理会社に保証会社を確認した後に使う", "物件1件＝「保証会社は〇〇となります！！＋種類の1行」の答え（2026-10-07・手打ちの型）／同じ物件に2社＝1社目・2社目の文（10/07 竹内「1社目 2社目にする」）", "物件ごとに物件名・保証会社名・種類を入れる（「＋物件を追加」で何件でも）", "「文面を作る（固定）」は決まった型・「会話を合わせる」は直近の会話に合わせた1通", "入力に無い保証会社名は〇〇になり送信前に止まる", "並行して審査かける ON → 保証会社が被っていないお部屋は並行して審査をかけられる旨が入る"],
    template: "こちら保証会社一覧となります！！\n・[物件名]\nの保証会社は[保証会社名]と独立系の保証会社となりますので、審査基準が緩い保証会社となります😊！！\n\n審査無事通過する為、保証会社が異なるお部屋並行して審査かけさせて頂く事可能です！！\nよろしければお気に召されたお部屋一度審査かけさせて頂きます！！\n\n※保証会社審査通過後、オーナー審査移行するまでキャンセル料不要となります！！",
  },
};

const CONFIG: Record<
  AixActionType,
  {
    title: string;
    emoji: string;
    requiresImage: boolean;
    imageLabel: string;
    description: string;
    inputLabel?: string;
    inputPlaceholder?: string;
  }
> = {
  condition_hearing: {
    title: "ヒアリング",
    emoji: "📋",
    requiresImage: false,
    imageLabel: "",
    description: "お客様に希望条件①〜⑧をヒアリングするフォームを送ります。",
    inputLabel: "一言補足（任意）",
    inputPlaceholder: "例：同居人のお部屋探しにあたって...",
  },
  property_recommendation: {
    title: "物件オススメ",
    emoji: "🏠",
    requiresImage: true,
    imageLabel: "物件画像を選択",
    description: "選択した物件画像をもとに、AIが魅力的な紹介文を生成してLINEで送ります。",
    inputLabel: "おすすめポイント（任意）",
    inputPlaceholder: "例：新築、駅徒歩5分、日当たり良好...",
  },
  viewing_invite: {
    title: "内覧へ！",
    emoji: "📅",
    requiresImage: false,
    imageLabel: "",
    description: "内覧の日程調整メッセージをLINEで送ります。",
    inputLabel: "候補日時（任意）",
    inputPlaceholder: "例：3/28（金）14時、3/29（土）午後...",
  },
  application_push: {
    title: "申込へ！",
    emoji: "✏️",
    requiresImage: false,
    imageLabel: "",
    description: "申込を後押しするメッセージをLINEで送ります。",
    inputLabel: "補足情報（任意）",
    inputPlaceholder: "例：審査書類の準備が整っています...",
  },
  estimate_sheet: {
    title: "見積書送る",
    emoji: "",
    requiresImage: true,
    imageLabel: "見積書画像を選択",
    description: "見積書の画像をAIが読み取り、初期費用の内訳をLINEで送ります。",
  },
  property_send: {
    title: "物件ピックアップした",
    emoji: "📤",
    requiresImage: false,
    imageLabel: "",
    description: "ピックアップした物件の画像を送ります。退去予定で案内できないお部屋がある場合はその情報も入力してください。",
    inputLabel: "内覧可能日時（任意）",
    inputPlaceholder: "例：16日16:00〜18:00、17日16:00〜18:00",
  },
  property_check_result: {
    title: "物件確認した",
    emoji: "▶",
    requiresImage: false,
    imageLabel: "物件・部屋の画像を選択（任意）",
    description: "物件確認の結果をお客さんにLINEで報告します。",
  },
  meeting_place: {
    title: "待ち合わせ",
    emoji: "📍",
    requiresImage: false,
    imageLabel: "",
    description: "物件資料画像から物件名・住所を読み取り、日程・時間を指定して待ち合わせメッセージを生成します。",
  },
  acknowledge_check: {
    title: "確認します",
    emoji: "✅",
    requiresImage: false,
    imageLabel: "",
    description: "確認する旨をお客様にLINEで伝えます。",
    inputLabel: "補足情報（任意）",
    inputPlaceholder: "例：少々お時間いただきます",
  },
  followup_revive: {
    title: "追客する",
    emoji: "📣",
    requiresImage: false,
    imageLabel: "",
    description: "反応が途絶えたお客様への追客メッセージをAIが生成します。",
    inputLabel: "追記メモ（任意）",
    inputPlaceholder: "例：先日送った物件について、新着物件あり",
  },
  property_search: {
    title: "物件を探す",
    emoji: "🔍",
    requiresImage: false,
    imageLabel: "",
    description: "お客様の希望条件をもとに物件を探し、結果をLINEでお伝えします。",
    inputLabel: "補足メモ（任意）",
    inputPlaceholder: "例：予算重視、駅近優先...",
  },
  zenryoku_support: {
    title: "全力サポート",
    emoji: "",
    requiresImage: false,
    imageLabel: "",
    description: "物件がない時に送る全力継続フォロー文をAIが生成します。",
  },
  cost_explain: {
    title: "初期費用を説明",
    emoji: "💴",
    requiresImage: false,
    imageLabel: "",
    description: "費用の安さを不審に思われた・聞かれた時に、仕組み（広告料の還元／スモラは仲介手数料2,980円・イエヤスとギガは0円）とこの物件の具体額を1通で説明します。金額が要らない時は「仕組みを説明（金額なし）」を選んでください。",
  },
  cost_breakdown: {
    title: "初期費用について",
    emoji: "🧾",
    requiresImage: false,
    imageLabel: "",
    description: "初期費用の中身（含まれる項目・家賃だけで入居できるか・別途かかる費用）を聞かれた時に、御見積書の内訳でご質問に答えます。御見積書の画像を貼り付けて「会話を合わせる」を押してください。",
  },
  phone_call: {
    title: "電話をかける",
    emoji: "📞",
    requiresImage: false,
    imageLabel: "",
    description: "「電話をかける」ボタン（LINEコール）と案内文を送ります。お客様がボタンを押すと公式LINEに電話がつながります。",
  },
  phone_followup: {
    title: "電話終了後",
    emoji: "☎️",
    requiresImage: false,
    imageLabel: "",
    description: "電話でお話しした内容を入れると、電話後のお礼とまとめの1通を作ります。",
  },
  guarantor_info: {
    title: "保証会社について",
    emoji: "🏦",
    requiresImage: false,
    imageLabel: "",
    description: "物件ごとの保証会社名と種類（独立系・信販系・信用系）を入れると、保証会社の一覧と審査の通りやすさ、並行して審査をかけられる旨を1通で送ります。",
  },
};

// 保証会社について（2026-09-15 竹内・YUYA 事例）: 物件ごとの入力カード。other = 「その他（テキストで登録）」を選んだ
type GuarantorCard = { id: number; name: string; company: string; type: GuarantorType | ""; other: boolean };
const newGuarantorCard = (id: number): GuarantorCard => ({ id, name: "", company: "", type: "", other: false });
/** 竹内さんの要望「5物件まで入れられ、追加を押したら6件目以降も入れられる」＝初期表示は5枚 */
const GI_INITIAL_CARDS = 5;
const initialGuarantorCards = (): GuarantorCard[] => Array.from({ length: GI_INITIAL_CARDS }, (_, i) => newGuarantorCard(i + 1));
type GuarantorCompanyOption = { name: string; type: GuarantorType; source: "master" | "custom" };

// 申込フォーマットの本文は app/lib/application-format.ts（2026-10-02 移した・YUMA の実送信テストと同じ文）

// 2026-09-17 竹内（YUYA 事例）: 会話から保証会社名を拾う一覧は app/lib/guarantor-companies.ts に一本化した
//   （旧: ここに11社だけの別の一覧があり、名寄せ・種類・語境界の判定が画面とサーバで食い違っていた）

// condition_hearing「会話を合わせる」: AI導入文を送信してからフォーム本体を自動送信するまでの秒数
// （見積書テキスト先送りフローの onDelayedSend?.(30, ...) と同じ親管理カウントダウン・キャンセル可能）
const HEARING_FORM_DELAY_SEC = 30;

// condition_hearing: 条件フォーム本体をクライアント側で組み立てる
// /api/aix/action の condition_hearing と同じ関数（app/lib/hearing-form.ts buildHearingForm）。
// AIX生成前でも「フォームのみ送る」を即押せるようにするための初期値で、生成後はAPIの hearing_form が上書きする（API が真実のソース・顧客の行から書き入れる）
// 2026-10-02 竹内さん「フォーマットはそのまま・もらっている条件は項目にいれる」: 旧は既知の項目を消して番号を詰めていた → 8項目を全部・既知は書き入れ
function buildHearingFormText(customerName: string | undefined, condText: string | undefined, customerTexts: string[] = []): string {
  return buildHearingForm(customerName, mergeHearingKnown(parseConditionText(condText ?? ""), hearingKnownFromCustomerTexts(customerTexts)));
}

export default function AixModal({
  actionType,
  conversationId,
  customerName,
  account,
  initialImageFile,
  initialEstimateFile,
  linkedCustomer,
  customerConditions,
  recentMessages,
  customerSummary,
  lineUserId,
  lastScheduledAt,
  lastMessageAt,
  conversationStatus,
  initialFocusPoints,
  initialTemplateStructure,
  initialTemplateSample,
  initialSendMode,
  initialSendImages,
  initialPickupIds,
  initialViewingSpecificMode,
  initialViewingVacancy,
  initialViewingReschedule,
  initialIsNewArrival,
  initialPickupType,
  initialEstimateMulti,
  initialAppSubMode,
  initialFollowupSubMode,
  initialInputText,
  initialCheckPattern,
  initialScreeningTopic,
  templateId,
  autoConvMatch,
  onClose,
  onSend,
  onSendImages,
  onPropertySendFiles,
  onSendCallButton,
  onAfterSend,
  onDelayedSend,
  onScheduled,
  onVacatingDetected,
  onOpenTemplateFiltered,
  prefillPropertyNames,
  brainPropertyPick,
  viewingRecord,
}: AixModalProps) {
  const config = CONFIG[actionType];
  // AIX経由の全送信に isAix=true フラグを付与（挨拶判定から除外するため）
  const sendAsAix = (text: string, imageUrl?: string) => onSend(text, imageUrl, true);

  // ── 2026-09-22 竹内「公式LINEから送るような形で。物件資料と見積書を横並びに／物件ピックアップも10枚までまとめて」──
  //   旧: 画像を1枚ずつ別々に送っていたので、LINE で1枚ずつ大きく表示されていた。
  //   → まとめて1回で送る（onSendImages）。無い時は従来どおり1枚ずつ。戻り値は届いた枚数。
  const sendImageUrlsGrouped = async (urls: string[]): Promise<number> => {
    if (urls.length === 0) return 0;
    if (onSendImages) return (await onSendImages(urls)).length;
    for (const u of urls) await sendAsAix("", u);
    return urls.length;
  };
  const PARTIAL_IMAGE_ERROR = "画像の一部を送れませんでした。もう一度「送信する」を押すと、届いていない画像から続けて送ります";
  /**
   * 画像の並び（files）を、送信済みの位置（sentImageIndexRef）の続きから、最大10枚ずつまとめて送る。
   * 途中で届かなかったら位置を届いた所までにして止める（押し直すと続きから・二重送信しない）
   */
  const sendRemainingImagesGrouped = async (total: number, urlAt: (i: number) => Promise<string>): Promise<void> => {
    let i = sentImageIndexRef.current + 1;
    while (i < total) {
      const end = Math.min(total, i + IMAGE_BATCH_MAX);
      const urls: string[] = [];
      for (let k = i; k < end; k++) urls.push(await urlAt(k));
      const delivered = await sendImageUrlsGrouped(urls);
      sentImageIndexRef.current = i + delivered - 1;
      if (delivered < urls.length) throw new Error(PARTIAL_IMAGE_ERROR);
      i = end;
    }
  };

  // 見積書送る「申込誘導」バッジON時の追加テンプレ文を組み立てる
  // 物件名・号室は parsedEstimate（OCR結果: property_name / room_number）から取得
  const buildEstimateAppealText = (): string => {
    const propName = parsedEstimate?.["物件名"] ?? parsedEstimate?.["property_name"] ?? "";
    const roomRaw = parsedEstimate?.["号室"] ?? parsedEstimate?.["room_number"] ?? "";
    // 2026-10-14 号室は先頭の0を読まない（0302→302・読み取りの化け 1O1→101・room-no.ts）
    const roomCanon = canonicalRoomNo(roomRaw);
    const roomText = roomCanon ? `${roomCanon}号室` : "";
    const propLine = [propName, roomText].filter(Boolean).join(" ");
    const lines = [
      `${customerName}さんお世話になっております！！`,
      propLine,
      "最大限割引した初期費用御見積書となります！！",
      "お気に召されましたらお申込みしお部屋抑えさせて頂きます😊！！",
      "お手隙の際にご査収ください！！",
    ].filter(Boolean);
    const text = lines.join("\n");
    return useEmoji ? text : stripEmoji(text);
  };

  const [showAixScheduleModal, setShowAixScheduleModal] = useState(false);
  const [aixScheduleDateTime, setAixScheduleDateTime] = useState("");
  const [aixScheduleSaving, setAixScheduleSaving] = useState(false);
  const aixLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aixLongPressedRef = useRef(false);
  // NAV-05: 最後に送信成功した画像のindex。送信失敗→「送信する」再押下時に送信済み画像をスキップして重複送信を防ぐ
  const sentImageIndexRef = useRef<number>(-1);
  // ① UX: 同じFileオブジェクトの二重アップロード防止キャッシュ（generate→handleSendで同一画像を2回上げない）
  const uploadCacheRef = useRef<Map<File, string>>(new Map());
  // ② UX: actionTypeごとの送信済みステップ番号。送信失敗→「送信する」再押下時に送信済みステップをスキップして重複送信を防ぐ
  const sentStepRef = useRef<Record<string, number>>({});
  // AIX完了後テンプレ誘導: /api/aix/action レスポンスの suggest_template_category を保持し、onAfterSend で親（page.tsx）へ渡す
  const suggestTemplateCategoryRef = useRef<string | null>(null);
  // 直近の生成が「会話を合わせる」（conversation_match）だったか。
  // onAfterSend 経由で log-aix-usage の conversation_match に記録され、analyze-aix-adapt cron の学習対象になる
  const lastGenConvMatchRef = useRef(false);
  // M1: 「物件確認した」で確認した物件名と各物件の状態。
  // onAfterSend 経由で log-aix-usage の property_names / prop_statuses に記録され、
  // brain-core が【物件別空き状況（確定事実）】としてプロンプトに注入する。
  // generate() の冒頭で必ずクリアし、パターン切替時に前回の値が残らないようにする（同一index対応）
  const lastCheckPropNamesRef = useRef<string[]>([]);
  const lastCheckPropStatusesRef = useRef<string[]>([]);
  // M2: 御見積書を同封したか / 見積書OCRから抽出した物件別費用メモ（割引額・クリーニング費用・初期費用）。
  // onAfterSend 経由で log-aix-usage の estimate_sent / prop_cost_notes に記録され、
  // brain-core が【同封済み御見積書の費用情報】として、generate-reply が estimatePromised 判定に使う。
  const lastEstimateSentRef = useRef(false);
  const lastPropCostNotesRef = useRef<string[]>([]);
  // 保証会社について: 送った物件×保証会社×種類（onAfterSend → log-aix-usage → sent_facts）。generate() 冒頭でクリア
  const lastGuarantorPropsRef = useRef<{ name: string; company: string; type: string }[]>([]);
  const lastGuarantorParallelRef = useRef(false);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>("");
  // 2026-10-06 竹内「ここおしたら画像拡大されるようにする 確認用に」: 物件資料の画像をタップで全画面に拡大
  const [zoomImage, setZoomImage] = useState<string>("");
  // 全力サポート専用: 複数画像
  const [zenryokuImages, setZenryokuImages] = useState<File[]>([]);
  const [zenryokuImagePreviews, setZenryokuImagePreviews] = useState<string[]>([]);
  // 物件オススメ専用: 新着フラグ（ピッカーから新着1件が選ばれた場合は初期ON）
  const [isNewArrival, setIsNewArrival] = useState(initialIsNewArrival ?? false);
  // 物件オススメ専用: お客さんの条件スクショ
  const [conditionImageFile, setConditionImageFile] = useState<File | null>(null);
  const [conditionImagePreview, setConditionImagePreview] = useState<string>("");
  // 2026-09-17 竹内「現状伝えて1件オススメのピッカー」: 探した現状（🌟より前に置く1文の材料）
  //   実送信にある2つだけをチップにし、それ以外はスタッフ自身の言葉（創作した言い回しを持たせない）
  const isSituationMode = initialPickupType === "現状伝えて1件";
  const [situationKind, setSituationKind] = useState<SituationKind>("vacancy_none");
  const [situationArea, setSituationArea] = useState<string>("");
  const [situationNote, setSituationNote] = useState<string>("");
  // 物件オススメ専用: 室内イメージURL（任意）
  const [propertyImageUrl, setPropertyImageUrl] = useState("");
  const [inputText, setInputText] = useState(initialInputText ?? "");
  // 物件オススメ専用: 特に強調するポイント（複数選択可）。テンプレートモーダルから引き継ぐ場合は initialFocusPoints で渡す
  const [recommendFocusPoints, setRecommendFocusPoints] = useState<string[]>(initialFocusPoints ?? []);
  const [recSimpleMode, setRecSimpleMode] = useState(false);
  // 2026-10-01 竹内「(iii)『2通目を送らない』と決めた時だけ、1通目に締めを付ける」: 物件オススメの切り替え（既定 OFF＝1通目は締めなし・締めは2通目）。
  //   ON → /api/aix/action に closing_in_first=true（1通目に刺さり具合の締め）・送信後は「続きを送る」テンプレのバナーを出さない（2通目を送らないと決めたので）
  const [recClosingInFirst, setRecClosingInFirst] = useState(false);
  const [ackCheckPreset, setAckCheckPreset] = useState<"daihyo_initial_cost" | "kanri_boshu" | null>(null);
  const [loading, setLoading] = useState(false);
  type GenPhase = "idle" | "uploading" | "prepare" | "generating" | "finalizing";
  const [genPhase, setGenPhase] = useState<GenPhase>("idle");
  const [genLabel, setGenLabel] = useState("");
  const genAbortRef = useRef<AbortController | null>(null);
  const genReqIdRef = useRef(0);
  const autoConvMatchFiredRef = useRef(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<string>("");
  const [preview2, setPreview2] = useState<string>(""); // 申込催促系：1分後送信の2通目
  const [aiDraft, setAiDraft] = useState<string>("");
  // condition_hearing: APIが返す条件フォームテンプレ（「フォームのみ送る」ボタンで別送する。マウント時にクライアント側でも組み立て）
  const [hearingFormText, setHearingFormText] = useState<string>("");
  // condition_hearing: 「会話を合わせる」で生成したか（true なら送信時に導入文→30秒後フォーム自動送信の2通フロー）
  const [hearingConvMatchMode, setHearingConvMatchMode] = useState(false);
  const [aixNotice, setAixNotice] = useState<string>("");
  // 2026-09-27 竹内「状態（ピッカー）と逆の文は注意を出して止める」: サーバーの send_hold（物件確認した・募集中なのに募集していない文 等）。
  //   生成したままの文で「送信」を押した1回目は送らずに理由を出す。直したか、もう一度押せば送る
  const sendHoldRef = useRef<{ reason: string; text: string; acknowledged: boolean } | null>(null);
  const [parsedEstimate, setParsedEstimate] = useState<Record<string, string> | null>(null);
  // ① LL-07: 見積書カバーレター（AI生成・送信+学習ループ対象）
  // 2026-10-01: カバーレターは画面に出さず学習にも保存しない（下の送信の所のコメント）。受け取りだけ残す
  const [, setEstimateCoverLetter] = useState<string>("");
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [previewBackup, setPreviewBackup] = useState<string>("");
  // 全画面編集オーバーレイ: iOSキーボード対応（visualViewportに高さ・位置を追従させる）
  // fixed inset-0 はレイアウトビューポート基準のため、iOSでキーボードが開くと
  // textarea下部と送信ボタンがキーボードの裏に隠れ、キャレット表示のための
  // 強制スクロールで画面が跳ねる。vv.height/offsetTopに追従させて防ぐ。
  const [editViewport, setEditViewport] = useState<{ height: number; top: number; keyboardOpen: boolean } | null>(null);
  const [useEmoji, setUseEmoji] = useState(true);
  const [showTemplateInfo, setShowTemplateInfo] = useState(false);
  const [topPhrases, setTopPhrases] = useState<{ phrase: string; usage_count: number }[]>([]);
  const [floorPlanTouched, setFloorPlanTouched] = useState(false);
  // 物件確認した専用（vacate_date / mgmt_move_in / mgmt_initial_cost は「管理会社に確認した」ピッカー経由の専用パターン）
  const [checkPattern, setCheckPattern] = useState<"available" | "alternative" | "unavailable" | "exclusive" | "move_in_date" | "interior_photo" | "other_room_check" | "vacate_date" | "mgmt_move_in" | "mgmt_initial_cost" | "mgmt_proxy" | "mgmt_two_person" | "mgmt_occupant" | "mgmt_room_hold" | "mgmt_floor_color" | "mgmt_lifeline" | "mgmt_guarantor" | "mgmt_company" | "mgmt_parking" | "mgmt_pet" | "mgmt_equipment" | "mgmt_availability" | "nearby_parking" | "owner_other" | "mgmt_screening" | "mgmt_application_status" | "mgmt_contract_terms" | "mgmt_rent_negotiation" | "mgmt_surroundings" | "room_vacancies" | "sent_equipment" | "about_move_in" | null>(initialCheckPattern ?? null);
  // 管理会社確認パターンかどうか（テキスト入力のみで生成できる簡易フロー）
  const isMgmtCheck = checkPattern === "vacate_date" || checkPattern === "mgmt_move_in" || checkPattern === "mgmt_initial_cost" || checkPattern === "mgmt_proxy" || checkPattern === "mgmt_two_person" || checkPattern === "mgmt_occupant" || checkPattern === "mgmt_room_hold" || checkPattern === "mgmt_floor_color" || checkPattern === "mgmt_lifeline" || checkPattern === "mgmt_guarantor" || checkPattern === "mgmt_company" || checkPattern === "mgmt_parking" || checkPattern === "mgmt_pet" || checkPattern === "mgmt_equipment" || checkPattern === "mgmt_availability" || checkPattern === "nearby_parking" || checkPattern === "owner_other"
    // 2026-10-20 竹内さんの新しいピッカー（審査について・申込状況について・契約の条件・家賃の交渉・物件について→募集号室について）
    || checkPattern === "mgmt_screening" || checkPattern === "mgmt_application_status" || checkPattern === "mgmt_contract_terms" || checkPattern === "mgmt_rent_negotiation" || checkPattern === "mgmt_surroundings" || checkPattern === "room_vacancies"
    // 2026-12-08 作業員L2: 物件について→設備について（送った物件ごとの あり／なし／資料に無い）
    || checkPattern === "sent_equipment"
    // 2026-12-10 竹内さんの指示（AI 提案 1cff5e4f）: 物件について→入居日について
    || checkPattern === "about_move_in";
  // 2026-10-20 新しいピッカーの入力（事実はスタッフの選択・入力のまま）
  const [appStatusHas, setAppStatusHas] = useState<"あり" | "なし" | null>(null);
  const [appStatusAhead, setAppStatusAhead] = useState<number>(1);
  const [appStatusFirst, setAppStatusFirst] = useState<"審査中" | "審査待ち" | "不明" | null>(null);
  const [appStatusNoSecond, setAppStatusNoSecond] = useState(false);
  const [screeningOutlook, setScreeningOutlook] = useState<"前向き" | "条件つき" | "別の手" | "厳しい" | null>(null);
  const [screeningTopic, setScreeningTopic] = useState<ScreeningTopic | null>(initialScreeningTopic ?? null);
  // 2026-10-22 審査の結果について（通過／否決／審査中）
  const [screeningResult, setScreeningResult] = useState<ScreeningResult | null>(null);
  const [contractTermsItems, setContractTermsItems] = useState<string[]>([]);
  const [rentNegotiationResult, setRentNegotiationResult] = useState<"下がった" | "下がらなかった" | null>(null);
  const [rentAfter, setRentAfter] = useState("");
  const [parkingKind, setParkingKind] = useState<"car" | "bike">("car");
  const [vacancyRows, setVacancyRows] = useState("");
  // 2026-12-08 作業員L2（竹内さん 12/08 20:30・KB 379f3ca0）物件について→設備について: 設備の名前（お客様の問いから先入れ・直せる）と送った物件ごとの答え
  const [equipmentName, setEquipmentName] = useState("");
  const [equipmentAnswers, setEquipmentAnswers] = useState<Record<string, { name: string; answer: SentEquipmentAnswer }>>({});
  const equipmentItemList = useMemo(() => Object.values(equipmentAnswers), [equipmentAnswers]);
  // 2026-12-10 竹内さんの指示（AI 提案 1cff5e4f）: 物件について の選び肢を広げる（入居日について・初期費用について・退去予定日について・その他物件の事）。
  //   どこから開いたか（about＝物件について／mgmt＝管理会社に確認した）。about の時は文に「管理会社」と言わない（サーバーの check_via=about）
  const [checkVia, setCheckVia] = useState<"mgmt" | "about">(initialCheckPattern === "room_vacancies" || initialCheckPattern === "sent_equipment" || initialCheckPattern === "about_move_in" ? "about" : "mgmt");
  const [aboutOtherOpen, setAboutOtherOpen] = useState(false);
  // 2026-12-19 作業員W1（竹内さんの決め 187445ce・AIX_PICKER_MOVE_1219 既定 off）: 近くの月極駐車場 を 物件について→その他物件の事 へ
  const pickerMoveOn = aixPickerMove1219On();
  const aboutOtherChoices = aboutOtherChoicesFor(ABOUT_OTHER_CHOICES, pickerMoveOn);
  // 物件について の外の選び肢に移ったら mgmt に戻す（同じ check_pattern を管理会社に確認した から開いた時は mgmt のまま）
  useEffect(() => {
    if (checkPattern === "room_vacancies" || checkPattern === "sent_equipment" || checkPattern === "about_move_in") setCheckVia("about");
    else if (!checkPattern || !aboutPatternHas(ABOUT_PATTERNS, checkPattern, pickerMoveOn)) setCheckVia("mgmt");
  }, [checkPattern, pickerMoveOn]);
  // 入居日について の入力（現況・退去予定日・入居可能時期。物件名・号室は欄で）
  const [aboutPropName, setAboutPropName] = useState("");
  const [aboutRoomNo, setAboutRoomNo] = useState("");
  const [aboutStatus, setAboutStatus] = useState<AboutMoveInStatus | null>(null);
  const [aboutVacateDate, setAboutVacateDate] = useState("");
  const [aboutTiming, setAboutTiming] = useState("");
  const aboutMoveInInput = useMemo(() => ({ propertyName: aboutPropName, roomNo: aboutRoomNo, status: aboutStatus, vacateDate: aboutVacateDate, moveInTiming: aboutTiming, guidance: null }), [aboutPropName, aboutRoomNo, aboutStatus, aboutVacateDate, aboutTiming]);
  // 物件の資料（この会話で読んだ書き写し）から読んだ既定値（読めない欄は null・空の欄だけ埋める）
  const [aboutFacts, setAboutFacts] = useState<PropertyAboutFacts | null>(null);
  // 2026-12-10 作業員D（NEXT_PUBLIC_AIX_FIELD_PREFILL）: 資料の物件名が対象の物件と同じだったか・前の AIX の送信（入居可能日の確認の欄の先入れ）
  const [aboutFactsMatched, setAboutFactsMatched] = useState(false);
  const [prevAixSends, setPrevAixSends] = useState<PrevAixSend[]>([]);
  // 設備の名前はお客様の最新の問いから先に入れる（空の時だけ・スタッフが直せる）
  useEffect(() => {
    if (actionType !== "property_check_result" || checkPattern !== "sent_equipment" || equipmentName) return;
    const g = equipmentFromQuestion(latestCustomerTurnText(recentMessages ?? []));
    if (g) { setEquipmentName(g); return; }
    // 2026-12-09 作業員L2（pref_map ⑦'）: 問いに設備の語が無い時だけ、こだわりの地図の必須・強く言った設備を先入れ（サーバーの PREF_MAP_AIX_ABOUT が off なら空が返る＝今まで通り）
    if (!conversationId) return;
    let alive = true;
    fetch(`/api/aix/pref-equipment?conversation_id=${encodeURIComponent(conversationId)}`, { headers: INTERNAL_AUTH_HEADER })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { equipment?: string } | null) => { if (alive && j?.equipment) setEquipmentName((cur) => cur || String(j.equipment)); })
      .catch(() => { /* 先入れなし */ });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, checkPattern, recentMessages]);
  // 2026-10-18 竹内さんの答え④ 周辺の様子（日当たり・音・騒音・周辺の様子）／どこで確かめたか
  const [surroundingsItems, setSurroundingsItems] = useState<string[]>([]);
  const [surroundingsSource, setSurroundingsSource] = useState<"現地" | "管理会社">("現地");
  // 2026-10-18 竹内さんの答え② 室内写真を確認した の中の「現地で撮影した」（写真／動画／両方）
  const [interiorOnsite, setInteriorOnsite] = useState<"写真" | "動画" | "両方" | null>(null);
  useEffect(() => { setAppStatusHas(null); setAppStatusAhead(1); setAppStatusFirst(null); setAppStatusNoSecond(false); setScreeningOutlook(null); setContractTermsItems([]); setRentNegotiationResult(null); setParkingKind("car"); setSurroundingsItems([]); setSurroundingsSource("現地"); setInteriorOnsite(null); }, [checkPattern]);
  // 代理契約の確認結果（2026-09-16 竹内・カイナ事例）: 入れるのは可能／不可だけ。物件名は下の共通の入力（mgmtGuarantorPropertyName）を使う
  const [proxyResult, setProxyResult] = useState<"可能" | "不可" | null>(null);
  // 2026-10-23 竹内さんの決定（2d860ddb）入居者の条件について（お子様の入居・年齢）
  const [occupantPolicy, setOccupantPolicy] = useState<"可能" | "不可" | "条件あり" | null>(null);
  const [occupantCondition, setOccupantCondition] = useState("");
  // 2026-10-18 確かめる人: 二人入居と代理契約は同じ state を使うので、ピッカーを切り替えたら前の選択を消す（代理契約で「可能」→二人入居に替えると「可能」が残り、選ばずに送れた）
  useEffect(() => { setProxyResult(null); }, [checkPattern]);
  useEffect(() => { setOccupantPolicy(null); setOccupantCondition(""); }, [checkPattern]);
  // 2026-10-28 竹内さん #7・#27（aix-hold-floor-picker）: お部屋止めについて（申込可能／申込不可＋理由）・床の色について（色＋補足）
  const [roomHoldResult, setRoomHoldResult] = useState<"申込可能" | "申込不可" | null>(null);
  const [roomHoldReason, setRoomHoldReason] = useState("");
  const [floorColor, setFloorColor] = useState("");
  const [floorColorNote, setFloorColorNote] = useState("");
  useEffect(() => { setRoomHoldResult(null); setRoomHoldReason(""); setFloorColor(""); setFloorColorNote(""); }, [checkPattern]);
  // 2026-10-18 竹内さん 10/18: ライフラインについて（指定なし／指定あり＋連絡先は管理会社に聞いた文字のまま）
  const [lifelineDesignation, setLifelineDesignation] = useState<"指定なし" | "指定あり" | null>(null);
  const [lifelineContacts, setLifelineContacts] = useState("");
  useEffect(() => { setLifelineDesignation(null); }, [checkPattern]);
  // 募集状況確認専用: 募集している / 募集終了した
  const [mgmtAvailabilityStatus, setMgmtAvailabilityStatus] = useState<"available" | "ended" | null>(null);
  // 初期費用確認: サブパターン選択
  const [mgmtCostType, setMgmtCostType] = useState<"estimate" | "negotiation" | null>(null);
  // 駐車場確認専用: 有無・料金・空き状況
  const [mgmtParkingAvailability, setMgmtParkingAvailability] = useState<"あり" | "なし" | null>(null);
  const [mgmtParkingFee, setMgmtParkingFee] = useState<string>("");
  const [mgmtParkingVacancy, setMgmtParkingVacancy] = useState<"空きあり" | "空きなし" | "要確認" | null>(null);
  // 近隣月極駐車場確認専用: 駐車場名・距離・月額料金・空き状況
  const [nearbyParkingName, setNearbyParkingName] = useState<string>("");
  const [nearbyParkingDistance, setNearbyParkingDistance] = useState<string>("");
  const [nearbyParkingFee, setNearbyParkingFee] = useState<string>("");
  const [nearbyParkingVacancy, setNearbyParkingVacancy] = useState<"空きあり" | "空きなし" | "要確認" | null>(null);
  // ペット飼育確認専用: 可否・条件
  const [mgmtPetPolicy, setMgmtPetPolicy] = useState<"可" | "不可" | "相談可" | null>(null);
  const [mgmtPetCondition, setMgmtPetCondition] = useState<string>("");
  // mgmt系共通: 申込誘導 / 内覧誘導（管理会社確認・オーナー確認全パターン）
  const [mgmtGuidanceType, setMgmtGuidanceType] = useState<"申込" | "内覧" | null>(null);
  // 保証会社確認専用: 誘導方向
  const [mgmtGuarantorPushType, setMgmtGuarantorPushType] = useState<"apply" | "viewing" | null>(null);
  // 保証会社確認専用: テキスト入力 + タイプ + OCRローディング
  const [mgmtGuarantorPropertyName, setMgmtGuarantorPropertyName] = useState<string>("");
  const [mgmtGuarantorCompanyName, setMgmtGuarantorCompanyName] = useState<string>("");
  const [mgmtGuarantorType, setMgmtGuarantorType] = useState<"独立系" | "信販系" | "信用系" | "不明" | "">("");
  const [mgmtDocOcrLoading, setMgmtDocOcrLoading] = useState(false);
  // 保証会社確認専用: 画像先送り用URL（generate()後にセット）
  const [previewDocImageUrl, setPreviewDocImageUrl] = useState<string>("");
  // 管理会社確認 全パターン共通: 物件資料添付
  const [mgmtDocImage, setMgmtDocImage] = useState<File | null>(null);
  const [mgmtDocPreview, setMgmtDocPreview] = useState<string>("");
  // 室内写真確認した専用
  const [interiorPhotoUrl, setInteriorPhotoUrl] = useState<string>("");
  const [interiorPhotoFile, setInteriorPhotoFile] = useState<File | null>(null);
  const [interiorPhotoPreview, setInteriorPhotoPreview] = useState<string>("");
  const [interiorPropertyName, setInteriorPropertyName] = useState<string>("");
  // 入居日確認専用: 物件資料画像
  const [moveInImageFile, setMoveInImageFile] = useState<File | null>(null);
  const [moveInImagePreview, setMoveInImagePreview] = useState<string>("");
  // 管理会社確認: 入居可能日 専用
  const [mgmtMoveInImageFile, setMgmtMoveInImageFile] = useState<File | null>(null);
  const [mgmtMoveInImagePreview, setMgmtMoveInImagePreview] = useState<string>("");
  const [moveInPropName, setMoveInPropName] = useState<string>("");
  const [moveInRoomNo, setMoveInRoomNo] = useState<string>("");
  const [moveInVacateDate, setMoveInVacateDate] = useState<string>("");
  const [moveInMonth, setMoveInMonth] = useState<string>("");
  const [moveInPeriod, setMoveInPeriod] = useState<"上旬" | "中旬" | "下旬" | null>(null);
  const [moveInOcrLoading, setMoveInOcrLoading] = useState(false);
  // 2026-09-21 竹内「申込ありボタンは物件毎につける」: 全体の「申込状況」は廃止（物件カードの「申込あり」に一本化）。
  //   state だけ残すと消し忘れの元なので消す。リセット処理も checkPropStatuses 側で足りる。
  // 物件あった専用: 内覧誘導モード（折りたたみ）
  const [showCheckCalendar, setShowCheckCalendar] = useState(false);
  // 物件確認した「別の部屋」専用
  const [checkEndedFloor, setCheckEndedFloor] = useState<number | null>(null);
  const [checkEndedUnit, setCheckEndedUnit] = useState<string>("");
  // 2026-10-14（37af1885 取りこぼしの無い設計）: 代わりに案内するお部屋の号室（任意）。入れると記録（property_names）に別の部屋として残り、
  //   台帳・お客様の状況・ブレインの今の物件の材料に届く（旧は上の「別の部屋が募集してた」は物件名を何も記録しなかった＝120日で9番中0）
  const [checkAltUnit, setCheckAltUnit] = useState<string>("");
  const [checkFloorPlan, setCheckFloorPlan] = useState<"same" | "different" | null>(null);
  // 2026-12-10 作業員D: 「残り1部屋」を押した時だけ文に申込で抑える一文が入る／募集終了だったお部屋を会話から読んだ印
  const [checkOnlyOneRoom, setCheckOnlyOneRoom] = useState(false);
  const [checkEndedFromConv, setCheckEndedFromConv] = useState(false);
  useEffect(() => {
    if (!CHECK_ALT_ASSIST_ON || actionType !== "property_check_result" || checkPattern !== "alternative") return;
    if (checkEndedFloor !== null || checkEndedUnit.trim()) return;
    const r = endedRoomFromConversation(recentMessages ?? [], null);
    if (!r) return;
    if (r.floor != null) setCheckEndedFloor(r.floor);
    if (r.unit) setCheckEndedUnit(r.unit);
    setCheckEndedFromConv(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, checkPattern, recentMessages]);
  // 専任物件だった専用: スクショOCR + 物件名・号室
  const [exclusiveImageFile, setExclusiveImageFile] = useState<File | null>(null);
  const [exclusivePropName, setExclusivePropName] = useState("");
  const [exclusiveRoomNo, setExclusiveRoomNo] = useState("");
  const [exclusiveOcrLoading, setExclusiveOcrLoading] = useState(false);
  // 物件なかった専用: 物件名OCR
  const [checkUnavailablePropName, setCheckUnavailablePropName] = useState("");
  const [checkUnavailableOcrLoading, setCheckUnavailableOcrLoading] = useState(false);
  // 2026-09-16 竹内（YUYA 事例）: お客様が送ってくれた物件（ポータルの共有文）の名前を候補に出し、1タップで物件名欄に入れる
  // 2026-09-21 竹内「反映ボタンあれば、送られた物件名表示されるようにしたら分かりやすい」:
  //   折りたたみをやめて最初から出す。この state は「6件以上ある時に全部出すか」だけに使う
  const [showCustomerPropertyList, setShowCustomerPropertyList] = useState(false);
  // 2026-10-13 竹内（未桜）: 動画の URL・画像の後に名前だけ送ってきた物件（「レジュールアッシュ難波MINAMIです」）も候補に（新しい順・同じ名前は1つ）
  //   画面では process.env.CUSTOMER_NAME_AFTER_SHARE が入らないので NEXT_PUBLIC_CUSTOMER_NAME_AFTER_SHARE を渡す（off で共有文の物件名だけ＝旧と同じ）
  const customerPropertyBaseOptions = useMemo(
    () => customerPropertyOptionsForAix(recentMessages ?? [], customerNameAfterShareEnvFromPublic()),
    [recentMessages],
  );
  // 2026-10-13 P1 0593a0aa（未桜）: 候補の一番上にブレインの今の物件を出す（ブレインの判断が今のお客様の発言に対して新しい時だけ）。
  //   **先入れ（namePrefill）には使わない**＝候補の表示だけ（設計知見 90d263b1・当たり率は scripts/audit-brain-property-display.ts）。
  //   戻す: NEXT_PUBLIC_BRAIN_PROPERTY_DISPLAY=off
  const customerPropertyOptionsWithBrain = useMemo(() => {
    const latestCustomerAt = [...(recentMessages ?? [])].reverse().find((m) => m.sender === "customer")?.rawCreatedAt ?? null;
    return withBrainPropertyFirst(customerPropertyBaseOptions, brainPropertyPick ?? null, {
      latestCustomerAt, env: brainPropertyDisplayEnvFromPublic(), conversationTexts: (recentMessages ?? []).map((m) => m.text),
    });
  }, [customerPropertyBaseOptions, brainPropertyPick, recentMessages]);
  // 2026-10-14 竹内さん「SUUMO の URL を送ってきた時に中身を読む…読めていない所をつなぐ」: 共有文の無い URL だけの発言（120日 211通）は
  //   物件名がどこにも無かった → SUUMO のページを開いて建物名を読み（/api/portal-page-read・portal-page-read.ts）、候補の最後に足す。
  //   **候補の表示だけ**（先入れ・本文には使わない＝ページは古い・別の部屋の掲載もある）。戻す: NEXT_PUBLIC_PORTAL_PAGE_READ=off
  const [portalPageOptions, setPortalPageOptions] = useState<Array<{ name: string; label: string; url: string | null; at: string | null; fromBrain?: boolean; fromPortal: true }>>([]);
  // fix(review): 取りに行くのは URL の並びが変わった時だけ（recentMessages の配列が作り直されるたびに開き直さない＝連打で断られる）
  const portalUrlsKey = useMemo(() => {
    if ((process.env.NEXT_PUBLIC_PORTAL_PAGE_READ ?? "").toLowerCase() === "off") return "";
    const custs = (recentMessages ?? []).filter((m) => m.sender === "customer").slice(-12).reverse();
    const urls: Array<{ url: string; at: string | null }> = [];
    for (const m of custs) {
      // 共有文に物件名がある発言は今まで通り（customerPropertyBaseOptions）
      if (customerPropertyOptionsForAix([{ sender: "customer", text: m.text, rawCreatedAt: m.rawCreatedAt }], {}).length) continue;
      for (const u of portalUrlsIn(m.text)) if (!urls.some((x) => x.url === u)) urls.push({ url: u, at: m.rawCreatedAt ?? null });
    }
    return urls.length ? JSON.stringify(urls) : "";
  }, [recentMessages]);
  useEffect(() => {
    const urls: Array<{ url: string; at: string | null }> = portalUrlsKey ? JSON.parse(portalUrlsKey) : [];
    if (!urls.length) { setPortalPageOptions([]); return; }
    let alive = true;
    fetch("/api/portal-page-read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ urls: urls.slice(0, 3).map((x) => x.url) }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { pages?: Array<{ url: string; status: string; name: string | null; floor: number | null }> } | null) => {
        if (!alive || !j?.pages) return;
        setPortalPageOptions(j.pages.filter((p) => p.status === "ok" && p.name).map((p) => ({
          name: p.name!, label: `${p.name}${p.floor ? ` ${p.floor}階` : ""}（SUUMO のページ）`, url: p.url, at: urls.find((x) => x.url === p.url)?.at ?? null, fromPortal: true as const,
        })));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [portalUrlsKey]);
  const customerPropertyOptions = useMemo(
    () => [...customerPropertyOptionsWithBrain, ...portalPageOptions.filter((p) => !customerPropertyOptionsWithBrain.some((c) => c.name === p.name))],
    [customerPropertyOptionsWithBrain, portalPageOptions],
  );
  /** ブレインの物件がお客様の送った物件に無く、足した時（見出しを「物件の候補」にする＝件数をお客様が送った物件と混ぜない） */
  const customerPropertyHasBrainOnly = customerPropertyOptionsWithBrain.length > customerPropertyBaseOptions.length;
  // 別の部屋について確認した専用: 物件名 + 画像OCR + 有無ピッカー（会話を合わせる専用パターン）
  const [otherRoomPropertyName, setOtherRoomPropertyName] = useState<string>("");
  const [otherRoomImagePreview, setOtherRoomImagePreview] = useState<string>("");
  const [isExtractingOtherRoomName, setIsExtractingOtherRoomName] = useState(false);
  const [otherRoomStatus, setOtherRoomStatus] = useState<"has_room" | "no_room" | null>(null);
  // 物件確認した専用: 複数画像
  const [checkImageFiles, setCheckImageFiles] = useState<File[]>([]);
  const [checkImagePreviews, setCheckImagePreviews] = useState<string[]>([]);
  // 物件確認した「別の部屋」専用: 見積書画像
  const [checkEstimateFile, setCheckEstimateFile] = useState<File | null>(null);
  const [checkEstimatePreview, setCheckEstimatePreview] = useState<string>("");
  // 複数物件対応: 件数 + per-property 画像・見積書・物件名・退去予定日
  const [sentPropertyCount, setSentPropertyCount] = useState<number | null>(null);   // 1〜10（2026-10-13 竹内さん「10件まで」）
  const [checkPropertyCount, setCheckPropertyCount] = useState<number>(1);   // 1〜10
  // 2026-09-15 竹内（みく事例）: 送られた物件数は会話（お客様の最新の発言の物件 URL・画像）から自動で入れる（違えばスタッフが直す）
  const [sentCountAuto, setSentCountAuto] = useState(false);
  const sentCountAppliedRef = useRef(false);
  // 2026-09-16 竹内（カイナ事例）: 内覧の流れが続いている時は「流れを続ける」（新しい日程は出さず「よろしければご案内させて頂きます」で締める）。
  //   会話から自動で初期値を入れ（サーバと同じ純関数）、スタッフが押し直せる。資料が複数枚の物件は「何部屋分か」をチップで入れる（枚数から部屋数は推定しない）
  const [checkViewingContinue, setCheckViewingContinue] = useState(false);
  const [viewingContinueAuto, setViewingContinueAuto] = useState(false);
  const viewingAutoAppliedRef = useRef(false);
  const [checkPropRoomCounts, setCheckPropRoomCounts] = useState<(number | null)[]>(() => Array(CHECK_MAX_PROPS).fill(null));
  // スタッフだけが知っている事実（「同じ間取りのお部屋は301号室と101号室のみ」等）。会話を合わせるでそのまま本文に入る
  const [checkStaffNote, setCheckStaffNote] = useState("");
  const [checkPropImages, setCheckPropImages] = useState<File[][]>(() => Array.from({ length: CHECK_MAX_PROPS }, () => []));
  const [checkPropImagePreviews, setCheckPropImagePreviews] = useState<string[][]>(() => Array.from({ length: CHECK_MAX_PROPS }, () => []));
  const [checkPropEstimates, setCheckPropEstimates] = useState<(File|null)[]>(() => Array(CHECK_MAX_PROPS).fill(null));
  const [checkPropEstimatePreviews, setCheckPropEstimatePreviews] = useState<string[]>(() => Array(CHECK_MAX_PROPS).fill(""));
  const [checkPropNames, setCheckPropNames] = useState<string[]>(() => Array(CHECK_MAX_PROPS).fill(""));
  const [checkPropVacancyDates, setCheckPropVacancyDates] = useState<string[]>(() => Array(CHECK_MAX_PROPS).fill(""));
  // 物件画像追加時の物件名・号室OCR読取中フラグ（per-property）
  const [checkPropOcrLoading, setCheckPropOcrLoading] = useState<boolean[]>(() => Array(CHECK_MAX_PROPS).fill(false));
  // 物件確認「空室あり」専用: per-property 設備情報（駐車場・バイク置き場・ペット・ネット・保証会社）
  type PropFacility = {
    parkingAvail: 'あり' | 'なし' | null;
    parkingFee: string;
    parkingVacancy: '空きあり' | '空きなし' | '要確認' | null;
    bikeParking: 'あり' | 'なし' | null;
    bikeParkingFee: string;
    bikeParkingNote: string;
    petPolicy: '可' | '不可' | '相談可' | null;
    petCondition: string;
    internet: 'あり' | 'なし' | null;
    internetDetail: string;
    // 2026-09-17 竹内（YUYA 事例）: 保証会社は物件ごとに「名前＋種類」。欄は見積書の下（送信文でも御見積書の直後に説明が入る）。
    //   種類は名前から自動で決まり（resolveGuarantor）、手で変えられる
    guarantorName: string;
    guarantorType: GuarantorType | null;
  };
  const emptyPropFacility = (): PropFacility => ({
    parkingAvail: null, parkingFee: '', parkingVacancy: null,
    bikeParking: null, bikeParkingFee: '', bikeParkingNote: '',
    petPolicy: null, petCondition: '',
    internet: null, internetDetail: '',
    guarantorName: '', guarantorType: null,
  });
  const [propFacilities, setPropFacilities] = useState<PropFacility[]>(() => Array.from({ length: CHECK_MAX_PROPS }, emptyPropFacility));
  const [propFacilitiesExpanded, setPropFacilitiesExpanded] = useState<boolean[]>(() => Array(CHECK_MAX_PROPS).fill(false));
  const [checkAllAvailable, setCheckAllAvailable] = useState(false);
  const [checkPropStatuses, setCheckPropStatuses] = useState<string[]>(() => Array(CHECK_MAX_PROPS).fill("available"));
  const [checkRecommendProp, setCheckRecommendProp] = useState<number | null>(null);
  const [checkIncludeEstimateText, setCheckIncludeEstimateText] = useState(false);
  const [checkApplicationInvite, setCheckApplicationInvite] = useState(false);
  // 2026-09-17 竹内（YUYA 事例）: 保証会社は物件ごと（propFacilities.guarantorName / guarantorType・見積書の下の欄）に移した。
  //   旧 checkGuarantor / checkGuarantorName（カード共通のON/OFF＋1つの名前）は廃止
  // 物件あった専用: 申込有（2番手）ボタンのON/OFF
  const [checkApplicationOrder, setCheckApplicationOrder] = useState(false);
  const [estimateTextReady, setEstimateTextReady] = useState("");
  // 2026-10-13 竹内さん（くれあ）: 物件ごとの費用の文（AIX【見積書送る】と同じ文・送る前にスタッフが直せる）と、送り終えた手順（押し直しで二重に送らない）
  const [estimateBundleTexts, setEstimateBundleTexts] = useState<string[]>([]);
  const bundleSentStepsRef = useRef<Set<string>>(new Set());
  const bundleImgDoneRef = useRef<Record<string, number>>({});   // 画像の手順ごとに届いた枚数（途中で切れたら続きから）
  // 物件確認した「空室あり」専用カレンダー
  const [checkCalendarInfo, setCheckCalendarInfo] = useState<string>("");
  const [checkCalendarDays, setCheckCalendarDays] = useState<CalendarDayResult[]>([]);
  const [checkCalendarLoading, setCheckCalendarLoading] = useState(false);
  // 物件ピックアップした専用: 複数画像 + 退去予定メモ + カレンダー自動取得
  const [sendImageFiles, setSendImageFiles] = useState<File[]>(initialSendImages ?? []);
  // 2026-12-03 作業員A（統括役 OK・AIX_IMAGE_LEDGER_PREFETCH）: 物件の AIX で画像を選んだ時に先にアップロードし、読み（台帳）を前倒しで始める（生成の時はキャッシュの URL を使う＝二重にアップロードしない）。
  //   画面の印 NEXT_PUBLIC_AIX_IMAGE_LEDGER_PREFETCH が on でない時は何もしない＝今と全く同じ（先にアップロードしない）。読むかはサーバーの段階のスイッチが決める
  const prefetchSeenRef = useRef<WeakSet<File>>(new WeakSet());
  // 2026-12-03 作業員A（統括役「off の会話で Storage に先のアップロードを溜めない」）: この会話で先読みが on か（段階のスイッチ）をサーバーに1回だけ聞き、on の時だけ先にアップロードする
  // 2026-12-03 作業員A（L2 の指摘）: 答えは会話 id ごとに覚える（同じ画面で別の会話に切り替えた時に前の会話の答えを使わない）
  const prefetchOnRef = useRef<Map<string, Promise<boolean>>>(new Map());
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_AIX_IMAGE_LEDGER_PREFETCH !== "on" || !conversationId) return;
    if (actionType !== "property_send" && actionType !== "property_recommendation") return;
    const files = (actionType === "property_send" ? sendImageFiles : imageFile ? [imageFile] : []).filter((f) => !prefetchSeenRef.current.has(f));
    if (!files.length) return;
    for (const f of files) prefetchSeenRef.current.add(f);
    const pickedAt = new Date().toISOString();
    const onP = prefetchAnswerFor(prefetchOnRef.current, conversationId, (cid) => fetch(`/api/image-ledger/prefetch?conversationId=${encodeURIComponent(cid)}`).then((r) => r.json()).then((j: { on?: boolean }) => !!j.on));
    void onP.then((on) => {
      if (!on) return;
      const all = actionType === "property_send" ? sendImageFiles : imageFile ? [imageFile] : [];
      for (const f of files) {
        void uploadImageCached(f, Math.max(0, all.indexOf(f)))
          .then((url) => fetch("/api/image-ledger/prefetch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, conversationId, action: actionType, pickedAt }) }))
          .catch(() => { /* 前倒しは失敗しても生成の時に今まで通り */ });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendImageFiles, imageFile, actionType, conversationId]);
  // 2026-10-18 竹内さん 10/16: 売上サポの物件一覧から足した画像（行 ID と一緒に持つ・送る時に画像ごとの行 ID に結ぶ）
  const [addedPickups, setAddedPickups] = useState<PickedPickup[]>([]);
  // 2026-10-28 竹内さん #18: 物件オススメで AIX ツールから選んだ1件（同じ File のまま送る時だけ行 ID を渡す）
  const [toolPick, setToolPick] = useState<PickedPickup | null>(null);
  // 2026-12-08 竹内さん（スマホの添付）: 資料を付ける入口で、iOS の選び方の前に自前の選び方（AIXツールから選ぶ／写真・ファイル）を出す
  //   rec＝物件オススメの「物件資料を選択」・send＝物件ピックアップの「物件画像を追加する」。AIX ツールの一覧が使えない時は今まで通り直接 iOS の選び方
  const [attachAsk, setAttachAsk] = useState<null | "rec" | "send">(null);
  const [toolOpenRec, setToolOpenRec] = useState(0);
  const [toolOpenSend, setToolOpenSend] = useState(0);
  const askAttach = (kind: "rec" | "send") => {
    const choices = attachChoicesOf({ conversationId, toolPickEnv: process.env.NEXT_PUBLIC_AIX_TOOL_PICK, listImportEnv: process.env.NEXT_PUBLIC_PICKUP_LIST_IMPORT });
    if (choices.length === 1) { (kind === "rec" ? fileInputRef : sendFileInputRef).current?.click(); return; }
    setAttachAsk((v) => (v === kind ? null : kind));
  };
  const attachChooser = (kind: "rec" | "send") => attachAsk !== kind ? null : (
    <div className="mt-2 grid grid-cols-2 gap-2">
      <button type="button" onClick={() => { setAttachAsk(null); if (kind === "rec") setToolOpenRec((n) => n + 1); else setToolOpenSend((n) => n + 1); }}
        className="rounded-2xl border border-[#90caf9] bg-[#e3f2fd] py-3 text-sm font-bold text-[#1565C0] active:bg-[#bbdefb]">📋 AIXツールから選ぶ</button>
      <button type="button" onClick={() => { setAttachAsk(null); (kind === "rec" ? fileInputRef : sendFileInputRef).current?.click(); }}
        className="rounded-2xl border border-[#d1d7db] bg-white py-3 text-sm font-bold text-[#54656f] active:bg-[#f0f2f5]">📷 写真・ファイル</button>
    </div>
  );
  const brainPickName = brainPickRef(brainPropertyPick ?? null)?.display ?? null;
  // 2026-10-28 #8: 退去予定物件に送った物件を当てる（物件名・資料の画像・退去予定日＝資料の読み取りの字のまま。読めなければ空のまま）
  const applyVacancyCandidate = async (c: ViewingPropertyCandidate | null) => {
    if (!c) { setViewingVacancyName(""); setViewingVacancyPreview(""); return; }
    setViewingVacancyName(c.label);
    if (c.imageUrl) setViewingVacancyPreview(c.imageUrl);
    setPreview("");
    if (!c.imageUrl) return;
    try {
      const { data } = await supabase.from("image_details").select("lines").eq("image_url", c.imageUrl).maybeSingle();
      const d = vacateDateFromLines((data as { lines?: unknown } | null)?.lines);
      if (d) setViewingVacancyMoveOut(d);
    } catch { /* 退去予定日はスタッフが入れる */ }
  };
  const [sendImagePreviews, setSendImagePreviews] = useState<string[]>([]);
  const [vacatingNote, setVacatingNote] = useState("");
  const [sendKeyword, setSendKeyword] = useState("");
  const [sendExpandedConds, setSendExpandedConds] = useState<Set<string>>(new Set());
  const [showExpandedCond, setShowExpandedCond] = useState(false);
  const [detectingExpanded, setDetectingExpanded] = useState(false);
  // analyzeLoading は退去自動検出削除に伴い未使用（将来拡張用に残す）
  const [analyzeLoading, setAnalyzeLoading] = useState(false);
  void analyzeLoading; void setAnalyzeLoading;
  // 退去確認ボタン専用: 構造化された退去予定物件リスト
  const [vacatingProperties, setVacatingProperties] = useState<Array<{name: string; moveOut: string; editingDate: boolean}>>([]);
  const [vacatingCheckLoading, setVacatingCheckLoading] = useState(false);
  const [vacatingCheckProgress, setVacatingCheckProgress] = useState("");
  const [calendarInfo, setCalendarInfo] = useState<string>("");
  const [calendarDays, setCalendarDays] = useState<CalendarDayResult[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  // 物件ピックアップ専用: 新規物件 / 新着物件 / 条件を広げた モード
  const [sendMode, setSendMode] = useState<"normal" | "new_arrival" | "widen" | "alternative" | null>(initialSendMode ?? null);
  // 各AIXピッカー コンポーネント別生成結果（差分学習ループ用・全アクション共通）
  const [aiActionComponents, setAiActionComponents] = useState<Record<string, string> | null>(null);
  const [newArrivalApply, setNewArrivalApply] = useState(false);
  const [editableCalendarSlots, setEditableCalendarSlots] = useState<string[]>([]);
  // 内覧提案はデフォルトOFF（内覧誘導は「内覧へ」ボタンで別途送る運用）。必要時のみスタッフがトグルON
  const [includeCalendar, setIncludeCalendar] = useState(false);
  // 内覧へ！専用: カレンダースロット選択
  const [viewingCalendarDays, setViewingCalendarDays] = useState<CalendarDayResult[]>([]);
  const [viewingCalendarLoading, setViewingCalendarLoading] = useState(false);
  const [viewingSlotEnabled, setViewingSlotEnabled] = useState<boolean[]>([]);
  const [viewingSlotStarts, setViewingSlotStarts] = useState<string[]>([]);
  const [viewingSlotEnds, setViewingSlotEnds] = useState<string[]>([]);
  const [viewingSlotOverride, setViewingSlotOverride] = useState<boolean[]>([]); // 案内不可日を手動で追加

  // 「日程をずらす」: その日を配列から外し、末尾日の翌日を新たに追加（5本の並行配列を同期更新）
  const shiftViewingDay = (i: number) => {
    if (viewingCalendarDays.length === 0) return;
    const lastIdx = viewingCalendarDays.length - 1;
    // 末尾日の翌日（ymd を持っているのでそのまま1日進める＝年跨ぎの推測が要らない）
    const lastYmd = viewingCalendarDays[lastIdx].ymd;
    const base = Date.parse(`${lastYmd}T00:00:00Z`);
    if (!Number.isFinite(base)) return;
    const d = new Date(base + 86_400_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const newYmd = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const wd = ["日", "月", "火", "水", "木", "金", "土"][d.getUTCDay()];
    const newLabel = `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${wd})`;
    // 新しい日の時刻は既存の最後の日の設定を引き継ぐ
    const newStart = viewingSlotStarts[lastIdx] || VIEWING_DAY_START;
    const newEnd = viewingSlotEnds[lastIdx] || VIEWING_DAY_END;
    setViewingCalendarDays(prev => [...prev.filter((_, idx) => idx !== i), { label: newLabel, ymd: newYmd, slots: [`${newStart}〜${newEnd}`], fullyBooked: false, noEvents: true }]);
    setViewingSlotEnabled(prev => [...prev.filter((_, idx) => idx !== i), true]);
    setViewingSlotStarts(prev => [...prev.filter((_, idx) => idx !== i), newStart]);
    setViewingSlotEnds(prev => [...prev.filter((_, idx) => idx !== i), newEnd]);
    setViewingSlotOverride(prev => [...prev.filter((_, idx) => idx !== i), false]);
  };

  // 申込へ！専用: 物件名 + 空室状況 + 退去予定日
  const [appPropertyName, setAppPropertyName] = useState("");
  // 申込パターンはデフォルトで「シンプル申込」を選択済みにする（最頻パターン・生成までのタップ数を減らす）
  const [appPushType, setAppPushType] = useState<"simple" | "scheduled" | "hold_view" | null>("simple");
  const [appAppealPoints, setAppAppealPoints] = useState<string[]>([]);
  const [appMoveOutDate, setAppMoveOutDate] = useState("");
  const [appSubMode, setAppSubMode] = useState<"push" | "confirm" | "format" | "docs_request" | null>(initialAppSubMode ?? null);
  const [appFormatLivingType, setAppFormatLivingType] = useState<"single" | "shared" | null>(null);
  // 2026-10-02 竹内さん「申込へのフォーマットは同居人の有無で形が違う。会話・条件から判断し、分からなければ選ばずにスタッフに選ばせる」:
  //   お客様の発言（物件の画像の読み取り・URL は除く）と条件の欄から決める（co-resident.detectCoResident）。分かった時だけ先に選び、手がかりを見せる。
  //   申込へは自動で送らない（スタッフが見て送る・staff-confirm-facts）
  const coResidentDetected = useMemo(
    () => (actionType === "application_push"
      // 2026-10-02 竹内さん「入居人数を足す」: 条件の ⑨ご入居人数（顧客の行の occupants →「入居人数: N名」）が先。1＝単独・2以上＝同居あり。言葉の手がかりと食い違えば分からない
      ? detectCoResidentWithOccupants((recentMessages ?? []).filter((m) => m.sender === "customer").map((m) => m.text ?? ""), [customerConditions ?? ""], parseConditionText(customerConditions ?? "").occupants ?? null)
      : { value: "unknown" as const, evidence: null, occupants: null }),
    [actionType, recentMessages, customerConditions],
  );
  // 2026-10-28 物件確認した: 管理会社に一緒に聞く条件のスタッフ向けの注記（小型犬2匹 等・NEXT_PUBLIC_AIX_CHECK_STAFF_NOTE=on の時だけ・aix-check-staff-note）
  const checkStaffNotes = useMemo(
    () => (actionType === "property_check_result" && aixCheckStaffNoteEnabled()
      ? checkResultStaffNotes(customerConditions ?? "", (recentMessages ?? []).filter((m) => m.sender === "customer").slice(-10).map((m) => m.text ?? ""))
      : []),
    [actionType, recentMessages, customerConditions],
  );
  const coResidentPreset = (): "single" | "shared" | null => (coResidentDetected.value === "unknown" ? null : coResidentDetected.value);
  useEffect(() => {
    if (actionType === "application_push" && appSubMode === "format" && appFormatLivingType === null) setAppFormatLivingType(coResidentPreset());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, appSubMode]);
  const [appFormatGuarantorType, setAppFormatGuarantorType] = useState<"emergency" | "guarantor" | null>(null);
  const [appConfirmImagePreview, setAppConfirmImagePreview] = useState("");
  const [appConfirmExtractLoading, setAppConfirmExtractLoading] = useState(false);
  // 2026-09-16 竹内（カイナ事例）: お部屋がまだ決まっていない時の候補の号室（「1303・906・506」）。
  //   入れると「現在募集の3部屋の中で(…)／お部屋は何号室で審査かけさせていただきましょうか！！」を聞く形になる
  const [appRoomChoices, setAppRoomChoices] = useState("");
  // 物件オススメ専用: analyze-propertyで自動抽出した退去予定日
  const [propMoveOutDate, setPropMoveOutDate] = useState("");

  // 待ち合わせ専用
  const [meetingPropertyFile, setMeetingPropertyFile] = useState<File | null>(null);
  const [meetingPropertyPreview, setMeetingPropertyPreview] = useState<string>("");
  const [meetingPropertyName, setMeetingPropertyName] = useState<string>("");
  const [meetingPropertyAddress, setMeetingPropertyAddress] = useState<string>("");
  // 2026-10-01: 読み取りが丁目までで、売上サポの資料の所在地（番地まで）で補った時の元の読み取り（画面に出す）
  const [meetingAddressOcr, setMeetingAddressOcr] = useState<string>("");
  const [meetingDate, setMeetingDate] = useState<string>("");
  const [meetingTime, setMeetingTime] = useState<string>("");
  const [meetingOcrLoading, setMeetingOcrLoading] = useState(false);
  // 2026-10-06 竹内（ゆいと事例）: 送った物件の候補から選んだ時の一言（先に選んだ理由・追加の内覧の注意）
  const [meetingPickNote, setMeetingPickNote] = useState("");
  const [viewingPickNote, setViewingPickNote] = useState("");

  // 初期費用を説明専用（2026-09-12 竹内・あや事例）: 貸主からの報酬・還元額は入力値だけで文を作る
  const [costFeeLabel, setCostFeeLabel] = useState<string>("家賃1ヶ月分");
  const [costFeeYen, setCostFeeYen] = useState("");
  const [costRefundYen, setCostRefundYen] = useState("");
  const [costSavingYen, setCostSavingYen] = useState("");
  const [costNoFee, setCostNoFee] = useState(false);
  // 2026-09-19 竹内: 「仕組みを説明」（報酬額を入れずに仕組みだけ1通）
  const [costMechanism, setCostMechanism] = useState(false);

  // 初期費用について専用（2026-09-15 竹内・ゆうこ事例）: 御見積書の画像（会話で最後に送った御見積書が自動で入る・貼り付け／選択で追加）
  //   fromHistory = 会話で既に送った御見積書（お客様の手元にある）。新しく貼った画像だけ「画像も送る」の対象
  type CbImage = { key: string; url?: string; file?: File; preview: string; fromHistory: boolean };
  const [cbImages, setCbImages] = useState<CbImage[]>([]);
  const [cbInsuranceYen, setCbInsuranceYen] = useState("");
  const [cbSendNewImages, setCbSendNewImages] = useState(true);
  const [cbItems, setCbItems] = useState<{ property: string; items: { label: string; amount: number }[]; total: number | null; discount: number | null }[]>([]);
  const cbInputRef = useRef<HTMLInputElement>(null);
  const cbPrefilledRef = useRef(false);

  // 内覧へ！退去予定物件専用
  const [viewingIsVacancy, setViewingIsVacancy] = useState(!!initialViewingVacancy);
  const [viewingVacancyName, setViewingVacancyName] = useState("");
  const [viewingVacancyMoveOut, setViewingVacancyMoveOut] = useState("");
  const [viewingVacancyFile, setViewingVacancyFile] = useState<File | null>(null);
  const [viewingVacancyPreview, setViewingVacancyPreview] = useState("");
  const [viewingVacancyOcrLoading, setViewingVacancyOcrLoading] = useState(false);

  // 内覧へ！通常モード: 物件名（任意）＋物件資料画像OCR
  const [viewingPropertyName, setViewingPropertyName] = useState("");
  const [viewingPropImagePreview, setViewingPropImagePreview] = useState("");
  // 2026-10-08 竹内さんの決定6: 内覧日調整の物件を送った物件から選ぶ（複数可）・選んだ物件を送信の記録（property_names）へ。戻す NEXT_PUBLIC_VIEWING_INVITE_MULTI=off
  const viewingMulti = viewingInviteMultiEnabled();
  const [viewingInviteCands, setViewingInviteCands] = useState<ViewingPropertyCandidate[]>([]);
  const sendPropNames = (): string[] => {
    if (actionType === "viewing_invite" && viewingMulti && !viewingIsVacancy) {
      const picked = pickedViewingLabels(viewingInviteCands, viewingPropertyName);
      if (picked.length) return picked;
    }
    return lastCheckPropNamesRef.current;
  };
  const [isExtractingPropertyName, setIsExtractingPropertyName] = useState(false);
  // 2026-09-30 竹内「内覧は1件なら1〜2時間の枠・件数も含めて時間の枠ふやす・予定の住所も踏まえて移動時間も含めて考える」:
  //   件数（枠の長さ）と内覧のエリア（前後の予定との間の空け方）。決まりは app/lib/viewing-slot-plan.ts
  const [viewingInviteCount, setViewingInviteCount] = useState(1);
  const [viewingInviteArea, setViewingInviteArea] = useState("");
  const viewingInvitePlace = `${viewingInviteArea} ${viewingIsVacancy ? viewingVacancyName : viewingPropertyName}`.trim();
  // 取り直しの合図は「読めた場所」だけ（1字打つたびに取り直さない）
  const viewingInvitePlaceKey = placeKeyOf(viewingInvitePlace);

  // 内覧へ！内覧日指定あり専用
  // 2026-10-05 竹内（ゆいと事例）「日程はお客さんから指定がなければいれない」: 帯「内覧の希望あり → AIX 内覧へ！」は日付が届いていない時も
  //   内覧日指定ありで開いていた（日程の欄が空のまま「日程を入力してください」が出た）→ お客様の最新の発言に日付の指定がある時だけ内覧日指定ありで開く
  const [viewingSpecificMode, setViewingSpecificMode] = useState(() => !!initialViewingSpecificMode
    && (actionType !== "viewing_invite" || customerViewingDateSpec(recentMessages ?? []).kind === "dates"));
  // 内覧へ！日程変更モード専用
  const [viewingRescheduleMode, setViewingRescheduleMode] = useState(!!initialViewingReschedule);
  const [viewingSpecificDate, setViewingSpecificDate] = useState("");
  // 追客サブモード
  const [followupSubMode] = useState<"apply_supplement" | "search_continue" | null>(initialFollowupSubMode ?? null);
  const [followupPropertyName, setFollowupPropertyName] = useState("");
  const [extraInput, setExtraInput] = useState("");
  // 内覧日指定あり: その日の空き時間（"10:30〜11:30 17:00〜18:30"。カレンダーの空き枠を初期値に・書き換え可）
  const [viewingSpecificTimes, setViewingSpecificTimes] = useState("");
  // 自動で入れた日程（スタッフが書き換えたら自動では上書きしない）
  const viewingAutoDateRef = useRef("");
  // お客様の最新の発言の内覧希望日（2026-09-15 隼斗事例: 断りの文を除く・「18日」も読む・日本時間）
  const viewingRequested = useMemo(
    () => {
      if (actionType !== "viewing_invite") return [];
      const r = requestedViewingDatesFromMessages(recentMessages ?? []);
      if (r.length) return r;
      // 2026-10-28 「朝方は空いてないでしょうか」（日付なし・時間帯だけ）は前の流れの日（NEXT_PUBLIC_VIEWING_TIME_OF_DAY=on の時だけ・viewing-invite-prefill）
      const sp = customerViewingDateSpec(recentMessages ?? []);
      return sp.kind === "dates" && sp.timeOfDay ? sp.dates : [];
    },
    [actionType, recentMessages],
  );
  const viewingRequestedKey = viewingRequested.map((r) => r.ymd).join(",");
  // 2026-10-05 竹内（ゆいと事例）「日程はお客さんから指定がなければいれない」: 開いた時に入れる日はお客様の指定（日付／土日・来週等の幅）だけ（viewing-invite-prefill.ts）
  const viewingDateSpec = useMemo(
    () => (actionType === "viewing_invite" ? customerViewingDateSpec(recentMessages ?? []) : { kind: "none" as const }),
    [actionType, recentMessages],
  );
  const viewingDateSpecKey = specExtraYmds(viewingDateSpec).join(",");
  const [viewingPrefillReason, setViewingPrefillReason] = useState("");
  // 2026-09-19 竹内（a🤫 事例）「退去予定日入れると、その退去予定日以降で内覧する形となるので、
  //   内覧可能日時は退去予定日以降のところから、順に空いている日付いれる形とする」
  //   退去日を読むのは vacating-notice の1つの関数だけ（生成文の「◯月◯日以降ご内覧可能」と同じ日付になる）
  const viewingVacancyFromYmd = useMemo(
    () => (actionType === "viewing_invite" && viewingIsVacancy ? viewableFromYmd(viewingVacancyMoveOut) : null),
    [actionType, viewingIsVacancy, viewingVacancyMoveOut],
  );

  // 電話をかける／電話終了後（2026-09-15 竹内・H 事例）
  const [phonePurpose, setPhonePurpose] = useState("");   // 電話をかける: 用件（任意）
  // 2026-10-02 竹内さん「電話の AIX の文は会話に合わせる」: お客様に電話できる時間を聞かれた時にスタッフが入れる（スタッフしか知らない事実＝空欄なら時間を作らない）
  const [phoneAvailability, setPhoneAvailability] = useState("");
  const [phoneNotes, setPhoneNotes] = useState("");       // 電話終了後: 電話でお話しした内容
  // 2026-10-14（37af1885）: 電話の結果のタップ・保存（お客様のメモ kind=call → ブレイン・返信の材料）。同じ中身を二重に保存しない
  const [phoneTaps, setPhoneTaps] = useState<string[]>([]);
  const [phoneSavedText, setPhoneSavedText] = useState<string | null>(null);
  const [phoneSaving, setPhoneSaving] = useState(false);
  // 2026-12-10 昼 竹内さんの決定「電話の内容を入れるは電話完了した後に画面に表示・むきだしにしない」（統括役の頼み・作業員L2代目）:
  //   並びの「📞 電話の内容を入れる」を外し、何を確かめたか／どの部屋をここ（電話終了後）に移した。結果＝タップ＋電話でお話しした内容。
  //   確認の札（check-tag）が開いている会話では、電話終了後を選んだ時に札の中身が初めから入っている（勝手には開かない）。保存は今まで通り kind=call の1行
  const [phoneObject, setPhoneObject] = useState("");
  const [phoneProperty, setPhoneProperty] = useState("");
  const [phoneTagHint, setPhoneTagHint] = useState<string | null>(null);
  const [phoneCallNotes, setPhoneCallNotes] = useState<StaffCallNote[]>([]);
  const phoneRecordText = composePhoneRecordText({ object: phoneObject, property: phoneProperty, report: composeCallReport(phoneTaps, phoneNotes) });
  useEffect(() => {
    if (actionType !== "phone_followup" || !conversationId) return;
    const ac = new AbortController();
    fetch(`/api/staff-call-note?conversation_id=${encodeURIComponent(conversationId)}`, { headers: INTERNAL_AUTH_HEADER, cache: "no-store", signal: ac.signal })
      .then((r) => r.json() as Promise<{ ok?: boolean; notes?: StaffCallNote[]; tag?: { object: string | null; property: string | null; hint: string } | null }>)
      .then((d) => {
        if (!d.ok) return;
        setPhoneCallNotes(d.notes ?? []);
        if (d.tag) {
          setPhoneTagHint(d.tag.hint);
          setPhoneObject((v) => v || (d.tag?.object ?? ""));
          setPhoneProperty((v) => v || (d.tag?.property ?? ""));
        }
      })
      .catch(() => { /* 読めない時は札なし・記録なし */ });
    return () => ac.abort();
  }, [actionType, conversationId]);
  /** 電話の結果をお客様のメモに保存（成功・同じ中身で保存済み＝null／失敗＝エラー文） */
  const saveCallReport = async (): Promise<string | null> => {
    const report = phoneRecordText;
    if (!report.trim() || report === phoneSavedText || !conversationId) return null;
    try {
      const r = await fetch("/api/customer-memo", {
        method: "POST", headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
        body: JSON.stringify({ conversation_id: conversationId, op: "add", kind: "call", text: report }),
      });
      const d = await r.json().catch(() => ({})) as { ok?: boolean; error?: string };
      // fix(review): 同じ中身がもうある（開き直して同じ内容で作り直した等）は保存済みとして扱う
      if (!r.ok || !d.ok) { if (/同じ中身/.test(d.error ?? "")) { setPhoneSavedText(report); return null; } return d.error ?? `HTTP ${r.status}`; }
      setPhoneSavedText(report);
      setPhoneCallNotes((prev) => [{ at: new Date().toISOString(), text: report }, ...prev].slice(0, 5));
      return null;
    } catch (e) { return e instanceof Error ? e.message : String(e); }
  };
  // fix(review): 上の「別の部屋が募集してた」の記録は送る文（スタッフが直した後の建物名）と今の号室の欄から作り直す
  //   （旧は生成した時の文と号室だけ＝生成の後に号室を入れた・建物名を直した時に記録が残らない／違う名前で残る）
  useEffect(() => {
    if (actionType !== "property_check_result" || checkPattern !== "alternative" || !staffCaptureUiEnabled() || !preview.trim()) return;
    const rec = alternativeCheckRecord({ text: preview, endedFloor: checkEndedFloor, endedUnit: checkEndedUnit, altUnit: checkAltUnit });
    lastCheckPropNamesRef.current = rec.names; lastCheckPropStatusesRef.current = rec.statuses;
  }, [actionType, checkPattern, preview, checkEndedFloor, checkEndedUnit, checkAltUnit]);
  const [callUrlInfo, setCallUrlInfo] = useState<{ loading: boolean; url: string | null; accountLabel: string; error?: string }>({ loading: false, url: null, accountLabel: "" });
  const [callUrlInput, setCallUrlInput] = useState("");
  const [callUrlEditing, setCallUrlEditing] = useState(false);
  const [callUrlSaving, setCallUrlSaving] = useState(false);
  // お客様の最新の発言が電話の依頼か（「お電話では無理でしょうか？」→「お電話大丈夫です😊！！」から答える）
  const phoneRequestedByCustomer = useMemo(
    () => actionType === "phone_call" && customerRequestsPhoneCall(latestCustomerTurnText(recentMessages ?? [])),
    [actionType, recentMessages],
  );
  useEffect(() => {
    if (actionType !== "phone_call") return;
    let cancelled = false;
    setCallUrlInfo((p) => ({ ...p, loading: true }));
    fetch(`/api/line-call-url?account=${encodeURIComponent(account ?? "sumora")}`, { headers: INTERNAL_AUTH_HEADER })
      .then((r) => r.json())
      .then((d: { ok?: boolean; url?: string | null; accountLabel?: string; error?: string }) => {
        if (cancelled) return;
        setCallUrlInfo({ loading: false, url: d.url ?? null, accountLabel: d.accountLabel ?? "", error: d.ok === false ? d.error : undefined });
        if (!d.url) setCallUrlEditing(true);
      })
      .catch((e) => { if (!cancelled) setCallUrlInfo({ loading: false, url: null, accountLabel: "", error: String(e) }); });
    return () => { cancelled = true; };
  }, [actionType, account]);
  // 物件確認した（物件あった／物件なかった）: 送られた物件数を会話から自動で入れる（1回だけ・スタッフが選び直したらそのまま）
  const sentPropertyAuto = useMemo(
    () => (actionType === "property_check_result" ? countCustomerSentProperties(recentMessages ?? []) : { count: 0, basis: "none" as const }),
    [actionType, recentMessages],
  );
  useEffect(() => {
    if (actionType !== "property_check_result" || sentCountAppliedRef.current) return;
    if (checkPattern !== "available" && checkPattern !== "unavailable") return;
    sentCountAppliedRef.current = true;
    if (sentPropertyAuto.basis === "none" || sentPropertyCount !== null) return; // 物件の URL・画像が無い質問（「こちら3階は？」）は空欄のまま
    setSentPropertyCount(Math.min(CHECK_MAX_PROPS, Math.max(1, sentPropertyAuto.count)));
    setSentCountAuto(true);
    // 物件情報の欄も送られた数だけ出す（最大10）
    if (checkPattern === "available") setCheckPropertyCount(Math.min(CHECK_MAX_PROPS, Math.max(1, sentPropertyAuto.count)));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, checkPattern, sentPropertyAuto.count]);
  // 2026-09-16 竹内（カイナ事例）: 内覧の流れ（こちらが日時を提案して返事待ち／お客様が見たいと言っている）を会話から判定（サーバと同じ関数・同じ recentMessages）
  const viewingThread = useMemo(
    () => (actionType === "property_check_result" ? resolveViewingThread(recentMessages ?? []) : null),
    [actionType, recentMessages],
  );
  useEffect(() => {
    if (actionType !== "property_check_result" || checkPattern !== "available" || viewingAutoAppliedRef.current) return;
    viewingAutoAppliedRef.current = true;
    if (viewingThread?.pending) {
      setCheckViewingContinue(true);
      setViewingContinueAuto(true);
      setShowCheckCalendar(false);
      setCheckApplicationInvite(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, checkPattern, viewingThread?.kind]);
  // 資料が2枚以上入った物件は、部屋数の初期値を枚数にする（スタッフが直せる・送る値は部屋数チップ）
  useEffect(() => {
    setCheckPropRoomCounts((prev) => {
      const next = [...prev];
      let changed = false;
      checkPropImages.forEach((imgs, i) => {
        if (imgs.length >= 2 && next[i] === null) { next[i] = Math.min(imgs.length, 5); changed = true; }
        if (imgs.length < 2 && next[i] !== null) { next[i] = null; changed = true; }
      });
      return changed ? next : prev;
    });
  }, [checkPropImages]);
  // 確認できた物件数 = 物件情報に入れた欄の数（物件名・画像・見積書のどれかが入っている最後の欄まで）。何も入っていなければ欄の数
  const checkFilledCount = (() => {
    let last = 0;
    for (let i = 0; i < CHECK_MAX_PROPS; i++) {
      if ((checkPropNames[i] ?? "").trim() || (checkPropImages[i]?.length ?? 0) > 0 || checkPropEstimates[i]) last = i + 1;
    }
    return last;
  })();
  const effectiveCheckCount = checkFilledCount > 0 ? Math.min(checkFilledCount, checkPropertyCount) : checkPropertyCount;
  // 2026-10-13 竹内さん（くれあ）: 見積書を同封する時の送る並び（物件ごとに［資料・見積書の画像 → 費用の文］→ 最後に確認の結果の文）。
  //   見積書が1件も無い時・NEXT_PUBLIC_CHECK_RESULT_ESTIMATE_BUNDLE=off の時は今まで通り（bundleActive=false）
  const bundleProps: BundlePropertyInput[] = Array.from({ length: effectiveCheckCount }, (_, pi) => ({
    name: checkPropNames[pi] ?? "",
    docCount: checkPropImages[pi]?.length ?? 0,
    hasEstimate: !!checkPropEstimates[pi],
    costText: estimateBundleTexts[pi] ?? "",
  }));
  const bundleActive = actionType === "property_check_result" && shouldUseEstimateBundle({
    on: CHECK_ESTIMATE_BUNDLE_ON, pattern: checkPattern, estimateCount: bundleProps.filter((p) => p.hasEstimate).length,
  });
  const bundlePlan = bundleActive ? buildCheckResultSendPlan(bundleProps) : [];

  const saveCallUrl = async () => {
    setCallUrlSaving(true);
    setError("");
    try {
      const res = await fetch("/api/line-call-url", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
        body: JSON.stringify({ account: account ?? "sumora", url: callUrlInput.trim() }),
      });
      const d = await res.json() as { ok?: boolean; url?: string; error?: string };
      if (!res.ok || !d.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setCallUrlInfo((p) => ({ ...p, url: d.url ?? callUrlInput.trim(), error: undefined }));
      setCallUrlEditing(false);
      setCallUrlInput("");
    } catch (e) {
      setError(`通話URLを登録できませんでした: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCallUrlSaving(false);
    }
  };

  // 保証会社について（2026-09-15 竹内・YUYA 事例）: 物件ごとの保証会社（要望どおり初期5枚・「＋物件を追加」で6件目以降も入れられる・上限なし。空欄は giFilled で落ちる）
  const [giCards, setGiCards] = useState<GuarantorCard[]>(initialGuarantorCards);
  const giNextIdRef = useRef(GI_INITIAL_CARDS + 1);
  const [giParallel, setGiParallel] = useState(false);   // 並行して審査かける（トグル）
  // select の選択肢: マスタ（コード）＋スタッフが登録した会社（/api/guarantor-companies GET）。取得に失敗してもマスタだけで動く
  const [giCompanies, setGiCompanies] = useState<GuarantorCompanyOption[]>(GUARANTOR_COMPANY_MASTER.map((c) => ({ name: c.name, type: c.type, source: "master" as const })));
  const [giNewCompany, setGiNewCompany] = useState<Record<number, { name: string; type: GuarantorType }>>({});   // カード id → 「その他」登録フォームの入力
  const [giSavingId, setGiSavingId] = useState<number | null>(null);
  const [giPlan, setGiPlan] = useState<{ overlapping: Array<{ company: string; properties: string[] }>; canParallel: boolean } | null>(null);   // 生成の戻りの parallel_plan
  // 入力済み = 物件名と会社名の両方があるカードだけ送る（片方だけの欄は送らない＝checkFilledCount と同じ考え）
  const giFilled = giCards.filter((c) => c.name.trim() && c.company.trim());
  const giCustomCompanies = giCompanies.filter((x) => x.source === "custom");
  // 2026-10-06 竹内（松浦 麻夜 事例）「会話の流れからして送っている物件のことだと認識できるはず…資料に保証会社記載されているので読みとる」:
  //   開いた時に /api/aix/guarantor-prefill（会話から決めた物件＋その物件の資料の保証会社）を入れる。決まらない時は空のまま理由を出す
  const [giPrefillInfo, setGiPrefillInfo] = useState<{
    reason: string; question: string | null;
    notes: Record<number, { note: string; candidates: Array<{ name: string; type: GuarantorType }> }>;
  } | null>(null);
  const giCardsRef = useRef(giCards);
  giCardsRef.current = giCards;
  // 物件確認した（募集中）: 会話に出ている保証会社名の候補（見積書の下の欄の「会話から」ボタン）。
  //   2026-09-17 竹内（YUYA 事例）: スタッフに打たせる前に、会話に既にある事実を候補で出す（設計知見・物件名表示ボタンと同じ型）
  const guarantorHint = useMemo(() => {
    if (actionType !== "property_check_result") return null;
    return detectGuarantorFromMessages((recentMessages ?? []).map((m) => ({ text: m.text })));
  }, [actionType, recentMessages]);
  // 物件名の候補: 会話でスタッフが送った「🌟〇〇 305号室」「【〇〇 305号室】」（無ければ空）
  // 2026-09-17 竹内（Hina 事例）: 室内写真（物件確認した）でも使う。抽出は action-ledger の extractPropertyLabels に1本化（新しい順）
  const propertyNameOptions = useMemo(() => {
    if (actionType !== "guarantor_info" && actionType !== "property_check_result") return [] as string[];
    const out = new Set<string>();
    for (const m of (recentMessages ?? [])) {
      if (m.sender === "customer") continue;
      for (const n of extractPropertyLabels(m.text)) out.add(n);
    }
    return [...out].reverse();
  }, [actionType, recentMessages]);
  // 2026-09-17 竹内（YUYA 事例）: 物件確認した（募集中）の保証会社欄でも、スタッフが登録した会社の種類を引けるようにする
  //   （会社一覧は数十行の軽いテーブル。取得に失敗してもマスタだけで動く）
  useEffect(() => {
    if (actionType !== "guarantor_info" && actionType !== "property_check_result") return;
    let cancelled = false;
    fetch("/api/guarantor-companies", { headers: INTERNAL_AUTH_HEADER })
      .then((r) => r.json())
      .then((d: { ok?: boolean; companies?: GuarantorCompanyOption[] }) => {
        if (cancelled || !d.ok || !Array.isArray(d.companies)) return;
        setGiCompanies(d.companies.map((c) => ({ ...c, type: normalizeGuarantorType(c.type) ?? "unknown" })));   // 旧の "licc" は信用系（2026-09-26 種類は3つ）
      })
      .catch((e) => console.warn("[AixModal] 保証会社一覧の取得失敗（マスタだけで続行）:", e));
    return () => { cancelled = true; };
  }, [actionType]);
  // 「その他」で入れた保証会社を登録（マスタと同じ名前ならサーバが duplicate で返す → その正規名を選択状態にする）
  const saveGuarantorCompany = async (cardId: number) => {
    const f = giNewCompany[cardId];
    if (!f?.name.trim()) return;
    setGiSavingId(cardId);
    setError("");
    try {
      const res = await fetch("/api/guarantor-companies", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
        body: JSON.stringify({ name: f.name.trim(), type: f.type }),
      });
      const d = await res.json() as { ok?: boolean; duplicate?: boolean; company?: GuarantorCompanyOption; error?: string };
      if (!res.ok || !d.ok || !d.company) throw new Error(d.error || `HTTP ${res.status}`);
      const saved = d.company;
      if (!d.duplicate) setGiCompanies((prev) => prev.some((c) => c.name === saved.name) ? prev.map((c) => c.name === saved.name ? saved : c) : [...prev, saved]);
      setGiCards((prev) => prev.map((c) => c.id === cardId ? { ...c, company: saved.name, type: saved.type, other: false } : c));
      setGiNewCompany((prev) => { const n = { ...prev }; delete n[cardId]; return n; });
      setPreview("");
    } catch (e) {
      setError(`保証会社を登録できませんでした: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setGiSavingId(null);
    }
  };

  // 物件オススメ専用: 見積書（任意）
  const [recommendEstimateFile, setRecommendEstimateFile] = useState<File | null>(null);
  const [recommendEstimatePreview, setRecommendEstimatePreview] = useState<string>("");
  // 2026-10-01 竹内「物件送るときも見積書併せて送る場合…場面を活かす」: 見積書作成で作った画像を ③見積書 にセット（送るのはスタッフ）
  useEffect(() => {
    if (!initialEstimateFile || actionType !== "property_recommendation") return;
    setRecommendEstimateFile(initialEstimateFile);
    const r = new FileReader();
    r.onload = () => setRecommendEstimatePreview(String(r.result ?? ""));
    r.readAsDataURL(initialEstimateFile);
  }, [initialEstimateFile, actionType]);
  // 見積書送る専用: 物件資料（任意）
  const [estimatePropertyFile, setEstimatePropertyFile] = useState<File | null>(null);
  const [estimatePropertyPreview, setEstimatePropertyPreview] = useState<string>("");
  // 見積書送る専用: 申込誘導テンプレを追加送信するか（ON時は 画像→金額文→申込誘導文 の順で3通送る）
  const [estimateWithAppeal, setEstimateWithAppeal] = useState(false);
  // 2026-09-18 竹内: 見積書送る専用「🎁 キャンペーン」（任意）。入れると2通目（カバーレター）に1文が入る
  const [estimateCampaign, setEstimateCampaign] = useState<string>("");
  // 見積書送る複数件モード
  const [estimateMultiMode] = useState(initialEstimateMulti ?? false);
  // ⑥ 固定長3スロットで管理（filter(Boolean)で詰めるとpreviewsとindexがずれるため、詰めるのは送信直前のみ）
  const [estimateMultiFiles, setEstimateMultiFiles] = useState<(File | null)[]>([null, null, null]);
  // 2026-10-28 竹内さん（#4 未来穂 10/22）「指定した物件があるのだから、AIX から見積書を作成した場合はその物件がセットされているようにする」:
  //   ①②③の枠に、見積書ツールへの引き継ぎ（/api/estimate-handoff の target＋candidates）の物件名をお客様が書いた順に出す。入れる: NEXT_PUBLIC_AIX_ESTIMATE_PREFILL=on（既定 off）
  const [estimateSlotNames, setEstimateSlotNames] = useState<string[]>([]);
  useEffect(() => {
    if ((process.env.NEXT_PUBLIC_AIX_ESTIMATE_PREFILL ?? "").trim().toLowerCase() === "off") return;
    if (actionType !== "estimate_sheet" || !estimateMultiMode || !conversationId) return;
    let cancelled = false;
    fetch(`/api/estimate-handoff?conversation_id=${encodeURIComponent(conversationId)}`, { headers: INTERNAL_AUTH_HEADER })
      .then((r) => r.json())
      .then(async (d: { ok?: boolean; handoff?: { choice?: { target?: { name: string; room: string | null } | null; candidates?: Array<{ name: string; room: string | null }> } } }) => {
        if (cancelled || !d?.ok) return;
        const ch = d.handoff?.choice;
        const label = (x: { name: string; room: string | null }) => (x.room && !x.name.includes(x.room) ? `${x.name} ${x.room}号室` : x.name);
        const names = [ch?.target, ...(ch?.candidates ?? [])].filter((x): x is { name: string; room: string | null } => !!x?.name).map(label);
        if (!names.length) return;
        const { orderByCustomerText } = await import("@/app/lib/aix-brought-prefill");
        const turnText = (recentMessages ?? []).slice(-8).filter((m) => m.sender === "customer").map((m) => m.text ?? "").join("\n");
        if (!cancelled) setEstimateSlotNames(orderByCustomerText(names, turnText, 3));
      })
      .catch(() => { /* 枠の名前が出ないだけ */ });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, conversationId]);
  const [estimateMultiPreviews, setEstimateMultiPreviews] = useState<(string | null)[]>([null, null, null]);
  // 2026-10-28 竹内さん #15（かずき 10/27）: 見積書を複数送る時、枠ごとに物件資料も付け、物件ごとに［物件資料→見積書→文］の順で送る（NEXT_PUBLIC_ESTIMATE_PER_PROPERTY=on）
  const estPerProp = (process.env.NEXT_PUBLIC_ESTIMATE_PER_PROPERTY ?? "").trim().toLowerCase() !== "off";
  const [estimateMultiPropFiles, setEstimateMultiPropFiles] = useState<(File | null)[]>([null, null, null]);
  const [estimateMultiPropPreviews, setEstimateMultiPropPreviews] = useState<(string | null)[]>([null, null, null]);
  /** 物件ごとの費用の文（見積書のある枠の順＝送る順）。生成し直すたびに作り直す */
  const [estimatePerPropTexts, setEstimatePerPropTexts] = useState<string[]>([]);
  /** 送った段（img:k／txt:k）。押し直した時に二重に送らない */
  const perPropStepsRef = useRef<Set<string>>(new Set());
  // 全力サポート専用
  const [zenryokuArea, setZenryokuArea] = useState<string>("");
  const [zenryokuMemo, setZenryokuMemo] = useState<string>("");

  // ── 2026-10-01 AIX を開いたら「確認が要る所以外」を先に入れる（app/lib/aix-prefill.ts）──
  //   竹内「AIX 開いたら、確認した要件以外は全てセットされていて、スタッフは確認したことだけ入れたら良い」。
  //   入れるのは物件名・エリア・保証会社名（会話にある時）・物件ピックアップの種類（前に送ったか）だけ。可否・入居可能日・番地など
  //   資料や会話に無い事実は入れない（スタッフが確認して入れる）。空の欄にだけ入れ（1欄1回・スタッフや読み取りが先に入れた値は触らない）、
  //   欄の上に「◯◯から自動・違えば直す」を出す。送る時に「そのまま使ったか」を記録（aix_usage_logs.prefill）して当たりを数える
  const [prefilled, setPrefilled] = useState<Record<string, Prefilled<string>>>({});
  const prefilledRef = useRef(prefilled);
  prefilledRef.current = prefilled;
  const prefillTriedRef = useRef<Set<string>>(new Set());
  const broughtPrefillOn = (process.env.NEXT_PUBLIC_AIX_BROUGHT_PREFILL ?? "").trim().toLowerCase() !== "off";
  const broughtTriedRef = useRef(false);
  const namePrefill = useMemo(() => {
    const msgs = recentMessages ?? [];
    const turn = customerTurnOf(msgs);
    const turnStartMs = turn[0]?.rawCreatedAt ? Date.parse(turn[0].rawCreatedAt) : NaN;
    // お客様が今回の連投で送ってきた物件（共有文の時刻が今回の連投の最初より後）
    const sharedThisTurn = customerPropertyBaseOptions
      .filter((c) => Number.isFinite(turnStartMs) && c.at && Date.parse(c.at) >= turnStartMs)
      .map((c) => c.name);
    // こちらが送った物件（🌟〇〇 305号室・【〇〇 305号室】）新しい順
    const staffSent: string[] = [];
    for (const m of [...msgs].reverse()) {
      if (m.sender === "customer") continue;
      for (const n of extractPropertyLabels(m.text)) if (!staffSent.includes(n)) staffSent.push(n);
    }
    const input = { pickupNames: prefillPropertyNames, customerSharedThisTurn: sharedThisTurn, staffSent, customerTurnText: turn.map((m) => m.text).join("\n") };
    // 2026-12-10 作業員D（竹内さん 12/10 P1・実例 54f412ce）: 対象の物件を1か所で決める（今までの先入れ → 新しいブレインの今の物件で、
    //   お客様の発言か送ってきた物件に名前がある時だけ）。全部の AIX の物件名の欄はこの namePrefill から入る。
    //   NEXT_PUBLIC_AIX_TARGET_PROPERTY=on の時だけ（既定 off＝今まで通り）
    if (aixTargetPropertyOn(process.env.NEXT_PUBLIC_AIX_TARGET_PROPERTY)) {
      const latestCustomerAt = [...msgs].reverse().find((m) => m.sender === "customer")?.rawCreatedAt ?? null;
      return aixTargetProperty({
        ...input,
        brain: brainPropertyPick ?? null,
        latestCustomerAt,
        customerTexts: msgs.filter((m) => m.sender === "customer").map((m) => m.text),
        customerShared: customerPropertyBaseOptions.map((c) => c.name),
      });
    }
    return propertyNamePrefill(input);
  }, [recentMessages, customerPropertyBaseOptions, prefillPropertyNames, brainPropertyPick]);
  const areaPrefill = useMemo(() => areaFromConditions(linkedCustomer?.conditions ?? customerConditions), [linkedCustomer?.conditions, customerConditions]);
  /** 欄に先に入れる（1欄1回・空の時だけ） */
  const applyPrefill = (field: string, p: Prefilled<string> | null, current: string, set: (v: string) => void) => {
    if (!p || prefillTriedRef.current.has(field)) return;
    prefillTriedRef.current.add(field);
    if (current.trim()) return;
    set(p.value);
    setPrefilled((prev) => ({ ...prev, [field]: p }));
  };
  // 2026-12-10 竹内さんの指示（AI 提案 1cff5e4f）: 物件について の入力の既定値を、この会話で読んだ物件の資料から埋める（空の欄だけ・違えば直せる）
  // 2026-12-10 作業員D: 確認した→管理会社→入居可能日（mgmt_move_in）も、スイッチ NEXT_PUBLIC_AIX_FIELD_PREFILL=on の時だけ同じ資料を読む（退去予定日・入居可能月の先入れ）
  const fieldPrefillOn = aixFieldPrefillOn(process.env.NEXT_PUBLIC_AIX_FIELD_PREFILL);
  const moveInFieldPrefill = fieldPrefillOn && actionType === "property_check_result" && checkPattern === "mgmt_move_in";
  const aboutNameForFacts = checkPattern === "about_move_in" ? (aboutPropName || namePrefill?.value || "")
    : moveInFieldPrefill ? (moveInPropName || namePrefill?.value || "")
    : (mgmtGuarantorPropertyName || namePrefill?.value || "");
  useEffect(() => {
    const aboutWay = actionType === "property_check_result" && checkVia === "about" && !!checkPattern && ABOUT_VIA_PATTERNS.has(checkPattern);
    if ((!aboutWay && !moveInFieldPrefill) || !conversationId) return;
    let alive = true;
    const q = new URLSearchParams({ conversation_id: conversationId, name: aboutNameForFacts, room: checkPattern === "about_move_in" ? aboutRoomNo : moveInFieldPrefill ? moveInRoomNo : "" });
    if (moveInFieldPrefill) q.set("with_prev", "1");
    fetch(`/api/aix/property-about-facts?${q.toString()}`, { headers: INTERNAL_AUTH_HEADER })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { facts?: PropertyAboutFacts | null; source?: { matchedName?: boolean } | null; prev_sends?: PrevAixSend[] } | null) => {
        if (!alive) return;
        setAboutFacts(j?.facts ?? null);
        setAboutFactsMatched(!!j?.source?.matchedName);
        if (Array.isArray(j?.prev_sends)) setPrevAixSends(j!.prev_sends!);
      })
      .catch(() => { /* 既定値なし */ });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, checkVia, checkPattern, conversationId, aboutNameForFacts, aboutRoomNo, moveInFieldPrefill, moveInRoomNo]);
  // 退去予定日・入居可能月（mgmt_move_in）: 資料（物件名が同じ時だけ）→ 前の AIX（同じ1物件の送信）。根拠が無ければ空のまま（aix-field-prefill.ts）
  useEffect(() => {
    if (!moveInFieldPrefill) return;
    const m = { target: moveInPropName || namePrefill?.value || null, doc: aboutFacts ? { vacateDate: aboutFacts.vacateDate, moveInTiming: aboutFacts.moveInTiming, matchedName: aboutFactsMatched } : null, prevSends: prevAixSends };
    applyPrefill("moveInVacateDate", prefillVacateDate(m), moveInVacateDate, setMoveInVacateDate);
    const a = prefillMoveInAvailable(m);
    if (a) {
      applyPrefill("moveInMonth", { value: a.value.month, source: a.source, reason: a.reason }, moveInMonth, setMoveInMonth);
      if (a.value.period && !moveInPeriod) setMoveInPeriod(a.value.period);
    }
  // 欄の値は「空か」を見るだけ（入れた後に動かさない）
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveInFieldPrefill, aboutFacts, aboutFactsMatched, prevAixSends, namePrefill, moveInPropName]);
  useEffect(() => {
    if (actionType !== "property_check_result" || checkVia !== "about" || !checkPattern) return;
    const n = namePrefill;
    const fromDoc = (value: string, reason: string): Prefilled<string> => ({ value, source: "staff_sent", reason });
    if (checkPattern === "about_move_in") {
      applyPrefill("aboutPropName", n, aboutPropName, setAboutPropName);
      const f = aboutFacts;
      if (!f) return;
      if (f.status && !aboutStatus) { setAboutStatus(f.status); setPrefilled((prev) => ({ ...prev, aboutStatus: fromDoc(f.status!, "物件の資料の現況") })); }
      if (f.moveInTiming) applyPrefill("aboutTiming", fromDoc(f.moveInTiming, "物件の資料の入居可能時期"), aboutTiming, setAboutTiming);
      if (f.vacateDate) applyPrefill("aboutVacateDate", fromDoc(f.vacateDate, "物件の資料の退去予定"), aboutVacateDate, setAboutVacateDate);
      return;
    }
    const f = aboutFacts;
    if (!f) return;
    if (checkPattern === "mgmt_pet" && f.pet && !mgmtPetPolicy) {
      setMgmtPetPolicy(f.pet.policy);
      if (f.pet.condition) applyPrefill("mgmtPetCondition", fromDoc(f.pet.condition, "物件の資料のペットの条件"), mgmtPetCondition, setMgmtPetCondition);
    }
    if (checkPattern === "mgmt_parking" && f.parking && !mgmtParkingAvailability) {
      setMgmtParkingAvailability(f.parking.availability);
      if (f.parking.vacancy) setMgmtParkingVacancy(f.parking.vacancy);
      if (f.parking.fee) applyPrefill("mgmtParkingFee", fromDoc(f.parking.fee, "物件の資料の駐車場代"), mgmtParkingFee, setMgmtParkingFee);
    }
    if (checkPattern === "mgmt_guarantor" && f.guarantor) applyPrefill("mgmtGuarantorCompanyName", fromDoc(f.guarantor, "物件の資料の保証会社"), mgmtGuarantorCompanyName, setMgmtGuarantorCompanyName);
    if (checkPattern === "mgmt_two_person" && f.twoPerson && !proxyResult) setProxyResult(f.twoPerson);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, checkVia, checkPattern, aboutFacts, namePrefill]);
  useEffect(() => {
    const n = namePrefill;
    if (actionType === "property_check_result") {
      if (checkPattern === "interior_photo") applyPrefill("interiorPropertyName", n, interiorPropertyName, setInteriorPropertyName);
      // 2026-10-28 NEXT_PUBLIC_AIX_BROUGHT_PREFILL=on の時は物件名をブレインの台帳から入れる（下の useEffect）＝会話の網の先入れはしない（当たりが 1/3）
      else if (checkPattern === "unavailable") { if (!broughtPrefillOn) applyPrefill("checkUnavailablePropName", n, checkUnavailablePropName, setCheckUnavailablePropName); }
      else if (checkPattern === "exclusive") applyPrefill("exclusivePropName", n, exclusivePropName, setExclusivePropName);
      else if (checkPattern === "other_room_check") applyPrefill("otherRoomPropertyName", n, otherRoomPropertyName, setOtherRoomPropertyName);
      else if (checkPattern === "mgmt_move_in") applyPrefill("moveInPropName", n, moveInPropName, setMoveInPropName);
      else if ((checkPattern === "mgmt_proxy" || checkPattern === "mgmt_two_person" || checkPattern === "mgmt_occupant" || checkPattern === "mgmt_room_hold" || checkPattern === "mgmt_floor_color" || checkPattern === "mgmt_lifeline" || checkPattern === "mgmt_application_status" || checkPattern === "room_vacancies") || checkPattern === "mgmt_guarantor") {
        applyPrefill("mgmtGuarantorPropertyName", n, mgmtGuarantorPropertyName, setMgmtGuarantorPropertyName);
        // 保証会社名は会話に出ている時だけ（スタッフが管理会社に確かめた名前と違えば直す）
        if (checkPattern === "mgmt_guarantor" && guarantorHint) {
          applyPrefill("mgmtGuarantorCompanyName", { value: guarantorHint.name, source: "conversation", reason: "会話に出ている保証会社" }, mgmtGuarantorCompanyName, (v) => {
            setMgmtGuarantorCompanyName(v);
            if (!mgmtGuarantorType) setMgmtGuarantorType(guarantorTypeJa(guarantorHint.type));
          });
        }
      } else if (checkPattern === "available" && sentPropertyAuto.count <= 1 && !broughtPrefillOn) {
        // 物件あった: お客様が送った物件が1件以下の時だけ1件目に（2件以上は並びが決まらない）
        applyPrefill("checkPropNames0", n, checkPropNames[0] ?? "", (v) => setCheckPropNames((prev) => [v, ...prev.slice(1)]));
      }
    } else if (actionType === "viewing_invite") {
      applyPrefill("viewingPropertyName", n, viewingPropertyName, setViewingPropertyName);
    } else if (actionType === "meeting_place") {
      // 2026-10-02 竹内「内覧日決まったら 1件目の内覧場所を集合場所とする」: 待ち合わせ＝1件目の物件の現地（先にご案内・一番早い時刻・並べた順の1件目）。
      //   決まらない時だけ今まで通りの物件名の先入れ
      const staffNewest = [...(recentMessages ?? [])].reverse().filter((m) => m.sender !== "customer").map((m) => m.text ?? "");
      const firstViewing = meetingPropertyPrefill(staffNewest);
      applyPrefill("meetingPropertyName", firstViewing ?? n, meetingPropertyName, setMeetingPropertyName);
    } else if (actionType === "application_push" && (appSubMode === "push" || appSubMode === "confirm")) {
      applyPrefill("appPropertyName", n, appPropertyName, setAppPropertyName);
    } else if (actionType === "guarantor_info") {
      applyPrefill("giCards0", n, giCards[0]?.name ?? "", (v) => setGiCards((prev) => prev.map((c, i) => (i === 0 ? { ...c, name: v } : c))));
    } else if (actionType === "zenryoku_support") {
      applyPrefill("zenryokuArea", areaPrefill, zenryokuArea, setZenryokuArea);
    }
  // 欄の値は「空か」を見るだけ（入れた後に動かさない）なので deps に入れない
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, checkPattern, appSubMode, namePrefill, areaPrefill, guarantorHint, sentPropertyAuto.count]);
  // 2026-10-28 竹内さんの決定（設計知見 25714f9b）: 物件確認した を開いた時、ブレインの「物件ごとの状況」の台帳（お客様が送ってきた物件・まだ確認の結果を返していない）から
  //   物件名（送ってきた順）と送られた物件数を先に入れる。物件名が読めない物は空欄のまま（推測で入れない・8094f9ed）。スタッフが入れた欄は動かさない。
  //   入れる: NEXT_PUBLIC_AIX_BROUGHT_PREFILL=on（既定 off）。純関数 app/lib/aix-brought-prefill.ts・API /api/aix/brought-properties
  useEffect(() => {
    if (!broughtPrefillOn) return;
    if (actionType !== "property_check_result" || !conversationId || broughtTriedRef.current) return;
    if (checkPattern !== "available" && checkPattern !== "unavailable") return;
    broughtTriedRef.current = true;
    let cancelled = false;
    fetch(`/api/aix/brought-properties?conversation_id=${encodeURIComponent(conversationId)}`, { headers: INTERNAL_AUTH_HEADER })
      .then((r) => r.json())
      .then((d: { ok?: boolean; count?: number; rooms?: Array<{ name: string | null }>; via?: string; ours?: { name?: string | null } | null }) => {
        if (cancelled || !d?.ok) return;
        // 2026-12-25 W1（台帳 #1662 の 3・提案タブ d29406b8）: 持ち込みが無い時は、サーバーが ▶（その番の物件）のこちらの物件（送った・オススメした物件）を ours で返す
        //   （AIX_BROUGHT_OURS_EMPTY はサーバーで読む＝この画面は switch-stage を読まない）。物件名の1件目だけ・件数には数えない・スタッフが入れた欄は動かさない
        if (!d.count) {
          const own = (d.ours?.name ?? "").trim();
          if (!own) return;
          const why = "ブレインの台帳（その番の物件・こちらが送った物件）";
          if (checkPattern === "available") {
            setCheckPropNames((prev) => prev.map((v, i) => (i === 0 && !v.trim() ? own : v)));
            setPrefilled((prev) => ({ ...prev, checkPropNames0: { value: own, source: "brain", reason: why } }));
          } else {
            setCheckUnavailablePropName((prev) => (prev.trim() ? prev : own));
            setPrefilled((prev) => ({ ...prev, checkUnavailablePropName: { value: own, source: "brain", reason: why } }));
          }
          return;
        }
        const count = Math.min(CHECK_MAX_PROPS, Math.max(1, d.count));
        const names = (d.rooms ?? []).map((r) => (r?.name ?? "").trim()).filter(Boolean).slice(0, CHECK_MAX_PROPS);
        // 送られた物件数: 会話の網の数（自動）より多ければ台帳の数に（スタッフが選び直した時は動かさない）
        setSentPropertyCount((prev) => (prev === null || (sentCountAuto && prev < count) ? count : prev));
        setSentCountAuto(true);
        if (checkPattern === "available") {
          setCheckPropertyCount((prev) => Math.max(prev, Math.min(CHECK_MAX_PROPS, Math.max(1, names.length))));
          setCheckPropNames((prev) => prev.map((v, i) => (i < names.length && !v.trim() ? names[i] : v)));
          // 2026-12-25 W1（#1662 の 1）: ▶（その番の物件）を先頭にした時は訳に残す（AIX_BROUGHT_TURN_FIRST・既定 off＝記録で効き目を数える）
          if (names[0]) setPrefilled((prev) => ({ ...prev, checkPropNames0: { value: names[0], source: "customer_shared", reason: d.via === "turn_target" ? "ブレインの台帳（お客様が送ってきた物件・その番の物件を先頭）" : "ブレインの台帳（お客様が送ってきた物件）" } }));
        } else if (names.length) {
          setCheckUnavailablePropName((prev) => (prev.trim() ? prev : names.join("・")));
          setPrefilled((prev) => ({ ...prev, checkUnavailablePropName: { value: names.join("・"), source: "customer_shared", reason: "ブレインの台帳（お客様が送ってきた物件）" } }));
        }
      })
      .catch(() => { /* 先入れが無いだけ */ });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, checkPattern, conversationId]);
  // 物件ピックアップした: 種類が決まらずに開いた時（売上サポから来た時など）は、1時間より前に物件を送った記録で 初回／新着 を入れる
  //   実測 363件で 77% 当たり（外れは主に「条件広げ」＝会話からは決められない）。aix_usage_logs は AIX の送付の記録（送付の表より抜けが少ない）
  useEffect(() => {
    if (actionType !== "property_send" || sendMode !== null || !conversationId || prefillTriedRef.current.has("sendMode")) return;
    prefillTriedRef.current.add("sendMode");
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await supabase.from("aix_usage_logs").select("aix_type, created_at")
          .eq("conversation_id", conversationId).in("aix_type", ["property_send", "property_recommendation"])
          .order("created_at", { ascending: false }).limit(50);
        if (cancelled) return;
        const p = sendModePrefill((data ?? []) as Array<{ aix_type: string | null; created_at: string | null }>, Date.now());
        setSendMode((cur) => cur ?? p.value);
        setPrefilled((prev) => ({ ...prev, sendMode: p }));
      } catch (e) {
        console.warn("[AixModal] 送付の記録の取得失敗（種類は選んでください）:", e);
      }
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, conversationId]);
  // 保証会社について: 会話から決めた物件（1件／送った束）＋資料の保証会社・種類（app/lib/guarantor-prefill-server.ts・LLM なし）。
  //   スタッフがまだ何も入れていない時だけ入れる（物件①の名前の先入れ＝namePrefill だけは上書きしてよい）
  useEffect(() => {
    if (actionType !== "guarantor_info" || !conversationId || prefillTriedRef.current.has("giServer")) return;
    prefillTriedRef.current.add("giServer");
    let cancelled = false;
    void (async () => {
      try {
        const qs = new URLSearchParams({ conversation_id: conversationId });
        for (const n of prefillPropertyNames ?? []) qs.append("name", n);
        const res = await fetch(`/api/aix/guarantor-prefill?${qs.toString()}`, { headers: INTERNAL_AUTH_HEADER });
        const d = await res.json() as {
          ok?: boolean;
          targets?: { names: string[]; reason: string; question: string | null; source: string | null };
          cards?: Array<{ name: string; company: string; type: GuarantorType | ""; candidates: Array<{ name: string; type: GuarantorType }>; materialSource: "sent_image" | "pickup" | null; note: string }>;
        };
        if (cancelled || !res.ok || !d.ok || !d.targets) return;
        const cards = d.cards ?? [];
        const notes: Record<number, { note: string; candidates: Array<{ name: string; type: GuarantorType }> }> = {};
        // スタッフが入れた欄があれば触らない（先入れの物件①の名前だけなら上書きしてよい）
        const pre0 = prefilledRef.current.giCards0?.value;
        const touched = giCardsRef.current.some((c, i) => c.company.trim() || c.other || (c.name.trim() && !(i === 0 && pre0 && c.name === pre0)));
        const applied = !touched && cards.length > 0;
        if (applied) {
          const next: GuarantorCard[] = cards.map((c, i) => {
            notes[i + 1] = { note: c.note, candidates: c.candidates };
            return { id: i + 1, name: c.name, company: c.company, type: c.company ? (c.type || "unknown") : "", other: false };
          });
          while (next.length < GI_INITIAL_CARDS) next.push(newGuarantorCard(next.length + 1));
          giNextIdRef.current = next.length + 1;
          setGiCards(next);
          setPreview("");
        }
        setGiPrefillInfo({ reason: touched ? "入力済みの欄があるので自動では入れていません" : d.targets.reason, question: d.targets.question, notes });
        if (applied && cards[0]) {
          setPrefilled((p) => ({
            ...p,
            giCards0: { value: cards[0].name, source: d.targets?.source ? "conversation" : "pickup", reason: d.targets?.reason ?? "" },
            ...(cards[0].company ? { giCompany0: { value: cards[0].company, source: "material" as const, reason: cards[0].note } } : {}),
          }));
        }
      } catch (e) {
        console.warn("[AixModal] 保証会社の先入れの取得失敗（手で入れてください）:", e);
      }
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, conversationId]);
  /** 欄の上に出す「◯◯から自動・違えば直す」（自動で入れた値のままの時だけ） */
  const prefillTag = (field: string, current: string | null | undefined) => {
    const p = prefilled[field];
    if (!p || (current ?? "").replace(/\s+/g, "") !== p.value.replace(/\s+/g, "")) return null;
    return <p className="mb-0.5 text-[11px] text-[#2e7d32]" title={p.reason}>{prefillNote(p)}</p>;
  };
  /** 送る時の記録（自動で入れた欄ごとに、そのまま使ったか） */
  const collectPrefillUse = () => summarizePrefillUse([
    { field: "interiorPropertyName", prefilled: prefilled.interiorPropertyName, final: interiorPropertyName },
    { field: "checkUnavailablePropName", prefilled: prefilled.checkUnavailablePropName, final: checkUnavailablePropName },
    { field: "exclusivePropName", prefilled: prefilled.exclusivePropName, final: exclusivePropName },
    { field: "otherRoomPropertyName", prefilled: prefilled.otherRoomPropertyName, final: otherRoomPropertyName },
    { field: "moveInPropName", prefilled: prefilled.moveInPropName, final: moveInPropName },
    { field: "mgmtGuarantorPropertyName", prefilled: prefilled.mgmtGuarantorPropertyName, final: mgmtGuarantorPropertyName },
    { field: "mgmtGuarantorCompanyName", prefilled: prefilled.mgmtGuarantorCompanyName, final: mgmtGuarantorCompanyName },
    { field: "checkPropNames0", prefilled: prefilled.checkPropNames0, final: checkPropNames[0] },
    { field: "viewingPropertyName", prefilled: prefilled.viewingPropertyName, final: viewingPropertyName },
    { field: "meetingPropertyName", prefilled: prefilled.meetingPropertyName, final: meetingPropertyName },
    { field: "appPropertyName", prefilled: prefilled.appPropertyName, final: appPropertyName },
    { field: "giCards0", prefilled: prefilled.giCards0, final: giCards[0]?.name },
    { field: "giCompany0", prefilled: prefilled.giCompany0, final: giCards[0]?.company },
    { field: "zenryokuArea", prefilled: prefilled.zenryokuArea, final: zenryokuArea },
    { field: "sendMode", prefilled: prefilled.sendMode, final: sendMode },
    // 2026-12-10 作業員D（竹内さん 12/10 P1「無駄に入力する部分」）: 物件について の先入れ（12/10 1cff5e4f）も記録へ（欄ごとのそのまま率を数えるため・記録だけ）
    { field: "aboutPropName", prefilled: prefilled.aboutPropName, final: aboutPropName },
    { field: "aboutTiming", prefilled: prefilled.aboutTiming, final: aboutTiming },
    { field: "aboutVacateDate", prefilled: prefilled.aboutVacateDate, final: aboutVacateDate },
    { field: "mgmtPetCondition", prefilled: prefilled.mgmtPetCondition, final: mgmtPetCondition },
    { field: "mgmtParkingFee", prefilled: prefilled.mgmtParkingFee, final: mgmtParkingFee },
    // 2026-12-10 作業員D（NEXT_PUBLIC_AIX_FIELD_PREFILL）: 欄の先入れの当たりを数える
    { field: "moveInVacateDate", prefilled: prefilled.moveInVacateDate, final: moveInVacateDate },
    { field: "moveInMonth", prefilled: prefilled.moveInMonth, final: moveInMonth },
    { field: "meetingDate", prefilled: prefilled.meetingDate, final: meetingDate },
    { field: "meetingTime", prefilled: prefilled.meetingTime, final: meetingTime },
  ]);

  // 2026-09-27 竹内「ピッカー選択した部分の記録はない状態なのか／無ければそこも作っておく」:
  //   check_pattern / send_mode / app_sub_mode 以外のピッカーの選択・入力値を送信時に集めて onAfterSend → log-aix-usage の picker_choices へ。
  //   鍵と選択肢の一覧・整え方は app/lib/aix-pickers.ts（AIX_PICKERS・sanitizePickerChoices）。ここは画面の状態を読むだけ
  const collectPickerChoices = (): Record<string, unknown> => {
    switch (actionType) {
      case "property_check_result":
        return {
          floor_plan: checkFloorPlan, other_room: otherRoomStatus, mgmt_availability_status: mgmtAvailabilityStatus,
          mgmt_cost_type: mgmtCostType, proxy_result: checkPattern === "mgmt_two_person" ? null : proxyResult, two_person_result: checkPattern === "mgmt_two_person" ? proxyResult : null, lifeline_designation: checkPattern === "mgmt_lifeline" ? lifelineDesignation : null, parking: mgmtParkingAvailability,
          occupant_policy: checkPattern === "mgmt_occupant" ? occupantPolicy : null,
          room_hold_result: checkPattern === "mgmt_room_hold" ? roomHoldResult : null,
          parking_kind: checkPattern === "mgmt_parking" ? parkingKind : null,
          screening_outlook: checkPattern === "mgmt_screening" ? screeningOutlook : null,
          screening_topic: checkPattern === "mgmt_screening" ? screeningTopic : null,
          screening_result: checkPattern === "mgmt_screening" && screeningTopic === "result" ? screeningResult : null,
          app_status_has: checkPattern === "mgmt_application_status" ? appStatusHas : null, app_status_ahead: checkPattern === "mgmt_application_status" && appStatusHas === "あり" ? appStatusAhead : null,
          app_status_first: checkPattern === "mgmt_application_status" ? appStatusFirst : null, app_status_no_second: checkPattern === "mgmt_application_status" ? appStatusNoSecond : null,
          surroundings_items: checkPattern === "mgmt_surroundings" ? surroundingsItems : null, surroundings_source: checkPattern === "mgmt_surroundings" ? surroundingsSource : null,
          interior_onsite: checkPattern === "interior_photo" ? interiorOnsite : null,
          ...(checkPattern === "sent_equipment" ? sentEquipmentPickerChoices({ equipment: equipmentName, items: equipmentItemList }) : {}),
          contract_terms_items: checkPattern === "mgmt_contract_terms" ? contractTermsItems : null, rent_negotiation_result: checkPattern === "mgmt_rent_negotiation" ? rentNegotiationResult : null,
          parking_vacancy: mgmtParkingVacancy ?? nearbyParkingVacancy, pet_policy: mgmtPetPolicy, guarantor_type: mgmtGuarantorType,
          guidance: mgmtGuidanceType ?? mgmtGuarantorPushType, move_in_period: moveInPeriod, move_in_month: moveInMonth, vacate_date: moveInVacateDate,
          // 2026-12-10 作業員D: 入居可能日の確認で確かめた物件（記録だけ・property_names には入れない＝送った物件に数えない）。次の先入れの根拠（aix-field-prefill.ts）
          move_in_prop_name: checkPattern === "mgmt_move_in" && moveInPropName.trim() ? `${moveInPropName.trim()}${moveInRoomNo.trim() ? ` ${moveInRoomNo.trim().replace(/号室?$/, "")}号室` : ""}` : null,
          sent_property_count: sentPropertyCount, check_property_count: checkPropertyCount, viewing_continue: checkViewingContinue,
          application_invite: checkApplicationInvite, all_available: checkAllAvailable, estimate_text: checkIncludeEstimateText,
          recommend_index: checkRecommendProp, has_estimate_image: !!checkEstimateFile || checkPropEstimates.some(Boolean),
        };
      case "property_send":
        // 2026-10-01 竹内「送った資料の1枚目が一番オススメの物件にする形 1枚目の👑」: 送った画像の1枚目が売上サポのどの行か（2通目が推す物件＝aix-template-generate が読む）
        return { new_arrival_apply: newArrivalApply, include_viewing: includeCalendar, image_count: sendImageFiles.length, vacating_count: vacatingProperties.length,
          first_pickup_id: firstSentPickupId({ handoffIds: initialPickupIds, handoffFiles: initialSendImages, sentFiles: sendImageFiles }) ?? undefined };
      case "property_recommendation":
        return { pickup_type: initialPickupType, situation_kind: situationKind, is_new_arrival: isNewArrival, focus_points: recommendFocusPoints, simple: recSimpleMode, has_estimate_image: !!recommendEstimateFile, closing_in_first: recClosingInFirst };
      case "estimate_sheet":
        return { estimate_count: estimateMultiMode ? "multi" : "single", with_appeal: estimateWithAppeal, campaign: estimateCampaign, has_property_image: !!estimatePropertyFile };
      case "viewing_invite":
        return { viewing_mode: viewingRescheduleMode ? "日程変更" : viewingSpecificMode ? "内覧日指定あり" : viewingIsVacancy ? "退去予定物件" : "通常", include_calendar: includeCalendar };
      case "meeting_place":
        return { has_time: !!meetingTime.trim(), meeting_date: meetingDate, meeting_time: meetingTime };
      case "application_push":
        return { push_type: appPushType, appeal_points: appAppealPoints, living_type: appFormatLivingType, guarantor_kind: appFormatGuarantorType };
      case "followup_revive":
        return { followup_sub_mode: followupSubMode };
      case "acknowledge_check":
        return { ack_preset: ackCheckPreset };
      case "condition_hearing":
        return { hearing_mode: hearingConvMatchMode ? "conv_match" : "generate" };
      case "cost_explain":
        return { cost_explain_mode: costMechanism ? "mechanism" : costNoFee ? "no_fee" : "fee", fee_label: costFeeLabel };
      case "cost_breakdown":
        return { image_count: cbImages.length };
      case "guarantor_info":
        return { parallel: giParallel, card_count: giCards.length };
      case "phone_call":
        return { has_purpose: !!phonePurpose.trim() };
      case "zenryoku_support":
        return { has_area: !!zenryokuArea.trim() };
      default:
        return {};
    }
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const conditionFileInputRef = useRef<HTMLInputElement | null>(null);
  const checkFileInputRef = useRef<HTMLInputElement | null>(null);
  const checkEstimateInputRef = useRef<HTMLInputElement | null>(null);
  // 複数物件対応: 物件①②③の画像・見積書 refs
  // 2026-10-13: 10件まで（ref の入れ物を CHECK_MAX_PROPS 個・hooks の順は固定）
  const checkPropFileRefs = useRef(Array.from({ length: CHECK_MAX_PROPS }, () => ({ current: null as HTMLInputElement | null }))).current;
  const checkPropEstRefs = useRef(Array.from({ length: CHECK_MAX_PROPS }, () => ({ current: null as HTMLInputElement | null }))).current;
  const sendFileInputRef = useRef<HTMLInputElement | null>(null);
  const moveInImageInputRef = useRef<HTMLInputElement | null>(null);
  const mgmtMoveInImageInputRef = useRef<HTMLInputElement | null>(null);
  // 入居可能日: 申込/内覧誘導タイプをrefで同期保持（setState+generate()の同ターン実行対応）
  const moveInGuidanceTypeRef = useRef<"申込" | "内覧" | null>(null);
  const recommendEstimateInputRef = useRef<HTMLInputElement | null>(null);
  const estimatePropertyInputRef = useRef<HTMLInputElement | null>(null);
  const estimateMulti1Ref = useRef<HTMLInputElement | null>(null);
  const estimateMulti2Ref = useRef<HTMLInputElement | null>(null);
  const estimateMulti3Ref = useRef<HTMLInputElement | null>(null);
  const estimateMultiRefs = [estimateMulti1Ref, estimateMulti2Ref, estimateMulti3Ref];
  const meetingPropertyInputRef = useRef<HTMLInputElement | null>(null);
  const viewingVacancyInputRef = useRef<HTMLInputElement | null>(null);
  const viewingPropInputRef = useRef<HTMLInputElement | null>(null);
  const confirmImageInputRef = useRef<HTMLInputElement | null>(null);
  const mgmtDocInputRef = useRef<HTMLInputElement | null>(null);
  const otherRoomInputRef = useRef<HTMLInputElement | null>(null);
  const zenryokuImageInputRef = useRef<HTMLInputElement | null>(null);

  // 全画面編集オーバーレイ表示中のみ visualViewport を監視（iOSキーボード対応）
  useEffect(() => {
    if (!previewExpanded) {
      setEditViewport(null);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const handler = () => {
      const kh = Math.max(0, window.innerHeight - vv.height);
      setEditViewport({ height: vv.height, top: vv.offsetTop, keyboardOpen: kh > 100 });
    };
    handler();
    vv.addEventListener("resize", handler);
    vv.addEventListener("scroll", handler);
    return () => {
      vv.removeEventListener("resize", handler);
      vv.removeEventListener("scroll", handler);
    };
  }, [previewExpanded]);

  // 会話が変わったらシンプルモードをリセット
  useEffect(() => {
    setRecSimpleMode(false);
    setRecClosingInFirst(false);
    setPreview("");
    setPreview2("");
    setAixNotice("");
    uploadCacheRef.current.clear(); // ① 会話が変わったら画像アップロードキャッシュをクリア
    sentStepRef.current = {}; // ② 送信済みステップもリセット
  }, [conversationId]);

  // ① モーダルが閉じる（unmount）時にアップロードキャッシュをクリア
  useEffect(() => {
    const cache = uploadCacheRef.current;
    return () => { cache.clear(); };
  }, []);
  // unmount時に進行中のAI生成リクエストを中断（loading固まり防止）
  useEffect(() => () => { genAbortRef.current?.abort(); }, []);
  // initialAppSubMode（picker/バナー経由の指定）をマウント時に潰さないよう、初期値を尊重してリセット
  useEffect(() => { setAppSubMode(initialAppSubMode ?? null); setPreview(""); setPreview2(""); }, [actionType, initialAppSubMode]);
  useEffect(() => { setAiActionComponents(null); }, [actionType, conversationId]);
  // actionType 変更時に保証会社確認用ステートをリセット
  useEffect(() => {
    setMgmtDocImage(null);
    setMgmtDocPreview("");
    setMgmtGuarantorPushType(null);
    setMgmtGuarantorPropertyName("");
    setMgmtGuarantorCompanyName("");
    setMgmtGuarantorType("");
    setMgmtDocOcrLoading(false);
    setPreviewDocImageUrl("");
    setMgmtParkingAvailability(null);
    setMgmtParkingFee("");
    setMgmtParkingVacancy(null);
    setMgmtPetPolicy(null);
    setMgmtPetCondition("");
    setZenryokuImages([]);
    setZenryokuImagePreviews([]);
    setCbImages([]);
    setCbInsuranceYen("");
    setCbItems([]);
    cbPrefilledRef.current = false;
    // 保証会社について: 前の会話の入力を持ち越さない
    setGiCards(initialGuarantorCards());
    giNextIdRef.current = GI_INITIAL_CARDS + 1;
    setGiParallel(false);
    setGiNewCompany({});
    setGiPlan(null);
  }, [actionType, conversationId]);

  // condition_hearing: フォーム本体をマウント時にクライアント側で即組み立て
  // （AIX生成を待たずに「フォームのみ送る」を押せるようにする。生成後はAPIの hearing_form が上書き＝APIが真実のソース）
  useEffect(() => {
    if (actionType === "condition_hearing" && !hearingFormText) {
      setHearingFormText(buildHearingFormText(customerName, customerConditions, (recentMessages ?? []).filter((m) => m.sender === "customer").map((m) => m.text ?? "")));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType]);

  useEffect(() => {
    if (initialImageFile) {
      if (actionType === "meeting_place") {
        setMeetingPropertyFile(initialImageFile);
        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = String(reader.result ?? "");
          setMeetingPropertyPreview(dataUrl);
          setMeetingOcrLoading(true);
          try {
            const base64 = dataUrl.split(",")[1];
            const mime = (dataUrl.split(";")[0].split(":")[1] || "image/jpeg") as "image/jpeg" | "image/png" | "image/webp" | "image/gif";
            const res = await fetch("/api/extract-meeting-place", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              // 2026-10-01: 会話も渡す（住所が丁目までの時、売上サポの同じ物件の資料の所在地で番地まで補う）
              body: JSON.stringify({ image_base64: base64, media_type: mime, conversation_id: conversationId }),
            });
            await ensureOk(res);
            const data = await res.json() as { ok: boolean; name?: string; address?: string; address_source?: string; address_ocr?: string };
            if (data.ok) {
              if (data.name) setMeetingPropertyName(data.name);
              if (data.address) setMeetingPropertyAddress(data.address);
              setMeetingAddressOcr(data.address_source === "material" ? (data.address_ocr ?? "") : "");
            }
          } catch (e) { console.error("[AixModal] 待ち合わせOCR失敗:", e); setError("OCRの読み取りに失敗しました。手動で入力してください。"); } finally { setMeetingOcrLoading(false); }
        };
        reader.readAsDataURL(initialImageFile);
      } else {
        setImageFile(initialImageFile);
        const reader = new FileReader();
        reader.onload = () => setImagePreview(String(reader.result ?? ""));
        reader.readAsDataURL(initialImageFile);
      }
    }
  }, [initialImageFile, actionType]);

  useEffect(() => {
    if (!initialSendImages || initialSendImages.length === 0) return;
    const readPromises = initialSendImages.map(file => new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.readAsDataURL(file);
    }));
    Promise.all(readPromises).then(urls => setSendImagePreviews(urls));
  }, []);

  // 申込確定モードでpicker経由で開いた場合: mount時に物件名自動検出（テキスト生成はAIに任せる）
  useEffect(() => {
    if (initialAppSubMode !== "confirm") return;
    const staffMsgs = (recentMessages || []).filter(m => m.sender === "staff").reverse();
    let detected = "";
    for (const msg of staffMsgs) {
      const m = msg.text.match(/^【(.+?)】/);
      if (m) { detected = m[1].trim(); break; }
    }
    if (detected) setAppPropertyName(detected);
  }, []);

  // 物件確認した「空室あり」: 直近3日のカレンダーを取得して内覧日程をアナウンス
  useEffect(() => {
    if (actionType !== "property_check_result" || checkPattern !== "available") {
      setCheckCalendarInfo("");
      setCheckCalendarDays([]);
      return;
    }
    setCheckCalendarLoading(true);
    (async () => {
      try {
        const { days, infoString } = await fetchCalendarSlots(supabase);
        setCheckCalendarInfo(infoString);
        setCheckCalendarDays(days);
      } catch {
        setCheckCalendarInfo("");
        setCheckCalendarDays([]);
      } finally {
        setCheckCalendarLoading(false);
      }
    })();
  }, [actionType, checkPattern]);

  // 物件ピックアップした: 直近3日のカレンダー（calendar_events + daily_tasks）を取得して空き枠を計算
  useEffect(() => {
    if (actionType !== "property_send") return;
    setCalendarLoading(true);
    (async () => {
      try {
        const { days, infoString } = await fetchCalendarSlots(supabase);
        setCalendarInfo(infoString);
        setCalendarDays(days);
        setEditableCalendarSlots(days.map(d => d.fullyBooked ? "" : (d.slots[0] || "")));
      } catch {
        setCalendarInfo("");
        setCalendarDays([]);
        setEditableCalendarSlots([]);
      } finally {
        setCalendarLoading(false);
      }
    })();
  }, [actionType]);

  // 申込へ！: 直近3日のカレンダー取得（hold_view 内覧案内に使用）
  useEffect(() => {
    if (actionType !== "application_push") return;
    setCalendarLoading(true);
    (async () => {
      try {
        const { days, infoString } = await fetchCalendarSlots(supabase);
        setCalendarInfo(infoString);
        setCalendarDays(days);
      } catch {
        setCalendarInfo("");
        setCalendarDays([]);
      } finally {
        setCalendarLoading(false);
      }
    })();
  }, [actionType]);

  // 追客する→申込について催促: 自動で「会話を合わせる」発火
  // autoConvMatch=true のとき、マウント後に generate({ conversation_match: true }) を1回だけ実行
  useEffect(() => {
    if (!autoConvMatch || autoConvMatchFiredRef.current || loading) return;
    autoConvMatchFiredRef.current = true;
    void generate({ conversation_match: true });
  // generateはコンポーネント内のconstのため依存配列から除外
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoConvMatch, loading]);

  // 内覧へ！: カレンダー取得 + お客様指定日の自動検出
  useEffect(() => {
    if (actionType !== "viewing_invite") return;
    setViewingCalendarLoading(true);
    (async () => {
      try {
        // お客様の希望日（3日より先でも）の空き時間も出す（2026-09-15 隼斗事例「18日はどうでしょうか？」）
        // 2026-09-16 竹内（カイナ事例）: このお客様自身の「時間確保」（前に送った候補）は空き扱いにする（同じ時間をもう一度出せる）
        // 2026-09-19 竹内（a🤫 事例）: 退去予定物件は退去日の翌日から連続6日も取りに行く（直近3日は全部内覧できない日なので）
        //   お客様の希望日を先に渡す（fetchCalendarSlots は渡された順に先着で採る）
        const extraYmds = [...viewingRequested.map((r) => r.ymd), ...specExtraYmds(viewingDateSpec), ...(viewingVacancyFromYmd ? vacancyExtraYmds(viewingVacancyMoveOut) : [])];
        const { days, baseCount } = await fetchCalendarSlots(supabase, extraYmds, { ignoreHoldsForConversationId: conversationId ?? null, viewingCount: viewingInviteCount, viewingPlace: viewingInvitePlace });
        setViewingCalendarDays(days);
        // "11:00〜14:00" → start: "11:00", end: "14:00"
        const parseTime = (slot: string) => {
          const m = slot.match(/(\d{1,2}:\d{2})[〜~\-](\d{1,2}:\d{2})/);
          return m ? { start: m[1].padStart(5, "0"), end: m[2].padStart(5, "0") } : { start: VIEWING_DAY_START, end: VIEWING_DAY_END };
        };
        setViewingSlotStarts(days.map(d => parseTime(d.slots[0] || "").start));
        setViewingSlotEnds(days.map(d => parseTime(d.slots[0] || "").end));
        setViewingSlotOverride(days.map(() => false));

        // デフォルトの有効スロット（お客様指定日の日程・時間の欄のプリセットは下の別effectで行う）
        // 2026-10-05 竹内（ゆいと事例）「日程はお客さんから指定がなければいれない」:
        //   旧: 通常モード＝直近の空いている日を3つ ON（10/02）／内覧日指定あり＝本日以外の空いている日を全部 ON（10/7・10/8 が入った）。
        //   新: お客様の指定の日（日付＝その日・土日/来週等＝幅の中の空いている日を最大3つ）だけ ON・指定が無ければどの日も入れない（スタッフが選ぶ）。
        //   退去予定物件は 9/19 の決まり（退去日の翌日から順に空いている日を3日）のまま。戻す: NEXT_PUBLIC_VIEWING_INVITE_PREFILL=nearest3
        const prefill = resolveViewingInvitePrefill({
          days,
          spec: viewingDateSpec,
          vacancyEnabled: resolveVacancySlotEnabled(days, viewingVacancyFromYmd, 3),
          baseCount,
          noSpec: noSpecBehaviorFromEnv(process.env.NEXT_PUBLIC_VIEWING_INVITE_PREFILL),
        });
        setViewingSlotEnabled(prefill.enabled);
        setViewingPrefillReason(prefill.reason);
        // 2026-10-28 お客様の時間帯の指定（「朝方は空いてないでしょうか」・NEXT_PUBLIC_VIEWING_TIME_OF_DAY=on の時だけ付く）: チェックした日の時間の枠をその時間帯に
        const tw = prefill.timeWindow;
        if (tw) {
          setViewingSlotStarts(days.map((d, i) => (prefill.enabled[i] ? tw.start : parseTime(d.slots[0] || "").start)));
          setViewingSlotEnds(days.map((d, i) => (prefill.enabled[i] ? tw.end : parseTime(d.slots[0] || "").end)));
        }
      } catch {
        setViewingCalendarDays([]);
        setViewingSlotEnabled([]);
        setViewingSlotStarts([]);
        setViewingSlotEnds([]);
        setViewingSlotOverride([]);
      } finally {
        setViewingCalendarLoading(false);
      }
    })();
  // 退去予定日は画像の読み取りで後から入る（非同期）ので deps に入れて取り直す
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, viewingRequestedKey, viewingDateSpecKey, viewingVacancyFromYmd, viewingInviteCount, viewingInvitePlaceKey]);

  // ⑤ ★ お客様が内覧日を指定していたら自動でトグルON + 日時プリセット（複数日対応）
  // recentMessages を deps に含める（マウント時にメッセージ未着でも、到着後に再実行される）
  // viewingSpecificDate 設定済みなら早期リターンで冪等
  // 2026-09-15 隼斗事例: 希望日はお客様の最新の発言だけから読む（viewingRequested）。スタッフが日程を書き換えたら自動では上書きしない
  const applyViewingSpecificDefaults = () => {
    const defaults = resolveViewingSpecificDefaults(viewingCalendarDays, viewingRequested);
    if (!defaults) return; // 空き枠なし → 日程・時間は空欄のまま（手動入力を促す）
    viewingAutoDateRef.current = defaults.date;
    setViewingSpecificDate(defaults.date);
    // 2026-10-28 お客様の時間帯の指定（朝方 等）がある時はその時間の枠（viewing-invite-prefill.TIME_OF_DAY_WINDOW）
    const todWin = viewingDateSpec.kind === "dates" && viewingDateSpec.timeOfDay ? TIME_OF_DAY_WINDOW[viewingDateSpec.timeOfDay] : null;
    setViewingSpecificTimes(todWin ? `${todWin.start}〜${todWin.end}` : defaults.times);
    // 採用した日付に一致するカレンダー日のみチェック（本日は指定がなければチェックしない）
    setViewingSlotEnabled(slotsMatchingDates(viewingCalendarDays, defaults.date));
  };
  useEffect(() => {
    if (actionType !== "viewing_invite") return;
    if (viewingCalendarDays.length === 0) return; // カレンダー取得完了後に実行
    if (viewingSpecificDate && viewingSpecificDate !== viewingAutoDateRef.current) return; // スタッフが入力した日程は残す
    if (viewingRequested.length === 0) return;
    setViewingSpecificMode(true);
    applyViewingSpecificDefaults();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, viewingRequestedKey, viewingCalendarDays]);

  // 内覧日指定あり: ONになったらお客様の希望日（無ければ最初の空き枠）を日程・時間のデフォルトにする
  // （viewingCalendarDays を deps に含める: ON時にカレンダー未取得でも取得完了後に再実行される）
  useEffect(() => {
    if (!viewingSpecificMode) return;
    if (viewingSpecificDate) return; // 既に入力済みならスキップ
    if (viewingCalendarDays.length === 0) return; // カレンダー取得完了後に実行
    applyViewingSpecificDefaults();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewingSpecificMode, viewingCalendarDays]);

  // 2026-10-06 竹内（ゆいと事例）「待ち合わせした際 送った物件選択してそこから おこなえるようにする」:
  //   候補を押す → 物件名（号室まで）・資料の所在地（字のまま・番地が無ければ下の赤字で止まる）・資料の画像を入れる。
  //   資料の文字に所在地が無い時だけ、資料の画像を今までと同じ読み取り（/api/extract-meeting-place）に通して住所を取る（物件名は候補のまま）
  const meetingCandidateSeqRef = useRef(0);
  const applyMeetingCandidate = (c: ViewingPropertyCandidate | null) => {
    const seq = ++meetingCandidateSeqRef.current;
    setMeetingPropertyFile(null);
    setMeetingAddressOcr("");
    if (!c) { setMeetingPropertyName(""); setMeetingPropertyAddress(""); setMeetingPropertyPreview(""); return; }
    setMeetingPropertyName(c.label);
    setMeetingPropertyAddress(c.address);
    setMeetingPropertyPreview(c.imageUrl ?? "");
    if (c.address || !c.imageUrl) return;
    setMeetingOcrLoading(true);
    void (async () => {
      try {
        const blob = await (await fetch(c.imageUrl!)).blob();
        const dataUrl = await new Promise<string>((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result ?? "")); fr.onerror = reject; fr.readAsDataURL(blob); });
        const mime = (dataUrl.split(";")[0].split(":")[1] || "image/jpeg") as "image/jpeg" | "image/png" | "image/webp" | "image/gif";
        const res = await fetch("/api/extract-meeting-place", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image_base64: dataUrl.split(",")[1], media_type: mime, conversation_id: conversationId }),
        });
        await ensureOk(res);
        const data = await res.json() as { ok: boolean; address?: string; address_source?: string; address_ocr?: string };
        if (seq !== meetingCandidateSeqRef.current) return; // 押し直した後の古い結果は捨てる
        if (data.ok && data.address) {
          setMeetingPropertyAddress(data.address);
          setMeetingAddressOcr(data.address_source === "material" ? (data.address_ocr ?? "") : "");
        }
      } catch (e) {
        console.warn("[AixModal] 候補の資料から住所を読めず:", e);
      } finally {
        if (seq === meetingCandidateSeqRef.current) setMeetingOcrLoading(false);
      }
    })();
  };

  // 待ち合わせ: 会話から日程・時間をAIで抽出してプリセット
  // 6秒ポーリングで recentMessages が毎回新参照になるため、refで多重発火を防ぐ
  const extractDatetimeFiredRef = useRef(false);
  useEffect(() => {
    if (actionType !== "meeting_place") return;
    if (meetingDate) return; // 既に入力済みならスキップ
    if (extractDatetimeFiredRef.current) return; // 発火済みならスキップ
    // 2026-12-10 作業員D（統括役の決め・NEXT_PUBLIC_AIX_FIELD_PREFILL=on）: 内覧の記録（今の状況の upcomingViewing）がある時はそちらを先に入れ、LLM を呼ばない。
    //   LLM の読み（extract_datetime）はこちらの文も含む全部の発言から読む＝こちらの文だけで日時が決まり得た
    if (fieldPrefillOn) {
      const rec = prefillMeetingDateTime({ target: meetingPropertyName || namePrefill?.value || null, viewing: viewingRecord ?? null });
      if (rec) {
        extractDatetimeFiredRef.current = true;
        applyPrefill("meetingDate", { value: rec.value.date, source: rec.source, reason: rec.reason }, meetingDate, setMeetingDate);
        if (rec.value.time) applyPrefill("meetingTime", { value: rec.value.time, source: rec.source, reason: rec.reason }, meetingTime, setMeetingTime);
        return;
      }
    }

    const allMsgs = (recentMessages || []).filter(
      (m: { sender?: string; text?: string }) => m.text && m.text !== "[画像]" && m.text !== "[動画]"
    );
    if (!allMsgs.length) return;

    extractDatetimeFiredRef.current = true;
    fetch("/api/aix/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "extract_datetime", recent_messages: allMsgs }),
    })
      .then(ensureOk)
      .then(r => r.json())
      .then((d: { ok: boolean; date?: string; time?: string }) => {
        if (d.ok) {
          if (d.date) setMeetingDate(d.date);
          if (d.time) setMeetingTime(d.time);
        }
      })
      .catch((e) => {
        extractDatetimeFiredRef.current = false; // 失敗時はリセットして再試行可能に
        console.warn("[AixModal] 待ち合わせ日時の自動抽出失敗:", e);
      });
  // recentMessages を deps に含める（メッセージ読み込み後に再実行。meetingDate 設定後は早期リターンで冪等）
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, recentMessages, viewingRecord]);

  // 初期費用を説明: 直近の AIX【見積書送る】の「🌟〇〇円割引」「より〇〇円節約」を還元額・節約額の初期値にする（書き換え可）
  const costPrefilledRef = useRef(false);
  useEffect(() => {
    if (actionType !== "cost_explain" || costPrefilledRef.current) return;
    const staffTexts = (recentMessages ?? []).filter((m) => m.sender === "staff" && m.text).map((m) => m.text);
    if (!staffTexts.length) return;
    costPrefilledRef.current = true;
    const { refundYen, savingYen } = extractEstimateAmounts(staffTexts);
    if (refundYen && !costRefundYen) setCostRefundYen(refundYen.toLocaleString("ja-JP"));
    if (savingYen && !costSavingYen) setCostSavingYen(savingYen.toLocaleString("ja-JP"));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, recentMessages]);

  // 初期費用について: 会話で最後に送った御見積書（AIX【見積書送る】の前後に送った画像・最大3枚）を初期値に入れる（外せる・貼り付けで追加できる）
  useEffect(() => {
    if (actionType !== "cost_breakdown" || cbPrefilledRef.current || !conversationId) return;
    cbPrefilledRef.current = true;
    void (async () => {
      try {
        // 2026-10-16 竹内悠馬（事例 g）: ブレインの今の物件で実際に送った画像（物件資料＋直後の御見積書）を先に探す（cost-breakdown-images.ts・NEXT_PUBLIC_CB_IMAGES_BY_PROPERTY=off で旧）
        const target = cbImagesByPropertyEnabled(process.env.NEXT_PUBLIC_CB_IMAGES_BY_PROPERTY) ? brainPickRef(brainPropertyPick ?? null) : null;
        if (target) {
          const [sip, sp, ms] = await Promise.all([
            supabase.from("sent_image_properties").select("property_name, room_no, image_url").eq("conversation_id", conversationId).limit(200),
            supabase.from("sent_properties").select("property_name, room_no, image_url, sent_at").eq("conversation_id", conversationId).limit(200),
            supabase.from("messages").select("id, image_url, created_at, sender").eq("conversation_id", conversationId).eq("sender", "staff").not("image_url", "is", null).order("created_at", { ascending: false }).limit(200),
          ]);
          const picked = pickCostBreakdownImages(target, [...((sip.data ?? []) as CbSentRow[]), ...((sp.data ?? []) as CbSentRow[])], (ms.data ?? []) as CbMsg[]);
          if (picked?.length) {
            setCbImages((prev) => prev.length > 0 ? prev : picked.map((m) => ({ key: `h_${m.id}`, url: m.image_url!, preview: m.image_url!, fromHistory: true })));
            return;
          }
        }
        // 2026-10-28 本番の確かめ: AIX【見積書送る】の記録が無い（手で送った）見積書も、サーバの読み取り（image_details.kind=estimate）から初期値に入れる。
        //   画像が0枚だと生成ボタンを押せず COST_BREAKDOWN_SENT_ESTIMATE が届かなかった。スイッチはサーバ側（off の時は空が返る＝今と同じ）
        const fromSentEstimates = async () => {
          const r = await fetch(`/api/aix/sent-estimates?conversation_id=${encodeURIComponent(conversationId)}`, { headers: INTERNAL_AUTH_HEADER });
          const d = (await r.json().catch(() => null)) as { ok?: boolean; urls?: string[] } | null;
          const urls = (d?.urls ?? []).filter((u) => typeof u === "string" && !!u);
          if (urls.length) setCbImages((prev) => prev.length > 0 ? prev : urls.map((u, i) => ({ key: `s_${i}_${u.slice(-12)}`, url: u, preview: u, fromHistory: true })));
        };
        const { data: logs } = await supabase.from("aix_usage_logs").select("created_at")
          .eq("conversation_id", conversationId).eq("aix_type", "estimate_sheet")
          .order("created_at", { ascending: false }).limit(1);
        const at = logs?.[0]?.created_at as string | undefined;
        if (!at) { await fromSentEstimates(); return; }
        const t = Date.parse(at);
        const { data: imgs } = await supabase.from("messages").select("id, image_url")
          .eq("conversation_id", conversationId).eq("sender", "staff").not("image_url", "is", null)
          .gte("created_at", new Date(t - 10 * 60_000).toISOString()).lte("created_at", new Date(t + 3 * 60_000).toISOString())
          .order("created_at", { ascending: false }).limit(3);
        const found = ((imgs ?? []) as { id: string; image_url: string | null }[]).filter((m) => !!m.image_url).reverse();
        if (!found.length) { await fromSentEstimates(); return; }
        setCbImages((prev) => prev.length > 0 ? prev : found.map((m) => ({ key: `h_${m.id}`, url: m.image_url!, preview: m.image_url!, fromHistory: true })));
      } catch (e) {
        console.warn("[AixModal] 初期費用について: 直近の御見積書の取得失敗:", e);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionType, conversationId]);

  // 初期費用について: 貼り付け・選択した画像を追加（最大3枚）
  const addCbFiles = (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return;
    setCbImages((prev) => [...prev, ...imgs.map((f, i) => ({ key: `f_${Date.now()}_${i}`, file: f, preview: URL.createObjectURL(f), fromHistory: false }))].slice(0, 3));
    setPreview("");
  };

  // テンプレート画面を開いたときによく使われるフレーズを取得
  useEffect(() => {
    if (!showTemplateInfo) return;
    const status = conversationStatus ?? "hearing";
    fetch(`/api/learn-template-phrases?action_type=${encodeURIComponent(actionType)}&conversation_status=${encodeURIComponent(status)}`)
      .then(ensureOk)
      .then((r) => r.json())
      .then((d: { ok: boolean; phrases?: { phrase: string; usage_count: number }[] }) => {
        if (d.ok && d.phrases?.length) setTopPhrases(d.phrases);
      })
      .catch((e) => { console.error("[AixModal] フレーズ取得失敗:", e); });
  }, [showTemplateInfo, actionType, conversationStatus]);

  const handleConfirmImageUpload = async (file: File) => {
    const dataUrl = await new Promise<string>(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.readAsDataURL(file);
    });
    setAppConfirmImagePreview(dataUrl);
    setAppConfirmExtractLoading(true);
    try {
      const base64 = dataUrl.split(",")[1];
      const mime = (dataUrl.split(";")[0].split(":")[1] || "image/jpeg") as "image/jpeg" | "image/png" | "image/webp" | "image/gif";
      const res = await fetch("/api/extract-meeting-place", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_base64: base64, media_type: mime }),
      });
      await ensureOk(res);
      const data = await res.json() as { ok: boolean; name?: string };
      if (data.ok && data.name) setAppPropertyName(data.name);
      else if (!data.ok) setError("物件名の自動読み取りに失敗しました");
    } catch (e) { console.error("[AixModal] 申込確定 物件名OCR失敗:", e); setError("物件名の自動読み取りに失敗しました"); }
    setAppConfirmExtractLoading(false);
  };

  const onSelectImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageFile(file);
    sentStepRef.current = {}; // ② 添付ファイルが変わったら送信済みステップをリセット
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? "");
      setImagePreview(dataUrl);
      // 物件オススメ: 退去日を自動抽出（OCR誤読防止）
      if (actionType === "property_recommendation") {
        setPropMoveOutDate("");
        const [header, base64] = dataUrl.split(",");
        const mediaType = header.match(/data:([^;]+)/)?.[1] || "image/jpeg";
        void fetch("/api/aix/analyze-property", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ images: [{ base64, mediaType }] }),
        }).then(ensureOk)
          .then(res => res.json() as Promise<{ ok: boolean; properties?: Array<{ name: string; status: string; move_out: string }> }>)
          .then(data => {
            if (data.ok && data.properties?.length) {
              const prop = data.properties[0];
              if (prop.status === "scheduled" && prop.move_out) {
                setPropMoveOutDate(prop.move_out);
                onVacatingDetected?.(prop.move_out);
              }
            }
          }).catch((e) => { console.warn("[AixModal] 退去予定日の自動抽出失敗:", e); });
      }
    };
    reader.readAsDataURL(file);
    setPreview("");
    setParsedEstimate(null);
  };

  const onSelectConditionImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setConditionImageFile(file);
    const reader = new FileReader();
    reader.onload = () => setConditionImagePreview(String(reader.result ?? ""));
    reader.readAsDataURL(file);
    setPreview("");
  };

  // 物件確認した専用: 複数画像追加
  const onSelectCheckImages = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setCheckImageFiles(prev => [...prev, ...files]);
    files.forEach(file => {
      const reader = new FileReader();
      reader.onload = () => setCheckImagePreviews(prev => [...prev, String(reader.result ?? "")]);
      reader.readAsDataURL(file);
    });
    setPreview("");
    if (checkFileInputRef.current) checkFileInputRef.current.value = "";
  };

  const removeCheckImage = (i: number) => {
    setCheckImageFiles(prev => prev.filter((_, idx) => idx !== i));
    setCheckImagePreviews(prev => prev.filter((_, idx) => idx !== i));
    setPreview("");
    sentImageIndexRef.current = -1; // 画像リストが変わるとindexがずれるためリセット
  };


  // ── 2026-12-06 作業員A（竹内さん「物件確認した・見積書送る で、AIX ツールの物件から選択できるようにする」・NEXT_PUBLIC_AIX_PROPERTY_CHOICE 既定 off）──
  //   選んだ物件の名前・号室・資料の画像（物件確認した）／送った見積書と資料の画像（見積書送る）を欄に入れる。手で入れる欄・お客様が送った物件の札はそのまま
  const [choiceSlots, setChoiceSlots] = useState<Record<string, number>>({});
  const fileFromUrl = async (url: string, name: string): Promise<File | null> => {
    try {
      const r = await fetch(url);
      if (!r.ok) return null;
      const b = await r.blob();
      return new File([b], name, { type: b.type || "image/png" });
    } catch { return null; }
  };
  const dataUrlOf = (f: File) => new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result ?? "")); r.onerror = () => res(""); r.readAsDataURL(f); });
  const pickCheckChoice = async (c: AixPropertyChoice, select: boolean) => {
    if (!select) {
      const slot = choiceSlots[c.key];
      if (slot == null) return;
      setCheckPropNames((prev) => prev.map((v, i) => (i === slot && v === c.label ? "" : v)));
      setCheckPropImages((prev) => prev.map((arr, i) => (i === slot ? [] : arr)));
      setCheckPropImagePreviews((prev) => prev.map((arr, i) => (i === slot ? [] : arr)));
      setChoiceSlots((prev) => { const n = { ...prev }; delete n[c.key]; return n; });
      return;
    }
    let slot = checkPropNames.findIndex((v, k) => k < checkPropertyCount && isPlaceholderPropertyName(v) && (checkPropImages[k]?.length ?? 0) === 0);
    if (slot < 0) {
      if (checkPropertyCount >= CHECK_MAX_PROPS) return;
      slot = checkPropertyCount;
      setCheckPropertyCount(checkPropertyCount + 1);
    }
    const s = slot;
    setCheckPropNames((prev) => prev.map((v, i) => (i === s ? c.label : v)));
    setChoiceSlots((prev) => ({ ...prev, [c.key]: s }));
    setPreview("");
    const files = (await Promise.all(c.imageUrls.slice(0, 3).map((u, j) => fileFromUrl(u, `aix-choice-${s}-${j}.png`)))).filter((f): f is File => !!f);
    if (!files.length) return;
    const previews = await Promise.all(files.map(dataUrlOf));
    setCheckPropImages((prev) => prev.map((arr, i) => (i === s ? [...arr, ...files] : arr)));
    setCheckPropImagePreviews((prev) => prev.map((arr, i) => (i === s ? [...arr, ...previews] : arr)));
  };
  const pickEstimateChoice = async (c: AixPropertyChoice, select: boolean) => {
    if (!estimateMultiMode) {
      // 1件: 選び直すと入れ替え（見積書画像・物件資料）
      if (!select) { setChoiceSlots({}); return; }
      setChoiceSlots({ [c.key]: 0 });
      sentStepRef.current = {};
      setPreview("");
      if (c.estimateImageUrl) {
        const f = await fileFromUrl(c.estimateImageUrl, "aix-choice-estimate.png");
        if (f) { setImageFile(f); setImagePreview(await dataUrlOf(f)); setParsedEstimate(null); }
      }
      if (c.imageUrls[0]) {
        const pf = await fileFromUrl(c.imageUrls[0], "aix-choice-property.png");
        if (pf) { setEstimatePropertyFile(pf); setEstimatePropertyPreview(await dataUrlOf(pf)); }
      }
      return;
    }
    // 複数件: ①②③の空いている枠に順に（見積書と物件資料）
    if (!select) {
      const slot = choiceSlots[c.key];
      if (slot == null) return;
      setEstimateMultiFiles((prev) => prev.map((f, i) => (i === slot ? null : f)));
      setEstimateMultiPreviews((prev) => prev.map((p, i) => (i === slot ? null : p)));
      setEstimateMultiPropFiles((prev) => prev.map((f, i) => (i === slot ? null : f)));
      setEstimateMultiPropPreviews((prev) => prev.map((p, i) => (i === slot ? null : p)));
      setEstimateSlotNames((prev) => prev.map((n, i) => (i === slot ? "" : n)));
      setChoiceSlots((prev) => { const n = { ...prev }; delete n[c.key]; return n; });
      return;
    }
    const used = new Set(Object.values(choiceSlots));
    const slot = [0, 1, 2].find((i) => !used.has(i) && !estimateMultiFiles[i]);
    if (slot == null) return;
    setChoiceSlots((prev) => ({ ...prev, [c.key]: slot }));
    setEstimateSlotNames((prev) => { const n = [...prev]; while (n.length < 3) n.push(""); n[slot] = c.label; return n; });
    sentStepRef.current = {};
    setPreview("");
    if (c.estimateImageUrl) {
      const f = await fileFromUrl(c.estimateImageUrl, `aix-choice-estimate-${slot}.png`);
      if (f) { const u = await dataUrlOf(f); setEstimateMultiFiles((prev) => prev.map((v, i) => (i === slot ? f : v))); setEstimateMultiPreviews((prev) => prev.map((v, i) => (i === slot ? u : v))); }
    }
    if (c.imageUrls[0]) {
      const pf = await fileFromUrl(c.imageUrls[0], `aix-choice-property-${slot}.png`);
      if (pf) { const u = await dataUrlOf(pf); setEstimateMultiPropFiles((prev) => prev.map((v, i) => (i === slot ? pf : v))); setEstimateMultiPropPreviews((prev) => prev.map((v, i) => (i === slot ? u : v))); }
    }
  };
  /** 見積書が無い部屋: 見積書ツールを物件セットで開く（作ったらツールの「AIX にセットして LINE へ」でここに戻る） */
  const estimateToolLink = (c: AixPropertyChoice) => (conversationId && !c.estimateImageUrl ? (
    <a href={buildEstimateHref(conversationId, "estimate", { pickupId: c.pickupId })}
      className="flex shrink-0 items-center rounded-lg border border-dashed border-[#FF9800] bg-[#FFF8E7] px-2 text-[10px] font-bold text-[#E65100] active:opacity-70">🧾 見積書ツールで作る</a>
  ) : null);

  const onSelectPropImages = (propIdx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setCheckPropImages(prev => prev.map((arr, i) => i === propIdx ? [...arr, ...files] : arr));
    files.forEach(file => {
      const reader = new FileReader();
      reader.onload = () => setCheckPropImagePreviews(prev => prev.map((arr, i) => i === propIdx ? [...arr, String(reader.result ?? "")] : arr));
      reader.readAsDataURL(file);
    });
    if (checkPropFileRefs[propIdx].current) checkPropFileRefs[propIdx].current!.value = "";
    // 物件名が未入力なら1枚目の画像からマンション名・号室をOCRで自動入力
    // （退去予定日などの本読み取りは従来どおり送信ボタン押下時の extractPropInfoFromImages で行う）
    if (!checkPropNames[propIdx].trim() && !checkPropOcrLoading[propIdx]) {
      void ocrPropNameFromImage(propIdx, files[0]);
    }
  };

  // 物件画像→マンション名・号室の自動OCR（既存 /api/aix/ocr-property = claude-sonnet Vision を再利用）
  const ocrPropNameFromImage = async (propIdx: number, file: File) => {
    setCheckPropOcrLoading(prev => prev.map((v, i) => i === propIdx ? true : v));
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve((reader.result as string).split(",")[1]);
        reader.onerror = () => reject(new Error("画像の読み込みに失敗しました"));
        reader.readAsDataURL(file);
      });
      const res = await fetch("/api/aix/ocr-property", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_base64: base64, media_type: file.type || "image/jpeg" }),
      });
      const data = await res.json() as { prop_name?: string; room_no?: string };
      const name = [data.prop_name, data.room_no].filter(Boolean).join(" ").trim();
      if (name) {
        // OCR中にスタッフが手入力した場合は上書きしない
        setCheckPropNames(prev => prev.map((v, i) => (i === propIdx && !v.trim()) ? name : v));
      }
    } catch (ocrErr) {
      // OCR失敗は致命的ではない（手入力可能）が、握りつぶさずログに残す
      console.error("[AixModal] 物件確認 物件名OCR失敗:", ocrErr);
    }
    setCheckPropOcrLoading(prev => prev.map((v, i) => i === propIdx ? false : v));
  };

  // 内覧へ！通常モード: 物件資料画像から物件名（号室なし）をOCRで自動入力
  const extractViewingPropertyName = async (file: File) => {
    setIsExtractingPropertyName(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("画像の読み込みに失敗しました"));
        reader.readAsDataURL(file);
      });
      setViewingPropImagePreview(dataUrl);
      const base64 = dataUrl.split(",")[1];
      const res = await fetch("/api/extract-property-name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_base64: base64, media_type: file.type || "image/jpeg" }),
      });
      const data = await res.json() as { ok?: boolean; propertyName?: string };
      const name = (data.propertyName ?? "").trim();
      if (name) {
        // OCR中にスタッフが手入力した場合は上書きしない
        setViewingPropertyName(prev => prev.trim() ? prev : name);
      }
    } catch (ocrErr) {
      // OCR失敗は致命的ではない（手入力可能）が、握りつぶさずログに残す
      console.error("[AixModal] 内覧 物件名OCR失敗:", ocrErr);
    }
    setIsExtractingPropertyName(false);
  };

  // 別の部屋確認: 物件資料画像から物件名（号室なし）をOCRで自動入力
  const extractOtherRoomPropertyName = async (file: File) => {
    setIsExtractingOtherRoomName(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("画像の読み込みに失敗しました"));
        reader.readAsDataURL(file);
      });
      setOtherRoomImagePreview(dataUrl);
      const base64 = dataUrl.split(",")[1];
      const res = await fetch("/api/extract-property-name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_base64: base64, media_type: file.type || "image/jpeg" }),
      });
      const data = await res.json() as { ok?: boolean; propertyName?: string };
      const name = (data.propertyName ?? "").trim();
      if (name) {
        // OCR中にスタッフが手入力した場合は上書きしない
        setOtherRoomPropertyName(prev => prev.trim() ? prev : name);
      }
    } catch (ocrErr) {
      // OCR失敗は致命的ではない（手入力可能）が、握りつぶさずログに残す
      console.error("[AixModal] 別の部屋確認 物件名OCR失敗:", ocrErr);
    }
    setIsExtractingOtherRoomName(false);
  };

  // 物件画像から物件名・退去予定日をまとめて読み取るヘルパー（submit時に呼ぶ）
  const extractPropInfoFromImages = async (count: number): Promise<{ name: string; vacancyDate: string }[]> => {
    const results: { name: string; vacancyDate: string }[] = [];
    for (let pi = 0; pi < count; pi++) {
      const manualName = checkPropNames[pi].trim();
      const manualDate = checkPropVacancyDates[pi].trim();
      const firstFile = checkPropImages[pi]?.[0];
      if (firstFile && (!manualName || !manualDate)) {
        try {
          const dataUrl = await new Promise<string>(resolve => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result ?? ""));
            reader.readAsDataURL(firstFile);
          });
          const base64 = dataUrl.split(",")[1];
          const mediaType = firstFile.type || "image/jpeg";
          const res = await fetch("/api/extract-vacancy-date", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ imageBase64: base64, mediaType }),
          });
          await ensureOk(res);
          const data = await res.json() as { propertyName: string | null; vacancyDate: string | null };
          results.push({
            name: manualName || data.propertyName || `物件${circled(pi)}`,
            vacancyDate: manualDate || data.vacancyDate || "",
          });
        } catch {
          results.push({ name: manualName || `物件${circled(pi)}`, vacancyDate: manualDate });
        }
      } else {
        results.push({ name: manualName || `物件${circled(pi)}`, vacancyDate: manualDate });
      }
    }
    return results;
  };

  const removePropImage = (propIdx: number, imgIdx: number) => {
    setCheckPropImages(prev => prev.map((arr, i) => i === propIdx ? arr.filter((_, j) => j !== imgIdx) : arr));
    setCheckPropImagePreviews(prev => prev.map((arr, i) => i === propIdx ? arr.filter((_, j) => j !== imgIdx) : arr));
    sentImageIndexRef.current = -1; // 画像リストが変わるとindexがずれるためリセット
  };

  const onSelectPropEstimate = (propIdx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setCheckPropEstimates(prev => prev.map((v, i) => i === propIdx ? f : v));
    const reader = new FileReader();
    reader.onload = () => setCheckPropEstimatePreviews(prev => prev.map((v, i) => i === propIdx ? String(reader.result ?? "") : v));
    reader.readAsDataURL(f);
    if (checkPropEstRefs[propIdx].current) checkPropEstRefs[propIdx].current!.value = "";
  };

  const removePropEstimate = (propIdx: number) => {
    setCheckPropEstimates(prev => prev.map((v, i) => i === propIdx ? null : v));
    setCheckPropEstimatePreviews(prev => prev.map((v, i) => i === propIdx ? "" : v));
    if (checkPropEstRefs[propIdx].current) checkPropEstRefs[propIdx].current!.value = "";
  };

  // 物件ピックアップした専用: 複数画像追加
  const onSelectSendImages = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (sendFileInputRef.current) sendFileInputRef.current.value = "";
    addSendImageFiles(files);
  };
  // 2026-10-06: ITANDI の図面 ZIP を帯替えした画像（ZumenZipImport）も同じ道で足す
  const addSendImageFiles = (files: File[]) => {
    if (files.length === 0) return;
    setSendImageFiles(prev => [...prev, ...files]);
    setPreview("");

    // base64に変換してプレビュー表示 + 物件情報自動解析
    const readPromises = files.map(file => new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.readAsDataURL(file);
    }));

    void (async () => {
      const dataUrls = await Promise.all(readPromises);
      setSendImagePreviews(prev => [...prev, ...dataUrls]);
      // 退去予定は自動検出しない。「退去確認」ボタンを押したときだけ含まれる
    })();
  };

  const removeSendImage = (i: number) => {
    setSendImageFiles(prev => prev.filter((_, idx) => idx !== i));
    setSendImagePreviews(prev => prev.filter((_, idx) => idx !== i));
    setPreview("");
    sentImageIndexRef.current = -1; // 画像リストが変わるとindexがずれるためリセット
  };

  // 退去予定リストから vacatingNote テキストを再生成
  const syncVacatingNote = (props: Array<{name: string; moveOut: string; editingDate: boolean}>) => {
    const note = props
      .filter((p) => p.name.trim())
      .map((p) => { const d = p.moveOut.replace(/^\d{4}年/, ""); return `◎${p.name}: ${d ? d + "退去予定" : "退去予定"}`; })
      .join("\n");
    setVacatingNote(note);
  };

  // 退去確認ボタン: 画像を1枚ずつ順番にAI分析して退去予定物件を構造化リストに展開
  const handleVacatingCheck = async () => {
    if (sendImagePreviews.length === 0 || vacatingCheckLoading) return;
    setVacatingCheckLoading(true);
    setVacatingProperties([]);
    setVacatingNote("");
    setError("");
    const results: Array<{name: string; moveOut: string; editingDate: boolean}> = [];
    const total = sendImagePreviews.length;
    let failedCount = 0;

    for (let i = 0; i < total; i++) {
      setVacatingCheckProgress(`${i + 1}/${total}`);
      const url = sendImagePreviews[i];
      const [header, base64] = url.split(",");
      const mediaType = header.match(/data:([^;]+)/)?.[1] || "image/jpeg";
      try {
        const res = await fetch("/api/aix/analyze-property", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ images: [{ base64, mediaType }] }),
        });
        await ensureOk(res);
        const data = await res.json() as { ok: boolean; properties?: Array<{name: string; status: string; move_out: string}> };
        if (data.ok && data.properties) {
          const scheduled = data.properties
            .filter((p) => p.status === "scheduled" && p.name)
            .map((p) => ({ name: p.name, moveOut: (p.move_out || "").replace(/^\d{4}年/, ""), editingDate: false }));
          results.push(...scheduled);
          setVacatingProperties([...results]);
          syncVacatingNote([...results]);
        }
      } catch (e) {
        // 1枚失敗しても続ける（ログのみ残す）
        failedCount++;
        console.warn(`[AixModal] 退去確認: ${i + 1}枚目の解析失敗:`, e);
      }
    }

    // 全枚失敗した場合はユーザーに通知（「退去予定なし」と誤解させない）
    if (failedCount === total && total > 0) {
      setError("退去確認の画像解析に失敗しました。通信状況を確認してもう一度お試しください");
    }

    setVacatingCheckProgress("");
    setVacatingCheckLoading(false);
  };

  const uploadImageRaw = async (file: File, idx?: number): Promise<string> => {
    const ext = file.name.split(".").pop() || "jpg";
    const suffix = idx !== undefined ? `_${idx}` : "";
    const path = `aix/${conversationId}/${Date.now()}${suffix}_${Math.random().toString(36).slice(2, 7)}.${ext}`;

    // 20秒タイムアウト（Supabase storage はキャンセル不可なので Promise.race で制御）
    const uploadPromise = supabase.storage
      .from("property-images")
      .upload(path, file, { upsert: false });
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("画像のアップロードがタイムアウトしました（20秒）。通信状況を確認してください")), 20000)
    );
    const { error: uploadError } = await Promise.race([uploadPromise, timeoutPromise]);
    if (uploadError) throw new Error("画像のアップロードに失敗しました: " + uploadError.message);

    const { data } = supabase.storage.from("property-images").getPublicUrl(path);
    return data.publicUrl;
  };

  // ① UX: uploadImageRaw のキャッシュ付きラッパー。同じFileオブジェクトは一度だけアップロードし、
  // generate()→handleSend() の二重アップロード（待ち時間2倍）を防ぐ
  const uploadImageCached = async (file: File, idx?: number): Promise<string> => {
    const cached = uploadCacheRef.current.get(file);
    if (cached) return cached;
    const url = await uploadImageRaw(file, idx);
    uploadCacheRef.current.set(file, url);
    return url;
  };

  const generate = async (extraFlags?: Record<string, unknown>) => {
    if (loading) return;
    genAbortRef.current?.abort();
    const aborter = new AbortController();
    genAbortRef.current = aborter;
    const reqId = ++genReqIdRef.current;
    const isStale = () => reqId !== genReqIdRef.current;
    const CLIENT_BUDGET_MS = 75_000;
    const tid = setTimeout(
      () => aborter.abort(new DOMException("client budget", "TimeoutError")),
      CLIENT_BUDGET_MS,
    );
    try {
      setLoading(true);
      setGenPhase("uploading");
      setGenLabel("準備しています");
      setError("");
      // M1: 物件確認結果は毎回の生成で作り直す（パターン切替時に前回の物件名・状態を持ち越さない）
      lastCheckPropNamesRef.current = [];
      lastCheckPropStatusesRef.current = [];
      // M2: 見積書同封フラグ・費用メモも毎回リセット（前回生成の見積書情報を持ち越さない）
      lastEstimateSentRef.current = false;
      lastPropCostNotesRef.current = [];
      // 保証会社について: 送った物件×保証会社も毎回作り直す
      lastGuarantorPropsRef.current = [];
      lastGuarantorParallelRef.current = false;

      const body: Record<string, unknown> = {
        action: actionType,
        account: account ?? "sumora",
        conversation_id: conversationId,
        customer_name: customerName,
      };

      // 初期費用について: 御見積書の画像（会話で送った物は URL のまま・新しく貼った物はアップロード）をサーバで読み取って会話に合わせる
      if (actionType === "cost_breakdown") {
        if (cbImages.length === 0) throw new Error("御見積書の画像を貼り付けてください");
        setGenLabel("御見積書を読み取っています");
        body.estimate_image_urls = await Promise.all(cbImages.map((im, i) => im.url ? Promise.resolve(im.url) : uploadImageCached(im.file as File, i)));
        const ins = parseYen(cbInsuranceYen);
        if (ins) body.insurance_separate_yen = ins;
        body.conversation_match = true;
        setCbItems([]);
      }

      // 初期費用を説明: 入力値だけで文を作る（AI不使用・金額の創作なし）
      // 2026-09-19 竹内「会話を合わせるボタンをつける文もちゃんと会話合わせて生成されるように」:
      //   「会話を合わせる」の時はここで打ち切らず、材料を API に渡す（固定テンプレは今までどおりこの下で作る）
      if (actionType === "cost_explain" && extraFlags?.conversation_match) {
        body.cost_mode = costMechanism ? "mechanism" : costNoFee ? "no_fee" : "fee";
        body.account_key = account ?? null;
        if (!costMechanism && !costNoFee) {
          const feeY = parseYen(costFeeYen);
          const refundY = parseYen(costRefundYen);
          if (!feeY || !refundY) throw new Error(costExplainMissing({ noLandlordFee: false, landlordFeeYen: feeY, refundYen: refundY }) ?? "金額を入力してください");
          body.landlord_fee_yen = feeY;
          body.refund_yen = refundY;
          if (costFeeLabel) body.landlord_fee_label = costFeeLabel;
        }
        if (costNoFee) {
          const savingY = parseYen(costSavingYen);
          if (savingY) body.saving_yen = savingY;
        }
        // 以降は通常の API 呼び出しへ（早期 return しない）
      } else if (actionType === "cost_explain") {
        const input = {
          noLandlordFee: costNoFee,
          landlordFeeYen: costNoFee ? null : parseYen(costFeeYen),
          refundYen: costNoFee ? null : parseYen(costRefundYen),
        };
        // 2026-09-19 竹内: 「仕組みを説明」は金額の入力が要らない
        if (!costMechanism) {
          const missing = costExplainMissing(input);
          if (missing) throw new Error(missing);
        }
        // 最後のお客様の連投に「仲介手数料」があれば、その質問に合わせて答える
        //   （スタッフが先に一言返した後に押しても、答える相手はその連投）
        const msgs = recentMessages ?? [];
        let end = msgs.length - 1;
        while (end >= 0 && msgs[end].sender !== "customer") end--;
        let start = end;
        while (start > 0 && msgs[start - 1].sender === "customer") start--;
        const customerTurn = end >= 0 ? msgs.slice(start, end + 1).map((m) => m.text ?? "").join("\n") : "";
        if (costMechanism) {
          // 仕組みだけ（金額なし）。アカウントで文が変わる（スモラ＝2,980円一律／イエヤス・ギガ＝仲介手数料0円）
          const mech = buildCostMechanismMessage({
            customerName,
            account: account ?? null,
            askedBrokerFee: mentionsBrokerFee(customerTurn),
          });
          setAiDraft(mech);
          setPreview(useEmoji ? mech : stripEmoji(mech));
          setLoading(false);
          return;
        }
        const msg = buildCostExplainMessage({
          ...input,
          customerName,
          // 2026-09-19 竹内「スモラの場合は仲介手数料2,980円なので、スモラだけ2,980円と変えておく」
          account: account ?? null,
          askedBrokerFee: mentionsBrokerFee(customerTurn),
          landlordFeeLabel: costNoFee ? null : costFeeLabel || null,
          savingYen: parseYen(costSavingYen),
        });
        setAiDraft(msg);
        setPreview(useEmoji ? msg : stripEmoji(msg));
        setLoading(false);
        return;
      }

      // 電話をかける: 案内文はテンプレ（AI不使用）。お客様から電話の依頼があれば「お電話大丈夫です😊！！」から答える（スタッフの実送信）
      if (actionType === "phone_call") {
        // 2026-10-02 竹内さん「電話の AIX の文は会話に合わせる」: 聞かれた時間に答える・用件に触れる・要の文（ボタンからお電話）は残す（phone-call.buildCallText・LLM なし）
        const msg = buildCallText({
          customerTurn: latestCustomerTurnText(recentMessages ?? []),
          customerName: customerName ?? "",
          purpose: phonePurpose,
          staffAvailability: phoneAvailability,
          firstTalkToday: !staffTalkedToday((recentMessages ?? []) as Parameters<typeof staffTalkedToday>[0]),
        });
        setAiDraft(msg);
        setPreview(useEmoji ? msg : stripEmoji(msg));
        setLoading(false);
        return;
      }
      // 電話終了後: 電話でお話しした内容のメモからサーバで1通を作る（メモに無い数字は〇〇）
      if (actionType === "phone_followup") {
        const tapsOn = staffCaptureUiEnabled() && phoneTaps.length > 0;
        if (!phoneNotes.trim() && !tapsOn) throw new Error("電話でお話しした内容を入力してください");
        // 文の材料はメモの本文（タップはブレインの材料用・本文が空の時だけタップを渡す）
        body.call_notes = phoneNotes.trim() || composeCallReport(phoneTaps, "");
        // 2026-10-14（37af1885）: 電話で分かった事は文を作る前にブレインの材料（お客様のメモ）へ保存する（送らなくても残る）
        if (staffCaptureUiEnabled()) {
          const saveErr = await saveCallReport();
          if (saveErr) console.warn("[AixModal] 電話の結果の保存に失敗:", saveErr);
        }
        setGenLabel("電話の内容をまとめています");
      }
      // 保証会社について（2026-09-15 竹内・YUYA 事例）: 物件ごとの保証会社名・種類と並行審査トグルをサーバへ。
      //   conversation_match false = 固定テンプレ（LLM なし）／true = 会話を合わせる（ボタンの extraFlags で決まる）。
      //   種類が未選択なら会社名から既定の種類（resolveGuarantor）を入れて送る
      if (actionType === "guarantor_info") {
        const props = giFilled.map((c) => ({ name: c.name.trim(), company: c.company.trim(), type: c.type || resolveGuarantorForText(c.company, giCustomCompanies).type }));
        if (props.length === 0) throw new Error("物件名と保証会社名を1件以上入力してください");
        body.properties = props;
        body.parallel = giParallel;
        const giMatch = extraFlags?.conversation_match === true;
        body.conversation_match = giMatch;
        setGiPlan(null);
        setGenLabel(giMatch ? "会話に合わせて保証会社の案内を作っています" : "保証会社の案内を組み立てています");
      }

      if (actionType === "property_recommendation") {
        if (!imageFile) throw new Error("物件資料を選択してください");
        if (linkedCustomer) {
          // 紐付け済み: DBの条件をテキストで渡す（スクショ不要）
          body.customer_conditions = linkedCustomer.conditions;
          body.image_url = await uploadImageCached(imageFile);
        } else if (conditionImageFile) {
          // 条件スクショあり: 両方アップロード
          const [conditionUrl, propertyUrl] = await Promise.all([
            uploadImageCached(conditionImageFile, 0),
            uploadImageCached(imageFile, 1),
          ]);
          body.condition_image_url = conditionUrl;
          body.image_url = propertyUrl;
        } else {
          // 条件スクショなし: 物件資料のみで生成
          body.image_url = await uploadImageCached(imageFile);
        }
        // 2026-09-27: 売上サポから来た1件（物件オススメ）の行 ID。セットされた資料のまま送る時だけ渡す
        //   （サーバーが資料の入居時期を読み、「即入居」が資料と合わない時は注意を出す）
        if (initialPickupIds?.length === 1 && initialImageFile && imageFile === initialImageFile) body.pickup_ids = initialPickupIds;
        else if (toolPick && imageFile === toolPick.file) body.pickup_ids = [toolPick.id];
        // 新着フラグ
        if (isNewArrival) body.is_new_arrival = true;
        // ピックアップ種別（継続ピックアップの場合に追客向けプロンプトを使用）
        if (initialPickupType && initialPickupType !== "新着1件") body.pickup_type = initialPickupType;
        // 2026-09-17 竹内（現状伝えて・1件訴求）: 探した現状を材料として渡す（🌟より前に置く1文）
        if (isSituationMode) {
          body.situation_kind = situationKind;
          if (situationArea.trim()) body.situation_area = situationArea.trim().slice(0, 120);
          if (situationNote.trim()) body.situation_note = situationNote.trim().slice(0, 300);
        }
        // 自動抽出した退去予定日を注入（OCR誤読防止）
        if (propMoveOutDate) body.move_out_date = propMoveOutDate;
        // 見積書同封フラグ（シンプルモードも含む）
        if (recommendEstimateFile) body.has_estimate = true;
      } else if (actionType === "property_send") {
        if (sendImageFiles.length > 0) {
          const urls = await Promise.all(sendImageFiles.map((f, i) => uploadImageCached(f, i)));
          body.image_urls = urls;
        }
        // 2026-09-24 竹内「改善する」: 売上サポから来た物件の行 ID（サーバーが間取り・家賃だけ読む）。
        //   画像がセットされた時のまま（同じ File・同じ並び）の時だけ渡す＝外した・足した時は渡さない
        if (initialPickupIds && initialSendImages && initialPickupIds.length === initialSendImages.length
          && sendImageFiles.length === initialSendImages.length && sendImageFiles.every((f, i) => f === initialSendImages[i])) {
          body.pickup_ids = initialPickupIds;
        } else if ((process.env.NEXT_PUBLIC_PICKUP_IDS_PER_IMAGE ?? "").trim().toLowerCase() !== "off" && (initialPickupIds?.length || addedPickups.length) && sendImageFiles.length > 0) {
          // 2026-10-15 竹内さん「入れれるようにする」（束に共通の事実）: 画像を外した・並べ替えた・足した時も、セットした画像の行 ID は1枚ずつ持ち回す
          //   （同じ File の同一性で結ぶ・足した画像は null）。全部の画像に行が付く時（外した・並べ替えた）は今まで通り pickup_ids で渡す。
          //   戻す: NEXT_PUBLIC_PICKUP_IDS_PER_IMAGE=off（旧＝セットしたまま送る時だけ）
          // 2026-10-18: 売上サポの物件一覧から足した画像の行 ID も同じ File の同一性で結ぶ
          const hN = Math.min(initialPickupIds?.length ?? 0, initialSendImages?.length ?? 0);
          const hIds = (initialPickupIds ?? []).slice(0, hN);
          const hFiles = (initialSendImages ?? []).slice(0, hN);
          const byImage = pickupIdsForSentFiles({ handoffIds: [...hIds, ...addedPickups.map((x) => x.id)], handoffFiles: [...hFiles, ...addedPickups.map((x) => x.file)], sentFiles: sendImageFiles });
          if (byImage.length && byImage.every((v) => v != null)) body.pickup_ids = byImage;
          else if (byImage.some((v) => v != null)) body.pickup_ids_by_image = byImage;
        }
        if (vacatingNote.trim()) body.vacating_note = vacatingNote.trim();
        body.send_mode = sendMode;
        body.include_viewing_invite = includeCalendar;
        if (sendMode === "new_arrival" && newArrivalApply) body.new_arrival_apply = true;
        if (includeCalendar) {
          const finalCalendarInfo = calendarDays
            .map((d, i) => {
              if (d.fullyBooked) return "";
              const slot = editableCalendarSlots[i] || d.slots[0] || "";
              return slot ? `${d.label} ${slot}` : "";
            })
            .filter(Boolean)
            .join("\n");
          if (finalCalendarInfo) body.calendar_info = finalCalendarInfo;
        }
        if (customerConditions) body.customer_conditions = customerConditions;
        if (recentMessages && recentMessages.length > 0) body.recent_messages = recentMessages;
        if (customerSummary) body.customer_summary = customerSummary;
        if (sendKeyword.trim()) body.keyword = sendKeyword.trim();
        if (lastMessageAt) body.last_message_at = lastMessageAt;
        if (sendExpandedConds.size > 0) body.expanded_conditions = Array.from(sendExpandedConds);
        // 2026-09-15 竹内（カイナ事例）: 「💬 会話を合わせる」= 会話の糸口（約束・経緯・お客様が気にしていること）から1〜2文を足した文を生成
        if (extraFlags?.conversation_match === true) body.conversation_match = true;
      } else if (actionType === "application_push") {
        if (appSubMode === "format") {
          const parts = [APP_FORMAT_SECTIONS.applicant];
          if (appFormatLivingType === "shared") parts.push(APP_FORMAT_SECTIONS.roommate);
          parts.push(appFormatGuarantorType === "emergency" ? APP_FORMAT_SECTIONS.emergency : APP_FORMAT_SECTIONS.guarantor);
          const text = parts.join("\n\n");
          setAiDraft(text);
          setPreview(text);
          setLoading(false);
          return;
        } else if (appSubMode === "confirm") {
          body.app_sub_mode = "confirm";
          if (appPropertyName.trim()) body.property_name = appPropertyName.trim();
          // 号室が決まっていない時: 候補の号室を渡すと「どのお部屋で審査をかけるか」を聞く形になる（カイナ事例）
          if (appRoomChoices.trim()) body.room_choices = appRoomChoices.trim();
          if (recentMessages && recentMessages.length > 0) body.recent_messages = recentMessages;
          if (customerSummary) body.customer_summary = customerSummary;
          body.conversation_match = true;
        } else if (appSubMode === "docs_request") {
          body.app_sub_mode = "docs_request";
          if (recentMessages && recentMessages.length > 0) body.recent_messages = recentMessages;
          if (customerSummary) body.customer_summary = customerSummary;
        } else {
          if (!appPushType) throw new Error("申込パターンを選択してください");
          body.vacancy_status = appPushType === "scheduled" ? "scheduled" : "vacant";
          body.app_push_type = appPushType;
          if (appAppealPoints.length > 0) body.appeal_points = appAppealPoints;
          if (appMoveOutDate.trim()) body.move_out_date = appMoveOutDate.trim();
          if (appPropertyName.trim()) body.property_name = appPropertyName.trim();
          // 直近スタッフメッセージから見積書送信済みを自動検出
          const staffMsgs = (recentMessages || []).filter(m => m.sender === "staff").slice(-15);
          const hasEstimate = staffMsgs.some(m => /見積|御見積|初期費用/.test(m.text));
          body.has_estimate = hasEstimate;
          if (recentMessages && recentMessages.length > 0) body.recent_messages = recentMessages;
          if (customerSummary) body.customer_summary = customerSummary;
          // カレンダー情報（hold_view: 空室の場合に具体的な内覧時間をAIに渡す）
          // 𝒮 さん事例: こちらから日にちを出す時は1日1つ（材料の段階で落とす）
          if (appPushType === "hold_view" && calendarInfo) body.calendar_info = limitSlotsPerDay(calendarInfo);
        }
      } else if (actionType === "followup_revive") {
        if (followupSubMode === "apply_supplement" || followupSubMode === "search_continue") {
          body.follow_sub_mode = followupSubMode;
          if (followupPropertyName.trim()) body.property_name = followupPropertyName.trim();
        }
        if (recentMessages && recentMessages.length > 0) body.recent_messages = recentMessages;
        if (customerSummary) body.customer_summary = customerSummary;
        if (extraInput.trim()) body.extra_input = extraInput.trim();
      } else if (actionType === "property_check_result" && checkPattern === "interior_photo") {
        // 2026-10-07 5巡目（竹内さん「物件名にする」）: どの物件の室内写真かを必ず残す（物件ごとの台帳・ブレインの「手元の室内イメージ」の判定が読む）
        if ((interiorPhotoUrl.trim() || interiorPhotoFile) && isPlaceholderPropertyName(interiorPropertyName)) throw new Error(missingPropertyNameMessage([0], 1));
        // 室内写真確認: AIなしでプレビュー直接生成
        // 2026-10-18 竹内さんの答え②: 現地で撮影した写真・動画（手元の写真ではなく撮りに行った物）は言い方を替える
        //   URL の時も先頭の「（室内イメージ）」は残す（挨拶の付け方・資料の判定・手元の室内イメージの判定がこの印を読む）
        const onsiteWord = interiorOnsite === "動画" ? "室内動画" : interiorOnsite === "両方" ? "室内の写真と動画" : "室内写真";
        if (interiorPhotoUrl.trim()) {
          // 2026-09-17 竹内（Hina 事例）「物件名をいれれるようにする。そうしたら物件名と（室内イメージ）が送られるようにする」:
          //   URL だけだとどの物件の室内写真か分からない（会話に複数の物件が並ぶ）。入れた時だけ先頭に足す
          const msg = `${interiorPropertyName.trim() ? `${interiorPropertyName.trim()}\n` : ""}（室内イメージ）${interiorOnsite ? `（現地で撮影した${onsiteWord}）` : ""}\n${interiorPhotoUrl.trim()}`;
          // 物件名を入れた時は「この物件の室内写真を送った」を送信時の記録に残す（ブレインが読む確定事実。既存の available と同じ ref）
          if (interiorPropertyName.trim()) {
            lastCheckPropNamesRef.current = [interiorPropertyName.trim()];
            lastCheckPropStatusesRef.current = ["interior_photo"];
          }
          setAiDraft(msg);
          setPreview(useEmoji ? msg : stripEmoji(msg));
          setLoading(false);
          return;
        }
        if (interiorPhotoFile) {
          const name = interiorPropertyName.trim();
          const msg = interiorOnsite
            ? `こちら${name ? `${name}の` : ""}現地で撮影させて頂きました${onsiteWord}となります😌！！`
            : name
            ? `こちら${name}の室内写真となります😌！！`
            : "こちら室内写真となります😌！！";
          if (name) {
            lastCheckPropNamesRef.current = [name];
            lastCheckPropStatusesRef.current = ["interior_photo"];
          }
          setAiDraft(msg);
          setPreview(useEmoji ? msg : stripEmoji(msg));
          setLoading(false);
          return;
        }
        throw new Error("URLまたは写真を入力してください");
      } else if (actionType === "property_check_result") {
        if (!checkPattern) throw new Error("確認結果を選択してください");
        body.check_pattern = checkPattern;
        if (checkPattern === "mgmt_initial_cost" && !mgmtCostType) throw new Error("パターンを選択してください");
        if (checkPattern === "mgmt_initial_cost" && mgmtCostType) body.mgmt_cost_type = mgmtCostType;
        if (checkPattern === "mgmt_parking") {
          if (!mgmtParkingAvailability) throw new Error("駐車場の有無を選択してください");
          body.parking_availability = mgmtParkingAvailability;
          if (mgmtParkingFee.trim()) body.parking_fee = mgmtParkingFee.trim();
          if (mgmtParkingVacancy) body.parking_vacancy = mgmtParkingVacancy;
        }
        if (checkPattern === "mgmt_pet") {
          if (!mgmtPetPolicy) throw new Error("ペット飼育の可否を選択してください");
          body.pet_policy = mgmtPetPolicy;
          if (mgmtPetCondition.trim()) body.pet_condition = mgmtPetCondition.trim();
        }
        if (isMgmtCheck && checkPattern !== "mgmt_guarantor" && checkPattern !== "mgmt_move_in" && checkPattern !== "mgmt_proxy" && checkPattern !== "mgmt_two_person" && checkPattern !== "mgmt_occupant" && checkPattern !== "mgmt_room_hold" && checkPattern !== "mgmt_floor_color" && checkPattern !== "mgmt_lifeline" && checkPattern !== "mgmt_application_status" && mgmtGuidanceType) {
          body.guidance_type = mgmtGuidanceType;
        }
        if (checkPattern === "mgmt_availability") {
          if (!mgmtAvailabilityStatus) throw new Error("募集状況を選択してください");
          body.mgmt_availability_status = mgmtAvailabilityStatus;
        }
        if (checkPattern === "other_room_check") {
          if (!otherRoomStatus) throw new Error("別の部屋の有無を選択してください");
          body.other_room_status = otherRoomStatus;
          if (otherRoomPropertyName.trim()) body.property_name = otherRoomPropertyName.trim();
        }
        if (checkPattern === "nearby_parking") {
          if (!nearbyParkingVacancy) throw new Error("空き状況を選択してください");
          body.nearby_parking_vacancy = nearbyParkingVacancy;
          if (nearbyParkingName.trim()) body.nearby_parking_name = nearbyParkingName.trim();
          if (nearbyParkingDistance.trim()) body.nearby_parking_distance = nearbyParkingDistance.trim();
          if (nearbyParkingFee.trim()) body.nearby_parking_fee = nearbyParkingFee.trim();
        }
        if (checkPattern === "mgmt_move_in") {
          if (!moveInPropName.trim()) throw new Error("物件名を入力してください");
          if (!moveInVacateDate.trim()) throw new Error("退去予定日を入力してください");
          if (!moveInMonth.trim()) throw new Error("入居可能月を入力してください");
          if (!moveInPeriod) throw new Error("上旬・中旬・下旬を選択してください");
          if (!moveInGuidanceTypeRef.current) throw new Error("申込誘導または内覧誘導を選択してください");
          body.move_in_prop_name = moveInPropName.trim();
          if (moveInRoomNo.trim()) body.move_in_room_no = moveInRoomNo.trim();
          body.move_in_vacate_date = moveInVacateDate.trim();
          body.move_in_month = moveInMonth.trim();
          body.move_in_period = moveInPeriod;
          body.move_in_guidance_type = moveInGuidanceTypeRef.current;
        }
        // 2026-10-18 竹内さん 10/16: 二人入居（管理会社に確認した→二人入居について）。代理契約と同じ形（物件名＋可否・会話を合わせる）
        if (checkPattern === "mgmt_two_person") {
          if (!proxyResult) throw new Error("二人入居が可能か不可かを選択してください");
          body.two_person_result = proxyResult;
          if (mgmtGuarantorPropertyName.trim()) body.property_name = mgmtGuarantorPropertyName.trim();
          body.conversation_match = true;
        }
        // 2026-10-23 入居者の条件について（お子様の入居・年齢）。二人入居と同じ形（物件名＋可否・条件ありは条件の字のまま・会話を合わせる）
        if (checkPattern === "mgmt_occupant") {
          if (!occupantPolicy) throw new Error("お子様のご入居が 可能／不可／条件あり のどれかを選択してください");
          if (occupantPolicy === "条件あり" && !occupantCondition.trim()) throw new Error("条件ありの時は条件（例：中学生以上のお子様）を入力してください");
          body.occupant_policy = occupantPolicy;
          if (occupantCondition.trim()) body.occupant_condition = occupantCondition.trim();
          if (mgmtGuarantorPropertyName.trim()) body.property_name = mgmtGuarantorPropertyName.trim();
          body.conversation_match = true;
        }
        // 2026-10-28 竹内さん #7・#27: お部屋止めについて・床の色について（物件名＋スタッフの入力・会話を合わせる）
        if (checkPattern === "mgmt_room_hold") {
          if (!roomHoldResult) throw new Error("お部屋止めが 申込可能／申込不可 のどちらかを選択してください");
          body.room_hold_result = roomHoldResult;
          if (roomHoldReason.trim()) body.room_hold_reason = roomHoldReason.trim();
          if (mgmtGuarantorPropertyName.trim()) body.property_name = mgmtGuarantorPropertyName.trim();
          body.conversation_match = true;
        }
        if (checkPattern === "mgmt_floor_color") {
          if (!floorColor.trim()) throw new Error("床の色（例：グレー）を入力してください");
          body.floor_color = floorColor.trim();
          if (floorColorNote.trim()) body.floor_color_note = floorColorNote.trim();
          if (mgmtGuarantorPropertyName.trim()) body.property_name = mgmtGuarantorPropertyName.trim();
          body.conversation_match = true;
        }
        // 2026-10-18 竹内さん 10/18: ライフライン（管理会社に確認した→ライフラインについて）。連絡先はスタッフの入力のまま本文の後ろに付く
        if (checkPattern === "mgmt_lifeline") {
          if (!lifelineDesignation) throw new Error("ライフラインの指定なし／指定ありを選択してください");
          if (lifelineDesignation === "指定あり" && !lifelineContacts.trim()) throw new Error("指定ありの時は連絡先（会社名・電話番号）を入力してください");
          body.lifeline_designation = lifelineDesignation;
          if (lifelineContacts.trim()) body.lifeline_contacts = lifelineContacts.trim();
          if (mgmtGuarantorPropertyName.trim()) body.property_name = mgmtGuarantorPropertyName.trim();
        }
        // 2026-10-20 竹内さんの新しいピッカー
        if (checkPattern === "mgmt_parking" && parkingKind === "bike") body.parking_kind = "bike";
        if (checkPattern === "mgmt_screening" && screeningOutlook) body.screening_outlook = screeningOutlook;
        if (checkPattern === "mgmt_screening" && screeningTopic) body.screening_topic = screeningTopic;
        if (checkPattern === "mgmt_screening" && screeningTopic === "result") {
          if (!screeningResult) throw new Error("審査の結果（通過／否決／審査中）を選択してください");
          body.screening_result = screeningResult;
        }
        if (checkPattern === "mgmt_application_status") {
          if (!appStatusHas) throw new Error("ほかの方の申込あり／なしを選択してください");
          body.app_status_has = appStatusHas;
          if (appStatusHas === "あり") {
            body.app_status_ahead = appStatusAhead;
            if (appStatusFirst) body.app_status_first = appStatusFirst;
            body.app_status_no_second = appStatusNoSecond;
          }
          if (mgmtGuarantorPropertyName.trim()) body.property_name = mgmtGuarantorPropertyName.trim();
        }
        if (checkPattern === "mgmt_contract_terms" && contractTermsItems.length) body.contract_terms_items = contractTermsItems;
        if (checkPattern === "mgmt_surroundings") {
          if (surroundingsItems.length) body.surroundings_items = surroundingsItems;
          body.surroundings_source = surroundingsSource;
        }
        if (checkPattern === "mgmt_rent_negotiation") {
          if (!rentNegotiationResult) throw new Error("家賃の交渉の結果（下がった／下がらなかった）を選択してください");
          body.rent_negotiation_result = rentNegotiationResult;
          if (rentAfter.trim()) body.rent_after = rentAfter.trim();
        }
        // 2026-12-08 作業員L2: 物件について→設備について（事実はスタッフの選択だけ・文は aix/action の決まった文）
        if (checkPattern === "sent_equipment") {
          const eqErr = sentEquipmentInputError({ equipment: equipmentName, items: equipmentItemList });
          if (eqErr) throw new Error(eqErr);
          body.equipment_name = equipmentName.trim();
          body.equipment_items = JSON.stringify(equipmentItemList);
          // 物件確認した の記録（物件名・募集状況）は付けない（設備の答えは picker_choices に残す・前の確認の物件名を持ち越さない）
          lastCheckPropNamesRef.current = []; lastCheckPropStatusesRef.current = [];
        }
        // 2026-12-10 竹内さんの指示（AI 提案 1cff5e4f）: 物件について から送る確認は「管理会社」と言わない形（サーバーの check_via=about）
        if (checkVia === "about" && ABOUT_VIA_PATTERNS.has(checkPattern ?? "")) body.check_via = "about";
        if (checkPattern === "about_move_in") {
          const amErr = aboutMoveInInputError(aboutMoveInInput);
          if (amErr) throw new Error(amErr);
          body.about_move_in_prop_name = aboutMoveInInput.propertyName.trim();
          if (aboutMoveInInput.roomNo?.trim()) body.about_move_in_room_no = aboutMoveInInput.roomNo.trim();
          body.about_move_in_status = aboutMoveInInput.status;
          if (aboutMoveInInput.vacateDate?.trim()) body.about_move_in_vacate_date = aboutMoveInInput.vacateDate.trim();
          body.about_move_in_timing = aboutMoveInInput.moveInTiming.trim();
          if (mgmtGuidanceType) body.about_move_in_guidance = mgmtGuidanceType;
          body.property_name = aboutMoveInInput.propertyName.trim();
        }
        if (checkPattern === "room_vacancies") {
          if (!vacancyRows.trim()) throw new Error("募集中のお部屋（1行に1部屋）を入力してください");
          body.vacancy_rows = vacancyRows.trim();
          if (mgmtGuarantorPropertyName.trim()) body.property_name = mgmtGuarantorPropertyName.trim();
        }
        if (checkPattern === "mgmt_proxy") {
          if (!proxyResult) throw new Error("代理契約が可能か不可かを選択してください");
          body.proxy_result = proxyResult;
          if (mgmtGuarantorPropertyName.trim()) body.property_name = mgmtGuarantorPropertyName.trim();
          // 生成は必ず会話を合わせる（お客様の依頼の言い方に合わせた1通）
          body.conversation_match = true;
        }
        if (isMgmtCheck && checkPattern !== "mgmt_initial_cost" && checkPattern !== "mgmt_guarantor" && checkPattern !== "mgmt_parking" && checkPattern !== "mgmt_pet" && checkPattern !== "mgmt_availability" && checkPattern !== "nearby_parking" && checkPattern !== "mgmt_move_in" && checkPattern !== "mgmt_proxy" && checkPattern !== "mgmt_two_person" && checkPattern !== "mgmt_lifeline" && checkPattern !== "mgmt_screening" && checkPattern !== "mgmt_application_status" && checkPattern !== "mgmt_rent_negotiation" && checkPattern !== "room_vacancies" && checkPattern !== "sent_equipment" && checkPattern !== "about_move_in" && !inputText.trim()) throw new Error("管理会社に確認した内容を入力してください");
        if (checkPattern === "move_in_date") {
          if (!moveInImageFile) throw new Error("物件資料を選択してください");
          body.image_url = await uploadImageCached(moveInImageFile);
        } else if (checkPattern === "alternative") {
          if (!checkFloorPlan) { setFloorPlanTouched(true); throw new Error("代替お部屋の間取りを選択してください"); }
          if (checkEndedFloor !== null) body.ended_floor = checkEndedFloor;
          if (checkEndedUnit.trim()) body.ended_unit = checkEndedUnit.trim();
          body.floor_plan_match = checkFloorPlan;
          if (CHECK_ALT_ASSIST_ON) {
            if (checkAltUnit.trim()) body.alt_unit = checkAltUnit.trim();
            if (checkOnlyOneRoom) body.only_one_room = true;
          }
        }
        if (checkPattern === "available") {
          // 全件数（1件含む）: 物件カードから画像・名前を取得
          // 2026-09-15 竹内（みく事例）: 確認できた物件数は物件情報に入れた欄の数（effectiveCheckCount）。空の欄は送らない
          const cpc = effectiveCheckCount;
          if (cpc !== checkPropertyCount) setCheckPropertyCount(cpc);
          body.property_count = cpc;
          if (sentPropertyCount !== null) body.sent_property_count = sentPropertyCount;
          if (checkStaffNote.trim()) body.staff_note = checkStaffNote.trim();
          body.prop_statuses = checkPropStatuses.slice(0, cpc);
          body.prop_facilities = propFacilities.slice(0, cpc).map(f => ({
            parkingAvail: f.parkingAvail,
            parkingFee: f.parkingFee || null,
            parkingVacancy: f.parkingVacancy,
            bikeParking: f.bikeParking,
            bikeParkingFee: f.bikeParkingFee || null,
            bikeParkingNote: f.bikeParkingNote || null,
            petPolicy: f.petPolicy,
            petCondition: f.petCondition || null,
            internet: f.internet,
            internetDetail: f.internetDetail || null,
            // 2026-09-17 竹内（YUYA 事例）: 保証会社は名前＋種類で渡す（サーバが御見積書の直後に説明文を足す）
            guarantorName: f.guarantorName.trim() || null,
            guarantorType: f.guarantorType,
          }));
          const extractedProps = await extractPropInfoFromImages(cpc);
          // 2026-10-07 5巡目（竹内さん「物件名にする」）: 読み取りに失敗した「物件①」・空のままでは送らない（property-name-required）
          {
            const miss = missingPropertyNameIndexes(extractedProps.map(p => p.name), cpc);
            if (miss.length) {
              // 読み取れた名前は欄に残す（スタッフは足りない欄だけ入れる）
              setCheckPropNames((prev) => prev.map((v, i) => (i < cpc && !v.trim() && !isPlaceholderPropertyName(extractedProps[i]?.name) ? extractedProps[i].name : v)));
              throw new Error(missingPropertyNameMessage(miss, cpc));
            }
          }
          body.property_names = extractedProps.map(p => p.name);
          body.property_vacancy_dates = extractedProps.map(p => p.vacancyDate);
          // M1: 物件名×状態を onAfterSend 経由で aix_usage_logs に永続化（brain の確定事実ソース）
          lastCheckPropNamesRef.current = extractedProps.map(p => p.name);
          lastCheckPropStatusesRef.current = checkPropStatuses.slice(0, cpc);
          const allImageUrls: string[] = [];
          for (let pi = 0; pi < cpc; pi++) {
            if (checkPropImages[pi].length > 0) {
              const urls = await Promise.all(checkPropImages[pi].map((f, j) => uploadImageCached(f, j)));
              allImageUrls.push(...urls);
            }
          }
          if (allImageUrls.length > 0) { body.image_urls = allImageUrls; body.image_url = allImageUrls[0]; }
          // M2: 物件indexと対応させて渡す（見積書なしの物件は null）。
          // 旧実装は非nullのみpushしていたため「物件②だけ見積書あり」のとき
          // サーバ側の propNames[pi] とズレて物件①の名前で費用テキストが作られていた。
          const estimateUrls: (string | null)[] = [];
          for (let pi = 0; pi < cpc; pi++) {
            const ef = checkPropEstimates[pi];
            estimateUrls.push(ef ? await uploadImageCached(ef) : null);
          }
          if (estimateUrls.some(u => u)) body.estimate_image_urls = estimateUrls;
          // 2026-10-13 竹内さん（くれあ）: 見積書の同封は物件ごとのセット（資料・見積書 → 費用の文）で送る。費用の文は【見積書送る】と同じ読み取りで作る（サーバ）。
          //   資料の1枚目は見積書に家賃等が無い時の補い（【見積書送る】の property_image_url と同じ）
          if (shouldUseEstimateBundle({ on: CHECK_ESTIMATE_BUNDLE_ON, pattern: checkPattern, estimateCount: estimateUrls.filter(Boolean).length })) {
            body.estimate_bundle = true;
            const firstDocUrls: (string | null)[] = [];
            for (let pi = 0; pi < cpc; pi++) {
              const f0 = checkPropImages[pi]?.[0];
              firstDocUrls.push(f0 && estimateUrls[pi] ? await uploadImageCached(f0, 0) : null);
            }
            body.estimate_prop_image_urls = firstDocUrls;
          }
        } else if (checkPattern === "exclusive") {
          // 専任物件: 固定文送信（AI不要）。画像はOCR内部用のみでお客さんには送らない
          if (!exclusivePropName.trim()) throw new Error("物件名を入力してください");
          body.exclusive_prop_name = exclusivePropName.trim();
          body.exclusive_room_no = exclusiveRoomNo.trim();
        } else if (checkPattern === "mgmt_guarantor") {
          // 画像がある場合はアップロード（任意）
          if (mgmtDocImage) {
            const docUrl = await uploadImageCached(mgmtDocImage, 0);
            body.image_url = docUrl;
          }
          // テキストフィールドの値を渡す
          if (mgmtGuarantorPropertyName.trim()) body.property_name = mgmtGuarantorPropertyName.trim();
          if (mgmtGuarantorCompanyName.trim()) body.guarantor_company_name = mgmtGuarantorCompanyName.trim();
          if (mgmtGuarantorType) body.guarantor_type = mgmtGuarantorType;
          // 誘導方向（任意）
          if (mgmtGuarantorPushType) body.guarantor_push_type = mgmtGuarantorPushType;
        } else if (checkPattern === "unavailable") {
          // 物件なかった: 物件名のみ渡す（AI不要・固定テンプレ）
          if (checkUnavailablePropName.trim()) body.property_name = checkUnavailablePropName.trim();
          // M1: 募集終了物件を確定事実として永続化（brain の「再確認宣言禁止」判定ソース）
          if (checkUnavailablePropName.trim()) {
            lastCheckPropNamesRef.current = [checkUnavailablePropName.trim()];
            lastCheckPropStatusesRef.current = ["unavailable"];
          }
          // 送られた物件数（任意）: 指定時は「全件募集終了」固定文になる
          if (sentPropertyCount !== null) body.sent_property_count = sentPropertyCount;
        } else {
          if (checkEstimateFile) body.estimate_image_url = await uploadImageCached(checkEstimateFile);
          if (checkImageFiles.length > 0) {
            const urls = await Promise.all(checkImageFiles.map((f, i) => uploadImageCached(f, i)));
            body.image_urls = urls;
            body.image_url = urls[0];
          }
          // 管理会社確認パターン: 物件資料を任意添付
          if (isMgmtCheck && mgmtDocImage) {
            const docUrl = await uploadImageCached(mgmtDocImage, 0);
            (body as Record<string, unknown>).doc_image_url = docUrl;
          }
        }
        if (checkPattern === "available") body.show_viewing_invite = showCheckCalendar;
        if (checkPattern === "available") body.check_application_invite = checkApplicationInvite;
        // 2026-09-16 カイナ事例: 内覧の流れを続ける（スタッフの入力が正）・物件ごとの部屋数（資料の枚数から推定しない）
        if (checkPattern === "available") { body.viewing_continuation = checkViewingContinue; body.prop_room_counts = checkPropRoomCounts.slice(0, effectiveCheckCount); }
        // 𝒮 さん事例: こちらから日にちを出す時は1日1つ（材料の段階で落とす）
        if (checkPattern === "available" && showCheckCalendar && checkCalendarInfo) body.calendar_info = limitSlotsPerDay(checkCalendarInfo);
        if (checkPattern === "available") body.all_properties_available = checkAllAvailable;
        if (checkPattern === "available" && checkRecommendProp !== null) body.recommend_prop_index = checkRecommendProp;
        // 物件ごとのセットで送る時は、まとめた見積書テキスト（旧）は作らない（費用の文は物件ごとに estimate_texts で返る）
        if (checkPattern === "available" && checkIncludeEstimateText && !body.estimate_bundle) body.include_estimate_text = true;
        if (recentMessages && recentMessages.length > 0) body.recent_messages = recentMessages;
        if (customerSummary) body.customer_summary = customerSummary;
      } else if (actionType === "estimate_sheet" && estimateMultiMode) {
        // ⑥ 送信直前のみ詰める（固定長3スロット → 実ファイルのみ抽出）
        const multiFiles = estimateMultiFiles.filter((f): f is File => !!f);
        if (multiFiles.length === 0) throw new Error("見積書を1枚以上選択してください");
        const urls = await Promise.all(multiFiles.map((f, i) => uploadImageCached(f, i)));
        body.image_urls = urls;
        body.multi_estimate = true;
        if (estPerProp) body.estimate_per_property = true;
      } else if (actionType === "zenryoku_support") {
        if (!zenryokuArea.trim()) throw new Error("探しているエリアを入力してください");
        body.zenryoku_area = zenryokuArea.trim();
        if (zenryokuMemo.trim()) body.zenryoku_memo = zenryokuMemo.trim();
        if (zenryokuImages.length === 1) {
          body.image_url = await uploadImageCached(zenryokuImages[0]);
        } else if (zenryokuImages.length > 1) {
          body.image_urls = await Promise.all(zenryokuImages.map((f, i) => uploadImageCached(f, i)));
        }
        if (recentMessages && recentMessages.length > 0) body.recent_messages = recentMessages;
      } else if (config.requiresImage && imageFile) {
        body.image_url = await uploadImageCached(imageFile);
        // estimate_sheet: 物件資料が選択されていればOCRコンテンツに追加（物件名・家賃・共益費を補完）
        if (actionType === "estimate_sheet" && estimatePropertyFile) {
          body.property_image_url = await uploadImageCached(estimatePropertyFile);
        }
      }
      // 2026-09-18 竹内: 見積書送る「🎁 キャンペーン」に入れた内容を2通目（カバーレター）に入れる。
      //   分岐の外に置く（単一モード・複数件モードのどちらでも通る）
      if (actionType === "estimate_sheet" && estimateCampaign.trim()) {
        body.estimate_campaign = estimateCampaign.trim().slice(0, 300);
      }

      // 内覧へ！内覧日指定ありモード → テンプレで即生成（AI不要）
      // ただし「会話を合わせる」(conversation_match: true)のときはAI生成を優先するためスキップ
      // 2026-09-15 竹内（隼斗事例）: スタッフの実送信の形「かしこまりました！！／9/18お部屋ご案内させて頂きます！！／9/18(金) 10:30〜11:30 17:00〜18:30／
      //   ご案内可能です😊！！／〇〇さんご都合よろしいお時間御座いますでしょうか！！」。曜日は日本時間の暦で決める
      const specificDates = viewingSpecificMode ? parseSpecificDates(viewingSpecificDate).map((x, i) => {
        const day = viewingCalendarDays.find((d) => calendarDayIs(d.label, x.m, x.d));
        // 1日だけなら時間の欄、複数日なら2日目以降はその日の空き枠（複数日を並べる時は1日1つ＝実送信の型）
        const times = i === 0 ? viewingSpecificTimes.trim() : (day && !day.fullyBooked ? pickDaySlots(day.slots, false).join(" ") : "");
        return { md: `${x.m}/${x.d}`, label: `${x.m}/${x.d}(${weekdayForMonthDay(x.m, x.d) ?? ""})`.replace("()", ""), times };
      }) : [];
      // 2026-10-05 竹内（ゆいと事例）: 日程の欄が空の時に「日程を入力してください」で止めていた（下の内覧可能日時にチェック済みの日があっても）
      //   → 日程の欄が空なら通常の形（チェックした日＝「直近ですと」・無ければ日程なしで伺う文）に回す
      if (actionType === "viewing_invite" && viewingSpecificMode && !extraFlags?.conversation_match && specificDates.length > 0) {
        const msg = buildViewingSpecificMessage({ dates: specificDates, customerName, propertyName: viewingPropertyName });
        setAiDraft(msg);
        setPreview(useEmoji ? msg : stripEmoji(msg));
        setLoading(false);
        return;
      }

      // 内覧へ！退去予定物件モード → テンプレで即生成（AI不要）
      // 2026-09-19 竹内「AIXの内覧調整のところ会話を合わせるボタンつくる。複雑な場合に対応するために」:
      //   「会話を合わせる」の時はここで打ち切らず、材料（物件名・退去予定日・解禁日以降の候補）を API に渡す。
      //   旧: conversation_match を見ずに固定テンプレを返していたので、ボタンを押しても同じ文しか出なかった。
      //   実データ（365日・退去予定×内覧案内 21通）でも固定テンプレの型（「◯◯現在募集中となります！！」）は 1通だけで、
      //   残りは場面ごとに形が違う（内覧の依頼→かしこまりました／質問への回答→はい／見積書と一緒／申込を勧める）。
      if (actionType === "viewing_invite" && viewingIsVacancy && !extraFlags?.conversation_match) {
        if (!viewingVacancyName.trim()) throw new Error("物件名を入力してください");
        if (!viewingVacancyMoveOut.trim()) throw new Error("退去予定日を入力してください");

        // 2026-09-19 竹内（a🤫 事例）: 退去日の読み取りは vacating-notice の1つの関数に寄せた
        //   （旧: ここだけ「月日＋1日」を自前で計算していて「9月30日」→「9月31日」や「9月末」を読めなかった）
        const moveOutText = viewingVacancyMoveOut.trim();
        const viewingFromText = viewableFromVacancyDate(moveOutText) ?? "";
        const viewingFromYmd = viewableFromYmd(moveOutText);

        // カレンダースロット取得（退去翌日より前の日付は除外＝画面でも選べないが、出口でも落とす）
        const selectedSlots = viewingCalendarDays
          .map((d, i) => {
            const isEnabled = d.fullyBooked ? viewingSlotOverride[i] : viewingSlotEnabled[i];
            if (!isEnabled) return "";
            const start = viewingSlotStarts[i] || "";
            const end = viewingSlotEnds[i] || "";
            if (!start) return "";
            if (isBeforeViewable(d.ymd, viewingFromYmd)) return "";
            return `${d.label} ${start}${end ? "〜" + end : ""}`;
          })
          .filter(Boolean);

        const fromPhrase = viewingFromText ? `${viewingFromText}以降` : "退去後";
        let msg: string;
        if (selectedSlots.length > 0) {
          msg = `${viewingVacancyName.trim()}現在募集中となります！！\n${moveOutText}退去予定のお部屋で${fromPhrase}でお部屋ご案内可能です！！\n\n直近ですと\n${selectedSlots.join("\n")}\nご案内出来ます！！\n\n${customerName}さんご都合如何でしょうか！！`;
        } else {
          msg = `${viewingVacancyName.trim()}現在募集中となります！！\n${moveOutText}退去予定のお部屋で${fromPhrase}でお部屋ご案内可能です！！\n${customerName}さん${fromPhrase}のご都合よろしいお日にちにご案内させて頂きます😊！！`;
        }

        setAiDraft(msg);
        setPreview(useEmoji ? msg : stripEmoji(msg));
        setLoading(false);
        return;
      }

      if (actionType === "meeting_place") {
        if (!meetingDate.trim()) throw new Error("日程を入力してください");
        if (!meetingPropertyName.trim()) throw new Error("物件名を入力してください（画像読み込みまたは手動入力）");
        // 2026-10-01 竹内（YUMA「天満3丁目」）: 住所は番地まで。番地が無い住所では文を作らない（空＝住所なしは今のまま）
        const meetingAddrProblem = meetingAddressProblem(meetingPropertyAddress);
        if (meetingAddrProblem) throw new Error(`住所の${meetingAddrProblem}`);
        const hasTime = !!meetingTime.trim();
        if (hasTime) {
          // 時間あり: 即座にローカル生成（曜日は月/日から再計算して誤りを補正）
          const meetingDateFixed = fixDateWeekday(meetingDate);
          const meetingDateNoWd = meetingDateFixed.replace(/[（(][日月火水木金土][）)]/, "");
          // 2026-10-13 竹内さんの送り方: 内覧が今日・明日の時は2行目を「本日/明日{時間}〜ご案内させて頂きます！！」（meeting-place-form・戻す NEXT_PUBLIC_MEETING_DAY_WORD=off）
          const meetingLine2 = meetingSecondLine(meetingDateFixed, meetingTime, Date.now(), meetingDayWordOn({ NEXT_PUBLIC_MEETING_DAY_WORD: process.env.NEXT_PUBLIC_MEETING_DAY_WORD }, "NEXT_PUBLIC_MEETING_DAY_WORD"));
          let msg = `かしこまりました！！\n${meetingLine2}\n\n${meetingDateNoWd} ${meetingTime}に${meetingPropertyName}\n現地エントランスお待ち合わせで何卒よろしくお願い致します！！`;
          if (meetingPropertyAddress.trim()) msg += `\n住所: ${meetingPropertyAddress}`;
          setAiDraft(msg);
          setPreview(useEmoji ? msg : stripEmoji(msg));
          setLoading(false);
          return;
        }
        // 時間なし: APIでLINEから時間を自動抽出して生成
        body.meeting_date = meetingDate;
        body.meeting_property_name = meetingPropertyName;
        body.meeting_property_address = meetingPropertyAddress;
        if (recentMessages && recentMessages.length > 0) body.recent_messages = recentMessages;
        // fall through to API call
      }

      if (actionType === "viewing_invite" && viewingRescheduleMode) {
        body.reschedule_mode = true;
      }

      // 2026-09-19 竹内: 退去予定物件の「会話を合わせる」に材料を渡す（物件名・退去予定日・解禁日以降の候補だけ）
      if (actionType === "viewing_invite" && viewingIsVacancy) {
        if (!viewingVacancyName.trim()) throw new Error("物件名を入力してください");
        if (!viewingVacancyMoveOut.trim()) throw new Error("退去予定日を入力してください");
        body.vacancy_property_name = viewingVacancyName.trim();
        body.vacancy_move_out = viewingVacancyMoveOut.trim();
        // 手本（固定テンプレ）は渡さない。渡すと「既存文の言い換え」になり、複雑な場面に合わせられない
        delete body.base_message;
      }

      if (actionType === "viewing_invite" && viewingSpecificMode && specificDates.length > 0) {
        // 会話を合わせる（内覧日指定あり）: お客様の希望日とその日の空き時間だけを渡す（他の日を足さない・曜日は日本時間の暦）
        body.viewing_requested_dates = specificDates.map((d) => d.label).join("・");
        const lines = specificDates.map((d) => `${d.label} ${d.times}`.trim());
        body.calendar_info = lines.join("\n");
      } else if (actionType === "viewing_invite" && viewingCalendarDays.length > 0) {
        const selectedSlots = viewingCalendarDays
          .map((d, i) => {
            const isEnabled = d.fullyBooked ? viewingSlotOverride[i] : viewingSlotEnabled[i];
            if (!isEnabled) return "";
            const start = viewingSlotStarts[i] || "";
            const end = viewingSlotEnds[i] || "";
            if (!start) return "";
            // 2026-09-19 竹内: 退去前の日は材料にも入れない（見られない日を渡すと生成文に出る）
            if (isBeforeViewable(d.ymd, viewingVacancyFromYmd)) return "";
            return `${d.label} ${start}${end ? "〜" + end : ""}`;
          })
          .filter(Boolean)
          .join("\n");
        if (selectedSlots) body.calendar_info = selectedSlots;
      }
      // 内覧へ！通常モード: 物件名（任意）があれば生成メッセージに反映（API側は property_name 対応済み）
      if (actionType === "viewing_invite" && !viewingIsVacancy && viewingPropertyName.trim()) {
        body.property_name = viewingPropertyName.trim();
      }
      // おすすめポイント + 強調ポイントを結合
      const focusPrefix = recommendFocusPoints.length > 0
        ? `【特に強調するポイント: ${recommendFocusPoints.join("・")}】\n`
        : "";
      const combinedExtra = `${focusPrefix}${inputText.trim()}`.trim();
      if (combinedExtra) body.extra_input = combinedExtra;
      if (recSimpleMode) body.simple_mode = true;
      if (actionType === "property_recommendation" && recClosingInFirst) body.closing_in_first = true;
      // condition_hearing: 既知条件をAPIへ渡す（フォームの既知項目除外に使用）
      if (actionType === "condition_hearing" && customerConditions) body.customer_conditions = customerConditions;
      if (extraFlags) Object.assign(body, extraFlags);
      if (parsedEstimate) body.parsed_estimate = parsedEstimate;
      if (!body.recent_messages && recentMessages && recentMessages.length > 0) body.recent_messages = recentMessages;
      if (initialTemplateStructure && initialTemplateStructure.length > 0) body.template_structure = initialTemplateStructure;
      if (initialTemplateSample) body.template_sample = initialTemplateSample;

      setGenPhase("prepare");
      const res = await fetch("/api/aix/action", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        body: JSON.stringify(body),
        signal: aborter.signal,
      });
      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(errData.error || `生成に失敗しました（HTTP ${res.status}）`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "", streamed = "", curSeq = -1;
      let payload: Record<string, unknown> | null = null;

      readLoop: while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          let ev: Record<string, unknown>;
          try { ev = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
          if (isStale()) { await reader.cancel(); return; }
          if (ev.t === "phase") {
            setGenPhase(ev.phase === "prepare" ? "prepare" : "generating");
            setGenLabel(String(ev.label ?? ""));
          } else if (ev.t === "reset") {
            curSeq = ev.seq as number; streamed = ""; setPreview("");
            setGenPhase("generating");
          } else if (ev.t === "delta") {
            if (ev.seq !== curSeq) { curSeq = ev.seq as number; streamed = ""; }
            streamed += ev.text as string;
            setPreview(useEmoji ? streamed : stripEmoji(streamed));
          } else if (ev.t === "done") {
            payload = ev.payload as Record<string, unknown>;
            break readLoop;
          } else if (ev.t === "error") {
            throw new Error(String(ev.error));
          }
        }
      }
      if (!payload) throw new Error("生成が中断されました。もう一度お試しください");
      setGenPhase("finalizing");
      const data = payload as Record<string, unknown> & {
        ok?: boolean;
        error?: string;
        message_text?: string;
        notice?: string;
        send_hold?: string;
        estimate_text?: string;
        parsed_estimate?: Record<string, string>;
        // M2: 御見積書を同封したか / 見積書OCRから抽出した物件別の費用メモ
        estimate_sent?: boolean;
        prop_cost_notes?: string[];
        // 保証会社について: 名寄せ済みの物件×保証会社×種類・並行審査ON・かぶっている組
        fixed?: boolean;
        guarantor_properties?: Array<{ name: string; company: string; type: string }>;
        parallel_screening?: boolean;
        parallel_plan?: { overlapping: Array<{ company: string; properties: string[] }>; canParallel: boolean };
      };
      if (!data.ok) throw new Error(data.error || "生成に失敗しました");

      let generatedMsg = data.message_text || "";
      // 申込有（2番手）: 物件確認した「物件あった」でONのとき本文末尾に2番手申込可能の案内を追加
      if (actionType === "property_check_result" && checkPattern === "available" && checkApplicationOrder && generatedMsg) {
        generatedMsg += `\n\n現在お申込みが入っており、2番手でのお申込みが可能となっております！！`;
      }
      // 2026-09-17 竹内（YUYA 事例）: 保証会社の説明はサーバの固定テンプレ組み立て（御見積書の直後）に移した。
      //   旧実装はここで本文末尾に「〇〇という保証会社使用しており、クレジットカードの滞納歴で審査する中級程の保証会社となります！！」を
      //   種類に関わらず足していたため、独立系（審査が緩い）の物件にも信販系の説明が付いていた
      setAiDraft(generatedMsg);
      setPreview(useEmoji ? generatedMsg : stripEmoji(generatedMsg));
      // 2026-10-14（37af1885）: 上の「別の部屋が募集してた」は物件名を記録していなかった → 本文の建物名＋入れた号室で
      //   代わりのお部屋（alternative）・募集終了のお部屋（unavailable）を記録（号室が無い時は記録しない＝建物だけだと終了の部屋に寄る）
      if (actionType === "property_check_result" && checkPattern === "alternative" && staffCaptureUiEnabled()) {
        const rec = alternativeCheckRecord({ text: generatedMsg, endedFloor: checkEndedFloor, endedUnit: checkEndedUnit, altUnit: checkAltUnit });
        if (rec.names.length) { lastCheckPropNamesRef.current = rec.names; lastCheckPropStatusesRef.current = rec.statuses; }
      }
      // 「会話を合わせる」生成かを記録（通常生成・再生成で上書きされるため常に最新の生成モードを反映）
      lastGenConvMatchRef.current = !!extraFlags?.conversation_match;
      // 申込催促系：2通目の締め文を自動生成（1分後送信）
      // 2026-09-19 竹内（あい事例）「通常時にセットされた状態にせず、2通目のボタン押したらセットされるようにする」:
      //   ここで勝手にセットすると、そのまま送信した時に**1分後に自動で2通目が飛ぶ**。
      //   実データ365日で 申込へ の AIX 68件に対し2通目の実送信は3件（4.4%）＝95.6%は要らない。
      //   → 既定は空のまま。付けるのは下の「＋ 2通目を付ける」ボタンを押した時だけ。
      setPreview2("");
      if (data.ai_components) setAiActionComponents(data.ai_components as Record<string, string>);
      setAixNotice(data.notice || "");
      sendHoldRef.current = typeof data.send_hold === "string" && data.send_hold
        ? { reason: data.send_hold, text: useEmoji ? generatedMsg : stripEmoji(generatedMsg), acknowledged: false }
        : null;
      if (data.parsed_estimate) setParsedEstimate(data.parsed_estimate);
      setEstimateTextReady(data.estimate_text || "");
      // 2026-10-28 #15: 見積書の複数件・物件ごと（送る順＝見積書のある枠の順）
      if (actionType === "estimate_sheet" && estimateMultiMode && estPerProp) {
        setEstimatePerPropTexts(Array.isArray(data.estimate_texts) ? (data.estimate_texts as (string | null)[]).map((t) => t ?? "") : []);
        perPropStepsRef.current = new Set();
      }
      // 物件確認した（見積書の同封・物件ごとのセット）: 物件ごとの費用の文。生成し直すたびに作り直す（送信の途中の印も消す）
      if (actionType === "property_check_result") {
        setEstimateBundleTexts(Array.isArray(data.estimate_texts) ? (data.estimate_texts as (string | null)[]).map((t) => t ?? "") : []);
        bundleSentStepsRef.current = new Set();
        bundleImgDoneRef.current = {};
      }
      // ① LL-07: カバーレターを保存（見積書に添える挨拶文）
      if (data.coverLetter) setEstimateCoverLetter(data.coverLetter as string);
      // condition_hearing: 条件フォームテンプレを保存（previewには入れず「フォームのみ送る」ボタンで別送）
      if (data.hearing_form) setHearingFormText(data.hearing_form as string);
      // condition_hearing: 会話を合わせるモードか記録（送信時に導入文→フォーム自動送信の2通フローへ切替。通常のAIX生成/再生成でリセット）
      if (actionType === "condition_hearing") setHearingConvMatchMode(!!extraFlags?.conversation_match);
      // 保証会社確認: 画像URLをstateに保存（TODO: 画像→本文の順で送る際に使用）
      if (data.doc_image_url) setPreviewDocImageUrl(data.doc_image_url as string);
      // AIX完了後テンプレ誘導カテゴリ（API主導。無ければ親側の AIX_ACTION_META にフォールバックされる）
      suggestTemplateCategoryRef.current = typeof data.suggest_template_category === "string" ? data.suggest_template_category : null;
      // M2: 御見積書の同封有無・OCR費用メモを保持 → onAfterSend 経由で aix_usage_logs に永続化し、
      // 以降の generate-reply が「見積書送付済み・その費用情報」を確定事実として使えるようにする
      // 初期費用について: 読み取った内訳を下書きの下に出す（スタッフが金額を御見積書と見比べる）
      if (actionType === "cost_breakdown") {
        setCbItems(Array.isArray(data.cost_breakdown_items) ? (data.cost_breakdown_items as typeof cbItems) : []);
      }
      // 保証会社について: サーバで名寄せした物件×保証会社×種類を送信時の記録に渡す（物件名は property_names にも）
      if (actionType === "guarantor_info") {
        lastGuarantorPropsRef.current = Array.isArray(data.guarantor_properties) ? data.guarantor_properties : [];
        lastGuarantorParallelRef.current = data.parallel_screening === true;
        lastCheckPropNamesRef.current = lastGuarantorPropsRef.current.map((g) => g.name);
        setGiPlan(data.parallel_plan ?? null);
      }
      lastEstimateSentRef.current = data.estimate_sent === true;
      lastPropCostNotesRef.current = Array.isArray(data.prop_cost_notes)
        ? (data.prop_cost_notes as unknown[]).map((n) => String(n ?? "")).filter(Boolean)
        : [];
    } catch (err) {
      if (isStale()) return;
      const name = err instanceof Error ? err.name : "";
      if (name === "AbortError" && !aborter.signal.aborted) return;
      if (name === "AbortError" || name === "TimeoutError") {
        setError("AI生成がタイムアウトしました。もう一度お試しください");
      } else {
        setError(err instanceof Error ? err.message : "エラーが発生しました");
      }
    } finally {
      clearTimeout(tid);
      if (genAbortRef.current === aborter) genAbortRef.current = null;
      if (!isStale()) { setLoading(false); setGenPhase("idle"); setGenLabel(""); }
    }
  };

  // AIX専用stateを使う（save-reply-exampleのSTATE_NORMALIZEに入らないstateにする）
  // → aix/action/route.ts の AIX_ACTION_TO_STATES と一致させ、☆実例・差分学習ルールを次回生成に届ける
  const ACTION_TO_STATE: Record<string, string> = {
    property_send: "property_send",
    property_recommendation: "property_recommendation",
    property_check_result: "property_check_result",
    estimate_sheet: "estimate_sheet",
    viewing_invite: "viewing_invite",
    application_push: "application_push",
    meeting_place: "meeting_place",
    condition_hearing: "condition_hearing",
    greeting_viewing: "greeting_viewing",
    acknowledge_check: "acknowledge_check",
    followup_revive: "followup_revive",
    cost_explain: "cost_explain",
    cost_breakdown: "cost_breakdown",
    phone_call: "phone_call",
    phone_followup: "phone_followup",
    guarantor_info: "guarantor_info",
  };

  // save-reply-example の保存ペイロードを構築（即時送信・予約送信で共通利用）
  // aiDraft / previousStaffMessage を必ず含めることで、差分学習（analyze-diffs）の対象から漏れないようにする
  const buildSaveReplyPayload = (sentReply: string, fallbackCustomerMessage: string) => {
    const lastCustomerMsg = (recentMessages ?? [])
      .filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
      .at(-1)?.text;
    const lastStaffMsg = (recentMessages ?? [])
      .filter((m) => m.sender === "staff" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
      .at(-1)?.text;
    // サブパターンをconversationStateに埋め込む（ピッカー選択別に差分学習ルールを分離）
    // property_check_result_available / application_push_confirm / property_send_widen 等
    const stateSubKey =
      actionType === "property_check_result" && checkPattern && checkPattern !== "interior_photo" && checkPattern !== "move_in_date" && checkPattern !== "other_room_check"
        ? `property_check_result_${checkPattern}`
        : actionType === "application_push" && appSubMode
        ? `application_push_${appSubMode}`
        : actionType === "property_send" && sendMode && sendMode !== "normal"
        ? `property_send_${sendMode}`
        : null;
    return {
      conversationState: stateSubKey ?? ACTION_TO_STATE[actionType] ?? "hearing",
      conversationId,
      customerMessage: lastCustomerMsg || fallbackCustomerMessage,
      sentReply,
      aiDraft,
      previousStaffMessage: lastStaffMsg,
      // 改善⑬: sentAt を付与 → save-reply-example の冪等ガード
      // （conversation_id + sent_at + sent_reply の重複チェック）がAIX経由保存でも効くようにする
      sentAt: new Date().toISOString(),
      isStarred: false,
      // AIXからの送信は AIX固有のstate名（property_recommendation / condition_hearing 等）のまま保存する
      // （save-reply-example の STATE_NORMALIZE による proposing / hearing への変換をスキップ）
      skipNormalize: true,
      entry_source: "aix_action",
      // どのAIXボタン由来かを明示記録（analyze-diffs のAI質問に【AIX: 物件オススメ】等のラベルを付けるため）
      aix_action: stateSubKey ?? ACTION_TO_STATE[actionType] ?? actionType,
      // 各ピッカー: コンポーネント別AI生成結果（差分学習ループ用・全アクション共通）
      ...(aiActionComponents ? { aiComponents: aiActionComponents } : {}),
      // CRIT-02修正: テンプレートモーダル経由で開いた場合はtemplate_idを付与（テンプレート成果学習ループ用）
      ...(templateId ? { template_id: templateId } : {}),
    };
  };

  // AIX送信文をテンプレート候補として保存（fire-and-forget）
  // wasEdited=true の場合は source="aix_edit" + originalText を付加して保存（スタッフ編集の追跡）
  const saveTemplateCandidate = (sentText: string, wasEdited?: boolean, originalDraft?: string) => {
    if ((account ?? "").toLowerCase() === "yuma") return; // テストアカウントは学習除外
    if (!sentText.trim() || sentText.length < 20) return; // 短すぎるものはスキップ
    // 意味のあるタイトルを自動生成（1行目 or 先頭25文字）
    const firstLine = sentText.split("\n").find(l => l.trim().length > 0) ?? sentText;
    const baseTitle = firstLine.slice(0, 25).trim();
    const suggestedTitle = wasEdited ? `[編集] ${baseTitle}` : baseTitle;
    fetch("/api/ai-template-candidates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        actionType,
        templateText: sentText,
        conversationId,
        suggestedTitle,
        // P1: 候補の根拠（同一パターン再送時はサーバ側で evidence_count がカウントアップされる）
        reason: wasEdited ? "AIX生成後に編集された文" : "送信テンプレート",
        ...(wasEdited && originalDraft
          ? { source: "aix_edit", originalText: originalDraft }
          : {}),
      }),
    }).then(ensureOk).catch((e) => { console.warn("[AixModal] テンプレ候補保存失敗:", e); }); // 送信自体は妨げない
  };

  // AIX送信後の学習処理をまとめて実行（fire-and-forget）
  // 通常送信パス・estimate-first（見積書テキスト先送り）パスの両方から呼ぶ（G-05: 早期returnによる学習スキップ防止）
  const runLearning = (sentText: string) => {
    if ((account ?? "").toLowerCase() === "yuma") return; // テストアカウントは学習除外
    const lastCustomerMsg = (recentMessages ?? [])
      .filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
      .at(-1)?.text;

    // 学習ループに保存
    fetch("/api/save-reply-example", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildSaveReplyPayload(sentText, inputText.trim() || `（AIX: ${config?.title ?? actionType}）`)),
    }).then(ensureOk).catch((e) => { console.warn("[AixModal] save-reply-example保存失敗:", e); });

    // ① LL-07: 見積書カバーレターの学習の保存は 2026-10-01 にやめた。
    //   カバーレター（aix/action が Haiku で作る coverLetter）は画面に出ず**お客様に送られていない**のに、
    //   ここで「送った文（sent_reply）＝AI の下書き（ai_draft）」として ai_reply_examples に入れていた（365日で約50行）。
    //   送っていない AI の文が「実送信」として手本・差分学習に戻る（設計知見「『実送信にある』は AI の下書きのまま送った通で数えない」）。
    //   10/01 の時点でも「Rさん\nお待たせ致しました！！…」のようにお待たせ（AIX でも使わない決まり）入りの文が保存されていた。
    //   見積書の後の2通目はスタッフが手で書くかテンプレート（aix-template-generate・estimate-second-message）で作る。

    // スタッフ編集検知: aiDraft（AI生成原文）と sentText（実際に送った文）が違う場合は source="aix_edit" で記録
    // emoji正規化: 絵文字オフで送信しただけの場合（本文は同じ）は「編集なし」と判定する
    // property_recommendation のみ除外（テキスト自体に物件固有情報が入るため）
    // property_send はテキスト部分（「ピックアップしました！！」等）が汎用化できるため除外しない
    const trimmedDraft = aiDraft.trim();
    const trimmedSent = sentText.trim();
    const wasEdited = trimmedDraft.length > 0
      && trimmedSent !== trimmedDraft
      && stripEmoji(trimmedSent) !== stripEmoji(trimmedDraft);
    if (wasEdited && actionType !== "property_recommendation") {
      saveTemplateCandidate(sentText, true, trimmedDraft);
    }
    // 2026-11-28 作業員A（台帳 #839）: 物件オススメの直しの組は手本にしないが、数えるためだけに送る（サーバーが AIX_EDIT_COUNT_RECOMMENDATION=on の時だけ伏せて残す・既定 off は捨てる）
    if (wasEdited && actionType === "property_recommendation" && (account ?? "").toLowerCase() !== "yuma") {
      fetch("/api/ai-template-candidates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actionType, templateText: sentText, conversationId, source: "aix_edit_count", originalText: trimmedDraft }) })
        .catch(() => { /* 数えるだけ・送信を妨げない */ });
    }

    // テンプレートフレーズ学習ログ
    if (sentText.trim()) {
      fetch("/api/learn-template-phrases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action_type: actionType,
          conversation_status: conversationStatus ?? "hearing",
          sent_text: sentText,
          // 2026-09-27: テスト用の会話（YUMA）をサーバーで外すため
          conversation_id: conversationId,
        }),
      }).then(ensureOk).catch((e) => { console.warn("[AixModal] フレーズ学習ログ保存失敗:", e); });
    }

    // MED-06修正: learn-action-patterns の POST を削除（page.tsx の onAfterSend 側に統一して2重INSERTを防ぐ）
    // page.tsx:7468 の onAfterSend で source/predicted_action 等のリッチな情報付きで記録している
  };

  const openAixScheduleModal = () => {
    if (!preview.trim()) return;
    // 電話をかける: 予約送信は本文だけになり「電話をかける」ボタンが送られないので使わない
    if (actionType === "phone_call") { setError("電話をかけるは予約送信できません（ボタンと案内文をすぐ送ります）"); return; }
    const pad = (n: number) => String(n).padStart(2, "0");
    let baseTime: Date;
    if (lastScheduledAt) {
      const normalized = lastScheduledAt.replace(" ", "T").replace(/\+00$/, "+00:00");
      baseTime = new Date(Math.max(new Date(normalized).getTime() + 60 * 1000, Date.now() + 60 * 1000));
    } else {
      baseTime = new Date(Date.now() + 60 * 60 * 1000);
    }
    const d = new Date(baseTime.getTime() + 9 * 60 * 60 * 1000);
    setAixScheduleDateTime(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`);
    setShowAixScheduleModal(true);
  };

  const executeAixScheduleSend = async () => {
    if (!preview.trim() || !aixScheduleDateTime) return;
    const leftover = detectPlaceholders(preview);
    if (leftover.length > 0) {
      setError(`未置換のプレースホルダーがあります: ${leftover.join(" ")}`);
      return;
    }
    // 2026-10-01: 待ち合わせ場所の本文の「住所:」に番地が無い時は予約しない（本文の住所を直せば送れる）
    if (actionType === "meeting_place") {
      const addrProblem = meetingTextAddressProblem(preview);
      if (addrProblem) { setError(`⛔ 住所の${addrProblem}（本文の「住所:」を番地まで直してください）`); return; }
    }
    setAixScheduleSaving(true);
    try {
      const imageUrls: string[] = [];
      let textToSend = preview;

      if (actionType === "property_send") {
        for (let i = 0; i < sendImageFiles.length; i++) imageUrls.push(await uploadImageCached(sendImageFiles[i], i));
      } else if (actionType === "property_check_result") {
        for (let i = 0; i < checkImageFiles.length; i++) imageUrls.push(await uploadImageCached(checkImageFiles[i], i));
        if (checkEstimateFile) imageUrls.push(await uploadImageCached(checkEstimateFile));
      } else if (actionType === "property_recommendation") {
        if (imageFile) imageUrls.push(await uploadImageCached(imageFile));
        if (recommendEstimateFile) imageUrls.push(await uploadImageCached(recommendEstimateFile));
        if (propertyImageUrl.trim()) textToSend = `（室内イメージ）\n${propertyImageUrl.trim()}\n\n${preview}`;
      } else if (actionType === "estimate_sheet" && estimateMultiMode) {
        const multiFiles = estimateMultiFiles.filter((f): f is File => !!f);
        for (let i = 0; i < multiFiles.length; i++) imageUrls.push(await uploadImageCached(multiFiles[i], i));
      } else if (actionType === "estimate_sheet") {
        if (estimatePropertyFile) imageUrls.push(await uploadImageCached(estimatePropertyFile));
        if (imageFile) imageUrls.push(await uploadImageCached(imageFile));
      } else {
        if (imageFile) imageUrls.push(await uploadImageCached(imageFile));
      }

      const cleanDt = aixScheduleDateTime.substring(0, 16);
      const scheduledAt = new Date(`${cleanDt}:00+09:00`).toISOString();
      const { error: insertErr } = await supabase.from("scheduled_messages").insert({
        conversation_id: conversationId,
        line_user_id: lineUserId,
        account: account ?? "sumora",
        text: textToSend || null,
        image_urls: imageUrls,
        scheduled_at: scheduledAt,
        is_aix: true,
      });
      if (insertErr) throw insertErr;

      // 予約送信もパターンとして記録（実際に送る意図が確定しているため）
      const lastCustomerMsg = (recentMessages ?? [])
        .filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]")
        .at(-1)?.text ?? "";
      if (conversationStatus) {
        fetch("/api/learn-action-patterns", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "log",
            conversation_status: conversationStatus,
            action_type: actionType,
            customer_msg_summary: lastCustomerMsg.slice(0, 150),
            // 2026-09-27: テスト用の会話（YUMA）をサーバーで外すため
            conversation_id: conversationId,
          }),
        }).then(ensureOk).catch((e) => { console.warn("[AixModal] アクションパターン学習ログ保存失敗（予約送信）:", e); });
      }

      // 予約送信後の学習ループ保存（fire-and-forget）
      fetch("/api/save-reply-example", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildSaveReplyPayload(textToSend, `（AIX予約: ${config?.title ?? actionType}）`)),
      }).then(ensureOk).catch((e) => { console.warn("[AixModal] save-reply-example保存失敗（予約送信）:", e); });
      // T05: LL-07 見積書カバーレターの学習の保存は 2026-10-01 にやめた（通常送信パスの同じ所のコメント参照）

      // フレーズ学習ログ（予約送信パスでも通常送信パスと同様に記録）
      if (textToSend.trim()) {
        fetch("/api/learn-template-phrases", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action_type: actionType,
            conversation_status: conversationStatus ?? "hearing",
            sent_text: textToSend,
            // 2026-09-27: テスト用の会話（YUMA）をサーバーで外すため
            conversation_id: conversationId,
          }),
        }).then(ensureOk).catch((e) => { console.warn("[AixModal] フレーズ学習ログ保存失敗（予約送信）:", e); });
      }

      // スタッフ編集検知（予約送信）: emoji正規化してから比較（絵文字オフのみの変更は編集扱いしない）
      const schedTrimmedDraft = aiDraft.trim();
      const schedTrimmedSent = textToSend.trim();
      const schedWasEdited = schedTrimmedDraft.length > 0
        && schedTrimmedSent !== schedTrimmedDraft
        && stripEmoji(schedTrimmedSent) !== stripEmoji(schedTrimmedDraft);
      if (schedWasEdited && actionType !== "property_recommendation") {
        saveTemplateCandidate(textToSend, true, schedTrimmedDraft);
      }

      // deprecated: save-reply-example after()フックが登録するため不要（二重登録防止）
      // if (actionType === "meeting_place" && meetingDate && meetingTime && meetingPropertyName) {
      //   createViewingCalendarEvent({ meetingDate, meetingTime, meetingPropertyName, meetingPropertyAddress, customerName });
      // }

      onAfterSend?.({
        suggest2ndHand: actionType === "property_check_result" && hasApplied(checkPropStatuses, checkPropertyCount),
        suggestViewingTemplate: actionType === "viewing_invite",
        suggestViewing: actionType === "property_check_result" && checkPattern === "available" && !hasApplied(checkPropStatuses, checkPropertyCount) && !isVacating(checkPropStatuses, checkPropertyCount),
        suggestApplicationPushVacating: actionType === "property_check_result" && checkPattern === "available" && !hasApplied(checkPropStatuses, checkPropertyCount) && isVacating(checkPropStatuses, checkPropertyCount),
        suggestInitialCostTemplate: actionType === "property_recommendation" && recommendFocusPoints.includes("初期費用"),
        suggestAlternativeSend: actionType === "property_check_result" && checkPattern === "unavailable",
        suggestPropertySend: actionType === "condition_hearing",
        suggestApplicationPush: actionType === "estimate_sheet",
        checkPattern: checkPattern ?? undefined,
        appSubMode: appSubMode ?? undefined,
        sendMode: sendMode ?? undefined,
        scheduled: true,
        wasEdited: schedWasEdited,
        // 2026-09-16 竹内（カイナ事例）: 内覧日調整で実際に送った文（この中の候補日時をカレンダーの「時間確保」にする。スタッフが直した時もその時間で確保）
        viewingCandidateText: actionType === "viewing_invite" ? textToSend : undefined,
        suggestTemplateCategory: suggestTemplateCategoryRef.current ?? undefined,
        // 2026-10-01: 物件オススメで「2通目を送らない（1通目に締め）」を ON にして送った → 続きのテンプレのバナーを出さない
        noSecondMessage: actionType === "property_recommendation" && recClosingInFirst ? true : undefined,
        conversationMatch: lastGenConvMatchRef.current,
        // M1: 物件別空き状況（brain の確定事実ソース）
        propertyNames: sendPropNames().length > 0 ? sendPropNames() : undefined,
        propStatuses: lastCheckPropStatusesRef.current.length > 0 ? lastCheckPropStatusesRef.current : undefined,
        // M2: 見積書同封の事実・費用情報（generate-reply / brain の確定事実ソース）
        estimateSent: lastEstimateSentRef.current || undefined,
        propCostNotes: lastPropCostNotesRef.current.length > 0 ? lastPropCostNotesRef.current : undefined,
        // 改善3-c: スタッフ入力キーワード（aix-template-generate の続き文ragQuery に注入する）
        sendKeyword: sendKeyword.trim() || undefined,
        // M3: 待ち合わせ場所（brain が viewing_history 経由で把握するための橋渡し）
        meetingPropertyName: actionType === "meeting_place" && meetingPropertyName.trim() ? meetingPropertyName.trim() : undefined,
        meetingPropertyAddress: actionType === "meeting_place" && meetingPropertyAddress.trim() ? meetingPropertyAddress.trim() : undefined,
        // 2026-09-14: 画面で入力した待ち合わせの日付・時刻も送信時の記録（sent_facts・内覧の記録 viewing_history）へ渡す
        meetingDate: actionType === "meeting_place" && meetingDate.trim() ? meetingDate.trim() : undefined,
        meetingTime: actionType === "meeting_place" && meetingTime.trim() ? meetingTime.trim() : undefined,
        // 2026-09-15 竹内（YUYA 事例）: 保証会社について の物件×保証会社×種類・並行審査ON（sent_facts の台帳でブレインが読む）
        guarantorProperties: actionType === "guarantor_info" && lastGuarantorPropsRef.current.length > 0 ? lastGuarantorPropsRef.current : undefined,
        parallelScreening: actionType === "guarantor_info" ? lastGuarantorParallelRef.current : undefined,
        pickerChoices: collectPickerChoices(), prefill: collectPrefillUse(),
      });
      onScheduled?.();
      setShowAixScheduleModal(false);
      onClose();
    } catch (err) {
      setError(`予約失敗: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setAixScheduleSaving(false);
    }
  };

  // condition_hearing「フォームのみ送る」: フォーム本体のみを1通即時送信
  // 固定テンプレのため学習ループ（runLearning）対象外。送信後は物件ピックアップ提案バナー＋ヒアリング締めテンプレ誘導を出す
  const sendHearingFormOnly = () => {
    void (async () => {
      try {
        setLoading(true);
        await sendAsAix(hearingFormText);
        onAfterSend?.({ suggestPropertySend: true, suggestTemplateCategory: "ヒアリング【AIX】", pickerChoices: { hearing_mode: "form_only" } });
        onClose();
      } catch {
        setError("フォーム送信に失敗しました");
        setLoading(false);
      }
    })();
  };

  const handleSend = async () => {
    if (loading) return; // ② 再入ガード（送信中の連打・多重実行防止）
    if (!preview.trim()) return;
    const leftover = detectPlaceholders(preview);
    if (leftover.length > 0) {
      setError(`未置換のプレースホルダーがあります: ${leftover.join(" ")}`);
      return;
    }
    // 2026-10-01 竹内（YUMA「天満3丁目」）: 待ち合わせ場所の本文の「住所:」に番地が無い時は送らない（本文の住所を直せば送れる）
    if (actionType === "meeting_place") {
      const addrProblem = meetingTextAddressProblem(preview);
      if (addrProblem) { setError(`⛔ 住所の${addrProblem}（本文の「住所:」を番地まで直してください）`); return; }
    }
    // 2026-09-27: 状態と逆の文（send_hold）は、生成したままの文なら1回目は止める（直した・2回目は送る）
    const hold = sendHoldRef.current;
    if (hold && !hold.acknowledged && preview.trim() === hold.text.trim()) {
      hold.acknowledged = true;
      setError(`⛔ 送信を止めました: ${hold.reason}。文を直すか、このまま送る時はもう一度「送信」を押してください`);
      return;
    }
    // ② 再送信ガード: actionTypeごとに送信済みステップ番号を記録し、
    // 通信不安定時に「送信する」を押し直しても送信済みの画像・カバーレター等を二重送信しない
    const stepDone = (step: number) => (sentStepRef.current[actionType] ?? 0) >= step;
    const markStep = (step: number) => { sentStepRef.current[actionType] = step; };
    try {
      setLoading(true);

      if (actionType === "property_send") {
        // 物件画像を先に送信 → テキストを後で送信（送信済みindexはスキップ＝再押下時の重複送信防止）
        // 2026-09-22: 10枚までまとめて1回で送る（公式LINEと同じく横並び）
        onPropertySendFiles?.(sendImageFiles);
        await sendRemainingImagesGrouped(sendImageFiles.length, (i) => uploadImageCached(sendImageFiles[i]));
        await sendAsAix(preview);
        sentImageIndexRef.current = -1;
      } else if (actionType === "property_check_result") {
        if (checkPattern === "interior_photo") {
          // 室内写真: 写真→テキストの順で送信（URLの場合はテキストのみ）
          if (interiorPhotoFile) {
            const photoUrl = await uploadImageCached(interiorPhotoFile);
            await sendAsAix("", photoUrl);
          }
          await sendAsAix(preview);
        } else if (checkPattern === "move_in_date") {
          // 入居日確認: テキストのみ送信（物件資料はお客さんに送らない）
          await sendAsAix(preview);
        } else if (checkPattern === "available" && bundleActive) {
          // 2026-10-13 竹内さん（くれあ）: 見積書の同封は物件ごとのセット → 最後に確認の結果の文。
          //   実送信の見本（S 9/13 の6件・YUYA 9/14 の5件・かぁな 9/11）と同じ並び: 物件ごとに［資料・見積書の画像（1回でまとめて）→ 費用の文］、最後に本文。
          //   持っていない物は送らない（plan が空の手順を作らない）。押し直しは送り終えた手順を飛ばす（二重に送らない）
          for (const step of bundlePlan) {
            if (step.kind === "main_text") break;
            if (bundleSentStepsRef.current.has(step.id)) continue;
            if (step.kind === "images") {
              const pi = step.propIndex;
              const files: Array<{ file: File; idx?: number }> = [
                ...(checkPropImages[pi] ?? []).map((file, j) => ({ file, idx: j })),
                ...(checkPropEstimates[pi] ? [{ file: checkPropEstimates[pi] as File }] : []),
              ];
              let done = bundleImgDoneRef.current[step.id] ?? 0;
              while (done < files.length) {
                const chunk = files.slice(done, done + IMAGE_BATCH_MAX);
                const urls: string[] = [];
                for (const g of chunk) urls.push(await uploadImageCached(g.file, g.idx));
                const delivered = await sendImageUrlsGrouped(urls);
                done += delivered;
                bundleImgDoneRef.current[step.id] = done;
                if (delivered < urls.length) throw new Error(PARTIAL_IMAGE_ERROR);
              }
            } else {
              await sendAsAix(useEmoji ? step.text : stripEmoji(step.text));
            }
            bundleSentStepsRef.current.add(step.id);
          }
          await sendAsAix(preview);
          bundleSentStepsRef.current = new Set();
          bundleImgDoneRef.current = {};
          sentImageIndexRef.current = -1;
        } else if (checkPattern === "available") {
          // available: 物件①資料→見積書①→物件②資料→見積書②→[見積書テキスト→30s]→本文
          const shouldSendEstimateFirst = !!(estimateTextReady && checkIncludeEstimateText);
          // ② 見積書テキストONだが見積書未アップロードの場合は警告
          if (checkIncludeEstimateText && !shouldSendEstimateFirst) {
            const hasEst = checkPropEstimates.slice(0, checkPropertyCount).some(ef => ef !== null);
            if (!hasEst) {
              setError("見積書テキスト同封がONですが、見積書ファイルがアップロードされていません。各物件カードに見積書を追加するか、同封をOFFにしてください。");
              setLoading(false);
              return;
            }
          }
          // 物件ごとに: 資料画像 → 見積書画像 の順で送信（送信済みindexはスキップ＝再押下時の重複送信防止）
          // 2026-09-22 竹内「物件資料と見積書おしたら開く形で横並びに（公式LINEから送る形）」:
          //   **物件ごとに**「資料＋見積書」を1回でまとめて送る（物件Aで1束・物件Bで1束。公式LINEのスクショと同じ）
          let flatImgIdx = -1;
          for (let pi = 0; pi < checkPropertyCount; pi++) {
            const group: Array<{ file: File; pi?: number }> = [
              ...(checkPropImages[pi] ?? []).map((file) => ({ file, pi })),
              ...(checkPropEstimates[pi] ? [{ file: checkPropEstimates[pi] as File }] : []),
            ];
            const groupStart = flatImgIdx + 1;
            flatImgIdx += group.length;
            const pending = group.map((g, k) => ({ ...g, flat: groupStart + k })).filter((g) => g.flat > sentImageIndexRef.current);
            if (pending.length === 0) continue;
            for (let c = 0; c < pending.length; c += IMAGE_BATCH_MAX) {
              const chunk = pending.slice(c, c + IMAGE_BATCH_MAX);
              const urls: string[] = [];
              for (const g of chunk) urls.push(await uploadImageCached(g.file, g.pi));
              const delivered = await sendImageUrlsGrouped(urls);
              if (delivered > 0) sentImageIndexRef.current = chunk[delivered - 1].flat;
              if (delivered < urls.length) throw new Error(PARTIAL_IMAGE_ERROR);
            }
          }
          // 見積書テキスト先送り → モーダルを閉じてバックグラウンドで30秒後に本文送信
          if (shouldSendEstimateFirst) {
            await sendAsAix(estimateTextReady);
            sentImageIndexRef.current = -1; // 画像は全件送信済みなのでリセット
            setEstimateTextReady("");
            // 送信関数・本文をクロージャでキャプチャ（宛先が変わっても元の会話に送られる）
            const capturedOnSend = onSend;
            const capturedPreview = preview;
            const capturedOnAfterSend = onAfterSend;
            const capturedActionType: string = actionType;
            const capturedHasApplied: boolean = hasApplied(checkPropStatuses, checkPropertyCount);
            const capturedCheckPattern: string | null = checkPattern;
            const capturedHasVacating: boolean = isVacating(checkPropStatuses, checkPropertyCount);
            const capturedRecommendFocusPoints: string[] = recommendFocusPoints;
            const capturedAppSubMode: string | null | undefined = appSubMode;
            const capturedSendMode: string | null | undefined = sendMode;
            // 断線④: was_edited を onAfterSend 経由で log-aix-usage に渡す（遅延送信パス）
            const _capDraft = aiDraft.trim();
            const _capSent = preview.trim();
            const capturedWasEdited = _capDraft.length > 0
              && _capSent !== _capDraft
              && stripEmoji(_capSent) !== stripEmoji(_capDraft);
            const capturedRunLearning = runLearning;
            const capturedSuggestTemplateCategory = suggestTemplateCategoryRef.current;
            const capturedConvMatch = lastGenConvMatchRef.current;
            // M1: 物件別空き状況も遅延送信パスでキャプチャ（30秒後に別会話へ切替わっても値が壊れない）
            const capturedPropNames = [...sendPropNames()];
            const capturedPropStatuses = [...lastCheckPropStatusesRef.current];
            // M2: 見積書同封フラグ・費用メモも同様にキャプチャ
            const capturedEstimateSent = lastEstimateSentRef.current;
            const capturedPropCostNotes = [...lastPropCostNotesRef.current];
            // 改善3-c: キーワードも遅延送信パスでキャプチャ
            const capturedSendKeyword = sendKeyword.trim();
            const capturedPickerChoices = collectPickerChoices();
            const capturedPrefill = collectPrefillUse();
            const sendFn = async () => {
              await capturedOnSend(capturedPreview);
              // UX改善①: 学習は実際に送信が完了した後にのみ実行する
              // （旧実装はカウントダウン開始時点で学習しており、スタッフがキャンセルしても学習データに残っていた）
              capturedRunLearning(capturedPreview);
              capturedOnAfterSend?.({
                suggest2ndHand: capturedActionType === "property_check_result" && capturedHasApplied,
                suggestViewingTemplate: capturedActionType === "viewing_invite",
                suggestViewing: capturedActionType === "property_check_result" && capturedCheckPattern === "available" && !capturedHasApplied && !capturedHasVacating,
                suggestApplicationPushVacating: capturedActionType === "property_check_result" && capturedCheckPattern === "available" && !capturedHasApplied && capturedHasVacating,
                suggestInitialCostTemplate: capturedActionType === "property_recommendation" && capturedRecommendFocusPoints.includes("初期費用"),
                suggestAlternativeSend: capturedActionType === "property_check_result" && capturedCheckPattern === "unavailable",
                suggestPropertySend: capturedActionType === "condition_hearing",
                suggestApplicationPush: capturedActionType === "estimate_sheet",
                checkPattern: capturedCheckPattern ?? undefined,
                appSubMode: capturedAppSubMode ?? undefined,
                sendMode: capturedSendMode ?? undefined,
                wasEdited: capturedWasEdited,
                suggestTemplateCategory: capturedSuggestTemplateCategory ?? undefined,
                noSecondMessage: capturedPickerChoices.closing_in_first === true ? true : undefined,
                conversationMatch: capturedConvMatch,
                propertyNames: capturedPropNames.length > 0 ? capturedPropNames : undefined,
                propStatuses: capturedPropStatuses.length > 0 ? capturedPropStatuses : undefined,
                estimateSent: capturedEstimateSent || undefined,
                propCostNotes: capturedPropCostNotes.length > 0 ? capturedPropCostNotes : undefined,
                sendKeyword: capturedSendKeyword || undefined,
                pickerChoices: capturedPickerChoices, prefill: capturedPrefill,
              });
            };
            onDelayedSend?.(30, sendFn); // 親がsetTimeoutを管理（キャンセル可能）
            // G-05/UX改善①: 学習は sendFn 内（送信成功後）で実行される。
            // ここで実行するとキャンセル時にも学習データが記録されてしまうため移動した。
            setLoading(false);
            onClose();
            return;
          }
          await sendAsAix(preview);
          sentImageIndexRef.current = -1;
        } else {
          // alternative / その他: 物件資料画像 → 見積書 → 本文（送信済みindexはスキップ＝再押下時の重複送信防止）
          // 2026-09-22: 資料と見積書をまとめて1回で送る（横並び）
          const altFiles: File[] = [...checkImageFiles, ...(checkEstimateFile ? [checkEstimateFile] : [])];
          await sendRemainingImagesGrouped(altFiles.length, (i) => uploadImageCached(altFiles[i]));
          await sendAsAix(preview);
          sentImageIndexRef.current = -1;
        }
      } else {
        // 物件オススメは物件資料画像をLINEに添付
        let uploadedImageUrl: string | undefined;
        if (actionType === "property_recommendation") onPropertySendFiles?.(imageFile ? [imageFile] : []);
        if (actionType === "property_recommendation" && imageFile) {
          uploadedImageUrl = await uploadImageCached(imageFile);
        } else if (config.requiresImage && imageFile) {
          uploadedImageUrl = await uploadImageCached(imageFile);
        }
        // 物件オススメ送信順: 物件資料画像 → 見積書 → 室内URL → テキスト（送信済みステップはスキップ＝再押下時の重複送信防止）
        if (actionType === "property_recommendation") {
          // 2026-09-22: 物件資料と見積書をまとめて1回で送る（公式LINEと同じく横並び）
          const recUrls: string[] = [];
          if (uploadedImageUrl && !stepDone(1)) recUrls.push(uploadedImageUrl);
          if (recommendEstimateFile && !stepDone(2)) recUrls.push(await uploadImageCached(recommendEstimateFile));
          if (recUrls.length > 0) {
            const delivered = await sendImageUrlsGrouped(recUrls);
            if (delivered < recUrls.length) {
              // 先頭（資料）だけ届いた時は資料を送信済みにして、押し直すと見積書から続ける
              if (delivered > 0 && uploadedImageUrl && !stepDone(1)) markStep(1);
              throw new Error(PARTIAL_IMAGE_ERROR);
            }
          }
          if (!stepDone(2)) markStep(2);   // 画像（資料・見積書）は送信済み
          if (propertyImageUrl.trim() && !stepDone(3)) {
            await sendAsAix(`（室内イメージ）\n${propertyImageUrl.trim()}`);
            markStep(3);
          }
          await sendAsAix(preview);
          delete sentStepRef.current[actionType]; // 全ステップ送信完了でリセット
        } else if (actionType === "estimate_sheet" && estimateMultiMode) {
          // 複数件: 見積書を順に送ってから合算テキスト（送信済みindexはスキップ＝再押下時の重複送信防止）
          const multiFiles = estimateMultiFiles.filter((f): f is File => !!f);
          const slotIdx = estimateMultiFiles.map((f, i) => (f ? i : -1)).filter((i) => i >= 0);
          if (estPerProp && estimatePerPropTexts.some((t) => t.trim())) {
            // 2026-10-28 #15: 物件ごとに［物件資料（任意）→見積書］を横並びで1回 → その物件の文。押し直しは送った段を飛ばす
            for (let k = 0; k < multiFiles.length; k++) {
              if (!perPropStepsRef.current.has(`img:${k}`)) {
                const propFile = estimateMultiPropFiles[slotIdx[k]] ?? null;
                const urls = [...(propFile ? [await uploadImageCached(propFile, 10 + k)] : []), await uploadImageCached(multiFiles[k], k)];
                const delivered = await sendImageUrlsGrouped(urls);
                if (delivered < urls.length) throw new Error(PARTIAL_IMAGE_ERROR);
                perPropStepsRef.current.add(`img:${k}`);
              }
              const txt = (estimatePerPropTexts[k] ?? "").trim();
              if (txt && !perPropStepsRef.current.has(`txt:${k}`)) { await sendAsAix(txt); perPropStepsRef.current.add(`txt:${k}`); }
            }
          } else {
          // 2026-09-22: 見積書をまとめて1回で送る（横並び）
          await sendRemainingImagesGrouped(multiFiles.length, (i) => uploadImageCached(multiFiles[i]));
          await sendAsAix(preview);
          }
          // 申込誘導バッジON: 合算金額文の後に申込誘導テンプレを送る
          if (estimateWithAppeal) {
            await sendAsAix(buildEstimateAppealText());
          }
          sentImageIndexRef.current = -1;
        } else if (actionType === "estimate_sheet") {
          // 送信順: ①物件資料（任意）→ ②見積書 → ③テキスト（送信済みステップはスキップ＝再押下時の重複送信防止）
          // 2026-09-22: 物件資料と見積書をまとめて1回で送る（公式LINEと同じく横並び）
          const estUrls: string[] = [];
          if (estimatePropertyFile && !stepDone(1)) estUrls.push(await uploadImageCached(estimatePropertyFile));
          if (uploadedImageUrl && !stepDone(2)) estUrls.push(uploadedImageUrl);
          if (estUrls.length > 0) {
            const delivered = await sendImageUrlsGrouped(estUrls);
            if (delivered < estUrls.length) {
              if (delivered > 0 && estimatePropertyFile && !stepDone(1)) markStep(1);
              throw new Error(PARTIAL_IMAGE_ERROR);
            }
          }
          if (!stepDone(2)) markStep(2);   // 画像（資料・見積書）は送信済み
          await sendAsAix(preview);
          // 申込誘導バッジON: 金額文の後に申込誘導テンプレを3通目として送る
          if (estimateWithAppeal && !stepDone(3)) {
            await sendAsAix(buildEstimateAppealText());
            markStep(3);
          }
          delete sentStepRef.current[actionType]; // 全ステップ送信完了でリセット
        } else if (actionType === "condition_hearing" && hearingConvMatchMode && hearingFormText) {
          // 会話を合わせるモード: AI導入文を先に送信 → HEARING_FORM_DELAY_SEC秒後にフォーム本体を自動送信（見積書先送りフローと同パターン）
          await sendAsAix(preview, uploadedImageUrl);
          // 学習は実際に送信したAI導入文に対して即実行（フォームは固定テンプレのため学習対象外）
          runLearning(preview);
          // 送信関数・フォームをクロージャでキャプチャ（宛先が変わっても元の会話に送られる）
          const capturedOnSend = onSend;
          const capturedForm = hearingFormText;
          const capturedOnAfterSend = onAfterSend;
          const sendFn = async () => {
            await capturedOnSend(capturedForm, undefined, true);
            // バナー・テンプレ誘導はフォームが実際に送信された後にのみ発火（カウントダウンキャンセル時は出さない）
            capturedOnAfterSend?.({ suggestPropertySend: true, suggestTemplateCategory: "ヒアリング【AIX】", pickerChoices: { hearing_mode: "conv_match" } });
          };
          onDelayedSend?.(HEARING_FORM_DELAY_SEC, sendFn); // 親がsetTimeoutを管理（カウントダウン表示・キャンセル可能）
          setLoading(false);
          onClose();
          return;
        } else if (actionType === "zenryoku_support" && zenryokuImages.length > 0) {
          // 全力サポート: 画像を先に送信 → 生成テキストを後送り
          // 2026-09-22: 画像はまとめて1回で送る（横並び）
          await sendRemainingImagesGrouped(zenryokuImages.length, (i) => uploadImageCached(zenryokuImages[i], i));
          await sendAsAix(preview);
          sentImageIndexRef.current = -1;
        } else if (actionType === "phone_call") {
          // 電話をかける: 「電話をかける」ボタンのカード（LINEコール）→ 案内文（スタッフの実送信 H 9/15 と同じ順）。カード送信済みなら再押下で二重に送らない
          if (!onSendCallButton) throw new Error("この画面からは電話ボタンを送れません");
          if (!callUrlInfo.url) throw new Error("LINEコールの通話URLを登録してから送信してください");
          if (!stepDone(1)) {
            await onSendCallButton();
            markStep(1);
          }
          await sendAsAix(preview);
          delete sentStepRef.current[actionType];
        } else if (actionType === "cost_breakdown" && cbSendNewImages && cbImages.some((im) => !im.fromHistory)) {
          // 初期費用について: 新しく貼った御見積書（お客様にまだ送っていない物）だけ先に1枚ずつ送信 → 説明文（会話で送った御見積書は再送しない）
          const news = cbImages.filter((im) => !im.fromHistory);
          // 2026-09-22: 御見積書はまとめて1回で送る（横並び）
          await sendRemainingImagesGrouped(news.length, async (i) => news[i].url ?? await uploadImageCached(news[i].file as File, i));
          await sendAsAix(preview);
          sentImageIndexRef.current = -1;
          lastEstimateSentRef.current = true; // 御見積書を送った事実を送信時の記録（sent_facts）・台帳に残す
        } else {
          await sendAsAix(preview, uploadedImageUrl);
          // 申込催促系：2通目を1分後に送信
          if (preview2.trim()) {
            const _captured2 = preview2.trim();
            const _capturedSend = onSend;
            onDelayedSend?.(60, async () => { await _capturedSend(_captured2, undefined, true); });
            setPreview2("");
          }
        }
      }

      // deprecated: save-reply-example after()フックが登録するため不要（二重登録防止）
      // if (actionType === "meeting_place" && meetingDate && meetingTime && meetingPropertyName) {
      //   createViewingCalendarEvent({ meetingDate, meetingTime, meetingPropertyName, meetingPropertyAddress, customerName });
      // }

      // 学習処理（fire-and-forget、G-05: runLearningに集約）
      // 断線④: was_edited を計算してから runLearning に渡し、onAfterSend 経由で log-aix-usage に渡す
      const _sendTrimDraft = aiDraft.trim();
      const _sendTrimSent = preview.trim();
      const _sendWasEdited = _sendTrimDraft.length > 0
        && _sendTrimSent !== _sendTrimDraft
        && stripEmoji(_sendTrimSent) !== stripEmoji(_sendTrimDraft);
      runLearning(preview);

      onAfterSend?.({
        suggest2ndHand: actionType === "property_check_result" && hasApplied(checkPropStatuses, checkPropertyCount),
        suggestViewingTemplate: actionType === "viewing_invite",
        suggestViewing: actionType === "property_check_result" && checkPattern === "available" && !hasApplied(checkPropStatuses, checkPropertyCount) && !isVacating(checkPropStatuses, checkPropertyCount),
        suggestApplicationPushVacating: actionType === "property_check_result" && checkPattern === "available" && !hasApplied(checkPropStatuses, checkPropertyCount) && isVacating(checkPropStatuses, checkPropertyCount),
        suggestInitialCostTemplate: actionType === "property_recommendation" && recommendFocusPoints.includes("初期費用"),
        suggestAlternativeSend: actionType === "property_check_result" && checkPattern === "unavailable",
        suggestPropertySend: actionType === "condition_hearing",
        suggestApplicationPush: actionType === "estimate_sheet",
        checkPattern: checkPattern ?? undefined,
        appSubMode: appSubMode ?? undefined,
        sendMode: sendMode ?? undefined,
        wasEdited: _sendWasEdited,
        // 2026-09-16 竹内（カイナ事例）: 内覧日調整で実際に送った文（この中の候補日時をカレンダーの「時間確保」にする）
        viewingCandidateText: actionType === "viewing_invite" ? preview : undefined,
        // 2026-09-27: 送った物件の数（物件ピックアップ＝送った資料の枚数・物件オススメ＝1）。台帳の物件送付が1通＝1件になっていた（10件送っても +1）
        sentPropertyCount: actionType === "property_send" ? (sendImageFiles.length || undefined) : actionType === "property_recommendation" ? 1 : undefined,
        suggestTemplateCategory: suggestTemplateCategoryRef.current ?? undefined,
        // 2026-10-01: 物件オススメで「2通目を送らない（1通目に締め）」を ON にして送った → 続きのテンプレのバナーを出さない
        noSecondMessage: actionType === "property_recommendation" && recClosingInFirst ? true : undefined,
        conversationMatch: lastGenConvMatchRef.current,
        // M1: 物件別空き状況（brain の確定事実ソース）
        propertyNames: sendPropNames().length > 0 ? sendPropNames() : undefined,
        propStatuses: lastCheckPropStatusesRef.current.length > 0 ? lastCheckPropStatusesRef.current : undefined,
        // M2: 見積書同封の事実・費用情報（generate-reply / brain の確定事実ソース）
        estimateSent: lastEstimateSentRef.current || undefined,
        propCostNotes: lastPropCostNotesRef.current.length > 0 ? lastPropCostNotesRef.current : undefined,
        // 改善3-c: スタッフ入力キーワード（aix-template-generate の続き文ragQuery に注入する）
        sendKeyword: sendKeyword.trim() || undefined,
        // M3: 待ち合わせ場所（brain が viewing_history 経由で把握するための橋渡し）
        meetingPropertyName: actionType === "meeting_place" && meetingPropertyName.trim() ? meetingPropertyName.trim() : undefined,
        meetingPropertyAddress: actionType === "meeting_place" && meetingPropertyAddress.trim() ? meetingPropertyAddress.trim() : undefined,
        // 2026-09-14: 画面で入力した待ち合わせの日付・時刻も送信時の記録（sent_facts・内覧の記録 viewing_history）へ渡す
        meetingDate: actionType === "meeting_place" && meetingDate.trim() ? meetingDate.trim() : undefined,
        meetingTime: actionType === "meeting_place" && meetingTime.trim() ? meetingTime.trim() : undefined,
        // 2026-09-15 竹内（YUYA 事例）: 保証会社について の物件×保証会社×種類・並行審査ON（sent_facts の台帳でブレインが読む）
        guarantorProperties: actionType === "guarantor_info" && lastGuarantorPropsRef.current.length > 0 ? lastGuarantorPropsRef.current : undefined,
        parallelScreening: actionType === "guarantor_info" ? lastGuarantorParallelRef.current : undefined,
        pickerChoices: collectPickerChoices(), prefill: collectPrefillUse(),
        // 2026-12-08 作業員L2（竹内さんの答え①）: 設備について で「資料に無い」を選んだ物件 → 送った後に 確認した→設備について の次の一手
        suggestMgmtEquipment: actionType === "property_check_result" && checkPattern === "sent_equipment" && sentEquipmentFollowups(equipmentItemList).length ? sentEquipmentFollowups(equipmentItemList) : undefined,
      });
      onClose();
    } catch (err) {
      setError(`送信に失敗しました: ${err instanceof Error ? err.message : "通信エラー"}`);
    } finally {
      setLoading(false);
    }
  };

  // 生成中のフェーズ表示ラベル
  const GEN_PHASE_LABEL: Record<string, string> = {
    idle: "AIX 生成",
    uploading: "画像アップロード中…",
    prepare: "情報を集めています…",
    generating: "生成中…",
    finalizing: "仕上げ中…",
  };
  const busyLabel = genLabel && genPhase === "generating" ? `${genLabel}…` : GEN_PHASE_LABEL[genPhase] ?? "生成中…";

  // 生成ボタンが押せるか
  const canGenerate = actionType === "property_recommendation"
    ? !!imageFile
    : actionType === "property_check_result"
    ? (checkPattern === "move_in_date" ? !!moveInImageFile
      : checkPattern === "interior_photo" ? (!!interiorPhotoUrl.trim() || !!interiorPhotoFile)
      : checkPattern === "exclusive" ? !!exclusivePropName.trim()
      : checkPattern === "other_room_check" ? !!otherRoomStatus
      : isMgmtCheck ? (
          checkPattern === "mgmt_initial_cost"
            ? !!mgmtCostType && (mgmtCostType === "estimate" || !!inputText.trim())
            : (checkPattern === "mgmt_proxy" || checkPattern === "mgmt_two_person")
            ? !!proxyResult
            : checkPattern === "mgmt_occupant"
            ? !!occupantPolicy && (occupantPolicy !== "条件あり" || !!occupantCondition.trim())
            : checkPattern === "mgmt_room_hold"
            ? !!roomHoldResult
            : checkPattern === "mgmt_floor_color"
            ? !!floorColor.trim()
            : checkPattern === "mgmt_lifeline"
            ? !!lifelineDesignation && (lifelineDesignation === "指定なし" || !!lifelineContacts.trim())
            : checkPattern === "mgmt_guarantor"
            ? mgmtGuarantorCompanyName.trim().length > 0
            : checkPattern === "mgmt_parking"
            ? !!mgmtParkingAvailability
            : checkPattern === "mgmt_pet"
            ? !!mgmtPetPolicy
            : checkPattern === "nearby_parking"
            ? !!nearbyParkingVacancy
            : checkPattern === "mgmt_availability"
            ? !!mgmtAvailabilityStatus
            : checkPattern === "mgmt_screening"
            ? true
            : checkPattern === "mgmt_application_status"
            ? !!appStatusHas
            : checkPattern === "mgmt_rent_negotiation"
            ? !!rentNegotiationResult
            : checkPattern === "room_vacancies"
            ? !!vacancyRows.trim()
            : checkPattern === "sent_equipment"
            ? !sentEquipmentInputError({ equipment: equipmentName, items: equipmentItemList })
            : checkPattern === "about_move_in"
            ? !aboutMoveInInputError(aboutMoveInInput)
            : !!inputText.trim()
        )
      : !!checkPattern)
    : actionType === "property_send"
    ? true
    : actionType === "application_push"
    ? appSubMode === "confirm" ? true : appSubMode === "docs_request" ? true : appSubMode === "format" ? !!(appFormatLivingType && appFormatGuarantorType) : !!appPushType
    : actionType === "meeting_place"
    ? (!!meetingDate.trim() && !!meetingPropertyName.trim())
    : actionType === "cost_explain"
    // 2026-09-19 竹内: 「仕組みを説明」は金額の入力なしで生成できる
    ? costMechanism || costExplainMissing({ noLandlordFee: costNoFee, landlordFeeYen: parseYen(costFeeYen), refundYen: parseYen(costRefundYen) }) === null
    : actionType === "cost_breakdown"
    ? cbImages.length > 0
    : actionType === "phone_followup"
    ? !!phoneNotes.trim() || (staffCaptureUiEnabled() && phoneTaps.length > 0)
    : actionType === "guarantor_info"
    ? giFilled.length > 0
    : actionType === "estimate_sheet" && estimateMultiMode
    ? estimateMultiFiles.some(Boolean)
    : !config.requiresImage || !!imageFile;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center"
      onClick={(e) => {
        // ③ 誤タップ防止: 生成済みプレビュー・添付画像・ファイルがある間は背景タップで閉じない（✕ボタンでのみ閉じる）
        const hasContent = !!preview || !!imageFile || sendImageFiles.length > 0 || estimateMultiFiles.some(Boolean);
        if (hasContent) return;
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-t-3xl bg-white shadow-2xl md:rounded-3xl">
        {/* ヘッダー */}
        <div className="flex items-center justify-between rounded-t-3xl px-5 py-4"
          style={{ background: "linear-gradient(135deg, #1565C0, #2196F3, #4BA8E8)" }}
        >
          <div className="text-[17px] font-bold text-white">
            {config.emoji ? `${config.emoji} ` : ""}{config.title}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowTemplateInfo(v => !v)}
              className="flex items-center gap-1 rounded-full bg-white/20 px-3 py-1 text-xs font-medium text-white hover:bg-white/30"
            >
              テンプレ確認
            </button>
            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/30"
            >
              ✕
            </button>
          </div>
        </div>


        <div className="max-h-[75vh] overflow-y-auto p-5">
          {/* 物件オススメ: テンプレート選択アナウンス */}
          {actionType === "property_recommendation" && (
            <button
              onClick={() => setShowTemplateInfo(true)}
              className="mb-4 w-full flex items-center justify-between rounded-2xl border-2 border-blue-400 bg-blue-50 px-4 py-3 active:bg-blue-100 transition-colors"
            >
              <span className="text-[14px] font-bold text-blue-700">▶ テンプレートを確認する</span>
              <span className="text-blue-400 text-lg">›</span>
            </button>
          )}

          <p className="mb-4 text-sm text-[#667781]">{config.description}</p>

          {/* 物件オススメ専用: 2枚画像エリア */}
          {actionType === "property_recommendation" ? (
            <div className="mb-4 flex flex-col gap-3">
              {/* ①お客さんの条件（任意） */}
              <div>
                <p className="mb-1 text-xs font-bold text-[#54656f]">① お客さんの条件 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                {linkedCustomer ? (
                  // 紐付け済み: DBの条件を自動表示
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                    <div className="mb-1 flex items-center gap-1.5">
                      <span className="text-xs font-bold text-emerald-600">🔗 紐付け済み</span>
                      <span className="text-xs text-emerald-600">{linkedCustomer.name}</span>
                    </div>
                    <pre className="whitespace-pre-wrap text-xs text-[#111b21] font-sans leading-5">{linkedCustomer.conditions}</pre>
                  </div>
                ) : conditionImagePreview ? (
                  <div className="relative overflow-hidden rounded-2xl border border-[#d1d7db]">
                    <img src={conditionImagePreview} alt="条件" className="max-h-36 w-full object-contain" />
                    <button
                      onClick={() => { setConditionImageFile(null); setConditionImagePreview(""); setPreview(""); if (conditionFileInputRef.current) conditionFileInputRef.current.value = ""; }}
                      className="absolute right-2 top-2 rounded-full bg-black/50 px-3 py-1 text-xs text-white"
                    >変更</button>
                  </div>
                ) : (
                  <button
                    onClick={() => conditionFileInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#d1d7db] py-4 text-sm font-semibold text-[#90a4ae] hover:bg-[#f5f6f7]"
                  >📋 条件スクショを選択（スキップ可）</button>
                )}
                <input ref={conditionFileInputRef} type="file" accept="image/*" onChange={onSelectConditionImage} className="hidden" />
              </div>

              {/* 現状伝えて・1件訴求 専用: 探した現状（🌟より前に置く1文） */}
              {isSituationMode && (
                <div className="rounded-2xl border border-[#c5cae9] bg-[#f5f6ff] p-3">
                  <p className="mb-1.5 text-xs font-bold text-[#3949ab]">📋 探した現状（物件カードの前に1文）</p>
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {SITUATION_PRESETS.map((p) => (
                      <button
                        key={p.kind}
                        type="button"
                        onClick={() => setSituationKind(p.kind)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                          situationKind === p.kind
                            ? "border-transparent bg-[#3949ab] text-white"
                            : "border-[#c5cae9] bg-white text-[#5c6bc0]"
                        }`}
                      >{p.chip}</button>
                    ))}
                  </div>
                  <p className="mb-2 text-[10px] leading-snug text-[#7986cb]">
                    {SITUATION_PRESETS.find((p) => p.kind === situationKind)?.desc}
                  </p>
                  {situationKind === "custom" ? (
                    <textarea
                      value={situationNote}
                      onChange={(e) => setSituationNote(e.target.value)}
                      rows={2}
                      placeholder="例: 新着で3件だけ出ましたが、その中で1件だけご条件に合いました"
                      className="w-full resize-none rounded-xl border border-[#c5cae9] px-3 py-2 text-[13px] outline-none focus:border-[#3949ab] placeholder:text-[#9fa8da]"
                    />
                  ) : (
                    <input
                      type="text"
                      value={situationArea}
                      onChange={(e) => setSituationArea(e.target.value)}
                      placeholder="探したエリア（任意）例: 大国町・本町・堺筋本町周辺全域"
                      className="w-full rounded-xl border border-[#c5cae9] px-3 py-2 text-[13px] outline-none focus:border-[#3949ab] placeholder:text-[#9fa8da]"
                    />
                  )}
                  {situationKind !== "custom" && !situationArea.trim() && (
                    <p className="mt-1 text-[10px] text-[#9fa8da]">未入力なら会話の希望条件からエリアを書きます</p>
                  )}
                </div>
              )}

              {/* ②物件資料 */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <p className="text-xs font-bold text-[#54656f]">② 物件資料</p>
                  <button
                    type="button"
                    onClick={() => setIsNewArrival(prev => !prev)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                      isNewArrival
                        ? "border-transparent text-white"
                        : "border-[#d1d7db] bg-white text-[#90a4ae]"
                    }`}
                    style={isNewArrival ? { background: "linear-gradient(135deg, #059669, #10b981)" } : {}}
                  >新着</button>
                </div>
                {imagePreview ? (
                  <div className="relative overflow-hidden rounded-2xl border border-[#d1d7db]">
                    <img src={imagePreview} alt="物件" className="max-h-36 w-full cursor-zoom-in object-contain" onClick={() => setZoomImage(imagePreview)} />
                    <button
                      onClick={() => { setImageFile(null); setImagePreview(""); setPreview(""); if (fileInputRef.current) fileInputRef.current.value = ""; }}
                      className="absolute right-2 top-2 rounded-full bg-black/50 px-3 py-1 text-xs text-white"
                    >変更</button>
                  </div>
                ) : null}
                {zoomImage ? (
                  <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/85 p-2" onClick={() => setZoomImage("")}>
                    <img src={zoomImage} alt="物件資料（拡大）" className="max-h-full max-w-full object-contain" style={{ touchAction: "pinch-zoom" }} />
                    <button onClick={() => setZoomImage("")} className="absolute right-3 top-3 rounded-full bg-white/90 px-3 py-1 text-sm font-bold text-[#111]">✕ 閉じる</button>
                  </div>
                ) : null}
                {imagePreview ? null : (
                  <button
                    onClick={() => askAttach("rec")}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-blue-200 py-5 text-sm font-semibold text-[#2196F3] hover:bg-blue-50"
                  >🏠 物件資料を選択</button>
                )}
                {imagePreview ? null : attachChooser("rec")}
                <input ref={fileInputRef} type="file" accept="image/*" onChange={onSelectImage} className="hidden" />
                {/* 2026-10-28 竹内さん #18: AIX ツール（売上サポの物件一覧）から1件選んで物件資料にセット（ブレインが決めた物件に先にチェック・NEXT_PUBLIC_AIX_TOOL_PICK=on） */}
                {aixToolPickOn(process.env.NEXT_PUBLIC_AIX_TOOL_PICK) && conversationId && (
                  <PickupListImport conversationId={conversationId} single label="📋 AIX ツールから選択" preferName={brainPickName} openNonce={toolOpenRec}
                    onAdd={(picked) => { const x = picked[0]; if (!x) return; setToolPick(x); onSelectImage({ target: { files: [x.file] } } as unknown as React.ChangeEvent<HTMLInputElement>); setPreview(""); }} />
                )}
              </div>

              {/* ③室内イメージURL（任意） */}
              <div>
                <p className="mb-1 text-xs font-bold text-[#54656f]">
                  ③ 室内イメージURL <span className="font-normal text-[#90a4ae]">（任意）</span>
                </p>
                <input
                  type="url"
                  value={propertyImageUrl}
                  onChange={(e) => setPropertyImageUrl(e.target.value)}
                  placeholder="https://suumo.jp/..."
                  className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                />
                {propertyImageUrl.trim() && (
                  <p className="mt-1 text-[10px] text-[#8696a0]">
                    送信時に「（室内イメージ）」として別メッセージで自動送信されます
                  </p>
                )}
              </div>

              {/* ④見積書（任意） */}
              <div>
                <p className="mb-1 text-xs font-bold text-[#54656f]">
                  ④ 見積書 <span className="font-normal text-[#90a4ae]">（任意・物件資料と一緒に送る場合）</span>
                </p>
                {recommendEstimatePreview ? (
                  <div className="relative overflow-hidden rounded-2xl border border-[#d1d7db]">
                    <img src={recommendEstimatePreview} alt="見積書" className="max-h-36 w-full object-contain" />
                    <button
                      onClick={() => { setRecommendEstimateFile(null); setRecommendEstimatePreview(""); if (recommendEstimateInputRef.current) recommendEstimateInputRef.current.value = ""; }}
                      className="absolute right-2 top-2 rounded-full bg-black/50 px-3 py-1 text-xs text-white"
                    >変更</button>
                  </div>
                ) : (
                  <button
                    onClick={() => recommendEstimateInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#d1d7db] py-3 text-sm font-semibold text-[#90a4ae] hover:bg-[#f5f6f7]"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                    見積書を追加する（スキップ可）
                  </button>
                )}
                <input
                  ref={recommendEstimateInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setRecommendEstimateFile(f);
                    sentStepRef.current = {}; // ② 添付ファイルが変わったら送信済みステップをリセット
                    const reader = new FileReader();
                    reader.onload = () => setRecommendEstimatePreview(String(reader.result ?? ""));
                    reader.readAsDataURL(f);
                  }}
                  className="hidden"
                />
              </div>
            </div>
          ) : actionType === "property_send" ? (
            /* 物件ピックアップした: モード選択 + カレンダー自動取得 + 複数画像 + 退去予定メモ */
            <div className="mb-4 flex flex-col gap-3">
              {/* 紐付け済み顧客条件 */}
              {linkedCustomer && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                  <div className="mb-1 flex items-center gap-1.5">
                    <span className="text-xs font-bold text-emerald-600">🔗 紐付け済み</span>
                    <span className="text-xs text-emerald-600">{linkedCustomer.name}</span>
                  </div>
                  <pre className="whitespace-pre-wrap text-xs text-[#111b21] font-sans leading-5">{linkedCustomer.conditions}</pre>
                </div>
              )}
              {/* 物件画像（複数） */}
              <div>
                <p className="mb-1 text-xs font-bold text-[#54656f]">
                  物件画像 <span className="font-normal text-[#90a4ae]">（複数選択可・任意）</span>
                </p>
                {sendImagePreviews.length > 0 && (
                  <div className="mb-2 grid grid-cols-3 gap-2">
                    {sendImagePreviews.map((src, i) => (
                      <div key={i} className="relative overflow-hidden rounded-xl border border-[#d1d7db] aspect-square">
                        <img src={src} alt={`物件${i + 1}`} className="h-full w-full object-cover" />
                        <button
                          onClick={() => removeSendImage(i)}
                          className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-[10px] text-white"
                        >✕</button>
                      </div>
                    ))}
                  </div>
                )}
                <button
                  onClick={() => askAttach("send")}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-blue-200 py-3 text-sm font-semibold text-[#2196F3] hover:bg-blue-50"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" /></svg>
                  {sendImagePreviews.length > 0 ? `追加する（現在${sendImagePreviews.length}枚）` : "物件画像を追加する（スキップ可）"}
                </button>
                {attachChooser("send")}
                <input ref={sendFileInputRef} type="file" accept="image/*" multiple onChange={onSelectSendImages} className="hidden" />
                <ZumenZipImport onAdd={addSendImageFiles} />
                <PickupListImport conversationId={conversationId} openNonce={toolOpenSend} {...(aixToolPickOn(process.env.NEXT_PUBLIC_AIX_TOOL_PICK) ? { label: "📋 AIX ツールから選択", preferName: brainPickName } : {})} onAdd={(picked) => { setAddedPickups((prev) => [...prev, ...picked]); addSendImageFiles(picked.map((x) => x.file)); }} />
              </div>
              {/* モード選択 */}
              <div>
                <p className="mb-1.5 text-xs font-bold text-[#54656f]">送るモードを選択</p>
                {prefillTag("sendMode", sendMode)}
                <div className="flex flex-col gap-2 mb-2">
                  {(sendMode === null || sendMode === "normal") && (
                    <button
                      onClick={() => { setSendMode(sendMode === "normal" ? null : "normal"); setPreview(""); }}
                      className={`w-full rounded-full py-2.5 text-sm font-bold transition-all ${
                        sendMode === "normal"
                          ? "bg-[#1565C0] text-white shadow-sm"
                          : "border border-[#d1d7db] bg-white text-[#54656f]"
                      }`}
                    >
                      新規物件
                    </button>
                  )}
                  {(sendMode === null || sendMode === "new_arrival") && (
                    <button
                      onClick={() => { setSendMode(sendMode === "new_arrival" ? null : "new_arrival"); setPreview(""); }}
                      className={`w-full rounded-full py-2.5 text-sm font-bold transition-all ${
                        sendMode === "new_arrival"
                          ? "bg-[#FF6F00] text-white shadow-sm"
                          : "border border-[#d1d7db] bg-white text-[#54656f]"
                      }`}
                    >
                      新着物件
                    </button>
                  )}
                  {(sendMode === null || sendMode === "widen") && (
                    <button
                      onClick={async () => {
                        if (sendMode === "widen") {
                          setSendMode(null);
                          setPreview("");
                          setDetectingExpanded(false);
                          return;
                        }
                        setSendMode("widen");
                        setPreview("");
                        setSendExpandedConds(new Set());
                        const msgs = (recentMessages ?? []).slice(-20);
                        if (msgs.length > 0 || customerConditions) {
                          setDetectingExpanded(true);
                          try {
                            const res = await fetch("/api/aix/detect-expanded-conditions", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                recent_messages: msgs,
                                customer_conditions: customerConditions ?? "",
                              }),
                              signal: AbortSignal.timeout(9_000),
                            });
                            if (res.ok) {
                              const data = await res.json() as { expanded?: string[] };
                              if (Array.isArray(data.expanded) && data.expanded.length > 0) {
                                setSendExpandedConds(new Set(data.expanded));
                              }
                            }
                          } catch {
                            // detection failed — staff selects manually
                          } finally {
                            setDetectingExpanded(false);
                          }
                        }
                      }}
                      className={`w-full rounded-full py-2.5 text-sm font-bold transition-all ${
                        sendMode === "widen"
                          ? "bg-[#F57C00] text-white shadow-sm"
                          : "border border-[#d1d7db] bg-white text-[#54656f]"
                      }`}
                    >
                      条件を広げた
                    </button>
                  )}
                  {sendMode === "new_arrival" && (
                    <button
                      onClick={() => setNewArrivalApply(prev => !prev)}
                      className={`rounded-full px-4 py-2.5 text-sm font-bold transition-all ${
                        newArrivalApply
                          ? "bg-[#06c755] text-white shadow-sm"
                          : "border border-[#d1d7db] bg-white text-[#54656f]"
                      }`}
                    >
                      申込み誘導
                    </button>
                  )}
                </div>
              </div>
              {/* 内覧提案トグル */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIncludeCalendar(prev => !prev)}
                  className={`flex-1 py-2 rounded-xl text-sm font-medium transition-colors ${
                    includeCalendar
                      ? "bg-blue-100 text-blue-700 hover:bg-blue-200"
                      : "bg-gray-200 text-gray-500"
                  }`}
                >
                  {includeCalendar ? "✅ 内覧提案あり" : "内覧提案を省略"}
                </button>
              </div>
              {/* 条件を広げたモード: チップを直接表示（自動検出中はローディング表示） */}
              {sendMode === "widen" && (
                <div className="flex flex-wrap gap-2 items-center">
                  {detectingExpanded ? (
                    <span className="text-[12px] text-[#F57C00] animate-pulse px-1">条件を検出中...</span>
                  ) : (
                    (["家賃", "礼金", "築年数", "地域", "初期費用"] as const).map((cond) => {
                      const selected = sendExpandedConds.has(cond);
                      return (
                        <button
                          key={cond}
                          onClick={() => {
                            setSendExpandedConds(prev => {
                              const next = new Set(prev);
                              if (next.has(cond)) next.delete(cond); else next.add(cond);
                              return next;
                            });
                            setPreview("");
                          }}
                          className={`rounded-full border px-4 py-1.5 text-[13px] font-bold transition-colors ${selected ? "border-orange-500 bg-orange-500 text-white" : "border-[#d1d7db] bg-white text-[#555]"}`}
                        >{cond}</button>
                      );
                    })
                  )}
                </div>
              )}
              {/* カレンダー自動取得（削除済み: 旧内覧誘導モード用） */}
              {false && (
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <p className="text-xs font-bold text-[#54656f]">📅 内覧可能な時間帯（自動計算）</p>
                    <button
                      onClick={() => setIncludeCalendar(prev => !prev)}
                      className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition-all ${
                        includeCalendar
                          ? "bg-[#f0f2f5] text-[#54656f]"
                          : "bg-[#2196F3] text-white"
                      }`}
                    >
                      {includeCalendar ? "日程なしにする" : "日程なし（タップで戻す）"}
                    </button>
                  </div>
                  {!includeCalendar && (
                    <div className="rounded-xl bg-[#f0f2f5] px-3 py-2 text-xs text-[#8696a0]">内覧可能日はメッセージに含まれません</div>
                  )}
                  {includeCalendar && calendarLoading ? (
                    <div className="flex items-center gap-2 rounded-xl bg-[#f0f2f5] px-3 py-2.5 text-sm text-[#8696a0]">
                      <span className="inline-block animate-spin">⏳</span>
                      <span>カレンダー読み込み中...</span>
                    </div>
                  ) : includeCalendar ? (
                    <div className="flex flex-col gap-1.5">
                      {calendarDays.length > 0 ? calendarDays.map((d, i) => (
                        <div key={i} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs ${
                          d.fullyBooked ? "bg-red-50" : "bg-emerald-50"
                        }`}>
                          <span className={`font-bold flex-shrink-0 ${d.fullyBooked ? "text-red-500" : "text-emerald-700"}`}>
                            {d.label}
                          </span>
                          {d.fullyBooked ? (
                            <span className="text-red-400">案内不可（予定詰まり）</span>
                          ) : (
                            <input
                              type="text"
                              value={editableCalendarSlots[i] ?? ""}
                              onChange={(e) => {
                                const v = e.target.value;
                                setEditableCalendarSlots(prev => {
                                  const next = [...prev];
                                  next[i] = v;
                                  return next;
                                });
                              }}
                              className="flex-1 min-w-0 bg-transparent text-emerald-700 outline-none text-xs"
                              placeholder="11:00〜14:00"
                            />
                          )}
                        </div>
                      )) : (
                        <div className="rounded-xl bg-[#f0f2f5] px-3 py-2 text-xs text-[#8696a0]">取得できませんでした</div>
                      )}
                    </div>
                  ) : null}
                  <p className="mt-1 text-[10px] text-[#8696a0]">calendar_events＋screening予定を合算・AIが自動アナウンスします</p>
                </div>
              ) /* end false */}
              {/* 退去予定・案内できない物件 */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-bold text-[#54656f]">退去予定・案内できない物件</p>
                  <button
                    onClick={handleVacatingCheck}
                    disabled={vacatingCheckLoading || sendImagePreviews.length === 0}
                    className="flex items-center gap-1.5 rounded-full bg-[#ff6b35] px-3 py-1 text-[11px] font-bold text-white disabled:opacity-40 active:opacity-70"
                  >
                    {vacatingCheckLoading ? (
                      <><span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />{vacatingCheckProgress ? `${vacatingCheckProgress}枚目確認中` : "確認中"}</>
                    ) : "退去確認"}
                  </button>
                </div>
                {/* 構造化リスト（退去確認ボタン後に表示） */}
                {vacatingProperties.length > 0 && (
                  <div className="mb-2 flex flex-col gap-1.5">
                    {vacatingProperties.map((p, i) => (
                      <div key={i} className="flex items-center gap-2 rounded-xl border border-[#ffccbc] bg-[#fff3f0] px-2.5 py-2">
                        <input
                          value={p.name}
                          onChange={(e) => {
                            const updated = vacatingProperties.map((x, idx) => idx === i ? { ...x, name: e.target.value } : x);
                            setVacatingProperties(updated);
                            syncVacatingNote(updated);
                          }}
                          className="min-w-0 flex-1 bg-transparent text-[12px] text-[#111b21] outline-none"
                          placeholder="物件名"
                        />
                        {p.editingDate ? (
                          <input
                            value={p.moveOut}
                            autoFocus
                            onChange={(e) => {
                              const updated = vacatingProperties.map((x, idx) => idx === i ? { ...x, moveOut: e.target.value } : x);
                              setVacatingProperties(updated);
                              syncVacatingNote(updated);
                            }}
                            onBlur={() => {
                              const updated = vacatingProperties.map((x, idx) => idx === i ? { ...x, editingDate: false } : x);
                              setVacatingProperties(updated);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                const updated = vacatingProperties.map((x, idx) => idx === i ? { ...x, editingDate: false } : x);
                                setVacatingProperties(updated);
                              }
                            }}
                            className="w-24 shrink-0 rounded-lg border border-[#ff8a65] bg-white px-2 py-0.5 text-[12px] text-[#bf360c] outline-none"
                            placeholder="退去日"
                          />
                        ) : (
                          <button
                            onClick={() => {
                              const updated = vacatingProperties.map((x, idx) => idx === i ? { ...x, editingDate: true } : x);
                              setVacatingProperties(updated);
                            }}
                            className="shrink-0 rounded-lg bg-[#ffccbc] px-2 py-0.5 text-[12px] font-bold text-[#bf360c]"
                          >
                            {p.moveOut || "日程未定"}
                          </button>
                        )}
                        <button
                          onClick={() => {
                            const updated = vacatingProperties.filter((_, idx) => idx !== i);
                            setVacatingProperties(updated);
                            syncVacatingNote(updated);
                          }}
                          className="shrink-0 text-[#8696a0] text-[14px] leading-none"
                        >×</button>
                      </div>
                    ))}
                    <button
                      onClick={() => {
                        const updated = [...vacatingProperties, { name: "", moveOut: "", editingDate: false }];
                        setVacatingProperties(updated);
                      }}
                      className="self-start pl-1 text-[11px] text-[#8696a0]"
                    >＋ 手動追加</button>
                  </div>
                )}
                {/* 退去確認前は何も表示しない（押したら1枚ずつ順番に読み取り結果が表示される） */}
                {vacatingProperties.length === 0 && !vacatingCheckLoading && (
                  <p className="text-[11px] text-[#b0bec5]">退去確認ボタンを押すと画像を1枚ずつ読み取ります</p>
                )}
              </div>

              {/* キーワード */}
              <div>
                <p className="mb-1 text-xs font-bold text-[#54656f]">
                  キーワード <span className="font-normal text-[#90a4ae]">（任意）</span>
                </p>
                <input
                  type="text"
                  value={sendKeyword}
                  onChange={(e) => { setSendKeyword(e.target.value); setPreview(""); }}
                  placeholder="例：築浅・南向き・ペット可 など"
                  className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                />
                <p className="mt-1 text-[10px] text-[#8696a0]">入力するとLINEの会話＋キーワードをもとにAIが文を生成します</p>
              </div>
            </div>
          ) : actionType === "application_push" ? (
            /* 申込へ！: 申込誘導 / 申込確定 2分割 */
            <div className="mb-4 flex flex-col gap-3">
              {/* モード選択ボタン (2×2グリッド) */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => { setAppSubMode("push"); setPreview(""); setAppConfirmImagePreview(""); setAppConfirmExtractLoading(false); setAppFormatLivingType(null); setAppFormatGuarantorType(null); }}
                  className={`rounded-2xl border-2 px-2 py-3 text-center transition-all ${
                    appSubMode === "push" ? "border-[#1565C0] bg-blue-50" : "border-[#e9edef] bg-[#f8f9fa]"
                  }`}
                >
                  <div className="text-[11px] font-bold text-[#1565C0]">📋 申込誘導</div>
                  <div className="mt-0.5 text-[8px] text-[#8696a0]">後押しメッセージ</div>
                </button>
                <button
                  onClick={() => {
                    setAppSubMode("confirm");
                    setPreview("");
                    setAiDraft("");
                    let detected = appPropertyName.trim();
                    if (!detected) {
                      const staffMsgs = (recentMessages || []).filter(m => m.sender === "staff").reverse();
                      for (const msg of staffMsgs) {
                        const m = msg.text.match(/^【(.+?)】/);
                        if (m) { detected = m[1].trim(); break; }
                      }
                    }
                    if (detected) setAppPropertyName(detected);
                  }}
                  className={`rounded-2xl border-2 px-2 py-3 text-center transition-all ${
                    appSubMode === "confirm" ? "border-emerald-500 bg-emerald-50" : "border-[#e9edef] bg-[#f8f9fa]"
                  }`}
                >
                  <div className="text-[11px] font-bold text-emerald-600">✅ 申込確定</div>
                  <div className="mt-0.5 text-[8px] text-[#8696a0]">確定のご連絡</div>
                </button>
                <button
                  onClick={() => { setAppSubMode("format"); setAppFormatLivingType(coResidentPreset()); setAppFormatGuarantorType(null); setPreview(""); }}
                  className={`rounded-2xl border-2 px-2 py-3 text-center transition-all ${
                    appSubMode === "format" ? "border-purple-500 bg-purple-50" : "border-[#e9edef] bg-[#f8f9fa]"
                  }`}
                >
                  <div className="text-[11px] font-bold text-purple-600">📄 フォーマット</div>
                  <div className="mt-0.5 text-[8px] text-[#8696a0]">申込書を送る</div>
                </button>
                <button
                  onClick={() => { setAppSubMode("docs_request"); setPreview(""); setAiDraft(""); setAppConfirmImagePreview(""); setAppConfirmExtractLoading(false); setAppFormatLivingType(null); setAppFormatGuarantorType(null); }}
                  className={`rounded-2xl border-2 px-2 py-3 text-center transition-all ${
                    appSubMode === "docs_request" ? "border-orange-500 bg-orange-50" : "border-[#e9edef] bg-[#f8f9fa]"
                  }`}
                >
                  <div className="text-[11px] font-bold text-orange-600">🔖 書類依頼</div>
                  <div className="mt-0.5 text-[8px] text-[#8696a0]">不足書類の確認・依頼</div>
                </button>
              </div>

              {/* 申込確定: 物件名（自動検出・修正可）＋物件資料読み込み */}
              {appSubMode === "confirm" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                      物件名 <span className="font-normal text-[#90a4ae]">（自動検出・修正可）</span>
                    </label>
                    {prefillTag("appPropertyName", appPropertyName)}
                    <input
                      type="text"
                      value={appPropertyName}
                      onChange={(e) => setAppPropertyName(e.target.value)}
                      placeholder="例：マルシェ九条 402号室"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-emerald-400 placeholder:text-[#8696a0]"
                    />
                  </div>
                  {/* 2026-09-16 竹内（カイナ事例）: お部屋がまだ決まっていない時は候補の号室を入れて聞く形にする */}
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                      候補の号室 <span className="font-normal text-[#90a4ae]">（お部屋がまだ決まっていない時だけ・「・」で区切る）</span>
                    </label>
                    <input
                      type="text"
                      value={appRoomChoices}
                      onChange={(e) => { setAppRoomChoices(e.target.value); setPreview(""); }}
                      placeholder="例：1303・906・506"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-emerald-400 placeholder:text-[#8696a0]"
                    />
                    <p className="mt-1 text-[10px] text-[#8696a0]">
                      {appRoomChoices.trim()
                        ? "「現在募集の〇部屋の中で(…)お部屋は何号室で審査かけさせていただきましょうか！！」と聞く形で作ります"
                        : "空のままなら、決まったお部屋でお申込みする文を作ります"}
                    </p>
                  </div>
                  {/* 物件資料から物件名を読み込む */}
                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-[#54656f]">
                      物件資料から読み込む <span className="font-normal text-[#90a4ae]">（物件名が不明な場合）</span>
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => confirmImageInputRef.current?.click()}
                        className="flex items-center gap-1.5 rounded-xl border border-[#d1d7db] bg-[#f8f9fa] px-3 py-2 text-xs text-[#54656f] transition hover:bg-[#e9edef]"
                      >
                        <span>📎</span>
                        <span>物件資料を選択</span>
                      </button>
                      {appConfirmExtractLoading && (
                        <span className="text-[11px] text-[#8696a0]">物件名を読み取り中...</span>
                      )}
                      {appConfirmImagePreview && !appConfirmExtractLoading && (
                        <img src={appConfirmImagePreview} className="h-10 w-10 rounded-lg object-cover border border-[#d1d7db]" alt="物件資料" />
                      )}
                    </div>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      ref={confirmImageInputRef}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleConfirmImageUpload(f);
                        e.target.value = "";
                      }}
                    />
                  </div>
                </div>
              )}

              {/* 申込フォーマット: 入居形態・保証人タイプ */}
              {appSubMode === "format" && (
                <div className="flex flex-col gap-3">
                  {/* 単独 / 同居 */}
                  <div>
                    <p className="mb-2 text-xs font-bold text-[#54656f]">入居形態を選択 <span className="text-red-400">*</span></p>
                    {coResidentDetected.value === "unknown" ? (
                      <p className="mb-2 rounded-lg bg-orange-50 px-2 py-1.5 text-[11px] font-semibold text-orange-700">同居人の有無が会話・条件から分かりません → お客様に確認して選んでください（申込のフォーマットの形が変わります）</p>
                    ) : (
                      <p className="mb-2 text-[11px] text-[#2E7D32]">会話・条件の「{coResidentDetected.evidence}」から {coResidentDetected.value === "shared" ? "同居あり" : "単独"} を選んであります（違う時は選び直してください）</p>
                    )}
                    <div className="flex gap-2">
                      {([
                        { key: "single", label: "単独", sub: "同居人なし" },
                        { key: "shared", label: "同居あり", sub: "同居人記入欄を追加" },
                      ] as const).map((p) => (
                        <button
                          key={p.key}
                          onClick={() => { setAppFormatLivingType(p.key); setPreview(""); }}
                          className={`flex-1 rounded-2xl border-2 px-4 py-3 text-left transition-all ${
                            appFormatLivingType === p.key ? "border-purple-400 bg-purple-50" : "border-[#e9edef] bg-[#f8f9fa]"
                          }`}
                        >
                          <span className={`mr-2 inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border-2 ${
                            appFormatLivingType === p.key ? "border-purple-500 bg-purple-500" : "border-[#d1d7db]"
                          }`}>
                            {appFormatLivingType === p.key && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                          </span>
                          <span className="text-[13px] font-bold text-[#111b21]">{p.label}</span>
                          <div className="mt-0.5 text-[10px] text-[#8696a0]">{p.sub}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                  {/* 緊急連絡先 / 連帯保証人 */}
                  <div>
                    <p className="mb-2 text-xs font-bold text-[#54656f]">保証人タイプを選択 <span className="text-red-400">*</span></p>
                    <div className="flex gap-2">
                      {([
                        { key: "emergency", label: "緊急連絡先", sub: "電話のみ・支払い義務なし" },
                        { key: "guarantor", label: "連帯保証人", sub: "実印+印鑑証明・支払い義務あり" },
                      ] as const).map((p) => (
                        <button
                          key={p.key}
                          onClick={() => { setAppFormatGuarantorType(p.key); setPreview(""); }}
                          className={`flex-1 rounded-2xl border-2 px-4 py-3 text-left transition-all ${
                            appFormatGuarantorType === p.key ? "border-purple-400 bg-purple-50" : "border-[#e9edef] bg-[#f8f9fa]"
                          }`}
                        >
                          <span className={`mr-2 inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border-2 ${
                            appFormatGuarantorType === p.key ? "border-purple-500 bg-purple-500" : "border-[#d1d7db]"
                          }`}>
                            {appFormatGuarantorType === p.key && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                          </span>
                          <span className="text-[13px] font-bold text-[#111b21]">{p.label}</span>
                          <div className="mt-0.5 text-[10px] text-[#8696a0]">{p.sub}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* 書類依頼: 説明 */}
              {appSubMode === "docs_request" && (
                <div className="rounded-xl bg-orange-50 border border-orange-200 px-4 py-3">
                  <p className="text-[12px] font-bold text-orange-700 mb-1">🔖 書類依頼メッセージを生成します</p>
                  <p className="text-[11px] text-orange-600 leading-relaxed">
                    直近の会話から申込フォームの受信状況・本人確認書類（表裏2枚）の到着状況を自動判断し、不足している書類の依頼文を生成します。
                  </p>
                </div>
              )}

              {/* 申込誘導: 既存フォーム */}
              {appSubMode === "push" && (
                <>
                  {/* 物件名（任意） */}
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                      物件名 <span className="font-normal text-[#90a4ae]">（任意）</span>
                    </label>
                    {prefillTag("appPropertyName", appPropertyName)}
                    <input
                      type="text"
                      value={appPropertyName}
                      onChange={(e) => setAppPropertyName(e.target.value)}
                      placeholder="例：プレサンス心斎橋ブライト"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                    />
                  </div>
                  {/* 見積書送信済み自動検出 */}
                  {(() => {
                    const staffMsgs = (recentMessages || []).filter(m => m.sender === "staff").slice(-15);
                    const hasEstimate = staffMsgs.some(m => /見積|御見積|初期費用/.test(m.text));
                    return (
                      <div className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs ${
                        hasEstimate ? "bg-emerald-50 text-emerald-700" : "bg-[#f0f2f5] text-[#8696a0]"
                      }`}>
                        <span>{hasEstimate ? "✓" : "−"}</span>
                        <span className="font-semibold">
                          {hasEstimate ? "見積書送信済み（直近メッセージより検出）" : "見積書未送信（見積書のくだりは省略されます）"}
                        </span>
                      </div>
                    );
                  })()}
                  {/* 申込パターン選択 */}
                  <div>
                    <p className="mb-2 text-xs font-bold text-[#54656f]">申込パターンを選択</p>
                    <div className="flex flex-col gap-2">
                      {([
                        { key: "simple",    label: "シンプル申込",  sub: "内覧済み・検討中の方へ申込みを後押し",   color: "emerald" },
                        { key: "scheduled", label: "退去予定",      sub: "内覧不可・先にお申込みでお部屋確保",     color: "orange"  },
                        { key: "hold_view", label: "部屋抑えて内覧", sub: "申込で30日間確保→その状態でご内覧",    color: "blue"    },
                      ] as const).map((p) => (
                        <button
                          key={p.key}
                          onClick={() => { setAppPushType(p.key); setPreview(""); setAppAppealPoints([]); }}
                          className={`flex items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left transition-all ${
                            appPushType === p.key
                              ? p.color === "emerald" ? "border-emerald-400 bg-emerald-50"
                              : p.color === "orange"  ? "border-orange-400 bg-orange-50"
                              :                         "border-blue-400 bg-blue-50"
                              : "border-[#e9edef] bg-[#f8f9fa]"
                          }`}
                        >
                          <span className={`flex h-5 w-5 items-center justify-center rounded-full border-2 flex-shrink-0 ${
                            appPushType === p.key
                              ? p.color === "emerald" ? "border-emerald-500 bg-emerald-500"
                              : p.color === "orange"  ? "border-orange-500 bg-orange-500"
                              :                         "border-blue-500 bg-blue-500"
                              : "border-[#d1d7db]"
                          }`}>
                            {appPushType === p.key && <span className="h-2 w-2 rounded-full bg-white" />}
                          </span>
                          <div>
                            <div className="text-[13px] font-bold text-[#111b21]">{p.label}</div>
                            <div className="text-[10px] text-[#8696a0]">{p.sub}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                  {/* 訴求ポイント選択（シンプル申込・部屋抑えて内覧のみ） */}
                  {(appPushType === "simple" || appPushType === "hold_view") && (
                    <div>
                      <p className="mb-2 text-xs font-bold text-[#54656f]">
                        訴求ポイントを選択
                        <span className="ml-1 font-normal text-[#90a4ae]">（複数可）</span>
                      </p>
                      <div className="flex gap-2 flex-wrap">
                        {(["部屋の条件", "初期費用", "家賃"] as const).map((pt) => (
                          <button
                            key={pt}
                            onClick={() => setAppAppealPoints(prev =>
                              prev.includes(pt) ? prev.filter(p => p !== pt) : [...prev, pt]
                            )}
                            className={`rounded-full border-2 px-3 py-1.5 text-xs font-bold transition-all ${
                              appAppealPoints.includes(pt)
                                ? "border-purple-400 bg-purple-50 text-purple-700"
                                : "border-[#e9edef] bg-[#f8f9fa] text-[#54656f]"
                            }`}
                          >
                            {pt}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {/* 退去予定日（退去予定選択時のみ） */}
                  {appPushType === "scheduled" && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                        退去予定日 <span className="font-normal text-[#90a4ae]">（任意）</span>
                      </label>
                      <input
                        type="text"
                        value={appMoveOutDate}
                        onChange={(e) => setAppMoveOutDate(e.target.value)}
                        placeholder="例：7月末、8月1日"
                        className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          ) : actionType === "property_check_result" && isMgmtCheck ? (
            /* 管理会社に確認した: パターン選択不要・日付選択またはテキスト入力で生成 */
            <div className="mb-4 flex flex-col gap-3">
              <div className="flex items-center gap-2 rounded-2xl border-2 border-teal-400 bg-teal-50 px-4 py-3">
                <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-teal-500 bg-teal-500 flex-shrink-0">
                  <span className="h-2 w-2 rounded-full bg-white" />
                </span>
                <div>
                  <div className="text-[13px] font-bold text-[#111b21]">
                    {checkVia === "about" && aboutLabelOf(checkPattern ?? "") ? `物件について：${aboutLabelOf(checkPattern ?? "")}` : checkPattern === "nearby_parking" ? "近隣の月極駐車場を確認した" : checkPattern === "owner_other" ? "オーナーに確認した（その他）" : checkPattern === "room_vacancies" ? "物件について：募集号室について" : checkPattern === "sent_equipment" ? "物件について：設備について" : checkPattern === "mgmt_screening" ? <>{SCREENING_BUTTON}：{screeningTopicLabel(screeningTopic) ?? "審査内容を選んでください"}</> : <>管理会社に確認した：{checkPattern === "mgmt_application_status" ? "申込状況について" : checkPattern === "mgmt_contract_terms" ? "契約の条件について" : checkPattern === "mgmt_rent_negotiation" ? "家賃の交渉について" : checkPattern === "mgmt_surroundings" ? "周辺の様子について" : checkPattern === "mgmt_parking" && parkingKind === "bike" ? "バイク置き場" : checkPattern === "vacate_date" ? "退去予定日" : checkPattern === "mgmt_move_in" ? "入居可能日" : checkPattern === "mgmt_proxy" ? "代理契約" : checkPattern === "mgmt_two_person" ? "二人入居" : checkPattern === "mgmt_occupant" ? "入居者の条件（お子様・年齢）" : checkPattern === "mgmt_room_hold" ? "お部屋止め" : checkPattern === "mgmt_floor_color" ? "床の色" : checkPattern === "mgmt_lifeline" ? "ライフライン" : checkPattern === "mgmt_guarantor" ? "保証会社（審査面）" : checkPattern === "mgmt_company" ? "管理会社について" : checkPattern === "mgmt_parking" ? "駐車場" : checkPattern === "mgmt_pet" ? "ペット飼育" : checkPattern === "mgmt_equipment" ? "設備" : checkPattern === "mgmt_availability" ? "募集状況" : "初期費用"}</>}
                  </div>
                  <div className="text-[10px] text-[#8696a0]">確認内容を入力するだけでAIが報告文を作成します</div>
                </div>
              </div>

              {/* 2026-12-08 作業員L2: 物件について の中の選び肢（募集号室について／設備について）。入口は今のメニューのまま・ここで切り替える */}
              {checkVia === "about" && checkPattern && aboutPatternHas(ABOUT_PATTERNS, checkPattern, pickerMoveOn) && (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap gap-2">
                    {ABOUT_MAIN_CHOICES.map(({ key, label }) => (
                      <button key={key} type="button" onClick={() => { setCheckVia("about"); setCheckPattern(key as typeof checkPattern); setPreview(""); }}
                        className="rounded-xl border px-3 py-2 text-xs font-bold transition"
                        style={checkPattern === key ? { border: "2px solid #6D4C41", background: "#6D4C4114", color: "#6D4C41" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}>{label}</button>
                    ))}
                    <button type="button" onClick={() => setAboutOtherOpen((v) => !v)}
                      className="rounded-xl border px-3 py-2 text-xs font-bold transition"
                      style={aboutOtherOpen || aboutOtherChoices.some((c) => c.key === checkPattern) ? { border: "2px solid #6D4C41", background: "#6D4C4114", color: "#6D4C41" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}>その他物件の事 {aboutOtherOpen ? "▲" : "▼"}</button>
                  </div>
                  {(aboutOtherOpen || aboutOtherChoices.some((c) => c.key === checkPattern)) && (
                    <div className="flex flex-wrap gap-2">
                      {aboutOtherChoices.map(({ key, label }) => (
                        <button key={key} type="button" onClick={() => { setCheckVia("about"); setCheckPattern(key as typeof checkPattern); setPreview(""); }}
                          className="rounded-xl border px-3 py-1.5 text-[11px] font-bold transition"
                          style={checkPattern === key ? { border: "2px solid #6D4C41", background: "#6D4C4114", color: "#6D4C41" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}>{label}</button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {/* 2026-12-10 作業員L2: 物件について：入居日について（現況・退去予定・入居可能時期。物件の資料から先入れ） */}
              {checkPattern === "about_move_in" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件名 <span className="text-red-400">*</span></p>
                    {prefillTag("aboutPropName", aboutPropName)}
                    <input type="text" value={aboutPropName} onChange={(e) => { setAboutPropName(e.target.value); setPreview(""); }}
                      placeholder="例: レジュールアッシュ梅田AXIA"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]" />
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">号室 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    <input type="text" value={aboutRoomNo} onChange={(e) => { setAboutRoomNo(e.target.value); setPreview(""); }}
                      placeholder="例: 503"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]" />
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">現況 <span className="text-red-400">*</span></p>
                    {prefillTag("aboutStatus", aboutStatus ?? "")}
                    <div className="flex gap-2">
                      {ABOUT_MOVE_IN_STATUSES.map((st) => (
                        <button key={st} type="button" onClick={() => { setAboutStatus(st); setPreview(""); }}
                          className="flex-1 rounded-xl border py-2 text-xs font-bold transition"
                          style={aboutStatus === st ? { border: "2px solid #6D4C41", background: "#6D4C4114", color: "#6D4C41" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}>{st}</button>
                      ))}
                    </div>
                  </div>
                  {aboutStatus && aboutStatus !== "空室" && (
                    <div>
                      <p className="mb-1 text-xs font-bold text-[#54656f]">退去予定日 <span className="font-normal text-[#90a4ae]">（分かれば）</span></p>
                      {prefillTag("aboutVacateDate", aboutVacateDate)}
                      <input type="text" value={aboutVacateDate} onChange={(e) => { setAboutVacateDate(e.target.value); setPreview(""); }}
                        placeholder="例：12月末日"
                        className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]" />
                    </div>
                  )}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">入居可能時期 <span className="text-red-400">*</span></p>
                    {prefillTag("aboutTiming", aboutTiming)}
                    <input type="text" value={aboutTiming} onChange={(e) => { setAboutTiming(e.target.value); setPreview(""); }}
                      placeholder="例：即入居可・2026年12月下旬・相談"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]" />
                  </div>
                </div>
              )}
              {/* 退去予定日: 日付ピッカー */}
              {checkPattern === "vacate_date" && (
                <div>
                  <p className="mb-2 text-xs font-bold text-[#54656f]">退去予定日を選択</p>
                  <div className="relative">
                    <input
                      type="date"
                      onChange={(e) => {
                        if (!e.target.value) return;
                        const d = new Date(e.target.value + "T00:00:00");
                        const m = d.getMonth() + 1;
                        const day = d.getDate();
                        const dateStr = `${m}月${day}日`;
                        setInputText("退去予定日：" + dateStr);
                        setPreview("");
                      }}
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400"
                      style={{ colorScheme: "light" }}
                    />
                  </div>
                </div>
              )}

              {/* 管理会社確認: 入居可能日 専用UI */}
              {checkPattern === "mgmt_move_in" && (
                <div className="flex flex-col gap-3">
                  {/* 物件資料スクショOCR */}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">
                      物件資料スクショ <span className="font-normal text-[#90a4ae]">（任意・物件名を自動入力）</span>
                    </p>
                    <input
                      ref={mgmtMoveInImageInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setMgmtMoveInImageFile(file);
                        setPreview("");
                        const reader = new FileReader();
                        reader.onload = (ev) => setMgmtMoveInImagePreview(ev.target?.result as string);
                        reader.readAsDataURL(file);
                        setMoveInOcrLoading(true);
                        try {
                          const base64 = await new Promise<string>((resolve, reject) => {
                            const r2 = new FileReader();
                            r2.onload = () => resolve((r2.result as string).split(",")[1]);
                            r2.onerror = () => reject(new Error("読み込み失敗"));
                            r2.readAsDataURL(file);
                          });
                          const res = await fetch("/api/aix/viewing-guide", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "ocr_name", image: { base64, mediaType: file.type } }),
                          });
                          const data = await res.json() as { ok?: boolean; propertyName?: string; roomNumber?: string };
                          if (data.propertyName) setMoveInPropName(data.propertyName);
                          if (data.roomNumber) setMoveInRoomNo(data.roomNumber);
                        } catch (err) {
                          console.error("[AixModal] mgmt_move_in OCR失敗:", err);
                        }
                        setMoveInOcrLoading(false);
                      }}
                    />
                    {mgmtMoveInImagePreview ? (
                      <div className="relative inline-block">
                        <img src={mgmtMoveInImagePreview} className="h-24 w-auto rounded-xl object-cover border border-[#d1d7db]" />
                        <button
                          onClick={() => { setMgmtMoveInImageFile(null); setMgmtMoveInImagePreview(""); }}
                          className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] text-white"
                        >×</button>
                        <button
                          onClick={() => mgmtMoveInImageInputRef.current?.click()}
                          className="absolute bottom-1 right-1 rounded-md bg-black/50 px-1.5 py-0.5 text-[10px] text-white"
                        >変更</button>
                      </div>
                    ) : (
                      <button
                        onClick={() => mgmtMoveInImageInputRef.current?.click()}
                        className="flex items-center gap-1.5 rounded-xl bg-[#f0f2f5] px-3 py-2 text-xs text-[#54656f]"
                      >
                        <span>＋ 画像を選択</span>
                      </button>
                    )}
                    {moveInOcrLoading && <p className="mt-1 text-[11px] text-teal-600">物件名を読み取り中...</p>}
                  </div>

                  {/* 物件名 */}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件名 <span className="text-red-400">*</span></p>
                    {prefillTag("moveInPropName", moveInPropName)}
                    <input
                      type="text"
                      value={moveInPropName}
                      onChange={(e) => { setMoveInPropName(e.target.value); setPreview(""); }}
                      placeholder="例: レジュールアッシュ梅田AXIA"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]"
                    />
                  </div>

                  {/* 号室 */}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">号室 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    <input
                      type="text"
                      value={moveInRoomNo}
                      onChange={(e) => { setMoveInRoomNo(e.target.value); setPreview(""); }}
                      placeholder="例: 206"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]"
                    />
                  </div>

                  {/* 退去予定日 */}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">退去予定日 <span className="text-red-400">*</span></p>
                    <input
                      type="text"
                      value={moveInVacateDate}
                      onChange={(e) => { setMoveInVacateDate(e.target.value); setPreview(""); }}
                      placeholder="例: 7月20日、8月1日"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]"
                    />
                  </div>

                  {/* 入居可能月 + 旬 */}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">入居可能月 <span className="text-red-400">*</span></p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={moveInMonth}
                        onChange={(e) => { setMoveInMonth(e.target.value); setPreview(""); }}
                        placeholder="例: 8月"
                        className="flex-1 rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]"
                      />
                      {(["上旬", "中旬", "下旬"] as const).map((p) => (
                        <button
                          key={p}
                          onClick={() => { setMoveInPeriod(moveInPeriod === p ? null : p); setPreview(""); }}
                          className={`rounded-xl border-2 px-3 py-2 text-xs font-bold transition ${
                            moveInPeriod === p
                              ? "border-teal-400 bg-teal-50 text-teal-700"
                              : "border-[#e9edef] text-[#54656f]"
                          }`}
                        >{p}</button>
                      ))}
                    </div>
                  </div>

                  {/* 申込誘導 / 内覧誘導 ボタン（AI生成） */}
                  {moveInPropName.trim() && moveInVacateDate.trim() && moveInMonth.trim() && moveInPeriod && (
                    <div className="flex flex-col gap-2 pt-1">
                      {(["申込誘導", "内覧誘導"] as const).map((mode) => (
                        <button
                          key={mode}
                          onClick={() => {
                            moveInGuidanceTypeRef.current = mode === "申込誘導" ? "申込" : "内覧";
                            setError("");
                            void generate();
                          }}
                          className={`w-full rounded-2xl py-3 text-sm font-bold text-white transition ${
                            mode === "申込誘導"
                              ? "bg-[#7C3AED] hover:bg-[#6D28D9]"
                              : "bg-teal-600 hover:bg-teal-700"
                          }`}
                        >
                          {mode === "申込誘導" ? "申込誘導 文章を作成" : "内覧誘導 文章を作成"}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 初期費用: サブパターン選択 */}
              {checkPattern === "mgmt_initial_cost" && (
                <div>
                  <p className="mb-2 text-xs font-bold text-[#54656f]">パターンを選択 <span className="text-red-400">*</span></p>
                  <div className="flex flex-col gap-2">
                    {([
                      { key: "estimate", label: "見積書おくる", sub: "条件確認した・見積書を送る" },
                      { key: "negotiation", label: "管理会社交渉", sub: "交渉した結果を報告する" },
                    ] as const).map(({ key, label, sub }) => (
                      <button
                        key={key}
                        onClick={() => { setMgmtCostType(key); setInputText(""); setPreview(""); }}
                        className={`flex items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left transition-all ${
                          mgmtCostType === key
                            ? "border-teal-400 bg-teal-50"
                            : "border-[#e9edef] bg-[#f8f9fa]"
                        }`}
                      >
                        <div>
                          <div className={`text-[13px] font-bold ${mgmtCostType === key ? "text-teal-700" : "text-[#111b21]"}`}>{label}</div>
                          <div className="text-[10px] text-[#8696a0]">{sub}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 駐車場確認専用: 有無・料金・空き状況 */}
              {checkPattern === "mgmt_parking" && (
                <div className="flex flex-col gap-3">
                  {/* 2026-10-20 竹内さん（P1 95d3831d）: 駐車場／バイク置き場（同じピッカーの中で選ぶ） */}
                  <div className="flex gap-2">
                    {([["car", "🚗 駐車場"], ["bike", "🛵 バイク置き場"]] as const).map(([key, label]) => (
                      <button key={key} onClick={() => { setParkingKind(key); setPreview(""); }}
                        className="flex-1 rounded-xl border py-2 text-xs font-bold transition"
                        style={parkingKind === key ? { border: "2px solid #546E7A", background: "#546E7A14", color: "#546E7A" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                      >{label}</button>
                    ))}
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-bold text-[#54656f]">{parkingKind === "bike" ? "バイク置き場" : "駐車場"}の有無 <span className="text-red-400">*</span></p>
                    <div className="flex gap-2">
                      {(["あり", "なし"] as const).map((v) => (
                        <button
                          key={v}
                          onClick={() => { setMgmtParkingAvailability(v); setPreview(""); }}
                          className={`flex-1 rounded-xl border-2 py-2.5 text-xs font-bold transition ${
                            mgmtParkingAvailability === v
                              ? "border-teal-400 bg-teal-50 text-teal-700"
                              : "border-[#e9edef] bg-[#f8f9fa] text-[#9CA3AF]"
                          }`}
                        >
                          {parkingKind === "bike" ? (v === "あり" ? "🛵 バイク置き場あり" : "バイク置き場なし") : v === "あり" ? "🚗 駐車場あり" : "駐車場なし"}
                        </button>
                      ))}
                    </div>
                  </div>
                  {mgmtParkingAvailability === "あり" && (
                    <>
                      <div>
                        <p className="mb-1 text-xs font-bold text-[#54656f]">料金 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                        <input
                          type="text"
                          value={mgmtParkingFee}
                          onChange={(e) => { setMgmtParkingFee(e.target.value); setPreview(""); }}
                          placeholder="例：月3,000円"
                          className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]"
                        />
                      </div>
                      <div>
                        <p className="mb-1 text-xs font-bold text-[#54656f]">空き状況 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                        <div className="flex gap-1.5">
                          {(["空きあり", "空きなし", "要確認"] as const).map((v) => (
                            <button
                              key={v}
                              onClick={() => { setMgmtParkingVacancy(prev => prev === v ? null : v); setPreview(""); }}
                              className={`flex-1 rounded-xl border py-2 text-[11px] font-semibold transition ${
                                mgmtParkingVacancy === v
                                  ? "border-teal-400 bg-teal-50 text-teal-700"
                                  : "border-[#E5E7EB] text-[#9CA3AF]"
                              }`}
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">補足 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    <textarea
                      value={inputText}
                      onChange={(e) => { setInputText(e.target.value); setPreview(""); }}
                      placeholder="例：屋根付き、縦列2台目まで可 等"
                      rows={2}
                      className="w-full resize-none rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                    />
                  </div>
                </div>
              )}

              {/* 近隣月極駐車場確認専用: 駐車場名・距離・月額料金・空き状況 */}
              {checkPattern === "nearby_parking" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">駐車場名 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    <input
                      type="text"
                      value={nearbyParkingName}
                      onChange={(e) => { setNearbyParkingName(e.target.value); setPreview(""); }}
                      placeholder="例：パーク竹田"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]"
                    />
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件からの距離 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    <input
                      type="text"
                      value={nearbyParkingDistance}
                      onChange={(e) => { setNearbyParkingDistance(e.target.value); setPreview(""); }}
                      placeholder="例：徒歩3分"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]"
                    />
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">月額料金 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    <input
                      type="text"
                      value={nearbyParkingFee}
                      onChange={(e) => { setNearbyParkingFee(e.target.value); setPreview(""); }}
                      placeholder="例：月8,000円"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]"
                    />
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-bold text-[#54656f]">空き状況 <span className="text-red-400">*</span></p>
                    <div className="flex gap-1.5">
                      {(["空きあり", "空きなし", "要確認"] as const).map((v) => (
                        <button
                          key={v}
                          onClick={() => { setNearbyParkingVacancy(v); setPreview(""); }}
                          className={`flex-1 rounded-xl border-2 py-2.5 text-xs font-bold transition ${
                            nearbyParkingVacancy === v
                              ? "border-teal-400 bg-teal-50 text-teal-700"
                              : "border-[#e9edef] bg-[#f8f9fa] text-[#9CA3AF]"
                          }`}
                        >
                          {v === "空きあり" ? "🚗 空きあり" : v}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">補足 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    <textarea
                      value={inputText}
                      onChange={(e) => { setInputText(e.target.value); setPreview(""); }}
                      placeholder="例：屋根なし、砂利敷き、2台目相談可 等"
                      rows={2}
                      className="w-full resize-none rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                    />
                  </div>
                </div>
              )}

              {/* ペット飼育確認専用: 可否・条件 */}
              {checkPattern === "mgmt_pet" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-2 text-xs font-bold text-[#54656f]">ペット飼育の可否 <span className="text-red-400">*</span></p>
                    <div className="flex gap-1.5">
                      {(["可", "不可", "相談可"] as const).map((v) => (
                        <button
                          key={v}
                          onClick={() => { setMgmtPetPolicy(v); setPreview(""); }}
                          className={`flex-1 rounded-xl border-2 py-2.5 text-xs font-bold transition ${
                            mgmtPetPolicy === v
                              ? "border-teal-400 bg-teal-50 text-teal-700"
                              : "border-[#e9edef] bg-[#f8f9fa] text-[#9CA3AF]"
                          }`}
                        >
                          {v === "可" ? "🐾 可" : v}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">条件 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    <input
                      type="text"
                      value={mgmtPetCondition}
                      onChange={(e) => { setMgmtPetCondition(e.target.value); setPreview(""); }}
                      placeholder="例：小型犬のみ・敷金1ヶ月追加 等"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-teal-400 placeholder:text-[#8696a0]"
                    />
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">補足 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    <textarea
                      value={inputText}
                      onChange={(e) => { setInputText(e.target.value); setPreview(""); }}
                      placeholder="例：2匹目は要相談、猫は不可 等"
                      rows={2}
                      className="w-full resize-none rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                    />
                  </div>
                </div>
              )}

              {/* 募集状況確認専用: 2択（募集している / 募集終了した） */}
              {checkPattern === "mgmt_availability" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-2 text-xs font-bold text-[#54656f]">募集状況 <span className="text-red-400">*</span></p>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => { setMgmtAvailabilityStatus("available"); setPreview(""); }}
                        className={`flex-1 rounded-xl border-2 py-2.5 text-xs font-bold transition ${
                          mgmtAvailabilityStatus === "available"
                            ? "border-green-500 bg-green-50 text-green-700"
                            : "border-[#e9edef] bg-[#f8f9fa] text-[#9CA3AF]"
                        }`}
                      >募集している</button>
                      <button
                        onClick={() => { setMgmtAvailabilityStatus("ended"); setPreview(""); }}
                        className={`flex-1 rounded-xl border-2 py-2.5 text-xs font-bold transition ${
                          mgmtAvailabilityStatus === "ended"
                            ? "border-red-400 bg-red-50 text-red-600"
                            : "border-[#e9edef] bg-[#f8f9fa] text-[#9CA3AF]"
                        }`}
                      >募集終了した</button>
                    </div>
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">補足 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    <textarea
                      value={inputText}
                      onChange={(e) => { setInputText(e.target.value); setPreview(""); }}
                      placeholder="例：申込はまだ入っていない、今週中なら先行申込可 等"
                      rows={2}
                      className="w-full resize-none rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                    />
                  </div>
                </div>
              )}

              {/* テキスト入力（初期費用は見積書以外で表示、保証会社確認・駐車場・ペット・入居可能日・他パターンは条件付き表示） */}
              {((checkPattern !== "mgmt_initial_cost" && checkPattern !== "mgmt_guarantor" && checkPattern !== "mgmt_parking" && checkPattern !== "mgmt_pet" && checkPattern !== "mgmt_availability" && checkPattern !== "nearby_parking" && checkPattern !== "mgmt_move_in" && checkPattern !== "mgmt_proxy" && checkPattern !== "mgmt_two_person" && checkPattern !== "mgmt_occupant" && checkPattern !== "mgmt_room_hold" && checkPattern !== "mgmt_floor_color" && checkPattern !== "mgmt_lifeline" && checkPattern !== "room_vacancies" && checkPattern !== "sent_equipment" && checkPattern !== "about_move_in") || mgmtCostType === "negotiation") && (
                <div>
                  <p className="mb-1 text-xs font-bold text-[#54656f]">
                    {checkPattern === "vacate_date" ? "または直接入力・補足" : checkPattern === "mgmt_equipment" ? "確認した設備状況" : checkPattern === "mgmt_company" ? "管理会社の名前（連絡先を伝える時は連絡先も）" : checkPattern === "mgmt_screening" ? "管理会社・保証会社に確認した結果・必要書類（空欄なら「気に入ったお部屋なら審査はかけてみることが出来ます」の基本の考え方で返します）" : checkPattern === "mgmt_contract_terms" ? "確認した契約の条件（金額・期間は聞いた文字のまま）" : checkPattern === "mgmt_surroundings" ? "確認した様子（見た・聞いたまま）" : (checkPattern === "mgmt_application_status" || checkPattern === "mgmt_rent_negotiation") ? "補足（任意）" : "確認した内容"}
                    {(checkPattern === "mgmt_initial_cost" || checkPattern === "mgmt_equipment" || checkPattern === "mgmt_company" || checkPattern === "mgmt_contract_terms" || checkPattern === "mgmt_surroundings") && <span className="text-red-400 ml-1">*</span>}
                  </p>
                  <textarea
                    value={inputText}
                    onChange={(e) => { setInputText(e.target.value); setPreview(""); }}
                    placeholder={
                      checkPattern === "vacate_date" ? "例：退去予定日：7月31日退去確定"
                      : checkPattern === "mgmt_equipment" ? "例：エアコン・給湯器新品、追い焚き付き、独立洗面台あり 等"
                      : checkPattern === "mgmt_company" ? "例：株式会社〇〇（資料の元付業者・管理会社の欄のとおりに）"
                      : checkPattern === "mgmt_screening" ? "例：保証人なしでも保証会社のみで審査可能。必要書類は身分証・収入証明"
                      : checkPattern === "mgmt_contract_terms" ? "例：1年未満の解約は賃料1ヶ月分の違約金、クリーニング代 33,000円"
                      : checkPattern === "mgmt_rent_negotiation" ? "例：来月入居ならという条件付き"
                      : checkPattern === "mgmt_surroundings" ? "例：南向きで午後まで日が入る。前の道は車通りが少なく夜も静か"
                      : checkPattern === "mgmt_application_status" ? "例：1番手の方は今週中に審査結果が出る予定"
                      : "例：礼金なし交渉成功、または礼金交渉できなかった等"
                    }
                    rows={2}
                    className="w-full resize-none rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                  />
                  <p className="mt-1 text-[10px] text-[#8696a0]">
                    {checkPattern === "vacate_date"
                      ? "退去日を選ぶとAIが内覧可能時期も自動で計算します"
                      : checkPattern === "mgmt_equipment"
                      ? "確認した設備状況を入力してください（エアコン・給湯器・バス・トイレ等）"
                      : checkPattern === "mgmt_company"
                      ? "資料・管理会社で確かめた名前をそのまま入力してください（AI は名前を作りません・入力した文字のまま送ります）"
                      : checkPattern === "mgmt_screening"
                      ? "最後に「無事に審査通過するまで全力でサポートさせて頂きます😊！！」が必ず付きます"
                      : checkPattern === "mgmt_contract_terms"
                      ? "短期解約の違約金・退去時のクリーニング代・フリーレントなど、物件ごとに確かめた答えを入力してください"
                      : (checkPattern === "mgmt_application_status" || checkPattern === "mgmt_rent_negotiation")
                      ? "あれば入力してください（入れた事だけが文に入ります）"
                      : "交渉の結果を入力してください（例：礼金1→0に交渉成功）"}
                  </p>
                </div>
              )}

              {/* 2026-10-20 竹内さんの新しいピッカーの入力 */}
              {checkPattern === "mgmt_screening" && (
                <div>
                  <p className="mb-1.5 text-xs font-bold text-[#54656f]">審査内容</p>
                  <div className="flex flex-wrap gap-2">
                    {SCREENING_TOPIC_OPTIONS.filter((o) => o.value !== "guarantor").map((o) => (
                      <button key={o.value} onClick={() => { setScreeningTopic((p) => p === o.value ? null : o.value); setPreview(""); }}
                        className="rounded-xl border px-3 py-2 text-xs font-semibold transition"
                        style={screeningTopic === o.value ? { border: "2px solid #3949AB", background: "#3949AB14", color: "#3949AB" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                      >{o.label}</button>
                    ))}
                  </div>
                </div>
              )}
              {/* 2026-10-22 竹内さんの答え: 審査の結果について（結果はスタッフの選択のまま） */}
              {checkPattern === "mgmt_screening" && screeningTopic === "result" && (
                <div>
                  <p className="mb-1.5 text-xs font-bold text-[#54656f]">審査の結果</p>
                  <div className="grid grid-cols-3 gap-2">
                    {SCREENING_RESULT_OPTIONS.map((r) => (
                      <button key={r} onClick={() => { setScreeningResult((p) => p === r ? null : r); setPreview(""); }}
                        className="rounded-xl border py-2.5 text-xs font-semibold transition"
                        style={screeningResult === r ? { border: "2px solid #3949AB", background: "#3949AB14", color: "#3949AB" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                      >{r}</button>
                    ))}
                  </div>
                </div>
              )}
              {checkPattern === "mgmt_screening" && !(screeningTopic === "result" && screeningResult !== "審査中") && (
                <div>
                  <p className="mb-1.5 text-xs font-bold text-[#54656f]">審査の見込み <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                  <div className="grid grid-cols-2 gap-2">
                    {([["前向き", "審査に出せる（前向き）"], ["条件つき", "条件つきで出せる"], ["別の手", "別の保証会社・名義で進める"], ["厳しい", "厳しい"]] as const).map(([key, label]) => (
                      <button key={key} onClick={() => { setScreeningOutlook((p) => p === key ? null : key); setPreview(""); }}
                        className="rounded-xl border py-2.5 text-xs font-semibold transition"
                        style={screeningOutlook === key ? { border: "2px solid #546E7A", background: "#546E7A14", color: "#546E7A" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                      >{label}</button>
                    ))}
                  </div>
                </div>
              )}
              {checkPattern === "mgmt_application_status" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件名・号室 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    {prefillTag("mgmtGuarantorPropertyName", mgmtGuarantorPropertyName)}
                    <input type="text" value={mgmtGuarantorPropertyName} onChange={(e) => { setMgmtGuarantorPropertyName(e.target.value); setPreview(""); }}
                      placeholder="例：〇〇マンション 1302号室"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]" />
                  </div>
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-[#54656f]">ほかの方の申込 <span className="text-red-400">*</span></p>
                    <div className="flex gap-2">
                      {(["あり", "なし"] as const).map((key) => (
                        <button key={key} onClick={() => { setAppStatusHas(key); setPreview(""); }}
                          className="flex-1 rounded-xl border py-3 text-sm font-bold transition"
                          style={appStatusHas === key ? { border: "2px solid #546E7A", background: "#546E7A14", color: "#546E7A" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                        >{key === "あり" ? "申込あり" : "申込なし（1番手で申込める）"}</button>
                      ))}
                    </div>
                  </div>
                  {appStatusHas === "あり" && (
                    <>
                      <div>
                        <p className="mb-1.5 text-xs font-bold text-[#54656f]">先に入っている申込の数（お客様は {appStatusAhead + 1} 番手）</p>
                        <div className="flex gap-2">
                          {[1, 2, 3, 4].map((n) => (
                            <button key={n} onClick={() => { setAppStatusAhead(n); setPreview(""); }}
                              className="flex-1 rounded-xl border py-2.5 text-xs font-bold transition"
                              style={appStatusAhead === n ? { border: "2px solid #546E7A", background: "#546E7A14", color: "#546E7A" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                            >{n}件</button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="mb-1.5 text-xs font-bold text-[#54656f]">1番手の方の審査の状況</p>
                        <div className="flex gap-2">
                          {(["審査中", "審査待ち", "不明"] as const).map((key) => (
                            <button key={key} onClick={() => { setAppStatusFirst((p) => p === key ? null : key); setPreview(""); }}
                              className="flex-1 rounded-xl border py-2.5 text-xs font-semibold transition"
                              style={appStatusFirst === key ? { border: "2px solid #546E7A", background: "#546E7A14", color: "#546E7A" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                            >{key}</button>
                          ))}
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-[#54656f]">
                        <input type="checkbox" checked={appStatusNoSecond} onChange={(e) => { setAppStatusNoSecond(e.target.checked); setPreview(""); }} />
                        2番手のお申込を受け付けていないお部屋
                      </label>
                    </>
                  )}
                  <p className="text-[10px] text-[#8696a0]">結果 → 何番手か → 繰り上がりの仕組み → 申込への誘導（並行して探す提案）の順で作ります</p>
                </div>
              )}
              {checkPattern === "mgmt_surroundings" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-[#54656f]">確認した項目 <span className="font-normal text-[#90a4ae]">（任意・複数可）</span></p>
                    <div className="flex flex-wrap gap-2">
                      {["日当たり", "音・騒音", "周辺の様子"].map((key) => {
                        const on = surroundingsItems.includes(key);
                        return (
                          <button key={key} onClick={() => { setSurroundingsItems((p) => on ? p.filter((x) => x !== key) : [...p, key]); setPreview(""); }}
                            className="rounded-xl border px-3 py-2 text-xs font-semibold transition"
                            style={on ? { border: "2px solid #546E7A", background: "#546E7A14", color: "#546E7A" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                          >{key}</button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-[#54656f]">どこで確かめたか</p>
                    <div className="flex gap-2">
                      {([["現地", "現地で見た"], ["管理会社", "管理会社に聞いた"]] as const).map(([key, label]) => (
                        <button key={key} onClick={() => { setSurroundingsSource(key); setPreview(""); }}
                          className="flex-1 rounded-xl border py-2.5 text-xs font-semibold transition"
                          style={surroundingsSource === key ? { border: "2px solid #546E7A", background: "#546E7A14", color: "#546E7A" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                        >{label}</button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              {checkPattern === "mgmt_contract_terms" && (
                <div>
                  <p className="mb-1.5 text-xs font-bold text-[#54656f]">確認した項目 <span className="font-normal text-[#90a4ae]">（任意・複数可）</span></p>
                  <div className="flex flex-wrap gap-2">
                    {["短期解約の違約金", "退去時のクリーニング代", "フリーレント"].map((key) => {
                      const on = contractTermsItems.includes(key);
                      return (
                        <button key={key} onClick={() => { setContractTermsItems((p) => on ? p.filter((x) => x !== key) : [...p, key]); setPreview(""); }}
                          className="rounded-xl border px-3 py-2 text-xs font-semibold transition"
                          style={on ? { border: "2px solid #546E7A", background: "#546E7A14", color: "#546E7A" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                        >{key}</button>
                      );
                    })}
                  </div>
                </div>
              )}
              {checkPattern === "mgmt_rent_negotiation" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-[#54656f]">家賃の交渉の結果 <span className="text-red-400">*</span></p>
                    <div className="flex gap-2">
                      {([["下がった", "#2E7D32"], ["下がらなかった", "#C62828"]] as const).map(([key, color]) => (
                        <button key={key} onClick={() => { setRentNegotiationResult(key); setPreview(""); }}
                          className="flex-1 rounded-xl border py-3 text-sm font-bold transition"
                          style={rentNegotiationResult === key ? { border: "2px solid " + color, background: color + "14", color } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                        >{key}</button>
                      ))}
                    </div>
                  </div>
                  {rentNegotiationResult === "下がった" && (
                    <div>
                      <p className="mb-1 text-xs font-bold text-[#54656f]">交渉後の家賃 <span className="font-normal text-[#90a4ae]">（任意・聞いた文字のまま）</span></p>
                      <input type="text" value={rentAfter} onChange={(e) => { setRentAfter(e.target.value); setPreview(""); }}
                        placeholder="例：68,000円"
                        className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]" />
                    </div>
                  )}
                </div>
              )}
              {/* 2026-12-08 作業員L2（竹内さん 12/08 20:30・KB 379f3ca0）物件について→設備について */}
              {checkPattern === "sent_equipment" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">設備の名前 <span className="text-red-400 ml-1">*</span></p>
                    <input type="text" value={equipmentName} onChange={(e) => { setEquipmentName(e.target.value); setPreview(""); }}
                      placeholder="例：温水洗浄便座"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]" />
                    <p className="mt-1 text-[10px] text-[#8696a0]">お客様の問いから先に入れています（違えば直してください）</p>
                  </div>
                  <SentEquipmentRows
                    conversationId={conversationId}
                    answers={equipmentAnswers}
                    onChange={(key, v) => { setEquipmentAnswers((prev) => { const n = { ...prev }; if (v) n[key] = v; else delete n[key]; return n; }); setPreview(""); }}
                  />
                </div>
              )}
              {checkPattern === "room_vacancies" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件名 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    {prefillTag("mgmtGuarantorPropertyName", mgmtGuarantorPropertyName)}
                    <input type="text" value={mgmtGuarantorPropertyName} onChange={(e) => { setMgmtGuarantorPropertyName(e.target.value); setPreview(""); }}
                      placeholder="例：〇〇マンション"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]" />
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">募集中のお部屋（1行に1部屋）<span className="text-red-400 ml-1">*</span></p>
                    <textarea value={vacancyRows} onChange={(e) => { setVacancyRows(e.target.value); setPreview(""); }}
                      placeholder={"例：\n302号室 1K 68,000円\n505号室 1LDK 92,000円"}
                      rows={5}
                      className="w-full resize-none rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]" />
                    <p className="mt-1 text-[10px] text-[#8696a0]">募集一覧・物件ページで見たとおりに入力してください（号室・間取り・家賃は入力した文字のまま送ります・AI は使いません）</p>
                  </div>
                </div>
              )}

              {/* 代理契約について（2026-09-16 竹内・カイナ事例）: 入れるのは物件名と可否だけ・生成は「会話を合わせる」 */}
              {(checkPattern === "mgmt_proxy" || checkPattern === "mgmt_two_person") && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件名 <span className="font-normal text-[#90a4ae]">（複数は「・」で区切る）</span></p>
                    {prefillTag("mgmtGuarantorPropertyName", mgmtGuarantorPropertyName)}
                    <input
                      type="text"
                      value={mgmtGuarantorPropertyName}
                      onChange={(e) => { setMgmtGuarantorPropertyName(e.target.value); setPreview(""); }}
                      placeholder="例：アーバンフラッツ心斎橋"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                    />
                    <p className="mt-1 text-[10px] text-[#8696a0]">入力した物件名がそのまま文に入ります（未入力なら物件名に触れません）</p>
                  </div>
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-[#54656f]">{checkPattern === "mgmt_two_person" ? "二人入居" : "代理契約"} <span className="text-red-400">*</span></p>
                    <div className="flex gap-2">
                      {([
                        { key: "可能", label: "⭕️ 可能", color: "#2E7D32" },
                        { key: "不可", label: "❌ 不可", color: "#C62828" },
                      ] as const).map(({ key, label, color }) => (
                        <button
                          key={key}
                          onClick={() => { setProxyResult(key); setPreview(""); }}
                          className="flex-1 rounded-xl border py-3 text-sm font-bold transition"
                          style={proxyResult === key ? { border: `2px solid ${color}`, background: color + "14", color } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                        >{label}</button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* 入居者の条件について（2026-10-23 竹内さんの決定 2d860ddb）: 二人入居のピッカーに倣う。物件名＋お子様のご入居 可能／不可／条件あり＋条件（管理会社の回答のまま） */}
              {/* お部屋止めについて（2026-10-28 竹内さん #7・#27・型は KID 10/25 の手打ち）: 物件名＋申込可能／申込不可＋理由（管理会社の回答のまま） */}
              {checkPattern === "mgmt_room_hold" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件名 <span className="font-normal text-[#90a4ae]">（未入力なら「こちら」）</span></p>
                    {prefillTag("mgmtGuarantorPropertyName", mgmtGuarantorPropertyName)}
                    <input type="text" value={mgmtGuarantorPropertyName} onChange={(e) => { setMgmtGuarantorPropertyName(e.target.value); setPreview(""); }} placeholder="例：アーバンフラッツ心斎橋 502号室"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]" />
                  </div>
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-[#54656f]">お申込みでお部屋止め <span className="text-red-400">*</span></p>
                    <div className="flex gap-2">
                      {([{ key: "申込可能", label: "⭕️ 申込可能", color: "#2E7D32" }, { key: "申込不可", label: "❌ 申込不可", color: "#C62828" }] as const).map(({ key, label, color }) => (
                        <button key={key} onClick={() => { setRoomHoldResult(key); setPreview(""); }} className="flex-1 rounded-xl border py-3 text-sm font-bold transition"
                          style={roomHoldResult === key ? { border: `2px solid ${color}`, background: color + "14", color } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}>{label}</button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">理由（管理会社の回答のまま・任意）</p>
                    <input type="text" value={roomHoldReason} onChange={(e) => { setRoomHoldReason(e.target.value); setPreview(""); }} placeholder="例：11月末退去予定の為期間が長く"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]" />
                    <p className="mt-1 text-[10px] text-[#8696a0]">入力した理由がそのまま文に入ります（AI は理由を作りません）</p>
                  </div>
                </div>
              )}
              {/* 床の色について（2026-10-28 竹内さん #7・#27・型は 10/26 の手打ち「こちら床の色グレーとなります！！」） */}
              {checkPattern === "mgmt_floor_color" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件名 <span className="font-normal text-[#90a4ae]">（未入力なら「こちら」）</span></p>
                    {prefillTag("mgmtGuarantorPropertyName", mgmtGuarantorPropertyName)}
                    <input type="text" value={mgmtGuarantorPropertyName} onChange={(e) => { setMgmtGuarantorPropertyName(e.target.value); setPreview(""); }} placeholder="例：アーバンフラッツ心斎橋"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]" />
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">床の色 <span className="text-red-400">*</span></p>
                    <input type="text" value={floorColor} onChange={(e) => { setFloorColor(e.target.value); setPreview(""); }} placeholder="例：グレー"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]" />
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">補足（階・お部屋ごとの違い・任意）</p>
                    <input type="text" value={floorColorNote} onChange={(e) => { setFloorColorNote(e.target.value); setPreview(""); }} placeholder="例：偶数階のお部屋が白色、奇数階のお部屋がグレー"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]" />
                    <p className="mt-1 text-[10px] text-[#8696a0]">入力した色・補足がそのまま文に入ります（AI は色を作りません）</p>
                  </div>
                </div>
              )}
              {checkPattern === "mgmt_occupant" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件名 <span className="font-normal text-[#90a4ae]">（複数は「・」で区切る）</span></p>
                    {prefillTag("mgmtGuarantorPropertyName", mgmtGuarantorPropertyName)}
                    <input
                      type="text"
                      value={mgmtGuarantorPropertyName}
                      onChange={(e) => { setMgmtGuarantorPropertyName(e.target.value); setPreview(""); }}
                      placeholder="例：アーバンフラッツ心斎橋"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                    />
                    <p className="mt-1 text-[10px] text-[#8696a0]">入力した物件名がそのまま文に入ります（未入力なら物件名に触れません）</p>
                  </div>
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-[#54656f]">お子様のご入居 <span className="text-red-400">*</span></p>
                    <div className="flex gap-2">
                      {([
                        { key: "可能", label: "⭕️ 可能", color: "#2E7D32" },
                        { key: "条件あり", label: "🔶 条件あり", color: "#EF6C00" },
                        { key: "不可", label: "❌ 不可", color: "#C62828" },
                      ] as const).map(({ key, label, color }) => (
                        <button
                          key={key}
                          onClick={() => { setOccupantPolicy(key); setPreview(""); }}
                          className="flex-1 rounded-xl border py-3 text-sm font-bold transition"
                          style={occupantPolicy === key ? { border: `2px solid ${color}`, background: color + "14", color } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                        >{label}</button>
                      ))}
                    </div>
                  </div>
                  {occupantPolicy === "条件あり" && (
                    <div>
                      <p className="mb-1 text-xs font-bold text-[#54656f]">条件（管理会社の回答のまま） <span className="text-red-400">*</span></p>
                      <input
                        type="text"
                        value={occupantCondition}
                        onChange={(e) => { setOccupantCondition(e.target.value); setPreview(""); }}
                        placeholder="例：中学生以上のお子様／1階のお部屋のみ"
                        className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                      />
                      <p className="mt-1 text-[10px] text-[#8696a0]">入力した条件がそのまま文に入ります（AI は条件を作りません）</p>
                    </div>
                  )}
                </div>
              )}

              {/* ライフラインについて（2026-10-18 竹内さん 10/18）: 二人入居のピッカーに倣う。物件名＋指定の有無＋連絡先（管理会社に聞いた文字のまま） */}
              {checkPattern === "mgmt_lifeline" && (
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件名</p>
                    {prefillTag("mgmtGuarantorPropertyName", mgmtGuarantorPropertyName)}
                    <input
                      type="text"
                      value={mgmtGuarantorPropertyName}
                      onChange={(e) => { setMgmtGuarantorPropertyName(e.target.value); setPreview(""); }}
                      placeholder="例：アーバンフラッツ心斎橋"
                      className="w-full rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                    />
                    <p className="mt-1 text-[10px] text-[#8696a0]">入力した物件名がそのまま文に入ります（未入力なら物件名に触れません）</p>
                  </div>
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-[#54656f]">ライフラインの指定 <span className="text-red-400">*</span></p>
                    <div className="flex gap-2">
                      {([
                        { key: "指定なし", label: "指定なし", color: "#2E7D32" },
                        { key: "指定あり", label: "指定あり", color: "#1565C0" },
                      ] as const).map(({ key, label, color }) => (
                        <button
                          key={key}
                          onClick={() => { setLifelineDesignation(key); setPreview(""); }}
                          className="flex-1 rounded-xl border py-3 text-sm font-bold transition"
                          style={lifelineDesignation === key ? { border: `2px solid ${color}`, background: color + "14", color } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                        >{label}</button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">連絡先（電気・ガス・水道の会社と電話番号）{lifelineDesignation === "指定あり" && <span className="text-red-400 ml-1">*</span>}</p>
                    <textarea
                      value={lifelineContacts}
                      onChange={(e) => { setLifelineContacts(e.target.value); setPreview(""); }}
                      placeholder={"例：\n関西電力\n0800-777-8810\n\n大阪ガス\n0120-0-94817\n\n堺市水道局\n0570-02-1132"}
                      rows={6}
                      className="w-full resize-none rounded-xl border border-[#d1d7db] px-3 py-2.5 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                    />
                    <p className="mt-1 text-[10px] text-[#8696a0]">入力した連絡先は【ライフラインご連絡先】としてそのまま文の後ろに付きます（AI は会社名・電話番号を作りません）</p>
                  </div>
                </div>
              )}

              {/* mgmt共通: 申込誘導 / 内覧誘導ボタン（保証会社確認・入居可能日・代理契約は専用UIがあるため除外） */}
              {isMgmtCheck && checkPattern !== "mgmt_guarantor" && checkPattern !== "mgmt_move_in" && checkPattern !== "mgmt_proxy" && checkPattern !== "mgmt_two_person" && checkPattern !== "mgmt_occupant" && checkPattern !== "mgmt_room_hold" && checkPattern !== "mgmt_floor_color" && checkPattern !== "mgmt_lifeline" && checkPattern !== "mgmt_application_status" && (
                <div>
                  <p className="mb-1.5 text-xs font-bold text-[#54656f]">誘導（任意）</p>
                  <div className="flex gap-2">
                    {([{ key: "申込", label: "📝 申込誘導", color: "#7C3AED" }, { key: "内覧", label: "🏠 内覧誘導", color: "#0F766E" }] as const).map(({ key, label, color }) => (
                      <button
                        key={key}
                        onClick={() => { setMgmtGuidanceType(prev => prev === key ? null : key); setPreview(""); }}
                        className="flex-1 rounded-xl border py-2.5 text-xs font-semibold transition"
                        style={mgmtGuidanceType === key ? { border: `2px solid ${color}`, background: color + "14", color } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                      >{label}</button>
                    ))}
                  </div>
                </div>
              )}

              {/* 物件資料アップロード（保証会社確認・入居可能日以外の mgmt パターン共通・任意） */}
              {checkPattern !== "mgmt_guarantor" && checkPattern !== "mgmt_move_in" && (
                <div className="mt-1">
                  <p className="mb-1 text-xs font-bold text-[#54656f]">{checkPattern === "nearby_parking" ? "駐車場資料（任意）" : "物件資料（任意）"}</p>
                  <input
                    type="file"
                    accept="image/*"
                    ref={mgmtDocInputRef}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setMgmtDocImage(f);
                      const reader = new FileReader();
                      reader.onload = (ev) => setMgmtDocPreview(ev.target?.result as string);
                      reader.readAsDataURL(f);
                      setPreview("");
                    }}
                  />
                  {mgmtDocPreview ? (
                    <div className="relative inline-block">
                      <img src={mgmtDocPreview} className="h-24 w-auto rounded-xl object-cover border border-[#d1d7db]" />
                      <button
                        onClick={() => { setMgmtDocImage(null); setMgmtDocPreview(""); setPreview(""); }}
                        className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] text-white"
                      >×</button>
                    </div>
                  ) : (
                    <button
                      onClick={() => mgmtDocInputRef.current?.click()}
                      className="flex items-center gap-1.5 rounded-xl bg-[#f0f2f5] px-3 py-2 text-xs text-[#54656f]"
                    >
                      <span>＋ 画像を選択</span>
                    </button>
                  )}
                </div>
              )}

              {/* 保証会社確認専用: テキスト入力 + タイプ選択 + 任意添付 + 任意誘導 */}
              {checkPattern === "mgmt_guarantor" && (
                <div className="flex flex-col gap-3 mt-1">
                  {/* テキスト入力欄 */}
                  <div className="flex flex-col gap-2">
                    {prefillTag("mgmtGuarantorPropertyName", mgmtGuarantorPropertyName)}
                    <input
                      type="text"
                      placeholder="物件名（例: レジュールアッシュ梅田AXIA）"
                      value={mgmtGuarantorPropertyName}
                      onChange={e => { setMgmtGuarantorPropertyName(e.target.value); setPreview(""); }}
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm placeholder-[#9CA3AF] outline-none focus:border-[#546E7A]"
                    />
                    {prefillTag("mgmtGuarantorCompanyName", mgmtGuarantorCompanyName)}
                    <input
                      type="text"
                      placeholder="保証会社名（例: 株式会社日本トラストコーポレーション）"
                      value={mgmtGuarantorCompanyName}
                      onChange={e => { setMgmtGuarantorCompanyName(e.target.value); setPreview(""); }}
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm placeholder-[#9CA3AF] outline-none focus:border-[#546E7A]"
                    />
                    {/* 保証会社の種類 */}
                    <div className="flex gap-1.5">
                      {(["独立系", "信販系", "信用系", "不明"] as const).map(t => (   /* 2026-09-26 竹内さん: 種類は3つ（LICC系は信用系に統合）・信用系は信販系と別 */
                        <button
                          key={t}
                          onClick={() => { setMgmtGuarantorType(prev => prev === t ? "" : t); setPreview(""); }}
                          className={`flex-1 rounded-xl border py-2 text-[11px] font-semibold transition ${
                            mgmtGuarantorType === t
                              ? t === "独立系" ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                                : t === "信販系" ? "border-red-400 bg-red-50 text-red-700"
                                : t === "信用系" ? "border-amber-400 bg-amber-50 text-amber-700"
                                : "border-[#546E7A] bg-[#ECEFF1] text-[#546E7A]"
                              : "border-[#E5E7EB] text-[#9CA3AF]"
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 物件資料アップロード（任意・読み取りで自動入力） */}
                  <div>
                    <p className="mb-1 text-[10px] text-[#8696a0]">📎 物件資料（任意・読み取りで自動入力）</p>
                    <input
                      type="file"
                      accept="image/*"
                      ref={mgmtDocInputRef}
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        setMgmtDocImage(f);
                        const reader = new FileReader();
                        reader.onload = ev => setMgmtDocPreview(ev.target?.result as string);
                        reader.readAsDataURL(f);
                        setPreview("");
                      }}
                    />
                    {mgmtDocPreview ? (
                      <div className="flex items-center gap-2">
                        <div className="relative">
                          <img src={mgmtDocPreview} className="h-16 w-auto rounded-xl object-cover border" />
                          <button
                            onClick={() => { setMgmtDocImage(null); setMgmtDocPreview(""); setPreview(""); }}
                            className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] text-white"
                          >×</button>
                        </div>
                        {/* 読み取りボタン */}
                        <button
                          onClick={async () => {
                            if (!mgmtDocImage || mgmtDocOcrLoading) return;
                            setMgmtDocOcrLoading(true);
                            try {
                              const fd = new FormData();
                              fd.append("file", mgmtDocImage);
                              const res = await fetch("/api/extract-guarantor-info", { method: "POST", body: fd });
                              if (!res.ok) throw new Error(`HTTP ${res.status}`);
                              const ocrData = await res.json() as { ok?: boolean; property_name?: string; company_name?: string; guarantor_type?: string; error?: string };
                              if (!ocrData.ok) throw new Error(ocrData.error ?? "読み取り失敗");
                              if (ocrData.property_name) setMgmtGuarantorPropertyName(ocrData.property_name);
                              if (ocrData.company_name) setMgmtGuarantorCompanyName(ocrData.company_name);
                              // 旧の「LICC系」が返っても信用系として受ける（2026-09-26 種類は3つ）
                              const ocrType = ocrData.guarantor_type ? parseGuarantorTypeJa(ocrData.guarantor_type) : null;
                              if (ocrType) setMgmtGuarantorType(guarantorTypeJa(ocrType));
                            } catch (err) {
                              console.error("[AixModal] OCR error:", err);
                              setError("OCRの読み取りに失敗しました。手動で入力してください。");
                            } finally { setMgmtDocOcrLoading(false); }
                          }}
                          disabled={mgmtDocOcrLoading}
                          className="flex items-center gap-1 rounded-xl bg-[#546E7A] px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                        >
                          {mgmtDocOcrLoading ? "読み取り中..." : "🔍 読み取る"}
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => mgmtDocInputRef.current?.click()}
                        className="flex items-center gap-1.5 rounded-xl bg-[#f0f2f5] px-3 py-2 text-xs text-[#54656f]"
                      >
                        ＋ 物件資料を添付
                      </button>
                    )}
                  </div>

                  {/* 誘導方向（任意） */}
                  <div>
                    <p className="mb-1 text-[10px] text-[#8696a0]">誘導方向（任意・選択しない場合は報告のみ）</p>
                    <div className="flex gap-2">
                      {(["apply", "viewing"] as const).map(t => (
                        <button
                          key={t}
                          onClick={() => { setMgmtGuarantorPushType(prev => prev === t ? null : t); setPreview(""); }}
                          className={`flex-1 rounded-xl border py-2.5 text-xs font-semibold transition ${
                            mgmtGuarantorPushType === t
                              ? "border-[#546E7A] bg-[#ECEFF1] text-[#37474F]"
                              : "border-[#E5E7EB] text-[#9CA3AF]"
                          }`}
                        >
                          {t === "apply" ? "📝 申込誘導" : "🏠 内覧誘導"}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : actionType === "property_check_result" ? (
            /* 物件確認した: パターン選択 + 任意画像 */
            <div className="mb-4 flex flex-col gap-3">
              <div>
                <p className="mb-2 text-xs font-bold text-[#54656f]">確認結果を選択</p>
                <div className="flex flex-col gap-2">
                  {([
                    { key: "available",       label: "物件あった",           sub: "入居可能",                       color: "emerald" },
                    { key: "alternative",     label: "別の部屋が募集してた", sub: "満室だが代替あり",               color: "blue"    },
                    { key: "unavailable",     label: "物件なかった",         sub: "満室・空きなし",                 color: "orange"  },
                    { key: "exclusive",       label: "専任物件だった",       sub: "専任のためご紹介不可",           color: "red"     },
                    { key: "move_in_date",    label: "入居日確認した",       sub: "退去日から入居可能日を計算送信", color: "purple"  },
                    { key: "interior_photo",  label: "室内写真を確認した",   sub: "写真またはURLをお客さんに送る",  color: "pink"    },
                    { key: "other_room_check", label: "別の部屋について確認した", sub: "同じ建物の別室を確認",       color: "teal"    },
                  ] as const).filter((p) =>
                    /* 選択済みなら選択した項目のみ表示（未選択・リスト外の値なら全表示） */
                    !(["available", "alternative", "unavailable", "exclusive", "move_in_date", "interior_photo", "other_room_check"] as string[]).includes(checkPattern ?? "") || p.key === checkPattern
                  ).map((p) => (
                    <button
                      key={p.key}
                      onClick={() => {
                        setCheckPattern(p.key);
                        setPreview("");
                        // パターン切替時に旧パターンの下書きを破棄（「会話を合わせる」で古い base_message が使われるバグ防止）
                        setAiDraft("");
                        setShowCheckCalendar(false);
                        setCheckViewingContinue(false); setViewingContinueAuto(false); viewingAutoAppliedRef.current = false; setCheckPropRoomCounts(Array(CHECK_MAX_PROPS).fill(null));
                        if (p.key !== "exclusive") {
                          setExclusiveImageFile(null);
                          setExclusivePropName("");
                          setExclusiveRoomNo("");
                        }
                        if (p.key !== "unavailable") {
                          setCheckUnavailablePropName("");
                        }
                        if (p.key !== "other_room_check") {
                          setOtherRoomPropertyName("");
                          setOtherRoomImagePreview("");
                          setOtherRoomStatus(null);
                        }
                      }}
                      className={`flex items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left transition-all ${
                        checkPattern === p.key
                          ? p.color === "emerald" ? "border-emerald-400 bg-emerald-50"
                          : p.color === "blue"    ? "border-blue-400 bg-blue-50"
                          : p.color === "purple"  ? "border-purple-400 bg-purple-50"
                          : p.color === "pink"    ? "border-pink-400 bg-pink-50"
                          : p.color === "teal"    ? "border-teal-400 bg-teal-50"
                          : p.color === "red"     ? "border-red-400 bg-red-50"
                          :                         "border-orange-400 bg-orange-50"
                          : "border-[#e9edef] bg-[#f8f9fa]"
                      }`}
                    >
                      <span className={`flex h-5 w-5 items-center justify-center rounded-full border-2 flex-shrink-0 ${
                        checkPattern === p.key
                          ? p.color === "emerald" ? "border-emerald-500 bg-emerald-500"
                          : p.color === "blue"    ? "border-blue-500 bg-blue-500"
                          : p.color === "purple"  ? "border-purple-500 bg-purple-500"
                          : p.color === "pink"    ? "border-pink-500 bg-pink-500"
                          : p.color === "teal"    ? "border-teal-500 bg-teal-500"
                          : p.color === "red"     ? "border-red-500 bg-red-500"
                          :                         "border-orange-500 bg-orange-500"
                          : "border-[#d1d7db]"
                      }`}>
                        {checkPattern === p.key && <span className="h-2 w-2 rounded-full bg-white" />}
                      </span>
                      <div>
                        <div className="text-[13px] font-bold text-[#111b21]">{p.label}</div>
                        <div className="text-[10px] text-[#8696a0]">{p.sub}</div>
                      </div>
                    </button>
                  ))}
                  {/* 選択済み: 変更するボタンで再選択可能に */}
                  {(["available", "alternative", "unavailable", "exclusive", "move_in_date", "interior_photo", "other_room_check"] as string[]).includes(checkPattern ?? "") && (
                    <button
                      onClick={() => {
                        setCheckPattern(null);
                        setPreview("");
                        setShowCheckCalendar(false);
                        setCheckViewingContinue(false); setViewingContinueAuto(false); viewingAutoAppliedRef.current = false; setCheckPropRoomCounts(Array(CHECK_MAX_PROPS).fill(null));
                        setExclusiveImageFile(null);
                        setExclusivePropName("");
                        setExclusiveRoomNo("");
                        setCheckUnavailablePropName("");
                        setOtherRoomPropertyName("");
                        setOtherRoomImagePreview("");
                        setOtherRoomStatus(null);
                      }}
                      className="self-start rounded-xl border border-[#d1d7db] bg-white px-3 py-1.5 text-xs font-semibold text-[#54656f] hover:bg-[#f0f2f5]"
                    >
                      ↩ 変更する
                    </button>
                  )}
                </div>
              </div>
              {/* 別の部屋について確認した: 物件名OCR + 有無ピッカー → 会話を合わせる専用（AIX生成なし） */}
              {checkPattern === "other_room_check" && (
                <div className="flex flex-col gap-3">
                  {/* 物件名（手入力 or 画像貼り付け/選択でOCR自動入力） */}
                  <div
                    onPaste={(e) => {
                      const item = Array.from(e.clipboardData.items).find(it => it.type.startsWith("image/"));
                      const f = item?.getAsFile();
                      if (f) { e.preventDefault(); void extractOtherRoomPropertyName(f); }
                    }}
                  >
                    <p className="mb-1 text-xs font-bold text-[#54656f]">
                      物件名 <span className="font-normal text-[#90a4ae]">（任意・画像貼り付けで自動入力）</span>
                    </p>
                    {prefillTag("otherRoomPropertyName", otherRoomPropertyName)}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={otherRoomPropertyName}
                        onChange={(e) => { setOtherRoomPropertyName(e.target.value); setPreview(""); }}
                        placeholder="例: GRAMM竹田"
                        className="w-full rounded-xl border border-[#d1d7db] bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-400 placeholder:text-[#8696a0]"
                      />
                      <button
                        type="button"
                        onClick={() => otherRoomInputRef.current?.click()}
                        className="shrink-0 rounded-full bg-[#f0f2f5] px-3 py-1.5 text-xs font-bold text-[#54656f]"
                      >
                        📎 画像
                      </button>
                      <input
                        ref={otherRoomInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void extractOtherRoomPropertyName(f);
                          if (otherRoomInputRef.current) otherRoomInputRef.current.value = "";
                        }}
                      />
                    </div>
                    {isExtractingOtherRoomName && (
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-[#90a4ae]">
                        <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-teal-500 border-t-transparent" />
                        画像から物件名を読み取り中...
                      </p>
                    )}
                    {otherRoomImagePreview && (
                      <div className="relative mt-1 inline-block">
                        <img src={otherRoomImagePreview} alt="物件資料" className="h-16 rounded-lg border border-[#d1d7db] object-cover" />
                        <button
                          type="button"
                          onClick={() => setOtherRoomImagePreview("")}
                          className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#54656f] text-[10px] text-white"
                        >×</button>
                      </div>
                    )}
                    <p className="mt-1 text-[10px] text-[#8696a0]">※ 画像はお客さんには送られません</p>
                  </div>
                  {/* 別の部屋の有無 2択 */}
                  <div>
                    <p className="mb-2 text-xs font-bold text-[#54656f]">別の部屋の有無 <span className="text-red-400">*</span></p>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => { setOtherRoomStatus("has_room"); setPreview(""); }}
                        className={`flex-1 rounded-xl border-2 py-2.5 text-xs font-bold transition ${
                          otherRoomStatus === "has_room"
                            ? "border-teal-400 bg-teal-50 text-teal-700"
                            : "border-[#e9edef] bg-[#f8f9fa] text-[#9CA3AF]"
                        }`}
                      >別の部屋がある</button>
                      <button
                        onClick={() => { setOtherRoomStatus("no_room"); setPreview(""); }}
                        className={`flex-1 rounded-xl border-2 py-2.5 text-xs font-bold transition ${
                          otherRoomStatus === "no_room"
                            ? "border-red-400 bg-red-50 text-red-600"
                            : "border-[#e9edef] bg-[#f8f9fa] text-[#9CA3AF]"
                        }`}
                      >別の部屋が無い</button>
                    </div>
                  </div>
                  {/* 会話を合わせる（このパターンはAIX生成なし・会話適応専用） */}
                  {!preview && (
                    <button
                      onClick={() => void generate({ conversation_match: true, base_message: aiDraft })}
                      disabled={loading || !otherRoomStatus}
                      className="w-full rounded-2xl bg-[#546E7A] py-3.5 text-sm font-bold text-white disabled:opacity-40"
                    >
                      {loading ? busyLabel : "💬 会話を合わせる"}
                    </button>
                  )}
                </div>
              )}
              {/* 専任物件だった: スクショOCR + 物件名・号室 → 固定文送信（AI不要） */}
              {checkPattern === "exclusive" && (
                <div className="flex flex-col gap-3">
                  {/* 画像アップロード（OCR用・お客さんには送らない） */}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">
                      物件スクショ <span className="font-normal text-[#90a4ae]">（任意・AIが物件名を読み取ります）</span>
                    </p>
                    <p className="mb-2 text-[10px] text-[#8696a0]">※ 画像はお客さんには送られません</p>
                    <button
                      onClick={() => { const el = document.getElementById("exclusive-image-input"); if (el) (el as HTMLInputElement).click(); }}
                      className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-red-200 py-5 text-sm font-semibold text-red-500 hover:bg-red-50"
                    >📷 物件スクショを選択</button>
                    <input
                      id="exclusive-image-input"
                      type="file"
                      accept="image/*"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setExclusiveImageFile(file);
                        setPreview("");
                        // Opus 4.8 OCRで物件名・号室を自動入力
                        setExclusiveOcrLoading(true);
                        try {
                          const base64 = await new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onload = () => resolve((reader.result as string).split(",")[1]);
                            reader.onerror = () => reject(new Error("画像の読み込みに失敗しました"));
                            reader.readAsDataURL(file);
                          });
                          const res = await fetch("/api/aix/ocr-property", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ image_base64: base64, media_type: file.type }),
                          });
                          const data = await res.json();
                          if (data.prop_name) setExclusivePropName(data.prop_name);
                          if (data.room_no) setExclusiveRoomNo(data.room_no);
                        } catch (ocrErr) {
                          // UX改善⑤: OCR失敗の握りつぶし防止（スタッフが手入力の必要性に気づけるようにする）
                          console.error("[AixModal] 専任物件OCR失敗:", ocrErr);
                          setError("OCRの読み取りに失敗しました。手動で入力してください。");
                        }
                        setExclusiveOcrLoading(false);
                      }}
                      className="hidden"
                    />
                    {exclusiveOcrLoading && (
                      <p className="mt-1 text-[11px] text-blue-500">物件名を読み取り中...</p>
                    )}
                    {exclusiveImageFile && !exclusiveOcrLoading && (
                      <p className="mt-1 text-[11px] text-green-600">✓ {exclusiveImageFile.name}</p>
                    )}
                  </div>
                  {/* 物件名（必須） */}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件名 <span className="text-red-500">*</span></p>
                    {prefillTag("exclusivePropName", exclusivePropName)}
                    <input
                      type="text"
                      value={exclusivePropName}
                      onChange={(e) => { setExclusivePropName(e.target.value); setPreview(""); }}
                      placeholder="例: GRAMM竹田"
                      className="w-full rounded-xl border border-[#d1d7db] px-4 py-3 text-[14px] outline-none focus:border-red-400"
                    />
                  </div>
                  {/* 号室（任意） */}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">号室 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    <input
                      type="text"
                      value={exclusiveRoomNo}
                      onChange={(e) => { setExclusiveRoomNo(e.target.value); setPreview(""); }}
                      placeholder="例: 101号室"
                      className="w-full rounded-xl border border-[#d1d7db] px-4 py-3 text-[14px] outline-none focus:border-red-400"
                    />
                  </div>
                  {exclusivePropName.trim() && (
                    <p className="text-[11px] text-[#8696a0]">
                      送信文: 「お送りいただきました{exclusivePropName.trim()}{exclusiveRoomNo.trim()}は専任のお部屋となっており...」
                    </p>
                  )}
                </div>
              )}

              {/* 物件なかった: 物件スクショOCR + 物件名入力 */}
              {checkPattern === "unavailable" && (
                <div className="flex flex-col gap-3">
                  {/* 2026-09-16 竹内（YUYA 事例）「物件名表示ボタンつくって、押したらお客さんが送ってくれた物件が表示されるようにする。
                      それで会話を合わせるボタンおしたら物件名が入るようにする」:
                      お客様は SUUMO の共有文で物件名を送ってきている（「プルス新北野 3階 / URL / by SUUMO」）。
                      スクショを選んで AI に読ませなくても、会話から拾って1タップで物件名欄に入れる */}
                  {/* 2026-09-21 竹内「ここでお客さんが送った物件名把握できるようにする。
                      反映ボタンあれば、送られた物件名表示されるようにしたら分かりやすい」:
                      旧: ボタンを押す→開く→選ぶ の3タップで、**開くまで物件名が見えなかった**。
                      → 折りたたみをやめて**最初から物件名を出す**（押すのは反映の1タップだけ）。
                      6件以上ある時だけ「もっと見る」で畳む（画面が長くなりすぎないように）。 */}
                  {customerPropertyOptions.length > 0 && (
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <p className="text-xs font-bold text-[#54656f]">
                          {customerPropertyHasBrainOnly ? "🏠 物件の候補" : "🏠 お客様が送った物件"} <span className="font-normal text-[#90a4ae]">（{customerPropertyHasBrainOnly ? `お客様が送った物件 ${customerPropertyBaseOptions.length}件＋🧠ブレインの今の物件` : `${customerPropertyOptions.length}件`}・押すと物件名に入ります）</span>
                        </p>
                        {customerPropertyOptions.length > CUSTOMER_PROPERTY_VISIBLE && (
                          <button
                            onClick={() => setShowCustomerPropertyList((v) => !v)}
                            className="text-[11px] font-bold text-orange-600 active:opacity-70"
                          >{showCustomerPropertyList ? "少なく表示" : `他${customerPropertyOptions.length - CUSTOMER_PROPERTY_VISIBLE}件を見る`}</button>
                        )}
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {(showCustomerPropertyList ? customerPropertyOptions : customerPropertyOptions.slice(0, CUSTOMER_PROPERTY_VISIBLE)).map((c) => {
                          const picked = checkUnavailablePropName.trim() === c.name;
                          return (
                            <button
                              key={`${c.name}-${c.at ?? ""}`}
                              onClick={() => { setCheckUnavailablePropName(c.name); setPreview(""); }}
                              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left active:opacity-80 ${picked ? "border-orange-400 bg-orange-50" : "border-[#e9edef] bg-white"}`}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-bold text-[#111b21]">{c.label}</span>
                                {c.fromBrain && <span className="block text-[10px] font-bold text-blue-600">🧠 ブレインが今の話の物件と判断</span>}
                                {c.at && <span className="block text-[10px] text-[#8696a0]">お客様が {(() => { const p = jstParts(c.at!); return `${p.m}/${p.d} ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`; })()} に送付</span>}
                              </span>
                              <span className={`shrink-0 rounded-lg px-2 py-1 text-[11px] font-bold ${picked ? "bg-orange-500 text-white" : "border border-orange-300 text-orange-600"}`}>
                                {picked ? "反映済み" : "反映"}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">
                      物件スクショ <span className="font-normal text-[#90a4ae]">（任意・AIが物件名を読み取ります）</span>
                    </p>
                    <p className="mb-2 text-[10px] text-[#8696a0]">※ 画像はお客さんには送られません</p>
                    <button
                      onClick={() => { const el = document.getElementById("unavailable-image-input"); if (el) (el as HTMLInputElement).click(); }}
                      className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-orange-200 py-5 text-sm font-semibold text-orange-500 hover:bg-orange-50"
                    >📷 物件スクショを選択</button>
                    <input
                      id="unavailable-image-input"
                      type="file"
                      accept="image/*"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setCheckUnavailableOcrLoading(true);
                        setPreview("");
                        try {
                          const base64 = await new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onload = () => resolve((reader.result as string).split(",")[1]);
                            reader.onerror = () => reject(new Error("読み込み失敗"));
                            reader.readAsDataURL(file);
                          });
                          const res = await fetch("/api/aix/ocr-property", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ image_base64: base64, media_type: file.type }),
                          });
                          const data = await res.json() as { prop_name?: string };
                          if (data.prop_name) setCheckUnavailablePropName(data.prop_name);
                        } catch {
                          setError("OCRの読み取りに失敗しました。手動で入力してください。");
                        } finally {
                          setCheckUnavailableOcrLoading(false);
                        }
                      }}
                      className="hidden"
                    />
                    {checkUnavailableOcrLoading && (
                      <p className="mt-1 text-[11px] text-blue-500">物件名を読み取り中...</p>
                    )}
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件名 <span className="font-normal text-[#90a4ae]">（任意）</span></p>
                    {prefillTag("checkUnavailablePropName", checkUnavailablePropName)}
                    <input
                      type="text"
                      value={checkUnavailablePropName}
                      onChange={(e) => { setCheckUnavailablePropName(e.target.value); setPreview(""); }}
                      placeholder="例: GRAMM竹田"
                      className="w-full rounded-xl border border-[#d1d7db] px-4 py-3 text-[14px] outline-none focus:border-orange-400"
                    />
                  </div>
                </div>
              )}

              {/* 室内写真を確認した: URLまたは写真 */}
              {checkPattern === "interior_photo" && (
                <div className="flex flex-col gap-3">
                  {/* 2026-10-18 竹内さんの答え②: 現地で撮影した（手元の写真ではなく撮りに行った写真・動画） */}
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-[#54656f]">現地で撮影した <span className="font-normal text-[#90a4ae]">（撮りに行った時だけ）</span></p>
                    <div className="flex gap-2">
                      {(["写真", "動画", "両方"] as const).map((key) => (
                        <button key={key} type="button" onClick={() => { setInteriorOnsite((p) => p === key ? null : key); setPreview(""); }}
                          className="flex-1 rounded-xl border py-2 text-xs font-semibold transition"
                          style={interiorOnsite === key ? { border: "2px solid #EC4899", background: "#EC489914", color: "#BE185D" } : { border: "1px solid #E5E7EB", color: "#9CA3AF" }}
                        >{key}</button>
                      ))}
                    </div>
                  </div>
                  {/* 物件名（2026-09-17 竹内・Hina 事例）: URL でも写真でも入れられる。
                      会話でスタッフが送った物件名（🌟〇〇 305号室）があれば候補で出す＝打たせる前に会話にある事実から選ばせる */}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">物件名 <span className="font-normal text-[#90a4ae]">（任意・入れると先頭に付きます）</span></p>
                    {propertyNameOptions.length > 0 && (
                      <div className="mb-1.5 flex flex-wrap gap-1">
                        {propertyNameOptions.slice(0, 5).map((n) => (
                          <button key={n} type="button"
                            onClick={() => { setInteriorPropertyName(interiorPropertyName.trim() === n ? "" : n); setPreview(""); }}
                            className={`rounded-full border px-2.5 py-1 text-[11px] ${interiorPropertyName.trim() === n ? "border-pink-500 bg-pink-500 text-white" : "border-[#d1d7db] bg-white text-[#54656f]"}`}
                          >{n}</button>
                        ))}
                      </div>
                    )}
                    {prefillTag("interiorPropertyName", interiorPropertyName)}
                    <input
                      type="text"
                      value={interiorPropertyName}
                      onChange={(e) => { setInteriorPropertyName(e.target.value); setPreview(""); }}
                      placeholder="例: グリーンヒルズ 305号室"
                      className="w-full rounded-xl border border-[#d1d7db] px-4 py-3 text-[14px] outline-none focus:border-[#2196F3]"
                    />
                  </div>

                  {/* URL入力 */}
                  <div>
                    <p className="mb-1 text-xs font-bold text-[#54656f]">室内イメージURL</p>
                    <input
                      type="url"
                      value={interiorPhotoUrl}
                      onChange={(e) => {
                        setInteriorPhotoUrl(e.target.value);
                        setInteriorPhotoFile(null);
                        setInteriorPhotoPreview("");
                        setPreview("");
                      }}
                      placeholder="https://suumo.jp/..."
                      className={`w-full rounded-xl border px-4 py-3 text-[14px] outline-none transition-colors ${interiorPhotoUrl ? "border-pink-400 bg-pink-50 text-pink-700 focus:border-pink-500" : "border-[#d1d7db] bg-white text-[#111b21] focus:border-[#2196F3]"}`}
                    />
                    {interiorPhotoUrl.trim() && (
                      <p className="mt-1 text-[11px] text-pink-600">
                        送信文: 「{interiorPropertyName.trim() && <>{interiorPropertyName.trim()}<br /></>}（室内イメージ）<br />{interiorPhotoUrl.trim()}」
                      </p>
                    )}
                  </div>

                  {/* 区切り */}
                  {!interiorPhotoUrl.trim() && (
                    <>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 border-t border-[#e9edef]" />
                        <span className="text-[11px] text-[#8696a0]">または</span>
                        <div className="flex-1 border-t border-[#e9edef]" />
                      </div>

                      {/* 写真アップロード */}
                      <div>
                        <p className="mb-1 text-xs font-bold text-[#54656f]">室内写真</p>
                        {interiorPhotoPreview ? (
                          <div className="relative overflow-hidden rounded-2xl border border-[#d1d7db]">
                            <img src={interiorPhotoPreview} alt="室内写真" className="max-h-44 w-full object-contain" />
                            <button
                              onClick={() => { setInteriorPhotoFile(null); setInteriorPhotoPreview(""); setPreview(""); }}
                              className="absolute right-2 top-2 rounded-full bg-black/50 px-3 py-1 text-xs text-white"
                            >変更</button>
                          </div>
                        ) : (
                          <button
                            onClick={() => { const el = document.getElementById("interior-photo-input"); if (el) (el as HTMLInputElement).click(); }}
                            className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-pink-200 py-5 text-sm font-semibold text-pink-500 hover:bg-pink-50"
                          >📷 室内写真を選択</button>
                        )}
                        <input
                          id="interior-photo-input"
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            setInteriorPhotoFile(f);
                            setInteriorPhotoUrl("");
                            const reader = new FileReader();
                            reader.onload = () => setInteriorPhotoPreview(String(reader.result ?? ""));
                            reader.readAsDataURL(f);
                          }}
                          className="hidden"
                        />
                      </div>

                      {/* 2026-09-17 竹内（Hina 事例）: 物件名の欄は上（URL でも写真でも共通）に移した。ここは送信文の確認だけ */}
                      {interiorPhotoFile && (
                        <p className="text-[11px] text-[#8696a0]">
                          送信文: 「{interiorOnsite ? `こちら${interiorPropertyName.trim() ? `${interiorPropertyName.trim()}の` : ""}現地で撮影させて頂きました${interiorOnsite === "動画" ? "室内動画" : interiorOnsite === "両方" ? "室内の写真と動画" : "室内写真"}となります😌！！` : <>こちら{interiorPropertyName.trim() || "●●"}の室内写真となります😌！！</>}」
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* 入居日確認した: 物件資料画像（テキストのみ送信・画像はAI読み込み用） */}
              {checkPattern === "move_in_date" && (
                <div>
                  <p className="mb-1 text-xs font-bold text-[#54656f]">
                    物件資料 <span className="font-normal text-[#90a4ae]">（AIが退去日・入居可能日を読み取ります）</span>
                  </p>
                  <p className="mb-2 text-[10px] text-[#8696a0]">※ 画像はお客さんには送られません</p>
                  {moveInImagePreview ? (
                    <div className="relative overflow-hidden rounded-2xl border border-[#d1d7db]">
                      <img src={moveInImagePreview} alt="物件資料" className="max-h-44 w-full object-contain" />
                      <button
                        onClick={() => { setMoveInImageFile(null); setMoveInImagePreview(""); setPreview(""); if (moveInImageInputRef.current) moveInImageInputRef.current.value = ""; }}
                        className="absolute right-2 top-2 rounded-full bg-black/50 px-3 py-1 text-xs text-white"
                      >変更</button>
                    </div>
                  ) : (
                    <button
                      onClick={() => moveInImageInputRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-purple-200 py-5 text-sm font-semibold text-purple-500 hover:bg-purple-50"
                    >🏠 物件資料を選択</button>
                  )}
                  <input
                    ref={moveInImageInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setMoveInImageFile(f);
                      const reader = new FileReader();
                      reader.onload = () => setMoveInImagePreview(String(reader.result ?? ""));
                      reader.readAsDataURL(f);
                    }}
                    className="hidden"
                  />
                </div>
              )}

              {/* 物件あった/物件なかった: 送られた物件数セレクター */}
              {(checkPattern === "available" || checkPattern === "unavailable") && (
                <div className="mb-1">
                  <p className="mb-1.5 text-xs font-bold text-[#54656f]">
                    送られた物件数
                    {sentCountAuto && sentPropertyCount !== null && <span className="ml-1 font-normal text-[#2e7d32]">（会話から自動・違えば選び直し）</span>}
                  </p>
                  <div className="grid grid-cols-5 gap-2">
                    {Array.from({ length: CHECK_MAX_PROPS }, (_, k) => k + 1).map((n) => (
                      <button
                        key={n}
                        onClick={() => { setSentCountAuto(false); setSentPropertyCount(sentPropertyCount === n ? null : n); }}
                        className={`flex-1 rounded-xl border py-2 text-sm font-bold transition ${sentPropertyCount === n ? "border-[#4CAF50] bg-[#e8f5e9] text-[#2e7d32]" : "border-[#d1d7db] bg-white text-[#54656f]"}`}
                      >{n}件</button>
                    ))}
                  </div>
                </div>
              )}

              {/* 物件あった: 件数セレクター */}
              {checkPattern === "available" && (
                <div className="mb-1">
                  <p className="mb-1.5 text-xs font-bold text-[#54656f]">
                    確認できた物件数
                    <span className="ml-1 font-normal text-[#2e7d32]">
                      {checkFilledCount > 0 ? `${effectiveCheckCount}件（物件情報に入れた数から自動）` : "（物件情報に入れた数が自動で入ります・欄を増やす時は下で選ぶ）"}
                    </span>
                  </p>
                  <div className="grid grid-cols-5 gap-2">
                    {Array.from({ length: CHECK_MAX_PROPS }, (_, k) => k + 1).map((n) => (
                      <button
                        key={n}
                        onClick={() => setCheckPropertyCount(n)}
                        className={`flex-1 rounded-xl border py-2 text-sm font-bold transition ${checkPropertyCount === n ? "border-[#4CAF50] bg-[#e8f5e9] text-[#2e7d32]" : "border-[#d1d7db] bg-white text-[#54656f]"}`}
                      >{n}件</button>
                    ))}
                  </div>
                  {sentPropertyCount !== null && checkFilledCount > 0 && sentPropertyCount > effectiveCheckCount && (
                    <p className="mt-1 text-[11px] text-[#e65100]">送られた{sentPropertyCount}件のうち{effectiveCheckCount}件が募集中 → 残り{sentPropertyCount - effectiveCheckCount}件は募集終了として伝えます</p>
                  )}
                </div>
              )}

              {/* 物件あった: 補足（スタッフだけが知っている事実）— 2026-09-15 竹内・みく事例 */}
              {checkPattern === "available" && (
                <div className="mb-1">
                  <p className="mb-1.5 text-xs font-bold text-[#54656f]">補足 <span className="font-normal text-[#90a4ae]">（任意・会話を合わせるでそのまま本文に入ります）</span></p>
                  <textarea
                    value={checkStaffNote}
                    onChange={(e) => setCheckStaffNote(e.target.value)}
                    rows={2}
                    placeholder="例：3階が募集中・同じ間取り（29.62㎡）は301号室と101号室のみ"
                    className="w-full rounded-xl border border-[#d1d7db] px-3 py-2 text-sm outline-none focus:border-[#4CAF50]"
                  />
                </div>
              )}

              {/* 2026-09-21 竹内「申込ありボタンは物件毎につける。そうすれば、どの物件が申込ありなのか判断できるから」
                  ここにあった全体の「申込状況（申込あり／申込なし）」を外した。理由:
                   ・同じ事実の入力が2か所（ここと、下の物件カードの「申込あり」）にあった
                   ・物件名を入れると aix/action は**物件ごとのステータスを使い、ここを無視**していた
                     ＝ 画面に出ているのに効かないボタンだった
                   ・全体で1つだと、複数物件を確認した時に「どの物件が申込ありか」が伝わらない
                  → 物件カードの「申込あり」に一本化（下の物件①②③の募集状況ボタン）。 */}

              {/* 別の部屋が募集してた: 階数・号室・間取り */}
              {checkPattern === "alternative" && (
                <div className="flex flex-col gap-3">
                  {/* 募集終了だったお部屋 */}
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-[#54656f]">募集終了だったお部屋{CHECK_ALT_ASSIST_ON && checkEndedFromConv && <span className="ml-1 font-normal text-[#90a4ae]">（会話から読み取りました・違えば直してください）</span>}</p>
                    <div className="flex items-center gap-2">
                      <select
                        value={checkEndedFloor ?? ""}
                        onChange={(e) => { setCheckEndedFloor(e.target.value === "" ? null : parseInt(e.target.value)); setCheckEndedFromConv(false); }}
                        className="rounded-xl border border-[#d1d7db] px-3 py-2 text-sm font-bold text-[#111b21] outline-none focus:border-[#2196F3] bg-white"
                      >
                        <option value="">階数（任意）</option>
                        {Array.from({ length: 15 }, (_, i) => i + 1).map((f) => (
                          <option key={f} value={f}>{f}階</option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={checkEndedUnit}
                        onChange={(e) => { setCheckEndedUnit(e.target.value); setCheckEndedFromConv(false); }}
                        placeholder="号室（任意）"
                        className="flex-1 rounded-xl border border-[#d1d7db] px-3 py-2 text-sm outline-none focus:border-[#2196F3] placeholder:text-[#90a4ae]"
                      />
                    </div>
                  </div>
                  {/* 2026-10-14（37af1885）: 代わりに案内するお部屋の号室 → ブレインの今の物件の材料（お客様には送らない・本文は変えない） */}
                  {(staffCaptureUiEnabled() || CHECK_ALT_ASSIST_ON) && (
                    <div>
                      <p className="mb-1.5 text-xs font-bold text-[#54656f]">代わりに案内するお部屋 <span className="font-normal text-[#90a4ae]">（任意・入れるとブレインがこの部屋を把握します）</span></p>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={checkAltUnit}
                        onChange={(e) => setCheckAltUnit(e.target.value)}
                        placeholder="号室（例: 502）"
                        className="w-full rounded-xl border border-[#d1d7db] px-3 py-2 text-sm outline-none focus:border-[#2196F3] placeholder:text-[#90a4ae]"
                      />
                    </div>
                  )}
                  {/* 間取り選択 */}
                  <div>
                    <p className="mb-1.5 text-xs font-bold text-[#54656f]">代替お部屋の間取り <span className={floorPlanTouched && !checkFloorPlan ? "text-red-500" : "text-[#90a4ae]"}>*必須</span></p>
                    <div className="flex gap-2">
                      {([{ key: "same", label: "同じ間取り" }, { key: "different", label: "違う間取り" }] as const).map((opt) => (
                        <button
                          key={opt.key}
                          onClick={() => { setCheckFloorPlan(opt.key); setFloorPlanTouched(false); }}
                          className={`flex-1 rounded-xl border py-2 text-sm font-bold transition ${checkFloorPlan === opt.key ? "border-[#1565C0] bg-[#e3f0ff] text-[#1565C0]" : (floorPlanTouched && checkFloorPlan === null) ? "border-[#e53935] bg-[#fff5f5] text-[#54656f]" : "border-[#d1d7db] bg-white text-[#54656f]"}`}
                        >{opt.label}</button>
                      ))}
                    </div>
                  </div>
                  {/* 2026-12-10 作業員D（竹内さん 12/10 19:15）: 押した時だけ「1部屋のみの募集となりますので…お部屋抑えさせて頂きます！！」が文に入る */}
                  {CHECK_ALT_ASSIST_ON && (
                    <button
                      type="button"
                      onClick={() => setCheckOnlyOneRoom((v) => !v)}
                      className={`rounded-xl border py-2 text-sm font-bold transition ${checkOnlyOneRoom ? "border-[#1565C0] bg-[#e3f0ff] text-[#1565C0]" : "border-[#d1d7db] bg-white text-[#54656f]"}`}
                    >{checkOnlyOneRoom ? "✓ 残り1部屋（申込で抑える一文を入れる）" : "残り1部屋"}</button>
                  )}
                </div>
              )}

              {/* 物件あった: 全件数で物件カード（1件含む） */}
              {checkPattern === "available" ? (
                <div className="flex flex-col gap-3">
                  {/* 2026-12-06 作業員A（竹内さん「AIX ツールの物件から選択」・NEXT_PUBLIC_AIX_PROPERTY_CHOICE 既定 off）: 押すと物件名・号室・資料の画像が空いている欄に入る */}
                  {AIX_PROPERTY_CHOICE_ON && (
                    <AixPropertyChoicePicker
                      conversationId={conversationId}
                      selectedKeys={Object.keys(choiceSlots)}
                      onPick={(c, select) => { void pickCheckChoice(c, select); }}
                      title="🏠 AIX ツールの物件から選ぶ（押すと物件名・号室・資料が入ります）"
                      note="新しい順・同じお部屋は1つにまとめています。札でどこから来た物件か分かります"
                    />
                  )}
                  {/* 2026-10-07 5巡目（竹内さん「物件名にする」）: 物件名は必須。送った物件の候補から選ぶと空いている欄に順に入る */}
                  <SentPropertyPicker
                    conversationId={conversationId}
                    multiple
                    selected={checkPropNames.slice(0, checkPropertyCount).filter((n) => n.trim() && !isPlaceholderPropertyName(n)).map((name) => ({ name }))}
                    onToggle={(c, select) => setCheckPropNames((prev) => {
                      const arr = [...prev];
                      if (select) {
                        const i = arr.findIndex((v, k) => k < checkPropertyCount && isPlaceholderPropertyName(v));
                        if (i >= 0) arr[i] = c.label;
                      } else {
                        const i = arr.findIndex((v) => v === c.label);
                        if (i >= 0) arr[i] = "";
                      }
                      return arr;
                    })}
                    onLoaded={(cands) => {
                      // お客様が今回の発言で指した物件（引用・名前・持ち込み）を空いている欄に先に入れる（2件以上でも順に・欄に入っている名前は触らない）
                      const p = preselectViewingCandidates(cands, { mode: "guide", customerText: latestCustomerTurnText(recentMessages ?? []), turnStartAt: latestCustomerTurnStartAt(recentMessages ?? []) });
                      const labels = p.keys.map((k) => cands.find((c) => c.key === k)?.label).filter((x): x is string => !!x);
                      if (!labels.length) return;
                      setCheckPropNames((prev) => {
                        const arr = [...prev];
                        for (const lb of labels) {
                          if (arr.includes(lb)) continue;
                          const i = arr.findIndex((v, k) => k < checkPropertyCount && isPlaceholderPropertyName(v));
                          if (i >= 0) arr[i] = lb;
                        }
                        return arr;
                      });
                    }}
                    note="💬 送った物件から選ぶと物件名が入ります（物件名は必須・「物件①」のままでは送れません）"
                    accent="sky"
                  />
                  {Array.from({ length: checkPropertyCount }, (_, pi) => (
                    <div key={pi} className={`rounded-2xl border p-3 ${checkRecommendProp === pi ? "border-[#FFB300] bg-[#fffde7]" : "border-[#d1d7db] bg-[#f8f9fa]"}`}>
                      <div className="mb-2 flex items-center justify-between">
                        <p className="text-xs font-bold text-[#54656f]">{checkPropertyCount > 1 ? `物件${circled(pi)}` : "物件情報"}</p>
                        {checkPropertyCount > 1 && (
                          <button
                            onClick={() => setCheckRecommendProp(checkRecommendProp === pi ? null : pi)}
                            className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition ${checkRecommendProp === pi ? "bg-[#FFB300] text-white" : "border border-[#d1d7db] bg-white text-[#90a4ae]"}`}
                          >
                            {checkRecommendProp === pi ? "⭐ オススメ中" : "☆ オススメ"}
                          </button>
                        )}
                      </div>
                      {/* 物件名 */}
                      {pi === 0 && prefillTag("checkPropNames0", checkPropNames[0])}
                      <input
                        type="text"
                        placeholder={checkPropOcrLoading[pi] ? "読取中..." : "マンション名・号室（例: KTIレジデンス西中島II 202号室）"}
                        value={checkPropNames[pi]}
                        onChange={(e) => {
                          const arr = [...checkPropNames];
                          arr[pi] = e.target.value;
                          setCheckPropNames(arr);
                        }}
                        className={`mb-2 w-full rounded-xl border bg-white px-3 py-2 text-xs outline-none focus:border-[#4CAF50] ${checkPropOcrLoading[pi] ? "border-blue-300" : "border-[#d1d7db]"}`}
                      />
                      {checkPropOcrLoading[pi] && (
                        <p className="-mt-1 mb-2 text-[10px] text-blue-500">📷 画像からマンション名・号室を読取中...</p>
                      )}
                      {/* 2026-09-21 竹内「ここでお客さんが送った物件名把握できるようにする」:
                          「物件なかった」にしか無かった候補を、「物件あった」の物件カードにも出す。
                          お客様が送った物件を確認した結果を報告する場面なので、名前は同じ所にある */}
                      {customerPropertyOptions.length > 0 && !checkPropNames[pi].trim() && (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          <span className="w-full text-[10px] text-[#8696a0]">{customerPropertyHasBrainOnly ? "🏠 物件の候補（🧠＝ブレインが今の話の物件と判断・押すと入ります）" : "🏠 お客様が送った物件（押すと入ります）"}</span>
                          {customerPropertyOptions.slice(0, CUSTOMER_PROPERTY_VISIBLE).map((c) => (
                            <button
                              key={`${pi}-${c.name}-${c.at ?? ""}`}
                              onClick={() => { const arr = [...checkPropNames]; arr[pi] = c.label; setCheckPropNames(arr); setPreview(""); }}
                              className="max-w-full truncate rounded-lg border border-orange-300 bg-orange-50 px-2 py-1 text-[11px] font-bold text-orange-600 active:opacity-70"
                            >{c.fromBrain ? "🧠 " : ""}{c.label}</button>
                          ))}
                        </div>
                      )}
                      {/* 募集状況 */}
                      <div className="mb-2 flex gap-1">
                        {([
                          { k: "available", l: "空室" },
                          { k: "vacating", l: "退去予定" },
                          { k: "unavailable", l: "申込あり" },
                          { k: "alternative", l: "別の部屋" },
                        ] as const).map(s => (
                          <button key={s.k}
                            onClick={() => { const arr = [...checkPropStatuses]; arr[pi] = s.k; setCheckPropStatuses(arr); }}
                            className={`flex-1 rounded-xl py-1.5 text-[10px] font-bold border transition ${
                              checkPropStatuses[pi] === s.k
                                ? s.k === "available" ? "border-[#4CAF50] bg-[#e8f5e9] text-[#2e7d32]"
                                : s.k === "vacating" ? "border-[#FF9800] bg-[#fff8e1] text-[#e65100]"
                                : s.k === "unavailable" ? "border-[#e53935] bg-[#fff5f5] text-[#e53935]"
                                : "border-[#2196F3] bg-[#e3f0ff] text-[#1565C0]"
                                : "border-[#d1d7db] bg-white text-[#54656f]"
                            }`}
                          >{s.l}</button>
                        ))}
                      </div>
                      {/* 退去予定日: 退去予定ステータスの場合のみ */}
                      {checkPropStatuses[pi] === "vacating" && (
                      <div className="mb-2 flex items-center gap-2">
                        <span className="text-[10px] text-[#90a4ae] shrink-0">退去予定日（任意）:</span>
                        <input
                          type="text"
                          placeholder="送信時に自動読み取り / 例: 7月下旬"
                          value={checkPropVacancyDates[pi]}
                          onChange={(e) => {
                            const arr = [...checkPropVacancyDates];
                            arr[pi] = e.target.value;
                            setCheckPropVacancyDates(arr);
                          }}
                          className="flex-1 rounded-xl border border-[#d1d7db] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#4CAF50]"
                        />
                      </div>
                      )}
                      {/* 部屋数（資料が2枚以上の時だけ）。2026-09-16 カイナ事例: 実送信「こちらの3部屋現在募集中」。初期値は枚数・スタッフが直せる */}
                      {(checkPropImages[pi]?.length ?? 0) >= 2 && (
                        <div className="mb-2 flex items-center gap-2">
                          <span className="text-[10px] text-[#90a4ae] shrink-0">この資料は何部屋分？</span>
                          <div className="flex gap-1">
                            {Array.from({ length: Math.min(checkPropImages[pi].length, 5) }, (_, k) => k + 1).map((n) => (
                              <button key={n} type="button"
                                onClick={() => { const arr = [...checkPropRoomCounts]; arr[pi] = arr[pi] === n ? null : n; setCheckPropRoomCounts(arr); }}
                                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border transition ${checkPropRoomCounts[pi] === n ? "border-[#4CAF50] bg-[#e8f5e9] text-[#2e7d32]" : "border-[#d1d7db] bg-white text-[#54656f]"}`}
                              >{n}部屋</button>
                            ))}
                          </div>
                          {checkPropRoomCounts[pi] === null && <span className="text-[10px] text-[#90a4ae]">（未選択なら数は書きません）</span>}
                        </div>
                      )}
                      {/* 設備情報展開 */}
                      <div className="mt-2 border-t border-gray-100 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            const next = [...propFacilitiesExpanded];
                            next[pi] = !next[pi];
                            setPropFacilitiesExpanded(next);
                          }}
                          className="w-full flex items-center justify-between text-xs text-gray-500 py-1 hover:text-gray-700"
                        >
                          <span>⚙️ 設備情報を追加</span>
                          <span>{propFacilitiesExpanded[pi] ? '▲' : '▼'}</span>
                        </button>

                        {propFacilitiesExpanded[pi] && (
                          <div className="mt-2 flex flex-col gap-3">

                            {/* 駐車場 */}
                            <div>
                              <p className="text-[11px] font-bold text-gray-400 mb-1">🚗 駐車場</p>
                              <div className="flex gap-1 flex-wrap">
                                {(['あり', 'なし'] as const).map(v => (
                                  <button key={v} type="button"
                                    className={`px-3 py-1 rounded-full text-xs border ${propFacilities[pi].parkingAvail === v ? 'bg-blue-500 text-white border-blue-500' : 'bg-white text-gray-600 border-gray-200'}`}
                                    onClick={() => setPropFacilities(prev => prev.map((f, i) => i === pi ? { ...f, parkingAvail: v } : f))}>
                                    {v}
                                  </button>
                                ))}
                              </div>
                              {propFacilities[pi].parkingAvail === 'あり' && (
                                <div className="mt-1.5 flex flex-col gap-1.5">
                                  <input type="text" placeholder="料金（例: 月額5,500円）"
                                    value={propFacilities[pi].parkingFee}
                                    onChange={e => setPropFacilities(prev => prev.map((f, i) => i === pi ? { ...f, parkingFee: e.target.value } : f))}
                                    className="w-full text-xs border border-gray-200 rounded-lg px-2 py-1.5 outline-none focus:border-blue-400" />
                                  <div className="flex gap-1 flex-wrap">
                                    {(['空きあり', '空きなし', '要確認'] as const).map(v => (
                                      <button key={v} type="button"
                                        className={`px-2 py-1 rounded-full text-xs border ${propFacilities[pi].parkingVacancy === v ? 'bg-blue-500 text-white border-blue-500' : 'bg-white text-gray-600 border-gray-200'}`}
                                        onClick={() => setPropFacilities(prev => prev.map((f, i) => i === pi ? { ...f, parkingVacancy: v } : f))}>
                                        {v}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* バイク置き場 */}
                            <div>
                              <p className="text-[11px] font-bold text-gray-400 mb-1">🏍 バイク置き場</p>
                              <div className="flex gap-1 flex-wrap">
                                {(['あり', 'なし'] as const).map(v => (
                                  <button key={v} type="button"
                                    className={`px-3 py-1 rounded-full text-xs border ${propFacilities[pi].bikeParking === v ? 'bg-blue-500 text-white border-blue-500' : 'bg-white text-gray-600 border-gray-200'}`}
                                    onClick={() => setPropFacilities(prev => prev.map((f, i) => i === pi ? { ...f, bikeParking: v } : f))}>
                                    {v}
                                  </button>
                                ))}
                              </div>
                              {propFacilities[pi].bikeParking === 'あり' && (
                                <div className="mt-1.5 flex flex-col gap-1.5">
                                  <input type="text" placeholder="料金（例: 月額2,200円）"
                                    value={propFacilities[pi].bikeParkingFee}
                                    onChange={e => setPropFacilities(prev => prev.map((f, i) => i === pi ? { ...f, bikeParkingFee: e.target.value } : f))}
                                    className="w-full text-xs border border-gray-200 rounded-lg px-2 py-1.5 outline-none focus:border-blue-400" />
                                  <input type="text" placeholder="条件（例: 原付のみ・125cc以下）"
                                    value={propFacilities[pi].bikeParkingNote}
                                    onChange={e => setPropFacilities(prev => prev.map((f, i) => i === pi ? { ...f, bikeParkingNote: e.target.value } : f))}
                                    className="w-full text-xs border border-gray-200 rounded-lg px-2 py-1.5 outline-none focus:border-blue-400" />
                                </div>
                              )}
                            </div>

                            {/* ペット */}
                            <div>
                              <p className="text-[11px] font-bold text-gray-400 mb-1">🐾 ペット</p>
                              <div className="flex gap-1 flex-wrap">
                                {(['可', '不可', '相談可'] as const).map(v => (
                                  <button key={v} type="button"
                                    className={`px-3 py-1 rounded-full text-xs border ${propFacilities[pi].petPolicy === v ? 'bg-blue-500 text-white border-blue-500' : 'bg-white text-gray-600 border-gray-200'}`}
                                    onClick={() => setPropFacilities(prev => prev.map((f, i) => i === pi ? { ...f, petPolicy: v } : f))}>
                                    {v}
                                  </button>
                                ))}
                              </div>
                              {propFacilities[pi].petPolicy && propFacilities[pi].petPolicy !== '不可' && (
                                <input type="text" placeholder="条件（例: 小型犬のみ・ペット敷金1ヶ月）"
                                  value={propFacilities[pi].petCondition}
                                  onChange={e => setPropFacilities(prev => prev.map((f, i) => i === pi ? { ...f, petCondition: e.target.value } : f))}
                                  className="mt-1.5 w-full text-xs border border-gray-200 rounded-lg px-2 py-1.5 outline-none focus:border-blue-400" />
                              )}
                            </div>

                            {/* インターネット */}
                            <div>
                              <p className="text-[11px] font-bold text-gray-400 mb-1">🌐 インターネット</p>
                              <div className="flex gap-1 flex-wrap">
                                {(['あり', 'なし'] as const).map(v => (
                                  <button key={v} type="button"
                                    className={`px-3 py-1 rounded-full text-xs border ${propFacilities[pi].internet === v ? 'bg-blue-500 text-white border-blue-500' : 'bg-white text-gray-600 border-gray-200'}`}
                                    onClick={() => setPropFacilities(prev => prev.map((f, i) => i === pi ? { ...f, internet: v } : f))}>
                                    {v}
                                  </button>
                                ))}
                              </div>
                              {propFacilities[pi].internet === 'あり' && (
                                <input type="text" placeholder="詳細（例: 無料・光回線）"
                                  value={propFacilities[pi].internetDetail}
                                  onChange={e => setPropFacilities(prev => prev.map((f, i) => i === pi ? { ...f, internetDetail: e.target.value } : f))}
                                  className="mt-1.5 w-full text-xs border border-gray-200 rounded-lg px-2 py-1.5 outline-none focus:border-blue-400" />
                              )}
                            </div>

                            {/* 2026-09-17 竹内（YUYA 事例）: 保証会社は折りたたみの中の「タイプだけ」ではなく、
                                見積書の下の欄（会社名＋種類）に一本化した。設備の1行ではなく本文の説明として出る */}

                          </div>
                        )}
                      </div>
                      {/* 物件画像 */}
                      {checkPropImagePreviews[pi].length > 0 && (
                        <div className="mb-2 grid grid-cols-3 gap-2">
                          {checkPropImagePreviews[pi].map((src, j) => (
                            <div key={j} className="relative aspect-square overflow-hidden rounded-xl border border-[#d1d7db]">
                              <img src={src} alt={`物件${pi+1}-${j+1}`} className="h-full w-full object-cover" />
                              <button onClick={() => removePropImage(pi, j)} className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-[10px] text-white">✕</button>
                            </div>
                          ))}
                        </div>
                      )}
                      <button
                        onClick={() => checkPropFileRefs[pi].current?.click()}
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#d1d7db] py-2 text-xs font-semibold text-[#90a4ae] hover:bg-white mb-2"
                      >📎 {checkPropImagePreviews[pi].length > 0 ? `資料追加（${checkPropImagePreviews[pi].length}枚）` : "資料画像を追加（スキップ可）"}</button>
                      <input ref={checkPropFileRefs[pi]} type="file" accept="image/*" multiple onChange={(e) => onSelectPropImages(pi, e)} className="hidden" />
                      {/* 見積書 */}
                      {checkPropEstimatePreviews[pi] ? (
                        <div className="relative overflow-hidden rounded-xl border border-[#d1d7db]">
                          <img src={checkPropEstimatePreviews[pi]} alt="見積書" className="max-h-28 w-full object-contain" />
                          <button onClick={() => removePropEstimate(pi)} className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-[10px] text-white">✕</button>
                        </div>
                      ) : (
                        <button
                          onClick={() => checkPropEstRefs[pi].current?.click()}
                          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#b3d0f7] py-2 text-xs font-semibold text-[#2196F3] hover:bg-blue-50"
                        >📎 見積書を追加（スキップ可）</button>
                      )}
                      <input ref={checkPropEstRefs[pi]} type="file" accept="image/*" onChange={(e) => onSelectPropEstimate(pi, e)} className="hidden" />
                      {/* 保証会社（2026-09-17 竹内・YUYA 事例）: 見積書の下に物件ごとの欄。名前を入れると種類が自動で決まり、
                          送信文では御見積書の直後に種類ごとの説明が入る（実送信と同じ順序・文は app/lib/guarantor-companies.ts） */}
                      {checkPattern === "available" && (
                        <div className="mt-2 rounded-xl border border-[#e3f2fd] bg-[#f8fbff] px-2.5 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[11px] font-bold text-[#54656f]">🏦 保証会社 <span className="font-normal text-[#90a4ae]">（入れると説明文が入ります・任意）</span></p>
                            {guarantorHint && guarantorHint.name !== propFacilities[pi].guarantorName && (
                              <button type="button"
                                onClick={() => setPropFacilities(prev => prev.map((f, i) => i === pi ? { ...f, guarantorName: guarantorHint.name, guarantorType: guarantorHint.type } : f))}
                                className="shrink-0 rounded-full border border-[#2196F3] px-2 py-0.5 text-[10px] font-semibold text-[#2196F3]">
                                会話から: {guarantorHint.name}
                              </button>
                            )}
                          </div>
                          <input type="text" value={propFacilities[pi].guarantorName}
                            onChange={e => {
                              const v = e.target.value;
                              // 名前を入れたら種類を自動で決める（マスタ・スタッフ登録分。スタッフが種類を選び直した後は上書きしない）
                              setPropFacilities(prev => prev.map((f, i) => {
                                if (i !== pi) return f;
                                const r = resolveGuarantorForText(v, giCustomCompanies);   // 10/08: 自動の種類は表で確かな時だけ
                                const keepType = f.guarantorType && f.guarantorName.trim() === v.trim();
                                return { ...f, guarantorName: v, guarantorType: keepType ? f.guarantorType : (r.known ? r.type : null) };
                              }));
                            }}
                            placeholder="保証会社名（例: クレディセゾン・日本セーフティー）"
                            className="mt-1.5 w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs outline-none focus:border-blue-400" />
                          {propFacilities[pi].guarantorName.trim() && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {GUARANTOR_TYPES.map(t => (
                                <button key={t} type="button"
                                  className={`px-2 py-1 rounded-full text-[10px] border ${propFacilities[pi].guarantorType === t ? 'bg-blue-500 text-white border-blue-500' : 'bg-white text-gray-600 border-gray-200'}`}
                                  onClick={() => setPropFacilities(prev => prev.map((f, i) => i === pi ? { ...f, guarantorType: t } : f))}>
                                  {GUARANTOR_TYPE_LABELS[t]}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {/* 申込有（2番手）ボタン */}
                  {(checkPattern === "available") && (
                    <button
                      onClick={() => setCheckApplicationOrder(prev => !prev)}
                      className={`mt-2 w-full py-2 rounded-xl text-sm font-medium transition-colors ${
                        checkApplicationOrder
                          ? "bg-orange-500 text-white"
                          : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                      }`}
                    >
                      📋 申込有（2番手）
                    </button>
                  )}
                  {/* 2026-09-17 竹内（YUYA 事例）: 旧「🏢 保証会社について説明」ボタン（カード共通・種類を見ない固定文）は廃止。
                      物件ごとの欄（各物件カードの見積書の下）に移した＝どの部屋の保証会社かが分かり、種類に合った説明が入る */}
                </div>
              ) : checkPattern === "alternative" ? (
                // 別の部屋あった: 1件画像UI
                <div>
                  <p className="mb-1 text-xs font-bold text-[#54656f]">
                    物件・部屋の画像 <span className="font-normal text-[#90a4ae]">（複数選択可・任意）</span>
                  </p>
                  {checkImagePreviews.length > 0 && (
                    <div className="mb-2 grid grid-cols-3 gap-2">
                      {checkImagePreviews.map((src, i) => (
                        <div key={i} className="relative overflow-hidden rounded-xl border border-[#d1d7db] aspect-square">
                          <img src={src} alt={`物件${i + 1}`} className="h-full w-full object-cover" />
                          <button
                            onClick={() => removeCheckImage(i)}
                            className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-[10px] text-white"
                          >✕</button>
                        </div>
                      ))}
                    </div>
                  )}
                  <button
                    onClick={() => checkFileInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#d1d7db] py-3 text-sm font-semibold text-[#90a4ae] hover:bg-[#f5f6f7]"
                  >
                    📎 {checkImagePreviews.length > 0 ? `追加する（現在${checkImagePreviews.length}枚）` : "画像を追加する（スキップ可）"}
                  </button>
                  <input ref={checkFileInputRef} type="file" accept="image/*" multiple onChange={onSelectCheckImages} className="hidden" />
                </div>
              ) : null}
              {/* 別の部屋あった: 見積書画像（任意） */}
              {checkPattern === "alternative" && (
                <div>
                  <p className="mb-1 text-xs font-bold text-[#54656f]">
                    見積書の画像 <span className="font-normal text-[#90a4ae]">（任意）</span>
                  </p>
                  {checkEstimatePreview ? (
                    <div className="relative overflow-hidden rounded-xl border border-[#d1d7db] mb-1">
                      <img src={checkEstimatePreview} alt="見積書" className="max-h-36 w-full object-contain" />
                      <button
                        onClick={() => { setCheckEstimateFile(null); setCheckEstimatePreview(""); if (checkEstimateInputRef.current) checkEstimateInputRef.current.value = ""; }}
                        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-[10px] text-white"
                      >✕</button>
                    </div>
                  ) : (
                    <button
                      onClick={() => checkEstimateInputRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#b3d0f7] py-3 text-sm font-semibold text-[#2196F3] hover:bg-blue-50"
                    >
                      📎 見積書を追加する（スキップ可）
                    </button>
                  )}
                  <input
                    ref={checkEstimateInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setCheckEstimateFile(f);
                      const reader = new FileReader();
                      reader.onload = () => setCheckEstimatePreview(String(reader.result ?? ""));
                      reader.readAsDataURL(f);
                    }}
                    className="hidden"
                  />
                </div>
              )}

              {/* 空室あり: 内覧誘導ボタン + カレンダー折りたたみ */}
              {checkPattern === "available" && (
                <div>
                  {/* 内覧誘導: 流れを続ける（打診中の内覧の続き・日時は出さない）／日程を出す（カレンダー）／なし
                      2026-09-16 竹内（カイナ事例）: 会話が内覧の流れなら「流れを続ける」が自動で入る（サーバと同じ判定・押し直せる） */}
                  <div className="flex items-center justify-between rounded-xl border border-[#d1d7db] bg-white px-3 py-2">
                    <span className="text-sm font-bold text-[#54656f]">内覧誘導</span>
                    <div className="flex gap-1">
                      <button
                        onClick={() => { setCheckViewingContinue(true); setShowCheckCalendar(false); setCheckApplicationInvite(false); setViewingContinueAuto(false); }}
                        className={`rounded-lg px-3 py-1 text-sm font-bold transition ${checkViewingContinue ? "bg-[#1565C0] text-white" : "border border-[#d1d7db] bg-[#f0f2f5] text-[#54656f]"}`}
                      >
                        流れを続ける
                      </button>
                      <button
                        onClick={() => { setShowCheckCalendar(true); setCheckViewingContinue(false); setCheckApplicationInvite(false); setViewingContinueAuto(false); }}
                        className={`rounded-lg px-3 py-1 text-sm font-bold transition ${showCheckCalendar ? "bg-[#1565C0] text-white" : "border border-[#d1d7db] bg-[#f0f2f5] text-[#54656f]"}`}
                      >
                        日程を出す
                      </button>
                      <button
                        onClick={() => { setShowCheckCalendar(false); setCheckViewingContinue(false); setViewingContinueAuto(false); }}
                        className={`rounded-lg px-3 py-1 text-sm font-bold transition ${!showCheckCalendar && !checkViewingContinue ? "bg-[#54656f] text-white" : "border border-[#d1d7db] bg-[#f0f2f5] text-[#54656f]"}`}
                      >
                        なし
                      </button>
                    </div>
                  </div>
                  {viewingThread?.pending && (
                    <p className="mt-1 px-1 text-[11px] text-[#2e7d32]">
                      {/* 2026-09-19 実データ: 「よろしければご案内させて頂きます」は実送信11,918通中1件。
                          自動判定では足さず、「流れを続ける」を押した時だけ入る（押していない時はそう書く） */}
                      {viewingContinueAuto ? "会話から自動: " : "会話: "}
                      {viewingThread.kind === "proposed_waiting_reply"
                        ? `内覧提案中（${viewingThread.slots.join(" / ") || "日時"}・返事待ち）→ 新しい日時は出しません`
                        : `お客様が「${viewingThread.customerWish ?? ""}」`}
                      {checkViewingContinue
                        ? "。「よろしければご案内させて頂きます」で締めます"
                        : "。次の一手は書かず、ご査収で締めます（付けるなら「流れを続ける」）"}
                    </p>
                  )}
                  {viewingThread?.kind === "scheduled" && (
                    <p className="mt-1 px-1 text-[11px] text-[#90a4ae]">会話: 内覧の日時は決まっています（{viewingThread.slots.join(" / ") || "確定済み"}）→ 新しい日程は出しません</p>
                  )}
                  {/* 申込誘導 あり/なし */}
                  <div className="mt-2 flex items-center justify-between rounded-xl border border-[#d1d7db] bg-white px-3 py-2">
                    <span className="text-sm font-bold text-[#54656f]">申込誘導</span>
                    <div className="flex gap-1">
                      <button
                        onClick={() => { setCheckApplicationInvite(true); setShowCheckCalendar(false); setCheckViewingContinue(false); setViewingContinueAuto(false); }}
                        className={`rounded-lg px-4 py-1 text-sm font-bold transition ${checkApplicationInvite ? "bg-[#06c755] text-white" : "border border-[#d1d7db] bg-[#f0f2f5] text-[#54656f]"}`}
                      >
                        あり
                      </button>
                      <button
                        onClick={() => setCheckApplicationInvite(false)}
                        className={`rounded-lg px-4 py-1 text-sm font-bold transition ${!checkApplicationInvite ? "bg-[#54656f] text-white" : "border border-[#d1d7db] bg-[#f0f2f5] text-[#54656f]"}`}
                      >
                        なし
                      </button>
                    </div>
                  </div>
                  {/* 全て募集してた あり/なし */}
                  <div className="mt-2 flex items-center justify-between rounded-xl border border-[#d1d7db] bg-white px-3 py-2">
                    <span className="text-sm font-bold text-[#54656f]">全て募集してた</span>
                    <div className="flex gap-1">
                      <button
                        onClick={() => setCheckAllAvailable(true)}
                        className={`rounded-lg px-4 py-1 text-sm font-bold transition ${checkAllAvailable ? "bg-[#4CAF50] text-white" : "border border-[#d1d7db] bg-[#f0f2f5] text-[#54656f]"}`}
                      >
                        あり
                      </button>
                      <button
                        onClick={() => setCheckAllAvailable(false)}
                        className={`rounded-lg px-4 py-1 text-sm font-bold transition ${!checkAllAvailable ? "bg-[#54656f] text-white" : "border border-[#d1d7db] bg-[#f0f2f5] text-[#54656f]"}`}
                      >
                        なし
                      </button>
                    </div>
                  </div>
                  {/* 見積書テキスト同封 あり/なし
                      2026-10-13: 物件ごとのセット（CHECK_ESTIMATE_BUNDLE_ON）の時は、見積書を入れた物件に費用の文が必ず付く（送る前に並びと文を見られる）ので出さない */}
                  {CHECK_ESTIMATE_BUNDLE_ON ? (
                    <p className="mt-2 rounded-xl border border-[#e1bee7] bg-[#faf5fc] px-3 py-2 text-[11px] text-[#7B1FA2]">
                      見積書を入れた物件は「資料・見積書の画像 → 費用の文（【見積書送る】と同じ文）」を物件ごとに送り、最後に確認の結果の文を送ります（生成後に並びを表示）
                    </p>
                  ) : (
                  <div className="mt-2 flex items-center justify-between rounded-xl border border-[#d1d7db] bg-white px-3 py-2">
                    <span className="text-sm font-bold text-[#54656f]">見積書テキスト同封</span>
                    <div className="flex gap-1">
                      <button
                        onClick={() => setCheckIncludeEstimateText(true)}
                        className={`rounded-lg px-4 py-1 text-sm font-bold transition ${checkIncludeEstimateText ? "bg-[#7B1FA2] text-white" : "border border-[#d1d7db] bg-[#f0f2f5] text-[#54656f]"}`}
                      >
                        あり
                      </button>
                      <button
                        onClick={() => setCheckIncludeEstimateText(false)}
                        className={`rounded-lg px-4 py-1 text-sm font-bold transition ${!checkIncludeEstimateText ? "bg-[#54656f] text-white" : "border border-[#d1d7db] bg-[#f0f2f5] text-[#54656f]"}`}
                      >
                        なし
                      </button>
                    </div>
                  </div>
                  )}
                  {showCheckCalendar && (
                    <div className="mt-2 rounded-2xl border border-[#d1d7db] bg-[#f8f9fa] p-3">
                      <p className="mb-2 text-xs font-bold text-[#54656f]">内覧可能日時（自動取得）</p>
                      {checkCalendarLoading ? (
                        <p className="text-xs text-[#8696a0]">カレンダー取得中...</p>
                      ) : checkCalendarDays.length > 0 ? (
                        <div className="flex flex-col gap-1">
                          {checkCalendarDays.map((d, i) => (
                            <div key={i} className="text-xs">
                              <span className="font-semibold text-[#111b21]">{d.label}</span>
                              {d.fullyBooked ? (
                                <span className="ml-2 text-red-400">案内不可</span>
                              ) : (
                                <span className="ml-2 text-emerald-600">{d.slots[0]}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-[#8696a0]">取得できませんでした</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : estimateMultiMode ? (
            /* 見積書送る 複数件モード */
            <div className="mb-4">
              {/* 2026-12-06 作業員A（NEXT_PUBLIC_AIX_PROPERTY_CHOICE 既定 off）: 選ぶと①②③の空いている枠に送った見積書・物件資料が入る。見積書の無い部屋は見積書ツールを物件セットで開く */}
              {AIX_PROPERTY_CHOICE_ON && (
                <AixPropertyChoicePicker
                  conversationId={conversationId}
                  selectedKeys={Object.keys(choiceSlots)}
                  onPick={(c, select) => { void pickEstimateChoice(c, select); }}
                  title="🏠 AIX ツールの物件から選ぶ（複数選べます・①②③に順に入ります）"
                  note="「見積書あり」は送った見積書が入ります。無い部屋は右の「見積書ツールで作る」から"
                  extra={estimateToolLink}
                  sendback={{}} /* 2026-12-10 作業員L2（竹内さん 19:40・提案 96dcbb67・AIX_CHOICE_SENDBACK_MARK 既定 off）: お客様が送り返した部屋をピンクの枠で上に。複数の枠は先に選ばない */
                />
              )}
              <label className="mb-2 block text-xs font-semibold text-[#54656f]">見積書（①〜③枚）</label>
              <div className="flex flex-col gap-2">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="rounded-xl border border-[#e9edef] bg-[#f8f9fa] px-3 py-2">
                    <p className="mb-1.5 text-xs font-bold text-[#54656f]">{"①②③"[idx]} {estimateSlotNames[idx] ? <>{estimateSlotNames[idx]}<span className="ml-1 font-normal text-[#8696a0]">（お客様が書いた物件から自動・違えば別の見積書を入れる）</span></> : `物件${idx + 1}`}</p>
                    {estimateMultiPreviews[idx] ? (
                      <div className="relative mb-1 overflow-hidden rounded-xl border border-[#d1d7db]">
                        <img src={estimateMultiPreviews[idx] ?? undefined} alt={`見積書${idx + 1}`} className="max-h-24 w-full object-contain" />
                        <button
                          onClick={() => {
                            // ⑥ 固定長スロット: 詰めずに該当スロットのみnull化（files/previewsのindexずれ防止）
                            setEstimateMultiFiles(prev => prev.map((f, i) => i === idx ? null : f));
                            setEstimateMultiPreviews(prev => prev.map((p, i) => i === idx ? null : p));
                            sentImageIndexRef.current = -1; // 画像リストが変わるとindexがずれるためリセット
                            if (estimateMultiRefs[idx]?.current) estimateMultiRefs[idx].current!.value = "";
                          }}
                          className="absolute right-1 top-1 rounded-full bg-black/50 px-2 py-0.5 text-[10px] text-white"
                        >削除</button>
                      </div>
                    ) : estimateMultiFiles[idx] ? null : (
                      <button
                        onClick={() => estimateMultiRefs[idx]?.current?.click()}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#90a4ae] py-2 text-xs text-[#546e7a]"
                      >📎 見積書を追加{idx > 0 ? "（任意）" : ""}</button>
                    )}
                    {estPerProp && (
                      <div className="mb-1">
                        {estimateMultiPropPreviews[idx] ? (
                          <div className="relative mb-1 overflow-hidden rounded-xl border border-[#d1d7db]">
                            <img src={estimateMultiPropPreviews[idx] ?? undefined} alt={`物件資料${idx + 1}`} className="max-h-20 w-full object-contain" />
                            <button onClick={() => { setEstimateMultiPropFiles((p) => p.map((f, i) => (i === idx ? null : f))); setEstimateMultiPropPreviews((p) => p.map((v, i) => (i === idx ? null : v))); perPropStepsRef.current = new Set(); }}
                              className="absolute right-1 top-1 rounded-full bg-black/50 px-2 py-0.5 text-[10px] text-white">削除</button>
                          </div>
                        ) : (
                          <label className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#90a4ae] bg-white py-1.5 text-[11px] text-[#546e7a]">
                            🏠 物件資料を付ける（任意・見積書の前に送る）
                            <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                              const f = e.target.files?.[0]; if (!f) return;
                              setEstimateMultiPropFiles((p) => p.map((v, i) => (i === idx ? f : v))); perPropStepsRef.current = new Set();
                              const r = new FileReader(); r.onload = () => setEstimateMultiPropPreviews((p) => p.map((v, i) => (i === idx ? String(r.result ?? "") : v))); r.readAsDataURL(f);
                            }} />
                          </label>
                        )}
                        {(() => {
                          const k = estimateMultiFiles.map((f, i) => (f ? i : -1)).filter((i) => i >= 0).indexOf(idx);
                          return k >= 0 && estimatePerPropTexts[k] !== undefined ? (
                            <textarea value={estimatePerPropTexts[k]} onChange={(e) => { const v = e.target.value; setEstimatePerPropTexts((p) => p.map((t, i) => (i === k ? v : t))); }}
                              rows={5} className="mt-1 w-full resize-y rounded-lg border border-[#d1d7db] bg-white px-2 py-1 text-[12px] leading-5 text-[#111b21] outline-none" />
                          ) : null;
                        })()}
                      </div>
                    )}
                    <input
                      ref={estimateMultiRefs[idx]}
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        // ⑥ 固定長スロット: filter(Boolean)で詰めない（files/previewsのindexずれ防止）
                        setEstimateMultiFiles(prev => prev.map((v, i) => i === idx ? f : v));
                        sentImageIndexRef.current = -1; // 画像リストが変わるとindexがずれるためリセット
                        const r = new FileReader();
                        r.onload = () => {
                          setEstimateMultiPreviews(prev => prev.map((v, i) => i === idx ? String(r.result ?? "") : v));
                        };
                        r.readAsDataURL(f);
                      }}
                      className="hidden"
                    />
                  </div>
                ))}
              </div>
              {/* 見積書送る（複数件）: 申込誘導バッジ */}
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setEstimateWithAppeal(v => !v)}
                  className="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold text-white transition-all"
                  style={{ backgroundColor: estimateWithAppeal ? "#E53935" : "#9E9E9E" }}
                >
                  {estimateWithAppeal ? "✓ " : ""}申込誘導
                </button>
                <p className="mt-1 text-[11px] text-[#90a4ae]">
                  ONにすると見積書・金額文の後に申込誘導メッセージを追加送信します
                </p>
              </div>
            </div>
          ) : config.requiresImage ? (
            /* その他の画像あきアクション */
            <div className="mb-4">
              {/* 2026-12-06 作業員A（NEXT_PUBLIC_AIX_PROPERTY_CHOICE 既定 off）: 1件＝選ぶと送った見積書（あれば）と物件資料が入る・見積書の無い部屋は見積書ツールを物件セットで開く */}
              {actionType === "estimate_sheet" && AIX_PROPERTY_CHOICE_ON && (
                <AixPropertyChoicePicker
                  conversationId={conversationId}
                  selectedKeys={Object.keys(choiceSlots)}
                  onPick={(c, select) => { void pickEstimateChoice(c, select); }}
                  title="🏠 AIX ツールの物件から選ぶ（押すと見積書・物件資料が入ります）"
                  note="「見積書あり」は送った見積書が入ります。無い部屋は右の「見積書ツールで作る」から"
                  extra={estimateToolLink}
                  sendback={{ preselectMax: 1 }} /* 2026-12-10 作業員L2: 送り返しが1部屋で確かな時は先に選ぶ（AIX_CHOICE_SENDBACK_PRESELECT 既定 off） */
                />
              )}
              {/* 見積書送る: 物件資料（任意）ピッカー */}
              {actionType === "estimate_sheet" && (
                <div className="mb-3">
                  <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                    物件資料 <span className="font-normal text-[#90a4ae]">（任意・一緒に送る場合）</span>
                  </label>
                  {estimatePropertyPreview ? (
                    <div className="relative mb-2 overflow-hidden rounded-2xl border border-[#d1d7db]">
                      <img src={estimatePropertyPreview} alt="物件資料" className="max-h-28 w-full object-contain" />
                      <button
                        onClick={() => { setEstimatePropertyFile(null); setEstimatePropertyPreview(""); if (estimatePropertyInputRef.current) estimatePropertyInputRef.current.value = ""; }}
                        className="absolute right-2 top-2 rounded-full bg-black/50 px-3 py-1 text-xs text-white"
                      >削除</button>
                    </div>
                  ) : (
                    <button
                      onClick={() => estimatePropertyInputRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#90a4ae] py-2 text-xs font-semibold text-[#546e7a] hover:bg-gray-50"
                    >📎 物件資料を追加する（スキップ可）</button>
                  )}
                  <input
                    ref={estimatePropertyInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setEstimatePropertyFile(f);
                      sentStepRef.current = {}; // ② 添付ファイルが変わったら送信済みステップをリセット
                      const r = new FileReader();
                      r.onload = () => setEstimatePropertyPreview(String(r.result ?? ""));
                      r.readAsDataURL(f);
                    }}
                    className="hidden"
                  />
                </div>
              )}
              {/* 見積書送る: 申込誘導バッジ（ON時は 見積書画像→金額文→申込誘導文 の順で送信） */}
              {actionType === "estimate_sheet" && (
                <div className="mb-3">
                  <button
                    type="button"
                    onClick={() => setEstimateWithAppeal(v => !v)}
                    className="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold text-white transition-all"
                    style={{ backgroundColor: estimateWithAppeal ? "#E53935" : "#9E9E9E" }}
                  >
                    {estimateWithAppeal ? "✓ " : ""}申込誘導
                  </button>
                  <p className="mt-1 text-[11px] text-[#90a4ae]">
                    ONにすると見積書・金額文の後に申込誘導メッセージを追加送信します
                  </p>
                </div>
              )}
              <label className="mb-1 block text-xs font-semibold text-[#54656f]">見積書画像</label>
              {imagePreview ? (
                <div className="relative mb-2 overflow-hidden rounded-2xl border border-[#d1d7db]">
                  <img src={imagePreview} alt="選択画像" className="max-h-48 w-full object-contain" />
                  <button
                    onClick={() => { setImageFile(null); setImagePreview(""); setPreview(""); setParsedEstimate(null); if (fileInputRef.current) fileInputRef.current.value = ""; }}
                    className="absolute right-2 top-2 rounded-full bg-black/50 px-3 py-1 text-xs text-white"
                  >変更</button>
                </div>
              ) : (
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-blue-200 py-6 text-sm font-semibold text-[#2196F3] hover:bg-blue-50"
                >📷 {config.imageLabel}</button>
              )}
              <input ref={fileInputRef} type="file" accept="image/*" onChange={onSelectImage} className="hidden" />
              {/* 🎁 キャンペーン（2026-09-18 竹内）: 見積書画像の下。入れると2通目（カバーレター）に1文が入る。
                  中身はスタッフの言葉をそのまま使う（こちらで特典・期限・金額を作らない）。骨組みは実送信の形 */}
              {actionType === "estimate_sheet" && (
                <div className="mt-3 rounded-xl border border-[#ffe0b2] bg-[#fffaf3] px-2.5 py-2">
                  <p className="text-[11px] font-bold text-[#8d6e63]">
                    🎁 キャンペーン <span className="font-normal text-[#bcaaa4]">（入れると2通目に入ります・任意）</span>
                  </p>
                  <textarea
                    value={estimateCampaign}
                    onChange={(e) => setEstimateCampaign(e.target.value)}
                    rows={2}
                    placeholder={CAMPAIGN_PLACEHOLDER}
                    className="mt-1.5 w-full resize-none rounded-lg border border-gray-200 px-2 py-1.5 text-xs leading-relaxed outline-none focus:border-orange-400"
                  />
                  {estimateCampaign.trim() && (
                    <p className="mt-1 text-[10px] leading-relaxed text-[#a1887f]">
                      2通目に入る文: {buildCampaignLine(estimateCampaign)?.line ?? ""}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : null}

          {/* 追客: サブモード専用UI */}
          {actionType === "followup_revive" && followupSubMode === "apply_supplement" && (
            <div className="mb-3 rounded-xl border border-orange-200 bg-orange-50 p-3">
              <p className="mb-1 text-xs font-bold text-orange-700">📋 申込補足情報 催促モード</p>
              <p className="mb-2 text-[11px] text-orange-600 leading-relaxed">
                不足している書類・情報を確認してからAI生成してください。<br/>
                追記メモに「まだ頂けていない書類」を入力すると精度が上がります。
              </p>
            </div>
          )}
          {actionType === "followup_revive" && followupSubMode === "search_continue" && (
            <div className="mb-3">
              <div className="mb-2 rounded-xl border border-green-200 bg-green-50 p-3">
                <p className="mb-1 text-xs font-bold text-green-700">🏠 物件探し継続確認モード</p>
                <p className="text-[11px] text-green-600">新着物件をアナウンスして継続を確認するメッセージを生成します</p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#54656f]">新しい物件名<span className="ml-1 font-normal text-[#90a4ae]">（任意）</span></label>
                <input
                  value={followupPropertyName}
                  onChange={(e) => setFollowupPropertyName(e.target.value)}
                  placeholder="例：グランドコート渋谷 301号室"
                  className="w-full rounded-xl border border-[#d1d7db] bg-white px-3 py-2 text-sm outline-none focus:border-green-400"
                />
              </div>
            </div>
          )}

          {/* 全力サポート: エリア・補足・任意画像 */}
          {actionType === "zenryoku_support" && (
            <div className="mb-3 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                  探しているエリア <span className="ml-1 font-normal text-[#E53935]">（必須）</span>
                </label>
                {prefillTag("zenryokuArea", zenryokuArea)}
                <input
                  value={zenryokuArea}
                  onChange={(e) => { setZenryokuArea(e.target.value); setPreview(""); }}
                  placeholder="例：天満・難波周辺"
                  className="w-full rounded-xl border border-[#d1d7db] bg-white px-3 py-2 text-sm outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                  補足メモ <span className="ml-1 font-normal text-[#90a4ae]">（任意）</span>
                </label>
                <textarea
                  value={zenryokuMemo}
                  onChange={(e) => { setZenryokuMemo(e.target.value); setPreview(""); }}
                  placeholder="例：家賃が上限超えのため非推奨"
                  rows={2}
                  className="w-full resize-none rounded-xl border border-[#d1d7db] bg-white px-3 py-2 text-sm outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                  画像添付 <span className="ml-1 font-normal text-[#90a4ae]">（任意・複数可）</span>
                </label>
                {zenryokuImagePreviews.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    {zenryokuImagePreviews.map((prev, idx) => (
                      <div key={idx} className="relative h-20 w-20 overflow-hidden rounded-xl border border-[#d1d7db] shrink-0">
                        <img src={prev} alt={`添付${idx + 1}`} className="h-full w-full object-cover" />
                        <button
                          onClick={() => {
                            setZenryokuImages(imgs => imgs.filter((_, i) => i !== idx));
                            setZenryokuImagePreviews(prevs => prevs.filter((_, i) => i !== idx));
                          }}
                          className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] text-white leading-none"
                        >✕</button>
                      </div>
                    ))}
                  </div>
                )}
                <button
                  onClick={() => zenryokuImageInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#90a4ae] py-2 text-xs font-semibold text-[#546e7a] hover:bg-gray-50"
                >
                  📎 {zenryokuImagePreviews.length > 0 ? `画像を追加（現在${zenryokuImagePreviews.length}枚）` : "画像を追加する（スキップ可）"}
                </button>
                <input
                  ref={zenryokuImageInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    if (!files.length) return;
                    files.forEach(f => {
                      setZenryokuImages(prev => [...prev, f]);
                      const reader = new FileReader();
                      reader.onload = () => setZenryokuImagePreviews(prev => [...prev, String(reader.result ?? "")]);
                      reader.readAsDataURL(f);
                    });
                    if (zenryokuImageInputRef.current) zenryokuImageInputRef.current.value = "";
                  }}
                  className="hidden"
                />
              </div>
            </div>
          )}

          {/* 内覧へ！: 退去予定物件 / 内覧日指定ありトグル */}
          {actionType === "viewing_invite" && (
            <div className="mb-3">
              {/* 物件名（任意）: 手入力 or 画像貼り付け/選択でOCR自動入力（退去予定物件モードは専用入力があるため非表示） */}
              {!viewingIsVacancy && (
                <div
                  className="mb-2"
                  onPaste={(e) => {
                    const item = Array.from(e.clipboardData.items).find(it => it.type.startsWith("image/"));
                    const f = item?.getAsFile();
                    if (f) { e.preventDefault(); void extractViewingPropertyName(f); }
                  }}
                >
                  {/* 2026-10-06 竹内（チンシャン事例）「実際に送った物件のところ 読み取って選択できるようにする」: 内覧へ！も同じ候補（1つ選ぶ・物件名と資料の画像） */}
                  <SentPropertyPicker
                    conversationId={conversationId}
                    selected={viewingMulti ? splitViewingNames(viewingPropertyName).map((name) => ({ name })) : viewingPropertyName ? [{ name: viewingPropertyName }] : []}
                    multiple={viewingMulti}
                    onToggle={(c, select) => {
                      if (viewingMulti) {
                        setViewingPropertyName((v) => toggleViewingNames(v, c, select));
                        if (select) setViewingPropImagePreview(c.imageUrl ?? "");
                        else setViewingPropImagePreview((u) => (u && u === c.imageUrl ? "" : u));
                        return;
                      }
                      setViewingPropertyName(select ? c.label : ""); setViewingPropImagePreview(select ? (c.imageUrl ?? "") : "");
                    }}
                    onLoaded={(cands) => {
                      setViewingInviteCands(cands);
                      const turn = { customerText: latestCustomerTurnText(recentMessages ?? []), currentName: viewingPropertyName, turnStartAt: latestCustomerTurnStartAt(recentMessages ?? []) };
                      const p = viewingMulti ? preselectViewingInvite(cands, turn) : preselectViewingCandidates(cands, { mode: "invite", ...turn });
                      setViewingPickNote(p.reason);
                      const picked = cands.filter((x) => p.keys.includes(x.key));
                      if (picked.length && !viewingPropertyName) {
                        setViewingPropertyName(viewingMulti ? picked.map((x) => x.label).join(VIEWING_NAMES_SEP) : picked[0].label);
                        setViewingPropImagePreview(picked[0].imageUrl ?? "");
                      }
                    }}
                    note={viewingPickNote ? `💬 ${viewingPickNote}` : undefined}
                    accent="emerald"
                  />
                  <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                    物件名 <span className="font-normal text-[#90a4ae]">（任意・画像貼り付けで自動入力）</span>
                  </label>
                  {prefillTag("viewingPropertyName", viewingPropertyName)}
                  <div className="flex items-center gap-2">
                    <input
                      value={viewingPropertyName}
                      onChange={(e) => setViewingPropertyName(e.target.value)}
                      placeholder="物件名を入力..."
                      className="w-full rounded-xl border border-[#d1d7db] bg-white px-3 py-2 text-sm outline-none focus:border-emerald-400"
                    />
                    <button
                      type="button"
                      onClick={() => viewingPropInputRef.current?.click()}
                      className="shrink-0 rounded-full bg-[#f0f2f5] px-3 py-1.5 text-xs font-bold text-[#54656f]"
                    >
                      📎 画像
                    </button>
                    <input
                      ref={viewingPropInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void extractViewingPropertyName(f);
                        if (viewingPropInputRef.current) viewingPropInputRef.current.value = "";
                      }}
                    />
                  </div>
                  {isExtractingPropertyName && (
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-[#90a4ae]">
                      <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
                      画像から物件名を読み取り中...
                    </p>
                  )}
                  {viewingPropImagePreview && (
                    <div className="relative mt-1 inline-block">
                      <img src={viewingPropImagePreview} alt="物件資料" className="h-16 rounded-lg border border-[#d1d7db] object-cover" />
                      <button
                        type="button"
                        onClick={() => setViewingPropImagePreview("")}
                        className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#54656f] text-[10px] text-white"
                      >×</button>
                    </div>
                  )}
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewingIsVacancy(v => !v)}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-all ${viewingIsVacancy ? "bg-orange-500 text-white" : "bg-[#f0f2f5] text-[#54656f]"}`}
                >
                  🏚️ 退去予定物件
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewingSpecificMode(prev => {
                      const next = !prev;
                      setViewingSpecificTimes("");
                      if (next) {
                        // 内覧日指定あり ON: お客様の最新の発言の希望日（無ければ最初の空き枠）をカレンダーに反映
                        const defaults = resolveViewingSpecificDefaults(viewingCalendarDays, viewingRequested);
                        if (defaults) {
                          viewingAutoDateRef.current = defaults.date;
                          setViewingSpecificDate(defaults.date);
                          setViewingSpecificTimes(defaults.times);
                          // 採用した日付に一致する日のみチェック（本日は指定がなければチェックしない）
                          setViewingSlotEnabled(slotsMatchingDates(viewingCalendarDays, defaults.date));
                        } else {
                          // お客様の日付の指定なし → 日程・時間は空欄のまま（手動入力を促す）
                          // 2026-10-05 竹内（ゆいと事例）「日程はお客さんから指定がなければいれない」: 旧は本日以外の空いている日を全部 ON にしていた → 今のチェックのまま（足さない）
                          setViewingSpecificDate("");
                        }
                      } else {
                        // OFF: 通常モードに戻す。2026-10-05 竹内（ゆいと事例）: 戻す時のチェックも開いた時と同じ関数（日付以外のお客様の指定だけ・無ければ入れない）
                        setViewingSpecificDate("");
                        viewingAutoDateRef.current = "";
                        setViewingSlotEnabled(resolveViewingInvitePrefill({
                          days: viewingCalendarDays,
                          spec: viewingDateSpec.kind === "dates" ? { kind: "none" } : viewingDateSpec,
                          vacancyEnabled: resolveVacancySlotEnabled(viewingCalendarDays, viewingVacancyFromYmd, 3),
                          noSpec: noSpecBehaviorFromEnv(process.env.NEXT_PUBLIC_VIEWING_INVITE_PREFILL),
                        }).enabled);
                      }
                      return next;
                    });
                  }}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-all ${viewingSpecificMode ? "bg-blue-500 text-white" : "bg-[#f0f2f5] text-[#54656f]"}`}
                >
                  📅 内覧日指定あり
                </button>
              </div>

              {viewingSpecificMode && (
                <div className="mt-2 rounded-xl border border-blue-200 bg-blue-50 p-3">
                  <p className="mb-2 text-xs font-bold text-blue-700">お客様が希望した日付の空き時間を「かしこまりました！！◯/◯お部屋ご案内させて頂きます」で返します</p>
                  <div className="mb-2">
                    <label className="mb-1 block text-xs font-semibold text-[#54656f]">日程 <span className="text-red-400">*</span></label>
                    <input
                      value={viewingSpecificDate}
                      onChange={(e) => setViewingSpecificDate(e.target.value)}
                      placeholder="例：9月18日"
                      className="w-full rounded-xl border border-[#d1d7db] bg-white px-3 py-2 text-sm outline-none focus:border-blue-400"
                    />
                    {(() => {
                      // 曜日は日本時間の暦で決める（入力の確認用に表示）
                      const ds = parseSpecificDates(viewingSpecificDate);
                      // 2026-09-19 竹内（a🤫 事例）: お客様が日付を言っていない時は自動で入れない。
                      //   空欄の理由をその場に出す（スタッフが「入れ忘れ」と迷わないように）
                      if (ds.length === 0) {
                        return viewingRequested.length === 0 ? (
                          <p className="mt-1 text-[11px] text-[#8696a0]">
                            お客様からの日付のご指定はありません（こちらから日にちを出す場合は下の「内覧可能日時」を使ってください）
                          </p>
                        ) : null;
                      }
                      const labels = ds.map((x) => `${x.m}/${x.d}(${weekdayForMonthDay(x.m, x.d) ?? "?"})`).join("・");
                      const booked = ds.some((x) => viewingCalendarDays.some((d) => d.fullyBooked && calendarDayIs(d.label, x.m, x.d)));
                      return (
                        <p className={`mt-1 text-[11px] ${booked ? "font-bold text-red-500" : "text-[#54656f]"}`}>
                          {labels}{booked ? " は予定が入っています（時間を確かめて入力してください）" : ""}
                        </p>
                      );
                    })()}
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#54656f]">時間 <span className="font-normal text-[#90a4ae]">（カレンダーの空き枠・複数はスペース区切り）</span></label>
                    <input
                      value={viewingSpecificTimes}
                      onChange={(e) => setViewingSpecificTimes(e.target.value)}
                      placeholder="例：11:00〜13:00 16:30〜18:30"
                      className="w-full rounded-xl border border-[#d1d7db] bg-white px-3 py-2 text-sm outline-none focus:border-blue-400"
                    />
                  </div>
                </div>
              )}

              {viewingIsVacancy && (
                <div className="mt-2 rounded-xl border border-orange-200 bg-orange-50 p-3">
                  {/* 2026-10-28 竹内さん #8（じゅな 10/25）: 送った物件の候補から選ぶ（話の流れで決まった物件を先に選ぶ・退去予定日は送った資料の読み取りから・NEXT_PUBLIC_VIEWING_VACANCY_PICK=on） */}
                  {viewingVacancyPickOn(process.env.NEXT_PUBLIC_VIEWING_VACANCY_PICK) && (
                    <SentPropertyPicker
                      conversationId={conversationId}
                      selected={viewingVacancyName ? [{ name: viewingVacancyName }] : []}
                      onToggle={(c, select) => { void applyVacancyCandidate(select ? c : null); }}
                      onLoaded={(cands) => {
                        if (viewingVacancyName.trim()) return;
                        const turn = { customerText: latestCustomerTurnText(recentMessages ?? []), currentName: viewingVacancyName, turnStartAt: latestCustomerTurnStartAt(recentMessages ?? []) };
                        const p = preselectViewingCandidates(cands, { mode: "invite", ...turn });
                        const byTurn = cands.find((x) => p.keys.includes(x.key));
                        const byBrain = brainPickName ? cands.find((x) => sameAsPreferred(x.name, x.room, brainPickName)) : undefined;
                        const pick = byTurn ?? byBrain ?? null;
                        if (pick) void applyVacancyCandidate(pick);
                      }}
                      accent="sky"
                    />
                  )}
                  {/* 物件資料OCR（任意） */}
                  <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                    物件資料<span className="ml-1 font-normal text-[#90a4ae]">（画像から物件名を自動取得・任意）</span>
                  </label>
                  {viewingVacancyPreview ? (
                    <div className="relative mb-2 overflow-hidden rounded-xl border border-orange-200">
                      <img src={viewingVacancyPreview} alt="物件資料" className="max-h-24 w-full object-contain" />
                      <button
                        onClick={() => { setViewingVacancyFile(null); setViewingVacancyPreview(""); setViewingVacancyName(""); }}
                        className="absolute right-2 top-2 rounded-full bg-black/50 px-2 py-0.5 text-[10px] text-white"
                      >変更</button>
                      {viewingVacancyOcrLoading && (
                        <div className="absolute inset-0 flex items-center justify-center bg-white/70 text-xs font-bold text-orange-600">
                          <span className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-orange-500 border-t-transparent" />
                          読み取り中...
                        </div>
                      )}
                    </div>
                  ) : (
                    <button
                      onClick={() => viewingVacancyInputRef.current?.click()}
                      className="mb-2 flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-orange-300 bg-white py-3 text-xs font-bold text-orange-500"
                    >📸 物件資料を読み込む（スキップ可）</button>
                  )}
                  <input
                    ref={viewingVacancyInputRef}
                    type="file" accept="image/*" className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setViewingVacancyFile(f);
                      const reader = new FileReader();
                      reader.onload = async () => {
                        const dataUrl = String(reader.result ?? "");
                        setViewingVacancyPreview(dataUrl);
                        setViewingVacancyOcrLoading(true);
                        try {
                          const base64 = dataUrl.split(",")[1];
                          const mime = (dataUrl.split(";")[0].split(":")[1] || "image/jpeg") as "image/jpeg" | "image/png" | "image/webp" | "image/gif";
                          const res = await fetch("/api/extract-meeting-place", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ image_base64: base64, media_type: mime }),
                          });
                          await ensureOk(res);
                          const data = await res.json() as { ok: boolean; name?: string };
                          if (data.ok && data.name) setViewingVacancyName(data.name);
                        } catch (e) { console.error("[AixModal] 物件資料OCR失敗:", e); setError("OCRの読み取りに失敗しました。手動で入力してください。"); } finally { setViewingVacancyOcrLoading(false); }
                      };
                      reader.readAsDataURL(f);
                    }}
                  />

                  {/* 物件名 */}
                  <div className="mb-2">
                    <label className="mb-1 block text-xs font-semibold text-[#54656f]">物件名 <span className="text-red-400">*</span></label>
                    <input
                      value={viewingVacancyName}
                      onChange={(e) => setViewingVacancyName(e.target.value)}
                      placeholder="例：エムズ新大阪"
                      className="w-full rounded-xl border border-[#d1d7db] bg-white px-3 py-2 text-sm outline-none focus:border-orange-400"
                    />
                  </div>

                  {/* 退去予定日 */}
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#54656f]">退去予定日 <span className="text-red-400">*</span></label>
                    <input
                      value={viewingVacancyMoveOut}
                      onChange={(e) => setViewingVacancyMoveOut(e.target.value)}
                      placeholder="例：7月31日"
                      className="w-full rounded-xl border border-[#d1d7db] bg-white px-3 py-2 text-sm outline-none focus:border-orange-400"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 内覧へ！: カレンダースロット選択 */}
          {actionType === "viewing_invite" && (
            <div className="mb-4">
              <p className="mb-2 text-xs font-bold text-[#54656f]">内覧可能日時（カレンダーから自動取得）</p>
              {/* 2026-10-05 竹内（ゆいと事例）「日程はお客さんから指定がなければいれない」: なぜこの日にチェックが入った／入っていないか */}
              {viewingPrefillReason && !viewingCalendarLoading && (
                <p className="mb-2 text-[11px] text-[#8696a0]">✓ {viewingPrefillReason}</p>
              )}
              {/* 2026-09-30 竹内: 件数で枠の長さ（1件＝1〜2時間）・エリアで前後の予定との間（移動時間）を決める */}
              <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-[#54656f]">
                <span className="font-bold">件数</span>
                {[1, 2, 3, 4].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setViewingInviteCount(n)}
                    className={`rounded-full px-2.5 py-1 font-bold ${viewingInviteCount === n ? "bg-emerald-500 text-white" : "bg-[#f0f2f5] text-[#54656f]"}`}
                  >{n === 4 ? "4件〜" : `${n}件`}</button>
                ))}
                <input
                  value={viewingInviteArea}
                  onChange={(e) => setViewingInviteArea(e.target.value)}
                  placeholder="エリア（任意・例: 浪速区／東大阪市）"
                  className="min-w-0 flex-1 rounded-lg border border-[#d1d7db] bg-white px-2 py-1 text-[11px] outline-none focus:border-emerald-400"
                />
              </div>
              {viewingInvitePlaceKey && (
                <p className="mb-2 text-[10px] text-[#8696a0]">📍 {viewingInvitePlaceKey}（他の予定との間はこの場所からの移動時間で空けます）</p>
              )}
              {/* 2026-09-19 竹内（a🤫 事例）: 退去予定物件は退去日の翌日から。退去前の日は出さない */}
              {viewingVacancyFromYmd && (
                <p className="mb-2 rounded-lg bg-orange-50 px-2.5 py-1.5 text-[11px] font-bold text-orange-700">
                  🏚️ {vacancyDateLabel(viewingVacancyMoveOut)}退去予定 → {viewableFromVacancyDate(viewingVacancyMoveOut)}以降でご案内（退去前の日は選べません）
                </p>
              )}
              {viewingCalendarLoading ? (
                <div className="flex items-center gap-2 rounded-xl bg-[#f0f2f5] px-3 py-2.5 text-sm text-[#8696a0]">
                  <span className="inline-block animate-spin">⏳</span>
                  <span>カレンダー読み込み中...</span>
                </div>
              ) : viewingCalendarDays.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {viewingCalendarDays.map((d, i) => {
                    // 退去前（内覧できない日）は選べない・時間欄も出さない
                    const beforeViewable = isBeforeViewable(d.ymd, viewingVacancyFromYmd);
                    return (
                    <div key={i} className={`rounded-xl px-3 py-2.5 transition-all ${
                      beforeViewable
                        ? "bg-[#f0f2f5] opacity-60"
                        : d.fullyBooked
                        ? viewingSlotOverride[i] ? "bg-emerald-50 border border-emerald-200" : "bg-red-50"
                        : viewingSlotEnabled[i] ? "bg-emerald-50 border border-emerald-200" : "bg-[#f0f2f5]"
                    }`}>
                      <div className="flex items-center gap-2">
                        {/* ON/OFF トグル */}
                        <button
                          disabled={beforeViewable}
                          onClick={() => {
                            if (beforeViewable) return;
                            if (d.fullyBooked) {
                              setViewingSlotOverride(prev => { const n = [...prev]; n[i] = !n[i]; return n; });
                              if (!viewingSlotStarts[i]) setViewingSlotStarts(prev => { const n = [...prev]; n[i] = VIEWING_DAY_START; return n; });
                              if (!viewingSlotEnds[i]) setViewingSlotEnds(prev => { const n = [...prev]; n[i] = VIEWING_DAY_END; return n; });
                            } else {
                              setViewingSlotEnabled(prev => { const n = [...prev]; n[i] = !n[i]; return n; });
                            }
                          }}
                          className={`flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold transition-all ${
                            beforeViewable
                              ? "bg-[#e4e7ea] text-[#b0bec5]"
                              : d.fullyBooked
                              ? viewingSlotOverride[i] ? "bg-emerald-500 text-white" : "bg-red-200 text-red-400"
                              : viewingSlotEnabled[i] ? "bg-emerald-500 text-white" : "bg-[#d1d7db] text-[#8696a0]"
                          }`}
                        >{beforeViewable ? "–" : d.fullyBooked ? (viewingSlotOverride[i] ? "✓" : "×") : viewingSlotEnabled[i] ? "✓" : "○"}</button>
                        {/* 日付チップ */}
                        <span className={`font-bold text-xs flex-shrink-0 ${
                          beforeViewable
                            ? "text-[#b0bec5]"
                            : d.fullyBooked
                            ? viewingSlotOverride[i] ? "text-emerald-700" : "text-red-400"
                            : viewingSlotEnabled[i] ? "text-emerald-700" : "text-[#54656f]"
                        }`}>{d.label}</span>
                        {beforeViewable ? (
                          <span className="text-[10px] text-[#b0bec5]">退去前（内覧できません）</span>
                        ) : d.fullyBooked && !viewingSlotOverride[i] && (
                          <span className="text-red-400 text-[10px]">予定あり（タップで手動追加）</span>
                        )}
                        {/* 日程をずらす: この日を外して末尾日の翌日を追加 */}
                        {!beforeViewable && (
                          <button
                            onClick={() => shiftViewingDay(i)}
                            className="ml-auto flex-shrink-0 text-[10px] font-bold text-[#8696a0] hover:text-emerald-600 transition-colors"
                          >→ 日程をずらす</button>
                        )}
                      </div>
                      {!beforeViewable && (!d.fullyBooked || viewingSlotOverride[i]) && (
                        <div className="mt-2 flex items-center gap-1.5 pl-7">
                          <input
                            type="time"
                            value={viewingSlotStarts[i] ?? VIEWING_DAY_START}
                            onChange={(e) => { setViewingSlotStarts(prev => { const n = [...prev]; n[i] = e.target.value; return n; }); }}
                            onFocus={() => { if (!d.fullyBooked) setViewingSlotEnabled(prev => { const n = [...prev]; n[i] = true; return n; }); }}
                            className={`rounded-lg border px-2 py-1 text-xs font-bold outline-none ${
                              (d.fullyBooked ? viewingSlotOverride[i] : viewingSlotEnabled[i]) ? "border-emerald-300 bg-white text-emerald-700" : "border-[#d1d7db] bg-white text-[#54656f]"
                            }`}
                          />
                          <span className="text-[#8696a0] text-xs font-bold">〜</span>
                          <input
                            type="time"
                            value={viewingSlotEnds[i] ?? VIEWING_DAY_END}
                            onChange={(e) => { setViewingSlotEnds(prev => { const n = [...prev]; n[i] = e.target.value; return n; }); }}
                            onFocus={() => { if (!d.fullyBooked) setViewingSlotEnabled(prev => { const n = [...prev]; n[i] = true; return n; }); }}
                            className={`rounded-lg border px-2 py-1 text-xs font-bold outline-none ${
                              (d.fullyBooked ? viewingSlotOverride[i] : viewingSlotEnabled[i]) ? "border-emerald-300 bg-white text-emerald-700" : "border-[#d1d7db] bg-white text-[#54656f]"
                            }`}
                          />
                        </div>
                      )}
                    </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl bg-[#f0f2f5] px-3 py-2 text-xs text-[#8696a0]">カレンダー情報を取得できませんでした</div>
              )}
            </div>
          )}

          {/* 待ち合わせ専用UI */}
          {actionType === "meeting_place" && (
            <div className="mb-4">
              {/* 2026-10-06 竹内（ゆいと事例）: 物件資料の上に、この会話で送った物件の候補（見積書作成と同じ材料）。待ち合わせ＝1件目の内覧の物件なので1つだけ選ぶ */}
              <SentPropertyPicker
                conversationId={conversationId}
                selected={meetingPropertyName ? [{ name: meetingPropertyName }] : []}
                onToggle={(c, select) => applyMeetingCandidate(select ? c : null)}
                onLoaded={(cands) => {
                  const p = preselectViewingCandidates(cands, { mode: "meeting", customerText: latestCustomerTurnText(recentMessages ?? []), currentName: meetingPropertyName, turnStartAt: latestCustomerTurnStartAt(recentMessages ?? []) });
                  setMeetingPickNote(p.reason);
                  const c = cands.find((x) => p.keys.includes(x.key));
                  // 欄が空の時・欄の物件名と同じ候補の時だけ入れる（スタッフが入れた物・画像の読み取りは上書きしない）
                  if (c && (!meetingPropertyName || !meetingPropertyAddress) && !meetingPropertyFile) applyMeetingCandidate(c);
                }}
                note={meetingPickNote ? `💬 ${meetingPickNote}` : "待ち合わせは1件目に内覧するお部屋です（複数のお部屋の時は1件目を選んでください）"}
                accent="sky"
              />
              {/* 物件資料画像 OCR */}
              <div className="mb-3">
                <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                  物件資料<span className="ml-1 font-normal text-[#90a4ae]">（画像から物件名・住所を自動取得）</span>
                </label>
                {meetingPropertyPreview ? (
                  <div className="relative mb-2 overflow-hidden rounded-xl border border-sky-200">
                    <img src={meetingPropertyPreview} alt="物件資料" className="max-h-28 w-full object-contain" />
                    <button
                      onClick={() => { setMeetingPropertyFile(null); setMeetingPropertyPreview(""); setMeetingPropertyName(""); setMeetingPropertyAddress(""); setMeetingAddressOcr(""); }}
                      className="absolute right-2 top-2 rounded-full bg-black/50 px-2 py-0.5 text-[10px] text-white"
                    >変更</button>
                    {meetingOcrLoading && (
                      <div className="absolute inset-0 flex items-center justify-center bg-white/70 text-xs font-bold text-sky-600">
                        <span className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
                        読み取り中...
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    onClick={() => meetingPropertyInputRef.current?.click()}
                    className="mb-2 flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-sky-300 bg-sky-50 py-3 text-xs font-bold text-sky-600"
                  >📸 物件資料を読み込む（スキップ可）</button>
                )}
                <input
                  ref={meetingPropertyInputRef}
                  type="file" accept="image/*" className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setMeetingPropertyFile(f);
                    const reader = new FileReader();
                    reader.onload = async () => {
                      const dataUrl = String(reader.result ?? "");
                      setMeetingPropertyPreview(dataUrl);
                      setMeetingOcrLoading(true);
                      try {
                        const base64 = dataUrl.split(",")[1];
                        const mime = (dataUrl.split(";")[0].split(":")[1] || "image/jpeg") as "image/jpeg" | "image/png" | "image/webp" | "image/gif";
                        const res = await fetch("/api/extract-meeting-place", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          // 2026-10-01: 会話も渡す（住所が丁目までの時、売上サポの同じ物件の資料の所在地で番地まで補う）
                          body: JSON.stringify({ image_base64: base64, media_type: mime, conversation_id: conversationId }),
                        });
                        await ensureOk(res);
                        const data = await res.json() as { ok: boolean; name?: string; address?: string; address_source?: string; address_ocr?: string };
                        if (data.ok) {
                          if (data.name) setMeetingPropertyName(data.name);
                          if (data.address) setMeetingPropertyAddress(data.address);
                          setMeetingAddressOcr(data.address_source === "material" ? (data.address_ocr ?? "") : "");
                        }
                      } catch (e) { console.error("[AixModal] 待ち合わせOCR失敗:", e); setError("OCRの読み取りに失敗しました。手動で入力してください。"); } finally { setMeetingOcrLoading(false); }
                    };
                    reader.readAsDataURL(f);
                  }}
                />
              </div>
              {/* 物件名 + 住所 */}
              <div className="mb-3">
                <label className="mb-1 block text-xs font-semibold text-[#54656f]">物件名 <span className="text-red-400">*</span></label>
                {prefillTag("meetingPropertyName", meetingPropertyName)}
                <input
                  value={meetingPropertyName}
                  onChange={(e) => setMeetingPropertyName(e.target.value)}
                  placeholder="例：クラウンハイム夕陽丘"
                  className="w-full rounded-xl border border-[#d1d7db] px-3 py-2 text-sm outline-none focus:border-[#2196F3]"
                />
              </div>
              <div className="mb-3">
                <label className="mb-1 block text-xs font-semibold text-[#54656f]">住所<span className="ml-1 font-normal text-[#90a4ae]">（任意）</span></label>
                <input
                  value={meetingPropertyAddress}
                  onChange={(e) => { setMeetingPropertyAddress(e.target.value); setMeetingAddressOcr(""); }}
                  placeholder="例：大阪府大阪市天王寺区下寺町2丁目3-11"
                  className={`w-full rounded-xl border px-3 py-2 text-sm outline-none focus:border-[#2196F3] ${meetingAddressProblem(meetingPropertyAddress) ? "border-red-400 bg-red-50" : "border-[#d1d7db]"}`}
                />
                {/* 2026-10-01 竹内（YUMA「天満3丁目」）: 番地が無い住所はそのままでは作成・送信できない（スタッフが資料で確かめて入れる） */}
                {meetingAddressProblem(meetingPropertyAddress) && (
                  <p className="mt-1 text-[11px] font-bold text-red-500">⚠️ {meetingAddressProblem(meetingPropertyAddress)}（例: 天満3丁目 → 天満3丁目1-27）</p>
                )}
                {meetingAddressOcr && !meetingAddressProblem(meetingPropertyAddress) && (
                  <p className="mt-1 text-[11px] text-[#54656f]">📄 資料の読み取りは「{meetingAddressOcr}」まで → 売上サポの物件資料の所在地で番地まで補いました</p>
                )}
              </div>
              {/* 日程 + 時間 */}
              <div className="mb-1">
                <label className="mb-1 block text-xs font-semibold text-[#54656f]">日程 <span className="text-red-400">*</span></label>
                <input
                  value={meetingDate}
                  onChange={(e) => setMeetingDate(e.target.value)}
                  placeholder="例：6/22（月）"
                  className="w-full rounded-xl border border-[#d1d7db] px-3 py-2 text-sm outline-none focus:border-[#2196F3]"
                />
              </div>
              <div className="mb-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#54656f]">
                    時間 <span className="font-normal text-[#90a4ae]">（任意）</span>
                  </label>
                  {meetingTime && (
                    <button
                      type="button"
                      onClick={() => setMeetingTime("")}
                      className="text-[11px] text-[#8696a0] underline"
                    >クリア</button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="time"
                    value={meetingTime}
                    onChange={(e) => setMeetingTime(e.target.value)}
                    className={`w-full rounded-xl border px-4 py-3 text-[15px] font-bold outline-none transition-colors ${meetingTime ? "border-sky-400 bg-sky-50 text-sky-700 focus:border-sky-500" : "border-[#d1d7db] bg-white text-[#111b21] focus:border-[#2196F3]"}`}
                  />
                  {!meetingTime && (
                    <span className="pointer-events-none absolute inset-0 flex items-center px-4 text-sm text-[#b0bec5]">
                      タップして時間を選択
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[10px] text-[#8696a0]">
                  {meetingTime
                    ? `✅ 「${meetingDate || "〇〇日"} ${meetingTime}に ... お待ち合わせで何卒よろしくお願い致します！！」`
                    : "💬 未選択 → AIがLINEの会話から待ち合わせ時間を自動読み取りして文を生成します"}
                </p>
              </div>
            </div>
          )}

          {/* 電話をかける専用UI（2026-09-15 竹内・H 事例）: LINEコールの「電話をかける」ボタン＋案内文。通話URLはアカウントごとに1回登録 */}
          {actionType === "phone_call" && (() => {
            const inputCls = "w-full rounded-xl border border-[#d1d7db] px-3 py-2 text-sm outline-none focus:border-[#06C755]";
            return (
              <div className="mb-4">
                <div className="mb-3 rounded-2xl border border-[#d1d7db] bg-white p-3">
                  <p className="mb-2 text-center text-[20px]">📞</p>
                  <p className="text-[14px] font-bold text-[#111b21]">通話リクエスト</p>
                  <p className="mb-2 text-[11px] text-[#667781]">下のボタンをタップすると、このアカウントに電話をかけることができます。</p>
                  <div className="rounded-lg bg-[#06C755] py-2 text-center text-[13px] font-bold text-white">電話をかける</div>
                  <p className="mt-1.5 text-[10px] text-[#8696a0]">↑ このカードを先に送り、続けて下の案内文を送ります（お客様がボタンを押すと公式LINE{callUrlInfo.accountLabel ? `（${callUrlInfo.accountLabel}）` : ""}に電話がつながります）</p>
                </div>
                {callUrlInfo.loading ? (
                  <p className="mb-3 text-[11px] text-[#8696a0]">通話URLを確認しています…</p>
                ) : callUrlInfo.url && !callUrlEditing ? (
                  <p className="mb-3 text-[11px] text-[#2E7D32]">
                    ✅ 通話URL登録済み{callUrlInfo.accountLabel ? `（${callUrlInfo.accountLabel}）` : ""}
                    <button type="button" onClick={() => { setCallUrlEditing(true); setCallUrlInput(callUrlInfo.url ?? ""); }} className="ml-2 text-[#2196F3] underline">変更</button>
                  </p>
                ) : (
                  <div className="mb-3 rounded-xl border border-orange-200 bg-orange-50 p-3">
                    <p className="mb-1 text-[12px] font-bold text-orange-700">LINEコールの通話URLを登録してください{callUrlInfo.accountLabel ? `（${callUrlInfo.accountLabel}）` : ""}</p>
                    <p className="mb-2 text-[10px] leading-relaxed text-[#667781]">LINE公式アカウント管理画面 → 設定 → チャット → 通話 →「LINEコールを告知」のURLをコピーして貼り付け（アカウントごとに1回だけ）。通話リクエストの有効期限を設定しているとURLが使えません</p>
                    <input value={callUrlInput} onChange={(e) => setCallUrlInput(e.target.value)} placeholder="https://line.me/… または https://lin.ee/…" className={inputCls} />
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => void saveCallUrl()} disabled={callUrlSaving || !callUrlInput.trim()} className="flex-1 rounded-full bg-[#06C755] py-2 text-[12px] font-bold text-white disabled:opacity-40">{callUrlSaving ? "登録中…" : "登録する"}</button>
                      {callUrlInfo.url && (
                        <button type="button" onClick={() => { setCallUrlEditing(false); setCallUrlInput(""); }} className="rounded-full border border-[#d1d7db] px-4 py-2 text-[12px] text-[#54656f]">やめる</button>
                      )}
                    </div>
                  </div>
                )}
                <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                  用件 <span className="font-normal text-[#90a4ae]">（任意・こちらから電話でご説明する時。例：審査のお打ち合わせ）</span>
                </label>
                {/* 2026-10-06 ⑰（竹内さん承認）: よく使う用件は1タップ（申込・審査）。入れた用件はスタッフの実送信の言い方で文に入る（phone-call.staffPurposeLine） */}
                <div className="mb-1.5 flex gap-1.5">
                  {PHONE_PURPOSE_PRESETS.map((p) => (
                    <button key={p} type="button" onClick={() => { setPhonePurpose(phonePurpose === p ? "" : p); setPreview(""); }}
                      className={`rounded-full border px-3 py-1 text-[11px] font-bold ${phonePurpose === p ? "border-[#06C755] bg-[#e8f8ef] text-[#05a548]" : "border-[#d1d7db] text-[#54656f]"}`}>{p}</button>
                  ))}
                </div>
                <input value={phonePurpose} onChange={(e) => { setPhonePurpose(e.target.value); setPreview(""); }} placeholder="空欄ならボタンのご案内だけ（自由に書いても可）" className={inputCls} />
                <label className="mb-1 mt-3 block text-xs font-semibold text-[#54656f]">
                  電話できる時間 <span className="font-normal text-[#90a4ae]">（任意・例：15:00以降／本日10:30〜11:00）</span>
                </label>
                <input value={phoneAvailability} onChange={(e) => { setPhoneAvailability(e.target.value); setPreview(""); }} placeholder="空欄なら時間は書きません（お客様が出した時間はそのまま受けます）" className={inputCls} />
                {(() => {
                  const turn = latestCustomerTurnText(recentMessages ?? []);
                  const proposed = customerProposedCallTime(turn);
                  if (proposed && !phoneAvailability.trim()) return <p className="mt-1 text-[11px] text-[#2E7D32]">お客様が出した時間「{proposed}」で受ける文にします（違う時は上に電話できる時間を入れてください）</p>;
                  if (customerAsksStaffCallTime(turn) && !phoneAvailability.trim()) return <p className="mt-1 text-[11px] font-semibold text-orange-600">お客様が電話できる時間を聞いています → 電話できる時間を入れてください（空欄なら「お手隙の際に」で答えます）</p>;
                  return null;
                })()}
                <p className="mt-1 text-[11px] text-[#8696a0]">
                  {phoneRequestedByCustomer ? "お客様から電話のご依頼 →「お電話大丈夫です😊！！」から答えます" : "こちらから電話をご案内する文を作ります"}
                </p>
              </div>
            );
          })()}

          {/* 電話終了後専用UI（2026-09-15 竹内・H 事例）: 電話でお話しした内容 → お礼＋まとめの1通 */}
          {actionType === "phone_followup" && (
            <div className="mb-4">
              {/* 2026-10-14（37af1885 取りこぼしの無い設計）: 電話で分かった事をタップで → お客様のメモ（ブレイン・返信の材料）。お客様には送られない */}
              {staffCaptureUiEnabled() && (
                <div className="mb-3 rounded-2xl border border-[#b2dfdb] bg-[#f3fbfa] p-3">
                  {phoneTagHint && (
                    <p className="mb-2 rounded-lg bg-[#E3F2FD] px-2 py-1 text-[11px] text-[#1565C0]">確認の札: {phoneTagHint}</p>
                  )}
                  <p className="text-xs font-bold text-[#00796B]">何を確かめたか <span className="font-normal text-[#4b6b67]">（任意）</span></p>
                  <div className="mb-1.5 mt-1 flex flex-wrap gap-1">
                    {CALL_NOTE_OBJECT_CHOICES.map((c) => (
                      <button key={c} type="button" onClick={() => setPhoneObject((v) => (v === c ? "" : c))}
                        className={`rounded-full border px-2 py-0.5 text-[11px] ${phoneObject === c ? "border-[#00796B] bg-[#00796B] text-white" : "border-[#b2dfdb] bg-white text-[#00796B]"}`}>{c}</button>
                    ))}
                  </div>
                  <input value={phoneObject} onChange={(e) => setPhoneObject(e.target.value.slice(0, CALL_NOTE_OBJECT_CHARS))} placeholder="例：募集状況"
                    className="mb-2 w-full rounded-xl border border-[#b2dfdb] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#00796B]" />
                  <p className="text-xs font-bold text-[#00796B]">どの部屋 <span className="font-normal text-[#4b6b67]">（任意）</span></p>
                  <input value={phoneProperty} onChange={(e) => setPhoneProperty(e.target.value.slice(0, CALL_NOTE_PROPERTY_CHARS))} placeholder="例：〇〇マンション 302号室"
                    className="mb-2 mt-1 w-full rounded-xl border border-[#b2dfdb] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#00796B]" />
                  <p className="text-xs font-bold text-[#00796B]">電話の結果（タップ・複数可）</p>
                  <p className="mb-2 text-[11px] text-[#4b6b67]">お客様には送られません。ブレインがこの後の判断・文に使います</p>
                  <div className="flex flex-wrap gap-1.5">
                    {CALL_RESULT_OPTIONS.map((o) => {
                      const on = phoneTaps.includes(o);
                      return (
                        <button key={o} type="button"
                          onClick={() => { setPhoneTaps((p) => on ? p.filter((x) => x !== o) : [...p, o]); setPreview(""); }}
                          className={`rounded-full border px-3 py-1.5 text-xs font-bold ${on ? "border-[#00796B] bg-[#00796B] text-white" : "border-[#b2dfdb] bg-white text-[#00796B]"}`}
                        >{o}</button>
                      );
                    })}
                  </div>
                  <button type="button" disabled={phoneSaving || (!phoneTaps.length && !phoneNotes.trim())}
                    onClick={async () => { setPhoneSaving(true); const err = await saveCallReport(); setPhoneSaving(false); if (err) setError(`電話の結果を保存できませんでした（${err}）`); }}
                    className="mt-2 w-full rounded-xl border border-[#00796B] bg-white py-2 text-xs font-bold text-[#00796B] disabled:opacity-40"
                  >{phoneSaving ? "保存中…" : phoneSavedText && phoneSavedText === phoneRecordText ? "✓ ブレインに共有済み" : "記録だけする（文は作らない）"}</button>
                  {phoneCallNotes.length > 0 && (
                    <div className="mt-2 border-t border-[#b2dfdb] pt-1.5">
                      <p className="mb-0.5 text-[11px] font-bold text-[#4b6b67]">この会話の電話の記録</p>
                      {phoneCallNotes.slice(0, 3).map((n, i) => (
                        <p key={`${n.at}-${i}`} className="text-[11px] text-[#4b6b67]">{(() => { const d = new Date(Date.parse(n.at) + 9 * 3600_000); return Number.isFinite(d.getTime()) ? `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, "0")}` : ""; })()} {n.text}</p>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <label className="mb-1 block text-xs font-semibold text-[#54656f]">電話でお話しした内容 <span className="text-red-400">*</span></label>
              <textarea
                value={phoneNotes}
                onChange={(e) => { setPhoneNotes(e.target.value); setPreview(""); }}
                rows={5}
                placeholder={"例：\n独立系の保証会社中心に探す\n家賃8万円以内・リビング12帖・洋室6帖\n気に入った部屋は審査→通過後に内覧を推奨\n保証会社通過まではキャンセル料不要"}
                className="w-full rounded-xl border border-[#d1d7db] px-3 py-2 text-sm outline-none focus:border-[#06C755]"
              />
              <p className="mt-1 text-[11px] text-[#8696a0]">箇条書きでOK。書いた内容だけで「お電話有難うございました😊！！」から始まる1通を作ります（書いていない金額・日付は〇〇になります）</p>
            </div>
          )}

          {/* 保証会社について専用UI（2026-09-15 竹内・YUYA 事例）: 物件ごとに物件名・保証会社（選択 or 登録）・種類 → 一覧＋審査の通りやすさ＋並行審査の勧めの1通 */}
          {actionType === "guarantor_info" && (() => {
            const inputCls = "w-full rounded-xl border border-[#d1d7db] bg-white px-3 py-2 text-xs outline-none focus:border-[#3949AB]";
            const updateCard = (id: number, patch: Partial<GuarantorCard>) => { setGiCards((p) => p.map((x) => x.id === id ? { ...x, ...patch } : x)); setPreview(""); };
            // 全部同じ会社か（決定論: 入力済みカードの会社を resolveGuarantor で名寄せして1社だけなら「1件ずつ審査」の文になる）
            const allSameCompany = giFilled.length >= 2 && new Set(giFilled.map((c) => resolveGuarantor(c.company, giCustomCompanies).name)).size < 2;
            return (
              <div className="mb-4">
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#54656f]">物件ごとの保証会社 <span className="text-red-400">*</span> <span className="ml-1 text-[11px] font-normal text-[#8696a0]">{giFilled.length}件</span></label>
                  <button
                    onClick={() => { setGiCards((p) => [...p, newGuarantorCard(giNextIdRef.current++)]); }}
                    className="rounded-full border border-[#3949AB] px-3 py-1 text-xs font-semibold text-[#3949AB]"
                  >
                    ＋ 物件を追加
                  </button>
                </div>
                {giPrefillInfo && (
                  <p className="mb-2 text-[11px] text-[#2e7d32]">
                    {giPrefillInfo.question ? `お客様「${giPrefillInfo.question.slice(0, 30)}」→ ` : ""}{giPrefillInfo.reason}
                  </p>
                )}
                {/* 2026-10-07 竹内「文の質をあげてボタンとしてつかっていく」: 文の形は物件の数で変わる（guarantorInfoShape） */}
                <p className="mb-2 text-[11px] text-[#8696a0]">物件1件＝「保証会社は〇〇となります！！」の2行の答え／2件以上＝一覧。同じ物件に2社ある時は、同じ物件名のカードを2枚目に入れる（上が1社目・下が2社目）</p>
                <div className="flex flex-col gap-3">
                  {giCards.map((c, i) => (
                    <div key={c.id} className="rounded-2xl border border-[#d1d7db] bg-[#f8f9fa] p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <p className="text-xs font-bold text-[#54656f]">物件{"①②③④⑤⑥⑦⑧⑨⑩"[i] ?? `${i + 1}`}</p>
                        {giCards.length > 1 && (
                          <button onClick={() => { setGiCards((p) => p.filter((x) => x.id !== c.id)); setPreview(""); }} className="text-[11px] text-[#8696a0]">× 削除</button>
                        )}
                      </div>
                      {/* 物件名 */}
                      {i === 0 && prefillTag("giCards0", c.name)}
                      <input
                        type="text"
                        list="gi-property-names"
                        placeholder="物件名（例: カーザSun I）"
                        value={c.name}
                        onChange={(e) => updateCard(c.id, { name: e.target.value })}
                        className={`mb-2 ${inputCls}`}
                      />
                      {/* 資料から（入れた理由・入れなかった理由・2社以上の候補） */}
                      {giPrefillInfo?.notes[c.id] && (
                        <div className="mb-1">
                          <p className="text-[11px] text-[#2e7d32]">{giPrefillInfo.notes[c.id].note}</p>
                          {giPrefillInfo.notes[c.id].candidates.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {giPrefillInfo.notes[c.id].candidates.map((g) => (
                                <button key={g.name} onClick={() => updateCard(c.id, { other: false, company: g.name, type: g.type })}
                                  className={`rounded-full border px-2 py-0.5 text-[11px] ${c.company === g.name ? "border-[#3949AB] bg-[#3949AB] text-white" : "border-[#3949AB] text-[#3949AB]"}`}>
                                  {g.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      {/* 保証会社（select: マスタ＋登録済み＋その他） */}
                      <select
                        value={c.other ? "__other__" : c.company}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === "__other__") { updateCard(c.id, { other: true, company: "", type: "" }); return; }
                          // 会社を選んだら種類は既定（手で変えられる）
                          updateCard(c.id, { other: false, company: v, type: v ? resolveGuarantorForText(v, giCustomCompanies).type : "" });
                        }}
                        className={`mb-2 ${inputCls}`}
                      >
                        <option value="">保証会社を選択</option>
                        {/* 資料から入れた、マスタ・登録に無い会社（「アズ生活倶楽部」等）も選べるように */}
                        {c.company && !c.other && !giCompanies.some((g) => g.name === c.company) && <option value={c.company}>{c.company}（資料）</option>}
                        {giCompanies.map((g) => <option key={g.name} value={g.name}>{g.name}{g.source === "custom" ? "（登録）" : ""}</option>)}
                        <option value="__other__">その他（テキストで登録）</option>
                      </select>
                      {/* その他: 名前＋種類を入れて「登録」（次回から選択肢に出る） */}
                      {c.other && (
                        <div className="mb-2 flex gap-1">
                          <input
                            type="text"
                            placeholder="保証会社名"
                            value={giNewCompany[c.id]?.name ?? ""}
                            onChange={(e) => { const v = e.target.value; setGiNewCompany((p) => ({ ...p, [c.id]: { name: v, type: p[c.id]?.type ?? "unknown" } })); }}
                            className={`flex-1 ${inputCls}`}
                          />
                          <select
                            value={giNewCompany[c.id]?.type ?? "unknown"}
                            onChange={(e) => { const v = e.target.value as GuarantorType; setGiNewCompany((p) => ({ ...p, [c.id]: { name: p[c.id]?.name ?? "", type: v } })); }}
                            className="rounded-xl border border-[#d1d7db] bg-white px-2 py-2 text-xs"
                          >
                            {GUARANTOR_TYPES.map((t) => <option key={t} value={t}>{GUARANTOR_TYPE_LABELS[t]}</option>)}
                          </select>
                          <button
                            onClick={() => void saveGuarantorCompany(c.id)}
                            disabled={giSavingId === c.id || !(giNewCompany[c.id]?.name ?? "").trim()}
                            className="rounded-xl bg-[#3949AB] px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
                          >
                            {giSavingId === c.id ? "登録中…" : "登録"}
                          </button>
                        </div>
                      )}
                      {/* 種類（4択・会社を選ぶと既定が入る・手で変えられる） */}
                      <select
                        value={c.type}
                        onChange={(e) => updateCard(c.id, { type: e.target.value as GuarantorType | "" })}
                        className={inputCls}
                      >
                        <option value="">種類を選択（会社を選ぶと自動）</option>
                        {GUARANTOR_TYPES.map((t) => <option key={t} value={t}>{GUARANTOR_TYPE_LABELS[t]}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
                <datalist id="gi-property-names">
                  {propertyNameOptions.map((n) => <option key={n} value={n} />)}
                </datalist>
                {/* 並行して審査かける（トグル） */}
                <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl border border-[#d1d7db] bg-white px-3 py-2">
                  <div>
                    <p className="text-xs font-semibold text-[#54656f]">並行して審査かける</p>
                    <p className="text-[11px] text-[#8696a0]">ONにすると、保証会社が被っていないお部屋は並行して審査をかけられる旨が入ります（決まりやすくなります）</p>
                  </div>
                  <button
                    role="switch"
                    aria-checked={giParallel}
                    onClick={() => { setGiParallel((v) => !v); setPreview(""); }}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition ${giParallel ? "bg-[#3949AB]" : "bg-[#d1d7db]"}`}
                  >
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${giParallel ? "left-[22px]" : "left-0.5"}`} />
                  </button>
                </div>
                {giParallel && allSameCompany && (
                  <p className="mt-1 text-[11px] text-[#E65100]">保証会社がすべて同じなので、並行審査ではなく「1件ずつ審査」の文になります</p>
                )}
                {/* 生成後: かぶっている組（サーバの parallel_plan） */}
                {giPlan?.overlapping.length ? (
                  <p className="mt-1 text-[11px] text-[#8696a0]">同じ保証会社: {giPlan.overlapping.map((o) => `${o.properties.join("・")}（${o.company}）`).join("／")}</p>
                ) : null}
                <p className="mt-2 text-[11px] text-[#8696a0]">入力した会社名・種類だけで文を作ります（入力に無い会社名は〇〇になり送信前に止まります）。審査通過の断言はしません</p>
                {/* 入力の確認（YUYA 17:27 型の一覧・送信文には使わない） */}
                {giFilled.length > 0 && (
                  <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-white p-2 text-[11px] text-[#54656f]">
                    {buildGuarantorListText(giFilled.map((c) => ({ name: c.name.trim(), company: c.company.trim(), type: (c.type || "unknown") as GuarantorType })))}
                  </pre>
                )}
              </div>
            );
          })()}

          {/* 初期費用を説明専用UI（2026-09-12 竹内・あや事例）: 貸主からの報酬・還元額を入力 → 仕組み＋具体額の1通 */}
          {actionType === "cost_explain" && (() => {
            const feeYen = parseYen(costFeeYen);
            const refundYen = parseYen(costRefundYen);
            const missing = costExplainMissing({ noLandlordFee: costNoFee, landlordFeeYen: feeYen, refundYen });
            const inputCls = "w-full rounded-xl border border-[#d1d7db] px-3 py-2 text-sm outline-none focus:border-[#2196F3]";
            const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-[12px] font-bold transition-colors ${on ? "border-[#2E7D32] bg-[#2E7D32] text-white" : "border-[#d1d7db] bg-white text-[#667781]"}`;
            return (
              <div className="mb-4">
                {/* 2026-09-19 竹内「初期費用について説明すること多いのでAIXの初期費用を説明のところに
                    仕組みを説明のピッカーつけて、そこ押したら、報酬額いれなくても説明されるようにする」 */}
                <div className="mb-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => { setCostMechanism(false); setCostNoFee(false); setPreview(""); }} className={chip(!costMechanism && !costNoFee)}>貸主から報酬あり</button>
                  <button type="button" onClick={() => { setCostMechanism(false); setCostNoFee(true); setPreview(""); }} className={chip(!costMechanism && costNoFee)}>貸主から手数料なし</button>
                  <button type="button" onClick={() => { setCostMechanism(true); setPreview(""); }} className={chip(costMechanism)}>💡 仕組みを説明（金額なし）</button>
                </div>
                {costMechanism ? (
                  <div className="mb-3 rounded-xl border border-[#c8e6c9] bg-[#f1f8e9] p-3">
                    <p className="text-[11px] leading-relaxed text-[#33691e]">
                      金額の入力なしで、仕組みだけを説明する1通を作ります（物件ごとの金額は書きません）。
                      <br />
                      文面は<b>アカウントで変わります</b>: スモラ＝スモ割・前家賃＋2,980円（仲介手数料2,980円は一律）／
                      イエヤス・ギガ＝仲介手数料0円＋イエヤス割・ギガ割。
                    </p>
                  </div>
                ) : !costNoFee ? (
                  <>
                    <div className="mb-3">
                      <label className="mb-1 block text-xs font-semibold text-[#54656f]">貸主からの報酬 <span className="text-red-400">*</span></label>
                      <div className="mb-1.5 flex flex-wrap gap-1.5">
                        {LANDLORD_FEE_MONTH_OPTIONS.map((opt) => (
                          <button key={opt} type="button" onClick={() => { setCostFeeLabel(costFeeLabel === opt ? "" : opt); setPreview(""); }} className={chip(costFeeLabel === opt)}>
                            {costFeeLabel === opt ? "✓ " : ""}{opt}
                          </button>
                        ))}
                      </div>
                      <input value={costFeeYen} onChange={(e) => { setCostFeeYen(e.target.value); setPreview(""); }} inputMode="numeric" placeholder="例：67,000" className={inputCls} />
                      <p className="mt-1 text-[10px] text-[#8696a0]">
                        {costFeeLabel ? `「こちらの物件は貸主から${costFeeLabel}の手数料を…」` : "「こちらの物件は貸主から手数料を…」"}{feeYen ? `／${feeYen.toLocaleString("ja-JP")}円を貸主から頂き` : ""}
                      </p>
                    </div>
                    <div className="mb-3">
                      <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                        初期費用への還元額 <span className="text-red-400">*</span>
                        <span className="ml-1 font-normal text-[#90a4ae]">（直近の見積書の割引額が入ります・書き換え可）</span>
                      </label>
                      <input value={costRefundYen} onChange={(e) => { setCostRefundYen(e.target.value); setPreview(""); }} inputMode="numeric" placeholder="例：22,000" className={inputCls} />
                    </div>
                  </>
                ) : (
                  <div className="mb-3">
                    <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                      一般的な不動産業者との差額<span className="ml-1 font-normal text-[#90a4ae]">（任意・直近の見積書の節約額が入ります）</span>
                    </label>
                    <input value={costSavingYen} onChange={(e) => { setCostSavingYen(e.target.value); setPreview(""); }} inputMode="numeric" placeholder="例：29,150" className={inputCls} />
                  </div>
                )}
                <p className={`text-[11px] ${!costMechanism && missing ? "text-[#e57373]" : "text-[#2E7D32]"}`}>
                  {costMechanism
                    ? "✅ 仕組みだけを1通で作ります（金額の入力は要りません）"
                    : missing ?? "✅ 仕組み（広告料の還元）とこの物件の具体額を1通で作ります"}
                </p>
              </div>
            );
          })()}

          {/* 初期費用について専用UI（2026-09-15 竹内・ゆうこ事例）: 御見積書の画像 → 会話を合わせる（御見積書の内訳でご質問に答える） */}
          {actionType === "cost_breakdown" && (() => {
            const inputCls = "w-full rounded-xl border border-[#d1d7db] px-3 py-2 text-sm outline-none focus:border-[#2196F3]";
            const hasNew = cbImages.some((im) => !im.fromHistory);
            return (
              <div className="mb-4 flex flex-col gap-3">
                <div
                  tabIndex={0}
                  onPaste={(e) => {
                    const files = Array.from(e.clipboardData.items).filter((it) => it.type.startsWith("image/")).map((it) => it.getAsFile()).filter((f): f is File => !!f);
                    if (files.length) { e.preventDefault(); addCbFiles(files); }
                  }}
                  className="rounded-2xl border-2 border-dashed border-[#c5e1a5] bg-[#f9fbe7] p-3 outline-none focus:border-[#7cb342]"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-bold text-[#54656f]">御見積書の画像 <span className="text-red-400">*</span> <span className="font-normal text-[#90a4ae]">（ここをクリックして Ctrl+V で貼り付け・最大3枚）</span></p>
                    <button type="button" onClick={() => cbInputRef.current?.click()} className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-[#54656f] shadow-sm">📎 画像を選ぶ</button>
                    <input ref={cbInputRef} type="file" accept="image/*" multiple className="hidden"
                      onChange={(e) => { addCbFiles(Array.from(e.target.files ?? [])); if (cbInputRef.current) cbInputRef.current.value = ""; }} />
                  </div>
                  {cbImages.length === 0 ? (
                    <p className="py-3 text-center text-[11px] text-[#8696a0]">御見積書の画像を貼り付けてください（見積書ツールで作った画像・会話で送った御見積書）</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {cbImages.map((im) => (
                        <div key={im.key} className="relative">
                          <img src={im.preview} alt="御見積書" className="h-24 rounded-lg border border-[#d1d7db] object-cover" />
                          <span className={`absolute bottom-1 left-1 rounded px-1 text-[9px] font-bold text-white ${im.fromHistory ? "bg-[#78909c]" : "bg-[#7cb342]"}`}>{im.fromHistory ? "送付済み" : "新しく貼った"}</span>
                          <button type="button" onClick={() => { setCbImages((prev) => prev.filter((x) => x.key !== im.key)); setPreview(""); }}
                            className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#54656f] text-[11px] text-white">×</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {hasNew && (
                  <label className="flex items-center gap-2 text-xs text-[#54656f]">
                    <input type="checkbox" checked={cbSendNewImages} onChange={(e) => setCbSendNewImages(e.target.checked)} />
                    新しく貼った御見積書も一緒に送る（お客様にまだ送っていない時）
                  </label>
                )}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#54656f]">
                    御見積書に含まれない火災保険<span className="ml-1 font-normal text-[#90a4ae]">（任意・入力した時だけ本文に金額が入ります）</span>
                  </label>
                  <input value={cbInsuranceYen} onChange={(e) => { setCbInsuranceYen(e.target.value); setPreview(""); }} inputMode="numeric" placeholder="例：18,000" className={inputCls} />
                </div>
                {cbItems.length > 0 && (
                  <div className="rounded-xl bg-[#f0f2f5] p-2.5 text-[11px] text-[#54656f]">
                    <p className="mb-1 font-bold">読み取った御見積書の内訳（金額は本文と見比べてください）</p>
                    {cbItems.map((b, i) => (
                      <div key={i} className="mb-1">
                        {b.property && <p className="font-semibold">{b.property}</p>}
                        <p>{b.items.map((it) => `${it.label} ${it.amount.toLocaleString("ja-JP")}円`).join("／")}</p>
                        {b.total !== null && <p>初期費用の合計: {b.total.toLocaleString("ja-JP")}円{b.discount !== null ? `（割引 ${b.discount.toLocaleString("ja-JP")}円）` : ""}</p>}
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-[10px] text-[#8696a0]">※ 金額は御見積書の数字だけを使います（無い金額は〇〇円になり送信前に止まります）。日割家賃は「ご入居日によって発生・1日入居ならかからない」だけ書きます</p>
              </div>
            );
          })()}

          {/* 確認します: 代表確認ピッカー */}
          {actionType === "acknowledge_check" && (
            <div className="mb-3">
              <label className="text-xs font-semibold text-[#54656f] mb-1.5 block">確認タイプ（任意）</label>
              <button
                type="button"
                onClick={() => {
                  const isSelected = ackCheckPreset === "daihyo_initial_cost";
                  if (isSelected) {
                    setAckCheckPreset(null);
                    setInputText("");
                  } else {
                    setAckCheckPreset("daihyo_initial_cost");
                    setInputText("かしこまりました！！弊社代表に初期費用更に割引可能か確認させていただきます！！代表からの許可あり次第ご連絡させて頂きます！！");
                  }
                  setPreview("");
                }}
                className={`rounded-full border px-3 py-1.5 text-[12px] font-bold transition-colors ${
                  ackCheckPreset === "daihyo_initial_cost"
                    ? "border-[#607D8B] bg-[#607D8B] text-white"
                    : "border-[#d1d7db] bg-white text-[#667781]"
                }`}
              >
                {ackCheckPreset === "daihyo_initial_cost" ? "✓ " : ""}代表確認（初期費用）
              </button>
              <button
                type="button"
                onClick={() => {
                  const isSelected = ackCheckPreset === "kanri_boshu";
                  if (isSelected) {
                    setAckCheckPreset(null);
                    setInputText("");
                  } else {
                    setAckCheckPreset("kanri_boshu");
                    setInputText("ただいま管理会社に募集状況を確認しておりますので、確認でき次第ご連絡させて頂きます！！");
                  }
                  setPreview("");
                }}
                className={`ml-2 rounded-full border px-3 py-1.5 text-[12px] font-bold transition-colors ${
                  ackCheckPreset === "kanri_boshu"
                    ? "border-[#607D8B] bg-[#607D8B] text-white"
                    : "border-[#d1d7db] bg-white text-[#667781]"
                }`}
              >
                {ackCheckPreset === "kanri_boshu" ? "✓ " : ""}管理会社（募集状況）
              </button>
            </div>
          )}

          {/* テキスト入力欄（各アクション専用） */}
          {config.inputLabel && actionType !== "property_send" && actionType !== "viewing_invite" && actionType !== "meeting_place" && actionType !== "zenryoku_support" && (
            <div className="mb-4">
              <div className="mb-1.5 flex items-center gap-1.5 flex-wrap">
                <label className="text-xs font-semibold text-[#54656f] shrink-0">{config.inputLabel}</label>
                {actionType === "property_recommendation" && (
                  <>
                    {(["家賃", "初期費用", "お部屋の条件", "設備", "地域・駅"] as const).map((pt) => {
                      const selected = recommendFocusPoints.includes(pt);
                      return (
                        <button
                          key={pt}
                          type="button"
                          onClick={() => {
                            setRecommendFocusPoints(prev =>
                              selected ? prev.filter(p => p !== pt) : [...prev, pt]
                            );
                            setPreview("");
                          }}
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors ${
                            selected
                              ? "border-orange-400 bg-orange-400 text-white"
                              : "border-[#d1d7db] bg-white text-[#667781]"
                          }`}
                        >
                          {selected ? "✓ " : ""}{pt}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => { setRecSimpleMode(v => !v); setPreview(""); }}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors ${
                        recSimpleMode
                          ? "border-blue-500 bg-blue-500 text-white"
                          : "border-[#d1d7db] bg-white text-[#667781]"
                      }`}
                    >
                      {recSimpleMode ? "✓ " : ""}シンプル
                    </button>
                    {/* 2026-10-01 竹内「(iii)『2通目を送らない』と決めた時だけ、1通目に締めを付ける」（既定 OFF） */}
                    <button
                      type="button"
                      onClick={() => { setRecClosingInFirst(v => !v); setPreview(""); }}
                      title="ON: 続けて2通目（テンプレート）を送らない時。1通目の最後に締め（内覧のご案内／お申込で抑える／ご査収ください）を付けます。OFF（既定）: 締めは2通目に置きます"
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors ${
                        recClosingInFirst
                          ? "border-purple-500 bg-purple-500 text-white"
                          : "border-[#d1d7db] bg-white text-[#667781]"
                      }`}
                    >
                      {recClosingInFirst ? "✓ " : ""}2通目を送らない（1通目に締め）
                    </button>
                  </>
                )}
              </div>
              <textarea
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={config.inputPlaceholder}
                rows={2}
                className="w-full resize-none rounded-xl border border-[#d1d7db] px-3 py-2 text-sm text-[#111b21] outline-none focus:border-[#2196F3] placeholder:text-[#8696a0]"
              />
            </div>
          )}

          {/* 2026-10-13 竹内さん（くれあ）: 見積書を同封する時の送る並び（送る前に見る）・物件ごとの費用の文（【見積書送る】と同じ文・直せる・空にするとその文は送らない） */}
          {preview && bundleActive && (
            <div className="mb-3 rounded-2xl border border-[#ce93d8] bg-[#faf5fc] px-3 py-2.5">
              <p className="mb-1 text-xs font-bold text-[#7B1FA2]">送る順番（見積書を同封・物件ごとのセット → 最後に確認の結果）</p>
              <ol className="mb-2 text-[11px] leading-5 text-[#54656f]">
                {describeSendPlan(bundlePlan, bundleProps).map((line, k) => <li key={k}>{line}</li>)}
              </ol>
              {bundleProps.map((p, pi) => p.hasEstimate ? (
                <div key={pi} className="mb-2">
                  <p className="mb-0.5 text-[11px] font-bold text-[#54656f]">{(p.name || "").trim() || `物件${circled(pi)}`} の費用の文</p>
                  <textarea
                    value={estimateBundleTexts[pi] ?? ""}
                    onChange={(e) => setEstimateBundleTexts((prev) => { const a = [...prev]; while (a.length <= pi) a.push(""); a[pi] = e.target.value; return a; })}
                    rows={5}
                    placeholder="見積書を読み取れませんでした（空のままならこの物件の費用の文は送りません）"
                    className="w-full rounded-xl border border-[#d1d7db] bg-white px-3 py-2 text-xs text-[#111b21] outline-none focus:border-[#7B1FA2]"
                  />
                </div>
              ) : null)}
            </div>
          )}

          {/* プレビュー（生成後） */}
          {preview && (
            <div className="mb-4">
              <button
                onClick={() => { setPreviewBackup(preview); setPreviewExpanded(true); }}
                className="w-full rounded-2xl bg-[#f0f2f5] px-4 py-3 text-left active:bg-[#e8eaed] transition-colors"
              >
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#667781]">送信プレビュー</span>
                  <div className="flex items-center gap-2">
                    <div className="flex overflow-hidden rounded-full border border-[#d1d7db] text-[10px] font-bold">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setUseEmoji(true);
                          if (!aiDraft) return;
                          // 手動編集されていない場合のみAI原文を復元（編集内容を無警告で消さない）
                          if (preview === aiDraft || preview === stripEmoji(aiDraft)) {
                            setPreview(aiDraft);
                          } else {
                            setAixNotice("手動編集された文章を保持したため、絵文字の復元はスキップしました。絵文字が必要な場合は直接編集してください。");
                          }
                        }}
                        className={`px-2.5 py-0.5 transition-colors ${useEmoji ? "bg-[#2196F3] text-white" : "bg-white text-[#8696a0]"}`}
                      >絵文字あり</button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setUseEmoji(false); setPreview(stripEmoji(preview)); if (preview2) setPreview2(stripEmoji(preview2)); }}
                        className={`px-2.5 py-0.5 transition-colors ${!useEmoji ? "bg-[#667781] text-white" : "bg-white text-[#8696a0]"}`}
                      >なし</button>
                    </div>
                    <span className="text-[10px] font-bold text-blue-500">✏️ タップして編集</span>
                  </div>
                </div>
                <p className="text-sm leading-6 text-[#111b21] line-clamp-4 whitespace-pre-wrap">{preview}</p>
              </button>
              {(preview.includes("[物件名]") || preview.includes("[物件名と号室]")) && (
                <div className="mt-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-600">
                  ⚠️ 物件名が特定できませんでした。送信前に直接編集してください。
                </div>
              )}
              {/* 2026-09-19 竹内（あい事例）「2通目ボタン押した時に表示されて送られるようにする。
                    通常時にセットされた状態にせず、2通目のボタン押したらセットされるようにする」:
                    既定は付けない（実データ365日で 申込へ 68件に対し2通目の実送信は3件＝4.4%）。
                    押した時だけセットされ、外すボタンで取り消せる。 */}
              {canOfferSecondMessage(actionType, followupSubMode) && !preview2 && preview.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    const msg2 = buildSecondMessage(customerName);
                    setPreview2(useEmoji ? msg2 : stripEmoji(msg2));
                  }}
                  className="mt-3 w-full rounded-2xl border-2 border-dashed border-orange-300 bg-orange-50/60 px-4 py-2.5 text-sm font-bold text-orange-600 transition hover:bg-orange-50"
                >
                  ＋ 2通目を付ける（1分後に自動送信）
                </button>
              )}
              {/* 2通目プレビュー（1分後送信） */}
              {preview2 && (
                <div className="mt-3">
                  <div className="mb-1 flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-orange-600">⏱ 1分後に自動送信（2通目）</span>
                    <span className="text-[10px] text-[#8696a0]">タップして編集</span>
                    <button
                      type="button"
                      onClick={() => setPreview2("")}
                      className="ml-auto rounded-full border border-orange-200 bg-white px-2.5 py-0.5 text-[10px] font-bold text-orange-500"
                    >外す</button>
                  </div>
                  <textarea
                    value={preview2}
                    onChange={(e) => setPreview2(e.target.value)}
                    rows={3}
                    className="w-full resize-none rounded-2xl border-2 border-orange-200 bg-orange-50 px-4 py-3 text-sm leading-6 text-[#111b21] outline-none focus:border-orange-400"
                    style={{ fontFamily: "inherit" }}
                  />
                </div>
              )}
              {/* 2026-09-19 竹内「このようなスタッフへの指示の部分はテキストボックス外に注意として入れる
                    ようにして テキストボックスにはいれない」: AI がスタッフに向けて書いた文（材料が足りない等）は
                    ここに出す。送信欄には1文字も入らない（本文が空なら送信ボタンは押せない）。
                    whitespace-pre-wrap: 注意は複数行で返ることがあるので改行をそのまま見せる */}
              {aixNotice && (
                <div className="mt-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-700 flex items-start gap-1.5">
                  <span className="mt-0.5 shrink-0">ℹ️</span>
                  <span className="whitespace-pre-wrap break-words">{aixNotice}</span>
                </div>
              )}
              {/* 物件オススメ: 強調ポイントを生成後にも選択できる */}
              {actionType === "property_recommendation" && (
                <div className="mt-3 rounded-2xl border border-[#e8eaed] bg-white px-3 py-2.5">
                  <p className="mb-2 text-[11px] font-semibold text-[#8696a0]">強調ポイントを変えて再生成</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(["家賃", "初期費用", "お部屋の条件", "設備", "地域・駅"] as const).map((pt) => {
                      const selected = recommendFocusPoints.includes(pt);
                      return (
                        <button
                          key={pt}
                          type="button"
                          onClick={() => {
                            setRecommendFocusPoints(prev =>
                              selected ? prev.filter(p => p !== pt) : [...prev, pt]
                            );
                            setPreview("");
                          }}
                          className={`rounded-full border px-3 py-1 text-[12px] font-bold transition-colors ${
                            selected
                              ? "border-orange-400 bg-orange-400 text-white"
                              : "border-[#d1d7db] bg-white text-[#667781] active:bg-[#f0f2f5]"
                          }`}
                        >
                          {selected ? "✓ " : ""}{pt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-600">
              <p>{error}</p>
              {error.includes("タイムアウト") && (
                <button
                  onClick={() => { setError(""); void generate(); }}
                  disabled={loading}
                  className="mt-2 flex items-center gap-1 rounded-full bg-red-500 px-4 py-1.5 text-xs font-bold text-white active:opacity-70 disabled:opacity-40"
                >
                  🔄 もう一度生成
                </button>
              )}
            </div>
          )}

          {/* ボタン */}
          <div className="flex gap-2">
            {preview ? (
              (() => {
                const isConfirmation =
                  preview.includes("確認事項があります") ||
                  preview.includes("確認させてください") ||
                  preview.includes("送付非推奨") ||
                  preview.includes("条件に合わない") ||
                  preview.includes("条件と合わない") ||
                  preview.includes("希望条件と不一致") ||
                  preview.includes("訴求しない");
                const regenerateBtn = (
                  <button
                    onClick={() => void generate(
                      (actionType === "property_check_result" && checkPattern === "other_room_check") || actionType === "cost_breakdown"
                        ? { conversation_match: true } // 会話を合わせる専用パターン: 再生成もテンプレから会話適応し直す（初期費用についても同じ）
                        : actionType === "guarantor_info" || actionType === "property_send"
                          ? { conversation_match: lastGenConvMatchRef.current } // 保証会社について・物件ピックアップ: 最後に押した方（固定／会話を合わせる）で作り直す
                        : actionType === "condition_hearing" && hearingConvMatchMode
                          ? { conversation_match: true, base_message: aiDraft } // 会話を合わせるモード: 再生成も会話適応のまま
                          : undefined
                    )}
                    disabled={loading || !canGenerate}
                    className="flex-1 rounded-full border border-[#d1d7db] py-3 text-sm font-semibold text-[#54656f] disabled:opacity-50"
                  >
                    {loading ? busyLabel : "再生成"}
                  </button>
                );
                const sendBtn = isConfirmation ? (
                  <button
                    onClick={() => void generate({ skip_confirmation: true })}
                    disabled={loading}
                    className="flex-1 rounded-full bg-orange-500 py-3 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {loading ? busyLabel : "確認した・生成する"}
                  </button>
                ) : (
                  <button
                    onClick={() => { if (aixLongPressedRef.current) { aixLongPressedRef.current = false; return; } void handleSend(); }}
                    onTouchStart={(e) => { e.preventDefault(); aixLongPressTimerRef.current = setTimeout(() => { aixLongPressedRef.current = true; openAixScheduleModal(); }, 600); }}
                    onTouchEnd={() => { if (aixLongPressTimerRef.current) { clearTimeout(aixLongPressTimerRef.current); aixLongPressTimerRef.current = null; } }}
                    onMouseDown={() => { aixLongPressTimerRef.current = setTimeout(() => { aixLongPressedRef.current = true; openAixScheduleModal(); }, 600); }}
                    onMouseUp={() => { if (aixLongPressTimerRef.current) { clearTimeout(aixLongPressTimerRef.current); aixLongPressTimerRef.current = null; } }}
                    onMouseLeave={() => { if (aixLongPressTimerRef.current) { clearTimeout(aixLongPressTimerRef.current); aixLongPressTimerRef.current = null; } }}
                    disabled={loading}
                    className="flex-1 rounded-full bg-[#06c755] py-3 text-sm font-bold text-white disabled:opacity-50 select-none"
                    style={{ WebkitUserSelect: "none", touchAction: "manipulation" }}
                    title="送信（長押しで予約送信）"
                  >
                    {loading ? "送信中..." : actionType === "condition_hearing" && hearingConvMatchMode ? `送信する（${HEARING_FORM_DELAY_SEC}秒後フォーム）` : "送信する"}
                  </button>
                );
                // condition_hearing: 生成後も「フォームのみ送る」を出す（導入文とフォームを任意の順で手動送信できるようにする）
                if (actionType === "condition_hearing") {
                  return (
                    <div className="flex w-full flex-col gap-2">
                      <button
                        onClick={sendHearingFormOnly}
                        disabled={!hearingFormText || loading}
                        className="w-full rounded-2xl bg-green-600 py-3.5 text-sm font-bold text-white disabled:opacity-40"
                      >
                        📋 フォームのみ送る
                      </button>
                      <div className="flex gap-2">
                        {regenerateBtn}
                        {sendBtn}
                      </div>
                    </div>
                  );
                }
                return (
                  <>
                    {regenerateBtn}
                    {sendBtn}
                  </>
                );
              })()
            ) : actionType === "property_check_result" && checkPattern === "other_room_check" ? (
              /* 別の部屋について確認した: 会話を合わせるボタンはサブUI内に表示（AIX生成ボタンなし） */
              null
            ) : actionType === "property_check_result" && (checkPattern === "mgmt_proxy" || checkPattern === "mgmt_two_person" || checkPattern === "mgmt_occupant" || checkPattern === "mgmt_room_hold" || checkPattern === "mgmt_floor_color") ? (
              /* 代理契約について（2026-09-16 竹内・カイナ事例）: 物件名＋可否だけ入れて会話に合わせた1通を作る */
              <button
                onClick={() => void generate({ conversation_match: true })}
                disabled={loading || !canGenerate}
                className="w-full rounded-2xl bg-[#546E7A] py-3.5 text-sm font-bold text-white disabled:opacity-40"
              >
                {loading ? busyLabel : "💬 会話を合わせる"}
              </button>
            ) : actionType === "cost_breakdown" ? (
              /* 初期費用について: 会話を合わせる専用（御見積書の内訳でご質問に答える。AIX生成ボタンなし） */
              <button
                onClick={() => void generate({ conversation_match: true })}
                disabled={loading || !canGenerate}
                className="w-full rounded-2xl bg-[#546E7A] py-3.5 text-sm font-bold text-white disabled:opacity-40"
              >
                {loading ? busyLabel : "💬 会話を合わせる"}
              </button>
            ) : actionType === "cost_explain" ? (
              /* 2026-09-19 竹内: 初期費用を説明にも「会話を合わせる」。固定テンプレ（AIX 生成）は今までどおり残す */
              <div className="flex w-full flex-col gap-2">
                <button
                  onClick={() => void generate({ conversation_match: true })}
                  disabled={loading || !canGenerate}
                  className="w-full rounded-2xl bg-[#546E7A] py-3.5 text-sm font-bold text-white disabled:opacity-40"
                >
                  {loading ? busyLabel : "💬 会話を合わせる"}
                </button>
                <button
                  onClick={() => void generate()}
                  disabled={loading || !canGenerate}
                  className="w-full rounded-full bg-[#111b21] py-3 text-sm font-bold text-white disabled:opacity-50"
                >
                  {loading ? busyLabel : "AIX 生成（固定の型）"}
                </button>
              </div>
            ) : actionType === "guarantor_info" ? (
              /* 保証会社について: 文面を作る（固定・LLMなし）／会話を合わせる（AIX生成ボタンなし） */
              <div className="flex w-full flex-col gap-2">
                <button
                  onClick={() => void generate({ conversation_match: false })}
                  disabled={loading || !canGenerate}
                  className="w-full rounded-2xl bg-[#3949AB] py-3.5 text-sm font-bold text-white disabled:opacity-40"
                >
                  {loading ? busyLabel : "📝 文面を作る（固定）"}
                </button>
                <button
                  onClick={() => void generate({ conversation_match: true })}
                  disabled={loading || !canGenerate}
                  className="w-full rounded-2xl bg-[#546E7A] py-3.5 text-sm font-bold text-white disabled:opacity-40"
                >
                  {loading ? busyLabel : "💬 会話を合わせる"}
                </button>
              </div>
            ) : (
              actionType === "viewing_invite" ||
              actionType === "application_push" ||
              actionType === "property_check_result" ||
              actionType === "meeting_place" ||
              actionType === "condition_hearing" ||
              actionType === "acknowledge_check" ||
              actionType === "followup_revive" ||
              actionType === "zenryoku_support"
            ) ? (
              <div className="flex flex-col gap-2 w-full">
                {checkStaffNotes.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] leading-relaxed text-amber-800">
                    {checkStaffNotes.map((n) => <div key={n}>{n}</div>)}
                  </div>
                )}
                {actionType === "condition_hearing" && (
                  <button
                    onClick={sendHearingFormOnly}
                    disabled={!hearingFormText || loading}
                    className="w-full rounded-2xl bg-green-600 py-3.5 text-sm font-bold text-white disabled:opacity-40"
                  >
                    📋 フォームのみ送る
                  </button>
                )}
                <button
                  onClick={() => void generate({ conversation_match: true, base_message: aiDraft })}
                  disabled={loading || !canGenerate}
                  className="w-full rounded-2xl bg-[#546E7A] py-3.5 text-sm font-bold text-white disabled:opacity-40"
                >
                  {loading ? busyLabel : "💬 会話を合わせる"}
                </button>
                {actionType === "condition_hearing" && (
                  <p className="text-[11px] text-[#8696a0] text-center -mt-1">AI導入文を生成 → 送信すると{HEARING_FORM_DELAY_SEC}秒後にフォームを自動送信</p>
                )}
                <button
                  onClick={() => void generate()}
                  disabled={loading || !canGenerate}
                  className="w-full rounded-full bg-[#111b21] py-3 text-sm font-bold text-white disabled:opacity-50"
                >
                  {loading ? busyLabel : "AIX 生成"}
                </button>
                {loading && (
                  <button
                    onClick={() => { genReqIdRef.current++; genAbortRef.current?.abort(); setLoading(false); setGenPhase("idle"); setGenLabel(""); }}
                    className="mt-2 w-full rounded-full border border-[#d1d7db] py-2 text-xs font-bold text-[#54656f] active:opacity-70"
                  >
                    ✕ 生成をキャンセル
                  </button>
                )}
              </div>
            ) : (
              <div className="flex w-full flex-col gap-2">
                {actionType === "property_send" && (
                  /* 2026-09-15 竹内（カイナ事例）: 物件ピックアップにも「会話を合わせる」。会話の約束・経緯・お客様が気にしていることの1〜2文を足した文を生成 */
                  <button
                    onClick={() => void generate({ conversation_match: true })}
                    disabled={loading || !canGenerate}
                    className="w-full rounded-2xl bg-[#546E7A] py-3.5 text-sm font-bold text-white disabled:opacity-40"
                  >
                    {loading ? busyLabel : "💬 会話を合わせる"}
                  </button>
                )}
                <button
                  onClick={() => void generate()}
                  disabled={loading || !canGenerate}
                  className="w-full rounded-full bg-[#111b21] py-3 text-sm font-bold text-white disabled:opacity-50"
                >
                  {loading ? busyLabel : "AIX 生成"}
                </button>
                {loading && (
                  <button
                    onClick={() => { genReqIdRef.current++; genAbortRef.current?.abort(); setLoading(false); setGenPhase("idle"); setGenLabel(""); }}
                    className="w-full rounded-full border border-[#d1d7db] py-2 text-xs font-bold text-[#54656f] active:opacity-70"
                  >
                    ✕ 生成をキャンセル
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* テンプレート確認フルスクリーン */}
      {showTemplateInfo && (() => {
        const info = AIX_TEMPLATES[actionType];
        return (
          <div className="fixed inset-0 z-[60] flex flex-col bg-white"
            style={{ paddingTop: "max(env(safe-area-inset-top), 0px)", paddingBottom: "max(env(safe-area-inset-bottom), 0px)" }}>
            <div className="flex items-center justify-between border-b border-[#f0f2f5] px-4 py-3"
              style={{ background: "linear-gradient(135deg, #1565C0, #2196F3)" }}>
              <button
                onClick={() => setShowTemplateInfo(false)}
                className="rounded-full bg-white/20 px-4 py-1.5 text-sm font-bold text-white active:opacity-70"
              >閉じる</button>
              <span className="text-sm font-bold text-white">📋 テンプレート確認</span>
              <div className="w-16" />
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
              {/* よく使われるフレーズバナー */}
              {topPhrases.length > 0 && (
                <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 px-4 py-3">
                  <p className="text-[11px] font-bold text-amber-700 mb-2">💡 よく使われるフレーズ（実績順）</p>
                  <ul className="space-y-1.5">
                    {topPhrases.map((p, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-amber-500 font-bold text-xs mt-0.5">{i + 1}</span>
                        <span className="text-[12px] text-[#333] flex-1 leading-snug">{p.phrase}</span>
                        <span className="text-[10px] text-amber-600 font-bold shrink-0">{p.usage_count}回</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div>
                <p className="mb-2 text-xs font-bold text-blue-700 uppercase tracking-wide">生成ルール</p>
                <ul className="space-y-1.5">
                  {info.rules.map((r, i) => (
                    <li key={i} className="text-sm text-[#333]">・{r}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="mb-2 text-xs font-bold text-blue-700 uppercase tracking-wide">出力テンプレート</p>
                <pre className="whitespace-pre-wrap rounded-2xl bg-[#f0f2f5] px-4 py-4 text-sm leading-7 text-[#111b21]">{info.template}</pre>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 予約送信モーダル */}
      {showAixScheduleModal && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50">
          <div className="w-full max-w-md rounded-t-2xl bg-white shadow-2xl px-5 pt-5 pb-4">
            <p className="text-[15px] font-bold text-[#111b21] mb-1">📅 送信予約</p>
            <p className="text-[12px] text-[#8696a0] mb-3">指定した日時にLINEへ自動送信します（JST）</p>
            <p className="text-[13px] text-[#667781] bg-[#f0f2f5] rounded-xl px-3 py-2 max-h-20 overflow-y-auto whitespace-pre-wrap leading-snug mb-3">
              {preview.slice(0, 80)}{preview.length > 80 ? "…" : ""}
            </p>
            {(actionType === "property_send" ? sendImageFiles.length : actionType === "property_check_result" ? checkImageFiles.length : imageFile ? 1 : 0) > 0 && (
              <p className="text-[12px] text-[#667781] mb-3">📎 画像あり</p>
            )}
            <label className="text-[12px] font-bold text-[#667781] block mb-1">送信日時（JST）</label>
            <input
              type="datetime-local"
              value={aixScheduleDateTime}
              step="60"
              onChange={(e) => setAixScheduleDateTime(e.target.value)}
              className="w-full rounded-xl border border-[#e0e0e0] px-3 py-2.5 text-[14px] text-[#111b21] focus:outline-none focus:border-[#29B6F6]"
            />
            <div className="flex border-t border-[#f0f2f5] mt-4">
              <button onClick={() => setShowAixScheduleModal(false)} className="flex-1 py-3.5 text-[14px] font-semibold text-[#8696a0] border-r">キャンセル</button>
              <button onClick={executeAixScheduleSend} disabled={aixScheduleSaving || !aixScheduleDateTime} className="flex-1 py-3.5 text-[14px] font-bold text-[#1565C0] disabled:opacity-50">
                {aixScheduleSaving ? "予約中…" : "完了"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 全画面編集オーバーレイ */}
      {previewExpanded && (
        <div className="fixed left-0 right-0 z-[60] flex flex-col bg-white"
          style={{
            // visualViewport に高さ・位置を追従（キーボードの裏に隠れない・画面が跳ねない）
            top: editViewport ? `${editViewport.top}px` : 0,
            height: editViewport ? `${editViewport.height}px` : "100dvh",
            paddingTop: "max(env(safe-area-inset-top), 0px)",
            // キーボード表示中は下端＝キーボード上端なので safe-area 余白は不要
            paddingBottom: editViewport?.keyboardOpen ? 0 : "max(env(safe-area-inset-bottom), 0px)",
          }}>
          {/* ヘッダー */}
          <div className="flex items-center justify-between border-b border-[#f0f2f5] px-4 py-3"
            style={{ background: "linear-gradient(135deg, #1565C0, #2196F3)" }}>
            <button
              onClick={() => { setPreview(previewBackup); setPreviewExpanded(false); }}
              className="rounded-full bg-white/20 px-4 py-1.5 text-sm font-bold text-white active:opacity-70"
            >
              キャンセル
            </button>
            <span className="text-sm font-bold text-white">メッセージ編集</span>
            <button
              onClick={() => setPreviewExpanded(false)}
              className="rounded-full bg-white px-4 py-1.5 text-sm font-bold text-[#1565C0] active:opacity-70"
            >
              完了
            </button>
          </div>
          {/* 文字カウント */}
          <div className="flex items-center justify-between bg-[#f8f9fa] px-4 py-1.5">
            <span className="text-[11px] text-[#8696a0]">LINEで送信するメッセージを自由に編集できます</span>
            <span className="text-[11px] font-semibold text-[#8696a0]">{preview.length}文字</span>
          </div>
          {/* 大型テキストエリア */}
          <textarea
            value={preview}
            onChange={(e) => setPreview(e.target.value)}
            autoFocus
            className="min-h-0 flex-1 resize-none overflow-y-auto px-5 py-4 text-[15px] leading-7 text-[#111b21] outline-none"
            style={{
              fontFamily: "inherit",
              WebkitOverflowScrolling: "touch" as React.CSSProperties["WebkitOverflowScrolling"],
              overscrollBehavior: "contain",
              paddingBottom: "64px", // 最終行がキーボード直上でも編集できる余白
            }}
          />
          {/* 送信ボタン（展開中も送信可） */}
          <div className="border-t border-[#f0f2f5] px-4 py-3">
            {/* 2026-10-28 竹内さん #11: LINE から開くメッセージ編集の画面にも「会話を合わせる」（AixModal と同じ会話を合わせる生成・NEXT_PUBLIC_EDIT_CONV_MATCH=on） */}
            {(process.env.NEXT_PUBLIC_EDIT_CONV_MATCH ?? "").trim().toLowerCase() !== "off" && (
              <button
                onClick={async () => { setPreviewBackup(preview); await generate({ conversation_match: true }); }}
                disabled={loading}
                className="mb-2 w-full rounded-full border border-[#1565C0] py-3 text-sm font-bold text-[#1565C0] disabled:opacity-50 active:scale-[0.98] transition-transform"
              >
                {loading ? "作成中..." : "🔄 会話を合わせる"}
              </button>
            )}
            <button
              onClick={async () => { setPreviewExpanded(false); await handleSend(); }}
              disabled={loading || !preview.trim()}
              className="w-full rounded-full bg-[#06c755] py-3.5 text-sm font-bold text-white disabled:opacity-50 active:scale-[0.98] transition-transform"
            >
              {loading ? "送信中..." : "このメッセージを送信する"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
