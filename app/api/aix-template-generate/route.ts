import { stagedOnGlobal } from "@/app/lib/staged-global"; // 2026-12-10 作業員D（統括役の決め・env だけで読んでいた物を名簿へ・既定 off）
import { noteWriterMark } from "@/app/lib/writer-mark";
import { ensureWriterMarks, snapWithWriterMarks } from "@/app/lib/writer-mark-server";
import { secondVacatingAllOn } from "@/app/lib/second-vacating";
import { manYen } from "@/app/lib/man-yen";
// 2026-10-22 竹内さんの決定（4f027a6b・721d5cf3）: AIX のブレイン（実行の指揮官＋実行役＋確かめ）。AIX_BRAIN のボタンごとの切替（既定＝内覧日調整だけ）
import { aixBrainEnabledFor } from "@/app/lib/aix-brain";
// 2026-11-05 竹内さん（KB b834d9f0）: 1つの番を何通に分けるか・各通が答える依頼（既定 on・止める TWO_MESSAGE_PLAN=off）
import { twoMessagePlanOn, planMessages, planFromMeta, templateReplyPartNote, planDigest, type PlanAsk } from "@/app/lib/two-message-plan";
import { aixRequestMustUseClaude } from "@/app/lib/aix-new-pickers";
import { enforceCallName } from "@/app/lib/call-name-guard";
import { secondLinesFromCard } from "@/app/lib/estimate-explain";
import { NextRequest, NextResponse, after } from "next/server";
import { ensureCardFeeLine } from "@/app/lib/company-fact-guard";
import { supabase } from "@/app/lib/supabase-server";
import { recordKnowledgeUsage } from "@/app/lib/knowledge-usage";
// 2026-09-29 API 費用の調査: 名札を付ける（llm-alt-provider は system の先頭の語で既に "aix_template" と見なしている＝同じ名前なので回し方は変わらない）
import { sumoraLlmMarks, LLM_POST_APPLY_HEADER } from "@/app/lib/llm-usage-recorder";
import { resolveBrainMetaForGeneration, BRAIN_META_RESTORE_COLUMNS, type BrainMetaRow } from "@/app/lib/brain-meta-load";
import { generateEmbedding } from "@/app/lib/knowledge-utils";
import { AIX_BUTTON_LABELS } from "@/app/lib/aix-taxonomy";
import { safeSlice } from "@/app/lib/safe-slice";
// 本番LINE返信AI（generate-reply）と共有のプロンプトセクション（単一ソース・二重定義禁止）
import { STATE_SEARCH_ALIASES } from "@/app/lib/line-reply-prompts";
import { aixTemplateStaticSystemText } from "@/app/lib/aix-template-system";
// generate-reply と同じDB学習資産（絶対原則・失注パターン・フレーズ辞書・DB学習ルール）
import {
  getCachedTopPrinciples,
  getCachedLossPatterns,
  getCachedPhrases,
  getCachedPromptRules,
  resolvePhraseCategories,
} from "@/app/lib/prompt-cache";
import { normalizeStatus } from "@/app/lib/status-normalize";
// 顧客名の妥当性判定（generate-reply と同一ソース — LINE表示名を実名として使わないゲート）
import { stripNonNameChars, isPlausiblePersonName, oneCharCallName } from "@/app/lib/validate-reply";
// 2026-09-18 竹内（𝒮 さん事例）: 1件しか送っていないなら比較の言い方を書かない／まだ内覧できない部屋は申込誘導
import { fixRecommendClosing, buildRecommendClosingNote } from "@/app/lib/recommend-closing";
// 2026-10-06 竹内（見木さん）: 近さの言葉（先ほど・先程）は前の物件のやり取りから3時間以内だけ・時系列の1行を生成に渡す
import { lastRoomExchange, buildRecencyNote, fixRecentReference, type ExchangeMsg } from "@/app/lib/recency-reference";
// 2026-09-21 竹内「複数物件送った中では『お送りさせて頂きましたお部屋の中でも〜』／新着物件なら新着物件の言い回し」
//   判定・ガイド・禁止表現・検査は app/lib/recommendation-frame.ts に集約（AIX ボタン本体と同じ物を見る）
import {
  canUseCompareFrame, resolveRecommendationScenario, detectFrameViolation, isExampleFrameCompatible,
  RECOMMENDATION_SCENARIO_LABELS, RECOMMENDATION_SCENARIO_GUIDES, RECOMMENDATION_FORBIDDEN_OPENINGS,
  COMPARE_FRAME_RE, NEW_LISTING_FRAME_RE, compareFrameExitAllowed,
  type RecommendationScenario, type PropertySendFacts,
} from "@/app/lib/recommendation-frame";
// 2026-09-18 物件の状況（送った件数・退去予定・内覧可否）はブレインの判断を1つの関数から読む（aix/action と同じ物）
import { resolvePropertySendState, describePropertySendState } from "@/app/lib/property-send-state";
// 2026-09-18 竹内「テンプレートよくわからん文生成される」: ブレインの判断の整形と渡し方を返信生成と揃える
import { buildBrainStrategyNote, describeBrainStrategyNote } from "@/app/lib/brain-strategy-note";
// 2026-09-18 出口の決定論を返信生成・AIX 本体と揃える（テンプレートには1つも通っていなかった）
import { stripWaited, dailyGreetingRequired, aixContinuationSkip } from "@/app/lib/greeting";
// 2026-09-20 竹内「結果を届ける AIX では『お待たせ致しました』を許す」: 場面の判定を一本化（四者同名）
// 2026-09-27 竹内さん決定で上書き: AIX でも使わない（許す一覧は空＝全部落とす・手本も置き換えて見せる）
import { isWaitedAllowed, neutralizeWaitedInExample, isWaitedAllowedForAix, lastExchangeAt } from "@/app/lib/waited-scope";
// 2026-10-06 ⑰: 「お送りした中でも」は直近の束の中から推す時だけ（束の時間と束の部屋）
import { loadRecommendBundleFacts } from "@/app/lib/recommend-bundle-server";
import { starHeadOf } from "@/app/lib/recommendation-gaps";
// 2026-09-20 竹内「AIX テンプレート、AIX の内容との関係性での生成が重要」: 直前の1通目を読んで2通目の材料にする
import { buildAixChainNote, foreignRoomsInSecond } from "@/app/lib/aix-chain-note";
// 2026-09-20 竹内「生成される文が長すぎる」: 長さの目安を実測から渡す＋生成後に記録する
import { buildLengthNote, checkLength } from "@/app/lib/template-length";
// 2026-09-20 竹内: 禁止語の整形（夜間挨拶・承知→かしこまりました・挨拶の重複）を返信生成・AIX 本体と同じ関数で
import { normalizeBannedPhrasing } from "@/app/lib/banned-phrasing";
// 2026-09-20 竹内「AI の作業メモは下書き欄に絶対入れない」: 返信生成・AIX 本体と同じ関数をテンプレートにも
import { isNotACustomerReply, stripMetaNarration } from "@/app/lib/meta-narration";
import { isGroupConversationName } from "@/app/lib/line-target";
// 2026-09-21 竹内「付けるかはブレインが判断する／お客さんの反応見て刺さっているなら誘導する」
import { resolveCtaGuidance } from "@/app/lib/cta-guidance";
import { adjustCtaForRoom, appealTimingEnabled } from "@/app/lib/appeal-timing";
import { sipVacating, sentImageViewable, recommendVacatingSentImageOn, type SipRow } from "@/app/lib/recommend-vacating-source";
import { holdReasonFromRecent } from "@/app/lib/customer-circumstances";
import { resolveRecommendCta, recommendCtaTakeuchiOn, readCustomerReaction, setRecommendClosing, buildSecondMessageCtaNote, pickupForFirstMessage, headOfFirstMessage, hasClosingKind, type RecommendCtaDecision, type PickupLookupRow } from "@/app/lib/recommend-cta";
// お客様の反応の分類は返信生成・往復文脈と同じ関数（四者同名）
import { analyzeSubstance, classifyLastStaffTurn, classifyCustomerResponse } from "@/app/lib/reply-context";
import { stripVagueQuantifier } from "@/app/lib/vague-quantifier";
import { stripPropertyNameFromPickupLine } from "@/app/lib/pickup-line";
// 2026-10-01 竹内「全域にする・AIX にもあてる」
import { polishConditionEcho } from "@/app/lib/condition-echo-polish";
import { stripRepeatedThanksLines } from "@/app/lib/property-send-match";
import { stripUnfoundedSelectionClaim, SELECTION_CLAIM_NOTE } from "@/app/lib/selection-claim";
import { extractPropertyLabels } from "@/app/lib/action-ledger";
// AIX-META（suggested_aix_meta）の型は brain-core を単一ソースとして参照（type-only importのためランタイム依存なし）
import type { SuggestedAixMeta } from "@/app/lib/brain-core";
import { applyDailyGreeting, staffTalkedToday, joinNameOnlyLine, aixGreetingTalkOnly } from "@/app/lib/daily-greeting";
import { staffTalkedTodayFromDb } from "@/app/lib/daily-greeting-server";
import { staffSentTodayFromDb } from "@/app/lib/daily-greeting-server";
// 2026-09-27 竹内: テスト用の会話（YUMA）は学習に入れない（一覧は test-conversations.ts の1か所）
import { isTestConversation, isTestOnlyConversation } from "@/app/lib/test-conversations";
// 2026-09-30 竹内「2通目の言い回しが AI くさい。実際使っている言い回しが出るように／場面で違う／資料も読み取ったのを渡す」:
//   物件オススメの直後の2通目は、場面ごとの実送信の実物（second-message-scene）で形を決め、AI だけが書く言い回し（second-message-style）を出口で見る
import { secondMaterialSavedReadEnabled, pickSavedReadForHead, secondRowFromSavedRead, savedReadFitLines, appendSavedReadLines, type SavedReadRow } from "@/app/lib/second-material-saved-read";
import { bundleCommonFacts, buildBundleCommonFactsNote, pickupCommonFactsEnabled } from "@/app/lib/pickup-bundle-common-facts";
import type { CandidateFacts } from "@/app/lib/candidate-facts";
import { secondDeclareSplitOn, secondPropertyNameMissing, secondNameRetryLine } from "@/app/lib/second-declare-split";
import { aixSecondThirdLineOn, pickThirdLine, thirdLineNote } from "@/app/lib/aix-second-brain-plan";
import { aixToolFactsOn, factsFromPickupRow, aixToolFactsNote, type AixToolFacts, type PickupFactsRow } from "@/app/lib/aix-tool-facts";
import { wishGapFirstOn } from "@/app/lib/aix-brain";
import { buildSecondSceneNote, buildSecondMaterialNote,secondSceneOf, aixTakeuchiFormOn, leakedExampleFacts, unfoundedCostClaim, pickPickupSecondTarget, type SecondMaterialRow, type PickupPushRow } from "@/app/lib/second-message-scene";
import { findAiPhrases, ensureOneEmoji, fixMissingNi } from "@/app/lib/second-message-style";
import { fixSecondPersonOkyaku } from "@/app/lib/okyaku-address";
import { dedupeRepeatedEmoji } from "@/app/lib/emoji-repeat";
import { fixAdjectiveNakaguro } from "@/app/lib/first-message-style";
import { resolveTemplateSentMessage } from "@/app/lib/aix-template-source";
import { isTestModeAllowed } from "@/app/lib/llm-test-mode";
import { examTestSnapshot, snapshotRows } from "@/app/lib/exam-test-snapshot";
import { aixSecondLeanOn } from "@/app/lib/aix-second-lean";
// 2026-11-12 作業員25: 2通目にブレインの決め手の残り（customer_mindset.decideGap）を渡す（AIX_SECOND_LINK=on・既定 off）
import { aixSecondLinkOn, decideGapOfMeta, secondDecideGapLine } from "@/app/lib/aix-second-link";
// 2026-11-12 竹内さんの決定 A: ブレインと押された AIX が違う2通目の読み直し（AIX_SECOND_REREAD=on・既定 off）
import { aixSecondRereadOn, aixSecondRereadMode, brainPressedDiffer, stripBrainDirection, rereadNote } from "@/app/lib/aix-second-reread";
import { applyWording1028On, applyPushWordingLine } from "@/app/lib/aix-brain-contract";
// 2026-10-01 竹内「見積書や他のよく使うAIXテンプレートの部分も改善する」: 見積書の直後の2通目の形・締め・検査（スタッフが書いた2通目 132通から）
import { isEstimateCard, estimatePropertiesOf, estimateHeadOf, resolveEstimateClosing, estimateClosingByAppealOn, buildEstimateSecondNote, findEstimateSecondProblems, ensureEstimateClosing, type EstimateClosing } from "@/app/lib/estimate-second-message";
import { isEstimateCorrectionContext, resolveOtherAgentEstimate, applyEstimateOwnerLines, estimateOwnerNote, type OtherAgentSituation, type OtherAgentLineMode } from "@/app/lib/aix-owner-answers-1021";
import { customerAskedEstimate } from "@/app/lib/customer-mindset";
import { loadEstimateAppeal } from "@/app/lib/estimate-appeal-server";
// 2026-10-01: 今ご内覧頂けるか・退去予定の一文は、1通目（aix/action）と同じ関数・同じ材料で決める
import { resolveRecommendViewable, ensureVacatingLine, mentionsVacating, tidyVacatingAndClosing, type RecommendViewable } from "@/app/lib/recommend-viewable";
import { buildAixTemplateDbKnowledgeBlock, aixTemplateCacheTtl, aixTemplateDbKnowledgeParts } from "@/app/lib/aix-template-cache";
import { knowledgeHeading } from "@/app/lib/ack-form-takeuchi";
// 2026-10-13 棚卸しの表 8: 学習の見出しを返信生成と同じ形に（中身の上は AIX の入力・安全の線は必ず守る）。戻す KNOWLEDGE_HEADING_FORM=off
const AIX_TEMPLATE_KNOWLEDGE_ANCHOR = "AIX の入力（構造化データ＝AIX が正）"; // 10/13 レビュー（軽微2）: ✨ を押した時はブレインの判断がほぼ無いので AIX の入力だけを指す

import { buildAixContractNote, type AixContractMeta } from "@/app/lib/aix-brain-contract";
// 2026-10-20 竹内さん（P1 ef272b2d）「2通目の文を作る所が弱すぎる。返信・ブレインと同じ材料・同じ確かめで」: 材料と出口の確かめ（10/22 から既定 on・止める SECOND_MSG_MATERIALS=off）
import { secondMsgMaterialsOn, applySecondFinalChecks, type BrainBundleMeta } from "@/app/lib/second-message-materials";
import type { SecondMaterials } from "@/app/lib/second-message-materials-server";
import { recommendSecondAppealOn, recentAreaText, recentRequestCoversProperty, appendReceiptAfterCta, ensureRentTotalInRecommend } from "@/app/lib/recommend-second-appeal";
import { buildSecondAppealNote, secondAppealPointsOn } from "@/app/lib/second-appeal-points";
import { appealRecordFromText, appealRecordMode, appealPointsOf } from "@/app/lib/appeal-record";
import { appealPlanReadOn, buildAppealPlan, comparePlanToText, type AppealCandidate } from "@/app/lib/appeal-plan";
import { secondBlueprintOn, secondBlueprintNote } from "@/app/lib/second-blueprint";
import { secondKnowledgeOn, secondKnowledgeLines } from "@/app/lib/second-appeal-judge";
import { aixFirstBlueprintOn, aixFirstBlueprint, AIX_FIRST_FIXED_BLOCK } from "@/app/lib/aix-first-blueprint";
import { blueprintNote as composeBlueprintNote } from "@/app/lib/compose-blueprint";
import { estimateSipAppealOn, estimateSipAppeal } from "@/app/lib/estimate-sent-image-appeal";
import { secondBlockReceiptSeenOn, secondBlockReceiptNote } from "@/app/lib/second-block-receipt";
import { situationWriterNoteAixOn, situationWriterNoteAix } from "@/app/lib/situation-writer-aix";
import { aixSecondFocusOn, aixSecondFocusLine } from "@/app/lib/aix-second-focus";
import { aixSecondDecidedOn, aixSecondDecidedNote } from "@/app/lib/writer-decided-lines";
import { routeAimNoteForWriter } from "@/app/lib/route-record";
import { secondAppealJudgeOn, secondFormScene, appealJudgePrompt, parseAppealJudge, judgedAppealNote, appealJudgeSystem, secondAppealCountBySceneOn, equipmentRichOf, countAppeals, overAppealCount, closingCandidatesOf, type AppealJudge } from "@/app/lib/second-appeal-judge";
import { aixTemplateVerbatimOn, isApplyStep2Moment, verbatimTemplateText, APPLY_CATEGORY, APPLY_STEP2_LABEL } from "@/app/lib/aix-template-verbatim";
import { secondWishGapEnabled, resolveWishAreaGap, rentTotalOfFirst, planOfFirst, cheapVsMarket, buildSecondWishGapNote, planGroupOf, ensureWishGapOpening, type WishGap } from "@/app/lib/recommend-second-wish-gap";

export const maxDuration = 60;

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/aix-template-generate
//
// AIXテンプレート一覧の「✨ この会話に合った文を生成」ボタン用API。
// 現在選択中のAIXボタン種別（action_type）＋会話コンテキスト（顧客名・条件・直近
// メッセージ）をもとに、generate-reply（本番LINE返信AI）と同等の品質スタックで
// AIXボタンの「送付後の橋渡し文（カバーメッセージ）」を Claude Sonnet で生成する。
//
// 品質スタック（2026-08-28 generate-reply 同等化）:
//   ① 共有プロンプトセクション: SMORA_COMMON_RULES / SMORA_RULES / REAL_ESTATE_RULES /
//      CURATED_REPLY_RULES / SMORA_QUICK_PATTERNS（line-reply-prompts.ts 単一ソース）
//   ② DB学習資産: 絶対原則（importance>=8 principle）・失注パターン・ai_prompt_rules・
//      phrase_dictionary（prompt-cache 経由・generate-reply と同一キャッシュ）
//   ③ RAG: winning_patterns + ai_reply_knowledge（バケット別スコアリング）+
//      ai_reply_examples（⭐実例 — 文体・テンポの忠実な再現）
//   ④ Brain戦略（suggested_aix_meta）: 検索ベクトル強化 + 生成方向性の注入
//   ⑤ AIX専用実例バケット: pgvector（match_aix_reply_examples）を主軸に、会話ごとに異なる
//      実例を類似度で引く（2026-08-31 RAG一本化）。actionType固定の直クエリは「同じボタンなら
//      全員同じ実例」になりテンプレ感の温床だったため、⭐スター付き最優秀2件のみ残して縮小。
//
// ※ GENERATION_SYSTEM（通常返信専用システム）は意図的に注入しない。
//   GENERATION_SYSTEM は「見積書カバー文・確認結果報告等はAIX専用のため通常返信では
//   生成禁止」と定めるが、本APIはまさにそのAIX側の担当であり、丸ごと注入すると
//   アクション別ガイド（estimate_sheet の定型カバー文等）と正面衝突する。
//   AIX側で共有すべき営業スタイル・禁止ワードの核は SMORA_COMMON_RULES
//   （aix/action と同じ）＋下記の読み替えノートでカバーする。
//
// 設計原則（責務分離）:
//   AIX = 構造化コンテンツ（金額・空室・日程・物件名）の正 / このAPI = 橋渡し文のみ。
//   金額・空室状況・内覧日程・物件名・号室をLLMに創作させることは絶対禁止
//   （5大ハルシネーション事故の根絶）。会話履歴・予約送信AIXメッセージに実際に
//   記載がある事実のみ言及可能とする。
// ─────────────────────────────────────────────────────────────────────────────

// ─── system の先頭ブロック（指示の優先順位・静的システム・共有ルール）は app/lib/aix-template-system.ts（2026-10-15 温めと共有するため移動・文面は同じ）

// ─── アクション別ガイド（正準キー: aix-taxonomy.ts の AIX_BUTTON_LABELS 準拠）──
const ACTION_GUIDES: Record<string, string> = {
  property_send:
    "物件ピックアップ送付の橋渡し文。名前呼びかけ→お探しした物件をお送りする旨→お客様の希望条件との合致点に軽く触れる→「お気に召されましたらご都合よろしいお日にちにご案内させて頂きます」等のCTA→ご査収の締め。物件の具体的スペックはAIX/会話に記載がある範囲のみ。上記の希望条件（エリア・間取り・家賃・設備等）と物件情報の合致点を最低2つ本文で具体的に言及すること。エリア・間取りが希望と異なる物件の場合は提案する理由（広さ重視のため等・会話履歴に根拠がある場合のみ）を1文添えること。",
  property_recommendation:
    "1件を特にオススメする橋渡し文。「（お客様の実名）さんにかなりオススメ出来るお部屋」のように実名で呼びかけて特別感を演出し（伏せ字のまま書かない）、希望条件とのパーソナライズに触れる。冒頭の入り方・比較表現の可否・CTA強度は後続の【訴求シナリオ】指示に必ず従う（比較選択型/代替新規提案型/初回提案型で全く異なる）。デメリットが会話上明らかな場合は先に開示して即メリットで転換。スペック・金額は会話/AIXに記載がある範囲のみ。上記の希望条件（エリア・間取り・家賃・設備等）と物件情報の合致点を最低2つ本文で具体的に言及すること。エリア・間取りが希望と異なる物件の場合は提案する理由（広さ重視のため等・会話履歴に根拠がある場合のみ）を1文添えること。",
  property_check_result:
    "管理会社等への確認結果を報告する際の橋渡し文。確認結果の中身（空室・金額・日付）はAIXの構造化メッセージが正なので断定して書かない。「確認結果をご報告いたします」の位置づけと次のアクション誘導のみを書く。",
  estimate_sheet:
    "見積書送付の橋渡し文。定型フレーズ「最大限割引しました初期費用の御見積書となります！！」を含める。金額は会話/AIXに記載がある値のみ（創作は絶対禁止・なければ金額は書かない）。CTAは「お気に召されましたらお申込みしお部屋抑えさせて頂きます！！」または内覧誘導。締めは「お手隙の際にご査収ください😌！！」。",
  viewing_invite:
    "内覧への誘導文。具体的な候補日時・曜日は絶対に書かない（日程提示はAIX内覧日調整の担当）。「ご都合よろしいお日にちにご案内させて頂きます」の形で相手に委ねる。",
  meeting_place:
    "内覧待ち合わせに関する橋渡し文。日時・住所などの確定情報はAIXが正なので創作しない。",
  greeting_viewing:
    "内覧当日・前後の挨拶/フォロー文。内覧後は感想を聞かず「御礼+申込サポート宣言+いつでもご連絡ください」で締める。",
  condition_hearing:
    "お部屋探し条件のヒアリング文。会話から既に判明している条件は聞き直さず、未取得の条件だけ軽く尋ねる。質問攻めにしない（2〜3項目まで）。",
  application_push:
    "申込へのクロージング文。前向きな反応を受けて「お申込みしお部屋抑えさせて頂きます」へ誘導。過度な圧はかけず、締めで圧を下げる。",
  followup_revive:
    "返信が止まったお客様への再接触文。責めない・重くしない。近況伺い+お手伝いできる旨+返信ハードルを下げる一言。",
  acknowledge_check:
    "確認依頼への受付宣言文。「募集状況確認させていただきます！！」の宣言のみ。確認結果・空室状況を先取りして書かない。",
};

// ─── 即2: purchase_signal_level → CTA強度ガイド（brain-core の4段階定義に対応）──
// brainが判定した購買シグナル強度をCTAの強さに翻訳して生成指示に含める
const SIGNAL_CTA_GUIDES: Record<string, string> = {
  peak: "申込直前の最強シグナル — 申込への具体的CTA（お部屋を抑える宣言）を明確に入れる",
  strong: "具体的検討シグナル — 次の一歩（内覧・申込）を積極的に促す",
  soft: "軽い興味段階 — CTAは軽めにして質問・提案で終える",
  none: "一般質問段階 — 売り込みCTAは入れない",
};

// ─── purchase_signal_level → 訴求シナリオのCTA強度を上書きする指示 ──────────────
// 「1件特にオススメ」は温度感に関係なく同じ強度の文面になっていた（2026-08-31）。
// シナリオ既定のCTA強度（比較選択型=中/初回提案型=軽め）より購買シグナルを優先させる。
// ※ engagement_stance='wait'（押してはいけない局面）のときは適用しない（brain-core M4 と同ゲート）
const SIGNAL_CTA_OVERRIDE: Record<string, string> = {
  peak: "🔥 購買シグナル peak（申込直前）— シナリオ既定のCTA強度より優先: 「お気に召されましたらお申込みしお部屋を抑えさせて頂きます！！」系の申込直結CTAを必ず入れる。内覧誘導だけで終わらせない",
  strong: "🔥 購買シグナル strong（具体的検討中）— シナリオ既定のCTA強度より1段強く: 内覧または申込のどちらに進むかを明示し、次の一歩を能動的に促す",
};

// ─── 「1件特にオススメ」（property_recommendation）の訴求シナリオ分岐 ─────────
// 同じ「1件オススメ」ボタンでも会話の流れによって訴求文脈が5種類あり、
// 冒頭・訴求構造・CTA強度が全く異なる（2026-08-29 / 08-31 / 09-01 訴求ずれ事故の恒久対策）:
//   compare         = 複数物件を送付済み → その中から1件に絞って推す（比較選択型）
//   new_listing     = 新たに募集に出た1件を単独で案内する（新着型）
//   alternative     = 指定物件が募集なし → 代わりの1件を新規提案（代替新規提案型）
//   followup_single = 送付実績はあるが「中でも」と言えるほどの複数はない → 新たな1件として提案（追加提案型）
//   first           = まだ何も送っていない → 初めての1件提案（初回提案型）
// フロントのピッカー選択（pickupType）→ 直前の空室確認結果（check_pattern）→
// この会話の物件送付実績（aix_usage_logs）の順でルールベース判定する（LLM推論任せにしない）。
//
// 【設計思想 — 他の状況適応パターンにも共通で適用する考え方】
// AIXの文面の「冒頭フレーム」は事実の宣言である（＝送った/送っていない・新着である/ない・
// 条件を広げた/広げていない）。したがって冒頭フレームは検証可能な事実
// （送付ログの件数・種別・鮮度、直前の空室確認結果、スタッフのピッカー選択）から
// **ルールベースで確定**させ、LLMには「そのフレームの中でどう書くか（文体・訴求点）」だけを任せる。
// 事実に反する冒頭（1件しか送っていないのに「これまでお送りした中でも」）は
// 顧客からの信頼を最も損なう事故であり、シナリオごとに
// 「使ってよい冒頭」と「絶対に使わない冒頭（リテラル文字列）」の両方を明示する。
// この構造は property_send の送付文脈（初回/継続/新着/条件広げ）にも同型で適用済み。
// 2026-09-21: 判定・ガイド・禁止表現・検査は app/lib/recommendation-frame.ts に出した。
//   ここにしか無かったため **AIX ボタン本体（aix/action）では1つも効いていなかった**
//   （実測: 生成ログ693件中シナリオが決まっていたのは74件＝10.7%）。両方の経路が同じ物を見る。
//   ※ 上の設計思想のコメントも recommendation-frame.ts に持っていってある。
// ピッカー種別に応じた補足ニュアンス（シナリオガイドに追記）
const PICKUP_TYPE_NOTES: Record<string, string> = {
  "新着1件": "※新着で出たばかりの物件。鮮度（新着ですぐ動いた方がよい旨）を訴求してよい（会話履歴と矛盾しない範囲で）",
  "条件広げピックアップ": "※ご希望条件を少し広げてお探しした物件。その旨に軽く触れてよい",
};

// ─── property_send（物件ピックアップ）の送付文脈ガイド ──────────────────────────
// 同じ「物件ピックアップした」ボタンでも、初回か継続かで冒頭・訴求構造が変わる
const PROPERTY_SEND_CONTEXT_GUIDE: Record<string, string> = {
  first: `【初回物件送付】まだ物件をお送りしていないお客様への初めてのピックアップ。
・希望条件との適合を前面に出す（冒頭の具体的な言い回しは⭐実例の文体から学んで多様に書くこと）
・🚫「先日お送りした」「以前ご紹介した」等、既送付を前提にした表現は絶対禁止`,
  followup: `【継続物件送付（追加ピックアップ）】既に物件をお送りしたことがあるお客様への追加提案。
・前回との連続性（追加で探してきた感）を伝える（冒頭の具体的な言い回しは⭐実例の文体から学んで多様に書くこと）
・前回と重複しない新しい提案であることを伝える`,
  new_listing: `【新着物件】新着で出た物件を即案内する文脈。
・「新着」「出たばかり」という鮮度を冒頭で明確に伝える（具体的な言い回しは⭐実例の文体から学んで多様に書くこと）
・「人気で早く決まることが多い」等の動機付けを添えてよい（煽りにならない範囲で）`,
  expand: `【条件広げ物件】希望条件を少し広げてお探しした物件。
・条件を少し広げてお探ししたことを素直に伝える（冒頭の具体的な言い回しは⭐実例の文体から学んで多様に書くこと）
・条件を広げてもお客様が重視しているポイント（具体名で書く）は守れていると伝える`,
};

// 送付文脈キー → 埋め込み検索用の日本語ラベル（RAGクエリに載せて実例を文脈別に散らす）
const PROPERTY_SEND_CONTEXT_LABELS: Record<string, string> = {
  first: "初回物件送付（まだ物件を送っていないお客様への初めてのピックアップ）",
  followup: "継続物件送付（既に物件を送付済みのお客様への追加ピックアップ）",
  new_listing: "新着物件の即案内（出たばかりの物件・鮮度訴求）",
  expand: "条件広げ物件送付（希望条件を少し広げてお探しした物件）",
};

function resolvePropertySendContext(args: {
  pickupType: string | null | undefined;
  priorSentPropertyCount: number;
}): string {
  if (args.pickupType === "新着まとめ" || args.pickupType === "新着1件") return "new_listing";
  if (args.pickupType === "条件広げまとめ" || args.pickupType === "条件広げピックアップ") return "expand";
  if (args.pickupType === "初回まとめ") return "first";
  if (args.pickupType === "継続まとめ" || args.pickupType === "継続ピックアップ") return "followup";
  // ピッカー情報なし: 送付実績から推定
  return args.priorSentPropertyCount === 0 ? "first" : "followup";
}

// check_pattern（物件確認結果）→ 日本語ラベル（シナリオ判定事実の注入用）
const CHECK_PATTERN_LABELS: Record<string, string> = {
  available: "空室あり（募集中）",
  alternative: "指定のお部屋は満室・同じ建物の別のお部屋なら募集あり",
  unavailable: "募集終了（満室・空きなし）",
  exclusive: "専任物件のためご紹介不可",
  move_in_date: "入居可能日を確認した",
  interior_photo: "室内写真を確認した",
  other_room_check: "別のお部屋について確認した",
};

// ─── リクエスト型 ────────────────────────────────────────────────────────────
type GenerateRequestBody = {
  actionType?: string | null;       // 正準キー（property_send 等）。null時はactionCategoryのみで生成
  actionCategory?: string;          // 選択中のAIXカテゴリ名（例: 物件ピックアップした【AIX】）
  conversationId?: string;
  customerName?: string;
  conversationState?: string;
  recentMessages?: Array<{ sender: string; text: string; imageUrl?: string; isAix?: boolean; rawCreatedAt?: string }>;
  customerConditions?: string;
  noEmoji?: boolean;
  pendingScheduledMessages?: Array<{ text: string | null }>;
  staffMessagedToday?: boolean;
  // 「1件特にオススメ」シナリオ判定用（property_recommendation のみ使用）
  pickupType?: string | null;          // AIXピッカーで選択したピックアップ種別（代替ピックアップ等）
  lastAixCheckPattern?: string | null; // この会話の直近 property_check_result の結果生値（unavailable等）
  // お客様プロフィール（AI分析: 決まるパターン・人物像）— property_customers.ai_summary
  customerSummary?: string | null;
  /**
   * 2026-09-20 竹内「AIX テンプレート、AIX の内容との関係性での生成が重要」:
   * **直前に AIX で送った本文（1通目）**。画面の postAixContext.sentMessage をそのまま渡す。
   * これが無いと AI は会話履歴だけを頼りに書き、1通目で既に言ったことを繰り返す
   * （設計知見「AI が『材料が無い』と言い出したら、それは出口ではなく入口の問題」＝見積書の2通目と同じ構造）。
   * 実測（scripts/audit-aix-chain-coherence.ts・90日・1,419組）では**スタッフはほぼ繰り返さない**:
   *   1通目「ピックアップしました」33.3% → 2通目で未来形 0.2% ／ ご査収の重ね 3.1% ／ 挨拶の重ね 2.0%
   */
  sentMessage?: string | null;
  /** 2026-10-01: sentMessage の出どころ（post_aix＝送った直後の画面／history＝会話の履歴の最後の AIX）。ログ用 */
  sentMessageSource?: string | null;
  /**
   * 2026-10-01: テンプレート一覧の「訴求方法を選択する！！」（🏃内覧に誘う＝viewing／🚀申込へ押し込む＝apply）。
   * 押している時は物件オススメの2通目の締めをこれにする（刺さり具合の判定 resolveRecommendCta よりスタッフの選択が先）
   */
  ctaPreference?: "viewing" | "apply" | null;
};

const STATE_LABEL: Record<string, string> = {
  first_reply: "初回応対", condition_hearing: "条件ヒアリング",
  property_search: "物件探し中", property_recommendation: "物件提案中",
  viewing: "内覧調整", estimate_request: "見積依頼",
  availability_check: "空室確認", application: "申込中",
  screening: "審査中", contract: "契約中", closed_won: "成約済み",
};

// ─── 相対時刻ラベル生成（会話履歴の各メッセージに付与）──────────────────────
function relativeTimeLabel(isoStr: string | undefined, nowMs: number): string {
  if (!isoStr) return "";
  const diffMs = nowMs - new Date(isoStr).getTime();
  const diffH = diffMs / 3600000;
  if (diffH < 0.5) return "（たった今）";
  if (diffH < 2) return "（約1〜2時間前）";
  if (diffH < 12) return "（今日）";
  if (diffH < 36) return "（昨日）";
  const diffD = Math.round(diffH / 24);
  return `（${diffD}日前）`;
}

// ─── 伏せ字プレースホルダーの決定論ガード（生成後・最終防衛線）─────────────────
// プロンプト内の説明用伏せ字「〇〇」をモデルが本文へそのまま転記する事故の恒久対策
// （2026-09-01: 「〇〇さんにかなりオススメ出来るお部屋となります」が実送信文面に出た）。
// 実名があれば置換し、名前不明なら呼びかけごと削除する。
// 削除時は名前に直結した助詞（「〇〇さんのお引越し」の「の」）も落とす — 残すと
// 「のお引越し…」という壊れた文になる（validate-reply の enforceCustomerName と同方針）。
const NAME_PLACEHOLDER_ADDRESS_RE = /[〇○]{2,}\s*(?:さん|サン|様|さま)([、,]?[ 　]*)([のがにをへ])?/g;
function fixNamePlaceholderAddress(text: string, name: string): { text: string; fixed: boolean } {
  let fixed = false;
  const out = text.replace(NAME_PLACEHOLDER_ADDRESS_RE, (_m, tail: string, particle: string | undefined) => {
    fixed = true;
    const p = particle ?? "";
    if (name) return `${name}さん${tail}${p}`;
    // 読点・空白が無い＝助詞が名前に直結している場合のみ助詞も落とす
    return tail === "" ? "" : p;
  });
  // 呼びかけ削除で行頭に残った読点・空白を整理
  return { text: fixed ? out.replace(/^[、,　 ]+/gm, "") : out, fixed };
}

// ─── ナレッジ使用テレメトリ（generate-reply の incrementKnowledgeUsage と同実装）───
// used_count を +1、last_used_at を更新。
// after(): レスポンス返却後もサーバーレス実行コンテキストが凍結される前に完了を保証
function incrementKnowledgeUsage(ids: string[]): void {
  if (!ids.length) return;
  after(async () => {
    try {
      // 2026-11-20 作業員H: KNOWLEDGE_USAGE_TABLE=on の時は小さな表 knowledge_usage に足す（毎晩書き戻す・app/lib/knowledge-usage.ts）
      await recordKnowledgeUsage((fn, a) => supabase.rpc(fn, a), ids);
    } catch {
      // 使用回数更新の失敗は生成に影響させない
    }
  });
}

// ─── RAG: ai_reply_knowledge のスコアリング・バケット整形 ─────────────────────
// generate-reply の fetchKnowledge と同じ複合スコア（similarity × importance × 鮮度）＋
// バケット分割（差分学習/修正対比/絶対ルール/パターン/フレーズ）の縮約版。
type KnowledgeHit = {
  id: string;
  title: string;
  content: string;
  category: string;
  importance: number;
  hypothesis_status?: string | null;
  created_at?: string;
  similarity: number;
};

function buildKnowledgeSections(rows: KnowledgeHit[]): { text: string; usedIds: string[] } {
  const scored = rows
    .filter((r) => (r.similarity ?? 0) >= 0.5 && r.hypothesis_status !== "rejected" && (r.content ?? "").trim().length > 0)
    .map((r) => {
      // 鮮度ファクター（半減期180日）: 古い誤傾向ナレッジより新しい修正ナレッジを優先
      const daysSince = r.created_at
        ? (Date.now() - new Date(r.created_at).getTime()) / (1000 * 60 * 60 * 24)
        : 180;
      const recencyFactor = Math.pow(0.5, daysSince / 180);
      const confirmedBonus = r.hypothesis_status === "confirmed" ? 0.05 : 0;
      return { ...r, score: (r.similarity ?? 0.5) * ((r.importance || 5) / 10) * (0.5 + 0.5 * recencyFactor) + confirmedBonus };
    })
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) return { text: "", usedIds: [] };

  const diffLearned = scored.filter((r) => r.title?.includes("差分学習")).slice(0, 4);
  const correctionPairs = scored.filter((r) => r.title?.includes("修正対比")).slice(0, 3);
  // 絶対ルールは confirmed / legacy(null) のみ（未検証hypothesisの混入を防ぐ — generate-reply と同方針）
  const critical = scored.filter((r) =>
    r.category === "principle" && (r.importance ?? 0) >= 8 &&
    (r.hypothesis_status === "confirmed" || r.hypothesis_status == null)
  ).slice(0, 8);
  const patterns = scored.filter((r) => r.category === "pattern" && !r.title?.includes("差分学習") && !r.title?.includes("修正対比")).slice(0, 4);
  const phrases = scored.filter((r) => r.category === "phrase").slice(0, 4);

  const sections: string[] = [];
  if (diffLearned.length > 0) {
    sections.push(knowledgeHeading("diff", undefined, false, AIX_TEMPLATE_KNOWLEDGE_ANCHOR) + "\n" + diffLearned.map((k, i) => `${i + 1}. ${k.content}`).join("\n"));
  }
  if (correctionPairs.length > 0) {
    sections.push("【🟠 スタッフが修正したポイント】\n" + correctionPairs.map((k, i) => `${i + 1}. ${k.content}`).join("\n"));
  }
  if (critical.length > 0) {
    sections.push(knowledgeHeading("critical", undefined, false, AIX_TEMPLATE_KNOWLEDGE_ANCHOR).replace(/^【⚠️ 絶対ルール】$/, "【⚠️ 絶対ルール（状況関連・DB学習）】") + "\n" + critical.map((k, i) => `${i + 1}. ${k.content}`).join("\n"));
  }
  if (patterns.length > 0) {
    sections.push("【スモラの営業パターン・原則】\n" + patterns.map((k, i) => `${i + 1}. ${k.content}`).join("\n"));
  }
  if (phrases.length > 0) {
    sections.push("【スモラのフレーズ】\n" + phrases.map((k) => `「${k.content}」`).join("　"));
  }
  // M1: 注入したナレッジのidを収集（incrementKnowledgeUsage テレメトリ用）
  const usedIds = [...diffLearned, ...correctionPairs, ...critical, ...patterns, ...phrases]
    .map((k) => k.id)
    .filter(Boolean);
  return { text: sections.join("\n\n"), usedIds };
}

// ─── セクションラッパー（RAG本経路とH3フォールバック経路で共有・二重定義禁止）───
function wrapKnowledgeSection(knText: string): string {
  return `━━━━━━━━━━━━━━━━━━━━\n【参照すべき重要ルール（DB学習ナレッジ・セクション順に優先度が高い）】\n━━━━━━━━━━━━━━━━━━━━\n${knText}\n\n`;
}
function wrapExamplesSection(exText: string): string {
  return `━━━━━━━━━━━━━━━━━━━━\n${exText}\n\n【⭐実例の使い方】上記実例は文体・テンポ・絵文字・感嘆符の参考。言い回しの雰囲気を再現すること。ただし実例に「今すぐ」「即入居可能」等の禁止パターンが含まれていても、現行の禁止ルール・挨拶ルール・ハルシネーション禁止を必ず優先すること。\n\n`;
}

// ─── RAG: ai_reply_examples（⭐実例）の整形 ──────────────────────────────────
type ExampleHit = {
  customer_message: string;
  sent_reply: string;
  conversation_state: string;
  is_starred: boolean;
  reply_angle: string | null;
  aix_action?: string | null;   // match_aix_reply_examples 由来の実例のみセットされる
  outcome_status?: string | null; // match_aix_reply_examples 由来の実例のみセットされる（成約還流）
  similarity: number;
};

// similarity閾値フィルタ＋⭐/reply_angleブーストの複合スコアで降順ランキング
// （line_reply実例は0.5 / AIX実例は多様性が高いため0.45に緩和して呼び出す）
function rankExamples(rows: ExampleHit[], minSimilarity = 0.5): ExampleHit[] {
  return rows
    .filter((ex) => (ex.similarity ?? 0) >= minSimilarity && (ex.sent_reply ?? "").trim().length > 0)
    .sort((a, b) => {
      const scoreA = a.similarity + (a.is_starred ? 0.15 : 0) + (a.reply_angle ? 0.1 : 0);
      const scoreB = b.similarity + (b.is_starred ? 0.15 : 0) + (b.reply_angle ? 0.1 : 0);
      return scoreB - scoreA;
    });
}

// ランキング済み実例リストをプロンプトセクション文字列に整形（並び順は保持する）
function formatExamplesSection(ranked: ExampleHit[]): string {
  if (ranked.length === 0) return "";
  return "【⭐ スモラの実際の返信例（状況が類似した実例・類似度順）— 文体・言い回し・感嘆符・絵文字・テンポをこの例から忠実に再現すること。構成・内容は橋渡し文の役割（構造化データはAIXが正）を最優先】\n" +
    ranked.map((ex, i) =>
      `[例${i + 1}${ex.is_starred ? "⭐" : ""}${ex.aix_action ? "・AIX橋渡し文実例" : ""}]\nお客様: 「${safeSlice(ex.customer_message ?? "", 200)}」\nスモラ: 「${safeSlice(neutralizeWaitedInExample(ex.sent_reply), 600)}」`
    ).join("\n\n");
}

function buildExamplesSection(rows: ExampleHit[]): string {
  return formatExamplesSection(rankExamples(rows).slice(0, 6));
}

// ─── POST ────────────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  // 2026-10-01 YUMA の DeepSeek テストで見つけた穴（静かに壊れる・開発サーバだけ）: この経路は Claude を fetch で直に呼ぶのに、
  //   返信生成・AIX 本体・ブレインにある「包みの付け直し」（ensureLlmFetchChainInDev・willRouteAlt）を通していなかった。
  //   Next の resetFetch で包みが外れると、LLM_TEST_MODE=deepseek-all でも Claude に行き、llm_usage_logs にも残らない（10/01 の約25回が記録0）。
  //   本番（NODE_ENV=production）ではどちらも何もしない
  await (await import("@/app/lib/llm-usage-recorder")).ensureLlmFetchChainInDev().catch(() => {});
  const wmStoreT = ensureWriterMarks(); // 2026-12-10 作業員C（#1074）: 2通目の書き手の印（second_lean 等）を aix_generate_log.conditions_snapshot.writer_marks に残す（試験の器があればそれ）
  try { (await import("@/app/lib/llm-alt-provider")).willRouteAlt("aix_template"); } catch { /* 判定だけ・失敗しても生成は続ける */ }
  let body: GenerateRequestBody;
  try {
    body = await req.json() as GenerateRequestBody;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid JSON body" }, { status: 400 });
  }

  const {
    actionType,
    actionCategory,
    conversationId,
    customerName,
    conversationState,
    recentMessages,
    customerConditions,
    noEmoji,
    pendingScheduledMessages,
    staffMessagedToday,
    pickupType,
    lastAixCheckPattern,
    customerSummary,
    sentMessageSource,
    ctaPreference,
  } = body;
  // 2026-09-20 竹内「AIX テンプレート、AIX の内容との関係性での生成が重要」: 直前に送った1通目
  // 2026-10-01 竹内「✨この会話に合った文を生成のところをこの改善したようにする」: 画面が渡さない時（古い画面・後から開いた時）は、
  //   今の会話の履歴の最後の AIX（選んだ種類と同じ形の時だけ）を1通目として使う（画面と同じ関数 aix-template-source.ts）
  const sentFallback = resolveTemplateSentMessage({ actionType, postAixSent: body.sentMessage ?? null, recent: recentMessages ?? [] });
  const sentMessage = sentFallback.text;
  console.log(JSON.stringify({ tag: "aix-template-generate:sent-message", actionType: actionType ?? null, source: body.sentMessage ? (sentMessageSource ?? "post_aix") : sentFallback.source, len: (sentMessage ?? "").length, ctaPreference: ctaPreference ?? null }));

  // 2026-09-22 竹内「今日初めてじゃないときはお世話になっておりますはつかわない」: 画面の判定（AIX テンプレートは false 固定だった）に頼らず DB でも見る
  // 2026-10-08 竹内さんの決定8: 返信と同じ数え方（会話文だけ・🌟カード・【】見積の本体・画像は数えない）。画面の staffMessagedToday は画像も数えるので使わない。
  //   戻す AIX_GREETING_TALK_ONLY=off（daily-greeting.aixGreetingTalkOnly）
  const givenTalked = (body as { staffTalkedToday?: unknown }).staffTalkedToday;
  const staffSentToday = aixGreetingTalkOnly()
    ? (typeof givenTalked === "boolean" ? givenTalked
      : (staffTalkedToday(((recentMessages ?? []) as Array<{ sender?: string; text?: string | null; createdAt?: string; rawCreatedAt?: string }>)
          .map((m) => ({ sender: m.sender === "customer" ? "customer" : "staff", text: m.text ?? "", createdAt: m.createdAt, rawCreatedAt: m.rawCreatedAt })))
        || await staffTalkedTodayFromDb(conversationId as string | undefined)))
    : !!staffMessagedToday || await staffSentTodayFromDb(conversationId as string | undefined);

  if (!actionType && !actionCategory) {
    return NextResponse.json({ ok: false, error: "actionType or actionCategory is required" }, { status: 400 });
  }

  // 2026-12-10 作業員D（竹内さん KB 1eba4f39・申込②のニュアンス）: 申込フォーマットを送った直後の ✨ は、②申込時フォーマット（続き）のテンプレートの文のまま返す
  //   （竹内さんは 10/20〜12/10 の9通中8通がテンプレートの文のまま・✨は 27通中マスキングの一文 2）。LLM を呼ばない。スイッチ AIX_TEMPLATE_VERBATIM（既定 off・app/lib/aix-template-verbatim.ts）
  //   段（yuma・pct・all）は会話の入れ物の中で読む。この経路は物件の種類の時しか入れ物に入らない（下の PICKUP_SPEC_SHARED）ので、申込へ の時はここで入る（表が読めない時は env だけ）
  if (conversationId && actionCategory === APPLY_CATEGORY) {
    try { const ss = await import("@/app/lib/switch-stage"); if (ss.STAGED_SWITCHES.length) ss.enterSwitchStage(await ss.loadSwitchStageCtx(conversationId)); } catch { /* env だけ */ }
  }
  if (aixTemplateVerbatimOn() && isApplyStep2Moment({ category: actionCategory, sentMessage, recent: (recentMessages ?? []) as Array<{ sender?: string; text?: string | null }> })) {
    try {
      const { data: rows } = await supabase.from("templates").select("id, category, label, text").eq("category", APPLY_CATEGORY).eq("label", APPLY_STEP2_LABEL).limit(5);
      const hit = ((rows ?? []) as Array<{ id: string; category: string; label: string; text: string }>).map((r) => ({ id: r.id, text: verbatimTemplateText(r) })).find((r) => r.text);
      if (hit?.text) {
        console.log(JSON.stringify({ tag: "aix-template-generate:template-verbatim", conversationId: conversationId ?? null, template: String(hit.id).slice(0, 8) }));
        if (conversationId) {
          const vtext = hit.text;
          after(async () => {
            try {
              await supabase.from("aix_generate_log").insert({ action_type: actionType ?? actionCategory ?? null, conversation_id: conversationId, status: "generated", generated_text: vtext.slice(0, 2000), conditions_snapshot: { source: "aix-template-generate", verbatim_template: hit.id } });
            } catch { /* 記録だけ */ }
          });
        }
        return NextResponse.json({ ok: true, text: hit.text });
      }
    } catch { /* テンプレートが読めない時はいつもの生成に進む */ }
  }

  // ── 顧客名の確定（generate-reply と同一の妥当性ゲート + DBフォールバック）──────
  // 🚨 2026-09-01 バグ: 呼び出し元（TemplateModal → page.tsx の extractPreferredName）は
  // 「会話履歴でスタッフが呼んでいた名前 → LINE表示名」の2段でしか名前を解決しておらず、
  // 表示名が記号・絵文字のみ（「⭐」等）だと空文字が渡ってくる。本APIにはDBフォールバックが
  // 無かったため、そのまま `〇〇さん` という伏せ字がプロンプトに入り、生成文にも
  // 「〇〇さんにかなりオススメ出来る」と伏せ字のまま出力されていた。
  // generate-reply と同じく property_customers.customer_name → conversations.customer_name を
  // 辿って実名を復元し、いずれも実名の形でなければ「名前なし」で生成する（誤名で呼ぶより安全）。
  // 2026-09-21 竹内（黒明様お部屋探し）: LINE グループの表示名（【グループ】…）は人の名前ではないので呼び名に使わない
  let resolvedCustomerName = isGroupConversationName(customerName)
    ? ""
    : isPlausiblePersonName(customerName)
    ? (customerName ?? "").trim()
    : (() => {
        const stripped = stripNonNameChars(customerName ?? "");
        return isPlausiblePersonName(stripped) ? stripped : "";
      })();

  // 2026-10-08 竹内さん「名前1文字でも『さん』を付ける」: 1文字の表示名（「あ」「R」）も呼ぶ（記号・絵文字だけは呼ばない＝oneCharCallName）
  if (!resolvedCustomerName && !isGroupConversationName(customerName)) resolvedCustomerName = oneCharCallName(customerName);
  // 2026-10-20 竹内さん（P1 979a4c55・ayaka→🎀）: 会話がある時は返信の下書きと同じ呼び名（固定の呼び名 → 会話で確定した名前）を先に使う。
  //   画面から来る名前は窓の中の呼びかけ → LINE の表示名で、表示名を変えたお客様で呼び名が変わっていた。戻す: AIX_CALL_NAME_FROM_CONVERSATION=off
  if (conversationId && !isGroupConversationName(customerName) && (process.env.AIX_CALL_NAME_FROM_CONVERSATION ?? "").trim().toLowerCase() !== "off") {
    const { callNameForConversation } = await import("@/app/lib/address-name-server");
    const conv = await Promise.race([callNameForConversation(conversationId, resolvedCustomerName).catch(() => ""), new Promise<string>((r) => setTimeout(() => r(""), 3_000))]);
    if (conv) resolvedCustomerName = conv;
  }

  // ── customerConditions ground-truth フォールバック ─────────────────────────
  // body.customerConditions が空のとき、conversations → property_customers を辿って
  // 希望条件をDBから復元する（generate-reply と同方針。未紐付け会話の条件ゼロ生成を防ぐ）
  let resolvedCustomerConditions = customerConditions || "";
  if (conversationId && (!resolvedCustomerConditions.trim() || !resolvedCustomerName)) {
    const { data: convLink } = await supabase
      .from("conversations")
      .select("property_customer_id, customer_name")
      .eq("id", conversationId)
      .maybeSingle();
    const convName = ((convLink as { customer_name?: string | null } | null)?.customer_name ?? "").trim();
    let pcName = "";
    if (convLink?.property_customer_id) {
      const { data: pc } = await supabase
        .from("property_customers")
        .select("customer_name, desired_area, floor_plan, rent_max, walk_minutes, move_in_time, preferences, ng_points, other_requests")
        .eq("id", convLink.property_customer_id)
        .maybeSingle();
      if (pc) {
        pcName = ((pc as { customer_name?: string | null }).customer_name ?? "").trim();
        if (!resolvedCustomerConditions.trim()) {
          resolvedCustomerConditions = [
            pc.desired_area ? "エリア: " + pc.desired_area : "",
            pc.floor_plan ? "間取り: " + pc.floor_plan : "",
            pc.rent_max ? "家賃上限: " + manYen(pc.rent_max) + "万円" : "",
            pc.walk_minutes ? "駅徒歩: " + pc.walk_minutes + "分以内" : "",
            pc.move_in_time ? "入居希望: " + pc.move_in_time : "",
            pc.preferences ? "希望: " + pc.preferences : "",
            pc.ng_points ? "NG条件: " + pc.ng_points : "",
            pc.other_requests ? "その他: " + pc.other_requests : "",
          ].filter(Boolean).join(" / ").slice(0, 1000);
        }
      }
    }
    if (!resolvedCustomerName) {
      // property_customers（スタッフが実名に修正できる列）→ conversations（LINE表示名由来）の順
      resolvedCustomerName =
        [pcName, isGroupConversationName(convName) ? "" : convName].map((n) => stripNonNameChars(n)).find((n) => isPlausiblePersonName(n)) ?? "";
      if (!resolvedCustomerName) {
        console.warn("[aix-template-generate] 実名として使える顧客名なし（名前なしで生成）:", {
          conversationId, passed: customerName ?? "", pcName, convName,
        });
      }
    }
  }

  // 2026-11-27 作業員A（#820 案B・竹内さん承認「その順で進める」・PICKUP_SPEC_SHARED=on の時だけ・既定 off）: 物件の AIX の文の条件を、探した条件の1枚
  //   （探す命令 automation_commands.payload.pickup_spec・3日の内の一番新しい物）に揃える＝今回だけの条件も文に出る・ブレインの後の書き込みで古くならない。1枚が無ければ今のまま
  if (conversationId && (actionType === "property_send" || actionType === "property_recommendation")) {
    try {
      const ps = await import("@/app/lib/pickup-search-spec");
      // 2026-11-27 作業員A: 番ごとの入れ物（表が読めない時は env だけ）＝夜の見張りが1段戻した時にここも戻る
      try { const ss = await import("@/app/lib/switch-stage"); if (ss.STAGED_SWITCHES.length) ss.enterSwitchStage(await ss.loadSwitchStageCtx(conversationId)); } catch { /* env だけ */ }
      if (ps.pickupSpecSharedOn()) {
        const { data: cmds } = await supabase.from("automation_commands").select("id, payload, created_at").eq("payload->>conversation_id", conversationId).gte("created_at", new Date(Date.now() - 3 * 864e5).toISOString()).order("created_at", { ascending: false }).limit(3);
        const spec = ((cmds ?? []) as Array<{ payload: { pickup_spec?: unknown } | null }>).map((c) => ps.readPickupSpec(c.payload?.pickup_spec)).find(Boolean) ?? null;
        console.log(JSON.stringify({ tag: "aix-template:pickup-spec", conversationId, found: !!spec, temp: spec?.effective.temp ?? [], replaced: !!spec && spec.text !== resolvedCustomerConditions }));
        if (spec?.text) resolvedCustomerConditions = spec.text;
      }
    } catch (e) { console.warn("[aix-template-generate] pickup-spec skipped:", e instanceof Error ? e.message : String(e)); }
  }

  const actionLabel = (actionType && AIX_BUTTON_LABELS[actionType]) || actionCategory || "AIXメッセージ";
  const actionGuide = (actionType && ACTION_GUIDES[actionType]) || "";

  // 5段階正規化ステート（実例/フレーズ検索のエイリアス解決に使用）
  const normalizedState = normalizeStatus(conversationState || "hearing");

  // M4: 申込誘導・内覧誘導のアクション専用ナレッジバケット
  // （generate-reply の applying_pattern / viewing_pattern 専用バケットと同方針 —
  //   pgvector経路のバケットから漏れるため専用クエリで必ず届ける）
  const actionBucketCategory =
    actionType === "application_push"
      ? "applying_pattern"
      : actionType === "viewing_invite" || actionType === "greeting_viewing"
        ? "viewing_pattern"
        : null;

  // ── JST現在時刻 ─────────────────────────────────────────────────────────
  const nowJst = new Date(Date.now() + 9 * 3600 * 1000);
  const jstHour = nowJst.getUTCHours();
  const jstMinute = nowJst.getUTCMinutes();
  const jstDayNames = ["日", "月", "火", "水", "木", "金", "土"];
  const jstDayOfWeek = jstDayNames[nowJst.getUTCDay()];
  const jstDateStr = `${nowJst.getUTCMonth() + 1}/${nowJst.getUTCDate()}(${jstDayOfWeek})`;
  const jstTimeStr = `${jstHour}時${jstMinute < 10 ? "0" : ""}${jstMinute}分`;

  // 管理会社営業時間外かどうか（9時前・18時以降）
  const isMgmtOutOfHours = jstHour < 9 || jstHour >= 18;
  const isLateNight = jstHour >= 21;
  const jstContextNote = `現在: ${jstDateStr} ${jstTimeStr}（JST）` +
    (isMgmtOutOfHours ? " ※管理会社営業時間外（即日確認を約束しない）" : "") +
    (isLateNight ? " ※深夜帯（冒頭に「夜分に失礼いたします！！」を検討）" : "");

  // ── 最終顧客メッセージからの経過時間 ──────────────────────────────────────
  const lastCustomerMsg = (recentMessages ?? [])
    .filter(m => m.sender === "customer" && m.rawCreatedAt)
    .slice(-1)[0];
  let elapsedLabel = "";
  if (lastCustomerMsg?.rawCreatedAt) {
    const diffMs = Date.now() - new Date(lastCustomerMsg.rawCreatedAt).getTime();
    const diffHours = diffMs / 3600000;
    if (diffHours < 1) elapsedLabel = "即レス文脈（1時間以内）";
    else if (diffHours < 8) elapsedLabel = "当日内（数時間後）";
    else if (diffHours < 30) elapsedLabel = "翌日以内";
    else if (diffHours < 72) elapsedLabel = "2〜3日後（追客文脈）";
    else elapsedLabel = "3日以上経過（追客文脈・返信ハードルを下げる）";
  }

  // ── Brain戦略（AIX-META）: あれば方向性として利用 ────────────────────────
  // 即2: ローカル独自定義を廃止し brain-core の SuggestedAixMeta を単一ソースとして参照
  // （型乖離バグの再発防止 — 過去に rent_max 円/万円ズレ・ng_properties デッドコードが同因で発生）。
  // DB内の旧世代 meta に残る形状（preferences: string[] / last_aix_history: string[] /
  // ng_properties: string[]）のみ Legacy 差分として上書き許容する。
  type BrainMetaPsp = {
    area?: string | null;
    floor_plan?: string | null;
    rent_max?: number | null;             // ※ brain-core は円単位の生値で格納（表示時は万円に変換）
    walk_minutes?: number | null;
    move_in_time?: string | null;
    preferences?: string | string[] | null;  // brain-core（SuggestedAixMeta）は string | null・旧metaは string[]
    ng_points?: string | null;
    ng_properties?: Array<string | { property_name: string; room_no?: string | null }>;
    search_urgency?: string;
    [key: string]: unknown;
  };
  type BrainMeta = Omit<NonNullable<SuggestedAixMeta>, "last_aix_history" | "property_search_params"> & {
    last_aix_history?: string | string[] | null;  // brain-core は string | null・旧metaは string[]
    property_search_params?: BrainMetaPsp | null;
  };

  // ── 並列フェッチ①: Brain戦略 + DB学習資産（generate-reply と同一キャッシュ経由）──
  // 各フェッチはエラーでも生成を止めない（資産なしで生成続行 — generate-reply と同方針）
  const [convResult, topPrinciples, lossPatterns, phraseList, dbRulesGeneric, dbRulesAction, actionBucketRes, aixTemplateExRes, aixUsageLogsRes] = await Promise.all([
    conversationId
      ? supabase.from("conversations").select(BRAIN_META_RESTORE_COLUMNS).eq("id", conversationId).single()
      : Promise.resolve({ data: null }),
    getCachedTopPrinciples().catch((err) => { console.error("[aix-template-generate] topPrinciples失敗:", err); return []; }),
    getCachedLossPatterns().catch((err) => { console.error("[aix-template-generate] lossPatterns失敗:", err); return []; }),
    getCachedPhrases(resolvePhraseCategories(normalizedState)).catch((err) => { console.error("[aix-template-generate] phrases失敗:", err); return [] as string[]; }),
    getCachedPromptRules("generate_reply", { conversation_state: normalizedState })
      .catch((err) => { console.error("[aix-template-generate] promptRules失敗:", err); return ""; }),
    // 即1: LEARN-AIXルール配線 — aix-weekly-learning / analyze-diffs が action_type=AIXアクション別に
    // 蓄積する編集差分学習ルール（LEARN-AIX-*）＋アクション専用FEEDBACK等を注入する。
    // includeGlobal=false のため上の generate_reply フェッチ（action_type='generate_reply' OR NULL）とは
    // 取得行が排他 → 重複注入なし。includeLearnAix=true で LEARN-AIX-* の除外を解除。
    actionType
      ? getCachedPromptRules(actionType, { conversation_state: normalizedState }, false, true)
          .catch((err) => { console.error("[aix-template-generate] promptRules(action)失敗:", err); return ""; })
      : Promise.resolve(""),
    // M4: アクション専用ナレッジバケット（application_push → applying_pattern / 内覧系 → viewing_pattern）
    actionBucketCategory
      ? supabase
          .from("ai_reply_knowledge")
          .select("id, title, content, importance")
          .eq("category", actionBucketCategory)
          .neq("hypothesis_status", "rejected")
          .order("importance", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(4)
      : Promise.resolve({ data: null }),
    // A-1: ⭐スター付き【AIX】テンプレート実例のみ（entry_source='aix_template' + 同一 aix_action）
    // 実例の主経路は pgvector（match_aix_reply_examples）に一本化したが、⭐は
    // 「スタッフが明示的に最優秀と認定した採用実績」でありベクトル類似度では拾えないため
    // 最大2件だけ固定シードとして残す（2026-08-31 limit 6 → ⭐限定2件に縮小）
    // 2026-09-01: 母集団を8件に拡大し、訴求シナリオと冒頭フレームが一致する⭐を優先して
    // 2件に絞る（⭐の大半が「お送りした中でも〜」始まりで新着型の生成を汚染していたため）
    actionType
      ? supabase
          .from("ai_reply_examples")
          .select("customer_message, sent_reply, conversation_state, is_starred, reply_angle, aix_action, outcome_status")
          .eq("entry_source", "aix_template")
          .eq("aix_action", actionType)
          .eq("is_starred", true)
          .order("created_at", { ascending: false })
          .limit(8)
      : Promise.resolve({ data: null }),
    // ※ A-2（entry_source='aix_action' の actionType固定直クエリ）は削除。
    //    全員同じ実例セットになりテンプレ感の原因だったため match_aix_reply_examples で代替（2026-08-31）
    // シナリオ判定用: この会話のAIX使用ログ（物件送付実績・直前の空室確認結果）
    // フロントの pickupType / lastAixCheckPattern が来ない場合（リロード後・別導線）のDBフォールバック
    // property_send でも送付回数ベースの角度分岐に使用する（初回まとめ / 継続まとめ判定）
    conversationId && (actionType === "property_recommendation" || actionType === "property_send")
      ? supabase
          .from("aix_usage_logs")
          .select("aix_type, check_pattern, send_keyword, created_at")
          .eq("conversation_id", conversationId)
          .in("aix_type", ["property_send", "property_recommendation", "property_check_result"])
          .order("created_at", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: null }),
  ]);
  // 2026-09-13 監査 抜け1: 下書きを表示すると suggested_aix_meta が消えるため、✨ を押す時点ではほぼ常にブレインの判断なしだった。
  //   表示で消えただけ（控えが最新のお客様発言を見た本分析）なら last_brain_meta から戻す
  // 2026-10-13 テスト専用: その番のブレインの判断を本文で渡す（手元＋テスト専用の会話だけ・本番は isTestModeAllowed が false＝読まない・scripts/yuma-aix-brain-link-test.ts）
  const testBrainMeta = (body as { testBrainMeta?: unknown }).testBrainMeta;
  const brainMeta = testBrainMeta && typeof testBrainMeta === "object" && isTestModeAllowed(process.env) && isTestOnlyConversation(conversationId)
    ? testBrainMeta as BrainMeta
    : conversationId
    ? ((await resolveBrainMetaForGeneration(conversationId, (convResult.data ?? null) as BrainMetaRow | null, "aix-template-generate", { afterStaffSend: true })).meta as BrainMeta | null)
    : null;

  // 汎用ルール（generate_reply+global）とアクション別ルール（LEARN-AIX-*含む）を結合
  const dbRules = [dbRulesGeneric, dbRulesAction].filter(Boolean).join("\n");

  // ── 「1件特にオススメ」訴求シナリオ判定（compare / alternative / first）──────
  type AixUsageLogRow = { aix_type: string | null; check_pattern: string | null; send_keyword?: string | null; created_at: string };
  // 2026-10-28 試験の写し（exam-test-snapshot・テスト専用の会話＋手元だけ）: その番の時点の AIX の履歴を DB の代わりに使う
  const examSnap = examTestSnapshot(body, conversationId);
  const aixUsageLogs = (examSnap?.aixUsage && conversationId && (actionType === "property_recommendation" || actionType === "property_send")
    ? snapshotRows(examSnap.aixUsage, { where: (r) => ["property_send", "property_recommendation", "property_check_result"].includes(String(r.aix_type)), limit: 20 })
    : (aixUsageLogsRes?.data ?? [])) as AixUsageLogRow[];
  // created_at 降順（新しい順）で取得済み
  const propertyLogs = aixUsageLogs.filter(
    (l) => l.aix_type === "property_send" || l.aix_type === "property_recommendation"
  );
  const sentPropertyLogCount = propertyLogs.length;
  // 🚨 今回送信した property_recommendation 自身が既に aix_usage_logs に入っている。
  // AixModal → onAfterSend → log-aix-usage は post_aix テンプレ生成より先に走るため、
  // 生の件数をそのまま使うと「送付実績1回」＝ compare 判定になり、1件しか送っていない
  // 会話でも「お送りさせて頂きましたお部屋の中でも〇〇が〜」という事実と異なる比較表現が
  // 生成されていた（2026-08-31 訴求ずれ事故）。今回送信分を差し引いた「事前送付回数」で判定する。
  const CURRENT_SEND_WINDOW_MS = 30 * 60 * 1000;
  const newestPropertyLog = propertyLogs[0];
  const currentSendAlreadyLogged = Boolean(
    newestPropertyLog &&
    newestPropertyLog.aix_type === "property_recommendation" &&
    Date.now() - new Date(newestPropertyLog.created_at).getTime() < CURRENT_SEND_WINDOW_MS
  );
  // 今回送信分を除いた「事前送付ログ」— 件数だけでなく種別（まとめ/1件）と鮮度も見る。
  // 「お送りした中でも」は“複数の中から選んだ”事実の宣言なので、実質1件しか送っていない
  // 会話では使えない（＝新着/追加提案として紹介するのが正）。
  const priorPropertyLogs = currentSendAlreadyLogged ? propertyLogs.slice(1) : propertyLogs;
  const priorSentPropertyCount = priorPropertyLogs.length;
  const priorBulkSendCount = priorPropertyLogs.filter((l) => l.aix_type === "property_send").length;
  const priorSingleSendCount = priorPropertyLogs.filter((l) => l.aix_type === "property_recommendation").length;
  const hoursSinceLastSend = priorPropertyLogs.length > 0
    ? (Date.now() - new Date(priorPropertyLogs[0].created_at).getTime()) / 3600000
    : null;
  // 2026-09-18 竹内（𝒮 さん事例）「今の状況はブレインが分かっているんやから、それと AIX のところリンクさせて」:
  //   状況（送った物件の件数・退去予定・内覧可否）はブレインの判断を1つの関数から読む＝AIX（aix/action）と同じ物。
  //   ※上の priorSentPropertyCount は「AIX の送付**回数**」。ここで使うのは「送った**物件の件数**」で別物。
  //     まとめ送付1回で5件送っていても回数は1なので、回数で比較の言い方を落とすと事実と合わない。
  const recommendState = resolvePropertySendState({
    brainMeta,
    recentMessages: Array.isArray(recentMessages) ? recentMessages as Array<{ sender?: string | null; text?: string | null }> : [],
    fallbackSentCount: priorSentPropertyCount,
  });
  // 2026-10-06 ⑰ 竹内「お送りした中でもは物件ピックアップの中の物件オススメの物件についてオススメしている形」:
  //   直近の束（物件ピックアップ）の時間と、1通目の🌟の部屋が束の中か（recommend-bundle-server・判定は recommendation-frame.bundleCompareOk）
  const bundleFacts = actionType === "property_recommendation" && conversationId && (process.env.RECOMMEND_BUNDLE_FRAME ?? "on").trim() !== "off"
    ? await loadRecommendBundleFacts(supabase, conversationId, starHeadOf(sentMessage)?.name ?? null)
    : {};
  const propertySendFacts: PropertySendFacts = {
    priorSentPropertyCount,
    priorBulkSendCount,
    priorSingleSendCount,
    hoursSinceLastSend,
    // 訴求シナリオ（比較フレームが使えるか・送付実績があるか）もブレインの件数で決める
    brainSentPropertyCount: recommendState.sentSource === "brain" ? recommendState.sentPropertyCount : null,
    ...(bundleFacts.hoursSinceLastBundle !== undefined ? { hoursSinceLastBundle: bundleFacts.hoursSinceLastBundle, starInLastBundle: bundleFacts.starInLastBundle ?? null } : {}),
  };
  // 直近の property_check_result の結果。ただし確認より後に物件送付AIXが2件以上ある場合は
  // 既に別の文脈へ進んでいるため無効化（古い「募集なし」で代替シナリオに誤爆しない）。
  // ※ 送付1件は許容: 代替フローでは「確認(募集なし)→代替物件AIX送信→橋渡し文生成」の順になるため
  let dbLastCheckPattern: string | null = null;
  let checkIsStale = false;
  {
    let sendsAfterCheck = 0;
    for (const l of aixUsageLogs) {
      if (l.aix_type === "property_check_result") {
        dbLastCheckPattern = l.check_pattern;
        checkIsStale = sendsAfterCheck >= 2;
        break;
      }
      if (l.aix_type === "property_send" || l.aix_type === "property_recommendation") sendsAfterCheck++;
    }
  }
  const effectiveCheckPattern = checkIsStale ? null : (lastAixCheckPattern ?? dbLastCheckPattern);
  // 改善1-d: 直近の property_send/recommendation ログからスタッフ入力キーワードを取得
  // aix/action 時にDBへ保存済み。続き文の ragQuery 先頭に注入して実例検索の命中精度を上げる
  const dbSendKeyword = (
    aixUsageLogs.find(
      (l) => (l.aix_type === "property_send" || l.aix_type === "property_recommendation") && l.send_keyword
    )?.send_keyword ?? null
  );
  const recommendationScenario = resolveRecommendationScenario({
    actionType,
    pickupType,
    checkPattern: effectiveCheckPattern,
    facts: propertySendFacts,
  });

  // ── 実例の冒頭フレーム互換判定 ──────────────────────────────────────────────
  // ⭐実例（ai_reply_examples / entry_source='aix_template'）の大半が
  // 「お送りさせて頂きましたお部屋の中でも〜」で始まるため、新着型・初回提案型でも
  // モデルがその冒頭をそのまま引き写す（実例によるフレーム汚染）。
  // シナリオと矛盾するフレームの実例は後段で並び順を落とし、警告ラベルを付けて注入する。
  // 判定は app/lib/recommendation-frame.ts（AIX ボタン本体と同じ物）
  const exampleFrameOk = (text: string | null | undefined): boolean =>
    isExampleFrameCompatible(text, recommendationScenario);

  // 温度感（purchase_signal_level）による訴求シナリオのCTA強度上書き。
  // engagement_stance='wait'（押してはいけない局面）は brain-core M4 と同じゲートで無効化する
  const signalCtaOverride =
    brainMeta?.engagement_stance === "wait"
      ? ""
      : SIGNAL_CTA_OVERRIDE[brainMeta?.purchase_signal_level ?? ""] ?? "";

  // M4: アクション専用バケットの整形（申込誘導=💡applying / 内覧誘導=🏠viewing）
  type ActionBucketRow = { id: string; title: string | null; content: string; importance: number };
  const actionBucketRows = ((actionBucketRes?.data ?? []) as ActionBucketRow[])
    .filter((r) => (r.content ?? "").trim().length > 0);
  const actionBucketSection = actionBucketRows.length > 0
    ? `━━━━━━━━━━━━━━━━━━━━\n` +
      (actionBucketCategory === "applying_pattern"
        ? "【💡 申込に至った実例パターン（この展開を参考に橋渡し文を組み立てる・文面の丸写しは禁止）】"
        : "【🏠 内見に至った・案内成功の実例パターン（この展開を参考に橋渡し文を組み立てる・文面の丸写しは禁止）】") +
      `\n━━━━━━━━━━━━━━━━━━━━\n` +
      actionBucketRows.map((p, i) => `${i + 1}. ${p.title ? `[${p.title}] ` : ""}${p.content}`).join("\n") + "\n\n"
    : "";

  // A: AIX実例行の型（4経路統合の直クエリ結果キャストで使用）
  type AixExampleRow = {
    customer_message: string | null;
    sent_reply: string | null;
    conversation_state: string | null;
    is_starred: boolean | null;
    reply_angle: string | null;
    aix_action: string | null;
    outcome_status: string | null;
  };

  // M1: 注入した ai_reply_knowledge の id を収集（レスポンス後に used_count テレメトリ）
  const knowledgeUsedIds: string[] = [...actionBucketRows.map((r) => r.id).filter(Boolean)];

  // ── 並列フェッチ②: RAG（winning_patterns + ai_reply_knowledge + ai_reply_examples）──
  let winningSection = "";
  let knowledgeSection = "";
  let examplesSection = "";
  let ragQueryLength = 0;
  let aixVecHitCount = 0;   // match_aix_reply_examples のヒット数（テレメトリ用）
  let aixStarSeedCount = 0; // ⭐直クエリ（A-1）で取得した固定シード実例数（テレメトリ用）
  let unifiedAixExCount = 0;   // 4経路統合後のAIX系実例件数（テレメトリ用）
  let unifiedExCount = 0;      // 4経路統合後の実例総数（テレメトリ用）
  if (process.env.OPENAI_API_KEY) {
    const recentCustomerMsgs = (recentMessages ?? [])
      .filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
      .slice(-3)
      .map((m) => m.text)
      .join(" ");
    // AIX-META全フィールド（action / closing_strategy / reply_direction / checkpoint_stage）を
    // 検索ベクトルに含める（brain-coreのprevMeta 5フィールド注入と同じ設計思想）
    // H1: property_search_params → 希望条件テキスト化（preferences は brain-core 側が string の場合もあるため両対応）
    const psp = brainMeta?.property_search_params;
    const pspPrefs = psp
      ? (Array.isArray(psp.preferences) ? psp.preferences.join("・") : (psp.preferences ?? ""))
      : "";
    const pspText = psp
      ? [
          psp.area ? `エリア: ${psp.area}` : null,
          psp.floor_plan ? `間取り: ${psp.floor_plan}` : null,
          psp.walk_minutes ? `駅徒歩: ${psp.walk_minutes}分以内` : null,
          psp.move_in_time,
          psp.rent_max ? `家賃${psp.rent_max}円以下` : null,
          pspPrefs,
        ].filter(Boolean).join("・")
      : "";
    // 改善1-d: スタッフ入力キーワードを ragQuery 先頭に注入（実例の命中軸をキーワードで強化）
    const kwPrefix = dbSendKeyword ? `【伝えたいこと】${dbSendKeyword} ` : "";
    const ragQuery = [
      kwPrefix,
      `AIXアクション: ${actionLabel}`,
      // 実例検索の主軸をpgvectorに一本化したため、同一actionType内での「文脈の違い」
      // （初回/継続/新着/条件広げ・訴求シナリオ）を検索ベクトルに載せて実例を会話ごとに散らす
      actionType === "property_send"
        ? `送付文脈: ${PROPERTY_SEND_CONTEXT_LABELS[resolvePropertySendContext({ pickupType, priorSentPropertyCount })]}`
        : "",
      recommendationScenario ? `訴求シナリオ: ${RECOMMENDATION_SCENARIO_LABELS[recommendationScenario]}` : "",
      pickupType ? `ピックアップ種別: ${pickupType}` : "",
      actionType === "property_send" || actionType === "property_recommendation"
        ? `事前の物件送付回数: ${priorSentPropertyCount}回（${priorSentPropertyCount === 0 ? "初回送付" : "継続送付"}）`
        : "",
      resolvedCustomerConditions ? `希望条件: ${resolvedCustomerConditions.slice(0, 200)}` : "",
      brainMeta?.action && AIX_BUTTON_LABELS[brainMeta.action]
        ? `Brain推奨アクション: ${AIX_BUTTON_LABELS[brainMeta.action]}`
        : "",
      brainMeta?.closing_strategy ? `成約戦略: ${brainMeta.closing_strategy}` : "",
      brainMeta?.reply_direction ? `返信方向: ${brainMeta.reply_direction}` : "",
      brainMeta?.checkpoint_stage ? `フェーズ詳細: ${brainMeta.checkpoint_stage}` : "",
      brainMeta?.customer_emotion ? `顧客感情: ${brainMeta.customer_emotion}` : "",
      brainMeta?.latent_intent ? `潜在動機: ${brainMeta.latent_intent}` : "",
      brainMeta?.current_property ? `注目物件: ${brainMeta.current_property}` : "",
      // H1: 顧客インテント・成功パターン・キートピック等を検索ベクトルに追加
      // （generate-reply の brainContext と同構成 — winning_patterns / knowledge の命中精度向上）
      brainMeta?.customer_intent ? `顧客インテント: ${brainMeta.customer_intent}` : "",
      brainMeta?.winning_pattern ? `成功パターン: ${brainMeta.winning_pattern}` : "",
      brainMeta?.key_topics?.length ? `キートピック: ${brainMeta.key_topics.join("・")}` : "",
      brainMeta?.recommended_tone ? `推奨トーン: ${brainMeta.recommended_tone}` : "",
      brainMeta?.human_type_label ? `人物タイプ: ${brainMeta.human_type_label}` : "",
      brainMeta?.repeated_concern ? `繰り返し懸念: ${brainMeta.repeated_concern}` : "",
      // P0-3: 購入意欲・押し引きスタンスをembeddingに乗せる（申込打診・内覧誘導の実例精度向上）
      brainMeta?.purchase_signal_level ? `温度感: ${brainMeta.purchase_signal_level}` : "",
      brainMeta?.engagement_stance ? `押し引き: ${brainMeta.engagement_stance}` : "",
      // P1-2: 顧客プロファイル（AI分析）をRAGクエリに追加（設計知見③の「二重接続」完成）
      customerSummary ? `顧客プロファイル: ${customerSummary.slice(0, 200)}` : "",
      pspText ? `希望条件: ${pspText}` : "",
      // 直前に何のAIXを送ったかは続き文の実例検索に直結する文脈（generate-reply の [AIX履歴] と同形式）
      ...(brainMeta?.last_aix_history ? [`[AIX履歴]${String(brainMeta.last_aix_history).slice(0, 100)}`] : []),
      conversationState ? `フェーズ: ${STATE_LABEL[conversationState] ?? conversationState}` : "",
      recentCustomerMsgs.slice(0, 200),
    ].filter(Boolean).join(" | ").slice(0, 2000);
    ragQueryLength = ragQuery.length;
    // 2026-09-13 AIX-META × RAG 監査: 問いは「探す文書と同じ構成」にする。上の ragQuery（AIX-META・プロファイル 約20項目）は
    //   成功パターン（人物像＋パターンで埋め込み）にだけ使い、ナレッジ・実例（state＋顧客発言で埋め込み・戦略語なし）は
    //   キーワード＋state＋顧客発言の問いで引く（本番の問いで戦略語入りの問いは実例・ナレッジの精度を下げていた: 0.636→0.666 / 0.485→0.525）
    const docQuery = recentCustomerMsgs.trim()
      ? `${kwPrefix}${normalizedState}: [顧客]${recentCustomerMsgs.slice(0, 600)}`.slice(0, 2000)
      : ragQuery;

    try {
      const [emb, docEmbRaw] = await Promise.all([
        generateEmbedding(ragQuery),
        docQuery === ragQuery ? Promise.resolve(null) : generateEmbedding(docQuery),
      ]);
      const docEmb = docEmbRaw ?? emb;
      if (emb && docEmb) {
        const stateAliases = STATE_SEARCH_ALIASES[normalizedState] ?? [normalizedState];
        const [wpRes, knRes, exRes, aixExRes] = await Promise.all([
          supabase.rpc("match_winning_patterns", {
            query_embedding: emb,
            // H2: メタデータ再ランキングの母集団を確保するため 6→10 に拡大
            match_count: 10,
            min_importance: 8,
          }),
          // generate-reply の fetchKnowledge と同構成（match_count拡大 + importance/similarity/鮮度スコアリング）
          supabase.rpc("match_reply_knowledge", {
            query_embedding: docEmb,
            match_count: 40,
            min_importance: 7,
          }),
          // ⭐実例（スタッフの実返信）— 文体・テンポ再現の最重要ソース（generate-reply の fetchExamples と同RPC）
          supabase.rpc("match_reply_examples", {
            query_embedding: docEmb,
            match_count: 20,
            filter_states: stateAliases,
          }),
          // AIX専用pgvector検索（match_reply_examplesとは別RPC・entry_source IN ('aix_template','aix_action')）
          // match_reply_examples は entry_source='line_reply' ハードコードのためAIX実例が永遠に
          // ヒットしない → 専用RPCで過去の【AIX】テンプレート続き文・橋渡し文実例を類似検索する
          //（同一actionは+0.05ブースト）
          // 実例の主経路になったため母集団を 10 → 15 に拡大（dedupe後も6件を埋められるように）
          supabase.rpc("match_aix_reply_examples", {
            query_embedding: docEmb,
            match_count: 15,
            filter_action: actionType ?? null,
          }),
        ]);
        // H2: RPCが返すメタデータ列（checkpoint_stage / customer_intent / win_rate / human_type_label）を型に追加
        // （match_winning_patterns はこれらを既に返却している — brain-core の ragWinningPatterns 型と同構成）
        type WpRow = {
          situation: string | null;
          pattern: string;
          closing_action: string | null;
          notes: string | null;
          checkpoint_stage?: string | null;
          customer_intent?: string | null;
          win_rate?: number | null;
          human_type_label?: string | null;
          similarity: number;
        };
        // H2: similarity フィルタ後、brainMeta とのメタデータ一致＋win_rate で複合スコア再ランキング
        const wpRows = ((wpRes.data ?? []) as WpRow[])
          .filter((w) => w.similarity >= 0.5)
          .map((w) => ({
            ...w,
            score: (w.similarity ?? 0)
              + (brainMeta?.checkpoint_stage && w.checkpoint_stage === brainMeta.checkpoint_stage ? 0.12 : 0)
              + (brainMeta?.customer_intent && w.customer_intent === brainMeta.customer_intent ? 0.15 : 0)
              + (w.win_rate ?? 0) * 0.1,
          }))
          .sort((a, b) => b.score - a.score)
          .slice(0, 6);
        if (wpRows.length > 0) {
          winningSection =
            `━━━━━━━━━━━━━━━━━━━━\n【過去の成約パターン（似た状況で効いた戦い方 — トーン・構成の参考にする）】\n━━━━━━━━━━━━━━━━━━━━\n` +
            wpRows.map((w) => {
              const parts = [
                w.situation ? `状況: ${w.situation}` : "",
                w.human_type_label ? `顧客タイプ: ${w.human_type_label}` : "",
                `パターン: ${w.pattern}`,
                w.closing_action ? `クロージング: ${w.closing_action}` : "",
                w.notes ? `補足: ${w.notes}` : "",
              ].filter(Boolean).join(" / ");
              return `・${parts}`;
            }).join("\n") + "\n\n";
        }
        const kn = buildKnowledgeSections((knRes.data ?? []) as KnowledgeHit[]);
        if (kn.text) {
          knowledgeSection = wrapKnowledgeSection(kn.text);
          knowledgeUsedIds.push(...kn.usedIds);
        }
        // AIX橋渡し文実例（pgvector）: 多様性が高いため閾値を0.45に緩和（⭐+0.15ブーストは共通）
        aixVecHitCount = ((aixExRes.data ?? []) as ExampleHit[]).length;
        // pgvectorがAIX実例の主経路。⭐直クエリ（最大2件）と合わせて6件枠を埋めるため 4 → 8 に拡大
        const aixVecRows = rankExamples((aixExRes.data ?? []) as ExampleHit[], 0.45).slice(0, 8);
        const lineVecRows = rankExamples((exRes.data ?? []) as ExampleHit[]).slice(0, 6);

        // 【3経路統合】優先タイア: ①⭐直クエリaix_template（固定シード最大2件） >
        // ②pgvector AIX（主経路・会話ごとに変動） > ③pgvector line_reply
        // AIX系最大6件・line系最大2件・全体横断dedupe
        const toUnifiedEx = (r: { customer_message?: string | null; sent_reply?: string | null; is_starred?: boolean | null; aix_action?: string | null; outcome_status?: string | null }) =>
          ({ customer_message: r.customer_message ?? null, sent_reply: r.sent_reply ?? null, is_starred: r.is_starred ?? null, aix_action: r.aix_action ?? null, outcome_status: r.outcome_status ?? null });
        // ⭐固定シード: 訴求シナリオと冒頭フレームが一致するものを優先し最大2件に絞る
        const starPool = ((aixTemplateExRes?.data ?? []) as AixExampleRow[]).map(toUnifiedEx);
        const tierA = [
          ...starPool.filter((e) => exampleFrameOk(e.sent_reply)),
          ...starPool.filter((e) => !exampleFrameOk(e.sent_reply)),
        ].slice(0, 2);
        aixStarSeedCount = tierA.length;
        const tierB = aixVecRows.map(r => ({ ...r, aix_action: null, outcome_status: r.outcome_status ?? null }));
        const tierD = lineVecRows.map(r => ({ ...r, aix_action: null, outcome_status: null }));

        // 成約アウトカム還流: closed_won 実例を AIX系の先頭に昇格（成約実績ある実例を few-shot の最初に）
        // Array.sort は stable のため同一 outcome 内では tierA > tierB の優先順が維持される
        const outcomeRank = (s: string | null) =>
          s === "closed_won" ? 0 : s === "applied" ? 1 : s === "viewing" ? 2 : 3;
        // 訴求シナリオと冒頭フレームが一致する実例を最優先（不一致でも文体参考として残すが後ろに置き警告を付ける）
        const frameRank = (t: string | null) => (exampleFrameOk(t) ? 0 : 1);
        const sortedTierABC = [...tierA, ...tierB].sort(
          (a, b) =>
            frameRank(a.sent_reply) - frameRank(b.sent_reply) ||
            outcomeRank(a.outcome_status) - outcomeRank(b.outcome_status)
        );

        const seenUnified = new Set<string>();
        const unifiedAix: { customer_message: string | null; sent_reply: string | null; is_starred: boolean | null; aix_action: string | null; outcome_status: string | null }[] = [];
        const unifiedLine: { customer_message: string | null; sent_reply: string | null; is_starred: boolean | null; aix_action: string | null; outcome_status: string | null }[] = [];
        for (const ex of sortedTierABC) {
          const key = (ex.sent_reply ?? "").trim();
          if (!key || seenUnified.has(key)) continue;
          seenUnified.add(key);
          if (unifiedAix.length < 6) unifiedAix.push(ex);
        }
        for (const ex of tierD) {
          const key = (ex.sent_reply ?? "").trim();
          if (!key || seenUnified.has(key)) continue;
          seenUnified.add(key);
          if (unifiedLine.length < 2) unifiedLine.push(ex);
        }
        const unified = [...unifiedAix, ...unifiedLine];
        unifiedAixExCount = unifiedAix.length;
        unifiedExCount = unified.length;
        if (unified.length > 0) {
          const unifiedText = unified.map((ex, i) =>
            `--- 実例${i + 1}${ex.is_starred ? " ⭐" : ""}${ex.outcome_status === "closed_won" ? " 🏆成約" : ex.outcome_status === "applied" ? " 📝申込" : ""}${ex.aix_action && ex.aix_action !== actionType ? ` (AIX:${ex.aix_action})` : ""}` +
            (exampleFrameOk(ex.sent_reply) ? "" : " ⚠️今回の訴求シナリオとは冒頭フレームが異なる実例") +
            ` ---\n` +
            `[お客様の状況] 「${safeSlice(ex.customer_message ?? "", 200)}」\n` +
            `[実際に送った続き文] 「${safeSlice(neutralizeWaitedInExample(ex.sent_reply), 600)}」` +
            (exampleFrameOk(ex.sent_reply)
              ? ""
              : `\n[⚠️注意] この実例の冒頭は今回の訴求シナリオでは事実と異なるため絶対に流用しない。文体・テンポ・絵文字の使い方のみ参考にすること。`)
          ).join("\n\n");
          // 強指示: AIX実例に「忠実に再現」を付ける（旧aixExamplesSectionの弱指示「参考に」から強化）
          examplesSection =
            "━━━━━━━━━━━━━━━━━━━━\n" +
            "【⭐ 実際に送った続き文の実例（AIX橋渡し文・文体再現の最重要ソース）】\n" +
            "━━━━━━━━━━━━━━━━━━━━\n" +
            "文体・テンポ・絵文字・感嘆符・構成をこの実例から忠実に再現すること。" +
            "固有の事実（金額・物件名・日程）は今回の会話履歴/AIXメッセージに記載があるもののみ使うこと（実例からの持ち込みは絶対禁止）。\n\n" +
            unifiedText + "\n\n";
        }
      }
    } catch {
      // RAG失敗は無視して生成継続（既存方針: adapt/brain-coreと同じ）
    }
  }

  // ── H3: RAGフォールバック（OPENAI_API_KEY未設定・embedding失敗・RPC空振り時）──────
  // generate-reply の fetchKnowledge / fetchExamples のフォールバック経路と同方針。
  // pgvector不発でも実例・重要ナレッジをゼロにせず文体再現力を維持する。
  if (!examplesSection || !knowledgeSection) {
    try {
      const fbStates = Array.from(new Set([
        ...(STATE_SEARCH_ALIASES[normalizedState] ?? [normalizedState]),
        ...(conversationState ? [conversationState] : []),
      ]));
      // B: フォールバック実例はAIX実績を優先する4段リトライ
      //   ⓪ entry_source='aix_template' + aix_action=actionType（【AIX】テンプレート続き文の実績・本命）
      //   ① entry_source='aix_action' + aix_action=actionType（同一AIXボタンの橋渡し文実績）
      //   ② entry_source='aix_action' のみ（アクション不問のAIX橋渡し文実績）
      //   ③ entry_source='line_reply'（従来 — 通常返信の実例で文体だけでも維持）
      const fetchFallbackExamples = async () => {
        const selectCols = "customer_message, sent_reply, conversation_state, is_starred, reply_angle";
        if (actionType) {
          const r0 = await supabase
            .from("ai_reply_examples")
            .select(selectCols)
            .eq("entry_source", "aix_template")
            .eq("aix_action", actionType)
            .order("is_starred", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(6);
          if ((r0.data?.length ?? 0) > 0) return r0;
          const r1 = await supabase
            .from("ai_reply_examples")
            .select(selectCols)
            .eq("entry_source", "aix_action")
            .eq("aix_action", actionType)
            .order("is_starred", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(6);
          if ((r1.data?.length ?? 0) > 0) return r1;
        }
        const r2 = await supabase
          .from("ai_reply_examples")
          .select(selectCols)
          .eq("entry_source", "aix_action")
          .order("is_starred", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(6);
        if ((r2.data?.length ?? 0) > 0) return r2;
        return supabase
          .from("ai_reply_examples")
          .select(selectCols)
          .in("conversation_state", fbStates)
          .eq("entry_source", "line_reply")
          .order("is_starred", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(6);
      };
      const [fbExRes, fbKnRes] = await Promise.all([
        !examplesSection ? fetchFallbackExamples() : Promise.resolve({ data: null }),
        !knowledgeSection
          ? supabase
              .from("ai_reply_knowledge")
              .select("id, title, content, category, importance, hypothesis_status, created_at")
              .gte("importance", 8)
              .neq("hypothesis_status", "rejected")
              .order("importance", { ascending: false })
              .order("id", { ascending: true })
              .limit(20)
          : Promise.resolve({ data: null }),
      ]);
      if (!examplesSection && (fbExRes.data?.length ?? 0) > 0) {
        // similarity 0.5 を付与して既存の整形ロジック（閾値0.5・⭐ブースト順位付け）を通す
        const fbRows = (fbExRes.data as Array<Omit<ExampleHit, "similarity">>).map((ex) => ({ ...ex, similarity: 0.5 }));
        const exText = buildExamplesSection(fbRows);
        if (exText) examplesSection = wrapExamplesSection(exText);
      }
      if (!knowledgeSection && (fbKnRes.data?.length ?? 0) > 0) {
        const fbRows = (fbKnRes.data as Array<Omit<KnowledgeHit, "similarity">>).map((k) => ({ ...k, similarity: 0.5 }));
        const kn = buildKnowledgeSections(fbRows);
        if (kn.text) {
          knowledgeSection = wrapKnowledgeSection(kn.text);
          knowledgeUsedIds.push(...kn.usedIds);
        }
      }
    } catch (err) {
      console.error("[aix-template-generate] RAGフォールバック失敗（資産なしで生成続行）:", err);
    }
  }

  // ── フレーズ辞書（phrase_dictionary — generate-reply と同一キャッシュ）────────
  const phrasesSection = phraseList.length > 0
    ? `【スモラのフレーズ集（参考程度に・⭐実例を最優先すること）】\n` +
      phraseList.slice(0, 10).map((p) => `「${p}」`).join("　") + "\n\n"
    : "";

  // ── コンテキスト整形 ─────────────────────────────────────────────────────
  const nowMs = Date.now();
  // 2026-10-06 竹内（見木さん）: 前の物件のやり取り（今の通＝直前15分のスタッフの送信は除く）からの時間。入口（時系列の1行）と出口（先ほど→以前）が同じ物を見る
  const recencyLast = lastRoomExchange(Array.isArray(recentMessages) ? recentMessages as ExchangeMsg[] : [], nowMs);
  const recencyNote = buildRecencyNote(recencyLast, nowMs);
  const history = (recentMessages ?? [])
    .slice(-15)
    .map((m) => {
      const who = m.sender === "customer" ? "お客様" : (m.isAix ? "スモラ(AIX送信)" : "スモラ");
      const timeLabel = relativeTimeLabel(m.rawCreatedAt, nowMs);
      if (m.text === "[画像]" || m.text === "[動画]") return `${who}${timeLabel}: 【画像・資料を送付】`;
      if (!m.text) return null;
      return `${who}${timeLabel}: ${m.text}`;
    })
    .filter(Boolean)
    .join("\n");

  const pendingSection = (pendingScheduledMessages ?? [])
    .map((m) => m.text ?? "").filter(Boolean).join("\n\n---\n\n");

  const stateLabel = STATE_LABEL[conversationState || ""] || conversationState || "不明";

  // ── 即2: AIX-META 鮮度・整合ゲート ────────────────────────────────────────
  // analyzed_msg_ts（brainが分析時点で見ていた最新顧客メッセージの時刻）より新しい顧客
  // メッセージが届いている場合、戦略は古い前提 → 警告付き注入で会話履歴を優先させる
  // （generate-reply の T1/T2 判定と同じ基準・比較相手はフロントから来た最新の会話履歴）
  const isStaleMeta = Boolean(
    brainMeta?.analyzed_msg_ts &&
    lastCustomerMsg?.rawCreatedAt &&
    new Date(lastCustomerMsg.rawCreatedAt).getTime() > new Date(brainMeta.analyzed_msg_ts).getTime()
  );

  // 即2: ng_properties は brain-core が property_search_params 配下に格納する
  // （旧デッドコード: トップレベル brainMeta.ng_properties 参照は永久に発火しなかった）。
  // 旧世代metaの string[] 形状もフォールバックで拾う
  const ngPropsRaw = brainMeta?.property_search_params?.ng_properties ?? [];
  const ngPropLabels = ngPropsRaw
    .map((p) => typeof p === "string" ? p : `${p.property_name}${p.room_no ? ` ${p.room_no}` : ""}`)
    .filter((s) => s.trim().length > 0);

  // 2026-09-18 竹内「テンプレートよくわからん文生成される」:
  //   旧実装は同じ brainMeta を**生で・「必ず入れろ」と強制**して渡していた（返信生成にある安全装置が1つも無かった）。
  //   ・古い判断でも鮮度従属フィールドをそのまま注入 ・repeated_concern は「必ず拾う」
  //   ・latent_intent は「最低1つ本文に含めること」 ・winning_pattern（＝スタッフの行動計画）を生で「応用しろ」
  //   さらに repeated_concern は brain-core が20字で機械的に切っており、実データの20字ちょうど5件は全部
  //   途中で切れていた（「契約書類・手続きの確認（引き落とし口座書」）。それを「必ず拾え」と渡していた。
  //   → 整形と渡し方を brain-strategy-note.ts に1本化し、返信生成と同じ扱いに揃える（四者同名）
  // 2026-10-13 竹内「AIX テンプレートはブレインに連動できていない」: ブレインの本質（turn_contract）とお客様の状態を材料に（aix/action と同じ関数・AIX_BRAIN_CONTRACT=off で旧）
  //   ⚠ 10/14 既定 off（案）: ✨（AIX の後の2通目）は試し3回とも近さ 0.44→0.43 と少し下がった（材料が1通目の番の依頼で、2通目の形には効かない）。AIX_BRAIN_CONTRACT_TEMPLATE=on で入れる
  const tplContractNote = actionType && stagedOnGlobal("AIX_BRAIN_CONTRACT_TEMPLATE", process.env)
    ? buildAixContractNote({ meta: brainMeta as AixContractMeta, action: actionType, checkPattern: actionType === "property_check_result" ? effectiveCheckPattern : null, messages: Array.isArray(recentMessages) ? recentMessages : [] })
    : "";
  // 2026-11-05 竹内さん（KB P1 b834d9f0＋追記「AIX テンプレートは AIX の事を中心に・複雑な番は AIX → テンプレート → 返信の3通」）:
  //   この番の組み立て（two-message-plan）から、この2通目で一緒に答える質問／後ろの返信に回す質問だけを渡す（判断はブレインの turn_contract の route のまま）。
  //   10/14 の AIX_BRAIN_CONTRACT_TEMPLATE（依頼を全部渡す）は2通目の形に効かず近さが下がった＝ここは「この通で答える／書かない」の割り振りだけ。
  //   既定 on（11/05 統括役の決め・止める TWO_MESSAGE_PLAN=off・two-message-plan.twoMessagePlanOn）・古い判断（isStaleMeta）では渡さない
  const twoMsgPlan = twoMessagePlanOn() && !isStaleMeta && actionType
    // 統括が置いた組み立て（meta.two_message_plan・1つの正）が先。無い時だけここで作る
    ? (planFromMeta(brainMeta, lastCustomerMsg?.rawCreatedAt ?? null) ?? planMessages({ asks: ((brainMeta as { turn_contract?: { asks?: PlanAsk[] } } | null)?.turn_contract?.asks ?? null), finalAix: (brainMeta?.action as string | undefined) ?? null }))
    : null;
  const twoMsgNote0 = twoMsgPlan ? templateReplyPartNote(twoMsgPlan, actionType) : "";
  // 2026-11-19 作業員M（統括役の割り振り・継ぎ目②の読む側・ASK_PROGRESS_READ=on の時だけ・既定 off）: この番で実際に送った所まで（conversations.ask_progress）を
  //   要件の帳面（meta.ask_ledger）と突き合わせ、まだ答えていない要件・もう答えた要件・次の通を2通目の書き手に渡す（今の帳面の続きの記録だけ・古い番の記録は読まない）
  let askProgressNoteText = "";
  try {
    const al = await import("@/app/lib/ask-ledger");
    // 2026-11-22 作業員M: 2通目の文を変える注記は ASK_PROGRESS_AIX_NOTE（既定 off）に分けた（ASK_PROGRESS_READ は記録だけで既定 on）
    if (al.askProgressAixNoteOn() && conversationId && !isStaleMeta) {
      const led = al.askLedgerOf(brainMeta);
      if (led) {
        const { data: apRow } = await supabase.from("conversations").select("ask_progress").eq("id", conversationId).maybeSingle();
        askProgressNoteText = al.askProgressNote(led, al.askProgressOf(led, (apRow as { ask_progress?: unknown } | null)?.ask_progress));
      }
    }
  } catch (e) { console.warn(JSON.stringify({ tag: "aix-template:ask-progress-failed", error: e instanceof Error ? e.message : String(e) })); }
  const twoMsgNote = [twoMsgNote0, askProgressNoteText].filter(Boolean).join("\n");
  // 2026-11-12 竹内さんの決定「Aでおねがい」（AIX_SECOND_REREAD=on・既定 off・aix-second-reread.ts）: ブレインの勧めた AIX と押された AIX が違う2通目は、
  //   押された AIX を正として、その意味で読み直した結果（なぜ今・何に応えるか・押さえる要点）を渡す。前の方向（返信方向・勝ちパターン・判断理由）は渡さない。
  //   読み直せない時は案B（方向を渡さず、押された AIX と会話だけ）。道は変えない（押された AIX が道）
  const rereadOn = aixSecondRereadOn() && !!actionType && !!String(sentMessage ?? "").trim() && !!brainMeta && brainPressedDiffer(brainMeta?.action as string | null | undefined, actionType);
  let secondRereadNote = "";
  if (rereadOn) {
    let meaning = "";
    try { meaning = (await import("@/app/lib/aix-catalog")).aixMeaningForGenerator(actionType as string, pickupType ?? null, { maxExemplars: 0 }); } catch { meaning = ""; }
    const bmr = brainMeta as (SuggestedAixMeta & { customer_concern?: { topic?: string; object?: string } | null; customer_mindset?: { decideGap?: { quote?: string | null } | null } | null }) | null;
    const readings = [
      bmr?.latent_intent ? `潜在動機: ${bmr.latent_intent}` : "",
      bmr?.customer_concern ? `不安・関心: ${bmr.customer_concern.topic ?? ""} ${bmr.customer_concern.object ?? ""}` : "",
      bmr?.customer_emotion ? `気持ち: ${bmr.customer_emotion}` : "",
      bmr?.customer_mindset?.decideGap?.quote ? `決め手の残り: 「${bmr.customer_mindset.decideGap.quote}」` : "",
    ].filter(Boolean);
    // AIX_SECOND_REREAD=b は案B だけ（読み直さない・試験の比べ用）
    const rr = isStaleMeta ? { reread: null, ms: 0, skipped: "stale" } : aixSecondRereadMode() === "b" ? { reread: null, ms: 0, skipped: "mode_b" } : await (await import("@/app/lib/aix-second-reread-server")).rereadForPressedAix({
      conversationId: conversationId ?? null, pressedLabel: actionLabel, meaning, firstMessage: String(sentMessage ?? ""),
      recent: Array.isArray(recentMessages) ? recentMessages : [], customerName: resolvedCustomerName ?? customerName ?? null, readings,
    });
    const brainAct = (brainMeta?.action as string | undefined) ?? "";
    secondRereadNote = rereadNote({ pressedLabel: actionLabel, brainLabel: brainAct ? (AIX_BUTTON_LABELS[brainAct] ?? brainAct) : null, reread: rr.reread });
    if (rr.reread) noteWriterMark("second_reread"); // 2026-12-01 作業員A（書き手の印・記録だけ）
    console.log(JSON.stringify({ tag: "aix-template-generate:second-reread", pressed: actionType, brain: brainAct || null, ok: !!rr.reread, skipped: rr.skipped ?? null, ms: rr.ms }));
  }
  const brainMetaSection = buildBrainStrategyNote(rereadOn ? stripBrainDirection(brainMeta as unknown as Record<string, unknown>) as unknown as typeof brainMeta : brainMeta, {
    fresh: !isStaleMeta,
    otherActionLabel: !rereadOn && actionType && brainMeta?.action && brainMeta.action !== actionType
      ? (AIX_BUTTON_LABELS[brainMeta.action] ?? brainMeta.action)
      : null,
    actionLabel,
    ngPropertyLabels: ngPropLabels,
    signalGuides: SIGNAL_CTA_GUIDES,
    contractPresent: !!tplContractNote,
  }) + (tplContractNote ? `${tplContractNote}\n\n` : "");
  if (brainMetaSection.trim() && !isStaleMeta) noteWriterMark("aix_text_got_brain"); // 2026-12-01 作業員A（AIX の連携の地図の土台②・受け取りの印・記録だけ・中身は変えない）（ブレインの判断の注記が書き手に入った）

  // preferences が string の場合は配列化、null/undefined の場合は空配列
  // （string を配列スプレッドすると1文字ずつ分解され「広 / め / ・ / 綺 / 麗」になるバグ防止 — ragQuery側と同処理）
  const userPromptPrefsRaw = brainMeta?.property_search_params?.preferences;
  const prefList = Array.isArray(userPromptPrefsRaw)
    ? userPromptPrefsRaw
    : typeof userPromptPrefsRaw === "string" && userPromptPrefsRaw
    ? [userPromptPrefsRaw]
    : [];

  // 2026-09-20 竹内「AIX テンプレート、AIX の内容との関係性での生成が重要」:
  //   直前に AIX で送った1通目を材料として渡す。実測（scripts/audit-aix-chain-coherence.ts・90日・1,419組）で
  //   スタッフは1通目を見て2通目を書いており、重複はほぼ0（未来形0.2%／ご査収の重ね3.1%／挨拶の重ね2.0%）。
  //   渡していなかったので、AI は会話履歴だけを頼りに書いて1通目と噛み合わない文を作れてしまっていた。
  // 物件オススメの直後の2通目は、形を second-message-scene が決める → 1通目との関係（重ねない物）だけを渡す
  // 2026-10-01: ピックアップの後に推す物件が決まった時も同じ（下で pickupPush が決まったら作り直す）
  // 見積書の直後の2通目も「続きの一言・見立て・CTA 8.8%」の全種類の平均の段落は渡さない（形は estimate-second-message）
  let aixChainNote = buildAixChainNote(sentMessage, { recommendScene: actionType === "property_recommendation" || (actionType === "estimate_sheet" && isEstimateCard(sentMessage)) });
  if (aixChainNote) {
    console.log(JSON.stringify({ tag: "aix-template-generate:chain-note", actionType, len: (sentMessage ?? "").length }));
  }

  // 2026-09-20 竹内「生成される文が長すぎる。実際の成約データや直近の会話をみて改善する」:
  //   このプロンプトには**長さの指示が1つも無かった**（設計知見「長さの上限をプロンプトに書く」）。
  //   実測（scripts/audit-template-length.ts・120日）: property_recommendation は 生成257字 → 実送信234字、
  //   property_send_widen は 生成170字 → 実送信112字。実送信2通目の中央値は120字・4行で、
  //   **成約した会話では108字・3行**、140字未満が69.5%。
  const lengthNote = buildLengthNote(actionType);

  // ── 2026-09-21 竹内「付けるかはブレインが判断する。お客さんの反応見て刺さっているなら、誘導する」──
  //   CTA の有無をプロンプトの言葉で釣ろうとすると振り子になる（0%→31%→38%）。
  //   **お客様の直近の発言の分類**（返信生成と同じ classifyCustomerResponse）と AIX の種類で決める。
  //   実測（scripts/audit-cta-trigger.ts・1,424組）: positive 30.6%（成約では60%）／concern 3.2%／
  //   condition_change 1.1% ／ AIX 別は 待ち合わせ50% 内覧日調整49% 申込へ29% 見積書22% …
  //   物件ピックアップ3% ヒアリング0%。
  //   ⚠ purchase_signal_level は使わない（設計知見「peak は申込しそうではなく申込したを言っていた」）。
  const ctaGuidance = (() => {
    try {
      const list = Array.isArray(recentMessages) ? recentMessages : [];
      const lastCust = [...list].reverse().find((m) => m.sender === "customer" && (m.text ?? "").trim());
      if (!lastCust) return null;
      const idx = list.lastIndexOf(lastCust);
      const prevStaff = [...list.slice(0, idx)].reverse().find((m) => m.sender === "staff" && (m.text ?? "").trim());
      const staffTurn = classifyLastStaffTurn(prevStaff?.text ?? "", { lastStaffAt: prevStaff?.rawCreatedAt ?? null });
      const sub = analyzeSubstance(lastCust.text ?? "", undefined, { staffAskedQuestion: staffTurn.kind === "question_to_customer" });
      const cr = classifyCustomerResponse(sub, staffTurn);
      // 2026-10-07 訴求のタイミング: まだ内覧できない部屋（退去予定）なら内覧の誘いを申込（抑えた状態でご内覧）に（app/lib/appeal-timing.ts）
      const g = appealTimingEnabled() ? adjustCtaForRoom(resolveCtaGuidance({ customerKind: cr.kind, positiveKind: cr.positive?.kind ?? null, action: actionType }), recommendState.notViewable)
        : resolveCtaGuidance({ customerKind: cr.kind, positiveKind: cr.positive?.kind ?? null, action: actionType });
      console.log(JSON.stringify({ tag: "aix-template-generate:cta", actionType, customerKind: cr.kind, positive: cr.positive?.kind ?? null, mode: g.mode, ctaKind: g.kind, reason: g.reason }));
      return g;
    } catch (e) {
      console.warn("[aix-template-generate] cta guidance failed:", e instanceof Error ? e.message : e);
      return null;
    }
  })();

  // ── 2026-09-30 竹内「1件オススメは特にオススメ。刺さる→内覧誘導／刺さりそうだが退去予定→退去予定と伝えて申込誘導／
  //   そこまで刺さらなそう→お手隙の際にご査収ください」: 1通目と同じ関数（app/lib/recommend-cta.ts）で締めを決める。
  //   採点は1通目の物件（見出しの建物名・号室）に当たる行だけ使う。読めなければ「ご査収」に倒れる（押しすぎない）。
  //   ⚠ 上の ctaGuidance（一般の CTA 率）とは別の請求として二重に入れない: 物件オススメの時はこちらだけを渡す
  let recCta: RecommendCtaDecision | null = null;
  // 2026-11-15 作業員K: 訴求の計画を読む側の3つ目（オススメポイント＝資料の事実×希望の網・APPEAL_PLAN_READ=on の時だけ記録に使う）
  let appealPlanFactCands: AppealCandidate[] = [];
  let appealPlanWants: Array<{ key: string; from?: string | null }> = [];
  // 2026-09-30 竹内「資料もちゃんとよみとった方がよいなら、読みとったのを AIX テンプレートの部分にも渡す」:
  //   1通目の物件に当たる売上サポの行（採点と同じ行）から、資料の現況・駅・築年・敷金礼金・ご希望に合う点を読む（AD・点数は渡さない）
  let materialRow: SecondMaterialRow | null = null;
  // 2026-10-01 竹内さん了承「実送信の形に合わせる」(b): 物件ピックアップ（複数）の直後の2通目も、物件オススメの2通目と同じ形にする。
  //   推す物件は売上サポで送った行（送った印つき）の並びの先頭（=送った画像の1枚目・👑が先頭）。行が2件以上読めない時は今まで通り
  let pickupPush: PickupPushRow | null = null;
  let bundleCommonNote2 = "";
  if (actionType === "property_send" && (sentMessage ?? "").trim() && conversationId) {
    try {
      const sinceIso = new Date(Date.now() - 2 * 3600_000).toISOString();
      const { data } = await supabase.from("property_pickups")
        .select("id, rank, recommended, score, verdict, reason_codes, created_at, image_analysis, property_name, room_no, terms, location, equipment, sent_at")
        .eq("conversation_id", conversationId).gte("sent_at", sinceIso).order("sent_at", { ascending: false }).limit(20);
      // 2026-10-01 竹内「送った資料の1枚目が一番オススメの物件にする形 1枚目の👑」: 送った画像の1枚目＝AIX【物件ピックアップした】の記録（picker_choices.first_pickup_id）
      let firstSentId: number | null = null;
      let sentImageCount: number | null = null;
      try {
        const { data: lg } = await supabase.from("aix_usage_logs").select("picker_choices, created_at")
          .eq("conversation_id", conversationId).eq("aix_type", "property_send").gte("created_at", sinceIso).order("created_at", { ascending: false }).limit(1);
        const v = (lg?.[0]?.picker_choices as { first_pickup_id?: unknown } | null | undefined)?.first_pickup_id;
        if (typeof v === "number" && Number.isInteger(v)) firstSentId = v;
        const ic = (lg?.[0]?.picker_choices as { image_count?: unknown } | null | undefined)?.image_count;
        if (typeof ic === "number" && Number.isInteger(ic) && ic > 0) sentImageCount = ic;
      } catch { /* 記録が読めなければ画面の並びの先頭 */ }
      // 2026-10-15 竹内さん「入れれるようにする」: 送った束の全部屋に共通の事実（送った印の行＝最後の送付の回の行が、送った画像の枚数とそろう時だけ）
      if (pickupCommonFactsEnabled() && sentImageCount && sentImageCount >= 2) {
        const sentRows = (data ?? []) as Array<{ sent_at: string | null; terms: unknown; equipment: unknown }>;
        const last = Math.max(...sentRows.map((r) => Date.parse(r.sent_at ?? "") || 0));
        // 2026-10-15 確かめる人: 送った印は1回の送付で同じ時刻（property-pickups/send の now）で付く。±10分の窓は前の送付の行を混ぜうる
        //   （前に1部屋・今回は1部屋＋足した画像1枚＝枚数2・行2 で別の束を数える）ので、同じ時刻の行だけを今回の束とみる
        const sameSend = last > 0 ? sentRows.filter((r) => (Date.parse(r.sent_at ?? "") || 0) === last) : [];
        if (sameSend.length === sentImageCount) {
          const facts = bundleCommonFacts(sameSend);
          bundleCommonNote2 = buildBundleCommonFactsNote(facts, sentImageCount);
          console.log(JSON.stringify({ tag: "aix-template-generate:pickup-common-facts", total: sentImageCount, facts }));
        }
      }
      pickupPush = pickPickupSecondTarget((data ?? []) as PickupPushRow[], { firstSentId });
      console.log(JSON.stringify({ tag: "aix-template-generate:pickup-push", rows: (data ?? []).length, firstSentId, target: pickupPush ? `${pickupPush.property_name} ${pickupPush.room_no}` : null, byFirstSent: !!pickupPush && pickupPush.id === firstSentId }));
    } catch (e) {
      console.warn("[aix-template-generate] pickup-push failed:", e instanceof Error ? e.message : e);
    }
  }
  const pickupPushLabel = pickupPush?.property_name && pickupPush.room_no ? `${pickupPush.property_name} ${String(pickupPush.room_no).replace(/号室$/, "")}号室` : null;
  // 物件オススメ（またはピックアップで推す物件が決まった）の直後の2通目か（形は second-message-scene が決める）
  const isRecSecond = !!(sentMessage ?? "").trim() && (actionType === "property_recommendation" || !!pickupPushLabel);
  if (pickupPushLabel) aixChainNote = buildAixChainNote(sentMessage, { recommendScene: true });
  // 2026-11-21 作業員K2（SECOND_BLOCK_RECEIPT_SEEN・既定 off・second-block-receipt.ts）: 同じ送付の塊の前の AIX の通（ピックアップのお知らせ）で（11/21: ピックアップで推す物件が決まった時の作り直しの後に置く＝前に置くと作り直しで消えていた）
  //   もうご査収を言った事を書き手に渡す（2通目のご査収の重ね スタッフ 90%・竹内さん 53%・1通目＝🌟の通しか渡していなかった）
  if (secondBlockReceiptSeenOn()) {
    const brn = secondBlockReceiptNote((recentMessages ?? []) as Array<{ sender?: string; text?: string; isAix?: boolean; rawCreatedAt?: string }>, sentMessage);
    if (brn) { aixChainNote = `${aixChainNote ?? ""}${brn}`; console.log(JSON.stringify({ tag: "aix-template-generate:block-receipt-seen", actionType })); }
  }
  // 2026-11-21 作業員K2（SITUATION_WRITER_NOTE_AIX・既定 off・situation-writer-aix.ts）: 今の状況の記録（L の situation_now）と「こちらが前に伝えた事」（our_items）を
  //   AIX の2通目の書き手にも渡す（今までは generate-reply だけ＝2通目は前に言った事を項目で持たず、同じ約束・同じ締めを言い直していた）
  // 2026-11-21 作業員L（台帳 #466・AIX_SECOND_FOCUS・既定 off・aix-second-focus.ts）: 統括の重点（返信の書き手には届いていた・2通目は配線なし）を2通目の書き手に1行
  if (aixSecondFocusOn()) {
    const fl = aixSecondFocusLine((brainMeta as Record<string, unknown> | null) ?? null);
    if (fl) { noteWriterMark("aix_text_got_focus"); aixChainNote = `${aixChainNote ?? ""}${fl}`; console.log(JSON.stringify({ tag: "aix-template-generate:second-focus", actionType })); } // 2026-12-01 作業員A（AIX の連携の地図の土台②・受け取りの印・記録だけ・中身は変えない）（統括の重点）
  }
  // 2026-11-21 作業員L（台帳 #466・AIX_SECOND_DECIDED・既定 off・writer-decided-lines.ts）: 2通目に届いていなかった欄（事実の出所・こちら側・刺さった所）を1塊で。
  //   K2 と決めた: 置く順は L の塊が先・K2 の situation が後。SITUATION_WRITER_NOTE_AIX が on の時は「こちら側」を外す（中身が重なる）
  if (aixSecondDecidedOn()) {
    // 2026-11-21 作業員M の地図の今の状態（ROUTE_TO_BRIEF・指示書の route の欄）も同じ塊の後ろに（M と決めた置き場・状態が使える番だけ文字が入る）
    const dn = aixSecondDecidedNote((brainMeta as Record<string, unknown> | null) ?? null, { situationNoteOn: situationWriterNoteAixOn() })
      + (() => { const ra = routeAimNoteForWriter((brainMeta as Record<string, unknown> | null)?.conductor_brief ?? null); if (ra) noteWriterMark("aix_text_got_brief"); return ra; })(); // 2026-12-01 作業員A（AIX の連携の地図の土台②・受け取りの印・記録だけ・中身は変えない）（統括の指示書の地図の欄）
    if (dn) { aixChainNote = `${aixChainNote ?? ""}${dn}`; console.log(JSON.stringify({ tag: "aix-template-generate:second-decided", actionType, len: dn.length })); }
  }
  if (situationWriterNoteAixOn()) {
    const swn = situationWriterNoteAix((brainMeta as Record<string, unknown> | null)?.situation_now, Date.now());
    if (swn) { aixChainNote = `${aixChainNote ?? ""}${swn}`; console.log(JSON.stringify({ tag: "aix-template-generate:situation-note", actionType, len: swn.length })); }
  }
  // 2026-11-27 作業員A（台帳 #827・AIX_BRAIN_READ_CARD・既定 off・段階で読む）: その会話の最新のブレインの読み（番の目的・狙い・仕込み・要点・地図の駅・逆算・答え漏れ・誘い）を札1枚で。
  //   事実と向きだけ・言い回しは手本のまま・AIX の種類とピッカーは変えない。古い判断（isStaleMeta）では渡さない。印＝下のログ（aix_brain_link）
  try {
    const arc = await import("@/app/lib/aix-brain-read-card");
    if (!isStaleMeta && arc.aixBrainReadCardOn()) {
      // 2026-12-06 作業員A（#796 案A・既定 off）: AIMS_LIVE＝記録に目的・中期が無い時に最後のお客様の連投から作る／NARROW＝目的・中期・こちら側だけ（AIX_SECOND_DECIDED がこちら側を渡す時は重ねない）
      const cardMeta = (brainMeta as Parameters<typeof arc.aixBrainReadCard>[0]) ?? null;
      const cardOpts = {
        liveCustomerText: arc.aixReadCardAimsLiveOn() ? arc.trailingCustomerText((recentMessages ?? []) as Array<{ sender?: string; text?: string }>) : null,
        narrow: arc.aixReadCardNarrowOn(), ourSideElsewhere: aixSecondDecidedOn() && !situationWriterNoteAixOn() };
      const card = arc.aixBrainReadCard(cardMeta, cardOpts);
      if (card && arc.cardLiveAimsUsed(cardMeta, cardOpts, card)) noteWriterMark("aix_card_aims_live");
      if (card && cardOpts.narrow) noteWriterMark("aix_card_narrow");
      if (card) { noteWriterMark("aix_read_card"); aixChainNote = `${aixChainNote ?? ""}${card}`; console.log(JSON.stringify({ tag: "aix-template-generate:brain-read-card", conversationId, actionType, len: card.length })); }
    }
  } catch (e) { console.warn("[aix-template-generate] brain-read-card skipped:", e instanceof Error ? e.message : String(e)); }
  // 退去予定（まだご内覧頂けない）: 1通目の本文の退去予定日 → 資料の現況 → ブレインの判断 の順（ブレインの判断は会話全体の物で、別の物件の事がある）
  //   2026-10-01: 1通目（aix/action）と同じ関数 resolveRecommendViewable で決める（判定を2か所に持たない）
  let secondViewable: RecommendViewable = { notViewable: recommendState.notViewable, viewableFrom: recommendState.viewableFrom, line: null, source: "brain" };
  let secondNotViewable = recommendState.notViewable;
  let secondViewableFrom: string | null = recommendState.viewableFrom;
  // 2026-11-18 作業員L（作業員K の試験 e30d8453: AI は26回中1回も退去予定を書かず vacating=false・竹内さんは2通目で退去予定を書いた18通すべてで頭の3行以内）:
  //   退去予定の読み（1通目の本文・送った資料の画像の読み）は物件オススメ／ピックアップの2通目だけで、物件確認した 等の2通目はブレインの property_state（無ければ
  //   こちらの最近の通）しか見ていなかった＝1通目の AIX の本文に書いた「〇月〇日退去予定」「退去予定のお部屋」が2通目に届かない。
  //   SECOND_VACATING_ALL_AIX=on（既定 off）: どの AIX の2通目でも、1通目の本文→送った資料の画像の読み の順で退去予定を読み、日付の無い「退去予定」も退去予定として渡す
  if (!(actionType === "property_recommendation" || pickupPushLabel) && secondVacatingAllOn() && (sentMessage ?? "").trim()) {
    try {
      secondViewable = resolveRecommendViewable({ text: sentMessage, material: null, brain: { notViewable: recommendState.notViewable, viewableFrom: recommendState.viewableFrom } });
      if (secondViewable.source === "brain" && conversationId) {
        const sipHead = headOfFirstMessage(sentMessage);
        if (sipHead) {
          const { data } = examSnap?.sentImages
            ? { data: snapshotRows(examSnap.sentImages, { limit: 60 }) }
            : await supabase.from("sent_image_properties").select("property_name, room_no, created_at, facts").eq("conversation_id", conversationId).gte("created_at", new Date(Date.now() - 14 * 86400_000).toISOString()).order("created_at", { ascending: false }).limit(60);
          const sv = sentImageViewable(sipVacating((data ?? []) as SipRow[], sipHead));
          if (sv) secondViewable = sv;
        }
      }
      if (!secondViewable.notViewable && mentionsVacating(sentMessage)) secondViewable = { ...secondViewable, notViewable: true };
      secondNotViewable = secondViewable.notViewable;
      secondViewableFrom = secondViewable.viewableFrom;
      console.log(JSON.stringify({ tag: "aix-template-generate:second-vacating-all", action: actionType, vacating: secondNotViewable, from: secondViewable.source, viewableFrom: secondViewableFrom }));
    } catch (e) { console.warn("[aix-template-generate] second-vacating-all failed:", e instanceof Error ? e.message : e); }
  }
  if (actionType === "property_recommendation" || pickupPushLabel) {
    try {
      let pickup: PickupLookupRow | null = pickupPush as PickupLookupRow | null;
      if (pickupPush) materialRow = pickupPush;
      const head = pickupPush ? null : headOfFirstMessage(sentMessage);
      if (conversationId && head) {
        const { data } = examSnap?.pickups
          ? { data: snapshotRows(examSnap.pickups, { where: (r) => String(r.room_no ?? "") === head.room, limit: 20 }) }
          : await supabase.from("property_pickups").select("property_name, room_no, verdict, reason_codes, recommended, created_at, terms, location, equipment, image_lines, image_facts") // 2026-12-16 W4: 画像の読み（AIX_TOOL_FACTS_TO_REC の時だけ使う）
            .eq("conversation_id", conversationId).eq("room_no", head.room).order("created_at", { ascending: false }).limit(20);
        pickup = pickupForFirstMessage((data ?? []) as PickupLookupRow[], head);
        materialRow = (pickup as SecondMaterialRow | null) ?? null;
      }
      if (isRecSecond) {
        // ピックアップの1通目は複数の物件の宣言なので、退去予定日は推す物件の資料だけから読む
        secondViewable = resolveRecommendViewable({ text: pickupPush ? null : sentMessage, material: materialRow, brain: { notViewable: recommendState.notViewable, viewableFrom: recommendState.viewableFrom } });
        // 2026-10-15: 本文・売上サポの行で決まらない時は、送った資料の画像の読み（sent_image_properties の現況・退去予定日）を見る。
        //   竹内さんが2通目に退去予定を書いた番（60日 66番）で売上サポの行があるのは 4番だけ・送った資料の読みに退去予定は 24番
        //   （scripts/audit-recommend-vacating-source.ts）。退去予定と読めた時だけ材料に渡す（出口で一文は足さない）。戻す RECOMMEND_VACATING_SENT_IMAGE=off
        if (secondViewable.source === "brain" && conversationId && recommendVacatingSentImageOn()) {
          try {
            const sipHead = pickupPush?.property_name && pickupPush.room_no ? { name: String(pickupPush.property_name), room: String(pickupPush.room_no) } : headOfFirstMessage(sentMessage);
            if (sipHead) {
              const { data } = examSnap?.sentImages
                ? { data: snapshotRows(examSnap.sentImages, { limit: 60 }) }
                : await supabase.from("sent_image_properties").select("property_name, room_no, created_at, facts")
                  .eq("conversation_id", conversationId).gte("created_at", new Date(Date.now() - 14 * 86400_000).toISOString())
                  .order("created_at", { ascending: false }).limit(60);
              const sv = sentImageViewable(sipVacating((data ?? []) as SipRow[], sipHead));
              if (sv) secondViewable = sv;
              console.log(JSON.stringify({ tag: "aix-template-generate:vacating-sent-image", rows: (data ?? []).length, notViewable: sv?.notViewable ?? null, line: sv?.line ?? null }));
            }
          } catch (e) {
            console.warn("[aix-template-generate] vacating-sent-image failed:", e instanceof Error ? e.message : e);
          }
        }
        secondNotViewable = secondViewable.notViewable;
        secondViewableFrom = secondViewable.viewableFrom;
      }
      recCta = resolveRecommendCta({
        pickup,
        reaction: readCustomerReaction(Array.isArray(recentMessages) ? recentMessages : []),
        notViewable: secondNotViewable,
        // 2026-10-18 竹内さん 10/16: 空室でも遠方・内覧まで期間がある時は申込で抑える（VACANT_HOLD_APPLY=off で旧）
        holdReason: holdReasonFromRecent(Array.isArray(recentMessages) ? recentMessages : [], Date.now()),
        // 2026-10-14 竹内さん「AIX の後の返信を竹内さんの基準に」: AIX の後の2通目で決められない時は竹内さんの形（誘導 59%）。
        //   ブレインが押さない（engagement_stance=wait）時はご査収のまま。既定 off（入れる RECOMMEND_CTA_TAKEUCHI=on・一致が上がらないため・recommend-cta.ts）
        // 2026-10-23 竹内さんの決定 b5043827（2通目は内覧か申込の訴求を入れて動かす）: RECOMMEND_SECOND_APPEAL（既定 on・recommend-second-appeal.ts）でも決められない時は誘導
        undecided: isRecSecond && (recommendCtaTakeuchiOn() || recommendSecondAppealOn()) && brainMeta?.engagement_stance !== "wait" ? "cta" : "receipt",
      });
      console.log(JSON.stringify({ tag: "aix-template-generate:recommend-cta", kind: recCta.kind, appeal: recCta.appeal, notViewable: recCta.notViewable, reason: recCta.reason, pickupFound: !!pickup, firstHasSame: hasClosingKind(sentMessage, recCta.kind) }));
    } catch (e) {
      console.warn("[aix-template-generate] recommend-cta failed:", e instanceof Error ? e.message : e);
    }
  }
  // 2026-10-01: テンプレート一覧の「訴求方法を選択する！！」を押している時は、その締め（内覧に誘う／申込へ押し込む）にする。
  //   刺さり具合の判定（resolveRecommendCta）はスタッフが選んでいない時の決め方＝スタッフの選択が先
  if (recCta && (ctaPreference === "viewing" || ctaPreference === "apply") && recCta.kind !== ctaPreference) {
    console.log(JSON.stringify({ tag: "aix-template-generate:recommend-cta-staff", from: recCta.kind, to: ctaPreference }));
    recCta = { ...recCta, kind: ctaPreference, appeal: "strong", reason: `スタッフが画面で「${ctaPreference === "viewing" ? "内覧に誘う" : "申込へ押し込む"}」を選んだ` };
  }

  // ── 2026-09-30 竹内「2通目の言い回しが AI くさい」: 物件オススメの直後の2通目の形（場面ごとの実送信の実物）と資料の事実 ──
  //   出所は「手本が届いていない」ではなく「最後に置いた指示が実送信の形と逆」だった（見立て・要点を1つ・続きの一言・呼びかけ35%）。
  //   この場面では、1通目用・AIX 全種類の平均から作った指示（buildLengthNote・この種別の書き方・シナリオの演出の指示・段落構成・フレーズ集）を渡さず、
  //   場面の形を1か所（second-message-scene）から渡す（設計知見「同じ事実について書くなと書けを別の場所から渡さない」）
  const secondPropertyLabel = pickupPushLabel ?? (() => { const h = headOfFirstMessage(sentMessage); return h ? `${h.name} ${h.room}号室` : null; })();
  // ピックアップの後は「複数の中で1件」の場面（送ったばかりの複数の資料から推す）
  // 2026-10-01: 1通目が既に「1件新着で…募集に出ました」と新着を伝えている時は、2通目は新着の宣言も「お送りさせて頂きましたお部屋の中でも」も重ねず、
  //   1件だけの形（「◯◯ 号室が〜、◯◯さんにかなりオススメ出来るお部屋となります！！」）にする（ローカル生成で新着の1通目の後に比較の書き出しが付いた）
  const firstDeclaresNew = !pickupPushLabel && /新着/.test(sentMessage ?? "") && /募集に(?:出|で)ました/.test(sentMessage ?? "");
  // 2026-10-08 竹内「AIX テンプレート竹内の方に寄せる」: 竹内さんは1通目の🌟カードが「1件新着で…募集に出ました」でも、2通目で新着の一文をもう一度書く
  //   （10/04〜10/06 の2通目 10通中 7通・「こちらのお部屋如何でしょうか」3通）→ 新着の形（new_listing・竹内さんの手本）。戻すのは AIX_TAKEUCHI_FORM=off
  const secondScene = pickupPushLabel ? "compare" as const : firstDeclaresNew ? (aixTakeuchiFormOn() ? "new_listing" as const : "single" as const) : secondSceneOf(recommendationScenario);
  // 2026-10-23 竹内さんの決定 6bdfb441: 本当に新着（1通目が「新着で…募集に出ました」）の2通目は「お気に召されましたらお申込しお部屋抑えさせて頂きます！！」を添える
  //   （スタッフが画面で締めを選んだ時はそちらが先・押さない判定＝ご査収のままは変えない）。戻す RECOMMEND_SECOND_APPEAL=off
  const secondAppeal = isRecSecond && recommendSecondAppealOn();
  if (secondAppeal && recCta && recCta.kind === "viewing" && secondScene === "new_listing" && ctaPreference !== "viewing") {
    recCta = { ...recCta, kind: "apply", newListing: true, reason: `${recCta.reason}・新着の1件（申込で抑える＝竹内さんの形）` };
  }
  // 2通目の出口（別の物件の号室が出ていないか）で「1通目の物件」として見る文。ピックアップの後は推す物件だけ
  const secondFirstForCheck = pickupPushLabel ? `🌟${pickupPushLabel}` : sentMessage;
  // 2026-10-15 竹内さん「物件検索ブレインを有効に活用できる部分あれば使う」: 物件オススメの2通目で売上サポの行が無い時（30日 226件中 191件）は、
  //   送った資料を送った時に読んで保存してある読み（sent_image_properties.facts）から材料を作る（その場で読み直さない）＋お客様の希望との合う・満たさない。
  //   現況（退去予定・内覧できるか）は今まで通り（上の secondViewable は変えない）。app/lib/second-material-saved-read.ts・戻すのは SECOND_MATERIAL_SAVED_READ=off
  let savedReadExtra: string[] = [];
  /** 2通目の型（希望とのずれ）: 売上サポの行は資料の交通（確かめた駅）・保存した読みの駅は名前を書かない出どころ（recommend-second-wish-gap.ts） */
  const materialIsPickupRow = !!materialRow;
  let savedReadStations: Array<{ station: string; walk: number | null }> = [];
  if (isRecSecond && !materialRow && !pickupPushLabel && conversationId && secondMaterialSavedReadEnabled()) {
    try {
      const head = headOfFirstMessage(sentMessage);
      if (head) {
        const { data: sip } = examSnap?.sentImages
          ? { data: snapshotRows(examSnap.sentImages, { where: (r) => r.facts != null, limit: 60 }) }
          : await supabase.from("sent_image_properties").select("property_name, room_no, facts, created_at")
            .eq("conversation_id", conversationId).not("facts", "is", null).order("created_at", { ascending: false }).limit(60);
        const hit = pickSavedReadForHead((sip ?? []) as SavedReadRow[], head);
        const conv = hit ? secondRowFromSavedRead(hit.facts) : null;
        if (hit && conv) {
          materialRow = conv.row;
          savedReadStations = (conv.row.location?.stations ?? []).filter((x) => x?.station).map((x) => ({ station: String(x.station), walk: typeof x.walk === "number" ? x.walk : null }));
          let fit: string[] = [];
          try {
            // 試験の写し: その番の登録の条件（testPropertyCustomer）があれば DB の代わりに
            const testPcSr = examSnap ? (body as { testPropertyCustomer?: unknown }).testPropertyCustomer : null;
            const { data: cl } = testPcSr && typeof testPcSr === "object" ? { data: null } : await supabase.from("conversations").select("property_customer_id").eq("id", conversationId).maybeSingle();
            const pcId = (cl as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
            const { data: pc } = testPcSr && typeof testPcSr === "object" ? { data: testPcSr } : pcId
              ? await supabase.from("property_customers").select("rent_max, floor_plan, walk_minutes, building_age, initial_cost_limit, pet, move_in_time, floor_area_min, preferences, ng_points, other_requests, additional_conditions").eq("id", pcId).maybeSingle()
              : { data: null };
            const p = (pc ?? null) as Record<string, any> | null;
            const msgs = (Array.isArray(recentMessages) ? recentMessages : []).filter((m) => m?.sender === "customer").map((m) => String(m.text ?? ""));
            const { customerWants } = await import("@/app/lib/recommendation-gaps");
            const { buildAppealPoints } = await import("@/app/lib/recommend-appeal-points");
            const wants = customerWants({ conditions: p as never, messages: msgs });
            const ap = buildAppealPoints(hit.facts as CandidateFacts, wants, { rentMax: p?.rent_max ?? null, walkMax: p?.walk_minutes ?? null, ageMax: p?.building_age ?? null, sqmMin: p?.floor_area_min ?? null });
            fit = savedReadFitLines(ap);
            // 2026-11-21 作業員K2（台帳 #511・SIP_JUDGE=on の時だけ・既定 off）: 売上サポの行が無い物件も、読みを判定に通した札（合う点・合わない点）を
            //   2通目の行に持たせる（締めの刺さり具合 appealFromPickup が読む・見積書の ESTIMATE_SIP_APPEAL と同じ道）
            const sj = await import("@/app/lib/sip-judge");
            if (sj.sipJudgeOn() && p && materialRow) {
              const j = sj.judgeSip({ property_name: hit.property_name, room_no: hit.room_no, facts: hit.facts as unknown as Record<string, unknown> }, p as never);
              if (j) Object.assign(materialRow as unknown as Record<string, unknown>, { reason_codes: j.reason_codes, verdict: j.verdict, score: j.score });
              console.log(JSON.stringify({ tag: "aix-template-generate:sip-judge", judged: !!j, codes: j?.reason_codes.length ?? 0 }));
            }
            if (appealPlanReadOn()) { appealPlanFactCands = ap.points.map((x) => ({ topic: x.key, from: "facts" as const })); appealPlanWants = wants; }
          } catch { /* 希望が読めない時は事実だけ */ }
          savedReadExtra = [...conv.extraLines, ...fit];
          console.log(JSON.stringify({ tag: "aix-template-generate:second-saved-read", head: `${head.name} ${head.room}`, extra: savedReadExtra.length, fit: fit.length }));
        }
      }
    } catch (e) {
      console.warn("[aix-template-generate] second saved-read failed:", e instanceof Error ? e.message : e);
    }
  }
  const secondMaterialNoteBase = isRecSecond ? [appendSavedReadLines(buildSecondMaterialNote(materialRow), savedReadExtra), pickupPushLabel ? bundleCommonNote2 : ""].filter(Boolean).join("\n") : "";
  // 2026-12-16 W4（竹内さん「ちゃんとAIXツールとも連携させて質あげるように」・KB 1a4792c2・AIX_TOOL_FACTS_TO_REC・既定 off）:
  //   AIX ツールが物件ごとに持つ事実（画像の読みの広さ・設備・条件との合い外れ・唯一の事実）を2通目の材料に（事実だけ・aix-tool-facts.ts）
  let aixToolFacts: AixToolFacts | null = null;
  if (isRecSecond && !pickupPushLabel && aixToolFactsOn() && materialRow) {
    aixToolFacts = { property: factsFromPickupRow(materialRow as unknown as PickupFactsRow, { firstMessage: sentMessage }), aiSummary: customerSummary ?? null, nextTodo: null };
    if (aixToolFacts.property) noteWriterMark("aix_tool_facts");
    console.log(JSON.stringify({ tag: "aix-template-generate:aix-tool-facts", size: aixToolFacts.property?.sizeWords.length ?? 0, eq: aixToolFacts.property?.equipment.length ?? 0, matched: aixToolFacts.property?.matched.length ?? 0, gaps: aixToolFacts.property?.gaps.length ?? 0, tier: aixToolFacts.property?.tier ?? null }));
  }
  // 合う点・合わない点・資料の設備は buildSecondMaterialNote が既に書く（重ねない）＝ここで足すのは画像の読みの広さ・設備の行・唯一の事実だけ
  const aixToolNote = aixToolFactsNote(aixToolFacts && { ...aixToolFacts, nextTodo: null, property: aixToolFacts.property && { ...aixToolFacts.property, matched: [], gaps: [] } });
  const secondMaterialNote = [secondMaterialNoteBase, aixToolNote].filter(Boolean).join("\n");
  // 2026-12-16 W4（竹内さん 12/16「２はぞれで 実際竹内おくっているように」・AIX_SECOND_WISH_GAP_FIRST・既定 off）: 推す物件の家賃が希望の上限を超える時は、事実の1行で1文目に先に書く
  let secondRentGapNote = "";
  if (isRecSecond && !pickupPushLabel && wishGapFirstOn()) {
    const rt = rentTotalOfFirst(sentMessage);
    const rm = Number(brainMeta?.property_search_params?.rent_max ?? 0);
    if (rt && rm > 0 && rt > rm) {
      secondRentGapNote = `【希望とのずれ（事実・1文目で先に一言）】推す物件の家賃管理費込${rt.toLocaleString("ja-JP")}円は、ご希望の家賃の上限${manYen(rm)}万円を超える。1文目でこのずれを先に一言書いてから、ずれ以外の良い所で勧める（ずれは1つだけ）`;
      noteWriterMark("second_rent_gap_first");
    }
  }
  // 2026-10-15 竹内悠馬（KAORI さんの実送信 10/12 21:01）: 物件オススメの2通目の型＝①希望と違う条件を正直に先に ②良い条件を具体的に（家賃管理費込）
  //   ③なぜ良いか（相場は根拠がある時だけ）。ずれはお客様の希望のエリアと物件の駅の比べ・相場は希望のエリアの同じ間取りの材料（10件以上・下25%）だけで決める。
  //   駅の名前はスタッフが送った1通目か売上サポの行にある時だけ（保存した読みだけの駅は名前を書かない）。app/lib/recommend-second-wish-gap.ts・戻す RECOMMEND_SECOND_WISH_GAP=off
  let secondWishGapNote = "";
  let secondWishGapKind: "station" | "area" | null = null;
  let secondWishGap: WishGap | null = null;
  if (isRecSecond && !pickupPushLabel && conversationId && secondWishGapEnabled()) {
    try {
      const testPc = (body as { testPropertyCustomer?: unknown }).testPropertyCustomer;
      const testSr = (body as { testSavedReadStations?: unknown }).testSavedReadStations;
      const testOk = isTestModeAllowed(process.env) && isTestOnlyConversation(conversationId);
      let pc: Record<string, any> | null = testOk && testPc && typeof testPc === "object" ? testPc as Record<string, any> : null;
      if (!pc) {
        const { data: cl } = await supabase.from("conversations").select("property_customer_id").eq("id", conversationId).maybeSingle();
        const pcId = (cl as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
        if (pcId) {
          const { data } = await supabase.from("property_customers").select("desired_area, preferences, other_requests, floor_plan, rent_max, pet, building_age").eq("id", pcId).maybeSingle();
          pc = (data ?? null) as Record<string, any> | null;
        }
      }
      if (testOk && Array.isArray(testSr)) savedReadStations = testSr as typeof savedReadStations;
      if (pc) {
        const gapRes = resolveWishAreaGap({
          desiredArea: pc.desired_area ?? null,
          freeText: [pc.preferences, pc.other_requests].filter(Boolean).join("\n"),
          firstMessage: sentMessage,
          materialStations: materialIsPickupRow ? (materialRow?.location?.stations ?? []).filter((x) => x?.station).map((x) => ({ station: String(x.station), walk: typeof x.walk === "number" ? x.walk : null })) : null,
          materialAreaCode: materialIsPickupRow ? (materialRow?.location?.area?.code ?? null) : null,
          savedReadStations,
        });
        // 2026-10-23（recommend-second-appeal）: お客様の欄の希望が古く、直近の会話（お客様の言葉・スタッフのピックアップの宣言）が物件の場所を求めている時はずれと言わない
        if (gapRes.gap && secondAppeal) {
          const cov = recentRequestCoversProperty({
            recentText: recentAreaText(Array.isArray(recentMessages) ? recentMessages : []),
            firstMessage: sentMessage,
            materialStations: materialIsPickupRow ? (materialRow?.location?.stations ?? []).filter((x) => x?.station).map((x) => ({ station: String(x.station), walk: typeof x.walk === "number" ? x.walk : null })) : null,
          });
          if (cov.covered) { gapRes.gap = null; gapRes.reason = `covered_by_recent(${cov.why})`; }
        }
        const rentTotal = rentTotalOfFirst(sentMessage);
        const planGroup = planGroupOf(planOfFirst(sentMessage));
        let cheap = false, marketBasis: string | null = null;
        if (rentTotal && planGroup) {
          const { customerWards, loadRentObservations } = await import("@/app/lib/area-rent-server");
          const { customerAreaPlan } = await import("@/app/lib/area-want");
          const { rentBand } = await import("@/app/lib/area-rent-explain");
          const wards = customerWards(pc as never, customerAreaPlan(pc.desired_area ?? null, [pc.preferences, pc.other_requests].filter(Boolean).join("\n")));
          const band = wards.length ? rentBand(await loadRentObservations(wards), wards, planGroup) : null;
          cheap = cheapVsMarket(rentTotal, band);
          if (band) marketBasis = `${wards.slice(0, 3).map((w) => w.replace(/^大阪市/, "")).join("・")}の${planGroup} ${band.n}件・下から25%が${band.p25.toLocaleString("ja-JP")}円・中央値${band.p50.toLocaleString("ja-JP")}円`;
        }
        secondWishGapNote = buildSecondWishGapNote({ gap: gapRes.gap, rentTotal, cheap, marketBasis, name: resolvedCustomerName, rentTotalAsFact: secondAppeal });
        secondWishGapKind = gapRes.gap?.kind ?? null;
        secondWishGap = gapRes.gap;
        console.log(JSON.stringify({ tag: "aix-template-generate:second-wish-gap", gap: gapRes.gap?.kind ?? null, reason: gapRes.reason, rentTotal, planGroup, cheap, marketBasis }));
      }
    } catch (e) {
      console.warn("[aix-template-generate] second wish-gap failed:", e instanceof Error ? e.message : e);
    }
  }
  // 2026-10-08 竹内さんの実送信: 2通目の挨拶は「今日の会話文」で決まる（今送った🌟カード・【】見積の本体・画像は数えない）。
  //   前の会話文なし → 挨拶から 物件オススメ 73%（95/131）・見積書 82%（31/38）。旧は🌟カード自体を「今日送った」と数え、挨拶を一律に消していた（staffSentTodayFromDb）
  //   数え方 scripts/audit-r11-second-greeting.ts。戻すのは AIX_TAKEUCHI_FORM=off
  let secondTalkedToday: boolean | null = null;
  if ((isRecSecond || (actionType === "estimate_sheet" && isEstimateCard(sentMessage))) && aixTakeuchiFormOn()) {
    const recentTalk = staffTalkedToday(((recentMessages ?? []) as Array<{ sender?: string; text?: string | null; createdAt?: string; rawCreatedAt?: string }>)
      .map((m) => ({ sender: m.sender === "customer" ? "customer" : "staff", text: m.text ?? "", createdAt: m.createdAt, rawCreatedAt: m.rawCreatedAt })));
    // 呼び出し側が「今日の会話文」を知っている時（画面・再生の道具）はそれを使う（body.staffTalkedToday）
    const given = (body as { staffTalkedToday?: unknown }).staffTalkedToday;
    secondTalkedToday = typeof given === "boolean" ? given : (recentTalk || await staffTalkedTodayFromDb(conversationId as string | undefined));
  }
  /** 挨拶を決める「今日送った」: 2通目は会話文だけで数える（上）・それ以外は今まで通り */
  const greetSentToday = secondTalkedToday ?? staffSentToday;
  const secondSceneNote = isRecSecond
    ? buildSecondSceneNote({
        // 希望とのずれを先に書く時は、新着の宣言の形（1行目「1件新着で…」）ではなく1件の形（「こちらのお部屋如何でしょうか」）＝竹内さんの実送信（recommend-second-wish-gap.ts）
        scene: secondWishGapKind && secondScene === "new_listing" ? "single" as const : secondScene,
        ...(secondAppeal ? { appeal: { rentTotal: rentTotalOfFirst(pickupPushLabel ? null : sentMessage) } } : {}),
        vacating: secondNotViewable,
        name: resolvedCustomerName,
        propertyLabel: secondPropertyLabel,
        sentCount: recommendState.sentSource === "brain" ? recommendState.sentPropertyCount : null,
        vacatingLine: secondViewable.line,
        firstMentionsVacating: pickupPushLabel ? false : mentionsVacating(sentMessage),
        pickupPush: !!pickupPushLabel,
        ...(secondTalkedToday !== null ? { greet: !secondTalkedToday } : {}),
      })
    : "";
  // 2026-12-16 W4（AIX_SECOND_THIRD_LINE・既定 off・aix-second-brain-plan.ts）: 理由の行の次に竹内さんが足す1文（広さ・ご希望の言葉・唯一の事実）を、1通目と資料の字から拾って渡す
  let secondThirdNote = "";
  if (isRecSecond && !pickupPushLabel && aixSecondThirdLineOn()) {
    const pick = pickThirdLine({ firstMessage: sentMessage, materialNote: secondMaterialNote, /* aixToolNote は secondMaterialNote に入っている（AIX_TOOL_FACTS_TO_REC の時） */ wishText: [resolvedCustomerConditions, ...prefList].filter(Boolean).join("\n") });
    secondThirdNote = thirdLineNote(pick, resolvedCustomerName ?? "");
    if (secondThirdNote) noteWriterMark("second_third_line");
    console.log(JSON.stringify({ tag: "aix-template-generate:second-third-line", size: pick.size.length, wish: pick.wishHits.length, only: !!pick.onlyOne }));
  }
  // 2026-10-29 AIX_SECOND_APPEAL_POINTS（既定 off・second-appeal-points.ts）: 統括・ブレインのお客様の要点と1通目のオススメポイントを突き合わせ、
  //   刺さる順の候補を2通目に渡す（竹内さん KB 9f4f0b48・R の2通目で天王寺・角部屋・ネット無料が落ちた）。場面の形の注記の後・締めの前
  // 2026-11-12 作業員25（AIX_SECOND_LINK=on・既定 off）: ブレインの決め手の残り（お客様の言葉・点）を2通目の材料に。1通目のお部屋にその言葉があれば推す軸の一番に（竹内さん #28）。
  //   古い判断（isStaleMeta）では渡さない・道は変えない（材料だけ）
  const secondGapLine = aixSecondLinkOn() && !isStaleMeta ? secondDecideGapLine(decideGapOfMeta(brainMeta), sentMessage) : null;
  if (secondGapLine) noteWriterMark("second_link"); // 2026-12-01 作業員A（書き手の印・記録だけ）
  let secondAppealNote = "";
  if (isRecSecond && !pickupPushLabel && secondAppealPointsOn()) {
    const bm = brainMeta as (SuggestedAixMeta & { customer_concern?: { topic?: string; object?: string } | null; turn_contract?: { situation?: string | null; background?: string | null } | null }) | null;
    const customerPoints = [
      bm?.latent_intent ?? "",
      bm?.customer_concern ? `${bm.customer_concern.topic ?? ""} ${bm.customer_concern.object ?? ""}` : "",
      bm?.customer_emotion ?? "",
      bm?.turn_contract?.situation ?? "",
      ...(bm?.key_topics ?? []),
      secondGapLine ?? "",
    ].filter(Boolean).join("\n");
    secondAppealNote = buildSecondAppealNote({ firstMessage: sentMessage, customerPoints, conditions: resolvedCustomerConditions, situation: bm?.turn_contract?.situation ?? bm?.latent_intent ?? null });
    console.log(JSON.stringify({ tag: "aix-template-generate:second-appeal-points", len: secondAppealNote.length, points: secondAppealNote ? secondAppealNote.split("\n").filter((l) => /^\d\)/.test(l)).length : 0 }));
  }
  if (isRecSecond) {
    console.log(JSON.stringify({ tag: "aix-template-generate:second-scene", scene: secondScene, pickupPush: pickupPushLabel, scenario: recommendationScenario, vacating: secondNotViewable, viewableSource: secondViewable.source, vacatingLine: secondViewable.line, material: !!secondMaterialNote }));
  }

  // ── 2026-10-01 竹内「物件オススメのところが改善されたように、見積書や他のよく使うAIXテンプレートの部分も改善する」──
  //   見積書の直後の2通目: スタッフが書いた2通目（132通）の形を最後に1か所（estimate-second-message）から渡す。
  //   直す前は YUMA の生成 6/6 が申込の誘い（この種別の書き方「CTAは申込」＋最後の CTA の注記「申込が中心」＋ブレインの「申込へ導く」）・
  //   「本当に良いお部屋ですよね」のような評する一文（長さの注記「スタッフが書いているのは自分の見立て」）だった。
  //   この場面では長さの注記・この種別の書き方・CTA 強度の上書き・段落構成・フレーズ集・⭐実例（AI の下書きのまま送った申込の締め）・一般の CTA 率を渡さない
  const isEstimateSecond = actionType === "estimate_sheet" && isEstimateCard(sentMessage);
  // 2026-10-20 2通目の材料（10/22 から既定 on・SECOND_MSG_MATERIALS=off＝読まない・プロンプトも出力も旧と同じ）。返信と同じ関数で、この番に送った物・まだ答えていない依頼・約束・確認の結果・
  //   お客様のメモ・NG 条件・会社の事実を読み、個人情報の線（申込以降・審査の事情・申込の線は Claude に固定・DeepSeek なら材料を伏せる）も決める
  let secondMaterials: SecondMaterials | null = null;
  if (secondMsgMaterialsOn() && (sentMessage ?? "").trim()) {
    try {
      const { loadSecondMaterials } = await import("@/app/lib/second-message-materials-server");
      // 読みが詰まっても生成は止めない（8秒で材料なし＝今までの形）
      secondMaterials = await Promise.race([loadSecondMaterials({
        conversationId: conversationId ?? null, actionType: actionType ?? null,
        recent: Array.isArray(recentMessages) ? recentMessages : [], sentMessage,
        brainRequestStatus: (brainMeta as { request_status?: unknown } | null)?.request_status ?? null,
        ngPointsFromBrain: brainMeta?.property_search_params?.ng_points ?? null,
        names: [resolvedCustomerName, customerName],
        // 2026-10-22 竹内さん「AIX は LINE のブレイン（統括）が管轄」: 統括の判断の束（ボタン・ピッカー・なぜ・この AIX で受ける依頼）。
        //   1通目を送ると画面が suggested_aix_meta を消すが、brainMeta は resolveBrainMetaForGeneration（afterStaffSend）が last_brain_meta から戻した物
        brainMeta: brainMeta as BrainBundleMeta,
        // 2026-11-12 作業員1: 試験の写しの AIX の履歴（テスト専用の会話の時だけ・本番は null）＝AIX_CHECK_VALUE_PREFILL の値をその番の時点で
        snapshotAixUsage: examSnap?.aixUsage ?? null,
        pickerValue: actionType === "property_check_result" ? (effectiveCheckPattern ?? null)
          : actionType === "property_send" ? (/新着/.test(pickupType ?? "") ? "new_arrival" : /広げ/.test(pickupType ?? "") ? "widen" : /代替/.test(pickupType ?? "") ? "alternative" : "normal")
          // 2026-10-23: 物件オススメのピッカー（継続ピックアップ・新着1件…）の意味（竹内基準）を渡す（無いと「初回・1件訴求」の意味が出ていた）
          : actionType === "property_recommendation" && recommendSecondAppealOn() && pickupType ? pickupType
          : null,
        // 2026-10-22（P1 696c96ba）2通目が推す物件の売上サポの判定（なぜ推すか・合う条件・決め手・反応）
        propertyRow: isRecSecond ? ((pickupPush ?? materialRow) as unknown as { property_name?: string | null; room_no?: string | null; recommended?: number | boolean | null; reason_codes?: string[] | null } | null) : null,
      }), new Promise<null>((r) => setTimeout(() => r(null), 8_000))]);
    } catch (e) { console.warn("[aix-template-generate] second-materials failed:", e instanceof Error ? e.message : e); }
  }
  // 2026-10-29 AIX_SECOND_APPEAL_JUDGE（既定 off・second-appeal-judge.ts）: ブレインの訴求の判断（一番・2番・数・型・締め）を先に1回決め、
  //   書き手はそれに従って竹内さんの型と近い手本で書く（竹内さん KB 585ec774）。網（second-appeal-points）は候補を拾うだけ。締めも判断に従う（スタッフが画面で選んだ時はそちら）
  let secondJudgeNote = "";
  let secondJudge: AppealJudge | null = null;
  if (isRecSecond && !pickupPushLabel && secondAppealJudgeOn()) {
    try {
      const bm = brainMeta as (SuggestedAixMeta & { customer_concern?: { topic?: string; object?: string } | null; turn_contract?: { situation?: string | null } | null }) | null;
      const customerPoints = [
        bm?.latent_intent ? `潜在動機: ${bm.latent_intent}` : "",
        bm?.customer_concern ? `不安・関心: ${bm.customer_concern.topic ?? ""} ${bm.customer_concern.object ?? ""}` : "",
        bm?.customer_emotion ? `気持ち: ${bm.customer_emotion}` : "",
        bm?.hesitancy_pattern ? `迷い: ${bm.hesitancy_pattern}` : "",
        ...(bm?.key_topics ?? []).map((k) => `要点: ${k}`),
        secondGapLine ?? "",
      ].filter(Boolean).join("\n");
      const scene = secondFormScene(pickupType);
      // 2026-11-18 竹内さんの決定（推す点の数は場面で変える）: 設備が揃ったお部屋は3〜5個（SECOND_APPEAL_COUNT_BY_SCENE・既定 off）
      const secondAppealRich = secondAppealCountBySceneOn() && equipmentRichOf(sentMessage);
      // 竹内さんの手本・型の要約（DB・サーバーの鍵で読む・無ければ手本なしで書く）
      const secondData = await (await import("@/app/lib/second-takeuchi-data-server")).loadSecondTakeuchiData();
      // 締めの候補になる状況（網）: 竹内さんが申込で締めた番の型（新着1件・見積書の後・入居が近い・急ぎ）。決めるのはブレイン
      const recentArr = (Array.isArray(recentMessages) ? recentMessages : []) as Array<{ sender?: string; text?: string | null }>;
      const custText = recentArr.filter((m) => m?.sender === "customer").slice(-6).map((m) => m?.text ?? "").join("\n");
      const ledgerFacts = (bm as { action_ledger?: { facts?: { estimateSent?: boolean } } } | null)?.action_ledger?.facts;
      const closingCandidates = closingCandidatesOf({
        newListing: secondScene === "new_listing" || /新着/.test(String(pickupType ?? "")),
        estimateSent: !!ledgerFacts?.estimateSent || recentArr.some((m) => m?.sender !== "customer" && /御見積書/.test(m?.text ?? "")),
        vacating: secondNotViewable,
        customerText: custText,
        nowMonth: Number(new Date(Date.now() + 9 * 3600_000).toISOString().slice(5, 7)),
      });
      // 2026-11-04 grp-aix の悪化（2a95c137）: 設計図（AIX_SECOND_BLUEPRINT=on）は判断の締めを「ここだけで決める」で強く守る。判断は刺さり具合の網（recommend-cta＝竹内さんの形の締め）を
      //   見ておらず、網の「内覧へ」と違う「ご査収だけ」を選んで外れた（材料が届いていない）→ 設計図の時だけ、網の締めと理由を判断の材料に渡す（決めるのは判断）
      const ctaHint = secondBlueprintOn() && recCta ? [`刺さり具合の網（竹内さんの形の締め）は「${({ viewing: "内覧へ", apply: "申込へ", receipt: "ご査収" } as Record<string, string>)[recCta.kind] ?? recCta.kind}」（理由: ${String(recCta.reason ?? "").slice(0, 80)}）。違う締めにする時は理由を closingWhy に書く`] : [];
      const { prompt } = appealJudgePrompt({ firstMessage: sentMessage, customerPoints, conditions: resolvedCustomerConditions, situation: bm?.turn_contract?.situation ?? null, scene, notViewable: secondNotViewable, materialFacts: secondMaterialNote, closingCandidates: ctaHint, data: secondData, rich: secondAppealRich }); // 10/29: 締めの候補の網は2回とも締めを崩した（内覧・ご査収が減る）＝今は渡さない（closingCandidates は数えるだけ）
      const key = (process.env.ANTHROPIC_API_KEY ?? "").replace(/\s/g, "");
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", signal: AbortSignal.timeout(25_000),
        headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", ...sumoraLlmMarks("aix_appeal_judge"), ...(secondMaterials?.headers ?? {}) },
        body: JSON.stringify({ model: "claude-sonnet-5", max_tokens: 500, thinking: { type: "disabled" }, system: appealJudgeSystem(secondAppealRich), messages: [{ role: "user", content: prompt }] }),
      });
      if (r.ok) {
        const d = await r.json() as { content?: Array<{ type: string; text?: string }> };
        secondJudge = parseAppealJudge(d.content?.find((b) => b.type === "text")?.text ?? "");
      }
      if (secondJudge) {
        // 10/29: 「前の決め打ちの申込を残す」形（v7）は ご査収 6→1/10・締め 21→14/30 と悪くなったので入れない（v4 の形＝締めはブレインの判断・スタッフが画面で選んだ時だけそちら）
        if (recCta && !(ctaPreference === "viewing" || ctaPreference === "apply") && recCta.kind !== secondJudge.closing) {
          recCta = { ...recCta, kind: secondJudge.closing, reason: `ブレインの訴求の判断: ${secondJudge.closingWhy}` };
        }
        // 2026-11-03 作業員6: 2通目を返信と同じ文の設計図の型に乗せる（AIX_SECOND_BLUEPRINT=on・既定 off＝今の注記のまま）
        secondJudgeNote = secondBlueprintOn() ? secondBlueprintNote(secondJudge, scene, secondData) : judgedAppealNote(secondJudge, scene, secondData);
        // 2026-11-03 竹内さんの決定 No.32（AIX_SECOND_KNOWLEDGE・既定 off）: 人気シリーズ＝人気マンション／暮らし方に合う間取り
        if (secondKnowledgeOn()) {
          const kl = secondKnowledgeLines({
            propertyName: String(sentMessage ?? "").split("\n").find((l) => /号室|[ァ-ヶー]{3,}/.test(l)) ?? null,
            lifestyle: (Array.isArray(recentMessages) ? recentMessages : []).filter((m) => m?.sender === "customer").map((m) => String(m?.text ?? "")).slice(-20),
          });
          if (kl.length) { secondJudgeNote = `${secondJudgeNote}\n${kl.join("\n")}`; noteWriterMark("second_knowledge"); } // 2026-12-01 作業員A（書き手の印・記録だけ）
        }
      }
      console.log(JSON.stringify({ tag: "aix-template-generate:second-appeal-judge", ok: !!secondJudge, scene, first: secondJudge?.first.text.slice(0, 40) ?? null, count: secondJudge?.count ?? null, closing: secondJudge?.closing ?? null }));
    } catch (e) { console.warn("[aix-template-generate] appeal judge failed:", e instanceof Error ? e.message : e); }
  }
  // 見積書を2回の AIX で送った時は、この番の見積書全部（材料が読めた時だけ・off なら1通目の見出しのまま）
  const estimateProps = (() => {
    const base = estimatePropertiesOf(sentMessage);
    const all = secondMaterials?.sent.estimates ?? [];
    return all.length > base.length ? all : base;
  })();
  let estimateClosing: EstimateClosing = "receipt";
  let estimateSecondNote = "";
  let estimateOwner: { correction: boolean; otherAgent: boolean; otherAgentSituation?: OtherAgentSituation | null; otherAgentMode?: OtherAgentLineMode } = { correction: false, otherAgent: false };
  if (isEstimateSecond) {
    let viewed = false;
    try {
      if (conversationId) {
        // 内覧の段階: 見積書のお部屋（建物名）で AIX【待ち合わせ場所】（内覧の確定）か内覧前後の挨拶を送っていれば「内覧の後」（feedback_viewing_flow_stages）。
        //   会話全体で見ると別のお部屋の内覧（YUMA: レオパレス天満）で「内覧の後」になってしまう（10/01 のローカル生成で 8/8 が内覧の後だった）→ 建物名で結ぶ
        const buildings = estimateProps.map((p) => p.replace(/[\s　]*[0-9０-９A-Za-z-]{1,6}(?:号室)?$/, "").trim()).filter((b) => b.length >= 2);
        const { data } = await supabase.from("aix_usage_logs").select("generated_text, property_names").eq("conversation_id", conversationId)
          .in("aix_type", ["meeting_place", "greeting_viewing"]).not("sent_at", "is", null).order("created_at", { ascending: false }).limit(20);
        viewed = buildings.length > 0 && ((data ?? []) as Array<{ generated_text: string | null; property_names: string[] | null }>)
          .some((r) => buildings.some((b) => (r.generated_text ?? "").includes(b) || (r.property_names ?? []).some((n) => String(n ?? "").includes(b))));
      }
    } catch { /* 読めない時は内覧の前として扱う（ご査収に倒れる側） */ }
    const reaction = readCustomerReaction(Array.isArray(recentMessages) ? recentMessages : []);
    // 2026-10-08 竹内「刺さる条件なら内覧または申込誘導・空室なら内覧誘導」: 見積書のお部屋の採点（estimate-appeal-server）
    let ap: { appeal: "strong" | "weak" | null; notViewable: boolean; found: number } = { appeal: null, notViewable: false, found: 0 };
    if (estimateClosingByAppealOn()) {
      try { ap = await loadEstimateAppeal(supabase, conversationId, estimateProps, { notViewable: recommendState.notViewable, viewableFrom: recommendState.viewableFrom }); } catch { /* 読めない時は採点なし */ }
    }
    // 2026-10-09 竹内さん: お客様が頼んだ見積は興味の印＝内覧の前・空室なら内覧訴求（既定 on・ESTIMATE_ASKED_APPEAL=off で戻す）
    const customerAsked = customerAskedEstimate(Array.isArray(recentMessages) ? recentMessages as Array<{ sender?: string | null; text?: string | null; created_at?: string | null }> : []);
    // 2026-11-18 作業員K（ESTIMATE_SIP_APPEAL・既定 off・estimate-sent-image-appeal.ts）: 見積書のお部屋が採点の表に無い時（持ち込みのお部屋）、
    //   お客様が送ってきた物件の読み（sent_image_properties）を判定に通した刺さり具合で締める（竹内さんの決定 a43ade78 の材料の穴）。退去予定・今見られるかは ap のまま
    let sipAppealFirst = false;
    if (estimateSipAppealOn() && ap.appeal == null && conversationId) {
      try {
        const heads = estimateProps.map(estimateHeadOf).filter((h): h is { name: string; room: string } => !!h);
        if (heads.length) {
          const testPc = (body as { testPropertyCustomer?: unknown }).testPropertyCustomer;
          let pc: Record<string, unknown> | null = examSnap && testPc && typeof testPc === "object" ? testPc as Record<string, unknown> : null;
          if (!pc) {
            const { data: cl } = await supabase.from("conversations").select("property_customer_id").eq("id", conversationId).maybeSingle();
            const pcId = (cl as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
            if (pcId) { const { data } = await supabase.from("property_customers").select("*").eq("id", pcId).maybeSingle(); pc = (data ?? null) as Record<string, unknown> | null; }
          }
          const { data: sipRows } = examSnap?.sentImages
            ? { data: snapshotRows(examSnap.sentImages, { limit: 60 }) }
            : await supabase.from("sent_image_properties").select("property_name, room_no, created_at, facts").eq("conversation_id", conversationId).not("facts", "is", null).order("created_at", { ascending: false }).limit(60);
          const sa = estimateSipAppeal((sipRows ?? []) as SipRow[], heads, pc as never);
          // 2026-12-07 作業員C（統括役の決め・決め KB 2d1826e7「持ち込みで刺さらない時は ご査収 だけで締める」）: on で刺さり具合を作れた番だけ書き手の印（記録だけ・動きは変えない）
          if (sa.appeal) { ap = { ...ap, appeal: sa.appeal, found: sa.found }; sipAppealFirst = true; noteWriterMark("estimate_sip_appeal"); }
          console.log(JSON.stringify({ tag: "aix-template-generate:estimate-sip-appeal", heads: heads.length, rows: (sipRows ?? []).length, appeal: sa.appeal, found: sa.found }));
        }
      } catch (e) { console.warn("[aix-template-generate] estimate-sip-appeal failed:", e instanceof Error ? e.message : e); }
    }
    const dec = resolveEstimateClosing({ ctaPreference, viewed, reactionKind: reaction?.kind ?? null, appeal: ap.appeal, notViewable: ap.notViewable, customerAsked, appealFirst: sipAppealFirst });
    console.log(JSON.stringify({ tag: "aix-template-generate:estimate-appeal", appeal: ap.appeal, notViewable: ap.notViewable, found: ap.found }));
    estimateClosing = dec.closing;
    estimateSecondNote = buildEstimateSecondNote({ name: resolvedCustomerName, properties: estimateProps, closing: dec.closing, staffSentToday: greetSentToday });
    // 2026-10-21 竹内さん C5（訂正した御見積書）・C6（他社の物件→弊社でもお申込み・ご内覧頂けます）
    {
      const msgs = (recentMessages ?? []) as Array<{ sender?: string | null; text?: string | null }>;
      // C6 は状況で判断（1c4dddf7）: 出口で足すのは他社で内覧の予定の時だけ・他は書く役への材料（ESTIMATE_OTHER_AGENT_LINE=always で旧の毎回）
      estimateOwner = { correction: isEstimateCorrectionContext(msgs, null, undefined, { justSent: true }), ...resolveOtherAgentEstimate(msgs) };
      const n = estimateOwnerNote(estimateOwner);
      if (n) estimateSecondNote += `\n${n}`;
    }
    // 2026-10-06 ⑫ 竹内（R の見積書の2通目）「実際にスタッフが送っているような正確で具体的なちゃんとした返信を」:
    //   1通目の札に「報酬が出ない…仲介手数料〇円」等の行があれば、2通目に事情の文（スタッフの実送信の言い方・数字は札の字だけ）を入れる（estimate-explain）
    {
      const lines = secondLinesFromCard(sentMessage, null);
      if (lines.length) estimateSecondNote += `\n【このお部屋の費用の事情（1通目の御見積書の行から・数字を変えない・他の金額を足さない）】次の文をそのまま本文に入れる:\n${lines.map((l) => `「${l}」`).join("\n")}`;
    }
    console.log(JSON.stringify({ tag: "aix-template-generate:estimate-second", closing: dec.closing, reason: dec.reason, viewed, reaction: reaction?.kind ?? null, props: estimateProps.length }));
  }
  // 形を最後に1か所から渡す2通目（物件オススメ・見積書）。この時は1通目用・全種類の平均の指示を渡さない
  const fixedSecond = isRecSecond || isEstimateSecond;
  // 2026-11-03 作業員6 AIX の1通目を文の設計図の型に（AIX_FIRST_BLUEPRINT・既定 off・2通目でない時だけ）。根拠は作業員1の担当の札（aix_desk_cards）・
  //   ボタンごとの既定は竹内さんの1通目の数え（aix-first-blueprint.ts）。定型の塊（札・見積・フォーマット）は1文字も変えない。失敗は ""（生成は止めない）
  let aixFirstNote = "";
  if (aixFirstBlueprintOn() && !fixedSecond && actionType) {
    try {
      const { loadDeskCards } = await import("@/app/lib/aix-commander-server");
      const { cards } = await loadDeskCards();
      const exactKey = pickupType ? `${actionType}/${pickupType}` : null;
      const key = (exactKey && cards.has(exactKey) ? exactKey : [...cards.keys()].find((k) => k.startsWith(`${actionType}/`))) ?? `${actionType}/-`;
      const bp = aixFirstBlueprint({ key, cardText: cards.get(key) ?? null, hasFixedBlock: AIX_FIRST_FIXED_BLOCK.has(actionType) });
      aixFirstNote = composeBlueprintNote(bp);
      console.log(JSON.stringify({ tag: "aix-template-generate:first-blueprint", actionType, key, card: cards.has(key), parts: bp.parts.map((p) => p.role).join(">") }));
    } catch (e) { console.warn("[aix-template-generate] first blueprint skipped:", e instanceof Error ? e.message : e); }
  }

  const userPrompt = [
    `━━━━━━━━━━━━━━━━━━━━\n【今回生成する橋渡し文】\n━━━━━━━━━━━━━━━━━━━━`,
    `・AIXボタン種別: ${actionLabel}`,
    fixedSecond ? "" : lengthNote,
    actionGuide && !fixedSecond ? `・この種別の書き方: ${actionGuide}` : "",
    twoMsgNote,
    // 「1件特にオススメ」の訴求シナリオ（冒頭・比較表現の可否・CTA強度を決定する最優先指示）
    recommendationScenario && !isRecSecond
      ? `・訴求シナリオ（禁止制約はこちらを優先・冒頭フレーズは⭐実例の文体から多様に学ぶこと）:\n${RECOMMENDATION_SCENARIO_GUIDES[recommendationScenario]}${pickupType && PICKUP_TYPE_NOTES[pickupType] ? `\n${PICKUP_TYPE_NOTES[pickupType]}` : ""}`
      : "",
    // 冒頭フレームは事実の宣言。シナリオごとに使ってはいけない表現をリテラルで明示する
    recommendationScenario
      ? `・🚫 このシナリオで絶対に使ってはいけない冒頭表現（1文字でも該当したらやり直し）: ${RECOMMENDATION_FORBIDDEN_OPENINGS[recommendationScenario].map((p) => `「${p}」`).join(" / ")}`
      : "",
    // 2026-09-18 竹内「実際生成された文のように質高いのかな？」: 出口で落とすだけでなく書かせない
    SELECTION_CLAIM_NOTE,
    // 2026-09-18 竹内（𝒮 さん事例）: ブレインが知っている状況（送付済み件数・まだ内覧できるか）を
    //   そのまま文の指示にする。「物件1件しか送っていない場合は お送りした中でも の部分はいれない」
    // 物件オススメの直後の2通目では渡さない（締めは recommend-cta・比較の言い方の可否は場面の形が決める＝同じ事を2か所から言わない）
    actionType === "property_recommendation" && !isRecSecond
      ? buildRecommendClosingNote({
          sentPropertyCount: recommendState.sentPropertyCount,
          notViewable: recommendState.notViewable,
          viewableFrom: recommendState.viewableFrom,
        })
      : "",
    // 「物件ピックアップした」の送付文脈（初回 / 継続 / 新着 / 条件広げ）。推す物件が決まった2通目（isRecSecond）では渡さない（形は second-message-scene）
    actionType === "property_send" && !isRecSecond
      ? (() => {
          const ctx = resolvePropertySendContext({ pickupType, priorSentPropertyCount });
          return `・送付文脈（この種別の書き方より優先）:\n${PROPERTY_SEND_CONTEXT_GUIDE[ctx]}\n・文脈判定に使った事実: ピックアップ種別=${pickupType ?? "不明"} / 今回より前の物件送付回数=${priorSentPropertyCount}回`;
        })()
      : "",
    signalCtaOverride && !fixedSecond
      ? `・CTA強度の上書き（購買シグナル優先 — アクション種別の書き方より優先）: ${signalCtaOverride}`
      : "",
    recommendationScenario
      ? `・シナリオ判定に使った事実: ${[
          pickupType ? `ピックアップ種別=${pickupType}` : "",
          effectiveCheckPattern ? `直前の物件確認結果=${CHECK_PATTERN_LABELS[effectiveCheckPattern] ?? effectiveCheckPattern}` : "",
          `今回より前にこの会話で物件を送付した回数=${priorSentPropertyCount}回（まとめ送付${priorBulkSendCount}回 / 1件送付${priorSingleSendCount}回）`,
          recommendState.sentSource === "brain" ? `この会話でお送りした物件の件数=${recommendState.sentPropertyCount}件（ブレインの行動台帳）` : "",
          hoursSinceLastSend !== null ? `直近の物件送付から${Math.round(hoursSinceLastSend)}時間経過` : "",
          priorSentPropertyCount === 0
            ? "→ 今回が初めての物件送付。既送付を前提にした比較・絞り込み表現は事実と異なるため絶対禁止"
            // 2026-10-06 ⑰: 説明もシナリオの判定（直近の束の中から推すか）と同じ物を見る
            : recommendationScenario === "compare"
            ? (propertySendFacts.hoursSinceLastBundle !== undefined
              ? "→ 直前の物件ピックアップで送った束の中から推す1件のため「お送りした中でも」の比較表現が事実として成立する"
              : "→ 複数物件を送付済みのため「お送りした中でも」の比較表現が事実として成立する")
            : "→ 送った物件が実質1件のみ（または送付から日数が空いている）ため「お送りした中でも」等の比較表現は事実と異なる。新たな1件として紹介すること",
        ].filter(Boolean).join(" / ")}`
      : "",
    "",
    brainMetaSection,
    // 見積書の直後の2通目では渡さない（成約パターン・ナレッジは返信の材料で、40〜110字の定型の文には関係しない・長い材料が形を崩す）
    // 2026-10-28 作業員5（AIX の費用と精度）: 物件オススメの直後の2通目ではナレッジ（似た文の学習ルール・営業パターン・フレーズ）を渡さない。
    //   試験の要求を読むと、物件オススメの2通目に見積書の書き方の規則・見積書の営業パターンが入っていた（約1.2千字）。
    //   成約パターンも外す案は2巡とも1問悪くなった（df63dc68: 物件名を書かず「こちらのお部屋如何でしょうか」の形に寄った）＝成約パターンは残す。
    //   入れる AIX_SECOND_LEAN=on（既定 off・aix-second-lean.ts）
    isEstimateSecond ? "" : winningSection,
    isEstimateSecond || (isRecSecond && aixSecondLeanOn() && (noteWriterMark("second_lean"), true)) ? "" : knowledgeSection, // 2026-12-01 作業員A（書き手の印・記録だけ）
    actionBucketSection,
    `━━━━━━━━━━━━━━━━━━━━\n【現在の状況】\n━━━━━━━━━━━━━━━━━━━━`,
    jstContextNote,
    elapsedLabel ? `お客様の最終返信から: ${elapsedLabel}` : "",
    // 2026-10-06 竹内（見木さん）「時系列を理解していない。先程ってかなり前にやり取りしていた物件」: 前の物件のやり取りがいつか・近さの言葉を使ってよいか
    recencyNote,
    "",
    `━━━━━━━━━━━━━━━━━━━━\n【お客様情報】\n━━━━━━━━━━━━━━━━━━━━`,
    // 🚨 伏せ字（〇〇）をプロンプトに入れない。入れるとそのまま本文へ転記される（2026-09-01 事故）
    resolvedCustomerName
      ? `・お客様名: ${resolvedCustomerName}さん\n  → 呼びかけは必ずこの実名を使う。「〇〇さん」「○○さん」「お客様」等の伏せ字・一般名詞で呼ぶことは絶対禁止`
      : `・お客様名: 取得できていない（実名不明）\n  → 名前で呼びかけないこと。「〇〇さん」等の伏せ字を書くことは絶対禁止。冒頭は名前なしで「お世話になっております！！」から始める（本日送信済みなら挨拶行なしで本題から。「お待たせ致しました」は禁止語）`,
    `・現在のフェーズ: ${stateLabel}`,
    customerSummary
      ? `・お客様プロフィール（AI分析・決まるパターン）: ${customerSummary}${isRecSecond ? "" : "\n  → このお客様に刺さる訴求軸（例: 審査通りやすさ・費用の安さ・設備・立地等）を読み取り、物件の特徴と結びつけた訴求に使うこと"}`
      : "",
    resolvedCustomerConditions
      ? `・希望条件（DB）: ${resolvedCustomerConditions}\n⚠️ 上記の数字・金額（家賃・築年数・駅徒歩等）は一文字も変えずにそのまま引用すること。「13万円」を「3万円」に変形する等の誤変換は絶対禁止。`
      : "・希望条件: 未取得（条件合致の断定表現は使わず、会話履歴に出た事実のみで訴求すること）",
    brainMeta?.property_search_params
      ? `・希望条件（会話由来・最新・優先）: ${
          [
            brainMeta.property_search_params.area ? `エリア希望: ${brainMeta.property_search_params.area}` : "",
            brainMeta.property_search_params.floor_plan ? `間取り希望: ${brainMeta.property_search_params.floor_plan}` : "",
            brainMeta.property_search_params.walk_minutes ? `駅徒歩${brainMeta.property_search_params.walk_minutes}分以内` : "",
            // brain-core は rent_max を円単位の生値で格納 → 万円に変換（「90000万円」等の異常値防止）
            brainMeta.property_search_params.rent_max ? `家賃上限${manYen(brainMeta.property_search_params.rent_max ?? 0)}万円` : "",
            brainMeta.property_search_params.move_in_time ? `入居希望${brainMeta.property_search_params.move_in_time}` : "",
            ...prefList,
          ].filter(Boolean).join(" / ")
        }（DB条件より優先して参照すること）`
      : "",
    brainMeta?.property_search_params?.ng_points
      ? `・NG条件（絶対にこれらを物件の魅力・合致点として言及しない）: ${brainMeta.property_search_params.ng_points}`
      : "",
    (resolvedCustomerConditions || brainMeta?.property_search_params) && !fixedSecond
      ? `※顧客希望条件に合致するポイントを訴求する際は「（物件の具体的特徴）なので条件に合います」という形で物件のデータを根拠として示すこと。条件名だけを羅列しない。\n※訴求は【文章構造の原則】の段落構成に沿って、設備・立地・費用を別々の段落に分けて書くこと（1文に詰め込まない）。特に費用制約（家賃上限・初期費用を抑えたい）がある場合、礼金0円・フリーレント等の費用面メリットが会話/AIXメッセージに記載されていれば必ず1つ言及すること。`
      : "",
    greetSentToday && isRecSecond ? `・本日すでにスタッフが送信済み（挨拶の行は書かない。「お世話になっております」・「お待たせ致しました」は禁止）` : greetSentToday ? `・本日すでにスタッフが送信済み（挨拶行なし。名前行のみ「〇〇さん」または本題から始める。「お世話になっております」の再使用・「お待たせ致しました」は禁止）` : "",
    noEmoji ? `・絵文字禁止モード: 絵文字を一切使わないこと` : "",
    "",
    pendingSection
      ? `━━━━━━━━━━━━━━━━━━━━\n【🔑 予約送信待ちのAIXメッセージ（物件名・金額など事実の唯一の追加ソース）】\n━━━━━━━━━━━━━━━━━━━━\n${pendingSection}\n`
      : "",
    `━━━━━━━━━━━━━━━━━━━━\n【会話履歴（事実確認と流れの把握に使う）】\n━━━━━━━━━━━━━━━━━━━━\nこの履歴を必ず参照すること。履歴内でお客様が既に答えた質問を再度聞かない。スモラが既に伝えた情報と矛盾しない・同じ内容を繰り返さない。\n${history || "なし"}`,
    "",
    // 見積書の直後の2通目: ⭐実例は AI の下書きのまま送った申込の締めが混ざる → スタッフが書いた実物（estimateSecondNote）だけを見せる
    isEstimateSecond ? "" : examplesSection,
    // フレーズ集（phrase_dictionary）は「これ以上ない条件のお部屋です」等の評する言い回しが並ぶ → 物件オススメの直後の2通目では渡さない（形は実物で渡す）
    fixedSecond ? "" : phrasesSection,
    fixedSecond
      ? `この会話の流れ・お客様の状況に合った「${actionLabel}」の直後の2通目を1通生成してください。金額・空室状況・日程・物件名は上記の会話履歴/AIXメッセージに記載がある事実のみ使い、なければ言及しないこと。出力は本文のみ。`
      : `この会話の流れ・お客様の状況に合った「${actionLabel}」の橋渡し文を1通生成してください。金額・空室状況・日程・物件名は上記の会話履歴/AIXメッセージに記載がある事実のみ使い、なければ言及しないこと。⭐実例の文体・テンポを忠実に再現すること。` +
    // 2026-09-20 竹内「残る差もテストして改善する」:
    //   ②は「呼びかけるなら実名で」という意味だが、LLM は「毎回呼びかける」と読んでいた
    //   （YUMA の2通目で名前呼びかけ100%・実送信の2通目は35.1%）。
    //   2通目（sentMessage あり）の時だけ「入れる場合は」に変える。1通目の文言は変えない。
    `\n【必ず守る2点】①訴求は1文に詰め込まず、設備／立地／費用を空行で区切った段落に分けて書く（【文章構造の原則】の段落構成に従う）。②呼びかけ${
      sentMessage ? "を入れる場合は" : "は"
    }${
      resolvedCustomerName ? `「${resolvedCustomerName}さん」の実名のみ` : "省略（名前を書かない）"
    }。「〇〇さん」等の伏せ字を本文に書いた時点でやり直し。\n${
      recommendationScenario
        ? `訴求シナリオは「${RECOMMENDATION_SCENARIO_LABELS[recommendationScenario]}」。禁止制約（比較表現禁止等）とCTA強度は必ず守ること。冒頭の言い回しは⭐実例の文体を参考に毎回変化させること（固定フレーズを繰り返さない）。`
        : ""
    }出力は本文のみ。`,
    // 2026-09-20 竹内「実際の成約データや直近の文のようになっているか確認」:
    //   2通目（AIX の直後に送るテンプレ）の指示は**最後に置く**。
    //   ここより前には「【文章構造の原則】5段落構成（5段落目=CTA）」「この種別の書き方（CTA は…）」
    //   「CTA強度の上書き」「【必ず守る2点】①段落構成に従う」と、**1通目用の骨格が何重にも入っている**。
    //   YUMA で測ると申込の誘導が 100%（実送信8.8%）になり、前に置いた上書きは効かなかった。
    //   設計知見「同じ事実について書くなと書けを別の場所から渡さない」→ 最後に1回だけ明示して上書きする。
    // 2026-10-20 2通目の材料（返信と同じ材料・SECOND_MSG_MATERIALS=off＝空＝並びは旧と同じ）
    secondMaterials?.note ?? "",
    // 2026-11-12 竹内さんの決定 A（AIX_SECOND_REREAD）: 押された AIX の意味での読み直し（違う番だけ・off なら空）
    secondRereadNote,
    // 2026-11-12 作業員25: 決め手の残り（訴求の判断・網が読んだ時はその注記に入っている＝ここでは重ねない）
    secondGapLine && !secondJudge && !secondAppealNote ? `【決め手の残り（ブレインの読み・材料だけ。分析の言葉は本文に書かない）】\n・${secondGapLine}` : "",
    aixFirstNote,
    aixChainNote,
    // 物件オススメの直後の2通目: 資料の事実 → 場面の形（実送信の実物）→ 締め の順で最後に置く
    secondMaterialNote,
    secondSceneNote,
    // 2026-10-29 このお客様に刺さる点（強い順・AIX_SECOND_APPEAL_POINTS・off なら空）／ブレインの訴求の判断（AIX_SECOND_APPEAL_JUDGE・判断がある時はこちらだけ）
    secondJudgeNote || secondAppealNote,
    // 竹内さんの2通目の型（希望とのずれ・家賃管理費込・相場の好条件）。場面の形の後・締めの前（締めは下の CTA の指示のまま）
    secondWishGapNote,
    secondRentGapNote,
    secondThirdNote,
    // CTA の有無は**お客様の反応と AIX の種類**で決める（実測・cta-guidance）。最後に置くのは上と同じ理由
    // 2026-11-03 作業員6（sbp の採点・締めの注記の二重）: 2通目を設計図に乗せた時（AIX_SECOND_BLUEPRINT=on かつ訴求の判断あり）は、締めは設計図の締めに一本化（ここの締めの注記は出さない）
    secondBlueprintOn() && secondJudge
      ? ""
      : recCta
      ? buildSecondMessageCtaNote(recCta, { firstMessage: sentMessage, viewableFrom: isRecSecond ? secondViewableFrom : recommendState.viewableFrom, withReceipt: secondAppeal })
      : isEstimateSecond ? "" : (ctaGuidance?.note ?? ""),
    // 見積書の直後の2通目の形・締め（最後に1か所）
    estimateSecondNote,
    // 2026-10-28 APPLY_WORDING_1028（既定 off）: 申込へ の2通目はお客様の言い方（審査かけたい／抑えたい）に合わせる（陽菜 #21）
    actionType === "application_push" && applyWording1028On()
      ? applyPushWordingLine((Array.isArray(recentMessages) ? recentMessages : []).filter((m) => m?.sender === "customer").map((m) => m?.text ?? null))
      : "",
  ].filter(Boolean).join("\n");

  // ── DB学習資産の第2システムブロック（TTLキャッシュ内はbyte-stable → prompt cache対象）──
  // 2026-10-08: 文面は同じまま app/lib/aix-template-cache.ts へ。絶対原則の同点（importance 10 が12件＝全部同点）の並びを
  //   id 順に固定して、同じ中身なのに鍵が割れていたのを止める（AIX_TEMPLATE_PRINCIPLE_ORDER=db で旧）
  const dbKnowledgeBlock = buildAixTemplateDbKnowledgeBlock(topPrinciples, lossPatterns, dbRules);

  // ── Anthropic API (Claude Sonnet + prompt cache) ─────────────────────────
  const apiKey = (process.env.ANTHROPIC_API_KEY ?? "").replace(/\s/g, "");
  if (!apiKey) {
    return NextResponse.json({ ok: false, error: "ANTHROPIC_API_KEY not configured" }, { status: 500 });
  }

  try {
    // 2026-09-17 竹内（AIX キャッシュ点検）: この経路は3日に1回程度しか呼ばれず（llm_usage_logs: 3日で1件・
    // cache_write_1h 74,644・cache_read 0）、1h TTL は書き込み料（×2）だけ払って一度も読まれない純損だった。
    // 5m にして書き込み料を ×1.25 に下げる（同一リクエスト内の frame violation 再生成では読まれる）。
    // 呼び出し頻度が上がったら cache_write_1h と cache_read の比で再判定する（1h の損益分岐は hit 率 53%）。
    // 2026-10-08 竹内「質重視で」キャッシュ点検（再判定）: 本番 8.6日で 100回（1日 約12回）・次の呼び出しまで5〜60分が52%。
    //   5m は毎回 約86k を書き直していた（命中24%）→ 既定 1h（中身が変われば外れるので鮮度は同じ）。AIX_TEMPLATE_CACHE_TTL=5m で旧。
    //   同じ実物の計算は scripts/audit-aix-template-cache.ts（今 $16.70 → 1h＋並びの固定 $11.36／8.6日）
    const cacheTtl = aixTemplateCacheTtl();
    const systemBlocks: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral"; ttl?: "5m" | "1h" } }> = [
      {
        type: "text",
        text: aixTemplateStaticSystemText(),
        cache_control: { type: "ephemeral", ttl: cacheTtl },
      },
    ];
    // 2026-10-15 竹内「キャッシュの見直し。質が落ちないように」: 後ろのブロックを変わる単位（全員共通／状態／ボタン）で分けて印を付ける。
    //   繋ぐと旧の dbKnowledgeBlock と1文字も同じ（aixTemplateDbKnowledgeParts の安全網）。ボタンが違っても共通部分は読める・温めも共通部分まで届く。
    //   印は先頭＋最大3つ＝4つ（上限）。AIX_TEMPLATE_BLOCK_SPLIT=off で旧の1ブロック
    //   別クラウド（DeepSeek）に回る時は分けない: 回す側（llm-alt-provider.flattenContent）はブロックを "\n" で繋ぐので、分けると空行が1つ増える
    //   （Claude には区切りの文字を後ろのブロックの先頭に付けた形で、同じ文字が同じ順に届く）。DeepSeek の試験の再生・使い回しの鍵も変えない
    let altRoutedAix = false;
    try { altRoutedAix = (await import("@/app/lib/llm-alt-provider")).willRouteAlt("aix_template"); } catch { /* 判定できない時は分ける（本番の Claude の形） */ }
    // 2026-10-20 レビュー: 材料のスイッチが off でも、DeepSeek に回る設定の時だけ個人情報の線を引く（申込以降・審査の事情・申込の線は Claude に固定）。
    //   本番は aix_template を回していない＝ここは呼ばれず、ヘッダも本文も今までと同じ
    let piiHeaders: Record<string, string> = secondMaterials?.headers ?? {};
    if (!secondMaterials && altRoutedAix) {
      try {
        piiHeaders = await (await import("@/app/lib/second-message-materials-server")).aixTemplatePiiHeaders(conversationId ?? null, Array.isArray(recentMessages) ? recentMessages : []);
      } catch { piiHeaders = { ...sumoraLlmMarks("aix_template"), [LLM_POST_APPLY_HEADER]: "1" }; }
    }
    const dbParts = altRoutedAix
      ? (dbKnowledgeBlock ? [{ kind: "all" as const, text: dbKnowledgeBlock }] : [])
      : aixTemplateDbKnowledgeParts(topPrinciples, lossPatterns, dbRulesGeneric, dbRulesAction);
    for (const part of dbParts) {
      systemBlocks.push({
        type: "text",
        text: part.text,
        cache_control: { type: "ephemeral", ttl: cacheTtl },
      });
    }
    if (dbKnowledgeBlock && systemBlocks.slice(1).map((b) => b.text).join("") !== dbKnowledgeBlock) {
      // 起きない想定（安全網）。中身が旧と違うなら旧の1ブロックに戻す
      console.warn("[aix-template-generate] split blocks mismatch → 1ブロックに戻す");
      systemBlocks.splice(1, systemBlocks.length - 1, { type: "text", text: dbKnowledgeBlock, cache_control: { type: "ephemeral", ttl: cacheTtl } });
    }

    const callClaude = async (prompt: string): Promise<{ ok: true; text: string } | { ok: false; status: number }> => {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: AbortSignal.timeout(55_000),
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-beta": "prompt-caching-2024-07-31",
          ...sumoraLlmMarks("aix_template"),
          // 2026-10-20 申込以降・審査の事情・申込の線は Claude に固定（x-sumora-llm-post-apply）／DeepSeek に回る時は印 all（材料は伏せ済み）。
          //   材料を渡す時と、off でも DeepSeek に回る設定の時だけ（本番の Claude の呼び出しは空＝今までと同じ）
          ...piiHeaders,
        },
        body: JSON.stringify({
          model: "claude-sonnet-5",
          max_tokens: 1024,
          // claude-sonnet-5はthinking省略時adaptiveがデフォルト有効 → max_tokens 1024を
          // thinkingが消費して橋渡し文が途切れるのを防ぐ（generate-replyと同設定）
          thinking: { type: "disabled" },
          system: systemBlocks,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      if (!r.ok) {
        const errText = await r.text().catch(() => "");
        console.error(`[aix-template-generate] Anthropic error ${r.status}:`, errText.slice(0, 300));
        return { ok: false, status: r.status };
      }
      const d = await r.json() as { content?: Array<{ type: string; text?: string }> };
      return { ok: true, text: d.content?.find((b) => b.type === "text")?.text?.trim() ?? "" };
    };

    // 2026-10-01: 手元のテストだけ、組み立てた system／user の全文をファイルに書き出す（設計知見「最後に置いた指示が勝つ」＝全文を読んで確かめる）。
    //   AIX_PROMPT_DUMP_DIR を起動コマンドに付けた時だけ・本番（Vercel）では isTestModeAllowed が false で動かない
    if (process.env.AIX_PROMPT_DUMP_DIR && isTestModeAllowed(process.env)) {
      try {
        const { writeFileSync } = await import("node:fs");
        writeFileSync(`${process.env.AIX_PROMPT_DUMP_DIR}/template-${actionType ?? "none"}-${Date.now()}.txt`,
          `===== SYSTEM =====\n${systemBlocks.map((b) => b.text).join("\n\n----- (block) -----\n\n")}\n\n===== USER =====\n${userPrompt}`);
      } catch (e) { console.warn("[aix-template-generate] prompt dump failed:", e instanceof Error ? e.message : e); }
    }
    const first = await callClaude(userPrompt);
    if (!first.ok) {
      return NextResponse.json({ ok: false, error: `AI生成エラー: ${first.status}` }, { status: 500 });
    }
    let text = first.text;
    if (!text) {
      return NextResponse.json({ ok: false, error: "empty result" }, { status: 500 });
    }
    // 2026-09-27 竹内さん「資料の文字はそのまま」: 号室の先頭ゼロ除去（stripRoomLeadingZeros）はやめた

    // 伏せ字「〇〇さん」の決定論修正（実名に置換 / 名前不明なら呼びかけごと削除）
    const nameFix = fixNamePlaceholderAddress(text, resolvedCustomerName);
    if (nameFix.fixed) {
      console.warn(
        `[aix-template-generate] 伏せ字の呼びかけ「〇〇さん」を検出 → ${resolvedCustomerName ? `「${resolvedCustomerName}さん」に置換` : "呼びかけごと削除"}`,
      );
      text = nameFix.text;
    }

    // ── 2通目の出口（2026-09-30 YUMA の実送信テスト: 物件オススメ → 2通目で 4回中4回おかしな文が届いた）──────────
    //   ① 作業メモ・渡した指示の復唱（「【2通目】お客様が選びやすい形で、ひとこと添える。…」「…橋渡し文を書きます。／---／本文」）
    //   ② 1通目と別の物件の話（1通目 203号室 → 2通目「ファーストフィオーレ難波ウエスト901号室は…」）
    //   どちらも入口（aix-chain-note）では止まらなかった。ここで検査して1回だけ作り直し、直らなければ本文として返さない（入力欄に入れない）。
    //   検査は純関数（meta-narration.ts isNotACustomerReply・aix-chain-note.ts foreignRoomsInSecond）。1通目が無い生成は今まで通り
    if (sentMessage) {
      const secondProblem = (t: string): string | null => {
        const cleaned = stripMetaNarration(t).text;
        if (!cleaned.trim() || isNotACustomerReply(cleaned)) return "お客様に送る本文ではなく、作業メモや指示の復唱になっている";
        // 別の号室を見るのは物件オススメ（1通目が1件の物件）の時だけ。物件ピックアップは1通目の本文に全部の物件名が出ない
        //   （画像で複数送り、2通目で「お送りした中でも特に◯◯ 302号室が」と1件を推すのが実送信の形＝scripts/audit-second-message-exit.ts で 699組中17組が1通目に無い号室）
        const foreign = isRecSecond ? foreignRoomsInSecond(cleaned, secondFirstForCheck) : [];
        if (foreign.length > 0) return `1通目に無い物件（${foreign.map((r) => `${r}号室`).join("・")}）の話が入っている`;
        return null;
      };
      const problem = secondProblem(text);
      if (problem) {
        console.warn(JSON.stringify({ tag: "aix-template-generate:second-retry", actionType, problem, head: text.slice(0, 80) }));
        const retry = await callClaude(
          userPrompt +
          `\n\n━━━━━━━━━━━━━━━━━━━━\n【🚨 作り直し（前回の出力は使えない）】\n━━━━━━━━━━━━━━━━━━━━\n` +
          `前回の出力は「${problem}」ため使えません。\n` +
          `・お客様にそのまま送る本文だけを書く。見出し（【…】）・区切り線・自分の作業の説明・ここに書かれた指示の言い回しは書かない。\n` +
          `・物件の話をするなら、直前に送った1通目の物件だけ。会話履歴にある別の物件の名前・号室・金額は出さない。\n` +
          `出力は本文のみ。`,
        );
        const retryText = retry.ok && retry.text ? fixNamePlaceholderAddress(retry.text, resolvedCustomerName).text : "";
        const still = retryText ? secondProblem(retryText) : "作り直しに失敗した";
        if (still) {
          console.error(JSON.stringify({ tag: "aix-template-generate:second-blocked", actionType, problem: still, head: (retryText || text).slice(0, 80) }));
          return NextResponse.json({
            ok: false,
            error: `2通目の文を作れませんでした（${still}・送信欄には入れていません）。もう一度生成してください。`,
          }, { status: 200 });
        }
        text = retryText;
      }
    }

    // ── 2通目の言い回しの出口（2026-09-30 竹内「言い回しが AI くさい。208号室など号室だけのところいれへんし、強みですなどもいれていない」）──
    //   AI だけが書いてスタッフが書かない言い回し（強みです・ならでは・珍しい・好条件です・お値打ち・魅力です・かと思います・号室だけで呼ぶ 等）と、
    //   手本の物件名・駅・金額の持ち込みを検査し、当たれば1回だけ作り直す。本文は書き換えない（言い回しの置き換えは文を壊す）。
    //   線: scripts/audit-second-message-phrasing.ts（365日・実送信の2通目 477組）でこの検査に当たる実送信は 0 ＝ 誤って作り直しになる数 0。
    //   作り直しても残った時は、当たりの少ない方を返して warn を残す（入力欄で人が読んで送る。止めはしない）
    if (isRecSecond) {
      const allowed = `${sentMessage ?? ""}\n${secondMaterialNote}\n${secondWishGapNote}\n${pickupPushLabel ?? ""}`;
      const styleHits = (t: string) => {
        const cost = unfoundedCostClaim(t, materialRow, sentMessage);
        return [...findAiPhrases(t).map((h) => `「${h.match}」`), ...leakedExampleFacts(t, allowed).map((f) => `手本の「${f}」`), ...(cost ? [`「${cost}」（資料では敷金か礼金があるお部屋）`] : [])];
      };
      const hits = styleHits(text);
      if (hits.length > 0) {
        console.warn(JSON.stringify({ tag: "aix-template-generate:second-style-retry", hits, head: text.slice(0, 80) }));
        const retry = await callClaude(
          userPrompt +
          `\n\n━━━━━━━━━━━━━━━━━━━━\n【🚨 作り直し（前回の出力はスタッフが書かない言い回しだった）】\n━━━━━━━━━━━━━━━━━━━━\n` +
          `前回の出力:\n${text}\n\n` +
          `この中の ${hits.join("・")} は、スタッフの実際の2通目には1通も無い書き方です。\n` +
          `・言い回しを言い換えるのではなく、【この2通目の形】の実物と同じ形で最初から書き直す。\n` +
          // 2026-12-16 W4（AIX_SECOND_DECLARE_SPLIT・既定 off）: 比べる形は1行目を宣言だけ・理由は次の行（作り直しの指示も形の注記と食い違わせない）
          (secondScene === "compare" && !pickupPushLabel && secondDeclareSplitOn()
            ? `・物件は建物名から書く（号室だけで呼ばない）。1行目は宣言だけ（「〜が特にオススメ出来るお部屋となります！！」）・理由は次の行に書き「かなりオススメ出来るお部屋となります！！」で結ぶ。\n`
            : `・物件は建物名から書く（号室だけで呼ばない）。理由は事実をつないで「かなりオススメ出来るお部屋となります！！」で結ぶ。\n`) +
          `出力は本文のみ。`,
        );
        const retryText = retry.ok && retry.text ? fixNamePlaceholderAddress(retry.text, resolvedCustomerName).text : "";
        const still = retryText ? styleHits(retryText) : hits;
        if (retryText && still.length < hits.length && !isNotACustomerReply(stripMetaNarration(retryText).text)
          && foreignRoomsInSecond(retryText, secondFirstForCheck).length === 0) {
          text = retryText;
        }
        if (still.length > 0) console.warn(JSON.stringify({ tag: "aix-template-generate:second-style-left", hits: still, head: (retryText || text).slice(0, 80) }));
      }
      // 2026-10-29 AIX_SECOND_APPEAL_JUDGE: ブレインが決めた訴求の数を超えて並べた時は1回だけ作り直す（本文は書き換えない・数が減った時だけ採る）
      if (secondJudge && overAppealCount(text, secondJudge)) {
        const before = countAppeals(text);
        console.warn(JSON.stringify({ tag: "aix-template-generate:second-appeal-count-retry", n: before, judged: secondJudge.count, head: text.slice(0, 80) }));
        const retry = await callClaude(
          userPrompt +
          `\n\n━━━━━━━━━━━━━━━━━━━━\n【🚨 作り直し（訴求を並べすぎた）】\n━━━━━━━━━━━━━━━━━━━━\n` +
          `前回の出力:\n${text}\n\n` +
          `ブレインの判断は「${secondJudge.first.text}」${secondJudge.count >= 3 && secondJudge.second && secondJudge.more?.length ? `と「${[secondJudge.second.text, ...secondJudge.more.map((m) => m.text)].join("」「")}」の${secondJudge.count}つ` : secondJudge.count === 2 && secondJudge.second ? `と「${secondJudge.second.text}」の2つ` : "の1つ"}を強く言う事。前回は ${before} 個の要素を並べている。\n` +
          `・判断の訴求だけを、理由を添えて強く言う。駅・築年・帖数・設備を足して並べない。締めは判断のまま。\n出力は本文のみ。`,
        );
        const retryText = retry.ok && retry.text ? fixNamePlaceholderAddress(retry.text, resolvedCustomerName).text : "";
        if (retryText && countAppeals(retryText) < before && !isNotACustomerReply(stripMetaNarration(retryText).text) && foreignRoomsInSecond(retryText, secondFirstForCheck).length === 0) text = retryText;
      }
      // 2026-12-16 W4（統括役の頼み・試験 w4-claude-16234b で物件名・号室が落ちた）: 形を変えるスイッチ（DECLARE_SPLIT・WISH_GAP_FIRST）が on の時だけ、
      //   1通目に出した物件の建物名が2通目に1つも無ければ1回だけ作り直す（本文は書き換えない・名前が入った時だけ採る）
      if ((secondDeclareSplitOn() || wishGapFirstOn()) && secondPropertyNameMissing(text, secondFirstForCheck)) {
        console.warn(JSON.stringify({ tag: "aix-template-generate:second-name-retry", head: text.slice(0, 80) }));
        const retry = await callClaude(
          userPrompt +
          `\n\n━━━━━━━━━━━━━━━━━━━━\n【🚨 作り直し（推す物件の名前が無い）】\n━━━━━━━━━━━━━━━━━━━━\n` +
          `前回の出力:\n${text}\n\n` +
          `${secondNameRetryLine(secondFirstForCheck)}\n・それ以外の形・中身は前回の出力のまま変えない。\n出力は本文のみ。`,
        );
        const retryText = retry.ok && retry.text ? fixNamePlaceholderAddress(retry.text, resolvedCustomerName).text : "";
        const ok = !!retryText && !secondPropertyNameMissing(retryText, secondFirstForCheck) && !isNotACustomerReply(stripMetaNarration(retryText).text) && foreignRoomsInSecond(retryText, secondFirstForCheck).length === 0;
        if (ok) text = retryText;
        console.log(JSON.stringify({ tag: "aix-template-generate:second-name-retry-result", adopted: ok }));
      }
    }

    // ── 見積書の直後の2通目の出口（2026-10-01）: 申込の誘い（決めた締めが申込でない時）・評する一文・総額の言い直し・号室だけの呼び方 ──
    //   当たれば1回だけ作り直す（本文は書き換えない）。線: scripts/audit-estimate-second.ts（365日・スタッフが書いた2通目 132通）で
    //   評する一文 0・号室だけ 0・総額の言い直し 3（2%）・申込 23（17%＝竹内さんの決まり「見積書の後は申込へではない」で入れた検査）
    if (isEstimateSecond) {
      const hits = findEstimateSecondProblems(text, { closing: estimateClosing, first: sentMessage });
      if (hits.length > 0) {
        console.warn(JSON.stringify({ tag: "aix-template-generate:estimate-second-retry", hits, head: text.slice(0, 80) }));
        const retry = await callClaude(
          userPrompt +
          `

━━━━━━━━━━━━━━━━━━━━
【🚨 作り直し（前回の出力はこの場面のスタッフの2通目の形ではない）】
━━━━━━━━━━━━━━━━━━━━
` +
          `前回の出力:
${text}

` +
          `この中の ${hits.map((h) => `「${h.match}」`).join("・")} は、この場面でスタッフが書かない文です` +
          `（${hits.map((h) => ({ apply: "申込の誘いは書かない", eval: "物件を評する・気持ちの文は書かない", amount: "金額は1通目の御見積書が正なので言い直さない", room: "号室だけで呼ばない" } as Record<string, string>)[h.key] ?? "").join("・")}）。
` +
          `・【この2通目の形】の実物と同じ形で最初から書き直す。出力は本文のみ。`,
        );
        const retryText = retry.ok && retry.text ? fixNamePlaceholderAddress(retry.text, resolvedCustomerName).text : "";
        const still = retryText ? findEstimateSecondProblems(retryText, { closing: estimateClosing, first: sentMessage }) : hits;
        if (retryText && still.length < hits.length && !isNotACustomerReply(stripMetaNarration(retryText).text)) text = retryText;
        if (still.length > 0) console.warn(JSON.stringify({ tag: "aix-template-generate:estimate-second-left", hits: still, head: (retryText || text).slice(0, 80) }));
      }
      // 2026-12-12 作業員R3（台帳 #120・竹内さん 12/12「推す点は1〜2点まで」・ESTIMATE_SECOND_APPEAL_COUNT 既定 off）: 物件オススメの2通目と同じ数の出口を見積書の2通目にも。
      //   上限＋1 を超えた時だけ1回作り直し、数が減った時だけ採る（本文は書き換えない）。数え方・上限は app/lib/estimate-second-appeal-count.ts
      try {
        const eac = await import("@/app/lib/estimate-second-appeal-count");
        const c0 = eac.estimateSecondAppealCountOn() ? eac.checkEstimateSecondAppealCount(text, sentMessage) : null;
        if (c0?.over) {
          console.warn(JSON.stringify({ tag: "aix-template-generate:estimate-second-appeal-count-retry", n: c0.n, limit: c0.limit, head: text.slice(0, 80) }));
          const retry = await callClaude(userPrompt + eac.estimateSecondAppealRetryNote(text, c0));
          const retryText = retry.ok && retry.text ? fixNamePlaceholderAddress(retry.text, resolvedCustomerName).text : "";
          if (retryText && eac.checkEstimateSecondAppealCount(retryText, sentMessage).n < c0.n && !isNotACustomerReply(stripMetaNarration(retryText).text)
            && findEstimateSecondProblems(retryText, { closing: estimateClosing, first: sentMessage }).length === 0) text = retryText;
        }
      } catch { /* 出口の確かめが落ちても本文はそのまま */ }
    }

    // ── 訴求フレーム違反の決定論ガード（生成後チェック＋1回だけ再生成）──────────
    // 「1件しか送っていないのに“これまでお送りした中でも”」「新着でないのに“募集に出ました”」は
    // 顧客からの信頼を最も損なう事実齟齬。プロンプト指示だけに委ねず出力を検査して弾く。
    // 判定材料は aix_usage_logs の事実のみ（LLM推論に依存しない）。
    // 検査は app/lib/recommendation-frame.ts（AIX ボタン本体と同じ物）
    let frameRetried = false;
    const violation = detectFrameViolation(text, recommendationScenario);
    if (violation && recommendationScenario) {
      frameRetried = true;
      console.warn(`[aix-template-generate] frame violation scenario=${recommendationScenario}: ${violation} → 再生成`);
      const retryPrompt =
        userPrompt +
        `\n\n━━━━━━━━━━━━━━━━━━━━\n【🚨 再生成指示（前回の出力が訴求シナリオに違反）】\n━━━━━━━━━━━━━━━━━━━━\n` +
        `前回の生成文は「${violation}」を含んでおり、この会話の事実と異なります。\n` +
        `訴求シナリオ「${RECOMMENDATION_SCENARIO_LABELS[recommendationScenario]}」の冒頭フレームを厳守し、該当表現を一切使わずに書き直してください。\n` +
        `禁止表現: ${RECOMMENDATION_FORBIDDEN_OPENINGS[recommendationScenario].map((p) => `「${p}」`).join(" / ")}\n` +
        `出力は本文のみ。`;
      const retry = await callClaude(retryPrompt);
      if (retry.ok && retry.text) {
        const retryText = fixNamePlaceholderAddress(retry.text, resolvedCustomerName).text;
        // 再生成が違反を解消していれば採用。まだ違反していれば初回結果を維持する
        if (!detectFrameViolation(retryText, recommendationScenario)) text = retryText;
        else console.warn("[aix-template-generate] frame violation 再生成後も未解消 — 初回結果を返却");
      }
    }

    // ── 2026-10-22 竹内さんの決定（4f027a6b・721d5cf3・55575458）: AIX のブレイン（実行の指揮官）──────────────────────
    //   統括の判断の束（材料の中）・このボタン×ピッカーの意味・推す物件・締めの向き・資料の事実を読み、下書きの組み立てを決め（設計図）、
    //   要る時だけ実行役（flash・伏せた材料）が部品を書く。確かめで悪くなれば下書きのまま。
    //   置き場所: 書く役の作り直し（別の物件・言い回し・見積・訴求フレーム）の後＝下書きは今まで通りの文。この後は決まった掃除と2通目の確かめだけ。
    //   AIX_BRAIN のボタンごとの切替（既定＝内覧日調整だけ＝ここは既定で通らない・on か名前で入る）。物件オススメ・物件ピックアップの後の文だけ（試験 aixbrain1: 見積書の2通目は変わらず費用だけ増えた）
    if (aixBrainEnabledFor(actionType ?? "") && (actionType === "property_recommendation" || actionType === "property_send")) {
      try {
        const { runAixBrain } = await import("@/app/lib/aix-brain-server");
        const { aixMeaningForGenerator } = await import("@/app/lib/aix-catalog");
        const pickerV = (typeof pickupType === "string" && pickupType) ? pickupType : null;
        const meaning = aixMeaningForGenerator(actionType, pickerV, { maxExemplars: 0 }).split("\n").filter((l) => !/^竹内さんのお手本|^竹内さんの文の型/.test(l)).join("\n");
        const decided: string[] = [];
        if (secondPropertyLabel) decided.push(`推す物件: ${secondPropertyLabel}`);
        if (recCta) decided.push(`締めの向き: ${recCta.kind === "viewing" ? "内覧へ（お気に召されましたらご都合よろしいお日にちにお部屋ご案内）" : recCta.kind === "apply" ? "申込へ（お気に召されましたらお申込しお部屋抑え）" : "ご査収だけ（誘いを足さない）"}（${recCta.reason}）`);
        if (secondViewable.line) decided.push(`現況の一文: ${secondViewable.line}`);
        if (firstDeclaresNew) decided.push("1通目で新着を伝え済み");
        const material = [
          sentMessage ? `【直前に送った1通目（AIX）】\n${sentMessage}` : "",
          secondMaterialNote ? `【推す物件の資料の事実】\n${secondMaterialNote}` : "",
          secondMaterials?.note ? `【2通目の材料（依頼・約束・確認の結果・統括の判断）】\n${secondMaterials.note.slice(0, 2500)}` : "",
        ].filter(Boolean).join("\n\n");
        const callName = resolvedCustomerName ? String(resolvedCustomerName).replace(/(?:さん|様)$/, "") : null;
        const r = await runAixBrain({
          aixType: actionType, picker: pickerV, kind: sentMessage ? "second" : "first", callName,
          staffInputs: secondPropertyLabel ? [["推す物件", secondPropertyLabel]] : [],
          material, recent: Array.isArray(recentMessages) ? recentMessages : [], meaning, decided, draft: text,
          closeKind: recCta?.kind === "viewing" ? "viewing" : recCta?.kind === "apply" ? "apply" : null,
        }, {
          conversationId: conversationId ?? null,
          mustClaude: aixRequestMustUseClaude({ action: actionType, check_pattern: typeof lastAixCheckPattern === "string" ? lastAixCheckPattern : null }) || secondMaterials?.route === "pin",
          names: [customerName ?? null],
          tag: "aix-template-generate",
          // 2通目の AI くさい言い回し（second-message-style）が下書きに無いのに出たら下書き（上の作り直しをもう一度呼ばない）
          extraCheck: (t) => findAiPhrases(t).map((h) => `AI の言い回し:${h.key}`),
        });
        text = r.text;
      } catch (e) {
        console.warn("[aix-template-generate] aix-brain skipped:", e instanceof Error ? e.message : String(e));
      }
    }

    // ── 出口の掃除（2026-09-18 竹内「テンプレートよくわからん文生成される」）──────────────
    // 返信生成（generate-reply）と AIX 本体（aix/action）には、竹内さんとの積み重ねで作った出口の決定論が
    // 通っているのに、**テンプレート生成には1つも通っていなかった**（入口だけ直しても生成後の癖が残る）。
    // 本番検証で出た実例と実データ（365日・スタッフ実送信）:
    //   ・「お待たせ致しました」… greeting.ts で**禁止語**として全廃済み（返信では stripWaited で除去・
    //      final-check で block）なのに、テンプレートでは素通りして出ていた
    //   ・「前回お送りしたお部屋と重複しないよう」… 実送信 0件
    //   ・「ぜひ見比べてご検討ください」… 「見比べ」実送信 1件
    // 既にある純関数をここにも配る（設計知見「同じ判定は同じ関数・入口は1つ」）。
    {
      // 2026-09-20 竹内（差分調査・「結果を届ける AIX では許す」）:
      //   この語は**場面によって正誤が正反対**だった。実測（60日・生成と実送信が両方ある1,805件）で
      //   スタッフがどうしたかを経路別に数えると、見積書送る 残21/消0/**足16**・物件確認した（申込あり）
      //   残0/消0/**足7**・物件ピックアップ 残66/消6/足6 に対し、内覧日調整は 残1/**消14**/足0。
      //   ＝「待たせた作業の結果を届ける」場面では正しい文で、無条件に消すと**スタッフが手で足し直す**。
      //   判定は waited-scope.isWaitedAllowed に一本化（AIX 本体・テスト・監査が同じ物を見る）。
      // 2026-09-27 竹内さん決定で上書き: AIX でも「お待たせ致しました」は使わない → 許す一覧は空で、ここは常に落とす。
      // 2026-10-06 竹内さん決定で上書き: 「お待たせ致しました は前の文から3時間以上経過したとき。AIXからの文にでるだけ」
      //   → 会話の前の発言から3時間以上たっていれば残す（waited-scope.isWaitedAllowedForAix）。3時間未満は今まで通り落とす
      if (!isWaitedAllowedForAix(actionType, lastExchangeAt(recentMessages ?? []), Date.now())) {
        const waited = stripWaited(text);
        if (waited.removed > 0) {
          console.log(JSON.stringify({ tag: "aix-template-generate:strip-waited", actionType, removed: waited.removed }));
          text = waited.text;
        }
      }
      // 2026-10-06 ⑫ 竹内「名前間違えているの絶対にいれない」: 呼びかけの名前が呼び名・会話・表示名に無い時は呼び名に直す（call-name-guard・返信と同じ出口）
      {
        const g = enforceCallName(text, resolvedCustomerName, (recentMessages ?? []).map((m) => m.text ?? ""), [customerName]);
        if (g.replaced.length) {
          console.log(JSON.stringify({ tag: "aix-template-generate:call-name-fixed", actionType, replaced: g.replaced }));
          text = g.text;
        }
      }
      // 2026-09-20 竹内「実際の成約データや直近の文のようになっているか確認」:
      //   YUMA の検証で「**夜分に失礼いたします！！**」「**承知いたしました！！**」が出た。どちらも禁止語で、
      //   返信生成・AIX 本体（aix/action の finalize）には normalizeBannedPhrasing が通っているのに、
      //   **テンプレート生成には配られていなかった**（設計知見「出口の決定論も同じ関数で全経路に配る」）。
      //   中身: 夜間挨拶の除去／承知→かしこまりました／約束の「すぐに」除去／単独の承りました／挨拶の重複。
      //   2通目はお客様への返信なので夜間挨拶は残さない（keepNightGreeting: false）。
      // ── 2026-09-20 竹内「生成される文に抜けやエラーがないかも合わせて確認」──────────────
      //   16通の検証で **AI の思考過程がそのまま**出た:
      //   「今回1番手申込中（203号室）で…2通目は、営業ではなく**申込・審査状況への配慮**を優先すべき場面です。
      //     今回のブリッジ文（…」
      //   竹内さんの絶対ルール「AI の作業メモは下書き欄に絶対入れない」に反する。
      //   返信生成（applySurfaceFixes）と AIX 本体（finalize）には isNotACustomerReply / stripMetaNarration が
      //   通っているのに、**テンプレート生成には配られていなかった**（normalizeBannedPhrasing と同じ漏れ）。
      {
        const meta = stripMetaNarration(text);
        if (meta.removed.length > 0) {
          console.log(JSON.stringify({ tag: "aix-template-generate:meta-narration-removed", actionType, removed: meta.removed.map((r) => r.slice(0, 60)) }));
          text = meta.text;
        }
        // LINE はマークダウンを解釈しない（プロンプトでも禁止しているが守られない時がある）
        const noBold = text.replace(/\*\*/g, "");
        if (noBold !== text) {
          console.log(JSON.stringify({ tag: "aix-template-generate:markdown-stripped", actionType }));
          text = noBold;
        }
        // 全部が作業メモだった時は**本文として返さない**（画面のエラー表示に出す＝入力欄には入れない）
        if (!text.trim() || isNotACustomerReply(text)) {
          console.error(JSON.stringify({ tag: "aix-template-generate:not-a-reply", actionType, head: text.slice(0, 80) }));
          return NextResponse.json({
            ok: false,
            error: `お客様への返信になっていません（送信欄には入れていません）。もう一度生成してください。\n${text.trim().slice(0, 200)}`,
          }, { status: 200 });
        }
      }
      {
        const banned = normalizeBannedPhrasing(text, { keepNightGreeting: false });
        // 2026-10-07（ゆなまる「2025年5月築の新築」）: 当たりの条件に newBuild を足す。kurai・emoji も条件に無く本文へ戻していなかった（validate-reply の 10/01 と同じ漏れ）
        if (banned.night || banned.shochi || banned.hasty || banned.uketamawari || banned.greetDup || banned.kurai || banned.emoji || banned.newBuild) {
          console.log(JSON.stringify({
            tag: "aix-template-generate:banned-phrasing-fixed", actionType,
            night: banned.night, shochi: banned.shochi, hasty: banned.hasty,
            uketamawari: banned.uketamawari, greetDup: banned.greetDup, kurai: banned.kurai, emoji: banned.emoji, newBuild: banned.newBuild,
          }));
          text = banned.text;
        }
      }
      // 「複数の物件について」等、物件名を並べた直後の数のまとめ語（a🤫 事例）
      const vague = stripVagueQuantifier(text);
      if (vague.removed.length > 0) {
        console.log(JSON.stringify({ tag: "aix-template-generate:vague-quantifier", removed: vague.removed }));
        text = vague.text;
      }
      // ピックアップの宣言行に物件名を入れない（✩ さん事例）。物件を送る系の文だけが対象
      if (actionType === "property_send" || actionType === "property_recommendation") {
        const convNames = extractPropertyLabels(
          (Array.isArray(recentMessages) ? recentMessages : [])
            .filter((m) => m.sender === "staff").map((m) => m.text ?? "").join("\n"),
        );
        const picked = stripPropertyNameFromPickupLine(text, convNames);
        if (picked.removed.length > 0) {
          console.log(JSON.stringify({ tag: "aix-template-generate:pickup-line", removed: picked.removed }));
          text = picked.text;
        }
        const echoPolished = polishConditionEcho(text, { includeReports: true });
        if (echoPolished.applied.length) text = echoPolished.text;
      }
      // こちらが確かめていない選び方の主張（「重複しないよう選定しております」＝実送信0件・
      //   スタッフが書くのは逆の「重複しますが」9件だけ）
      const claim = stripUnfoundedSelectionClaim(text);
      if (claim.removed.length > 0) {
        console.log(JSON.stringify({ tag: "aix-template-generate:selection-claim", removed: claim.removed }));
        text = claim.text;
      }
      // 根拠のないお礼の行（直近のお客様の発言に紐づかないお礼）
      const thanks = stripRepeatedThanksLines(text);
      if (thanks.removed > 0) {
        console.log(JSON.stringify({ tag: "aix-template-generate:repeated-thanks", removed: thanks.removed }));
        text = thanks.text;
      }
    }

    // 2026-09-18 竹内（𝒮 さん事例）「状況に合わせて、物件申込誘導するのと、物件1件しか送っていない場合は
    //   お送りさせて頂いたお部屋の中でもの部分はいれない」:
    //   ①送った物件が1件以下なら比較の言い方を落とす（実データ179件すべて2件以上送っている時だけ）
    //   ②まだ内覧できないお部屋（退去予定・解禁日が明日以降）は内覧誘導ではなく申込誘導（実データ 34 vs 9）
    {
      // 生成後の本文に退去予定が書かれている場合もあるため、本文も材料に入れて状況を取り直す
      const exitState = resolvePropertySendState({
        brainMeta,
        recentMessages: Array.isArray(recentMessages) ? recentMessages as Array<{ sender?: string | null; text?: string | null }> : [],
        extraText: text,
        fallbackSentCount: priorSentPropertyCount,
      });
      // 見積書の直後の2通目は締めを estimate-second-message が決める（ブレインの「まだ内覧できない」は会話全体の判断で、見積書のお部屋の事とは限らない＝内覧の誘いを申込に替えない）
      const closing = isEstimateSecond ? { text, applied: [] as string[] } : fixRecommendClosing(text, {
        sentPropertyCount: exitState.sentPropertyCount,
        notViewable: exitState.notViewable,
        // 2026-10-06 竹内（R）: 束が無い・束から1時間超で、比較の場面でない時は「お送りさせて頂きましたお部屋の中でも」を外す（確かな時だけ）
        compareAllowed: actionType === "property_recommendation" ? compareFrameExitAllowed(recommendationScenario, propertySendFacts.hoursSinceLastBundle, bundleFacts.manualImagesAfterBundle ?? true) : null,
      });
      if (closing.applied.length > 0) {
        console.log(JSON.stringify({ tag: "aix-template-generate:recommend-closing", applied: closing.applied, state: describePropertySendState(exitState) }));
        text = closing.text;
      }
      // 2026-10-06 竹内（見木さん）: 前の物件のやり取りから3時間超なら「先ほど／先程」で前の物件を指さない（比べるだけの行は外す・語は「以前」に）
      {
        const rr = fixRecentReference(text, recencyLast);
        if (rr.applied.length > 0) { console.log(JSON.stringify({ tag: "aix-template-generate:recent-reference", applied: rr.applied, hours: recencyLast ? Math.round(recencyLast.hours) : null })); text = rr.text; }
      }
      // 2026-09-30: 締めを刺さり具合の3つに揃える（1通目が既に同じ締めなら重ねない＝何もしない）。
      //   消すのは「定型だけの最後の段落」だけ・無ければ足す（recommend-cta.ts）
      // 2026-10-01: 退去予定の一文の字を決まった形に戻す・同じ行に続けて書いた締めの文を次の段落に分ける（1通目と同じ関数・文は消さない）
      if (isRecSecond) {
        const tidy = tidyVacatingAndClosing(text, secondViewable);
        if (tidy.applied.length > 0) { console.log(JSON.stringify({ tag: "aix-template-generate:second-vacating-tidy", applied: tidy.applied })); text = tidy.text; }
      }
      // 2026-10-01 竹内さん了承(a): 1通目が同じ締めでも2通目に締めを付ける（実送信: 1通目に締め20組→2通目にも締め17・同じ種類10）
      if (recCta) {
        // 2026-10-23（recommend-second-appeal）: 誘導＋ご査収の形では、先に最後のご査収の行を外してから締めを揃え、誘導の次の行にご査収を戻す
        const strip = secondAppeal && recCta.kind !== "receipt" ? text.replace(/\n+お手隙の際に(?:ごゆっくり)?(?:ご査収|ご確認|ご検討)(?:ください|下さい)[^\n]{0,6}\s*$/, "") : text;
        // 建築中（skip）の時は締めを揃えない＝外したご査収の行も戻す（外したまま誘導も付かず、締めの無い文になっていた）
        const cta0 = setRecommendClosing(strip, recCta.kind);
        const cta = cta0.applied.some((a) => a.startsWith("skip:")) ? { text, applied: cta0.applied } : cta0;
        if (cta.applied.length > 0 || cta.text !== text) {
          console.log(JSON.stringify({ tag: "aix-template-generate:recommend-cta-closing", kind: recCta.kind, applied: cta.applied }));
          text = cta.text;
        }
        if (secondAppeal && recCta.kind !== "receipt") {
          const rc = appendReceiptAfterCta(text);
          if (rc.applied) { console.log(JSON.stringify({ tag: "aix-template-generate:second-receipt-after-cta", applied: rc.applied })); text = rc.text; }
        }
      }
      // 2026-10-23（recommend-second-appeal）: 1通目に家賃管理費込の合計があり2通目に家賃が無い時、オススメの文に「家賃管理費込◯円」を足す（1通目の字のまま）
      if (secondAppeal && !pickupPushLabel) {
        const rt = ensureRentTotalInRecommend(text, rentTotalOfFirst(sentMessage));
        if (rt.applied) { console.log(JSON.stringify({ tag: "aix-template-generate:second-rent-total-added" })); text = rt.text; }
      }
    }

    console.log(
      `[aix-template-generate] action=${actionType || actionCategory || "-"}` +
      ` rag_wp=${winningSection ? "hit" : "miss"} rag_kn=${knowledgeSection ? "hit" : "miss"}` +
      ` rag_ex=${examplesSection ? "hit" : "miss"} phrases=${phraseList.length}` +
      ` principles=${topPrinciples.length} loss=${lossPatterns.length} dbRules=${dbRulesGeneric ? "ok" : "none"} dbRulesAction=${dbRulesAction ? "ok" : "none"}` +
      ` ${describeBrainStrategyNote(brainMeta, { fresh: !isStaleMeta })} brainAction=${brainMeta?.action || "-"} ragQueryLen=${ragQueryLength}` +
      ` actionBucket=${actionBucketCategory ? `${actionBucketCategory}:${actionBucketRows.length}` : "-"}` +
      ` aix_ex=${unifiedAixExCount} unified_ex=${unifiedExCount} aixVec=${aixVecHitCount} starSeed=${aixStarSeedCount}` +
      ` knUsedIds=${knowledgeUsedIds.length}` +
      ` scenario=${recommendationScenario ?? "-"} pickup=${pickupType ?? "-"}` +
      ` checkPat=${effectiveCheckPattern ?? "-"}${checkIsStale ? "(stale)" : ""}` +
      ` sentProps=${sentPropertyLogCount} priorProps=${priorSentPropertyCount}(bulk=${priorBulkSendCount},single=${priorSingleSendCount})${currentSendAlreadyLogged ? "(self-excluded)" : ""}` +
      ` state=${describePropertySendState(recommendState)}` +
      ` lastSendH=${hoursSinceLastSend === null ? "-" : Math.round(hoursSinceLastSend)} compareOk=${recommendationScenario ? recommendationScenario === "compare" : "-"} bundleH=${propertySendFacts.hoursSinceLastBundle == null ? "-" : propertySendFacts.hoursSinceLastBundle.toFixed(1)} inBundle=${propertySendFacts.starInLastBundle ?? "-"} frameRetry=${frameRetried ? "on" : "off"}` +
      ` signal=${brainMeta?.purchase_signal_level ?? "-"} stance=${brainMeta?.engagement_stance ?? "-"} ctaOverride=${signalCtaOverride ? "on" : "off"}` +
      ` name=${resolvedCustomerName ? "ok" : "none"} namePassed=${customerName ? "yes" : "no"} namePlaceholderFix=${nameFix.fixed ? "on" : "off"}`,
    );

    // M1: ナレッジ使用テレメトリ（レスポンス返却後に fire-and-forget — 生成成功時のみカウント）
    // 2026-09-27 竹内: テスト用の会話（YUMA）はナレッジの使用回数に入れない
    if (!isTestConversation(conversationId as string | undefined)) incrementKnowledgeUsage(knowledgeUsedIds);

    // 2026-09-18 竹内「テンプレートよくわからん文生成される」:
    //   テンプレート生成は **aix_generate_log に1行も残していなかった**（AIX 本体 aix/action は残している）。
    //   そのため「何が生成されたか」を後から追えず、週次の学習も原因の調査もできなかった
    //   （設計知見「未対応の分岐は静かにデータを消す — その形が DB に何件あるかで見つける」）。
    //   status は 'generated' にして、既存の used/discarded の集計（aix-weekly-learning・morning-report）を汚さない。
    //   材料（ブレインの鮮度・訴求シナリオ・物件の状況）も残して、後から原因を1行で追えるようにする。
    if (conversationId) {
      after(async () => {
        try {
          await supabase.from("aix_generate_log").insert({
            action_type: actionType ?? actionCategory ?? null,
            conversation_id: conversationId,
            status: "generated",
            generated_text: text.slice(0, 2000),
            conditions_snapshot: {
              source: "aix-template-generate",
              ...snapWithWriterMarks({}, wmStoreT), // #1074
              // 2026-11-15 作業員K: 訴求の記録（appeal-record.ts・APPEAL_RECORD=shadow の時だけ・文と判断は変えない）。竹内さんの送った文と同じ欄で比べる（scripts/audit-appeal-record.ts）
              ...(appealRecordMode() === "shadow" ? { appeal_record: appealRecordFromText(text, { surface: "aix_second", writer: "ai", feeling: (() => { const fr = ((brainMeta as Record<string, unknown> | null)?.feeling_conductor as { read?: { state?: string | null; hesitation?: string | null; strength?: number | null } } | undefined)?.read; return fr?.state ? { main: fr.state, sub: fr.hesitation ?? null, strength: fr.strength ?? null } : null; })() }) } : {}),
              // 2026-11-15 作業員K: 訴求の計画を読む側の1つ目（締め・APPEAL_PLAN_READ=on の時だけ・文と判断は変えない）。締めの判断（recommend-cta）から作った計画の強さ・狙う返事と、書けた文の強さ・狙う返事が同じかを残す
              //   読む側の2つ目（2通目の判断）: ブレインの訴求の判断（second-appeal-judge）があれば、推す点（first・second の文から読んだ話題）と締めを計画に入れ、書けた文の点と比べる
              ...(appealPlanReadOn() && (recCta || secondJudge) ? (() => {
                const chosen = secondJudge ? appealPointsOf(`${secondJudge.first.text}\n${secondJudge.second?.text ?? ""}`) : [];
                const plan = buildAppealPlan({ surface: "aix_second", nowIso: new Date().toISOString(), cta: secondJudge ? { kind: secondJudge.closing } : recCta, chosen, candidates: appealPlanFactCands, wants: appealPlanWants });
                const c = comparePlanToText(plan, appealRecordFromText(text, { surface: "aix_second", writer: "ai" }));
                return { appeal_plan_check: { from: secondJudge ? "second_appeal_judge" : "recommend_cta", candidates: plan.candidates.map((x) => x.topic), want_hit: `${plan.fit.wantHit}/${plan.fit.wantTotal}`, plan_points: plan.points, plan_strength: plan.strength, plan_aim: plan.aim, strength_same: c.strengthSame, aim_same: c.aimSame, points_overlap: plan.points.length ? Math.round(c.pointsOverlap * 100) / 100 : null, missing_points: c.missingPoints } };
              })() : {}),
              brain: describeBrainStrategyNote(brainMeta, { fresh: !isStaleMeta }),
              brain_action: brainMeta?.action ?? null,
              // 2026-10-15 2通目の型（希望とのずれ・相場の好条件）を渡したか（数える用・recommend-second-wish-gap.ts）
              wish_gap: secondWishGapNote ? (/最寄り駅/.test(secondWishGapNote) ? "station" : /外れますが/.test(secondWishGapNote) ? "area" : "market") : null,
              scenario: recommendationScenario ?? null,
              pickup_type: pickupType ?? null,
              property_state: describePropertySendState(recommendState),
              action_category: actionCategory ?? null,
              conversation_state: conversationState ?? null,
              // 2026-11-05 この番の組み立て（two-message-plan・既定 on・TWO_MESSAGE_PLAN=off の時は無し）
              ...(twoMsgPlan ? { two_message_plan: planDigest(twoMsgPlan), two_message_note: twoMsgNote ? true : false } : {}),
            },
          });
        } catch (e) {
          console.error("[aix-template-generate] aix_generate_log insert failed:", e);
        }
      });
    }

    // 物件オススメの直後の2通目: 絵文字が1つも無ければ最後の「！！」の直前に 😊（実送信で絵文字なしは 11%・位置は文末が 86%。足すだけ）
    // 2026-10-01: 資料から退去予定と分かっていて、1通目も2通目も退去予定に触れていない → 決まった一文を締めの直前に入れる（足すだけ・1通目と同じ関数）
    if (isRecSecond && secondViewable.source !== "sent_image" && (pickupPushLabel || !mentionsVacating(sentMessage))) {
      const vl = ensureVacatingLine(text, secondViewable);
      if (vl.added) { console.log(JSON.stringify({ tag: "aix-template-generate:second-vacating-line-added", line: secondViewable.line })); text = vl.text; }
    }
    if (isRecSecond) {
      // 「YUMAさんかなりオススメ出来る」→「YUMAさんにかなりオススメ出来る」（実送信 814 対 3）
      const ni = fixMissingNi(text);
      if (ni.fixed > 0) { console.log(JSON.stringify({ tag: "aix-template-generate:second-ni-fixed", fixed: ni.fixed })); text = ni.text; }
      // 2026-10-01 竹内「上の『浅く・』を直す」（YUMA の2通目「築年数浅く・バス・トイレ別」）: 「〜く・」→「〜く、」（1通目と同じ関数・語は消さない）
      const fa = fixAdjectiveNakaguro(text);
      if (fa.changed > 0) { console.log(JSON.stringify({ tag: "aix-template-generate:second-adj-nakaguro", changed: fa.changed })); text = fa.text; }
    }
    if (isRecSecond && !noEmoji) {
      const em = ensureOneEmoji(text);
      if (em.added) { console.log(JSON.stringify({ tag: "aix-template-generate:second-emoji-added" })); text = em.text; }
    }
    // 見積書の直後の2通目: 決めた締めの文が無ければ足す（足すだけ・消さない）
    if (isEstimateSecond) {
      const ec = ensureEstimateClosing(text, estimateClosing);
      if (ec.added) { console.log(JSON.stringify({ tag: "aix-template-generate:estimate-closing-added", closing: estimateClosing })); text = ec.text; }
      if (estimateOwner.correction || estimateOwner.otherAgent) {
        const ow = applyEstimateOwnerLines(text, estimateOwner);
        if (ow.added.length) { console.log(JSON.stringify({ tag: "aix-template-generate:estimate-owner-1021", added: ow.added })); text = ow.text; }
      }
    }
    // 2026-10-01 竹内「同じ絵文字を2重で使っているが実際していない。もう一つの絵文字を使うか省いている」:
    //   文末の同じ絵文字の2回目以降は、誘導の締めなら外し・他は 😌／😊 の未使用の方に替える（実送信で同じ絵文字だけは 4.0%・emoji-repeat.ts）
    // 2026-10-02 竹内「お客様って言葉使わない」: 相手を指す「お客様」を〇〇さん／呼ばない形に（okyaku-address.ts・人の実送信で変わるのは相手を指す5通だけ）
    {
      const ok1 = fixSecondPersonOkyaku(text, null);
      if (ok1.changes.length) { console.log(JSON.stringify({ tag: "aix-template-generate:okyaku", changes: ok1.changes })); text = ok1.text; }
    }
    if (!noEmoji) {
      const dr = dedupeRepeatedEmoji(text);
      if (dr.changes.length) { console.log(JSON.stringify({ tag: "aix-template-generate:emoji-repeat-fixed", changes: dr.changes })); text = dr.text; }
    }
    // 2026-09-22 竹内: 今日すでにこちらが送っていれば、冒頭の「お世話になっております」を落とす（AIX 本体の finalize と同じ関数）
    // 2026-11-21 作業員L（確認事項 a56a67ab「続きの番は省く」）: 会話の続きの番は、2通目がその日最初の会話文でも挨拶を付けない（付いていれば外す）
    const contSkip2 = aixContinuationSkip((recentMessages ?? []) as Array<{ sender?: string; text?: string | null; createdAt?: string | null; rawCreatedAt?: string | null }>);
    if (greetSentToday || contSkip2) {
      const daily = applyDailyGreeting(text, { staffSentToday: true, greetingPhrase: "", name: "", joinNameLine: aixTakeuchiFormOn() });
      if (daily.action === "removed") {
        console.log(JSON.stringify({ tag: "aix-template-generate:daily-greeting-removed", actionType, conversationId }));
        text = daily.text;
      }
    } else if (secondTalkedToday === false && dailyGreetingRequired()) {
      // 2026-10-08 竹内さん「今日初めての連絡なら『お世話になっております』を付ける」: 2通目（🌟カード・【】見積の本体の後）が今日はじめての会話文なら必ず付ける
      //   （足すだけ・既に挨拶がある時と🌟・【で始まる時は触らない＝applyDailyGreeting）。戻す: GREETING_DAILY_REQUIRED=off
      const daily = applyDailyGreeting(text, { staffSentToday: false, greetingPhrase: "お世話になっております！！", name: resolvedCustomerName ? `${String(resolvedCustomerName).replace(/さん$/, "")}さん` : "", joinNameLine: aixTakeuchiFormOn() });
      if (daily.action === "added") {
        console.log(JSON.stringify({ tag: "aix-template-generate:daily-greeting-added", actionType, conversationId }));
        text = daily.text;
      }
    }
    // 2026-10-08 竹内「（『〇〇さん』だけの行を次の本文につなぐ出口は）それで大丈夫」: AIX 本体（aix/action の finalize）と同じく、テンプレートの文にも統一して当てる
    //   （消す文字は無い・🌟【・※ 等で始まる行はつながない・daily-greeting.joinNameOnlyLine）。戻すのは AIX_TAKEUCHI_FORM=off
    if (aixTakeuchiFormOn()) {
      const joined = joinNameOnlyLine(text);
      if (joined !== text) { console.log(JSON.stringify({ tag: "aix-template-generate:name-line-joined", actionType })); text = joined; }
    }
    // 2026-10-15 竹内悠馬（KAORI さん）: 希望とのずれは書き出しの1行（「最寄り駅◯◯駅となりますがこちらのお部屋如何でしょうか！！」）に置く（決定論・recommend-second-wish-gap.ts）
    if (secondWishGap) {
      const wg = ensureWishGapOpening(text, secondWishGap);
      if (wg.applied) { console.log(JSON.stringify({ tag: "aix-template-generate:wish-gap-opening", applied: wg.applied, kind: secondWishGap.kind })); text = wg.text; }
    }
    // 2026-12-09 作業員L2（台帳 #796・竹内さんが AIX の提案 87e7dba6 を採用）: ブレインの狙い（地図の駅 → 逆算の この先）から、締めの行の前に内覧か申込への一言を1つだけ足す。
    //   この会話で前に送った2通目に同じ誘いがあった時だけ（竹内さん本人の文で分かれ目はそこ・aix-aim-nudge.ts の上の注）。既定 off（AIX_BRAIN_AIM_NUDGE・段の表）
    try {
      const nudge = await import("@/app/lib/aix-aim-nudge");
      // 数えた範囲（竹内さん本人の AIX の2通目 122通）の外の型（見積書・聞き取り・申込の案内・集合場所）は添えない（12/09・見積書の2通目は申込の誘いが多い＝別に数える）
      if (nudge.aixBrainAimNudgeOn() && !nudge.AIM_NUDGE_SKIP_ACTIONS.has(String(actionType ?? ""))) {
        const ar = (brainMeta as { apply_route?: { node?: string | null; branch?: string | null } } | null)?.apply_route ?? null;
        const msgs = (recentMessages ?? []) as Array<{ sender: string; text: string; isAix?: boolean; rawCreatedAt?: string }>;
        let i = msgs.length - 1;
        while (i >= 0 && msgs[i].sender !== "customer") i--;
        const turn: string[] = [];
        while (i >= 0 && msgs[i].sender === "customer") { turn.unshift(msgs[i].text ?? ""); i--; }
        // 前の2通目の後の手打ちの誘い（30分以内・間にお客様の発言なし）も前の誘いに数える（12/09 読み直し）
        const prevInvite = nudge.prevSecondInviteFromMessages(msgs.map((m) => ({ sender: m.sender, text: m.text, isAix: m.isAix, atMs: m.rawCreatedAt ? Date.parse(m.rawCreatedAt) : null })), { excludeText: sentMessage ?? null });
        // 初めての2通目の府外の外し（内覧の対象外の地域・尼崎と三ノ宮は除く）。送る文と、この AIX で送る通から読む
        const outOfArea = (await import("@/app/lib/company-facts")).outOfAreaInTexts([text, sentMessage ?? null]);
        const r = nudge.applyAimNudge({ node: ar?.node ?? null, branch: ar?.branch ?? null, customerTurnText: turn.join("\n"), body: text, prevInvite, nowMs: Date.now(), outOfArea });
        console.log(JSON.stringify({ tag: "aix-template-generate:aim-nudge", actionType, added: r.added, reason: r.reason, node: ar?.node ?? null }));
        if (r.added) text = r.text;
      }
    } catch (e) { console.warn("[aix-template-generate] aim-nudge failed:", e instanceof Error ? e.message : e); }
    // 2026-09-20 竹内「生成される文が長すぎる」: 長さを**記録する**（切らない）。
    //   出口で切ると文の途中で終わって壊れるので、ここでは測ってログに残すだけ。
    //   指示（buildLengthNote）が効いているかを後から scripts/audit-template-length.ts で追える。
    {
      const lc = checkLength(text, actionType);
      if (!lc.ok) {
        console.warn(JSON.stringify({ tag: "aix-template-generate:too-long", actionType, len: lc.len, lines: lc.lines, over: lc.over }));
      } else {
        console.log(JSON.stringify({ tag: "aix-template-generate:length", actionType, len: lc.len, lines: lc.lines }));
      }
    }

    // 2026-10-02 竹内さん「分割もクレジットカードの手数料いれる」: 2通目の文も手数料の一文を足す（足すだけ・company-fact-guard.ensureCardFeeLine）
    {
      const feeFix = ensureCardFeeLine(text, (recentMessages ?? []).filter((m) => m.sender === "customer").slice(-3).map((m) => m.text ?? ""));
      if (feeFix.added) { text = feeFix.text; console.log(JSON.stringify({ tag: "aix-template-generate:card-fee-added", actionType })); }
    }
    // 2026-10-20 2通目の出口の確かめ（材料を渡した時だけ）: ご査収は送った時だけ・送った物の種類の言い方・見積書 N件→N件の名前。触れていない質問・費用の種類は当たりだけ返す
    if (secondMaterials) {
      try {
        const fc = applySecondFinalChecks(text, { sent: secondMaterials.sent, asks: secondMaterials.asks, firstMessage: sentMessage, costKind: secondMaterials.costKind });
        if (fc.applied.length || fc.warnings.length) console.log(JSON.stringify({ tag: "aix-template-generate:second-final-checks", actionType, applied: fc.applied, warnings: fc.warnings }));
        return NextResponse.json({ ok: true, text: fc.text, materialWarnings: fc.warnings });
      } catch (e) { console.warn("[aix-template-generate] second-final-checks failed:", e instanceof Error ? e.message : e); }
    }
    return NextResponse.json({ ok: true, text });
  } catch (err) {
    const message = err instanceof Error ? err.message : "AI生成エラー";
    console.error("[aix-template-generate] error:", err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
