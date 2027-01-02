import { screeningAdminSupabaseKey } from "@/app/lib/supabase-server-key";
import { condPickupRules, firstCondPickupOn, firstCondMaterialLine } from "@/app/lib/cond-pickup-promise";
import { manYen } from "./man-yen";
import Anthropic from "@anthropic-ai/sdk";
import { after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { supabase } from "@/app/lib/supabase-server";
import { sanitizeJsonForDb } from "@/app/lib/db-json-sanitize";
import { maskPII, maskHonorificNames, maskPIIForAlt } from "@/app/lib/pii-mask";
import { resolveScopeForBundle, normalizeBrainScope, petCondPart, petSearchValue, condNgFloorParts, searchCondExtraLines, searchCondExtraMark, condOriginalSuffix } from "@/app/lib/condition-change-scope";
// 2026-12-09 作業員E ④（竹内さんの決定 12/09 f77f229c・BRAIN_COND_SCOPE_FIRST 既定 off）: 条件の言い直しの範囲はブレインが決める・文の語は材料の1行
import { prefMapMoveInCallLine, prefMapAreaUnreadCallLine } from "@/app/lib/pref-map-move-in-brain"; // 2026-12-09 作業員E ⑧⑨（PREF_MAP_MOVE_IN・PREF_MAP_AREA_UNREAD 既定 off）
import { condScopeBrainFirstOn, condScopeMaterialLine, condScopeCallField, condScopeItemsOf, condScopeDisagreeEvidence, type CondScopeItem } from "@/app/lib/cond-scope-brain";
import { brainCacheOrderOn, withSceneBlock } from "@/app/lib/brain-cache-order";
import { buildSentProps, buildSentPropsText, sentImageFactsOn, sentImagePropsSelect, sentPropsFullOn, sentPropsFullMode, SENT_PROPS_FULL_LIMIT, SENT_PROPS_DETAIL_N, sentSheetVacancyOn, attachSheetVacancy, attachBundles, attachEstimates, estimatesFromRecords } from "@/app/lib/sent-props-text";
import { refResolveOn, refResolveModeOf, resolveRefs, refResolveLine, refResolveDigest, refHandoffReasons, portalIdOf, type RefResolve, type RefBrought, type RefHandoffReason } from "@/app/lib/ref-resolve";
// 2026-09-23 竹内: Jev（TypeSafe AI）をブレインの判定部品に。まずは影の運用（jev_shadow_logs に並べて記録するだけ）
import { isJevEnabled } from "@/app/lib/jev-client";
import { evaluateAixWithJev, evaluatePickerWithJev, hasPickerQuestion, recordJevShadow, toPickerShadowRow, toShadowRow } from "@/app/lib/aix-jev";
import { buildAixJevMaterials } from "@/app/lib/aix-jev-materials";
import { waitUntil } from "@vercel/functions";
import { dPlanOn, parseNeedMaterials, recalledBlock, coreOverTwoStage, pickedCompressedButton } from "@/app/lib/brain-dplan";
import { messagePlanOn, BRAIN_MESSAGE_PLAN_RULES, BRAIN_MESSAGE_PLAN_FIELD, normalizeMessagePlan, alignPlanWithPriorities } from "@/app/lib/message-plan";
import { needReportOn, needReportMode, BRAIN_NEED_RULES_AFTER, planAheadOn, materialProvenanceOn, BRAIN_NEED_RULES, BRAIN_NEED_FIELD, BRAIN_PLAN_AHEAD_RULES, BRAIN_PLAN_AHEAD_FIELD, MATERIAL_PROVENANCE_RULE, normalizeNeed, normalizePlanAhead, prevPlanAheadLine, detectMaterialConflicts, type PlanAhead, type MaterialConflicts, threeLayerOn, mainPointOn, threeLayerMode, mainPointMode, BRAIN_THREE_LAYER_RULES_AFTER, BRAIN_MAIN_POINT_RULES_AFTER, BRAIN_THREE_LAYER_RULES, BRAIN_THREE_LAYER_FIELD, BRAIN_MAIN_POINT_RULES, BRAIN_MAIN_POINT_FIELD, normalizeThreeLayer, normalizeMainPoint } from "@/app/lib/brain-need";
import { flowSignalsOn, detectFlowSignals, flowSignalsLine, type FlowSignals } from "@/app/lib/flow-signals";
import { conductorHandoffOn, candidateRoles, rolesDigest } from "@/app/lib/conductor-handoff";
import { conductorMetaMode, buildConductorMeta, withMaterials, withSearchPlan, carryQueryLine, materialFor } from "@/app/lib/conductor-meta";
import { conductorIntakeMode } from "@/app/lib/conductor-intake";
import { factLedgerMode, buildFactLedger, factLedgerBlock, ledgerFactsFrom, factLedgerThreeOn, factsThree, turnFactMarks, turnFactMarksLine, type FactThreeInput } from "@/app/lib/customer-fact-ledger";
import { closedThanksNoReplyOn, layoutAskTemporaryOn, farOtherFirstOn, ackPositiveApplyOn, closedThanksLine, layoutAskLine, farOtherFirstLine, ackPositiveApplyLine, guarantorWordingOn, guarantorWordingLine } from "@/app/lib/decisions-1103";
import { recheckMaterialLine, recheckMode, recheckLimit, pickRecheck, recheckSig, recheckDigest, type BrainRecheck } from "@/app/lib/brain-recheck";
import { priorityStepOn, priorityRetrievalOn, BRAIN_PRIORITY_RULES, BRAIN_PRIORITIES_FIELD, normalizePriorities, ensureAsksCovered, reconcilePrioritiesWithAix, priorityRecord, renderPulledBlock, type PriorityStepRecord } from "@/app/lib/brain-priority";
import { logWatchMaterial, noteWatchMaterials } from "@/app/lib/line-watch-materials-server";
import { noteTimeMapTurn } from "@/app/lib/time-map-record-server"; // 2026-12-09 作業員C（#808・TIME_MAP_RECORD）
import { brainMaterialSelfReportOn, MATERIAL_SELF_REPORT_INSTRUCTION, normalizeMaterialMissing } from "@/app/lib/brain-material-self-report";
import { withRelativeDatesRule, relativeDatesBrainNoteFor } from "@/app/lib/relative-dates"; // 2026-10-23 日付の距離（BRAIN_RELATIVE_DATES・既定 off）
import { isTimeoutError } from "@/app/lib/line-watch-materials";
import { generateEmbedding } from "@/app/lib/knowledge-utils";
import { brainRagStateFilterOn, filterKnowledgeByState, knowledgeFetchCountOf, brainRagExamplesOn, pickRagExamples, markRagExamplesInto } from "@/app/lib/brain-rag-state-filter";
// 2026-10-13 要約はブレインの戦略の層だけが書く（送信の後の customer-summary をやめた）。要約側の成約パターンの RAG も戦略へ
import { saveBrainSummary } from "@/app/lib/brain-only-summary-save";
import { fetchWinningPatterns } from "@/app/lib/summary-winning-patterns";
import { strategySummaryPatternsEnabled, formatSummaryPatternsForStrategy } from "@/app/lib/brain-only-summary";
import { sanitizeAfterAixTemplate } from "@/app/lib/post-aix-template-rec";
import { currentPropertyExists, refineCurrentProperty, currentPropertiesOf } from "@/app/lib/current-property-gate";
// 2026-10-13 竹内さん（ブレインの使い残し 4）: 決定論の上書きを「ブレインへの材料＋食い違いのログ」に下げる（家族ごとに戻す環境変数）
import { ackFormBrainEnabled, ackFormFacts, ackFormMaterialLine, ackPickupAixPathGiven, ackFormCountWithAixOn } from "@/app/lib/repeat-brain-align";
import { markCoreWins, applyOverride, customerWillSendOverrides, markDemotedFamilies, addDemoted, compactDemoted, overrideDemoted, pickupReadyMaterialLine, brainContractSaysDirectPropertyAix, brainContractPromisesPickup, brainContractRejectsPromise, twoStageSourceDemotable, rawContractRouteDigest, closedAckMaterialLine, viewingDayAckMaterialLine, pickupPromiseOpen, directPropertyNeedsPromise, staffPromiseMaterialLine, samePromiseFamily, isPromiseNudge, type DemotedOverride } from "@/app/lib/override-demote";
import { switchActedMarks } from "@/app/lib/switch-acted-marks"; // 2027-01-02 作業員W2（#2253 Q4・印なしだけが欠けの部品の印・記録だけ）
import {
  AIX_STAFF_NOTES,
  AIX_BUTTON_LABELS,
  AIX_LINE_LABELS,
  buildAixStaffNote,
  buildAixLineNote,
  normalizeAixActionKey,
} from "@/app/lib/aix-taxonomy";
import { BRAIN_SKIP_STATUSES } from "@/app/lib/conversation-status";
import { LLM_ACTION_HEADER, LLM_CONVERSATION_HEADER, LLM_POST_APPLY_HEADER, LLM_CUTOFF_HEADER, shortHash, ensureLlmFetchChainInDev } from "@/app/lib/llm-usage-recorder";
// 2026-10-02 竹内「1日に何度も連絡きたらキャッシュあたためて効かせれるように…切り替わるスイッチ…判断するようにブレインが」（cache-warm-switch.ts）
import { cacheWarmMode, convBlockCacheControl, convBlockMarkEnabled, compactCacheWarm, buildConvBlocks, type CacheWarmDecision } from "@/app/lib/cache-warm-switch";
import { loadCacheWarmDecision, saveConvWarmPrefix } from "@/app/lib/cache-warm-switch-server";
// 2026-09-24 竹内「22時〜9時のお客さんは分析せずに9時から」: 夜の見送りの判定（純関数）と起点の名札
import { decideNightDeferNow, type BrainOrigin } from "@/app/lib/brain-night-defer";
export type { BrainOrigin };
import { isPostApplyStatus, willRouteAlt, brainDsPartsOn } from "@/app/lib/llm-alt-provider";
import { areaPlanForBrain } from "@/app/lib/area-plan-line"; // 2026-12-08 作業員D（エリアの1行・AREA_PLAN_LINE）
import { loadDeepseekCutoff, cutoffMarkOf, formatCutoffMark, loadPostApplyFacts, parallelSecondActive, applicationLineDocsOnlyOn, resolvePostApply } from "@/app/lib/post-apply";
import { buildSendReplyTimingNote } from "@/app/lib/send-reply-timing";
import { buildAixSceneNote } from "@/app/lib/aix-scene-stats";
import { buildCompanyFactsNote, brandCostOverrideNote, matchCompanyFacts, customerTextsForCompanyFacts } from "@/app/lib/company-facts";
import { isApplicationPayload, APPLICATION_FORM_PLACEHOLDER, APPLICATION_FORMAT_SENT_PLACEHOLDER } from "@/app/lib/pii-pseudonym";
import { loadKnownCustomerNames, loadKnownCallNames, loadPartyAliases, loadAltNameMask } from "@/app/lib/pii-known-names";
// 2026-09-08 Fable5: 見積トリガーは共有 RE（CUSTOMER_ESTIMATE_INTENT_RE = 見積依頼 ∪ 費用質問）に統一。FORM_LABEL_RE で項目ラベルを剥がしてから照合する
import { isConditionFormMessage, FORM_LABEL_RE, CUSTOMER_ESTIMATE_INTENT_RE } from "@/app/lib/line-reply-prompts";
import { resolveStaffPromiseAix, linkPromiseNewArrivalRecEnabled, newArrivalPickByBrain, NEW_ARRIVAL_PROMISE_MATERIAL_LINE } from "@/app/lib/aix-task-link";
import { vacateMoveInEstimateEnabled } from "@/app/lib/vacate-move-in-estimate";
import { brainCheckPatternEnabled, brainCheckPatternSchemaField, resolveCheckKindWithBrain, docFactAixOn } from "@/app/lib/brain-check-pattern";
import { reactionOnlyAfterMgmtPending } from "@/app/lib/staff-only-aix-1020";
import { routeFix1020, broughtTypedText, contractAixWhenTopEmpty, contractPromiseIsCheck, viewingCheckAlsoVacancy, concernRepickupTarget, concernRepickupAnswer, lastStaffReportedResult, checkAfterResultTurnOk } from "@/app/lib/brain-route-fix-1020";
import { viewingCheckFirst, VIEWING_CHECK_PROMISE_RE, viewingRoomVacating, threadRoomCheckForTurn, otherRoomSentAfterMoveOut, vacancyDateFromMaterial, vacatingViewingAnswer, type ThreadRoomCheck } from "@/app/lib/viewing-check-first";
import { propertyThreadEnabled } from "@/app/lib/property-thread";
import { isAckOnlyTurn, isAckOnlyForTwoStage } from "@/app/lib/ack-topic-scope";
import { brainSceneMaterialsEnabled, sceneActionRules, keepBrainMaterial } from "@/app/lib/brain-scene";
import { decidedRuleRows, decidedPrinciples, decidedStaticSystem } from "@/app/lib/aix-catalog-decided"; // 2026-12-28 作業員W1（#1943・統括役 12/28「試験は (イ) で」）: AIX_CATALOG_DECIDED が on の時だけ約束へ寄せる古い行を今の決めに読み替える（呼ぶだけ・off は同じ物を返す）
// 10巡目（10/08 竹内「AIXのボタンの種類・ピッカーの種類を分かっていたら簡単に完全にすることできる」）: AIX の全ボタン×主のピッカーの一覧と判断の順番を場面で絞って渡す（BRAIN_AIX_CATALOG=off で外す）
import { isSceneUncertain } from "@/app/lib/aix-catalog"; import { catalogBlockWithPickerMap } from "@/app/lib/aix-picker-map-brain"; // 2026-12-11 作業員G: 一覧＋子のピッカーの1行（BRAIN_AIX_PICKER_MAP・既定 off は catalogBlockForBrain と同じ）
import { resolveReplyScene, type ReplyScene } from "@/app/lib/reply-scene";
import { checkOrderMode } from "@/app/lib/check-order";
import { conductorBriefMode } from "@/app/lib/conductor-brief";
import { conductorMaterialIndexOn, buildMaterialIndex } from "@/app/lib/conductor-material-index";
import { judgeExamplesEnabled, pickJudgeExamples, judgeExamplesBrainText } from "@/app/lib/brain-judge-examples";
import { otherCandidatesReadOn, readOtherCandidates, pickOtherCandidatesExamples, otherCandidatesBrainText } from "@/app/lib/other-candidates-read";
import { areaExcludeReadOn, readAreaExclude, pickAreaExcludeExamples, areaExcludeBrainText } from "@/app/lib/area-exclude-read";
import { sorryDeclineReadOn, readSorryDecline, pickSorryDeclineExamples, sorryDeclineBrainText } from "@/app/lib/sorry-decline-read";
import { concernSubtopicOn, concernDetail } from "@/app/lib/concern-subtopic";
import { materialFetchOn } from "@/app/lib/material-fetch";
import { brainDeepCheckEnabled } from "@/app/lib/brain-deep-check";
import { applyPromptRules1112, applyPromptRules1113, promptRules1113Enabled, applyReplyModeP0, applyRule6OpenPromise, rule6OpenPromiseOn } from "@/app/lib/brain-prompt-rules-1112";
import { applyEstimatePromiseFirstMap } from "@/app/lib/estimate-promise-first"; // 2026-12-26 作業員W1（#1491 ③・KB a55046e1）: 地図の見積の行を on の時だけ約束が先に（ESTIMATE_PROMISE_FIRST 既定 off・読み込み時）
import { rules678FactsEnabled, RULE6_FACTS, RULE7_FACTS, RULE8_FACTS, STAGE_PROPOSING_FACTS, STANCE_WAIT2_FACTS, actionRulesJudgeOnlyEnabled, isAixWritingRule } from "@/app/lib/brain-rules-facts";
import { routeTypeOf, routeTypeBrainText, pickRouteExamples, routeTypeMaterialEnabled, routeTypeExamplesEnabled, type RouteType } from "@/app/lib/brain-route-type";
import { ROUTE_TYPE_STATS, ROUTE_EXAMPLES } from "@/app/lib/brain-route-type-data";
import { JUDGE_EXAMPLES } from "@/app/lib/brain-judge-examples-data";
import { customerImageGroup, savedImageKind } from "@/app/lib/image-label";
import { screenshotSpeakerTag } from "@/app/lib/chat-screenshot-speaker";
import { correctCustomerPropertyInquiryAix } from "@/app/lib/customer-property-inquiry";
// 2026-10-01 竹内「家賃込みだけの部分ならAIXじゃなくて自動返信からでも大丈夫」
import { rentIncludedOnlyTurn } from "@/app/lib/rent-included-question";
import { costQuestionNotEstimate } from "@/app/lib/cost-question-kind";
import { pickupConditionsReady } from "@/app/lib/hearing-form";
import { staffHandMaterialOn, staffHandLine } from "@/app/lib/staff-hand-material";
import { checkTagDigest } from "@/app/lib/check-tag";
import { tiersKeepPropertyAix } from "@/app/lib/brain-pickup-tiers";
import { firstContactPickupAreaAsk, firstContactTwoStageAreaAsk, firstContactSnsDetailCheck, firstContactSnsDetailTwoStage } from "@/app/lib/first-contact-area-wire";
import { buildCheckResultsText } from "@/app/lib/task-result-from-aix";
import { checkResultState, checkResultStateOn, checkResultStateText } from "@/app/lib/check-result-state";
import { guarantorDocsOn, guarantorDocsAsked, guarantorDocsLine, type GuarantorDocRow } from "@/app/lib/guarantor-docs-line";
import { brainAixFollowsContractOn, alignAixToContract, replyPlanAfterFollow, type ContractAskLite } from "@/app/lib/aix-follows-contract";
import { askPartsSplitOn, partsAllNow, type AskPart } from "@/app/lib/ask-parts";
import { sendSequenceOn, sanitizeSendSequence, replyCountOf, SEND_SEQUENCE_FIELD, hearingSendSequence, writerReplyCountOf } from "@/app/lib/send-sequence";
import { checkQuestionBrainFirstOn, checkQuestionBrainRoute } from "@/app/lib/check-question-brain-first";
import { resolveTwoStageOrDirect, firstContactReadyPickupTwoStage, screeningNoRewriteEnabled, sentReactionNoRewriteEnabled, answerableDirectEnabled, twoStageOtherQuestions, type TwoStageVerdict, freshPickupReady, broughtPropertyAsk, broughtEstimateMaterialLine, broughtPropertyCount, broughtTitleOnly, firstContactCheckTwoStage, conditionChangedThisTurn } from "@/app/lib/two-stage";
import { appealTimingEnabled, resolveAppealFromConversation, buildAppealBrainText, withAppealDirection, appealPositiveGuardMark } from "@/app/lib/appeal-timing";
import { holdSoftNextMaterial, rule8HoldNote, rule8HoldDirectionSuffix } from "@/app/lib/hold-soft-next";
import { lastPropertyMoveAllUnavailable } from "@/app/lib/unavailable-ack";
import { resolveCostQuestionEstimate, costQuestionInputFrom, CLEAR_NOT_ESTIMATE_REASONS, costQOtherUnsentMark } from "@/app/lib/cost-question-estimate";
import { phoneButtonJustSent, callJustFinished } from "@/app/lib/phone-button-sent";
import { meetingPromisePending } from "@/app/lib/meeting-promise";
import { waitingOnCustomerInfo } from "@/app/lib/waiting-customer-info";
import { customerAsksRentLevel, askedFloorPlan, rentAnswerFirst } from "@/app/lib/rent-question";
import { customerAreaAndRent } from "@/app/lib/area-rent-server";
import { isFreshAixTurn } from "@/app/lib/aix-action-text";
import { parseCheckpointOutput, escapeControlCharsInStrings, parseBrainJsonText } from "@/app/lib/checkpoint-format";
import { logLlmUsage } from "@/app/lib/llm-usage-log";
import { inferTpoHint } from "@/app/lib/tpo-hint";
import {
  mergeBrainLayers, extractStrategy, sanitizeStrategyFields, strategyForPrompt, detectStrategyShift, decideStrategyRefresh, toFreshDigest, maxSignal,
  decideStrategyStaleDefer, strategyStaleDeferMode,
  type BrainStrategy,
} from "@/app/lib/brain-layers";
// 2026-09-12 竹内（Sさん事例）: 確認の宣言 → 物件確認した は、お客様から物件確認の依頼があった時だけ（line-tasks と同じ判定）
import { customerRequestedPropertyCheck, isPropertyCandidateImage } from "@/app/lib/aix-scene-evidence";
// G10（2026-09-08 Fable5）: 退去予定/入居中の検出は move-out-context.ts に集約（route.ts / final-check.ts と四者同名）
import { MOVE_OUT_PATTERN, moveOutEvidenceFromMsgs, moveOutBlocksViewing, moveOutViewingReleased, moveOutViewingVerdict } from "@/app/lib/move-out-context";
// 2026-09-26 段3（竹内「ステータスや内覧予定をブレインに持たせたら…」「いつまで1つの物件にとらわれないように」）:
//   お客様の今の段階・お部屋ごとの状況（customer-state）と、主の一手＋並行で探す（parallel-search）
import { getCustomerState, getCustomerStateChecked } from "@/app/lib/customer-state-server";
import { brainMaterialMissEnabled, collectMaterialMisses, materialMissNote } from "@/app/lib/brain-material-miss";
import { buildCustomerStateBrainBlock, type CustomerState } from "@/app/lib/customer-state";
import { brainDecisionLedgerCols, brainDecisionDigestExtra } from "@/app/lib/brain-decision-ledger";
import { brainEmotionFillOn, fillCustomerEmotion } from "@/app/lib/customer-emotion-fill";
import { legacyActionWinRatesEnabled, applicationReachEnabled, winningOutcomeTag, orderWinningPatterns } from "@/app/lib/application-reach";
// 2026-09-27 竹内「この問題直して大丈夫」: ブレインの段階を customer-state の事実で補正（viewing に上げる）・会話の方向の段階を段階から決める（穴:G1）
import { correctBrainStage, resolveDirectionPhase, resolveNextStaffAction } from "@/app/lib/brain-stage";
import { applyRouteMapEnabled, applyRouteBrainTextIfEnabled } from "@/app/lib/apply-route-map";
import { greetingSentTodayOf } from "@/app/lib/apply-route-next";
import { applyRouteRecordOn } from "@/app/lib/route-record"; // 2026-11-21 作業員M（#467）: 地図の駅を meta.apply_route に残す（既定 on・=off で止める・11/21 統括役の了承）
import { deriveTurnAimsAfter, matchSubstateOf } from "@/app/lib/turn-aims-after";
import { substateInContext, substateContextOn } from "@/app/lib/substate-context"; // 2026-11-27 作業員A: 細かい状態の前提（SUBSTATE_CONTEXT・既定 off） // 2026-11-21 作業員M（#467）: 道の後の状態の表の狙いを meta.turn_aims_after に（APPLY_ROUTE_RECORD=on の時だけ）
import { fulfilTurnBrainText } from "@/app/lib/fulfil-turn"; // 2026-11-21 作業員M（#405）: 約束を果たす番の事実の1塊（BRAIN_FULFIL_TURN・既定 off）
import { substateBrainTextIfEnabled, SUBSTATE_SKIP_MOVE_IN_RE, substateAlsoHit } from "@/app/lib/apply-route-substate";
import { turnAimsOn, normalizeTurnAims, BRAIN_TURN_AIMS_RULES, BRAIN_TURN_AIMS_FIELD } from "@/app/lib/brain-turn-aims";
// 2026-11-12 作業員16（案1・KB P1 d030d496）: 今の番と後の番を分ける欄を JSON の最初に（BRAIN_NOW_LATER_FIRST=on の時だけ・既定 off）
import { latentFiveOn, LATENT_FIVE_FIELD, LATENT_FIVE_RULES, normalizeLatentFive, type LatentFive } from "@/app/lib/latent-five";
// 2026-12-08 作業員L 2代目（竹内さん 12/08 検索の形・SEARCH_MODE_BRAIN 既定 off）: 材料の1行・出力の欄・受け取り。分かれ道は search-mode-brain の中（制御の余白）
import { sentScopeEquipmentMaterial } from "@/app/lib/sent-scope-equipment-question"; import { moveInAboutMarks } from "@/app/lib/aix-movein-about"; // 2026-12-08 作業員L2（SENT_SCOPE_EQUIPMENT_AIX 既定 off）
import { generalMoveInFrom, generalMoveInMaterial } from "@/app/lib/general-movein-question"; // 2026-12-09 作業員F（#876・GENERAL_MOVEIN_ANSWER 既定 off）
import { searchModeCondSuffix, searchModeSchemaField, searchModeRawOf, searchModeExtraColumns, searchModeCallField, SEARCH_MODE_FIELD } from "@/app/lib/search-mode-brain";
import { withAixMissingCue, aixMissingRawOf } from "@/app/lib/aix-missing-brain"; // 2026-12-09 作業員D（AIX_MISSING_BRAIN 既定 off）
import { brainReadFirstCaller } from "@/app/lib/brain-read-first"; // 2026-12-29 作業員W1（#2064 案2・BRAIN_READ_FIRST・段で読む・既定 off）: ② 読む→③〜⑤ の数→一手（callBrain の入れ物）
// 2026-12-09 作業員C（竹内さんの決定 12/09・KB f77f229c・PREF_MAP_BRAIN 既定 off）: こだわりの地図の材料・出力の欄・受け取り。分かれ道は pref-map-brain の中
import { prefMapCondSuffix, prefMapRawOf, prefMapExtraColumns } from "@/app/lib/pref-map-brain"; import { commuteModeExtraColumns, commuteCondLine, commuteBrainField } from "@/app/lib/commute-mode-brain"; // 2026-12-11 作業員C（commute_mode・AREA_MODE_DIST・同じ行に）
import { latentRowCandidate, latentSubkindsOn } from "@/app/lib/latent-subkinds";
import { readCandidatesOn, readCandidatesMode, READ_CANDIDATES_FIELD, READ_CANDIDATES_RULES, READ_CANDIDATES_FIELD_SHADOW, READ_CANDIDATES_RULES_SHADOW, normalizeReadCandidates, normalizeReadCandidatesFull, readingHandoff, readCandidatesDigest, chosenReading, type ReadCandidates, type ReadCandidatesFull } from "@/app/lib/brain-read-candidates";
import { ourSendUptakeOn, OUR_SEND_UPTAKE_FIELD, OUR_SEND_UPTAKE_RULES, normalizeOurSendUptake, ourSendUptakeDigest, type OurSendUptakeRow } from "@/app/lib/our-send-uptake";
import { checkOrderGuideOn, checkOrderGuideFor, preBrainCues } from "@/app/lib/check-order-guide";
import { nowLaterFirstOn, NOW_VS_LATER_FIELD, NOW_VS_LATER_RULES, NOW_LATER_AIX_PROVISO, NOW_LATER_RULE8_TAIL, normalizeNowVsLater, aixNowOf, nowLaterConflicts, nowLaterDigest, type NowVsLater } from "@/app/lib/brain-now-later";
import { resolveParallelSearchScene, parallelSearchInputsFromMessages, buildParallelSearchBrainNote, resolveParallelSearchOutput, type ParallelSearchOutput } from "@/app/lib/parallel-search";
// 2026-09-18 物件の状況（送った件数・退去予定・内覧可否）は1つの型・1つの関数に集約（AIX / テンプレート / 返信生成が同じ物を読む）
import { resolveBrainPropertyState } from "@/app/lib/property-send-state";
// 2026-09-18 ブレインが保存する短い語は「文の途中で切らない」（切れた語が AIX の指示に流れ込んでいた）
import { truncateAtBoundary } from "@/app/lib/brain-strategy-note";
import { propertyLabelsForImages } from "@/app/lib/quoted-context";
import { viewingReportBlockForBrain } from "@/app/lib/viewing-report";
import { loadViewingReports } from "@/app/lib/viewing-report-store";
// 2026-09-09 Fable5 行動台帳: 「我々が何をしたか（done）／何をすると言ったか（promised）」を generate-reply と同じ関数で構築しブレインにも渡す
import { buildActionLedger, buildLedgerLinesForBrain, buildViewingFlowForBrain, ledgerEstimateDeclWideOn, STAFF_ESTIMATE_DECL_WIDE_RE, sagasuPromiseMarkInto, type LedgerInput } from "@/app/lib/action-ledger";
// 2026-10-20 竹内さん（5b0b8e82・67f54c24）: 何の日か・確認の相手の決まった読み（既定 on・DAY_SUBJECT_READER=off で止まる）
import { daySubjectNoteIfEnabled } from "@/app/lib/day-subject-reader";
// 2026-10-21 つなぎのブレイン 段3 司令塔: 次の一手（スタッフしか分からない事は AIX）を1行（LINK_CONDUCTOR_BRAIN=on の時だけ・既定 off＝1文字も変わらない）
import { linkConductorBrainEnabled } from "@/app/lib/link-conductor";
import { viewingConfirmedAckWaitEnabled, isViewingConfirmedAck, viewingConfirmedAckMaterialLine } from "@/app/lib/viewing-confirmed-ack";
import { nowFulfillableEnabled, nowFulfillableLine, nowFulfillableOf } from "@/app/lib/situation-summary";
import { LAST_TURN_REVIEW_DEFAULT_STAGE, reviewLastTurn, lastTurnReviewLine, lastTurnReviewDigest, type StaffActAfter } from "@/app/lib/brain-last-turn-review";
import { aixDeskCommandMode, actionOfKey, broughtThisTurnNames, aixDeskConsultMode, consultTriggers, deskFactConflict, recheckFromDesk, recheckFromConsult } from "@/app/lib/aix-commander";
import { decideBrainDepth, brainDepthV2On, depthGateRecord, depthCostRecord } from "@/app/lib/brain-depth";
import { sentLedgerBindEnabled, explainedItemsOf, itemsFromLedger, bindReaction, bindMaterialLine } from "@/app/lib/sent-ledger-bind";
import { holdNgNamesFrom, vacateViewingHoldFirstEnabled, vacateHoldCancelCheckEnabled, positiveNoNegativeEnabled, vacateViewingHoldFirstLine, vacateHoldCancelLine, positiveNoNegativeLine } from "@/app/lib/week-scene-materials";
import { sentConfirmedNoteEnabled, buildSentConfirmedNote } from "@/app/lib/sent-confirmed";
import { cancelViewingCalendarOnCustomerCancel } from "@/app/lib/viewing-cancel-calendar-server";
import { isViewingFixTopic } from "@/app/lib/viewing-premature";
// 2026-09-23 竹内（あっぴ事例）: 未履行のピックアップ宣言が残っている間は「反応待ち」にしない（AIX【物件ピックアップした】を立てる）
import { resolvePendingPickup } from "@/app/lib/pending-pickup";
// 2026-09-23 竹内「家賃交渉は基本できないものだからいれない」: していない約束を入口（返信の方向）で落とす
import { stripRentNegotiation, stripRentNegotiationFromList, customerAskedRentNegotiation, RENT_NEGOTIATION_AVOID_TOPICS } from "@/app/lib/rent-negotiation-guard";
import { resolveOwnPropertyForTurn } from "@/app/lib/own-property-server";
import { ownPropertyReturnedEstimateOn, OWN_PROPERTY_RETURNED_ESTIMATE_LINE } from "@/app/lib/own-property-match";
import { customerAsksMoreListings } from "@/app/lib/reply-context";
import { trackPromises, buildPromiseBrainNote } from "@/app/lib/promise-tracker";
import { customerSceneOf } from "@/app/lib/sent-shape";
import { isShortAckOnly as isShortAckReply } from "@/app/lib/previous-send-note";
// 2026-09-20 竹内「ここなら申込になりそうなお客さんだと分析して、そこから申込の流れにいく形」
import { detectApplyReadiness, buildApplyReadinessBrainNote, applyLevelLogField, applyReadinessWideOn, applyReadinessMessages, APPLY_WINDOW_DAYS } from "@/app/lib/apply-readiness";
import { loadRecordedFacts } from "@/app/lib/sent-facts";
// 2026-09-11 データ衛生: 正解例として使えるかの唯一の判定（生成失敗文・テスト送信を除外）
// 2026-09-20 竹内: isCustomerFacingExample — 管理会社・オーナー宛ての文（AIX【確認します】の出力）をブレインの材料にしない
import { isUsableExampleText, isCustomerFacingExample, fixExampleWeekdays } from "@/app/lib/example-hygiene";
// 2026-09-12 竹内方針E: 実例の注入前に生成と同じ決定論置換（すぐに除去・承知→かしこまりました・単独の承りました）を通す
import { normalizeBannedPhrasing } from "@/app/lib/banned-phrasing";
// 2026-09-12 竹内方針D: 日本時間の日付・曜日は jst-date の関数だけで計算する（timeZone 抜けの UTC 表示を防ぐ）
import { jstAgo, jstMD, jstMDHm, jstYmd, jstYmdWeekday, weekdayTable, jstParts } from "@/app/lib/jst-date";
import { mgmtNightBrainNoteOn, nightMgmtBrainNote, mgmtNightPickerNoteOn, nightPickerLine } from "@/app/lib/mgmt-hours-split";
import { isEvaluativePrinciple, principleEvalFilterEnabled } from "@/app/lib/principle-eval";
import { knowledgeHeading } from "@/app/lib/ack-form-takeuchi";
import { fixChineseGlyphs } from "@/app/lib/japanese-glyph";
/** 今の時刻（日本時間 HH:mm・テストの時計の時を使う） */
const jstHmNow = () => { const p = jstParts(); return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`; };
// 2026-09-23 竹内「フル分析はどのAIXをつかったのか、どのような流れなのかも分析して…」: 押した AIX と流れの文を毎回の分析と戦略の層で同じ関数から
import { buildAixFlowNote, buildAixTransitionMap, STRATEGY_FLOW_LINE, type AixTransitionMap } from "@/app/lib/aix-flow-note";
// 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段1: 分析モード判定（決定論の場面の証拠で cached→incremental に格上げ）
import { decideAnalysisMode, nothingNewSinceLastAnalysis, isDuplicateRun, DUPLICATE_RUN_WINDOW_MS } from "@/app/lib/brain-analysis-mode";
import { brainMissedCustomerMessage } from "@/app/lib/brain-meta-restore";
// 2026-09-12 竹内（KENYOU 事例）: 送付物件の一部を外した発言は必ず分析し直す（cached で前回の「もう1件の内覧日確定」を持ち越さない）
import { detectPropertyPass, CUST_WILL_SEND_SELF_PRED, analyzeSubstance, reactionPassWideOn, STAFF_ESTIMATE_DECL_RE } from "@/app/lib/reply-context";
import { resolveClosedAck } from "@/app/lib/closed-ack";
// 2026-09-16 竹内（YUYA 事例）: 内覧当日の送り出しの後のお礼は返信しない（次は内覧後の挨拶）
import { resolveViewingDayAck } from "@/app/lib/viewing-day";
// 10巡目（10/08 竹内さん）: 御見積書の後の「更に安く」＝AIX【確認します→代表確認】／確定した内覧の当日は AIX【内覧挨拶→内覧前】／同じ日の同じ件の2通目は AIX を直接
import { furtherDiscountDaihyo, discountThanksOnly, FURTHER_DISCOUNT_SOURCE, negotiationPromisePending, NEGOTIATION_PROMISE_SOURCE } from "@/app/lib/further-discount";
import { viewingDayGreetingDue, VIEWING_DAY_GREETING_SOURCE } from "@/app/lib/viewing-day-greeting";
import { staffTalkedToday, greetingOncePerDayEnabled } from "@/app/lib/daily-greeting";
import { promiseKindsToday, pickupDirectionWithBrainAsk } from "@/app/lib/two-stage";
import { isViewingDayNotice } from "@/app/lib/reply-subscene";
// 2026-09-16 竹内（慶次事例）: 「AIX か返信か」の2択をセットする場面の判定
import { turnElapsedOn, turnElapsed, turnElapsedLine, elapsedPreferredSide, type TurnElapsed } from "@/app/lib/turn-elapsed";
import { resolveTwoChoice, resolvePromiseOrNow, twoChoicePromiseOrNowOn, twoChoiceNowSideOn, twoChoiceNarrowOn, narrowKeepsTwoChoice, narrowPromiseOrNow, narrowEstimateSoleOn, hasNonCostPromise, twoChoicePhotoAtHandDirectOn, resayPromiseFirstOn, isResayTurn } from "@/app/lib/two-choice";
import { searchResultAltActions, SEARCH_RESULT_CHOICE_NOTE, PROPERTY_AIX } from "@/app/lib/search-result-choice";
import { ackAfterPromiseReplyEnabled, ackAfterPromiseDirection, exhaustedConditionAddTurn, EXHAUSTED_CONDITION_DIRECTION, exhaustedConditionMaterial, ackAfterPromiseMaterial, ackAfterPromiseBrainEnabled, ackAfterPickupTurn, ackAfterPickupTurnLine, ackAfterPromiseRuleApplies, exhaustedConditionBrainEnabled, exhaustedConditionTurnLine, exhaustedConditionAxisEnabled, exhaustedWeakKeepBrainPromise, exhaustedConditionWeakTurnLine, exhaustedTodayNote } from "@/app/lib/ack-exhausted-reply";
import { applySearchSplit, splitReplyToAix, splitMaterialLine, splitFinalAlts, zenryokuCandidateMaterial, zenryokuCandidateTurn, llmAixRestorable, zenryokuShown, searchSplitNote, isSearchSplitTurn, searchSplitServerEnabled, SEARCH_SPLIT_EXHAUSTED_NOTE, SEARCH_SPLIT_DIRECTION } from "@/app/lib/search-result-split";
import { searchExhausted, applySearchExhausted, exhaustedMaterialLine, weakExhaustDemoted, searchExhaustedEnabled, areaAllExhaustUpgrade, exhaustedPickupReadyOn } from "@/app/lib/search-exhausted";
import { turnRouteGuardsEnabled, notPickupTurn, viewingInviteToReply, textWithoutImages, placeMentioned, onlineViewingAck, estimateToReply, guarantorAsCondition } from "@/app/lib/turn-route-guards";
import { sentReactionInviteOn, BRAIN_TURN_CONTRACT_FIELD, BRAIN_TURN_CONTRACT_RULES, normalizeBrainTurnContract, reconcileTurnContractWithAix, exhaustContract, turnContractAxisEnabled } from "@/app/lib/turn-contract";
/** 2026-10-08 本質の仕様（turn-contract.ts）をブレインに出させるか。戻す TURN_CONTRACT_BRAIN=off（出力・指示を足さない＝静的 system も旧に戻る） */
// 2026-10-13 棚卸しの表14: avoid_topics に「来阪」を必ず入れるか。既定は今まで通り入れる（試験で q108 が悪くなり、切り分けられなかった＝案）。BRAIN_RAIHAN_SLOT=off で入れない（返信側の固定の決まりで止める）
// 2026-10-14 区切り4 #7: 来阪は avoid_topics の枠に固定しない（返信側の固定の決まりで止めている・竹内さんの実送信に来阪 0）。旧に戻す BRAIN_RAIHAN_SLOT=on
const BRAIN_RAIHAN_SLOT_ON = (process.env.BRAIN_RAIHAN_SLOT ?? "").toLowerCase() === "on";
/** 2026-10-14 区切り4 #4: 冒頭は reply_opener と竹内さんの実送信に任せる（「許可は2つのみ」と禁止語の列を外す・1日1回の挨拶は守る）。戻す BRAIN_OPENER_FREE=off */
const BRAIN_OPENER_FREE_ON = (process.env.BRAIN_OPENER_FREE ?? "").toLowerCase() !== "off";
/** 2026-10-14 区切り4 #5・#6・#7: 作った訴求文・申込誘導の必須・avoid_topics の固定を外す（実送信の率に）。戻す BRAIN_ENTRY_TRIM=off */
const BRAIN_ENTRY_TRIM_ON = (process.env.BRAIN_ENTRY_TRIM ?? "").toLowerCase() !== "off";
/** 2026-10-14 区切り4 #7: avoid_topics の枠（旧 5）。戻す BRAIN_AVOID_TOPICS_MAX=5 */
const BRAIN_AVOID_TOPICS_MAX = (() => { const n = Number(process.env.BRAIN_AVOID_TOPICS_MAX ?? ""); return Number.isInteger(n) && n >= 3 && n <= 12 ? n : 8; })();
/** 2026-10-14 区切り4 #11: 会話の履歴を月日＋時刻にし、今の時刻を渡す。戻す BRAIN_HISTORY_TIME=off */
const BRAIN_HISTORY_TIME_ON = (process.env.BRAIN_HISTORY_TIME ?? "").toLowerCase() !== "off";
/** 2026-10-14 区切り4 #10: 【お客様の今の状況】を「こちらが正」から「記録から作った値（参考）」へ。戻す CUSTOMER_STATE_REFERENCE=off */
// 2026-10-14 品質ルール⑥⑦⑧と段階の説明を事実の材料に（app/lib/brain-rules-facts.ts・戻す BRAIN_RULES_678_FACTS=off）
const BRAIN_RULES_678_FACTS_ON = rules678FactsEnabled();
const TURN_CONTRACT_BRAIN_ON =(process.env.TURN_CONTRACT_BRAIN ?? "").toLowerCase() !== "off" && (process.env.TURN_CONTRACT ?? "").toLowerCase() !== "off";
// 2026-10-23 優先順位の段（app/lib/brain-priority.ts・BRAIN_PRIORITY_STEP=on・既定 off＝今と1文字も変わらない）
const BRAIN_PRIORITY_STEP_ON = priorityStepOn();
// 2026-10-28 竹内さん: 1通の計画（BRAIN_MESSAGE_PLAN=on・既定 off・app/lib/message-plan.ts）
const BRAIN_MESSAGE_PLAN_ON = messagePlanOn();
// 2026-11-03 竹内さん（取りに行くか・考える量・4つ足す①③）: need（難しさ・自信・足りない材料）／plan_ahead（次の数手）／材料の時刻と出所・食い違い。どれも既定 off・記録だけ（app/lib/brain-need.ts）
const BRAIN_NEED_ON = needReportOn();
const BRAIN_NEED_AFTER = needReportMode() === "after";
const BRAIN_PLAN_AHEAD_ON = planAheadOn();
// 2026-11-06 作業員4: 条件の番の最初の一手を竹内さんの形に（cond-pickup-promise.ts・BRAIN_COND_PICKUP_PROMISE／BRAIN_FIRST_COND_PICKUP 既定 off）
const BRAIN_COND_PICKUP_RULES = condPickupRules();
const BRAIN_MATERIAL_PROVENANCE_ON = materialProvenanceOn();
// 2026-11-03 竹内さん（潜在意識と要点を6つで強化 ①②③）: 3段（表の質問→奥の心配→安心する物）・一番の要点・会話の流れの合図。どれも既定 off・記録だけ
const BRAIN_THREE_LAYER_ON = threeLayerOn();
const BRAIN_TURN_AIMS_ON = turnAimsOn(); // 2026-11-12 作業員7
const BRAIN_NOW_LATER_ON = nowLaterFirstOn(); // 2026-11-12 作業員16（案1）
// 2026-11-12 作業員16（案2）: 一通の読みの候補（BRAIN_READ_CANDIDATES）・こちらの直前の送信の受け取られ方と刺さり（BRAIN_OUR_SEND_UPTAKE）。どちらも既定 off・事実の欄だけ
const BRAIN_READ_CANDIDATES_ON = readCandidatesOn();
// 2026-11-13 作業員16: BRAIN_READ_CANDIDATES=shadow は欄を JSON の最後に置いて記録だけ（点検役 S3）
const BRAIN_READ_CANDIDATES_SHADOW = readCandidatesMode() === "shadow";
// 2026-11-13 作業員16: 潜在の5段（LATENT_FIVE=on の時だけ・JSON の最後の振り返り・判断は変えない）
const BRAIN_LATENT_FIVE_ON = latentFiveOn();
const BRAIN_OUR_SEND_UPTAKE_ON = ourSendUptakeOn();
/** 2026-11-12 作業員7: LLM の AIX を名前なしで落とした番に名札（記録だけ・道は変えない・既定 off） */
// 2026-11-29 統括役の決め（記録だけ＝meta.decision_source_no_aix の名札・道は変えない）: 既定 on・=off で止まる
const decisionSourceUnlabeledOn = () => (process.env.DECISION_SOURCE_UNLABELED ?? "on").trim().toLowerCase() !== "off";
const BRAIN_MAIN_POINT_ON = mainPointOn();
const BRAIN_THREE_LAYER_AFTER = threeLayerMode() === "after";
const BRAIN_MAIN_POINT_AFTER = mainPointMode() === "after";
// 2026-12-07 作業員D: BRAIN_FLOW_SIGNALS は段階で読む＝読み込みの時の定数をやめ、番ごとに flowSignalsOn() で読む（会話ごとの段・答えは今と同じ）
import { stagedOnGlobal } from "@/app/lib/staged-global";
// 2026-11-03 統括の6つの型・① 番ごとに呼ぶ役の候補（conductor-handoff.ts・CONDUCTOR_HANDOFF=on・既定 off・記録だけ）
const CONDUCTOR_HANDOFF_ON = conductorHandoffOn();
// 2026-11-04 統括メタ（conductor-meta.ts・CONDUCTOR_META 既定 shadow＝記録だけ・本番の文と判断は変えない）
const CONDUCTOR_META_MODE = conductorMetaMode();
import { absolutizeRelativeDays } from "@/app/lib/relative-date";
// 2026-09-12 同 段2: 場面の証拠（決定論）とスタッフが押した AIX の実績（brain_aix_feedback）をブレインの入力にする
import {
  unrepliedCustomerTurn, sceneEvidenceForTurn, sceneSignalFallback, compactSceneEvidence, buildSceneEvidencePromptText,
  resolveBrainCheckPattern, feedbackGateRate, type FeedbackRow,
} from "@/app/lib/brain-aix-feedback";
import { resolveInitialCostTight } from "@/app/lib/initial-cost-tight";
import { customerPointsAtProperty } from "@/app/lib/cost-question-scope";
// 2026-09-23 課題③: 真の初回の「最初の一手」（first_contact_pickup）の許可リスト（純関数）
import { resolveFirstContactPickup, hasPropertySiteUrl, firstContactSuggestedAction, customerOffersToSendProperties, firstContactSelfSendReplyOn, type FirstContactPickup } from "@/app/lib/first-contact-pickup";
// 2026-09-27 竹内: テスト用の会話（YUMA）は学習に入れない（一覧は test-conversations.ts の1か所）
import { isTestConversation } from "@/app/lib/test-conversations";
// 2026-09-27 竹内: 主のお部屋（こちらが送ったお部屋）への見積もりの依頼は 見積書送る
import { resolveFocusedEstimateRequest, focusRoomForEstimateAsk } from "@/app/lib/focused-estimate-request";
import { isSimulatedCustomerTurn } from "@/app/lib/customer-sim-guard";
// 2026-09-27 竹内「重い順から治す」①: 語のルール（信号5.5・8）はブレインの「AIX なし」を上書きしない・意味の無い語は外す（穴:G5）
import { isExplicitNoAix, isMeaninglessRuleKeyword, humanKeywordRuleHit, summedKeywordRuleHit, adoptSignalAixOverBrainNull } from "@/app/lib/brain-keyword-rules";
// 2026-09-27 ②: お客様の「審査落ちた」（別物件への切り替え）に 物件確認した を選ばせない（本番の線は 物件ピックアップ）
import { resolveScreeningFailedSwitch } from "@/app/lib/screening-failed-switch";
import { loadPostApplyBrainGate } from "@/app/lib/post-apply-brain-gate-server";
import { PARALLEL_STATUSES, parallelSecondEnabled, effectiveStatusForParallel, buildParallelBrainNote } from "@/app/lib/parallel-second";
// 2026-10-18: 同じ入力の鍵で2回ブレインを回さない（brain-input-key.ts）
import { brainInputKeyOf, decideInputKeyReuse } from "@/app/lib/brain-input-key";
// 2026-09-27 ③: 資料の現況が「審査中」のお送りしたお部屋をブレインに渡す（資料の文字のまま）
import { buildScreeningRoomsBrainText } from "@/app/lib/listing-deal-status";
// 2026-09-29 送った物件の設備の質問＝資料の設備欄から読んだ事実（equipment-question.ts・林田さん事例）
import { loadEquipmentAnswerWithin } from "@/app/lib/equipment-answer-server";
import { equipmentWishBrainLine } from "@/app/lib/equipment-question";
import { moveInGeneralQuestionLine, moveInGeneralQuestionLineOn } from "@/app/lib/move-in-general-question"; // 2026-11-29 作業員A（#876）
// 2026-09-30 手続きの質問（審査・入居までの期間と流れ・必要書類）は返信で答える／「確認した」系は資料に記載あり→資料・無し→AIX【確認した】（みこと事例）
import { loadProcedureAnswerWithin, loadConfirmTopicRoutesWithin, type ProcedureAnswerMaterial, type ConfirmTopicMaterial } from "@/app/lib/procedure-answer-server";
import { alignProcedureAsks, alignProcedurePriorities, procedureGeneralAskReplyOn } from "@/app/lib/procedure-ask-align"; // 2026-11-10 作業員1 型2 q374
import { pickupCandidatesListOn, pickupCandidatesMaterialLine, focusDocDigestOn, focusDocSentImageOn, focusDocDigestNote, threadDocTarget, FOCUS_DOC_TOPICS, type PickupCandidateRow } from "@/app/lib/brain-material-wiring"; // 2026-11-11 作業員1 A1
import { APPLY_INFO_OR_FILTER, readApplyInfoState, applyInfoBrainLine, applyIntentFormStateOn, isApplyIntentTurn, type ApplyInfoMsg } from "@/app/lib/apply-info-state"; // 2026-11-11 作業員3 A2
import { detectProcedureQuestion, isProcedureReplyQuestion, detectConfirmTopics, procedureReplyDirection, procedureTwoChoiceNote, procedureMoveInBrainLine, procedurePointsToProperty, procedureUnknownPointsOnlyOn } from "@/app/lib/procedure-question";
// 9巡目（10/08）: 学習ルールの見直し（rules-review-r9）をテストの会話だけ DB を変えずに重ねる（【絶対ルール】【線引き】行動の候補のルール）。重ねが無ければ何もしない
import { currentRulesOverlay, applyRulesOverlay, overlayExtraLimit } from "@/app/lib/rules-overlay";
import { isTermsInquiryOnSentProperty } from "@/app/lib/contract-terms-question";
import { clipMaterialLogged } from "@/app/lib/material-cut-log"; // 2026-11-12 作業員1: 材料を切った字数のログ（MATERIAL_CUT_LOG=on）
import { materialTurnMustOn, WIDE_LIMIT, turnMustKeys, selectNewestWithMust, rowHitsKeys } from "@/app/lib/material-turn-must"; // 2026-11-12 作業員1: 材料の上限を今の番に要る物で（MATERIAL_TURN_MUST=on） // 2026-11-12 作業員1: 材料を切った字数のログ（MATERIAL_CUT_LOG=on）
import { materialGapLedgerMode, materialGapsDigest, materialGapBooksMode, materialBooksDigest } from "@/app/lib/material-gap-ledger"; // 2026-11-12 作業員1: 材料の抜けの台帳
import { brainMsgWindow, brainMsgWindowUnitsOn, trimByUnits, collapseAixImageBursts } from "@/app/lib/brain-msg-window"; // 2026-10-08 ブレインの窓 15→20通
// 2026-10-08 竹内さん「入居の時期が先→理想の流れを伝えて連絡の日を約束」（決定論・純関数）
import { farMoveInDirection, ymdStr as ymdStrOf, HOLD_PERIOD_LABEL, resolveConditionMoveIn, moveInEarlyOk } from "@/app/lib/contact-promise";
import { timeFactsEnabled, computeTimeFacts, timeFactsLine } from "@/app/lib/time-facts";
import { promiseDeadlineWordsEnabled, promiseDeadlineWordsLine } from "@/app/lib/promise-deadline-words"; // 2026-11-12 作業員19（PROMISE_DEADLINE_WORDS・既定 off） // 2026-11-12 作業員19（TIME_FACTS・既定 off）
import { brainOpenerMetaEnabled, normalizeBrainOpener } from "@/app/lib/opener-rates";
import { brainFastSlowEnabled, brainSlowSecondEnabled, decideTurnDifficulty, fastDrops, fastEscapeReason, routeFingerprint, pickMajority, BRAIN_FAST_SLOW_VERSION, type FastSlowRecord } from "@/app/lib/brain-fast-slow"; // 2026-10-22 慣れた事は速く・難しい事はじっくり
// 2026-10-09 竹内さん「ブレインの7択の気持ちは出さず mindset（お部屋探しに特化した12種＋不安の向き・迷いの中身・決め手の残り）に置き換える」。既定 on・CUSTOMER_MINDSET=off で旧
import { routeEvidenceMarks } from "@/app/lib/interest-leaf";
import { recordConductorDecision } from "@/app/lib/conductor-decision"; // 2026-12-25 作業員W2（統括役の決め (a)・統括の判断書 v1・記録だけ）
import { mindsetFreshOutputItem, emotionChoicesText, normalizeMindset, mindsetEmotionLabel, customerMindsetEnabled, type CustomerMindset } from "@/app/lib/customer-mindset";
import { brainSevenOn, brainSevenOutputItem, normalizeBrainSeven, normalizeBrainLatent } from "@/app/lib/brain-seven-fields";
import { materialClashMode, detectMaterialClash, materialClashDigest } from "@/app/lib/material-clash"; // 2026-11-15 作業員L（BRAIN_MATERIAL_CLASH・既定 off・記録だけ）
import { judgeNextOf, brainJudgeBasisOn, brainJudgeBasisShadow, brainJudgeBasisOutputItem, normalizeJudgeBasis } from "@/app/lib/brain-judge-basis"; // 2026-11-12 作業員17（BRAIN_JUDGE_BASIS・既定 off）
import { shadowPreflightStop } from "@/app/lib/shadow-write-guard"; // 2026-12-06 作業員A（影の比べの下見・BRAIN_SHADOW_COMPARE 既定 off）
import { turnReadMode, turnReadOutputItem, normalizeTurnRead, turnReadFocusOn, normalizeTurnFocus, turnReadTopicsOn, normalizeTurnTopics, type TurnRead, type TurnFocus, type TurnTopic } from "@/app/lib/turn-read";

/** 2026-11-10 作業員1（型2・q374）: 手続きの一般の問いで返信に決めた番の turn_contract の asks（promise→reply）をそろえる（PROCEDURE_GENERAL_ASK_REPLY・11/11 既定 on・止める =off） */
function procedureAlignContract<T extends { asks?: unknown }>(raw: T | null, replyTurn: boolean, conversationId: string): T | null {
  const r = alignProcedureAsks(raw, { on: procedureGeneralAskReplyOn(), replyTurn });
  if (r.changed) console.log(JSON.stringify({ tag: "brain:procedure-ask-align", conversationId, part: "turn_contract", changed: r.changed }));
  return r.contract;
}

// ── brain-core: 脳分析の単一実装（single writer）─────────────────────────────
// これまで brain/list と cron/brain-weekly に約250行が copy-paste され、
// 線引きルールのヒューリスティック等が乖離していた。本モジュールが唯一の実装。
//
// 呼び出し元:
//   - line-webhook: 顧客メッセージ受信時（suggested_aix_meta を null に消すのと同じ場所で
//     after() から analyzeAndSaveBrainMeta を fire-and-forget 起動 = イベント駆動再計算）
//   - cron/brain-sweep: webhook の分析が失敗した会話を拾うバックストップ（5分毎）
//   - brain/list は純粋な read のみ（Haiku は一切呼ばない）

export const BRAIN_MODEL = "claude-sonnet-5";

// ── 2層ブレイン（2026-09-13 竹内さんの設計・定義と組み合わせの規則は brain-layers.ts）──────────────
// BRAIN_LAYER_MODE=off で従来（毎回ほぼ全部入りの分析）に戻せる
const BRAIN_LAYER_MODE: "on" | "off" = process.env.BRAIN_LAYER_MODE === "off" ? "off" : "on";

/** 今回の発言の層に渡す「前回の全体分析」 */
function buildFreshStrategyBlock(s: BrainStrategy): string {
  const at = s.strategy_msg_ts ? jstYmd(s.strategy_msg_ts) : "不明";
  return `\n【前回の全体分析（会話全体の戦略・JSON。${at}までのお客様の発言を整理した結果）】\n${JSON.stringify(strategyForPrompt(s))}`;
}

// 2026-10-13 竹内さん（ブレインの使い残し 1）: AIX の後の続きのテンプレをブレインの1項目に（/api/recommend-templates の Sonnet の代わり・post-aix-template-rec.ts）。
//   戻す: BRAIN_AFTER_AIX_TEMPLATE=off（出力の欄を外す・画面のおすすめは集計だけになる）
const AFTER_AIX_TEMPLATE_SCHEMA = (process.env.BRAIN_AFTER_AIX_TEMPLATE ?? "").trim().toLowerCase() === "off" ? "" :" \"after_aix_template\": \"aix に入れた AIX を送った直後に続けて送るテンプレの名前を1つ（【AIXボタン後に送るべきテンプレート】の名前そのまま。例: 物件ピックアップ紹介（後続）・駅周辺物件ピックアップ（後続）・【申込誘導】・②申込時フォーマット（続き）・ヒアリング締め）。aix が null・続けて送る物が無い（内覧の確定文など）時は null\",";
/** 今回の発言の層の出力の指定（システムの「JSONは常に全フィールド完全出力」をこのモードでは上書きする） */
const FRESH_LAYER_OUTPUT_RULES = `【今回の発言の分析モード（2層ブレイン）— 判断の仕方と出力の指定】
- 上の【前回の全体分析】はこの会話の前提（会話全体の戦略）。今回のお客様の発言（最後のスタッフ発言より後の連投）で変わった点だけを判断する。
- 組み合わせの規則: お客様の意向・質問・懸念・条件変更・迷い・感情・今話している物件・推奨 AIX（aix）・返信の方向は、今回の発言を最優先する。前回の全体分析と食い違ったら今回の発言が正しい（戦略はコード側で後から作り直す）。
- 「今回の発言」は最後の1通ではなく、まだスタッフが応えていない連投の全体。連投の中に複数の依頼がある時は全体で判断し、同じ依頼を繰り返している（前にも聞いてまだ応えてもらっていない）時はその依頼を優先する。
- 前回の全体分析の next_steps・closing_strategy は作成時点のもの。その後に会話履歴・直近AIXアクション・行動台帳で実行済みになった手順は完了扱いにする。スタッフがすでに送った AIX（例: 御見積書を送付済み）を、お客様の新しい依頼が無いのに再提案しない（送った直後でお客様の反応待ちなら aix は null）。
- 出力しない項目: ai_summary / ai_summary_json / closing_strategy / next_steps（前回の全体分析の値をコード側で使う）。システムの「JSONは常に全フィールド完全出力」はこのモードでは適用しない。
- 追加で出力する項目: ${mindsetFreshOutputItem()}${turnReadOutputItem()}${brainSevenOutputItem()}${brainJudgeBasisOutputItem()}、"purchase_signal_event"（今回の発言だけで見た購買シグナル none/soft/strong/peak。基準は ai_summary_json.purchase_signal_level の説明と同じ。会話全体の蓄積はコード側で前回と合わせる）。
- それ以外の項目（aix・${brainCheckPatternEnabled() ? "check_pattern・" : ""}action・reason・template_hint・${AFTER_AIX_TEMPLATE_SCHEMA ? "after_aix_template・" : ""}reply_mode・reply_direction・reply_opener・key_topics・avoid_topics・customer_questions・turn_contract・customer_concern・condition_change_type・condition_change_scope・hesitancy_pattern・customer_intent・latent_intent・current_property・repeated_concern・future_timeline・checkpoint_stage・engagement_stance・urgency_appropriate・recommended_tone・two_choice_mode・reply_direction_label）はいつも通り出力する。${turnAimsOn() ? "\n- 2026-11-12（BRAIN_TURN_AIMS）: このモードでも出力の最後に turn_aims を書く（判断を全部書いた後の書き終えた後のメモ・判断は変えない）。" : ""}`;
/**
 * 2026-10-08 11巡目（竹内「場面の読み取りを、ブレインの判断に寄せる」）: 今回の発言がお礼・了承だけの時に、前の発言の質問・条件変更・迷いを書き写さない。
 *   40日（scripts/audit-r11-brain-q-drag.ts・audit-r11-scene-brain.ts）: 「承知致しました。宜しくお願い致します。」に q=前の募集確認／「お願いします」に cond=equip_add（11番）／
 *   「こんにちは！」に hes=callback。返信の場面（reply-scene-brain）はこれを使わない歯止めを入れたが、ブレイン自身の読み方も正す。
 *   まだ応えていない前の質問は消さない（58ae93f3: お礼の番でスタッフは前の名義の質問に答えた）＝key_topics・reply_direction で扱う。戻す: BRAIN_THIS_TURN_ONLY=off
 */
/**
 * 2026-10-20 竹内さん（設計知見 P1 54ec8c71「返信を送る前にお客様から新しい LINE が来たら、その新しい発言に返信する」）:
 *   お客様「すぐ埋まっちゃう感じですかね？…埋まるようだったら別の所探して」→ スタッフの画像 →「すみません他お願いします」で、
 *   返信が前の質問への答えのまま送られた（すれ違い）。新しい発言が前の依頼を変える・取り消す時は、新しい依頼を主に判断する。
 *   何が「変える・取り消す」かは文を読んで決める（P0 9eb6aa9c）。戻す BRAIN_LATEST_SUPERSEDES=off
 */
function latestSupersedesRule(): string {
  if ((process.env.BRAIN_LATEST_SUPERSEDES ?? "").toLowerCase() === "off") return "";
  return "\n- 一番新しいお客様の発言が、前のお客様の発言の依頼・質問を変える・取り消す・前提の答えを出した時（例: 前に「すぐ埋まるようなら別の所を探してほしい」と言い、後で「他お願いします」＝別の物件を探して／「他はないですか？」＝別の物件の依頼）は、新しい依頼を主に判断する（aix・action・reply_direction・key_topics・customer_questions）。取り消された・答えの要らなくなった前の質問に答える方向にしない（前の質問を書き写さない）。前の発言とスタッフの送信が入れ違った時も、まだ応えていない一番新しい発言に応える。";
}

function thisTurnOnlyRule(): string {
  if ((process.env.BRAIN_THIS_TURN_ONLY ?? "").toLowerCase() === "off") return "";
  return "\n- 今回の発言がお礼・了承・あいさつだけ（「お願いします」「承知致しました」「ありがとうございます」「こんにちは」等・質問も依頼も条件も無い）の時: customer_questions は []・hesitancy_pattern は null（前の発言の質問・迷いを書き写さない）。condition_change_type は、直前のスタッフの提案（「〇〇の条件でお探ししましょうか」等）にお客様が了承した時だけ付け、前の発言の条件変更を書き写さない。前のお客様の質問にスタッフがまだ応えていない時は、その質問を key_topics・reply_direction で扱う。";
}
// B8(Fable5): maxRetries: 0 — sweep自体がリトライ機構のため、SDKの自動リトライ（デフォルト2回）は
// 最悪 ~45秒/件 × 4件直列 = maxDuration 120秒超過 → cron_run_logs が "running" のまま残る事故の原因だった
// claude-sonnet-5のextended thinking対応: タイムアウト30s→60s（長い会話で思考に時間がかかるため）
// sweep側は MAX_SWEEP_PER_RUN=3 + 並列3 で1ラウンドのみ → 最大60s → maxDuration=120s 内に収まる
const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 0, defaultHeaders: { "anthropic-beta": "prompt-caching-2024-07-31" } });

// Statuses that indicate a closed/inactive conversation — excluded from brain analysis
// applying/application/screening は全成約が通過する申込フェーズのため除外（平均42日・169件の学習例あり）
// 定義は conversation-status.ts に集約（既存の import 元互換のため re-export を維持）
export { BRAIN_SKIP_STATUSES };

// Conversations updated within this window are flagged as urgent
export const URGENT_WINDOW_MS = 2 * 60 * 60 * 1000; // 2 hours

export type SuggestedAixMeta = {
  action: string;
  /** 2026-10-18: この判断が見た入力の鍵（brain-input-key.ts）。同じ鍵の次の呼び出しは LLM を呼ばずにこの判断を使う */
  input_key?: string | null;
  note: string;
  source: string;
  // "optional" は cached 返却パス（stale meta の強制アクション抑制）でのみ設定される
  enforcement_level: "required" | "recommended" | "optional";
  // property_check_result の1キー多義解消: 会話文脈から判定したサブパターン
  // （mgmt_initial_cost / nearby_parking / mgmt_guarantor 等）。判定できた場合、
  // note は「確認した（条件・交渉）」ボタンへの具体的指示になる（aix-taxonomy.ts 参照）
  check_pattern?: string | null;
  closing_strategy?: string;
  template_hint?: string;  // 次に使うべきAIXタブのラベルカテゴリ名（TEMPLATE_HINT_ALLOWED_LABELS の含む判定を通過した値のみ。例: "物件ピックアップした", "1件特にオススメする", "①申込み時フォーマット（連帯保証人）"。トーン説明等の自由記述はゲートで null に落ちる）
  /** 2026-11-07 送る物の並び（返信 1〜3通と AIX の位置・ブレインが決める・TWO_MESSAGE_SEQUENCE）。画面と書き手は読むだけ */
  send_sequence?: Array<{ slot: "reply" | "aix"; aix?: string | null; role: string }>;
  send_sequence_reply_count?: number;
  after_aix_template?: string;  // 2026-10-13: aix を送った直後に続けて送るテンプレの名前（post-aix-template-rec.ts が候補のテンプレに当てる）
  next_steps?: string[];  // ["Step1: 具体的アクション", "Step2: AIXボタン○○を押す", "Step3: 【AIX】○○テンプレートを送る"]
  reply_mode?: "aix" | "auto_reply";  // 'aix'=スタッフがAIXで手動対応 / 'auto_reply'=AI自動返信OK
  // 2択UIフラグ: proposing フェーズで条件トレードオフ質問が来た場合に「AIXで物件追加オススメ」か「テキスト返信」かをスタッフが選ぶ
  two_choice_aix?: string;             // 2026-10-28 約束の側から出した2択の左のボタン（TWO_CHOICE_PROMISE_OR_NOW）
  two_choice_check_pattern?: string;
  /** 2026-10-29 AIX の統括（AIX_DESK_COMMAND）の記録: 候補・選んだ鍵・同じ連投の別の要件・差し戻し・ブレインと違ったか（digest.ad） */
  /** 2026-11-03 逆向きの相談（AIX_DESK_CONSULT）: きっかけ・AIX の統括の答え（aix／promise／keep）・鍵（digest.ac）。on の時は読み直しの口（作業員2）に渡す */
  aix_consult?: { mode: string; why: string[]; answer: string; key: string | null; note: string; cands: string[]; skip?: string };
  aix_desk?: { mode: string; brain: string | null; cands: string[]; pick: string | null; also: string[]; sb: string | null; why: string; changed: boolean; skip?: string; recheck?: boolean; cf?: string };
  /** 2026-11-03 読み直しの口（作業員2 brain-recheck.ts）に渡す1つ（統括の差し戻し・事実の食い違い・相談の答え）。digest.rc に短い形 */
  aix_recheck?: import("@/app/lib/brain-recheck").BrainRecheck | null;
  material_read_misses?: string[];     // 2026-10-29 DB から読めなかった材料の鍵（brain:material-miss と同じ・digest.mx・数えるため）
  /** 2026-11-03 前回の提案の書き終えた後のメモ（digest.rv）と今の段階（digest.sg＝次の番の「お客様は進んだか」に使う） */
  last_turn_review?: Record<string, unknown>;
  customer_stage_now?: string;
  material_fetch?: string[];           // 2026-11-13 作業員1（S4）: 取りに行った材料（名前|取り先|got/none/staff・BRAIN_MATERIAL_FETCH=on）
  material_books?: string[];           // 2026-11-13 作業員1: 帳面の6つ×印（帳面|fetch/staff|鍵・MATERIAL_GAP_BOOKS=shadow）
  material_gaps?: string[];            // 2026-11-12 作業員1: 材料の抜けの台帳（何が|何のために|どこから|なぜ a〜e|何が起きる・MATERIAL_GAP_LEDGER=shadow の時だけ・記録だけ）
  material_missing?: string[];
  /** 2026-11-13 作業員22: mm が手元にあったか（material-on-hand・MATERIAL_ON_HAND=shadow の時だけ） */
  material_on_hand?: import("@/app/lib/material-on-hand").OnHand[];         // 2026-10-29 ブレインの自己申告「判断に要ったのに材料に無かった物」（記録だけ・digest.mm）
  two_choice_reply_kind?: string;      // 2026-10-28 その場の側の2択: 右の返信の約束の種類（check/estimate/pickup）
  two_choice_reply_hint?: string;      // 同: 右の返信を押した時に generate-reply に渡す指定
  two_choice_preferred?: "reply" | "aix"; // 2026-11-05 2択の先に選んだ側（TWO_CHOICE_NARROW・竹内さんが多く選ぶ側・自動送信はこの側）
  two_choice_mode?: boolean;           // 2択UI表示フラグ（物件提案中フェーズで条件トレードオフ質問検出時）
  alt_actions?: string[];              // 2つ目以降の AIX（action の横に並べて出す。2026-09-15 この事例: 連絡待ちの物件ピックアップ＋物件オススメ）
  /**
   * 2026-09-26 段3: 主の一手（action）に加えて、ほかのお部屋も並行して探すか（内覧後・申込中・番手待ち・しばらくぶりに戻った時だけ）。
   *   場面は決定論（parallel-search.resolveParallelSearchScene）・出すかはブレイン（必須にしない）。on の時は alt_actions に物件ピックアップを並べ、
   *   返信生成は「引き続き探す一文を添えてよい」を材料に、最終チェックは新規の探索の宣言を余計な提案に数えない
   */
  parallel_search?: ParallelSearchOutput;
  reply_direction_label?: string;      // 返信方向の要約ラベル（10字以内・two_choice_mode=true時のみ設定。例: 「条件説明」「不安解消」「相場説明」）
  // Chrome拡張フィードバックループ用: 拡張が brain/list API 経由で取得し検索フォームに自動入力する
  property_search_params?: {
    area: string | null;
    floor_plan: string | null;
    rent_max: number | null;
    walk_minutes: number | null;
    move_in_time: string | null;
    preferences: string | null;
    ng_points: string | null;
    ng_properties: Array<{ property_name: string; room_no: string }>;
    search_urgency: string; // "★★★" | "★★" | "★" | "─"
  } | null;
  // generate-reply への指示フィールド（brainにしかわからないDB知識から導く）
  reply_direction?: string | null;   // 返信の方向性（120字以内の1文。2026-09-13 プロンプトの「20字以内」をコードの上限に揃えた）
  key_topics?: string[];             // 返信に必ず含める内容（最大3件）
  avoid_topics?: string[];           // 返信で絶対に言及しない内容（最大 BRAIN_AVOID_TOPICS_MAX 件・既定8）
  urgency_appropriate?: boolean;     // 危機感・緊急表現が今回適切か
  recommended_tone?: string | null;  // 推奨トーン: "共感的"|"テキパキ"|"慎重"|"明るく前向き"|"普通"
  /**
   * 2026-09-21 竹内「場面でいれるかどうかはブレインに判断させる。そのためにもブレインはあるのだから（文の構成等）」
   * 返信の書き出し。"かしこまりました"|"はい"|"開口語なし"|"〇〇頂きありがとうございます"|
   * "お世話になっております"|"はじめまして"|null（決められない時はコード側の既定に任せる）。
   * final-check はこの判断に沿って見る（app/lib/opener-rates.ts の judgeOpener）。
   */
  reply_opener?: string | null;
  // ── Step1（analyzeCustomerSituation）廃止に伴う message-local 分析フィールド ──
  // 最新の顧客メッセージ基準で毎回ゼロから再判定される（差分分析モードでも前回値を引き継がない）
  customer_questions?: string[];         // 最新メッセージ内の質問・確認事項（最大5件・各40字）
  /** 2026-10-08 この番の本質（turn-contract.ts の BrainTurnContractRaw）。返信の中身の最上位の決まり（今の番だけ・毎回ゼロから） */
  turn_contract?: import("@/app/lib/turn-contract").BrainTurnContractRaw;
  /** 2026-10-13 P0: お客様の確認事項の候補ごとの状態（request-ledger の網が拾った候補をブレインが判断・画面の帯とバッジがそのまま使う） */
  request_status?: import("@/app/lib/request-ledger").BrainRequestStatus;
  /** 10/09: LLM が選んだ AIX（決定論の規則で変わる前・記録用） */
  aix_llm?: string;
  /** 2026-10-15 追加の調査（brain-deep-check）をかけた番だけ。by＝brain/net・src＝新しく足した材料・second＝2回目の判断を使った・changed＝本質の道か AIX が変わった */
  deep_check?: { by: string | null; topics: string[]; src: string[]; second: boolean; changed: boolean | null; before?: string | null; after?: string | null };
  /** 2026-10-22 慣れた事は速く・難しい事はじっくり（brain-fast-slow）: lv＝番の難しさ・drop＝渡さなかった字数・up＝戻り道の理由・runs/pick/split＝じっくりの道の回数と多数決 */
  fast_slow?: import("@/app/lib/brain-fast-slow").FastSlowRecord;
  /** 2026-10-23 優先順位の段（BRAIN_PRIORITY_STEP=on の時だけ）: 聞かれた事・伝える事を順位つきで（brain-priority.ts） */
  priorities?: import("@/app/lib/brain-priority").PriorityItem[];
  message_plan?: import("@/app/lib/message-plan").MessagePlan;
  /** 2026-11-03 need（BRAIN_NEED_REPORT=on の時だけ・記録だけ）→ digest.nd */
  need?: import("@/app/lib/brain-need").BrainNeed;
  /** 2026-11-03 次の数手の計画（BRAIN_PLAN_AHEAD=on の時だけ）。正は last_brain_meta（suggested_aix_meta は AIX の1通目の送信で消える・KB 7c1c584b）→ digest.pa */
  plan_ahead?: import("@/app/lib/brain-need").PlanAhead;
  plan_ahead_at?: string;
  /** 2026-11-03 材料の食い違い（BRAIN_MATERIAL_PROVENANCE=on の時だけ）→ digest.cf */
  material_conflicts?: string[];
  /** 2026-11-15 作業員L（統括の土台②）: 材料どうしの食い違いの見張り（app/lib/material-clash.ts・BRAIN_MATERIAL_CLASH=shadow の時だけ・記録だけ） */
  material_clash?: import("@/app/lib/material-clash").MaterialClash;
  /** 2026-11-18 作業員L: 申込の段で広げたキャンセルの網だけに当たった（COMPANY_FACT_CANCEL_WIDE=shadow・記録だけ） */
  cancel_wide_shadow?: boolean;
  /** 2026-11-21 作業員L: 材料の1行を足した印（字数・数だけ・中身は写さない）: ack_confirm・now_fulfillable・topic_state */
  material_marks?: Record<string, number>;
  /** 2026-11-26 作業員L（#747 MATERIAL_PRIORITY）: 統括の入口が選んだ「まず見る」の行のキー・動かしたキー */
  material_priority?: { mode: string; ready: boolean; keys: string[]; moved: string[]; why: string };
  /** 2026-11-26 作業員L（#749）: 入口を始めた ms・材料を組み終えた ms（analyzeConversationCore の始めから）・その時に入口の答えが出ていたか */
  intake_timing?: { start: number | null; matEnd: number; ready: boolean };
  /** 2026-11-21 作業員L: 入口の統括が読んだ近い場面の学び（CONDUCTOR_LESSONS・記録だけ）。mark＝最終の一手が前に外した一手と同じ学び */
  conductor_lessons?: { mode: string; ids: string[]; mark: string[] };
  /** 2026-11-23 作業員L（台帳 #659）: 入口の統括の材料に渡した期日超えの約束の数・種類・その番の一手が果たす一手か（記録だけ・digest の op） */
  overdue_promises?: { n: number; kinds: string[]; fulfil: boolean };
  /** 2026-11-25 作業員L（#664 ④・OVERDUE_NOW_CLOCK=shadow）: 渡した数（最後の通の時刻で読んだ）と本当の今で読んだ数（記録だけ・digest の odn） */
  overdue_now?: { nTurn: number | null; nNow: number; gapH: number };
  /** 2026-12-10 作業員F: 確認の札（記録だけ・check-tag.ts の checkTagDigest・digest.ck） */
  check_tag?: ReturnType<typeof checkTagDigest>;
  /** 2026-11-15 作業員L: 今の状況の記録（統括役 OK の欄の案・まず時系列の段）。BRAIN_SITUATION_TIMELINE=on の時だけ */
  situation_now?: import("@/app/lib/situation-now").SituationNow | { timeline: { words: Array<{ word: string; said: string; from: string | null; to: string | null; label: string }>; viewings: Array<{ at: string; type: string; done: boolean }>; promises: Array<{ at: string; type: string }> } };
  /** 2026-11-03 3段（BRAIN_THREE_LAYER=on）→ digest.tl ／一番の要点（BRAIN_MAIN_POINT=on・key_topics の1つ・作業員6の ComposeIntent.main が受ける）→ digest.mp ／流れの合図（BRAIN_FLOW_SIGNALS=on）→ digest.fs */
  three_layer?: import("@/app/lib/brain-need").ThreeLayer;
  turn_aims?: import("@/app/lib/brain-turn-aims").TurnAims;
  /** 2026-11-26 作業員A（#745・BACKPLAN_TO_WRITER=on）: 逆算の計画の書き手への渡し（道・この先・ゴール側の言い回しの型・期日の目安） */
  route_backplan?: import("@/app/lib/route-backplan").BackplanRec;
  /** 2026-11-26 作業員A（#747 の使った目印）: 材料に入った場面の印（cpf: a/q/b/p・ppf: r/n・bpn: 逆算の1手先の駅） */
  flow_marks?: { cpf?: string; ppf?: string; bpn?: string };
  /** 2026-11-21 作業員M（#467・APPLY_ROUTE_RECORD=on）: 地図の駅・分かれ道・次の一手（記録だけ） */
  apply_route?: { node: string | null; branch: string | null; next: string | null; next_aix: string[]; substate?: string | null };
  /** 2026-11-21 作業員M（#467・APPLY_ROUTE_RECORD=on）: 道の後の状態の表の狙い（turn-aims-after と同じ・記録だけ） */
  turn_aims_after?: import("@/app/lib/brain-turn-aims").TurnAims;
  /** 2026-11-27 作業員A: 判断の後に決まった計算で作る記録（入居の期限に向いた一手か・次に来やすい通の上位2つ・AFTER_DECISION_RECORDS） */
  after_records?: import("@/app/lib/after-decision-records").AfterRecords;
  aix_read_src?: import("@/app/lib/aix-brain-read-card").AixReadSrc; // #827 AIX ボタンの札の材料（判断の後の決まった計算）
  /** 2026-11-27 作業員A（#823）: 影の届き（既定 off の部品の1行を LLM の後に記録だけで組んだ字数・SHADOW_REACH） */
  shadow_reach?: import("@/app/lib/shadow-reach").ShadowReachRecord;
  main_point?: string;
  flow_signals?: string[];
  /** 2026-11-03 決定 No.15・17・19・21 の材料を渡した番（n15/n17/n19/n21） */
  decisions_1103?: string[];
  near_opinion?: string; // 2026-11-11 作業員4: 入口の意見の1語（digest.nop・CONDUCTOR_NEAR_OPINION の見張り）
  near_opinion_end?: string; // 2026-12-26 作業員W1（#1789・記録だけ）: near_opinion が "timeout" の番だけ、先に終えた側（clock／cut・sit・emb・rpc・err／unk）→ digest.noe（near-opinion-end.ts）
  near_opinion_line?: string; // 2026-12-26 作業員W1（#1793）: 意見をブレインに渡した番だけ、読む側の1行（符号でない・他のお客様の言葉なし）。読む口は near-opinion-line.nearOpinionTextOf（NEAR_OPINION_LINE_TO_COMPOSE 既定 off）
  /** 2026-11-12 作業員4（OUR_SIDE_TO_COMPOSE）: こちら側の状態の文の材料（ブレインの判断には渡さない・文の統括と AIX の文だけ） */
  our_side_note?: string;
  /** 2026-11-03 この番に呼ぶ役の候補（網・記録だけ）→ digest.rl */
  conductor_roles?: string;
  /** 2026-11-04 統括メタ（記録だけ・last_brain_meta が正）→ digest.cm */
  conductor_meta?: import("@/app/lib/conductor-meta").ConductorMeta;
  /** 2026-11-04 入口の最初の読み（Sonnet・5番に1番は DeepSeek との比べ）→ digest.ci */
  conductor_intake?: import("@/app/lib/conductor-intake-server").IntakeRun;
  /** 2026-11-05 深さ（brain-depth.decideBrainDepth・記録）。BRAIN_DEEP_RECHECK=on の時、深く読む理由の番だけ1回読み直す（analyzeConversation の包み） */
  brain_depth?: { depth: import("@/app/lib/brain-depth").BrainDepth; reason: string; v2?: true; gate?: import("@/app/lib/brain-depth").DepthGateRecord; cost?: import("@/app/lib/brain-depth").DepthCostRecord };
  /** 2026-11-05 深く読んだ番の「理由:最初→最後」→ digest.dr */
  deep_recheck_digest?: string;
  /** 2026-11-05 P0 575a7cd5 統括の前半「この番の重点」（作業員5 が入れる・無ければ undefined）。後半の読み直し（深く読む）がこれに沿って決め直す */
  conductor_focus?: { focus: string; why?: string | null; no_touch?: string[]; repeat_scope?: "none" | "changed" | "all" };
  /** 2026-11-07 作業員5（弱い所 275）: やる事の一覧と考える力の配分（CONDUCTOR_TODOS=on の時だけ・記録だけ）→ digest.td・tb */
  conductor_todos?: { td: string | null; tb: string };
  /** 2026-12-25 作業員W2（統括役の決め (a)・統括の判断書 v1）: 番ごとの1枚（状況・重点と優先・候補 2〜4・予測・選んだ手・渡した物・手元の材料）。記録だけ（CONDUCTOR_DECISION_RECORD・既定 all）＝文と AIX には渡さない */
  conductor_decision?: import("@/app/lib/conductor-decision").ConductorDecision;
  /** 同じ段の記録（数・抜けを足した数・AIX とのそろえ・取り寄せた材料）→ digest.pr */
  priority_step?: import("@/app/lib/brain-priority").PriorityStepRecord;
  /** 2026-10-13 棚卸し B-6: cp＝LLM が出した current_property（実在ゲートの前）。ゲートで落ちた番と LLM が null にした番を分けて数える（記録だけ） */
  llm_raw?: { action: string | null; reply_mode: string | null; dir: string | null; cp?: string | null; /** 2026-11-27 #821 LLM のピッカー（記録だけ） */ cpat?: string | null; tc?: string | null; /** 2026-10-14 返信か AIX かの材料の型（brain-route-type・記録だけ） */ rt?: string | null; /** 2026-10-15 zenryoku_candidate（記録だけ） */ zc?: boolean | null };
  // 2026-09-10 Fable5 みく事例: これは **conversation-scope**（会話全体で2回以上登場した論点）。
  // 「今回のメッセージが懸念である」ことを一切示さない。reply-context.ts の分類器（mergeBrainEvidence /
  // classifyCustomerResponse）には toBrainConversationScope 経由でしか渡らず、型として渡せない
  repeated_concern?: string | null;      // 会話全体で2回以上登場した繰り返し確認テーマ（20字）
  current_property?: string | null;      // 話題の中心の物件名・号室（実在ゲート通過値のみ・創作はnull）
  /** 2026-10-13 区切り5: 今の番の物件の並び（current_property を先・台帳の ▶ を後ろ・決定論。current-property-gate.currentPropertiesOf） */
  current_properties?: string[];
  condition_change_type?: "area_change" | "rent_change" | "layout_change" | "equip_add" | "condition_relax" | "pickup_request" | "multi" | null;  // 最新メッセージでの条件変更種別
  /** 2026-09-27 竹内「一時調整か、そもそもの条件の切り替えかをブレインが判断」: permanent＝登録の条件を直す／temporary＝その回だけ（search_override）。反映の経路は condition-change-scope.ts resolveConditionChangeScope で決める */
  condition_change_scope?: "permanent" | "temporary" | "none" | null;
  /** 2026-12-09 作業員E ④: 言い直した項目（足す／入れ替える／外す／ゆるめる）。BRAIN_COND_SCOPE_FIRST の時だけ（off は undefined） */
  condition_change_items?: CondScopeItem[] | null;
  /** 2026-12-31 4時台 作業員W1（#2003 L2 の4段目・BRAIN_ROUTE_FIT 既定 off＝undefined）: 判断する道ごとの答え（当てはまるか・訳の札・この番で向かう道）。形が違う答えは null・書き手には渡さない（記録と夜の数え） */
  route_fit?: import("@/app/lib/brain-route-answer").BrainRouteAnswer | null;
  hesitancy_pattern?: "thinking" | "callback" | "waiting" | "undecided" | "timeline" | null;  // 決断保留パターン
  future_timeline?: string | null;       // 顧客が示した決断・申込タイムライン（会話に実際に出た表現のみ・30字）
  /** 2026-10-08 入居の時期が先（contact-promise・決定論）: 連絡の日の約束をする返信の番。generate-reply が実際の LINE の型で下書きを書く */
  payment_timing?: { decision: string; core: string } | null;
  far_move_in?: { move_in_label: string; contact_label: string; contact_ymd: string; source: string; two_month?: boolean; start_month_label?: string } | null;
  checkpoint_stage?: "hearing" | "proposing" | "viewing" | "applying" | "contract" | null;  // 会話の実態フェーズ
  /** 2026-09-27: customer-state で段階を補正した時だけ LLM の元の値（null は "null"）。補正の件数と前後を数えるため（brain-stage.ts） */
  checkpoint_stage_llm?: string;
  customer_intent?: "question" | "consultation" | "desire" | "decision" | "positive" | "negative" | "chat" | null;  // 顧客の今回の問い合わせ意図
  turn_topics?: TurnTopic[];
  /** 2026-11-12 作業員10（案A）: 竹内さんの7つの欄（takeuchi-seven-read の SevenRead）・BRAIN_SEVEN_FIELDS=on の時だけ */
  seven_read?: import("@/app/lib/takeuchi-seven-read").SevenRead;
  /** 2026-11-12 作業員17: 判断の根拠のメモ（読んだ手がかり・深さ・読みの候補・優先・重点・順番）・BRAIN_JUDGE_BASIS=on の時だけ（判断は変えない・物差しは scripts/judge-basis-score.ts） */
  judge_basis?: import("@/app/lib/brain-judge-basis").JudgeBasis;
  /** 2026-11-15 作業員L: 判断の根拠のメモの記録だけの形（BRAIN_JUDGE_BASIS=shadow の時だけ）。読む側（文の統括・配分・指示書）は読まない＝道と下書きは off と同じ。digest.jbr に短く残す */
  judge_basis_rec?: import("@/app/lib/brain-judge-basis").JudgeBasis;
  /** 2026-11-12 作業員10（案A）: 潜在の4欄（takeuchi-seven-read の LatentFour）・BRAIN_SEVEN_FIELDS=on の時だけ */
  /** 2026-11-12 作業員16（案1）: 今の番と後の番を分ける欄・BRAIN_NOW_LATER_FIRST=on の時だけ（記録だけ・判断は aix/turn_contract のまま） */
  now_vs_later?: NowVsLater;
  /** 2026-11-12 作業員16: ブレインに渡した確かめる順番の型（CHECK_ORDER_GUIDE=on の時だけ・記録だけ） */
  check_order_guide?: { type: string; steps: string[] };
  /** 2026-11-13 作業員16: お客様の言葉が指す物（ref-resolve・REF_RESOLVE=on|shadow の時だけ・道の前の材料） */
  ref_resolve?: RefResolve & { digest: string | null; handoff: RefHandoffReason[] };
  /** 2026-11-12 作業員16（案2）: 一通の読みの候補・BRAIN_READ_CANDIDATES=on の時だけ（記録だけ・判断は aix/turn_contract のまま） */
  read_candidates?: ReadCandidates;
  /** 2026-11-13 作業員16: 選んだ読みの受け渡し（BRAIN_READ_CANDIDATES=shadow の時だけ・記録だけ） */
  read_handoff?: import("@/app/lib/brain-read-candidates").ReadingHandoff;
  /** 2026-11-13 作業員16: 潜在の5段（LATENT_FIVE=on の時だけ） */
  latent_five?: LatentFive;
  /** 2026-12-08 作業員L 2代目: 検索の形のブレインの出力そのまま（SEARCH_MODE_BRAIN=on の時だけ・受け取りと保存は analyzeConversation の後で） */
  search_mode_brain?: unknown;
  aix_missing?: unknown;
  /** 同: 受け取って保存した検索の形（search-mode-brain.recordBrainSearchMode） */
  search_mode?: unknown;
  /** 2026-12-09 作業員C: こだわりの地図のブレインの出力そのまま（PREF_MAP_BRAIN=on の時だけ）と、受け取った結果の数（pref-map-brain.recordBrainPrefMap） */
  pref_map_brain?: unknown;
  pref_map?: unknown;
  /** 同: 潜在の下の種類（latent-subkinds・使う事実の口つき・concern が空でも立つ候補） */
  latent_five_sub?: { id: string; top: string; factSource: string | null; phraseKind: string; from: string };
  /** 2026-11-15 作業員K: 潜在の下の種類の記録だけ（LATENT_SUBKINDS=on・LATENT_FIVE が off の時）。文の統括は読まない名前（latent_five_sub と分ける＝文と判断は変えない） */
  latent_subkind_record?: { id: string; top: string; factSource: string | null; phraseKind: string; from: string };
  /** 同: こちらの直前の送信の部分ごとの受け取られ方と刺さり・BRAIN_OUR_SEND_UPTAKE=on の時だけ（記録だけ・文の統括が HOOK_TO_COMPOSE で読む） */
  our_send_uptake?: OurSendUptakeRow[];
  /** 2026-11-12 作業員22: 判断の順番の型の手がかりに使う今の一通の場面（CHECK_ORDER_TABLE=shadow|on の時だけ・記録だけ） */
  check_order_scene?: string;
  /** 2026-11-12 作業員22: 判断の順番の型の id（check-order.ts・先頭の候補）と候補・手がかり（check-order-wire.ts・記録だけ・道は変えない） */
  check_order_type?: string;
  check_order?: import("@/app/lib/check-order-wire").CheckOrderRecord;
  /** 2026-11-12 作業員22: 統括の指示書の入力と指示書（CONDUCTOR_BRIEF=shadow の時だけ・記録だけ） */
  conductor_brief_inputs?: import("@/app/lib/conductor-brief").BriefInputs;
  conductor_brief?: import("@/app/lib/conductor-brief").ConductorBrief;
  /** 2026-11-15 作業員I（統括の土台③）: 気持ち・状況の表の入力（見積の数・内覧の段階）と判断（FEELING_CONDUCTOR_TABLE=shadow|on の時だけ） */
  feeling_situation_inputs?: import("@/app/lib/feeling-conductor-table").FeelingSituationInput;
  feeling_conductor?: import("@/app/lib/feeling-conductor-table").FeelingDecision;
  feeling_aix_order?: import("@/app/lib/feeling-aix-tool").AixToolOrder[];
  /** 2026-11-12 作業員22: 判断の根拠のメモの次の行き先・答えられるのに約束にした印（BRAIN_JUDGE_BASIS_NEXT・文の統括へ plan） */
  judge_next?: import("@/app/lib/brain-judge-basis").JudgeNext;
  /** 同: 今の番に押す AIX（this_turn=deliver の時だけ aix・他は null）。物差しが今と後を分けて数えるため */
  aix_now?: string | null;
  latent_read?: import("@/app/lib/takeuchi-seven-read").LatentFour;             // 2026-11-11 作業員14: 話題ごと（弱い所 578）・TURN_READ_TOPICS=on の時だけ
  turn_focus?: TurnFocus;                // 2026-11-11 作業員14: 組み合わせた理解（主・従）・TURN_READ_FOCUS=on の時だけ
  turn_read?: TurnRead;                  // 2026-11-11 作業員14: 対象×意図×気持ち×直前の誘導への答え（TURN_READ=on の時だけ・app/lib/turn-read.ts）
  latent_intent?: string | null;         // 送信動機・潜在意識の自由記述（なぜ今送ってきたか・表面の裏の不安/期待。20〜50字・根拠なければnull）
  // 2026-09-09 Fable5 往復文脈: 最新メッセージで顧客が提案物件に述べた懸念（topic=階数/広さ/費用/審査 等・object=顧客の語）。
  // reply-context.ts mergeBrainEvidence / classifyCustomerResponse の補助証拠（fresh のみ）。JSONB のため migrate 不要
  customer_concern?: { topic: string; object: string } | null;
  customer_concern_detail?: import("@/app/lib/concern-subtopic").ConcernDetail; // 2026-11-13 作業員1: 懸念の下の段・号室（BRAIN_CONCERN_SUBTOPIC=on）
  // 鮮度ゲート基準: この分析が見た最新顧客メッセージの created_at。
  // generate-reply 側で「analyzed_msg_ts >= 最新顧客メッセージ」なら T1（fresh）、古ければ T2（stale）判定に使う
  analyzed_msg_ts?: string | null;
  // 直近AIXボタン履歴（最新→旧順・generate-reply RAG文脈強化用）
  last_aix_history?: string | null;
  // 2026-09-09 Fable5 行動台帳（action-ledger.ts buildActionLedger の要約・facts。JSONB のため migrate-schema 不要）
  action_ledger?: {
    summary: string;
    facts: { propertiesSentCount: number; estimateSent: boolean; pickupPromisedUnfulfilled: boolean; lastStaffEntry: { kind: string; status: string } | null;
      /** 2026-11-13 作業員C: 組の表の手がかり（約束が2つ開いている）用 */ estimatePromisedUnfulfilled?: boolean; confirmationPromisedUnfulfilled?: boolean };
  } | null;
  // 2026-09-18 竹内（𝒮 さん事例）「今の状況はブレインが分かっているんやから、それと AIX のところリンクさせて…」
  //   お送りした物件の退去予定・内覧可否をブレインの判断として持つ（JSONB のため migrate-schema 不要）。
  //   AIX（物件オススメ）・テンプレート生成が property-send-state 経由でこれを読み、締めを内覧誘導／申込誘導に決める
  property_state?: { notViewable: boolean; vacancyDate: string | null; viewableFrom: string | null } | null;
  // 2026-10-07 竹内（R・チンシャン）訴求のタイミング（app/lib/appeal-timing.ts）。JSONB のため migrate-schema 不要
  appeal_timing?: { kind: "apply" | "viewing" | "none"; level: "must" | "suggest" | "avoid"; reason: string } | null;
  // ── analyzeConversation → analyzeAndSaveBrainMeta 内部伝搬フィールド ──
  // SOURCE_ACCEPT_RATE 品質ゲートで finalAix が null 化された事実のフラグ。
  // conversation_direction 更新側で detectSignalBasedAixFallback の再実行をスキップし、
  // 抑制済み低品質アクションが suggested_aix_button に復活するバイパス経路を塞ぐ。
  // ※ 初回接触 null 化・そもそも提案なし等の他の null 理由とは明確に区別する（正当な direction 補完は殺さない）
  aix_suppressed_by_accept_rate?: boolean;
  // analyzeConversation 内で detectSignalBasedAixFallback を実行済みか＋その結果（ゲート適用前の値）。
  // direction 更新側の二重実行（6本のDBクエリ×2）を回避するための持ち回り。
  signal_aix_ran?: boolean;
  signal_aix_result?: string | null;
  // 2026-09-12 段2: 判断の出どころ（'llm' / 'correction:*' / 'signal:*' / 'signal:scene_S2|S3|S5' / 'guard:*'）と
  // 今回の顧客発言の場面の証拠（aix-scene-evidence の要約）。brain_decision_logs と cron/brain-aix-eval が読む
  decision_source?: string | null;
  /** 3巡目（10/07）: AIX を外した番の出どころ（記録用・brain_decision_logs には no_aix: を付けて残す） */
  decision_source_no_aix?: string;
  /** 2026-11-06（試験の本質の採点・統括役）: 送れる物件の候補があったか（pickupReadyMaterialLine の材料と同じ値・null は見ていない）。記録だけ */
  pickup_ready?: boolean | null;
  /** 2026-12-01 作業員A（D の見つけ）: 竹内さんの考え方の本（BRAIN_OWNER_BOOK）で引いて材料に入れたカードの id8。記録だけ */
  owner_book_cards?: string[];
  /** 2026-10-13（ブレインの使い残し 4）: 下げた上書き（override-demote.ts）。f=家族・would=規則の答え・brain=ブレインの判断 */
  demoted_overrides?: Array<{ f: string; src: string; would: string | null; brain: string | null }>;
  // 2026-09-12 竹内方針「条件がきたら AIX に連動して自動で物件検索」: 真の初回（スタッフ未返信）でお客様が条件を送ってきた時、
  //   初回例外で action/reply_mode は出さない（初回の挨拶下書きを優先）が、物件ピックアップが必要という判断はここに残す。
  //   aix-action-items.syncAixActionItem が読み、AIX要対応（物件ピックアップした）と AIX モードの自動検索を起こす
  // 2026-09-23 課題③: 物件の画像／URL の指名（S1 property_nomination）は property_check_result（募集状況の確認）。app/lib/first-contact-pickup.ts
  first_contact_pickup?: FirstContactPickup;
  /** 2026-10-02 ⑫: 2段の場面（約束の返信）にした時の種類（pickup/check/estimate）。auto-reply-policy ⑥-4 が約束の無い下書きを止める */
  two_stage?: string;
  /** 2026-10-02 ⑫: 家賃の相場の材料（area-rent-server.customerAreaAndRent・お客様が相場を聞いた番だけ）。sentences＝お客様に送れる文（スタッフの実際の型）・facts＝事実 */
  rent_market?: { area: string | null; facts: string[]; sentences: string[]; budgetSentence?: string | null; ageTendency?: "old" | "new" | null };
  // 2026-09-23 竹内（あっぴ事例）: 未履行の物件ピックアップ宣言が残っている（今回の発言に AIX が要らなくても仕事は残っている）。
  //   aix-action-items.syncAixActionItem がこれを見て brain_no_aix の取り下げを止める（pending を維持する）
  pending_pickup?: boolean; /** 2026-12-18 作業員W1（AIX_ITEM_KEEP_PENDING_CHECK）: 行動台帳の確認の約束済み・未報告（申込以降は付けない）。要対応の【物件確認した】を閉じない材料 */ pending_check?: boolean;
  // 2026-09-23: 入口（返信の方向）から落とした していない約束（家賃交渉）。digest.drop に残す
  dropped_direction?: string | null;
  scene_evidence?: { scene: string; candidate: string; check_pattern: string | null; reason: string; property_by: string | null } | null;
  // LLMの行動選択理由（≤30字）
  reason?: string | null;
  // ai_summary_jsonからの勝ちパターン
  winning_pattern?: string | null;
  // ai_summary_jsonからの感情状態
  customer_emotion?: string | null;
  // 2026-10-09 今回の発言の層が読んだお客様の状態（customer-mindset）。customer_emotion はここから作る（審査・先に取られる不安は「(前向き)」付き）
  customer_mindset?: CustomerMindset | null;
  // 購買シグナル強度（none=一般質問 / soft=1件具体確認 / strong=異カテゴリ2件以上 / peak=申込直前最強）
  // peak は「質問件数」ではなく「発言の質」で判定する。申込許可伺い・物件名指し確定・金額の復唱・
  // 手続き/審査プロセスの具体質問は単独1件でも peak（成約データ分析で判明した盲点シグナル）。
  purchase_signal_level?: "none" | "soft" | "strong" | "peak" | null;
  // M4: 押す／待つの局面軸。purchase_signal_level が「熱量→もっと押す」の一方向しか制御できないため、
  // 「押してはいけない局面」を独立軸で持つ。generate-reply の purchase_signal_level ブロックを
  // "wait" のときゲート（丸ごとスキップ）する。message-local判定のため前回値は引き継がない。
  // "wait"=強推し直後の待ちフェーズ・ネガ文脈直後 / "push"=高熱かつ顧客が迷っている / null=通常
  engagement_stance?: "push" | "wait" | null;
  human_type_label?: string | null;  // 顧客タイプ（winning_patternsのRAGヒット上位から取得。prevMetaで引き継ぎ）
} | null;

// Canonical mapping from AIX action key → staff guidance note
// Keys must match AIX_ACTION_META keys in page.tsx
// 2026-08 AIXボタン種別アナウンス改善: generate-reply の AIX_ACTION_NOTES との二重管理を解消し、
// aix-taxonomy.ts の AIX_STAFF_NOTES を単一ソースとして共有する（文言乖離の構造的防止）。
// ※ STATUS_MEANING にも会話ステータスとして property_search が存在するが、これは意図的な同名
//   （ステータス=条件ヒアリング段階 / アクション=拡張ツールでの物件検索実行）。混同注意。
//   page.tsx の AIX_ACTION_META には同キー追加済み（「物件を探す」・2026-08確認）。
const AIX_BRAIN_NOTES: Record<string, string> = AIX_STAFF_NOTES;

// Case1対策: 顧客が物件条件を能動的に問い合わせた局面（「〜はありますか」「広め」「間取り」
// 「ダブルベッド」「〇LDK」等）の検出用。この局面の正解は property_send
// （まず探す旨を顧客に伝える → 検索 → ピックアップ送付）であり、
// property_search（スタッフ内向きの検索指示のみ・顧客向けアクションなし）ではない。
// detectSignalBasedAixFallback の信号6.5 と analyzeConversation の finalAix 矯正の両方で使用する。
// ※ generate-reply の newConditionRequestNote（T2/T3決定論フォールバック）とも共有するため export（二重定義禁止）
export const PROPERTY_CONDITION_INQUIRY_RE =
  /あります(か|でしょうか)|ありません(か|でしょうか)|ないか|お?部屋.{0,6}(探し|紹介)|物件.{0,6}(探し|紹介)|探して(ほしい|もらえ|ください|いただ)|広め|広い(お?部屋|物件)|間取り|ベッ[ドト]|[0-9０-９][SLDKR]{1,3}|ワンルーム|バス.?トイレ別|ペット可|駐車場|ガレージ|駅.{0,10}(徒歩|近く?|大丈夫)|家賃.{0,4}万|でも大丈夫/;

// 5品質ルール決定論ゲート用定数（analyzeConversation の return 直前で使用）
// recommended_tone の許可値ホワイトリスト（template_hint の TEMPLATE_HINT_ALLOWED_LABELS と同型のフェイルクローズ）
const TONE_ALLOWED = ["共感的", "テキパキ", "慎重", "明るく前向き", "普通"] as const;
// ルール②: 顧客の最終メッセージに費用質問が含まれるかの判定
// 2026-09-23 S7 の実測（A2「予算オーバー…割引頑張って」）: 費用の不満・割引の依頼を費用の質問と見ず avoid_topics に「初期費用」が入り、
//   本当の答え「初期費用は最大限割引済み」が書けず「管理会社に交渉」の創作に逃げた。実送信の同場面は「初期費用を最大限割引・抑える」が 50%。
//   割引の依頼形・予算オーバー・安くなったら を足す（費用の話をしているのに費用を禁止しない）。
const COST_QUESTION_RE = /見積|初期費用|総額|いくら|幾ら|費用|金額|割引(?:頑張|お願い|でき|出来|して)|予算オーバー|安くな(?:ったら|れば|りま)|安く(?:でき|出来|して)/;
// ルール③: 顧客を急かす危機感・緊急表現の判定。
// 「すぐ」は「すぐお調べします」等スタッフ自身の行動表現で誤検知するため含めない
export const URGENCY_EXPRESSION_RE = /今なら|今しか|お早め|早い者勝ち|先着|残り\s*[0-9０-９一二三四五]+\s*[件室部戸]|あと\s*[0-9０-９一二三四五]+\s*[件室戸]|埋まって(?:しま|る|い)|なくなる前/;

// Maps raw DB conversation status to a Japanese meaning string injected into the Haiku prompt
const STATUS_MEANING: Record<string, string> = {
  first_reply:             "完全初回（はじめてのお客様・挨拶必須）",
  hearing:                 "条件ヒアリング段階（物件未提案・条件確認中）",
  condition_hearing:       "条件ヒアリング段階（物件未提案・条件確認中）",
  property_search:         "条件ヒアリング段階（物件未提案・条件確認中）",
  proposing:               BRAIN_RULES_678_FACTS_ON ? STAGE_PROPOSING_FACTS : "物件提案中（物件を送った後・顧客の反応待ち。顧客が興味・内覧希望を示すまで内覧提案はしない）",
  property_recommendation: BRAIN_RULES_678_FACTS_ON ? STAGE_PROPOSING_FACTS : "物件提案中（物件を送った後・顧客の反応待ち。顧客が興味・内覧希望を示すまで内覧提案はしない）",
  viewing:                 "物件提案中（内覧調整段階）",
  estimate_request:        "物件提案中（見積書依頼段階）",
  availability_check:      "物件提案中（空室確認段階）",
  applying:                "申込・審査中（クロージング段階）",
  application:             "申込・審査中（申込書類収集段階）",
  screening:               "申込・審査中（審査進行中）",
  contract:                "契約済み（成約完了）",
  approved:                "審査通過済み（入居待ち・鍵渡し前）",
};

// RAG化 Phase1: フェーズ→AIXアクション候補マップ（値は AIX_BRAIN_NOTES のキーのみ使用）。
// 前回brain分析のフェーズ（conversation_direction.current_phase）から「今回の局面で関係しそうな
// アクション」を事前に絞り、ai_prompt_rules のアクション連動ルール取得（.in("action_type", ...)）に使う。
// フェーズ遷移直後の1回は旧フェーズ基準で動くため、隣接フェーズのアクションを重複して持たせて実害を最小化
// （例: proposing に viewing_invite を含める）。
const PHASE_ACTION_CANDIDATES: Record<string, string[]> = {
  // phone_call（電話をかける）は全フェーズ: お客様が電話で話したいと言うのは段階に関係ない（2026-09-15 竹内・H 事例）
  hearing:   ["condition_hearing", "property_search", "property_send", "followup_revive", "phone_call"],
  proposing: ["property_send", "property_recommendation", "property_search", "acknowledge_check", "property_check_result", "estimate_sheet", "cost_explain", "cost_breakdown", "viewing_invite", "followup_revive", "phone_call", "guarantor_info"],
  // 2026-09-27: 会話の方向の段階を段階（customer-state で補正）から決めるようになり、内覧の調整中〜内覧後の会話がここに来る（旧は戦略の文の語で proposing/applying に散っていた）。
  //   内覧後の申込（application_push）・内覧予定のお部屋の確認や内覧後の別のお部屋（property_check_result / property_send）のルールを落とさないよう足した
  viewing:   ["viewing_invite", "meeting_place", "greeting_viewing", "estimate_sheet", "cost_explain", "cost_breakdown", "phone_call", "guarantor_info", "application_push", "property_check_result", "property_send"],
  applying:  ["application_push", "estimate_sheet", "cost_explain", "cost_breakdown", "acknowledge_check", "phone_call", "guarantor_info"],
};

// convStatus → フェーズの粗い写像（前回フェーズが無い場合のフォールバック）。
// キーは STATUS_MEANING と同一集合（contract / approved / closed_* は BRAIN_SKIP_STATUSES のため到達しない）。
// 未知ステータス・NULL は phaseEstimate=null → 全AIXアクションにフォールバック（取りこぼしゼロ側に倒す）
const STATUS_TO_PHASE: Record<string, string> = {
  first_reply:             "hearing",
  hearing:                 "hearing",
  condition_hearing:       "hearing",
  property_search:         "hearing",
  proposing:               "proposing",
  property_recommendation: "proposing",
  estimate_request:        "proposing",
  availability_check:      "proposing",
  viewing:                 "viewing",
  applying:                "applying",
  application:             "applying",
  screening:               "applying",
};

// Concise AIX capability summary injected into Haiku prompts for action/template reasoning
const AIX_CAPABILITY_MAP = applyEstimatePromiseFirstMap(applyPromptRules1113(applyPromptRules1112(`
【AIXボタン能力マップ】
- viewing_invite: 内覧日程の候補をLINEで提案するメッセージを生成（顧客メッセージに内覧・内見・見学・見に行く等の希望表現があれば選ぶ）
- property_send: 物件ピックアップのカバーメッセージを生成（物件URL送信時）→ 複数件ピックアップ後は必ず1〜2分以内（実測38秒／58秒）に「物件ピックアップ紹介（後続）」を、駅指定・条件外れ告知ありなら「駅周辺物件ピックアップ（後続）」（実測1分33秒）をAI最適化して自発送信する
- cost_explain: 費用の安さの説明を生成（仕組み＝オーナー様からの広告料をお客様に還元。仲介手数料はスモラ＝一律2,980円／イエヤス・ギガ＝0円。＋この物件の具体額＝貸主から〇〇円頂き〇〇円を還元。金額はスタッフ入力のみ・金額なしの「仕組みを説明」も可）
- cost_breakdown: 初期費用の中身の説明を生成（スタッフが貼り付けた御見積書の画像を読み取り、含まれる項目・合計・家賃だけで入居できるか・日割家賃の扱いを1通で答える。金額は御見積書の数字のみ）
- phone_call: 「電話をかける」ボタン（LINEコール・お客様がボタンから公式LINEに電話できる）と案内文を送る。電話の後のまとめはスタッフが AIX【電話終了後】で送る（ブレインは選ばない）
- guarantor_info: 物件ごとの保証会社名と種類（独立系＝審査基準が緩い／信販系／信用系）を一覧で案内し、かぶっていない保証会社の並行審査を勧める（会社名・種類はスタッフ入力のみ）。お客様が保証会社そのもの（どこか・緩いか・種類）を尋ねた時、**その物件の資料に保証会社名が無い時だけ**選ぶ（10/08 竹内さん: 資料に書いてあれば返信で答える＝【📄 お客様が聞いた契約条件】に記載ありと出ている時は aix: null）。AIX の番の本文は「保証会社確認させて頂きます」の受付だけで、会社名・通りやすさを本文に書かない
- estimate_sheet: 見積書を読み取り自動計算+カバーメッセージ生成。見積書の後は申込へ進めない（2026-09-12 竹内）。スタッフの実際は見積送付に「お気に召されたお部屋ご都合よろしいお日にちにご案内させて頂きます」と内覧のご案内を添える形が中心で、見積書の次に申込へを押したのは185件中18件（10%）。次の一手はお客様の反応（内覧希望・検討・懸念・別物件）を見て決める
- application_push: 申込クロージングメッセージ（①申込時フォーマット本体）を生成 → 送信直後（実測32秒〜4分48秒）に「②申込時フォーマット（続き）」を一字一句そのまま自発送信する（AI最適化禁止）
- condition_hearing: 条件ヒアリングのフォーム（8項目そのまま・お客様からもらっている条件は項目に書き入れる）を送る。まだ物件を送っていないのに条件（エリア＋家賃）がそろっていない時は property_send ではなくこれ。エリアと家賃の両方が分かっていれば選ばない（property_send）（2026-10-02 竹内）
- acknowledge_check: 御見積書を送った後にお客様が「更に安くならないか」と聞いた時だけ（初期費用を更に割引できるか＝代表確認）。お客様あてに「弊社代表に更に割引可能か確認させて頂きます」をピッカー 代表確認（初期費用）で送り、結果は 確認した→代表に確認した で送る（10/08 竹内さん・実送信6回は全部この形）。物件の募集状況の確認には選ばない（確認の約束は返信＝2段）。御見積書の前の「安くなりますか」は estimate_sheet
- followup_revive: 追客・再接触メッセージを生成
- property_check_result: 空室確認結果の報告文を生成（「物件確認した」）→ 2番手での申込が可能と判明した場合は+1分30秒で「（2番手・申込）」を顧客名の置換のみで自発送信する。【室内写真】お客様が室内の写真・動画・室内イメージURL を頼んだ（「室内の写真ありますか」「これ室内写真欲しいです」「お部屋の画像ありますでしょうか」「内見の動画欲しいです」「URLとかありますでしょうか」）→ check_pattern=interior_photo（AIX【物件確認した】→「室内写真を確認した」ピッカー。スタッフが手元の写真・室内イメージURL を物件名とあわせて送る。AI は使わない・本文は受付の一文だけ）。【重要】フリーレント可否・礼金/初期費用の交渉結果・ペット可否・駐車場有無・設備有無など管理会社に確認した結果はすべてこのボタンの「管理会社に確認した」サブパターンで報告する。acknowledge_check で確認を依頼した後に管理会社から回答が届いたら必ず property_check_result を選ぶこと。confirm前に結果を捏造してはいけない。【誤選択防止】顧客が「駐車場付きのお部屋がないか」「駐車場付きで探してほしい」等と言っている場合は property_check_result ではなく property_send を選ぶ（これは現在提案中の物件の設備確認ではなく、新しい設備条件での物件探しの依頼 = equip_add）
- property_recommendation: スタッフが選んだ1件の物件資料の画像から🌟の紹介文を作る（ピッカー＝初回・1件訴求／新着・1件訴求／送った中から・1件訴求／条件広げ・1件訴求／代替・1件訴求／現状伝えて・1件訴求）。物件ピックアップした の直後に1件を推す時・新着が1件出た時（追客）にスタッフが自分から押すのが中心で、お客様の発言への答えとして選ぶ事は少ない（10/08 点検: 旧の「押下後に感情的フォロー・実測1分22秒」の説明は古い）
- meeting_place: 内覧の待ち合わせ場所案内を生成
- greeting_viewing: 内覧前後の挨拶メッセージを生成。内覧前（当日）の挨拶はお客様が内覧を忘れない・確実に来てもらうための確認（10/08 竹内さん「忘れないため」）＝確定した内覧の当日でまだ当日の挨拶を送っていなければ候補。内覧の後のお礼も AIX（内覧後）
- zenryoku_support: 条件で探したが今は条件に合うお部屋が見つからなかった時（スタッフが探した結果）に、全域から探した旨と新着が出次第お送りする約束を1通で作る（10/08 竹内さん「進めて良い」）。送れる物件がある時は property_send
- property_search: お客さんの条件に合う物件を拡張ツールで検索する（適用条件: 最終物件送付から7日以上経過、または送付件数0件。next_steps例:「リアプロ/itandiでエリア×間取りを検索」「家賃上限以下・駅徒歩条件で絞り込み」「検索結果から送付済み物件を除いて候補をピックアップ」）※顧客が今まさに条件を尋ねてきた場合（「〜はありますか」「広めがいい」等）は property_search ではなく property_send を選ぶこと。※弊社TikTok/Instagram等のSNS動画で見た物件に問い合わせてきた場合、内覧希望があればviewing_invite、物件を探している段階ならproperty_searchを選ぶ（弊社TikTok掲載物件は40㎡以上・家賃15万円以上が中心のため、顧客の予算・条件に合わない場合は別エリア・条件での代替提案をnext_stepsに含める）

【aixキー選択の使いどころ基準（迷ったらここを優先）】
- estimate_sheet: 申込到達会話で最も効果実績が高いボタン（applying_pattern の most_effective 最多）。見積書画像が届いた／顧客が物件画像だけを送ってきた（テキストなし・スクショのみ）／顧客が特定物件を気に入った（かつ新条件指定なし${sentReactionInviteOn() ? "・こちらが送った束の中の物件への「気になります」だけの番は除く＝返信で内覧に誘う" : ""}）／初期費用・総額を質問してきた時点で迷わず選ぶ（御見積書がまだ無い時は、コードが「御見積書を作成しお送りさせて頂きます」の約束の返信に変える＝2段。aix は estimate_sheet のままでよい・10/08 点検）
  【重要例外】顧客が同時に路線・駅名・家賃上限・徒歩分数・間取り・広さ等の新しい検索条件を示している場合は、気に入り表現があっても estimate_sheet を選ばない → property_send が正しい（条件変更が主題のサイン）。「家賃は〜万まで」という家賃予算の表明は「初期費用・総額の話題」ではない（家賃予算 ≠ 初期費用）。「○○がいい感じ」+「環状線のみで調べてほしい」「9万以下で探してほしい」等の組み合わせは常に property_send。
- 【お客様が自分で見つけた物件】顧客がポータルの物件URL（SUUMO 等）・物件の画像を送って「ここはどうでしょうか」「気になってます」「空いてますか」と聞いた時は property_check_result（スタッフが管理会社に募集状況・条件を確認し、その結果を AIX【物件確認した】で送る。最大限割引の御見積書を同封することが多い。確認の結果が出る前の今の番は、コードが「募集状況確認＋最大限割引の御見積書をお送りします」の約束の返信に変える＝2段・10/07 竹内さん）。初期費用・見積を聞かれていれば estimate_sheet。acknowledge_check は管理会社宛ての確認依頼の文を作るボタンで、この場面では押されていない（実送信: URL を送ってきた後の最初の AIX 131回のうち 物件確認した 109・見積書送る 21・確認します 0。2026-10-01 竹内・和樹事例）。以前の「新着をピックアップしてお送りする」約束が未履行でも、お客様の物件の確認が先（同じ場面の31回中30回）
- acknowledge_check: 管理会社への確認依頼の文を作る（お客様宛てではない）。物件の問い合わせ（お客様の持ち込み物件・URL・物件の画像・物件名＋空き／募集状況の質問）の次の一手には選ばない → いきなり property_check_result（2026-10-01 竹内「確認します あまり使わないので、いきなり物件確認したで大丈夫」。実送信150日: 確認しますの押下は全体で6回・あなたが確認しますを出した後にスタッフが押したのは 物件確認した 14・見積書送る 7・確認します 0）。確認前に内覧・申込の話へ進めない ※画像のみ送信（テキストなし）の場合は acknowledge_check ではなく estimate_sheet を選ぶこと ※スタッフが既にお客様へ「募集状況確認させて頂きます」と伝えていて結果をまだ報告していない時は acknowledge_check ではなく property_check_result（その後のお客様の返事が了承・スタンプだけでも同じ。2026-09-12 竹内・Sさん事例。確認の約束の後に押された AIX に acknowledge_check は0件）
- 【AIX なし】顧客が「何件か気になる物件送ってもいいですか」「送りますね」等、これから自分で物件を送る予告をしただけの時は、どの AIX も選ばない（aix:null）。物件が届いてから募集状況確認・御見積書（property_check_result / estimate_sheet）。返信は「いつでもお送りください＋お送り頂き次第募集状況確認し御見積書とあわせてご連絡」（2026-09-12 竹内）
- 【AIX なし・同じ流れ】顧客が「他社で内覧した・見つけた・気に入った物件があって、初期費用がどれくらいか知りたい」「調べて頂きたい物件がある」と、手元の物件の見積・確認を頼んだがまだ物件（URL・画像）を送っていない時も同じ（aix:null・estimate_sheet にしない。見積る物件がまだ無い）。reply_direction は「お気に召されたお部屋を送って頂けたら最大限割引した初期費用の御見積書を作成してお送りする」。物件が届いたら募集状況確認＋最大限割引した初期費用の御見積書。文中の「内覧した」は他社での過去の内覧で、内覧希望ではない（2026-09-12 竹内・この事例）
- estimate_sheet（見積書を送った後の総額・追加分の確認）: 顧客が「日割り家賃無しで284,500円になる感じですか？」「猫がいるのでプラス67000になりますか？」「追加でかかる費用はありますか？」と総額や追加分（ペット敷金・火災保険等）を確かめた時は、追加分を反映した御見積書を送り直して見て確認して頂く（estimate_sheet）。見積書の再送を避けない。本文で総額を計算・断言しない（「〜円でお間違いございません」は書かない）（2026-09-12 竹内・この事例）
- estimate_sheet（【主のお部屋への見積もりの依頼】）: 【お客様の今の状況】の主のお部屋が**こちらが送ったお部屋**で、お客様が見積もり・初期費用の金額を頼んだ（「〇〇いいですね」→「見積もりお願いできますか」「こちらの初期費用いくらですか」）→ estimate_sheet。物件確認した（募集状況の確認）を先に挟まない（実送信52件中 見積書送る47・物件確認した＋御見積書同封2・物件確認のみ1）。お客様が持ち込んだお部屋（URL・画像）は従来どおり募集状況の確認＋御見積書／物件が決まっていない費用の質問は AIX なし／同じ連投で空き状況・内覧も聞かれた時はその判断に任せる（物件確認した＋御見積書同封は両方に1通で答えられる）（2026-09-27 竹内・YUMA 事例）
- cost_explain: 顧客が費用の安さを不審に思っている・安い理由を聞いた時（「仲介手数料無しで大丈夫でしょうか？」「安いのには何か理由があるのでしょうか？」「なぜここまで安くできるのですか？」「他社だと38万円だったのですが本当に高くならないですか？」）。見積書は送付済みなので estimate_sheet にしない（2026-09-12 竹内・この事例）。値引きの相談（「もう少し安くなりませんか」「これ以上抑えられますか」）・金額の質問（「初期費用いくらですか」）は cost_explain ではない。広告の金額で合っているかの確かめ（「初期費用2980円でしょうか？」＝送った物件の初期費用を聞いている）も cost_explain ではなく、送った物件があれば estimate_sheet（10/09 試験 q084・竹内さんは送った物件の御見積書）
- cost_breakdown: 物件を送った後・御見積書を送った後に、顧客が初期費用の中身を聞いた時（「家賃だけ払ったら住めるんですか？」「家賃と管理費を先に振り込んだら住めるってことですか？」「初期費用に何が含まれますか？」「火災保険は初期費用とは別ですか？」「鍵交換代とかも上乗せされますよね」）。本文で「敷金礼金等含む総額となり家賃のみでは入居出来ない」等と中身を説明しない（その物件の敷金・礼金は0円かもしれない＝御見積書を見て答える）（2026-09-15 竹内・この事例）。境界: 「家賃込みの価格ですか」「〇月分の家賃は初期費用に含まれていますか」と家賃込みかだけを聞いた時は AIX なし（本文で「初期費用は翌月分の前家賃込み」と答える・2026-10-01 竹内「家賃込みだけの部分ならAIXじゃなくて自動返信からでも大丈夫」・実送信は手打ちの返信）／金額だけの質問・見積の依頼（「いくらですか」「内訳を送ってください」）は estimate_sheet／見積書の後の総額・追加分の確認（「〜円になる感じですか？」）は estimate_sheet／安さへの不安は cost_explain／物件が1件も無い時の一般的な質問は AIX なし
- phone_call: 顧客がこちらと電話で話したい時（「ご相談があるのですがお電話では無理でしょうか？」「電話いける時間ありますか？」「1度お電話いただけませんか？」「物件の事で聞きたい事がありますのでお手隙の際電話いけますか？」）。他の話題が同じ発言にあっても電話の依頼を先に受ける。本文で電話番号・「こちらからお電話します」「〇時にお電話します」を作らない（2026-09-15 竹内・H 事例）。境界: 電話番号の質問・管理会社等から電話があった報告・他所への電話の相談・「電話は大丈夫です」は phone_call ではない
- property_check_result: 未完了タスクに「物件確認（空室確認）」があり管理会社から回答が届いた時。物件確認（acknowledge_check / property_check_result）はお客様から確認の依頼（物件URL・物件画像・物件名＋空き/入居日/審査の質問）があった時だけ。こちらが物件を送った・見積書を送っただけの時は選ばない（2026-09-12 竹内）
- followup_revive: 【時間情報】の最終顧客メッセージが3日以上前で、予約送信済みメッセージが無い時
- property_search: 【物件検索統括】の物件検索推奨度が★★★（7日以上送付なし or 送付0件）の時
- application_push: 内覧完了後に顧客が前向きな時、または顧客が自分から申込の意思を示した時${applyIntentFormStateOn() ? "（【申込の情報】が「届いている」番は除く＝前の情報でお申込みするので返信で受ける・竹内さん 5/5）" : ""}。審査不安の「解消」を先回りする場面でも有効（申込確定の言質は不要）。見積送付後の「ありがとうございます」「いいですね」等の前向き反応だけでは選ばない（内覧のご案内が先＝viewing_invite。黄金フロー順）
- viewing_invite（内覧日調整を送った後）: 顧客が「それ以外だと何日」「土日は可能ですか」「他の日程は」等、別の日程を尋ねたら viewing_invite（候補日時は AIX で送る。本文で日程を手打ちしない）。具体的な日時を指定して依頼したら meeting_place（2026-09-12 竹内）
- viewing_invite / meeting_place / greeting_viewing: 【内覧履歴・予定】を必ず見る。日程未確定→viewing_invite / 日と開始時刻が決まった（待ち合わせ場所は未送信）→meeting_place / 待ち合わせ場所を送信済み（＝内覧確定・未来）→もう一度は選ばない（日時・場所の変更を頼まれた時だけ）/ 当日・完了後→greeting_viewing。【内覧の流れ】の段がある時はその段階を正とする ※viewing_invite は顧客メッセージに内覧希望が示された場合に選ぶ。「内覧行きたいらしいですが」「内覧可能ですか」「見に行きたい」等の間接・伝聞・打診表現も内覧希望として viewing_invite を選ぶこと。スタッフが物件を送った後に顧客が内覧・内見・見学・見に行く等のキーワードで反応した場合も viewing_invite。ただしスタッフが送った物件情報内の「〇月〇日以降内覧可能」「内覧可」等の文言をトリガーにしない（顧客メッセージ内のキーワードのみ対象）。物件送付直後で顧客がまだ反応していない場合は aix:null（何も提案しない）が正解
- 成約の典型順（黄金フロー）: condition_hearing → property_send → property_recommendation → estimate_sheet → viewing_invite → meeting_place → application_push（property_check_result は顧客が物件URLを送ってきた時の割り込みアクションであり順序フローに含めない）
`.trim()))); // 2026-12-26 作業員W1（#1491 ③）: ESTIMATE_PROMISE_FIRST（既定 off）の時だけ estimate_sheet【主のお部屋への見積もりの依頼】の行を約束が先に（off は1字も変えない・estimate-promise-first.test）

// AIX遷移マップはaix_transition_statsテーブルから動的取得（brain関数内で構築）。
// 旧ハードコード AIX_NEXT_ACTION_MAP は2026-08-27にDB化。

// 返信文体・共感フレーズ・条件変更文脈の恒久ルール（generate-reply の同名ルールと同一の単一基準）
// closing_strategy / next_steps / template_hint がこのルールに反する提案を出さないようにするための静的ブロック。
const REPLY_STYLE_RULES = applyPromptRules1112(`
【返信スタイルの恒久ルール（closing_strategy・next_steps の内容もこれに従うこと）】
${BRAIN_OPENER_FREE_ON ? `■ 冒頭（書き出し）
- 書き出しは下の【reply_opener】で決める（竹内さんの実送信の形・場面ごとの率）。挨拶（〇〇さん、お世話になっております！！）はお客様1人につき1日1回（今日こちらが既に送っていれば挨拶なし）
- 完全初回（first_reply）は「〇〇さん、はじめまして😊！！…お部屋探しを担当させて頂きます鈴木と申します！！」` : `■ 冒頭挨拶（許可されるのはこの2つのみ。「お待たせ致しました」は禁止語）
- 「〇〇さん、お世話になっております！！」（標準・迷ったらこれ）
- 「〇〇さん、いつもありがとうございます！！」（継続的なやりとりで感謝が自然な文脈のみ）
- 完全初回（first_reply）のみ「〇〇さん、はじめまして😊！！…お部屋探しを担当させて頂きます鈴木と申します！！」
- 「ありがとうございます」だけを挨拶代わりの書き出しにするのは禁止。「夜分遅くに失礼致します」は返信時は禁止`}

■ 共感フレーズの使い分け（AIが最も間違えるポイント）
- 「全然大丈夫です」→ 使ってOK。顧客が「すみません」「申し訳ない」等と恐縮している場合に使う
- 「全然わがままじゃないですよ」「わがままじゃないです」等『わがまま』を含むフレーズ → 顧客自身が「わがままですみません」等と『わがまま』というワードを使った場合のみ使用可。顧客が言っていない場合は絶対に使わない
- どちらにも当てはまらない場合は共感フレーズを入れず、行動宣言に直行する

■ 条件変更・新条件文脈（顧客が「〇〇の条件の部屋はありますか？」「〇〇でも大丈夫です」「環状線のみで調べてほしい」等の新条件・要望を出した場合）
- 返信の型: 挨拶 →（該当時のみ共感）→ 条件を理解した旨 → 物件ピックアップの行動宣言 → 満足いくお部屋が見つかるまでサポートする旨
- AIXアクション: 必ず property_send（AIX【物件ピックアップした】方向）。estimate_sheet・application_push・condition_hearing は選ばない
- 【特別注意】「○○がいい感じ」等の気に入り表現 + 「環状線のみで」「家賃9万以下で」「徒歩7分以内で広め」等の新条件指定が同一メッセージにある場合 → 条件変更が主題。estimate_sheet は絶対に選ばない（property_send が正）
- 【絶対NG】この場面で申込フォーマット・見積書・ヒアリングフォーム等のフォーマット送付／申込誘導CTAを提案すること。aix・template_hint・next_steps にも申込/見積書系を選ばない（正しくは property_search / property_send 方向）
- 【絶対NG】物件提案中（proposing）にお客様が「初期費用を抑えたい」「もっと安くしたい」等のコスト懸念を出した場面で estimate_sheet を選ぶこと（提案済み物件が刺さっていないサイン。正: property_recommendation / property_search で、より初期費用の安いお部屋を再提案する）
- 【絶対NG】お客様が支払い方法を明示的に質問した／「初期費用を払えない」と言った場合を除き、分割払い・クレジット払い等の支払い方法を提案・言及すること（「初期費用を抑えたい」への回答として分割払いを提案するのは絶対禁止）

■ 募集状況確認の文脈（property_check_result / acknowledge_check フェーズ）
- 該当する場面: 顧客が物件URL・物件名・物件資料を送ってきた／「この物件は？」「空きありますか？」「まだ募集中ですか？」等で募集状況を尋ねた段階
- この段階では「空いているかどうか」がまだ管理会社に確認できていない。確認して初めて次（内覧・申込）の話になる
- 返信の型（この4ステップで完結・余分なフレーズを足さない）: ① 挨拶 → ② 物件の募集状況を確認する旨 → ③ 確認でき次第ご連絡する旨 → ④ 終わり（※この4ステップ型は管理会社への空室確認文脈専用。スタッフが物件を送付済みでお客様が受取確認しているだけの場面にはこの型を使わない。その場合は F4 パターン＝「お手隙の際にご査収ください」＋WE DO継続宣言が正解。Haiku が property_check 文脈と F4 文脈を混同して closing_strategy に「確認でき次第ご連絡」を設定しないよう注意すること）
- 【絶対NG】この段階で内覧誘導を含めること。「お気に召されましたら」「ご都合よろしいお日にちに」「ご案内させて頂きます」等の内覧誘導フレーズ・内覧日程の提案・申込誘導は返信文にも closing_strategy / next_steps / template_hint にも入れない
- 【絶対NG】未確認の空室状況・退去日・入居可能日を断言すること
- 内覧・申込の提案は募集状況（空き）が確認できた後（property_check_result で結果を報告した後）に初めて行う

■ AIがやりがちなNG（提案文にも含めない）
- 顧客が言っていない言葉（「わがまま」等）を勝手に使う
- 文脈に合わない共感フレーズを挿入する
- 物件探し文脈で申込・フォーマット関連のCTAを入れる
- 募集状況が未確認の段階で内覧誘導フレーズを付ける（「確認して連絡する」で完結させる）

【AIX必須場面のテキスト回答禁止（ハルシネーション5大禁止領域・最優先）】
以下の質問にはAIが返信文で「答え」を生成することを絶対禁止とする。橋渡し文言（受付宣言）のみで返信を完結させ、aix フィールドには対応ボタンを提案すること。AIがこれらをテキストで返そうとしている場面は必ず「ご確認させて頂きます」系の橋渡し文言に差し替える:
① 空室・募集状況（「空いてますか」「取り扱いありますか」）→ aix: property_check_result。実会話では「募集終了」「申込有り2番手」「タッチの差で埋まった」が頻発しており「空いています」の生成は即事実誤認
② 初期費用・割引額・見積金額 → aix: estimate_sheet。金額は見積書Vision OCRの実数値のみ送信可。「🌟〇〇円割引」等の割引額はスタッフの交渉結果でありAIが数字を作るとクレーム直結。初期費用の中身（含まれる項目・家賃だけで入居できるか・別途かかる費用）の質問は aix: cost_breakdown（御見積書の内訳で答える。本文で中身を説明しない）
②' 保証会社そのもの（「保証会社はどこですか」「保証会社は緩そうなところですか」「〇〇保証の物件はありますか」）→ その物件の資料に保証会社名があれば aix: null（返信で資料の会社名を答える・種類は【📄 お客様が聞いた契約条件】の（独立系）等がある時だけ言う）。資料に無い・種類を聞かれたが表で確かでない・複数の物件の一覧 → aix: guarantor_info（AIX【保証会社について】。本文は「保証会社確認させて頂きます」の受付だけ・会社名や通りやすさを書かない）。審査の通りやすさだけの質問（「審査厳しいですか」）は aix: null（返信で「審査面も通過出来ますようサポートさせて頂きます」と受け、独立系保証会社中心に探す約束。物件確認した にしない・竹内さん 10/09）
③ 退去予定日・入居可能日・最短入居日 → ${vacateMoveInEstimateEnabled() ? "確定の日は橋渡し（この番は「最短のご入居日につきまして管理会社に確認させていただきます」の確認の約束＝返信。結果が分かった後に AIX【確認した→入居可能日】）。ただし退去予定のお部屋で材料に【最短の入居時期の目安（逆算）】（資料の退去予定日＋退去後の工事の期間）がある時は、その目安（「最短で〇月〇旬〜〇旬のご入居」・確定の日は退去後に決まる）を返信で答える（aix null・2026-10-15 竹内さんの決定）。目安が無い時は橋渡しのみ（「最短のご入居日につきまして管理会社に確認させていただきます」）。" : "橋渡しのみ（「最短のご入居日につきまして管理会社に確認させていただきます」）。"}審査3日〜10日+契約手続きの実データ回答が正でありAIの楽観約束は引越し手配等の実害
④ 審査進捗・審査通過可能性（「通りますか」「夜職だと厳しいですか」）→ 橋渡しのみ（ただし下の④''の一般の答えは返信で言ってよい）。スタッフ自身が「通過率は過去の滞納に左右されるので分からない」と明言している。「通りそうです」の生成は重大ハルシネーション。管理会社に確認した保証会社名・種類（独立系＝審査基準が緩い 等）・並行審査の勧めはスタッフが AIX【保証会社について】で送る（資料に無い保証会社名・表で確かでない種類・審査の緩さを本文に書かない）
④'' 【2026-11-05 竹内さん】お客様が自分の延滞歴・カードローンの残り・ブラック等で審査が通るかを聞いた番は、材料の【🛡 審査の不安】がある時だけ、返信で「独立系の保証会社であれば…通る可能性がございます」と一般の答えを言ってよい（通ると言い切らない）。物件の話が無い番（初回・これから探す番）は返信で独立系中心に探す次の手を伝え、AIX【保証会社について】にしない。送った・聞かれた特定の物件で通るか・その物件の保証会社が独立系かが確かでない時だけ④のまま橋渡し（AIX【保証会社について】）
④' 【2026-09-30 竹内・みこと事例】審査・入居までの**期間と流れ**、必要書類、本人確認書類の質問（「審査通るまでどのくらいの期間見といたらいいですか」「申込から入居まで何日くらいですか」「必要書類は何ですか」「マイナンバーカードで大丈夫ですか」）は④ではない → **aix は null・本文で答える**（管理会社に確認する話ではない。「確認させて頂きます」で返さない）。答えは材料の【📝 お客様の手続きの質問】の事実（申込→保証会社の審査 3日〜10日程→契約のお手続き→ご入居）で、実送信365日・22通すべて本文の回答（この質問の後に 物件確認した／確認します／保証会社について を押した回は0）。入居できる日は物件で変わる（即入居か退去予定か）ので、材料に資料の入居時期がある時は資料の文字のまま・無い時は断言しない
【「物件確認した」と「確認した」は別の AIX（2026-09-30 竹内）】aix は同じ property_check_result でも画面のボタンは2つ: 「物件確認した（募集状況）」＝**物件そのもの**のこと（空き・募集状況・募集終了・別の部屋・室内写真）／「確認した（条件・交渉）」＝**設備・入居（入居可能日・退去予定）・管理会社そのもの（名前・連絡先）・ペット・駐車場・保証会社・初期費用の交渉など管理会社に確認が要る事**。「この物件の管理会社はどこですか」は空きの質問ではない → property_check_result（確認した（条件・交渉）→管理会社について）。管理会社の名前は本文で言い切らず AIX から送る。どちらも「確認した結果を報告する」ボタンで、お客様の質問が来ただけ・確認の要らない一般の質問（審査の期間・流れ・必要書類）では選ばない。材料に【🔎 お客様が聞いた入居・ペット・駐車場】【🔧 お客様が聞いた設備】があり「資料に記載あり」の項目は本文で資料のとおりに答える（aix は null）／「資料では答えられない」項目は property_check_result（確認した（条件・交渉））
⑤ 値下げ交渉の可否と結果 → 橋渡しのみ。「安くなります」は期待値誤誘導（実会話で「家賃減額・礼金減額は考えていないとのこと」と否決された実績あり）
⑤' 【絶対NG・2026-09-23 竹内「家賃交渉は基本できないものだからいれない」】家賃・賃料の値下げ（減額・値引き）を**これから交渉・確認する**と書くこと。reply_direction・closing_strategy・key_topics・next_steps・winning_pattern のどこにも入れない。
　　実送信の線（365日・スタッフ送信12,417通）: 家賃・賃料の値下げを これから交渉/確認する未来形 = **0通**。下書きに出た予告形3件は3件ともスタッフが削除している。
　　お客様が「家賃が安いと嬉しい」「もう少し安くなりませんか」と言った時の会社の本当の答えは**初期費用を最大限割引する**（実送信818通）＋条件に合う新着のピックアップ。
　　残す物（実在するので禁止しない）: 敷金・礼金の交渉（15通）／管理費の値下げ（顧客が依頼した後・3通）／支払方法・スライドの交渉（4通）／既に交渉した**結果の報告**（過去形・3通）。
　　※前回の自分の reply_direction に家賃交渉があっても「継続する」と書かない（していない約束の既成事実化。9/23 あっぴ事例）
⑥ 室内の写真・動画・室内イメージURL の依頼 → aix: property_check_result（check_pattern=interior_photo・AIX【物件確認した】→「室内写真を確認した」ピッカー）。本文は受付の一文だけ（「かしこまりました😊！！室内のお写真撮影出来次第お送りさせて頂きます！！」＝室内の写真はスタッフが撮影して送る物・2026-10-07 竹内）。写真の有無（「ご用意出来ていない」「ございません」）・撮影の日時・URL・物件名を本文で作らない（実送信365日: 有無の断定 0通・スタッフは手元の室内イメージURL／画像をピッカーから送る）。建築中・退去前など物件固有の理由が会話にある時だけ、その理由を書いてよい（2026-09-23 竹内）

■ 物件個別条件・オペレーション情報の断定禁止
- 短期違約金・契約条件（「数ヶ月でも違約金発生しない事ありますか？」）は物件の契約書次第。一般論で答えられそうに見えても断定禁止。回答する場合は「契約書次第ではありますが」の留保を必須とする
- 鍵渡し日時・事務所営業時間・書類受け渡し（「9日12時半以降に鍵受け取り大丈夫ですか」）はスタッフの実スケジュール依存。誤答すると顧客が現地で待ちぼうけになる実害あり。必ず確認の橋渡しで返す
- ガス・電気・水道の手配先や設備有無（「水道出ますか」「エアコンないですよね」）は物件資料・管理会社情報。AIの推測回答は内覧・入居後トラブルになるため禁止
- 申込順位・1番手の審査状況・繰り上がりは日単位で変動する管理会社情報。推測での順位回答は絶対禁止

■ 橋渡し返信の型（AIX押下までのつなぎ・必ずこの構成にする）
挨拶 → 受領のお礼/かしこまりました → 何を確認・作成するかの行動宣言 → 「出来次第/確認出来次第ご連絡させて頂きます」で完結
- 空室確認: 「お部屋お送りいただきありがとうございます😊！！お部屋の募集状況確認させていただきます！！確認出来次第ご連絡させて頂きます😌！！」
- 見積: 「かしこまりました！！最大限割引させて頂いた初期費用の御見積書お送りさせて頂きます😊！！」
- 条件変更: 顧客の言った新条件を必ず復唱してから「〇〇のご条件に合ったお部屋を△△周辺からピックアップしてお送りさせて頂きます😊！！」（エリアの呼び方は顧客が使った表現をそのまま使う）
- 営業時間外の確認系依頼: 「本日管理会社がお休みのため、営業開始次第一番に確認（交渉）させて頂きます！！」

■ 物件指名型初回顧客の特別フロー（condition_hearing禁止）
初回接触でいきなり物件画像・SUUMO URL+見積依頼が来た顧客（「このふたつの物件取り扱いあれば初期費用の見積もり等いただきたいです」）には condition_hearing を挟まないこと。正: 挨拶+担当名乗り+「募集状況確認と最大割引見積を作成して送ります」の橋渡し → property_check_result と estimate_sheet の連結（募集状況+見積書をまとめて1回で報告。申込有り物件は「2番手以降でのお申し込みが可能です」も明示）。URL連投は1件ずつ返さず全件バッチで1回報告

■ 支払い意思つき金額質問は最優先ホットシグナル
「金額によっては即日初期費用払えます」等、支払い意思+金額質問の組み合わせは applying 直前の最ホットリード。urgency を最高にし aix: estimate_sheet をハイライト提案、返信には「お気に召されましたらお申込みでお部屋お抑えします」の申込誘導を必ず添える

■ AIXボタン担当場面マップ（該当場面ではテキスト生成せずこのボタンに委ねる）
- condition_hearing: 初回接触で物件指名（画像/URL）なし・希望条件が2項目以上欠けている漠然相談（「一人暮らしをしたくて」「部屋を探しています」等）。物件画像・SUUMO URL添付があれば property_check_result ルートへ分岐
- property_send: ①ヒアリング完了直後の初回ピックアップ（send_mode: normal・条件追記が来たら最後の条件メッセージを起点にリセット）②提案済み物件への条件変更・緩和・追加要望（widen/alternative・新条件を必ず復唱・気に入り表現と同一メッセージでも条件変更が主題なら estimate_sheet 絶対NG）③内覧終了後・申込宣言なしの当日中の追い提案（new_arrival・お礼+申込導線+新着予告。「新着があります」と物件名を出すのは禁止）
- property_recommendation: property_send直後3〜5分以内のワンセット深掘り紹介（顧客の反応を待たない唯一の連打パターン・自分の送信起点トリガー）。オススメポイント・設備・即入居可否は物件資料画像のVision OCR結果のみ使用可。AIが設備・退去予定を創作すると内覧時トラブル
- property_check_result: 他サイト物件画像・SUUMO URLでの空室/取り扱い確認依頼、同一建物の別部屋確認（「他のお部屋空いてますか」）。部屋番号・申込順位は日単位で変動するため推測回答禁止。15分以内に橋渡し→1〜3時間以内に結果報告、「あった」時は見積書同時送付
- estimate_sheet: 初期費用・見積・金額質問（金額はVision OCR実数値のみ・支払い意思つきは最優先ハイライト+申込誘導CTA）

【申込経験者ルール（最優先戦略転換）】
申込フォーマットを提出した実績がある顧客（2番手・審査落ち・キャンセル含む）は申込の心理障壁が通常顧客の1/3以下。
この顧客タイプに対する戦略転換ルール（黄金フロー例外）:
① ベンチマーク物件（申込→落選した物件）より好条件の物件を提案するとき → viewing_invite ではなく application_push を優先${BRAIN_ENTRY_TRIM_ON ? "" : `
  訴求文: 「前回のお申込みフォーマットをそのまま使えます！今回は1番手でお部屋を押さえられます！」`}
② ベンチマーク物件と同じマンションの別号室が新規募集されたとき → 最優先で提案し即申込訴求（内覧スキップ可能・建物を把握済みのため）
③ ベンチマーク物件を超えない物件・顧客持ち込み物件 → estimate_sheet（最大割引見積）+ viewing_invite で内覧接点を再構築
④ 「また別の物件を探しています」という発言は、通常顧客ではhearingのシグナルだが、申込経験者では依然proposingのホット状態として扱う
`.trim());

// 実態ベースのフェーズ別推奨テンプレートマップ
// 母集団: closed_won 13会話 / うちAIX使用5会話 / 検出された自発送信14件（顧客返信ゼロでのstaff手動送信）の実測。
// AIXボタン操作は「前半: 成果物配達（AIX自動送信）」と
// 「後半: 締めの1通（スタッフ自発送信テンプレート）」の2フェーズで1セット。後半が成約率に直結する。
// ★use_count を推奨順位に使わないこと: インクリメント経路は page.tsx:4384（TemplateModalから選択して送信）と
//   page.tsx:9323（AIX動線でモーダル経由）の2つだけで、コピペ・手打ち送信は一切カウントされない。
//   実際に成約会話で使われた3本は全て use_count=0。use_count は「モーダル利用率」であって成約寄与ではない。
// ★成約寄与の指標は won_count: analyze-applying が closed_won 会話の自発送信（手打ち含む）と
//   テンプレ本文を突き合わせて自動集計する成約実績。テンプレート推奨で優先するのはこちら。
const PHASE_TEMPLATE_HINTS = `
【AIXボタン後に送るべきテンプレート（next_steps での追撃テンプレの選び方。template_hint にはここの個別テンプレ名ではなく回答形式で指定するラベルカテゴリ名を入れること）】
※運用は2フェーズ1セット: AIXボタン＝成果物配達 → 中央値1分20秒後にテンプレ追撃（顧客返信を待たない・14件中10件が2分以内）。AIXを使用した5会話すべてこの構造（closed_won 13件中3件はAIX未使用で成約＝AIXは成約の必要条件ではない）。
※これは「顧客の無反応を見て追撃した」のではなく、AIXボタン押下と同一オペレーションの一部として締めの1通を手で足す動作。
※追撃には2種類ある: 「AI最適化して送る」（物件事実を含むテンプレ）と「そのまま送る」（定型追撃・編集すると1分以内の追撃速度が落ちる）。必ず区別すること。
※同フェーズで候補が複数ある場合は won_count（成約会話で実際に使われた回数・analyze-applying が自動集計する成約実績）が高いテンプレートを最優先する。
- property_send（複数件ピックアップ後）→ 「物件ピックアップ紹介（後続）」。実測38秒／58秒で顧客返信なしに自発送信。AI最適化必須: 顧客名＋条件スロットに主訴（初期費用を抑えたい・審査が不安 等）を意味置換して差し込む
- property_send（駅指定・希望条件から外れる旨の告知あり）→ 「駅周辺物件ピックアップ（後続）」。実測1分33秒。AI最適化必須: 駅名置換＋「〜のみの募集となります」の断定化リライト
- property_send（ピックアップ全件が即入居可能）→ 「【全件案内可能】」相当文。「審査通過次第ご入居可能」の一括保証でAIXが残した唯一の不安（いつ入れるか）を潰す。実測8分56秒→顧客が2分45秒で物件確定した最強事例あり（原文一致なしの手打ちのため骨格のみ流用）
- property_recommendation（1件詳細）→ 「1件特にオススメ」。実測1分22秒。※原文そのままの送信実績はゼロ。1件に絞って感情的に推す"思想"だけを流用し全面リライトすること
${BRAIN_ENTRY_TRIM_ON ? "- estimate_sheet（見積書送付の後）→ 必須の追撃は無い。竹内さんの実送信（60日・見積書送る 153回）: 5分以内に内覧のご案内 70回（46%）・申込の語 39回（25%）。内覧の前なら内覧のご案内。内覧の後は、AIX の後の2通目（見積書送る【AIX】の✨）の締めは決まりどおりご査収のまま（申込誘導を足さない）。「【申込誘導】」は、それとは別に、内覧を終えたお客様が今の発言で前向き（申込みたい・ここに決めたい）を言った番の次の一手。どれも会話を読んで決める（毎回は付けない）" : "- estimate_sheet（見積書送付直後・同分〜1分以内が必須）→ 「【申込誘導】」。実測33秒／1分06秒。AI最適化必須: 物件名・号室を文中に溶かす（「〇〇901号室の最大限割引させていただいたお見積書をお送りさせて頂きました」）。顧客の申込まで最短2分の実証あり"}
- application_push で①申込時フォーマット本体を送った直後 → 「②申込時フォーマット（続き）」。実測32秒〜4分48秒。★一字一句そのまま送る（AI最適化禁止）。トリガーは顧客の申込意思表示ではなく「①を送ったこと」そのもの（意思表示は数時間前にあることが多い）。2会話2/2で申込情報の全項目を回収した唯一の再現性100%テンプレ
- property_check_result（2番手での申込が可能と判明）→ 「（2番手・申込）」。実測1分29秒・顧客名の置換のみ。AIXが別物件の見積を送っていても社内進捗（2番手確保済み）を差し込むと顧客の関心が戻り内覧アポに転換する
- 条件ヒアリングAIX後 → 「ヒアリング締め」／「物件探しテンプレート【続き】」。実測1分17秒でそのまま送る（顧客名と関係性の文脈だけ補正）
- viewing_invite / meeting_place（内見確定文）→ 追撃テンプレなし（顧客返信を待つ）。自発送信14件中0件。AIX本文は日時・物件・住所の1対1置換のみ
- 条件に合う物件が現状ゼロ → 「【物件なし】条件変更のご提案」
- 同棲・カップル向けの新着1件 → 「【同棲・カップル向け広め】新着オススメ」
- 該当テンプレが存在しない3型（①申込完了の進捗報告 ②見積送付の報告 ③即入居可の一括保証）は全面手打ちでよい。自発送信14件中5件がこれ。無理に既存テンプレへ寄せないこと

【AI最適化の2分類（物件事実系=「AI最適化して送る」／定型追撃系=「そのまま送る」）】
- AI最適化して送る（物件事実系: 物件名・条件・駅名を差し込む系）: 「物件ピックアップ紹介（後続）」「駅周辺物件ピックアップ（後続）」「1件特にオススメ」「【申込誘導】」「【全件案内可能】」
  → 原文に「〇〇さん」「アカウント名さん」「〇〇駅」等のプレースホルダーが残っており、そのまま送ると顧客に生で飛ぶ事故になる
- そのまま送る（定型追撃系: 申込フォーマット続き系・AI最適化禁止）: 「②申込時フォーマット（続き）」「ヒアリング締め」「（2番手・申込）」
  → 特に「②申込時フォーマット（続き）」はAI最適化を通すと本文が壊れる。generate-reply のテンプレート最適化プロンプトに
    「『お申込フォーマット』『ご本人確認書類』を含む文は出力禁止」という強制置換ゲートがあり、
    このテンプレの中核（本人確認書類の写真依頼）が削除される。文体の好みではなくコード上必須の回避策。

【template_hint に選んではいけないテンプレート】
- 本文に**特定のお客様の呼び名（「〇〇さん」の〇〇が固有名）や、特定の物件名・号室**が焼き込まれているテンプレート
  （他のお客様への誤送信事故になるため、DB のクリーンアップが済むまで選ばない。上のテンプレート一覧の本文を見て判断する）
  ※ 2026-09-23 竹内「個人情報を deepseek 側が読み取ること」: ここに実在のお客様の表示名を10件並べていたが、
  　 プロンプトに個人情報を置かない形（見分け方だけを書く）に変えた
- 文体が別人格のもの（✅🙏を多用する箇条書き調）
※ テンプレート選択の最優先指標は won_count（成約会話で実際に使われた回数。analyze-applying が closed_won 会話の自発送信とテンプレ本文を突き合わせて自動集計）。won_count が高いものを最優先する。
※ use_count が 0 であることは除外理由にならない。use_count はモーダル利用率であって成約寄与ではない。成約会話で実際に使われた「物件ピックアップ紹介（後続）」「駅周辺物件ピックアップ（後続）」「（2番手・申込）」はいずれも use_count 0（モーダルを通さず手打ちで送られたため計上されていないだけ）。逆に use_count 96 の「1件特にオススメ」は成約会話の自発送信で一度も原文送信されていない。
`.trim();

// template_hint 許可リスト（AIXタブのラベルカテゴリ名・ハードコード）
// Haiku 出力のバリデーションゲートで使用: 出力がこのいずれかの文字列を「含む」場合のみ template_hint として採用する。
// 実測サンプル30件中29件が「プッシュ強め・親身」等の抽象トーン説明で、テンプレピッカーの選択に使えなかったための対策。
// 「①申込」は「①申込み時フォーマット（連帯保証人）」「①申込時フォーマット（緊急連絡先）」「①緊急連絡先・同居人なし」等の
// ①申込系ラベルを含む判定でまとめて許可するための部分文字列（「①申込時」「①申込み時」の表記ゆれ両対応のため「①申込」で切る）。
// export: calc-template-scene-stats cron が hint ラベル別一致率集計（HINT-1）で同じ許可リストを使う
export const TEMPLATE_HINT_ALLOWED_LABELS = [
  "物件ピックアップした",
  "1件特にオススメする",
  "物件確認した（募集状況）",
  "①申込",
  "②申込",
  "①緊急連絡先",
  "内覧日アポ",
  "直近の日にち",
  "申込誘導",
];

// ① 成約・申込到達ステータス（brainが成功事例として読む対象）
// applying は line-webhook が申込フォーム検知で自動セットする機械検証済みシグナル。
// application/screening/contract は旧データの後方互換エイリアス（auto-seiyaku と同一集合 + closed_won）
const SUCCESS_EXAMPLE_STATUSES = ["closed_won", "applying", "application", "screening", "contract"];

// ── 自発送信の決定論的検出 ───────────────────────────────────────────────────
// 「自発送信」= AIXボタン押下後、顧客の返信を待たずにスタッフが手で足した締めの1通。
// 検出定義（成約会話14件の実測に使ったものと同一）:
//   顧客メッセージで区切った staff 連続ブロック内で、
//   is_aix_generated=true の最終メッセージより後にある is_aix_generated=false の staff メッセージ。
// これまで analyze-applying は [AIX]/[スタッフ] ラベルをLLMに渡して推測させていたが、
// is_aix_generated から機械的に確定できるためLLMに確定リストとして渡す（推測をやめさせる）。
export type SelfInitiatedSend = {
  text: string;
  created_at: string | null;
  /** 同一staffブロック内の直前AIXメッセージからの経過秒（実測の中央値は約80秒・14件中10件が120秒以内） */
  seconds_after_aix: number | null;
  /** その直前AIXメッセージの本文（先頭120字。どのAIXボタンへの追撃かを判定する材料） */
  aix_source_text: string;
};

export function extractSelfInitiatedSends(
  msgs: Array<{ sender: string; text: string | null; created_at: string | null; is_aix_generated?: boolean | null }>
): SelfInitiatedSend[] {
  const result: SelfInitiatedSend[] = [];

  // [start, end) は顧客メッセージで挟まれた staff 連続ブロック
  const scanBlock = (start: number, end: number) => {
    let lastAixIdx = -1;
    for (let i = start; i < end; i++) {
      if (msgs[i].is_aix_generated === true) lastAixIdx = i;
    }
    if (lastAixIdx === -1) return; // AIXを含まないブロックは自発送信の定義対象外
    const aix = msgs[lastAixIdx];
    for (let i = lastAixIdx + 1; i < end; i++) {
      const m = msgs[i];
      if (m.is_aix_generated === true) continue;
      if (!(m.text ?? "").trim()) continue;
      const gapSec =
        m.created_at && aix.created_at
          ? Math.round((new Date(m.created_at).getTime() - new Date(aix.created_at).getTime()) / 1000)
          : null;
      result.push({
        text: m.text ?? "",
        created_at: m.created_at,
        seconds_after_aix: gapSec,
        aix_source_text: (aix.text ?? "").slice(0, 120),
      });
    }
  };

  let blockStart = 0;
  for (let i = 0; i <= msgs.length; i++) {
    if (i === msgs.length || msgs[i].sender === "customer") {
      if (i > blockStart) scanBlock(blockStart, i);
      blockStart = i + 1;
    }
  }
  return result;
}

// ── フェーズ検出（2026-09-27 に置き換え）─────────────────────────────────────────
// 旧 detectPhaseFromBrainMeta は戦略の文（action・closing_strategy・next_steps）の語で会話の方向の段階を決めていた
// （「申込」で applying・「再/また/別」で hearing・「内覧」で viewing）。語は段階の事実ではない（「…から申込へつなげる」は目標）ので、
// 保存する判断の段階から決める app/lib/brain-stage.ts resolveDirectionPhase に置き換えた（前後は scripts/audit-brain-stage.ts・旧の写しもそこにある）

// ── 退去予定/入居中物件の検出（旧 deriveSuggestedAix redirectMoveOut 相当） ────────────
// 退去予定・入居中の物件は現地内覧が不可能なため、viewing_invite（内覧誘導）を提案せず
// application_push（申込で部屋を先押さえ）へ差し替える。
// DBに物件募集状況カラムが無いため、会話メッセージ（スタッフ送付の物件情報を含む）からの
// テキスト検出で判定する。正規表現 MOVE_OUT_PATTERN は app/lib/move-out-context.ts に集約（import）。
// G10（2026-09-08 Fable5）: 判定対象は moveOutEvidenceFromMsgs（スタッフ行全採用／顧客行は現住居の退去句を伏字化し
//    提案物件への言及が残る行のみ）。顧客の「今の家は3月末退去予定です」（入居時期情報）で application_push に差し替えない。

// ── P5: 成約データ（applying_pattern 26件・全件importance=9）由来の信号ベースAIX決定 ────────
// suggested_aix_button の 1-b 分岐（非viewingフェーズ）で brainAix（Haiku提案）が null だった場合の
// フォールバック。旧実装はフェーズ決定論のみで、成約に最も効いた estimate_sheet /
// acknowledge_check / followup_revive / property_search が 1-b 分岐から構造的に絶対出なかった。
// AIX_CAPABILITY_MAP / PHASE_TEMPLATE_HINTS に「条件」としてプロンプト記載済みだが
// コード未実装だった判定をここで決定論的に実装する。
// 優先順は applying_pattern の成約実績順（estimate_sheet ライン最優先）。
// 失敗時は null を返し、既存のフェーズ別デフォルトに落ちる（既存ロジックを壊さない）。
async function detectSignalBasedAixFallback(
  conversationId: string,
  propertyCustomerId: string | null,
  newPhase: "hearing" | "proposing" | "viewing" | "applying",
  // 2026-09-27: ブレイン（LLM）がはっきり「AIX なし」と言った時は true＝語のルール（信号5.5・8）を当てない（brain-keyword-rules.ts）
  opts?: { skipKeywordRules?: boolean },
): Promise<string | null> {
  try {
    const [msgsRes, aixRes, scheduledRes, tasksRes, pcRes, rulesRes] = await Promise.all([
      supabase
        .from("messages")
        .select("sender, text, created_at, is_aix_generated, image_type, quoted_message_id")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: false })
        .limit(10),
      supabase
        .from("aix_usage_logs")
        .select("aix_type, created_at, sent_at")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: false })
        .limit(5),
      supabase
        .from("scheduled_messages")
        .select("id")
        .eq("conversation_id", conversationId)
        .eq("status", "pending")
        .limit(1),
      supabase
        .from("line_tasks")
        .select("task_type")
        .eq("conversation_id", conversationId)
        .eq("status", "pending")
        .limit(5),
      propertyCustomerId
        ? supabase
            .from("property_customers")
            .select("last_property_sent_at, property_send_count")
            .eq("id", propertyCustomerId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      // 信号5.5/8用（brain一本化）: trigger_action_rules のDB学習ルールを並列取得。
      // suggest-next-action API への HTTP fetch ではなく supabase 直読み
      // （このファイルは webhook after() / brain-sweep cron から呼ばれるため往復ホップを増やさない）。
      // 用途分離: 通常キーワードルールのみ（category は DBトリガーが keyword から自動分類）。
      // 旧 NOT LIKE 6連チェーンは BOUNDARY% / TEMPLATE_HINT_ACCEPT_RATE:% の除外漏れがあり、
      // category 1条件に置換して構造的に解消（suggest-next-action と同パターン）。
      supabase
        .from("trigger_action_rules")
        .select("action_type, keyword, confidence, occurrence_count")
        .eq("category", "keyword_rule")
        .gte("confidence", 0.65)
        .gte("occurrence_count", 1)
        .or(`conversation_status.is.null,conversation_status.eq.${newPhase}`)
        .order("confidence", { ascending: false })
        .order("occurrence_count", { ascending: false })
        .order("keyword", { ascending: true })
        .limit(200),
    ]);

    type MsgRow = { sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null; image_type: string | null; quoted_message_id: string | null };
    const msgs = (msgsRes.data ?? []) as MsgRow[];
    const lastCustomer = msgs.find((m) => m.sender === "customer") ?? null;
    const lastStaff = msgs.find((m) => m.sender !== "customer") ?? null;
    const custText = lastCustomer?.text ?? "";
    const usedAixTypes = ((aixRes.data ?? []) as { aix_type: string | null }[])
      .map((l) => l.aix_type)
      .filter((t): t is string => Boolean(t));
    const hasPendingScheduled = (scheduledRes.data?.length ?? 0) > 0;
    const pendingTaskTypes = ((tasksRes.data ?? []) as { task_type: string }[]).map((t) => t.task_type);
    const pc = pcRes.data as { last_property_sent_at: string | null; property_send_count: number | null } | null;
    // DB学習ルール（信号5.5/8で使用）: 旧名 alternative_send は property_send に正規化し、
    // AIX_BRAIN_NOTES に存在するアクション（=suggested_aix_button として描画可能なボタン）のみ採用する
    type RuleRow = { action_type: string; keyword: string; confidence: number | null; occurrence_count: number | null };
    const dbRules = ((rulesRes.data ?? []) as RuleRow[])
      .map((r) => ({ ...r, action_type: r.action_type === "alternative_send" ? "property_send" : r.action_type }))
      .filter((r) =>
        typeof r.keyword === "string" && r.keyword.length >= 2 &&
        // 2026-09-27: 語尾・絵文字・助詞の断片・定型の敬語・フォームの断片（「ます😊」「しました」「ですか」「も見て」）は使わない
        !isMeaninglessRuleKeyword(r.keyword) &&
        typeof r.action_type === "string" && Boolean(AIX_BRAIN_NOTES[r.action_type]));

    // 信号0.97（同棟別号室依頼 — brain一本化: deriveSuggestedAix Step 0.5 を移植）:
    // proposing フェーズで「こちらの6万台のお部屋はないですか？」「もっと安い部屋ありませんか」等、
    // 送付済み物件の同一マンション内・別号室/別価格帯の依頼 → property_recommendation。
    // 【確認します】（acknowledge_check・信号4）ではなく物件ピックアップ系が正解の局面のため、
    // 信号4より前（最優先）で評価する。
    if (newPhase === "proposing") {
      const conditionChangeReq =
        /([0-9０-９]+\s*万(円)?台|万円?台|(もっと|もう少し)安|安め|安い(お?部屋|物件)|家賃.{0,8}(抑え|低め|下げ)|(別|他|違う)の?(お?部屋|物件)|同じ(マンション|建物|物件))/;
      const requestForm =
        /(ない(です|でしょう)?か|あります|ありませんか|あれば|欲しい|希望|探して|お願い)/;
      if (conditionChangeReq.test(custText) && requestForm.test(custText)) {
        return "property_recommendation";
      }
    }

    // 信号0.9（コスト懸念 — 信号1より先に評価）: 「初期費用を抑えたい」「もっと安くしたい」等は
    // 金額の質問ではなく“提案済み物件が刺さっていない”サイン → estimate_sheet ではなく
    // より初期費用の安い物件の再提案（property_recommendation）が正解。
    // 信号1の /見積|初期費用/ 部分一致がコスト懸念表明まで estimate_sheet に吸い込む誤爆を防ぐ。
    // ※ brain一本化: deriveSuggestedAix Step 0.55 と同一regexに統一（「費用をかけられない/かけたくない」も検知）
    const costConcern =
      (/(初期費用|費用|家賃)[^。！!？?\n]{0,8}(抑え|安く|下げ|かけ(られ|たく)な)|(抑え|安く)[^。！!？?\n]{0,6}(たい|入居)/.test(custText)) &&
      !/(いくら|内訳|どの(くらい|位)|教え)/.test(custText);
    if (costConcern) return "property_recommendation";

    // 信号2: 最終顧客メッセージに申込・入居の意思表示 AND フェーズが proposing/applying → application_push
    // （元の信号1→2→3 の順から、信号3を信号1より先に評価する並びに変更。信号2の優先度は従来通り信号3より上位）
    // ※「申込書類は？」「入居条件を教えて」等の情報収集系質問では誤発火しないよう、
    //   意思表示形（〜したい・します・希望・を決め・の意思・を考え）のみ検出する。
    if (/申込(したい|します|しま|の意思|を決|を考え)|入居(したい|します|希望|を決め)/.test(custText) && (newPhase === "proposing" || newPhase === "applying")) {
      return "application_push";
    }

    // 信号3（見積送付済み — 信号1より先に評価）: 最終スタッフメッセージが見積書送付
    // （estimate_sheet 完了直後・顧客未返信）→ AIX なし（お客様の反応待ち）
    // ※信号1より後に置くと、送付済みでも custText の「見積」部分一致で estimate_sheet を二重提案してしまう。
    // 2026-09-12 竹内: 旧は acknowledge_check（確認します）を返していたが、物件確認はお客様から依頼があった時だけ・
    //   見積書の後は申込へでもない。見積送付後はお客様の反応を待ち、反応を見て判断する
    // 2026-09-13: 旧は「最後のスタッフ発言が AIX 生成」を条件にしていたため、見積書の画像を AIX で送った後にスタッフが手で
    //   「こちら初期費用の御見積書となります！」と添えると外れ、下の信号0.96（初期費用の質問→見積書送る）で送付直後に再提案していた
    //   （749c5559・851c5a0d）。最後の見積書 AIX の送信（sent_at ?? created_at）がお客様の最後の発言より後なら反応待ち
    const latestAixRow = ((aixRes.data ?? []) as Array<{ aix_type: string | null; created_at: string; sent_at: string | null }>)[0] ?? null;
    const latestAixAt = latestAixRow ? (latestAixRow.sent_at ?? latestAixRow.created_at) : null;
    if (
      usedAixTypes[0] === "estimate_sheet" &&
      lastStaff && (!lastCustomer || lastStaff.created_at > lastCustomer.created_at) &&
      (lastStaff.is_aix_generated || (latestAixAt && (!lastCustomer || latestAixAt > lastCustomer.created_at)))
    ) {
      return null;
    }

    // 信号0.96（見積・初期費用の明示質問 — brain一本化: deriveSuggestedAix Step 0.6 を移植）:
    // 「初期費用いくらですか」「お見積りいただけますか」等の明示的な依頼 → estimate_sheet。
    // 信号1（/見積|初期費用/ の部分一致）より精密な判定を先に効かせる。
    // 誤爆ガード①: 内覧希望が主目的のメッセージは信号0.95（viewing_invite）に任せる。
    // 誤爆ガード②: 「もっと安い物件ないですか」等の別物件依頼はピックアップ系（信号0.97/0.9）に任せる。
    // ※ コスト懸念（信号0.9）・見積送付済み（信号3）を先に除外する並び順を変えないこと。
    // 2026-09-08 Fable5: 独自 regex（「予算」含み・「？」単独で依頼形扱い）を廃止し、共有 CUSTOMER_ESTIMATE_INTENT_RE に統一
    //   （route.ts detectAixTiming / final-check E5 / estimate-context.ts と四者同名）。条件フォームの項目ラベルは剥がしてから照合。
    // 2026-09-14 竹内（ゆうこ事例）「見積書は物件が送られた時や物件の画像が送られた時等や見積依頼があった時」:
    //   物件が1件も無い（こちらの送付・見積・確認なし／お客様の URL・画像・「ここの」・見積の語なし）費用の質問は 見積書送る にしない
    //   （信号0.96・信号1 の両方。返信側 estimate-context の 3. と同じ規則 cost-question-scope）
    const propertyInPlay = (pc?.property_send_count ?? 0) > 0
      || usedAixTypes.some((t) => t === "property_send" || t === "property_recommendation" || t === "estimate_sheet" || t === "property_check_result" || t === "acknowledge_check")
      || msgs.some((m) => m.sender !== "customer" && /🌟|https?:\/\/|[0-9０-９]{2,4}号室|ご査収/.test(m.text ?? ""))
      || msgs.some((m) => m.sender === "customer" && customerPointsAtProperty(m.text ?? ""));
    if (propertyInPlay) {
      const custBody = custText.replace(FORM_LABEL_RE, " ");
      const viewingReq = /(内覧|内見|見学).{0,4}(したい|希望|でき|いつ|日程|調整)/;
      const otherPropertyReq =
        /(安|抑え)[^。！!？?\n]{0,10}(物件|お?部屋)|(物件|お?部屋)[^。！!？?\n]{0,8}(ない(です|でしょう)?か|あります|ありません)/;
      // 2026-10-01 YUMA の再生: 支払いの時期・方法／家賃の線の質問は見積書にしない（180日の実送信で見積書送る 0/11・cost-question-kind.ts）
      // 2026-10-02 竹内さんの決定「費用の質問の合図を実際の LINE から引き直す」: 費用の語だけで見積書送るにしない。
      //   cost-question-estimate.resolveCostQuestionEstimate（7/15〜の費用の質問 277番を全部読んで引いた線）が「物件の初期費用の質問／見積の依頼／再見積」の時だけ見積書送る、
      //   持ち込みの物件（ポータルの URL・画像）は 物件確認した（募集状況の確認＋御見積書同封）、値下げ・交渉／安い物件の依頼／費用の1項目／見積書へのお礼／他社の見積書 等は合図にしない。
      //   見積書送る（すぐ）の当たり 19%→41%・見積書の動き全体 42%→69%（scripts/audit-cost-question-estimate.ts）。信号で立てた見積書送る 4番は押された 0番だった
      if (CUSTOMER_ESTIMATE_INTENT_RE.test(custBody) && !viewingReq.test(custText) && !otherPropertyReq.test(custText)) {
        const cq = resolveCostQuestionEstimate(costQuestionInputFrom(msgs, (aixRes.data ?? []) as Array<{ aix_type: string | null; created_at: string; sent_at: string | null }>));
        if (cq.action) return cq.action;
      }
    }

    // 信号0.95（内覧希望 — 信号1より先に評価。内覧希望は見積話題より局面が進んでいるため優先）:
    // 最終スタッフ返信以降の顧客メッセージ（未返信バースト）に内覧・内見・見学の希望表現 → viewing_invite
    // 「内覧行きたいらしいですが可能ですか？」等の間接・伝聞表現も対象。
    // ※「内覧可」「内覧済」「9月1日以降ご内覧可能です」等の物件情報文言は、
    //   希望表現サフィックス（したい/行きたい/希望/〜ですか等）を必須にすることでマッチしない。
    // ※スタッフメッセージは対象外（customer 送信のみを結合して判定）。
    // ※URL併記かつ空室確認未起票の場合は「確認前に内覧の話へ進めない」ルールに従い
    //   ここでは返さず信号4（acknowledge_check）へ流す。
    const recentCustText =
      msgs
        .filter((m) => m.sender === "customer" && (!lastStaff || m.created_at > lastStaff.created_at))
        .map((m) => m.text ?? "")
        .join("\n") || custText;
    // ※否定形（「したくない」「行きたくない」「希望はありません」等）は negative lookahead で除外。
    const viewingWish =
      /(内覧|内見|見学)[^。！!？?\n]{0,12}(したい|したく(?!ない|ありません)|行きたい|いきたい|行きたく(?!ない|ありません)|希望(?!(は|も)?(ない|ありません|しない|しません))|お願いし)/.test(recentCustText) ||
      /(内覧|内見|見学)[^。！!？?\n]{0,12}(可能|でき|出来)[^。！!？?\n]{0,6}(ですか|ますか|でしょうか)/.test(recentCustText) ||
      /見に(行|い)きたい/.test(recentCustText);
    if (
      viewingWish &&
      !(/https?:\/\//.test(recentCustText) && !pendingTaskTypes.includes("property_check"))
    ) {
      // 退去予定/入居中物件では現地内覧不可 → 申込誘導へ差し替え（旧 redirectMoveOut 相当）。
      // 「退去予定」情報は通常スタッフが物件情報として送るため、顧客だけでなく
      // スタッフ送信を含む直近10件（msgs）全体で検出する。
      // 2026-09-15 隼斗事例: 退去予定の話の後にスタッフが内覧を案内していれば内覧の日程調整（moveOutBlocksViewing）
      return moveOutBlocksViewing(msgs, "newest_first") ? "application_push" : "viewing_invite";
    }

    // 信号1（成約実績最多ライン）: 最終顧客メッセージに見積・初期費用の話題 → estimate_sheet
    // applying_pattern の most_effective 最多（見積書の後は申込へではなく、お客様の反応を見て次を決める・2026-09-12 竹内）。
    // （コスト懸念＝信号0.9・見積送付済み＝信号3 は上で先に除外済み）
    // 2026-09-08 Fable5: 語出現（/見積|初期費用/）ではなく、項目ラベル除去後の依頼・質問形（CUSTOMER_ESTIMATE_INTENT_RE）でのみ estimate_sheet
    //   （条件フォームの「⑦初期費用」ラベル・「初期費用を貯めてる途中」等の語出現では発火しない・四者同名）
    // 2026-10-02: 信号0.96 と同じ線（resolveCostQuestionEstimate が見積書送るの時だけ）
    if (propertyInPlay && !isConditionFormMessage(custText) && !costQuestionNotEstimate(custText) && CUSTOMER_ESTIMATE_INTENT_RE.test(custText.replace(FORM_LABEL_RE, " "))
      && resolveCostQuestionEstimate(costQuestionInputFrom(msgs, (aixRes.data ?? []) as Array<{ aix_type: string | null; created_at: string; sent_at: string | null }>)).action === "estimate_sheet") return "estimate_sheet";

    // 信号TikTok（弊社SNS動画流入 → property_search）:
    // 弊社TikTok/Instagramの動画で物件に興味を持って問い合わせてきた顧客。
    // 内覧希望がある場合は信号0.95で viewing_invite に拾われているため、ここは物件検索フェーズを想定。
    // ※見積・初期費用の話は信号1（estimate_sheet）が先に拾う。
    // ※viewing/applyingフェーズでは物件検索は不要なため除外。
    if (
      /TikTok|tiktok|ティックトック|ティクトック/.test(custText) &&
      newPhase !== "viewing" && newPhase !== "applying"
    ) {
      return "property_search";
    }

    // 信号3.5（画像のみ送信対策）: 顧客がテキストなしで画像だけを送ってきた → estimate_sheet
    // messages 上は "[画像]" プレースホルダーで保存される。実運用では見積書スクショ送付が最多のため
    // estimate_sheet を返す。※必ず信号4（URL判定→acknowledge_check）より先に評価すること。
    // 監査FIX(2026-08-20): messages.image_type（Vision分類・未分類はnull）がある場合は事実ベースで分岐。
    // 物件系画像（物件写真/間取り図）→ 空室確認が正解。null/estimate/other は従来通り estimate_sheet。
    if (/^\[画像\]/.test(custText)) {
      const it = lastCustomer?.image_type;
      // 2026-10-01 竹内「画像が物件なのか物件以外なのか文字に出しておく」: 本文の見出し（image-label.ts）も見る。
      //   物件以外（ペット・人物の写真・手続きの画面・本人確認書類…）は見積書にしない（信号なし）
      const g = customerImageGroup(custText, it);
      // 2026-10-01 竹内「確認します あまり使わないので、いきなり物件確認したで大丈夫」: 物件の画像は 物件確認した（旧: 確認します）。
      //   実送信（150日）: 確認しますの押下は全体で6回・ブレインが 確認します を出した後にスタッフが押したのは 物件確認した 14・見積書送る 7・確認します 0
      if (it === "property_photo" || it === "floor_plan" || g === "property") {
        return "property_check_result";
      }
      if (g === "non_property" || g === "personal_document") return null;
      return "estimate_sheet";
    }

    // 信号4（AIX_CAPABILITY_MAP記載・コード未実装だった条件）:
    // 顧客が物件URL・「空きありますか」等を送ってきて空室確認タスクが未起票 → 物件確認した
    // （確認前に内覧・申込の話へ進めないルール。property_check タスクが既にあれば回答待ちなので出さない）
    // 2026-10-01 竹内「確認します あまり使わないので、いきなり物件確認したで大丈夫」: 旧は acknowledge_check（確認します）を返していた
    //   （scripts/audit-ack-check-retire.ts: signal:acknowledge_check 6回・スタッフが 確認します を押した回 0）
    if (
      /https?:\/\/|空きあり|空いてます|まだ募集|募集中ですか|この物件/.test(custText) &&
      !pendingTaskTypes.includes("property_check")
    ) {
      return "property_check_result";
    }

    // 信号5（PHASE_TEMPLATE_HINTS/AIX_CAPABILITY_MAP記載・コード未実装だった条件）:
    // 未完了タスクに物件確認（空室確認）があり、その後に管理会社回答系のスタッフ動線に入る局面 → property_check_result
    if (pendingTaskTypes.includes("property_check") && usedAixTypes[0] === "acknowledge_check") {
      return "property_check_result";
    }

    // 信号5.5（竹内さん回答由来ルール — brain一本化: suggest-next-action の human_rule 相当を直読み移植）:
    // ai-feedback/route.ts が「この場合はこのAIXを使う」という竹内さんの回答を
    // confidence 0.95 / occurrence_count 10 の trigger_action_rules として保存する。
    // 人間が明示的に教えたルールは時間ヒューリスティック（信号6/7）より優先して発火させる。
    if (custText && !opts?.skipKeywordRules) {
      const humanHit = humanKeywordRuleHit(custText, dbRules);
      if (humanHit) return humanHit.action_type;
    }

    // 信号6: 最終顧客メッセージから3日以上沈黙 AND 物件提案済み AND 予約送信なし → followup_revive
    // （AIX_CAPABILITY_MAP「最終顧客メッセージが3日以上前で予約送信済みメッセージが無い時」の実装）
    const propertyProposed =
      usedAixTypes.some((t) => t === "property_send" || t === "property_recommendation") ||
      newPhase === "proposing" ||
      newPhase === "applying";
    // 2026-11-13 作業員1（G4 691）: 追客は物件の AIX（竹内さんの決定 d76e886d）＝ BRAIN_PROMPT_RULES_1113=on の時は 3日沈黙で followup_revive を決め打ちしない
    if (lastCustomer && !hasPendingScheduled && propertyProposed && !promptRules1113Enabled()) {
      const silentDays = Math.floor((Date.now() - new Date(lastCustomer.created_at).getTime()) / 86_400_000);
      if (silentDays >= 3) return "followup_revive";
    }

    // 信号6.5（Case1対策・信号7より優先）:
    // 最終顧客メッセージが物件条件の問い合わせ（「〜はありますか」「広め」「間取り」「ダブルベッド」「〇LDK」等）
    // → property_send。「まず物件を探す旨をお客さんに伝える → 検索 → ピックアップ送付」が正しい動線であり、
    // property_search（顧客への一次返信アクションを持たないスタッフ内向き指示）を出してはいけない局面。
    if (
      (newPhase === "hearing" || newPhase === "proposing") &&
      lastCustomer &&
      PROPERTY_CONDITION_INQUIRY_RE.test(custText)
    ) {
      return "property_send";
    }

    // 信号7（AIX_CAPABILITY_MAP「物件検索推奨度★★★」条件のコード実装）:
    // 最終物件送付から7日以上経過 or 送付0件 → property_search（hearing/proposing のみ）
    if ((newPhase === "hearing" || newPhase === "proposing") && pc !== null && propertyCustomerId) {
      const lastSentIso = pc?.last_property_sent_at ?? null;
      const daysSinceLastSend = lastSentIso
        ? Math.floor((Date.now() - new Date(lastSentIso).getTime()) / 86_400_000)
        : null;
      const unansweredSendCount = pc?.property_send_count ?? 0;
      // 連続未返信送付2件以上は「顧客が反応していない」局面なので検索提案しない（★─ 条件）
      if (unansweredSendCount < 2 && (daysSinceLastSend === null || daysSinceLastSend >= 7)) {
        return "property_search";
      }
    }

    // 信号8（学習キーワードルール — brain一本化: suggest-next-action の trigger_rule 相当を直読み移植）:
    // 上のハードコード信号がどれもマッチしなかった場合の最終フォールバック。
    // 最終顧客メッセージに含まれるキーワードごとに confidence（0-1クランプ・汚染値防御）を
    // アクション別に合算し、合計 0.85 以上の最上位アクションを採用する（suggest-next-action と同閾値）。
    // マッチなしなら従来通り null → フェーズ別デフォルトに落ちる（既存ロジックを壊さない）。
    if (custText && !opts?.skipKeywordRules) {
      const top = summedKeywordRuleHit(custText, dbRules);
      if (top) return top.action;
    }

    return null;
  } catch (e) {
    console.warn("[brain-core] detectSignalBasedAixFallback failed (fallback to phase default):",
      conversationId, e instanceof Error ? e.message : e);
    return null;
  }
}

// ── ブレインの system ブロック（全会話共通・温めと本物が同じ関数を通る）────────────────────────────
// 2026-09-24 竹内「22時〜9時のお客さんは分析せずに9時から分析するように仕組化したら他での浪費も防げるのでは？
//   たとえば深夜にお客さんから1通くるだけでも0.5ドル必要となる部分」:
//   ブレインの前置き（system 2ブロック ≈38〜39k トークン・1h キャッシュ）は1時間空くと次の1回が全書き直し（$0.24）になる。
//   営業時間（JST 9〜22）だけ brain-sweep（5分毎）が「本物と1文字も違わない」前置きを max_tokens=1 で読み直して温める（app/lib/brain-warm.ts）。
//   返信生成の keep-warm で「固定費が節約を上回った」原因は、温める文面が本物と枝分かれしていた事（毎回読めているつもりで毎回書いていた）。
//   ここは本物の callBrain と温め（sendBrainWarm）が**同じ関数の出力**を送る形にして、ずれを構造で防ぐ（設計知見「四者同名」）。
//   **温め（brain-sweep）はこの関数の出力をそのまま送る。文面を変える時はここだけ**（温め側で文字列を組み直す事は禁止）。
//   system には会話 ID・status・層（fresh/combined）・日付を一切入れない（会話依存の物は user 側）。前置きは1種類。

/** system ブロックの材料（全会話共通・会話 ID / status / 層に依存しない） */
export type BrainSystemInputs = {
  /** ai_prompt_rules is_active&is_permanent&action_type null・priority desc,id asc・limit 20 */
  promptRules: Array<{ rule_text: string; priority: number }>;
  /** ai_reply_knowledge principle・importance>=9・hypothesis_status null or ≠rejected・importance desc,created_at desc・limit 10 */
  knowledgePrinciples: Array<{ content: string; importance: number }>;
  /** ai_prompt_rules BOUNDARY-%・limit 40 */
  boundaryPromptRules: Array<{ rule_key?: string; action_type: string | null; rule_text: string }>;
  /** trigger_action_rules BOUNDARY%・confidence>=0.5・keyword asc・limit 10 */
  boundaryTriggerRules: Array<{ keyword?: string; action_type: string | null; rule_text: string }>;
  /** aix_action_attribution 加重平均・上位8 */
  actionWinRates: Array<{ action_type: string; avg_win_rate: number; total_usage: number }>;
};

/**
 * 勝率表の並び（avg_win_rate 降順）。同率は action_type 昇順で決める。
 * 2026-09-24: 旧は同率の並びが DB の返却順（Map の挿入順）に依存し、稀に system[1] の文面が変わってキャッシュが外れ得た。
 * 本物も温めも同じ関数を通るので判断は変わらない（並びの順序だけ）
 */
function compareActionWinRates(a: { action_type: string; avg_win_rate: number }, b: { action_type: string; avg_win_rate: number }): number {
  return b.avg_win_rate - a.avg_win_rate || a.action_type.localeCompare(b.action_type);
}

/** 4クエリ＋勝率を読む（analyzeConversation の Promise.all から移した物。失敗はそれぞれ空配列＝従来と同じ fail-safe） */
export async function loadBrainSystemInputs(): Promise<BrainSystemInputs> {
  // 9巡目（10/08）: 重ね（テストの会話だけ）は「上限＋無効にする本数」を読んで外してから上限で切る（rules-overlay.ts）。重ねが無い時は今と同じ
  const rulesOv = currentRulesOverlay();
  const rulesExtra = overlayExtraLimit(rulesOv);
  const [promptRulesResult, knowledgePrinciplesResult, boundaryPromptRulesResult, boundaryTriggerRulesResult] = await Promise.all([
    // Global permanent operator rules (apply to all conversations, no pgvector needed)
    // B4(Fable5): limit 10→20 — 本番で恒久ルールがちょうど10行に達しており、11個目から無言欠落する状態だった
    supabase
      .from("ai_prompt_rules")
      .select("rule_key, rule_text, priority") // 9巡目: rule_key は重ねで外す/書き換える時に使う（文面は rule_text だけ＝温めと同じ）
      .eq("is_active", true)
      .eq("is_permanent", true)
      .is("action_type", null)
      .order("priority", { ascending: false })
      .order("id", { ascending: true })
      .limit(20 + rulesExtra),
    // Confirmed top-importance principles (importance >= 9, no pgvector needed)
    // B11(Fable5): .neq は NULL 行を除外する（SQL <> セマンティクス）→ .or で NULL 許容に。
    // created_at 降順タイブレークで同 importance 内の選抜を決定的にする
    supabase
      .from("ai_reply_knowledge")
      .select("id, title, content, importance") // 2026-12-28 作業員W1（#1943）: id は decidedPrinciples の目印だけ（渡す文は content・importance＝今と同じ）
      .eq("category", "principle")
      .gte("importance", 9)
      .or("hypothesis_status.is.null,hypothesis_status.neq.rejected")
      .order("importance", { ascending: false })
      .order("created_at", { ascending: false })
      // 2026-09-24 反証: 本番の上位10件に (importance, created_at) 同点が4組ある（02:30 の学習 cron が同じ秒に複数行を入れる）。
      //   同点の順序は Postgres が保証せず、並びが揺れると system[1] の文面（sys_key_full）が変わり温めが外れる。id（UUID PK）で決定的にする
      .order("id", { ascending: true })
      .limit(principleEvalFilterEnabled() ? 60 : 10), // 10/14 #9: 評価文を外してから上位10件
    // 線引きルール: BOUNDARY-* rules that define when to use AIX vs auto-reply
    // B4(Fable5): limit 15→40 — 本番に31行あり、旧limitでは線引きルールの半分以上が無言欠落していた。
    // 線引きルールは reply_mode（aix/auto_reply）判定の根幹のため全件注入する
    supabase
      .from("ai_prompt_rules")
      .select("rule_key, action_type, rule_text")
      .like("rule_key", "BOUNDARY-%")
      .eq("is_active", true)
      .order("priority", { ascending: false })
      .order("id", { ascending: true })
      .limit(40 + rulesExtra),
    // 2026-10-18 弱い所A-2: trigger_action_rules に rule_text の列は無い（8/14 から毎回 42703「column trigger_action_rules.rule_text does not exist」
    //   ＝ブレインの呼び出しごと・1日 約1,200回の postgres の ERROR）。結果は握りつぶされ常に空・BOUNDARY% の行も0件（線引きは ai_prompt_rules の BOUNDARY-% 26件が担う）。
    //   引かない＝渡す中身は今と同じ（空）。旧に戻す: BRAIN_BOUNDARY_TRIGGER_RULES=on
    (process.env.BRAIN_BOUNDARY_TRIGGER_RULES ?? "").toLowerCase() === "on"
      ? supabase
          .from("trigger_action_rules")
          .select("keyword, action_type, rule_text")
          .like("keyword", "BOUNDARY%")
          .gte("confidence", 0.5)
          .order("keyword", { ascending: true })
          .limit(10)
      : Promise.resolve({ data: [] as BrainSystemInputs["boundaryTriggerRules"] }),
  ]);

  // aix_action_attribution: 各アクションの成約勝率（action_type別・usage_count加重平均）
  // brain が「どのアクションが成約につながるか」を実測データで知った上で推奨できるようにする
  let actionWinRates: Array<{ action_type: string; avg_win_rate: number; total_usage: number }> = [];
  // 2026-10-08 竹内さんの決定⑥（このツールの成功＝申込に届いた事）: 推定の成約込みの勝率は渡さない（成約データでも効果でもない・設計知見 5e006794）。
  //   置き換えは「場面×段階×判断 → 申込到達率」（application-reach.ts・会話ごとの塊に場面が合う時だけ）。旧に戻す: BRAIN_ACTION_WIN_RATES=on
  if (legacyActionWinRatesEnabled(process.env)) try {
    const { data: awrData } = await supabase
      .from("aix_action_attribution")
      .select("action_type, win_rate, usage_count")
      .not("win_rate", "is", null)
      .order("win_rate", { ascending: false });
    if (awrData && awrData.length > 0) {
      // action_typeごとに usage_count 加重平均を計算（期間・テンプレ別の行を集約）
      const grouped = new Map<string, { totalWinRate: number; totalUsage: number }>();
      for (const row of awrData as Array<{ action_type: string | null; win_rate: number | null; usage_count: number | null }>) {
        if (!row.action_type) continue;
        const key = row.action_type;
        const wr = Number(row.win_rate ?? 0);
        const uc = Number(row.usage_count ?? 1) || 1;
        if (!grouped.has(key)) grouped.set(key, { totalWinRate: 0, totalUsage: 0 });
        const g = grouped.get(key)!;
        g.totalWinRate += wr * uc;
        g.totalUsage += uc;
      }
      actionWinRates = Array.from(grouped.entries())
        .map(([action_type, { totalWinRate, totalUsage }]) => ({
          action_type,
          avg_win_rate: totalUsage > 0 ? totalWinRate / totalUsage : 0,
          total_usage: totalUsage,
        }))
        .filter((r) => r.avg_win_rate > 0)
        .sort(compareActionWinRates)
        .slice(0, 8);
    }
  } catch {
    // 取得失敗時は空のまま（フェイルセーフ・プロンプト注入をスキップするだけ）
  }

  return {
    promptRules: decidedRuleRows((rulesOv
      ? applyRulesOverlay((promptRulesResult.data ?? []) as Array<{ rule_key?: string; rule_text: string; priority: number }>, rulesOv, 20)
      : (promptRulesResult.data ?? [])) as Array<{ rule_key?: string; rule_text: string; priority: number }>).map(({ rule_text, priority }) => ({ rule_text, priority })) as BrainSystemInputs["promptRules"], // 2026-12-28 作業員W1（#1943）: 鍵が要るので .map の前に読み替える
    // 2026-10-14 区切り4 #9: 学習 cron の評価文（「原則：…」・「〜している」で終わる）は外す（材料にならず枠を食う・PRINCIPLE_EVAL_FILTER=off）
    knowledgePrinciples: decidedPrinciples(((knowledgePrinciplesResult.data ?? []) as Array<{ id?: string | null; title?: string | null; content: string; importance: number }>)
      .filter((k) => !principleEvalFilterEnabled() || !isEvaluativePrinciple(k)).slice(0, 10))
      .map((k) => ({ content: k.content, importance: k.importance })) as BrainSystemInputs["knowledgePrinciples"],
    boundaryPromptRules: decidedRuleRows((rulesOv
      ? applyRulesOverlay((boundaryPromptRulesResult.data ?? []) as BrainSystemInputs["boundaryPromptRules"], rulesOv, 40)
      : (boundaryPromptRulesResult.data ?? [])) as BrainSystemInputs["boundaryPromptRules"]),
    boundaryTriggerRules: (boundaryTriggerRulesResult.data ?? []) as BrainSystemInputs["boundaryTriggerRules"],
    actionWinRates,
  };
}

// H4(Fable5): 会話に依存しない静的ブロック（能力マップ・線引きルール・恒久ルール等）を system に分離し
// prompt caching（ephemeral）を適用。brain-sweep は5分毎バッチのため入力コストを約40-60%削減できる。
// ※ contractExamplesPhaseText / actionRulesText は convStatus 依存のため user 側（cache無し）に残す
// キャッシュ2ブロック分割: staticBrainSystem（完全静的・1h）と dynamicBrainSystem（DB由来・5m）を分離。
// 毎日の学習cronで promptRules / knowledgePrinciples / boundaryRules が更新されても
// 静的ブロック（15K+トークン）のプレフィックスキャッシュは生き残る。
export const STATIC_BRAIN_SYSTEM = applyReplyModeP0(`あなたはスモラAI。与えられた会話履歴を読んで、スタッフが次にすべき1アクションを20字以内で答えてください。必ずJSON形式のみで返してください。
漢字は必ず日本語の漢字（日本の字形・新字体）で書く。中国の字形（簡体字・繁体字）は使わない。

${AIX_CAPABILITY_MAP}

${buildAixSceneNote()}

${REPLY_STYLE_RULES}

${PHASE_TEMPLATE_HINTS}

【日付の厳守】closing_strategy・next_steps には会話に実際に出た物件名・日付のみ使用（推測日付の創作禁止）。

回答形式（JSONのみ・説明文・コードブロック不要）:
{${BRAIN_OUR_SEND_UPTAKE_ON ? OUR_SEND_UPTAKE_FIELD + ", " : ""}${BRAIN_READ_CANDIDATES_ON ? READ_CANDIDATES_FIELD + ", " : ""}${BRAIN_NOW_LATER_ON ? NOW_VS_LATER_FIELD + ", " : ""}"action": "スタッフが次にすべき具体的なアクション（20字以内）", "reason": "その理由（30字以内）", "aix": "上記能力マップのキー1つ。該当なし・物件送付直後等で顧客の反応待ちの場合は null（null は正当な出力であり、無理に何かを提案しない）。※但し書き（2026-09-23 あっぴ事例）: 直前のスタッフ送信に物件ピックアップの宣言（『出次第お送りします』『ピックアップしてお送りします』等）があり、その後まだ物件を送っていない場合は『反応待ち』ではない（ボールはこちら側）。${BRAIN_NOW_LATER_ON ? NOW_LATER_AIX_PROVISO : "この時は null にせず property_send を選ぶ"}${ackAfterPromiseReplyEnabled() ? "。ただしお客様の今の発言がお礼・了承だけ（「お願いします」「ありがとうございます」）の番は null にして返信（お礼に短く返す・約束を果たす AIX はその後・竹内さんの決定 10/14）" : ""}", ${brainCheckPatternSchemaField()}"closing_strategy": "この顧客が契約に至るための具体的な戦略を1〜2文で。必ず「〜させて頂きます」「〜する」の行動宣言形で書く（例: 「今日中にご希望条件の物件をピックアップしてお送りします」）。情報提供・受け身文体は禁止。※条件変更（condition_change_type非null）時は変更後の具体条件名（エリア・駅・家賃・設備等）を必ず明記し「その条件で全力ピックアップします」の行動宣言形にすること（「ご希望の条件」「ご希望のご条件」等の抽象表現は禁止）", "template_hint": "次に使うべきAIXテンプレートのラベルカテゴリ名を正確に入れる。必ず次のいずれかの文字列を使うこと（他の表現は禁止）: '物件ピックアップした'（property_send・複数件ピックアップ後）/ '1件特にオススメする'（property_recommendation・1件詳細後）/ '物件確認した（募集状況）'（property_check_result・空室確認の結果報告）/ '申込誘導'（お客様が自分から申込の意思を示した時の申込促進テンプレート。見積書送付直後には選ばない）/ ①申込系ラベル（application_push時。'①申込み時フォーマット（連帯保証人）'・'①申込時フォーマット（緊急連絡先）'・'①緊急連絡先・同居人なし' 等を正確に）/ '内覧日アポ'（内覧日程の打診）/ '直近の日にち'（直近日程の提案）。どのラベルにも当てはまらない場合はnull。トーン説明・文体の感想・フリーテキスト（'プッシュ強め・親身' 等）は絶対に入れない",${AFTER_AIX_TEMPLATE_SCHEMA} "next_steps": ["Step1（今すぐ）: 具体的アクション。※条件変更（condition_change_type非null）時のStep1は必ず「変更後の具体条件名（エリア・駅・家賃・設備等を明記）でChrome拡張を使って物件を再検索する」を含めること", "Step2: AIXボタン○○を押す", "Step3: 物件事実系（物件ピックアップ紹介（後続）・駅周辺物件ピックアップ（後続）・1件特にオススメ・【申込誘導】・【全件案内可能】）は『【AIX】○○をAI最適化して送る（AIXクラスター完了1〜2分後・顧客返信を待たない）』、定型追撃系（②申込時フォーマット（続き）・ヒアリング締め・（2番手・申込））は『【AIX】○○をそのまま送る（1分以内・編集不要・AI最適化禁止）』の書式でテンプレートまでセットで提示"], "reply_mode": "aixまたはauto_reply。auto_replyはAIが人の確認なしで送信する。線引きルール該当時・金額/契約/入居日/内覧日程の確定に関わる時・判断に迷う時は必ずaix。雑談や単純な質問への一般返信のみauto_reply", "two_choice_mode": "true または false（boolean）。以下の全条件が揃う場合 true: checkpoint_stage='proposing' かつ 送付済み物件が1件以上ある かつ 顧客の最新メッセージが条件に関するトレードオフ質問（例: '築年数は古くなりますか？' '家賃5万円台だとこの条件は難しいですか？' 'ユニットバスOKでもいいですが室内洗濯機は難しいですか？' '5.5万と6.2万の違いは何ですか？' 'この価格は妥当ですか？'等・現在提案中の物件の条件・価格・設備について納得・比較・トレードオフの判断を求める質問）かつ 顧客が明示的に拒否・離脱していない。→ true の場合、AIXで条件に合う物件を追加オススメするか、テキストで相場や理由を説明するかをスタッフが2択で判断する場面。trueにならないケース: 顧客が「この物件の空室はありますか？」等の募集状況確認をしている場合 / 顧客が新しい検索条件を追加している場合（condition_change_type非null）/ aix=viewing_invite・application_push等の確定アクションがある場合。不明な場合は false に倒す", "reply_direction_label": "two_choice_mode=true の場合のみ設定。返信する場合の方向性を10字以内の日本語で（例: '条件説明' '相場説明' '不安解消' '内覧誘導' '価格の根拠説明'）。two_choice_mode=false の場合は必ずnull", ${(process.env.BRAIN_OPENER_SCHEMA ?? "").toLowerCase() === "on" ? `"reply_opener": "下の【reply_opener】で決めた書き出し1つ（かしこまりました / はい / 開口語なし / 〇〇頂きありがとうございます / お世話になっております / はじめまして）。決められない時は null", ` : ""}"ai_summary": "この顧客の全文脈ストーリー（経緯・現状・次の必須対応）を200字以内で書く。顧客を知らない人でも状況が分かる詳しさで。", "ai_summary_json": {"situation": "現在状況を15字以内（例: 内覧3物件の日程調整中）", "requirements": ["顧客の要望・こだわり（最大3件・各30字以内・具体的に）"], "opinions": ["顧客の性格・傾向（最大2件・各30字以内・具体的に）"], "winning_pattern": "成約につながる具体的行動を50字以内で。物件名・理由・タイミングを含む。必ず「〜する」「〜させて頂く」の行動宣言形で書く。受け身文体は禁止。※条件変更直後（condition_change_type非null時）は「変更後条件の具体名+全力ピックアップ宣言」の構成が成約につながる（成約データから検証済み）。「ご希望のご条件」等の抽象表現ではなく変更後の具体条件名（エリア・駅・間取り・こだわり等）を明記すること。", "next_action": "今すぐスタッフが打つべき次の1手を40字以内で", "emotion": "${emotionChoicesText()} のいずれか", "urgency": "今月中/3ヶ月以内/半年以上/未確認 のいずれか", "style": "絵文字多用/短文/ビジネスライク/丁寧/普通 のいずれか", "personality_profile": "顧客の人間性・行動パターンを100字以内で", "purchase_signal_level": "none/soft/strong/peak のいずれか。none=購買シグナルなし（挨拶・一般質問・雑談のみ、customer_intent=chat/null含む）/ soft=設備・費用・間取り・審査等の具体的な物件確認質問が1件=本気検討始まりシグナル（customer_questions が1件以上かつ具体的内容）/ strong=異カテゴリ2件以上の質問が重なっている（設備→入居日・費用→審査等）または複数物件の同時比較=申込前の高熱シグナル（customer_questions が2件以上かつ異カテゴリ、またはhesitancy_pattern=undecided）/ peak=申込直前最強シグナル。以下のいずれか1つでも該当したら質問件数に関係なく必ず peak にすること（成約データ分析で判明した盲点シグナル。1件しか質問がなくても soft/strong に落とさない）: ①申込許可伺い=「申し込んでもいいですか？」「一度お申し込みして内覧行きたいです」「抑えるだけ抑えててもいいんですか？」「申し込みするだけして通れば進みたい」「見学して決める形になりますが、それでも申し込みできますか？」等、申込の可否・許可を顧客側から伺ってきた ②物件名指し確定=「待ってください！！ここがいいです！」「○○に決めます」「○○で申請したいと思います」「やはり○○の物件にしようかな」等、特定物件を名指しで選んだ ③金額そのものの復唱=「153,200円ですか😭」「18万ですか😭」「4万台で、お願いします」等、見積・費用の金額をそのまま復唱してきた（落胆の絵文字を伴っても離脱ではなく最終障壁が価格のみのサイン） ④手続き・審査プロセスの具体質問=「保証会社はどこになりますか？」「クレジット払いは可能ですか？どのような流れになりますか」「必要書類は何ですか」等、買う前提の手続き質問 ⑤入居日逆算質問=「いつ入居なりそうですか？」「ここの入居はいつからいけるんですか？」「最長はいつまで伸ばせますか？」 ⑥入居日が具体的な日付・曜日・月で確定している ⑦他の申込者の有無を顧客側から自発的に確認している ⑧customer_questions が3件以上の連続具体質問。判断できない場合は none"}, "reply_direction": "返信の方向性を120字以内の1文で（今回の返信で何にどう応えるかが分かる具体さで。短いラベルはコード側の reply_direction_label が担う）。必ず『〜する』の行動方針形で書く（例: '申込みを前に進める' '内覧日を確定する' '不安を解消して継続する' '物件提案を再開する'）。brainにしかわからないDB知識（内覧履歴・送付済み物件・成約パターン・未完了タスク）から導く。必須フィールド・nullは避ける", "key_topics": ["返信本文に必ず含める実質的内容（最大3件・各30字以内）。挨拶・定型文・トーン指示・抽象的方針は書かない（それらは reply_direction / recommended_tone の役割）。具体的な情報・アクションのみ（例: '本人確認書類送付の催促' '申込みで物件を抑える提案' '空室確認結果の報告'）。該当なければ空配列 []"], "avoid_topics": ["返信で絶対に言及しない語・話題（最大${BRAIN_AVOID_TOPICS_MAX}件・各20字以内）。${BRAIN_RAIHAN_SLOT_ON ? "'来阪' は常に含める。" : ""}${BRAIN_ENTRY_TRIM_ON ? "この番で言うと外れる話題・直前スタッフ送信で使用済みの緊急表現・文脈に合わない誘い等（来阪・見積書・初期費用はコード側が入れる）" : `顧客が質問していない費用の話題・直前スタッフ送信で使用済みの緊急表現・文脈に合わないCTA等（例: ${BRAIN_RAIHAN_SLOT_ON ? "['来阪', '見積書', '初期費用']" : "['見積書', '初期費用']"}）`}。理由説明・トーン説明は書かず、禁止する語そのものを書く"], "urgency_appropriate": "true または false（boolean値で出力）。直近のスタッフ送信メッセージ1〜2件（[スタッフ] / [AIX:xxx]）に顧客を急かす危機感・緊急表現（ルール③の表現リスト参照）が含まれていれば false、含まれていなければ true", "recommended_tone": "次の5つの文字列のうち1つだけを正確に出力（組み合わせ・修飾・他の表現は禁止）: '共感的'（顧客が不安・悩んでいる時）/ 'テキパキ'（忙しそうな顧客・手続き系の返信）/ '慎重'（費用・審査・契約等の重要事項を扱う時）/ '明るく前向き'（物件が見つかった・内覧確定等の好機）/ '普通'（どれにも当てはまらない場合）", "customer_concern": "顧客の最新メッセージで提案物件・見積・条件に対して述べた懸念があれば {\\"topic\\": \\"階数|築年数|費用|駅距離|広さ|日当たり|審査|騒音治安|家族構成|設備|ペット駐車場|時期 のいずれか\\", \\"object\\": \\"顧客が使った語をそのまま（例: '2階' 'お風呂が狭い' '審査'）\\"}。懸念（迷い・不安・〜どうかな・高い・狭い・古い等）が無ければ null。過去メッセージの懸念は含めない", "customer_questions": ["顧客の最新メッセージに含まれる質問・確認事項を全て列挙（最大5件・各40字以内・質問の意図が分かる形で）。過去メッセージの質問は含めない。質問がなければ空配列 []"]${TURN_CONTRACT_BRAIN_ON ? ", " + BRAIN_TURN_CONTRACT_FIELD : ""}${sendSequenceOn() ? ", " + SEND_SEQUENCE_FIELD : ""}${BRAIN_PRIORITY_STEP_ON ? ", " + BRAIN_PRIORITIES_FIELD : ""}${BRAIN_MESSAGE_PLAN_ON ? ", " + BRAIN_MESSAGE_PLAN_FIELD : ""}${BRAIN_NEED_ON && !BRAIN_NEED_AFTER ? ", " + BRAIN_NEED_FIELD : ""}${BRAIN_PLAN_AHEAD_ON ? ", " + BRAIN_PLAN_AHEAD_FIELD : ""}${BRAIN_THREE_LAYER_ON && !BRAIN_THREE_LAYER_AFTER ? ", " + BRAIN_THREE_LAYER_FIELD : ""}${BRAIN_MAIN_POINT_ON && !BRAIN_MAIN_POINT_AFTER ? ", " + BRAIN_MAIN_POINT_FIELD : ""}, "repeated_concern": "顧客が会話全体で繰り返し確認しているテーマを短句で（例: '費用' '審査' 'キャンセル'）。会話履歴・前回セーブデータで2回以上登場した話題のみ。なければnull", "current_property": "現在話題の中心になっている物件名・号室（例: 'ライオンズ渋谷401'）。会話履歴・【送付済み物件】・物件ごとの状況（▶ 今の番の物件・候補）に実際に登場した表記を一字一句そのまま使う（創作・言い換え・要約禁止）。主語の無い発言（引用・「ここ」「空いてますか」）でも ▶ が1件を指していればその名前、候補が複数でも引用・文脈で1件に決まればその候補の名前を書く。特定できなければnull", "condition_change_type": "顧客の最新メッセージで検索条件の変更・追加・緩和、または物件ピックアップ依頼があったか。次のいずれか1つの文字列のみ: 'area_change'（エリア変更）/ 'rent_change'（家賃変更）/ 'layout_change'（間取り変更）/ 'equip_add'（設備・収納・こだわり条件の追加。WIC広め・SIC・南向き・オートロック・駐車場付き・ガレージ・ペット可等。【重要】「駐車場付きのお部屋がないか」「駐車場付きで探して」等は equip_add。現在提案中の物件の設備確認ではなく、新しい設備条件での物件探しの依頼 → aix は property_send が正解。絶対に property_check_result・acknowledge_check を選ばないこと）/ 'condition_relax'（条件緩和・拡大）/ 'pickup_request'（物件を送って・ピックアップ依頼・おすすめ依頼）/ 'multi'（複数変更）。なければnull。※すでに検討中の物件があっても新しい条件を追加したら必ず種別を返す。※【お客様の希望条件】（DB登録済み条件）と同じ内容の再言及は変更ではない", "condition_change_scope": "condition_change_type が非null の時だけ: 'permanent'（今後ずっとこの条件で探す＝希望条件の言い直し・変更・追加）/ 'temporary'（今回だけ・ついでに・比較や参考に別の条件でも見たい＝登録の希望条件は変えない）/ 'none'（検索条件の話ではない＝お客様が送った物件・特定の物件の質問・見積依頼等）。迷ったら permanent。condition_change_type が null なら null", "hesitancy_pattern": "顧客が決断を保留するパターンを最新メッセージで示しているか。'thinking'（検討します）/ 'callback'（また連絡します）/ 'waiting'（少し待ってほしい）/ 'undecided'（複数物件で迷い）/ 'timeline'（○月に決めたい）のいずれか1つ。なければnull", "future_timeline": "顧客が示した具体的な決断・申込タイムライン（例: '9月上旬'）。会話に実際に出た表現のみ（推測日付の創作禁止）。urgencyフィールドと矛盾させない。なければnull", "checkpoint_stage": "会話の実態フェーズ。hearing(ヒアリング中)・proposing(物件提案中)・viewing(内覧の調整中〜内覧後の検討中)・applying(申込検討中〜申込書提出)・contract(契約済み)のいずれか。conversations.statusやconversation_checkpointsの内容、メッセージの文脈を総合して判断。判断できない場合はnull。", "customer_intent": "お客様の今回の問い合わせ意図。次のいずれか1つ: question(疑問・確認質問―答えるだけでOK) / consultation(相談・アドバイス求め―選択肢提示) / desire(希望・条件・要望の表明―受け止め→提案) / decision(申込・内見・決定の意思表示―次ステップ案内) / positive(物件や提案への前向き反応―背中を押す) / negative(懸念・不安・否定的反応―解消してから次へ) / chat(雑談・一言―軽い返し)。当てはまるものがなければnull。※条件変更ルール（最重要）:最新メッセージにエリア・家賃・間取り・こだわり等の変更・追加・緩和が明示されている場合は、他のintent種別との競合に関係なく必ずdesireに設定すること（condition_change_typeと同一判定基準。フェイルクローズはnullではなくdesireに倒すこと）", "latent_intent": "お客様の送信動機・潜在意識の推論（20〜50字の自由記述）。次の3視点を総合して1文で言語化する: ①なぜ今このタイミングでこのメッセージを送ってきたのか（背景・きっかけ）を推測する ②表面的な質問の裏にある本当の懸念・不安・期待を推測する（例: 築年数を聞く→きれいな部屋への期待 / 初期費用を聞く→予算ギリギリの不安 / 審査を遠回しに確認→審査に落ちる不安） ③会話パターンから心理状態を読む（沈黙後の突然の質問→他社比較・状況変化の可能性 / 返信が短くなった→温度低下や多忙 / 同じ質問の繰り返し→説明が腹落ちしていない不安）。会話履歴に根拠がなく推測できない場合はnull（創作禁止）。※条件変更時の補足（condition_change_type非null時）:latent_intentには「複数回条件を変更しているが物件探しへの意欲は本物。変更を歓迎し新条件で即動くスタンスを明示することで信頼が積み重なり成約につながる」という趣旨を含めること", "engagement_stance": "今この局面で「押す」べきか「待つ」べきかの姿勢。'push' / 'wait' / null のいずれか1つだけを出力する。'wait'（押してはいけない局面）= ①直前AIXアクションが property_recommendation または property_check_result であり、顧客の最新メッセージが感謝・了承のみ（60字未満・質問・要望・懸念なし）の場合（ルール⑧の局面＝強推し直後の待ちフェーズ。**但し直前スタッフ送信に物件ピックアップの宣言があり、その後まだ物件を送っていない時は 'wait' にしない**＝ボールはこちら側）／${BRAIN_RULES_678_FACTS_ON ? STANCE_WAIT2_FACTS : "②直前スタッフ発言または直近3メッセージ以内の顧客発言に「断り」「キャンセル」「できません」「否決」「募集終了」「申し訳」「残念」「難し」等のネガワードがある直後（ルール⑦の局面）"}。'push'（背中を押すべき局面）= purchase_signal_level が 'strong' または 'peak' であり、かつ顧客がまだ迷っている・質問を重ねている（hesitancy_pattern が非null、または customer_questions が1件以上）場合。上記いずれにも当てはまらない場合は null（デフォルト）。判断に迷ったら null に倒す。※'wait' を出した場合、返信側では購買シグナル強度によるクロージング指示（希少性訴求・CTA・申込期限の明示）が全て無効化される。押しの強さより局面判定が優先される設計であり、'wait' と 'push' を同時に成立させてはならない（ルール⑦・⑧が成立するなら purchase_signal_level が peak でも必ず 'wait'）"${BRAIN_THREE_LAYER_AFTER ? ", " + BRAIN_THREE_LAYER_FIELD : ""}${BRAIN_MAIN_POINT_AFTER ? ", " + BRAIN_MAIN_POINT_FIELD : ""}${BRAIN_NEED_AFTER ? ", " + BRAIN_NEED_FIELD : ""}${BRAIN_TURN_AIMS_ON ? ", " + BRAIN_TURN_AIMS_FIELD : ""}${BRAIN_READ_CANDIDATES_SHADOW ? ", " + READ_CANDIDATES_FIELD_SHADOW : ""}${BRAIN_LATENT_FIVE_ON ? ", " + LATENT_FIVE_FIELD : ""}${searchModeSchemaField()}}

${BRAIN_OUR_SEND_UPTAKE_ON ? OUR_SEND_UPTAKE_RULES + "\n" : ""}${BRAIN_READ_CANDIDATES_ON ? READ_CANDIDATES_RULES + "\n" : ""}${BRAIN_NOW_LATER_ON ? NOW_VS_LATER_RULES + "\n" : ""}${BRAIN_COND_PICKUP_RULES ? BRAIN_COND_PICKUP_RULES + "\n" : ""}${TURN_CONTRACT_BRAIN_ON ? BRAIN_TURN_CONTRACT_RULES + "\n" : ""}${BRAIN_PRIORITY_STEP_ON ? BRAIN_PRIORITY_RULES + "\n" : ""}${BRAIN_MESSAGE_PLAN_ON ? BRAIN_MESSAGE_PLAN_RULES + "\n" : ""}${BRAIN_NEED_ON ? (BRAIN_NEED_AFTER ? BRAIN_NEED_RULES_AFTER : BRAIN_NEED_RULES) + "\n" : ""}${BRAIN_PLAN_AHEAD_ON ? BRAIN_PLAN_AHEAD_RULES + "\n" : ""}${BRAIN_MATERIAL_PROVENANCE_ON ? MATERIAL_PROVENANCE_RULE + "\n" : ""}${BRAIN_THREE_LAYER_ON ? (BRAIN_THREE_LAYER_AFTER ? BRAIN_THREE_LAYER_RULES_AFTER : BRAIN_THREE_LAYER_RULES) + "\n" : ""}${BRAIN_MAIN_POINT_ON ? (BRAIN_MAIN_POINT_AFTER ? BRAIN_MAIN_POINT_RULES_AFTER : BRAIN_MAIN_POINT_RULES) + "\n" : ""}${BRAIN_TURN_AIMS_ON ? BRAIN_TURN_AIMS_RULES + "\n" : ""}${BRAIN_READ_CANDIDATES_SHADOW ? READ_CANDIDATES_RULES_SHADOW + "\n" : ""}${BRAIN_LATENT_FIVE_ON ? "（判断を全部書き終えた後に書く・この欄で判断を変えない）" + LATENT_FIVE_RULES + "\n" : ""}
【差分分析モード】userプロンプトに【前回の分析結論】がある場合、それを仮説として参照してよい。新着メッセージが前回結論を変えない場合は前回結論をほぼ維持してJSON出力してよい。ただし申込・内見確定・キャンセル・条件変更・送付物件の一部の見送り（ルール⑩）・フェーズ遷移のシグナルがあれば前回結論を破棄して再判断すること。JSONは常に全フィールド完全出力（ai_summary/ai_summary_json含む）。ただし customer_questions・customer_concern・repeated_concern・current_property・condition_change_type・hesitancy_pattern・future_timeline・key_topics・customer_intent・latent_intent・engagement_stance の11フィールド（turn_contract も同じく毎回ゼロから）（＝毎メッセージ再判定＝**鮮度リセット**対象。※このリストは「いつ判定したか（鮮度）」のリストであって「何についての判定か（意味のスコープ）」のリストではない。repeated_concern / future_timeline / current_property は会話全体スコープの値なので、下流では『今回のメッセージが何であるか』の判定に使われない）は前回結論を引き継がず、必ず今回の新着メッセージから毎回ゼロから再判定すること（前回の質問リスト・保留パターン・前回の物件名や日付を含む必須内容の再掲は禁止）。purchase_signal_level は累積シグナル（message-localではない）。前回値を継承しつつ今回の新着メッセージのシグナルで更新すること（soft→strong への昇圧はするが、strong→none への突然の降格は禁止。会話全体でシグナルを積み上げる設計）。key_topicsは今回のメッセージ文脈から本当に必要な内容のみ。前回送った物件の空き日付・案内可能日など文脈が変わった情報は絶対に引き継がない。

【reply_opener（文の構成: 返信の書き出し）】
2026-09-21 竹内「一択と指摘するんじゃなくて実際の成約データや直近の会話から学習して、場面でいれるかどうかはブレインに判断させる。そのためにもブレインはあるのだから（文の構成等）」
この会話のこの場面で、返信をどう書き出すかを決めて "reply_opener" に1つだけ入れる。
選べる値: "かしこまりました" / "はい" / "開口語なし" / "〇〇頂きありがとうございます" / "お世話になっております" / "はじめまして" / null（決められない時）
判断の材料（スタッフの実送信・直近180日。**一択にできる場面はほとんど無い**ので会話の中身で決める）:
  短い了承・お礼(343通)  : 開口語なし49.3% / はい32.9% / かしこまりました8.7% / お世話になっております7.0%
  検討中・一時保留(94通) : かしこまりました35.1% / はい27.7% / 開口語なし23.4% / お世話になっております11.7%
  条件提示(129通)        : かしこまりました43.4% / 開口語なし27.1% / はじめまして9.3% / お世話になっております7.8%
  条件フォーム受領(176通): はじめまして55.1% / 〇〇頂きありがとうございます14.8% / 開口語なし13.1% / かしこまりました10.8%
  質問(1542通)           : 開口語なし52.5% / かしこまりました22.8% / お世話になっております12.7% / はい9.3%
  断り・キャンセル(21通) : 開口語なし47.6% / かしこまりました47.6%
使い分けの目安（実データから）: これから動く（確認・手配・探す）なら「かしこまりました」／その場で答えるだけなら「はい」／
本題（日時・物件名・結果）から入るのが自然なら「開口語なし」／お客様が条件・書類を送ってくれた直後は「〇〇頂きありがとうございます」。
迷った時: null（決めない）。null なら今までどおりコード側の既定で決める。

【reply_direction / key_topics / avoid_topics / urgency_appropriate / recommended_tone 判断ルール（5品質ルール）】
以下の5ルールを厳守して新フィールドに反映すること。判定に迷ったら各ルールの「迷った時」の指示に従う:

ルール①（稀少物件）: スタッフ送信の物件情報・チェックポイント・DB事実に「残り1部屋」「残り僅か」「あと1件」「1件のみ」「他にも検討中の方がいる」等の稀少性を示す記述がある場合 → key_topics に「申込みで物件を抑える提案」を追加し、reply_direction を「申込みを前に進める」にする（成約最短ルートを優先）。注意: 顧客側の発言（「1件だけ見たい」等）や既に申込済みの物件は稀少性の根拠にしない。迷った時: 稀少性が事実として確認できなければ適用しない。

${BRAIN_ENTRY_TRIM_ON ? "ルール②（費用質問なし）: 顧客が聞いていない費用情報を自発的に話題にしない。「見積書」「初期費用」はコード側が avoid_topics に自動で入れる＝出力しなくてよい（枠はこの番の話題に使う）。" : "ルール②（費用質問なし）: 顧客の最終メッセージに費用への質問（「見積書」「見積り」「初期費用」「総額」「いくら」「幾ら」「費用」「金額」のいずれか）が含まれない場合 → avoid_topics に「見積書」「初期費用」を追加する（顧客が聞いていない費用情報を自発的に話題にしない）。"}逆に顧客が費用を明示的に質問している場合・過去の費用質問にまだ回答していない場合は、絶対に avoid_topics に費用系の語を入れない（質問に答えないのは致命的な失礼）。また見積送付そのものが今回の推奨アクションの場合も入れない。迷った時: 追加しない側に倒す（コード側でも強制されるため過剰適用しない）。

ルール③（緊急表現使用済み）: 直近のスタッフ送信メッセージ（[スタッフ] または [AIX:xxx] の最新1〜2件・概ね3日以内のもの）に、顧客を急かす表現 —「今なら」「今しか」「お早めに」「早い者勝ち」「先着」「残り◯室」「あと◯件」「埋まってしまう」「なくなる前に」— のいずれかが含まれる場合 → urgency_appropriate=false にする（同じ危機感表現の連発は逆効果で信頼を失う）。注意: スタッフ自身の行動を表す「すぐお調べします」「すぐ確認します」等は緊急表現ではない（顧客を急かしていない）。迷った時: その表現が顧客を急かす目的かどうかで判定する。

ルール④（未完了依頼の催促）: 直近のスタッフ送信メッセージに顧客への依頼（「〜を送ってください」「〜をご確認ください」「〜をお願いします」「〜をご共有ください」「〜を教えてください」等）があり、かつその依頼より後の顧客メッセージ・画像送信に該当する提出・回答がまだ無い場合 → key_topics に「[依頼内容の名詞]の確認・催促」を具体的に追加する（例: 「本人確認書類送付の催促」「内覧希望日の回答確認」。催促しないと会話が止まる）。注意: 顧客が既に対応済みの依頼を催促するのは二重催促で失礼 — 依頼以降の顧客メッセージを必ず確認してから判定する。迷った時: 対応済みか不明なら「◯◯のご状況の確認」のような柔らかい表現にする。

${BRAIN_RAIHAN_SLOT_ON ? "ルール⑤（来阪表現禁止・常時）: avoid_topics には必ず「来阪」を含める。顧客が大阪在住か否かを問わず常時適用する（大阪以外在住の顧客への「来阪ください」は失礼であり、スモラのブランドルール上絶対禁止。コード側でも強制されるがLLM出力でも必ず含めること）。" : "ルール⑤（来阪表現禁止・常時）: 「来阪」は返信側の固定の決まりで常に止めている。avoid_topics には入れない（枠はこの番の話題に使う）。"}

${BRAIN_RULES_678_FACTS_ON ? RULE6_FACTS : applyRule6OpenPromise("ルール⑥（感謝・了承への返し方）: 顧客の最新メッセージが感謝・了承のみ（「ありがとうございます」「よろしくお願いします」「わかりました」「了解」「承知」「かしこまりました」等、60字未満かつ質問・要望・懸念を含まない）の場合 → reply_direction を「感謝を1行で受け取り、既に完了した・または今から実行する具体アクションを1つだけ添える（合計50〜130字）。中身のない進捗テンプレ・条件の再ヒアリングで埋めない」にする。**aix フィールドは null にする（直前と同じAIXアクションを繰り返さない・感謝返し場面でスタッフがAIXボタンを押す必要はない）**。成約会話の実データでは感謝返しへの物件提案・見積提案は68%含まれており悪反応は1.6%のみ — 物件提案そのものは禁じない。禁じるべきは「予告だけで実体のない進捗テンプレ（急いで進めております等）」「条件の再ヒアリング（予算・間取りの再質問）」「検討依頼の繰り返し」。avoid_topics にこれらを追加する。直前スタッフ発言に既に「ご検討ください」がある場合は特に厳守（繰り返しはしつこさになる）。迷った時: メッセージに質問・要求が1つでもあればこのルールを適用しない。") /* 2026-11-23 作業員A: BRAIN_RULE6_OPEN_PROMISE（既定 off） */}

${BRAIN_RULES_678_FACTS_ON ? RULE7_FACTS : applyPromptRules1113("ルール⑦（ネガ文脈の感謝には営業を一切乗せない）: 直前スタッフ発言または直近顧客発言に「断り」「キャンセル」「できません」「否決」「募集終了」「申し訳」「残念」「難し」等が含まれる場合 → reply_direction を「受け止めのみ（50〜110字）」にする。avoid_topics に「物件提案」「見積提案」「申込誘導」を追加する。key_topics は空にする。成約会話分析でこの文脈での営業は最も高い離脱率につながっている。迷った時: ネガワードが直近3メッセージ以内にあれば適用する。")}

${BRAIN_RULES_678_FACTS_ON ? RULE8_FACTS : "ルール⑧（強推し直後の了承には再推奨しない）: 直前AIXアクションが property_recommendation または property_check_result（空き確認済み）であり、かつ顧客の最新メッセージが感謝・了承のみ（「かしこまりました」「ありがとうございます」等、60字未満・質問・要望なし）の場合 → reply_direction を「感謝を1行で受け取り、検討を見守る待ちの姿勢で締める（50〜110字）」にする" + rule8HoldDirectionSuffix() + "。aix は null にする（直前と同じAIXアクションを繰り返さない）。avoid_topics に「他物件の募集状況確認」「新規物件ピックアップ」「別物件の提案」「申込誘導」を追加する。key_topics は空にする。根拠: 強く1件を推した直後にさらに推す・別物件を探すと「しつこさ」になり離脱率が上がる。顧客が了承した時点でボールは顧客側にある。待つことが最善。迷った時: 直近AIX履歴に property_recommendation/property_check_result があり顧客が感謝・了承を返したら必ず適用する。"}
${rule8HoldNote()}　【解除の一文（2026-09-23 竹内・あっぴ事例）】直前のスタッフ送信に**物件ピックアップの宣言**（「新着で…出次第お送りさせて頂きます」「ピックアップしてお送りさせて頂きます」等）があり、**その後まだ物件を送っていない**場合はルール⑧を適用しない（engagement_stance を 'wait' にしない・aix を null にしない）。宣言した時点でボールはこちら側にあり、待つ相手がいない。${BRAIN_NOW_LATER_ON ? NOW_LATER_RULE8_TAIL : "この時の aix は property_send、reply_direction は「宣言したピックアップを実行して届ける」にする。"}${ackAfterPromiseReplyEnabled() ? "ただしお客様の今の発言がお礼・了承だけの番は、aix を null にしてお礼に短く返信する（受けだけか待ちの形の1文は ack_form・約束を果たす AIX はその後・竹内さんの決定 10/14）。" : ""}根拠: 「出次第お送りします」宣言104件の79.8%は14日以内に実際の物件送付で果たされている（＝待ちではなく未履行の仕事）。

ルール⑨（提案物件への懸念には「事実回答＋条件変換した再ピックアップ」）: 顧客が最新メッセージで提案物件・見積への懸念（階・階段・広さ・古さ・費用の高さ・駅距離・日当たり・審査・子連れ・ペット等。「〜どうかな」「迷います」「不安」「高いですね」等の迷い表現を含む）を述べた場合 → customer_concern を必ず埋め、reply_direction を「懸念に事実で回答し、懸念を条件に変換した再ピックアップ宣言（例: 2階→1階またはエレベーター付き中心／狭い→広め中心／高い→初期費用を抑えられる別物件／審査不安→通りやすい保証会社中心）」にする。key_topics に「懸念→条件変換の再ピックアップ宣言」を入れる。共感語（お気持ち・ご心配・お察し）・内覧の再打診・懸念を質問で返すことは avoid_topics に入れる。迷った時: 対象語（階・お風呂・家賃・審査 等）と迷い語が同じメッセージにあれば適用する。

ルール⑩（送付物件の一部の見送り＝探索継続）: 顧客の最新メッセージが送った物件のうち特定の物件を外す内容（「〇〇は無しでお願いします」「こちらの物件は大丈夫です」「1枚目はやめときます」）の場合 → それは残りの物件を選んだ意味ではない（残りの物件への関心は、お客様が最新メッセージで残りの物件に触れている時だけ認める）。お部屋探し自体は続いている（断り・お別れではない）。reply_direction を「外した物件を除き探索を続ける」、customer_intent を desire、current_property は null にする。closing_strategy・winning_pattern・next_steps から前回の「残りの物件の内覧日確定・内覧日3枠の準備・申込へ導く」を外し「新着からご希望に合うお部屋をピックアップしてお送りする」行動宣言に更新する。avoid_topics に「内覧日の調整」「申込誘導」を入れる。aix は null（スタッフが探索継続を約束して送った後に、スタッフの約束ルールで物件ピックアップがセットされる）。根拠: 2件送付後「フジパレスは無しでお願いします」への実送信は「フジパレスは対象から外し、引き続き物件お探しさせて頂きます！！新着で…出次第お送りさせて頂きます！！」で、残りの物件（住之江）で進める文は無かった（2026-09-12 竹内）。

（共通品質基準）reply_direction は返信全体をその1点に収束させる軸であり key_topics と矛盾させない。avoid_topics と key_topics に同じ話題を入れない（矛盾した場合は key_topics を優先し avoid_topics から外す）。

【message-local分析ルール（customer_questions〜future_timelineの6フィールド）】
- この6フィールドは必ず「最新の顧客メッセージ」を基準に判定する。数日前のメッセージの質問・保留表現を今回の結果に含めない
- condition_change_type と hesitancy_pattern は確信が持てない場合 null に倒す（誤検出は誤った返信テンプレートを強制発火させるため、フェイルクローズが正しい）
- current_property は号室まで分かる場合は号室まで書く。複数物件が話題の場合は最新メッセージで言及された1件のみ
- customer_questions は件数に関係なく（1件でも）適切に検出・列挙する。以下の質問タイプを必ず customer_questions に含める:
  ① 物件の一般的な傾向・相場感（「築年数は古くなりますか？」「この家賃だと駅近は難しいですか？」等）
  ② 契約・審査・費用の仕組みに関する質問（「保証会社はどこですか？」「礼金って何ですか？」等）
  ③ 弊社のサービス・仕組みに関する質問（「なぜ初期費用が安いのですか？」等）
  ④ 物件の具体的な情報確認（「この物件の空室状況は？」「退去日はいつですか？」等）
  ⑤ お客様が「〜ますか？」「〜でしょうか？」「〜かな」「〜教えてください」「〜知りたい」等で締める文
  ① ③はAIが直接答えてよい一般知識質問（確認不要）、④は管理会社確認が必要な個別情報質問として分類`);

export type BrainSystemBlock = { type: "text"; text: string; cache_control: { type: "ephemeral"; ttl: "1h" } };
export type BrainSystemBlocks = {
  staticText: string;
  dynamicText: string;
  /** [static(1h), ...(dynamicText ? [dynamic(1h)] : [])]（空 text ブロックは API エラーなので省略） */
  blocks: BrainSystemBlock[];
  promptRulesText: string;
  knowledgeText: string;
  boundaryText: string;
  actionWinRateText: string;
};

/** 純関数。材料 → system 2ブロック。本物（callBrain）と温め（sendBrainWarm）の両方がこの出力をそのまま送る */
export function buildBrainSystemBlocks(inputs: BrainSystemInputs): BrainSystemBlocks {
  const promptRules = inputs.promptRules ?? [];
  const promptRulesText = promptRules.length > 0
    ? `\n【絶対ルール（オペレーター設定）】\n${promptRules.map((r) => `- ${r.rule_text}`).join("\n")}`
    : "";

  const knowledgePrinciples = inputs.knowledgePrinciples ?? [];
  const knowledgeText = knowledgePrinciples.length > 0
    ? `\n${(process.env.BRAIN_PRINCIPLE_HEADING ?? "").toLowerCase() === "off" ? "【重要原則】" : knowledgeHeading("critical", undefined, false, "会話の事実とあなたの判断")}\n${knowledgePrinciples.map((k) => `- ${k.content}`).join("\n")}`
    : "";

  // Boundary rules — when AIX is required vs auto-reply is allowed
  const allBoundaryRules = [...(inputs.boundaryPromptRules ?? []), ...(inputs.boundaryTriggerRules ?? [])];
  const boundaryText = allBoundaryRules.length > 0
    ? `\n【線引きルール（AIX必須 vs 自動返信OK）】\n${allBoundaryRules.map((r) => {
        const aix = r.action_type && r.action_type !== 'generate_reply' ? `→ AIX: ${r.action_type}` : '→ 自動返信禁止';
        return `- ${r.rule_text} ${aix}`;
      }).join("\n")}`
    : "";

  // aix_action_attribution: アクション別成約勝率の注入（実測データによるアクション推薦の重み付け）
  // 2026-09-23 竹内「プロンプトキャッシュ効くからもっと節約できるのでは？」: 全会話で同じなのでキャッシュ側（system[1]）に置く
  const actionWinRates = [...(inputs.actionWinRates ?? [])].sort(compareActionWinRates);
  const actionWinRateText = actionWinRates.length > 0
    ? `\n\n【成約につながりやすいアクション（実測勝率）】\n` +
      actionWinRates.map((r) => `- ${r.action_type}: 成約率${(r.avg_win_rate * 100).toFixed(1)}% (n=${r.total_usage})`).join("\n") +
      `\n※ action推薦時はこの勝率を重視すること。特に上位アクションへの誘導を意識した closing_strategy・reply_direction を書くこと。`
    : "";

  // DB由来の動的system部分（promptRules / knowledgePrinciples / boundaryRules / 勝率表）。
  // 各テキストは非空時に先頭 \n 付きで生成されるため trim してから結合する。
  // 学習cronによる日次更新でここだけキャッシュが破棄される（1h TTL。内容が変われば TTL に関係なく外れるので 5m にする利点は無い）。
  const dynamicText = [promptRulesText, knowledgeText, boundaryText, actionWinRateText]
    .map((t) => t.trim())
    .filter(Boolean)
    .join("\n\n");

  const cc = { type: "ephemeral" as const, ttl: "1h" as const };
  const blocks: BrainSystemBlock[] = [
    // ブロック[0]: 完全静的（冒頭指示・AIX_CAPABILITY_MAP・REPLY_STYLE_RULES・PHASE_TEMPLATE_HINTS・JSONスキーマ等）→ 1h キャッシュ
    { type: "text", text: decidedStaticSystem(withRelativeDatesRule(STATIC_BRAIN_SYSTEM)), cache_control: cc }, // 2026-12-28 作業員W1（#1943）: on の時だけ静的な文の約束へ寄せる所を今の決めに（off は同じ文字列＝キャッシュの頭も同じ）
    // ブロック[1]: DB由来動的部分 → 1h キャッシュ。学習cronで更新されてもブロック[0]のプレフィックスキャッシュは無傷。
    // 空のtextブロックはAPIエラーになるため、空の場合はブロックごと省略。
    ...(dynamicText ? [{ type: "text" as const, text: dynamicText, cache_control: cc }] : []),
  ];
  return { staticText: decidedStaticSystem(withRelativeDatesRule(STATIC_BRAIN_SYSTEM)), dynamicText, blocks, promptRulesText, knowledgeText, boundaryText, actionWinRateText };
}

/** 純関数。client.messages.create に渡す「キャッシュの鍵に入る部分」。tools・temperature は付けない・thinking は disabled 固定 */
export function brainRequestBase(b: BrainSystemBlocks): { model: typeof BRAIN_MODEL; thinking: { type: "disabled" }; system: BrainSystemBlock[] } {
  return { model: BRAIN_MODEL, thinking: { type: "disabled" as const }, system: b.blocks };
}

/** 純関数。llm_usage_logs.sys_key_full と同じ計算（llm-usage-recorder.systemFullText＝全ブロックの text を "\n\n" で結合 → shortHash） */
export function brainSysKeyFull(b: BrainSystemBlocks): string {
  return shortHash(b.blocks.map((x) => x.text).join("\n\n"));
}

export type BrainWarmUsage = { cache_read: number; cache_write_1h: number; cache_write_5m: number; input_uncached: number; request_id: string | null };

/**
 * 温め1回を送る（本物と同じモジュール共有 client・同じ brainRequestBase・max_tokens 1・user は "."・印 x-sumora-llm-action=brain-warm・会話 ID なし）。
 * 分析結果は保存しない・通知しない。戻り値は usage の内訳。失敗は投げる（呼び出し側 brain-sweep が catch）
 */
export async function sendBrainWarm(b: BrainSystemBlocks): Promise<BrainWarmUsage> {
  const res = await client.messages.create(
    { ...brainRequestBase(b), max_tokens: 1, messages: [{ role: "user", content: "." }] },
    { headers: { [LLM_ACTION_HEADER]: "brain-warm" } },
  );
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const u = res.usage as unknown as Record<string, unknown>;
  const cc = (u.cache_creation ?? {}) as Record<string, unknown>;
  const cache_write_5m = n(cc.ephemeral_5m_input_tokens);
  const cache_write_1h = n(cc.ephemeral_1h_input_tokens) || (cache_write_5m ? 0 : n(u.cache_creation_input_tokens));
  return { cache_read: n(u.cache_read_input_tokens), cache_write_1h, cache_write_5m, input_uncached: n(u.input_tokens), request_id: (res as { _request_id?: string | null })._request_id ?? null };
}

/**
 * Calls Claude Haiku with enriched context (last 15 messages, customer conditions,
 * conversation status) and returns a SuggestedAixMeta to cache in conversations.
 *
 * `source` はこの分析の呼び出し経路（"brain" = イベント駆動/sweep）。
 * 品質ゲートは自分自身の経路の採択率（SOURCE_ACCEPT_RATE:{action}:{source}）を読む。
 * （旧実装は analysis_step1 という他コンポーネントのキーを読んでいたバグがあった）
 */
/** 2026-10-02 温めのスイッチ: 分析 → 保存の流れへの受け渡し（会話専用ブロックの指紋・メモリだけ。digest.cw.h に残す） */
const convPrefixHashOf = new Map<string, string | null>();
/** 今回の連投で決まった内覧の取りやめを読んだ会話の台帳の入力（分析 → 保存の流れへの受け渡し・メモリだけ） */
const pendingViewingCancel = new Map<string, LedgerInput>();
/** 保存まで行う本番の流れだけが呼ぶ: 控えがあれば、応答を待たせずにカレンダーの決まった内覧の予定を消す（viewing-cancel-calendar-server.ts） */
function runViewingCancelIfPending(conversationId: string): void {
  const ledgerInput = pendingViewingCancel.get(conversationId);
  if (!ledgerInput) return;
  pendingViewingCancel.delete(conversationId);
  const task = () => cancelViewingCalendarOnCustomerCancel({ conversationId, ledgerInput })
    .then(() => undefined, (e) => console.error(JSON.stringify({ tag: "viewing-cancel:failed", conversationId, step: "run", error: e instanceof Error ? e.message : String(e) })));
  try { after(task); } catch { void task(); }
}

/**
 * 2026-11-05 作業員4（竹内さんの決定 KB P1 077d6e18「深く読むのは複雑な番だけ」・brain-depth の第2段）: 分析の包み。
 *   BRAIN_DEEP_RECHECK=on の時だけ、最初の判断の後に、深く読む理由（複数の依頼・申込・審査＝竹内さんの番の外れが寄っていた理由）の番を
 *   読み直しの口（opts.recheck・from=deep）で1回だけ決め直す。既定 off は最初の判断をそのまま返す（今まで通り）。
 *   本番（analyzeAndSaveBrainMeta）と試験（brain-exam）が同じ入口を通る＝試験で確かめた形がそのまま本番になる。
 *   読み直しの中では包みは動かない（opts.recheck がある）・AIX の統括の差し戻しの回し（analyzeAndSaveBrainMeta）はこの後に今まで通り。
 */
/** 2026-11-21 作業員M: conversations.customer_plan の列がまだ無い DB では、計画の読み書きを止める（関数の実体ごと・migrate-schema の後に戻る） */
let customerPlanColumnMissing = false;
export async function analyzeConversation(...args: Parameters<typeof analyzeConversationCore>): ReturnType<typeof analyzeConversationCore> {
  const meta = await (await import("@/app/lib/aix-desk-promise-recheck")).deskPromiseRecheck(await analyzeConversationDeep(...args), args, analyzeConversationCore); // 2026-12-24 作業員W2（AIX_DESK_PROMISE_RECHECK・既定 off）: AIX の机の差し戻し promise の番だけ読み直しを1回（深い読み直し・BRAIN_RECHECK=on の番は回さない・印 desk_promise_recheck_due／digest.dpr）
  // 2026-11-05 作業員5（KB 3701b532・0dbfbc97「後の役は決め直さない」）: 統括の順番の表の combine（何通・どの順・各通の受け持ち）。
  //   判断と深い読み直しが終わった後に1回だけ。CONDUCTOR_COMBINE が off でない時に meta.two_message_plan・two_message_plan_digest・conductor_order を足す（2026-11-18 から既定 on・=off で何も足さない）。
  //   返信か AIX か（action）は変えない。読み直しの中（opts.recheck）では作らない
  if (!meta || args[5]?.recheck) return meta;
  // 2026-12-08 作業員L 2代目（竹内さん 12/08「所在地で探すか・駅で探すか・第一第二と分けて探すかをブレイン筆頭に」・SEARCH_MODE_BRAIN 既定 off）:
  //   ブレインが決めた検索の形を受け取り（根拠なし・材料と逆の「確か」は要確認に下げる）、property_customers.condition_tiers.search_mode に保存
  try {
    const smb = await import("@/app/lib/search-mode-brain");
    if (smb.searchModeBrainOn()) {
      const r = await smb.recordBrainSearchMode(supabase, meta as unknown as Record<string, unknown>, args[3], args[0]);
      console.log(JSON.stringify({ tag: "brain:search-mode", conversationId: args[0], saved: r.saved, why: r.why, mode: r.decision?.mode ?? null, place: r.decision?.place ?? null, needs_check: r.decision?.needs_check ?? null }));
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "brain:search-mode-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-12-09 作業員C（竹内さんの決定 12/09・KB f77f229c・PREF_MAP_BRAIN 既定 off）: こだわりの地図を受け取り（根拠なし・決め打ちの必須/NG をゆるめた物は要確認）、condition_tiers.pref_map に保存
  try {
    const pmb = await import("@/app/lib/pref-map-brain");
    if (pmb.prefMapBrainOn() && meta.pref_map_brain) {
      const r = await pmb.recordBrainPrefMap(supabase, meta as unknown as Record<string, unknown>, args[3], args[0]);
      console.log(JSON.stringify({ tag: "brain:pref-map", conversationId: args[0], saved: r.saved, why: r.why, items: r.items ?? null, needs_check: r.needsCheck ?? null, disagree: r.disagree ?? null }));
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "brain:pref-map-failed", error: e instanceof Error ? e.message : String(e) })); }
  try {
    const { conductorCombineOn, combineFromMeta } = await import("@/app/lib/conductor-combine");
    if (conductorCombineOn()) {
      const p = combineFromMeta(meta as unknown as Record<string, unknown>);
      if (p) Object.assign(meta as unknown as Record<string, unknown>, p);
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "conductor:combine-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-15 作業員I（統括の土台③・設計図 feeling_conductor_linkage_1115 の段4・追記）: 気持ち・状況から統括の5つの判断を表で決める。
  //   FEELING_CONDUCTOR_TABLE=shadow は meta.feeling_conductor に記録だけ／on は重点（conductor_focus）も表の重点にする。優先度の表・指示書の強さ・次の一手は各部品が on の時に読む（既定 off＝何もしない）
  try {
    const ft = await import("@/app/lib/feeling-conductor-table");
    if (ft.feelingTableMode() !== "off") {
      const mm = meta as unknown as Record<string, unknown>;
      mm.feeling_conductor = ft.decideFromFeeling(mm, (mm.feeling_situation_inputs ?? {}) as import("@/app/lib/feeling-conductor-table").FeelingSituationInput);
      ft.applyFeelingFocus(mm);
      // 2026-11-15 作業員I（竹内さん「AIX ツールや LINE 統括の部分との連携もしっかり精密に」）: 次に送る物 → AIX ツール（物件出し）への指示（記録・決まっていない物は案）
      const { aixToolOrders } = await import("@/app/lib/feeling-aix-tool");
      mm.feeling_aix_order = aixToolOrders(mm);
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "conductor:feeling-table-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-12 作業員22（KB d030d496・fd1c7c62）: 判断の順番の型（check-order.pickCheckOrder）を meta から選んで記録だけ。CHECK_ORDER_TABLE=shadow|on の時だけ
  //   meta.check_order_type（型の id）・meta.check_order（候補・手がかり）を足す（既定 off＝何も足さない）。返信か AIX かは読まない・変えない。配分より先に置く（配分が型の id を読む）
  try {
    if (checkOrderMode() !== "off") {
      const { checkOrderRecord } = await import("@/app/lib/check-order-wire");
      const m = meta as unknown as Record<string, unknown>;
      const rec = checkOrderRecord(m, typeof m.check_order_scene === "string" ? m.check_order_scene : null);
      m.check_order = rec;
      if (rec.type) m.check_order_type = rec.type;
      // 2026-11-13 作業員16（竹内さん 11/13「優先度の部分等を具体的に」・KB d030d496・7d6fe3eb）: 場面×状態の優先度の表の行を check_order.priority に記録だけ。
      //   PRIORITY_TABLE=shadow|on の時だけ（既定 off＝何も足さない）。道は読むだけで変えない（ずれは conflicts の印）
      const { priorityTableOn, priorityTableRecord } = await import("@/app/lib/priority-table");
      if (priorityTableOn()) rec.priority = priorityTableRecord(m);
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "brain:check-order-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-13 作業員C（組の違いの14日の監査）: 返信と AIX の組（send-combo-table）を meta から手がかりを読んで記録だけ。SEND_COMBO_TABLE=shadow|on の時だけ meta.send_combo を足す
  //   （既定 off＝何も足さない）。今まで表はあっても呼ぶ所が無かった（配線が無い）。道は読むだけで変えない。型の id（check_order_type）があれば型の行が先
  try {
    const { sendComboMode, sendComboRecord, comboCuesFromMeta } = await import("@/app/lib/send-combo-table");
    if (sendComboMode() !== "off") {
      const mm = meta as unknown as Record<string, unknown>;
      const cues = comboCuesFromMeta(mm);
      const rec = sendComboRecord(mm, cues);
      if (rec) { mm.send_combo = { combo: rec.pick.combo, order: rec.pick.order, gap: rec.pick.gap, row: rec.pick.row, digest: rec.digest, cues }; mm.material_marks = { ...((mm.material_marks as Record<string, number> | undefined) ?? {}), send_combo: 1 }; } // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "brain:send-combo-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-15 作業員M（竹内さん「どの部分を返信で答え、どの部分を AIX で送るかを把握する・細分化」・P0 ca55d42b）: 要件の帳面（app/lib/ask-ledger.ts）。
  //   turn_contract.asks の要件1つずつに id と「何通目で答えるか」を付け、取りこぼし・重ね・取り違えを確かめる。ASK_LEDGER=shadow は meta.ask_ledger に記録だけ／
  //   on は記録＋meta.turn_contract.asks に id・msg を書き足す（既定 off＝何も足さない）。道と組み立ては決め直さない（組み立ては planFromMeta か aix-template-generate と同じ planMessages）
  try {
    const al = await import("@/app/lib/ask-ledger");
    const mode = al.askLedgerMode();
    if (mode !== "off") {
      const mm = meta as unknown as Record<string, unknown>;
      const led = al.askLedgerFromMeta(mm);
      if (led) {
        mm.ask_ledger = led;
        const tc = mm.turn_contract as { asks?: unknown } | null | undefined;
        if (mode === "on" && tc && Array.isArray(tc.asks)) tc.asks = al.annotateAsks(tc.asks as Array<Record<string, unknown>>, led);
        if (!led.check.ok) console.log(JSON.stringify({ tag: "brain:ask-ledger", digest: led.digest, issues: led.check.issues.map((x) => x.code) }));
        // 2026-11-15 作業員L: 今の状況の記録（BRAIN_SITUATION_NOW=on）に要件の済み・約束・未と、この番の送った所まで・残っている役目（M の progressAfterSends・送る前）
        const snow = mm.situation_now as { v?: number; asks?: unknown; this_turn?: unknown } | undefined;
        if (snow && snow.v === 1) {
          const pr = al.progressAfterSends(led, []);
          snow.asks = { done: pr.answered, promised: pr.promised, open: pr.remaining };
          snow.this_turn = { sent_up_to: pr.sentUpTo, remaining: led.msgs.filter((m) => m.no > pr.sentUpTo).map((m) => ({ no: m.no, slot: m.slot, aix: m.aix })) };
        }
      }
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "brain:ask-ledger-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-19 作業員M（統括役の割り振り・継ぎ目②の読む側・ASK_PROGRESS_READ=on の時だけ・既定 off）: 前の番の要件の帳面（prevMeta.ask_ledger）と、
  //   前の番で実際に送った所まで（conversations.ask_progress）から、まだ答えていない要件・約束して結果がまだの要件を meta.ask_carry に（統括の指示書が読む）。
  //   名前は作業員L の situation_now（asks.open・asks.promised・ask_id）とそろえる。道・プロンプトは変えない（記録と指示書の欄だけ）
  try {
    const al = await import("@/app/lib/ask-ledger");
    if (al.askProgressReadOn() && !args[5]?.recheck) {
      const prevLed = al.askLedgerOf(args[5]?.prevMeta ?? null);
      if (prevLed) {
        const { data: apRow } = await supabase.from("conversations").select("ask_progress").eq("id", args[0]).maybeSingle();
        const carry = al.askCarryFrom(prevLed, (apRow as { ask_progress?: unknown } | null)?.ask_progress);
        if (carry) (meta as unknown as Record<string, unknown>).ask_carry = carry;
      }
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "brain:ask-carry-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-19 作業員M（統括役の割り振り・統括の next_send のつながり・NEXT_SEND_LINK=shadow の時だけ・既定 off）: 前のどの通のどの項目を受けて次を送るか・
  //   つながりの種類（7つ）・なぜ・根拠を meta.next_send_link に記録だけ（名前は situation_now の item_id・promise_id・ask_id・sent_id）。統括の指示書の next にも写す
  try {
    const nsl = await import("@/app/lib/next-send-link");
    if (nsl.nextSendLinkMode() !== "off") {
      const mm = meta as unknown as Record<string, unknown>;
      const link = nsl.nextSendLinkOf(mm);
      if (link) mm.next_send_link = link;
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "brain:next-send-link-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-12 作業員22（KB fd1c7c62・ea2a9405①）: 番ごとの部品の配分（型×深さ）を記録だけ。CONDUCTOR_ALLOCATION=shadow|on の時だけ meta.conductor_allocation を足す
  //   （既定 off＝何も足さない＝今と同じ）。返信か AIX か（action）は読まない・変えない。部品を実際に止めるのは試験で悪化0を確かめてから
  try {
    const { allocationMode, allocationFromMeta } = await import("@/app/lib/conductor-allocation");
    if (allocationMode() !== "off") {
      const a = allocationFromMeta(meta as unknown as Record<string, unknown>);
      if (a) (meta as unknown as Record<string, unknown>).conductor_allocation = a;
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "conductor:allocation-failed", error: e instanceof Error ? e.message : String(e) })); }
  let prevCustomerPlanForBrief: unknown = null;
  // 2026-11-21 作業員M（台帳 #101 の (2)・統括役の OK）: 統括の指示書が前の番のお客様ごとの計画（conversations.customer_plan）を読む。
  //   CONDUCTOR_BRIEF_PLAN=on の時だけ（既定 off）。指示書に plan の欄を足すだけ＝書き手の役目の対応表には入れない（文と道は変えない）
  try {
    const cp = await import("@/app/lib/customer-plan");
    if (cp.conductorBriefPlanOn() && !args[5]?.recheck && !customerPlanColumnMissing) {
      const { data: pr } = await supabase.from("conversations").select("customer_plan").eq("id", args[0]).maybeSingle();
      // 前の計画は指示書を組んだ後に照らす（下の指示書の所で plan の欄にする・meta には残さない）
      prevCustomerPlanForBrief = (pr as { customer_plan?: unknown } | null)?.customer_plan ?? null;
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "customer-plan:brief-read-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-12 作業員22（竹内さん「ブレインの統括の部分も具体的に判断できるように」）: 統括の指示書（型・配分・事実・足りない情報・照らし合わせ・疑いの印・確かさ）を記録だけ。
  //   CONDUCTOR_BRIEF=shadow の時だけ meta.conductor_brief を足す（既定 off＝何も足さない）。道は照らすために読むだけで変えない。疑いの印と確かさは判断の根拠のメモにも写す
  try {
    if (conductorBriefMode() !== "off") {
      const { buildConductorBrief } = await import("@/app/lib/conductor-brief");
      const mm = meta as unknown as Record<string, unknown>;
      const brief = buildConductorBrief(mm);
      mm.conductor_brief = brief;
      // 2026-11-24 作業員A（#675）: 材料の目録は指示書の extra.materials だけに置く（入力の写しに二重に残さない）
      { const bi = mm.conductor_brief_inputs as Record<string, unknown> | undefined; if (bi && "materials" in bi) delete bi.materials; if (bi && "aixStateCard" in bi) delete bi.aixStateCard; }
      // 2026-11-24 作業員A（#648 の点検の印・記録だけ）: 指示書に地図の欄（ROUTE_TO_BRIEF=on の時だけ）が入った番の印
      if ((brief as { route?: unknown }).route) mm.material_marks = { ...((mm.material_marks as Record<string, number> | undefined) ?? {}), route_brief: 1 };
      // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）: BRIEF_READ_EXTRA で指示書に入った読む口の数／ROUTE_SUBSTATE_ALSO_AT で隣の駅として合った状態
      try {
        const { briefReadExtraOn } = await import("@/app/lib/conductor-brief");
        const ex = (brief as { extra?: Record<string, unknown> | null }).extra ?? null;
        const exN = briefReadExtraOn() && ex ? ["basis", "clash", "time_words"].filter((k) => ex[k] != null).length : 0;
        if (exN) mm.material_marks = { ...((mm.material_marks as Record<string, number> | undefined) ?? {}), brief_read_extra: exN };
        const rt = (brief as { route?: { node?: string | null; branch?: string | null; substate?: { id: string; at_match: boolean } | null } | null }).route ?? null;
        if (rt?.substate?.at_match) { const { SUBSTATES } = await import("@/app/lib/apply-route-substate"); const sd = SUBSTATES.find((x) => x.id === rt.substate!.id); if (sd && sd.at !== rt.node && sd.at !== rt.branch) mm.material_marks = { ...((mm.material_marks as Record<string, number> | undefined) ?? {}), substate_also_at: 1 }; }
      } catch { /* 印だけ */ }
      if (prevCustomerPlanForBrief) { const { planBriefSection } = await import("@/app/lib/customer-plan"); const sec = planBriefSection(prevCustomerPlanForBrief, mm, Date.now()); if (sec) (brief as unknown as Record<string, unknown>).plan = sec; }
      if (mm.judge_basis && typeof mm.judge_basis === "object") Object.assign(mm.judge_basis as Record<string, unknown>, { doubts: brief.doubts.map((d) => d.kind), sure: brief.sure.level });
      else if (mm.judge_basis_rec && typeof mm.judge_basis_rec === "object") Object.assign(mm.judge_basis_rec as Record<string, unknown>, { doubts: brief.doubts.map((d) => d.kind), sure: brief.sure.level });
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "conductor:brief-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-21 作業員M（台帳 #101・竹内さん 11/15「お客様ごとの全体の統括」・統括役の OK）: 番の部品からお客様ごとの計画を組み、
  //   conversations.customer_plan に書く（CUSTOMER_PLAN 既定 shadow＝書くだけ・文と道は変えない・読み直しの中では書かない）。
  //   列がまだ無い DB（migrate-schema の前）では、読みが失敗して何もしない（1つの関数の実体で1回だけ警告）
  try {
    const cp = await import("@/app/lib/customer-plan");
    if (cp.customerPlanMode() !== "off" && !args[5]?.recheck && !customerPlanColumnMissing) {
      const { data: cpRow, error: cpErr } = await supabase.from("conversations").select("customer_plan").eq("id", args[0]).maybeSingle();
      if (cpErr) {
        if (/customer_plan/.test(cpErr.message ?? "")) customerPlanColumnMissing = true;
        console.warn(JSON.stringify({ tag: "customer-plan:read-failed", error: String(cpErr.message ?? "").slice(0, 160) }));
      } else {
        const plan = cp.buildCustomerPlan({ meta: meta as unknown as Record<string, unknown>, status: args[2] ?? null, prev: (cpRow as { customer_plan?: unknown } | null)?.customer_plan, nowIso: new Date().toISOString() });
        if (plan) {
          const { error: wErr } = await supabase.from("conversations").update({ customer_plan: plan }).eq("id", args[0]);
          if (wErr) console.warn(JSON.stringify({ tag: "customer-plan:write-failed", error: String(wErr.message ?? "").slice(0, 160) }));
          else if (plan.changed.length) console.log(JSON.stringify({ tag: "customer-plan", conversationId: args[0], changed: plan.changed }));
        }
      }
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "customer-plan:failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-13 作業員22（竹内さん「決めた事が書き手まで届いていない」・KB 2301dbf1・5cf2d736）: 欄ごと・下の欄ごとに書き手まで届いたかを記録だけ（DELIVERY_CHECK=shadow・既定 off）。
  //   書き手の注記（本質の帯＋設計図の注記）を generate-reply と同じ関数で作って突き合わせる。道・下書きは変えない
  try {
    const dc = await import("@/app/lib/delivery-check");
    if (dc.deliveryCheckMode() !== "off") (meta as unknown as Record<string, unknown>).delivery_check = dc.deliveryCheckOf(meta as unknown as Record<string, unknown>);
  } catch (e) { console.warn(JSON.stringify({ tag: "conductor:delivery-check-failed", error: e instanceof Error ? e.message : String(e) })); }
  return meta;
}
async function analyzeConversationDeep(...args: Parameters<typeof analyzeConversationCore>): ReturnType<typeof analyzeConversationCore> {
  const meta = await analyzeConversationCore(...args);
  const [conversationId, isUrgent, convStatus, propertyCustomerId, source, opts] = args;
  if (!meta || opts?.recheck || (source ?? "brain") !== "brain") return meta;
  const { deepRecheckOn, deepRecheckFor, deepRecheckDigest } = await import("@/app/lib/brain-depth");
  const aixOf = (m: SuggestedAixMeta | null) => (m?.action && m.reply_mode !== "auto_reply" ? String(m.action) : null);
  // 統括の前半の重点（作業員5・meta.conductor_focus＝{ focus, why }）を受け取る口。無い時は今まで通り
  const rc = deepRecheckFor(meta.brain_depth ?? null, aixOf(meta), meta.conductor_focus ?? null);
  // 2026-11-29 作業員L（印を足す順 #87・記録だけ）: 読み直す理由がある番（on なら読み直す番）に印 deep_recheck_due（off の時も付く・答えは変えない）
  if (rc) meta.material_marks = { ...(meta.material_marks ?? {}), deep_recheck_due: 1 };
  if (!deepRecheckOn()) return meta;
  if (!rc) return meta;
  const t0 = Date.now();
  const again = await analyzeConversationCore(conversationId, isUrgent, convStatus, propertyCustomerId, source, { ...(opts ?? {}), recheck: rc }).catch(() => null);
  const dr = deepRecheckDigest(meta.brain_depth!.reason, rc.firstAix, again ? aixOf(again) : rc.firstAix);
  console.log(JSON.stringify({ tag: "brain:deep-recheck", conversationId, dr, ok: !!again, ms: Date.now() - t0 }));
  if (!again) { meta.deep_recheck_digest = `${dr}:fail`; return meta; }
  again.deep_recheck_digest = dr;
  again.material_marks = { ...(again.material_marks ?? {}), deep_recheck_due: 1 }; // 2026-11-29 作業員L: 読み直した番も同じ印
  return again;
}

async function analyzeConversationCore(
  conversationId: string,
  isUrgent: boolean,
  convStatus: string | null,
  propertyCustomerId: string | null,
  source: string = "brain",
  // B2/H6(Fable5): 呼び出し元（analyzeAndSaveBrainMeta）が conversations から取得したフラグ。
  // auto_send_enabled=false の会話に auto_reply を提案しない・is_flagged はスタッフ要対応なので aix 強制
  // RAG化 Phase1: prevPhase / prevAix は前回brain分析のキャッシュ値（conversation_direction）。
  // フェーズ・AIX候補は Sonnet 実行後にしか確定しないため、ルール事前フィルタには前回値を事前シグナルとして使う
  // インクリメンタル分析 Phase1: mode=full/incremental の切替・prevMeta=前回フル分析結果（差分更新の起点）・
  // totalMsgCount=呼び出し元で取得済みの総メッセージ数（30件強制リフレッシュ判定用）
  opts?: { autoSendEnabled?: boolean; isHot?: boolean; isFlagged?: boolean; prevPhase?: string | null; prevAix?: string | null; customerName?: string; mode?: "full" | "incremental"; prevMeta?: SuggestedAixMeta; totalMsgCount?: number;
    /** 2026-09-13 2層ブレイン: "fresh"＝今回の発言の層（strategy を前提に今回の発言だけ・軽く）/ "combined"＝全項目（従来） */
    layer?: "combined" | "fresh"; strategy?: BrainStrategy | null;
    /** 3巡目（10/07）: 材料を場面で絞るか（テストの前後比べ用・無ければ BRAIN_SCENE_MATERIALS） */
    sceneMaterials?: "on" | "off";
    /** 2026-10-02: お客様ごと・1日ごとの温めのスイッチ（analyzeAndSaveBrainMeta が decideCacheWarm で決めた値。null＝OFF） */
    cacheWarm?: CacheWarmDecision | null;
    /** 2026-10-21（ec4d5990）2番手で申込中（並行で探す）: 材料に1ブロック足す（呼び出し元が status を物件提案中に読み替えている） */
    parallelSecond?: boolean;
    /** 2026-10-29 AIX の統括からの差し戻し（aix-sendback.ts）。ある時だけ材料に1行（読み直しは呼ぶ側が1番につき1回まで） */
    sendBack?: import("@/app/lib/aix-sendback").AixSendBack | null; sendBackFirstAix?: string | null;
    /** 2026-11-03 読み直しの口（brain-recheck.ts・差し戻し／逆向きの相談／根拠なし／取ってきた材料／深く）。呼ぶのは analyzeAndSaveBrainMeta の中だけ・1番につき1回まで */
    recheck?: BrainRecheck | null },
): Promise<SuggestedAixMeta> {
  const coreT0 = Date.now(); // 2026-11-26 作業員L（#749）: 入口を始めた時刻・材料を組み終えた時刻を、この関数の始めからの ms で記録（記録だけ）
  // 2026-11-27 作業員A（竹内さんの決め 11/27「段階で読む形に移して、悪化したら自動で戻す」）: 段階で読むスイッチ（switch-stage.STAGED_SWITCHES）がある時だけ、
  //   この番の会話 id と rollout_overrides（1分の控え・300ms で打ち切り・失敗は空＝env だけ）を入れ物に入れる。名簿が空なら何もしない（読まない・待たない）
  try { const ss = await import("@/app/lib/switch-stage"); if (ss.STAGED_SWITCHES.length) ss.enterSwitchStage(await ss.loadSwitchStageCtx(conversationId)); } catch { /* 入れ物なし＝env だけ */ }
  // 2026-09-27: 開発サーバで fetch の包み（使用量の記録）が外れていたら包み直す（本番では何もしない・llm-usage-recorder）
  await ensureLlmFetchChainInDev().catch(() => {});
  // RAG化 Phase1: 前回フェーズ（無ければ convStatus からの粗い推定）でアクション候補を絞る。
  // フェーズ不明・未知フェーズ時は全AIXアクションにフォールバック（フィルタ無効化 = 取りこぼしゼロ側）
  const phaseEstimate = opts?.prevPhase ?? (convStatus ? STATUS_TO_PHASE[convStatus] ?? null : null);
  const actionCandidates = [...new Set([
    ...(phaseEstimate ? PHASE_ACTION_CANDIDATES[phaseEstimate] ?? Object.keys(AIX_BRAIN_NOTES) : Object.keys(AIX_BRAIN_NOTES)),
    ...(opts?.prevAix && AIX_BRAIN_NOTES[opts.prevAix] ? [opts.prevAix] : []),
  ])];
  const isIncremental = opts?.mode === "incremental" && !!opts?.prevMeta;
  // 2026-09-13 2層ブレイン（竹内さんの設計）: 今回の発言の層。前回の全体分析（strategy）を JSON で前提にし、今回の発言だけを判断する。
  //   渡さない: 成約パターン RAG（毎回 約8,000字＝割引なし入力の約40%）・成約した会話の返信例・アクション別勝率（戦略の層の材料）。ナレッジは12件に絞る。
  //   出力しない: ai_summary / ai_summary_json / closing_strategy / next_steps（戦略の層が持つ）→ 出力も約半分
  const isFreshLayer = opts?.layer === "fresh" && !!opts?.strategy;
  // Fetch last 30 messages and customer conditions in parallel
  // limit 30→15: checkpoint（RAG検索含む）が古い会話をカバーするため、直近15件で十分。
  // CPが機能する前は30件必要だったが、CP+RAG実装後は前半15件はCPと重複するだけ → トークン削減。
  // count: "exact" は総メッセージ数のプロンプト注入用（B3）
  // 2026-09-26 段3: お客様の今の状況（7本の読み取り・約0.4秒）を下の読み取りと並べて先に投げる。失敗したら旧の【内覧履歴・予定】に戻る
  // 2026-10-28 BRAIN_MATERIAL_MISS_NOTE=on: 読めなかった時は1回だけ読み直し、それでも読めなければ「読めなかった」をブレインに渡す（off は従来どおり）
  const materialMissOn = brainMaterialMissEnabled();
  const customerStatePromise: Promise<{ state: CustomerState | null; failed: string | null }> = (materialMissOn
    ? getCustomerStateChecked(conversationId)
    : getCustomerState(conversationId).then((state) => ({ state, failed: null as string | null }))).catch((e) => ({ state: null, failed: String(e).slice(0, 200) }));
  const [msgResult, pcResult, examplesResult, checkpointsResult, sentPropsResult, sentImagePropsResult, templatesResult, contractKnowledgeResult, contractExamplesResult, aixLogsResult, scheduledMsgsResult, openTasksResult, viewingsResult, viewingHistoryResult, applyingPatternsResult, winningPatternsResult, actionRulesResult, transitionStatsResult, recordedFacts, systemInputs] = await Promise.all([
    supabase
      .from("messages")
      // 監査FIX(2026-08-20): quoted_message_id（物件カード引用リプライの判別）と
      // image_type（Vision分類・「全画像=見積書」盲目仮定の解消）を追加取得
      .select("sender, text, created_at, line_message_id, is_aix_generated, quoted_message_id, image_type, image_url", { count: "exact" })
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      // 2026-10-08 竹内さんの決定: 15→20通（セーブデータとの間でこぼれる発言を塞ぐ・差分の時も同じ）。戻す: BRAIN_MSG_WINDOW=15（brain-msg-window.ts）
      .limit(brainMsgWindowUnitsOn() ? Math.min(brainMsgWindow() * 3, 60) : brainMsgWindow()),
    propertyCustomerId
      ? supabase
          .from("property_customers")
          .select("desired_area, floor_plan, rent_min, rent_max, move_in_time, preferences, ng_points, walk_minutes, last_property_sent_at, property_send_count, ai_summary, ai_summary_json, personality_profile, pet, floor_area_min, floor_area_max, commute_station, commute_minutes, area_mode, initial_cost_limit, building_age, other_requests, occupants, floor_min, desired_area_note, desired_area_note_fp, updated_at, created_at" + searchModeExtraColumns() + prefMapExtraColumns() + commuteModeExtraColumns())
          .eq("id", propertyCustomerId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    // Recent starred reply examples for this conversation (context for Haiku)
    // インクリメンタル時もフェッチ（安定知識としてプロンプトキャッシュで再利用）
    supabase
      .from("ai_reply_examples")
      .select("sent_reply, is_starred")
      .eq("conversation_id", conversationId)
      .eq("is_starred", true)
      .order("created_at", { ascending: false })
      .limit(3),
    // 最新CPのみ1件取得（RAG検索で古いCPを必要に応じて補完する）
    supabase
      .from("conversation_checkpoints")
      .select("checkpoint_index, summary, key_facts, conversation_stage, message_count_at_creation")
      .eq("conversation_id", conversationId)
      .order("checkpoint_index", { ascending: false })
      .limit(1),
    // Sent properties for this customer (duplicate/history awareness)
    // 2026-09-20 竹内「ブレインに抜けがあるならそこを補うクエリをつくる」（物件把握の監査）:
    //   旧は property_customer_id **だけ**で引いていたため、物件顧客に紐付いていない会話では
    //   ブレインが物件を1件も見なかった。直近30日で物件を送っている会話127件を測ると:
    //     property_customer_id に紐付いている      109件(86%)  ← 18件は紐付かず素通り
    //     紐付き先に sent_properties がある          99件(78%)  ← ブレインが実際に見ていた数
    //     **conversation_id で引けば               109件(86%)**
    //   紐付いていない18件には慶次さん・前田さんなど実際に文のすれ違いが出た会話が入っていた。
    //   → **両方で引いて混ぜる**（どちらか片方しか無い会話を落とさない）。
    // 2026-09-24 竹内「これで送ったのとかも判断できる」: 1本だと「グループに共有しただけ」（line_group・14日で1万行）が
    //   上位20件を埋め、お客様に実際に送った物件がこぼれていた。お客様に送った物（20件）と共有のみ（20件）の2本に分ける。
    //   delivery の列で絞らないのは、埋め戻しの前でも同じ結果にするため（delivery='shared' ⇔ source='line_group' の決まり）。
    (async () => {
      const linkOr = propertyCustomerId
        ? `property_customer_id.eq.${propertyCustomerId},conversation_id.eq.${conversationId}`
        : `conversation_id.eq.${conversationId}`;
      const [customer, shared] = await Promise.all([
        supabase
          .from("sent_properties")
          // 監査FIX(2026-08-20): 募集状況・番手・家賃・顧客反応を追加取得
          // （current_property / urgency_appropriate をテキスト推測ではなくDB事実で接地させる）
          // 2026-10-24 BRAIN_SENT_SHEET_VACANCY=on の時だけ image_url（送った資料の読み取り image_details を引く鍵）
          .select(`property_name, room_no, sent_at, rent, recruitment_status, applicant_rank, customer_reaction, source, channel, delivery, pickup_id${sentSheetVacancyOn() ? ", image_url" : ""}`)
          .or(linkOr)
          .or("source.is.null,source.neq.line_group")
          .order("sent_at", { ascending: false })
          .limit(sentPropsFullOn() ? SENT_PROPS_FULL_LIMIT : materialTurnMustOn() ? WIDE_LIMIT.sentProps : 20), // 2026-11-15 作業員L: SENT_PROPS_FULL（既定 off）
        supabase
          .from("sent_properties")
          .select("property_name, room_no, sent_at, rent")
          .or(linkOr)
          .eq("source", "line_group")
          .order("sent_at", { ascending: false })
          // 2026-09-24 反証: 8件で切ると、共有した物件が ng_properties（aix/action の提案禁止・final-check の NG_PROPERTY_MENTION）
          //   と「再提案しない」から外れていた（60日の実データで35人・214件）。旧の1本のクエリの上限（20）にそろえる
          .limit(20),
      ]);
      // 共有のみの取得が失敗すると、共有した物件が除外から黙って消える（fail-open）→ ログを残す
      if (shared.error) console.warn(JSON.stringify({ tag: "brain-core:sent-props-shared", conversationId, error: shared.error.message }));
      return { data: customer.data ?? [], error: customer.error, shared: shared.data ?? [] };
    })(),
    // 2026-09-20 竹内: 画像だけで送った物件（送信時に DeepSeek で読み取って記録した分）
    supabase
      .from("sent_image_properties")
      .select(sentImagePropsSelect(sentImageFactsOn())) // 2026-12-21 W2: SENT_IMAGE_SHEET_URLS（既定 off）の時だけ image_url も（off は今と同じ列）
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(sentPropsFullOn() ? SENT_PROPS_FULL_LIMIT : materialTurnMustOn() ? WIDE_LIMIT.sentImages : 20),
    // templates: match_templates RAGに移行済み。バルクフェッチ廃止。
    // 旧: won_count 上位5件を全会話共通で注入 → キャッシュ破棄の原因かつ文脈無関係。
    // 新: 会話コンテキスト（フェーズ・戦略・人間性）に近いテンプレを match_templates RAGで取得。
    // このプレースホルダーは Promise.all のインデックスを崩さないために残す。
    Promise.resolve({ data: [] }),
    // 成約パターン（distilled）: RAG化により match_winning_patterns に移行済み。
    // 以前は ai_reply_knowledge category='pattern' を4件バルクフェッチしていたが、
    // winning_patterns テーブルへの移行 + RAGベクトル検索で会話コンテキスト最適なパターンを取得する。
    // このクエリは削除しプレースホルダーで置き換え（Promise.all のインデックスを崩さないため）
    Promise.resolve({ data: [] }),
    // 成約・申込到達の会話の実際の優良返信（success × starred × line_reply）
    // FK: ai_reply_examples.conversation_id → conversations.id（migrate-schema L681）で inner join
    // 2026-09-13 2層ブレイン: 今回の発言の層では取らない（戦略の材料）
    isFreshLayer
      ? Promise.resolve({ data: [] })
      : supabase
      .from("ai_reply_examples")
      .select("sent_reply, conversation_state, conversations!inner(status)")
      .in("conversations.status", SUCCESS_EXAMPLE_STATUSES)
      .eq("is_starred", true)
      .eq("entry_source", "line_reply")
      .not("sent_reply", "is", null)
      .order("created_at", { ascending: false })
      .limit(8),
    // ② この会話で使われたAIXアクション履歴（メッセージ単位の厳密ラベル用）
    // check_pattern: property_check_result の確認結果（unavailable=募集なし等）。
    // 「物件確認した」だけでなく「結果どうだったか」を last_aix_history に含めるため取得
    supabase
      .from("aix_usage_logs")
      // M1: property_names / prop_statuses = スタッフが「物件確認した」で入力した物件別の空き状況。
      // check_pattern（代表1値）では失われる「3件中1件だけ空室」の粒度をbrainに渡すため取得する
      // M2: estimate_sent / prop_cost_notes = 御見積書の同封有無と見積書OCRの費用情報。
      // 「見積書を送った」「割引が少ない/クリーニング代が必要/初期費用が高い」までbrainに渡す
      .select("aix_type, line_message_id, sent_at, created_at, template_name, check_pattern, property_names, prop_statuses, estimate_sent, prop_cost_notes, generated_text")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(materialTurnMustOn() ? WIDE_LIMIT.aixLogs : 30),
    // H6(Fable5): 予約送信済みメッセージ（pending）— 追客提案が予約済み送信と重複するのを防ぐ
    supabase
      .from("scheduled_messages")
      .select("text, scheduled_at")
      .eq("conversation_id", conversationId)
      .eq("status", "pending")
      .order("scheduled_at", { ascending: true })
      .limit(5),
    // H6(Fable5): この会話の未完了タスク — next_steps を実際の保留作業に接地させる
    // 監査FIX(2026-08-20): status=pending 限定をやめ直近タスク全体を取得（limit 8）。
    // 完了済みタスクの result（空室確認の回答: available/taken/second_position/move_out_planned）を
    // urgency_appropriate / property_check_result の事実根拠として注入するため
    supabase
      .from("line_tasks")
      .select("task_type, status, created_at, result, result_note, resolved_at")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(8),
    // H6(Fable5): 内覧予定/完了 — 次アクション判断の核となるシグナル
    supabase
      .from("viewings")
      .select("viewing_date, viewing_time, status")
      .eq("conversation_id", conversationId)
      .order("viewing_date", { ascending: false })
      .limit(3),
    // viewing_history（is_primary=true）を優先参照 — viewingsの後継テーブル
    supabase
      .from("viewing_history")
      .select("scheduled_date, scheduled_time, status, property_name, property_address, actual_date, viewing_report, viewing_report_at")
      .eq("conversation_id", conversationId)
      .order("scheduled_date", { ascending: false })
      .limit(materialTurnMustOn() ? WIDE_LIMIT.viewingHistory : 3),
    // applying_pattern: RAG化により match_reply_knowledge に統合済み。
    // ai_reply_knowledge category='applying_pattern' は match_reply_knowledge RPC が
    // 全カテゴリ対象でベクトル検索するため、バルクフェッチは不要。プレースホルダーで置き換え。
    Promise.resolve({ data: [] }),
    // winning_patterns: RAG化（match_winning_patterns）に移行済み。プレースホルダー。
    Promise.resolve({ data: [] }),
    // RAG化 Phase1: アクション連動ルール（is_permanent 不問・BOUNDARY-* は上の別枠で全件取得済み）。
    // 従来の恒久ルール枠は action_type IS NULL 必須のため、action_type 付きルール
    // （HUMAN-*/FEEDBACK-*/IMPLEMENT-*/LEARN-AIX-* 等）は brain に構造的に一切届いていなかった。
    // priority >= 4 は decay（ai-feedback の90日 demote → priority 2 を除外）との整合（prompt-rules.ts と同基準）。
    // action_type='generate_reply'（返信文面ポリシー）は brain の管轄外のため候補に含めない
    // （actionCandidates は AIX_BRAIN_NOTES キー由来の固定文字列のみ → .in() インジェクション懸念なし）
    supabase
      .from("ai_prompt_rules")
      .select("rule_key, action_type, rule_text, priority, condition_key, condition_value")
      .eq("is_active", true)
      .in("action_type", actionCandidates)
      .not("rule_key", "like", "BOUNDARY-%")
      .gte("priority", 4)
      .order("priority", { ascending: false })
      .order("updated_at", { ascending: false, nullsFirst: false })
      // 3巡目（10/07）: 場面で絞る時のために多めに読み、off の時は今まで通り先頭15行だけ使う（brain-scene.sceneActionRules）
      // 9巡目（10/08）: 重ね（テストの会話だけ）は無効にする本数ぶん多めに読み、下で外して 40 に切る
      .limit(40 + overlayExtraLimit(currentRulesOverlay())),
  // aix_transition_stats: AIX遷移マップ（成約会話の実測データ・DB動的）
  supabase
    .from("aix_transition_stats")
    .select("from_aix_type, to_aix_type, count")
    .order("count", { ascending: false }),
  // 2026-09-14 竹内「自分が送った内容を記憶して次の解析に引き継ぐ」: 送信時の記録（sent_facts）＝行動台帳の一次証拠
  loadRecordedFacts(conversationId),
  // 2026-09-24: system 2ブロックの材料（全会話共通・4クエリ＋勝率）。温め（brain-sweep）と同じ関数で読む
  loadBrainSystemInputs(),
  ]);

  const { data: messagesRaw, error, count: totalMessageCount } = msgResult;
  // 2026-11-13 作業員1（BRAIN_MSG_WINDOW_UNITS=on）: 窓を文の通の数で数える（AIX の画像の束は1つ）＝多めに読んで窓 n 単位に切る
  const messages = messagesRaw && brainMsgWindowUnitsOn() ? (trimByUnits(messagesRaw as Array<{ sender: string; text: string | null; is_aix_generated?: boolean | null; created_at: string }>, brainMsgWindow()) as typeof messagesRaw) : messagesRaw;
  if (error || !messages || messages.length === 0) {
    console.warn("[brain-core] analyzeConversation abort: msgs fetch failed or empty", conversationId, "error:", error?.message ?? "none");
    return null;
  }
  // 2026-11-12 作業員1（材料の受け取る側・MATERIAL_TURN_MUST=on）: 広げて読んだ送付・資料の画像・AIX の記録・内覧の記録を、
  //   今の番にお客様が名前で呼んだ物件の行は件数の外で残し、残りは元の件数（20・20・30・3）に戻す。今の番の物件が無ければ今と同じ
  if (materialTurnMustOn()) {
    try {
      const turnText = (() => { const out: string[] = []; for (const m of messages as Array<{ sender: string; text: string | null }>) { if (m.sender !== "customer") break; out.push(String(m.text ?? "")); } return out.join("\n"); })();
      type NameRow = { property_name?: string | null; property_names?: string[] | null };
      const allNames = [
        ...((sentPropsResult.data ?? []) as NameRow[]).map((r) => r.property_name),
        ...((sentImagePropsResult.data ?? []) as unknown as NameRow[]).map((r) => r.property_name),
        ...((viewingHistoryResult.data ?? []) as NameRow[]).map((r) => r.property_name),
        ...((aixLogsResult.data ?? []) as NameRow[]).flatMap((r) => r.property_names ?? []),
      ];
      const keys = turnMustKeys(turnText, allNames);
      const cut = (res: { data?: unknown }, n: number, label: string) => {
        const r = selectNewestWithMust((res.data ?? []) as NameRow[], n, (x) => rowHitsKeys(x.property_names ?? x.property_name ?? null, keys));
        (res as { data: unknown }).data = r.rows;
        if (r.beyondLimit) console.log(JSON.stringify({ tag: "brain:material-turn-must", conversationId, label, kept: r.beyondLimit }));
      };
      cut(sentPropsResult, sentPropsFullOn() ? SENT_PROPS_FULL_LIMIT : 20, "sent_properties"); cut(sentImagePropsResult, sentPropsFullOn() ? SENT_PROPS_FULL_LIMIT : 20, "sent_image_properties"); cut(aixLogsResult, 30, "aix_usage_logs"); cut(viewingHistoryResult, 3, "viewing_history");
    } catch (e) { console.warn("[brain-core] material-turn-must skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // H5(Fable5): 全メッセージが画像/添付のみ（テキスト0件）の場合は分析しない。
  // 「（画像/添付）×N」だけを読んだHaikuの当てずっぽう提案がキャッシュされるのを防ぐ
  if (messages.every((m) => !m.text)) {
    console.warn("[brain-core] analyzeConversation abort: all messages have no text", conversationId);
    return null;
  }

  // フロントエンド（page.tsx）と同じ first_reply 判定を brain 側にも適用して一本化。
  // hearing + スタッフの非AIX返信ゼロ → first_reply として分析（既にフェッチ済みメッセージを使うため追加DBクエリなし）
  const hasAnyRealStaffMsg = messages.some(m => m.sender === "staff" && !m.is_aix_generated);
  if (convStatus === "hearing" && !hasAnyRealStaffMsg) {
    convStatus = "first_reply";
  }

  // AIXアクションのメッセージ単位ラベル解決
  // 1) line_message_id 完全一致（P4以降のログ・直近30日で97%カバー）
  // 2) 旧ログ fallback: is_aix_generated=true × sent_at ±3分
  type AixLog = { aix_type: string | null; line_message_id: string | null; sent_at: string | null; created_at: string; template_name?: string | null; check_pattern?: string | null; property_names?: string[] | null; prop_statuses?: string[] | null; estimate_sent?: boolean | null; prop_cost_notes?: string[] | null };
  const aixLogs = (aixLogsResult.data ?? []) as AixLog[];
  // AIX遷移マップ（DB動的）: from_aix_type → [{to, count}] 降順（aix-flow-note.ts の同じ関数で組む）
  const aixTransitionMap: AixTransitionMap = buildAixTransitionMap((transitionStatsResult.data ?? []) as { from_aix_type: string; to_aix_type: string; count: number }[]);
  const aixTypeByLmid = new Map<string, string>();
  for (const l of aixLogs) {
    if (l.line_message_id && l.aix_type) aixTypeByLmid.set(l.line_message_id, l.aix_type);
  }
  const aixLogsNoLmid = aixLogs.filter((l) => !l.line_message_id && l.aix_type);

  // Reverse so the history reads oldest → newest
  // B3(Fable5): 各行に日付（M/D）を付与 — 旧実装は created_at を取得しながらプロンプトから捨てており、
  // Haiku が「5分前の返信」と「12日間沈黙」を区別できず followup_revive 判断が原理的に不可能だった
  const typedMessages = messages as Array<{ sender: string; text: string | null; created_at: string; line_message_id: string | null; is_aix_generated: boolean | null; quoted_message_id: string | null; image_type: string | null; image_url?: string | null }>;
  // 監査FIX(2026-08-20): 画像種別ラベル（Vision分類済みの場合のみ）と引用リプライ注釈を履歴に付与。
  // 引用先が取得ウィンドウ内にあれば先頭30字を添える → 「物件カードへの引用=その物件が話題の中心」を事実化
  const IMAGE_TYPE_LABEL: Record<string, string> = { estimate: "見積書", floor_plan: "間取り図", property_photo: "物件写真", id_document: "本人確認書類", income_document: "収入証明書", other: "その他画像" };
  const msgByLmid = new Map<string, { text: string | null; sender?: string; image_url?: string | null }>();
  for (const m of typedMessages) {
    if (m.line_message_id) msgByLmid.set(m.line_message_id, { text: m.text, sender: m.sender, image_url: m.image_url ?? null });
  }
  // 2026-09-15 竹内（みく事例）: 引用先がスタッフの送った物件資料・見積書の画像なら、送った時の Vision 読み取り（sent_properties）で物件名に直す。
  //   旧: 引用先の画像は「[画像]」としか渡らず、「こちら３階は空きありますか？」を別の物件（駒川中野）の話と取り違えた
  const quotedPropertyLabel = new Map<string, string>();
  try {
    const quotedIds = [...new Set(typedMessages.map((m) => m.quoted_message_id).filter((x): x is string => !!x))];
    const missing = quotedIds.filter((id) => !msgByLmid.has(id)).slice(0, 10);
    if (missing.length > 0) {
      const { data: qRows } = await supabase.from("messages").select("line_message_id, sender, text, image_url")
        .eq("conversation_id", conversationId).in("line_message_id", missing);
      for (const r of (qRows ?? []) as Array<{ line_message_id: string; sender: string; text: string | null; image_url: string | null }>) {
        msgByLmid.set(r.line_message_id, { text: r.text, sender: r.sender, image_url: r.image_url });
      }
    }
    const quotedImages = quotedIds
      .map((id) => ({ id, q: msgByLmid.get(id) }))
      .filter((x) => x.q?.sender === "staff" && !!x.q.image_url && (!x.q.text || /^\s*\[(?:画像|動画)\]\s*$/.test(x.q.text)));
    if (quotedImages.length > 0) {
      const labels = await propertyLabelsForImages(conversationId, quotedImages.map((x) => x.q!.image_url!));
      for (const x of quotedImages) { const l = labels.get(x.q!.image_url!); if (l) quotedPropertyLabel.set(x.id, l); }
    }
  } catch (e) {
    console.warn("[brain-core] quoted property resolve failed:", e instanceof Error ? e.message : e);
  }
  let screenshotSpeakerMarkN = 0; // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）: BRAIN_SCREENSHOT_SPEAKER で話し手の札を付けた行の数（material_marks.screenshot_speaker）
  const historyLineOf = (m: (typeof typedMessages)[number]): string => {
      let senderLabel = "顧客";
      if (m.sender === "staff") {
        const exact = m.line_message_id ? aixTypeByLmid.get(m.line_message_id) : undefined;
        const fuzzy = (!exact && m.is_aix_generated)
          ? aixLogsNoLmid.find((l) => Math.abs(new Date(l.sent_at ?? l.created_at).getTime() - new Date(m.created_at).getTime()) < 3 * 60 * 1000)?.aix_type
          : undefined;
        const aixType = exact ?? fuzzy;
        senderLabel = aixType ? `AIX:${aixType}` : (m.is_aix_generated ? "AIX" : "スタッフ");
      }
      const dateLabel = BRAIN_HISTORY_TIME_ON ? jstMDHm(m.created_at) : jstMD(m.created_at);
      // 2026-10-01: 本文に見出し（【物件の画面（ポータル）】等・image-label.ts）がある画像は、分類の札（other＝その他画像）を重ねない（食い違うため）
      const imageTag = m.image_type && IMAGE_TYPE_LABEL[m.image_type] && /^\[画像\]/.test(m.text ?? "") && !savedImageKind(m.text)
        ? `（画像種別: ${IMAGE_TYPE_LABEL[m.image_type]}）` : "";
      const quoted = m.quoted_message_id ? msgByLmid.get(m.quoted_message_id) : undefined;
      const quotedLabel = m.quoted_message_id ? quotedPropertyLabel.get(m.quoted_message_id) : undefined;
      const quoteTag = !m.quoted_message_id ? ""
        : quotedLabel ? `（引用返信→スタッフが送った物件資料「${quotedLabel}」。「こちら」「〇階」はこの物件（同じ建物）の話）`
        : `（引用返信${quoted?.text ? `→「${quoted.text.replace(/\n/g, " ").slice(0, 30)}」` : ""}）`;
      // 2026-09-23 竹内「問題は個人情報を deepseek 側が読み取ること」: 申込フォームの記入は中身を渡さない（分析に要るのは「届いた」事実だけ）。
      //   実測: DeepSeek に回りうる会話の4.4%（137件中6件）で直近15通に記入済みフォームが入っていた（scripts/audit-form-in-window.ts）。
      //   Claude に送る分も同じにする（個人情報は少ないほど良い）
      const bodyText = isApplicationPayload(m.text ?? "")
        ? (m.sender === "staff" ? APPLICATION_FORMAT_SENT_PLACEHOLDER : APPLICATION_FORM_PLACEHOLDER)
        : (m.text ?? "（画像/添付）");
      // 2026-11-21 作業員G（#468・番16493）: お客様のやり取りのスクショは話し手の札（他社→お客様・家族とのやり取り）を付ける。既定 off（BRAIN_SCREENSHOT_SPEAKER=on）
      const speakerTag = screenshotSpeakerTag(m.sender, m.text);
      if (speakerTag) screenshotSpeakerMarkN++;
      return `[${senderLabel} ${dateLabel}] ${quoteTag}${bodyText}${imageTag}${speakerTag}`;
    };
  // 2026-11-13 作業員1（BRAIN_MSG_WINDOW_UNITS=on）: AIX の物件の画像の束は1行にまとめる（brain-msg-window.collapseAixImageBursts）
  const historyRev = [...typedMessages].reverse();
  const historyLinesUnits = brainMsgWindowUnitsOn() ? collapseAixImageBursts(historyRev, historyLineOf, (m) => `${historyLineOf(m).split("]")[0]}]`) : null;
  const history = (historyLinesUnits ?? historyRev.map(historyLineOf)).join("\n");
  // 2026-11-27 作業員A（届きの印・BRAIN_MSG_WINDOW_UNITS=on の時だけ）: 束ねた画像の行の数＋いつもの窓より多く読めた通の数（0＝off と同じ材料＝印なし）→ material_marks.msg_window_units
  const msgWindowUnitsMark = historyLinesUnits ? (historyRev.length - historyLinesUnits.length) + Math.max(0, typedMessages.length - brainMsgWindow()) : 0;

  // セーブポイントRAG検索: 現在の会話コンテキストに関連する古いCPを類似検索
  // RAG化 Phase2: 同じ embedding を再利用して ai_reply_knowledge の類似ナレッジも検索する
  // （match_reply_knowledge・OpenAI追加コストゼロ・追加レイテンシはRPC1本分のみ）。
  // embedding 失敗・OPENAI_API_KEY 未設定・RPC エラー時は RAG 部分が空になるだけで、
  // 既存の静的保証バケット（principle/成約パターン/applying_pattern）のみで従来同様に動作する。
  let ragCheckpoints: Array<{ checkpoint_index: number; summary: string | null; key_facts: unknown; conversation_stage: string | null; similarity?: number }> = [];
  type RagKnowledgeRow = { id?: string | null; title: string | null; content: string | null; category: string | null; conversation_state: string | null; importance: number | null; similarity: number };
  let ragKnowledgeRaw: RagKnowledgeRow[] = [];
  /** 2026-12-01 作業員L（#888・BRAIN_RAG_EXAMPLES・段階で読む・既定 off）: 全体分析の層のお手本を同じ段階の RAG で引いた行（同じ会話は除く・手打ちの返信だけ）。空なら今まで通り */
  let ragExamplesRaw: Array<{ id: string; sent_reply: string | null; conversation_state: string | null; similarity?: number | null }> = [];
  let ragWinningPatterns: Array<{ situation: string | null; pattern: string; closing_action: string | null; human_type_label: string | null; outcome_type: string; notes: string | null; win_rate: number | null; importance: number; customer_intent: string | null; staff_reply_intent: string | null; checkpoint_stage: string | null; similarity: number }> = [];
  let ragTemplates: Array<{ id: string; category: string | null; label: string | null; win_rate: number | null; use_count: number | null; won_count: number | null; similarity: number }> = [];
  // 2026-11-27 作業員L（統括役の頼み・BRAIN_MATERIAL_PARALLEL・既定 off）: 前の部品の答えに依らない材料の読みを、ここで先に始めて置き場で待つ（app/lib/material-prefetch.ts）。
  //   off の時は登録だけ（置き場で今まで通り呼ぶ）。on でも off でも、置き場で同じ関数の答えを同じ順に材料へ足す＝ブレインに渡す文字は同じ。同時に走らせるのは上限（既定 4）まで
  //   入力は会話の id・今の通の並び（typedMessages）・状態・お客様の名前だけ（どれもここで決まっている）。今の番は置き場と同じ純関数（unrepliedCustomerTurn）で出す
  const mpMod = await import("@/app/lib/material-prefetch");
  const mpOn = await (async () => { try { return await (await import("@/app/lib/rollout")).stageOnNow("BRAIN_MATERIAL_PARALLEL", conversationId); } catch { return false; } })(); // 段階で読む（既定 off）
  // 2026-11-27 作業員L（案 2）: 入口が8秒の待ちの間に先に始めた読み（同じ関数・同じ一番新しい通の時だけ・それ以外は捨てて読み直す）
  const mpEarly = mpOn ? mpMod.adoptEarly(conversationId, typedMessages[0]?.created_at ?? null) : null;
  const mpf = mpMod.createMaterialPrefetch(mpOn, mpMod.materialParallelMax(), mpEarly);
  const mpJobs = (await import("@/app/lib/material-prefetch-server")).materialEarlyJobs(supabase, conversationId);
  const mpTurn = unrepliedCustomerTurn(typedMessages);
  const mpNearTrace: { stage: string; ms: Record<string, number>; end?: string } = { stage: "start", ms: {} }; // #1789: end＝読みと時計の先に終えた側（記録だけ・near-opinion-end.ts）
  {
    const custTurnNow = typedMessages[0]?.sender === "customer";
    const notPostApply = !isPostApplyStatus(convStatus);
    mpf.register("offline", mpJobs.offline, notPostApply);
    mpf.register("ptNote", mpJobs.ptNote);
    mpf.register("nearOpinion", async () => {
      const { nearOpinionForTurn, nearOpinionWaitMs, markNearOpinionEnd } = await import("@/app/lib/conductor-near-opinion-server");
      return Promise.race([
        nearOpinionForTurn(supabase, { conversationId, propertyCustomerId: propertyCustomerId ?? null, turnAt: typedMessages[0].created_at, scene: resolveReplyScene({ customerText: mpTurn.text ?? "" }).scene, customerTurn: mpTurn.text ?? "" }, mpNearTrace),
        new Promise<null>((res) => setTimeout(() => { markNearOpinionEnd(mpNearTrace, "clock"); res(null); }, nearOpinionWaitMs())), // #1789: 時計が先なら clock（読みが先に終えていれば残らない）
      ]);
    }, custTurnNow && notPostApply && !!conversationId && (await import("@/app/lib/conductor-near-opinion")).nearOpinionOn());
    mpf.register("sentBundles", async () => { const { loadSentBundles } = await import("@/app/lib/sent-bundles-server"); return Promise.race([loadSentBundles(conversationId), new Promise<[]>((r) => setTimeout(() => r([]), 4_000))]); }, notPostApply && (await import("@/app/lib/sent-bundles")).sentBundlesEnabled()); // 置き場は「申込以降でない」の中
    mpf.register("customerMemo", async () => {
      const { customerMemoNoteFor } = await import("@/app/lib/customer-memo-server");
      return Promise.race([
        customerMemoNoteFor(conversationId, { scene: resolveReplyScene({ customerText: mpTurn.text ?? "" }).scene, customerName: opts?.customerName ?? null }),
        new Promise<null>((r) => setTimeout(() => r(null), 5_000)),
      ]);
    }, notPostApply); // 2026-11-27: 置き場は「申込以降でない」の中（guard が無いと申込以降の番に先読みが走り LLM の呼び出しが1つ増えた）
    // 2026-11-27 作業員L（統括役の頼み・条件の中にあった5つ）: 置き場と同じ条件（guard）が成り立つ番だけ先に始める（成り立たない番は先に読まない＝DB の読みを増やさない）
    mpf.register("pendNow", mpJobs.pendNow, overrideDemoted("two_stage_promise") && notPostApply);
    const mpLastStaffAt = typedMessages.find((m) => m.sender !== "customer")?.created_at ?? null;
    mpf.register("prevDecision", async () => supabase.from("brain_decision_logs").select("created_at, suggested_action, suggested_reply_mode, digest").eq("conversation_id", conversationId).lt("created_at", mpLastStaffAt as string).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      mpOn && !!conversationId && custTurnNow && notPostApply && !!mpLastStaffAt && await (async () => { try { return await (await import("@/app/lib/rollout")).stageOnNow("BRAIN_LAST_TURN_REVIEW", conversationId, LAST_TURN_REVIEW_DEFAULT_STAGE); } catch { return false; } })());
    const mpThree = mpOn && factLedgerMode() !== "off" && notPostApply && factLedgerThreeOn();
    mpf.register("condHistory", async () => supabase.from("property_condition_history").select("changed_field, old_value, new_value, created_at").eq("property_customer_id", propertyCustomerId as string).order("created_at", { ascending: false }).limit(8), mpThree && !!propertyCustomerId);
    mpf.register("dealOutcomes", mpJobs.dealOutcomes, mpThree);
    mpf.register("reapply", mpJobs.reapply, notPostApply); // 置き場は「申込以降でない」の中
  }
  // RAG: incremental mode でも実行する（winning_patterns / templates は毎回必要）。
  // checkpoint RAG のみ非incremental 限定（古い会話セーブポイントの検索は差分分析では不要）。
  if (process.env.OPENAI_API_KEY) {
    // RAGクエリ: 顧客人間性プロファイル + 前回戦略 + フェーズ を中心に構築。
    // 「よろしくお願いします」等の短いメッセージよりも personality_profile の方が
    // winning_patterns.situation（人間性ベース）との embedding 類似度が高い。
    type PcForRag = { personality_profile?: string | null; preferences?: string | null; ai_summary?: string | null };
    const pcForRag = (pcResult.data as PcForRag | null);
    // P0-3/4: winning_pattern と customer_intent を追加。
    // generate-reply 側は 2026-08-25 強化済みで両フィールドを RAG クエリに含めているが、
    // brain-core 側の prevMetaCtx が欠落していたため非対称になっていた。
    // winning_pattern → match_winning_patterns の命中精度向上
    // customer_intent → match_reply_knowledge の意図別ナレッジ命中率向上
    // AIX-META全フィールドをprevMetaCtxに統合（latent_intent/customer_emotion/actionを追加）
    const prevMetaCtx = opts?.prevMeta
      ? [
          opts.prevMeta.action,
          opts.prevMeta.closing_strategy,
          opts.prevMeta.reply_direction,
          opts.prevMeta.winning_pattern,
          opts.prevMeta.customer_intent,
          opts.prevMeta.latent_intent,
          opts.prevMeta.customer_emotion,
          (opts.prevMeta as Record<string, unknown>).checkpoint_stage,
          // 他3経路（aix/action・aix-template-generate・generate-reply）と対称化
          opts.prevMeta.purchase_signal_level ? `温度感: ${opts.prevMeta.purchase_signal_level}` : null,
          opts.prevMeta.engagement_stance ? `押し引き: ${opts.prevMeta.engagement_stance}` : null,
          opts.prevMeta.repeated_concern ? `繰り返し懸念: ${opts.prevMeta.repeated_concern}` : null,
          opts.prevMeta.human_type_label ? `人物タイプ: ${opts.prevMeta.human_type_label}` : null,
        ].filter(Boolean).join(" ")
      : "";
    // typedMessages は created_at DESC（新→旧）順。先頭が最新。
    const recentCustomerMsgs = typedMessages
      .filter(m => m.sender === "customer" && m.text)
      .slice(0, 3)  // DESC先頭3件 = 最新3件（旧: .slice(-3) は最古3件を返していたバグ）
      .map(m => m.text)
      .join(" ");
    // TPOラベル推定: AIX-METAから場面を特定してRAGクエリに明示（成約TPOパターン命中精度向上）
    const lastCustomerMsg = typedMessages.find(m => m.sender === "customer" && Boolean(m.text))?.text ?? "";
    // 2026-09-13 RAG 監査 改善5: TPO（場面）の判定は今回のお客様の未返信の連投を中心に（根拠は tpo-hint.ts）
    const unrepliedTurnForTpo = (() => {
      const out: string[] = [];
      for (const m of typedMessages) { // 新しい順
        if (m.sender === "staff") break;
        if (m.sender === "customer" && m.text) out.unshift(m.text);
      }
      return out.length ? out.join("\n") : lastCustomerMsg;
    })();
    const tpoHint = inferTpoHint({
      customerTurn: unrepliedTurnForTpo ?? "",
      lastStaffMsg: typedMessages.find(m => m.sender === "staff" && Boolean(m.text))?.text ?? null,
      convStatus,
      prevIntent: opts?.prevMeta?.customer_intent ?? null,
      prevAction: opts?.prevMeta?.action ?? null,
      prevEmotion: (opts?.prevMeta as { customer_emotion?: string | null } | undefined)?.customer_emotion ?? null,
    });
    // 2026-09-13 AIX-META × RAG 監査: 問いは「探す文書と同じ構成」にする（1本の問いを全 RAG で使い回すのをやめ、2本に分けた）。
    //   ① ナレッジ（本文・きっかけ例＋state で埋め込み・戦略語なし）→ 場面ラベル＋state＋直前のスタッフ発言＋今回の顧客の連投
    //     旧: 前回の AIX-META（action・closing_strategy・reply_direction・意図・温度感 等12項目）・プロファイルを混ぜた1本の問い
    //     → 本番の問いで「実際にスタッフが送った返信」への近さ 0.485 → 文書と同じ構成で 0.525。前回の判断が自分の検索を引っぱる自己強化も解消
    //   ② 成功パターン（personality_profile＋winning_pattern で埋め込み）・テンプレート（カテゴリ＋ラベル）→ 人物像と戦略の問い（文書側にも戦略語がある）
    // 2026-09-23 竹内「セットされる文の質を上げる」で、問いから定型の挨拶を落とす案を試したが**入れなかった**。
    //   自然実験（SQL・同じ主旨の質問を比べる）では「宜しくお願い致します×2＋本題」で正解が 2位→11〜14位 に落ちていたが、
    //   実データ14件で前後の順位を比べると **上がった1／下がった4／変わらず7**、枠（12件）に入った数は 3→2 と減った。
    //   対象の多くは申込フォームの記入内容で、定型を落としてもベクトルの向きが変わるだけだった。
    //   測り直す時は scripts/audit-rag-query-strip.ts（設計知見「監査で止める」）
    const lastStaffForRag = typedMessages.find(m => m.sender === "staff" && Boolean(m.text))?.text ?? "";
    const ragQueryInput = [
      tpoHint ? `[TPO:${tpoHint}]` : null,
      `${convStatus ?? ""}:`,
      lastStaffForRag ? `[前返信]${lastStaffForRag.slice(0, 150)}` : null,
      `[顧客]${(unrepliedTurnForTpo || recentCustomerMsgs).slice(0, 600)}`,
    ].filter(Boolean).join(" ").slice(0, 1500);
    // 人物像・戦略が1つも無い会話（初回・プロファイル未作成）は空にして、ナレッジと同じ問いで引く（state だけの短い問いは精度が出ない）
    const strategyParts = [
      pcForRag?.personality_profile,                   // 顧客の人間性（winning_patterns の埋め込み元と同じ）
      pcForRag?.ai_summary?.slice(0, 200) ?? null,     // AIによる顧客プロファイル分析
      pcForRag?.preferences,                           // 希望・こだわり条件
      prevMetaCtx,                                     // 前回の AIX-META（戦略・人物タイプ・温度感）
    ].filter(Boolean);
    const strategyQueryInput = strategyParts.length ? [...strategyParts, convStatus].filter(Boolean).join(" ").slice(0, 1500) : "";
    if (ragQueryInput.trim()) {
      try {
        const [qEmb, sEmbRaw] = await Promise.all([
          generateEmbedding(ragQueryInput),
          strategyQueryInput.trim() ? generateEmbedding(strategyQueryInput) : Promise.resolve(null),
        ]);
        const sEmb = sEmbRaw ?? qEmb; // 人物像・戦略が無い会話（初回など）はナレッジと同じ問いで引く
        if (qEmb) {
            // 2026-09-13 RAG 監査: 過去のセーブデータの検索（match_conversation_checkpoints）はやめた。
            //   ① RPC が uuid と text の型不一致で毎回エラー＝一度もプロンプトに入っていなかった（error を捨てていた）。
            //   ② セーブデータは積み上げ式で最新1件が全量（下の latestCheckpoint で毎回入る）。古い版は置き換え済みの金額・状態を含むため、
            //      直して入れると古い事実の注入（穴:G6）になる（あや: 1版目「エスリード…1番手で申込入っている」）。
            //   残りの3本は2段の直列をやめて1回の並列にした（旧: checkpoints+knowledge → winning+templates）
            const [knRes, wpRagResult, tplRagResult] = await Promise.all([
              // match_reply_knowledge: incremental でも実行（原則・知識は毎回必要）
              supabase.rpc("match_reply_knowledge", {
                query_embedding: qEmb,
                // 2026-09-13 2層ブレイン: 今回の発言の層は上位12件（今回の発言と戦略の場面に近いものだけ）
                // 2026-10-27 節約②（BRAIN_RAG_STATE_FILTER・既定 off）: 多めに取って段階の違う行を落とす（app/lib/brain-rag-state-filter.ts）
                // 2026-12-31 7時台 W1（台帳 #2092 ②）: 引く数は表 knowledgeFetchCountOf に（off は前の式と同じ 絞り on 30／60・絞り off 12／30。BRAIN_RAG_KNOWLEDGE_FETCH60 の on は絞り on の今の発言の層だけ 60）
                match_count: knowledgeFetchCountOf(isFreshLayer),
                min_importance: 8,
                boost_state: tpoHint ?? null,
              }),
              // winning_patterns RAG: 人物像・戦略の問いで引く。2026-09-13 2層ブレイン: 戦略の材料なので今回の発言の層では引かない
              isFreshLayer
                ? Promise.resolve({ data: [] as unknown[], error: null as { message: string } | null })
                : supabase.rpc("match_winning_patterns", {
                query_embedding: sEmb,
                match_count: 9,
                min_importance: 8,
              }),
              // templates RAG: 会話フェーズ・戦略に最も近いテンプレを取得（バルクフェッチ廃止）。人物像・戦略の問いで引く
              supabase.rpc("match_templates", {
                query_embedding: sEmb,
                match_count: 8,
              }),
            ]);
            ragKnowledgeRaw = ((knRes as { data: unknown }).data ?? []) as RagKnowledgeRow[];
            if (brainRagStateFilterOn()) ragKnowledgeRaw = filterKnowledgeByState(ragKnowledgeRaw, convStatus, isFreshLayer ? 12 : 30);
            if (!isFreshLayer && convStatus && brainRagExamplesOn()) {
              try {
                const { data: exRows } = await supabase.rpc("match_reply_examples", { query_embedding: qEmb, match_count: 20, filter_states: [convStatus] });
                const rows0 = (exRows ?? []) as Array<{ id: string; sent_reply: string | null; conversation_state: string | null; similarity: number | null }>;
                const { data: exConv } = rows0.length ? await supabase.from("ai_reply_examples").select("id, conversation_id, entry_source").in("id", rows0.map((r) => r.id)) : { data: [] };
                ragExamplesRaw = pickRagExamples(rows0, (exConv ?? []) as Array<{ id: string; conversation_id: string | null; entry_source: string | null }>, conversationId ?? null);
              } catch (e) { console.warn(JSON.stringify({ tag: "brain:rag-examples", conversationId, error: String(e).slice(0, 160) })); }
            }
            // 2026-09-13 RAG 監査: RPC の error を捨てていたため、検索が丸ごと死んでいても気づけなかった（セーブデータ検索は毎回エラーだった）。
            //   件数・エラー・最大類似度を1行で出す（精度の見張りと、改善の前後比較に使う）
            {
              const maxSim = (rows: unknown) => {
                const arr = (rows ?? []) as Array<{ similarity?: number }>;
                return arr.length ? Math.round(Math.max(...arr.map((r) => r.similarity ?? 0)) * 1000) / 1000 : null;
              };
              logWatchMaterial(JSON.stringify({   // 2026-10-08 8巡目: 見張りの行にも件数・エラーを控える（line-watch-materials）
                tag: "brain:rag", conversationId, tpo: tpoHint ?? null, qlen: ragQueryInput.length, slen: strategyQueryInput.length,
                knowledge: { n: (knRes.data ?? []).length, max: maxSim(knRes.data), err: knRes.error?.message ?? null },
                winning: { n: (wpRagResult.data ?? []).length, max: maxSim(wpRagResult.data), err: wpRagResult.error?.message ?? null },
                templates: { n: (tplRagResult.data ?? []).length, max: maxSim(tplRagResult.data), err: tplRagResult.error?.message ?? null },
              }));
            }
            ragWinningPatterns = ((wpRagResult.data ?? []) as Array<{
              situation: string | null;
              pattern: string;
              closing_action: string | null;
              human_type_label: string | null;
              outcome_type: string;
              notes: string | null;
              win_rate: number | null;
              importance: number;
              customer_intent: string | null;
              staff_reply_intent: string | null;
              checkpoint_stage: string | null;
              similarity: number;
            }>).filter((w) => w.similarity >= 0.5);
            // RAGソフトブースト: 現在のcheckpoint_stageと一致するパターンを先頭に並び替える
            // embedding類似度で取得済みの結果を、フェーズ一致パターンが前に来るよう再ソートするのみ
            const currentStage = (opts?.prevMeta?.checkpoint_stage as string | null | undefined) ?? null;
            // 2026-10-08 竹内さん: 段階が合う物の中で確定の成約（[成約確定]）を先に（より重い正解・WIN_CONFIRMED_WEIGHT=off で旧＝段階だけ）
            ragWinningPatterns = orderWinningPatterns(ragWinningPatterns, currentStage, process.env);
            // templates RAG: 類似度 0.4 以上、won_count 降順でソート（成約実績を最優先）
            ragTemplates = ((tplRagResult.data ?? []) as typeof ragTemplates)
              .filter((t) => t.similarity >= 0.4)
              .sort((a, b) => (b.won_count ?? 0) - (a.won_count ?? 0));
          }
      } catch (e) {
        // RAG失敗は静的バケットのみで動作継続（既存方針）。ただし握り潰さずログに残す
        console.warn(JSON.stringify({ tag: "brain:rag", conversationId, error: e instanceof Error ? e.message : String(e) }));
        noteWatchMaterials(conversationId, "brain", "rag", { err: (e instanceof Error ? e.message : String(e)).slice(0, 120), timeout: isTimeoutError(e instanceof Error ? e.message : String(e)) });
      }
    }
  }


  // B3(Fable5): 今日の日付・最終顧客メッセージからの経過日数・総メッセージ数をプロンプト冒頭に注入。
  // これが無いと Haiku は経過時間を知り得ず、closing_strategy に架空の日付を創作していた
  const lastCustomerMsg = typedMessages.find((m) => m.sender === "customer"); // messagesは新しい順
  const daysSinceLastCustomerMsg = lastCustomerMsg
    ? Math.floor((Date.now() - new Date(lastCustomerMsg.created_at).getTime()) / 86_400_000)
    : null;
  // 2026-09-12 方針D: 今日に曜日を付け、14日分の曜日表も渡す（closing_strategy 等で曜日を自分で計算させない）
  const todayStr = jstYmdWeekday();
  // 2026-10-13 竹内さん（ゆーた）「挨拶はお客さん1人につき1日一度で、2度目からは挨拶抜き」: 今日（JST）こちらが既に挨拶・会話文を送った事実を材料に渡す
  //   （判定は daily-greeting.staffTalkedToday＝返信・AIX・画面と同じ関数。手打ち・AIX・予約・グループ経由すべての staff の通）。戻す: GREETING_ONCE_PER_DAY=off
  const greetedTodayFact = greetingOncePerDayEnabled() && staffTalkedToday(typedMessages.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at })));
  const timingText = `\n【時間情報】今日: ${todayStr}${BRAIN_HISTORY_TIME_ON ? ` 今 ${jstHmNow()}` : ""}（曜日表: ${weekdayTable(Date.now(), 14)}。日付に曜日を付ける時はこの表を使い、表に無い日付には曜日を付けない） /最終顧客メッセージ: ${daysSinceLastCustomerMsg !== null ? `${daysSinceLastCustomerMsg}日前` : "不明"} / 総メッセージ数: ${totalMessageCount ?? typedMessages.length}件（履歴は直近${typedMessages.length}件のみ表示）${greetedTodayFact ? "\n【今日の挨拶】今日こちらは既にこのお客様へ送っている（挨拶はお客様1人につき1日1回）。reply_opener に「お世話になっております」を選ばない" : ""}`;
  // 2026-11-06 作業員9（弱い所 345・KB P1 9fd703f4・MGMT_NIGHT_BRAIN_NOTE=on・既定 off）: 夜にお客様が管理会社にしか答えられない事（礼金・駐車場 等）を聞いた番は、
  //   今は結果を持っていない事実と竹内さんの決まり（確認の約束の返信→翌日 AIX【確認した】）を時間情報の後ろに1行（判断はブレイン・app/lib/mgmt-hours-split.ts）
  const mgmtNightText = mgmtNightBrainNoteOn() ? (() => {
    const burst: string[] = [];
    for (const m of typedMessages) { if (m.sender !== "customer") break; if (m.text) burst.push(m.text); }
    const customerText = burst.reverse().join("\n");
    const note = nightMgmtBrainNote({ hour: jstParts().hour, customerText });
    // 案A（MGMT_NIGHT_PICKER_NOTE=on・既定 off）: 1行が出る番だけ、話題に当たるピッカーは「今夜はまだ押せない」を足す
    return note && mgmtNightPickerNoteOn() ? note + nightPickerLine(customerText) : note;
  })() : "";

  // 2026-09-23 竹内「送信の時間にたいしてどのように返信しているかも学べば…返信したのとAIXも掛け合わせたらより鮮明になる」:
  //   上の【時間情報】は日単位の1行しか無く、「何を送って何時間経ったか」「その種類は普通どれくらいで返るか」が無かった。
  //   実測（scripts/audit-reply-timing.ts）で種類ごとに返り方が全く違うと分かったので、種類と経過時間を掛け合わせて渡す。
  //   詳細と数字は app/lib/send-reply-timing.ts
  const lastStaffMsg = typedMessages.find((m) => m.sender !== "customer");   // messages は新しい順
  const lastStaffAtIso = lastStaffMsg?.created_at ?? null;
  const lastStaffAixType = lastStaffAtIso
    ? (aixLogs.find((l) => Math.abs(Date.parse(l.created_at) - Date.parse(lastStaffAtIso)) <= 3 * 60_000)?.aix_type ?? null)
    : null;
  // 2026-09-23 竹内「行う（固定の事実を別枠で必ず渡す）」:
  //   AI が会社の事実（店舗の有無・緊急連絡先のルール・キャンセルできる時期）を知らずに作文していた。
  //   ナレッジには正解があったが検索の当たり外れで届かないので、**聞かれた時だけ確実に渡す**。
  //   ⚠ 物件・保証会社によって変わる事は入れない（竹内「物件によって保証会社に違いあるから適当に答えない」）
  //   お客様の直近の発言（連投を拾うため3通まで）で当てる
  //   2026-09-23 S6 の実測: 結合すると [画像] の書き起こし（TikTok/SUUMO の画面文字）が当たりの50%を占めた → 1通ずつ渡す（画像の通は外れる）
  // 2026-10-08 竹内さん Q11・Q-C: 会社の事実はブランド（conversations.account）で分ける（スモラの「2,980円＋前家賃」をイエヤス・ギガの会話に出さない）
  const convAccount: string | null = await (async () => {
    try { const { data } = await supabase.from("conversations").select("account").eq("id", conversationId).maybeSingle(); return ((data as { account?: string | null } | null)?.account ?? null); }
    catch { return null; }
  })();
  // 2026-10-20 竹内さん（13:07 の画面）: 窓はこちらの最後の送信より後のお客様の発言だけ（既に答えた前の話題の事実を「今聞いている」と渡さない）。戻す COMPANY_FACT_TURN_SCOPE=off
  // 2026-11-29 作業員A（#881）: 段階で読む会社の事実（住居用のみ 等・既定 off）は on の物だけ渡す。渡した番に印 residential_only（material_marks）
  const cfStaged = (await import("@/app/lib/company-facts-staged")).companyFactsEnabledStaged();
  // 2026-11-30 作業員A（#882・APPLICATION_LINE_DOCS_ONLY・既定 off）: 書類だけの線で【申込へ】の押下だけの会話が申込前になった番だけ印 application_line_docs_only（線が動いた番）
  const appLineDocsOnlyMark = applicationLineDocsOnlyOn() ? await (async () => {
    try { const f = await loadPostApplyFacts(supabase, conversationId); return f.applicationLineDocsOnly && f.applicationPushOnlyAt && !resolvePostApply(f).postApply ? 1 : 0; }
    catch { return 0; }
  })() : 0;
  const residentialOnlyMark = cfStaged.has("COMPANY_FACT_RESIDENTIAL_ONLY") && matchCompanyFacts(customerTextsForCompanyFacts([...typedMessages].reverse()), { account: convAccount, enabledStaged: cfStaged }).some((f) => f.id === "residential_only") ? 1 : 0;
  let companyFactProactiveMark = 0, mindsetFreshMark = 0; // 2026-12-01 作業員A（印 company_fact_proactive・字数／mindset_fresh）
  // 2026-12-01 作業員A（D の調べ・統括役の頼み）: 材料に出た会社の事実の id（buildCompanyFactsNote と同じ当て方）。印 company_fact:<id> は materialMarks を作った後に付ける（記録だけ）
  // 2026-12-02 作業員A（COMPANY_FACT_VIEWING_AREA・既定 off）: 直近20通（お客様・こちら）に大阪府の外の所在地があるか（内覧の問いに地名が無い形・元の事例 969f0162）
  const viewingOutOfAreaContext = cfStaged.has("COMPANY_FACT_VIEWING_AREA") ? (await import("@/app/lib/company-facts")).outOfAreaInTexts(typedMessages.slice(0, 20).map((m) => m.text)) : false; const farAreaContext = cfStaged.has("COMPANY_FACT_OUT_OF_AREA_INTRO") ? (await import("@/app/lib/company-facts")).farAreaInTexts(typedMessages.slice(0, 20).map((m) => m.text)) : false; // 2026-12-15 作業員W2（92b034a2・既定 off）
  const companyFactIds = matchCompanyFacts(customerTextsForCompanyFacts([...typedMessages].reverse()), { account: convAccount, applying: isPostApplyStatus(convStatus), enabledStaged: cfStaged, viewingOutOfAreaContext, farAreaContext }).map((f) => f.id);
  const companyFactsText = buildCompanyFactsNote(
    customerTextsForCompanyFacts([...typedMessages].reverse()),
    { account: convAccount, applying: isPostApplyStatus(convStatus), enabledStaged: cfStaged, viewingOutOfAreaContext, farAreaContext },
  ) + brandCostOverrideNote(convAccount)
    // 2026-11-05 竹内さん No.10: 延滞歴・カードローン等の審査の不安は、独立系の保証会社の知識から返信で言ってよい（材料は guarantor-companies のマスタ側・既定 on）
    + (await import("@/app/lib/guarantor-companies")).buildScreeningHistoryNote(customerTextsForCompanyFacts([...typedMessages].reverse()))
    // 2026-12-01 作業員A（棚卸し info-kind-1112 の作り直し・COMPANY_FACT_PROACTIVE 既定 off・名簿）: 聞かれていなくても、口にした不安から先回りで使える会社の事実（数えは L の w21-night）
    + (await (async () => { const cp = await import("@/app/lib/company-fact-proactive"); if (!cp.companyFactProactiveEnabled()) return ""; const n = cp.buildProactiveFactsNote(customerTextsForCompanyFacts([...typedMessages].reverse()), { account: convAccount }); if (n) companyFactProactiveMark = n.length; return n; })());
  // 2026-11-18 作業員L（COMPANY_FACT_CANCEL_WIDE・既定 shadow）: 申込の段で広げたキャンセルの網だけに当たった番を記録する（材料には足さない）
  let cancelWideShadow = false;
  try {
    const cfm = await import("@/app/lib/company-facts");
    if (cfm.companyFactCancelWideMode() === "shadow" && cfm.cancelWideOnlyHit(customerTextsForCompanyFacts([...typedMessages].reverse()), isPostApplyStatus(convStatus))) {
      cancelWideShadow = true;
      console.log(JSON.stringify({ tag: "brain:cancel-wide-shadow", conversationId }));
    }
  } catch { /* 記録だけ */ }
  const sendReplyTimingText = buildSendReplyTimingNote({
    lastStaffAt: lastStaffAtIso,
    lastStaffAixType,
    // 最新のメッセージがお客様なら、直前のこちらの送信には返事が来ている
    customerRepliedAfter: typedMessages[0]?.sender === "customer",
    // ブレインが走るのはほとんどお客様が返信した瞬間なので、「何時間で返してきたか」を渡す
    customerRepliedAt: lastCustomerMsg?.created_at ?? null,
    staffCount: typedMessages.filter((m) => m.sender !== "customer").length,
    customerCount: typedMessages.filter((m) => m.sender === "customer").length,
  });

  // Build customer conditions context
  type PC = { desired_area?: string | null; floor_plan?: string | null; rent_min?: number | null; rent_max?: number | null; move_in_time?: string | null; preferences?: string | null; ng_points?: string | null; walk_minutes?: number | null; last_property_sent_at?: string | null; property_send_count?: number | null; ai_summary?: string | null; ai_summary_json?: Record<string, unknown> | null; personality_profile?: string | null; pet?: boolean | null; floor_area_min?: number | null; floor_area_max?: number | null; commute_station?: string | null; commute_minutes?: number | null; commute_mode?: string | null; area_mode?: string | null; initial_cost_limit?: number | null; building_age?: number | null; other_requests?: string | null; occupants?: number | null; floor_min?: number | null; desired_area_note?: string | null; desired_area_note_fp?: string | null } | null;
  const pc = (pcResult.data ?? null) as PC;
  const condParts: string[] = [];
  if (pc?.desired_area) condParts.push(`エリア: ${pc.desired_area}${condOriginalSuffix(pc, "area")}`); // 2026-12-11 作業員F: BRAIN_COND_ORIGINAL_SIDE（off は今と同じ）
  if (pc?.area_mode && pc.area_mode !== "auto") condParts.push(`エリアモード: ${pc.area_mode === "ward" ? "市区町村優先" : pc.area_mode === "station" ? "駅・路線優先" : pc.area_mode === "both" ? "市区町村+駅両方" : pc.area_mode}`);
  if (pc?.floor_plan) condParts.push(`間取り: ${pc.floor_plan}${condOriginalSuffix(pc, "floor_plan")}`); // 2026-12-11 作業員F: BRAIN_COND_ORIGINAL_SIDE
  if (pc?.rent_min) condParts.push(`家賃下限: ${manYen(pc.rent_min as number)}万`);
  if (pc?.rent_max) condParts.push(`家賃上限: ${manYen(pc.rent_max as number)}万`);
  if (pc?.floor_area_min || pc?.floor_area_max) {
    const areaMin = pc.floor_area_min ? `${pc.floor_area_min}㎡以上` : "";
    const areaMax = pc.floor_area_max ? `${pc.floor_area_max}㎡以下` : "";
    condParts.push(`広さ: ${[areaMin, areaMax].filter(Boolean).join("〜")}`);
  }
  if (pc?.walk_minutes) condParts.push(`駅徒歩: ${pc.walk_minutes}分以内`);
  { const cl = commuteCondLine(pc); if (cl) condParts.push(cl); } // 2026-12-11 作業員C: off は今と同じ文（commute-mode-brain）・on で電車でない手段は手段を書く
  if (pc?.move_in_time) condParts.push(`入居: ${pc.move_in_time}`);
  { const petPart = petCondPart(pc?.pet as boolean | null | undefined); if (petPart) condParts.push(petPart); } // 2026-12-11 作業員D: BRAIN_PET_FALSE_WORDING（brain-pet-wording.ts・false＝希望なしを「不可」と書かない）
  if (pc?.initial_cost_limit) condParts.push(`初期費用上限: ${manYen(pc.initial_cost_limit as number)}万`);
  if (pc?.building_age) condParts.push(`築年数: ${pc.building_age}年以内`);
  if (pc?.occupants) condParts.push(`入居人数: ${pc.occupants}名`); // 2026-10-02 条件ヒアリング ⑨ご入居人数
  if (pc?.preferences) condParts.push(`希望: ${pc.preferences}`);
  condParts.push(...condNgFloorParts(pc)); // 2026-12-11 作業員F: BRAIN_SEARCH_COND_EXTRA（off は NG だけ＝今と同じ・on で階の下限も）
  if (pc?.other_requests) condParts.push(`その他要望: ${pc.other_requests}`);
  const condText = (condParts.length > 0 ? `\n顧客条件: ${condParts.join(" / ")}${searchModeCondSuffix(pc, typedMessages)}` : "") // 2026-12-08 作業員L 2代目: 検索の形の材料（SEARCH_MODE_BRAIN 既定 off＝空）
    + searchModeCallField(STATIC_BRAIN_SYSTEM.includes(SEARCH_MODE_FIELD))
    + prefMapCondSuffix(pc as Record<string, unknown> | null, typedMessages) // 2026-12-09 作業員C: こだわりの地図（PREF_MAP_BRAIN 既定 off＝空・条件の話の番と地図の無い番だけ） // 2026-12-08 作業員C: 読み込み時の定数（STATIC_BRAIN_SYSTEM）に欄が無く、今の番で on（yuma・pct）の時だけ会話ごとの材料に欄を足す（off・all＝空）
    + prefMapMoveInCallLine(pc as Record<string, unknown> | null, typedMessages) + prefMapAreaUnreadCallLine(pc as Record<string, unknown> | null, typedMessages) // ⑨ エリアの読めない語の材料（既定 off＝空）・2026-12-09 作業員E ⑧: 地図の move_in を月の幅で（PREF_MAP_MOVE_IN×PREF_MAP_BRAIN 既定 off＝空）
    + condScopeMaterialLine([...typedMessages].reverse()) + condScopeCallField([...typedMessages].reverse()); // 2026-12-09 作業員E ④: 条件の言い直しの読み（材料・typedMessages は新しい順なので古い順に）と項目の欄（BRAIN_COND_SCOPE_FIRST 既定 off＝空） // 2026-12-08 作業員C: 読み込み時の定数（STATIC_BRAIN_SYSTEM）に欄が無く、今の番で on（yuma・pct）の時だけ会話ごとの材料に欄を足す（off・all＝空）

  // 【顧客プロファイル】ai_summary_json（emotion/urgency/style/personality_profile）由来。
  // 顧客ごとに変わるため必ず userPrompt 側に注入する（system側に入れると prompt caching が壊れる）
  let profileText = "";
  const aiSummary = pc?.ai_summary_json ?? null;
  if (aiSummary && typeof aiSummary === "object") {
    const summaryStr = (key: string): string | null => {
      const v = (aiSummary as Record<string, unknown>)[key];
      return typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null;
    };
    const emotion = summaryStr("emotion");
    const urgency = summaryStr("urgency");
    const style = summaryStr("style");
    // 人間性: Opus確定版の長期プロファイル（personality_profileカラム）を優先、なければai_summary_json内のもの
    const personality = (pc?.personality_profile && pc.personality_profile.trim())
      ? pc.personality_profile.trim().slice(0, 300)
      : summaryStr("personality_profile");
    const profileLines: string[] = [];
    // 2026-12-01 作業員A（MINDSET_FRESH_READ=on の時は前回の気持ち＝温度感を渡さない・既定 off は今まで通り）
    if (emotion && (await import("@/app/lib/mindset-fresh-read")).mindsetFreshReadEnabled()) mindsetFreshMark = 1;
    else if (emotion) profileLines.push(`- 温度感: ${emotion}（${emotionChoicesText()}）`);
    if (urgency) profileLines.push(`- 時期感: ${urgency}（今月中/3ヶ月以内/半年以上/未確認）`);
    if (style) profileLines.push(`- 文体: ${style}（絵文字多用/短文/ビジネスライク/丁寧/普通）`);
    if (personality) profileLines.push(`- 人間性: ${personality}`);
    if (profileLines.length > 0) {
      profileText = `\n【顧客プロファイル（ai_summary由来・参考）】\n${profileLines.join("\n")}\n→ closing_strategy・next_steps はこの顧客プロファイルを反映した内容にすること\n→ 不安タイプ→強引に押さない / urgency高い→スピード感を前面に出す 等`;
    }
  }

  // 【顧客の会話ストーリー】ai_summary全文（テキスト版）。プロファイル(JSON由来)とは別に、
  // 顧客の全文脈（経緯・今の状況・次の必須対応）を戦略決定の材料として注入する
  const aiSummaryFullRaw = (pc?.ai_summary ?? "").trim();
  // 2026-11-12 作業員1: 切った時は MATERIAL_CUT_LOG=on でログ（切り方は同じ）
  const aiSummaryFullText = clipMaterialLogged(aiSummaryFullRaw, 1500, "brain:ai_summary", conversationId);
  const aiSummaryNote = aiSummaryFullText
    ? `\n【顧客の会話ストーリー（ai_summary全文・必ず読むこと）】\n${aiSummaryFullText}\n→ この顧客の全文脈を踏まえてclosing_strategy・next_stepsを決定すること\n`
    : "";

  const statusMeaning = convStatus && STATUS_MEANING[convStatus] ? STATUS_MEANING[convStatus] : (convStatus ?? "");
  const statusText = convStatus ? `\n現在のステータス: ${statusMeaning}` : "";
  // 2026-11-12 作業員19（時間の土台・TIME_FACTS=on・既定 off＝空文字で今と1文字も変わらない）: 今・曜日・祝日・電話／弊社／管理会社の営業・お客様とこちらが最後に送ってからの経過・入居希望日までの日数を、
  //   決まった計算（app/lib/time-facts.ts）の事実の1行で渡す（道の言葉は入れない・決めるのはブレイン）。約束の期限（calendar_events の【連絡日】）は後で足す
  const timeFactsText = timeFactsEnabled() ? (() => {
    try {
      const mv = resolveConditionMoveIn(pc?.move_in_time ?? null, { nowIso: new Date().toISOString() });
      return timeFactsLine(computeTimeFacts({
        hour: jstParts().hour,
        lastCustomerAtIso: typedMessages.find((m) => m.sender === "customer")?.created_at ?? null,
        lastStaffAtIso: typedMessages.find((m) => m.sender !== "customer" && !m.is_aix_generated)?.created_at ?? typedMessages.find((m) => m.sender !== "customer")?.created_at ?? null,
        moveInYmd: mv.kind === "future" ? ymdStrOf(mv.start.ymd) : null,
      }));
    } catch { return ""; }
  })() : "";
  // 2026-11-12 作業員19（PROMISE_DEADLINE_WORDS=on・既定 off＝空文字）: 約束の種類ごとの期日の言葉（今の時刻・実送信の数から作った表・app/lib/promise-deadline-words.ts）を事実として。決めるのはブレイン
  const deadlineWordsText = promiseDeadlineWordsEnabled() ? promiseDeadlineWordsLine({ hour: jstParts().hour }) : "";

  // Recent starred examples (good replies) for this customer
  // 2026-09-11 データ衛生: 生成失敗文（☆付きで混入していた）・テスト送信は優良返信例にしない（読む側で除外）
  const examples = ((examplesResult.data ?? []) as Array<{ sent_reply: string | null; is_starred: boolean | null }>)
    .filter((e) => isUsableExampleText(e.sent_reply) && isCustomerFacingExample(e.sent_reply));
  const examplesText = examples.length > 0
    ? `\n過去のスタッフ優良返信例:\n${examples.map((e) => `- ${fixExampleWeekdays(normalizeBannedPhrasing(e.sent_reply ?? "").text)}`).join("\n")}`
    : "";

  // key_facts は jsonb 配列（{type, value}[]）で返る — 文字列連結すると [object Object] になるため value を整形する
  type CheckpointFact = { type?: string; value?: string };
  type Checkpoint = { checkpoint_index: number; summary: string | null; key_facts: CheckpointFact[] | null; conversation_stage: string | null };
  const latestCheckpoint = ((checkpointsResult.data ?? []) as Checkpoint[])[0] ?? null;
  const checkpointFactsLine = Array.isArray(latestCheckpoint?.key_facts)
    ? (latestCheckpoint!.key_facts as CheckpointFact[]).map((f) => f?.value ?? "").filter(Boolean).join(" / ")
    : "";
  // RAG検索で引き出した関連CP（最新CP以外・類似度順 → checkpoint_index昇順で時系列表示）
  const latestIdx = latestCheckpoint?.checkpoint_index ?? -1;
  const uniqueRagCps = ragCheckpoints
    .filter(cp => cp.checkpoint_index !== latestIdx && (cp.summary ?? "").trim())
    .sort((a, b) => a.checkpoint_index - b.checkpoint_index);
  const ragCpText = uniqueRagCps.length > 0
    ? "\n\n【過去の関連セーブデータ（現在の会話に関係する古い事実）】\n" +
      uniqueRagCps.map(cp => "■ セーブ #" + cp.checkpoint_index + ":\n" + (cp.summary ?? "").slice(0, 1000)).join("\n---\n")
    : "";
  const checkpointText = latestCheckpoint?.summary
    ? "\n【会話セーブデータ（最新・確認済み事実の全量・最重要。ここに書かれた金額/物件/日付と矛盾する提案をしない）】\n" + latestCheckpoint.summary + (checkpointFactsLine ? "\n主要事実: " + checkpointFactsLine : "") + ragCpText
    : "";

  // Sent properties — what has already been proposed to this customer
  // 監査FIX(2026-08-20): 募集状況・番手・家賃・顧客反応（構造化済みの行のみ）を注釈として付与。
  // urgency_appropriate（「残り1室」等の緊急表現の事実根拠）と current_property の接地に使う
  // sent_via: 画像から読み取って記録した物の経路（aix:property_recommendation 等）。sent_properties 由来は null
  // channel: 送った経路（pickup / recommendation …・2026-09-24）。shared_only: グループに共有しただけ（お客様には未送付）
  // 2026-09-24: 組み立ては app/lib/sent-props-text.ts（純関数）に切り出した。お客様に送った行 → 画像の行 → 共有のみの行 の順
  //   （物件名＋号室の重複除けがこの順で効くので送った事実が勝つ）。📤ピックアップ／🌟オススメの印は channel から
  const sentProps = buildSentProps({
    // 2026-10-24: 列を切り替える select（image_url）は型の読み取りができない＝unknown を通す（行の形は CustomerRow のまま）
    customerRows: (sentPropsResult.data ?? []) as unknown as Parameters<typeof buildSentProps>[0]["customerRows"],
    imageRows: (sentImagePropsResult.data ?? []) as unknown as Parameters<typeof buildSentProps>[0]["imageRows"], // 2026-11-19: facts を足す select は型の読み取りが通らない＝unknown を通す
    sharedRows: ((sentPropsResult as { shared?: Parameters<typeof buildSentProps>[0]["sharedRows"] }).shared ?? []),
    imageFacts: sentImageFactsOn(), // 2026-11-19 作業員L（SENT_IMAGE_FACTS_TO_BRAIN・11/21 から既定 on・=off で止まる）
  });
  // 2026-10-24 q053 型（P0「材料が届いていない」）: 送った資料の読み取りの現況・退去予定・入居可能日・内覧可能日を送った物件の行に載せる
  //   （BRAIN_SENT_SHEET_VACANCY=on の時だけ・既定 off＝今と同じ）。読めなかった時は載せないだけ（判断は変えない）
  if (sentSheetVacancyOn()) {
    const urls = [...new Set(sentProps.flatMap((p) => (p.shared_only ? [] : p.image_urls ?? [])))].slice(0, 40);
    if (urls.length) {
      try {
        const { data: det, error } = await supabase.from("image_details").select("image_url, lines").in("image_url", urls);
        if (error) throw new Error(error.message);
        const byUrl = new Map(((det ?? []) as Array<{ image_url: string; lines: unknown }>).map((d) => [d.image_url, d.lines]));
        const n = attachSheetVacancy(sentProps, byUrl);
        console.log(JSON.stringify({ tag: "brain:sent-sheet-vacancy", conversationId, urls: urls.length, read: byUrl.size, attached: n }));
      } catch (e) {
        console.warn(JSON.stringify({ tag: "brain:sent-sheet-vacancy", conversationId, error: String(e).slice(0, 160) }));
      }
    }
  }
  // 2026-11-13 作業員16（統括役の頼み・作業員4 の持ち場の代わり・実例 12105・12555・10911）: 指す物を解く欄 ref_resolve（REF_RESOLVE=on|shadow の時だけ・既定 off＝今と1文字も変わらない）
  //   送った物件の行に束の番号・見積の初期費用（既に読んだ aix_usage_logs の estimate_sheet の本文から・DB を足さない）を付け、今の連投の「ここ・あれ・上記・↑・URL・画像」を解く。
  //   on＝送った物件の一覧の後に【お客様の言葉が指す物】の1行を足す（道の前の材料）／shadow＝meta.ref_resolve に記録だけ
  let refResolveRec: (RefResolve & { digest: string | null; handoff: RefHandoffReason[] }) | null = null;
  // 物件ごとの状況の台帳（property-thread）は1回だけ読む（ref_resolve と、後ろの文書の要点の対象選び＝focusDocDigest で同じ読みを使う・読む順を合わせる）
  let ptOnce: Promise<import("@/app/lib/property-thread").PropertyThreadState | null> | null = null;
  const loadPtOnce = () => (ptOnce = ptOnce ?? (async () => {
    const { loadPropertyThreads } = await import("@/app/lib/property-thread-server");
    return Promise.race([loadPropertyThreads(conversationId), new Promise<null>((r) => setTimeout(() => r(null), 6_000))]);
  })());
  const refMode = refResolveModeOf(); // 2026-11-15 作業員J: 既定 on（ref-resolve.refResolveModeOf）
  if (refResolveOn()) {
    try {
      attachBundles(sentProps);
      // 見積の初期費用は estimate_records から（統括役の決め 11/13・作業員1 の estimate_room_no と同じ名前・1会話の軽い読み）
      try {
        const { data: er, error: erErr } = await supabase.from("estimate_records").select("property_name, room_no, initial_cost_yen, created_at").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(50);
        if (erErr) throw new Error(erErr.message);
        attachEstimates(sentProps, estimatesFromRecords((er ?? []) as Array<{ property_name: string | null; room_no: string | null; initial_cost_yen: number | null; created_at: string | null }>));
      } catch (e) { console.warn(JSON.stringify({ tag: "brain:ref-resolve-estimates-failed", conversationId, error: String(e).slice(0, 160) })); }
      const turn: typeof typedMessages = [];
      for (const mm of typedMessages) { if (mm.sender !== "customer") break; turn.push(mm); }
      const turnText = [...turn].reverse().map((mm) => mm.text ?? "").join("\n");
      const quoted = turn.find((mm) => mm.quoted_message_id)?.quoted_message_id ?? null;
      const quotedText = quoted ? typedMessages.find((mm) => mm.line_message_id === quoted)?.text ?? null : null;
      const brought: RefBrought[] = typedMessages.filter((mm) => mm.sender === "customer").slice(0, 30).flatMap((mm): RefBrought[] => {
        const out: RefBrought[] = [];
        for (const u of (mm.text ?? "").match(/https?:\/\/[^\s）)」』]+/g) ?? []) { const pid = portalIdOf(u); if (pid) out.push({ name: null, room: null, at: mm.created_at, url: u, portal_id: pid.id, from: "url" }); }
        if (mm.image_type || /^\[画像\]/.test(mm.text ?? "")) out.push({ name: null, room: null, at: mm.created_at, from: "image", image_name: (mm.text ?? "").match(/【([^】]{2,30})】/)?.[1] ?? null });
        return out;
      });
      const lastStaff = typedMessages.find((mm) => mm.sender !== "customer");
      const lastStaffSentBundle = !!lastStaff?.is_aix_generated && sentProps.some((sp) => !sp.shared_only && Math.abs(Date.parse(sp.sent_at) - Date.parse(lastStaff.created_at)) < 10 * 60_000);
      const rr = resolveRefs({
        text: turnText,
        sent: sentProps.filter((sp) => !sp.shared_only).map((sp) => ({ name: sp.property_name, room: sp.room_no || null, sent_at: sp.sent_at, bundle_no: sp.bundle_no ?? null, bundle_pos: sp.bundle_pos ?? null, channel: sp.channel ?? null, estimate_initial_cost: sp.estimate_initial_cost ?? null })),
        // 持ち込みの台帳: 今の連投の URL・画像＋ポータルの共有文（customer-property-names・名前と URL・費用0）。画像は今の連投の物だけ（古い画像を今の指す物にしない）
        brought: turn.length ? (await (async () => {
          const { customerSharedPropertyNames } = await import("@/app/lib/customer-property-names");
          const { broughtFromShares, broughtFromThreads, mergeBrought } = await import("@/app/lib/ref-brought");
          const threads = broughtFromThreads(await loadPtOnce().catch(() => null));
          const shares = broughtFromShares(customerSharedPropertyNames([...typedMessages].reverse().map((mm) => ({ sender: mm.sender, text: mm.text, created_at: mm.created_at })), { limit: 10 }));
          return mergeBrought(brought, shares, threads).filter((b) => b.from !== "image" || turn.some((mm) => mm.created_at === b.at));
        })()) : [],
        quotedText, lastStaffSentBundle,
      });
      refResolveRec = { ...rr, digest: refResolveDigest(rr), handoff: refHandoffReasons(rr) };
      console.log(JSON.stringify({ tag: "brain:ref-resolve", conversationId, mode: refMode, items: rr.items.length, refCount: rr.refCount, digest: refResolveRec.digest }));
    } catch (e) { console.warn(JSON.stringify({ tag: "brain:ref-resolve-failed", conversationId, error: String(e).slice(0, 160) })); }
  }
  let sentPropsText = buildSentPropsText(sentProps, sentPropsFullOn() ? { detailN: SENT_PROPS_DETAIL_N, olderLine: sentPropsFullMode() === "on" } : {});
  if (refMode === "on" && refResolveRec) { const line = refResolveLine(refResolveRec); if (line) sentPropsText += `\n${line}`; }
  // 2026-11-15 作業員H（竹内さん「お客さんが送ってきたのが物件や見積書と分かれば…」「相手が送ったのとこっちが送っているのの関連性も」）:
  //   今の連投のお客様の画像を、種類・物件（確かさ）・こちらが送った物件との関連（何回目の送信の何件目）・見積書の内訳（名前を伏せた数字だけ）・
  //   前後のお客様の一言の向きに結び付けて、決まりの材料（KB の id）と一緒に1ブロック足す（customer-image-link.ts・CUSTOMER_IMAGE_LINK=on の時だけ・既定 off）。
  //   物件が確かに引けない画像は ref_resolve の人に回す段（ref_needs_name）にもつなぐ
  let customerImageLinks: import("@/app/lib/customer-image-link").ImageLink[] | null = null;
  if (!isPostApplyStatus(convStatus)) {
    try {
      const { customerImageLinkOn, linkTurnImages, buildImageLinkBlock, reactedSentProperties } = await import("@/app/lib/customer-image-link");
      if (customerImageLinkOn()) {
        const turn: typeof typedMessages = [];
        for (const mm of typedMessages) { if (mm.sender !== "customer") break; turn.push(mm); }
        const bundled = sentProps.filter((sp) => !sp.shared_only).map((sp) => ({ ...sp }));
        attachBundles(bundled);
        const sentForLink = bundled.map((sp) => ({ name: sp.property_name, room: sp.room_no || null, sentAt: sp.sent_at, rent: sp.rent, bundleNo: sp.bundle_no ?? null, bundlePos: sp.bundle_pos ?? null, vacating: /退去予定/.test(`${sp.sheet_vacancy ?? ""}${sp.recruitment_status ?? ""}`) }));
        // ⑤ こちらが送った物件の側: お客様の今の一言に名前が出た送った物件（どれに反応したか）
        const reacted = reactedSentProperties(turn.filter((mm) => !/^\s*\[画像\]/.test(mm.text ?? "")).map((mm) => mm.text ?? "").join(" "), sentForLink);
        if (reacted.length) sentPropsText += `\n【お客様の今の一言が反応したこちらの送った物件】${reacted.slice(0, 3).map((s) => `${s.name}${s.room ? ` ${s.room}` : ""}${s.bundleNo ? `（${s.bundleNo}回目の送信の${s.bundlePos ?? "?"}件目）` : ""}`).join("・")}`;
        if (turn.some((mm) => /^\s*\[画像\]/.test(mm.text ?? ""))) {
          customerImageLinks = linkTurnImages([...turn].reverse().map((mm) => ({ text: mm.text, image_type: mm.image_type ?? null, created_at: mm.created_at })), sentForLink);
          const block = buildImageLinkBlock(customerImageLinks);
          if (block) sentPropsText += `\n\n${block}`;
          if (refResolveRec && customerImageLinks.some((l) => l.needsStaff && l.kind.startsWith("property")) && !refResolveRec.handoff.includes("ref_needs_name" as RefHandoffReason)) refResolveRec.handoff.push("ref_needs_name" as RefHandoffReason);
          console.log(JSON.stringify({ tag: "brain:customer-image-link", conversationId, images: customerImageLinks.length, kinds: customerImageLinks.map((l) => `${l.kind}/${l.relation}/${l.property?.certainty ?? "-"}`) }));
        }
      }
    } catch (e) { console.warn(JSON.stringify({ tag: "brain:customer-image-link-failed", conversationId, error: String(e).slice(0, 160) })); }
  }

  // 申込経験者: ベンチマーク物件の注入
  // applicant_rank が入っている物件 = 顧客が実際に申込んだ（番手がついた）物件。
  // この物件の条件を基準線として、新規提案の訴求方法（申込プッシュ vs 内覧誘導）を切り替えさせる。
  const benchmarkProps = sentProps.filter((p) => p.applicant_rank != null);
  if (benchmarkProps.length > 0) {
    const bm = benchmarkProps[0]; // 最初の申込物件をベンチマークとする
    sentPropsText += `\n\n【ベンチマーク物件（顧客が申込→落選した物件）】\n`;
    sentPropsText += `${bm.property_name ?? "（物件名不明）"} ${bm.room_no ?? ""}: `;
    sentPropsText += `${bm.applicant_rank}番手で申込→落選済み。\n`;
    sentPropsText += `この物件の条件が顧客の基準線。\n`;
    sentPropsText += `新規提案物件を比較し: 上回る場合は application_push（内覧スキップ可）/ 下回る場合は estimate_sheet+viewing_invite を選ぶこと。\n`;
    sentPropsText += `顧客は申込フォーマット記入・書類提出を経験済み。申込の心理障壁が大幅に低下している。`;
  }

  // ── 物件検索統括コンテキスト ─────────────────────────────────────────
  // sent_properties + property_customers から「物件検索の全体像」を動的に組み立てて注入する。
  // 脳が property_search / property_send の使い分け（検索すべきか・送付を控えるべきか）を
  // 判断できるようにするための統括ブロック。propertyCustomerId が無い会話ではスキップ。
  //
  // TODO(P2): Chrome拡張フィードバックループ
  //   脳の suggested_aix_meta に property_search_params を追加し、
  //   Chrome拡張が起動時にWebAppのbrain/list APIからこれを取得して
  //   検索フォームに自動入力できるようにする
  //   必要なフィールド: { area, floor_plan, rent_max, walk_minutes, ng_properties: sent_properties }
  //
  // TODO(P2): 物件評価API
  //   /api/evaluate-property POST を新設。候補物件のスペックをbodyで受け取り、
  //   お客さんの条件とsent_propertiesを照合してスコア（0-100）とNG理由を返す
  //   Chrome拡張のscore-overlay.jsがこれを呼んでリアルタイムスコア表示に使う
  //
  // TODO(P3): 物件在庫連携
  //   Chrome拡張がリアプロ/itandi/レインズの検索結果を /api/property-inventory POST で
  //   サーバーに送信し、brain-core.tsがその在庫データを見て「今日オススメできる物件」を
  //   特定してChrome拡張に返す。完全自律物件選定の実現
  let propertySearchText = "";
  if (pc) {
    // sentCount: お客様に送った件数（共有のみは別の数字 sharedOnlyCount で並べる・2026-09-24 反証:
    //   【すでに送付済みの物件（N件）】の N と同じ意味にそろえる。混ぜると同じプロンプトで件数が2つの意味になる）
    const sentCount = sentProps.filter((p) => !p.shared_only).length;
    const sharedOnlyCount = sentProps.length - sentCount;
    // daysSinceLastSend: last_property_sent_at 優先、無ければ sent_properties の最新 sent_at
    const lastSentIso = pc.last_property_sent_at ?? sentProps[0]?.sent_at ?? null;
    const daysSinceLastSend = lastSentIso
      ? Math.floor((Date.now() - new Date(lastSentIso).getTime()) / 86_400_000)
      : null;
    // property_send_count = 連続未返信送付数（顧客が反応するとUI側で0にリセットされる）
    const unansweredSendCount = pc.property_send_count ?? 0;
    // 物件検索推奨度（★の数）:
    //   ─   : 連続未返信送付2件以上 → お客さんが反応していない。property_send は控える
    //   ★★★: 7日以上送付なし or 送付0件 → 今すぐ property_search を提案
    //   ★★ : 3-6日 → property_send または property_search を検討
    //   ★  : 3日未満 → 様子見
    let searchPriority: string;
    if (unansweredSendCount >= 2) {
      searchPriority = "─（送付済みがあり返信待ち → property_sendは控える）";
    } else if (daysSinceLastSend === null || daysSinceLastSend >= 7) {
      searchPriority = "★★★（7日以上送付なし → 今すぐproperty_searchを提案）";
    } else if (daysSinceLastSend >= 3) {
      searchPriority = "★★（3-6日 → property_sendまたはproperty_searchを検討）";
    } else {
      searchPriority = "★（3日未満 → 様子見）";
    }
    propertySearchText = `
【物件検索統括】
送付済み件数: ${sentCount}件${sentCount >= 10 ? "以上" : ""}${sharedOnlyCount > 0 ? `（グループ共有のみ ${sharedOnlyCount}件）` : ""}
最終送付: ${daysSinceLastSend !== null ? `${daysSinceLastSend}日前` : "まだ送付なし"}
連続未返信送付: ${unansweredSendCount}件（2件以上 = お客さんが反応していない）
検索条件:
  エリア: ${pc.desired_area ?? "未設定"}${pc.area_mode && pc.area_mode !== "auto" ? `（モード: ${pc.area_mode}）` : ""}
  間取り: ${pc.floor_plan ?? "未設定"}
  家賃上限: ${pc.rent_max ? `${manYen(pc.rent_max as number)}万円` : "未設定"}${pc.rent_min ? `（下限: ${manYen(pc.rent_min as number)}万円）` : ""}
  広さ: ${pc.floor_area_min || pc.floor_area_max ? `${pc.floor_area_min ? `${pc.floor_area_min}㎡以上` : ""}${pc.floor_area_max ? `〜${pc.floor_area_max}㎡` : ""}` : "未設定"}
  駅徒歩: ${pc.walk_minutes ? `${pc.walk_minutes}分以内` : "未設定"}
  通勤先: ${commuteBrainField(pc)}
  入居時期: ${pc.move_in_time ?? "未設定"}
  ペット: ${petSearchValue(pc.pet as boolean | null | undefined)}
  初期費用上限: ${pc.initial_cost_limit ? `${manYen(pc.initial_cost_limit as number)}万円` : "未設定"}
  築年数: ${pc.building_age ? `${pc.building_age}年以内` : "未設定"}
  希望条件: ${pc.preferences ?? "未設定"}
  その他要望: ${pc.other_requests ?? "未設定"}${searchCondExtraLines(pc as { ng_points?: string | null; floor_min?: number | null })}
物件検索推奨度: ${searchPriority}`;
    // 2026-10-07 竹内（H0N0KA.「家賃が更に5,000円程低いお部屋が見つかれば決まるって考えにする」・ゆいと「次カウンターキッチンで条件にあった物件があれば決まる」）:
    //   気に入った部屋（直前の🌟）＋お客様の「あと一つ」から作った決め手の条件（closing-target・決定論）を物件検索統括の下に足す。
    //   材料だけ（言い回しの指示は書かない）。物件検索ブレインの判定（CLOSING_FIT）と同じ値。CLOSING_TARGET_MODE=off で止める
    try {
      const { loadClosingTargetState } = await import("@/app/lib/closing-target-server");
      const { buildClosingTargetBrainNote } = await import("@/app/lib/closing-target");
      propertySearchText += buildClosingTargetBrainNote(await loadClosingTargetState(supabase, { propertyCustomerId, conversationId }));
    } catch (e) {
      console.warn("[brain-core] 決め手の条件を読めない（無しで続ける）:", e instanceof Error ? e.message : String(e));
    }
  }

  // 2026-09-24: system 2ブロック（静的＋DB由来）は buildBrainSystemBlocks（純関数・module-level）で作る。
  //   温め（brain-sweep の sendBrainWarm）も同じ関数の出力を送るので、ここで文字列を組み直さない（組み直すと鍵がずれて温めが空振りになる）
  const sys = buildBrainSystemBlocks(systemInputs);
  const promptRules = systemInputs.promptRules;

  // RAG化 Phase1: アクション連動ルール（現局面候補のAIXアクションに紐づく ai_prompt_rules）。
  // 会話依存（前回フェーズでフィルタ済み）のため必ず userPrompt 側に注入する
  // （system側に入れると prompt caching が会話ごとにミスして Sonnet コストが跳ね上がる）
  type ActionRule = { rule_key: string; action_type: string | null; rule_text: string; priority: number | null; condition_key: string | null; condition_value: string | null };
  // 3巡目（10/07）: ブレインの材料を場面で絞る（app/lib/brain-scene.ts・既定 on・BRAIN_SCENE_MATERIALS=off で戻す／テストは opts.sceneMaterials）
  const brainSceneOn = brainSceneMaterialsEnabled(process.env, opts?.sceneMaterials ?? null);
  const brainSceneRes = brainSceneOn ? resolveReplyScene({ customerText: unrepliedCustomerTurn(typedMessages).text ?? "" }) : null;
  const brainScene: ReplyScene | null = brainSceneRes?.scene ?? null;
  // 2026-10-22 場面の読みが弱い番は AIX の一覧を全部のピッカーで（既定 on・AIX_CATALOG_UNCERTAIN_FULL=off で止まる）
  const brainSceneUncertain = !brainSceneRes || isSceneUncertain(brainSceneRes.scene, brainSceneRes.evidence);
  // 2026-10-22 D案 4つの脳の働きの4つ目「慣れた事は速く・難しい事はじっくり」（設計知見 b01d793d・brain-fast-slow.ts）:
  //   入口の決まった計算（お客様の文・場面の前例・気持ちの読み・申込以降・初めての返信）で番を easy／normal／hard に分ける。
  //   easy＝判断に効きにくい大きな材料を渡さない（下で・戻り道あり）／hard＝場面で外す材料も渡す＋2回目の確かめ（下で）。normal は今のまま。
  //   既定 off（BRAIN_FAST_SLOW=on で動く）。off の時は何も計算しない＝今と1文字も変わらない
  let fastSlow: import("@/app/lib/brain-fast-slow").TurnDifficulty | null = null;
  if (brainFastSlowEnabled()) {
    try {
      const turn = unrepliedCustomerTurn(typedMessages);
      const { readCustomerMind } = await import("@/app/lib/customer-reaction-predict");
      const { detectSensitiveCase } = await import("@/app/lib/sensitive-case");
      const { screeningSensitiveSignal } = await import("@/app/lib/screening-sensitive");
      const mind = readCustomerMind([...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at, isAix: m.is_aix_generated })));
      fastSlow = decideTurnDifficulty({
        customerText: turn.text, hasImage: turn.hasImage,
        scene: brainScene ?? resolveReplyScene({ customerText: turn.text ?? "" }).scene,
        postApply: isPostApplyStatus(convStatus),
        isFirstContact: !typedMessages.some((m) => m.sender !== "customer"),
        pendingPromises: null, // 台帳の約束は下（promiseTrack）で見る
        mindNow: mind?.now ?? null, mindWorry: mind?.worry ?? null,
        sensitive: !!detectSensitiveCase(turn.text), screeningSensitive: !!screeningSensitiveSignal(turn.text),
        conditionForm: isConditionFormMessage(turn.text ?? ""),
      });
    } catch (e) {
      console.warn("[brain-core] fast-slow decide failed (as normal):", conversationId, e instanceof Error ? e.message : String(e));
      fastSlow = null;
    }
  }
  /** じっくりの道: 場面で外す材料（成約パターン・成約の返信例・RAG の知識）も渡す */
  const fsKeepAll = fastSlow?.level === "hard";
  const actionRulesRaw = applyRulesOverlay((actionRulesResult.data ?? []) as ActionRule[], currentRulesOverlay(), currentRulesOverlay() ? 40 : undefined);
  const actionRulesFiltered = (brainSceneOn ? actionRulesRaw : actionRulesRaw.slice(0, 15))
    // condition_key 付きルールは conversation_state 一致のみ許可（brain は他の条件コンテキストを持たない）
    .filter((r) => !r.condition_key || (r.condition_key === "conversation_state" && r.condition_value === convStatus))
    // 恒久グローバル枠（promptRules）と本文重複するものは除外
    .filter((r) => !promptRules.some((p) => p.rule_text === r.rule_text))
    // 2026-10-14（入口の洗い出し #1）: AIX の文の書き方の規則（DIFF-POLICY・LEARN-AIX・構成／冒頭／語尾…）はブレインの判断の材料にならない＝AIX の生成の側だけ。
    //   判断に関わる行だけ渡す（戻す BRAIN_ACTION_RULES_JUDGE_ONLY=off）
    .filter((r) => !actionRulesJudgeOnlyEnabled() || !isAixWritingRule(r));
  const actionRules = brainSceneOn ? sceneActionRules(actionRulesFiltered, brainScene, true) : actionRulesFiltered;
  const actionRulesText = actionRules.length > 0
    ? `\n【アクション別ルール（現局面候補: ${actionCandidates.join("/")}）】\n${actionRules.map((r) => `- [${r.action_type}] ${r.rule_text}`).join("\n")}`
    : "";

  // 10巡目（10/08）: 返信か AIX かの判断の土台＝AIX のボタン×ピッカーの一覧（場面に関係する物だけ・feedback_scene_first）。戻す BRAIN_AIX_CATALOG=off
  const aixCatalogText = process.env.BRAIN_AIX_CATALOG === "off" ? "" : `
${catalogBlockWithPickerMap(brainScene, { sceneUncertain: brainSceneUncertain })}
`;

  const knowledgePrinciples = systemInputs.knowledgePrinciples;

  // Templates RAG: 会話コンテキストに最も近いテンプレを match_templates RAGで取得（バルクフェッチ廃止）
  // バルクフェッチ（won_count 全体上位5件）は文脈無関係。RAGにより「内覧中の会話→内覧系テンプレ」が自然に浮上する。
  const templatesText = ragTemplates.length > 0
    ? `\n【テンプレート候補（RAG検索・この会話のフェーズ・戦略に類似したもの・won_count降順）】\n${ragTemplates.slice(0, 5).map((t) => `- ${t.category}: ${t.label} (成約実績${t.won_count ?? 0}回, モーダル経由${t.use_count ?? 0}回)`).join("\n")}\n※won_count は closed_won 会話の自発送信とテンプレ本文の突き合わせで集計した成約実績。template_hint は上記フェーズ別推奨マップに従い、この会話に合ったテンプレを won_count が高い順に選ぶこと。`
    : "";

  // Boundary rules — when AIX is required vs auto-reply is allowed（文面は buildBrainSystemBlocks。reply_mode のフェイルクローズ判定に使う）
  const boundaryText = sys.boundaryText;

  // ── 成約パターン注入 ─────────────────────────────────────────────
  // 過去に closed_won（成約）に至った会話から学習したパターンと実返信例。
  // データが無ければ空文字（ブロックごとスキップ）。
  type ContractKnowledge = { title: string | null; content: string | null; importance: number | null };
  const contractKnowledge = (contractKnowledgeResult.data ?? []) as ContractKnowledge[];

  type ContractExample = {
    sent_reply: string | null;
    conversation_state: string | null;
    conversations: { status: string | null } | { status: string | null }[] | null;
  };
  // 成約/申込到達の別（[成約]=closed_won / [申込到達]=applying等）をラベル化
  const outcomeOf = (e: ContractExample): string => {
    const st = Array.isArray(e.conversations) ? e.conversations[0]?.status : e.conversations?.status;
    return st === "closed_won" ? "成約" : st === "__rag_example" ? "似た場面" : "申込到達"; // 2026-12-01: RAG のお手本（BRAIN_RAG_EXAMPLES）は成約／申込到達の別が無い＝「似た場面」（印 __rag_example の行だけ・off は今と同じ）
  };
  const rawContractExamples = ((contractExamplesResult.data ?? []) as ContractExample[])
    .filter((e) => isUsableExampleText(e.sent_reply) && isCustomerFacingExample(e.sent_reply));
  // 現在のステータスと同じ段階の返信例を優先し、最大3件・各100字に切り詰め
  const stateMatched = rawContractExamples.filter((e) => e.conversation_state === convStatus);
  const stateOthers = rawContractExamples.filter((e) => e.conversation_state !== convStatus);
  // 2026-12-01 作業員L（#888・BRAIN_RAG_EXAMPLES=on の時だけ）: 同じ段階の RAG のお手本（手打ちの返信だけ）が取れた時はそれを使う。取れない番・off は今と1字も同じ
  const ragExamples = ragExamplesRaw.filter((e) => isUsableExampleText(e.sent_reply) && isCustomerFacingExample(e.sent_reply)).slice(0, 3);
  const contractExamples = ragExamples.length
    ? ragExamples.map((e) => ({ sent_reply: e.sent_reply, conversation_state: e.conversation_state, conversations: { status: "__rag_example" } }) as unknown as ContractExample)
    : [...stateMatched, ...stateOthers].slice(0, 3);
  const ragExamplesMark = ragExamples.length; // 印は materialMarks を作った後に付ける（下）

  const contractKnowledgeLines = contractKnowledge
    .map((k) => `- ${(k.title ?? "").slice(0, 40)}: ${(k.content ?? "").replace(/\n/g, " ").slice(0, 600)}`)
    .join("\n");
  const contractExampleLines = contractExamples
    .map((e) => `- [${outcomeOf(e)}] (${e.conversation_state ?? "不明"}段階) 「${fixExampleWeekdays(normalizeBannedPhrasing(e.sent_reply ?? "").text).replace(/\n/g, " ").slice(0, 250)}」`)
    .join("\n");

  // 安定部分（成功法則のみ）→ キャッシュブロックに含める
  const contractPatternsText = contractKnowledge.length > 0
    ? `\n【成約・申込到達パターン（過去に契約/申込に至った会話から学習・参考）】${contractKnowledgeLines ? `\n■ 成功法則・転換点:\n${contractKnowledgeLines}` : ""}\n※現在の会話がこれらのパターンに近い場合、closing_strategy と next_steps は成約パターンの流れに沿って提案すること。`
    : "";
  // 会話フェーズ依存（convStatus でソート済み返信例）→ customerSpecificText に追加
  const contractExamplesPhaseText = contractExamples.length > 0 && keepBrainMaterial(brainScene, "contractExamples", brainSceneOn && !fsKeepAll)
    ? `\n【成約した会話の実際の返信例（現フェーズ:${convStatus}優先）】\n${contractExampleLines}`
    : "";

  // 優先度2(抜け穴対策): applying_pattern（成約タイミング実績）— aix 選択の明示的判断材料
  type ApplyingPattern = { title: string | null; content: string | null; importance: number | null };
  const applyingPatternKnowledge = (applyingPatternsResult.data ?? []) as ApplyingPattern[];
  const applyingPatternsText = applyingPatternKnowledge.length > 0
    ? `\n【申込到達パターン（applying_pattern・どの場面でどのAIXボタンが効いたかの実績）】\n${applyingPatternKnowledge.map((k) => {
        const title = (k.title ?? "").replace(/\n/g, " ").slice(0, 40);
        // action_flow と key_success_factors を優先抽出して1500字上限で届ける（従来200字では action_flow が欠落）
        let summary: string;
        try {
          const p = JSON.parse(k.content ?? "{}") as Record<string, unknown>;
          const structured = {
            customer_profile: p.customer_profile,
            situation: p.situation_at_key_moment,
            action_flow: p.action_flow,
            turning_point: p.turning_point,
            key_success_factors: p.key_success_factors,
          };
          summary = JSON.stringify(structured).replace(/\n/g, " ");
          if (summary.length > 1500) summary = summary.slice(0, 1500);
        } catch {
          summary = (k.content ?? "").replace(/\n/g, " ").slice(0, 1000);
        }
        return `- ${title}: ${summary}`;
      }).join("\n")}\n※aix キーの選択は、現在の会話が上記パターンのどの「場面」に該当するかを最優先の判断材料にすること。同じ場面なら実績のあるAIXボタンを選ぶ。ただし見積書の後は申込へ進めない（見積書の次の一手はお客様の反応で決める）。`
    : "";

  // RAG化 Phase2: 類似ナレッジの選抜。
  // 設計方針: 2レイヤー構造
  //   静的キャッシュ層: principle（importance>=9）・applying_pattern → 全会話共通・キャッシュで低コスト
  //   動的RAG層: 今の会話に類似した成約パターン（contractKnowledge）を含む全カテゴリ → 顧客別に最適化
  // ※ contractKnowledge は静的上位4件をキャッシュで届けつつ、RAGでも除外しない（顧客固有の関連パターンを追加注入）
  // ※この処理は knowledgePrinciples / applyingPatternKnowledge の定義後に置くこと（未定義参照防止）
  const ragAlreadyInjected = new Set<string>([
    ...knowledgePrinciples.map((k) => k.content),
    ...applyingPatternKnowledge.map((k) => k.content ?? ""),
  ]);
  const isAixStateMatch = (state: string | null): boolean =>
    !!state && actionCandidates.some((c) => state === c || state.startsWith(c + "_"));
  const ragKnowledge = (await (async () => { try { const m = await import("@/app/lib/rag-knowledge-screening"); return m.dropScreeningKnowledge(ragKnowledgeRaw, typedMessages.filter((x) => x.sender === "customer").map((x) => x.text), m.ragKnowledgeSkipScreeningOn()); } catch { return ragKnowledgeRaw; } })()) // 2026-12-12 作業員R3（q175・RAG_KNOWLEDGE_SKIP_SCREENING 既定 off）: お客様が審査の事情を書いていない会話は網に当たるナレッジの行を外す
    .filter((k) => k.similarity >= 0.55 && !!k.content && !ragAlreadyInjected.has(k.content as string))
    .sort((a, b) => {
      const aAix = isAixStateMatch(a.conversation_state) ? 1 : 0;
      const bAix = isAixStateMatch(b.conversation_state) ? 1 : 0;
      return (bAix - aAix) || (b.similarity - a.similarity);
    })
    .slice(0, 8);
  const ragKnowledgeText = ragKnowledge.length > 0 && keepBrainMaterial(brainScene, "ragKnowledge", brainSceneOn && !fsKeepAll)
    ? `\n【関連ナレッジ（この会話に類似する過去の学習・RAG検索）】\n${ragKnowledge.map((k) => `- [${k.category ?? "knowledge"}${k.conversation_state ? `/${k.conversation_state}` : ""}] ${(k.title ?? "").replace(/\n/g, " ").slice(0, 40)}: ${(k.content ?? "").replace(/\n/g, " ").slice(0, 1200)}`).join("\n")}\n※現在の会話状況に該当するものがあれば aix / closing_strategy / next_steps の判断に反映すること。`
    : "";
  // 2026-10-28 作業員1（E・外れの原因①「材料が届いていない」を後から確かめる）: 今回のプロンプトに実際に入ったナレッジの行 id（頭8文字）を見張りの行に控える。
  //   件数（brain:rag）だけでは「どの知見を見て判断したか」が分からず、外れの番で知見の誤り・抜けを追えなかった。記録だけ（判断は変えない）
  logWatchMaterial(JSON.stringify({ tag: "brain:kn-used", conversationId, ids: ragKnowledgeText ? ragKnowledge.map((k) => String(k.id ?? "").slice(0, 8)).filter(Boolean) : [] }));

  // winning_patterns: RAG検索結果から類似パターンを注入（バルクフェッチ廃止・会話コンテキスト最適化）
  const winningPatternsText = ragWinningPatterns.length > 0 && keepBrainMaterial(brainScene, "winning", brainSceneOn && !fsKeepAll)
    ? `\n【類似成約・失注パターン（RAG検索・この会話に類似した過去事例）】\n${ragWinningPatterns.map((w) => {
        const outcomeLabel = winningOutcomeTag(w.outcome_type, process.env, w.notes); // 2026-10-08 決定①③: 申込基準では「申込に届いた」（OUTCOME_APPLY_BASIS=off で旧【成約】）
        const parts = [`${outcomeLabel} ${w.pattern}`];
        if (w.closing_action) parts.push(`→ 有効アクション: ${w.closing_action}`);
        if (w.notes) parts.push(`転換点: ${w.notes}`);
        if (w.human_type_label) parts.push(`顧客タイプ: ${w.human_type_label}`);
        if (w.customer_intent && w.staff_reply_intent) parts.push(`意図ペア: ${w.customer_intent}→${w.staff_reply_intent}`);
        return `- ${parts.join(" / ")}`;
      }).join("\n")}\n※この顧客に類似した過去事例。closing_strategy・next_steps の判断に反映すること。`
    : "";

  // aix_action_attribution: アクション別成約勝率（文面は buildBrainSystemBlocks・system[1] に入る。ここは費用の見張りログ用）
  const actionWinRateText = sys.actionWinRateText;

  // この会話で使用済みのAIXアクション一覧（重複提案の抑止・次段階の推奨材料）
  const usedAixTypes = [...new Set(aixLogs.map((l) => l.aix_type).filter((t): t is string => Boolean(t)))];
  // 2026-09-23 竹内「AIXで何を押して送っているかも記憶にかけあわせたら更に質が上がる」:
  //   旧: 種類の名前だけ（「property_send / estimate_sheet」）＝**何回・いつ押したかが無い**。
  //   実測（scripts/audit-ledger-window.ts・直近60日・AIX 1,356件）: 同じ AIX を同じ会話で2回以上押しているのは
  //   物件オススメ110会話・物件送付74・見積書50・物件確認した43・内覧の案内17。
  //   回数と最後の時刻を足して、行動台帳（何を伝えたか）と突き合わせられるようにする。
  // 2026-09-23 竹内「送信の履歴 日にちで分かるようにしたと思うんやけど 時間でもしたらどうかな？」:
  //   実測（scripts/peek-aix-time-granularity.ts・直近60日・AIX 1,356件）で、日にちでは足りないと分かった。
  //   ・お客様が返すまで **中央値1.1時間・1時間以内が49.1%**・同じ日のうちが73.9%
  //   ・同じ日に同じ AIX を複数回押している組が16.1%（日にちだけだと区別できない）
  //   ・同じ日に続けて押す間隔は中央値0.1時間・1時間以内が69.1%
  //   ブレインのルールに「物件送付直後で顧客の反応がまだ無い場合は aix:null」があるのに、
  //   「直後」かどうかを判断する材料が無かった。行動台帳が M/D HH:MM なので同じ形に揃える。
  //   「どれだけ前か」の言い方は jst-date.jstAgo に集める（日時の計算はあのファイルの関数だけで行う決まり）
  // 2026-09-23 竹内「10回に一回のフル分析はどのAIXをつかったのか、どのような流れなのかも分析して…方向性を考えるようになっているのか」:
  //   直近3件の並び（時刻・何時間前）・成約実績の次打ちマップ（aix_transition_stats）・自己ループ警告・使用済みの回数と最後の時刻は
  //   app/lib/aix-flow-note.ts の1つの関数で組む（四者同名）。戦略の層の普段の整理（consolidateStrategy）も同じ関数を読む
  //   （旧: ここにしか無く、普段の整理は「ブレインが提案した AIX」しか知らなかった）。文面は移しただけで変えていない
  const aixFlow = buildAixFlowNote(aixLogs, aixTransitionMap);
  const recentAixSeqText = aixFlow.recentAixSeqText;
  const pcrLoopWarning = aixFlow.pcrLoopWarning;
  const aixHistoryText = aixFlow.text;
  // 2026-09-09 Fable5 行動台帳: last_aix_history（AIX 3件・時刻なし・宣言/実行の区別なし）を補強。手打ち送付・宣言も含む確定事実を brain に渡す
  const brainLedgerInput: LedgerInput = {
    recentAixRows: aixLogs.map((l) => ({ aix_type: l.aix_type, check_pattern: l.check_pattern ?? null, created_at: l.created_at, sent_at: l.sent_at ?? null, line_message_id: l.line_message_id, property_names: l.property_names ?? null, estimate_sent: l.estimate_sent ?? null, template_name: l.template_name ?? null, prop_statuses: l.prop_statuses ?? null, generated_text: (l as { generated_text?: string | null }).generated_text ?? null })),
    messages: [...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text ?? "", createdAt: m.created_at, isAix: !!m.is_aix_generated, lineMessageId: m.line_message_id })),
    // 2026-11-15 作業員H（TASK_RESULT_FROM_AIX の届き先の確かめ）: 読みは result を取っているのに、ここで落としていた＝行動台帳の「確認の結果を伝えた（confirmation_reported）」が
    //   ブレインの台帳には一度も立たなかった（customer-state の台帳は result を渡している）。TASK_RESULT_TO_LEDGER=on の時だけ渡す（既定 off・台帳が変わる＝試験で確かめてから）
    lineTasks: ((openTasksResult.data ?? []) as Array<{ task_type: string; status: string; created_at: string; resolved_at: string | null; result?: string | null }>).map((t) => ({ task_type: t.task_type, status: t.status, created_at: t.created_at, completed_at: t.resolved_at, ...(stagedOnGlobal("TASK_RESULT_TO_LEDGER", process.env) ? { result: t.result ?? null } : {}) })),
    lastCustomerAt: typedMessages.find((m) => m.sender === "customer")?.created_at ?? null,
    recordedFacts,
    // 2026-12-10 作業員F（竹内さん 12/10「電話した後は内容をいれる」・作業員L2 ab76f5048 の入力欄）: 電話の内容を確認の札（facts.checkTag）へ。読めない時は空（loadStaffCallNotes が握る）
    callNotes: await (await import("@/app/lib/customer-memo-server")).loadStaffCallNotes(conversationId),
  };
  const brainLedger = buildActionLedger(brainLedgerInput);
  // 2026-09-30 竹内: お客様が今回の連投で決まった内覧を取りやめた時は、カレンダーの決まった内覧の予定（と申込ツールのカレンダーの行）を消す。
  //   判定は内覧の流れ（viewing-flow）の値だけ・消す線は viewing-cancel-calendar.ts・応答は待たせない・二重に走っても同じ結果・VIEWING_CANCEL_AUTO=off で止まる
  //   ※ ここ（analyzeConversation）は監査・影の試し実行からも呼ばれるので DB には書かない。台帳の入力を控えるだけで、
  //     消すのは保存まで行う本番の流れ（analyzeAndSaveBrainMetaInner → runViewingCancelIfPending）
  if (brainLedger.facts.viewingFlow?.reason === "customer_cancelled_after_confirm" && typedMessages[0]?.sender === "customer") pendingViewingCancel.set(conversationId, brainLedgerInput);
  else pendingViewingCancel.delete(conversationId);
  // 2026-09-14: 要約1行だけでなく、何を・いつ・どの物件に送った／約束したか（台帳の行・中身つき）も毎回渡す（送った内容は鮮度が最も高い事実）
  // 2026-09-22 竹内（𝓡さん事例）「こっちが送った物件をお客さんが送ってくることもある」:
  //   お客様が送ってきたスクショがこちらの送った物件か（記録で照合）を確定事実として渡す。生成（generate-reply）と同じ関数・同じ結果。
  //   旧: ブレインは照合を知らず「2物件の募集状況確認」を必須にしていた（YUMA 再現 1/3回。実送信の送り返し9回で募集状況確認は0回）
  const ownProperty = await resolveOwnPropertyForTurn(conversationId, [...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at })));
  const ownPropertyReturnedAll = ownProperty?.all ?? false;
  const ownPropertyText = ownProperty && ownProperty.ours > 0
    ? `\n・お客様が今回送ってきた物件${ownProperty.items}件のうち${ownProperty.ours}件は、こちらが前に送った物件（記録で照合済み）。${ownPropertyReturnedAll ? "新しく見つけた物件ではないので、募集状況の確認（property_check_result）の理由にしない。お客様の言葉（気に入った・もっと見たい・内覧したい 等）で判断する。" : "残りはこちらの記録に無い物件。"}${ownPropertyReturnedAll && ownPropertyReturnedEstimateOn() ? OWN_PROPERTY_RETURNED_ESTIMATE_LINE : ""}`
    : "";
  const conductorNote = linkConductorBrainEnabled()
    ? await import("@/app/lib/link-conductor-server").then(({ conductorBrainNoteIfEnabled }) => conductorBrainNoteIfEnabled(supabase, conversationId, Date.now())).catch(() => "")
    : "";
  // 2026-10-28 竹内さん（和樹・あかり・てん）: こちらが送った物件＝送った時点で募集中を確認済み（SENT_CONFIRMED_NOTE=on の時だけ・app/lib/sent-confirmed.ts）
  const sentConfirmedNote = sentConfirmedNoteEnabled() ? buildSentConfirmedNote(brainLedger.entries, Date.now()) : "";
  const ledgerText = `\n【行動台帳（確定事実・我々が実際にしたこと／宣言しただけのこと）】${brainLedger.summary}${buildLedgerLinesForBrain(brainLedger)}${ownPropertyText}${buildViewingFlowForBrain(brainLedger)}${daySubjectNoteIfEnabled(brainLedgerInput.messages, brainLedger.facts.viewingFlow?.stage ?? null)}${conductorNote}${sentConfirmedNote}\n※「宣言（promised）」は未実行。物件送付0件の間は reply_direction に「再度／改めて／追加で」を書かない。`;

  // ─── 申込が近い合図（2026-09-20 竹内「ここなら申込になりそうなお客さんだと分析して、そこから申込の流れにいく形」）───
  // 実データ（申込到達21件 vs 30日以上動いていない未到達105件）で線を引いた決定論の合図。
  //   ※ **本文への指示ではなく AIX の判断材料**として渡す。
  //     本文で内覧の候補日時を書くのは final-check が弾く（内覧の打診は AIX【内覧日調整】の仕事）ので、
  //     「申込が近いのに内覧が抜けている」場面で流れを作れるのはブレインだけ（AIX の要否・種類はブレインが決める）。
  // 2026-11-23 作業員L: APPLY_READINESS_WIDE=on（既定 off）の時だけ、窓の外の7日の通も読んで測る（窓の外に出た御見積書・内覧の合図を落とさない）
  let applyReadinessWide: Array<{ sender: string; text: string | null; createdAt: string }> | null = null;
  if (applyReadinessWideOn() && conversationId) {
    try {
      const { data: wm } = await supabase.from("messages").select("sender, text, created_at").eq("conversation_id", conversationId).gte("created_at", new Date(Date.now() - APPLY_WINDOW_DAYS * 86_400_000).toISOString()).order("created_at").limit(400);
      applyReadinessWide = ((wm ?? []) as Array<{ sender: string; text: string | null; created_at: string }>).map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at }));
    } catch { applyReadinessWide = null; }
  }
  const applyReadiness = detectApplyReadiness(
    applyReadinessMessages(typedMessages.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at })), applyReadinessWide),
    Date.now(),
  );
  const applyReadinessText = buildApplyReadinessBrainNote(applyReadiness);
  // 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段2:
  //   今回の顧客発言（最後のスタッフ発言より後の未返信の連投全体）の場面を決定論で1回だけ出し、「証拠」としてプロンプトに渡す。
  //   あわせてスタッフが実際に押した AIX の実績（brain_aix_feedback・cron/brain-aix-eval が毎日集計）を事実として渡す。
  //   AIX を決めるのはブレイン（場面を規則として書かない・場面ヒットで finalAix を上書きしない）。
  // 2027-01-02 統括役（台帳 #2307・AIX_SET_ACK_TURN 既定 off・aix-set-ack.ts）: 「AIX をセットした後のお礼・了承だけの番」の見分けは aixSetNow の1つ（下の材料の行・2段・見積の書き換え・出口の守りが同じ物を見る。off の時はどれも今までと同じ値）
  const unrepliedTurn = unrepliedCustomerTurn(typedMessages), aixSetNow = (await import("@/app/lib/aix-set-ack")).aixSetNowOf(typedMessages, isPostApplyStatus(convStatus));
  // 2026-09-22 竹内（𝓡さん事例）「引き続き新着物件が優先。実際の LINE 見てもそうなってると思う」:
  //   お客様が言葉で「もう少し／ほかも…見てみたい」＝他のお部屋も見たい。実送信 6/6 が引き続きのご紹介・見積書 0/6（scripts/audit-see-more-intent.ts）
  const asksMoreListings = customerAsksMoreListings(unrepliedTurn.text);
  const asksMoreListingsAsksCost = /見積|初期費用|費用|いくら/.test(unrepliedTurn.text);
  // 2026-09-22 竹内「約束を大切に、どれだけ約束しているか…約束する場面なら約束するようにブレインを強化」:
  //   この会話の約束（直近14日・果たしたか・遅れているか）と、今回の場面で約束を入れる率を事実として渡す（promise-tracker）。
  //   成約した会話は約束が約2倍（16.2件対7.7件）で、果たした率も高い（88.9%対78.9%）。どう返すかはブレインが決める
  //   ブレインが読む会話は直近15通だけで、数日前の約束（遅れている約束ほど古い）が範囲の外になる → 直近14日を別に1回読む
  const promiseRows = await supabase.from("messages").select("sender, text, created_at, is_aix_generated")
    .eq("conversation_id", conversationId).gte("created_at", new Date(Date.now() - 14 * 86400_000).toISOString())
    .order("created_at", { ascending: true }).limit(400)
    .then((r) => (r.data ?? []) as Array<{ sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null }>, () => []);
  const promiseTrack = trackPromises((promiseRows.length ? promiseRows : [...typedMessages].reverse()).map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at, isAix: !!m.is_aix_generated })));
  // 慣れた事は速く: 台帳に未対応の約束がある番は慣れた番にしない（お礼だけに見えて前の約束の答えを待っている番・設計書 7-4 の危なさ）
  if (fastSlow?.level === "easy" && promiseTrack.open.length > 0) fastSlow = { ...fastSlow, level: "normal", reasons: [`未対応の約束${promiseTrack.open.length}`] };
  // 2026-11-21 作業員M（台帳 #405・BRAIN_FULFIL_TURN・既定 off＝空文字）: 了承だけの番に、直前のその場で果たせる約束（物件探し・見積書・資料の送付）があれば事実の1塊（fulfil-turn.ts）
  // 2026-11-23 作業員A（#648 の点検の印・統括役の頼み）: BRAIN_FULFIL_TURN で1塊を足した番だけ字数を material_marks.fulfil_turn に（記録だけ・off は空文字＝付かない）
  const fulfilTurnText = fulfilTurnBrainText({ customerText: unrepliedTurn.text, open: promiseTrack.open });
  const fulfilMarkLen = fulfilTurnText.length;
  const promiseBrainText = buildPromiseBrainNote(promiseTrack,customerSceneOf(unrepliedTurn.text, { isConditionForm: isConditionFormMessage, isShortAck: isShortAckReply })) + fulfilTurnText;
  if (promiseTrack.open.some((p) => p.status === "遅れ" || p.status === "遅れ気味")) console.log(JSON.stringify({ tag: "brain:promise-overdue", conversationId, open: promiseTrack.open.map((p) => ({ kind: p.kind, status: p.status, h: Math.round(p.elapsedH) })) }));
  // 2026-11-06 作業員1（弱い所 61・q174）: 物件を送った後の「良さそう・一旦見てみたい＋他にも候補があれば」を内覧の依頼と読まない手本（竹内さん 3/3 がピックアップの約束・内覧 0）。
  //   上の「もう少し見てみたい」の材料が拾わない言い方だけ（重ねない）。既定 on（11/06 q174-guard 悪化0）・止める BRAIN_OTHER_CANDIDATES_READ=off（app/lib/other-candidates-read.ts）
  const otherCandidatesRead = otherCandidatesReadOn() && !isPostApplyStatus(convStatus)
    ? readOtherCandidates({ customerText: unrepliedTurn.text, sentPropertyCount: brainLedger.facts.propertiesSentCount ?? 0, alreadySeeMore: asksMoreListings })
    : { hit: false, liking: false };
  if (otherCandidatesRead.hit) console.log(JSON.stringify({ tag: "brain:other-candidates-read", conversationId, liking: otherCandidatesRead.liking }));
  // 2026-11-06 作業員1（弱い所 359・q008）: 物件を送った後の「〇〇は住んでいたが不便だった」をエリアを外す条件の言い直しと読む手本（竹内さん 3/3 がピックアップの約束）。
  //   既定 on（11/06 試験で q008 2/4→4/4・悪化0）・止める BRAIN_AREA_EXCLUDE_READ=off（app/lib/area-exclude-read.ts）
  const areaExcludeHit = areaExcludeReadOn() && !isPostApplyStatus(convStatus)
    && readAreaExclude({ customerText: unrepliedTurn.text, sentPropertyCount: brainLedger.facts.propertiesSentCount ?? 0 });
  if (areaExcludeHit) console.log(JSON.stringify({ tag: "brain:area-exclude-read", conversationId }));
  // 2026-11-06 作業員1（型3・q354・q356・q357）: 謝り・断り・締めの後のお礼を動く番と読まない読み方と一手（竹内さん 謝り・断り 約8割が受け止めの返信）。
  //   既定 on（11/07 試験で q356 改善・守り悪化0）・止める BRAIN_SORRY_DECLINE_READ=off（app/lib/sorry-decline-read.ts）
  const sorryDeclineKind = sorryDeclineReadOn() && !isPostApplyStatus(convStatus)
    ? readSorryDecline({ customerText: unrepliedTurn.text, prevStaffText: typedMessages.find((m) => m.sender !== "customer")?.text ?? "" })
    : null;
  if (sorryDeclineKind) console.log(JSON.stringify({ tag: "brain:sorry-decline-read", conversationId, kind: sorryDeclineKind }));
  const seeMoreBrainText = (asksMoreListings
    ? "\n【お客様の言葉（確定）】お客様は他のお部屋も見たいと言っている（「もう少し見てみたい」等）。実送信 6/6 がこちらの引き続きの新着物件のご紹介・見積書 0/6。今回の返信の中心は引き続きのご紹介（見積書・募集状況の確認にしない）。"
    : "") + otherCandidatesBrainText(otherCandidatesRead, otherCandidatesRead.hit ? pickOtherCandidatesExamples(conversationId) : [])
    + areaExcludeBrainText(areaExcludeHit, areaExcludeHit ? pickAreaExcludeExamples(conversationId) : [])
    + sorryDeclineBrainText(sorryDeclineKind, sorryDeclineKind ? pickSorryDeclineExamples(conversationId) : []);
  const sceneEvidence = sceneEvidenceForTurn(unrepliedTurn, {
    sentPropertyCount: brainLedger.facts.propertiesSentCount,
    aixHistory: aixLogs.map((l) => ({ aix_type: l.aix_type, check_pattern: l.check_pattern ?? null })),
    recentMessages: [...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text })),
    moveOutScheduled: MOVE_OUT_PATTERN.test(moveOutEvidenceFromMsgs(typedMessages)),
    // 退去予定でも、スタッフが先押さえを勧めた・退去前は内覧できないと伝えた後でなければ内覧の場面（2026-09-15 隼斗事例・move-out-context）
    viewingReleased: !moveOutBlocksViewing(typedMessages, "newest_first"),
    ownPropertyReturnedAll,
  });
  // 2026-09-18 お送りした物件の退去予定・内覧可否をブレインの判断として持つ（AIX・テンプレートが property-send-state で読む）。
  //   スタッフが既に内覧を案内していれば「内覧できる」扱い（退去予定の語だけで塞がない・隼斗事例と同じ線）
  const brainPropertyState = resolveBrainPropertyState({
    messages: [...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text })),
    viewingReleased: moveOutViewingReleased(typedMessages, "newest_first"),
  });
  // 2026-10-07 竹内（R・チンシャン）「どのタイミングでお部屋抑える／内覧誘導しているか…足りていない部分はブレインにあるのか」:
  //   場面（直前にこちらがしたこと）×お客様の反応×部屋の状況（退去予定か）から 申込／内覧／入れない を決定論で読み、毎回変わる側（user 側）に材料として渡す。
  //   必須（前向き×今ご内覧頂ける部屋）の時だけ決定論の方向（2段の約束の返信など）に内覧の訴求を1文足す。APPEAL_TIMING=off で止まる
  const appealTiming = appealTimingEnabled() ? (() => {
    try {
      return resolveAppealFromConversation({
        msgs: [...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text ?? "", createdAt: m.created_at })),
        aixLogs: aixLogs.map((l) => ({ aixType: l.aix_type, at: l.sent_at ?? l.created_at })),
        viewingStage: brainLedger.facts.viewingFlow?.stage ?? null,
        notViewable: brainPropertyState?.notViewable ?? null,
      });
    } catch (e) {
      console.warn("[brain-core] appeal-timing skipped:", e instanceof Error ? e.message : e);
      return null;
    }
  })() : null;
  // 2026-10-15 竹内さん（7番 営業マンの思考）: 物件をお送りした後の保留の番は「待つ＝何も置かない」ではなく、竹内さんは扉の文に柔らかい次の一手を1文添える（今ご内覧頂けるお部屋の保留の 47%）。
  //   置くかどうかはブレインが決める材料（app/lib/hold-soft-next.ts・scripts/audit-hold-soft-next.ts）。場面・部屋の読みは訴求のタイミングと同じ値。戻す HOLD_SOFT_NEXT=off
  const holdSoftNextText = appealTiming && appealTiming.input.scene !== "post_apply"
    ? holdSoftNextMaterial({ customerText: unrepliedTurn.text ?? "", scene: appealTiming.input.scene, room: appealTiming.input.room, delayed: !!appealTiming.input.viewingDelayed, checkAllUnavailable: lastPropertyMoveAllUnavailable(aixLogs) })
    : "";
  // 2026-11-27 作業員L（#815・ACK_SOFT_NEXT・既定 off・段階で読む）: 物件への反応の番（好意・中身の質問）にも柔らかい次の一手を候補で渡す（決めるのはブレイン・印 ack_soft_next）
  const ackSoftNextText = appealTiming && !holdSoftNextText && appealTiming.input.scene !== "post_apply" && await (async () => { try { return await (await import("@/app/lib/rollout")).stageOnNow("ACK_SOFT_NEXT", conversationId); } catch { return false; } })()
    ? (await import("@/app/lib/hold-soft-next")).ackSoftNextMaterial({ customerText: unrepliedTurn.text ?? "", scene: appealTiming.input.scene, customer: appealTiming.input.customer, room: appealTiming.input.room, delayed: !!appealTiming.input.viewingDelayed, checkAllUnavailable: lastPropertyMoveAllUnavailable(aixLogs) })
    : "";
  const appealTimingText = (appealTiming ? buildAppealBrainText(appealTiming.input, appealTiming.verdict) : "") + holdSoftNextText + ackSoftNextText;
  let brainAixFeedback: FeedbackRow[] = [];
  try {
    const { data: fbRows } = await supabase
      .from("brain_aix_feedback")
      .select("key, kind, action, check_pattern, scene, decision_source, n, pressed, matched, alt_top, window_days");
    brainAixFeedback = ((fbRows ?? []) as FeedbackRow[]).map((r) => ({ ...r, alt_top: Array.isArray(r.alt_top) ? r.alt_top : [] }));
  } catch (e) {
    console.warn("[brain-core] brain_aix_feedback read failed (fail-open):", e instanceof Error ? e.message : e);
  }
  let sceneEvidenceText = buildSceneEvidencePromptText(sceneEvidence, brainAixFeedback);
  // 2026-10-13 判断の手本（見張りで道が外れた番の竹内さんの一手・同じ場面で最大3件・毎回変わる並び＝キャッシュの印の外・app/lib/brain-judge-examples.ts）。既定 off・入れる: BRAIN_JUDGE_EXAMPLES=on
  const judgeExamplesText = judgeExamplesEnabled() && !isPostApplyStatus(convStatus)
    ? judgeExamplesBrainText(pickJudgeExamples(JUDGE_EXAMPLES, { customerText: unrepliedTurn.text ?? "", conversationId, historyCustomerTexts: typedMessages.filter((m) => m.sender === "customer").map((m) => m.text ?? "") }))
    : "";
  // 2026-10-14 返信か AIX かの材料（今の発言の型の候補・竹内さんの実際の数・見分け方・竹内さんの実送信の手本 最大3件・app/lib/brain-route-type.ts）。
  //   答えは書かない（P0 9eb6aa9c）。毎回変わる並び＝キャッシュの印の外。既定 off（試験で下がる側）・入れる BRAIN_ROUTE_TYPE_MATERIAL=on
  let routeTypeText = "";
  let routeTypeNow: RouteType | null = null;
  if (routeTypeMaterialEnabled() && !isPostApplyStatus(convStatus)) {
    const prevStaffForRoute = typedMessages.find((m) => m.sender !== "customer")?.text ?? "";
    routeTypeNow = routeTypeOf({
      customerText: unrepliedTurn.text ?? "",
      prevStaffText: prevStaffForRoute,
      ackOnly: !unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? ""),
    });
    const picked = routeTypeNow && routeTypeExamplesEnabled()
      ? pickRouteExamples(ROUTE_EXAMPLES, { type: routeTypeNow, customerText: unrepliedTurn.text ?? "", prevStaffText: prevStaffForRoute, conversationId, historyCustomerTexts: typedMessages.filter((m) => m.sender === "customer").map((m) => m.text ?? "") })
      : [];
    routeTypeText = routeTypeBrainText(routeTypeNow, { stats: ROUTE_TYPE_STATS, examples: picked });
    if (routeTypeNow) console.log(JSON.stringify({ tag: "brain:route-type", conversationId, type: routeTypeNow, examples: picked.length }));
  }

  // H6(Fable5): 予約送信・未完了タスク・内覧予定を注入（重複提案防止・next_steps の接地）
  type ScheduledMsg = { text: string | null; scheduled_at: string };
  const scheduledMsgs = (scheduledMsgsResult.data ?? []) as ScheduledMsg[];
  const scheduledText = scheduledMsgs.length > 0
    ? `\n【予約送信済みメッセージ（送信待ち${scheduledMsgs.length}件）】\n${scheduledMsgs.map((s) => `- ${new Date(s.scheduled_at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" })}送信予定: ${(s.text ?? "（画像）").replace(/\n/g, " ").slice(0, 120)}`).join("\n")}\n※これらと重複する追客・送信提案はしないこと。`
    : "";

  // 監査FIX(2026-08-20): 直近タスク全体から pending（未完了）と result付き完了タスク（空室確認の回答事実）を分離
  type OpenTask = { task_type: string; status: string; created_at: string; result: string | null; result_note: string | null; resolved_at: string | null };
  const allTasks = (openTasksResult.data ?? []) as OpenTask[];
  const openTasks = allTasks.filter((t) => t.status === "pending").slice(0, 5);
  const taskLabel: Record<string, string> = { property_check: "物件確認（空室確認）", property_send: "物件送付" };
  // 2026-11-15 作業員H: 段の組み立ては task-result-from-aix.buildCheckResultsText に移した（文字は同じ・AIX から結果を付ける TASK_RESULT_FROM_AIX のテストで同じ関数を通す）
  // 2026-11-23 作業員G（台帳 #615）: 空室確認の結果が手元にあるか（on_hand／pending＝スタッフが確かめている／none）を1行足す。既定 off（CHECK_RESULT_STATE=on）・off の時は文が変わらない
  const checkResultStateLine = checkResultStateOn() ? checkResultStateText(checkResultState(allTasks)) : "";
  const checkResultsText = buildCheckResultsText(allTasks)
    + checkResultStateLine; // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）: 印 check_result_state＝足した字数
  // M1: AIX「物件確認した」でスタッフが入力した物件別の空き状況（aix_usage_logs.property_names / prop_statuses）。
  // line_tasks 由来の checkResultsText は「タスク単位の代表1値」しか持たないため、
  // 「3件確認して1件だけ空室」のような物件粒度の確定事実はここでしか供給できない。
  // 同じ物件が複数回確認されている場合は最新ログ（aixLogs は created_at 降順）の状態を採用する。
  const PROP_STATUS_LABEL: Record<string, string> = {
    available: "空室あり（申込可）",
    unavailable: "募集終了",
    vacating: "退去予定（空室予定）",
    // 2026-10-14（37af1885）: 聞かれた部屋が埋まり、同じ建物の募集中の別の部屋をこちらが案内した（この部屋が今の候補の中心になりうる）
    alternative: "別の部屋（聞かれた部屋の代わりに案内・募集中）",
  };
  const propStatusByName = new Map<string, string>();
  for (const l of aixLogs) {
    const names = l.property_names ?? [];
    const statuses = l.prop_statuses ?? [];
    if (!Array.isArray(names) || names.length === 0) continue;
    for (let i = 0; i < names.length; i++) {
      const name = (names[i] ?? "").trim();
      const status = (statuses[i] ?? "").trim();
      if (!name || !status) continue;
      if (!propStatusByName.has(name)) propStatusByName.set(name, status); // 降順なので初出＝最新
    }
  }
  const propAvailabilityText = propStatusByName.size > 0
    ? `\n【物件別空き状況（確定事実・再確認宣言は絶対禁止）】\n${[...propStatusByName.entries()]
        .slice(0, 10)
        .map(([name, status]) => `- ${name}: ${PROP_STATUS_LABEL[status] ?? status}`)
        .join("\n")}\n※上記で「募集終了」の物件について「募集状況を確認します」と言ってはならない`
    : "";

  // M2: 送付済み御見積書の費用情報（aix_usage_logs.estimate_sent / prop_cost_notes）。
  // 「見積書はもう送ってある」「その物件は割引が少なく初期費用が高い」という確定事実が無いと、
  // brain は estimate_sheet を再提案し、返信は「御見積書を作成しお送りします」と二重宣言してしまう。
  const estimateSentLog = aixLogs.find((l) => l.estimate_sent === true);
  const costNotes = aixLogs
    .flatMap((l) => (Array.isArray(l.prop_cost_notes) ? l.prop_cost_notes : []))
    .map((n) => (n ?? "").trim())
    .filter(Boolean);
  const uniqueCostNotes = [...new Set(costNotes)].slice(0, 5);
  const estimateInfoText = estimateSentLog
    ? `\n【御見積書 送付済み（確定事実）】\n- ${jstMD(estimateSentLog.sent_at ?? estimateSentLog.created_at)}に御見積書を同封して送付済み（AIX: ${estimateSentLog.aix_type ?? "?"}）${
        uniqueCostNotes.length > 0 ? `\n【送付済み御見積書の費用情報】\n${uniqueCostNotes.map((n) => `- ${n}`).join("\n")}` : ""
      }\n※「御見積書を作成してお送りします」等の再宣言は禁止（既に送付済み）。費用について聞かれたら上記の金額を根拠に答えること。`
    : "";

  // 2026-11-18 作業員L（BRAIN_ESTIMATE_RECORDS・既定 off）: 送った御見積書の記録（estimate_records）を材料に（見積書そのものの AIX は estimate_sent が立たず【御見積書 送付済み】が出ない）
  let estimateRecordsText = "";
  let estimateReactionMarkLen = 0; // 2026-11-28 作業員L（統括役の頼み・作業員A の気付き）: BRAIN_ESTIMATE_REACTION=on で見積の後の反応の型を足した番だけの印 estimate_reaction（字数）
  try {
    const erb = await import("@/app/lib/estimate-records-block");
    if (erb.estimateRecordsBlockOn()) {
      const { data: erRows } = await supabase.from("estimate_records").select(`${erb.estimateDiscountOn() ? "property_name, room_no, initial_cost_yen, discount_yen, created_at" : "property_name, room_no, initial_cost_yen, created_at"}${erb.estimateItemsOn() ? ", cost_items, items_source" : ""}`).eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(20);
      estimateRecordsText = erb.estimateRecordsBlock((erRows ?? []) as never);
      // 2026-11-26 作業員L（BRAIN_ESTIMATE_REACTION・既定 off）: 新しい見積の後のお客様の反応の1行（会話の通から・決まった語）
      if (erb.estimateReactionOn() && estimateRecordsText) { const rl = erb.estimateReactionLine(((erRows ?? []) as Array<{ created_at?: string | null }>)[0]?.created_at ?? null, typedMessages as never); if (rl) { estimateRecordsText += `\n${rl}`; estimateReactionMarkLen = rl.length; } }
    }
  } catch (e) { console.warn("[brain-core] estimate-records block skipped:", e instanceof Error ? e.message : String(e)); }
  const tasksText = (openTasks.length > 0
    ? `\n【この会話の未完了タスク】${openTasks.map((t) => taskLabel[t.task_type] ?? t.task_type).join(" / ")}\n※next_steps はこれらの未完了タスクを考慮すること。`
    : "") + checkResultsText + propAvailabilityText + estimateInfoText + estimateRecordsText;

  type Viewing = { viewing_date: string; viewing_time: string | null; status: string | null; property_name?: string | null; property_address?: string | null };
  // viewing_history（is_primaryを含む全件）を優先・存在しなければviewingsにフォールバック
  type ViewingHistoryRow = { scheduled_date: string; scheduled_time: string | null; status: string | null; property_name?: string | null; property_address?: string | null; actual_date?: string | null; viewing_report?: string | null; viewing_report_at?: string | null };
  const viewingHistoryRows = (viewingHistoryResult.data ?? []) as ViewingHistoryRow[];
  // 2026-09-15 竹内（yasuki 事例）: 内覧に行ったスタッフが分かったこと（内覧後の挨拶の画面で入力）。会話に書かれない事情の正
  const viewingReportText = viewingReportBlockForBrain(viewingHistoryRows
    .filter((h) => h.viewing_report && h.viewing_report_at)
    .map((h) => ({ viewedOn: h.actual_date ?? h.scheduled_date, propertyName: h.property_name ?? null, report: h.viewing_report as string, reportedAt: h.viewing_report_at as string })));
  const viewings: Viewing[] = viewingHistoryRows.length > 0
    ? viewingHistoryRows.map(h => ({ viewing_date: h.scheduled_date, viewing_time: h.scheduled_time, status: h.status, property_name: h.property_name ?? null, property_address: h.property_address ?? null }))
    : (viewingsResult.data ?? []) as Viewing[];
  // lapsed = 日付が過ぎたが実施したかは記録が無い（viewing-status-update が閉じる・2026-09-14）。完了（対面済み）とは扱わない
  const viewingStatusLabel: Record<string, string> = { scheduled: "予定", done: "完了", cancelled: "キャンセル", lapsed: "日付経過（実施は未確認）" };
  // 2026-09-26 段3: お客様の今の状況（customer-state）があれば、【内覧履歴・予定】と【内覧済み顧客・重要】の代わりにそれを渡す。
  //   旧の【内覧履歴・予定】は viewing_history の行のまま（lapsed の34/42件は内覧後のお礼を送っているのに「実施は未確認」・物件名なし67%）で、
  //   status=viewing の残り（審査管理の同期）とも突き合わせていなかった。新は内覧の一覧（お礼があれば実施済み）＋段階＋お部屋ごと＋探し続けているか＋ずれ。
  //   毎回変わる値なので customerSpecificText（キャッシュしない所）にだけ入る（system の前置きは変えない）
  const customerStateRes = await customerStatePromise;
  const customerState = customerStateRes.state;
  /** 2026-11-03 前回の提案の書き終えた後のメモ（BRAIN_LAST_TURN_REVIEW）。digest.rv に残す */
  let lastTurnReview: import("@/app/lib/brain-last-turn-review").LastTurnReview | null = null;
  // 2026-10-28 読めなかった材料（error のある読み・今の状況）。ログは off でも出す（数えるため）・ブレインへの1行は on の時だけ
  const materialMisses = [
    ...(customerStateRes.failed ? ["customer_state"] : []),
    ...collectMaterialMisses({ pc: pcResult, sent_props: sentPropsResult, aix_logs: aixLogsResult, open_tasks: openTasksResult, viewings: viewingsResult, viewing_history: viewingHistoryResult, scheduled_msgs: scheduledMsgsResult, checkpoints: checkpointsResult }),
  ];
  if (materialMisses.length) console.warn(JSON.stringify({ tag: "brain:material-miss", conversationId, misses: materialMisses, note: materialMissOn }));
  // 2026-09-26 反証レビュー（プロンプトキャッシュ）: 今の状況は毎回変わる（段階・出来事の日付・内覧の予定/日付経過は日付でも変わる）。
  //   旧の【内覧履歴・予定】の位置（2＝この会話で当分変わらない物の並び）に置くと、DeepSeek の先頭一致のキャッシュが
  //   その後ろ（未完了タスク・手本・会社の事実…）ごと外れる → 3（毎回変わる物）の並び・並行で探すの材料の直前に置く（customerStateBlockText）
  let customerStateBlockText = customerState ? buildCustomerStateBrainBlock(customerState) : "";
  // 2026-11-26 作業員L（台帳 #747 MATERIAL_PRIORITY・既定 off）: 材料の行を足した時に { キー・文・どこに足したか } を控える（並べ替えは下で・off の時は控えるだけで何も変えない）
  const materialBlocks: import("@/app/lib/material-priority").MaterialBlock[] = [];
  const customerStateText = customerStateBlockText;
  if (materialMissOn && materialMisses.length) customerStateBlockText += `${customerStateBlockText ? "\n\n" : ""}${materialMissNote(materialMisses)}`;
  // 2026-11-23 作業員A（#648 の点検の印）: 照らし合わせの残りをブレインに足した時の字数（下の material_marks.exchange・記録だけ・off の時は付かない）
  let exchangeMarkLen = 0;
  let contractScreeningMark = 0; // 2026-11-29 作業員A（#882 ②）: 審査の通りやすさの問いから保証会社の行を読んだ番（material_marks.contract_screening_guarantor）
  let contractAllSentMark = 0; // 2026-11-29 作業員A（#882 ⑤）: 送った物件の全体を指す問いで並べた物件の数（material_marks.contract_all_sent）
  let proratedRentMismatchMark = 0; // 2026-11-30 作業員A（#882 ③）: 見積の記録と資料の家賃が食い違って出さなかった番（material_marks.prorated_rent_mismatch）
  let proratedRentMarkLen = 0; // 2026-11-30 作業員A（#882 ③）: PRORATED_RENT_LINE で日割の1行を足した番の字数（material_marks.prorated_rent_line）
  let moveInGeneralMarkLen = 0; // 2026-11-29 作業員A（#876）: MOVE_IN_GENERAL_QUESTION_LINE で1行を足した番の字数（material_marks.move_in_general）
  let equipInstallMarkN = 0; // 2026-11-30 作業員A（#479）: 設備の答えで設置可の書き方だけの項目を言い分けた数（material_marks.equip_install_only）
  let equipLooseMarkN = 0; // 2026-11-30 作業員A（#479）: 設備の答えで資料の言い換えから有るに上げた項目の数（material_marks.equip_text_loose）
  let equipWishMarkLen = 0; // 2026-11-23 作業員A（#648）: EQUIPMENT_WISH_LOOKUP で希望の1行を足した番の字数（material_marks.equip_wish・記録だけ）
  // 2026-11-12 作業員4: やり取りの照らし合わせの残り（事実の一覧・道の言葉なし）をブレインにも。道に触る所なので入口とは別スイッチ（既定 off CONDUCTOR_EXCHANGE_LEDGER_BRAIN=on）。毎回変わる並び（3）
  try {
    const el = await import("@/app/lib/exchange-ledger");
    if (el.exchangeLedgerBrainOn()) {
      const turnAtEL = typedMessages[0]?.created_at ?? null;
      const ledEL = el.buildExchangeLedger({ msgs: typedMessages, aix: aixLogs.filter((a): a is AixLog & { aix_type: string } => !!a.aix_type), nowMs: turnAtEL ? Date.parse(turnAtEL) + 1 : Date.now() });
      // 2026-11-27 作業員A（#814）: 【まだ答えていない事】（UNANSWERED_ASKS_LINE=on）が問いと約束を持つ時は、ここから同じ物を外す（同じ物を2回渡さない）
      if ((await import("@/app/lib/unanswered-asks")).unansweredLineOn()) ledEL.open = ledEL.open.filter((x) => x.kind !== "their_question_unanswered" && x.kind !== "our_promise_unkept");
      const lineEL = el.exchangeLedgerLine(ledEL);
      if (lineEL) { exchangeMarkLen = lineEL.length; customerStateBlockText += `${customerStateBlockText ? "\n\n" : ""}【${lineEL}】`; console.log(JSON.stringify({ tag: "brain:exchange-ledger", conversationId, where: "brain", len: lineEL.length })); }
    }
  } catch (e) { console.warn("[brain-core] exchange-ledger skipped:", e instanceof Error ? e.message : String(e)); }
  // 2026-11-12 作業員22: 統括の指示書（CONDUCTOR_BRIEF=shadow・既定 off）の入力。照らし合わせの残りと果たし済みの約束を集める（プロンプトには入れない・記録だけ）
  const briefOnNow = conductorBriefMode() !== "off";
  const briefInputs: import("@/app/lib/conductor-brief").BriefInputs = {};
  let aixCardMarkLen = 0; // 札を材料に入れた番の字数（下の material_marks.aix_state_card）
  // 2026-11-25 作業員A（台帳 #688・竹内さん「AIX の判断の部分は土台が必要なら追加して細分化して強化」）: AIX ごとの状態の札（決まった計算・app/lib/aix-state-card.ts）。
  //   AIX_STATE_CARD: 既定 shadow＝指示書の extra.aix_state_card に記録だけ（ブレインの入力は1字も変えない）／on＝札の1行をブレインの材料（お客様の状態の塊の後ろ）にも入れる／off＝作らない。申込以降は作らない
  try {
    const asc = await import("@/app/lib/aix-state-card");
    const ascMode = asc.aixStateCardMode();
    if (ascMode !== "off" && !isPostApplyStatus(convStatus)) {
      const { data: pk } = await supabase.from("property_pickups").select("created_at, status").eq("conversation_id", conversationId).eq("status", "pending").order("created_at", { ascending: false }).limit(60);
      const { data: dp } = asc.aixStateCardDocOn() ? await supabase.from("property_pickups").select("property_name, room_no, created_at, terms, pdf_text, image_lines").eq("conversation_id", conversationId).eq("status", "sent").gte("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(20) : { data: null };
      const card = asc.buildAixStateCard({ docPickups: dp ? (dp as never) : null, pickups: (pk ?? []) as Array<{ created_at: string; status: string | null }>, messages: brainLedgerInput.messages as never, aixRows: brainLedgerInput.recentAixRows as never, viewingHistory: viewingHistoryRows as never, lineTasks: brainLedgerInput.lineTasks as never }, Date.now());
      if (briefOnNow) briefInputs.aixStateCard = card;
      if (ascMode === "on") { const ln = asc.aixStateCardLine(card); customerStateBlockText += `${customerStateBlockText ? "\n\n" : ""}【AIX を選ぶ時の今の状態（送った物の記録・予定から決まった計算）】${ln}`; aixCardMarkLen = ln.length; materialBlocks.push({ key: "aix_state_card", text: `【AIX を選ぶ時の今の状態（送った物の記録・予定から決まった計算）】${ln}`, from: "cs" }); /* 2026-11-26 作業員A: MATERIAL_PRIORITY の控えの行に（統括役の頼み） */ }
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "aix-state-card-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-25 作業員A（台帳 #688・竹内さんの4つの決め 11/25 朝）: お客様が送ってきた物件の確認の約束の流れ（app/lib/check-promise-flow.ts）。
  //   BRAIN_CHECK_PROMISE_FLOW=on の時だけ、場面が当たった番にブレインの材料の1行（既定 off＝1文字も変わらない）。申込以降は入れない
  let checkFlowMarkLen = 0;
  // 2026-11-27 作業員L（葉×出す側の穴の4位・竹内さん 11/27「現状の把握…細分化」・MOVE_IN_LINE=on の時だけ・既定 off）: 入居の時期と期限の1行（登録の条件＋お客様の会話の言い直し）。
  //   読みは app/lib/move-in-line.moveInFor（作業員A の時間の地図も同じ読みを使う）。印 move_in_line（material_marks・SWITCH_TARGET_MARK）。申込以降は出さない
  let moveInMarkLen = 0;
  try {
    const mil = await import("@/app/lib/move-in-line");
    if (mil.moveInLineOn() && !isPostApplyStatus(convStatus)) {
      const nowIsoMi = new Date().toISOString();
      const ln = mil.moveInLine(mil.moveInFor({ registered: pc?.move_in_time ?? null, customerMsgs: typedMessages.filter((m) => m.sender === "customer").map((m) => ({ text: m.text ?? null, created_at: m.created_at })), nowIso: nowIsoMi }), nowIsoMi);
      if (ln) { customerStateBlockText += `${customerStateBlockText ? "\n\n" : ""}${ln}`; moveInMarkLen = ln.length; materialBlocks.push({ key: "move_in_line", text: ln, from: "cs" }); }
    }
  } catch (e) { console.warn("[brain-core] move-in line skipped:", e instanceof Error ? e.message : String(e)); }
  // 2026-12-08 作業員D（竹内さんの依頼 12/08・物件検索の条件整理・AREA_PLAN_LINE は段で読む・既定 off）: エリアの1行（元の言い方→探す駅・読めなかった駅・所在地か駅か決め待ち）。
  //   読みは app/lib/area-plan-line（desired_area と other_requests の印の行だけ・事実だけ）。印 area_plan_line（material_marks・SWITCH_TARGET_MARK）。申込以降は出さない
  //   ※ この関数は大きすぎて分岐を足すと型の検査が止まる（12/08 tsc）→ 分岐は areaPlanForBrain の中・ここは1文だけ
  const areaPlanRes = areaPlanForBrain(pc, isPostApplyStatus(convStatus), customerStateBlockText, materialBlocks);
  customerStateBlockText = areaPlanRes.text;
  // 2026-12-08 作業員C（竹内さんの決定 12/08「条件の欄は全部 AIX ツールの採点・判断に届かせる」・統括役①）: 入居時期の欄が過ぎた時期のままの事実と聞き直しの候補（MOVE_IN_PAST_LINE・段・既定 off）。
  //   入居時期を書いた時は条件の履歴の最新（無ければ作った日）から読む（updated_at は他の欄の直しでも動くので使わない）。印 move_in_past_line。申込以降は出さない
  //   外の関数は型の流れの解析の上限（TS2563）の手前なので、if・try は内側の関数に入れる（外は1文だけ・15a005ef6 と同じ形）
  const moveInPastMarkLen = await (async (): Promise<number> => {
    try {
      const mil = await import("@/app/lib/move-in-line");
      if (!mil.moveInPastLineOn() || isPostApplyStatus(convStatus) || !pc?.move_in_time) return 0;
      let setAtIso: string | null = (pc as unknown as { created_at?: string | null }).created_at ?? null;
      if (propertyCustomerId) { try { const { data } = await supabase.from("property_condition_history").select("created_at").eq("property_customer_id", propertyCustomerId).eq("changed_field", "move_in_time").order("created_at", { ascending: false }).limit(1).maybeSingle(); if ((data as { created_at?: string } | null)?.created_at) setAtIso = (data as { created_at: string }).created_at; } catch { /* 作った日で読む */ } }
      const ln = mil.moveInPastLine({ registered: pc.move_in_time, setAtIso, customerMsgs: typedMessages.filter((m) => m.sender === "customer").map((m) => ({ text: m.text ?? null, created_at: m.created_at })), nowIso: (await import("@/app/lib/business-clock")).monthClockNowIso() }); // 月の言い方は試験のずらす前の時刻で読む（本番は今・4595 行と同じ）
      if (!ln) return 0;
      customerStateBlockText += `${customerStateBlockText ? "\n\n" : ""}${ln}`; materialBlocks.push({ key: "move_in_past_line", text: ln, from: "cs" });
      return ln.length;
    } catch (e) { console.warn("[brain-core] move-in past line skipped:", e instanceof Error ? e.message : String(e)); return 0; }
  })();
  // 2026-12-08 作業員C（台帳 #790・竹内さんの決定 12/08「条件の欄は全部 AIX ツールの採点・判断に届かせる」・UNSCORED_WISH_LINE 既定 off）:
  //   設備の鍵に当たらない部屋・建物の希望（点に入らない・資料で照らせない）を事実の1行で（app/lib/unscored-wish-line.ts）。読みは無し（登録の行だけ）。印 unscored_wish_line・申込以降は出さない
  const unscoredWishMarkLen = await (async (): Promise<number> => {
    try {
      const uw = await import("@/app/lib/unscored-wish-line");
      if (!uw.unscoredWishLineOn() || isPostApplyStatus(convStatus) || !pc) return 0;
      const le = await import("@/app/lib/listing-equipment");
      const ln = uw.unscoredWishLine(le.parseEquipmentWants(pc as never).uncovered);
      if (!ln) return 0;
      customerStateBlockText += `${customerStateBlockText ? "\n\n" : ""}${ln}`; materialBlocks.push({ key: "unscored_wish_line", text: ln, from: "cs" });
      return ln.length;
    } catch (e) { console.warn("[brain-core] unscored wish line skipped:", e instanceof Error ? e.message : String(e)); return 0; }
  })();
  // 2026-11-27 作業員L（台帳 #806 お客様のカルテ・CUSTOMER_KARTE=on の時だけ・既定 off）: 登録の条件・会話・送った物件×反応から、一人ごとの1枚（優先・譲れない線・決める人・返事の速さ・言葉づかい・費用・前に断った物件と訳）。
  //   審査の事情の欄は落とす・個人情報は伏せる（app/lib/customer-karte.ts）・申込以降は出さない。印 customer_karte
  let karteMarkLen = 0;
  try {
    const ck = await import("@/app/lib/customer-karte");
    if (ck.customerKarteOn() && !isPostApplyStatus(convStatus)) {
      const kb = ck.karteBlock(ck.karteOf({ pc: pc as never, msgs: typedMessages.map((m) => ({ sender: m.sender, text: m.text ?? null, created_at: m.created_at })), sent: sentProps.filter((p) => !p.shared_only).map((p) => ({ property_name: p.property_name, room_no: p.room_no, sent_at: p.sent_at, rent: p.rent })), nowIso: new Date().toISOString(), names: [opts?.customerName ?? null] }));
      if (kb) { customerStateBlockText += `${customerStateBlockText ? "\n\n" : ""}${kb}`; karteMarkLen = kb.length; materialBlocks.push({ key: "customer_karte", text: kb, from: "cs" }); }
    }
  } catch (e) { console.warn("[brain-core] customer karte skipped:", e instanceof Error ? e.message : String(e)); }
  const flowMarks: { cpf?: string; ppf?: string; bpn?: string; abd?: string; dct?: string; msm?: string; il?: string } = {}; // 2026-11-26 作業員A（#747 の使った目印・材料に入った番だけ）
  try {
    const cpf = await import("@/app/lib/check-promise-flow");
    if (cpf.brainCheckPromiseFlowOn() && !isPostApplyStatus(convStatus)) {
      const flow = cpf.checkPromiseFlowOf(brainLedgerInput.messages as never, (brainLedgerInput.recentAixRows ?? []) as never, Date.now());
      const ln = cpf.checkPromiseFlowLine(flow);
      if (ln) { flowMarks.cpf = ({ ack_wait: "a", question_after_promise: "q", brought_no_promise: "b", ack_plus: "p" } as Record<string, string>)[String(flow.scene)] ?? undefined; customerStateBlockText += `${customerStateBlockText ? "\n\n" : ""}${ln}`; checkFlowMarkLen = ln.length; materialBlocks.push({ key: "check_promise_flow", text: ln, from: "cs" }); }
      console.log(JSON.stringify({ tag: "brain:check-promise-flow", conversationId, scene: flow.scene, brought24h: flow.brought24h, promised: flow.checkPromised, resultSent: flow.resultSent }));
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "check-promise-flow-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-26 作業員A（竹内さんの決め 11/26・BRAIN_PICKUP_PROMISE_FLOW=on の時だけ・既定 off）: 探す約束の後のお礼だけの番に、送れる候補の有無と竹内さんの決めの1行
  let pickupFlowMarkLen = 0;
  let aimsAfterAixTooNow = false; // 2026-11-30 作業員A（#687・AIMS_AFTER_AIX_TOO・段階で読む）
  let aixUsageContextSkewMark = 0; // 2026-11-30 作業員A（#688）: 表の版ずれで1行を出さなかった番（material_marks.aix_usage_context_skew）
  let aixUsageContextMarkLen = 0; // 2026-11-30 作業員A（#688・AIX_USAGE_CONTEXT_LINE=on の番だけ）
  let aixBoundaryMarkLen = 0; // 2026-11-26 作業員A（#688・AIX_BOUNDARY_LINE=on の番だけ）
  try {
    const ppf = await import("@/app/lib/pickup-promise-flow");
    if (ppf.brainPickupPromiseFlowOn() && !isPostApplyStatus(convStatus)) {
      const { count: pendN } = await supabase.from("property_pickups").select("id", { count: "exact", head: true }).eq("conversation_id", conversationId).eq("status", "pending");
      const pf = ppf.pickupPromiseFlowOf(brainLedgerInput.messages as never, (brainLedgerInput.recentAixRows ?? []) as never, typeof pendN === "number" ? pendN : null, Date.now());
      const ln = ppf.pickupPromiseFlowLine(pf);
      if (ln) { flowMarks.ppf = pf.scene === "ack_ready" ? "r" : "n"; customerStateBlockText += `${customerStateBlockText ? "\n\n" : ""}${ln}`; pickupFlowMarkLen = ln.length; materialBlocks.push({ key: "pickup_promise_flow", text: ln, from: "cs" }); }
      console.log(JSON.stringify({ tag: "brain:pickup-promise-flow", conversationId, scene: pf.scene, pending: pf.pending, promised: pf.promised, fulfilled: pf.fulfilled }));
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "pickup-promise-flow-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-26 作業員A（#688・竹内さん「ここ大切に」・AIX_BOUNDARY_LINE=on の時だけ・既定 off）: AIX と返信の境目の表（aix-boundary）から今の番に当たる行を材料に1行（控えの行 aix_boundary）
  try {
    const ab = await import("@/app/lib/aix-boundary");
    if (ab.aixBoundaryLineOn() && !isPostApplyStatus(convStatus)) {
      const cpf2 = await import("@/app/lib/check-promise-flow");
      const ppf2 = await import("@/app/lib/pickup-promise-flow");
      const msgsAB = brainLedgerInput.messages as never, aixAB = (brainLedgerInput.recentAixRows ?? []) as never;
      const checkScene = cpf2.checkPromiseFlowOf(msgsAB, aixAB, Date.now()).scene;
      const pfPre = ppf2.pickupPromiseFlowOf(msgsAB, aixAB, 0, Date.now());
      let pickupScene: string | null = null;
      if (pfPre.promised && !pfPre.fulfilled) { const { count: pendAB } = await supabase.from("property_pickups").select("id", { count: "exact", head: true }).eq("conversation_id", conversationId).eq("status", "pending"); pickupScene = ppf2.pickupPromiseFlowOf(msgsAB, aixAB, typeof pendAB === "number" ? pendAB : null, Date.now()).scene; }
      const customerAsked = /[?？]|ですか|ますか|でしょうか|教えて/.test(String(unrepliedTurn.text ?? ""));
      // 2026-11-27 作業員A（q473・q475 で場面が出なかった訳を試験で見る・AIX_BOUNDARY_LINE=on の時だけの記録）: 約束・果たし・候補の数・場面を1行のログに
      console.log(JSON.stringify({ tag: "brain:aix-boundary-scene", conversationId, checkScene, pickupPromised: pfPre.promised, pickupFulfilled: pfPre.fulfilled, pickupScene, msgs: (brainLedgerInput.messages ?? []).length }));
      // 2026-12-02 作業員A（AIX_BOUNDARY_PREVAIX・既定 off）: 直前の AIX と見積・確認の番か
      const prevAixOnAB = ab.aixBoundaryPrevAixOn();
      const bsAB = ab.boundariesFor({ checkScene, pickupScene, customerAsked, ...(prevAixOnAB ? { prevAixOn: true, prevAix: ab.prevAixOf((brainLedgerInput.recentAixRows ?? []) as Array<{ aix_type?: string | null; created_at?: string | null }>, Date.now()), estimateTurn: ab.ESTIMATE_TURN_RE.test(String(unrepliedTurn.text ?? "")) || brainLedger.facts.estimatePromisedUnfulfilled } : {}) });
      const ln = ab.aixBoundaryLine(bsAB);
      if (ln) { flowMarks.abd = bsAB[0].aix === "返信" ? "reply" : bsAB[0].aix; /* #783 使った目印 */ customerStateBlockText += `${customerStateBlockText ? "\n\n" : ""}${ln}`; aixBoundaryMarkLen = ln.length; materialBlocks.push({ key: "aix_boundary", text: ln, from: "cs" }); }
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "aix-boundary-failed", error: e instanceof Error ? e.message : String(e) })); }
  // 2026-11-30 作業員A（#688・AIX_USAGE_CONTEXT_LINE 段階で読む・既定 off）: 今の番と同じ状況（お客様の通×こちらの前の通×直前の AIX）で竹内さんがどう動いたかの1行（記録・決まりではない）。印 aix_usage_context
  if (!isPostApplyStatus(convStatus)) {
    try {
      const uc = await import("@/app/lib/aix-usage-context-server");
      if (uc.aixUsageContextLineOn()) {
        const ucr = uc.aixUsageContextFor(typedMessages, aixLogs);
        if (ucr.versionSkew) aixUsageContextSkewMark = 1; // 表の分け方の版がコードと違う＝出さない（22時以降に作り直す）
        const ln = ucr.line;
        if (ln) { customerStateBlockText += `${customerStateBlockText ? "\n\n" : ""}${ln}`; aixUsageContextMarkLen = ln.length; }
      }
    } catch (e) { console.warn(JSON.stringify({ tag: "aix-usage-context-failed", error: e instanceof Error ? e.message : String(e) })); }
  }
  if (briefOnNow) {
    try {
      const el = await import("@/app/lib/exchange-ledger");
      const turnAtBF = typedMessages[0]?.created_at ?? null;
      const led = el.buildExchangeLedger({ msgs: typedMessages, aix: aixLogs.filter((a): a is AixLog & { aix_type: string } => !!a.aix_type), nowMs: turnAtBF ? Date.parse(turnAtBF) + 1 : Date.now() });
      const unkeptAt = new Set(led.open.filter((o) => o.kind === "our_promise_unkept").map((o) => o.at));
      briefInputs.ledger = { open: led.open, keptPromises: [...new Set(led.ours.filter((p) => p.kind === "promise" && !unkeptAt.has(p.at)).map((p) => p.key))] };
    } catch (e) { console.warn("[brain-core] brief ledger skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-09-27 竹内「審査中は審査中としておく」③: お送りしたピックアップのうち資料の現況が「審査中」のお部屋（該当が無ければ何も足さない）。
  //   毎回変わる並び（3）の中・今の状況の後ろに置く（system の前置き＝1時間キャッシュは変えない）
  try {
    const { data: pickRows } = await supabase
      .from("property_pickups")
      .select("property_name, room_no, terms") // pdf_text は重いので読まない（terms.evidence.moveIn は 9/25 以降の行に全部ある）
      .eq("conversation_id", conversationId)
      .eq("status", "sent")
      .gte("created_at", new Date(Date.now() - 60 * 86_400_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(60);
    customerStateBlockText += buildScreeningRoomsBrainText((pickRows ?? []) as Array<{ property_name: string | null; room_no: string | null; terms?: { evidence?: { moveIn?: string | null } | null } | null; pdf_text?: string | null }>);
  } catch (e) {
    console.warn("[brain-core] screening rooms block failed:", conversationId, e instanceof Error ? e.message : e);
  }
  // 2026-09-29 竹内（林田さん「ガスコンロはついてないのですか？」）: 送った物件の設備の質問の時だけ、対象の物件（決定論）と
  //   資料の設備欄から読んだ事実を渡す（本文で答えるか・確かめて AIX【物件確認した】で答えるかの材料）。毎回変わる並び（3）の中。
  //   質問でなければ DB も引かない。枠 12秒を過ぎたら今まで通り（equipment-answer-server）
  const equipmentAnswer = await loadEquipmentAnswerWithin(12_000, { conversationId, customerText: unrepliedTurn.text });
  if (equipmentAnswer?.note) {
    customerStateBlockText += `\n\n${equipmentAnswer.note}`;
    // 2026-11-18 作業員H（EQUIPMENT_WISH_LOOKUP・既定 off・q439）: 希望の言い方で読んだ番は、何のための事実かを1行（決めるのはブレイン）
    // 2026-11-21 竹内さんの決定で1行を「探す約束の返信→次は AIX（2段:pickup）・資料の答えは事実だけ」に直した（equipment-question.equipmentWishBrainLine）。以下は前の経緯: 前の1行は「資料で分からない時は探す約束」へ押していた → 送った物件の資料の答え（有る／全部無い／分からない）で3つに分けた1行（equipmentWishBrainLine）
    if (equipmentAnswer.question.wish) { const wl = equipmentWishBrainLine(equipmentAnswer.plan); customerStateBlockText += `\n${wl}`; equipWishMarkLen = wl.length; }
    if (equipmentAnswer.installSplit) equipInstallMarkN = equipmentAnswer.installSplit; // 2026-11-30 作業員A（#479・EQUIP_INSTALL_ONLY_SPLIT=on の時だけ）
    if (equipmentAnswer.looseFilled) equipLooseMarkN = equipmentAnswer.looseFilled; // 2026-11-30 作業員A（#479・EQUIP_TEXT_LOOSE=on の時だけ）
    console.log(JSON.stringify({ tag: "brain:equipment-answer", conversationId, topics: equipmentAnswer.question.topics, mode: equipmentAnswer.plan.mode, sources: equipmentAnswer.sources }));
  }
  // 2026-12-08 作業員L2（竹内さん KB 379f3ca0・SENT_SCOPE_EQUIPMENT_AIX 既定 off＝空）: 送った物件の中の設備の問い（「ピックアップされてるとこから〇〇付きの部屋ありますか」）は条件の変更でなく AIX【物件について】→設備について。分かれ道は sent-scope-equipment-question の中（ここは式だけ）
  const sentScopeEq = sentScopeEquipmentMaterial(unrepliedTurn.text, sentProps.filter((p) => !p.shared_only).length);
  customerStateBlockText += sentScopeEq.line + generalMoveInMaterial(generalMoveInFrom(typedMessages, unrepliedTurn, sentProps)).line + broughtEstimateMaterialLine(unrepliedTurn); // 2026-12-09 作業員F（#876・GENERAL_MOVEIN_ANSWER 既定 off＝空）
  // 2026-12-09 作業員F（台帳 #876・竹内さん 11/29・GENERAL_MOVEIN_ANSWER 既定 off＝空）: 物件を指さない「最短でいつ入居」の事実の1行（general-movein-question.ts）
  // 2026-09-30 竹内（みこと「審査通るまでどのくらいの期間見といたらいいですか？」→ 画面は AIX【物件確認した】）
  //   「この場合は AIX の確認したではない…申込から審査、入居までの期間と流れを説明する部分、返信すれば大丈夫」
  //   「物件が退去予定か即入居可能かで入居日が変わる（物件資料から）。資料を読み取って分からなかったら AIX をそのまま送れるように。資料に記載があればそこで答えて大丈夫」
  //   手続きの質問の時だけ、主のお部屋の資料の入居時期（保存済みの行）を読んで材料に渡す。質問でなければ DB も引かない（枠 8秒・過ぎたら今まで通り）。
  //   お客様が今回の連投で物件（画像・URL）を持ち込んだ時は主のお部屋の資料を当てない（別の物件の話かもしれない）
  const focusRoomForMaterial = (() => {
    const r = customerState?.focusKey ? customerState.properties.find((x) => x.key === customerState.focusKey) ?? null : null;
    return r && r.status !== "ended" && !unrepliedTurn.hasImage && !/https?:\/\//.test(unrepliedTurn.text)
      ? { name: r.building, roomNo: r.room, vacating: r.vacating } : null;
  })();
  const procedureAnswer: ProcedureAnswerMaterial | null = isPostApplyStatus(convStatus) ? null
    : await loadProcedureAnswerWithin(8_000, { conversationId, customerText: unrepliedTurn.text, target: focusRoomForMaterial });
  if (procedureAnswer?.note) {
    customerStateBlockText += `\n\n${procedureAnswer.note}`;
    // 2026-11-06 作業員1（型2・統括役「決め打ちをやめて材料＋ログに」）: 決め打ち（rule:procedure_question_*）を下げる時だけ、物件を指す問いか・資料の入居時期・竹内さんの数を材料に
    if (overrideDemoted("procedure_move_in")) customerStateBlockText += procedureMoveInBrainLine({ text: unrepliedTurn.text, targetName: procedureAnswer.plan.target?.name ?? null, moveInKnown: procedureAnswer.plan.mode !== "two_choice" });
    console.log(JSON.stringify({ tag: "brain:procedure-answer", conversationId, kinds: procedureAnswer.plan.question.kinds, mode: procedureAnswer.plan.mode, target: procedureAnswer.plan.target?.name ?? null, moveIn: procedureAnswer.plan.moveIn?.why ?? null, source: procedureAnswer.source }));
  }
  // 2026-11-29 作業員A（#876・竹内さんの決め 11/29・MOVE_IN_GENERAL_QUESTION_LINE 段階で読む・既定 off）: 物件を指していない入居時期の問いである事実だけを1行（何をするかは書かない）。
  //   物件を指すかは決まった計算（引用・URL・号室・ここ／この物件・↑・候補・日付の見込み・この会話の物件の名前）。申込以降は付けない
  if (!isPostApplyStatus(convStatus) && moveInGeneralQuestionLineOn()) {
    const leadCustomer: typeof typedMessages = [];
    for (const m of typedMessages) { if (m.sender !== "customer") break; leadCustomer.push(m); }
    const mgl = moveInGeneralQuestionLine({ text: unrepliedTurn.text, quoted: leadCustomer.some((m) => !!m.quoted_message_id), propertyNames: (customerState?.properties ?? []).map((p) => p.building) });
    if (mgl) { customerStateBlockText += `\n\n${mgl}`; moveInGeneralMarkLen = mgl.length; }
  }
  // 2026-11-11 作業員3（A2・弱い所 280/386/452/473）: 申込の意思の番だけ、お客様の申込の情報（記入・本人確認書類）がもう届いているかを材料に。
  //   竹内さんの分かれ目は入居希望日でなくここ（まだ→返信＋同じ番にフォーマット／届いた後→返信だけ）。会話の窓（20通）より前の記入も見るため、その会話の該当の通だけ引く（索引: conversation_id）。
  //   個人の値は渡さない（状態の語と日付だけ）。11/11 既定 on（止める APPLY_INTENT_FORM_STATE=off）
  if (applyIntentFormStateOn() && !isPostApplyStatus(convStatus) && isApplyIntentTurn(unrepliedTurn.text)) {
    try {
      const { data: aiRows } = await supabase
        .from("messages")
        .select("sender, text, created_at, image_type")
        .eq("conversation_id", conversationId)
        .gte("created_at", new Date(Date.now() - 180 * 86_400_000).toISOString())
        .or(APPLY_INFO_OR_FILTER)
        .order("created_at", { ascending: false })
        .limit(60);
      const reading = readApplyInfoState([...((aiRows ?? []) as ApplyInfoMsg[]), ...typedMessages]);
      customerStateBlockText += applyInfoBrainLine(reading, unrepliedTurn.text);
      console.log(JSON.stringify({ tag: "brain:apply-info-state", conversationId, state: reading.state, via: reading.via }));
    } catch (e) {
      console.warn("[brain-core] apply info state failed:", conversationId, e instanceof Error ? e.message : e);
    }
  }
  //   「確認した」系（入居可能日・ペット・駐車場）の質問: 主のお部屋の資料に記載があれば資料で答える／無ければ AIX【確認した】（設備は上の equipment-answer）
  // 2026-10-08 8巡目 竹内「資料に書いてある事は返信の本文で答えて良い」: 契約条件（礼金・敷金・フリーレント・保証会社・保証人・入居時期/退去予定・駐車場・管理会社）。
  //   対象は送った物件（引用・名指し・直前の送付）→ 無ければ主のお部屋。受け持つ項目（駐車場・入居時期）は下の「確認した」系から外す（道が2つにならない）
  let contractTerms: import("@/app/lib/contract-terms-answer-server").ContractTermsMaterial | null = null;
  let contractPetCleaningMark = 0;
  if (!isPostApplyStatus(convStatus)) {
    try {
      const { loadContractTermsAnswerWithin } = await import("@/app/lib/contract-terms-answer-server");
      contractTerms = await loadContractTermsAnswerWithin(8_000, { conversationId, customerText: unrepliedTurn.text, target: focusRoomForMaterial, excludeTopics: procedureAnswer?.plan.moveIn ? ["move_in"] : [] });
      if (contractTerms?.topics.some((t) => t === "pet" || t === "cleaning_fee")) contractPetCleaningMark = 1; // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）（CONTRACT_TERMS_PET_CLEANING=on の時だけこの2つの話題が出る）
    } catch (e) { console.warn("[brain-core] contract-terms skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-10-14 区切り3（竹内さん「物件資料に書いてある事を聞かれたら、資料を物件検索ブレインで解析して答える」）:
  //   間取り・水回りの配置・広さ・階・向き・収納・キッチンの質問（網）の時だけ、対象の物件（主のお部屋→送った物件）の読み取りを材料に。
  //   まだ読めていない図はその場で1回読む（物件の資料の画像だけ・保存して使い回す）。答えるか確認の約束にするかはブレインが決める。MATERIAL_ANSWER=off
  if (!isPostApplyStatus(convStatus)) {
    try {
      const { loadMaterialAnswerWithin } = await import("@/app/lib/material-answer-server");
      const materialAnswer = await loadMaterialAnswerWithin(10_000, { conversationId, customerText: unrepliedTurn.text, target: focusRoomForMaterial ? { name: focusRoomForMaterial.name, roomNo: focusRoomForMaterial.roomNo ?? null } : null });
      if (materialAnswer?.note) {
        customerStateBlockText += `\n\n${materialAnswer.note}`;
        console.log(JSON.stringify({ tag: "brain:material-answer", conversationId, topics: materialAnswer.question.topics, log: materialAnswer.log }));
      }
    } catch (e) { console.warn("[brain-core] material-answer skipped:", e instanceof Error ? e.message : String(e)); }
  }
  if (contractTerms?.note) {
    if (contractTerms.allSent) contractAllSentMark = contractTerms.allSent; // 2026-11-29 作業員A（#882 ⑤・CONTRACT_TERMS_ALL_SENT=on の番だけ）
    if (contractTerms.byScreening) contractScreeningMark = 1; // 2026-11-29 作業員A（#882 ②・CONTRACT_TERMS_SCREENING_GUARANTOR=on の番だけ）
    customerStateBlockText += `\n\n${contractTerms.note}`;
    console.log(JSON.stringify({ tag: "brain:contract-terms", conversationId, target: contractTerms.target.name, routes: contractTerms.routes.map((r) => ({ topic: r.topic, route: r.route, why: r.why })), source: contractTerms.source }));
  }
  // 2026-11-30 作業員A（#882 ③・竹内さんの決定 955299ea・PRORATED_RENT_LINE 段階で読む・既定 off）: 日割を聞いた番だけ、対象の部屋の（家賃＋管理費）÷その月の日数の1日あたりを
  //   決まった計算で1行（送った資料の読み取り→売上サポの資料。部屋・額・月のどれかが読めなければ出さない）。印 prorated_rent_line
  if (!isPostApplyStatus(convStatus)) {
    try {
      const { loadProratedRentLineWithin } = await import("@/app/lib/prorated-rent-server");
      const recentCustomer = typedMessages.filter((m) => m.sender === "customer").map((m) => ({ text: m.text, at: m.created_at }))
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 30);
      const pr = await loadProratedRentLineWithin(6_000, { conversationId, customerText: unrepliedTurn.text, recentCustomer, target: focusRoomForMaterial ? { name: focusRoomForMaterial.name, roomNo: focusRoomForMaterial.roomNo ?? null } : null });
      if (pr?.mismatch) proratedRentMismatchMark = 1; // 見積の記録と資料の額が食い違う（1行は出さない・統括役の決め 11/30）
      else if (pr) {
        customerStateBlockText += `\n\n${pr.line}`; proratedRentMarkLen = pr.line.length;
        console.log(JSON.stringify({ tag: "brain:prorated-rent", conversationId, source: pr.source, estimateChecked: pr.estimateChecked, perDay: pr.perDay }));
      }
    } catch (e) { console.warn("[brain-core] prorated-rent skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-11 作業員1（A1・弱い所 326 の system の側②）: 聞かれていなくても、主のお部屋の資料に書いてある入居時期・保証会社・礼金敷金 等を参考の材料に（BRAIN_FOCUS_DOC_DIGEST=on の時だけ・既定 off）
  // 11/11 a1-doc-dig2-1111: 主のお部屋が無い番（送った直後の「気になります」等）は物件ごとの台帳の今の番の物件（引用・名指し／主語の抜けた番の1件）を対象に（threadDocTarget）。
  //   「一番新しく送った物件」は q404 で取り違えた（お客様の言う長居東でなく直近のサンシエ南巽）ので使わない。複数・不明は出さない
  // 2026-11-11 作業員1（弱い所 573・574）: 電話の後・内覧の後のスタッフの手打ちのお礼の1通から、決まった日程・新しい条件・確認の約束・申込する部屋を材料に
  //   （保存の欄は使われていない: 電話終了後 AIX 0回・内覧の記録 3/135）。OFFLINE_RESULT_MATERIAL=on の時だけ（既定 off）
  if (!isPostApplyStatus(convStatus)) {
    try {
      const offlineLine = await mpf.take<Awaited<ReturnType<typeof import("@/app/lib/offline-result-server").loadOfflineResultLineWithin>>>("offline"); // 2026-11-27 先に始めた読み（off は今ここで呼ぶ）
      if (offlineLine) customerStateBlockText += `\n\n${offlineLine}`;
    } catch (e) { console.warn("[brain-core] offline-result skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-11 作業員1（KB 決定 親 P0 ecd7b961・対象の一致 12/30）: お客様が URL・物件の画像だけを送り本文に物件名が無い番は、今の番の物件が空だった。
  //   既にある読み取り（画像の書き起こし・共有文・SUUMO のページ）と、こちらが送った部屋の指紋（㎡・間取り・家賃）から物件名・号室を決め、
  //   材料の1行と資料の写しの対象（threadDocTarget の前段）に入れる。TURN_SHARED_PROPERTY_TARGET=on の時だけ（既定 off）
  let sharedTurnTarget: import("@/app/lib/turn-shared-property").SharedTarget | null = null;
  if (!isPostApplyStatus(convStatus) && (unrepliedTurn.hasImage || /https?:\/\//.test(unrepliedTurn.text ?? ""))) {
    try {
      const [{ loadTurnSharedPropertyWithin }, { sharedTargetMaterialLine }] = await Promise.all([import("@/app/lib/turn-shared-property-server"), import("@/app/lib/turn-shared-property")]);
      sharedTurnTarget = await loadTurnSharedPropertyWithin(6_000, conversationId);
      const line = sharedTargetMaterialLine(sharedTurnTarget);
      if (line) customerStateBlockText += `\n\n${line}`;
    } catch (e) { console.warn("[brain-core] turn-shared-property skipped:", e instanceof Error ? e.message : String(e)); }
  }
  let docDigestTarget: { name: string; roomNo: string | null } | null = null;
  if (focusDocDigestOn() && !contractTerms && !isPostApplyStatus(convStatus)) {
    if (focusRoomForMaterial) docDigestTarget = { name: focusRoomForMaterial.name, roomNo: focusRoomForMaterial.roomNo ?? null };
    else {
      try {
        // 2026-11-13 作業員16: ref_resolve と同じ読み（loadPtOnce・同じ引数・同じ待ち 6秒）を使う＝REF_RESOLVE が off なら今と同じ1回の読み
        const pt = await loadPtOnce();
        if (sharedTurnTarget) {
          const { turnDocTargetWithShared } = await import("@/app/lib/turn-shared-property");
          docDigestTarget = turnDocTargetWithShared(pt, sharedTurnTarget);
        } else docDigestTarget = threadDocTarget(pt);
      } catch (e) { console.warn("[brain-core] focus-doc-digest target skipped:", e instanceof Error ? e.message : String(e)); }
    }
    // 2026-11-20 作業員L（#428）: 対象のお部屋が決まらない番も訳を1行（主のお部屋が無く、今の番の物件が無い・複数）
    if (!docDigestTarget) console.log(JSON.stringify({ tag: "brain:focus-doc-digest-empty", conversationId, why: "no_target" }));
  }
  if (docDigestTarget) {
    try {
      const [{ loadContractMaterial, sentImageUrlFor }, { routeContractTerm }] = await Promise.all([import("@/app/lib/contract-terms-answer-server"), import("@/app/lib/contract-terms-question")]);
      const fr = docDigestTarget;
      // 2026-11-21 作業員L（#428 の訳ログ: 11/20 夜の試験で資料の行が空の 11/12 が no_material）: 対象の部屋に、こちらが送った資料の画像があれば
      //   その画像の読み取り（image_details の行）も資料に入れる（答えの道 contract-terms と同じ読み）。FOCUS_DOC_SENT_IMAGE=on の時だけ（既定 off）
      const docImageUrl = focusDocSentImageOn() ? await sentImageUrlFor({ conversationId, name: fr.name, roomNo: fr.roomNo ?? null }).catch(() => null) : null;
      const { material } = await Promise.race([
        loadContractMaterial({ conversationId, name: fr.name, roomNo: fr.roomNo ?? null, imageUrl: docImageUrl, withSentFacts: focusDocSentImageOn() }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 6_000)),
      ]);
      const topics = fr.roomNo ? FOCUS_DOC_TOPICS : FOCUS_DOC_TOPICS.filter((t) => t === "parking"); // 号室が分からない時は建物の項目だけ（contract-terms と同じ線）
      const digest = focusDocDigestNote({ name: fr.name, roomNo: fr.roomNo ?? null }, topics.map((t) => routeContractTerm(t, material, {})));
      if (digest) { customerStateBlockText += `\n\n${digest}`; console.log(JSON.stringify({ tag: "brain:focus-doc-digest", conversationId, target: fr.name, chars: digest.length })); }
      // 2026-11-20 作業員L（#428）: 11/19 の試験 a・c で行が出なかった訳が分からなかった → 行が空の時も訳を1行（資料が無い／資料に項目が無い／号室が無く建物の項目だけ）
      else console.log(JSON.stringify({ tag: "brain:focus-doc-digest-empty", conversationId, why: !(material.lines?.length) &&!material.pdfText && !material.terms ? "no_material" : fr.roomNo ? "no_topic_in_material" : "no_room_building_only" }));
    } catch (e) { console.warn("[brain-core] focus-doc-digest skipped:", e instanceof Error ? e.message : String(e)); }
  }
  const confirmTopicsAsked = procedureAnswer || isPostApplyStatus(convStatus) ? []
    : detectConfirmTopics(unrepliedTurn.text, { moveInAsked: sceneEvidence?.scene === "S2_move_in" })
      .filter((t) => !(t === "parking" && contractTerms?.topics.includes("parking")) && !(t === "move_in" && contractTerms?.topics.includes("move_in"))
        // 2026-11-11 作業員1（弱い所 564）: ペットを契約条件の網が受け持った時（CONTRACT_TERMS_PET_CLEANING=on）は外す
        && !(t === "pet" && contractTerms?.topics.includes("pet")));
  const confirmTopic: ConfirmTopicMaterial | null = await loadConfirmTopicRoutesWithin(8_000, { conversationId, topics: confirmTopicsAsked, target: focusRoomForMaterial });
  if (confirmTopic?.note) {
    customerStateBlockText += `\n\n${confirmTopic.note}`;
    console.log(JSON.stringify({ tag: "brain:confirm-topic", conversationId, target: confirmTopic.target.name, routes: confirmTopic.routes.map((r) => ({ topic: r.topic, route: r.route, why: r.why })), source: confirmTopic.source }));
  }
  // 2026-10-07 4巡目（竹内さん S❤「物件ごとに状況を把握…」）: 今の番が物件の話（引用・名指し）の時だけ、物件ごとの状況の台帳（property-thread.ts）。PROPERTY_THREAD_NOTE=off で止まる
  // 2026-10-13 主語の抜け（q082〜q087）: 台帳の文（▶ 指している物件の候補）の名前も current_property の実在ゲートに入れる
  let propertyThreadNoteText = "";
  try {
    const ptNote = await mpf.take<string>("ptNote"); // 2026-11-27 先に始めた読み（8秒まで・off は今ここで呼ぶ）
    if (ptNote) { customerStateBlockText += `\n\n${ptNote}`; propertyThreadNoteText = ptNote; }
  } catch (e) { console.warn("[brain-core] property-thread skipped:", e instanceof Error ? e.message : String(e)); }
  // 2026-10-16 竹内悠馬（直す事5・調べる係）: 決まった処理で拾えない「さっきの部屋」「前に言ってた条件」等は、DeepSeek が何を調べるか決め、
  //   コードが記録を読んで行のまま渡す（まとめ直さない・申込以降・個人の値は出さない・止まったら飛ばす）。brain-researcher.ts・BRAIN_RESEARCHER=on で入る（既定 off）
  try {
    const { brainResearcherEnabled, researcherTrigger } = await import("@/app/lib/brain-researcher");
    if (brainResearcherEnabled() && conversationId) {
      const trig = researcherTrigger({ customerText: unrepliedTurn.text ?? "", postApply: isPostApplyStatus(convStatus), propertyResolved: /▶ 今の番の物件:/.test(propertyThreadNoteText) });
      if (trig.run) {
        const { researchVagueReference } = await import("@/app/lib/brain-researcher-server");
        const rr = await researchVagueReference({ conversationId, customerText: unrepliedTurn.text ?? "", customerName: opts?.customerName ?? null, budgetMs: 8_000 });
        if (rr.block) customerStateBlockText += `\n\n${rr.block}`;
        console.log(JSON.stringify({ tag: "brain:researcher", conversationId, lookups: rr.lookups, chars: rr.block.length, ms: rr.ms, skipped: rr.skipped ?? null }));
      }
    }
  } catch (e) { console.warn("[brain-core] researcher skipped:", e instanceof Error ? e.message : String(e)); }
  // 2026-10-13（ブレインの使い残し 4-3）: 送れる物件が手元にあるか（2段の約束をブレインが決める材料・申込以降は出さない）
  let pickupFitNowLen = 0; // 2026-11-27 作業員A（#821 PICKUP_FIT_NOW_LINE）: 材料の1行の字数（印は materialMarks を作った後に付ける）
  let pickupReadyMaterial: boolean | null = null; // 10/13 全力サポートを候補にするかの材料にも使う
  let ackPickupSearchNowRec = false; // 2026-12-01 作業員A（ACK_PICKUP_SEARCH_NOW・既定 off）: 探す約束の後のお礼だけ・条件そろい＝候補0件でも【物件ピックアップした】と読む番（印は materialMarks を作った後に付ける）
  let pickupPromisedOpenNow: boolean | null = null; // 10/14 この件のピックアップの約束がもうあるか（4-3 で物件の AIX を直接にしてよいか）
  // 2026-10-14 #3: 約束の AIX の差し替え（promise:*）を下げた時の材料（まだ果たしていない約束・果たす AIX）
  if (overrideDemoted("staff_promise") && !isPostApplyStatus(convStatus)) {
    const spLine = aixSetNow.clean(staffPromiseMaterialLine(brainLedger.facts));
    if (spLine) customerStateBlockText += `\n\n${spLine}${ackAfterPromiseMaterial()}`;
  }
  // 2026-10-22 新着の約束（LINK_PROMISE_NEW_ARRIVAL_REC=on の時だけ）: 1件ならオススメ・複数ならピックアップを状況で選ぶ材料
  if (linkPromiseNewArrivalRecEnabled() && !isPostApplyStatus(convStatus) && brainLedger.facts.pickupPromisedUnfulfilled && brainLedger.facts.pickupPromisedKind === "new_arrival") {
    customerStateBlockText += `\n\n${NEW_ARRIVAL_PROMISE_MATERIAL_LINE}`;
  }
  // 2026-10-14 決定 C をブレイン基準に（P0 9eb6aa9c ②）: 今の番が決定 C の番か（網）を材料で渡し、返信か AIX かはブレインが決める。
  //   後の rule:ack_after_promise_reply は aix の欄が無い時だけの網（ACK_AFTER_PROMISE_BRAIN=off で旧の上書き）
  let ackAfterPickupNow = false;
  /** 2026-10-16（事例 f）: 了承だけの番の、まだ果たしていない探す約束の文（turn_contract.open_search に入れて下書きの待ちの形まで届ける） */
  let openSearchQuote: string | null = null;
  // 2026-10-21 竹内さんの答え B8・C8（other-agent-viewing.ts）: 判断の原則を今の番の材料で渡す（決まった文ではない・決めるのはブレイン）
  if (!isPostApplyStatus(convStatus)) {
    const { isLikeThenHereQuestion, supportStanceNoteEnabled, SUPPORT_STANCE_LINE, isLookElsewhereForConditions, LOOK_ELSEWHERE_LINE } = await import("@/app/lib/other-agent-viewing");
    const tNow = unrepliedTurn.text ?? "";
    if (supportStanceNoteEnabled() && isLikeThenHereQuestion(tNow)) customerStateBlockText += `\n\n${SUPPORT_STANCE_LINE}`;
    if (isLookElsewhereForConditions(tNow)) customerStateBlockText += `\n\n${LOOK_ELSEWHERE_LINE}`;
  }
  // 2026-10-21 A2: 決定 C を既定 off にしても、今の番が「ピックアップの約束の直後のお礼」かは材料で渡す（行の中身は ackAfterPickupTurnLine が A2 の形にする）
  if (ackAfterPromiseBrainEnabled() && !isPostApplyStatus(convStatus)) {
    const lastIsCust = typedMessages[0]?.sender === "customer";
    const f = brainLedger.facts;
    ackAfterPickupNow = ackAfterPickupTurn({
      ackOnly: lastIsCust && !unrepliedTurn.hasImage && !!unrepliedTurn.text.trim() && analyzeSubstance(unrepliedTurn.text, [unrepliedTurn.text]).isAckOnly,
      nudge: isPromiseNudge(unrepliedTurn.text ?? ""),
      lastEntry: f.lastStaffEntry?.status === "promised" ? f.lastStaffEntry : (f.lastStaffAixTextPromise ?? f.lastStaffEntry),
      pickupOpen: f.pickupPromisedUnfulfilled, estimateOpen: f.estimatePromisedUnfulfilled, confirmOpen: f.confirmationPromisedUnfulfilled,
    });
    if (ackAfterPickupNow) customerStateBlockText += `\n\n${ackAfterPickupTurnLine()}`;
    // 2026-10-16（事例 f）: 了承だけの番で、まだ果たしていない「引き続き探す・新着をお送り」の約束がある時の締めの材料（open-search-ack.ts・ACK_OPEN_SEARCH_CLOSE=off）
    if (!ackAfterPickupNow && lastIsCust && !unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? "")) {
      const { ackOpenSearchCloseEnabled, openSearchPromise, openSearchAckLine } = await import("@/app/lib/open-search-ack");
      if (ackOpenSearchCloseEnabled()) {
        const osp = openSearchPromise({
          staffMsgs: typedMessages.filter((m) => m.sender !== "customer"),
          propertyAixAts: (brainLedgerInput.recentAixRows ?? []).filter((r) => (r.aix_type === "property_send" || r.aix_type === "property_recommendation") && r.sent_at).map((r) => r.sent_at as string),
          nowMs: Date.now(),
        });
        if (osp) { customerStateBlockText += `\n\n${openSearchAckLine(osp, jstMDHm)}`; openSearchQuote = osp.quote || null; }
      }
    }
  }
  // 2026-11-05 竹内さんの指摘（KB P1・遅れの転機）・TURN_ELAPSED_TWO_CHOICE（既定 off）: 今の番からの経過と、その間の確かめの準備を材料に1行（判断はブレイン）
  let turnElapsedNow: TurnElapsed | null = null;
  if (turnElapsedOn() && typedMessages[0]?.sender === "customer" && !isPostApplyStatus(convStatus)) {
    let k0 = 0; while (k0 + 1 < typedMessages.length && typedMessages[k0 + 1].sender === "customer") k0++;
    turnElapsedNow = turnElapsed(typedMessages[k0]?.created_at ?? null, Date.now(), aixLogs.map((l) => ({ aix_type: l.aix_type ?? "", created_at: l.created_at })));
    if (turnElapsedNow) { customerStateBlockText += `

${turnElapsedLine(turnElapsedNow)}`; console.log(JSON.stringify({ tag: "brain:turn-elapsed", conversationId, ...turnElapsedNow })); }
  }
  if (overrideDemoted("two_stage_promise") && !isPostApplyStatus(convStatus)) {
    try {
      // 2026-11-11 作業員1（A1・弱い所 326 の system の側①）: 候補の中身も渡す時だけ列を足す（BRAIN_PICKUP_CANDIDATES_LIST=on・既定 off＝今まで通り2列）
      const candList = pickupCandidatesListOn();
      // 2026-11-27 作業員A（#821・PICKUP_FIT_NOW_LINE=on の時だけ）: 同じ読みに候補の要約の列を足すだけ（読みは増やさない）
      const fitNowOn = (await import("@/app/lib/pickup-fit-now")).pickupFitNowOn();
      if (fitNowOn) pickupFitNowLen = 0;
      void candList;
      // 2026-11-27: 読みは材料の初めに登録した物（同じ列の選び（candList || pickupFitNowOn）・BRAIN_MATERIAL_PARALLEL=on で先に始める）
      const { data: pendNow } = await mpf.take<{ data: unknown[] | null }>("pendNow");
      const readyNow = freshPickupReady((pendNow ?? []) as unknown as Array<{ created_at: string; expired_at: string | null }>, { lastPropertiesSentAt: brainLedger.facts.lastPropertiesSentAt, nowMs: Date.now() });
      pickupReadyMaterial = readyNow;
      // 2026-10-14: この件のピックアップの約束がもうあるか（無ければ竹内さんはまず約束・材料の1行に足す）
      pickupPromisedOpenNow = pickupPromiseOpen(brainLedger.facts, promiseKindsToday(typedMessages.filter((m) => m.sender !== "customer" && !m.is_aix_generated).map((m) => ({ text: m.text ?? "", createdAt: m.created_at })), Date.now()));
      // 2026-12-01 作業員A（ACK_PICKUP_SEARCH_NOW・既定 off・C の調べの7問・竹内さんの決め 11/26）: 候補0件でも、探す約束が開いていてお礼・了承だけ・条件そろいの番は
      //   「まず約束の返信」の1行の代わりに、その場で探して【物件ピックアップした】の1行を渡す（ackAfterPickupNow＝①②・pickupConditionsReady＝③）
      ackPickupSearchNowRec = (await import("@/app/lib/ack-pickup-search-now")).ackPickupSearchNowFor({ readyNow, ackAfterPickup: aixSetNow.pickupOr(ackAfterPickupNow), condReady: () => aixSetNow.pickupOr(pickupConditionsReady(pc, typedMessages.filter((m) => m.sender === "customer").map((m) => m.text ?? "")).ready) });
      customerStateBlockText += `\n\n${ackPickupSearchNowRec ? (await import("@/app/lib/ack-pickup-search-now")).ackPickupSearchNowLine(aixSetNow.pickup) : pickupReadyMaterialLine(readyNow, pickupPromisedOpenNow)}${aixSetNow.line}`;
      // 2026-11-27 作業員A（#821 の読みの2位の組・PICKUP_FIT_NOW_LINE=on の時だけ・既定 off）: 送れる候補が今の条件と今の通の言い足しにも合うか（事実の1行・決まった計算・#820 と同じ条件）。印 pickup_fit_now
      if (fitNowOn && readyNow) {
        try {
          const pf = await import("@/app/lib/pickup-fit-now");
          const lastSent = brainLedger.facts.lastPropertiesSentAt ? Date.parse(brainLedger.facts.lastPropertiesSentAt) : 0;
          const fresh = ((pendNow ?? []) as unknown as Array<{ created_at: string; expired_at: string | null; property_name?: string | null; room_no?: string | null; summary_text?: string | null }>).filter((r) => Date.parse(r.created_at) > lastSent && (!r.expired_at || Date.parse(r.expired_at) > Date.now())).slice(0, 10);
          const fl = pf.pickupFitNowLine({ candidates: fresh, row: (pc ?? null) as never, customerText: unrepliedTurn.text ?? "" });
          if (fl) { customerStateBlockText += `
${fl}`; pickupFitNowLen = fl.length; materialBlocks.push({ key: "pickup_fit_now", text: fl, from: "cs" }); }
        } catch (e) { console.warn("[brain-core] pickup-fit-now skipped:", e instanceof Error ? e.message : String(e)); }
      }
      if (candList && readyNow) {
        const candLine = pickupCandidatesMaterialLine((pendNow ?? []) as unknown as PickupCandidateRow[], { lastPropertiesSentAt: brainLedger.facts.lastPropertiesSentAt, nowMs: Date.now() });
        if (candLine) { customerStateBlockText += `\n${candLine}`; console.log(JSON.stringify({ tag: "brain:pickup-candidates", conversationId, chars: candLine.length })); }
      }
    } catch (e) { console.warn("[brain-core] pickup-ready material skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-10-13 ブレイン基準（棚卸し B-1）: 出し切りの印（いつ・どの文・明示の印か送付だけか）を LLM の前に材料で渡す。
  //   後の上書き（rule:search_exhausted）は明示の印（strong）の時だけ・送付だけ（weak）の時は材料にしてブレインが決める（戻す BRAIN_DEMOTE_SEARCH_EXHAUSTED=off）
  // 2026-10-13 レビュー（重要2・P0）: 左右の形（SEARCH_SPLIT_CHOICE・既定 on）の時は、出し切りの印と「検索の結果で押す左右の形」を材料で渡し、
  //   返信か AIX かはブレインが決める（後の規則は明示の印＝strong の時だけ・BRAIN_DEMOTE_SEARCH_EXHAUSTED=on で記録だけ）
  let splitExhaustLine = "";
  if ((weakExhaustDemoted() || searchSplitServerEnabled()) && searchExhaustedEnabled() && !isPostApplyStatus(convStatus)) {
    try {
      // 2026-11-12 作業員1（q001・q002）: 送れる候補があるか（pickupReadyMaterial）を判定に渡す（EXHAUSTED_PICKUP_READY=on）／「〇〇周辺全域から…ピックアップさせて頂きました」の後の
      //   新しい条件の無い「もう少し」の番は材料の強さを strong に（EXHAUSTED_AREA_ALL_STRONG=on・後の規則には使わない）。どちらも既定 off
      const exMsgs = brainLedgerInput.messages.filter((m) => !!m.createdAt).map((m) => ({ sender: m.sender, text: m.text, createdAt: m.createdAt as string, isAix: m.isAix ?? null }));
      const exNow0 = searchExhausted(
        exMsgs,
        {
          conditionChangedThisTurn: false, pickupReady: exhaustedPickupReadyOn() ? pickupReadyMaterial : null,
          deliveredAixAt: (brainLedgerInput.recentAixRows ?? []).filter((r) => (r.aix_type === "property_send" || r.aix_type === "property_recommendation") && r.sent_at).map((r) => r.sent_at as string),
          zenryokuSentAt: (brainLedgerInput.recentAixRows ?? []).filter((r) => r.aix_type === "zenryoku_support" && r.sent_at).map((r) => r.sent_at as string),
        },
      );
      const exNow = areaAllExhaustUpgrade(exNow0, unrepliedTurn.text ?? "", undefined, exMsgs);
      if (exNow.upgraded) console.log(JSON.stringify({ tag: "brain:exhausted-area-all", conversationId, markerAt: exNow.markerAt }));
      const line = searchSplitServerEnabled() ? splitMaterialLine(exNow) : exhaustedMaterialLine(exNow);
      // 2026-10-28 #24: 出し切りの材料が届いたかをログで見られるように（静かに壊れる所）
      console.log(JSON.stringify({ tag: "brain:exhausted", conversationId, exhausted: exNow.exhausted, strength: exNow.strength ?? null, markerAt: exNow.markerAt, reason: exNow.reason }));
      if (line && !searchSplitServerEnabled()) customerStateBlockText += `\n\n${line}`;
      if (searchSplitServerEnabled()) splitExhaustLine = line ? `${line}${exhaustedConditionMaterial()}` : line;
      // 2026-10-14 出し切りの後の条件の足しをブレイン基準に（EXHAUSTED_CONDITION_BRAIN）: 今の番の行で材料を渡す（後の規則と同じ印の強さだけ）
      if (exhaustedConditionBrainEnabled() && exNow.exhausted && !(exNow.strength === "weak" && weakExhaustDemoted())) {
        // 2026-10-18 弱い所B（q170）: 送付だけの印（weak）の番に「出し切った印がある＝返信で締める」と言い切る行を渡すと、材料の1行（出し切りとは限らない）と食い違い、
        //   最初の送付への最初の懸念（お風呂が狭い）までブレイン自身が「新着が出次第」で締めた。weak は弱い形の行（足した条件でまだ探していない・会話から決める）。戻す EXHAUSTED_WEAK_TURN_LINE=off
        // 2026-10-27 苦手な問題②（EXHAUSTED_WEAK_ACCURATE）: weak でも会話で出し切ったと言っていれば（「ご条件から離れますが」等）強い行のまま
        const { effectiveExhaustStrength } = await import("@/app/lib/search-exhausted");
        const tl = effectiveExhaustStrength(exNow.strength, brainLedgerInput.messages) === "weak" ? exhaustedConditionWeakTurnLine() : exhaustedConditionTurnLine();
        if (tl) customerStateBlockText += `\n\n${tl}${exhaustedTodayNote(exNow.markerAt, Date.now())}`;
      }
    } catch (e) { console.warn("[brain-core] exhausted material skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-10-27 竹内さんの答え（q093）: 名義貸しなど審査面で怪しい話は電話で打ち合わせる＝AIX【電話をかける】の番の材料（網だけ・決めるのはブレイン・SCREENING_PHONE_LINE=on）
  if (!isPostApplyStatus(convStatus)) {
    const { screeningPhoneTurnLine } = await import("@/app/lib/screening-phone-material");
    const spl = screeningPhoneTurnLine(unrepliedTurn.text ?? "");
    if (spl) customerStateBlockText += `\n\n${spl}`;
  }
  // 2026-10-13 竹内さんの決定（B）「新規のときには使わない。新着物件のところや、他に物件あるのかの部分で使う」:
  //   右（全力サポート）はブレインが候補にした時だけ出す＝候補にするかの材料（前に送った物件・出し切りの印・お客様が他の物件を聞いたか）と出力の項目 zenryoku_candidate
  //   10/13 レビュー: 渡すのは物件を探す番になりうる時だけ（条件の場面・場面の証拠の候補が物件の AIX・他の物件／新着の問い・今送れる候補あり＝zenryokuCandidateTurn）
  if (searchSplitServerEnabled() && !isPostApplyStatus(convStatus) && zenryokuCandidateTurn({
    scene: brainScene ?? resolveReplyScene({ customerText: unrepliedTurn.text ?? "" }).scene,
    sceneCandidate: sceneEvidence?.candidateAction ?? null,
    customerText: unrepliedTurn.text ?? "",
    pickupReady: pickupReadyMaterial,
  })) {
    customerStateBlockText += `\n${zenryokuCandidateMaterial({ sentPropertyCount: sentProps.length, lastSentAt: brainLedger.facts.lastPropertiesSentAt ?? null, exhaustLine: splitExhaustLine, customerText: unrepliedTurn.text ?? "", pickupReady: pickupReadyMaterial })}`;
  }
  // 2026-10-13 竹内さん「確認の約束への了承の返事（受けだけか待ちの形の1文か）はブレインに任せる」: 答えでなく竹内さんの使い分けの材料を渡し、
  //   turn_contract.ack_form に決めさせる（repeat-brain-align.ackFormFacts／ackFormMaterialLine・ACK_FORM_BRAIN=on）
  // 2026-11-21 作業員L（連携の地図 #481・統括役の決め「記録だけの印・既定 on」）: 本番の記録に欄が無かった材料の1行を、足した時だけ字数の印で meta.material_marks に（中身は写さない・動きは変えない）
  const materialMarks: Record<string, number> = { ...(broughtEstimateMaterialLine(unrepliedTurn) ? { brought_estimate_material: 1 } : {}), ...generalMoveInMaterial(generalMoveInFrom(typedMessages, unrepliedTurn, sentProps)).marks, ...costQOtherUnsentMark(costQuestionInputFrom(typedMessages, aixLogs), CUSTOMER_ESTIMATE_INTENT_RE, FORM_LABEL_RE), ...searchCondExtraMark(pc), ...aixSetNow.marks, ...appealPositiveGuardMark(appealTiming) }; // 2027-01-02 作業員W2（#2253 の5歩目・GENERAL_MOVEIN_ANSWER・COST_Q_OTHER_UNSENT 既定 off＝空）: 部品が返していた印 general_movein_material を上の材料の式（.line だけ）で捨てていた／他の物件の費用の分かれ道には印が無かった＝試験の off/on で効きを分けられない（on-ready ①「印なし」）。同じ式で拾う（記録だけ・中身は変えない・分かれ道は部品の中） // 2026-12-16 作業員W1（BRAIN_DEMOTE_BROUGHT_ESTIMATE 既定 off＝空）／2026-12-27 統括役（合流 8c2469bf5 の直し）: 作業員W2 の印 appeal_positive_guard（#1903 APPEAL_POSITIVE_GUARD・読み直した番だけ）はこの式に混ぜる（この関数に if を1行足すと tsc の TS2563＝型の流れの解析の上限を越えた・分かれ道は appeal-timing.appealPositiveGuardMark）
  /** 2026-12-02 作業員A: 部品の口（見積の複数物件・物件名の寄せ・材料の分け方）が印を書き込む入れ物（materialMarks と同じ物の別名・部品は書くだけで読まない。関数にしない＝大きな関数の上限） */
  const markSink: Record<string, number> = materialMarks;
  // 2026-12-02 作業員L 2代目（#69 PROMISE_ESTIMATE_KEEP_ALT）: 見積の約束が開いている番（募集終了でも閉じずに残す直しが効く番）の印
  //   合わせ 12/02: 外の関数の型の流れの解析の上限（TS2563）に近いので、if の中の呼び出しは内側の関数に入れる（外に if を足さない）
  await (async () => { if (!brainLedger.facts.estimatePromisedUnfulfilled) return; try { const pc = await import("@/app/lib/promise-calendar"); if (pc.promiseEstimateKeepAltOn()) materialMarks.estimate_keep_alt = 1; } catch { /* 印だけ */ } })(); customerStateBlockText += (await import("@/app/lib/decided-turn-close")).decidedTurnCloseLine({ messages: typedMessages, hasImage: unrepliedTurn.hasImage, postApply: isPostApplyStatus(convStatus) }, markSink); // 2026-12-15 作業員W3（竹内さんの決め 216ef0bb・fa3c2889・CHECK_PARTIAL_ACK_CLOSE / SECOND_RANK_WAIT_CLOSE 既定 off＝空）: 一部募集中の報告の後のお礼・2番手で申込中の検討の番の締めを1行
  propertySearchText += await (await import("@/app/lib/brain-pickup-tiers")).brainPickupTiersMaterial(supabase, propertyCustomerId, pc as Record<string, unknown> | null, markSink, conversationId); // 2026-12-02 作業員A（物件出しの条件の段・PROPERTY_CONDITION_TIERS 既定 off・印 condition_tiers）
  (await import("@/app/lib/aix-catalog-map")).catalogMapMarkInto(materialMarks, aixCatalogText); // 2026-12-09 作業員L2代目（#614）: ボタン×情報の種類の表が一覧に届いた番に印（分かれ道は aix-catalog-map の中）
  (await import("@/app/lib/pref-map-brain")).prefMapMarkInto(materialMarks, condText); customerStateBlockText += (await import("@/app/lib/answer-only-brain-note")).answerOnlyBrainLine({ customerText: unrepliedTurn.text, hasImage: unrepliedTurn.hasImage, ackOnly: isAckOnlyTurn(unrepliedTurn.text ?? ""), postApply: isPostApplyStatus(convStatus), openPickupPromise: brainLedger.facts.pickupPromisedUnfulfilled, openPickupKind: brainLedger.facts.pickupPromisedKind ?? null }, markSink); customerStateBlockText += await (async () => { const va = await import("@/app/lib/viewing-add-sent"); return va.viewingAddSentBrainLine({ customerText: unrepliedTurn.text, sentNames: va.sentOrReportedNames(brainLedger), viewingConfirmed: !!(brainLedger.facts.viewingFlow ? brainLedger.facts.viewingFlow.confirmed : (brainLedger.facts.viewingAppointment || brainLedger.facts.viewingDeclared)), viewingStage: brainLedger.facts.viewingFlow?.stage ?? null, postApply: isPostApplyStatus(convStatus), sent: va.sentOrReportedInfo(brainLedger), refAt: typedMessages.find((m) => m.sender === "customer")?.created_at ?? null }, markSink); })(); // 2026-12-15 作業員W4（BRAIN_ANSWER_ONLY_NOTE・VIEWING_ADD_SENT_DIRECT 既定 off＝空・1ce03414・a8a116e1・b1aa3683→c51dda3e・12/24 W1 ba80c252＝部屋ごとの送った日・確かめた日と今日分かるか）: 答えるだけの番の1行（ルール⑨を問いに当てない） // 2026-12-09 作業員C（統括役の頼み）: こだわりの地図の材料を足した番に印（試験の道でも数える・分かれ道は pref-map-brain の中）
  propertySearchText += await (await import("@/app/lib/pref-map-use-server")).prefMustFitMaterial(supabase, propertyCustomerId, conversationId, brainLedger.facts.lastPropertiesSentAt, markSink, isPostApplyStatus(convStatus)); // 2026-12-09 作業員L2（pref_map ⑥・送れる候補のうち地図の必須を満たす数・SEARCH_RESULT_PREF_LINE 既定 off・印 search_result_pref_line）
  markRagExamplesInto(materialMarks, ragExamplesMark, contractExamplesPhaseText); // 2026-12-01 作業員L（#888・BRAIN_RAG_EXAMPLES）: お手本を RAG の行に差し替えた番。12/30 統括役（#1770 (2)）: 場面の材料（BRAIN_SCENE_DROP）が契約の手本の塊を落とした番は付けない（印＝塊がブレインに入った番・条件は brain-rag-state-filter）
  if (pickupFitNowLen > 0) materialMarks.pickup_fit_now = pickupFitNowLen; // 2026-11-27 作業員A（#821）
  if (discountThanksOnly(unrepliedTurn.text)) materialMarks.further_discount_thanks = 1; // 2026-12-10 作業員C（FURTHER_DISCOUNT_THANKS_SKIP・off でも付く）
  if (procedureAnswer?.stale) materialMarks.procedure_material_stale = 1; // 2026-12-10 作業員C（PROCEDURE_MATERIAL_FRESH・off でも付く）
  if (ackPickupSearchNowRec) materialMarks.ack_pickup_search_now = 1; // 2026-12-01 作業員A（ACK_PICKUP_SEARCH_NOW）
  if (ackSoftNextText) materialMarks.ack_soft_next = ackSoftNextText.length; // 2026-11-27 作業員L（#815 ACK_SOFT_NEXT の印・候補の1行を渡した番だけ）
  // 2026-11-27 作業員L（BRAIN_MATERIAL_MISS_NOTE の印・on で「読めなかった」を材料に足した番だけ・数＝読めなかった材料の数）
  if (materialMissOn && materialMisses.length) materialMarks.material_miss_note = materialMisses.length;
  // 2026-11-29 作業員L（built_off の仕分け 2A・試験の前の印・記録だけ）: BRAIN_SEVEN_FIELDS=on で出力の欄（7つの欄・潜在の4欄）を頼んだ番だけ字数
  if (brainSevenOn()) materialMarks.seven_fields = brainSevenOutputItem().length;
  // 2026-11-29 作業員L（#69 印を足す順・記録だけ）: SENT_CONFIRMED_NOTE=on で送った物件の「確認済み」の1行が台帳の材料に入った番だけ字数
  if (sentConfirmedNote) materialMarks.sent_confirmed = sentConfirmedNote.length;
  // 2026-11-30 作業員L（#878 ② の照らし・記録だけ）: 台帳の読みの広げた2つが、この番の材料で今までと違う読みをした数（on の時だけ）
  if (reactionPassWideOn()) {
    const lastStaffT = typedMessages.find((m) => m.sender !== "customer" && !!(m.text ?? "").trim())?.text ?? "";
    const n = typedMessages.filter((m) => m.sender === "customer" && !!(m.text ?? "").trim()).slice(0, 10).filter((m) => !detectPropertyPass(m.text ?? "", { recentStaffText: lastStaffT, wide: false }) && !!detectPropertyPass(m.text ?? "", { recentStaffText: lastStaffT, wide: true })).length;
    if (n) materialMarks.pass_wide = n;
  }
  if (ledgerEstimateDeclWideOn()) {
    const n = typedMessages.filter((m) => m.sender !== "customer" && STAFF_ESTIMATE_DECL_WIDE_RE.test(m.text ?? "") && !STAFF_ESTIMATE_DECL_RE.test(m.text ?? "")).length;
    if (n) materialMarks.estimate_decl_wide = n;
  }
  sagasuPromiseMarkInto(materialMarks, typedMessages); // 2026-12-23 作業員W2（LEDGER_SAGASU_PROMISE の印・記録だけ・スイッチの読みと数えは action-ledger の中＝KB ac338e01）
  // 2026-11-29 作業員L（竹内さんの決定 11/29・支払いの文の順）: 振込の一括を先にした会社の事実が材料に入った番だけ
  if (companyFactsText.includes("お振込での一括が基本")) materialMarks.payment_transfer_first = 1;
  if (msgWindowUnitsMark > 0) materialMarks.msg_window_units = msgWindowUnitsMark; // 2026-11-27 作業員A（BRAIN_MSG_WINDOW_UNITS の届きの印）
  let ackPickupPathGiven = false; // 2026-11-25 作業員A: ピックアップの道の1行を渡した番（ACK_PICKUP_AIX_PATH=on の時だけ・後の aix_follows_contract の書き換えを止める）
  if (aixCardMarkLen) materialMarks.aix_state_card = aixCardMarkLen;
  if (checkFlowMarkLen) materialMarks.check_promise_flow = checkFlowMarkLen;
  if (moveInMarkLen) materialMarks.move_in_line = moveInMarkLen;
  Object.assign(materialMarks, areaPlanRes.marks); // 2026-12-08 作業員D（AREA_PLAN_LINE の番だけ area_plan_line）
  putMarkIfAny(materialMarks, "move_in_past_line", moveInPastMarkLen); // 外に if を足さない（TS2563）
  putMarkIfAny(materialMarks, "unscored_wish_line", unscoredWishMarkLen); // 外に if を足さない（TS2563）
  if (estimateReactionMarkLen) materialMarks.estimate_reaction = estimateReactionMarkLen; // 2026-11-28 作業員L（BRAIN_ESTIMATE_REACTION=on の番だけ・off は付かない）
  if (karteMarkLen) materialMarks.customer_karte = karteMarkLen; // 2026-11-27 作業員L（#806・CUSTOMER_KARTE=on の番だけ） // 2026-11-27 作業員L（MOVE_IN_LINE=on の番だけ）
  if (aixBoundaryMarkLen) materialMarks.aix_boundary = aixBoundaryMarkLen;
  if (aixUsageContextMarkLen) materialMarks.aix_usage_context = aixUsageContextMarkLen; // 2026-11-30 作業員A（#688）
  if (aixUsageContextSkewMark) materialMarks.aix_usage_context_skew = aixUsageContextSkewMark;
  if (pickupFlowMarkLen) materialMarks.pickup_promise_flow = pickupFlowMarkLen; // 2026-11-26 作業員A（BRAIN_PICKUP_PROMISE_FLOW=on の番だけ） // 2026-11-25 作業員A（BRAIN_CHECK_PROMISE_FLOW=on の番だけ・記録だけ） // 2026-11-25 作業員A（#688・AIX_STATE_CARD=on の番だけ・記録だけ）
  if (fulfilMarkLen) materialMarks.fulfil_turn = fulfilMarkLen; // 2026-11-23 作業員A（#648・記録だけ）
  if (proratedRentMismatchMark) materialMarks.prorated_rent_mismatch = proratedRentMismatchMark; // 2026-11-30 作業員A（#882 ③・食い違い）
  if (proratedRentMarkLen) materialMarks.prorated_rent_line = proratedRentMarkLen; // 2026-11-30 作業員A（#882 ③・on の番だけ）
  if (moveInGeneralMarkLen) materialMarks.move_in_general = moveInGeneralMarkLen; // 2026-11-29 作業員A（#876・on の番だけ）
  if (contractScreeningMark) materialMarks.contract_screening_guarantor = contractScreeningMark; // 2026-11-29 作業員A（#882 ②・on の番だけ）
  try { const ac = await import("@/app/lib/aix-catalog"); if (ac.aixCatalogLearnedEnabled()) materialMarks.aix_catalog_learned = 1; } catch { /* 印だけ */ } // 2026-12-01 作業員A（built_off の書き手の段の分け (B)・統括役の決め③・印だけ）（学んだ1行がブレインの一覧に入った番・全部の番に同じ形＝効きは答えの比べ）
  if (companyFactProactiveMark) materialMarks.company_fact_proactive = companyFactProactiveMark; // 2026-12-01 作業員A（棚卸しの作り直し）
  // 2026-12-02 作業員A（OVERDUE_NUDGE_RULE_LINE・既定 off・#64）: 確認の約束の後の催促の番に 竹内さんの決めの1行（結果あり→AIX／無し→お詫び＋新しい期限）
  { const ol = (await import("@/app/lib/overdue-nudge-line")).overdueNudgeLineFor({ text: unrepliedTurn.text ?? "", confirmOpen: brainLedger.facts.confirmationPromisedUnfulfilled, isCustomerTurn: typedMessages[0]?.sender === "customer", checkTag: brainLedger.facts.checkTag /* 2026-12-10 作業員F: 確認の札の材料（BRAIN_CHECK_RESULT_TURN・既定 off・check-tag.ts）・印 check_tag_line も中で立てる */, marks: materialMarks }); if (ol) { customerStateBlockText += `\n\n${ol}`; materialMarks.overdue_nudge_rule = ol.length; } }
  for (const id of companyFactIds) materialMarks[`company_fact:${id}`] = 1; // 2026-12-01 作業員A（D の調べ）: 会社の事実が材料に出た番（決め→会社の事実の届きを数える・記録だけ）
  if (mindsetFreshMark) materialMarks.mindset_fresh = 1; // 2026-12-01 作業員A（前回の温度感を外した番）
  if (contractPetCleaningMark) materialMarks.contract_pet_cleaning = 1; // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）
  if (checkResultStateLine) materialMarks.check_result_state = checkResultStateLine.length; // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）
  if (screenshotSpeakerMarkN) materialMarks.screenshot_speaker = screenshotSpeakerMarkN; // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）
  if (routeTypeText) materialMarks.route_type_material = routeTypeText.length; // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）（BRAIN_ROUTE_TYPE_MATERIAL=on の時だけ字が入る）
  if (contractAllSentMark) materialMarks.contract_all_sent = contractAllSentMark; // 2026-11-29 作業員A（#882 ⑤・on の番だけ）
  if (appLineDocsOnlyMark) materialMarks.application_line_docs_only = appLineDocsOnlyMark; // 2026-11-30 作業員A（#882・on で線が動いた番だけ）
  if (residentialOnlyMark) materialMarks.residential_only = residentialOnlyMark; // 2026-11-29 作業員A（#881・COMPANY_FACT_RESIDENTIAL_ONLY が on で当たった番だけ）
  if (equipInstallMarkN) materialMarks.equip_install_only = equipInstallMarkN; // 2026-11-30 作業員A（#479）
  if (equipLooseMarkN) materialMarks.equip_text_loose = equipLooseMarkN; // 2026-11-30 作業員A（#479）
  Object.assign(materialMarks, sentScopeEq.marks, generalMoveInMaterial(generalMoveInFrom(typedMessages, unrepliedTurn, sentProps)).marks, moveInAboutMarks(sceneEvidence, [confirmTopic, contractTerms])); // 2026-12-08 作業員L2（SENT_SCOPE_EQUIPMENT_AIX の番だけ sent_scope_equipment）／2026-12-31 作業員W1（#2168）: AIX_MOVEIN_DOC_ROUTE の番だけ movein_doc_route
  (await import("@/app/lib/brain-cond-object-source")).markCondObjectCandidate({ text: unrepliedTurn.text, hasPropertyImage: unrepliedTurn.hasImage && !unrepliedTurn.nonPropertyImagesOnly, sentAny: sentProps.some((p) => !p.shared_only) }, materialMarks); // 2026-12-09 作業員F（BRAIN_COND_OBJECT_SOURCE の時だけ・影の比べの target_mark cond_object_cand）
  if (equipWishMarkLen) materialMarks.equip_wish = equipWishMarkLen; // 2026-11-23 作業員A（#648・記録だけ）
  // 2026-11-27 作業員A: ⑥の差し替えが効く番（お客様の番がお礼・了承だけ）にだけ付く印 rule6_open_turn（試験の届いたかの関所用・on の時だけ・off は付かない）
  if (rule6OpenPromiseOn() && !BRAIN_RULES_678_FACTS_ON && isAckOnlyTurn(String(unrepliedTurn.text ?? ""))) materialMarks.rule6_open_turn = 1;
  if (rule6OpenPromiseOn() && !BRAIN_RULES_678_FACTS_ON) materialMarks.rule6_open = 1; // 2026-11-23 作業員A（#648）: 差し替えた⑥が指示文に入った（全問に同じ文＝効き目は答えの比べ・記録だけ）
  if (exchangeMarkLen) materialMarks.exchange = exchangeMarkLen; // 2026-11-23 作業員A: CONDUCTOR_EXCHANGE_LEDGER_BRAIN=on で1行を足した番だけ（動きは変えない）
  if (ackFormBrainEnabled() && !isPostApplyStatus(convStatus)) {
    try {
      const ackFacts = ackFormFacts([...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text, created_at: m.created_at })));
      const ackLine = ackFormMaterialLine(ackFacts);
      if (ackLine && ackFormCountWithAixOn()) materialMarks.ack_form_count_aix = 1; // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）（数の1行が了承の材料に入った番）
      if (ackLine) { customerStateBlockText += `\n\n${ackLine}`; materialMarks.ack_confirm = ackLine.length; materialBlocks.push({ key: "ack_confirm", text: ackLine, from: "cs" }); ackPickupPathGiven = ackPickupAixPathGiven(ackFacts); if (ackPickupPathGiven) materialMarks.ack_pickup_path = 1; /* 2026-11-27 作業員A: 試験で届いたかの印（ACK_PICKUP_AIX_PATH=on で道の1行を渡した番だけ・off は付かない） */ }
    } catch (e) { console.warn("[brain-core] ack-form material skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-10-13（ブレインの使い残し 4-4）: こちらの締めの後のお礼・了承だけの番か（後の rule:closed_ack_wait と同じ判定）を材料として渡す
  if (overrideDemoted("closed_ack_wait") || overrideDemoted("viewing_day_ack")) {
    const oldestNow = [...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text }));
    const ackNow = oldestNow[oldestNow.length - 1]?.sender === "customer" && !unrepliedTurn.hasImage && !!unrepliedTurn.text.trim()
      && analyzeSubstance(unrepliedTurn.text, [unrepliedTurn.text]).isAckOnly;
    const caNow = overrideDemoted("closed_ack_wait") ? resolveClosedAck(oldestNow, ackNow) : null;
    if (caNow?.closed) customerStateBlockText += `\n\n${closedAckMaterialLine(caNow.staffLine)}`;
    // 2026-10-13（ブレインの使い残し 4-5）: 内覧当日の送り出しの後のお礼だけの番か（後の rule:viewing_day_ack と同じ判定）も材料に
    const vdNow = overrideDemoted("viewing_day_ack") ? resolveViewingDayAck(oldestNow, ackNow, brainLedger.facts.viewingAppointment?.day === "today") : null;
    if (vdNow?.hold) customerStateBlockText += `\n\n${viewingDayAckMaterialLine(vdNow.staffLine)}`;
  }
  // 2026-10-28 竹内さん #2 咲・#16 かずき: 内覧が決まった後の締め＋スタンプ・了承だけ＝会話は締まっている（材料・VIEWING_CONFIRMED_ACK_WAIT=on の時だけ）
  if (viewingConfirmedAckWaitEnabled() && typedMessages[0]?.sender === "customer") {
    const lastStaffForVca = typedMessages.find((m) => m.sender !== "customer" && !!(m.text ?? "").trim() && !/^\s*\[(?:画像|動画|スタンプ|ファイル)\]\s*$/.test(m.text ?? ""))?.text ?? null;
    const vcaAck = !unrepliedTurn.hasImage && !!unrepliedTurn.text.trim() && analyzeSubstance(unrepliedTurn.text, [unrepliedTurn.text]).isAckOnly;
    if (isViewingConfirmedAck({ viewingConfirmed: brainLedger.facts.viewingFlow?.stage === "confirmed" || !!brainLedger.facts.viewingAppointment, customerTurnText: unrepliedTurn.text ?? "", customerAckOnly: vcaAck, lastStaffText: lastStaffForVca })) {
      customerStateBlockText += `\n\n${viewingConfirmedAckMaterialLine(lastStaffForVca, /^(?:\s*\[スタンプ\]\s*)+$/.test(unrepliedTurn.text ?? ""))}`;
      materialMarks.viewing_confirmed_ack = 1; // 2026-11-29 作業員L（#88 印を足す順・記録だけ）: 内覧が決まった後の了承だけ＝締まっている、の1行を足した番だけ
    }
  }
  // 2026-10-28 竹内さんの今週の指摘 #33 じゅな・#3 #7 KID・#37 れい（材料だけ・決めるのはブレイン・各スイッチ既定 off・app/lib/week-scene-materials.ts）
  if (vacateViewingHoldFirstEnabled() || vacateHoldCancelCheckEnabled() || positiveNoNegativeEnabled()) {
    try {
      const vacProps = sentProps.filter((p) => !p.shared_only).map((p) => ({ name: `${p.property_name} ${p.room_no}`.trim(), vacating: p.recruitment_status === "move_out_planned" || /退去予定/.test(p.sheet_vacancy ?? "") }));
      const turnText = unrepliedTurn.text ?? "";
      const lines = [
        // 2026-11-27 作業員A（#830）: 申込の後は出さない・お部屋止めができないと記録のある部屋（こちらの通の申込不可の文）は出さない・印 material_marks.vacate_viewing_hold
        vacateViewingHoldFirstEnabled() ? ((l: string) => { if (l) materialMarks.vacate_viewing_hold = l.length; return l; })(vacateViewingHoldFirstLine({
          appointment: brainLedger.facts.viewingAppointment, props: vacProps, nowMs: Date.now(), postApply: isPostApplyStatus(convStatus),
          holdNgNames: holdNgNamesFrom(typedMessages.filter((m) => m.sender !== "customer").map((m) => m.text), vacProps),
        })) : "",
        vacateHoldCancelCheckEnabled() && typedMessages[0]?.sender === "customer" ? vacateHoldCancelLine({ customerText: turnText, props: vacProps }) : "",
        positiveNoNegativeEnabled() && typedMessages[0]?.sender === "customer" ? positiveNoNegativeLine(turnText) : "",
      ].filter(Boolean);
      if (lines.length) customerStateBlockText += `\n\n${lines.join("\n")}`;
    } catch (e) { console.warn("[brain-core] week-scene materials skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-03 竹内さんの決定（ブレインに4つ足す ②⑤・brain-last-turn-review.ts・BRAIN_LAST_TURN_REVIEW 既定 off）: 前回の判断の記録とその後のスタッフの一手から、
  //   「前回の提案は当たったか／スタッフは何を選んだか（竹内さんか）・お客様は進んだか」を1行で渡す（違った事実として・正解扱いにしない）。読みは前回の判断1行＋書き手の数行だけ
  if (conversationId && typedMessages[0]?.sender === "customer" && !isPostApplyStatus(convStatus) && await (await import("@/app/lib/rollout")).stageOnNow("BRAIN_LAST_TURN_REVIEW", conversationId, LAST_TURN_REVIEW_DEFAULT_STAGE)) {
    try {
      // 前回の番の判断＝こちらの最後の送信より前の一番新しい判断（今の番の読み直しの行は数えない）
      const lastStaffAt = typedMessages.find((m) => m.sender !== "customer")?.created_at ?? null;
      const { data: prevRow } = lastStaffAt ? await mpf.take<{ data: unknown }>("prevDecision") : { data: null }; // 2026-11-27: 材料の初めに登録した読み（lastStaffAt は同じ式）
      const pr = prevRow as { created_at: string; suggested_action: string | null; suggested_reply_mode: string | null; digest: { sg?: string | null } | null } | null;
      if (pr) {
        const after = (at: string) => Date.parse(at) > Date.parse(pr.created_at);
        const aixAfter = aixLogs.filter((l) => l.aix_type && after(l.sent_at ?? l.created_at));
        const lmIds = aixAfter.map((l) => l.line_message_id).filter((x): x is string => !!x).slice(0, 10);
        const staffTexts = [...typedMessages].reverse().filter((m) => m.sender !== "customer" && !m.is_aix_generated && after(m.created_at) && (m.text ?? "").trim() && !/^\s*\[(?:画像|動画|スタンプ|ファイル)\]/.test(m.text ?? ""));
        const wIds = [...lmIds, ...staffTexts.map((m) => m.line_message_id).filter((x): x is string => !!x).slice(0, 5)];
        const writerOf = new Map<string, string | null>();
        if (wIds.length) { const { data: wr } = await supabase.from("messages").select("line_message_id, staff_writer").in("line_message_id", wIds); for (const w of (wr ?? []) as Array<{ line_message_id: string; staff_writer: string | null }>) writerOf.set(w.line_message_id, w.staff_writer); }
        const acts: StaffActAfter[] = [
          ...aixAfter.map((l) => ({ at: l.sent_at ?? l.created_at, kind: "aix" as const, aixType: l.aix_type, writer: l.line_message_id ? writerOf.get(l.line_message_id) ?? null : null })),
          ...staffTexts.map((m) => ({ at: m.created_at, kind: "text" as const, aixType: null, writer: m.line_message_id ? writerOf.get(m.line_message_id) ?? null : null })),
        ];
        lastTurnReview = reviewLastTurn({ prev: { at: pr.created_at, action: pr.suggested_action, replyMode: pr.suggested_reply_mode, stage: pr.digest?.sg ?? null }, actsAfter: acts, stageNow: customerState?.stage ?? null });
        const line = lastTurnReviewLine(lastTurnReview, (k) => AIX_BUTTON_LABELS[k] ?? k);
        if (line) customerStateBlockText += `\n\n${line}`;
        console.log(JSON.stringify({ tag: "brain:last-turn-review", conversationId, ...(lastTurnReviewDigest(lastTurnReview) ?? {}) }));
      }
    } catch (e) { console.warn("[brain-core] last-turn-review skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-21 作業員K2（台帳 #469・物件選び → LINE の穴）: 72時間以内に送った物件を「なぜ選んだか」（判定の札の合う点・気になる点）を材料の1行で
  //   （app/lib/pickup-why-line.ts・PICKUP_WHY_TO_BRAIN=on の時だけ・既定 off＝読まない）。1会話の軽い読み（送った行 20行）
  if (conversationId && typedMessages[0]?.sender === "customer" && !isPostApplyStatus(convStatus)) {
    const pw = await import("@/app/lib/pickup-why-line");
    if (pw.pickupWhyToBrainOn()) {
      try {
        const since = new Date(Date.now() - 72 * 36e5).toISOString();
        const { data: pwRows } = await supabase.from("property_pickups").select("property_name, room_no, recommended, score, reason_codes, sent_at, summary_text, terms")
          .eq("conversation_id", conversationId).eq("status", "sent").gte("sent_at", since).order("sent_at", { ascending: false }).limit(20);
        let whyRows = (pwRows ?? []) as import("@/app/lib/pickup-why-line").SentPickupRow[];
        // 2026-11-26 作業員A（竹内さん 11/26「物件を選んだ理由…連携」・PICKUP_WHY_PENDING_MATCH=on の時だけ・既定 off）: 選んだのに送った印（sent）が付かず pending のままの行（60日で 98/350）を、
        //   72時間以内に送った物件の AIX の物件名（aix_usage_logs.property_names）に入っている物だけ足す
        try {
          const plm = await import("@/app/lib/pickup-link-stages");
          if (plm.pickupWhyPendingMatchOn()) {
            const { data: sentAix } = await supabase.from("aix_usage_logs").select("property_names").eq("conversation_id", conversationId).in("aix_type", ["property_send", "property_recommendation"]).gte("sent_at", since).limit(20);
            const names = ((sentAix ?? []) as Array<{ property_names: string[] | null }>).flatMap((r) => r.property_names ?? []);
            if (!names.length) console.log(JSON.stringify({ tag: "brain:pickup-why-pending-counts", conversationId, sentRows: whyRows.length, sentAix: (sentAix ?? []).length, names: 0 }));
            if (names.length) {
              const { data: pend } = await supabase.from("property_pickups").select("property_name, room_no, recommended, score, reason_codes, created_at, summary_text, terms")
                .eq("conversation_id", conversationId).eq("status", "pending").gte("created_at", new Date(Date.now() - 6 * 864e5).toISOString()).limit(40);
              const have = new Set(whyRows.map((r) => String(r.property_name ?? "")));
              const add = plm.pendingMatchedOf((pend ?? []) as Array<{ property_name: string | null; created_at: string }>, names).filter((p) => !have.has(String(p.property_name ?? "")));
              if (add.length) { whyRows = [...whyRows, ...add.map((p) => ({ ...(p as object), sent_at: (p as { created_at: string }).created_at }) as unknown as import("@/app/lib/pickup-why-line").SentPickupRow)]; materialMarks.pickup_why_pending = add.length; }
              console.log(JSON.stringify({ tag: "brain:pickup-why-pending-counts", conversationId, sentRows: whyRows.length - add.length, names: names.length, pend: (pend ?? []).length, add: add.length })); // 2026-11-27 作業員A: どこで落ちるかの件数（on の時だけ・記録だけ）
            }
          }
        } catch (e) { console.warn(JSON.stringify({ tag: "brain:pickup-why-pending", error: String(e).slice(0, 120) })); }
        // 2026-11-21 作業員K2（台帳 #511・SIP_JUDGE=on の時だけ・既定 off）: 売上サポを通らずに送った物件（画像の読み sent_image_properties.facts）も判定に通して同じ1行に
        //   2027-01-02 作業員W1（台帳 #2266・SIP_WHY_TO_BRAIN 既定 off）: 段階の名前で開き、選んだ channel（物件ピックアップ・オススメ・トークの資料）だけを判定に通す（app/lib/sip-judge.ts）
        const sj = await import("@/app/lib/sip-judge");
        if (sj.sipWhyToBrainOn() && pcResult.data) {
          const { data: sipRows } = await supabase.from("sent_image_properties").select("property_name, room_no, facts, created_at, channel")
            .eq("conversation_id", conversationId).not("facts", "is", null).gte("created_at", since).order("created_at", { ascending: false }).limit(20);
          const have = new Set(whyRows.map((r) => String(r.property_name ?? "").normalize("NFKC").replace(/[\s　]/g, "")));
          const extra = sj.sipWhyJudgments(((sipRows ?? []) as import("@/app/lib/sip-judge").SipLike[]).filter((r) => !have.has(String(r.property_name ?? "").normalize("NFKC").replace(/[\s　]/g, ""))), pcResult.data as import("@/app/lib/property-brain").CustomerLike, 3);
          whyRows = [...whyRows, ...extra.map((j) => ({ property_name: j.property_name, room_no: j.room_no, recommended: 0, score: j.score, reason_codes: j.reason_codes, sent_at: ((sipRows ?? []) as Array<{ property_name: string | null; created_at: string }>).find((r) => r.property_name === j.property_name)?.created_at ?? new Date().toISOString() }))];
        }
        const items = pw.pickupWhyOf(whyRows, { nowMs: Date.now() });
        const line = pw.pickupWhyLine(items);
        if (line) {
          customerStateBlockText += `\n${line}`;
          // 2026-11-23 作業員A（統括役の決め）: 試験で「この1行が入ったか」を見られるよう、字数だけを記録の印に（動きは変えない・中身は写さない）。
          //   昨夜の ess-1122r-pickupwhy-p1/p2 は結果に印が無く、SIP_JUDGE が1度も効いていない事を見落としていた。pickup_why_sip は画像の読みから足した物件の数
          materialMarks.pickup_why = line.length;
          materialBlocks.push({ key: "pickup_why", text: line, from: "cs" });
          const fromSip = whyRows.length - (pwRows ?? []).length;
          if (fromSip > 0) materialMarks.pickup_why_sip = fromSip;
        }
        console.log(JSON.stringify({ tag: "brain:pickup-why", conversationId, rows: (pwRows ?? []).length, items: items.length, chars: line.length }));
      } catch (e) { console.warn(JSON.stringify({ tag: "brain:pickup-why", conversationId, error: String(e).slice(0, 160) })); }
    }
  }
  // 2026-10-29 統括の②状況のまとめ「今すぐ果たせる物」（situation-summary.ts・SITUATION_NOW_FULFILLABLE=on・既定 off）: 記録から1行。どう返すかはブレイン
  // 2026-11-13 作業員C（統括役の頼み①・app/lib/staff-hand-material.ts）: スタッフの手元にある物（送れる候補・作業中のタスク・開いている約束）を1行で（BRAIN_STAFF_HAND=on・既定 off）
  if (staffHandMaterialOn() && !isPostApplyStatus(convStatus)) {
    const f = brainLedger.facts;
    const sh = staffHandLine({ pickupReady: pickupReadyMaterial, openTaskTypes: openTasks.map((t) => t.task_type), openPromises: { pickup: f.pickupPromisedUnfulfilled, estimate: f.estimatePromisedUnfulfilled, confirm: f.confirmationPromisedUnfulfilled } });
    if (sh) customerStateBlockText += `
${sh}`;
    console.log(JSON.stringify({ tag: "brain:staff-hand", conversationId, pickupReady: pickupReadyMaterial, tasks: openTasks.length, chars: sh.length }));
  }
  // 2026-11-14 作業員G（brain_unknowns 920・921「独立系保証会社の送れる物件」「送付済み物件の保証会社名」）: 資料（売上サポの行）にある保証会社を、
  //   保証会社・審査の話の番だけ材料の1行に（guarantor-docs-line.ts・BRAIN_GUARANTOR_DOCS=on・既定 off＝読まない・今と1文字も変わらない）。1会話の軽い読み（30行）
  if (guarantorDocsOn()) {
    try {
      const recentTexts = typedMessages.slice(0, 4).map((mm) => mm.text ?? "");
      if (guarantorDocsAsked(recentTexts)) {
        const { data: gRows } = await supabase.from("property_pickups").select("property_name, room_no, status, sent_at, expired_at, created_at, pdf_text, image_lines")
          .eq("conversation_id", conversationId).in("status", ["sent", "pending"]).order("created_at", { ascending: false }).limit(30);
        const g = guarantorDocsLine((gRows ?? []) as GuarantorDocRow[], { nowMs: Date.now() });
        if (g.line) customerStateBlockText += `\n${g.line}`;
        console.log(JSON.stringify({ tag: "brain:guarantor-docs", conversationId, sent: g.sent, sentNamed: g.sentNamed, ready: g.ready, readyNamed: g.readyNamed, readyIndependent: g.readyIndependent, chars: g.line.length }));
      }
    } catch (e) { console.warn(JSON.stringify({ tag: "brain:guarantor-docs", conversationId, error: String(e).slice(0, 160) })); }
  }
  if (nowFulfillableEnabled() && customerState && !isPostApplyStatus(convStatus)) {
    const nf = nowFulfillableLine({ rooms: customerState.properties, pickupReady: pickupReadyMaterial, nowMs: Date.now() });
    if (nf) { customerStateBlockText += `\n${nf}`; materialMarks.now_fulfillable = nf.length; materialBlocks.push({ key: "now_fulfillable", text: nf, from: "cs" }); }
    console.log(JSON.stringify({ tag: "brain:now-fulfillable", conversationId, chars: nf.length }));
  }
  // 2026-10-29 AIX の統括からの差し戻し（opts.sendBack がある時だけ・決めるのはブレイン）
  // 2026-11-12 作業員16（CHECK_ORDER_GUIDE=on の時だけ・既定 off）: 場面と記録から選んだ竹内さんの型の「確かめる順番となぜ」を材料の1行で（道・次の一手の言葉は入れない・決め直さない）
  let checkOrderGuideRec: { type: string; steps: string[] } | null = null;
  // 2026-11-27 作業員A（#821・統括役「事実だけ・すぐ AIX にするかはブレインが決める」・CHECK_NOW_POSSIBLE_LINE=on の時だけ・既定 off）: 今確かめられるか
  //   （管理会社の営業時間の内か＝time-facts の決まりの値・同じ物件の 物件確認した の結果がもうあるか＝読み済みの aixLogs）。確かめる事が無い番は出さない。印 check_now_possible
  if (!isPostApplyStatus(convStatus)) {
    try {
      const cnp = await import("@/app/lib/check-now-possible");
      if (cnp.checkNowPossibleOn() || (await import("@/app/lib/result-now-ready")).resultNowReadyOn()) { // 2026-12-16 W2（竹内さん e97d7467「営業時間も見る」・RESULT_NOW_READY_LINE 既定 off）: 今すぐ結果を出せるか（営業時間・台帳の候補・資料の空き）を並べる
        const rnr = await (await import("@/app/lib/result-now-ready")).resultNowReadyLineServer({ conversationId, customerText: unrepliedTurn.text ?? "", hour: jstParts().hour }).catch(() => ""); const ln = [cnp.checkNowPossibleOn() ? cnp.checkNowPossibleLine({ customerText: unrepliedTurn.text ?? "", aix: aixLogs as never, nowMs: Date.now(), hour: jstParts().hour }) : "", rnr].filter(Boolean).join("\n");
        if (ln) { customerStateBlockText += `\n${ln}`; materialMarks.check_now_possible = ln.length; if (rnr) materialMarks.result_now_ready = rnr.length; materialBlocks.push({ key: "check_now_possible", text: ln, from: "cs" }); }
      }
    } catch (e) { console.warn("[brain-core] check-now-possible skipped:", e instanceof Error ? e.message : String(e)); }
  }
  if (checkOrderGuideOn() && !isPostApplyStatus(convStatus)) {
    const f = brainLedger.facts;
    const g = checkOrderGuideFor(preBrainCues({
      scene: brainSceneRes?.scene ?? resolveReplyScene({ customerText: unrepliedTurn.text ?? "" }).scene,
      customerText: unrepliedTurn.text ?? "", hasImageOrUrl: !!unrepliedTurn.hasImage || /https?:/.test(unrepliedTurn.text ?? ""),
      pickupPromisedUnfulfilled: !!f.pickupPromisedUnfulfilled, confirmationPromisedUnfulfilled: !!f.confirmationPromisedUnfulfilled, estimatePromisedUnfulfilled: !!f.estimatePromisedUnfulfilled,
      pickupReady: pickupReadyMaterial, firstContact: f.propertiesSentCount === 0 && f.lastStaffEntry == null,
    }));
    if (g) { customerStateBlockText += `\n${g.text}`; checkOrderGuideRec = { type: g.type, steps: g.steps }; materialMarks.check_order_guide = g.text.length; /* 2026-11-27 作業員A（#818）: 届きの印（on で1行を足した番だけ） */ }
    console.log(JSON.stringify({ tag: "brain:check-order-guide", conversationId, type: g?.type ?? null, steps: g?.steps.length ?? 0 }));
  }
  // 2026-11-27 作業員A（#814・竹内さんの決定 11/12 KB 6d457f12 の「まだ答えていない問い・まだ果たしていない約束」）: 前の番までの問いのうち答えになっていない物と、
  //   約束の台帳（promise-read）の果たしていない約束を【まだ答えていない事】の1行に。事実の一覧・決めるのはブレイン。UNANSWERED_ASKS_LINE=on の時だけ（既定 off）・印 unanswered（件数）
  if (conversationId && !isPostApplyStatus(convStatus)) {
    try {
      const ua = await import("@/app/lib/unanswered-asks");
      if (ua.unansweredLineOn()) {
        const pr = await import("@/app/lib/promise-read");
        const turnAtUA = typedMessages[0]?.created_at ? Date.parse(typedMessages[0].created_at) + 1 : Date.now();
        const aixUA = aixLogs.filter((a): a is AixLog & { aix_type: string } => !!a.aix_type);
        const asksUA = ua.unansweredAsks({ msgs: typedMessages, aix: aixUA, nowMs: turnAtUA });
        const promUA = pr.openPromises({ msgs: typedMessages, aix: aixUA, nowMs: turnAtUA, days: 7 }).map((p) => ({ kindJa: pr.PROMISE_READ_KIND_JA[p.kind], sentence: p.sentence, at: p.at, overdue: !p.waiting && p.elapsedH > 24 }));
        const lineUA = ua.unansweredLine(asksUA, promUA);
        const openN = asksUA.filter((a) => a.state === "open").length;
        if (lineUA) { customerStateBlockText += `\n\n【${lineUA}】`; materialMarks.unanswered = openN + promUA.length; materialBlocks.push({ key: "unanswered", text: `【${lineUA}】`, from: "cs" }); }
        console.log(JSON.stringify({ tag: "brain:unanswered", conversationId, asks: asksUA.length, open: openN, promised: asksUA.filter((a) => a.state === "promised").length, promises: promUA.length, chars: lineUA.length }));
      }
    } catch (e) { console.warn(JSON.stringify({ tag: "brain:unanswered", conversationId, error: String(e).slice(0, 160) })); }
  }
  // 2026-11-28 作業員A（#805 の続き・SILENT_SINCE_OURS_LINE・既定 off・段階で読む）: 最後がこちらの通で 24〜48時間返事が無い事実だけ（割合は入れない・何をするかは書かない）・印 silent_since_ours
  try {
    const ss = await import("@/app/lib/silent-since-ours");
    if (ss.silentSinceOursOn()) { const l = ss.silentSinceOursLine(typedMessages, Date.now()); if (l) { customerStateBlockText += `

${l}`; materialMarks.silent_since_ours = l.length; } }
  } catch (e) { console.warn("[brain-core] silent-since-ours skipped:", e instanceof Error ? e.message : String(e)); }
  if (opts?.sendBack) {
    const { sendBackMaterialLine } = await import("@/app/lib/aix-sendback");
    const sbl = sendBackMaterialLine(opts.sendBack, opts.sendBackFirstAix ?? null);
    if (sbl) { customerStateBlockText += `\n\n${sbl}`; console.log(JSON.stringify({ tag: "brain:aix-sendback", conversationId, kind: opts.sendBack.kind, firstAix: opts.sendBackFirstAix ?? null })); }
  }
  // 2026-11-03 読み直しの口（opts.recheck・sendBack と同時には来ない想定。来たら両方の1行を渡す）
  if (opts?.recheck) {
    const rcl = recheckMaterialLine(opts.recheck);
    if (rcl) { customerStateBlockText += `\n\n${rcl}`; console.log(JSON.stringify({ tag: "brain:recheck", conversationId, from: opts.recheck.from, kind: opts.recheck.kind, key: opts.recheck.key ?? null })); }
  }
  // 2026-11-03 ① 次の数手の計画: 前の計画（last_brain_meta が正）を材料に1行（BRAIN_PLAN_AHEAD=on・既定 off）
  const prevPlanAhead = ((opts?.prevMeta as { plan_ahead?: PlanAhead } | undefined)?.plan_ahead ?? null) as PlanAhead | null;
  const prevPlanAheadAt = ((opts?.prevMeta as { plan_ahead_at?: string } | undefined)?.plan_ahead_at ?? null) as string | null;
  if (BRAIN_PLAN_AHEAD_ON) {
    const pl = prevPlanAheadLine(prevPlanAhead, prevPlanAheadAt);
    if (pl) customerStateBlockText += `\n\n${pl}`;
  }
  // 2026-11-03 ③ 材料の時刻と出所・食い違い（決まった計算は候補だけ・どちらを正にするかはブレイン・BRAIN_MATERIAL_PROVENANCE=on・既定 off）
  // 2026-11-03 ④ お客様ごとの事実の帳面（customer-fact-ledger.ts・CUSTOMER_FACT_LEDGER=off 既定／shadow＝作って保存だけ／on＝材料の先頭に1ブロック）。
  //   束ねるのは今もブレインが読んでいる物だけ（DB の追加の読みなし）。保存はサーバーの鍵（鍵が無い時は帳面なし＝今まで通り）
  const factMode = factLedgerMode();
  let factsForConductor: Array<{ kind: string }> = [];
  let factFeedOn = false; // 2026-11-04 帳面を担当に配る段（CUSTOMER_FACT_LEDGER_FEED）が開いた番か＝AIX の統括・相談にも同じ帳面の AIX の分を渡す
  if (factMode !== "off" && !isPostApplyStatus(convStatus)) {
    try {
      const pm = (opts?.prevMeta ?? null) as unknown as Record<string, unknown> | null;
      const facts = buildFactLedger({
        state: customerState ? { stage: customerState.stage, stageLabel: customerState.stageLabel, since: customerState.since, properties: customerState.properties, viewings: customerState.viewings.map((v) => ({ ymd: v.ymd, time: v.time, name: v.name })) } : null,
        // 2026-11-05 作業員3: 果たしたかどうか（fulfilledBy）も渡す＝開いている約束を種類ごとに書く（FACT_LEDGER_OPEN_PROMISE）
        ledger: ledgerFactsFrom(brainLedger.entries), nowMs: Date.now(),
        meta: pm ? { plan_ahead: (pm.plan_ahead ?? null) as { goal?: string; steps?: string[] } | null, plan_ahead_at: (pm.plan_ahead_at ?? null) as string | null, three_layer: (pm.three_layer ?? null) as { worry?: string } | null, emotion: ((pm.ai_summary_json as { emotion?: string } | undefined)?.emotion ?? null), analyzed_msg_ts: (pm.analyzed_msg_ts ?? null) as string | null } : null,
        strategy: opts?.strategy ? { checkpoint_stage: opts.strategy.checkpoint_stage ?? null, strategy_analyzed_at: opts.strategy.strategy_analyzed_at ?? null } : null,
      });
      // 2026-11-13 作業員1（FACT_LEDGER_THREE=on）: 言い直した条件（条件の履歴）・再来（前の回の結果）を帳面に足し、今の一通と照らす印を材料に
      if (factLedgerThreeOn()) {
        try {
          const three: FactThreeInput = {};
          // 2026-11-13 作業員1: お客様のメモの項目をそのまま帳面へ（事情・決める人＝事情、NG で物件を名指しした物＝外した物件）。文の形のメモ（customerMemoNoteFor）とは別の1段
          try {
            const { loadCustomerMemo } = await import("@/app/lib/customer-memo-server");
            const { memoItemsToThree } = await import("@/app/lib/customer-fact-ledger");
            Object.assign(three, memoItemsToThree((await loadCustomerMemo(conversationId)).items));
          } catch { /* メモが読めない時は条件の履歴と前の回だけ */ }
          if (propertyCustomerId) {
            const { data: ch } = await mpf.take<{ data: unknown[] | null }>("condHistory"); // 2026-11-27: 材料の初めに登録した読み
            three.restated = ((ch ?? []) as Array<{ changed_field: string; old_value: string | null; new_value: string | null; created_at: string }>).map((r) => ({ field: r.changed_field, from: r.old_value, to: r.new_value, at: r.created_at }));
          }
          const { data: eps } = await mpf.take<{ data: unknown[] | null }>("dealOutcomes"); // 2026-11-27: 材料の初めに登録した読み
          const epRows = (eps ?? []) as Array<{ episode_no: number; result: string | null; ended_at: string | null; property_name: string | null }>;
          const prev = epRows.find((e, i) => i > 0 && e.result);
          if (prev) three.revisit = { result: prev.result!, endedAt: prev.ended_at, propertyName: prev.property_name };
          facts.push(...factsThree(three));
          const marksLine = turnFactMarksLine(turnFactMarks(unrepliedTurn.text ?? "", three));
          if (marksLine) { customerStateBlockText += `\n\n${marksLine}`; console.log(JSON.stringify({ tag: "brain:fact-three-marks", conversationId, line: marksLine.slice(0, 160) })); }
        } catch (e) { console.warn("[brain-core] fact-three skipped:", e instanceof Error ? e.message : String(e)); }
      }
      factsForConductor = facts;
      // 2026-11-04 ② 帳面を全部の担当に配る（統括役: 判断を上書きしない材料なので YUMA の後すぐ全部へ）。CUSTOMER_FACT_LEDGER_FEED の段（既定 yuma）で判断のブレインの材料の先頭に入れる
      const feedOn = factMode === "on" || await (await import("@/app/lib/rollout")).stageOnNow("CUSTOMER_FACT_LEDGER_FEED", conversationId, { kind: "all" }) /* 2026-11-04 統括役・竹内さん「できたら本番に入れて回していく」: YUMA 段（11/03〜）で落ち・混ざり・伏せ漏れ0 → 全員へ。戻す =off */;
      factFeedOn = feedOn;
      if (feedOn) { const fb = factLedgerBlock(facts, Date.now()); if (fb) customerStateBlockText = fb + "\n\n" + customerStateBlockText; }
      const custTs = typedMessages[0]?.sender === "customer" ? typedMessages[0].created_at : null;
      // 保存はブレインの保存と同じ時に1回の upsert（analyzeAndSaveBrainMeta の flushFactLedger）。ここでは預けるだけ
      const { stashFactLedger } = await import("@/app/lib/customer-fact-ledger-server");
      stashFactLedger(conversationId, { propertyCustomerId, facts, analyzedMsgTs: custTs, builtFrom: { state: customerState?.since ?? null, strategy: opts?.strategy?.strategy_analyzed_at ?? null, meta: (pm?.analyzed_msg_ts ?? null) as string | null } });
      console.log(JSON.stringify({ tag: "brain:fact-ledger", conversationId, mode: factMode, facts: facts.length }));
    } catch (e) { console.warn("[brain-core] fact-ledger skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-03 竹内さんの決定（11/03 夜・KB 1cef1a4e）No.15・17・19・21: 候補の網で材料に1行だけ（決めるのはブレイン・どれも既定 off）
  let decisions1103: string[] = [];
  let nearOpinionNote: string | null = null; // 2026-11-11 作業員4: 入口の意見の1語（meta.near_opinion → digest.nop）
  if (typedMessages[0]?.sender === "customer" && !isPostApplyStatus(convStatus)) {
    try {
      const turnTxt = unrepliedTurn.text ?? "";
      const lastStaffTxt = typedMessages.find((m) => m.sender !== "customer" && !!(m.text ?? "").trim())?.text ?? null;
      const dl = [
        closedThanksNoReplyOn() ? closedThanksLine(turnTxt, lastStaffTxt) : "",
        layoutAskTemporaryOn() ? layoutAskLine(turnTxt) : "",
        farOtherFirstOn() ? farOtherFirstLine(turnTxt) : "",
        ackPositiveApplyOn() ? ackPositiveApplyLine({ turnText: turnTxt, afterViewing: customerState?.stage === "viewed", afterEstimate: !!customerState?.properties.some((p) => p.estimateSent) }) : "",
        guarantorWordingOn() ? guarantorWordingLine(turnTxt) : "",
      ];
      decisions1103 = (["n15", "n17", "n19", "n21", "n20"] as const).filter((_, i) => !!dl[i]);
      if (decisions1103.length) (await import("@/app/lib/aix-commander")).noteDecisions1103(conversationId, decisions1103); // 作業員1の AIX の統括（No.21 の相談のきっかけ）が受け取る
      // 2026-11-23 作業員A（#648 の点検の印・記録だけ）: No.15・17・19 の1行を足した番だけ字数を material_marks.d1103_n15/n17/n19 に（off の時は空文字＝付かない）
      (["n15", "n17", "n19"] as const).forEach((k, i) => { if (dl[i]) materialMarks[`d1103_${k}`] = dl[i].length; });
      if (dl[4]) materialMarks.d1103_n20 = dl[4].length; // 2026-11-29 作業員L（2A）: No.20 保証会社の言い方の1行を足した番だけ
      if (decisions1103.length) { customerStateBlockText += "\n\n" + dl.filter(Boolean).join("\n"); console.log(JSON.stringify({ tag: "brain:decisions-1103", conversationId, hit: decisions1103 })); }
    } catch (e) { console.warn("[brain-core] decisions-1103 skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-06 作業員4（cond-pickup-promise ②・BRAIN_FIRST_COND_PICKUP 既定 off）: 初回の番だけ、条件がそろったかを hearing-form.pickupConditionsReady（1か所・作業員1）で数えて材料の1行に
  if (firstCondPickupOn() && !typedMessages.some((m) => m.sender !== "customer")) {
    try { const r = pickupConditionsReady(pc, typedMessages.filter((m) => m.sender === "customer").map((m) => m.text ?? "")); const fl = firstCondMaterialLine(r); if (fl) { customerStateBlockText += `\n\n${fl}`; console.log(JSON.stringify({ tag: "brain:first-cond", conversationId, ready: r.ready })); } }
    catch (e) { console.warn("[brain-core] first-cond skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-11 作業員4（弱い所 565・568・KB bfb1d47d と竹内さんの土台の数）: こちら側の状態（開いている約束・直前の AIX とピッカー・送った物件）をブレインの材料に1塊。
  //   CONDUCTOR_OUR_SIDE_BRAIN（11/12 朝から既定 off に戻した・=on で入る・q057 の寄り）。決めるのはブレイン（状態を渡すだけ・決まりにしない）
  let ourSideBlockText = "";
  if (typedMessages[0]?.sender === "customer" && !isPostApplyStatus(convStatus)) {
    try {
      const os = await import("@/app/lib/conductor-our-side");
      if (os.ourSideBrainOn()) {
        // maskBrain はこの後で作る（ここでは名前と連絡先だけ先に伏せる）
        ourSideBlockText = maskPII(maskHonorificNames(os.ourSideBlock({ msgs: typedMessages, aix: aixLogs.filter((a): a is AixLog & { aix_type: string } => !!a.aix_type), nowMs: Date.parse(typedMessages[0].created_at) }), [opts?.customerName]));
        if (ourSideBlockText) { customerStateBlockText += "\n\n" + ourSideBlockText; console.log(JSON.stringify({ tag: "brain:our-side", conversationId, chars: ourSideBlockText.length })); }
      }
    } catch (e) { console.warn("[brain-core] our-side skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-07 作業員4（弱い所 270・271・KB dc0d77cf・e786394e）: 入口の意見＝近い竹内さんの番の多数の一手（割合 0.8 以上・5件以上の時だけ）を、
  //   その番の要約と竹内さんの実際の文と1組でブレインの材料に1行（決めるのはブレイン）。CONDUCTOR_NEAR_OPINION=on（既定 off）・2秒まで待つ・無ければ何も足さない
  if (typedMessages[0]?.sender === "customer" && !isPostApplyStatus(convStatus) && conversationId && (await import("@/app/lib/conductor-near-opinion")).nearOpinionOn()) {
    try {
      const { nearOpinionDigest } = await import("@/app/lib/conductor-near-opinion");
      // 11/15 作業員H: 時間切れの時にどの段まで進んだかをログに（nop9o-1 の原因の切り分け・NEAR_OPINION_PARALLEL）
      // 2026-11-27 作業員L: 読み（2秒まで）は材料の初めに登録した物（BRAIN_MATERIAL_PARALLEL=on で先に始める・off は今ここで呼ぶ）。段の記録も同じ入れ物
      const nearTrace = mpNearTrace;
      const r = (await import("@/app/lib/near-map-key")).nearOpinionAtTake(await mpf.take<Awaited<ReturnType<typeof import("@/app/lib/conductor-near-opinion-server").nearOpinionForTurn>> | null>("nearOpinion"), { conversationId, state: customerState, ledger: brainLedger.facts, routeType: routeTypeNow, messages: typedMessages }, nearTrace, { marks: materialMarks }); // 2026-12-28 作業員W2（#1890）: 受け取りで駅と細かい状態の重みで並べ直す（計算だけ・NEAR_MAP_KEY／_RECORD・off は r をそのまま・印 near_map_key は使う段で1行が替わった番だけ部品が書く・この行に ?. ?? を置かない＝flow-budget）
      if (r?.line) customerStateBlockText += `\n\n${r.line}`;
      nearOpinionNote = r === null ? "timeout" : `${nearOpinionDigest(r.op)}|${r.inBand}`;
      console.log(JSON.stringify({ tag: "brain:near-opinion", conversationId, op: nearOpinionDigest(r?.op ?? null), inBand: r?.inBand ?? null, timeout: r === null, end: r === null ? (nearTrace.end ?? "unk") : undefined, stage: r === null ? nearTrace.stage : undefined, stageMs: r === null ? nearTrace.ms : undefined })); // #1789: end＝空の番の先に終えた側
    } catch (e) { console.warn("[brain-core] near-opinion skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-13 作業員5（統括役・主と従と鮮度・S1・S10）: 前回の全体分析（closing_strategy）が、お客様が外した物件・結果を送って済んだ確認・別の物件へ移った前の物件を
  //   指したままの時に「古い所」の1行（CONDUCTOR_TOPIC_STATE=on・既定 off・決まった計算は印だけ＝読みはブレイン）。実例 12196・11865・13898（strategy-freshness.ts）
  if (opts?.strategy?.closing_strategy && typedMessages[0]?.sender === "customer") {
    try {
      const SF = await import("@/app/lib/strategy-freshness");
      if (SF.topicStateOn()) {
        const asc = [...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text ?? "", created_at: m.created_at }));
        const marks = SF.staleStrategyMarks({ cs: opts.strategy.closing_strategy, csAt: opts.strategy.strategy_msg_ts ?? null, messages: asc, knownNames: sentProps.map((p) => p.property_name ?? "").filter(Boolean) });
        const sl = SF.staleStrategyLine(marks);
        materialMarks.topic_state_checked = 1; // 2026-12-25 作業員W2（#992・統括役の決め）: 確かめが動いた番の印（1行を足したかに依らない・連携の地図 read.topic_state が読む・記録だけ）
        if (sl) { customerStateBlockText += `\n\n${sl}`; materialMarks.topic_state = marks.length; materialBlocks.push({ key: "topic_state", text: sl, from: "cs" }); }
        console.log(JSON.stringify({ tag: "brain:strategy-stale", conversationId, marks: marks.map((m) => `${m.kind}:${m.name ?? "-"}`) }));
      }
    } catch (e) { console.warn("[brain-core] strategy-stale skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-04 入口の統括の最初の読み（Sonnet・作り置き・5番に1番は DeepSeek でも読んで比べる・CONDUCTOR_INTAKE: 既定は stage=yuma（YUMA・テスト用の会話だけ）・_STAGE=pct:N|all で広げる・=off で止める・読んだ結果は記録だけ）。
  //   ブレインの呼び出しと同時に流し（待たせない）、返す前に最大4秒だけ待つ。判断・文は変えない
  let intakeP: Promise<import("@/app/lib/conductor-intake-server").IntakeRun | null> | null = null;
  let intakeStartMs: number | null = null; // #749: 入口を始めた時刻（関数の始めから）
  // 2026-11-21 作業員L（KB 56691196・CONDUCTOR_LESSONS・既定 shadow）: 入口の統括が読んだ近い場面の学び（記録と最終の印に使う）
  let lessonsRec: import("@/app/lib/conductor-lessons").LessonRow[] | null = null;
  // 2026-11-23 作業員L（台帳 #659）: 入口の統括の材料に渡した期日超えの約束（記録の op に使う・次の番は読まない）
  let overduePromisesUsed: import("@/app/lib/promise-drop-watch").OverduePromise[] | null = null;
  let overdueNowRec: { nTurn: number | null; nNow: number; gapH: number } | null = null; // 2026-11-25 作業員L（#664 ④・OVERDUE_NOW_CLOCK=shadow）: 読み終わっていれば meta と digest に残す
  // 返す前に最大4秒だけ待つ（待ち始めは meta を組む時・conductor_intake と conductor_focus で同じ待ちを使う）
  let intakeDoneMemo: Promise<import("@/app/lib/conductor-intake-server").IntakeRun | null> | null = null;
  const intakeDoneGet = () => (intakeP ? (intakeDoneMemo ??= Promise.race([intakeP, new Promise<null>((r) => setTimeout(() => r(null), 4_000))])) : null);
  if ((conductorIntakeMode() === "shadow" || await (await import("@/app/lib/rollout")).stageOnNow("CONDUCTOR_INTAKE", conversationId, { kind: "all" } /* 2026-11-04 統括役（竹内さん「前倒し」）: yuma → all（記録だけ・判断も文も変えない・約 $9/日）。戻す: CONDUCTOR_INTAKE_STAGE=yuma か CONDUCTOR_INTAKE=off */)) && typedMessages[0]?.sender === "customer" && !isPostApplyStatus(convStatus) && conversationId) {
    const lastStaffTxt = typedMessages.find((m) => m.sender !== "customer" && !!(m.text ?? "").trim())?.text ?? null;
    const pmForCarry = (opts?.prevMeta ?? null) as unknown as { conductor_meta?: import("@/app/lib/conductor-meta").ConductorMeta } | null;
    intakeStartMs = Date.now() - coreT0;
    intakeP = import("@/app/lib/conductor-intake-server").then(async ({ runConductorIntake }) => {
      // 2026-11-21 作業員L（統括役の注意）: 学びの読み（埋め込み＋RPC・最大1.5秒）は入口の他の読みと並べて先に始める（carryLine は順に待つ＝直列で延ばさない）
      const lessonsP: Promise<{ mode: string; rows: import("@/app/lib/conductor-lessons").LessonRow[] } | null> = (async () => { try { const cl = await import("@/app/lib/conductor-lessons"); const mode = cl.conductorLessonsMode(); if (mode === "off") return null; const { loadConductorLessonsWithin } = await import("@/app/lib/conductor-lessons-server"); const lastStaffMsg = typedMessages.find((mm) => mm.sender !== "customer"); return { mode, rows: await loadConductorLessonsWithin(supabase, { conversationId, customerTurn: unrepliedTurn.text ?? "", stage: convStatus ?? null, lastStaffKind: lastStaffMsg ? (lastStaffMsg.is_aix_generated ? "AIX" : "返信") : null }) }; } catch { return null; } })();
      // 2026-11-05 作業員5（KB P0 575a7cd5 ④）: CONDUCTOR_FOCUS=shadow の時だけ、竹内さんの近い過去の番の重点を先に引いて入口の統括に添える（1.5秒まで・無ければ添えない）
      let nearFocus: import("@/app/lib/conductor-focus").NearFocus | null = null;
      const { conductorFocusMode } = await import("@/app/lib/conductor-focus");
      const turnAt0 = typedMessages[0]?.created_at ?? null;
      if (conductorFocusMode() !== "off" && turnAt0) {
        const { liveNearTurns } = await import("@/app/lib/conductor-focus-server");
        const near = await Promise.race([liveNearTurns(supabase, { conversationId, propertyCustomerId: propertyCustomerId ?? null, turnAt: turnAt0, scene: resolveReplyScene({ customerText: unrepliedTurn.text ?? "" }).scene, customerTurn: unrepliedTurn.text ?? "" }), new Promise<null>((r) => setTimeout(() => r(null), 1_500))]).catch(() => null);
        nearFocus = near?.near ?? null;
      }
      try { const cf = await import("@/app/lib/conductor-focus"); if (cf.conductorFocusMode() !== "off" && cf.focusGuardOn()) materialMarks.focus_guard = 1; } catch { /* 印だけ */ } // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）（決まりが入口の統括の指示文に入った番・全部の番に同じ文＝効きは答えの比べ）
      // 2026-12-01 作業員D（台帳 #878・関係の地図を統括へ・RELATION_PROMISE_LINE／RELATION_REPLY_SPEED_LINE／RELATION_DEEP_LINE／RELATION_EFFECT_LINE・4本とも既定 off・段階で読む）:
      //   約束の数＝こちら側の状態の「開いている約束」の行に足す（conductor.our_side）・返事の速さ／深い質問＋催促／手の後の反応＝入口の統括の材料の1行（conductor.focus）。
      //   事実だけ（重みは #878 ③）。申込以降は出さない。駅の絞りは relation-wire の RELATION_STATIONS（今は全部の番・12/01 夜の A の数を見て差し替える）
      const relW = await (async () => { try {
        if (!turnAt0 || isPostApplyStatus(convStatus)) return null;
        const rw = await import("@/app/lib/relation-wire");
        const want = rw.RELATION_PARTS.filter((p) => rw.relationOn(p));
        const moreOn = (await import("@/app/lib/relation-meters-more")).relationMoreOn(); if (!want.length && !moreOn) return null; // 2026-12-15 作業員W4（#878 ①③⑤・RELATION_MORE_LINE 既定 off）
        const station = rw.RELATION_PARTS.some((p) => rw.RELATION_STATIONS[p]) ? (await import("@/app/lib/apply-route-map")).resolveRouteNode({ stage: customerState?.stage ?? null, searching: customerState?.searching ?? null, ledger: brainLedger.facts, routeType: routeTypeNow ?? null }).node : null;
        const ourSideOn = (await import("@/app/lib/conductor-our-side")).conductorOurSideOn();
        const on = Object.fromEntries(rw.RELATION_PARTS.map((p) => [p, want.includes(p) && rw.relationStationAllowed(p, station) && (p !== "promise" || ourSideOn)])) as Record<import("@/app/lib/relation-wire").RelationPart, boolean>;
        const w = rw.relationWireOf({ entries: brainLedger.entries, msgs: typedMessages.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at })), nowMs: Date.parse(turnAt0), on }); if (moreOn) { const ml = (await import("@/app/lib/relation-meters-more")).relationMoreFromTurn({ node: (await import("@/app/lib/apply-route-map")).resolveRouteNode({ stage: customerState?.stage ?? null, searching: customerState?.searching ?? null, ledger: brainLedger.facts, routeType: routeTypeNow ?? null }).node, msgs: typedMessages.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at })), applyLevel: applyReadiness?.level ?? null, viewedAt: brainLedger.facts.viewingDone?.thankedAt ?? null, aixLogs, status: convStatus ?? null, nowMs: Date.parse(turnAt0) }, materialMarks); if (ml) w.focusLine = [w.focusLine, ml].filter(Boolean).join(" "); } // 2026-12-15 作業員W4（#878・関係の地図の ①進み ③温度 ⑤見込みを focusLine の後ろへ・統括役の決め）
        for (const [k, v] of Object.entries(w.marks)) if (v) materialMarks[k] = v;
        console.log(JSON.stringify({ tag: "brain:relation-wire", conversationId, on: want, station, marks: w.marks }));
        return w;
      } catch (e) { console.warn("[brain-core] relation-wire skipped:", e instanceof Error ? e.message : String(e)); return null; } })();
      return runConductorIntake({
        conversationId, turnAt: turnAt0, customerTurn: unrepliedTurn.text ?? "", lastStaff: lastStaffTxt,
        // 2026-11-11 作業員4（弱い所 565・568・KB P1 bfb1d47d）: CONDUCTOR_OUR_SIDE=on（既定 off）の時だけ、こちら側の状態（開いている約束・直前の AIX とピッカー・送った物件）を先頭に
        ledgerBlock: [
          (await import("@/app/lib/conductor-our-side")).conductorOurSideOn() && turnAt0
            ? (await import("@/app/lib/conductor-our-side")).ourSideBlock({ msgs: typedMessages, aix: aixLogs.filter((a): a is AixLog & { aix_type: string } => !!a.aix_type), nowMs: Date.parse(turnAt0), ...(relW?.promiseTally ? { promiseTally: relW.promiseTally } : {}) })
            : "",
          factsForConductor.length ? factLedgerBlock(factsForConductor as unknown as Parameters<typeof factLedgerBlock>[0], Date.now()) : "",
        ].filter(Boolean).join("\n\n"),
        // 2026-11-12 作業員4（CONDUCTOR_INTAKE_STAFF_REFRESH・既定 off・LLM なし）: 前のお客様の番の後にこちらがした事（AIX・約束・前の読みのやる事が果たされたか）を「前の番」の行に足す
        carryLine: [carryQueryLine(pmForCarry?.conductor_meta ?? null),
          // 2026-11-25 作業員A（#687 ③・CONDUCTOR_INTAKE_ROUTE=on の時だけ・既定 off）: 入口の統括に地図の駅（決まった計算）を1行。申込以降は出さない
          await (async () => { try { const am = await import("@/app/lib/apply-route-map"); if (!am.conductorIntakeRouteOn() || isPostApplyStatus(convStatus)) return ""; const nd = am.resolveRouteNode({ stage: customerState?.stage ?? null, searching: customerState?.searching ?? null, ledger: brainLedger.facts, routeType: routeTypeNow ?? null }).node; const ln = am.intakeRouteLine(nd); if (ln) console.log(JSON.stringify({ tag: "brain:intake-route", conversationId, node: nd })); return ln; } catch { return ""; } })(),
          // 2026-11-26 作業員L（#728 ③・CONDUCTOR_DEAL_FLOW_LINE=on の時だけ・既定 off）: 成約データの駅からの申込到達率と申込に届いた件の次の段（決まった数・日数は A の station_state）
          // 2026-11-26 作業員L（連携の一覧の3位「見積書ツール → 統括の入口」・CONDUCTOR_INTAKE_ESTIMATE=on の時だけ・既定 off）: 一番新しい見積の 送った日・合計・割引・見積の後の反応か「まだ返事なし（N日）」の1行。
          //   値は BRAIN_ESTIMATE_DISCOUNT・REACTION と同じ（estimate_records の discount_yen・estimateReactionLine）。控えの行 intake_estimate（MATERIAL_PRIORITY・受け持ち表）。申込以降は出さない
          await (async () => { try { const erb = await import("@/app/lib/estimate-records-block"); if (!erb.conductorIntakeEstimateOn() || isPostApplyStatus(convStatus)) return ""; const { data: er } = await Promise.race([supabase.from("estimate_records").select(`property_name, room_no, initial_cost_yen, discount_yen, created_at${erb.estimateItemsOn() ? ", cost_items, items_source" : ""}`).eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(5), new Promise<{ data: null }>((r) => setTimeout(() => r({ data: null }), 1_500))]); const ln = erb.intakeEstimateLine((er ?? []) as never, typedMessages as never, turnAt0 ? Date.parse(turnAt0) : Date.now()); if (ln) { materialMarks.intake_estimate = ln.length; materialBlocks.push({ key: "intake_estimate", text: ln, from: "intake" }); } return ln; } catch { return ""; } })(),
          await (async () => { try { const df = await import("@/app/lib/deal-flow-line"); if (!df.conductorDealFlowLineOn() || isPostApplyStatus(convStatus)) return ""; const am = await import("@/app/lib/apply-route-map"); const nd = am.resolveRouteNode({ stage: customerState?.stage ?? null, searching: customerState?.searching ?? null, ledger: brainLedger.facts, routeType: routeTypeNow ?? null }).node; const dl = df.dealFlowIntakeLine(nd); if (dl) materialMarks.deal_flow_intake = dl.length; /* 2026-11-28 作業員L（#728 試験の前の印・足した番だけ） */ return dl; } catch { return ""; } })(),
          await (async () => { try { const os = await import("@/app/lib/conductor-our-side"); if (!os.intakeStaffRefreshOn() || !turnAt0) return ""; const prevTodos = ((opts?.prevMeta as { conductor_intake?: { answer?: { todos?: Array<{ kind?: string; what?: string }> } | null } } | null | undefined)?.conductor_intake?.answer?.todos) ?? null; const ssl = os.staffSinceLine({ msgs: typedMessages, aix: aixLogs.filter((a): a is AixLog & { aix_type: string } => !!a.aix_type), nowMs: Date.parse(turnAt0) + 1, prevTodos }); if (ssl) materialMarks.intake_staff_refresh = ssl.length; /* 2026-11-27 作業員L（印・on で1行を足した番だけ） */ return ssl; } catch { return ""; } })(),
          // 2026-11-12 作業員4（竹内さん「こちらから送った部分と相手が送ってきた部分を照らし合わせられるように」）: ここ数番の照らし合わせの残り（事実だけ・既定 off CONDUCTOR_EXCHANGE_LEDGER=on）
          // 2026-12-02 作業員A（AIX の連携の地図の⑤-1・AIX_LINK_TO_INTAKE・既定 off）: この場面で竹内さんが AIX で動いた割合と外れやすい段（静的な表・事実の1行）
          await (async () => { try { const al = await import("@/app/lib/aix-link-intake"); if (!al.aixLinkIntakeOn()) return ""; const ln = al.aixLinkIntakeLine(al.aixLinkIntakeRowOf(resolveReplyScene({ customerText: unrepliedTurn.text ?? "" }).scene)); if (ln) materialMarks.aix_link_intake = ln.length; return ln; } catch { return ""; } })(),
          await (async () => { try { const el = await import("@/app/lib/exchange-ledger"); if (!el.exchangeLedgerOn()) return ""; const line = el.exchangeLedgerLine(el.buildExchangeLedger({ msgs: typedMessages, aix: aixLogs.filter((a): a is AixLog & { aix_type: string } => !!a.aix_type), nowMs: turnAt0 ? Date.parse(turnAt0) + 1 : Date.now() })); if (line) { materialMarks.exchange_intake = line.length; /* 2026-11-27 作業員A: 届きの印（CONDUCTOR_EXCHANGE_LEDGER で入口に1行を渡した番） */ console.log(JSON.stringify({ tag: "brain:exchange-ledger", conversationId, where: "intake", len: line.length })); } return line; } catch { return ""; } })(),
          // 2026-11-21 作業員N（信頼の土台 #55 B1・作業員L の #435 と同じ線）: 期限を過ぎて果たしていないこちらの約束（事実だけ・既定 off CONDUCTOR_OVERDUE_PROMISES=on・1会話分の読みを最大1.5秒待つ）
          await (async () => { try { const co = await import("@/app/lib/conductor-overdue-promises"); if (!co.conductorOverduePromisesOn()) return ""; const pd = await import("@/app/lib/promise-drop-watch-server"); const clk = co.overdueReadClock({ turnAt: turnAt0, nowMs: Date.now() }); /* 2026-11-25 作業員L（#664 ④）: OVERDUE_NOW_CLOCK=on で「今」を本当の今に・待ちを 4秒に（既定 off＝今まで通り） */ const list = await Promise.race([pd.overduePromisesFor(supabase, conversationId, clk.nowMs), new Promise<null>((r) => setTimeout(() => r(null), clk.timeoutMs))]); if (clk.shadowNowMs != null) { const nTurn = list ? list.length : null; const sNow = clk.shadowNowMs; void pd.overduePromisesFor(supabase, conversationId, sNow).then((l2) => { overdueNowRec = { nTurn, nNow: l2.length, gapH: Math.round((sNow - clk.nowMs) / 36e5) }; console.log(JSON.stringify({ tag: "brain:overdue-promises-now", conversationId, ...overdueNowRec })); }).catch(() => {}); } if (list) overduePromisesUsed = list; /* 2026-12-02 作業員L（遅れの照らし・週末）: 期限の言葉が無い約束を営業日で数える（PROMISE_DUE_BUSINESS_DAYS）が on で期日超えの材料を読んだ番 */ if (list) { const pdl = await import("@/app/lib/promise-deadline"); if (pdl.promiseDueBusinessDaysOn()) materialMarks.overdue_business_days = 1; if ((await import("@/app/lib/promise-due")).promiseDueWeekWordsOn()) materialMarks.overdue_week_words = 1; /* 2026-12-04 作業員L 2代目（#952・PROMISE_DUE_WEEK_WORDS）: on で期日超えの約束の材料を読んだ番 */ } if (list && list.length) { /* 2026-11-28 作業員L（#856・#669 の試験の前の印）: 判定を変えるスイッチが on で、その種類の約束が期日超えの材料に入った番だけ */ const pdw = await import("@/app/lib/promise-drop-watch"); const nChk = list.filter((p) => p.kind === "check").length, nCv = list.filter((p) => p.kind === "callback" || p.kind === "viewing_slot").length; if (nChk && pdw.promiseCheckNoSentCloseOn()) materialMarks.overdue_check_strict = nChk; if (nCv && pdw.promiseCallViewFulfilOn()) materialMarks.overdue_call_view = nCv; { const nPk = list.filter((p) => p.kind === "pickup").length; if (nPk && pdw.promisePickupNoCheckCloseOn()) materialMarks.overdue_pickup_strict = nPk; } /* 2026-12-02 作業員L 2代目（#78） */ } const line = list ? co.overduePromisesLine(list) : ""; console.log(JSON.stringify({ tag: "brain:overdue-promises", conversationId, n: list ? list.length : null, timedOut: !list, clock: clk.by })); co.markOverdueTimeout(materialMarks, list); /* 2026-12-23 作業員W2（#1481 ③）: 切れた番の印（記録だけ） */ return line; } catch { return ""; } })(),
          // 2026-11-21 作業員L（KB 56691196「試験と連動して統括を鍛える」・統括役の決め）: 場面と近さで当たった学び（型・竹内さんの一手・なぜ）を最大3行。
          //   CONDUCTOR_LESSONS=shadow（既定）は読んで記録だけ（材料に渡さない）・on は入口の統括の材料に・off は読まない。試験の問題の元の会話は外す（conductor-lessons-server）
          // 2026-11-23 作業員L（統括役の決め B）: shadow（記録だけ）は待たない＝読み終わった物だけ後で記録（meta を組む時に読み終わっていれば残る・遅れ0）。on と試験は今まで通り待つ
          await (async () => { try { const cl = await import("@/app/lib/conductor-lessons"); if (cl.conductorLessonsMode() !== "on" && cl.lessonsShadowNoWait()) { void lessonsP.then((got) => { if (!got) return; lessonsRec = got.rows; console.log(JSON.stringify({ tag: "brain:conductor-lessons", conversationId, mode: got.mode, nowait: true, ids: cl.lessonsDigest(got.rows) })); }).catch(() => {}); return ""; } const got = await lessonsP; if (!got) return ""; const { mode, rows } = got; lessonsRec = rows; console.log(JSON.stringify({ tag: "brain:conductor-lessons", conversationId, mode, ids: cl.lessonsDigest(rows) })); return mode === "on" ? cl.lessonsMaterialLine(rows) : ""; } catch { return ""; } })(),
          relW?.focusLine ?? "" /* 2026-12-01 作業員D（#878 ②③④・RELATION_*_LINE＝既定 off）: 関係の数の事実の1行（重点の材料） */].filter(Boolean).join("／"), ruleMeta: "", nearFocus,
      });
    }).catch(() => null);
  }
  // 2026-11-07 作業員5（統括役・段取りの段2・KB P0 575a7cd5）: CONDUCTOR_FOCUS_TO_BRAIN（11/10 から既定で内覧の場面だけ・=off で止める）の時、入口の統括の重点をブレインの材料に1行（入口を最大4秒待つ・同じ待ちを meta と共有）。
  //   CONDUCTOR_FOCUS_ON_SCENES で場面を絞る。読めない・遅い時は何も足さない＝今まで通り
  if (intakeP && typedMessages[0]?.sender === "customer") {
    try {
      const { focusOnForScene, focusBrainLine, focusWideOnForScene, ackKeepFocusOn, ackKeepFocusOf } = await import("@/app/lib/conductor-focus");
      const sceneNow = resolveReplyScene({ customerText: unrepliedTurn.text ?? "" }).scene;
      const baseOn = focusOnForScene(sceneNow), wideOn = !baseOn && focusWideOnForScene(sceneNow), ackKeepSw = ackKeepFocusOn();
      if (baseOn || wideOn || ackKeepSw) {
        let fr = (await intakeDoneGet())?.answer?.focus_read ?? null;
        // 2026-12-01 作業員A（CONDUCTOR_ACK_KEEP_FOCUS・既定 off）: 了承だけの番で確認の約束が開いている時・探す約束が開いていて送れる候補がある時（pickupReadyMaterial・竹内さんの決め 11/26）の relation を promise_keep に読み直す（ブレインに渡す1行だけ・入口の記録は変えない）
        const keep = ackKeepSw && fr ? ackKeepFocusOf({ focus: fr.focus, ackOnly: !unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? ""), checkOpen: brainLedger.facts.confirmationPromisedUnfulfilled, pickupOpen: brainLedger.facts.pickupPromisedUnfulfilled || pickupPromisedOpenNow === true, pickupReady: pickupReadyMaterial }) : null;
        if (keep && fr) { fr = { ...fr, focus: keep, background: `了承だけの番・${brainLedger.facts.confirmationPromisedUnfulfilled ? "確認の約束が開いていて未報告" : "探す約束が開いていて送れる候補がある"}${fr.background ? `（入口の読み: ${fr.background}）` : ""}` }; materialMarks.focus_ack_keep = 1; }
        const fl = baseOn || wideOn || keep ? focusBrainLine(fr) : "";
        if (fl) customerStateBlockText += `\n\n${fl}`;
        if (fl && wideOn) materialMarks.focus_brain_wide = 1; // 2026-12-01 作業員A（CONDUCTOR_FOCUS_TO_BRAIN_WIDE の印・広げた場面で1行を足した番だけ）
        console.log(JSON.stringify({ tag: "brain:focus-on", conversationId, scene: sceneNow, focus: fr?.focus ?? null, added: !!fl, wide: wideOn || undefined, ackKeep: !!keep || undefined }));
      }
    } catch (e) { console.warn("[brain-core] focus-on skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-03 ③ 会話の流れの合図（flow-signals.ts・決まった計算は候補だけ・読むのはブレイン・BRAIN_FLOW_SIGNALS=on・既定 off）
  let flowSignalsRec: FlowSignals | null = null;
  if (flowSignalsOn() && typedMessages[0]?.sender === "customer") {
    try {
      flowSignalsRec = detectFlowSignals({ messages: typedMessages, rooms: customerState?.properties ?? [] });
      const fl = flowSignalsLine(flowSignalsRec);
      if (fl) customerStateBlockText += `\n\n${fl}`;
      console.log(JSON.stringify({ tag: "brain:flow-signals", conversationId, fs: flowSignalsRec.kinds }));
    } catch (e) { console.warn("[brain-core] flow-signals skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-15 作業員L（竹内さん「時系列の部分も具体的に強化」「カレンダーから予定もちゃんと把握する　時間がある予定は内覧予定」・BRAIN_SITUATION_TIMELINE・既定 off）:
  //   お客様の時の言葉を言った日を基準に絶対の日付に直した値と、カレンダーの予定（時刻がある＝内覧・終日＝約束と連絡）を【時系列の帳面】に。読み方は situation-timeline.ts の1か所
  let situationTimelineRec: import("@/app/lib/situation-timeline").TimelineRecord | null = null;
  try {
    const stl = await import("@/app/lib/situation-timeline");
    if (stl.situationTimelineOn() && conversationId) {
      // 2026-11-22 作業員L（台帳 #590）: TIMELINE_VIEWING_HOLD=on の時だけ notes（時間確保の印）も読む
      const { data: cal } = await supabase.from("calendar_events").select(stl.timelineViewingHoldOn() ? "title, event_type, start_at, end_at, all_day, is_done, notes" : "title, event_type, start_at, end_at, all_day, is_done").eq("conversation_id", conversationId).gte("start_at", new Date(Date.now() - 60 * 86_400_000).toISOString()).order("start_at", { ascending: false }).limit(40); // 2026-11-21 作業員L（台帳 #289）: 古い順で40件に切ると、40件を超えた会話は先の予定（これからの内覧・連絡日）が落ちる。新しい順で取る（buildTimeline が時刻で並べ直す）。60日で40件ちょうどの会話が1つある
      let custMsgs = typedMessages.filter((mm) => mm.sender === "customer").slice(0, 40).reverse().map((mm) => ({ text: mm.text, atMs: Date.parse(mm.created_at) })).filter((x) => Number.isFinite(x.atMs));
      // 2026-11-21 作業員L（SITUATION_TIMELINE_WIDE・既定 off）: 窓の外で言った時の言葉（入居の時期など）も帳面に（お客様の発言 40通を1回読む・失敗は今の窓のまま）
      if (stl.situationTimelineWideOn()) {
        try {
          const { data: wide } = await supabase.from("messages").select("text, created_at").eq("conversation_id", conversationId).eq("sender", "customer").order("created_at", { ascending: false }).limit(40);
          const w = ((wide ?? []) as Array<{ text: string | null; created_at: string }>).reverse().map((mm) => ({ text: mm.text, atMs: Date.parse(mm.created_at) })).filter((x) => Number.isFinite(x.atMs));
          // 2026-11-29 作業員L（2A・試験の前の印）: 窓の外まで読んで増えた番だけ、増えた通の数
          if (w.length > custMsgs.length) { materialMarks.timeline_wide = w.length - custMsgs.length; custMsgs = w; }
        } catch { /* 今の窓のまま */ }
      }
      situationTimelineRec = stl.buildTimeline({ customerMsgs: custMsgs, calendar: (cal ?? []) as never, nowMs: Date.now() });
      // 2026-11-23 作業員L（台帳 #649）: TIMELINE_PROMISES_FROM_FACTS=on（既定 off）の時だけ、カレンダーに行の無い行動台帳の開いている約束も帳面に（同じ種類の2件目が落ちていた）
      if (stl.timelinePromisesFromFactsOn()) situationTimelineRec = stl.addFactPromises(situationTimelineRec, stl.openFactPromises((recordedFacts ?? []) as never));
      const tb = stl.timelineBlock(situationTimelineRec, Date.now());
      if (tb) customerStateBlockText += tb;
      console.log(JSON.stringify({ tag: "brain:situation-timeline", conversationId, words: situationTimelineRec.words.length, viewings: situationTimelineRec.viewings.length, promises: situationTimelineRec.promises.length }));
    }
  } catch (e) { console.warn("[brain-core] situation-timeline skipped:", e instanceof Error ? e.message : String(e)); }
  // 2026-12-09 作業員C（#808 時間の地図・TIME_MAP_RECORD 既定 off・記録だけ・ブレインの材料は変えない）: 入居・内覧・約束・営業日の予定の並びを見張りの番 materials.brain.time_map に（中身は time-map-record-server・この関数の本体が型の解析の上限なので1行）
  customerStateBlockText += noteTimeMapTurn({ hasPrev: !!customerStateBlockText, marks: materialMarks, blocks: materialBlocks, ledger: brainLedgerInput, conversationId, postApply: isPostApplyStatus(convStatus), moveInTime: (pc as { move_in_time?: string | null } | null)?.move_in_time ?? null, msgs: typedMessages, upcomingViewing: customerState?.upcomingViewing ?? null, timeline: situationTimelineRec, overdue: overduePromisesUsed });
  let materialConflictsRec: MaterialConflicts | null = null;
  if (BRAIN_MATERIAL_PROVENANCE_ON && opts?.strategy) {
    try {
      materialConflictsRec = detectMaterialConflicts({
        strategyStage: opts.strategy.checkpoint_stage ?? null, strategyAt: opts.strategy.strategy_analyzed_at ?? null, strategyNextStep: opts.strategy.next_steps?.[0] ?? null,
        stateStage: customerState?.stage ?? null, stateStageLabel: customerState?.stageLabel ?? null,
        rooms: customerState?.properties ?? [], nowMs: Date.now(),
      });
      if (materialConflictsRec.line) customerStateBlockText += `\n\n${materialConflictsRec.line}`;
      console.log(JSON.stringify({ tag: "brain:material-provenance", conversationId, cf: materialConflictsRec.kinds, ageH: materialConflictsRec.strategyAgeH }));
    } catch (e) { console.warn("[brain-core] material-provenance skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-10-29 統括の③深さ（brain-depth.ts）: 第1段は記録だけ（判断・費用は変えない）。数えてから軽い番の引き継ぎを入れる
  let depthRec: { depth: import("@/app/lib/brain-depth").BrainDepth; reason: string; v2?: true; gate?: import("@/app/lib/brain-depth").DepthGateRecord; cost?: import("@/app/lib/brain-depth").DepthCostRecord } | null = null;
  if (typedMessages[0]?.sender === "customer") {
    try {
      const tTxt = unrepliedTurn.text ?? "";
      const stampOnly = (unrepliedTurn.hasImage && !tTxt.trim()) || /^\s*\[(?:スタンプ|画像)\]\s*$/.test(tTxt);
      const lastStaff = typedMessages.find((m) => m.sender !== "customer" && !!(m.text ?? "").trim())?.text ?? "";
      let k = 0; while (k < typedMessages.length && typedMessages[k].sender === "customer") k++;
      const prevCust = typedMessages.slice(k).find((m) => m.sender === "customer");
      const gapHours = prevCust ? (Date.parse(typedMessages[0].created_at) - Date.parse(prevCust.created_at)) / 3_600_000 : null;
      const dep = decideBrainDepth({
        turnText: tTxt, stampOnly, ackOnly: !unrepliedTurn.hasImage && isAckOnlyTurn(tTxt),
        closedBefore: /ご検討|何卒よろしく|出次第|お待ちしており|ご連絡お待ち/.test(lastStaff), pickupReady: pickupReadyMaterial,
        openPromises: brainLedger.entries.filter((e) => e.status === "promised" && e.fulfilledBy == null).length, gapHours,
        // 2026-11-13 作業員5（BRAIN_DEPTH_V2・記録だけ）: 今の連投が指す物の数。作業員16 の ref_resolve（REF_RESOLVE=on|shadow）がある時はその refCount（解けた物件＋解けなかった指す言葉）・
        //   無い時は送った物件の名前の一致で数える（前の形）・持ち込み
        refCount: refResolveRec ? refResolveRec.refCount : (() => { const nt = tTxt.normalize("NFKC").replace(/\s+/g, ""); return new Set(sentProps.map((p) => (p.property_name ?? "").normalize("NFKC").replace(/\s+/g, "")).filter((n) => n.length >= 3 && (nt.includes(n) || nt.includes(n.slice(0, 6))))).size; })(),
        brought: /https?:\/\/|suumo|homes\.co|athome|chintai\.net/i.test(tTxt) || /【物件の(?:画面|写真)/.test(tTxt),
      });
      // 2026-11-13 作業員5（BRAIN_DEPTH_V2=on・記録だけ）: 深い時だけ動かす物（今は深さに関係なく動く物のうち深くない番で止まる物＝skip）を残す
      const gate = brainDepthV2On() ? depthGateRecord(dep.depth, { material_fetch: materialFetchOn(), reading_candidates: BRAIN_READ_CANDIDATES_ON || BRAIN_READ_CANDIDATES_SHADOW, deep_check: brainDeepCheckEnabled() && !isPostApplyStatus(convStatus) }) : undefined;
      depthRec = gate ? { ...dep, v2: true, gate } : dep;
      console.log(JSON.stringify({ tag: "brain:depth", conversationId, depth: dep.depth, reason: dep.reason, ...(gate ? { v2: true, run: gate.run, skip: gate.skip } : {}) }));
    } catch (e) { console.warn("[brain-core] depth skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-10-28 竹内さんの決定（送った事を根本から理解する）・統括の設計図 ①拾う: お客様の今の発言が「どの送った事への反応か」を結び付け、
  //   その項目の中身（送った物件・見積・確認の結果・説明した事・断った事）を事実だけ1行で渡す（どう返すかはブレイン）。SENT_LEDGER_BIND=on（既定 off）
  if (sentLedgerBindEnabled() && typedMessages[0]?.sender === "customer" && !isPostApplyStatus(convStatus)) {
    try {
      const turnMsgs: typeof typedMessages = [];
      for (const m of typedMessages) { if (m.sender !== "customer") break; turnMsgs.push(m); }
      const quotedMsg = turnMsgs.find((m) => !!m.quoted_message_id);
      const quotedId = quotedMsg?.quoted_message_id ?? null;
      const quotedText = quotedId ? (quotedPropertyLabel.get(quotedId) ?? msgByLmid.get(quotedId)?.text ?? null) : null;
      const staffItems = typedMessages.filter((m) => m.sender !== "customer" && !!(m.text ?? "").trim()).slice(0, 30)
        .flatMap((m) => explainedItemsOf(m.text ?? "", m.created_at, m.line_message_id));
      const bind = bindReaction({ customerText: unrepliedTurn.text ?? "", quotedText, quotedMessageId: quotedId, items: [...itemsFromLedger(brainLedger.entries), ...staffItems], nowMs: Date.now() });
      const line = bindMaterialLine(bind, Date.now());
      console.log(JSON.stringify({ tag: "brain:sent-bind", conversationId, by: bind?.by ?? null, kind: bind?.item.kind ?? null, others: bind?.others ?? 0, items: staffItems.length }));
      if (line) customerStateBlockText += `\n\n${line}`;
    } catch (e) { console.warn("[brain-core] sent-bind skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-10-08 お金の時期の逆算の A/B（customer-memo-server が payment-timing で作る・B の時は下で申込へを外す）
  let paymentPlan: (import("@/app/lib/payment-timing").ApplyPlan & { core: string }) | null = null;
  // 2026-10-13 P0「判断はすべてブレイン基準」: 確認事項の候補（request-ledger の網）と、ブレインが読んだ最後の通の時刻（出力の request_status に使う）
  let requestCands: import("@/app/lib/request-ledger").RequestCandidate[] = [];
  let requestStatusAt = "";
  // 2026-10-08 把握「お客様の事情」（予定・〇日以降・遠方・時期の事情・同行者・体調／customer-circumstances.ts・決定論・言った日と鮮度つき・場面で要る物だけ）。CUSTOMER_CIRCUMSTANCES=off で止まる
  if (!isPostApplyStatus(convStatus)) {
    try {
      const { extractCircumstances, validCircumstances, buildCircumstancesNote } = await import("@/app/lib/customer-circumstances");
      const oldest = [...typedMessages].reverse();
      let ts = oldest.length; while (ts > 0 && oldest[ts - 1].sender === "customer") ts--;
      const turnStartMs = ts < oldest.length ? Date.parse(oldest[ts].created_at) : Date.now();
      const ccNote = buildCircumstancesNote(
        validCircumstances(extractCircumstances(oldest.filter((m) => m.sender === "customer").map((m) => ({ text: m.text, createdAt: m.created_at })), turnStartMs), Date.now()),
        { nowMs: Date.now(), scene: resolveReplyScene({ customerText: unrepliedTurn.text ?? "" }).scene });
      if (ccNote) { customerStateBlockText += `\n\n${ccNote}`; console.log(JSON.stringify({ tag: "brain:customer-circumstances", conversationId, chars: ccNote.length, lines: ccNote.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2, 40)) })); }
    } catch (e) { console.warn("[brain-core] customer-circumstances skipped:", e instanceof Error ? e.message : String(e)); }
    // 2026-10-08 竹内さん「連投の依頼ごと全て把握する（Claude Code の読み込み方）」: 今の連投の依頼・質問の一覧（2件以上）＋前の束でまだ答えていない確認事項（request-ledger.ts・REQUEST_LEDGER=off）
    try {
      const { buildRequestLedger, currentTurnRequests, buildRequestLedgerNote, requestStatusBrainOn, requestCandidatesForBrain, buildRequestStatusAsk } = await import("@/app/lib/request-ledger");
      const lm = [...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at, isAix: !!(m as { is_aix_generated?: boolean | null }).is_aix_generated }));
      const rlLedger = buildRequestLedger(lm, Date.now());
      // 2026-10-13 P0: 状態はブレインが決める＝網の「まだ答えていない」の代わりに候補の一覧と出力の指示（REQUEST_STATUS_BRAIN=off で前の形）
      const askStatus = requestStatusBrainOn();
      if (askStatus) { requestCands = requestCandidatesForBrain(rlLedger); requestStatusAt = typedMessages[0]?.created_at ?? ""; }
      const rlNote = [buildRequestLedgerNote(askStatus ? [] : rlLedger, currentTurnRequests(lm)), askStatus ? buildRequestStatusAsk(requestCands) : ""].filter(Boolean).join("\n\n");
      if (rlNote) { customerStateBlockText += `\n\n${rlNote}`; console.log(JSON.stringify({ tag: "brain:request-ledger", conversationId, chars: rlNote.length, cands: requestCands.length })); }
    } catch (e) { console.warn("[brain-core] request-ledger skipped:", e instanceof Error ? e.message : String(e)); }
    // 2026-10-15 軸の直し③（送った束・sent-bundles.ts）: こちらが AIX で送った資料・見積書・URL・現況を物件ごとに束ねた材料。
    //   「ここ」「こちら」の物件・資料で答えられるか・確認事項の済み（資料・空きを答えた）をブレインが決める材料。
    //   渡すのは今のお客様の発言が束を引用した時か、直近の束から3日以内の時だけ（毎回は渡さない）。戻す SENT_BUNDLES=off
    try {
      const { sentBundlesEnabled, bundleOfQuoted, buildSentBundlesNote } = await import("@/app/lib/sent-bundles");
      if (sentBundlesEnabled()) {
        const bundles = await mpf.take<Awaited<ReturnType<typeof import("@/app/lib/sent-bundles-server").loadSentBundles>> | []>("sentBundles"); // 2026-11-27 先に始めた読み（4秒まで）
        const lastCust = typedMessages.find((m) => m.sender === "customer");
        const quoted = bundleOfQuoted(bundles, lastCust?.quoted_message_id ?? null);
        const recent = bundles[0] && lastCust && Date.parse(lastCust.created_at) - Date.parse(bundles[0].sentAt) <= 3 * 86_400_000;
        if (bundles.length && (quoted || recent)) {
          const note = buildSentBundlesNote(bundles, { max: 4, quoted });
          customerStateBlockText += `\n\n${note}`;
          console.log(JSON.stringify({ tag: "brain:sent-bundles", conversationId, n: bundles.length, quoted: quoted?.property ?? null }));
        }
      }
    } catch (e) { console.warn("[brain-core] sent-bundles skipped:", e instanceof Error ? e.message : String(e)); }
    // 2026-10-08 竹内さん「人間でいうメモ」「気持ちの判断の強化」: お客様のメモ（芯・事情・決める人・気にしている事・好き嫌い・伝えた事・聞かれた事＋もう伝えた事の種類）と
    //   気持ちの流れ（このお客様のいつもとの違い・前の提案への反応・前回までの気持ち）。場面で要る種類だけ（customer-memo-server.ts・CUSTOMER_MEMO=off／CUSTOMER_MOOD_FLOW=off）
    try {
      const memo = await mpf.take<Awaited<ReturnType<typeof import("@/app/lib/customer-memo-server").customerMemoNoteFor>> | null>("customerMemo"); // 2026-11-27 先に始めた読み（5秒まで）
      if (memo?.note) { customerStateBlockText += `\n\n${memo.note}`; console.log(JSON.stringify({ tag: "brain:customer-memo", conversationId, memoChars: memo.memoChars, moodChars: memo.moodChars, items: memo.items, pay: memo.pay?.decision ?? null })); }
      paymentPlan = memo?.pay ?? null;
    } catch (e) { console.warn("[brain-core] customer-memo skipped:", e instanceof Error ? e.message : String(e)); }
    // 2026-10-21 竹内さんの決定（a5838a0b・b01d793d）②相手の頭の中・反応の予想: 今ほしい物・気にしている事・温度と、返し方ごとの次の反応（過去の実データの数え表）を 1〜2 行の材料に。
    //   決まった計算だけ（LLM なし・customer-reaction-predict.ts）。判断と文はブレイン。既定 off（BRAIN_REACTION_PREDICT=on で入る）
    try {
      const { reactionPredictEnabled, readCustomerMind, buildReactionNote, reactionRisk } = await import("@/app/lib/customer-reaction-predict");
      if (reactionPredictEnabled()) {
        const mind = readCustomerMind([...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at, isAix: !!(m as { is_aix_generated?: boolean | null }).is_aix_generated })));
        const rpNote = buildReactionNote(mind);
        if (rpNote) customerStateBlockText += `\n${rpNote}`;
        if (mind) { const sig = reactionRisk(mind, null); console.log(JSON.stringify({ tag: "brain:reaction-predict", conversationId, now: mind.now, temp: mind.temperature, likely: sig.likely, risk: sig.risk, kinds: sig.kinds, chars: rpNote.length })); }
      }
    } catch (e) { console.warn("[brain-core] reaction-predict skipped:", e instanceof Error ? e.message : String(e)); }
    // 2026-10-21 竹内さんの決定（a5838a0b）③結果から学ぶ: 今の段階で、過去に内覧の予定・申込へ進みやすかった返し方／止まりやすかった返し方（数え表・相関）を 1〜2 行の材料に。
    //   決まった計算だけ（LLM なし・reply-outcome-learn.ts）。言えるマスが無ければ何も足さない。既定 off（BRAIN_OUTCOME_LEARN=on で入る）
    try {
      const { outcomeLearnEnabled, sceneFromCustomerStage, buildOutcomeNote } = await import("@/app/lib/reply-outcome-learn");
      if (outcomeLearnEnabled()) {
        const olScene = sceneFromCustomerStage(customerState?.stage ?? null);
        const olNote = buildOutcomeNote(olScene);
        if (olNote) customerStateBlockText += olNote;
        console.log(JSON.stringify({ tag: "brain:outcome-learn", conversationId, scene: olScene, chars: olNote.length }));
      }
    } catch (e) { console.warn("[brain-core] outcome-learn skipped:", e instanceof Error ? e.message : String(e)); }
    // 2026-10-21 竹内さんの決定（70193195・c2909936）: 申込歴あり（再探し）のお客様は、アツいお客様である事・戻った理由（①否決 ②1番手が通過 ③切り替え／理由不明）と
    //   理由ごとの次の一手を材料に足す（パターンの名前と一手だけ・申込中の中身は書かない・reapply-customer.ts）。戻す REAPPLY_MARK=off
    try {
      const ra = await mpf.take<Awaited<ReturnType<typeof import("@/app/lib/reapply-customer-server").reapplyBrainNoteFor>> | null>("reapply"); // 2026-11-27 先に始めた読み（4秒まで）
      if (ra?.note) { customerStateBlockText += `\n\n${ra.note}`; console.log(JSON.stringify({ tag: "brain:reapply", conversationId, pattern: ra.info?.pattern ?? null, source: ra.info?.source ?? null })); }
    } catch (e) { console.warn("[brain-core] reapply skipped:", e instanceof Error ? e.message : String(e)); }
    // 2026-10-21 竹内さんの決定（ec4d5990）: 2番手で申込中（並行で探す）— 申込は止めずに別の物件を並行して出す（申込の中身には触れない・parallel-second.ts）
    if (opts?.parallelSecond) customerStateBlockText += `\n\n${buildParallelBrainNote()}`;
  }
  // 2026-10-08 竹内さん「2月に引っ越すなどなれば、物件を抑える事ができるのは1ヶ月のため、1ヶ月半前から探し出す形が理想の流れと伝えて、その日に連絡するように約束」:
  //   入居・引越しの時期が先（連絡の日＝1ヶ月半前が7日以上先）で、まだ連絡の日を約束していない番だけ（contact-promise.farMoveInTurn・決定論）。FAR_MOVE_IN_CONTACT=off で止まる
  let farMoveInEarly: import("@/app/lib/contact-promise").FarMoveInPlan | null = null;
  if (!isPostApplyStatus(convStatus)) {
    try {
      const { farMoveInTurn, farMoveInBrainNote, isContactPromiseNotes, contactDue } = await import("@/app/lib/contact-promise");
      const turn: Array<{ text: string | null; at: string }> = [];
      for (const m of typedMessages) { if (m.sender !== "customer") break; turn.push({ text: m.text, at: m.created_at }); }
      farMoveInEarly = farMoveInTurn({
        customerTurn: turn.reverse(), conditionMoveIn: pc?.move_in_time ?? null, nowIso: (await import("@/app/lib/business-clock")).monthClockNowIso(), // 11/03 月の言い方は試験のずらす前の時刻で読む（本番は今）
        conditionSetAt: pc?.move_in_time && propertyCustomerId ? await conditionMoveInSetAt(propertyCustomerId, pc as unknown as { updated_at?: string | null; created_at?: string | null }) : null,
        staffHistory: typedMessages.filter((m) => m.sender !== "customer").map((m) => ({ text: m.text, at: m.created_at })),
      });
      // 2026-11-28 作業員A（#737・竹内さんの決定 11/28「約110日」・ROUTE_MOVE_IN_LATER_SPLIT=on の時だけ）: 入居まで約110日以内は「連絡の日の約束」の決め打ちにしない＝今から探す（線 time-map.MOVE_IN_SEARCH_NOW_DAYS）。
      //   rule:far_move_in_contact は 22c7e985（1ヶ月半前）の線で入居まで約52日より先を約束の番にしていた＝竹内さんの番（57・61・108日で今から探す）と食い違う。off は今まで通り
      if (farMoveInEarly) { try { const ml = await import("@/app/lib/route-move-in-later-split"); const tm = await import("@/app/lib/time-map"); if (ml.routeMoveInLaterSplitOn()) { const dMv = Math.round((Date.parse(`${ymdStrOf(farMoveInEarly.moveIn)}T00:00:00+09:00`) - Date.now()) / 86_400_000); if (dMv <= tm.MOVE_IN_SEARCH_NOW_DAYS) { console.log(JSON.stringify({ tag: "brain:far-move-in-search-now", conversationId, days: dMv })); farMoveInEarly = null; materialMarks.far_move_in_search_now = 1; } } } catch { /* 今まで通り */ } }
      if (farMoveInEarly) {
        // 15通より前に約束していてもカレンダーの連絡の日の行が残っていれば約束済み
        const { data: openContact } = await supabase.from("calendar_events").select("notes").eq("conversation_id", conversationId).eq("is_done", false).like("notes", "【必ず】%【連絡日%").limit(5);
        if (((openContact ?? []) as Array<{ notes: string | null }>).some((r) => isContactPromiseNotes(r.notes) && !contactDue(r.notes, Date.now()))) farMoveInEarly = null;
      }
      if (farMoveInEarly) {
        customerStateBlockText += `\n\n${farMoveInBrainNote(farMoveInEarly)}`;
        console.log(JSON.stringify({ tag: "brain:far-move-in", conversationId, moveIn: farMoveInEarly.moveInLabel, contact: farMoveInEarly.contactLabel, days: farMoveInEarly.daysUntilContact, source: farMoveInEarly.source }));
      } else {
        // 2026-11-13 作業員1: 約束の番ではない番にも、入居が先なら会社の事実（hold_period）を事実の1行で渡す（FAR_MOVE_IN_FACT=on の時だけ）
        const { farMoveInFactLine } = await import("@/app/lib/contact-promise");
        const factLine = farMoveInFactLine(pc?.move_in_time ?? null, (await import("@/app/lib/business-clock")).monthClockNowIso());
        if (factLine) { customerStateBlockText += `\n\n${factLine}`; console.log(JSON.stringify({ tag: "brain:far-move-in-fact", conversationId })); }
      }
    } catch (e) { console.warn("[brain-core] far-move-in skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-10-08 竹内さんの決定⑥: 「この場面で過去の案件が申込まで届いた割合」（場面×段階×ブレインの判断・台帳 deal_outcomes から毎日数える）。
  //   場面と段階が合い、線（既定10案件・10/08 に20から下げた）を超えた判断が2つ以上ある時だけ（比べられる2択の時だけ）。申込前だけ。材料だけで言い回しの指示は書かない。
  //   毎回変わる並び（会話ごとの塊）に入れる（system の前置き＝キャッシュは変えない）。止める: BRAIN_APPLY_REACH=off
  if (!isPostApplyStatus(convStatus) && applicationReachEnabled(process.env)) {
    try {
      const { loadReachNote } = await import("@/app/lib/application-reach-server");
      const todayYmd = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
      const bucket = (customerState?.viewings ?? []).some((v) => v.status !== "cancelled" && v.ymd <= todayYmd) ? "post_viewing" as const : "pre_viewing" as const;
      const reachNote = await Promise.race([
        loadReachNote(resolveReplyScene({ customerText: unrepliedTurn.text ?? "" }).scene, bucket, { labels: AIX_LABEL_JP }),
        new Promise<string>((r) => setTimeout(() => r(""), 5_000)),
      ]);
      if (reachNote) { customerStateBlockText += `\n\n${reachNote}`; console.log(JSON.stringify({ tag: "brain:apply-reach", conversationId, chars: reachNote.length })); }
    } catch (e) { console.warn("[brain-core] apply-reach skipped:", e instanceof Error ? e.message : String(e)); }
  }
  let viewingsText = customerStateText ? "" : viewings.length > 0
    ? `\n【内覧履歴・予定】${viewings.map((v) => {
        let s = `${v.viewing_date}${v.viewing_time ? ` ${String(v.viewing_time).slice(0, 5)}` : ""}（${viewingStatusLabel[v.status ?? ""] ?? v.status ?? "予定"}）`;
        if (v.property_name) s += ` 物件: ${v.property_name}`;
        if (v.property_address) s += ` 住所: ${v.property_address}`;
        return s;
      }).join(" / ")}`
    : "";
  // 2026-10-23 日付の距離（relative-dates.ts・BRAIN_RELATIVE_DATES=on の時だけ・off は空）: 毎回変わる材料の最後の方（場面の証拠の後ろ）に足す
  sceneEvidenceText += relativeDatesBrainNoteFor({ ledgerEntries: brainLedger.entries, sentProps, csViewings: customerState?.viewings ?? null, rawViewings: viewings, openPromises: promiseTrack.open, lastCustomerAt: lastCustomerMsg?.created_at ?? null, marks: markSink }); // 2027-01-02 作業員W2（#2253・#211）: 足した番の印 relative_dates_note（記録だけ）
  // 内覧済み顧客の特別扱い（修正5）: 完了内覧がある顧客は対面済み
  // 2026-09-26 段3 竹内「内覧終了して別の物件に切り替えるなら切り替える・その物件も候補にしてほかも探す」:
  //   旧「①他社への並行問い合わせが実質終了 … application_push を優先」は実態と逆だった（設計知見「1つの物件へのとらわれは…」）。
  //   内覧後のお礼（180日 49通）は 申込の一文 28・引き続き探す 25・両方 8（成約した会話の5通は 申込の一文3・引き続き探す4・両方2）。内覧後に別の物件の話が出た回、スタッフは探すと申込/確認を同じターンで両方する回が33%。
  //   → 「申込の一文と引き続き探すの両方があり得る・どちらを主にするかはお客様の反応で決める」に直した。
  //   数え方も customer-state の内覧の一覧（lapsed でもお礼があれば実施済み）に合わせる（旧は viewing_history の done だけ＝10件）
  const completedViewings = customerState
    ? customerState.viewings.filter((v) => v.status === "done")
    : viewings.filter((v) => v.status === "completed" || v.status === "done" || v.status === "完了");
  if (completedViewings.length > 0) {
    // 反証レビュー: 旧の「両方も多い」は実数（49通中8通＝16%）と合わない → 数字のまま渡す
    const viewedText = `\n【内覧済み顧客（対面済み・${completedViewings.length}回）】` +
      `対面で信頼関係はできている。内覧後は『気に入ったお部屋の申込の一文』と『引き続きほかのお部屋も探す』の両方があり得る（スタッフの内覧後のお礼49通: 申込の一文28・引き続き探す25・両方8）。` +
      `どちらを主の一手にするかは内覧後のお客様の反応（気に入った／迷っている／別の物件の話）で決める。内覧したお部屋に決めたと言っていない時に、内覧済みだけを理由に application_push にしない。`;
    if (customerStateText) customerStateBlockText += viewedText; else viewingsText += viewedText;
  }
  // 2026-09-26 段3: 主の一手＋並行で探す（場面は決定論・出すかはブレイン）。場面の外では何も渡さない
  const parallelSearchCtx = resolveParallelSearchScene({
    state: customerState,
    ...parallelSearchInputsFromMessages(typedMessages.map((m) => ({ sender: m.sender, text: m.text, created_at: m.created_at }))),
    // 2026-10-21 番手の場面は「2番手で申込中」の1つの判定（post-apply.judgeParallelSecond）とそろえる
    parallelSecond: opts?.parallelSecond === true,
  });
  const parallelSearchBrainText = buildParallelSearchBrainNote(parallelSearchCtx);
  // 2026-10-20 竹内さん（55bf37b6「申込までの地図」）: 本線＋分かれ道の上の今の位置・申込へ向けた次の一手・本線への戻り方（app/lib/apply-route-map.ts・決定論・LLM なし）。
  //   合図は作り直さない（customer-state・行動台帳・発言の型・場面の証拠・お客様の事情）。毎回変わる並び＝キャッシュの印の外。
  //   既定 off（APPLY_ROUTE_MAP=on で入れる）。off の時は空文字＝プロンプトは1バイトも変わらない
  // 2026-11-12 作業員1（竹内さん「何の情報が足りていないから」の土台・INFO_FILL_MAP=on・既定 off）: 申込までの地図の今の駅から次へ進むのに要る情報を、
  //   分かっている／分かっていない／古い／材料が届いていない で埋めた事実の一覧（道の言葉なし・判断はブレイン）
  if (!isPostApplyStatus(convStatus)) {
    try {
      const { infoFillMapOn, infoFillForNode, infoFillMaterialLine } = await import("@/app/lib/info-fill-map");
      // 2026-11-12 作業員22: 統括の指示書（CONDUCTOR_BRIEF）の時も埋まり具合を作る（プロンプトに足すのは INFO_FILL_MAP=on の時だけ）
      if (infoFillMapOn() || briefOnNow) {
        const { resolveRouteNode, ROUTE_NODES, SCREENING_WORRY_RE } = await import("@/app/lib/apply-route-map");
        const { rowHitsKeys, turnMustKeys } = await import("@/app/lib/material-turn-must");
        const nodeIF = resolveRouteNode({ stage: customerState?.stage ?? null, searching: customerState?.searching ?? null, ledger: brainLedger.facts, routeType: routeTypeNow ?? null }).node;
        const focusIF = (() => { const r = customerState?.focusKey ? customerState.properties.find((x) => x.key === customerState.focusKey) ?? null : null; return r ? `${r.building}${r.room ? ` ${r.room}` : ""}` : null; })();
        const keysIF = focusIF ? turnMustKeys(focusIF, [focusIF]) : new Set<string>();
        const checkIF = (aixLogs as Array<{ aix_type: string | null; sent_at: string | null; property_names?: string[] | null }>).filter((l) => l.aix_type === "property_check_result" && l.sent_at && (!focusIF || rowHitsKeys(l.property_names ?? null, keysIF))).map((l) => l.sent_at as string).sort().pop() ?? null;
        const screeningIF = typedMessages.filter((m) => m.sender === "customer").map((m) => String(m.text ?? "")).find((t) => SCREENING_WORRY_RE.test(t)) ?? null;
        const cellsIF = infoFillForNode(nodeIF, {
          nowMs: Date.now(), pc: (pc ?? null) as never, focusProperty: focusIF, vacancyCheckedAt: checkIF,
          estimateSent: focusIF ? brainLedger.facts.estimateSentFor.some((n) => rowHitsKeys(n, keysIF)) : brainLedger.facts.estimateSent,
          viewingDate: brainLedger.facts.viewingAppointment ? "決まっている" : null, viewingDone: !!brainLedger.facts.viewingDone,
          screeningInfo: screeningIF ? screeningIF.slice(0, 30) : null,
        });
        const lineIF = infoFillMaterialLine(nodeIF, cellsIF, nodeIF ? ROUTE_NODES[nodeIF].name : null);
        if (lineIF && infoFillMapOn()) { customerStateBlockText += `\n\n${lineIF}`; materialMarks.info_fill = lineIF.length; materialBlocks.push({ key: "info_fill", text: lineIF, from: "cs" }); } // 2026-11-23 作業員A（#648・記録だけ）
        if (briefOnNow) briefInputs.info = { node: nodeIF ?? null, cells: cellsIF };
        if (infoFillMapOn()) console.log(JSON.stringify({ tag: "brain:info-fill", conversationId, node: nodeIF, cells: cellsIF.map((c) => `${c.key}:${c.state}`) }));
      }
    } catch (e) { console.warn("[brain-core] info-fill skipped:", e instanceof Error ? e.message : String(e)); }
  }
  let applyRouteText = "";
  // 2026-11-21 作業員M（台帳 #467・竹内さん「地図の部分も細かく」）: 地図の駅・分かれ道は毎番求めてログに出すだけで meta に残っていなかった（連携の切れ）。
  //   APPLY_ROUTE_RECORD=on の時だけ meta.apply_route に残す（記録だけ・プロンプトは1文字も変えない）。お客様ごとの計画・指示書が段の語を1つにして読む
  let applyRouteLocRec: { node: string | null; branch: string | null; next: string | null; next_aix: string[] } | null = null;
  let shadowLoc: import("@/app/lib/shadow-reach").ShadowReachCtx["loc"] = null; // 2026-11-27 作業員A（#823 影の届き）: 地図の位置を LLM の後の影の組みに渡すだけ（材料には使わない）
  let routeBackplanRec: import("@/app/lib/route-backplan").BackplanRec | null = null; // 2026-11-26 作業員A（#745・BACKPLAN_TO_WRITER=on の時だけ meta.route_backplan に・書き手への渡し）
  if (applyRouteMapEnabled()) {
    try {
      const oldestAR = [...typedMessages].reverse();
      let tsAR = oldestAR.length; while (tsAR > 0 && oldestAR[tsAR - 1].sender === "customer") tsAR--;
      const turnStartAR = tsAR < oldestAR.length ? Date.parse(oldestAR[tsAR].created_at) : Date.now();
      const { extractCircumstances, validCircumstances, holdFirstReason } = await import("@/app/lib/customer-circumstances");
      const holdReasonAR = isPostApplyStatus(convStatus) ? null
        : holdFirstReason(validCircumstances(extractCircumstances(oldestAR.filter((m) => m.sender === "customer").map((m) => ({ text: m.text, createdAt: m.created_at })), turnStartAR), Date.now()), Date.now());
      const psInAR = parallelSearchInputsFromMessages(typedMessages.map((m) => ({ sender: m.sender, text: m.text, created_at: m.created_at })));
      const lastMsgAR = typedMessages[0];
      const ar0raw = applyRouteBrainTextIfEnabled({
        stage: customerState?.stage ?? null,
        searching: customerState?.searching ?? null,
        ledger: brainLedger.facts,
        routeType: routeTypeNow ?? routeTypeOf({ customerText: unrepliedTurn.text ?? "", prevStaffText: typedMessages.find((m) => m.sender !== "customer")?.text ?? "", ackOnly: !unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? "") }),
        sceneId: sceneEvidence?.scene ?? null,
        customerTurnText: unrepliedTurn.text ?? "",
        recentStaffTexts: psInAR.recentStaffTexts,
        parallelSecond: opts?.parallelSecond === true,
        holdReason: holdReasonAR,
        farMoveIn: !!farMoveInEarly,
        lastStaffAtIfStaffLast: lastMsgAR && lastMsgAR.sender !== "customer" ? lastMsgAR.created_at : null,
        upcomingViewingYmd: customerState?.upcomingViewing?.ymd ?? null, // 2026-11-23 作業員R（#608）: APPLY_ROUTE_NEXT_BY_TURN=on の時だけ読む
        greetingSentToday: greetingSentTodayOf(aixLogs, Date.now()), // 2026-11-23 作業員A: APPLY_ROUTE_GREETING_SENT_SKIP=on の時だけ読む（off は文が変わらない）
        viewingUnconfirmed: customerState?.stage === "viewed" && customerState?.stageDetail === "実施は未確認", // 2026-11-23 作業員R（#621）: VIEWING_LAPSED_BRANCH=on の時だけ読む
        viewingHistoryRows, // 2026-12-09 作業員D（#621・VIEWING_LAPSED_FROM_HISTORY・既定 off）: 内覧の記録でも実施を確かめる（判定は apply-route-map → viewing-lapsed-signal.ts・ここは値を渡すだけ＝TS2563 の手前で式も分かれ道も足さない）
        stageSentProps: sentProps, stageAixLogs: aixLogs, // 2026-12-28 作業員W1（#1971 ③・PROPERTY_STAGE_LINE・既定 off）: 物件ごとの段の1行の材料（route-map-extras が読む・ここは今ある値を渡すだけ＝文も分かれ道も足さない）
        stageEstimateLinks: await (await import("@/app/lib/route-property-stages-server")).stageEstimateLinksOf(conversationId), // 2026-12-28 作業員W1（#1971・統括役 8時台）: 見積の記録のつながり（on の時だけ読む・off は空＝読まない）
        stationExpect: await (await import("@/app/lib/station-expect-server")).stationExpectNow(), // 2026-12-28 作業員W1（#1964・STATION_EXPECT_LINE 既定 off）: 駅の想定の表（off は null＝読まない・読みは材料の先読みで始めてここは待つだけ・1.5秒まで・値を入れるだけ＝文も分かれ道も足さない）
        mapTree: await (await import("@/app/lib/map-tree-server")).mapTreeNow(), // 2026-12-28 作業員W1（#2004 ④・MAP_TREE_LINE 既定 off）: 地図の木（off は null＝読まない・読みは材料の先読みで始めてここは待つだけ・1.5秒まで・値を入れるだけ＝文も分かれ道も足さない・届いたかは根拠「木の節の読み:」→ digest.mtt と map_tree_timeout）
        routeFitSimilar: (await import("@/app/lib/brain-route-similar-store")).brainRouteSimilarTake(conversationId, lastMsgAR, materialMarks), // 2026-12-30 作業員W1（#2003 L2 の3段目・BRAIN_ROUTE_FIT 既定 off・統括役 12/30 19時台の決め b1・20時台の答え）: 入口の意見の地図の段の列の読みが置いた似た番の行と数える番の時刻（BRAIN_ROUTE_FIT が on で地図の段が on の番だけ置かれる・無い番は null＝木の頭だけ）。列の読みを読み直した番は材料の印 near_map_cols_reread を書くだけ（値を入れるだけ＝文も分かれ道も足さない）
      });
      // 2026-11-30 作業員A（#657・統括役の決め・BROUGHT_CHECK_PENDING_BRANCH・既定 off・段階で読む）: 持ち込みの物件の確認を約束して結果がまだの番は 分かれ道「他社物件の持ち込み」（q452・q453）。印 brought_check_pending
      const ar0 = await (async () => { try { const bc = await import("@/app/lib/route-brought-check"); const on = bc.broughtCheckPendingBranchOn(); if (!on) return ar0raw; const r = bc.withBroughtCheckPending(ar0raw, { on, pending: bc.broughtCheckPendingOf(typedMessages, aixLogs) }); if (r.changed) materialMarks.brought_check_pending = 1; return { text: r.text, loc: r.loc }; } catch { return ar0raw; } })();
      // 2026-11-28 作業員A（#804・ROUTE_ESTIMATE_NEXT_REPLY・既定 off・段階で読む）: 見積の駅の次の一手の候補を返信へ（材料の言葉だけ・off は ar0 のまま）
      const ar1 = await (async () => { try { const re = await import("@/app/lib/route-estimate-next"); const r = re.withEstimateNextReply(ar0, re.routeEstimateNextOn()); if (r.changed) materialMarks.route_estimate_next = 1; return { text: r.text, loc: r.loc }; } catch { return ar0; } })();
      // 2026-11-28 作業員A（#737・竹内さんの決定 11/28・ROUTE_MOVE_IN_LATER_SPLIT・既定 off・段階で読む）: 分かれ道 入居時期が先 の次の一手を入居までの日数で2つに（線 time-map.MOVE_IN_SEARCH_NOW_DAYS）
      const ar = await (async () => { try { const ml = await import("@/app/lib/route-move-in-later-split"); const on = ml.routeMoveInLaterSplitOn(); if (!on || ar1.loc?.branch !== "move_in_later") return ar1; const nowIso = new Date().toISOString(); const mvT = resolveConditionMoveIn(unrepliedTurn.text ?? null, { nowIso, setAtIso: nowIso }); const mv = mvT.kind === "future" ? mvT : resolveConditionMoveIn((pc as { move_in_time?: string | null } | null)?.move_in_time ?? null, { nowIso }); const days = mv.kind === "future" ? Math.round((Date.parse(`${ymdStrOf(mv.start.ymd)}T00:00:00+09:00`) - Date.now()) / 86_400_000) : null; const r = ml.withMoveInLaterSplit(ar1, true, days, moveInEarlyOk(unrepliedTurn.text ?? null) || moveInEarlyOk((pc as { move_in_time?: string | null } | null)?.move_in_time ?? null, { field: true })); if (r.mark) materialMarks.route_move_in_later_split = r.mark; /* 2026-12-15 作業員W1（#737・9e1690b14）: 良い物件があれば早まってもよい→今から探す */ return { text: r.text, loc: r.loc }; } catch { return ar1; } })();
      // 2026-11-12 作業員7: 駅の中の細かい状態（APPLY_ROUTE_SUBSTATE・既定 off）。一般の手続きの問い（PROCEDURE の網）では出さない（q065）
      // 2026-11-24 作業員A（#648 の点検の印・記録だけ）: 道筋の言い方の1行（APPLY_ROUTE_PATH_LINE）・駅の中の状態（APPLY_ROUTE_SUBSTATE）が材料に入った番
      { const { applyRoutePathLineOn } = await import("@/app/lib/route-path"); if (ar.loc && applyRoutePathLineOn()) materialMarks.route_path_line = 1; }
      // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）: 選び直しの規則（ack_setup_not_today・greeting_sent_today）と内覧が流れた分かれ道が効いた番（どれもスイッチが on の時だけ起きる）
      { const ev = ar.loc?.evidence ?? []; if (ev.includes("次の一手を番で選び直し:ack_setup_not_today")) materialMarks.route_ack_setup_not_today = 1; if (ev.includes("次の一手を番で選び直し:greeting_sent_today")) materialMarks.route_greeting_sent_skip = 1; if (ev.includes("内覧後・実施の記録なし")) materialMarks.route_lapsed_viewing = 1; }
      applyRouteText = ar.text + substateBrainTextIfEnabled(ar.loc, undefined, { procedureTurn: isProcedureReplyQuestion(detectProcedureQuestion(unrepliedTurn.text ?? "")) || SUBSTATE_SKIP_MOVE_IN_RE.test(unrepliedTurn.text ?? "") });
      { const sub = applyRouteText.length - ar.text.length; if (sub > 0) materialMarks.route_substate = sub; }
      // 2026-11-30 作業員A（#687 の連携の穴・SUBSTATE_FACT_LINE・既定 off・段階で読む）: 駅の中の状態を事実の1行だけ（目的・狙い・誘導先は書かない＝q065 の寄りを避ける）。APPLY_ROUTE_SUBSTATE が出した番は出さない
      try { const sf = await import("@/app/lib/substate-fact"); aimsAfterAixTooNow = sf.aimsAfterAixTooOn(); if (applyRouteText.length === ar.text.length && sf.substateFactLineOn()) { const ln = sf.substateFactLine(matchSubstateOf(unrepliedTurn.text ?? "")); if (ln) { applyRouteText += ln; materialMarks.substate_fact = ln.length; } } } catch { /* 読めなければ今まで通り */ }
      // 2026-11-30 作業員A（#752・BRANCH_SPLIT_LINE・既定 off・段階で読む）: 分かれ道 × こちらの前の通の種類（v4）で7割以上で決まる組の記録の1行（分:持ち込み×探す約束）。印 branch_split
      try { const bs = await import("@/app/lib/route-branch-split"); if (bs.branchSplitLineOn()) { const lead = typedMessages.findIndex((m) => m.sender !== "customer"); const ln = bs.branchSplitLine(bs.branchSplitOf(ar.loc?.branch ?? null, lead >= 0 ? typedMessages[lead].text : null, bs.BRANCH_SPLITS, { prevAix: (await import("@/app/lib/aix-boundary")).prevAixOf((brainLedgerInput.recentAixRows ?? []) as Array<{ aix_type?: string | null; created_at?: string | null }>, Date.now()) })); if (ln) { applyRouteText += ln; materialMarks.branch_split = ln.length; } /* 2026-12-02 作業員A: 直前の AIX の行（BRANCH_SPLIT_PREVAIX）も読む */ } } catch { /* 読めなければ今まで通り */ }
      // 2026-12-01 作業員A（STATION_OURS_SPLIT_LINE・既定 off・段階で読む）: 駅（hearing・viewing_arrange・estimate）× こちらの前の通の種類（v4）で7割以上で決まる組の記録の1行（表は今夜の本番の数を見てから・今は空）。印 station_ours_split
      try { const so = await import("@/app/lib/route-station-ours-split"); if (so.stationOursSplitLineOn()) { const lead = typedMessages.findIndex((m) => m.sender !== "customer"); const ln = so.stationOursSplitLine(so.stationOursSplitOf(ar.loc?.node ?? null, ar.loc?.branch ?? null, lead >= 0 ? typedMessages[lead].text : null)); if (ln) { applyRouteText += ln; materialMarks.station_ours_split = ln.length; } } } catch { /* 読めなければ今まで通り */ }
      if (applyRouteText.length > ar.text.length && substateAlsoHit(ar.loc)) materialMarks.substate_multi_station = 1; // 2026-11-27 作業員A（#804・SUBSTATE_MULTI_STATION=on の時だけ）: 足した駅の状態を材料の候補に入れた番
      // 2026-11-25 作業員A（#739・STATION_STATE_LINE=on の時だけ・既定 off）: 駅の中で足りない状態（駅に入ってからの日数・見積書の後のお客様の通）の1行
      try {
        const ss = await import("@/app/lib/route-station-state");
        if (ss.stationStateLineOn() && ar.loc?.node && !ar.loc.branch) {
          const { buildAixStateCard } = await import("@/app/lib/aix-state-card");
          const card = buildAixStateCard({ messages: brainLedgerInput.messages as never, aixRows: brainLedgerInput.recentAixRows as never, viewingHistory: viewingHistoryRows as never, lineTasks: brainLedgerInput.lineTasks as never }, Date.now());
          const sl = ss.stationStateLine({ node: ar.loc.node, since: customerState?.since ?? null, nowMs: Date.now(), messages: brainLedgerInput.messages as never, card });
          if (sl) { applyRouteText += `\n${sl}`; materialMarks.station_state = sl.length; materialBlocks.push({ key: "station_state", text: sl, from: "route" }); }
        }
      } catch (e) { console.warn("[brain-core] station-state skipped:", e instanceof Error ? e.message : String(e)); }
      // 2026-11-28 作業員A（#739 内覧後・VIEWED_STATE_LINE・既定 off・段階で読む）: 内覧後の駅の中の状態（済んだ日・その後の感想／申込の意思／問い・こちらの申込のご案内の有無）の事実の1行・印 viewed_state
      try {
        const vs = await import("@/app/lib/viewed-state-line");
        if (vs.viewedStateLineOn() && ar.loc?.node === "viewed" && !ar.loc.branch) {
          const vl = vs.viewedStateLine({ msgs: typedMessages, viewedAt: brainLedger.facts.viewingDone?.thankedAt ?? null, nowMs: Date.now() });
          if (vl) { applyRouteText += `
${vl}`; materialMarks.viewed_state = vl.length; materialBlocks.push({ key: "viewed_state", text: vl, from: "route" }); }
        }
      } catch (e) { console.warn("[brain-core] viewed-state skipped:", e instanceof Error ? e.message : String(e)); }
      // 2026-12-09 作業員D（#739・統括役の頼み・memory/station_material_gap_1209.md）: 駅の中の状態を材料に持たない駅に事実の1行（station-gap-lines・どちらも段の表で読む・既定 off）
      //   ① VIEWING_SCHEDULED_STATE_LINE: 内覧予定の駅＝内覧まで何日・待ち合わせの案内・今日の挨拶・案内の後のお客様の通（札 aix-state-card の viewing と同じ計算・札は AIX_STATE_CARD が shadow で入力に入らない）・印 viewing_scheduled_state
      //   ③ NEW_ARRIVAL_WAIT_STATE_LINE（#739 の残り・q521）: 新着待ちの約束から何日・約束の後の条件の言い直し＝事実・印 new_arrival_wait_state
      //   ② MOVE_IN_LATER_STATE_LINE: 入居の希望まで約110日の線の内（分かれ道 move_in_later は0日から・ほかは45日から）＝日数と線の内の事実・印 move_in_later_state（線の外は FAR_MOVE_IN_FACT が既にある）
      try {
        const sg = await import("@/app/lib/station-gap-lines");
        const lines = await sg.stationGapLinesFor({ node: ar.loc?.node ?? null, branch: ar.loc?.branch ?? null, postApply: isPostApplyStatus(convStatus), messages: brainLedgerInput.messages as never, aixRows: (brainLedgerInput.recentAixRows ?? []) as never, viewingHistory: viewingHistoryRows as unknown, lineTasks: brainLedgerInput.lineTasks as unknown, turnText: unrepliedTurn.text ?? null, conditionMoveIn: (pc as { move_in_time?: string | null } | null)?.move_in_time ?? null, nowMs: Date.now(), watchSince: customerState?.searching?.reason === "watch_promised" ? (customerState.searching.since ?? null) : null , upcomingViewing: customerState?.upcomingViewing ?? null, timeline: situationTimelineRec, overdue: overduePromisesUsed /* 2026-12-16 作業員W2（#808・TIME_MAP_NEXT_DATE 既定 off）: 次の一手の日付の1行に予定表の部品を渡す */ });
        for (const l of lines) { applyRouteText += `\n${l.text}`; materialMarks[l.key] = l.text.length; materialBlocks.push({ key: l.key, text: l.text, from: "route" }); }
      } catch (e) { console.warn("[brain-core] station-gap-lines skipped:", e instanceof Error ? e.message : String(e)); }
      // 2026-11-25 作業員A（#745・竹内さん「2手先や最善の方法・逆算してイメージ」・APPLY_ROUTE_BACKPLAN=on の時だけ・既定 off）: 申込から逆算した計画の1行（ブレインには書かせない・材料だけ）
      try {
        const bp = await import("@/app/lib/route-backplan");
        if ((bp.applyRouteBackplanOn() || bp.backplanToWriterOn()) && ar.loc?.node && !ar.loc.branch) {
          const { SCREENING_WORRY_RE: SWR } = await import("@/app/lib/apply-route-map");
          const custTexts = typedMessages.filter((m) => m.sender === "customer").slice(0, 12).map((m) => String(m.text ?? ""));
          const mvBP = resolveConditionMoveIn((pc as { move_in_time?: string | null } | null)?.move_in_time ?? null, { nowIso: new Date().toISOString() });
          const plan = bp.backplanOf({
            node: ar.loc.node as never, focus: !!customerState?.focusKey, propertiesSent: brainLedger.facts.propertiesSentCount ?? 0, estimateSent: !!brainLedger.facts.estimateSent,
            viewingScheduled: !!brainLedger.facts.viewingAppointment || !!customerState?.upcomingViewing, viewingDone: !!brainLedger.facts.viewingDone,
            viewingWish: custTexts.some((x) => /内覧|内見|見学|見に行/.test(x)), applyIntent: routeTypeNow === "apply_intent", screeningConcern: custTexts.some((x) => SWR.test(x)),
            moveInYmd: mvBP.kind === "future" ? ymdStrOf(mvBP.start.ymd) : null, todayYmd: new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10),
          });
          let bl = bp.backplanLine(plan);
          // 2026-11-27 作業員A（BACKPLAN_NEXT_STONE=on の時だけ・既定 off）: 逆算の1行に次の石を束ねる・印 backplan_next_stone
          if (bl && bp.backplanNextStoneOn()) { const ns = await import("@/app/lib/route-next-stone"); const st = ns.NEXT_STONE[ar.loc.node as keyof typeof ns.NEXT_STONE]; const tail = bp.backplanNextStoneTail(st?.label); if (tail) { bl += tail; materialMarks.backplan_next_stone = 1; } }
          // 2026-11-26 作業員A（#747 の形）: 地図の文から別の行として控えに登録（MATERIAL_PRIORITY が並べ替える単位）・材料に入れるのは APPLY_ROUTE_BACKPLAN=on の時だけ
          if (bl && bp.applyRouteBackplanOn()) { if (plan?.ahead[0]) flowMarks.bpn = plan.ahead[0]; applyRouteText += `\n${bl}`; materialMarks.route_backplan = bl.length; materialBlocks.push({ key: "route_backplan", text: `\n${bl}`, from: "route" }); }
          if (bp.backplanToWriterOn()) { routeBackplanRec = bp.backplanRecOf(plan); if (routeBackplanRec) materialMarks.backplan_to_writer = 1; /* 2026-11-27 作業員A: 書き手へ渡した番の印（BACKPLAN_TO_WRITER=on の時だけ） */ }
        }
      } catch (e) { console.warn("[brain-core] route-backplan skipped:", e instanceof Error ? e.message : String(e)); }
      // 2026-11-26 作業員A（竹内さん 11/26「パズルのように組み合わせて連鎖させていく」・CHAIN_INSIGHT_LINE=on の時だけ・既定 off）: 駅＋駅の中の状態＋前に送った AIX の組が
      //   連鎖の型（chain-patterns）に当てはまった時、見立ての1行（控えの行 chain_insight）。出力の欄は足さない（q406 の前例）
      try {
        const cpm = await import("@/app/lib/chain-patterns");
        if (cpm.chainInsightLineOn() && ar.loc) {
          const sentB: Record<string, string> = {};
          for (const x of (brainLedgerInput.recentAixRows ?? []) as Array<{ aix_type?: string | null; sent_at?: string | null; created_at?: string | null }>) { const k = String(x.aix_type ?? "").split("/")[0]; const at = x.sent_at ?? x.created_at; if (k && at && (!sentB[k] || sentB[k] < at)) sentB[k] = at; }
          const subNow = (() => { try { return substateContextOn() ? substateInContext(unrepliedTurn.text ?? "", { estimateSent: !!brainLedger.facts.estimateSent, propertiesSent: (brainLedger.facts.propertiesSentCount ?? 0) > 0 }).id : (matchSubstateOf(unrepliedTurn.text ?? "", {})?.id ?? null); } catch { return null; } })(); // 照らしの json の sub1 と同じ計算（SUBSTATE_CONTEXT=on は前提つき）
          // 気持ちは前の番の判断の記録の値（作業員L の ROUTE_MINDSET_LINE と同じ・今の番の LLM の後の値は使わない）
          const msPrev = ((opts?.prevMeta as { customer_mindset?: { state?: string | null } | null } | null | undefined)?.customer_mindset?.state) ?? null;
          const cl = cpm.chainInsightLine(cpm.featuresOf({ node: ar.loc.node, branch: ar.loc.branch, sub1: subNow, sentBefore: sentB, at: new Date().toISOString(), mindset: msPrev }));
          if (cl) { applyRouteText += `\n${cl}`; materialMarks.chain_insight = cl.length; materialBlocks.push({ key: "chain_insight", text: `\n${cl}`, from: "route" }); }
        }
      } catch (e) { console.warn("[brain-core] chain-insight skipped:", e instanceof Error ? e.message : String(e)); }
      // 2026-11-26 作業員A（#688・AIX_DICTIONARY_LINE=on の時だけ・既定 off）: 地図の次の一手の候補の AIX の前提と竹内さん本人の手本を1行（控えの行 aix_dictionary）
      try {
        const ad = await import("@/app/lib/aix-dictionary");
        if (ad.aixDictionaryAnyOn() && ar.loc?.next?.aix?.length) { const dl = ad.aixDictionaryLineFor(ar.loc.next.aix); /* 2026-12-04 作業員A（#688 の続き・AIX_DICTIONARY_FULL 既定 off）: 使う時と前提だけの6種類を足した1行 */ if (dl) { flowMarks.dct = [...new Set(ar.loc.next.aix.map((x: string) => String(x).split("/")[0]))].slice(0, 2).join("+"); /* #783 使った目印 */ applyRouteText += `\n${dl}`; materialMarks.aix_dictionary = dl.length; materialBlocks.push({ key: "aix_dictionary", text: `\n${dl}`, from: "route" }); } }
      } catch (e) { console.warn("[brain-core] aix-dictionary skipped:", e instanceof Error ? e.message : String(e)); }
      // 2026-11-26 作業員L（#728 ③・DEAL_FLOW_PRE_APPLY_LINE=on の時だけ・既定 off）: 申込準備の手前の駅に、成約データの申込の直前の一手（手打ちの返信が大半）を1行
      try {
        const df = await import("@/app/lib/deal-flow-line");
        if (df.dealFlowPreApplyLineOn() && ar.loc?.node && !ar.loc.branch) { const pl = df.dealFlowPreApplyLine(ar.loc.node); if (pl) { applyRouteText += `\n${pl}`; materialMarks.deal_flow_pre_apply = pl.length; materialBlocks.push({ key: "deal_flow_pre_apply", text: pl, from: "route" }); } }
      } catch (e) { console.warn("[brain-core] deal-flow-pre-apply skipped:", e instanceof Error ? e.message : String(e)); }
      // 2026-11-26 作業員L（#795 ③・ROUTE_MINDSET_LINE=on の時だけ・既定 off）: 前の判断の気持ち × 今の駅 → 竹内さん本人の多い一手（地図が気持ちを読む1行）
      try {
        const msm = await import("@/app/lib/mindset-station-move");
        if (msm.routeMindsetLineOn() && ar.loc?.node && !ar.loc.branch) { const prevState = ((opts?.prevMeta as { customer_mindset?: { state?: string | null } | null } | null | undefined)?.customer_mindset?.state) ?? null; const ml = msm.mindsetStationLine(ar.loc.node, prevState); if (ml) { const tm = msm.mindsetStationTopMark(ar.loc.node, prevState); if (tm) flowMarks.msm = tm; /* #795 使った目印 */ applyRouteText += `\n${ml}`; materialMarks.mindset_station = ml.length; materialBlocks.push({ key: "mindset_station", text: ml, from: "route" }); } }
      } catch (e) { console.warn("[brain-core] mindset-station skipped:", e instanceof Error ? e.message : String(e)); }
      // 2026-11-27 作業員A: 次の一手を番で選び直した番の印（APPLY_ROUTE_NEXT_BY_TURN=on の時だけ evidence に出る＝off は付かない）
      routeEvidenceMarks(ar.loc?.evidence, materialMarks, flowMarks); // 2026-12-10 作業員L2代目: 選び直しの印 route_next_by_turn と関心の葉の印 flow_marks.il（APPLY_ROUTE_INTEREST_LEAF）を外の関数で（brain-core の大きさ TS2563 のため文を増やさない）
      if (ar.loc) console.log(JSON.stringify({ tag: "brain:apply-route", conversationId, node: ar.loc.node, branch: ar.loc.branch, evidence: ar.loc.evidence, chars: ar.text.length }));
      shadowLoc = ar.loc ? { node: ar.loc.node, branch: ar.loc.branch, next: ar.loc.next ? { aix: ar.loc.next.aix ?? [] } : null } : null;
      if (ar.loc && applyRouteRecordOn()) applyRouteLocRec = { node: ar.loc.node, branch: ar.loc.branch, next: ar.loc.next?.label?.slice(0, 40) ?? null, next_aix: (ar.loc.next?.aix ?? []).slice(0, 3) };
      // 2026-11-27 作業員A（届きの印・SUBSTATE_CONTEXT=on の時だけ）: 細かい状態を前提つきで読んだ番に substate_context=1・前提で外した番に substate_context_dropped=1。
      //   下の記録（apply_route.substate）の中で付けていた印は material_marks を写した後だったので残っていなかった＝ここで先に付ける（off は何も変えない）
      if (applyRouteLocRec && substateContextOn()) { try { const sc = substateInContext(unrepliedTurn.text ?? "", { estimateSent: !!brainLedger.facts.estimateSent, propertiesSent: (brainLedger.facts.propertiesSentCount ?? 0) > 0 }); materialMarks.substate_context = 1; if (sc.droppedBy) materialMarks.substate_context_dropped = 1; } catch { /* 印だけ */ } }
    } catch (e) { console.warn("[brain-core] apply-route skipped:", e instanceof Error ? e.message : String(e)); }
  }
  viewingsText += viewingReportText;

  // H6(Fable5): ホット顧客・スタッフ要対応フラグ
  const flagParts: string[] = [];
  if (opts?.isHot) flagParts.push("ホット顧客（成約意欲高・プッシュ強めOK）");
  if (opts?.isFlagged) flagParts.push("スタッフ要対応フラグあり（自動返信不可・必ずスタッフ対応）");
  const flagsText = flagParts.length > 0 ? `\n【フラグ】${flagParts.join(" / ")}` : "";



  // system 2ブロック（静的・DB由来）は buildBrainSystemBlocks（module-level・温めと同じ関数）で作る（2026-09-24）

  // インクリメンタル分析: 前回の分析結論をコンテキストとして注入
  // 2026-09-13 2層ブレイン: 今回の発言の層は前回の判断の代わりに「前回の全体分析（JSON）」を下の freshStableText で渡す
  const prevMetaText = opts?.prevMeta && !isFreshLayer ? (() => {
    const pm = opts.prevMeta!;
    const parts: string[] = ["【前回の分析結論（差分更新の起点として参照）】"];
    if (pm.action) parts.push(`推奨アクション: ${pm.action}`);
    if (pm.note) parts.push(`ノート: ${pm.note}`);
    if (pm.closing_strategy) parts.push(`クロージング戦略: ${pm.closing_strategy}`);
    if (pm.template_hint) parts.push(`テンプレートヒント: ${pm.template_hint}`);
    if (pm.next_steps?.length) parts.push(`次のステップ: ${pm.next_steps.join(" / ")}`);
    if (pm.reply_mode) parts.push(`返信モード: ${pm.reply_mode}`);
    // 4フィールド: incremental分析で前回の返信方向・禁止トピックのコンテキストを維持
    // （注入しないと差分モードのたびにゼロから再推論され方向性が揺れる）
    // ※ key_topics は message-local リセット対象のため注入しない（前回の物件名・日付が汚染するバグ防止）
    if (pm.reply_direction) parts.push(`返信の方向性: ${pm.reply_direction}`);
    if (pm.avoid_topics?.length) parts.push(`言及禁止: ${pm.avoid_topics.join(" / ")}`);
    if (pm.urgency_appropriate === false) parts.push("緊急表現: 前回判定で使用不可（直近スタッフ送信で使用済み）");
    if (pm.recommended_tone) parts.push(`推奨トーン: ${pm.recommended_tone}`);
    if (pm.purchase_signal_level && ["soft", "strong", "peak"].includes(pm.purchase_signal_level)) parts.push(`購買シグナル（前回蓄積）: ${pm.purchase_signal_level}（この強度は維持・または新着メッセージのシグナルで更新すること。none に戻さない限りリセット禁止）`);
    const pmNgProps = (pm.property_search_params as { ng_properties?: Array<{ property_name: string; room_no: string }> } | null)?.ng_properties;
    if (pmNgProps?.length) {
      const ngNames = pmNgProps.map((p) => p.property_name + (p.room_no ? " " + p.room_no : "")).join("、");
      parts.push("NG物件（前回確定・再提案禁止）: " + ngNames + "（この情報はリセット禁止。必ず引き継ぐこと）");
    }
    const pmNgPoints = (pm.property_search_params as { ng_points?: string } | null)?.ng_points;
    if (pmNgPoints) parts.push("NG条件（前回確定）: " + pmNgPoints + "（この情報はリセット禁止）");
    if (pm.human_type_label) parts.push("顧客タイプ（前回確定）: " + pm.human_type_label + "（この情報はリセット禁止。顧客の本質的な性格・行動パターンを示す。必ず引き継ぐこと）");
    return parts.join("\n") + "\n\n";
  })() : "";

  // プロンプトキャッシュ設計:
  //   system[0]（ephemeral 1h）= ハードコード定数のみ（完全静的・学習cronの影響を受けない）
  //   system[1]（ephemeral 5m）= DB由来の恒久ルール（promptRules / knowledgePrinciples / boundaryRules）
  //   user[0] stableKnowledge = 現在空。DB動的データは全て user[1] へ移動済み。
  //     ・contractPatterns / applyingPatterns → バルクフェッチ廃止・match_reply_knowledge RAGが全カテゴリ検索
  //     ・winningPatterns → match_winning_patterns RAGに移行（会話コンテキスト最適化）
  //     ・templates → match_templates RAGに移行（会話フェーズ最適化・use_count/won_count更新でのキャッシュ破棄解消）
  //   user[1] customerSpecific（cache無し）= 上記DB動的データ + 顧客固有データ + 会話履歴
  // 2026-09-13 2層ブレイン: 今回の発言の層は「この会話の土台」（前回の全体分析 JSON・セーブポイント・お客様のプロフィール・出力の指定）を
  //   別ブロックにして、この会話専用のキャッシュ（5分）に乗せる。戦略の分析をやり直すまで変わらないので、連投・再生成の時に割引で読める
  // 2026-10-02 竹内「4はオススメでする」（キャッシュ①）: 会話専用ブロックを2つに分ける（中身は同じ・並びだけ変える）。
  //   旧は1ブロック（戦略 JSON → セーブデータ → プロファイル → 会話ストーリー → 出力の指定）で、どれか1つが変わると全部を書き直した。
  //   本番9日の実測（scripts/audit-conv-block-split.ts）: 5分以内の組の q（次の本物まで変わらない率）は 0.58。崩す主因は
  //   間に走る戦略の整理・全体分析・セーブデータ（89組中32）で、お客様の要約（プロファイル・会話ストーリーの元）が間に走ったのは 5。
  //   → A＝変わりにくい物（顧客プロファイル＋会話ストーリー＝customer_summary の時だけ変わる）を先に・印あり、
  //     B＝変わりやすい物（前回の全体分析 JSON＋セーブデータ）＋出力の指定 を後に・印あり。B が変わっても A は読める。
  //   出力の指定は「上の【前回の全体分析】は…」と戦略より下にある前提の文なので B の最後のまま（文面を1文字も変えないため）。
  //   印は system 2つ＋A＋B の4つ（上限4）。文字の集まりは旧と同じ（A＋B は旧の freshStableText を並べ替えた物）
  const freshStableA = isFreshLayer && opts?.strategy ? `${profileText}${aiSummaryNote}` : "";
  const freshStableB = isFreshLayer && opts?.strategy
    ? `${buildFreshStrategyBlock(opts.strategy)}${checkpointText}\n\n${FRESH_LAYER_OUTPUT_RULES}${thisTurnOnlyRule()}${latestSupersedesRule()}`
    : "";
  const freshStableText = `${freshStableA}${freshStableB}`;
  const stableKnowledgeText = freshStableText;
  // 2026-10-22 慣れた事は速く: 速い道（easy）の番は判断に効きにくい大きな材料（brain-fast-slow FAST_DROP_MATERIALS）を渡さない。
  //   全部の材料の版（customerSpecificTextFull）も作っておき、1回目の判断に難しさの印が出たらそれで読み直す（戻り道）。drop が空なら旧と1文字も同じ
  // 2026-11-26 作業員L（台帳 #747 MATERIAL_PRIORITY・既定 off）: 統括の入口の読み（重点・AIX の番か）と地図の駅から「まず見る3つ」を選び、on の時だけその行を材料の先頭へ。
  //   shadow は選ぶだけ（待たない＝入口が間に合っていた番だけ選べる）。on は入口を最大 4秒待つ（他の待ちと同じ intakeDoneGet）。入口が間に合わない番は今の並び
  let materialPriorityRec: { mode: import("@/app/lib/material-priority").MaterialPriorityMode; ready: boolean; keys: string[]; moved: string[]; why: string } | null = null;
  try {
    const mp = await import("@/app/lib/material-priority");
    const mpMode = mp.materialPriorityMode();
    if (mpMode !== "off" && intakeP && materialBlocks.length) {
      const run = mpMode === "on" ? await intakeDoneGet() : await Promise.race([intakeP, new Promise<null>((r) => setTimeout(() => r(null), 0))]);
      // #749 ②: 今の答えが無く、前の判断が同じお客様の番を数分以内に読んでいれば、その入口の答えを使い回す（CONDUCTOR_INTAKE_REUSE_PREV=on の時だけ）
      const ci = await import("@/app/lib/conductor-intake");
      const pmI = (opts?.prevMeta ?? null) as unknown as { conductor_intake?: { answer?: import("@/app/lib/conductor-intake").IntakeAnswer | null } | null; analyzed_msg_ts?: string | null} | null;
      const reused = !run?.answer && !!pmI?.conductor_intake?.answer && ci.intakeReusePrev({ prevAnalyzedTs: pmI?.analyzed_msg_ts, prevAt: pmI?.analyzed_msg_ts ?? null, nowCustomerTs: typedMessages.find((m) => m.sender === "customer")?.created_at ?? null, nowMs: Date.now() });
      const ans = run?.answer ?? (reused ? pmI!.conductor_intake!.answer! : null);
      const { intakeSaysAix } = await import("@/app/lib/conductor-intake");
      const pick = mp.pickFirstKeys({ focus: ans?.focus_read?.focus ?? null, saysAix: intakeSaysAix(ans), hasStation: !!applyRouteText.trim(), available: materialBlocks.map((b) => b.key) });
      let moved: string[] = [];
      if (mpMode === "on" && pick.keys.length) { const r = mp.applyMaterialPriority({ cs: customerStateBlockText, route: applyRouteText, blocks: materialBlocks, keys: pick.keys, why: pick.why }); customerStateBlockText = r.cs; applyRouteText = r.route; moved = r.moved; }
      materialPriorityRec = { mode: mpMode, ready: !!ans, keys: pick.keys, moved, why: reused ? `${pick.why}・前の読み` : pick.why }; mp.shadowLatePick(materialPriorityRec, intakeP, materialBlocks, !!applyRouteText.trim()); /* 2026-12-16 作業員W3（#747・MATERIAL_PRIORITY_SHADOW_LATE 既定 off・記録だけ） */
    }
  } catch (e) { console.warn("[brain-core] material-priority skipped:", e instanceof Error ? e.message : String(e)); }
  // #749 ①の測り（記録だけ）: 入口を始めた時刻と材料を組み終えた時刻（関数の始めからの ms）。入口の答えがその時に出ていたか
  let intakeTimingRec: { start: number | null; matEnd: number; ready: boolean } | null = null;
  try {
    if (intakeP) { const done = await Promise.race([intakeP.then((r) => !!r?.answer), new Promise<boolean>((r) => setTimeout(() => r(false), 0))]); intakeTimingRec = { start: intakeStartMs, matEnd: Date.now() - coreT0, ready: done }; }
  } catch (e) { console.warn("[brain-core] material-priority skipped:", e instanceof Error ? e.message : String(e)); }
  const fsDropSet: ReadonlySet<string> = fastSlow ? fastDrops(fastSlow.level) : new Set<string>();
  // 2026-10-27 節約①（app/lib/brain-cache-order.ts・BRAIN_CACHE_ORDER 既定 off）: 場面で決まる AIX の一覧＋アクション別ルールは、会話ごとの材料より前の独立したブロック（キャッシュの区切りつき）へ
  const cacheOrderOn = brainCacheOrderOn();
  const buildCustomerSpecific = (drop: ReadonlySet<string>): string => {
    const d = (k: string, s: string) => (drop.has(k) ? "" : s);
    return isFreshLayer
    // 2026-09-23 並べ替え（プロンプトキャッシュ）: 1フェーズで決まる物 → 2この会話で当分変わらない物 → 3毎回変わる物。
    //   DeepSeek は先頭から一致した所までをキャッシュに使い、時間の期限が無い。同じ会話の次の呼び出しは97.8%が1時間以内なので 2 までが一致する
    ? `${cacheOrderOn ? "" : `${aixCatalogText}${actionRulesText}`}${d("templates", templatesText)}${statusText}${condText}${sentPropsText}${propertySearchText}${viewingsText}${tasksText}${scheduledText}${d("examples", examplesText)}${timingText}${timeFactsText}${deadlineWordsText}${mgmtNightText}${companyFactsText}${sendReplyTimingText}${flagsText}${aixHistoryText}${ledgerText}${promiseBrainText}${seeMoreBrainText}${customerStateBlockText}${parallelSearchBrainText}${applyRouteText}${applyReadinessText}${appealTimingText}${sceneEvidenceText}${d("judgeExamples", judgeExamplesText)}${d("routeType", routeTypeText)}${d("ragKnowledge", ragKnowledgeText)}

会話履歴（[AIX:xxx 日付]=AIXツールxxxで送信済み / [AIX 日付]=AIX送信(種別不明) / [スタッフ 日付]=手動送信 / [顧客 日付]=顧客メッセージ）:
${history}`
    : `${cacheOrderOn ? "" : `${aixCatalogText}${actionRulesText}`}${d("contractExamples", contractExamplesPhaseText)}${d("winning", winningPatternsText)}${d("templates", templatesText)}${statusText}${condText}${profileText}${aiSummaryNote}${sentPropsText}${propertySearchText}${viewingsText}${tasksText}${scheduledText}${checkpointText}${d("examples", examplesText)}${prevMetaText}${timingText}${timeFactsText}${deadlineWordsText}${mgmtNightText}${companyFactsText}${sendReplyTimingText}${flagsText}${aixHistoryText}${ledgerText}${promiseBrainText}${seeMoreBrainText}${customerStateBlockText}${parallelSearchBrainText}${applyRouteText}${applyReadinessText}${appealTimingText}${sceneEvidenceText}${d("judgeExamples", judgeExamplesText)}${d("routeType", routeTypeText)}${d("ragKnowledge", ragKnowledgeText)}${latestSupersedesRule() ? `

【今回の発言の読み方】${latestSupersedesRule()}` : ""}

会話履歴（[AIX:xxx 日付]=AIXツールxxxで送信済み / [AIX 日付]=AIX送信(種別不明) / [スタッフ 日付]=手動送信 / [顧客 日付]=顧客メッセージ）:
${history}`;
  };
  const customerSpecificTextFull = buildCustomerSpecific(new Set<string>());
  const customerSpecificText = fsDropSet.size ? buildCustomerSpecific(fsDropSet) : customerSpecificTextFull;
  const fsDroppedChars = customerSpecificTextFull.length - customerSpecificText.length;
  // 2026-12-02 作業員A（BRAIN_FRESH_VOLATILE_LAST・既定 off）: 今回の層の材料を 変わりにくい物／毎回変わる物 に分ける（中身は同じ・並びだけ・分け方は brain-fresh-volatile.freshSplitFor）
  const freshSplit = isFreshLayer ? (await import("@/app/lib/brain-fresh-volatile")).freshSplitFor({ text: customerSpecificText, drop: fsDropSet, cacheOrderOn, t: {
    aixCatalog: `${aixCatalogText}${actionRulesText}`, templates: templatesText, status: statusText, cond: condText, sentProps: sentPropsText, propertySearch: propertySearchText,
    viewings: viewingsText, tasks: tasksText, scheduled: scheduledText, examples: examplesText, timing: timingText, timeFacts: timeFactsText, deadlineWords: deadlineWordsText,
    mgmtNight: mgmtNightText, companyFacts: companyFactsText, sendReplyTiming: sendReplyTimingText, flags: flagsText, aixHistory: aixHistoryText, ledger: ledgerText,
    promise: promiseBrainText, seeMore: seeMoreBrainText, customerState: customerStateBlockText, parallelSearch: parallelSearchBrainText, applyRoute: applyRouteText,
    applyReadiness: applyReadinessText, appealTiming: appealTimingText, sceneEvidence: sceneEvidenceText, judgeExamples: judgeExamplesText, routeType: routeTypeText, ragKnowledge: ragKnowledgeText,
  } }, markSink, conversationId) : null;

  // 2026-09-13: ブレインの入力のどの部分に費用がかかっているかの見張り（分析モードごとに何を渡しているかを文字数で残す）
  logWatchMaterial(JSON.stringify({   // 2026-10-08 8巡目: 見張りの行にも届いた材料の文字数を控える（line-watch-materials）
    tag: "brain:blocks", conversationId, mode: opts?.mode ?? "full", layer: isFreshLayer ? "fresh" : "combined", freshStable: freshStableText.length,
    chars: {
      prevMeta: prevMetaText.length, winning: winningPatternsText.length, actionWinRate: actionWinRateText.length, templates: templatesText.length,
      actionRules: actionRulesText.length, contractExamples: contractExamplesPhaseText.length, status: statusText.length, timing: timingText.length,
      flags: flagsText.length, aixHistory: aixHistoryText.length, ledger: ledgerText.length, sceneEvidence: sceneEvidenceText.length, judgeExamples: judgeExamplesText.length, routeType: routeTypeText.length,
      cond: condText.length, profile: profileText.length, aiSummary: aiSummaryNote.length, scheduled: scheduledText.length, tasks: tasksText.length,
      viewings: viewingsText.length, examples: examplesText.length, checkpoint: checkpointText.length, ragKnowledge: ragKnowledgeText.length,
      sentProps: sentPropsText.length, propertySearch: propertySearchText.length, history: history.length,
      customerState: customerStateBlockText.length, parallelSearch: parallelSearchBrainText.length,
      // 2026-10-22 費用の調べ: 素の入力に入るのに見張りに出ていなかった材料（AIX のボタン一覧は場面で 2.2k〜6.4k 字＝素の入力の約2割）。
      //   文字数を足すだけ（プロンプトは1文字も変えない）。scripts/audit-brain-cache-1015-materials.ts がそのまま拾う
      aixCatalog: aixCatalogText.length, companyFacts: companyFactsText.length, sendReplyTiming: sendReplyTimingText.length,
      promise: promiseBrainText.length, seeMore: seeMoreBrainText.length, applyRoute: applyRouteText.length,
      applyReadiness: applyReadinessText.length, appealTiming: appealTimingText.length,
    },
    ...applyLevelLogField(applyReadiness), // 2026-12-09 作業員D（#678・APPLY_READINESS_LEVEL_MARK 既定 off＝欄なし）: 申込の近さの段＝地図の分母
    customerStage: customerState?.stage ?? null, parallelScene: parallelSearchCtx.scene, brainScene: brainSceneOn ? brainScene : "off", ...(fastSlow ? { fs: { lv: fastSlow.level, why: fastSlow.reasons.slice(0, 3), drop: fsDroppedChars } } : {}),
    userTotal: customerSpecificText.length, staticSystem: sys.staticText.length, dynamicSystem: sys.dynamicText.length,
  }));
  // 2026-09-23 竹内「問題は個人情報を deepseek 側が読み取ること」:
  //   ブレインの材料には**他のお客様の会話（手本）**が入る。旧: この会話のお客様の名前しか伏せていなかったので、
  //   実測で8会話すべてに他のお客様の表示名（mai.t・じゅにあ 等）が残っていた（scripts/audit-brain-pii-leak.ts）。
  //   返信生成と同じ「全顧客の名前」で伏せる。短い名前・記号だけの表示名は本文を壊すので外す（3文字以上・文字を含む物だけ）
  const knownNamesForMask = (await loadKnownCustomerNames().catch(() => [] as string[]))
    .map((s) => (s ?? "").trim())
    .filter((s) => s.length >= 3 && /[一-龯ぁ-んァ-ヶA-Za-z]/.test(s));
  // 2026-10-20 確かめる人（P1 979a4c55 の見直し）: 当事者の別名（固定の呼び名 call_name・顧客管理の登録名）も伏せる。
  //   表示名を🎀に変えたお客様では、本文の「ayakaさん」が表示名と違い素のまま渡っていた。3字以上は既知の名前に、短い物は敬称つきの時だけ（駅名・物件名を壊さない）
  //   竹内さん「Claude の経路は今のまま」: 別クラウド（DeepSeek）に回る時だけ足す（Claude に回る時は今までと1文字も変わらない）
  const brainRoutesAlt = willRouteAlt(isFreshLayer ? "brain_fresh" : "brain_full", { postApply: isPostApplyStatus(convStatus) });
  const partyAliasesForMask = brainRoutesAlt ? (await loadPartyAliases(conversationId).catch(() => [] as string[])).map((s) => (s ?? "").trim()).filter(Boolean) : [];
  const knownCallNamesForMask = brainRoutesAlt ? (await loadKnownCallNames().catch(() => [] as string[])).filter((s) => s.length >= 3 && /[一-龯ぁ-んァ-ヶA-Za-z]/.test(s)) : [];
  const maskNames = [opts?.customerName, ...knownNamesForMask, ...knownCallNamesForMask, ...partyAliasesForMask.filter((s) => s.length >= 3)];
  const partyShortNames = brainRoutesAlt ? [opts?.customerName, ...partyAliasesForMask] : [];
  const maskBrain = (s: string) => maskPII(maskHonorificNames(s, partyShortNames), maskNames);
  // 2026-11-24 作業員A（#675・統括役の決め・CONDUCTOR_MATERIAL_INDEX 既定 on＝記録だけ・=off で止まる・指示書を作る番だけ）: 材料の目録。
  //   上の見張り（brain:blocks）と同じ名前で、この番のブレインの入力に有った材料の名前・字数・要点（24字・名前は伏せる）を指示書の入力に。LLM の入力は1字も変えない
  if (briefOnNow && conductorMaterialIndexOn() && !isPostApplyStatus(convStatus)) { // 申込以降は対象外（目録も抜けの印も作らない）
    try {
      briefInputs.materials = buildMaterialIndex({
        prevMeta: prevMetaText, status: statusText, timing: timingText, flags: flagsText, aixHistory: aixHistoryText, ledger: ledgerText,
        sceneEvidence: sceneEvidenceText, judgeExamples: judgeExamplesText, routeType: routeTypeText, cond: condText, profile: profileText,
        aiSummary: aiSummaryNote, scheduled: scheduledText, tasks: tasksText, viewings: viewingsText, checkpoint: checkpointText,
        ragKnowledge: ragKnowledgeText, sentProps: sentPropsText, propertySearch: propertySearchText, customerState: customerStateBlockText,
        parallelSearch: parallelSearchBrainText, companyFacts: companyFactsText, sendReplyTiming: sendReplyTimingText, promise: promiseBrainText,
        seeMore: seeMoreBrainText, applyRoute: applyRouteText, applyReadiness: applyReadinessText, appealTiming: appealTimingText,
      }, { split: ["customerState"], marks: materialMarks }).map((x) => ({ ...x, g: maskBrain(x.g) }));
    } catch (e) { console.warn(JSON.stringify({ tag: "conductor:material-index-failed", error: e instanceof Error ? e.message : String(e) })); }
  }
  // 2026-11-27 作業員L（統括役の決め・竹内さん 11/27「現状の把握…連携できるところも細かく連携」）: 中心の材料の塊の印（記録だけ・既定 on・CORE_MATERIAL_MARKS=off で止める）。
  //   今までは後から足した部品にしか印が無く、【すでに送付済みの物件】・行動台帳（送った事実）・AIX の流れ・送った御見積書・内覧・約束・登録の条件が「使ったか」を数えられなかった。
  //   材料の目録（buildMaterialIndex＝指示書の入力）の後に置く＝目録にも LLM の入力にも入らない（material_marks の記録だけ・プロンプトは1字も変わらない）
  if ((process.env.CORE_MATERIAL_MARKS ?? "").trim().toLowerCase() !== "off") {
    const core: Record<string, string> = { core_sent_props: sentPropsText, core_ledger: ledgerText, core_aix_history: aixHistoryText, core_estimate_records: estimateRecordsText, core_viewings: viewingsText, core_promise: promiseBrainText, core_cond: condText };
    for (const [k, v] of Object.entries(core)) if (typeof v === "string" && v.trim()) materialMarks[k] = v.length;
  }
  // 2026-11-27 作業員L（統括役の決め・印を足す順の1番目: L の持ち分で効く問題が辞書にある物）: 指示文や判断の後で効く部品にも「効きうる番」の印（記録だけ・その部品が on の時だけ）。
  //   COND_PICKUP_SENT_FIRST＝条件の番の決まりの文（全問に入る）が効きうるのは、送った物件がある番（送った資料で答えられる希望）
  //   TWO_STAGE_SCREENING_NO_REWRITE＝判断の後の2段の書き換えを止める部品が効きうるのは、場面が審査の問い（S3_screening）の番
  try {
    const cpp = await import("@/app/lib/cond-pickup-promise");
    if (cpp.condPickupPromiseOn() && cpp.condPickupSentFirstOn() && sentPropsText.trim()) materialMarks.cond_pickup_sent_first = 1;
    if (screeningNoRewriteEnabled() && sceneEvidence?.scene === "S3_screening") materialMarks.screening_no_rewrite_turn = 1;
  } catch { /* 印だけ・読めなくても止めない */ }
  // 2026-11-27 作業員L（#803・竹内さん 11/27「試験の質上げればもっと早く完了する」）: 昼の届きの確かめ（scripts/exam-preflight-marks.ts・LLM 0）。
  //   EXAM_MARKS_PREFLIGHT=on の時だけ、ブレインを呼ぶ前のこの時点の材料の印の鍵を1行出す（本番では立たない・記録だけ・プロンプトは変わらない）
  //   印を出したらブレインを呼ばずに止める（録音の無い呼び出しで待たない・試験の片付けは brain-exam の失敗の行の道で）
  //   試験の2層（全体の分析 m0→今回の番）の1つ目（お客様の今の番を入れる前・一番新しい通がこちら）では止めない＝今回の番の呼び出しの印だけを見る（11/27 q009 で m0 の印を見誤っていた）
  // 2026-11-27 作業員L（BRAIN_MATERIAL_PARALLEL の印・on の時だけ）: 先に始めた材料の読みの数（プロンプトは変えない＝記録の印だけ）
  if (mpf.started().length) materialMarks.material_parallel = mpf.started().length;
  shadowPreflightStop(materialMarks); // 2026-12-06 作業員A（影の比べの下見・BRAIN_SHADOW_COMPARE 既定 off）: 影の下見の流れだけ印を持って止める（本番・試験では何もしない）
  if (process.env.EXAM_MARKS_PREFLIGHT === "on" && typedMessages[0]?.sender === "customer") { console.log(`[preflight-marks] ${JSON.stringify({ conv: conversationId, keys: Object.keys(materialMarks).filter((k) => materialMarks[k] > 0).sort() })}`); throw new Error("[preflight-marks] 印だけ見る回＝ここで止めた"); }
  const maskedStableText = maskBrain(stableKnowledgeText);
  // 今回の発言の層は A・B の2ブロック（上の並べ替え）。全体分析の層は今まで通り1ブロック（今は空＝省略）
  const convBlocks = buildConvBlocks({
    isFreshLayer,
    a: isFreshLayer ? maskBrain(freshStableA) : "",
    b: isFreshLayer ? maskBrain(freshStableB) : "",
    combined: isFreshLayer ? "" : maskedStableText,
    warmCc: convBlockCacheControl(opts?.cacheWarm, cacheWarmMode()),
    // 2026-10-07 ③キャッシュ: 温めのスイッチが ON の時だけ印（5分の印は 974回書いて 61回しか読めていなかった・BRAIN_CONV_BLOCK_MARK=always で戻す）
    mark: convBlockMarkEnabled(opts?.cacheWarm, cacheWarmMode()),
  });
  // 2026-10-22 D案の核（BRAIN_D_PLAN・既定 off＝ここは素通りで今と1文字も変わらない）: 分野ごとの読み手（flash・伏せた材料だけ）が大きい材料を読み、
  //   核（このブレインの呼び出し・今と同じモデル・同じ system・同じ出力の形）は下ごしらえ＋削らない材料＋会話履歴で判断する。
  //   読み手が読めた大きい材料は目次だけにし、要る時は核が呼び戻す（need_materials）。読めなかった材料は削らない。個人情報の番は今の形（app/lib/brain-dplan.ts）
  let coreUserText = customerSpecificText;
  let dplan: null | {
    trimmed: import("@/app/lib/brain-dplan").MaterialKey[]; materials: import("@/app/lib/brain-dplan").Materials;
    readers: Array<{ k: string; ok: boolean; err: string | null; ms: number; pts: number; kf: boolean }>; readerUsd: number; readerMs: number;
    /** 3周目: 細目まで全文で渡した今の場面のボタン（核がこれ以外のボタンを選んだら一覧の全文を足して読み直す） */
    sceneButtons: string[];
  } = null;
  let dplanSkip: string | null = null;
  if (isFreshLayer && dPlanOn()) {
    try {
      const D = await import("@/app/lib/brain-dplan");
      const { altPiiSignal } = await import("@/app/lib/alt-pii-gate");
      const historyTail = `

会話履歴（[AIX:xxx 日付]=AIXツールxxxで送信済み / [AIX 日付]=AIX送信(種別不明) / [スタッフ 日付]=手動送信 / [顧客 日付]=顧客メッセージ）:
${history}`;
      // 3周目: 速い道で外した材料（fsDropSet）は部品でも外す（旧: 外した番は並びのずれで毎回回らなかった）
      const fd = (k: string, s: string) => (fsDropSet.has(k) ? "" : s);
      const mats: import("@/app/lib/brain-dplan").Materials = {
        aixCatalog: aixCatalogText, actionRules: actionRulesText, templates: fd("templates", templatesText), status: statusText, cond: condText, sentProps: sentPropsText,
        propertySearch: propertySearchText, viewings: viewingsText, tasks: tasksText, scheduled: scheduledText, examples: fd("examples", examplesText), timing: timingText,
        companyFacts: companyFactsText, sendReplyTiming: sendReplyTimingText, flags: flagsText, aixHistory: aixHistoryText, ledger: ledgerText, promise: promiseBrainText,
        seeMore: seeMoreBrainText, customerState: customerStateBlockText, parallelSearch: parallelSearchBrainText, applyRoute: applyRouteText,
        applyReadiness: applyReadinessText, appealTiming: appealTimingText, sceneEvidence: sceneEvidenceText, judgeExamples: fd("judgeExamples", judgeExamplesText), routeType: fd("routeType", routeTypeText), rag: fd("ragKnowledge", ragKnowledgeText),
      };
      // 並びのずれの歯止め: 部品を今の並びでつないだ物が今の素の入力と1文字でも違えば回さない（材料の足し忘れ・並びの変更）
      if (D.buildCoreUserText(mats, [], "", historyTail) !== customerSpecificText) dplanSkip = "材料の並びのずれ";
      // 読み手（DeepSeek）に渡す伏せ: 返信生成と同じ全顧客の名前＋当事者の別名・固定の呼び名（Claude の経路より強く・209b9a92）
      const aliases = (await loadPartyAliases(conversationId).catch(() => [] as string[])).map((s) => (s ?? "").trim()).filter(Boolean);
      const callNames = (await loadKnownCallNames().catch(() => [] as string[])).filter((s) => s.length >= 3 && /[一-龯ぁ-んァ-ヶA-Za-z]/.test(s));
      const readerNames = [...maskNames, ...callNames, ...aliases.filter((s) => s.length >= 3)];
      const maskReader = (s: string) => maskPII(maskHonorificNames(s, [opts?.customerName, ...aliases]), readerNames);
      const readerMats: import("@/app/lib/brain-dplan").Materials = {};
      for (const [k, v] of Object.entries(mats)) readerMats[k as keyof typeof mats] = maskReader(v ?? "");
      const readerHistory = maskReader(history);
      const readerTurn = maskReader(unrepliedTurn.text ?? "");
      const cutMark = conversationId ? cutoffMarkOf(await loadDeepseekCutoff(supabase, conversationId)) : { kind: "all" as const };
      const gate = D.dPlanGate({
        conversationId: conversationId ?? null,
        postApply: isPostApplyStatus(convStatus), cutoffKind: cutMark.kind,
        applicationForm: typedMessages.some((m) => isApplicationPayload(m.text ?? "")),
        personalImage: typedMessages.some((m) => m.sender === "customer" && (customerImageGroup(m.text, m.image_type) === "personal_document" || savedImageKind(m.text) === "personal_unknown" || m.image_type === "id_document")),
        parallelSecond: opts?.parallelSecond === true,
        readerText: [...Object.values(readerMats), readerHistory, readerTurn].join("\n"),
        piiSignal: altPiiSignal,
      });
      if (!dplanSkip && !gate.ok) dplanSkip = gate.reason;
      if (!dplanSkip) {
        const t0 = Date.now();
        const { runDPlanReaders } = await import("@/app/lib/brain-dplan-server");
        const readerKeys = D.dPlanReaders();
        const results = readerKeys.length ? await runDPlanReaders({ conversationId: conversationId ?? null, materials: readerMats, historyText: readerHistory, turnText: readerTurn, piiSignal: altPiiSignal, readers: readerKeys }) : [];
        // 3周目: 返信か AIX かの証拠（送った物件・物件の探し・ナレッジ・台帳・AIX の履歴…）は外さない（NEVER_TRIM）。
        //   縮めるのは AIX のボタン一覧の「場面の外のピッカーの細目」だけで、場面の読みが弱くて全部を出した番だけ（読み手の候補では縮めない＝偏らせない）
        const trimmed: import("@/app/lib/brain-dplan").MaterialKey[] = D.trimmedKeys(results, mats);
        const replace: import("@/app/lib/brain-dplan").Materials = {};
        const { catalogSceneButtons } = await import("@/app/lib/aix-catalog");
        const sceneButtons = brainScene ? catalogSceneButtons(brainScene) : [];
        if (brainScene && D.isUncertainFullCatalog(mats.aixCatalog ?? "")) {
          const cc = D.compactCatalogByScene(mats.aixCatalog ?? "", sceneButtons);
          // 縮めて減るのが小さい番（場面 other 等でほとんどのボタンが場面の中）は縮めない＝食い違いの読み直しの方が高くつく（試験 dp3-on6: 平均 −180字で読み直し1回）
          if ((mats.aixCatalog ?? "").length - cc.length >= D.DPLAN_CATALOG_MIN_SAVE) { replace.aixCatalog = cc; trimmed.push("aixCatalog"); }
        }
        // 核には伏せる前の材料（今と同じ maskBrain を後で全体に掛ける）。下ごしらえは読み手の答え（伏せた材料から作った物）
        coreUserText = D.buildCoreUserText(mats, trimmed, D.digestBlock(results, trimmed, mats), historyTail, replace);
        dplan = {
          trimmed, materials: mats, readerUsd: results.reduce((a, r) => a + r.usd, 0), readerMs: Date.now() - t0, sceneButtons,
          readers: results.map((r) => ({ k: r.key, ok: r.ok, err: r.error, ms: r.ms, pts: r.out?.points.length ?? 0, kf: !!r.out?.keepFull })),
        };
      }
    } catch (e) {
      dplanSkip = `失敗: ${(e instanceof Error ? e.message : String(e)).slice(0, 120)}`;
      coreUserText = customerSpecificText;
      dplan = null;
    }
    console.log(JSON.stringify({ tag: "brain:dplan", conversationId, ran: !!dplan, skip: dplanSkip, fullChars: customerSpecificText.length, sentChars: coreUserText.length,
      trimmed: dplan?.trimmed ?? [], readers: dplan?.readers ?? [], readerUsd: dplan ? Math.round(dplan.readerUsd * 1e6) / 1e6 : 0, readerMs: dplan?.readerMs ?? 0 }));
  }
  // 2026-10-23 優先順位の段の材料の取り寄せ（BRAIN_PRIORITY_RETRIEVAL・STEP が on の時だけ）: 場面 → 竹内さんの決定（P0 は必ず先頭・P1 の決定を上位 k）＋状況の材料の目次。
  //   決まった計算（語と札）で引く＝外のサービスに会話を送らない。会話のキャッシュのブロックの後ろ・素の入力の前に置く（前置きのキャッシュは崩さない）。何を引いたかは meta.priority_step.pulled → digest.pr
  let priorityPulled: PriorityStepRecord["pulled"] | undefined;
  let priorityPulledText = "";
  let ownerBookCards: string[] | undefined; // 2026-12-01 作業員A（D の見つけ）: 考え方の本で引いたカードの id（記録だけ）
  if (BRAIN_PRIORITY_STEP_ON && priorityRetrievalOn()) {
    const { pullPriorityKb, lastStaffOf } = await import("@/app/lib/brain-priority-server");
    const sceneNow: string | null = brainScene ?? resolveReplyScene({ customerText: unrepliedTurn.text ?? "" }).scene ?? null;
    // 2026-12-01 作業員L（#902・BRAIN_PRIORITY_KB_SITUATION・既定 off）: 番の事実（台帳の見積・物件・内覧・残った約束・段）。off の時は使わない／12/23 W1（#818 R2）: 前のこちらの通 lastStaff（BRAIN_KB_SIT_CONTEXT の時だけ使う・ac338e01）
    const pulled = await pullPriorityKb(supabase, sceneNow, unrepliedTurn.text ?? "", {
      hasImage: unrepliedTurn.hasImage, estimateSent: brainLedger.facts.estimateSent, propertiesSent: brainLedger.facts.propertiesSentCount,
      viewingBooked: viewings.some((v) => v.status === "scheduled"), promiseOpen: !!promiseBrainText.trim(), status: convStatus, firstContact: convStatus === "first_reply", lastStaff: lastStaffOf(typedMessages),
      ...(await import("@/app/lib/kb-sit-turn-qual")).kbSitTurnQualFacts({ messages: brainLedgerInput.messages, aixRows: brainLedgerInput.recentAixRows, pickupReady: pickupReadyMaterial, propertyThreadNote: propertyThreadNoteText, status: convStatus, turnText: unrepliedTurn.text ?? "" }), // 2026-12-24 作業員W2（統括役 案2・BRAIN_KB_SIT_TURN_QUAL 既定 off＝{}・分岐と try は部品の中・ac338e01）
    });
    { const nSit = pulled.rows.filter((r) => r.sit).length; if (nSit) materialMarks.kb_situation = nSit; }
    const sit = {
      promise: !!promiseBrainText.trim(), sentProps: sentProps.length, customerMemory: !!customerStateBlockText.trim(), examples: examples.length,
      judgeExamples: judgeExamplesText.split("\n- ").length - 1, timing: !!timingText.trim(), applyRoute: !!applyRouteText.trim(),
    };
    priorityPulledText = renderPulledBlock(sceneNow, pulled.rows, sit);
    priorityPulled = { kb: pulled.rows.map((r) => r.id.slice(0, 8)), scene: sceneNow, sit, chars: priorityPulledText.length, ms: pulled.ms, ...(pulled.err ? { err: pulled.err } : {}) };
    logWatchMaterial(JSON.stringify({ tag: "brain:priority-pulled", conversationId, ...priorityPulled })); // 2026-10-28 E: 引いた設計知見の id を見張りの行にも控える（ログは今まで通り出る）
    // 2026-11-11 作業員9（KB cc284695・60931c54 竹内さんの土台・統括役の段取り）: BRAIN_OWNER_BOOK=on（既定 off）の時だけ、竹内さんの考え方の本（決まり＋なぜ＋しない）を
    //   場面の札・お客様の文との近さ・状況の印（物件を指すか・もう送ったか・約束済みか）で最大3枚引いて同じブロックの後ろに足す。2.5秒まで・無ければ足さない
    try {
      const { ownerBookBrainOn } = await import("@/app/lib/owner-thinking-book");
      if (ownerBookBrainOn(sceneNow)) {
        const { ownerBookForTurn } = await import("@/app/lib/owner-thinking-book-server");
        const lastStaffForBook = typedMessages.find((m) => m.sender !== "customer" && !!(m.text ?? "").trim())?.text ?? null;
        const ob = await Promise.race([
          ownerBookForTurn(supabase, { scene: sceneNow, customerTurn: unrepliedTurn.text ?? "", lastStaff: lastStaffForBook, sentProps: sentProps.length, promise: !!promiseBrainText.trim(), forWho: "brain" }),
          new Promise<null>((r) => setTimeout(() => r(null), 2_500)),
        ]);
        if (ob?.block) priorityPulledText = priorityPulledText ? `${priorityPulledText}\n\n${ob.block}` : ob.block;
        // 2026-12-01 作業員A（D の見つけ・統括役の頼み）: 引いたカードの id を meta・digest（obc）・印に残す（記録だけ・中身とプロンプトは変えない）。ブロックが材料に入った番だけ
        if (ob?.block && ob.cards.length) { ownerBookCards = ob.cards.map((c) => c.id8); materialMarks.owner_book_cards = ob.cards.length; }
        logWatchMaterial(JSON.stringify({ tag: "brain:owner-book", conversationId, scene: sceneNow, cards: ob?.cards.map((c) => c.id8) ?? [], marks: ob?.marks ?? null, ms: ob?.ms ?? null, timeout: ob === null, ...(ob?.err ? { err: ob.err } : {}) }));
      }
    } catch (e) { console.warn("[brain-core] owner-book skipped:", e instanceof Error ? e.message : String(e)); }
  }
  const sceneBlockText = cacheOrderOn ? maskBrain(`${aixCatalogText}${actionRulesText}`) : "";
  const withScene = <T extends { type: "text"; text: string }>(uc: T[]) => (cacheOrderOn ? withSceneBlock(uc as never, sceneBlockText, sys.blocks.length) : uc);
  // 2026-12-01 作業員L（統括役の頼み・BRAIN_FRESH_STABLE_ORDER・段階で読む・既定 off）: 今回の層は B（前回の全体分析・セーブデータ・出力の指定）を最後へ（app/lib/brain-fresh-order.ts）。off は今と1字も同じ
  const freshOrderOn = isFreshLayer && (await import("@/app/lib/brain-fresh-order")).brainFreshStableOrderOn();
  const freshOrdered = async (rest: Array<{ type: "text"; text: string }>) => {
    const { freshStableOrder } = await import("@/app/lib/brain-fresh-order");
    const r = freshStableOrder(convBlocks, rest, { on: freshOrderOn, isFreshLayer, hasA: !!freshStableA.trim() });
    if (r.moved) materialMarks.fresh_stable_order = 1;
    return r.blocks;
  };
  // 2026-12-02 作業員A（BRAIN_FRESH_VOLATILE_LAST）: 分けた時は [変わりにくい物（区切り）, A, B, 引いた知見, 毎回変わる物]。D 案で材料を差し替えた番は今まで通り
  let userContent = freshSplit && coreUserText === customerSpecificText ? withScene((await import("@/app/lib/brain-fresh-volatile")).freshVolatileBlocks({
    stable: maskBrain(freshSplit.stable), conv: convBlocks,
    mid: priorityPulledText ? [{ type: "text" as const, text: maskBrain(priorityPulledText) }] : [],
    volatile: maskBrain(brainMaterialSelfReportOn() ? `${freshSplit.volatile}\n\n${MATERIAL_SELF_REPORT_INSTRUCTION}` : freshSplit.volatile),
  })) : withScene(await freshOrdered([
    ...(priorityPulledText ? [{ type: "text" as const, text: maskBrain(priorityPulledText) }] : []),
    // 2026-10-29 材料の自己申告（記録だけ・BRAIN_MATERIAL_SELF_REPORT=off で止める）: 指示は最後のブロックの末尾＝前置きのキャッシュは崩さない
    { type: "text" as const, text: maskBrain(brainMaterialSelfReportOn() ? `${coreUserText}

${MATERIAL_SELF_REPORT_INSTRUCTION}` : coreUserText) },
  ]));
  // 2026-12-09 作業員D（AIX_MISSING_BRAIN・既定 off）: 人だけが知る情報の話題の番だけ、合う AIX が無い時に aix_missing を書く頼みを最後の別ブロックに（キャッシュの外・off は同じ配列）
  userContent = withAixMissingCue(userContent, unrepliedTurn.text);
  // 2026-11-15 作業員L（統括の土台②・KB 878a2f0b q091）: 材料どうしの食い違いの見張り（記録だけ・BRAIN_MATERIAL_CLASH=shadow・既定 off）。
  //   送る文（system と user）をそのまま読むだけで、送る文は1文字も変えない。決まった形の網（LLM なし）
  let materialClashRec: import("@/app/lib/material-clash").MaterialClash | null = null;
  if (isFreshLayer && materialClashMode() === "shadow") {
    try {
      const uText = (userContent as Array<{ text?: string }>).map((b) => (typeof b.text === "string" ? b.text : "")).join("\n");
      materialClashRec = detectMaterialClash({ system: `${sys.staticText}\n${sys.dynamicText}`, user: uText });
      const dg = materialClashDigest(materialClashRec);
      console.log(JSON.stringify({ tag: "brain:material-clash", conversationId, ...dg }));
    } catch (e) { console.warn("[brain-core] material-clash skipped:", e instanceof Error ? e.message : String(e)); }
  }
  // 2026-11-15 作業員L（BRAIN_SITUATION_NOW・既定 off・記録だけ）: 今の状況の記録を1つに（送った事・確認した事・前に送った文の項目・開いている約束・食い違い）。
  //   要件（asks・this_turn）は作業員M の要件の帳面が meta に入った後（後処理）で足す
  let situationNowRec: import("@/app/lib/situation-now").SituationNow | undefined;
  try {
    const sn = await import("@/app/lib/situation-now");
    if (sn.situationNowOn()) {
      const el = await import("@/app/lib/exchange-ledger");
      const exchange = el.buildExchangeLedger({ msgs: typedMessages, aix: aixLogs.filter((a): a is AixLog & { aix_type: string } => !!a.aix_type), nowMs: Date.now() });
      situationNowRec = sn.buildSituationNow({ timeline: situationTimelineRec, facts: (recordedFacts ?? []) as never, aix: aixLogs as never, exchange, clash: materialClashRec, nowMs: Date.now() });
      // 2026-11-23 作業員A（#648 の点検の印・記録だけ）: OUR_PARTS_PROMISE_WIDE=on で足した約束の網（交渉する・電話する）に当たった項目の数（off の時は付かない）
      const opw = await import("@/app/lib/our-part-types");
      if (opw.ourPartsPromiseWideOn()) { const wideLabels = new Set(Object.values(opw.PROMISE_WIDE_PARTS).map((p) => p.label)); const nWide = (situationNowRec?.our_items ?? []).filter((o) => wideLabels.has(o.label)).length; if (nWide) materialMarks.our_parts_wide = nWide; }
      console.log(JSON.stringify({ tag: "brain:situation-now", conversationId, ...sn.situationNowDigest(situationNowRec) }));
    }
  } catch (e) { console.warn("[brain-core] situation-now skipped:", e instanceof Error ? e.message : String(e)); }
  // 2026-10-02 温めのスイッチ: 会話専用ブロックの指紋を控える（brain_decision_logs.digest.cw.h＝次の本物まで変わらない率 q を監査で測る）。
  //   分けた後は最初の印のブロック（A・無ければ B）の指紋＝温めが読み直す範囲。
  //   mode=on で ON の時は、本物が送るバイト列（model・thinking・system・最初の会話専用ブロック）を温め用に残す（送った後・応答は待たせない）
  const convPrefixHash = isFreshLayer && convBlocks.length ? shortHash(convBlocks[0].text) : null;
  if (conversationId) convPrefixHashOf.set(conversationId, convPrefixHash);
  const saveConvWarmAfterCall = isFreshLayer && conversationId && opts?.cacheWarm?.on && cacheWarmMode() === "on" && convBlocks.length > 0
    ? () => { const base = brainRequestBase(sys); void saveConvWarmPrefix(conversationId, { model: base.model, thinking: base.thinking, system: base.system, convBlock: convBlocks[0] }).catch(() => {}); }
    : null;

  // 2026-09-23 竹内「ブレインのフル分析はクロードやけど、毎回の限定的な分析の部分は DeepSeek が行う形は出来るのか？」:
  //   経路の名札を層で分ける（brain_fresh＝毎回の分析 ／ brain_full＝会話全体の分析）。
  //   これで LLM_ALT_ACTIONS に brain_fresh だけ書けば、毎回の分析だけを別クラウドに回せる（全体の分析は Claude のまま）。
  //   申込以降の会話は回さない（竹内「申込以降はいれない」）。会話 ID も残して、どちらのモデルが判断したか後から追えるようにする
  /** 2026-10-15 追加の調査（brain-deep-check）の記録。digest.dc に残す */
  let deepCheckInfo: { by: string | null; topics: string[]; src: string[]; second: boolean; changed: boolean | null; before?: string | null; after?: string | null } | null = null;
  /** 2026-10-22 慣れた事は速く・難しい事はじっくり（brain-fast-slow）の記録。meta.fast_slow → digest.fs に残す */
  let fastSlowRecord: FastSlowRecord | null = null;
  const brainHeaders: Record<string, string> = {
    [LLM_ACTION_HEADER]: isFreshLayer ? "brain_fresh" : "brain_full",
    // 2026-11-30 作業員L（#670 ①）: 場面ごとの切り替えの表が読む場面（brain_decision_logs の scene_key と同じ計算・英字）。表が off なら何もしない
    ...(unrepliedTurn.text?.trim() ? { "x-sumora-scene": resolveReplyScene({ customerText: unrepliedTurn.text }).scene } : {}),
    ...(conversationId ? { [LLM_CONVERSATION_HEADER]: conversationId } : {}),
    ...(isPostApplyStatus(convStatus) ? { [LLM_POST_APPLY_HEADER]: "1" } : {}),
  };
  try {
    // 2026-09-24: 鍵に入る部分（model・thinking・system 2ブロック＝static 1h＋DB由来 1h）は brainRequestBase（温めと同じ関数）。
    //   ここに system の文字列を直接書かない（温めと1文字でも違うと「毎回読めているつもりで毎回書いている」状態になる）
    // 2026-09-13 RAG 監査: 旧 5m は45回中12回で書き直し（直前の呼び出しから5分13秒〜51分）＝ブレイン入力費用の約11%の損。
    //   内容が変われば TTL に関係なくキャッシュは外れるので、5m にする利点は無い → 1h
    // 2026-12-29 作業員W1（#2064 案2・統括役 16:44 の決め・竹内さん KB P1 253a706b・BRAIN_READ_FIRST・段で読む・既定 off）: callBrain の式だけを入れ物（app/lib/brain-read-first.ts）に替えた。
    //   off・2回目以降の呼び出しは send(userContent, headers)＝今と1字も同じ送る文。on の最初の1回だけ ② 読む（地図と木の行を外す）→ ③〜⑤ の数 → 一手 の2回（1回目が使えない番は今の1回に合流）。flow: flowMarks＝判断の記録 digest.rfs（② の読みの駅と決まりの駅）の元・on の脚だけ書く（12/29 17時台）。12/29 18時台: ② の形の3案（案1 BRAIN_READ_INTAKE・案3 BRAIN_READ_ORDER も既定 off）・intake: intakeP＝案1 が待つ入口の統括の答え（入れ子の矢印の中・文と分かれ道は増えない）
    const callBrain = brainReadFirstCaller({
      send: (content: typeof userContent, headers: Record<string, string>) => client.messages.create({
        ...brainRequestBase(sys),
        max_tokens: 4000,
        messages: [{ role: "user", content }],
      }, { headers }),
      content: () => userContent,
      headers: brainHeaders,
      turn: () => ({ fresh: isFreshLayer, postApply: isPostApplyStatus(convStatus), route: applyRouteText, mask: maskBrain, ruleNode: shadowLoc?.node ?? null, customerText: unrepliedTurn.text ?? "", conversationId: conversationId ?? null, marks: materialMarks, flow: flowMarks, intake: intakeP, turnMsg: typedMessages[0] }), // 2026-12-30 作業員W1（#2003 L2 の3段目）: turnMsg＝今の番の最後の発言（② の読みの駅の地図の行が似た番の行を同じ鍵で引く・値を入れるだけ）
    });
    // 2026-11-13 作業員5（BRAIN_DEPTH_V2=on・浅い番だけ・記録）: 浅い番を軽くしたら呼び出しの字数がどれだけ減るか（前＝今・後＝今の番の塊だけ）
    if (depthRec?.v2 && depthRec.depth === "light") {
      const tx = (b: { text?: string }) => (typeof b.text === "string" ? b.text.length : 0);
      const blocks = userContent as Array<{ text?: string }>;
      const cost = depthCostRecord("light", { sysChars: sys.staticText.length + sys.dynamicText.length, convChars: blocks.slice(0, -1).reduce((a, b) => a + tx(b), 0), turnChars: blocks.length ? tx(blocks[blocks.length - 1]) : 0 });
      if (cost) { depthRec = { ...depthRec, cost }; console.log(JSON.stringify({ tag: "brain:depth-cost", conversationId, reason: depthRec.reason, ...cost })); }
    }
    let response = await callBrain();

    // キャッシュHIT/MISS ログ（Vercelログで確認可能・コスト診断用）
    const usageAny = response.usage as unknown as Record<string, number>;
    const cacheRead = usageAny.cache_read_input_tokens ?? 0;
    const cacheCreation = usageAny.cache_creation_input_tokens ?? 0;
    const inputTokens = response.usage.input_tokens ?? 0;
    if (cacheRead > 0) {
      // 2026-09-13: HIT の時も書き込み（created）を出す（DB ブロックだけ書き直した回が HIT に見えて分からなかった）
      console.log(`[brain-core] cache HIT  conv=${conversationId} read=${cacheRead} created=${cacheCreation} input=${inputTokens}`);
    } else {
      console.log(`[brain-core] cache MISS conv=${conversationId} created=${cacheCreation} input=${inputTokens}`);
    }
    logLlmUsage("brain", response.usage, { conversationId, mode: isFreshLayer ? "fresh" : (opts?.mode ?? "full") });
    // 2026-10-02 温めのスイッチ（mode=on・ON の時だけ）。別クラウドに回った回（DeepSeek）は Claude の蓄えが無いので残さない
    if (saveConvWarmAfterCall && String((response as { model?: string }).model ?? "").startsWith("claude")) saveConvWarmAfterCall();

    // claude-sonnet-5 はextended thinkingを使うためcontent[0]がthinking型になることがある
    // content.find()でtextブロックを確実に取得する
    // M2(Fable5): 最初の { 〜 最後の } を抽出（旧 non-greedy 正規表現は最初の } で切れる罠があった）
    // 2026-09-13 監査 H-4: 出力の JSON が読めずに判断を失っていた（「Expected ':' after property name」→ T3）。
    //   文字列内の生の改行は直して読み、それでも読めず途中で切れていない（max_tokens でない）時は1回だけ呼び直す
    // 2027-01-01 作業員W1（#2193 案1）: 読みの正本は checkpoint-format の parseBrainJsonText（試験の録音の「1番目に固定」の読めるかと同じ1つの物・名前だけ）
    const tryParseBrainJson = parseBrainJsonText;
    let raw = response.content.find((c) => c.type === "text")?.text ?? "";
    let parsedAny = tryParseBrainJson(raw);
    if (!parsedAny && response.stop_reason !== "max_tokens") {
      console.warn(JSON.stringify({ tag: "brain:json-retry", conversationId, stop: response.stop_reason, raw_len: raw.length }));
      response = await callBrain();
      logLlmUsage("brain:retry", response.usage, { conversationId });
      raw = response.content.find((c) => c.type === "text")?.text ?? "";
      parsedAny = tryParseBrainJson(raw);
    }
    // 2026-10-22 D案: 核が目次の材料を呼び戻した時だけ、その材料を最後に足してもう1回（1回だけ・同じ前置き＝キャッシュの範囲はそのまま）
    if (dplan && parsedAny) {
      let need = parseNeedMaterials(parsedAny, dplan.trimmed);
      // 3周目: 指揮官（核）が自分で呼び戻した（asked）か、細目を縮めたボタンを選んだ食い違い（mismatch）で一覧の全文を足したか
      let recallBy: "asked" | "mismatch" | null = need.length ? "asked" : null;
      if (!need.length && dplan.trimmed.includes("aixCatalog") && pickedCompressedButton(parsedAny.aix, dplan.sceneButtons, dplan.materials.aixCatalog ?? "")) {
        need = ["aixCatalog"]; recallBy = "mismatch";
      }
      const usage1 = response.usage as unknown as Record<string, number>;
      let usage2: Record<string, number> | null = null;
      let recallFallback = false;
      if (need.length) {
        const second = await client.messages.create({
          ...brainRequestBase(sys),
          max_tokens: 4000,
          messages: [{ role: "user", content: [...userContent, { type: "text" as const, text: maskBrain(recalledBlock(need, dplan.materials)) }] }],
        }, { headers: brainHeaders });
        logLlmUsage("brain:dplan-recall", second.usage, { conversationId, mode: "fresh" });
        usage2 = second.usage as unknown as Record<string, number>;
        const p2 = tryParseBrainJson(second.content.find((c) => c.type === "text")?.text ?? "");
        // 2回目が読めなければ削らない全文で今の形の1回（安全側）
        if (p2 && !parseNeedMaterials(p2, dplan.trimmed).length) { parsedAny = p2; response = second; }
        else {
          recallFallback = true;
          const full = await client.messages.create({ ...brainRequestBase(sys), max_tokens: 4000, messages: [{ role: "user", content: [...convBlocks, { type: "text" as const, text: maskBrain(customerSpecificText) }] }] }, { headers: brainHeaders });
          logLlmUsage("brain:dplan-fallback", full.usage, { conversationId, mode: "fresh" });
          parsedAny = tryParseBrainJson(full.content.find((c) => c.type === "text")?.text ?? "");
          response = full;
        }
      }
      const u = (x: Record<string, number> | null) => x ? { in: x.input_tokens ?? 0, read: x.cache_read_input_tokens ?? 0, write: x.cache_creation_input_tokens ?? 0, out: x.output_tokens ?? 0 } : null;
      console.log(JSON.stringify({ tag: "brain:dplan-core", conversationId, recall: need, recallBy, recallFallback, sentChars: coreUserText.length, fullChars: customerSpecificText.length, u1: u(usage1), u2: u(usage2), model: String((response as { model?: string }).model ?? "") }));
    }
    if (!parsedAny) {
      console.warn("[brain-core] analyzeConversation abort: Claude returned no parsable JSON", conversationId,
        "stop_reason:", response.stop_reason,
        "content_len:", response.content.length,
        "content[0]_type:", response.content[0]?.type ?? "undefined",
        "raw:", raw.slice(0, 300));
      return null;
    }

    // 2026-09-23 影の比較（10会話・同じ入力で Claude と DeepSeek を走らせた）で、DeepSeek が1件だけ
    //   reply_direction を空で返した（お客様が気に入った物件を送ってきた＝御見積書の場面）。
    //   返信の方向が空だと下書きの芯が無くなるので、**別クラウドに回した時だけ** Claude で取り直す。
    //   名札を brain_fresh 以外にすると差し替えの対象から外れる（llm-alt-provider.shouldRouteAlt）。
    //   歯止めは出口の1か所だけ・条件は「空かどうか」の一本（設計知見「出口の決定論」）。
    if (
      isFreshLayer &&
      !String((parsedAny as Record<string, unknown>).reply_direction ?? "").trim() &&
      willRouteAlt("brain_fresh", { postApply: isPostApplyStatus(convStatus) })
    ) {
      console.warn(JSON.stringify({ tag: "brain:alt-empty-direction", conversationId }));
      const retry = await callBrain({ ...brainHeaders, [LLM_ACTION_HEADER]: "brain_fresh_claude" });
      logLlmUsage("brain:alt-empty-direction", retry.usage, { conversationId });
      const retryParsed = tryParseBrainJson(retry.content.find((c) => c.type === "text")?.text ?? "");
      // 2026-10-16 竹内さん（弱い所③）: 旧は取り直しの答えを丸ごと採用＝最初の答えの道（返信／約束／AIX の種類）ごと入れ替わっていた。
      //   取り直すのは「方向が空」だけなので、道は最初の答えのまま残し、方向（と方向に付く欄）だけ取り直しから入れる（brain-route-keep.ts・戻す BRAIN_EMPTY_DIRECTION_KEEP_ROUTE=off）
      if (retryParsed && String(retryParsed.reply_direction ?? "").trim()) {
        const { mergeEmptyDirectionRetry, emptyDirectionKeepRouteEnabled } = await import("@/app/lib/brain-route-keep");
        parsedAny = emptyDirectionKeepRouteEnabled() ? mergeEmptyDirectionRetry(parsedAny, retryParsed) : retryParsed;
      }
    }

    // 2026-10-22 慣れた事は速く・難しい事はじっくり（brain-fast-slow.ts・既定 off）:
    //   速い道の戻り道: 材料を減らした1回目の判断に難しさの印（依頼2つ以上・材料が足りない・約束／AIX・物件の名指し）があれば、全部の材料で読み直す（以降の追加の調査も全部の材料）。
    //   じっくりの道: 難しい番で1回目の判断が受け止めだけでない時、同じ入力でもう1回。道（依頼ごとの route・AIX・返信か AIX か）が割れたら3回目で多数決。
    //     3つとも違えば1回目のまま split（下書きの自信 reader_split＝低に寄る・自動返信は人に残す）
    if (fastSlow) {
      if (fastSlow.level !== "normal") materialMarks.fast_slow = fastSlow.level === "hard" ? 2 : 1; // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）（easy=1・hard=2＝材料か2回目が変わる番）
      fastSlowRecord = { v: BRAIN_FAST_SLOW_VERSION, lv: fastSlow.level, why: fastSlow.reasons.slice(0, 4), ...(fsDroppedChars ? { drop: fsDroppedChars } : {}) };
      const parseOf = (r: Awaited<ReturnType<typeof callBrain>>) => {
        const p = tryParseBrainJson(r.content.find((c) => c.type === "text")?.text ?? "");
        return p && String(p.reply_direction ?? "").trim() ? p : null;
      };
      try {
        if (fsDroppedChars > 0) {
          const up = fastEscapeReason(parsedAny);
          if (up) {
            userContent = withScene(await freshOrdered([{ type: "text" as const, text: maskBrain(customerSpecificTextFull) }]));
            const full = await callBrain();
            logLlmUsage("brain:fast-escape", full.usage, { conversationId, mode: isFreshLayer ? "fresh" : (opts?.mode ?? "full") });
            const fp = parseOf(full);
            if (fp) parsedAny = fp;
            fastSlowRecord = { ...fastSlowRecord, up, runs: 2 };
          }
        } else if (fastSlow.level === "hard" && brainSlowSecondEnabled() && fastEscapeReason(parsedAny)) {
          const answers: Record<string, unknown>[] = [parsedAny];
          const fps: string[] = [routeFingerprint(parsedAny)];
          const ask = async (k: number) => {
            const r = await callBrain();
            logLlmUsage("brain:slow-second", r.usage, { conversationId, mode: isFreshLayer ? "fresh" : (opts?.mode ?? "full"), run: k });
            const p = parseOf(r);
            answers.push(p ?? {});
            fps.push(p ? routeFingerprint(p) : `∅${k}`); // 読めない答えはどれとも揃わない
          };
          await ask(2);
          if (fps[1] !== fps[0]) await ask(3);
          const m = pickMajority(fps);
          if (m.pick > 0 && Object.keys(answers[m.pick]).length) parsedAny = answers[m.pick];
          fastSlowRecord = { ...fastSlowRecord, runs: fps.length, pick: m.pick + 1, split: m.split, fps: fps.map((f) => f.slice(0, 60)) };
        }
      } catch (e) {
        console.warn("[brain-core] fast-slow second look skipped:", conversationId, e instanceof Error ? e.message : String(e));
      }
      console.log(JSON.stringify({ tag: "brain:fast-slow", conversationId, ...fastSlowRecord }));
    }

    // 2026-10-15 竹内さん（設計知見 56ecf24a・P1）「自信が無い時・根拠が見つからない時は深く調査する…全部に毎回かけない」:
    //   1回目の判断で根拠の足りない依頼（ブレインの gap="material"／網＝約束にした依頼が資料で答えられる型）がある時だけ、
    //   足りない種類の材料を追加で引き（ブレインの言い換え・current_property で網と対象を引き直す・古い履歴の該当行）、新しい材料があればもう1回だけ判断させる。
    //   返信か約束かは2回目のブレインが決める（P0 9eb6aa9c）。管理会社しか知らない事・申込以降はかけない。戻す BRAIN_DEEP_CHECK=off
    try {
      const { decideDeepCheck, deepCheckBlock, adoptSecondJudgement } = await import("@/app/lib/brain-deep-check");
      const dc = decideDeepCheck({ parsed: parsedAny, customerText: unrepliedTurn.text ?? "", postApply: isPostApplyStatus(convStatus) });
      if (dc.run) {
        const { loadDeepCheckMaterial } = await import("@/app/lib/brain-deep-check-server");
        const mat = await loadDeepCheckMaterial({
          conversationId, queries: dc.queries, topics: dc.topics, customerText: unrepliedTurn.text ?? "",
          currentProperty: typeof parsedAny.current_property === "string" ? parsedAny.current_property : null,
          fallbackTarget: focusRoomForMaterial, alreadyGiven: fastSlowRecord?.up ? customerSpecificTextFull : customerSpecificText, turnStartIso: lastStaffAtIso ?? null, account: convAccount,
        });
        deepCheckInfo = { by: dc.by, topics: dc.topics, src: mat.sources, second: false, changed: null };
        if (mat.notes.length) {
          const block = deepCheckBlock({ queries: dc.queries, notes: mat.notes });
          const second = await client.messages.create({
            ...brainRequestBase(sys),
            max_tokens: 4000,
            messages: [{ role: "user", content: [...userContent, { type: "text" as const, text: maskBrain(block) }] }],
          }, { headers: brainHeaders });
          logLlmUsage("brain:deep-check", second.usage, { conversationId, mode: isFreshLayer ? "fresh" : (opts?.mode ?? "full") });
          const secondParsed = tryParseBrainJson(second.content.find((c) => c.type === "text")?.text ?? "");
          if (secondParsed && String(secondParsed.reply_direction ?? "").trim()) {
            const before = rawContractRouteDigest((parsedAny as { turn_contract?: unknown }).turn_contract);
            const after = rawContractRouteDigest((secondParsed as { turn_contract?: unknown }).turn_contract);
            // 返信で答えた依頼が増えた時だけ2回目を使う（増えない時は1回目のまま＝AIX の種類・2段の印を揺らさない）
            const adopt = adoptSecondJudgement(parsedAny, secondParsed, dc.queries).adopt;
            deepCheckInfo = { ...deepCheckInfo, second: adopt, changed: adopt && (before !== after || String(parsedAny.aix ?? "") !== String(secondParsed.aix ?? "")), before, after };
            if (adopt) parsedAny = secondParsed;
          }
        }
        console.log(JSON.stringify({ tag: "brain:deep-check", conversationId, reason: dc.reason, queries: dc.queries.map((q) => q.slice(0, 30)), sources: mat.sources, notes: mat.notes.map((n) => n.replace(/\s+/g, " ").slice(0, 160)), ms: mat.ms, ...deepCheckInfo }));
      }
    } catch (e) {
      console.warn("[brain-core] deep-check skipped:", conversationId, e instanceof Error ? e.message : String(e));
    }

    // 2026-10-14 区切り4 #14（P0 89bc2c3e）: 出力の文の中国の字形を日本の字形に直す（物件名の欄 current_property(ies) は触らない・JAPANESE_GLYPH_FIX=off）
    for (const k of ["reply_direction", "closing_strategy", "reason", "action", "latent_intent", "reply_direction_label"]) {
      const v = (parsedAny as Record<string, unknown>)[k];
      if (typeof v === "string") (parsedAny as Record<string, unknown>)[k] = fixChineseGlyphs(v).text;
    }
    for (const k of ["key_topics", "avoid_topics", "customer_questions", "next_steps"]) {
      const v = (parsedAny as Record<string, unknown>)[k];
      if (Array.isArray(v)) (parsedAny as Record<string, unknown>)[k] = v.map((x) => (typeof x === "string" ? fixChineseGlyphs(x).text : x));
    }
    (await import("@/app/lib/brain-cond-object-source")).applyCondObjectSource(parsedAny as Record<string, unknown>, { text: unrepliedTurn.text, hasPropertyImage: unrepliedTurn.hasImage && !unrepliedTurn.nonPropertyImagesOnly, sentAny: sentProps.some((p) => !p.shared_only) }, markSink, conversationId); // 2026-12-09 作業員F（BRAIN_COND_OBJECT_SOURCE 既定 off）: 送った範囲・指し示し・持ち込みの番のブレインの condition_change_type を出口で1回消す（下流の7つの道が同じ答えを読む・brain-cond-object-source.ts）
    (await import("@/app/lib/ack-head-addon-ask")).applyAckHeadAddOnAsks(parsedAny as Record<string, unknown>, unrepliedTurn.text, markSink, conversationId); // 2026-12-09 作業員F（q567・ACK_HEAD_ADDON_ASK 既定 off）: 了承の頭＋条件の言い足しの番で asks に無い言い足しを ask に足す（道は変えない）
    const parsed = parsedAny as {
      action?: string;
      reason?: string;
      aix?: string | null;
      closing_strategy?: string;
      template_hint?: string;
      after_aix_template?: string | null;
      next_steps?: string[];
      reply_mode?: "aix" | "auto_reply";
      two_choice_mode?: boolean;
      reply_direction_label?: string | null;
      reply_direction?: string | null;
      key_topics?: string[];
      avoid_topics?: string[];
      urgency_appropriate?: boolean;
      recommended_tone?: string | null;
      customer_questions?: string[];
      /** 2026-10-15 #9: 書き出し（opener-rates.normalizeBrainOpener でそろえて meta に写す） */
      reply_opener?: string | null;
      repeated_concern?: string | null;
      current_property?: string | null;
      condition_change_type?: string | null;
      condition_change_scope?: string | null;
      hesitancy_pattern?: string | null;
      future_timeline?: string | null;
      checkpoint_stage?: "hearing" | "proposing" | "viewing" | "applying" | "contract" | null;
      customer_intent?: "question" | "consultation" | "desire" | "decision" | "positive" | "negative" | "chat" | null;
      latent_intent?: string | null;
      customer_concern?: { topic?: unknown; object?: unknown } | null;
      // M4: 押す／待つの局面軸（enumゲートで "push" | "wait" 以外は null に落とす）
      engagement_stance?: string | null;
    };

    // brain-core統合: ai_summary + ai_summary_json をproperty_customersに保存（fire-and-forget）
    // これにより customer-summary 別プロセスが不要になる（Sonnet 5 1回で両方を生成）
    const brainSummaryText = (typeof (parsed as Record<string, unknown>).ai_summary === "string")
      ? ((parsed as Record<string, unknown>).ai_summary as string).trim().slice(0, 2000)
      : "";
    const brainSummaryJson = (typeof (parsed as Record<string, unknown>).ai_summary_json === "object" && (parsed as Record<string, unknown>).ai_summary_json !== null)
      ? (parsed as Record<string, unknown>).ai_summary_json
      : null;
    // 2026-09-13 2層ブレイン: お客様の要約（ai_summary）は戦略の層が書く。今回の発言の層は（出力されても）保存しない
    if (propertyCustomerId && !isFreshLayer && (brainSummaryText || brainSummaryJson)) {
      // 2026-10-07 3巡目: リクエストの外（再生のスクリプト・監査）で after() が例外を投げ、ブレインの判断ごと null になっていた（条件の行がある会話だけ）
      //   → 他の after() と同じく、使えない時はその場で走らせる
      const saveSummary = async () => {
        try {
          // 2026-10-13 要約はブレインだけが書く（brain-only-summary.ts）: our_actions 等を残す・予測の記録も書く
          await saveBrainSummary({ propertyCustomerId, conversationId, summaryText: brainSummaryText || null, summaryJson: brainSummaryJson });
        } catch (e) {
          console.warn("[brain-core] ai_summary save failed:", propertyCustomerId, e instanceof Error ? e.message : e);
        }
      };
      try { after(saveSummary); } catch { void saveSummary(); }
    }

    // Use a canonical action key from AIX_BRAIN_NOTES if Haiku returned one we recognise.
    // If the aix value is unknown or null, fall back to empty string so the row still gets saved.
    // 2026-08 AIXボタン種別アナウンス改善: 完全一致だけでなく normalizeAixActionKey で
    // 語彙近傍の出力（"acknowledge_result"・日本語ラベル・「AIX【見積書送る】で〜」等）も
    // 正準キーへ正規化する。従来はこれらが全て action=""（ボタン特定不能）に落ちていた。
    let finalAix: string | null = normalizeAixActionKey(parsed.aix);
    // 2026-09-12 段2: 判断の出どころ（brain_decision_logs.decision_source・brain-aix-eval で出どころ別の一致率を測る）
    let decisionSource: string | null = finalAix ? "llm" : null;
    // 2026-10-16 本質と最後の AIX の食い違いは本質にそろえる（brain-route-keep.tcLeadAix・BRAIN_TC_AIX_ALIGN=off）
    {
      const { tcLeadAix, tcAixAlignEnabled } = await import("@/app/lib/brain-route-keep");
      const aligned = tcAixAlignEnabled() ? tcLeadAix(parsed.aix, (parsed as { turn_contract?: unknown }).turn_contract, (k: unknown) => normalizeAixActionKey(typeof k === "string" ? k : null)) : null;
      if (aligned) {
        console.log(JSON.stringify({ tag: "brain:tc-aix-aligned", conversationId, from: finalAix, to: aligned }));
        finalAix = aligned;
        decisionSource = "llm"; // 本質もブレインの答え（llm のまま＝llm の時だけ当てる後の決まりを変えない）
      }
    }
    // 2026-10-13（ブレインの使い残し 4）: 下げた上書き（規則は当たったがブレインの判断のまま）。meta.demoted_overrides とログ brain:override-demoted に残す
    const demotedOverrides: DemotedOverride[] = [];
    // 2026-10-22 D案（8c00271d②）: 核が判断した番は、決まった処理の上書きを全部「候補」に下げる（記録だけ・核の道のまま）
    if (dplan) markCoreWins(demotedOverrides);
    // 場面の信号（S2/S3）で決まった時の check_pattern（証拠の check_pattern を優先する）
    let sceneSignalCheckPattern: string | null = null;
    // Case1対策（決定論的矯正・プロンプト任せにしない）:
    // suggested_aix_button は brainAix（Haiku提案）＞ signalAix の優先構造のため、
    // プロンプト側の「送付0件→property_search」誘導で Haiku が property_search を返すと
    // detectSignalBasedAixFallback の信号6.5 に到達しない。顧客が直近3日以内に物件条件を
    // 能動的に問い合わせている場合はコード側で property_send に矯正する。
    // 3日制限は、7日沈黙後の正当な property_search 提案（信号7・★★★）を壊さないため。
    if (
      finalAix === "property_search" &&
      lastCustomerMsg?.text &&
      daysSinceLastCustomerMsg !== null &&
      daysSinceLastCustomerMsg <= 3 &&
      PROPERTY_CONDITION_INQUIRY_RE.test(lastCustomerMsg.text)
    ) {
      finalAix = "property_send";
      decisionSource = "correction:property_condition";
    }
    // 構造化条件フォーム送信対策（決定論的矯正）:
    // 顧客が【ご希望の家賃】⇒〇万 / 【初期費用の限度額】⇒〇万 等の整理済みヒアリングシートを送付した場合、
    // Haiku が「初期費用」を見積書依頼と誤認して estimate_sheet を返すことがある。
    // 【〇〇】⇒ 形式の構造化フォームは物件条件の伝達であり property_send が正解。
    // また hearing フェーズの初回条件問い合わせも同様に矯正する（PROPERTY_CONDITION_INQUIRY_RE）。
    if (
      finalAix === "estimate_sheet" &&
      lastCustomerMsg?.text &&
      daysSinceLastCustomerMsg !== null &&
      daysSinceLastCustomerMsg <= 3 &&
      (/【[^】]{2,15}】[^。！\n]{0,5}[⇒→＝:：]/.test(lastCustomerMsg.text) ||
        (PROPERTY_CONDITION_INQUIRY_RE.test(lastCustomerMsg.text) &&
          !/(見積|総額|いくら|内訳|費用.{0,6}(教|知|詳|いくら)|？|\?)/.test(lastCustomerMsg.text)))
    ) {
      finalAix = "property_send";
      decisionSource = "correction:condition_form";
    }
    // 画像のみ送信対策（決定論的矯正・プロンプト任せにしない）:
    // 顧客がテキストなしで画像だけを送ってきた場合（messages上は "[画像]" プレースホルダー）、
    // Haiku には画像の中身が見えないため acknowledge_check（物件画像想定）へ倒れがちだが、
    // 実運用では見積書スクショ送付が最多。直近3日以内の画像のみ送信で、
    // finalAix が acknowledge_check または null の場合は estimate_sheet に矯正する。
    // ※クオリティゲート（採択率<30%抑制）の前に置くこと。後に置くと矯正がゲートを素通りする。
    // 監査FIX(2026-08-20): messages.image_type（Vision分類）が物件系画像（物件写真/間取り図）を
    // 示す場合は矯正しない（acknowledge_check=空室確認が正解の局面。盲目仮定は未分類時のみ適用）
    // 2026-09-12 竹内（Sさん事例）: 同じ連投に「空いているか確認お願いしたいです」等の物件確認の依頼（文字）がある時は矯正しない。
    //   画像の種類（image_type）は webhook が画像を取得・読み取りしてから埋めるため、画像受信直後のブレイン実行では常に未設定＝
    //   物件の画像8枚＋確認依頼でも、1回だけ「見積書送る」に矯正されていた（10:20:50 の実行）
    // 2026-09-13: 画像のブレインは読み取り（Vision）の後に動かすようにした（line-webhook の画像後処理・bg-async の読み取り待ち）。
    //   ここに来るのは読み取りに失敗した画像（image_type が無い）だけ＝決め打ちは保険
    const turnAsksPropertyCheck = unrepliedTurn.text.trim().length > 10 && !!sceneEvidence && /^S[123]_/.test(sceneEvidence.scene);
    if (
      (finalAix === "acknowledge_check" || finalAix === null) &&
      lastCustomerMsg?.text &&
      /^\[画像\]/.test(lastCustomerMsg.text) &&
      daysSinceLastCustomerMsg !== null &&
      daysSinceLastCustomerMsg <= 3 &&
      lastCustomerMsg.image_type !== "property_photo" &&
      lastCustomerMsg.image_type !== "floor_plan" &&
      // 2026-10-01 竹内「画像が物件なのか物件以外なのか文字に出しておく」: 見積書か種類が分からない画像の時だけ矯正する。
      //   本番の correction:image_only 27回（全期間）は1回もスタッフに使われなかった（matched=false・actual_aix_type なし）。
      //   直前の画像は 本人確認書類7・犬の写真3・人物の写真1・狂犬病の注射済証1・不具合の報告1・古い書類2・SNS/ポータルの物件の画面 等
      //   ＝見積書を送る場面ではなかった。物件以外・本人確認書類・物件（見出しで分かった物）は矯正しない
      (() => { const g = customerImageGroup(lastCustomerMsg.text, lastCustomerMsg.image_type); return g === "estimate" || g === "unknown"; })() &&
      !turnAsksPropertyCheck
      // 2026-10-13（ブレインの使い残し 4-2）: 画像だけの番の「見積書送る」の決め打ちは下げる（30日 28番で押された AIX と同じ 0）。
      //   材料: 画像の見出し（customerImageGroup・[画像] の後の読み取り）はプロンプトの会話にある。戻す BRAIN_DEMOTE_IMAGE_ONLY=off
      && applyOverride(demotedOverrides, "image_only", "correction:image_only", "estimate_sheet", finalAix)
    ) {
      finalAix = "estimate_sheet";
      decisionSource = "correction:image_only";
    }
    // 2026-09-27 竹内「重い順から治す」②（YUMA 9fa0bd64）: 自分の審査落ちの報告（特定のお部屋・空き・別の保証会社・質問なし）に
    //   物件確認した／確認します を選んだら 物件ピックアップ にする（app/lib/screening-failed-switch.ts・本番の線は scripts/audit-screening-failed-switch.ts）
    {
      const sf = resolveScreeningFailedSwitch(finalAix, unrepliedTurn);
      if (sf) { finalAix = sf.aix; decisionSource = sf.decisionSource; }
    }
    // AIXボタン種別アナウンス改善(2026-08): LLMがボタンを特定できなかった場合、
    // 信号ベース決定論（detectSignalBasedAixFallback）でボタン種別を判定して action を埋める。
    // 従来この判定結果は conversation_direction.suggested_aix_button のみに使われ、
    // suggested_aix_meta.action は ""（note=LLM生文字列）のまま保存されていたため、
    // ホット会話（内覧希望・金額質問・空室確認依頼）でスタッフに「どのボタンを押すか」が
    // 一切届かない構造だった（実会話調査: きえ/ひろろ/reina 全件で meta 空白のまま手打ち対応）。
    // ここで判定することで後段の内覧誤提案ガード・品質ゲート・first_reply例外は従来どおり全て適用される。
    // 二重実行回避(2026-08): この判定の実行済みフラグと結果を meta 経由で
    // analyzeAndSaveBrainMeta の conversation_direction 更新へ持ち回る（再実行=6クエリの重複を解消）
    let signalAixRan = false;
    let signalAixResult: string | null = null;
    if (finalAix === null) {
      const fallbackPhase = ((): "hearing" | "proposing" | "viewing" | "applying" => {
        const cs = typeof parsed.checkpoint_stage === "string" ? parsed.checkpoint_stage : null;
        if (cs === "hearing" || cs === "proposing" || cs === "viewing" || cs === "applying") return cs;
        if (phaseEstimate === "hearing" || phaseEstimate === "proposing" || phaseEstimate === "viewing" || phaseEstimate === "applying") return phaseEstimate;
        return "proposing";
      })();
      // 2026-09-27: ブレインがはっきり「なし」と言った時は語のルールで上書きしない（決まり: AIX の要否はブレインだけが判断）
      const brainSaidNoAix = isExplicitNoAix(parsed.aix);
      const signalAix = await detectSignalBasedAixFallback(conversationId, propertyCustomerId, fallbackPhase, { skipKeywordRules: brainSaidNoAix });
      signalAixRan = true;
      signalAixResult = signalAix && AIX_BRAIN_NOTES[signalAix] ? signalAix : null;
      // 2026-10-08 竹内さん「ちゃんとブレインを基盤に」: ブレインがはっきり「AIX なし」と言った時は、語・状態の信号の AIX を採らない
      //   （本番 97番中 スタッフが同じ AIX を押したのは 3番・AIX なし 84番。brain-keyword-rules.adoptSignalAixOverBrainNull・BRAIN_NULL_SIGNAL_FALLBACK=on で旧）
      if (signalAixResult && !adoptSignalAixOverBrainNull(brainSaidNoAix, { kind: "signal", action: signalAixResult })) {
        console.info("[brain:signal-over-null]", JSON.stringify({ conversationId, dropped: `signal:${signalAixResult}` }));
        signalAixResult = null;
      }
      // 2026-10-13 /*demote:signal*/ 語・状態の信号はブレインの AIX を埋めない（30日: 押された AIX と同じは signal:* 約150番中9）。材料は場面の証拠・行動台帳でプロンプトに既にある。戻す BRAIN_DEMOTE_SIGNAL=off
      const signalDemoted = !!signalAixResult && !applyOverride(demotedOverrides, "signal", `signal:${signalAixResult}`, signalAixResult, finalAix);
      if (signalDemoted) signalAixResult = null;
      if (signalAixResult) {
        finalAix = signalAixResult;
        decisionSource = `signal:${signalAixResult}`;
      } else if (!signalDemoted) {
        // 2026-09-12 段2: 既存の信号でも決まらない時だけ、今回の顧客発言の場面の証拠（S2 入居日 / S3 審査 / S5 日時指定）を信号として加える。
        //   既存の信号の結果は変えない（加えるだけ）。decision_source='signal:scene_*' で brain-aix-eval の学習対象にする。
        //   2026-10-08: S5（日時の語→待ち合わせ）はブレインが「なし」の時は採らない（本番 0/10・S2/S3/S11 は竹内さんの決定で残す）
        const sceneSig0 = sceneSignalFallback(sceneEvidence);
        // 2026-11-18 作業員H（SCREENING_SIGNAL_BRAIN_FIRST・既定 off）: 審査の通りやすさの問いでブレインが「AIX なし」と言った番は S3 の信号で埋めない（q333・網は材料にする）
        const screeningSkip = !!sceneSig0 && (await import("@/app/lib/screening-signal-brain-first")).screeningSignalSkipped({ reasonCode: sceneEvidence?.reasonCode, brainSaidNoAix });
        if (screeningSkip) materialMarks.screening_signal_brain_first = 1; // 2026-11-28 作業員A（台帳 #169・統括役）: 届いた印＝S3 の信号で埋めなかった番（off は screeningSkip が常に false＝何も変わらない）
        if (screeningSkip) console.info("[brain:screening-signal-brain-first]", JSON.stringify({ conversationId, dropped: sceneSig0?.decisionSource }));
        const sceneSig = sceneSig0 && !screeningSkip && adoptSignalAixOverBrainNull(brainSaidNoAix, { kind: "scene", scene: sceneEvidence?.scene }) ? sceneSig0 : null;
        if (sceneSig0 && !sceneSig) console.info("[brain:signal-over-null]", JSON.stringify({ conversationId, dropped: sceneSig0.decisionSource }));
        // 2026-11-28 作業員A: S3 の信号が動いた番の印（on/off どちらでも・記録だけ・食い違いの印 demote_date_wish_s3 とは別）
        if (sceneSig && AIX_BRAIN_NOTES[sceneSig.action] && /^signal:scene_S3(?:_|$)/.test(sceneSig.decisionSource)) materialMarks.date_wish_s3_fired = 1;
        if (sceneSig && AIX_BRAIN_NOTES[sceneSig.action] && applyOverride(demotedOverrides, /^signal:scene_S3(?:_|$)/.test(sceneSig.decisionSource) && overrideDemoted("signal_date_wish_s3") ? (sceneSig.action !== finalAix ? (materialMarks.demote_date_wish_s3 = 1, "signal_date_wish_s3") : "signal_date_wish_s3") : /^signal:scene_S(?:2|3|11)(?:_|$)/.test(sceneSig.decisionSource) ? "signal_decided" : "signal", sceneSig.decisionSource, sceneSig.action, finalAix)) {
          finalAix = sceneSig.action;
          sceneSignalCheckPattern = sceneSig.checkPattern;
          decisionSource = sceneSig.decisionSource;
        }
      }
    }
    // 2026-10-02 竹内さんの決定「費用の質問で 見積書送る が本当に合う時だけ」: LLM が 見積書送る を選んだ費用の質問も同じ線（cost-question-estimate）で見る。
    //   外すのは「見積書ではない」とはっきり言える型だけ（値下げ・交渉／もっと安い物件の依頼／費用の1項目／見積書へのお礼／他社の見積書／相場／金額の確かめ）と、
    //   お客様が今回物件を持ち込んだ時（→ 物件確認した＝募集状況の確認＋御見積書同封）。
    //   実測（9/12〜のブレインの記録）: LLM の 見積書送る 20番で押された 14・押されなかった 6 のうち 持ち込み 2（物件確認した 1・確認の宣言 1）・値下げ 2・支払い時期 1・家賃の線 1
    if (finalAix === "estimate_sheet" && decisionSource === "llm") {
      const cqIn = costQuestionInputFrom(typedMessages, aixLogs);
      if (CUSTOMER_ESTIMATE_INTENT_RE.test(cqIn.turnText.replace(FORM_LABEL_RE, " "))) {
        const cq = resolveCostQuestionEstimate(cqIn);
        if (cq.action === "property_check_result") {
          finalAix = "property_check_result";
          sceneSignalCheckPattern = null;
          decisionSource = "correction:cost_question_brought_property";
        } else if (!cq.estimate && CLEAR_NOT_ESTIMATE_REASONS.has(cq.reason)) {
          finalAix = null;
          decisionSource = `correction:cost_question_not_estimate(${cq.reason})`;
        }
      }
    }
    // 内覧誤提案ガード（決定論的矯正・プロンプト任せにしない）:
    // viewing_invite は「顧客の反応」が前提のアクション。①最終メッセージがスタッフ送信
    // （＝物件送付・返信直後で顧客の反応待ち）、または②最終物件送付以降に顧客メッセージが
    // 無い場合は提案しない（finalAix=null）。顧客が返信すれば webhook 経由の再分析で
    // このガードを通過し、正当な viewing_invite は従来どおり提案される。
    // スタッフ送信の物件情報内「〇月〇日以降ご内覧可能」等の文言がLLM出力経由で
    // viewing_invite に収束する誤爆もここで吸収する。
    if (finalAix === "viewing_invite") {
      const lastMsgIsCustomer = typedMessages[0]?.sender === "customer"; // messagesは新しい順
      const lastPropSendLog = aixLogs.find(
        (l) => l.aix_type === "property_send" || l.aix_type === "property_recommendation",
      ) ?? null; // aixLogsは created_at 降順 → find = 最新の物件送付ログ
      const lastPropertySentAt = [pc?.last_property_sent_at, lastPropSendLog ? (lastPropSendLog.sent_at ?? lastPropSendLog.created_at) : null]
        .filter((t): t is string => Boolean(t))
        .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
        .pop() ?? null;
      const customerRespondedAfterSend = !lastPropertySentAt ||
        Boolean(lastCustomerMsg && new Date(lastCustomerMsg.created_at).getTime() > new Date(lastPropertySentAt).getTime());
      if (!lastMsgIsCustomer || !customerRespondedAfterSend) {
        finalAix = null;
        decisionSource = "guard:viewing";
      } else if (moveOutBlocksViewing(typedMessages, "newest_first")) {
        // 退去予定/入居中物件では現地内覧不可（旧 redirectMoveOut 相当）:
        // Haiku 提案がガードを通過して viewing_invite に確定する場合でも、
        // 会話履歴（スタッフ送付の物件情報を含む直近15件）に退去予定/入居中の記述があれば
        // 申込で部屋を先押さえする application_push へ差し替える。
        // 2026-09-15 竹内（隼斗事例）: 退去予定の話の後にスタッフが内覧を案内した（「本日ご内覧如何でしょうか 17:30〜18:30」）後の
        //   お客様の日程の返事（「18日はどうでしょうか？」）まで申込へに差し替えていた。実データ（120日）では スタッフが 申込へ を押したのは
        //   その前にスタッフが先押さえを勧めた・退去前は内覧できないと伝えた回だけ → その時だけ差し替える（move-out-context moveOutBlocksViewing）
        // 2026-10-18 弱い所B（q174「広くて綺麗！一旦見てみたい・場所が少し遠い・他にも候補を」・10月末退去予定）: 守る線は「見られない部屋の内覧の誘いを出さない」だけ。
        //   申込へに差し替えるのは判断（申込の熱）で、ブレイン自身が同じ番で他の候補を探す約束（route=promise・about=search_condition）を選んでいる時は
        //   申込の熱ではない（懸念＋他の候補の依頼）＝ブレインの約束（物件のピックアップ）の道に戻す（設計知見 9eb6aa9c P0）。戻す GUARD_VIEWING_KEEP_SEARCH_PROMISE=off
        const { guardViewingKeepSearchPromise } = await import("@/app/lib/brain-route-keep");
        const searchPromise = guardViewingKeepSearchPromise((parsed as { turn_contract?: unknown }).turn_contract);
        if (searchPromise) console.log(JSON.stringify({ tag: "brain:guard-viewing-search-promise", conversationId }));
        finalAix = searchPromise ? "property_send" : "application_push";
        decisionSource = searchPromise ? "guard:viewing(search_promise)" : "guard:viewing";
      }
    }
    // Quality gate: suppress AIX suggestions with < 30% acceptance rate over 10+ samples.
    // FIX(Fable5 #3): 自経路の採択率キー（:brain 等）を読む。旧実装は :analysis_step1 固定で
    // 他コンポーネントの統計をゲートに使っており、脳の自己修正が一度も機能していなかった。
    // 採択率は後段の enforcement_level 降格ゲートでも再利用するため外側スコープに保持する
    let acceptRateOcc = 0;
    let acceptRateConf = 1;
    // ゲート抑制フラグ: 「品質ゲートによる null」を他の null 理由（初回接触 null 化・提案なし）と
    // 明確に区別して meta で伝搬する。analyzeAndSaveBrainMeta の direction 更新側は
    // このフラグが true の場合のみ detectSignalBasedAixFallback を丸ごとスキップし、
    // 抑制済み低品質アクションの suggested_aix_button への復活（ゲートバイパス）を塞ぐ。
    // 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段2:
    //   読み先を存在しない SOURCE_ACCEPT_RATE:{a}:brain（trigger_action_rules）から brain_aix_feedback（cron/brain-aix-eval が
    //   ブレインの判断とスタッフが押した AIX を1件ずつ対にして集計した一致率）に変えた。
    //   null 化（<0.3）は外した（今のデータ量では強すぎる・旧ゲートも一度も効いていなかったので挙動は変わらない）。
    //   一致率は下の required→recommended 降格だけに使う。aixSuppressedByAcceptRate は互換のため残す（常に false）。
    const aixSuppressedByAcceptRate = false;
    // 2026-09-12 竹内「見積書送る宣言したら AIX 見積書送る をセット」: 会話の最後がスタッフの未履行の宣言なら、
    //   それを履行する AIX が次にやること（見積書の宣言→見積書送る／今ピックアップする宣言→物件ピックアップした）。
    //   規則は aix-task-link.resolveStaffPromiseAix（宣言の判定は行動台帳と同じ）。スタッフの宣言送信直後に send-line-message が
    //   このブレインを再実行する（forceIncremental）→ AIX要対応に登録され売上番長グループへ「〇〇さん → AIX【見積書送る】」
    // 2026-09-12 竹内（Sさん事例）: 募集状況等の確認の宣言 → AIX【物件確認した】。お客様から物件確認の依頼があった時だけ
    //   （判定は customerRequestedPropertyCheck＝line-tasks の物件確認タスクと同じ。スタッフの宣言より前の顧客の連投を見る）
    const messagesOldestFirst = [...typedMessages].reverse(); // typedMessages は新しい順 → 古い順で渡す
    // 2026-09-12 竹内（YUYA 事例）: スタッフの宣言の後にお客様が了承だけ返した（「お願いします！」）→ 宣言の AIX を保つ。
    //   その時の「確認の依頼があったか」「持込予告か」は宣言より前のお客様の連投で見る（了承の1通で見ると依頼が消える）
    const lastIsCustomer = messagesOldestFirst[messagesOldestFirst.length - 1]?.sender === "customer";
    const customerAckAfter = lastIsCustomer && !unrepliedTurn.hasImage && !!unrepliedTurn.text.trim()
      && analyzeSubstance(unrepliedTurn.text, [unrepliedTurn.text]).isAckOnly;
    const lastStaffIdx = messagesOldestFirst.map((m) => m.sender).lastIndexOf("staff");
    const promiseBasis = customerAckAfter && lastStaffIdx >= 0 ? messagesOldestFirst.slice(0, lastStaffIdx + 1) : messagesOldestFirst;
    // 2026-09-12 竹内（あや事例）: 最後の顧客の連投が「これから自分で物件を送る予告」（「気に入った物件があって初期費用を知りたい」を含む）で、
    //   物件そのもの（URL・画像）がまだ届いていないか。届く前は AIX なし（届いたら募集状況確認・見積書をブレインが判断）
    const lastCustomerTurnText = (() => {
      const arr = [...promiseBasis];
      while (arr.length && arr[arr.length - 1].sender !== "customer") arr.pop();
      const out: string[] = [];
      for (let i = arr.length - 1; i >= 0 && arr[i].sender === "customer"; i--) out.unshift(arr[i].text ?? "");
      return out.join("\n");
    })();
    const customerWillSendFirst = !!lastCustomerTurnText && !/https?:\/\/|\[画像\]/.test(lastCustomerTurnText)
      && CUST_WILL_SEND_SELF_PRED(lastCustomerTurnText).yes;
    // 見積る物件があるか（こちらの送付・見積の送付・お客様の URL/画像/「ここの」/見積の語）。見積書送るの約束・補正の共通の前提（ゆうこ事例）
    const estimatePropertyInPlay = brainLedger.facts.propertiesSentCount > 0 || brainLedger.facts.estimateSent || unrepliedTurn.hasImage
      || messagesOldestFirst.some((m) => m.sender === "customer" && customerPointsAtProperty(m.text ?? ""));
    // 2026-10-20 STAFF_ONLY_AIX_1020 mgmt_pending: 管理会社の返事待ちの約束の直後の、問い・頼みの無い反応だけの番もお礼・了承と同じ（約束を果たす AIX の番・本番 2996）
    const ackAfterForPromise = customerAckAfter || (lastIsCustomer && reactionOnlyAfterMgmtPending({
      lastStaffMgmtPending: !!brainLedger.facts.lastStaffEntry?.detail?.mgmtPending, customerText: unrepliedTurn.text, hasImage: unrepliedTurn.hasImage,
    }));
    // 2026-10-22 レビュー（81f0727b）: 条件付きの新着の約束は、約束・最後の送付より後に作った新しい候補が実際にある時だけ AIX（締めの直後は付けない）
    let newArrivalReady = false;
    if (linkPromiseNewArrivalRecEnabled() && brainLedger.facts.pickupPromisedUnfulfilled && brainLedger.facts.pickupPromisedKind === "new_arrival" && !isPostApplyStatus(convStatus)) {
      try {
        const { data: pendNa } = await supabase.from("property_pickups").select("created_at, expired_at").eq("conversation_id", conversationId).eq("status", "pending").order("created_at", { ascending: false }).limit(50);
        const sinceMs = Math.max(Date.parse(brainLedger.facts.lastPropertiesSentAt ?? "") || 0, Date.parse(brainLedger.facts.pickupPromisedAt ?? "") || 0);
        newArrivalReady = freshPickupReady((pendNa ?? []) as Array<{ created_at: string; expired_at: string | null }>, { lastPropertiesSentAt: sinceMs > 0 ? new Date(sinceMs).toISOString() : null, nowMs: Date.now() });
      } catch (e) { console.warn("[brain-core] new-arrival ready skipped:", e instanceof Error ? e.message : String(e)); }
    }
    let promiseAix = (await import("@/app/lib/estimate-check-first")).promiseEstimateCheckFirst(resolveStaffPromiseAix(brainLedger.facts, messagesOldestFirst, { // 2026-12-09 作業員F（竹内さんの決め a092eb66・ESTIMATE_CHECK_FIRST 既定 off）: 確認＋見積の約束なら物件確認した が先
      newArrivalReady,
      customerRequestedCheck: customerRequestedPropertyCheck({
        recentMessages: promiseBasis.map((m) => ({ sender: m.sender, text: m.text })),
        sentPropertyCount: brainLedger.facts.propertiesSentCount,
      }),
      customerWillSend: customerWillSendFirst,
      customerAckAfter: ackAfterForPromise,
      propertyInPlay: estimatePropertyInPlay,
    }), messagesOldestFirst, conversationId, undefined, markSink);
    // 2026-09-17 竹内（慶次事例）: 探し続ける約束（オススメできるお部屋を随時確認→出次第お送り）は
    //   物件ピックアップ（複数）と物件オススメ（1件）の2つを並べる（どちらで送るかはスタッフが決める）
    let promiseAltAction: string | null = null;
    // 2026-10-14（ブレイン基準でない所の洗い出し #3）: 約束の AIX の差し替えは override-demote の家族 staff_promise（BRAIN_DEMOTE_STAFF_PROMISE=off で旧）。
    //   LLM が同じ族の AIX を選んだ番は今まで通り（promise:* の出所＝2段で言い直さない）。違う時（返信・別の AIX）はブレインの答えのまま・食い違いを記録。
    //   約束が残っている事は LLM の前に材料（行動台帳＋staffPromiseMaterialLine）で渡している
    //   10/14 試験（route1014-final-b・sp-on）: 約束の直後のお礼・了承だけの番（q094「ありがとうございます！よろしくお願いいたします」）を返信にした＝
    //   この番は約束を果たす AIX（竹内さんは黙って後で AIX 80%・3巡目の線）。下げるのはお客様が中身を書いた番だけ
    //   10/14 確かめる人: 約束の催促（「まだですか」「どうなりましたか」）も約束を果たす番＝下げない（isPromiseNudge）
    if (promiseAix && !ackAfterForPromise && !isPromiseNudge(unrepliedTurn.text ?? "") && !samePromiseFamily(promiseAix.action, finalAix ?? null)
      && !applyOverride(demotedOverrides, "staff_promise", `promise:${promiseAix.kind}`, promiseAix.action, finalAix ?? null)) {
      console.log(JSON.stringify({ tag: "brain:staff-promise-demoted", conversationId, kind: promiseAix.kind, would: promiseAix.action, brain: finalAix ?? null }));
      promiseAix = null;
    }
    // 2026-10-14 竹内さんの決定 C: ピックアップの約束の直後にお客様がお礼・了承だけを言った番は、お礼に短く返信する（その後に約束を果たす AIX）。
    //   旧はこの番に物件の AIX を立てていた（試験 q110・q112 が毎回 AIX:property_send）。確認・見積の約束の直後のお礼は旧のまま（約束を果たす AIX・約8割はスタッフが後で AIX）。
    //   約束の催促は今まで通り AIX。戻す ACK_AFTER_PROMISE_REPLY=off
    // 2026-10-14 ブレイン基準に（P0 9eb6aa9c ②・見直し役の指摘）: 今の番が決定 C の番か（網）は LLM の前に材料（ackAfterPickupTurnLine）で渡した。
    //   ブレインが返信（aix null）を選んだ → 返信のまま（約束の AIX で上書きしない・方向はブレインの文）。
    //   ブレインが AIX を選んだ → 上書きしない（食い違いを demoted_overrides に記録）。aix の欄が無い（決められなかった）時だけ規則で返信（網）。
    //   戻す ACK_AFTER_PROMISE_BRAIN=off（旧: 規則が LLM の物件の AIX を null にする）
    let ackAfterPromise: { kind: string; laterAix: string | null; byBrain: boolean } | null = null;
    const llmAixRawC = normalizeAixActionKey(parsed.aix) ?? null;
    if (ackAfterPromiseReplyEnabled() && customerAckAfter && !isPromiseNudge(unrepliedTurn.text ?? "")
      && (promiseAix ? promiseAix.kind === "pickup" : (brainLedger.facts.pickupPromisedUnfulfilled && ((!!finalAix && PROPERTY_AIX.has(finalAix)) || (ackAfterPickupNow && !llmAixRawC))))) {
      const laterAix = promiseAix?.action ?? finalAix ?? null;
      const brainMode = ackAfterPromiseBrainEnabled();
      const llmAixPresent = Object.prototype.hasOwnProperty.call(parsed, "aix");
      if (ackAfterPromiseRuleApplies({ brainMode, llmAixPresent })) {
        ackAfterPromise = { kind: promiseAix?.kind ?? "pickup", laterAix, byBrain: false };
        console.log(JSON.stringify({ tag: "brain:ack-after-promise-reply", conversationId, kind: ackAfterPromise.kind, would: laterAix, llm: llmAixRawC, by: "rule" }));
        promiseAix = null; finalAix = null; sceneSignalCheckPattern = null;
        decisionSource = `rule:ack_after_promise_reply(${ackAfterPromise.kind})`;
      } else if (!llmAixRawC) {
        // ブレイン自身が返信を選んだ（決定 C どおり）
        ackAfterPromise = { kind: promiseAix?.kind ?? "pickup", laterAix, byBrain: true };
        console.log(JSON.stringify({ tag: "brain:ack-after-promise-reply", conversationId, kind: ackAfterPromise.kind, would: laterAix, llm: null, by: "brain" }));
        promiseAix = null; finalAix = null; sceneSignalCheckPattern = null;
        decisionSource = `llm:ack_after_promise(${ackAfterPromise.kind})`;
      } else {
        // ブレインが AIX を選んだ＝上書きしない（食い違いだけ残す）
        addDemoted(demotedOverrides, { family: "staff_promise", src: "rule:ack_after_promise_reply", would: null, brain: llmAixRawC });
        console.log(JSON.stringify({ tag: "brain:ack-after-promise-brain-aix", conversationId, llm: llmAixRawC, promise: promiseAix?.action ?? null }));
      }
    }
    if (promiseAix) {
      finalAix = promiseAix.action;
      decisionSource = `promise:${promiseAix.kind}`;
      // 5巡目（10/07）: 「〇〇内覧可能か確認させて頂きます」の約束を果たすのは AIX【内覧調整】（確認の結果は内覧の候補日と一緒に伝える）
      if (promiseAix.kind === "check") {
        const lastStaffText = [...messagesOldestFirst].reverse().find((m) => m.sender !== "customer" && (m.text ?? "").trim() && !/^\[(?:画像|動画|スタンプ|ファイル)\]/.test(m.text ?? ""))?.text ?? "";
        // 2026-10-20 試験の道の外れ⑥（q179・BRAIN_ROUTE_FIX_1020 viewing_check_vacancy）: 同じ約束に募集状況・空きの確認もある時は【物件確認した】のまま（結果が「募集に出ていない」もある）
        if (VIEWING_CHECK_PROMISE_RE.test(lastStaffText) && !(routeFix1020("viewing_check_vacancy") && viewingCheckAlsoVacancy(lastStaffText))) { finalAix = "viewing_invite"; decisionSource = "promise:viewing_check"; }
      }
      promiseAltAction = promiseAix.alt ?? null;
      // 2026-11-23 作業員K2（台帳 #469・CHECK_PROMISE_ESTIMATE_ALT・既定 off・check-promise-estimate-alt.ts）: 募集状況の確認の約束を果たす番は、空いていれば竹内さんは見積書送る で果たす（結果はスタッフだけが知る）＝2つ目に並べる
      if (!promiseAltAction) {
        const cpe = await import("@/app/lib/check-promise-estimate-alt");
        if (cpe.checkPromiseEstimateAltOn()) {
          const lst = [...messagesOldestFirst].reverse().find((m) => m.sender !== "customer" && (m.text ?? "").trim() && !/^\[(?:画像|動画|スタンプ|ファイル)\]/.test(m.text ?? ""));
          const alt = cpe.checkPromiseEstimateAlt({ promiseKind: promiseAix.kind, promiseAction: finalAix ?? null, currentAlt: promiseAltAction, propertyInPlay: estimatePropertyInPlay, lastStaffText: lst?.text ?? null });
          if (alt) { promiseAltAction = alt; console.log(JSON.stringify({ tag: "brain:check-promise-estimate-alt", conversationId })); }
        }
      }
      // 2026-10-22 竹内さんの答え: 新着の約束はブレインが状況で選ぶ（1件ならオススメ・複数ならピックアップ）＝ブレインが物件の AIX を選んでいればそれを先に
      if (promiseAix.kind === "pickup" && linkPromiseNewArrivalRecEnabled() && brainLedger.facts.pickupPromisedKind === "new_arrival") {
        const nb = newArrivalPickByBrain(promiseAix, llmAixRawC);
        if (nb) { finalAix = nb.action; promiseAltAction = nb.alt; console.log(JSON.stringify({ tag: "brain:new-arrival-brain-pick", conversationId, pick: nb.action })); }
      }
      // 2026-10-06 ⑫ チンシャン: 条件・設備の確認の約束は 確認した（条件・交渉）→ 管理会社に確認した→〈要件〉のピッカーで開く（物件確認した ではない）
      if (promiseAix.checkPattern) sceneSignalCheckPattern = promiseAix.checkPattern;
    }
    // 10巡目（10/08 竹内さんの答え7）: 交渉・申請の約束（台帳が約束と読まない）の直後のお礼・了承は、約束を果たす AIX【確認した→初期費用について】（further-discount.ts・NEGOTIATION_PROMISE_AIX=off）
    if (!promiseAix && negotiationPromisePending({
      lastStaffText: [...messagesOldestFirst].reverse().find((m) => m.sender !== "customer" && (m.text ?? "").trim() && !/^\[(?:画像|動画|スタンプ|ファイル)\]/.test(m.text ?? ""))?.text ?? "",
      customerAckOnly: customerAckAfter, reportedAfter: false,
    })) {
      finalAix = "property_check_result";
      decisionSource = NEGOTIATION_PROMISE_SOURCE;
      sceneSignalCheckPattern = "mgmt_initial_cost";
    }
    // 2026-09-12 竹内（Sさん事例）: スタッフが既にお客様へ「募集状況確認させて頂きます」と伝えていて、まだ結果を報告していない
    //   （台帳の確認の約束が未履行）のに、LLM が 確認します（acknowledge_check）を選んだ → 物件確認した（結果の報告）に直す。
    //   実績（150日）: 確認の約束の後に押された AIX に 確認します は 0件（物件確認した 78・見積書送る 18）。
    //   旧: お客様のスタンプだけで確認の依頼の判定が外れ、約束の規則が効かず 確認します になっていた（約束の規則側も修正済み）
    if (!promiseAix && finalAix === "acknowledge_check" && brainLedger.facts.confirmationPromisedUnfulfilled) {
      finalAix = "property_check_result";
      decisionSource = "correction:check_already_declared";
    }
    // 2026-10-01 竹内（和樹事例）「ここは物件確認したから送る形なので、そのようにする」: お客様が自分で見つけた物件（ポータルの URL・物件の画像）を
    //   送って聞いた時に LLM が 確認します（管理会社宛ての確認依頼）を選んだ → 物件確認した（初期費用・見積を聞いていれば 見積書送る）に直す。
    //   同日の続き「確認します あまり使わないので、いきなり物件確認したで大丈夫」: 場面の証拠が出ない「物件名 階 URL by SUUMO」の共有も対象にした
    //   実送信（7/17〜・URL を送ってきた後の最初の AIX 131回）: 物件確認した 109・見積書送る 21・確認します 0。
    //   判定は customer-property-inquiry.ts（純関数・テストあり）。LLM が他の AIX を選んだ時は変えない
    if (!promiseAix) {
      const inq = correctCustomerPropertyInquiryAix({ finalAix, scene: sceneEvidence, customerTurn: unrepliedTurn.text });
      if (inq) {
        finalAix = inq.action;
        decisionSource = inq.decisionSource;
      }
    }
    // 未返信の顧客の連投が持込予告（物件はまだ届いていない）→ AIX なし。旧: プロンプトのルールだけで、あや事例は見積書送るになった
    if (!promiseAix && finalAix && messagesOldestFirst[messagesOldestFirst.length - 1]?.sender === "customer" && customerWillSendFirst && customerWillSendOverrides(demotedOverrides, finalAix)) { // 2026-12-16 作業員W1（BRAIN_DEMOTE_CUSTOMER_WILL_SEND_VIEWING 既定 off＝今と同じ）
      finalAix = null;
      decisionSource = "rule:customer_will_send";
    }
    // 2026-09-22 竹内（𝓡さん事例）「引き続き新着物件が優先」: 他のお部屋も見たいと言われた時は、見積書・確認の AIX をセットしない
    //   （実送信 6/6 が文の返信で引き続きのご紹介・見積書 0/6。新着が見つかったら物件の AIX で送る）。費用も聞かれた時は従来どおり
    if (!promiseAix && asksMoreListings && !asksMoreListingsAsksCost && (finalAix === "estimate_sheet" || finalAix === "property_check_result" || finalAix === "acknowledge_check")) {
      finalAix = null;
      decisionSource = "rule:customer_asks_more_listings";
    }
    // 2026-09-12 竹内（愛乃事例）「AIX の内覧日調整をセット」: 内覧日調整を送った後にお客様が別の日程を尋ねた
    //   （「それ以外だと何日になりますか？」「土日は可能ですか」）→ 候補日時は AIX【内覧日調整】で送る（候補日時の手打ち・AI 生成は禁止）。
    //   判定は場面の証拠（aix-scene-evidence S4' viewing_date_alternative）と同じ。実データでスタッフの次の AIX も内覧日調整
    if (!promiseAix && sceneEvidence?.reasonCode === "viewing_date_alternative" && applyOverride(demotedOverrides, "signal", "signal:scene_S4_date_alt", "viewing_invite", finalAix)) {
      finalAix = "viewing_invite";
      decisionSource = "signal:scene_S4_date_alt";
    }
    // 2026-09-30 竹内さん「内覧調整→日にち決定→待ち合わせ場所＝確定 の流れをちゃんと」:
    //   候補日を出した後、お客様が今回 日＋開始時刻を返した（内覧の流れの段階＝date_agreed・今回＝date_time）のに LLM が 内覧調整 のままの時は 待ち合わせ場所 に直す。
    //   実送信180日（scripts/audit-viewing-stage.ts）: この形の次の内覧の AIX は 待ち合わせ場所 41・内覧調整 4（91%）。
    //   外れの実物＝3d9b67d7「内見は9/14の12:00からでお願いしたいです！」・d25e07d1「10:30〜11:00でお願いしたいです！」が内覧調整のままだった。
    //   見積・確認など他の AIX を選んだ時は変えない（ブレインの判断のまま）。別日程の問い合わせ（S4'）は上で内覧調整にしてある
    {
      const vf = brainLedger.facts.viewingFlow;
      if (!promiseAix && vf && finalAix === "viewing_invite" && vf.stage === "date_agreed" && vf.currentReply === "date_time" && sceneEvidence?.reasonCode !== "viewing_date_alternative"
        && applyOverride(demotedOverrides, "signal_decided", "signal:viewing_flow_date_time", "meeting_place", finalAix)) {
        finalAix = "meeting_place";
        decisionSource = "signal:viewing_flow_date_time";
      }
      // 3巡目（10/07・AIX の判断のずれ A6・O4／竹内さん「３AIXで内覧調整する　直接」）: 内覧の AIX は内覧の流れの段階を門にする。VIEWING_FLOW_GATE=off で戻す
      //   ①待ち合わせ場所は日にちが決まった後（date_agreed・confirmed）だけ。決まる前（希望・候補を出した）に LLM が待ち合わせを選んだ（「木曜日内見いけますか？」）→ 内覧調整
      //   ②お客様が内覧の日時を指定・変更した（日だけ・日を選んだ・日時・都合が合わない）のに AIX なし／確認の AIX の時は、2段の約束ではなく内覧調整を直接
      //     （日にちが決まった後の日＋時刻は上の①の逆で待ち合わせ。取りやめ・保留は触らない）
      if (vf && !promiseAix && (process.env.VIEWING_FLOW_GATE ?? "").toLowerCase() !== "off") {
        const dateReply = vf.currentReply === "date_time" || vf.currentReply === "day_pick" || vf.currentReply === "day_only" || vf.currentReply === "ask_back";
        if (finalAix === "meeting_place" && (vf.stage === "none" || vf.stage === "wished" || vf.stage === "proposing") && decisionSource !== "promise:meeting" && !(await import("@/app/lib/viewing-range-pick")).keepMeetingOnRangePick(messagesOldestFirst) /* 2026-12-12 作業員R1（VIEWING_MEETING_RANGE_PICK 既定 off）: 幅の候補日の中の時刻を選んだ番は戻さない */
          && applyOverride(demotedOverrides, "signal_decided", "signal:viewing_flow_meeting_too_early", "viewing_invite", finalAix)) {
          finalAix = "viewing_invite";
          decisionSource = "signal:viewing_flow_meeting_too_early";
        } else if (dateReply && decisionSource !== "guard:viewing" && (vf.stage === "wished" || vf.stage === "proposing" || vf.stage === "confirmed") && (finalAix === null || finalAix === "acknowledge_check" || finalAix === "property_check_result")) {
          const vfSrc = vf.stage === "confirmed" ? "signal:viewing_flow_reschedule" : "signal:viewing_flow_date_wish";
          // 2026-11-27 作業員A（案2・BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3=on の時だけ 内覧の日の希望を材料に下げる・off は今と同じ signal_decided）
          if (vfSrc === "signal:viewing_flow_date_wish") materialMarks.date_wish_s3_fired = 1; // 2026-11-28 作業員A: 内覧の日の希望の信号が動いた番（記録だけ）
          const vfFam = vfSrc === "signal:viewing_flow_date_wish" && overrideDemoted("signal_date_wish_s3") ? "signal_date_wish_s3" : "signal_decided";
          if (vfFam === "signal_date_wish_s3") materialMarks.demote_date_wish_s3 = 1; // この枝の finalAix は内覧調整でない（上の条件で絞られている）＝下げた番は必ずブレインと食い違う
          if (applyOverride(demotedOverrides, vfFam, vfSrc, "viewing_invite", finalAix)) {
            finalAix = "viewing_invite";
            decisionSource = vfSrc;
          }
        }
      }
      if (vf && vf.stage !== "none" && vf.stage !== "done") console.info("[brain:viewing-flow]", JSON.stringify({ conversationId, stage: vf.stage, confirmed: vf.confirmed, label: vf.label, lastReply: vf.lastReply, currentReply: vf.currentReply, askedDay: vf.askedDay, reason: vf.reason, aix: finalAix, source: decisionSource }));
    }
    // 2026-09-12 竹内（あや事例）「費用の安さについて不審になられたり聞かれた場合は AIX 初期費用を説明から送る」:
    //   「仲介手数料無しで大丈夫でしょうか？…安いのには何か理由があるのでしょうか？」は「初期費用」を含むため 見積書送る に倒れていた
    //   （見積書は送付済み）。場面の証拠 S8（aix-scene-evidence・customerDoubtsCheapness）なら 見積書送る／確認します／AIX なし を 初期費用を説明 にする。
    //   実データ（200日）: S8 の3件（あや・𝓡・みこと）全てでスタッフは仕組み（仲介手数料0円・広告料の還元）を説明した
    if (!promiseAix && sceneEvidence?.scene === "S8_cost_doubt" && (finalAix === null || finalAix === "estimate_sheet" || finalAix === "acknowledge_check") && applyOverride(demotedOverrides, "signal", "signal:scene_S8_cost_doubt", "cost_explain", finalAix)) {
      finalAix = "cost_explain";
      decisionSource = "signal:scene_S8_cost_doubt";
    }
    // 2026-09-15 竹内（ゆうこ事例）「AIX から送る費用についての項目となるから適当なこと言わないため」:
    //   物件を送った後・見積書の後の初期費用の中身の質問（「家賃だけ払ったら住めるんですか？」）は AIX【初期費用について】
    //   （御見積書の内訳で答える）。旧: 信号0.96（家賃＋ですか）で 見積書送る、または AIX なしで本文が「敷金礼金等含む総額」と断言した。
    //   場面の証拠 S9（aix-scene-evidence・customerAsksCostComposition）なら 見積書送る／確認します／AIX なし を 初期費用について にする
    if (!promiseAix && sceneEvidence?.scene === "S9_cost_breakdown" && (finalAix === null || finalAix === "estimate_sheet" || finalAix === "acknowledge_check") && applyOverride(demotedOverrides, "signal", "signal:scene_S9_cost_breakdown", "cost_breakdown", finalAix)) {
      finalAix = "cost_breakdown";
      decisionSource = "signal:scene_S9_cost_breakdown";
    }
    // 2026-10-01 竹内「『家賃込の価格でしょうか？』に対しては初期費用は前家賃込みとなっている…家賃込みだけの部分ならAIXじゃなくて自動返信からでも大丈夫」:
    //   今回の連投が「家賃込みか」の質問だけ（rent-included-question.rentIncludedOnlyTurn）なら AIX なし（返信で答える）。
    //   実物 ひまり f2196d11 9/26: LLM は 初期費用について（cost_breakdown）・信号0.96 は「価格…でしょうか」で 見積書送る に倒れる形。
    //   実送信（365日・家賃込みかだけ 4通）: 手打ちの返信 3（8b260f7e・5752c0d1×2）・AIX 初期費用について 1（下書き「家賃は含まれておりません」をスタッフが前家賃込みに直した）。
    //   上書きするのは AIX なし／見積書送る／初期費用について／確認します／物件確認した だけ（内覧・申込・ピックアップ等の判断はそのまま）。
    //   S9（初期費用の中身）にも当たる文（「9月末までの家賃は初期費用に含まれているってことですよね」）は家賃込みかの方を採る（中身の他の項目・日割・家賃だけで住めるか が無い時だけ）。
    //   返信の事実は company-facts の rent_included（生成・最終チェックの両方に届く）
    let rentIncludedReply = false;
    if (!promiseAix && !isPostApplyStatus(convStatus) && rentIncludedOnlyTurn(unrepliedTurn.text)
      && (!sceneEvidence || sceneEvidence.scene === "S9_cost_breakdown" || sceneEvidence.scene === "S6_estimate")
      && (finalAix === null || finalAix === "estimate_sheet" || finalAix === "cost_breakdown" || finalAix === "acknowledge_check" || finalAix === "property_check_result")) {
      finalAix = null;
      sceneSignalCheckPattern = null;
      decisionSource = "rule:rent_included_reply";
      rentIncludedReply = true;
    }
    // 2026-09-15 竹内（H 事例）「公式LINEから電話ボタンを送って電話に繋がるようにしている」:
    //   お客様が電話で話したい（「ご相談があるのですがお電話では無理でしょうか？」）→ AIX【電話をかける】（LINEコールのボタン＋案内文）。
    //   場面の証拠 S10（customerRequestsPhoneCall・実データ271件中30件の検出は全て電話の依頼）なら AIX なし／確認します を 電話をかける にする。
    //   ブレインが他の AIX（見積書送る等）を選んだ時はそのまま（同じ発言の別の依頼を読んだ判断を壊さない）
    if (!promiseAix && sceneEvidence?.scene === "S10_phone_request" && (finalAix === null || finalAix === "acknowledge_check") && applyOverride(demotedOverrides, "signal", "signal:scene_S10_phone_request", "phone_call", finalAix)) {
      finalAix = "phone_call";
      decisionSource = "signal:scene_S10_phone_request";
    }
    // 2026-10-01 YUMA の再生: こちらが電話のボタンを送った直後のお客様の返事（「14:30-15:00くらいに掛けても大丈夫でしょうか？」）にもう一度 電話をかける を出していた。
    //   実送信（200日・ボタンの後の返事9番）でスタッフがもう一度押したのは0番＝返信で答える（app/lib/phone-button-sent.ts）
    if (!promiseAix && finalAix === "phone_call" && phoneButtonJustSent([...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at })))) {
      finalAix = null;
      decisionSource = "rule:phone_button_already_sent";
    }
    // 2026-10-02 ⑫ 20巡（thanks_08）: 電話が終わった後（直近2日に電話のお礼）の返事で、今回お客様が電話に触れていないのに 電話をかける を選んだ。
    //   本番（電話のお礼のある会話 25・その後の番 62）でスタッフが 電話をかける を押したのは 0（手打ち 60）＝返信に戻す（scripts/audit-call-finished.ts）
    if (!promiseAix && finalAix === "phone_call" && callJustFinished([...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at })))) {
      finalAix = null;
      decisionSource = "rule:call_just_finished";
    }
    // 2026-10-02 ⑫ 21巡（待ち合わせまで行く流れ）: 「待ち合わせ場所追ってご連絡させていただきます」の約束が残っている時のお客様の返事（⚠ 竹内さんの訂正: この約束はそもそも書かない＝日にちが決まった時点で AIX【待ち合わせ】・1件目の物件の現地。ここは過去にこの形で送った会話を戻すためだけ）
    //   （「ギリギリですが大丈夫です」「わかりました」）→ AIX【待ち合わせ】（約束を果たす AIX）。本番: 約束 3 の後 2 は次のお客様の番の後に押した
    //   （scripts/audit-meeting-promise.ts）。ブレインが AIX なしの時だけ（他の AIX を選んだ時はそのまま）。住所はスタッフが資料で確かめる
    if (!promiseAix && finalAix === null && meetingPromisePending([...typedMessages].reverse().map((m) => ({ sender: m.sender, text: m.text })))) {
      finalAix = "meeting_place";
      decisionSource = "promise:meeting";
    }
    // 2026-09-15 竹内（YUYA 事例）: お客様が保証会社そのもの（どこか・緩いか・種類）を尋ねた（場面の証拠 S3・guarantor_question）→ AIX【保証会社について】。
    //   実データ（240日）: 保証会社・審査の質問の後に 物件確認した→保証会社 が押されたのは1件だけ。「保証会社は緩そうなところでしょうか？」への実送信は保証会社の一覧。
    //   AIX なし／確認します／物件確認した を 保証会社について にする（他の AIX を選んだ時はそのまま）
    if (!promiseAix && sceneEvidence?.reasonCode === "guarantor_question" && (finalAix === null || finalAix === "acknowledge_check" || finalAix === "property_check_result") && applyOverride(demotedOverrides, "signal", "signal:scene_S3_guarantor", "guarantor_info", finalAix)) {
      finalAix = "guarantor_info";
      decisionSource = "signal:scene_S3_guarantor";
    }
    // 2026-09-12 竹内（あや事例）「見積書を見てもらった方が分かりやすい為、見積書を送ってお客さんに確認してもらう」:
    //   見積書を送った後の総額・追加分の確認（「日割り家賃無しで284,500円になる感じですか？」「猫がいるのでプラス67000になりますか？」）
    //   → 追加分を反映した御見積書を送り直す。旧: LLM が AIX なし＋本文から「見積書の再送」を外し、本文で総額を「お間違いございません」と断言した
    if (!promiseAix && sceneEvidence?.reasonCode === "estimate_amount_confirm" && (finalAix === null || finalAix === "acknowledge_check") && applyOverride(demotedOverrides, "signal", "signal:scene_S6_amount_confirm", "estimate_sheet", finalAix)) {
      finalAix = "estimate_sheet";
      decisionSource = "signal:scene_S6_amount_confirm";
    }
    // 2026-09-23 竹内「室内の写真が欲しいといわれたら AIX の物件確認したの室内写真確認したのピッカーから送る形。ちゃんとここはブレインで判断できるように。
    //   根拠のないことなど AIX 回答できるから、そこの仕組に着眼して」:
    //   室内の写真・動画・URL の依頼（場面の証拠 S11・room_photo_request）→ AIX【物件確認した】→「室内写真を確認した」（check_pattern=interior_photo）。
    //   スタッフが手元の写真・室内イメージURL を物件名とあわせてピッカーから送る。本文では写真の有無・撮影の約束を作らない。
    //   実データ（365日・検出28通）: スタッフの返しは URL／画像 13・撮影 2・理由付き 2・根拠なし断定 0。ブレインの interior_photo の提案は 0回
    //   （9回の判断は recommendation／send／null）。上書き対象は AIX なし／確認します／物件確認した（cp なし）／物件オススメ／物件ピックアップ だけ。
    //   見積書送る は外す（反証: 1191b1eb は室内イメージURL→見積書、c1d57c97 は撮影→申込・費用案内 と写真と見積の両方を出しており、潰すと S6 の見積が落ちる）。
    //   内覧のご案内／待ち合わせ／申込へ は確定アクション優先でそのまま
    if (!promiseAix && sceneEvidence?.reasonCode === "room_photo_request"
      && (finalAix === null || finalAix === "acknowledge_check" || finalAix === "property_check_result"
        || finalAix === "property_recommendation" || finalAix === "property_send")
      && applyOverride(demotedOverrides, "signal_decided", "signal:scene_S11_room_photo", "property_check_result", finalAix)) {
      finalAix = "property_check_result";
      sceneSignalCheckPattern = "interior_photo";
      decisionSource = "signal:scene_S11_room_photo";
    }
    // 2026-09-14 竹内（あい事例）「確認しますを入れたらスムーズに進まない。実際に確認した内容を AIX の確認したから送る」:
    //   特定の物件の入居日の質問（場面の証拠 S2）は、管理会社に入居可能日を確認して AIX【物件確認した→入居可能日】で答える。
    //   確認します（acknowledge_check）を挟まない。実データ（120日）: 入居日の質問の後の確認しますは1件・物件確認した（mgmt_move_in）は4件。
    //   AIX なし（本文で答える）は場面の信号（sceneSignalFallback）が既に property_check_result にしている
    if (!promiseAix && sceneEvidence?.scene === "S2_move_in" && finalAix === "acknowledge_check") {
      finalAix = "property_check_result";
      decisionSource = "correction:scene_S2_check_result";
    }
    // 2026-09-30 竹内（みこと 15:14「それと審査の件ですがこの物件の管理会社はどこですか？？」）
    //   「管理会社の名前は『確認した』から送るようにする。物件確認したじゃなくて。物件確認したと確認したがごっちゃになっている」:
    //   管理会社そのもの（名前・どこ・連絡先）の質問（場面の証拠 mgmt_company_question）→ AIX【確認した（条件・交渉）→管理会社について】。
    //   LLM が 物件確認した を選んだ時は check_pattern だけ証拠の mgmt_company になる（resolveBrainCheckPattern）。
    //   AIX なしで既存の信号も無い時は場面の信号（sceneSignalFallback・S3）が入れる。ここは 確認します を挟まない分だけ直す（S2 と同じ考え）。
    //   資料に管理会社名があっても返信で言い切らない（竹内さんの言葉どおり「確認したから送る」を優先）。
    //   申込以降は今の対象外 → 場面の信号で入った分は外す（LLM が自分で選んだ判断はそのまま）
    if (!promiseAix && sceneEvidence?.reasonCode === "mgmt_company_question") {
      if (isPostApplyStatus(convStatus)) {
        if (decisionSource === "signal:scene_S3") { finalAix = null; sceneSignalCheckPattern = null; decisionSource = null; }
      } else if (finalAix === "acknowledge_check") {
        finalAix = "property_check_result";
        sceneSignalCheckPattern = "mgmt_company";
        decisionSource = "correction:scene_mgmt_company_check_result";
      }
    }
    // 2026-09-30 竹内（みこと事例）: 手続きの質問（審査・入居までの期間と流れ・必要書類・本人確認書類）は返信で答える。
    //   LLM は「④審査進捗・通過可能性 → 橋渡し」に寄せて 物件確認した（check_pattern なし）を選んでいた（穴:G1 入口が無い）。
    //   上書きするのは AIX なし／物件確認した／確認します／保証会社について だけ（内覧・見積書・ピックアップ等の判断はそのまま）。
    //   他の場面の証拠（空き状況・室内写真・電話 等）が同じ連投にある時は触らない。入居日の質問（S2）だけは下の資料の決まりに乗せる。
    //   ・資料に入居時期がある／入居時期が要らない（必要書類だけ）／対象のお部屋が無い → AIX なし（返信）
    //   ・対象のお部屋の入居時期が資料で分からない → 「返信か AIX【確認した→入居可能日】か」の2択（feedback_two_choice_aix）
    //   実送信（365日・当たり22通）: 全部本文で回答・上の AIX を押した回 0（scripts/audit-procedure-question.ts）
    let procedureDecision: "reply" | "two_choice" | null = null;
    let procedureGeneralReply = false;
    const procedureQ = detectProcedureQuestion(unrepliedTurn.text);
    if (!promiseAix && isProcedureReplyQuestion(procedureQ) && !isPostApplyStatus(convStatus) && !unrepliedTurn.hasImage
      && (!sceneEvidence || sceneEvidence.scene === "S2_move_in")
      // 2026-10-01 YUMA の再生: 決定論の信号（signal:*）が立てた物件ピックアップ／オススメも返信に倒す（LLM が選んだ物はそのまま）。
      //   「15日までに入居となると審査も…間に合うんですかね」に未履行の「新着で…随時お送り」の宣言から signal:property_send が立ち、下書きが出なかった。
      //   実送信（365日・手続きの質問24番）: 24時間以内に物件を送ったのは1番だけ・返事は全部本文（scripts/audit-procedure-question.ts）
      && (finalAix === null || finalAix === "property_check_result" || finalAix === "acknowledge_check" || finalAix === "guarantor_info"
        || ((finalAix === "property_send" || finalAix === "property_recommendation") && String(decisionSource ?? "").startsWith("signal:")))) {
      // 2026-11-06 作業員1（型2）: BRAIN_DEMOTE_PROCEDURE_MOVE_IN=on の時は決め打ちを下げる＝ブレインの答えのまま・食い違いはログ（材料は上の procedureMoveInBrainLine）
      // 2026-11-07 作業員1（型2・統括役の②）: 資料に入居時期が無い時の2択／確認は「特定の物件を指す問い」の時だけ。物件を指さない一般の問い（最短どのくらい 等）は
      //   下の返信の決め打ちへ（竹内さん 200日: 指さない問い 6/6 会社の事実で返信・指す問い 9番＝資料 5・確認 3・AIX 1）。材料だけでは動かなかった（11/07 proc-brain／proc-line の掘り）。
      //   PROCEDURE_UNKNOWN_POINTS_ONLY=on の時だけ（既定 off）
      const unknownButGeneral = procedureUnknownPointsOnlyOn() && procedureAnswer?.plan.mode === "two_choice"
        && !procedurePointsToProperty(unrepliedTurn.text, procedureAnswer.plan.target?.name ?? null);
      if (unknownButGeneral) console.log(JSON.stringify({ tag: "brain:procedure-unknown-general", conversationId }));
      // 2026-11-10 作業員1（proc-points-on-1108b の q374）: 決め打ちが下がった時（applyOverride が false＝coreWins）も、一般の問いは約束の依頼の2段で確認に戻さない
      if (unknownButGeneral) procedureGeneralReply = true;
      if (procedureAnswer?.plan.mode === "two_choice" && !unknownButGeneral) {
        if (applyOverride(demotedOverrides, "procedure_move_in", "rule:procedure_question_move_in_unknown", "property_check_result", finalAix)) {
          finalAix = "property_check_result";
          sceneSignalCheckPattern = "mgmt_move_in";
          decisionSource = "rule:procedure_question_move_in_unknown";
          procedureDecision = "two_choice";
        }
      } else if (applyOverride(demotedOverrides, "procedure_move_in", "rule:procedure_question_reply", null, finalAix)) {
        finalAix = null;
        sceneSignalCheckPattern = null;
        decisionSource = "rule:procedure_question_reply";
        procedureDecision = "reply";
        // 2026-11-07 作業員1（型2・q374）: 物件を指さない一般の問いで返信に決めた番は、下の約束の依頼からの2段（tcPromiseAix）で確認の約束に戻さない
        if (unknownButGeneral) procedureGeneralReply = true;
      }
    }
    // 2026-09-30 竹内「確認した＝設備や入居のことや管理会社に確認が必要な部分。物件資料に記載があればそこで答えて大丈夫」:
    //   入居可能日・ペット・駐車場の質問で、主のお部屋の資料に答えが全部書いてある → AIX【確認した】ではなく返信（資料の文字のまま）。
    //   1つでも資料で分からない → 従来どおり AIX【確認した（条件・交渉）】（ブレインの選んだ AIX は変えない）。上書きは 物件確認した／確認します だけ
    let confirmTopicReply = false;
    // 8巡目（10/08）: 退去予定で日付が分かる内覧の希望は「〇月〇日以降にご内覧可能です」と直接答える（下の内覧の判定で決める）
    let viewingDateAnswer: { sentence: string; viewableYmd: string; from: string } | null = null;
    if (!promiseAix && !procedureDecision && confirmTopic?.allInMaterial && !isPostApplyStatus(convStatus)
      && (!sceneEvidence || sceneEvidence.scene === "S2_move_in")
      && (finalAix === "property_check_result" || finalAix === "acknowledge_check")) {
      finalAix = docFactAixOn() ? "property_check_result" : null; // 2026-12-16 W2（竹内さん ebf25577「資料の事実は全部 AIX」・DOC_FACT_AIX 既定 off）: 返信にせず AIX【物件について】へ（印 +doc_fact_aix）
      sceneSignalCheckPattern = null;
      decisionSource = docFactAixOn() ? "rule:confirm_topic_in_material+doc_fact_aix" : "rule:confirm_topic_in_material";
      confirmTopicReply = !docFactAixOn();
    }
    // 2026-10-08 8巡目 竹内「資料に書いてある事は返信の本文で答えて良い」: 契約条件の質問で、聞かれた項目が全部その物件の資料に書いてある → 返信（資料の文字のまま）。
    //   上書きは 物件確認した／確認します／保証会社について（資料に会社名が1社だけ）だけ。1つでも資料に無ければ従来どおり AIX。戻す CONTRACT_TERMS_REPLY=off
    if (!confirmTopicReply && !promiseAix && !procedureDecision && contractTerms?.allInMaterial && !isPostApplyStatus(convStatus)
      && process.env.CONTRACT_TERMS_REPLY !== "off"
      && (!sceneEvidence || sceneEvidence.scene === "S2_move_in" || sceneEvidence.scene === "S3_screening"
        // 礼金・敷金・フリーレントだけを聞いた番（初期費用の中身・総額は聞いていない）は S9 でも資料で答える（YUMA「礼金はかかりますか？」が AIX【初期費用について】になった）
        // 2026-11-11 作業員1（弱い所 564・実物 10597「室内清掃費ってつけないんですかね？」）: 清掃費（CONTRACT_TERMS_PET_CLEANING=on の時だけ拾う）も同じ
        || (sceneEvidence.scene === "S9_cost_breakdown" && contractTerms.topics.every((t) => t === "key_money" || t === "deposit" || t === "free_rent" || t === "cleaning_fee")
          && !/初期費用|内訳|総額|合計|全部で|トータル/.test(unrepliedTurn.text ?? "")))
      && (finalAix === "property_check_result" || finalAix === "acknowledge_check" || (finalAix === "cost_breakdown" && sceneEvidence?.scene === "S9_cost_breakdown")
        || (finalAix === "guarantor_info" && contractTerms.topics.every((t) => t === "guarantor_company") && contractTerms.routes.every((r) => !/複数/.test(r.why))))) {
      finalAix = docFactAixOn() ? "property_check_result" : null; // 2026-12-16 W2（竹内さん ebf25577「資料の事実は全部 AIX」・DOC_FACT_AIX 既定 off）: 返信にせず AIX【物件について】へ（印 +doc_fact_aix）
      sceneSignalCheckPattern = null;
      decisionSource = docFactAixOn() ? "rule:contract_terms_in_material+doc_fact_aix" : "rule:contract_terms_in_material";
      confirmTopicReply = !docFactAixOn();
    }
    // 9巡目（10/08・8巡目の残り）: 送った物件を指して契約条件を聞いた番（「ここ駐車場ありますか？？」）で、答えが全部資料にあるのに
    //   LLM が物件の AIX（物件送付・オススメ・探す＝条件の追加と読んだ）を選んだ → 2段の「ピックアップの約束」にせず資料で答える返信に。
    //   実送信 180日 22番で物件を指した駐車場の質問をピックアップの約束だけで返した番は 0（同じ連投で別の条件を言った1番だけ＝isTermsInquiryOnSentProperty が外す）。
    //   約束を果たす AIX（promiseAix）・申込以降は触らない。戻す CONTRACT_TERMS_PICKUP_GUARD=off
    if (!confirmTopicReply && !promiseAix && !procedureDecision && contractTerms?.allInMaterial && !isPostApplyStatus(convStatus)
      && process.env.CONTRACT_TERMS_REPLY !== "off" && process.env.CONTRACT_TERMS_PICKUP_GUARD !== "off"
      && (finalAix === "property_send" || finalAix === "property_recommendation" || finalAix === "property_search")
      && isTermsInquiryOnSentProperty(unrepliedTurn.text)) {
      console.log(JSON.stringify({ tag: "brain:contract-terms-over-pickup", conversationId, from: finalAix }));
      finalAix = docFactAixOn() ? "property_check_result" : null; // 2026-12-16 W2（竹内さん ebf25577「資料の事実は全部 AIX」・DOC_FACT_AIX 既定 off）: 返信にせず AIX【物件について】へ（印 +doc_fact_aix）
      sceneSignalCheckPattern = null;
      decisionSource = docFactAixOn() ? "rule:contract_terms_in_material+doc_fact_aix" : "rule:contract_terms_in_material";
      confirmTopicReply = !docFactAixOn();
    }
    // 2026-09-27 竹内（YUMA の返信テスト）「この場面は見積書を正解にする」: こちらが送ったお部屋（エステムコート大阪WEST）に「いいですね」→
    //   「見積もりお願いできますか」で、LLM が 物件確認した（募集状況を確認し報告）を選んだ。
    //   主のお部屋（customer-state の focus）がこちらの送ったお部屋で、今回の連投が見積もりの依頼なら 見積書送る（focused-estimate-request.ts）。
    //   実送信（180日・scripts/audit-focused-estimate-request.ts）: この場面 52件で次の AIX は 見積書送る 47・物件確認した＋御見積書同封 2・物件確認のみ 1。
    //   お客様が持ち込んだお部屋（URL・画像）の見積もりの依頼 129件は 物件確認した 37・見積書送る 28 と分かれる → そちらは従来どおり（focus_not_ours）。
    //   上書きするのは AIX なし／確認します／物件確認した だけ（内覧・申込・ピックアップ等の判断はそのまま）。
    //   室内写真（S11）・保証会社（S3）・安さへの不審（S8）・費用の中身（S9）・入居日の質問（S2）は、それぞれの決まり・ブレインの判断が先（S8/S9 は見積書送るも上書きする）。
    //   空き状況・内覧も同じ連投で聞かれた時は上書きしない（物件確認した＋御見積書同封なら両方に1通で答えられる）
    let focusedEstimateOverride: string | null = null;
    // 2026-10-18 竹内さん 10/16: 見積もるお部屋の資料が届いてからの日数（こちらの送付・お客様の共有・募集状況の確認の一番新しい時）。7日以上なら先に最新の募集状況を確認する旨（two-stage estimate_stale）
    let focusedEstimateAgeDays: number | null = null;
    if (!promiseAix && !rentIncludedReply && (finalAix === null || finalAix === "acknowledge_check" || finalAix === "property_check_result")
      && sceneEvidence?.reasonCode !== "room_photo_request" && sceneEvidence?.reasonCode !== "guarantor_question"
      && sceneEvidence?.scene !== "S8_cost_doubt" && sceneEvidence?.scene !== "S9_cost_breakdown" && sceneEvidence?.scene !== "S2_move_in") {
      // 2026-12-09 作業員L2（9faff2ec）: 主が無い時は一番新しく送った1部屋（間にお客様の発言なし・既定 off FOCUSED_ESTIMATE_LAST_SEND）
      const focusRoom = focusRoomForEstimateAsk(customerState, typedMessages);
      const fe = (await import("@/app/lib/estimate-check-first")).withFocusedEstimateCheckFirst(resolveFocusedEstimateRequest(unrepliedTurn.text,
        focusRoom ? { name: focusRoom.name, sentByUs: focusRoom.sentByUs, ended: focusRoom.status === "ended" } : null), { events: focusRoom?.events ?? null, nowMs: Date.now(), convId: conversationId }); // 2026-12-09 作業員F（a092eb66・ESTIMATE_CHECK_FIRST 既定 off）: 7日以内にこちらが送り・確かめていない部屋は物件確認した が先
      // 2026-10-20 試験の道の外れ④（q182・BRAIN_ROUTE_FIX_1020 focused_estimate）: 主のお部屋への見積の依頼（本番 52件で次の AIX 見積書送る 47）は信号の家族ごと下げない
      if (fe.hit && (routeFix1020("focused_estimate") || applyOverride(demotedOverrides, "signal", "signal:focused_estimate_request", "estimate_sheet", finalAix))) {
        finalAix = fe.aix;
        sceneSignalCheckPattern = null;
        decisionSource = fe.source;
        focusedEstimateOverride = fe.overrideName;
        if (focusRoom) {
          const fresh = focusRoom.events.filter((e) => e.kind === "sent" || e.kind === "customer_shared" || e.kind === "check_available" || e.kind === "check_vacating").map((e) => Date.parse(e.at)).filter((x) => Number.isFinite(x));
          if (fresh.length) focusedEstimateAgeDays = (Date.now() - Math.max(...fresh)) / 86_400_000;
        }
      }
    }
    // 2026-09-14 竹内（ゆうこ事例）「見積書は物件が送られた時や物件の画像が送られた時等や見積依頼があった時」:
    //   物件が1件も無い（こちらの送付0・見積なし／会話のどこにもお客様の URL・画像・号室・「ここの」・見積の語なし）のに 見積書送る → 外す。
    //   お客様が条件を送っていれば物件ピックアップ、それ以外は AIX なし（質問に答えて「初期費用を抑える」一文＝返信側）
    if (!promiseAix && finalAix === "estimate_sheet" && !estimatePropertyInPlay) {
      finalAix = messagesOldestFirst.some((m) => m.sender === "customer" && isConditionFormMessage(m.text ?? "")) ? "property_send" : null;
      decisionSource = "correction:estimate_no_property";
    }
    // 2026-09-15 竹内（朱莉事例）「前に送ってる文と同じ内容を生成しない。ここは返信せずに、連絡を待つ形なので、物件ピックアップと物件オススメの AIX をセットしておく」:
    //   こちらが締め（「気になる点出てきましたら何時でもお気軽にご連絡ください」）を送った後にお客様がお礼・了承だけ返した → 返信しない（連絡待ち）。
    //   物件を送っている提案中なら、次の一手はこちらが次の物件を送ること → AIX【物件ピックアップした】（2つ目に物件オススメ）をセットし、
    //   reply_mode=aix で自動の下書きを作らない。旧: ブレインは「感謝を受け取り待ちの姿勢で締める」・AIX なし → 下書きが直前の締めとほぼ同じ文になった。
    //   実データ（8月〜・こちらの締めの後のお礼だけ 10件）: 返信しなかった 8（うち4件は後で物件を AIX で送った）・返信した 2（どちらも新しい内容）。
    //   判定は closed-ack.resolveClosedAck。ブレインが他の AIX（見積書送る 等）を選んだ時はそのまま
    const closedAck = resolveClosedAck(messagesOldestFirst.map((m) => ({ sender: m.sender, text: m.text })), customerAckAfter);
    const phaseNow = convStatus ? STATUS_TO_PHASE[convStatus] ?? null : null;
    let closedAckWait = false;
    if (!promiseAix && !rentIncludedReply && closedAck.closed && brainLedger.facts.propertiesSentCount > 0
      && (phaseNow === "proposing" || phaseNow === "hearing")
      && (finalAix === null || finalAix === "acknowledge_check" || finalAix === "property_send" || finalAix === "property_recommendation")
      // 2026-10-13（ブレインの使い残し 4-4）: 下げる（材料は LLM の前に closedAckMaterialLine で渡した）。戻す BRAIN_DEMOTE_CLOSED_ACK=off
      && applyOverride(demotedOverrides, "closed_ack_wait", "rule:closed_ack_wait", "property_send", finalAix)) {
      finalAix = "property_send";
      decisionSource = "rule:closed_ack_wait";
      closedAckWait = true;
    }
    // 2026-10-06 ⑫ 竹内さん「状況理解できていない。ここは移動の連絡まちの状況」（末桜 10/02）:
    //   こちらの最後の発言が「お客様の情報が分かったら（決まったら）知らせて」で、お客様はお礼・お詫び・了承だけ → お客様の連絡待ち。
    //   前のピックアップの約束（promise:pickup）があっても、今はピックアップ・約束の返信・AIX を出さない（約束と AIX要対応は pending_pickup で残る）。
    //   本番（365日）でこの状態のお客様のお礼にスタッフが返したのは 0/1（返事なし・scripts/audit-waiting-customer-info.ts）→ 下書きも作らない（generate-draft-bg-async）
    const waitingInfo = waitingOnCustomerInfo(messagesOldestFirst.map((m) => ({ sender: m.sender, text: m.text })));
    let waitingCustomerInfo = false;
    if (waitingInfo.waiting && (finalAix === null || /^(?:property_send|property_recommendation|property_search|acknowledge_check|property_check_result|estimate_sheet)$/.test(finalAix))) {
      finalAix = null;
      sceneSignalCheckPattern = null;
      decisionSource = "rule:waiting_customer_info";
      waitingCustomerInfo = true;
      closedAckWait = false;
    }
    // 2026-10-08 竹内さん（入居の時期が先）: 今は物件ピックアップの番ではなく「理想の流れ（1ヶ月半前から探す）＋連絡の日の約束」の返信の番
    //   （スタッフだけが知る情報は無い＝返信）。上書きは AIX なし・物件の AIX・内覧調整・条件ヒアリングだけ（確認・見積書の約束を果たす番はそのまま）
    let farMoveIn: import("@/app/lib/contact-promise").FarMoveInPlan | null = null;
    if (farMoveInEarly && !waitingCustomerInfo && !/^promise:(?:check|estimate)/.test(String(decisionSource ?? ""))
      && (finalAix === null || /^(?:property_send|property_recommendation|property_search|viewing_invite|condition_hearing)$/.test(finalAix))) {
      finalAix = null;
      sceneSignalCheckPattern = null;
      decisionSource = "rule:far_move_in_contact";
      farMoveIn = farMoveInEarly;
    }
    // 2026-10-08 竹内さん「基本 A で、期間が長すぎたら B」: お金の用意できる日まで20日より先（payment-timing の B）なら AIX【申込へ】を出さず、
    //   返信で申込の時期を伝えて連絡の日を約束する（文の型は注記の「使う一文」）。A はそのまま（申込へ可）。PAYMENT_TIMING=off で止まる
    let paymentTimingWait = false;
    if (paymentPlan?.decision === "B" && finalAix === "application_push" && !isPostApplyStatus(convStatus)) {
      finalAix = null;
      sceneSignalCheckPattern = null;
      decisionSource = "rule:payment_timing_wait";
      paymentTimingWait = true;
    }
    // 2026-09-16 竹内（YUYA 事例）「内覧が10:40〜なので、AIX の挨拶ボタン内覧後のピッカーでセットしている形とする」:
    //   内覧当日にこちらが送り出した（お気をつけてお越しください）後のお客様のお礼だけ → 返信しないで内覧を待つ。
    //   次の一手は内覧が終わってからの挨拶 → AIX【挨拶（内覧後）】をセットし reply_mode=aix で自動の下書きを作らない。
    //   実データ（180日）: この場面でスタッフは返信せず、内覧後に「本日お時間頂きありがとうございました」（60件）を送っている
    const viewingDayAck = resolveViewingDayAck(
      messagesOldestFirst.map((m) => ({ sender: m.sender, text: m.text })),
      customerAckAfter,
      brainLedger.facts.viewingAppointment?.day === "today",
    );
    let viewingDayWait = false;
    if (!promiseAix && !closedAckWait && viewingDayAck.hold
      && (finalAix === null || finalAix === "meeting_place" || finalAix === "acknowledge_check" || finalAix === "greeting_viewing")
      // 2026-10-13（ブレインの使い残し 4-5）: 下げる（材料は LLM の前に viewingDayAckMaterialLine で渡した）。戻す BRAIN_DEMOTE_VIEWING_DAY_ACK=off
      && applyOverride(demotedOverrides, "viewing_day_ack", "rule:viewing_day_ack", "greeting_viewing", finalAix)) {
      finalAix = "greeting_viewing";
      decisionSource = "rule:viewing_day_ack";
      viewingDayWait = true;
    }
    // 10巡目（10/08 竹内さん「挨拶は、スタッフが内覧をちゃんとあると思うために入れている。忘れないため」）: 確定した内覧の当日で、まだ当日の挨拶を送っていない番は
    //   AIX【内覧挨拶→内覧前】を優先の候補に（LLM が AIX なしにした番だけ・約束を果たす AIX は先）。済んだ・キャンセルの内覧は台帳が viewingAppointment を null にする。戻す VIEWING_DAY_GREETING=off
    // 再生（10/08 r10b・60番）: 内覧当日の質問（「駐車場は近くのパーキングでよろしいですか」）・付き添いの連絡・紹介の話にも挨拶の AIX を立て、答えの返信を止めた（3番・人は返信）
    //   → お客様の発言がお礼・了承だけの番に限る（質問・連絡には返信で答える。発言の無い朝に出すのは別の仕組み＝提案）
    if (!promiseAix && !viewingDayWait && !(viewingDayAck.hold && overrideDemoted("viewing_day_ack")) && !closedAckWait && finalAix === null && !isPostApplyStatus(convStatus)
      && (customerAckAfter || (!unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? "")))
      && viewingDayGreetingDue({
        appointmentDay: brainLedger.facts.viewingAppointment?.day ?? null,
        flowReason: brainLedger.facts.viewingFlow?.reason ?? null, // 2026-10-08 取りやめの後は出さない（朝の cron と同じ viewingFlowCancelled）
        staffMessages: messagesOldestFirst.filter((m) => m.sender !== "customer").map((m) => ({ text: m.text ?? "", createdAt: m.created_at })),
        aixTypesToday: aixLogs.filter((l) => Math.floor((Date.parse(String((l as { created_at?: string }).created_at ?? "")) + 9 * 3600_000) / 86_400_000) === Math.floor((Date.now() + 9 * 3600_000) / 86_400_000)).map((l) => String(l.aix_type ?? "")),
        nowMs: Date.now(),
      })) {
      finalAix = "greeting_viewing";
      decisionSource = VIEWING_DAY_GREETING_SOURCE;
      console.log(JSON.stringify({ tag: "brain:viewing-day-greeting", conversationId }));
    }
    // 10巡目（再生 r10c）: 内覧当日のお客様の連絡（遅れる・向かう・付き添い）に LLM が内覧挨拶の AIX を選んだ → 返信（「かしこまりました！！お気をつけてお越しください😌！！」人 12/17）。
    //   お客様が来る事を自分で伝えている＝確認（リマインド）の挨拶は要らない。戻す VIEWING_DAY_GREETING=off
    if (finalAix === "greeting_viewing" && decisionSource === "llm" && process.env.VIEWING_DAY_GREETING !== "off" && isViewingDayNotice(unrepliedTurn.text ?? "")) {
      finalAix = null;
      decisionSource = "rule:viewing_day_notice_reply";
    }
    // 2026-09-23 竹内（あっぴ事例）「なんでこの場面 AIX の物件ピックアップがセットされていないのか。この状況は物件を次送る状況」:
    //   未履行のピックアップ宣言が残っている間は「反応待ち」ではない（ボールはこちら側）。LLM がルール⑧で null を出しても
    //   ここで property_send を立て直す（決定論の合図1本・pending-pickup.resolvePendingPickup）。
    //   既存の線は壊さない: 宣言の直後は promise:pickup が先に決める／物件送付後は台帳が履行済みにする（pending=false）／
    //   締め後の了承（closed_ack）・内覧当日（viewing_day）・持込予告（customerWillSend）・申込以降はそれぞれ先に効く。
    //   根拠: 「出次第お送りします」宣言104件の履行率 79.8%（14日以内）・brain_no_aix の取り下げ11件中6件（55%）はその後実際に送っていた。
    const pendingPickup = resolvePendingPickup(
      {
        pickupPromisedUnfulfilled: brainLedger.facts.pickupPromisedUnfulfilled,
        pickupPromisedAt: brainLedger.facts.pickupPromisedAt,
        lastPropertiesSentAt: brainLedger.facts.lastPropertiesSentAt,
      },
      { postApply: isPostApplyStatus(convStatus), customerWillSend: customerWillSendFirst },
    );
    // 2026-10-01: 家賃込みかの質問だけの連投（rule:rent_included_reply）は返信で答える番＝ピックアップの合図で AIX を立て直さない
    // 2026-10-01 YUMA の再生: 手続きの質問（rule:procedure_question_reply）・資料で答えられる確認（rule:confirm_topic_in_material）も返信で答える番。
    //   「15日までに入居となると審査も…間に合うんですかね」（スタッフは審査と入居までの期間を手打ち）に、未履行の「新着で…随時お送り」の宣言から
    //   物件ピックアップを立て直して下書きが出なかった（signal:pending_pickup・穴:G5）
    if (!promiseAix && !closedAckWait && !viewingDayWait && !rentIncludedReply && procedureDecision !== "reply" && !confirmTopicReply && pendingPickup.pending && finalAix === null
      && applyOverride(demotedOverrides, "signal", "signal:pending_pickup", "property_send", finalAix)) {
      // 2026-10-21 つなぎ⑤: 新着の約束（出し切った後に探し続ける）は 物件オススメ（新着・1件）を先に（LINK_PROMISE_NEW_ARRIVAL_REC=on の時だけ・既定 off）
      const newArrivalRec = linkPromiseNewArrivalRecEnabled() && brainLedger.facts.pickupPromisedKind === "new_arrival";
      finalAix = newArrivalRec ? "property_recommendation" : "property_send";
      decisionSource = "signal:pending_pickup";
      promiseAltAction = promiseAltAction ?? (newArrivalRec ? "property_send" : "property_recommendation");
    }
    // 2026-10-02 竹内さんの決定「物件ピックアップは条件がそろってから。そろっていなければ AIX【条件ヒアリング】（フォーマットはそのまま・
    //   もらっている条件は項目に入れる）」: まだ物件を1件も送っていないのに条件（エリア＋家賃）がそろわないまま 物件ピックアップ を選んだ時は
    //   条件ヒアリング にする。線は app/lib/hearing-form.ts pickupConditionsReady（最初のピックアップ 212 の 94% がそろった側・
    //   スタッフがヒアリングを送った時点は 52% が足りない側・scripts/audit-pickup-conditions-complete.ts）。
    //   スタッフ自身の宣言（promise:pickup）・申込以降・物件オススメ（特定のお部屋）は触らない
    //   10/02 YUMA の最終の確かめ（Claude）: 見積書を送った後の「もう少し安くなりませんか？」で LLM の 物件ピックアップ（安い物件の追加）をヒアリングにしていた
    //   （台帳の物件送付 0・顧客の行なし）→ 物件がもう会話にある（見積書・物件確認・物件の AIX・こちらの資料・お客様の持ち込み）時は当てない
    // ── 2026-10-09 ブレインの試験（本質は正しいのに最終で外れた番）: 今の番の中身に合わない AIX を返信に戻す（turn-route-guards.ts・TURN_ROUTE_GUARDS=off）──
    //   ①物件の AIX（ピックアップ・オススメ・探す）なのに探す依頼でない番（検討します・キャンセル・会社の事実・探す依頼でない質問）→ 返信（後の2段のピックアップの約束にもしない）
    //   ②AIX【内覧調整】なのに内覧を頼んでいない・決まった内覧への追加・〇日以降の事情 → 返信
    const turnTextNoImg = textWithoutImages((() => { const out: string[] = []; for (const m of typedMessages) { if (m.sender !== "customer") break; out.unshift(m.text ?? ""); } return out; })());
    if (!promiseAix && turnRouteGuardsEnabled() && !isPostApplyStatus(convStatus)) {
      if (finalAix && /^(?:property_send|property_recommendation|property_search)$/.test(finalAix)) {
        const np = notPickupTurn({
          text: turnTextNoImg,
          ackOnly: aixSetNow.or(customerAckAfter || (!unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? ""))),
          conditionChangeType: typeof parsed.condition_change_type === "string" ? parsed.condition_change_type : null,
          hesitancy: typeof parsed.hesitancy_pattern === "string" ? parsed.hesitancy_pattern : null,
          companyFactAsked: matchCompanyFacts(turnTextNoImg).length > 0,
          // 10/15: ブレインが全力サポートを候補にした番（新着・他にあるか）は物件の AIX を消さない（ZENRYOKU_CANDIDATE_EXIT=off で旧）
          zenryokuCandidate: (parsed as { zenryoku_candidate?: unknown }).zenryoku_candidate === true,
        });
        if (np.yes && applyOverride(demotedOverrides, "turn_route_guards", "guard:not_pickup_turn", null, finalAix)) {
          console.log(JSON.stringify({ tag: "brain:not-pickup-turn", conversationId, from: finalAix, why: np.why }));
          finalAix = null; sceneSignalCheckPattern = null;
          decisionSource = `${decisionSource ?? "llm"}+not_pickup_turn`;
        }
      }
      if (finalAix === "estimate_sheet") {
        const er = aixSetNow.guard(finalAix, () => estimateToReply({ text: turnTextNoImg, turnHasPropertyMedia: unrepliedTurn.hasImage || /https?:\/\//.test(unrepliedTurn.text ?? ""), ownReturnedEstimate: ownPropertyReturnedAll && ownPropertyReturnedEstimateOn() }));
        if (er.yes && applyOverride(demotedOverrides, "turn_route_guards", "guard:estimate_to_reply", null, finalAix)) {
          console.log(JSON.stringify({ tag: "brain:estimate-to-reply", conversationId, why: er.why }));
          finalAix = null; sceneSignalCheckPattern = null;
          decisionSource = `${decisionSource ?? "llm"}+estimate_to_reply`;
        }
      }
      if (finalAix === "guarantor_info" && guarantorAsCondition(turnTextNoImg) && applyOverride(demotedOverrides, "turn_route_guards", "guard:guarantor_as_condition", "property_send", finalAix)) {
        console.log(JSON.stringify({ tag: "brain:guarantor-as-condition", conversationId }));
        finalAix = "property_send"; sceneSignalCheckPattern = null;   // 後の2段の判定で探す約束（pickup）になる
        decisionSource = `${decisionSource ?? "llm"}+guarantor_as_condition`;
      }
      if (finalAix === "viewing_invite") {
        const vr = viewingInviteToReply({ text: turnTextNoImg, viewingDecided: !!brainLedger.facts.viewingAppointment });
        if (vr.yes && applyOverride(demotedOverrides, "turn_route_guards", "guard:viewing_to_reply", null, finalAix)) {
          console.log(JSON.stringify({ tag: "brain:viewing-invite-to-reply", conversationId, why: vr.why }));
          finalAix = null; sceneSignalCheckPattern = null;
          decisionSource = `${decisionSource ?? "llm"}+viewing_to_reply`;
        }
      }
    }
    const propertyAlreadyInPlay = brainLedger.facts.estimateSent
      || aixLogs.some((l) => l.aix_type === "property_send" || l.aix_type === "property_recommendation" || l.aix_type === "property_check_result" || l.aix_type === "estimate_sheet")
      || messagesOldestFirst.some((m) => (m.sender !== "customer" && /🌟|[0-9０-９]{2,4}号室|ご査収|御見積書/.test(m.text ?? "")) || (m.sender === "customer" && /https?:\/\/|^\[画像\]/.test(m.text ?? "")));
    if (!promiseAix && finalAix === "property_send" && brainLedger.facts.propertiesSentCount === 0 && (pc?.property_send_count ?? 0) === 0 && !propertyAlreadyInPlay && !isPostApplyStatus(convStatus)) {
      const readiness = pickupConditionsReady(pc, messagesOldestFirst.filter((m) => m.sender === "customer").map((m) => m.text ?? ""));
      if (!readiness.ready) {
        finalAix = "condition_hearing";
        sceneSignalCheckPattern = null;
        decisionSource = `rule:conditions_incomplete_hearing(${readiness.missing.join("+")})`;
      }
    }
    // 2026-10-02 竹内さんの決定（2段の場面）「それで大丈夫。言い回しも実際のLINEにある」: 送れる物がまだ無い時（売上サポに未送付のピックアップが無い・
    //   確認の結果が無い・御見積書が無い）は今の一手を約束の返信にする（AIX は約束を送った後に promise:* で立つ）。
    //   AIX【確認します】もブレインの候補から外す（同じ確認の約束の返信→後で AIX【物件確認した】・画面のボタンは残す）。判定は app/lib/two-stage.ts
    // AIX【確認します】はブレインの候補から外す（竹内さんの決定②）: 確認の約束を果たす場面（promise:check 等）は AIX【物件確認した】に、
    //   それ以外は下の2段の判定で約束の返信に
    // 10巡目（10/08 竹内さんの答え1）: 御見積書を送った後の「更に安くならないか」は AIX【確認します】（ピッカー 代表確認（初期費用））＝代表に更なる割引を確認する約束を AIX で送る。
    //   結果は AIX【確認した→代表に確認した】。御見積書の前の「安くなりますか」は見積書送る（9巡目 39d0ca54 と同じ線）。約束を果たす AIX・申込以降は触らない。戻す FURTHER_DISCOUNT_DAIHYO=off
    if (!promiseAix && furtherDiscountDaihyo({ turnText: unrepliedTurn.text, estimateSent: brainLedger.facts.estimateSent, postApply: isPostApplyStatus(convStatus), recent: messagesOldestFirst })) {
      console.log(JSON.stringify({ tag: "brain:further-discount-daihyo", conversationId, from: finalAix }));
      finalAix = "acknowledge_check";
      sceneSignalCheckPattern = null;
      decisionSource = FURTHER_DISCOUNT_SOURCE;
    }
    // 戻す（10/09 調査の担当）: BRAIN_ACK_TO_CHECK=off で確認します→物件確認した の置き換えをしない
    if (finalAix === "acknowledge_check" && decisionSource !== FURTHER_DISCOUNT_SOURCE && (process.env.BRAIN_ACK_TO_CHECK ?? "").toLowerCase() !== "off") {
      finalAix = "property_check_result";
      decisionSource = decisionSource ? `${decisionSource}+ack_to_check` : "correction:ack_to_check";
    }
    // 2026-10-20 試験の道の外れ⑦（q170・BRAIN_ROUTE_FIX_1020 concern_repickup・app/lib/brain-route-fix-1020.ts）: 送った物件への不満（お風呂が狭い）に
    //   ルール⑨（懸念→条件に変えた再ピックアップの宣言）があるのに LLM が返信だけにした番は、その依頼を探す約束（about=search_condition）に直す＝下の約束の2段に入る
    if (routeFix1020("concern_repickup") && !promiseAix) {
      const tcRaw = (parsed as { turn_contract?: unknown }).turn_contract;
      const idx = concernRepickupTarget({
        concern: (parsed as { customer_concern?: { topic?: unknown; object?: unknown } | null }).customer_concern ?? null,
        customerText: unrepliedTurn.text ?? "",
        ackOnly: customerAckAfter || (!unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? "")),
        propertiesSent: brainLedger.facts.propertiesSentCount > 0,
        finalAix, decisionSource, postApply: isPostApplyStatus(convStatus), tc: tcRaw,
      });
      if (idx !== null && tcRaw && typeof tcRaw === "object") {
        const asks = (tcRaw as { asks: Array<Record<string, unknown>> }).asks;
        const answer = concernRepickupAnswer((parsed as { customer_concern?: { object?: unknown } | null }).customer_concern?.object);
        asks[idx] = { ...asks[idx], route: "promise", about: "search_condition", answer, aix: null };
        const av = (parsed as { avoid_topics?: unknown }).avoid_topics;
        if (Array.isArray(av)) (parsed as { avoid_topics?: unknown }).avoid_topics = av.filter((t) => !/ピックアップ|新規物件|他の物件/.test(String(t)));
        console.log(JSON.stringify({ tag: "brain:route-fix-1020", part: "concern_repickup", conversationId, answer }));
      }
    }
    // 2026-10-15（q153）: ブレインが AIX の欄を空にしたまま turn_contract で「お部屋をピックアップしてお送りする」約束（route=promise・探す条件／送った物件への反応）を
    //   言った番は、その約束を2段（約束の返信→後で物件の AIX）に通す。規則が何も変えていない番（decisionSource 無し）・お礼だけでない番だけ。戻す BRAIN_PROMISE_PICKUP=off
    if (!finalAix && decisionSource === null && !promiseAix && !isPostApplyStatus(convStatus)
      && !(customerAckAfter || (!unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? "")))
      && brainContractPromisesPickup((parsed as { turn_contract?: unknown }).turn_contract)) {
      console.log(JSON.stringify({ tag: "brain:contract-promise-pickup", conversationId }));
      finalAix = "property_send";
      decisionSource = "brain:contract_promise_pickup";
    }
    let twoStage: TwoStageVerdict | null = null;
    let roomPhotoAtHandForChoice: boolean | null = null; // 2026-11-06 弱い所 341: 室内写真の依頼で頼まれた物件の室内イメージが手元にあるか（2択の返信の側を外す材料）
    let pickupReadyForChoice: boolean | null = null; // 10/08 検索の結果で選ぶ2択（search-result-choice.ts）に渡す

    // 2026-10-16（q133・q150・q157）: 本質が確認・見積の約束で最後の aix が null の番も 2段の判定に入れる（brain-route-keep.promiseAixFromContract・BRAIN_TC_PROMISE_TWO_STAGE=off）
    const { promiseAixFromContract, tcPromiseTwoStageEnabled } = await import("@/app/lib/brain-route-keep");
    // 2026-10-20 試験の道の外れ③（q184・BRAIN_ROUTE_FIX_1020 contract_aix）: 最後の aix が空のまま turn_contract の依頼を route=aix（見積書送る等）と書いた番は、
    //   その AIX を最後の aix にする（後の reconcile が依頼を約束に直してただの返信になっていた）。規則が何も決めていない番だけ
    // 2026-10-21 竹内さん A1「すぐAIXでかえす」: 確かめれば分かる問い（物件確認した・見積書送る）を依頼で route=aix と書いた番は、contract_aix が off でも
    //   その AIX を最後の aix にする（試験 ans1021b q133#2: 依頼は見積書送るの AIX・最後の aix が空 → 後の reconcile が約束に直し、出し切りの締めの返信になった）。
    //   他の AIX の種類は contract_aix（既定 off）のまま。戻す TWO_STAGE_ANSWERABLE_DIRECT=off
    const answerableContractAix = answerableDirectEnabled();
    if (!finalAix && decisionSource === null && !promiseAix && (routeFix1020("contract_aix") || answerableContractAix) && !isPostApplyStatus(convStatus)) {
      const k = contractAixWhenTopEmpty((parsed as { turn_contract?: unknown }).turn_contract, (x) => normalizeAixActionKey(x as string));
      if (k && AIX_BRAIN_NOTES[k] && (routeFix1020("contract_aix") || k === "property_check_result" || k === "estimate_sheet")) {
        finalAix = k;
        decisionSource = "brain:contract_aix";
        console.log(JSON.stringify({ tag: "brain:route-fix-1020", part: "contract_aix", conversationId, aix: k }));
      }
    }
    // 2026-10-20 試験の道の外れ⑤b（q177・BRAIN_ROUTE_FIX_1020 check_after_result・P0「AIX と返信の分け方」）: 確認の結果を返した直後の追いの質問を
    //   ブレインが確認の約束（route=promise）にした番は、答えがスタッフにしか分からない＝AIX【物件確認した】を直接（約束の返信にしない）
    let checkAfterResult = false;
    if (!finalAix && decisionSource === null && !promiseAix && routeFix1020("check_after_result") && !isPostApplyStatus(convStatus)
      && contractPromiseIsCheck((parsed as { turn_contract?: unknown }).turn_contract)
      && checkAfterResultTurnOk(unrepliedTurn.text ?? "", !!unrepliedTurn.hasImage)) {
      const lastStaff = [...messagesOldestFirst].reverse().find((m) => m.sender !== "customer" && (m.text ?? "").trim() && !/^\[(?:画像|動画|スタンプ|ファイル)\]/.test(m.text ?? ""));
      const turnAt = [...typedMessages].reverse().filter((m) => m.sender === "customer").slice(-1)[0]?.created_at ?? null;
      if (lastStaffReportedResult(lastStaff ? { text: lastStaff.text ?? null, at: lastStaff.created_at ?? null } : null, turnAt)) {
        finalAix = "property_check_result";
        decisionSource = "brain:check_after_result";
        checkAfterResult = true;
        console.log(JSON.stringify({ tag: "brain:route-fix-1020", part: "check_after_result", conversationId }));
      }
    }
    // 2026-10-20 試験の道の外れ⑤（q177・BRAIN_ROUTE_FIX_1020 promise_check）: 約束の依頼の答えが「確認させて頂きます」だけ（about=設備など）でも確認の約束として2段へ
    const tcPromiseAix = !finalAix && !procedureGeneralReply && tcPromiseTwoStageEnabled()
      ? (promiseAixFromContract((parsed as { turn_contract?: unknown }).turn_contract)
        ?? (routeFix1020("promise_check") && contractPromiseIsCheck((parsed as { turn_contract?: unknown }).turn_contract) ? "property_check_result" : null))
      : null;
    if (tcPromiseAix) console.log(JSON.stringify({ tag: "brain:tc-promise-two-stage", conversationId, aix: tcPromiseAix }));
    const twoStageAix = finalAix ?? tcPromiseAix;
    if (twoStageAix && /^(?:property_send|property_recommendation|property_search|property_check_result|acknowledge_check|estimate_sheet|guarantor_info|viewing_invite)$/.test(twoStageAix)) {
      let pickupReady = false;
      if (finalAix === "property_send" || finalAix === "property_recommendation" || finalAix === "property_search") {
        try {
          // 3巡目（10/07）: pending の有無だけでなく新しさで（two-stage.freshPickupReady・PICKUP_READY_FRESH=off で戻す）
          const { data: pend, error: pendErr } = await supabase.from("property_pickups").select("created_at, expired_at").eq("conversation_id", conversationId).eq("status", "pending").order("created_at", { ascending: false }).limit(50);
          if (pendErr) throw pendErr;
          pickupReady = freshPickupReady((pend ?? []) as Array<{ created_at: string; expired_at: string | null }>, { lastPropertiesSentAt: brainLedger.facts.lastPropertiesSentAt, nowMs: Date.now() });
          // 5巡目（10/07・竹内さん「条件が変わった時は約束の文を先に出す」）: お客様が今回 条件を言い直した・足した番は、売上サポの候補（前の条件で作った物）が
          //   新しくても「今送れる物」にしない＝探す約束の返信（2段）→ 新しい条件で探した後で AIX【物件ピックアップ】。
          //   見張りの外れ（10/02〜10/05 の 4番: d3a56a97・ac34b364・331b0338・a260169b）はブレインが llm の property_send を直接・スタッフは「〜ピックアップさせていただきます」。
          //   判定はブレインの condition_change_type（ピックアップの依頼 pickup_request は除く）か場面の判定（reply-scene の conditions）。戻す: TWO_STAGE_CONDITION_CHANGE=off
          if (pickupReady && (process.env.TWO_STAGE_CONDITION_CHANGE ?? "").toLowerCase() !== "off") {
            const cct = typeof parsed.condition_change_type === "string" ? parsed.condition_change_type : "";
            const changedNow = conditionChangedThisTurn(cct, resolveReplyScene({ customerText: unrepliedTurn.text ?? "" }).scene);
            if (changedNow) {
              pickupReady = false;
              console.log(JSON.stringify({ tag: "brain:two-stage-condition-change", conversationId, cct: cct || null }));
            }
          }
        } catch { pickupReady = true; } // 読めない時は AIX のまま（今まで通り）
        pickupReadyForChoice = pickupReady;
      }
      // 5巡目（10/07）: 室内写真の依頼は、頼まれた物件の室内イメージが手元にあれば AIX を直接（two-stage roomPhoto・room-photo-material）
      let roomPhoto: { atHand: boolean; why: string } | null = null;
      if (decisionSource === "signal:scene_S11_room_photo" && finalAix === "property_check_result") {
        try {
          const { loadPropertyThreads } = await import("@/app/lib/property-thread-server");
          const { photoMaterialAtHand, photoTargetsFromThread } = await import("@/app/lib/room-photo-material");
          const reqAt = typedMessages.find((m) => m.sender === "customer")?.created_at ?? new Date().toISOString();
          const pt = await Promise.race([loadPropertyThreads(conversationId, { asOf: reqAt }), new Promise<null>((r) => setTimeout(() => r(null), 8_000))]);
          const interiorAixNames = aixLogs.filter((l) => (l as { check_pattern?: string | null }).check_pattern === "interior_photo")
            .flatMap((l) => ((l as { property_names?: string[] | null }).property_names ?? []));
          const before = [...typedMessages].reverse().filter((m) => Date.parse(m.created_at) < Date.parse(reqAt))
            .map((m) => ({ sender: m.sender, text: m.text ?? "", createdAt: m.created_at, isImage: !!m.image_url }));
          const v = photoMaterialAtHand({ before, requestText: unrepliedTurn.text ?? "", targetRooms: photoTargetsFromThread(pt, reqAt), interiorAixNames });
          roomPhoto = { atHand: v.atHand, why: v.why };
          roomPhotoAtHandForChoice = v.atHand;
          console.log(JSON.stringify({ tag: "brain:room-photo-material", conversationId, atHand: v.atHand, why: v.why }));
        } catch (e) {
          console.warn("[brain-core] 室内写真の手元の判定に失敗（約束の道）:", e instanceof Error ? e.message : String(e));
          roomPhoto = { atHand: false, why: "判定に失敗" };
        }
      }
      // 6巡目（10/07 竹内さん「１退去予定ではない場合は内覧誘導する」）: 内覧の希望（日時なし）の番だけ、希望されたお部屋が退去予定かを決定論で読む
      //   （台帳の確認の結果 → 資料の退去予定日 → 会話の退去予定の話。viewing-check-first.viewingRoomVacating・線 scripts/audit-viewing-wish-vacating.ts）
      let viewingVacating: { vacating: boolean; why: string } | undefined;
      const vfNow = brainLedger.facts.viewingFlow;
      if (finalAix === "viewing_invite" && vfNow && (vfNow.stage === "none" || vfNow.stage === "wished") && vfNow.currentWish) {
        try {
          const mo = moveOutViewingVerdict(typedMessages, "newest_first");
          let threadCheck: ThreadRoomCheck = null;
          let otherRoomSentAfter = false;
          if (propertyThreadEnabled()) {
            const { loadPropertyThreads } = await import("@/app/lib/property-thread-server");
            const { buildingKeyOf } = await import("@/app/lib/customer-state");
            const pt = await Promise.race([loadPropertyThreads(conversationId), new Promise<null>((r) => setTimeout(() => r(null), 8_000))]);
            threadCheck = threadRoomCheckForTurn(pt);
            const moMsg = typedMessages.find((m) => m.sender !== "customer" && MOVE_OUT_PATTERN.test(m.text ?? ""));
            otherRoomSentAfter = otherRoomSentAfterMoveOut(pt?.rooms ?? null, moMsg?.created_at ?? null, moMsg ? buildingKeyOf(moMsg.text ?? "") : null);
          }
          viewingVacating = viewingRoomVacating({ threadCheck, notViewable: brainPropertyState?.notViewable ?? null, moveOutReason: mo.reason, otherRoomSentAfter });
          console.log(JSON.stringify({ tag: "brain:viewing-vacating", conversationId, vacating: viewingVacating.vacating, why: viewingVacating.why }));
        } catch (e) {
          console.warn("[brain-core] 退去予定の判定に失敗（今まで通り確認を挟む）:", e instanceof Error ? e.message : String(e));
        }
        // 8巡目（10/08 竹内さん「資料で退去予定日が分かる時は『〇月〇日以降ご内覧出来ます』と答える」）: 退去予定で日付が分かる時は確認の約束でなく直接答える。
        //   日付は こちらの送付の文（brainPropertyState＝AIX の物件オススメ等の「9月30日退去予定」）→ 主のお部屋の資料（procedure-answer の資料の行）の順。
        //   日付が分からない時だけ今まで通り確認の約束。戻す VIEWING_VACATING_DATE_ANSWER=off
        if (viewingVacating?.vacating && process.env.VIEWING_VACATING_DATE_ANSWER !== "off") {
          try {
            let raw: string | null = brainPropertyState?.notViewable ? brainPropertyState.vacancyDate : null;
            let from = "送付の文";
            if (!raw && focusRoomForMaterial) {
              const { loadRoomMaterialLines } = await import("@/app/lib/procedure-answer-server");
              const mat = await Promise.race([loadRoomMaterialLines({ conversationId, name: focusRoomForMaterial.name, roomNo: focusRoomForMaterial.roomNo }), new Promise<null>((r) => setTimeout(() => r(null), 6_000))]);
              raw = mat ? vacancyDateFromMaterial(mat.lines) : null;
              from = "資料";
            }
            const ans = vacatingViewingAnswer(raw);
            if (ans) viewingDateAnswer = { ...ans, from };
            console.log(JSON.stringify({ tag: "brain:viewing-vacating-date", conversationId, raw, from, answer: ans?.sentence ?? null }));
          } catch (e) { console.warn("[brain-core] 退去予定日の読み取りに失敗（確認の約束）:", e instanceof Error ? e.message : String(e)); }
        }
      }
      // 2026-11-05 弱い所 349（作業員7・統括役の決め (b)）: 審査の問い（S3）でブレインが AIX を空にして返信の依頼を書いた番（two-stage の check_question で書き換えない・TWO_STAGE_SCREENING_NO_REWRITE=on）
      // ブレイン自身の aix（場面の候補で埋まる前の LLM の出力）が空の番だけ（finalAix は場面の候補で埋まる＝q333 で印が立たなかった）
      const screeningBrainReply = sceneEvidence?.scene === "S3_screening" && /^(?:|null|none)$/i.test(String((parsed as { aix?: unknown }).aix ?? "").trim())
        && ((normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract)?.asks ?? []) as Array<{ route?: string }>).some((a) => a.route === "reply");
      // 2026-11-06 弱い所 351（作業員7・統括役の決め a）: 依頼が全部「送った物件への反応」で、ブレイン自身が aix を空にして返信／なしと決めた番（TWO_STAGE_SENT_REACTION_NO_REWRITE=on）
      const sentReactionAsks = (normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract)?.asks ?? []) as Array<{ route?: string; about?: string | null }>;
      const sentReactionBrainReply = /^(?:|null|none)$/i.test(String((parsed as { aix?: unknown }).aix ?? "").trim())
        && sentReactionAsks.length > 0 && sentReactionAsks.every((a) => a.about === "reaction_to_sent" && (a.route === "reply" || a.route === "none"));
      // 2026-11-13 作業員7b（BRAIN_AIX_FOLLOWS_CONTRACT・11/14 から既定 on・=off で止まる・app/lib/aix-follows-contract.ts）: 決まった道の物件の AIX がブレインの turn_contract と食い違う番は、2段・2択の前に本質の側に寄せる
      if (brainAixFollowsContractOn() && !isPostApplyStatus(convStatus)) {
        const fv = alignAixToContract({ keepBrainPropertyAix: tiersKeepPropertyAix({ given: aixSetNow.pickupOr(ackPickupPathGiven), messagesNewestFirst: typedMessages, pickupReady: pickupReadyMaterial, conversationId, searchNow: ackPickupSearchNowRec /* 2026-12-30 作業員W1（#598 ③・ALL_REPLY_KEEP_SEARCH_NOW 既定 off）: 探す今の番の印を守りに渡す */ }, markSink) /* 2026-12-02 夕 作業員A（q547・q549・BRAIN_TIERS_KEEP_PICKUP_AIX 既定 off） */, finalAix, rawAix: (parsed as { aix?: unknown }).aix, asks: (normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract)?.asks ?? []) as ContractAskLite[], generalMoveIn: generalMoveInFrom(typedMessages, unrepliedTurn, sentProps) /* 2026-12-09 作業員F（#876・GENERAL_MOVEIN_ANSWER 既定 off） */, decisionSource: aixSetNow.source(finalAix, decisionSource) /* 2027-01-02 統括役（#2307）: 約束の返信は済みのお礼の番は、④ の「依頼が約束だけ＝返信」に戻さない */, marks: markSink /* 2026-12-24 作業員W2（④ BRAIN_AIX_FOLLOWS_PROMISE_ONLY 既定 off・promise:* は当てない） */ });
        if (fv) {
          console.log(JSON.stringify({ tag: "brain:aix-follows-contract", conversationId, from: finalAix ?? null, to: fv.to === "aix" ? fv.aix : "reply", rule: fv.rule }));
          if (fv.to === "reply") {
            finalAix = null; sceneSignalCheckPattern = null; decisionSource = "brain:aix_follows_contract(reply)";
            // 2026-11-13 作業員C（q431）: 道だけ返信にすると、方向は物件の AIX に添える「ピックアップを実行して届ける」のまま＝返信の方向も揃える
            const rp = replyPlanAfterFollow({ direction: (parsed as { reply_direction?: unknown }).reply_direction, keyTopics: (parsed as { key_topics?: unknown }).key_topics, avoidTopics: (parsed as { avoid_topics?: unknown }).avoid_topics, openPickupPromise: promiseAix?.kind === "pickup", rule: fv.rule });
            if (rp.changed) {
              const pw = parsed as { reply_direction?: unknown; key_topics?: unknown; avoid_topics?: unknown };
              pw.reply_direction = rp.direction; pw.key_topics = rp.keyTopics; pw.avoid_topics = rp.avoidTopics;
              console.log(JSON.stringify({ tag: "brain:aix-follows-contract-reply-plan", conversationId, openPickupPromise: promiseAix?.kind === "pickup", direction: rp.direction }));
            }
          }
          else { finalAix = fv.aix; sceneSignalCheckPattern = null; decisionSource = decisionSource ?? "llm"; }
        }
      }
      const twoStageArgs: Parameters<typeof resolveTwoStageOrDirect>[0] = {
        // 2026-11-15 作業員H（TSUNAGI_ONE_PLACE・既定 off）: つなぎを決めるのは appeal-timing の判定1つ＝2段の NO_VIEWING はこれを読む
        appeal: appealTiming ? { kind: appealTiming.verdict.kind, level: appealTiming.verdict.level } : null,
        screeningBrainReply,
        sentReactionBrainReply,
        generalMoveIn: generalMoveInFrom(typedMessages, unrepliedTurn, sentProps), // 2026-12-09 作業員F（#876・GENERAL_MOVEIN_ANSWER 既定 off）: two-stage が募集状況の確認に倒れた番を返信の印に（general-movein-question.ts）
        // 2026-12-09 作業員F（TWO_STAGE_EQUIP_DEFER_BRINGIN_ONLY・既定 off）: 前に送った部屋・確かめた部屋がある（設備の問いを後回しにしない番の印）
        roomsInPlay: sentProps.some((p) => !p.shared_only) || aixLogs.some((l) => l.aix_type === "property_check_result"),
        marks: markSink, // 2027-01-02 作業員W2（#2253 の5歩目）: 2段の分かれ道が当たった番の試験の印（two-stage が書く・入れ物を渡すだけ）
        // 2026-11-13 作業員7b（ASK_PARTS_SPLIT・既定 off）: ブレインの依頼の部分が全部 今言えるか（持ち込みの網を下げる）
        askPartsAllNow: askPartsSplitOn() ? partsAllNow((normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract)?.asks ?? []) as Array<{ parts?: AskPart[] }>) : null,
        // 2026-11-05 作業員1（8959・q212）: 開いているピックアップの約束（台帳の最後の行は物件の送付と読む事がある＝ackRightAfterPromise が false になる）
        openPickupPromise: promiseAix?.kind === "pickup",
        // 2026-12-27 作業員W1（#1491・ESTIMATE_PROMISE_FIRST・q497）: 見積の約束がもう開いている＝果たす番は見積の AIX 直接の止めを掛けない（値を渡すだけ・分かれ道は two-stage）
        estimatePromiseOpen: brainLedger.facts.estimatePromisedUnfulfilled,
        finalAix: finalAix ?? tcPromiseAix, decisionSource: decisionSource ?? (tcPromiseAix ? "llm" : null), pickupReady, postApply: isPostApplyStatus(convStatus), roomPhoto,
        // 2026-10-21 見直し: 真の初回（下の初回のガードと同じ定義）は A1 の AIX 直接にしない（2段の約束のまま・ガードはこの後で決まる）
        firstContact: !isIncremental && !typedMessages.some((m) => m.sender === "staff" && m.text && m.text !== "[画像]" && m.text !== "[動画]"),
        // 5巡目（10/07）: 内覧の希望（日時の指定なし・内覧できるかまだ伝えていない）はまず内覧できるかの確認の約束（viewing-check-first）
        viewingCheckFirst: finalAix === "viewing_invite" && !viewingDateAnswer && !!brainLedger.facts.viewingFlow && viewingCheckFirst({
          stage: brainLedger.facts.viewingFlow.stage, currentReply: brainLedger.facts.viewingFlow.currentReply, currentWish: brainLedger.facts.viewingFlow.currentWish,
          turnAt: [...typedMessages].reverse().filter((m) => m.sender === "customer").slice(-1)[0]?.created_at ?? new Date().toISOString(),
          staffBefore: messagesOldestFirst.filter((m) => m.sender !== "customer").map((m) => ({ text: m.text ?? "", createdAt: m.created_at })),
          // 6巡目（10/07 竹内さん「１退去予定ではない場合は内覧誘導する」）: 確認を挟むのは退去予定のお部屋だけ（viewingRoomVacating）
          vacating: viewingVacating?.vacating,
        }),
        viewingCheckVacating: viewingVacating?.vacating,
        viewingOtherApplication: (await import("@/app/lib/viewing-other-application")).viewingOtherApplicationFor({ finalAix, dateAnswer: viewingDateAnswer, flow: brainLedger.facts.viewingFlow, vacating: viewingVacating, turnText: unrepliedTurn.text, messagesOldestFirst }, markSink), // 2026-12-23 作業員W1（#1432・竹内さんの決め b474e476・VIEWING_CHECK_OTHER_APPLICATION 既定 off＝null で今と同じ）: 他の方の申込が入っている部屋の内覧の依頼は案内の前に確認（?. や && を足すと関数が tsc の流れの解析の上限 TS2563 を超える＝値はそのまま渡す）
        asksCost: /初期費用|見積|いくら|費用/.test(unrepliedTurn.text ?? ""),
        // 2026-10-15 軸の直し: 確認の約束の文はブレインの「何について」（先に答える依頼の about）で決める（two-stage TWO_STAGE_AXIS=off で前の形）
        askAbout: (() => {
          const tc = normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract);
          const asks = (tc?.asks ?? []) as Array<{ about?: string; route?: string }>;
          const lead = typeof tc?.lead_with === "number" ? asks[tc.lead_with] : asks.find((a) => a.route === "promise" || a.route === "aix") ?? asks[0];
          return lead?.about ?? null;
        })(),
        estimateTarget: focusedEstimateOverride,
        estimateMaterialAgeDays: focusedEstimateAgeDays,
        customerText: unrepliedTurn.text ?? "", moveInAbout: sceneEvidence?.checkPattern === "about_move_in", moveInDocs: [confirmTopic, contractTerms], // 2026-12-11 竹内さん（58ae93f3・AIX_MOVEIN_ABOUT_PICKER 既定 off）／2026-12-31 作業員W1（#2168・7b576a28・AIX_MOVEIN_DOC_ROUTE 既定 off）: 資料の入居の分かれ道（値だけ）
        // 3巡目（10/07）: 約束の直後のお礼・了承だけ（ZWJ の絵文字 🙇🏻‍♀️ もお礼と読む isAckOnlyTurn）
        ackRightAfterPromise: (customerAckAfter || (!unrepliedTurn.hasImage && isAckOnlyForTwoStage(unrepliedTurn.text ?? ""))) && brainLedger.facts.lastStaffEntry?.status === "promised",
        // 10巡目（10/08）: お礼・了承だけでない番の物件の AIX は約束の返信（two-stage pickup_unless_ack・TWO_STAGE_PICKUP_UNLESS_ACK=off）
        // 2026-11-05: スタンプだけの番もお礼・了承と読む（TWO_STAGE_STAMP_ACK=on の時だけ・ack-topic-scope.isAckOnlyForTwoStage）
        ackOnly: customerAckAfter || (!unrepliedTurn.hasImage && isAckOnlyForTwoStage(unrepliedTurn.text ?? "")), aixSetKeep: aixSetNow.keeps(finalAix), // 2027-01-02 統括役（#2307）: 約束の返信は済み・お礼だけ＝どの2段も言い直しになる（ブレインの AIX のまま）
        // 10巡目（10/08 竹内さん「1日に何度も送ってきている場合は、2通目から直接」）: 今日すでにした約束の種類（two-stage sameDayDirect・TWO_STAGE_SAME_DAY_DIRECT=off）
        promisedTodayKinds: promiseKindsToday(messagesOldestFirst.filter((m) => m.sender !== "customer" && !m.is_aix_generated).map((m) => ({ text: m.text ?? "", createdAt: m.created_at })), Date.now()),
        // 10/07 竹内さん: 持ち込み（今回の連投の URL・物件の画像）の約束は募集状況＋最大限割引の御見積書の両方（two-stage brought_both）
        brought: (() => {
          const turnMsgs: string[] = [];
          for (const m of typedMessages) { if (m.sender !== "customer") break; turnMsgs.unshift(m.text ?? ""); }
          const props = turnMsgs.filter((t) => /https?:\/\//.test(t) || (/^\s*\[画像\]/.test(t) && isPropertyCandidateImage(t)));
          const n = broughtPropertyCount(props);
          // 2026-10-20 試験の道の外れ①（q183・q184・BRAIN_ROUTE_FIX_1020 brought_text）: 何を聞いたかはお客様が打った文だけで読む（画像の読み取りの「空室／即入」・SUUMO のボタン「最新の空室状況を知りたい」を除く）
          // 2026-11-05 弱い所 302（8931）: 照合で全部こちらが送った物件と分かった送り返しは持ち込みではない（OWN_PROPERTY_RETURNED_ESTIMATE=on の時だけ）
          if (ownPropertyReturnedAll && ownPropertyReturnedEstimateOn()) return null;
          return n > 0 ? { ask: broughtPropertyAsk(routeFix1020("brought_text") ? broughtTypedText(turnMsgs) : (unrepliedTurn.text ?? "")), count: n, titleOnly: broughtTitleOnly(props) } : null; // 10/13 titleOnly: SNS・TikTok の題だけ（two-stage）
        })(),
      };
      let twoStageRes = resolveTwoStageOrDirect(twoStageArgs);
      twoStage = firstContactSnsDetailTwoStage(firstContactTwoStageAreaAsk(twoStageRes.verdict, { isIncremental, messagesNewestFirst: typedMessages, known: pc, farMoveIn: !!farMoveInEarly, isConditionForm: isConditionFormMessage }, markSink), { isIncremental, messagesNewestFirst: typedMessages, isConditionForm: isConditionFormMessage }, markSink); /* 2026-12-15 作業員W1（FIRST_CONTACT_SNS_DETAIL_CHECK・既定 off・b13a287b）: SNS の物件の詳細の依頼の初回はピックアップの2段を外す */ // 2026-12-03 作業員A（q481・Claude で2段:pickup・FIRST_CONTACT_AREA_ASK）
      // 2026-11-11 作業員7（TWO_STAGE_CHECK_QUESTION_BRAIN_FIRST・既定 off・P0 9eb6aa9c）: 聞かれた事の確認の約束（check_question）は、ブレイン自身の aix が空で
      //   依頼に確認の約束が無い番には当てない＝ブレインの道（ピックアップの約束→2段:pickup／依頼が全部 reply・none→返信）を取る（app/lib/check-question-brain-first.ts）
      if (checkQuestionBrainFirstOn() && twoStage && /check_question/.test(twoStage.source) && !twoStageRes.direct && !isPostApplyStatus(convStatus)) {
        const tcCq = (parsed as { turn_contract?: unknown }).turn_contract;
        const cqRoute = (checkQuestionBrainRoute({ rawAix: (parsed as { aix?: unknown }).aix, contract: normalizeBrainTurnContract(tcCq), promisesPickup: brainContractPromisesPickup(tcCq) })); // 2026-12-09 作業員F: 物件を指さない入居時期の問いは返信（#876）
        if (cqRoute) {
          addDemoted(demotedOverrides, { family: "two_stage_promise", src: "rule:two_stage_promise(check_question)/brain_first", would: "check", brain: cqRoute === "pickup" ? "two_stage:pickup" : "reply" });
          console.log(JSON.stringify({ tag: "brain:check-question-brain-first", conversationId, route: cqRoute, from: finalAix }));
          if (cqRoute === "pickup") {
            twoStageRes = resolveTwoStageOrDirect({ ...twoStageArgs, finalAix: "property_send", decisionSource: "brain:contract_promise_pickup" });
            twoStage = twoStageRes.verdict;
            finalAix = "property_send";
            decisionSource = "brain:contract_promise_pickup";
          } else {
            twoStage = null; finalAix = null; sceneSignalCheckPattern = null; decisionSource = "brain:check_question_brain_first";
          }
        }
      }
      // 2026-11-15 作業員H（TWO_STAGE_CHECK_QUESTION_KEEP_AIX・11/18 から既定 on・check-question-brain-first.ts）: ブレイン自身が依頼で route="aix" と決めた番は、
      //   聞かれた事の確認の約束（check_question）に書き換えない（ブレインの AIX のまま・q411）。依頼に確認の約束がある番は今まで通り
      ({ finalAix, twoStage, decisionSource } = (await import("@/app/lib/check-question-brain-first")).checkQuestionKeepStep({ twoStage, direct: !!twoStageRes.direct, postApply: isPostApplyStatus(convStatus), finalAix, decisionSource, rawAix: (parsed as { aix?: unknown }).aix, contract: normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract), demoted: demotedOverrides, conversationId })); // 2026-12-09 作業員F（竹内さん 7c426287・BRAIN_DEMOTE_CHECK_PROMISE 既定 off）: keep_aix とブレインの依頼に確認の約束が無い番の降格は外の1文（TS2563）
      // 弱い所 349: 書き換えをやめた番は材料（demoted_overrides）とログに残す（4-4 と同じ形）
      if (screeningBrainReply && screeningNoRewriteEnabled() && !twoStage && !twoStageRes.direct) {
        addDemoted(demotedOverrides, { family: "two_stage_promise", src: "rule:two_stage_promise(check_question)/screening", would: "check", brain: "reply" });
        console.log(JSON.stringify({ tag: "brain:screening-no-rewrite", conversationId, scene: sceneEvidence?.scene ?? null }));
      }
      if (sentReactionBrainReply && sentReactionNoRewriteEnabled() && !twoStage && !twoStageRes.direct) {
        addDemoted(demotedOverrides, { family: "two_stage_promise", src: "rule:two_stage_promise(check_question)/sent_reaction", would: "check", brain: "reply" });
        console.log(JSON.stringify({ tag: "brain:sent-reaction-no-rewrite", conversationId }));
      }
      // 2026-10-21 竹内さん A1「すぐAIXでかえす」（two-stage answerableDirectAix・TWO_STAGE_ANSWERABLE_DIRECT=off で2段の約束に戻す）:
      //   管理会社に確かめれば分かる問い（空き状況・見積・設備）は約束を挟まず AIX【物件確認した／見積書送る】を直接
      let answerableDirectFrom: string | null = null;
      if (twoStageRes.direct) {
        // 2026-11-28 作業員A（統括役 11/28・dictReachGate で a-demote-ad が印0）: 決め打ちが動いた番の印（on/off どちらでも・記録だけ）。demote_answerable_direct はブレインと食い違った番だけ＝届いたかはこちらで見る
        materialMarks.answerable_direct_fired = 1;
        answerableDirectFrom = twoStageRes.coreSource;
        // 2026-11-27 作業員A（竹内さんの決め 11/27「ブレインに任せる」・BRAIN_DEMOTE_ANSWERABLE_DIRECT=on の時だけ・既定 off）: 決め打ちをやめ、ブレインの答えのまま（記録＋印 demote_answerable_direct）
        const adSrc = `rule:answerable_direct(${(twoStageRes.coreSource ?? "").replace(/^rule:two_stage_promise(|)$/g, "")})`;
        const adApply = finalAix === twoStageRes.direct || applyOverride(demotedOverrides, "answerable_direct", adSrc, twoStageRes.direct, finalAix);
        if (!adApply) { materialMarks.demote_answerable_direct = 1; answerableDirectFrom = null; console.log(JSON.stringify({ tag: "brain:answerable-direct-demoted", conversationId, brain: finalAix, would: twoStageRes.direct, core: twoStageRes.coreSource })); }
        if (adApply && finalAix !== twoStageRes.direct) {
          console.log(JSON.stringify({ tag: "brain:answerable-direct", conversationId, from: finalAix, to: twoStageRes.direct, core: twoStageRes.coreSource }));
          decisionSource = finalAix
            ? `${decisionSource ?? "llm"}+answerable_direct`
            : `rule:answerable_direct(${(twoStageRes.coreSource ?? "").replace(/^rule:two_stage_promise\(|\)$/g, "")})`;
          finalAix = twoStageRes.direct;
          sceneSignalCheckPattern = null;
        }
        // 2026-11-23 作業員K2（台帳 #469・COMBINED_PROMISE_CHECK_FIRST・既定 off・combined-promise-check-first.ts）: 確認＋見積の約束の後、お客様が2件以上の物件を
        //   送ってきていた番は 見積書送る でなく 物件確認した（見積を同封して募集中のお部屋を報告）を先に（120日の竹内さん 7/9・17208）
        if (finalAix === "estimate_sheet") {
          const cpc = await import("@/app/lib/combined-promise-check-first");
          if (cpc.combinedPromiseCheckFirstOn()) {
            const to = cpc.combinedPromiseCheckFirst(finalAix, messagesOldestFirst, Date.now());
            if (to) {
              console.log(JSON.stringify({ tag: "brain:combined-promise-check-first", conversationId, from: finalAix, to }));
              finalAix = to;
              decisionSource = `${decisionSource ?? "rule:answerable_direct"}+combined_check_first`;
            }
          }
        }
      }
      if (checkAfterResult) twoStage = null; // ⑤b: 結果は AIX で直接（約束の返信にしない）
      // 8巡目: 退去予定日が分かる内覧の希望は AIX にせず返信で「〇月〇日以降にご内覧可能です」（候補日はまだ出さない・内覧開始日の後に AIX【内覧調整】）
      // 8巡目: 聞かれた契約条件が全部資料にある番は、質問の2段（check_question＝答えが無ければ確認の約束）にせず資料で答える方向にする
      //   （YUMA「この物件は駐車場あります？」で check_question の方向から DeepSeek が「空き状況確認させて頂きます」と書いた回があった）
      if (((twoStage && /check_question/.test(twoStage.source)) || /check_question/.test(answerableDirectFrom ?? "")) && contractTerms?.allInMaterial && process.env.CONTRACT_TERMS_REPLY !== "off") {
        console.log(JSON.stringify({ tag: "brain:contract-terms-over-two-stage", conversationId, from: twoStage?.source ?? answerableDirectFrom }));
        twoStage = null;
        finalAix = docFactAixOn() ? "property_check_result" : null; // 2026-12-16 W2（ebf25577・DOC_FACT_AIX 既定 off）: 2段の約束を外す時も返信にせず AIX【物件について】へ
        sceneSignalCheckPattern = null;
        decisionSource = docFactAixOn() ? "rule:contract_terms_in_material+doc_fact_aix" : "rule:contract_terms_in_material";
        confirmTopicReply = !docFactAixOn();
      }
      // 2026-10-09 竹内さん「退去予定の部屋の内覧の番は AIX で送る」: 退去予定日が資料で分かっても返信にしない（AIX【内覧調整→退去予定物件】）。戻す（返信にする）は VIEWING_VACATING_REPLY=on
      if (!twoStage && viewingDateAnswer && finalAix === "viewing_invite" && (process.env.VIEWING_VACATING_REPLY ?? "").toLowerCase() === "on") {
        finalAix = null;
        sceneSignalCheckPattern = null;
        decisionSource = "rule:viewing_vacating_date_known";
      } else viewingDateAnswer = null;
      // 2026-10-13（ブレインの使い残し 4-3）: 物件の AIX の2段（pickup・pickup_unless_ack）は、ブレインが同じ出力の turn_contract で
      //   「約束でなく AIX で直接」と言い、送れる物件がある時は上書きしない（食い違いはログ）。それ以外は今まで通り約束の返信。戻す BRAIN_DEMOTE_TWO_STAGE=off
      // 2026-10-14: まだこの件のピックアップを約束していない番は直接にしない（竹内さんはまず約束・TWO_STAGE_DIRECT_NEEDS_PROMISE=off で旧）
      // 2026-12-01 作業員A（ACK_PICKUP_SEARCH_NOW・既定 off）: 候補あり（pickupReadyForChoice）に並べて、探す約束の後のお礼だけ・条件そろいの番も下げてよい（同じ下げの口の中＝BRAIN_DEMOTE_TWO_STAGE=off なら効かない）
      if (twoStage && twoStage.kind === "pickup" && (pickupReadyForChoice === true || ackPickupSearchNowRec)
        // 10/14 確かめる人: 材料の1行（「お礼や了承だけの番は直接でよい」）とそろえる。お礼・了承だけの番は two-stage が先に AIX のまま返すが、ここでも明示する
        && (!directPropertyNeedsPromise() || pickupPromisedOpenNow !== false || customerAckAfter || (!unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? "")))
        && brainContractSaysDirectPropertyAix((parsed as { turn_contract?: unknown }).turn_contract, finalAix)
        // 2026-11-05 竹内さんの決定（KB 56b662a4・TWO_CHOICE_NARROW）: 条件の言い直し・探し直し（お礼・了承でない番）は約束の返信で決め切る＝直接の AIX に上書きしない
        && !(twoChoiceNarrowOn() && !(customerAckAfter || (!unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? ""))))
        && !applyOverride(demotedOverrides, "two_stage_promise", twoStage.source, null, finalAix)) {
        twoStage = null;
      }
      // 2026-10-13 棚卸しの表 2: ブレインの本質が「この番は約束しない」（約束・AIX の項目が無い＝閉じる・答える・触れないだけ）なら2段は上書きしない。
      //   閉じる番は AIX のまま（下書きを作らず後で果たす）・答える番は AIX を外して返信（ブレインの方向）。戻す TWO_STAGE_BRAIN_NO_PROMISE=off
      //   答える番（close でない）で LLM 自身が同じ AIX を選んでいる時はブレインの出力が自分と食い違う（aix と本質）＝下げない（今まで通り約束・記録だけ）
      const llmOwnAix = normalizeAixActionKey(parsed.aix) ?? null;
      if (twoStage && twoStageSourceDemotable(twoStage.source)) {
        const nop0 = brainContractRejectsPromise((parsed as { turn_contract?: unknown }).turn_contract);
        const selfConflict = nop0.reject && !nop0.close && !!llmOwnAix && llmOwnAix === finalAix;
        if (selfConflict) console.log(JSON.stringify({ tag: "brain:two-stage-brain-self-conflict", conversationId, src: twoStage.source, aix: finalAix }));
        const nop = selfConflict ? { reject: false, close: false } : nop0;
        // 10/13 レビュー（軽微1）: 記録のブレインの答えは LLM 自身の AIX。閉じる番は AIX のボタンを残す（LLM が AIX を選び直さないのは
        //   「返事が要らない」判断で「約束を果たす AIX が要らない」ではない＝約束の直後のお礼の 80% はスタッフが黙って後で AIX で果たす・ca55d42b）
        if (nop.reject && !applyOverride(demotedOverrides, "two_stage_promise", `${twoStage.source}(brain_no_promise)`, "promise", nop.close ? llmOwnAix : "reply")) {
          console.log(JSON.stringify({ tag: "brain:two-stage-brain-no-promise", conversationId, src: twoStage.source, close: nop.close, aix: finalAix, llmAix: llmOwnAix }));
          twoStage = null;
          if (!nop.close) { finalAix = null; sceneSignalCheckPattern = null; decisionSource = "brain:contract_no_promise"; }
        }
      }
      // 2026-10-22 D案（8c00271d② q057 の型）: 核の turn_contract に依頼があり約束を1つも言っていなければ、2段の約束は当てない（核の道のまま・食い違いは記録）。
      //   核が AIX も約束も言わず閉じる番でもない＝答える返信 → AIX を外して返信
      if (twoStage && dplan) {
        const cw = coreOverTwoStage((parsed as { turn_contract?: unknown }).turn_contract);
        if (cw.demote) {
          addDemoted(demotedOverrides, { family: "two_stage_promise", src: `${twoStage.source}(dplan_core)`, would: "promise", brain: cw.replyOnly ? "reply" : finalAix });
          console.log(JSON.stringify({ tag: "brain:dplan-two-stage", conversationId, src: twoStage.source, aix: finalAix, replyOnly: cw.replyOnly }));
          twoStage = null;
          if (cw.replyOnly) { finalAix = null; sceneSignalCheckPattern = null; decisionSource = "brain:dplan_core"; }
        }
      }
      if (twoStage && (twoStage = (await import("@/app/lib/two-stage-keep-brain-aix")).twoStageUnlessBrainAix({ twoStage, llmOwnAix, finalAix, decisionSource, postApply: isPostApplyStatus(convStatus), demoted: demotedOverrides, marks: materialMarks, conversationId, messagesNewestFirst: typedMessages }))) { // 2026-12-11 作業員F（TWO_STAGE_KEEP_BRAIN_AIX／会話の最後が約束なら TWO_STAGE_KEEP_AIX_AFTER_PROMISE・どちらも既定 off）: ブレインが同じ出力で選んだ AIX は約束に書き換えない種類（名簿）だけ材料に下げる
        console.log(JSON.stringify({ tag: "brain:two-stage", conversationId, from: finalAix, src: decisionSource, kind: twoStage.kind }));
        finalAix = null;
        sceneSignalCheckPattern = null;
        decisionSource = twoStage.source;
      }
    }
    // 2026-10-08 入居の時期が先: 上の約束の信号（promise:pickup 等）で物件の AIX が入り直しても、この番は理想の流れ＋連絡の日の約束の返信（2段の約束の方向にもしない）
    if (farMoveIn && (finalAix === null || /^(?:property_send|property_recommendation|property_search|viewing_invite|condition_hearing)$/.test(finalAix) || twoStage)) {
      twoStage = null;
      finalAix = null;
      sceneSignalCheckPattern = null;
      decisionSource = "rule:far_move_in_contact";
    } else if (farMoveIn) farMoveIn = null; // 確認・見積書など別の番に入れ替わった時は連絡の日の約束の番にしない
    // 2026-10-08 お金の時期の B: 後の信号・2段で申込へが入り直しても外す
    if (paymentPlan?.decision === "B" && finalAix === "application_push" && !isPostApplyStatus(convStatus)) {
      twoStage = null; finalAix = null; sceneSignalCheckPattern = null; decisionSource = "rule:payment_timing_wait"; paymentTimingWait = true;
    }
    if (finalAix) {
      const rate = feedbackGateRate(brainAixFeedback, finalAix);
      if (rate) {
        acceptRateOcc = rate.n;
        acceptRateConf = rate.rate;
      }
    }
    // B2(Fable5): reply_mode のフェイルクローズ強制（コード側で決定的に上書き — プロンプト任せにしない）
    // 旧実装は線引きルール0件時に Haiku が auto_reply へ倒れる「安全側でない」デフォルトだった
    let replyMode: "aix" | "auto_reply" | undefined =
      (parsed.reply_mode === "aix" || parsed.reply_mode === "auto_reply") ? parsed.reply_mode : undefined;
    // 2026-10-02 2段の場面: 約束の返信にした時は返信の番（下書きを作る・関所が通せば自動送信の候補）
    if (twoStage) replyMode = "auto_reply";
    // 2026-10-14 竹内さんの決定: 約束の直後のお礼・了承だけ＝返信（間の規則が AIX を立て直しても返信に戻す）
    if (ackAfterPromise) { finalAix = null; twoStage = null; replyMode = "auto_reply"; sceneSignalCheckPattern = null; }
    // 2026-10-02 ⑫ 竹内さん「相場の知識は物件検索ブレインからもらう形になっているかな？返信の部分が」:
    //   お客様が家賃の相場・予算で出るかを聞いた番（rent-question.ts）だけ、物件検索のブレインの1つの元（⑯ area-rent-server.customerAreaAndRent・
    //   area-rent-explain・rent-condition-market＝読むだけ）から相場の材料を受け、返信（generate-reply）と自動送信の関所（数字の根拠）に渡す。
    //   区は物件検索のブレインの area_plan と同じ。返信で使う数字はこの材料の物だけ（作らない）
    let rentMarketForReply: { area: string | null; facts: string[]; sentences: string[]; budgetSentence?: string | null; ageTendency?: "old" | "new" | null } | null = null;
    if (customerAsksRentLevel(unrepliedTurn.text ?? "")) {
      try {
        // 呼び出し元が propertyCustomerId を渡さない時（再生の道具・一部の経路）は会話の紐付けから読む（相場の質問の番だけ＝1回の読み込み）
        let pcRent = pc;
        if (!pcRent) {
          const { data: convRow, error: convErr } = await supabase.from("conversations").select("property_customer_id").eq("id", conversationId).maybeSingle();
          if (convErr || !convRow?.property_customer_id) console.warn("[brain-core] 相場: 会話の紐付けを読めない", convErr?.message ?? "", conversationId, JSON.stringify(convRow));
          const pcid = (convRow?.property_customer_id as string | null | undefined) ?? null;
          if (pcid) pcRent = ((await supabase.from("property_customers").select("desired_area, preferences, other_requests, floor_plan, rent_max, pet, building_age").eq("id", pcid).maybeSingle()).data ?? null) as PC;
        }
        if (!pcRent) throw new Error("お客様の条件の行が無い");
        const { areaPlan, rentMarket } = await customerAreaAndRent({
          desired_area: pcRent.desired_area ?? null, preferences: pcRent.preferences ?? null, other_requests: pcRent.other_requests ?? null,
          // 2026-10-07 返信の質の1巡目: 問いが別の間取りを名指ししている時（「2LDKだともう少し上がりますか？」）はその間取りの相場（登録の先頭の間取りでは問いに答えられない）
          floor_plan: askedFloorPlan(unrepliedTurn.text ?? "") ?? pcRent.floor_plan ?? null, rent_max: pcRent.rent_max ?? null, pet: pcRent.pet ?? null, building_age: pcRent.building_age ?? null,
        });
        if (rentMarket && (rentMarket.facts.length || rentMarket.sentences.length)) {
          // 予算の中の目安の文（⑯ budgetTypical・築年は10年刻み・広さは5㎡刻み・古め／浅めの要約）は必ず伝える文として別に持つ（竹内さん 10/02）
          const bt = (rentMarket as { budgetTypical?: { sentence?: string; ageTendency?: "old" | "new" | null } | null }).budgetTypical ?? null;
          rentMarketForReply = { area: areaPlan ? areaPlan.anchors.map((a) => a.station).join("・") : null, facts: rentMarket.facts.slice(0, 8), sentences: rentMarket.sentences.slice(0, 4), budgetSentence: bt?.sentence ?? null, ageTendency: bt?.ageTendency ?? null };
          console.log(JSON.stringify({ tag: "brain:rent-market", conversationId, facts: rentMarketForReply.facts.length, sentences: rentMarketForReply.sentences.length }));
        }
      } catch (e) {
        console.warn("[brain-core] 相場の材料の読み込みに失敗（返信は相場の数字なしで作る）:", e instanceof Error ? e.message : String(e));
      }
    }
    if (finalAix) replyMode = "aix";                       // AIX提案がある時点でスタッフ操作前提
    if (!boundaryText) replyMode = "aix";                  // 線引きルール取得失敗/0件時はフェイルクローズ
    if (opts?.autoSendEnabled === false) replyMode = "aix"; // auto_send無効の会話に auto_reply を提案しない
    // 診断修正: isFlagged によるフェイルクローズは削除。line-webhook が受信毎に is_flagged=true を
    // 立てるため実質全未返信会話で発動し、条件として形骸化していた（他3条件のフェイルクローズは維持）

    // 初回例外: スタッフのテキスト送信がまだ1件も無い会話（真の初回）は
    // reply_mode と AIX提案を出さない。generate-reply の初回挨拶ドラフト生成が最優先。
    // generate-reply/route.ts の deriveSuggestedAix first_reply 例外と同じ設計意図。
    // auto_send_enabled=NULL → ?? false でフェイルクローズしてしまうバグの根本対処でもある。
    //
    // 抜け穴対策(P2): 旧判定は !is_aix_generated 限定だったため、スタッフがAIXボタン「だけ」で
    // 対応してきた会話（見積送付・申込プッシュまでAIXで進んだ深いファネル）が永久に「真の初回」と
    // 誤判定され、reply_mode が書かれず自動ドラフトゲートを素通りしていた。
    // AIX送信も「スタッフが対応開始した証拠」として扱う。
    // [画像]/[動画] を除外するのは generate-reply 側の初回判定（isFirstReplyGateExempt）との定義統一。
    const hasStaffEngagement = typedMessages.some(
      m => m.sender === "staff" && m.text && m.text !== "[画像]" && m.text !== "[動画]"
    );
    // 2026-09-12 竹内方針: 初回でもお客様が条件（条件フォーム・物件探しの依頼）を送ってきたら、物件ピックアップが必要な判断は残す
    //   （action は出さず初回の挨拶下書きを優先するが、AIX要対応と AIX モードの自動検索は起こす）
    // 2026-09-23 課題③: 最初の一手の許可リストを純関数（first-contact-pickup.ts）に出し、物件の画像／URL の指名（S1 property_nomination）
    //   → property_check_result（募集状況の確認）を足した。実送信: 返信した会話の最初の返信は募集状況確認の宣言 3/4・押した AIX は
    //   estimate_sheet／property_check_result のみ。ガードの行には scene_evidence が入っているのに捨てていた（監査: scripts/audit-first-move.ts F）。
    //   condition_hearing は実送信 4.6%／最初の AIX 8.6% で線が引けないので足さない（挨拶下書きが受け持つ）。
    //   ※ fresh 層（mode=incremental）がこのガードを通らない不整合は今回触らない（今それが画像の初回を救っている。別途1本で決める）
    let firstContactPickup: FirstContactPickup = null;
    if (!hasStaffEngagement && !isIncremental) {
      // typedMessages は新しい順。初回の顧客発言のどれかが条件フォームなら条件受領
      const custSentConditionForm = typedMessages.some((m) => m.sender === "customer" && isConditionFormMessage(m.text ?? ""));
      // 画像の種類（Vision の分類）: 本人確認書類・見積書の画像なら募集状況の確認にしない（typedMessages は新しい順）
      const firstContactImageType = typedMessages.find((m) => m.sender === "customer" && m.image_type)?.image_type ?? null;
      // 10/09 試験 q118（初回にエリア・家賃・設備までそろった条件）: LLM が条件ヒアリングを選んでも、条件がそろっていればピックアップの番（竹内さんは復唱してピックアップの約束）。戻す FIRST_CONTACT_READY_PICKUP=off
      if (finalAix === "condition_hearing" && (process.env.FIRST_CONTACT_READY_PICKUP ?? "").toLowerCase() !== "off"
        && pickupConditionsReady(pc, typedMessages.filter((m) => m.sender === "customer").map((m) => m.text ?? "")).ready) {
        console.log(JSON.stringify({ tag: "brain:first-contact-ready-pickup", conversationId }));
        finalAix = "property_send";
        // 2026-11-10 作業員1（q118）: 2段はこの前でヒアリングの番として決まり済み＝ここでピックアップの約束の2段を作る（FIRST_CONTACT_READY_TWO_STAGE=on の時だけ）
        if (!twoStage) { twoStage = firstContactReadyPickupTwoStage(unrepliedTurn.text ?? ""); if (twoStage) { materialMarks.first_contact_two_stage = 1; /* 2026-11-27 作業員A: 届きの印（FIRST_CONTACT_READY_TWO_STAGE=on で2段を作った番だけ） */ console.log(JSON.stringify({ tag: "brain:first-contact-ready-two-stage", conversationId })); } }
      }
      firstContactPickup = firstContactSnsDetailCheck(firstContactPickupAreaAsk(resolveFirstContactPickup({ finalAix, custSentConditionForm, sceneEvidence: compactSceneEvidence(sceneEvidence), imageType: firstContactImageType, customerPropertyUrl: typedMessages.some((m) => m.sender === "customer" && hasPropertySiteUrl(m.text)) /* 2026-12-16 作業員W4（FIRST_CONTACT_PAIR・5f455f99 の型: 物件サイトの URL なのに場面の証拠が null） */ }), { formSent: custSentConditionForm, messagesNewestFirst: typedMessages, known: pc, parsed, farMoveIn: !!farMoveInEarly }, markSink), { formSent: custSentConditionForm, messagesNewestFirst: typedMessages, parsed }, markSink); /* 2026-12-15 作業員W1（FIRST_CONTACT_SNS_DETAIL_CHECK・既定 off・b13a287b）: SNS の物件の詳細の依頼は【物件確認した】 */ // 2026-12-02 夜 作業員A（q481・FIRST_CONTACT_AREA_ASK 既定 off）: エリアの指定なしは初回の物件の道を出さず聞き直す
      // 2026-10-09 竹内さん「友だち追加だけで条件がまだ無い初回は AIX【条件ヒアリング】が正解・guard:first_contact で消さない（条件が既にある初回とは分ける）」
      //   戻す FIRST_CONTACT_KEEP_HEARING=off
      // 2026-10-09 同じ竹内さんの答え（試験 q021「ブラックなど審査は通らないですか」・友だち追加の直後の最初の発言）: 条件がまだ無い初回に LLM が返信（AIX なし）を
      //   選んだ番も AIX【条件ヒアリング】（審査の不安への答えはヒアリングの AIX の文に添える）。物件の画像・URL の初回（募集状況の確認）は触らない。戻す FIRST_CONTACT_HEARING_FROM_REPLY=off
      // 会社の事実の質問（「不動産屋の会社名教えてください」試験 q066＝竹内さんは会社名を答えた返信）は返信のまま
      // 2026-11-12 作業員4（弱い所 brain:question-first-then-condition-hearing）: お客様が自分で物件を送る申し出（「随時お送りさせて頂いてもよろしいでしょうか」）の
      //   初回は AIX【条件ヒアリング】を残さず返信（竹内さん q432・フォームはお客様の次の番）。既定 off FIRST_CONTACT_SELF_SEND_REPLY=on
      const selfSendReply = firstContactSelfSendReplyOn() && customerOffersToSendProperties(typedMessages.filter((m) => m.sender === "customer").map((m) => m.text ?? ""));
      if (selfSendReply) { materialMarks.first_contact_self_send = 1; console.log(JSON.stringify({ tag: "brain:first-contact-self-send-reply", conversationId, finalAix })); } // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）
      if (finalAix === null && !selfSendReply && !twoStage && !custSentConditionForm && (process.env.FIRST_CONTACT_HEARING_FROM_REPLY ?? "").toLowerCase() !== "off"
        && matchCompanyFacts(typedMessages.filter((m) => m.sender === "customer").map((m) => m.text ?? "").join(" ")).length === 0
        && !typedMessages.some((m) => m.sender === "customer" && (!!m.image_type || /https?:\/\/|^\[画像\]|^\[動画\]/.test(m.text ?? "")))
        && !pickupConditionsReady(pc, typedMessages.filter((m) => m.sender === "customer").map((m) => m.text ?? "")).ready) {
        console.log(JSON.stringify({ tag: "brain:first-contact-hearing-from-reply", conversationId }));
        finalAix = "condition_hearing"; replyMode = "aix";
      }
      const keepHearing = finalAix === "condition_hearing" && !custSentConditionForm && !selfSendReply && (process.env.FIRST_CONTACT_KEEP_HEARING ?? "").toLowerCase() !== "off"
        && !pickupConditionsReady(pc, typedMessages.filter((m) => m.sender === "customer").map((m) => m.text ?? "")).ready;
      (await import("@/app/lib/first-contact-ds0")).noteFirstContactDs0(markSink, decisionSource); // 2026-12-24 作業員W2（統括役・#1496）: 下で守りが上書きする前の出所を印 ds0:<出所> に残す（記録だけ・digest の ds0）
      if (keepHearing) {
        console.log(JSON.stringify({ tag: "brain:first-contact-keep-hearing", conversationId }));
        decisionSource = "guard:first_contact+keep_hearing";
      } else {
      finalAix = null;
      replyMode = undefined;
      decisionSource = "guard:first_contact";
      }
      // 入居の時期が先（2028年3月等）の初回は物件ピックアップの番にしない（AIX要対応・自動の検索を起こさない）
      if (farMoveIn && firstContactPickup && /^property_(?:send|recommendation|search)$/.test(firstContactPickup)) firstContactPickup = null;
      // 2026-10-13 竹内さん（いしのまさや・初回に物件の画像＋希望）: 初回の物件の確認も約束の順（2件の確認と御見積書→2通目に希望を受ける一言・探すは後）にする（two-stage firstContactCheckTwoStage・TWO_STAGE_PROMISE_SEQUENCE=off で旧）
      if ((firstContactPickup === "property_check_result" || firstContactPickup === "property_send") && !twoStage) {
        const tm: string[] = []; for (const m of typedMessages) { if (m.sender !== "customer") break; tm.unshift(m.text ?? ""); }
        twoStage = firstContactCheckTwoStage(tm.filter((t) => /https?:\/\//.test(t) || (/^\s*\[画像\]/.test(t) && isPropertyCandidateImage(t))), unrepliedTurn.text ?? "");
      }
    }

    // template_hint バリデーションゲート: AIXタブのラベルカテゴリ名（許可リストの含む判定）のみ通す。
    // 実測でHaikuが「プッシュ強め・親身」等の抽象トーン説明を返しており（30件中29件）、
    // テンプレピッカーの選択に使えないため、許可リスト非一致は null に落とす（フェイルクローズ）。
    const rawTemplateHint = (parsed.template_hint ?? "").trim();
    let templateHint =
      rawTemplateHint && TEMPLATE_HINT_ALLOWED_LABELS.some((label) => rawTemplateHint.includes(label))
        ? rawTemplateHint
        : undefined;

    // HINT-1 自己修正ゲート: hint ラベル別の実選択一致率（calc-template-scene-stats が週次で
    // TEMPLATE_HINT_ACCEPT_RATE:<ラベル> として trigger_action_rules に書き込む）を読み、
    // 10件以上の実績で一致率30%未満のラベルは提示を抑制する（SOURCE_ACCEPT_RATE ゲートと同型のフェイルオープン設計）。
    if (templateHint) {
      const hintLabel = TEMPLATE_HINT_ALLOWED_LABELS.find((l) => templateHint!.includes(l));
      if (hintLabel) {
        const { data: hintRate } = await supabase
          .from("trigger_action_rules")
          .select("confidence, total_occurrence")
          .eq("action_type", "template_hint")
          .eq("keyword", `TEMPLATE_HINT_ACCEPT_RATE:${hintLabel}`)
          .maybeSingle();
        const occ = (hintRate?.total_occurrence as number | null) ?? 0;
        const conf = (hintRate?.confidence as number | null) ?? 1;
        if (occ >= 10 && conf < 0.3) templateHint = undefined; // 実選択一致率30%未満のラベルは提示を抑制
      }
    }

    // 低採択率アクション降格ゲート: 採択率35%未満（10件以上の実績）のアクションは
    // required → recommended へ自動降格する（例: application_push 30% / mgmt_check_submode 0%）。
    // brain_aix_feedback の一致率（上で保持済み）を再利用し追加クエリなし（2026-09-12 段2: null 化を外したので 35%未満すべてが降格の対象）。
    // 例外: meeting_place は内覧フェーズが scheduling / confirmed_future 相当の間は降格しない
    // （日程調整中〜確定済み未来の待ち合わせ案内は文脈上必須のため）。
    let enforcementLevel: "required" | "recommended" = isUrgent ? "required" : "recommended";
    if (finalAix && enforcementLevel === "required" && acceptRateOcc >= 10 && acceptRateConf < 0.35) {
      let protectedMeetingPlace = false;
      if (finalAix === "meeting_place") {
        // analyzeAndSaveBrainMeta の viewingPhaseDetail 分岐と同型の決定論でフェーズを導出
        const todayJstGate = jstYmd();
        const upcomingViewing = viewings
          .filter(v => (v.status === "scheduled" || v.status == null) && v.viewing_date >= todayJstGate)
          .sort((a, b) => a.viewing_date.localeCompare(b.viewing_date))[0] ?? null;
        const hasPastViewing = viewings.some(
          v => v.status === "done" || (v.status !== "cancelled" && v.viewing_date < todayJstGate)
        );
        const viewingPhaseGate: "today" | "confirmed_future" | "after_viewing" | "scheduling" =
          upcomingViewing
            ? (upcomingViewing.viewing_date === todayJstGate ? "today" : "confirmed_future")
            : (hasPastViewing ? "after_viewing" : "scheduling");
        protectedMeetingPlace = viewingPhaseGate === "scheduling" || viewingPhaseGate === "confirmed_future";
      }
      if (!protectedMeetingPlace) enforcementLevel = "recommended";
    }

    // ── 5新フィールド決定論ゲート（finalAix矯正群・reply_modeフェイルクローズと同型 — プロンプト任せにしない）──

    // reply_direction: 120字上限（2026-09-08: 20字ラベルでは TPO由来の effectiveReplyDirection（100〜200字）に
    // 情報量で劣り「申込みを前に進める」程度に縮退していた。短いラベルは reply_direction_label が担う）
    // 2026-09-15 竹内（yasuki 事例）「昨日の返信で明日と言っている。もう今日なので、明日入れない。日本時間基準に考える」:
    //   判断は別の日に読まれることがある（yasuki は 9/15 18:15 の判断「明日午前の連絡を待つ」を翌朝 8:37 の生成が写した）。
    //   相対の日（明日・明後日…）はお客様の発言の日を起点に日本時間の暦で絶対の日（M/D（曜））に直して残す
    const relDayBaseMs = (() => {
      const m = typedMessages.find((x) => x.sender === "customer"); // typedMessages は新しい順
      const t = m ? Date.parse(m.created_at) : NaN;
      return Number.isFinite(t) ? t : Date.now();
    })();
    const rawReplyDirection = typeof parsed.reply_direction === "string" && parsed.reply_direction.trim()
      // 2026-10-13 棚卸しの表15: 120字で文の途中を切らず、文の区切りで切る（truncateAtBoundary・切れない時は旧の slice）。既定 off（案・試験で切り分けられず）・BRAIN_CLIP_BOUNDARY=on で有効
      ? ((s: string) => s.length <= 120 ? s : ((process.env.BRAIN_CLIP_BOUNDARY ?? "").toLowerCase() === "on" ? truncateAtBoundary(s, 120) : null) ?? s.slice(0, 120))(absolutizeRelativeDays(parsed.reply_direction.trim(), relDayBaseMs))
      : null;
    // 2026-09-23 竹内「家賃交渉は基本できないものだからいれない。この言い回しいれないようにする」（あっぴ事例）:
    //   出所は本文（DeepSeek）ではなくブレインの返信の方向（dir）で、前回の dir を根拠に「継続する」と既成事実化していた。
    //   digest.dir は次の回の材料になるので、**保存する前に**ここで落とす（落とさないと毎回コピーされ続ける）。
    //   実送信 12,417通で「家賃の値下げをこれから交渉・確認する」未来形は0通 ＝ 誤削除0。
    //   お客様が自分から家賃の交渉を頼んだ時だけ通す（実送信1通）。
    const custRentAsk = customerAskedRentNegotiation(
      typedMessages.filter((m) => m.sender === "customer").slice(0, 6).map((m) => m.text),
    );
    const rentGuard = stripRentNegotiation(rawReplyDirection, { customerAsked: custRentAsk });
    if (rentGuard.dropped) {
      console.log("[brain-core] rent-negotiation guard dropped direction:", conversationId, rentGuard.dropped);
    }
    // 2026-09-23 反証者の指摘: 読点の無い方向は1節＝全文なので、家賃の節を落とすと方向が丸ごと null になり
    //   generate-reply が汎用の STATE_FALLBACK_DIRECTION に落ちていた（実物3件中2件）。落とした時の受け皿は、
    //   この場面の正解として既にナレッジにある形（8381c035「今の物件で家賃交渉を試みない→条件に合う別の物件を再ピックアップ」）
    // 2026-09-27: 主のお部屋への見積もりの依頼で 見積書送る に上書きした時は、LLM の方向（「募集状況を確認し結果を報告する」）を見積書に合わせる
    //   （方向を残すと返信が「募集状況確認させて頂きます」と AIX と食い違う）
    // 2026-09-30: 手続きの質問を返信に倒した時は、LLM の方向（「審査期間を管理会社に確認して報告する」）を返信で答える方向に合わせる
    //   （残すと下書きが「確認させて頂きます」と書く）。資料で答える時も同じ
    // 2026-10-08 入居の時期が先: 理想の流れ＋連絡の日の約束の方向（contact-promise.farMoveInDirection）
    // 2026-10-08 お金の時期の B（申込へを外した番）: 申込の時期を伝えて連絡の日を約束する方向（payment-timing の一文の型）
    const procedureDirection = farMoveIn ? farMoveInDirection(farMoveIn) : paymentTimingWait && paymentPlan ? `申込の意思を受け止め、初期費用のお振込が用意できる時期の後になるよう、お申込みの時期を伝えて連絡の日を約束する（今はお申込みに進めない・AIX なし）。使う文「${paymentPlan.core.split("\n").join("／")}」`.slice(0, 260) : procedureDecision && procedureAnswer ? procedureReplyDirection(procedureAnswer.plan)
      : procedureDecision ? "審査・入居までの期間と流れ／必要書類のご質問に本文で答える（管理会社への確認の宣言はしない）"
      : confirmTopicReply && confirmTopic ? `${confirmTopic.routes.map((r) => r.lines.join("／")).join("・")} を資料のとおりに本文で答える（管理会社への確認の宣言はしない）`.slice(0, 120)
      : viewingDateAnswer ? `お客様の内覧の希望に、退去予定日から内覧できる日を本文で答える（実際の送信の形「${viewingDateAnswer.sentence}」・物件名は会話から分かる時だけ前に置く・候補日はまだ出さない・管理会社への確認の宣言はしない）`.slice(0, 160)
      : confirmTopicReply && contractTerms ? `${contractTerms.routes.map((r) => r.facts.join("／")).join("・")} を資料のとおりに本文で答える（管理会社への確認の宣言はしない）`.slice(0, 120)
      // 2026-10-01 竹内（ひまり「家賃込の価格でしょうか？」）: 家賃込みかの質問だけ → 返信で答える方向（LLM の「初期費用について AIX で…」を残さない）
      : rentIncludedReply ? "初期費用（御見積書の金額）は翌月分の前家賃込みであることを本文で答える（ご入居日によって別途日割家賃・金額は書かない）"
      : null;
    // 2026-10-14 決定 C をブレイン基準に: ブレイン自身が返信を選んだ番はブレインの方向の文のまま（空の時だけ規則の方向）
    const replyDirection = ackAfterPromise ? (ackAfterPromise.byBrain && rentGuard.text ? rentGuard.text : ackAfterPromiseDirection(ackAfterPromise.kind, ackAfterPromise.laterAix)) : waitingCustomerInfo ? `お客様の連絡待ち（こちらから「${(waitingInfo.evidence ?? "").slice(0, 40)}」とお伝え済み）。ピックアップ・新しい提案・約束はしない。返信するなら短い受け止めだけ` : twoStage ? (pickupDirectionWithBrainAsk(twoStage, rentGuard.text) ?? twoStage.direction) : procedureDirection !== null ? procedureDirection : focusedEstimateOverride !== null
      ? `${focusedEstimateOverride ? `${focusedEstimateOverride}の` : ""}最大限割引した初期費用の御見積書を作成してお送りする（募集状況の確認の宣言はしない）`
      : rentGuard.text ?? (rentGuard.dropped ? "ご条件に合うお部屋を引き続きピックアップしてお届けする（家賃の交渉には触れない）" : null);

    // key_topics: 文字列のみ・空要素/重複除去・最大3件・各40字
    const keyTopicsRaw = Array.from(new Set(
      (Array.isArray(parsed.key_topics) ? parsed.key_topics : [])
        .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
        .map((t) => absolutizeRelativeDays(t.trim(), relDayBaseMs).slice(0, 40)) // 相対の日は絶対の日で残す（yasuki 事例）
    )).slice(0, 3);
    const keyTopicsGuard = stripRentNegotiationFromList(keyTopicsRaw, { customerAsked: custRentAsk });
    // 2026-09-27: 主のお部屋への見積もりの依頼で 見積書送る に上書きした時は、LLM が物件確認した のつもりで入れた「募集状況確認」を必須内容から外す
    //   （残すと返信が「募集状況確認させて頂きます」を約束し、物件確認のやることが立つ）
    const keyTopics = farMoveIn
      // 2026-10-08 入居の時期が先: 必須の話題は理想の流れと連絡の日の約束だけ（LLM が入れた「物件ピックアップ」等は外す＝検査が「今のピックアップが無い」と直さない）
      ? [`お部屋を抑えられるのは${HOLD_PERIOD_LABEL}`, `${farMoveIn.contactLabel}頃から探すのが理想の流れ`, `${farMoveIn.contactLabel}にピックアップしお送りする約束`]
      : twoStage
      // 2026-10-02 2段の場面: 約束の返信の必須の話題は約束1つ（LLM が AIX のつもりで入れた「物件の紹介」「結果の報告」を外す）
      // 2026-10-06 ⑫（ゆいと）: 約束と別のお客様の質問（「最短11月中旬でしょうか？」）も必須に（twoStageOtherQuestions）
      ? [twoStage.keyTopic, ...twoStageOtherQuestions(unrepliedTurn.text ?? "", twoStage.kind), ...keyTopicsGuard.items.filter((t) => !/物件|お部屋|募集中|空室|見積|金額|ピックアップ|確認/.test(t))].slice(0, 3)
      : procedureDirection !== null
      // 2026-09-30: 返信で答えると決めた時は、LLM が確認のつもりで入れた「管理会社に確認」を必須内容から外す
      ? keyTopicsGuard.items.filter((t) => !/管理会社|確認(?:し|する|のうえ|して)|問い?合わせ/.test(t))
      : focusedEstimateOverride !== null
      ? keyTopicsGuard.items.filter((t) => !/募集状況|空室|空き状況/.test(t))
      // 2026-09-30: 内覧が未確定（候補日のやり取り中・日にちは決まったが待ち合わせ前）で、今回の発言が日にちの返事でない時は
      //   「10/2の内覧日確定」「内覧希望日の回答確認」を必須の話題にしない（みことさん: 別の質問への返信に毎回入り、下書きが決まった予定として書いた）
      : ((vf) => vf && !vf.confirmed && (vf.stage === "proposing" || vf.stage === "date_agreed" || vf.stage === "wished") && (vf.currentReply === "none" || vf.currentReply == null) && !vf.currentWish
          ? keyTopicsGuard.items.filter((t) => !isViewingFixTopic(t) && !/(?:内覧|内見)[^\n]{0,10}(?:回答|返答|返事|催促|希望日)/.test(t))
          : keyTopicsGuard.items)(brainLedger.facts.viewingFlow);

    // 2026-10-07 返信の質の1巡目（穴:G5）: 家賃の相場の問いで材料の文がある時は、2段（ピックアップの約束）の方針より先に問いに答える
    //   （「2LDKだともう少し上がりますか？」が約束だけの下書きになった・スタッフはまず相場の事実で答える）。連絡待ちの番・確認／見積の2段は触らない
    const rentFirst = !waitingCustomerInfo && (!twoStage || twoStage.kind === "pickup")
      ? rentAnswerFirst(replyDirection, keyTopics, unrepliedTurn.text ?? "", rentMarketForReply)
      : { direction: replyDirection, keyTopics, applied: false };
    if (rentFirst.applied) console.log(JSON.stringify({ tag: "brain:rent-answer-first", conversationId, twoStage: twoStage?.kind ?? null }));
    // avoid_topics: ルール⑤（来阪・常時）+ ルール②（費用質問なし）をコード側で決定論的に強制
    const avoidSet = new Set(
      (Array.isArray(parsed.avoid_topics) ? parsed.avoid_topics : [])
        .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 20))
    );
    // 2026-09-30: 手続きの質問を返信で答える時は、LLM の「審査期間の断言」等の禁止を外す（期間は会社の事実 3日〜10日程で答える）
    if (procedureDecision) for (const t of [...avoidSet]) if (/審査期間|期間の断言|入居までの期間/.test(t)) avoidSet.delete(t);
    // 2026-10-13 棚卸しの表14: 「来阪」は返信の固定の決まり（generate-reply の禁止表現⑤・学習ルール）で常に止めている＝avoid_topics の5枠の1つを毎回使っていた（62/62 会話・竹内さんの実送信に来阪 0）。
    //   枠はこの番の話題に使う（安全の線は返信側の固定の決まりで残す）。既定は旧（入れる）・BRAIN_RAIHAN_SLOT=off で入れない
    if (BRAIN_RAIHAN_SLOT_ON) avoidSet.add("来阪"); // ルール⑤: ブランド絶対ルール（LLM出力に依存しない）
    else { avoidSet.delete("来阪"); avoidSet.delete("ご来阪"); }
    avoidSet.delete("ご来阪"); // 来阪に正規化（generate-reply側で言い換え禁止を指示するため1語で足りる）
    // 家賃交渉を方向・必須内容から落とした時は、本文にも書かせない（出口で本文を書き換えない代わりの入口の守り）
    if ((rentGuard.dropped || keyTopicsGuard.dropped.length > 0) && !custRentAsk) {
      for (const w of RENT_NEGOTIATION_AVOID_TOPICS) avoidSet.add(w);
    }
    // 【〇〇】⇒形式の構造化フォーム（条件ヒアリングシート）は費用の質問ではない。
    // 「初期費用の限度額⇒20万」等がCOST_QUESTION_REにマッチしても費用質問扱いにしない。
    const isStructuredIntakeForm = !!(lastCustomerMsg?.text &&
      /【[^】]{2,15}】[^。！\n]{0,5}[⇒→＝:：]/.test(lastCustomerMsg.text));
    const customerAskedCost = !!(lastCustomerMsg?.text &&
      COST_QUESTION_RE.test(lastCustomerMsg.text) &&
      !isStructuredIntakeForm);
    const initialCostTight = resolveInitialCostTight(unrepliedTurn.text);
    if (customerAskedCost) {
      // 顧客が費用を明示的に質問 → LLMが誤って入れた費用系avoidを除去（質問に答えない方が致命的）
      ["見積書", "見積り", "初期費用", "総額", "費用"].forEach((t) => avoidSet.delete(t));
    } else if (finalAix !== "estimate_sheet" && !keyTopics.some((t) => /見積|費用/.test(t))) {
      // ルール②: 費用質問なし・見積送付アクションでもない → 自発的な費用話題を禁止
      avoidSet.add("見積書");
      if (!initialCostTight.tight) avoidSet.add("初期費用");
    }
    // 2026-09-14 竹内（くれあ事例）: 条件フォームの ⑦初期費用の限度額が②家賃の3倍未満（「10〜20」＝10万〜20万・家賃15〜17万）・
    //   家賃の3ヶ月以内・「なるべく安く」等のお客様には「初期費用も最大限割引させて頂き…費用を出来る限り抑えさせて頂きます」を入れる
    //   （返信の必須要素 reply-context ANY_CONDITION_CHANGE と同じ判定 initial-cost-tight.ts）。
    //   旧: ルール②の「初期費用」が一律に入り、実例の検索でも「初期費用」を含む返信が除外されて下書きに入らなかった。「見積書」は避けるまま
    if (initialCostTight.tight) {
      for (const t of Array.from(avoidSet)) if (/初期費用/.test(t) && !/見積/.test(t)) avoidSet.delete(t);
    }
    // 2026-09-13 監査: 決定論の項目（来阪・ルール②）は LLM の項目より先に並べる（旧: Set の末尾に足した「見積書・初期費用」が
    //   LLM が4件以上返すと下の5件上限で落ち、ルール②が静かに効かなかった）
    // 2026-09-23 反証者の指摘: 家賃交渉の2語も末尾に足していたので同じ5件上限で落ちていた（実データ90会話で57%が4〜5件＝少なくとも1語消える）。
    //   決定論の項目はここに並べて先頭固定にする（avoidSet に入っている時だけ残る）
    const deterministicAvoid = ["来阪", "見積書", "初期費用", ...RENT_NEGOTIATION_AVOID_TOPICS].filter((t) => (t === "来阪" && BRAIN_RAIHAN_SLOT_ON) || avoidSet.has(t));
    // 2026-09-12 竹内（あや事例）: 見積書送るの判断なのに、LLM が avoid_topics に「見積書の再送」を入れ、返信側の見積の文脈判定が forbid になっていた
    //   （判断と本文の方針が逆向き）。見積書送るの時は見積・費用系の言及禁止を外す
    if (finalAix === "estimate_sheet") {
      for (const t of Array.from(avoidSet)) if (/見積|初期費用|総額|費用/.test(t)) avoidSet.delete(t);
    }
    // 来阪・決定論の項目を先頭固定で残して最大5件（末尾sliceで落ちるのを防ぐ）。見積書送るの時に上で外した項目は avoidSet に無いので戻らない
    const avoidTopics = [...deterministicAvoid.filter((t) => (t === "来阪" && BRAIN_RAIHAN_SLOT_ON) || avoidSet.has(t)), ...Array.from(avoidSet).filter((t) => !deterministicAvoid.includes(t))].slice(0, BRAIN_AVOID_TOPICS_MAX);

    // ルール③: 直近スタッフ送信1〜2件（72時間以内・画像/動画プレースホルダ除外）に
    // 緊急表現があれば urgency_appropriate=false を決定論的に強制（LLM出力より優先）。
    // regex不検出時のみLLM判断を採用し、欠落時は true（緊急表現の証拠が無い状態）へフォールバック。
    // フェイルオープン懸念はこの決定論ゲートで解消される（デフォルト反転は不要）。
    const recentStaffTexts = typedMessages // 新しい順
      .filter((m) => m.sender === "staff" && m.text && m.text !== "[画像]" && m.text !== "[動画]"
        && Date.now() - new Date(m.created_at).getTime() <= 72 * 3600 * 1000)
      .slice(0, 2)
      .map((m) => m.text as string);
    const staffUsedUrgency = recentStaffTexts.some((t) => URGENCY_EXPRESSION_RE.test(t));
    const urgencyAppropriate = staffUsedUrgency
      ? false
      : (typeof parsed.urgency_appropriate === "boolean" ? parsed.urgency_appropriate : true);

    // recommended_tone: 許可値ホワイトリスト（含む判定で正規化・不一致は null＝トーン行を注入しない。
    // template_hint の TEMPLATE_HINT_ALLOWED_LABELS ゲートと同型のフェイルクローズ）
    const rawTone = typeof parsed.recommended_tone === "string" ? parsed.recommended_tone.trim() : "";
    const recommendedTone = TONE_ALLOWED.find((t) => rawTone.includes(t)) ?? null;

    // ── Step1移植フィールドの決定論ゲート（5新フィールドゲートと同型 — プロンプト任せにしない）──
    const CONDITION_CHANGE_TYPES = new Set(["area_change", "rent_change", "layout_change", "equip_add", "condition_relax", "pickup_request", "multi"]);
    const HESITANCY_PATTERNS = new Set(["thinking", "callback", "waiting", "undecided", "timeline"]);

    // customer_questions: 文字列のみ・空要素/重複除去・最大5件・各40字（key_topicsゲートと同型）
    const customerQuestions = Array.from(new Set(
      (Array.isArray(parsed.customer_questions) ? parsed.customer_questions : [])
        .filter((q): q is string => typeof q === "string" && q.trim().length > 0)
        .map((q) => q.trim().slice(0, 40))
    )).slice(0, 5);

    // repeated_concern: 20字上限。2026-09-18 竹内「テンプレートよくわからん文生成される」:
    //   旧実装は slice(0,20) で**文の途中で機械的に切って**おり、本番 DB の20字ちょうど5件は全部途中で切れていた
    //   （「契約書類・手続きの確認（引き落とし口座書」「在籍証明が用意できない（審査書類不備の不」）。
    //   それを AIX テンプレートが「橋渡し文で必ず拾う」と渡していた。区切りで切る（全体分析側の str(...,60) と同じ扱い）
    const repeatedConcern = typeof parsed.repeated_concern === "string"
      ? truncateAtBoundary(parsed.repeated_concern, 20)
      : null;

    // 2026-09-09 Fable5 往復文脈: customer_concern（topic は許可リスト・object は40字上限。不完全なら null フェイルクローズ）
    const CONCERN_TOPICS = new Set(["階数", "築年数", "費用", "駅距離", "広さ", "日当たり", "審査", "騒音治安", "家族構成", "設備", "ペット駐車場", "時期"]);
    const customerConcern: { topic: string; object: string } | null = (() => {
      const c = parsed.customer_concern;
      if (!c || typeof c !== "object") return null;
      const topic = typeof c.topic === "string" ? c.topic.trim() : "";
      const object = typeof c.object === "string" ? c.object.trim().slice(0, 40) : "";
      if (!CONCERN_TOPICS.has(topic) || !object) return null;
      return { topic, object };
    })();

    // current_property 実在ゲート: 会話履歴 or 送付済み物件リストに登場した名前のみ通す
    // （創作物件名はnullに落とすフェイルクローズ。誤った物件文脈での返信強制は事故になるため）
    const rawCurrentProperty = typeof parsed.current_property === "string" ? parsed.current_property.trim().slice(0, 40) : "";
    const propertyNameCore = rawCurrentProperty.replace(/\s*[0-9０-９]{1,4}(号室?)?$/, "").trim(); // 号室部を除いた棟名
    // 2026-09-12 竹内（KENYOU 事例）: 最新の顧客発言が送付物件の一部の見送り（「フジパレスは無しで」）なら、
    //   その発言に出てこない物件（残りの送付物件）を話題の中心にしない。1件を外した＝残りを選んだ、ではない
    const latestCustomerForPass = typedMessages.find((m) => m.sender === "customer")?.text ?? "";
    const latestPropertyPass = detectPropertyPass(latestCustomerForPass, {
      recentStaffText: typedMessages.find((m) => m.sender === "staff")?.text ?? "",
    });
    // 2026-10-13 主語の抜けの6問で current_property が 0/6（5問 null）: ブレインが ▶ の候補（台帳の表示＝「名前 号室」の形）から書いた名前が
    //   会話の文と空白・号室の書き方で一字一句合わず落ちていた → 空白を除いて比べ、台帳の文（▶ の候補）も実在に含める（current-property-gate.ts）
    const gatedCurrentProperty = rawCurrentProperty && propertyNameCore &&
      currentPropertyExists(rawCurrentProperty, propertyNameCore, { history, sentNames: sentProps.map((s) => s.property_name), threadNote: propertyThreadNoteText }) &&
      !(latestPropertyPass && !latestCustomerForPass.includes(propertyNameCore))
      ? rawCurrentProperty
      : null;
    // 2026-10-13 当たり率の直し（区切り2・P0 の安全の線）: URL の番号・画像の読み取りにしか無い名前は通さず、台帳（送った物件・AIX の記録）に
    //   近い名前があれば台帳の表記に直す（current-property-gate.refineCurrentProperty）。戻す: CURRENT_PROPERTY_LEDGER_CANON=off
    const refinedCp = refineCurrentProperty(gatedCurrentProperty, {
      texts: typedMessages.map((m) => m.text),
      ledgerNames: [...sentProps.map((s) => s.property_name), ...aixLogs.flatMap((l) => l.property_names ?? [])],
      threadNote: propertyThreadNoteText,
    });
    if (refinedCp.reason !== "kept") console.log(JSON.stringify({ tag: "brain:current_property_refined", conversationId, from: gatedCurrentProperty, to: refinedCp.value, reason: refinedCp.reason }));
    // 2026-12-02 作業員A（CURRENT_PROPERTY_NAME_REPAIR・既定 off・C の見積書の取り違え B 型）: 読み違いの名前（西橘田⇔西梅田・イースト⇔EAST）を、号室が同じ台帳の物件が1つだけの時にその表記へ
    const currentProperty = (await import("@/app/lib/current-property-carry")).carryCurrentProperty((await import("@/app/lib/current-property-name-repair")).repairCurrentPropertyFor(refinedCp.value, [...sentProps.map((p) => `${p.property_name}${p.room_no ? ` ${p.room_no}` : ""}`), ...aixLogs.flatMap((l) => l.property_names ?? [])], markSink, conversationId), { prevProp: (opts?.prevMeta as { current_property?: string | null } | undefined)?.current_property ?? null, customerText: unrepliedTurn.text ?? "", hasImage: !!unrepliedTurn.hasImage, messagesNewestFirst: typedMessages, aixLogs, knownNames: [...sentProps.map((p) => p.property_name), ...aixLogs.flatMap((l) => l.property_names ?? [])], propertyPass: !!latestPropertyPass, marks: markSink, conversationId }); // 2026-12-11 作業員F（CURRENT_PROPERTY_CARRY・既定 off）: お客様の発言が空・お礼だけで間に別の物件が無い番は前の番の物件を持ち越す

    // enum ゲート（許可リスト不一致は null フェイルクローズ — template_hintゲートと同型）
    const conditionChangeType = (typeof parsed.condition_change_type === "string" && CONDITION_CHANGE_TYPES.has(parsed.condition_change_type))
      ? parsed.condition_change_type as NonNullable<SuggestedAixMeta>["condition_change_type"]
      : null;
    const hesitancyPattern = (typeof parsed.hesitancy_pattern === "string" && HESITANCY_PATTERNS.has(parsed.hesitancy_pattern))
      ? parsed.hesitancy_pattern as NonNullable<SuggestedAixMeta>["hesitancy_pattern"]
      : null;

    // future_timeline: 30字上限（timeline分岐以外でも検索クエリに使うため単独保持）
    const futureTimeline = typeof parsed.future_timeline === "string" && parsed.future_timeline.trim()
      ? absolutizeRelativeDays(parsed.future_timeline.trim(), relDayBaseMs).slice(0, 30)
      : null;

    // checkpoint_stage: enum ゲート（許可リスト不一致は null フェイルクローズ）
    const CHECKPOINT_STAGES = new Set(["hearing", "proposing", "viewing", "applying", "contract"]);
    const llmCheckpointStage = (typeof parsed.checkpoint_stage === "string" && CHECKPOINT_STAGES.has(parsed.checkpoint_stage))
      ? parsed.checkpoint_stage as NonNullable<SuggestedAixMeta>["checkpoint_stage"]
      : null;
    // 2026-09-27 竹内「この問題直して大丈夫」（穴:G1）: customer-state が内覧の場面（内覧調整中・内覧予定・内覧後）と決めた会話は viewing に上げる（上げるだけ・申込以降は触らない）。
    //   LLM は出力の説明に viewing が無く、本番30日の status=viewing の13会話で viewing 0 だった。線は app/lib/brain-stage.ts・scripts/audit-brain-stage.ts。
    //   ※ 上の信号の AIX（fallbackPhase）は LLM の値のまま（AIX の判断は変えない）
    const stageCorrection = correctBrainStage(
      llmCheckpointStage,
      customerState ? { stage: customerState.stage, since: customerState.since } : null,
      Date.now(),
      { conditionChangeType },
    );
    const checkpointStage = stageCorrection.stage as NonNullable<SuggestedAixMeta>["checkpoint_stage"] | null;
    if (stageCorrection.source === "customer_state") {
      console.log(JSON.stringify({ tag: "brain:stage-corrected", conversationId, from: llmCheckpointStage, to: checkpointStage, reason: stageCorrection.reason }));
    }

    // customer_intent: enum ゲート
    const CUSTOMER_INTENTS = new Set(["question", "consultation", "desire", "decision", "positive", "negative", "chat"]);
    const customerIntent = (typeof parsed.customer_intent === "string" && CUSTOMER_INTENTS.has(parsed.customer_intent))
      ? parsed.customer_intent as NonNullable<SuggestedAixMeta>["customer_intent"]
      : null;

    // 条件変更検出時はcustomer_intentを決定論的にdesireに強制（LLM見落とし対策）
    // 2026-09-12 竹内（KENYOU 事例）: 送付物件の一部の見送りは「決定（decision）」ではない（残りの物件を選んだとは言っていない）→ desire（探索継続の希望）
    const customerIntentFinal: NonNullable<SuggestedAixMeta>["customer_intent"] | null =
      conditionChangeType !== null ? "desire"
      : latestPropertyPass && (customerIntent === "decision" || customerIntent === "positive") ? "desire"
      : customerIntent;

    // M4: engagement_stance — enum ゲート（許可リスト不一致は null フェイルクローズ）。
    // "wait" は generate-reply の purchase_signal_level クロージング指示を丸ごと無効化する強い信号のため、
    // 誤値・自由記述は必ず null（＝現行動作維持）に倒す。
    const ENGAGEMENT_STANCES = new Set(["push", "wait"]);
    const engagementStance = (typeof parsed.engagement_stance === "string" && ENGAGEMENT_STANCES.has(parsed.engagement_stance))
      ? parsed.engagement_stance as NonNullable<SuggestedAixMeta>["engagement_stance"]
      : null;

    // latent_intent: 送信動機・潜在意識の自由記述（60字上限・空文字/enum誤混入はnullフェイルクローズ）
    const latentIntent = (typeof parsed.latent_intent === "string" && parsed.latent_intent.trim() && !CUSTOMER_INTENTS.has(parsed.latent_intent.trim()))
      ? parsed.latent_intent.trim().slice(0, 60)
      : null;

    // winning_pattern: ai_summary_json から抽出。取得できなかった場合は warn で可視化
    const winningPattern = ((brainSummaryJson as Record<string, unknown> | null)?.winning_pattern as string) ?? null;
    if (!winningPattern && brainSummaryJson !== null) console.warn("[brain-core] winning_pattern not found in ai_summary_json:", conversationId);

    // human_type_label: winningPatternが一致するRAGパターンから取得。なければ上位パターンの値を使う
    const humanTypeLabel: string | null =
      ragWinningPatterns.find((w) => w.pattern === winningPattern && w.human_type_label)?.human_type_label
      ?? ragWinningPatterns[0]?.human_type_label
      ?? null;

    // ── 2択UIフラグ決定論ゲート ────────────────────────────────────────────────────
    // 成約データ分析（closed_won 15件 n=7の条件トレードオフ局面）より:
    //   proposingフェーズで条件トレードオフ質問 → property_send/recommendation が最多成約（5件）
    //   vs テキスト返信（相場説明・比較説明）で成約（2件）
    // スタッフが「AIXで物件追加オススメ」か「テキスト返信（方向性ラベル付き）」の2択で判断する場面を検出する
    // 決定論ゲート: LLM出力も参考にするが、コード側で最終判定する（判定は two-choice.ts の純関数）
    // 2026-09-16 竹内（慶次事例）: 「他にあれば送っておいてください」＋費用の質問 → 物件ピックアップか返信かをスタッフが選ぶ
    //   （実データ120日: この型のスタッフの次の一手は「返信して約束」5件・AIX で即送付 0件。どちらも正解になりうる）
    const llmTwoChoiceMode = typeof parsed.two_choice_mode === "boolean" ? parsed.two_choice_mode : false;
    const twoChoiceVerdict = resolveTwoChoice({
      customerText: unrepliedTurn.text || lastCustomerMsg?.text || "",
      checkpointStage,
      sentPropertyCount: sentProps.length,
      finalAix,
      conditionChangeType,
      customerIntent: customerIntentFinal,
      // 2026-09-16 竹内（あや事例）: 物件を受け取って「検討します」と持ち帰った場面も2択（物件オススメか返信か）
      hesitancyPattern,
      llmTwoChoice: llmTwoChoiceMode,
      // 2026-09-23 竹内: 室内の写真の依頼は「AIX【物件確認した→室内写真を確認した】か返信か」の2択（手元に写真があるかはスタッフしか知らない）。
      //   合図は**ブレインの決定**（decision_source）＝証拠だけで立てると、promise:pickup 等で別の AIX になった回に写真と無関係な左ボタンが出る
      // 2026-11-06 弱い所 341（q105）: 10/07 の竹内さんの決め（KB dbc345b1「手元にあれば AIX を直接」）に揃え、手元にある時は2択にしない（TWO_CHOICE_PHOTO_AT_HAND_DIRECT・既定 on・戻す =off）
      roomPhotoRequest: decisionSource === "signal:scene_S11_room_photo" && !(roomPhotoAtHandForChoice === true && twoChoicePhotoAtHandDirectOn()),
      // 2026-09-30: 手続きの質問で対象のお部屋の入居時期が資料で分からない → 返信（期間と流れ）か AIX【確認した→入居可能日】かの2択
      procedureMoveInUnknown: procedureDecision === "two_choice",
    });
    // 2026-11-05 TWO_CHOICE_NARROW（KB 56b662a4）: 検討・お礼・探し直しの2択は決め切る（スタッフしか知らない事で決まる番だけ残す）
    const narrowDrop = twoChoiceVerdict.two && twoChoiceNarrowOn() && !narrowKeepsTwoChoice(twoChoiceVerdict.reason, customerAckAfter || (!unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? "")));
    if (narrowDrop) console.log(JSON.stringify({ tag: "brain:two-choice-narrow", conversationId, dropped: twoChoiceVerdict.reason }));
    const isTwoChoiceMode: boolean = twoChoiceVerdict.two && !narrowDrop;
    // reply_direction_label: 10字以内。LLM出力を優先、なければ customer_intent から補完
    const rawRdLabel = typeof parsed.reply_direction_label === "string" ? parsed.reply_direction_label.trim() : "";
    const replyDirectionLabel: string | undefined = isTwoChoiceMode
      ? ((twoChoiceVerdict.reason === "procedure_move_in_unknown" ? "" : rawRdLabel.slice(0, 10)) || ((): string => {
          // 2026-09-16 竹内（あや事例）: 検討して持ち帰った場面の返信は「ごゆっくりご検討ください＋出次第また送る」（実データ13件）
          if (twoChoiceVerdict.reason === "considering") return "検討見守り";
          // 2026-09-17 竹内（慶次事例）: 謝って預けた場面の返信は「受け止め＋ピックアップの約束」（実送信「とんでもございません！！…お送りさせて頂きます」）
          if (twoChoiceVerdict.reason === "apology_entrust") return "受け止め";
          // 2026-09-23: 写真の依頼の返信側は受付の一文（写真の有無・撮影の約束は書かない）
          if (twoChoiceVerdict.reason === "room_photo_request") return "写真の受付";
          if (twoChoiceVerdict.reason === "procedure_move_in_unknown") return "審査の流れ";
          if (customerIntentFinal === "question") return "条件説明";
          if (customerIntentFinal === "consultation") return "相場説明";
          if (customerIntentFinal === "negative") return "不安解消";
          return "条件説明";
        })())
      : undefined;

    // ── AIXボタン種別アナウンス組み立て（2026-08）──────────────────────────────
    // property_check_result の1キー多義解消: 直近会話文脈から check_pattern（初期費用交渉・
    // 近隣月極・保証会社等）を判定し、「物件確認した（募集状況）」と「確認した（条件・交渉）」の
    // どちらのUIボタンをどのサブパターンで押すべきかを note で具体的に明示する。
    // 2026-09-12 段2: 出どころは 場面の信号 → 場面の証拠（S2/S3）→ 未返信の顧客発言だけに detectPropertyCheckPattern（resolveBrainCheckPattern）
    const ruleCheckKind = resolveBrainCheckPattern(finalAix, sceneEvidence, sceneSignalCheckPattern, unrepliedTurn.text, { hasImage: unrepliedTurn.hasImage });
    // 2026-10-15 竹内さんの決定③: 細目はブレインの check_pattern（決まりは網・決まりが AIX を決めた番はその値）。戻す BRAIN_CHECK_PATTERN=off
    const checkKindResolved = resolveCheckKindWithBrain({ finalAix: finalAix ?? null, brainValue: (parsed as { check_pattern?: unknown }).check_pattern, ruleKind: ruleCheckKind, ruleDecided: !!sceneSignalCheckPattern, decisionSource, customerText: unrepliedTurn.text, moveInDocs: [confirmTopic, contractTerms] }); // 2026-12-31 作業員W1（#2168・AIX_MOVEIN_DOC_ROUTE 既定 off）: 資料の入居の分かれ道（値だけ）
    const checkKind = checkKindResolved.kind;
    if (finalAix === "property_check_result") console.log(JSON.stringify({ tag: "brain:check-pattern", conversationId, brain: (parsed as { check_pattern?: unknown }).check_pattern ?? null, rule: ruleCheckKind?.check_pattern ?? null, used: checkKind?.check_pattern ?? null, source: checkKindResolved.source }));
    // finalAix=null時のnote改善: 従来はLLM生文字列（parsed.action）がそのまま note に入り
    // 「ボタン特定不能なフリーテキスト」表示になっていた。既知ボタンへ写像できる場合は
    // 参考ボタン名を明示した具体的指示に整形する（actionは""のまま＝強制はしない）。
    const freeTextAixKey = !finalAix ? normalizeAixActionKey(parsed.action) : null;
    const staffNote = waitingCustomerInfo
      ? `返信不要（お客様の連絡待ち：「${(waitingInfo.evidence ?? "").slice(0, 40)}」とお伝え済み・お客様はお礼／お詫びだけ）。お客様から連絡が来たら新しい条件で動く`
      : closedAckWait
      ? "返信不要（こちらの締めの後のお礼・お客様からの連絡待ち）。次の物件が見つかったら AIX【物件ピックアップした】か【物件オススメ】で送る"
      : viewingDayWait
      ? "返信不要（本日の内覧の送り出し済み・お客様のお礼だけ）。内覧が終わったら AIX【挨拶】→内覧後 で挨拶を送る（ピッカーで内覧の終了後に）"
      : procedureDecision === "two_choice" && procedureAnswer
      ? procedureTwoChoiceNote(procedureAnswer.plan)
      : finalAix
      ? buildAixStaffNote(finalAix, checkKind)
      : freeTextAixKey
        ? `（参考）AIX【${AIX_BUTTON_LABELS[freeTextAixKey] ?? freeTextAixKey}】での対応が候補です。${(parsed.action ?? "").trim()}`.trim()
        : (parsed.action ?? "");

    // finalAix が解決できなかった場合は reply_mode を auto_reply に戻す（最終上書き）。
    // action="" のまま reply_mode="aix" にすると generate-reply のゲートで自動ドラフトが
    // 中止され（ai_draft="[AIX誘導中]"）、押すべきAIXボタンも無いためスタッフが手詰まりになる。
    if (!finalAix) replyMode = "auto_reply";

    // 2026-09-23 竹内「決まったボタンからピッカーを選ぶ部分を Jev が担当して、AIX ボタンを選ぶのは今まで通りで良い。
    //   AIX ボタンさえ分かればピッカーの種類を Jev が分かっていれば判定できる」: 影の運用。
    //   ブレインが決めたボタン（finalAix）にピッカーがあれば（物件確認した／物件ピックアップした／物件オススメ／申込へ！）、
    //   そのボタンのピッカーだけを Jev に1問聞き、ブレインの check_pattern と並べて jev_shadow_logs に記録する。判断は変えない。
    //   scripts/eval-jev-aix.ts と突き合わせて正答率を測り、上回れば suggested_aix_meta の初期値に繋ぐ（確率の線は実測で決める）。
    //   鍵（TYPESAFE_API_KEY）が無ければ何もしない。個人情報は返信生成と同じ名前一覧で伏せる（maskPII・maskNames）。申込以降は渡さない。
    //   ⚠ ボトルネックにしない: ブレインの返しを待たせない（応答の後ろで走らせる＝waitUntil）。Jev が遅い・落ちても所要時間と判断は変わらない。
    // 2026-09-29 竹内「材料は渡す・答えは渡さない」（memory feedback_jev_brain_materials）: ブレインがこの場面で**もう読んだ**材料
    //   （pc＝要約・登録の条件・NG／customerState＝段階／brainLedger＝台帳／aixLogs＝直近の AIX／今回の発言の「今回だけ・切り替え」の語）を
    //   aix-jev-materials で組んで渡す（DB は読み直さない）。ブレインの結論（finalAix・checkKind・parsed の各欄）は材料に入れない＝影の比べの独立性。
    //   実測（scripts/eval-jev-aix-materials.ts・60場面・押した時刻でなくその前のお客様の発言で切る）: ピッカー 25.0%→43.8%・AIX 23.3%→43.3%。
    //   JEV_SHADOW_AIX_FULL=1 の時だけ「全ボタンから1つ」も聞く（既定は聞かない＝竹内「AIX ボタンを選ぶのは今まで通り」・比べたい時の手元のテスト用）
    const jevFullShadow = process.env.JEV_SHADOW_AIX_FULL === "1";
    if (isJevEnabled() && !isPostApplyStatus(convStatus) && ((finalAix && hasPickerQuestion(finalAix)) || jevFullShadow)) {
      const brainActionForShadow = finalAix ?? null;
      const brainCpForShadow = checkKind?.check_pattern || null;
      const shadow = (async () => {
        try {
          const maskForJev = (s: string) => maskBrain(s);
          const msgsForJev = [...typedMessages].reverse().slice(-8)
            .map((m) => ({ sender: m.sender, text: maskForJev(m.text ?? ""), createdAt: m.created_at, isAix: !!m.is_aix_generated }));
          const materials = buildAixJevMaterials({
            customer: pc, state: customerState, ledger: brainLedger.facts, latestCustomerText: unrepliedTurn.text, mask: maskForJev,
            recentAix: aixLogs.map((l) => ({ aix_type: l.aix_type, check_pattern: l.check_pattern ?? null, created_at: l.created_at, sent_at: l.sent_at })),
          });
          const jevInput = {
            messages: msgsForJev, status: convStatus, sentPropertyCount: brainLedger.facts.propertiesSentCount,
            lastAixType: aixLogs[0]?.aix_type ?? null, materials, conversationId, timeoutMs: 5_000,
          };
          const [picker, full] = await Promise.all([
            brainActionForShadow && hasPickerQuestion(brainActionForShadow) ? evaluatePickerWithJev({ ...jevInput, aixType: brainActionForShadow }) : Promise.resolve(null),
            jevFullShadow ? evaluateAixWithJev(jevInput) : Promise.resolve(null),
          ]);
          const lastCust = typedMessages.find((m) => m.sender === "customer");
          const brainForShadow = { action: brainActionForShadow, check_pattern: brainCpForShadow };
          if (full) await recordJevShadow(supabase, toShadowRow(conversationId, lastCust?.created_at ?? null, brainForShadow, full, picker));
          else if (picker && brainActionForShadow) await recordJevShadow(supabase, toPickerShadowRow(conversationId, lastCust?.created_at ?? null, { action: brainActionForShadow, check_pattern: brainCpForShadow }, picker));
          else return;
          console.log(JSON.stringify({ tag: "jev:shadow", conversationId, brain: brainActionForShadow, brainCp: brainCpForShadow, jevAix: full?.decision.aix ?? null, picker: picker?.decision.picker ?? null, pickerValue: picker?.decision.pickerValue ?? null, p: picker ? Number(picker.decision.prob.toFixed(2)) : null, materials: materials ? Object.keys(materials) : [], ms: picker?.raw.ms ?? full?.raw.ms ?? null }));
        } catch (e) {
          console.warn("[jev-shadow] skipped:", e instanceof Error ? e.message : String(e));
        }
      })();
      // Vercel では応答を返した後も waitUntil で書き終える。ローカル・cron では普通の非同期として流す
      try { waitUntil(shadow); } catch { /* Vercel 以外 */ }
    }

    // 2026-09-26 段3: 主の一手＋並行で探す。場面の外・主の一手がもう物件の送付の時は付けない（parallel-search.resolveParallelSearchOutput）
    const parallelOut = resolveParallelSearchOutput(
      parallelSearchCtx,
      parsed as { parallel_search?: unknown; parallel_search_reason?: unknown },
      finalAix ?? null,
      closedAckWait ? ["property_recommendation"] : (promiseAltAction ? [promiseAltAction] : undefined),
    );
    if (parallelOut.parallel) console.log(JSON.stringify({ tag: "brain:parallel-search", conversationId, scene: parallelOut.parallel.scene, on: parallelOut.parallel.on, aix: finalAix ?? null, reason: parallelOut.parallel.reason }));
    // 2026-10-08 竹内さん「物件が無ければそっちから送るので、その場面の時は2択にする」: 物件の AIX で売上サポに今送れる候補が無い番は【全力サポート】も並べる（search-result-choice.ts・SEARCH_RESULT_TWO_CHOICE=off）
    // 2026-10-08 竹内さん Q4「出し切るまで全力サポートと物件ピックアップ・物件オススメ（2択）。出し切ったら全力サポート」＋Q-A「物件の AIX は2つ目に残す」:
    //   今の条件の物件を出し切った（前に「全てピックアップさせて頂きました」・新着待ちの約束・AIX【全力サポート】を送り、その後に条件が変わっていない）番で
    //   物件の AIX を選んだら、主を AIX【全力サポート】にする（search-exhausted.ts・SEARCH_EXHAUSTED_ZENRYOKU=off で今の2択のまま）
    let altForChoice = parallelOut.altActions;
    let exhaustedNote = "";
    let splitFromReply = false;
    let exhaustedConditionReply = false; // 2026-10-14 竹内さんの決定（出し切りの後の条件の足し＝返信で締める）
    // 2026-10-13 竹内さんの決定（B）: 右（全力サポート）を出すのはブレインが候補にした時だけ（LLM の zenryoku_candidate・材料は zenryokuCandidateMaterial）
    const zenCandidate = (parsed as { zenryoku_candidate?: unknown }).zenryoku_candidate === true;
    // 10/08 ブレインの試験（Claude 70問）: 出し切り7問は全部「2段の約束（pickup）」の返信＝物件の AIX を選んだ番だけ見ていたので効かなかった（70問で1回）。
    //   2段の pickup の約束にした番（AIX なし・decision_source が two_stage…pickup）も同じ判定に入れる
    // 10/09 試験 q049・q050: 内覧調整は早い所の歯止めの後の規則（内覧の流れ・信号）でも立つ＝最後にもう一度当てる
    if (finalAix === "viewing_invite" && !promiseAix && turnRouteGuardsEnabled() && !isPostApplyStatus(convStatus)) {
      const vr = viewingInviteToReply({ text: turnTextNoImg, viewingDecided: !!brainLedger.facts.viewingAppointment });
      if (vr.yes && applyOverride(demotedOverrides, "turn_route_guards", "guard:viewing_to_reply(late)", null, finalAix)) {
        console.log(JSON.stringify({ tag: "brain:viewing-invite-to-reply", conversationId, why: vr.why, late: true }));
        finalAix = null; replyMode = "auto_reply";
        decisionSource = `${decisionSource ?? "llm"}+viewing_to_reply`;
      }
    }
    if ((finalAix === "meeting_place" || finalAix === "viewing_invite") && !promiseAix && turnRouteGuardsEnabled() && onlineViewingAck({
      lastStaffTexts: messagesOldestFirst.filter((m) => m.sender !== "customer").map((m) => m.text ?? ""),
      customerText: turnTextNoImg,
      ackOnly: customerAckAfter || isAckOnlyTurn(unrepliedTurn.text ?? ""),
    }) && applyOverride(demotedOverrides, "turn_route_guards", "guard:online_viewing_ack", null, finalAix)) {
      console.log(JSON.stringify({ tag: "brain:online-viewing-ack", conversationId, from: finalAix }));
      finalAix = null; replyMode = "auto_reply";
      decisionSource = `${decisionSource ?? "llm"}+online_viewing_ack`;
    }
    const twoStagePickupNow = !finalAix && /two_stage[^|]*pickup/.test(String(decisionSource ?? ""));
    // 10/09 試験 q003・q005・q006: 出し切った後の条件の追加・言い直しに LLM が返信（AIX なし）を選んだ番も同じ判定に入れる（2段にもなっていない）
    const replyCondTurn = !finalAix && !twoStagePickupNow && !promiseAix && /^(?:equip_add|rent_change|layout_change|pickup_request|multi)$/.test(String(conditionChangeType ?? ""));
    // 10/09 試験の分解⑥（q024）: お礼・了承だけの番は出し切りの振り替えをしない（約束の後のお礼は黙って果たす・閉じる番）
    const ackOnlyNow = customerAckAfter || isAckOnlyTurn(unrepliedTurn.text ?? "");
    // 2026-10-15 軸（q153・q154）: ブレインの依頼の軸（about・polarity）。ゆるめた番は出し切りの取り消し・条件の足しの判定はこれで（EXHAUSTED_CONDITION_AXIS=off で旧）
    const exhAxisAsks = turnContractAxisEnabled() ? ((normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract)?.asks ?? []) as Array<{ about?: string | null; polarity?: string | null }>) : [];
    const brainRelaxedNow = exhaustedConditionAxisEnabled() && exhAxisAsks.some((a) => a.about === "search_condition" && (a.polarity === "relax" || a.polarity === "remove"));
    if (((finalAix && PROPERTY_AIX.has(finalAix)) || twoStagePickupNow || replyCondTurn) && !ackOnlyNow) {
      const exh = searchExhausted(
        brainLedgerInput.messages.filter((m) => !!m.createdAt).map((m) => ({ sender: m.sender, text: m.text, createdAt: m.createdAt as string, isAix: m.isAix ?? null })),
        {
          // 10/09 試験（q006 q007）: 絞り込み（設備の追加・エリアを狭める）は出し切ったまま。広げた時だけ（condition_relax・広げる言い方は searchExhausted の中で読む）
          // 10/09 試験 q036（審査落ちの後の「保証会社はクレカ系は控えたい」）: 保証会社の種類の条件は新しい条件で探し直す番（出し切りでない）。戻す EXHAUSTED_GUARANTOR_CONDITION=off
          conditionChangedThisTurn: conditionChangeType === "condition_relax" || brainRelaxedNow
            || ((process.env.EXHAUSTED_GUARANTOR_CONDITION ?? "").toLowerCase() !== "off" && turnRouteGuardsEnabled() && guarantorAsCondition(turnTextNoImg)),
          pickupReady: pickupReadyForChoice,
          placeMentioned: turnRouteGuardsEnabled() && !!placeMentioned(turnTextNoImg),
          deliveredAixAt: (brainLedgerInput.recentAixRows ?? []).filter((r) => (r.aix_type === "property_send" || r.aix_type === "property_recommendation") && r.sent_at).map((r) => r.sent_at as string),
          zenryokuSentAt: (brainLedgerInput.recentAixRows ?? []).filter((r) => r.aix_type === "zenryoku_support" && r.sent_at).map((r) => r.sent_at as string),
        },
      );
      // 2026-10-13 ブレイン基準（棚卸し B-1）: 送付だけの印（weak）での出し切りは上書きしない（材料は LLM の前に渡した・食い違いは demoted_overrides）。明示の印（strong）は今まで通り
      const weakOnly = exh.exhausted && exh.strength === "weak" && weakExhaustDemoted();
      // 2026-10-14 竹内さんの決定: 出し切った後に条件を足した・言い直した番は左右のボタンではなく返信で締める（新着が出次第お送りする約束）。戻す EXHAUSTED_CONDITION_REPLY=off
      // 2026-10-14 ブレイン基準に（EXHAUSTED_CONDITION_BRAIN・既定は ack-exhausted-reply の EXHAUSTED_CONDITION_BRAIN_DEFAULT）: ブレイン自身が物件の AIX を選んだ番は上書きしない（食い違いを記録）
      // 2026-10-16（q133）: 同じ連投の持ち込み・見積の依頼で 2段（確認・見積の約束）に決まった番は、出し切りの締めで上書きしない（その約束が先）。戻す EXHAUSTED_KEEP_CHECK_PROMISE=off
      const keepCheckPromise = (process.env.EXHAUSTED_KEEP_CHECK_PROMISE ?? "").toLowerCase() !== "off" && !!twoStage && (twoStage.kind === "check" || twoStage.kind === "estimate");
      const exhCondTurn = !keepCheckPromise && exhaustedConditionAddTurn({ conditionChangeType, exhausted: exh.exhausted && !weakOnly && !isPostApplyStatus(convStatus), ackOnly: ackOnlyNow, axisAsks: exhAxisAsks });
      const llmRawPropertyAix = (() => { const a = normalizeAixActionKey(parsed.aix) ?? null; return !!a && PROPERTY_AIX.has(a); })();
      if (exhCondTurn && exhaustedConditionBrainEnabled() && llmRawPropertyAix) {
        addDemoted(demotedOverrides, { family: "search_exhausted", src: "rule:exhausted_condition_reply", would: null, brain: normalizeAixActionKey(parsed.aix) ?? null });
        console.log(JSON.stringify({ tag: "brain:exhausted-condition-brain-aix", conversationId, llm: normalizeAixActionKey(parsed.aix) ?? null, cct: conditionChangeType }));
      }
      // 2026-10-18 弱い所B（q170「お風呂が狭いと赤ちゃんのお風呂が難しい」・最初の物件の送付への最初の反応）: 送付だけの印（weak）は材料で
      //   「出し切りとは限らない・会話から読んで決める」と渡している。ブレイン自身が足した条件で探す約束（turn_contract の route=promise・about=search_condition）を
      //   選んだ番は、規則で「新着が出次第」の返信に書き換えない（設計知見 9eb6aa9c P0「判断はすべてブレイン基準」・食い違いは記録）。
      //   明示の印（strong＝「全てピックアップ」・新着待ちの約束・全力サポート）は今まで通り。戻す EXHAUSTED_WEAK_KEEP_BRAIN_PROMISE=off
      const { effectiveExhaustStrength: effStrength } = await import("@/app/lib/search-exhausted");
      const brainPromiseKept = exhCondTurn && exhaustedConditionBrainEnabled() && exhaustedWeakKeepBrainPromise({
        strength: effStrength(exh.strength, brainLedgerInput.messages),
        asks: (normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract)?.asks ?? []) as Array<{ route?: string | null; about?: string | null; polarity?: string | null }>,
        brainText: [String((parsed as { reply_direction?: unknown }).reply_direction ?? ""), ...(((parsed as { key_topics?: unknown }).key_topics as unknown[] | undefined) ?? []).map(String)].join(" "),
      });
      if (brainPromiseKept) {
        addDemoted(demotedOverrides, { family: "search_exhausted", src: "rule:exhausted_condition_reply(weak)", would: null, brain: twoStagePickupNow ? "two_stage:pickup" : "promise" });
        console.log(JSON.stringify({ tag: "brain:exhausted-condition-brain-promise", conversationId, cct: conditionChangeType, markerAt: exh.markerAt }));
      }
      if (exhCondTurn && !brainPromiseKept && !(exhaustedConditionBrainEnabled() && llmRawPropertyAix)) {
        console.log(JSON.stringify({ tag: "brain:exhausted-condition-reply", conversationId, from: finalAix ?? (twoStagePickupNow ? "two_stage:pickup" : null), cct: conditionChangeType, markerAt: exh.markerAt }));
        exhaustedConditionReply = true;
        finalAix = null; twoStage = null; replyMode = "auto_reply"; sceneSignalCheckPattern = null;
        decisionSource = `${decisionSource ?? "llm"}+exhausted_condition_reply`;
      } else {
      if (weakOnly && !isPostApplyStatus(convStatus)) applyOverride(demotedOverrides, "search_exhausted", "rule:search_exhausted(weak)", "zenryoku_support", finalAix ?? (twoStagePickupNow ? "two_stage:pickup" : null));
      // 2026-10-13 竹内さん（KAORI の画面）「左右にボタンを分ける。物件あった場合（複数＝物件ピックアップ・1件＝物件オススメ）／物件なかった場合（全力サポート）」:
      //   新着があるかは探したスタッフにしか分からない＝一手を【全力サポート】に決め打ちしない。一手はブレインの物件の AIX のまま・【全力サポート】を2つ目に
      //   （画面は search-result-split.searchSplitView で左右に並べる）。戻す SEARCH_SPLIT_CHOICE=off（旧の書き換え）
      // 2026-10-13 レビュー（重要2・P0）: ブレイン（または2段の規則）が返信を選んだ番を AIX の番に移すのは、明示の印（strong）の時だけ
      //   （search-result-split.splitReplyToAix）。送付だけの印（weak）・BRAIN_DEMOTE_SEARCH_EXHAUSTED=on の時は移さず、食い違いを demoted_overrides に記録だけ。
      //   印と左右の形は LLM の前に材料（splitMaterialLine）で渡している
      const fromReplyNow = (twoStagePickupNow || replyCondTurn) && exh.exhausted && !weakOnly && !isPostApplyStatus(convStatus) && searchSplitServerEnabled();
      const replyToAix = fromReplyNow ? splitReplyToAix({
        strength: exh.strength ?? null,
        // 10/13 試験の分解: LLM 自身は物件の AIX を選び、2段の規則が約束の返信に書き換えた番は、ブレインの答えに戻す
        //   10/13 レビュー: 2段の規則（two_stage…pickup）が書き換えた番だけ。条件の言い直しへの返信（replyCondTurn）は、別の規則
        //   （お客様が先に送ってくる番・契約条件の質問・情報待ち・入居がだいぶ先・初回の聞き取り 等）が物件の AIX を消した判断なので戻さない
        llmAixIsProperty: llmAixRestorable({ twoStagePickup: twoStagePickupNow, llmAix: normalizeAixActionKey(parsed.aix) ?? null }),
        gate: () => applyOverride(demotedOverrides, "search_exhausted", "rule:search_split(reply_to_aix)", "property_send", twoStagePickupNow ? "two_stage:pickup" : "reply"),
        record: () => addDemoted(demotedOverrides, { family: "search_exhausted", src: "rule:search_split(reply_to_aix,weak)", would: "property_send", brain: twoStagePickupNow ? "two_stage:pickup" : "reply" }),
      }) : false;
      // 2026-11-05 竹内さんの決定（言い直しは約束・RESAY_PROMISE_FIRST・既定 off）: 言い直し・探し直しの番の2段の約束は、出し切りの左右の形・全力サポートで AIX に戻さない
      const resayKeep = resayPromiseFirstOn() && twoStagePickupNow && isResayTurn(unrepliedTurn.text, conditionChangeType);
      if (resayKeep) console.log(JSON.stringify({ tag: "brain:resay-promise-first", conversationId, cct: conditionChangeType ?? null, strength: exh.strength ?? null }));
      const split = resayKeep ? { applies: false, toAix: false, finalAix: finalAix ?? null, altActions: altForChoice } : applySearchSplit({ finalAix: finalAix ?? null, fromReply: replyToAix, llmAix: normalizeAixActionKey(parsed.aix) ?? null, altActions: altForChoice, exhausted: exh.exhausted && !weakOnly, postApply: isPostApplyStatus(convStatus), zenryokuCandidate: zenCandidate });
      // 返信のまま残した番は旧の全力サポートへの書き換えにも落とさない（左右の形が on の時）
      const keepReply = (fromReplyNow && !replyToAix) || resayKeep;
      if (split.applies) {
        if (split.toAix) { replyMode = "aix"; twoStage = null; splitFromReply = true; }
        console.log(JSON.stringify({ tag: "brain:search-split", conversationId, from: finalAix ?? null, to: split.finalAix, markerAt: exh.markerAt, strength: exh.strength ?? null }));
        finalAix = split.finalAix;
        altForChoice = split.altActions;
        // "search_exhausted" の語を含めない（generate-reply の本質がこの語で「出し切り＝全力サポートの番」と読むため）
        decisionSource = decisionSource ? `${decisionSource}+search_split` : "rule:search_split";
        exhaustedNote = SEARCH_SPLIT_EXHAUSTED_NOTE;
      }
      const ex = split.applies || keepReply ? { changed: false, finalAix, altActions: altForChoice } : applySearchExhausted({ finalAix: twoStagePickupNow || replyCondTurn ? "property_send" : finalAix, altActions: altForChoice, exhausted: exh.exhausted && !weakOnly, postApply: isPostApplyStatus(convStatus) });
      if (ex.changed) {
        // 2段の pickup の約束にしていた番は、約束の返信をやめて AIX【全力サポート】の番にする（返信の下書きは作らない＝reply_mode aix・two_stage を外す）
        if (twoStagePickupNow || replyCondTurn) { replyMode = "aix"; twoStage = null; }
        console.log(JSON.stringify({ tag: "brain:search-exhausted", conversationId, from: finalAix, markerAt: exh.markerAt }));
        finalAix = ex.finalAix;
        altForChoice = ex.altActions;
        decisionSource = decisionSource ? `${decisionSource}+search_exhausted` : "rule:search_exhausted";
        exhaustedNote = "（今の条件の物件は出し切った＝AIX【全力サポート】が主。新着が見つかっていれば2つ目の物件の AIX）";
      }
      }
    }
    const searchChoice0 = searchResultAltActions({ finalAix: finalAix ?? null, pickupReady: pickupReadyForChoice, postApply: isPostApplyStatus(convStatus), altActions: altForChoice });
    // 2026-11-27 作業員L（#818・案 A・SEARCH_CHOICE_TWO_MODE_SPLIT・既定 off・段階で読む）: 2択の形の番も、ブレインが候補にしていなければ規則の全力サポートを外す（左右の形と同じ・竹内さんの 10/13 の決め B）
    const twoModeSplitOn = isTwoChoiceMode && searchChoice0.added ? await (async () => { try { return await (await import("@/app/lib/rollout")).stageOnNow("SEARCH_CHOICE_TWO_MODE_SPLIT", conversationId); } catch { return false; } })() : false;
    const twoModeFix = (await import("@/app/lib/search-result-choice")).twoModeChoiceAlts({ on: twoModeSplitOn, twoChoiceMode: isTwoChoiceMode, added: searchChoice0.added, zenCandidate, before: altForChoice, after: searchChoice0.altActions });
    if (twoModeFix.removed) { materialMarks.search_choice_two_mode = 1; console.log(JSON.stringify({ tag: "brain:search-choice-two-mode", conversationId, aix: finalAix ?? null })); }
    const searchChoice = twoModeFix.removed ? { altActions: twoModeFix.altActions, added: false } : searchChoice0;
    // 左右の形の番（ブレインの一手が物件を探す番）のメモは決め打ちしない言い方にそろえる（search-result-split）
    const splitTurn = searchSplitServerEnabled() && !isTwoChoiceMode && isSearchSplitTurn({ brainAction: finalAix ?? null });
    // 左右の形の番で、ブレインが全力サポートを候補にしていない（新規など）時は、規則（search-result-choice の2択）が足した全力サポートを外す（右を出さない）
    // 10/15: ブレインが候補にした番は右を必ず出す（出し切りの印・売上サポの候補・お礼の番に関係なく・splitFinalAlts・ZENRYOKU_CANDIDATE_EXIT=off で旧）
    const splitAlts = splitFinalAlts({ splitTurn, zenryokuCandidate: zenCandidate, finalAix: finalAix ?? null, altActions: searchChoice.altActions, postApply: isPostApplyStatus(convStatus) });
    const finalAlts = splitAlts.altActions;
    if (splitTurn) console.log(JSON.stringify({ tag: "brain:search-split-right", conversationId, aix: finalAix ?? null, candidate: zenCandidate, right: zenryokuShown({ brainAction: finalAix ?? null, altActions: finalAlts }), added: splitAlts.added }));
    if (searchChoice.added) console.log(JSON.stringify({ tag: "brain:search-result-choice", conversationId, aix: finalAix, alts: searchChoice.altActions }));

    markDemotedFamilies(materialMarks, demotedOverrides); if (demotedOverrides.length) console.log(JSON.stringify({ tag: "brain:override-demoted", conversationId, final: finalAix ?? null, demoted: compactDemoted(demotedOverrides) }));
    // 2026-10-23 優先順位の段（BRAIN_PRIORITY_STEP=on の時だけ）: ブレインの priorities を整え、お客様の依頼が抜けていないか確かめ（抜けは足す）、最終の AIX とそろえる
    let priorityItems: import("@/app/lib/brain-priority").PriorityItem[] | undefined;
    let priorityRec: PriorityStepRecord | undefined;
    if (BRAIN_PRIORITY_STEP_ON) {
      const normAix = (k: string | null) => normalizeAixActionKey(k) ?? k;
      const items0 = normalizePriorities((parsed as { priorities?: unknown }).priorities, normAix);
      const tcAsks = normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract)?.asks ?? [];
      const asksForCov = tcAsks.length ? tcAsks.map((a) => ({ quote: String(a.quote ?? ""), route: String(a.route ?? "reply"), aix: a.aix ? normAix(String(a.aix)) : null }))
        : customerQuestions.map((q) => ({ quote: q, route: "reply" }));
      const cov = ensureAsksCovered(items0, asksForCov);
      const rec = reconcilePrioritiesWithAix(cov.items, finalAix ?? null, { ackOnly: !asksForCov.some((a) => a.quote.trim()) });
      priorityItems = rec.items;
      // 2026-11-10 作業員1（型2・q374）: 手続きの一般の問いで返信に決めた番は、その問いの項目の confirm を answer_now に（PROCEDURE_GENERAL_ASK_REPLY・11/11 既定 on・止める =off・procedure-ask-align.ts）
      const procAlign = alignProcedurePriorities(priorityItems, { on: procedureGeneralAskReplyOn(), replyTurn: procedureDecision === "reply" && !finalAix && !twoStage });
      if (procAlign.changed && procAlign.items) { priorityItems = procAlign.items; console.log(JSON.stringify({ tag: "brain:procedure-ask-align", conversationId, part: "priorities", changed: procAlign.changed })); }
      priorityRec = priorityRecord(priorityItems, cov, rec, priorityPulled);
      console.log(JSON.stringify({ tag: "brain:priority", conversationId, raw: items0.length, ...priorityRec, pulled: undefined }));
      if (BRAIN_MESSAGE_PLAN_ON) {
        const mp = alignPlanWithPriorities(normalizeMessagePlan((parsed as { message_plan?: unknown }).message_plan), priorityItems);
        console.log(JSON.stringify({ tag: "brain:message-plan", conversationId, has: !!mp, bg: mp?.background ?? null, parts: mp?.parts.map((p) => `${p.rank}:${p.include}/${p.who}/${p.when}${p.omitReason ? `/${p.omitReason}` : ""}`) ?? [], msgs: mp?.messages.map((m) => `${m.no}:${m.who}${m.aix ? `:${m.aix}` : ""}[${m.ranks.join(",")}]`) ?? [], items: priorityItems.map((p) => `${p.rank}:${p.handling}:${p.item}`) }));
      }
    }
    // 2026-10-28 TWO_CHOICE_PROMISE_OR_NOW（two-choice.ts）: 同じ種類の「約束の返信／その場の AIX」を2択で出す（確認・見積・ピックアップ）
    let promiseOrNow = twoChoicePromiseOrNowOn() ? resolvePromiseOrNow({
      finalAix: replyMode === "aix" ? finalAix ?? null : null, twoStageKind: twoStage?.kind ?? null, decisionSource,
      customerText: unrepliedTurn.text || lastCustomerMsg?.text || "", firstContact: /^guard:first_contact/.test(String(decisionSource ?? "")) || !!(parsed as { first_contact_pickup?: unknown }).first_contact_pickup,
      postApply: isPostApplyStatus(convStatus), alreadyTwo: isTwoChoiceMode, nowSide: twoChoiceNowSideOn(),
    }) : null;
    if (promiseOrNow) console.log(JSON.stringify({ tag: "brain:two-choice-promise-or-now", conversationId, reason: promiseOrNow.reason, aix: promiseOrNow.aix }));
    // 2026-11-05 TWO_CHOICE_NARROW（KB 56b662a4）: 確認（持ち込み）だけ2択に残して先の側＝約束の返信。見積は AIX 見積書で決め切る・ピックアップはそのまま
    let twoChoicePreferred: "reply" | "aix" | undefined;
    // 2026-11-05 遅れの転機（TURN_ELAPSED_TWO_CHOICE）: 確認・見積の2択の先の側を経過時間と確かめの準備で決める（2択を作る所の直前・決め直しはしない）
    if (promiseOrNow && turnElapsedOn() && (promiseOrNow.kind === "check" || promiseOrNow.kind === "estimate")) twoChoicePreferred = elapsedPreferredSide(turnElapsedNow);
    if (promiseOrNow && twoChoiceNarrowOn()) {
      const nv = narrowPromiseOrNow(promiseOrNow, customerAckAfter || (!unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? "")), { decisionSource, estimatePromiseOpen: brainLedger.facts.estimatePromisedUnfulfilled }); // 2026-12-12 作業員R2（#598・BROUGHT_ESTIMATE_KEEP_PROMISE 既定 off）: 持ち込みの見積の約束は見積書で決め切らない
      console.log(JSON.stringify({ tag: "brain:two-choice-narrow", conversationId, promiseOrNow: promiseOrNow.reason, keep: nv.keep, ...(nv.keep ? { preferred: nv.preferred } : { decide: nv.decide }) }));
      if (nv.keep) twoChoicePreferred = twoChoicePreferred ?? nv.preferred;
      else {
        // 2026-11-12 作業員7（TWO_CHOICE_NARROW_ESTIMATE_SOLE・既定 off）: 見積以外の約束（空き・探す・設備）もある番は見積書で決め切らない（約束のまま・q077）
        const narrowEstimateBlocked = nv.decide === "aix_estimate" && narrowEstimateSoleOn() && hasNonCostPromise(((normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract)?.asks ?? []) as Array<{ route?: unknown; about?: unknown }>));
        if (narrowEstimateBlocked) console.log(JSON.stringify({ tag: "brain:two-choice-narrow-estimate-blocked", conversationId }));
        if (nv.decide === "aix_estimate" && !narrowEstimateBlocked) { finalAix = "estimate_sheet"; replyMode = "aix"; twoStage = null; decisionSource = `${decisionSource ?? "llm"}+two_choice_narrow(estimate)`; }
        // 2026-11-13 作業員16（TWO_CHOICE_NARROW_CHECK_PROMISE・既定 off・KB 0f475703）: 持ち込みの未確認の確認の約束は2択にせず 2段:check のまま（道は変えない・印だけ）
        if (nv.decide === "keep_final" && (promiseOrNow.kind === "check" || promiseOrNow.kind === "estimate") && promiseOrNow.side === "promise") decisionSource = `${decisionSource ?? "llm"}+two_choice_narrow(${promiseOrNow.kind === "check" ? "check_promise" : "brought_estimate_promise"})`;
        promiseOrNow = null;
      }
    }
    // 2026-10-29 AIX の統括（KB P1 03d2bdd2・aix-commander.ts）: ブレインが AIX と決めた番だけ、候補の担当の札を比べてボタン×ピッカーを1つ選ぶ。
    //   既定 off／shadow＝記録だけ／on＝選んだ鍵に替える。差し戻し（promise・reply）は書き換えず記録だけ（LINE の統括の読み直しは作業員2の入口）。
    //   同じ連投の別の要件（also）は2つ目の AIX に並べる（1通に詰めない）。別の LLM の呼び出し＝ブレインのプロンプトとキャッシュは変えない
    // 2026-11-30 作業員A（統括役の決め・訴求の持つ→使う）: our_send_uptake の取り出しを AIX の統括の前へ移した（同じ値・プロンプトとキャッシュは変えない）
    const uptakeParsed: OurSendUptakeRow[] | null = BRAIN_OUR_SEND_UPTAKE_ON ? normalizeOurSendUptake((parsed as { our_send_uptake?: unknown }).our_send_uptake) : null;
    let aixDesk: NonNullable<SuggestedAixMeta>["aix_desk"] | undefined;
    // 2026-11-03 竹内さんの決定（統括を束ねる6つの型・2「1つの正」）: AIX の統括の答えは提案。LINE の統括の決定を黙って書き換えない。
    //   on でも書き換えず、ブレインと違う答え（changed・also・差し戻し）を recheck に載せる＝読み直しの口（作業員2）が1回だけ決め直す
    const deskMode = aixDeskCommandMode();
    // 2026-11-04 帳面の AIX の分（物件・約束・済み・内覧＝conductor-meta.materialFor("aix_desk")）。段が開いた番だけ・伏せてから渡す
    const deskLedgerBlock = factFeedOn ? (() => { const f = materialFor("aix_desk", factsForConductor); return f.length ? maskBrain(factLedgerBlock(f as unknown as Parameters<typeof factLedgerBlock>[0], Date.now())) : ""; })() : "";
    if (deskMode !== "off" && replyMode === "aix" && finalAix && !isPostApplyStatus(convStatus) && conversationId) {
      try {
        const { runAixCommander } = await import("@/app/lib/aix-commander-server");
        const msgsDesk = [...typedMessages].reverse().slice(-10);
        const lastStaff = msgsDesk.map((m) => m.sender !== "customer").lastIndexOf(true);
        const conv = msgsDesk.map((m, i) => `${m.sender === "customer" && i > lastStaff ? "★" : ""}${m.sender === "customer" ? "お客様" : "こちら"}: ${maskBrain(String(m.text ?? "")).replace(/\s+/g, " ").slice(0, 220)}`).join("\n");
        const brought = broughtThisTurnNames(unrepliedTurn.text ?? "");
        // 2026-11-30 作業員A（UPTAKE_TO_AIX_DESK・既定 off・段階で読む）: 直前のこちらの送信の受け取られ方を事実の1行で（どのボタンにせよ、は書かない）。印 uptake_desk
        let uptakeDeskLineNow = "";
        try { const ud = await import("@/app/lib/uptake-desk"); if (ud.uptakeToAixDeskOn()) { uptakeDeskLineNow = ud.uptakeDeskLine(uptakeParsed); if (uptakeDeskLineNow) materialMarks.uptake_desk = uptakeDeskLineNow.length; } } catch { /* 無ければ今まで通り */ }
        const sit = [customerState ? nowFulfillableLine({ rooms: customerState.properties, pickupReady: pickupReadyMaterial, nowMs: Date.now() }) : "", brought.length ? `今の番の持ち込み（まだ確認が要る）: ${brought.join("・")}` : "", uptakeDeskLineNow].filter(Boolean).join("／");
        const run = await runAixCommander(client, { conversationId, brainAction: finalAix, brainCheckPattern: checkKind?.check_pattern || null, altActions: finalAlts ?? [], conversation: conv, situationLine: maskBrain(sit), ledgerBlock: [ourSideBlockText, deskLedgerBlock].filter(Boolean).join("\n\n") /* 11/11 作業員4: CONDUCTOR_OUR_SIDE_BRAIN=on の時だけ先頭にこちら側の状態 */, scene: brainSceneRes?.scene ?? null });
        const pickBtn = run.pick ? actionOfKey(run.pick) : null;
        const changed = !!pickBtn && (pickBtn.action !== finalAix || (!!pickBtn.checkPattern && pickBtn.checkPattern !== (checkKind?.check_pattern || null)));
        // 2026-11-03 竹内さん「統括に6つ足す」②: 下の役（AIX の統括）の答えを確かな事実と照らす。合わなければ差し戻し（読み直しの口・記録は digest.ad.cf）
        const nfD = customerState ? nowFulfillableOf({ rooms: customerState.properties, pickupReady: pickupReadyMaterial, nowMs: Date.now() }) : null;
        const conflict = run.pick ? deskFactConflict(run.pick, { sentProperties: brainLedger.facts.propertiesSentCount ?? 0, needCheck: !!nfD?.needCheck.length || brought.length > 0, confirmed: !!nfD?.confirmed.length, viewingStage: brainLedger.facts.viewingFlow?.stage ?? null }) : null;
        aixDesk = { mode: deskMode, brain: run.brainKey, cands: run.cands, pick: run.pick, also: run.also, sb: run.sendBack, why: run.why.slice(0, 120), changed, ...(conflict ? { cf: conflict } : {}), ...(run.skip ? { skip: run.skip } : {}) };
        if (deskMode === "on" && run.ran && (changed || run.also.length || run.sendBack)) aixDesk = { ...aixDesk, recheck: true };
        if (aixDesk.recheck) materialMarks.aix_desk_recheck = 1; // 2026-12-01 作業員A（built_off の書き手の段の分け (B)・統括役の決め③・印だけ）（on で読み直しの口へ回した番）
        console.log(JSON.stringify({ tag: "brain:aix-desk", conversationId, brainAix: finalAix, ...aixDesk, ms: run.ms }));
      } catch (e) {
        console.warn(JSON.stringify({ tag: "brain:aix-desk", conversationId, error: (e instanceof Error ? e.message : String(e)).slice(0, 160) }));
      }
    }
    // 2026-11-03 逆向きの相談（竹内さん「AIX かもってなったら AIX のブレインに相談」・aix-commander.ts）: ブレインが返信と決めかけた番で、きっかけがある時だけ AIX の統括に聞く。
    //   既定 off／shadow＝答えを記録だけ（digest.ac）／on＝記録＋読み直しの口へ渡す材料（作業員2の opts.recheck が入るまでは記録と同じ）。答えでこの番を書き換えない
    let aixConsult: NonNullable<SuggestedAixMeta>["aix_consult"] | undefined;
    const consultMode = aixDeskConsultMode();
    if (consultMode !== "off" && replyMode !== "aix" && !finalAix && !isPostApplyStatus(convStatus) && conversationId && typedMessages[0]?.sender === "customer") {
      try {
        const tcAsks = normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract)?.asks ?? [];
        // 11/03 No.21: お礼の番の前向きな一言（ブレインの decisions_1103 に n21）→ 申込への AIX を相談の候補に（AIX_DESK_ACK_APPLY 既定 off）
        //   材料を渡した事実は meta.decisions_1103（作業員2）＝作業員2が decisions1103 を作った所で noteDecisions1103(conversationId, decisions1103) を呼ぶ（この番の分を受け取る）
        const { aixDeskAckApplyOn, hasAckPositiveApply, takeDecisions1103, ACK_APPLY_BUTTON } = await import("@/app/lib/aix-commander");
        const ackApply = aixDeskAckApplyOn() && hasAckPositiveApply({ decisions_1103: takeDecisions1103(conversationId) });
        const triggers = consultTriggers({ contractAsksAixOrPromise: tcAsks.some((a) => a.route === "aix" || a.route === "promise"), sceneUncertain: brainSceneUncertain, noGround: false, turnText: unrepliedTurn.text ?? "", ackPositiveApply: ackApply });
        // 2026-12-01 作業員A（AIX の連携の地図の土台①・AIX_DESK_REVIEW_REPLY 既定 off）: 入口の統括が AIX と読んだ番・入口の読みが無い番も相談のきっかけに（記録だけ・道は変えない）。印 aix_desk_review
        try { const ac = await import("@/app/lib/aix-commander"); if (ac.aixDeskReviewReplyOn()) { const rv = ac.reviewReplyTriggers((await intakeDoneGet())?.answer ?? null); for (const x of rv) if (!triggers.includes(x)) triggers.push(x); if (rv.length) materialMarks.aix_desk_review = 1; } } catch { /* 印だけ */ }
        if (triggers.length) {
          const { runAixConsult } = await import("@/app/lib/aix-commander-server");
          const { catalogSceneButtons } = await import("@/app/lib/aix-catalog");
          const msgsC = [...typedMessages].reverse().slice(-10);
          const lastStaffC = msgsC.map((m) => m.sender !== "customer").lastIndexOf(true);
          const convC = msgsC.map((m, i) => `${m.sender === "customer" && i > lastStaffC ? "★" : ""}${m.sender === "customer" ? "お客様" : "こちら"}: ${maskBrain(String(m.text ?? "")).replace(/\s+/g, " ").slice(0, 220)}`).join("\n");
          const broughtC = broughtThisTurnNames(unrepliedTurn.text ?? "");
          const sitC = [customerState ? nowFulfillableLine({ rooms: customerState.properties, pickupReady: pickupReadyMaterial, nowMs: Date.now() }) : "", broughtC.length ? `今の番の持ち込み（まだ確認が要る）: ${broughtC.join("・")}` : ""].filter(Boolean).join("／");
          const sceneNowC = brainSceneRes?.scene ?? resolveReplyScene({ customerText: unrepliedTurn.text ?? "" }).scene;
          const sceneButtons = [...(ackApply ? [ACK_APPLY_BUTTON] : []), ...(sceneNowC ? catalogSceneButtons(sceneNowC) : []).filter((b) => !(ackApply && b === ACK_APPLY_BUTTON))];
          const run = await runAixConsult(client, { conversationId, sceneButtons, conversation: convC, situationLine: maskBrain(sitC), ledgerBlock: deskLedgerBlock });
          aixConsult = { mode: consultMode, why: triggers, answer: run.answer, key: run.key, note: run.why.slice(0, 120), cands: run.cands, ...(run.skip ? { skip: run.skip } : {}) };
          console.log(JSON.stringify({ tag: "brain:aix-consult", conversationId, ...aixConsult, ms: run.ms }));
        }
      } catch (e) { console.warn(JSON.stringify({ tag: "brain:aix-consult", conversationId, error: (e instanceof Error ? e.message : String(e)).slice(0, 160) })); }
    }
    // 2026-11-12 作業員16（案1・BRAIN_NOW_LATER_FIRST=on の時だけ）: 今の番と後の番を分ける欄を読む（記録だけ・aix/turn_contract は決め直さない＝P0 9eb6aa9c・0dbfbc97 ②）
    const nowLaterParsed: NowVsLater | null = BRAIN_NOW_LATER_ON ? normalizeNowVsLater((parsed as { now_vs_later?: unknown }).now_vs_later) : null;
    // 2026-11-12 作業員16（案2）: 読みの候補・受け取られ方（記録だけ・決め直さない）
    const readCandParsed: ReadCandidates | null = BRAIN_READ_CANDIDATES_ON ? normalizeReadCandidates((parsed as { read_candidates?: unknown }).read_candidates) : BRAIN_READ_CANDIDATES_SHADOW ? normalizeReadCandidatesFull((parsed as { read_candidates?: unknown }).read_candidates) : null;
    // 選んだ読みの受け渡し（潜在の5段の なぜ・想定／設計図の主の行へ・記録だけ）
    const readHandoffRec = BRAIN_READ_CANDIDATES_SHADOW ? readingHandoff(readCandParsed as ReadCandidatesFull | null) : null;
    const latentFiveParsed: LatentFive | null = BRAIN_LATENT_FIVE_ON ? normalizeLatentFive((parsed as { latent_five?: unknown }).latent_five) : null;
    const latentFiveSubRec = BRAIN_LATENT_FIVE_ON ? ((c) => (c ? { id: c.sub.id, top: c.sub.top, factSource: c.sub.factSource ?? null, phraseKind: c.sub.phraseKind, from: c.from } : null))(latentRowCandidate({
      concernText: latentFiveParsed?.concern?.text ?? null, customerText: unrepliedTurn.text ?? "",
      mindsetTarget: ((parsed as { mindset?: { anxiety?: { target?: string } } }).mindset?.anxiety?.target) ?? null,
      ourSendText: readHandoffRec?.latentText ?? null,
    })) : null;
    // 2026-11-15 作業員K（統括役の決め・案①）: LATENT_FIVE が off でも、LATENT_SUBKINDS=on なら下の種類の候補を記録だけする（meta.latent_subkind_record・読む所は訴求の記録の why だけ）
    const latentSubkindRecordOnly = !BRAIN_LATENT_FIVE_ON && latentSubkindsOn() ? ((c) => (c ? { id: c.sub.id, top: c.sub.top, factSource: c.sub.factSource ?? null, phraseKind: c.sub.phraseKind, from: c.from } : null))(latentRowCandidate({
      concernText: null, customerText: unrepliedTurn.text ?? "",
      mindsetTarget: ((parsed as { mindset?: { anxiety?: { target?: string } } }).mindset?.anxiety?.target) ?? null,
      ourSendText: readHandoffRec?.latentText ?? null,
    })) : null;
    if (latentSubkindRecordOnly) console.log(JSON.stringify({ tag: "brain:latent-subkind-record", conversationId, sub: latentSubkindRecordOnly.id, from: latentSubkindRecordOnly.from }));
    if (BRAIN_LATENT_FIVE_ON) console.log(JSON.stringify({ tag: "brain:latent-five", conversationId, stages: latentFiveParsed ? Object.entries(latentFiveParsed).filter(([, v]) => v).map(([k]) => k) : [], sub: latentFiveSubRec?.id ?? null, from: latentFiveSubRec?.from ?? null }));
    // （uptakeParsed は AIX の統括の前で取り出した＝同じ値・2026-11-30 作業員A）
    if (BRAIN_READ_CANDIDATES_SHADOW) console.log(JSON.stringify({ tag: "brain:read-candidates-shadow", conversationId, rc: readCandidatesDigest(readCandParsed), reading: readHandoffRec?.reading ?? null, why: readHandoffRec?.whyKind ?? null }));
    if (BRAIN_READ_CANDIDATES_ON || BRAIN_OUR_SEND_UPTAKE_ON) console.log(JSON.stringify({ tag: "brain:read-uptake", conversationId, rc: readCandidatesDigest(readCandParsed), reading: chosenReading(readCandParsed), up: ourSendUptakeDigest(uptakeParsed), finalAix: finalAix ?? null }));
    if (BRAIN_NOW_LATER_ON) {
      const tcRoutes = (normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract)?.asks ?? []).map((a) => (a as { route?: string | null }).route ?? null);
      console.log(JSON.stringify({ tag: "brain:now-later", conversationId, nl: nowLaterDigest(nowLaterParsed), aixNow: aixNowOf(nowLaterParsed, finalAix) ?? null, finalAix: finalAix ?? null, conflicts: nowLaterConflicts(nowLaterParsed, { finalAix, contractRoutes: tcRoutes }) }));
    }
    // 2026-11-27 作業員A（統括役の頼み・受け持ち表の土台の穴①②・AFTER_DECISION_RECORDS=on の時だけ・既定 off）: 判断の後に決まった計算で作る記録（ブレインの出力の欄にはしない）。
    //   入居の期限に向いた一手か（1語）・この場面で次に来やすい通の種類の上位2つ（#804 の分かれ道の表）→ meta.after_records → digest.mif・digest.nl
    // 2026-11-27 作業員A（#823 ①・竹内さん 11/27「ブレインと連携したらさらに試験の費用節約して質上げれないのか」・SHADOW_REACH=on の時だけ・既定 off）: 影の届き。
    //   ブレインの LLM の後で、既定 off の部品の1行を今の番の値だけで組み、届いたか（字数）を記録する。プロンプト・材料・印には書かない（LLM の後なので届かない）。
    //   部品ごとに try・全体の上限 50ms（runShadowReach）。失敗しても返す物と判断は変えない
    let shadowReachRec: import("@/app/lib/shadow-reach").ShadowReachRecord | null = null;
    try {
      const sr = await import("@/app/lib/shadow-reach");
      if (sr.shadowReachOn()) shadowReachRec = await sr.runShadowReach({
        loc: shadowLoc, since: customerState?.since ?? null, ledgerMessages: (brainLedgerInput.messages ?? []) as never, recentAixRows: (brainLedgerInput.recentAixRows ?? []) as never,
        viewingHistory: viewingHistoryRows as never, lineTasks: (brainLedgerInput.lineTasks ?? []) as never, ledgerFacts: brainLedger.facts as never,
        unrepliedText: unrepliedTurn.text ?? "", unrepliedHasImage: !!unrepliedTurn.hasImage, scene: brainSceneRes?.scene ?? null, pickupReady: pickupReadyMaterial,
        typedMessages: typedMessages as never, aixLogs: aixLogs as never,
        prevMindset: ((opts?.prevMeta as { customer_mindset?: { state?: string | null } | null } | null | undefined)?.customer_mindset?.state) ?? null,
        turnAtMs: typedMessages[0]?.created_at ? Date.parse(typedMessages[0].created_at) + 1 : Date.now(),
      });
    } catch (e) { console.warn("[brain-core] shadow-reach skipped:", e instanceof Error ? e.message : String(e)); }
    let afterRecords: import("@/app/lib/after-decision-records").AfterRecords | null = null;
    try {
      const adr = await import("@/app/lib/after-decision-records");
      if (adr.afterDecisionRecordsOn()) {
        const mvA = resolveConditionMoveIn(pc?.move_in_time ?? null, { nowIso: new Date().toISOString() });
        const stA = applyRouteLocRec ? (applyRouteLocRec.branch ? `分:${applyRouteLocRec.branch}` : applyRouteLocRec.node) : null;
        const subA = (() => { try { return matchSubstateOf(unrepliedTurn.text ?? "")?.id ?? null; } catch { return null; } })();
        afterRecords = adr.buildAfterRecords({ moveInYmd: mvA.kind === "future" ? ymdStrOf(mvA.start.ymd) : null, todayYmd: new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10), finalAix: finalAix ?? null, station: stA, sub: subA });
      }
    } catch (e) { console.warn("[brain-core] after-records skipped:", e instanceof Error ? e.message : String(e)); }
    // 2026-11-27 作業員A（台帳 #827・統括役の条件①）: AIX ボタンの文作りに渡す材料の要約を、判断の後に決まった計算で meta に残す（ブレインの出力の欄ではない・プロンプトは変えない）
    let aixReadSrc: import("@/app/lib/aix-brain-read-card").AixReadSrc | null = null;
    try {
      const arc = await import("@/app/lib/aix-brain-read-card");
      if (arc.aixBrainReadCardOn()) aixReadSrc = arc.aixReadSrcOf({ blocks: materialBlocks, holdSoftNext: holdSoftNextText, aims: (await import("@/app/lib/turn-aims-after")).turnAimsForAixCard(unrepliedTurn.text ?? "") });
    } catch (e) { console.warn("[brain-core] aix-read-src skipped:", e instanceof Error ? e.message : String(e)); }
    if ((process.env.BRAIN_OPENER_SCHEMA ?? "").toLowerCase() === "on" && normalizeBrainOpener(parsed.reply_opener)) materialMarks.opener_schema = 1; // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）（欄に答えた番）
    return {
      action: finalAix ?? "",
      parallel_search: parallelOut.parallel,
      note: splitTurn ? `${staffNote}${searchSplitNote({ brainAction: finalAix ?? null, altActions: finalAlts })}${exhaustedNote === SEARCH_SPLIT_EXHAUSTED_NOTE && zenryokuShown({ brainAction: finalAix ?? null, altActions: finalAlts }) ? exhaustedNote : ""}` : `${searchChoice.added ? `${staffNote}${SEARCH_RESULT_CHOICE_NOTE}` : staffNote}${exhaustedNote}`,
      // 2026-09-27: 持ち込み物件の募集状況が先（availabilityFirstKind）は check_pattern が空＝結果はスタッフが選ぶ → null で残す
      check_pattern: checkKind?.check_pattern || null,
      source,
      enforcement_level: enforcementLevel,
      closing_strategy: parsed.closing_strategy || undefined,
      // 2026-09-30: 決定論で返信に倒した・2択にした時は、LLM が別の AIX のつもりで入れたテンプレ・次の手順（「管理会社に確認」）を出さない
      // 2026-09-30 竹内「物件確認したと確認したがごっちゃになっている」: ボタンが「確認した（条件・交渉）」の時に
      //   LLM のテンプレ「物件確認した（募集状況）」を並べない（みこと「管理会社はどこ」の判断に付いていた）
      template_hint: procedureDecision || confirmTopicReply || rentIncludedReply || viewingDateAnswer ? undefined
        : checkKind?.ui_button === "確認した（条件・交渉）" && (templateHint ?? "").includes("物件確認した（募集状況）") ? undefined
        : templateHint,
      // 2026-10-13 竹内さん（ブレインの使い残し 1）: この AIX を送った直後の続きのテンプレ（/api/recommend-templates の Sonnet の代わり・post-aix-template-rec.ts）
      // 2026-11-07 送る物の並び（TWO_MESSAGE_SEQUENCE・既定 off）: ブレインの send_sequence を形だけ確かめて置く（1通だけ・形の崩れは置かない）
      // 2026-11-13 作業員7b（FIRST_HEARING_SEQUENCE・既定 off）: ブレインが AIX【条件ヒアリング】を選んだ番は 返信→AIX→フォームの案内（決まった文）の並び（send-sequence.ts hearingSendSequence）。書き手が書くのは1通目だけ
      ...(() => { const hs = hearingSendSequence(finalAix ?? null); return hs ? { send_sequence: hs, send_sequence_reply_count: writerReplyCountOf(hs) } : {}; })(),
      ...(sendSequenceOn() && !hearingSendSequence(finalAix ?? null) ? (() => { const seq = sanitizeSendSequence((parsed as { send_sequence?: unknown }).send_sequence, finalAix ?? null); return seq ? { send_sequence: seq, send_sequence_reply_count: replyCountOf(seq) } : {}; })() : {}),
      after_aix_template: procedureDecision || confirmTopicReply || rentIncludedReply || viewingDateAnswer || !finalAix ? undefined : sanitizeAfterAixTemplate(parsed.after_aix_template),
      next_steps: procedureDecision || confirmTopicReply || rentIncludedReply || viewingDateAnswer ? undefined
        : Array.isArray(parsed.next_steps) && parsed.next_steps.length > 0 ? parsed.next_steps : undefined,
      reply_mode: replyMode,
      two_choice_mode: isTwoChoiceMode || !!promiseOrNow || undefined,
      reply_direction_label: promiseOrNow ? promiseOrNow.label : replyDirectionLabel,
      // 2026-10-28 約束の側から出した2択は action が空＝画面の左のボタンはこの AIX（aix-button-view が cardMeta に写す）
      two_choice_aix: promiseOrNow && !finalAix ? promiseOrNow.aix : undefined,
      two_choice_check_pattern: promiseOrNow && !finalAix ? promiseOrNow.checkPattern ?? undefined : undefined,
      last_turn_review: lastTurnReviewDigest(lastTurnReview) ?? undefined,
      customer_stage_now: customerState?.stage ?? undefined,
      // 2026-10-29 材料の自己申告（記録だけ）・読めなかった材料（ログだけだったのを digest にも残す＝毎週数える）
      material_read_misses: materialMisses.length ? [...new Set(materialMisses)] : undefined,
      material_missing: brainMaterialSelfReportOn() ? normalizeMaterialMissing((parsed as { material_missing?: unknown }).material_missing) ?? undefined : undefined,
      // 2026-11-13 作業員22（統括役 案3）: ブレインが材料に無かったと言った物が、渡した材料の文・送れる候補に実はあったか（MATERIAL_ON_HAND=shadow・既定 off・記録だけ）
      material_on_hand: await (async () => { try { const oh = await import("@/app/lib/material-on-hand"); if (oh.materialOnHandMode() === "off") return undefined; const mm = normalizeMaterialMissing((parsed as { material_missing?: unknown }).material_missing) ?? []; if (!mm.length) return undefined; const text = (userContent as Array<{ type: string; text?: string }>).filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n"); return oh.markOnHand(mm, text, pickupReadyMaterial); } catch { return undefined; } })(),
      // 2026-11-12 作業員1（竹内さん「何が何で何なのか把握できるように」）: 材料の抜けの台帳（記録だけ・道は変えない・MATERIAL_GAP_LEDGER=shadow）
      // 2026-11-13 作業員1（G1 親 680）: 分からない事を帳面の6つ（電話・内覧の場・管理会社の結果・会社の事実・物件の資料・こちら側）×入口で取りに行く／スタッフしか知らない（AIX）で記録（MATERIAL_GAP_BOOKS=shadow）
      material_books: materialGapBooksMode() === "shadow" ? materialBooksDigest(normalizeMaterialMissing((parsed as { material_missing?: unknown }).material_missing) ?? []) : undefined,
      material_gaps: materialGapLedgerMode() === "shadow" ?materialGapsDigest(normalizeMaterialMissing((parsed as { material_missing?: unknown }).material_missing) ?? [], [...new Set(materialMisses)]) : undefined,
      // 2026-10-28 その場の側の2択（TWO_CHOICE_NOW_SIDE）: 右の返信を押した時の約束の種類と指定（画面が replyHint に渡す・採点は 2段:<種類> も道に数える）
      two_choice_reply_kind: promiseOrNow?.side === "now" ? promiseOrNow.kind : undefined,
      two_choice_reply_hint: promiseOrNow?.side === "now" ? promiseOrNow.replyHint ?? undefined : undefined,
      two_choice_preferred: twoChoicePreferred,
      // 2026-10-15 監査の残り #9: ブレインが決めた書き出し（旧は LLM に決めさせて meta に写さず捨てていた）。BRAIN_OPENER_META=off で旧
      reply_opener: brainOpenerMetaEnabled() ? normalizeBrainOpener(parsed.reply_opener) ?? undefined : undefined,
      // 2026-09-15 竹内（朱莉事例）: 2つ目の AIX（画面のブレインのカードに並べて出す）。連絡待ちの時は物件ピックアップ＋物件オススメ
      // 2026-09-17 慶次事例: 探し続ける約束の後も同じ2つ（物件ピックアップ＋物件オススメ）を並べる
      // 2026-09-26 段3: 並行で探す時は物件ピックアップも並べる（parallelOut に畳んだ）
      alt_actions: finalAlts,
      aix_desk: aixDesk,
      aix_consult: aixConsult,
      // 読み直しの口へ（呼ぶのは analyzeAndSaveBrainMeta の1回目の後・作業員2・1番につき1回）
      aix_recheck: recheckFromDesk(aixDesk ? { ...aixDesk, conflict: aixDesk.cf ?? null } : null) ?? recheckFromConsult(aixConsult ?? null) ?? undefined,
      // Chrome拡張フィードバックループ: 検索フォーム自動入力用の構造化パラメータ（TODO(P2)対応）
      property_search_params: pc ? {
        area: pc.desired_area ?? null,
        floor_plan: pc.floor_plan ?? null,
        rent_max: pc.rent_max ?? null,
        walk_minutes: pc.walk_minutes ?? null,
        move_in_time: pc.move_in_time ?? null,
        preferences: pc.preferences ?? null,
        ng_points: pc.ng_points ?? null,
        ng_properties: sentProps.map((s) => ({ property_name: s.property_name, room_no: s.room_no })),
        search_urgency: (() => {
          // propertySearchText（物件検索統括ブロック）の searchPriority と同一ロジックの★のみ版
          if ((pc.property_send_count ?? 0) >= 2) return "─";
          const lastSentIso = pc.last_property_sent_at ?? sentProps[0]?.sent_at ?? null;
          const daysSince = lastSentIso
            ? Math.floor((Date.now() - new Date(lastSentIso).getTime()) / 86_400_000)
            : null;
          if (daysSince === null || daysSince >= 7) return "★★★";
          if (daysSince >= 3) return "★★";
          return "★";
        })(),
      } : null,
      // 10/09 試験 q006 q007: 出し切りで全力サポートにした番は、方向も「新着待ち」に（ピックアップの約束のままだと依頼の答え方が食い違う）
      reply_direction: exhaustedConditionReply ? EXHAUSTED_CONDITION_DIRECTION : splitFromReply ? SEARCH_SPLIT_DIRECTION : exhaustedNote && exhaustedNote !== SEARCH_SPLIT_EXHAUSTED_NOTE ? "お客様の今の言葉（お詫び・新しいご希望）を受け、今の条件のお部屋は出し切ったので、そのご希望も含めて新着状況を随時確認し募集に出次第お送りする（AIX【全力サポート】の文）" : withAppealDirection(rentFirst.applied ? rentFirst.direction : replyDirection, appealTiming?.verdict ?? null),
      key_topics: rentFirst.applied ? rentFirst.keyTopics : keyTopics,
      avoid_topics: avoidTopics,
      urgency_appropriate: urgencyAppropriate,
      recommended_tone: recommendedTone,
      customer_questions: customerQuestions,
      // 2026-10-23 優先順位の段（BRAIN_PRIORITY_STEP=on の時だけ・書く役は turn-contract の本質の帯でこの順に書く）。記録は priority_step → digest.pr
      priorities: priorityItems,
      // 2026-10-28 1通の計画（BRAIN_MESSAGE_PLAN=on の時だけ）: 背景の意味・部品ごとの いつ／誰が／入れるか・通の割り振り（書く役は renderMessagePlanNote）
      message_plan: ((mp) => { if (mp) materialMarks.message_plan = 1; return mp; })( /* 2026-11-27 作業員A: 届きの印（BRAIN_MESSAGE_PLAN で計画が出た番） */ BRAIN_MESSAGE_PLAN_ON && priorityItems?.length ? (alignPlanWithPriorities(normalizeMessagePlan((parsed as { message_plan?: unknown }).message_plan, (k) => normalizeAixActionKey(k) ?? k), priorityItems) ?? undefined) : undefined),
      // 2026-11-03 need・次の数手の計画・材料の食い違い（どれも既定 off・記録だけ）。計画が出なかった番は前の計画をそのまま持ち越す（作り直しで揺れない）
      need: BRAIN_NEED_ON ? (normalizeNeed((parsed as { need?: unknown }).need) ?? undefined) : undefined,
      ...(BRAIN_PLAN_AHEAD_ON ? ((pa) => pa ? { plan_ahead: pa, plan_ahead_at: new Date().toISOString() } : prevPlanAhead ? { plan_ahead: prevPlanAhead, ...(prevPlanAheadAt ? { plan_ahead_at: prevPlanAheadAt } : {}) } : {})(normalizePlanAhead((parsed as { plan_ahead?: unknown }).plan_ahead)) : {}),
      material_conflicts: materialConflictsRec?.kinds.length ? [...materialConflictsRec.kinds] : undefined,
      material_clash: materialClashRec ?? undefined,
      cancel_wide_shadow: cancelWideShadow || undefined,
      // 2026-11-21 作業員L: 材料の1行を足した印（字数・数だけ・記録だけ）
      ...(intakeTimingRec ? { intake_timing: intakeTimingRec } : {}), // #749: 入口を始めた時刻・材料を組み終えた時刻・その時に答えが出ていたか（記録だけ）
      ...(materialPriorityRec ? { material_priority: materialPriorityRec } : {}), // 2026-11-26 作業員L（#747）: 選んだ「まず見る」の行・動かした行（記録だけ）
      // 2026-11-15 作業員L: 今の状況の記録の時系列の段（BRAIN_SITUATION_TIMELINE=on の時だけ・書き手・AIX・最終チェックが同じ物を読む元）
      situation_now: situationNowRec ?? (situationTimelineRec ? { timeline: { words: situationTimelineRec.words.map((w) => ({ word: w.word, said: new Date(w.saidAtMs).toISOString(), from: w.fromMs ? new Date(w.fromMs).toISOString() : null, to: w.toMs ? new Date(w.toMs).toISOString() : null, label: w.label })), viewings: situationTimelineRec.viewings.map((v) => ({ at: new Date(v.atMs).toISOString(), type: v.type, done: v.done })), promises: situationTimelineRec.promises.filter((p) => !p.done).map((p) => ({ at: new Date(p.atMs).toISOString(), type: p.type })) } } : undefined),
      // 2026-11-12 作業員7（BRAIN_TURN_AIMS・既定 off）: この番の目的・中期の狙い・仕込み・先読みの深さ（道を決めた後の書き終えた後のメモ・道は変えない）
      turn_aims: BRAIN_TURN_AIMS_ON ? (normalizeTurnAims((parsed as { turn_aims?: unknown }).turn_aims) ?? undefined) : undefined,
      // 2026-11-21 作業員M（台帳 #467・APPLY_ROUTE_RECORD=on の時だけ）: 地図の駅と、道を決めた後の状態の表の狙い（turn-aims-after と同じ純関数・記録だけ）。
      //   BRAIN_TURN_AIMS（ブレインの出力の欄）は道を引いたので off のまま（11/12）。ここは道の後の決まった計算＝お客様ごとの計画・指示書の中期の狙いの元
      //   substate: お客様の今の連投の言葉で当たる駅の中の細かい状態の id（道に関係なく・記録だけ・指示書の route の欄が読む・ROUTE_TO_BRIEF）
      ...(routeBackplanRec ? { route_backplan: routeBackplanRec } : {}),
      ...(afterRecords ? { after_records: afterRecords } : {}),
      ...(aixReadSrc ? { aix_read_src: aixReadSrc } : {}), // #827 AIX の札の材料（記録だけ）
      ...(shadowReachRec ? { shadow_reach: shadowReachRec } : {}), // 2026-11-27 作業員A: 影の届き（SHADOW_REACH） // 2026-11-27 作業員A: 判断の後の記録（AFTER_DECISION_RECORDS）
      ...(Object.keys(flowMarks).length ? { flow_marks: flowMarks } : {}),
      ...(applyRouteLocRec ? { apply_route: { ...applyRouteLocRec, substate: (() => { try { if (substateContextOn()) { const sc = substateInContext(unrepliedTurn.text ?? "", { estimateSent: !!brainLedger.facts.estimateSent, propertiesSent: (brainLedger.facts.propertiesSentCount ?? 0) > 0 }); if (sc.droppedBy) materialMarks.substate_context_dropped = 1; return sc.id; } return matchSubstateOf(unrepliedTurn.text ?? "")?.id ?? null; } catch { return null; } })() } } : {}),
      ...(applyRouteLocRec ? (() => { try { const route: "reply" | "aix" = String((parsed as { reply_mode?: unknown }).reply_mode ?? "") === "aix" && String((parsed as { action?: unknown }).action ?? "").trim() ? "aix" : "reply"; const aixToo = route === "aix" && aimsAfterAixTooNow; const ta = deriveTurnAimsAfter({ customerText: unrepliedTurn.text ?? "", route, aixToo, currentProperty: (parsed as { current_property?: unknown }).current_property }); if (ta && aixToo) materialMarks.aims_after_aix = 1; return ta ? { turn_aims_after: ta } : {}; } catch { return {}; } })() : {}),
      three_layer: BRAIN_THREE_LAYER_ON ? (normalizeThreeLayer((parsed as { three_layer?: unknown }).three_layer) ?? undefined) : undefined,
      main_point: BRAIN_MAIN_POINT_ON ? (normalizeMainPoint((parsed as { main_point?: unknown }).main_point, rentFirst.applied ? rentFirst.keyTopics : keyTopics) ?? undefined) : undefined,
      flow_signals: flowSignalsRec?.kinds.length ? [...flowSignalsRec.kinds] : undefined,
      // 2026-11-03 決定 No.15・17・19・21 の材料を渡した番（"n21"＝お礼の番で申込への AIX を候補にした・作業員1の AIX の統括が読む）
      decisions_1103: decisions1103.length ? decisions1103 : undefined,
      near_opinion: nearOpinionNote ?? undefined, near_opinion_end: nearOpinionNote === "timeout" ? (mpNearTrace.end ?? "unk") : undefined, near_opinion_line: await (async () => { try { return (await import("@/app/lib/near-opinion-line")).nearOpinionLineForMeta(mpNearTrace, nearOpinionNote); } catch { return undefined; } })(), // #1789: nop は変えない・空の番だけ先に終えた側（記録だけ・digest.noe）／#1793: 意見の番だけ読む側の1行（時間切れの後に遅れて書かれた物は入れない）
      // 2026-11-12 作業員4: OUR_SIDE_TO_COMPOSE=on（既定 off）の時だけ、こちら側の状態を文の材料として残す（判断の材料には足さない）
      our_side_note: await (async () => { try { const os = await import("@/app/lib/conductor-our-side"); if (!os.ourSideToComposeOn() || !typedMessages[0]) return undefined; const n = os.ourSideComposeNote({ msgs: typedMessages, aix: aixLogs.filter((a): a is AixLog & { aix_type: string } => !!a.aix_type), nowMs: Date.parse(typedMessages[0].created_at) }); return n ? maskBrain(n) : undefined; } catch { return undefined; } })(),
      conductor_meta: CONDUCTOR_META_MODE !== "off" ? ((nd) => withSearchPlan(withMaterials(buildConductorMeta({
        scene: resolveReplyScene({ customerText: unrepliedTurn.text ?? "", purpose: "count" }).scene, stage: customerState?.stage ?? null, // 2026-12-01 作業員A（REPLY_SCENE_R8=count の時の統括の数え）
        turnAt: typedMessages[0]?.sender === "customer" ? typedMessages[0].created_at : null,
        roles: candidateRoles({ ackOnly: !unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? ""), finalAction: finalAix ?? "reply", confidence: nd?.confidence ?? null, difficulty: nd?.difficulty ?? null, missing: nd?.missing ?? [] }),
        need: nd?.missing ?? [], prevMeta: (opts?.prevMeta ?? null) as unknown as Record<string, unknown> | null,
        openPromises: brainLedger.entries.filter((e) => e.status === "promised" && e.fulfilledBy == null).map((e) => String(e.kind)).slice(0, 3),
      }), factsForConductor), ["judge_examples", "knowledge"]))(normalizeNeed((parsed as { need?: unknown }).need)) : undefined,
      // 2026-11-04 入口の最初の読みの記録（shadow・最大4秒だけ待つ）→ digest.ci
      conductor_intake: intakeDoneGet() ? ((await intakeDoneGet()) ?? undefined) : undefined,
      // 2026-11-21 作業員L（CONDUCTOR_LESSONS）: 読んだ学びの id と、最終の一手（AIX の種類か返信）が同じ場面の学びで前に外した一手と同じ時の印（記録だけ・文も道も変えない）
      // 2026-11-23 作業員L（台帳 #659）: 期日超えの約束を統括の材料に渡した番の記録（digest の op・次の番のブレインは読まない）
      overdue_now: overdueNowRec ?? undefined,
      // 2026-12-10 作業員F（竹内さん「それでおねがい」）: 確認の札（open/in_hand/closed・要件・約束からの時間・電話の内容の頭）の記録だけ（check-tag.ts・札が無い番は残さない）
      check_tag: checkTagDigest(brainLedger.facts.checkTag),
      overdue_promises: overduePromisesUsed ? await (async () => { const co = await import("@/app/lib/conductor-overdue-promises"); return co.overduePromisesRecOf(overduePromisesUsed, finalAix ?? null) ?? undefined; })() : undefined,
      conductor_lessons: lessonsRec ? await (async () => { const cl = await import("@/app/lib/conductor-lessons"); return { mode: cl.conductorLessonsMode(), ids: (lessonsRec ?? []).map((r) => String(r.id).slice(0, 8)), mark: cl.sameMissMark(cl.brainActCodes({ reply_mode: finalAix ? "aix" : "auto_reply", action: finalAix ?? "" }), lessonsRec ?? []) }; })() : undefined,
      // 2026-11-05 作業員5（KB P0 575a7cd5）: 入口の統括の重点（表・背景・重点・理由・近い番）を meta.conductor_focus に（CONDUCTOR_FOCUS=shadow の時だけ・記録と深い読み直しの材料・判断は変えない）
      conductor_focus: intakeDoneGet() ? await (async () => { const { conductorFocusMode, conductorFocusMeta } = await import("@/app/lib/conductor-focus"); if (conductorFocusMode() === "off") return undefined; return (conductorFocusMeta((await intakeDoneGet())?.answer?.focus_read ?? null) ?? undefined) as { focus: string; why?: string | null } | undefined; })() : undefined,
      brain_depth: depthRec ?? undefined,
      // 2026-11-07 作業員5（弱い所 275・KB 4b0d868e ②④）: 番ごとのやる事の一覧と考える力の配分を記録だけ（CONDUCTOR_TODOS=on・既定 off）→ digest.td・digest.tb
      conductor_todos: ((ct) => { if (ct) materialMarks.conductor_todos = 1; return ct; })(await (async () => { const { conductorTodosOn, turnTodosRecord } = await import("@/app/lib/conductor-todos"); return conductorTodosOn() ? turnTodosRecord({ asks: (parsed as { turn_contract?: { asks?: unknown } }).turn_contract?.asks, finalAix: finalAix ?? null, need: normalizeNeed((parsed as { need?: unknown }).need) }) : undefined; })()), /* 2026-11-27 作業員A: 届きの印（CONDUCTOR_TODOS で記録を作った番） */
      conductor_roles: CONDUCTOR_HANDOFF_ON ? ((nd) => rolesDigest(candidateRoles({ ackOnly: !unrepliedTurn.hasImage && isAckOnlyTurn(unrepliedTurn.text ?? ""), stampOnly: /^\s*\[(?:スタンプ|画像)\]\s*$/.test(unrepliedTurn.text ?? ""), finalAction: finalAix ?? "reply", confidence: nd?.confidence ?? null, difficulty: nd?.difficulty ?? null, missing: nd?.missing ?? [] })))(normalizeNeed((parsed as { need?: unknown }).need)) : undefined,
      priority_step: priorityRec,
      // 2026-10-08 本質の仕様（turn-contract.ts）: 今の番の依頼ごとの答え方（返信／約束／AIX／触れない）・閉じる番か・言わない事・気持ち。返信の最上位の決まりになる
      // 10/09 調査の担当: 決定論の規則で finalAix を変えた時は本質も合わせる（AIX が外れて2段の約束になった項目は promise に・食い違いは記録）
      // 2026-10-13 P0: 確認事項の候補ごとの状態（済み／約束済み／まだ／取り下げ・どの手段で）。画面の帯・一覧のバッジがそのまま使う（request-ledger.applyBrainRequestStatus）
      request_status: requestCands.length ? (await import("@/app/lib/request-ledger")).normalizeBrainRequestStatus((parsed as { request_status?: unknown }).request_status, requestCands, requestStatusAt) ?? undefined : undefined,
      turn_contract: TURN_CONTRACT_BRAIN_ON ? (((tc0) => tc0 && openSearchQuote ? { ...tc0, open_search: openSearchQuote } : tc0)(exhaustContract(procedureAlignContract(reconcileTurnContractWithAix(normalizeBrainTurnContract((parsed as { turn_contract?: unknown }).turn_contract), finalAix ?? null, conversationId), procedureDecision === "reply" && !finalAix && !twoStage, conversationId), !!exhaustedNote && exhaustedNote !== SEARCH_SPLIT_EXHAUSTED_NOTE)) ?? undefined) : undefined,
      aix_llm: normalizeAixActionKey(parsed.aix) ?? undefined,
      // 2026-10-15 追加の調査（brain-deep-check）: かけた番だけ（記録・digest.dc）
      deep_check: deepCheckInfo ?? undefined,
      // 2026-10-22 慣れた事は速く・難しい事はじっくり（brain-fast-slow・BRAIN_FAST_SLOW=on の時だけ・記録・digest.fs）
      fast_slow: fastSlowRecord ?? undefined,
      // 10/09 試験の担当の案（承認済み）: LLM の最初の判断（決定論の規則で変わる前）。本番の見張りでも本質と最終を分けて数える
      llm_raw: { action: normalizeAixActionKey(parsed.aix) ?? null, reply_mode: typeof parsed.reply_mode === "string" ? parsed.reply_mode : null, dir: typeof parsed.reply_direction === "string" ? parsed.reply_direction.slice(0, 40) : null,
        // 2026-10-13 棚卸し B-6: LLM が出した current_property（ゲートの前・記録だけ）
        cp: rawCurrentProperty || null,
        // 2026-11-27 作業員A（#821・記録だけ）: LLM が出したピッカー（check_pattern・決まった規則の前）。digest.rp（ピッカーの書き換え）で数える
        cpat: typeof (parsed as { check_pattern?: unknown }).check_pattern === "string" ? String((parsed as { check_pattern?: unknown }).check_pattern).slice(0, 30) : null,
        // 2026-10-13 棚卸しの表 2: 生の本質の道の数（reconcile の前）。digest.tc は規則の後の値なので、2段の食い違いはこちらで数える
        tc: rawContractRouteDigest((parsed as { turn_contract?: unknown }).turn_contract),
        // 2026-10-14 返信か AIX かの材料の型（brain-route-type・記録だけ）
        rt: routeTypeNow,
        // 2026-10-15 作る人: ブレインが全力サポートを候補にしたか（zenryoku_candidate・出口で使われたかを数える。出していない番は null）
        zc: typeof (parsed as { zenryoku_candidate?: unknown }).zenryoku_candidate === "boolean" ? (parsed as { zenryoku_candidate: boolean }).zenryoku_candidate : null },
      repeated_concern: repeatedConcern,
      current_property: currentProperty,
      // 2026-10-13 当たり率の直し（区切り5）: 今の番の物件の並び（ブレインの物件を先・台帳の ▶ を後ろ）。LLM の出力は変えない。戻す CURRENT_PROPERTIES=off
      // 2026-12-02 作業員A（ESTIMATE_MULTI_PROPS・既定 off・C の estimate-mixup-1202 の A 型・竹内さんの確認⑤）: 複数の物件の見積を頼まれた番は、頼まれたまとまりを先頭に並べる（current_property は変えない）
      current_properties: (await import("@/app/lib/estimate-multi-props")).currentPropertiesWithMulti(currentPropertiesOf(currentProperty, propertyThreadNoteText), { isCustomerTurn: typedMessages[0]?.sender === "customer", turnText: unrepliedTurn.text ?? "", turnAtIso: typedMessages[0]?.created_at, sent: sentProps, ledgerEntries: brainLedger.entries as never }, markSink, conversationId),
      condition_change_type: conditionChangeType,
      condition_change_scope: conditionChangeType ? normalizeBrainScope(parsed.condition_change_scope) : null,
      condition_change_items: condScopeItemsOf(parsed, conditionChangeType), // 2026-12-09 作業員E ④（BRAIN_COND_SCOPE_FIRST 既定 off＝undefined）
      route_fit: (await import("@/app/lib/brain-route-answer")).brainRouteAnswerOf(parsed, flowMarks, materialMarks), // 2026-12-31 4時台 作業員W1（#2003 L2 の4段目・BRAIN_ROUTE_FIT 既定 off＝undefined＝meta に出ない）: 判断する道の答えの欄（値を入れるだけ・形の確かめと印は brain-route-answer）
      hesitancy_pattern: hesitancyPattern,
      future_timeline: futureTimeline,
      checkpoint_stage: checkpointStage,
      checkpoint_stage_llm: stageCorrection.source === "customer_state" ? (llmCheckpointStage ?? "null") : undefined,
      customer_intent: customerIntentFinal,
      latent_intent: latentIntent,
      // 2026-11-11 作業員14（KB 5cb0dd4c・P0 ecd7b961 の子）: お客様の一通の対象×意図×気持ち×直前の誘導への答え（TURN_READ=on の時だけ出させる・記録は digest.tr）
      turn_read: turnReadMode() === "on" ? (normalizeTurnRead((parsed as { turn_read?: unknown }).turn_read) ?? undefined) : undefined,
      // 2026-11-11 作業員14（KB ee7ddf07）: 組み合わせた理解（主・従）。TURN_READ=on かつ TURN_READ_FOCUS=on の時だけ（記録は digest.tf）
      turn_focus: turnReadFocusOn() ? (normalizeTurnFocus((parsed as { turn_focus?: unknown }).turn_focus) ?? undefined) : undefined,
      // 2026-11-11 作業員14（弱い所 578）: 1通の中の話題ごとの読み。TURN_READ=on かつ TURN_READ_TOPICS=on の時だけ（記録は digest.tt）
      turn_topics: turnReadTopicsOn() ? (normalizeTurnTopics((parsed as { turn_topics?: unknown }).turn_topics) ?? undefined) : undefined,
      // 2026-11-12 作業員10（案A・BRAIN_SEVEN_FIELDS=on の時だけ）: 竹内さんの7つの欄・潜在の4欄を本番の番で（文の統括の設計図が読む・判断は変えない）
      seven_read: brainSevenOn() ? (normalizeBrainSeven((parsed as { seven_read?: unknown }).seven_read) ?? undefined) : undefined,
      latent_read: brainSevenOn() ? (normalizeBrainLatent((parsed as { latent_read?: unknown }).latent_read) ?? undefined) : undefined,
      judge_basis: brainJudgeBasisOn() ? (normalizeJudgeBasis((parsed as { judge_basis?: unknown }).judge_basis) ?? undefined) : undefined,
      // 2026-11-15 作業員L: shadow は記録だけの鍵に（読む側は judge_basis しか読まない）
      judge_basis_rec: brainJudgeBasisShadow() ? (normalizeJudgeBasis((parsed as { judge_basis?: unknown }).judge_basis) ?? undefined) : undefined,
      // 2026-11-12 作業員22: 判断の根拠のメモの次の行き先と答えられるのに約束にした印（BRAIN_JUDGE_BASIS_NEXT=on の時だけ・文の統括へ plan）
      judge_next: judgeNextOf((parsed as { judge_basis?: unknown }).judge_basis),
      // 2026-11-12 作業員16（案1・BRAIN_NOW_LATER_FIRST=on の時だけ）: 今の番と後の番（記録だけ・決め直さない）
      now_vs_later: nowLaterParsed ?? undefined,
      check_order_guide: checkOrderGuideRec ?? undefined,
      ref_resolve: refResolveRec ?? undefined,
      read_candidates: readCandParsed ?? undefined,
      read_handoff: readHandoffRec ?? undefined,
      // 2026-11-13 作業員16: 潜在の5段と下の種類（LATENT_FIVE=on の時だけ・記録と文の統括の材料・判断は変えない）
      latent_five: latentFiveParsed ?? undefined,
      search_mode_brain: searchModeRawOf(parsed), // 2026-12-08 作業員L 2代目（SEARCH_MODE_BRAIN 既定 off＝undefined）
      aix_missing: aixMissingRawOf(parsed, unrepliedTurn.text), // 2026-12-09 作業員D（AIX_MISSING_BRAIN 既定 off＝undefined・記録だけ・digest.am）
      pref_map_brain: prefMapRawOf(parsed), // 2026-12-09 作業員C（PREF_MAP_BRAIN 既定 off＝undefined）
      latent_five_sub: latentFiveSubRec ?? undefined,
      latent_subkind_record: latentSubkindRecordOnly ?? undefined,
      our_send_uptake: uptakeParsed ?? undefined,
      // 2026-11-12 作業員22: 判断の順番の型の手がかりの場面（CHECK_ORDER_TABLE=shadow|on の時だけ・既定 off は欄なし＝今と同じ）
      // 2026-11-12 作業員22: 統括の指示書の入力（CONDUCTOR_BRIEF=shadow の時だけ・既定 off は欄なし）
      conductor_brief_inputs: briefOnNow ? briefInputs : undefined,
      // 2026-11-15 作業員I: 気持ち・状況の表の入力（FEELING_CONDUCTOR_TABLE=shadow|on の時だけ・読み物は既に手元の aixLogs と行動台帳だけ＝DB を読み足さない）
      feeling_situation_inputs: (process.env.FEELING_CONDUCTOR_TABLE ?? "").trim().toLowerCase() === "on" || (process.env.FEELING_CONDUCTOR_TABLE ?? "").trim().toLowerCase() === "shadow" ? {
        estimatesSent: aixLogs.filter((l) => l.aix_type === "estimate_sheet" && l.sent_at).length,
        viewing: brainLedger.facts.viewingDone ? "done" as const : brainLedger.facts.viewingAppointment ? (aixLogs.some((l) => l.aix_type === "meeting_place" && l.sent_at && (!brainLedger.facts.viewingAppointment?.sentAt || l.sent_at >= brainLedger.facts.viewingAppointment.sentAt)) ? "place_sent" as const : "scheduled" as const) : "none" as const,
      } : undefined,
      check_order_scene: checkOrderMode() !== "off" ? resolveReplyScene({ customerText: unrepliedTurn.text ?? "" }).scene : undefined,
      aix_now: BRAIN_NOW_LATER_ON ? aixNowOf(nowLaterParsed, finalAix) : undefined,
      customer_concern: customerConcern,
      // 2026-11-13 作業員1（BRAIN_CONCERN_SUBTOPIC=on）: 懸念の下の段（費用→見積の項目・設備→資料の欄）と号室（記録だけ）
      customer_concern_detail: concernSubtopicOn() ? concernDetail(customerConcern, unrepliedTurn.text ?? "") ?? undefined : undefined,
      // 内部伝搬: SOURCE_ACCEPT_RATE ゲート抑制の事実と、1回目の signalAix 結果の持ち回り
      // （analyzeAndSaveBrainMeta の direction 更新でのバイパス防止＋二重実行回避に使用）
      aix_suppressed_by_accept_rate: aixSuppressedByAcceptRate || undefined,
      signal_aix_ran: signalAixRan || undefined,
      signal_aix_result: signalAixResult,
      // 2026-09-12 段2: 判断の出どころと今回の顧客発言の場面の証拠（JSONB・スキーマ変更不要）。brain_decision_logs にも同じ値を残す
      decision_source: finalAix ? decisionSource : (decisionSource === "guard:viewing" || decisionSource === "guard:first_contact" ? decisionSource : null),
      // 3巡目（10/07・AIX の判断のずれの調査 1468132d）: AIX を外した番（2段の約束・手続きの質問・資料で答える・連絡待ち 等）の出どころを捨てていた → 記録用に別の欄で残す（画面・関所は decision_source だけを見るので挙動は変わらない）
      // 2026-11-12 作業員7（KB 1a78e4e3 ④の名札・既定 off・DECISION_SOURCE_UNLABELED=on）: LLM が AIX を選んだ（reply_mode=aix・aix あり）のに最後が AIX なしで、
      //   どの決まりも名前を残さなかった番に名札を付ける（試験の答案 11/08〜 で 24回: q202・q428・q372・q003・q038・q092 等）。約束の直後のお礼（ackAfterPromise）は名前を付ける
      decision_source_no_aix: !finalAix && decisionSource && decisionSource !== "guard:viewing" && decisionSource !== "guard:first_contact" ? decisionSource
        : !finalAix && !decisionSource && decisionSourceUnlabeledOn() && parsed.reply_mode === "aix" && !!normalizeAixActionKey(parsed.aix)
          ? (ackAfterPromise ? "rule:ack_after_promise" : twoStage ? `rule:unlabeled_two_stage(${twoStage.kind})` : "rule:unlabeled_aix_drop") : undefined,
      // 2026-11-06（試験の本質の採点・統括役）: 送れる候補の材料の値（記録だけ・判断は変えない）
      pickup_ready: pickupReadyMaterial ?? undefined,
      // 2026-10-13（ブレインの使い残し 4）: 下げた上書き（規則の答え would とブレインの判断 brain の食い違い）
      demoted_overrides: compactDemoted(demotedOverrides),
      first_contact_pickup: firstContactPickup,
      // 2026-10-02 ⑫ 17巡: 2段の場面（約束の返信）にした時の種類。自動送信の関所が「約束の無い下書き」を止めるのに使う（auto-reply-policy ⑥-4）
      two_stage: twoStage ? twoStage.kind : undefined,
      // 2026-10-02 ⑫: 家賃の相場の材料（物件検索のブレインの1つの元から・相場の質問の番だけ）。generate-reply が「この数字だけ」で使い、関所が数字の根拠にする
      rent_market: rentMarketForReply ?? undefined,
      // 2026-09-23 竹内（あっぴ事例）: 未履行のピックアップ宣言が残っている（＝「今回AIX不要」でも仕事は残っている）。
      //   aix-action-items がこれを見て brain_no_aix の取り下げを止める
      // 入居の時期が先の番は、前のピックアップの宣言が残っていても今は物件出しの番にしない（連絡の日の約束の返信の番）
      pending_pickup: (!farMoveIn && pendingPickup.pending) || undefined, pending_check: (brainLedger.facts.confirmationPromisedUnfulfilled && !isPostApplyStatus(convStatus)) || undefined, // 2026-12-18 作業員W1（AIX_ITEM_KEEP_PENDING_CHECK の材料・meta に載るだけ）
      // 2026-10-08 お金の時期の B（申込へを外した番）: 返信が payment-timing の一文の型を芯にする（generate-reply）
      payment_timing: paymentTimingWait && paymentPlan ? { decision: paymentPlan.decision, core: paymentPlan.core } : undefined,
      far_move_in: farMoveIn ? { two_month: farMoveIn.twoMonth || undefined, start_month_label: farMoveIn.startMonthLabel, move_in_label: farMoveIn.moveInLabel, contact_label: farMoveIn.contactLabel, contact_ymd: ymdStrOf(farMoveIn.contact), source: farMoveIn.source } : undefined,
      // 2026-09-23: 入口で落とした していない約束（家賃交渉）。digest に残して「何を落としたか」を追えるようにする
      dropped_direction: rentGuard.dropped ?? undefined,
      scene_evidence: compactSceneEvidence(sceneEvidence),
      reason: focusedEstimateOverride !== null ? "気に入ったお部屋への見積もりの依頼"
        : typeof parsed.reason === "string" ? parsed.reason.slice(0, 30) : null,
      winning_pattern: winningPattern,
      // 2026-09-13 2層ブレイン: 今回の発言の層は ai_summary_json を出さないので、今回の発言の感情（emotion）と購買シグナル（purchase_signal_event）を読む。
      //   購買シグナルの蓄積は mergeBrainLayers が戦略の値と高い方を取る
      customer_emotion: isFreshLayer
        ? ((customerMindsetEnabled() ? mindsetEmotionLabel(normalizeMindset((parsed as Record<string, unknown>).mindset)) : null)
          ?? (typeof (parsed as Record<string, unknown>).emotion === "string" ? ((parsed as Record<string, unknown>).emotion as string).slice(0, 10) : null))
        : ((brainSummaryJson as Record<string, unknown> | null)?.emotion as string) ?? null,
      customer_mindset: isFreshLayer && customerMindsetEnabled() ? normalizeMindset((parsed as Record<string, unknown>).mindset, { turnText: unrepliedTurn.text ?? "", marks: materialMarks } /* 2026-12-10 作業員L2代目（MINDSET_GAP_NEAR_ONLY・既定 off）: 決め手の残りの葉／12-11 作業員C: 葉を作った番に印 mindset_gap_leaf（同じ行の中・下の material_marks より先に評価） */) : undefined,
      purchase_signal_level: isFreshLayer
        ? ((): "none" | "soft" | "strong" | "peak" | null => {
            const v = (parsed as Record<string, unknown>).purchase_signal_event;
            return v === "none" || v === "soft" || v === "strong" || v === "peak" ? v : null;
          })()
        : ((brainSummaryJson as Record<string, unknown> | null)?.purchase_signal_level as "none" | "soft" | "strong" | "peak" | null) ?? null,
      // M4: 押す／待つの局面軸。generate-reply の purchase_signal_level ブロックのゲートに使う
      engagement_stance: engagementStance,
      human_type_label: humanTypeLabel,
      // 鮮度ゲートの基準: 今回の分析が見た最新顧客メッセージのcreated_at。
      // cachedモード返却時はこの値が古いまま残るため、generate-reply側で自動的にstale判定される
      analyzed_msg_ts: lastCustomerMsg?.created_at ?? null,
      // 直近AIXアクション履歴文字列（generate-reply RAG文脈強化用・recentAixSeqText組み立て済み）
      last_aix_history: recentAixSeqText || null,
      // 2026-09-09 Fable5 行動台帳（JSONB・migrate-schema 不要）。generate-reply の一次証拠は route 側 buildActionLedger（同一関数）
      action_ledger: {
        summary: brainLedger.summary,
        facts: { propertiesSentCount: brainLedger.facts.propertiesSentCount, estimateSent: brainLedger.facts.estimateSent, pickupPromisedUnfulfilled: brainLedger.facts.pickupPromisedUnfulfilled, estimatePromisedUnfulfilled: brainLedger.facts.estimatePromisedUnfulfilled, confirmationPromisedUnfulfilled: brainLedger.facts.confirmationPromisedUnfulfilled, lastStaffEntry: brainLedger.facts.lastStaffEntry ? { kind: brainLedger.facts.lastStaffEntry.kind, status: brainLedger.facts.lastStaffEntry.status } : null },
      },
      // 2026-09-18 お送りした物件が今ご内覧頂けるか（退去予定・解禁日）。AIX 物件オススメ／テンプレートの締めがこれを読む
      property_state: brainPropertyState,
      appeal_timing: appealTiming ? { kind: appealTiming.verdict.kind, level: appealTiming.verdict.level, reason: appealTiming.verdict.reason } : null,
      // 2026-11-27 作業員A: material_marks は返す物の最後に（上の欄を組む時に付けた印＝message_plan・conductor_todos も入る・欄の順は JSON の中身に関わらない）
      owner_book_cards: ownerBookCards, // 2026-12-01 作業員A（D の見つけ）: 竹内さんの考え方の本で引いたカードの id
      material_marks: switchActedMarks(materialMarks, { turn_elapsed_line: turnElapsedNow, apply_readiness_wide: { wide: applyReadinessWide, typed: typedMessages, now: applyReadiness }, material_priority_moved: materialPriorityRec, read_candidates_on: readCandParsed, timeline_viewing_hold: situationTimelineRec, contract_terms_parking: contractTerms, owner_book_only_base: ownerBookCards, viewing_no_view_apply: { text: unrepliedTurn.text, currentProperty } }), // 2027-01-02 作業員W2（#2253 Q4）: 作ったまま off の部品が効いた番の印（switch-acted-marks・on の時だけ・値を渡すだけ＝分かれ道は部品の表の中）。 // aims_after は作業員M の meta.turn_aims_after（APPLY_ROUTE_RECORD）が同じ計算で既に残す＝重ねない
    };
  } catch (e) {
    console.warn(`[brain-core] Haiku analysis failed: conv=${conversationId}`, e instanceof Error ? e.message : e);
    return null;
  }
}

// ── 会話チェックポイント（セーブデータ）作成 ──────────────────────────────────
// 脳分析成功後に after() で fire-and-forget 起動。final-check anomaly_scan の
// 正解データ（ground truth）になるため「会話に明記された事実のみ・日付付き」が絶対条件。
// ローリング累積方式: 最新1行が常に現在の確認済み事実の全量（前回分を引き継いで更新）。
const MESSAGES_PER_CHECKPOINT = 15;  // 前回作成時から15件以上増えたら新規作成
const CHECKPOINT_MIN_MESSAGES = 11;  // 総メッセージ数 > 10 で初回作成

// 分析モードの判定（full / incremental / cached）の条件は brain-analysis-mode.ts の先頭に説明あり
// 2026-09-12 段1: FULL_ANALYSIS_EVERY_N_MESSAGES(10) / FULL_REFRESH_EVERY_N_MESSAGES(30) は brain-analysis-mode.ts（decideAnalysisMode）へ移設
const INCREMENTAL_MIN_RECENT = 5;           // incremental差分窓の最低件数
const INCREMENTAL_MAX_MESSAGES = 40;        // incremental差分窓の最大件数
// フル分析昇格語: 商談の重大な転換点（申込/契約/審査/キャンセル/他社流出）のみ
// これらはlast_brain_metaが古くなるリスクが高いためfull分析が必要
const FULL_BYPASS_RE = /申込|申し込|入居(したい|します|希望)|契約|審査|キャンセル|やめ(ます|ました)|他(社|の不動産|で決)|必要書類|保証人/;

// インクリメンタル昇格語: 急ぎではあるがincremental（前回結論+新着）で十分対応できる語
// 「今日/明日/お願いします/内覧/見積」等の日常的な商談語はcachedをスキップするが
// fullではなくincrementalで対応（コスト削減の核心）
const INCREMENTAL_BYPASS_RE = /内見|内覧|見学|見に行|決め(ます|ました|たい)|急ぎ|至急|別の(物件|部屋)|検討します|また連絡|連絡します|少し待って|迷って|悩んで|保留|保留中|考えさせて|考え中|後で|後ほど|検討中|初期費用|見積|費用感|諸費用|仲介手数料|敷金|礼金|保証料|かしこまり|ありがとうございます|ありがとうございました|よろしくお願いします|よろしくお願いいたします|承知しました|わかりました|了解しました|大丈夫|はい|オッケー|OK|その日で|いいです/;

function formatJstDateShort(iso: string | null): string {
  if (!iso) return "";
  return jstMD(iso);
}

// H3(Fable5): checkpoint 生成の静的命令を system に分離し prompt caching を適用。
// 動的部分（prevSummary・historyText・カウント）のみ user メッセージに残す。
export const CHECKPOINT_STATIC_SYSTEM = `あなたは不動産賃貸仲介のLINE会話の記録係です。会話の「セーブデータ」（チェックポイント）を作成してください。
このセーブデータは後で返信AIの事実確認（ハルシネーション検査）の正解データとして使われます。
会話に書かれていない事実を1つでも書くと、誤った返信が「正しい」と判定される事故になります。

絶対ルール:
- 会話に明記された事実のみ書く。推測・補完・一般知識での穴埋めは禁止
- 各事実に日付と出所を必ず付ける（例:「家賃12〜15万（8/3顧客提示）」）
- 金額・物件名・部屋番号・駅名・路線名・日付は一字一句そのまま写す（丸め・単位変換・言い換え禁止）
- 前回セーブデータの事実は、新しい会話で更新・撤回されていない限りそのまま引き継ぐ。
  更新された場合は新しい値のみ残す（例: 家賃上限が変わったら新値だけ・旧値は書かない）
- 解決した【未解決事項】は【確認済み事実】へ移す（例: 空室確認の回答が来たら結果を事実として記録）

重要度による圧縮ルール（前回セーブデータが長い場合に適用）:
- 永久保持（絶対に省略しない）: 家賃・初期費用・物件名・部屋番号・駅名・入居日・内覧日・申込状況・顧客の決断・キャンセル理由
- 圧縮して保持（1行に要約可）: AIXアクション履歴・スタッフが送った物件の本数・空室確認の結果
- 省略可（成約に無関係な細部）: 雑談・天気の話・「ありがとうございます」等の定型返答・すでに解決した細かい質問
→ 前回セーブデータが長くなった場合は、上記優先度に従って圧縮しつつ全量を引き継ぐこと。重要事実は絶対に落とさない。

長さの上限（必ず守る。超えると保存できず、セーブデータが止まる）:
- summary は全体で1,200字以内。前回セーブデータが長い時は圧縮して1,200字に収める
- 物件は1物件1行: 「物件名 号室: 家賃/管理費・初期費用（見積額・割引額）・状態（募集中/申込あり/内覧済み/見送り 等）（日付・出所）」。
  住所・築年・面積・更新料・設備は、顧客が質問・懸念・条件に挙げたものだけ書く（物件資料の写しは書かない）
- 見送り・募集終了になった物件は「見送り・終了: 物件名（日付）」の1行にまとめる
- 解決した未解決事項は【未解決事項】から消す（結果は【確認済み事実】に1行で）
- key_facts は「次の返信・AIX の判断に効く今の事実」だけ最大10件・各60字以内。summary の全量を繰り返さない
- JSON の文字列の中で改行するときは \\n と書く（生の改行を入れない）

JSON形式のみで返答（説明・コードブロック不要）:
{
  "summary": "【確認済み事実】家賃: 12〜15万（8/3顧客提示）/ エリア: 渋谷・恵比寿（8/3顧客）/ 入居希望: 9月上旬（8/3顧客）\\n【AIX使用済み】viewing_invite: 8/5送付 / property_send: 8/7 3件\\n【未解決事項】空室確認: ライオンズ渋谷401（問い合わせ中）/ 内覧日程: 調整中",
  "key_facts": [
    {"type": "confirmed_fact", "value": "家賃12〜15万（8/3顧客提示）"},
    {"type": "aix_sent", "value": "viewing_invite 8/5送付"},
    {"type": "unresolved", "value": "ライオンズ渋谷401 空室確認中"}
  ],
  "stage": "hearing"
}
stage は hearing/proposing/applying/contract のいずれか。
該当事実の無いセクション行は省略可。key_facts の type は confirmed_fact/aix_sent/unresolved の3種のみ。`;

export function buildCheckpointUserContent(
  prevSummary: string | null, historyText: string, total: number, shown: number, startOffset: number,
): string {
  return `【前回のセーブデータ】
${prevSummary ? prevSummary.slice(0, 3500) : "（なし・今回が最初のセーブ）"}

【新しい会話（全${total}件のうち${startOffset + 1}〜${startOffset + shown}件目・日付付き。スタッフ(AIX)=AIツールで送信済み）】
${historyText}`;
}

/**
 * 2026-10-15 セーブデータを DeepSeek に回すスイッチ（BRAIN_DS_CHECKPOINT・既定 off）が on の時だけ、時刻の線の印を付ける。
 *   セーブデータは会話の先頭から読む（前回のセーブデータ＝線より前から作った派生データも入る）ので、回してよいのは
 *   「申込の記録が無い＝全部渡してよい」会話だけ。それ以外（申込中・切り替えた後・読めない）は blocked＝Claude のまま。
 *   スイッチが off の時は印を付けない＝出口が「印なし」で Claude に倒す（今までどおり・DB も読まない）
 */
async function checkpointCutoffHeader(conversationId: string): Promise<Record<string, string>> {
  if (!brainDsPartsOn().includes("brain_checkpoint")) return {};
  const mark = cutoffMarkOf(await loadDeepseekCutoff(supabase, conversationId));
  return { [LLM_CUTOFF_HEADER]: mark.kind === "all" ? formatCutoffMark(mark) : "blocked" };
}

// 2026-09-13: 画像の連投では1リクエスト内でブレインが連続実行され、同じ会話のセーブデータ作成が同時に7回走っていた（7回とも LLM を呼ぶ）。
//   同じプロセス内では1会話1本にする（別インスタンス同士の重複は従来どおり UNIQUE 違反＝正常で吸収）
const checkpointInFlight = new Set<string>();

export async function maybeCreateCheckpoint(conversationId: string, customerName?: string): Promise<void> {
  if (checkpointInFlight.has(conversationId)) return;
  checkpointInFlight.add(conversationId);
  try {
    // 2026-09-27: 開発サーバで fetch の包み（使用量の記録）が外れていたら包み直す（本番では何もしない・llm-usage-recorder）
    await ensureLlmFetchChainInDev().catch(() => {});
    // 1) 総メッセージ数 + 最新チェックポイントを並列取得
    const [countRes, cpRes] = await Promise.all([
      supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("conversation_id", conversationId),
      supabase
        .from("conversation_checkpoints")
        .select("checkpoint_index, message_count_at_creation, summary")
        .eq("conversation_id", conversationId)
        .order("checkpoint_index", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    if (countRes.error || cpRes.error) {
      console.warn("[checkpoint] precheck failed:", conversationId,
        countRes.error?.message ?? cpRes.error?.message);
      return; // 最新CPが読めない状態で書くと index 衝突・事実退行の恐れ → 何もしない
    }
    const total = countRes.count ?? 0;
    if (total < CHECKPOINT_MIN_MESSAGES) return;
    const last = cpRes.data as
      { checkpoint_index: number; message_count_at_creation: number; summary: string } | null;
    if (last && total - last.message_count_at_creation < MESSAGES_PER_CHECKPOINT) return;

    // 2) 前回以降の新規メッセージ（最大40件・昇順）
    // 前回チェックポイント位置から昇順 range で取る。直近40件を desc で取る旧方式だと、
    // 前回以降に40件超溜まった場合に「前回位置〜40件窓の間」のメッセージが前回サマリーにも
    // 履歴にも載らず、事実が永久に落ちる（ローリング累積の約束違反）。
    // 40件超残っている場合は今回は先頭40件のみ処理し、message_count_at_creation を
    // 実際にカバーした位置までしか進めないことで、次回呼び出しで残りに追いつく。
    const newSinceLast = last ? total - last.message_count_at_creation : total;
    const startOffset = last?.message_count_at_creation ?? 0;
    const take = Math.min(newSinceLast, 40);
    const { data: msgs, error: msgErr } = await supabase
      .from("messages")
      .select("sender, text, created_at, is_aix_generated")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .range(startOffset, startOffset + take - 1);
    if (msgErr || !msgs || msgs.length === 0) return;

    // 2026-11-28 作業員L（統括役の決め3）: 組み立ては app/lib/checkpoint-history.ts に移した（off の時は今までと1字も同じ・試験 checkpoint-history）。
    //   CHECKPOINT_SKIP_APP_FORM=on（既定 off・段階で読む）の時だけ、記入済みの申込フォームの通の中身を省く
    const skipFilledForm = await (async () => { try { return await (await import("@/app/lib/rollout")).stageOnNow("CHECKPOINT_SKIP_APP_FORM", conversationId); } catch { return false; } })();
    const historyText = (await import("@/app/lib/checkpoint-history")).checkpointHistoryText(msgs as never, formatJstDateShort, { skipFilledForm });

    // 3) Haiku（モジュール共有 client: timeout 60s（共有client） / maxRetries 0 — fire-and-forget なので失敗放置でOK）
    const userContent = buildCheckpointUserContent(last?.summary ?? null, historyText, total, msgs.length, startOffset);
    // 2026-10-20 決定 209b9a92: DeepSeek に回る時だけ（スイッチ BRAIN_DS_CHECKPOINT が on・線の印が blocked でない）、
    //   当事者の別名（呼び名・登録名）と他のお客様の呼び名も伏せる。Claude に回る時は今までと1文字も変わらない
    const cpCutoffHeader = await checkpointCutoffHeader(conversationId);
    const cpRoutesAlt = willRouteAlt("brain_checkpoint") && cpCutoffHeader[LLM_CUTOFF_HEADER] !== "blocked";
    const cpUserText = cpRoutesAlt
      ? maskPIIForAlt(userContent, await loadAltNameMask(conversationId, [customerName]))
      : maskPII(userContent, [customerName]);
    // 2026-09-13: max_tokens 1500 では長い会話の出力が途中で切れ、JSON.parse 失敗で保存されずセーブデータが止まっていた
    //   （エラー位置は毎回 1,500〜1,800 字目）。上限を広げ、長さはプロンプトの上限（summary 1,200字・key_facts 10件）で抑える。
    //   途中で切れた出力（stop_reason=max_tokens）は保存しない（半端な事実を正解データにしない）
    const response = await client.messages.create({
      model: BRAIN_MODEL,
      max_tokens: 4000,
      thinking: { type: "disabled" },
      system: [{ type: "text", text: CHECKPOINT_STATIC_SYSTEM, cache_control: { type: "ephemeral" as const, ttl: "1h" as const } }],
      messages: [{ role: "user", content: cpUserText }],
    }, {
      // 2026-09-27: 戦略の層と同じく名札と会話 ID を付ける（llm_usage_logs の action・conversation_id が空だった）。
      //   名札なしの時は system の先頭で "classify" 扱いだった（本番は Claude のまま＝LLM_ALT_ACTIONS に classify も brain も無い）。
      //   brain_ で始めるのでテスト用の切り替えでもブレインとして外れる（今までは system の先頭の語で外していた）
      headers: { [LLM_ACTION_HEADER]: "brain_checkpoint", [LLM_CONVERSATION_HEADER]: conversationId, ...cpCutoffHeader },
    });
    logLlmUsage("checkpoint", response.usage, { conversationId, stop: response.stop_reason });
    // analyzeConversation と同じ content.find() で thinking ブロック対策
    const raw = response.content.find((c) => c.type === "text")?.text ?? "";
    const parsedResult = parseCheckpointOutput(raw, response.stop_reason);
    if (!parsedResult.ok) {
      console.warn(`[checkpoint] not saved (${parsedResult.reason}):`, conversationId, parsedResult.detail ?? "", `raw_len=${raw.length}`);
      return;
    }
    if (parsedResult.repaired) console.log("[checkpoint] repaired control chars:", conversationId);
    const parsed = parsedResult.value;
    const stage = parsed.stage;

    // 4) INSERT（並走時の UNIQUE 違反 23505 は「相手が先に書いた」= 正常）
    const { error: insErr } = await supabase.from("conversation_checkpoints").insert({
      conversation_id: conversationId,
      checkpoint_index: (last?.checkpoint_index ?? 0) + 1,
      // total ではなく「実際にサマリーへ取り込んだ位置」まで進める。
      // 40件超のバックログや count 後に届いたメッセージは次回の窓で確実にカバーされる
      message_count_at_creation: startOffset + msgs.length,
      summary: parsed.summary.slice(0, 2000),
      key_facts: parsed.key_facts,
      conversation_stage: stage,
    });
    if (insErr && insErr.code !== "23505") {
      console.error("[checkpoint] insert failed:", conversationId, insErr.message);
    }
    // embedding生成（RAG検索用・失敗しても無視でOK）
    if (!insErr) {
      const embedding = await generateEmbedding(parsed.summary);
      if (embedding) {
        await supabase.from("conversation_checkpoints")
          .update({ embedding })
          .eq("conversation_id", conversationId)
          .eq("checkpoint_index", (last?.checkpoint_index ?? 0) + 1);
      }
    }
  } catch (e) {
    console.warn("[checkpoint] failed (fire-and-forget):", conversationId,
      e instanceof Error ? e.message : e);
  } finally {
    checkpointInFlight.delete(conversationId);
  }
}

/**
 * 会話1件の脳分析を実行して conversations.suggested_aix_meta + brain_analyzed_at を書き込む。
 * webhook（顧客メッセージ受信直後）と brain-sweep cron（バックストップ）から呼ばれる。
 * 分析対象外（クローズ済み等）や分析失敗時は何も書かない（meta は null のまま → sweep が再試行）。
 */
/** 2026-09-10 Fable5 Sさん事例（原因D）: 分析対象外で早期 return する時も brain_analyzed_at を打刻する。
 *  H3(Fable5) の「失敗時も打刻して30分バックオフに乗せる」設計がこの3経路にだけ適用されておらず、
 *  is_post_apply=true / line_status=blocked の同じ数行が brain-sweep の全枠を永久に占有していた
 *  （直近24h: processed 1 / failed 899 ＝「sweep が5分以内に補填する」というコメントは虚偽だった）。 */
async function stampSkipped(conversationId: string, reason: string): Promise<false> {
  try {
    await supabase.from("conversations")
      .update({ brain_analyzed_at: new Date().toISOString() })
      .eq("id", conversationId);
  } catch (e) {
    console.warn("[brain-core] stampSkipped failed (fire-and-forget):", conversationId, e instanceof Error ? e.message : e);
  }
  console.info("[brain-core] skip(stamped):", conversationId, reason);
  return false;
}

// ── 2層ブレイン: 会話全体の戦略の層（2026-09-13 竹内さんの設計）──────────────────────────────
// 前回の戦略＋それ以降の毎回の分析の要点（brain_decision_logs.digest）＋セーブポイント＋それ以降のメッセージ＋成約パターンを整理して作り直す。
// 返信を待たせず後ろで動かす（after）。同じ会話は1本。3回に1回は全項目の分析でゼロから作る（前回の判断に引きずられない）
const strategyInFlight = new Set<string>();

const STRATEGY_SYSTEM = `あなたは賃貸仲介（スモラ）の LINE 接客の「会話全体の戦略」を整理する担当です。
毎回のメッセージごとの判断（今回の発言の分析）はすでに別の担当が行っています。あなたは、前回の戦略と、その後の毎回の分析の要点・新しいメッセージ・会話の要点（セーブポイント）を整理して、この会話の戦略を作り直します。

【判断の仕方】
- 前回の戦略は仮説。その後の毎回の分析の要点と新しいメッセージに書かれた事実と食い違う部分は、必ず新しい事実に合わせて更新する（条件変更・物件の見送り・申込の意思・他で決めた・内覧の確定・フェーズの変化）。
- 事実は、会話・毎回の分析の要点・セーブポイント・お客様のプロフィールに書かれたものだけを使う。書かれていない日付・金額・物件名・予定を作らない。
- 類似の成約・失注パターンは参考。この会話の事実に合うものだけを戦略に反映する。
${STRATEGY_FLOW_LINE}

【出力（JSON のみ・説明文なし）】
{"closing_strategy": "この顧客が契約に至るための具体的な戦略を1〜2文で。必ず「〜させて頂く」の行動宣言形で書く",
 "winning_pattern": "成約につながる具体的な行動を50字以内。物件名・理由・タイミングを含め「〜する」「〜させて頂く」の行動宣言形",
 "next_steps": ["Step1: 今すぐ行う具体的な対応", "Step2: …", "Step3: …"],
 "repeated_concern": "会話全体で2回以上出たお客様の懸念のテーマ（無ければ null）",
 "future_timeline": "会話に実際に出た決断・入居の時期の表現（無ければ null。作らない）",
 "checkpoint_stage": "hearing / proposing / viewing / applying / contract のいずれか",
 "purchase_signal_level": "none / soft / strong / peak。会話全体で積み上がる値。peak＝申込の許可を伺ってきた・特定の物件を名指しで選んだ・金額を復唱した・保証会社や支払い方法など手続きの具体質問・入居日の逆算や確定・他の申込者の有無の確認・3件以上の連続した具体質問 のいずれか。strong＝異なる種類の具体質問が2件以上・複数物件の比較。soft＝具体的な物件確認の質問が1件。判断できなければ none",
 "ai_summary": "この顧客の全文脈ストーリー（経緯・現状・次の必須対応）を200字以内。顧客を知らない人でも状況が分かる詳しさで",
 "ai_summary_json": {"situation": "現在の状況を15字以内", "requirements": ["要望・こだわり（最大3件・各30字以内）"], "opinions": ["性格・傾向（最大2件・各30字以内）"], "winning_pattern": "上と同じ", "next_action": "今すぐスタッフが打つべき次の1手を40字以内", "emotion": "${emotionChoicesText()}", "urgency": "今月中/3ヶ月以内/半年以上/未確認", "style": "絵文字多用/短文/ビジネスライク/丁寧/普通", "personality_profile": "顧客の人間性・行動パターンを100字以内", "purchase_signal_level": "上と同じ"}}`;

/** 戦略の層を保存する（古い戦略で新しい戦略を上書きしない）。patchMeta: 今の判断（suggested_aix_meta / last_brain_meta）の戦略部分も差し替える */
async function saveBrainStrategy(conversationId: string, s: BrainStrategy, opts: { patchMeta: boolean }): Promise<boolean> {
  // 2026-09-27（穴:G1）: 戦略の層の段階も今回の層と同じ補正を通す（correctBrainStage）。
  //   片方だけ viewing に上げると detectStrategyShift が毎ターン phase_change を出し、戦略の分析（1回 約$0.03）が回り続ける
  if (s.checkpoint_stage == null || s.checkpoint_stage === "hearing" || s.checkpoint_stage === "proposing") {
    const cs = await getCustomerState(conversationId).catch(() => null);
    const corr = correctBrainStage(s.checkpoint_stage, cs ? { stage: cs.stage, since: cs.since } : null);
    if (corr.source === "customer_state") s = { ...s, checkpoint_stage: corr.stage };
  }
  const { data: row } = await supabase.from("conversations")
    .select("brain_strategy, suggested_aix_meta, last_brain_meta").eq("id", conversationId).maybeSingle();
  const existing = (row?.brain_strategy ?? null) as BrainStrategy | null;
  const exTs = existing?.strategy_msg_ts ? Date.parse(existing.strategy_msg_ts) : NaN;
  const ourTs = s.strategy_msg_ts ? Date.parse(s.strategy_msg_ts) : NaN;
  if (Number.isFinite(exTs) && Number.isFinite(ourTs) && exTs > ourTs) {
    console.log(JSON.stringify({ tag: "brain:strategy-skip", conversationId, reason: "newer_strategy_exists", ours: s.strategy_msg_ts, existing: existing?.strategy_msg_ts }));
    return false;
  }
  const { error } = await supabase.from("conversations").update({ brain_strategy: s }).eq("id", conversationId);
  if (error) { console.warn("[brain-core] brain_strategy save failed:", conversationId, error.message); return false; }
  if (opts.patchMeta) {
    // 今の判断の戦略部分だけ差し替える（今回の発言の層の項目はそのまま）。その間に新しい判断が書かれていたら触らない
    for (const col of ["suggested_aix_meta", "last_brain_meta"] as const) {
      const cur = row?.[col] as Record<string, unknown> | null | undefined;
      if (!cur || typeof cur !== "object") continue;
      const ts = typeof cur.analyzed_msg_ts === "string" ? cur.analyzed_msg_ts : null;
      let q = supabase.from("conversations").update({ [col]: mergeBrainLayers(cur, s) }).eq("id", conversationId);
      q = ts ? q.eq(`${col}->>analyzed_msg_ts`, ts) : q;
      await q.then(() => {}, () => {});
    }
  }
  return true;
}

function scheduleStrategyRefresh(conversationId: string, kind: "consolidate" | "scratch", reason: string): void {
  const task = () => runStrategyRefresh(conversationId, kind, reason)
    .then(() => {}, (e) => console.warn("[brain-core] strategy refresh failed:", conversationId, e instanceof Error ? e.message : String(e)));
  try { after(task); } catch { void task(); }
}

export async function runStrategyRefresh(conversationId: string, kind: "consolidate" | "scratch", reason: string): Promise<BrainStrategy | null> {
  if (strategyInFlight.has(conversationId)) {
    console.log(JSON.stringify({ tag: "brain:strategy-coalesced", conversationId, kind }));
    return null;
  }
  strategyInFlight.add(conversationId);
  // 2026-12-08 作業員C（統括役「入れ物の外の点検」）: 戦略の作り直しの道も analyzeConversation の後ろ（検索の形の保存 等）が入れ物の外だった。BRAIN_RUN_STAGE_ENTRY の会話だけ入れ物に入れる
  try { const ss = await import("@/app/lib/switch-stage"); if (ss.STAGED_SWITCHES.length && await (await import("@/app/lib/rollout")).stageOnNow("BRAIN_RUN_STAGE_ENTRY", conversationId)) ss.enterSwitchStage(await ss.loadSwitchStageCtx(conversationId)); } catch { /* 入れ物なし＝今まで通り */ }
  const t0 = Date.now();
  try {
    const { data: conv } = await supabase.from("conversations")
      .select("status, property_customer_id, customer_name, brain_strategy, is_hot, is_flagged, auto_send_enabled")
      .eq("id", conversationId).maybeSingle();
    if (!conv) return null;
    const prev = (conv.brain_strategy ?? null) as BrainStrategy | null;
    const nowIso = new Date().toISOString();
    let next: BrainStrategy | null = null;
    if (kind === "scratch" || !prev) {
      // ゼロから: 前回の判断を渡さない全項目の分析（従来の全体分析の材料すべて）→ 戦略の項目だけを取り出す
      const meta = await analyzeConversation(conversationId, false, (conv.status as string | null) ?? null, (conv.property_customer_id as string | null) ?? null, "brain_strategy", {
        mode: "full", layer: "combined", customerName: (conv.customer_name as string | null) ?? undefined,
        isHot: (conv.is_hot as boolean | null) ?? false, isFlagged: (conv.is_flagged as boolean | null) ?? false,
        autoSendEnabled: conv.auto_send_enabled === false ? false : undefined,
      });
      next = extractStrategy(meta as unknown as Record<string, unknown> | null, "scratch", prev?.strategy_count ?? 0, nowIso);
    } else {
      next = await consolidateStrategy(conversationId, conv as Record<string, unknown>, prev, nowIso);
    }
    // 2026-10-29 作り直しのきっかけを戦略の記録に残す（記録だけ・shift／msgs／hours の数えに使う・brain_strategy は jsonb＝列は足さない）
    if (next) next = { ...next, strategy_reason: reason };
    const saved = next ? await saveBrainStrategy(conversationId, next, { patchMeta: true }) : false;
    console.log(JSON.stringify({ tag: "brain:strategy", conversationId, kind, reason, saved, count: next?.strategy_count ?? null, ms: Date.now() - t0 }));
    return saved ? next : null;
  } finally {
    strategyInFlight.delete(conversationId);
  }
}

/** 戦略の整理（前回の戦略＋それ以降の毎回の分析の要点＋セーブポイント＋新しいメッセージ＋成約パターン → 新しい戦略） */
async function consolidateStrategy(conversationId: string, conv: Record<string, unknown>, prev: BrainStrategy, nowIso: string): Promise<BrainStrategy | null> {
  // 2026-09-27: 開発サーバで fetch の包み（使用量の記録）が外れていたら包み直す（本番では何もしない・llm-usage-recorder）
  await ensureLlmFetchChainInDev().catch(() => {});
  const customerName = (conv.customer_name as string | null) ?? undefined;
  // セーブポイントを先に更新してから使う（同じ整理の仕事を二度読みしない。更新が不要なら即戻る）
  await maybeCreateCheckpoint(conversationId, customerName).catch(() => {});
  const pcid = (conv.property_customer_id as string | null) ?? null;
  const sinceTs = prev.strategy_msg_ts ?? "1970-01-01T00:00:00Z";
  const sinceAnalyzed = prev.strategy_analyzed_at ?? sinceTs;
  // 2026-09-23 竹内「フル分析はどのAIXをつかったのか、どのような流れなのかも分析して…」:
  //   普段の整理は「押した AIX」を知らなかった（要点の AIX: はブレインの提案）。押した AIX・流れ・成約の次打ちマップ・行動台帳を
  //   毎回の分析と同じ関数（aix-flow-note / action-ledger）で組んで渡す。台帳用に直近40通と送信時の記録も読む
  const [newMsgsRes, recentMsgsRes, digestRes, cpRes, pcRes, sentRes, viewingReports, aixLogsRes, transitionRes, ledgerMsgsRes, recordedFacts] = await Promise.all([
    supabase.from("messages").select("sender, text, created_at").eq("conversation_id", conversationId)
      .gt("created_at", sinceTs).order("created_at", { ascending: true }).limit(30),
    supabase.from("messages").select("sender, text, created_at").eq("conversation_id", conversationId)
      .order("created_at", { ascending: false }).limit(12),
    supabase.from("brain_decision_logs").select("digest, created_at").eq("conversation_id", conversationId)
      .gt("created_at", sinceAnalyzed).not("digest", "is", null).order("created_at", { ascending: true }).limit(20),
    supabase.from("conversation_checkpoints").select("summary, key_facts, conversation_stage").eq("conversation_id", conversationId)
      .order("checkpoint_index", { ascending: false }).limit(1).maybeSingle(),
    pcid ? supabase.from("property_customers").select("personality_profile, preferences, ng_points, ai_summary, desired_area, floor_plan, rent_max, move_in_time").eq("id", pcid).maybeSingle() : Promise.resolve({ data: null }),
    // 2026-09-24: お客様に送付（source が null か line_group 以外）とグループ共有のみ（line_group）を分けて数える
    pcid
      ? Promise.all([
          supabase.from("sent_properties").select("id", { count: "exact", head: true }).eq("property_customer_id", pcid).or("source.is.null,source.neq.line_group"),
          supabase.from("sent_properties").select("id", { count: "exact", head: true }).eq("property_customer_id", pcid).eq("source", "line_group"),
        ]).then(([c, s]) => ({ count: c.count ?? 0, sharedCount: s.count ?? 0 }))
      : Promise.resolve({ count: 0, sharedCount: 0 }),
    loadViewingReports(conversationId),
    supabase.from("aix_usage_logs")
      .select("aix_type, line_message_id, sent_at, created_at, template_name, check_pattern, property_names, prop_statuses, estimate_sent, prop_cost_notes, generated_text")
      .eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(30),
    supabase.from("aix_transition_stats").select("from_aix_type, to_aix_type, count").order("count", { ascending: false }),
    supabase.from("messages").select("sender, text, created_at, line_message_id, is_aix_generated").eq("conversation_id", conversationId)
      .order("created_at", { ascending: false }).limit(40),
    loadRecordedFacts(conversationId),
  ]);
  type M = { sender: string; text: string | null; created_at: string };
  const newMsgs = (newMsgsRes.data ?? []) as M[];
  // 押した AIX と流れ（毎回の分析と同じ関数）
  type StrategyAixLog = { aix_type: string | null; line_message_id: string | null; sent_at: string | null; created_at: string; template_name?: string | null; check_pattern?: string | null; property_names?: string[] | null; prop_statuses?: string[] | null; estimate_sent?: boolean | null; generated_text?: string | null };
  const strategyAixLogs = (aixLogsRes.data ?? []) as StrategyAixLog[];
  const strategyTransitionMap: AixTransitionMap = buildAixTransitionMap((transitionRes.data ?? []) as Array<{ from_aix_type: string; to_aix_type: string; count: number }>);
  const aixFlowText = buildAixFlowNote(strategyAixLogs, strategyTransitionMap).text;
  // 行動台帳（確定事実・伝えた事／宣言しただけの事）— 毎回の分析と同じ buildActionLedger
  type LM = { sender: string; text: string | null; created_at: string; line_message_id: string | null; is_aix_generated: boolean | null };
  const ledgerMsgs = ((ledgerMsgsRes.data ?? []) as LM[]).slice().reverse();
  const strategyLedger = buildActionLedger({
    recentAixRows: strategyAixLogs.map((l) => ({ aix_type: l.aix_type, check_pattern: l.check_pattern ?? null, created_at: l.created_at, sent_at: l.sent_at ?? null, line_message_id: l.line_message_id, property_names: l.property_names ?? null, estimate_sent: l.estimate_sent ?? null, template_name: l.template_name ?? null, prop_statuses: l.prop_statuses ?? null, generated_text: l.generated_text ?? null })),
    messages: ledgerMsgs.map((m) => ({ sender: m.sender, text: m.text ?? "", createdAt: m.created_at, isAix: !!m.is_aix_generated, lineMessageId: m.line_message_id })),
    recordedFacts,
  });
  const strategyLedgerText = `${strategyLedger.summary}${buildLedgerLinesForBrain(strategyLedger)}`;
  // 新しいメッセージが少ない時は直近12件で文脈を補う
  const msgs = newMsgs.length >= 6 ? newMsgs : ((recentMsgsRes.data ?? []) as M[]).slice().reverse();
  const latestCustomerTs = [...msgs].reverse().find((m) => m.sender === "customer")?.created_at ?? prev.strategy_msg_ts ?? null;
  const digests = ((digestRes.data ?? []) as Array<{ digest: FreshDigestRow; created_at: string }>).map((r) => r.digest).filter(Boolean);
  const cp = cpRes.data as { summary?: string | null; key_facts?: unknown; conversation_stage?: string | null } | null;
  const pc = pcRes.data as { personality_profile?: string | null; preferences?: string | null; ng_points?: string | null; ai_summary?: string | null; desired_area?: string | null; floor_plan?: string | null; rent_max?: number | null; move_in_time?: string | null } | null;

  // 成約パターン RAG: 人物像＋前回の戦略＋毎回の分析の要点で引く（戦略の文書と同じ構成の問い）。1件の長さを制限して6件まで
  let patternsText = "";
  let topHumanType: string | null = null;
  try {
    const digestGist = digests.map((d) => [d.intent, d.concern, d.cond, d.dir].filter(Boolean).join(" ")).join(" ").slice(0, 400);
    const q = [pc?.personality_profile, pc?.ai_summary?.slice(0, 200), pc?.preferences, prev.closing_strategy, prev.winning_pattern, digestGist, conv.status as string | null]
      .filter(Boolean).join(" ").slice(0, 1500);
    const emb = q.trim() ? await generateEmbedding(q) : null;
    if (emb) {
      const { data: wp, error: wpErr } = await supabase.rpc("match_winning_patterns", { query_embedding: emb, match_count: 6, min_importance: 8 });
      if (wpErr) console.warn(JSON.stringify({ tag: "brain:strategy-rag", conversationId, error: wpErr.message }));
      const rows = ((wp ?? []) as Array<{ pattern: string; closing_action: string | null; notes: string | null; human_type_label: string | null; outcome_type: string; similarity: number }>)
        .filter((w) => w.similarity >= 0.5);
      topHumanType = rows.find((w) => w.human_type_label)?.human_type_label ?? null;
      patternsText = orderWinningPatterns(rows, null, process.env).map((w) => `- ${winningOutcomeTag(w.outcome_type, process.env, w.notes)}${(w.pattern ?? "").slice(0, 140)}${w.closing_action ? ` → 有効: ${w.closing_action.slice(0, 60)}` : ""}${w.notes ? ` / 転換点: ${w.notes.slice(0, 80)}` : ""}`).join("\n");
    }
  } catch (e) {
    console.warn(JSON.stringify({ tag: "brain:strategy-rag", conversationId, error: e instanceof Error ? e.message : String(e) }));
  }
  // 2026-10-13 要約をブレインだけにした: 要約（customer-summary）が winning_pattern に使っていた「人間性が似た成約事例」
  //   （match_reply_knowledge の成約パターン・当たった予測）は match_winning_patterns と別の源 → 戦略にも渡す（STRATEGY_SUMMARY_PATTERNS=off で止める）
  if (strategySummaryPatternsEnabled()) {
    try {
      const condText = [pc?.desired_area, pc?.floor_plan, pc?.rent_max ? `${pc.rent_max}円以下` : null, pc?.preferences].filter(Boolean).join(" ");
      const sp = await fetchWinningPatterns(pc?.personality_profile ?? "", condText);
      const extra = formatSummaryPatternsForStrategy(sp, patternsText);
      if (extra) patternsText = patternsText ? `${patternsText}\n${extra}` : extra;
    } catch (e) {
      console.warn(JSON.stringify({ tag: "brain:strategy-rag-summary", conversationId, error: e instanceof Error ? e.message : String(e) }));
    }
  }

  const digestText = digests.map((d) => {
    const parts = [d.ts ? jstMD(d.ts) : "", d.intent ? `意図:${d.intent}` : "", d.q?.length ? `質問:${d.q.join("／")}` : "", d.concern ? `懸念:${d.concern}` : "",
      d.cond ? `条件変更:${d.cond}` : "", d.hes ? `迷い:${d.hes}` : "", d.emo ? `感情:${d.emo}` : "", d.prop ? `物件:${d.prop}` : "", d.aix ? `AIX:${d.aix}` : "",
      d.sig ? `熱量:${d.sig}` : "", d.timeline ? `時期:${d.timeline}` : "", d.shift ? `戦略が変わる発言:${d.shift}` : ""].filter(Boolean);
    return `- ${parts.join(" ")}`;
  }).join("\n");
  const msgText = msgs.map((m) => `[${m.sender === "customer" ? "顧客" : "スタッフ"} ${jstMD(m.created_at)}] ${(m.text ?? "（画像/添付）").replace(/\n+/g, " ").slice(0, 200)}`).join("\n");
  const keyFacts = Array.isArray(cp?.key_facts) ? (cp!.key_facts as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 10) : [];
  const userText = [
    `今日: ${jstYmdWeekday(nowIso)}／会話のステータス: ${(conv.status as string | null) ?? "不明"}／送付済み物件: お客様に送付 ${(sentRes as { count?: number | null }).count ?? 0}件（グループ共有のみ ${(sentRes as { sharedCount?: number | null }).sharedCount ?? 0}件）`,
    `\n【前回の戦略（JSON・${prev.strategy_msg_ts ? jstYmd(prev.strategy_msg_ts) : "不明"}時点）】\n${JSON.stringify(strategyForPrompt(prev))}`,
    digestText ? `\n【前回の戦略以降の毎回の分析の要点（古い→新しい）】\n${digestText}\n※要点の「AIX:」はブレインが提案した物。実際に押した AIX は次の【この会話で押した AIX】を見る` : "",
    aixFlowText ? `\n【この会話で押した AIX（実際の記録・新→旧）】${aixFlowText}` : "",
    strategyLedgerText.trim() ? `\n【行動台帳（確定事実・我々が実際にしたこと／宣言しただけのこと）】${strategyLedgerText}` : "",
    cp?.summary ? `\n【会話の要点（セーブポイント・最新）】\n${cp.summary}${keyFacts.length ? `\n確定事実: ${keyFacts.join(" ／ ")}` : ""}` : "",
    viewingReportBlockForBrain(viewingReports),
    pc ? `\n【お客様のプロフィール】\n${[pc.personality_profile && `人間性: ${pc.personality_profile}`, pc.preferences && `こだわり: ${pc.preferences}`, pc.ng_points && `NG: ${pc.ng_points}`, pc.desired_area && `エリア: ${pc.desired_area}`, pc.floor_plan && `間取り: ${pc.floor_plan}`, pc.rent_max && `家賃上限: ${pc.rent_max}`, pc.move_in_time && `入居時期: ${pc.move_in_time}`].filter(Boolean).join(" ／ ")}` : "",
    patternsText ? `\n【類似の成約・失注パターン（参考）】\n${patternsText}` : "",
    `\n【${newMsgs.length >= 6 ? "前回の戦略以降のメッセージ" : "直近のメッセージ"}】\n${msgText}`,
  ].filter(Boolean).join("\n");

  // 2026-10-20 決定 209b9a92: DeepSeek に回る時だけ当事者の別名（呼び名・登録名）と他のお客様の呼び名も伏せる（Claude は今のまま）
  const strategyRoutesAlt = willRouteAlt("brain_strategy", { postApply: isPostApplyStatus(conv.status as string | null) });
  const strategyUserText = strategyRoutesAlt
    ? maskPIIForAlt(userText, await loadAltNameMask(conversationId, [customerName]))
    : maskPII(userText, [customerName]);
  const res = await client.messages.create({
    model: BRAIN_MODEL, max_tokens: 2500, thinking: { type: "disabled" },
    system: [{ type: "text" as const, text: STRATEGY_SYSTEM, cache_control: { type: "ephemeral" as const, ttl: "1h" as const } }],
    messages: [{ role: "user", content: strategyUserText }],
  }, {
    // 2026-09-27: 名札と会話 ID を付ける（llm_usage_logs の action・conversation_id が空で、会話ごとの費用＝お客様役の費用表示から漏れていた・1回 約$0.03）。
    //   名札は brain_ で始める＝振り分け（LLM_ALT_ACTIONS の "brain"・テスト用の切り替えのブレイン外し）は名札なしの時（system の先頭で "brain"）と同じ扱い
    headers: {
      [LLM_ACTION_HEADER]: "brain_strategy",
      [LLM_CONVERSATION_HEADER]: conversationId,
      ...(isPostApplyStatus(conv.status as string | null) ? { [LLM_POST_APPLY_HEADER]: "1" } : {}),
    },
  });
  logLlmUsage("brain:strategy", res.usage, { conversationId });
  if (res.stop_reason === "max_tokens") { console.warn("[brain-core] strategy truncated (max_tokens):", conversationId); return null; }
  const raw = res.content.find((c) => c.type === "text")?.text ?? "";
  const fb = raw.indexOf("{"), lb = raw.lastIndexOf("}");
  if (fb < 0 || lb <= fb) return null;
  let p: Record<string, unknown> | null = null;
  try { p = JSON.parse(raw.slice(fb, lb + 1)); } catch { try { p = JSON.parse(escapeControlCharsInStrings(raw.slice(fb, lb + 1))); } catch { p = null; } }
  if (!p) { console.warn("[brain-core] strategy JSON parse failed:", conversationId, raw.slice(0, 200)); return null; }

  const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() && v.trim() !== "null" ? v.trim().slice(0, n) : null);
  const STAGES = ["hearing", "proposing", "viewing", "applying", "contract"];
  const SIG = ["none", "soft", "strong", "peak"];
  const newSignal = typeof p.purchase_signal_level === "string" && SIG.includes(p.purchase_signal_level) ? p.purchase_signal_level : null;
  // 2026-09-23 反証者の指摘: 戦略の項目は家賃交渉の守りを通っていなかった（毎ターン fresh を上書きする一番長く居座る層）。
  //   extractStrategy と同じ sanitizeStrategyFields を通す。お客様が自分から頼んだ時（実送信1通）は残す
  const strategyCustomerAsked = customerAskedRentNegotiation(msgs.filter((m) => m.sender === "customer").map((m) => m.text));
  const guardedFields = sanitizeStrategyFields({
    closing_strategy: str(p.closing_strategy, 300) ?? prev.closing_strategy ?? null,
    winning_pattern: str(p.winning_pattern, 120) ?? prev.winning_pattern ?? null,
    next_steps: Array.isArray(p.next_steps) ? (p.next_steps as unknown[]).filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, 3) : (prev.next_steps ?? null),
  }, { customerAsked: strategyCustomerAsked });
  const next: BrainStrategy = {
    ...guardedFields,
    human_type_label: topHumanType ?? prev.human_type_label ?? null,
    // 2026-09-18: 増分分析（20字）と全体分析（60字）で上限が食い違っていた。どちらも区切りで切る形に揃える
    repeated_concern: truncateAtBoundary(str(p.repeated_concern, 60), 60),
    future_timeline: str(p.future_timeline, 60),
    checkpoint_stage: typeof p.checkpoint_stage === "string" && STAGES.includes(p.checkpoint_stage) ? p.checkpoint_stage : (prev.checkpoint_stage ?? null),
    // 蓄積はリセットしない（設計知見 ae0b17a2）。下げるのは3回に1回のゼロからの作り直しだけ
    purchase_signal_level: maxSignal(prev.purchase_signal_level ?? null, newSignal),
    strategy_msg_ts: latestCustomerTs,
    strategy_analyzed_at: nowIso,
    strategy_count: (prev.strategy_count ?? 1) + 1,
    source: "consolidated",
  };
  // お客様の要約（ai_summary）は戦略の層が書く（今回の発言の層は書かない）
  const summaryText = str(p.ai_summary, 2000);
  const summaryJson = p.ai_summary_json && typeof p.ai_summary_json === "object" ? p.ai_summary_json : null;
  if (pcid && (summaryText || summaryJson)) {
    // 2026-10-13 要約はブレインだけが書く（brain-only-summary.ts）: our_actions 等を残す・予測の記録も書く
    await saveBrainSummary({ propertyCustomerId: pcid, conversationId, summaryText, summaryJson, nowIso }).then(() => {}, () => {});
  }
  return next;
}

type FreshDigestRow = { ts?: string | null; intent?: string | null; q?: string[]; concern?: string | null; cond?: string | null; hes?: string | null; emo?: string | null; aix?: string | null; prop?: string | null; sig?: string | null; dir?: string | null; timeline?: string | null; shift?: string | null };

/**
 * 2026-09-13: ブレインの判断を suggested_aix_meta に書く前の見送り判定（本分析・分析の省略の両方で使う。null＝書いてよい）。
 *   - 分析中にスタッフが返信した・成約等で分析対象外になった → 書かない（送信で消した判断を書き戻さない）。newer=false
 *   - 保存済みの本分析（cached 以外）の方が新しいお客様発言を見ている → 書かない（古い判断で上書きしない）。newer=true
 *     yieldToEqual: 同じ発言を見た本分析があれば譲る（分析の省略の結果で本分析を上書きしない）
 * 行の updated_at は分析と関係ない更新（下書き・フラグ・sync-from-screening）でも変わるので使わない（設計知見「古い結果で上書きしない」は入力の時刻で比べる）
 */
async function brainWriteBlock(
  conversationId: string,
  ourAnalyzedTs: string | null | undefined,
  analysisStartedAt: string,
  opts: { yieldToEqual: boolean },
): Promise<{ reason: string; newer: boolean; existingTs: string | null } | null> {
  const ourTs = ourAnalyzedTs ? Date.parse(ourAnalyzedTs) : NaN;
  const [{ data: currentRow }, { data: staffSentDuring }] = await Promise.all([
    supabase.from("conversations").select("suggested_aix_meta, status").eq("id", conversationId).maybeSingle(),
    supabase.from("messages").select("id").eq("conversation_id", conversationId).eq("sender", "staff")
      .gt("created_at", analysisStartedAt).limit(1),
  ]);
  const nowStatus = (currentRow?.status as string | null) ?? null;
  if ((staffSentDuring?.length ?? 0) > 0) return { reason: "staff_sent_during_analysis", newer: false, existingTs: null };
  if (nowStatus && BRAIN_SKIP_STATUSES.includes(nowStatus)) return { reason: `status=${nowStatus}`, newer: false, existingTs: null };
  const existing = (currentRow?.suggested_aix_meta ?? null) as { analyzed_msg_ts?: string | null; source?: string } | null;
  const existingTs = existing?.analyzed_msg_ts ? Date.parse(existing.analyzed_msg_ts) : NaN;
  if (Number.isFinite(existingTs) && existing?.source !== "cached"
    && (!Number.isFinite(ourTs) || existingTs > ourTs || (opts.yieldToEqual && existingTs >= ourTs))) {
    return { reason: "newer_analysis_exists", newer: true, existingTs: existing?.analyzed_msg_ts ?? null };
  }
  return null;
}

/** 入力の鍵（brain-input-key.ts）を記録から引く。直近 20 通＋最後の AIX の押下。読めなければ例外（呼び出し側は回す側） */
async function loadBrainInputKey(conversationId: string): Promise<string> {
  const [msgs, press] = await Promise.all([
    supabase.from("messages").select("sender, text, created_at").eq("conversation_id", conversationId)
      .order("created_at", { ascending: false }).limit(20),
    supabase.from("aix_usage_logs").select("created_at").eq("conversation_id", conversationId)
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (msgs.error) throw new Error(`messages: ${msgs.error.message}`);
  if (press.error) throw new Error(`aix_usage_logs: ${press.error.message}`);
  return brainInputKeyOf((msgs.data ?? []) as Array<{ sender: string; text: string | null; created_at: string }>, (press.data?.created_at as string | undefined) ?? null);
}

/** true: 分析して書いた / false: 書かなかった・失敗 / "unchanged": 前回の分析から何も届いていないので分析も書き込みもしなかった（保存済みの判断が最新） */
export type BrainRunResult = boolean | "unchanged";

// 2026-09-18 竹内「重複だけ直す」: 同じ会話の分析が走っている間は二重に走らせず、走っている方の結果を返す。
//   戦略層の strategyInFlight と同じ形。同じ出来事で複数の入口（line-webhook / generate-draft-bg-async /
//   send-line-message / brain-sweep）が同時に起動した時の競合を、同一インスタンス内で止める。
const analysisInFlight = new Map<string, Promise<BrainRunResult>>();

export async function analyzeAndSaveBrainMeta(
  conversationId: string,
  // 2026-09-12: スタッフの宣言送信直後（send-line-message）は顧客の新着が無くても cached にせず分析し直す（宣言→AIX の判断のため）
  // inputUpdatedAt: 画像の読み取り完了など、メッセージ数は同じでも中身が変わった時（分析し直す）
  runOpts?: BrainRunOpts,
): Promise<BrainRunResult> {
  const running = analysisInFlight.get(conversationId);
  if (running) {
    console.log(JSON.stringify({ tag: "brain:run-coalesced", conversationId, forced: !!runOpts?.forceIncremental, origin: runOpts?.origin ?? null }));
    return running;
  }
  const task = analyzeAndSaveBrainMetaInner(conversationId, runOpts);
  analysisInFlight.set(conversationId, task);
  try {
    return await task;
  } finally {
    analysisInFlight.delete(conversationId);
  }
}

async function analyzeAndSaveBrainMetaInner(
  conversationId: string,
  runOpts?: BrainRunOpts,
): Promise<BrainRunResult> {
  // 2026-09-24 竹内「22時〜9時のお客さんは分析せずに9時から分析する」: 保険の関門（入口＝bg-async / cron / sweep / webhook で先に止める。ここは名札付きの呼び出しが漏れた時の最後の砦）。
  //   DB 読みゼロで判定。見送りは **false**（"unchanged" にしない: 申込以降など meta が残る会話で古い判断が新鮮なスナップショットとして返り、通知・カレンダーまで動く）。
  //   brain_analyzed_at は打刻しない（打刻すると sweep の30分バックオフに乗り 9:00 の拾いが最大30分遅れる）
  const nightDefer = decideNightDeferNow(runOpts?.origin, undefined, undefined, conversationId);
  if (nightDefer.defer) {
    console.log(JSON.stringify({ tag: "brain:night-defer", stage: "brain-core", conversationId, origin: runOpts?.origin ?? null, until: new Date(nightDefer.until!).toISOString(), reason: nightDefer.reason }));
    return false;
  }
  // 2026-12-08 作業員C（統括役「入れ物の外の点検」(b)）: analyzeAndSaveBrainMetaInner（影の比べ・後ろの処理） は analyzeConversationCore の入れ物の外＝表（rollout_overrides）の段が効かなかった
  //   （BRAIN_SHADOW_COMPARE pct:10 で shadow_brain_runs 0行・runConditionBrain の DESIRED_AREA_STATIONS_STORE／CONDITION_TIERS_STORE も off のまま）。
  //   BRAIN_RUN_STAGE_ENTRY（表で段階・既定 off）の会話だけ、ここでも会話 id と表を入れ物に入れる（答えを変えるのは表の段の付いたスイッチだけ）
  try { const ss = await import("@/app/lib/switch-stage"); if (ss.STAGED_SWITCHES.length && await (await import("@/app/lib/rollout")).stageOnNow("BRAIN_RUN_STAGE_ENTRY", conversationId)) ss.enterSwitchStage(await ss.loadSwitchStageCtx(conversationId)); } catch { /* 入れ物なし＝今まで通り */ }
  const { data: conv, error: selectError } = await supabase
    .from("conversations")
    .select("id, status, updated_at, property_customer_id, auto_send_enabled, line_status, is_hot, is_flagged, conversation_direction, brain_full_analyzed_at, brain_full_msg_count, brain_deep_analyzed_at, brain_deep_msg_count, brain_analyzed_at, last_brain_meta, suggested_aix_meta, customer_name, is_post_apply, brain_strategy")
    .eq("id", conversationId)
    .maybeSingle();
  if (selectError) {
    // B10(Fable5): 旧実装はエラーを握り潰し「会話が存在しない」と区別不能だった
    console.error("[brain-core] conversations select failed:", conversationId, selectError.message);
    return false;
  }
  if (!conv) return false;

  const status = (conv.status as string | null) ?? null;
  if (status && BRAIN_SKIP_STATUSES.includes(status)) return stampSkipped(conversationId, `status=${status}`);
  // 2026-10-07 竹内さんの決定「申込以降は別のツールで対応しているので、申込中・審査中は否決・取り消し・クレームの時だけブレインを回す」（形 (a)・月 約$24→約$3）。
  //   判定は app/lib/post-apply-brain-gate.ts（今のお客様の番の語＋申込へを押した後の否決の文脈）。審査落ち→別物件の切り替えは否決の後を全部回すので取りこぼし0
  //   （scripts/audit-brain-post-apply.ts の F・scripts/audit-post-apply-brain-gate.ts）。申込前に戻した会話（status が申込前）はこの関門に入らない＝今まで通り。
  //   読めない時は回す（今まで通り）。戻す: BRAIN_POST_APPLY_GATE=off
  //   ⚠ 9/12 の「申込中も分析対象」（下のコメント）はこの決定で否決・取り消し・クレームの番だけに狭めた
  //   2026-10-18: status が提案中・内覧のまま遅れていても、記録（申込へ押下・本人確認書類・印＝bg-async と同じ resolvePostApply）で申込以降なら関所に入れる
  //   （lagging＝申込が流れた動き〔③の語・申込前の AIX・物件の URL〕があれば回す）。判定と読み込みは post-apply-brain-gate-server.ts（sweep の対象選びと同じ関数）。
  //   戻す: BRAIN_POST_APPLY_RECORDS=off（status だけ）
  try {
    const gate = await loadPostApplyBrainGate(conversationId, status);
    if (gate) {
      console.log(JSON.stringify({ tag: "brain:post-apply-gate", conversationId, status, run: gate.run, reason: gate.reason, lagging: gate.lagging, origin: runOpts?.origin ?? null }));
      if (!gate.run) return stampSkipped(conversationId, `post_apply_gate:${gate.reason}`);
    }
  } catch (e) {
    console.warn("[brain-core] post-apply gate read failed (run as before):", conversationId, e instanceof Error ? e.message : e);
  }
  // 2026-10-21 竹内さんの決定（ec4d5990）: 2番手で申込中（並行で探す）と明示的に決まった会話は、物件提案中として判断する（申込中の材料の切り替えを外す・DB の status は変えない）。
  //   材料に「2番手で申込中（並行で探す）」の1ブロックを足す。読めなければ今まで通り。戻す REAPPLY_PARALLEL_2ND=off
  let brainStatus = status;
  let parallelSecond = false;
  if (status && PARALLEL_STATUSES.has(status) && parallelSecondEnabled()) {
    try {
      const pf = await loadPostApplyFacts(supabase, conversationId);
      if (parallelSecondActive(pf)) { parallelSecond = true; brainStatus = effectiveStatusForParallel(status, true); console.log(JSON.stringify({ tag: "brain:parallel-2nd", conversationId, status })); }
    } catch (e) { console.warn("[brain-core] parallel-2nd read failed (as before):", conversationId, e instanceof Error ? e.message : e); }
  }
  if (!parallelSecond) brainStatus = await (await import("@/app/lib/post-apply")).brainStatusBeforeDocs(supabase, conversationId, brainStatus); // 2026-12-24 W2（KB 701730c4・APPLICATION_LINE_STATUS_NEEDS_DOCS・既定 off）: 押下だけで申込中になり書類が無い会話は押下の前の status で判断（読めなければそのまま）
  // 2026-09-12 竹内（名無しの権兵衛事例）: 旧「申込以降バッジあり（is_post_apply）→ 分析不要」は廃止。
  //   申込中でもお客様は並行して別の物件の内見・初期費用を聞く（「因みに、昭和グランドハイツ恵比寿の初期費用教えて下さい」→ AIX 見積書送る）。
  //   30日で is_post_apply の会話 13件にスタッフが AIX を 91回押していた（物件オススメ34・物件ピックアップ17・物件確認11・見積書10…）のに、
  //   ブレインは全て skip(stamped) で判断していなかった。status の BRAIN_SKIP_STATUSES（契約・成約以降）と同じく、申込中は分析対象
  //   （conversation-status.ts「applying/screening は brain 分析対象」と同じ考え方）

  // H6(Fable5): ブロック済み/フォロー解除の顧客は分析しない（Haiku浪費 + 無意味な提案の防止）
  const lineStatus = (conv.line_status as string | null) ?? null;
  if (lineStatus === "blocked" || lineStatus === "unfollowed") return stampSkipped(conversationId, `line_status=${lineStatus}`);

  // 2026-10-18 竹内さん「質を落とさずに API を減らす」（本番14日: 同じ入力で毎回の分析が2回回った番 60回・5.4%）:
  //   入力の鍵（最後のお客様の発言・最後のこちらの送信・最後の AIX の押下の時刻＋今のお客様の番の文の指紋・brain-input-key.ts）を引き金ごとにログに残し、
  //   前回の本分析（last_brain_meta.input_key）と同じ鍵なら LLM を呼ばずに前回の判断を使う。
  //   旧の二重の止め（isDuplicateRun 45秒・nothingNewSinceLastAnalysis）は「保存済みの判断（suggested_aix_meta）がある時」しか効かず、
  //   お客様の発言で webhook が判断を消した後・下書きを作らずに終える時の追いかけ（bg-async finishWithoutDraft）・sweep の拾い直し（判断が空のまま残った会話）を素通りしていた。
  //   判断が空なら同じ鍵の前回の判断を戻す（brain-meta-restore の __SHOWN__ の戻しと同じ考え）。鍵が変われば必ず回す・forced（宣言直後・画像の読み取り）は必ず回す。
  //   戻す: BRAIN_INPUT_KEY_REUSE=off（鍵のログは残る）
  const inputKey = await loadBrainInputKey(conversationId).catch((e) => {
    console.warn("[brain-core] input key read failed (run as before):", conversationId, e instanceof Error ? e.message : e);
    return null;
  });
  {
    const lastMetaObj = (conv.last_brain_meta ?? null) as Record<string, unknown> | null;
    const prevKey = typeof lastMetaObj?.input_key === "string" ? (lastMetaObj.input_key as string) : null;
    const forced = !!runOpts?.forceIncremental || !!runOpts?.inputUpdatedAt;
    const reuse = inputKey
      ? decideInputKeyReuse({ key: inputKey, prevKey, prevSource: (lastMetaObj?.source as string | undefined) ?? null, prevAnalyzedAt: (conv.brain_full_analyzed_at as string | null) ?? null, forced, nowMs: Date.now() })
      : { reuse: false, reason: "key_unreadable" };
    console.log(JSON.stringify({ tag: "brain:input-key", conversationId, origin: runOpts?.origin ?? null, forced, key: inputKey, prevKey, reuse: reuse.reuse, reason: reuse.reason, hasSuggestedMeta: !!conv.suggested_aix_meta }));
    if (reuse.reuse && lastMetaObj) {
      if (!conv.suggested_aix_meta) {
        const { error: rsErr } = await supabase.from("conversations")
          .update({ suggested_aix_meta: lastMetaObj, brain_analyzed_at: new Date().toISOString() })
          .eq("id", conversationId).is("suggested_aix_meta", null);
        if (rsErr) {
          console.warn("[brain-core] input-key restore failed (run as before):", conversationId, rsErr.message);
        } else {
          console.log(JSON.stringify({ tag: "brain:input-key-restored", conversationId, origin: runOpts?.origin ?? null, analyzed_msg_ts: lastMetaObj.analyzed_msg_ts ?? null }));
          return "unchanged";
        }
      } else if ((conv.suggested_aix_meta as { source?: string } | null)?.source !== "cached") {
        return "unchanged";
      }
    }
  }

  // 2026-09-18 竹内「重複だけ直す」: 同じ出来事の二重起動（別インスタンスで並走した分）を止める。
  //   上の analysisInFlight は同一インスタンス内だけなので、DB の打刻でも見る。
  //   スタッフの宣言直後（forced）と、保存済みの判断が無い会話は必ず走らせる（fail-open）
  const dupInput = {
    brainAnalyzedAt: (conv.brain_analyzed_at as string | null) ?? null,
    forced: !!runOpts?.forceIncremental || !!runOpts?.inputUpdatedAt,
    hasSuggestedMeta: !!conv.suggested_aix_meta,
    nowMs: Date.now(),
  };
  // 2026-09-27 YUMA 事例: 時刻だけで二重起動と見ると、分析中に届いたお客様の2通目の再分析まで止まる（1通目だけの判断が残る）。
  //   時刻で止まりそうな時だけ、保存済みの判断が最新のお客様の発言を見ているかを1回読む（見ていなければ別の出来事として走らせる）
  let savedMissedLatestCustomer: boolean | undefined;
  if (isDuplicateRun(dupInput)) {
    const { data: lastCustRow } = await supabase.from("messages").select("created_at")
      .eq("conversation_id", conversationId).eq("sender", "customer")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    const seenTs = (m: unknown) => (m as { analyzed_msg_ts?: string | null } | null)?.analyzed_msg_ts ?? null;
    savedMissedLatestCustomer = brainMissedCustomerMessage(
      (lastCustRow?.created_at as string | undefined) ?? null, [seenTs(conv.suggested_aix_meta), seenTs(conv.last_brain_meta)]);
    if (savedMissedLatestCustomer) {
      console.log(JSON.stringify({ tag: "brain:duplicate-run-new-message", conversationId, lastAnalyzedAt: conv.brain_analyzed_at, latestCustomerAt: lastCustRow?.created_at ?? null }));
    }
  }
  if (isDuplicateRun({ ...dupInput, savedMissedLatestCustomer })) {
    console.log(JSON.stringify({
      tag: "brain:duplicate-run-skipped", conversationId,
      lastAnalyzedAt: conv.brain_analyzed_at, windowMs: DUPLICATE_RUN_WINDOW_MS,
    }));
    return "unchanged";
  }

  // B5(Fable5): stale-write 対策のウォーターマーク。連続メッセージで分析A→Bが並走した場合、
  // 古い方（msg2を含まない解析）が後着で勝つのを防ぐ — 書き込み時に updated_at 一致を条件にする
  const watermark = conv.updated_at as string;
  // 2026-09-13: 分析を始めた時刻（書き込み時に「分析中にスタッフが返信した・成約になった」を見分けるのに使う）
  const analysisStartedAt = new Date().toISOString();

  // 分析モードの判定（full / incremental / cached。条件の説明は brain-analysis-mode.ts の先頭。旧「10メッセージに1回のフル分析」ではない）
  const convData = conv as unknown as Record<string, unknown>;
  const lastFullAt = convData?.brain_full_analyzed_at ? new Date(convData.brain_full_analyzed_at as string) : null;
  const lastFullCount = (convData?.brain_full_msg_count as number | null) ?? 0;
  const cachedMeta = (convData?.last_brain_meta ?? null) as Record<string, unknown> | null;
  const customerName = (convData?.customer_name as string | null) ?? undefined;
  // 2026-09-13 2層ブレイン: 会話全体の戦略の層。まだ無い会話は前回の判断（last_brain_meta）から取り出して使い始める
  //   （LLM を呼ばない種まき。移行時に全会話で重い分析が1回ずつ走るのを避ける）。前回の判断も無ければ全項目の分析で作る
  let brainStrategy = BRAIN_LAYER_MODE === "on" ? ((convData?.brain_strategy ?? null) as BrainStrategy | null) : null;
  if (BRAIN_LAYER_MODE === "on" && !brainStrategy && cachedMeta) {
    const seeded = extractStrategy(cachedMeta, "seed_last_meta", 0, new Date().toISOString());
    if (seeded) {
      brainStrategy = seeded;
      void supabase.from("conversations").update({ brain_strategy: seeded }).eq("id", conversationId).is("brain_strategy", null).then(() => {}, () => {});
      console.log(JSON.stringify({ tag: "brain:strategy-seeded", conversationId, from: "last_brain_meta" }));
    }
  }

  // メッセージ総数を取得
  const { count: totalMsgCount, error: countErr } = await supabase
    .from("messages")
    .select("*", { count: "exact", head: true })
    .eq("conversation_id", conversationId);
  if (countErr) {
    // DB不調時に count=0 扱いで needsFull=true になり、全会話で最高コストのfull分析
    // （max_tokens 4000 + 21クエリ）が毎回走るのを防ぐ。brain_analyzed_at だけ打刻して
    // sweep の30分バックオフに乗せる（brain_full_msg_count は書かない = 0汚染防止）
    console.error("[brain-core] messages count query failed:", conversationId, countErr.message);
    await supabase
      .from("conversations")
      .update({ brain_analyzed_at: new Date().toISOString() })
      .eq("id", conversationId);
    return false;
  }

  // 最新顧客メッセージ（緊急キーワード判定用）
  const { data: latestMsg, error: latestMsgErr } = await supabase
    .from("messages")
    .select("text, created_at")
    .eq("conversation_id", conversationId)
    .eq("sender", "customer")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestMsgErr) {
    // latestText="" 誤判定（bypass判定スキップ）や hoursSinceLastMsg=Infinity による
    // 不要なfull昇格を防ぐ。countErr と同じくバックオフ打刻のみで中断
    console.error("[brain-core] latest customer message query failed:", conversationId, latestMsgErr.message);
    await supabase
      .from("conversations")
      .update({ brain_analyzed_at: new Date().toISOString() })
      .eq("id", conversationId);
    return false;
  }

  const latestText = latestMsg?.text ?? "";
  const latestMsgAt = latestMsg?.created_at ? new Date(latestMsg.created_at) : null;
  // 2026-09-12 竹内（あや事例・find-brain-gaps G2）: お客様は「URL」→「こちらです！」のように分けて送る。
  //   旧: 分析し直すかを最後の1通（「こちらです！」）だけで判定 → 物件が届いたことに気づかず cached（前の判断のまま・AIX なし）。
  //   最後のスタッフ発言より後の顧客の連投全体（未返信のまとまり）で判定する（場面の証拠・持込予告・見送りと同じ単位）
  const { data: recentForTurn } = await supabase
    .from("messages")
    .select("sender, text")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(12);
  const latestTurn = unrepliedCustomerTurn((recentForTurn ?? []) as Array<{ sender: string; text: string | null }>);
  const latestTurnText = latestTurn.text || latestText;

  // 2026-09-14 竹内（API の漏れ調査）: 前回の分析から会話に何も届いていなければ、分析も書き込みもしない（保存済みの判断が最新）。
  //   AIX 誘導中の会話を開くたびに同じ発言を分析し直していた（brain-analysis-mode nothingNewSinceLastAnalysis）
  const suggestedNow = (convData?.suggested_aix_meta ?? null) as { analyzed_msg_ts?: string | null } | null;
  if (nothingNewSinceLastAnalysis({
    totalMsgCount: totalMsgCount ?? 0,
    lastAnalyzedMsgCount: (convData?.brain_full_msg_count as number | null) ?? null,
    lastAnalyzedAt: (convData?.brain_full_analyzed_at as string | null) ?? null,
    hasSuggestedMeta: !!suggestedNow,
    suggestedSawLatestCustomer: !brainMissedCustomerMessage(latestMsg?.created_at as string | undefined, [suggestedNow?.analyzed_msg_ts ?? null]),
    latestTurnHasImage: latestTurn.hasImage,
    forced: !!runOpts?.forceIncremental || !!runOpts?.inputUpdatedAt,
    nowMs: Date.now(),
  })) {
    console.log(JSON.stringify({ tag: "brain:mode", conversationId, mode: "unchanged", upgradeReason: null, msgCount: totalMsgCount ?? 0 }));
    return "unchanged";
  }
  const hoursSinceLastMsg = latestMsgAt && lastFullAt
    ? (latestMsgAt.getTime() - lastFullAt.getTime()) / (1000 * 60 * 60)
    : Infinity;

  const msgsSinceLastFull = (totalMsgCount ?? 0) - lastFullCount;
  const hoursSinceLastFull = lastFullAt
    ? (Date.now() - lastFullAt.getTime()) / (1000 * 60 * 60)
    : Infinity;

  const isFullBypass = FULL_BYPASS_RE.test(latestText);
  // 2026-09-12: 条件フォーム（①〜⑧）も必ず分析し直す（条件が来たら AIX【物件ピックアップした】→ AIX モードの自動検索につなげるため cached にしない）
  // 2026-09-12 竹内（KENYOU 事例）: 「フジパレスは無しでお願いします」（送付物件の一部を外した）も必ず分析し直す。
  //   旧: bypass 語彙に無く cached → 1通前（住之江内覧可能でしょうか）の reply_direction・closing_strategy・customer_intent=decision が残り、
  //   返信が「残りの物件を中心に進めさせて頂きます」になった
  const isIncrementalBypass = !isFullBypass && (!!runOpts?.forceIncremental || INCREMENTAL_BYPASS_RE.test(latestText) || PROPERTY_CONDITION_INQUIRY_RE.test(latestText) || isConditionFormMessage(latestText) || !!detectPropertyPass(latestTurnText)
    // 物件そのもの（URL・画像）が未返信の連投に届いた → 必ず分析し直す（募集状況確認・見積書の判断が要る）
    || /https?:\/\//.test(latestTurnText) || latestTurn.hasImage);

  // 3段階モード判定: full / incremental / cached（decideAnalysisMode に切り出し・単体テストあり）
  const msgsSinceDeep = (totalMsgCount ?? 0) - ((convData?.brain_deep_msg_count as number | null) ?? 0);
  const cachedFacts = ((cachedMeta?.action_ledger as { facts?: { propertiesSentCount?: number } } | undefined)?.facts) ?? null;
  const { mode: analysisMode, upgradeReason } = decideAnalysisMode({
    hasCachedMeta: !!cachedMeta,
    totalMsgCount: totalMsgCount ?? 0,
    isFullBypass,
    isIncrementalBypass,
    hoursSinceLastFull,
    hoursSinceLastMsg,
    msgsSinceDeep,
    msgsSinceLastFull,
    latestCustomerText: latestTurnText,
    latestTurnHasImage: latestTurn.hasImage,
    latestCustomerMsgAt: latestMsg?.created_at ?? null,
    prevAnalyzedMsgTs: typeof cachedMeta?.analyzed_msg_ts === "string" ? (cachedMeta.analyzed_msg_ts as string) : null,
    prevAction: typeof cachedMeta?.action === "string" ? (cachedMeta.action as string) : null,
    sentPropertyCount: typeof cachedFacts?.propertiesSentCount === "number" ? cachedFacts.propertiesSentCount : 0,
  });
  console.log(JSON.stringify({ tag: "brain:mode", conversationId, mode: analysisMode, upgradeReason }));

  if (analysisMode === "cached") {
    // キャッシュ返却パス（Sonnet呼び出しなし・required通知は runBrainAndNotify 側で抑制）
    // stale meta: enforcement_level を "optional" に落として強制アクションを抑制
    // 型注釈を明示: Record spread による型チェックすり抜けを塞ぐ（"optional" は SuggestedAixMeta の union に定義済み）
    // 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段1: cached は今回の顧客発言を見ていない判断なので AIX を持ち越さない。
    //   action / check_pattern を空にし reply_mode=auto_reply（conversation-scope のフィールド closing_strategy 等は残す）。
    //   analyzed_msg_ts は古いまま＝generate-reply 側でも stale と判定される
    // 2026-09-13 監査 抜け3: note・reason・template_hint も前回の action に紐づく「前の発言についての判定」なので持ち越さない
    //   （旧: action だけ空にして note は残し、返信生成が「必須の WE DO 宣言」として前回の行動を入れていた）
    const cachedResult: NonNullable<SuggestedAixMeta> = {
      ...(cachedMeta as NonNullable<SuggestedAixMeta>),
      source: "cached",
      enforcement_level: "optional",
      action: "",
      check_pattern: null,
      reply_mode: "auto_reply",
      decision_source: null,
      note: "",
      reason: null,
      template_hint: undefined,
      after_aix_template: undefined,
    };
    // 2026-09-13 監査 抜け4: 省略の書き込みにも旧ウォーターマーク（updated_at 一致）が残っていて、sync-from-screening 等の
    //   無関係な更新で捨てられ、短い返事（お願いします等）の返信生成が判断なし（T3）になっていた。本分析と同じ見送り判定に揃える。
    //   同じ発言を見た本分析がすでにあれば、省略の結果で上書きしない（yieldToEqual）
    const cachedBlock = await brainWriteBlock(conversationId, cachedResult.analyzed_msg_ts, analysisStartedAt, { yieldToEqual: true });
    if (cachedBlock) {
      console.log(JSON.stringify({ tag: "brain:write-skip", conversationId, reason: cachedBlock.reason, mode: "cached" }));
      await supabase.from("conversations").update({ brain_analyzed_at: new Date().toISOString() })
        .eq("id", conversationId)
        .or(`brain_analyzed_at.is.null,brain_analyzed_at.lt.${new Date(Date.now() - 25 * 60 * 1000).toISOString()}`);
      return cachedBlock.newer;
    }
    await supabase
      .from("conversations")
      .update({ suggested_aix_meta: cachedResult, brain_analyzed_at: new Date().toISOString() })
      .eq("id", conversationId);
    return true;
  }

  const isUrgent = Date.now() - new Date(watermark).getTime() <= URGENT_WINDOW_MS;
  // RAG化 Phase1: 前回brain分析のフェーズ・AIX候補（conversation_direction に前回書き込んだ値）を
  // ルール事前フィルタ用の事前シグナルとして渡す（Sonnet 実行前にフェーズは確定できないため）
  const prevDir = ((conv as unknown as Record<string, unknown>).conversation_direction ?? null) as Record<string, unknown> | null;
  // 直近AIXボタン履歴（last_aix_history）は analyzeConversation 内の aixLogs（30件取得）から
  // recentAixSeqText として組み立て済み・meta.last_aix_history に格納されて返る（L2467）。
  // 以前ここで aix_usage_logs を3件再取得して同フィールドを上書きしていたが、
  // 同一ソース・同一フォーマットの完全重複クエリだったため削除（2026-09-02）

  const useFreshLayer = BRAIN_LAYER_MODE === "on" && !!brainStrategy;
  // 2026-10-02 竹内「切り替わるスイッチが必要、そこも判断するようにブレインが…1日でおわらせて、次の日もまた振り出しに戻す」:
  //   今回の発言の層の時だけ、今日のやり取りの数でスイッチを決める（decideCacheWarm・1つの関数）。判断は digest.cw に残す。
  //   BRAIN_CACHE_WARM=off なら数えない。読めない時は OFF（分析は止めない）
  const cacheWarmModeNow = cacheWarmMode();
  const cacheWarm = useFreshLayer && cacheWarmModeNow !== "off"
    ? await loadCacheWarmDecision(conversationId).catch(() => null)
    : null;
  const analyzeOptsMain: NonNullable<Parameters<typeof analyzeConversation>[5]> = {
      autoSendEnabled: conv.auto_send_enabled === false ? false : undefined,
      isHot: (conv.is_hot as boolean | null) ?? false,
      isFlagged: (conv.is_flagged as boolean | null) ?? false,
      prevPhase: typeof prevDir?.current_phase === "string" ? (prevDir.current_phase as string) : null,
      prevAix: typeof prevDir?.suggested_aix_button === "string" ? (prevDir.suggested_aix_button as string) : null,
      customerName,
      prevMeta: cachedMeta as SuggestedAixMeta ?? null,
      // 2026-09-13 2層ブレイン: 戦略があれば今回の発言の層（軽い分析）。無ければ全項目の分析（その結果から戦略を作る）
      mode: useFreshLayer ? "incremental" : analysisMode,
      layer: useFreshLayer ? "fresh" : "combined",
      strategy: useFreshLayer ? brainStrategy : null,
      totalMsgCount: totalMsgCount ?? 0,
      cacheWarm,
      parallelSecond,
  };
  let meta = await analyzeConversation(conversationId, isUrgent, brainStatus, (conv.property_customer_id as string | null) ?? null, "brain", analyzeOptsMain);
  void import("@/app/lib/brain-shadow-server").then((m) => m.scheduleBrainShadow({ conversationId, convStatus: brainStatus, offMeta: meta, args: [conversationId, isUrgent, brainStatus, (conv.property_customer_id as string | null) ?? null, "brain", analyzeOptsMain as unknown as Record<string, unknown>] })).catch(() => undefined); // 2026-12-06 作業員A（影の比べ・BRAIN_SHADOW_COMPARE 既定 off）: 本番の判断の後ろで on の判断を裏で作り記録だけ（待たない・書き込まない）
  // 2026-11-03 読み直しの継ぎ目（brain-recheck.ts・BRAIN_RECHECK=off 既定／shadow＝記録だけ／on）: 下の役（AIX の統括・相談・確かめ）の食い違いを
  //   理由つきで opts.recheck に渡し、統括（ブレイン）が決め直す。普通の番は1回・難しい番だけ最大3回・同じ理由が続いたら止める
  // 2026-11-13 作業員1（S4・BRAIN_MATERIAL_FETCH=on の時だけ）: ブレインが「無い」と書いた材料を決まった取り先から取りに行き、
  //   取れた物は読み直しの口（from:"fetch"）に1回だけ渡す。取れなかった物はスタッフだけの印（meta.material_fetch に記録）
  if (meta && materialFetchOn() && !(meta as unknown as { aix_recheck?: unknown }).aix_recheck) {
    try {
      const mm = ((meta as unknown as { material_missing?: unknown }).material_missing ?? []) as unknown;
      const labels = Array.isArray(mm) ? (mm as unknown[]).filter((x): x is string => typeof x === "string") : [];
      if (labels.length) {
        const { fetchMissingMaterial } = await import("@/app/lib/material-fetch-server");
        const { fetchedMaterialText, materialFetchDigest } = await import("@/app/lib/material-fetch");
        const res = await fetchMissingMaterial(supabase, conversationId, labels);
        const mat = fetchedMaterialText(res);
        (meta as unknown as Record<string, unknown>).material_fetch = materialFetchDigest(res);
        { const got = res.filter((r) => r.facts.length).length; if (got) { const mmF = meta as unknown as Record<string, unknown>; mmF.material_marks = { ...((mmF.material_marks as Record<string, number> | undefined) ?? {}), material_fetch_got: got }; } } // 2026-11-30 作業員A（built_off の印・統括役の決め・印だけ・中身は変えない）（取れた材料の数）
        if (mat) (meta as unknown as Record<string, unknown>).aix_recheck = { from: "fetch", kind: "reread", why: "ブレインが無いと書いた材料を取りに行って取れた", firstAix: (meta as unknown as { action?: string | null }).action ?? null, material: mat };
        console.log(JSON.stringify({ tag: "brain:material-fetch", conversationId, n: labels.length, got: res.filter((r) => r.facts.length).length, staff: res.filter((r) => !r.facts.length).length }));
      }
    } catch (e) { console.warn("[brain-core] material-fetch skipped:", e instanceof Error ? e.message : String(e)); }
  }
  const rcMode = recheckMode();
  if (rcMode !== "off" && meta) {
    const limit = recheckLimit(meta as unknown as Record<string, unknown>);
    let rc = pickRecheck(meta as unknown as Record<string, unknown>);
    let count = 0; const seen = new Set<string>(); const t0 = Date.now(); let last: BrainRecheck | null = rc;
    while (rcMode === "on" && rc && count < limit && !seen.has(recheckSig(rc))) {
      seen.add(recheckSig(rc)); count++;
      const again = await analyzeConversation(conversationId, isUrgent, brainStatus, (conv.property_customer_id as string | null) ?? null, "brain", { ...analyzeOptsMain, recheck: rc }).catch(() => null);
      if (!again) break;
      meta = again; rc = pickRecheck(again as unknown as Record<string, unknown>); if (rc) last = rc;
    }
    const rk = recheckDigest({ mode: rcMode, count, limit, last });
    if (meta && rk) (meta as unknown as Record<string, unknown>).recheck_digest = rk;
    // 2026-11-04 ⑥ 確かめ: 受け渡しの落ち（AIX の統括の答えの無視・読み直しの回り）を digest.hc に1行（記録だけ・conductor-handoff.handoffChecks）
    if (meta && last) {
      const { handoffChecks } = await import("@/app/lib/conductor-handoff");
      const fin = (meta as unknown as { action?: string | null; reply_mode?: string | null });
      const finalAction = fin.action && fin.reply_mode !== "auto_reply" ? String(fin.action) : "reply";
      const deskAnswer = last.kind === "aix" ? (last.key ?? null) : last.kind === "not_aix" || last.kind === "promise" ? "reply" : null;
      const hcRes = handoffChecks({ deskAnswer, finalAction, rechecked: count > 0, recheckCount: count });
      (meta as unknown as Record<string, unknown>).handoff_check = hcRes.digest;
      if (hcRes.drops.length) console.log(JSON.stringify({ tag: "brain:handoff-drop", conversationId, drops: hcRes.drops, hc: hcRes.digest }));
    }
    if (rk) console.log(JSON.stringify({ tag: "brain:recheck-loop", conversationId, rk, ms: Date.now() - t0 }));
  }
  // 2026-09-30 竹内: 今回の連投で決まった内覧が取りやめになっていたら、カレンダーの予定を消す（LLM の結果に依らない決定論・応答は待たせない）
  runViewingCancelIfPending(conversationId);
  if (!meta) {
    // H3(Fable5): 失敗時も brain_analyzed_at を記録 → sweep の30分バックオフに使用。
    // これが無いと決定的に失敗する会話が5分毎に永久リトライされ（最大288 Haiku呼び出し/日/行）、
    // 新しい順ソートのため10件のスタック失敗で sweep 全体が飢餓状態になっていた
    await supabase
      .from("conversations")
      .update({ brain_analyzed_at: new Date().toISOString() })
      .eq("id", conversationId)
      .eq("updated_at", watermark);
    return false;
  }

  // incremental分析の結果は source を brain_incremental にする（full は analyzeConversation の source をそのまま使用）
  // last_aix_history は meta に含まれている（analyzeConversation L2467 で recentAixSeqText を格納済み）
  // 2026-09-13 2層ブレイン: 今回の発言の層は戦略の層と合成して保存する（組み合わせの規則は brain-layers.ts mergeBrainLayers）
  const metaToWriteBase = useFreshLayer
    ? ({ ...(mergeBrainLayers(meta as unknown as Record<string, unknown>, brainStrategy) as unknown as NonNullable<SuggestedAixMeta>), source: "brain_fresh" } as NonNullable<SuggestedAixMeta>)
    : { ...meta, ...(analysisMode === "incremental" ? { source: "brain_incremental" } : {}) };
  // 2026-10-18: この分析が見た入力の鍵（分析の前に引いた物。次の呼び出しが同じ鍵なら LLM を呼ばない）。読めなかった時は書かない＝次は必ず回る
  const metaToWrite: NonNullable<SuggestedAixMeta> = inputKey ? { ...metaToWriteBase, input_key: inputKey } : metaToWriteBase;
  recordConductorDecision(metaToWrite as unknown as Record<string, unknown>, { turnText: latestTurnText, atMs: latestMsgAt?.getTime() ?? null, conversationId }); // 2026-12-25 作業員W2（統括役の決め (a)・統括の判断書 v1）: 番ごとの1枚を meta.conductor_decision に（記録だけ・プロンプトの後＝返信と AIX は変えない・CONDUCTOR_DECISION_RECORD=off で止まる）

  // 2026-09-13 監査 H-4（T3 の解消）: 書き込み条件を「updated_at が分析開始時と同じ」から「すでに保存されている判断より古くない」に変えた。
  //   旧: updated_at は下書き保存・フラグ・hot 昇格など分析と関係ない更新でも変わるため、正しい分析結果まで捨てていた
  //   （本番8時間で7回。お客様の連投で bg-async と webhook のブレインが並走すると両方捨てられ、返信生成の13回中6回がブレインの判断なし＝T3）。
  //   新: 見た顧客発言の時刻（analyzed_msg_ts）で比べ、保存済みの判断の方が新しい発言を見ている時だけ書かない（古い分析が新しい分析を上書きしない＝B5 の本来の目的）。
  //   分析中に新しい発言が来ても、この判断は analyzed_msg_ts 付きで保存し、鮮度（T1/T2）の判定は返信生成側に任せる（新しい発言のブレインが後から上書きする）
  //   ただしスタッフが分析中に返信した時・成約等で分析対象外になった時は書かない（旧ウォーターマークが本来守っていたケース）。
  //   送信時に suggested_aix_meta を消しているのに、送信前の判断を書き戻すと対応済みの AIX がまた出る（UI の鮮度判定は顧客発言基準なので通ってしまう）
  const block = await brainWriteBlock(conversationId, metaToWrite.analyzed_msg_ts, analysisStartedAt, { yieldToEqual: false });
  if (block && !block.newer) {
    console.log(JSON.stringify({ tag: "brain:write-skip", conversationId, reason: block.reason }));
    await supabase.from("conversations").update({ brain_analyzed_at: new Date().toISOString() })
      .eq("id", conversationId)
      .or(`brain_analyzed_at.is.null,brain_analyzed_at.lt.${new Date(Date.now() - 25 * 60 * 1000).toISOString()}`);
    return false; // 送信後の判断は sweep（meta が空の会話を分析）・スタッフ宣言のブレインが改めて出す
  }
  if (block?.newer) {
    console.log(JSON.stringify({ tag: "brain:write-skip", conversationId, reason: block.reason, ours: metaToWrite.analyzed_msg_ts ?? null, existing: block.existingTs }));
    await supabase.from("conversations").update({ brain_analyzed_at: new Date().toISOString() }).eq("id", conversationId);
    return true; // より新しい発言を見た判断がすでに保存済み（呼び出し元はそれを読めばよい）
  }
  // 2026-11-13 作業員8b: 欄の中の .slice で絵文字が片割れになると PostgREST が「Empty or invalid json」で断り、判断が保存されず回り直し続けた
  //   （会話 c40e1625・11/12 だけで 138回）。書く直前に JSON として壊れる文字だけ取り除く（意味は変えない・直した欄はログに出す）
  const dbSafe = sanitizeJsonForDb(metaToWrite);
  if (dbSafe.fixed) console.warn(JSON.stringify({ tag: "brain:meta-json-fixed", conversationId, ...dbSafe.fix }));
  const { data: writtenRows, error } = await supabase
    .from("conversations")
    .update({
      suggested_aix_meta: dbSafe.value,
      brain_analyzed_at: new Date().toISOString(),
      is_hot: true,
      ...(analysisMode === "full" ? {
        brain_deep_analyzed_at: new Date().toISOString(),
        brain_deep_msg_count: totalMsgCount ?? 0,
      } : {}),
      // incrementalとfull両方でbrain_full_*を更新（次回のSkip/incremental判定に使う）
      brain_full_analyzed_at: new Date().toISOString(),
      brain_full_msg_count: totalMsgCount ?? 0,
      last_brain_meta: dbSafe.value,
    })
    .eq("id", conversationId)
    .select("id"); // no-op（0行マッチ）を偽陽性なく検知するために追加
  if (error) {
    // B10(Fable5): スキーマ変更後の型不一致等、恒常的なDB障害を診断可能にする
    console.error("[brain-core] suggested_aix_meta update failed:", conversationId, error.message);
  }
  // actuallyWritten: 実際に1行以上書き込めた場合のみ true（no-op は false）
  // Supabase は 0行マッチでも error=null を返すため writtenRows?.length で判定する
  const actuallyWritten = !error && (writtenRows?.length ?? 0) > 0;
  // 2026-11-03 事実の帳面（CUSTOMER_FACT_LEDGER・既定 shadow）: 判断を書けた時だけ、預けた帳面を1回の upsert で保存（待たない・時間切れはその番を飛ばす）
  if (actuallyWritten) void import("@/app/lib/customer-fact-ledger-server").then(({ flushFactLedger }) => flushFactLedger(conversationId)).catch(() => {});
  if (!actuallyWritten && !error) {
    // 会話の行が見つからなかった（削除等）。sweep の30分バックオフ用に brain_analyzed_at のみ打刻（25分以内の打刻は上書きしない）
    console.warn("[brain-core] analyzeAndSaveBrainMeta: no row written, stamping brain_analyzed_at only:", conversationId);
    await supabase
      .from("conversations")
      .update({ brain_analyzed_at: new Date().toISOString() })
      .eq("id", conversationId)
      .or(`brain_analyzed_at.is.null,brain_analyzed_at.lt.${new Date(Date.now() - 25 * 60 * 1000).toISOString()}`);
  }
  // 脳分析成功時のみチェックポイント作成を fire-and-forget 起動（レスポンスを遅らせない）
  if (actuallyWritten) {
    // 2026-09-13 2層ブレイン: 今回の発言が前回の戦略とずれたか（ずれたら戦略の分析を後ろで起動・毎回の分析の要点にも残す）
    const strategyShift = useFreshLayer
      ? detectStrategyShift({ fresh: meta as unknown as Record<string, unknown>, strategy: brainStrategy, turnText: latestTurnText })
      : null;
    // brain_decision_logs: Brain判断を記録（fail-open: エラーがあってもメイン処理を止めない）
    try {
      const metaObj = meta as Record<string, unknown>;
      const baseRow = {
        conversation_id: conversationId,
        // 2026-09-23 課題③: 初回ガード（action=null）の行は first_contact_pickup を suggested_action に残す（測り方の穴。
        //   これが無く「提案なし」に数えられていた）。decision_source=guard:first_contact のままなので cron/brain-aix-eval の対付けはそのまま効く
        suggested_action: firstContactSuggestedAction(metaObj.action as string | null | undefined, metaObj.first_contact_pickup as string | null | undefined),
        suggested_reply_mode: typeof metaObj.reply_mode === "string" ? metaObj.reply_mode : null,
        suggested_next_steps: Array.isArray(metaObj.next_steps) ? metaObj.next_steps : null,
        enforcement_level: typeof metaObj.enforcement_level === "string" ? metaObj.enforcement_level : null,
        conversation_status: status,
        source: "brain_core",
      };
      // 2026-09-12 段2: cron/brain-aix-eval がスタッフの押した AIX と対にするための列（migrate-schema で追加）
      // 2026-10-08 結果の台帳 段2: 判断した物件の鍵・号室・場面・版（列）と 2択・約束・段階・戦略の要約（digest の tc/pp/cp/cs）。今ある出力を残すだけ（app/lib/brain-decision-ledger.ts）
      const savedMeta = metaToWrite as unknown as Record<string, unknown>;
      const ledgerCols = brainDecisionLedgerCols(savedMeta, latestTurnText, process.env);
      const extendedRow = {
        ...baseRow,
        suggested_check_pattern: typeof metaObj.check_pattern === "string" ? metaObj.check_pattern : null,
        decision_source: typeof metaObj.decision_source === "string" ? metaObj.decision_source : typeof metaObj.decision_source_no_aix === "string" ? `no_aix:${metaObj.decision_source_no_aix}` : null,
        analysis_mode: useFreshLayer ? "fresh" : analysisMode,
        analyzed_msg_ts: typeof metaObj.analyzed_msg_ts === "string" ? metaObj.analyzed_msg_ts : null,
        scene_evidence: metaObj.scene_evidence ? JSON.stringify(metaObj.scene_evidence) : null,
        // 2026-09-13 2層ブレイン: 毎回の分析の要点（戦略の分析が「前回の戦略以降に何があったか」を整理する材料）
        digest: {
          ...toFreshDigest(metaObj, strategyShift),
          // 2026-10-02 温めのスイッチの判断（on/理由/今日のやり取り/閾値/mode/会話専用ブロックの指紋）。戦略の整理は名前の決まった項目だけ読むので材料には入らない
          ...(cacheWarm ? { cw: compactCacheWarm(cacheWarm, cacheWarmModeNow, convPrefixHashOf.get(conversationId) ?? null) } : {}),
          ...brainDecisionDigestExtra(savedMeta),
          // 2026-10-28 気持ちの欄を空にしない（customer-emotion-fill.ts・BRAIN_EMOTION_FILL 既定 on）: 気持ち→気持ちの要約→前の判断の引き継ぎ→言葉の仮の値を emoF に・出どころを emoSrc に。
          //   emo（戦略の整理・お客様のメモの気持ちの流れが読む）は変えない＝判断の材料は今まで通り（記録を足すだけ）
          ...(() => { if (!brainEmotionFillOn()) return {}; const fe = fillCustomerEmotion({ meta: metaObj as never, prevMeta: cachedMeta as never, customerText: latestTurnText }); return fe ? { emoF: fe.value, emoSrc: fe.source } : {}; })(),
        },
      };
      let { error: insErr } = await supabase.from("brain_decision_logs").insert({ ...extendedRow, ...ledgerCols });
      // 段2 の列（building_key 等）がまだ無い環境では、その列だけ外して入れ直す（判断ログの他の列を失わない）
      if (insErr) ({ error: insErr } = await supabase.from("brain_decision_logs").insert(extendedRow));
      convPrefixHashOf.delete(conversationId);
      if (insErr) {
        // 列がまだ無い環境（migrate-schema 未実行）でも判断ログを失わない
        console.warn("[brain-core] brain_decision_logs insert (extended) failed, retry base columns:", conversationId, insErr.message);
        await supabase.from("brain_decision_logs").insert(baseRow);
      }
    } catch (e) {
      console.warn("[brain-core] brain_decision_logs insert failed:", conversationId,
        e instanceof Error ? e.message : String(e));
    }
    // 2026-09-13 2層ブレイン: 戦略の層の更新
    //   全項目の分析だった（戦略がまだ無かった）→ その結果から戦略を作る
    //   今回の発言の層だった → 戦略が変わる発言・前回の戦略から10件・72時間なら戦略の分析を後ろで起動（返信は待たせない）
    if (BRAIN_LAYER_MODE === "on") {
      try {
        if (!useFreshLayer) {
          const seeded = extractStrategy(metaToWrite as unknown as Record<string, unknown>, "combined", brainStrategy?.strategy_count ?? 0, new Date().toISOString());
          if (seeded) await saveBrainStrategy(conversationId, seeded, { patchMeta: false });
        } else {
          const [{ count: sinceCount }, { data: newerReport }] = await Promise.all([
            supabase.from("messages").select("id", { count: "exact", head: true })
              .eq("conversation_id", conversationId).eq("sender", "customer")
              .gt("created_at", brainStrategy?.strategy_msg_ts ?? "1970-01-01T00:00:00Z"),
            // 2026-09-15 竹内（yasuki 事例）: 内覧の内容が戦略より新しい＝対面で分かった事情が戦略に入っていない → 戦略を作り直す
            supabase.from("viewing_history").select("id").eq("conversation_id", conversationId)
              .gt("viewing_report_at", brainStrategy?.strategy_analyzed_at ?? "1970-01-01T00:00:00Z").limit(1),
          ]);
          const shiftOrReport = strategyShift ?? ((newerReport ?? []).length > 0 ? "viewing_report" : null);
          const refresh = decideStrategyRefresh({ strategy: brainStrategy, customerMsgsSinceStrategy: sinceCount ?? 0, nowMs: Date.now(), shift: shiftOrReport });
          // 2026-11-10 作業員8: この分析より新しいお客様の発言が既にある番は、戦略の分析を次の分析に任せる（brain-layers.decideStrategyStaleDefer・BRAIN_STRATEGY_STALE_DEFER 既定 shadow＝記録だけ・on で見送る）
          const staleDefer = await decideStrategyStaleDefer({
            mode: strategyStaleDeferMode(), kind: refresh.kind, analyzedMsgTs: metaToWrite.analyzed_msg_ts ?? null,
            loadLatestCustomerTs: async () => {
              const { data } = await supabase.from("messages").select("created_at").eq("conversation_id", conversationId).eq("sender", "customer")
                .order("created_at", { ascending: false }).limit(1).maybeSingle();
              return (data?.created_at as string | undefined) ?? null;
            },
          });
          console.log(JSON.stringify({ tag: "brain:strategy-decision", conversationId, kind: refresh.kind, reason: refresh.reason, sinceCount: sinceCount ?? 0, shift: shiftOrReport, ...(staleDefer.stale != null ? { stale: staleDefer.stale, deferred: staleDefer.skip } : {}) }));
          if (refresh.kind !== "none" && !staleDefer.skip) scheduleStrategyRefresh(conversationId, refresh.kind, refresh.reason ?? "");
        }
      } catch (e) {
        console.warn("[brain-core] strategy layer update failed:", conversationId, e instanceof Error ? e.message : String(e));
      }
    }
    // ── brain_learning_queue: 学習キュレーター登録（fire-and-forget・awaitしない）──
    // enforcement_level → quality_score: required=8 / recommended=6、incremental分析は-2。
    // score >= 5 のみ登録（低品質対話からの学習を防止）。conversation_id UNIQUE upsert で重複防止。
    // supabase-js は reject しないため .then() のみで安全（メインフローを一切ブロックしない）。
    {
      const m = meta as Record<string, unknown>;
      const baseScore = m.enforcement_level === "required" ? 8 : m.enforcement_level === "recommended" ? 6 : 4;
      const qualityScore = baseScore - (analysisMode === "incremental" ? 2 : 0);
      // 2026-09-27 竹内: テスト用の会話（YUMA）は学習キュレーター（corpus2skill）に入れない
      if (qualityScore >= 5 && !isTestConversation(conversationId)) {
        const patternTags = [
          typeof m.hesitancy_pattern === "string" ? `hesitancy:${m.hesitancy_pattern}` : null,
          typeof m.checkpoint_stage === "string" ? `stage:${m.checkpoint_stage}` : null,
          typeof m.recommended_tone === "string" ? `tone:${m.recommended_tone}` : null,
          typeof m.action === "string" && m.action ? `action:${m.action}` : null,
        ].filter((t): t is string => t !== null);
        void supabase
          .from("brain_learning_queue")
          .upsert({
            conversation_id: conversationId,
            quality_score: qualityScore,
            pattern_tags: patternTags,
            brain_context: {
              action: m.action ?? null,
              enforcement_level: m.enforcement_level ?? null,
              checkpoint_stage: m.checkpoint_stage ?? null,
              hesitancy_pattern: m.hesitancy_pattern ?? null,
              reply_mode: m.reply_mode ?? null,
              template_hint: m.template_hint ?? null,
              repeated_concern: m.repeated_concern ?? null,
              recommended_tone: m.recommended_tone ?? null,
              urgency_appropriate: m.urgency_appropriate ?? null,
              analysis_mode: analysisMode,
              conversation_status: status,
            },
            novelty_signal: typeof m.repeated_concern === "string" ? m.repeated_concern : null,
            processed_by_corpus2skill: false,
            updated_at: new Date().toISOString(),
          }, { onConflict: "conversation_id" })
          .then(({ error: qErr }) => {
            if (qErr) console.warn("[brain-core] brain_learning_queue upsert failed:", conversationId, qErr.message);
          });
      }
    }
    // ── conversation_direction フェーズ変化検知と更新 ─────────────────────────
    // brain分析が成功した場合のみ実行。フェーズ変化が無い場合・スタッフ手動修正中はスキップ。
    // 失敗しても fire-and-forget なのでメインフローへの影響なし。
    try {
      // STEP A: applying_pattern カテゴリの最重要ナレッジを取得
      const { data: applyingPatterns } = await supabase
        .from("ai_reply_knowledge")
        .select("id, title, content")
        .eq("category", "applying_pattern")
        .gte("importance", 8)
        .order("importance", { ascending: false })
        .limit(1);
      const bestPattern = applyingPatterns?.[0] ?? null;

      // STEP B: brain分析結果からフェーズを推定
      // P7: conversations.status（webhookが機械検証で立てる）を最優先ソースとして渡す
      // 申込経験者判定: ①現ステータスが申込以降（applying/screening/closed_lost）
      // ②sent_properties に applicant_rank が存在（申込フォーマット提出実績。2番手・審査落ち含む）
      // → hearing 降格を抑止して proposing 維持（最ホット顧客の最コールド扱いバグ防止）
      let hasApplicationHistory = ["applying", "screening", "closed_lost"].includes(status ?? "");
      const phasePropertyCustomerId = (conv.property_customer_id as string | null) ?? null;
      if (!hasApplicationHistory && phasePropertyCustomerId) {
        const { count: rankCount } = await supabase
          .from("sent_properties")
          .select("*", { count: "exact", head: true })
          .eq("property_customer_id", phasePropertyCustomerId)
          .not("applicant_rank", "is", null);
        hasApplicationHistory = (rankCount ?? 0) > 0;
      }
      // 2026-09-27 竹内「この問題直して大丈夫」（穴:G1）: 旧 detectPhaseFromBrainMeta は戦略の文の語で決めていた（「…申込へつなげる」で applying・「再・また・別」で hearing）。
      //   本番30日で applying 37件中12件がブレインの段階と食い違い、YUMA では内覧調整中に applying・内覧確定後に hearing だった。
      //   → 保存する判断（今回の層＋戦略の層を合成・customer-state で補正済み）の段階から決める（app/lib/brain-stage.ts resolveDirectionPhase）
      const newPhase = resolveDirectionPhase({
        checkpointStage: (metaToWrite as Record<string, unknown>).checkpoint_stage as string | null | undefined,
        status,
        hasApplicationHistory,
      });

      // STEP C: 既存 conversation_direction を取得（conv には conversation_direction を select 済み）
      const convAsRecord = conv as unknown as Record<string, unknown>;
      const existingDir = (convAsRecord?.conversation_direction ?? null) as Record<string, unknown> | null;

      // STEP D: スキップ判定
      // P1バグ修正(抜け穴対策): 旧条件は「フェーズが変わった時だけ」更新していたため、
      // viewing フェーズ内のサブフェーズ遷移（confirmed_future → today → after_viewing）と
      // is_hot が日付の経過だけでは絶対に更新されなかった（内覧当日のホット表示・
      // greeting_viewing 提案・内覧後フォロー遷移が構造的に死んでいた）。
      // viewing はフェーズ変化が無くても常時再計算する。
      const phaseChanged = existingDir?.current_phase !== newPhase;
      if (!existingDir?.manually_overridden && (phaseChanged || newPhase === "viewing")) {
        // STEP E: 新しい direction を構築して UPDATE
        const phaseOrder = ["hearing", "proposing", "viewing", "applying"];
        const newIdx = phaseOrder.indexOf(newPhase);
        const metaRecord = meta as Record<string, unknown>;

        // 改善1/2/3: viewing フェーズは内覧予定テーブルを参照して細かいサブフェーズを決定
        // suggested_aix_button / viewing_scheduled_at / viewing_phase_detail を動的に設定する
        type ViewingRow = { viewing_date: string; viewing_time: string | null; status: string | null };
        let viewingScheduledAt: string | null = null;
        let viewingPhaseDetail: "today" | "after_viewing" | "scheduling" | "confirmed_future" | null = null;
        // 診断修正(内覧バナー誤表示): 顧客の反応待ち中は viewing_invite を出さないため null を許容
        let suggAixButton: string | null;
        let isHot = false;

        // JST 今日の日付を YYYY-MM-DD で取得（UTC+9 を手動計算）
        // viewing 分岐と全フェーズ共通の calendar_events is_hot 補完の両方で使用
        const todayJst = jstYmd();

        // P6(抜け穴対策): brain(Haiku)が提案し品質ゲートを通過したAIXアクション（meta.action）を
        // 決定論デフォルトより優先する統一規則。viewing だけは内覧テーブル由来の決定論を最優先
        // （確実なデータソースのため）。これにより成約実績最多の estimate_sheet や
        // acknowledge_check / followup_revive / property_search 等も suggested_aix_button に
        // 出現可能になる（旧実装はフェーズ決定論のみで、これらのボタンは構造的に絶対出なかった）。
        const brainAix = typeof metaRecord.action === "string" && metaRecord.action && AIX_BRAIN_NOTES[metaRecord.action]
          ? (metaRecord.action as string)
          : null;

        if (newPhase === "viewing") {
          // viewing_history を優先取得・存在しなければviewingsにフォールバック（後方互換）
          const { data: historyRaw } = await supabase
            .from("viewing_history")
            .select("scheduled_date, scheduled_time, status, property_name, property_address")
            .eq("conversation_id", conversationId)
            .order("scheduled_date", { ascending: false })
            .limit(10);
          const allViewings: ViewingRow[] = historyRaw && historyRaw.length > 0
            ? historyRaw.map(h => ({ viewing_date: h.scheduled_date, viewing_time: h.scheduled_time, status: h.status }))
            : await supabase
                .from("viewings")
                .select("viewing_date, viewing_time, status")
                .eq("conversation_id", conversationId)
                .order("viewing_date", { ascending: false })
                .limit(10)
                .then(r => (r.data ?? []) as ViewingRow[]);

          // 最も近い未来・今日の scheduled 内覧（昇順ソートして最初の1件）
          // P8修正(抜け穴対策): status=null の未来内覧も upcoming として扱う。
          // 旧条件（status === "scheduled" 必須）では status 未設定の未来内覧が
          // upcoming にも past（過去日付条件）にも入らず「scheduling」へ落ち、
          // 日程確定済みなのに viewing_invite（日程調整）を再提案していた。
          const upcomingViewing = allViewings
            .filter(v => (v.status === "scheduled" || v.status == null) && v.viewing_date >= todayJst)
            .sort((a, b) => a.viewing_date.localeCompare(b.viewing_date))[0] ?? null;

          // 最も最近の過去内覧（done または scheduled で過去日付・cancelled は除外）
          const pastViewing = allViewings
            .filter(v => v.status === "done" || (v.status !== "cancelled" && v.viewing_date < todayJst))
            .sort((a, b) => b.viewing_date.localeCompare(a.viewing_date))[0] ?? null;

          if (upcomingViewing) {
            // 内覧日確定あり（今日または未来）
            const vDate = upcomingViewing.viewing_date;
            const vTime = upcomingViewing.viewing_time ? String(upcomingViewing.viewing_time).slice(0, 5) : null;
            viewingScheduledAt = vTime ? `${vDate}T${vTime}:00+09:00` : `${vDate}T00:00:00+09:00`;
            if (vDate === todayJst) {
              // 内覧当日 → greeting_viewing（当日挨拶）
              viewingPhaseDetail = "today";
              suggAixButton = "greeting_viewing";
              isHot = true;
            } else {
              // 内覧日確定・未来
              viewingPhaseDetail = "confirmed_future";
              // 2026-09-30（穴:G6）: viewing_history の未来の行は AIX【待ち合わせ場所】の送信で作られる（sent-facts）。
              //   旧はそれを見て「確定済み未来 → meeting_place」＝送った後にもう一度待ち合わせを勧めていた。
              //   待ち合わせを送ってあれば勧めない（ブレインが今回 meeting_place を選んだ＝変更の依頼の時だけ出す）。手で入れた予定（待ち合わせ未送信）は従来どおり
              const { data: mpRows } = await supabase.from("aix_usage_logs").select("id").eq("conversation_id", conversationId)
                .eq("aix_type", "meeting_place").gte("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString()).limit(1);
              suggAixButton = (mpRows?.length ?? 0) > 0 ? (brainAix === "meeting_place" ? "meeting_place" : null) : "meeting_place";
            }
          } else if (pastViewing) {
            // 内覧済み → greeting_viewing（内覧後フォロー）
            const vDate = pastViewing.viewing_date;
            const vTime = pastViewing.viewing_time ? String(pastViewing.viewing_time).slice(0, 5) : null;
            viewingScheduledAt = vTime ? `${vDate}T${vTime}:00+09:00` : `${vDate}T00:00:00+09:00`;
            viewingPhaseDetail = "after_viewing";
            suggAixButton = "greeting_viewing";
          } else {
            // 内覧日未確定 → 原則 viewing_invite（日程調整）。
            // ただし顧客の直近メッセージに「待ち合わせ場所変更」シグナルがある場合は
            // meeting_place を優先する（Case2対策: 内覧がチャット上でのみ確定し
            // viewings/viewing_history に未登録だと空テーブル→scheduling に落ち、
            // 場所変更依頼に viewing_invite を誤提案していた）。
            // brainAix が meeting_place の場合も同様に尊重する（viewing 分岐は従来
            // brainAix を一切参照せずHaikuの正解を潰していた）。
            const { data: recentCustMsgs } = await supabase
              .from("messages")
              .select("text")
              .eq("conversation_id", conversationId)
              .eq("sender", "customer")
              .order("created_at", { ascending: false })
              .limit(3);
            const recentText = (recentCustMsgs ?? []).map((m) => m.text ?? "").join("\n");
            // シグナル: ①場所・待ち合わせの明示的変更 ②移動困難+代替場所提案の組み合わせ
            // （単なる「間に合わない」だけでは発動しない＝内覧キャンセルと混同しないため②はAND条件）
            const placeChangeSignal =
              /(場所|待ち合わせ|集合).{0,10}(変更|変え)/.test(recentText) ||
              /(駅|口).{0,6}(でもいい|の方が|に変更|でお願い)/.test(recentText) ||
              (/(行けな|行くの間に合|間に合いそうにな|間に合わな|来られな|来れな|向かえな)/.test(recentText) &&
                /(の方でもいい|でもいいですか|でも大丈夫|に変更|でお願い|はどうですか)/.test(recentText));
            if (brainAix === "meeting_place" || placeChangeSignal) {
              viewingPhaseDetail = "confirmed_future";
              suggAixButton = "meeting_place";
            } else {
              // 診断修正(内覧バナー誤表示): viewing_invite は「顧客の反応」が前提のアクション。
              // 最終メッセージがスタッフ送信（物件送付直後・返信直後＝顧客の反応待ち）の場合は
              // 何も提案しない（null）。顧客が返信すれば webhook 経由の再分析でガードを通過し、
              // 正当な viewing_invite は従来どおり提案される
              // 退去予定/入居中検出（旧 redirectMoveOut 相当）のため text も取得し、
              // スタッフ送信を含む直近10件で判定する（limit 1 → 10 に拡張）
              const { data: lastMsgRows } = await supabase
                .from("messages")
                .select("sender, text")
                .eq("conversation_id", conversationId)
                .order("created_at", { ascending: false })
                .limit(10);
              // 退去予定/入居中物件では現地内覧不可 → 申込誘導へ差し替え
              const schedMoveOut = moveOutBlocksViewing(lastMsgRows ?? [], "newest_first");
              viewingPhaseDetail = "scheduling";
              suggAixButton = lastMsgRows?.[0]?.sender === "customer"
                ? (schedMoveOut ? "application_push" : "viewing_invite")
                : null;
            }
          }

        } else {
          // P5(成約データ反映): brainAix（Haiku提案・品質ゲート通過済み）が無い場合、
          // フェーズ決定論デフォルトに落ちる前に applying_pattern 由来の信号ベース判定を挟む。
          // 優先順位: brainAix > 信号ベース（成約実績順） > フェーズ別デフォルト。
          // 既存の決定論（viewing の内覧テーブル最優先・brainAix 優先）は一切変えない。
          // 品質ゲートバイパス対策(2026-08): analyzeConversation が SOURCE_ACCEPT_RATE ゲートで
          // finalAix を抑制した場合、ここでの fallback 再実行が同じ低品質アクションを
          // suggested_aix_button に復活させていた（スタッフへの低品質誘導）。
          // ゲート抑制時は fallback を丸ごとスキップし suggested_aix_button を書かない。
          // ※ 初回接触 null 化・提案なし等の他の null 理由は従来どおり fallback で補完する。
          const aixSuppressed = metaRecord.aix_suppressed_by_accept_rate === true;
          // 二重実行回避: analyzeConversation 側で fallback 実行済みなら、その結果（ゲート適用前の値）を
          // 持ち回りで再利用する（6本のDBクエリ×2 → ×1）。未実行時（Haiku提案がガードで null 化された
          // ケース等）のみ従来どおり再実行する。
          const carriedSignalAix: string | null | undefined = metaRecord.signal_aix_ran === true
            ? (typeof metaRecord.signal_aix_result === "string" && AIX_BRAIN_NOTES[metaRecord.signal_aix_result]
                ? (metaRecord.signal_aix_result as string)
                : null)
            : undefined; // undefined = 1回目未実行 → 再実行が必要
          if (aixSuppressed) {
            suggAixButton = null;
          } else {
            const signalAix = brainAix
              ? null
              : carriedSignalAix !== undefined
                ? carriedSignalAix
                : await detectSignalBasedAixFallback(
                    conversationId,
                    (conv.property_customer_id as string | null) ?? null,
                    newPhase,
                  );
            if (newPhase === "applying") {
              suggAixButton = brainAix ?? signalAix ?? "application_push";
            } else if (newPhase === "proposing") {
              suggAixButton = brainAix ?? signalAix ?? "property_send";
            } else {
              suggAixButton = brainAix ?? signalAix ?? "condition_hearing";
            }
          }
        }

        // calendar_events から今日この会話に紐づく内覧予定を確認 → is_hot 補完
        // viewings テーブルで today が検出されなかった場合でも calendar 側に当日予定があれば is_hot = true。
        // 優先度3(抜け穴対策): 旧実装は viewing フェーズ限定だったため、フェーズ誤判定で
        // applying 等になった当日内覧顧客がホット化しなかった。全フェーズで補完する。
        if (!isHot) {
          try {
            const todayStartUTC = new Date(`${todayJst}T00:00:00+09:00`).toISOString();
            const todayEndUTC = new Date(`${todayJst}T23:59:59+09:00`).toISOString();
            // 2026-11-21 作業員N2（VIEWING_CONFIRMED_ONLY・既定 off）: 今日の viewing の予定には、ブレイン自身が viewing_invite の判断で置く
            //   「内覧調整」の終日タスクと候補の【時間確保】も入る＝内覧の誘いを決めただけの会話が今日の内覧としてホットになっていた。on の時は決まった内覧だけ
            const vco = await import("@/app/lib/viewing-confirmed");
            const { data: calToday } = await supabase
              .from("calendar_events")
              .select("id, all_day, title, notes")
              .eq("conversation_id", conversationId)
              .eq("event_type", "viewing")
              .gte("start_at", todayStartUTC)
              .lte("start_at", todayEndUTC)
              .limit(vco.viewingConfirmedOnlyOn() ? 20 : 1);
            const calRows = (calToday ?? []) as Array<{ all_day: boolean | null; title: string | null; notes: string | null }>;
            if ((vco.viewingConfirmedOnlyOn() ? calRows.filter((e) => vco.isConfirmedViewingEvent(e)) : calRows).length > 0) isHot = true;
          } catch {
            // calendar_events が取得できなくても処理を続行
          }
        }

        const newDirection = {
          template_id: bestPattern?.id ?? null,
          pattern_title: bestPattern?.title ?? "デフォルト道筋",
          approach_mode: (newPhase === "applying" || newPhase === "viewing") ? "active" : "watchful",
          direction_summary: String(metaRecord.closing_strategy ?? "申込まで丁寧にリード"),
          current_phase: newPhase,
          phases_plan: phaseOrder.map((ph, i) => ({
            phase: ph,
            label: ["条件ヒアリング", "物件提案", "内覧調整", "申込"][i],
            staff_action: ["希望条件を確認", "条件に合う物件を提案", "内覧日程を調整", "申込書類を案内"][i],
            status: i < newIdx ? "done" : i === newIdx ? "current" : "pending",
          })),
          // 2026-09-27: 戦略の文（next_steps）の語で定型文に置き換えない。ブレインの手順のうち（完了）でない最初の物をそのまま（app/lib/brain-stage.ts resolveNextStaffAction）
          next_staff_action: resolveNextStaffAction({ nextSteps: metaRecord.next_steps, phase: newPhase, viewingDetail: viewingPhaseDetail }),
          suggested_aix_button: suggAixButton,
          viewing_scheduled_at: viewingScheduledAt,
          viewing_phase_detail: viewingPhaseDetail,
          is_hot: isHot,
          matched_at: (existingDir?.matched_at as string | undefined) ?? new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        await supabase
          .from("conversations")
          .update({ conversation_direction: newDirection })
          .eq("id", conversationId);
      }
    } catch (dirErr) {
      console.warn("[brain-core] conversation_direction update failed:", conversationId,
        dirErr instanceof Error ? dirErr.message : dirErr);
    }

    try {
      after(() => maybeCreateCheckpoint(conversationId, customerName));
    } catch {
      // リクエストコンテキスト外（テスト/スクリプト実行）では after() が使えないためフォールバック
      void maybeCreateCheckpoint(conversationId, customerName).catch(() => {});
    }
    // 2026-10-08 お客様のメモ: 前回読んだ所より後の新しい通だけ DeepSeek で読み差分を当てる（customer-memo-server.refreshCustomerMemoLlm・CUSTOMER_MEMO_LLM=off）
    // 2026-10-28 送った事の重要な5つを台帳からメモへ写す（LEDGER_MEMO_SYNC=on の時だけ・決まった手順・LLM なし）
    const memoRefresh = () => import("@/app/lib/customer-memo-server").then(async (m) => { await m.syncLedgerMemo(conversationId); await m.refreshCustomerMemoLlm(conversationId); }).then(() => {}, () => {});
    try { after(memoRefresh); } catch { void memoRefresh(); }
  }
  return actuallyWritten; // 実際に書き込んだ時だけ true（偽陽性の根本修正）
}

// ── brain直列アーキテクチャ（2026-08）────────────────────────────────────────
// 呼び出し元:
//   - generate-draft-bg-async: after() の入り口で await → 返却スナップショットを
//     generate-reply の brainMetaDirect に直接渡す（DB再フェッチ・書き込み競合の解消）
//   - line-webhook: bg-async がステータス起因でdraft生成ごとスキップする会話
//     （申込以降）のみ、従来どおり webhook 側で実行（required通知の消滅防止）

// AIXアクション日本語ラベル（required通知のリッチ化用・旧line-webhook L43から移設）
export const AIX_LABEL_JP: Record<string, string> = {
  property_recommendation: "物件オススメ送信",
  property_send: "物件を送る",
  viewing_invite: "内覧誘導",
  application_push: "申込促進",
  property_check_result: "物件確認",
  estimate_sheet: "見積書送付",
  meeting_place: "待ち合わせ確定",
  acknowledge_check: "反応確認",
  followup_revive: "追客フォロー",
  condition_hearing: "条件ヒアリング",
  cost_explain: "初期費用の説明",
  cost_breakdown: "初期費用について",
  phone_call: "電話をかける",
  guarantor_info: "保証会社について",
};

/** generate-reply の fetchReplyModeGate 返却値と同形のスナップショット */
export type BrainGateSnapshot = {
  meta: SuggestedAixMeta;
  customerName: string;
  conversationDirection: Record<string, unknown> | null;
  brainAnalyzedAt: string | null;
};

/**
 * 脳分析 → meta保存 → enforcement_level==="required" ならスタッフグループ通知 →
 * 保存直後の gate スナップショットを返す。
 *
 * 返り値の契約:
 *   - 分析が成功した場合のみスナップショットを返す（呼び出し元は generate-reply の
 *     brainMetaDirect にそのまま渡してよい = 自分で今書いた値なので鮮度保証あり）
 *   - 分析失敗・対象外・DB読み取り失敗は null → 呼び出し元は brainMetaDirect を渡さず
 *     従来の generate-reply 側 DBフェッチにフォールバックすること
 *     （チェックポイントBの「Step1後の再確認」で brain-sweep の補填を拾える余地を残す）
 */
// 2026-09-13 監査 M-9: 同じ会話のブレインが同時に何本も走っていた（画像の連投で1リクエスト内に7本・bg-async と webhook の並走）。
//   ブレイン入力費用の約2割が無駄で、並走した結果が互いを捨てる T3 の原因にもなっていた。
//   同じプロセス内では1会話1本にし、実行中に来た呼び出しはその結果を待つ。実行開始後に新しいメッセージ（顧客の発言・スタッフの宣言）が
//   届いていた時だけ、終わった後に1回だけ分析し直す（同じメッセージへの重複呼び出しは1本で済ませる。別インスタンス同士は上の「古い判断で上書きしない」で守る）
const brainRunsInFlight = new Map<string, { promise: Promise<BrainRunResult>; rerun: boolean; force: boolean; mustRerun: boolean; startedAt: number }>();

/** 2回の実行結果をまとめる（書いた > 何も届いていない > 書かなかった） */
function mergeBrainRunResults(a: BrainRunResult, b: BrainRunResult): BrainRunResult {
  if (a === true || b === true) return true;
  if (a === "unchanged" || b === "unchanged") return "unchanged";
  return false;
}

/**
 * ブレインの実行オプション。inputUpdatedAt: メッセージの中身が書き換わった時刻（画像の読み取り完了）。それより前に始まった実行は中身を見ていないので、終わった後に分析し直す
 * origin: 起動した理由の名札（2026-09-24 竹内「22時〜9時のお客さんは分析せず」）。夜（JST 22〜9）はお客様起点の自動（customer_message / image_read / ui / cron / sweep）だけ見送り、
 *   staff（再生成ボタン・宣言送信）は夜も動く。forceIncremental / inputUpdatedAt から推定しない（画像の inputUpdatedAt はお客様起点＝forced でもスタッフではない）。未指定は走る（fail-open）
 */
export type BrainRunOpts = { forceIncremental?: boolean; inputUpdatedAt?: number; origin?: BrainOrigin };

/** 実行中の分析が読み込んだ後に届いたメッセージ（顧客・スタッフとも）があるか（時計のずれを見込んで1秒手前から見る） */
async function hasMessageSince(conversationId: string, sinceMs: number): Promise<boolean> {
  const { data } = await supabase.from("messages").select("id").eq("conversation_id", conversationId)
    .gt("created_at", new Date(sinceMs - 1000).toISOString()).limit(1);
  return (data?.length ?? 0) > 0;
}

async function hasNewerCustomerMessage(conversationId: string): Promise<boolean> {
  const [{ data: conv }, { data: latest }] = await Promise.all([
    supabase.from("conversations").select("suggested_aix_meta").eq("id", conversationId).maybeSingle(),
    supabase.from("messages").select("created_at").eq("conversation_id", conversationId).eq("sender", "customer")
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const analyzedTs = ((conv?.suggested_aix_meta ?? null) as { analyzed_msg_ts?: string | null } | null)?.analyzed_msg_ts;
  if (!latest?.created_at) return false;
  if (!analyzedTs) return true;
  return Date.parse(latest.created_at as string) > Date.parse(analyzedTs);
}

async function analyzeAndSaveBrainMetaCoalesced(conversationId: string, runOpts?: BrainRunOpts): Promise<BrainRunResult> {
  const cur = brainRunsInFlight.get(conversationId);
  if (cur) {
    cur.rerun = true;
    if (runOpts?.forceIncremental) cur.force = true;
    // 画像の読み取りが終わる前に始まった実行は「[画像]」だけを見ている → 終わった後に必ず分析し直す
    if (runOpts?.inputUpdatedAt && cur.startedAt < runOpts.inputUpdatedAt) cur.mustRerun = true;
    console.log(JSON.stringify({ tag: "brain:coalesced", conversationId, force: !!runOpts?.forceIncremental, mustRerun: cur.mustRerun, origin: runOpts?.origin ?? null }));
    return cur.promise;
  }
  const entry = { rerun: false, force: false, mustRerun: false, promise: Promise.resolve<BrainRunResult>(false), startedAt: Date.now() };
  entry.promise = (async () => {
    let ok: BrainRunResult = await analyzeAndSaveBrainMeta(conversationId, runOpts);
    // 実行中に来た呼び出しがあり、かつ実行開始後に新しいメッセージ（顧客の発言・スタッフの宣言）が届いていた時・
    //   画像の中身が読み取られた時だけ分析し直す（同じメッセージへの重複呼び出しなら、今の結果がそのまま最新）
    if (entry.rerun && (entry.mustRerun || await hasMessageSince(conversationId, entry.startedAt))) {
      console.log(JSON.stringify({ tag: "brain:rerun-after-coalesce", conversationId, force: entry.force, mustRerun: entry.mustRerun }));
      // やり直しは中身が変わった（新着・画像の読み取り）ことが前提なので「何も届いていない」で省かない（inputUpdatedAt を渡す）
      // origin は引き継ぐ（引き継がないと夜のやり直しが未指定＝走ってしまう。2026-09-24）
      ok = mergeBrainRunResults(await analyzeAndSaveBrainMeta(conversationId, { forceIncremental: entry.force || runOpts?.forceIncremental, inputUpdatedAt: entry.mustRerun ? Date.now() : undefined, origin: runOpts?.origin }), ok);
    }
    return ok;
  })().finally(() => brainRunsInFlight.delete(conversationId));
  brainRunsInFlight.set(conversationId, entry);
  return entry.promise;
}

export async function runBrainAndNotify(
  conversationId: string,
  msgText?: string,
  runOpts?: BrainRunOpts,
): Promise<BrainGateSnapshot | null> {
  // 2026-12-08 作業員C（統括役「入れ物の外の点検」(b)）: runBrainAndNotify（条件ブレイン・通知） は analyzeConversationCore の入れ物の外＝表（rollout_overrides）の段が効かなかった
  //   （BRAIN_SHADOW_COMPARE pct:10 で shadow_brain_runs 0行・runConditionBrain の DESIRED_AREA_STATIONS_STORE／CONDITION_TIERS_STORE も off のまま）。
  //   BRAIN_RUN_STAGE_ENTRY（表で段階・既定 off）の会話だけ、ここでも会話 id と表を入れ物に入れる（答えを変えるのは表の段の付いたスイッチだけ）
  try { const ss = await import("@/app/lib/switch-stage"); if (ss.STAGED_SWITCHES.length && await (await import("@/app/lib/rollout")).stageOnNow("BRAIN_RUN_STAGE_ENTRY", conversationId)) ss.enterSwitchStage(await ss.loadSwitchStageCtx(conversationId)); } catch { /* 入れ物なし＝今まで通り */ }
  let analyzed: BrainRunResult = false;
  try {
    analyzed = await analyzeAndSaveBrainMetaCoalesced(conversationId, runOpts);
  } catch (e) {
    console.warn("[brain-core] runBrainAndNotify analyze failed:", conversationId, e instanceof Error ? e.message : e);
  }
  if (!analyzed) return null;
  // 前回の分析から何も届いていない: 保存済みの判断（最新のお客様の発言を見た判断）をそのまま返す。
  //   通知・条件ブレイン・カレンダーは前回の分析の時に済んでいるので繰り返さない（条件ブレインは Haiku の呼び出し）
  const unchanged = analyzed === "unchanged";

  const { data: row, error } = await supabase
    .from("conversations")
    .select("suggested_aix_meta, customer_name, conversation_direction, brain_analyzed_at, is_hot")
    .eq("id", conversationId)
    .maybeSingle();
  if (error || !row) {
    if (error) console.warn("[brain-core] runBrainAndNotify snapshot read failed:", conversationId, error.message);
    return null;
  }

  const snapshot: BrainGateSnapshot = {
    meta: (row.suggested_aix_meta ?? null) as SuggestedAixMeta,
    customerName: (row.customer_name as string | null) ?? "",
    conversationDirection: (row.conversation_direction ?? null) as Record<string, unknown> | null,
    brainAnalyzedAt: (row.brain_analyzed_at as string | null) ?? null,
  };

  // B5ウォーターマーク競合ケース: analyzeAndSaveBrainMeta が true を返しても、分析中に会話が
  // 進んでいた場合は書き込みが no-op になり meta は null（webhookワイプ後）のまま。
  // その meta-null スナップショットを返すと呼び出し元が brainMetaDirect として渡してしまい、
  // generate-reply のチェックポイントB再フェッチ（sweep補填を拾う余地）まで潰れるため null を返す
  // （契約どおり「有効な分析結果がある時のみスナップショット」に統一。notify も meta が無ければ不要）。
  if (!snapshot.meta) return null;

  // 2026-09-13: 書き込み条件を「古い判断で上書きしない」に変えたので、分析中に新しい顧客発言が届いた時は、古い発言への判断が保存される。
  //   その判断で AIX要対応・カレンダーなど外に出す処理はしない（新しい発言のブレインが後から判断する）。
  //   呼び出し元へは null を返し、DB から取り直して鮮度（T2）で扱ってもらう（「自分で今書いた値＝鮮度保証あり」の契約を守る）
  if (snapshot.meta.source !== "cached" && await hasNewerCustomerMessage(conversationId)) {
    console.log(JSON.stringify({ tag: "brain:stale-snapshot", conversationId, analyzed_msg_ts: snapshot.meta.analyzed_msg_ts ?? null }));
    return null;
  }
  if (unchanged) return snapshot.meta.source === "cached" ? null : snapshot;

  // 以下はスナップショット返却に不要 → fire-and-forget で 90s race budget を節約
  // 2026-09-12 竹内方針: 売上番長グループへの返信・AIX 系の通知は「AIX要対応」だけにする。
  //   旧: 熱い客の返信ごとの鈴木メンション（notifySuzukiReply）・required 通知（🔥/🔴 〇〇さん｜ラベル）→ 廃止し、
  //   ブレインが今回の顧客発言を見て AIX 必要と判断した時だけ「〇〇さん → AIX【ボタン】」を1件通知し、一覧（cron）で✅管理する
  // 2026-09-27 竹内「一時調整か、そもそもの条件の切り替えかをブレインが判断」: 条件の言い直しの置き場所（condition-change-scope.ts）。
  //   temporary＝P4 がこの発言で書いた登録の条件を戻し、この発言の条件をその回だけの上書きにして AIX の検索に載せる（積む前に await）
  // 2026-09-30 msgText は未返信の発言の束（区切り U+2063）。判断は発言ごと（resolveScopeForBundle）:
  //   最後の発言＝今回の判断（P4 の書き込みを戻すか・記録）／前の発言の「今回だけ」は上書きにだけ残す。
  //   旧は束の全文を1回で判断し、先の「今回だけ1階も」に当たって後の「これからは…」「…に変えて」まで今回だけになり、P4 が書いた登録の変更まで戻していた
  const scopeBundle = snapshot.meta.condition_change_type && msgText
    ? resolveScopeForBundle({ text: msgText, brainScope: snapshot.meta.condition_change_scope, brainFirst: condScopeBrainFirstOn() })
    : null;
  // 2026-12-09 作業員E ④: ブレインが決めて決定論の読みと食い違った番は evidence に「決定論 …／ブレイン …」と項目を残す（off は今まで通りの evidence）
  const scopeDecision = scopeBundle ? { ...scopeBundle.decision, evidence: condScopeDisagreeEvidence(scopeBundle.decision, snapshot.meta.condition_change_items) } : null;
  if (scopeDecision) console.log(JSON.stringify({ tag: "brain:condition-scope", conversationId, cond: snapshot.meta.condition_change_type, brain: snapshot.meta.condition_change_scope ?? null, ...scopeDecision, parts: scopeBundle?.parts ?? 1, earlier_temporary: !!(scopeBundle?.temporaryText && scopeDecision.scope !== "temporary") }));
  void (async () => {
    try {
      let searchOverride: import("@/app/lib/search-override").SearchOverride | null = null;
      if (scopeDecision?.scope === "temporary" && msgText) {
        let applied: Awaited<ReturnType<typeof import("@/app/lib/condition-scope-server").applyTemporaryScope>> | null = null;
        try {
          const { applyTemporaryScope } = await import("@/app/lib/condition-scope-server");
          // 上書きは「今回だけ」の発言だけから作る（束の中の切り替えの発言の条件を今回だけにしない）
          applied = await applyTemporaryScope({ conversationId, text: scopeBundle?.temporaryText ?? msgText, sinceIso: snapshot.meta?.analyzed_msg_ts ?? null, decision: scopeDecision });
          searchOverride = applied.override;
        } catch (e) {
          console.warn("[brain-core] temporary scope failed:", conversationId, e instanceof Error ? e.message : e);
        }
        // 2026-09-30 判断を1か所に残す（週のまとめがその後のスタッフの動きと照らして当たり外れを付ける）
        void import("@/app/lib/condition-scope-server").then(({ recordScopeDecision }) => recordScopeDecision({
          conversationId, messageTs: snapshot.meta?.analyzed_msg_ts ?? null, text: scopeBundle?.lastText ?? msgText, decision: scopeDecision,
          brainScope: snapshot.meta?.condition_change_scope ?? null, conditionChangeType: snapshot.meta?.condition_change_type ?? null,
          override: applied?.override ?? null, reverted: applied?.reverted ?? null, downgraded: applied?.downgraded, propertyCustomerId: applied?.propertyCustomerId ?? null,
        })).catch(() => undefined);
      } else if (scopeDecision && msgText) {
        // 最後の発言は切り替え（か条件の話でない）。前の未返信の発言に「今回だけ」があれば、その上書きだけ残す（登録は戻さない）
        // 2026-12-09 作業員E (b)②（統括役の決め・SCOPE_ADD_REPAIR 既定 off＝DB も読まない）: ブレインが permanent・op=add と言った番に、P4／フォームが入れ替えで書いた間取り・エリアを足した値へ直す
        void import("@/app/lib/scope-add-repair-server").then((m) => m.applyScopeAddRepair({ conversationId, sinceIso: snapshot.meta?.analyzed_msg_ts ?? null, scope: scopeDecision.scope, items: snapshot.meta?.condition_change_items ?? null })).catch(() => undefined);
        let keptOverride: import("@/app/lib/search-override").SearchOverride | null = null;
        if (scopeBundle?.temporaryText) {
          try {
            const { applyTemporaryScope } = await import("@/app/lib/condition-scope-server");
            const kept = await applyTemporaryScope({ conversationId, text: scopeBundle.temporaryText, sinceIso: null, decision: { scope: "temporary", by: "text_temporary", evidence: null }, overrideOnly: true });
            keptOverride = kept.override;
            searchOverride = kept.override;
          } catch (e) {
            console.warn("[brain-core] earlier temporary override failed:", conversationId, e instanceof Error ? e.message : e);
          }
        }
        void import("@/app/lib/condition-scope-server").then(({ recordScopeDecision }) => recordScopeDecision({
          conversationId, messageTs: snapshot.meta?.analyzed_msg_ts ?? null, text: scopeBundle?.lastText ?? msgText, decision: scopeDecision,
          brainScope: snapshot.meta?.condition_change_scope ?? null, conditionChangeType: snapshot.meta?.condition_change_type ?? null,
          override: keptOverride,
        })).catch(() => undefined);
      }
      const { syncAixActionItem } = await import("@/app/lib/aix-action-items");
      await syncAixActionItem({
        conversationId,
        customerName: snapshot.customerName,
        meta: snapshot.meta as unknown as Parameters<typeof syncAixActionItem>[0]["meta"],
        searchOverride,
      });
    } catch (e) {
      console.warn("[brain-core] syncAixActionItem failed:", conversationId, e instanceof Error ? e.message : e);
    }
  })();

  // 物件条件ブレイン信号: brain が条件変化 or ヒアリング/提案フェーズを検出したら runConditionBrain を起動
  // line-webhook after() F を廃止し、brain 分析結果を起点とした信号制御に統一
  //   2026-09-27: 条件の言い直しを「今回だけ」「条件の話でない（none）」と決めた番は条件ブレインを動かさない（登録の条件を書く経路のため）
  if (
    msgText &&
    msgText.length >= 5 &&
    (!scopeDecision || scopeDecision.scope === "permanent") &&
    (snapshot.meta.condition_change_type !== null ||
      snapshot.meta.checkpoint_stage === "hearing" ||
      snapshot.meta.checkpoint_stage === "proposing")
  ) {
    void (async () => {
      try {
        const { runConditionBrain } = await import("@/app/lib/property-brain-core");
        // 2026-09-30 束の中の「今回だけ」の発言は渡さない（登録の条件を書く経路のため）
        await runConditionBrain(conversationId, scopeBundle?.permanentText ?? msgText);
      } catch (e) {
        console.warn("[brain-core] condition brain signal:", e instanceof Error ? e.message : e);
      }
    })();
  }

  // ブレインのaction判断時にカレンダーへ直接登録（テキスト解析不要・通知失敗の影響を受けない fire-and-forget）
  //   2026-09-12 竹内（Sky・AKANE 事例）: AIX要対応と同じく、48時間より古いお客様発言への判断では今日のタスクを作らない
  //   2026-09-27: お客様役（テスト・YUMA）の番ではカレンダーに入れない（朝の一覧・日報に載せない）
  if (conversationId && snapshot.meta.action && isFreshAixTurn(snapshot.meta.analyzed_msg_ts) && !(await isSimulatedCustomerTurn(conversationId))) {
    void createCalendarEventFromBrainAction(conversationId, snapshot.meta.action, snapshot.customerName || null)
      .catch((e) => console.error("[brain-core] calendar from brain action failed:", e));
  }

  // 2026-09-12 竹内方針「AIX のセットはブレインが判断する」段1: cached 返却は今回の顧客発言を見ていない＝鮮度保証なし。
  //   上の契約（「自分で今書いた値なので鮮度保証あり」）を正しくするため null を返し、呼び出し元は DB から取り直して stale 判定する
  //   （通知・条件ブレイン等の副作用は従来どおり上で実行済み）
  if (snapshot.meta.source === "cached") return null;
  return snapshot;
}

/**
 * ブレインが判断した AIX action からカレンダーイベントを直接登録する。
 * COMMITMENT_RE + Haiku のテキスト解析に頼らず、ブレインの判断をそのままタスク化する。
 * 同日・同会話・同種の未完了イベントが既にある場合は重複登録しない
 * （ブレインは同一会話・同日に複数回発火しうるため必須のガード）。
 */
async function createCalendarEventFromBrainAction(
  conversationId: string,
  action: string,
  customerName: string | null,
): Promise<void> {
  const ACTION_CALENDAR_MAP: Record<string, { eventType: string; daysFromNow: number; label: string }> = {
    estimate_sheet:  { eventType: "estimate_sheet",  daysFromNow: 0, label: "御見積書送付" },
    // ブレインは顧客メッセージ受信時（スタッフ返信前）に発火するため、物件ピックアップは翌日のタスクとして登録
    property_send:   { eventType: "property_send",   daysFromNow: 1, label: "物件ピックアップ送付" },
    property_search: { eventType: "property_send",   daysFromNow: 1, label: "物件ピックアップ" },
    viewing_invite:  { eventType: "viewing",         daysFromNow: 0, label: "内覧調整" },
    phone:           { eventType: "phone",           daysFromNow: 0, label: "電話連絡" },
    follow_up:       { eventType: "follow_up",       daysFromNow: 1, label: "フォローアップ" },
  };
  const cfg = ACTION_CALENDAR_MAP[action];
  if (!cfg) return;

  // JSTでの今日/明日を算出
  const dateStr = jstYmd(Date.now() + cfg.daysFromNow * 86400000); // YYYY-MM-DD（JST）
  const startAt = `${dateStr}T10:00:00+09:00`;

  const title = customerName ? `${customerName} ${cfg.label}` : cfg.label;

  try {
    // 同日・同会話・同種イベントが既に存在する場合は重複登録しない
    const { data: existing } = await supabase
      .from("calendar_events")
      .select("id")
      .eq("conversation_id", conversationId)
      .eq("event_type", cfg.eventType)
      .gte("start_at", `${dateStr}T00:00:00+09:00`)
      .lte("start_at", `${dateStr}T23:59:59+09:00`)
      .eq("is_done", false)
      .limit(1);
    if (existing && existing.length > 0) return; // 既存あり → スキップ
    // 2026-09-16 竹内「今日約束した事はカレンダーに【必ず】」: お客様に実際に約束した行（【必ず】・日付を問わず未完了）が同種であれば、
    //   ブレインの推測の行を重ねない（慶次: 送付直後にブレインが翌日の「物件ピックアップ送付」を再登録していた）
    const { data: promised } = await supabase
      .from("calendar_events").select("id")
      .eq("conversation_id", conversationId).eq("event_type", cfg.eventType).eq("is_done", false)
      // 2026-10-08: 先の連絡の日の約束（【連絡日】・contact-promise）は今の物件出しの約束ではないので数えない
      .like("notes", "【必ず】%").not("notes", "like", "%【連絡日%").limit(1);
    if (promised && promised.length > 0) return;

    // 内覧の場合は手動フォームと同じ構造化notes形式で保存（後で編集しやすくするため）
    const calNotes = cfg.eventType === "viewing"
      ? "件数: 1件\n物件: （未確定）（現地）"
      : `[Brain AIX] action=${action}`;

    await supabase.from("calendar_events").insert({
      title,
      event_type: cfg.eventType,
      customer_name: customerName,
      conversation_id: conversationId,
      start_at: startAt,
      all_day: true,
      notes: calNotes,
    });

    // 申込ツール（screening-admin daily_tasks）にも同期（取りこぼし防止）
    const screeningUrl = process.env.SCREENING_ADMIN_SUPABASE_URL;
    const screeningKey = screeningAdminSupabaseKey();
    if (screeningUrl && screeningKey) {
      const EVENT_EMOJI: Record<string, string> = {
        viewing: "🔍", application: "📋", phone: "📞", photo: "📸",
        property_send: "🏠", estimate_sheet: "📄", follow_up: "📋", other: "📌",
      };
      const emoji = EVENT_EMOJI[cfg.eventType] ?? "📅";
      const sbScreening = createClient(screeningUrl, screeningKey);
      await sbScreening.from("daily_tasks").insert({
        id: `dt_sumora_${Date.now()}`,
        customer_name: customerName ?? "",
        content: `${emoji} ${customerName ? `[${customerName}] ` : ""}${cfg.label}`,
        date: dateStr,
        time: "",
        end_time: "",
        done: false,
        created_at: dateStr,
      });
    }
  } catch (e) {
    console.warn("[brain-core] createCalendarEventFromBrainAction failed:", conversationId, e instanceof Error ? e.message : e);
  }
}


/** 2026-11-03 条件の入居時期を最後に直した時（CONDITION_MOVE_IN_UNIFIED=on の時だけ読む・条件の履歴の1行→updated_at→created_at） */
/** 2026-12-08 作業員C: 字数の印を 0 より大きい時だけ置く（analyzeConversationCore に if を足さないための外の関数・TS2563） */
function putMarkIfAny(marks: Record<string, number>, key: string, n: number): void { if (n > 0) marks[key] = n; }
async function conditionMoveInSetAt(pcId: string, pcRow: { updated_at?: string | null; created_at?: string | null } | null): Promise<string | null> {
  const { conditionMoveInUnifiedOn } = await import("@/app/lib/contact-promise");
  if (!conditionMoveInUnifiedOn()) return null;
  try {
    const { data } = await supabase.from("property_condition_history").select("created_at").eq("property_customer_id", pcId).eq("changed_field", "move_in_time").order("created_at", { ascending: false }).limit(1).maybeSingle();
    return ((data as { created_at?: string } | null)?.created_at ?? pcRow?.updated_at ?? pcRow?.created_at ?? null) as string | null;
  } catch { return pcRow?.updated_at ?? pcRow?.created_at ?? null; }
}
