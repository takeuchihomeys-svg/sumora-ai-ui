import { noteWriterMark } from "@/app/lib/writer-mark";
import { brainDirFullOn, brainDirForWriter, BRAIN_DIR_OLD_CUT } from "@/app/lib/brain-dir-full";
import { situationWriterNote, situationWriterNoteOn } from "@/app/lib/situation-now";
import { ourItemsWriterNoteOn, ourItemsReplyNote } from "@/app/lib/situation-writer-aix";
import { promiseRestateMarkOn, promiseRestatePreNote } from "@/app/lib/promise-restate";
import { stripTrailingLineSpaces, stripSystemDateTagLines, dedupeFirstIntroSentences } from "@/app/lib/draft-text";
import { replyBreaksByLengthOn, breaksByLength } from "@/app/lib/reply-breaks";
import { nanisotsuEndRoleMode, applyNanisotsuByEndRole } from "@/app/lib/nanisotsu-end-role"; // 2026-12-24 作業員W1（竹内さんの決め 8ab7558d・NANISOTSU_BY_END_ROLE 既定 off）・12/29 #2058（8a0894d7・NANISOTSU_END_ROLE_PS_COND 既定 off）
import { estimateNextByStageOn, appliedThisSearch, vacatingRoom, estimateNextStep, type DealEpisodeRow } from "@/app/lib/estimate-next-step"; // 2026-12-24 作業員W1（14b7d9af・337c7690・ESTIMATE_NEXT_BY_STAGE 既定 off） // 2026-12-24 作業員W1（竹内さんの決め KB ad98546a・REPLY_BREAKS_BY_LENGTH 既定 off）
import { buildScreeningHistoryNote } from "@/app/lib/guarantor-companies";
import { enforceCallName } from "@/app/lib/call-name-guard";
import { positiveNoNegativeEnabled, positiveNoNegativeLine } from "@/app/lib/week-scene-materials";
import { replySplitWriterNote, replyCountOf, replySplitSelfNote } from "@/app/lib/reply-split";
import { fcBlueprintMarkOn, markUnmatchedSentences, blueprintMarkLog, blueprintEmbedLog, conditionTokensForMark } from "@/app/lib/final-check-blueprint-match";
import { blueprintRedoMode, conductorRedoPlan, blueprintRedoLog } from "@/app/lib/blueprint-redo";
import { staffCheckMode, decideStaffCheck, staffCheckWriterLine, type StaffCheckInput } from "@/app/lib/conductor-staff-check";
// 2026-11-12 作業員7（TURN_AIMS_AFTER・既定 off）: 道が決まった後に目的・中期・仕込みを作り、文の統括への受け渡しにだけ渡す
import { metaWithTurnAimsAfter } from "@/app/lib/turn-aims-after";
import { mgmtHoursSplitEnabled, isVacancyConfirmObject, COMPANY_CLOSE_HOUR, mgmtNightClosingOn, nightMgmtClosingLine } from "@/app/lib/mgmt-hours-split";
import { brainStaffBurstWaitEnabled, staffSendingNow } from "@/app/lib/staff-burst";
import { sentConfirmedNoteEnabled, buildSentConfirmedNote } from "@/app/lib/sent-confirmed";
import { NextRequest, NextResponse, after } from "next/server";
import { ChatAnthropic } from "@langchain/anthropic";
import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import { supabase } from "@/app/lib/supabase-server";
import { recordKnowledgeUsage } from "@/app/lib/knowledge-usage";
import { logLlmUsage } from "@/app/lib/llm-usage-log";
// 2026-09-17 竹内（返信生成の keep-warm）: 生成モデルの設定は1か所（cron/keep-warm と共有）。実際に送った prefix を記録して cron が読み直す
import { createGenerationModel } from "@/app/lib/reply-generation-model";
// 2026-09-19 竹内: 自動返信オンの会話の下書きは Claude のまま（印を付けて llm-alt-provider が守る）
import { LLM_AUTO_SEND_HEADER, LLM_CONVERSATION_HEADER, LLM_POST_APPLY_HEADER, LLM_CUTOFF_HEADER, LLM_ACTION_HEADER } from "@/app/lib/llm-usage-recorder";
import { willRouteAlt, ALT_STREAM_CUT_STOP, altDeepseekModelFor, DEEPSEEK_FLASH_MODEL } from "@/app/lib/llm-alt-provider";
import { manualDraftPostApplyOn, manualDraftAllowedPostApply } from "@/app/lib/apply-status-aix";
import { writerFlashDecision, writerFlashScenes, WRITER_FLASH_ACTION } from "@/app/lib/writer-flash-scenes";
import { flashWriterAdaptOn, flashWriterRecheckOn, isFlashModel, flashWriterParts, buildFlashChecklist, renderFlashChecklistNote, renderFlashExamplesNote, missingFlashItems, buildFlashRewriteFeedback, buildFlashPlanRequest, buildFlashWriteRequest, contractForbidsInvite, INVITE_RE, type FlashChecklistItem } from "@/app/lib/flash-writer";
// 2026-09-23 竹内「AIXの申込へボタンがトリガーにする」: 申込以降の判定は status だけでなく 申込へ押下・本人確認書類の受信も根拠にする
import { loadPostApplyFacts, resolvePostApply, postApplyDraftSkip, loadDeepseekCutoff, cutoffMs, isAfterCutoff, filterAfterCutoff, formatCutoffMark, loadPreCutoffCustomerChunks, NO_CUTOFF, parallelSecondActive, statusAixApplyBeforeDocs, resolveDeepseekEntrance, entranceMarkOf, type DeepseekCutoff, type CutoffMark, type PostApplyFacts } from "@/app/lib/post-apply";
import { PARALLEL_STATUSES, parallelSecondEnabled, effectiveStatusForParallel } from "@/app/lib/parallel-second";
import { loadScreeningSensitive, screeningSensitiveInMessages, screeningPiiClaudeEnabled, type ScreeningSensitiveHit } from "@/app/lib/screening-sensitive";
// 2026-09-26 竹内「申込の間の部分は DeepSeek に渡さず、切り替えたところ以降渡せば個人情報防げる」: 線で派生データを切る・出口の印を置く箱
import { cutBrainGate, keepIfMadeAfter } from "@/app/lib/deepseek-cut";
import { runInDeepseekScope, setDeepseekScope, onceAsync } from "@/app/lib/deepseek-scope";
// 2026-09-27 竹内「申込中の部分はクロードに切り替えて要約して…DeepSeek に渡す」: 申込期間のまとめ（個人情報なし・検査済み）
import { loadApplyPeriodNote, ensureApplyPeriodSummary } from "@/app/lib/apply-period-summary-server";
import { createMasker, type Masker } from "@/app/lib/pii-pseudonym";
import { buildBrainSpecificNote } from "@/app/lib/brain-specific-note";
import { buildCompanyFactsNote, brandCostOverrideNote, farAreaInTexts } from "@/app/lib/company-facts";
import { companyFactsEnabledStaged } from "@/app/lib/company-facts-staged"; // 2026-11-29 作業員A（#881・段階で読む会社の事実）
import { VIEWING_SCENE_SUMMARY } from "@/app/lib/post-viewing-estimate";
// 2026-10-01 竹内「家賃込みだけの部分ならAIXじゃなくて自動返信からでも大丈夫」（S9 の本文の置換を外す判定）
import { rentIncludedOnlyTurn } from "@/app/lib/rent-included-question";
import { isRoomPhotoRequest } from "@/app/lib/room-photo-request";
import { buildTemplateEchoNote } from "@/app/lib/template-echo-note";
import { loadKnownCustomerNames, loadKnownCallNames, loadPartyAliases } from "@/app/lib/pii-known-names";

/**
 * キャッシュの印（cache_control）が付いていないブロックだけを読み替える。
 * 2026-09-19 竹内「お客さんの本名や電話番号は絶対にマスキングするように」
 *   返信生成の system/human は [静的（1h キャッシュ）…][動的（キャッシュなし）] の順に並んでおり、
 *   **個人情報は全部いちばん後ろの動的ブロックにある**（顧客名・会話履歴・事例・ブレインの判断）。
 *   静的ブロックに触ると前置きが変わってキャッシュが丸ごと効かなくなるので、印の無い物だけに当てる。
 */
function maskUncachedBlocks<T>(messages: T[], masker: Masker): T[] {
  return messages.map((m) => {
    const msg = m as unknown as { content?: unknown; constructor: new (fields: unknown) => unknown; lc_kwargs?: Record<string, unknown> };
    if (!Array.isArray(msg.content)) return m;
    const blocks = msg.content as Array<Record<string, unknown>>;
    let changed = false;
    const next = blocks.map((b) => {
      if (b.cache_control) return b;                      // キャッシュの印がある＝静的。触らない
      if (typeof b.text !== "string") return b;
      // 2026-09-22 みなみさん事例: 塊には maskBlock（mask だと塊ごと「申込情報を受け取りました」の1行に差し替わっていた）
      const masked = masker.maskBlock(b.text);
      if (masked === b.text) return b;
      changed = true;
      return { ...b, text: masked };
    });
    if (!changed) return m;
    // LangChain のメッセージは content を差し替えた同型の物を作る（型は呼び出し側のまま）
    const clone = Object.create(Object.getPrototypeOf(msg)) as typeof msg & { content: unknown };
    Object.assign(clone, msg);
    clone.content = next;
    if (clone.lc_kwargs) clone.lc_kwargs = { ...clone.lc_kwargs, content: next };
    return clone as unknown as T;
  });
}
/** 2026-10-18 flash-writer: 返信生成の HumanMessage の最後（キャッシュの印の無い動的ブロックの後ろ）に1ブロック足す。前置きは変えない＝キャッシュはそのまま */
function appendHumanText<T>(messages: T[], text: string): T[] {
  if (!text) return messages;
  return messages.map((m, i) => {
    if (i !== messages.length - 1) return m;
    const msg = m as unknown as { content?: unknown; lc_kwargs?: Record<string, unknown> };
    if (!Array.isArray(msg.content)) return m;
    const next = [...(msg.content as Array<Record<string, unknown>>), { type: "text", text: `\n\n${text}` }];
    const clone = Object.create(Object.getPrototypeOf(msg)) as typeof msg & { content: unknown };
    Object.assign(clone, msg);
    clone.content = next;
    if (clone.lc_kwargs) clone.lc_kwargs = { ...clone.lc_kwargs, content: next };
    return clone as unknown as T;
  });
}
import { extractWarmPrefix, recordWarmPrefix } from "@/app/lib/reply-warm-prefix";
import { inferTpoHint } from "@/app/lib/tpo-hint";
import { generateEmbedding } from "@/app/lib/knowledge-utils";
import {
  PHASE_GUIDE,
  GENERATION_SYSTEM,
  SMORA_QUICK_PATTERNS,
  SMORA_RULES,
  REAL_ESTATE_RULES,
  REPLY_CONTENT_RULES,
  CURATED_REPLY_RULES,
  STATE_SEARCH_ALIASES,
  PHASE_COMMON_FORMAT,
  buildPhaseProhibitionNote,
  type PhaseKey,
  // 2026-09-08 語彙タイミング共有トリガー（prompts / final-check / few-shot / AIX 判定の四者同名）
  FORM_LABEL_RE,
  isConditionFormMessage,
  CUSTOMER_ESTIMATE_INTENT_RE,
  CUSTOMER_ESTIMATE_REQUEST_RE,
  CUSTOMER_COST_QUESTION_RE,
  CUSTOMER_PROPERTY_REF_RE,
  CUSTOMER_ROOM_POSITIVE_RE,
  STAFF_ESTIMATE_PROMISE_RE,
  CUSTOMER_SCREENING_CONCERN_RE,
  CUSTOMER_APPLY_OR_DOC_RE,
} from "@/app/lib/line-reply-prompts";
// 2026-09-08 Fable5: 見積書の文脈判定を単一 verdict に統合（生成 estimateGateNote / AIX detectAixTiming / final-check E5・E10 が共有）
import {
  isMisumoriContextAppropriate,
  countSentProperties,
  buildEstimateGateNote,
  type EstimateContextVerdict,
} from "@/app/lib/estimate-context";
// 2026-09-16 竹内（𝒮 さん事例）: 決まっている内覧の道順は住所で答える・中身のない先送りは書かない
import { isViewingAccessQuestion, buildViewingAccessNote, stripVagueDeferral } from "@/app/lib/viewing-access";
// 2026-09-16 竹内（YUYA 事例）: SUUMO 以外のポータルはオトリ広告があるので、聞かれたら決まった説明を出す
import { resolvePortalQuestion, ensurePortalNotice, buildPortalPromptNote } from "@/app/lib/portal-notice";
import {
  validateAndClean,
  verifyAmountsAgainstSource,
  enforceCustomerName,
  isPlausiblePersonName,
  stripNonNameChars,
  normalizeCustomerName,
  canonOf,
  // 2026-09-11 竹内方針3: 呼び名の唯一の決定（生成・後処理・検査・check-reply が同じ verdict）
  resolveAddressName,
  type AddressNameVerdict,
  GROUND_SEP,
} from "@/app/lib/validate-reply";
// 2026-09-12 竹内方針C: 呼び名のサーバー側決定（DB名・履歴・is_aix_generated）。check-reply と同じ関数
import { resolveAddressNameForConversation } from "@/app/lib/address-name-server";
import { createExitRecorder, withFcRemoved } from "@/app/lib/exit-edits";
import { keepCheckPromiseAtExit, brainDecidedCheckPromise } from "@/app/lib/keep-check-promise";
import { keepBrainKeyAtExit, issueHead } from "@/app/lib/final-check-brain-keep";
import { isEvaluativePrinciple, principleEvalFilterEnabled } from "@/app/lib/principle-eval";
import { estimateRedeclareArmed, vacancyRedeclareArmed, brainKeepsRedeclare, logMatchesCurrent, ESTIMATE_REDECLARE_WINDOW_MS } from "@/app/lib/redeclare-gate";
import { estimateReportGateInputs } from "@/app/lib/estimate-report-read"; // 2026-12-23 W2（台帳 #744・KB 246945a7・ESTIMATE_REPORT_NOT_PROMISE 既定 off）: 送った報告だけの塊を見積の約束と読まない
import { fcKeepsBrainSentence } from "@/app/lib/final-check-answer-keep";
import { runFinalCheck, runFinalCheckWithRevision, runGroundedRevision, runDeterministicChecks, safetyLineIssues, sha1, findUnanchoredConditionEchoes, skeletonBlockCodes, cellElementGaps, type CheckResult, type CheckIssue } from "@/app/lib/final-check";
// 2026-10-02 竹内「ファイナルチェックが必要かどうかの監査」: 要否の判定（既定は影の運用＝記録だけ・FINAL_CHECK_GATE=on で省く）
import { runFinalCheckGated, type FinalCheckGateLog } from "@/app/lib/final-check-gated";
import { ngForFinalCheck } from "@/app/lib/ng-mention-asked"; // 2026-12-10 作業員C（FC_NG_EXCLUDE_ASKED）
import { noteWriterPartMarks } from "@/app/lib/writer-part-marks"; // 2026-12-12 作業員R1（#884 書き手の側の部品の印・記録だけ・WRITER_PART_MARKS=off で止まる）
import { putExamWriterMarks, writerMarksOf } from "@/app/lib/exam-writer-marks"; // 2026-11-29 作業員L（#884 書き手の側の印・試験の写しの時だけ）
import { scoreDraftConfidence, draftConfidenceEnabled } from "@/app/lib/draft-confidence";
import { sceneKeyOf } from "@/app/lib/line-watch-turn";
import { duplicateOfSentApplies } from "@/app/lib/final-check-overfire"; // 2026-10-02 DUPLICATE_OF_SENT はお客様が了承・お礼だけの番だけ
import { findNearDuplicateSent } from "@/app/lib/closed-ack";
// 2026-09-17 竹内（あや事例）: 対象の無い「ご案内させて頂きます」を落とす／この会話で既に送った文を繰り返さない
import { stripPointlessGuidance, fixAbsenceWording, recentUsedSentences, findRepeatedClosing, buildAvoidRepeatNote } from "@/app/lib/reply-phrasing";
// 2026-09-19 竹内（ゆうこ事例）: 絞れていない物件名を書かせない（材料・指示・出口の三層で同じ線）
import { guardPropertyNames, collectPropertyNames, hasFixedViewing, PROPERTY_NAME_NOTE } from "@/app/lib/property-name-guard";
// 2026-09-17 竹内（慶次事例）: お客様が謝っている場面は「かしこまりました」ではなく受け止めから入る
import { resolveApologyOnly, ensureApologyOpener, buildApologyNote } from "@/app/lib/apology-ack";
// 2026-09-17 竹内（友哉事例）: お客様が既に送ってきた書類（PDF・書類の画像）をもう一度お願いしない
import { detectReceivedDocuments, buildReceivedDocumentNote } from "@/app/lib/received-document";
// 2026-09-17 竹内（a🤫 事例）: 物件名を並べた直後の「複数の物件について」等の数のまとめ語を落とす
import { stripVagueQuantifier, VAGUE_QUANTIFIER_NOTE } from "@/app/lib/vague-quantifier";
// 2026-09-18 竹内（ゆうこ事例）: 「全力でサポート」は同じ会話・同じ日に1回だけ（送りまくると言葉の重みが無くなる）
import { sentFullSupportToday, stripRepeatedFullSupport, buildFullSupportNote } from "@/app/lib/full-support-line";
import { buildRelativeDayNote, buildConversationClockNote } from "@/app/lib/relative-date";
import { timeWordsLedgerOn, buildTimeWordsLedger } from "@/app/lib/time-words-ledger";
// 2026-09-08 Fable5 G10/G26/G30: 主語判定・確認約束 verdict・冒頭挨拶の決定論（route / brain-core / final-check で四者同名）
import { MOVE_OUT_PATTERN, classifyMoveOutSubject, moveOutEvidenceText, CURRENT_HOME_MOVEOUT_CLAUSE_RE, isMoveOutReleased, moveOutViewingVerdict, moveOutMsgsFromHistory, moveOutSwitchedToOtherProperty, type MoveOutSubject } from "@/app/lib/move-out-context";
import { resolveConfirmationContext, applyAixTiming, findConfirmObject, type ConfirmationContextVerdict } from "@/app/lib/confirmation-context";
// 2026-09-12 竹内方針A: 時間枠の「空いて」判定（断言検査・募集状況判定・AIX 場面判定が共有）
// 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段1: resolveReplyAixDecision はブレインの判断を読むだけ。
//   場面の検出（aix-scene-evidence）は本文の安全（resolveBodySafety）と確認約束の根拠にだけ使う
import {
  resolveReplyAixDecision, resolveBodySafety, confirmationBasisAction, isSceneMappedCode, toSuggestedAixPayload,
  type ReplyAix, type ReplyAixInput, type BodySafety, type BrainAixDecision,
} from "@/app/lib/aix-reply-set";
import { detectAixSceneEvidence, detectAvailabilityCheckContext, AIX_CONDITION_CHANGE_RE } from "@/app/lib/aix-scene-evidence";
import { resolveGreeting, enforceOpening, buildFirstGreeting, buildGreetingNote, computeAlreadyGreetedToday, toGreetingLite, isProgressPushMessage, type GreetingDecision } from "@/app/lib/greeting";
import { fetchGroundTruth } from "@/app/lib/ground-truth";
import { DRAFT_SKIP_STATUSES } from "@/app/lib/conversation-status";
import { appealEffectStuckLine } from "@/app/lib/appeal-effect-stuck";
import { safeSlice, hasBrokenSurrogate, stripBrokenSurrogates } from "@/app/lib/safe-slice";
import { classifyReplyMode } from "@/app/lib/reply-mode-classifier";
import {
  applyVacatingDateToTemplate,
  applyGreetingSwap,
  type VacatingDate,
} from "@/app/lib/template-preprocess";
import { staffTalkedToday, applyDailyGreeting, greetingOncePerDayEnabled } from "@/app/lib/daily-greeting";
import { dedupeRepeatedEmoji } from "@/app/lib/emoji-repeat";
import { staffTalkedTodayFromDb } from "@/app/lib/daily-greeting-server";
// Step1完全廃止（2026-08）: brain(suggested_aix_meta) が唯一の分析ソース。
// SuggestedAixMeta 型と条件問い合わせ検出 regex は brain-core と共有する（二重定義禁止）
import { PROPERTY_CONDITION_INQUIRY_RE, runBrainAndNotify, type SuggestedAixMeta } from "@/app/lib/brain-core";
// 2026-09-20 竹内「AIX から返信する部分は AIX からスタッフが送るから大丈夫」:
//   ブレインの戦略文に混ざった AIX の担当を、**戦略を渡すその行に**併記するための共有定数（四者同名）
import { buildAixTerritoryGuard } from "@/app/lib/aix-territory";
import { buildPreviousSendNote } from "@/app/lib/previous-send-note";
// 2026-09-21 竹内「何卒で終わる場面と入れない場面の違い」「改行を実送信の特徴から」
import { buildSentShapeNoteAll, customerSceneOf } from "@/app/lib/sent-shape";
import { isShortAckOnly as isShortAckReply } from "@/app/lib/previous-send-note";
// 2026-09-21 竹内「一択と指摘するんじゃなくて実際の成約データや直近の会話から学習して、場面でいれるかどうかはブレインに判断させる」
import { buildOpenerRateNote, sceneFromTpo, type OpenerLabel } from "@/app/lib/opener-rates";
// 2026-09-21 竹内「ファイナルチェックはハルシネーションがないようにする部分。逆に足を引っ張るようなことはしない」
import { splitFinalCheckIssues } from "@/app/lib/final-check-scope";
// 2026-09-21 竹内「状況を読み取れていない。ブレインのどこかに弱い部分がある」:
//   ネガ文脈（否決・募集終了の報告）は**報告の事実だけ**で立てる（ブレインの推測では立てない）
import { resolveNegativeReport } from "@/app/lib/negative-context";
// 2026-09-21 竹内「先ほどの実際に申し込んだかのところ判断できるようにする」:
//   「申込を案内した」と「実際に申し込んだ」を分け、材料として渡す（他人の申込は数えない）
import { resolveApplicationStage, buildApplicationStageNote } from "@/app/lib/application-stage";
// 2026-09-21 竹内「引用とあれば引用先の画像を読み取れるように」: 引用の読み方を AIX・ブレインと同じ関数に揃える
import { resolveLatestQuotedContext, buildQuotedReplyNote } from "@/app/lib/quoted-context";
// 2026-09-21 竹内「個人とLINEのグループ分けて認識」: グループの会話は初回の挨拶・表示名の呼びかけをしない
import { isMultiPersonTarget, isGroupConversationName } from "@/app/lib/line-target";
// 2026-09-22 竹内（𝓡さん事例）: お客様が送ってきた物件がこちらの送った物件か
import { resolveOwnPropertyForTurn } from "@/app/lib/own-property-server";
/**
 * 直前送信の材料を止めるスイッチ（A/B の比較と、効かなかった時の戻し道）。
 * `PREV_SEND_NOTE=off` で無効。dev サーバーは起動時の環境変数を読むので、切り替えには再起動が要る。
 * ※ 1回ずつの生成では効果が判定できないので、比べる時は scripts/yuma-repeat-test.ts を REPS=3 以上で回す。
 */
const AB_OFF = process.env.PREV_SEND_NOTE === "off";
import { getCachedPromptRules, getCachedPhrases, lossPatternFetchOn } from "@/app/lib/prompt-cache";
import { detectBrainTier, buildBrainFetchSpec, type BrainTierResult, type BrainFetchSpec } from "@/app/lib/brain-fetch-spec";
import { resolveBrainMetaForGeneration, BRAIN_META_RESTORE_COLUMNS, type BrainMetaRow } from "@/app/lib/brain-meta-load";
// 2026-09-26 段3: 並行で探す（ブレインの判断を材料に）・status=viewing の残りで内覧の手引きを書かない（customer-state）
import { buildParallelSearchReplyNote } from "@/app/lib/parallel-search";
import { getCustomerState } from "@/app/lib/customer-state-server";
import { customerStateHasViewing } from "@/app/lib/customer-state";
import { newerCustomerMessageAfter, revertDraftIfSupersededAfterSave, SUPERSEDED_DRAFT_UPDATE } from "@/app/lib/draft-supersede";
import { aixMetaKnowledgeBonus, extractMetaKeywords, type AixMetaRerankSignals } from "@/app/lib/knowledge-aixmeta-rerank";
// AIXボタン種別アナウンス統一（2026-08）: スタッフ向けボタン誘導メモは aix-taxonomy.ts の
// AIX_STAFF_NOTES を単一ソースとして brain-core の AIX_BRAIN_NOTES と共有する（文言乖離の構造的防止）
import { AIX_STAFF_NOTES, AIX_BUTTON_LABELS, AIX_LINE_LABELS, AIX_ACTION_REPLY_DIRECTION, buildAixLineNote, normalizeAixActionKey } from "@/app/lib/aix-taxonomy";
import { holdNewArrivalOn, readHoldPierce, holdNewArrivalDirectionSuffix, holdNewArrivalWriterNote } from "@/app/lib/hold-new-arrival"; // 2026-12-23 作業員W1（竹内さんの決め 470df100・HOLD_NEW_ARRIVAL_PIERCE 既定 off）
import { holdBrainMoveFirstOn, holdBrainMoveFirst, holdPiercedOf, mustNotForBrainMoves } from "@/app/lib/hold-brain-move-first"; // 2026-12-23 W2（型G 13番・KB 246945a7・台帳 #1460・HOLD_BRAIN_MOVE_FIRST 既定 off）
import { unavailableAckAxisEnabled, checkResultAllUnavailable, lastPropertyMoveAllUnavailable, unavailableAckClose, decidedAckKeepsSentence } from "@/app/lib/unavailable-ack"; // 2026-12-15 作業員W3: この番の返信の指示は unavailableAckClose() の1つ（CHECK_PARTIAL_ACK_CLOSE で 10/16 の形と 12/15 の締めを差し替え）
// 2026-09-09 Fable5 往復文脈（Turn-Pair）＋実質判定（Substance）: 生成・検査・few-shot・tpo_debug の四者同名（reply-context.ts が単一真実源）
import {
  MSG_SEP, splitMessageUnits, analyzeSubstance, mergeBrainEvidence,
  classifyLastStaffTurn, classifyCustomerResponse, resolveTurnPair,
  buildPairDirection, buildTurnPairNote, fillPairPlaceholders, pairBrainFirstApplies, type PairContext, type SubstanceVerdict,
  // 2026-09-10 Fable5 あみ事例: 持込予告（(A)顧客が送る／(B)我々に送って の分離）と顧客アンカー語彙（生成・検査・修正が同一定数）
  classifyWillSendObject, CUST_WILL_SEND_SELF_PRED, buildVocabAnchorNote,
  // 2026-09-09 Fable5 みく事例: ヘッジゲート・締めポリシー・姿勢（生成・検査・tpo_debug が同一 verdict を参照）
  resolveHedgeAllowance, stripPreemptiveRelax, resolveCloser, predictCloserSignals, computeStanceFlags, buildStanceNote, STAFF_SEARCHED_RE,
  // G32（2026-09-09 Fable5 じゅにあ事例）: 開口語なし（結果報告）の根拠（AIX 確認結果・見積テンプレ）
  STAFF_CONFIRM_REPORT_RE, STAFF_ESTIMATE_RE,
  type HedgeVerdict, type CloserVerdict,
  // 2026-09-10 Fable5 みく事例: brain フィールドの意味スコープ分離（message-local / conversation）と
  //   セル必須要素 × brain 方針の衝突検出（avoid を削る前にセル選択を疑うための記録）
  toBrainMessageLocal, toBrainConversationScope, detectCellConflicts, avoidConflictsWithCell,
  // 2026-09-21 竹内「ブレインが勝つようにする」
  resolveMustInclude, brainWinsCell,
  type BrainConversationScope, type CellConflict,
  // 2026-09-11 統合設計（返信生成×最終チェックの衝突解消）: ピックアップ再宣言ゲートの解除判定・必須要素の保護・顧客名スロット・断り語彙の単一真実源
  resolvePickupGate, isCellRequiredSentence, fillNameSlot, CUST_WITHDRAWAL_SRC,
  // 2026-09-12 竹内（KENYOU 事例）: 送付物件の一部を外した（探索継続）の判定。断り判定の除外・分類・brain 戦略の抑止が同じ関数
  detectPropertyPass,
  // 2026-09-14 竹内（くれあ事例）: 初期費用を抑える一文が必須の場面か（セルの必須要素と同じ判定）
  requiresInitialCostSave,
  // 2026-09-18 竹内（𝒮❦ 事例）: 待ちが生まれた場面は「次にこちらがいつ何をご連絡するか」を約束する
  requiresWaitingCommitment,
  // 2026-09-14 竹内（Hina 事例）: 画像の読み取り文はお客様の発言ではない（意図の判定から外す・プロンプトで見出しを付ける）
  IMAGE_TEXT_LABEL, isImageTextUnit, customerOwnWords,
  SEE_MORE_LISTINGS_PREFIX, customerAsksMoreListings,
  ES_NEXT_APPLY_CELL, PAIR_MATRIX,
} from "@/app/lib/reply-context";
import { brainCondObjectGuardOn } from "@/app/lib/brain-cond-object-guard"; import { brainCondGuardReason } from "@/app/lib/brain-cond-object-rest"; // 2026-12-08 作業員L2（BRAIN_COND_OBJECT_GUARD 既定 off）
import { insertInitialCostSave, resolveInitialCostTight } from "@/app/lib/initial-cost-tight";
import { imageUnitLabel } from "@/app/lib/chat-screenshot-speaker";
import { sanitizeJsonForDb } from "@/app/lib/db-json-sanitize";
import { ensureWaitingCommitment, contactDateLabel } from "@/app/lib/waiting-commitment";
// 2026-09-18 竹内: 社内への確認・報告になっている文は下書きとして保存しない（入力欄にも自動返信にも出さない）
import { isNotACustomerReply } from "@/app/lib/meta-narration";
// 2026-09-18 竹内（ゆーた 事例）: 「10月中」は 10/31 まで。幅のある入居時期を前倒しして急かさない
import { resolveApplyDeadlineNote } from "@/app/lib/move-in-deadline";
import { farMoveInReplyLine } from "@/app/lib/contact-promise";
// 2026-09-12 竹内（YUYA 事例）: お客様が送った物件の呼び方（生成の指示と後処理が同じ判定）
import { customerSharedProperty } from "@/app/lib/shared-property-ref";
// 2026-09-09 Fable5 G1 行動台帳（Action Ledger）: 「我々が何をしたか＝done／何をすると言ったか＝promised」を一次証拠（aix_usage_logs > line_tasks > 本文）から
//   1回構築し、生成（【📒 我々の行動台帳】・往復文脈・hedge.searched・締め）・検査（final-check runLedgerChecks）・tpo_debug → reply_context_snapshot が同一オブジェクトを参照
import { buildActionLedger, buildLedgerNote, buildLastStaffAnnotation, applyLedgerAutoFix, type ActionLedger, type LedgerAixRow, type LedgerTask, type RecordedFact } from "@/app/lib/action-ledger";
import { daySubjectNoteIfEnabled, daySubjectReaderEnabled } from "@/app/lib/day-subject-reader";
// 2026-09-26 竹内「ここの部分改善する根本的に」: 済んだ事・もう言った約束・決まった内覧を入口で1回だけ決める（純関数・done-state.ts の冒頭を見る）
import { annotateUnconfirmedViewing, isViewingFixTopic } from "@/app/lib/viewing-premature";
import { latestStaffBlock, withoutWaitFormPromises, findWaitFormPromises, WAIT_FORM_ACK_HINT, resolveViewingScheduled, buildViewingScheduledNote, isWholeShortAck, buildFollowUpDoneNote, customerAnsweredByAix, viewingHoursOf, viewingAckLine, viewingWaitAckAllowed, type ViewingScheduled } from "@/app/lib/done-state";
import { viewingAckDateCloseOn, viewingAckDateCloseOf, viewingAckTpoLabel, viewingCloseExpireOn, viewingCloseMarkOf } from "@/app/lib/viewing-ack-date-close"; // 2026-12-13 作業員W1（VIEWING_ACK_DATE_CLOSE）
import { resolveViewingThread } from "@/app/lib/viewing-thread";
import { loadRecordedFacts } from "@/app/lib/sent-facts";
import { viewingReportNoteForReply, type ViewingReport } from "@/app/lib/viewing-report";
import { loadViewingReports } from "@/app/lib/viewing-report-store";
// 2026-09-11 竹内方針1〜5（統合設計 §7）: 生成失敗文の文言と「正解例として使えるか」の唯一の判定
// 2026-09-20 竹内: isCustomerFacingExample — 管理会社・オーナー宛ての文を手本にしない（STATE_SEARCH_ALIASES.applying が acknowledge_check を含むため混ざっていた）
import { GENERATION_FAILURE_TEXT, isUsableExampleText, isCustomerFacingExample, fixExampleWeekdays, maskExampleAmounts } from "@/app/lib/example-hygiene";
import { buildRentMarketNote, type RentMarketForReply } from "@/app/lib/rent-question";
// 2026-09-11 竹内方針4・5: few-shot 注入前の「承知→かしこまりました」「すぐに除去」（後処理・検査と同じ定義）
import { normalizeBannedPhrasing } from "@/app/lib/banned-phrasing";
// 2026-10-08 竹内さん（り 8f705d16「こんばんは。この時間に送るのおかしい」）: 手本の頭の時刻の挨拶（こんばんは／おはようございます）は
//   「お世話になっております」に置き換えて見せる（入口・手本 7,974件中3件＝竹内さんの朝の2件と今回の1件）。戻す: TIME_GREETING_R11=off
import { replaceHeadTimeGreeting, timeGreetingEnabled } from "@/app/lib/time-greeting";
// 2026-10-01 竹内: 条件の復唱をスタッフの手直しの形に（入口の一文。出口は validate-reply の polishConditionEcho）
import { CONDITION_ECHO_STYLE_NOTE } from "@/app/lib/condition-echo-polish";
// 2026-09-12 竹内方針D: 日本時間の日付・曜日は jst-date の関数だけで計算する（曜日表をプロンプトに渡し LLM に曜日を計算させない）
import { jstParts, jstDateLabel, weekdayTable } from "@/app/lib/jst-date";
// 2026-09-19 竹内（タマキ事例）: 「〜でも大丈夫」は条件の**追加**（変更ではない）。限定して復唱させない
import { detectConditionExpansion, buildExpansionNote } from "@/app/lib/condition-expansion";
// 2026-09-19 竹内（慶次事例）: 手本の前提フィルタ（場面＝行動台帳の事実で判定）
import { buildPremiseExcludeRe, missingPremiseKeys, derivePremiseLabel, daysSinceViewingMove, CUSTOMER_FOUND_PROPERTY_VOCAB, type PremiseFacts } from "@/app/lib/example-premise";
import { detectApplyReadiness, buildApplyReadinessNote, applyReadinessWideOn, applyReadinessMessages, APPLY_WINDOW_DAYS } from "@/app/lib/apply-readiness";
import { appealTimingEnabled, buildAppealInput, resolveAppealTiming, buildAppealReplyNote } from "@/app/lib/appeal-timing";
import { holdSoftReplyNote } from "@/app/lib/hold-soft-next";
import { vacatingMoveInPromptLine, vacateMoveInEstimateEnabled } from "@/app/lib/vacate-move-in-estimate";
// 2026-09-19 竹内（慶次事例）: 手本の言い回しに埋まっている他のお客様の条件を伏せる
import { maskKnowledgeSpecifics, MASKED_NOTE } from "@/app/lib/knowledge-placeholder";
// 2026-09-27 竹内: テスト用の会話（YUMA）は学習に入れない（一覧は test-conversations.ts の1か所）
import { isTestConversation } from "@/app/lib/test-conversations";
// 2026-09-27 竹内「AIXのあとのひとこと」: テンプレ最適化（🟣 AIX モード）の材料（お客様の枠・ピッカー・スタッフの実送信の手本）
import { resolveTemplateOptimizeMessage, pickerModeNote, applyPickerToTemplate, extractAixPropertyName, aixPropertyNameNote, findLeakedSpans, aixSourceSurvivesCut, fixTemplateClosing } from "@/app/lib/template-optimize-context";
import { fetchStaffTemplateExamples } from "@/app/lib/template-optimize-examples-server";
import { replaceWaitedOpening } from "@/app/lib/waited-scope";
import { SHADOW_NO_WRITE_FIELD } from "@/app/lib/customer-sim-shadow";
// 2026-09-29 竹内（林田さん「ガスコンロはついてないのですか？」）: 送った物件の設備の質問は資料から読んだ事実を材料に（equipment-question.ts）
import { loadEquipmentAnswerWithin } from "@/app/lib/equipment-answer-server";
import { loadProcedureAnswerWithin } from "@/app/lib/procedure-answer-server";
import { loadContractTermsAnswerWithin, loadStaffFreeRentFacts } from "@/app/lib/contract-terms-answer-server";
import { detectSensitiveCase } from "@/app/lib/sensitive-case";
import { fixSecondPersonOkyaku } from "@/app/lib/okyaku-address";
import { fixBulkCheckWording } from "@/app/lib/bulk-check-wording";
import { dropDoubleConfirmContact } from "@/app/lib/double-confirm-contact";
import { unquoteConditions } from "@/app/lib/quoted-conditions";
import { fixPaymentTimingWording } from "@/app/lib/payment-timing-wording";
import { applySituationalEmoji } from "@/app/lib/emoji-situational";
import { ackTopicScopeFromRecent, buildAckTopicNote } from "@/app/lib/ack-topic-scope";
import { bigramSim, editCore } from "@/app/lib/edit-diff";
import { resolveReplySceneBrainFirst, replySceneBrainEnabled, questionTurnOverlap } from "@/app/lib/reply-scene-brain";
import { sceneStyleNote, replyStyleR11Enabled, noRepeatNote, noNewArrivalNote, repeatCandidates } from "@/app/lib/reply-style-r11";
import { demoteRepeatNote, pickupAckMaterial, pendingPickupAckLine, ackEchoToWait, repeatBrainAlignEnabled, confirmAckMaterialFor, pickupAckMaterialFor, ackFormCell, ackFormFollowEnabled, ackFormShapeLine, ackFormCloserLine, ackFormDropTopic } from "@/app/lib/repeat-brain-align";
import { isAckOnlyTurn, applySelfRepeatExit } from "@/app/lib/draft-repeat";
import { noUnaskedPromiseOn, noUnaskedPromiseForWriter, noUnaskedDirectionOn, directionForWriter, stepsForWriter, noUnaskedMustIncludeOn, answerOnlyVerdictWithRestate, answerOnlyConditionCell, type AnswerOnlyInput } from "@/app/lib/no-unasked-promise"; // 2026-12-13 作業員W4（1ce03414・既定 off）
import { viewingAddSentOn, viewingAddSentForWriter, dropAddedFromNg, sentOrReportedNames, sentOrReportedInfo } from "@/app/lib/viewing-add-sent"; // 2026-12-15 作業員W4（b1aa3683→12/24 c51dda3e の②・VIEWING_ADD_SENT_DIRECT 既定 off）・12/24 作業員W1（ba80c252・部屋ごとの事実 sentOrReportedInfo）
import { ackLengthGuide, pickupAckLengthPhrase, knowledgeHeading, relaxAckOpener } from "@/app/lib/ack-form-takeuchi";
import { priorityStepOn, normalizePriorities } from "@/app/lib/brain-priority";
import { messagePlanOn, normalizeMessagePlan, alignPlanWithPriorities, planHasNextBusinessDay, type MessagePlan } from "@/app/lib/message-plan";
import { composePlanGate, composePlanReuseMode, composePlanForWriter } from "@/app/lib/compose-plan-reuse"; // 2026-11-24 作業員A（COMPOSE_PLAN_REUSE・既定 off）
import { composeBlueprintOn, composeDigestLine, composeDropsDuplicate, type ComposeDuplicateNote } from "@/app/lib/compose-blueprint";
import { sceneSkillsOn, ruleBookNote } from "@/app/lib/scene-skills";
import { relativeDatesWriterNote } from "@/app/lib/relative-dates"; // 2026-10-23 送った日と今日の距離（BRAIN_RELATIVE_DATES・既定 off）
import { buildTurnContract, renderTurnContractNote, applyContractToConfirm, turnContractEnabled, auditDraftAgainstContract, contractProtectsSentence, issueContradictsContract, contractSkipsInsertion, turnNeedsSupport, SUPPORT_CLOSER_LINE, type TurnContract, type BrainTurnContractRaw } from "@/app/lib/turn-contract";
import { classifyAixContent } from "@/app/lib/aix-content-gate";
import { dedupeExamplesBySent, isReplyUnsafeKnowledge, ragReplyCleanEnabled } from "@/app/lib/rag-garbage";
import { draftFactGroundingCheck } from "@/app/lib/draft-fact-grounding-server";
import { stripWaited } from "@/app/lib/greeting";
/** 2026-10-08 RAG の調査: 手本の「お待たせ致しました」を注入の直前に外す（DB は書き換えない・RAG_REPLY_CLEAN=off） */
const stripWaitedForExample = (t: string) => (ragReplyCleanEnabled() ? stripWaited(t).text : t);
import { hesitationKindOf } from "@/app/lib/customer-mindset";
import { consideringCloseEnabled, CONSIDERING_CLOSE_DIRECTION, CONSIDERING_CLOSE_AVOID, consideringDirectionFor, normalizeItsudemo, fixSanTachi, ensureFamilyConsultSupport, isAckOnlyAgree, ACK_ONLY_NOTE, nanisotsuNote } from "@/app/lib/takeuchi-reply-form-r13";
import { writerFromText } from "@/app/lib/staff-writer";
import { exampleWriterRecordedOn, loadRecordedWriters, writerBoostOf } from "@/app/lib/example-writer-recorded";
import { applyPromptR11, promptR11Enabled } from "@/app/lib/prompt-r11";
import { fixTakeuchiWording, fixProxyNegotiate } from "@/app/lib/takeuchi-wording-r11";
import { fixUnsentReviewAck } from "@/app/lib/unsent-review-ack";
import { buildSituationNote } from "@/app/lib/customer-situation-r11";
import { writingBlueprintEnabled, buildWritingBlueprintNote, questionsOf } from "@/app/lib/writing-blueprint";
import { buildBlueprintPatternNote, detectBlueprintPatterns, fixKasaOnPromiseOnly, mirrorClosingNotation, customerOnegaiForm } from "@/app/lib/writing-blueprint-patterns";
import { isOtherAgentViewingPlan, isOtherAgentViewingApplyQuestion } from "@/app/lib/other-agent-viewing";
import { resolveReplyScene, sceneMaterialsEnabled, keepMaterial, phaseGuideForScene, stripKnowledgeSections, SCENE_EXAMPLE_BOOST, consideringAvoidTopics, consideringDoorEnabled, CONSIDERING_DOOR_LINES, CONSIDERING_DOOR_EXEMPT_NOTE, filterRulesTextForScene, type ReplyScene } from "@/app/lib/reply-scene";
import { previewRetiredRules, RETIRE_RULE_KEYS } from "@/app/lib/rules-retire-preview";
import { R6_RETIRE_KEYS, R6_TEXT_OVERRIDES } from "@/app/lib/rules-review-r6";
// 9巡目（10/08）: 学習ルールの総点検（rules-review-r9）を testFlags.rules_r9（off／on＝段1／stage2＝段1＋段2）で DB を変えずに重ねる。テストの会話・本番でない環境だけ
import { runInRulesOverlayScope, setRulesOverlay, resolveTestRulesOverlay, parseRulesR9Flag } from "@/app/lib/rules-overlay";
import { fetchPromptRules } from "@/app/lib/prompt-rules";
// 2026-10-08 8巡目（記録）: 見張りの行に材料の要約・出さなかった下書きを控える
import { logWatchMaterial, noteWatchMaterials, noteWatchSuppressedDraft, noteWatchGeneratedDraft } from "@/app/lib/line-watch-materials-server";
import { replyMaterialSizes } from "@/app/lib/line-watch-materials";
import { splitRequests, buildRequestLedgerNote, requestLedgerEnabled } from "@/app/lib/request-ledger";
import { replyHintBrainEnabled } from "@/app/lib/reply-hint-auto";
import { brainOpenerUseEnabled, brainOpenerKind, normalizeBrainOpener } from "@/app/lib/opener-rates";
import { demoteFixedNote } from "@/app/lib/fixed-content-notes";
import { isCustomerEcho, draftEchoGuardEnabled } from "@/app/lib/draft-echo";
import { composeConductorOn, buildComposeConductor, verifyDraft, sendBackDecision, composeConductorDigest } from "@/app/lib/reply-compose-conductor";
import { composeVocabUnifiedOn, applySceneConstraints, stripWritingBlueprintOrder } from "@/app/lib/compose-vocab";
import { applyOrderTable, orderBasisDigest, pickElementTypes, elementTypesNote, uptakePlan, uptakeNote, trustTurnNote, propertyNameNote } from "@/app/lib/compose-order-table";
const maybeStripWb = (note: string, on: boolean): string => (on ? stripWritingBlueprintOrder(note) : note);
import { composeSlotsAndClosing } from "@/app/lib/compose-value-slots";
import { headNote } from "@/app/lib/compose-head";
import { phraseCatalogNote, formSlotsNote } from "@/app/lib/compose-phrase-catalog";
import { sendbackOf } from "@/app/lib/sendback-watch"; // 2026-12-10 作業員C: 送り返しの札（記録だけ）
import { meetStartWatchOf } from "@/app/lib/meet-start-from-offer"; // 2026-12-10 作業員L2: 待ち合わせの開始時刻の読み（記録だけ・MEET_START_RECORD）
import { stagedOnGlobal } from "@/app/lib/staged-global"; // 2026-12-09 作業員D（統括役の決め 12/09・built_off ①の6本）: 段階で読む（既定 off・env の =on／未設定の答えは今と同じ）
import { aixTemplateVerbatimOn, verbatimTemplateText } from "@/app/lib/aix-template-verbatim"; // 2026-12-10 作業員D（KB 1eba4f39）: AIX の続きの決まった文はテンプレートのまま（AIX_TEMPLATE_VERBATIM・既定 off）
import { composePlanRowsV2On, buildPlanRowsV2, planRowsV2Note, planRowsV2Digest } from "@/app/lib/compose-plan-rows-v2";
// 2026-11-13 作業員10（COMPOSE_BRIEF_ROLES・既定 off）: 統括の指示書の役目ごとの欄（briefForRole）を書き手への注記に
import { briefRolesNote } from "@/app/lib/compose-brief-roles";
import { backplanToWriterOn, backplanWriterNote } from "@/app/lib/route-backplan";
import { briefUptakeMode, briefUptake, uptakeDigest as briefUptakeDigest, uptakeNote as briefUptakeNote } from "@/app/lib/compose-brief-uptake";
import { dateWordsOf } from "@/app/lib/compose-brief";
import { composeAsksFactsOn, asksFactsOf, recordFactsOf, composeFactsNote, type EstimateRec } from "@/app/lib/compose-asks-facts";
import { composeBriefMode, buildComposeBrief, draftDoubts as composeDraftDoubts, composeSure, linkReport as composeLinkReport, composeBriefDigest } from "@/app/lib/compose-brief";
import { orderTypeOf } from "@/app/lib/compose-order-table";
import { exemplarNoteFor, warmExemplarTable } from "@/app/lib/takeuchi-exemplar-server";
import { patternCatalogNoteFor } from "@/app/lib/sentence-pattern-catalog-server";
import { composeElementsNoteFor } from "@/app/lib/compose-elements-server";
import { exemplarOn } from "@/app/lib/takeuchi-exemplar";
import { composeSentencePlanOn, readTurnUnderstanding, readSevenFields, buildSentencePlan, sentencePlanNote, sentencePlanDigest, readComposeContext, latentKindOf } from "@/app/lib/compose-sentence-plan";
import { writerHookedPressOn, writerLatentKindOn, writerHookedLine, writerLatentKindLine } from "@/app/lib/writer-decided-lines";
import { replyDirectionWithKeep, replyDirectionWithNoViewing } from "@/app/lib/reply-direction-keep";
import { raceBrainWithGrace, brainBeforeGenerateGraceOn } from "@/app/lib/brain-wait-grace";
import { buildReplyHintNote, replyHintRespectSaidOn } from "@/app/lib/reply-hint-note";
import type { AppealDecision } from "@/app/lib/tsunagi-one-place";
/** shadow=計算＋差分ログのみ／inject=生成注入＋検査（既定）／enforce=sentPropertiesCount・aixDone も台帳に統一。ロールバックは ACTION_LEDGER_MODE=shadow */
const ACTION_LEDGER_MODE = (process.env.ACTION_LEDGER_MODE ?? "inject") as "shadow" | "inject" | "enforce";

// Vercel Functions のタイムアウト上限（秒）— Vision + 2段LLM呼び出しに余裕を持たせる
export const maxDuration = 300;

// checkpointNote（確認済み事実セーブポイント）のヘッダー。
// POSTハンドラでの組み立てと buildGenerationMessages 内の抽出（P1: brain戦略存在時も
// チェックポイント部分だけは注入する）の両方で使うため単一定義にする（文字列ドリフト禁止）。
const CHECKPOINT_HEADER = "【会話履歴サマリー（確認済み事実セーブポイント — 長期会話の文脈）】";

// ─── モデル定義 ───────────────────────────────────────────────────────────────
// 分析系（synthesizeCustomerContext 専用）: Sonnet 5（品質重視・要約結果が返信品質に直結するため）
// ※ 旧Step1（analyzeCustomerSituation）は完全廃止済み（2026-08・brain/suggested_aix_meta に一元化）
// - Haiku化は品質劣化リスクあり（synthesize結果がgenerate-replyの文脈として使われるため非推奨）
// - Sonnet 5 は thinking がデフォルト無効だが、明示的に disabled を渡して
//   res.content が常に string で返る（ブロック配列にならない）ことを保証する
function createAnalysisModel() {
  return new ChatAnthropic({
    model: "claude-sonnet-5",
    maxTokens: 2048,
    thinking: { type: "disabled" },
    anthropicApiKey: process.env.ANTHROPIC_API_KEY?.replace(/\s/g, ""),
    // 2026-09-14: LangChain の既定は再試行6回（7回送信）→ 429/529 が続くと費用が最大7倍になるので絞る
    maxRetries: 2,
    clientOptions: { timeout: 45_000 },
    betas: ["prompt-caching-2024-07-31"],
  });
}

// 生成: Sonnet — 品質重視
// 2026-09-17 竹内（返信生成の keep-warm）: createGenerationModel は app/lib/reply-generation-model.ts に移した
//   （cron の keep-warm が同じ設定の ChatAnthropic で同じ prefix を読み直すため。設定は1か所・ドリフト禁止）。設定・挙動は従来と同じ

// テンプレート最適化モード（templateText指定時）の生成モデル: Claude Sonnet 5
// - Sonnet 5 は temperature 等のサンプリングパラメータ（非デフォルト値）を受け付けないため渡さない
// - thinking は明示的に無効化する（有効だとストリーミングchunkのcontentがブロック配列になり、
//   既存の「typeof chunk.content === "string"」蓄積ロジックがテキストを取りこぼすため）
// - テンプレは長文（物件ピックアップ等）があるため maxTokens は通常生成より広め
// 2026-09-27 竹内「AIXのあとのひとこと」: 実測（llm_usage_logs の max_tokens=4096）で、この呼び出しは 9/19 から本番でも
//   DeepSeek（deepseek-v4-pro・action=reply_generate）に回っていた（system の先頭が返信生成と同じ「ハードゲート」＝同じ名札になる）。
//   なのに会話 ID・時刻の線・申込以降の印のヘッダを付けておらず、名前の読み替え（replyMasker）も「テンプレ最適化は除く」で外れていた。
//   → 返信生成と同じ印（defaultHeaders）を付け、読み替えも同じ条件で掛ける（下の replyMasker）。Claude に行く時は1バイトも変わらない
function createTemplateOptimizeModel(defaultHeaders?: Record<string, string>) {
  return new ChatAnthropic({
    model: "claude-sonnet-5",
    maxTokens: 4096,
    thinking: { type: "disabled" },
    anthropicApiKey: process.env.ANTHROPIC_API_KEY?.replace(/\s/g, ""),
    maxRetries: 2, // 2026-09-14: LangChain の既定（再試行6回）を絞る
    clientOptions: { timeout: 60_000, ...(defaultHeaders ? { defaultHeaders } : {}) },
    betas: ["prompt-caching-2024-07-31"],
  });
}

// ─── 初回挨拶文（greetingNote と冒頭強制置換で共用・二重定義禁止）─────────────
// 「名称未設定」はLINEプロフィール取得失敗時のプレースホルダー。名前として絶対に使わない。
// さらに「H!tom!.M」「ゆき♡」等の記号・数字・絵文字混じりのLINE表示名も名前として使わない
// （実名「Hitomi」と食い違い、final-check が FABRICATED_NAME を出す原因になる）。
// 判定は app/lib/validate-reply.ts の normalizeCustomerName に一元化する（二重定義禁止）。
// （上の段落は normalizeCustomerName の説明）手本の頭の時刻の挨拶を「お世話になっております」に（2026-10-08・time-greeting.ts）
function exampleTimeGreeting(t: string): string { return timeGreetingEnabled() ? replaceHeadTimeGreeting(t).text : t; }
// G30（2026-09-08 Fable5）: buildFirstGreeting は app/lib/greeting.ts へ移設（resolveGreeting / enforceOpening と同一定義）。
// sanitizeCustomerName は validate-reply の canonOf に一本化（2026-09-12 竹内方針C: resolveAddressName が決めた呼び名を再正規化しない。
//   旧: normalizeCustomerName で「りおなちゃん」→「りおな」になり、nameNote・greetingNote・名前スロットだけスタッフの呼び方から外れていた）
function sanitizeCustomerName(name: string): string {
  return canonOf(name);
}

// ─── 中身のないフレーズの禁止リスト（greetingNote と同じく常時注入・冒頭ルールは greetingNote が正）─────
// line-reply-prompts.ts の【禁止ワード・パターン】を補完する「文体NG」層。
// 実データで頻出した「意味のない共感」「中身のない締め」を潰す。
const NG_PHRASE_NOTE = `\n【🚫 使用禁止フレーズ（文体NG・最優先）】以下は一切書かない。言い換えも禁止。
① 意味のない共感・自己完結の慰め（※「全然大丈夫です」「全然わがままじゃないですよ」の可否は下記【💬 共感フレーズ使い分け】が正）
　× 「わがままなんてとんでもないです」「そんなことありません」「お気になさらないでください」
　× 【🔴 絶対禁止】お客様が使っていない言葉を勝手に使う。特に「わがまま」— お客様自身が「わがまま」と書いていないのに「全然わがままじゃないですよ」「わがままじゃないです」等『わがまま』を含むフレーズを使うことは絶対禁止（お客様は自分をわがままだと思っていないのに、わがまま扱いされたと受け取られる）
　× 文脈に合わない共感フレーズを機械的に挿入する（お客様が恐縮していないのに「全然大丈夫です」を付ける等）
　→ 正: お客様の要望をそのまま受け止めて次の行動宣言に進む（例:「かしこまりました！！〇〇のご条件でお探しさせて頂きます！！」）
② 中身のない締め・丸投げの締め
　× 「何でもお気軽にご相談ください」「何かございましたらお気軽に」「ご不明点があればお気軽に」「お気軽にお申し付けください」
　→ 正: 具体的な次のアクションで締める（例:「ピックアップ出来次第お送りさせて頂きます！！」「ご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます😌！！」）
③ 挨拶代わりのお礼で書き出す
　× 「ありがとうございます！！」「ご連絡ありがとうございます！！」で返信を始める
　→ 正: 【⏰ 挨拶ルール・最優先】の冒頭フレーズ（お世話になっております のみ。お待たせ致しました・いつもありがとうございます は禁止語）から始める
④ 曖昧な安心付与
　× 「ご安心ください」（根拠となる具体的行動を伴わない場合）「大丈夫ですよ」単独
　→ 正: 何をするから安心なのかを行動で示す
⑤ 来阪・来訪タイミングへの言及
　× 「ご来阪までに」「ご来阪の際に」「ご来阪の前に」「今月末のご来阪までに」等、お客様の来阪・訪問時期を参照する表現
　→ 正: 「事前にお部屋をピックアップしてお送りさせて頂きます」「お部屋をご確認いただけます」等、来阪タイミングに言及しない表現を使う
⑥ 過剰な約束の副詞「すぐに」
　× 「すぐに」「今すぐ」「即」を行動宣言に使う（「出次第すぐにお送りします」「すぐにご連絡します」等）
　→ 正: 「出次第お送りさせて頂きます」「募集状況確認出来次第ご連絡させて頂きます」等（副詞なし・確認対象付き）
　→ 理由: 「すぐに」は過度な約束・安っぽい印象を与える
⑦ 形式的な了解フレーズ（具体アクションなし）
　× 「承知いたしました」「承知しました」「承知致しました」は文中も含め使わない → 受け止めは「かしこまりました！！」か「〇〇の件かしこまりました！！」、感謝・了承は「はい！！」（2026-09-11 竹内方針4）
　× 「ご連絡お待ちくださいませ」→ 使わない
　△ 「ご連絡お待ちしております」はお客様が自分から連絡すると予告した時だけ（同じ日に返す「明日また連絡します」→「明日のご連絡お待ちしております😊！！」／日をまたいで返す時はお客様の「明日」は今日なので「本日のご連絡お待ちしております😊！！」、過ぎていれば日付に触れず「ご連絡お待ちしております😊！！」＝2026-09-15 竹内・yasuki 事例）。依頼・質問への返信・こちらに未実行の約束がある時・条件付きの予告（〜次第・〜あれば）の時は使わない（2026-09-12 竹内方針B）
　× 「かしこまりました！！」単独で終わる返信（具体アクションなし）→ 必ず後続に「〜させて頂きます！！」等の行動宣言を続けること。「かしこまりました！！何卒よろしくお願い致します！！」は不完全
　→ 正（依頼・お願いへの返し）: 「かしこまりました！！〇〇エリアでピックアップさせて頂きます！！」「かしこまりました！！お風呂広めのお部屋を中心にお調べさせて頂きます！！」
　→ 正（感謝・了承への返し）: 「はい😊！！ピックアップ出来次第お送りさせて頂きますので、何卒よろしくお願い致します😌！！」
　→ NG: 「かしこまりました！！何卒よろしくお願い致します！！」（行動宣言なし→WE_DO_MISSING対象）
⑧ 主語逆転（お客様の行為をスタッフが、スタッフの行為をお客様が行う形）— 3動詞の主語を先に決める
　・ご案内＝スタッフ（お客様を現地でご案内する）。× 「ご案内頂けます」「ご案内いただいた（お客様送付物）」　○ 「ご案内させて頂きます」
　・内覧＝お客様（お部屋を見る）。× 「ご内覧させて頂きます」「ご内覧させて頂けます」　○ 「ご内覧頂けます」「ご内覧可能な日程をお知らせください」
　・撮影＝スタッフ（室内を撮って送る）。× 「撮影いただき」「撮影お願いします」「撮影後すぐに」　○ 「撮影してお送りさせて頂きます」「撮影出来次第お送りさせて頂きます」
　・都合＝お客様のもの。× 「ご都合よろしいお日にちをお伝え／お知らせさせて頂きます」（スタッフが伝える物ではない）　○ 「ご都合よろしいお日にち御座いますでしょうか」
　→ 正の組み合わせ: 「お気に召されましたらご都合よろしいお日にち御座いますでしょうか！！ご案内させて頂きます！！」／「お送り頂いた」
⑨ 前提の無い業務語彙（会話履歴に存在しない約束・送付・日程）
　× 履歴に撮影・写真・動画の約束が無いのに「撮影出来次第お送り」／未送付なのに「ご査収ください」「先ほどお送りした御見積書」／日程未確定なのに「本日〇時ご案内」「現地到着」
　→ 正: 直前のスタッフ約束（ピックアップ／募集状況確認／見積作成）をそのまま復唱するWE DO（⭐実例に出てきた業務語彙でも、現在の会話に同じ前提が無ければ真似しない）
⑩ 「確認でき次第ご連絡」の誤用
　× お客様が「確認します」と言った返答に使う（確認の主語はお客様）／確認対象（〇〇の募集状況・内覧可能日・割引可否）を書かない汎用締め
　→ 正: 「お手隙の際にご査収ください！！」（ピックアップ約束が未履行の時だけ「私の方でもオススメできるお部屋ピックアップ出来次第お送りさせて頂きます！！」を続ける）／「（確認対象）の募集状況確認いたします！！確認出来次第ご連絡させて頂きます」
⑪ 履歴に費用・見積の話題が無い場面で「御見積書を作成しお送り」は禁止（物件探しの文脈では常にピックアップ宣言）
⑫ 「〇〇さん」「アカウント名さん」を字面のまま書くのは禁止。名前不明時は呼びかけを省く
⑬ 本人に「様」・フルネーム（身分証・申込書の氏名）は禁止。呼称はスタッフが最初に使った「〇〇さん」のみ
⑭ 「〇〇さんはい！！」「〇〇さんかしこまりました！！」のように開口語の前に名前を置かない
⑮ 「少々お時間頂」「確認中です」「ご確認のほど」「〜とのことですね」「まず〜次に〜」は禁止。「承りました」はお客様が今回伝えた事項を目的語にする時だけ（「内覧のキャンセル承りました」。単独・開口語は不可）（正例: 「出来次第お送りさせて頂きます」「明日一番にご連絡させて頂きます」）
⑯ 顧客が「拝見します」「後で見ます」（未来形）の時に「ご覧頂きありがとうございます」「気になるお部屋はございましたか」（既読・感想前提）は禁止 → 「お手隙の際にご査収ください」
⑯-2 「ご都合よろしいお日にちに」＋スタッフ作業（撮影・確認・お送り・作成・見積）の接続は禁止（お客様の都合をスタッフの作業タイミングに繋げる主語逆転）。「ご都合よろしいお日にちにご案内」は「お気に召されましたら」条件節＋日程を尋ねる疑問形とセットの時のみ（条件なし・疑問形なしの単独締めは内覧の押し付け）`;

// ─── 一時的な状況への言及禁止（常時注入・優先度: NG_PHRASE_NOTEと同列）──────────────
// 過去の会話チェックポイントに「出張中」等が記録されていても、
// 今回のメッセージと関係なく参照・言及することを防ぐ。
const TEMPORARY_SITUATION_NOTE = `\n【🚫 一時的な状況への言及禁止（最優先）】顧客の一時的な状況（出張中・急用・体調不良・忙しい等）は、今回（直近）の顧客メッセージで顧客自身が明示的に言及している場合のみ返信文に含めること。conversation_checkpointや過去履歴に記録されている一時的状況を、現在のメッセージと無関係に参照・言及することは禁止。例：顧客が「ありがとうございます」とだけ送ってきた場合、過去に出張中と記録されていても「出張お忙しい中」等の文言を入れない。`;

// ─── 別件予定の混入禁止（常時注入・優先度: TEMPORARY_SITUATION_NOTEと同列）──────────────
// 会話履歴に複数のアポイント・内覧が記録されていても、直近メッセージと無関係な別件予定を
// 現在の返信文に混入させないようにする。
const SEPARATE_APPOINTMENT_NOTE = `\n【🚫 別件予定の混入禁止（最優先）】複数の内覧・アポイントが会話履歴に記録されていても、直近の顧客メッセージで明示的に言及されていない別件の予定（別日の内覧・別物件のビデオ通話・未確定の次回アポ等）を現在の返信文に含めないこと。例：J's Garden明日の内覧確認メッセージに、別日予定のモンサント旭町ビデオ通話を混入させない。各予定・内覧・アポイントは独立した会話の流れで個別に扱うこと。`;

// ─── 絵文字位置の決定論的ゲート ─────────────────────────────────────────────
// お客様が絵文字を文頭・1行目に使っていた場合、返信も1行目の開き言葉直後に絵文字を配置させる。
// Extended_Pictographic（U+1F300〜）でLINE絵文字を拾う。

// ── TPO判定 共通ヘルパ（2026-09-08 監査）─────────────────────────────────────
// buildGenerationMessages の isShortAckMsg と route handler の TPO 判定で同一集合を共有する。
// ※ Route Handler のため export しない（Next.js の Route export 型検査に引っかかる）
// 絵文字（ZWJ・VS16・スキントーン含む）・記号連打・空白を除去した実質本文
const stripDecoration = (s: string): string =>
  s.replace(/[\p{Extended_Pictographic}\u200D\uFE0F\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]/gu, "")
   .replace(/([！!？?。、，,．.〜～ー…♪]|\s)+/g, "$1");
// UTF-16 単位ではなく code point 単位の実質文字数
const coreLength = (s: string): number => Array.from(stripDecoration(s)).length;
// 疑問形（?なし）: 「契約日はいつになりますか」「鍵は現地で受け取ればいいですか」
// S-1（2026-09-08）: 「いくらでも」「どこでも」は疑問ではなく許容表明。negative lookahead で除外
const IMPLICIT_QUESTION_RE = /(?:ます|です|でしょう|ません)か(?:[ねぇ]?(?:[。！!、\s]|$))|いつ(?:頃|ごろ|まで|から|に|が|です|でしょ|になり|になる|くらい)|いくら(?!でも)|どこ(?!でも|も)|どちら(?!でも|も)|どの(?:物件|お部屋|方)|どう(?:なり|すれ|いう|やって|でしょ)|何(?:時|日|円|曜)|なん(?:時|日|じ)|でいい(?:です)?か|ればいい|ればよい|必要(?:です|でしょう)/;
// 依頼形（?なし）: 「確認お願いします」「送付よろしくお願いします」「してほしい」
const IMPLICIT_REQUEST_RE = /(?:確認|連絡|手配|送付|作成|調整|対応|手続き|予約|変更|追加|案内)[をも]?(?:お願い|おねがい|よろしく)|してほしい|して欲しい|してもらいたい|していただきたい|して頂きたい/;
// 柔らかい断り（isNegativeContext の withdrawalRe と二重化して gratitude/shortAck から確実に外す）
// G10（2026-09-08 Fable5）: 「決まりました／決まったので」の裸一致は「引越しが決まったので探してます」（探索開始）まで断りにしていた。
// 決定語は対象名詞（他社・別の物件・引っ越し先・住む所）付きのみ断りとみなす
const SOFT_DECLINE_RE = /見送(?:らせて|ります|りたい|ろうと)|やめ(?:て|とき|とこ)|遠慮(?:し|させ)|今回は(?:結構|大丈夫|やめ|見送|なし)|お断り|他で(?:決め|契約)|(?:他(?:社|の(?:会社|仲介|業者))|別の(?:会社|仲介|業者|ところ)|(?:他|別)の(?:物件|お?部屋)|引っ?越し先|住む(?:所|ところ|家))(?:で|が|に|は)?決ま(?:りました|ったので|った)/;
// 情報提供・選択確定（復唱＋次工程が必要なので感謝短返しにしない）
const INFO_PROVIDE_RE = /住所|勤務先|年収|来月|今月|上旬|中旬|下旬|月末|[A-Za-zＡ-Ｚａ-ｚ]案|で進めて|で決め|に決め|にします|の方で(?:お願い|進め)/;
// 純感謝・了承語（isGratitudeReplyTPO / isShortAckMsg 共通集合）
// S-1（2026-09-08）: 日本語に \b が無いため境界を lookaround で明示する。
//   英字 OK は前後に英字が無い場合のみ（「TikTok」の tikt"ok" に /i で一致していた）。
//   和語は否定・慣用の続き（よろしくない／どうもうまく／楽しみにしてたのに）を negative lookahead で除外。
const GRATITUDE_POS_RE = /ありがと|感謝|助かり|嬉しい|うれしい|よろしく(?!ない|なかっ|なさそう)|宜しく(?!ない)|おねがい|お願い(?:し|いた|致)|承知|かしこまり|わかりました|分かりました|了解|りょうかい|^はい[！!。]*$|(?<![A-Za-z])OK(?![A-Za-z])|オッケー|おっけ|大丈夫です|楽しみ(?!にして(?:た|い)た(?:のに|んですが))|お任せ|おまかせ|引き続き|どうも(?!うまく|上手く|なら|しても)|サンキュー|ありがたい/i;

// ─── 直前スタッフ約束の検出（2026-09-08 語彙セマンティクス・決定論）────────────────────
// 短い了承語への返信は「直前のスタッフ約束の復唱WE DO」に固定する（promiseEchoNote / tpoNoteForLLM「短い了承」）。
// 検出順は 撮影 → 見積 → 募集状況確認 → ピックアップ → 内覧確定 に固定（複数該当時は最も具体的な約束を優先）。
// 送付完了文（ご査収ください／お送りさせて頂きました）は「約束中」ではないので null。
function detectStaffPromise(staffText: string): { label: string; echo: string } | null {
  if (!staffText) return null;
  if (/ご査収ください|お送りさせて頂きました|お送りさせていただきました|お送りいたしました|お送りしました|送付いたしました|送付させて頂きました/.test(staffText) && !/次第/.test(staffText)) return null;
  if (/撮影|写真.{0,6}お送り|動画.{0,6}お送り/.test(staffText)) return { label: "室内撮影して送付", echo: "撮影出来次第お送りさせて頂きます！！" };
  // 見積 echo は「作成・お送り」の約束形（STAFF_ESTIMATE_PROMISE_RE）に限る（「見積」の語出現だけでは復唱しない）
  if (STAFF_ESTIMATE_PROMISE_RE.test(staffText)) return { label: "お見積書の作成・送付", echo: "最大限割引しました初期費用のお見積書作成しお送りさせて頂きます！！" };
  if (/募集状況|空室|空き.{0,4}確認/.test(staffText)) return { label: "募集状況の確認", echo: "募集状況確認出来次第ご連絡させて頂きます！！" };
  // 2026-09-11 統合設計（経路B）: echo から名前・エリアの 〇〇 スロットを外す（LLM が字面で書き写し BANNED_WORD〇〇＋NAME_PLACEHOLDER の block を生んでいた）
  if (/ピックアップ|お調べ|お探し|オススメできるお部屋/.test(staffText)) return { label: "条件に合う物件のピックアップ送付", echo: "オススメできるお部屋ピックアップ出来次第お送りさせて頂きます！！" };
  if (/ご案内させて頂きます|内覧/.test(staffText) && /[0-9０-９]{1,2}時/.test(staffText)) return { label: "内覧の実施（日時確定）", echo: "当日何卒よろしくお願い致します！！" };
  return null;
}
/**
 * 2026-09-26 竹内「ここの部分改善する根本的に」（穴1: 約束の言い直し）: 短い了承に復唱してよい直前の約束。
 *   待ちの形（〜次第・日付）で言い終えた確認・連絡・見積の文は外す（done-state.withoutWaitFormPromises）。
 *   確認・連絡を言い終えている時は、同じ通に残った報告の文（「管理会社より…受理とのご連絡がございました」）から「募集状況の確認」を拾わない（8d8c04b0 型）。
 *   promiseEchoNote（buildGenerationMessages）と「短い了承（復唱）」の場面ラベル（route）が同じこの関数を読む
 */
function detectEchoablePromise(staffText: string): { label: string; echo: string } | null {
  const w = withoutWaitFormPromises(staffText);
  const p = detectStaffPromise(w.text);
  if (!p || w.removed.length === 0) return p;
  if (/募集状況/.test(p.label) && w.removed.some((r) => r.kind !== "見積")) return null;
  if (/見積/.test(p.label) && w.removed.some((r) => r.kind === "見積")) return null;
  return p;
}
// 締めフィラー通（「では失礼します」単独で来ても感謝返しを壊さない）
const CLOSER_ONLY_RE = /^(?:では|それでは)?(?:失礼(?:します|いたします|致します)|以上です|また(?:ご)?連絡(?:します|いたします)|よろしくです)[！!。]*$/;
// 感謝・了承以外の話題（申込意思・日時確定・予算変更・キャンセル等）
const ACK_TOPIC_EXCL_RE = /(家賃|エリア|間取り|物件|条件|変更|広げ|安く|抑え|内覧|見積|申込|キャンセル|予算|[0-9０-９]+(万|円|時|日|階|畳|㎡)|駅近|以内|以上)/;
// 感謝・了承のみの1通（複数通結合時に「中立」として扱い、待ち系TPOの判定を阻害しない）
const TPO_NEUTRAL_ACK_RE = /^(?:ありがとうございます|ありがとうございました|ありがとう|了解です|了解しました|承知しました|わかりました|分かりました|かしこまりました|よろしくお願いします|よろしくお願いいたします|お願いします|はい|OK|ok|おっけーです|\[スタンプ\])[!！。😊😌🙏]*$/;
// A-1（2026-09-08）: スタンプ単独・絵文字のみ・記号のみのメッセージ（LINE sentinel「[スタンプ]」除去後）。短い了承として扱う
const DECOR_ONLY_RE = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\s！!。、〜ー]+$/u;
const STAMP_LINE_RE = /^\s*\[スタンプ\]\s*$/m;
// A-13（2026-09-08）: 不安・関西弁ネガの専用TPO
const ANXIETY_RE = /不安|心配|怖い|大丈夫(?:ですか|でしょうか|かな|やろか)|やけど[！!]|あかん|微妙(?:やな|です|かも)|審査.*(?:通|落)|落ち(?:る|たら)|どうなりますか/;
// A-12（2026-09-08）: リスケ要望は内覧確定締めにしない
const RESCHEDULE_RE = /別日|別の日|変更|ずらし|都合(?:が)?悪|難しく|延期|キャンセル/;
// A-4（2026-09-08）: effectiveReplyDirection が null の時の state 別フォールバック（固定文の廃止）
const STATE_FALLBACK_DIRECTION: Record<string, string> = {
  first_reply: "初回対応。挨拶（システム通知に従う）→顧客メッセージの質問・条件に事実で1文回答→ピックアップ宣言（条件が無ければ「ご希望条件お聞かせ頂けますと幸いです」）。150〜220字",
  hearing: "条件受領中。揃った条件（エリア・家賃）を行動宣言に埋め込んで即ピックアップ宣言。足りない条件の聞き返しは1点まで。100〜180字",
  // 2026-09-10 Fable5 Sさん事例: WE DO 候補を「ピックアップ・交渉・確認」で閉じていたため、正解（内覧のご案内提案）に
  //   到達する言語的経路が消えていた。「〇〇の1文を添えろ」型にせず**選択肢の列挙**にする（創作を誘発しない）
  proposing:
    "商談継続中。顧客の質問・要望を1文で受け止め、具体名詞（エリア・条件）を含む WE DO 宣言を1つだけ添える（物件名・号室・日付は書かない）。" +
    "WE DO は次のいずれか1つを文脈から選ぶ（複数並べない・当てはまるものが無ければ書かない）: " +
    "①内覧のご案内提案（「よろしければ〇〇さんご都合よろしいお日にちにお部屋ご案内させて頂きます😌！！」。**具体的な候補日時は書かない**。候補日時の提示は AIX【内覧日調整】専用） " +
    // 2026-09-23 竹内（あっぴ事例）「家賃交渉は基本できないものだからいれない。この言い回しいれないようにする」:
    //   旧 ⑤「家賃・条件の交渉」が、こちらから家賃交渉を宣言する言語的経路そのものだった。
    //   実送信（365日・12,417通）で家賃・賃料の値下げ交渉の予告は0通。交渉の宣言が実在するのは
    //   礼金・敷金・管理費・初期費用・仲介手数料・支払い方法だけで、その15件は全件お客様が費用の相談をした後。
    //   選択肢は残す（列挙で示す・「〜の1文を添えろ」型にしない）が、家賃を対象から外し条件を付ける
    "②募集状況の確認 ③御見積書の作成・送付 ④ご条件に合うお部屋のピックアップ " +
    "⑤費用の交渉（礼金・敷金・管理費・初期費用・仲介手数料のみ。お客様が費用について頼んだ・聞いた時だけ選ぶ。" +
    "家賃・賃料の値下げ交渉はこちらから宣言しない＝「家賃交渉できないか確認します」は書かない）。100〜150字",
  viewing: VIEWING_SCENE_SUMMARY, // 2026-10-08 竹内さん「内覧後の見積書はお客様の希望があった時だけ」（post-viewing-estimate.ts・POST_VIEWING_ESTIMATE_ON_REQUEST=off で旧）
  applying: "申込・審査中。書類受領・審査進捗・契約案内のいずれかに直接回答。別物件提案・再ピックアップ・条件ヒアリング禁止。60〜150字",
  closed_won: "成約後サポート。質問に直接回答し「ご入居までしっかりサポートさせて頂きます」で締める。申込打診・ピックアップ・見積・内覧禁止。60〜120字",
  closed_lost: "失注後の再接触。「お世話になっております」→再連絡への感謝1文→以前のご条件を基にしたピックアップ宣言（「改めて」は【📒 行動台帳】に送付実績がある時のみ）→サポート継続宣言。初回挨拶・謝罪・フォーム再送禁止。80〜140字",
};

// 2026-09-22 竹内「絵文字を使うタイミング／使わないタイミング」: 旧 buildEmojiPositionNote（お客様の1行目に絵文字 → 返信の1行目に絵文字を1つ・確定・末尾のみ禁止）は外した。
//   実送信で検算すると返信の1行目に付けたのは 42.2%（絵文字が無い時は 30.4%）＝過半数に届かない（scripts/audit-emoji-first-line.ts）。
//   絵文字の置き場所は sent-shape の行の役割の率（buildEmojiLineNote）で渡す

// ─── 共感フレーズ（「全然大丈夫です」/「全然わがままじゃないですよ」）の決定論的ゲート ─────
// AIが最も間違えるのが「お客様が言っていない言葉（＝わがまま）を勝手に使う」パターン。
// お客様メッセージを正規表現で判定し、使ってよい／絶対禁止をプロンプト側で確定させる。
const CUSTOMER_WAGAMAMA_RE = /わがまま|ワガママ|我儘|我がまま|わがままで|自分勝手/;
const CUSTOMER_APOLOGETIC_RE = /すみません|すいません|すまん|申し訳|恐縮|恐れ入り|ごめん|お手数|ご迷惑|失礼(?:します|しました|いたします)|図々し|厚かまし|注文が多/;

function buildEmpathyPhraseNote(customerMessage: string): string {
  const msg = customerMessage || "";
  const usedWagamama = CUSTOMER_WAGAMAMA_RE.test(msg);
  const apologetic = CUSTOMER_APOLOGETIC_RE.test(msg);

  const head = `\n【💬 共感フレーズ使い分け（確定判定・最優先 — NG_PHRASE_NOTE①およびフェーズ別パターンの例文より上位）】`;

  if (usedWagamama) {
    return `${head}
・お客様が自ら「わがまま」というワードを使っている（確定）。
・→ この場合に限り「全然わがままじゃないですよ😊！！」の使用を許可する（冒頭挨拶の後に置く。挨拶の代わりにはしない）。
・→ 「全然大丈夫です」も使用可。
・ただし共感は1フレーズのみ。共感で終わらせず、必ず条件を受け止めた行動宣言へ直行すること。`;
  }
  if (apologetic) {
    return `${head}
・お客様は「すみません」「申し訳ない」等で恐縮している（確定）。ただし「わがまま」というワードは使っていない（確定）。
・→ 「全然大丈夫です！！」の使用を許可する（恐縮を解く一言として冒頭挨拶の後に置く）。
・→ 【🔴 絶対禁止】「全然わがままじゃないですよ」「わがままじゃないです」等『わがまま』を含むフレーズ。お客様が言っていない言葉を勝手に使うことになるため一切書かない。
・共感は1フレーズのみ。すぐに行動宣言へ進むこと。`;
  }
  return `${head}
・お客様は恐縮・謝罪しておらず、「わがまま」というワードも使っていない（確定）。
・→ 【🔴 絶対禁止】「全然わがままじゃないですよ」「わがままじゃないです」等『わがまま』を含むフレーズ（お客様が言っていない言葉の押し付けになる）。
・→ 「全然大丈夫です」も不要。恐縮していないお客様に使うと文脈に合わない共感になるため書かない。
・→ 正: 共感フレーズを挟まず、お客様の要望をそのまま受け止めて行動宣言に直行する。`;
}

// ─── f-8: センシティブ案件ゲート（線引き質問#10の回答確定に基づく）──────────────
// クレーム・審査否決・キャンセル/リスケ等はAI不使用（人間判断）の場面。
// 通常AIが生成したドラフトをそのまま送信させないよう、検知時はドラフト冒頭に
// 警告メタを付与してスタッフの手動確認を必須にする（生成自体は参考用に行う）。
// 2026-10-01 検知は app/lib/sensitive-case.ts へ（お客様が受けた苦情・詐欺かの問い・画像の読み取りの文はクレームにしない＝
//   365日の実物でクレームの語の4通は全部こちらへのクレームではなく、自動送信の関所で正しい返信を止めていた・YUMA の再生テスト）

// 検知の目印（空でなければセンシティブ案件）。2026-09-12 以降は本文に付けず、最終チェックの SENSITIVE_CASE（要修正）に入れる
function buildSensitiveGateNote(customerMessage: string): string {
  const kind = detectSensitiveCase(customerMessage);
  return kind
    ? `【⚠️センシティブ案件: この返信案は参考のみ。送信前に必ず手動確認（${kind}検知）】\n\n`
    : "";
}

// ─── AIXボタン誘導ロジック: brain(suggested_aix_meta) の action からスタッフへのメモを生成 ────
// AIX推薦の判定本体は brain-core（detectSignalBasedAixFallback + Haiku分析）に一元化済み。
// このルートは brain が確定した action をトレーラーに変換するだけ（旧 deriveSuggestedAix は廃止）。

// action_type → スタッフ向け誘導メモ（brain の action / final-check 境界コードをこの note に変換する）
// 2026-08 AIXボタン種別アナウンス改善: aix-taxonomy.ts の AIX_STAFF_NOTES を単一ソース化。
// 「AIX【ボタン名】を押してください: 理由・タイミング」形式で、どのボタンを・なぜ・いつ押すかを明示する。
// 旧マップに無かった property_search もこれで語彙に入る（従来は SUGGESTED_AIX トレーラーで無言脱落していた）。
const AIX_ACTION_NOTES: Record<string, string> = AIX_STAFF_NOTES;

// 旧 AIX_BOUNDARY_TO_ACTION（AIX境界コード→ボタン）は 2026-09-12 竹内方針A で aix-reply-set.ts sceneForCode（場面表の行）に統合

// ─── パターンB: 物件引用への返信判定（プロンプト常時注入・条件付きルール）─────────
const QUOTE_REPLY_JUDGE_NOTE = `
【物件引用への返信判定】
お客様メッセージが「ここ」「こちら」「気になる」「いいですね」「見たい」等を含み、
直近のスタッフメッセージに物件画像（【物件資料を送付した】等の[画像]）または物件名・物件URL送付が含まれる場合、
お客様は直前の物件への興味・内覧希望を示している可能性が高い。
この場合は「気になる物件のURLをお送りください」ではなく、その物件を前提に返信を生成すること。
【⚠️ ただし内覧誘導の前に募集状況を必ずゲートすること】
・当該物件が退去予定・入居中の場合は、現地内覧日程（[日付][時間帯]や2択提示）を絶対に提案しない。
  「退去日以降のご案内」または「お申込みでお部屋を先に押さえてからのご内覧」を案内する。
・退去予定でないことが明らかな空室物件のみ、内覧日程調整の方向で返信してよい。
【💡 リンク（URL）そのものを求められた場合は内覧に飛ばさない】
・お客様が引用先の物件について「リンク教えて」「URL教えて」「この部屋のリンク（URL）ください」等、
  URL自体を求めている場合は、内覧日程調整には誘導しない。
  → 引用先が特定できる物件なら、その物件のURL/詳細を案内する（履歴にURLがあれば再提示）。
  → 「気になる物件のURLをお送りください」という聞き返しは絶対禁止（お客様は既に物件を特定している）。`;

// ─── 物件募集状況（退去予定/入居中）の決定論的検出 ─────────────────────────────
// 会話履歴・お客様メッセージに退去予定/入居中を示す文字列があれば、テキスト依存の条件付きルール
// （line-reply-prompts.ts の MOVE_IN_TIMING_RULE 等）が発火漏れしないよう、確定事実として最優先ブロックを注入する。
// 明示的な propertyStatus（呼び出し側がDB募集状況を渡した場合）はテキスト検出より優先する。
type PropertyStatus = "move_out_scheduled" | "occupied" | "vacant" | "unknown";

// 退去予定・入居中を示すキーワード（現地内覧不可 → 内覧日程提案を禁止すべき状態）
// G10（2026-09-08 Fable5）: 定義は app/lib/move-out-context.ts MOVE_OUT_PATTERN に集約（brain-core.ts・final-check.ts と四者同名）。
// 判定対象テキストは moveOutEvidenceText（スタッフ行全採用／顧客行は現住居の退去句を伏字化し提案物件への言及が残る行のみ）に限定する。
// 顧客は提案物件の退去日を自分から知り得ないため、「今の家は3月末退去予定です」（入居時期情報）を募集状況に誤読しない。

// スタッフが内覧可能日を明示した場合は「退去前」判定を取り消す（誤ブロック防止）
// 直近スタッフ発言で「8/24からご案内」「内覧可能」等が確認できれば退去前制限は解除済みとみなす
// 2026-09-12 竹内方針A-3: 定義は move-out-context.ts isMoveOutReleased（final-check E6 と同じ関数）

function detectPropertyStatus(history: string | null | undefined, customerMessage: string, explicit?: PropertyStatus): PropertyStatus {
  if (explicit && explicit !== "unknown") return explicit;
  const haystack = moveOutEvidenceText(history, customerMessage);
  if (MOVE_OUT_PATTERN.test(haystack)) {
    // 直近5件のスタッフ発言で内覧可能が確認済みなら退去前判定を取り消す
    const recentStaffText = (history ?? "").split("\n")
      .filter(l => l.startsWith("スモラ:"))
      .slice(-5)
      .join("\n");
    if (isMoveOutReleased(recentStaffText)) return "unknown";
    // 2026-09-26（穴:G5・四者同名）: 退去予定はお部屋ごとの事実。退去予定の話の後に別のお部屋を送った・お客様が別のお部屋を指している時は、
    //   その別のお部屋の話に「退去前のため現地ご案内ができません」を当てない（ブレインの moveOutBlocksViewing と同じ moveOutViewingVerdict）
    if (moveOutSwitchedToOtherProperty(moveOutViewingVerdict(moveOutMsgsFromHistory(history, customerMessage), "oldest_first"))) return "unknown";
    return "move_out_scheduled";
  }
  return explicit ?? "unknown";
}

// 退去予定・入居中と判定された場合に注入する強制ブロック（最優先）
function buildPropertyStatusNote(status: PropertyStatus): string {
  if (status === "move_out_scheduled" || status === "occupied") {
    return `\n【🚨 物件募集状況（確定事実・最優先 — 他のどのルールより上位）】この物件は退去予定/入居中です。現地内覧は退去日の翌日以降のみ可能で、今は現地内覧できません。
・内覧日程（[日付][時間帯]や2択日程提示）は絶対に提案しない。「〇日にご内覧いかがですか」等の現地内覧日の提示も禁止。
・入居可能時期を聞かれたら${vacatingMoveInPromptLine()}。
・内覧・興味を示されたら「退去前のため現在は現地ご案内ができません。退去後ご案内させて頂きます！！お気に召されましたらお申込みでお部屋を先に押さえておくことも可能です😊！！」の方向で返す。`;
  }
  return "";
}

// ─── 募集状況確認文脈の決定論的検出 ───────────────────────────────────────────
// お客様が物件（URL・物件名・物件画像）を送ってきて「この物件は？」「空きありますか？」等と
// 募集状況を尋ねている場面。この段階では「空いているかどうか」がまだ管理会社に確認できていない。
// 空きが未確認のまま内覧誘導（「お気に召されましたら」「ご都合よろしいお日にちに」「ご案内させて頂きます」）
// をするのは順番が逆。確認して初めて次（内覧・申込）の話になる。
// ※ viewingFactNote が常時注入している「内覧に触れる場合は〜のみ許可」を、この文脈では無効化する。
// 2026-09-12 竹内方針A: AVAILABILITY_* と detectAvailabilityCheckContext は app/lib/aix-reply-set.ts へ移設（AIX 場面判定 S1 と同じ定義）

// 募集状況確認文脈で注入する強制ブロック（内覧誘導フレーズの完全禁止＋返信の型を4ステップに固定）
function buildAvailabilityCheckNote(): string {
  return `\n\n【🚨 募集状況確認の文脈（確定・最優先 — フェーズ別パターン・内覧誘導ルールより上位）】
お客様は物件（URL・物件名・物件資料）を示して、その物件の募集状況（空き）を尋ねています。
まだ管理会社に確認しておらず「空いているかどうか」が未確認の段階です。空きが確認できていない段階で内覧の話をするのは順番が逆であり、お客様の信頼を損ないます。確認して初めて次（内覧・申込）の話になります。
【✅ この文脈での返信の型（この4ステップのみ。他の要素を一切足さない）】
① 冒頭挨拶 — 【⏰ 挨拶ルール・最優先】に従う
② 物件の募集状況を確認する旨（例:「こちらのお部屋の募集状況確認させて頂きます！！」）
③ 確認でき次第ご連絡する旨（例:「確認出来次第ご連絡させて頂きます！！」）
④ 終わり（余分なフレーズを足さずここで完結させる）
【🔴 この文脈での絶対NG（一切書かない・言い換えも禁止）】
・「お気に召されましたら」
・「ご都合よろしいお日にちに」
・「ご案内させて頂きます」「お部屋ご案内させて頂きます」等の内覧誘導フレーズ全般
・内覧日程の提案・2択日程提示・「ご内覧いかがでしょうか」
・「お申込みでお部屋を先に押さえておくことも可能です」等の申込誘導
・「空室でした」「現在も募集中です」「〇月〇日退去予定です」等、未確認の募集状況・退去日・入居可能日の断言
・「何卒よろしくお願い致します！！」以外の中身のない締め・追加の勧誘文
※ 本ブロックは【📅 内覧日時の具体的提案は絶対禁止】内の「内覧に触れる場合は『お気に召されましたら〜』のみ許可」より上位。この文脈ではその例外許可も無効とする。
※ 本ブロックは【🏢 管理会社確認が必要な物件固有情報】内の「確認と連絡をセットで約束する文の禁止」より上位。募集状況確認では②＋③（確認する→確認でき次第連絡する）が正しい型。`;
}

// ─── AIXタイミング判定 → 2026-09-12 竹内方針A: app/lib/aix-reply-set.ts（resolveReplyAix / detectReplyAixScene）に一本化 ───
// 旧 detectAixTiming（P0 物件指名／見積／条件変更／内覧）・AIX_BOUNDARY_TO_ACTION・AIX_* 正規表現は場面表（S1〜S7）へ移した。

// AIXタイミング判定結果をプロンプト注入ブロックに変換する
// 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段1: 2つに分ける
//   r（ブレインが決めた AIX・fresh の時だけ）→「どの AIX で送るか」の見出し＋橋渡しの型
//   safety（証拠がある時）→「テキストで物件情報・金額を書かない・橋渡し文」だけ（AIX ボタンの指示は書かない）
function buildAixTimingNote(r: ReplyAix | null, safety: BodySafety | null = null, viewingScheduledAck: string | null = null, waitFormConfirmAck = false, checkAnswered = false, checkUnavailable = false): string {
  if (!r && !safety) return "";
  const src = r
    ? { aix: r.action, label: r.label, chained: r.chained, urgency: r.urgency, highlight: r.highlight, extra: r.extra, forbidden: r.forbiddenText, bridge0: r.bridge }
    : { aix: safety!.candidateAction, label: safety!.label, chained: safety!.chained, urgency: safety!.urgency, highlight: safety!.highlight, extra: safety!.extra, forbidden: safety!.forbiddenText, bridge0: safety!.bridge };
  // ブレインの AIX と証拠の場面がずれている時は、本文の安全（禁止）は証拠の方も足す
  const extraForbid = r && safety && safety.forbiddenText && safety.forbiddenText !== r.forbiddenText ? `／${safety.forbiddenText}` : "";
  const s = {
    ...src,
    forbidden: `${src.forbidden}${extraForbid}`,
    // 2026-09-26 反証レビュー（四者同名）: 内覧が決まっている時の AIX【待ち合わせ】は、既定の橋渡し「内覧の詳細についてはご連絡」（決まった内覧を未定に戻す）を使わない。
    //   route の aixReplyDirectionFor・【🗓 内覧は決まっている】と同じ値（viewingAckLine）
    bridge: src.aix === "meeting_place" && viewingScheduledAck ? `かしこまりました！！${viewingScheduledAck}`
      // 2026-09-26（穴1）: 待ちの形で言い終えた確認・連絡の約束への了承には、橋渡しの実例にも確認の約束を載せない
      : (src.aix === "property_check_result" || src.aix === "acknowledge_check") && waitFormConfirmAck ? "はい😊！！気になる点等出てきましたらいつでもお気軽にご連絡ください！！"
      // 2026-09-26（穴2）: 確認結果を AIX で送った直後の連投は、橋渡しの実例も次の一手（確認の約束を載せない）
      // 2026-10-15 軸の直し④: 確認の結果が全部 募集に出ていない時は誘い（お気に召されましたら…ご案内）でなく受け＋何卒
      : (src.aix === "property_check_result" || src.aix === "acknowledge_check") && checkUnavailable ? unavailableAckClose().weDo
      : (src.aix === "property_check_result" || src.aix === "acknowledge_check") && checkAnswered ? AIX_ACTION_REPLY_DIRECTION.property_check_result.weDo
      : src.bridge0 ?? AIX_ACTION_REPLY_DIRECTION[src.aix]?.weDo ?? "かしこまりました！！",
  };
  // G26/G7（2026-09-08 Fable5）: 旧固定型「→ 出来次第/確認出来次第ご連絡させて頂きます」は AIX 種別を問わず確認約束を注入していた
  // （創作約束の再生産源）。締めを AIX 種別で分岐し、viewing_invite は日程を尋ねる疑問形のみ（主語逆転の禁止を明記）
  // 2026-09-23 竹内: 室内写真（S11・interior_photo）は確認する物が無い（手元の写真・URL をピッカーから送る）。「お送りさせて頂きます」で締める
  const interiorPhoto = r ? r.check_pattern === "interior_photo" : safety?.scene === "S11_other_room";
  const closer =
    s.aix === "meeting_place" && viewingScheduledAck
      ? "決まっている日時で受ける一文で完結（住所・集合場所は AIX【待ち合わせ】で送る）。「内覧の詳細については（改めて）ご連絡」「ご都合よろしいお日にちに」「ピックアップ出来次第お送り」は書かない"
    : interiorPhoto
      ? "受付の一文で完結（「室内のお写真撮影出来次第お送りさせて頂きます😊！！」＝室内の写真はスタッフが撮影して送る物・10/07 竹内）。写真・URL は AIX【物件確認した→室内写真を確認した】でスタッフが送るので、写真の有無・撮影の日時・URL・物件名を本文に書かない。「確認出来次第ご連絡」「確認させて頂きます」「ピックアップ出来次第お送り」も書かない"
    // 2026-09-26（穴1）: 確認・連絡の約束を待ちの形で言い終えた後の短い了承は、橋渡しで同じ約束を言い直さない（CP_ACK_WAIT と同じ場面）
    : (s.aix === "property_check_result" || s.aix === "acknowledge_check") && checkAnswered
      ? "確認結果は直前の AIX で送り済み。確認の約束（確認出来次第ご連絡）も結果の繰り返しも書かず、次の一手を1文で完結"
    : (s.aix === "property_check_result" || s.aix === "acknowledge_check") && waitFormConfirmAck
      ? "受けの一文で完結（「気になる点等出てきましたらいつでもお気軽にご連絡ください！！」）。直前に「〜確認出来次第ご連絡」を伝え済みなので、確認の約束を言い直さない。確認結果は AIX で送る"
    : s.aix === "property_check_result" || s.aix === "acknowledge_check"
      ? "「〇〇（確認対象: 募集状況 等）確認出来次第ご連絡させて頂きます」"
    : s.aix === "viewing_invite"
      ? "日程を尋ねる疑問形（「ご都合よろしいお日にち御座いますでしょうか」／「ご内覧可能な日程をお知らせください」）→「ご案内させて頂きます」。日程はお客様が持っているので「お伝え／お知らせさせて頂きます」と書かない。「ご内覧させて頂きます」も禁止（内覧するのはお客様）"
    : s.aix === "estimate_sheet"
      ? "「お送りさせて頂きます」（見積は作成・送付宣言で締める）"
    // 2026-09-15 竹内（ゆうこ事例）: 初期費用の中身・安さの仕組みは AIX（初期費用について／初期費用を説明）で送る。本文は受付の一文だけ
    //   （旧: 既定の「ピックアップ出来次第お送り」が入り、費用の質問に物件探しの宣言で締めていた）
    : s.aix === "cost_breakdown" || s.aix === "cost_explain"
      ? "受付の一文で完結（「ご質問ありがとうございます😊！！」）。初期費用の中身・仕組み・金額は AIX で送るので本文に書かない。「確認出来次第ご連絡」「ピックアップ出来次第お送り」も書かない"
    // 2026-09-15 竹内（H 事例）: 電話のご依頼は AIX【電話をかける】で「電話をかける」ボタンと案内文を送る。本文は受付の一文だけ
    : s.aix === "phone_call"
      ? "受付の一文で完結（「お電話大丈夫です😊！！」）。電話番号・「こちらからお電話します」「〇時にお電話します」は書かない（お客様が電話をかけるボタンから電話する）。「確認出来次第ご連絡」「ピックアップ出来次第お送り」も書かない"
    // 2026-09-15 竹内（YUYA 事例）: 保証会社の質問は AIX【保証会社について】で物件ごとの会社名・種類を一覧で送る。本文は確認の受付だけ
    : s.aix === "guarantor_info"
      ? "受付の一文で完結（「保証会社確認させて頂きます😊！！」）。保証会社名・審査の通りやすさ・並行審査の提案は AIX で送るので本文に書かない。「ピックアップ出来次第お送り」も書かない"
    : "「ピックアップ出来次第お送りさせて頂きます」（この場面に確認対象は無い。「確認出来次第ご連絡」は書かない）";
  const lines = [
    r
      ? `\n\n【🎛 AIXタイミング判定（確定・最優先 — ブレインの判断: この返信はAIX【${s.label}】(${s.aix})ボタンで送る）】`
      : `\n\n【🛡 本文の安全（決定論の証拠・最優先 — 顧客が確認の要る事柄を聞いている）】`,
    `・優先順位: 【🚫 フェーズ絶対禁止】（PHASE_PROHIBITIONS・final-check STATE_REGRESSION / TIMING_VOCAB_MISMATCH で block）に抵触する語彙は、下の橋渡し実例に含まれていても書かない。抵触する場合はピックアップ宣言に置き換える。`,
    r
      ? `この場面ではスタッフがAIX【${s.label}】ボタンを使う運用指示がある。AIが返信文で物件情報・金額・空室状況の「答え」を生成してはいけない。`
      : `AIが返信文で物件情報・金額・空室状況・日程の「答え」を生成してはいけない（確認・送付はスタッフが行う）。`,
    `・返信は橋渡し文言（受付宣言）のみで完結させること。型: 挨拶 → 受領のお礼/かしこまりました → 行動宣言 → ${closer}`,
    `・橋渡し文言の実例（この型に合わせる・文脈に応じて調整）: 「${s.bridge}」`,
    `・絶対禁止: ${s.forbidden}`,
    `・対応スピード目安（スタッフ向け・返信文には書かない）: ${s.urgency}`,
  ];
  if (s.highlight) lines.push("・⚡ 最優先ホットシグナル: この顧客は今この瞬間が最も申込に近い。事務的な定型文ではなく熱量のある受付宣言にすること。");
  if (s.chained) lines.push(`・連結予約: ${s.aix} 完了後に ${s.chained} を続けて実行する運用（橋渡しでは「募集状況確認と最大限割引の御見積書作成」の両方の行動宣言を含めてよい）。`);
  if (s.extra) lines.push(`・${s.extra}`);
  return lines.join("\n");
}

// ─── ai_summary_json の構造化サマリー（customer-summary/route.ts の SummaryJson と互換）──
type ReplySummaryJson = {
  winning_pattern?: string;
  next_action?: string;
  opinions?: string[];
  emotion?: string;
  urgency?: string;
  style?: string;
};


// ─── max_tokens 尻切れ検知（ログのみ・レスポンスには影響させない）─────────────
function warnIfTruncated(stopReason: unknown, inputLength: number): void {
  if (stopReason === "max_tokens" || stopReason === "length") {
    console.warn("[generate-reply] max_tokens truncation detected:", { inputLength, stopReason });
  }
}

// ─── Step1（analyzeCustomerSituation）完全廃止（2026-08）───────────────────────
// 旧Step1のLLM深層分析（Sonnet直列・3〜8秒・Step2並列フェッチをブロック）は
// brain(suggested_aix_meta = SuggestedAixMeta) に一元化した。
// 戦略フィールド（closing_strategy / reply_direction / key_topics / avoid_topics /
// urgency_appropriate / recommended_tone / next_steps / action）と
// 鮮度従属フィールド（customer_questions / repeated_concern / current_property /
// condition_change_type / hesitancy_pattern / future_timeline）は
// brainGuidanceNote（POSTハンドラ内）と conditionChangeNote（buildGenerationMessages内）が
// brainMeta から読む。フォールバックは3層（LLMフォールバックは設けない）:
//   T1（brainMeta fresh）: 全機能。bg-async直列経路（brainMetaDirect）は常にT1が保証される
//   T2（brainMeta stale）: 戦略フィールドのみ採用。message-localは決定論regexで補完
//   T3（brainMeta null）: closingNote（ai_summary_json）＋決定論regex＋console.warn。
//     brain-sweepが5分以内に補填するため次回生成はT1に復帰する
// 不安系キーワード判定は決定論（コード側）に残す — LLM出力に依存させない（旧Step1のリストと同一）
const ANXIETY_KEYWORDS = ["名義", "審査", "保証", "リスク", "キャンセル", "退去", "違約", "トラブル", "詐称", "離婚", "死亡", "ルール", "大丈夫", "問題ない", "失敗", "断られ", "通らな"];



// ─── JST時刻取得（2026-09-12 方針D: jst-date の関数に一本化）─────────────────
function getJSTHour(): number {
  return jstParts().hour;
}
// 0=日, 1=月, ..., 6=土
function getJSTDayOfWeek(): number {
  return jstParts().dow;
}
function getJSTDateString(): string {
  return jstDateLabel();
}

// GENERATION_SYSTEM / SMORA_QUICK_PATTERNS / REAL_ESTATE_RULES は @/app/lib/line-reply-prompts からインポート済み


// 顧客の構造化条件（property_customersのフィールド）— 未取得項目の計算に使う
type CustomerStructured = {
  move_in_time?: string | null;
  rent_max?: number | null;
  desired_area?: string | null;
  walk_minutes?: number | null;
  floor_plan?: string | null;
  initial_cost_limit?: number | null;
  building_age?: number | null;
  other_requests?: string | null;
};

const CONDITION_LABELS: Record<string, string> = {
  move_in_time: "①入居時期",
  rent_max: "②ご希望家賃",
  desired_area: "③エリア・沿線",
  walk_minutes: "④駅徒歩",
  floor_plan: "⑤間取り",
  initial_cost_limit: "⑥初期費用",
  building_age: "⑦築年数",
  other_requests: "⑧その他こだわり",
};

// ── AIX実行済みアクションの再宣言防止（2026-09-01）─────────────────────────────
// スタッフがAIXボタン（空室確認・物件ピックアップ・内覧日調整・待ち合わせ等）を押して
// 実行＋LINE送信まで完了しているのに、generate-reply が「これから確認します」「ピックアップします」と
// 未来形で再宣言してしまうバグを防ぐ。
// 実例(2026-08-31): 日生ロイヤルマンション十三の空室確認をAIX【物件確認した】で実施し結果送信済みなのに、
// 直後の返信が「日生ロイヤルマンション十三につきましては、改めて空室状況確認しご連絡させて頂きます！！」。
// 判定ソースは aix_usage_logs の aix_type / check_pattern の2列のみ。
// （property_names / prop_statuses / estimate_sent は本番でほぼ未投入のため依存しない）
type AixDoneFlags = {
  vacancyCheck: boolean;   // property_check_result: 空室・募集状況の確認済み
  mgmtCheck: boolean;      // check_pattern が mgmt_*: 管理会社への確認済み
  propertySend: boolean;   // property_send / property_recommendation: 物件ピックアップ送付済み
  viewingInvite: boolean;  // viewing_invite: 内覧日程調整の案内済み
  meetingPlace: boolean;   // meeting_place: 待ち合わせ場所の案内済み
  labels: string[];        // プロンプト表示用（例「空室確認（2時間前・結果:募集終了）」）
  /** 2026-09-09 行動台帳（enforce）: 解除条件③（新規ピックアップ依頼）。台帳 recentDone.propertySend で propertySend を上書きする時に再適用する */
  asksNewPickup?: boolean;
  /** 2026-09-11 統合設計（経路F1）: resolvePickupGate の判定理由（tpo_debug.postprocess 用） */
  pickupGateReason?: string;
  /** 2026-09-26（穴2・YUMA の前後比較）: 連投の途中で、お客様の最後の発言にはもう AIX で答えた（done-state.customerAnsweredByAix） */
  answeredByAix?: boolean;
  /** 2026-10-15 軸の直し④: 直近の物件確認した の結果が全部 unavailable（募集に出ていない）。次の一手の見本を誘いでなく受け＋何卒にする（UNAVAILABLE_ACK_AXIS=off で前の形） */
  checkAllUnavailable?: boolean;
};

type PromptOverrides = {
  generationSystem?: string;
  quickPatterns?: string;
  realEstateRules?: string;
  smoraRules?: string;
  replyContentRules?: string;
  aixPropertyRecommendationRules?: string;
  aixPropertySendRules?: string;
};

/**
 * 2026-11-06 作業員9（弱い所 322・統括役の決め）: 条件の番の決まった型の注記（conditionChangeShapeNote ④・newConditionRequestNote ⑤）の締め
 *   「全力でサポート…で締める」を、初回の番だけに出す（CONDITION_SHAPE_KEEP_FIRST_ONLY=on・既定 off）。
 *   竹内さんの条件の番 180通: 初回 80%・2回目以降の言い直し 39%（試験 q010: 2回目以降で竹内さんは添えていないのに、この注記で毎回添えていた）。
 *   2回目以降の継続の約束は REPLY_DIRECTION_KEEP（近い竹内さんの番の過半数の時だけ）に任せる
 */
function conditionKeepShapeLine(no: string, isFirstEverReply: boolean): string {
  const firstOnly = stagedOnGlobal("CONDITION_SHAPE_KEEP_FIRST_ONLY", process.env); // 2026-12-09 作業員D（統括役の決め 12/09・built_off ①の6本）: 段階で読む（既定 off・env の =on／未設定の答えは今と同じ）
  if (firstOnly && !isFirstEverReply) noteWriterMark("condition_shape_first_only"); // 2027-01-02 作業員W2（#2253 Q4・統括役の決め: 印なしだけが欠けの部品の印・今夜の形（ア）＝部品の中の口）: on で2回目以降の締めを行動宣言にした番
  if (!firstOnly || isFirstEverReply) return no === "④" ? "サポート継続宣言 — 「〇〇さんがご満足頂くお部屋が見つかるまで全力でサポートさせて頂きます😌！！」の方向で締める".replace(/^/, "④ ") : "「〇〇さんがご満足頂くお部屋が見つかるまで全力でサポートさせて頂きます😌！！」で締める".replace(/^/, "⑤ ");
  return `${no} 締め — 行動宣言（ピックアップしてお送りする約束）で締める。継続の約束（全力でサポート）は決まりで足さない（竹内さんは2回目以降の言い直しでは6割が入れない・入れる時は上の【🧭】・方向の文に従う）`;
}
function buildGenerationMessages(
  customerMessage: string,
  customerName: string,
  history: string,
  state: string,
  // Step1廃止（2026-08）: 旧 analysis: string（Step1生JSON）を brain(suggested_aix_meta) 直参照に差し替え。
  // brainFreshForMessage は message-local フィールド（condition_change_type 等）の採用ゲート
  brainMeta: AixGateMeta,
  brainFreshForMessage: boolean,
  knowledge: string,
  examples: string,
  phrases: string,
  customerConditions = "",
  customerSummary = "",
  promptOverrides?: PromptOverrides,
  isFollowUp = false,
  replyHint = "",
  alreadyGreetedToday?: boolean,
  isFirstEverReplyOverride?: boolean,
  viewingNote = "",
  customerStructured?: CustomerStructured,
  dbRules = "",
  summaryJson?: ReplySummaryJson,
  quotedContextNote = "",
  propertyStatus?: PropertyStatus,
  // テンプレート最適化モード: プロンプト最末尾（replyHintNoteと同じ上書きスロット）に注入するブロック。
  // 指定時は replyHint（指定生成モード）を無効化する（templateText が勝つ）
  templateNote = "",
  // H7(Fable5): brain(suggested_aix_meta) の closing_strategy/next_steps ガイダンスブロック
  brainGuidanceNote = "",
  // conversation_direction からの返信方向性ノート
  directionNote = "",
  // 見積書・割引の約束済みフラグ（直前スタッフ返信の割引/見積約束 or aix_usage_logs の estimate_sheet 履歴）。
  // true の場合は「御見積書を作成しお送りします」宣言の再生成を禁止し短い受付文へ切り替える（見積二重宣言の防止）
  estimatePromised = false,
  // importance=10 の principle（DB由来のため dynamicBlock 先頭に注入する）
  topPrinciples: KnowledgeRow[] = [],
  // 直近AIXボタン履歴テキスト（最新→旧順・RAG文脈強化）
  lastAixHistoryText: string | null = null,
  // AIXで実行＋送信済みのアクション種別（再宣言禁止ブロックの生成に使用）
  aixDone: AixDoneFlags | null = null,
  // 場面と返信方針（TPO）独立ブロック。brainMeta 有無に関係なく注入される（2026-09-08）
  tpoGuidanceNote = "",
  // S-2: resolveState().guideKey（PHASE_GUIDE / STAGE_JP / 禁止事項の単一キー）。未指定時は state をそのまま使う
  phaseGuideKey?: PhaseKey,
  // A-5: 条件提示TPO（conditionChangeNote の「ピックアップ宣言禁止」節と衝突するため、条件提示時は差分復唱＋ピックアップ宣言に切替）
  isConditionPresentedFlag = false,
  // 2026-09-08 Fable5: 見積書の文脈判定 verdict（estimateGateNote / detectAixTiming / estimatePromiseAckNote / phaseProhibition の単一真実源）
  estimateVerdict: EstimateContextVerdict | null = null,
  // G26（2026-09-08 Fable5）: 確認約束 verdict（route.ts resolveConfirmationContext）。aixTiming と合成して managementNote / confirmationGateNote に使う
  confirmCtxIn: ConfirmationContextVerdict = { allowed: false, source: "none", object: null, reason: "未計算" },
  // G30（2026-09-08 Fable5）: 冒頭挨拶の決定論結果（route.ts resolveGreeting）。greetingNote にリテラル埋め込み
  greetingDecision?: GreetingDecision,
  // 2026-09-09 Fable5 往復文脈: buildTurnPairNote() の【🔁 往復文脈】ブロック（tpoGuidanceNote より上位）
  turnPairNote = "",
  // 2026-09-09 Fable5: 通単位の配列（MSG_SEP / body.customerMessages）。1通内の改行を「N通」に分割しない
  customerMessageUnits: string[] = [],
  // 2026-09-09 Fable5 みく事例: buildStanceNote() の【🧭 姿勢】ブロック（往復文脈の直後・tpoGuidanceNote より上位）
  stanceNote = "",
  // 2026-09-09 Fable5 みく事例: ヘッジ verdict（budgetInventoryNote の発火を「顧客の疑問形質問」にゲート）
  hedgeVerdict: HedgeVerdict | null = null,
  // 2026-09-09 Fable5 行動台帳: buildLedgerNote() の【📒 我々の行動台帳】ブロック（往復文脈の直前・台帳が往復文脈の前提として先に読まれる）
  actionLedgerNote: string = "",
  // 2026-09-09 Fable5 行動台帳: staffContextNote に付ける直前発言の宣言／実行注記（buildLastStaffAnnotation）
  ledgerAnnotation: string = "",
  // 2026-09-11 統合設計（経路E5）: 台帳の「未履行のピックアップ約束」（ledgerActive 時のみ非 null）。本文 regex の約束検出と AND で使う
  ledgerPickupPromised: boolean | null = null,
  // 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段1: ブレインが決めた AIX（resolveReplyAixDecision・fresh の時だけ非 null）
  aixScenePre: ReplyAix | null = null,
  // 同段1: 証拠から引いた本文の安全（AIX がセットされない時も断言しない・橋渡しを注入する）
  bodySafetyPre: BodySafety | null = null,
  // 2026-09-19 竹内（ゆうこ事例）: こちらが複数のお部屋を送っていて、お客様がまだどれとも言っていない
  //   （＝物件名を1つに絞って書くと内覧するお部屋を取り違える）。出口 guardPropertyNames と同じ線
  propertyChoiceAmbiguous = false,
  // 2026-09-20 竹内「ブレインがここの部分強化して、ここなら申込になりそうなお客さんだと分析して、
  //   そこから申込の流れにいく形はどうか」: buildApplyReadinessNote（hot の時だけ非空）。
  //   ※ 全行が「- 」で始まる＝万一本文に混ざっても stripMetaNarration が落とす（apply-readiness.test.ts で固定）
  applyReadinessNote = "",
  // 2026-09-22 竹内（𝓡さん事例）「こっちが送った物件をお客さんが送ってくることもある。判断できるようにする」:
  //   お客様が送ってきた物件のうち、こちらが前に送った物件（own-property-match・記録で照合）。
  //   all=true（全部こちらの物件）の時は「お送り頂きました物件」の呼び方・募集状況確認の指示を出さない（逆向きの指示をぶつけない）
  ownProperty: { note: string; all: boolean } | null = null,
  // 2026-09-26 竹内「ここの部分改善する根本的に」: 済んだ事（done-state）。
  //   lastStaffBlockOverride = 時刻で区切った「直前のこちら」（route の lastStaffMsgForSearch と同じ値）
  //   viewingScheduled = 決まった内覧（シンプル締め・内覧の注記）
  doneState: { lastStaffBlockOverride?: string; viewingScheduled: ViewingScheduled; viewingAppointment: ActionLedger["facts"]["viewingAppointment"];
    /** 2026-09-26（穴2・YUMA の前後比較）: 連投の途中で、お客様の確認の依頼にもう AIX（物件確認した）で答えた（checkAnsweredFollowUp） */
    checkAnsweredFollowUp?: boolean } | null = null,
  // 2026-10-07 場面の整理（reply-scene.ts）: この番の場面と、場面ごとの材料の取捨を効かせるか。null／on=false は今まで通り全部
  sceneSel: { scene: ReplyScene | null; on: boolean; ackUnified?: boolean; brainContract?: boolean; ackForm?: "receive_only" | "wait_line" | null;
    /** 2026-10-28 1通の計画（BRAIN_MESSAGE_PLAN=on・ブレインの番だけ）。ある時は言葉の網（#27 募集状況の4ステップ・#29 18時以降は明日）を計画に従わせる */
    messagePlan?: MessagePlan | null;
    /** 2026-10-20 文の設計図（writing-blueprint.ts・WRITING_BLUEPRINT 既定 on（10/23）・=off の時は空）。毎回変わる側に入れる＝off の時は1文字も変わらない */
    blueprintNote?: string;
    /** 2026-11-03 作業員6 構成の統括の設計図が書き手に渡った番（composeRun あり）。COMPOSE_DROP_DUPLICATES=on の時だけ、設計図と二重になる注記を外す */
    composeOn?: boolean } | null = null,
): [SystemMessage, HumanMessage] {
  const sceneKeep = (k: Parameters<typeof keepMaterial>[1]) => keepMaterial(sceneSel?.scene ?? null, k, !!sceneSel?.on);
  const composeDrop = (k: ComposeDuplicateNote) => composeDropsDuplicate(k, !!sceneSel?.composeOn);
  const jstHour = getJSTHour();
  // 生成側の「現在フェーズ」は phaseGuideKey（正規化＋brain補正済み）を唯一の基準にする（生 state との二重基準を廃止）
  const effectivePhase: string = phaseGuideKey ?? state;
  const jstDay = getJSTDayOfWeek();
  const isWeekend = jstDay === 0 || jstDay === 6;

  // 履歴を先に解析（挨拶使用済みか判定するため）
  const historyLines = (history || "").split("\n").filter(Boolean);
  const lastStaffLines = historyLines.filter((l) => l.startsWith("スモラ:"));
  // スタッフ返信が一度もない = 真の初回（お客様への最初の返信）
  // isFirstEverReplyOverride が渡された場合はそちらを優先（AIXメッセージを除外した精度高い判定）
  const isFirstEverReply = isFirstEverReplyOverride !== undefined
    ? isFirstEverReplyOverride
    : lastStaffLines.length === 0;

  // G30（2026-09-08 Fable5）: 挨拶は route.ts resolveGreeting() で決定論確定済み（初回・催促・当日挨拶済み・深夜帯・会話連続中）。
  // LLM に候補から選ばせる旧方式は廃止し、確定した opening をリテラル埋め込みする（G32: お待たせ致しました は禁止語）。
  // 2026-09-12 竹内（Aoi 事例）: 返信に「夜遅くに／夜分遅くに失礼」は入れない（決定論の付与も廃止・書いたら banned-phrasing が除去）。
  // greetingDecision 未渡し（想定外経路）のみ従来の履歴フォールバック
  const gd = greetingDecision;
  const alreadyGreetedFallback = alreadyGreetedToday !== undefined
    ? alreadyGreetedToday
    : lastStaffLines.some(
        l => l.includes("お世話になっております") ||
             l.includes("はじめまして") ||
             l.includes("ご連絡頂きありがとうございます") ||
             /^スモラ:\s*「?[^\s]{1,10}さん/.test(l)
      );
  // G31（2026-09-09 Fable5 じゅにあ事例）: 挨拶行（接触・約束の事実）＋開口語（顧客メッセージの意味）の二層を greeting.ts buildGreetingNote が decision から生成（四者同名）
  // 2026-10-08 11巡目: 場面の書き方の注記（質問の番＝答えから書く・竹内さんの手打ち）。戻す REPLY_STYLE_R11=off
  const sceneStyleNoteText = sceneStyleNote(sceneSel?.scene ?? null, replyStyleR11Enabled());
  const greetingNote = gd
    ? buildGreetingNote(gd, jstHour)
    : (isFirstEverReply
        ? `\n【⏰ 初回対応ルール・最優先】これはお客様への【はじめての返信】。必ず「${buildFirstGreeting(customerName)}」で始める（一字一句変更・省略禁止）。`
        : alreadyGreetedFallback
          ? `\n【⏰ 挨拶ルール・最優先】本日の会話で冒頭挨拶は既に使用済み。今回は絶対に使わない。「はい！！」「かしこまりました！！」など短い言葉で直接本文から始める。`
          : `\n【⏰ 挨拶ルール・最優先】長い返信・重要な連絡・条件確認の冒頭は「${sanitizeCustomerName(customerName) ? `${sanitizeCustomerName(customerName)}さん` : ""}お世話になっております！！」で固定。「お待たせ致しました」は禁止語。「夜遅くに」「夜分遅くに」は自分で書かない。`);

  const dateNote = `\n【📅 今日の日付（JST・必ず基準にすること）】${getJSTDateString()} — 「明日」「明後日」「今週」などの相対表現や具体的な日付（○日）は全てこの日付を起点に計算すること\n【📅 曜日表（JST・今日から14日分）】${weekdayTable(Date.now(), 14)} — 日付に曜日を付ける時はこの表の曜日をそのまま使う（自分で曜日を計算しない）。表に無い日付には曜日を付けない`;

  const _cleanName = sanitizeCustomerName(customerName);
  // S-5: 呼称ルールを断定形に。名前不明時は例文の「〇〇さん」を読み替える指示を明示（先頭改行で直前ノートとの癒着を防ぐ）
  const nameNote = _cleanName
    ? `\n【お客様の呼称】${_cleanName}さん（この呼び方以外禁止。「様」・フォーム記載のフルネーム・1返信3回以上は不合格。開口語の前に名前を置かない）\n`
    : `\n【お客様名】不明。例文の「〇〇さん」「〇〇さんご希望の」は呼びかけ部分を省いて読み替える。「〇〇さん」を字面で書く・名前を創作する・「名称未設定」を使うのは不合格\n`;
  const conditionsNote = customerConditions
    ? `\n【お客様の希望条件（DB登録済み・必ず考慮すること）】\n${customerConditions}\n⚠️ 上記の数字・金額（家賃・築年数・駅徒歩等）は一文字も変えずにそのまま引用すること。「13万円」を「3万円」に変形する等の誤変換は絶対禁止。条件の重複記載はしない。\n⚠️ 【絶対禁止・打ち合わせ合意ルール】「〇〇さんご希望のご条件に合った〜」「ご条件に合うお部屋」等の受け身表現はエリア名・具体条件と組み合わせても禁止。代わりに「〇〇エリアからオススメできるお部屋」「〇〇エリアから探してお届けします」等の能動表現を使うこと（エリアの呼び方は会話で使われた表現をそのまま使い「全域」等を勝手に付け足さない）。\n⚠️ first_reply（初回返信）の場合: 上記の主要条件（エリア・家賃・間取り）を必ず行動宣言に埋め込んで言及すること。条件への言及がゼロの返信は不合格。`
    : "";
  // conditionsNote が空かつ顧客メッセージにエリア・家賃が含まれる場合のインライン補完
  // route.ts 自体は DB から条件を取得しないため、フロントが customerConditions を渡さなかった
  // ケースをここでフォールバックカバーする（isConditionPresented は後段のTPOブロックで定義）
  const _inlineConditionsMsgForFallback = (customerMessage ?? "").trim();
  const _hasAreaInMsg = /[一-龯ぁ-んァ-ン]{2,}(?:駅|区|市|町|村|周辺|エリア|あたり|付近)/.test(_inlineConditionsMsgForFallback);
  const _hasRentInMsg = /[0-9０-９]+万(?:円|以内|〜|まで|以下|円以内)/.test(_inlineConditionsMsgForFallback);
  const inlineConditionsFallback = (!customerConditions && _hasAreaInMsg && _hasRentInMsg && _inlineConditionsMsgForFallback.length > 0 && _inlineConditionsMsgForFallback.length <= 300)
    ? `\n【⚠️ 顧客が今回のメッセージで直接エリア・家賃条件を提示しています】\nメッセージ: 「${_inlineConditionsMsgForFallback}」\n⇒ このエリア名・家賃帯を必ず返信の行動宣言に具体的に埋め込むこと。例: 「桜川・西九条・九条エリアから6万〜7万5000円以内のお部屋を全てピックアップしてお送りさせて頂きます！！」。「ご条件に合ったお部屋」等の抽象表現は禁止。具体宣言の代わりに「全力でサポート」だけで済ませるのは禁止（具体宣言の後の締めとしては必須）。`
    : "";
  // AIX-META戦略（brainGuidanceNote）が存在する場合、ai_summary全文はbrain側で既に消化済みのため
  // summaryNoteは注入しない（戦略の二重注入・矛盾指示を防ぐ）。AIX-META未生成時のみ従来通り注入する。
  // P1修正: ただし checkpointNote 由来の「確認済み事実セーブポイント」は brain が消化していない
  // 独立情報（長期会話の確定事実）のため、brainGuidanceNote 存在時もチェックポイント部分のみ
  // CHECKPOINT_HEADER を目印に抽出して必ず注入する（T1通常ケースでの事実喪失を防ぐ）。
  const summaryNote = (() => {
    if (!customerSummary) return "";
    if (!brainGuidanceNote.includes("【🧠 AIX-META戦略")) {
      return `\n【このお客さんのAI要約 — 今の状況・次の必須対応を最優先で文案に反映すること。人物像・文体も合わせること】\n${customerSummary}`;
    }
    const idx = customerSummary.indexOf(CHECKPOINT_HEADER);
    if (idx === -1) return "";
    return `\n${customerSummary.slice(idx)}`;
  })();

  // 構造化条件から未取得項目を計算（hearing系フェーズのみプロンプト注入）
  const missingItems = customerStructured
    ? Object.entries(CONDITION_LABELS)
        .filter(([key]) => !customerStructured[key as keyof CustomerStructured])
        .map(([, label]) => label)
    : [];
  const confirmedItems = customerStructured
    ? Object.entries(CONDITION_LABELS)
        .filter(([key]) => !!customerStructured[key as keyof CustomerStructured])
        .map(([, label]) => label)
    : [];
  const missingConditionsNote = (missingItems.length > 0 && (effectivePhase === "hearing" || effectivePhase === "first_reply"))
    ? `\n【📋 条件ヒアリング状況】\n確認済み: ${confirmedItems.length > 0 ? confirmedItems.join(" / ") : "なし"}\n未確認: ${missingItems.join(" / ")}\n※ 確認済み項目は絶対に聞き返さない。未確認項目を自然な流れで1〜2個まで聞く。`
    : "";

  // ① ai_summary_json の winning_pattern / next_action を直接参照して最優先注入
  //    （summaryJson が無い場合のみ旧テキストからの regex 抽出にフォールバック — 後方互換）
  const closingPatternFromSummary = (() => {
    if (summaryJson?.winning_pattern?.trim()) return summaryJson.winning_pattern.trim();
    if (!customerSummary) return "";
    const m = customerSummary.match(/★決まるパターン[：:]\s*(.+)/);
    return m ? m[1].trim() : "";
  })();
  const nextActionFromSummary = (() => {
    if (summaryJson?.next_action?.trim()) return summaryJson.next_action.trim();
    if (!customerSummary) return "";
    const m = customerSummary.match(/🎯次のアクション[：:]\s*(.+)/);
    return m ? m[1].trim() : "";
  })();

  // opinions（顧客の性格・営業ヒント）を構造化してプロンプトに注入
  const opinionsNote = (summaryJson?.opinions && summaryJson.opinions.length > 0)
    ? `\n【👤 お客様の人物像・営業ヒント（AI要約より）】${summaryJson.opinions.join(" / ")}\n→ 返信のトーン・提案の切り口はこの人物像に合わせること`
    : "";

  // フェーズ別の行動指針を取得（phase_guide はコード側 line-reply-prompts.ts を正とする・DBオーバーライドなし）
  // S-2: phaseGuideKey（resolveState 済み）を優先。viewing / closed_lost ガイドがここで初めて到達可能になる
  const phaseGuideFull = PHASE_GUIDE[effectivePhase] ?? PHASE_GUIDE[state] ?? PHASE_GUIDE["first_reply"];
  // 2026-10-07 場面の整理: proposing の「パターン判定ラダー」（約30パターン・約1.9万字）を、コードで決めた場面のパターンだけに絞る（other は全部）
  const phaseGuideSel = phaseGuideForScene(PHASE_GUIDE[effectivePhase] ? effectivePhase : PHASE_GUIDE[state] ? state : "first_reply", phaseGuideFull, sceneSel?.scene ?? null, !!sceneSel?.on);
  const phaseGuide = phaseGuideSel.text;


  // ── Step1廃止（2026-08）: 旧「分析結果から各フィールドを抽出」ブロックの置換 ──────────
  // approachNote（reply_direction+recommended_toneが代替）/ repeatedConcernNote / currentPropertyNote /
  // hesitancyNote / questionsNote(fresh時) / closingStrategyFromAnalysis は
  // brainGuidanceNote（AIX-META戦略・POSTハンドラ内で構築）の message-local 戦術ブロックへ統合済み。
  // ここには ①T2/T3（brain stale / null）用の決定論質問検出フォールバック
  // ②conditionChangeNote（newConditionRequestNote との相互作用があるため残留・発火源を brainMeta に差し替え）のみ残す。

  // T2/T3 決定論フォールバック: brainの分析が最新顧客メッセージ未反映（stale）または brainMeta null の場合、
  // 質問検出を「？/?」文末分割で決定論的に補完する（複数質問注意書き＋不安系キーワード判定のみ）。
  // fresh時（T1）は brainGuidanceNote 側の customer_questions が正のため、ここでは二重注入しない。
  let questionsNote = "";
  // 2026-09-08: T1/T2 排他を廃止し常時実行。brain の customer_questions（T1時）と和集合にする。
  // brain が質問を抽出し損ねた場合（40字×5件キャップ・LLM見落とし）に両側ゼロになる穴を塞ぐ（MISSED_QUESTION 18件の上流）。
  const brainQuestionsForDedup: string[] = brainFreshForMessage ? (brainMeta?.customer_questions ?? []) : [];
  const isCoveredByBrain = (q: string) => brainQuestionsForDedup.some((b) => {
    const bn = b.replace(/\s+/g, "");
    const qn = q.replace(/\s+/g, "");
    return bn.includes(qn.slice(0, 12)) || qn.includes(bn.slice(0, 12));
  });
  {
    const detectedQuestions = ((customerMessage || "").match(/[^？?\n]{2,}?[？?]/g) ?? [])
      .map((q) => q.trim())
      .filter((q) => Boolean(q) && !isCoveredByBrain(q));
    // P3強化: 疑問符なしの質問（「〜か教えてください」「〜でしょうか」等）も決定論で検出する
    // 追加: 「〇〇ですか！」（感嘆符終わり質問）・「179,180円ですか」（数字+円+ですか）も質問として検出する
    const detectedQuestionsNoMark = ((customerMessage || "").match(/[^\n]{4,}(?:か教えて|か知りたい|か気になり|でしょうか|ますでしょうか|か確認|ていただけ|いかがでしょう|ですか[！!])[^\n]*|[\d,，.]+円.*ですか[^\n]*/g) ?? [])
      .map((q) => q.trim())
      .filter((q) => q.length > 4 && !isCoveredByBrain(q) && !detectedQuestions.some((d) => d.includes(q) || q.includes(d)));
    const allDetectedQuestions = [...detectedQuestions, ...detectedQuestionsNoMark];
    // 2026-09-26（穴2・YUMA の前後比較）: 連投の途中で確認の依頼にもう AIX で答えた時は「必ず正面から答えること」を渡さない（結果の繰り返しを書かせた）
    if (allDetectedQuestions.length >= 1 && !doneState?.checkAnsweredFollowUp) {
      const label = allDetectedQuestions.length > 1
        ? "⚠️ 複数質問検出（全て漏れなく答えること・省略禁止。各質問の対象語を本文で復唱し、即答できない場合は「○○につきましては管理会社に確認し本日中にご連絡させて頂きます」形で確認先＋期限を明示）"
        : "⚠️ 質問検出（必ず正面から答えること・「確認します」で逃げることは禁止。即答できない場合は質問対象を復唱し確認先＋期限を明示）";
      questionsNote = `\n【${label}】\n${
        allDetectedQuestions.map((q, i) => `${i + 1}. ${q}`).join("\n")
      }`;
    }
    if (allDetectedQuestions.some((q) => ANXIETY_KEYWORDS.some((k) => q.includes(k)))) {
      questionsNote += `\n【🚨 不安系質問検出】お客様はリスク・ルール・契約上の不安を持っている。曖昧・ぼかした回答（「可能性があります」「かもしれません」）は信頼を損なう。不動産ルール・事実・リスクを具体的に説明し、リスクがある場合は正直に伝えた上で必ず代替案をセットで提示すること。`;
    }
  }

  // ③ 条件変更/ピックアップ依頼検出
  // 発火源を Step1 の p.condition_change_type から brainMeta.condition_change_type（鮮度ゲート通過時のみ）に差し替え。
  // stale/null 時は newConditionRequestNote（決定論保険）が主防衛線になる。
  // typeLabel辞書・4ステップ返信の型・禁止CTA・noReproposeNote の文面は実運用で調整済みのため一切変更しない。
  let conditionChangeNote = "";
  // 2026-09-19 竹内（タマキ事例）「その周辺でも大丈夫ですと伝えられているので、限定したら文がおかしくなる」:
  //   「〜でも大丈夫」は今までの条件に**足す**言い方で、変更ではない。限定して復唱すると前の条件が消える。
  //   ブレインの condition_change_type は area_change / condition_relax のどちらにも倒れるので、
  //   追加かどうかは決定論（condition-expansion.ts）で決める（設計知見「決定論で算出できる値は LLM に選ばせない」）。
  const expansionVerdict = detectConditionExpansion(customerMessage);
  const brainConditionChangeType = brainFreshForMessage ? (brainMeta?.condition_change_type ?? null) : null;
  // 2026-12-08 作業員L2（3bc32fb5・BRAIN_COND_OBJECT_GUARD 既定 off）: 往復の型（reply-context ④）と同じ線で、特定の物・送った範囲を指す問いの番は
  //   「必ずピックアップ宣言」の注記を出さない（同じ側に押す物を揃える）。ここは送った物件の数を持たないので sentAny は true（送った範囲の語そのものが送った後の言い方）
  const condNoteObjectGuard = !!brainConditionChangeType && brainCondObjectGuardOn() && !!brainCondGuardReason(customerMessage, { sentAny: true });
  if (brainConditionChangeType && !condNoteObjectGuard) {
        const changeType: string = brainConditionChangeType;
        const typeLabel: Record<string, string> = {
          area_change: "エリア変更",
          rent_change: "家賃変更",
          layout_change: "間取り変更",
          equip_add: "設備・こだわり条件追加",
          condition_relax: "条件緩和（拡大）",
          pickup_request: "物件ピックアップ依頼",
          multi: "複数条件変更",
        };
        const label = typeLabel[changeType] ?? changeType;
        // 既出物件の再提案禁止（全パターン共通）: 新条件が来た＝すでに検討中・提案済みの物件名を再提案してはいけない
        const noReproposeNote = `\n→ ★既出物件の再提案禁止（最優先）: 会話履歴にすでに登場した物件名（検討中・提案済みの物件）を返信に絶対に出さない。既出物件が新条件を満たしていても、その物件名を出して再アピールしてはいけない。「新条件に合うお部屋を新たに探してお送りする」旨のみ伝えること（例:「WICが広めのお部屋でご条件に合うお部屋をピックアップしてお送りさせて頂きます！！」）`;
        // 条件変更文脈での返信の型（全パターン共通・DBナレッジ ada53eac / ee18b61d の構成に準拠）
        // [挨拶] → [条件を理解した旨] → [ピックアップ/お探しする行動宣言] → [満足いく部屋が見つかるまでサポート]
        const conditionChangeShapeNote = `
【✅ 条件変更文脈の返信の型（この4ステップ以外の要素を入れない）】
① 冒頭挨拶 — 【⏰ 挨拶ルール・最優先】に従う（本日初回なら「〇〇さんお世話になっております！！」／挨拶済みなら省略）
①' 共感（該当する場合のみ・任意）— 【💬 共感フレーズ使い分け】の確定判定に従う。お客様が恐縮している場合のみ「全然大丈夫です！！」を置ける。お客様自身が「わがまま」と書いていない限り『わがまま』を含むフレーズは絶対禁止。判定で許可されていない共感フレーズは入れないこと
② 条件を理解した旨 — 「かしこまりました！！」＋ お客様が出した条件を具体的な言葉（エリア名・設備名・家賃・間取り）でそのまま拾う。オウム返しの疑問形（「〇〇をご希望ですね」）は禁止
③ 行動宣言 — お部屋をお探しする／お送りする旨（表現は下記のスタイル指定に従う）
${conditionKeepShapeLine("④", isFirstEverReply)}
⑤ 禁止 — 実現可能性への言及（難しい・少ない・可能性）・条件緩和・代替案の先回り提案・お客様の自己ヘッジ（難しいと思う・あれば教えて）の復唱（探した後に結果と一緒に報告する）
【🚫 条件変更文脈での絶対禁止CTA（最優先・フェーズ別パターンより上位）】お客様が新しい条件・追加条件を出した場面では、以下を絶対に出力しない：
・申込フォーマット／申込書類の案内／「お申込みでお部屋を先に押さえる」等の申込誘導
・見積書の作成宣言・送付宣言・初期費用の金額提示
・条件ヒアリングフォーム（①入居時期〜⑧その他要望）等のフォーマット送付
・内覧日程の提案・内覧誘導
→ 今のフェーズは「新条件でお部屋を探し直す」段階。CTAは物件をお送りすることのみ。
【🚫 条件変更への解説・評価の禁止（絶対）】お客様の条件変更・追加に対して、その効果・メリット・見通しを解説する文は絶対に書かない。ただ受け入れて「あなたのご条件に合った物件を探す」コミットメントのみ伝える。
・NG:「エリアが広がりましたので、より条件に近いお部屋を見つけやすくなるかと思います」（変更効果の解説・上から目線・可能性の示唆）
・NG:「選択の幅が広がりますので〜見つかります」「選択肢が広がって良かったですね」（お客様の判断を評価する表現）
・NG: 探す前の「少ない状況になりそう」「難しい可能性もあるので条件を変えた提案も」の予測・先回り提案（探した後の過去形結果報告「〜ですと少ない状況でしたので〜まで広げてピックアップさせて頂きました」はAIX物件送付文でのみ可）
・OK:「〇〇も含めて〇〇さんのご希望のご条件に合ったお部屋をピックアップしてお送りさせて頂きます」（承諾＋条件合致コミットメント）${noReproposeNote}`;
        // 拡大・緩和（condition_relax）の場合: ピックアップ宣言 + まだ聞けていない条件を1〜2点確認してよい
        if (changeType === "condition_relax") {
          // 2026-09-19 竹内（タマキ事例）: 「[変更後の条件を具体的に反映]で」が、足されただけのエリアを
          //   「〇〇周辺エリアから」と**限定**させていた。追加の時は「〇〇も含めて」＝足す形にする。
          const relaxShape = expansionVerdict.expanded
            ? "「かしこまりました！！[足された条件]も含めて[名前]さんのご希望のご条件に合ったお部屋をピックアップしてお送りさせて頂きます！！」（**今までの条件は消さない**。今回足されたエリアだけに絞った「〇〇周辺全域から」の形は禁止）"
            : "「かしこまりました！！[変更後の条件を具体的に反映]で[名前]さんのご希望のご条件に合ったお部屋をピックアップしてお送りさせて頂きます！！」";
          conditionChangeNote = `\n【🔄 ${label}検出】必ずピックアップ宣言を行うこと。正しい型:${relaxShape}。条件拡大の効果・見通し（「選択肢が広がった」「見つけやすくなる」等）をお客様に解説する文は絶対禁止（行動宣言のみ）。さらに「まだ聞けていない重要条件（間取り・築年数など）」が1〜2点あれば追加確認してよい（すでに分かっている条件は聞き返さない）。${conditionChangeShapeNote}`;
        } else if (isConditionPresentedFlag) {
          // A-5（G-3）: 条件提示TPO（エリア＋家賃をメッセージで提示）と同時発火した場合、
          // 「ピックアップしてお送りは禁止」節は conditionDirection の必須宣言と正面衝突するため出さない。
          // 前回条件との差分復唱を新条件でのピックアップ宣言に埋め込む形に切り替える
          conditionChangeNote = `\n【🔄 ${label}検出（条件提示と同時）】前回条件との差分（変更されたエリア・家賃・設備）を復唱し、場面通知【条件提示】の3行構成（かしこまりました！！→新条件でのピックアップ宣言→締め）に埋め込むこと。追加条件の聞き返しは禁止。${conditionChangeShapeNote}`;
        } else {
          // 条件変更・設備追加・ピックアップ依頼: 追加質問は禁止、追客継続スタイルで完結
          conditionChangeNote = `\n【🔄 ${label}検出（最重要・絶対遵守）】追加条件を聞き返すことは絶対禁止。変更・追加された条件を具体的な言葉（エリア名・設備名）にして、即座に追客継続の行動宣言で完結させること。
【追客継続の正しいスタイル（必ず守る）】
・「お送りしました」「ご査収」等の完了報告は禁止（すぐに物件を送れる状況ではないため）。宣言は未来形「ピックアップさせて頂きます！！ピックアップ出来次第お送りさせて頂きます！！」
・どちらの型（宣言のみ／送付済み）かは【📒 行動台帳】の物件送付件数で決める。「再度」「改めて」「追加で」は送付実績がある時だけ
・送付済みの場合の型: 「かしこまりました！！[エリア]のお部屋で[名前]さんのご条件に合ったお部屋の新着状況随時確認させて頂きオススメ出来るお部屋募集に出次第お送りさせて頂きます！！何卒よろしくお願い致します😊！！」
・ポイント: 「新着状況随時確認」「募集に出次第お送り」のフレーズは送付済み段階で継続的に追い続けている姿勢を伝える${conditionChangeShapeNote}`;
        }
  }

  // スモラの全過去返信を抽出（連続する複数送信は1つにまとめる・スプリット送信対応）
  const allPastStaffMsgs = (() => {
    const segments = history.split(/\n(?=スモラ:|お客様:)/);
    const groups: string[] = [];
    let currentGroup: string[] = [];
    for (const seg of segments) {
      if (seg.startsWith("スモラ:")) {
        currentGroup.push(seg.replace(/^スモラ:\s*/, "").trim());
      } else if (seg.startsWith("お客様:")) {
        if (currentGroup.length > 0) {
          groups.push(currentGroup.join("\n"));
          currentGroup = [];
        }
      }
    }
    if (currentGroup.length > 0) groups.push(currentGroup.join("\n"));
    return groups;
  })();
  // 最後のスモラ返信（スプリット送信は結合済み）
  const lastStaffMsg = doneState?.lastStaffBlockOverride !== undefined
    ? doneState.lastStaffBlockOverride
    : allPastStaffMsgs.length > 0 ? allPastStaffMsgs[allPastStaffMsgs.length - 1] : null;
  // 2026-09-26（穴1）: 直前のこちらが待ちの形（〜次第・明日）で言い終えた確認・連絡・見積の約束
  const waitFormInLast = findWaitFormPromises(lastStaffMsg);

  // 繰り返し防止リスト（直前を除く過去のスモラ返信を列挙）
  const repetitionNote = allPastStaffMsgs.length > 1
    ? `\n【🚫 繰り返し厳禁（スモラが過去に送った内容）— 同じ情報・同じ言い回し・同じ説明を絶対に使わない】\n${
        allPastStaffMsgs.slice(0, -1).slice(-5).map((m, i) =>
          `・${safeSlice(m, 200)}${m.length > 200 ? "…" : ""}`
        ).join("\n")
      }\n→ 特に費用・ルール・フロー説明は「一度伝えた」事実を必ず踏まえ、同じ内容を別の言い方でも繰り返さない。次のアクションに進むこと。`
    : "";

  // ── ピックアップ約束後の感謝返信を決定論的に検出 ──────────────────────────
  // スタッフが直前に「ピックアップしてお送りします」と約束済みのところへ、
  // お客様が「ありがとうございます」「よろしくお願いします」等の短い感謝・承諾のみを返したケース。
  // → AIが同じピックアップ宣言を再生成する二重宣言バグを防ぎ、短い確認文のみに制限する。
  //   実際の物件送付はAIX「物件ピックアップした」で行う（送信後にUIが誘導バナーを表示済み）。
  const trimmedCustomerMsg = (customerMessage || "").trim();
  // 複数メッセージ結合時（\n含む）は後続の感謝文が前の行動シグナルをマスクするため短い感謝チェックを無効化
  const hasMultipleMessages = customerMessage.includes("\n");
  // 2026-09-08: isGratitudeReplyTPO と同一集合（GRATITUDE_POS_RE / IMPLICIT_* / SOFT_DECLINE / ACK_TOPIC_EXCL）に統一。
  // 長さは絵文字除去後の code point 数（🙇‍♂️連打で60字超になる FN を防ぐ）
  // A-4: 複数通結合でも全通が中立の感謝・了承（「ありがとうございます\nよろしくお願いします」）なら二重宣言防止を有効化
  const allPartsNeutralAck =
    hasMultipleMessages &&
    trimmedCustomerMsg.split("\n").map((s) => s.trim()).filter(Boolean).every((p) => TPO_NEUTRAL_ACK_RE.test(p));
  // A-1: スタンプ単独・絵文字のみは「短い了承」として扱う（条件全列挙のピックアップ二重宣言を防ぐ）
  const isDecorOnlyMsgLocal = trimmedCustomerMsg.length > 0 && DECOR_ONLY_RE.test(trimmedCustomerMsg);
  // 3巡目（10/07）: 短い了承の判定を場面の判定（reply-scene の ack）に寄せる（REPLY_ACK_UNIFIED=off／testFlags.ack_unified で戻す）。
  //   本番の発言 922 で、旧の判定だけが了承と読んだ 40 は「福島区もお願い致します」「交渉お願いしたいです」「フジパレスは無しでお願いします」等の依頼・断り、
  //   場面の判定だけが了承と読んだ 35 は「ありがとうございます／よろしくお願いします」等の複数行の了承だった
  const isShortAckMsg = sceneSel?.ackUnified && sceneSel.scene ? sceneSel.scene === "ack" : isDecorOnlyMsgLocal || (
    (!hasMultipleMessages || allPartsNeutralAck) &&
    trimmedCustomerMsg.length > 0 &&
    coreLength(trimmedCustomerMsg) < 60 &&
    GRATITUDE_POS_RE.test(stripDecoration(trimmedCustomerMsg)) &&
    !/[?？]/.test(trimmedCustomerMsg) &&
    !IMPLICIT_QUESTION_RE.test(trimmedCustomerMsg) &&
    !IMPLICIT_REQUEST_RE.test(trimmedCustomerMsg) &&
    !SOFT_DECLINE_RE.test(trimmedCustomerMsg) &&
    !ACK_TOPIC_EXCL_RE.test(trimmedCustomerMsg));
  // 2026-09-11 統合設計（経路E5）: 台帳が有効な時は台帳の未履行約束とも一致する時だけ（本文 regex 単独の約束検出を台帳で絞る）
  const staffPromisedPickup =
    !!lastStaffMsg &&
    /ピックアップ/.test(lastStaffMsg) &&
    /(お送り|送らせて|お届け|送付)/.test(lastStaffMsg) &&
    !lastStaffMsg.includes("ご査収ください") && // 「ご査収ください」= 物件送付済みの完了文なので約束中ではない
    ledgerPickupPromised !== false;
  // 「また物件探してみます」= LLMが「自分で探す・goodbye」と誤解しやすい慣用表現。
  // 実際はスモラへの継続物件提案依頼シグナル。
  const searchAgainSignal =
    /また物件探して|物件探してみ|改めて探して|もう一度探して|引き続き探して/.test(customerMessage);
  const searchAgainNote = searchAgainSignal
    ? `\n【🔍 継続物件探索シグナル検知（最優先指示）】
「また物件探してみます」「また探してみます」等の発言はお客様が自分一人で探すという意味ではない。
スモラへの「引き続き物件を探して送ってほしい」という継続依頼の慣用表現。
→ 必ず「気になるお部屋があればいつでもお知らせください」または「こちらでもピックアップしてお送りしますね！」という積極的な物件提供の姿勢を示すこと。
→ 絶対に「またご連絡をお待ちしております」等、お客様からの連絡を受け身で待つだけの返信を生成しない。
例: 「はい😊！！気になるお部屋があればいつでもお送りください！！こちらでも随時ピックアップしてお送りさせて頂きます😊！！何卒よろしくお願い致します！！」`
    : "";

  // 2026-10-13 繰り返し（repeat-brain-align）: ブレインの本質がある番は、約束の言い直しの「最優先」ノートを材料に下げる（中身は本質の「もう言った事」が上）。
  //   ピックアップの約束の後の受けだけの番は竹内さんの形（言い切りの約束→待ちの形の1文 8/10）を渡す。戻す REPEAT_BRAIN_ALIGN=off
  const brainContractOn = !!sceneSel?.brainContract;
  // 2026-10-13 竹内さん「了承の返事はブレインに任せる」: ブレインが ack_form を決めた番は、了承の返事の注記をその1つの値に従わせる（ACK_FORM_BRAIN=on）
  const ackForm = brainContractOn ? (sceneSel?.ackForm ?? null) : null;
  const pickupAckMat = brainContractOn ? (ackForm ? pickupAckMaterialFor(ackForm) : pickupAckMaterial()) : null;
  const pickupPromiseAckNote = (!isFollowUp && staffPromisedPickup && isShortAckMsg)
    ? pickupAckMat ?? `\n【🚫 ピックアップ宣言の繰り返し禁止（最優先・フェーズ別パターン/条件変更検出より上位）】
スタッフは直前の返信で既に「物件をピックアップしてお送りします」と約束済み。今回のお客様のメッセージはその約束に対する感謝・承諾のみ。
→ 「ピックアップしてお送りさせて頂きます」宣言・エリアや家賃等の条件列挙・「初期費用も最大限割引」文を絶対にもう一度生成しない（二重宣言になる）
→ 返信は短い確認文のみ（${pickupAckLengthPhrase()}）。例:「はい😊！！何卒よろしくお願い致します😌！！」
　（2026-09-23 反証: 旧の例文「ピックアップ出来次第お送りさせて頂きますので」は再宣言そのもので、生成の50%がこれを写していた。実送信の再宣言は5.4%・受けだけ8.1%・返信なし24%・次は物件カード57%）
→ 実際の物件送付はこの後AIX「物件ピックアップした」で行うため、AI返信で物件・条件の話を展開しない`
    : "";

  // ── 見積書・割引の約束済み検出（見積版の二重宣言防止・pickupPromiseAckNote と同型）──────
  // スタッフが直前の返信で「最大限割引した御見積書をお送りします」等を約束済み、
  // またはAIX【見積書送る】で見積書送付済みの場合、AIが同じ作成宣言を再生成する二重宣言を防ぐ。
  // 実際の見積書はAIX【見積書送る】で作成・送付する（estimateGateNote より上位に注入）。
  // 2026-09-08: 注入判定は verdict.mode === "echo_only" に統合（verdict 無し経路は旧 estimatePromised フラグでフォールバック）
  const estimateEchoOnly = estimateVerdict ? estimateVerdict.mode === "echo_only" : estimatePromised;
  const estimatePromiseAckNote = estimateEchoOnly
    ? `\n【🚫 見積書作成宣言の繰り返し禁止（最優先・【💰 見積書カバー文】ゲートより上位）】
スタッフは直前の返信で既に「割引・御見積書の作成/送付」を約束済み（またはAIX【見積書送る】で見積書送付済み）。
→ 「最大限割引させていただいた御見積書を作成しお送りさせて頂きます」等の作成宣言・割引の約束を絶対にもう一度生成しない（二重宣言になる）
→ 返信は短い受付文のみ（例:「${isShortAckMsg && waitFormInLast.some((w) => w.kind === "見積") ? "はい😊！！何卒よろしくお願い致します！！" : "はい😊！！確認しご連絡させて頂きます😊！！"}」）。開口語単独で終わらない。見積・費用の話を新たに展開しない
※ただし例外: お客様が【新しい物件】（URL・物件画像・物件名）を送って初期費用・費用を尋ねた場合はこのブロックを適用しない。新規見積として「最大限割引しました初期費用の御見積書を作成しお送りさせて頂きます！！」の作成宣言を必ず行うこと`
    : "";

  // ── 直前スタッフ約束の復唱（2026-09-08 語彙セマンティクス）──────────────────────────
  // 短い了承語（よろしくお願いします／かしこまりました／はい）は意味的に空なので、LLMが⭐実例の業務語彙
  // （撮影・ご査収・内覧日程）を無文脈で流用しやすい。「直前のスタッフ約束をそのまま復唱するWE DO」を
  // 決定論で1行渡し、約束に無い語彙の持ち出しを禁止する。pickup/estimate 専用ノートが出ている時は二重注入しない。
  const staffPromiseRaw = (!isFollowUp && isShortAckMsg && !pickupPromiseAckNote && !estimatePromiseAckNote)
    ? detectEchoablePromise(lastStaffMsg ?? "")
    : null;
  // 2026-09-11 統合設計（経路E5）: ピックアップ約束の復唱は台帳に未履行約束がある時だけ（台帳有効時）。echo の顧客名はここで埋める
  const staffPromise = staffPromiseRaw && /ピックアップ/.test(staffPromiseRaw.label) && ledgerPickupPromised === false
    ? null
    : staffPromiseRaw && /ピックアップ/.test(staffPromiseRaw.label)
      ? { ...staffPromiseRaw, echo: fillNameSlot(`{name}に${staffPromiseRaw.echo}`, sanitizeCustomerName(customerName)) }
      : staffPromiseRaw;
  // 2026-09-26（穴1）: 待ちの形の約束は復唱させない。復唱の材料が他に無ければ「伝え済み・受けだけ」を渡す（感謝返しの WAIT_FORM_ACK_HINT と同じ向き）
  const waitFormAckNote = (!isFollowUp && isShortAckMsg && !pickupPromiseAckNote && !estimatePromiseAckNote && !staffPromiseRaw && waitFormInLast.length > 0)
    ? ackForm === "wait_line"
      ? `\n【🔁 直前の約束はお伝え済み（材料・ブレインの判断）】直前にこちらが「${[...new Set(waitFormInLast.map((w) => w.kind))].join("・")}」の約束を伝え済みで、お客様は了承しただけ。ブレインの判断は待ちの形の短い1文（「はい！！」＋「確認出来次第ご連絡させて頂きますので、何卒よろしくお願い致します😌！！」）。何を・いつ・日付・「ご査収」を並べ直さない。`
      : `\n【🔁 直前の約束はお伝え済み（決定論）】直前にこちらが「${[...new Set(waitFormInLast.map((w) => w.kind))].join("・")}」の約束を待ちの形（〜次第・日付）で伝え済みで、お客様はそれに了承しただけ。同じ約束・「ご査収」を書き直さず、受けだけにする（開口語「はい😊！！」＋締め。新しい日付・時刻が言える時だけ1文足す）。`
    : "";
  // 2026-10-13 レビュー（設計知見 c9368e68 の型＝同じ場面に「書け」と「書くな」を並べない）: 本質がブレインの番で、直前の約束が確認・連絡・見積・審査
  //   （ピックアップ・撮影でない）なら復唱させず受けだけ（竹内さんの手打ち60日: 受けだけの番の言い直し mgmt 0/9・vacancy 0/10・estimate 0/4・screening 0/5）。
  //   CP_ACK→CP_ACK_WAIT（route の waitFormPromised）・確認の橋渡しの3注記（waitFormConfirmAck）も同じ値でそろえる。ピックアップ・撮影は竹内さんの形（待ちの形の1文）のまま
  const echoToWait = !!staffPromise && ackEchoToWait(staffPromise.label, brainContractOn);
  // 2026-10-13: 待ちの形の1文（「確認出来次第ご連絡させて頂きますので、何卒…」）も竹内さんの形として許す（repeat-brain-align.confirmAckMaterial・ACK_CONFIRM_WAIT_LINE=off で旧の受けだけ）
  const echoToWaitNote = echoToWait ? confirmAckMaterialFor(staffPromise!.label, ackForm) : "";
  const promiseEchoNote = echoToWait ? echoToWaitNote : staffPromise
    ? `\n【🔁 直前のスタッフ約束の復唱（決定論・最優先）】お客様の最新メッセージは短い了承語で、内容は「直前のスタッフ約束への了承」です。直前の約束: ${staffPromise.label}（未履行）。返信は開口語「はい😊！！」（単独行）＋この約束をそのまま復唱するWE DO 1文（例:「${staffPromise.echo}」）＋締め1文のみ（場面【短い了承】）。撮影・ご査収・内覧日程・申込誘導など、直前の約束に無い業務語彙を新たに持ち出さない。「ご都合よろしいお日にちに」をスタッフ作業に接続しない。`
    : "";

  // ── AIX実行済みアクションの再宣言禁止（汎用版・pickupPromiseAckNote / estimatePromiseAckNote の一般化）──
  // 竹内指示(2026-08-31):「AIXの確認したを押したら、もう確認してるって事やから、ここの部分出ないようにする。
  // 考え方として、別のパターンでも」= 空室確認に限らず、AIXで実行＋送信済みの全アクションに横展開する。
  // 「新しい物件・新規依頼」の解除は呼び出し側（route handler）の aixDone 計算で行うため、
  // ここに到達している時点で「既に実行済み＝再宣言は二重宣言」が確定している。
  const aixDoneAckNote = (() => {
    if (!aixDone) return "";
    const bans: string[] = [];
    if (aixDone.vacancyCheck)
      bans.push(`「空室状況を確認します」「改めて確認します」「募集状況を確認しご連絡させて頂きます」等、空室・募集状況の確認を【これから行う】という宣言を書かない（確認済み・結果送信済み）${aixDone.checkAllUnavailable ? unavailableAckClose().vacancyBanTail : ""}`);
    if (aixDone.mgmtCheck)
      bans.push("「管理会社に確認します」「管理会社に問い合わせます」等、管理会社への確認を【これから行う】という宣言を書かない（確認済み・結果送信済み）");
    if (aixDone.propertySend)
      bans.push(`「ピックアップしてお送りします」「お部屋をお探しします」「物件をお送りさせて頂きます」等、物件の検索・送付を【これから行う】という宣言を書かない（送付済み）${aixDone.checkAllUnavailable ? unavailableAckClose().pickupBanTail : ""}`);
    if (aixDone.viewingInvite)
      bans.push("「内覧のご案内をお送りします」「内覧日程を調整します」等、内覧調整を【これから行う】という宣言を書かない（案内済み）");
    if (aixDone.meetingPlace)
      bans.push("「待ち合わせ場所をお送りします」等、待ち合わせ案内を【これから行う】という宣言を書かない（案内済み）");
    if (bans.length === 0) return "";
    return `\n【🚫 AIX実行済みアクションの再宣言禁止（最優先・next_steps/フェーズ別パターン/実例より上位）】
スタッフは既に以下のAIXアクションを実行し、その結果をLINEでお客様に送信済み。
【実行済み】${aixDone.labels.join(" / ")}
→ 実行済みのアクションを「これから行います」と未来形で宣言することは絶対禁止（既にやったことをもう一度やると言う二重宣言になり、お客様に「話を聞いていない」と受け取られる）
${bans.map((b) => `→ ${b}`).join("\n")}${aixDone.checkAllUnavailable ? (() => { const uc = unavailableAckClose(); return `\n→ ${uc.direction}（例「${uc.weDo}」）。禁止: ${uc.forbid}`; })() : ""}
${aixDone.answeredByAix
    // 2026-09-26（穴2・YUMA の前後比較）: 連投の途中でお客様の発言にもう AIX で答えた時に「今回のお客様の反応に直接答える」を渡すと、
    //   3分前に AIX で送った確認結果（募集中・募集終了）を本文でもう一度書いた（後の木 4回中2回）。答え終えた事は繰り返させない
    ? "→ お客様の今回の発言には、上の AIX でもう答えている（この返信は続きの1通）。AIX で送った結果（募集中・募集終了・物件名ごとの状況）を本文でもう一度書かない。添える次の一手（内覧のご案内・御見積書など）が無ければ短く締める"
    : "→ 代わりに: 既に送信済みの結果を踏まえて、今回のお客様の反応・懸念に直接答える。添えるべき次の一手が無ければ短い受付文（例:「かしこまりました😊！！」）で締める"}
※例外: お客様が【新しい物件】（URL・物件画像・まだ確認していない物件名）を新たに挙げた場合、その物件についての確認宣言は正当。上記禁止は既に実行済みの物件・依頼にのみ適用する`;
  })();

  const lastAixLine = lastAixHistoryText
    ? `\n直近AIXアクション履歴（新→旧）: ${lastAixHistoryText} — 最新のアクション直後のお客様メッセージとして、この流れを踏まえて返信を生成すること。`
    : "";
  const staffContextNote = isFollowUp && lastStaffMsg
    ? `\n【⚠️ 最重要：スモラは既にこのお客様メッセージに返信済み】\nスモラが直前に送った内容：「${lastStaffMsg}」${lastAixLine}\n→ お客様はまだ返信していない。これはその【続きのメッセージ】。前の返信で伝えた内容を絶対に繰り返さない。前の返信を踏まえて補足・追加・次のアクション提案など、自然につながる内容を生成すること。`
    : lastStaffMsg
      ? `\n【⚠️ スモラが直前に送った内容（必ず踏まえること）】「${lastStaffMsg}」${lastAixLine}${ledgerAnnotation ? `\n${ledgerAnnotation}` : ""}\n→ この返信の後にお客様が上記メッセージを送った。会話の流れを引き継いで自然な続きを生成すること。`
      : lastAixLine
        ? `\n【⚠️ 直前のAIXアクション情報】${lastAixLine}`
        : "";

  // ─── 2026-09-21 竹内（スクショ: ゆーたさん 13:39）───
  //   「生成した文は送った内容と同じ内容を再度送っていた形となるので、これを防ぐ。
  //     全く同じ内容いれたら文がおかしいので、ここの根本的な原因を見つける」
  //
  //   お客様が返信している側の枝（すぐ上）には「繰り返さない」材料が無かった
  //   （isFollowUp の枝にはある）。実測も同じで、焼き直し（生成文の述部が全部 直前送信に有る）は
  //     お客様の返信あり 18/1515=1.2% ＞ 返信なし 3/436=0.7%（scripts/audit-repeat-previous.ts）。
  //
  //   ⚠ **置き場所は dynamicBlock の最後**（staffContextNote の位置ではない）。
  //     最初 staffContextNote に添えたら、届いてはいた（staffContext 246→601字）のに
  //     YUMA ① の生成は直前と同じ締めのままだった。後続の骨格（PHASE_GUIDE・実例・長さの目安）に負ける。
  //     設計知見「上書きの指示は最後に置く（前に置くと後続の骨格に負ける）」。
  //
  //   ⚠ 中身は app/lib/previous-send-note.ts を見ること。締めは**言い回しを渡さず種類の名前だけ**
  //     （引用して渡したら YUMA ③ でモデルがそれを写し、改善前より悪くなった）。
  const previousSendNote = (isFollowUp || AB_OFF) ? "" : buildPreviousSendNote(lastStaffMsg);

  // ─── 2026-09-21 竹内 ───
  //   「何卒よろしくお願い致します！！ で文終わる場面と、いれない場面あるからそこの違いもちゃんと学習する」
  //   「文の改行している場所を実際の送っている文から特徴把握して改善する」
  //   実測（scripts/audit-opening-closing-newline.ts・実送信12,095通）をそのまま渡す。
  //   ⚠ 書く前に「どの種類の返信になるか」を当てにいかない（外れた時に間違った数字を渡すことになる）。
  //     表を渡してモデルに選ばせる（app/lib/sent-shape.ts）。
  //   ⚠ ここも previousSendNote と同じく userPrompt の**一番最後**（前に置くと骨格に負ける）。
  //   テンプレート最適化（AIX の文を整える経路）は AIX 側の型があるので渡さない。
  // 2026-09-22 竹内（何卒・絵文字・約束の場面）: お客様の発言の場面は書く前に決まっているので、その場面の実測（何卒・絵文字の率）も渡す
  // 2026-09-23 S1 の実測: 真の初回×条件フォームの何卒率は 68.6%（180日 n=86）で、場面表の 47.7% とは母集団が違う → 真の初回はその率を渡す
  const sentShapeNote = templateNote ? "" : buildSentShapeNoteAll(
    customerSceneOf(customerOwnWords(customerMessage), { isConditionForm: isConditionFormMessage, isShortAck: isShortAckReply }),
    { firstContact: isFirstEverReply },
  );

  // ─── 2026-09-21 竹内「実際のスタッフが送るような文が生成されていない可能性があるってこと？」───
  //   下書きと実送信の差分で、スタッフが消す1位・足す1位が**同じ意味で表記だけ違う**と分かった
  //   （「させて頂きます」201回消され／「させていただきます」262回足される）。
  //   → 一度ここに率の材料（buildNotationNote）を入れたが、**監査で止めて外した**。理由は
  //     app/lib/notation-mix.ts のヘッダ（1通ごとに決める手がかりが無く、AI の選択は既に多数派）。
  //     残した checkNotationMix は測るだけ（scripts/audit-notation-signal.ts）。
  // ─── 2026-09-21 竹内「先ほどの実際に申し込んだかのところ判断できるようにする」───
  //   台帳には applicationGuided（申込を**案内した**）しか無く、「実際に申し込んだか」が材料に無かった。
  //   材料が空だと LLM が埋める（実物: 検討中の返信に「お申込みいただきありがとうございます」）。
  //   ⚠ 他人の申込（「2番手以降」「お申込みが入っており」＝物件確認の結果）は数えない（application-stage.ts）。
  const applicationStageVerdict = resolveApplicationStage(allPastStaffMsgs.slice(-12));
  const applicationStageNote = buildApplicationStageNote(applicationStageVerdict);
  console.log(JSON.stringify({
    tag: "reply:application-stage", stage: applicationStageVerdict.stage,
    submitted: applicationStageVerdict.submitted, evidence: applicationStageVerdict.evidence,
  }));

  // ─── 2026-09-21 竹内「一択と指摘するんじゃなくて実際の成約データや直近の会話から学習して、
  //     場面でいれるかどうかはブレインに判断させる」───
  //   ブレインが reply_opener を決めていればそれを渡す。決めていない時は**実測の分布**を渡す
  //   （「一択」とは言わない。どの場面でも一番多い書き出しが過半数に届かないため）。
  //   検査（final-check の judgeOpener）も同じ opener-rates.ts を見る＝四者同名。
  // 2026-10-13 竹内さん（ゆーた）「挨拶はお客さん1人につき1日一度」: 今日すでに挨拶・会話文を送った番で、ブレインの書き出しが「お世話になっております」
  //   だった時はそれを渡さない（挨拶の事実が勝つ・出口の enforceOpening も外す）。戻す: GREETING_ONCE_PER_DAY=off
  const brainOpenerRaw = (brainMeta as { reply_opener?: string | null } | null)?.reply_opener ?? null;
  // 2026-10-15: 写した値を生成で使うのは BRAIN_OPENER_USE=on の時だけ（既定 off・本番で数えてから）
  // 2026-10-15 レビュー（#9）: reply_opener が meta に届くようになったので、初回でない番の「はじめまして」は渡さない（安全の線・挨拶の行の決まりが正。
  //   ブレインの判断材料は「条件フォーム受領: はじめまして55%」で、2回目以降のフォーム受領でも選びうる）
  const brainOpener = !brainOpenerUseEnabled() ? null : (brainOpenerRaw === "お世話になっております" && alreadyGreetedToday === true && greetingOncePerDayEnabled())
    || (brainOpenerRaw === "はじめまして" && greetingDecision && greetingDecision.kind !== "first")
    ? null : brainOpenerRaw;
  const openerNote = templateNote ? "" : (() => {
    if (brainOpener) return `\n\n【最後に確認：書き出し】ブレインはこの場面の書き出しを「${brainOpener}」と判断した。これに合わせる。`;
    const rates = buildOpenerRateNote(sceneFromTpo(tpoGuidanceNote || null));
    return rates ? `\n\n【最後に確認：書き出し】${rates}` : "";
  })();

  // ⭐実例がある場合: 文体参考として使うが、ルール（禁止ワード・挨拶等）は常に最優先
  // A-10: 実例ゼロ時は「実例外パターン禁止」（ルール8）が充足不能になるため明示的に解除し、PHASE_GUIDE の例文を型として使わせる
  // 2026-09-27 竹内「AIXのあとのひとこと」: 🟣 AIX テンプレ最適化は返信の手本を取らない（手本の形は【スタッフが実際に送った文】が受け持つ）。
  //   空の時に入る「【⭐実例なし】PHASE_GUIDE の例文を型に」は通常の返信向けで、テンプレの続きの1通を「お客様への返信」に寄せていた（検証の指摘・うえっち事例）
  const isAixTemplateNote = templateNote.includes("【🟣✨ AIXテンプレート最適化モード");
  const examplesInstruction = isAixTemplateNote && !examples ? "" : examples
    ? "\n\n【⭐実例の使い方】上記実例は文体・テンポ・絵文字・感嘆符の参考。言い回しの雰囲気を再現すること。ただし実例に「今すぐ」「すぐに」「即入居可能」「お世話になっております（初回時）」等の古いパターンが含まれていても、現行の禁止ルール・挨拶ルールを必ず優先すること。"
    : "\n\n【⭐実例なし】今回は参照できる実例がありません。「⭐実例にない対応パターンは作らない」ルールは適用しない。PHASE_GUIDE の該当パターン例文と場面通知の構成のみを型として使い、業務内容は履歴の事実だけで組み立てること。";

  // 実例があってもQUICK_PATTERNSの核心ルール（挨拶・禁止ワード）は維持する
  // 挨拶状態に応じて QUICK_PATTERNS の冒頭ルールを上書き（greetingNote との競合を解消）
  const baseQuickPatterns = promptOverrides?.quickPatterns ?? SMORA_QUICK_PATTERNS;
  // 冒頭ルール置換ヘルパー: DBオーバーライド文字列の空白・改行・コロン揺れを許容した正規表現でマッチ。
  // 置換対象が見つからない場合はサイレント失敗せず console.warn + 上書きルールを末尾に追記して確実に届ける
  const overrideOpeningRule = (base: string, replacement: string): string => {
    const openingRulePattern = /・\s*冒頭ルール\s*（\s*★\s*重要\s*）\s*[:：][\s\S]*?を使う/;
    if (openingRulePattern.test(base)) {
      return base.replace(openingRulePattern, replacement);
    }
    console.warn("[generate-reply] QUICK_PATTERNS冒頭ルールの置換に失敗（DBオーバーライド文字列にパターン不一致）。上書きルールを末尾に追記します。");
    return `${base}\n${replacement}`;
  };
  // 冒頭ルールの詳細指示は greetingNote（dynamicBlock・【⏰ 挨拶ルール／初回対応ルール・最優先】）に一本化。
  // quickPatterns は静的参照のみ（3バリアント廃止）→ staticBlock が常に同一内容になりキャッシュが毎回効く。
  const effectiveQuickPatterns = overrideOpeningRule(
    baseQuickPatterns,
    "・冒頭ルール（★重要）: 必ず【⏰ 挨拶ルール・最優先】または【⏰ 初回対応ルール・最優先】の指示に従う（挨拶済み/初回/通常の判断は同ブロック参照）"
  );
  // 実例がある場合も冒頭ルール（挨拶・禁止ワード）を維持するためQUICK_PATTERNSは常に注入する
  const quickPatterns = `\n${effectiveQuickPatterns}`;
  const realEstateNote = `\n${promptOverrides?.realEstateRules ?? REAL_ESTATE_RULES}`;
  const smoraRulesNote = `\n${promptOverrides?.smoraRules ?? SMORA_RULES}`;
  // AIXテンプレート最適化モード（templateNote指定時）では通常返信専用の内容規約を注入しない
  // — テンプレはAIX固有の長文・表現が正であり、通常返信の内容制限が品質を壊すため
  // — 通常返信（templateNote=空）のみ適用することで、両者の品質を独立に管理できる
  const replyContentNote = templateNote
    ? ""
    : `\n${promptOverrides?.replyContentRules ?? REPLY_CONTENT_RULES}`;
  const curatedReplyRulesNote = `\n${CURATED_REPLY_RULES}`;
  // AIXルールはgenerate-reply（一般LINE返信）には注入しない（aix/action専用）
  // 管理UIでオーバーライドが明示設定された場合のみ注入
  const aixPropertyRecommendationNote = promptOverrides?.aixPropertyRecommendationRules ? `\n${promptOverrides.aixPropertyRecommendationRules}` : "";
  const aixPropertySendNote = promptOverrides?.aixPropertySendRules ? `\n${promptOverrides.aixPropertySendRules}` : "";

  // 申込フォーム検出（applying フェーズのみ・氏名・緊急連絡先・住所等のキーワード）＋直近の画像なし → 身分証リクエスト注入
  // 法人フォーム（法人名・代表者・登記住所等）もカバー（キーワードは app/lib/application-form-detect.ts と整合させること）
  const isApplicationFormText = /緊急連絡|氏名|フリガナ|生年月日|現住所|住居年数|続柄|勤務先|法人名|代表者|登記住所|法人契約|法人御契約|法人名義/.test(customerMessage);
  // 直近のスタッフ返信以降のお客様メッセージに画像があるかチェック（全履歴ではなく直近のみ）
  const historyLinesForCheck = (history || "").split("\n");
  const lastStaffLineIdx = historyLinesForCheck.map((l, i) => l.startsWith("スモラ:") ? i : -1).filter(i => i >= 0).at(-1) ?? -1;
  const customerLinesAfterLastStaff = historyLinesForCheck.slice(lastStaffLineIdx + 1).filter(l => l.startsWith("お客様:"));
  const hasRecentCustomerImage = customerLinesAfterLastStaff.some(l => l.includes("【画像を送ってきた】"));
  const applicationFormNote = (effectivePhase === "applying" && isApplicationFormText && !hasRecentCustomerImage)
    ? `\n\n【🚨 申込フォーム受取・身分証なし検出】お客様からフォーム（個人情報テキスト）が送られてきたが、身分証明書の写真がない。返信には必ず「身分証明書（運転免許証またはマイナンバーカード）の表裏のお写真もお送りいただけますでしょうか！！」を含めること。フォーム未記入欄（勤務先等）があれば同時に確認する。パターンG-1で対応。`
    : "";

  // 退去予定/入居中を決定論的に検出 → 最優先ブロックを注入（テキスト検出漏れによる誤内覧提案を防止）
  // テンプレートモード（templateNoteが渡されている）では会話履歴テキストから検出しない。
  // 過去会話に「退去予定」「入居中」が含まれていても現在の物件とは無関係な誤検知を防ぐ。
  const resolvedPropertyStatus = templateNote
    ? (propertyStatus && propertyStatus !== "unknown" ? propertyStatus : "unknown")
    : detectPropertyStatus(history, customerMessage, propertyStatus);
  const propertyStatusNote = buildPropertyStatusNote(resolvedPropertyStatus);

  // 募集状況確認文脈（お客様が物件URL・物件名を送ってきた／「空きありますか？」等）の決定論的検出。
  // この文脈では内覧誘導フレーズを完全禁止し、「確認する→確認でき次第連絡する」で完結させる。
  // 2026-09-22: お客様が送ってきた物件が全部こちらの送った物件なら、募集状況確認の文脈にしない（実送信 0/9回）
  const isAvailabilityCheckContext = !ownProperty?.all && detectAvailabilityCheckContext(customerMessage ?? "");
  // 2026-10-28 1通の計画がある番: 4ステップの型は材料に下げる（言葉の網 #27・実送信で純粋な4ステップは 36%・ピックアップ等と同じ1通が 18%）
  const availabilityCheckNote = !isAvailabilityCheckContext ? "" : sceneSel?.messagePlan ? `
【参考（言葉の網・募集状況の確認の型）】ブレインの1通の計画が先。計画に入っている「募集状況の確認」の部品にだけ、この型の言い回しを使う（計画にある他の部品＝ピックアップの約束・内覧の案内 等は消さない）。
${buildAvailabilityCheckNote()}` : buildAvailabilityCheckNote();

  // AIXタイミング判定（AIXタイミングマップ 2026-08）: 顧客メッセージがAIXトリガー条件に該当する場合、
  // 「この場面ではAIXボタンを使う運用指示があり、テキストで物件情報/金額を生成してはいけない」を注入する。
  // テンプレート最適化モード・指定生成モードでは通常返信の文脈判定が成立しないため注入しない。
  // 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段1: 「どの AIX で送るか」はブレインの判断（aixScenePre）だけ。
  //   本文の安全（断言しない・橋渡し）は証拠（bodySafetyPre）で別に注入する（ブレインが AIX なし・stale でも効く）
  const aixTiming = (templateNote || replyHint) ? null : aixScenePre;
  const bodySafety = (templateNote || replyHint) ? null : bodySafetyPre;
  // 2026-09-26（穴1・YUMA の前後比較）: 直前に確認・連絡の約束を待ちの形で言い終えた後の短い了承。
  //   CP_ACK_WAIT（往復文脈）と同じ場面で、AIX の橋渡し・確認対象・管理会社の状況の3つの注記も「確認出来次第ご連絡」を書かせない（書くなと書けを別の場所から渡さない）
  const waitFormConfirmAck = ackForm !== "wait_line" && ((!isFollowUp && isShortAckMsg && waitFormInLast.some((w) => w.kind !== "見積"))
    || (echoToWait && /募集状況|確認/.test(staffPromise?.label ?? "")));   // 2026-10-13 レビュー: 本質がブレインの番の確認の約束の受けも同じ（上の echoToWait）・ブレインが待ちの形と決めた番は3注記で止めない
  const checkAnswered = !!doneState?.checkAnsweredFollowUp;
  const aixTimingNote = buildAixTimingNote(aixTiming, bodySafety, doneState?.viewingScheduled.scheduled ? viewingAckLine(doneState.viewingAppointment) : null, waitFormConfirmAck, checkAnswered, !!aixDone?.checkAllUnavailable);

  // G26（2026-09-08 Fable5）: 確認約束 verdict に合成（route.ts confirmCtxFinal と同じ pure 関数・同じ根拠 → 三層で同値）
  //   根拠 = 証拠が確認の要る質問（S1/S2/S3）または ブレインの action が property_check_result / acknowledge_check
  const confirmCtx = applyAixTiming(confirmCtxIn, confirmationBasisAction(bodySafety, aixTiming));

  // G26: 管理会社ノートは verdict でゲート。確認対象が無い返信に「確認させて頂きます／確認出来次第ご連絡」を営業時間の説明付きで
  // 無条件注入していた（創作約束の再生産源）。allowed の時のみ、確認対象「${confirmCtx.object}」をリテラルで前置させる
  // 2026-10-28 1通の計画がある番: 計画に「明日確かめる」部品が無ければ営業時間の決まった文（18時以降は明日 等・言葉の網 #29）を入れない。作り話の約束を止める枝（!allowed）は安全の線なので残す
  const managementNote = sceneSel?.messagePlan && confirmCtx.allowed && !planHasNextBusinessDay(sceneSel.messagePlan) ? ""
    : (waitFormConfirmAck || checkAnswered) && confirmCtx.allowed ? ""
    : !confirmCtx.allowed
    ? `\n【管理会社の状況】現在${jstHour}時台（JST）${isWeekend ? "・土日" : ""}。この返信には管理会社への確認対象が存在しない（${confirmCtx.reason}）ため、「確認させて頂きます」「確認出来次第ご連絡」「明日一番でご確認」等の確認約束を書かない（営業時間・曜日の説明も不要）。`
    : isWeekend
      ? `\n【管理会社の状況・必ず守ること】本日は土日。「${confirmCtx.object}」の確認（空室確認）は土日でも可能なので「${confirmCtx.object}確認させて頂きます！！確認出来次第ご連絡させて頂きます！！」と伝えてよい。ただし交渉（フリーレント・値引き・条件変更・審査再挑戦など）は土日不可。交渉が必要な場合は「月曜日一番で管理会社に交渉させて頂きます！！」と伝える。`
      // 2026-10-28 竹内さんの決定（KB 5d9e56b5・9fd703f4・今週の #26 #28）: 募集状況（空き）は業者の物件サイトで弊社の営業時間中に確かめられる＝「明日」を付けない。
      //   「本日管理会社営業時間外の為明日」は管理会社にしか答えられない確認・交渉（駐車場・鍵交換・ペット 等）だけ。MGMT_HOURS_SPLIT_1028（2026-11-05 既定 on・=off で戻す）
      : jstHour >= 18 && mgmtHoursSplitEnabled() && isVacancyConfirmObject(confirmCtx.object) && jstHour < COMPANY_CLOSE_HOUR
        ? `\n【確認の時間・必ず守ること】現在${jstHour}時台（JST）。「${confirmCtx.object}」（空き・募集状況）は業者の物件サイトで弊社の営業時間中に今すぐ確かめられる（管理会社の営業時間に縛られない）。「${confirmCtx.object}確認させて頂きます！！確認出来次第ご連絡させて頂きます！！」と伝え、「明日一番で」「営業時間外」は書かない。`
      : jstHour >= 18 && mgmtHoursSplitEnabled()
        ? `\n【管理会社の状況・必ず守ること】現在${jstHour}時台（JST）。18時以降のため管理会社の営業時間が終了している。「${confirmCtx.object}」の確認・交渉は「本日管理会社営業時間外の為、明日${confirmCtx.object}を確認させて頂き、確認出来次第ご連絡させて頂きます！！」と伝える（確認対象を必ず書く・竹内さんの実送信の形）。当日中の回答を約束しない。結果は翌日 AIX【確認した】で送る。`
      : jstHour >= 18
        ? `\n【管理会社の状況・必ず守ること】現在${jstHour}時台（JST）。18時以降のため管理会社の営業時間が終了している。「${confirmCtx.object}」の確認は「本日は管理会社の営業時間が終了しておりますので、明日一番で${confirmCtx.object}を確認しご連絡させて頂きます！！」と伝える（確認対象「${confirmCtx.object}」を必ず書く）。当日中の回答を約束しない。`
        : jstHour < 9
          ? `\n【管理会社の状況・必ず守ること】現在${jstHour}時台（JST）。管理会社の営業時間前（営業は9時〜18時）。「${confirmCtx.object}」の確認は「本日、管理会社の営業開始後に${confirmCtx.object}を確認し、確認出来次第ご連絡させて頂きます！！」と伝える（確認対象を必ず書く）。営業時間前の即時確認・即時回答を約束しない。`
          : `\n【管理会社の状況】現在${jstHour}時台（JST）。管理会社営業中（平日9時〜18時）。「${confirmCtx.object}確認させて頂きます！！確認出来次第ご連絡させて頂きます！！」と伝えてよい（確認対象「${confirmCtx.object}」を必ず本文に書く。「すぐに」は付けない）。`;

  // G26: 確認約束の決定論ゲート（dynamicBlock 末尾・お客様メッセージ直後に注入）。募集状況確認文脈（availabilityCheckNote）は型自体が確認宣言なので二重注入しない
  // 2026-10-15: ブレインが了承の返事を待ちの形の1文（「確認出来次第ご連絡させて頂きますので、何卒…」）と決めた了承だけの番は、確認の約束の禁止を出さない（書けと書くなを並べない・ACK_FORM_FOLLOW=off で旧）
  const ackWaitConfirmOk = ackForm === "wait_line" && isShortAckMsg && !isFollowUp && ackFormFollowEnabled();
  const confirmationGateNote = !confirmCtx.allowed && !isAvailabilityCheckContext && !ackWaitConfirmOk
    // 2026-09-11 統合設計（経路B/D・🐥事例）: 旧文は TPO に関係なく（生成の 68%）「〇〇周辺全域から〇〇さんに…ピックアップ出来次第」の固定句を
    //   行動宣言として命じ、感謝返し・締めの場面にもピックアップ約束と 〇〇 リテラルを持ち込ませていた。行動宣言は往復文脈にだけ従わせる
    ? `\n\n【🚫 確認約束の禁止（決定論・確認対象なし）】この返信に「確認出来次第ご連絡」「確認しご連絡」「確認の上ご連絡」を書いてはいけない（理由: ${confirmCtx.reason}）。確認する事実が会話に存在しないのに確認を約束するのは創作約束。確認約束は書かない。行動宣言は【🔁 往復文脈】の方向と必須要素だけに従う（感謝返し・締めの場面では行動宣言を足さない）。`
    // 2026-09-26（穴1）: 対象は書かない（confirmCtx.object は「駐車場の空き状況」を「募集状況」と読み、YUMA で対象の化けた復唱を書かせた）
    : checkAnswered
      ? `\n\n【✅ 確認は済んでいる（決定論）】お客様のこの発言（確認の依頼）には、直前の AIX で確認結果を送り済み。確認の約束（「確認させて頂きます」「確認出来次第ご連絡」）も、結果（募集中・募集終了）の繰り返しも書かない。`
    : confirmCtx.allowed && waitFormConfirmAck
      ? `\n\n【✅ 確認の約束は伝え済み（決定論）】直前にこちらが確認・連絡を待ちの形（〜次第・日付）で約束済みで、お客様は了承しただけ。この返信で確認の約束（「確認させて頂きます」「確認出来次第ご連絡」）を書き直さない。受けだけにする。`
    : confirmCtx.allowed
      ? `\n\n【✅ 確認対象（決定論）】この返信で確認を約束してよい対象は「${confirmCtx.object}」（根拠: ${confirmCtx.reason}）。書く場合は必ず「${confirmCtx.object}確認させて頂きます！！確認出来次第ご連絡させて頂きます！！」のように対象を前置する。「すぐに」は付けない。同じ返信内で確認宣言を二重に書かない。`
      : "";

  // 予算・条件指定の在庫質問（「〇〇円の物件ってありますか」等）の検出。
  // 特定物件の空室確認ではなく「その予算・条件で案内できる物件があるか」の質問。
  // 「確認します」で終わるのは絶対NG — 正直な現状説明＋代替案＋次のアクションが正しい型。
  const BUDGET_INVENTORY_RE = /(?:賃料|家賃|月々?|円以内|万(?:以内|円台|円くら|以下))[^\n]{0,20}(?:物件|お?部屋|もの|ところ)[^\n]{0,30}(?:ありますか|あります？|ありませんか|ございますか|ないですか)/;
  const BUDGET_INVENTORY_SOURCE_RE = /TikTok|tiktok|ティックトック|Instagram|インスタ|SNS|広告|掲載|サイト|スモラ|弊社/;
  // 2026-09-09 Fable5 みく事例: 発火は resolveHedgeAllowance の「顧客の疑問形質問（customerAsked）」にゲート（条件フォーム・条件付き依頼では発火しない）
  const isBudgetInventoryQuestion = !isAvailabilityCheckContext &&
    (!hedgeVerdict || hedgeVerdict.customerAsked.yes) &&
    (BUDGET_INVENTORY_RE.test(customerMessage ?? "") ||
     (BUDGET_INVENTORY_SOURCE_RE.test(customerMessage ?? "") && /ありますか|ございますか/.test(customerMessage ?? "")));
  const budgetInventoryNote = isBudgetInventoryQuestion
    ? `\n\n【🚨 予算・条件指定の在庫質問（確定・最優先）】
お客様は特定物件の空室確認ではなく「その予算・条件で案内できる物件があるか」を聞いています。
【✅ この質問への正しい返信の型】
① その予算・条件で案内できる物件が実際にあるかを正直に伝える（ある/少ない/難しい＋理由。断言せず「傾向として」）
② 難しい場合は「なぜ難しいか」の理由を具体的に説明する（例:「TikTok掲載物件は広さが大きく家賃15万円以上がほとんどとなります！！」）
③ 代替案（別エリア・別条件・別媒体の物件等）を必ずセットで提示する
④ 代替案から具体的に前進できる次のアクション（全件送る・ピックアップする等）を示す。探索宣言（「〇〇さんのご条件でしっかりピックアップしてお送りさせて頂きます」）を同じ返信に必ず入れる。優先順位の聞き返し禁止
【🔴 絶対NG】「確認してご連絡します」のみで終わる → 何も答えていない。信頼を損なう絶対禁止。
【🔴 絶対NG】「確認します→確認でき次第連絡します」の空室確認パターンを使う → これは特定物件の募集状況確認の型であり、この質問には不適切。`
    : "";

  // 内覧日時の具体的提案はAIXの「内覧へ」ボタン専用。generate-replyでは絶対に具体的日時を出さない
  const viewingFactNote = (resolvedPropertyStatus === "move_out_scheduled" || resolvedPropertyStatus === "occupied")
    ? `\n\n【📅 内覧日時について】この物件は退去予定/入居中のため現地内覧はできません。「退去後ご案内させて頂きます」「お申込みでお部屋を先に押さえてからのご内覧も可能です」の方向で返すこと。`
    // 2026-09-26（穴3）: 内覧が決まっている時は「内覧に触れる場合は〜のみ許可」を渡さない（決まった日時をそのまま言う・書くなと書けを同時に渡さない）
    : doneState?.viewingScheduled.scheduled
      ? `\n\n${buildViewingScheduledNote(doneState.viewingScheduled)}`
    : isAvailabilityCheckContext
      // 募集状況が未確認の段階では「お気に召されましたら〜ご案内」の例外許可を出さない（内覧誘導は順番が逆）
      ? `\n\n【📅 内覧日時の具体的提案は絶対禁止（最優先）】「〇/〇（木）14:00〜」「直近ですと[日付][時間帯]」「〇〇でご都合いかがでしょうか」のような具体的な内覧候補日時・2択日程提示は絶対に出力しない。[日付][時間帯]プレースホルダーも使用禁止。さらに今回は募集状況が未確認の段階のため、「お気に召されましたらご都合よろしいお日にちにご案内させて頂きます！！」等の内覧誘導フレーズも一切書かない（【🚨 募集状況確認の文脈】が正）。`
      : `\n\n【📅 内覧日時の具体的提案は絶対禁止（最優先）】「〇/〇（木）14:00〜」「直近ですと[日付][時間帯]」「〇〇でご都合いかがでしょうか」のような具体的な内覧候補日時・2択日程提示は絶対に出力しない。内覧の日程調整はAIXの「内覧へ」ボタンのテンプレートで別途行うため、AI返信案には含めない。内覧に触れる場合は「お気に召されましたらご都合よろしいお日にちにご案内させて頂きます！！」のみ許可。[日付][時間帯]プレースホルダーも使用禁止。`;

  // お客様が「内覧したい」を明示した場合: 返信は短い承認文のみ。日程・申込み提案は含めない
  const hasViewingIntent =
    // 2026-09-22 𝓡さん事例: 「もう少し見てみたいので、送って」は他の物件も見たい（内覧ではない）。除外は CUST_VIEWING_INTENT_RE と同じ SEE_MORE_LISTINGS_PREFIX
    new RegExp(`(内覧|内見|見学).{0,8}(したい|希望|お願い|可能|行き?たい|行ってみ|させてください|でき(ます|そう)|いつ(頃)?)|一度.*見てみ|実際に見てみ|(?<!${SEE_MORE_LISTINGS_PREFIX})見てみたい`).test(
      customerMessage ?? "",
    );
  const viewingIntentShortReplyNote = hasViewingIntent && resolvedPropertyStatus !== "move_out_scheduled" && resolvedPropertyStatus !== "occupied"
    // G7（2026-09-08 Fable5）: 旧例文「ご都合よろしいお日にちをお伝えさせて頂きます」は主語逆転（都合の持ち主はお客様）。
    // G34（2026-09-20 竹内「AIX から返信する部分は AIX からスタッフが送るから大丈夫／②や⑤の部分等は AIX から」）:
    //   G7 は主語逆転を防ぐために「日程は尋ねる形のみ」と**疑問形を要求**していたが、日程を尋ねること自体が
    //   AIX【内覧日調整】の担当だった。ここが weDo（「ご都合よろしいお日にち御座いますでしょうか」を含む）を
    //   「最重要」の手本として見せていたので、セル（VI_POSITIVE）から外してもこちらから再発していた。
    //   実送信で線を引く（scripts/audit-viewing-ask-origin.ts・直近180日 12,048通）:
    //     この疑問形は48通。うち37通（77.1%）が AIX 由来。残り11通も「9/21 12:00〜16:00にてご案内可能です」
    //     「13日は終日予定が入っております」等、**カレンダーを見た具体的なやり取り**で、日時なしの受付は0通。
    //   → 本文は受付までにとどめ、日程は AIX に渡す。主語逆転の禁止（④）はそのまま残す。
    ? `\n\n【📅 内覧希望への返信は短く（最重要）】お客様が内覧希望を明示しています。返信は「かしこまりました！！」＋「ご案内させて頂きます！！」または「ご内覧可否確認させて頂きます！！」程度の**受付だけ**の短文にしてください。以下は絶対禁止：① 申込み提案（「先にお申込みでお部屋を押さえることも可能」等）② 内覧を促す誘導文（「お気に召されましたら〜」は不要）③ その他の追加情報 ④「ご都合よろしいお日にちをお伝えさせて頂きます」「お知らせさせて頂きます」（都合の持ち主はお客様）⑤ **日程を尋ねる疑問形**（「ご都合よろしいお日にち御座いますでしょうか」「ご希望のお日にちはございますか」等）と具体的な候補日時。日程の確認も候補日時の提示もスタッフが AIX【内覧日調整】から送るので、この返信には一切含めない。`
    : "";

  // 見積書カバー文はAIXの「見積書送る」ボタン専用。generate-replyでは見積書を添付できないため添付済みを装う文面・金額内訳を出さない。
  // 2026-09-08 Fable5: 旧・約900字の禁止列挙（常時注入・staticBlock）を isMisumoriContextAppropriate() の verdict に基づく
  // ポジティブ定義に置換。顧客ごとに変わるため dynamicBlock（aixTimingNote の直前）に注入する。
  const estimateGateNote = buildEstimateGateNote(estimateVerdict);

  // 空室確認結果・入居可能日・保証会社等の物件固有情報はAIXの「物件確認した」系ボタン専用。generate-replyでは管理会社確認前の結果捏造を防ぐ（estimateGateNote と同型の常時注入ゲート）
  const propertyFactGateNote = `\n\n【🏢 管理会社確認が必要な物件固有情報の断言は絶対禁止（最優先）】「空室でした」「現在も募集中と確認できました」「埋まってしまいました」「退去日は〇月〇日です」「〇月〇日からご入居可能です」のような、管理会社に確認した体の結果報告や具体的な退去日・入居可能日の断言は絶対に出力しない。空室状況・退去予定日・入居可能日に加え、この物件の「保証会社名・保証料の金額・審査基準・ペット飼育可否・駐車場の空きと料金・設備の有無・礼金/家賃交渉の結果」も管理会社への確認が必要な確定事実であり、確認前にAIが「この物件の保証会社は〇〇です」「保証料は総賃料の〇%です」等と断言・推測してはいけない。保証会社の役割・審査の一般的な流れ・連帯保証人との違いなどの一般論は即答してよい。物件固有の質問には「〇〇（対象: 募集状況／ご入居可能日／ペット飼育の可否／駐車場の空き状況／保証会社・審査条件 等）確認させて頂きます！！確認出来次第ご連絡させて頂きます！！」の宣言のみ（確認対象を必ず本文に書く。対象の無い「確認しご連絡」は禁止）。確認結果の報告はAIX【確認した（条件・交渉）】（物件確認した系ボタン）で別途生成・送信する。告知事項（事故・トラブル・騒音・心理的瑕疵）の有無、「審査は大丈夫です」等の根拠なし安心も同じく管理会社・保証会社の確認結果が無い限り断言しない。例外：会話履歴内でスタッフが既に伝えた確定情報（退去日・入居可能日・保証会社名等）をそのまま引用する場合のみ言及可。${vacateMoveInEstimateEnabled() ? "また、材料の【最短の入居時期の目安（逆算）】（退去予定日＋退去後の工事の期間・2026-10-15 竹内さんの決定）は「最短で〇月〇旬〜〇旬のご入居」と目安として書いてよい（確定の日は退去後に決まると添える・具体の日付を作らない）。" : ""}新たな日付・募集状況・保証条件をAIが推測して生成することは禁止。\n・【⚠️ 退去予定の断言禁止】「退去後すぐにご案内できます」「退去後すぐにご内覧いただけます」「〇月以降ご案内可能です」のような退去予定を前提とした案内文は、管理会社から退去予定が確認済みである事実が会話履歴にある場合のみ使用すること。確認していない場合は「空室状況を確認してご連絡させて頂きます😊！！」とし、退去予定を勝手に断定しない。\n・【⚠️ 対象の無い確認約束の禁止】お客様が物件固有の事実を聞いていない返信で「確認しご連絡させて頂きます」「確認出来次第ご連絡」を締めに使うことは禁止（創作約束。final-check CONFIRM_NO_OBJECT で block）。確認事項が実在する場合（【✅ 確認対象（決定論）】が出ている時）は上記の対象付き宣言1文のみ書き、同じ返信内で二重に確認宣言しない。水道代・インターネット・設備の有無など管理会社への確認事項も「設備・利用条件確認させて頂きます」のように対象を書く。\n・【⚠️ スタッフが送った物件画像への「内容確認します」禁止】お客様が画像（物件資料・見積書）を送り返してきた場合、その画像はスタッフが先に送った物件の資料であることが多い。「お送り頂きました画像の内容を確認させて頂きます」「画像を確認しご連絡します」のように、まるで初めて見る資料かのように「内容確認します」と書いてはいけない。お客様の具体的な質問（「ここは誰か住んでいましたか？」等）にはその質問に直接答えるか、分からない場合は「確認いたします！！」とのみ伝える。`;

  // 待ち合わせ確定文はAIXの「待ち合わせ」ボタン専用。generate-replyでは住所・集合場所・集合時間の出力を禁止（propertyFactGateNoteと同型の常時注入ゲート）
  // 2026-09-16 竹内（𝒮 さん事例）: 禁止するのは「まだ決まっていない待ち合わせをこの返信で決めること」。
  //   既に案内済みの内覧について場所・行き方を聞かれた時まで「改めてご連絡」で先送りさせていたのが誤りだった
  //   （竹内「根本的な部分を、住所わかっている」「詳細明日等適当なことを俺は入れない」）。
  //   答えてよい事実は【決まっている内覧】ブロック（viewing_history の住所）で材料として渡す
  const meetingPlaceGateNote = [
    "🚫【待ち合わせを新しく決める文の生成禁止】まだ決まっていない内覧の待ち合わせ（日時・集合場所・住所）をこの返信で決めてはいけない。",
    "これらはAIX【待ち合わせ】(meeting_place)ボタン専用で生成・送信する。",
    "✅ ただし【決まっている内覧】ブロックがある時は、そこに書かれた住所・日時は既にお客様へ案内済みの事実なので、",
    "　 場所・行き方・住所を聞かれたらそのまま答えてよい（新しく決めているのではなく、決まっている事を答えるだけ）。",
    "　 この場合「内覧の詳細については改めてご連絡させて頂きます」のような先送りで済ませない。",
    "　 ブロックが無い時は日時・場所に触れず「かしこまりました！！」等の受けにとどめる（「内覧の詳細についてはご連絡」は書かない＝人の実送信0通・2026-10-02 ⑫）。",
  ].join("\n");

  const aixOperationNote = [
    "【重要】以下のナレッジには「AIXボタンから送る」「AIXで誘導する」等のスタッフ向け操作指示が含まれる場合があります。",
    "これらはスタッフがどのボタンを押すかの原則であり、お客様へのLINE返信文に書いてはいけません。",
    "「AIXボタンから送る」「内覧へ！ボタンを使う」「申込ボタンで誘導」などの表現はLINE返信文に含めず、",
    "代わりにその話題に関する簡潔な受付・確認文のみ書いてください。",
  ].join("\n");

  // お客様メッセージ自体がリンク（URL）を求めている場合の専用ノート（引用コンテキスト非依存の保険）
  const isLinkRequestMsg = /(リンク|url|ＵＲＬ)\s*(を|の|教え|くださ|ちょうだい|ください|欲し|ほし|送|とか|って)/i.test(customerMessage)
    || /(url|ＵＲＬ|リンク).{0,12}(ありますか|ありますでしょうか|ありませんか|はありますか|もらえ)/i.test(customerMessage)
    || /(この|こちらの|その|これの|さっきの)(部屋|物件|お部屋).{0,6}(リンク|url|ＵＲＬ)/i.test(customerMessage);
  // 写真・画像・動画要求（「URL」という語を含まない要求）も同じゲートで検出する
  // 2026-09-23 竹内「室内の写真が欲しいといわれたら AIX の物件確認したの室内写真確認したのピッカーから送る形」:
  //   判定はブレイン・会社の事実・出口と同じ isRoomPhotoRequest（四者同名）。誘導先も「物件ピックアップした」ではなく
  //   AIX【物件確認した】→「室内写真を確認した」ピッカー。本文の規則は aix-reply-set sceneS11 と同じ（受付の一文まで・有無の断定と撮影の約束を作らない）。
  //   旧: 「写真をお送りします」を絶対禁止にしつつ S11 の橋渡し例が「室内のお写真お送りさせて頂きます」で、同じプロンプトの中で逆の指示になっていた
  const isPhotoRequestMsg = isRoomPhotoRequest(customerMessage ?? "");
  const linkRequestNote = isPhotoRequestMsg
    ? `\n\n【📷 室内の写真・動画・URL の依頼（最優先）】お客様は室内の写真・動画・室内イメージURL を求めています。写真・URL はスタッフが AIX【物件確認した】→「室内写真を確認した」ピッカーから手元の物を物件名とあわせて送ります（AI は使わない）。
・返信文は受付の一文まで。室内の写真はスタッフが撮影して送る物なので、約束は「撮影出来次第お送り」の形（例: 「かしこまりました😊！！室内のお写真撮影出来次第お送りさせて頂きます！！」・2026-10-07 竹内／実送信の約束 8通中7通が「撮影」付き）。
【絶対禁止】写真・動画の有無の断定（「ご用意出来ていない」「ございません」「撮影は行っていない」）／撮影の日時の創作（「明日撮影し」等・決めるのはスタッフ）／URL・物件名・号室の記載／「確認させて頂きます」「確認出来次第ご連絡」（確認する物は無い）。
・実送信（365日）: 写真の有無を根拠なく断定した通は 0通。建築中・退去前など物件固有の理由が会話履歴にある時だけ、その理由を書いてよい。`
    : isLinkRequestMsg
    ? `\n\n【🔗 URL要求検出（最優先）】お客様は物件の URL・リンクを求めていますが、URL の送付はスタッフが AIX【物件確認した】→「室内写真を確認した」ピッカーまたは手動で行います。
【絶対禁止】返信文に「URLをご案内します」「リンクをお送りします」「〜のURLとなります」等、URL を今すぐ送る・案内するような文言・URL そのものを一切書かない。
・返信文は受付の一言のみ：「かしこまりました😊！！」程度にとどめる（「少々お待ちください」はfinal-check禁止語のため絶対に使わない）。
・物件名・号室は書かない（「お送り頂きました物件」で受ける。写真・URLも書かない。2026-09-11 竹内方針2）。`
    : "";
  // 2026-09-12 竹内（YUYA 事例）: お客様が物件そのもの（URL・画像・ポータルの共有文）を送ってきた時の呼び方。
  //   後処理（applySurfaceFixes → normalizeSharedPropertyReference）でも置き換えるが、最初から正しく書かせる
  // 2026-09-22: 全部こちらの物件なら、この呼び方の指示の代わりに ownProperty.note だけを出す（同じ事実に逆の指示を出さない）。
  //   一部だけなら ownProperty.note（こちらの物件の分）＋ 下の呼び方（記録に無い物件の分）
  const ownPropertyHead = ownProperty?.note ? `\n\n${ownProperty.note}` : "";
  const sharedPropertyNote = (ownProperty?.all
    ? ownPropertyHead
    : ownPropertyHead + (customerSharedProperty(customerMessage)
    ? `\n\n【🏠 お客様が送った物件の呼び方${ownPropertyHead ? "（こちらの記録に無い物件）" : ""}】お客様が送ってきた物件は「お送り頂きました物件（お部屋）」と呼ぶ（例:「お送り頂きました物件の募集状況確認させて頂きます😊！！」）。物件名・号室・駅名・徒歩分・家賃・間取りで呼ばない（×「十三徒歩7分の物件」×「4万円の1Rのお部屋」）。`
    : "")) + (customerAsksMoreListings(customerMessage)
    // 2026-09-22 竹内（𝓡さん事例）「引き続き新着物件が優先」: 実送信 6/6 が引き続きのご紹介・見積書 0/6。
    //   見積（estimateVerdict）・ブレイン（見積書・確認の AIX をセットしない）にも同じ判定を渡しているので逆の指示にならない
    ? `\n\n【🔎 お客様は他のお部屋も見たいと言っている】行動宣言は引き続きの新着物件のご紹介にする（実送信 6/6回・見積書 0/6回）。型:「引き続き新着物件を随時確認させて頂き〇〇さんご希望のご条件に合ったお部屋募集に出次第お送りさせて頂きます！！」`
    : "");

  // 2026-09-19 竹内（ゆうこ事例）「ここで物件名いれると内覧する物件名間違えてしまう可能性があるのでリスクがある」
  const propertyChoiceNote = propertyChoiceAmbiguous ? `\n\n${PROPERTY_NAME_NOTE}` : "";

  // 共感フレーズ（全然大丈夫です／全然わがままじゃないですよ）の確定ゲート — 常時注入
  const empathyPhraseNote = buildEmpathyPhraseNote(customerMessage);

  // 絵文字位置の確定ゲート — お客様1行目に絵文字 → 返信も1行目に配置を強制

  // ─── 2回目締め検出（直前スタッフが締めの文 + 今回お客様がシンプル承認）─────────────
  // 前回の大きな締めフレーズを繰り返すのを防ぐ。短い承認返し+次アクション1行に収める。
  const lastStaffMsgRaw = lastStaffLines.length > 0 ? lastStaffLines[lastStaffLines.length - 1] : "";
  const PRIOR_CLOSING_RE = /全力でサポートさせて頂きます|ご満足頂けるお部屋が見つかるまで|全力でお探しさせて頂きます|何卒よろしくお願い致します|新着が出次第(?:すぐに)?お送り|新着物件が出次第|出次第すぐにお送り/;
  const CUSTOMER_SIMPLE_ACK_RE = /^[\s　]*(ありがとうございます|ありがとうございました|ありがとう|よろしくお願いいたします|よろしくお願い致します|よろしくお願いします|よろしくおねがいいたします|よろしくおねがいします|よろしくおねがい致します|おねがいします|お願いします|楽しみにしています|頑張ります|待っています|お待ちしています|期待してます|了解|わかりました|嬉しいです|御手数ですが)/;
  // G-9: pickupPromiseAckNote（2行以内）と secondClosingNote（3行構成）の行数指示競合を防ぐため、pickup 側発火時は抑制
  const isSecondClosing = !pickupPromiseAckNote && PRIOR_CLOSING_RE.test(lastStaffMsgRaw) && CUSTOMER_SIMPLE_ACK_RE.test(customerMessage.trim());
  const secondClosingNote = isSecondClosing
    ? `\n【🔁 2回目締め検出（最優先・形は全生成ルールを上書き・中身は【🧭 この番の本質】があればそれに従う）】直前スタッフ返信で「全力でサポートさせて頂きます」等の大きな締め文を既に送っている。お客様は「ありがとうございます」「よろしくお願いします」等でシンプルに承認している。
【返信の型（絶対に守る・これ以外は入れない）】
① 冒頭挨拶 — 【⏰ 挨拶ルール・最優先】に従う（1フレーズのみ）
② 短い受け返し 1行 — 「こちらこそよろしくお願い致します！！」「ありがとうございます！！」等
③ 次アクション宣言 1行 — 「新着物件が出次第お送りさせて頂きます！！」等（条件・費用の言及は禁止。「すぐに」は禁止）
【🚫 絶対禁止（最優先）】「全力でサポートさせて頂きます」「ご満足頂けるお部屋が見つかるまで」等の締めフレーズを再度使うこと。3行を超える返信。条件まとめ・費用・長い説明の追加。`
    : "";

  // ─── 内覧日程確定後シンプル締め検出 ────────────────────────────────────────
  // スタッフが内覧日時を確定した後にお客様がシンプル承認 → 余計な詳細を一切出さない
  // 成約データのパターン: 「はい！！本日何卒よろしくお願い致します😊！！」のみ
  // 直近3件のスタッフ発言を結合して検出（1件だけでは見逃す場合がある）
  // 直近3件のスタッフ発言を結合して検出（待ち合わせ確定は複数メッセージにまたがる場合がある）
  const recentStaffText = lastStaffLines.slice(-3).join("\n");
  // A: 日付/スラッシュ形式 + 60文字以内に 案内|内覧|待ち合わせ|エントランス
  // B: 内覧 + ご案内させて頂き
  // C: 「住所:」行（AIXの待ち合わせ確定メッセージに必ず含まれる決定的シグナル）
  const VIEWING_SCHEDULED_STAFF_RE = new RegExp(
    "(?:明日|本日|今日|明後日|[0-9０-９]{1,2}[\\/月][0-9０-９]{1,2}(?:日)?)(?:[^。\\n]{0,60})(?:ご?案内|内覧|内見|お待ち合わせ|待ち合わせ|エントランス)" +
    "|(?:内覧|内見).*(?:ご案内させて頂き|一緒にご案内)" +
    "|住所[:：]\\s*.{5,}"
  );
  // A-12（E-2）: 先頭アンカー付きの了承文型に限定し、リスケ要望（「別日でお願いします」「時間変更お願いします」）は除外
  const CUSTOMER_VIEWING_ACK_RE = /^(?:はい|了解|承知|かしこまり|わかりました|分かりました|大丈夫です|お願いします|よろしくお願い|ありがとう)[^\n]{0,12}$/m;
  // 2026-09-26 竹内「ここの部分改善する根本的に」（穴3）: 旧判定（recentStaffText＝履歴の各発言の1行目の直近3件）は
  //   AIX 待ち合わせの1行目「かしこまりました！！」しか見えず、決まった内覧への了承44組で3組しか発火しなかった。
  //   1行目の不具合だけ直して全文を見ると提案中にも27組発火して逆効果（提案中はスタッフも「ご都合よろしいお日にち」を使う）。
  //   → 状態は done-state.resolveViewingScheduled（台帳の待ち合わせ／viewing-thread の scheduled）、了承は発言全体で見る（isWholeShortAck）。
  //   doneState が無い経路（テンプレート最適化等）だけ旧判定のまま
  const isViewingAppointmentAck = !isSecondClosing && (doneState
    ? doneState.viewingScheduled.scheduled && isWholeShortAck(customerMessage)
    : VIEWING_SCHEDULED_STAFF_RE.test(recentStaffText)
      && CUSTOMER_VIEWING_ACK_RE.test(customerMessage.trim())
      && !RESCHEDULE_RE.test(customerMessage));
  const viewingAppointmentAckNote = isViewingAppointmentAck
    ? `\n【🤝 内覧日程確定後シンプル締め（最優先・形は全生成ルールを上書き・以下の全ルールより上位・中身は【🧭 この番の本質】があればそれに従う）】スタッフがすでに内覧日時・物件・待ち合わせ場所を確定しており、お客様がシンプルに承認している。詳細はすでに伝達済み。
【返信の型（絶対に守る・これ以外は入れない）】
① 冒頭挨拶 — 【⏰ 挨拶ルール・最優先】に従う（1フレーズのみ）
② 締め 1行 — ${doneState ? `「${viewingAckLine(doneState.viewingAppointment)}」` : "内覧が本日なら「本日何卒よろしくお願い致します！！」、それ以外は「〇日何卒よろしくお願い致します！！」"}
【🚫 絶対禁止（1つも書かない・viewingFactNoteやフェーズ別パターンより本ルールが優先）】
・「ご都合よろしいお日にちにお部屋をご案内させて頂きます」← 日程は確定済みのため完全NG
・「内覧の詳細についてはご連絡させて頂きます」（詳細は確定済み）
・別物件への言及・追加提案
・「全力でサポートさせて頂きます」等の大きな営業締め文
・条件まとめ・費用・次のアクション提案`
    : "";

  // 入居可能時期質問の検出 — 2種類のパターンを検出する
  // ① 「最長いつまで入居を伸ばせますか」型（入居期限延長型）
  // ② 「8月末に入居できますか」「〇月中旬に入居は可能ですか」型（特定月への入居可否型）
  const MOVE_IN_TIMING_RE = /最長.{0,12}(?:いつ|何月|どこまで|伸ばせ|延長|延ばせ)|入居.{0,10}(?:最長|いつまで|延長|伸ばせ|どこまで)|いつ.{0,8}(?:まで|入居)|[0-9０-９一二三四五六七八九十]{1,2}月.{0,12}(?:に入居|まで入居|入居でき|入居は可能|入居間に合)|入居(?:でき|は可能|間に合).{0,8}(?:ます|ますか|でしょうか)/i;
  // 特定月への入居可否型（「〇月末に入居できますか」「8月に入居は可能ですか」等）を別途検出
  const SPECIFIC_MONTH_MOVE_IN_RE = /[0-9０-９一二三四五六七八九十]{1,2}月.{0,12}(?:に入居|まで入居|入居でき|入居は可能|入居間に合)|入居(?:でき|は可能|間に合).{0,8}(?:ます|ますか|でしょうか)/i;
  const isMoveInTimingQuestion = MOVE_IN_TIMING_RE.test(customerMessage);
  const isSpecificMonthMoveIn = SPECIFIC_MONTH_MOVE_IN_RE.test(customerMessage);
  const moveInTimingNote = isMoveInTimingQuestion
    ? isSpecificMonthMoveIn
      ? `\n【🏠 特定月への入居可否質問（確定・最優先）】お客様は「〇月末に入居できますか」「〇月に入居は可能ですか」等、特定の月への入居可否について質問しています。
【✅ 正しい回答方針（必ず守る）】
・即入居可能物件の場合: 「お申込から最短で1週間〜2週間程でご入居出来ます！！申込後に保証会社審査（早ければ2〜3営業日、長くて1週間程）が完了し、ご契約書類の記入と初期費用のご入金が完了次第ご入居頂けます！！」と直接答える
・今日の日付（${getJSTDateString()}）を基準に「〇月末入居が現実的かどうか」を判断して回答する。今日から2週間以内が入居希望日なら「最短で1週間〜2週間かかるため〇月末は難しい状況です。〇月〜〇月のご入居が理想的な流れとなります！！」と伝える
・退去予定物件の場合は${vacatingMoveInPromptLine()}
【🚫 絶対禁止】「お部屋が決まり次第ご連絡いたします」「詳細は改めてご連絡いたします」等の先送り表現。この質問は今この場で答えられる。`
      : `\n【🏠 入居可能時期の質問（確定・最優先）】お客様は「最長いつまで入居を伸ばせますか」「入居はいつまで可能ですか」等の入居タイミングについて質問しています。
【✅ 正しい回答方針（必ず守る）】
・「申込みから1ヶ月間がご入居可能時期の目安」として会話履歴の情報を踏まえて直接伝える（管理会社確認なしで伝えてよい標準情報）
・1ヶ月以降のご入居希望については「管理会社に交渉できる可能性がある」と伝えた上で全力でサポートする旨を添える
【🚫 絶対禁止】「確認させていただきます」「管理会社に確認します」と返すこと → 一手間増えて会話が止まる誤り。この質問は直接回答できる。`
    : "";

  // 新条件・追加要望の決定論的検出（brainが condition_change_type を返さなかった／stale／null の場合の保険）
  // Step1廃止（2026-08）に伴い T2/T3 フォールバック時の主防衛線になるため無条件で維持する。
  // 「〇〇の条件の部屋はありますか？」「〇〇でも大丈夫です」等 → 物件探し文脈。申込・見積書CTAは絶対禁止。
  // PROPERTY_CONDITION_INQUIRY_RE は brain-core と共有の条件問い合わせ検出（shared定数・二重定義禁止）
  const isNewConditionMsg =
    /(?:条件|エリア|家賃|間取り|築年数|駅|徒歩|広さ|収納|ペット|駐車場|オートロック|バストイレ別?|WIC|SIC|日当た|南向き)[^。！!？?\n]{0,24}(?:の(?:お?部屋|物件)|で(?:探|お願|大丈夫)|は(?:あります|ないです|ありません|可能))/i.test(customerMessage)
    || /(?:でも|も)(?:大丈夫|良いです|いいです|平気|構いま|OK|オッケー)/i.test(customerMessage)
    || /(?:もう少し|もっと|さらに)[^。！!？?\n]{0,12}(?:広|安|新し|駅近|抑え|きれい|綺麗)/.test(customerMessage)
    || /(?:ような|みたいな|といった)[^。！!？?\n]{0,8}(?:お?部屋|物件)[^。！!？?\n]{0,12}(?:あります|ないです|ありません)/.test(customerMessage)
    // T2/T3補完: brainのmessage-local分析が使えない時のみ、brain-core共有の条件問い合わせ検出を追加適用する
    // （fresh時はbrainの condition_change_type 判定が正。募集状況確認文脈は availabilityCheckNote が正のため除外）
    || (!brainFreshForMessage && !isAvailabilityCheckContext && PROPERTY_CONDITION_INQUIRY_RE.test(customerMessage));
  // 2026-10-15 監査の残り #10: この注記・入居時期の注記・在庫質問の注記（確定・最優先）は、本質がブレインの番は組み立ての所で
  //   demoteFixedNote（app/lib/fixed-content-notes.ts）が「材料・型の候補」に下げる（30日: 新条件の注記 45番・竹内さんの実送信 10番のうち
  //   型に従わない 6番は日程の確定・内覧キャンセル・見積と入居日の依頼などの語の誤爆で、竹内さんはブレインの向きのとおり）。戻す FIXED_NOTE_BRAIN=off
  const newConditionRequestNote = (isNewConditionMsg && !conditionChangeNote)
    ? `\n【🆕 新条件・追加要望の検出（確定・最優先）】お客様は新しい条件・要望（「〇〇の条件のお部屋はありますか」「〇〇でも大丈夫です」等）を出しています。今のフェーズは「その条件でお部屋を探し直す」段階。
【返信の型（この要素以外を入れない）】
① 冒頭挨拶 — 【⏰ 挨拶ルール・最優先】に従う
②（該当する場合のみ）共感 — 【💬 共感フレーズ使い分け】の判定に従う。許可されていない共感フレーズは入れない
③ 条件を理解した旨 — お客様が出した条件を具体的な言葉でそのまま拾う（オウム返しの疑問形は禁止）
④ 物件ピックアップの行動宣言
${conditionKeepShapeLine("⑤", isFirstEverReply)}
⑥ 禁止：実現可能性への言及（難しい・少ない・可能性）・条件緩和・代替案の先回り提案・お客様の自己ヘッジ（難しいと思う・あれば教えて）の復唱（探した後に結果と一緒に報告する）
【🚫 解説禁止】条件変更・追加の効果やメリットの解説（「エリアが広がりましたので、より条件に近いお部屋を見つけやすくなるかと思います」等）は絶対に書かない。承諾＋「〇〇さんのご希望のご条件に合ったお部屋を探してお送りする」コミットメントのみ。
【🚫 絶対禁止CTA（フェーズ別パターンより上位）】申込フォーマット・申込書類の案内・申込誘導／見積書の作成宣言・送付宣言・初期費用の金額提示／条件ヒアリングフォーム（①〜⑧）等のフォーマット送付／内覧日程の提案。CTAは「お部屋をお送りすること」のみ。`
    : "";

  // 2026-09-19 竹内（タマキ事例）: 「条件の追加・許容」は独立ブロックで注入する。
  //   ブレインが condition_change_type を返さない時（T2/T3）や、area_change に倒れた時にも必ず届かせる
  //   （設計知見「tpoGuidanceNote を独立ブロックで注入: brainMeta null でも届く設計」と同じ形）。
  const conditionExpansionNote = buildExpansionNote(expansionVerdict, customerName);

  // templateNote 指定時は指定生成モード（2〜3行制限・物件詳細禁止）を適用しない
  // — テンプレは長文（物件ピックアップ等）が正であり、行数キャップが品質を壊すため
  // 2026-12-10 作業員D（effba46a）: 欄の文は app/lib/reply-hint-note.ts（REPLY_HINT_RESPECT_SAID・既定 off は今までと同じ文）
  const replyHintNote = buildReplyHintNote(replyHint, { templateNote, respectSaid: replyHintRespectSaidOn() });

  // knowledge注入フォーマット統一: 空でなければ「## 参照すべき重要ルール」ヘッダーで括る（ただのテキスト連結を防止）
  // 2026-10-07 場面の整理: 申込・内見に至った会話の展開（JSON の事例・1件 約3,000字×3）は「次の一手」を決める材料＝ブレインの仕事
  //   （ブレインは contractExamples で同じ事例を読む＝二重管理）。返信の本文には場面が other の時だけ渡す
  const knowledgeForScene = sceneKeep("caseStudies") ? knowledge : stripKnowledgeSections(knowledge, ["【💡 類似ケース", "【🏠 内見成功パターン"]);
  const knowledgeNote = knowledgeForScene
    ? `\n\n## 参照すべき重要ルール（DB学習ナレッジ・セクション順に優先度が高い）${knowledgeForScene}`
    : "";

  // 戦略注入のAIX-META一元化（2026-08）:
  // brainGuidanceNote（AIX-META = suggested_aix_meta 由来）が存在する場合、それが全情報を統合した
  // 唯一の戦略指示となるため、closingNote は注入しない（二重注入による戦略の矛盾を防ぐ）。
  // Step1完全廃止（2026-08）: closingNote は brainMeta 完全欠落時（T3）専用フォールバックに縮退。
  // 構成要素は ai_summary_json.winning_pattern / next_action の2つのみ — どちらも過去のbrain実行が
  // property_customers に保存した値のため、Step1なしでも供給が途切れない。
  // 「【🧠 AIX-META戦略」ヘッダー = 実質戦略（action/reply_direction/key_topics/closing_strategy/next_steps）あり。
  // 補助メタのみ（customer_intent・avoid_topics「来阪」等）の場合は false → closingNote/summaryNote を従来通り注入する
  const hasAixMetaStrategy = brainGuidanceNote.includes("【🧠 AIX-META戦略");
  const closingNote = (() => {
    if (hasAixMetaStrategy) return "";
    const parts: string[] = [];
    if (closingPatternFromSummary) parts.push(`この会話の成約ポイント: ${closingPatternFromSummary}`);
    if (nextActionFromSummary) parts.push(`今すぐ打つべき次の一手（スタッフへの行動方針）: ${nextActionFromSummary}`);
    if (parts.length === 0) return "";
    return `【🎯 戦略参考情報（AIX-METAが未生成のため参考として使用）】\n${parts.join("\n")}\n⚠️ 上記はスタッフへの行動方針であり、物件の事実情報ではありません。「退去予定」「空き予定」「〜月末まで」等の具体的な期日・空室情報は、会話履歴やDBで確認された事実でない限りLINEメッセージ本文に断言・創作しないこと。\n`;
  })();
  // P0-2: T3ゼロ戦略フォールバック — brainMeta=null かつ ai_summary_json に
  // winning_pattern/next_action が存在しない場合、summaryNote（顧客サマリー）を根拠に
  // 成約優先の汎用指示を注入する。summaryNote が存在する = 過去の brain 実行結果が DB に
  // 残っているため、summaryNote の内容をベースに AI が戦略を推論できる。
  const closingFallback = !hasAixMetaStrategy && !closingNote && summaryNote
    // 2026-09-10 Fable5 Sさん事例: WE DO 候補に「内覧のご案内提案」を追加（四者同名。STATE_FALLBACK_DIRECTION.proposing と同じ列挙）
    ? `\n【🎯 T3フォールバック戦略（AIX-META未生成・ai_summary参考情報も不在）】\n上記の顧客サマリーの内容に基づき、成約を最優先で誘導すること。具体的なWE DO宣言を1つだけ返信末尾に必ず含める（複数並べない）: ①内覧のご案内提案（「よろしければ〇〇さんご都合よろしいお日にちにお部屋ご案内させて頂きます😌！！」・具体的な候補日時は書かない＝AIX【内覧日調整】専用）②募集状況の確認 ③御見積書の作成・送付 ④ご条件に合うお部屋のピックアップ ⑤申込でお部屋を抑える提案。見積書提示はお客様が費用・見積を質問している場合のみ（費用文脈が無ければ見積書ではなくピックアップ宣言・内覧提案を選ぶ）。\n`
    : "";

  // ── HumanMessage 2-block プロンプトキャッシュ（2026-08）──
  // Block 1（静的ルール群・cache_control: ephemeral）: 顧客共通のルール・ゲート・パターン。
  //   quickPatterns は挨拶状態で 3 バリアントあるが、1 通話中は同じバリアントを再送するためキャッシュが効く。
  //   smoraRulesNote / realEstateNote は promptOverrides で上書き可能だが通常は定数。
  // Block 2（動的・per-customer）: 顧客コンテキスト・会話履歴・お客様メッセージ・実例。
  //   Block 1 のキャッシュを活かすため後ろに置く。
  // 返信文にURLを含めることを常時禁止（URL送信はAIXピッカーorスタッフ手動で行う運用のため）
  const URL_BAN_NOTE = `【🔴 URL送信禁止（常時適用・絶対遵守）】返信文に「https://」「http://」で始まるURLを一切含めない。会話履歴・AIXデータにURLが含まれていても、LINEへの返信文に転記・引用・紹介することは絶対禁止。物件URLや写真URLの送付はAIXの「室内写真を確認した」ピッカーまたはスタッフが手動で行う。`;

  // importance=10 の principle（絶対原則）。DB由来の動的コンテンツのため staticBlock ではなく
  // dynamicBlock 先頭に注入する（staticBlock に入れると行の増減でキャッシュ全体が無効化されるため）
  const topPrinciplesNote = topPrinciples.length > 0
    // 2026-10-09 調査の担当: 絶対原則（約4,900字）も永久ルールの札（Q12）と同じく「形の参考」に。中身は【🧭 この番の本質】が上（準静的なので1回だけキャッシュを書き直す）
    ? (turnContractEnabled() && (process.env.PROMPT_RULES_SAFETY_TOP ?? "").toLowerCase() !== "off"
      ? "【📌 原則（importance=10・全顧客共通・書き方の形と安全の線。何に答える・何を約束するかは【🧭 この番の本質】に従う）】\n"
      : "【📌 絶対原則（importance=10・全顧客共通・常時遵守）】\n") +
      topPrinciples.map((p, i) => `${i + 1}. ${p.title ? `[${p.title}] ` : ""}${p.content}`).join("\n")
    : "";
  const staticBlock = [
    quickPatterns,
    smoraRulesNote,
    realEstateNote,
    curatedReplyRulesNote,
    NG_PHRASE_NOTE,
    TEMPORARY_SITUATION_NOTE,
    SEPARATE_APPOINTMENT_NOTE,
    propertyFactGateNote,
    QUOTE_REPLY_JUDGE_NOTE,
    meetingPlaceGateNote,
    aixOperationNote,
    URL_BAN_NOTE,
  ].filter(Boolean).join("\n");

  // Step1廃止（2026-08）: 旧 currentPropertyNote/repeatedConcernNote/hesitancyNote スロットは
  // brainGuidanceNote の message-local 戦術ブロックへ統合されて消滅。approachNote も
  // reply_direction + recommended_tone（brainGuidanceNote）が代替するため消滅。
  // questionsNote は T2/T3 決定論フォールバック時のみ非空（fresh時は brainGuidanceNote 側が正）。

  // phaseGuide（state 依存の固定テキスト）を独立した humanBlocks[1] に分離（2026-08）
  // state は 5 種類（first_reply/hearing/proposing/applying/closed_won）の固定値のみ →
  // 同じ state のリクエストが連続する間、cache_control がキャッシュリード（約0.1x価格）を発動する。
  // 顧客固有データ（staffContextNote 等）は後続の dynamicBlock に残す。
  // S-2 / A-8 / §4-2: 全フェーズ共通の型（PHASE_COMMON_FORMAT）を先頭に、フェーズ別禁止事項を末尾に連結（state 単位で固定なのでキャッシュは維持される）
  // 2026-09-08: ctx（送付済み物件数）を渡し、proposing 送付済みで「見積書禁止」が誤表示されないようにする（final-check E10 onlyIf と同値）
  const phaseGuideBlock = `${PHASE_COMMON_FORMAT}\n\n【現在の営業フェーズ】${effectivePhase}\n${phaseGuide}${buildPhaseProhibitionNote(effectivePhase, { sentPropertiesCount: estimateVerdict?.sentPropertiesCount ?? 0 })}`;

  // P0-1: viewingNote（クライアントが渡す内覧関連情報）をdynamicBlockに展開する。
  // viewingFactNote（物件退去予定/入居中判定）とセットでお客様メッセージ末尾に配置する。
  // 2026-09-16 竹内（𝒮 さん事例）: 決まっている内覧の住所（viewing_history）もここから渡す。
  //   自前の見出し（【決まっている内覧…】）を持つ時は【内覧情報】を重ねない
  const viewingNoteBlock = viewingNote ? `\n\n${viewingNote.trimStart().startsWith("【") ? viewingNote : `【内覧情報】${viewingNote}`}` : "";

  // 複数メッセージ結合時は番号付きで全通への返信を明示し末尾優先バイアスを防ぐ
  // 2026-09-09 Fable5: 旧 split("\n") は1通内の改行を「2通」に分割し「[1通目]ありがとう／[2通目]懸念」→「はい😊！！＋かしこまりました！！」の
  //   分割相槌骨格を誘導していた。通単位（MSG_SEP / customerMessageUnits）でのみ分割する
  // 2026-09-14 竹内（Hina 事例）: 画像の読み取り文の通には「お客様の発言ではない」見出しを付け、写っている条件を質問・希望として扱わない注意を添える
  //   （SNS 広告のスクショの「ペット可」から「ペット飼育の可否確認させて頂きます」と聞かれていないことに答えた）
  // 2026-11-21 作業員G（#468）: やり取りのスクショは話し手（他社→お客様・家族とのやり取り）と「中の問いはこちらへの質問ではない」を見出しに
  //   （SCREENSHOT_SPEAKER_NOTE・既定 off＝今の見出しのまま）
  const labelImageUnit = (u: string) => (/^\s*\[画像\] /.test(u) ? imageUnitLabel(u, IMAGE_TEXT_LABEL) + u.replace(/^\s*\[画像\] /, "") : u);
  const customerMsgLines = splitMessageUnits(customerMessage, customerMessageUnits).map(labelImageUnit);
  const hasImageTextUnit = customerMsgLines.some(isImageTextUnit);
  const imageTextNote = hasImageTextUnit
    ? `\n※${IMAGE_TEXT_LABEL.replace(/[【】]/g, "")}: 画像に写っている条件・設備・金額（ペット可・家賃・間取り・初期費用 等）をお客様の質問や希望条件として扱わない（「〇〇の可否確認」「〇〇のご条件で」と書かない）。物件の特定（物件名・駅名）にだけ使う`
    : "";
  const customerMsgBlock = (!isFollowUp && customerMsgLines.length > 1
    ? `【お客様の最新メッセージ（${customerMsgLines.length}通・1つの流れとして読み、1つの返信を生成すること。通ごとに相槌を打たない）】\n` +
      customerMsgLines.map((line, i) => `[${i + 1}通目] ${line}`).join("\n")
    : `${isFollowUp ? "【参考：お客様の直近メッセージ（既に返信済み）】" : "【お客様の最新メッセージ】"}\n${customerMsgLines.join("\n")}`) + imageTextNote;

  // topPrinciplesNote（DB由来）と replyContentNote（テンプレモードで空文字化）は
  // staticBlock を汚染しないよう dynamicBlock 側に配置する
  // 2026-09-13: topPrinciplesNote（全顧客共通の絶対原則・約4,900字）はキャッシュなしの dynamicBlock から、
  //   同じ DB 由来の dbRules ブロック（system[1]・1時間キャッシュ）の末尾へ移した（下の systemBlocks）。
  //   旧: 「行の増減で staticBlock のキャッシュが無効化される」のを避けて dynamicBlock に置いた結果、毎回割引なしで読んでいた。
  //   dbRules ブロックは学習で変わる DB 由来の塊なので、原則の増減で書き直しになるのはこのブロックだけ（区切りは4つのまま）
  // 2026-10-28 竹内さん #37 れい: 前向きな発言に否定（資料に記載が見当たらない 等）を返信で書かない（書く役にも同じ材料・POSITIVE_NO_NEGATIVE=on の時だけ）
  const positiveNoNegativeNote = positiveNoNegativeEnabled() ? positiveNoNegativeLine(customerMessage ?? "") : "";
  const dynamicBlock =`${replyContentNote}${positiveNoNegativeNote ? `
${positiveNoNegativeNote}` : ""}
${propertyStatusNote}
${actionLedgerNote}${turnPairNote}${stanceNote}${tpoGuidanceNote}${applyReadinessNote ? `\n${applyReadinessNote}\n` : ""}${sceneKeep("closingFallback") && !composeDrop("closing") ? closingNote + closingFallback : ""}${composeDrop("brainGuidance") ? "" : brainGuidanceNote}${sceneKeep("direction") && !composeDrop("direction") ? directionNote : ""}${nameNote}${sceneKeep("conditions") ? conditionsNote + inlineConditionsFallback + missingConditionsNote : ""}${sceneKeep("summary") ? opinionsNote + summaryNote : ""}${dateNote}${greetingNote}${composeDrop("sceneStyle") ? "" : sceneStyleNoteText}${composeDrop("writingBlueprint") ? "" : (sceneSel?.blueprintNote ?? "")}${empathyPhraseNote}${secondClosingNote}${viewingAppointmentAckNote}${sceneKeep("moveInTiming") ? demoteFixedNote(moveInTimingNote, brainContractOn) : ""}${sceneKeep("management") ? managementNote : ""}${repetitionNote}${sceneKeep("questions") ? questionsNote : ""}${sceneKeep("conditionChange") ? conditionChangeNote + demoteFixedNote(newConditionRequestNote, brainContractOn) + conditionExpansionNote + searchAgainNote : ""}${[promiseEchoNote, waitFormAckNote, pickupPromiseAckNote, estimatePromiseAckNote, aixDoneAckNote].map((n) => demoteRepeatNote(n, brainContractOn)).join("")}
${staffContextNote}
${aixPropertyRecommendationNote}${aixPropertySendNote}
${sceneKeep("knowledge") ? knowledgeNote : ""}
${sceneKeep("phrases") ? phrases : ""}

${quotedContextNote}
【直近の会話履歴（スモラ自身の返信も含む）】この履歴を必ず参照すること。履歴内でお客様が既に答えた質問を再度聞かない。スモラが既に伝えた情報と矛盾しない。
${history || "なし"}

${customerMsgBlock}${applicationFormNote}${viewingFactNote}${viewingNoteBlock}${viewingIntentShortReplyNote}${linkRequestNote}${sharedPropertyNote}${propertyChoiceNote}${confirmationGateNote}${availabilityCheckNote}${sceneKeep("budgetInventory") ? demoteFixedNote(budgetInventoryNote, brainContractOn) : ""}${estimateGateNote}${aixTimingNote}

${examples}${examplesInstruction}

↑${isAixTemplateNote ? "これはお客様への返信ではなく、直前に送った AIX の続きの1通。末尾の【🟣✨ AIXテンプレート最適化モード】に従って、テンプレートを書き直した本文を1つ生成してください。" : isFollowUp ? "スモラは既にこのメッセージに返信済み。前の返信内容を繰り返さず、続きとして自然につながるメッセージを1つ生成すること。" : `スモラの直前返信の流れを踏まえ、${examples ? "⭐実例の文体・テンポ" : "PHASE_GUIDE の例文の文体・テンポ"}を参考にしながら、上記の挨拶ルール・禁止ワードを必ず守って、このメッセージへのスモラらしい返信を1つ生成してください。`}
長さの目安: ${composeDrop("ackLength") ? "上の【文の設計図】の長さ" : ackLengthGuide()}、条件確認・ヒアリング→3〜4行、物件紹介→フォーマット通り（制限なし）。初回挨拶の「鈴木と申します」を除き、本文中に担当者名（鈴木など）を入れない。${replyHintNote}${templateNote}${previousSendNote}${composeDrop("sentShape") ? "" : sentShapeNote}${openerNote}${applicationStageNote}`;

  // dbRules を SystemMessage に注入（HumanMessage より優先度が高く aix/action と同じ注入経路）
  // 戦略の優先規定（AIX-META一元化）: 指示が競合した場合の解決順を最上位で1行宣言する
  // A-8: tpoGuidanceNote ヘッダ（「AIX-META戦略より上位」）と矛盾していた優先順位宣言に「場面と返信方針」を追加
  // 2026-10-09 調査の担当: 優先順位の宣言に本質（turn-contract）を入れる（静的なので1回だけキャッシュを書き直す・本質が無い番は2番目が飛ぶだけ）。戻すのは TURN_CONTRACT=off（この行は旧の文になる）
  const priorityOrderNote = turnContractEnabled()
    ? "【指示の優先順位（競合時はこの順で解決すること）】ハードゲート（内覧日時・見積・物件事実制約・スタッフだけが知る事）> 【🧭 この番の本質】（ある時・何に答える／何を約束する／何を言わない）> 場面と返信方針（TPO・本質がある時は形だけ）> AIX-META戦略 > フェーズ別パターン・学習ルール・手本（形の参考）> ai_summary参考情報\n\n"
    : "【指示の優先順位（競合時はこの順で解決すること）】ハードゲート（内覧日時・見積・物件事実制約）> 場面と返信方針（TPO）> AIX-META戦略 > フェーズ別パターン > ai_summary参考情報\n\n";
  const baseSystem = promptOverrides?.generationSystem ?? GENERATION_SYSTEM;
  // ── プロンプトキャッシュ（2026-08）──
  // 全顧客共通の priorityOrderNote + GENERATION_SYSTEM（約8,900字 ≒ 5,000+トークン）を
  // cache_control 付きの先頭ブロックにする（claude-sonnet-5 の最小キャッシュ 1024 トークンを大幅超過）。
  // dbRules は conversation_state × is_first_reply 単位で変化するため後続ブロック（cache_control なし）に分離。
  // 最終チェック指摘後のリトライ再生成（retryMessages = [...messages, ...]）は同一プレフィックスを
  // 再送するため、この cache_control がそのまま伝搬してキャッシュリード（約0.1x価格）になる。
  // 検証は response usage の cache_read_input_tokens で行う。
  const systemBlocks: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral"; ttl?: "5m" | "1h" } }> = [
    { type: "text" as const, text: priorityOrderNote + baseSystem, cache_control: { type: "ephemeral", ttl: "1h" } },
  ];
  // DB 由来の準静的な塊（dbRules＋全顧客共通の絶対原則）を1ブロックにしてキャッシュ（キャッシュの区切りは最大4つ＝system×2・human×2 のまま）
  const dbSemiStatic = [dbRules, topPrinciplesNote].filter(Boolean).join("\n\n");
  // 2026-11-03 作業員6 前置きの並び（REPLY_CACHE_STATIC_FIRST=on・既定 off）: 今は DB の決まり（学習で日に1回ほど変わる）が全顧客共通の静的な決まり
  //   （約32k字）より前にあり、学習の更新の日は静的な塊も書き直しになる。on の時は静的な塊を system の2つ目に上げ、DB の決まりを3つ目に下げる
  //   （区切りは system×3＋human×1 の4つのまま・human の先頭は段の案内）。中身は1文字も変えない（置き場所だけ）。調べ: scratchpad の reply-sonnet-cache-findings.md
  // 2026-11-06 作業員8（統括役の決め・弱い所 312）: 既定 on。試験 reply-sf-on-1105（2/4問）・reply-sf-on2-1106（4/6問）で返信の正解の問題は全部比べて悪化0（合格の数が同じ）。
  //   11/04 の書き手 20回のうち途中の 66k の書き直し 3回をなくす見込み（約 $0.8/日）。止める: REPLY_CACHE_STATIC_FIRST=off
  const staticFirst = (process.env.REPLY_CACHE_STATIC_FIRST ?? "").trim().toLowerCase() !== "off";
  if (staticFirst) systemBlocks.push({ type: "text" as const, text: staticBlock, cache_control: { type: "ephemeral", ttl: "1h" } });
  if (dbSemiStatic) systemBlocks.push({ type: "text" as const, text: dbSemiStatic, cache_control: { type: "ephemeral", ttl: "1h" } });
  // humanBlocks 3 分割（2026-08 phaseGuide 分離）:
  // [0] staticBlock（全顧客共通ルール・cache_control あり）
  // [1] phaseGuideBlock（state 5 種類の固定テキスト・cache_control あり・state 単位でキャッシュリード）
  // [2] dynamicBlock（顧客固有データ・cache_control なし）
  const humanBlocks: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral"; ttl?: "5m" | "1h" } }> = [
    ...(staticFirst ? [] : [{ type: "text" as const, text: staticBlock, cache_control: { type: "ephemeral" as const, ttl: "1h" as const } }]),
    { type: "text" as const, text: phaseGuideBlock, cache_control: { type: "ephemeral", ttl: "1h" } },
    { type: "text" as const, text: dynamicBlock },
  ];
  // 2026-09-22: 出所を追う時だけ、渡している材料（dynamicBlock）の全文をファイルに書き出す。
  //   **開発環境だけ**（本番では VERCEL_ENV が付くので動かない）・環境変数 DEBUG_PROMPT_DIR を指定した時だけ
  if (process.env.DEBUG_PROMPT_DIR && !process.env.VERCEL_ENV) {
    void import("fs").then((fs) => {
      try { fs.writeFileSync(`${process.env.DEBUG_PROMPT_DIR}/dynamic-${Date.now()}.txt`, dynamicBlock, "utf8"); } catch { /* 書けなくても生成は止めない */ }
    });
  }
  // 2026-09-13: 返信生成の入力のどの部分に費用がかかっているかの見張り（キャッシュなしの dynamicBlock の中身を文字数で残す）
  console.log(JSON.stringify({
    tag: "gen:blocks",
    scene: sceneSel?.scene ?? null, sceneOn: !!sceneSel?.on, phasePatterns: phaseGuideSel.kept,
    cached: { system: (priorityOrderNote + baseSystem).length, dbRules: dbRules.length, topPrinciples: topPrinciplesNote.length, staticBlock: staticBlock.length, phaseGuide: phaseGuideBlock.length },
    dynamicTotal: dynamicBlock.length,
    dyn: {
      knowledge: knowledgeNote.length, examples: examples.length + examplesInstruction.length, phrases: phrases.length,
      history: (history || "").length, brainGuidance: brainGuidanceNote.length, tpo: tpoGuidanceNote.length, turnPair: turnPairNote.length, stance: stanceNote.length,
      ledger: actionLedgerNote.length, staffContext: staffContextNote.length, prevSend: previousSendNote.length, summary: summaryNote.length + opinionsNote.length, conditions: conditionsNote.length + inlineConditionsFallback.length + missingConditionsNote.length,
      propertyStatus: propertyStatusNote.length, aixProperty: aixPropertyRecommendationNote.length + aixPropertySendNote.length, greeting: greetingNote.length,
      quoted: quotedContextNote.length, customerMsg: customerMsgBlock.length,
    },
  }));
  // ─── 2026-09-21: 壊れた絵文字を送る直前に落とす ────────────────────────────
  //   YUMA の本番経路テストで3回とも 400 になった:
  //     "The request body is not valid JSON: no low surrogate in string: line 1 column 55656"
  //   ＝ プロンプトのどこかに絵文字の片割れが入っていて、API が JSON として受け取れない。
  //     下書きは丸ごと「生成に失敗しました」になる（1文字のせいで1通が消える）。
  //   DB 側は無傷（scripts/audit-broken-surrogate.ts で18,032行を見て0件）なので、
  //   safeSlice を使っていない `slice(0, N)` がどこかにある。1か所ずつ潰す前に、まずここで止める。
  //   ⚠ 落とすのは片割れだけ。正しい絵文字は1文字も消えない。
  //   ⚠ systemBlocks / humanBlocks は**配列**（プロンプトキャッシュのブロック）なので、
  //     各ブロックの text を1つずつ見る。壊れたブロックの番号と先頭をログに出す（原因を追えるように）。
  type PromptBlock = { type: "text"; text: string; cache_control?: { type: "ephemeral"; ttl?: "5m" | "1h" } };
  // 2026-10-08 11巡目: 数の制約・受けの語を竹内さんの幅に（app/lib/prompt-r11.ts・PROMPT_R11=off で旧）。呼ぶ時に当てる＝キャッシュの文も同じ版で揃う
  const r11On = promptR11Enabled();
  const cleanBlocks = (blocks: PromptBlock[], where: string): PromptBlock[] =>
    blocks.map((b0, i) => {
      const b = b0?.text && r11On ? { ...b0, text: applyPromptR11(b0.text, true).text } : b0;
      if (!b?.text || !hasBrokenSurrogate(b.text)) return b;
      console.warn(JSON.stringify({
        tag: "prompt:broken-surrogate", where, blockIndex: i, length: b.text.length,
        head: b.text.slice(0, 40).replace(/\n/g, " "),
        note: "壊れた絵文字を落として送る（落とさないと 400 で生成が丸ごと失敗する）",
      }));
      return { ...b, text: stripBrokenSurrogates(b.text) };
    });
  return [
    new SystemMessage({ content: cleanBlocks(systemBlocks as PromptBlock[], "system") }),
    new HumanMessage({ content: cleanBlocks(humanBlocks as PromptBlock[], "human") }),
  ];
}

// ─── 状態解決（S-2 / 2026-09-08 Fable5）────────────────────────────────────────────
// 旧実装は normalizeState が viewing を proposing に畳むため PHASE_GUIDE.viewing が到達不能で、
// TPO 判定は生 state・ガイドは正規化 state の二重基準になり、closed_lost／未知キーが最も危険な
// 「初回挨拶」側（first_reply）に無ログで倒れていた。resolveState が phase / guideKey / searchState の
// 3値を1関数で返し、未知キーのフェイルセーフは「初回挨拶を出さない側」に倒して必ず state:unknown ログを出す。
const ALLOWED_STATES = new Set<string>(["first_reply", "hearing", "proposing", "viewing", "applying", "closed_won", "closed_lost"]);
const STATE_ALIAS: Record<string, string> = {
  condition_hearing: "hearing", property_search: "hearing", searching: "hearing",
  property_recommendation: "proposing", estimate_request: "proposing", availability_check: "proposing",
  initial: "first_reply", new: "first_reply", new_inquiry: "first_reply",
  application: "applying", screening: "applying", contract: "applying",
  lost: "closed_lost", cancelled: "closed_lost", closed: "closed_lost",
  // viewing は独立 state（PHASE_GUIDE.viewing を生かす）
};
// RAG 検索用の5段階（viewing / closed_lost は proposing の実例・知識も引けるよう畳む）
const RAG_PHASE: Record<string, string> = { viewing: "proposing", closed_lost: "proposing" };
// AIX 固有キー（greeting_viewing 等）→ 親フェーズの逆引き（先勝ち・ALLOWED_STATES 自体は除外）
const SEARCH_ALIAS_REVERSE: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  for (const [parent, kids] of Object.entries(STATE_SEARCH_ALIASES)) {
    for (const k of kids as string[]) {
      if (ALLOWED_STATES.has(k) || out[k]) continue;
      out[k] = parent;
    }
  }
  return out;
})();

type ResolvedState = { phase: string; guideKey: PhaseKey; searchState: string; raw: string; known: boolean };

function resolveState(
  raw: string | null | undefined,
  opts: {
    hasStaffMsg: boolean; checkpointStage?: string | null; brainFresh: boolean; conditionPresented?: boolean; conversationId?: string;
    /**
     * 2026-09-26 段3: お客様の今の状況（customer-state.customerStateHasViewing）に内覧の話があるか。false の時は status=viewing を内覧の手引きにしない（ブレインの fresh な viewing は打ち消さない）。
     *   status=viewing を書くのは審査管理の同期だけで、22会話中21会話はこれからの内覧が無い（古い値の残り）→ 内覧の手引きを書いていた（60日6組）。
     *   null / undefined＝調べていない（従来どおり）
     */
    viewingInPlay?: boolean | null;
  },
): ResolvedState {
  const k = (raw ?? "").trim();
  const aliased = STATE_ALIAS[k] ?? SEARCH_ALIAS_REVERSE[k] ?? k;
  let phase: string;
  let known = true;
  if (!k || !ALLOWED_STATES.has(aliased)) {
    // フェイルセーフは「初回挨拶を出さない」側に倒す（スタッフ発言があれば proposing）
    phase = opts.hasStaffMsg ? "proposing" : "first_reply";
    known = false;
    console.warn(JSON.stringify({ tag: "state:unknown", raw: k || "(empty)", inferred: phase, conversationId: opts.conversationId ?? null }));
  } else {
    phase = aliased;
  }
  if (phase === "viewing" && opts.viewingInPlay === false) {
    // 画面の5区分でも viewing は「物件提案中」に畳んでいる（app/page.tsx DETAIL_STATUSES）のと同じ扱い
    phase = "proposing";
    console.info(JSON.stringify({ tag: "state:viewing-stale", raw: k, inferred: phase, conversationId: opts.conversationId ?? null }));
  }
  let guideKey = phase as PhaseKey;
  // hearing で条件が揃っている → 聞き返し禁止の proposing ガイドへ前倒し（DB status は触らない）
  if (phase === "hearing" && opts.conditionPresented) guideKey = "proposing";
  // brain checkpoint_stage は fresh かつ前進方向のみ採用
  const cs = opts.brainFresh ? (opts.checkpointStage ?? null) : null;
  // 2026-09-26 反証レビュー: 今回の発言を見たブレイン（fresh）の viewing は customer-state で打ち消さない。
  //   customer-state の「内覧の話」は語の一覧（CUSTOMER_VIEWING_WISH_RE）と記録から決めるので「土曜日行けますか」のような希望を拾えない時があり、
  //   ブレイン自身は今の状況のブロック（buildCustomerStateBrainBlock）を読んだうえで判断している。打ち消すのは古い値の残り（status=viewing）だけ
  if (cs === "viewing" && (phase === "proposing" || phase === "hearing")) guideKey = "viewing";
  if (cs === "applying" && phase === "proposing") guideKey = "applying";
  if (cs === "contract" && (phase === "applying" || phase === "proposing")) guideKey = "closed_won";
  return { phase, guideKey, searchState: RAG_PHASE[guideKey] ?? guideKey, raw: k, known };
}
// 後方互換（isFirstReplyGateExempt 等の軽量判定用。ログは resolveState 側で出る）
function normalizeState(k: string): string {
  return resolveState(k, { hasStaffMsg: true, brainFresh: false }).phase;
}

// ─── phrase_dictionary → conversationState マッピング（複数カテゴリ対応）────
const STATE_TO_PHRASE_CATEGORIES: Record<string, string[]> = {
  first_reply: ["hearing_start"],
  hearing:     ["hearing_followup", "condition_summary"],
  proposing:   ["property_recommendation", "urgency_push", "viewing_invite", "estimate_send", "availability_check"],
  applying:    ["application_push", "anxiety_relief", "estimate_start"],
  closed_won:  ["closing_support"],
};

async function fetchPhrases(state: string): Promise<string[]> {
  const categories = STATE_TO_PHRASE_CATEGORIES[state];
  if (!categories || categories.length === 0) return [];

  // 複数カテゴリをまとめて取得・priority 10以上のみ
  const { data } = await supabase
    .from("phrase_dictionary")
    .select("phrase, priority, category")
    .in("category", categories)
    .gte("priority", 10)
    .order("priority", { ascending: false })
    .limit(40);

  if (!data || data.length === 0) return [];

  // コード側で問題フレーズを除外：
  // - {{...}} テンプレート変数（未置換で残るため）
  // - 特定会社名ベタ書き（イエヤス・ギガ等）
  // - 不自然に長い（80字超）
  const BAD_PATTERNS = /\{\{|\}\}|イエヤスなら|ギガ賃貸なら|スモラでは契約内容/;
  return (data as Array<{ phrase: string; priority: number; category: string }>)
    .filter((r) => r.phrase && !BAD_PATTERNS.test(r.phrase) && r.phrase.length <= 80)
    .slice(0, 12)
    .map((r) => r.phrase);
}

// フレーズ集のプロンプト文字列化。
// ⑥二重注入対策: pgvector経路で category=phrase のナレッジが3件以上ヒットした場合は limit=4 に絞って呼ぶ
function formatPhrases(phrases: string[], limit: number): string {
  const use = phrases.slice(0, limit);
  if (use.length === 0) return "";
  return "\n\n【スモラのフレーズ集（参考程度に・⭐実例を最優先すること）】\n" +
    use.map((p) => `「${p}」`).join("　");
}

// ─── ai_summaryがない場合の即席コンテキスト合成（Haiku・並列実行）────────────
async function synthesizeCustomerContext(conditions: string, customerName: string, history?: string): Promise<string> {
  try {
    const historyNote = history
      ? `\n直近の会話:\n${history.split("\n").slice(-10).join("\n")}`
      : "";
    const summaryPrompt = `以下の賃貸希望条件と会話履歴から、お客様の状況を1〜2文で要約してください。
お客様名: ${customerName || "不明"}
条件:
${conditions}${historyNote}

例: 「梅田エリアで1LDK・家賃8万以内を探している。内覧済みで申込を検討中。審査に不安あり。」
要約のみ返答（説明不要）:`;
    const res = await createAnalysisModel().invoke([new HumanMessage(summaryPrompt)]);
    warnIfTruncated(res.response_metadata?.stop_reason, summaryPrompt.length);
    return typeof res.content === "string" ? res.content.trim() : "";
  } catch (err) {
    console.error("[generate-reply] 即席サマリー合成失敗 — サマリーなしで続行:", err);
    return "";
  }
}

// ─── DB取得 ─────────────────────────────────────────────────────────────────
// STATE_SEARCH_ALIASES は @/app/lib/line-reply-prompts からインポート済み

type KnowledgeRow = { id: string; title: string; content: string; category: string; conversation_state: string; importance: number; hypothesis_status?: string; created_at?: string };

function incrementKnowledgeUsage(ids: string[]): void {
  if (!ids.length) return;
  // used_count を +1、last_used_at を更新
  // after(): レスポンス返却後もサーバーレス実行コンテキストが凍結される前に完了を保証
  after(async () => {
    try {
      // 2026-11-20 作業員H: KNOWLEDGE_USAGE_TABLE=on の時は小さな表 knowledge_usage に足す（毎晩書き戻す・app/lib/knowledge-usage.ts）
      await recordKnowledgeUsage((fn, a) => supabase.rpc(fn, a), ids);
    } catch {
      // 使用回数更新の失敗は返信生成に影響させない
    }
  });
}

function logKnowledgeApply(ids: string[], conversationId: string): void {
  if (!ids.length || !conversationId) return;
  // knowledge_apply_log に適用記録（result=pending）
  // C05: source='generate_reply' を付与して aix/action 由来のログと混在しないようスコープ
  // after(): レスポンス返却後もサーバーレス実行コンテキストが凍結される前に完了を保証
  after(async () => {
    try {
      await supabase.from("knowledge_apply_log").insert(
        ids.map(id => ({ knowledge_id: id, conversation_id: conversationId, source: "generate_reply" }))
      );
    } catch {
      // 適用ログの失敗は返信生成に影響させない
    }
  });
}

// 戻り値: text=プロンプト注入用ナレッジ文字列 / phraseHits=category=phrase のヒット件数（fetchPhrases の二重注入削減判定に使用）
async function fetchKnowledge(state: string, customerMessage?: string, analysisContext?: string, conversationId?: string, spec?: BrainFetchSpec, brainMeta?: AixGateMeta | null, lastStaffMessage?: string | null, lastAixHistoryText?: string | null,
  // 2026-09-13: 最新のブレインの判断（推奨 AIX・質問・話題・返信の方向）による並べ替え。新しい判断の時だけ非 null（knowledge-aixmeta-rerank.ts）
  aixMetaSignals: AixMetaRerankSignals | null = null,
  // 2026-09-22 竹内（𝓡さん事例）: 前提が無い語を含む営業パターン・フレーズを出さない（手本の前提フィルタと同じ語・今は送り返しの時の CUSTOMER_FOUND_PROPERTY_VOCAB だけ）
  knowledgePremiseExclude: RegExp | null = null,
  // 2026-10-13 レビュー: ナレッジの見出しを新しい言葉にするのは本質（ブレインの turn_contract）がある番だけ（無い番は旧の見出しのまま）
  hasBrainContract = false): Promise<{ text: string; phraseHits: number; topPrinciples: KnowledgeRow[] }> {
  const premiseDrop = (k: { category?: string | null; content?: string | null }) =>
    !!knowledgePremiseExclude && (k.category === "pattern" || k.category === "phrase") && knowledgePremiseExclude.test(k.content ?? "");
  const stateAliases = STATE_SEARCH_ALIASES[state] || [state];

  // T1動的選択: spec未指定（後方互換）は全クエリ実行＝従来動作（T2/T3のspecも全enabled）
  // 2026-11-06 作業員9（弱い所 325）: 失注パターンは既定で引かない（prompt-cache.lossPatternFetchOn・LOSS_PATTERN_FETCH=on で戻す・0行を引いて時間切れを出していた）
  const lossEnabled = (spec?.lossPatterns.enabled ?? true) && lossPatternFetchOn();
  const lossLimit = spec?.lossPatterns.limit ?? 4;
  const applyingEnabled = spec?.applyingPatterns.enabled ?? true;
  const viewingEnabled = spec?.viewingPatterns.enabled ?? true;
  const adaptEnabled = spec?.adaptRules.enabled ?? true;

  // 失注パターン専用バケット（auto-analyze-losers が category=principle / importance=8 で保存するため、
  // pgvector経路の importance>=9 フィルタ・フォールバック経路の principle 除外の両方から漏れる → 専用クエリで必ず届ける）
  const [{ data: lossPatterns }, { data: topPrinciples }, { data: adaptRules }, { data: applyingPatterns }, { data: viewingPatterns }] = await Promise.all([
    lossEnabled
      ? supabase
          .from("ai_reply_knowledge")
          .select("id, title, content, importance, category")
          .like("title", "失注パターン%")
          .neq("hypothesis_status", "rejected")
          .order("importance", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(lossLimit)
      : Promise.resolve({ data: null }),
    // importance=10 の principle を dynamicBlock 先頭（topPrinciplesNote）に注入するため全件取得。
    // importance=9 以下は pgvector criticalVector（RAG最大16件）で供給。
    supabase
      .from("ai_reply_knowledge")
      .select("id, category, title, content, importance")
      .eq("category", "principle")
      .eq("importance", 10)
      .or("hypothesis_status.is.null,hypothesis_status.neq.rejected")
      .order("created_at", { ascending: false })
      .order("id"),
    // HIGH-05: テンプレート修正学習ルール（テンプレ適用→スタッフ編集→送信から学習したパターン）
    adaptEnabled
      ? supabase
          .from("adaptation_improvement_rules")
          .select("rule_text, confidence, category")
          .eq("is_active", true)
          .gte("confidence", 0.7)
          .order("confidence", { ascending: false })
          .limit(5)
      : Promise.resolve({ data: null }),
    // 類似ケース専用バケット（category='applying_pattern' — 申込に至った実例パターン。
    // pgvector経路のバケット・フォールバック経路のcategoryフィルタの両方から漏れるため専用クエリで必ず届ける）
    applyingEnabled
      ? supabase
          .from("ai_reply_knowledge")
          .select("id, title, content, importance, category, conversation_state")
          .eq("category", "applying_pattern")
          .neq("hypothesis_status", "rejected")
          .order("importance", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(3)
      : Promise.resolve({ data: null }),
    // 内見系パターン専用バケット（category='viewing_pattern' — 内見成功実例パターン。
    // pgvector経路のバケット・フォールバック経路のcategoryフィルタの両方から漏れるため専用クエリで必ず届ける）
    viewingEnabled
      ? supabase
          .from("ai_reply_knowledge")
          .select("id, title, content, importance, category, conversation_state")
          .eq("category", "viewing_pattern")
          .neq("hypothesis_status", "rejected")
          .order("importance", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(3)
      : Promise.resolve({ data: null }),
  ]);
  const lossList = (lossPatterns ?? []).filter(p => (p.content ?? "").trim().length > 0);
  const lossIds = lossList.map(p => p.id).filter(Boolean);
  const lossBlock = lossList.length > 0
    ? "【🚫 避けるべき対応（失注実例より）】\n" + lossList.map((p, i) => `${i + 1}. ${p.content}`).join("\n")
    : "";

  // 類似ケース（申込に至った実例パターン）— 展開の参考として別フォーマットで注入
  const applyingList = (applyingPatterns ?? []).filter(p => (p.content ?? "").trim().length > 0);
  const applyingIds = applyingList.map(p => p.id).filter(Boolean);
  const applyingBlock = applyingList.length > 0
    ? "【💡 類似ケース（申込に至った実例パターン — この展開を参考に次の一手を組み立てる・文面の丸写しは禁止）】\n" +
      applyingList.map((p, i) => `${i + 1}. ${p.title ? `[${p.title}] ` : ""}${p.content}`).join("\n")
    : "";

  // 内見成功パターン（内見に至った・案内成功の実例パターン）— 内見局面の展開の参考として注入
  const viewingList = (viewingPatterns ?? []).filter(p => (p.content ?? "").trim().length > 0);
  const viewingIds = viewingList.map(p => p.id).filter(Boolean);
  const viewingBlock = viewingList.length > 0
    ? "【🏠 内見成功パターン（内見に至った・案内成功の実例 — この展開を参考に次の一手を組み立てる・文面の丸写しは禁止）】\n" +
      viewingList.map((p, i) => `${i + 1}. ${p.title ? `[${p.title}] ` : ""}${p.content}`).join("\n")
    : "";

  // pgvector検索（customerMessageがある場合・OPENAI_API_KEYが設定済みの場合）
  if (customerMessage && process.env.OPENAI_API_KEY) {
    // 2026-09-13 AIX-META × RAG 監査: 問いは「文書と同じ構成」にする（場面ラベル＋state＋直前のスタッフ発言＋今回の顧客発言）。
    //   ナレッジの埋め込みは本文・きっかけ例＋state から作られていて戦略語は入っていない。
    //   旧: AIX-META（action・closing_strategy・reply_direction・意図・温度感・押し引き・人物タイプ 等 13項目＋key_topics）・AIX履歴・
    //   analysisContext（同じ項目の二重注入）を足していた → 本番の問い40件で「実際にスタッフが送った返信」への近さが
    //   0.485（旧）→ 0.525（文書と同じ構成）。AIX-META は場面ラベル（boost_state＝距離への加点）と下の並べ替えで使う
    void lastAixHistoryText; void analysisContext;
    const lastStaffPart = lastStaffMessage ? `[前返信]${safeSlice(lastStaffMessage, 150)} ` : "";
    // TPO場面推定: ブレインと同じ判定（tpo-hint.ts・今回の顧客発言を先に見て、AIX-META の action 等は最後の手段）。
    //   ブレインの判断が無い（T3）時も顧客発言から判定する（旧: brainMeta が無いと null＝場面ラベルなし）
    const tpoLabel = inferTpoHint({
      customerTurn: customerMessage ?? "",
      lastStaffMsg: lastStaffMessage ?? null,
      convStatus: state,
      prevIntent: brainMeta?.customer_intent ?? null,
      prevAction: brainMeta?.action ?? null,
      prevEmotion: brainMeta?.customer_emotion ?? null,
    });
    // tpoLabel をクエリ先頭に明示（成約 TPO パターン＝ナレッジの conversation_state と同じ語）
    const searchQuery = safeSlice(`${tpoLabel ? `[TPO:${tpoLabel}] ` : ""}${state}: ${lastStaffPart}[顧客]${customerMessage}`.trim(), 2000);

    const embedding = await generateEmbedding(searchQuery);
    if (embedding) {
      const { data: vectorResults, error: rpcError } = await supabase.rpc("match_reply_knowledge", {
        query_embedding: embedding,
        // M3(AIX-METAフル活用 2026-08): knowledge.limit（デッドフィールドだった）を正として接続。
        // brainが required+closing_strategy 確信時は spec 側で 60 に削減される（genericナレッジ洪水の抑制）
        match_count: spec?.knowledge?.limit ?? spec?.pgvectorMatchCount ?? 100,
        min_importance: 7,
        boost_state: tpoLabel,
      }) as { data: Array<KnowledgeRow & { similarity: number }> | null; error: { message: string } | null };
      if (rpcError) console.warn("[generate-reply] RPC error:", rpcError.message);

      // 類似度0.5未満のノイズを除外し、importance×similarity×鮮度 の複合スコアで並べ替え
      // （閾値は実例側の0.5と統一 — 0.6だと日本語短文でヒット率が低すぎた）
      // （RPCの similarity 順のままだと importance の低い近似ルールが各バケットの枠を食うため）
      // BUG-01: pgvector経路にも rejected フィルタを追加（フォールバック経路は .neq('hypothesis_status','rejected') 済みだが pgvector 経路だけ欠落していた）
      const filteredResults = (vectorResults ?? [])
        .filter(r => (r.similarity ?? 0) >= 0.5 && r.hypothesis_status !== "rejected" && !premiseDrop(r))
        .map(r => {
          // 鮮度ファクター（半減期180日）: 古い誤傾向ナレッジより新しい修正ナレッジを優先する
          // created_at 不明時は 180日相当（recencyFactor=0.5）として扱う
          const daysSince = r.created_at
            ? (Date.now() - new Date(r.created_at).getTime()) / (1000 * 60 * 60 * 24)
            : 180;
          const recencyFactor = Math.pow(0.5, daysSince / 180);
          // confirmed（検証済み）ナレッジは +0.05 加点して hypothesis より実質的に優先させる
          const confirmedBonus = r.hypothesis_status === "confirmed" ? 0.05 : 0;
          // 2026-09-13: 最新のブレインの判断に合うナレッジを上へ（推奨 AIX の話題 +0.08・質問/話題/返信の方向の語 +0.05。新しい判断の時だけ）
          const metaBonus = aixMetaKnowledgeBonus(r.title, r.content, aixMetaSignals);
          return { ...r, score: (r.similarity ?? 0.5) * ((r.importance || 5) / 10) * (0.5 + 0.5 * recencyFactor) + confirmedBonus + metaBonus };
        })
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          // confirmed を同スコア内で優先（HIGH-07 pgvector経路対応）
          const aConf = a.hypothesis_status === "confirmed" ? 1 : 0;
          const bConf = b.hypothesis_status === "confirmed" ? 1 : 0;
          return bConf - aConf;
        });
      if (filteredResults.length > 0) {
        // FIX(旧データ競合): 未検証hypothesisがRAG注入プールの62%を占め生成を汚染していたため、
        // hypothesis の混入を各バケット上限の半分までにキャップする（confirmed/legacy(null)は無制限）
        const capHypothesis = <T extends { hypothesis_status?: string }>(rows: T[], limit: number): T[] => {
          const hypCap = Math.floor(limit / 2);
          const out: T[] = [];
          let hypCount = 0;
          for (const r of rows) {
            if (out.length >= limit) break;
            if (r.hypothesis_status === "hypothesis") {
              if (hypCount >= hypCap) continue;
              hypCount++;
            }
            out.push(r);
          }
          return out;
        };
        // ナレッジ洪水対策: 差分学習5件・修正対比5件・絶対ルール8件・パターン5件に上限を削減
        const diffLearned = capHypothesis(filteredResults.filter(r => r.title.includes("差分学習")), 5);
        const correctionPairs = capHypothesis(filteredResults.filter(r => r.title.includes("修正対比")), 5);
        // importance=10 は dynamicBlock 先頭（topPrinciplesNote）に注入済みのため除外。importance=8-9 を RAG で最大16件供給
        // FIX(旧データ競合): 【⚠️絶対ルール】バケットは confirmed（検証済み）限定にする。
        // hypothesis_status が null の行は hypothesis 制度導入前のlegacy（人手キュレーション）として信頼扱いで許可
        const criticalVector = filteredResults.filter(r =>
          r.importance >= 8 && r.importance < 10 && r.category === "principle" &&
          (r.hypothesis_status === "confirmed" || r.hypothesis_status == null) &&
          // 2026-10-14 区切り4 #9: 学習 cron の評価文（「原則：…」）は RAG の決まりの枠に入れない（PRINCIPLE_EVAL_FILTER=off）
          !(principleEvalFilterEnabled() && isEvaluativePrinciple(r))
        ).slice(0, 16);
        const critical = criticalVector;
        // patternバケット一本化: closed_won_analysis（成約実例）はhypothesis制限免除・全体上限8件
        // boost_state + searchQueryのTPOラベルで上位に来た成約パターンが確実に枠に入るようにする
        const patterns = (() => {
          const pool = filteredResults.filter(r => r.category === "pattern" && !r.title.includes("差分学習") && !r.title.includes("修正対比"));
          const out: typeof pool = [];
          let hypCount = 0;
          const hypCap = 3;
          for (const r of pool) {
            if (out.length >= 8) break;
            if (r.hypothesis_status === "hypothesis" && (r as unknown as { source?: string }).source !== "closed_won_analysis") {
              if (hypCount >= hypCap) continue;
              hypCount++;
            }
            out.push(r);
          }
          return out;
        })();
        const phrases = capHypothesis(filteredResults.filter(r => r.category === "phrase"), 6);
        // pgvector経路での applying_pattern: ベクトル類似度ベースの結果を優先し、なければ静的クエリにフォールバック
        // （RPC は category フィルタなし・importance>=7 のため applying_pattern 行は filteredResults に既に含まれる）
        const applyingVector = capHypothesis(filteredResults.filter(r => r.category === "applying_pattern"), 3);
        const effectiveApplyingList = applyingVector.length > 0 ? applyingVector : applyingList;
        const effectiveApplyingIds = applyingVector.length > 0 ? applyingVector.map(r => r.id).filter(Boolean) : applyingIds;
        const effectiveApplyingBlock = effectiveApplyingList.length > 0
          ? "【💡 類似ケース（申込に至った実例パターン — この展開を参考に次の一手を組み立てる・文面の丸写しは禁止）】\n" +
            effectiveApplyingList.map((p, i) => `${i + 1}. ${p.title ? `[${p.title}] ` : ""}${p.content}`).join("\n")
          : "";

        // pgvector経路での viewing_pattern: ベクトル類似度ベースの結果を優先し、なければ静的クエリにフォールバック
        const viewingVector = capHypothesis(filteredResults.filter(r => r.category === "viewing_pattern"), 3);
        const effectiveViewingList = viewingVector.length > 0 ? viewingVector : viewingList;
        const effectiveViewingIds = viewingVector.length > 0 ? viewingVector.map(r => r.id).filter(Boolean) : viewingIds;
        const effectiveViewingBlock = effectiveViewingList.length > 0
          ? "【🏠 内見成功パターン（内見に至った・案内成功の実例 — この展開を参考に次の一手を組み立てる・文面の丸写しは禁止）】\n" +
            effectiveViewingList.map((p, i) => `${i + 1}. ${p.title ? `[${p.title}] ` : ""}${p.content}`).join("\n")
          : "";

        const used = [...diffLearned, ...correctionPairs, ...critical, ...patterns, ...phrases];
        const usedAndLossIds = [...used.map(r => r.id).filter(Boolean), ...lossIds, ...effectiveApplyingIds, ...effectiveViewingIds];
        // 2026-09-27 竹内: テスト用の会話（YUMA）はナレッジの使用回数・答え合わせに入れない
        if (!isTestConversation(conversationId)) {
          incrementKnowledgeUsage(usedAndLossIds);
          if (conversationId) logKnowledgeApply(usedAndLossIds, conversationId);
        }

        const sections: string[] = [];
        if (diffLearned.length > 0) {
          sections.push(knowledgeHeading("diff", undefined, hasBrainContract) + "\n" + diffLearned.map((k, i) => `${i + 1}. ${k.content}`).join("\n"));
        }
        if (correctionPairs.length > 0) {
          sections.push("【🟠 スタッフが修正したポイント（このフェーズ専用）】\n" + correctionPairs.map((k, i) => `${i + 1}. ${k.content}`).join("\n"));
        }
        if (critical.length > 0) {
          sections.push(knowledgeHeading("critical", undefined, hasBrainContract) + "\n" + critical.map((k, i) => `${i + 1}. ${k.content}`).join("\n"));
        }
        if (patterns.length > 0) {
          sections.push("【スモラの営業パターン・原則】\n" + patterns.map((k, i) => `${i + 1}. ${k.content}`).join("\n"));
        }
        if (phrases.length > 0) {
          {
      // 2026-09-19 竹内（慶次事例）: 手本の言い回しに埋まっている**他のお客様の条件**を伏せる。
      //   顧客名は元から〇〇なのに条件は生のままで、「ペット可条件で」がそのまま写されていた。
      const masked = phrases.map((k) => maskKnowledgeSpecifics(k.content, k.category));
      const anyMasked = masked.some((m) => m.changed);
      if (anyMasked) console.info("[knowledge] 手本の条件を伏せた:", masked.filter((m) => m.changed).length);
      sections.push("【スモラのフレーズ】\n" + masked.map((m) => `「${m.text}」`).join("　") + (anyMasked ? `\n${MASKED_NOTE}` : ""));
    }
        }
        if (lossBlock) {
          sections.push(lossBlock);
        }
        if (effectiveApplyingBlock) {
          sections.push(effectiveApplyingBlock);
        }
        if (effectiveViewingBlock) {
          sections.push(effectiveViewingBlock);
        }
        // HIGH-05: テンプレート修正学習ルール注入
        if ((adaptRules?.length ?? 0) > 0) {
          sections.push("【📘 テンプレート修正学習ルール（テンプレ活用時の改善パターン — テンプレを使う場合は必ず参照）】\n" +
            (adaptRules as { rule_text: string; category: string }[]).map(r => `・[${r.category}] ${r.rule_text}`).join("\n"));
        }
        return { text: sections.length > 0 ? "\n\n" + sections.join("\n\n") : "", phraseHits: phrases.length, topPrinciples: (topPrinciples ?? []) as KnowledgeRow[] };
      }
    }
  }

  // フォールバック: importance順検索（OPENAI_API_KEY未設定時 or embedding取得失敗時）
  // principle は global/stateSpecific クエリから除外しているため、
  // 【⚠️絶対ルール】には冒頭で取得済みの topPrinciples（category=principle・importance>=9）を使う
  // T1: spec.knowledge.filterTopics（brainのkey_topics由来・1〜3件）がある場合、
  // トピック一致の追加クエリを baseクエリと並走させる（置換ではなく追加＝フェイルオープン）。
  // PostgREST の .or() 構文を壊す文字（, ( ) % \）はトピックから除去する
  const filterTopics = (spec?.knowledge?.filterTopics ?? [])
    .map(t => t.replace(/[,()%\\]/g, "").trim())
    .filter(t => t.length > 0);
  const topicOrClause = filterTopics.length > 0
    ? filterTopics.map(t => `content.ilike.%${t}%`).join(",")
    : null;
  const [{ data: stateDiff }, { data: globalDiff }, { data: correctionPairs }, { data: global }, { data: stateSpecific }, { data: topicMatched }] = await Promise.all([
    // HIGH-07: hypothesis_status を取得してconfirmed優先ソートに使う
    // MED-07: limit を削減（取得後にsliceするため余分フェッチを最小化）
    supabase.from("ai_reply_knowledge").select("id, category, title, content, importance, hypothesis_status")
      .ilike("title", "%差分学習%").gte("importance", 7)
      .in("conversation_state", stateAliases).neq("hypothesis_status", "rejected")
      .order("importance", { ascending: false })
      .order("created_at", { ascending: false }).limit(12),
    supabase.from("ai_reply_knowledge").select("id, category, title, content, importance, hypothesis_status")
      .ilike("title", "%差分学習%").gte("importance", 7).neq("hypothesis_status", "rejected")
      .order("importance", { ascending: false })
      .order("created_at", { ascending: false }).limit(8),
    supabase.from("ai_reply_knowledge").select("id, category, title, content, importance, hypothesis_status")
      .ilike("title", "%修正対比%").in("conversation_state", stateAliases).neq("hypothesis_status", "rejected")
      .order("importance", { ascending: false }).limit(8),
    supabase.from("ai_reply_knowledge").select("id, category, title, content, importance, hypothesis_status")
      .gte("importance", 8)
      .not("title", "ilike", "%差分学習%").not("title", "ilike", "%修正対比%")
      .not("category", "eq", "principle").neq("hypothesis_status", "rejected")
      .order("importance", { ascending: false })
      .order("created_at", { ascending: false }).limit(8),
    supabase.from("ai_reply_knowledge").select("id, category, title, content, importance, hypothesis_status")
      .in("conversation_state", stateAliases).gte("importance", 8)
      .not("title", "ilike", "%差分学習%").not("title", "ilike", "%修正対比%")
      .not("category", "eq", "principle").neq("hypothesis_status", "rejected")
      .order("importance", { ascending: false })
      .order("created_at", { ascending: false }).limit(20),
    // T1: key_topics 一致ナレッジ（importance>=7 に緩和して topic 関連の中重要度ナレッジも拾う）
    topicOrClause
      ? supabase.from("ai_reply_knowledge").select("id, category, title, content, importance, hypothesis_status")
          .gte("importance", 7)
          .or(topicOrClause)
          .not("title", "ilike", "%差分学習%").not("title", "ilike", "%修正対比%")
          .not("category", "eq", "principle").neq("hypothesis_status", "rejected")
          .order("importance", { ascending: false })
          .order("created_at", { ascending: false }).limit(10)
      : Promise.resolve({ data: null }),
  ]);

  // HIGH-07: confirmed を hypothesis より優先してソート
  const sortConfirmedFirst = <T extends { hypothesis_status?: string }>(arr: T[]): T[] =>
    [...arr].sort((a, b) => {
      if (a.hypothesis_status === "confirmed" && b.hypothesis_status !== "confirmed") return -1;
      if (b.hypothesis_status === "confirmed" && a.hypothesis_status !== "confirmed") return 1;
      return 0;
    });

  const stateDiffList = sortConfirmedFirst(stateDiff ?? []);
  const globalDiffDeduped = sortConfirmedFirst((globalDiff ?? []).filter(g => !stateDiffList.some(s => s.content === g.content)));
  // ナレッジ洪水対策: 差分学習は最大5件（pgvector経路と同じ上限）
  const diffLearned = [...stateDiffList, ...globalDiffDeduped].slice(0, 5);

  const correctionList = sortConfirmedFirst(correctionPairs ?? []);
  const stateSpecificList = sortConfirmedFirst(stateSpecific ?? []);
  const globalList = sortConfirmedFirst((global ?? []).filter(g => !stateSpecificList.some(s => s.content === g.content)));
  // T1: トピック一致ナレッジを先頭にマージ（idで重複排除・topic-matched first・非一致は捨てない）
  const topicList = sortConfirmedFirst(topicMatched ?? []);
  const baseAll = [...stateSpecificList, ...globalList];
  const all = (topicList.length > 0
    ? [...topicList, ...baseAll.filter(k => !topicList.some(t => t.id === k.id))]
    : baseAll).filter((k) => !premiseDrop(k));
  const principlesList = topPrinciples ?? [];
  if (diffLearned.length === 0 && correctionList.length === 0 && all.length === 0 && principlesList.length === 0 && !lossBlock && !applyingBlock && !viewingBlock) return { text: "", phraseHits: 0, topPrinciples: (topPrinciples ?? []) as KnowledgeRow[] };

  // principle は global/stateSpecific クエリで除外済みのため、専用クエリの結果をそのまま使う
  const critical = principlesList;
  // 2026-10-08 RAG の調査: 返信の経路では「お待たせ」「夜分遅く」を言い回しとして含むナレッジを渡さない（rag-garbage.isReplyUnsafeKnowledge・RAG_REPLY_CLEAN=off）
  const patterns = all.filter(k => (k.importance || 0) >= 7 && k.category === "pattern" && !isReplyUnsafeKnowledge(k));
  const phrases  = all.filter(k => k.category === "phrase" && !isReplyUnsafeKnowledge(k));

  // 使用追跡（fire-and-forget）
  const usedIds = [
    ...diffLearned,
    ...correctionList.slice(0, 5),
    ...critical.slice(0, 8),
    ...patterns.slice(0, 5),
    ...phrases.slice(0, 6),
  ].map(k => (k as KnowledgeRow).id).filter(Boolean);
  const allFallbackIds = [...usedIds, ...lossIds, ...applyingIds, ...viewingIds];
  // 2026-09-27 竹内: テスト用の会話（YUMA）はナレッジの使用回数・答え合わせに入れない
  if (!isTestConversation(conversationId)) {
    incrementKnowledgeUsage(allFallbackIds);
    if (conversationId) logKnowledgeApply(allFallbackIds, conversationId);
  }

  const sections: string[] = [];
  if (diffLearned.length > 0) {
    sections.push(knowledgeHeading("diff", undefined, hasBrainContract) + "\n" + diffLearned.map((k, i) => `${i + 1}. ${k.content}`).join("\n"));
  }
  if (correctionList.length > 0) {
    sections.push("【🟠 スタッフが修正したポイント（このフェーズ専用）】\n" + correctionList.slice(0, 5).map((k, i) => `${i + 1}. ${k.content}`).join("\n"));
  }
  // importance=10 は dynamicBlock 先頭（topPrinciplesNote）に注入済みのため knowledgeNote への再注入はスキップ
  const criticalFallback = (critical as KnowledgeRow[]).filter(p => (p.importance ?? 10) < 10);
  if (criticalFallback.length > 0) {
    sections.push(knowledgeHeading("critical", undefined, hasBrainContract) + "\n" + criticalFallback.slice(0, 8).map((k, i) => `${i + 1}. ${k.content}`).join("\n"));
  }
  if (patterns.length > 0) {
    sections.push("【スモラの営業パターン・原則】\n" + patterns.slice(0, 5).map((k, i) => `${i + 1}. ${k.content}`).join("\n"));
  }
  if (phrases.length > 0) {
    {
      // 2026-09-19 竹内（慶次事例）: 上と同じ（フォールバック経路にも同じ関数を通す＝四者同名）
      const masked = phrases.slice(0, 6).map((k) => maskKnowledgeSpecifics(k.content, k.category));
      const anyMasked = masked.some((m) => m.changed);
      sections.push("【スモラのフレーズ】\n" + masked.map((m) => `「${m.text}」`).join("　") + (anyMasked ? `\n${MASKED_NOTE}` : ""));
    }
  }
  if (lossBlock) {
    sections.push(lossBlock);
  }
  if (applyingBlock) {
    sections.push(applyingBlock);
  }
  if (viewingBlock) {
    sections.push(viewingBlock);
  }
  // HIGH-05: テンプレート修正学習ルール注入
  if ((adaptRules?.length ?? 0) > 0) {
    sections.push("【📘 テンプレート修正学習ルール（テンプレ活用時の改善パターン — テンプレを使う場合は必ず参照）】\n" +
      (adaptRules as { rule_text: string; category: string }[]).map(r => `・[${r.category}] ${r.rule_text}`).join("\n"));
  }
  return { text: sections.length > 0 ? "\n\n" + sections.join("\n\n") : "", phraseHits: Math.min(phrases.length, 6), topPrinciples: (topPrinciples ?? []) as KnowledgeRow[] };
}

// filterByDirection: 返信の方向性フレーズ（最大20字）から助詞を除いた名詞トークンを抽出する
// 例 "内見日程の確認" → ["内見日程", "確認"] / "申込意思の確認" → ["申込意思", "確認"]
function extractDirectionKeywords(direction: string | null): string[] {
  if (!direction) return [];
  return direction.split(/[のをにがはでもとへ]/).map(t => t.trim()).filter(t => t.length >= 2);
}

const ANGLE_LABEL: Record<string, string> = { A: "王道", B: "シンプル", C: "C案", short_direct: "短く直接" };

// ─── few-shot 前提フィルタ（2026-09-08 語彙セマンティクス）──────────────────────────
// 実例は「お客様:/スモラ:」1ペアで表示されるため「前返信＝撮影約束」等の前提が剥がれ、
// 「よろしくお願いします→撮影出来次第お送り」の無文脈マッピングが起きる。
// 現在の会話（直前スタッフ発言＋顧客メッセージ）に前提が無い語彙を含む実例は注入前に落とす。
// final-check.ts runVocabSemanticChecks（V7/V10/V9）と同名の前提条件（三者同名）。minKeep フェイルオープン維持。
// 2026-09-19 竹内（慶次事例）「場面を把握する場所が無いなら作成して強化する」:
//   判定は app/lib/example-premise.ts（純関数・テスト8件）に出した。
//   旧はここに直書きで、①テストが無い ②前提の有無を**直前スタッフ発言の語だけ**で見ていた
//   ③「内覧が完了した前提のお礼」が一覧に無く、慶次さん（内覧の事実なし）に
//     「本日はご内覧頂きありがとうございました！！」の手本が載って写された。
//   新は**行動台帳の事実（場面）を先に見る**（viewingInvited / meetingPlaceSent / propertiesSentCount / estimateSent）。
// 実例ヘッダー（pgvector経路・フォールバック経路で共通。文体のみ再現・業務内容は現在の会話に従う）
const EXAMPLES_HEADER_NOTE = "— 文体・テンポ・感嘆符・絵文字・長さのみをこの例から再現すること。例の金額は伏せ字（〇〇）にしてある＝金額はこの会話の履歴・御見積書にある数字だけを書き、例から写さない。業務内容（撮影／確認／ご査収／ご案内日時／見積送付 等の約束）は例の丸写し禁止。各例の業務語彙はその会話固有の前提（直前のスタッフ約束・送付済み物件・確定日程）に依存しており、現在の会話履歴に同じ前提が無ければ真似しない（会話内容・文脈は当該顧客の履歴を最優先）。ラベル: 王道=標準スモラスタイル / シンプル=短く簡潔 / C案=別角度アプローチ】\n";
// 前提ラベルも example-premise.ts（同じルールの一覧）から作る＝四者同名（落とす語と注記が必ず揃う）

async function fetchExamples(state: string, customerMessage?: string, lastStaffMessage?: string, analysisContext?: string, spec?: BrainFetchSpec, brainMeta?: AixGateMeta | null, staffHistoryForPremise?: string | null, brainFresh = true, premiseFacts?: PremiseFacts | null, scene: ReplyScene | null = null, testExcludeReply: string | null = null): Promise<string> {
  // テストの再生だけ: その番のスタッフの実送信（と言い回しがほぼ同じ物）を手本から外す
  const isTestExcluded = (s: string | null | undefined) => !!testExcludeReply && bigramSim(editCore(s ?? ""), editCore(testExcludeReply)) >= 0.8;
  // 2026-10-07 場面の整理: 手本のお客様の発言が今の番と同じ場面なら加点（reply-scene.ts の同じ判定）。scene=null は今まで通り
  // 2026-10-08 11巡目: 手本は竹内さんの送信を先に（書き方の正解は竹内さん・従業員の送信は書き方を真似させない）。match_reply_examples は書き手を返さないので
  //   文の癖（staff-writer.writerFromText）で 竹内さん +0.12 ／ 従業員 −0.12（類似度の幅 0.5〜0.8 に対して星 0.15 と同じ桁）。戻す EXAMPLE_WRITER_BOOST=off
  const exampleWriterBoost = (t: string | null | undefined) => {
    if ((process.env.EXAMPLE_WRITER_BOOST ?? "").toLowerCase() === "off") return 0;
    const w = writerFromText(t ?? "").writer; return w === "takeuchi" ? 0.12 : w === "employee" ? -0.12 : 0;
  };
  const sceneBoost = (cm: string | null | undefined) => (scene && resolveReplyScene({ customerText: cm ?? "" }).scene === scene ? SCENE_EXAMPLE_BOOST : 0);
  const stateAliases = STATE_SEARCH_ALIASES[state] || [state];
  // 前提フィルタ用のスタッフ履歴（follow-up でなくても直前スタッフ発言を使う）
  const premiseStaffHist = [staffHistoryForPremise ?? "", lastStaffMessage ?? "", brainMeta?.last_aix_history ?? ""].filter(Boolean).join("\n");
  // 2026-09-19 竹内（慶次事例）: 場面（行動台帳の事実）を先に見る。台帳が無ければ従来どおり語で見る
  const premiseExcludeRe = buildPremiseExcludeRe({ staffHist: premiseStaffHist, customerMessage: customerMessage ?? "", facts: premiseFacts ?? null });
  {
    const missing = missingPremiseKeys({ staffHist: premiseStaffHist, customerMessage: customerMessage ?? "", facts: premiseFacts ?? null });
    if (missing.length) console.info("[examples] 前提が無く落とす語:", JSON.stringify({ missing, hasFacts: !!premiseFacts }));
  }

  // pgvector 類似検索（OPENAI_API_KEY がある場合のみ・エラー時はフォールバック）
  // follow-up時: 「スモラが送った内容の続き」として検索クエリを構成
  // 2026-09-13 AIX-META × RAG 監査: 問いは「文書と同じ構成」にする。
  //   実例の埋め込みは save-reply-example で `${state}: [前返信]${前返信 100字} [顧客]${顧客発言}` から作られている（戦略語は入っていない）。
  //   旧: ここに AIX-META（action・reply_direction・意図・温度感・押し引き 等 10〜15項目）と analysisContext を足していた
  //   → 問いのベクトルが文書から離れ、本番の問い38件で「実際にスタッフが送った返信」への近さが下がっていた
  //   （最も近い1件 cos 0.633 → 文書と同じ構成で 0.669）。AIX-META は下の並べ替え（意図一致の加点）にだけ使う
  void analysisContext; // 旧: 問いに追記していた（二重注入）。引数は互換のため残す
  const lastStaffPart = lastStaffMessage ? `[前返信]${safeSlice(lastStaffMessage, 100)} ` : "";
  const searchQuery = (customerMessage || lastStaffMessage)
    ? safeSlice(`${state}: ${lastStaffPart}${customerMessage ? `[顧客]${customerMessage}` : ""}`.trim(), 2000)
    : null;

  if (searchQuery && process.env.OPENAI_API_KEY) {
    const embedding = await generateEmbedding(searchQuery);
    if (embedding) {
      const { data: similar, error: rpcError } = await supabase.rpc("match_reply_examples", {
        query_embedding: embedding,
        // 2026-09-11 データ衛生: 生成失敗文・テスト送信を後段で除外する分（+4）を多めに取る
        match_count: (spec?.examples.pgvectorMatchCount ?? 20) + 4,
        filter_states: stateAliases,
      }) as { data: Array<{ id?: string; customer_message: string; sent_reply: string; conversation_state: string; is_starred: boolean; reply_angle: string | null; customer_intent: string | null; similarity: number }> | null; error: unknown };

      if (!rpcError && similar && similar.length > 0) {
        // 類似度0.5未満は低品質として除外。生成失敗文・テスト送信は正解例にしない（isUsableExampleText）
        // 2026-09-20 竹内: 管理会社・オーナー宛ての文（AIX【確認します】の出力）も手本にしない。
        //   applying の alias に acknowledge_check が入っているので、申込中の会話にそのまま混ざっていた
        const aboveThreshold = similar.filter(ex => ex.similarity >= 0.5 && isUsableExampleText(ex.sent_reply) && isCustomerFacingExample(ex.sent_reply) && !isTestExcluded(ex.sent_reply));
        if (aboveThreshold.length > 0) {
        // ★+0.15 に加え、4案から選ばれた実例（reply_angle あり）は+0.1 追加ブースト
        // T1: spec.examples.boostStates（brainが重視するフェーズ）に一致する実例はさらに+0.1
        const boostStates = spec?.examples?.boostStates ?? [];
        const dirKwds = extractDirectionKeywords(spec?.examples?.filterByDirection ?? null);
        const brainIntent = brainMeta?.customer_intent ?? null;
        // S-3: customer_intent は message-local。stale（T2/cached）では小さく
        // 2026-09-13: +0.2 は類似度の幅（0.5〜0.8）に対して大きすぎ、似ていない実例を上げていた。
        //   本番の問い38件で 0.05 が最良（上位8件の平均 cos 0.5536 → 0.5575）→ fresh 0.05 / stale 0.02
        const intentBoost = brainFresh ? 0.05 : 0.02;
        // 2026-11-15 作業員I（竹内さん「ちゃんと竹内の LINE から学習する」）: EXAMPLE_WRITER_RECORDED=on の時だけ、書き手を送信の記録（messages.staff_writer・sure）で決める。無ければ文の推定（今と同じ）。既定 off
        const recW = exampleWriterRecordedOn() ? await loadRecordedWriters(supabase, aboveThreshold.map((ex) => ex.id ?? "")) : null;
        const wBoost = (ex: { id?: string; sent_reply: string }) => (recW ? writerBoostOf(recW.get(ex.id ?? "") ?? null, ex.sent_reply) : exampleWriterBoost(ex.sent_reply));
        const ranked = [...aboveThreshold].sort((a, b) => {
          const scoreA = a.similarity + (a.is_starred ? 0.15 : 0) + (a.reply_angle ? 0.1 : 0) + (boostStates.includes(a.conversation_state) ? 0.1 : 0) + (dirKwds.some(k => (a.sent_reply ?? "").includes(k)) ? 0.05 : 0) + (brainIntent && a.customer_intent === brainIntent ? intentBoost : 0) + sceneBoost(a.customer_message) + wBoost(a);
          const scoreB = b.similarity + (b.is_starred ? 0.15 : 0) + (b.reply_angle ? 0.1 : 0) + (boostStates.includes(b.conversation_state) ? 0.1 : 0) + (dirKwds.some(k => (b.sent_reply ?? "").includes(k)) ? 0.05 : 0) + (brainIntent && b.customer_intent === brainIntent ? intentBoost : 0) + sceneBoost(b.customer_message) + wBoost(b);
          return scoreB - scoreA;
        });
        // T1: excludeReplyRe ポストフィルタ（floor付き: 残件が minKeep 未満ならフィルタ放棄＝フェイルオープン）
        const excludeRe = spec?.examples?.excludeReplyRe ?? null;
        const minKeep = spec?.examples?.minKeepAfterExclude ?? 3;
        // 2026-09-08: 現在の会話に前提（撮影約束・送付済み・日程確定）が無い語彙を含む実例を除外（premiseExcludeRe）
        const combinedExclude = (s: string) => (excludeRe?.test(s) ?? false) || (premiseExcludeRe?.test(s) ?? false);
        let kept = ranked;
        if (excludeRe || premiseExcludeRe) {
          const filtered = ranked.filter(ex => !combinedExclude(ex.sent_reply ?? ""));
          kept = filtered.length >= minKeep ? filtered : ranked;
        }
        // 2026-10-08 RAG の調査: 上位8件を取る前に同じ文の重複を落とす（rag-garbage.dedupeExamplesBySent・RAG_REPLY_CLEAN=off）
        const sorted = dedupeExamplesBySent(kept).slice(0, 8);

        return "\n\n【⭐ スモラの実際の返信例（状況が最も類似した実例・類似度順）" + EXAMPLES_HEADER_NOTE +
          sorted.map((ex, i) => {
            const angleTag = ex.reply_angle && ex.reply_angle !== "starred" ? `|${ANGLE_LABEL[ex.reply_angle] ?? ex.reply_angle}` : "";
            const premise = derivePremiseLabel(ex.sent_reply ?? "");
            // 2026-09-11 竹内方針4・5（E4-f）: 実例の「承知しました」「すぐに」は注入前に決定論で正規化（DB の本文は書き換えない）
            // 2026-09-12 竹内方針D: 曜日の誤りは日付を正として直す（RPC の戻りに created_at が無いので、食い違う曜日だけ外す）
            // 2026-09-23 S4: 手本の金額は伏せ字（同じ会話の実送信が類似検索で戻り ¥44,000 等を一字一句写していた。他の会話なら他人の金額の創作）
            return `[例${i + 1}${ex.is_starred ? "⭐" : ""}${angleTag}]${premise ? `\n[前提] ${premise}` : ""}\nお客様: 「${ex.customer_message}」\nスモラ: 「${maskExampleAmounts(fixExampleWeekdays(exampleTimeGreeting(stripWaitedForExample(normalizeBannedPhrasing(ex.sent_reply ?? "").text))))}」`;
          }).join("\n\n");
        }
      }
    }
  }

  // フォールバック: 全件対象（☆優先・フェーズ一致優先）
  // ⑤ pgvector不発時のフォールバックでは embedding NULL の実例も対象にする
  // （pgvector経路ではRPC側でNULLが当然除外されるが、importance/☆降順のフォールバックで除外する理由はない。
  //   .not("embedding","is",null) を付けると embedding未生成の重要データが永久に参照されない）
  const [{ data: sameStateFull }, { data: allStateFull }] = await Promise.all([
    // 同フェーズ全件: ☆降順 → 新着順
    supabase.from("ai_reply_examples").select("customer_message, sent_reply, conversation_state, is_starred, reply_angle, created_at")
      .in("conversation_state", stateAliases)
      .eq("entry_source", "line_reply")
      .order("is_starred", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(60),
    // 全フェーズ全件: ☆降順 → 新着順
    supabase.from("ai_reply_examples").select("customer_message, sent_reply, conversation_state, is_starred, reply_angle, created_at")
      .eq("entry_source", "line_reply")
      .order("is_starred", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(120),
  ]);

  // 2026-09-11 データ衛生: ☆付きの生成失敗文（hearing の最新☆）がフォールバックの先頭に来ていた → 読む側で除外
  // 2026-09-20 竹内: フォールバック経路でも管理会社・オーナー宛ての文は手本にしない（pgvector 経路と同じ関門＝四者同名）
  const sameStateList = (sameStateFull ?? []).filter((ex) => isUsableExampleText(ex.sent_reply) && isCustomerFacingExample(ex.sent_reply));
  const allStateList = (allStateFull ?? []).filter(
    (ex) => isUsableExampleText(ex.sent_reply) && isCustomerFacingExample(ex.sent_reply) && !sameStateList.some((s) => s.sent_reply === ex.sent_reply)
  );

  // T1: boostStates（brainが重視するフェーズ）一致を同priority・同☆内の優先基準に追加
  const boostStatesFb = spec?.examples?.boostStates ?? [];
  let fallbackRanked = [
    ...sameStateList.slice(0, 6).map((ex) => ({ ...ex, priority: 1 })),
    ...allStateList.slice(0, 4).map((ex) => ({ ...ex, priority: 2 })),
  ].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.is_starred !== b.is_starred) return a.is_starred ? -1 : 1;
    { const wa = exampleWriterBoost(a.sent_reply), wb = exampleWriterBoost(b.sent_reply); if (wa !== wb) return wb - wa; }   // 11巡目: 竹内さんの送信を先に
    const aBoost = boostStatesFb.includes(a.conversation_state) ? 1 : 0;
    const bBoost = boostStatesFb.includes(b.conversation_state) ? 1 : 0;
    return bBoost - aBoost;
  });

  // T1: customerMsgKeywords 安定ソートブースト（キーワード一致例を先頭へ・非一致例は捨てない）
  const kwds = spec?.examples?.customerMsgKeywords ?? [];
  if (kwds.length > 0) {
    fallbackRanked = [...fallbackRanked].sort((a, b) => {
      const aHit = kwds.some(k => (a.customer_message ?? "").includes(k)) ? 1 : 0;
      const bHit = kwds.some(k => (b.customer_message ?? "").includes(k)) ? 1 : 0;
      return bHit - aHit; // Array.prototype.sort は安定ソート＝非一致同士の既存順序は保持される
    });
  }

  // filterByDirection: 方向性キーワードが sent_reply に含まれる例を安定ブースト（fail-open: 一致ゼロでもリスト捨てない）
  const dirKwdsFb = extractDirectionKeywords(spec?.examples?.filterByDirection ?? null);
  if (dirKwdsFb.length > 0) {
    fallbackRanked = [...fallbackRanked].sort((a, b) => {
      const aHit = dirKwdsFb.some(k => (a.sent_reply ?? "").includes(k)) ? 1 : 0;
      const bHit = dirKwdsFb.some(k => (b.sent_reply ?? "").includes(k)) ? 1 : 0;
      return bHit - aHit;
    });
  }

  // T1: excludeReplyRe ポストフィルタ（floor付き: 残件が minKeep 未満ならフィルタ放棄＝フェイルオープン）
  const excludeReFb = spec?.examples?.excludeReplyRe ?? null;
  const minKeepFb = spec?.examples?.minKeepAfterExclude ?? 3;
  // 2026-09-08: 前提フィルタ（premiseExcludeRe）をフォールバック経路にも適用
  if (excludeReFb || premiseExcludeRe) {
    const filtered = fallbackRanked.filter(ex => !((excludeReFb?.test(ex.sent_reply ?? "") ?? false) || (premiseExcludeRe?.test(ex.sent_reply ?? "") ?? false)));
    if (filtered.length >= minKeepFb) fallbackRanked = filtered;
  }

  const all = dedupeExamplesBySent(fallbackRanked).slice(0, 8);   // 2026-10-08 同じ文の重複を落としてから上位8件

  if (all.length === 0) return "";

  return "\n\n【⭐ スモラの実際の返信例（☆をつけた良質な実例）" + EXAMPLES_HEADER_NOTE +
    all.map((ex, i) => {
      const ra = (ex as { reply_angle?: string | null }).reply_angle;
      const angleTag = ra && ra !== "starred" ? `|${ANGLE_LABEL[ra] ?? ra}` : "";
      const premise = derivePremiseLabel(ex.sent_reply ?? "");
      // 2026-09-11 竹内方針4・5: 注入前に承知→かしこまりました・すぐに除去（DB の本文は書き換えない）
      // 2026-09-12 竹内方針D: 曜日の誤りは書いた日（created_at）の暦で、日付を正として直す
      return `[例${i + 1}${angleTag}]${premise ? `\n[前提] ${premise}` : ""}\nお客様: 「${ex.customer_message}」\nスモラ: 「${maskExampleAmounts(fixExampleWeekdays(exampleTimeGreeting(stripWaitedForExample(normalizeBannedPhrasing(ex.sent_reply ?? "").text)), ex.created_at))}」`;
    }).join("\n\n");
}

// ─── 2026-09-11 竹内方針3: 旧 extractPreferredName（1行目の行頭しか見ない・カタカナ「サン」を敬称に含む）は廃止。
//     呼び名は validate-reply.ts の resolveAddressName が唯一の決定（下の「顧客名の確定」）

// ─── 顧客名のDB取得（fetchDbCustomerNames）は 2026-09-12 竹内方針C で app/lib/address-name-server.ts へ移設（check-reply と共用）

// ─── パターンA: 引用リプライの引用先メッセージ取得（quoted_message_id → line_message_id JOIN）──
// お客様の最新メッセージに quoted_message_id があれば、引用先メッセージを特定して
// 「このメッセージは○○への返信です」というコンテキストをプロンプトに注入する。
// ※ 現在はデータが貯まり始めた段階（webhook保存 + page.tsx line_message_id 書き戻しは実装済み）。
//   引用先が見つからない場合は空文字を返して通常生成にフォールバックする。
// 2026-09-21 竹内「引用とあれば引用先の画像を読み取れるように」:
//   ここにあった独自の引用の読み方を **app/lib/quoted-context.ts に一本化**した
//   （旧: 生成だけが別の関数を持っていて、AIX・ブレインが使っている「引用先の画像 → 物件名」を
//    見ておらず、「どの物件かはスタッフにしか分からない」という**もう本当でない理由**で名前を伏せていた）。
//   併せて、引用先がこちらの物件資料なら**資料に書いてある条件**（駐車場・ペット・保証会社・設備）も渡る。
async function fetchQuotedContext(conversationId: string, cutoffOpts: { cutoff?: DeepseekCutoff } = {}): Promise<string> {
  try {
    const q = await resolveLatestQuotedContext(conversationId, cutoffOpts);
    if (!q) return "";
    const custText = q.customerText;
    // お客様がリンク（URL）そのものを求めているか判定
    const isLinkRequest = /(リンク|url|ＵＲＬ)\s*(を|の|教え|くださ|ちょうだい|ください|欲し|ほし|送|ちょーだい)?/i.test(custText)
      || /(この|こちらの|その|これの)(部屋|物件|お部屋).{0,6}(リンク|url|ＵＲＬ)/i.test(custText);
    // 写真・画像・動画要求（「URL」という語を含まない要求）も同じゲートで検出する
    const isPhotoRequest = /((室内|内装|間取り|物件)?(写真|画像|動画|フォト))\s*(を|が|は)?\s*(送って|見たい|ありますか|ください|欲しい|URL|url|リンク|見せて|もらえ|拝見)/.test(custText);
    const note = buildQuotedReplyNote(q, {
      linkOrPhotoRequest: (isLinkRequest || isPhotoRequest) && q.quotedSender === "staff",
      // 2026-09-08: 見積例文は顧客が費用を質問／特定物件を参照している時のみ出す（引用画像だけで見積宣言を誘導しない）
      estimateAllowed: CUSTOMER_ESTIMATE_INTENT_RE.test(custText) || CUSTOMER_PROPERTY_REF_RE.test(custText),
    });
    console.log(JSON.stringify({
      tag: "reply:quoted", conversationId, sender: q.quotedSender, isImage: q.isImage,
      property: q.propertyLabel ?? null, detailKind: q.detailKind, detailLines: q.detailLines.length,
    }));
    return note;
  } catch (err) {
    // quoted_message_id カラム未作成環境・クエリ失敗時は通常生成にフォールバック
    console.warn("[generate-reply] 引用コンテキスト取得失敗 — 通常生成で続行:", err);
    return "";
  }
}

// ─── conversationId → ai_summary_json 取得（regex往復の廃止・構造化サマリー直接参照）──
// クライアントが summaryJson を渡さない場合のフォールバック。
// conversations.property_customer_id 経由で property_customers.ai_summary_json を引く
async function fetchSummaryJsonByConversation(conversationId: string, cutoffOpts: { cutoff?: DeepseekCutoff } = {}): Promise<ReplySummaryJson | null> {
  try {
    const { data: conv } = await supabase
      .from("conversations")
      .select("property_customer_id")
      .eq("id", conversationId)
      .single();
    const pcId = (conv as { property_customer_id?: string | null } | null)?.property_customer_id;
    if (!pcId) return null;
    const { data: pc } = await supabase
      .from("property_customers")
      .select("ai_summary_json, ai_summary_at")
      .eq("id", pcId)
      .single();
    const row = pc as { ai_summary_json?: ReplySummaryJson | null; ai_summary_at?: string | null } | null;
    // 2026-09-26 時刻の線: DeepSeek に送る時は、線より前に作った要約（作った時刻が分からない物も）は渡さない
    if ("cutoff" in cutoffOpts) return keepIfMadeAfter(row?.ai_summary_json ?? null, row?.ai_summary_at ?? null, cutoffOpts.cutoff ?? null);
    return row?.ai_summary_json ?? null;
  } catch (err) {
    console.warn("[generate-reply] ai_summary_json取得失敗 — テキストregexフォールバックで続行:", err);
    return null;
  }
}

// ─── テンプレート最適化モード用: DB学習ルール取得 ─────────────────────────────
// 旧 /api/templates/adapt が読んでいた2つのDB注入を引き継ぐ（学習資産を失わない）。
// ① ai_prompts key='template_adapt_rules'（テンプレ最適化の追加ルール）
async function fetchTemplateAdaptRules(): Promise<string> {
  try {
    const { data } = await supabase
      .from("ai_prompts")
      .select("content")
      .eq("key", "template_adapt_rules")
      .single();
    return (data as { content?: string } | null)?.content ?? "";
  } catch (err) {
    console.error("[generate-reply] template_adapt_rules取得失敗 — ルールなしで続行:", err);
    return "";
  }
}

// ② adaptation_improvement_rules（スタッフの最適化後修正から自動学習したカテゴリ別ルール・上位5件）
async function fetchCategoryAdaptationRules(templateCategory: string): Promise<string> {
  try {
    const { data } = await supabase
      .from("adaptation_improvement_rules")
      .select("rule_text, confidence, example_count")
      .eq("category", templateCategory)
      .eq("is_active", true)
      .order("example_count", { ascending: false })
      .order("confidence", { ascending: false })
      .limit(5);
    if (!data || data.length === 0) return "";
    const rules = data as Array<{ rule_text: string; example_count: number }>;
    return `【📚 このテンプレカテゴリで学習した改善ルール — 必ず守ること】
過去にスタッフがAI最適化後に繰り返し修正したパターンです。次回は最初からこのように生成してください。
${rules.map((r, i) => `${i + 1}. ${r.rule_text}（${r.example_count}回確認済み）`).join("\n")}`;
  } catch (err) {
    console.error("[generate-reply] adaptation_improvement_rules取得失敗 — ルールなしで続行:", err);
    return "";
  }
}

// ─── reply_mode ゲート（自動生成経路のみ・enforceReplyModeGate=true時に発火）───
// brain-core が conversations.suggested_aix_meta.reply_mode="aix" を書いた会話は
// AI自動返信禁止。ドラフト生成を中止し、スタッフにLINEグループ通知する。
// H7(Fable5): closing_strategy / next_steps も読む — brain の戦略をドラフト生成プロンプトへ注入し、
// スタッフ向け表示（赤枠）と顧客向けドラフトの戦略を一致させる
// Step1廃止（2026-08）: 型は brain-core の SuggestedAixMeta を共有（二重定義禁止）。
// message-local 戦術フィールド（customer_questions〜future_timeline）と鮮度ゲート基準
// analyzed_msg_ts もこの型経由で generate-reply に届く。
type AixGateMeta = SuggestedAixMeta;

async function fetchReplyModeGate(
  convId: string
): Promise<{ meta: AixGateMeta; lastMeta: Record<string, unknown> | null; customerName: string; conversationDirection: Record<string, unknown> | null; brainAnalyzedAt: string | null; restoredAfterShown: boolean } | null> {
  const { data, error: modeErr } = await supabase
    .from("conversations")
    // 2026-09-10 Fable5 Sさん事例: last_brain_meta を T3（suggested_aix_meta=null）の第2ソースにする。
    //   ⚠ 列名は実在するもののみ（status はあるが state は無い／last_brain_meta はあるが brain_meta は無い）。
    //   存在しない列を select するとエラーで全行が返らず静かに0件になる。
    .select(`${BRAIN_META_RESTORE_COLUMNS}, customer_name, conversation_direction, brain_analyzed_at`)
    .eq("id", convId)
    .single();
  if (modeErr && modeErr.code !== "PGRST116") {
    // PGRST116（行なし）は従来どおり「ゲート情報なし」= null 扱い。
    // それ以外のDB障害は fail-close: null を返すと AIX専用顧客(reply_mode="aix")へ
    // 自動ドラフトが素通りするため、例外を投げて呼び出し元（POST の try）で
    // draft_pending_at クリア + 500 返却させる（毎分cronの永久リトライも防止）。
    console.error("[gen-reply] reply_mode gate error:", modeErr.message);
    throw new Error("gate_unavailable");
  }
  if (!data) return null;
  // 2026-09-13 監査 抜け1: 画面が下書きを表示すると suggested_aix_meta を消すため、表示後の再生成・✨ は常に T3 だった。
  //   表示で消えただけ（控えが最新のお客様発言を見た本分析）なら last_brain_meta から戻す（判定は brain-meta-restore.ts）
  const restored = await resolveBrainMetaForGeneration(convId, data as BrainMetaRow, "generate-reply");
  return {
    meta: (restored.meta ?? null) as AixGateMeta,
    restoredAfterShown: restored.restored,
    lastMeta: (data.last_brain_meta ?? null) as Record<string, unknown> | null,
    customerName: (data.customer_name as string) || "",
    conversationDirection: (data.conversation_direction ?? null) as Record<string, unknown> | null,
    brainAnalyzedAt: (data.brain_analyzed_at as string | null) ?? null,
  };
}

async function applyAixGateAndRespond(
  convId: string,
  meta: NonNullable<AixGateMeta>,
  customerName: string
): Promise<Response> {
  // ai_draft IS NULL の場合のみ sentinel 保存（人間編集中は触らない）。
  // .is("ai_draft", null) のアトミッククレームが通知の重複防止を兼ねる
  // （bg-async と cron が同時に来ても通知は1回だけ）。
  // draft_pending_at=null で cron の永久再試行も止まる。
  const { data: claimed, error: claimErr } = await supabase
    .from("conversations")
    .update({ ai_draft: "[AIX誘導中]", draft_pending_at: null, draft_attempted_at: null })
    .eq("id", convId)
    .is("ai_draft", null)
    .select("id");

  // DB障害時: sentinel未設定・pending未クリア・スタッフ通知スキップが黙って起きるため、
  // ログに残しレスポンスに degraded フラグを付けて呼び出し元に伝える
  // （cron が次回リトライで再度ゲートに到達するため処理自体は継続可能）。
  const degraded = Boolean(claimErr);
  if (claimErr) {
    console.error("[generate-reply] aix-gate claim update error:", convId, claimErr.message);
  }

  // 2026-09-12 竹内方針: 売上番長グループへの AIX 指示は「AIX要対応」（brain-core runBrainAndNotify → aix-action-items）に一本化。
  //   旧: ここでも「🔥/🟡 〇〇さん｜ラベル」を通知しており、ブレインの required 通知と二重になっていた → 通知は出さない
  void customerName;

  // ストリーミング呼び出し元のメタ行プロトコル互換（1行JSON+改行）
  return new Response(
    JSON.stringify({
      ok: false,
      reason: "aix_required",
      degraded,
      aix: { action: meta.action ?? null, note: meta.note ?? null },
    }) + "\n",
    { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } }
  );
}

// ─── POST ────────────────────────────────────────────────────────────────────
// 2026-09-26: リクエストごとに「DeepSeek に渡す時刻の線」の箱を開ける（app/lib/deepseek-scope.ts）。
//   線を引くまでの呼び出し・名札の無い中の判定（最終チェック等）も、出口（llm-alt-provider）がこの箱の印で守る
// 2026-11-30 作業員A（#152・統括役の決め）: 書き手の側で約束の統一の読み（PROMISE_READ_UNIFIED）を使った所を1回の下書きごとに数える器で包む（記録だけ・中身は変えない）
export async function POST(req: NextRequest) {
  const { withWriterMarks } = await import("@/app/lib/writer-mark-server");
  return withWriterMarks(() => postGenerateReply(req));
}
async function postGenerateReply(req: NextRequest) {
  return runInDeepseekScope(() => runInRulesOverlayScope(() => handleGenerateReply(req)));
}

async function handleGenerateReply(req: NextRequest) {
  // 2026-09-27: 開発サーバで fetch の包み（使用量の記録）が外れていたら包み直す（本番では何もしない・llm-usage-recorder）
  await (await import("@/app/lib/llm-usage-recorder")).ensureLlmFetchChainInDev().catch(() => {});
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ ok: false, error: "ANTHROPIC_API_KEY not set" }, { status: 500 });
  }

  type RecentMessage = { sender: string; text: string; imageUrl?: string; createdAt?: string; isAix?: boolean };
  let message: string, state: string, customerName: string, recentMessages: RecentMessage[], customerConditions: string, customerSummary: string, replyHint: string;
  // 2026-10-09 調査の担当（audit-brain-interference）: 自動で足す指定（募集状況確認中・受け身モード）は replyHint（「通常の生成ルールをすべて上書き」・ブレインの AIX 判断を消す）に入れず、
  //   ここに貯めて、本質（turn-contract）がブレインの判断の時は材料の注記に下げる（無い時は今まで通り replyHint に足す）。戻す TURN_CONTRACT_AUTOHINT=off
  const autoHints: { text: string; at: "head" | "tail" }[] = [];
  /** 2026-10-15 #7: 呼ぶ側の自動の手がかり（replyHintAuto）。本質がブレインの番は材料の注記・無い番は今まで通り replyHint の上書き */
  let replyHintAutoOrig = "";
  // 呼び出し元から渡された生の名前（多くの経路で LINE表示名そのもの）。
  // 生成には使わず、生成後クリーニングで「本文に混入した表示名」を検出・除去するために保持する。
  let lineDisplayName = "";
  let screenshotBase64: string | undefined, screenshotMediaType: string | undefined;
  let viewingNote = "";
  let customerStructured: CustomerStructured | undefined;
  let bodySummaryJson: ReplySummaryJson | undefined;
  let propertyStatus: PropertyStatus | undefined;
  // conversationId が渡された場合のみ、成功時に ai_draft 保存 + draft_pending_at クリア、
  // 失敗時にも draft_pending_at をクリアする（毎分Cronが永遠に再試行する永続pendingバグの防止）
  let conversationId = "";
  // includeStopReason=true（generate-pending-drafts の品質ゲート用）の場合のみ、
  // 本文の後に <<<STOP_REASON:xxx>>> トレーラーを付加する（UIからの通常呼び出しには影響しない）
  let includeStopReason = false;
  // 2026-09-27 お客様役の影の下書き（テスト用の会話だけ）: 生成はするが会話・ログに何も書かない（ai_draft・ai_draft_check・
  //   draft_pending_at・reply_mode_shadow_logs・closing_strategy_logs・body_block_code・古い判断の再分析 after・申込期間のまとめ）。
  //   body.shadowNoWrite=true かつ isTestConversation の時だけ（本物の会話では無視）。llm_usage_logs（費用）は残る
  let shadowNoWrite = false;
  let examWriterMarksKey: string | null = null; // 2026-11-29 作業員L（#884）: 試験の係が付けた時だけ（shadowNoWrite の会話だけ）・書き手の側の印を渡す箱の名前
  // 2026-10-07 場面の整理（reply-scene.ts）: テストの会話だけ、場面ごとの材料の取捨を "off"/"on" で上書きして前後を比べる（本番の会話・本番の環境では無視）
  let testSceneMaterials: string | null = null;
  // 同じテストで: 本番の過去の番を再生する時、その番のスタッフの実送信（手本の表に入っている）を手本から外す（答えの写しで一致を水増ししない）
  let testExcludeReplyText: string | null = null;
  // 3巡目（10/07）: テストの会話だけ、新しい決まりの on/off を番ごとに比べる（considering_door・property_brain。本番の会話・本番の環境では無視）
  let testFlags: Record<string, "on" | "off"> = {};
  // reply_modeゲート: 自動生成経路（bg-async/cron/generate-draft-bg）のみtrueが渡される。
  // brain(suggested_aix_meta.reply_mode)が"aix"なら自動ドラフト生成を中止する
  let enforceReplyModeGate = false;
  // brain直列アーキテクチャ(2026-08): bg-asyncが直前に brain を直列実行した結果を直接渡してくる。
  // 指定時は fetchReplyModeGate の DB フェッチ（チェックポイントA/B・戦略注入）をスキップして
  // この値をそのまま使う。未指定（null）時は従来どおり DB フェッチ（後方互換）。
  // 注意: 呼び出し時点のスナップショットなので、鮮度は呼び出し元が保証すること
  // （bg-asyncは自分で書いた直後の値を渡すため問題なし）
  let externalBrainGate: {
    meta: AixGateMeta;
    /** 2026-09-10 Fable5: T3（meta=null）時の会話スコープ方針の第2ソース。bg-async 直列経路では常に null */
    lastMeta: Record<string, unknown> | null;
    customerName: string;
    conversationDirection: Record<string, unknown> | null;
    brainAnalyzedAt: string | null;
    restoredAfterShown: boolean;
  } | null = null;
  // アクティブタスク（body指定 or DB自動補完）。property_check中の返信ガード等に使用
  let activeTaskTypes: string[] = [];
  // ─── テンプレート最適化モード（templateText 指定で有効化）───
  // 「AIで最適化」ボタン: generate-reply の品質パイプライン（brain戦略注入 + 全プロンプトスタック +
  // ハードゲート + validateAndClean）をそのまま使い、テンプレを骨格として書き直す
  let templateText = "";
  let templateCategory = "";
  let templateLabel = "";
  let templateFocusPoints: string[] = [];
  let noEmoji = false;
  let soloEntry = false;
  let pendingScheduledMessages: Array<{ text: string | null }> = [];
  let vacatingDate: VacatingDate = null;
  let staffMessagedToday = false;
  let aixSourceMessage = ""; // AIXカテゴリ最適化: AIXが送信したテキストをベースに改善（設定時はAIX最適化モード）
  // 2026-09-27 竹内「AIXのあとのひとこと」: 直前の AIX のピッカー（新着1件／新規・継続ピックアップ等）と、選んだテンプレの ID（スタッフの実送信の手本を引く）
  let aixPickerMode: string | null = null;
  let templateId: string | null = null;
  let templateReplayBefore: string | null = null;
  // 再生（会話 ID を渡さない＝書き込み0）の時に、その会話のスタッフの送信を手本から除くための ID（手元の開発サーバだけ・何も書かない）
  let templateReplayExcludeConv: string | null = null;
  // S-4: 呼び出し元が DB から算出した「スタッフのテキスト返信が1件でもあるか」（履歴窓20件外の初回判定ズレ防止）。未渡し=undefined
  let hasStaffRepliedFromBody: boolean | undefined;
  // 2026-09-09 Fable5: 通単位の配列（page.tsx / bg-async / bg が MSG_SEP 結合と併せて送る）。未渡しなら MSG_SEP で分割
  let customerMessagesBody: string[] = [];
  try {
    const body = await req.json() as {
      message: string;
      customerMessages?: string[];
      state: string;
      customerName?: string;
      recentMessages?: RecentMessage[];
      customerConditions?: string;
      customerSummary?: string;
      summaryJson?: ReplySummaryJson;
      customerStructured?: CustomerStructured;
      replyHint?: string;
      /** 2026-10-15 #7: replyHint が呼ぶ側の決定論の自動の手がかり（bg-async・画面の再生成・generate-draft-bg）。スタッフが書いた指定（✨）は付けない */
      replyHintAuto?: boolean;
      viewingNote?: string;
      screenshotBase64?: string;
      screenshotMediaType?: string;
      activeTaskTypes?: string[];
      conversationId?: string;
      // reply_modeゲート: 自動生成経路（bg-async/cron/generate-draft-bg）のみtrueを渡す。
      // brain(suggested_aix_meta.reply_mode)が"aix"なら自動ドラフト生成を中止する
      enforceReplyModeGate?: boolean;
      // brain直列実行の結果（conversations.suggested_aix_meta と同形）。bg-asyncのみ渡す。
      // 指定時は fetchReplyModeGate の DB フェッチをスキップしてこの値を使う
      brainMetaDirect?: {
        meta: AixGateMeta;
        customerName?: string;
        conversationDirection?: Record<string, unknown> | null;
        brainAnalyzedAt?: string | null;
      } | null;
      includeStopReason?: boolean;
      /** お客様役の影の下書き（テスト用の会話だけ・何も書かない） */
      shadowNoWrite?: boolean;
      propertyStatus?: PropertyStatus;
      // ─── テンプレート最適化モード用フィールド ───
      templateText?: string;        // 指定するとテンプレート最適化モードが有効になる
      templateCategory?: string;    // adaptation_improvement_rules のカテゴリ別学習ルール取得に使用
      templateLabel?: string;       // テンプレート名（プロンプト参考情報）
      templateFocusPoints?: string[]; // 訴求ポイント: ["家賃","初期費用","部屋の条件"]
      conditions?: string[];        // templateFocusPoints の別名（選択チップ配列）
      noEmoji?: boolean;
      soloEntry?: boolean;
      pendingScheduledMessages?: Array<{ text: string | null }>;
      vacatingDate?: { month: number; day: number } | null;
      staffMessagedToday?: boolean;
      aixSourceMessage?: string;    // AIXカテゴリ最適化: AIXが送信したテキストを渡す（設定時は会話全体ではなくこのテキストを改善）
      aixPickerMode?: string | null; // 直前の AIX のピッカー（新着1件 等）
      templateId?: string | null;    // 選んだテンプレの ID（同じテンプレのスタッフの実送信を手本に引く）
      // S-4: messages count where sender=staff and text not media-only（呼び出し元が DB で算出。初回判定の履歴窓外落ち防止）
      hasStaffReplied?: boolean;
    };
    message = body.message;
    customerMessagesBody = Array.isArray(body.customerMessages)
      ? body.customerMessages.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
      : [];
    state = body.state;
    conversationId = body.conversationId || "";
    includeStopReason = body.includeStopReason === true;
    shadowNoWrite = (body as Record<string, unknown>)[SHADOW_NO_WRITE_FIELD] === true && isTestConversation(conversationId);
    if (shadowNoWrite) { const k = (body as Record<string, unknown>).examWriterMarksKey; examWriterMarksKey = typeof k === "string" && k ? k.slice(0, 120) : null; }
    // 2026-11-29 作業員A（統括役の頼み・#870）: 段階で読むスイッチ（書き手の COMPOSE_*・2段の FIRST_CONTACT_READY_TWO_STAGE ほか）がこの番の会話で分かれるように、
    //   会話 id と rollout_overrides を入れ物に入れる（brain-core の入口と同じ形・この関数の後の流れで stagedOn が読む）。off と all の段では答えは今と同じ
    if (conversationId) { try { const ss = await import("@/app/lib/switch-stage"); if (ss.STAGED_SWITCHES.length) ss.enterSwitchStage(await ss.loadSwitchStageCtx(conversationId)); } catch { /* 入れ物なし＝env だけ（今と同じ） */ } }
    {
      const v = (body as Record<string, unknown>).testSceneMaterials;
      testSceneMaterials = (v === "off" || v === "on") && isTestConversation(conversationId) && !process.env.VERCEL_ENV ? v : null;
      const tf = (body as Record<string, unknown>).testFlags;
      if (tf && typeof tf === "object" && isTestConversation(conversationId) && !process.env.VERCEL_ENV) {
        testFlags = Object.fromEntries(Object.entries(tf as Record<string, unknown>).filter(([, x]) => x === "on" || x === "off")) as Record<string, "on" | "off">;
        // 9巡目（10/08）: rules_r9 は off／on／stage2 の3値。重ねは返信生成・最終チェック・（この中で走れば）ブレイン・ルールを読む全部の所に効く
        const r9 = parseRulesR9Flag((tf as Record<string, unknown>).rules_r9);
        if (r9) setRulesOverlay(resolveTestRulesOverlay(r9, true));
      }
      const ex = (body as Record<string, unknown>).testExcludeReplyText;
      testExcludeReplyText = typeof ex === "string" && ex.trim() && isTestConversation(conversationId) && !process.env.VERCEL_ENV ? ex : null;
    }
    enforceReplyModeGate = body.enforceReplyModeGate === true;
    lineDisplayName = (body.customerName || "").trim();
    recentMessages = body.recentMessages || [];
    // 2026-09-11 竹内方針3: 呼び名は下の「顧客名の確定」で resolveAddressName が1回だけ決める（旧 extractPreferredName は廃止）
    customerName = "";
    customerConditions = body.customerConditions || "";
    customerSummary = body.customerSummary || "";
    bodySummaryJson = body.summaryJson;
    customerStructured = body.customerStructured;
    replyHint = body.replyHint || "";
    // 2026-10-15 監査の残り #7（scripts/audit-rest-1015.ts --part=hint・30日）: 自動の手がかり（お客様の文の語だけで作る）が
    //   【🔴✨ 指定生成モード（全ルールの上書き）】になり、ブレインの本質・AIX の注記・本文の安全・返信側の AIX の判断を外していた
    //   （当たった 263番・ブレインの判断あり 100番・その時ブレインの AIX あり 55番でスタッフが押したのは 16番／中身がぶつかった 9番で竹内さん=ブレイン 8・手がかり 1）。
    //   自動の分は autoHints（下の本質の判断で材料の注記に下げる・無い時は今まで通り replyHint の上書き）に回す。戻す REPLY_HINT_BRAIN=off
    if (body.replyHintAuto && replyHint && replyHintBrainEnabled()) {
      replyHintAutoOrig = replyHint;
      replyHint = "";
    }
    activeTaskTypes = body.activeTaskTypes ?? [];
    screenshotBase64 = body.screenshotBase64;
    screenshotMediaType = body.screenshotMediaType;
    viewingNote = body.viewingNote || "";
    propertyStatus = body.propertyStatus;
    // テンプレート最適化モードのフィールド
    templateText = body.templateText || "";
    templateCategory = body.templateCategory || "";
    templateLabel = body.templateLabel || "";
    templateFocusPoints = (body.templateFocusPoints ?? body.conditions ?? []).filter(
      (p): p is string => typeof p === "string" && p.length > 0
    );
    noEmoji = body.noEmoji === true;
    soloEntry = body.soloEntry === true;
    pendingScheduledMessages = (body.pendingScheduledMessages ?? []).filter(
      (m) => m && typeof m.text === "string" && m.text.length > 0
    );
    vacatingDate = body.vacatingDate ?? null;
    staffMessagedToday = body.staffMessagedToday === true;
    aixSourceMessage = body.aixSourceMessage || "";
    aixPickerMode = typeof body.aixPickerMode === "string" && body.aixPickerMode.trim() ? body.aixPickerMode.trim().slice(0, 40) : null;
    templateId = typeof body.templateId === "string" && /^[0-9a-f-]{36}$/i.test(body.templateId) ? body.templateId : null;
    // 過去の実例で作り直す時（scripts/audit-template-optimize-replay.ts・手元の開発サーバだけ）: 手本をこの時刻より前の送信に限る。本番では読まない
    if (process.env.NODE_ENV !== "production") {
      const rb = (body as { _replayBefore?: unknown })._replayBefore;
      templateReplayBefore = typeof rb === "string" && Number.isFinite(Date.parse(rb)) ? rb : null;
      const rx = (body as { _replayExcludeConversationId?: unknown })._replayExcludeConversationId;
      templateReplayExcludeConv = typeof rx === "string" && /^[0-9a-f-]{36}$/i.test(rx) ? rx : null;
    }
    hasStaffRepliedFromBody = typeof body.hasStaffReplied === "boolean" ? body.hasStaffReplied : undefined;
    externalBrainGate = body.brainMetaDirect
      ? {
          meta: body.brainMetaDirect.meta ?? null,
          lastMeta: null,   // bg-async 直列経路は直前に書いた meta を渡すので第2ソースは不要
          customerName: body.brainMetaDirect.customerName ?? "",
          conversationDirection: body.brainMetaDirect.conversationDirection ?? null,
          brainAnalyzedAt: body.brainMetaDirect.brainAnalyzedAt ?? null,
          restoredAfterShown: false,
        }
      : null;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body" }, { status: 400 });
  }

  const isTemplateOptimize = templateText.length > 0;
  /** 会話・ログに書いてよいか（お客様役の影の下書きは書かない） */
  const persist = !shadowNoWrite;
  // 2026-09-13 監査: どの経路の生成か（ティア率を経路別に測るため step2-tier・tpo_debug に残す）。
  //   bg_async_direct=ブレイン直列の自動生成 / auto=自動（cron 等・DB から判断を読む）/ manual=画面の再生成 / manual_hint=返信ヒント付き・✨ / template_optimize
  const generationCaller: "bg_async_direct" | "auto" | "template_optimize" | "manual_hint" | "manual" =
    externalBrainGate ? "bg_async_direct" : enforceReplyModeGate ? "auto" : isTemplateOptimize ? "template_optimize" : (replyHint || replyHintAutoOrig) ? "manual_hint" : "manual";

  // ─── 2026-09-20 竹内「ステータス申込以降は別の管理ツールで LINE しているので返信生成しなくて良い」───
  //   「審査落ちて物件提案中に戻るときあるからその時はまた生成するようにする」
  //   → **ステータスだけで決まる**ので、戻れば次の生成から自動でまた作られる（復帰の仕組みは要らない）。
  //   表は conversation-status.ts の DRAFT_SKIP_STATUSES 1か所（AIX の判断 resolveReplyAixDecision・
  //   差分学習 analyze-diffs と同じ物を見る＝四者同名）。
  //   テンプレート最適化はお客様への返信ではない（スタッフが送るテンプレの推敲）ので対象外。
  //   実測（90日）: 申込以降の会話54件でこの経路の生成が238件あった。
  // 2026-10-21 竹内さんの決定（ec4d5990）: 2番手で申込中（並行で探す）と明示的に決まった会話だけは止めず、物件提案中として作る
  //   （申込中の他の会話は今まで通り止める・parallel-second.ts）。読めなければ止める側（今まで通り）
  let earlyPostApplyFacts: PostApplyFacts | null = null;
  if (!isTemplateOptimize && state && PARALLEL_STATUSES.has(state) && conversationId && parallelSecondEnabled()) {
    try {
      earlyPostApplyFacts = await loadPostApplyFacts(supabase, conversationId);
      if (parallelSecondActive(earlyPostApplyFacts)) {
        console.log(JSON.stringify({ tag: "generate-reply:parallel-2nd", conversationId, state }));
        state = effectiveStatusForParallel(state, true) ?? state;
      }
    } catch { earlyPostApplyFacts = null; }
  }
  // 2026-10-28 竹内さん #13: 申込・審査中でも画面の「AI文案を作成」を手で押した時だけは作る（自動の下書きは止めたまま・MANUAL_DRAFT_POST_APPLY=on・apply-status-aix.ts）
  const manualPostApplyOk = manualDraftAllowedPostApply({ on: manualDraftPostApplyOn(), caller: generationCaller, state });
  if (manualPostApplyOk && state && DRAFT_SKIP_STATUSES.has(state)) console.info("[generate-reply] manual:post_apply_allowed", JSON.stringify({ state, caller: generationCaller }));
  if (!isTemplateOptimize && state && DRAFT_SKIP_STATUSES.has(state) && !manualPostApplyOk) {
    console.info("[generate-reply] skip:post_apply_status", JSON.stringify({ state, caller: generationCaller }));
    return new Response(
      JSON.stringify({ ok: false, reason: "post_apply_status", status: state }) + "\n",
      { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }

  // 空メッセージは Vision 呼び出しより前に弾く（無駄な API 課金・待ち時間の防止）
  // テンプレート最適化モードのみ例外: テンプレ送信はスタッフ発信の続きで行われることが多く、
  // お客様の新着メッセージが無いケースが正当。履歴の最後のお客様発言、無ければ合成文脈で代替する
  if (!message) {
    if (isTemplateOptimize) {
      // 2026-09-27 竹内「AIXのあとのひとこと」: AIX の後の一言（aixSourceMessage あり）で、最後のお客様の発言の後にこちらが送っていたら
      //   「新着なし・AIX の続きの1通」を入れる（旧: 既に AIX で応えた古い発言を入れ、「かしこまりました／とんでもございません」から書き出していた。
      //   スタッフの実送信で返事の言い回しから書き出したのは 2/102）。判定は app/lib/template-optimize-context.ts
      message = resolveTemplateOptimizeMessage(recentMessages, { afterAix: !!aixSourceMessage }).message;
    } else {
      return NextResponse.json({ ok: false, error: "message required" }, { status: 400 });
    }
  }

  // 孤立サロゲート（LINE絵文字等）をU+FFFDに置換してAnthropicへのHTTP 400を防止
  const _sanitizeSurrogates = (s: string) =>
    s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�");
  message = _sanitizeSurrogates(message);
  recentMessages = recentMessages.map(m => ({ ...m, text: _sanitizeSurrogates(m.text) }));
  aixSourceMessage = _sanitizeSurrogates(aixSourceMessage);
  // A-1: LINE sentinel「[スタンプ]」行を除去してから TPO 判定に回す（スタンプ単独は装飾のみ＝短い了承扱い）。
  //      全行スタンプなら「[スタンプ]」1行を残す（空メッセージ扱いにならないよう TPO_NEUTRAL_ACK_RE / DECOR 判定側で吸収）
  if (!isTemplateOptimize && STAMP_LINE_RE.test(message)) {
    const stripped = message.split("\n").filter((l) => !STAMP_LINE_RE.test(l)).join("\n").trim();
    message = stripped || "😊";
  }
  // A-16: Vision抽出テキスト（「[画像] 」始まり）はスクショ内容としてラベル付け＋端末ステータス等のノイズ除去
  // 2026-09-14 竹内（Hina 事例）: 先頭の1通だけでなく全ての画像の通に、「お客様の発言ではない」見出し（IMAGE_TEXT_LABEL・判定側と同じ定数）を付ける。
  //   旧「【スクショ内容】」は発言でないことを伝えておらず、SNS 広告の「ペット可」を質問と読んで「ペット飼育の可否確認」を書いた
  if (!isTemplateOptimize && /\[画像\] /.test(message)) {
    message = message.split(MSG_SEP).map((u) => /^\s*\[画像\] /.test(u)
      ? imageUnitLabel(u, IMAGE_TEXT_LABEL) + u.replace(/^\s*\[画像\] /, "").replace(/\d{1,2}:\d{2}\s*(?:5G|4G|LTE)?|1分で完了[^\n]*|お問い合わせ\(無料\)/g, "").trim()
      : u).join(MSG_SEP);
  }
  // お客様が書いた言葉だけ（意図の判定用。画像の読み取り文の通は除く）。物件の特定（URL・スクショ）には message を使う
  const intentMessage = customerOwnWords(message).split(MSG_SEP).filter((u) => u.trim() !== "[画像]").join(MSG_SEP);

  // テンプレート最適化モード: 旧adaptルートで実績のある前処理をプロンプト組み立て前に適用
  // （退去予定日/内覧可能日の◯月◯日置換 + 挨拶差し替え。共有lib: app/lib/template-preprocess.ts）
  let preprocessedTemplate = "";
  // 2026-09-26 竹内「AIX からテンプレートの場合は挨拶入れない等の関係性」: テンプレート最適化の挨拶は
  //   「今日こちらが**会話文**を送ったか」（資料文＝🌟物件カード・【】見積の本体・室内イメージ URL・画像 は数えない＝スタッフの実送信の形）で決め、
  //   入口（applyGreetingSwap）・プロンプト（◆ 挨拶）・出口（applyDailyGreeting の消す方向だけ）の3か所で同じ値を使う。
  //   画面の staffMessagedToday（sentByStaffToday＝画像・資料も数える）は、資料だけの日に挨拶を消してしまう（スタッフは 37/38 で残す）ので使わない。
  //   画面の一覧に1分前の送信がまだ無いことがあるので DB でも見る（daily-greeting-server.ts）。測定: scripts/audit-staff-relation.ts
  let templateTalkedToday = false;
  if (isTemplateOptimize) {
    templateTalkedToday = staffTalkedToday(recentMessages) || await staffTalkedTodayFromDb(conversationId);
    preprocessedTemplate = applyVacatingDateToTemplate(_sanitizeSurrogates(templateText), vacatingDate);
    preprocessedTemplate = applyGreetingSwap(preprocessedTemplate, templateTalkedToday);
    // 2026-09-27 竹内「AIXのあとのひとこと」: 新着1件の時だけ、テンプレの比べる言い方を骨格から外す（注記だけでは骨格厳守に負けた・実送信の過半数は物件名から）
    if (aixSourceMessage) preprocessedTemplate = applyPickerToTemplate(preprocessedTemplate, aixPickerMode);
    // 2026-09-27 検証の指摘: テンプレ原文の崩れた締め（お気に召されたお部屋ご都合）を、スタッフの多数派の形にして見せる（入口だけ・出口は書き換えない）
    if (aixSourceMessage) preprocessedTemplate = fixTemplateClosing(preprocessedTemplate);
  }
  // 2026-12-10 作業員D（統括役の最優先・竹内さん 12/10 18:05 KB 1eba4f39「申込への次におくるAIXテンプレート…毎回この文のニュアンスの部分が選ばれていない」）:
  //   竹内さんがテンプレートの文のまま送っている決まった文（②申込時フォーマット（続き）等・app/lib/aix-template-verbatim.ts）は LLM で書き直さずテンプレートの文のまま返す。
  //   書き直しでマスキングの一文が消え・締めが他のスタッフの「お申込み可能です」に変わっていた。穴のある文は対象外。AIX_TEMPLATE_VERBATIM（段階・既定 off）
  if (isTemplateOptimize && aixTemplateVerbatimOn()) {
    const vt = verbatimTemplateText({ category: templateCategory, label: templateLabel, text: templateText });
    if (vt) {
      console.log(JSON.stringify({ tag: "generate-reply:template-verbatim", conversationId: conversationId ?? null, label: templateLabel.slice(0, 40) }));
      return new Response(vt, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
  }

  // 初回例外（first_reply exemption）: 真の初回（スタッフの非AIXテキスト返信ゼロ）は
  // reply_mode ゲートをスキップして初回挨拶ドラフト生成を優先する。
  // SUGGESTED_AIX トレーラーの first_reply 例外（初回対応フェーズはAIX誘導不要）と同じ設計意図をゲートにも適用。
  const isFirstReplyGateExempt =
    normalizeState(state || "first_reply") === "first_reply" &&
    !recentMessages.some(
      m => m.sender === "staff" && !m.isAix && m.text && m.text !== "[画像]" && m.text !== "[動画]"
    );

  // ─── メイン try（fail-close 境界）───
  // reply_mode ゲート（チェックポイントA）〜 ai_prompts 取得までの前処理ゾーンも try に含める。
  // ここで例外が起きると従来は draft_pending_at 未クリアの 500 となり毎分cronが永久リトライしていた。
  // catch（本関数末尾）が draft_pending_at クリア + 500 返却を行う。
  // fetchReplyModeGate の DB障害（gate_unavailable throw）もここで fail-close される。
  try {
  // ─── reply_modeゲート チェックポイントA ───
  // meta が既に "aix" ならAnthropic呼び出し前にゼロコストで中止（cron再試行時など）。
  // null（未分析/webhookワイプ直後）はここでは素通しし、チェックポイントBで再確認する。
  // brainMetaDirect 指定時（bg-asyncのbrain直列実行後）は DB フェッチせずその値を使う
  // enforceReplyModeGate=false（手動ボタン）はゲートをスキップ。bg-async/cronのみtrueを渡す設計。
  // 重複フェッチ解消(2026-08): チェックポイントAで取得した gate を後段の brainGate 構築で再利用する
  // （AとbrainGate構築の間に suggested_aix_meta への書き込みは無いためスナップショット再利用は安全。
  //   チェックポイントBの新鮮フェッチは意図的な設計のため対象外）
  let gateFromCheckpointA: Awaited<ReturnType<typeof fetchReplyModeGate>> = null;
  if (enforceReplyModeGate && conversationId && !isTemplateOptimize && !isFirstReplyGateExempt) {
    const gate = externalBrainGate ?? await fetchReplyModeGate(conversationId);
    gateFromCheckpointA = gate;
    if (gate?.meta?.reply_mode === "aix") {
      console.log("[generate-reply] reply_mode=aix → 自動ドラフト中止(A):", conversationId);
      return applyAixGateAndRespond(conversationId, gate.meta, gate.customerName);
    }
  }

  // ─── post_apply / skip_status ガード（手動呼び出しのみ）───
  // is_post_apply=true または DRAFT_SKIP_STATUSES のステータスの会話に対してスタッフが手動で
  // AI生成を実行した場合、draft生成をスキップする。
  // brainMetaDirect 経由（bg-async の brain直列実行後）はすでに bg-async 側でチェック済みのため
  // externalBrainGate !== null の場合はスキップ不要。
  // ─── 2026-09-19 竹内「自動返信モードのお客さんの返信はクロードのAPI使う形でいく」───────────────
  //   → 2026-09-21 竹内「自動返信の部分もDeepsheekに切り替える」で llm-alt-provider の allowAutoSend 既定 on。
  //     2026-09-23 竹内「自動返信の生成もdeepseekに切り替える」: 実測（llm_usage_logs）で 9/19 の切替以降、本番の返信本文の生成は
  //     自動返信オンの会話を含めて 100% DeepSeek（Claude に残るのは申込以降と失敗時の戻りだけ）。印はその判断の記録として残す。
  //   下の post_apply ガードは手動呼び出しの時しか走らない（自動の下書きは bg-async 経由で通らない）ので、
  //   ここで独立して読む。切り替えていない時は無駄なクエリになるが、**送ってしまってからでは戻せない**ので確実さを取る。
  // ─── 2026-09-19 竹内「申込以降はいれない」───────────────────────────────────────
  //   申込フェーズ以降は個人情報（本人確認書類・申込書・勤務先・年収・保証人）が集中し、
  //   かつこのツールの仕事は申込までなので、別クラウドに回さない。**開くスイッチは作らない**。
  //   自動の下書きは DRAFT_SKIP_STATUSES でそもそも作られないが、**手動生成は通る**のでここで守る。
  //   同じ1クエリで状態も読む（読めなければ「回さない」側へ倒す＝fail-closed）。
  let autoSendConversation = false;
  let postApplyConversation = false;
  // 2026-10-21（023ec7bd）DeepSeek に渡さない側の申込以降: 印だけ残って戻した会話は申込以降に数えず時刻の線で切る（post-apply.ts deepseekPostApply）。
  //   下書きの中の機能（手続きの答え・メモ等）の切り替えは今までどおり postApplyConversation（変えない）
  let altPostApply = false;
  // 記録が読めた時の判定（下書きを止める側はこちらを見る。読めない時は止めない）
  let postApplyResolved: ReturnType<typeof resolvePostApply> | null = null;
  // 2026-12-24 作業員W1（337c7690・ESTIMATE_NEXT_BY_STAGE）: 申込の記録の時刻（このお部屋探しで申込の経験があるかの読み）
  let postApplyFactsForStage: PostApplyFacts | null = null;
  let postApplyDraftAllowed = false;
  // 2026-10-21（ec4d5990）2番手で申込中（並行で探す）: 線は引かず（全部）、出口で申込情報の値を伏せる印 masked を付ける
  let deepseekMasked = false;
  // DeepSeek に渡してよい線（null＝申込中・読めない／ISO＝この時刻より後だけ／-Infinity＝全部）。会話が無ければ申込の記録も無い
  let deepseekCutoff: DeepseekCutoff = conversationId ? null : NO_CUTOFF;
  // 2026-10-20 審査の事情（夜の仕事・外国籍・保証人の事情・他人の名義・滞納 等）が会話に出たか（screening-sensitive.ts・LLM なし）。
  //   先に読み始めて下の「時刻の線」で待つ（読めなければ当たった側＝Claude に倒す）
  const screeningSensitivePromise: Promise<ScreeningSensitiveHit | null> | null = conversationId && screeningPiiClaudeEnabled()
    ? loadScreeningSensitive(supabase, conversationId).catch((e) => {
      console.warn("[generate-reply] screening-sensitive 読めない → Claude に倒す", e instanceof Error ? e.message : String(e));
      return { category: "職業（夜の仕事・無職 等）", word: "(読めない)" } as ScreeningSensitiveHit;
    })
    : null;
  if (conversationId && !isTemplateOptimize) {
    try {
      // 2026-09-23 竹内「AIXの申込へボタンがトリガーにする」: status は27.4%の会話で遅れていて、
      //   DeepSeek での返信生成 157回のうち 37回（6会話）が申込へ押下・本人確認書類の後だった（scripts/audit-post-apply-gate.ts）。
      //   status ∪ スタッフの印 ∪ 申込へ押下 ∪ 本人確認書類の受信 を1つの純関数で見る（app/lib/post-apply.ts）
      const [{ data: autoRow, error: autoErr }, facts] = await Promise.all([
        supabase.from("conversations").select("auto_send_enabled").eq("id", conversationId).maybeSingle(),
        earlyPostApplyFacts ? Promise.resolve(earlyPostApplyFacts) : loadPostApplyFacts(supabase, conversationId),
      ]);
      if (autoErr) throw new Error(autoErr.message);
      const row = autoRow as { auto_send_enabled?: boolean | null } | null;
      autoSendConversation = row?.auto_send_enabled === true;
      const r = resolvePostApply(facts);
      postApplyResolved = r;
      postApplyFactsForStage = facts;
      // 2026-10-21 印だけ残って戻した会話は下書きを止めない（個人情報の線＝Claude 固定はそのまま・post-apply.ts badgeOnlyMovedBack）
      postApplyDraftAllowed = r.postApply && !postApplyDraftSkip(facts);
      // 2026-09-26 竹内「申込の間の部分は DeepSeek に渡さず、申込落ちてステータスを切り替えたら切り替えたところ以降渡せば個人情報防げる」:
      //   戻した会話（movedBack）は、切り替えた時刻（conversations.deepseek_cutoff_at・消えない列）より後だけを DeepSeek に渡す（下の「時刻の線」）。
      //   旧の歯止め（戻した会話は丸ごと Claude のまま）はこの仕組みに置き換えた。監査: scripts/audit-deepseek-pii.ts
      // 2026-10-21（ec4d5990）2番手で申込中（並行で探す）は申込以降の切り替え（手続きの答え・メモ等を止める）も外す＝物件提案中として作る。
      //   DeepSeek は線を引かず印 masked（出口で申込フォームの値を伏せてから渡す・post-apply.resolveDeepseekEntrance）
      // 2026-12-24 作業員W2（KB 701730c4・APPLICATION_LINE_STATUS_NEEDS_DOCS・既定 off＝事実が無い）: 押下だけで申込中になり書類が無い会話を bg-async が押下の前の status で頼んだ時（state が申込以降でない）も同じく物件提案の側で作る（画面の手の生成は state が申込中のまま＝今まで通り）
      postApplyConversation = r.postApply && !parallelSecondActive(facts) && !(statusAixApplyBeforeDocs(facts) && !DRAFT_SKIP_STATUSES.has((state ?? "").trim()));
      const entrance = resolveDeepseekEntrance(facts);
      altPostApply = entrance.altPostApply;
      deepseekCutoff = entrance.cutoff;
      deepseekMasked = entrance.masked;
      if (r.postApply && r.reason !== "status") console.log(JSON.stringify({ tag: "generate-reply:post-apply", conversationId, reason: r.reason }));
    } catch {
      // 読めなければ自動返信は false（通常どおり）だが、申込以降は true に倒す（個人情報を外に出さない）
      postApplyConversation = true;
      altPostApply = true;
      deepseekCutoff = null;
      deepseekMasked = false;
    }
  }
  // テンプレートの最適化も会話の履歴を使うので同じ線で見る（下書きを止める判定には使わない）
  if (conversationId && isTemplateOptimize) deepseekCutoff = await loadDeepseekCutoff(supabase, conversationId);

  // 2026-09-23 竹内「申込中は別のツールで文生成しているので、ここ文生成しなくて大丈夫なところとなる」:
  //   旧は is_post_apply と status だけを見ていた（status は27.4%の会話で遅れる）。上で読んだ同じ記録（post-apply.ts:
  //   status ∪ 印 ∪ 申込へ押下 ∪ 本人確認書類、否決で戻したら時間順で解く）で止める。読めなかった時は止めない（下書きが黙って消えないように）
  if (conversationId && externalBrainGate === null && !isTemplateOptimize && postApplyResolved?.postApply && !postApplyDraftAllowed && !manualPostApplyOk) {
    console.log("[generate-reply] post_apply → ドラフト生成スキップ:", JSON.stringify({ conversationId, reason: postApplyResolved.reason }));
    return NextResponse.json({ skipped: true, reason: "post_apply_or_skip_status", post_apply_reason: postApplyResolved.reason });
  }

  // ─── 2026-09-26 竹内「申込の間の部分は DeepSeek に渡さず、申込落ちてステータスを切り替えたら、切り替えたところ以降渡せば個人情報防げる」───
  //   DeepSeek に送る時だけ、線（deepseekCutoff）より前の履歴・派生データ（ブレインの判断・会話の方向・要約・セーブデータ・台帳・AIX の履歴）を落とす。
  //   Claude に送る時は1バイトも変えない（ブレイン等の Claude の経路は今までどおり）。
  //   ・線より前の発言への返信（戻した直後に申込中の発言へ下書きを作る）は DeepSeek に渡さない（今の発言そのものが線より前）
  //   ・出口（llm-alt-provider）には「判定を通った印」を置く（ヘッダ＋リクエストの箱）。印が blocked・無い会話の呼び出しは出口で Claude に戻す（二重の鍵）
  const replyCutLine = cutoffMs(deepseekCutoff);
  const replyGoesAlt = !altPostApply && replyCutLine !== null
    && willRouteAlt("reply_generate", { postApply: false, autoSend: autoSendConversation });
  const latestCustomerAtForCut = [...recentMessages].reverse().find((m) => m.sender === "customer")?.createdAt ?? null;
  let deepseekBlocked = replyCutLine === null;
  /** DeepSeek に回る時だけ入る「申込期間のまとめ（個人情報なし）」（Claude の時は空＝Claude には全履歴が今まで通り渡る） */
  let applyPeriodNote = "";
  let deepseekCutActive = false;
  if (replyGoesAlt && replyCutLine !== NO_CUTOFF) {
    if (isAfterCutoff(latestCustomerAtForCut, deepseekCutoff) || (isTemplateOptimize && !latestCustomerAtForCut)) deepseekCutActive = true;
    else deepseekBlocked = true;
  }
  // 2026-10-20 竹内「個人情報が絡む部分はかならずクロードにする」: 審査の事情が送る窓（今の発言・履歴のお客様の通）か、
  //   この会話のお客様の通・AIX の審査の返事に一度でも出ていれば、申込以降と同じ blocked にする（返信も中の呼び出しも Claude のまま）。
  //   会話単位で残す（メモ・要約・セーブデータに事情が残るので、窓から外れても DeepSeek に出さない）。戻す SCREENING_PII_CLAUDE=off
  if (!deepseekBlocked && screeningPiiClaudeEnabled()) {
    const windowHit = screeningSensitiveInMessages([
      ...recentMessages.map((m) => ({ sender: m.sender, text: m.text })),
      ...(message ? [{ sender: "customer", text: message }] : []),
    ]);
    const hit = windowHit ?? (screeningSensitivePromise ? await screeningSensitivePromise : null);
    if (hit) {
      deepseekBlocked = true;
      deepseekCutActive = false;
      if (!altPostApply) setDeepseekScope({ screeningOnlyBlocked: true }); // 2026-12-31 作業員W2（#2097・竹内さんの答え 2415b490）: 審査の事情だけで blocked にした印を箱に置くだけ（出口は試験で回全体が OpenAI の時だけ読む・本番では誰も読まない）
      console.log(JSON.stringify({ tag: "screening-sensitive:claude", conversationId, category: hit.category, in: windowHit ? "window" : "conversation" }));
    }
  }
  // Claude に行く会話で線がある時も、名札の無い中の呼び出しが DeepSeek に回らないよう blocked にしておく
  const replyCutMark: CutoffMark = deepseekBlocked || (replyCutLine !== NO_CUTOFF && !deepseekCutActive) ? { kind: "blocked" } : entranceMarkOf(deepseekCutoff, deepseekMasked);
  setDeepseekScope({
    conversationId: conversationId ?? null,
    mark: replyCutMark,
    // 2026-10-20 中の呼び出し・Jev が同じ会話の審査の事情を DB から読み直さない（screening-sensitive-server）
    ...(screeningSensitivePromise ? { screeningSensitive: () => screeningSensitivePromise } : {}),
    ...(deepseekCutActive && conversationId && typeof deepseekCutoff === "string"
      ? { netChunks: onceAsync(() => loadPreCutoffCustomerChunks(supabase, conversationId, deepseekCutoff as string)) }
      : {}),
  });
  if (deepseekCutActive) {
    const before = recentMessages.length;
    recentMessages = filterAfterCutoff(recentMessages, (m) => m.createdAt, deepseekCutoff);
    // 画面・呼び出し元が渡した要約（作った時刻が分からない）は渡さない。構造化サマリーは DB から作った時刻つきで読み直す
    customerSummary = "";
    bodySummaryJson = undefined;
    pendingScheduledMessages = [];
    // 2026-09-27: AIX の後の一言（🟣）の材料は、線より後に残った履歴に同じ文の送信がある時だけ残す（無ければ今まで通り渡さない）。
    //   旧は常に空にしていた → 線のある会話（審査落ちで戻した会話）では 🟣 が 🟠 に落ち、一言がお客様の最後の発言への返事になった（YUMA 2/2回）
    if (!aixSourceSurvivesCut(aixSourceMessage, recentMessages)) aixSourceMessage = "";
    if (externalBrainGate) externalBrainGate = cutBrainGate(externalBrainGate, deepseekCutoff);
    console.log(JSON.stringify({ tag: "deepseek-cutoff:cut", conversationId, line: deepseekCutoff, messages: { before, after: recentMessages.length } }));
    // 2026-09-27 竹内「申込中の部分はクロードに切り替えて要約して（…切り替えた時に連動してクロードが申込期間の部分を要約して DeepSeek に渡す）」:
    //   線より前（申込期間）の代わりに、Claude が作って検査を通した「申込期間のまとめ（個人情報なし）」を1ブロックで渡す（毎回変わる所＝行動台帳の後ろ）。
    //   まだ無ければ返した後に作る（次の生成から効く・brain-sweep も5分毎に拾う）
    if (conversationId) {
      const ap = await loadApplyPeriodNote(conversationId, deepseekCutoff);
      applyPeriodNote = ap.note;
      if (ap.missing && persist) {
        const cid = conversationId;
        try { after(() => ensureApplyPeriodSummary(cid).then(() => {}, () => {})); } catch { /* after の外（テスト等）は sweep に任せる */ }
      }
      console.log(JSON.stringify({ tag: "apply-summary:note", conversationId, has: !!applyPeriodNote, missing: ap.missing }));
    }
  } else if (deepseekBlocked && replyGoesAlt) {
    console.log(JSON.stringify({ tag: "deepseek-cutoff:blocked", conversationId, line: deepseekCutoff, latestCustomerAt: latestCustomerAtForCut }));
  }

  // ─── LINE グループの会話（2026-09-21 竹内・黒明様お部屋探し）────────────────────────────
  //   グループはスタッフがお客様とのやり取りのために作る（招かれる）もので、関係は既にある。
  //   しかもグループでのスタッフの発言は LINE アプリから直接送る事が多く、こちらの記録に残らないので
  //   「こちらはまだ何も送っていない＝初回」と誤読して「はじめまして…鈴木と申します」を付けていた（9/21 実物）。
  //   → グループでは初回の挨拶を付けない。表示名（【グループ】…）は人の名前ではないので呼び名にも使わない。
  let isGroupConversation = false;
  if (conversationId) {
    try {
      const { data: tgt } = await supabase.from("conversations").select("line_user_id").eq("id", conversationId).maybeSingle();
      isGroupConversation = isMultiPersonTarget((tgt as { line_user_id?: string | null } | null)?.line_user_id ?? null);
    } catch { /* 読めなければ従来どおり */ }
  }
  if (isGroupConversation) {
    hasStaffRepliedFromBody = true;
    if (state === "first_reply") state = "proposing";
    if (isGroupConversationName(lineDisplayName)) lineDisplayName = "";
    console.log(JSON.stringify({ tag: "reply:group-conversation", conversationId }));
  }

  // ─── 顧客名の確定（2026-09-11 竹内方針3: 実際に呼んでいる名前のまま・途中で変えない）────────────────
  //   resolveAddressName が唯一の決定（validate-reply.ts）。優先: ①直近スタッフ送信（人間・AIX）の行頭の呼びかけ ②強いつながり
  //   （〇〇さんにオススメ／ご希望）③スタッフの呼び履歴が無い時だけ顧客の名乗り ④DB property_customers ⑤表示名 ⑥""（名前を出さない）。
  //   旧実装は extractPreferredName（1行目しか見ない・カタカナ「サン」で AIX カードの「ネッサンス」から「ネッ」を抽出）→ 表示名 → DB の順で、
  //   page 経路と bg 経路で呼び名が変わっていた（見木: page=響夢／bg=見木）。page / bg どちらでも DB 名を常に引いて1回だけ決める
  //   2026-09-12 竹内方針C: 人間スタッフの呼び名を AIX より優先し、名前の開示（名乗り・申込フォーマット・本人確認書類）の直後の一時切替に
  //   追従しない（元の名前の固定）。DB名・履歴150件（顧客発言・is_aix_generated 込み）の取得は check-reply と同じ関数で行う
  let addressName: AddressNameVerdict = { name: "", source: "none", evidence: "", at: null, aliases: [] };
  {
    let pcName = "", convName = "";
    try {
      const r = await resolveAddressNameForConversation(conversationId, recentMessages, lineDisplayName);
      ({ pcName, convName } = r);
      addressName = { name: r.name, source: r.source, evidence: r.evidence, at: r.at, aliases: r.aliases };
    } catch (e) {
      console.warn("[generate-reply] 呼び名の決定に失敗（窓内の結果で続行）:", e instanceof Error ? e.message : e);
      addressName = resolveAddressName({ messages: recentMessages, displayName: lineDisplayName });
    }
    customerName = addressName.name;
    if (!customerName) {
      console.warn("[generate-reply] 実名として使える呼び名なし（名前なしで生成）:", { conversationId, lineDisplayName, pcName, convName });
    }
  }
  // S-5: 顧客自身が書いた「〇〇様／〇〇さん」（連名者・保証人・家族等）は NAME_MISMATCH の除外リストに入れる
  const allowNamesForCheck: string[] = (() => {
    const out = new Set<string>();
    for (const m of recentMessages) {
      if (m.sender !== "customer" || !m.text) continue;
      for (const mm of m.text.matchAll(/([一-鿿々]{1,4}|[ぁ-んゝゞ]{2,6}|[ァ-ヴヽヾー]{2,6})\s*(?:様|さま|さん)/g)) {
        const n = normalizeCustomerName(mm[1]);
        if (n) out.add(n);
      }
    }
    return [...out].slice(0, 8);
  })();

  // activeTaskTypes の自動補完（Cron等で body.activeTaskTypes が渡されない場合のサーバー側フォールバック）
  // line_tasks から進行中（status=pending）のタスクを検出して補完する。
  // これにより generate-pending-drafts 等がタスク情報を渡し忘れても property_check ガードが効く。
  if (activeTaskTypes.length === 0 && conversationId) {
    try {
      const { data: dbActiveTasks } = await supabase
        .from("line_tasks")
        .select("task_type")
        .eq("conversation_id", conversationId)
        .eq("status", "pending");
      if (dbActiveTasks && dbActiveTasks.length > 0) {
        activeTaskTypes = dbActiveTasks.map((t: { task_type: string }) => t.task_type);
      }
    } catch (err) {
      // DB検出失敗時はガードなしで通常生成を続行（生成自体を止めない）
      console.error("[generate-reply] activeTaskTypes DB補完失敗:", err);
    }
  }
  // 2026-09-09 Fable5 行動台帳用: pending＋completed・直近30日・20件（activeTaskTypes は従来通り pending のみ）。fail-open
  let ledgerTasks: LedgerTask[] = [];
  if (conversationId && !isTemplateOptimize) {
    try {
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const { data } = await supabase
        .from("line_tasks")
        // 2026-09-10 Fable5 Sさん事例: result（確認結果）が NULL の completed は「AIX 送信で機械的に閉じられただけ」で
        //   顧客に報告していない。台帳が confirmation_reported を立てるかの判定に必須の列
        .select("task_type, status, created_at, completed_at, result")
        .eq("conversation_id", conversationId)
        .in("status", ["pending", "completed"])
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(20);
      ledgerTasks = (data ?? []) as LedgerTask[];
      if (deepseekCutActive) ledgerTasks = filterAfterCutoff(ledgerTasks, (t) => t.created_at ?? null, deepseekCutoff);
    } catch (err) { console.error("[generate-reply] ledger line_tasks 取得失敗:", err); }
  }
  // 2026-11-27 作業員A（台帳 #829・竹内さんの決定 KB 212e2945「回答済み物件を未回答と表現しない・履歴照合が必須」）:
  //   確認タスクが pending のままでも、タスクの作成より後にこちらが文で結果を伝えていれば（全部の pending の確認タスクで）「確認中」から外す
  //   ＝下の【募集状況確認中】のヒント・確認の文脈・最終チェックが同じ扱いになる。PENDING_CHECK_ANSWERED_GUARD（既定 off・段階で読む）
  //   線は scripts/audit-pending-check-answered.ts（60日 257件: 外す番 432・前の確認の続きで次の通がまだ確認中＝誤検出 0）
  if (activeTaskTypes.includes("property_check") && conversationId && !isTemplateOptimize) {
    try {
      const { stageOn } = await import("@/app/lib/rollout");
      const { loadSwitchStageCtx } = await import("@/app/lib/switch-stage");
      const ctx = await loadSwitchStageCtx(conversationId);
      if (stageOn("PENDING_CHECK_ANSWERED_GUARD", conversationId, process.env, ctx.overrides)) {
        const { allPendingChecksAnswered, dropAnsweredCheck } = await import("@/app/lib/pending-check-answered");
        const { data: pend } = await supabase.from("line_tasks").select("created_at")
          .eq("conversation_id", conversationId).eq("task_type", "property_check").eq("status", "pending");
        const r = allPendingChecksAnswered((pend ?? []) as Array<{ created_at: string | null }>,
          recentMessages.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.createdAt ?? null, isAix: !!m.isAix })));
        logWatchMaterial(JSON.stringify({ tag: "gen:pending-check-answered", conversationId, tasks: r.verdicts.length, all: r.all, by: r.verdicts.map((v) => v.by) }));
        if (r.all) noteWriterMark("pending_answered_guard"); // 2026-12-01 作業員A（書き手の印・記録だけ）（確認中のタスクを答え済みとして外した番）
        activeTaskTypes = dropAnsweredCheck(activeTaskTypes, r.all);
      }
    } catch (err) { console.error("[generate-reply] PENDING_CHECK_ANSWERED_GUARD 失敗（今まで通り確認中のまま）:", err); }
  }
  // アクティブタスク状態をreplyHintに反映（動的コンテキスト注入）
  if (activeTaskTypes.includes("property_check")) {
    autoHints.push({ at: "head", text: "【募集状況確認中★最重要】現在スタッフが物件の募集状況を確認している最中です。内覧日程・物件提案・見積書の話は絶対にしない。お客様の短い返信（「すいません」「ありがとう」「わかりました」等）には「大丈夫ですよ！！募集状況確認出来次第ご連絡させて頂きます😊！！」のような短い返しのみ行う（確認対象「募集状況」を必ず書く。「すぐに」禁止）。（この指示は property_check タスクがアクティブな場合のみ適用。スタッフが物件送付済みでお客様が受取確認しているだけの場合は対象外）" });
  }

  // スクショがある場合: Sonnet Vision でトーク内容を抽出して replyHint に注入
  if (screenshotBase64) {
    try {
      const apiKey = (process.env.ANTHROPIC_API_KEY ?? "").replace(/\s/g, "");
      const visionRes = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
        headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model: "claude-sonnet-5",
          max_tokens: 1500,
          thinking: { type: "disabled" },
          messages: [{
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: (screenshotMediaType ?? "image/jpeg") as "image/jpeg" | "image/png" | "image/webp", data: screenshotBase64 } },
              { type: "text", text: `このLINEトークのスクリーンショットから会話内容を書き出してください。
「お客様: 〇〇」「スタッフ: 〇〇」の形式で時系列順に全て書き出す。
読み取れない場合は「読み取れませんでした」のみ返す。余計な説明不要。` },
            ],
          }],
        }),
      });
      if (visionRes.ok) {
        const visionData = await visionRes.json() as { content?: Array<{ type: string; text?: string }>; stop_reason?: string };
        warnIfTruncated(visionData.stop_reason, screenshotBase64.length);
        const extracted = visionData.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text?.trim() ?? "";
        if (extracted && !extracted.includes("読み取れませんでした")) {
          replyHint = [
            `【📱 スクショから読み取ったトーク内容（最優先の文脈として参照すること）】\n${extracted}`,
            replyHint,
          ].filter(Boolean).join(" / ");
        }
      }
    } catch (err) { console.error("[generate-reply] スクショ読み取り失敗 — 通常生成にフォールバック:", err); }
  }

  // DBカスタムプロンプトを取得（失敗時はハードコード値にフォールバック）
  let promptOverrides: PromptOverrides | undefined;
  try {
    const { data: dbPrompts } = await supabase.from("ai_prompts").select("key, content");
    if (dbPrompts && dbPrompts.length > 0) {
      let generationSystem: string | undefined;
      let quickPatterns: string | undefined;
      let realEstateRules: string | undefined;
      let smoraRules: string | undefined;
      let replyContentRules: string | undefined;
      let aixPropertyRecommendationRules: string | undefined;
      let aixPropertySendRules: string | undefined;
      for (const p of dbPrompts as { key: string; content: string }[]) {
        if (p.key === "generation_system") generationSystem = p.content;
        else if (p.key === "smora_quick_patterns") quickPatterns = p.content;
        else if (p.key === "real_estate_rules") realEstateRules = p.content;
        else if (p.key === "smora_rules") smoraRules = p.content;
        else if (p.key === "reply_content_rules") replyContentRules = p.content;
        else if (p.key === "aix_property_recommendation_rules") aixPropertyRecommendationRules = p.content;
        else if (p.key === "aix_property_send_rules") aixPropertySendRules = p.content;
        // phase_guide_* はコード(line-reply-prompts.ts)を正として使用・DBは無視
      }
      if (generationSystem || quickPatterns || realEstateRules || smoraRules || replyContentRules || aixPropertyRecommendationRules || aixPropertySendRules) {
        promptOverrides = {
          generationSystem,
          quickPatterns,
          realEstateRules,
          smoraRules,
          replyContentRules,
          aixPropertyRecommendationRules,
          aixPropertySendRules,
        };
      }
    }
  } catch (err) { console.error("[generate-reply] ai_prompts取得失敗 — ハードコード値にフォールバック:", err); }

    // S-2: 暫定の state 解決（brain 鮮度・条件提示は未確定なので後段で resolveState を再実行して phaseGuideKey を確定する）
    const hasAnyStaffTextMsg = recentMessages.some((m) => m.sender === "staff" && !!m.text && !/^\s*(?:\[(?:画像|動画|スタンプ|ファイル)\]\s*)+$/.test(m.text));
    // 2026-09-26 段3: status=viewing（審査管理の同期が書く）の時だけ、お客様の今の状況に内覧の話があるかを読む（約0.4秒・読むだけ）。
    //   無ければ viewing を内覧の手引きにしない（resolveState の viewingInPlay）。読めなければ従来どおり
    const viewingInPlay: boolean | null = (conversationId && state === "viewing")
      ? await getCustomerState(conversationId).then((s) => (s ? customerStateHasViewing(s) : null), () => null)
      : null;
    const currentState = resolveState(state, { hasStaffMsg: hasAnyStaffTextMsg, brainFresh: false, conversationId, viewingInPlay }).phase;

    // 画像送付を会話履歴に反映（[画像]をフィルタせず意味のあるラベルに変換）
    // 2026-09-26 竹内「こちらが言ったことの関係性（AIX→テンプレは挨拶なし・前に送った物）」: 各「スモラ:」行に関係の札
    //   （〔AIXの続き・2分後〕〔お客様への返答〕等）や時刻を付ける案は**作らないと決めた**。
    //   - 天井: 関係を生成に渡しても そのまま送信 +6.4pt（新しい分 +3.6pt）・時刻のタイムラインは +3.9pt（scripts/audit-reply-relation.ts・audit-reply-timeline.ts）
    //   - スタッフの関係ごとの決まりは「その日はじめての会話文か（資料文は数えない）」1本に畳まれ、関係ごとの表にする過半数の決まりが無い
    //   - 時刻を並べると LLM が「夜遅くに」「お待たせ」を足しに行く（G32 を壊す）
    //   関係で実際に割れていたのはテンプレート最適化（AIX→テンプレ）の挨拶だけ → templateTalkedToday（入口・プロンプト・出口）で直した。
    //   約束の言い直しは出口で落とさない（言い直しを含む下書きの そのまま送信 33〜52%＝誤削除が出る）。
    // 連続する画像メッセージ（同一sender・同一isAixフラグ）は1エントリにまとめて枚数を _imageCount に記録
    type HistoryMsg = RecentMessage & { _imageCount?: number };
    const isImageOnlyMsg = (m: RecentMessage) =>
      m.text === "[画像]" || m.text === "[動画]" || (!m.text && !!m.imageUrl);
    const historyMsgs = recentMessages
      .slice(-25)
      .reduce<HistoryMsg[]>((acc, m) => {
        const prev = acc[acc.length - 1];
        if (prev && isImageOnlyMsg(m) && isImageOnlyMsg(prev) && prev.sender === m.sender && !!prev.isAix === !!m.isAix) {
          prev._imageCount = (prev._imageCount || 1) + 1;
        } else {
          acc.push({ ...m });
        }
        return acc;
      }, []);
    const historyLineOf = (m: HistoryMsg, i: number, arr: HistoryMsg[]): string | null => {
        const who = m.sender === "customer" ? "お客様" : "スモラ";
        const isImageMsg = isImageOnlyMsg(m);
        const imgCount = m._imageCount || 1;

        // AIX（AI提案）由来のスタッフメッセージは明示ラベル付け
        // ※行頭は「スモラ:」のまま維持（isFollowUp判定・過去返信抽出・挨拶判定の正規表現が「スモラ:」依存）
        if (m.sender === "staff" && m.isAix) {
          // AIXで物件を送る時は必ず画像もセット → isAix+画像のみ = AIX物件提案の資料
          if (isImageMsg) return imgCount > 1 ? `${who}: 【AIX物件提案の資料画像を${imgCount}枚送付した】` : `${who}: 【AIX物件提案の資料画像を送付した】`;
          if (m.text && m.imageUrl) return `${who}: (AI提案)【AIX物件提案の資料を送付しながら】「${m.text}」`;
          if (m.text) return `${who}: (AI提案)「${m.text}」`;
          return null;
        }

        if (isImageMsg) {
          if (m.sender === "customer") return imgCount > 1 ? `${who}: 【画像を${imgCount}枚送ってきた】` : `${who}: 【画像を送ってきた】`;
          // 連続スタッフ画像（isAixなし）は枚数のみで表現（前後文脈による判定は単発時のみ）
          if (imgCount > 1) return `${who}: 【画像を${imgCount}枚送付した】`;
          // スタッフの画像: 前後5件のテキストで文脈を判定（見積書はお客様の礼金反応からも判定可能）
          const startIdx = Math.max(0, i - 5);
          const nearbyMsgs = arr.slice(startIdx, i + 4).filter((_, ni) => startIdx + ni !== i);
          const nearby = nearbyMsgs.map((x) => x?.text || "").join(" ");
          if (/見積|初期費用|礼金/.test(nearby)) return `${who}: 【見積書を送付した】`;
          // 「確認します」→画像 の流れ → 空室確認済みとして扱う
          if (/確認|空室|空き|募集/.test(nearby)) return `${who}: 【空室確認済み・物件資料を送付した】`;
          if (/物件|お部屋|ピックアップ|間取り|アパート|マンション|資料/.test(nearby)) return `${who}: 【物件資料を送付した】`;
          return `${who}: 【物件資料・画像を送付した】`;
        }

        // テキスト + 画像が同一メッセージの場合
        if (m.imageUrl && m.text && m.text !== "[画像]") {
          const label = m.sender === "staff" ? "【物件資料を送付しながら】" : "";
          return `${who}: ${label}「${m.text}」`;
        }

        if (!m.text) return null;
        return `${who}: ${m.text}`;
    };
    // 2026-09-26 竹内「ここの部分改善する根本的に」: 各行の送った時刻を持ったまま組む（「直前のこちら」を時刻で区切るため）
    const historyEntries = historyMsgs
      .map((m, i, arr) => ({ line: historyLineOf(m, i, arr), m }))
      .filter((e): e is { line: string; m: HistoryMsg } => !!e.line);
    const history = historyEntries.map((e) => e.line).join("\n");

    // AIXテンプレート最適化モードでは historyから過去のAIXメッセージブロックを除外する
    // → AIXメッセージは複数行にまたがるため、行単位ではなくブロック単位でフィルタする
    const historyForTemplate = aixSourceMessage
      ? history
          .split(/\n(?=(?:スモラ|お客様):)/)
          .filter(seg =>
            !seg.includes("(AI提案)") &&
            !seg.includes("AIX物件提案") &&
            // 直前以外のAIX物件オススメ（🌟始まり）を除外して過去物件の混入を防ぐ
            !(seg.startsWith("スモラ:") && seg.includes("🌟"))
          )
          .join("\n")
      : history;

    // 真の初回判定（冒頭挨拶を強制注入するかどうか）
    // 画像のみは「スタッフが返信した」とみなさないが、AIX経由の返信はカウントする
    // ※ AIXでのみ送信した場合に isFirstEverReply=true のまま残るバグを防ぐ
    // S-4: 「初回か否か」は履歴窓（20件）ではなく DB 事実（body.hasStaffReplied）を優先。未渡しなら従来の推定
    //      メディアのみ（画像・動画・スタンプ・ファイル）のスタッフ送信は「返信済み」に数えない（final-check MEDIA_ONLY_RE と同定義）
    // 2026-10-08 11巡目（r12 の調査・設計知見 788de85d を事実の線に）: こちらの送信が1通でもあれば（画像・AIX の物件カードだけでも）初回ではない＝
    //   はじめまして・自己紹介を出さない。旧は画像だけの送信を数えず、物件を先に送った会話で2通目に「はじめまして」を書いた。戻す FIRST_CONTACT_ANY_SEND=off
    const anyStaffSendInHistory = (process.env.FIRST_CONTACT_ANY_SEND ?? "").toLowerCase() !== "off"
      && recentMessages.some((m) => m.sender === "staff" && !!(m.text ?? "").trim());
    const isFirstEverReplyFromMsgs = anyStaffSendInHistory ? false : typeof hasStaffRepliedFromBody === "boolean"
      ? !hasStaffRepliedFromBody
      : !hasAnyStaffTextMsg;
    const shouldPrependGreeting = isFirstEverReplyFromMsgs && currentState === "first_reply";

    // follow-up検知（履歴末尾がスモラ = 2通目以降の生成）
    const allSpeakersInHistory = [...history.matchAll(/(?:^|\n)(スモラ|お客様):/g)];
    const isFollowUp = allSpeakersInHistory.length > 0 && allSpeakersInHistory[allSpeakersInHistory.length - 1][1] === "スモラ";

    // 最後のスモラメッセージを全文抽出（② の検索クエリ・① の表示用）
    // スプリット送信（連続複数行）を結合した全文を使用。buildGenerationMessages 内の lastStaffMsg と同一ロジック。
    // 2026-09-26 竹内「ここの部分改善する根本的に」（done-state.latestStaffBlock）:
    //   旧は「お客様の発言までの連続するこちらの発言」を時刻で区切らずに1つの塊にしていた（塊が6時間超にまたがる 8.0%・
    //   6時間以上前の約束を含む 3.8%）。YUMA では数日前の「駐車場の空き状況の確認」が今日の AIX と同じ塊に入り、古い約束を復唱させた。
    //   塊の一番新しい発言から6時間より前の発言は「直前」から外す（生成の lastStaffMsg にも同じ値を渡す＝同じ読み方）
    const staffBlock = latestStaffBlock(historyEntries.map((e) => ({
      sender: e.m.sender === "customer" ? "customer" as const : "staff" as const,
      text: e.line.replace(/^(?:スモラ|お客様):\s*/, "").trim(),
      t: Number.isFinite(Date.parse(e.m.createdAt ?? "")) ? Date.parse(e.m.createdAt ?? "") : null,
    })));
    if (staffBlock.dropped > 0) console.info("[staff-block]", JSON.stringify({ conversationId, kept: staffBlock.kept, dropped: staffBlock.dropped }));
    const lastStaffMsgForSearchUncut = (() => {
      const segments = history.split(/\n(?=スモラ:|お客様:)/);
      const groups: string[] = [];
      let cur: string[] = [];
      for (const seg of segments) {
        if (seg.startsWith("スモラ:")) {
          cur.push(seg.replace(/^スモラ:\s*/, "").trim());
        } else if (seg.startsWith("お客様:")) {
          if (cur.length > 0) { groups.push(cur.join("\n")); cur = []; }
        }
      }
      if (cur.length > 0) groups.push(cur.join("\n"));
      return groups.length > 0 ? groups[groups.length - 1] : undefined;
    })();
    const lastStaffMsgForSearch = staffBlock.dropped > 0 ? staffBlock.text : lastStaffMsgForSearchUncut;

    // ─── 見積書・割引の「約束済み」検出（見積二重宣言の防止）─────────────────
    // ① aix_usage_logs に estimate_sheet の使用履歴がある（AIXで見積書送付済み）
    // ①' M2: estimate_sent=true のログがある（「物件確認した・物件あった」に見積書を同封して送ったケース。
    //     aix_type は property_check_result のため ① では拾えず、直後の返信で見積書を二重宣言していた）
    // ② 直前スタッフ返信が既に割引・見積書の作成/送付を約束している（イエヤス割提示等）
    // のいずれかなら estimatePromised=true とし、estimatePromiseAckNote 注入＋enforceAixGates の
    // 置換文切替で「御見積書を作成しお送りします」宣言の再生成を止める。判定不能時は従来動作を維持。
    let estimateAlreadySent = false;
    // AIX実行済みアクション再宣言防止(2026-09-01)用の直近ログ。見積判定クエリと並列実行するため
    // DB往復の実時間は従来と同じ（見積側は .or フィルタのDB側評価を維持＝既存セマンティクスを一切変えない）。
    // 2026-09-09 Fable5 行動台帳: 台帳の一次証拠列（sent_at / line_message_id / generated_text / property_names / estimate_sent）まで取得
    type RecentAixRow = LedgerAixRow;
    let recentAixRows: RecentAixRow[] = [];
    // 2026-09-14 竹内「自分が送った内容を記憶して次の解析に引き継ぐ」: 送信時の記録（sent_facts）を行動台帳の一次証拠にする
    let recordedFacts: RecordedFact[] = [];
    // 2026-09-15 竹内（yasuki 事例）: 内覧に行ったスタッフが分かったこと（誰が契約するか・誰と相談しているか等・会話に書かれない事情）
    let viewingReports: ViewingReport[] = [];
    if (conversationId && !isTemplateOptimize) {
      try {
        const [estLogsRes, recentAixRes, recordedRes, viewingReportsRes] = await Promise.all([
          supabase
            .from("aix_usage_logs")
            .select("id")
            .eq("conversation_id", conversationId)
            .or("aix_type.eq.estimate_sheet,estimate_sent.is.true")
            .limit(1),
          supabase
            .from("aix_usage_logs")
            .select("aix_type, check_pattern, created_at, sent_at, line_message_id, generated_text, property_names, estimate_sent, template_name, prop_statuses")
            .eq("conversation_id", conversationId)
            .order("created_at", { ascending: false })
            .limit(30),
          loadRecordedFacts(conversationId),
          loadViewingReports(conversationId),
        ]);
        estimateAlreadySent = (estLogsRes.data?.length ?? 0) > 0;
        recentAixRows = (recentAixRes.data ?? []) as RecentAixRow[];
        recordedFacts = recordedRes;
        viewingReports = viewingReportsRes;
        // 2026-09-26 時刻の線: DeepSeek に送る時は、線より前の AIX の履歴・送った事実・内覧の報告を渡さない（「見積書を送ったか」の真偽だけは中身ではないので全体のまま）
        if (deepseekCutActive) {
          recentAixRows = filterAfterCutoff(recentAixRows, (r) => r.created_at, deepseekCutoff);
          recordedFacts = filterAfterCutoff(recordedFacts, (f) => f.sent_at, deepseekCutoff);
          viewingReports = filterAfterCutoff(viewingReports, (v) => v.reportedAt, deepseekCutoff);
        }
      } catch { /* 判定不能時は従来動作（宣言許可）を維持する */ }
    }
    // 顧客の現在のメッセージが新規見積依頼なら「送付済み」フラグを解除する
    // 過去に送付済みでも、新たに「見積出して」と依頼されたら新規依頼として処理（恒久ブロック防止）
    // 顧客が金額について確認・反応している場合（「179,180円ですか！」「176,180円ですよね？」等の
    // 金額確認質問）も解除する。宣言ブロックより金額質問への回答を優先するため
    // 2026-09-14 Hina 事例: 金額の確認・費用の質問・依頼・再確認・条件変更・日程はお客様の言葉（intentMessage）で見る（スクショの「2,980円」は質問ではない）
    const customerAskingAboutPrice = /[¥￥]?[0-9０-９][0-9０-９,，.．]{2,}[\s　]*円/.test(intentMessage);
    // 物件URL/物件特定情報つきの費用質問は「新しい物件への新規見積依頼」→ 送付済み/約束済みフラグを解除する
    // （過去の別物件の見積送付・約束が新物件の見積作成宣言を恒久ブロックするのを防ぐ。
    //   例:「この物件の初期費用が知りたいです」＋URL → 会社の定型フローとして必ず見積作成宣言が必要）
    // 2026-09-08 Fable5: 共有 RE（CUSTOMER_PROPERTY_REF_RE / CUSTOMER_COST_QUESTION_RE / STAFF_ESTIMATE_PROMISE_RE）に統一
    const hasPropertyRef = CUSTOMER_PROPERTY_REF_RE.test(message);
    const asksCost = CUSTOMER_COST_QUESTION_RE.test(intentMessage.replace(FORM_LABEL_RE, " "));
    const isNewPropertyCostAsk = hasPropertyRef && asksCost;
    if (
      estimateAlreadySent &&
      (CUSTOMER_ESTIMATE_REQUEST_RE.test(intentMessage) || customerAskingAboutPrice || isNewPropertyCostAsk)
    ) {
      estimateAlreadySent = false;
    }
    // staffPromisedEstimate にも同じオーバーライド: 直前の約束は別物件のもの＝新物件は新規見積として扱う
    const staffPromisedEstimate =
      !isNewPropertyCostAsk && !!lastStaffMsgForSearch && STAFF_ESTIMATE_PROMISE_RE.test(lastStaffMsgForSearch);
    const estimatePromised = !isTemplateOptimize && (estimateAlreadySent || staffPromisedEstimate);

    // ── AIX実行済みアクションの再宣言防止フラグ（2026-09-01）──────────────────────
    // 「AIXで実行＋LINE送信まで完了したアクションを、AIが未来形で再宣言する」バグを止めるための判定。
    // 対象は直近 AIX_DONE_WINDOW_MS 以内に押されたAIXのみ。それ以前は募集状況・在庫が変わり得るため
    // 再確認宣言は正当な業務であり、恒久ブロックすると「確認します」が永久に言えなくなる（過剰抑制）。
    const AIX_DONE_WINDOW_MS = 72 * 60 * 60 * 1000; // 72時間（週末を挟む商談の1ターンをカバー）
    const aixDone: AixDoneFlags | null = (() => {
      if (isTemplateOptimize || recentAixRows.length === 0) return null;
      const now = Date.now();
      const fresh = recentAixRows.filter((l) => {
        const t = Date.parse(l.created_at ?? "");
        return Number.isFinite(t) && now - t <= AIX_DONE_WINDOW_MS;
      });
      if (fresh.length === 0) return null;
      // 2026-09-26（穴2）: 連投の途中で、お客様の最後の発言の後に AIX を送っている＝その発言にはもう AIX で答えた。
      //   答え終えた発言を読み直して下の解除条件を立てると「募集中と報告した2分後に募集状況を確認します」が出る（a61cac0b・19ca0a6d 型）
      const answeredByAix = customerAnsweredByAix(isFollowUp, [...recentMessages].reverse().find((m) => m.sender === "customer")?.createdAt ?? null, fresh);
      const rel = !answeredByAix;

      // ── 解除条件（新規依頼は「未実行」として扱い、正当な宣言を潰さない）──────────
      // ① 新しい物件の提示（URL・画像）→ その物件は未確認なので空室確認宣言は正当
      const hasNewPropertyRef = /https?:\/\/|suumo|homes\.co|athome|chintai|goodrooms/i.test(message) || !!screenshotBase64;
      // ② 明示的な再確認依頼（「まだ空いてますか」「確認してもらえますか」）→ 再確認は正当
      const asksRecheck = /(まだ|再度|改めて)[^\n]{0,8}(空い|募集|ある|残って)|空い(て|ており)ます(か|でしょうか)|(確認|問い合わせ)(して|し)[^\n]{0,6}(ください|下さい|もらえ|頂け|いただけ|ほしい|欲しい)/.test(intentMessage);
      // ③ 新規ピックアップ依頼・条件変更 → 新条件での物件送付宣言は正当
      const asksNewPickup =
        AIX_CONDITION_CHANGE_RE.test(intentMessage) ||
        /(他(に|の)|別の|違う|もっと|追加で|再度)[^\n]{0,10}(物件|お部屋|部屋|ピックアップ|探し)/.test(intentMessage) ||
        /(探して|ピックアップして)[^\n]{0,6}(ください|下さい|もらえ|頂け|いただけ|ほしい|欲しい)/.test(intentMessage);
      // ④ 内覧日程の再調整依頼 → 内覧調整宣言は正当
      // 内覧日程再調整 or 顧客が提案済み日時を受諾した場合（例: 「はい大丈夫です！」「その日でお願いします」）
      // 受諾時は viewingInvite=false にしてL944-945の内覧宣言禁止ノートを解除する（返信に日時を含めることが正当になるため）
      const asksNewViewing = /(別の|他の|違う)[^\n]{0,6}(日|日程|候補|時間)|都合が(悪|つかな)/.test(intentMessage) ||
        (!!lastStaffMsgForSearch &&
          /[0-9０-９]{1,2}\s*[\/月]\s*[0-9０-９]{1,2}/.test(lastStaffMsgForSearch) &&
          /大丈夫|はい|OK|お願いします|その日で|で大丈夫|承知|かしこまり/.test(intentMessage));

      const VACANCY_RELEASE = rel && (hasNewPropertyRef || asksRecheck);
      const vacancyCheck = !VACANCY_RELEASE && fresh.some((l) => l.aix_type === "property_check_result");
      const mgmtCheck = !VACANCY_RELEASE && fresh.some((l) => (l.check_pattern ?? "").startsWith("mgmt_"));
      const propertySend =
        !(rel && asksNewPickup) && fresh.some((l) => l.aix_type === "property_send" || l.aix_type === "property_recommendation");
      const viewingInvite = !(rel && asksNewViewing) && fresh.some((l) => l.aix_type === "viewing_invite");
      const meetingPlace = fresh.some((l) => l.aix_type === "meeting_place");

      if (!vacancyCheck && !mgmtCheck && !propertySend && !viewingInvite && !meetingPlace) return null;
      // 2026-10-15 軸の直し④（ゆなまるさん 63fa0c26 10/09）: 直近の物件確認した の結果が全部 募集に出ていない（unavailable-ack.ts・UNAVAILABLE_ACK_AXIS=off で前の形）
      const lastCheck = fresh.find((l) => l.aix_type === "property_check_result");
      const checkAllUnavailable = vacancyCheck && unavailableAckAxisEnabled() && checkResultAllUnavailable(lastCheck as Parameters<typeof checkResultAllUnavailable>[0]);

      const AIX_DONE_LABEL: Record<string, string> = {
        property_check_result: "空室・募集状況の確認",
        property_send: "物件ピックアップ送付",
        property_recommendation: "物件おすすめ送付",
        viewing_invite: "内覧日程の案内",
        meeting_place: "待ち合わせ場所の案内",
      };
      const CHECK_PATTERN_LABEL: Record<string, string> = {
        available: "空室あり",
        unavailable: "募集終了",
        alternative: "代替物件を提案",
        mgmt_availability: "管理会社に空き確認",
        mgmt_move_in: "管理会社に入居時期確認",
        mgmt_initial_cost: "管理会社に初期費用確認",
        mgmt_equipment: "管理会社に設備確認",
        mgmt_parking: "管理会社に駐車場確認",
        mgmt_guarantor: "管理会社に保証人確認",
      };
      // 表示は実際に禁止対象になった種別のみ（禁止していないアクションを並べると
      // 「もう全部やった」という誤読を生み、必要な次の一手まで抑制されるため）
      const shownTypes = new Set<string>();
      if (vacancyCheck || mgmtCheck) shownTypes.add("property_check_result");
      if (propertySend) { shownTypes.add("property_send"); shownTypes.add("property_recommendation"); }
      if (viewingInvite) shownTypes.add("viewing_invite");
      if (meetingPlace) shownTypes.add("meeting_place");
      const labels = fresh
        .filter((l) => l.aix_type && shownTypes.has(l.aix_type))
        .slice(0, 5)
        .map((l) => {
          const base = AIX_DONE_LABEL[l.aix_type ?? ""] ?? l.aix_type ?? "?";
          const hours = Math.max(0, Math.round((now - Date.parse(l.created_at ?? "")) / 3600000));
          const when = hours < 1 ? "1時間以内" : `約${hours}時間前`;
          const result = l.check_pattern ? `・結果:${CHECK_PATTERN_LABEL[l.check_pattern] ?? l.check_pattern}` : "";
          return `${base}（${when}${result}）`;
        });

      return { vacancyCheck, mgmtCheck, propertySend, viewingInvite, meetingPlace, labels, asksNewPickup: rel && asksNewPickup, answeredByAix, checkAllUnavailable };
    })();
    // 2026-09-26（穴2・YUMA の前後比較）: 連投の途中で、お客様の確認の依頼にもう AIX【物件確認した】で答えた。
    //   お客様の発言（「今も空いてますか？」）を読み直す注記（確認対象・管理会社の状況・AIX の橋渡し・往復文脈の「質問に直接回答」）が
    //   「確認出来次第ご連絡」「結果の繰り返し」を書かせていた（前 3/3・後 3/6）。この1つの値を4か所が見る
    const checkAnsweredFollowUp = isFollowUp && !!aixDone?.answeredByAix && !!(aixDone.vacancyCheck || aixDone.mgmtCheck);
    if (aixDone) {
      console.log("[generate-reply] AIX実行済み再宣言ブロック適用:", conversationId, JSON.stringify(aixDone));
    }

    if (!process.env.OPENAI_API_KEY) {
      console.warn("[generate-reply] OPENAI_API_KEY not set — pgvector検索無効・フォールバック使用");
    }

    // ── Step1（analyzeCustomerSituation）完全廃止（2026-08）────────────────────
    // 旧: ここで Sonnet による直列分析（3〜8秒・Step2並列フェッチをブロック）を実行していた。
    // brain(suggested_aix_meta) が Step1 の全消費フィールドの上位互換を持つため、
    // DBフェッチ1回（数十ms・fetchReplyModeGate）に置き換える。これにより
    // reply_modeゲートB・brainGuidanceNote・analysisContext・final-check が
    // 全て同一スナップショットを参照する（旧「Step1とbrainの鮮度差」問題が構造的に消える）。
    // brain直列アーキテクチャ: brainMetaDirect 指定時（bg-async経由）は DB 再フェッチをスキップ。
    // bg-async が直前に brain を直列実行して書いた値なので DB と同値（むしろ順序保証つき）＝常にT1（fresh）。
    // 重複フェッチ解消(2026-08): チェックポイントAのスナップショットがあれば再利用（毎分cron積算のDB往復1回削減）
    let brainGatePre = externalBrainGate ?? gateFromCheckpointA ?? ((conversationId && !isTemplateOptimize)
      ? await fetchReplyModeGate(conversationId)
      : null);
    // 2026-10-15 軸の直し⑤（紗季さん 58ae93f3 10/11 07:45・夜〜朝9時はブレインを回さない時間帯）: ブレインが今のお客様の発言を見ていない番で、
    //   スタッフが下書きを作る（手動の生成）時は、生成の前にブレインを1回走らせてから使う（軸・本質・材料がブレイン無しの決まりだけで決まるのを防ぐ）。
    //   今までは生成の後ろで起動していた（下書きには間に合わない）。待ちは最大25秒（過ぎたら今まで通り古い判断で生成し、後ろの起動に任せる）。
    //   自動の経路（bg-async・cron・enforceReplyModeGate）は自前でブレインを直列に回すので対象外。戻す BRAIN_BEFORE_GENERATE=off
    if (persist && conversationId && !isTemplateOptimize && !externalBrainGate && !enforceReplyModeGate && (process.env.BRAIN_BEFORE_GENERATE ?? "").toLowerCase() !== "off"
      && !(state && DRAFT_SKIP_STATUSES.has(state))
      // 2026-10-28 調べの #5（未来穂）: スタッフが続けて送っている途中（最後の通がこちら・8分以内）は再分析を待たせる（BRAIN_STAFF_BURST_WAIT=on・app/lib/staff-burst.ts）
      && !(brainStaffBurstWaitEnabled() && staffSendingNow(recentMessages, Date.now()))) {
      const lastCustAtPre = [...recentMessages].reverse().find((m) => m.sender === "customer")?.createdAt ?? null;
      const preTier = detectBrainTier(brainGatePre?.meta ?? null, lastCustAtPre);
      const analyzedAtMsPre = brainGatePre?.brainAnalyzedAt ? new Date(brainGatePre.brainAnalyzedAt).getTime() : NaN;
      const hasEarlierStaff = recentMessages.some((m) => m.sender !== "customer");
      if (lastCustAtPre && !preTier.brainFreshForMessage && hasEarlierStaff && (Number.isNaN(analyzedAtMsPre) || Date.now() - analyzedAtMsPre > 60_000)) {
        const t0 = Date.now();
        // 2026-12-10 作業員D（effba46a）: 打ち切りの後も同じブレインの答えを最大10秒待つ（BRAIN_BEFORE_GENERATE_GRACE・既定 off・app/lib/brain-wait-grace.ts）
        const brainRun = runBrainAndNotify(conversationId, undefined, { origin: "staff" }).then(() => true, (e) => { console.warn("[generate-reply] brain-before-generate failed:", conversationId, e instanceof Error ? e.message : e); return false; });
        const brainWait = await raceBrainWithGrace(brainRun, 25_000, brainBeforeGenerateGraceOn() ? 10_000 : 0);
        const ran = brainWait.ran;
        if (ran) brainGatePre = await fetchReplyModeGate(conversationId);
        console.log(JSON.stringify({ tag: "brain:before-generate", conversationId, ran, phase: brainWait.phase, ms: Date.now() - t0, fresh: ran ? detectBrainTier(brainGatePre?.meta ?? null, lastCustAtPre).brainFreshForMessage : false }));
      }
    }
    const brainGateRaw = brainGatePre;
    // 2026-09-26 時刻の線: DeepSeek に送る時は、線より前の発言を見て作ったブレインの判断・会話の方向は渡さない（T3 の扱いになる）
    const brainGate = deepseekCutActive ? cutBrainGate(brainGateRaw, deepseekCutoff) : brainGateRaw;
    const brainMeta = brainGate?.meta ?? null;
    // AIX履歴: Brain(suggested_aix_meta.last_aix_history)から取得（Brain がaix_usage_logs を読んで組み立て済み）
    const lastAixHistoryText: string | null = brainMeta?.last_aix_history ?? null;

    // ── AIX-META 鮮度判定 → brain鮮度ティア判定（T1=fresh / T2=stale / T3=null）─────
    // 戦略フィールド（closing_strategy / reply_direction / key_topics / avoid_topics /
    // urgency_appropriate / recommended_tone / next_steps）は差分分析モードでも維持される設計のため
    // staleでも採用する。鮮度従属フィールド（customer_questions / repeated_concern /
    // current_property / condition_change_type / hesitancy_pattern / future_timeline）は
    // 「最新の顧客メッセージ」に従属するため、brainがそのメッセージを見た後の分析でのみ採用する。
    // ⚠ ここは「鮮度」の軸であって「意味スコープ」の軸ではない。repeated_concern / future_timeline /
    // current_property は fresh でも conversation-scope（BrainConversationScope）であり、
    // 「今回のメッセージが何であるか」の判定には使えない（reply-context.ts の toBrainMessageLocal を参照）。
    // cachedモード返却は analyzed_msg_ts が古いまま保存されるためここで自然に弾かれる（追加ロジック不要）。
    // 判定本体は detectBrainTier（brain-fetch-spec.ts）に一元化（旧inline brainFreshForMessage と同値）。
    const lastCustomerMsgAt = [...recentMessages].reverse().find((m) => m.sender === "customer")?.createdAt ?? null;
    const tierResult = detectBrainTier(brainMeta, lastCustomerMsgAt);
    const { brainFreshForMessage } = tierResult;
    // T3（brainMeta完全null: brain失敗・分析未完了）の可視化（P4警告と同型のログ）。
    // 生成自体は closingNote（ai_summary_json）＋決定論regexフォールバックで続行する。
    // brain-sweep が5分以内に補填するため次回生成はT1に復帰する。
    if (tierResult.tier === "T3" && conversationId && !isTemplateOptimize) {
      console.warn("[generate-reply] T3警告: brainMeta null — closingNote(ai_summary)＋決定論regexフォールバックで生成続行:", conversationId);
      console.log(JSON.stringify({tag:"degradation:T3",stage:"detect",conversationId,reason:tierResult.reason,staleAgeMs:tierResult.staleAgeMs??null}));
    }

    // ── S-3: brainMeta の message-local フィールドを鮮度でゲート（2026-09-08 Fable5）──
    // action / reply_direction / key_topics / engagement_stance は「最新メッセージを見て書かれる値」であり、
    // T2（stale）／cached（enforcement_level=optional）／burst（bg-async 中に2通目到着）では前メッセージ向けの
    // 誤誘導になる（null より悪い）。stale 時は null に落として決定論 TPO ＋ STATE_FALLBACK_DIRECTION に委ねる。
    // followup_revive は「顧客返信への生成」では定義上常に stale（追客は無応答時のアクション）。
    const MESSAGE_LOCAL_ACTIONS = new Set(["viewing_invite", "application_push", "meeting_place", "followup_revive", "acknowledge_check", "estimate_sheet", "property_recommendation", "greeting_viewing", "property_check_result", "cost_explain", "cost_breakdown", "phone_call", "guarantor_info"]);
    const isCachedMeta = brainMeta?.source === "cached" || brainMeta?.enforcement_level === "optional";
    const rawAction: string | null = normalizeAixActionKey(brainMeta?.action ?? null);
    const effectiveAction: string | null = (() => {
      if (!rawAction) return null;
      if (rawAction === "followup_revive") return null;
      if (MESSAGE_LOCAL_ACTIONS.has(rawAction) && (!brainFreshForMessage || isCachedMeta)) return null;
      return rawAction;
    })();
    if (rawAction && !effectiveAction && !isTemplateOptimize) {
      console.log(JSON.stringify({ tag: "brain:stale-action-dropped", rawAction, tier: tierResult.tier, cached: isCachedMeta, conversationId }));
    }

    // ── TPO判定 + effective制御値（brainGuidanceNote IIFE外に切り出し 2026-08-30）─────
    // 旧実装は IIFE ローカルだったため finalCheckCtx から参照できず、ファイナルチェックには
    // TPO上書き前の生 brainMeta が渡っていた（過剰指摘・見逃しの原因）。ここで一度だけ計算し
    // LLM注入（brainGuidanceNote）とファイナルチェック（finalCheckCtx）で同一値を共有する。
    // 顧客が今回のメッセージで具体的なエリア・家賃条件を提示しているか判定
    // true の場合は isNegativeContext 等の TPO 誤発動から保護し、条件受け取り返信を強制する
    // ── TPO共通ヘルパ（2026-09-08 誤発動対策 / 監査パッチ）──
    // 話題系（内覧・申込・見積等）: 全TPOで必ず除外。「申し込み」「見たい/行きたい」も依頼として扱う
    const TPO_HARD_REQUEST_RE = /希望|教えて|内覧|内見|見学|申(?:し)?込|書類|初期費用|見積|交渉|送って|(?:見|行き|借り|住み|知り|聞き|決め|伺い)たい/;
    // 文型系（?・ください・いただけ等）。「？」無しの疑問形（〜ますか/ですか/でしょうか）も拾う
    const TPO_SOFT_REQUEST_RE = /[?？]|したい|(?:ます|です|でしょう|ますでしょう)か[ねぇ]?(?:[。！!、\s]|$)|できます|可能です|ください(?!ませ)|もらえ|いただけ|頂け|お願いでき/;
    const TPO_REQUEST_RE = new RegExp(`${TPO_HARD_REQUEST_RE.source}|${TPO_SOFT_REQUEST_RE.source}`);
    // 「時間が欲しい・考えさせて欲しい」型は依頼形でも判断保留（isThinkingMsg で SOFT 除外を免除）
    const TPO_THINK_TIME_REQUEST_RE = /(?:検討|考え|相談)(?:させて(?:ください|下さい|頂|いただ|もらえ)|したい)|(?:お?時間|少し|もう少し|しばらく)(?:を|だけ)?(?:ください|下さい|頂け|いただけ|頂きたい|いただきたい|欲しい|ほしい)|考える時間/;
    // 複数通結合時は各通を個別判定（末尾優先バイアス対策の横展開）
    // 2026-09-09 Fable5: 旧 split("\n") は1通内の改行で分割し、みくの isThinkingMsg を2行目で殺していた → 通単位（MSG_SEP / body.customerMessages）
    const customerMsgUnits = splitMessageUnits(message, customerMessagesBody);
    const tpoMsgParts = customerMsgUnits;
    const everyPart = (pred: (s: string) => boolean) => tpoMsgParts.length > 0 && tpoMsgParts.every(pred);
    // 待ち系（一時保留/検討中）用: 1通以上が該当 かつ 残りは全て中立（感謝・了承のみ）で成立（TPO_NEUTRAL_ACK_RE はモジュールスコープ）
    //   中立判定は装飾（🙇🏻‍♀️ 等）除去後に当てる（FN 対策）
    const anyPartRestNeutral = (pred: (s: string) => boolean) =>
      tpoMsgParts.length > 0 && tpoMsgParts.some(pred) && tpoMsgParts.every((p) => pred(p) || TPO_NEUTRAL_ACK_RE.test(stripDecoration(p).trim()));
    // 直近スタッフ1通（recentMessages は oldest-first → reverse().find で最新）
    const tpoLatestStaff = [...recentMessages].reverse().find((m) => m.sender === "staff") ?? null;
    const tpoLatestStaffText = tpoLatestStaff?.text ?? "";

    // ── 2026-09-19 竹内（ゆうこ事例）: 物件名の取り違え防止の材料（生成の指示・出口の決定論が同じ物を見る）──
    //   こちらが複数のお部屋を送っていて、お客様がまだどれとも言っていない時に物件名を1つ書くと、内覧するお部屋を取り違える
    const propertyNameCandidates = collectPropertyNames(recentMessages.map((m) => m.text ?? ""));
    const viewingAlreadyFixed = hasFixedViewing(recentMessages.filter((m) => m.sender === "staff").map((m) => m.text ?? ""));
    /** 候補が2件以上あって、お客様がどれとも言っていない（＝物件名を1つに絞って書かない場面） */
    const propertyChoiceAmbiguous =
      propertyNameCandidates.length >= 2 && !/[0-9０-９]{2,4}[ 　]*号室|https?:\/\/|\[画像\]/.test(message) && !viewingAlreadyFixed;

    // ── 2026-09-09 Fable5 往復文脈: 直前スタッフ発話の分類 → 顧客メッセージの実質判定（1回だけ計算し四者が参照）──
    //   lastStaffTurn: aix_usage_logs（直前スタッフ発言 ±3分）> 本文 regex > brain last_aix_history
    //   substance   : 定型（感謝・了承・締め）と待ち句を剥がした残余に懸念・質問・依頼・条件・予定・決定・断り・情報を当てる。fresh brain は補助証拠
    // ── 2026-09-09 Fable5 G1 行動台帳: 我々が【何をしたか＝done】【何をすると言ったか＝promised】を一次証拠から1回構築。
    //    生成（ledgerNote / staffContextNote 注記 / 往復文脈 / hedge.searched / sentPropertiesCount / aixDone）・検査（finalCheckCtx 3か所）・
    //    tpo_debug → reply_context_snapshot が同一オブジェクトを参照する（四者同名）。shadow モードは計算＋差分ログのみ
    const ledger: ActionLedger = buildActionLedger({
      recentAixRows,
      messages: recentMessages.map((m) => ({ sender: m.sender, text: m.text ?? "", createdAt: m.createdAt, isAix: m.isAix, lineMessageId: null })),
      lineTasks: ledgerTasks,
      lastAixHistory: lastAixHistoryText,
      lastCustomerAt: lastCustomerMsgAt,
      recordedFacts,
    });
    console.info("[ledger]", JSON.stringify({ recorded: recordedFacts.length, summary: ledger.summary, facts: { sent: ledger.facts.propertiesSentCount, est: ledger.facts.estimateSent, promised: ledger.facts.pickupPromisedUnfulfilled, redo: ledger.facts.redoAllowed, sinceCust: ledger.facts.propertiesSentSinceCustomerLatest, last: ledger.facts.lastStaffEntry?.kind ?? null }, mode: ACTION_LEDGER_MODE }));
    const ledgerActive = ACTION_LEDGER_MODE !== "shadow" && !isTemplateOptimize;
    const ledgerForCtx: ActionLedger | null = ledgerActive ? ledger : null;
    // ── 2026-09-26 竹内「ここの部分改善する根本的に」（穴3: お客様の返事をこちらの提案への答えとして読めない）──
    //   内覧の状態（決まっている＝待ち合わせを案内済み／こちらの提案した日時をお客様が受諾）を1か所で決め、
    //   シンプル締め・内覧の注記・AIX の方向（待ち合わせ／内覧日調整）の WE DO・出口の待ち合わせの復唱の免除が同じ値を見る
    const viewingThreadForReply = isTemplateOptimize ? null
      : resolveViewingThread(recentMessages.map((m) => ({ sender: m.sender, text: m.text ?? "", rawCreatedAt: m.createdAt ?? null })), { nowMs: Date.now() });
    // 2026-09-26 反証レビュー: ブレインが AIX【内覧日調整】（新しい日程を出す）を選んだ時は、本文でも「決まっている」にしない
    //   （AIX の要否・種類はブレインだけが決める。本文が「決まっている・ご都合よろしいお日にちは書かない」と言い、AIX が新しい日程を出すと食い違う）
    const viewingScheduledRaw: ViewingScheduled = isTemplateOptimize
      ? { scheduled: false, source: null, label: null }
      : resolveViewingScheduled({ appointment: ledger.facts.viewingAppointment, viewingDone: ledger.facts.viewingDone, thread: viewingThreadForReply, customerText: intentMessage });
    const viewingScheduled: ViewingScheduled = viewingScheduledRaw.scheduled && effectiveAction === "viewing_invite"
      ? { scheduled: false, source: null, label: null }
      : viewingScheduledRaw;
    // 2026-12-13 作業員W1（VIEWING_ACK_DATE_CLOSE・既定 off・竹内さんの決め b9c483c5・②c）: 決まった内覧がこれからの了承だけの番の日付つきの締め。
    //   本質の返事の要らない番の形（turn-contract の closeOnlyShape）と場面の札（感謝返しより先）に同じ値を渡す。過ぎた後・日付が読めない・待ち合わせ前は null＝今の締め
    const viewingAckDateClose: string | null = isTemplateOptimize || !viewingAckDateCloseOn() ? null
      : viewingAckDateCloseOf({ appointment: ledger.facts.viewingAppointment, scheduled: viewingScheduled, customerText: intentMessage, ...(viewingCloseExpireOn() ? { expireAtMs: Date.now() } : {}) });
    // 2026-12-15 作業員W1（VIEWING_CLOSE_EXPIRE・既定 off）: 締めがいつまで正しいかを ai_draft_check.viewing_close に持たせる（過ぎた下書きは generate-pending-drafts が消して作り直す・本文は書き換えない）
    const viewingCloseMark = viewingAckDateClose && viewingCloseExpireOn() ? viewingCloseMarkOf(viewingAckDateClose, ledger.facts.viewingAppointment, Date.now()) : null;
    // 出口（validate-reply の待ち合わせの置換の免除）は決まっている時刻だけ（label）。提案文の全候補の時刻は入れない
    //   （2026-09-26 反証レビュー: 旧は viewing-thread の提案文の時刻も足していて、台帳の待ち合わせと別の古い提案の時刻でも置換を外していた）
    //   2026-09-26 YUMA の前後比較（S5）: 待ち合わせをまだ案内していない「お客様が提案日時を受けた」（customer_accepted）で免除すると、
    //   「9/28(月)16:00に〇〇の現地エントランスにてお待ち合わせできますでしょうか」（待ち合わせの新しい提案＝AIX【待ち合わせ】専用）が素通りした（後 3回中1回）。
    //   免除は待ち合わせを案内済み（meeting_place / staff_meeting_text）の時だけ＝既に伝えた事の復唱だけ
    const scheduledViewingHours = viewingScheduled.scheduled && viewingScheduled.source !== "customer_accepted" ? viewingHoursOf(viewingScheduled.label) : [];
    if (viewingScheduledRaw.scheduled) console.info("[viewing-scheduled]", JSON.stringify({ conversationId, source: viewingScheduledRaw.source, label: viewingScheduledRaw.label, brainViewingInvite: !viewingScheduled.scheduled }));
    /** 決まった内覧がある時の AIX【待ち合わせ】の方向。旧 WE DO「内覧の詳細についてはご連絡させて頂きます」は決まった内覧を未定に戻す */
    const aixReplyDirectionFor = (a: string) => a === "meeting_place" && viewingScheduled.scheduled
      ? {
          direction: `内覧は決まっている${viewingScheduled.label ? `（${viewingScheduled.label}）` : ""}。決まっている日時をそのまま言って受ける（住所・集合場所は AIX 待ち合わせで送る）`,
          weDo: viewingAckLine(ledger.facts.viewingAppointment),
          forbid: "「ご都合よろしいお日にちに」「内覧の詳細については（改めて）ご連絡」・新しい日程の打診・住所の創作",
        }
      // 2026-10-15 軸の直し④: 物件確認した の結果が全部 募集に出ていない時は、次の一手の見本（お気に召されましたら…ご案内）を渡さない
      : a === "property_check_result" && aixDone?.checkAllUnavailable
        ? (({ direction, weDo, forbid }) => ({ direction, weDo, forbid }))(unavailableAckClose())
      : AIX_ACTION_REPLY_DIRECTION[a];

    // ── 2026-09-16 竹内（𝒮 さん事例）「根本的な部分を、住所わかっている」────────────────────
    //   決まっている内覧の住所は viewing_history に構造化されて入っている（AIX【待ち合わせ】の送信時に記録）。
    //   これまで返信生成は viewing 系テーブルを1つも読んでおらず（台帳の ViewingAppointment は日付・時刻だけ）、
    //   住所を聞かれても答えられず「明日また詳細ご案内させて頂きます」と先送りしていた。
    //   お客様が場所・行き方を聞いた時だけ材料として渡す（それ以外の場面で住所を書かせない）。
    //   カレンダーの notes にはキーボックスの番号など社内情報が入るので、住所の列だけを使う
    let viewingAccessNote = "";
    if (conversationId && !isTemplateOptimize && ledger.facts.viewingAppointment) {
      if (isViewingAccessQuestion(intentMessage, true)) {
        const { data: vhRow } = await supabase
          .from("viewing_history")
          .select("property_name, property_address, scheduled_date, scheduled_time")
          .eq("conversation_id", conversationId)
          .eq("status", "scheduled")
          .order("scheduled_date", { ascending: true })
          .limit(1)
          .maybeSingle();
        const vh = vhRow as { property_name?: string | null; property_address?: string | null; scheduled_date?: string | null; scheduled_time?: string | null } | null;
        if (vh?.property_address) {
          const md = vh.scheduled_date ? `${Number(vh.scheduled_date.slice(5, 7))}/${Number(vh.scheduled_date.slice(8, 10))}` : null;
          viewingAccessNote = buildViewingAccessNote({
            propertyName: vh.property_name, address: vh.property_address, dateMD: md, time: vh.scheduled_time ?? null,
          });
          console.info("[viewing-access]", JSON.stringify({ conversationId, hasAddress: true }));
        }
      }
    }
    // Phase2（enforce）: aixDone.propertySend を台帳 recentDone.propertySend（aix_log > line_task > 本文・72h）に統一（解除条件 asksNewPickup は従来通り）
    if (aixDone && ACTION_LEDGER_MODE === "enforce") aixDone.propertySend = !aixDone.asksNewPickup && ledger.facts.recentDone.propertySend;

    const lastStaffTurn = classifyLastStaffTurn(lastStaffMsgForSearch || tpoLatestStaffText, {
      recentAixRows,
      lastStaffAt: tpoLatestStaff?.createdAt ?? null,
      lastAixHistory: lastAixHistoryText,
      ledger: ledgerForCtx,
    });
    const substanceBase = analyzeSubstance(message ?? "", customerMsgUnits, { staffAskedQuestion: lastStaffTurn.kind === "question_to_customer" });
    // 2026-09-10 Fable5 みく事例: brain フィールドを「意味のスコープ」で二分する。
    //   message-local（このメッセージについての判定）だけが分類器に入れる。conversation-scope（会話全体の方針）は
    //   fresh であってもメッセージ単位の証拠にしない。変換はこの2関数だけが入口（フィールドを手詰めしない）
    const brainLocal = toBrainMessageLocal(brainMeta as Record<string, unknown> | null);
    // 2026-09-10 Fable5 Sさん事例（原因D）: brainStrategy（conversation-scope＝返信方針と禁止事項）は
    //   suggested_aix_meta が無い時に last_brain_meta で補填してよい。reply_direction / engagement_stance /
    //   avoid_topics / checkpoint_stage / closing_strategy は「会話全体の方針」であり1メッセージ古くても壊れない。
    //   ⚠ brainLocal（message-local）は**絶対に last_brain_meta から作らない**。customer_questions /
    //     customer_concern / condition_change_type / hesitancy_pattern は「そのメッセージについての判定」で、
    //     別メッセージの判定を流用すると誤爆する（isPureBoilerplate ガードの前提が壊れる）。
    const brainStrategyPrimary = toBrainConversationScope(brainMeta as Record<string, unknown> | null);
    const brainStrategyFallback = brainStrategyPrimary ? null : toBrainConversationScope(brainGate?.lastMeta ?? null);
    const brainStrategy: BrainConversationScope | null = brainStrategyPrimary ?? brainStrategyFallback;
    const brainStrategySource: "suggested_aix_meta" | "last_brain_meta" | "none" =
      brainStrategyPrimary ? "suggested_aix_meta" : brainStrategyFallback ? "last_brain_meta" : "none";
    if (brainStrategySource === "last_brain_meta") {
      console.info("[brain-strategy] T3 fallback: last_brain_meta を conversation-scope 方針として採用", conversationId);
    }
    const brainLocalFresh = brainFreshForMessage && !isCachedMeta;
    // 2026-09-26 段3: ブレインの「並行で探す」（parallel-search.ts）。今回の発言を見た判断で、待ちの局面でない時だけ効かせる。
    //   生成の材料（buildParallelSearchReplyNote）と最終チェックの免除（runProposalChecks）が同じ値を見る
    const parallelSearchReplyOn = !!(brainLocalFresh && brainMeta?.parallel_search?.on && brainMeta?.engagement_stance !== "wait");
    if (brainMeta?.parallel_search) console.info(JSON.stringify({ tag: "reply:parallel-search", conversationId, brainOn: !!brainMeta.parallel_search.on, applied: parallelSearchReplyOn, fresh: brainLocalFresh, stance: brainMeta?.engagement_stance ?? null, scene: brainMeta.parallel_search.scene ?? null }));
    const substance: SubstanceVerdict = mergeBrainEvidence(substanceBase, brainLocal, brainLocalFresh);
    console.info("[reply-context]", JSON.stringify({ has: substance.has, kinds: substance.kinds, concerns: substance.concerns.map((c) => c.key), isAckOnly: substance.isAckOnly, staff: lastStaffTurn.kind, staffSource: lastStaffTurn.source, units: customerMsgUnits.length }));

    // G10（2026-09-08 Fable5）: 退去・引越し語の主語（現住居＝入居時期情報／提案物件／部屋探し終了）。
    //   negativeDetail（withdrawal 二重ガード）・isGratitudeReplyTPO・方向性・final-check（FAREWELL_ON_MOVEOUT_INFO）で共有
    const moveOutSubject: MoveOutSubject = classifyMoveOutSubject(intentMessage);
    // G26（2026-09-08 Fable5）: 確認約束 verdict（生成 managementNote/confirmationGateNote・bridge・final-check V5/V6 の三層で同一オブジェクト）。
    //   effectiveAction は鮮度ゲート済み。AIX タイミング判定は後段 applyAixTiming で合成（confirmCtxFinal）
    // 2026-09-22 竹内（𝓡さん事例）: お客様が送ってきた物件がこちらの送った物件か（記録で照合）。
    //   確認対象（confirmCtx）・見積（estimateVerdict）・AIX の場面（replyAixInput）・手本の前提（fetchExamples）・生成の材料（ownProperty）が同じ結果を見る
    const ownProperty = !isTemplateOptimize
      ? await resolveOwnPropertyForTurn(conversationId, recentMessages.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.createdAt })))
      : null;
    const ownPropertyReturnedAll = ownProperty?.all ?? false;
    // 2026-09-29 竹内（林田さん「ガスコンロはついてないのですか？」「設備ついていれば設備や間取りにもある」）:
    //   お客様が送った物件の設備を聞いた時だけ、対象の物件（決定論）と資料の設備欄から読んだ事実を材料に渡す（質問でなければ何もしない・枠 12秒）。
    //   答えてよいのは設備欄に有ると書いてある物だけ・コンロは言い切らない・無い／分からないは断言しない（equipment-question.ts）
    const equipmentAnswer = !isTemplateOptimize
      ? await loadEquipmentAnswerWithin(12_000, { conversationId, customerText: message ?? "" })
      : null;
    if (equipmentAnswer) console.info("[equipment-answer]", JSON.stringify({ conversationId, topics: equipmentAnswer.question.topics, mode: equipmentAnswer.plan.mode, sources: equipmentAnswer.sources }));
    // 2026-09-30 竹内（みこと「審査通るまでどのくらいの期間見といたらいいですか？」）「申込から審査、入居までの期間と流れを説明する部分、返信すれば大丈夫」
    //   「物件が退去予定か即入居可能かで入居日が変わる（物件資料から）。資料に記載があればそこで答えて大丈夫」:
    //   手続きの質問の時だけ、流れの事実と主のお部屋の資料の入居時期（保存済みの行）を材料に渡す（質問でなければ何もしない・枠 8秒・申込以降は渡さない）
    const procedureAnswer = !isTemplateOptimize && !postApplyConversation && !!conversationId
      ? await loadProcedureAnswerWithin(8_000, { conversationId, customerText: message ?? "" })
      : null;
    if (procedureAnswer) console.info("[procedure-answer]", JSON.stringify({ conversationId, kinds: procedureAnswer.plan.question.kinds, mode: procedureAnswer.plan.mode, target: procedureAnswer.plan.target?.name ?? null, moveIn: procedureAnswer.plan.moveIn?.why ?? null, source: procedureAnswer.source }));
    // 2026-10-08 8巡目 竹内「資料に書いてある事は返信の本文で答えて良い」: 契約条件（礼金・敷金・フリーレント・保証会社・保証人・入居時期/退去予定・駐車場・管理会社）の
    //   質問の時だけ、対象の物件の資料の該当の所を材料に渡す（質問でなければ DB も引かない・枠 8秒・申込以降は渡さない・CONTRACT_TERMS_ANSWER=off で止まる）
    const requestListNote = !isTemplateOptimize && !postApplyConversation && requestLedgerEnabled()
      ? buildRequestLedgerNote([], splitRequests(customerMsgUnits, new Date().toISOString()))
      : "";
    // 2026-10-08 竹内さん「人間でいうメモ」: お客様のメモ（場面で要る種類・もう伝えた事の種類・気持ちの流れ）。DeepSeek に渡してよい線より後の行だけ（customer-memo-server・CUSTOMER_MEMO=off・枠 5秒）
    const customerMemoNote = !isTemplateOptimize && !postApplyConversation && !!conversationId
      ? await Promise.race([
          import("@/app/lib/customer-memo-server").then((m) => m.customerMemoReplyNoteFor(conversationId!, { scene: resolveReplyScene({ customerText: message ?? "" }).scene })).catch(() => ""),
          new Promise<string>((r) => setTimeout(() => r(""), 5_000)),
        ])
      : "";
    // 2026-11-13 作業員1: 書き手に届いた印（欄の名前 customer_memo・conductor-field-links と同じ）。ブレインの側は brain:customer-memo
    if (conversationId && !isTemplateOptimize) console.log(JSON.stringify({ tag: "writer:customer-memo", field: "customer_memo", conversationId, chars: customerMemoNote.length, postApply: postApplyConversation }));
    const contractTerms = !isTemplateOptimize && !postApplyConversation && !!conversationId
      ? await loadContractTermsAnswerWithin(8_000, { conversationId, customerText: message ?? "", excludeTopics: procedureAnswer?.plan.moveIn ? ["move_in"] : [] })
      : null;
    if (contractTerms) noteWriterPartMarks({ contractTerms }); // 2026-12-12 作業員R1（#884・記録だけ）
    if (contractTerms) console.info("[contract-terms]", JSON.stringify({ conversationId, target: contractTerms.target.name, routes: contractTerms.routes.map((r) => ({ topic: r.topic, route: r.route, why: r.why })), source: contractTerms.source }));
    // 2026-12-06 作業員A（#882 の棚卸し・WRITER_PRORATED_RENT 段階で読む・既定 off）: 日割の1行（ブレインの材料と同じ計算）を書き手の注記と資料の値の裏付けにも
    const proratedForWriter = !isTemplateOptimize && !postApplyConversation && !!conversationId
      ? await import("@/app/lib/prorated-rent-server").then((m) => m.loadProratedRentForWriter({ conversationId: conversationId!, customerText: message ?? "", recent: recentMessages })).catch(() => null)
      : null;
    if (proratedForWriter) noteWriterMark("writer_prorated_rent");
    // 2026-10-14 区切り3（竹内さん「物件資料に書いてある事を聞かれたら、資料を物件検索ブレインで解析して答える」）:
    //   間取り・水回りの配置・広さ・階・向き・収納・キッチンの質問（網）の時だけ、対象の物件の読み取り（送った資料の書き写し・売上サポの読み・その場の間取り図の読み）を材料に。
    //   答えるか確認の約束にするかはブレイン（本質）が決める。ブレインの側で読んだ物は保存してあるのでここは引くだけ（無ければ同じ読みを1回）。MATERIAL_ANSWER=off で止まる
    const materialAnswer = !isTemplateOptimize && !postApplyConversation && !!conversationId
      ? await import("@/app/lib/material-answer-server").then((m) => m.loadMaterialAnswerWithin(10_000, { conversationId: conversationId!, customerText: message ?? "", target: brainFreshForMessage && brainMeta?.current_property ? { name: brainMeta.current_property, roomNo: null } : null })).catch(() => null)
      : null;
    if (materialAnswer) console.info("[material-answer]", JSON.stringify({ conversationId, topics: materialAnswer.question.topics, log: materialAnswer.log }));
    // 資料に書いてある値（退去予定・入居時期の言い切りの免除に使う・validate-reply.materialGroundsAssertion）
    const contractMaterialFacts = [
      ...(contractTerms?.routes ?? []).filter((r) => r.route === "material").flatMap((r) => r.facts),
      ...(proratedForWriter ? [proratedForWriter.line] : []), // 2026-12-06 WRITER_PRORATED_RENT
      ...(procedureAnswer?.plan.moveIn?.route === "material" ? procedureAnswer.plan.moveIn.lines : []),
      // 2026-10-14 区切り3: 物件資料の読み取り（間取り・水回り等）
      ...(materialAnswer?.properties ?? []).flatMap((p) => [...p.planLines, ...p.textLines]),
      // ブレインが退去予定日から内覧できる日を決めた時（rule:viewing_vacating_date_known）の文（ブレインの決定論が作った文・YUMA で判定役が AIX_BOUNDARY_MOVEIN として日付を消した）
      ...(/「([0-9０-９]{1,2}月[^」]{0,8}退去予定のため、[^」]{1,12}以降にご内覧可能です！！)」/.exec(String(brainMeta?.reply_direction ?? ""))?.slice(1, 2) ?? []),
      // 2026-10-08 お金の時期の B（ブレインが申込へを外した番）: 判定役が「申込したいのに時期を伝えて待つ」を STATE_REGRESSION で書き換えた（YUMA）→ 決まりと文を渡す
      ...(((brainMeta as { payment_timing?: { decision?: string; core?: string } | null } | null)?.payment_timing?.decision === "B")
        ? ["（会社の決まり）初期費用のお振込の期日はご入居の10日前・お部屋を抑えられるのはお申込みから1ヶ月。お客様のお金の用意できる時期が先なので、今はお申込みに進めず、お申込みの時期を伝えて連絡の日を約束する番（後退ではない）",
          ...String((brainMeta as { payment_timing?: { core?: string } }).payment_timing?.core ?? "").split("\n").filter(Boolean)]
        : []),
    ].join("\n") || undefined;
    // 8巡目（10/08 竹内「フリーレントはスタッフが入れていた物件だけ」）: この会話でスタッフが送った文のフリーレント（最終チェックの FREE_RENT_UNGROUNDED に渡す・読めなければ見ない）
    const staffFreeRentFacts = !isTemplateOptimize && conversationId ? await loadStaffFreeRentFacts(conversationId).catch(() => null) : null;
    // 礼金・敷金・フリーレントだけを聞いて全部資料にある番（初期費用の中身・総額は聞いていない）は S9 でも本文で資料のとおりに答える（brain-core の contract_terms_in_material と同じ線）
    const contractCostAnswer = !!contractTerms?.allInMaterial && contractTerms.topics.every((t) => t === "key_money" || t === "deposit" || t === "free_rent")
      && !/初期費用|内訳|総額|合計|全部で|トータル/.test(message ?? "");
    const confirmCtxWord: ConfirmationContextVerdict = resolveConfirmationContext({
      customerMessage: message ?? "",
      lastStaffMessage: lastStaffMsgForSearch,
      brainAction: effectiveAction,
      activeTaskTypes,
      // 2026-09-11 §5.2: 会話に実在する物件名（照合専用。生成の文面には出さない＝竹内方針2）
      conversationObjects: { propertyNames: ledger.facts.propertiesSentNames },
      ownPropertyReturnedAll,
    });
    // ── 2026-10-08 この番の本質（turn-contract.ts・竹内さん「ブレインが本質判断も一任できているか」Q1「本質を勝たせる・安全の線は上」）──
    //   ブレインの turn_contract（依頼ごとの答え方）＋決定論の依頼の一覧（request-ledger）＋もう言った事（reply-style-r11.repeatCandidates＝直前2通）＋決まった事（行動台帳の内覧）。
    //   返信の中身の最上位にし、確認の約束の関門・場面の型・最終チェックの書き直しはこれに従う。戻す TURN_CONTRACT=off（テストの会話だけ testFlags.turn_contract）
    // 2026-10-08 竹内さん Q11・Q-C: 会社の事実はブランド（conversations.account）で分ける
    const convAccount: string | null = !conversationId ? null : await (async () => {
      try { const { data } = await supabase.from("conversations").select("account").eq("id", conversationId).maybeSingle(); return ((data as { account?: string | null } | null)?.account ?? null); }
      catch { return null; }
    })();
    const lastTwoStaffForContract = recentMessages.filter((m) => m.sender === "staff" && !!(m.text ?? "").trim() && !/^\s*\[(?:画像|動画|スタンプ|ファイル)\]\s*$/.test(m.text ?? "")).slice(-2).map((m) => m.text ?? "");
    const turnContract: TurnContract | null = (() => {
      if (isTemplateOptimize || postApplyConversation || !turnContractEnabled(process.env, testFlags.turn_contract ?? null)) return null;
      try {
        const brainFreshTc = brainFreshForMessage && !isCachedMeta;
        const va = ledger.facts.viewingAppointment;
        const settled: string[] = [];
        if (va && (va.dateMD || va.time)) settled.push(`内覧の日時 ${[va.dateMD, va.time].filter(Boolean).join(" ")}${va.place ? `（${va.place.slice(0, 20)}）` : ""}`);
        const ds = String((brainMeta as { decision_source?: string | null } | null)?.decision_source ?? "");
        const sceneWord = resolveReplyScene({ customerText: message ?? "" }).scene;
        // 2026-10-09 調査の担当（古い判断 T3 10%）: 画面の表示・webhook が suggested_aix_meta を消した後でも、控え（last_brain_meta）が今のお客様の発言を見た判断なら本質に使う
        const lastMetaTc = (brainGate?.lastMeta ?? null) as { turn_contract?: BrainTurnContractRaw; analyzed_msg_ts?: string | null } | null;
        const lastMetaFresh = !brainFreshTc && !!lastMetaTc?.turn_contract && !!lastCustomerMsgAt && !!lastMetaTc?.analyzed_msg_ts
          && Date.parse(String(lastMetaTc.analyzed_msg_ts)) >= Date.parse(lastCustomerMsgAt) - 1000 && (process.env.TURN_CONTRACT_LASTMETA ?? "").toLowerCase() !== "off";
        if (lastMetaFresh) console.log(JSON.stringify({ tag: "turn-contract:from-last-meta", conversationId }));
        const tcBuilt = buildTurnContract({
          brain: lastMetaFresh ? lastMetaTc!.turn_contract! : ((brainMeta as { turn_contract?: BrainTurnContractRaw } | null)?.turn_contract ?? null),
          brainFresh: brainFreshTc || lastMetaFresh,
          ledgerItems: requestLedgerEnabled() ? splitRequests(customerMsgUnits, new Date().toISOString()) : [],
          alreadySaid: repeatCandidates(lastTwoStaffForContract),
          settled,
          facts: {
            exhausted: brainFreshTc && /search_exhausted/.test(ds),
            returning: !isFirstEverReplyFromMsgs,
            sentMedia: /\[(?:画像|ファイル)\]|https?:\/\//.test(message ?? ""),
            closeOnlyByForm: sceneWord === "ack" || sceneWord === "considering",
            nightOutsideHours: getJSTHour() >= 18,
          },
        });
        // 2026-10-23 優先順位の段（BRAIN_PRIORITY_STEP=on・ブレインの本質の番だけ）: ブレインが決めた順（聞かれた事・伝える事・扱い）を本質の帯に並べ、書く役はこの順に書く
        if (tcBuilt && tcBuilt.source === "brain" && priorityStepOn()) {
          const pr = normalizePriorities(((lastMetaFresh ? brainGate?.lastMeta : brainMeta) as { priorities?: unknown } | null)?.priorities);
          if (pr.length) tcBuilt.priorities = pr;
          // 2026-10-28 1通の計画（BRAIN_MESSAGE_PLAN=on）: ブレインの計画を本質の帯へ（無い番は今のまま）
          if (pr.length && messagePlanOn()) {
            const mp = alignPlanWithPriorities(normalizeMessagePlan(((lastMetaFresh ? brainGate?.lastMeta : brainMeta) as { message_plan?: unknown } | null)?.message_plan), pr);
            if (mp) tcBuilt.messagePlan = mp;
          }
        }
        if (viewingAckDateClose) tcBuilt.viewingClose = viewingAckDateClose; // 2026-12-13 作業員W1（VIEWING_ACK_DATE_CLOSE）
        return tcBuilt;
      } catch (e) { console.warn("[turn-contract] skipped:", e instanceof Error ? e.message : String(e)); return null; }
    })();
    const confirmCtx: ConfirmationContextVerdict = applyContractToConfirm(confirmCtxWord, turnContract);
    // 2026-10-15 作る人（zenryoku-ack-1015）: ブレインが了承の返事の形（ack_form）を決めた了承だけの番は、場面の型・往復文脈・姿勢の締め・必ず含める内容・WE DO の
    //   出口をその1つの値にそろえる（repeat-brain-align.ackFormShapeLine・戻す ACK_FORM_FOLLOW=off）
    const ackFollowForm = turnContract?.source === "brain" && turnContract.ackForm && ackFormFollowEnabled() && !isFollowUp && isAckOnlyTurn(customerMsgUnits) ? turnContract.ackForm : null;
    const ackShape = ackFollowForm ? ackFormShapeLine(ackFollowForm, turnContract?.openSearch ?? null) : null;
    // 10/15 review: 本質の側（答えの要点・最終チェック）も了承だけの番に限る（ack_form は質問・急ぎの番にも出うる＝中身の答えを外さない）
    if (turnContract && ackFollowForm) turnContract.ackFollow = true;
    if (ackFollowForm) console.info("[ack-form-follow]", JSON.stringify({ conversationId, ackForm: ackFollowForm }));
    if (turnContract) console.info("[turn-contract]", JSON.stringify({ source: turnContract.source, asks: turnContract.asks.map((a) => a.route), close: turnContract.closeOnly, said: turnContract.alreadySaid.length, settled: turnContract.settled.length, confirm: `${confirmCtxWord.allowed}->${confirmCtx.allowed}` }));
    console.info("[confirmCtx]", JSON.stringify({ allowed: confirmCtx.allowed, source: confirmCtx.source, object: confirmCtx.object, moveOutSubject }));
    // 2026-11-03 作業員6 文の指示役（構成のブレイン・BRAIN_COMPOSE_BLUEPRINT=on・既定 off）: 統括の決定（priorities・plan）を受けて、
    //   趣旨・主語・メインの1文・添え・締めを決め、文の設計図を書き手に渡す（app/lib/compose-blueprint.ts）。失敗しても返信は止めない
    const composeRun = composeBlueprintOn() && turnContract && !isFollowUp && !isTemplateOptimize && !postApplyConversation
      ? await import("@/app/lib/compose-blueprint-server").then(async (m) => m.runComposeBlueprint({
          conversationId: conversationId ?? null, customerText: customerMsgUnits.join("\n") || (message ?? ""),
          scene: resolveReplyScene({ customerText: message ?? "" }).scene,
          requirements: m.requirementsFromContract({ priorities: turnContract.priorities ?? null, plan: turnContract.messagePlan ?? null }),
          planMessages: turnContract.messagePlan?.messages.length,
          // 2026-11-03 作業員6: 統括の受け渡しの1ブロック（作業員2の conductor-handoff・CONDUCTOR_HANDOFF=on の時だけ）を構成のブレインにも同じ形で渡す
          situation: [
            String((brainMeta as { reply_direction?: string | null } | null)?.reply_direction ?? ""),
            await import("@/app/lib/conductor-handoff").then((h) => (h.conductorHandoffOn() && brainMeta ? h.handoffNote(h.buildHandoff({ to: "compose", meta: metaWithTurnAimsAfter(brainMeta as unknown as Record<string, unknown>, customerMsgUnits.join("\n") || (message ?? "")) })) : "")).catch(() => ""),
          ].filter(Boolean).join("\n\n") || null,
          // 2026-11-12 作業員10（受け渡しの漏れ・COMPOSE_SENTENCE_PLAN=on の時だけ）: 構成のブレインに受け口はあるが渡していなかった気持ちと訴求の判断を渡す
          ...(composeSentencePlanOn() && brainMeta ? (() => { const c = readComposeContext(brainMeta); return { emotion: [c.three?.worry, c.latent4 ? [c.latent4.feeling, c.latent4.want].filter(Boolean).join("・") : null, c.mood ? c.mood.base : null, c.concern].filter(Boolean).join("／").slice(0, 200) || null, appeal: c.appealTiming }; })() : {}),
        })).catch((e) => { console.warn(JSON.stringify({ tag: "compose:failed", error: e instanceof Error ? e.message : String(e) })); return null; })
      : null;
    /** 書き直し1回の記録（COMPOSE_REWRITE・digest の compose_rewrite へ） */
    let composeRewriteLog: { reasons: string[]; after: string[] | null; used: boolean } | null = null;
    if (composeRun) noteWriterPartMarks({ composeBlueprint: composeRun }); // 2026-12-12 作業員R1（#884・記録だけ）
    if (composeRun) console.info("[compose]", JSON.stringify({ purpose: composeRun.intent.purpose, source: composeRun.intent.source, issues: composeRun.blueprint.check.issues, rag: composeRun.ragIds.length, ms: composeRun.ms }));
    // 2026-11-05 作業員9 返信の文の統括（KB P1 26bfdcbf・COMPOSE_CONDUCTOR=on・既定 off）: 統括の重点・組み合わせ・場面・前の流れを読み、この通の重点を1つ決めて
    //   書き手に渡す（app/lib/reply-compose-conductor.ts・決定論・LLM なし）。確かめは下書きの後に digest へ（本文は書き換えない・差し戻しは記録だけ）
    const composeConductorScene = resolveReplyScene({ customerText: message ?? "" }).scene;
    // 2026-11-06 作業員9: 了承・検討の番だけ、近い竹内さんの番で継続の約束を添えた割合（作業員5 liveNearTurns → nearKeepShareFor・anatomy.keep）を引く（1.5秒まで・無ければ null＝添えない）
    const composeNearKeepShare: number | null = composeConductorOn() && conversationId && (composeConductorScene === "ack" || composeConductorScene === "considering") && !isFollowUp && !isTemplateOptimize
      ? await Promise.race([
          import("@/app/lib/conductor-focus-server").then(async (m) => {
            const near = await m.liveNearTurns(supabase, { conversationId, propertyCustomerId: null, turnAt: lastCustomerMsgAt ?? new Date().toISOString(), scene: composeConductorScene, customerTurn: customerMsgUnits.join("\n") || (message ?? "") });
            return near?.near?.ids?.length ? m.nearKeepShareFor(supabase, near.near.ids) : null;
          }),
          new Promise<null>((r) => setTimeout(() => r(null), 1_500)),
        ]).catch(() => null)
      : null;
    const composeConductor = composeConductorOn() && !isFollowUp && !isTemplateOptimize && !postApplyConversation
      ? (() => {
          try {
            return buildComposeConductor({
              meta: brainMeta ?? null, scene: composeConductorScene, customerText: customerMsgUnits.join("\n") || (message ?? ""),
              ackOnly: isAckOnlyTurn(customerMsgUnits), recent: recentMessages.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.createdAt ?? null })),
              name: typeof customerName === "string" ? customerName : null, nowMs: Date.now(), blueprint: !!composeRun?.note, nearKeepShare: composeNearKeepShare,
            });
          } catch (e) { console.warn(JSON.stringify({ tag: "compose-conductor:failed", error: e instanceof Error ? e.message : String(e) })); return null; }
        })()
      : null;
    if (composeConductor) noteWriterPartMarks({ composeConductor }); // 2026-12-12 作業員R1（#884・記録だけ）
    if (composeConductor) console.info("[compose-conductor]", JSON.stringify({ conversationId, focus: composeConductor.mf.key, source: composeConductor.mf.source, keep: composeConductor.mf.keep, nearKeep: composeNearKeepShare, read: composeConductor.read }));
    // 2026-11-11 作業員10 文の統括の1文ずつの設計図（KB P1 c3673fba・COMPOSE_SENTENCE_PLAN=on・既定 off）: 一通の読み（主と従）と竹内さんの7つの欄を受け取り、
    //   役目・どの部分の何・どうやって・次へ・主か従かを1文ずつ書き手に渡す（app/lib/compose-sentence-plan.ts・決定論・材料の無い欄は空のまま）
    // 2026-11-12 作業員10（COMPOSE_ASKS_FACTS=on・既定 off）: 見積の金額は estimate_records から値のまま（この会話の新しい3件だけ・軽い1回）
    const composeRecordEstimates: EstimateRec[] = composeAsksFactsOn() && composeSentencePlanOn() && conversationId && !isTemplateOptimize && !postApplyConversation
      ? await (async () => { try { const { data } = await supabase.from("estimate_records").select("property_name, room_no, initial_cost_yen, discount_yen, created_at").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(3); return (data ?? []) as EstimateRec[]; } catch { return []; } })()
      : [];
    // 2026-11-12 作業員23: 手本の表 takeuchi_exemplars を読んでおく（TAKEUCHI_EXEMPLAR=on・設計図 on の時だけ・10分の取り置き・1.5秒で諦める・表が無ければ注記なし＝今と同じ）
    if (exemplarOn() && composeSentencePlanOn() && !isFollowUp && !isTemplateOptimize && !postApplyConversation) { try { await warmExemplarTable(supabase); } catch { /* 表が無くても今と同じ */ } }
    // 2026-11-24 作業員A（COMPOSE_PLAN_REUSE・既定 off＝今と同じ・app/lib/compose-plan-reuse.ts）: 判断を使い回した番でも前の判断の meta から設計図を作る（LLM は呼ばない）
    const composePlanGateNow = composePlanGate({ fresh: brainFreshForMessage, cached: isCachedMeta, hasMeta: !!brainMeta });
    const composeSentencePlanBuilt = composeSentencePlanOn() && !isFollowUp && !isTemplateOptimize && !postApplyConversation && brainMeta && composePlanGateNow.ok
      ? (() => {
          try {
            const u = readTurnUnderstanding(brainMeta), s7 = readSevenFields(brainMeta, { nextIntent: composeRun?.intent.next ?? null });
            const plan0 = buildSentencePlan(u, s7, { scene: composeConductorScene, ctx: readComposeContext(brainMeta, { nextIntent: composeRun?.intent.next && composeRun.intent.next !== "none" ? composeRun.intent.next : null }) });
            // 2026-11-12 作業員10（語彙を1つに・COMPOSE_VOCAB_UNIFIED=on・既定 off）: 場面の要る段・書かない段を設計図の行に効かせる（app/lib/compose-vocab.ts）
            const planU = applySceneConstraints(plan0, composeConductorScene);
            // 2026-11-12 作業員10（COMPOSE_ORDER_TABLE=on・既定 off）: 型（T1〜T9）ごとの竹内さんの組み立ての順に従の行を並べ替える。判断の根拠は off でも digest に残す
            const ord = applyOrderTable(planU, u, composeConductorScene);
            const plan = ord.plan;
            // 2026-11-12 作業員10: 作業員5 の竹内さんの手本（場面×潜在×誘導先・TAKEUCHI_EXEMPLAR=on の時だけ）を設計図の注記の後ろに（文は写させない）
            const ex = (() => { try { return exemplarNoteFor({ scene: composeConductorScene, customerText: customerMsgUnits.join("\n") || (message ?? ""), meta: brainMeta }); } catch { return null; } })();
            // 要る役目の行は書き手に渡さない（竹内さんの24番で4/4が竹内さんの文に無い役目だった＝記録だけ）
            // 2026-11-12 作業員10（COMPOSE_ELEMENT_TYPES=on・既定 off）: 要素ごとの言葉の型（押す線・信頼の作り方・潜在の一文）をブレインの欄から選んで1行に。選んだ型は off でも digest に
            const elem = pickElementTypes(brainMeta);
            // 2026-11-12 作業員10（COMPOSE_VALUE_SLOTS・COMPOSE_CLOSING_TABLE=on・既定 off）: 役目×場面→出す値の欄・順位・出さない値（値は材料から決まった計算で）と返信の締めの決め表。digest は off でも残す
            const slots = (() => { try { return composeSlotsAndClosing({ plan, s7, meta: brainMeta, scene: composeConductorScene, customerText: customerMsgUnits.join("\n") || (message ?? ""), materialText: [contractMaterialFacts ?? "", ownProperty?.note ?? ""].join("\n"), firstContact: isFirstEverReplyFromMsgs === true, nthToday: (() => { const day = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10); const today = day(Date.now()); return recentMessages.filter((m) => m.sender === "staff" && !m.isAix && m.createdAt && day(Date.parse(String(m.createdAt))) === today).length + 1; })() }); } catch { return null; } })();
            // 2026-11-12 作業員10（COMPOSE_BRIEF=shadow|on・既定 off）: 文の統括の指示書を1か所に（記録だけ・書き手への指示文にも本文にも足さない）。書いた後の疑いの印・自信の印・連携の表は下の tpo_debug.compose_brief
            const brief = composeBriefMode() !== "off" ? (() => { try { return buildComposeBrief({ plan, s7, meta: brainMeta, scene: composeConductorScene, customerText: customerMsgUnits.join("\n") || (message ?? ""), materialText: [contractMaterialFacts ?? "", ownProperty?.note ?? ""].join("\n"), recentStaffTexts: recentMessages.filter((m) => m.sender === "staff").slice(-5).map((m) => m.text ?? ""), firstContact: isFirstEverReplyFromMsgs === true }); } catch { return null; } })() : null;
            // 2026-11-13 作業員10（COMPOSE_PLAN_ROWS_V2=on・既定 off）: 設計図の1行を10欄に細分化（行の数と役目は竹内さんの場面×主の役目の並び・立てない条件つき）
            const rowsV2 = composePlanRowsV2On() ? (() => { try { const tc = (brainMeta as Record<string, unknown> | null)?.turn_contract as { asks?: Array<{ route?: string }>; lead_with?: number } | undefined; const leadAsk = tc?.asks?.[typeof tc?.lead_with === "number" ? tc.lead_with : 0]; return buildPlanRowsV2({ plan, s7, meta: brainMeta, scene: composeConductorScene, customerText: customerMsgUnits.join("\n") || (message ?? ""), facts: [...asksFactsOf(brainMeta), ...recordFactsOf({ estimates: composeRecordEstimates, viewing: ledger.facts.viewingAppointment ?? null })], closing: null, recentStaff: recentMessages.filter((m) => m.sender === "staff").slice(-3).map((m) => ({ text: m.text ?? "", aix: !!m.isAix })), staffOnlyTurn: leadAsk?.route === "aix" }); } catch { return null; } })() : null;
            const note0 = [sentencePlanNote(plan), ord.noteLine && sentencePlanNote(plan) ? ord.noteLine : "", sentencePlanNote(plan) ? elementTypesNote(elem) : "", sentencePlanNote(plan) ? uptakeNote(uptakePlan(brainMeta)) : "", sentencePlanNote(plan) ? trustTurnNote({ scene: composeConductorScene, customerText: customerMsgUnits.join("\n") || (message ?? ""), firstContact: isFirstEverReplyFromMsgs === true, meta: brainMeta, recentStaffTexts: recentMessages.filter((m) => m.sender === "staff").slice(-8).map((m) => m.text ?? "") }) : "", sentencePlanNote(plan) ? propertyNameNote({ property: u.main?.property ?? null, customerText: customerMsgUnits.join("\n") || (message ?? ""), recentStaffTexts: recentMessages.filter((m) => m.sender === "staff").slice(-3).map((m) => m.text ?? "") }) : "", sentencePlanNote(plan) ? slots?.note ?? "" : "", sentencePlanNote(plan) ? composeFactsNote([...asksFactsOf(brainMeta), ...recordFactsOf({ estimates: composeRecordEstimates, viewing: ledger.facts.viewingAppointment ?? null })]) : "", sentencePlanNote(plan) && rowsV2 ? planRowsV2Note(rowsV2.rows) : "", sentencePlanNote(plan) && rowsV2 ? briefRolesNote(rowsV2.rows, brainMeta) : "", sentencePlanNote(plan) ? phraseCatalogNote({ scene: composeConductorScene, mainRole: plan.rows.find((r) => r.rank === "main")?.role ?? null, roles: plan.rows.map((r) => r.role) }) : "", sentencePlanNote(plan) ? formSlotsNote({ scene: composeConductorScene, mainRole: plan.rows.find((r) => r.rank === "main")?.role ?? null, dates: dateWordsOf([contractMaterialFacts ?? "", customerMsgUnits.join("\n") || (message ?? ""), ...recentMessages.filter((m) => m.sender === "staff").slice(-5).map((m) => m.text ?? "")].join("\n")) }) : "", sentencePlanNote(plan) ? headNote({ customerText: customerMsgUnits.join("\n") || (message ?? ""), prev: (() => { const st = [...recentMessages].reverse().find((m) => m.sender === "staff"); return st ? { text: st.text ?? null, aix: !!st.isAix } : null; })() }) : ""].filter(Boolean).join("\n");
            // 2026-11-12 作業員23（根B）: 竹内さんの文型カタログ（受け・潜在の一文・押さえ方・締め・継続の約束の骨と割合・SENTENCE_PATTERN_CATALOG=on の時だけ・既定 off）
            const pc = (() => { try { return patternCatalogNoteFor({ scene: composeConductorScene, customerText: customerMsgUnits.join("\n") || (message ?? ""), meta: brainMeta, keepKind: composeConductor?.mf.keep ? "new_listing" : null }); } catch { return null; } })();
            // 2026-11-12 作業員23（KB 2301dbf1）: 文の要素の型（つなぎ・押さえ方・信頼・潜在の過半数の形だけ・COMPOSE_ELEMENTS=on の時だけ・既定 off・道は決め直さない）
            const ce = (() => { try { return composeElementsNoteFor({ scene: composeConductorScene, customerText: customerMsgUnits.join("\n") || (message ?? ""), meta: brainMeta }); } catch { return null; } })();
            return { plan, brief, composeRows: rowsV2 ? planRowsV2Digest(rowsV2.rows) : null, rowsV2: rowsV2?.rows ?? null, briefOrderType: orderTypeOf(composeConductorScene, plan.rows.find((r) => r.rank === "main")?.role ?? null), briefAppeal: !!s7.appeal, note: (() => { const n1 = note0 && ex ? `${note0}\n${ex.note}` : note0; const n2 = n1 && pc ? `${n1}\n${pc.note}` : n1; return n2 && ce ? `${n2}\n${ce.note}` : n2; })(), digest: `${sentencePlanDigest(plan)}${ex ? `｜手本=${ex.key}#${ex.level}` : ""}${planU.removed.length ? `｜外した=${planU.removed.join(",")}` : ""}${planU.requiredRoles.length ? `｜要る=${planU.requiredRoles.join(",")}` : ""}｜${orderBasisDigest(ord.basis)}｜言葉の型=${[...elem.push_line, ...elem.trust, ...elem.latent_line].join(",") || "-"}${slots ? `｜${slots.digest}` : ""}${pc ? `｜文型=${pc.key}` : ""}${ce ? `｜要素=${ce.key}` : ""}` };
          } catch (e) { console.warn(JSON.stringify({ tag: "compose-sentence-plan:failed", error: e instanceof Error ? e.message : String(e) })); return null; }
        })()
      : null;
    // 2026-11-24 作業員A（COMPOSE_PLAN_REUSE=shadow）: 使い回しの番で作った設計図は書き手に渡さず、作れた印だけ残す（本番の文は今と同じ）
    // 設計図を作る中（上の即時の関数）は同期の純関数だけ（await が無い＝DB・LLM は呼べない）。shadow で増えるのはこの計算だけ
    const composeReuseShadow = !!composePlanGateNow.reused && composePlanReuseMode() === "shadow";
    if (composeReuseShadow && conversationId) noteWatchMaterials(conversationId, "reply", "compose_plan_reuse_shadow", { at: new Date().toISOString(), reused: composePlanGateNow.reused, built: !!composeSentencePlanBuilt, rows: composeSentencePlanBuilt?.plan?.rows?.length ?? 0 } as unknown as Record<string, unknown>);
    const composeSentencePlan = composePlanForWriter(composeSentencePlanBuilt || null, composePlanGateNow);
    if (composeSentencePlan) noteWriterPartMarks({ composeSentencePlan }); // 2026-12-12 作業員R1（#884・記録だけ）
    if (composeSentencePlan) console.info("[compose-sentence-plan]", JSON.stringify({ conversationId, plan: composeSentencePlan.digest }));

    // ── 条件提示判定（2026-09-08 監査改修）──
    // ①エリア語彙拡張＋ひらがな接頭の誤検出排除 ②家賃以外の金額（初期費用/礼金/年収等）をマスク
    // ③漢数字・接頭語付き裸数字対応 ④既存物件への依頼・質問は条件提示より優先して false
    // ⑤丸数字1個単独では発火しない ⑥抽出値（areas/rent）を露出して effectiveReplyDirection に埋め込む
    const AREA_NAMED_RE = /梅田|なんば|難波|心斎橋|本町|堀江|天王寺|新大阪|京橋|天満|福島|野田|中津|十三|江坂|西九条|九条|桜川|阿波座|谷町|谷四|谷六|谷九|上本町|鶴橋|玉造|森ノ宮|弁天町|大正|住之江|北浜|淀屋橋|肥後橋|四ツ橋|四つ橋|長堀|松屋町|南森町|扇町|都島|野江|関目|蒲生|放出|今里|布施|尼崎|西宮|神戸|三宮|豊中|吹田|茨木|高槻|枚方|寝屋川|守口|門真|東大阪|八尾|堺|北摂|南大阪|北大阪|阪神間|ミナミ|キタ|京都|奈良|兵庫|阿倍野|天六|千里|箕面|池田|伊丹|宝塚|川西|明石|姫路|岸和田|和泉|泉佐野|富田林|大東|四條畷|交野|摂津|生駒|柏原|松原|藤井寺|羽曳野|長居|平野|我孫子|天下茶屋|岸里|玉出|住吉|帝塚山|文の里|田辺|針中野|緑橋|深江橋|高井田|長田|荒本|新石切|野田阪神|千鳥橋|伝法|出来島|千船|杭全|加美|久宝寺|新今宮|動物園前|恵美須|大国町|花園町|北加賀屋|南港|コスモスクエア|中之島|渡辺橋|海老江|新福島|南方|西中島|東三国|東淀川|上新庄|淡路|天神橋|中崎町|大阪城公園|清水|太子橋|千林|大日|古川橋|萱島|香里園|樟葉|くずは|鴻池新田|住道|徳庵|河内永和|俊徳道|長瀬|弥刀|近鉄八尾|河内山本|なかもず|中百舌鳥|新金岡|北花田|三国ヶ丘|堺東|泉ヶ丘|光明池|和泉中央|大阪市内/g;
    // 接頭は漢字/カタカナのみ（「できれば駅近」「この地区」「都市ガス」「新幹線」の誤検出を排除）
    const AREA_SUFFIX_RE = /[一-龯ァ-ヶー]{2,}(?:駅(?!近|チカ)|区|市(?!ガス|場)|町|村|府|県|丁目)|[一-龯ァ-ヶー]{2,}(?<!新幹|回|無|有|配|視|目|直|前|通信|路)線|[一-龯ァ-ヶー]{2,}(?:周辺|エリア|あたり|付近|近辺|界隈|方面|沿線|寄り|圏内)|(?:阪急|阪神|京阪|近鉄|南海|JR)(?:沿線|線|沿い)?/g;
    // 家賃以外の金額（初期費用・礼金・年収等）を先にマスクする
    const NON_RENT_CTX_RE = /(?:初期費用|初期|礼金|敷金|保証金|敷引|保証料|年収|月収|貯金|手数料|仲介|鍵交換|火災保険|清掃費|クリーニング|駐車場|値引|割引|交渉)\s*[はがも:：で]?\s*(?:[0-9０-９]+(?:[,，][0-9０-９]{3})*(?:\.[0-9０-９]+)?|[一二三四五六七八九十]+)\s*(?:万|千)?(?:円)?/g;
    const RENT_PREFIX = "(?:(?:予算|家賃|賃料|上限|max|MAX)[はもが:：]?\\s*)?";
    const RENT_RE = new RegExp(
      RENT_PREFIX + "(?:[0-9０-９]+(?:\\.[0-9０-９]+)?|[一二三四五六七八九十]+)万(?:[0-9０-９一二三四五六七八九]+千?)?(?:円)?(?:以内|〜|~|まで|以下|台|前後|くらい|ぐらい|程度|位|後半|前半)?" +
      "|" + RENT_PREFIX + "[0-9０-９]{2,3}[,，]?[0０]{3}円?(?:以内|まで|以下|前後|くらい)?" +
      "|(?:予算|家賃|賃料|上限|max|MAX)[はもが:：]?\\s*[0-9０-９]+(?:\\.[0-9０-９]+)?",
      "g",
    );
    // 「条件を出している」ことを示す語（依頼文との切り分け）
    const CONDITION_MARKER_RE = /希望|条件|エリア|予算|家賃|間取り|探し|ピックアップ|変更|広げ|絞|抑え|以内|まで|台|くらい|程度|前後|駅近|徒歩|築|階|向き|設備|オートロック|バストイレ|独立洗面|管理費込|共益費込/;
    // 既存物件への依頼・質問（内覧/申込/見積/？）
    const REQUEST_INTENT_RE = /内覧|内見|見学|申込|申し込み|申し込む|契約|審査|見積|書類|持ち物|鍵|入居日|引き渡し|[?？]/;
    // 送付済み物件への言及は条件語があっても条件提示扱いしない
    const EXISTING_PROPERTY_REF_RE = /送って(?:もらった|いただいた|くださった|頂いた)|先日の|先程の|さっきの|この物件|その物件|こちらの物件|上の物件|下の物件|[0-9０-９]+(?:件目|つ目|番目)|[ABCＡＢＣ]の(?:物件|お部屋|方)|の方で/;

    type ConditionDetail = {
      presented: boolean;      // 従来の isConditionPresented（エリア＋家賃 両方 or フォーム）
      areas: string[];         // 抽出エリア（復唱用）
      rent: string | null;     // 抽出家賃（復唱用）
      hasRequest: boolean;     // 依頼・質問併記あり（方向性に「先に回答」を足す）
      changeRequest: boolean;  // エリアのみ/家賃のみ＋条件語（待ち系TPO誤発動からの保護専用・方向性は強制しない）
      reason: string;
    };
    const conditionDetail: ConditionDetail = (() => {
      // 2026-09-14 Hina 事例: 条件の提示はお客様の言葉で見る（SNS 広告のスクショの「大阪 6万円」は条件の提示ではない）
      const msg = intentMessage.trim().slice(0, 800);
      const none = (reason: string, extra: Partial<ConditionDetail> = {}): ConditionDetail =>
        ({ presented: false, areas: [], rent: null, hasRequest: false, changeRequest: false, reason, ...extra });
      if (msg.length === 0) return none("empty");
      const hasRequest = REQUEST_INTENT_RE.test(msg);
      const refersExisting = EXISTING_PROPERTY_REF_RE.test(msg);
      const hasMarker = CONDITION_MARKER_RE.test(msg);
      // 構造化フォーム: 【〇〇】⇒ / 丸数字2個以上 / 丸数字1個＋条件語
      const circled = (msg.match(/[①②③④⑤⑥⑦⑧⑨⑩]/g) ?? []).length;
      if (/【[^】]{1,12}】\s*[⇒→:：]/.test(msg) || circled >= 2 || (circled === 1 && hasMarker)) {
        return { presented: true, areas: [], rent: null, hasRequest, changeRequest: false, reason: "form" };
      }
      const masked = msg.replace(NON_RENT_CTX_RE, (m) => "＠".repeat(m.length));
      const rent = (masked.match(RENT_RE) ?? [])[0] ?? null;
      const raw = [...(msg.match(AREA_SUFFIX_RE) ?? []), ...(msg.match(AREA_NAMED_RE) ?? [])];
      // 重複・包含（「大阪市」⊂「大阪市内」）を除去し長い方を残す
      const areas = raw.filter((a, i) => raw.indexOf(a) === i && !raw.some((b) => b !== a && b.length > a.length && b.includes(a)));
      const hasArea = areas.length > 0;
      const hasRent = !!rent;
      if (refersExisting) return none("existing_property_ref", { areas, rent, hasRequest });
      if (!(hasArea && hasRent)) {
        const changeRequest = (hasArea || hasRent) && hasMarker && !hasRequest;
        return none(hasArea ? "no_rent" : "no_area", { areas, rent, hasRequest, changeRequest });
      }
      if (hasRequest && !hasMarker) return none("request_over_condition", { areas, rent, hasRequest });
      return { presented: true, areas, rent, hasRequest, changeRequest: false, reason: "area+rent" };
    })();
    // ── S-2: 状態の最終確定（brain 鮮度・条件提示・checkpoint_stage を反映した guideKey / searchState）──
    const resolvedState = resolveState(state, {
      hasStaffMsg: hasAnyStaffTextMsg,
      checkpointStage: brainMeta?.checkpoint_stage ?? null,
      brainFresh: brainFreshForMessage,
      conditionPresented: conditionDetail.presented,
      conversationId,
      // status=viewing の古い値の残りだけを畳む（上で読んだ値）。ブレインの fresh な checkpoint_stage=viewing は打ち消さない（resolveState の注記）
      viewingInPlay,
    });
    const phaseGuideKey: PhaseKey = resolvedState.guideKey;
    const searchState = resolvedState.searchState;
    // 申込中・成約後は条件提示ガードを無効化（申込フォーム内の住所＋家賃で誤発動）。brain fresh で条件変更が立っている時のみ例外
    const isConditionPresented = conditionDetail.presented
      && !((phaseGuideKey === "applying" || phaseGuideKey === "closed_won") && !(brainFreshForMessage && brainMeta?.condition_change_type));
    // 2026-09-16 竹内（𝒮 さん事例）: 決まっている内覧の道順の質問を「エリア条件の変更」にしない。
    //   「今の家から野田阪神までバス出てるから…」の『阪神』が路線名（AREA_SUFFIX_RE）、『まで』が条件語（CONDITION_MARKER_RE）に当たり、
    //   疑問符が無いため hasRequest=false → changeRequest=true → 往復文脈が condition_change に化けていた。
    //   その結果「新条件を復唱した再度ピックアップ宣言がありません」「見つかるまで全力サポートを追加」という場面違いの指摘が出ていた
    // 2026-09-17 竹内（あや事例）「最後の文は前にも使ってるので、出来る限り全く同じ文を言わない（コピペと思われてしまう為）」:
    //   この会話で最近こちらが送った文（相槌・挨拶・定型の締めは除く）を材料に渡し、同じ文を繰り返させない。
    //   材料だけでは落ちるので、出口の後に検査（findRepeatedSentences）でも見る
    const usedSentences = recentUsedSentences(
      recentMessages.filter((m) => m.sender === "staff" && !!m.text && !/^\s*\[(?:画像|動画|スタンプ|ファイル)\]\s*$/.test(m.text)).map((m) => m.text as string)
    );
    if (usedSentences.length > 0) console.info("[reply-phrasing] 既に使った言い回し", JSON.stringify({ conversationId, count: usedSentences.length, head: usedSentences[0]?.slice(0, 30) }));
    // 2026-09-17 竹内（慶次事例）「ここでかしこまりましたは文としておかしいし、ここはお客さん受け入れる。全然です！等」:
    //   お客様が新しい依頼ではなく謝っている時は、冒頭を受け止めの言葉にする（材料＋出口の両方）
    const apologyVerdict = resolveApologyOnly(intentMessage);
    if (apologyVerdict.apology) console.info("[apology-ack] 謝罪を受け止める場面", JSON.stringify({ conversationId, reason: apologyVerdict.reason }));
    // 2026-09-16 竹内（YUYA 事例）: ポータル（SUUMO 以外はオトリ広告がある）について聞かれた場面か
    const portalVerdict = resolvePortalQuestion({
      customerText: intentMessage,
      messages: recentMessages.map((m) => ({ sender: m.sender, text: m.text ?? "" })),
      lastStaffText: tpoLatestStaffText,
    });
    if (portalVerdict.kind !== "none") console.info("[portal-notice] 場面", JSON.stringify({ conversationId, kind: portalVerdict.kind, portal: portalVerdict.portalLabel, reason: portalVerdict.reason }));
    // 2026-09-17 竹内（友哉事例）「PDFお客さんから送られているのに、判断できていない」:
    //   お客様が既に送ってきた書類（PDF の [ファイル] メッセージ・書類の画像）を材料に渡し、同じ書類を作れと言わせない。
    //   実データ365日: 書類が届いた直後のスタッフ実送信53件のうち44件（83%）が「お送りいただきありがとうございます」で始まり、
    //   届いた書類の再依頼は0件（4件の依頼はいずれも別の書類の追加）
    const receivedDocs = detectReceivedDocuments(
      recentMessages.map((m) => ({ sender: m.sender, text: m.text ?? "", created_at: m.createdAt ?? null })),
    );
    if (receivedDocs.length > 0) console.info("[received-document] 届いている書類", JSON.stringify({ conversationId, docs: receivedDocs.map((d) => d.fileName ?? d.label) }));
    // 2026-09-17 竹内（a🤫 事例）「複数の 等いれない」: お客様が未返信の連投で物件を2件以上送ってきたか
    //   （この場面でだけ「名前を並べたら数は書かない」を材料に渡す）
    const customerSentMultipleProperties = (() => {
      const lastStaffAt = recentMessages.map((m) => m.sender).lastIndexOf("staff");
      const after = recentMessages.slice(lastStaffAt + 1).filter((m) => m.sender === "customer");
      const urls = after.reduce((n, m) => n + ((m.text ?? "").match(/https?:\/\/\S+/g)?.length ?? 0), 0);
      return urls >= 2;
    })();
    if (customerSentMultipleProperties) console.info("[vague-quantifier] お客様が物件を2件以上送った場面", JSON.stringify({ conversationId }));
    // 2026-09-18 竹内（ゆうこ事例）「全力でサポート送りまくったら言葉に説得力がでなくなる」:
    //   この会話で今日すでに全力サポートを送っていれば、2回目は書かせない（実データ: 会話×日ごとに1回が231件＝90%）
    const fullSupportSentToday = sentFullSupportToday(
      recentMessages.map((m) => ({ sender: m.sender, text: m.text ?? "", created_at: m.createdAt ?? null })),
    );
    if (fullSupportSentToday) console.info("[full-support] 今日すでに全力サポートを送っている", JSON.stringify({ conversationId }));
    const isViewingAccessTurn = !!ledger.facts.viewingAppointment && isViewingAccessQuestion(intentMessage, true);
    const isConditionChangeRequest = conditionDetail.changeRequest && !isViewingAccessTurn;
    if (conditionDetail.changeRequest && isViewingAccessTurn) {
      console.info("[viewing-access] condition_change 抑止", JSON.stringify({ conversationId, areas: conditionDetail.areas }));
    }

    // ── 2026-09-08 Fable5: 見積書の文脈判定（単一 verdict・1回だけ計算）──────────────────
    // 生成（estimateGateNote / estimatePromiseAckNote / phaseProhibition）・AIX（detectAixTiming）・
    // 検査（final-check E5 / E10）の三層がこの verdict を共有する。state では判定しない。
    // 2026-09-09 Fable5 行動台帳（G31）: 旧 countSentProperties（🌟 regex）と台帳（aix_type 一次証拠）の差分を shadow ログ。enforce で台帳に統一
    const regexSentCount = countSentProperties(recentMessages);
    const sentPropertiesCount = ACTION_LEDGER_MODE === "enforce" && !isTemplateOptimize ? ledger.facts.propertiesSentCount : regexSentCount;
    if (regexSentCount !== ledger.facts.propertiesSentCount) console.info("[ledger-diff]", JSON.stringify({ regexCount: regexSentCount, ledgerCount: ledger.facts.propertiesSentCount, conversationId }));
    const lastStaffIdxForEst =recentMessages.map((m, i) => (m.sender === "staff" ? i : -1)).filter((i) => i >= 0).at(-1) ?? -1;
    const unrepliedCustomerTexts = recentMessages.slice(lastStaffIdxForEst + 1).filter((m) => m.sender === "customer").map((m) => m.text ?? "");
    // 2026-12-10 作業員C（統括役の決め・見張りの札）: こちらの資料の送り返しの番を materials.reply.sendback へ（記録だけ・既定 off・SENDBACK_WATCH_MARK）
    if (conversationId && stagedOnGlobal("SENDBACK_WATCH_MARK", process.env)) {
      try {
        const sb = sendbackOf({ customerTexts: unrepliedCustomerTexts, sentNames: ledger.facts.propertiesSentNames ?? [] });
        if (sb) noteWatchMaterials(conversationId, "reply", "sendback", sb as unknown as Record<string, unknown>);
      } catch { /* 記録だけ: 失敗しても返信は止めない */ }
    }
    // 2026-12-10 作業員L2（KB 944f1baa→12/24 34c4e0e6・統括役の決め「22時以降の監査で誤り0なら記録の段」・60日 読めた31・食い違い0）:
    //   こちらが出した枠に当てた待ち合わせの開始時刻を materials.reply.meet_start へ（記録だけ・判断は変えない・MEET_START_RECORD 既定 off）
    if (conversationId && stagedOnGlobal("MEET_START_RECORD", process.env)) {
      try {
        const ms = meetStartWatchOf(recentMessages.map((m) => ({ sender: m.sender, text: m.text ?? null, createdAt: m.createdAt ?? null })));
        if (ms) noteWatchMaterials(conversationId, "reply", "meet_start", { mark: ms.mark, ymd: ms.reading.ymd, start: ms.reading.start, reason: ms.reading.reason });
      } catch { /* 記録だけ */ }
    }
    // 2026-09-10 Fable5 あみ事例: 持込予告は customerResponse 分類より前に必要なため決定論 regex で先に判定する（reply-context と同一定数）
    const willSendObj = classifyWillSendObject(intentMessage);
    const willSendSelf = CUST_WILL_SEND_SELF_PRED(intentMessage);
    // 2026-09-14 Hina 事例: 費用の質問・条件変更はお客様の言葉で見る。スクショが届いたこと（物件の指名）は hasCustomerImage で渡す
    const estimateVerdict: EstimateContextVerdict = isMisumoriContextAppropriate({
      customerMessage: intentMessage,
      sentPropertiesCount,
      recentCustomerMessages: unrepliedCustomerTexts.map((t) => (isImageTextUnit(t) ? "[画像]" : t)),
      lastStaffMessage: lastStaffMsgForSearch,
      brainAction: brainMeta?.action ?? null,
      brainMeta,
      brainFresh: brainFreshForMessage,
      phaseKey: phaseGuideKey,
      hasCustomerImage: unrepliedCustomerTexts.some((t) => /【画像を送ってきた】|【画像】|\[画像\]/.test(t)),
      estimatePromised,
      // 2026-09-14 ゆうこ事例: 見積書を実際に送ったか（約束だけか）は行動台帳（AIX 見積書送る・本文の送付）で見る
      estimateActuallySent: ledger.facts.estimateSent,
      customerWillSendProperty: willSendSelf.yes && (willSendObj === "property" || willSendObj === "unknown"),
      customerWillSendEvidence: willSendSelf.evidence,
      ownPropertyReturnedAll,
      customerAsksMoreListings: customerAsksMoreListings(message),
    });
    console.info("[estimate-ctx]", estimateVerdict.trigger, estimateVerdict.mode, estimateVerdict.signals.join(","));

    // A-1: 絵文字・記号のみ（スタンプ単独の sentinel 除去後を含む）
    const isDecorOnlyMsg = (message ?? "").trim().length > 0 && (DECOR_ONLY_RE.test((message ?? "").trim()) || /^(?:\[スタンプ\]\s*)+$/.test((message ?? "").trim()));
    // A-13: 不安・関西弁ネガ（isConditionPresented・isViewingCancel の直後・applying より先に評価）
    const isAnxietyMsg = ANXIETY_RE.test(intentMessage) && intentMessage.length < 200 && !isConditionPresented;

    // ── 感謝返し（2026-09-08 監査改修: ?なし疑問文・依頼形・柔らかい断り・情報提供を除外、実質文字数で判定）──
    const isGratitudeReplyTPO = (() => {
      const raw = intentMessage.trim();
      if (raw.length === 0) return false;
      // A-6（G-6）: スタッフ返信済みの follow-up 生成では「感謝を受け取る」方向を再注入しない（二重返信防止）
      if (isFollowUp) return false;
      // A-1: スタンプ単独・絵文字のみは短い了承として感謝返しに流す
      if (isDecorOnlyMsg) return true;
      // 2026-09-09 Fable5: 実質あり（条件追加・日程・号室選択・懸念）は感謝返しにしない（「福島区もお願いします」の誤発動 23/131 を根治）
      if (substance.has) return false;
      const core = stripDecoration(raw);
      const len = Array.from(core).length;
      if (len === 0 || len >= 60) return false;
      if (isConditionPresented || isConditionChangeRequest) return false;
      // 「内覧の件、よろしくお願いします」= 手配済み案件への承諾。名詞句「〜の件」を除いてから依頼判定
      const forReq = core.replace(/(?:内覧|内見|見学|お?申込み?|見積(?:書)?|書類|初期費用|契約|審査)の件/g, "");
      if (TPO_REQUEST_RE.test(forReq) || /どうすれば/.test(forReq)) return false;
      if (IMPLICIT_QUESTION_RE.test(core)) return false;
      if (IMPLICIT_REQUEST_RE.test(core)) return false;
      if (SOFT_DECLINE_RE.test(core)) return false;
      if (INFO_PROVIDE_RE.test(core)) return false;
      if (moveOutSubject === "current_home") return false; // G10: 退去時期報告は復唱＋次工程が必要（感謝短返し禁止）
      if (ACK_TOPIC_EXCL_RE.test(forReq)) return false; // 「内覧の件、よろしく」は forReq で名詞句除去済み
      return everyPart((p) => {
        const q = stripDecoration(p);
        return GRATITUDE_POS_RE.test(q) || CLOSER_ONLY_RE.test(q);
      });
    })();

    // ── A-6（G-5）: 「短い了承」ラベル条件と promiseEchoNote 条件の述語統一 ──
    //   buildGenerationMessages 側の promiseEchoNote は isShortAckMsg && !pickupPromiseAckNote && !estimatePromiseAckNote で発火する。
    //   ラベル側も同じ3条件（直前約束あり／ピックアップ約束済みでない／見積約束済みでない）で「短い了承」を立て、それ以外は「感謝返し」に落とす
    // 2026-09-11 統合設計（経路E5）: 台帳が有効な時はピックアップ約束の検出を台帳の未履行約束で絞る（buildGenerationMessages と同じ条件）
    const ledgerPickupOpenForLabel = ACTION_LEDGER_MODE !== "shadow" && !isTemplateOptimize ? ledger.facts.pickupPromisedUnfulfilled : null;
    // 2026-09-26（穴1）: 待ちの形で言い終えた約束は復唱の対象にしない（buildGenerationMessages の promiseEchoNote と同じ関数）
    const shortAckPromiseRaw = detectEchoablePromise(lastStaffMsgForSearch ?? "");
    const shortAckPromise = isGratitudeReplyTPO && !isFollowUp && !!shortAckPromiseRaw
      && !(/ピックアップ/.test(shortAckPromiseRaw.label) && ledgerPickupOpenForLabel === false)
      // 2026-10-13 レビュー: 本質がブレインの番の確認・連絡・見積の約束は「短い了承（復唱）」の札にしない（buildGenerationMessages の echoToWait と同じ関数）
      && !ackEchoToWait(shortAckPromiseRaw.label, turnContract?.source === "brain");
    const staffPromisedPickupForLabel = !!lastStaffMsgForSearch
      && /ピックアップ/.test(lastStaffMsgForSearch)
      && /(お送り|送らせて|お届け|送付)/.test(lastStaffMsgForSearch)
      && !lastStaffMsgForSearch.includes("ご査収ください")
      && ledgerPickupOpenForLabel !== false;

    // ── 一時保留（『今動けない状況語』or『後で見る・確認・返信する宣言』に限定。「検討」「考え」は isThinkingMsg に譲る）──
    const isTemporaryLeaveMsg = (() => {
      const msg = intentMessage.trim(); // 2026-09-14 Hina 事例: 意図の判定はお客様の言葉だけ（画像の読み取り文を除く）
      if (msg.length === 0 || msg.length >= 80) return false;
      // 2026-09-09 Fable5: 実質あり（予定語のみは可: 「帰ったら見ます」）は一時保留ではない
      if (substance.has && !substance.kinds.every((k) => k === "schedule")) return false;
      if (isConditionPresented || isConditionChangeRequest) return false;
      if (TPO_REQUEST_RE.test(msg)) return false; // 「後日内覧したいです」「Bはまだ空いてますか」等は保留ではない
      // 既読・興味表明は保留ではない（「移動中に見ました！2件目が気になります」）
      if (/見ました|拝見しました|確認しました|確認できました|気になり|気に入|良さそう|よさそう|いいですね/.test(msg)) return false;
      // スタッフへの猶予付与は保留ではない（「確認してからで大丈夫ですよ」）
      if (/で(?:大丈夫|構いません|構わない|OK|オッケー|いいです|結構です)/.test(msg)) return false;
      const explicit = new RegExp([
        "出先|外出中|外出して|移動中|仕事中|勤務中|会議中|接客中|運転中|出張中|電車(?:の中|なので|に乗って)|手が離せ|立て込ん|バタバタ|忙し(?:い|く)(?:ので|ため|て)",
        "(?:後で|あとで|後ほど|のちほど|後日|夜に?|夕方|明日|帰ったら|帰り次第|帰って(?:から|きたら)|落ち着いたら|時間(?:が|の)?(?:ある|空いた)(?:時|とき)に?|ゆっくり)(?:[^、。！!?？\\n]{0,8})?(?:見(?:ま|て|さ|る|よ)|み(?:ます|ておき|とき|る)|拝見|確認|返信|返し|返事|連絡|チェック)",
        "確認(?:次第|出来次第|でき次第)(?:ご|連絡|返信|返事)|確認してから(?:ご?連絡|返信|返事|また|改めて)|見てから(?:ご?連絡|返信)|今は確認|後ほど(?:ご|連絡|返信)",
      ].join("|"));
      return anyPartRestNeutral((p) => explicit.test(p));
    })();

    // ── 検討中（HARD/SOFT 分離＋時間要求型免除。旧 thinkExcl「検討して」は「検討してみます」を殺すデッドコードだった）──
    const isThinkingMsg = (() => {
      const msg = intentMessage.trim(); // 2026-09-14 Hina 事例: 意図の判定はお客様の言葉だけ（画像の読み取り文を除く）
      if (msg.length === 0 || msg.length >= 150) return false;
      // 2026-09-09 Fable5: 裸の「検討します」だけが検討中フォロー。懸念・持込予告・質問・条件を含むものは往復文脈（PAIR_MATRIX）へ
      if (substance.has) return false;
      if (isConditionPresented || isConditionChangeRequest) return false;
      // 「相談してから決めたい」「検討した上でお返事します」= 判断保留の定型。HARD の「決めたい」（申込意思）と衝突するため先に除去
      const msgForReq = msg.replace(/(?:相談|検討|考え)(?:して|し|した)?(?:から|上で|後で?|た後で?)(?:決め|お返事|返事|ご?連絡)(?:たい|ます|し|させて)?/g, "");
      if (TPO_HARD_REQUEST_RE.test(msgForReq)) return false;
      if (TPO_SOFT_REQUEST_RE.test(msgForReq) && !TPO_THINK_TIME_REQUEST_RE.test(msgForReq)) return false;
      // スタッフへの検討依頼・比較相談・不安相談・道案内は別TPO（「よろしくお願いします」併記は除外しない）
      if (/(?<!よろしく|宜しく)お願い(?:し|致|いた)|ご検討|検討(?:して|を)(?:ください|下さい|頂|いただ|もらえ|欲しい|ほしい)|検討した結果|道に迷|どちら|どっち|比べ|比較|審査|通るか|落ち(?:る|たら|ない)/.test(msg)) return false;
      // 「〜で/を/と考えてます」は条件・意向表明（「もうちょっと考えます」は救済）
      const thinkRe = /検討(?:します|させて|中です|中で|中なので|してみます|してみる|いたします|致します)|少し検討|考えさせて|(?<![でをはに])(?<!(?<!ちょっ)と)考え(?:てみます|てみる|ます|てます|中|てから)|悩(?:んで|み中)|迷って(?!る場所)|迷います|迷い|どうなのかな|どうかな|考えます|もう少し(?:考|時間|だけ)|時間を(?:ください|下さい|頂|いただ|もらえ)|考える時間|相談(?:して|します|してみ|の上|し(?:てから)?)|持ち帰|決めかね|決められ(?:ない|ず|ません)|決めきれ/;
      return anyPartRestNeutral((p) => thinkRe.test(p) && !/(キャンセル|やめ|断り|他社|他の会社)/.test(p));
    })();
    const consideringDoorOn = testFlags.considering_door ? testFlags.considering_door === "on" : consideringDoorEnabled(process.env);
    // 2026-10-08 竹内さん「検討します→誘わず閉じる」（takeuchi-reply-form-r13.ts・CONSIDERING_CLOSE=off で扉の1文の旧）。テストの会話だけ testFlags.considering_close
    const consideringCloseOn = testFlags.considering_close ? testFlags.considering_close === "on" : consideringCloseEnabled(process.env);
    // 10/09: 確認の結果・見積書の後（申込の一言）／詳細を送った直後（内覧の案内）は扉の1文を許す＝避ける話題から扉を外す
    const consideringAfterEstimateOrCheck = !!ledger.facts.estimateSent || /募集中となります|御見積書|ご確認させて頂きましたところ|確認させていただき/.test(lastStaffMsgForSearch ?? "");
    const consideringAfterDetails = /🌟|オススメポイント|号室/.test(lastStaffMsgForSearch ?? "");
    // 2026-12-23 作業員W1（竹内さんの決め 470df100・HOLD_NEW_ARRIVAL_PIERCE 既定 off）: 保留の番の「引き続き新着で…お送り」は送った部屋が刺さっていない時だけ。
    //   下の検討・後で見るの型（10/08）はブレインの方向より先に返る＝ブレインの材料（decided-turn-close ③）だけでは書き手に届かない → 同じ読みで型の末尾・注記に足す（食い違う指示を2つ出さない）。off は null＝今と同じ
    const holdNa = holdNewArrivalOn() && !isTemplateOptimize && ledger.facts.propertiesSentCount !== 0 ? (() => {
      try {
        const nf = [...recentMessages].reverse();
        let img = false;
        for (const m of nf) { if (m.sender !== "customer") break; if (m.imageUrl || /^\s*\[画像\]/.test(m.text ?? "")) img = true; }
        return readHoldPierce({ messages: nf.map((m) => ({ sender: m.sender, text: m.text, created_at: m.createdAt ?? "" })), hasImage: img, postApply: postApplyConversation });
      } catch { return null; }
    })() : null;
    const holdNaSuffix = holdNewArrivalDirectionSuffix(holdNa);
    let holdNaInDirection = false;

    // ── ネガ文脈（2026-09-08 監査刷新）──
    // ①断り表現を TPO_REQUEST_RE より先に評価（「キャンセルしたいです」到達不能バグ修正）
    // ②brain customer_intent=negative（=懸念・不安）単独判定を廃止し補助証拠に格下げ（不安対応TPOを封殺していた）
    // ③スタッフ側走査を結果報告形・72h以内・代替提案なし・AIX履歴優先に限定 ④isReschedule を前向き日程提案形に限定 ⑤isShortAckOnly 40→80字
    type NegativeDetail = { kind: "withdrawal" | "staff_report" | null; viewingCancel: boolean };
    const negativeDetail: NegativeDetail = (() => {
      const none: NegativeDetail = { kind: null, viewingCancel: false };
      const msg = intentMessage.trim(); // 2026-09-14 Hina 事例: 意図の判定はお客様の言葉だけ（画像の読み取り文を除く）
      if (msg.length === 0) return none;
      if (isConditionPresented || isConditionChangeRequest) return none;
      // 2026-09-12 竹内（KENYOU 事例）: 送付物件の一部を外した（「こちらの物件は大丈夫です」「フジパレスは無しで」）はお部屋探しの継続＝断り（お別れ）ではない。
      //   classifyCustomerResponse が property_pass を立て、ANY_PROPERTY_PASS セル（探索継続）で返す
      if (((ledgerForCtx?.facts.propertiesSentCount ?? 0) > 0 || lastStaffTurn.kind === "property_send" || lastStaffTurn.kind === "check_result")
        && detectPropertyPass(msg, { recentStaffText: lastStaffMsgForSearch || tpoLatestStaffText || "" })) return none;
      // 2026-09-11 統合設計（経路D）: 断りの語彙は reply-context の CUST_WITHDRAWAL_SRC に一本化（classifyCustomerResponse・resolveClosing と同一定数）
      //   G10（2026-09-08 Fable5）の「退去・解約・引越しは対象名詞必須」、内覧に行けなくなった（isReschedule が先に除外）の規則も同定数に移設済み
      const WITHDRAWAL_SRC = CUST_WITHDRAWAL_SRC;
      const withdrawalRe = new RegExp(WITHDRAWAL_SRC);
      const withdrawalHit = (() => {
        if (!withdrawalRe.test(msg)) return false;
        // G10 二重ガード: 現住居の退去句（「今の家は3月末で解約」等）を除くと断り語が消える → 入居時期情報であって断りではない
        if (moveOutSubject === "current_home" && !withdrawalRe.test(msg.replace(CURRENT_HOME_MOVEOUT_CLAUSE_RE, ""))) return false;
        return true;
      })();
      // 断り句（＋直前の対象名詞「申込の」「内覧」）を除去した残余。残余に質問・依頼が残れば「断り＋質問」なので質問回答パスへ
      const rest = withdrawalHit
        ? msg
            .replace(new RegExp(`(?:お?申(?:し)?込(?:み)?|内覧|内見|見学|見積(?:書)?|契約|予約|審査|お部屋|物件)(?:の|を|は|も)?\\s*(?:${WITHDRAWAL_SRC})`, "g"), "")
            .replace(new RegExp(WITHDRAWAL_SRC, "g"), "")
        : msg;
      // リスケ（キャンセル＋前向きな日程提案）はネガではない。旧 /変更|日に|日程/ は理由説明を誤除外していた
      const isReschedule =
        /キャンセル|延期|ずら|行けなく|伺えなく/.test(msg) &&
        /別日|別の日|改めて|リスケ|日程(?:を|の)?(?:変更|調整|再調整|相談)|(?:来週|今週|明日|明後日|来月|[0-9０-９]{1,2}日|[月火水木金土日]曜)(?:は|に|で|なら|の)?(?:いかが|可能|大丈夫|どう|空い|お願い|希望|都合|変更)/.test(msg);
      if (isReschedule) return none;
      if (TPO_REQUEST_RE.test(rest)) return none;
      if (/また探し|再開|新し(?:い|く)条件|(?:別|他)の(?:物件|お部屋)(?:も|を|は|が|、)?(?:探|見|紹介|お願い|あれ|あり|教え)/.test(rest)) return none;
      if (withdrawalHit) {
        const viewingCancel = /内覧|内見|見学|案内|行けな|伺えな/.test(msg) && !/他社|他の(?:会社|仲介)|決め(?:ました|た)|辞退|解約|退去/.test(msg);
        return { kind: "withdrawal", viewingCancel };
      }
      // スタッフ側走査: 顧客が短い了承のみを返した場合に限定（除外は上流の TPO_REQUEST_RE／再開語で担保済み）
      const isShortAckOnly = msg.length <= 80 && /ありがとう|承知|かしこまり|わかりました|分かりました|了解|残念|そうでしたか|そうですか|仕方|しょうがない|ご縁/.test(msg);
      if (!isShortAckOnly) return none;
      // ─── 2026-09-21 竹内「状況を読み取れていない。ブレインのどこかに弱い部分がある」───
      //   旧コードはここで
      //     const brainCorroborates = brainFresh && stance==="wait" && customer_intent==="negative";
      //     return (aixSaysUnavailable || staffSaysNeg || brainCorroborates) ? staff_report : none;
      //   と書いていて、**コメントに「ブレイン由来は補助証拠のみ」とあるのに `||` で単独で確定**していた。
      //   「検討します」に対して stance=wait は**正しい**判断なので、ブレインが正しく働くほど誤発動する。
      //   実物（ギガ賃貸 9/21）: 物件の詳細＋見積書を送った直後の「ありがとうございます🙇 検討します」が
      //   「ネガ文脈（否決・募集終了報告への短い了承）」になり、本文の指示を乗っ取って
      //   「お申込みいただきありがとうございます😊」（実送信 0通/6,816通）が生まれた。
      //   実測（scripts/audit-negative-context.ts・120日）: ブレイン単独で立った1件は誤り・正しく立った例 0件。
      //   → 判定は app/lib/negative-context.ts（純関数・テスト14件）に出し、**報告の事実だけ**で立てる。
      const staffAgeMs = tpoLatestStaff?.createdAt ? Date.now() - new Date(tpoLatestStaff.createdAt).getTime() : null;
      const negReport = resolveNegativeReport({
        staffText: tpoLatestStaffText,
        aixHistory: lastAixHistoryText ?? null,
        staffAgeMs,
        brain: {
          fresh: !!brainFreshForMessage && lastCustomerMsgAt != null,
          stance: brainMeta?.engagement_stance ?? null,
          customerIntent: brainMeta?.customer_intent ?? null,
        },
      });
      if (!negReport.yes) {
        // ブレインだけが「待ち＋懸念」と言っている時はログに残す（次に誤ったら追える）
        if (negReport.brainAgrees) {
          console.log(JSON.stringify({ tag: "tpo:negative-blocked", reason: negReport.reason, conversationId }));
        }
        return none;
      }
      console.log(JSON.stringify({ tag: "tpo:negative-report", basis: negReport.basis, brainAgrees: negReport.brainAgrees, conversationId }));
      return { kind: "staff_report", viewingCancel: false };
    })();
    const isNegativeContext = negativeDetail.kind !== null;
    const isViewingCancel = negativeDetail.viewingCancel;

    // ── 強推し直後の了承（2026-09-08 監査FIX: 旧実装はヘッダー「（新→旧順）」の→で split され恒久 false）──
    const isPostStrongRecommendation = (() => {
      // 2026-09-09 Fable5: 実質あり（懸念・質問・条件）は「了承」ではない
      if (isNegativeContext || isConditionPresented || substance.has) return false;
      const msg = intentMessage.trim(); // 2026-09-14 Hina 事例: 意図の判定はお客様の言葉だけ（画像の読み取り文を除く）
      // 了承の受け口: 感謝返し OR 「確認・閲覧系の短い了承」（強推し文脈でのみ採用）
      const isViewAck = msg.length > 0 && msg.length < 60 &&
        !TPO_REQUEST_RE.test(msg) &&
        everyPart((p) => /確認(?:して|させて)?(?:み|いただき|頂き)?ます|見て(?:み|おき)ます|拝見(?:し|いたし|致し)ます|チェック(?:して|し)(?:み)?ます|目を通(?:し|させて)/.test(p) || TPO_NEUTRAL_ACK_RE.test(p));
      if (!isGratitudeReplyTPO && !isViewAck) return false;
      if (!brainFreshForMessage) return false; // T2（stale）では last_aix_history が前メッセージ時点
      // 「最新:」ラベル以降を抽出（split 廃止）。property_check_result(結果:available) は前進フェーズのため対象外
      const latestAction = /最新:([^\s→]+)/.exec(lastAixHistoryText ?? "")?.[1] ?? "";
      if (!/^property_recommendation\b/.test(latestAction)) return false;
      // 時間境界: 直近スタッフ1通が AIX 推薦文であること（数日後の別件感謝に PSR が乗る FP を防ぐ）
      if (!tpoLatestStaff) return false;
      const looksLikeRecommendation = /オススメ|おすすめ|お薦め|特に|イチオシ|一押し|こちらの(?:物件|お部屋)|ご検討/.test(tpoLatestStaffText);
      return !!tpoLatestStaff.isAix || looksLikeRecommendation;
    })();

    // ── 2026-09-09 Fable5 往復文脈: 顧客返答の分類 → PAIR_MATRIX の単一 verdict（generate / final-check / tpo_debug で同一オブジェクト）──
    //   あみ（内覧打診→2階懸念）・みく（見積送付→持込予告）は待ち系TPOゼロ発動で AIX_ACTION_REPLY_DIRECTION（内覧誘導禁止／オススメ1件）と
    //   4文字ラベル「物件送付後」が生成文を作っていた。往復ペアで方向性を確定し、override_wait セルは待ち系TPO・AIX action より先に return する
    const customerResponse = classifyCustomerResponse(substance, lastStaffTurn, {
      isThinkingMsg, isTemporaryLeaveMsg, isConditionChangeRequest, isConditionPresented,
      negativeKind: negativeDetail.kind,
      brain: brainLocalFresh ? brainLocal : null,       // conversation-scope は型として渡せない
      // 2026-09-10 Fable5 Sさん事例: 送付済み物件名との照合（物件名のみの短文を前向き反応に昇格させる一次証拠）
      ledger: ledgerForCtx,
      // 2026-09-12 竹内（KENYOU 事例）: 物件の見送りで漢字の建物名を直近の物件送付文と照合する
      recentStaffText: lastStaffMsgForSearch || tpoLatestStaffText || "",
    });
    // ── 2026-09-09 Fable5 みく事例: ヘッジ許容（探索済み証拠 > 顧客の疑問形質問 > 禁止）。pairContext より先に計算し PAIR_MATRIX の探索済みセル選択にも使う
    //   生成（latent_intent / winning_pattern / closing_strategy / customer_questions / conditionDirection / 【姿勢】）・検査（final-check runHedgeChecks）・tpo_debug が同一 verdict
    // 生成する返信自体が AIX 物件送付文（成果物添付）＝「こちらの物件」「お送りした」は添付物を指す（台帳ゲートの deliverable 免除と同値）
    const isAixPropertySendMode = !!aixSourceMessage && STAFF_SEARCHED_RE.test(aixSourceMessage);
    // G31/G32: この返信自体が「約束した結果」を届けるか（AIX 物件送付 or 確認結果・見積テンプレを本文に持つ）。resolveOpener の deliverable（開口語なし）根拠
    const isAixCheckResultMode = !!aixSourceMessage && (STAFF_CONFIRM_REPORT_RE.test(aixSourceMessage) || STAFF_ESTIMATE_RE.test(aixSourceMessage));
    const isDeliverableReplyForGreeting = isAixPropertySendMode || isAixCheckResultMode;
    const hedge: HedgeVerdict = resolveHedgeAllowance({
      customerMessage: message ?? "",
      substance,
      staff: lastStaffTurn,
      customer: customerResponse,
      lastStaffText: lastStaffMsgForSearch || tpoLatestStaffText || "",
      lastCustomerAt: lastCustomerMsgAt,
      recentAixRows,
      lastAixHistory: lastAixHistoryText,
      isAixPropertySendMode,
      ledger: ledgerForCtx,
    });
    console.info("[hedge]", JSON.stringify({ allowance: hedge.allowance, searched: hedge.searched, asked: hedge.customerAsked.yes, selfHedge: hedge.customerSelfHedge.yes, statedRelax: hedge.customerStatedRelax.yes }));
    // 2026-09-10 Fable5 Sさん事例: customerName は {viewingOffer} リテラルの生成に必須。
    //   brainCurrentProperty は conversation-scope なので「名前を作る根拠」にはせず corroboration（記録）のみ
    // 2026-09-11 統合設計（経路D）: 直前スタッフ発言より前の顧客発言（断り→スタッフ締め→お礼 の往復で締め verdict を立てる）
    const priorCustomerText = (() => {
      const lastStaffIdx = recentMessages.map((m) => m.sender).lastIndexOf("staff");
      if (lastStaffIdx < 0) return "";
      return [...recentMessages.slice(0, lastStaffIdx)].reverse().find((m) => m.sender === "customer")?.text ?? "";
    })();
    // 2026-12-24 作業員W2: 答えるだけの見分けの入力（往復のセルの入口と書き手の入口 noUnaskedPromiseForWriter が同じ物を見る）
    const noUnaskedInput: AnswerOnlyInput = { customerText: customerMsgUnits.join("\n") || (message ?? ""), conditionChangeType: brainFreshForMessage ? (brainMeta?.condition_change_type ?? null) : null, conditionPresented: isConditionPresented, ackOnly: isAckOnlyTurn(customerMsgUnits), postApply: postApplyConversation, openPickupPromise: !!ledger.facts.pickupPromisedUnfulfilled, openPickupKind: ledger.facts.pickupPromisedKind ?? null, farMoveIn: !!(brainFreshForMessage && (brainMeta as { far_move_in?: unknown } | null)?.far_move_in) };
    const pairContext: PairContext = resolveTurnPair(lastStaffTurn, customerResponse, substance, lastStaffMsgForSearch || tpoLatestStaffText || "", {
      searched: hedge.searched.yes, ledger: ledgerForCtx,
      customerName: customerName ?? "", brainCurrentProperty: brainStrategy?.current_property ?? null,
      priorCustomerText,
      // 2026-09-26（穴1）: 待ちの形で言い終えた確認・連絡の約束（見積は estimatePromiseAckNote が受ける）→ CP_ACK_WAIT（受けだけ）
      waitFormPromised: findWaitFormPromises(lastStaffMsgForSearch || tpoLatestStaffText || "").some((w) => w.kind !== "見積")
        // 2026-10-13 レビュー: 本質がブレインの番は確認・連絡の約束への了承を CP_ACK（復唱が必須）でなく CP_ACK_WAIT（受けだけ）に（buildGenerationMessages の echoToWait と同じ向き）
        || (turnContract?.source === "brain" && repeatBrainAlignEnabled()),
    });
    // 2026-10-13 竹内さん「了承の返事はブレインに任せる」: ブレインが待ちの形の1文と決めた番は、受けだけのセル（CP_ACK_WAIT）を待ちの形の1文のセルにする（書けと書くなを並べない）
    if (turnContract?.source === "brain" && turnContract.ackForm) pairContext.rule = ackFormCell(pairContext.rule, turnContract.ackForm);
    // 2026-12-24 作業員W2（型A の入口・竹内さんの決め 1ce03414・REPLY_NO_UNASKED_MUST_INCLUDE 既定 off・REPLY_NO_UNASKED_PROMISE も on の時だけ）:
    //   答えるだけの番に条件の型のセル（ピックアップ宣言の必須）が選ばれた時は、セルを答えの形に1回差し替える＝往復文脈の方向・必ず含める内容・作り直し・最終の点検が同じセルを見る（app/lib/no-unasked-promise.ts）
    if (noUnaskedMustIncludeOn() && noUnaskedPromiseOn() && !isFollowUp && !isTemplateOptimize && pairContext.rule?.customer === "condition_change") {
      const v = answerOnlyVerdictWithRestate(noUnaskedInput, [...(brainMeta?.key_topics ?? []), ...(turnContract?.asks ?? []).filter((a) => a.route === "promise").map((a) => a.answer ?? "")]);
      const cell = answerOnlyConditionCell(pairContext.rule, v);
      if (cell.dropped.length) {
        pairContext.rule = cell.rule;
        noteWriterMark("no_unasked_must_include");
        console.info("[no-unasked-must-include]", JSON.stringify({ conversationId, ruleId: pairContext.ruleId, dropped: cell.dropped.map((l) => l.slice(0, 40)), why: v.why }));
      }
    }
    // 2026-12-24 作業員W1（竹内さんの決め 14b7d9af・337c7690・ESTIMATE_NEXT_BY_STAGE 既定 off）: 見積を送った後のお礼・前向きな返事の番は、
    //   お客様の段（内覧済み・このお部屋探しの申込の経験）と物件の状態（退去予定でまだ見られない）で次の一手を決め、往復のセルを差し替える。
    //   申込へ→ES_NEXT_APPLY（新しい内覧の打診をしない）／内覧へ→ES_POSITIVE（お礼だけの番はセルが無かった）。読みは deal_outcomes の数行だけ（この場面で on の時だけ）
    if (estimateNextByStageOn() && !isFollowUp && !isTemplateOptimize && conversationId && pairContext.staff.kind === "estimate_send"
      && (pairContext.customer.kind === "ack_only" || pairContext.customer.kind === "positive") && (!pairContext.rule || pairContext.rule.id === "ES_POSITIVE")) {
      try {
        const { data: dealRows } = await supabase.from("deal_outcomes").select("episode_no, applied_at, result, ended_at, won_at").eq("conversation_id", conversationId).order("episode_no", { ascending: false }).limit(10);
        const pf = postApplyFactsForStage;
        const ap = appliedThisSearch((dealRows ?? []) as DealEpisodeRow[], [pf?.applicationPushAt, pf?.idDocumentAt, pf?.applicationFormAt]);
        const lf = ledgerForCtx?.facts;
        const lastReport = [...(ledgerForCtx?.entries ?? [])].reverse().find((e) => e.kind === "confirmation_reported" && (e.detail.propStatuses?.length ?? 0) > 0);
        const vac = vacatingRoom({ reportStatuses: lastReport?.detail.propStatuses ?? [], staffTexts: recentMessages.filter((m) => m.sender === "staff").slice(-3).map((m) => m.text) });
        const next = estimateNextStep({ viewingDone: !!lf?.viewingDone || lf?.viewingFlow?.stage === "done", applied: ap.applied, vacating: vac.vacating });
        const before = pairContext.ruleId;
        if (next.step === "apply") { pairContext.rule = ES_NEXT_APPLY_CELL; pairContext.ruleId = ES_NEXT_APPLY_CELL.id; }
        else if (!pairContext.rule) { const esPos = PAIR_MATRIX.find((r) => r.id === "ES_POSITIVE") ?? null; if (esPos) { pairContext.rule = esPos; pairContext.ruleId = esPos.id; } }
        noteWriterMark("estimate_next_by_stage"); // 記録だけ（当てた番）
        console.info("[estimate-next-by-stage]", JSON.stringify({ conversationId, step: next.step, why: next.why, applied: ap.why, vacating: vac.why || null, cell: { before, after: pairContext.ruleId } }));
      } catch (e) { console.warn("[estimate-next-by-stage] skipped:", e instanceof Error ? e.message : String(e)); }
    }
    // ── 2026-09-11 統合設計（経路F1・YUYA/it_0 事例）: aixDone.propertySend（aix_usage_logs 72h 窓）を台帳・往復文脈と整合させる ──
    //   送付後の未履行ピックアップ宣言／顧客の条件変更／ピックアップ宣言を必須要素に持つセルでは「再宣言禁止」にしない。
    //   生成ノート（aixDoneAckNote）・後処理（validateAndClean aixPickupDone）・検査（finalCheckCtx.aixDone）が同じ値を見る（四者同名）。
    //   asksNewPickup（AIX_CONDITION_CHANGE_RE）はログ用に残し、判定は往復文脈 verdict に一本化する
    const pickupGate = resolvePickupGate(!!aixDone?.propertySend, pairContext);
    if (aixDone) {
      if (aixDone.propertySend !== pickupGate.redeclareBlocked) console.info("[pickup-gate]", JSON.stringify({ before: aixDone.propertySend, after: pickupGate.redeclareBlocked, reason: pickupGate.reason }));
      aixDone.propertySend = pickupGate.redeclareBlocked;
      aixDone.pickupGateReason = pickupGate.reason;
      if (!pickupGate.redeclareBlocked) aixDone.labels = aixDone.labels.filter((l) => !/物件(?:ピックアップ|おすすめ)送付/.test(l));
    }
    // 2026-09-10 Fable5: セル必須要素 × brain 方針の衝突。avoid を削る前に「セル選択を疑う」ための記録
    const cellConflicts: CellConflict[] = detectCellConflicts(pairContext, brainStrategy, brainLocalFresh);
    pairContext.conflicts = cellConflicts;
    if (cellConflicts.length) console.warn("[cell-conflict]", JSON.stringify(cellConflicts));
    // 2026-09-21 竹内「ブレインが勝つようにする」: 衝突をどう解決したかを必ず残す
    //   （黙って解決すると、なぜその文になったのか後から追えない。監査 scripts/audit-brain-wins-cell.ts と同じ材料）
    if (cellConflicts.length) {
      const resolved = resolveMustInclude(pairContext, { strategy: brainStrategy, brainFresh: brainLocalFresh });
      console.log(JSON.stringify({
        tag: "brain-wins-cell",
        mode: brainWinsCell(),
        conversationId,
        annotated: resolved.active.filter((m) => m.avoidNote).map((m) => m.label.slice(0, 40)),
        dropped: resolved.dropped.map((d) => `${d.cls}:${d.avoid}`),
        avoidKept: (brainStrategy?.avoid_topics ?? []).length,
      }));
    }
    if (pairContext.cellGuard.concernDemoted) console.warn("[cell-guard]", pairContext.cellGuard.reason);
    // 2026-09-30 竹内さん（みことさん事例）「内覧確定していないのに内覧のこと自動返信で入れてしまっている」:
    //   ブレインの方向「…10/2の内覧へ進め」・話題「10/2（金）13:00〜16:00の内覧日確定」を、生成は「決まった予定」と読み
    //   「ご内覧時に内覧担当から詳しく打ち合わせ」を書いた。内覧が決まるのは待ち合わせの案内（台帳の viewingAppointment）の時だけ。
    //   ブレインの判断は消さず、生成に渡す時だけ「まだ決まっていない」を添える（入口）。出口は action-ledger の viewing_presumed
    //   2026-09-30（続き）: 確定の線は内覧の流れの1関数（viewing-flow の confirmed＝待ち合わせ場所の送信か確定の宣言）。出口 viewing_presumed と同じ値
    const viewingConfirmedForGen = ledger.facts.viewingFlow ? ledger.facts.viewingFlow.confirmed : (!!ledger.facts.viewingAppointment || !!ledger.facts.viewingDeclared);
    const brainDirForGen = (d: string | null | undefined): string | null => directionForWriter({ on: noUnaskedDirectionOn() && noUnaskedPromiseOn() && !isFollowUp && !isTemplateOptimize, direction: annotateUnconfirmedViewing(d ?? null, viewingConfirmedForGen), restateTexts: brainFreshForMessage ? (brainMeta?.key_topics ?? []) : [], input: noUnaskedInput, conversationId }); // 2026-12-16 作業員W4（REPLY_NO_UNASKED_PROMISE_DIRECTION 既定 off・1ce03414）: 答えるだけの番は方向の文から頼まれていない約束の句を外す（off は元のまま）
    // 2026-12-10 作業員F（54f412ce）: PAIR_BRAIN_FIRST（既定 off）が on でセルが名簿にある時は、ブレインの方向を主・セルの型を参考に
    const pairBrainFirst = pairBrainFirstApplies(pairContext.ruleId);
    const pairDirection = buildPairDirection(pairContext, {
      brainReplyDirection: brainDirForGen(brainStrategy?.reply_direction), brainFresh: brainLocalFresh, strategy: brainStrategy, brainFirst: pairBrainFirst,
    });
    // 2026-12-23 W2（型G「言うべき一手が抜ける」・KB 246945a7・HOLD_BRAIN_MOVE_FIRST 既定 off）: 検討中の4型（after_wait）は下の after_wait の行で型の方向が先に返り、
    //   ブレインの方向にある約束の一手（20732 見積・25700 新着）を書き手が落とした → 一手がある番だけ、ブレインの方向を主・型は参考（PAIR_BRAIN_FIRST と同じ形）。
    //   型の禁止の中の一手とぶつかる所（「別物件の提案」等）は外す。刺さっている保留の新着だけの一手は W1 の読みに従い入れない（470df100）。off は holdMovePair=null＝今と同じ
    const holdMoveFirst = holdBrainMoveFirst({
      on: holdBrainMoveFirstOn() && !pairBrainFirst && !isFollowUp && !isTemplateOptimize, ruleId: pairContext.ruleId, brainFresh: brainLocalFresh,
      brainDirection: () => brainDirForGen(brainStrategy?.reply_direction), brainAvoid: brainLocalFresh ? (brainStrategy?.avoid_topics ?? []) : [],
      pierced: () => holdNa ? holdNa.state === "pierced" : holdPiercedOf({ recent: recentMessages, postApply: postApplyConversation, propertiesSentCount: ledger.facts.propertiesSentCount }),
    });
    const holdMovePair: PairContext | null = holdMoveFirst.applies && pairContext.rule
      ? { ...pairContext, rule: { ...pairContext.rule, mustNot: mustNotForBrainMoves(pairContext.rule.mustNot, holdMoveFirst.moves) } } : null;
    let holdMoveInDirection = false;
    // ラベル: tpoNoteForLLM ↔ prompts「■ 場面【…】」↔ final-check WAIT_TPO_RE（after_wait の検討中セルは「検討中フォロー」を含めて WE DO 免除を維持）
    const pairTpoLabel = pairContext.rule ? `${pairContext.rule.tpoLabel}（往復: ${pairContext.summary}。${pairContext.rule.length}）` : null;
    console.info("[turn-pair]", JSON.stringify({ staff: lastStaffTurn.kind, customer: customerResponse.kind, secondary: customerResponse.secondary, object: customerResponse.object, ruleId: pairContext.ruleId, precedence: pairContext.rule?.precedence ?? null }));

    // ── 感謝返しの具体アクションを直前スタッフ発言から決定論で1つ選ぶ（LLM に選ばせない）──
    const gratitudeActionHint: string = (() => {
      // 2026-09-26 竹内「ここの部分改善する根本的に」（穴1: 約束の言い直し）:
      //   直前のこちらが確認・連絡・見積の約束を「〜次第」「明日」の待ちの形で言い終えている時は、その文を外してから次の一手を選ぶ
      //   （旧: 「管理会社」「確認」の語で「{対象}確認出来次第ご連絡させて頂きます！！」を必須のように渡し、20分前の約束を言い直させた）。
      //   実送信（90日）: 待ちの形の約束→短い了承→手打ち の82%が約束を書かず受けだけ（done-state.findWaitFormPromises の説明）
      const waitForm = withoutWaitFormPromises(tpoLatestStaffText);
      const s = waitForm.text;
      // 決まった内覧への短い了承は、決まっている日付で受ける（旧: 「当日は現地にてお待ちしております」＋シンプル締めの「〇日何卒」が別々に来ていた）
      if (viewingScheduled.scheduled && isWholeShortAck(intentMessage))
        return `「${viewingAckLine(ledger.facts.viewingAppointment)}」（内覧は決まっている。新しい日程・「ご都合よろしいお日にちに」「詳細はご連絡」は書かない）`;
      // 2026-09-11 統合設計（経路E5/B）: ピックアップ約束の復唱は台帳に未履行約束がある時だけ（台帳有効時）。顧客名はスロットで埋める
      const pickupOpen = ledgerPickupOpenForLabel !== false;
      if (pickupOpen && /ピックアップ/.test(s) && /(お送り|送らせて|お届け|送付)/.test(s) && !/ご査収/.test(s))
        return "「ピックアップ出来次第お送りさせて頂きます！！」（ピックアップは約束済み。条件列挙・初期費用割引文の再掲禁止）";
      if (/ご査収|お送りしました|お送りさせて頂きました|お送りいたしました|添付/.test(s))
        return pickupOpen
          ? `「お手隙の際にご査収ください😌！！」＋「${fillNameSlot("私の方でも{name}にオススメできるお部屋ピックアップ出来次第お送りさせて頂きます！！", customerName ?? "")}」（主語はスタッフ。「確認でき次第ご連絡」は主語混乱のため禁止）`
          : "「お手隙の際にご査収ください😌！！」（主語はスタッフ。「確認でき次第ご連絡」は主語混乱のため禁止。台帳に無いピックアップ約束を新たに書かない）";
      // 待ちの形で確認・連絡を言い終えている時は、残りの報告の文（「管理会社より…受理とのご連絡がございました」）の語で確認の約束を復唱させない（8d8c04b0 型）
      if (!waitForm.removed.some((w) => w.kind !== "見積") && /管理会社|オーナー|交渉|空室確認|募集状況|確認(?:して|させて|いたし)/.test(s)) {
        // G26（2026-09-08 Fable5）: 確認対象を必ずリテラルで書く（対象の無い「確認出来次第ご連絡」は創作約束として final-check で block）
        const obj = findConfirmObject(s) ?? (/交渉/.test(s) ? "費用・条件交渉の可否" : "募集状況");
        return `「${obj}確認出来次第ご連絡させて頂きます！！」（確認対象「${obj}」を必ず書く。「すぐに」禁止）`;
      }
      if (/見積|御見積|初期費用/.test(s))
        return "「気になる点等ございましたらいつでもお気軽にご連絡ください！！」（「ご検討の程」の再掲は絶対禁止）";
      // 2026-09-16 竹内（YUYA 事例）: 内覧当日の送り出し（「お気をつけてお越し下さい」）の後のお礼に
      //   「明日以降も気になる点等…」と書いていた。送り出しの後は日付に触れず現地で待つ形で受ける
      //   （この場面はブレインが AIX【挨拶（内覧後）】をセットして自動の下書きを止める。手動生成の時の保険）
      // 2026-10-18 弱い所B-1: 「現地にてお待ち」は内覧が決まっている時だけ（語があるだけでは出さない＝作り話の元・done-state.viewingWaitAckAllowed）
      const viewingFixedForAck = viewingWaitAckAllowed({
        flowConfirmed: viewingConfirmedForGen, flowStage: ledger.facts.viewingFlow?.stage ?? null, scheduled: viewingScheduled.scheduled,
      });
      if (viewingFixedForAck && /お気をつけて|お越し(?:ください|下さい)/.test(s))
        return "「当日は現地にてお待ちしております！！」（日付の語は書かない。内覧は本日）";
      if (viewingFixedForAck && /内覧|内見|ご案内|待ち合わせ/.test(s))
        return "「当日は現地にてお待ちしております！！」（日時または場所を1つだけ復唱）";
      if (!viewingFixedForAck && /内覧|内見|ご案内|待ち合わせ/.test(s))
        console.info("[viewing-ack-unconfirmed]", JSON.stringify({ conversationId, stage: ledger.facts.viewingFlow?.stage ?? null }));
      if (waitForm.removed.length) return WAIT_FORM_ACK_HINT;
      return "「気になる点等出てきましたらいつでもお気軽にご連絡ください！！」";
    })();
    // ── 2026-09-09 Fable5 みく事例: 締め verdict（断り＞成果物＞日程＞検討中＞質問＞セル指定＞具体宣言あり節目）。生成前は「宣言はこれから書く」前提の予測 ──
    //   旧 conditionDirection は3行目を「ピックアップ出来次第…何卒」に固定し「全力でサポート」を禁止語にしていた（正解の伴走締めを構造的に出せず、LLM が禁止された締めの穴をヘッジ文で埋めていた）
    const closerVerdict: CloserVerdict = resolveCloser(
      pairContext,
      predictCloserSignals({ aixSourceText: aixSourceMessage }),
      { customerName: customerName ?? "", isFirstContact: isFirstEverReplyFromMsgs, asksCustomerTask: false, ledger: ledgerForCtx },
    );
    console.info("[closer]", JSON.stringify({ closer: closerVerdict.closer, nanisotsu: closerVerdict.nanisotsu, reason: closerVerdict.reason }));
    // ── 条件提示の方向性（抽出値をリテラル埋め込み・3〜4行構成固定。締めは closerVerdict のリテラル）──
    const conditionDirection: string = (() => {
      const areaTxt = conditionDetail.areas.length ? conditionDetail.areas.join("・") : "（顧客文中のエリア名をそのまま）";
      const rentTxt = conditionDetail.rent ?? "（顧客文中の家賃表記をそのまま）";
      const answerFirst = conditionDetail.hasRequest ? "顧客の質問・依頼が併記されているので、2行目の前に1文で直接回答すること。" : "";
      const closerLines = closerVerdict.text ? closerVerdict.text.split("\n") : [];
      const line3 = closerLines[0] ? `3行目「${closerLines[0]}」（単独行）。` : "3行目は行動宣言で終える（追加締めなし）。";
      const line4 = closerLines[1] ? `4行目「${closerLines[1]}」。` : "";
      return `条件提示（エリア=${areaTxt} / 家賃=${rentTxt}）。3〜4行構成で100〜180字。` +
        `1行目「かしこまりました！！」（単独行）。${answerFirst}` +
        `2行目：「${areaTxt}周辺全域から${rentTxt}」＋顧客が書いた付帯条件（間取り・徒歩分・築年・設備・管理費込 等）を原文の語で列挙して（${CONDITION_ECHO_STYLE_NOTE}）「〇〇さんにオススメできるお部屋ピックアップしてお送りさせて頂きます！！」。` + // 2026-10-01 竹内: 「原文の語のまま」をやめ、スタッフの手直しの形に（condition-echo-polish.ts）
        line3 + line4 +
        `禁止：2行目の具体宣言の代わりに「ご条件に合ったお部屋」「全力でサポート」「お探しします」等の抽象語だけで済ませること（3行目の締めとしての伴走宣言は必須）／「新着あれば」「日々更新」等の受け身文／「本日中」「なるべく早く」等の時間約束／足りない条件の聞き返し（まず送る）／「〜をご希望ですね」の単体確認文／条件の実現可能性への言及（難しい・厳しい・少ない・可能性・かもしれません）／条件緩和・代替案の先回り提案（条件を1つ変えた場合・優先順位・妥協・〇〇未満まで広げる）／顧客の自己ヘッジ「難しいと思う」「あれば教えて」の復唱。エリア名と家賃表記は必ず原文どおり本文に埋め込むこと`;
    })();
    const effectiveReplyDirection: string | null = (() => {
      if (checkAnsweredFollowUp) return aixDone?.checkAllUnavailable
        ? unavailableAckClose().followUp
        : `確認結果は直前の AIX で送り済み（この返信は続きの1通）。確認の約束・結果（募集中・募集終了）の繰り返しを書かず、次の一手を1文だけ添える（例:「${AIX_ACTION_REPLY_DIRECTION.property_check_result.weDo}」）。20〜80字`;
      if (isConditionPresented) return conditionDirection;
      if (isViewingCancel) return "内覧キャンセルの受け止め（50〜100字）。開口語は「かしこまりました！！」（単独行）。謝罪・残念語禁止。「またご都合の良い日がございましたらいつでもお申し付けください」の1文で別日を軽く開放するのみ。物件追加提案・申込誘導禁止";
      if (negativeDetail.kind === "withdrawal") return "顧客自身の断り・キャンセルの受け止め（50〜110字）。開口語は「かしこまりました！！」（単独行）。2行目「またお部屋探しの際はいつでもお気軽にご連絡ください😊！！」で扉を開け、3行目「この度はありがとうございました！！」で締める。謝罪禁止・「申し訳ございません」「残念ながら」等のネガティブ語禁止・引き留め提案（他にもオススメ〜）禁止・「かしこまりました！！」単独終了禁止";
      if (negativeDetail.kind === "staff_report") return "否決・募集終了報告への短い了承に対する受け止め（50〜110字）。開口語は「はい！！」（感謝・了承に「かしこまりました」は使わない）。2行目は顧客名先頭のサポート継続宣言（「〇〇さんにご満足頂けるお部屋が見つかるまでお部屋探し継続し全力でサポートさせて頂きます😌！！」）。3行目に次の一手を1文（別保証会社でご案内可能なお部屋／新着ピックアップ出来次第お送り）。謝罪・「残念ながら」禁止・会話終了の受け身締め禁止";
      // G10（2026-09-08 Fable5）: 顧客の現住居の退去・引越し時期報告は離脱ではなく入居時期情報。復唱＋逆算した入居時期の確認→探索継続
      if (moveOutSubject === "current_home" && !isConditionPresented && !isConditionChangeRequest)
        return "入居時期情報（お客様ご自身の現住居の退去・引越し時期の報告。探索継続）。開口語「かしこまりました！！」（単独行）→退去時期を復唱して逆算した入居時期を1文で確認（例「〇月末ご退去との事ですので〇月ご入居に向けて」）→ピックアップ宣言 or 未取得条件のヒアリング1問。会話終了・お礼締め・「またお部屋探しの際は」・謝罪禁止。60〜120字";
      // 2026-09-15 竹内（ゆうこ事例）「AIX から送る費用についての項目となるから適当なこと言わないため」:
      //   ブレインが 初期費用について／初期費用を説明 を選んだ時は、往復文脈の「質問に事実で直接回答」（ANY_QUESTION 等）より AIX の方向性を先に採る
      //   （旧: 往復文脈が先に決まり、本文が見積書を見ずに「家賃・管理費に加え敷金礼金等含む総額」と中身を説明した）
      // 2026-09-15 竹内（H 事例）: 電話をかける も同じ（「お電話では無理でしょうか？」に本文で電話番号・折り返しの時刻を作らない）
      if (effectiveAction === "cost_breakdown" || effectiveAction === "cost_explain" || effectiveAction === "phone_call" || effectiveAction === "guarantor_info") {
        const d = AIX_ACTION_REPLY_DIRECTION[effectiveAction];
        if (d) return `${d.direction}。WE DO例:「${d.weDo}」。禁止: ${d.forbid}`;
      }
      // 2026-09-09 Fable5 往復文脈: override_wait セル（懸念・持込予告・質問・条件変更）は待ち系TPO・AIX action より先に確定
      if (pairContext.rule?.precedence === "override_wait" && pairDirection) return pairDirection;
      if (isTemporaryLeaveMsg) { holdNaInDirection = !!holdNaSuffix; return "顧客が今は確認できない・後で連絡すると伝えている。30〜60字の超短文で受け取り、待ちの姿勢を示す。開口語は「はい😊！！」（単独行）一択。「承知いたしました」「ご連絡お待ちくださいませ」禁止。この場面では具体アクション宣言は不要（何も宣言しない）。物件追加・内見誘導・条件ヒアリング・長文説明は一切禁止" + holdNaSuffix; }
      if (isThinkingMsg) holdNaInDirection = !!holdNaSuffix;
      if (isThinkingMsg) return (consideringCloseOn ? consideringDirectionFor({
        afterEstimateOrCheck: consideringAfterEstimateOrCheck,
        afterPropertyDetails: consideringAfterDetails,
        // 2026-10-18 竹内さん 10/16: 家族と相談の番は目安を足さずいつもの締めで簡単に（FAMILY_CONSULT_SIMPLE=off で旧）
        familyConsult: hesitationKindOf(intentMessage)?.kind === "家族・同居人に相談",
      }) : consideringDoorOn
        // 2026-10-07 3巡目: 検討中の決まりを1か所に（reply-scene.ts CONSIDERING_*）。扉の1文は許可・必須ではない・禁止は催促だけ
        ? `検討中の待ちフェーズ。70〜130字の短返し。開口語は「はい😊！！」（単独行）。①「ごゆっくりご検討頂けますと幸いです！！」（命令形「ごゆっくりご検討ください」は不可）②直前に物件・御見積書を送っている時は扉の1文を置いてよい（今ご内覧頂ける部屋＝「${CONSIDERING_DOOR_LINES.viewing}」／まだ内覧できない・御見積書の後・他の申込あり＝「${CONSIDERING_DOOR_LINES.apply}」。【訴求のタイミング】の材料があればその種類）③気になる点出てきましたらいつでもお気軽にご連絡ください。扉の1文は申込誘導に当たらない。禁止は「かしこまりました！！」単独終了・申込の催促（お申込いかがでしょうか・お早めに）・希少性煽り（人気のため早めに）・物件追加提案・「ご検討の程よろしく」の再掲`
        : "検討中の待ちフェーズ。70〜130字の短返し。開口語は「はい😊！！」（単独行）。①「ごゆっくりご検討頂けますと幸いです！！」（命令形「ごゆっくりご検討ください」は不可）②直前送付物への次ステップ1文（「お気に召されましたらご内覧頂けます／お申込しお部屋抑えさせて頂きます」）は必ず入れる③気になる点出てきましたらいつでもお気軽にご連絡ください。「かしこまりました！！」単独終了・申込誘導・希少性煽り（人気のため早めに）・物件追加提案・「ご検討の程よろしく」の再掲は絶対禁止") + holdNaSuffix;
      if (isPostStrongRecommendation) return "強推し直後の了承。開口語は「はい😊！！」一択（「かしこまりました」「承知いたしました」禁止）。①感謝を1行で受け取る②直前に推薦したお部屋（物件名は書かず「先ほどのお部屋」。2026-09-11 竹内方針2）をお手隙の際にごゆっくりご確認いただく旨1文③ご内覧・ご不明点はいつでもお申し付けくださいの開放1文④締め。合計50〜110字。他物件の募集確認・新規ピックアップ宣言・別物件の提案・申込誘導・「ご検討の程よろしくお願いします」の再掲は絶対禁止。顧客が「見てみます」（未来形）なら「ご覧頂きありがとう」等の既読扱いも禁止";
      if (isGratitudeReplyTPO) return `感謝を1行で受け取り、次のアクション文を1つだけ添える: ${gratitudeActionHint}。合計40〜130字。開口語は「はい😊！！」（単独行）一択（「かしこまりました」「承知いたしました」禁止）。締めは「何卒よろしくお願い致します！！」。上記以外のアクション・予告のみの進捗テンプレ・条件の再ヒアリング・情報追加は絶対禁止`;
      // A-13: 不安対応（applying より先に評価。謝罪は「ご不安にさせてしまい申し訳ございません」の1文のみ許可）
      if (isAnxietyMsg) return "不安対応（100〜150字）。開口語は「はい😊！！」または受け止め1文から。①不安を1文で受け止める（謝罪が必要な場合のみ「ご不安にさせてしまい申し訳ございません」の1文まで）②具体的な安心材料を1つだけ添える（保証会社通過までキャンセル料なし／独立系保証会社で再審査可／審査2〜3営業日〜1週間程 等・履歴にある事実のみ）③次アクション1文。「大丈夫ですよ」「ご安心ください」の根拠なし安心づけ禁止";
      // 2026-09-09 Fable5 往復文脈: after_wait セル（内覧受諾・検討中・回答受領・了承）は AIX action より先（brain の正しい reply_direction が L3735 で action に負けて捨てられていた）
      if (pairContext.rule && pairDirection) {
        // 2026-12-23 W2 HOLD_BRAIN_MOVE_FIRST: 検討中の4型でブレインの方向に約束の一手がある番だけ、ブレインの方向を主に（印は下で hold_brain_move_first）
        const hm = holdMovePair ? buildPairDirection(holdMovePair, { brainReplyDirection: brainDirForGen(brainStrategy?.reply_direction), brainFresh: brainLocalFresh, strategy: brainStrategy, brainFirst: true, mark: false }) : null;
        if (hm) { holdMoveInDirection = true; return hm; }
        return pairDirection;
      }
      // A-7 / S-3: brain action が有効（fresh）なら顧客向け方向性に変換して採用（スタッフ操作文は注入しない）
      if (effectiveAction && aixReplyDirectionFor(effectiveAction)) {
        const d = aixReplyDirectionFor(effectiveAction);
        return `${d.direction}。WE DO例:「${d.weDo}」。禁止: ${d.forbid}`;
      }
      // S-3: reply_direction は message-local。fresh の時のみ採用し、stale なら state 別フォールバックへ
      if (brainFreshForMessage && !isCachedMeta && brainMeta?.reply_direction) return brainDirForGen(brainMeta.reply_direction);
      // 2026-09-10 Fable5 Sさん事例（原因D）: T3（suggested_aix_meta=null）でも last_brain_meta の
      //   conversation-scope な reply_direction は「会話全体の方針」として使える（1メッセージ古くても壊れない）。
      //   brain-sweep が「5分以内に補填する」というコメントは実測 899/900 失敗で虚偽だった。
      if (brainStrategySource === "last_brain_meta" && brainStrategy?.reply_direction) {
        // 2026-10-20 竹内さん（設計知見 P1 54ec8c71・すれ違い）: 残っている判断が今のお客様の発言より前の発言を見た物なら、
        //   その方針は前の発言（前の依頼・質問）に向けた物＝最新の発言が依頼を変えた・取り消した時は最新を主にする旨を添える
        //   （10/19 21:11 の作り直しは「すみません他お願いします」に、前の発言の判断「募集状況を確認する約束」が方針として渡っていた）。
        //   戻す BRAIN_LATEST_SUPERSEDES=off
        const lastAnalyzedTs = typeof brainGate?.lastMeta?.analyzed_msg_ts === "string" ? (brainGate.lastMeta.analyzed_msg_ts as string) : null;
        const lastMetaOlder = (process.env.BRAIN_LATEST_SUPERSEDES ?? "").toLowerCase() !== "off" && !!lastAnalyzedTs && !!lastCustomerMsgAt
          && Date.parse(lastAnalyzedTs) < Date.parse(lastCustomerMsgAt) - 1000;
        if (lastMetaOlder) {
          return `${brainDirForGen(brainStrategy.reply_direction)}（※この方針は前のお客様の発言を分析した時の物。今回のお客様の最新の発言が前の依頼・質問を変える・取り消す・別の物を頼む時は、最新の発言の依頼を主に返し、前の質問への答えを書かない）`;
        }
        return `${brainDirForGen(brainStrategy.reply_direction)}（※直近の分析結果に基づく会話全体の方針。今回のメッセージの中身は本文から読み取ること）`;
      }
      // A-4: state 別フォールバック（固定文「WE DO宣言を1文添える」の廃止）
      return STATE_FALLBACK_DIRECTION[phaseGuideKey] ?? null;
    })();
    if (holdMoveInDirection) { noteWriterMark("hold_brain_move_first"); console.info("[hold-brain-move-first]", JSON.stringify({ conversationId, ruleId: pairContext.ruleId, moves: holdMoveFirst.moves })); }
    const effectiveKeyTopicsRaw: string[] = (() => {
      // S-3: key_topics も message-local。stale/cached では採用しない
      // 2026-09-30（みことさん事例）: 「10/2（金）13:00〜16:00の内覧日確定」を必須の話題にすると、未確定の内覧を決まった予定として書く。
      //   待ち合わせ未案内の時は、内覧の日時・確定の話題を必須から外す（ブレインの判断そのものは保存済みのまま）
      const freshTopics = (brainFreshForMessage && !isCachedMeta ? (brainMeta?.key_topics ?? []) : [])
        .filter((t) => viewingConfirmedForGen || !isViewingFixTopic(t));
      if (isConditionPresented) {
        return freshTopics.length > 0 ? freshTopics : ["エリア・家賃条件を受け取り即ピックアップ宣言"];
      }
      if (checkAnsweredFollowUp) return []; // 2026-09-26（穴2）: 答え終えた質問への「直接回答 or 確認宣言」を必須にしない
      // 初期費用について／初期費用を説明の時は、往復文脈の必須要素（質問への直接回答）を入れない（中身は AIX で送る）
      if (effectiveAction === "cost_breakdown" || effectiveAction === "cost_explain" || effectiveAction === "phone_call" || effectiveAction === "guarantor_info") return [];
      // 2026-09-09 Fable5 往復文脈: セルの必須要素を「必ず含める内容」に（final-check PAIR_ELEMENT_MISSING と同名）
      // 2026-09-21 竹内「ブレインが勝つようにする」: ブレインが避けろと言った要素は必須から外す
      if (pairContext.rule) return resolveMustInclude(pairContext, { strategy: brainStrategy, brainFresh: brainLocalFresh }).active.map((m) => m.label);
      if (isNegativeContext) return [];
      if (isTemporaryLeaveMsg) return [];
      if (isThinkingMsg) return [];
      if (isPostStrongRecommendation) return []; // 待ちフェーズ：余計なアクションを足さない
      if (isGratitudeReplyTPO) return freshTopics.slice(0, 1);
      return freshTopics;
    })();
    // 2026-12-13 作業員W4（竹内さんの決め 1ce03414「答えるだけの番は約束を付けないのが基本」・REPLY_NO_UNASKED_PROMISE 既定 off）: 答えるだけ・聞き返すだけの番は、頼まれていない約束（ピックアップ・見積）の話題を必ず含める内容から外し・本質の約束の依頼を答えに戻し・書き手に但し書きを1行渡す（app/lib/no-unasked-promise.ts）
    const noUnasked = noUnaskedPromiseForWriter({ on: noUnaskedPromiseOn() && !isFollowUp && !isTemplateOptimize, topics: effectiveKeyTopicsRaw, turnContract, input: noUnaskedInput, conversationId });
    // 2026-12-15 作業員W4（竹内さんの決め b1aa3683→12/24 c51dda3e の②・VIEWING_ADD_SENT_DIRECT 既定 off）: 決まった内覧に送った物件を足したい番は「一緒にご案内」と即答（確認の約束・聞き返しにしない・当の物件を NG の名簿から外す）
    // 2026-12-24 作業員W1（竹内さんの決め ba80c252・台帳 #1626）: 即答はその日に空きが分かる部屋（今日送った・今日確かめて募集中）だけ。それ以外は話題・turn_contract を触らず但し書きだけ（確かめてから AIX【物件確認した】）。
    //   今日＝お客様の番の時刻（lastCustomerMsgAt）の日本の暦日。当たった名前はどちらの時も NG の名簿から外す
    const viewAdd = viewingAddSentForWriter({ on: viewingAddSentOn() && !isFollowUp && !isTemplateOptimize, topics: noUnasked.topics, turnContract, input: { customerText: customerMsgUnits.join("\n") || (message ?? ""), sentNames: sentOrReportedNames(ledger), viewingConfirmed: !!(ledger.facts.viewingFlow ? ledger.facts.viewingFlow.confirmed : (ledger.facts.viewingAppointment || ledger.facts.viewingDeclared)), viewingStage: ledger.facts.viewingFlow?.stage ?? null, postApply: postApplyConversation, sent: sentOrReportedInfo(ledger), refAt: lastCustomerMsgAt }, conversationId });
    const effectiveKeyTopics: string[] = viewAdd.topics;
    const effectiveAvoidTopicsBase: string[] = (() => {
      // 2026-09-13 監査 抜け3: avoid_topics の多くは「その分析時点の最新発言」で決まる（例: 費用の質問が無い時だけ「見積書・初期費用」）。
      //   古い判断・省略の avoid_topics で今回の費用の質問を封じない（完全一致の除外では「おいくらですか」→「初期費用」を外せない）。
      //   会話全体で変わらない「来阪」だけ残す
      const rawBase = brainMeta?.avoid_topics ?? [];
      const base = brainLocalFresh ? rawBase : rawBase.filter((t) => t === "来阪");
      if (isConditionPresented) return [...new Set([...base, "条件の再ヒアリング", "見積提案", "申込誘導", "内見誘導", "抽象的なサポート宣言"])];
      if (isViewingCancel) return [...new Set([...base, "物件提案", "見積提案", "申込誘導", "謝罪"])];
      if (negativeDetail.kind === "withdrawal") return [...new Set([...base, "物件提案", "見積提案", "申込誘導", "引き留め", "謝罪"])];
      if (negativeDetail.kind === "staff_report") return [...new Set([...base, "見積提案", "申込誘導", "謝罪"])];
      // 両方 true（「出先なので後ほど検討します」）は thinking の禁止セットも和集合にする
      if (isTemporaryLeaveMsg) return [...new Set([...base, "物件提案", "見積提案", "申込誘導", "条件ヒアリング", "詳細説明", ...(isThinkingMsg ? ["希少性煽り", "内見誘導", "物件追加提案"] : [])])];
      // 2026-10-07 3巡目（竹内さん「２ 大丈夫」）: 検討中の番は「申込誘導・内見誘導」を避けると扉の1文まで消えていた → 催促・日程の打診だけを避ける（reply-scene.consideringAvoidTopics・REPLY_CONSIDERING_DOOR=off で戻す）
      if (isThinkingMsg) return consideringCloseOn && !consideringAfterEstimateOrCheck && !consideringAfterDetails ? [...new Set([...base, ...CONSIDERING_CLOSE_AVOID, "条件ヒアリング", "検討依頼の繰り返し"])] : consideringAvoidTopics([...base, "申込誘導", "希少性煽り", "内見誘導", "物件追加提案", "条件ヒアリング", "検討依頼の繰り返し"], consideringDoorOn);
      if (isPostStrongRecommendation) return [...new Set([...base, "他物件の募集状況確認", "新規物件ピックアップ", "別物件の提案", "申込誘導", "検討依頼の繰り返し", "初期費用割引の再掲"])];
      if (isGratitudeReplyTPO) return [...new Set([...base, "検討依頼の繰り返し", "中身のない進捗テンプレ", "条件の再ヒアリング"])];
      // A-3: brain action=follow_up 経由の「検討中フォロー」ラベル（tpoNoteForLLM 後段）にも isThinkingMsg と同じ禁止セットを乗せる
      //      S-3: followup_revive は effectiveAction で常に null に落ちるため、ラベル側と同じく rawAction ではなく「検討中フォロー」条件（isThinkingMsg）で担保する
      return base;
    })();
    // 2026-09-09 Fable5 往復文脈: セルの禁止事項（mustNot）を和集合
    const effectiveAvoidTopics: string[] = pairContext.rule
      ? [...new Set([...effectiveAvoidTopicsBase, ...((holdMoveInDirection ? holdMovePair?.rule : null) ?? pairContext.rule).mustNot])] // 2026-12-23 W2: HOLD_BRAIN_MOVE_FIRST の番は一手とぶつかる型の禁止を外した物
      : effectiveAvoidTopicsBase;
    // 顧客が最新メッセージで自ら言及した語は avoid_topics から除外
    // （stale brain_meta の avoid_topics が現在の質問を封じる逆転を防ぐ）
    // 2026-09-09 Fable5: 往復セルの必須要素と衝突する avoid（ES_WILL_SEND で brain avoid_topics「見積書」が必須要素「御見積書とあわせて」と衝突）も除外
    // 2026-09-10 Fable5 みく事例: 部分文字列一致 → 意味クラス一致（「新規物件ピックアップ」と「再ピックアップ宣言」を衝突と認識する）
    // ─── 2026-09-21 竹内「ブレインが勝つようにする」───
    //   旧: セルの必須要素とぶつかる avoid を**削って**いた（セルが勝つ）。
    //       ブレインが「今回は費用の話をしない」と決めても、表が押し通していた。
    //   新: avoid は削らない。ぶつかった**必須要素の方を落とす**（resolveMustInclude）。
    //   実測（scripts/audit-brain-avoid-vs-sent.ts・直近60日）: ブレインが避けろと言った話題を
    //     スタッフが実際に書いたのは 3/26 = 11.5%（estimate 0% / apply 0% / viewing 16.7% / initial_cost 22.2%）
    //     ＝ ブレインの判断は実送信と合っている。
    //   戻す時は BRAIN_WINS_CELL=off
    const brainWins = brainWinsCell();
    const activeAvoidTopics = effectiveAvoidTopics.filter(t =>
      !intentMessage.includes(t) && (brainWins !== "off" || !avoidConflictsWithCell(pairContext, t))
    );
    // TPO場面をLLMに明示（fetchKnowledge内のtpoLabelはRAGのみに使われLLMには届かないため、ここで場面を伝える）
    const tpoNoteForLLM: string | null = (() => {
      if (isConditionPresented) return "条件提示（顧客がエリア・家賃条件を提示。かしこまりました！！→条件を行動宣言に埋め込み→即ピックアップ宣言の3行。100〜180字）";
      // 2026-09-09 Fable5 往復文脈: override_wait セル（提案後の懸念／提案後の検討・持込予告／質問回答／条件変更）は待ち系ラベルより先
      //   ラベルは WAIT_TPO_RE 非該当語のみ（final-check の WE DO 免除を受けない）
      if (pairContext.rule?.precedence === "override_wait" && pairTpoLabel) return pairTpoLabel;
      // G10（2026-09-08 Fable5）: 現住居の退去・引越し時期の報告は入居時期情報（探索継続）。effectiveReplyDirection の同名分岐と対
      if (moveOutSubject === "current_home" && !isConditionPresented && !isConditionChangeRequest && negativeDetail.kind === null) return "入居時期情報（現住居の退去・引越し時期の報告。探索継続）";
      if (isViewingCancel) return "内覧キャンセル（別日開放のみ。物件追加・申込誘導禁止。50〜100字）";
      if (isNegativeContext) return negativeDetail.kind === "withdrawal"
        ? "ネガ文脈（顧客自身の断り・キャンセル。開口語「かしこまりました！！」→扉を開ける1文→お礼で締め。引き留め禁止）"
        : "ネガ文脈（否決・募集終了報告への短い了承。開口語「はい！！」→顧客名先頭のサポート継続宣言→次の一手1文。謝罪禁止）";
      if (isTemporaryLeaveMsg) return "一時保留（顧客が今は確認できない・後で連絡すると宣言。30〜60字の超短返しのみ。「承知いたしました」絶対禁止）";
      if (isThinkingMsg) return consideringCloseOn ? "検討中フォロー（誘わず閉じる・扉の1文も書かない・竹内さん 10/08）" : consideringDoorOn
        ? "検討中フォロー（顧客がまだ迷っている・判断保留。急かさない。申込の催促・希少性煽りは禁止・「お気に召されましたら…」の扉の1文は可。70〜120字）"
        : "検討中フォロー（顧客がまだ迷っている・判断保留。急かさない。申込誘導・希少性煽り絶対禁止。70〜120字）";
      if (isPostStrongRecommendation) return "強推し直後の了承（1件に絞って推薦済み・顧客が確認/了承中の待ちフェーズ。再ピックアップ宣言・別物件提案は絶対禁止。開口語「はい😊！！」）";
      // 2026-09-08 語彙セマンティクス: 直前スタッフ約束が検出できる短い了承は「短い了承（約束の復唱）」場面に固定
      //（buildGenerationMessages の promiseEchoNote / final-check の WAIT_TPO_RE・GRATITUDE_OPENING と同名）
      // A-6（G-5）: ラベル条件と promiseEchoNote の条件を同一述語 shortAckPromise に統一。
      //   pickupPromiseAckNote / estimatePromiseAckNote が出る場面（ピックアップ約束済み・見積約束済み）は promiseEchoNote が出ないためラベルを「感謝返し」に落とす
      // 2026-12-13 作業員W1（VIEWING_ACK_DATE_CLOSE・既定 off）: 決まった内覧がこれからの了承は、短い了承・感謝返しより先（旧は「感謝返し・はい😊！！一択」が先に決まり日付が落ちた）
      if (viewingAckDateClose) return viewingAckTpoLabel(viewingAckDateClose);
      if (shortAckPromise && !staffPromisedPickupForLabel && !estimatePromised) return "短い了承（直前スタッフ約束への了承。開口語「はい😊！！」→直前約束の復唱WE DO 1文→締め。約束に無い業務語彙（撮影・ご査収・内覧日程）を持ち出さない。40〜90字）";
      if (isGratitudeReplyTPO) return "感謝返し（短い了承・感謝メッセージ。開口語「はい😊！！」一択）";
      // A-13（B-6）: 不安対応は applying / brain action ラベルより先に評価（applying 中の「審査落ちたら…」が「申込後説明」に落ちていた）
      if (isAnxietyMsg) return "不安対応（顧客が審査・費用・手続きに不安。まず不安を受け止め、具体的な安心材料を1つだけ添える。100〜150字以内。「大丈夫ですよ」の軽い返しは避ける。謝罪は「ご不安にさせてしまい申し訳ございません」の1文のみ可）";
      // S-3: action は effectiveAction（鮮度ゲート済み）のみ参照。stale action から「内覧調整」「申込打診」ラベルが立たない
      const a = effectiveAction ?? "";
      // A-4: applying は「短い了承」→「申込後説明（本文付き）」の順
      if (phaseGuideKey === "applying") {
        if (isGratitudeReplyTPO) return "短い了承（applying。開口語「はい😊！！」＋履歴にある直近約束（審査結果連絡/書類確認/契約案内）の復唱1文＋締め。40〜90字）";
        return "申込後説明（申込・審査・契約手続き中。書類受領／審査進捗／契約案内のいずれかに直接回答し、別物件提案・再ピックアップ・条件ヒアリング・内覧提案は書かない。60〜150字）";
      }
      // 2026-09-09 Fable5 往復文脈: after_wait セル（内覧調整／検討中フォロー／申込打診／顧客回答の受領 等）は AIX action 由来の4文字ラベルより先
      if (pairContext.rule && pairTpoLabel) return pairTpoLabel;
      if (a === "viewing_invite" || a === "meeting_place") return "内覧調整";
      if (a === "application_push") return "申込打診";
      // 2026-09-09 Fable5: substance.has=false の純粋了承のみ到達するので骨格を持たせる（旧「物件送付後」4文字ラベルは骨格指示ゼロだった）
      if (a === "property_send" || a === "property_recommendation")
        return "物件送付後の了承（開口語「はい😊！！」→直前送付物件をごゆっくりご確認いただく1文→ご不明点・ご内覧はいつでもお申し付けください→締め。40〜100字。「かしこまりました」単独終了不可）";
      if (a === "estimate_sheet") return "費用説明";
      // 内見フェーズ専用TPO（修正率91.3%の原因: viewingに対応するTPO分岐がなかった。S-2 で phaseGuideKey=viewing が到達可能に）
      const msg2 = message ?? "";
      if (phaseGuideKey === "viewing") {
        const isPostView = /どうでした|どうでしたか|気に入|気に入り|申込|決め|考え|いかが|ご感想|雰囲気/.test(msg2);
        if (isPostView) return "内見後クロージング（内見を終えた顧客への返信。感想を1文で聞き、気に入った場合は申込を自然に促す文を添える。100〜150字）";
        return "内見調整（日時・場所の確認・調整。顧客名先頭の簡潔な返し。30〜80字）";
      }
      if (phaseGuideKey === "closed_won") return "成約後サポート（質問に直接回答し「ご入居までしっかりサポートさせて頂きます」で締める。申込打診・ピックアップ・見積・内覧禁止。60〜120字）";
      // 2026-09-09 行動台帳: 「再度／改めて」は台帳に送付実績がある時だけ（ledgerRedo）
      if (phaseGuideKey === "closed_lost") return `失注後の再接触（「お世話になっております」→再連絡への感謝1文→${ledger.facts.redoAllowed ? "改めて" : ""}以前のご条件を基にしたピックアップ宣言→サポート継続宣言。初回挨拶・謝罪・フォーム再送禁止。80〜140字）`;
      // A-4: proposing で action が無い場合は「懸念→条件変換」「進捗催促対応」「商談継続」の3分岐
      if (phaseGuideKey === "proposing" && !a) {
        if (/狭い|暗い|遠い|古い|うるさい|微妙|ちょっと|イマイチ|いまいち|気になる点/.test(msg2) && !TPO_REQUEST_RE.test(msg2)) {
          return `懸念→条件変換（顧客の感想・懸念語を条件語に変換し「かしこまりました！！〇〇（変換後条件）のお部屋を中心に〇〇さんにオススメできるお部屋${ledger.facts.redoAllowed ? "再度" : ""}ピックアップしお送りさせて頂きます！！」。共感文だけの返信は不合格。80〜130字）`;
        }
        // G32: 進捗催促の判定は greeting.ts isProgressPushMessage と同名（了承のみは催促に数えない）
        if (!turnContract?.messagePlan && isProgressPushMessage(message, { isAckOnly: substance.isAckOnly })) { // 10/28 計画がある番は網 #4 の型を出さない
          return "進捗催促対応（「ご連絡遅くなり申し訳御座いません。」＋現状事実1文＋次アクション1文。100〜150字。「お待たせ致しました」「確認中です」禁止）";
        }
        // 2026-09-10 Fable5 Sさん事例: WE DO 候補に内覧のご案内提案を追加（STATE_FALLBACK_DIRECTION.proposing と同じ列挙＝四者同名）
        return "商談継続中の汎用返答。顧客の質問・要望を1文で受け止め、具体的な行動宣言を1つだけ添えて100〜150字で返す（次のいずれか1つ: ①内覧のご案内提案「よろしければ〇〇さんご都合よろしいお日にちにお部屋ご案内させて頂きます😌！！」＝具体的な候補日時は書かない（AIX【内覧日調整】専用）②募集状況の確認 ③御見積書の作成・送付 ④ご条件に合うお部屋のピックアップ ⑤費用の交渉（礼金・敷金・管理費・初期費用・仲介手数料のみ。お客様が費用について頼んだ・聞いた時だけ選ぶ。家賃・賃料の値下げ交渉はこちらから宣言しない））。抽象的な「確認します」禁止";
      }
      return null;
    })();

    // H7(Fable5) + AIX-META一元化(2026-08) + Step1廃止(2026-08):
    // brainMeta が唯一の戦略指示（＋message-local戦術）としてプロンプトに注入される。
    // AIX-META が存在する場合、buildGenerationMessages 側の closingNote（ai_summary由来の
    // フォールバック戦略）は注入されない（brainGuidanceNote 非空をシグナルとして抑制される）。
    const brainGuidanceNote = (() => {
      if (!brainMeta) return "";
      // 2026-09-12 竹内（KENYOU 事例）: 送付物件の一部を外した（探索継続）場面では、前回までの戦略（もう1件の内覧日確定・申込へ導く・
      //   customer_intent=decision・next_steps の内覧日3枠・template_hint 内覧日アポ）を注入しない。
      //   旧: 「フジパレスは無しで」が brain の再分析対象外で cached になり、1通前（住之江内覧可能でしょうか）の戦略が「最優先・返信末尾に1文」
      //   として入り「住之江…を中心に進めさせて頂きます」になった。1件を外した＝残りを選んだ、ではない。
      //   ヘッダーは「AIX-META戦略」のまま（補助メタにすると ai_summary 由来の closingNote／T3 フォールバック戦略が注入されるため）
      if (pairContext.customer.kind === "property_pass") {
        return [
          "【🧠 AIX-META戦略 — この場面の指示（送付物件の見送り・探索継続）】",
          `- お客様は送付物件のうち「${pairContext.customer.object ?? "1件"}」を外した。お部屋探しは続いている（断り・お別れではない）。お客様は残りの送付物件を選んだとは言っていない`,
          "- ⛔ 前回までの分析の戦略（残りの物件の内覧日の調整・内覧の確定・申込へ導く・「〜を中心に進めさせて頂きます」）はこの返信に使わない。返信の方向性と必須要素は【往復文脈】の指示に従う",
        ].join("\n");
      }
      // S-3: action は鮮度ゲート済みの effectiveAction を基準にする（stale action を「必須」として注入しない）
      const hasAction = !!effectiveAction;
      const hasStrategy = !!(brainMeta.closing_strategy || brainMeta.next_steps?.length);
      const hasExtendedFields = !!(
        brainMeta.reply_direction ||
        brainMeta.key_topics?.length ||
        brainMeta.avoid_topics?.length ||
        brainMeta.urgency_appropriate === false ||
        brainMeta.recommended_tone ||
        brainMeta.template_hint
      );
      // Step1移植: message-local戦術フィールド（鮮度ゲート通過時のみ発火）
      // 2026-09-09 Fable5 みく事例: 未探索（forbid_preemptive）の時は「条件を変えた場合の代替」型の質問を注入しない（brain が顧客の自己ヘッジを質問化していた）
      const RELAX_Q_RE = /条件を?(?:一つ|1つ|ひとつ|どれか)?変え|代替|緩め|難しい場合|優先/;
      const qsRaw = brainFreshForMessage ? (brainMeta.customer_questions ?? []) : [];
      const qs = hedge.allowance === "forbid_preemptive" ? qsRaw.filter((q) => !RELAX_Q_RE.test(q)) : qsRaw;
      const droppedRelaxQ = qsRaw.length !== qs.length;
      const hasTactical = brainFreshForMessage && !!(
        qs.length || brainMeta.repeated_concern || brainMeta.current_property || brainMeta.hesitancy_pattern || brainMeta.customer_intent || brainMeta.latent_intent
      );
      // H2(AIX-METAフル活用 2026-08): property_search_params は brain が property_customers +
      // sent_properties から構築した「この顧客だけの確定事実」。パターン検索（pgvector/DB）では
      // 原理的に供給不能な情報のため、ここがプロンプトへの唯一の供給路。
      // ng_properties（NG確定物件）はDB由来の安定事実だが、stale時は直近NG判定が欠落しうるため
      // message-localフィールドと同じ鮮度ゲートを適用する（古いリストでの「安全」誤認を防ぐ）。
      const psp = brainFreshForMessage ? (brainMeta.property_search_params ?? null) : null;
      const ngProps = (psp?.ng_properties ?? []).filter(p => p?.property_name);
      const hasCustomerFacts = !!(ngProps.length || psp?.preferences || psp?.ng_points);
      if (!hasAction && !hasStrategy && !hasExtendedFields && !hasTactical && !hasCustomerFacts) return "";
      // 実質戦略（action / reply_direction / key_topics / closing_strategy / next_steps）が無い場合は
      // 「補助メタ」ヘッダーにする → buildGenerationMessages 側の hasAixMetaStrategy が false になり
      // summaryNote 全文・closingNote・closingFallback が従来通り注入される（空箱が戦略を殺すバグの修正）
      const hasRealStrategy = hasAction || hasStrategy || (brainFreshForMessage && !isCachedMeta && (!!brainMeta.reply_direction || !!(brainMeta.key_topics?.length)));
      // enforcement_level を強制度文言に反映（型定義済みだが未使用だったフィールドの活用）
      const isRequired = brainMeta.enforcement_level === "required";
      const lines: string[] = [
        hasRealStrategy
          ? `【🧠 AIX-META戦略 — 唯一の戦略指示・最優先で従うこと（AIX-METAが全情報を統合した唯一の戦略指示。フェーズ別パターン・ai_summaryより上位。ハードゲート（内覧日時・見積・物件事実制約）のみこれより上位。強制度: ${isRequired ? "必須（以下の指示に例外なく従う）" : "推奨（原則従うが、顧客の最新メッセージへの応答として不自然になる場合のみ自然さを優先してよい）"}）】`
          : `【🧠 AIX-META補助メタ（戦略指示は未生成。以下は顧客状態の参考情報。返信の方向性は「場面と返信方針」ブロックとAI要約に従うこと）】`,
      ];
      // 2026-09-13 監査 抜け3: note は今回の発言への action（または LLM の自由文）から作る「今回の発言についての判定」。
      //   古い判断（T2）・分析の省略（cached）では action を「採用しない」と明記しているのに、同じ action のメモを「必須の WE DO 宣言」として入れていた（矛盾）
      //   AIX が無い時の note は「（参考）AIX【…】での対応が候補です。…」というスタッフ向けの操作メモ（brain-core の freeTextAixKey）。
      //   これを「必須の WE DO 宣言」にすると操作語が本文に混ざるため入れない（返信の方向は TPO・往復文脈が決める）
      const noteIsStaffReference = !effectiveAction && /^（参考）AIX【/.test(brainMeta.note ?? "");
      // 2026-09-22 竹内（𝓡さん事例）「引き続き新着物件が優先」: お客様が他のお部屋も見たいと言った回は、ブレインの note・戦略の WE DO を入れない
      //   （YUMA: 戦略の「詳細資料と割引済み初期費用見積を即送付」「募集状況も併せて回答」がそのまま本文に入った。行動宣言は 🔎 の引き続きのご紹介）
      const seeMoreTurn = customerAsksMoreListings(message);
      if (seeMoreTurn && (brainMeta.note || brainMeta.winning_pattern || brainMeta.closing_strategy)) lines.push("- 🏆 今回はお客様が他のお部屋も見たいと言っているので、戦略の WE DO 宣言は入れない（行動宣言は引き続きの新着物件のご紹介1文）");
      // 2026-10-07 竹内（uran.「どこを読み取る必要があるのか」）: お礼・了承だけの番で、こちらの直前の返事で話題が閉じていて物件の話でもない時は、
      //   ブレインの note・勝ちパターン・成約戦略の WE DO（会話全体の方針＝43日前の物件探し）を入れない。範囲は ack-topic-scope.ts（実送信: 範囲の中だけ 78%）
      //   AIX のテンプレート最適化・AIX の後の一言（isTemplateOptimize・aixSourceMessage）はスタッフが選んだ AIX の文なので当てない（物件オススメはお礼の後でも送る）
      const ackTopicNote = isTemplateOptimize || aixSourceMessage ? "" : buildAckTopicNote(ackTopicScopeFromRecent(recentMessages));
      if (ackTopicNote) lines.push(ackTopicNote);
      if (!seeMoreTurn && !ackTopicNote && !ackFollowForm && brainMeta.note && brainMeta.reply_mode !== 'aix' && brainLocalFresh && !noteIsStaffReference) {
        lines.push(`- 📌 スモラスタイル②WE DO宣言（必須・返信末尾に1文として明示する）: ${brainMeta.note} → このスタッフアクションをお客様向けに「私が〇〇させて頂きます！！」の形に言い換えて返信の最後の1文に含めること（例: 「明日管理会社に交渉させて頂きます！！」「ご希望のお部屋をピックアップしてお送りさせて頂きます！！」「お申込みでお部屋押さえさせて頂きます！！」）。ただしZ/F3/Yパターン等の短い締め返信では追加しない`);
      }
      // winning_pattern + closing_strategy の両方がある場合は1文のWE DO宣言に統合（二重宣言防止）
      // 2026-09-09 Fable5 みく事例: 未探索の時は brain 戦略から代替案・条件緩和の先回り節を剥がしてから注入（顧客⑧の自己ヘッジが closing_strategy に昇格していた）
      const wp = hedge.allowance === "forbid_preemptive" ? stripPreemptiveRelax(brainMeta.winning_pattern) : (brainMeta.winning_pattern ?? "");
      const cs = hedge.allowance === "forbid_preemptive" ? stripPreemptiveRelax(brainMeta.closing_strategy) : (brainMeta.closing_strategy ?? "");
      const relaxGuard = hedge.allowance === "forbid_preemptive" ? "（未探索のため代替案・条件緩和は宣言しない。WE DO はご希望条件そのままのピックアップ宣言1文）" : "";
      // 2026-09-20 竹内「AIX から返信する部分は AIX からスタッフが送るから大丈夫」（YUMA ③再発の根本原因）:
      //   ブレインの戦略文には AIX の担当がそのまま入ってくる（実例: winning_pattern「直近の複数内覧候補日時を
      //   提示し、当日確定後は…待ち合わせ場所・住所を復唱して」／closing_strategy「直近の複数候補日時を提示し」）。
      //   同じブレインの note は「候補日時の手打ち・AI生成は禁止」と正しく言っているので、**同じ事実に逆の指示**を
      //   別の場所から渡していた。禁止を別ブロックに足すと三つ目の指示になるため、**戦略を渡すこの行に添える**。
      const territoryGuard = buildAixTerritoryGuard([wp, cs]);
      if (seeMoreTurn || ackTopicNote) {
        // 上で「戦略の WE DO は入れない」と書いた
      } else if (wp && cs) {
        lines.push(`- 🏆 勝ちパターン×成約戦略: 【勝ちパターン】${wp} ／ 【成約戦略】${cs} → 両者を統合した1アクションをWE DO宣言（「〜させて頂きます！！」形）で今回の返信末尾に1文のみ含めること（WE DO宣言は返信全体で1文・重複禁止）${relaxGuard}`);
        if (territoryGuard) lines.push(territoryGuard);
      } else if (wp) {
        lines.push("- 🏆 過去の勝ちパターン: " + wp + " → このパターンに沿った具体アクションをWE DO宣言（「〜させて頂きます！！」形）で今回の返信に1文含めること" + relaxGuard);
        if (territoryGuard) lines.push(territoryGuard);
      }
      // 2026-09-26 段3（竹内「その物件も候補にしてほかも探す／申込して部屋抑えながらほかも探す」）:
      //   ブレインが「主の一手＋並行で探す」と判断した時だけ、引き続き探す一文を添えてよい（許可・必須にしない）。
      //   今回の発言を見た判断（brainLocalFresh）で、待ちの局面（WAIT＝新規物件提案を入れない）でない時だけ。四者同名: parallel-search.ts
      if (parallelSearchReplyOn) lines.push(`- ${buildParallelSearchReplyNote(brainMeta.parallel_search).trim()}（この一文は上の WE DO 宣言1文とは別に数えてよい）`);
      // 2026-09-11: 旧「冒頭1文で感情を受け止めよ（例: ご心配なお気持ち、よくわかります）」は共感語全面禁止ルール
      //   （line-reply-prompts ■姿勢・正解返信125件中0件）と矛盾し、禁止語を避けた言い換え「〜気になりますよね」を生んでいた。
      //   スタッフ実送信6,090通中「〜ますよね/ですよね」は3通。感情はトーンにだけ反映し、気持ちの代弁・同調文は書かせない
      if (brainMeta.customer_emotion) lines.push("- 💡 顧客の感情状態: " + brainMeta.customer_emotion + " → トーン（絵文字・言い切りの柔らかさ）にだけ反映する。お客様の気持ちを代弁・同調する文（「〜気になりますよね」「ご心配ですよね」「お気持ちよくわかります」等）は書かない。懸念は条件に取り込んだ行動宣言で応える");
      // ── purchase_signal_level クロージング強度制御 ────────────────────────────
      // none は干渉ゼロ（現行ロジックをそのまま通す）
      // M4: engagement_stance="wait"（強推し直後の待ちフェーズ・ネガ文脈直後）ではブロック全体をスキップする。
      // purchase_signal_level は「熱量が高い→もっと押す」の一方向しか表現できず、
      // ルール⑦（ネガ文脈）・ルール⑧（強推し直後の了承）の局面で希少性訴求・CTA・申込期限の明示が
      // 混入すると離脱率が上がる。押しの強さより局面判定を優先する（"push"/null は従来どおり）。
      // S-3: engagement_stance は message-local。fresh の時のみ「待ち」ゲートを効かせる（stale の wait が押すべき局面を封じない）
      const closingGatedByStance = brainFreshForMessage && !isCachedMeta && brainMeta.engagement_stance === "wait";
      // 2026-09-13 監査 抜け3: 購買シグナルは customer_questions・最新発言の質で決まる（brain-core の定義）。古い判断の PEAK で
      //   「申込期限・書類リストまで出す完全クロージング」を指示しない（新しくて省略でもない判断の時だけ使う）
      const signalLevel = brainLocalFresh ? brainMeta.purchase_signal_level : null;
      if (closingGatedByStance) {
        lines.push(
          `- ⏸️ 押し引きスタンス: WAIT（待ちの局面）— 強推し直後の了承、またはネガ文脈（断り・キャンセル・否決・募集終了）の直後です。希少性訴求・申込期限の明示・CTA・新規物件提案は今回の返信に一切入れないこと。受け止めと見守りの姿勢で締めること`
        );
      } else if (signalLevel === "peak") {
        lines.push(
          `- 🔥 購買シグナル: PEAK（申込直前最強シグナル）— 入居日の具体日付確定・競合申込者の自発確認・3件以上の連続具体質問・申込許可伺い（「申し込んでもいいですか？」「抑えるだけ抑えててもいいんですか？」）・物件名指し確定（「ここがいいです」「○○に決めます」）・金額の復唱（「○○円ですか😭」）・手続き/審査プロセスの具体質問（保証会社・支払い方法・流れ）のいずれかを検出。今回の返信で完全クロージングフローを発動すること: ①申込の目安日を明示（**材料の【⚡ 申込の目安日】の行がある時だけ**・その行の日付をそのまま使う。材料が無ければ期限文は書かない。自分で逆算したり「今週中」「至急」と書いたりしない＝2026-09-18 竹内・この事例「10月中」を「今週中」と送ってしまった）②申込書類リストをセットで案内 ③WE DO宣言でお部屋確保を約束。【希少性煽り禁止】「埋まってしまいます」「人気物件です」「残り1部屋」「一番手確保」等の煽りは成約データ152件で出現0件＝効果なしのため使わない。urgency_appropriate フラグに関係なく発動（PERM-CLOSING-MOVEIN-DATE-001 と同等のクロージング強度）。※申込許可伺い・物件名指し確定を検出した場合は理由説明・追加提案を一切挟まず「かしこまりました！！○○号室お申込みさせていただきます😊！！」の確定宣言＋申込フォーマット＋本人確認書類（表裏）依頼を即返すこと`
        );
      } else if (signalLevel === "strong") {
        lines.push(
          `- 🌡️ 購買シグナル: STRONG（申込前の高熱シグナル）— 設備・入居日・費用等の異カテゴリ確認が2件以上重なっている。前の質問に誠実に回答した上で、CTAを返信末尾に入れること（WE DO宣言と重複しないよう統合すること）。【希少性煽り禁止】「埋まってしまいます」「人気物件です」「残り1部屋」「一番手確保」等の煽り表現は成約データ152件で出現0件＝効果なし。代わりに**材料の【⚡ 申込の目安日】の行がある時だけ**その日付をそのまま使って1文添えること。材料が無い場合は期限文なしのCTAのみにする（自分で逆算しない・「今週中」「至急」と書かない・日付の創作は禁止）`
        );
      } else if (!brainLocalFresh && ["peak", "strong", "soft"].includes(brainMeta.purchase_signal_level ?? "")) {
        // 購買シグナルは会話全体で積み上がる値（設計知見 ae0b17a2: prevMetaText で引き継ぎ・リセット禁止）なので、古い判断でも熱量の参考としては残す。
        //   ただし PEAK/STRONG の「今回の返信で申込期限・書類リスト・CTA」は、ブレインが今回の発言を見て決める一手なので発動しない
        lines.push(`- 🌡️ 購買シグナル（前回の分析までの蓄積・参考）: ${String(brainMeta.purchase_signal_level).toUpperCase()} — 会話全体の熱量としてトーンにだけ反映する。今回のお客様の発言はまだ分析されていないため、申込期限の明示・申込書類の案内・完全クロージングは今回は入れず、最新メッセージへの応答を優先すること`);
      } else if (signalLevel === "soft") {
        lines.push(
          `- 📶 購買シグナル: SOFT（本気検討始まりシグナル）— 具体的な物件・設備・費用の確認質問を1件検出。質問に誠実に答えた後、次への軽いCTA 1文（例: 「気になれば内覧もできますよ！」「お気軽にどうぞ！」）を返信末尾に自然に添えること（pressure ゼロ・押しつけ禁止）`
        );
      }
      if (rawAction && !effectiveAction) {
        // S-3: stale / cached の message-local アクションは「採用しない」ことを明示（無言スキップだと LLM が履歴から同じ行動を再構成する）
        lines.push(`※ brain の推奨アクション（${rawAction}）は前メッセージ時点の判定のため今回は採用しない。最新メッセージへの直接応答を優先`);
      }
      if (hasAction && effectiveAction) {
        // 安全ガード①: brain キャッシュが estimate_sheet のままでも、顧客が同一メッセージで
        // 新しい検索条件（路線・家賃・徒歩・広さ等）を指定していたら property_send 方向に上書き。
        // brain-core.ts 側の例外ルールと二重に守る（stale キャッシュ対策）。
        const latestCustText = effectiveAction === "estimate_sheet"
          ? ([...recentMessages].reverse().find(m => m.sender === "customer" && m.text)?.text ?? "")
          : "";
        const isConditionOverride = effectiveAction === "estimate_sheet" &&
          (/調べてほし[いく]|探してほし[いく]|探して欲[しく]|徒歩[0-9０-９]+分|家賃.{0,6}万|[0-9０-９]+万以下|広め|路線のみ|沿線|環状線|条件.{0,3}絞|条件.{0,3}変[えわ]/.test(latestCustText) ||
          /【[^】]{2,15}】[^。！\n]{0,5}[⇒→＝:：]/.test(latestCustText));
        // 安全ガード③: T1（brainFresh=true）でも、顧客の直近メッセージに費用関連語がない場合は
        // estimate_sheet を注入しない（brain-core の旧 .slice(-3) バグ由来の誤分類残留対策）。
        // 直近3件の顧客メッセージを参照（「よろしくお願いします」のみでも前のメッセージで費用言及があれば許可）。
        // ※ 旧ガード②（stale estimate_sheet）は S-3 の effectiveAction ゲートに統合済み
        const recentCustForEstimate = [...recentMessages]
          .filter(m => m.sender === "customer" && m.text)
          .slice(-3)
          .map(m => m.text || "")
          .join(" ");
        const isEstimateRelevant = effectiveAction === "estimate_sheet" &&
          /見積|初期費用|費用|おいくら|いくら|合計|金額|費用感|敷金|礼金|割引|値引|予算/.test(recentCustForEstimate);
        // T1かつ費用ワードなし → 明示的に抑制（スキップでなく抑制ノートを注入してLLMに作成宣言を禁止させる）
        const isEstimateIrrelevant = effectiveAction === "estimate_sheet" && !isEstimateRelevant;
        if (isConditionOverride || isEstimateIrrelevant) {
          if (isConditionOverride) {
            lines.push(`- 推奨アクション: 物件ピックアップ対応（property_send方向）— お客様が新しい検索条件（路線・家賃・徒歩・間取り・広さ等）を今回のメッセージで指定しているため、見積書の作成宣言をせず条件を受け止めて物件を探す方向で返信すること。AIXで物件送付後に見積対応。`);
          } else if (isEstimateIrrelevant) {
            lines.push(`- ⚠️ 見積アクション保留: brainがestimate_sheetを記録しているが、直近のお客様メッセージに見積・費用関連の語がない。今回の返信に「御見積書」「お見積もり」「最大限割引」等の作成宣言を一切含めないこと。お客様の現在のメッセージ（条件ヒアリング・検索依頼等）にのみ応答すること。`);
          }
        } else {
          // A-7: スタッフ操作文（AIX_STAFF_NOTES「AIX【〇〇】を押してください」）の二重注入を廃止し、顧客向け direction / WE DO / 禁止を注入する
          const dir = aixReplyDirectionFor(effectiveAction);
          lines.push(dir
            ? `- 推奨アクション（${AIX_BUTTON_LABELS[effectiveAction] ?? effectiveAction}）: ${dir.direction}。WE DO例:「${dir.weDo}」。禁止: ${dir.forbid}`
            : `- 推奨アクション: ${AIX_BUTTON_LABELS[effectiveAction] ?? effectiveAction}（この場面に合った受付・宣言文のみ。AIX操作語はお客様向け本文に書かない）`);
          // 2026-09-23 S8 の実測（未履行のピックアップ宣言の後の短い了承・生成12通）: 同じ約束の3通目（「ピックアップ出来次第お送りさせて頂きます」の再宣言）を
          //   50% で書いた。実送信の同場面は 返信なし24.3%／物件カード56.8%／「はい！！」＋何卒だけ8.1%／再宣言5.4%。
          //   本文から消す出口は入れない（スタッフ自身の再宣言も 31.9% あり誤削除になる）。率を渡して受けだけにする（入口）。
          if (effectiveAction === "property_send" && brainMeta?.pending_pickup === true) {
            lines.push((turnContract?.source === "brain" ? (turnContract.ackForm ? "- ⚠ 直前のピックアップの約束がまだ果たされていない（物件は AIX で送る）。了承の返事は【🧭 この番の本質】の「前の約束への了承の返事」（ブレインの判断）に従う。条件の並べ直し・言い切りの再宣言は書かない" : pendingPickupAckLine()) : null) ?? `- ⚠ 直前のピックアップ宣言がまだ果たされていない（物件は AIX で送る）。この場面の実送信: 返信なし24%／物件そのものを送る57%／「はい！！」＋何卒の受けだけ8%／同じ宣言の再宣言5%。**再宣言（「ピックアップ出来次第お送りします」「募集出次第お送りします」）は書かず、受けだけ（「はい！！」＋締め）の2行以内**にする`);
          }
          // property_check_result 時は propertyFactGateNote の保証会社名断言禁止を解除して明示を強制
          if (effectiveAction === "property_check_result") {
            lines.push(`- ✅ 保証会社名・審査難度の明示（必須・propertyFactGateNote例外）: 管理会社確認済みの結果報告として、保証会社名と審査難度（「審査通過しやすい」または「審査厳し目」）を必ず1文付加すること。例: 「こちらのお部屋の保証会社は〇〇という比較的審査通過しやすい保証会社となっております！！」または「〇〇という審査やや厳し目の保証会社となります！！」。key_topicsに保証会社名がある場合は必ずその名前を使う。propertyFactGateNoteの「保証会社名断言禁止」はこのアクション時は適用されない`);
          }
        }
      }
      // closing_strategy は winning_pattern との両方がある場合は統合済み（上記）・単独の場合のみ出力
      if (cs && !wp && !ackTopicNote) {
        lines.push(`- 成約戦略: ${cs} → この戦略の核となる1アクションを今回の返信末尾でWE DO宣言（「〜させて頂きます！！」形）として明示すること${relaxGuard}`);
        if (territoryGuard) lines.push(territoryGuard);
      }
      // next_steps も同じ扱い。実測（198会話・全574ステップ）で 119件（20.7%）が AIX の操作手順で、
      //   実送信12,000通に AIX 操作語は0通＝お客様向けの文には一切出ない物がそのまま素材に渡っていた。
      const nsW = stepsForWriter(brainMeta.next_steps, noUnasked.asked, noUnaskedDirectionOn() && noUnaskedPromiseOn()), stepGuard = buildAixTerritoryGuard(nsW); // 2026-12-16 作業員W4（REPLY_NO_UNASKED_PROMISE_DIRECTION 既定 off）: 答えるだけの番は頼まれていない約束のステップを書き手に渡さない
      if (nsW.length && brainLocalFresh) {
        lines.push(`- 予定ステップ: ${nsW.join(" / ")}`);
        lines.push(`  → 今回の返信で実行するのは Step1（${nsW[0]}）のみ。Step2以降の内容（テンプレ送付・申込誘導・見積提示等）を今回の本文に先取りして書かないこと（フェーズ先走り禁止）`);
        lines.push(`  → ⛔ 予定ステップは**スタッフの作業手順**であって本文の素材ではない。「AIXボタンを押す」「カレンダーで確認する」等の社内・AIX の操作はお客様向けの文に一切書かない（実送信12,000通中0通）`);
        if (stepGuard) lines.push(stepGuard);
      } else if (nsW.length) {
        // 2026-09-13 監査 抜け3: 古い判断・省略の Step1 は前の発言への次の一手。「今回実行する」とは指示しない（先走りの禁止だけ残す）
        lines.push(`- 予定ステップ（前回の分析時点・参考）: ${nsW.join(" / ")} → 今回の返信は最新メッセージへの応答を優先し、Step2以降の内容（テンプレ送付・申込誘導・見積提示等）を先取りして書かないこと`);
        if (stepGuard) lines.push(stepGuard);
      }
      // TPO判定・effective制御値は tpoGuidanceNote（IIFE外・brainMeta有無に依存しない独立ブロック）へ移動（2026-09-08）
      if (brainMeta.urgency_appropriate === false) {
        lines.push("- ⛔ 緊急表現は今回使わない（直近のスタッフ送信で使用済みのため連発は逆効果）:「今なら」「今しか」「残り◯室」「あと◯件」「急いで」「お早めに」「先着」等は一切書かない。代わりに物件の具体的な強み（立地・設備・価格帯）を事実と数字で伝えること（例: 「駅徒歩3分・礼金0・築5年」）");
      }
      if (brainMeta.recommended_tone) {
        // トーン語ラベルだけでは生成LLMに伝わりにくいため、具体的な文体指示に展開して注入する
        const toneGuide: Record<string, string> = {
          "共感的": "冒頭1文で顧客の気持ちを受け止めてから本題に入る（「〜ですよね」等）。急かさない",
          "テキパキ": "前置きを省き結論から書く。1文を短く、要点を先に",
          "慎重": "断定・楽観表現を避け、会話・DBで確認済みの事実のみ正確に伝える",
          "明るく前向き": "ポジティブな言葉で次の一歩を気持ちよく示す（絵文字の扱いは既存ルールに従う）",
          "普通": "通常のスモラトーン",
        };
        const guide = toneGuide[brainMeta.recommended_tone];
        lines.push(`- 推奨トーン: ${brainMeta.recommended_tone}${guide ? `（${guide}）` : ""}`);
      }
      // 2026-09-13 監査 抜け3: template_hint・reason は今回の action に紐づく（cached では前回の action のまま残る）→ 新しい判断の時だけ
      if (brainMeta.template_hint && brainLocalFresh) {
        lines.push(`- 📋 テンプレートヒント: 「${brainMeta.template_hint}」スタイルの返信が最も効果的。このラベルに対応する文体・構成パターンを参考にしつつ、顧客の状況に合わせて自然に書くこと`);
      }
      // brain が今回この戦略を選んだ理由 — 返信方向性を理解して文案品質を上げるために注入
      if (brainMeta.reason && brainLocalFresh) {
        lines.push(`- 💬 戦略選択理由: ${brainMeta.reason}`);
      }
      // ── message-local戦術ブロック（Step1廃止に伴いbrainへ移植した分析・brainFreshForMessage時のみ）──
      if (qs.length >= 1 && !checkAnsweredFollowUp) { // 2026-09-26（穴2）: 答え終えた質問は検出しても渡さない
        const qLabel = qs.length > 1
          ? "⚠️ 複数質問検出（全て漏れなく答えること・省略禁止）"
          : "⚠️ 質問検出（必ず正面から答えること・「確認します」で逃げることは禁止）";
        lines.push(`- ${qLabel}:\n${qs.map((q, i) => `  ${i + 1}. ${q}`).join("\n")}`);
      }
      if (droppedRelaxQ) {
        lines.push("- お客様は「条件を変えた場合の代替」を求めているが、まだ探していないので今回は答えない。ご希望条件そのままのピックアップ宣言で応え、代替案はピックアップ結果と一緒に報告する（先回りの「難しい可能性」は禁止）");
      }
      // 不安系キーワード判定は決定論（コード側）に残す — LLM出力に依存させない（旧Step1と同一リスト・ANXIETY_KEYWORDS）
      if (qs.some((q) => ANXIETY_KEYWORDS.some((k) => q.includes(k)))) {
        lines.push("- 🚨 不安系質問検出: お客様はリスク・ルール・契約上の不安を持っている。曖昧・ぼかした回答（「可能性があります」「かもしれません」）は信頼を損なう。不動産ルール・事実・リスクを具体的に説明し、リスクがある場合は正直に伝えた上で必ず代替案をセットで提示すること");
      }
      // 2026-09-10 Fable5 みく事例: repeated_concern は conversation-scope（会話全体で2回以上出た論点）。
      //   「今回のメッセージが懸念だ」という指示に変換しない。本文に実質ゼロ（isPureBoilerplate）の時は一切出さない
      if (brainFreshForMessage && brainStrategy?.repeated_concern && !substance.isPureBoilerplate) {
        lines.push(`- 💭 会話全体を通じた関心事: このお客様は会話全体で「${brainStrategy.repeated_concern}」を繰り返し確認している（※これは会話の論点であって「今回のメッセージが懸念だ」という意味ではない）。今回のメッセージがこの論点に触れている場合に**限り**事実で答える。触れていなければ一切言及しない`);
      }
      if (brainFreshForMessage && brainMeta.current_property) {
        // 2026-12-09 作業員F（BRAIN_COND_OBJECT_GUARD と同じ線）: 送った範囲・「ここは」・持ち込みの物件を指す番は、ブレインの値があっても「新たに探して」と言わない（同じ外れの別の道）
        lines.push(brainMeta.condition_change_type && !(brainCondObjectGuardOn() && brainCondGuardReason(message ?? "", { sentAny: true }))
          ? `- 🏠 現在話している物件: ${brainMeta.current_property}（※お客様が新しい条件を追加したため、この既出物件を再提案・再アピールしない。新条件に合うお部屋を新たに探してお送りする旨のみ伝えること）`
          : `- 🏠 現在話している物件: ${brainMeta.current_property} — この物件の文脈で返信すること`);
      }
      // H2: 顧客固有事実（property_search_params）— DBパターン検索では絶対に出てこない情報
      if (ngProps.length) {
        lines.push(`- 🚫 提案禁止物件（この顧客がNG確定済み）: ${ngProps.map(p => `${p.property_name}${p.room_no ? ` ${p.room_no}` : ""}`).join(" / ")} — 言及しない。代わりに顧客のこだわり（${psp?.preferences ?? "ご希望条件"}）に合う別物件を新たに探してお送りする旨をWE DO宣言（「〜させて頂きます！！」形）で伝えること`);
      }
      if (psp?.preferences) {
        lines.push(`- 👍 この顧客に刺さるポイント: ${psp.preferences} — 提案・訴求の切り口はここに寄せる`);
      }
      if (psp?.ng_points) {
        lines.push(`- ⚠️ この顧客の地雷・NGポイント: ${psp.ng_points} — これに該当する提案・話題を出さない`);
      }
      // 物件送付文のエリア名具体化強制（成約パターン frequency:5 — 抽象表現禁止）
      if (effectiveAction === "property_send" && psp?.area) {
        lines.push(`- 🗺️ エリア名の具体化（必須・成約パターン）: 物件送付文には「${psp.area}エリアから」「${psp.area}×${psp.floor_plan ?? "ご希望条件"}のお部屋」のようにエリア名・主要条件を文中に具体的に埋め込むこと。「ご条件に合ったお部屋」「ご希望のご条件に合ったお部屋」という抽象表現は一切書かない。代わりに「${psp.area}エリアからオススメできるお部屋」の形で能動的に表現すること（エリアの呼び方は会話で使われた表現をそのまま使い「全域」等を勝手に付け足さない）`);
      }
      if (psp?.move_in_time && !brainMeta?.future_timeline) {
        lines.push(`- 📅 入居希望時期（brain抽出）: ${psp.move_in_time} — 提案・約束をこの時期に整合させること`);
      }
      // 2026-09-18 竹内（ゆーた 事例）「10月中の入居って10月末までなので、こんなに急がなくても大丈夫。
      //   今まだ9月なのに、なぜかここの10月の部分を間違えて捉えてしまっている」:
      //   旧は「日の指定が無い言い方＝その月の1日」として扱い（「10月中」→10/1・「9月」→9/1・「9月末」→9/28）、
      //   さらに残り日数に関わらず文面が「今週中」で固定だった。そのまま送信され、お客様を無用に急かした。
      //   →「一番遅い入居日」から申込の目安日を出し（move-in-deadline.ts）、**本当に近い時だけ**触れる。
      //     文面も「今週中」固定をやめ、計算した日付をそのまま渡す（スタッフ実送信の「9/20日辺りでのお申込み」の形）。
      // 2026-10-08 竹内さん「物件を抑える事ができるのは1ヶ月のため、1ヶ月半前から探し出す形が理想の流れと伝えて、その日に連絡するように約束」:
      //   ブレインが入居の時期が先（連絡の日の約束の番）と決めた時だけ（contact-promise・実際の竹内さんの LINE の型）。申込の目安日の1行は出さない（先の話で急かさない）
      const farMoveIn = brainFreshForMessage ? ((brainMeta as { far_move_in?: { move_in_label: string; contact_label: string; two_month?: boolean; start_month_label?: string } | null }).far_move_in ?? null) : null;
      if (farMoveIn) {
        lines.push(farMoveInReplyLine({ moveInLabel: farMoveIn.move_in_label, contactLabel: farMoveIn.contact_label, twoMonth: farMoveIn.two_month, startMonthLabel: farMoveIn.start_month_label }, sanitizeCustomerName(customerName)));
      }
      // 2026-10-08 竹内さん「基本 A で、期間が長すぎたら B」: ブレインがお金の時期の B（申込へを外して時期を伝える番）と決めた時だけ、payment-timing の一文の型をそのまま芯に
      const payWait = brainFreshForMessage ? ((brainMeta as { payment_timing?: { decision: string; core: string } | null }).payment_timing ?? null) : null;
      if (!farMoveIn && payWait?.decision === "B" && payWait.core) {
        lines.push(`- 💴 初期費用のお金の時期（判断 B）: この返信は申込の時期を伝えて連絡の日を約束する番。本文の芯は次の文をこの順にそのまま使う（日付・語を変えない・言い換えない）:\n「${payWait.core.split("\n").join("／")}」\n前に足してよいのは受け止め（「かしこまりました！！」等）だけ。申込の手続き・募集状況の確認の約束は書かない`);
      }
      if (!farMoveIn && !payWait && psp?.move_in_time && brainMeta?.urgency_appropriate !== false) {
        const dl = resolveApplyDeadlineNote(psp.move_in_time, new Date().toISOString());
        if (dl) {
          lines.push(`- ⚡ 申込の目安日: 入居希望「${psp.move_in_time}」（一番遅くて${dl.window.latest.m}月${dl.window.latest.d}日）から逆算すると、お申込みの目安は${dl.applyByLabel}ごろ（審査・契約手続きに最短でも2週間程かかるため）。触れる場合は「${psp.move_in_time}ご入居ですと${dl.applyByLabel}ごろまでにお申込みいただく形となります！！」の1文だけにし、これより前倒しした期限・「今週中」「至急」等の煽りは書かない`);
          console.log(JSON.stringify({ tag: "apply-deadline:note", conversationId, moveIn: psp.move_in_time, latest: `${dl.window.latest.m}/${dl.window.latest.d}`, applyBy: dl.applyByLabel, daysUntilApply: dl.daysUntilApply }));
        }
      }
      if (psp?.search_urgency) {
        lines.push(`- ⚡ 物件探しの緊急度: ${psp.search_urgency} → 高い（★★★）場合: ピックアップしてお送りする旨をWE DO宣言（「〜させて頂きます！！」形。「すぐに／今すぐ」は書かない）で伝えること / 低い（★以下）場合: 焦らせず次の連絡タイミングをこちらから約束すること`);
      }
      if (brainFreshForMessage && brainMeta.hesitancy_pattern) {
        const hp = brainMeta.hesitancy_pattern;
        const timeline = brainMeta.future_timeline ?? null;
        if (hp === "thinking" || hp === "callback") {
          // 2026-09-09 Fable5: 成約データ反映（検討中系の正解返信に希少性一言・申込促しは0件）
          lines.push(`- 🤔 保留パターン検出（${hp === "thinking" ? "検討中" : "また連絡"}）: 急かさない。「お気軽にご連絡ください」「ごゆっくりご検討ください」だけで終わらないこと。必ず以下を1つ添える: ①お客様が予告した行動を先取りする宣言（「お送り頂けましたら募集状況確認し御見積書とあわせてご連絡させて頂きます」） ②待機中の具体アクション約束（「〇〇さんにオススメできるお部屋出てきましたら随時ピックアップしてお送りさせて頂きます」） ③直前送付物の次ステップ（「お気に召されましたらご内覧／お申込しお部屋抑えさせて頂きます」）。好条件・希少性の一言／申込促しは禁止（検討中系の正解返信に0件）`);
        } else if (hp === "waiting") {
          lines.push("- ⏳ 「少し待って」パターン検出: お客様は決断に踏み出せていない。バリアを取り除くこと: 「保証会社の審査が通過するまでの間はキャンセル料は一切かかりませんのでご安心ください😊！！審査期間中にお部屋のご案内もさせて頂けますので、実際に見てからご判断いただけます！！」のように安心感を先に伝える");
        } else if (hp === "timeline" && timeline) {
          lines.push(`- 📅 タイムライン確定（${timeline}）: お客様がタイムラインを示している。そのタイミングで動く具体アクションを約束する: 「${timeline}に新着物件も含めてピックアップしお送りさせて頂きます😊！！」のように日付・アクションを明示してコミットする`);
        } else if (hp === "undecided") {
          lines.push("- 🔀 物件迷いパターン検出: 複数物件で迷っている。判断軸を提供する: 各物件の具体的な違い（費用・立地・設備）を数字で比較し「初期費用を軸にお選びになられるのはいかがでしょうか」等で決断を後押しする。※比較に使う数字は会話履歴にテキストとして登場した実際の値のみ。履歴にない家賃・費用の数字を推測して比較することは絶対禁止。数字が履歴になければ判断軸提示のみ行う");
        }
      }
      // 顧客意図 (customer_intent): 問い合わせの根本意図に応じた返信モードを指示
      // 2026-09-13 監査 抜け3: 旧「stale（T2/T3）でも渡す」を廃止。customer_intent は「このメッセージの意図」で、T2 では question モードの
      //   「customer_questions の質問のみに答える」が、注入していない customer_questions を指す矛盾になっていた。場面は TPO・往復文脈が決める
      if (brainMeta.customer_intent && brainLocalFresh) {
        const INTENT_GUIDE: Record<string, string> = {
          question:     "質問回答モード ― お客様の疑問に端的に答えるだけ。次アクション催促・送付案内・フォーム提出促しは一切書かない。さらに：customer_questionsに記載の質問のみに答え、無関係な物件名・別物件の空室確認状況・並行審査の言及はavoid_topicsの有無に関わらず一切書かない",
          consultation: "相談応対モード ― 選択肢・アドバイスを提示する。即決プッシュは控える",
          desire:       "願望応対モード ― お客様の希望を受け止め、物件提案・具体化へつなげる",
          decision:     "決定応対モード ― 申込フロー・次ステップをスムーズに案内する",
          positive:     "前向き応対モード ― 気に入り感に乗り、申込提案へ背中を押す",
          negative:     "懸念解消モード ― 不安・懸念を正面から解消してから次へ進む",
          chat:         "雑談応対モード ― 軽い返しで親近感を保つ。長文・次アクション催促は不要",
        };
        const guide = INTENT_GUIDE[brainMeta.customer_intent];
        if (guide) {
          const staleTag = brainFreshForMessage ? "" : "（前回分析値・参考）";
          lines.push(`- 🎯 顧客意図${staleTag}【${brainMeta.customer_intent}】→ ${guide}`);
        }
      }
      // 潜在意識 (latent_intent): brainが推論した「なぜ今このメッセージを送ってきたか」の送信動機。
      // 表面の質問への回答だけでなく、裏にある不安・期待に届く返信を書かせる（message-local分析のため鮮度ゲート必須）
      if (brainFreshForMessage && brainMeta.latent_intent) {
        // 2026-09-09 Fable5: 旧「不安を汲み取る一文」指示が「お気持ち、よくわかります」を生んでいた → 事実か代替案で応える
        // 2026-09-09 Fable5 みく事例: 旧『代替案（条件を変えた再ピックアップ宣言）で応える』がみくの先回りヘッジ締めの生成源。ヘッジ verdict で応え方を切替え、未探索時は代替案節を剥がす
        const li = hedge.allowance === "forbid_preemptive" ? stripPreemptiveRelax(brainMeta.latent_intent) : brainMeta.latent_intent;
        const answerWith = hedge.allowance === "allow_after_search" ? "『事実』か『過去形の結果報告＋実行済み代替』"
          : hedge.allowance === "allow_on_customer_ask" ? "『事実（傾向として）』＋『ご希望条件でのピックアップ宣言』"
          : "『事実』か『ご希望条件そのままでのピックアップ宣言』";
        if (li) lines.push(`- 💭 送信動機・潜在意識: ${li} — この動機には${answerWith}で応える。共感語（お気持ち・ご心配な・お察し・わかります・寄り添う）で応えるのは禁止。推測を「〜が不安なんですよね」と指摘するのも禁止`);
      }
      // H1(AIX-METAフル活用 2026-08): future_timeline を hesitancy_pattern と独立に注入。
      // 旧実装は hp==="timeline" の分岐内でのみ使用しており、hp が thinking/null 等のとき
      // brainが抽出済みのタイムラインがプロンプトに一切届かなかった（入居時期に合わない提案の原因）。
      // hp==="timeline" 時は上の分岐で既に消化済みのため除外（二重注入防止）。
      if (brainFreshForMessage && brainMeta.future_timeline && brainMeta.hesitancy_pattern !== "timeline") {
        lines.push(`- 📅 顧客の決断タイムライン: ${brainMeta.future_timeline} — 返信の提案・約束はこのタイムラインに整合させる（このタイムラインは会話に実際に出た表現。これに合わない前倒し・急かし提案をしない。日付・時期の創作は絶対禁止）`);
      }
      if (tierResult?.tier === "T2" || isCachedMeta) {
        lines.push(`※ brain分析の鮮度が不足（最新メッセージ送信後に分析が追いついていない・または分析を省略した前回の判断）。直近メッセージ固有の判定（推奨アクション・質問・意図・購買シグナル・WE DO メモ等）は省略済み。上の戦略は会話全体の方針としてだけ使い、最新メッセージの意図は会話履歴から直接読むこと`);
      }
      // Fix③: checkpoint_stage（brain実態フェーズ）がDB上のstate（currentState）と乖離している場合に明示する
      // S-2: resolveState が guideKey に反映済み（viewing/applying/contract→closed_won の前進補正）なら乖離警告は出さない
      {
        const cs = brainMeta.checkpoint_stage;
        const reflected = !!cs && (phaseGuideKey === cs || (cs === "contract" && phaseGuideKey === "closed_won"));
        if (cs && !reflected && cs !== currentState) {
          lines.push(`- ⚠️ 会話実態フェーズ（brain判定）: ${cs} ※DB上の状態(${currentState})と乖離あり — 実態フェーズを優先すること`);
        }
      }
      lines.push("※これはスタッフへの行動方針であり物件の事実情報ではない。「退去予定」「空き予定」「〜月末まで」等の期日・空室情報は会話履歴やDBで確認された事実のみ本文に書くこと。");
      return lines.join("\n") + "\n";
    })();
    // 2026-11-13 作業員5（自信が無い時に統括が人に回す段・CONDUCTOR_STAFF_CHECK=shadow|on・既定 off）: 入口の統括の自信が low で、はっきりした理由
    //   （指す物が解けない・答えの出所が推測だけ・読みの候補が割れた）がある番は、スタッフに確かめてもらう。注記は final_check.staff_check（画面）・
    //   on の時だけ書き手に「言い切らない」の1行（brainGuidanceNote の後ろ・下書き欄には何も入れない）
    const staffCheckRec = staffCheckMode() !== "off" && brainMeta ? (() => { try {
      const bm = brainMeta as unknown as Record<string, unknown>;
      return decideStaffCheck({
        intakeConfidence: (bm.conductor_intake as { answer?: { confidence?: string } | null } | undefined)?.answer?.confidence ?? null,
        ref: (bm.ref_resolve ?? null) as StaffCheckInput["ref"],
        turnHasImage: unrepliedCustomerTexts.some(isImageTextUnit),
        currentProperty: typeof bm.current_property === "string" ? bm.current_property : null,
        asks: ((bm.turn_contract as { asks?: Array<{ route?: unknown; basis?: unknown }> } | undefined)?.asks) ?? null,
        latentFive: (bm.latent_five ?? null) as StaffCheckInput["latentFive"],
        readCandidates: (bm.read_candidates ?? null) as StaffCheckInput["readCandidates"],
        depthReason: (bm.brain_depth as { reason?: string } | undefined)?.reason ?? null,
      });
    } catch { return null; } })() : null;
    if (staffCheckRec) console.log(JSON.stringify({ tag: "conductor:staff-check", conversationId, mode: staffCheckMode(), reasons: staffCheckRec.reasons, ref_detail: staffCheckRec.ref_detail ?? null, depth: staffCheckRec.depth, depth_match: staffCheckRec.depth_match }));
    const staffCheckWriterNote = staffCheckMode() === "on" && staffCheckRec && brainGuidanceNote ? `\n${staffCheckWriterLine(staffCheckRec)}\n` : "";

    // ── 場面と返信方針（TPO）独立ブロック（2026-09-08）──
    // brainMeta の有無（T1/T2/T3）に関係なく必ず生成プロンプトへ注入する。
    // 旧実装は brainGuidanceNote IIFE 内にあり T3 で消えていた（final-check には tpoLabel が届くため
    // 「生成はTPOなし・チェックはTPOあり」の非対称が発生していた）。
    // 2026-09-09 Fable5 往復文脈ブロック（dynamicBlock で tpoGuidanceNote の直前・ハードゲートの次）。follow-up 生成では注入しない
    // 2026-09-10 Fable5 あみ事例: 【🔤 お客様が言っていない語】（禁止＋正しい代替をリテラルで）。往復文脈ブロックの直後に連結する
    const vocabAnchorNote = isFollowUp || isTemplateOptimize
      ? ""
      : buildVocabAnchorNote(`${message ?? ""}\n${unrepliedCustomerTexts.join("\n")}`, pairContext);
    // 2026-10-08 入居の時期が先（ブレインの far_move_in）: 条件の受け取りのセル（ANY_CONDITION_CHANGE の「再ピックアップ宣言」）を入れない。
    //   この番の約束は連絡の日の1つだけ（YUMA の Claude の確かめで「2028年3月以降入居・…のご条件でピックアップ」の今の宣言が足されていた）
    const farMoveInFresh = !!(brainFreshForMessage && brainMeta && (brainMeta as { far_move_in?: unknown }).far_move_in);
    const turnPairNote = (isFollowUp || isTemplateOptimize || farMoveInFresh ? "" : buildTurnPairNote((holdMoveInDirection ? holdMovePair : null) ?? pairContext, message ?? "", customerName ?? "", { strategy: brainStrategy, brainFresh: brainLocalFresh, ackShape, brainFirst: pairBrainFirst || holdMoveInDirection, brainDir: brainDirForGen(brainStrategy?.reply_direction) })) + vocabAnchorNote; // 2026-12-23 W2: HOLD_BRAIN_MOVE_FIRST の番もブレインの方向が主
    // 2026-09-09 Fable5 行動台帳: 【📒 我々の行動台帳】（往復文脈の直前）＋ 直前発言の宣言／実行注記（staffContextNote）。shadow では注入しない
    // 2026-09-15 竹内（yasuki 事例）: 内覧に行ったスタッフが分かったこと（台帳と同じ「こちらが知っている事実」の位置・往復文脈の前提）
    const viewingReportNote = viewingReportNoteForReply(viewingReports);
    if (viewingReportNote) console.info("[viewing-report]", JSON.stringify({ conversationId, reports: viewingReports.length, chars: viewingReportNote.length }));
    // 2026-09-26（穴2）: 連投の途中（isFollowUp）でも「済んだ事」の確定行だけは渡す（旧は台帳の注記が全部空になり、
    //   報告の2分後に「募集状況を確認します」・物件を送っている最中に「ピックアップ出来次第お送り」が出た）
    // 2026-10-20 竹内さん（5b0b8e82・67f54c24・d9533aad）: 何の日か・確認の相手の決まった読み（ブレインと同じ関数・同じ文。DAY_SUBJECT_READER=on の時だけ）
    const daySubjectNote = !daySubjectReaderEnabled() || !ledgerActive || isFollowUp || isTemplateOptimize ? "" : (() => {
      const ms = recentMessages.map((m) => ({ sender: m.sender, text: m.text ?? "" }));
      // 今のお客様の文（message）が履歴の最後に無ければ足す（読むのは「最後のこちらの文より後のお客様の連投」）
      const last = ms[ms.length - 1];
      if (message && !(last && last.sender === "customer" && last.text.includes(message.trim()))) ms.push({ sender: "customer", text: message });
      return daySubjectNoteIfEnabled(ms, ledger.facts.viewingFlow?.stage ?? null);
    })();
    // 2026-10-28 竹内さん（和樹・あかり・てん）: こちらが送った物件＝送った時点で募集中を確認済み、を書く役にも事実で渡す（SENT_CONFIRMED_NOTE=on の時だけ・app/lib/sent-confirmed.ts）
    const sentConfirmedWriterNote = ledgerActive && !isFollowUp && sentConfirmedNoteEnabled() ? buildSentConfirmedNote(ledger.entries, Date.now()) : "";
    const actionLedgerNote = (!ledgerActive ? "" : isFollowUp ? buildFollowUpDoneNote(ledger) : buildLedgerNote(ledger, { customerName: customerName ?? "" })) + viewingReportNote + applyPeriodNote + daySubjectNote + (ledgerActive && !isFollowUp ? relativeDatesWriterNote(ledger.entries) : "") + sentConfirmedWriterNote
      // 2026-11-18 作業員L（SITUATION_WRITER_NOTE・既定 off）: 今の状況の記録（時の言葉の日付・これからの内覧・開いている約束・確かめた結果）を書き手にも事実で
      + (!isFollowUp && situationWriterNoteOn() ? situationWriterNote((brainMeta as Record<string, unknown> | null)?.situation_now, Date.now()) : "")
      // 2026-11-26 作業員A（#745・BACKPLAN_TO_WRITER=on の時だけ・既定 off）: 逆算の期日と竹内さん本人の仕込みの言い回しの型を書き手に1行
      + (!isFollowUp && backplanToWriterOn() ? backplanWriterNote((brainMeta as Record<string, unknown> | null)?.route_backplan) : "")
      // 2026-11-21 作業員K2（OUR_ITEMS_WRITER_NOTE・既定 off・situation-writer-aix.ts）: こちらが前に伝えた事（our_items・答えの有無）も書き手へ（言い直しの外れ: AI の下書きだけ 32/979）
      + (!isFollowUp && ourItemsWriterNoteOn() ? ourItemsReplyNote((brainMeta as Record<string, unknown> | null)?.situation_now) : "")
      // 2026-11-23 作業員K2（台帳 #442・PROMISE_RESTATE_MARK・既定 off・promise-restate.ts）: 前の通でした約束（確認できた時のご連絡・管理会社・審査）を、
      //   お客様が催促でも新しい条件でもない番に言い直さないよう書き手へ（30日 338番で AI だけが言い直した 12番が対象）
      + (!isFollowUp && !isTemplateOptimize && promiseRestateMarkOn() ? (() => {
        const ms = recentMessages.map((m) => ({ sender: m.sender, text: m.text ?? "" }));
        const lastStaff = ms.map((m) => m.sender !== "customer").lastIndexOf(true);
        const cust = ms.slice(lastStaff + 1).filter((m) => m.sender === "customer").map((m) => m.text);
        if (message && !cust.some((t) => t.includes(message.trim()))) cust.push(message);
        const prior = ms.filter((m) => m.sender !== "customer" && m.text.trim()).map((m) => m.text).reverse().slice(0, 8);
        const note = promiseRestatePreNote(prior, cust);
        if (note) console.log(JSON.stringify({ tag: "writer:promise-restate-note", conversationId, chars: note.length }));
        return note ? `

${note}` : "";
      })() : "");
    const ledgerAnnotation = isFollowUp || !ledgerActive ? "" : buildLastStaffAnnotation(ledger);
    // 2026-09-09 Fable5 みく事例: 【🧭 姿勢】ブロック（ヘッジ判定・条件トークン・締めリテラル・即答・日程提案形・温度）。決定論の値を LLM に選ばせない
    const stanceNote = isFollowUp || isTemplateOptimize ? "" : buildStanceNote(pairContext, hedge, closerVerdict, { customerName: customerName ?? "", customerText: message ?? "", isFirstContact: isFirstEverReplyFromMsgs === true, ackCloserLine: ackFollowForm ? ackFormCloserLine(ackFollowForm, turnContract?.openSearch ?? null) : turnNeedsSupport(turnContract) ? SUPPORT_CLOSER_LINE : null });

    const tpoGuidanceNote = (() => {
      const lines: string[] = [];
      if (tpoNoteForLLM) lines.push(`- 📍 現在の場面: 【${tpoNoteForLLM}】— この場面に合った返し方をすること`);
      // 2026-09-10 Fable5 Sさん事例: WE DO の選択肢に内覧のご案内提案を第1候補として含める（四者同名）
      const fallbackDirection = "顧客の最新メッセージ内の質問・条件・依頼にそれぞれ直接回答し、具体名詞（エリア・条件。物件名・号室・日付は書かない）を含む WE DO 宣言を1つだけ添える（次のいずれか1つ: ①内覧のご案内提案「よろしければ〇〇さんご都合よろしいお日にちにお部屋ご案内させて頂きます😌！！」＝具体的な候補日時は書かない ②募集状況の確認 ③御見積書の作成・送付 ④ご条件に合うお部屋のピックアップ ⑤費用の交渉（礼金・敷金・管理費・初期費用・仲介手数料のみ。お客様が費用について頼んだ・聞いた時だけ選ぶ。家賃・賃料の値下げ交渉はこちらから宣言しない））";
      // 2026-10-08 この番の本質（turn-contract）を一番上に。本質がブレインの判断の時は、下の方向性は「形」（開口語・字数・締め）だけ（Q1・本質を勝たせる）
      const tcNote = renderTurnContractNote(turnContract);
      if (tcNote) lines.push(tcNote);
      if (composeConductor?.note) lines.push(composeConductor.note.trim());
      if (composeSentencePlan?.note) lines.push(composeSentencePlan.note.trim());
      if (composeRun?.note) lines.push(composeRun.note.trim());
      // 2026-11-21 作業員L（台帳 #466・WRITER_HOOKED_PRESS／WRITER_LATENT_KIND・既定 off・writer-decided-lines.ts）: 書き手に届いていなかった欄（刺さった所・潜在の種類）を1行ずつ
      if (!isFollowUp) {
        const bm = (brainMeta ?? null) as unknown as Record<string, unknown> | null;
        if (writerHookedPressOn()) { const l = writerHookedLine(bm); if (l) lines.push(l); }
        if (writerLatentKindOn()) { const l = writerLatentKindLine(bm, latentKindOf); if (l) lines.push(l); }
      }
      // 2026-11-23 作業員A（竹内さん 11/23 P0・#662 統括の受け持ち表）: 設計図（compose_plan）が作られなかった番の理由を控える（記録だけ・WATCH_COMPOSE_PLAN と同じ既定 on）。
      //   7日の見張りの番で設計図があったのは下書き 128 のうち 9＝文の統括の欄（役目ごと・今の状況）が 4〜5% しか届かない元。どの条件で外れているかを数える
      void (async () => {
        try {
          const w = await import("@/app/lib/compose-plan-watch");
          // 2026-11-24 作業員A: 使い回して作った番は印だけ残す（cached＝同じ番の取り置き・stale＝前の発言の判断）
          if (w.watchComposePlanOn() && conversationId && composeSentencePlan && composePlanGateNow.reused) { noteWatchMaterials(conversationId, "reply", "compose_plan_reuse", { at: new Date().toISOString(), reused: composePlanGateNow.reused } as unknown as Record<string, unknown>); return; }
          if (!w.watchComposePlanOn() || !conversationId || composeSentencePlan) return;
          const reason = !composeSentencePlanOn() ? "off" : isFollowUp ? "follow_up" : isTemplateOptimize ? "template" : postApplyConversation ? "post_apply" : !brainMeta ? "no_meta" : isCachedMeta ? "cached_meta" : !brainFreshForMessage ? "not_fresh" : "other";
          noteWatchMaterials(conversationId, "reply", "compose_plan_skip", { at: new Date().toISOString(), reason, source: String((brainMeta as { source?: unknown } | null)?.source ?? ""), level: String((brainMeta as { enforcement_level?: unknown } | null)?.enforcement_level ?? "") } as unknown as Record<string, unknown>);
        } catch { /* 記録だけ */ }
      })();
      // 2026-11-13 作業員22（統括役・測りの土台）: 設計図・書き手の注記の指紋と先頭・受け渡しの漏れ・届いた数を見張りの行（line_watch_turns.materials.reply.compose_plan）に（WATCH_COMPOSE_PLAN=on・既定 off）
      void (async () => {
        try {
          const w = await import("@/app/lib/compose-plan-watch");
          if (!w.watchComposePlanOn() || !conversationId || isFollowUp || isTemplateOptimize) return;
          const meta0 = (brainMeta ?? {}) as unknown as Record<string, unknown>;
          const [{ handoffLeaks, handoffCarried }, dc, ds] = await Promise.all([import("@/app/lib/compose-sentence-plan"), import("@/app/lib/delivery-check"), import("@/app/lib/decided-subfields")]);
          const d = dc.deliveryCheckOf(meta0);
          const sv = ds.subValuesOf(meta0);
          noteWatchMaterials(conversationId, "reply", "compose_plan", w.composePlanWatchOf({
            digest: composeSentencePlan?.digest ?? null, rows: composeSentencePlan?.plan.rows ?? null, planNote: composeSentencePlan?.note ?? null, contractNote: tcNote || null,
            // 2026-11-21 作業員M（#483）: 役目ごとの注記を別に控える（連携の地図 conductor.compose_roles の値の来る所）
            rolesNote: composeSentencePlan?.rowsV2 ? (briefRolesNote(composeSentencePlan.rowsV2, brainMeta) || null) : null,
            // 2026-11-22 作業員M（連携の地図 writer.situation の値の来る所）: 今の状況の記録の書き手への注記（SITUATION_WRITER_NOTE=on の時だけ中身がある）
            situationNote: situationWriterNoteOn() ? (situationWriterNote((brainMeta as Record<string, unknown> | null)?.situation_now, Date.now()) || null) : null,
            leaks: composeSentencePlan?.note ? handoffLeaks(meta0, composeSentencePlan.note) : [], carried: handoffCarried(meta0, composeSentencePlan?.note ?? ""), delivery: { rate: d.rate, subRate: d.subRate }, subs: Object.keys(sv).filter((k) => sv[k]),
          }) as unknown as Record<string, unknown>);
        } catch (e) { console.warn(JSON.stringify({ tag: "watch:compose-plan-failed", error: e instanceof Error ? e.message : String(e) })); }
      })();
      const tcBrain = turnContract?.source === "brain";
      // 2026-10-09 調査の担当: effectiveReplyDirection はブレインの方向が14番目（早い者勝ちの型が先）。本質がある時はブレインの方向（中身）を型より上に置き、どちらが使われたかを記録する
      // 2026-11-06 作業員9（弱い所 322・REPLY_DIRECTION_KEEP=on・既定 off）: 条件の番は方向の文に竹内さんの形の継続の約束を1文（59%・app/lib/reply-direction-keep.ts）
      const brainDirTop = tcBrain && brainFreshForMessage && !isCachedMeta ? replyDirectionWithNoViewing({ customerText: customerMsgUnits.join("\n") || (message ?? ""), appeal: (brainMeta as { appeal_timing?: AppealDecision } | null | undefined)?.appeal_timing ?? null, direction: replyDirectionWithKeep({
        direction: brainDirForGen(brainMeta?.reply_direction), scene: resolveReplyScene({ customerText: message ?? "" }).scene, customerText: customerMsgUnits.join("\n") || (message ?? ""),
        staffToday: recentMessages.filter((m) => m.sender === "staff" && m.createdAt && jstParts(m.createdAt).d === jstParts().d && jstParts(m.createdAt).m === jstParts().m).map((m) => m.text ?? ""),
        firstContact: isFirstEverReplyFromMsgs === true, nearKeepShare: composeNearKeepShare,
      }) }) : null;
      // 2026-12-11 作業員D（W18・竹内さん 12/11「ブレイン基準で連携」・BRAIN_DIR_FULL 既定 off）: 160字で切ると後半の手（内覧の段取り等）が書き手に届かない → 600字まで全文・超える時は要の文を残す（app/lib/brain-dir-full.ts）
      if (brainDirTop) { const bdOn = brainDirFullOn(); lines.push(`- 🧠 ブレインの返信の方向（中身・上の本質と同じ側）: ${brainDirForWriter(brainDirTop, bdOn)}`); if (bdOn && brainDirTop.length > BRAIN_DIR_OLD_CUT) console.info("[brain-dir-full]", JSON.stringify({ conversationId, len: brainDirTop.length })); }
      // 2026-11-07 作業員9（竹内さん「下書きを通ごとに分けて出す」・REPLY_SPLIT_WRITER 既定 off）: ブレインが返信を2〜3通に分けると決めた番
      //   （作業員7の meta.send_sequence_reply_count）だけ、通ごとの役目と分け目の印「---」を1行（app/lib/reply-split.ts）
      const splitCount = replyCountOf(brainMeta as { send_sequence_reply_count?: unknown } | null);
      const splitNoteLine = replySplitWriterNote(splitCount,
        ((brainMeta as { send_sequence?: Array<{ slot?: string; role?: string }> } | null)?.send_sequence ?? [])
          .filter((x) => x?.slot === "reply" && typeof x.role === "string").map((x) => String(x.role)));
      if (splitNoteLine) { lines.push(splitNoteLine); console.info("[reply-split]", JSON.stringify({ conversationId, count: splitCount })); }
      // 2026-11-12 作業員7（REPLY_SPLIT_WRITER_SELF・既定 off）: ブレインが通数を決めていない番は、書き手が竹内さんの2つの分け方（別の要件／次の一歩）で自分で決める
      const splitSelfLine = replySplitSelfNote(splitCount);
      if (splitSelfLine) { lines.push(splitSelfLine); console.info("[reply-split-self]", JSON.stringify({ conversationId })); }
      // 2026-11-05 作業員9（弱い所 324・KB P1 9fd703f4）: 2段の確認の方向の結び「確認出来次第ご連絡」が下の【管理会社の状況】の「明日」より勝っていた＝
      //   夜の管理会社への確認だけ、方向のすぐ下で結びの前に「本日管理会社営業時間外の為、明日」を入れさせる（判断・結びの言葉は変えない・MGMT_NIGHT_CLOSING=on・既定 off）
      if (mgmtNightClosingOn() && /確認出来次第ご連絡/.test(`${brainDirTop ?? ""}\n${effectiveReplyDirection ?? ""}`)) {
        const nightLine = nightMgmtClosingLine({ hour: getJSTHour(), saturday: getJSTDayOfWeek() === 6, allowed: confirmCtx.allowed, object: confirmCtx.object, splitOn: mgmtHoursSplitEnabled(), topicText: customerMsgUnits.join("\n") || (message ?? "") });
        if (nightLine) { lines.push(nightLine); console.info("[mgmt-night-closing]", JSON.stringify({ conversationId, object: confirmCtx.object })); }
      }
      console.info("[turn-contract:direction]", JSON.stringify({ tc: turnContract?.source ?? null, brainTop: !!brainDirTop, typeWonOverBrain: !!brainDirTop && !!effectiveReplyDirection && effectiveReplyDirection !== brainDirTop }));
      lines.push(tcBrain
        ? `- 🎯 返信の形（場面の型）: ${ackShape ?? effectiveReplyDirection ?? fallbackDirection}（※この型は開口語・字数・締めの形だけに使う。何に答える・何を約束するかは上の【🧭 この番の本質】が優先。ぶつかる中身は書かない）`
        : `- 🎯 返信の方向性: ${effectiveReplyDirection ?? fallbackDirection}（返信全体をこの1点に収束させる。関係ない話題を足さない）`);
      // 2026-09-23 竹内「スタッフの文の生成との間でブレインの部分にギャップがある」:
      //   上の方向性は早い者勝ちの型で決まり、ブレインの reply_direction は採用されなければ
      //   **生成プロンプトに1文字も入らない**（実測で56.3%が差し替わっていた）。
      //   型（どう書くか）はそのまま、ブレインの中身（何について書くか）を1行足す。詳細は brain-specific-note.ts
      // 2026-10-08: 本質（ブレイン）がある番は「🧠 今回ブレインが掴んだ中身」は本質に含まれる＝出さない（二重にしない・旧は「型を優先」と書いていた）
      const brainSpecific = tcBrain ? "" : buildBrainSpecificNote({
        brainDirection: brainDirForGen(brainMeta?.reply_direction),
        effectiveDirection: effectiveReplyDirection,
        fresh: brainFreshForMessage && !isCachedMeta,
        // 型が「新しい提案をしない」と言っている場面（ここで足すと書けと書くなの衝突になる）
        noNewProposalScene: isViewingCancel || !!negativeDetail.kind || isPostStrongRecommendation
          || isGratitudeReplyTPO || isTemporaryLeaveMsg || isThinkingMsg,
      });
      if (brainSpecific) lines.push(brainSpecific);
      // 2026-09-23 竹内「行う（固定の事実を別枠で必ず渡す）」:
      //   会社として答えが決まっている事（店舗の有無・緊急連絡先のルール・キャンセルできる時期）を
      //   AI が知らずに作文していた。聞かれた時だけ確実に渡す。詳細は app/lib/company-facts.ts
      //   ⚠ 物件・保証会社によって変わる事は入れない（竹内「物件によって保証会社に違いあるから適当に答えない」）
      // 2026-10-15 軸の直し: ブレインの「何について」で会社の事実の材料を選ぶ（内覧当日の駐車場＝car_visit・物件の駐車場の空き＝渡さない）
      const tcAbouts = turnContract?.source === "brain" ? turnContract.asks.map((a) => a.axis?.about).filter((x): x is NonNullable<typeof x> => !!x) : [];
      // 2026-11-29 作業員A（#881）: 段階で読む会社の事実（住居用のみ 等）は、段階の入れ物で on の物だけ渡す（既定 off＝今と同じ）
      const cfStaged = companyFactsEnabledStaged();
      const cfFarCtx = cfStaged.has("COMPANY_FACT_OUT_OF_AREA_INTRO") ? farAreaInTexts(historyMsgs.map((m) => m.text ?? null)) : false; // 2026-12-15 作業員W2（92b034a2・既定 off）: 前の通に関西の外の所在地＝地名の無い内覧の問いにも他県の答えの形
      const companyFacts = buildCompanyFactsNote(message, { account: convAccount, abouts: tcAbouts, enabledStaged: cfStaged, farAreaContext: cfFarCtx }) + brandCostOverrideNote(convAccount);   // 10/08 Q11・Q-C ブランド別
      if (companyFacts) lines.push(companyFacts.trim());
      // 2026-11-05 竹内さん No.10: 延滞歴・カードローン等の審査の不安への一般の答え（独立系の保証会社の知識・材料は guarantor-companies のマスタ側）
      { const shn = buildScreeningHistoryNote(message); if (shn) lines.push(shn.trim()); }
      // 2026-10-02 ⑫ 竹内さん「相場の知識は物件検索ブレインからもらう形」: ブレインがこの発言で受けた相場の材料（meta.rent_market・
      //   物件検索のブレインの1つの元 area-rent-server から）。このメッセージについての材料なので fresh の時だけ使う。数字は材料の文の物だけ
      if (brainLocalFresh) {
        const rentNote = buildRentMarketNote((brainMeta as Record<string, unknown> | null)?.rent_market as RentMarketForReply | undefined);
        if (rentNote) lines.push(rentNote);
      }
      // 2026-09-23 S1 の実測: フォームの貼り返し（審査面柔軟にサポート）をお客様の言葉と取り違え、審査の話を足す下書き 2/31（実送信 0/31）
      const templateEcho = buildTemplateEchoNote(message);
      if (templateEcho) lines.push(templateEcho);
      // 2026-09-23 生成プロンプトを書き出して分かった穴:
      //   お客様の発言が「承知いたしました」等で始まると場面が【検討中フォロー】と読まれ、
      //   必ず含める内容が「急かさない受け止め＋ピックアップ宣言」になって、事実はプロンプトに
      //   入っているのに質問に答えない（『ご来店の際に…』と店舗訪問を受け入れた回もあった）。
      //   ブロックの中で「必ず答える」と書くだけでは弱く、3回中1回しか直らなかった。
      //   → **必ず含める内容そのものに足す**（同じ強さにする。受け止めとは両立するので打ち消し合わない）。
      //   実データでは 2.0%（120日で48件）と少ないが、自動返信では事故になる場面。
      const factTopics = buildCompanyFactsNote(message, { account: convAccount, abouts: tcAbouts, enabledStaged: cfStaged, farAreaContext: cfFarCtx })
        ? [`お客様が聞いている会社の事実（上の【🏢】の内容）への直接の回答`]
        : [];
      // 10/15: 了承の返事の番は前の約束の中身（確認・見積・ピックアップの進行）を必ず含める内容から外す（ack_form と書けと書くなを並べない）
      // 2026-10-16 下書きの関所（q157）: 支える一言は締めの行・本質の帯に置いても生成が書かない（3回中0回・録音で確認）→ 必ず含める内容にも同じ1つの値を足す
      const supportTopic = turnNeedsSupport(turnContract) ? ["最後に一言で支える（「無事ご入居間に合いますように最善を尽くさせて頂きます！！」の形・お客様の事情に合わせて）"] : [];
      const mustInclude = [...factTopics, ...(ackFollowForm ? effectiveKeyTopics.filter((t) => !ackFormDropTopic(t)) : effectiveKeyTopics), ...supportTopic];
      if (noUnasked.note) lines.push(`- ⚠ ${noUnasked.note}`);
      if (viewAdd.note) lines.push(`- ⚠ ${viewAdd.note}`);
      if (mustInclude.length) {
        lines.push(`- ✅ 必ず含める内容（${mustInclude.length}件すべて必須）: ${mustInclude.join(" / ")}`);
        lines.push("  → 各項目を返信本文で最低1文、明示的に扱うこと。1つでも欠けた返信は不合格。ただし箇条書きの丸写しではなく会話の流れに自然に織り込む");
      }
      if (activeAvoidTopics.length) {
        if (isThinkingMsg && consideringDoorOn && !consideringCloseOn) lines.push(`- ${CONSIDERING_DOOR_EXEMPT_NOTE}`);
        lines.push(`- 🚫 今回は ${activeAvoidTopics.join(" / ")} には触れない（言い換え・同義語も禁止: 「来阪」なら「大阪にお越し」「お越しの際」等の来訪誘導全般、「見積書」なら「お見積り」「費用のご案内」等も含む）。代わりに「${ackShape ?? effectiveReplyDirection ?? fallbackDirection}」の方向性に沿った具体アクション・事実情報で返信を構成すること。本文を書き終えたら各語について自己チェックし、該当する文があれば削除して書き直すこと`);
      }
      // 2026-10-08 11巡目（r12 の調査④⑥）: 直前2通（AIX を含む）の約束・誘いを繰り返さない／物件を1度も送っていない番は「新着で出次第」を書かない
      if (!isTemplateOptimize) {
        const lastTwoStaff = recentMessages.filter((m) => m.sender === "staff" && !!(m.text ?? "").trim() && !/^\s*\[(?:画像|動画|スタンプ|ファイル)\]\s*$/.test(m.text ?? "")).slice(-2).map((m) => m.text ?? "");
        // 2026-10-08: 本質（turn-contract）がある番は「もう言った事」は本質の一覧に入っている（同じ repeatCandidates）＝11巡目の注記は出さない（二重にしない）
        const nr = turnContract && turnContract.alreadySaid.length ? "" : noRepeatNote(lastTwoStaff, resolveReplyScene({ customerText: message }).scene);   // 受けだけかは語の場面（形）で十分
        if (nr) lines.push(nr);
        const na = noNewArrivalNote(ledger.facts.propertiesSentCount);
        if (na) lines.push(na);
        // 2026-12-23 作業員W1（竹内さんの決め 470df100・HOLD_NEW_ARRIVAL_PIERCE 既定 off）: 保留の番の新着の一言（型の方向の末尾に足さなかった番・刺さっている番の「書かない」）
        //   本質（ブレイン）がある番は型が「形だけ」になる（ぶつかる中身は書かない）＝型の末尾だけに頼らず注記も出す
        const hna = holdNewArrivalWriterNote(holdNa, holdNaInDirection && !tcBrain);
        if (hna) lines.push(hna);
        if (hna || holdNaInDirection) { noteWriterMark("hold_new_arrival"); console.info("[hold-new-arrival]", JSON.stringify({ conversationId, state: holdNa?.state ?? null, dir: holdNaInDirection })); }
        // 2026-10-08 竹内さん: 了承だけ（了解です・わかりました）への3行の型／締めの何卒の付け方（竹内さんの手打ちの率・takeuchi-reply-form-r13.ts）
        const ackOnly = isAckOnlyAgree(message);
        if (ackOnly) lines.push(relaxAckOpener(ACK_ONLY_NOTE)); // 2026-12-04 作業員D: ACK_OPENER_EITHER（既定 off）で開口を「はい😊！！」か「はい！！」に緩める
        const nn = nanisotsuNote({ scene: resolveReplyScene({ customerText: message ?? "" }).scene, isFirstContact: isFirstEverReplyFromMsgs === true, ackOnly, cell: pairContext.ruleId }); // cell: 12/29 #2058（2回目以降の PS_CONDITION_CHANGE は NANISOTSU_END_ROLE_PS_COND で通の終わり方の注記）
        if (nn) lines.push(nn);
        const sit = buildSituationNote(message);   // r12 の調査⑧: お客様の事情（審査の不安・お金の用意・同居の相談・人生の出来事…）。CUSTOMER_SITUATION_R11=off
        if (sit) lines.push(sit);
      }
      if (lines.length === 0) return "";
      return `\n【📍 場面と返信方針 — ハードゲートの次に優先。AIX-META戦略・フェーズ別パターンより上位】\n${lines.join("\n")}\n`;
    })();
    // 2026-09-15 竹内（yasuki 事例）「お客さん昨日の返信で明日と言っている。もう今日なので、明日入れない。日本時間基準に考える」:
    //   お客様の言葉の「明日」はお客様が言った日から数えた日。返信が日をまたいだら「本日」（過ぎていれば日付に触れない）。
    //   実データ（180日）: 同じ日の返信55件はスタッフも「明日」33件だが、日をまたいだ9件は「明日」0件（本日3・日付に触れない6）
    const relativeDayNote = lastCustomerMsgAt
      ? buildRelativeDayNote(message, Date.parse(lastCustomerMsgAt), Date.now())
      : "";
    if (relativeDayNote) console.log(JSON.stringify({ tag: "reply:relative-day-note", conversationId, customerAt: lastCustomerMsgAt }));
    // 2026-09-16 竹内（𝒮 さん事例）「先ほどって入ってるけど、そこは先ほどではない。日付の把握が出来ていない」:
    //   会話履歴の行（「スモラ: …」）には時刻が無く、8日前の自分の発言を「先程」と書いていた。行の形は多くの処理が依存しているので変えず、
    //   時刻だけを別ブロックで渡す（こちらの最後の発言・お客様の最新メッセージ・今）。出口の決定論（applySurfaceFixes）が保険
    const lastStaffMsgAtForClock = [...recentMessages].reverse()
      .find((m) => m.sender === "staff" && !!m.text && !/^\s*\[(?:画像|動画|スタンプ|ファイル)\]\s*$/.test(m.text) && m.createdAt && !Number.isNaN(Date.parse(m.createdAt)))?.createdAt ?? null;
    const conversationClockNote = buildConversationClockNote(
      lastStaffMsgAtForClock ? Date.parse(lastStaffMsgAtForClock) : null,
      lastCustomerMsgAt && !Number.isNaN(Date.parse(lastCustomerMsgAt)) ? Date.parse(lastCustomerMsgAt) : null,
      Date.now(),
    );
    // 2026-12-10 作業員L2（竹内さん「日付把握していない等も含めて根本的な部分の土台」・PROMPT_TIME_WORDS_LEDGER・既定 off）:
    //   履歴の行に日付が無いので、時の言葉（年明け・来月・明日・〇月・先日…）を含む前の日の発言だけ発言日・何日前つきで渡す（time-words-ledger.ts・aya ae321772 の型）
    const timeWordsLedgerNote = timeWordsLedgerOn()
      ? buildTimeWordsLedger(recentMessages.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.createdAt ?? null })), Date.now())
      : "";
    if (timeWordsLedgerNote) console.log(JSON.stringify({ tag: "reply:time-words-ledger", conversationId, rows: (timeWordsLedgerNote.match(/・\d{1,2}\/\d{1,2}（/g) ?? []).length }));

    // brain誘導型フェッチ仕様（v1: baseline = 従来動作と同一。T1動的選択は次フェーズ）
    // S-2: RAG（知識・実例・フレーズ）は searchState（viewing/closed_lost は proposing に畳んだ5段階）で引く
    const fetchSpec = buildBrainFetchSpec(brainMeta, searchState, tierResult);
    const analysisContext = fetchSpec.analysisContext;

    // ── T1動的選択の監視ログ（Promise.all 前に spec の発火内容を記録） ──
    if (!isTemplateOptimize) {
      logWatchMaterial(JSON.stringify({ tag: "step2-spec", tier: tierResult.tier, spec: {   // 2026-10-08 8巡目: 見張りにも控える
        lossPatterns: fetchSpec.lossPatterns, adaptRules: fetchSpec.adaptRules, applyingPatterns: fetchSpec.applyingPatterns, viewingPatterns: fetchSpec.viewingPatterns,
        // M系T1動的選択の実発火率計測用（AIX-METAフル活用 2026-08）
        filterTopics: fetchSpec.knowledge.filterTopics,
        excludeReplyRe: fetchSpec.examples.excludeReplyRe?.source ?? null,
        boostStates: fetchSpec.examples.boostStates,
        knowledgeLimit: fetchSpec.knowledge.limit,
        // 2026-09-13: analysisContext は検索の問いに入れなくなった（文書と同じ構成の問いに変更）。長さは観測用に残す
        analysisContextLen: analysisContext?.length ?? 0,
      } }), conversationId);
    }

    // ── Step2: 残りを並列実行（実例検索はパターンキーワード付きクエリで実行）
    // 各フェッチはエラーでも生成を止めない（knowledgeなし・実例なしで生成続行）
    // 2026-09-27 竹内「AIXのあとのひとこと」: 🟣 AIX モードは学習ルール（adaptation_improvement_rules）の代わりに、同じテンプレのスタッフの実送信を手本にする
    const staffExamplesPromise = (isTemplateOptimize && aixSourceMessage)
      ? fetchStaffTemplateExamples(supabase, {
          templateId, templateLabel, templateCategory, pickerMode: aixPickerMode, conversationId: conversationId ?? templateReplayExcludeConv, before: templateReplayBefore,
        })
      : Promise.resolve(null);
    // ─── 2026-10-07 場面の整理（reply-scene.ts・唯一の場面の判定）: 材料の取捨・PHASE_GUIDE の絞り・手本の並べ替えに使う ───
    //   テンプレ最適化（AIX の続き）は返信の場面ではないので使わない。戻す: REPLY_SCENE_MATERIALS=off
    // 2026-10-08 11巡目（竹内「場面の読み取りを、ブレインの判断に寄せる。ブレインが判断」）: ブレインが今の番を見て判断した時（brainLocalFresh）は
    //   ブレインの意図・質問・条件変更・迷い・AIX を主に場面を決める（app/lib/reply-scene-brain.ts）。語の場面はブレインが判断していない時の予備。
    //   戻す: REPLY_SCENE_BRAIN=off ／ テストの会話だけ testFlags.scene_brain="off"|"on"
    const replySceneResolved = isTemplateOptimize ? null : resolveReplySceneBrainFirst({
      customerText: message,
      enabled: replySceneBrainEnabled(process.env, testFlags.scene_brain ?? null),
      brain: brainMeta ? {
        fresh: brainLocalFresh,
        intent: brainMeta.customer_intent ?? null,
        questions: brainMeta.customer_questions ?? null,
        conditionChangeType: brainMeta.condition_change_type ?? null,
        conditionChangeScope: (brainMeta as { condition_change_scope?: string | null }).condition_change_scope ?? null,
        hesitancy: brainMeta.hesitancy_pattern ?? null,
        action: rawAction,
        replyMode: (brainMeta as { reply_mode?: string | null }).reply_mode ?? null,
      } : null,
    });
    const replyScene: ReplyScene | null = replySceneResolved?.scene ?? null;
    // 2026-11-03 作業員6 場面の技能の決まりの本（SCENE_SKILLS=on・既定 off・設計知見の木を場面で切る・1時間の控え）。失敗は ""（返信は止めない）
    const sceneRuleBookNote = sceneSkillsOn() && replyScene && !isTemplateOptimize
      ? await import("@/app/lib/scene-skills-server").then(async (m) => {
          const sk = await m.loadSceneSkill(replyScene);
          console.log(JSON.stringify({ tag: "gen:scene-skill", conversationId, scene: replyScene, version: sk.version, rules: sk.writer.rules.length }));
          if (sk.writer.rules.length) noteWriterMark("scene_skills", sk.writer.rules.length); // 2026-12-01 作業員A（書き手の印・記録だけ）
          return `\n\n${ruleBookNote(sk.writer.rules, replyScene)}`;
        }).catch((e) => { console.warn(JSON.stringify({ tag: "gen:scene-skill-failed", error: e instanceof Error ? e.message : String(e) })); return ""; })
      : "";
    // 2026-11-11 作業員9（竹内さん「返信の部分も俺の考え方理解できればより精度高くなる」・KB 60931c54）: WRITER_OWNER_BOOK=on（既定 off）の時だけ、
    //   竹内さんの考え方の本の「書き方」の行（決まり＋なぜ＋しない）を場面・近さ・状況の印で最大3枚、場面の決まりの後ろに足す。2.5秒まで・無ければ足さない
    let ownerWriterBookNote = "";
    if (!isTemplateOptimize) {
      try {
        const { ownerBookWriterOn } = await import("@/app/lib/owner-thinking-book");
        if (ownerBookWriterOn(replyScene)) {
          const { ownerBookForTurn } = await import("@/app/lib/owner-thinking-book-server");
          const ob = await Promise.race([
            ownerBookForTurn(supabase, { scene: replyScene, customerTurn: message, lastStaff: lastStaffMsgForSearch ?? null, sentProps: ledger.facts.propertiesSentCount, promise: ledger.facts.pickupPromisedUnfulfilled || /確認させて頂きます|確認出来次第|お送りさせて頂きます/.test(lastStaffMsgForSearch ?? ""), forWho: "writer" }),
            new Promise<null>((r) => setTimeout(() => r(null), 2_500)),
          ]);
          if (ob?.block) ownerWriterBookNote = `\n\n${ob.block}`;
          logWatchMaterial(JSON.stringify({ tag: "gen:owner-book", conversationId, scene: replyScene, cards: ob?.cards.map((c) => c.id8) ?? [], marks: ob?.marks ?? null, ms: ob?.ms ?? null, timeout: ob === null, ...(ob?.err ? { err: ob.err } : {}) }), null);
        }
      } catch (e) { console.warn(JSON.stringify({ tag: "gen:owner-book-failed", error: e instanceof Error ? e.message : String(e) })); }
    }
    if (replySceneResolved && replySceneResolved.scene !== replySceneResolved.wordScene) {
      console.log(JSON.stringify({ tag: "gen:scene-brain", conversationId, word: replySceneResolved.wordScene, scene: replySceneResolved.scene, evidence: replySceneResolved.evidence, dragged: replySceneResolved.dragged.length }));
    }
    const sceneMaterialsOn = !!replyScene && sceneMaterialsEnabled(process.env, testSceneMaterials);
    logWatchMaterial(JSON.stringify({ tag: "gen:scene", conversationId, scene: replyScene, evidence: replySceneResolved?.evidence ?? null, source: replySceneResolved?.source ?? null, wordScene: replySceneResolved?.wordScene ?? null, materials: sceneMaterialsOn ? "on" : "off", override: testSceneMaterials }), isTemplateOptimize ? "" : null);   // 2026-10-08 8巡目: 見張りにも控える（AIX の続き文は返信の番でないので控えない＝""）
    const [knowledgeResult, examples, phraseList, autoSummary, dbRules, fetchedSummaryJson, quotedContextNote, templateAdaptRules, categoryAdaptationRules, groundTruth, finalCheckRules] = await Promise.all([
      fetchKnowledge(searchState, message, analysisContext, conversationId, fetchSpec, brainMeta, lastStaffMsgForSearch, lastAixHistoryText,
        // 2026-09-13: 新しい判断（fresh かつ分析の省略でない）の時だけ、推奨 AIX・質問・話題・返信の方向で並べ替える
        brainLocalFresh && brainMeta
          ? { action: effectiveAction, words: extractMetaKeywords([...(brainMeta.customer_questions ?? []), ...(brainMeta.key_topics ?? []), brainMeta.reply_direction ?? null]) }
          : null,
        // 2026-09-22 𝓡さん事例: こちらの物件の送り返しの時は「お客様が見つけた物件」前提のナレッジを見せない（手本と同じ語）
        ownPropertyReturnedAll ? CUSTOMER_FOUND_PROPERTY_VOCAB : null, turnContract?.source === "brain")
        .catch((err) => { console.error("[generate-reply] fetchKnowledge失敗 — knowledgeなしで生成続行:", err); return { text: "", phraseHits: 0, topPrinciples: [] as KnowledgeRow[] }; }),
      // 2026-09-19 竹内（慶次事例）: 手本の前提フィルタに**行動台帳の事実（場面）**と**内覧の鮮度**を渡す
      //   「内覧挨拶は当日にAIXからおこなうなら分かるが、持ち越したことで変な文になっていた」
      //   → 直近の内覧の動きからの経過日数を出して、14日より前なら内覧のお礼の手本を見せない
      // 2026-09-27 竹内「AIXのあとのひとこと」: 🟣 AIX モード（テンプレ最適化＋aixSourceMessage）では返信の手本（他のお客様への返信 RAG）を見せない。
      //   再生（DeepSeek）で、手本の「アーバネックス本町Ⅱ505号室」の号室がタクヤさんの見積書の一言に混ざった（6回中2回「サザンネスト住ノ江駅前505号室」）。
      //   一言の形の手本は staffExamplesPromise（同じテンプレのスタッフの実送信・他のお客様の中身は伏せ済み）が受け持つ。手本は動的ブロックなのでキャッシュは変わらない
      (isTemplateOptimize && aixSourceMessage) ? Promise.resolve("") :
      fetchExamples(searchState, message, isFollowUp ? lastStaffMsgForSearch : undefined, analysisContext, fetchSpec, brainMeta, lastStaffMsgForSearch ?? null, brainFreshForMessage && !isCachedMeta,
        {
          viewingInvited: ledger.facts.viewingInvited,
          meetingPlaceSent: ledger.facts.meetingPlaceSent,
          propertiesSentCount: ledger.facts.propertiesSentCount,
          estimateSent: ledger.facts.estimateSent,
          daysSinceViewingMove: daysSinceViewingMove(recentMessages.map((m) => ({ text: m.text, createdAt: m.createdAt })), Date.now()),
          ownPropertyReturnedAll,
        },
        sceneMaterialsOn ? replyScene : null, testExcludeReplyText)
        .catch((err) => { console.error("[generate-reply] fetchExamples失敗 — 実例なしで生成続行:", err); return ""; }),
      getCachedPhrases(fetchSpec.phrases.categories)
        .catch((err) => { console.error("[generate-reply] getCachedPhrases失敗 — フレーズなしで生成続行:", err); return [] as string[]; }),
      // ai_summaryがない場合のみ条件テキスト+履歴から即席合成（Haiku・並列なので遅延ゼロ）
      !customerSummary && customerConditions
        ? synthesizeCustomerContext(customerConditions, customerName, history)
        : Promise.resolve(""),
      // 5巡目（10/07）: testFlags.rules_retire=on（テストの会話だけ）は無効にする6本を外して取り直す（空いた枠に入る次のルールまで本番の無効化後と同じ）
      // 6巡目（10/07）: testFlags.rules_r6=on は見直しの後（v2 の並び＋無効にする行を外す＋直す行の文を差し替え）・off は今の本番（v1 の並び・そのまま）
      (testFlags.rules_r6 === "on" || testFlags.rules_r6 === "off"
        ? fetchPromptRules("generate_reply", { conversation_state: currentState, is_first_reply: String(isFirstEverReplyFromMsgs ?? false) }, true, false,
            testFlags.rules_r6 === "on" ? { keys: [...R6_RETIRE_KEYS] } : {},
            testFlags.rules_r6 === "on" ? { order: "v2", textOverrides: R6_TEXT_OVERRIDES } : { order: "v1" })
        : testFlags.rules_retire === "on"
        ? fetchPromptRules("generate_reply", { conversation_state: currentState, is_first_reply: String(isFirstEverReplyFromMsgs ?? false) }, true, false, { keys: [...RETIRE_RULE_KEYS] })
        : getCachedPromptRules("generate_reply", {
        conversation_state: currentState,
        is_first_reply: String(isFirstEverReplyFromMsgs ?? false),
      }))
        .catch((err) => { console.error("[generate-reply] getCachedPromptRules失敗 — ルールなしで生成続行:", err); return ""; }),
      // 構造化サマリー: body未指定かつconversationIdありならDBから直接取得（regex往復の廃止）
      !bodySummaryJson && conversationId
        ? fetchSummaryJsonByConversation(conversationId, deepseekCutActive ? { cutoff: deepseekCutoff } : {})
        : Promise.resolve(null),
      // パターンA: 引用リプライの引用先コンテキスト（quoted_message_id → line_message_id JOIN）
      conversationId
        ? fetchQuotedContext(conversationId, deepseekCutActive ? { cutoff: deepseekCutoff } : {})
        : Promise.resolve(""),
      // テンプレート最適化モードのみ: 旧adaptルートのDB学習ルール2種を追加取得
      isTemplateOptimize ? fetchTemplateAdaptRules() : Promise.resolve(""),
      // 2026-09-27: 🟣 AIX モード（aixSourceMessage あり）では入れない。上位5件に食い違う物（「ご査収で締める」と「積極的な申込を提示」）・
      //   9/27 の禁止と逆の物（見積書「冒頭は〇〇さんお待たせ致しました」）が「必ず守ること」で入り、example_count はバッチの修正件数の水増しだった
      //   （analyze-template-modifications 252-281）。代わりに staffExamplesPromise（同じテンプレのスタッフの実送信）を見せる。🟠 は従来どおり
      isTemplateOptimize && templateCategory && !aixSourceMessage
        ? fetchCategoryAdaptationRules(templateCategory)
        : Promise.resolve(""),
      // 過去の会話セーブポイント + property_customers 条件 — final-check の正解データ兼プロンプト文脈
      // （旧: conversation_checkpoints を ascending limit 3 でインライン取得 → ローリング方式では最古を
      //  取ってしまうため fetchGroundTruth（最新1件 desc）に統一）
      fetchGroundTruth(conversationId, deepseekCutActive ? { cutoff: deepseekCutoff } : {}),
      // final-check 専用ルール（action_type="final_check"）: 3パス全てに注入して日々改善を反映
      // includeGlobal=false で global共通ルールを除外（生成用ルールの二重注入・プロンプト汚染を防ぐ）
      getCachedPromptRules("final_check", {}, false)
        .catch((err) => { console.error("[generate-reply] getCachedPromptRules(final_check)失敗:", err); return ""; }),
    ]);
    // ── ティア監視ログ ──
    if (!isTemplateOptimize) {
      console.log(JSON.stringify({
        tag: "step2-tier",
        tier: tierResult.tier,
        reason: tierResult.reason,
        staleAgeMs: tierResult.staleAgeMs,
        viaDirect: !!externalBrainGate,
        restoredAfterShown: brainGate?.restoredAfterShown ?? false,
        caller: generationCaller,
        brainSource: (brainMeta as Record<string, unknown> | null)?.["source"] as string | null ?? null,
        action: brainMeta?.action ?? null,
        conversationId,
      }));
      // 2026-10-08 8巡目（記録）: その番に返信へ渡った材料の大きさ（空＝取れなかった）を見張りの行に控える（line-watch-materials・戻す LINE_WATCH_MATERIALS=off）
      noteWatchMaterials(conversationId, "reply", "fetched", replyMaterialSizes({ knowledge: knowledgeResult.text, examples, phrases: phraseList, summary: autoSummary, rules: dbRules, quoted: quotedContextNote, templateAdapt: templateAdaptRules, categoryAdapt: categoryAdaptationRules, finalCheckRules }, { tier: tierResult.tier, phraseHits: knowledgeResult.phraseHits }));
    }
    // Build checkpoint note for prompt injection（ローリング累積方式: 最新1行が確認済み事実の全量）
    const checkpointNote = groundTruth.checkpointFacts
      ? `\n${CHECKPOINT_HEADER}\n${groundTruth.checkpointFacts}`
      : "";
    // 2026-12-05 作業員L 2代目（REPLY_CONDITION_TIERS・既定 off）: 条件の段（第一希望・第二希望）の1行をお客様の概要の後ろに（事実だけ・帖数は書かない・最大1.5秒）
    const replyTiersNote = isTemplateOptimize ? "" : await (await import("@/app/lib/reply-condition-tiers")).replyConditionTiersNote(supabase as never, conversationId).catch(() => "");
    const resolvedSummary = (customerSummary || autoSummary) + checkpointNote + replyTiersNote;
    const resolvedSummaryJson = bodySummaryJson ?? fetchedSummaryJson ?? undefined;
    // GAP-3: Cross-table deduplication — dbRules（ai_prompt_rules）と knowledge（ai_reply_knowledge）の
    // 内容重複を除去する。HUMAN-*/FEEDBACK-*がai_prompt_rulesとai_reply_knowledgeの両方に存在する場合、
    // knowledge側から重複エントリを除外してプロンプトへの二重注入を防ぐ。
    const knowledge = (() => {
      if (!dbRules || !knowledgeResult.text) return knowledgeResult.text;
      // dbRulesから個別ルールテキストを抽出（各行は「・{rule_text}」形式）
      const dbRuleTexts = dbRules.split("\n")
        .filter(l => l.startsWith("・"))
        .map(l => l.slice(1).trim())
        .filter(l => l.length >= 15);
      if (dbRuleTexts.length === 0) return knowledgeResult.text;
      // knowledgeの各行を検査し、dbRulesと重複する内容行を除外する
      return knowledgeResult.text.split("\n").filter(line => {
        // 番号付きリスト「1. 」プレフィックスを除去してコンテンツ部分を取得
        const content = line.replace(/^\d+\.\s*/, "").trim();
        if (content.length < 15) return true; // ヘッダー・区切り行等は保持
        return !dbRuleTexts.some(r => content === r || r.includes(content) || content.includes(r));
      }).join("\n");
    })();
    // ⑥ フレーズ二重注入対策: pgvectorナレッジで phrase 系が3件以上ヒットした場合、
    // 汎用フレーズ集は 12 → 4 件に絞る（関連性ゼロのフレーズ大量混入を防ぐ）
    const phrases = formatPhrases(phraseList, knowledgeResult.phraseHits >= 3 ? 4 : 12);


    // JST 当日（0:00〜23:59）で挨拶済み判定（AIX 自動返信も「挨拶済み」に数える。画像/動画のみは除く）。
    // G31: 同一ロジックを greeting.ts computeAlreadyGreetedToday へ移設（check-reply と同関数）。createdAt が無ければ undefined → フォールバック
    // 2026-10-13 竹内さん（ゆーた）「挨拶はお客さん1人につき1日一度」: 画面から渡る一覧に今日の送信（AIX・予約・グループ経由）がまだ無い時は
    //   DB の今日のこちらの送信でも確かめる（挨拶の事実が勝つ・足す向きを止めるだけ）。戻す: GREETING_ONCE_PER_DAY=off
    const alreadyGreetedFromList = computeAlreadyGreetedToday(recentMessages);
    const alreadyGreetedToday = alreadyGreetedFromList === false && greetingOncePerDayEnabled() && !isTemplateOptimize
      ? (await staffTalkedTodayFromDb(conversationId)) || false
      : alreadyGreetedFromList;

    // G32（2026-09-09 Fable5 じゅにあ事例・竹内方針）: 「お待たせ致しました」全廃。挨拶行は接触の事実（初回／催促／当日未挨拶／当日挨拶済み／夜間）、
    // 開口語は顧客メッセージの意味（classifyCustomerResponse）から確定。経過時間は audit にのみ保存し決定に使わない。
    // 生成プロンプト（buildGreetingNote）・後処理（enforceOpening）・final-check ⑦・tpo_debug.greeting の四者同名。
    // 夜間接頭辞は 22:00〜04:59 かつ直前スタッフ発言 60 分以上前のみ。
    const greetingDecision: GreetingDecision = resolveGreeting({
      customerName,
      isFirstEverReply: shouldPrependGreeting,
      alreadyGreetedToday: alreadyGreetedToday ?? false,
      recentMessages,
      jstHour: getJSTHour(),
      // 2026-10-28 1通の計画がある番は「催促のお詫び」の型を決め打ちしない（言葉の網 #18・実送信 0/11・お詫びを入れるかは計画の部品で）
      isProgressPush: !turnContract?.messagePlan && isProgressPushMessage(message, { isAckOnly: substance.isAckOnly }),
      isSubstantive: (t) => analyzeSubstance(t).has,
      customerKind: customerResponse.kind,
      customerSecondary: customerResponse.secondary,
      substanceKinds: substance.kinds,
      isDeliverableReply: isDeliverableReplyForGreeting,
    });
    // 2026-10-15 監査の残り #9: ブレインが書き出し（reply_opener）を決めた番は、開口語の決定（生成の【⏰ 挨拶ルール】の開口語・出口の enforceOpener）を
    //   ブレインの値にそろえる（旧は reply_opener が meta に届かず、決定論の opener と「実測の分布」だけで決まっていた）。
    //   挨拶の行（初回・1日1回・お待たせの禁止）と竹内さんが名指しした場面（openerStrict）はそのまま＝安全の線。戻す BRAIN_OPENER_META=off
    if (brainOpenerUseEnabled() && brainFreshForMessage && !isCachedMeta && !shouldPrependGreeting && !greetingDecision.openerStrict) {
      const bk = brainOpenerKind(normalizeBrainOpener((brainMeta as { reply_opener?: unknown } | null)?.reply_opener));
      if (bk && bk !== greetingDecision.opener) {
        console.log(JSON.stringify({ tag: "greeting:brain-opener", conversationId, from: greetingDecision.opener, to: bk }));
        greetingDecision.opener = bk;
        greetingDecision.openerReason = `ブレインの書き出し（reply_opener）＝${bk}`;
      }
      if (bk && !greetingDecision.openerAllowed.includes(bk)) greetingDecision.openerAllowed = [bk, ...greetingDecision.openerAllowed];
    }
    console.log("[greeting]", greetingDecision.kind, greetingDecision.opener, greetingDecision.reason, `audit.waitedMs=${greetingDecision.audit.waitedMs ?? "-"}`);

    const latestCustomerMsg = [...recentMessages].reverse().find(m => m.sender === "customer");
    const latestStaffMsg = [...recentMessages].reverse().find(m => m.sender === "staff");
    const isAmbiguousReply = !!latestCustomerMsg &&
      /^[\s　]*(ありがとう|ありがとうございます|はい|わかりました|なるほど|そうですね|了解|👍|🙏)[！。!、\s　]*$/.test(latestCustomerMsg.text?.trim() ?? "");
    const hadAggressivePush = !!latestStaffMsg &&
      /(お申込み|お申込|申し込み|お部屋(を)?抑え|お部屋抑えさせ|抑えさせて頂き)/.test(latestStaffMsg.text ?? "");
    if (isAmbiguousReply && hadAggressivePush) {
      autoHints.push({ at: "tail", text:
        "【受け身モード】直前に申込誘導を送りお客様が曖昧な返答をした。今回は追い込まず受け身で締めること。「ご都合のよい日時をお聞かせください！！」等の追い込みは絶対にしない。「お気軽にお申し付けください！！」「いつでもご連絡くださいね！！」等の柔らかい一言で締める。" });
    }
    // 2026-10-09 自動の指定（募集状況確認中・受け身モード）: 本質（ブレインの判断）がある番は材料の注記に下げ、replyHint（全ルールの上書き・AIX 判断を消す）にしない
    let autoHintMaterialNote = "";
    if (autoHints.length) {
      const toMaterial = turnContract?.source === "brain" && (process.env.TURN_CONTRACT_AUTOHINT ?? "").toLowerCase() !== "off";
      if (toMaterial) {
        autoHintMaterialNote = `\n【📎 自動の注記（材料・中身は【🧭 この番の本質】に従う）】\n${autoHints.map((h) => `- ${h.text}`).join("\n")}\n`;
      } else {
        const head = autoHints.filter((h) => h.at === "head").map((h) => h.text);
        const tail = autoHints.filter((h) => h.at === "tail").map((h) => h.text);
        // #7: 呼ぶ側の自動の手がかりは、旧と同じ並び（自動の head → 呼ぶ側の手がかり → tail）に戻す
        // 2026-10-20 確かめる人: REPLY_HINT_AUTO_MATERIAL が on の時は、呼ぶ側の自動の手がかりをここで上書きに混ぜず、下の材料の注記に回す
        //   （自動の注記がある T3 の番で、お客様の文の手がかりだけが上書きに残る抜けを塞ぐ）
        const autoOrigToMaterial = (process.env.REPLY_HINT_AUTO_MATERIAL ?? "").toLowerCase() !== "off";
        replyHint = [...head, ...(replyHintAutoOrig && !autoOrigToMaterial ? [replyHintAutoOrig] : []), ...(replyHint ? [replyHint] : []), ...tail].join("\n");
        if (!autoOrigToMaterial) replyHintAutoOrig = "";
      }
      console.log(JSON.stringify({ tag: "turn-contract:autohint", conversationId, toMaterial, n: autoHints.length }));
    }
    // 2026-10-15 #7: 呼ぶ側の自動の手がかり（お客様の文の語だけで作った物）。本質がブレインの番は材料の注記（AIX の注記・本文の安全・返信側の AIX の判断を残す）
    if (replyHintAutoOrig) {
      // 2026-10-20 竹内さん（設計知見 P1 d3fe3a9f・「他はないですか？」がそのまま下書きに出た）: 本質がブレインでない番（T3・ブレインの判断が捨てられた番）でも、
      //   お客様の文の語で作った手がかりを「指定生成モード（通常の生成ルールをすべて上書き）…指定内容: 〈お客様の文〉」にしない
      //   （指定内容＝お客様の文を本文に書いた）。材料の注記に下げる。戻す REPLY_HINT_AUTO_MATERIAL=off（本質がブレインの番だけ材料＝旧）
      const toMaterialAuto = turnContract?.source === "brain" || (process.env.REPLY_HINT_AUTO_MATERIAL ?? "").toLowerCase() !== "off";
      if (toMaterialAuto) {
        autoHintMaterialNote += turnContract?.source === "brain"
          ? `\n【📎 お客様の文から拾った手がかり（材料・中身と長さは【🧭 この番の本質】に従う）】\n- ${replyHintAutoOrig}\n`
          : `\n【📎 お客様の文から拾った手がかり（材料・返信の中身はお客様の発言と会話の流れから決める。ここに引いたお客様の文を本文に写さない）】\n- ${replyHintAutoOrig}\n`;
      } else {
        replyHint = [replyHintAutoOrig, ...(replyHint ? [replyHint] : [])].join("\n");
      }
      console.log(JSON.stringify({ tag: "reply-hint:auto", conversationId, toMaterial: toMaterialAuto }));
      replyHintAutoOrig = "";
    }

    // ─── テンプレート最適化モード: プロンプト最末尾に注入する上書きブロックを構築 ───
    // replyHintNote と同じ「最後に書いたルールが勝つ」スロットに置く。
    // 長さ制限（2〜3行等）はテンプレの長さを優先して解除するが、
    // 内覧日時・見積金額・空室確認結果・待ち合わせ場所の捏造禁止ゲートはそのまま効かせる。
    // 挨拶の行（入口の applyGreetingSwap・出口の applyDailyGreeting と同じ templateTalkedToday）。
    //   今日こちらが会話文を送った後は、LLM が【AIX物件情報】（AIX 本文の冒頭の挨拶）を写して挨拶を足していた（9/22 以降 9件・送った6件はスタッフが全部消した）
    const templateGreetingRule = templateTalkedToday
      ? "◆ 挨拶: 今日はこちらから既にメッセージを送っている続きの1通なので、冒頭の挨拶（お世話になっております／夜分遅くに失礼致します）は書かない。【AIX物件情報】や会話履歴の冒頭の挨拶も写さない（【⏰ 挨拶ルール】はテンプレート最適化モードでは無視。結び文は削除しない）"
      : "◆ 挨拶: テンプレートに冒頭挨拶が含まれている場合はそのまま維持する（【⏰ 挨拶ルール】はテンプレート最適化モードでは無視。「お世話になっております」等の挨拶・結び文を削除しない）";
    // 2026-09-27 竹内「AIXのあとのひとこと」: 🟣 の手本（同じテンプレのスタッフの実送信・他のお客様の中身は伏せ済み）
    const staffExamples = await staffExamplesPromise;
    const templateNote = isTemplateOptimize
      ? (() => {
          const pendingSection = pendingScheduledMessages
            .map((m) => m.text ?? "")
            .filter(Boolean)
            .join("\n\n---\n\n");
          const learnedRulesSection = [templateAdaptRules, categoryAdaptationRules]
            .filter(Boolean)
            .join("\n\n");

          // AIXカテゴリのテンプレート最適化: テンプレートの骨格に従い、AIX物件情報を事実参照として当てはめる
          if (aixSourceMessage) {
            return `\n\n【🟣✨ AIXテンプレート最適化モード（最優先 — 上記すべてのフェーズ別指示・長さ制限を上書き）】
テンプレートの骨格・構成を厳守しながら、AIX物件情報から事実を抽出して当てはめてください。
「AIXで生成」ボタンと同じ出力は絶対に禁止。テンプレートの構成が正解です。

◆ テンプレート骨格厳守: 【テンプレート原文】の段落数・文体・トーンを厳密に守ること。これが出力の唯一の骨格
◆ 長さ: 段落の数はテンプレートに合わせる（AIX文の段落・箇条書きの構成は持ち込まない）
◆ 事実抽出のみ: 【AIX物件情報】から物件名・家賃・間取り・オススメポイント・特徴などの事実情報のみを抽出し、テンプレートの該当箇所に自然に当てはめる。テンプレートの物件の良さを書く所（「築年数も新しく費用を抑える事ができ」等）には、【AIX物件情報】にある事実（築年月・退去予定日・立地・駅徒歩・敷金礼金・金額 等）を書かれた値のまま入れ、削って短くしない（【AIX物件情報】に無い事実は足さない）
◆ 過去AIX参照禁止: 会話履歴に他の物件を紹介した過去のAIX送信が含まれていても一切参照しない。物件情報は必ず【AIX物件情報】のみから取る（件数・物件名・金額等を過去のAIX送信と混ぜることを絶対禁止）
◆ AIX構成の持ち込み禁止: AIX文の詳細な段落構成（オススメポイント箇条書き・設備リスト・長い説明文等）はテンプレートにない場合は出力しない
◆ プレースホルダ置換: 「アカウント名」→「${customerName || "〇〇"}さん」。テンプレート原文に今回のお客様以外の名前（〇〇さん）が書かれていたら、それも「${customerName || "〇〇"}さん」にする。物件名・家賃・間取り等はAIX物件情報から読み取った実際の値に置換する。不明な値は「〇〇」のまま残す（でたらめな値を絶対に入れない）
${templateGreetingRule}
◆ お客様への返事ではない: これは直前にこちらが【AIX物件情報】をお客様へ送った、その続きの1通。「かしこまりました」「承知いたしました」「とんでもございません」「はい」「ご連絡ありがとうございます」等の返事から書き出さない。会話履歴の古いご希望を持ち出して、テンプレートに無い約束（ピックアップします・確認します等）を足さない
◆ 物件の性質の語: テンプレート原文の「築年数も新しく」「新築」「築浅」等は、【AIX物件情報】に築年・新築の記載がある時だけ使う。無ければ【AIX物件情報】にある別の事実（敷金礼金なし・設備 等）に置き換える
◆ テンプレート原文の金額: テンプレート原文に書かれた具体的な金額（例「1日ご入居の場合98,500円」）は別のお客様の時の値。【AIX物件情報】に同じ意味の金額（初期費用なら初期費用）がある時だけその値にし、無ければ「〇〇円」にする（家賃を初期費用に流用しない）
◆ 申込の案内: テンプレート原文の申込・フォーマット・ご本人確認書類の文はそのまま使う（別の申込・内覧の誘い文を新しく作ったり足したりしない）
◆ 締めの文: 下に【スタッフが実際に送った文】がある時は、締めはその手本の締めの言い回しに合わせる（テンプレート原文の締めの言い回しが崩れていても写さない）。手本が無い時はテンプレート原文の締めを使う
${pickerModeNote(aixPickerMode) ? `${pickerModeNote(aixPickerMode)}\n` : ""}${aixPropertyNameNote(extractAixPropertyName(aixSourceMessage)) ? `${aixPropertyNameNote(extractAixPropertyName(aixSourceMessage))}\n` : ""}◆ 訴求ポイント指定: ${templateFocusPoints.length > 0 ? `スタッフ指定の訴求軸【${templateFocusPoints.join("・")}】を文中で最も強調すること` : "なし"}
◆ 捏造禁止ゲート: 内覧日時・見積金額内訳・空室確認結果・待ち合わせ場所の捏造禁止（AIX物件情報にない情報を補完しない）
${noEmoji ? "◆ 絵文字は一切使用しない（テンプレートに絵文字があっても全て削除）\n" : ""}${soloEntry ? "◆ 1人入居モード（厳守）: 同居人・配偶者・同居者・家族構成・入居人数・お子様・子ども・子供・同居・ご家族 を含む行はすべて出力しない（完全に削除）\n" : ""}${templateLabel ? `【テンプレート名】${templateLabel}\n` : ""}${templateCategory ? `【テンプレートカテゴリ】${templateCategory}\n` : ""}【テンプレート原文（出力の骨格・長さ・構成の基準 — これに従うこと）】
${preprocessedTemplate}

【AIX物件情報（直前にお客様へ送信済み・事実情報の参照元 — 物件名・家賃・間取り・特徴の事実のみ使う。構成は参照しない）】
${safeSlice(aixSourceMessage, 1500)}
${pendingSection ? `\n【🔑 予約送信待ちのAIXメッセージ】\n${pendingSection}\n` : ""}${templateAdaptRules ? `\n${templateAdaptRules}\n` : ""}${staffExamples?.note ? `\n${staffExamples.note}\n` : ""}
出力は書き直したテンプレート本文のみ。説明・前置き・補足コメントは一切書かない。`;
          }

          return `\n\n【🟠✨ テンプレート最適化モード（最優先 — 上記「長さの目安」・フェーズ別行動パターンを上書き）】
テンプレートをベースに、この顧客の状況に最適化した文章を作成してください。
今回はお客様のメッセージへのゼロからの返信ではなく、下の【テンプレート原文】を「構成の骨格」として、今のお客様・今の会話に完全に合わせて書き直すこと。
◆ 骨格維持: テンプレの段落数・流れ・目的（物件紹介テンプレなら物件を紹介する等）を維持する。長さはテンプレに準じる（「2〜3行」等の行数制限はこのモードでは適用しない。ただし内覧日時・見積金額内訳・空室確認結果・待ち合わせ場所の捏造禁止ゲートは引き続き厳守）
◆ 状況適合: 冒頭に【🎯 最優先指示】がある場合はその方向へ文面を寄せる。お客様の感情状態に合うトーンにする（不安→安心材料を先に、前向き→次アクションを即宣言）
◆ プレースホルダ置換: 「アカウント名」→「${customerName || "〇〇"}さん」。物件名・○月○日・〇〇円・〇〇分などは ①予約送信待ちのAIXメッセージ ②会話履歴 ③お客様の希望条件（DB） の優先順で実際の値に置換する。不明な値は「〇〇」のまま残す（でたらめな値を絶対に入れない）
◆ ハードコード物件名: テンプレ内に特定の物件名が入っていて、今話している物件と違う場合は今回の物件名に必ず差し替える（不明なら「〇〇」。前の物件名を残さない）
${templateGreetingRule}
◆ 訴求ポイント指定: ${templateFocusPoints.length > 0 ? `スタッフ指定の訴求軸【${templateFocusPoints.join("・")}】を文中で最も強調すること` : "なし"}
◆ 禁止: テンプレにない新しい質問リストの発明・会話履歴と矛盾する内容・スモラが既に案内済みの情報の繰り返し
◆ 申込フォーム誘導フレーズの強制置換（骨格維持・フェーズ指示より優先）: 「お申込フォーマット」「ご本人確認書類」を含む文は出力禁止。申込案内が必要な場合は「お気に召されましたらお申込みしお部屋押さえさせて頂きます！！」、内覧案内が必要な場合は「お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます！！」に必ず置き換える。
${noEmoji ? "◆ 絵文字は一切使用しない（テンプレートに絵文字があっても全て削除）\n" : ""}${soloEntry ? "◆ 1人入居モード（厳守）: 同居人・配偶者・同居者・家族構成・入居人数・お子様・子ども・子供・同居・ご家族 を含む行はすべて出力しない（完全に削除）\n" : ""}${templateLabel ? `【テンプレート名】${templateLabel}\n` : ""}${templateCategory ? `【テンプレートカテゴリ】${templateCategory}\n` : ""}【テンプレート原文（前処理済み）】
${preprocessedTemplate}
${pendingSection ? `\n【🔑 予約送信待ちのAIXメッセージ（物件名・家賃・オススメポイントはここから最優先で読む）】\n${pendingSection}\n` : ""}${learnedRulesSection ? `\n${learnedRulesSection}\n` : ""}
出力は書き直したテンプレート本文のみ。説明・前置き・補足コメントは一切書かない。`;
        })()
      : "";

    // テンプレート最適化モードのモード宣言。SystemMessage（cache_control 付き dbRules ブロック）に
    // 連結するとモードの有無でキャッシュが分岐するため、dynamicBlock 末尾（templateNote スロット）に注入する
    const templateSystemNote = isTemplateOptimize
      ? (aixSourceMessage
          ? "\n\n【AIXテンプレート最適化モード】テンプレートの骨格に従い、AIX物件情報から物件の事実を当てはめる。AIX物件オススメと同じ出力形式にしてはいけない。段落の数はテンプレートに合わせる（物件の事実は削らない）。詳細ルールはプロンプト末尾の【🟣✨ AIXテンプレート最適化モード】ブロックに従うこと。"
          : "\n\n【テンプレート最適化モード】今回はテンプレートをベースに、この顧客の状況に最適化した文章を作成してください。詳細ルールはプロンプト末尾の【🟠✨ テンプレート最適化モード】ブロックに従うこと。")
      : "";

    // Step1廃止（2026-08）: brainGate / brainMeta / brainGuidanceNote は Step2 並列フェッチの前
    // （旧Step1の位置）で構築済み。ここでは directionNote（現在フェーズの参考情報）のみ組み立てる。
    const phaseLabels: Record<string, string> = {
      hearing: "条件ヒアリング中",
      proposing: "物件提案中",
      // 2026-09-27: 方向の段階はブレインの段階（viewing＝内覧の調整中〜内覧後の検討中）から決めるようになった → 内覧後も含む名前に
      viewing: "内覧調整・内覧後フォロー中",
      applying: "申込段階",
    };
    // AIX-META一元化: conversation_direction は戦略指示ではなく「現在フェーズの参考（事実情報）」として注入する
    const convDir = (brainGate?.conversationDirection ?? null) as Record<string, unknown> | null;
    const directionNote = convDir?.current_phase
      ? "【📍 現在フェーズの参考（事実情報 — 戦略指示ではない）】現フェーズ: " + (phaseLabels[String(convDir.current_phase)] ?? String(convDir.current_phase)) +
        // 2026-09-27: 次の一手はブレインの手順（（完了）でない最初の物）をそのまま入れるようになった（brain-stage.resolveNextStaffAction）→ 予定ステップと同じく作業の参考と明記
        " / 次の一手（スタッフの作業の参考・本文の素材ではない）: " + String(convDir.next_staff_action ?? "状況に応じて判断") +
        " / 方針: " + String(convDir.direction_summary ?? "申込まで丁寧にリード") +
        "\n※戦略の判断はAIX-META戦略（存在する場合）を最優先とし、このブロックは現在地把握の参考としてのみ扱うこと。\n"
      : "";

    // Sonnetでストリーミング生成
    // Step1廃止（2026-08）: 旧 analysis（Step1生JSON）の代わりに brainMeta + brainFreshForMessage を渡す
    // ─── 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段1 ───
    //   brainDecision : ブレインの判断（suggested_aix_meta ?? last_brain_meta）。fresh = 今回の顧客発言を見た実分析（cached・optional でない）
    //   replyAixPre   : resolveReplyAixDecision（ブレインの判断を読むだけ）。プロンプト「どの AIX で送るか」・メタ行 suggested_aix に使う
    //   bodySafetyPre : 証拠（detectAixSceneEvidence）から引いた本文の安全。プロンプト注入と確認約束 verdict に使う（初回返信でも注入する＝従来どおり）
    //   生成後は unresolvedBlock を足して同じ関数を呼び直し、トレーラー・ai_draft_check.suggested_aix にする（AIX は選び直さない）
    //   ※ 画面を開くと suggested_aix_meta が null に消される（page.tsx）ため、手動再生成は last_brain_meta（full/incremental の時だけ書かれる実分析）を読む
    const brainDecisionSrc = (brainMeta ?? (brainGate?.lastMeta as SuggestedAixMeta | null) ?? null) as SuggestedAixMeta | null;
    const brainDecision: BrainAixDecision | null = brainDecisionSrc ? (() => {
      const srcTier = detectBrainTier(brainDecisionSrc, lastCustomerMsgAt);
      const fresh = srcTier.brainFreshForMessage && brainDecisionSrc.source !== "cached" && brainDecisionSrc.enforcement_level !== "optional";
      return {
        action: normalizeAixActionKey(brainDecisionSrc.action ?? null) || null,
        check_pattern: (brainDecisionSrc as { check_pattern?: string | null }).check_pattern ?? null,
        enforcement_level: brainDecisionSrc.enforcement_level ?? null,
        note: brainDecisionSrc.note ?? null,
        fresh,
      };
    })() : null;
    const replyAixInput: ReplyAixInput | null = (isTemplateOptimize || templateNote || replyHint) ? null : (() => {
      const historyLinesTm = (history || "").split("\n");
      const lastStaffIdxTm = historyLinesTm
        .map((l: string, i: number) => (l.startsWith("スモラ:") ? i : -1))
        .filter((i: number) => i >= 0)
        .at(-1) ?? -1;
      const hasRecentCustomerImageTm = historyLinesTm
        .slice(lastStaffIdxTm + 1)
        .filter((l: string) => l.startsWith("お客様:"))
        .some((l: string) => l.includes("【画像を送ってきた】"));
      return {
        latestCustomerTurn: message ?? "",
        hasCustomerImage: hasRecentCustomerImageTm,
        recentMessages: recentMessages.map((m) => ({ sender: m.sender, text: m.text ?? "", isAix: m.isAix ?? null })),
        aixHistory: recentAixRows.map((r) => ({ aix_type: r.aix_type ?? null, check_pattern: r.check_pattern ?? null })),
        sentPropertyCount: ledger.facts.propertiesSentCount,
        conversationStatus: currentState ?? null,
        isFirstReply: currentState === "first_reply",
        propertyStatus: detectPropertyStatus(history, message ?? "", propertyStatus),
        estimateVerdict,
        brainDecision,
        ownPropertyReturnedAll,
      };
    })();
    const replyAixPreDecision = replyAixInput ? resolveReplyAixDecision(replyAixInput) : null;
    const replyAixPre: ReplyAix | null = replyAixPreDecision?.aix ?? null;
    const sceneEvidencePre = replyAixInput ? detectAixSceneEvidence(replyAixInput) : null;
    const bodySafetyPre: BodySafety | null = replyAixInput ? resolveBodySafety(sceneEvidencePre, replyAixInput) : null;
    if (replyAixInput && !isTemplateOptimize) {
      console.log(JSON.stringify({
        tag: replyAixPreDecision?.brainStale ? "aix:brain-stale-no-aix" : "aix:brain-decision",
        conversationId, tier: tierResult.tier, brainAction: brainDecision?.action ?? null, fresh: brainDecision?.fresh ?? false,
        setAix: replyAixPre?.action ?? null, sceneEvidence: sceneEvidencePre?.scene ?? null,
      }));
    }
    // 手動生成でブレインの判断が古い時: 生成はブロックせず、ブレインを後ろで起動する（結果は画面のリアルタイム更新で P5 カードに届く）。
    //   bg-async / cron 経路（enforceReplyModeGate=true）は自前でブレインを直列実行するので起動しない。60秒以内に分析済みなら二重起動しない
    if (persist && conversationId && !enforceReplyModeGate && !isTemplateOptimize && replyAixInput && !brainDecision?.fresh
        && !replyAixInput.isFirstReply && !(replyAixInput.conversationStatus && DRAFT_SKIP_STATUSES.has(replyAixInput.conversationStatus))
        && !(brainStaffBurstWaitEnabled() && staffSendingNow(recentMessages, Date.now()))) {
      const analyzedAtMs = brainGate?.brainAnalyzedAt ? new Date(brainGate.brainAnalyzedAt).getTime() : NaN;
      if (Number.isNaN(analyzedAtMs) || Date.now() - analyzedAtMs > 60_000) {
        const convIdForBrain = conversationId;
        // 2026-09-24 竹内「22時〜9時のお客さんは分析せず」: 手動再生成（再生成ボタン）は夜も動かす（origin: staff）。夜に会話を開いたスタッフの唯一の入口
        after(() => runBrainAndNotify(convIdForBrain, undefined, { origin: "staff" }).then(() => {}, (e) => console.warn("[generate-reply] stale brain rerun failed:", convIdForBrain, e instanceof Error ? e.message : e)));
      }
    }

    // ─── 申込が近い合図（2026-09-20 竹内「ここなら申込になりそうなお客さんだと分析して」）───
    // 実データ（申込到達21件 vs 30日以上動いていない未到達105件）で線を引いた純関数。
    // hot の時だけ非空。文面は作らず「合図と次の一手の向き」だけを渡す。
    //   ※ 既存の purchase_signal_level は事後の追認だった（peak の8割が申込の後）ので、それとは別に持つ。
    // 2026-11-23 作業員L: 書き手の側も、画面から来た直近の通（recentMessages）だけで測っていた＝ブレインと同じ窓の形。
    //   APPLY_READINESS_WIDE=on（既定 off・ブレインと同じスイッチ）の時だけ、会話の直近7日の通を1回読み、多ければそちらで測る
    let applyReadinessWide: Array<{ sender: string; text: string | null; createdAt: string }> | null = null;
    if (applyReadinessWideOn() && conversationId) {
      try {
        const { data: wm } = await supabase.from("messages").select("sender, text, created_at").eq("conversation_id", conversationId).gte("created_at", new Date(Date.now() - APPLY_WINDOW_DAYS * 86_400_000).toISOString()).order("created_at").limit(400);
        applyReadinessWide = ((wm ?? []) as Array<{ sender: string; text: string | null; created_at: string }>).map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at }));
      } catch { applyReadinessWide = null; }
    }
    const applyReadiness = detectApplyReadiness(
      applyReadinessMessages(recentMessages.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.createdAt })), applyReadinessWide),
      Date.now(),
    );
    // 2026-10-07 竹内（R・チンシャン）訴求のタイミング: 場面×お客様の反応×部屋の状況から 申込（お部屋を抑える）／内覧／入れない を材料で渡す
    //   （app/lib/appeal-timing.ts・同じ申込の材料の欄に並べる・APPEAL_TIMING=off で止まる）
    // fix(review) 10/15: 保留の番の1文（holdSoftReplyNote）を訴求のタイミングと同じ場面・部屋の読みで絞る
    const appealSceneRoom: { scene: string; room: string; delayed?: boolean }[] = [];
    const appealReplyNote = (() => {
      if (isTemplateOptimize || !appealTimingEnabled()) return "";
      try {
        const base = Date.now() - recentMessages.length * 60_000;
        const v = resolveAppealTiming(((inp) => { appealSceneRoom.push({ scene: inp.scene, room: inp.room, delayed: !!inp.viewingDelayed }); return inp; })(buildAppealInput({
          msgs: recentMessages.map((m, idx) => ({ sender: m.sender, text: m.text, createdAt: m.createdAt ?? new Date(base + idx * 60_000).toISOString() })),
          aixLogs: recentAixRows.filter((r) => r.sent_at ?? r.created_at).map((r) => ({ aixType: r.aix_type, at: (r.sent_at ?? r.created_at) as string })),
          customerKind: customerResponse.kind,
          viewingStage: ledger.facts.viewingFlow?.stage ?? null,
          notViewable: (brainMeta as { property_state?: { notViewable?: boolean } | null } | null)?.property_state?.notViewable ?? null,
        })));
        if (v.note) console.info("[appeal-timing]", JSON.stringify({ conversationId, kind: v.kind, level: v.level, reason: v.reason }));
        return buildAppealReplyNote(v);
      } catch (e) {
        console.warn("[appeal-timing] skipped:", e instanceof Error ? e.message : e);
        return "";
      }
    })();
    // 3巡目（10/07 竹内さん「必要な場面では物件検索ブレインから分析してもらうのもあり」）: 決め手の条件（物件検索ブレインと同じ値）を返信の材料に。
    //   REPLY_PROPERTY_BRAIN=on（既定 off）・テストは testFlags.property_brain。場面: お礼・検討中・条件・質問・その他（物件を送ってきた番・見積・内覧・申込は渡さない）
    const propertyBrainReplyNote = await (async () => {
      // ⛔ 退役（2026-11-27 統括役の決め・台帳 #156 dropped・#816）: 既定 off のまま。理由＝代わりあり（物件の検索の材料 propertySearchText）・試験で差なし（off-g2-r-r 5問で良く0・悪化0）。コードを消すのは後でまとめて
      const on = testFlags.property_brain ? testFlags.property_brain === "on" : (process.env.REPLY_PROPERTY_BRAIN ?? "").toLowerCase() === "on";
      if (!on || isTemplateOptimize || !replyScene || !["ack", "considering", "conditions", "question", "other"].includes(replyScene)) return "";
      try {
        const { loadClosingTargetState } = await import("@/app/lib/closing-target-server");
        const { buildClosingTargetReplyNote } = await import("@/app/lib/closing-target");
        const note = buildClosingTargetReplyNote(await loadClosingTargetState(supabase, { conversationId }));
        if (note) console.log(JSON.stringify({ tag: "gen:property-brain", conversationId, scene: replyScene }));
        return note;
      } catch (e) { console.warn("[generate-reply] 決め手の条件を読めない（無しで続ける）:", e instanceof Error ? e.message : String(e)); return ""; }
    })();
    // 4巡目（10/07 竹内さん S❤「物件ごとに状況を把握…物件の事にたいしての話になったときは、状況を理解出来るように」）:
    //   物件ごとの状況の台帳（引用・名指しで今の番の物件を決め、その物件の出来事を時刻順に）。今の番が物件の話の時だけ入る。
    //   PROPERTY_THREAD_NOTE=off／testFlags.property_thread=off で止まる。テンプレート最適化には入れない
    const propertyThreadReplyNote = await (async () => {
      const on = testFlags.property_thread ? testFlags.property_thread === "on" : (process.env.PROPERTY_THREAD_NOTE ?? "").toLowerCase() !== "off";
      if (!on || isTemplateOptimize) return "";
      try {
        const { propertyThreadNoteFor } = await import("@/app/lib/property-thread-server");
        return await propertyThreadNoteFor(conversationId);
      } catch (e) { console.warn("[generate-reply] 物件ごとの台帳を読めない（無しで続ける）:", e instanceof Error ? e.message : String(e)); return ""; }
    })();
    // 2026-10-15 竹内さん（7番 営業マンの思考）: 保留の番でブレインが柔らかい次の一手を添えると決めた時だけ、その1文を生成に渡す（届かない側の直し・HOLD_SOFT_NEXT=off で旧）
    const holdSoftNote = !isTemplateOptimize && brainLocalFresh ? holdSoftReplyNote({ customerText: message ?? "", brainDirection: brainMeta?.reply_direction ?? null, scene: appealSceneRoom[0]?.scene ?? null, room: appealSceneRoom[0]?.room ?? null, delayed: appealSceneRoom[0]?.delayed, checkAllUnavailable: !!aixDone?.checkAllUnavailable || lastPropertyMoveAllUnavailable(recentAixRows) }) : "";
    if (holdSoftNote) console.info(JSON.stringify({ tag: "reply:hold-soft-next", conversationId }));
    // 2026-12-01 作業員A（#878 ④ の書き手の側・APPEAL_EFFECT_STUCK_LINE 既定 off）: こちらの一番新しい手と同じ手が直近2回以上続けて進んでいない時だけ、訴求の材料に事実の1行（印 appeal_effect_stuck）
    const appealEffectNote = (() => { if (isTemplateOptimize || !ledgerActive) return ""; try { return appealEffectStuckLine({ entries: ledger.entries, msgs: recentMessages.map((m) => ({ sender: m.sender, text: m.text ?? null, createdAt: m.createdAt ?? null })), postApply: !!state && DRAFT_SKIP_STATUSES.has(state) }); } catch { return ""; } })();
    const applyReadinessNote = [buildApplyReadinessNote(applyReadiness), appealReplyNote, appealEffectNote, holdSoftNote, propertyBrainReplyNote].filter(Boolean).join("\n");
    if (applyReadiness.level !== "low") {
      console.log(`[generate-reply] 申込が近い合図: ${applyReadiness.level} ${applyReadiness.score}点 (${applyReadiness.reason}) 窓${applyReadiness.windowCount}通`);
    }

    const messages = buildGenerationMessages(
      message, customerName, aixSourceMessage ? historyForTemplate : history, currentState,
      brainMeta, brainFreshForMessage, knowledge, examples, phrases,
      // body.customerConditionsが空のときDBから独自取得したcustomerConditionsDbをフォールバックで使う
      // → 生成側とfinal-check側の条件情報源の非対称を解消
      customerConditions || groundTruth.customerConditionsDb || "",
      resolvedSummary,
      promptOverrides, isFollowUp, replyHint, alreadyGreetedToday,
      // 2026-09-16 竹内（𝒮 さん事例）: 決まっている内覧の住所（viewing_history）を道順の質問の時だけ渡す
      isFirstEverReplyFromMsgs, viewingAccessNote || viewingNote, customerStructured,
      // 3巡目（10/07）: 会社のルールを場面で絞る試し（テストの会話の testFlags.rules_scene=on だけ・最終チェックは全部のまま）
      // 5巡目（10/07）: 学習ルール6本の無効化＋b2d7bf7f の一文の削除を、DB を変えずに試す（testFlags.rules_retire=on・テストの会話だけ）
      ((r: string) => (testFlags.rules_retire === "on" ? previewRetiredRules(r).text : r))(
        // 2026-11-03 作業員6 場面の技能（SCENE_SKILLS=on・既定 off）: 会社のルールを場面で絞り（rules_scene と同じ関数）、設計知見の木から組んだ決まりの本を後ろに足す
        ((testFlags.rules_scene === "on" || sceneSkillsOn()) && replyScene ? filterRulesTextForScene(dbRules, replyScene) : dbRules) + sceneRuleBookNote + ownerWriterBookNote),
      // 4巡目: 物件ごとの台帳は引用の材料の隣（会話履歴の直前）に置く（申込の材料の欄では YUMA 2回中1回で別の物件名を書いた）
      resolvedSummaryJson, [quotedContextNote, propertyThreadReplyNote].filter(Boolean).join("\n\n"), propertyStatus, templateSystemNote + templateNote, brainGuidanceNote + staffCheckWriterNote, directionNote,
      estimatePromised, knowledgeResult.topPrinciples, lastAixHistoryText, aixDone,
      // 2026-09-17 YUYA 事例: ポータルの場面では LLM にポータルの説明を書かせない（決まった文を出口で足す）
      // 2026-09-17 あや事例: この会話で既に送った言い回しを渡して同じ文を繰り返させない（コピペに見える）
      // 2026-09-17 慶次事例: 謝っている場面は受け止めから入る
      // 2026-09-17 友哉事例: 既に届いている書類（PDF・書類の画像）をもう一度お願いさせない
      tpoGuidanceNote + autoHintMaterialNote + relativeDayNote + conversationClockNote + timeWordsLedgerNote + buildPortalPromptNote(portalVerdict) + buildAvoidRepeatNote(usedSentences) + buildApologyNote(apologyVerdict.apology)
        + (receivedDocs.length > 0 ? `\n\n${buildReceivedDocumentNote(receivedDocs)}` : "")
        // 2026-09-17 a🤫 事例: お客様が物件を2件以上送ってきた場面だけ「名前を並べたら数は書かない」を渡す
        + (customerSentMultipleProperties ? `\n\n${VAGUE_QUANTIFIER_NOTE}` : "")
        // 2026-09-18 ゆうこ事例: 今日すでに全力サポートを送っている時だけ「もう書かない」を渡す
        + (fullSupportSentToday ? `\n\n${buildFullSupportNote(true)}` : "")
        // 2026-09-29 林田さん事例: 送った物件の設備の質問＝資料から読んだ事実（質問の時だけ・毎回変わる所）
        + (equipmentAnswer?.note ? `\n\n${equipmentAnswer.note}` : "")
        // 2026-09-30 みこと事例: 手続きの質問（審査・入居までの期間と流れ・必要書類）＝流れの事実と資料の入居時期（質問の時だけ）
        + (procedureAnswer?.note ? `\n\n${procedureAnswer.note}` : "")
        + (contractTerms?.note ? `\n\n${contractTerms.note}` : "")
        + (proratedForWriter ? `\n\n${proratedForWriter.line}` : "") // 2026-12-06 WRITER_PRORATED_RENT（日割を聞いた番だけ・額は決まった計算のまま）
        // 2026-10-14 区切り3: 物件資料の読み取り（間取り・水回りの配置・広さ等の質問の時だけ）
        + (materialAnswer?.note ? `\n\n${materialAnswer.note}` : "")
        // 2026-10-08 竹内さん「連投の依頼ごと全て把握する」: 今の連投の依頼・質問が2件以上の時だけ一覧（request-ledger・REQUEST_LEDGER=off）
        + (requestListNote ? `\n\n${requestListNote}` : "")
        // 2026-10-08 お客様のメモ（customer-memo）
        + (customerMemoNote ? `\n\n${customerMemoNote}` : ""), // 2026-09-15 yasuki 事例: お客様の「明日」／2026-09-16 𝒮 さん事例: いつの発言かを渡す
      phaseGuideKey, isConditionPresented,
      estimateVerdict,
      confirmCtx,          // G26: 確認約束 verdict（生成・bridge・final-check の三層同一）
      greetingDecision,    // G30: 冒頭挨拶の決定論結果（リテラル埋め込み）
      turnPairNote,        // 2026-09-09 Fable5: 往復文脈ブロック
      customerMsgUnits,    // 2026-09-09 Fable5: 通単位の配列（[N通目] 表示は通単位のみ）
      stanceNote,          // 2026-09-09 Fable5 この事例: 【🧭 姿勢】ブロック
      hedge,               // 2026-09-09 Fable5 この事例: budgetInventoryNote の発火ゲート
      actionLedgerNote,    // 2026-09-09 Fable5 行動台帳: 【📒 我々の行動台帳】ブロック
      ledgerAnnotation,    // 2026-09-09 Fable5 行動台帳: 直前発言の宣言／実行注記
      ledgerActive ? ledger.facts.pickupPromisedUnfulfilled : null, // 2026-09-11 統合設計（経路E5）: 約束検出を台帳で絞る
      replyAixPre,         // 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段1: ブレインが決めた AIX（fresh の時だけ）
      bodySafetyPre,       // 同段1: 証拠から引いた本文の安全
      propertyChoiceAmbiguous, // 2026-09-19 竹内（この事例）: 物件名を1つに絞って書かない場面か
      applyReadinessNote,      // 2026-09-20 竹内: 申込が近い合図（hot の時だけ・文面ではなく材料）
      ownProperty && ownProperty.ours > 0 ? { note: ownProperty.note, all: ownProperty.all } : null, // 2026-09-22 こちらが送った物件の送り返し
      { lastStaffBlockOverride: staffBlock.dropped > 0 ? staffBlock.text : undefined, viewingScheduled, viewingAppointment: ledger.facts.viewingAppointment, checkAnsweredFollowUp }, // 2026-09-26 済んだ事（done-state）
      { scene: replyScene, on: sceneMaterialsOn, composeOn: !!composeRun?.note, brainContract: turnContract?.source === "brain", messagePlan: turnContract?.source === "brain" ? (turnContract.messagePlan ?? null) : null, ackForm: turnContract?.source === "brain" ? (turnContract.ackForm ?? null) : null, ackUnified: testFlags.ack_unified ? testFlags.ack_unified === "on" : (process.env.REPLY_ACK_UNIFIED ?? "").toLowerCase() !== "off",
        // 2026-10-20 文の設計図（竹内さん f5a4b51a「文生成にも軸」）: 既定 off＝"" を渡す（指示は変わらない）。分かれ道は今は他社で内覧の1つだけ（申込までの地図が入ったら地図の分かれ道に替える）
        // on の時に万一投げても返信は止めない（"" に落とす）
        // 2026-11-12 作業員10（COMPOSE_VOCAB_UNIFIED=on・設計図の注記が出る番だけ）: 場面の設計図から設計図と二重の行（並び・要る段・書かない段）を外す
        blueprintNote: !isTemplateOptimize && writingBlueprintEnabled() ? (() => { try { return maybeStripWb(buildWritingBlueprintNote({
          scene: replyScene,
          routeBranch: isOtherAgentViewingPlan(message ?? "") || isOtherAgentViewingApplyQuestion(message ?? "") ? "other_agent_viewing" : null,
          questions: replySceneResolved?.questions?.length ? replySceneResolved.questions : questionsOf(message ?? ""),
          sentThisTurn: replyAixPre?.timing === "now",
          promiseOutstanding: ledgerActive ? !!ledger.facts.pickupPromisedUnfulfilled : false,
        }), composeVocabUnifiedOn() && !!composeSentencePlan?.note) + (() => {
          // 2026-10-23 計画7: 10/20 の会話の型（writing-blueprint-patterns.ts・e0e83baa/1bc5683e/c0b845e8/9b8dbfca/adc4d260/317c7a7c/d9fa213d/bf2c0517/d9533aad/5192922a）
          const pn = buildBlueprintPatternNote({
            scene: replyScene, customerText: message ?? "", messages: recentMessages, customerConditions,
            name: addressName?.name || sanitizeCustomerName(customerName) || null, sentThisTurn: replyAixPre?.timing === "now",
            propertiesSentCount: ledgerActive ? ledger.facts.propertiesSentCount : 0,
          });
          if (pn) console.log(JSON.stringify({ tag: "gen:blueprint-patterns", conversationId, ids: detectBlueprintPatterns({ scene: replyScene, customerText: message ?? "", messages: recentMessages, customerConditions, sentThisTurn: replyAixPre?.timing === "now", propertiesSentCount: ledgerActive ? ledger.facts.propertiesSentCount : 0 }).map((h) => h.id) }));
          return pn;
        })(); } catch (e) { console.warn("[writing-blueprint] note failed:", e); return ""; } })() : "" }, // 2026-10-07 場面の整理（3巡目: 短い了承の判定も場面に寄せる）
    );

    // 2026-10-18 竹内さん「flash の特徴に合わせる」: 書く役が DeepSeek の flash の時だけ、最後（キャッシュの前置きの後ろ）に答える項目の一覧・手本を足す
    //   （app/lib/flash-writer.ts・pro／Claude の時は何も足さない＝指示は1文字も変えない・FLASH_WRITER_ADAPT=off で旧・FLASH_WRITER_PARTS で手当てを選ぶ）
    // 2026-10-21 書く役の flash（app/lib/writer-flash-scenes.ts・WRITER_FLASH_SCENES・既定 off）: 試験で質が落ちない場面だけ、
    //   名札 reply_generate_flash で同じ DeepSeek の flash に回す（申込の記録が無い会話・自動返信でない・続きの番でない時だけ。個人情報の門は今のまま全部通る）
    const replyDsModel = altDeepseekModelFor("reply_generate", { postApply: altPostApply || deepseekBlocked, autoSend: autoSendConversation });
    const writerFlash = writerFlashDecision({
      scene: replyScene, deepseekModel: replyDsModel, cutMarkKind: replyCutMark.kind,
      autoSend: autoSendConversation, followUp: !!isFollowUp, templateOptimize: !!isTemplateOptimize,
    });
    if (writerFlash.on || writerFlashScenes()) console.log(JSON.stringify({ tag: "gen:writer-flash", conversationId, scene: replyScene, on: writerFlash.on, why: writerFlash.why }));
    const flashWriterModel = !isTemplateOptimize && !isFollowUp && flashWriterAdaptOn()
      ? (writerFlash.on ? DEEPSEEK_FLASH_MODEL : replyDsModel)
      : null;
    const flashParts = isFlashModel(flashWriterModel) ? flashWriterParts() : new Set<string>();
    const flashItems: FlashChecklistItem[] = flashParts.size
      ? buildFlashChecklist({ contract: turnContract, ledgerItems: requestLedgerEnabled() ? splitRequests(customerMsgUnits, new Date().toISOString()) : [], customerUnits: customerMsgUnits })
      : [];
    const flashNoInvite = flashParts.size > 0 && contractForbidsInvite(turnContract);
    const flashTail = [
      flashParts.has("examples") ? renderFlashExamplesNote(examples) : "",
      flashParts.has("list") && !flashParts.has("plan") ? renderFlashChecklistNote(flashItems, { closeOnly: !!turnContract?.closeOnly, noInvite: flashNoInvite }) : "",
    ].filter(Boolean).join("\n\n");
    const writerMessages = flashTail ? appendHumanText(messages, flashTail) : messages;
    if (flashParts.size) console.log(JSON.stringify({ tag: "gen:flash-writer", conversationId, model: flashWriterModel, parts: [...flashParts], items: flashItems.length, tailChars: flashTail.length }));

    // ─── reply_modeゲート チェックポイントB（本命）───
    // チェックポイントB: 必ずDBを新鮮フェッチする（キャッシュ再利用禁止）。
    // 理由: bg-asyncでブレインが30sタイムアウト→brainGateDirect=null の場合、
    // AとBの間（Anthropicコール中=5〜15s）にブレインが完了して reply_mode="aix" を書くことがある。
    // Aのスナップショット再利用だとこのケースを取りこぼし、テキストとAIXが両方表示されるバグが起きる。
    // enforceReplyModeGate=false（手動ボタン）はゲートをスキップ。bg-async/cronのみtrueを渡す設計。
    if (enforceReplyModeGate && conversationId && !isTemplateOptimize && !isFirstReplyGateExempt) {
      const freshGateB = await fetchReplyModeGate(conversationId);
      if (freshGateB?.meta?.reply_mode === "aix") {
        console.log("[generate-reply] reply_mode=aix → 自動ドラフト中止(B・新鮮フェッチ):", conversationId);
        return applyAixGateAndRespond(conversationId, freshGateB.meta, freshGateB.customerName);
      }
    }
    if (enforceReplyModeGate && conversationId && !isTemplateOptimize && !isFirstReplyGateExempt) {
      // P4(部分対応): reply_mode が null/undefined のままフェイルオープンするケースの可視化。
      // brain分析が失敗/停滞している可能性が高い場合（meta自体がnull、または brain_analyzed_at が
      // 10分以上前 or 未記録）は警告ログを出す。ブロックはしない（ログのみ・従来動作維持）。
      if (brainGate?.meta?.reply_mode == null) {
        const analyzedAt = brainGate?.brainAnalyzedAt ?? null;
        const analyzedAgeMs = analyzedAt ? Date.now() - new Date(analyzedAt).getTime() : null;
        const brainLikelyStale =
          brainGate?.meta == null || analyzedAgeMs == null || analyzedAgeMs > 10 * 60 * 1000;
        if (brainLikelyStale) {
          console.warn(
            "[generate-reply] P4警告: enforceReplyModeGate=true だが reply_mode 未設定のままフェイルオープン:",
            conversationId,
            `meta=${brainGate?.meta == null ? "null" : "present(no reply_mode)"}`,
            `brain_analyzed_at=${analyzedAt ?? "null"}`
          );
        }
      }
    }

    // 2026-09-17 竹内（返信生成の keep-warm）: 実際に送る prefix（cache_control 付きのブロックまで・dynamicBlock は含めない）をそのまま取り出し、
    //   cron（/api/cron/keep-warm）が 1h TTL の失効前に同じ経路で読み直す（7日実測: 62〜643分空いた後の全書き直し ≈$0.7 が3日で14回）。
    //   どの変種（quickPatterns・state・送付済み物件数）が使われるかは予測できないので推測で組み立てず「送った物」を残す。
    //   取り出しはここ（reply_mode ゲートの後・stream の直前）の1か所。記録（recordWarmPrefix）は consumeGeneration が usage（message_start）を受け取った時に
    //   after で1回だけ登録する＝Anthropic に届かなかった（ゲートで中止・529・timeout）prefix を「使われた」と数えない（数えると cron の読み直しが
    //   冷えた prefix への全書き込み ≈$0.7 になる）。失敗しても生成を止めない。テンプレ最適化モードは別モデル（鍵が違う）なので記録しない
    let warmPrefix: ReturnType<typeof extractWarmPrefix> = null;
    if (!isTemplateOptimize) {
      try {
        warmPrefix = extractWarmPrefix(messages);
      } catch (e) {
        console.warn("[generate-reply] warm prefix extract skipped:", e instanceof Error ? e.message : e);
      }
    }
    let warmPrefixRecorded = false;

    // 2026-09-19 竹内「自動返信モードのお客さんの返信はクロードのAPI使う形でいく」:
    //   自動返信オンの会話の下書きには印を付ける。llm-alt-provider がこの印を見て、
    //   LLM_ALT_ACTIONS に何を書いていても**別のクラウドに回さない**（人の目を通さずに送るため）。
    //   印は出口（llm-usage-recorder）が取り除くので Anthropic には届かない。
    //
    //   竹内「慣れて問題なければ切り変えていく／性質理解して穴を防げるようになったら」:
    //   → その判断には「**どの会話の下書きを、どのモデルが作ったか**」の記録が要る。
    //     会話 ID の印も一緒に付けて llm_usage_logs に残す（今まで返信生成には付いていなかった）。
    //   竹内「申込以降はいれない」: 申込フェーズ以降の会話にも印を付ける（開くスイッチは無い）
    const autoSendHeaders = {
      ...(conversationId ? { [LLM_CONVERSATION_HEADER]: conversationId } : {}),
      ...(autoSendConversation ? { [LLM_AUTO_SEND_HEADER]: "1" } : {}),
      // 2026-11-30 作業員L（#670 ①）: 場面ごとの切り替えの表が読む場面（英字・表が off なら何もしない）
      ...((message ?? "").trim() ? { "x-sumora-scene": resolveReplyScene({ customerText: message ?? "" }).scene } : {}),
      ...(altPostApply || deepseekBlocked ? { [LLM_POST_APPLY_HEADER]: "1" } : {}),
      // 2026-09-26 時刻の線: 判定を通った印（出口の二重の鍵）。blocked・印なしの会話の呼び出しは DeepSeek に回らない
      [LLM_CUTOFF_HEADER]: formatCutoffMark(replyCutMark),
      // 2026-10-21 書く役の flash: この番の書く役（書き直し・1段目の決めを含む）だけ名札を替える（llm-alt-provider が flash に送る・Claude に戻る時は返信生成と同じモデル）
      ...(writerFlash.on ? { [LLM_ACTION_HEADER]: WRITER_FLASH_ACTION } : {}),
    };

    // ─── 2026-09-19 竹内「お客さんの本名や電話番号は絶対にマスキングするように」────────────────
    //   別クラウド（DeepSeek）へ回る時だけ読み替える。Claude へ行く時は null ＝ 送る文は1バイトも変わらない
    //   （常にマスクすると、今まで積み上げた品質が全経路で一度に変わってしまう）。
    //   **キャッシュの印が付いているブロックには触らない**：個人情報はそこに無いうえ、
    //   前置きが変わるとプロンプトキャッシュが効かなくなる（DeepSeek は前置き一致で 1/30 の値段）。
    // 2026-09-27: テンプレ最適化も DeepSeek に回っていた（createTemplateOptimizeModel の注記）ので、読み替えを同じ条件で掛ける
    const replyMasker = (willRouteAlt("reply_generate", {
      postApply: altPostApply || deepseekBlocked, autoSend: autoSendConversation,
    }))
      ? createMasker({
        conversationId: conversationId ?? "reply",
        customerName: typeof customerName === "string" ? customerName : null,
        // 2026-10-20: 他のお客様の固定の呼び名（call_name）も伏せる（表示名が絵文字の会話の本当の名前・loadKnownCallNames）
        knownNames: [...await loadKnownCustomerNames(), ...await loadKnownCallNames()],
        // 2026-09-23: 希望条件の「顧客名: 登録名」（property_customers）は表示名と違うので当事者の別名として可逆に伏せる
        partyAliases: await loadPartyAliases(conversationId),
      })
      : null;
    const genMessagesBase = replyMasker ? maskUncachedBlocks(writerMessages, replyMasker) : writerMessages;
    // 2026-10-18 ⑤ 2段に分ける（flash の時だけ・FLASH_WRITER_PARTS に plan）: まず何に・どの形で答えるかを短く決め、その決めた物だけを見て文を書く。
    //   前置き（system・静的・動的）は1段目と2段目で同じ＝DeepSeek のキャッシュが効く。決めるのに失敗したら今まで通り1回で書く
    const genMessages = await (async () => {
      if (!flashParts.has("plan")) return genMessagesBase;
      try {
        const planReq = buildFlashPlanRequest(flashItems);
        const step1 = [...genMessagesBase, new HumanMessage(replyMasker ? replyMasker.maskBlock(planReq) : planReq)];
        const r = await createGenerationModel({ defaultHeaders: autoSendHeaders, maxTokens: 400 }).invoke(step1);
        const plan = typeof r.content === "string" ? r.content : Array.isArray(r.content) ? r.content.map((b) => (typeof b === "object" && b && "text" in b ? String((b as { text?: unknown }).text ?? "") : "")).join("") : "";
        if (!plan.trim()) return genMessagesBase;
        console.log(JSON.stringify({ tag: "gen:flash-plan", conversationId, chars: plan.length }));
        return [...step1, new AIMessage(plan.trim()), new HumanMessage(buildFlashWriteRequest())];
      } catch (e) { console.warn("[flash-writer] 1段目の決めに失敗（1回で書く）:", e instanceof Error ? e.message : String(e)); return genMessagesBase; }
    })();
    if (replyMasker) console.log(JSON.stringify({ tag: "gen:masked", conversationId, entries: replyMasker.table().length }));
    // 2026-11-06 作業員9: 試験の時だけ、書き手に渡す材料の全文を exam-cache に残す（EXAM_DUMP_WRITER_PROMPT=on＋試験の印・Vercel では動かない・app/lib/exam-writer-dump.ts）
    await import("@/app/lib/exam-writer-dump").then(async (d) => { if (d.writerDumpOn()) { const f = await d.dumpWriterPrompt({ conversationId: conversationId ?? null, messages: genMessages as unknown as Parameters<typeof d.dumpWriterPrompt>[0]["messages"] }); if (f) console.log(JSON.stringify({ tag: "exam:writer-dump", conversationId, file: f })); } }).catch(() => undefined);

    // テンプレート最適化モードは maxTokens 広めの専用モデル（通常生成は createGenerationModel）
    const genStream = (isTemplateOptimize
      ? createTemplateOptimizeModel(autoSendHeaders)
      : createGenerationModel({ defaultHeaders: autoSendHeaders })
    ).stream(genMessages);

    // B-2: 品質判定フラグ（自動返信ハードゲート用）
    // is_applying_docs は静的に判定可能なのでここで計算。
    // has_placeholder / is_truncated はストリーミングをバッファしないため、
    // 生成完了後にクライアント側で判定する（サーバーでは常に false を返す）。
    const qualityFlags = {
      has_placeholder: false,  // [日付]等が残っているか（生成後にクライアントで判定）
      is_truncated: false,     // finish_reason=lengthか（生成後にクライアントで判定）
      is_applying_docs: currentState === "applying" && /審査|書類|申込書|保証人/.test(message),
      auto_ok: false,          // 全チェックfalseなら送信OK候補（クライアントで確定）
    };

    // 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段1: replyAixPre / bodySafetyPre は buildGenerationMessages の前で1回だけ計算済み。
    // G26: 確認約束 verdict に合成（buildGenerationMessages 内と同じ pure 関数・同じ根拠 → 三層で同値）
    const confirmCtxFinal: ConfirmationContextVerdict = applyAixTiming(confirmCtx, confirmationBasisAction(bodySafetyPre, replyAixPre));

    // スタッフ向けガイドメモ: brain(AIX-META) の closing_strategy / reply_direction をメタラインで返す。
    // Step1廃止（2026-08）: 両方 null なら過去のbrain実行がDBに残した ai_summary_json.winning_pattern に
    // フォールバック。
    // AIXボタン種別アナウンス改善(2026-08): AIXタイミング判定がヒットした場合は "closing"（ガイドメモ専用）
    // ではなく実ボタンキー＋「AIX【ボタン名】を押してください: 理由」の具体的指示を優先して返す。
    // ※SUGGESTED_AIXトレーラーが後着で同等以上の情報に上書きするため互換性は保たれる
    //  （トレーラーが出ない場合はこのメタ行の値がそのまま表示され続ける＝従来は空白だった箇所）。
    const suggestedAixForMeta = (() => {
      // 2026-09-12 竹内方針A: メタ行も resolveReplyAix の出力をそのまま使う（トレーラー・ai_draft_check と同じ形）
      if (replyAixPre) return toSuggestedAixPayload(replyAixPre);
      const note = brainMeta?.closing_strategy
        || brainMeta?.reply_direction
        || resolvedSummaryJson?.winning_pattern
        || null;
      return note ? { action: "closing", note } : null;
    })();

    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        async start(controller) {
          // 1行目: メタデータJSON（フロントエンドがok確認に使用）
          // テンプレート最適化モードはボディを「最適化テキストのみ」にするためメタ行を出さない
          if (!isTemplateOptimize) {
            controller.enqueue(encoder.encode(
              JSON.stringify({ ok: true, quality: qualityFlags, suggested_aix: suggestedAixForMeta }) + "\n"
            ));
          }
          // 生成完了テキスト（conversationId 指定時の ai_draft 保存用）
          let finalDraftText = "";
          // 最終チェック前のドラフト本文（センシティブ警告メタを含まない・チェック対象テキスト）
          let draftBody = "";
          // 生成のstop_reason（includeStopReason=true時にトレーラーで呼び出し元へ返す）
          let genStopReason: unknown;
          try {
            const genInputLength = messages.reduce(
              (n, m) => n + (typeof m.content === "string" ? m.content.length : 0), 0
            );
            // f-8: センシティブ案件（クレーム/審査否決/キャンセル・リスケ）検知時はドラフト冒頭に警告メタを付与
            // ※テンプレート最適化モードは会話への返信生成ではないため付与しない
            const sensitiveGateNote = !isTemplateOptimize ? buildSensitiveGateNote(message) : "";
            // ─── 2026-09-11 統合設計（経路F）: 後処理（validateAndClean）の共通化＋安全弁 ───────────────
            //   ①事前の免除: 選ばれたセルの必須要素／未履行約束の復唱（isCellRequiredSentence）はゲートで削除しない（protect）
            //   ②事後の取り消し: ゲートの削除で新たに骨格系 block（決定論・約0ms）が出たら、取り消せるゲート（ピックアップ再宣言のみ）を外して
            //     もう一度 validateAndClean にかけ、GATE_PAIR_CONFLICT（warning・pass=meta）として記録する。
            //     断言禁止（G6・宅建業法）・内覧候補日時・待ち合わせ確定・物件固有金額・見積書カバー文・分割払い提案は取り消さない
            //   gen1・gen2 の両方が同じ関数を通る（旧実装は applyLedgerAutoFix が gen1 だけだった）
            const postprocessLog: Array<{ gen: number; code: string; introduced: string[]; reverted: string[] }> = [];
            // 2026-10-09 竹内「単語をつなげただけのような部分がたまにある」: 生成の直後の文（出口・最終チェックの前）を残す（本文は変えない・DRAFT_RAW_GEN_LOG=off で止める）
            const rawGenerations: string[] = [];
            let lastGateEdits: Array<{ rule: string; before: string; after: string | null; reversible: boolean }> = [];
            // 2026-10-14 区切り1（記録の穴）: 出口ごとの変化（消えた文・足された文）を gen1・gen2・最終チェックの後まで残す（本文は変えない・EXIT_EDITS_LOG=off）
            const exitRec = createExitRecorder();
            let lastValidateIssues: string[] = [];
            let genIndex = 0;
            const gateCheckCtx = {
              recentMessages, lastCustomerMessage: message, customerName: customerName || undefined,
              tpoLabel: tpoNoteForLLM ?? undefined, isEarlyConversation: isFirstEverReplyFromMsgs,
              substance, pairContext, hedge, closerVerdict,
              confirmationContext: confirmCtxFinal, activeTaskTypes, ownPropertyReturnedAll,
              estimateContext: estimateVerdict, sentPropertiesCount: estimateVerdict.sentPropertiesCount,
              ledger: ledgerForCtx ?? undefined, ledgerStrict: ledgerActive, isDeliverableReply: isAixPropertySendMode,
              nameAliases: addressName.aliases,
            };
            // 2026-10-14 区切り2（出口のゲートをブレイン基準に・redeclare-gate.ts）: 見積作成宣言の繰り返し・空室確認の再宣言の旗を物件ごと・時間の窓・費用の質問で決め、
            //   ブレインが約束（か AIX）を決めた番の文は消さない。戻す REDECLARE_GATE_BRAIN=off
            const redeclareNow = Date.now();
            const redeclareProps = brainFreshForMessage ? [...(brainMeta?.current_properties ?? []), brainMeta?.current_property ?? ""].filter((s): s is string => !!s && !!s.trim()) : [];
            const redeclareLogs = recentAixRows.map((r) => ({ aix_type: r.aix_type ?? null, created_at: r.created_at ?? null, property_names: (r as { property_names?: string[] | null }).property_names ?? null, estimate_sent: (r as { estimate_sent?: boolean | null }).estimate_sent ?? null, check_pattern: r.check_pattern ?? null }));
            // 2026-12-23 W2（台帳 #744・KB 246945a7・ESTIMATE_REPORT_NOT_PROMISE 既定 off・estimate-report-read.ts）: 直前のこちらの塊で旧の見積の語（STAFF_ESTIMATE_PROMISE_RE）に当たる文が
            //   全部「送った報告」（物件オススメのカードの締め「🌟最大限割引しました初期費用の御見積書同封させて頂きました！」等）の時は、二重の約束の旗（staff_promised）を立てず、
            //   報告の物件の見積の記録として旗の判断（estimateRedeclareArmed）にだけ渡す（同じ物件・物件が読めない時は今まで通り立つ・送った物件／送った名前の免除は本物の記録のまま）。
            //   20732: 別の2件への初めての見積の約束を「繰り返し」として消していた
            const estimateReport = estimateReportGateInputs({ staffBlock: lastStaffMsgForSearch, staffPromisedEstimate, logs: redeclareLogs, now: redeclareNow });
            if (estimateReport.applied) { noteWriterMark("estimate_report_not_promise"); console.info("[estimate-report-not-promise]", JSON.stringify({ conversationId, reports: estimateReport.read?.reports.length ?? 0, names: estimateReport.read?.names.length ?? 0 })); }
            const estimateGate = estimateRedeclareArmed({
              legacy: estimatePromised, logs: estimateReport.logs, now: redeclareNow, currentProperties: redeclareProps,
              costAsk: asksCost || customerAskingAboutPrice || CUSTOMER_ESTIMATE_REQUEST_RE.test(intentMessage),
              staffPromisedEstimate: estimateReport.staffPromisedEstimate,
            });
            const estimateSentSameProperty = redeclareLogs.some((l) => (l.aix_type === "estimate_sheet" || l.estimate_sent) && redeclareNow - Date.parse(l.created_at ?? "") <= ESTIMATE_REDECLARE_WINDOW_MS && logMatchesCurrent(l.property_names, redeclareProps));
            const estimateSentNames = [...new Set(redeclareLogs.filter((l) => (l.aix_type === "estimate_sheet" || l.estimate_sent) && redeclareNow - Date.parse(l.created_at ?? "") <= ESTIMATE_REDECLARE_WINDOW_MS).flatMap((l) => l.property_names ?? []))];
            const vacancyGate = vacancyRedeclareArmed({ legacy: !!(aixDone?.vacancyCheck || aixDone?.mgmtCheck), logs: redeclareLogs, now: redeclareNow, currentProperties: redeclareProps });
            const redeclareKeep = brainKeepsRedeclare(turnContract, replyAixPre?.action ?? null);
            if (estimatePromised !== estimateGate.armed || !!(aixDone?.vacancyCheck || aixDone?.mgmtCheck) !== vacancyGate.armed || redeclareKeep.estimate || redeclareKeep.vacancy) {
              console.info("[redeclare-gate]", JSON.stringify({ conversationId, estimate: estimateGate, vacancy: vacancyGate, keep: redeclareKeep }));
            }
            const runValidate = (openingFixed: string, aixGates: boolean): { cleaned: string; issues: string[] } => {
              const vOpts = {
                aixGates, customerName, lineDisplayName, estimatePromised, customerMessage: message, lastStaffMsg: lastStaffMsgForSearch,
                // 2026-09-15 竹内（yasuki 事例）: お客様の言葉の「明日」を日本時間の暦で数え直す起点
                customerMessageAt: lastCustomerMsgAt,
                ownPropertyReturnedAll, // 2026-09-22 𝓡さん事例: 送り返しの時は「お送り頂きました物件」への置き換えをしない
                // 2026-09-16 竹内（𝒮 さん事例）: こちらの前の発言が3時間より前なら「先程」を落とす
                lastStaffMessageAt: lastStaffMsgAtForClock,
                // 2026-09-11 竹内方針3: 呼びかけ位置の別名を確定名に統一（applySurfaceFixes ①）
                nameAliases: addressName.aliases,
                customerConditions: customerConditions || groundTruth.customerConditionsDb || "",
                // 2026-09-14 ゆうこ事例: 見積書が不許可の文脈ではゲートの置換文で見積書の約束を作らない
                estimateAllowed: estimateVerdict.mode !== "forbid",
                // 2026-09-15 ゆうこ事例: ブレインが AIX【初期費用について】を選んだ時は本文で初期費用の中身を説明しない
                //   ブレインが別の AIX（条件変更の物件ピックアップ 等）でも、今回の発言が初期費用の中身の質問（場面の証拠 S9）なら同じ
                // 2026-10-01 竹内「家賃込みだけの部分ならAIXじゃなくて自動返信からでも大丈夫」: 家賃込みかの質問だけの連投は S9 に当たっても
                //   本文で「初期費用は翌月分の前家賃込み」と答える（YUMA 実測: 「初期費用に翌月分（9月分）の前家賃が含まれております」がこの置換で
                //   「ご質問ありがとうございます」に消えた）。判定はブレインの入口と同じ rent-included-question.rentIncludedOnlyTurn
                costBreakdownAix: effectiveAction === "cost_breakdown" || (sceneEvidencePre?.scene === "S9_cost_breakdown" && !rentIncludedOnlyTurn(message ?? "") && !contractCostAnswer),
                // 2026-10-09: 本質（ブレイン）が決めた約束の文も消さない（turn-contract.contractProtectsSentence・TURN_CONTRACT_PROTECT=off）
                protect: (s: string) => isCellRequiredSentence(s, pairContext) || contractProtectsSentence(turnContract, s) || (unavailableAckClose().decided && decidedAckKeepsSentence(s) && isAckOnlyTurn(customerMsgUnits)), // 2026-12-15 作業員W3（CHECK_PARTIAL_ACK_CLOSE・216ef0bb/357b2fb6）: お礼だけの番の決めの締め（都度確認・引き続きピックアップ）は再宣言の門で消さない
                aixVacancyDone: !!(aixDone?.vacancyCheck || aixDone?.mgmtCheck), aixPickupDone: !!aixDone?.propertySend, materialFacts: contractMaterialFacts,
                // 2026-10-14 区切り2: 再宣言の2つのゲートだけの旗とブレインの免除（置換文の選び方は今まで通り estimatePromised・aixVacancyDone）
                estimateRedeclareArmed: estimateGate.armed, estimateSentSameProperty, estimateSentNames, estimateDoublePromise: estimateGate.reason === "staff_promised",
                vacancyRedeclareArmed: vacancyGate.armed, brainKeepEstimate: redeclareKeep.estimate, brainKeepVacancy: redeclareKeep.vacancy,
                // 2026-09-26（穴3）: 決まった内覧の日時の復唱は「待ち合わせ確定」の置換（詳細はご連絡）にしない
                scheduledViewingHours,
                // 2026-10-02 ⑫: 会話に既に出ている金額（こちらが送った物件の紹介・見積書の文）の引用は見積金額内訳ゲートで止めない（isGroundedAmountSentence）
                //   8巡目（10/08）: 対象の物件の資料の値（礼金〇ヶ月 等）も「既に出ている文字」として扱う（資料のとおりの答えをゲートで消さない）
                groundText: [...recentMessages.map((m) => m.text ?? ""), ...(contractMaterialFacts ? [contractMaterialFacts] : [])].join(GROUND_SEP),
              };
              let vr = validateAndClean(openingFixed, vOpts);
              const exitG = genIndex;
              if (aixGates && vr.gateEdits.some((e) => e.reversible)) {
                try {
                  // 多重集合で比較（同じ要素が別に既に欠けていても、ゲートの削除で1件増えたら検知する）
                  // 2026-09-11 竹内方針1: PAIR_ELEMENT_MISSING は info（観測専用）になったので、severity 非依存の cellElementGaps（セル必須要素の欠落ラベル）
                  //   ＋ block で残る骨格系（EMPTY_CLOSER / SPLIT_ACK_REPLY）で比較する（旧 skeletonBlockCodes だけだと安全弁が黙って無効になる・E1-k）
                  const gapCodes = (t: string) => [...cellElementGaps(t, gateCheckCtx), ...skeletonBlockCodes(t, gateCheckCtx)];
                  const beforeCodes = gapCodes(openingFixed);
                  const introduced = gapCodes(vr.cleaned).filter((c) => {
                    const i = beforeCodes.indexOf(c);
                    if (i >= 0) { beforeCodes.splice(i, 1); return false; }
                    return true;
                  });
                  if (introduced.length) {
                    const reverted = vr.gateEdits.filter((e) => e.reversible).map((e) => e.before.trim().slice(0, 40));
                    console.warn("[postprocess] GATE_PAIR_CONFLICT → ピックアップ再宣言ゲートを取り消し:", JSON.stringify({ introduced, reverted }));
                    postprocessLog.push({ gen: genIndex, code: "GATE_PAIR_CONFLICT", introduced: [...new Set(introduced)], reverted });
                    vr = validateAndClean(openingFixed, { ...vOpts, aixPickupDone: false });
                  }
                } catch (e) {
                  console.warn("[postprocess] 安全弁の評価に失敗（ゲート結果のまま続行）:", e instanceof Error ? e.message : e);
                }
              }
              lastGateEdits = vr.gateEdits;
              lastValidateIssues = vr.issues;
              exitRec.record(exitG, "validateAndClean", openingFixed, vr.cleaned, vr.issues.slice(0, 8));
              // 2026-09-16 竹内（𝒮 さん事例）「詳細明日等適当なことを俺は入れない」:
              //   何を届けるか決まっていない先送り（「当日迷われないよう明日また詳細ご案内させて頂きます」）を落とす。
              //   何を・いつ・どうするかが決まっている約束（「明日午前中に初期費用詳細確認させて頂き御見積しお送りします」）は残る
              const deferralStripped = exitRec.record(exitG, "stripVagueDeferral", vr.cleaned, stripVagueDeferral(vr.cleaned));
              if (deferralStripped !== vr.cleaned) console.info("[viewing-access] 中身のない先送りを削除");
              // 2026-09-16 竹内（YUYA 事例）「SUUMO以外のポータルサイトはオトリ広告等があるので、このような文を生成する。聞かれた場合」:
              //   ポータルの掲載について聞かれた時の説明はスタッフの実送信そのままなので、LLM に書かせず決定論で足す
              const withPortal = exitRec.record(exitG, "ensurePortalNotice", deferralStripped, contractSkipsInsertion(turnContract, "portal") ? deferralStripped : ensurePortalNotice(deferralStripped, portalVerdict));
              if (withPortal !== deferralStripped) console.info("[portal-notice]", JSON.stringify({ conversationId, kind: portalVerdict.kind, portal: portalVerdict.portalLabel }));
              // 2026-09-17 竹内（あや事例）「ご案内させて頂きますとは、意味がわからない文なので、いれない。無理やり入れない」:
              //   案内する対象が無いまま「ご案内させて頂きますので、」が締めの文に混ざったら、その節だけ落とす（app/lib/reply-phrasing.ts）
              const guidanceFixed = exitRec.record(exitG, "stripPointlessGuidance", withPortal, stripPointlessGuidance(withPortal));
              if (guidanceFixed !== withPortal) console.info("[reply-phrasing] 対象の無いご案内を削除", JSON.stringify({ conversationId }));
              // 2026-09-18 竹内（ゆうこ事例）「情報ではなくて、ここでは点と答える」:
              //   「懸念となる情報はございません」→「懸念となる点はございません」（実送信0件の形だけ直す）
              const wordingFixed = exitRec.record(exitG, "fixAbsenceWording", guidanceFixed, fixAbsenceWording(guidanceFixed));
              if (wordingFixed !== guidanceFixed) console.info("[reply-phrasing] 無い事を言う「情報」を「点」に", JSON.stringify({ conversationId }));
              // 2026-09-19 竹内（ゆうこ事例）「ここで物件名いれると内覧する物件名間違えてしまう可能性があるのでリスクがある」:
              //   こちらが複数のお部屋を送っていて、お客様がまだどれとも言っていない受け止めの文で、
              //   1件だけ名指ししていたら物件名を落とす（実送信 11,830通で誤削除0）
              const propNameGuard = guardPropertyNames({
                text: wordingFixed,
                knownNames: propertyNameCandidates,
                customerTurn: message,
                viewingFixed: viewingAlreadyFixed,
              });
              if (propNameGuard.removed.length > 0) {
                console.info("[property-name-guard] 絞れていない物件名を削除", JSON.stringify({ conversationId, removed: propNameGuard.removed }));
              }
              const propNameFixed = exitRec.record(exitG, "guardPropertyNames", wordingFixed, propNameGuard.text, propNameGuard.removed.map(String));
              // 2026-09-17 竹内（慶次事例）: 謝っている場面の冒頭「かしこまりました！！」を受け止めの言葉に置き換える
              const apologyFixed = exitRec.record(exitG, "ensureApologyOpener", propNameFixed, ensureApologyOpener(propNameFixed, apologyVerdict.apology));
              if (apologyFixed !== propNameFixed) console.info("[apology-ack] 冒頭を受け止めに置き換え", JSON.stringify({ conversationId }));
              // 2026-09-17 竹内（a🤫 事例）「複数の 等いれない」: 物件名を並べた直後の数のまとめ語を落とす
              //   （実データ365日・募集状況の確認を宣言した実送信208通のうち「複数の物件／複数のお部屋」は0件）
              const quantFixed = stripVagueQuantifier(apologyFixed);
              exitRec.record(exitG, "stripVagueQuantifier", apologyFixed, quantFixed.text);
              if (quantFixed.removed.length > 0) console.info("[vague-quantifier] 数のまとめ語を削除", JSON.stringify({ conversationId, removed: quantFixed.removed }));
              // 2026-09-18 竹内（ゆうこ事例）: 今日2回目の「全力でサポート」は落とし、締めが無くなったら引き続き何卒〜を足す
              const fsFixed = stripRepeatedFullSupport(quantFixed.text, fullSupportSentToday);
              exitRec.record(exitG, "stripRepeatedFullSupport", quantFixed.text, fsFixed.text);
              if (fsFixed.removed.length > 0) console.info("[full-support] 今日2回目の全力サポートを削除", JSON.stringify({ conversationId, removed: fsFixed.removed }));
              // 2026-10-02 ⑫: 行末の空白（半角・全角・タブ）を落とす（見えない・人の手打ちでも 7,078通中58通だけ＝飾りに使っていない・scripts/audit-trailing-space.ts）
              // 2026-10-02 ⑫ 6巡目: 日付だけの【】の行・初回の自己紹介の2回目も落とす（人の手打ち 13,630通で 0）
              const tidied = exitRec.record(exitG, "tidy", fsFixed.text, dedupeFirstIntroSentences(stripSystemDateTagLines(stripTrailingLineSpaces(fsFixed.text))));
              // 2026-12-24 作業員W1（竹内さんの決め KB ad98546a・REPLY_BREAKS_BY_LENGTH 既定 off）: 段落の空行を通の長さで整える（空白だけ・字は消さない）
              // 2026-12-24 作業員W1（竹内さんの決め 8ab7558d・NANISOTSU_BY_END_ROLE 既定 off）: 2回目以降の最後の1行の何卒を通の終わり方と長さで足す・外す（文の中の何卒・初回は触らない）
              // 2026-12-29 作業員W1（#2058・8a0894d7・NANISOTSU_END_ROLE_PS_COND 既定 off）: 全体が off でも 2回目以降の PS_CONDITION_CHANGE は足すだけ（外さない・締めのあいさつがあれば足さない）。
              //   印と出口の控えの名前をこのセルの道だけ分ける（nanisotsu_ps_cond・nanisotsuPsCond＝毎晩の phrase-source-count が「竹内さんが消して送った」を数える）
              const nrMode = !isFollowUp && !isTemplateOptimize ? nanisotsuEndRoleMode({ cell: pairContext.ruleId, isFirstContact: isFirstEverReplyFromMsgs === true }) : null;
              const nr = nrMode ? applyNanisotsuByEndRole(tidied, { isFirstContact: isFirstEverReplyFromMsgs === true, addOnly: nrMode === "add_only" }) : null;
              if (nr?.change) { if (nrMode === "add_only") noteWriterMark("nanisotsu_ps_cond"); else noteWriterMark("nanisotsu_end_role"); } // 記録だけ（出口が変えた番・印は字のまま＝試験の名簿が探す）
              const tidied2 = nr?.change ? exitRec.record(exitG, nrMode === "add_only" ? "nanisotsuPsCond" : "nanisotsuByEndRole", tidied, nr.text, [nr.change]) : tidied;
              const brk = replyBreaksByLengthOn() ? breaksByLength(tidied2) : null;
              return { cleaned: brk?.changes.length ? exitRec.record(exitG, "breaksByLength", tidied2, brk.text, brk.changes) : tidied2, issues: vr.issues };
            };
            /** 行動台帳の決定論自動修正（gen1・gen2 共通。名前不明時は呼びかけごと省く＝「〇〇さん」を本文に書き込まない） */
            const applyLedgerFixToDraft = (body: string): string => {
              if (!ledgerActive || isFollowUp || !body.trim()) return body;
              const fx = applyLedgerAutoFix(body, ledger, { customerMessage: message ?? "", name: customerName ? `${customerName}さん` : "", isDeliverableReply: isAixPropertySendMode });
              if (fx.applied.length) { console.info("[ledger-autofix]", JSON.stringify(fx.applied)); return exitRec.record(genIndex, "applyLedgerAutoFix", body, fx.text, fx.applied.map(String)); }
              return body;
            };
            // ─── 生成ストリーム消費＋後処理の共通関数 ───────────────────────
            // 1回目生成と「最終チェック指摘フィードバック再生成」（下のリトライループ）の両方で使うため関数化。
            // 挨拶強制置換・validateAndClean・テンプレ後処理のロジックは従来と同一。
            const consumeGeneration = async (
              streamPromise: typeof genStream
            ): Promise<{ body: string; stopReason: unknown }> => {
              let fullText = "";
              let stopReason: unknown;
              // プロンプトキャッシュ効果の観測（コスト最適化の検証基盤）:
              // LangChain の AIMessageChunk は usage_metadata（正規化済み）または
              // response_metadata.usage（Anthropic生形式）にキャッシュ統計を載せる。両方を拾う。
              let cacheUsage: { read: number; write: number; input: number; inputIsTotal?: boolean } | null = null;
              for await (const chunk of await streamPromise) {
                // thinking有効時等、content が string ではなくブロック配列で届くケースに対応。
                // text ブロックのみ抽出し、thinking ブロックは本文に混ぜない。
                const text = typeof chunk.content === "string"
                  ? chunk.content
                  : Array.isArray(chunk.content)
                    ? chunk.content
                        .map((b) =>
                          typeof b === "string"
                            ? b
                            : b != null && typeof b === "object" &&
                              (b as { type?: string }).type !== "thinking" &&
                              typeof (b as { text?: unknown }).text === "string"
                              ? (b as { text: string }).text
                              : ""
                        )
                        .join("")
                    : "";
                fullText += text;
                if (chunk.response_metadata?.stop_reason) stopReason = chunk.response_metadata.stop_reason;
                // キャッシュ統計の捕捉: message_start 相当のチャンクに input_tokens とキャッシュ内訳が載る
                const um = (chunk as {
                  usage_metadata?: {
                    input_tokens?: number;
                    input_token_details?: { cache_read?: number; cache_creation?: number };
                  };
                }).usage_metadata;
                if (um && (um.input_tokens ?? 0) > 0) {
                  cacheUsage = {
                    read: um.input_token_details?.cache_read ?? 0,
                    write: um.input_token_details?.cache_creation ?? 0,
                    input: um.input_tokens ?? 0,
                    inputIsTotal: true, // LangChain の usage_metadata.input_tokens はキャッシュ分を含む合計
                  };
                }
                const rawUsage = (chunk.response_metadata as {
                  usage?: { cache_read_input_tokens?: number; cache_creation_input_tokens?: number; input_tokens?: number };
                } | undefined)?.usage;
                if (!cacheUsage && rawUsage && typeof rawUsage.input_tokens === "number") {
                  cacheUsage = {
                    read: rawUsage.cache_read_input_tokens ?? 0,
                    write: rawUsage.cache_creation_input_tokens ?? 0,
                    input: rawUsage.input_tokens ?? 0,
                  };
                }
              }
              // 2026-09-17 竹内（返信生成の keep-warm）: usage が届いた＝Anthropic がこの prefix を読んだ／書いた（キャッシュに実在する）ので、ここで初めて記録する。
              //   gen1・gen2 で同じ prefix なので1回だけ。after は brain_decision_logs.body_block_code の記録と同じくストリームの中から登録できる
              if (persist && cacheUsage && warmPrefix && !warmPrefixRecorded) {
                warmPrefixRecorded = true;
                const wp = warmPrefix;
                try { after(() => recordWarmPrefix(wp)); } catch (e) { console.warn("[generate-reply] warm prefix record skipped:", e instanceof Error ? e.message : e); }
              }
              // プロンプトキャッシュ効果の観測ログ（read>0 = キャッシュHIT / write>0 = キャッシュ書込 / どちらも0 = 無効）
              if (cacheUsage) {
                console.log(
                  `[cache:gen-reply] read=${cacheUsage.read}` +
                  ` write=${cacheUsage.write}` +
                  ` input=${cacheUsage.input}` +
                  ` conv=${conversationId}`
                );
                // 2026-09-13 RAG 監査: 全経路で同じ形（read/write/uncached/total）に。LangChain の input は合計なので非キャッシュ分に直す
                logLlmUsage("generate-reply", {
                  cache_read_input_tokens: cacheUsage.read,
                  cache_creation_input_tokens: cacheUsage.write,
                  input_tokens: cacheUsage.inputIsTotal ? Math.max(0, cacheUsage.input - cacheUsage.read - cacheUsage.write) : cacheUsage.input,
                }, { conversationId });
              }
              warnIfTruncated(stopReason, genInputLength);
              // 2026-09-19 竹内: 読み替えた分をここで実名に戻す（後処理より先。挨拶の強制置換・検査は実名で動く）。
              //   戻し切れなかったら**その下書きは使わない**（お客様に仮名で送る事故を防ぐ＝fail-closed）。
              //   全文が揃ってから戻すので、仮名が chunk の境目で割れる心配はない。
              if (replyMasker && fullText) {
                const back = replyMasker.unmask(fullText);
                const left = replyMasker.leftovers(back);
                if (left.length > 0) {
                  console.error(JSON.stringify({ tag: "gen:unmask-leftover", conversationId, count: left.length }));
                  throw new Error("生成文の伏せ字を元に戻せませんでした。もう一度お試しください");
                }
                fullText = back;
              }
              if (process.env.DRAFT_RAW_GEN_LOG !== "off" && fullText) rawGenerations.push(fullText.slice(0, 1200));
              if (shouldPrependGreeting && !isTemplateOptimize) {
                // 真の初回: 全バッファして冒頭挨拶を強制置換（AIが誤生成しても確実に正しい名前を出す）
                // ※テンプレート最適化モードは常に下の通常バッファ経路（テンプレの構成を挨拶強制置換で壊さない）
                // G30（2026-09-08 Fable5）: 挨拶は resolveGreeting で決定論確定済み。LLM 出力の冒頭挨拶センテンスを
                // 剥がして固定挨拶に置換する（greeting.ts enforceOpening。旧 aiGreetingPattern / greetingSentencePattern を移設）
                const { cleaned: openingFixed, fixes: openingFixes } = enforceOpening(fullText, greetingDecision);
                if (openingFixes.length) console.log("[greeting] enforce:", openingFixes);
                exitRec.record(genIndex, "enforceOpening", fullText, openingFixed, openingFixes.map(String));
                // aixGates: プロンプトのAIXゲート指示をLLMが無視した場合の機械検証（違反文を宣言テンプレに置換）
                // customerName/lineDisplayName: 本文に混入したLINE表示名を確定的に実名へ置換／除去
                const { cleaned, issues } = runValidate(openingFixed, true);
                if (issues.length > 0) console.warn("[validate-reply] issues:", issues);
                // enqueue はここでは行わない: 下の最終チェック（前頭前野モデル）＋センシティブ警告付与後に一括出力する
                return { body: cleaned, stopReason };
              }
              // 非初回: 全テキストをバッファしてから validateAndClean を適用してストリーム出力
              // G32: late_apology（催促）/ 夜間接頭辞は enforceOpening で確定差し込み。
              //      standard / none は LLM が挨拶行・お待たせを書いた時のみ決定論の挨拶行に差し替え（お待たせは常に除去。プロンプト＋final-check に委ねる）
              const { cleaned: openingFixed, fixes: openingFixes } = isTemplateOptimize
                ? { cleaned: fullText, fixes: [] as string[] }
                : enforceOpening(fullText, greetingDecision);
              if (openingFixes.length) console.log("[greeting] enforce:", openingFixes);
              exitRec.record(genIndex, "enforceOpening", fullText, openingFixed, openingFixes.map(String));
              // aixGates: 通常返信ドラフトのみ機械検証。テンプレート最適化はAIX由来の日時・金額が正当なため対象外
              const { cleaned, issues } = runValidate(openingFixed, !isTemplateOptimize);
              if (issues.length > 0) console.warn("[validate-reply] issues:", issues);
              let outText = cleaned;
              // テンプレート最適化モードの後処理: noEmoji時の絵文字除去（旧adaptルート互換。号室先頭ゼロ除去は 2026-09-27 にやめた）
              if (isTemplateOptimize) {
                // 2026-09-27 竹内さん「資料の文字はそのまま」: 号室の先頭ゼロ除去（stripRoomLeadingZeros）はやめた
                // 出口: 今日こちらが会話文を送った後の冒頭の挨拶を消す（消す方向だけ・足さない。名前の行は残す）。
                //   誤削除0の確認: template_selection_logs の全件（scripts/audit-staff-relation.ts）で、9/22 の方針以降
                //   「会話文を送った日×最適化した文に挨拶」を送った6件はスタッフが6件とも消していた（残した0件）。
                //   資料文だけの日は消さない（スタッフは 37/38 で挨拶を残す）＝ templateTalkedToday が false なので通らない。
                if (templateTalkedToday) {
                  const g = applyDailyGreeting(outText, { staffSentToday: true, greetingPhrase: "", name: "" });
                  if (g.action === "removed") {
                    console.log(JSON.stringify({ tag: "template-optimize:greeting-removed", conversationId }));
                    outText = g.text;
                  }
                }
                // 2026-09-27 竹内「AIX でも『お待たせ致しました』を使わない」: テンプレ最適化には出口が無かった（生成16件・送った文に7件残った・9/27 より前）。
                //   AIX の出口と同じ replaceWaitedOpening（挨拶行のその語だけ差し替え・名前の行は残す・誤削除0は AIX 実送信712通×2条件で確認済み）。
                //   今日こちらが会話文を送った後は挨拶を足さない（上の templateTalkedToday と同じ値）
                //   ※ 🟣（aixSourceMessage あり）だけ。🟠（通常テンプレ）の実送信では誤削除0を確かめていないので今まで通り（検証の指摘・9/27）
                if (aixSourceMessage) {
                  const w = replaceWaitedOpening(outText, templateTalkedToday ? "" : "お世話になっております！！");
                  if (w.replaced) {
                    console.log(JSON.stringify({ tag: "template-optimize:waited-replaced", conversationId, count: w.replaced }));
                    outText = w.text;
                  }
                }
                // 中国の字「收」（9/21 慶次「ご査收ください」がそのまま送られた）。日本語の返信で「査收」が正しい場面は無い＝誤置換0
                if (aixSourceMessage && outText.includes("査收")) outText = outText.replace(/査收/g, "査収");
                // 全体を「」で包んだ出力（8/22 Sky・8/27 A 等 4件）: 通常返信と同じ外し方。テンプレ原文が「で始まる時は触らない
                if (aixSourceMessage && outText.startsWith("「") && outText.endsWith("」") && !preprocessedTemplate.trim().startsWith("「")) {
                  outText = outText.slice(1, -1).trim();
                }
                // 手本（他のお客様への実送信）の伏せた物件名が出ていないか（記録だけ・書き換えない）。
                //   設計知見「別の顧客の情報が混ざった」はまずこの『わざと他人の会話を載せている経路』を疑う
                if (staffExamples?.masked.length) {
                  const leaked = findLeakedSpans(outText, staffExamples.masked, [aixSourceMessage, preprocessedTemplate, history, pendingScheduledMessages.map((m) => m.text ?? "").join("\n")].join("\n"));
                  if (leaked.length) console.warn(JSON.stringify({ tag: "template-optimize:example-leak", conversationId, leaked }));
                }
                // g-7: 金額ハルシネーション機械検証（テンプレ最適化はaixGates対象外のため専用ポストチェック）
                // 【物件固有の金額・数値はAIが画像を見れないため生成禁止】— 出力中の「〜円」が
                // スタッフ由来ソース（AIX物件情報・テンプレ原文・予約送信AIX・会話履歴・希望条件DB）に
                // 実在するか検証し、ソースにない金額は「〇〇円」に置換する（プロンプト指示無視の最終防衛線）
                const amountSource = [
                  aixSourceMessage,
                  preprocessedTemplate,
                  pendingScheduledMessages.map((m) => m.text ?? "").join("\n"),
                  history,
                  customerConditions,
                ].filter(Boolean).join("\n");
                const { cleaned: amountChecked, unmatched } = verifyAmountsAgainstSource(outText, amountSource);
                if (unmatched.length > 0) {
                  console.warn("[validate-reply] template-optimize 金額ソース不一致(〇〇円に置換):", unmatched);
                  outText = amountChecked;
                }
                if (noEmoji) outText = outText.replace(/[😊😌🌟✨]/gu, "");
                // 決定的禁止語彙スキャン（テンプレ最適化は final-check を完全バイパスするため専用の最終防衛線）
                // 「スモラ」のみ決定的置換可能（→「弊社」）。他は構造依存のため警告ログのみ（テンプレ原文由来の可能性があるため自動削除しない）
                if (outText.includes("スモラ")) {
                  console.warn("[validate-reply] template-optimize 禁止語彙「スモラ」検出 → 「弊社」に置換");
                  outText = outText.split("スモラ").join("弊社");
                }
                for (const bannedWord of ["名称未設定", "**", "少々お待ちください"]) {
                  if (outText.includes(bannedWord)) {
                    console.warn(`[validate-reply] template-optimize 禁止語彙検出（要目視確認）: ${bannedWord}`);
                  }
                }
                outText = outText.trim();
              }
              // 2026-10-01 竹内「同じ絵文字を2重で使っているが実際していない。もう一つの絵文字を使うか省いている」:
              //   文末の同じ絵文字の2回目以降は、誘導の締めなら外し・他は 😌／😊 の未使用の方に替える（言葉は消さない）。
              //   実送信: 同じ絵文字だけは 4.0%（AI の下書き 8.1%・下書きの同じ絵文字はスタッフが 65% 直した）。emoji-repeat.ts・scripts/audit-emoji-repeat.ts
              if (!noEmoji) {
                const dr = dedupeRepeatedEmoji(outText);
                if (dr.changes.length) {
                  console.log(JSON.stringify({ tag: "generate-reply:emoji-repeat-fixed", conversationId, changes: dr.changes }));
                  outText = exitRec.record(genIndex, "dedupeRepeatedEmoji", outText, dr.text);
                }
              }
              // enqueue はここでは行わない: 下の最終チェック（前頭前野モデル）＋センシティブ警告付与後に一括出力する
              return { body: outText, stopReason };
            };
            // 1回目の生成
            genIndex = 1;
            let gen1 = await consumeGeneration(genStream);
            // 2026-10-16 弱い所②（下書きが挨拶1行だけ残る穴）: DeepSeek の1文字ずつの形が途中で切れた（llm-alt の ALT_STREAM_CUT_STOP）時は、
            //   切れた文を下書きにせず Claude で1回だけ作り直す（名札を reply_generate_claude にすると別クラウドへ回らない）。戻す ALT_STREAM_CUT=off
            if (String(gen1.stopReason ?? "") === ALT_STREAM_CUT_STOP && !isTemplateOptimize) {
              console.warn(JSON.stringify({ tag: "gen:alt-stream-cut", conversationId, partialChars: gen1.body.length, head: gen1.body.slice(0, 30) }));
              rawGenerations.length = 0;
              gen1 = await consumeGeneration(createGenerationModel({ defaultHeaders: { ...autoSendHeaders, [LLM_ACTION_HEADER]: "reply_generate_claude" } }).stream(messages)); // Claude には flash の一覧を足さない（指示は1文字も変えない）
            }
            draftBody = gen1.body;
            genStopReason = gen1.stopReason;
            // 2026-10-18 ③ flash の時だけ: 答える項目の一覧の全部に触れたかを語の重なりで確かめ、抜けていたら1回だけ書き直す（この後は今まで通りの最終チェック）
            //   前置きは1回目と同じ（genMessages の後ろに下書きと依頼を足すだけ）＝キャッシュが効く
            if (flashParts.has("recheck") && flashWriterRecheckOn() && (flashItems.length || flashNoInvite) && draftBody.trim()) {
              const missing = missingFlashItems(flashItems, draftBody);
              const invite = flashNoInvite ? (draftBody.normalize("NFKC").match(INVITE_RE)?.[0] ?? null) : null;
              if (missing.length || invite) {
                try {
                  const fb = buildFlashRewriteFeedback(missing, { invite });
                  const genR = await consumeGeneration(createGenerationModel({ defaultHeaders: autoSendHeaders, maxRetries: 0 }).stream([
                    ...genMessages,
                    new AIMessage(replyMasker ? replyMasker.maskBlock(draftBody) : draftBody),
                    new HumanMessage(replyMasker ? replyMasker.maskBlock(fb) : fb),
                  ]));
                  const still = genR.body.trim() ? missingFlashItems(flashItems, genR.body) : missing;
                  const inviteAfter = !!invite && INVITE_RE.test(genR.body.normalize("NFKC"));
                  // 抜けが減った（増えていない）か、誘いが消えた時だけ書き直しを使う
                  const use = !!genR.body.trim() && String(genR.stopReason ?? "") !== ALT_STREAM_CUT_STOP && still.length <= missing.length && (still.length < missing.length || (!!invite && !inviteAfter));
                  console.log(JSON.stringify({ tag: "gen:flash-recheck", conversationId, missing: missing.map((m) => m.label.slice(0, 20)), after: still.length, invite, inviteAfter, used: use }));
                  if (use) { draftBody = genR.body; genStopReason = genR.stopReason ?? genStopReason; }
                } catch (e) { console.warn("[flash-writer] 書き直しに失敗（1回目のまま）:", e instanceof Error ? e.message : String(e)); }
              }
            }
            // 2026-11-03 作業員6 文の統括: 設計図から外れた・確かめで引っかかった時に1回だけ書き直す（COMPOSE_REWRITE=on・既定 off・2回目は無し）。
            //   前置きは1回目と同じ（genMessages の後ろに下書きと依頼を足すだけ＝キャッシュが効く・flash の書き直しと同じ型）。引っかかりが減った時だけ使う
            if (composeRun && !isTemplateOptimize && draftBody.trim()) {
              try {
                const cs = await import("@/app/lib/compose-blueprint-server");
                if (cs.composeRewriteOn()) {
                  const units = customerMsgUnits.length ? customerMsgUnits : [message ?? ""];
                  const mainPoint = String((brainMeta as { main_point?: string | null } | null)?.main_point ?? "") || null;
                  const need = await cs.composeRewriteNeed({ draft: draftBody, blueprint: composeRun.blueprint, customerUnits: units, mainPoint, conversationId: conversationId ?? null });
                  if (need.score > 0) {
                    noteWriterMark("compose_rewrite"); // 2026-12-01 作業員A（書き手の印・記録だけ）
                    const genR = await consumeGeneration(createGenerationModel({ defaultHeaders: autoSendHeaders, maxRetries: 0 }).stream([
                      ...genMessages,
                      new AIMessage(replyMasker ? replyMasker.maskBlock(draftBody) : draftBody),
                      new HumanMessage(replyMasker ? replyMasker.maskBlock(need.note) : need.note),
                    ]));
                    const after = genR.body.trim() && String(genR.stopReason ?? "") !== ALT_STREAM_CUT_STOP
                      ? await cs.composeRewriteNeed({ draft: genR.body, blueprint: composeRun.blueprint, customerUnits: units, mainPoint, conversationId: conversationId ?? null }) : null;
                    const used = !!after && after.score < need.score;
                    composeRewriteLog = { reasons: need.reasons, after: after?.reasons ?? null, used };
                    console.log(JSON.stringify({ tag: "gen:compose-rewrite", conversationId, reasons: need.reasons, after: after?.reasons ?? null, used }));
                    if (used) { draftBody = genR.body; genStopReason = genR.stopReason ?? genStopReason; }
                  } else composeRewriteLog = { reasons: [], after: null, used: false };
                }
              } catch (e) { console.warn("[compose-rewrite] 書き直しに失敗（1回目のまま）:", e instanceof Error ? e.message : String(e)); }
            }
            // 2026-09-09 Fable5 行動台帳: 生成直後の決定論自動修正（Sonnet 不使用）。台帳に実績が無い「再度／改めて／お送りした〇〇／完了形」を
            //   語の削除・未来形置換で正す（final-check 修正ループと同じ applyLedgerAutoFix）。テンプレ最適化・follow-up は対象外
            //   2026-09-11 統合設計: gen1・gen2 共通の applyLedgerFixToDraft（名前不明時に「〇〇さん」を書き込まない）
            draftBody = applyLedgerFixToDraft(draftBody);
            // ─── 最終チェック+接地修正ループ（前頭前野モデル v2 / claude-haiku-4-5）────
            // check1(≤2.5s) → blockあり時のみ 接地修正(≤3.5s) → check2(≤2.5s)。チェックは計2回上限。
            // 修正は checkpoint事実・DBルール・顧客条件に接地し、引用検証を通らない置換は破棄。
            // 修正版は再チェックでblock解消を確認できた場合のみ採用（未検証文は絶対に出さない）。
            // block解消不能時は元ドラフト+block指摘+revision_exhausted のまま返し、
            // スタッフ確認モーダルに委ねる（強制置換なし）。チェック失敗は従来どおり fail-open。
            // トレーラーの finalCheck に revision_count が必ず載る（監査用）。
            let finalCheck: CheckResult | null = null;
            let finalCheckGateLog: FinalCheckGateLog | null = null; // 2026-10-02 要否の判定（作り直しで finalCheck が置き換わっても tpo_debug に残す）
            if (isTemplateOptimize && draftBody.trim()) {
              console.log(JSON.stringify({tag:"degradation:fail-open",path:"template-bypass",conversationId}));
              // 2026-11-12 作業員20: テンプレ最適化でも BANNED_WORD の安全の線（ブランド名・プレースホルダ・システム語・作業メモ）だけは最終チェックと同じ語の一覧で見る
              //   （本文は変えない・当たった時だけ block の結果を載せて画面の指摘と自動送信の関所に届ける・passes_completed が空なので関所は完走の証拠にしない・戻す TEMPLATE_SAFETY_LINE=off）
              if ((process.env.TEMPLATE_SAFETY_LINE ?? "").trim().toLowerCase() !== "off") {
                const safetyHits = safetyLineIssues(draftBody);
                if (safetyHits.length) {
                  console.warn(JSON.stringify({ tag: "template-optimize:safety-line", conversationId, codes: safetyHits.map((i) => `${i.code}:${i.evidence.slice(0, 20)}`) }));
                  finalCheck = { ok: false, issues: safetyHits, passes_completed: [], elapsed_ms: 0, checked_text_hash: await sha1(draftBody.trim()), revision_count: 0 };
                }
              }
            }
            // 2026-11-13 作業員5（やり直しの輪・FC_BLUEPRINT_REDO=shadow）: 最終チェックの文脈を印の段まで持ち出す（書き直しの口に同じ文脈を渡す）
            let fcCtxForBlueprintRedo: Parameters<typeof runGroundedRevision>[2] | null = null;
            if (!isTemplateOptimize && draftBody.trim()) {
              try {
                // 段階の日本語説明（MEDIUM-2: STAGE_SKIP検出用）
                const STAGE_JP: Record<string, string> = {
                  first_reply: "初回対応（挨拶・条件ヒアリング開始）",
                  hearing: "条件ヒアリング中",
                  proposing: "物件提案・案内中",
                  viewing: "内覧調整・内覧後フォロー中",
                  applying: "申込準備中",
                  closed_won: "成約済み",
                  closed_lost: "失注後の再接触",
                };
                // ng_properties: brainGuidanceNote IIFE内の ngProps と同一ロジック（IIFE外から再導出）
                // brainFreshForMessage ゲートは IIFE側と揃える（stale時は古いリストで「安全」誤認を防ぐ）
                const ngPropertiesForCheck: string[] = brainFreshForMessage
                  ? (brainMeta?.property_search_params?.ng_properties ?? [])
                      .filter((p) => p?.property_name)
                      .map((p) => `${p.property_name}${p.room_no ? ` ${p.room_no}` : ""}`)
                  : [];
                // 2026-12-10 作業員C（ギガ 54f412ce・30日 40/450番）: 名簿は「送った物件ぜんぶ」＝お客様が今聞いている物件の名前まで削っていた。聞かれた物件を外す（FC_NG_EXCLUDE_ASKED=on・印 fc_ng_asked）
                const ngPropertiesForCheckAsked = dropAddedFromNg(ngForFinalCheck(ngPropertiesForCheck, { customerText: message, quotedText: quotedContextNote, brainMeta: brainMeta as Parameters<typeof ngForFinalCheck>[1]["brainMeta"] }), viewAdd.names);
                // 1回目チェックと再生成後の2回目チェックで同一コンテキストを使う
                const finalCheckCtx = {
                  dbRules,
                  finalCheckRules: finalCheckRules || undefined,
                  recentMessages,
                  lastCustomerMessage: message,
                  // 2026-09-08 語彙セマンティクス: 送付済み物件数を履歴から決定論で算出（countSentProperties: 見積書画像・地図等は除外）
                  sentPropertiesCount: estimateVerdict.sentPropertiesCount,
                  // 見積書の文脈判定 verdict（生成側と同一オブジェクト → E5 / E10 で参照）
                  estimateContext: estimateVerdict,
                  // Step1廃止（2026-08）: 旧 step1Json（Step1生JSON）→ brainMeta のコンパクトサブセット。
                  // message-local フィールドは鮮度ゲート（brainFreshForMessage）通過時のみ含める
                  // reply_direction / key_topics / avoid_topics は TPO上書き後の effective値を渡す
                  // （生brainMetaを渡すと、TPOで封じたはずの話題をファイナルチェックが要求する逆転が起きる）
                  brainContextJson: brainMeta
                    ? JSON.stringify({
                        closing_strategy: brainMeta.closing_strategy ?? null,
                        reply_direction: effectiveReplyDirection ?? brainMeta.reply_direction ?? null,
                        key_topics: effectiveKeyTopics,
                        avoid_topics: activeAvoidTopics,
                        recommended_tone: brainMeta.recommended_tone ?? null,
                        next_steps: brainMeta.next_steps ?? [],
                        // 2026-09-13 監査 抜け3: 生成は fresh の時だけ WAIT を効かせるのに、検査には生の値を渡していた（古い wait で CTA を削らせない）
                        engagement_stance: brainLocalFresh ? (brainMeta.engagement_stance ?? null) : null,
                        ...(brainFreshForMessage
                          ? {
                              customer_questions: brainMeta.customer_questions ?? [],
                              repeated_concern: brainMeta.repeated_concern ?? null,
                              current_property: brainMeta.current_property ?? null,
                              condition_change_type: brainMeta.condition_change_type ?? null,
                              hesitancy_pattern: brainMeta.hesitancy_pattern ?? null,
                              future_timeline: brainMeta.future_timeline ?? null,
                            }
                          : {}),
                      })
                    : undefined,
                  // お客様の確定名を情報源に含める（anomaly_scan の FABRICATED_NAME 誤検知を防ぐ）
                  staffSourceText: [
                    customerName ? `お客様のお名前: ${customerName}さん` : "",
                    aixSourceMessage,
                    customerConditions,
                    // 2026-10-14 区切り3: 物件資料の読み取り（資料のとおりの答えを作り話と見ない）
                    materialAnswer?.note ?? "",
                  ].filter(Boolean).join("\n") || undefined,
                  checkpointFacts: groundTruth.checkpointFacts,
                  customerConditionsDb: groundTruth.customerConditionsDb,
                  account: convAccount,   // 2026-10-28 下書きが触れた会社の事実のブランド分け（FC_COMPANY_FACTS_BY_DRAFT）
                  isAutoSend: enforceReplyModeGate,   // HIGH-1/2: 自動送信経路のみ true
                  // S-4: 生成側 shouldPrependGreeting（初回挨拶強制）と同値。開口語チェック／INTRO_REPEAT の初回免除に使う
                  isEarlyConversation: isFirstEverReplyFromMsgs,
                  isAix: true,                        // generate-reply はAIX機能そのもの
                  // S-2: 段階ラベルは phaseGuideKey 基準（TPO・PHASE_GUIDE・final-check で同一キー）
                  conversationStage: STAGE_JP[phaseGuideKey] ?? currentState, // MEDIUM-2
                  phaseKey: phaseGuideKey,
                  // S-5: 顧客名の一貫性チェック（checkNameConsistency）用
                  customerName: customerName || undefined,
                  allowNames: allowNamesForCheck.length ? allowNamesForCheck : undefined,
                  // 2026-09-11 竹内方針3: スタッフが過去に呼んだ名前・顧客の名乗りは block しない（resolveAddressName の aliases）
                  nameAliases: addressName.aliases,
                  // 2026-09-21 竹内「ファイナルチェックのところはちゃんとブレインやAIX-METAと連携されてるんかな？」:
                  //   旧は action と enforcement_level（＋stance）だけだった。ブレインが出している
                  //   返信の方向性・必ず触れる内容・触れない内容・トーン・締め方を**全部渡す**。
                  //   検査はこれに沿って見る（自前の物差しで別のことを言わない）。
                  brainMeta: brainMeta
                    ? {
                        // S-3: チェック側にも鮮度ゲート済み action を渡す（stale action で STAGE_SKIP 抑制・Brain判定済み免除が効かないように）
                        action: effectiveAction,
                        enforcement_level: (brainMeta.enforcement_level ?? "recommended") as "required" | "recommended",
                        engagement_stance: (brainMeta.engagement_stance ?? null) as "push" | "wait" | null,
                        reply_direction: brainMeta.reply_direction ?? null,
                        key_topics: brainMeta.key_topics ?? null,
                        avoid_topics: brainMeta.avoid_topics ?? null,
                        recommended_tone: brainMeta.recommended_tone ?? null,
                        closing_strategy: brainMeta.closing_strategy ?? null,
                        reply_mode: brainMeta.reply_mode ?? null,
                        // 2026-09-21 竹内「場面でいれるかどうかはブレインに判断させる」
                        reply_opener: (brainMeta as { reply_opener?: OpenerLabel | null }).reply_opener ?? null,
                      }
                    : null,
                  checkpointStage: brainMeta?.checkpoint_stage ?? null, // Fix③: brain実態フェーズ（DB stateと乖離検出用）
                  tpoLabel: tpoNoteForLLM ?? undefined, // TPO場面（感謝返し/ネガ文脈/強推し直後 等）をチェック側にも共有
                  ngProperties: ngPropertiesForCheckAsked.length ? ngPropertiesForCheckAsked : undefined,
                  // 2026-09-08 Fable5 G10/G26/G6/G30: 生成側と同一オブジェクトを検査側に渡す（三者同名）。detCtx / postDetCtx にも同じ行を置く
                  moveOutSubject,                                                  // G10
                  confirmationContext: confirmCtxFinal, activeTaskTypes, ownPropertyReturnedAll, // G26
                  aixVacancyDone: !!(aixDone?.vacancyCheck || aixDone?.mgmtCheck), materialFacts: contractMaterialFacts, staffFreeRentFacts: staffFreeRentFacts ?? undefined, // G6（validateAndClean と同値）・8巡目 資料のとおり・フリーレントはスタッフの送付だけ
                  greetingKind: greetingDecision.kind, expectedOpening: greetingDecision.openingLine, greetingDecision: toGreetingLite(greetingDecision), // G30/G31
                  substance, pairContext,                                          // 2026-09-09 REPLY_SKELETON（四者同名）
                  hedge, closerVerdict,                                            // 2026-09-09 この事例: ヘッジゲート・締めポリシー（四者同名）
                  turnContract,   // 2026-10-08 本質（turn-contract）: 本質に反する中身を足させる指摘は書き直さない
                  // 2026-10-13 ブレイン基準: ブレインが今の発言から読んだ質問（今の発言を見た時だけ）＝context_check の答えるべき項目の補い・取りこぼしの指摘を直す裏付け
                  customerQuestions: brainFreshForMessage ? (brainMeta?.customer_questions ?? null) : null,
                  brainStrategy: brainLocalFresh ? brainStrategy : null, parallelSearch: parallelSearchReplyOn, cellConflicts, // 2026-09-10 この事例: 会話スコープ方針・セル衝突（四者同名）
                  ledger: ledgerForCtx ?? undefined, isDeliverableReply: isAixPropertySendMode, ledgerStrict: ledgerActive, // 2026-09-09 行動台帳（生成側と同一オブジェクト・四者同名）
                  // 2026-09-11 統合設計（経路F1）: 後処理ゲートの判断（resolvePickupGate 整合後）。生成ノート・後処理・検査が同じ値
                  aixDone: aixDone ? { propertySend: aixDone.propertySend, vacancyCheck: aixDone.vacancyCheck, mgmtCheck: aixDone.mgmtCheck, pickupGateReason: aixDone.pickupGateReason } : null,
        // 2026-09-19 竹内（慶次事例）: 宣言行の条件語の根拠に登録条件も使う
        customerConditions,
                };
                fcCtxForBlueprintRedo = finalCheckCtx;
                // センシティブ案件（クレーム/審査否決/キャンセル）は「参考のみ・手動確認必須」の草稿のため
                // チェックのみ実行し、接地修正・フィードバック再生成でドラフトを機械的に触らない
                // （謝罪ニュアンス等を revision が壊すリスク回避＋最大90秒超の無駄コスト削減。指摘の可視化だけで十分）
                const finalCheckStart = Date.now(); // regen込み総予算の基準時刻（5-12）
                // 2026-10-02 竹内「ファイナルチェックが必要かどうかの監査」: センシティブは今までどおり runFinalCheck・それ以外は runFinalCheckWithRevision。
                //   要否の判定（決まり文句だけ×了承だけ）は記録だけ（影の運用）。FINAL_CHECK_GATE=on の時だけ skip で LLM の段を省く（app/lib/final-check-gated.ts）
                const loop = await runFinalCheckGated(draftBody, finalCheckCtx, {
                  sensitive: !!sensitiveGateNote, autoSendConversation, postApply: postApplyConversation,
                  stateUnknown: !!conversationId && postApplyResolved === null, budgetMs: 90000, conversationId,
                });
                finalCheckGateLog = loop.gate;
                noteWriterPartMarks({ finalCheckGate: loop.gate }); // 2026-12-12 作業員R1（#884・記録だけ・row.draft.marks と同じ印を row.writerMarks にも）
                finalCheck = loop.finalCheck;
                // 2026-10-14 区切り1: 最終チェックの書き直し（引き金の指摘コード＋書き直しの後の applySurfaceFixes）を出口として残す（DOUBLE_DECLARATION の削除もここに出る）
                exitRec.record(1, "final_check_revision", draftBody, loop.finalDraft, [...(loop.finalCheck.pre_revision_issues ?? []), ...(loop.finalCheck.revision_surface_fixes ?? []).map((f) => `surface:${f}`)]);
                // 2026-12-10 作業員D: ブレインが確認の約束を決めた番で、点検の直しが確認の約束の文を消したら戻す（keep-check-promise・既定 off FC_KEEP_CHECK_PROMISE）
                // 2026-12-10 作業員D（C の D 案と1つ・竹内さん 12/10 夕「最終チェックもボトルネックにならないよう仕組化」）: 書き直しがブレインの方針の要の語を消した／code＋中身で新しい block を作ったら書き直しの前に戻す（final-check-brain-keep・既定 off FC_REVISION_KEEP_BRAIN_KEY）
                const fcAfter1 = exitRec.record(1, "keep_brain_key", loop.finalDraft, keepBrainKeyAtExit({ before: draftBody, after: loop.finalDraft, direction: brainMeta?.reply_direction ?? null, preCodes: loop.finalCheck.pre_revision_issues ?? [], preHeads: loop.finalCheck.pre_revision_heads, postHeads: loop.finalCheck.issues.map(issueHead), postBlockCodes: loop.finalCheck.issues.filter((i) => i.severity === "block").map((i) => i.code), conversationId, where: "revision1" }));
                if (fcAfter1 !== loop.finalDraft) finalCheck.revision_reverted = "brain_key";
                draftBody = exitRec.record(1, "keep_check_promise", fcAfter1, keepCheckPromiseAtExit({ before: draftBody, after: fcAfter1, codes: loop.finalCheck.pre_revision_issues ?? [], brainCheck: brainDecidedCheckPromise(brainMeta, turnContract), conversationId, where: "revision1" })); // ベスト草稿（成功時=修正版 / 修正不能時=元ドラフト）
                if (finalCheck.revision_count === undefined) finalCheck.revision_count = 0;
                finalCheck.regen_count = 0;
                // ─── 最終チェック問題→フィードバック再生成ループ（最大1リトライ）────
                // 接地修正ループ（runFinalCheckWithRevision内部）を通しても warning 以上の指摘が
                // 残った場合、指摘内容（何が問題か＋どう修正すべきか）を修正指示としてまとめ、
                // 元プロンプト＋1回目ドラフト＋フィードバックで Sonnet に丸ごと再生成させ、
                // 再生成ドラフトに最終チェック（2回目）を再適用する。
                // ・2回目のチェックで問題なければそれを返す
                // ・2回目でも問題が残れば2回目の結果をそのまま返す（無限ループ防止・最大1リトライ）
                // ・再生成の失敗・空生成時は1回目の結果で続行（fail-open）
                // ・regen_count がトレーラー/ai_draft_check に載る（監査用）
                // ─── 2026-09-21 竹内 ───
                //   「ファイナルチェックはハルシネーションがないようにする部分となる。逆に足を引っ張るようなことはしない。
                //     ブレインで判断されて文生成されてるのだから、ブレインの部分は生成の際に完了できている」
                //   文体・構成の指摘（開口語・締め・言い回しの数・骨格）は**見せない・作り直させない**。
                //   数えるのは続ける（学習と監査のため）。分類は app/lib/final-check-scope.ts の1か所。
                const scoped = splitFinalCheckIssues(finalCheck.issues);
                if (scoped.styleOnly.length > 0) {
                  console.log(JSON.stringify({
                    tag: "final-check:style-only",
                    conversationId,
                    codes: scoped.styleOnly.map((i) => `${i.code}:${i.severity}`),
                  }));
                }
                finalCheck.issues = scoped.shown;
                const retryIssues = finalCheck.issues.filter(
                  // 2026-10-09: 本質（ブレイン）に反する中身を足させる・消させる指摘はフィードバック再生成に渡さない（turn-contract.issueContradictsContract）
                  (it) => it.severity === "block" && it.code !== "UNCHECKED_AUTO_SEND" && !issueContradictsContract(it, turnContract)
                    // 2026-11-12 作業員15: 段階の語の網（審査・契約・鍵）が今の質問・ブレインの答え／約束の文を作り直しに渡さない（既定 on・FC_ANSWER_KEEP=off で止める）
                    && !fcKeepsBrainSentence(it, { contract: turnContract, draft: draftBody, customerText: message })
                );
                // 2026-09-11 統合設計（D1）: 再生成すると finalCheck が loop2 で丸ごと置換されるため、1回目生成のチェック結果を別に残す
                const firstPass = { issues: finalCheck.pre_revision_issues ?? finalCheck.issues.map((i) => `${i.code}:${i.severity}`), head: draftBody.slice(0, 80) };
                // センシティブ案件は再生成もスキップ（手動確認前提。指摘はトレーラーで可視化される）
                if (retryIssues.length > 0 && !sensitiveGateNote) {
                  try {
                    // 2026-09-11 統合設計（S3・YUYA 事例）: 同じ修正案を重複して渡さない（同じ文を3回貼らせない）
                    const seenRetry = new Set<string>();
                    const retryIssuesDedup = retryIssues.filter((it) => {
                      const k = `${it.code}|${it.suggestion ?? ""}`;
                      if (seenRetry.has(k)) return false;
                      seenRetry.add(k);
                      return true;
                    });
                    const feedback = [
                      "【最終チェック結果のフィードバック】",
                      "あなたが直前に生成した返信ドラフトを最終チェックした結果、以下の問題が見つかりました。",
                      "問題を全て解消した返信を、これまでと同じ指示・同じ条件で最初から書き直してください。",
                      "",
                      "検出された問題:",
                      ...retryIssuesDedup.map((it, i) =>
                        `${i + 1}. ${it.message}` +
                        (it.evidence ? `（該当箇所:「${it.evidence}」）` : "") +
                        (it.suggestion ? ` → 修正方法: ${it.suggestion}` : "")
                      ),
                      "",
                      "注意:",
                      // 2026-09-09 Fable5 往復文脈: 再生成でも骨格（直前発話×顧客返答・必須要素）を落とさない
                      `- 【往復文脈】${pairContext.summary}`,
                      // 2026-09-10 Fable5 Sさん事例: rule=null だと【必須要素】行が丸ごと落ち、regen が
                      //   「何を書けばよいか」の材料を1つも受け取れなかった（修正ループが枯れる第3の経路）。
                      //   null でも WE DO の**選択肢**は渡す（「〇〇の1文を添えろ」型の強制はしない）。
                      //   when が false の要素（この場面に無い要素）は出さない＋{viewingOffer} 等は実値に置換する
                      // 2026-09-21 竹内「ブレインが勝つようにする」: 作り直しでも同じ関数で必須要素を決める（四者同名）
                      ...(pairContext.rule
                        ? [`- 【必須要素】${resolveMustInclude(pairContext, { strategy: brainStrategy, brainFresh: brainLocalFresh }).active.map((m, i) => `${i + 1}.${fillPairPlaceholders(m.label, pairContext)}`).join(" ")}（各1文以上。「かしこまりました！！」で終えず行動宣言またはサポート継続宣言で終える）`]
                        // 2026-09-11 統合設計（経路B）: 内覧提案リテラルは {viewingOffer}（顧客名スロット済み・名前不明なら呼びかけなし）
                        // 2026-09-23 点検（あっぴ事例の続き）: ここだけ語順が「条件・家賃の交渉」だったため 9/23 の一括置換から漏れていた。
                        //   作り直しの指示は**プロンプトの最後**に付く＝最も強い位置で、同じ呼び出しの中の
                        //   「言及禁止: 家賃交渉」（ブレインの avoid_topics）と正面から矛盾していた。他の3か所と同じ文言に揃える
                        : [`- 【WE DO の選択肢】次のいずれか1つだけを文脈から選ぶ（複数並べない）: ①内覧のご案内提案（「${fillPairPlaceholders("{viewingOffer}", pairContext)}」・具体的な候補日時は書かない）②募集状況の確認 ③御見積書の作成・送付 ④ご条件に合うお部屋のピックアップ ⑤費用の交渉（礼金・敷金・管理費・初期費用・仲介手数料のみ。お客様が費用について頼んだ・聞いた時だけ選ぶ。家賃・賃料の値下げ交渉はこちらから宣言しない）`]),
                      "- 指摘箇所だけを直すのではなく、返信全体を自然な文章として書き直すこと",
                      "- 問題のなかった部分の内容・トーンは維持すること",
                      "- 返信本文のみを出力すること（説明・前置き・修正内容の解説は書かない）",
                    ].join("\n");
                    console.warn(
                      "[generate-reply] 最終チェック指摘あり→フィードバック再生成:",
                      retryIssues.map((it) => it.code).join(",")
                    );
                    // 2026-09-19 竹内: 修正ループも同じ読み替えを通す（1回目だけ伏せても2回目で実名が出る）。
                    //   仮名は会話 ID から決まるので、1回目と同じ名前になり前置きのキャッシュも保たれる。
                    const retryMessages = [
                      ...genMessages,
                      new AIMessage(replyMasker ? replyMasker.maskBlock(draftBody) : draftBody),
                      new HumanMessage(replyMasker ? replyMasker.maskBlock(feedback) : feedback),
                    ];
                    genIndex = 2;
                    const gen2 = await consumeGeneration(
                      // 修正ループも1回目とまったく同じ印を付ける＝**同じ相手に回る**。
                      // 2026-09-21 竹内「ファイナルチェックしたあとでの生成される文のところはdeepsheekとなっているのか」:
                      //   自動返信の歯止め（allowAutoSend）を既定 on にしたので、作り直しも DeepSeek に回る。
                      //   （以前は「自動返信の会話は再生成も Claude のまま」だった）
                      createGenerationModel({ defaultHeaders: autoSendHeaders }).stream(retryMessages)
                    );
                    if (gen2.body.trim()) {
                      // 2026-09-11 統合設計: gen2 にも gen1 と同じ台帳の決定論自動修正を掛ける（旧実装は gen1 のみ＝非対称）
                      const gen2Body = applyLedgerFixToDraft(gen2.body);
                      // 2026-11-12 作業員15: 作り直し（1回目の文→2回目の文）も出口の記録に残す（旧は作り直しの前の文が先頭80字しか残らず、作り直しで消えた文を数えられなかった・記録だけ）
                      exitRec.record(2, "final_check_regen", draftBody, gen2Body, retryIssuesDedup.map((it) => `${it.code}:${it.severity}`));
                      // 再生成ドラフトにも最終チェック＋接地修正ループを適用（未チェック文は絶対に出さない）
                      // 予算はループ単位ではなく「check1開始からの総経過時間」から逆算（regen込みで最悪2〜3分に膨らむのを防止。
                      // 全体上限150s − 経過時間、下限20s）
                      const loop2Budget = Math.max(20000, 150000 - (Date.now() - finalCheckStart));
                      const loop2 = await runFinalCheckWithRevision(gen2Body, finalCheckCtx, Math.min(60000, loop2Budget));
                      exitRec.record(2, "final_check_revision", gen2Body, loop2.finalDraft, [...(loop2.finalCheck.pre_revision_issues ?? []), ...(loop2.finalCheck.revision_surface_fixes ?? []).map((f) => `surface:${f}`)]);
                      const fcAfter2 = exitRec.record(2, "keep_brain_key", loop2.finalDraft, keepBrainKeyAtExit({ before: gen2Body, after: loop2.finalDraft, direction: brainMeta?.reply_direction ?? null, preCodes: loop2.finalCheck.pre_revision_issues ?? [], preHeads: loop2.finalCheck.pre_revision_heads, postHeads: loop2.finalCheck.issues.map(issueHead), postBlockCodes: loop2.finalCheck.issues.filter((i) => i.severity === "block").map((i) => i.code), conversationId, where: "regen" }));
                      if (fcAfter2 !== loop2.finalDraft) loop2.finalCheck.revision_reverted = "brain_key";
                      draftBody = exitRec.record(2, "keep_check_promise", fcAfter2, keepCheckPromiseAtExit({ before: draftBody, after: fcAfter2, codes: [...retryIssuesDedup.map((it) => `${it.code}:${it.severity}`), ...(loop2.finalCheck.pre_revision_issues ?? [])], brainCheck: brainDecidedCheckPromise(brainMeta, turnContract), conversationId, where: "regen" }));
                      finalCheck = loop2.finalCheck;
                      // 2026-09-21 竹内: 2回目のチェックでも文体・構成は見せない（1回目と同じ絞り込み）
                      finalCheck.issues = splitFinalCheckIssues(finalCheck.issues).shown;
                      finalCheck.ok = !finalCheck.issues.some((i) => i.severity === "block");
                      finalCheck.regen_count = 1;
                      finalCheck.first_pass_issues = firstPass.issues;
                      finalCheck.first_pass_draft_head = firstPass.head;
                      genStopReason = gen2.stopReason ?? genStopReason;
                      console.log(
                        "[generate-reply] 再生成後チェック:",
                        finalCheck.issues.length === 0 ? "指摘解消" : `指摘残り(${finalCheck.issues.length}件)`
                      );
                    } else {
                      console.warn("[generate-reply] フィードバック再生成が空出力→1回目の結果で続行");
                      console.log(JSON.stringify({tag:"degradation:fail-open",path:"regen-empty",conversationId,blockCount:finalCheck?finalCheck.issues.filter((i)=>i.severity==="block").length:null}));
                    }
                  } catch (regenErr) {
                    console.error("[generate-reply] フィードバック再生成失敗（1回目の結果で続行）:", regenErr);
                    console.log(JSON.stringify({tag:"degradation:fail-open",path:"regen-error",conversationId,blockCount:finalCheck?finalCheck.issues.filter((i)=>i.severity==="block").length:null,error:String(regenErr).slice(0,200)}));
                  }
                }
                // 顧客名の最終防衛線: 接地修正（Haiku）は [CHECKPOINT]/[CONDITIONS]/[RULES] に無い
                // 事実で置換できない仕様のため FABRICATED_NAME を自力で直せない（引用検証で修正ごと破棄される）。
                // 名前だけはDB由来の確定値があるので、修正ループ通過後にコード側で確定的に上書きする。
                const { cleaned: nameFixed, fixes: nameFixes } = enforceCustomerName(draftBody, {
                  customerName,
                  lineDisplayName,
                });
                if (nameFixes.length > 0) {
                  console.warn("[generate-reply] 最終チェック後の顧客名修正:", nameFixes);
                  draftBody = exitRec.record(0, "enforceCustomerName", draftBody, nameFixed, nameFixes.map(String));
                  // S-5(f): FABRICATED_NAME の一括削除は、実際に置換した名前（nameFixes の evidence）を含む指摘のみに限定
                  const fixedNames = nameFixes.map((f) => (f.match(/「([^」]+)さん」/)?.[1] ?? "")).filter(Boolean);
                  finalCheck.issues = finalCheck.issues.filter((i) => !(i.code === "FABRICATED_NAME" && fixedNames.some((n) => i.evidence.includes(n))));
                  finalCheck.ok = !finalCheck.issues.some((i) => i.severity === "block");
                }
                // 2026-09-17 竹内（YUYA 事例）: ポータルの決まった説明も修正ループ（接地修正・再生成）の後に確定的に掛け直す。
                //   出口（validate）で足した後に final-check:revision が走り、「比較的オトリ物件が少ない…」と書き換えられていた
                const portalFixed = contractSkipsInsertion(turnContract, "portal") ? draftBody : ensurePortalNotice(draftBody, portalVerdict);
                if (portalFixed !== draftBody) {
                  console.info("[portal-notice] 修正ループ後に再適用", JSON.stringify({ conversationId, kind: portalVerdict.kind }));
                  draftBody = exitRec.record(0, "ensurePortalNotice", draftBody, portalFixed);
                }
                // 2026-09-17 竹内（あや事例）: 対象の無い「ご案内させて頂きますので、」も修正ループの後に掛け直す
                //   （最終チェックの「WE DO を入れる」指摘で再生成が戻すことがあるため。ポータルと同じ位置・同じ理由）
                const guidanceFixedFinal = stripPointlessGuidance(draftBody);
                if (guidanceFixedFinal !== draftBody) {
                  console.info("[reply-phrasing] 修正ループ後に対象の無いご案内を削除", JSON.stringify({ conversationId }));
                  draftBody = exitRec.record(0, "stripPointlessGuidance", draftBody, guidanceFixedFinal);
                }
                // 2026-09-18 竹内（ゆうこ事例）: 「情報はございません」→「点はございません」も修正ループの後に掛け直す
                const wordingFixedFinal = fixAbsenceWording(draftBody);
                if (wordingFixedFinal !== draftBody) {
                  console.info("[reply-phrasing] 修正ループ後に「情報」を「点」に", JSON.stringify({ conversationId }));
                  draftBody = exitRec.record(0, "fixAbsenceWording", draftBody, wordingFixedFinal);
                }
                // 2026-09-19 竹内（ゆうこ事例）: 絞れていない物件名も修正ループの後に掛け直す（再生成が戻すため）
                const propNameFinal = guardPropertyNames({
                  text: draftBody,
                  knownNames: propertyNameCandidates,
                  customerTurn: message,
                  viewingFixed: viewingAlreadyFixed,
                });
                if (propNameFinal.removed.length > 0) {
                  console.info("[property-name-guard] 修正ループ後に絞れていない物件名を削除", JSON.stringify({ conversationId, removed: propNameFinal.removed }));
                  draftBody = exitRec.record(0, "guardPropertyNames", draftBody, propNameFinal.text, propNameFinal.removed.map(String));
                }
                // 2026-09-17 竹内（慶次事例）: 冒頭の受け止めも修正ループの後に掛け直す（挨拶の強制置換が「かしこまりました」を戻すことがある）
                const apologyFixedFinal = ensureApologyOpener(draftBody, apologyVerdict.apology);
                if (apologyFixedFinal !== draftBody) {
                  console.info("[apology-ack] 修正ループ後に冒頭を受け止めに置き換え", JSON.stringify({ conversationId }));
                  draftBody = exitRec.record(0, "ensureApologyOpener", draftBody, apologyFixedFinal);
                }
                // 2026-09-17 竹内（a🤫 事例）: 数のまとめ語も修正ループの後に掛け直す（同じ理由）
                const quantFinal = stripVagueQuantifier(draftBody);
                if (quantFinal.removed.length > 0) {
                  console.info("[vague-quantifier] 修正ループ後に数のまとめ語を削除", JSON.stringify({ conversationId, removed: quantFinal.removed }));
                  draftBody = exitRec.record(0, "stripVagueQuantifier", draftBody, quantFinal.text);
                }
                // 2026-09-18 ゆうこ事例: 今日2回目の全力サポートも修正ループの後に掛け直す（最終チェックが戻すことがある）
                const fsFinal = stripRepeatedFullSupport(draftBody, fullSupportSentToday);
                if (fsFinal.removed.length > 0) {
                  console.info("[full-support] 修正ループ後に今日2回目の全力サポートを削除", JSON.stringify({ conversationId, removed: fsFinal.removed }));
                  draftBody = exitRec.record(0, "stripRepeatedFullSupport", draftBody, fsFinal.text);
                }
                // 2026-10-02 ⑫: 行末の空白も修正ループの後に落とし直す（書き直しが戻すことがある）
                draftBody = exitRec.record(0, "tidy", draftBody, dedupeFirstIntroSentences(stripSystemDateTagLines(stripTrailingLineSpaces(draftBody))));
                // 2026-10-02 ⑫（YUMA の実送信テスト・再生 first_contact_02／flow4 t01）: 挨拶行（初回の はじめまして・催促の謝罪）も修正ループの後に掛け直す。
                //   書き直しが「かしこまりました！！ / 西淀川区内…」のように挨拶行ごと落とした下書きが出た（本番の記録では 177 中 1・DeepSeek の書き直しで多い）。
                //   挨拶行が既に先頭にある時は触らない（同じ関数を2回掛けて本文の文を剥がさない）
                if (!isTemplateOptimize && greetingDecision.enforce && greetingDecision.openingLine && !draftBody.trimStart().startsWith(greetingDecision.openingLine)) {
                  const reopen = enforceOpening(draftBody, greetingDecision);
                  if (reopen.cleaned !== draftBody) {
                    console.info("[greeting] 修正ループ後に挨拶行を掛け直し", JSON.stringify({ conversationId, kind: greetingDecision.kind }));
                    draftBody = exitRec.record(0, "enforceOpening", draftBody, reopen.cleaned, reopen.fixes.map(String));
                  }
                }
                // 2026-12-24 作業員W1（KB ad98546a・REPLY_BREAKS_BY_LENGTH 既定 off）: 修正ループ・挨拶の掛け直しの後にも空行を通の長さで整え直す（同じ関数を2回掛けても同じ答え）
                // 2026-12-24 作業員W1（8ab7558d・NANISOTSU_BY_END_ROLE 既定 off）: 修正ループの後にも何卒の行を決めに合わせ直す（同じ関数を2回掛けても同じ答え）
                //   12/29 #2058（8a0894d7）: 上と同じ口（全体の決め／2回目以降の PS_CONDITION_CHANGE は足すだけ）
                const nrMode2 = !isFollowUp && !isTemplateOptimize ? nanisotsuEndRoleMode({ cell: pairContext.ruleId, isFirstContact: isFirstEverReplyFromMsgs === true }) : null;
                if (nrMode2) { const nr2 = applyNanisotsuByEndRole(draftBody, { isFirstContact: isFirstEverReplyFromMsgs === true, addOnly: nrMode2 === "add_only" }); if (nr2.change) { if (nrMode2 === "add_only") noteWriterMark("nanisotsu_ps_cond"); else noteWriterMark("nanisotsu_end_role"); draftBody = exitRec.record(0, nrMode2 === "add_only" ? "nanisotsuPsCond" : "nanisotsuByEndRole", draftBody, nr2.text, [nr2.change]); } }
                if (replyBreaksByLengthOn()) { const brk2 = breaksByLength(draftBody); if (brk2.changes.length) draftBody = exitRec.record(0, "breaksByLength", draftBody, brk2.text, brk2.changes); }
              } catch (checkErr) {
                // A-2: final-check の例外時も決定論チェック（純関数・LLM不要）だけは必ず実行する（fail-open with deterministic）
                console.error("[generate-reply] final-check失敗（fail-open・決定論チェックのみで続行）:", checkErr);
                console.log(JSON.stringify({tag:"degradation:fail-open",path:"exception",conversationId,error:String(checkErr).slice(0,300)}));
                try {
                  const detCtx = {
                    recentMessages, lastCustomerMessage: message, isAutoSend: enforceReplyModeGate,
                    isEarlyConversation: isFirstEverReplyFromMsgs, tpoLabel: tpoNoteForLLM ?? undefined,
                    phaseKey: phaseGuideKey, customerName: customerName || undefined,
                    allowNames: allowNamesForCheck.length ? allowNamesForCheck : undefined,
                    nameAliases: addressName.aliases,                                // 2026-09-11 竹内方針3
                    sentPropertiesCount: estimateVerdict.sentPropertiesCount,
                    estimateContext: estimateVerdict,
                    moveOutSubject,                                                  // G10
                    confirmationContext: confirmCtxFinal, activeTaskTypes, ownPropertyReturnedAll, // G26
                    aixVacancyDone: !!(aixDone?.vacancyCheck || aixDone?.mgmtCheck), materialFacts: contractMaterialFacts, staffFreeRentFacts: staffFreeRentFacts ?? undefined, // G6（validateAndClean と同値）・8巡目 資料のとおり・フリーレントはスタッフの送付だけ
                    greetingKind: greetingDecision.kind, expectedOpening: greetingDecision.openingLine, greetingDecision: toGreetingLite(greetingDecision), // G30/G31
                    substance, pairContext,                                          // 2026-09-09 REPLY_SKELETON（四者同名）
                    hedge, closerVerdict,                                            // 2026-09-09 この事例: ヘッジゲート・締めポリシー（四者同名）
                    turnContract,   // 2026-10-08 本質（turn-contract）: 本質に反する中身を足させる指摘は書き直さない
                  // 2026-10-13 ブレイン基準: ブレインが今の発言から読んだ質問（今の発言を見た時だけ）＝context_check の答えるべき項目の補い・取りこぼしの指摘を直す裏付け
                  customerQuestions: brainFreshForMessage ? (brainMeta?.customer_questions ?? null) : null,
                    brainStrategy: brainLocalFresh ? brainStrategy : null, parallelSearch: parallelSearchReplyOn, cellConflicts, // 2026-09-10 この事例: 会話スコープ方針・セル衝突
                    ledger: ledgerForCtx ?? undefined, isDeliverableReply: isAixPropertySendMode, ledgerStrict: ledgerActive, // 2026-09-09 行動台帳
                  };
                  const nameRes = enforceCustomerName(draftBody, { customerName, lineDisplayName });
                  draftBody = nameRes.cleaned;
                  // 2026-09-21 竹内「ファイナルチェックはハルシネーションがないようにする部分」:
                  //   LLM の検査が落ちた時の縮退経路でも文体は見せない（絞り込みは全経路で同じ）
                  const det = splitFinalCheckIssues(runDeterministicChecks(draftBody, detCtx)).shown;
                  const degraded: CheckResult = {
                    ok: !det.some((i) => i.severity === "block"),
                    issues: det,
                    passes_completed: [],
                    elapsed_ms: 0,
                    checked_text_hash: await sha1(draftBody.trim()),
                    revision_count: 0,
                    regen_count: 0,
                  };
                  if (enforceReplyModeGate) {
                    degraded.issues.push({ pass: "rule_check", severity: "block", code: "UNCHECKED_AUTO_SEND", message: "LLMチェック未完了のため自動送信不可", evidence: "", suggestion: "手動確認" });
                    degraded.ok = false;
                  }
                  finalCheck = degraded;
                } catch (detErr) {
                  console.error("[generate-reply] 決定論チェックも失敗（チェックなしで続行）:", detErr);
                  finalCheck = null;
                }
              }
            }
            // ─── 優先度1(抜け穴対策): AIX切替検出 ─────────────────────────────
            // 「ドラフトがAIX境界を越えた」= 本来AIXで送るべき場面だったというシグナル。
            // - required切替: revision_exhausted かつ AIX_BOUNDARY_* block 残存
            //   → 壊れたドラフトを ai_draft に保存せず、suggested_aix_button を強制セットし
            //     SUGGESTED_AIX トレーラー（enforcement_level=required）でAIX誘導する
            // - hint: 軽度（warning級 / 修正で解消済み）の AIX_BOUNDARY 指摘
            //   → brain(suggested_aix_meta) が無提案だった場合のフォールバック候補（recommended）にする
            //     （従来 final-check の検出結果は SUGGESTED_AIX に一切反映されていなかった）
            // 2026-09-10 Fable5 Sさん事例（原因E）: revision_exhausted（AIが直せなかった block が残っている）は
            //   自動送信のハードストップにする。壊れたドラフトをそのまま顧客に送らず、スタッフの目に入れる。
            //   ※ 手動経路（enforceReplyModeGate=false）は従来どおり元ドラフト＋指摘表示のまま（強制置換はしない）
            if (!isTemplateOptimize && finalCheck && enforceReplyModeGate && finalCheck.revision_exhausted
                && finalCheck.issues.some((it) => it.severity === "block")
                && !finalCheck.issues.some((it) => it.code === "REVISION_EXHAUSTED_AUTO_SEND")) {
              finalCheck.issues.push({
                pass: "meta", severity: "block", code: "REVISION_EXHAUSTED_AUTO_SEND",
                message: "AIが自動修正を試みても block 指摘が解消できませんでした（revision_exhausted）。自動送信は行わずスタッフ確認に回します",
                evidence: finalCheck.issues.find((it) => it.severity === "block")?.evidence ?? "",
                suggestion: "残っている指摘を手動で直してから送信してください",
              });
              finalCheck.ok = false;
            }
            // 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段1: 生成後も AIX はブレインの判断のまま（断言コードから AIX を選ばない）。
            //   final-check で直せなかった block（unresolvedBlock）は enforcement を required に上げる／自動送信を止める（stopAutoSend）だけ。
            //   ブレインが AIX なしで本文が直せない時は suggested_aix=null（P5.1 の汎用の案内）＋ [AIX誘導中]
            let replyAixPost: ReplyAix | null = replyAixPre;
            let aixBoundaryRequired: { action: string; code: string } | null = null;
            if (!isTemplateOptimize && finalCheck && replyAixInput) {
              const mapped = finalCheck.issues.filter((it) => isSceneMappedCode(it.code));
              const unresolved = finalCheck.revision_exhausted ? mapped.find((it) => it.severity === "block") ?? null : null;
              const post = resolveReplyAixDecision({
                ...replyAixInput,
                assertionHits: mapped.map((it) => it.code),
                unresolvedBlock: unresolved?.code ?? null,
              });
              replyAixPost = post.aix;
              if (post.stopAutoSend && unresolved) {
                aixBoundaryRequired = { action: replyAixPost?.action ?? "", code: unresolved.code };
                if (!replyAixPost) {
                  // ブレインは AIX なし・本文は直せない食い違い（段2で brain_decision_logs.body_block_code に記録する）
                  console.log(JSON.stringify({ tag: "aix:body-block-without-brain-aix", conversationId, code: unresolved.code, brainAction: brainDecision?.action ?? null, fresh: brainDecision?.fresh ?? false }));
                  // 2026-09-12 段2: 同じ会話で最新のブレインの判断の行に body_block_code を残す（ブレインの学習材料・fail-open）
                  const blockCode = unresolved.code;
                  if (persist) after(async () => {
                    try {
                      const { data: lastDec } = await supabase
                        .from("brain_decision_logs")
                        .select("id")
                        .eq("conversation_id", conversationId)
                        .order("created_at", { ascending: false })
                        .limit(1)
                        .maybeSingle();
                      if (lastDec?.id) await supabase.from("brain_decision_logs").update({ body_block_code: blockCode }).eq("id", lastDec.id);
                    } catch (e) {
                      console.warn("[generate-reply] body_block_code update failed:", conversationId, e instanceof Error ? e.message : e);
                    }
                  });
                }
              }
            }
            // 同一絵文字の重複を決定的に除去（初出のみ残す・EMOJI_RULEの機械的最終防衛線）
            // プロンプト指示だけでは絵文字の個数制御は確率的にしか効かないためコードで保証する。
            // Extended_Pictographic で拾うため許可外絵文字（🥰等）の重複にも効く。
            // ※テンプレート最適化はテンプレ原文の絵文字配置が正当なため対象外
            if (!isTemplateOptimize && draftBody) {
              const seenEmoji = new Set<string>();
              const deduped = draftBody.replace(/\p{Extended_Pictographic}/gu, (e) =>
                seenEmoji.has(e) ? "" : (seenEmoji.add(e), e)
              );
              if (deduped !== draftBody) {
                console.warn("[generate-reply] 同一絵文字の重複を機械除去しました");
                draftBody = deduped;
              }
            }
            // S-5(e): 旧・貪欲正規表現による NAME_MISMATCH ブロック（「私の方でも竹田さん」を別名扱いして block）は廃止。
            //         名前チェックは checkNameConsistency（final-check runDeterministicChecks 内）が初回・recheck・後処理後に同一条件で走る
            // A-14 / §5: システムマーカー（<<<FINAL_CHECK 等）が本文に混入した場合は最終防衛線として除去
            if (!isTemplateOptimize && draftBody && /<<<(?:FINAL|SUGGESTED|STOP)/.test(draftBody)) {
              console.warn("[generate-reply] 本文にシステムマーカー混入 → 除去");
              draftBody = draftBody.replace(/\n?<<<(?:FINAL|SUGGESTED|STOP)[\s\S]*$/, "").trim();
            }
            // AIが返信全体を「」で囲む場合がある → 先頭「末尾」ペアを除去（後処理再検査より前に行う）
            if (!isTemplateOptimize && draftBody.startsWith("「") && draftBody.endsWith("」")) {
              draftBody = draftBody.slice(1, -1).trim();
            }
            // 2026-09-14 竹内（くれあ事例）: 条件フォームの ⑦初期費用の限度額が家賃の3倍未満（「10〜20」・家賃15〜17万）等なら
            //   「初期費用も最大限割引させて頂き…費用を出来る限り抑えさせて頂きます！！」を必ず入れる（判定は initial-cost-tight.ts・セルの必須要素と同じ）。
            //   必須要素の指示だけでは YUMA 再現で 1/3 しか書かれなかったため、挨拶の固定と同じく決定論で差し込む（金額・物件を含まない自社方針の文）
            // 2026-10-09: 本質が閉じる番・費用を言わない番は差し込まない（turn-contract.contractSkipsInsertion・TURN_CONTRACT_POSTPROCESS=off）
            if (!isTemplateOptimize && draftBody && requiresInitialCostSave(pairContext) && !contractSkipsInsertion(turnContract, "initial_cost")) {
              const ins = insertInitialCostSave(draftBody, customerName ?? "");
              if (ins.inserted) {
                console.log(JSON.stringify({ tag: "initial-cost-save:inserted", conversationId, evidence: resolveInitialCostTight(pairContext.substance.units.join("\n")).evidence || "cost_question_before_property" }));
                draftBody = ins.text;
              }
            }
            // 2026-09-18 竹内（𝒮❦ 事例）「生成された文のように軽い文ではなくて、この状況だとお客さんと約束して
            //   （状況が分かってるんやから）信頼関係を結ぶ形とする。そうしたら成約率も上がるから」:
            //   入居時期の交渉結果で「いつ頃お申込みすればよいか」を報告 → お客様は了承だけ、の場面は
            //   お礼で終わらせず「{申込の目安日}に一度その時点の募集状況をご連絡させて頂きます！！」を約束する。
            //   日付は直前のスタッフ発言から取った値だけを使う（こちらで日を作らない）。
            //   必須要素の指示だけでは書かれないことがあるので、初期費用の一文と同じく決定論でも差し込む。
            if (!isTemplateOptimize && draftBody) {
              const waiting = requiresWaitingCommitment(pairContext);
              if (waiting && !contractSkipsInsertion(turnContract, "waiting")) {
                const withCommit = ensureWaitingCommitment(draftBody, waiting);
                if (withCommit !== draftBody) {
                  console.log(JSON.stringify({ tag: "waiting-commitment:inserted", conversationId, date: contactDateLabel(waiting), evidence: waiting.evidence }));
                  draftBody = withCommit;
                }
              }
            }
            // 2026-10-02 竹内さんが YUMA の LINE で見つけた文の出口（人の実送信で変わる 0通の形だけ・scripts/audit-okyaku-address.ts・audit-wording-exits-1002.ts）:
            //   ⑥「お客様って言葉使わない」→ 相手を指す「お客様」を〇〇さん／呼ばない形に（okyaku-address.ts）
            //   ⑥「それより前に〜の部分、ここでは断定的な表現使わない」・②入金で押さえる → 落とす（payment-timing-wording.ts）
            //   ⑤「全て確認させて頂きます」「募集されているお部屋の…」→ 一括確認・空きがございましたら を直す（bulk-check-wording.ts）
            //   ⑧「状況に応じて絵文字なしで大丈夫」「スタッフのを基に構成する」→ 場面ごとにスタッフの割合で外す（emoji-situational・初回の挨拶は外さない）
            if (!isTemplateOptimize && draftBody) {
              const w: string[] = [];
              const tailBefore = draftBody;   // 2026-12-10 作業員D: この段の出口（二重の約束を外す 等）で消えた文も出口の記録に（fc_removed・記録だけ）
              const ok1 = fixSecondPersonOkyaku(draftBody, addressName?.name || customerName || null); if (ok1.changes.length) { w.push(...ok1.changes); draftBody = ok1.text; }
              const pay = fixPaymentTimingWording(draftBody); if (pay.changes.length) { w.push(...pay.changes); draftBody = pay.text; }
              const blk = fixBulkCheckWording(draftBody); if (blk.changes.length) { w.push(...blk.changes); draftBody = blk.text; }
              // 2026-10-02 ⑫の再生: 「確認しご連絡…！！確認出来次第ご連絡…！！」の2回目（人 1/13,260＝同じ重なり）・条件を「」で囲む（人 0）を直す
              const dc = dropDoubleConfirmContact(draftBody); if (dc.removed.length) { w.push(...dc.removed.map((x) => `二重の約束を外す: ${x}`)); draftBody = dc.text; }
              // 2026-11-05 作業員3（KB a5a2f6f8 ③・145c2664）: 同じ下書きの中の同じ約束の二度言いの2つ目を外す（地の文・条件と日時が同じ言い直しだけ・竹内さんの送信 60日 3,235通で当たり0・DRAFT_SELF_REPEAT_DROP）
              const srp = applySelfRepeatExit(draftBody); if (srp.changes.length) { w.push(...srp.changes); draftBody = srp.text; }
              const uq = unquoteConditions(draftBody); if (uq.removed.length) { w.push(...uq.removed.map((x) => `条件の「」を外す: ${x}`)); draftBody = uq.text; }
              // 2026-10-08 11巡目: 約束の文末の「ね」を取る（竹内さんの手打ち 0通・takeuchi-wording-r11.ts・TAKEUCHI_WORDING_R11=off）
              const tw = fixTakeuchiWording(draftBody); if (tw.changes.length) { w.push(...tw.changes); draftBody = tw.text; }
              // 2026-10-16 答えた後の見直し（決まり）: 送った物の話が済んだ後の「お手隙の際にご査収ください」→「気になる点等…お気軽にご連絡ください」（unsent-review-ack.ts・UNSENT_REVIEW_ACK=off）
              const ura = fixUnsentReviewAck(draftBody, recentMessages); if (ura.changed) { w.push(`送っていない番のご査収: ${ura.changed}`); draftBody = ura.text; }
              // 2026-10-23 計画7（文の設計図 on の時だけ）: 約束だけの番のご査収を外す（c0b845e8）・締めの「致します／いたします」をお客様の書き方に（5192922a）
              if (writingBlueprintEnabled()) {
                const kp = fixKasaOnPromiseOnly(draftBody, { sentThisTurn: replyAixPre?.timing === "now", messages: recentMessages }); if (kp.changed) { w.push(`約束だけの番のご査収を外す: ${kp.changed}`); draftBody = kp.text; }
                const mn = mirrorClosingNotation(draftBody, customerOnegaiForm({ customerText: message ?? "", messages: recentMessages })); if (mn.changed) { w.push(`書き方をお客様に合わせる ${mn.changed}`); draftBody = mn.text; }
              }
              // 2026-10-16 代理契約の約束は「交渉させて頂きます」（竹内さんの手打ちの約束の形・takeuchi-wording-r11.fixProxyNegotiate・TAKEUCHI_PROXY_NEGOTIATE=off）
              const pn = fixProxyNegotiate(draftBody); if (pn.changes.length) { w.push(...pn.changes); draftBody = pn.text; }
              // 2026-10-08 竹内さん: 「何時でも／いつでも」（当日・申込は何時でも・それ以外はいつでも）／手がかりの無い「〇〇さん達」は「さん」（takeuchi-reply-form-r13.ts）
              if (!isTemplateOptimize) {
                const it = normalizeItsudemo(draftBody, { customerText: message ?? "", scene: resolveReplyScene({ customerText: message ?? "" }).scene });
                if (it.changed) { w.push(`何時でも/いつでも ${it.changed}`); draftBody = it.text; }
                const st = fixSanTachi(draftBody, [...recentMessages.filter((m) => m.sender === "customer").map((m) => m.text ?? ""), message ?? "", customerConditions ?? ""]);
                if (st.changed) { w.push(`さん達→さん ${st.changed}`); draftBody = st.text; }
                // 2026-10-18 竹内さん 10/18: 家族と相談の番はサポートの姿勢の1文を必ず（無ければ締めに足す・FAMILY_CONSULT_SUPPORT=off）
                const fc = ensureFamilyConsultSupport(draftBody, { familyConsult: isThinkingMsg && hesitationKindOf(intentMessage)?.kind === "家族・同居人に相談", name: addressName?.name || customerName || null });
                if (fc.added) { w.push("家族と相談: サポートの姿勢の1文を足す"); draftBody = fc.text; }
              }
              if (!noEmoji) {
                // 2026-10-02 竹内「スタッフのを基に構成する」: 場面ごとのスタッフの割合（2通目＝直前10分以内にこちらが送った後の通も場面に）
                const em = applySituationalEmoji(draftBody, { seed: conversationId ?? null, firstContact: isFirstEverReplyFromMsgs === true, afterStaffSend: (() => { const last = recentMessages[recentMessages.length - 1]; return !!last && last.sender === "staff" && !!last.createdAt && Date.now() - Date.parse(last.createdAt) < 10 * 60_000; })() });
                if (em.removed) { w.push(`絵文字を外す（${em.reason}）`); draftBody = em.text; }
              }
              if (w.length) console.log(JSON.stringify({ tag: "generate-reply:wording-1002", conversationId, changes: w }));
              exitRec.record(0, "wording_1002", tailBefore, draftBody, w.map((x) => String(x).slice(0, 40)));
              // 2026-10-08 11巡目（r12 の調査⑩）: ブレインの今の番の質問（引きずりを外した物）を下書きが全部扱ったかの点検（ログだけ・本文は変えない）
              const brainQs = replySceneResolved?.questions ?? [];
              if (brainQs.length) {
                const missed = brainQs.filter((q) => questionTurnOverlap(q, draftBody) < 0.25);
                if (missed.length) console.log(JSON.stringify({ tag: "reply:brain-q-uncovered", conversationId, scene: replyScene, missed, total: brainQs.length }));
              }
            }
            // A-3（H-3/H-4）: 後処理（enforceCustomerName・絵文字重複除去・「」除去・マーカー除去）で本文が変わった後に
            //   決定論チェックを再実行し、決定論由来の指摘を最新本文の結果で差し替える（checked_text_hash 更新より前）
            if (!isTemplateOptimize && finalCheck && draftBody) {
              try {
                const DET_CODES_RE = /^(?:BANNED_WORD|THANK_OPENING|GRATITUDE_OPENING|CONDITION_OPENING|EXCLAMATION_OVERUSE|NG_PROPERTY_MENTION|INTRO_REPEAT|WE_DO_MISSING_DET|GENERIC_ONLY_REPLY|REPLY_SKELETON_MISSING|CONCERN_UNADDRESSED|EMPTY_CLOSER|PAIR_ELEMENT_MISSING|SPLIT_ACK_REPLY|FEELING_TEMPLATE|SYMPATHY_ECHO|NAME_|PROMISE_ECHO_MISSING|TIME_INVALID_HONIJITSU|EMOJI_RULE_DET|SYSTEM_MARKER_LEAK|QUOTE_UNBALANCED|NEGATIVE_APOLOGY|HASTY_PROMISE|ESTIMATE_NO_TRIGGER|STATE_REGRESSION|VIEWING_BEFORE_VACANCY|APPLY_WITHOUT_INTENT|POST_APPLY_VIEWING|TENSE_MISMATCH|FEEDBACK_PREMATURE|GOCHOUGO_|CONFIRM_|PHOTO_|JUSHU_|GUIDE_|SASETE_OVERUSE|APPLY_PUSH_NO_INTENT|UNSENT_CLAIM|SELF_HONORIFIC|ECHO_CONFIRM|LIST_STRUCTURE|DOUBLE_KEIGO|FABRICATED_POLICY_DET|FAREWELL_ON_MOVEOUT_INFO|DISCLOSURE_ASSERTION|VACANCY_ASSERTION|MOVEIN_DATE_ASSERTION|SCREENING_ASSURANCE|OPENING_GREETING_|OPENER_MISMATCH|PREEMPTIVE_HEDGE|FABRICATED_SEARCH_REPORT|CONDITION_RELAX_UNASKED|HEDGE_WITHOUT_SEARCH_DECL|SELF_HEDGE_ECHO|CLOSER_MISSING|COMMIT_AFTER_DELIVERABLE|NANISOTSU_MISPLACED|PASSIVE_CLOSER|RESULT_EXCUSE|CONDITION_ECHO_MISSING|SCHEDULE_ASSERT_UNCONFIRMED|FACT_DEFERRED_ANSWER|WIDEN_EXCUSE_REDUNDANT|REASSURANCE_NO_BASIS|URGENCY_NO_INTENT|CONSIDER_PUSH|HUMBLE_WAIT|DONE_PRESUPPOSED_WITHOUT_EVIDENCE|PROMISE_ECHO_MISMATCH|UNPROMPTED_PROPOSAL|CELL_AVOID_CONFLICT|ECHO_FROM_BRAIN_NOT_CUSTOMER|CLOSING_FORWARD_PUSH|TYPO_|COMPANY_FACT_)/;
                const postDetCtx = {
                  recentMessages, lastCustomerMessage: message, isAutoSend: enforceReplyModeGate,
                  isEarlyConversation: isFirstEverReplyFromMsgs, tpoLabel: tpoNoteForLLM ?? undefined,
                  phaseKey: phaseGuideKey, customerName: customerName || undefined,
                  allowNames: allowNamesForCheck.length ? allowNamesForCheck : undefined,
                  nameAliases: addressName.aliases,                                // 2026-09-11 竹内方針3
                  sentPropertiesCount: estimateVerdict.sentPropertiesCount,
                  estimateContext: estimateVerdict,
                  moveOutSubject,                                                  // G10
                  confirmationContext: confirmCtxFinal, activeTaskTypes, ownPropertyReturnedAll, // G26
                  aixVacancyDone: !!(aixDone?.vacancyCheck || aixDone?.mgmtCheck), materialFacts: contractMaterialFacts, staffFreeRentFacts: staffFreeRentFacts ?? undefined, // G6（validateAndClean と同値）・8巡目 資料のとおり・フリーレントはスタッフの送付だけ
                  greetingKind: greetingDecision.kind, expectedOpening: greetingDecision.openingLine, greetingDecision: toGreetingLite(greetingDecision), // G30/G31
                  substance, pairContext,                                          // 2026-09-09 REPLY_SKELETON（四者同名）
                  hedge, closerVerdict,                                            // 2026-09-09 この事例: ヘッジゲート・締めポリシー（四者同名）
                  turnContract,   // 2026-10-08 本質（turn-contract）: 本質に反する中身を足させる指摘は書き直さない
                  // 2026-10-13 ブレイン基準: ブレインが今の発言から読んだ質問（今の発言を見た時だけ）＝context_check の答えるべき項目の補い・取りこぼしの指摘を直す裏付け
                  customerQuestions: brainFreshForMessage ? (brainMeta?.customer_questions ?? null) : null,
                  brainStrategy: brainLocalFresh ? brainStrategy : null, parallelSearch: parallelSearchReplyOn, cellConflicts, // 2026-09-10 この事例: 会話スコープ方針・セル衝突
                  ledger: ledgerForCtx ?? undefined, isDeliverableReply: isAixPropertySendMode, ledgerStrict: ledgerActive, // 2026-09-09 行動台帳
                  ngProperties: brainFreshForMessage
                    ? dropAddedFromNg(ngForFinalCheck((brainMeta?.property_search_params?.ng_properties ?? []).filter((p) => p?.property_name).map((p) => `${p.property_name}${p.room_no ? ` ${p.room_no}` : ""}`), { customerText: message, quotedText: quotedContextNote, brainMeta: brainMeta as Parameters<typeof ngForFinalCheck>[1]["brainMeta"] }), viewAdd.names)
                    : undefined,
                };
                const postDet = runDeterministicChecks(draftBody, postDetCtx);
                // 2026-09-21 竹内「ファイナルチェックはハルシネーションがないようにする部分」:
                //   ⚠ ここは**絞り込みの後**に決定論チェックを回し直すので、文体の指摘が戻ってくる。
                //     YUMA の検証で NANISOTSU_MISPLACED（文体）が1件だけ画面に残っていたのがこれだった。
                //     差し替えるこの場所でも同じ絞り込みをかける（絞り込みは3か所: 1回目・再生成後・ここ）。
                const postScoped = splitFinalCheckIssues(postDet);
                if (postScoped.styleOnly.length > 0) {
                  console.log(JSON.stringify({
                    tag: "final-check:style-only", phase: "post-det", conversationId,
                    codes: postScoped.styleOnly.map((i) => `${i.code}:${i.severity}`),
                  }));
                }
                finalCheck.issues = [...finalCheck.issues.filter((i) => !DET_CODES_RE.test(i.code)), ...postScoped.shown];
                finalCheck.ok = !finalCheck.issues.some((i) => i.severity === "block");
              } catch (postErr) {
                console.warn("[generate-reply] 後処理後の決定論再検査に失敗（元の結果を維持）:", postErr);
              }
            }
            // 2026-09-11 統合設計（経路F・安全弁）: 後処理ゲートとセル必須要素の衝突で取り消した記録を finalCheck.issues に残す（warning・診断）
            if (!isTemplateOptimize && finalCheck && postprocessLog.length) {
              for (const p of postprocessLog) {
                finalCheck.issues.push({
                  pass: "meta", severity: "warning", code: "GATE_PAIR_CONFLICT",
                  message: `後処理のピックアップ再宣言ゲートが往復文脈の必須要素を削除し骨格系 block（${p.introduced.join("・")}）を作ったため、ゲートを取り消しました（生成${p.gen}回目）`,
                  evidence: p.reverted[0] ?? "",
                  suggestion: "対応不要（診断）。頻発する場合は resolvePickupGate の解除条件と aix_usage_logs の送付記録を確認する",
                });
              }
            }
            // f-8: センシティブ検知時の警告は下書き本文に入れず、最終チェックの「要修正」（block）に入れる（2026-09-12 竹内・Aoi 事例）。
            //   旧: 【⚠️センシティブ案件: …】を本文の冒頭に付けていた → テキストボックスに警告文が入り、消し忘れるとお客様に送られる。
            //   block なので、未編集の AI 下書きのまま送る時は送信確認が出る（手動確認必須は維持）
            // 2026-12-10 作業員F（統括役・read-to-use ⑧・H4_CELL_STRIP 既定 off）: 往復の型が方向の先頭に立った4型（CR_ANY・ANY_QUESTION・PS_QUESTION・ANY_FAREWELL）だけ、本質に無い確認の約束の1行を消す（30日 5/5・誤り0）
            if (!isTemplateOptimize && draftBody) { try { const hs = (await import("@/app/lib/h4-cell-strip")).h4CellStrip({ draft: draftBody, contract: turnContract, cellId: pairContext.ruleId ?? null, effectiveDir: effectiveReplyDirection, lastStaffTexts: lastTwoStaffForContract }); if (hs) draftBody = exitRec.record(1, "h4_cell_strip", draftBody, hs.text, hs.removedLines); } catch { /* 今まで通り */ } }
            finalDraftText = draftBody;
            // 2026-10-08 本質の確かめ（記録だけ・本文は変えない）: 本質に無い確認の約束（H4）・閉じる番の長さ（H5）・もう言った文（H1）／
            //   AIX の中身の言い切り（aix-content-gate・どのボタン×ピッカーの中身か）。止める（自動送信）のは auto-reply-policy の ⑥-2b
            if (!isTemplateOptimize && draftBody) {
              try {
                const tcAudit = turnContract ? auditDraftAgainstContract(draftBody, turnContract, lastTwoStaffForContract) : [];
                const groundForAix = [...recentMessages.slice(-30).map((m) => m.text ?? ""), message ?? ""].join("\n");
                const aixHits = classifyAixContent(draftBody, groundForAix).filter((h) => !h.grounded).map((h) => ({ kind: h.kind, key: h.catalogKey, s: h.sentence.slice(0, 20) }));
                if (tcAudit.length || aixHits.length) console.log(JSON.stringify({ tag: "turn-contract:audit", conversationId, source: turnContract?.source ?? null, misses: tcAudit, aixContent: aixHits }));
              } catch { /* 記録だけ */ }
            }
            if (draftBody && sensitiveGateNote && finalCheck) {
              const sensitiveKind = detectSensitiveCase(message) ?? "センシティブ";
              finalCheck.issues.unshift({
                pass: "meta", severity: "block", code: "SENSITIVE_CASE",
                message: `センシティブ案件（${sensitiveKind}検知）: この返信案は参考のみです。送信前に必ず手動で確認してください`,
                evidence: (message ?? "").slice(0, 40),
                suggestion: "お客様の意向（キャンセル・日程変更・クレーム・審査結果）に合っているかを確認し、必要なら編集してから送る",
              });
              finalCheck.ok = false;
            }
            // 2026-09-15 竹内（朱莉事例）「前に送ってる文と同じ内容を生成しない」: 下書きが直前にこちらが送った文字の発言（直近3件）とほぼ同じなら、
            //   自動の下書きは出さない（ai_draft=__SHOWN__＝表示する下書きなし・bg-async の保存と再生成も止まる）。
            //   手動（スタッフが AI文案を作成）は文を返すが block の指摘を付ける。判定は closed-ack.findNearDuplicateSent（正規化＋文字の2つ組・数字が全て同じ）。
            //   朱莉: こちら「朱莉さん気になる点出てきましたら何時でもお気軽にご連絡ください😌！！」→ お客様「ありがとうございます！」→ 下書きがほぼ同じ文だった
            let duplicateOfSentSuppressed = false;
            if (!isTemplateOptimize && finalDraftText.trim() && finalCheck) {
              const recentStaffTexts = recentMessages
                .filter((m) => m.sender === "staff" && !!m.text && !/^\s*\[(?:画像|動画|スタンプ|ファイル)\]\s*$/.test(m.text))
                .slice(-3).map((m) => m.text);
              const dupOfSent = findNearDuplicateSent(finalDraftText, recentStaffTexts);
              // 2026-10-02 実送信の線: お客様が新しい事を言った番（質問・URL・到着の連絡等）に前と同じ答えを返すのは正しい（人の文 15通中 9通）。
              //   止める（block・自動の下書きを出さない）のはお客様が了承・お礼だけの番（朱莉の形）だけ。新しい事を言った番は warning でスタッフに見せるだけ
              //   （AI が前の文をなぞって新しい問いに答えていない形もあるので、黙って通さない）。app/lib/final-check-overfire.ts duplicateOfSentApplies・scripts/audit-overfire-three.ts
              if (dupOfSent.dup && !duplicateOfSentApplies(message ?? "")) {
                console.log(JSON.stringify({ tag: "draft:duplicate-of-sent-warn", conversationId, score: dupOfSent.score }));
                finalCheck.issues.push({
                  pass: "meta", severity: "warning", code: "DUPLICATE_OF_SENT",
                  message: "直前にこちらが送った文とほぼ同じ内容です。お客様の今回の発言に合っているか確認してください（同じ問いへの同じ答えなら問題ありません）",
                  evidence: (dupOfSent.matched ?? "").slice(0, 60),
                  suggestion: "お客様が新しく聞いた事・伝えた事に答えているかを確認する",
                });
              }
              if (dupOfSent.dup && duplicateOfSentApplies(message ?? "")) {
                console.log(JSON.stringify({ tag: "draft:duplicate-of-sent", conversationId, score: dupOfSent.score, caller: generationCaller, auto: enforceReplyModeGate, matched: (dupOfSent.matched ?? "").slice(0, 60) }));
                finalCheck.issues.unshift({
                  pass: "meta", severity: "block", code: "DUPLICATE_OF_SENT",
                  message: "直前にこちらが送った文とほぼ同じ内容です。返信せずにお客様からの連絡を待つ場面です（送る場合は新しい内容に変えてください）",
                  evidence: (dupOfSent.matched ?? "").slice(0, 60),
                  suggestion: "送らずにお客様からの連絡を待つ（次の物件は AIX で送る）か、新しい内容に書き換える",
                });
                finalCheck.ok = false;
                if (enforceReplyModeGate) duplicateOfSentSuppressed = true;
              }
              // 2026-09-17 竹内（あや事例）「出来る限り全く同じ文を言わない（コピペと思われてしまう為）」:
              //   全文は違っても**締めの1文だけ**が既出と同じ場面（あや: 「ごゆっくりご検討頂けますと幸いです！！」を3回）を出す。
              //   送信は止めない（warning）＝材料で防ぎ切れなかった分をスタッフに見せて直してもらう
              //   見るのは締めの1文だけ（定型・箇条書き・相槌は対象外）＝送るたびに出る「お手隙の際にご査収ください」等で誤警告を出さない
              if (!dupOfSent.dup) {
                const repeated = findRepeatedClosing(finalDraftText, usedSentences);
                if (repeated) {
                  console.log(JSON.stringify({ tag: "draft:repeated-closing", conversationId, score: repeated.score, head: repeated.sentence.slice(0, 40) }));
                  finalCheck.issues.push({
                    pass: "meta", severity: "warning", code: "REPEATED_SENTENCE",
                    message: "締めの文がこの会話で既に送った文とほぼ同じです（コピペに見えるので言い方を変えてください）",
                    evidence: repeated.sentence.slice(0, 60),
                    suggestion: `「${repeated.matched.slice(0, 40)}」は既に送っています。同じ用件でも別の言い回しにする`,
                  });
                }
              }
            }
            // 送信時の再利用判定キー: スタッフのテキストエリアに入る最終形（trim後）のハッシュに更新する
            // （自動修正・センシティブ警告付与でチェック時テキストと変わるため必ず上書き）
            if (finalCheck) finalCheck.checked_text_hash = await sha1(finalDraftText.trim());
            // 2026-09-11 統合設計（経路G・T4）: check-reply が「同じテキスト×同じ顧客文」なら生成時の3パス結果を再利用する判定キー
            if (finalCheck) finalCheck.context_hash = await sha1((message ?? "").trim());
            // 2026-10-14 区切り1: 画面は連投の最後の1通を customerMessage に送る時がある（latestCustomerMessage）→ 最後の1通の hash も持つ（tpo-debug-fallback）
            if (finalCheck) { const units = (message ?? "").split(MSG_SEP).map((u) => u.trim()).filter(Boolean); if (units.length > 1) finalCheck.context_last_hash = await sha1(units[units.length - 1]); }
            // 2026-09-09 Fable5: tpo_debug をトレーラーと ai_draft_check の両方に載せる（page.tsx が save-reply-example へ転送し reply_context_snapshot に保存）
            //   TPO誤発動率・往復ペア・final-check 結果の定量化用。JSONB のため migrate-schema 更新不要
            const tpoDebug: Record<string, unknown> | null = finalCheck && !isTemplateOptimize ? {
              tpo_label: tpoNoteForLLM ?? null,
              // 2026-10-07 場面の整理（reply-scene.ts）: 場面と材料の取捨（下書きとスタッフの実送信の誤差を場面ごとに測るため）
              replyScene, replySceneEvidence: replySceneResolved?.evidence ?? null, sceneMaterials: sceneMaterialsOn ? "on" : "off",
              tier: tierResult.tier,
              // 2026-09-13 監査: 経路別にティア率を測るため（どの経路・なぜそのティアか・表示後の復元か）
              tierReason: tierResult.reason, caller: generationCaller, viaDirect: !!externalBrainGate,
              restoredAfterShown: brainGate?.restoredAfterShown ?? false, staleAgeMs: tierResult.staleAgeMs ?? null,
              phaseGuideKey, rawState: resolvedState.raw, stateKnown: resolvedState.known,
              rawAction, effectiveAction, isCachedMeta,
              isConditionPresented, isNegativeContext, isThinkingMsg, isTemporaryLeaveMsg, isGratitudeReplyTPO, isPostStrongRecommendation,
              conditionReason: conditionDetail.reason,
              isConditionChangeRequest,
              negativeKind: negativeDetail.kind,
              isViewingCancel,
              moveOutSubject,
              confirmCtx: { allowed: confirmCtxFinal.allowed, source: confirmCtxFinal.source, object: confirmCtxFinal.object },
              greeting: toGreetingLite(greetingDecision), // G32: kind/opener/audit（waitedMs・起点・customerKind）を保存（check-reply が復元・週次 SQL で冒頭差分を集計）
              // 2026-09-11 竹内方針3: 呼び名の決定根拠（JSONB のため migrate-schema 更新不要）
              address_name: { name: addressName.name, source: addressName.source, evidence: addressName.evidence.slice(0, 40), aliases: addressName.aliases.slice(0, 6) },
              // 往復文脈（Turn-Pair）＋実質判定（Substance）
              substance: { has: substance.has, kinds: substance.kinds, concerns: substance.concerns.map((c) => c.key), isAckOnly: substance.isAckOnly, residue: substance.residue.slice(0, 120), evidence: substance.evidence, isPureBoilerplate: substance.isPureBoilerplate, waitSignal: substance.waitSignal },
              turnPair: { staff: lastStaffTurn.kind, staffSource: lastStaffTurn.source, staffEvidence: lastStaffTurn.evidence.slice(0, 60), customer: pairContext.customer.kind, customerSecondary: pairContext.customer.secondary, customerObject: pairContext.customer.object, customerSource: pairContext.customer.source, ruleId: pairContext.ruleId, precedence: pairContext.rule?.precedence ?? null, cellGuard: pairContext.cellGuard,
                // 2026-09-11 統合設計: 締め verdict・質問の形（生成・検査・修正プロンプトと同じ値）
                closing: pairContext.closing, questionForm: pairContext.customer.questionForm ?? null },
              // 2026-09-11 統合設計（経路F）: 後処理の監査（ゲートの削除・置換・取り消し・aixDone の整合結果）。JSONB のため migrate-schema 更新不要
              postprocess: {
                validateIssues: lastValidateIssues.slice(0, 12),
                gateEdits: lastGateEdits.map((e) => ({ rule: e.rule, before: e.before.trim().slice(0, 60), after: e.after, reversible: e.reversible })),
                // 2026-10-14 区切り1: 出口ごとの変化（gen 1・2＝生成の後処理・0＝最終チェックの後の掛け直し・final_check_revision＝書き直し）
                exitEdits: exitRec.edits.length ? exitRec.edits : null,
                aixDone: aixDone ? { propertySend: aixDone.propertySend, vacancyCheck: aixDone.vacancyCheck, mgmtCheck: aixDone.mgmtCheck, pickupGateReason: aixDone.pickupGateReason ?? null } : null,
        // 2026-09-19 竹内（慶次事例）: 宣言行の条件語の根拠に登録条件も使う
        customerConditions,
                reverted: postprocessLog.length ? postprocessLog : null,
                // 2026-10-09: 生成の直後の文（[0]＝1回目・[1]＝最終チェックの作り直し）。出口・最終チェックで何が変わったかを最終の下書きと比べる
                rawGen: rawGenerations.length ? rawGenerations : null,
              },
              // 2026-09-10 Fable5 みく事例: セル×brain方針の衝突・会話スコープ方針・修正前の指摘コード
              cellConflicts,
              brainStrategy: brainStrategy ? { engagement_stance: brainStrategy.engagement_stance, repeated_concern: brainStrategy.repeated_concern, avoid_topics: brainStrategy.avoid_topics } : null,
              // 2026-09-10 Fable5 Sさん事例: 前向き反応の下位種別・資料送付の往復・顧客が指名した物件・方針の出所
              brainStrategySource,
              positive: pairContext.customer.positive,
              materials: pairContext.materials,
              namedProperty: pairContext.namedProperty,
              preRevisionCodes: finalCheck.pre_revision_issues ?? [],
              // 2026-12-10 作業員D: 書き直しの前後の指摘を code＋中身の頭で（scripts/audit-final-check-health.ts の新しい違反の数え・JSONB のキー追加のみ）
              preRevisionHeads: finalCheck.pre_revision_heads ?? null,
              finalCheckHeads: finalCheck.issues.map(issueHead),
              revisionReverted: finalCheck.revision_reverted ?? null,
              finalCheckGate: finalCheckGateLog, // 2026-10-02 最終チェックの要否（影の運用の記録・scripts/audit-final-check-gate.ts ⑦）
              unanchoredConditionEchoes: finalDraftText
                ? findUnanchoredConditionEchoes(
                    finalDraftText,
                    [message ?? "", ...recentMessages.filter((m) => m.sender === "customer").map((m) => m.text)].join("\n"),
                    `${customerConditions}\n${groundTruth.customerConditionsDb ?? ""}`,
                  )
                : [],
              // 2026-09-09 Fable5 みく事例: ヘッジゲート・締め・姿勢フラグ（save-reply-example が stance_sent_lite をマージし、下書き→送信の遷移行列 SQL に使う）
              hedge: { allowance: hedge.allowance, searched: hedge.searched, customerAsked: hedge.customerAsked.yes, customerSelfHedge: hedge.customerSelfHedge.yes, customerStatedRelax: hedge.customerStatedRelax.yes },
              closer: { kind: closerVerdict.closer, nanisotsu: closerVerdict.nanisotsu, reason: closerVerdict.reason },
              // 2026-09-09 Fable5 行動台帳（JSONB → page.tsx → save-reply-example → reply_context_snapshot に自動転送。週次 SQL で regex vs ledger 差分・再度誤用を集計）
              ledger: {
                summary: ledger.summary, mode: ACTION_LEDGER_MODE,
                facts: { propertiesSentCount: ledger.facts.propertiesSentCount, propertiesSentNames: ledger.facts.propertiesSentNames.slice(0, 6), estimateSent: ledger.facts.estimateSent, pickupPromisedUnfulfilled: ledger.facts.pickupPromisedUnfulfilled, pickupPromisedAt: ledger.facts.pickupPromisedAt, confirmationPromisedUnfulfilled: ledger.facts.confirmationPromisedUnfulfilled, propertiesSentSinceCustomerLatest: ledger.facts.propertiesSentSinceCustomerLatest, redoAllowed: ledger.facts.redoAllowed, lastStaffEntry: ledger.facts.lastStaffEntry ? { kind: ledger.facts.lastStaffEntry.kind, status: ledger.facts.lastStaffEntry.status, source: ledger.facts.lastStaffEntry.source } : null },
                entries: ledger.entries.slice(-6).map((e) => ({ kind: e.kind, status: e.status, at: e.at, source: e.source, confidence: e.confidence, react: e.customerReactionAfter ?? null })),
                regexSentCount,
              },
              stance_draft: finalDraftText ? computeStanceFlags(finalDraftText, pairContext, hedge, { customerName: customerName ?? "", customerText: message ?? "", isFirstContact: isFirstEverReplyFromMsgs }) : null,
              effectiveReplyDirection: (effectiveReplyDirection ?? "").slice(0, 300),
              brainReplyDirection: brainMeta?.reply_direction ?? null,
              // 2026-12-10 作業員F（竹内さん 12/10 18:00「全部ブレインを通すように」・統括役・記録だけ）: suggested_aix_meta が消えて last_brain_meta の方針で生成した番は、
              //   生成は last_brain_meta の方向を使っていた（上の effectiveReplyDirection）のに、控えの brainReplyDirection は null だった（30日の返信 310番のうち 13番）。
              //   使った方向とブレインの方向が控えに無い理由を残す（差の根本の層の読み scripts/root-cause-diff.ts が読む）
              brainStrategyDirection: brainStrategySource === "last_brain_meta" ? (brainStrategy?.reply_direction ?? null) : null,
              brainDirMissing: brainMeta?.reply_direction ? null
                : brainStrategySource === "last_brain_meta" ? "last_brain_meta_only"
                : brainStrategySource === "none" ? "no_brain"
                : isCachedMeta ? "cached_meta" : "meta_without_direction",
              brainClosingStrategy: (brainMeta?.closing_strategy ?? "").slice(0, 200) || null,
              brainCustomerQuestions: brainMeta?.customer_questions ?? [],
              lastStaffMsgHead: (lastStaffMsgForSearch ?? "").slice(0, 80),
              finalCheckCodes: finalCheck.issues.map((i) => `${i.code}:${i.severity}`),
              revisionOutcome: finalCheck.revision_exhausted ? "exhausted" : finalCheck.ok ? "ok" : "warn",
              draftHead: (finalDraftText ?? "").trim().slice(0, 200),
            } : null;
            if (finalCheck && tpoDebug) finalCheck.tpo_debug = tpoDebug;
            // 2026-11-29 作業員L（#884）: 試験の写しの時だけ、書き手の側の部品の印（最終チェックの要否）を試験の係へ（本文・保存する物は変えない）
            if (shadowNoWrite && examWriterMarksKey) putExamWriterMarks(examWriterMarksKey, writerMarksOf({ gate: finalCheckGateLog }));
            // 2026-10-09 事実の照らしの担当: 自動にしていない会話の下書きにも「根拠なし」の印（日付・時刻・号室・物件名が材料に無い言い切り）を残す（本文は変えない・DRAFT_FACT_GROUNDING=off）
            //   ＋本質の確かめ（H4・H5・H1）と AIX の中身の言い切りの型も同じ所に（見張りで数える）
            if (finalCheck?.tpo_debug && !isTemplateOptimize && (finalDraftText ?? "").trim()) {
              try {
                const groundForFacts = [...recentMessages.map((m) => m.text ?? ""), message ?? "", customerConditions ?? ""].join("\n");
                const tcMiss = turnContract ? auditDraftAgainstContract(finalDraftText, turnContract, lastTwoStaffForContract) : [];
                const aixC = classifyAixContent(finalDraftText, groundForFacts).filter((h) => !h.grounded).map((h) => h.catalogKey);
                // 2026-11-13 作業員9（統括役 S9・FC_BLUEPRINT_MARK 既定 off）: 最終チェックの4つ目の段＝設計図の行（作業員10 の rowsV2）に当たらない文の印（印だけ・本文は変えない）
                if (fcBlueprintMarkOn() && composeSentencePlan?.rowsV2?.length) {
                  const marks = markUnmatchedSentences(finalDraftText ?? "", composeSentencePlan.rowsV2, {
                    conditionTokens: conditionTokensForMark(customerConditions ?? ""),
                    propertyNames: [...ledger.facts.propertiesSentNames, ...(brainMeta?.current_property ? [String(brainMeta.current_property)] : [])],
                  });
                  logWatchMaterial(JSON.stringify(blueprintMarkLog(conversationId, marks, composeSentencePlan.rowsV2.length, blueprintEmbedLog(finalDraftText ?? "", composeSentencePlan.rowsV2))));
                  // 2026-11-13 作業員5（やり直しの輪・FC_BLUEPRINT_REDO=shadow・既定 off）: 印を統括に戻し、統括が一手（消す／条件を絞る／対象を直す）を決めて1回だけ書き直す。
                  //   shadow＝書き直した文と前後の印の数を見張りに残すだけ（下書きは変えない）。応答の後（after）に回し、返信を待たせない
                  const redoPlan = blueprintRedoMode() === "shadow" ? conductorRedoPlan(marks, { focus: ((brainMeta as Record<string, unknown> | null)?.conductor_focus ?? null) as { focus?: string | null } | null }) : null;
                  const redoCtx = fcCtxForBlueprintRedo, redoRows = composeSentencePlan.rowsV2, redoDraft = finalDraftText ?? "";
                  const redoMarkOpts = { conditionTokens: conditionTokensForMark(customerConditions ?? ""), propertyNames: [...ledger.facts.propertiesSentNames, ...(brainMeta?.current_property ? [String(brainMeta.current_property)] : [])] };
                  if (redoPlan && redoCtx) {
                    try {
                      after(async () => {
                        const revised = await runGroundedRevision(redoDraft, redoPlan.issues as CheckIssue[], redoCtx, 15000).catch(() => null);
                        const marksAfter = revised ? markUnmatchedSentences(revised, redoRows, redoMarkOpts) : null;
                        logWatchMaterial(JSON.stringify(blueprintRedoLog(conversationId, redoPlan, redoDraft, revised, marksAfter)));
                      });
                    } catch (e) { console.warn("[generate-reply] blueprint redo skipped:", e instanceof Error ? e.message : e); }
                  }
                }
                Object.assign(finalCheck.tpo_debug, {
                  turnContract: turnContract ? { source: turnContract.source, routes: turnContract.asks.map((a) => a.route), close: turnContract.closeOnly, misses: tcMiss } : null,
                  ...(composeRun ? { compose: composeDigestLine({ intent: composeRun.intent, blueprint: composeRun.blueprint, writerGotNote: !!composeRun.note, draft: finalDraftText }) } : {}),
                  ...(composeSentencePlan ? { compose_plan: composeSentencePlan.digest, ...(composeSentencePlan.composeRows ? { compose_rows: composeSentencePlan.composeRows } : {}) } : {}),
                  ...(composeSentencePlan?.brief ? (() => { try {
                    const b = composeSentencePlan.brief; const doubts = composeDraftDoubts(b, finalDraftText ?? "");
                    const cbSure = (brainMeta as Record<string, unknown> | null)?.conductor_brief as { sure?: { level?: string } } | undefined;
                    const sure = composeSure(b, { orderType: composeSentencePlan.briefOrderType, appealAsked: composeSentencePlan.briefAppeal, conductorSure: cbSure?.sure?.level ?? null, doubts });
                    const link = composeLinkReport(b, composeSentencePlan.note ?? "");
                    return { compose_brief: composeBriefDigest(b, { doubts, sure, link }) };
                  } catch { return {}; } })() : {}),
                  // 2026-11-15 作業員I（竹内さん「文生成する部分も…統括も強化とともにちゃんと強化されていくように」）: 統括の指示書の欄ごとに、渡した物を下書きが入れたか（COMPOSE_BRIEF_UPTAKE=shadow|note・既定 off・記録だけ）
                  ...(briefUptakeMode() !== "off" && (brainMeta as Record<string, unknown> | null)?.conductor_brief ? (() => { try {
                    const items = briefUptake((brainMeta as Record<string, unknown>).conductor_brief as never, finalDraftText ?? "");
                    const dg = briefUptakeDigest(items); const nt = briefUptakeMode() === "note" ? briefUptakeNote(items) : null;
                    return { ...(dg ? { brief_uptake: dg } : {}), ...(nt ? { brief_uptake_note: nt } : {}) };
                  } catch { return {}; } })() : {}),
                  ...(composeConductor ? (() => {
                    const misses = verifyDraft(finalDraftText ?? "", composeConductor.mf);
                    const sb = sendBackDecision(misses, { alreadySentBack: false });
                    return { compose_conductor: composeConductorDigest({ mf: composeConductor.mf, read: composeConductor.read, order: composeConductor.order, misses, action: sb.action === "send_back" ? "差し戻し候補（記録だけ）" : sb.action }) };
                  })() : {}),
                  ...(composeRewriteLog ? { compose_rewrite: composeRewriteLog.reasons.length ? `書き直し=${composeRewriteLog.used ? "使った" : "元のまま"}（${composeRewriteLog.reasons.join("・")}→${(composeRewriteLog.after ?? []).join("・") || "なし"}）` : "書き直し=不要" } : {}),
                  aixContent: aixC.slice(0, 6),
                });
              } catch { /* 印だけ */ }
              // 2026-11-03 作業員6 設計図の確かめの段の3つ（COMPOSE_CHECK_COVERAGE／GROUND／READER・どれも既定 off・BRAIN_COMPOSE_BLUEPRINT の下）。
              //   今は記録だけ（tpo_debug.compose_checks・根拠の無い文は compose_sendback＝統括に返す形 kind:"no_ground"）。書き直し1回と統括の読み直しは次の段
              if (composeRun) {
                try {
                  const { runComposeChecks } = await import("@/app/lib/compose-blueprint-server");
                  const cc = await runComposeChecks({
                    conversationId: conversationId ?? null, customerUnits: customerMsgUnits.length ? customerMsgUnits : [message ?? ""], draft: finalDraftText,
                    groundText: [...recentMessages.map((m) => m.text ?? ""), message ?? "", customerConditions ?? ""].join("\n"), blueprint: composeRun.blueprint,
                  });
                  if (cc.digest) noteWriterPartMarks({ composeChecks: true }); // 2026-12-12 作業員R1（#884・記録だけ）
                  if (cc.digest && finalCheck?.tpo_debug) {
                    Object.assign(finalCheck.tpo_debug, { compose_checks: { digest: cc.digest, coverageMisses: cc.coverageMisses, reader: cc.reader }, ...(cc.sendBack ? { compose_sendback: cc.sendBack } : {}) });
                    console.info("[compose-checks]", JSON.stringify({ conversationId, digest: cc.digest }));
                  }
                } catch (e) { console.warn(JSON.stringify({ tag: "compose-checks:failed", error: e instanceof Error ? e.message : String(e) })); }
              }
            }
            // 2026-10-06 ⑫ 竹内「名前間違えているの絶対にいれない」（あ・「森本様」）: 最後の網。呼びかけの名前が固定の呼び名でも
            //   会話・表示名・登録名に出てくる名前でもない時は固定の呼び名に直す（無ければ呼びかけごと外す）。最終チェックの block が影の運用でも必ず効く
            if (finalDraftText && !isTemplateOptimize) {
              const g = enforceCallName(finalDraftText, customerName, recentMessages.map((m) => m.text ?? ""), [lineDisplayName, ...addressName.aliases]);
              if (g.replaced.length) {
                console.log(JSON.stringify({ tag: "draft:call-name-fixed", conversationId, replaced: g.replaced, callName: customerName || null }));
                finalDraftText = g.text;
              }
            }
            // 2026-10-20 竹内さん（設計知見 P1 d3fe3a9f）: お客様の文と同じ（ほぼ同じ）下書きは出さない（出口の安全の線・draft-echo.ts）。
            //   出さない時は本文を空にする（保存もしない＝画面は作り直しを出す・自動返信にも乗らない）。戻す DRAFT_ECHO_GUARD=off
            if (finalDraftText && !isTemplateOptimize && draftEchoGuardEnabled(process.env.DRAFT_ECHO_GUARD)) {
              const echoSources = [message, ...customerMsgUnits, [...recentMessages].reverse().find((m) => m.sender === "customer")?.text ?? ""];
              if (isCustomerEcho(finalDraftText, echoSources)) {
                console.log(JSON.stringify({ tag: "draft:customer-echo-dropped", conversationId, caller: generationCaller, chars: finalDraftText.length, hintOverride: !!replyHint, brainFresh: !!brainFreshForMessage }));
                finalDraftText = "";
              }
            }
            // 2026-10-21 竹内さん（設計知見 a5838a0b ①自信の気づき・b01d793d）: 下書きの自信を数字と理由で持つ（決まった計算・LLM なし・本文は変えない）。
            //   最終チェックの結果に載せる＝トレーラー（画面の印）と ai_draft_check（自動返信の関所が低い番を止める・見張りの控え）に同じ値が渡る。
            //   既定 off（DRAFT_CONFIDENCE=on で動く）。重みと線は scripts/audit-draft-confidence.ts で決めた
            if (finalCheck && finalDraftText && !isTemplateOptimize && draftConfidenceEnabled()) {
              try {
                const fcTpo = (finalCheck.tpo_debug ?? {}) as Record<string, unknown>;
                const bm = brainMeta as (typeof brainMeta & { customer_intent?: string | null }) | null;
                const conf = scoreDraftConfidence({
                  draft: finalDraftText,
                  customerText: message ?? "",
                  groundText: [...recentMessages.map((m) => m.text ?? ""), customerConditions ?? ""].join("\n"),
                  convStatus: state ?? null,
                  finalCheck: {
                    ok: finalCheck.ok, issues: finalCheck.issues, revisionExhausted: finalCheck.revision_exhausted ?? null,
                    regenCount: finalCheck.regen_count ?? null, preIssues: finalCheck.pre_revision_issues ?? null,
                  },
                  brain: bm ? {
                    replyMode: bm.reply_mode ?? null, action: bm.action ?? null,
                    llmAction: bm.aix_llm ?? bm.llm_raw?.action ?? bm.action ?? null,
                    property: bm.current_property ?? null, llmProperty: bm.llm_raw?.cp ?? null,
                    questions: Array.isArray(bm.customer_questions) ? bm.customer_questions.length : null,
                    deepCheck: !!bm.deep_check,
                  } : null,
                  isFirstContact: isFirstEverReplyFromMsgs === true,
                  // 2026-10-22 じっくりの道（brain-fast-slow）で3回とも道が割れた番＝読み手の割れ（BRAIN_FAST_SLOW=on の時だけ値がある）
                  readerSplit: (bm as { fast_slow?: { split?: boolean } } | null)?.fast_slow?.split === true,
                  sceneKey: sceneKeyOf({ brainAction: bm?.action ?? null, brainReplyMode: bm?.reply_mode ?? null, tpoLabel: typeof fcTpo.tpo_label === "string" ? fcTpo.tpo_label : null, intent: bm?.customer_intent ?? null, convStatus: state ?? null }).key,
                });
                finalCheck.confidence = conf;
                console.log(JSON.stringify({ tag: "draft:confidence", conversationId, score: conf.score, band: conf.band, codes: conf.reasons.map((r) => r.code) }));
              } catch (e) {
                console.warn("[generate-reply] draft confidence failed:", conversationId, e instanceof Error ? e.message : String(e));
              }
            }
            // 2026-12-10 作業員D: 最終の点検の直し・その後の出口で消えた文を confidence.fc_removed に（記録だけ・exit-edits.withFcRemoved・止める EXIT_EDITS_LOG=off）
            if (finalCheck?.confidence) finalCheck.confidence = withFcRemoved(finalCheck.confidence, exitRec.edits) ?? finalCheck.confidence;
            // 2026-12-12 作業員C2（竹内さん 12/12 ③）: RULE_VIOLATION の当たった学習ルールを confidence.rule_cites に（列を足さない・記録だけ・FC_RULE_CITE_RECORD=off で止まる）
            if (finalCheck?.confidence && finalCheck.rule_cites?.length) finalCheck.confidence = { ...finalCheck.confidence, rule_cites: finalCheck.rule_cites } as typeof finalCheck.confidence;
            // 2026-11-13 作業員5（CONDUCTOR_STAFF_CHECK）: 統括が人に回した番の理由を画面の注記と影の関所に（下書きは変えない）
            if (staffCheckRec && finalCheck) finalCheck.staff_check = { reasons: staffCheckRec.reasons, note: staffCheckRec.note, gate: staffCheckRec.gate, ...(staffCheckRec.ref_detail ? { ref_detail: staffCheckRec.ref_detail } : {}) };
            if (finalDraftText) controller.enqueue(encoder.encode(finalDraftText));
            // 2026-11-26 作業員A（台帳 #787・記録だけ・REPLY_DIRECTION_RECORD=off で止める）: 下書きの締めの型と、判断の記録の駅から決まった計算で石の向きを付け、
            //   同じ会話の最新の判断の記録の digest に rdir・rst を足す（ブレインには書かせない＝q406 の前例・fail-open）
            if (persist && conversationId && finalDraftText && !isTemplateOptimize) {
              const draftForDir = finalDraftText;
              // 付け先の確かめ（統括役 11/26）: 下書きの元になった判断が見たお客様の通の時刻（analyzed_msg_ts）と同じ判断の記録の行にだけ付ける。分からない・合う行が無い時は付けない
              const decTsForDir = (brainDecisionSrc as { analyzed_msg_ts?: string | null } | null)?.analyzed_msg_ts ?? null;
              after(async () => {
                try {
                  const rd = await import("@/app/lib/reply-direction");
                  if (!rd.replyDirectionRecordOn()) return;
                  const win = rd.decisionTsWindow(decTsForDir);
                  if (!win) return;
                  const { data: lastDec } = await supabase.from("brain_decision_logs").select("id, digest, analyzed_msg_ts").eq("conversation_id", conversationId).gte("analyzed_msg_ts", win.lo).lte("analyzed_msg_ts", win.hi).order("created_at", { ascending: false }).limit(1).maybeSingle();
                  const dg = (lastDec?.digest ?? null) as Record<string, unknown> | null;
                  if (!lastDec?.id || !dg || dg.rdir) return;
                  const { rdir, rst } = rd.replyStoneOf(typeof dg.ar === "string" ? dg.ar : null, draftForDir);
                  await supabase.from("brain_decision_logs").update({ digest: { ...dg, rdir, rst } }).eq("id", lastDec.id);
                } catch (e) { console.warn("[generate-reply] reply-direction record failed:", conversationId, e instanceof Error ? e.message : e); }
              });
            }
            // FINAL_CHECK トレーラー（メタ行1行目は出力済みのためトレーラーが唯一の伝達手段。
            // クライアントは SUGGESTED_AIX と同様に内部タグとして除去・解析する。STOP_REASON は必ず最後）
            if (!isTemplateOptimize && finalCheck) {
              controller.enqueue(encoder.encode(`\n<<<FINAL_CHECK:${JSON.stringify(finalCheck)}>>>`));
            }
            // ─── Shadow: 分類器ログ（シャドーモード・画面変更なし）───
            // 純ルールベース分類器の結果を reply_mode_shadow_logs に追記するだけ（上書きなし・1行1メッセージ）。
            // 返信内容・SUGGESTED_AIX・レスポンスには一切影響しない（fire-and-forget）。
            // ※テンプレート最適化モードは会話への返信生成ではないためログを残さない（書き込みゲート）
            if (persist && conversationId && message && !isTemplateOptimize) {
              const _shadowClassify = (() => {
                try {
                  // history のスタッフ行プレフィックスは「スモラ:」（route内の履歴フォーマット準拠）
                  const recentStaffMsg = (history || "").split("\n").filter((l: string) => l.startsWith("スモラ:")).slice(-1)[0] || "";
                  const result = classifyReplyMode({
                    customerMessage: message,
                    conversationStatus: currentState || "",
                    recentStaffMessage: recentStaffMsg,
                    recentHistory: history || "",
                  });
                  return supabase
                    .from("reply_mode_shadow_logs")
                    .insert({
                      conversation_id: conversationId,
                      customer_message_preview: message.slice(0, 100),
                      predicted_mode: result.mode,
                      suggested_action: result.suggestedAction,
                      matched_rule: result.matchedRule,
                      confidence: result.confidence,
                      short_draft: result.shortDraft ?? null,
                      decided_at: new Date().toISOString(),
                    })
                    .then(() => {}, () => {}); // fire-and-forget（成功・失敗とも握りつぶす）
                } catch {
                  return Promise.resolve();
                }
              })();
              void _shadowClassify;
            }
            // テンプレート最適化モードはトレーラーを一切付けない（ボディ＝純粋な最適化テキスト）
            if (!isTemplateOptimize) {
              // AIX-META一元化: brain(suggested_aix_meta) が既に action を確定している。
              // 優先度1(抜け穴対策): AIX境界blockが修正不能だった場合のみ final-check 由来の
              // required 提案で override。hint は brain 無提案時のフォールバック。
              // ※ first_reply（初回対応）はAIX誘導不要（初回挨拶が主目的・旧 deriveSuggestedAix の例外を踏襲）
              // ※ AIX_ACTION_NOTES に無い action は語彙外（brain の新語彙等）→ hint フォールバックへ落とす
              // 2026-09-12 竹内方針A: トレーラーは resolveReplyAix（生成後）の出力そのもの。check_pattern・timing・bridge も載せる
              //   ※ 初回返信・下書きを作らない段階は resolveReplyAix が null を返す（旧 first_reply 例外と同じ）
              const suggestedAix = replyAixPost
                ? toSuggestedAixPayload(replyAixPost, { closing_strategy: brainMeta?.closing_strategy ?? null })
                : null;
              if (suggestedAix) {
                controller.enqueue(encoder.encode(`\n<<<SUGGESTED_AIX:${JSON.stringify(suggestedAix)}>>>`));
                // fire-and-forget — closing_strategyが生成されたらログに保存
                // 2026-09-27: テスト用の会話（YUMA）は締め戦略の答え合わせ（成約・失注で書き戻す）に入れない
                if (persist && suggestedAix.closing_strategy && conversationId && !isTestConversation(conversationId)) {
                  supabase.from("closing_strategy_logs").insert({
                    conversation_id: conversationId,
                    closing_strategy: suggestedAix.closing_strategy,
                    conversation_status: currentState ?? null,
                    source: suggestedAix.source ?? "derive",
                  }).then(() => {}, () => {});
                }
              }
            }
            // includeStopReason=true（generate-pending-drafts）の場合のみ stop_reason トレーラーを付加
            // → 呼び出し元が max_tokens 尻切れを検知して保存をスキップできるようにする
            // ⚠️ 必ず【最後】のトレーラーとして出力する（SUGGESTED_AIX より後）。
            //    以前 STOP_REASON→SUGGESTED_AIX の順で出力していたため、呼び出し元の末尾アンカー抽出が失敗し
            //    タグ入りドラフトが ai_draft に保存されるバグが発生した（2026-07 修正済み）
            // 2026-11-30 作業員A（#152・統括役の決め）: 約束の統一の読みを使った所の数（器の中・数がある時だけ1行のログ・本文とトレーラーは変えない）
            try { const { writerMarksNow } = await import("@/app/lib/writer-mark-server"); const wm = writerMarksNow(); if (wm) console.log(JSON.stringify({ tag: "writer:marks", conversationId, marks: wm })); } catch { /* 印だけ */ } // 2026-12-01: 書き手の印の全部（約束の読みは promise_read_unified）
            if (includeStopReason && !isTemplateOptimize) {
              controller.enqueue(encoder.encode(`\n<<<STOP_REASON:${String(genStopReason ?? "unknown")}>>>`));
            }
            // ✅ 成功時: ai_draft 保存 + draft_pending_at クリア（次のCronでスキップさせる）+ draft_attempted_at クリア（orphanedクエリで拾われないように）
            // ※ draft_updated_at カラムは conversations に存在しないため未使用（追加時はここで更新すること）
            // ※テンプレート最適化モードは conversationId を読み取り専用（summaryJson・引用コンテキスト等）にのみ使用し、
            //   会話の ai_draft を絶対に上書きしない（書き込みゲート）
            if (persist && conversationId && !isTemplateOptimize) {
              // M-3: max_tokens で切れた場合は ai_draft に保存しない（尻切れ文をスタッフがそのまま送信する事故を防止）
              // pending 解除のみ行う（attempted_at は残す＝10分間リトライしない）
              const isTruncated = String(genStopReason ?? "") === "max_tokens";
              if (isTruncated) console.warn("[generate-reply] max_tokens stop: ai_draft保存スキップ", conversationId);
              // ─── 優先度1(抜け穴対策): AIX境界blockが修正不能 → ai_draft をnullクリアしてAIX切替 ───
              // 壊れたドラフト（AIX境界を越えた内容）をスタッフの送信テキストボックスに置かない。
              // 代わりに conversation_direction.suggested_aix_button を強制セットしてAIX側で対応させる。
              // draft_attempted_at は残す＝10分間は同じ境界違反ドラフトを再生成しない。
              // 2026-09-13 監査 抜け2: 生成中にお客様の新しい発言が届いていたら、この（前の発言向けの）下書きは保存しない。
              //   生成中の印だけ外し、webhook が立てた draft_pending_at を残す → cron がブレイン→新しい発言まで含めた下書きを作り直す
              const supersededBy = await newerCustomerMessageAfter(conversationId, lastCustomerMsgAt);
              if (supersededBy) {
                console.log(JSON.stringify({ tag: "draft:superseded", conversationId, answeredAt: lastCustomerMsgAt, newerAt: supersededBy, caller: generationCaller }));
                const { error: supErr } = await supabase.from("conversations").update(SUPERSEDED_DRAFT_UPDATE).eq("id", conversationId);
                if (supErr) console.error("[generate-reply] superseded update error:", conversationId, supErr.message);
              // 2026-10-09 調査の担当: ブレインが返信を選んだ番（AIX なし・本質がブレインの判断）は [AIX誘導中] で本文を消さず、block の指摘つきの下書きとして残す（自動送信は block で止まる）。戻す TURN_CONTRACT_KEEP_DRAFT=off
              } else if (aixBoundaryRequired && !(turnContract?.source === "brain" && !replyAixPost && (process.env.TURN_CONTRACT_KEEP_DRAFT ?? "").toLowerCase() !== "off")) {
                console.warn(
                  "[generate-reply] AIX境界block解消不能 → ai_draftクリア+AIX切替:",
                  conversationId, aixBoundaryRequired.code, "→", aixBoundaryRequired.action
                );
                // 2026-09-12 竹内方針A: どこからも読まれていなかった conversation_direction.suggested_aix_button への書き込みをやめ、
                //   ai_draft="[AIX誘導中]"（P5.1 の誘導が出る）＋ ai_draft_check.suggested_aix（画面のAIXボタン）を保存する。
                //   bg-async は ai_draft IS NULL の時だけ保存するので、このセンチネルを上書きしない
                const { error: gateErr } = await supabase
                  .from("conversations")
                  .update({
                    ai_draft: "[AIX誘導中]",
                    draft_pending_at: null,
                    ai_draft_check: {
                      ...(finalCheck ?? {}),
                      tpo_debug: finalCheck?.tpo_debug ?? null,
                      suggested_aix: replyAixPost ? toSuggestedAixPayload(replyAixPost) : null,
                    },
                  })
                  .eq("id", conversationId);
                if (gateErr) console.error("[generate-reply] AIX切替 ai_draft保存失敗:", conversationId, gateErr.message);
              } else if (duplicateOfSentSuppressed) {
                // 直前に送った文とほぼ同じ下書き（朱莉事例）: 表示する下書きなし（__SHOWN__）。bg-async の保存（ai_draft IS NULL の時だけ）と
                //   開いた時の再生成（bg-async の claim は ai_draft が空か [AIX誘導中] の時だけ）も止まる。お客様の次の発言で webhook が空に戻す
                noteWatchSuppressedDraft(conversationId, finalDraftText, "duplicate_of_sent");   // 2026-10-08 8巡目: 出さなかった下書きも見張りに
                const { error: dupErr } = await supabase
                  .from("conversations")
                  .update({ ai_draft: "__SHOWN__", draft_pending_at: null, ai_draft_check: { ...(finalCheck ?? {}), tpo_debug: finalCheck?.tpo_debug ?? null } })
                  .eq("id", conversationId);
                if (dupErr) console.error("[generate-reply] duplicate-of-sent save error:", conversationId, dupErr.message);
              } else {
              // 2026-09-18 竹内「社内への確認みたいな文は絶対に送らない・テキストボックスにも入らないように」:
              //   お客様への返信になっていない文（この会話について述べる・生成の断り書き・上司に報告してください等）は
              //   **保存しない**。入口で止めれば、入力欄にも自動返信にも二度と出ない（根本の所）
              const notAReply = isNotACustomerReply(finalDraftText);
              if (notAReply) {
                console.log(JSON.stringify({ tag: "draft:not-a-customer-reply", conversationId, head: finalDraftText.trim().slice(0, 80) }));
                noteWatchSuppressedDraft(conversationId, finalDraftText, "not_a_customer_reply");   // 2026-10-08 8巡目: 出さなかった下書きも見張りに
              }
              const { error: saveErr } = await supabase
                .from("conversations")
                .update(
                  !isTruncated && !notAReply && finalDraftText.trim()
                    ? { ai_draft: finalDraftText.trim(), draft_pending_at: null, draft_attempted_at: null }
                    : { draft_pending_at: null } // 空生成・尻切れ・返信でない文でも pending は解除（永続pending防止）。attempted_at は残す＝10分間リトライしない
                )
                .eq("id", conversationId);
              if (saveErr) console.error("[generate-reply] ai_draft save error:", conversationId, saveErr.message);
              // 2026-10-20 すれ違い（P1 54ec8c71）: 判定と保存の間に届いたお客様の発言を保存の後にもう一度見る（draft-supersede）
              else if (!isTruncated && !notAReply && finalDraftText.trim()) {
                noteWatchGeneratedDraft(conversationId, finalDraftText.trim(), generationCaller);   // 2026-10-28 見張りの物差しの穴（LINE_WATCH_GEN_NOTE=on の時だけ）
                await revertDraftIfSupersededAfterSave(conversationId, lastCustomerMsgAt, finalDraftText.trim(), generationCaller);
              }
              } // ← aixBoundaryRequired else 終端
              // ai_draft_check は別UPDATEで保存（fail-open: カラム未追加環境でも ai_draft 保存を巻き込まない。
              // 監査ログ兼、事前生成ドラフト選択時のクライアント側ハッシュ照合用。
              // AIX切替時（aixBoundaryRequired）は ai_draft が無いためハッシュ照合対象も無く保存しない）
              if (finalCheck && !isTruncated && !aixBoundaryRequired && !supersededBy && finalDraftText.trim()) {
                // 2026-10-09 事実の照らし（draft-fact-grounding-server）: 材料に無い日付・時刻・号室・物件名の言い切りと、送るべき AIX を ai_draft_check.fact_grounding に（本文は変えない・JSONB・DRAFT_FACT_GROUNDING=off で止める）
                void (async () => {
                  const factGrounding = (process.env.DRAFT_FACT_GROUNDING ?? "").toLowerCase() === "off" ? null : await draftFactGroundingCheck(conversationId, finalDraftText);
                  return supabase
                  .from("conversations")
                  // tpo_debug: TPO誤発動率の定量化用（2026-09-08）。JSONBのため migrate-schema 更新不要
                  // 2026-09-09 Fable5: 中身はトレーラー送出前に組み立てた tpoDebug（substance / turnPair / finalCheckCodes / draftHead 等）と同一
                  // 2026-09-12 竹内方針A: suggested_aix（resolveReplyAix の出力）を同梱 → 自動経路・手動経路とも画面で同じ AIX ボタンを出す（JSONB・migrate-schema 更新不要）
                  // 2026-11-21 作業員G（台帳 #373・本番エラー c40e1625 の残り）: ai_draft_check にも JSON で壊れる文字（絵文字の片割れ・\u0000・NaN）の守り。
                  //   11/19〜11/20 に「ai_draft_check save error: … Empty or invalid json」が4回（generate-reply 3・generate-pending-drafts 1）。
                  //   save-reply-example（L・b09e1748b）・判断（92b401036）と同じ sanitizeJsonForDb。直した欄はログに出す。止める DB_JSON_SANITIZE_DRAFT_CHECK=off
                  .update({ ai_draft_check: (() => {
                    const raw = { ...finalCheck, tpo_debug: finalCheck.tpo_debug ?? null, suggested_aix: replyAixPost ? toSuggestedAixPayload(replyAixPost) : null, fact_grounding: factGrounding, ...(viewingCloseMark ? { viewing_close: viewingCloseMark } : {}) };
                    if ((process.env.DB_JSON_SANITIZE_DRAFT_CHECK ?? "").trim().toLowerCase() === "off") return raw;
                    const safe = sanitizeJsonForDb(raw);
                    if (safe.fixed) console.warn(JSON.stringify({ tag: "db-json-sanitize", where: "ai_draft_check", conversationId, paths: safe.fix.paths.slice(0, 5) }));
                    return safe.value;
                  })() })
                  .eq("id", conversationId)
                  .then(({ error: chkErr }) => {
                    if (chkErr) console.warn("[generate-reply] ai_draft_check save error:", conversationId, chkErr.message);
                  });
                })().catch((e) => console.warn("[generate-reply] ai_draft_check save error:", conversationId, e instanceof Error ? e.message : String(e)));
              }
            }
          } catch (streamErr) {
            console.error("generate-reply stream error:", streamErr);
            // フォールバックテキストを返す（無言クローズだとフロントが空ドラフト表示になるため）
            try {
              // 2026-09-11 データ衛生: 文言の出所は example-hygiene の定数1か所（送信停止・保存停止・学習除外が同じ定数で判定する）
              controller.enqueue(encoder.encode(GENERATION_FAILURE_TEXT));
            } catch { /* controller already closed */ }
            // ストリームを先に閉じてクライアントの generating=true を即解放する
            // Supabaseのクリーンアップは fire-and-forget でバックグラウンド実行
            try { controller.close(); } catch { /* already closed */ }
            if (persist && conversationId && !isTemplateOptimize) {
              void supabase
                .from("conversations")
                .update({ draft_pending_at: null })
                .eq("id", conversationId)
                .then(({ error: clearErr }) => {
                  if (clearErr) console.error("[generate-reply] draft_pending_at clear error:", conversationId, clearErr.message);
                });
            }
            return;
          }
          controller.close();
        },
      }),
      { headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "返信生成エラー";
    console.error("generate-reply error:", msg);
    // ❌ 失敗時: draft_pending_at をクリアして永続pendingを防止（毎分Cronの無限再試行対策）
    // ※ draft_attempted_at は意図的に触らない（残す＝10分間はorphanedクエリでリトライされない）
    // ※ draft_error_at カラムは conversations に存在しないためエラー時刻は記録しない（追加時はここで記録すること）
    if (persist && conversationId && !isTemplateOptimize) {
      try {
        await supabase.from("conversations").update({ draft_pending_at: null }).eq("id", conversationId);
      } catch (clearErr) {
        console.error("[generate-reply] draft_pending_at clear error:", conversationId, clearErr);
      }
    }
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
