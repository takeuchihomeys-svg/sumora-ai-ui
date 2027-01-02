// scripts/check-improve-flow.ts — 改善を回す流れの詰まりの点検（事実を集めて scripts/lib/improve-flow-bottlenecks.ts で判定・LLM なし・軽い読みだけ＝昼も可）
//
// 2026-12-23 統括役（竹内さんの決め KB 9e0ef8e5）: 毎朝の自己改善（scripts/self-improve.ts の「芯: 改善の流れの詰まり」）と 3時間ごとの見回りから呼ぶ。
//   読む物: quality_daily（watch:rollout・core:off_backlog）・rollout_overrides・exam_runs（名前と時刻だけ）・line_watch_turns（YUMA の会話の数だけ）・
//           手元の試験の列（results/*.json の名前・係の鍵・conductor.log の末尾）・名簿 app/lib/switch-stage.ts の文字・朝の報告の置き場の名前と時刻・
//           owner_questions（未回答の時刻と dedupe_key）・work_log の waiting_owner の数・owner_pointers と設計知見の決定の数（頭の数だけ）・晩の口の控え・
//           晩の費用0の仕事の出力（night-out の最後の晩・終わりの番号と誤りの型）・.env.local の鍵の行の有無（値は読み出さない）・
//           12/23 14時から（KB ec8cb2ad・c6a9eb08）: 台帳 work_items の building・testing・blocked の行・work_log の作業ごとの最後の行・作業員の最後の動き・
//           quality_daily の日ごとの行の数（頭の数）と種類・cron_run_logs の名前ごとの新しい60回（名前は索引を1歩ずつ飛んで集め1日控える）。本文は読まない。
//           12/24 W2: 前の晩と今晩の試験の実費（DB の関数 exam_cost_by_night の集計1本・名札ごとの行だけ）と係の results/night-oa-<晩>.json の usd。
//           search_audit_causes（原因の鍵・状態・時刻だけ・260行ほど）・本番の GET /api/station-map（配っている行の source だけ数える・W2 12/23・KB 1c8fe0f8）・
//           本番の口へ OPTIONS（関数の場所の X-Vercel-Id だけ・preferredRegion／vercel.json の functions.regions を書いた口・W2 12/23・#1481）と app の下のコード（段の読む所）・
//           12/25 W2（KB 4a34cb19）: work_log の14日の commit_ref と、合流待ちの sha がある時だけ統括役の行（文は sha の近くの入れない決めを拾うだけ）・
//           手元の git の origin/main（scripts/lib/merge-wait.ts・sha ごとに git を呼ばない）・
//           12/24 W2（KB 9e0ef8e5）: quality_daily の day・metric（今日＋前の14日・1日ずつ day で絞る）と、止まりの候補の族だけ窓の前の16日の day と最後の日の source・
//           控え exam-cache/metric-family-days.json・晩の一覧（exam-night-jobs）と self-improve／exam-conductor の文と vercel.json（書き手の流れ先）
// 実行: npx tsx --env-file=.env.local scripts/check-improve-flow.ts [--json] [--ledger]
//   --ledger（12/23 竹内さん「見つかったらそこもちゃんと整える」）: 赤い行を台帳 work_items に1行ずつ作り（題「改善の流れの詰まり: <行の名>」＝毎朝の自己改善と同じ・
//            todo・優先0・完了の条件＝must）、緑に戻った行の台帳を done で閉じる（scripts/lib/flow-ledger-sync.ts）。3時間ごとの点検はこれを付けて回す
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readdirSync, statSync, readFileSync, writeFileSync, openSync, readSync, closeSync, unlinkSync } from "node:fs";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { examCacheRoot } from "./lib/llm-cassette";
import { examLessonsFactOf, EXAM_LESSONS_FILE } from "./lib/exam-lessons-back"; // 2027-01-02 作業員W2（#1661）
import { readExitChainFiles } from "./lib/exit-chain-watch"; // 2027-01-02 統括役（#2253・KB 180ef0ef）: 出口の数の控え
import { mustSeeQdRow, mustSeeSnapshot } from "./lib/must-see"; // 2027-01-02 統括役（KB b180ea8a・CLAUDE.md 絶対ルール 10）: 絶対に見る物の控え（始めの表示が読む）
import { YUMA_CONVERSATION_ID } from "../app/lib/test-conversations";
import { nightChainFactOf, type NightChainFact } from "./lib/improve-flow-bottlenecks"; // 2026-12-28 統括役: 晩の鎖が途中で止まった晩を赤に
import { judgeFlow, flowMorningLines, recordOnlyOffFromSource, unreadSkippedTalking, nightOutTally, stationLearnFromCauses, brainNullTally, examPairLabel, examNightKeyOf, type FlowFacts, type FlowResult, type FlowRunner, type ExamNullGroup, type SelfImproveMarkFact, type FullRecordFact } from "./lib/improve-flow-bottlenecks";
import type { ExamSpareFact, SpareRunLine, SpareGateLine } from "./lib/exam-openai-spare"; // 2026-12-25 作業員W2（#1680）
import { routeFullTurnsOn, readCompare, compareFactOf, compareLineText, type CompareLine } from "./lib/route-full-turns"; // 2026-12-25 作業員W2（#1682・決め1）
import { stationMapServable } from "../app/lib/station-miss-learn";
import { stationLearnApplyFactOf, STATION_LEARN_DIR, STATION_LEARN_SUMMARY_FILE, type StationLearnApplyFact } from "../app/lib/station-learn-apply"; // 2026-12-26 W2（#1445）: 確かな物だけ当てる毎朝の要約
import { lastLineByTask, metricsFlow, metricFamily, unloggedCrons, splitUnloggedCrons, droppedWithoutReason, ownerDroppedUnconfirmed, mergeFamilyDays, familyStalls, writerWhereOf, FAMILY_RETIRE_DAYS, type LedgerRow, type ThreadLast, type CronRun, type FamilyDays, type FamilyWriter } from "./lib/stall-detectors";
import { needsSameHourProbe, sameHourProbeWindows } from "./lib/stall-detectors"; // 12/25 統括役（keep-warm の夜の誤った赤）: 別の1行
import { nightBaseOnceOf } from "./lib/stall-detectors"; // 12/27 統括役（#1951）: 夜の基準の二重の数え
import { examRunSpans, reflogMoves, movesDuringRuns } from "./lib/stall-detectors"; // 2026-12-27 統括役（#1939）: 試験の最中の作業ツリーの動き・別の1行
import { conductorWaits, type ConductorWait } from "./lib/stall-detectors"; // 2027-01-01 統括役（#2190 ②・KB 0145d1dc）: 統括役の OK 待ちの止まり・別の1行
import { silentThreads as silentThreadsOf, taskLedgerIds } from "./lib/stall-detectors"; // 2027-01-02 統括役（work_log_unclosed）: 作業名の #番号の行の段・別の1行
import { workersOf } from "./lib/stall-detectors"; // 2026-12-25 作業員W1（#1701 (ii)）: 作業員の名の比べ（normalizeActor）と最後の動き・別の1行
import { isThinDayMetric } from "../app/lib/quality-thin-day"; // 2027-01-02 作業員W2（#2255）: 材料の足りない日の行（<族>:_thin）を族の書かれた日と分ける・別の1行
import { queueHeadOrderOf, queueLongWaitsOf, type QueueWaitJob } from "./lib/stall-detectors"; // 2027-01-01 作業員W2（#2196）: 列の頭の追い越し・対の後ろの版・長く待つ依頼・別の1行
import { timeGatesOpenAt } from "./lib/exam-conductor-core"; // 2027-01-01 作業員W2（#2196）: 長く待つは係の時刻の関所が開いていた時間だけ数える
import { balanceLowLineUsd, balanceReadingOfLine, COST_WATCH_BALANCE_FILE, COST_WATCH_DIR, COST_WATCH_STALE_HOURS, COST_WATCH_SUMMARY_FILE } from "./lib/cost-record-watch"; // 2027-01-01 作業員W2（#2199）: DeepSeek の残高の線・別の1行
import { dsBalanceLastOf, DS_BALANCE_LAST_FILE } from "./lib/ds-balance-read"; // 2027-01-01 作業員W2（#2199）: 係の関所の残高の控え（読むだけ・口は叩かない）
import { parseCronFixNotes } from "./lib/stall-types"; // 2026-12-26 統括役（#1888・KB ec2da13e）: 台帳の「直し済み」の印
import { FOUR_COUNTS_METRIC, fourCountsFactOf } from "./lib/four-counts-flow"; // 2026-12-26 統括役（#1838・#1770）: 4つの数の行
import { ST2_NOT_WORK_CS } from "./lib/second-takeuchi-thoughts"; // 2026-12-27 統括役: 試験の輪で数えるのはお客様の番の考えだけ（働き方の work の考えを数えない・second-takeuchi-thoughts.test の構造の点検）
import { reachGapFacts } from "./lib/reach-gap-run"; // 2026-12-27 統括役（#1879）: 連携の切れの輪（読むだけ・quality_daily own:* と台帳の切れの行）
import { matMissLegFacts } from "./lib/exam-matmiss-legs"; // 2026-12-27 作業員W2（#1698 頼み5）: 脚ごとの鍵が要る読みの欠け（quality_daily exam_matmiss:leg の読み1回・頁）
import { ledgerIdsOfRef, latestStampOf, blockerQuestionPairs, staleQuestionBlockers } from "./lib/owner-answer-flow"; // 2026-12-26 統括役（#1888・KB 79dca53b）: 答えた問いの台帳の行
import { planFlowLedger, FLOW_LEDGER_PREFIX } from "./lib/flow-ledger-sync";
import { closeNextStep } from "./lib/flow-ledger-sync"; // 2026-12-31 統括役: 閉じる時に前の next_step を消さない・別の1行
import { gateCtxOf, gateAllowsInsert, gateTail, loadRecurCandidates, recurLine } from "./lib/redetect-gate-run"; // 2027-01-01 作業員W1（#2235・統括役の選択 ア）: 済んだ同じ題の出し直しを入口で止める・別の1行
import { outsidePillars, closedWithoutMeasure, closedWaiting, closedBeforeLine, intakeLine, type PillarLedgerRow } from "./lib/pillar-intake";
import { LOOP_JUNCTIONS, type JunctionRow } from "./lib/loop-autonomy"; // 2027-01-01 統括役（#2236・KB b034e57b）: 自律の輪のつなぎ目
import { BACKLOG_QUEUES, backlogDaysOf } from "./lib/backlog-queues"; // 2027-01-01 統括役（#2234・KB 2fc83c3a）: 放置の地図の数を行列ごとに分ける
import { ledgerFlowBalance, untouchedTodos, type FlowBalance, type UntouchedTodo } from "./lib/ledger-flow-balance"; // 2027-01-01 統括役（#2233 S1・KB 5e943e64・4ef50198）: 同じ台帳の読みで流入と流出・一度も進まない未着手
import { closeLineFacts, fetchLineLatest, lineTarget, parseLine, type CloseLineFacts } from "./lib/close-line"; // 2026-12-30 統括役（#2093・KB e1b48e32）
import { intakeFloating } from "./lib/pillar-intake-run";
import { floorFacts, rankFacts, rankPillars, rankLine } from "./lib/pillar-rank-run";
import { KB_REACH_METRIC, kbSitWatchOf, type KbReachDay } from "../app/lib/kb-reach-gap"; // 2027-01-01 統括役（#2243・KB 47a264e1）: 決めがブレインに届く道の朝の数 // 2026-12-26 統括役（#1837 ④・#1881 ①・KB 931ffc7f）
import { stageOn } from "../app/lib/rollout"; // 2027-01-02 作業員W1（#2293）: 影の印の出た番が本番でもう on の組か（候補から外れる訳を分ける）
import { MISS_LEARN_LAYER_METRICS, MISS_LEARN_OWNED_METRIC, MISS_LEARN_TOP_METRICS, MISS_LEARN_SCORED_DAYS, missLearnShadowFactOf, type MissLearnQdRow, type MissLearnShadowRow } from "./lib/miss-learn-loop"; // 2027-01-02 作業員W1（#2293・KB 599027c6）
import { headRulesFacts } from "./lib/pillar-rules-run"; // 2026-12-26 統括役（#1881 ③）
import { rankHitsFacts, rankHitsLine, runRankHits } from "./lib/pillar-rank-hits-run"; // 2026-12-26 統括役（#1837 ③・KB e237c114・4b0a6d3c ④）: 並べの写しと当たり
import { WEAK_TITLE_HEAD, weakBundleGaps, weaknessBundles, type WeakRow } from "./lib/weakness-bridge"; // 2026-12-26 統括役（#1837 ③） // 2026-12-26 統括役（#1837 ①）: --ledger の時は点検の前に柱の外の行を柱の列へ
/** 自動の入口（3時間ごと）が入れるまでの猶予。作って 6時間を過ぎても柱の外なら入口が止まっている＝赤（#1837 ①） */
export const OUTSIDE_GRACE_HOURS = 6; // 2026-12-26 統括役（#1837・#1838）: 柱の外の行と数の無い閉じ
import { isQueueResultFile, resyncSkipReason } from "./lib/exam-runs-resync"; // 2026-12-24 W1: 結果のファイルの選び方は入れ直し（exam-runs-sync）と同じ1つ（NOT_RESULT_RE）
import { IMPROVE_FLOW_BOTTLENECKS } from "./lib/improve-flow-bottlenecks";
import type { ReturnRow } from "./lib/next-work";
import { landedAtByTarget } from "./lib/next-work-read"; // 2026-12-29 統括役（#2063）
import { examNullNamedFactOf } from "./lib/exam-null-named"; // 2026-12-29 作業員W2（#2036 ③）: 名前の無い試験の null の事実（exam-queue/results の口を読むだけ）
import { citeFormsFactOf } from "./lib/exam-problem-decisions"; // 2026-12-31 作業員W2（#2061）: 決めを引く形のうちどの持ち方にも当たらない形（退役の見張りの記録を読むだけ）
import { strategyReadoutFactOf, type StrategyReadoutFact } from "./lib/improve-flow-bottlenecks"; // 2026-12-25 作業員W1（#1681）: 作戦の表の読み出しの新しさと朝の1行
import { examLoopFactOf, type ExamLoopFact } from "./lib/improve-flow-bottlenecks"; // 2026-12-26 作業員W1（#1786 ⑤）: 試験の輪の計画の新しさと点検
import { allTestsFactOf, type AllTestsFact } from "./lib/improve-flow-bottlenecks"; // 2026-12-25 作業員W1（#1709 ②）: 全部の試験の晩の回し
import { intakeFactOf, parseIntakeRuns, INTAKE_RUNS_FILE, type IntakeFact } from "./lib/shadow-exam-intake"; // 2026-12-31 統括役（#1922）: 影で割れた番→試験の問題の回の記録
import { EXAM_REVIEW_GAP_DAYS, type ExamReviewGapsFact } from "./lib/improve-flow-bottlenecks"; // 2026-12-30 統括役（#2079 の線）: 試験が終わるたびに振り返りの1枚が出る
import { reviewGapsOf, reviewSheetsOf } from "./exam-review"; // 同上: 追いつきと同じ組み方で1枚の無い対を数える（読むだけ）・7日の対の1枚（#2079 の線③）
import { reviewTypeLinksOf, reviewTypesSeenOf, reviewTypeTriedOf, REVIEW_TYPE_DAYS, type ReviewTypeLedgerRow, type ReviewTriedRow } from "./lib/exam-review"; // 2026-12-30 統括役（#2079 の線③）: 同じ型が台帳の行になったか
import type { MapPillarFact, ReviewTypeLinksFact } from "./lib/improve-flow-bottlenecks";
import { floatingMapIdeasOf, mapChildrenOf, mapPillarDailyRows, MAP_IDEAS_ITEM } from "./lib/map-pillar-watch"; // 2026-12-30 統括役（#2006 の ⑤⑥）: 柱4 の子の止まり・浮いた地図の案・毎日の数
import { idleHoleRowsOf } from "./lib/weak-leaf-ledger"; // 2027-01-02 作業員W1（#2235）: 動いていない地図の穴の行（穴のまま・行だけ）
import { reviewAutoOn } from "./lib/exam-review-auto"; // 同上: 係の手を止める札（EXAM_REVIEW_AUTO=off）
import { ALL_TESTS_SUMMARY_FILE } from "./lib/all-tests-night";
import { changedTestsFactOf, type ChangedTestsFact } from "./lib/improve-flow-bottlenecks"; // 2026-12-25 作業員W1（#1709 の記録）: changed-tests の回の記録
import { CHANGED_TESTS_RUNS_FILE } from "./lib/changed-tests";
import { reflectionRunFactOf, type ReflectionRunFact } from "./lib/improve-flow-bottlenecks"; // 2026-12-25 作業員W1（#1700）: 週の振り返りの問いの届き
import { switchMarkPlaceFacts } from "./lib/switch-mark-place-facts"; // 2026-12-29 作業員W1（#1677 ③）: 印の置き場の見張りの行（quality_daily switch_mark_place_red の1行だけ）
import { REFLECTION_SOURCE_KIND } from "../app/lib/conductor-reflection"; // 2026-12-25 作業員W1（#1700）: 書く側と同じ出所の印
import { writerLabelFactsOf, type ExamWriterLabelsFile } from "./lib/exam-writer-labels"; // 2026-12-24 夜 作業員W1（#1649）: 試験の問題の書き手の札
import { PROBLEM_FIELDS_FILE, type ProblemFieldsFile } from "./lib/problem-field-reach"; // 2026-12-26 作業員W2（#1887）: 問題集の欄の届き
import { readExtensionApiPlacement } from "./lib/extension-api-regions"; // 2026-12-24 作業員W2（#1633）: 拡張が呼ぶ口の場所（sin1／iad1 に残す／決まっていない）
import { nightCapUsd } from "./lib/exam-cost-gate"; // 2026-12-24 W2: 晩の上限（EXAM_NIGHT_CAP_USD・既定 10）は係の関所と同じ読み
import { readAppFiles, regionDeclsOf, regionMisses, functionRegionOfVercelId, noCtxOfTable, readNoCtxSeen } from "./lib/settings-reach"; // 2026-12-23 作業員W2（#1481）: 書いた設定が本番で効いているか
// 2026-12-24 作業員W2（#1628・KB e6d3fb79・fb274b38）: 試験のブレインの考え方の7つの原則の数の元（正本 exam-thinking-canon.ts）
import { EXAM_THINKING_PRINCIPLES, EXAM_PDCA_CHECKS, forecastFact, decisionProblemFact, retiredFact, foundationFact, qualityFact, ledgerAttachFact, autoStageFact, missesToProblemsFact, st2ThoughtsScoredFact, st2MissesBackFact, type St2ThoughtRow, type St2ExamPredRow, type ExamThinkingFacts, type PrincipleFact, type SourceRaw, type SourceSpec, type ExamPrincipleKey, type ExamPdcaCheckKey, type ChainRaw } from "./lib/exam-thinking-canon";
import { patternBookFact, patternBookMetrics, closedGapsWithoutFourPoints, type PatternMetricRow } from "./lib/pattern-book"; // 2026-12-28 統括役（#1601・KB c172733e）: 原則7 の数の元＝型の帳面
import { nightZeroCostSteps, nightKeyOf } from "./lib/exam-night-jobs"; // 2026-12-25 作業員W2（#1688 の見張り）: 数の元の書き手が今の晩の鎖のどこにいるか
import { examSpendOfDays, type SnapRow } from "../app/lib/spend-daily"; // 2026-12-24 作業員W2（#1625）: 原則5の正の額（控えの差）
import { guardKindSummary, type FoundationRow } from "./lib/exam-foundation"; // 2026-12-24 作業員W2（#1587 の足し）: 守りの種類の数え
import type { GuardKind } from "./lib/exam-guard-kinds";
import { nightOutNameOf } from "./lib/night-out";
import { readChainTimes, sideNamesIn, rosterInRunOrder } from "./lib/night-side-lane"; // 2027-01-02 作業員W2: 晩の並べる段（名簿の並び・鎖の分）
import { realmissNightFacts } from "./lib/realmiss-auto"; // 2026-12-25 作業員W2（#1707）
import { kbDigestFacts } from "./lib/kb-digest-plan"; // 2026-12-25 作業員W1（#1701 ③）: 分野の今の決まりのまとめの古さ（読み2回）
import { decisionLedgerFacts } from "./lib/decision-ledger-row"; // 2026-12-26 統括役（#1767 ②）: 竹内さんの決めに台帳の行（読み2回）
import { ownerRequestFacts } from "./lib/owner-request-managed"; // 2026-12-25 作業員W1（#1701 (4)・#1723）: 竹内さんの頼みの管理（読み3回）
import { qualityChainFacts } from "./lib/quality-chain-health"; // 2026-12-25 作業員W1（#1719）: 質の仕組みの朝の点検の赤を晩ごとに
import { switchEffectFacts } from "./lib/switch-effect-files"; // 2026-12-25 作業員W2（#1704）
import { fitLoopFacts } from "./lib/fit-loop-files"; // 2026-12-25 作業員W2（#1721）: 当てはめの輪の晩ごとの1行（ファイルだけ）
import { mergeWaitFacts } from "./lib/merge-wait"; // 2026-12-25 作業員W2（KB 4a34cb19）: 作業員が sha で報告した直しの合流待ち（work_log の14日の commit_ref と手元の git）
import { mustDoPillarFacts } from "./lib/must-do-pillars"; // 2026-12-27 統括役（#1949・柱8・KB 8a553342）: 絶対リストの柱・柱の子・作りかけ（work_items の軽い読み3つ）
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { openaiByNightOf } from "./lib/exam-cost-daily"; // 12/26 統括役（a92080dd）: 試験の OpenAI の余りを晩の上限と別に数える
import { altUsageUsd } from "../app/lib/llm-price"; // 同上（audit-exam-cost-daily と同じ額の出し方）
import { builtOffMatches, builtOffUnassigned, STRATEGY_BUILT_OFF, STRATEGY_BUILT_OFF_EXCLUDED, type BuiltOffRow } from "../app/lib/strategy-table"; // 2026-12-25 統括役（#1681 段1・W1 の頼み）: 作ったまま off の割り当て
import { brainClockMetrics, brainClockGates, type ClockMeterRow } from "../app/lib/brain-clocks"; // 2026-12-26 作業員W2（#1834・KB 194847ce）: ブレインの道の時計の物差しの名（12/29 W1 #1964 ①: gate の名）
import { loadShadowHitRows, shadowGateOf } from "./lib/stage-up-candidates-load"; // 2027-01-01 統括役（#2183・KB ef2faeff）: 本番の影で負けたのに on のスイッチ
import { brainClockGateLive } from "./lib/brain-clock-gates"; // 2026-12-29 作業員W1（#1964 ①）: 物差しの gate のスイッチの本番の段（段の表＋名簿の既定）

const H = 3_600_000, D = 24 * H;
const RUNNER_LOCKS = ["run.lock", "run-remote-1.lock", "run-remote-2.lock"] as const;
/** 毎朝の自己改善の報告の置き場（scripts/self-improve.ts の MEMORY_DIR と同じ） */
export const SELF_IMPROVE_DAILY_DIR = "C:/Users/竹内 悠馬/sumora-ai-ui/memory/self_improve_daily";

/** 朝の報告（YYYY-MM-DD.md）を書いた日（JST・書いた時刻で数える＝名前の日は前の日の分のため）。置き場が無ければ null */
export function morningRunDays(dir = SELF_IMPROVE_DAILY_DIR): string[] | null {
  if (!existsSync(dir)) return null;
  try {
    const days = readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).map((f) => new Date(statSync(join(dir, f)).mtimeMs + 9 * H).toISOString().slice(0, 10));
    return [...new Set(days)].sort().reverse();
  } catch { return null; }
}

/** 名簿のファイル（app/lib/switch-stage.ts）を読む。台本は倉庫の根で動かす前提（無ければ null＝？） */
function switchStageSource(): string | null {
  const p = join(process.cwd(), "app", "lib", "switch-stage.ts");
  try { return existsSync(p) ? readFileSync(p, "utf8") : null; } catch { return null; }
}

/** 係が晩の初めに流す費用0の仕事の、最後の晩の出力を数える（night-out/<晩>/<台本>.txt・先頭の終わりの番号と誤りの型だけ見る）。置き場が無ければ null */
export function nightJobFacts(root = join(examCacheRoot(), "night-out")): FlowFacts["nightJobs"] {
  if (!existsSync(root)) return null;
  try {
    const night = readdirSync(root).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().pop() ?? null;
    if (!night) return { night: null, ...nightOutTally([]) };
    const dir = join(root, night);
    const files = readdirSync(dir).filter((f) => f.endsWith(".txt")).map((f) => ({ name: f.slice(0, -".txt".length), body: readFileSync(join(dir, f), "utf8") }));
    // 2026-12-28 統括役（12/27 の晩 141本中 68本で止まった）: 鎖の名簿と並べる（名簿が作れなければ chain は null＝今までの判定のまま）
    let chain: NightChainFact | null = null;
    // 2027-01-02 作業員W2（晩の並べる段）: 並べた晩（置き場に side-lane.json がある）は、名簿を係が流した順（鎖 → 並べた段）にそろえる（rosterInRunOrder の注）
    try { const used = new Set<string>(); chain = nightChainFactOf(rosterInRunOrder(nightZeroCostSteps("x.json", { nowMs: Date.parse(`${night}T13:30:00Z`), env: process.env }).map((s) => nightOutNameOf(s.args, used)), sideNamesIn(dir)), files); } catch { chain = null; }
    return { night, chain, ...nightOutTally(files) };
  } catch { return null; }
}

/** 係と台本が読む .env.local に DB の鍵の行があるか（行の頭に「SUPABASE_SERVICE_ROLE_KEY=」と値があるかだけ見る・値は読み出さない・出さない）。
 *  置き場: exam-cache（<倉庫>/.claude/exam-cache）から倉庫の根を出す */
/** 2026-12-26 W2（#1445・KB b7a0c71e）: 毎朝の「確かな物だけ当てる」の要約（station-miss-learn --apply-sure が書く・無ければ null＝まだ1回も回っていない） */
export function stationLearnApplyFacts(nowMs: number, dir = join(examCacheRoot(), STATION_LEARN_DIR)): StationLearnApplyFact | null {
  const p = join(dir, STATION_LEARN_SUMMARY_FILE);
  if (!existsSync(p)) return null;
  try { return stationLearnApplyFactOf(JSON.parse(readFileSync(p, "utf8")), nowMs); } catch { return null; }
}
export function envKeyFacts(cacheRoot = examCacheRoot()): FlowFacts["envKeys"] {
  const repo = join(cacheRoot, "..", "..");
  const spots = [
    { where: "exam-night（係・晩の台本）", path: join(repo, ".claude", "worktrees", "exam-night", ".env.local") },
    { where: "元の場所（手で回す台本）", path: join(repo, ".env.local") },
  ];
  try {
    return spots.map(({ where, path }) => {
      if (!existsSync(path)) return { where, exists: false, hasKey: false };
      return { where, exists: true, hasKey: /^SUPABASE_SERVICE_ROLE_KEY=\S/m.test(readFileSync(path, "utf8")) };
    });
  } catch { return null; }
}

/** ファイルの末尾 bytes だけ読む（conductor.log は数十MB になるので全部は読まない） */
function tailText(path: string, bytes = 2_000_000): string {
  try {
    const size = statSync(path).size;
    const start = Math.max(0, size - bytes);
    const fd = openSync(path, "r");
    try { const buf = Buffer.alloc(size - start); readSync(fd, buf, 0, buf.length, start); return buf.toString("utf8"); } finally { closeSync(fd); }
  } catch { return ""; }
}

/** 書いたばかりの結果のファイルは数えない分（係はファイル→ exam_runs の順に書く・12/27 の spco-on-1227 の偽の赤・#1888） */
export const EXAM_RESULT_IN_FLIGHT_MIN = 5;
/** 固まりの印（係が済みに移しただけ・数百バイト）を見分けるために中身を読む大きさの上限。本物の結果はこれより大きい */
export const STALE_MARK_MAX_BYTES = 4096;
/**
 * 2026-12-27 統括役（#1888・流れの点検 exam_results_in_db の偽の赤）: 係が「固まり」で済みに移した印のファイル（stale: true）は finish を通らない＝
 *   exam_runs に書かない形で、入れ直し（exam-runs-sync --queue-results）も resyncSkipReason で飛ばす。点検だけが「DB に無い結果」に数えていた
 *   （12/27 08:12 の night-oa-2026-12-26＝係の起動し直しで固まりに移した回）。入れ直しと同じ決まり（resyncSkipReason）で外す。読めない・大きい物は今まで通り数える
 */
export function isStaleMarkFile(path: string, sizeBytes: number): boolean {
  if (sizeBytes > STALE_MARK_MAX_BYTES) return false;
  try { return resyncSkipReason(JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>)?.startsWith("固まり") === true; } catch { return false; }
}
/** 手元の試験の列の事実（係の鍵・48時間の結果の名前・24時間の「DBには残せません」の行） */
export function localExamFacts(nowMs: number, root = join(examCacheRoot(), "exam-queue")): { runners: FlowRunner[]; fileLabels: string[]; noKeyLines: number } {
  const started: number[] = [];
  if (!existsSync(root)) return { runners: [], fileLabels: [], noKeyLines: 0 };
  const runners: FlowRunner[] = RUNNER_LOCKS.map((name) => {
    const p = join(root, name);
    if (!existsSync(p)) return { name, exists: false, beatAgeMin: null };
    try {
      const j = JSON.parse(readFileSync(p, "utf8")) as { beatAt?: string; at?: string; startedAt?: string; blockingUntil?: string };
      const beat = Date.parse(j.beatAt ?? j.at ?? "");
      const st = Date.parse(j.startedAt ?? "");
      const blk = Date.parse(j.blockingUntil ?? ""); // 2026-12-24 統括役: 長い仕事の最中（runners_alive が blockingUntil の内を止まりに数えない）
      if (Number.isFinite(st)) started.push(st);
      return { name, exists: true, beatAgeMin: Number.isFinite(beat) ? Math.round((nowMs - beat) / 60_000) : null, blockingLeftMin: Number.isFinite(blk) ? Math.floor((blk - nowMs) / 60_000) : null };
    } catch { return { name, exists: true, beatAgeMin: null }; }
  });
  const resDir = join(root, "results");
  const fileLabels = existsSync(resDir)
    // 結果のファイルは入れ直し（exam-runs-sync）と同じ isQueueResultFile（.reps・.underlay・.leak-note は結果でない＝exam_runs に入らない）。
    //   12/24 4:00 の点検で .reps を「DB に無い結果」に数える偽の赤が出た（srdc-on-1223b.reps・voa-on-1223b.reps）＝選び方が2つあって食い違っていた
    //   2026-12-27 統括役（#1888）: 係はファイル→ exam_runs の順に書く（ふだん数秒）。書いて EXAM_RESULT_IN_FLIGHT_MIN 分の内のファイルは書きかけとして数えない
    ? readdirSync(resDir).filter((f) => isQueueResultFile(f)).filter((f) => { try { const st = statSync(join(resDir, f)); const age = nowMs - st.mtimeMs; return age >= EXAM_RESULT_IN_FLIGHT_MIN * 60_000 && age <= 48 * H && !isStaleMarkFile(join(resDir, f), st.size); } catch { return false; } }).map((f) => f.slice(0, -".json".length))
    : [];
  // 「DBには残せません」は、今の係の中で一番古い起動より後の行だけ数える（起動し直す前の古い係の行で、直した後も24時間赤が続かないように）
  const since = new Date(Math.max(nowMs - 24 * H, ...(started.length === RUNNER_LOCKS.length ? [Math.min(...started)] : []))).toISOString();
  const noKeyLines = tailText(join(root, "conductor.log")).split("\n").filter((l) => l.slice(0, 24) >= since && l.includes("no_service_key")).length;
  return { runners, fileLabels, noKeyLines };
}

/** 型の点検の1日（JST）の回数（exam-queue/tsc-daily.json・係の tscDailyGate／tscDailyBump が書く）。ファイルが無い日は day なし（0回）・読めなければ null（12/24 統括役） */
export function localTscDailyFacts(root = join(examCacheRoot(), "exam-queue")): FlowFacts["tscDaily"] {
  if (!existsSync(root)) return null;
  const p = join(root, "tsc-daily.json");
  if (!existsSync(p)) return { day: null, n: null, notifiedDay: null };
  try {
    const j = JSON.parse(readFileSync(p, "utf8")) as { day?: unknown; n?: unknown; notifiedDay?: unknown };
    return { day: typeof j.day === "string" ? j.day : null, n: typeof j.n === "number" ? j.n : null, notifiedDay: typeof j.notifiedDay === "string" ? j.notifiedDay : null };
  } catch { return null; }
}

/** 2026-12-27 統括役（#1939）: exam-night の reflog と係の conductor.log の末尾（約10日分）から、試験の最中の作業ツリーの動きを数える（読むだけ・DB を読まない）。読めなければ null */
export function localExamWorktreeMoveFacts(nowMs = Date.now(), days = 7, cacheRoot = examCacheRoot()): FlowFacts["examWorktreeMoves"] {
  const wt = join(cacheRoot, "..", "worktrees", "exam-night");
  if (!existsSync(wt)) return null;
  let reflog = "";
  try { reflog = execFileSync("git", ["-C", wt, "reflog", "--date=iso-strict", "--format=%gd%x09%gs"], { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 32 * 1024 * 1024 }).toString(); } catch { return null; }
  const log = tailText(join(cacheRoot, "exam-queue", "conductor.log"), 4_000_000);
  if (!log) return null;
  const since = nowMs - days * 24 * 3_600_000;
  const spans = examRunSpans(log.split("\n"), nowMs).filter((s) => s.endMs >= since);
  const moves = movesDuringRuns(reflogMoves(reflog.split("\n")).filter((m) => m.atMs >= since), spans, "exam-night");
  return { moves, spans: spans.filter((s) => /[\\/]exam-night[\\/]?$/.test(s.cwd)).length, days };
}

/** 2026-12-27 統括役（#1951）: 係の conductor.log の末尾から、晩ごとの夜の基準と2つ目の目の「積んだ」「流す:」の回数を数える（読むだけ・DB を読まない）。読めなければ null */
export function localNightBaseOnceFacts(nowMs = Date.now(), days = 3, cacheRoot = examCacheRoot()): FlowFacts["nightBaseOnce"] {
  const log = tailText(join(cacheRoot, "exam-queue", "conductor.log"), 4_000_000);
  if (!log) return null;
  return { nights: nightBaseOnceOf(log.split("\n"), nowMs, days), days };
}

/** 2027-01-01 作業員W2（#2196・統括役 01/01 7時台「W2 の枝に別のコミットで」）: 係の conductor.log の末尾（約4MB）と exam-queue の列（*.json）から、
 *  対の後ろの組が追い越されたか・版を失ったか（queueHeadOrderOf）と、tries 0 のまま時刻の関所が開いて6時間を越えた依頼（queueLongWaitsOf）を数える（読むだけ・DB を読まない）。読めなければ null */
export function localQueueHeadOrderFacts(nowMs = Date.now(), days = 3, cacheRoot = examCacheRoot()): FlowFacts["queueHeadOrder"] {
  const root = join(cacheRoot, "exam-queue");
  const log = tailText(join(root, "conductor.log"), 4_000_000);
  if (!log) return null;
  let jobs: QueueWaitJob[];
  try {
    jobs = readdirSync(root).filter((f) => f.endsWith(".json")).map((f) => { try { return JSON.parse(readFileSync(join(root, f), "utf8")) as QueueWaitJob; } catch { return null; } })
      .filter((j): j is QueueWaitJob => !!j && typeof j.label === "string"); // 列でない config・scene-map・tsc-daily 等は label が無い（queueLongWaitsOf も createdAt の無い物を外す）
  } catch { return null; }
  return { ...queueHeadOrderOf(log.split("\n"), nowMs, days), longWaits: queueLongWaitsOf(jobs, nowMs, (j, d) => timeGatesOpenAt(j, d, process.env)), days };
}

/** 2027-01-01 作業員W2（#2199・統括役 01/01 7時台「残高の線（既定 $10）の🔴は、cost-record-watch と流れの点検に出す」）: <exam-cache>/cost-watch の
 *  一番新しい読めた残高（係の関所の控え ds-balance-last.json の readable と、費用の見張りの控え ds-balance.jsonl の読めた最後の行の新しい方）と線
 *  （COST_WATCH_BALANCE_LOW_USD・既定 $10）・その日の確認事項の答え（summary.json の ask・30時間より古い要約の答えは使わない）。
 *  読むだけ（残高の口を叩かない・DB を読まない）。置き場が無ければ null（判定は ？） */
export function localDsBalanceFacts(nowMs = Date.now(), cacheRoot = examCacheRoot(), env: Record<string, string | undefined> = process.env): FlowFacts["dsBalance"] {
  const dir = join(cacheRoot, COST_WATCH_DIR);
  if (!existsSync(dir)) return null;
  const cands: Array<{ at: string; usd: number; source: string }> = [];
  try {
    const l = dsBalanceLastOf(readFileSync(join(dir, DS_BALANCE_LAST_FILE), "utf8"));
    if (l?.readable && l.readable.usd != null) cands.push({ at: l.readable.at, usd: l.readable.usd, source: `係の関所の控え（${DS_BALANCE_LAST_FILE}）` });
  } catch { /* まだ無い（係が初めて残高の口を読む前） */ }
  const lines = tailText(join(dir, COST_WATCH_BALANCE_FILE), 200_000).split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const r = balanceReadingOfLine(lines[i]);
    if (r && r.usd != null) { cands.push({ at: r.at, usd: r.usd, source: `費用の見張りの控え（${COST_WATCH_BALANCE_FILE}）` }); break; }
  }
  const best = cands.filter((c) => Number.isFinite(Date.parse(c.at))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null;
  let ask: string | null = null;
  try {
    const s = JSON.parse(readFileSync(join(dir, COST_WATCH_SUMMARY_FILE), "utf8")) as { at?: unknown; ask?: unknown } | null;
    if (s && typeof s.ask === "string" && typeof s.at === "string" && nowMs - Date.parse(s.at) <= COST_WATCH_STALE_HOURS * 3_600_000) ask = s.ask;
  } catch { /* 要約が無い・形が違う */ }
  return { usd: best ? best.usd : null, at: best ? best.at : null, lineUsd: balanceLowLineUsd(env), source: best ? best.source : "読めた控えが無い", ask };
}

/** 試験の結果の行（<名>.jsonl）を置く所: 係の作業ツリー（EXAM_SYNC_WORKTREES・既定 exam-night）と今の作業ツリー。倉庫の根は exam-cache（<倉庫>/.claude/exam-cache）から出す */
export function brainExamResultDirs(cacheRoot = examCacheRoot(), cwd = process.cwd(), env: Record<string, string | undefined> = process.env): string[] {
  const repo = join(cacheRoot, "..", "..");
  const names = String(env.EXAM_SYNC_WORKTREES ?? "exam-night").split(",").map((s) => s.trim()).filter(Boolean);
  const dirs = [...names.map((n) => join(repo, ".claude", "worktrees", n, "scripts", "brain-exam", "results")), join(cwd, "scripts", "brain-exam", "results")];
  return [...new Set(dirs)];
}

/** 試験の問題の書き手の札（12/24 夜 W1・#1649）: 係の作業ツリーの scripts/brain-exam/writer-labels.json（札の表だけ読む・problems.json は更新の時刻だけ＝50MB を読まない）。
 *  先に見つかった置き場の物を使う（係の作業ツリー → 今の作業ツリー）。無ければ null */
export function writerLabelFacts(dirs = brainExamResultDirs().map((d) => dirname(d))): FlowFacts["writerLabels"] {
  for (const dir of dirs) {
    const f = join(dir, "writer-labels.json");
    if (!existsSync(f)) continue;
    try {
      let mt: number | null = null;
      try { mt = statSync(join(dir, "problems.json")).mtimeMs; } catch { mt = null; }
      return writerLabelFactsOf(JSON.parse(readFileSync(f, "utf8")) as ExamWriterLabelsFile, mt);
    } catch { return null; }
  }
  return null;
}

/** 2026-12-26 作業員W2（#1887）: 問題集の欄の届き（係の作業ツリーの scripts/brain-exam/problem-fields.json だけ読む・problems.json は更新の時刻だけ＝50MB を読まない）。
 *  先に見つかった置き場の物を使う（係の作業ツリー → 今の作業ツリー・writerLabelFacts と同じ）。無ければ null・読めなければ error 付き */
export function problemFieldFacts(dirs = brainExamResultDirs().map((d) => dirname(d))): FlowFacts["problemFields"] {
  for (const dir of dirs) {
    const f = join(dir, PROBLEM_FIELDS_FILE);
    if (!existsSync(f)) continue;
    let mt: number | null = null;
    try { mt = statSync(join(dir, "problems.json")).mtimeMs; } catch { mt = null; }
    try { return { dir, file: JSON.parse(readFileSync(f, "utf8")) as ProblemFieldsFile, error: null, problemsMtimeMs: mt }; }
    catch (e) { return { dir, file: null, error: (e instanceof Error ? e.message : String(e)).slice(0, 120), problemsMtimeMs: mt }; }
  }
  return null;
}

/** 2026-12-31 作業員W2（#2061）: 退役の見張りの記録（exam-cache/problem-decisions-retired.json・晩の「試験の正解の見直し待ち」の手が書く）の決めを引く形の数え。
 *  ファイル1つを読むだけ（原則3 の gold_current と同じ記録）。無ければ null・読めなければ error 付き */
/** 2027-01-02 作業員W2（#1661）: 学びの下書きの控え（exam-cache/exam-lessons-shadow.json・晩の鎖の最後の手が書く）。ファイル1つを読むだけ。無ければ null・読めなければ error 付き */
export function examLessonsFacts(cache = examCacheRoot()): FlowFacts["examLessons"] {
  const r = readCacheJson(cache, EXAM_LESSONS_FILE);
  return examLessonsFactOf(r.json, r.missing);
}
export function goldCiteFormsFacts(cache = examCacheRoot()): FlowFacts["goldCiteForms"] {
  const r = readCacheJson(cache, "problem-decisions-retired.json");
  return citeFormsFactOf(r.json, r.missing);
}

/** 直近48時間の試験の回ごとの、全部の回でブレインが null の問題（2026-12-24 W1・12/23 晩 main の組だけ null 48問に誰も気づかなかった）。
 *  数えるのは <名>.jsonl と <名>.base-snap.jsonl（前の回の写し＝「<名>（前）」）。base-merged などほかの .jsonl は数えない。先に見た置き場の回を使う。読めなければ null */
/** 2026-12-25 作業員W2（#1682 段1）: 全部の記録の番の表の要約（scripts/full-record-turns.ts が書く exam-cache/full-record/summary.json）。無い・読めなければ null */
export function fullRecordFacts(dir = join(examCacheRoot(), "full-record")): FullRecordFact | null {
  try {
    const s = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")) as { at?: string; turns?: number; notInGuide?: number; aixFirst?: number; afterOther?: number; followup?: number; dedup?: unknown; notInGuideFull?: number };
    return s.at ? { at: s.at, turns: Number(s.turns ?? 0), notInGuide: Number(s.notInGuide ?? 0), aixFirst: Number(s.aixFirst ?? 0), afterOther: Number(s.afterOther ?? 0), ...(s.followup != null ? { followup: Number(s.followup) } : {}), dedup: !!s.dedup,
      ...(s.notInGuideFull != null ? { notInGuideFull: Number(s.notInGuideFull) } : {}) } : null;
  } catch { return null; }
}
/** 2026-12-25 作業員W1（#1681・統括役 12/25 03:43）: 作戦の表の読み出しの要約（scripts/strategy-table-readout.ts が書く exam-cache/strategy-table/summary.json）。無い・読めなければ null */
export function strategyReadoutFacts(dir = join(examCacheRoot(), "strategy-table")): StrategyReadoutFact | null {
  try { return strategyReadoutFactOf(JSON.parse(readFileSync(join(dir, "summary.json"), "utf8"))); } catch { return null; }
}
/** 2026-12-26 作業員W1（#1786 ⑤・統括役 12/26 の OK ②）: 試験の輪の計画（scripts/exam-fix-loop.ts が書く exam-cache/exam-fix-loop/latest.json）。無い・読めない形は null */
export function examLoopFacts(dir = join(examCacheRoot(), "exam-fix-loop")): ExamLoopFact | null {
  try { return examLoopFactOf(JSON.parse(readFileSync(join(dir, "latest.json"), "utf8"))); } catch { return null; }
}
/** 2026-12-25 作業員W1（#1709 ②・統括役 12/25 05:05）: 全部の試験の晩の回しの要約（scripts/all-tests-night.ts が書く exam-cache/all-tests-night.json）。無い・読めない時は null */
export function allTestsFacts(dir = examCacheRoot()): AllTestsFact | null {
  try { return allTestsFactOf(JSON.parse(readFileSync(join(dir, ALL_TESTS_SUMMARY_FILE), "utf8"))); } catch { return null; }
}
/** 2026-12-31 統括役（#1922）: 影で割れた番→試験の問題の取り込みの回の記録（scripts/shadow-exam-intake.ts が書く exam-cache/shadow-intake/runs.jsonl）。
 *  ファイルが無い＝一度も回っていない（判断は赤）・読めない時も null */
export function shadowIntakeFacts(dir = examCacheRoot()): IntakeFact | null {
  try { return intakeFactOf(parseIntakeRuns(readFileSync(join(dir, INTAKE_RUNS_FILE), "utf8"))); } catch { return null; }
}
/**
 * 2026-12-30 統括役（#2079 の線）: 係が両方の頼みを終えた対のうち振り返りの1枚が無い・答案より古い対（scripts/exam-review.ts の reviewGapsOf・読むだけ）。
 *   答案の置き場は brainExamResultDirs（係の作業ツリー → 今の作業ツリー）のある物を全部・1枚の置き場は <exam-cache>/exam-review の1つ。同じ名札は1回だけ数える。
 *   置き場が1つも無い・読めない時は null（赤）
 */
export function examReviewGapsFacts(nowMs = Date.now(), dirs = brainExamResultDirs()): ExamReviewGapsFact | null {
  try {
    const got = dirs.filter((d) => existsSync(d)).map((d) => reviewGapsOf(d, examCacheRoot(), EXAM_REVIEW_GAP_DAYS, nowMs));
    if (!got.length) return null;
    const seen = new Set<string>();
    const gaps = got.flatMap((g) => g.gaps).filter((g) => (seen.has(g.on) ? false : (seen.add(g.on), true)));
    const sum = (k: "pairs" | "running" | "lone") => got.reduce((a, g) => a + g[k], 0);
    return { at: new Date(nowMs).toISOString(), days: EXAM_REVIEW_GAP_DAYS, pairs: sum("pairs"), running: sum("running"), lone: sum("lone"), gaps, autoOff: !reviewAutoOn(process.env) };
  } catch { return null; }
}
/**
 * 2026-12-30 統括役（#2079 の線③「同じ型が2回以上の物は柱の子の台帳の行になる」）: 7日の対の1枚の型を束ね、型ごとに覆う台帳の行を探す（読むだけ・LLM 0）。
 *   1枚は上と同じ置き場（brainExamResultDirs の対・同じ名札は1回）・台帳の行は呼ぶ側の全部の読み（pillarLedgerFacts の1回の読みを使い回す＝DB を2回読まない）。
 *   置き場が1つも無い・読めない時は null（赤）
 */
/** 2026-12-30 統括役（#2006 の ⑤）: 柱の読みの台帳の1回（data）から、#2006 の浮いた地図の案と柱4 の直の子の数（純・DB は呼ぶ側の1回だけ） */
export function mapPillarFacts(rows: ReadonlyArray<PillarLedgerRow>, nowMs: number): MapPillarFact {
  const item = rows.find((r) => r.id === MAP_IDEAS_ITEM);
  // 2027-01-02 作業員W1（#2235・統括役「動いていない行は「作業がある」に数えない…流れの点検の今ある地図の行」）: 同じ読みの行から、動いていない地図の穴の行（穴のまま・行だけ）
  return { ideas: item ? floatingMapIdeasOf(item.next_step) : null, children: mapChildrenOf(rows, nowMs), idleHoles: idleHoleRowsOf(rows, nowMs) };
}

export function reviewTypeLinkFacts(rows: ReadonlyArray<ReviewTypeLedgerRow & ReviewTriedRow>, nowMs = Date.now(), dirs = brainExamResultDirs()): ReviewTypeLinksFact | null {
  try {
    const got = dirs.filter((d) => existsSync(d)).map((d) => reviewSheetsOf(d, examCacheRoot(), REVIEW_TYPE_DAYS, nowMs));
    if (!got.length) return null;
    const pairs = new Set(got.flatMap((g) => g.pairs));
    const seenOn = new Set<string>();
    const sheets = got.flatMap((g) => g.sheets).filter((x) => (seenOn.has(x.on) ? false : (seenOn.add(x.on), true)));
    const links = reviewTypeLinksOf(reviewTypesSeenOf(sheets), rows);
    // 線④: 型の行と子の行の名札の試験が窓の内に終わったか（係の済みの結果 exam-queue/results/<名札>.json の時刻と runner・読めなければ数えない）
    const doneDir = join(examCacheRoot(), "exam-queue", "results");
    const finished = (label: string): { at: number; runner: string | null } | null => {
      if (!/^[\w.-]+$/.test(label)) return null; // 名札の形でない字は道にしない
      const f = join(doneDir, `${label}.json`);
      if (!existsSync(f)) return null;
      let runner: string | null = null;
      try { runner = String((JSON.parse(readFileSync(f, "utf8")) as { runner?: unknown })?.runner ?? "") || null; } catch { runner = null; }
      return { at: statSync(f).mtimeMs, runner };
    };
    let tried: ReviewTypeLinksFact["tried"] = null;
    try { tried = reviewTypeTriedOf(links, rows, finished, nowMs); } catch { tried = null; }
    return { at: new Date(nowMs).toISOString(), days: REVIEW_TYPE_DAYS, pairs: pairs.size, sheets: sheets.length, ...links, tried };
  } catch { return null; }
}
/** 2026-12-25 作業員W1（#1709 の記録・統括役 12/25 05:36）: changed-tests の回の記録（<exam-cache>/changed-tests/runs.jsonl・scripts/changed-tests.ts が書く）と origin/main の頭。
 *  記録が無ければ null（git は読まない）。祖先かは git merge-base --is-ancestor・その後に変わったのはコードと試験のファイルだけ（文書は数えない）。DB を使わない */
export function changedTestsFacts(dir = examCacheRoot(), cwd = process.cwd()): ChangedTestsFact | null {
  let text: string;
  try { text = readFileSync(join(dir, ...CHANGED_TESTS_RUNS_FILE.split("/")), "utf8"); } catch { return null; }
  const git = (args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60_000, maxBuffer: 16 * 1024 * 1024 }).trim();
  let mainHead: string | null = null;
  try { mainHead = git(["rev-parse", "origin/main"]) || null; } catch { mainHead = null; }
  const isAncestor = (a: string, b: string) => { try { execFileSync("git", ["merge-base", "--is-ancestor", a, b], { cwd, stdio: "ignore", timeout: 60_000 }); return true; } catch { return false; } };
  const changedSince = (a: string, b: string) => { try { return git(["diff", "--name-only", a, b]).split(/\r?\n/).map((x) => x.trim()).filter((x) => /\.(tsx?|jsx?|mjs|cjs|json)$/.test(x)); } catch { return []; } };
  return changedTestsFactOf(text, mainHead, isAncestor, changedSince);
}
/** 2026-12-25 作業員W1（#1700・KB 8b4e8c53）: 週の振り返りの竹内さんへの問いの一番新しい時刻（owner_questions の source_kind・表は300行ほど）と、
 *  回の記録の新しい5回（cron_run_logs・索引 cron_name, started_at・result_json は数だけの小さい物）。どちらかが読めなければ null */
export async function reflectionFacts(sb: SupabaseClient): Promise<FlowFacts["reflection"]> {
  const [qQ, runsQ] = await Promise.all([
    sb.from("owner_questions").select("created_at").eq("source_kind", REFLECTION_SOURCE_KIND).order("created_at", { ascending: false }).limit(1),
    sb.from("cron_run_logs").select("started_at, ok, result_json").eq("cron_name", "conductor-reflection").order("started_at", { ascending: false }).limit(5),
  ]);
  if (qQ.error || runsQ.error) return null;
  const last = ((qQ.data ?? []) as Array<{ created_at: string | null }>)[0];
  return { lastQuestionAt: last?.created_at ?? null, runs: ((runsQ.data ?? []) as unknown[]).map(reflectionRunFactOf).filter((x): x is ReflectionRunFact => !!x) };
}
/** 2026-12-25 2時 作業員W2（#1682・統括役の決め1）: 全部の記録の表の要約に、地図の監査の番の数え方の切り替えの状態と旧と新の2つの数の並べを足す（表が無ければ null のまま） */
export function withRouteTurnsFacts(f: FullRecordFact | null, o: { on?: boolean; lines?: ReadonlyArray<CompareLine> } = {}): FullRecordFact | null {
  if (!f) return f;
  let lines: ReadonlyArray<CompareLine> = o.lines ?? [];
  if (!o.lines) { try { lines = readCompare(); } catch { lines = []; } }
  const c = compareFactOf(lines);
  return { ...f, guideFullOn: o.on ?? routeFullTurnsOn(), compare: c ? { label: c.label, nights: c.nights, first: c.first, line: compareLineText(c.last) } : null };
}
/** 2026-12-25 作業員W2（#1680・KB 061d883d）: 試験の OpenAI の余りの記録（llm-test-harness が runs.jsonl・関所が gate.jsonl に1回1行・本文なし）。runs.jsonl が無ければ null。新しい 500行だけ */
export function examSpareFacts(dir = join(examCacheRoot(), "openai-spare")): ExamSpareFact | null {
  const lines = <T>(f: string): T[] => {
    try { return readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean).slice(-500).flatMap((l) => { try { return [JSON.parse(l) as T]; } catch { return []; } }); } catch { return []; }
  };
  if (!existsSync(join(dir, "runs.jsonl"))) return null;
  return { runs: lines<SpareRunLine>("runs.jsonl"), gates: lines<SpareGateLine>("gate.jsonl") };
}
export function localBrainNullFacts(nowMs: number, dirs = brainExamResultDirs()): ExamNullGroup[] | null {
  try {
    const seen = new Map<string, ExamNullGroup>();
    for (const dir of dirs) {
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir)) {
        if (!f.endsWith(".jsonl")) continue;
        const snap = f.endsWith(".base-snap.jsonl");
        const label = f.slice(0, -(snap ? ".base-snap.jsonl" : ".jsonl").length);
        if (!label || label.includes(".")) continue;
        const name = snap ? `${label}（前）` : label;
        if (seen.has(name)) continue;
        const p = join(dir, f);
        try { if (nowMs - statSync(p).mtimeMs > 48 * H) continue; } catch { continue; }
        const rows = readFileSync(p, "utf8").split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l) as { id?: unknown; brain?: unknown; error?: unknown }; } catch { return null; } });
        const t = brainNullTally(rows);
        seen.set(name, { label: name, problems: t.problems, nullProblems: t.nullProblems, pair: snap ? label : null });
      }
    }
    const names = new Set(seen.keys());
    for (const g of seen.values()) if (!g.pair) g.pair = examPairLabel(g.label, names);
    return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
  } catch { return null; }
}

/** exam_cost_by_night の行（晩・分け・名札・数・額）を晩ごとに足す（純・2026-12-24 W2）。nights の晩は行が無くても 0 で出す。
 *  eyeUsd＝晩ごとの夜の2つ目の目（OpenAI）の額（別に数える・統括役の決め 12/10） */
export function examNightCostFromRows(rows: ReadonlyArray<{ night: unknown; cat: unknown; usd: unknown }>, nights: readonly string[], eyeUsd: Readonly<Record<string, number>>, cap: number | null, openai?: Readonly<Record<string, number>> | null): NonNullable<FlowFacts["examNightCost"]> {
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return {
    cap,
    nights: nights.map((night) => {
      const xs = rows.filter((r) => String(r.night ?? "").slice(0, 10) === night);
      const sum = (c: "main" | "own" | "other") => r2(xs.filter((r) => (c === "other" ? r.cat !== "main" && r.cat !== "own" : r.cat === c)).reduce((s, r) => s + (Number(r.usd) || 0), 0));
      const main = sum("main"), own = sum("own"), other = sum("other");
      // 12/26 統括役（a92080dd）: openai＝晩ごとの手元の OpenAI の全部（渡した時だけ欄を足す・読めなければ null＝引かない側）
      return { night, main, own, other, total: r2(main + own + other), openaiEyeUsd: r2(Math.max(0, eyeUsd[night] ?? 0)), ...(openai !== undefined ? { openaiUsd: openai ? r2(Math.max(0, openai[night] ?? 0)) : null } : {}) };
    }),
  };
}
/** 前の晩と今晩の試験の実費（DB の関数 exam_cost_by_night の集計1本・0.5秒ほど＝軽い読み）と夜の2つ目の目の額（係の結果のファイル）。読めなければ null */
export async function examNightCostFacts(sb: SupabaseClient, nowMs: number, resultsDir = join(examCacheRoot(), "exam-queue", "results")): Promise<FlowFacts["examNightCost"]> {
  const cur = examNightKeyOf(nowMs), prev = examNightKeyOf(nowMs - D);
  const { data, error } = await sb.rpc("exam_cost_by_night", { p_from: prev, p_to: cur });
  if (error) return null;
  const eye: Record<string, number> = {};
  for (const night of [prev, cur]) {
    try {
      const p = join(resultsDir, `night-oa-${night}.json`);
      if (!existsSync(p)) continue;
      const v = Number(String((JSON.parse(readFileSync(p, "utf8")) as { usd?: unknown }).usd ?? "").replace(/[^0-9.]/g, ""));
      if (Number.isFinite(v)) eye[night] = v;
    } catch { /* 読めなければ引かない（赤に寄る側） */ }
  }
  // 12/26 統括役（竹内さん 12/26 a92080dd・12/25 の晩 $11.83 のうち OpenAI $2.72 を上限に数えて赤）: 試験の OpenAI の余りは実の支払いが増えない＝別に数える。
  //   audit-exam-cost-daily と同じ読み（env local%・gpt-%・晩の窓＝前の晩の JST 12時〜今晩の次の日の JST 12時・2晩で数百行）。読めなければ null（引かない側）
  const fromIso = new Date(Date.parse(`${prev}T12:00:00+09:00`)).toISOString(), toIso = new Date(Date.parse(`${cur}T12:00:00+09:00`) + D).toISOString();
  const oaRows = await fetchAllRowsResult<{ created_at: string; model: string | null; action: string | null; input_uncached: number | null; cache_read: number | null; output_tokens: number | null }>((a, b) =>
    sb.from("llm_usage_logs").select("created_at, model, action, input_uncached, cache_read, output_tokens").like("env", "local%").like("model", "gpt-%").gte("created_at", fromIso).lt("created_at", toIso).order("id").range(a, b),
  { label: "check-improve-flow 試験の OpenAI", max: 20_000 }).catch(() => null);
  const openai = !oaRows || oaRows.error || !oaRows.data ? null : openaiByNightOf(oaRows.data, (r) => altUsageUsd(r));
  return examNightCostFromRows((data ?? []) as Array<{ night: unknown; cat: unknown; usd: unknown }>, [prev, cur], eye, nightCapUsd(), openai);
}

/** ブレインが見送る状態（unfollowed／blocked）で、7日以内のお客様の発言をブレインが読んでいない会話（見送る会話は数十なので軽い読み2本）。
 *  話した後にブロックした正しい会話（ブレインはその発言を読んだ＝brain_full_analyzed_at が発言より後）は数えない（12/23 の a27f2d0a: 12:15 に話し 12:16 にブレイン・その後ブロック） */
export async function talkingWhileSkipped(sb: SupabaseClient, nowMs: number): Promise<Array<{ id8: string; status: string; lastAt: string }> | null> {
  const { data: convs, error } = await sb.from("conversations").select("id, line_status, brain_full_analyzed_at").in("line_status", ["unfollowed", "blocked"]).limit(1000);
  if (error) return null;
  const rows = ((convs ?? []) as Array<{ id: string; line_status: string; brain_full_analyzed_at: string | null }>).map((r) => ({ id: String(r.id), status: r.line_status, brainFullAt: r.brain_full_analyzed_at }));
  if (!rows.length) return [];
  const last = new Map<string, string>();
  const ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 100) {
    const { data: ms, error: me } = await sb.from("messages").select("conversation_id, created_at").in("conversation_id", ids.slice(i, i + 100)).eq("sender", "customer").gte("created_at", new Date(nowMs - 7 * D).toISOString()).limit(2000);
    if (me) return null;
    for (const m of (ms ?? []) as Array<{ conversation_id: string; created_at: string }>) if (!last.has(m.conversation_id) || m.created_at > last.get(m.conversation_id)!) last.set(m.conversation_id, m.created_at);
  }
  return unreadSkippedTalking(rows, last); // ブレインがその発言を読んでいない物だけ
}

/** 最後のお客様の通の時刻（時刻の索引 idx_messages_created_at で新しい順に1行）。竹内さんの YUMA の通も数える＝LINE の受け口が生きている印（2027-01-02 統括役） */
export async function lineSilenceFacts(sb: SupabaseClient): Promise<FlowFacts["lineSilence"]> {
  const { data, error } = await sb.from("messages").select("created_at").eq("sender", "customer").order("created_at", { ascending: false }).limit(1);
  if (error) return null;
  return { lastAt: ((data ?? []) as Array<{ created_at: string }>)[0]?.created_at ?? null };
}

/** 竹内さんへの確認事項の台帳（小さい表・数百行）・答え待ちの作業の数（頭の数だけ）・晩の口の控えのうち台帳に無い行（KB e7d32d21） */
export async function ownerQuestionFacts(sb: SupabaseClient, nowMs: number, pendingFile = join(examCacheRoot(), "owner-questions-pending.json")): Promise<FlowFacts["ownerQuestions"]> {
  const [openQ, lastQ, waitQ, keysQ] = await Promise.all([
    sb.from("owner_questions").select("id, created_at, updated_at, ai_verdict").eq("status", "open").limit(2000), // ai_verdict: 2027-01-01 統括役（#2005 (5'')）決めを引いた印
    sb.from("owner_questions").select("created_at").order("created_at", { ascending: false }).limit(1),
    sb.from("work_log").select("id", { count: "exact", head: true }).eq("status", "waiting_owner").gte("created_at", new Date(nowMs - 3 * D).toISOString()),
    sb.from("owner_questions").select("dedupe_key").not("dedupe_key", "is", null).limit(5000),
  ]);
  if (openQ.error || lastQ.error || waitQ.error || keysQ.error) return null;
  const have = new Set(((keysQ.data ?? []) as Array<{ dedupe_key: string }>).map((r) => r.dedupe_key));
  let pending: { rows: number; at: string | null } | null = null;
  if (existsSync(pendingFile)) {
    try {
      const j = JSON.parse(readFileSync(pendingFile, "utf8")) as { at?: string; rows?: Array<{ dedupe_key?: string | null }> };
      // 晩の口は表と照らさずに控えを書く日もある＝台帳にもう入った行（dedupe_key が同じ）は数えない
      pending = { rows: (j.rows ?? []).filter((r) => !r.dedupe_key || !have.has(r.dedupe_key)).length, at: typeof j.at === "string" ? j.at : null };
    } catch { pending = { rows: 0, at: null }; }
  }
  return {
    open: ((openQ.data ?? []) as Array<{ id: string; created_at: string; updated_at: string | null; ai_verdict?: string | null }>).map((r) => ({ id8: String(r.id).slice(0, 8), touchedAt: r.updated_at ?? r.created_at, aiVerdict: r.ai_verdict ?? null })),
    lastCreatedAt: ((lastQ.data ?? []) as Array<{ created_at: string }>)[0]?.created_at ?? null,
    waitingOwner3d: waitQ.count ?? 0,
    pending,
  };
}

/** 竹内さんの指摘の帳面と、7日で設計知見に入れた竹内さんの決定（頭の数だけ・軽い読み・KB 6b99087e）。
 *  決定の数は題【決定】と札「竹内さんの決定」の大きい方（重なりがあるので足さない＝少なめに数える。0 か 0 でないかだけを使う） */
export async function ownerPointerFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["ownerPointers"]> {
  const cut3 = new Date(nowMs - 3 * D).toISOString(), cut7 = new Date(nowMs - 7 * D).toISOString();
  const [oldQ, oldestQ, newQ, kbTitleQ, kbTagQ] = await Promise.all([
    sb.from("owner_pointers").select("id", { count: "exact", head: true }).eq("state", "received").lt("said_at", cut3),
    sb.from("owner_pointers").select("said_at").eq("state", "received").not("said_at", "is", null).order("said_at", { ascending: true }).limit(1),
    sb.from("owner_pointers").select("id", { count: "exact", head: true }).gte("created_at", cut7),
    sb.from("system_design_thinking").select("id", { count: "exact", head: true }).eq("is_current", true).gte("created_at", cut7).like("title", "【決定】%"),
    sb.from("system_design_thinking").select("id", { count: "exact", head: true }).eq("is_current", true).gte("created_at", cut7).contains("tags", ["竹内さんの決定"]),
  ]);
  if (oldQ.error || oldestQ.error || newQ.error || kbTitleQ.error || kbTagQ.error) return null;
  return {
    receivedOld: oldQ.count ?? 0,
    oldestReceivedAt: ((oldestQ.data ?? []) as Array<{ said_at: string }>)[0]?.said_at ?? null,
    created7d: newQ.count ?? 0,
    kbDecisions7d: Math.max(kbTitleQ.count ?? 0, kbTagQ.count ?? 0),
  };
}

/** 本番の配る口（GET /api/station-map・拡張が起動の時に読む物）が今配っている駅でない行（unknown・town:・typo:・not_station）の数。読めなければ null（8秒で切る） */
export async function servedNonStationRows(base = process.env.AUDIT_BASE || "https://sumora-ai-ui.vercel.app", timeoutMs = 8000): Promise<number | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${base}/api/station-map`, { cache: "no-store", signal: ctrl.signal });
    if (!r.ok) return null;
    const j = (await r.json()) as { stations?: Array<{ source?: string | null }> };
    return Array.isArray(j.stations) ? j.stations.filter((row) => !stationMapServable(row)).length : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

// ── 12/23 14時 竹内さんの決め（KB ec8cb2ad 止まりを見逃さない・c6a9eb08 作業の完了はマスト）: 型で数える止まりの見張りの元（軽い読みだけ） ──

/** 2026-12-29 統括役（#2063）: return_to の付いた行と戻り先（数十行の読み2回＋戻り先の試験の印の結果 1回・題は短く切って判定の文にだけ使う） */
export async function returnRowsFacts(sb: SupabaseClient): Promise<ReturnRow[] | null> {
  const { data, error } = await sb.from("work_items").select("id, stage, owner, title, return_to, progress_at, updated_at").not("return_to", "is", null).limit(500);
  if (error) return null;
  const rows = (data ?? []) as Array<{ id: number; stage: string; owner: string | null; title: string | null; return_to: number; progress_at: string | null; updated_at: string | null }>;
  const ids = [...new Set(rows.map((r) => Number(r.return_to)))];
  const to = new Map<number, { id: number; stage: string; owner: string | null; title: string; progressAt: string | null; labelsLandedAt?: string | null }>();
  if (ids.length) {
    const q = await sb.from("work_items").select("id, stage, owner, title, progress_at, updated_at, exam_labels").in("id", ids).limit(500);
    if (q.error) return null;
    const ts = (q.data ?? []) as Array<{ id: number; stage: string; owner: string | null; title: string | null; progress_at: string | null; updated_at: string | null; exam_labels: string[] | null }>;
    // 戻り先が testing で試験の印が全部結果を持ったか（読めない時は今まで通りの「待ち」＝赤にしない側）
    const landed = await landedAtByTarget(sb, ts.map((r) => ({ id: Number(r.id), stage: r.stage, exam_labels: r.exam_labels }))).catch(() => null);
    for (const r of ts) to.set(Number(r.id), { id: Number(r.id), stage: r.stage, owner: r.owner, title: r.title ?? "", progressAt: r.progress_at ?? r.updated_at, labelsLandedAt: landed?.get(Number(r.id)) ?? null });
  }
  return rows.map((r) => ({ id: Number(r.id), stage: r.stage, owner: r.owner, title: r.title ?? "", progressAt: r.progress_at ?? r.updated_at, returnTo: Number(r.return_to), to: to.get(Number(r.return_to)) ?? null }));
}
/** 台帳の building・testing・blocked の行（百行ほど） */
export async function ledgerOpenFacts(sb: SupabaseClient): Promise<LedgerRow[] | null> {
  const { data, error } = await sb.from("work_items").select("id, stage, priority, owner, updated_at, created_at, title").in("stage", ["building", "testing", "blocked"]).limit(2000);
  if (error) return null;
  return ((data ?? []) as Array<{ id: number; stage: string; priority: number | null; owner: string | null; updated_at: string | null; created_at: string; title: string | null }>)
    .map((r) => ({ id: Number(r.id), stage: r.stage, priority: r.priority, owner: r.owner, updatedAt: r.updated_at ?? r.created_at, title: r.title ?? "" }));
}

/** 14日以内に dropped にした行のうち、理由の無い物と、竹内さんの頼みを確認なしで閉じた物（百数十行の読み・KB e5927f92） */
export async function droppedFacts(sb: SupabaseClient, nowMs: number): Promise<{ noReason: NonNullable<FlowFacts["droppedNoReason"]>; ownerUnconfirmed: NonNullable<FlowFacts["ownerDroppedUnconfirmed"]> } | null> {
  const { data, error } = await sb.from("work_items").select("id, title, owner, origin, blocker, next_step").eq("stage", "dropped").gte("updated_at", new Date(nowMs - 14 * D).toISOString()).limit(2000);
  if (error) return null;
  const rows = (data ?? []) as Array<{ id: number; title: string; owner: string | null; origin: string | null; blocker: string | null; next_step: string | null }>;
  const pick = (xs: typeof rows) => xs.map((r) => ({ id: Number(r.id), title: r.title ?? "", owner: r.owner })).sort((a, b) => b.id - a.id);
  return { noReason: pick(droppedWithoutReason(rows)), ownerUnconfirmed: pick(ownerDroppedUnconfirmed(rows)) };
}

/** 2026-12-26 統括役（#1837・#1838・KB e237c114・f06c2a00）: 台帳を頁で全部読み（千数百行・題と next_step を含む）、柱の外の開いた行と、7日の数の無い閉じを数える */
export async function pillarLedgerFacts(sb: SupabaseClient, nowMs: number): Promise<{ outside: NonNullable<FlowFacts["pillarOutside"]>; closedNoMeasure: NonNullable<FlowFacts["closedNoMeasure"]>; closedWaiting: number; closedBeforeLine: number; gapFourPoints: NonNullable<FlowFacts["gapFourPoints"]>; closeLine: CloseLineFacts | null; reviewTypes: ReviewTypeLinksFact | null; mapPillar: MapPillarFact; conductorOkWait: ConductorWait[]; balance: FlowBalance; untouched: UntouchedTodo[] } | null> {
  const { data, error } = await fetchAllRowsResult<PillarLedgerRow>((a, b) => sb.from("work_items").select("id,parent_id,stage,origin,title,owner,created_at,done_at,progress_at,updated_at,measured_at,measured_after,next_step,exam_labels").order("id").range(a, b), { label: "work_items（柱の外・数の無い閉じ）" });
  if (error || !data) return null;
  const o = outsidePillars(data, nowMs, OUTSIDE_GRACE_HOURS);
  // 2026-12-30 統括役（#2093・KB e1b48e32）: 線の門。同じ台帳の読みを使い、数で読める線の物差しだけ quality_daily を14日読む（物差しの名前で絞る・線が無ければ読まない）
  const lines = await fetchLineLatest(sb, data.filter(lineTarget).flatMap((r) => parseLine(r.next_step).terms), nowMs).catch(() => null);
  const closeLine = lines && !lines.error ? closeLineFacts(data, lines.latest, nowMs) : null;
  return { outside: { open: o.open, fresh: o.fresh, req: o.req, oldestDays: o.oldestDays }, closedNoMeasure: closedWithoutMeasure(data, nowMs, 7), closedWaiting: closedWaiting(data, nowMs, 7).length, closedBeforeLine: closedBeforeLine(data, nowMs, 7).length, gapFourPoints: closedGapsWithoutFourPoints(data, nowMs), closeLine, reviewTypes: reviewTypeLinkFacts(data, nowMs), mapPillar: mapPillarFacts(data, nowMs), conductorOkWait: conductorWaits(data, nowMs), balance: ledgerFlowBalance(data, nowMs), untouched: untouchedTodos(data, nowMs) };
}

/** 2026-12-26 統括役（#1837 ③・KB e237c114）: 弱い所の表（数百行・鍵と分野と状態と最後に出た日だけ）と、台帳の束の行（題が「弱い所の表: 」の開いた物）を読み、束の無い・古い分野を数える */
export async function weakLinkFacts(sb: SupabaseClient, nowMs: number): Promise<NonNullable<FlowFacts["weakLink"]> | null> {
  const { data, error } = await fetchAllRowsResult<WeakRow>((a, b) => sb.from("brain_weaknesses").select("key,title,area,status,occurrences,last_seen").order("key").range(a, b), { label: "weak-link" });
  if (error || !data) return null;
  const bundles = weaknessBundles(data, nowMs);
  // 2026-12-31 作業員W2（#1874）: 結びは todo でない束の行の updated_at を進めない＝新しさは next_step の塊の数えの時刻でも見る（weakBundleGaps）
  const { data: open, error: oe } = await sb.from("work_items").select("title,updated_at,next_step").like("title", `${WEAK_TITLE_HEAD}%`).not("stage", "in", "(on,done,dropped)").order("id").range(0, 199);
  if (oe) return null;
  return { active: bundles.reduce((s, b) => s + b.active.length, 0), areas: bundles.length, gaps: weakBundleGaps(bundles, (open ?? []) as Array<{ title: string; updated_at: string | null; next_step: string | null }>, nowMs) };
}

/** 2026-12-26 統括役（#1881 ②④・KB 931ffc7f）: 夜の決めの数えが書いた「台帳の行の無い決め」の数（quality_daily core:decision_floating の一番新しい日の1行） */
export async function decisionFloatingFacts(sb: SupabaseClient): Promise<NonNullable<FlowFacts["decisionFloating"]> | null> {
  const { data, error } = await sb.from("quality_daily").select("day,value,n").eq("metric", "core:decision_floating").order("day", { ascending: false }).range(0, 0);
  if (error) return null;
  const r = (data ?? [])[0] as { day: string; value: number | string | null; n: number | null } | undefined;
  if (!r || r.value == null) return null;
  return { value: Number(r.value), n: r.n ?? null, day: String(r.day).slice(0, 10) };
}

/** 2026-12-31 統括役（#1608 ①）: 夜の数えが書いた「宙に浮いたスイッチ」の数（quality_daily core:switch_off_orphan の一番新しい日の1行） */
/** 2027-01-01 統括役（#2234・#2233 S0）: 放置の地図の数（quality_daily backlog:* の直近10日・行列ごとの一番新しい日と7日前）。読めなければ null */
/** 2027-01-01 統括役（#2236）: 自律の輪の証拠（名簿の物差しの名前だけ・直近10日・日の新しい順＝最初に出た行が一番新しい） */
export async function loopAutonomyFacts(sb: SupabaseClient, nowMs: number): Promise<NonNullable<FlowFacts["loopAutonomy"]> | null> {
  const metrics = [...new Set(LOOP_JUNCTIONS.flatMap((j) => (j.evidence ? [j.evidence.metric] : [])))];
  const since = new Date(nowMs + 9 * 3_600_000 - 10 * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await sb.from("quality_daily").select("day,metric,detail").in("metric", metrics).eq("scope", "all").gte("day", since).order("day", { ascending: false }).range(0, 999);
  if (error) return null;
  const latest = new Map<string, JunctionRow>();
  for (const r of (data ?? []) as Array<{ day: string; metric: string; detail: unknown }>) {
    if (!latest.has(r.metric)) latest.set(r.metric, { day: String(r.day).slice(0, 10), detail: r.detail && typeof r.detail === "object" ? (r.detail as Record<string, unknown>) : null });
  }
  return { junctions: LOOP_JUNCTIONS, latest };
}

/** 2027-01-02 作業員W1（#2293・#2283 の子・KB 599027c6）: 外れから学ぶ輪の手の事実（軽い読みだけ・LLM 0）。
 *  quality_daily の外れの層の5つの物差しの直近4日（数十行）・rollout_overrides と shadow_targets の全部（数百行）・shadow_brain_runs の直近7日（数百行）。
 *  どちらかが読めなければその半分だけ null（判定は「読めなかった」の？） */
export async function missLearnFacts(sb: SupabaseClient, nowMs: number): Promise<NonNullable<FlowFacts["missLearn"]>> {
  const since4 = new Date(nowMs + 9 * 3_600_000 - 4 * 86_400_000).toISOString().slice(0, 10);
  const metrics = [...MISS_LEARN_LAYER_METRICS.map((m) => m.metric), MISS_LEARN_OWNED_METRIC, ...MISS_LEARN_TOP_METRICS.map((m) => m.metric)];
  const q = await sb.from("quality_daily").select("day,metric,scope,value,n,detail,created_at").in("metric", metrics).gte("day", since4).order("day", { ascending: false }).range(0, 99);
  const qd: MissLearnQdRow[] | null = q.error ? null : ((q.data ?? []) as Array<{ day: string; metric: string; scope: string; value: number | string | null; n: number | null; detail: unknown; created_at: string | null }>).map((r) => ({
    metric: r.metric, scope: r.scope, day: String(r.day).slice(0, 10), value: r.value == null ? null : Number(r.value), n: r.n ?? null,
    atMs: r.created_at ? Date.parse(r.created_at) : null, detail: r.detail && typeof r.detail === "object" ? (r.detail as Record<string, unknown>) : null,
  }));
  const [ov, tg, rs] = await Promise.all([
    sb.from("rollout_overrides").select("switch_name,stage,bucket_key").range(0, 999),
    sb.from("shadow_targets").select("switch_name,stage,target_mark").range(0, 999),
    // 2027-01-02 統括役（supabase-limit-guard）: .range(0, 2999) は1回 1,000行で黙って切れる（14日で約480回＝いずれ越える）→ 頁で読む
    fetchAllRowsResult<Record<string, unknown>>((a, b) => sb.from("shadow_brain_runs").select("id,switch_name,provider,scored_at,created_at,on_marks,conversation_id").gte("created_at", new Date(nowMs - MISS_LEARN_SCORED_DAYS * 86_400_000).toISOString()).order("id").range(a, b), { max: 20_000, label: "shadow_brain_runs" }),
  ]);
  if (ov.error || tg.error || rs.error) return { qd, shadow: null };
  const overrides = (ov.data ?? []) as Array<{ switch_name: string; stage: string; bucket_key?: string | null }>;
  return { qd, shadow: missLearnShadowFactOf({
    overrides, targets: (tg.data ?? []) as Array<{ switch_name: string; stage: string | null; target_mark: string | null }>,
    runs: (rs.data ?? []) as MissLearnShadowRow[], nowMs, isOnFor: (name, cid) => stageOn(name, cid, {}, overrides),
  }) };
}

/** 2027-01-02 統括役（#2253・KB 180ef0ef）: 出口の数の事実。控え（計画・係の印・1本だけの組）はファイル、自動で on の記録と判定が読んだ数は quality_daily の直近14日（数十行）。
 *  DB の読みに失敗した側だけ null（判定は「読めなかった」の？・控えの切れは赤のまま出る） */
export async function exitChainFacts(sb: SupabaseClient, nowMs: number, cacheRoot = examCacheRoot()): Promise<NonNullable<FlowFacts["exitChain"]>> {
  const since = new Date(nowMs + 9 * 3_600_000 - 14 * 86_400_000).toISOString().slice(0, 10);
  const [on, rf] = await Promise.all([
    sb.from("quality_daily").select("day,metric").like("metric", "auto_stage_on:%").gte("day", since).range(0, 499),
    sb.from("quality_daily").select("day,detail").eq("metric", "auto_stage_refusals").eq("scope", "all").gte("day", since).order("day", { ascending: false }).range(0, 0),
  ]);
  const j = ((rf.data ?? []) as Array<{ day: string; detail: { oneOnly?: { read?: number; dropped?: unknown[] }; applySkip?: { codeDefault?: string[] } } | null }>)[0];
  return {
    ...readExitChainFiles(cacheRoot, nowMs),
    autoOn: on.error ? null : ((on.data ?? []) as Array<{ day: string; metric: string }>).map((r) => ({ day: String(r.day).slice(0, 10), sw: r.metric.slice("auto_stage_on:".length) })),
    judge: rf.error || !j ? null : { day: String(j.day).slice(0, 10), read: j.detail?.oneOnly?.read ?? 0, dropped: j.detail?.oneOnly?.dropped?.length ?? 0, codeDefault: j.detail?.applySkip?.codeDefault ?? [] },
  };
}

/** 2027-01-01 統括役（#2243・KB 47a264e1）: 決めがブレインに届く道の朝の数（quality_daily core:kb_reach_gap の直近10日・一番新しい日と、その6日以上前の一番新しい日）。読めなければ null */
export async function kbReachFacts(sb: SupabaseClient, nowMs: number): Promise<NonNullable<FlowFacts["kbReach"]> | null> {
  const since = new Date(nowMs + 9 * 3_600_000 - 10 * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await sb.from("quality_daily").select("day,value,n,detail").eq("metric", KB_REACH_METRIC).eq("scope", "all").gte("day", since).order("day", { ascending: false }).range(0, 19);
  if (error) return null;
  const rows: KbReachDay[] = ((data ?? []) as Array<{ day: string; value: number | string | null; n: number | null; detail: unknown }>).map((r) => ({ day: String(r.day).slice(0, 10), value: r.value == null ? null : Number(r.value), n: r.n ?? null, detail: r.detail && typeof r.detail === "object" ? (r.detail as KbReachDay["detail"]) : null }));
  const latest = rows[0] ?? null;
  const weekAgo = latest ? rows.find((r) => Date.parse(latest.day) - Date.parse(r.day) >= 6 * 86_400_000) ?? null : null;
  // 2027-01-02 統括役（#2304）: 夜の札付けの数（10日・多くて30行）。読めない時は今までの判定だけ
  const sit = await sb.from("quality_daily").select("day,metric,value,detail").like("metric", "kb_sit:%").eq("scope", "all").gte("day", since).order("day", { ascending: false }).range(0, 49);
  return { latest, weekAgo, sit: sit.error ? null : kbSitWatchOf((sit.data ?? []) as Array<{ day: string; metric: string; value: number | string | null; detail: unknown }>) };
}

export async function backlogMapFacts(sb: SupabaseClient, nowMs: number): Promise<NonNullable<FlowFacts["backlogMap"]> | null> {
  const since = new Date(nowMs + 9 * 3_600_000 - 10 * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await sb.from("quality_daily").select("day,metric,detail").like("metric", "backlog:%").eq("scope", "all").gte("day", since).order("day", { ascending: false }).range(0, 999);
  if (error) return null;
  return { queues: BACKLOG_QUEUES, ...backlogDaysOf((data ?? []) as Array<{ day: string; metric: string; detail: unknown }>) };
}

export async function switchOrphanFacts(sb: SupabaseClient): Promise<NonNullable<FlowFacts["switchOrphan"]> | null> {
  const { data, error } = await sb.from("quality_daily").select("day,value,n").eq("metric", "core:switch_off_orphan").order("day", { ascending: false }).range(0, 0);
  if (error) return null;
  const r = (data ?? [])[0] as { day: string; value: number | string | null; n: number | null } | undefined;
  if (!r || r.value == null) return null;
  return { value: Number(r.value), n: r.n ?? null, day: String(r.day).slice(0, 10) };
}

/** 2026-12-31 統括役（#1608 の部品の2つ目）: 夜の数えが書いた「宙に浮いた物差し」の族の数（quality_daily core:metric_floating の一番新しい日の1行・n＝直近7日に書かれた族の数） */
export async function metricFloatingFacts(sb: SupabaseClient): Promise<NonNullable<FlowFacts["metricFloating"]> | null> {
  const { data, error } = await sb.from("quality_daily").select("day,value,n").eq("metric", "core:metric_floating").order("day", { ascending: false }).range(0, 0);
  if (error) return null;
  const r = (data ?? [])[0] as { day: string; value: number | string | null; n: number | null } | undefined;
  if (!r || r.value == null) return null;
  return { value: Number(r.value), n: r.n ?? null, day: String(r.day).slice(0, 10) };
}

/** 2027-01-02 統括役（work_log_unclosed・01/02 00:38 の赤 576）: 途中のまま3日を超えた作業の作業名の「#番号」の行の段（id と段だけ・200ずつ）。読めなければ null */
export async function threadLedgerFacts(sb: SupabaseClient, threads: ThreadLast[] | null, nowMs: number): Promise<Record<string, string> | null> {
  if (!threads) return null;
  const ids = [...new Set(silentThreadsOf(threads, nowMs).flatMap((t) => taskLedgerIds(t.task)))];
  const out: Record<string, string> = {};
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb.from("work_items").select("id, stage").in("id", ids.slice(i, i + 200));
    if (error) return null;
    for (const r of (data ?? []) as Array<{ id: number; stage: string }>) out[String(r.id)] = r.stage;
  }
  return out;
}

/** work_log の作業ごとの最後の行（全部で千行ほど・1,000行ずつ・名前と状態と時刻だけ） */
export async function threadFacts(sb: SupabaseClient, maxRows = 20_000): Promise<ThreadLast[] | null> {
  const rows: Array<{ task: string; status: string; created_at: string; actor: string | null }> = [];
  for (let from = 0; from < maxRows; from += 1000) {
    const { data, error } = await sb.from("work_log").select("task, status, created_at, actor").order("created_at", { ascending: false }).range(from, from + 999);
    if (error) return null;
    const page = (data ?? []) as typeof rows;
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return lastLineByTask(rows);
}

/** 今の作業員＝3日以内に work_log に書いた名（actor）のうち building・testing の行を持つ物（統括役は除く）。
 *  最後の動き＝その名の work_log の最後の行と台帳の更新の新しい方。台帳の更新だけで今の作業員に数えない
 *  （12/23: 棚卸しが作業員A の行に触れて、もういない作業員A が「3時間前に動いた」に見えた）
 *  2026-12-25 作業員W1（#1701 (ii)・統括役 12/25 10:07）: 3日の名は並び（id）を付けて 1,000行ずつ頁で読む（前の .limit(5000) は1回 1,000行で静かに切れ、
 *  並びも無いのでどの名が落ちるか決まらなかった・12/25 10時の本番で3日 915行＝もうすぐ切れる所）。名の比べと最後の動きは stall-detectors の workersOf
 *  （normalizeActor で「W1」と「作業員W1」を1つに・名ごとの work_log の読みは無くした＝3日の読みの一番新しい行と同じ値） */
export async function workerFacts(sb: SupabaseClient, nowMs: number, ledger: LedgerRow[] | null): Promise<FlowFacts["workers"]> {
  if (!ledger) return null;
  const since = new Date(nowMs - 3 * D).toISOString();
  const { data: recent, error: re } = await fetchAllRowsResult((from, to) => sb.from("work_log").select("actor, created_at").gte("created_at", since).not("actor", "is", null).order("id").range(from, to), { max: 20_000, label: "work_log（3日の名）" });
  if (re) return null;
  return workersOf((recent ?? []) as Array<{ actor: string | null; created_at: string | null }>, ledger);
}

/** quality_daily の日ごとの行の数（JST の昨日から15日・頭の数だけ）と、昨日・多い日の物差しの種類 */
export async function metricFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["metrics"]> {
  const jstDay = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 10);
  const days = Array.from({ length: 15 }, (_, i) => jstDay(nowMs - (i + 1) * D));
  const counts = await Promise.all(days.map((day) => sb.from("quality_daily").select("metric", { count: "exact", head: true }).eq("day", day)));
  if (counts.some((c) => c.error)) return null;
  const rows = days.map((day, i) => ({ day, rows: counts[i].count ?? 0 }));
  const r = metricsFlow(rows);
  const families = async (day: string | null) => {
    if (!day) return null;
    const { data, error } = await sb.from("quality_daily").select("metric").eq("day", day).limit(5000);
    if (error) return null;
    return [...new Set(((data ?? []) as Array<{ metric: string }>).map((x) => metricFamily(String(x.metric))))].sort();
  };
  const [lastFamilies, baseFamilies] = r ? await Promise.all([families(r.lastDay), families(r.baseDay)]) : [null, null];
  return { days: rows, lastFamilies, baseFamilies };
}

/** 2026-12-25 作業員W2（台帳 #473）: 芯の物差し（quality_daily の metric が core:）の JST の今日から8日の行の数（頭の数）と、行のある新しい2日の物差しの名前（1日 70行ほど・上限 500） */
export async function coreRowFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["coreRows"]> {
  const jstDay = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 10);
  const days = Array.from({ length: 8 }, (_, i) => jstDay(nowMs - i * D));
  const counts = await Promise.all(days.map((day) => sb.from("quality_daily").select("metric", { count: "exact", head: true }).eq("day", day).like("metric", "core:%")));
  if (counts.some((c) => c.error)) return null;
  const rows = days.map((day, i) => ({ day, rows: counts[i].count ?? 0 }));
  const withRows = rows.filter((x) => x.rows > 0).slice(0, 2);
  const names = await Promise.all(withRows.map((x) => sb.from("quality_daily").select("metric").eq("day", x.day).like("metric", "core:%").limit(500)));
  const nameOf = (i: number) => (names[i] && !names[i].error ? [...new Set(((names[i].data ?? []) as Array<{ metric: string }>).map((m) => String(m.metric)))].sort() : null);
  return { days: rows, latestNames: withRows.length >= 1 ? nameOf(0) : null, prevNames: withRows.length >= 2 ? nameOf(1) : null };
}

/** 第2の竹内の取り込み（12/24 W1・台帳 #1613）: 毎日の回（second-takeuchi-data の result_json.import）・記録の数・採点待ちの予想。表が無ければ null（頭の数だけ・全件は読まない）
 *  12/24 夜 W1（#1635）: 毎日の回の種類ごとの数え（result_json.coverage・新しい10回）も返す（second_takeuchi_coverage の判定） */
export async function secondTakeuchiFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["secondTakeuchi"]> {
  const iso = (ms: number) => new Date(ms).toISOString();
  // 2026-12-28 統括役（#2009）: 形の崩れ2つも数える（頭の数だけ・全件は読まない）。読めなければ null（判定は今まで通り）
  const VERDICT_NAMES = '("当たり","外れ:軸","外れ:原則","はみ出し","任せた")';
  const [runsQ, recQ, rec7Q, openQ, brokenQ, oddQ] = await Promise.all([
    sb.from("cron_run_logs").select("started_at, import_ok:result_json->import->>ok, import_err:result_json->import->>error, coverage:result_json->coverage").eq("cron_name", "second-takeuchi-data").order("started_at", { ascending: false }).limit(10),
    sb.from("takeuchi_records").select("id", { count: "exact", head: true }),
    sb.from("takeuchi_records").select("id", { count: "exact", head: true }).gte("ingested_at", iso(nowMs - 7 * D)),
    // 2026-12-31 統括役（流れの詰まり second_takeuchi_import・#2177）: 任せた問い（verdict null・verdict_by owner_verdict＝採点済み）は採点待ちに数えない
    sb.from("takeuchi_predictions").select("id", { count: "exact", head: true }).eq("predicted_by", "oq.ai_verdict").is("verdict", null).is("verdict_by", null)
      .not("resolved_at", "is", null).lt("resolved_at", iso(nowMs - 3 * D)).gte("resolved_at", iso(nowMs - 14 * D)),
    sb.from("owner_questions").select("id", { count: "exact", head: true }).eq("status", "answered").or("answer.is.null,answered_at.is.null").gte("updated_at", iso(nowMs - 30 * D)),
    sb.from("owner_questions").select("id", { count: "exact", head: true }).eq("status", "answered").like("ai_verdict", "予想:%")
      .not("owner_verdict", "is", null).not("owner_verdict", "in", VERDICT_NAMES).gte("answered_at", iso(nowMs - 14 * D)),
  ]);
  if (recQ.error || openQ.error) return null;
  const runs = runsQ.error ? [] : ((runsQ.data ?? []) as Array<{ started_at: string; import_ok: string | null; import_err: string | null; coverage?: unknown }>);
  const lastOk = runs.find((r) => r.import_ok === "true");
  const last = runs.find((r) => r.import_ok != null || r.import_err != null);
  return {
    lastImportOkAt: lastOk?.started_at ?? null,
    lastImportError: last && last.import_ok !== "true" ? last.import_err ?? "import.ok が true でない" : null,
    records: recQ.count ?? 0, records7d: rec7Q.error ? null : rec7Q.count ?? 0, unscored3d: openQ.count ?? 0,
    coverage: runsQ.error ? null : runs.map((r) => ({ at: r.started_at, coverage: r.coverage ?? null })),
    brokenAnswered: brokenQ.error ? null : brokenQ.count ?? 0,
    oddVerdict: oddQ.error ? null : oddQ.count ?? 0,
  };
}

/** 朝の報告の竹内さんの番の物差しの n（12/24 W1・#1600）: quality_daily の scope=takeuchi・OWNER_TURN_MEASURES の metric だけ・主の日の10日（1日に7行まで＝70行ほど）。
 *  名前の表は stall-detectors（上の import の行は W2 も足すので、ここは中で読む） */
export async function ownerTurnNFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["ownerTurnN"]> {
  const { OWNER_TURN_MEASURES } = await import("./lib/stall-detectors");
  const metrics = [...new Set(Object.values(OWNER_TURN_MEASURES).flat())];
  const since = new Date(nowMs + 9 * H - 10 * D).toISOString().slice(0, 10);
  const { data, error } = await sb.from("quality_daily").select("day, metric, n").eq("scope", "takeuchi").in("metric", metrics).gte("day", since)
    .order("day", { ascending: false }).order("metric").range(0, 999);
  if (error) return null;
  const by = new Map<string, Record<string, number | null>>();
  for (const r of (data ?? []) as Array<{ day: string; metric: string; n: number | null }>) by.set(r.day, { ...(by.get(r.day) ?? {}), [r.metric]: r.n });
  return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([day, n]) => ({ day, n }));
}

/** 見込みの突き合わせが判定できているか（12/24 W1・#1591・統括役の決め 2・C 確かめ）: 見込みのある台帳の行（約200行・本文は読まない）と、今の物差しの8日の行だけ。
 *  数え方の純関数は scripts/lib/forecast-watch-turns.ts（forecastHealthOf・thinStreakOf・上の import の行は W2 も足すので、ここは中で読む） */
export async function forecastHealthFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["forecastHealth"]> {
  const [fw, { MIN_N }, { fetchAllRowsResult }] = await Promise.all([import("./lib/forecast-watch-turns"), import("../app/lib/metric-map"), import("./lib/fetch-all-rows")]);
  type Row = { forecast_metric: string | null; forecast_verdict: string | null; forecast_gap_note: string | null; forecast_start_at: string | null; forecast_window_days: number | null; forecast_checks: Array<{ day: number; value: number | null; n: number | null; verdict: string }> | null; done_at: string | null };
  const { data, error } = await fetchAllRowsResult<Row>((a, b) => sb.from("work_items").select("forecast_metric,forecast_verdict,forecast_gap_note,forecast_start_at,forecast_window_days,forecast_checks,done_at").not("forecast_metric", "is", null).order("id").range(a, b), { label: "flow forecast items", enabled: true });
  if (error) return null;
  const metric = (await fw.forecastWatchTurnsOn().catch(() => false)) ? fw.WATCH_FORECAST_METRIC : fw.CONDUCTOR_AIX_METRIC;
  const since = new Date(nowMs + 9 * H - 8 * D).toISOString().slice(0, 10);
  const { data: q, error: qe } = await sb.from("quality_daily").select("day, n").eq("metric", metric).eq("scope", "all").gte("day", since).order("day", { ascending: false }).range(0, 49);
  if (qe) return null;
  return { metric, minN: MIN_N, ...fw.forecastHealthOf(data ?? [], nowMs), nDays: ((q ?? []) as Array<{ day: string; n: number | string | null }>).map((r) => ({ day: r.day, n: r.n == null ? null : Number(r.n) })) };
}

/** 書き手の流れ先を決める元（手元のファイルだけ・DB なし）: 晩の一覧の台本の道・朝の自己改善と係の台本の文・vercel.json の cron の名 */
export function writerRunnersOf(root = process.cwd()): { nightPaths: string[]; runnerSrc: string; cronNames: string[] } {
  const read = (p: string) => { try { return readFileSync(join(root, p), "utf8"); } catch { return ""; } };
  const nightPaths = nightZeroCostSteps("x.json").map((s) => s.args[0]);
  const runnerSrc = ["scripts/self-improve.ts", "scripts/exam-conductor.ts"].map(read).join("\n");
  let cronNames: string[] = [];
  try {
    const v = JSON.parse(read("vercel.json") || "{}") as { crons?: Array<{ path?: string }> };
    cronNames = (v.crons ?? []).map((c) => String(c.path ?? "").split("?")[0].split("/").filter(Boolean).pop() ?? "").filter(Boolean);
  } catch { /* 読めなければ cron は無い扱い（流れ先は unknown に寄る） */ }
  return { nightPaths, runnerSrc, cronNames };
}

/**
 * 物差しの族ごとの書かれた日（2026-12-24 作業員W2・統括役 12/24 10:50・KB 9e0ef8e5）。軽い読み: 今日＋前の14日を1日ずつ day で絞り metric だけ（1000行ずつ）。
 *   控え（exam-cache/metric-family-days.json・45日）と合わせる＝窓の14日を出た族も、止まってから30日（退いた扱い）までは見え続ける（窓を出ただけで緑に戻り台帳が閉じない）。
 *   1〜2日しか無い止まりの候補の族だけ、窓の前の16日を族ごとに1回読み足す（同じ日に読み足した族は控えで飛ばす・例: 毎朝の cost:* は窓の中では 12/11 の1日だけ）。
 *   止まりの候補の族は、最後の日の行の source（書き手）を1行だけ読む（day で絞る）。族の名が英数字と _ - でない物は読み足さない
 */
export async function metricFamilyFacts(sb: SupabaseClient, nowMs: number, cacheFile = join(examCacheRoot(), "metric-family-days.json"), root = process.cwd()): Promise<FlowFacts["metricFamilies"]> {
  const jstDay = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 10);
  const refDay = jstDay(nowMs - D);
  const days = Array.from({ length: 15 }, (_, i) => jstDay(nowMs - i * D));
  const fresh: FamilyDays = {}, thinFresh: FamilyDays = {};
  const readDay = async (day: string): Promise<boolean> => {
    for (let from = 0; from < 20_000; from += 1000) {
      const { data, error } = await sb.from("quality_daily").select("metric").eq("day", day).order("metric").range(from, from + 999);
      if (error) return false;
      for (const r of (data ?? []) as Array<{ metric: string }>) { const xs = ((isThinDayMetric(String(r.metric)) ? thinFresh : fresh)[metricFamily(String(r.metric))] ??= []); if (!xs.includes(day)) xs.push(day); }
      if ((data ?? []).length < 1000) return true;
    }
    return true;
  };
  for (let i = 0; i < days.length; i += 5) if ((await Promise.all(days.slice(i, i + 5).map(readDay))).some((ok) => !ok)) return null;
  let memo: { days?: FamilyDays; thin?: FamilyDays; lookedBack?: Record<string, string> } = {};
  try { if (existsSync(cacheFile)) memo = JSON.parse(readFileSync(cacheFile, "utf8")) as typeof memo; } catch { memo = {}; }
  let merged = mergeFamilyDays(memo.days ?? null, fresh, refDay);
  const thin = mergeFamilyDays(memo.thin ?? null, thinFresh, refDay);
  const lookedBack: Record<string, string> = Object.fromEntries(Object.entries(memo.lookedBack ?? {}).filter(([, d]) => d === refDay));
  const safe = (f: string) => /^[A-Za-z0-9_-]+$/.test(f);
  const famFilter = (f: string) => `metric.eq.${f},metric.like.${f}:*`;
  const windowStart = days[days.length - 1];
  const backFrom = new Date(Date.parse(`${refDay}T00:00:00Z`) - FAMILY_RETIRE_DAYS * D).toISOString().slice(0, 10);
  for (const x of familyStalls(merged, refDay).filter((s) => s.state === "once" && safe(s.family) && lookedBack[s.family] !== refDay).slice(0, 20)) {
    // 2026-12-26 統括役（上限の門・1000ちょうど）: .limit(1000) は1回の読みで黙って切れる＝頁で全部読む（族の行は日×名で1000を超えうる・id で並びを固める）
    const { data, error } = await fetchAllRowsResult<{ day: string; metric: string }>((a, b) => sb.from("quality_daily").select("day,metric").gte("day", backFrom).lt("day", windowStart).or(famFilter(x.family)).order("day", { ascending: false }).order("id").range(a, b), { label: "flow family back" });
    if (error) continue;
    const add = [...new Set(((data ?? []) as Array<{ day: string; metric: string }>).filter((r) => metricFamily(String(r.metric)) === x.family && !isThinDayMetric(String(r.metric))).map((r) => r.day))];
    if (add.length) merged = mergeFamilyDays(merged, { [x.family]: add }, refDay);
    lookedBack[x.family] = refDay;
  }
  try { writeFileSync(cacheFile, JSON.stringify({ at: new Date(nowMs).toISOString(), refDay, days: merged, thin, lookedBack })); } catch { /* 控えが書けなくても続ける */ }
  const runners = writerRunnersOf(root);
  const writers: Record<string, FamilyWriter> = {};
  for (const x of familyStalls(merged, refDay, { thin }).filter((s) => (s.state === "stalled" || s.state === "once") && safe(s.family)).slice(0, 40)) {
    const { data, error } = await sb.from("quality_daily").select("metric,source").eq("day", x.lastDay).or(famFilter(x.family)).limit(20);
    if (error) continue;
    const row = ((data ?? []) as Array<{ metric: string; source: string | null }>).find((r) => metricFamily(String(r.metric)) === x.family);
    writers[x.family] = writerWhereOf(row?.source ?? null, runners);
  }
  return { refDay, days: merged, thin, writers };
}

/** cron_run_logs の名前の一覧（索引 cron_name を1歩ずつ飛ぶ＝名前の数＋1回の小さい読み・全件は読まない）。1日は控えを使う */
export async function cronNames(sb: SupabaseClient, nowMs: number, cacheFile = join(examCacheRoot(), "cron-run-names.json")): Promise<string[] | null> {
  try {
    if (existsSync(cacheFile)) {
      const j = JSON.parse(readFileSync(cacheFile, "utf8")) as { at?: string; names?: string[] };
      if (j.at && Array.isArray(j.names) && nowMs - Date.parse(j.at) < D) return j.names;
    }
  } catch { /* 控えが壊れていれば読み直す */ }
  const names: string[] = [];
  let last: string | null = null;
  for (let i = 0; i < 500; i++) {
    let q = sb.from("cron_run_logs").select("cron_name").not("cron_name", "is", null).order("cron_name", { ascending: true }).limit(1);
    if (last !== null) q = q.gt("cron_name", last);
    const { data, error } = await q;
    if (error) return null;
    const n = ((data ?? []) as Array<{ cron_name: string }>)[0]?.cron_name;
    if (n === undefined) break;
    names.push(n);
    last = n;
  }
  try { writeFileSync(cacheFile, JSON.stringify({ at: new Date(nowMs).toISOString(), names }, null, 1)); } catch { /* 控えが書けなくても続ける */ }
  return names;
}

/** cron_run_logs の行を回にする。--only の回（部分の回・result_json.only がある＝self-improve の --only=policy 等）は数えない。
 *  12/24 W1: 12/23 に手で回した --only=policy の5回で self-improve の「いつもの間隔」が2時間に縮み、「止まっている」の偽の赤が出た
 *  （26時間の行 self_improve_success_26h と同じ物差し＝全部の回だけ）。終わりも ok も無いまま30分を超えた回は落ちた扱い（時間切れ） */
//  12/24 W1（統括役）: withCronLog が書く trigger のある回は schedule（Vercel の cron が呼んだ回）だけ数える＝手で呼んだ回で間隔が縮まない。trigger の無い回（前の行・自前で書く仕事）は今まで通り。
//    schedule の回が1つも無い仕事は manual も外さない（見分けが効いていない時に全部を落として「止まった」の偽の赤にしない）
export function cronRunsOf(rows: ReadonlyArray<{ started_at: string; finished_at: string | null; ok: boolean | null; only?: string | null; trigger?: string | null }>, nowMs: number): CronRun[] {
  const hasSchedule = rows.some((r) => r.trigger === "schedule");
  return rows.filter((r) => !r.only && (!hasSchedule || r.trigger !== "manual")).map((r) => ({
    at: r.started_at,
    ok: !(r.ok === false || (r.ok === null && !r.finished_at && nowMs - Date.parse(r.started_at) > 30 * 60_000)),
    // 2026-12-31 統括役（#2165・cron_near_limit）: 終わった回のかかった秒（上限の手前の見張りが読む・終わりの無い回は null）
    sec: r.finished_at ? Math.max(0, (Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000) : null,
  }));
}

/** 2026-12-26 統括役（#1888・KB ec2da13e「直し済みの古い赤」）: 閉じていない台帳の行の next_step にある
 *  「直し済み: <cron の名前か route> <sha> MM/DD HH:MM（MM/DD HH:MM の回で見る）」を読む（work_items の ilike の1回・200行まで）。
 *  コミットの文を grep で探すと外れる（12/26 に別の直しを拾い・本当の直し 775979450 を拾わなかった）ので、直した人が台帳に1行書く形にした */
export async function cronFixNoteFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["cronFixNotes"]> {
  const { data, error } = await sb.from("work_items").select("id, next_step").ilike("next_step", "%直し済み%").not("stage", "in", "(done,dropped)").order("id").range(0, 199);
  if (error) return null;
  return ((data ?? []) as Array<{ id: number; next_step: string | null }>).flatMap((r) => parseCronFixNotes(r.next_step ?? "", nowMs, r.id));
}

/** 2026-12-26 統括役（#1888・KB 79dca53b）: 7日に答えた確認事項（500まで）と source_ref の台帳の行（段・持ち主・進みの時刻・next_step の最後の書き込みの印・柱の入れ物か）。小さい表の読み2回 */
export async function ownerAnswerFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["ownerAnswers"]> {
  const { data, error } = await sb.from("owner_questions").select("id, answered_at, source_ref").eq("status", "answered").gte("answered_at", new Date(nowMs - 7 * D).toISOString()).order("answered_at", { ascending: false }).range(0, 499);
  if (error) return null;
  const answered = ((data ?? []) as Array<{ id: string; answered_at: string | null; source_ref: string | null }>).filter((q) => q.answered_at);
  const pairs = answered.flatMap((q) => ledgerIdsOfRef(q.source_ref).map((item) => ({ q8: String(q.id).slice(0, 8), answeredAt: q.answered_at as string, item })));
  // 2027-01-02 統括役（#2026）: 答え待ちの行の blocker が答えの出た問いの頭8字を書いていれば、source_ref が親だけを指していてもその行も見る（小さい表の読み1回）
  const wo = await sb.from("work_items").select("id, stage, blocker").eq("stage", "waiting_owner").order("id").range(0, 499);
  if (!wo.error) {
    const ansAt = new Map(answered.map((q) => [String(q.id).slice(0, 8).toLowerCase(), q.answered_at as string] as const));
    const seen = new Set(pairs.map((p) => `${p.q8}|${p.item}`));
    for (const p of blockerQuestionPairs((wo.data ?? []) as Array<{ id: number; stage: string; blocker: string | null }>, [...ansAt.keys()])) {
      if (seen.has(`${p.q8}|${p.item}`)) continue;
      seen.add(`${p.q8}|${p.item}`);
      pairs.push({ q8: p.q8, answeredAt: ansAt.get(p.q8) as string, item: p.item });
    }
  }
  if (!pairs.length) return [];
  const w = await sb.from("work_items").select("id, stage, owner, progress_at, next_step, parent_id, title").in("id", [...new Set(pairs.map((p) => p.item))]);
  if (w.error) return null;
  const by = new Map(((w.data ?? []) as Array<{ id: number; stage: string; owner: string | null; progress_at: string | null; next_step: string | null; parent_id: number | null; title: string | null }>).map((r) => [r.id, r] as const));
  return pairs.flatMap((p) => {
    const r = by.get(p.item);
    return r ? [{ q8: p.q8, answeredAt: p.answeredAt, item: { id: r.id, stage: r.stage, owner: r.owner, progressAt: r.progress_at, lastStampAt: latestStampOf(r.next_step, nowMs), pillar: r.parent_id == null && /^【絶対・柱/.test(r.title ?? "") } }] : [];
  });
}

/** 2027-01-02 統括役（#2026 の続き・KB 79dca53b）: 閉じていない行の blocker × 確認事項の状態（小さい表の読み2回・確認事項は全部〔1回 1000 行の上限を越えても fetchAllRowsResult で続けて読む〕・blocker のある行 1000 まで） */
export async function questionBlockerFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["questionBlockers"]> {
  type QRow = { id: string; status: string | null; answered_at: string | null };
  const q = await fetchAllRowsResult<QRow>((f, t) => sb.from("owner_questions").select("id, status, answered_at").order("id").range(f, t) as unknown as PromiseLike<{ data: QRow[] | null; error: { message: string } | null }>, { label: "owner_questions" });
  if (q.error) return null;
  const w = await sb.from("work_items").select("id, stage, owner, blocker").not("blocker", "is", null).not("stage", "in", "(done,dropped,on,passed)").order("id").range(0, 999);
  if (w.error) return null;
  const qs = (q.data ?? []).map((r) => ({ q8: String(r.id).slice(0, 8).toLowerCase(), status: String(r.status ?? ""), answeredAt: r.answered_at ?? null }));
  return { rows: staleQuestionBlockers((w.data ?? []) as Array<{ id: number; stage: string; owner: string | null; blocker: string | null }>, qs, nowMs) };
}

/** 名前ごとの新しい60回（索引 (cron_name, started_at desc) で読む・10本ずつ・--only の回は読む所で外す＝cronRunsOf でも外す） */
export async function cronFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["cronJobs"]> {
  const names = await cronNames(sb, nowMs);
  if (!names) return null;
  const out: NonNullable<FlowFacts["cronJobs"]> = [];
  for (let i = 0; i < names.length; i += 10) {
    const part = names.slice(i, i + 10);
    const res = await Promise.all(part.map((name) => sb.from("cron_run_logs").select("started_at, finished_at, ok, only:result_json->>only, trigger:result_json->>trigger").eq("cron_name", name).is("result_json->>only", null).order("started_at", { ascending: false }).limit(60)));
    for (let k = 0; k < part.length; k++) {
      if (res[k].error) return null;
      const runs = cronRunsOf((res[k].data ?? []) as Array<{ started_at: string; finished_at: string | null; ok: boolean | null; only: string | null; trigger: string | null }>, nowMs);
      out.push({ name: part[k], runs, sameHourDays: needsSameHourProbe(runs) ? await sameHourDaysOf(sb, part[k], nowMs) : null });
    }
  }
  return out;
}

/** 2026-12-31 統括役（#2165・cron_near_limit）: cron の route の上限の秒（export const maxDuration）。名前→秒。
 *  置き場は app/api/cron/<名前>/route.ts と、vercel.json の crons の道（/api/cleanup-images 等・名前は道の最後の区切り）。
 *  書いていない route は Vercel の既定（Fluid の 300 秒）。名前は withCronLog・startCronLog の名と同じ置き場の名。読めなければ null */
export function cronRouteLimits(root = process.cwd()): Record<string, number> | null {
  try {
    const out: Record<string, number> = {};
    const put = (name: string, file: string) => {
      if (!name || out[name] !== undefined || !existsSync(file)) return;
      const m = readFileSync(file, "utf8").match(/^export const maxDuration = (\d+);/m);
      out[name] = m ? Number(m[1]) : 300;
    };
    const dir = join(root, "app", "api", "cron");
    for (const name of readdirSync(dir)) put(name, join(dir, name, "route.ts"));
    const vj = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8")) as { crons?: Array<{ path?: string }> };
    for (const c of vj.crons ?? []) {
      const p = String(c.path ?? "").split("?")[0].replace(/^\/+|\/+$/g, "");
      if (!p.startsWith("api/")) continue;
      put(p.split("/").pop() ?? "", join(root, "app", ...p.split("/"), "route.ts"));
    }
    return out;
  } catch { return null; }
}

/** 2026-12-25 統括役（keep-warm の夜の誤った赤）: 前の3日の同じ時刻（±1時間）に回っていた日の数。索引 (cron_name, started_at) の1行の読み × 3。
 *  読めなければ null（cronCadence は今まで通り一日中回る扱い＝止まりを見逃さない側） */
async function sameHourDaysOf(sb: SupabaseClient, name: string, nowMs: number): Promise<number | null> {
  const rs = await Promise.all(sameHourProbeWindows(nowMs, 3).map((w) => sb.from("cron_run_logs").select("started_at").eq("cron_name", name).is("result_json->>only", null).gte("started_at", w.from).lte("started_at", w.to).limit(1)));
  if (rs.some((r) => r.error)) return null;
  return rs.filter((r) => (r.data ?? []).length > 0).length;
}

/** 係の朝の1枚の印（conductor-marks/self-improve-last.json）を読む。無い・読めなければ null。ok・tries が無い古い形はそれぞれ null */
export function selfImproveMarkOf(file = join(examCacheRoot(), "conductor-marks", "self-improve-last.json")): SelfImproveMarkFact | null {
  try {
    if (!existsSync(file)) return null;
    const m = JSON.parse(readFileSync(file, "utf8")) as { day?: unknown; ok?: unknown; tries?: unknown; status?: unknown };
    return { day: typeof m.day === "string" ? m.day : null, ok: typeof m.ok === "boolean" ? m.ok : null, tries: typeof m.tries === "number" ? m.tries : null, status: typeof m.status === "number" ? m.status : null };
  } catch { return null; }
}

/** 毎朝の自己改善の最後の成功（cron_run_logs の self-improve・ok=true・result_json.only が無い回＝全部の回・索引 (cron_name, started_at) で1行）と、
 *  その後に落ちた記録の数（頭の数だけ）・係の印（12/24 W1）。鍵が無く読み込みで落ちた回は行を残さないので、係の印を並べる */
export async function selfImproveFacts(sb: SupabaseClient, markFile?: string): Promise<FlowFacts["selfImprove"]> {
  const { data, error } = await sb.from("cron_run_logs").select("started_at").eq("cron_name", "self-improve").eq("ok", true).is("result_json->>only", null).order("started_at", { ascending: false }).limit(1);
  if (error) return null;
  const lastOkAt = ((data ?? []) as Array<{ started_at: string }>)[0]?.started_at ?? null;
  let q = sb.from("cron_run_logs").select("cron_name", { count: "exact", head: true }).eq("cron_name", "self-improve").eq("ok", false);
  if (lastOkAt) q = q.gt("started_at", lastOkAt);
  const fails = await q;
  return { lastOkAt, failsSinceOk: fails.error ? null : fails.count ?? 0, mark: selfImproveMarkOf(markFile) };
}

/** 毎朝の自己改善の新しい5回（--only でない成功の回）の落ちた節（result_json.sectionFails・無い回は null＝12/24 W2 #1625 より前の回） */
export async function selfImproveSectionFacts(sb: SupabaseClient): Promise<FlowFacts["selfImproveSections"]> {
  const { data, error } = await sb.from("cron_run_logs").select("started_at, result_json").eq("cron_name", "self-improve").eq("ok", true).is("result_json->>only", null).order("started_at", { ascending: false }).limit(5);
  if (error) return null;
  return ((data ?? []) as Array<{ started_at: string; result_json: { sectionFails?: unknown } | null }>).map((r) => ({
    at: r.started_at,
    fails: Array.isArray(r.result_json?.sectionFails) ? (r.result_json!.sectionFails as unknown[]).map((x) => String(x)) : null,
  }));
}

/** 夜の手元の DB の要求の数（quality_daily の db_reads:night の新しい1行・毎朝の1枚が書く・12/24 W2 #1631）。読めない・行が無ければ null（＝？） */
export async function nightDbReadsFacts(sb: SupabaseClient): Promise<FlowFacts["nightDbReads"]> {
  const { data, error } = await sb.from("quality_daily").select("day, value, n, detail").eq("metric", "db_reads:night").eq("scope", "all").order("day", { ascending: false }).limit(1);
  if (error) return null;
  const r = ((data ?? []) as Array<{ day: string; value: number | null; n: number | null; detail: { night?: string; maxHour?: string | null; line?: number; processes?: number } | null }>)[0];
  if (!r) return null;
  return { night: String(r.detail?.night ?? r.day), maxHourN: Number(r.value ?? 0), maxHour: r.detail?.maxHour ?? null, total: Number(r.n ?? 0), line: Number(r.detail?.line ?? 22_000), processes: r.detail?.processes };
}

/** 2026-12-24 作業員W2（#1587 の足し）: 試験の土台（exam-foundation.json）の守りの種類。読めない・種類の数が無い（前の版の土台）時は null（＝？） */
export function examGuardFacts(root = examCacheRoot()): FlowFacts["examGuards"] {
  try {
    const j = JSON.parse(readFileSync(join(root, "exam-foundation.json"), "utf8")) as { at?: string; typedGuards?: boolean; guardKindCounts?: Record<GuardKind, number> | null; rows?: FoundationRow[] };
    if (!j.guardKindCounts) return null;
    const eff2 = (j.rows ?? []).filter((r) => !r.notExam && (r.effN ?? 0) >= 2);
    return { at: j.at ?? null, typedGuards: typeof j.typedGuards === "boolean" ? j.typedGuards : null, counts: j.guardKindCounts, eff2: eff2.length, complete: guardKindSummary(eff2).complete };
  } catch { return null; }
}

/** 古い決め打ちとブレインの毎晩の表（quality_daily rule_vs_brain の新しい1行・晩の費用0の仕事が書く・12/24 W2 #1644）。読めない・行が無ければ null（＝？） */
export async function ruleVsBrainFacts(sb: SupabaseClient): Promise<FlowFacts["ruleVsBrain"]> {
  const { data, error } = await sb.from("quality_daily").select("day, value, n, detail").eq("metric", "rule_vs_brain").eq("scope", "all").order("day", { ascending: false }).limit(1);
  if (error) return null;
  const r = ((data ?? []) as Array<{ day: string; value: number | null; n: number | null; detail: { decisions?: number; problems?: unknown[] } | null }>)[0];
  if (!r) return null;
  return { night: String(r.day), cands: Number(r.value ?? 0), clash: Number(r.n ?? 0), decisions: Number(r.detail?.decisions ?? 0), problems: Array.isArray(r.detail?.problems) ? r.detail!.problems!.map(String) : [] };
}

/** 2026-12-26 作業員W2（#1764 ②）: バックデータの毎朝の点検の行（quality_daily backdata:*・JST の今日から9日）。一番新しい日の行と、その前の7日の行。読めなければ null（＝？）・行が無ければ空（＝赤） */
export async function backdataFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["backdata"]> {
  const today = new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 10);
  const from = new Date(nowMs + 9 * 3_600_000 - 9 * 86_400_000).toISOString().slice(0, 10);
  // 2026-12-26 統括役（上限の門・1000ちょうど）: 9日×backdata:* の行（1日 30行前後）でも、名が増えると1回の読みで黙って切れる＝頁で全部読む
  const { data, error } = await fetchAllRowsResult<{ day: string; metric: string; value: number | null; n: number | null; detail: Record<string, unknown> | null }>((a, b) => sb.from("quality_daily").select("day, metric, value, n, detail").like("metric", "backdata:%").eq("scope", "all").gte("day", from).order("day", { ascending: false }).order("id").range(a, b), { label: "flow backdata" });
  if (error) return null;
  const rows = ((data ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null; detail: Record<string, unknown> | null }>).map((r) => ({ day: String(r.day), metric: r.metric, value: Number(r.value ?? 0), n: Number(r.n ?? 0), detail: r.detail ?? null }));
  const last = rows.length ? rows[0].day : null;
  const prevFrom = last ? new Date(Date.parse(`${last}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10) : null;
  return { today, latest: rows.filter((r) => r.day === last), prev: rows.filter((r) => last !== null && prevFrom !== null && r.day < last && r.day >= prevFrom).map((r) => ({ day: r.day, metric: r.metric, value: r.value })) };
}

/** 2026-12-26 作業員W2（#1834・KB 194847ce）: ブレインの道の時計の物差し（quality_daily・正本 app/lib/brain-clocks.ts の物差しの名だけ・scope=all・JST の今日から9日・頁で全部）。読めなければ null（＝？） */
export async function brainClockFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["brainClocks"]> {
  const today = new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 10);
  const from = new Date(nowMs + 9 * 3_600_000 - 9 * 86_400_000).toISOString().slice(0, 10);
  const metrics = brainClockMetrics();
  if (!metrics.length) return { today, rows: [] };
  const { data, error } = await fetchAllRowsResult<ClockMeterRow>((a, b) => sb.from("quality_daily").select("day, metric, value, n").in("metric", metrics).eq("scope", "all").gte("day", from).order("day", { ascending: false }).order("id").range(a, b), { label: "flow brain clocks" });
  if (error) return null;
  const rows = ((data ?? []) as ClockMeterRow[]).map((r) => ({ day: String(r.day), metric: String(r.metric), value: r.value == null ? null : Number(r.value), n: r.n == null ? null : Number(r.n) }));
  // 2026-12-29 作業員W1（#1964 ①）: スイッチが本番で効いている時だけ行が出る物差しの段（段の表の gate の行だけ1回・読めなければ無し＝段が分からない）
  const gateLive = await brainClockGateLive(sb, brainClockGates(), switchStageSource()).catch(() => null);
  return gateLive ? { today, rows, gateLive } : { today, rows };
}

/** 2026-12-26 作業員W2（#1835 ③・KB 2c377b1d）: 竹内さんとの一致の窓の見込みの元（quality_daily の reply_match と reply_match_28d・scope takeuchi・JST の今日から窓＋3日・1回の読み・数十行）と
 *  全部の記録の物差しの要約（<exam-cache>/full-record-solve（OpenAI は -openai）/summary.json の数だけ・本文は持たない・読みの道は書く側 full-record-solve.ts と同じ）。読めなければ daily null（＝？）・要約が無ければ solve null
 *  2026-12-26 作業員W2（統括役 21:5x の B）: 読むのは物差しの送り先 SOLVE_MEASURE_PROVIDER の要約だけ（1つ・ほかの送り先の要約は混ぜない） */
export async function ownerWindowFacts(sb: SupabaseClient, nowMs: number, root = examCacheRoot()): Promise<FlowFacts["ownerWindow"]> {
  const [{ WINDOW_SPAN_DAYS, solveFlowOf }, { readSolveSummary, SOLVE_MEASURE_PROVIDER }] = await Promise.all([import("./lib/owner-window-ahead"), import("./lib/full-record-solve")]);
  const today = new Date(nowMs + 9 * H).toISOString().slice(0, 10);
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - (WINDOW_SPAN_DAYS + 3) * D).toISOString().slice(0, 10);
  const solve = solveFlowOf(readSolveSummary(root, SOLVE_MEASURE_PROVIDER));
  const { data, error } = await sb.from("quality_daily").select("day, metric, value, n").eq("scope", "takeuchi").in("metric", ["reply_match", "reply_match_28d"]).gte("day", from)
    .order("day", { ascending: false }).order("id").range(0, 999);
  if (error) return { today, daily: null, w28: null, solve };
  const num = (x: unknown) => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
  const rows = (data ?? []) as Array<{ day: string; metric: string; value: unknown; n: unknown }>;
  const w = rows.find((r) => r.metric === "reply_match_28d");
  return { today, daily: rows.filter((r) => r.metric === "reply_match").map((r) => ({ day: String(r.day), n: num(r.n) })), w28: w ? { day: String(w.day), value: num(w.value), n: num(w.n) } : null, solve };
}

/** 2026-12-25 統括役（#1681 段1・W1 の頼み）: 地図まわりの作ったまま off の作戦の表への割り当て。scripts/strategy-builtoff-check.ts と同じ条件・同じ2回の読み（どちらも id の索引）。読めなければ null（＝？） */
export async function strategyBuiltOffFacts(sb: SupabaseClient): Promise<FlowFacts["strategyBuiltOff"]> {
  const rowsQ = await fetchAllRowsResult<BuiltOffRow>((a, b) => sb.from("work_items").select("id,stage,switch_name,area,title").eq("stage", "built_off").order("id").range(a, b), { label: "flow strategy built_off" });
  if (rowsQ.error) return null;
  const rows = rowsQ.data ?? [];
  const knownIds = [...STRATEGY_BUILT_OFF.map((x) => x.id), ...STRATEGY_BUILT_OFF_EXCLUDED.map((x) => x.id)];
  const known = knownIds.length ? await sb.from("work_items").select("id,stage").in("id", knownIds) : { data: [], error: null };
  if (known.error) return null;
  const hit = rows.filter(builtOffMatches);
  const assigned = new Set(STRATEGY_BUILT_OFF.map((x) => x.id)), excluded = new Set(STRATEGY_BUILT_OFF_EXCLUDED.map((x) => x.id));
  return {
    hit: hit.length,
    assigned: hit.filter((r) => assigned.has(Number(r.id))).length,
    excluded: hit.filter((r) => excluded.has(Number(r.id))).length,
    unassigned: builtOffUnassigned(rows).map((r) => Number(r.id)),
    stale: ((known.data ?? []) as Array<{ id: number; stage: string | null }>).filter((r) => r.stage !== "built_off").map((r) => Number(r.id)),
  };
}

/** vercel.json の cron のうち cron_run_logs に名前が無い物（手元の vercel.json を読む・無ければ null） */
export function cronUnloggedFacts(names: string[], vercelJson = join(process.cwd(), "vercel.json")): string[] | null {
  try {
    const v = JSON.parse(readFileSync(vercelJson, "utf8")) as { crons?: Array<{ path?: string }> };
    return unloggedCrons((v.crons ?? []).map((c) => String(c.path ?? "")).filter(Boolean), names);
  } catch { return null; }
}

/**
 * 記録の無い名前を1つずつ読み直す（名前の控えは1日＝今日包んで本番で回った物も控えが古いと「記録が無い」に残る・2026-12-23 作業員W1 #1458）。
 *   名前ごとに limit 1 の小さい読み（索引 cron_name）。読み直しで記録があった物は外し、控えを消して次の回に作り直させる
 */
export async function recheckUnloggedCrons(sb: SupabaseClient, unlogged: string[], cacheFile = join(examCacheRoot(), "cron-run-names.json")): Promise<string[]> {
  const res = await Promise.all(unlogged.map((p) => sb.from("cron_run_logs").select("cron_name").eq("cron_name", p.split("/").filter(Boolean).pop() ?? "").limit(1)));
  const still = unlogged.filter((_, k) => res[k].error || !(res[k].data ?? []).length);
  if (still.length < unlogged.length) { try { unlinkSync(cacheFile); } catch { /* 控えが無くても続ける */ } }
  return still;
}

/** 記録の無い cron を route の文で分ける（包んでいない／GET が無い＝405／包んだがまだ回っていない）。route は app/<path>/route.ts */
export function cronUnloggedSplitFacts(unlogged: string[], root = process.cwd()) {
  return splitUnloggedCrons(unlogged, (path) => { try { return readFileSync(join(root, "app", ...path.split("?")[0].split("/").filter(Boolean), "route.ts"), "utf8"); } catch { return null; } });
}

// 2026-12-23 統括役（竹内さん 12/23「整ってない部分の土台…見つかったら整える」）: 関所の試験（段階の名簿・段階で読む・材料の印の3本）の結果
//   main への push ごとに GitHub Actions（.github/workflows/gate-tests.yml）が流し、gate-result/main の枝に result.txt（1行目 ok／ng）と sha.txt を置く。
//   12/11〜12/23 は main でこの3本が赤のままでも、合流は型の点検（tsc）だけを見ていて誰も気づかなかった。git だけで読む（DB を使わない）
export function gateTestsFacts(cwd = process.cwd()): FlowFacts["gateTests"] {
  const git = (args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60_000 }).trim();
  try {
    try { git(["fetch", "-q", "origin", "main", "gate-result/main"]); } catch { try { git(["fetch", "-q", "origin", "main"]); } catch { /* 取れなくても手元の写しで見る */ } }
    const mainSha = git(["rev-parse", "origin/main"]);
    const mainAt = git(["log", "-1", "--format=%cI", "origin/main"]);
    let text = "";
    try { text = git(["show", "origin/gate-result/main:result.txt"]); } catch { return { state: "missing", sha: null, mainSha, mainAt, lines: [] }; }
    let sha: string | null = null;
    try { sha = git(["show", "origin/gate-result/main:sha.txt"]) || null; } catch { sha = null; }
    const lines = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    return { state: lines[0] === "ok" ? "ok" : "ng", sha, mainSha, mainAt, lines: lines.slice(1, 40) };
  } catch { return null; }
}

/** 本番の口の関数の場所（OPTIONS の X-Vercel-Id の2つ目・Next が返す 204＝中身は動かない・8秒で切る）。読めなければ null */
async function probeFunctionRegion(base: string, route: string, timeoutMs = 8000): Promise<string | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${base}${route}`, { method: "OPTIONS", cache: "no-store", signal: ctrl.signal });
    return functionRegionOfVercelId(r.headers.get("x-vercel-id"));
  } catch { return null; } finally { clearTimeout(t); }
}
/** 書いた設定が本番で効いているか（settings-reach・#1481 W2 12/23）。口の場所は5本ずつ OPTIONS・段の読む所は app の下のコードを読むだけ（DB なし） */
export async function settingsReachFacts(over: ReadonlyArray<{ switch_name: string; stage: string }> | null, base = process.env.AUDIT_BASE || "https://sumora-ai-ui.vercel.app", root = process.cwd()): Promise<FlowFacts["settingsReach"]> {
  const files = readAppFiles(root);
  if (!files.length) return null;
  const decls = regionDeclsOf(root, files);
  const routes = [...new Set(decls.map((d) => d.route))];
  const observed = new Map<string, string | null>();
  for (let i = 0; i < routes.length; i += 5) await Promise.all(routes.slice(i, i + 5).map(async (r) => { observed.set(r, await probeFunctionRegion(base, r)); }));
  const rm = regionMisses(decls, observed);
  const noCtx = over ? noCtxOfTable(over, root, files) : null;
  // 2026-12-23 統括役の頼み②: 口だけ（gated_entry）は本番ログの印（memory/switch_no_ctx_seen.json・48時間まで）で分ける
  const noCtxSeen = readNoCtxSeen(root, Date.now());
  return { regionMiss: rm.miss.map((m) => ({ route: m.route, want: m.want, got: m.got, via: m.via })), regionOk: rm.ok, regionUnknown: rm.unknown, noCtx: noCtx ? noCtx.map((x) => ({ name: x.name, stage: x.stage, how: x.how })) : null, noCtxSeen, extPlacement: readExtensionApiPlacement(root) };
}

// ── 試験の考え方の7つの原則の事実（2026-12-24 作業員W2 #1628・正本 scripts/lib/exam-thinking-canon.ts）────────────────
//   読む物（軽い読みだけ・本文は読まない）: work_items の forecast_verdict（見込みのある行 約200）と exam_labels（スイッチのある行 約600）・
//   設計知見の直近30日の現行の決めの id（約400）・手元の spec.json（約700KB）・exam-cache の JSON（試験の土台・試験の質・退役の見張り・決めと正解の点検）・
//   近さの選びの記録（11MB＝中身は読まず書いた時刻だけ）・晩の出力（night-out の一番新しい晩の台本ごとの先頭の行）
/** 晩の出力の先頭の行（「# 終わりの番号: 0・7秒・2026-12-23T13:31:45.355Z」）から終わりの番号と時刻 */
export function nightOutHeadOf(body: string): { code: number | null; at: string | null } {
  const m = body.match(/^# 終わりの番号: ([^・\r\n]*)・(.*)$/m);
  if (!m) return { code: null, at: null };
  const code = /^-?\d+$/.test(m[1].trim()) ? Number(m[1].trim()) : null;
  const at = m[2].match(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/)?.[0] ?? null;
  return { code, at };
}
const BIG_JSON_BYTES = 2_000_000;
/** exam-cache の JSON を1つ読む（大きい物は中身を読まず書いた時刻だけ）。at＝JSON の at か書いた時刻 */
export function readCacheJson(cache: string, name: string): { json: unknown; at: string | null; missing: string | null } {
  const p = join(cache, name);
  if (!existsSync(p)) return { json: null, at: null, missing: `${name} が無い` };
  try {
    const st = statSync(p);
    const mtime = new Date(st.mtimeMs).toISOString();
    if (st.size > BIG_JSON_BYTES) return { json: null, at: mtime, missing: null };
    const j = JSON.parse(readFileSync(p, "utf8")) as { at?: unknown };
    return { json: j, at: typeof j?.at === "string" ? j.at : mtime, missing: null };
  } catch (e) { return { json: null, at: null, missing: `${name} を読めない（${e instanceof Error ? e.message.slice(0, 60) : String(e)}）` }; }
}
/** 2026-12-25 作業員W2（#1688 の見張り）: 書き手が今の晩の鎖のどこにいて、最後の晩にどこまで流れたか（数の元が無い・古い時だけ読む・読めなければ null）。
 *  名は係と同じ nightOutNameOf を鎖の順に（同じ台本の2回目は -2）。もう流れているはずの晩＝JST 12〜23時は前の晩（22時台は今の晩の最初の台本 約4〜25分がまだ書いていない）・
 *  それ以外は今の晩の鍵。今の晩（current）＝最後の晩が今の晩の鍵で、JST 22時〜翌12時 */
export function writerChainOf(writer: string, nightRoot: string, o: { nowMs?: number; steps?: ReadonlyArray<{ args: readonly string[] }> | null } = {}): ChainRaw | null {
  try {
    const nowMs = o.nowMs ?? Date.now();
    const steps = o.steps ?? nightZeroCostSteps("x.json", { nowMs, env: process.env });
    const used = new Set<string>();
    const names = steps.map((st) => nightOutNameOf(st.args, used));
    const w = nightOutNameOf([writer], new Set());
    const idx = names.indexOf(w);
    const lastNight = existsSync(nightRoot) ? (readdirSync(nightRoot).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().pop() ?? null) : null;
    const has = (n: string | undefined) => !!(lastNight && n && existsSync(join(nightRoot, lastNight, `${n}.txt`)));
    const key = nightKeyOf(nowMs);
    const hJst = new Date(nowMs + 9 * 3_600_000).getUTCHours();
    const due = hJst >= 12 && hJst < 23 ? new Date(Date.parse(`${key}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10) : key;
    return {
      inChain: idx >= 0, ranLast: idx >= 0 && has(w), laterRan: idx >= 0 && names.slice(idx + 1).some((n) => has(n)), finalRan: has(names[names.length - 1]),
      lastNight, current: lastNight === key && !(hJst >= 12 && hJst < 22), behind: !lastNight || lastNight < due,
    };
  } catch { return null; }
}
/** 数の元1つの読み（file＝書いた時刻・night＝一番新しい晩の台本の出力の先頭）。無い・古い時は書き手の鎖の読み chain も（#1688 の見張り） */
export function sourceRawOf(s: SourceSpec, cache: string, nightRoot = join(cache, "night-out"), o: { nowMs?: number; steps?: ReadonlyArray<{ args: readonly string[] }> | null } = {}): SourceRaw {
  const nowMs = o.nowMs ?? Date.now();
  if (s.kind === "file") {
    const r = readCacheJson(cache, s.name);
    const old = r.missing != null || r.at == null || !Number.isFinite(Date.parse(r.at)) || (nowMs - Date.parse(r.at)) / 3_600_000 > s.staleHours;
    return { at: r.at, missing: r.missing, ...(old ? { chain: writerChainOf(s.writer, nightRoot, { nowMs, steps: o.steps }) } : {}) };
  }
  if (s.kind !== "night") return {};
  try {
    if (!existsSync(nightRoot)) return { night: null };
    const night = readdirSync(nightRoot).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().pop() ?? null;
    if (!night) return { night: null };
    const f = join(nightRoot, night, `${nightOutNameOf([s.writer], new Set())}.txt`);
    if (!existsSync(f)) return { night: null, chain: writerChainOf(s.writer, nightRoot, { nowMs, steps: o.steps }) };
    const fd = openSync(f, "r"); const buf = Buffer.alloc(2048); const n = readSync(fd, buf, 0, 2048, 0); closeSync(fd);
    const h = nightOutHeadOf(buf.subarray(0, n).toString("utf8"));
    return { night, code: h.code, at: h.at };
  } catch { return { night: null }; }
}
export async function examThinkingFacts(sb: SupabaseClient, nowMs = Date.now(), o: { cache?: string; root?: string } = {}): Promise<ExamThinkingFacts> {
  const cache = o.cache ?? examCacheRoot();
  const root = o.root ?? process.cwd();
  const since = new Date(nowMs - 30 * D).toISOString();
  const [fc, recent, attach] = await Promise.all([
    // 12/24 19時 W2（#1628 PDCA）: 原則1を 判定できた／細い／待ち に分けるため、突き合わせの記録（forecast_checks）も読む（210行・軽い）
    fetchAllRowsResult<{ forecast_verdict: string | null; forecast_gap_note: string | null; forecast_checks: Array<{ n?: number | null; value?: number | null; verdict?: string | null; at?: string | null }> | null }>((a, b) => sb.from("work_items").select("id, forecast_verdict, forecast_gap_note, forecast_checks").not("forecast_metric", "is", null).order("id").range(a, b), { label: "exam-thinking forecast" }),
    fetchAllRowsResult<{ id: string }>((a, b) => sb.from("system_design_thinking").select("id").eq("is_current", true).or("priority.lte.1,tags.cs.{竹内さんの決定}").gte("created_at", since).order("id").range(a, b), { label: "exam-thinking decisions" }),
    fetchAllRowsResult<{ exam_labels: string[] | null }>((a, b) => sb.from("work_items").select("id, exam_labels").not("switch_name", "is", null).order("id").range(a, b), { label: "exam-thinking ledger" }),
  ]);
  let spec: Array<Record<string, unknown>> | null = null;
  try { const sp = join(root, "scripts", "brain-exam", "spec.json"); if (existsSync(sp)) spec = JSON.parse(readFileSync(sp, "utf8")) as Array<Record<string, unknown>>; } catch { spec = null; }
  const j = (name: string) => readCacheJson(cache, name).json;
  // 2026-12-24 作業員W2（#1625）: 原則5の「使えた1回あたり」の正の額＝毎時の控え（quality_daily の budget:month_sums）の日の差の試験の分（直近14日・数十行）
  const examSpend = await (async () => {
    try {
      const q = await sb.from("quality_daily").select("day, detail").eq("scope", "all").eq("metric", "budget:month_sums").gte("day", new Date(nowMs + 9 * 3_600_000 - 16 * D).toISOString().slice(0, 10)).order("day", { ascending: true }).limit(40);
      return q.error ? null : examSpendOfDays((q.data ?? []) as SnapRow[], { nowMs, days: 14 });
    } catch { return null; } // 読めなければ照らし（回の記録の額）のまま
  })();
  // 12/24 19時 W2（#1628 PDCA・KB d746ec63）: 段が止まったかを見る直近の数（軽い読み5本・どれも数百行まで）。
  //   回った試験の回の名（7日）＝原則6 の activity／自動の段上げ（quality_daily の auto_stage_on:*）・戻し（ops_anomalies の rollout_down）・人の手の段の変更（照らし）・見張りの形＝A の段の点検
  const since7 = new Date(nowMs - 7 * D).toISOString();
  const day7 = new Date(nowMs + 9 * 3_600_000 - 7 * D).toISOString().slice(0, 10);
  const safe = async (q: PromiseLike<{ data: unknown; error: unknown }>): Promise<{ data: Array<Record<string, unknown>> | null; error: unknown }> => {
    try { const r = await q; return { data: Array.isArray(r.data) ? (r.data as Array<Record<string, unknown>>) : null, error: r.error ?? null }; } catch (e) { return { data: null, error: e }; }
  };
  const [runs7, ups, downs, manual, watch, refusals] = await Promise.all([
    // 2026-12-25 統括役（合流・supabase-limit-guard）: limit(5000) は1回 1,000行で切れる＝1,000行ずつ回して読む（下の rollout_overrides も）
    safe(fetchAllRowsResult((from, to) => sb.from("exam_runs").select("label").gte("ran_at", since7).order("id").range(from, to), { max: 5000, label: "exam_runs（7日）" })),
    safe(sb.from("quality_daily").select("day, metric").like("metric", "auto_stage_on:%").gte("day", day7).limit(1000)),
    safe(sb.from("ops_anomalies").select("first_seen_at").eq("kind", "rollout_down").gte("first_seen_at", since7).limit(1000)),
    safe(fetchAllRowsResult((from, to) => sb.from("rollout_overrides").select("set_by").gte("updated_at", since7).order("switch_name").range(from, to), { max: 5000, label: "rollout_overrides（7日）" })),
    safe(sb.from("quality_daily").select("day, detail").eq("metric", "watch:rollout").eq("scope", "all").order("day", { ascending: false }).limit(1)),
    // 12/24 20時 W2（#1640 ③）: 段上げの判定で断った訳（毎晩1行・7日）
    safe(sb.from("quality_daily").select("day, value, n, detail").eq("metric", "auto_stage_refusals").eq("scope", "all").gte("day", day7).order("day", { ascending: false }).limit(14)),
  ]);
  const recentLabels = runs7.error ? null : new Set((runs7.data ?? []).map((r) => String(r.label ?? "")).filter(Boolean));
  // 2026-12-26 統括役（KB 70417c22・#1882）: 試験と第2の竹内の輪のつなぎ目（C 採点・A 戻す）。考え 45本・考えと問題 77行・試験の印の予想（7日）＝どれも数百行まで
  const [st2Thoughts, st2Links, st2Preds] = await Promise.all([
    safe(fetchAllRowsResult((from, to) => sb.from("takeuchi_thoughts").select("id, scenes, hit_n, miss_n, outside_n, last_scored_at, retired_by").not("scenes", "cs", ST2_NOT_WORK_CS).order("id").range(from, to), { max: 5000, label: "takeuchi_thoughts（試験と第2の竹内）" })),
    safe(fetchAllRowsResult((from, to) => sb.from("takeuchi_thought_problems").select("thought_id, problem_id, status, retired_at").order("thought_id").order("problem_id").range(from, to), { max: 20000, label: "takeuchi_thought_problems（試験と第2の竹内）" })),
    safe(fetchAllRowsResult((from, to) => sb.from("takeuchi_predictions").select("id, predicted_by, predicted_at, verdict, miss_layer, miss_thought_id").like("predicted_by", "exam:%").gte("predicted_at", since7).order("id").range(from, to), { max: 20000, label: "takeuchi_predictions（試験の印・7日）" })),
  ]);
  // 2026-12-28 統括役（#1601・KB c172733e・aa81cdeb）: 原則7＝型の帳面の（型・分野）の組のうち、物差しが7日に書かれた数。
  //   読むのは帳面の物差しの名前だけ（16本・8日・数百行）。読めなければ null＝？（見せかけの0にしない）
  const day8 = new Date(nowMs + 9 * 3_600_000 - 8 * D).toISOString().slice(0, 10);
  //   12/28 #1970 の関所（supabase-limit-guard）: limit(1000) は黙って切れる形＝1,000行ずつ回して読む（並びは日・名前・範囲＝重ならない鍵）
  const patternRows = await safe(fetchAllRowsResult<PatternMetricRow>((from, to) => sb.from("quality_daily").select("day, metric, scope, value, n").in("metric", patternBookMetrics()).gte("day", day8)
    .order("day", { ascending: true }).order("metric").order("scope").range(from, to), { max: 20_000, label: "quality_daily（型の帳面・8日）" }));
  const st2Linked = st2Links.error ? null : new Set((st2Links.data ?? []).filter((r) => r.status === "in_exam" && !r.retired_at).map((r) => String(r.thought_id ?? "")).filter(Boolean));
  const built: Record<ExamPrincipleKey, PrincipleFact | null> = {
    purpose_production: fc.error ? null : forecastFact(fc.data ?? [], nowMs),
    problems_from_decisions: recent.error || !spec ? null : decisionProblemFact((recent.data ?? []).map((r) => r.id), spec, nowMs),
    gold_current: retiredFact(j("problem-decisions-retired.json") as never, j("decision-exam-align.json") as never, spec?.length ?? null),
    boundary_deep: foundationFact(j("exam-foundation.json") as never),
    usable_only: qualityFact(j("exam-quality.json") as never, 14, examSpend, nowMs),
    connect_all: attach.error ? null : ledgerAttachFact(attach.data ?? [], recentLabels),
    doubt_spread: patternRows.error ? null : patternBookFact((patternRows.data ?? []) as unknown as PatternMetricRow[], { nowMs, testExists: (p) => existsSync(join(root, p)) }),
  };
  const AUTO_SET_BY = new Set(["auto-stage-on", "rollout-watch"]);
  const checks: Record<ExamPdcaCheckKey, PrincipleFact | null> = {
    auto_stage: ups.error || downs.error ? null : autoStageFact({
      ups: (ups.data ?? []).length, downs: (downs.data ?? []).length,
      manual: manual.error ? null : (manual.data ?? []).filter((r) => !AUTO_SET_BY.has(String(r.set_by ?? ""))).length,
      watchMode: watch.error ? null : (String(((watch.data ?? [])[0]?.detail as { mode?: unknown } | undefined)?.mode ?? "") || null),
      refusals: refusals.error ? null : (refusals.data ?? []),
    }),
    misses_to_problems: spec ? missesToProblemsFact(spec, nowMs) : null,
    st2_thoughts_scored: st2Thoughts.error || !st2Linked ? null : st2ThoughtsScoredFact((st2Thoughts.data ?? []) as unknown as St2ThoughtRow[], st2Linked, nowMs),
    st2_misses_back: st2Preds.error ? null : st2MissesBackFact((st2Preds.data ?? []) as unknown as St2ExamPredRow[], nowMs),
  };
  const out: ExamThinkingFacts = {};
  for (const p of EXAM_THINKING_PRINCIPLES) {
    const f = built[p.key];
    out[p.key] = f ? { ...f, sources: p.sources.map((s) => sourceRawOf(s, cache, undefined, { nowMs })) } : f;
  }
  for (const c of EXAM_PDCA_CHECKS) {
    const f = checks[c.key];
    out[c.key] = f ? { ...f, sources: c.sources.map((s) => sourceRawOf(s, cache, undefined, { nowMs })) } : f;
  }
  return out;
}

export async function collectFlowFacts(sb: SupabaseClient, nowMs = Date.now()): Promise<FlowFacts> {
  const local = localExamFacts(nowMs);
  const [watchQ, overQ, yumaQ, backlogQ, brainQ, dbLabelsQ, causesQ, servedBad] = await Promise.all([
    sb.from("quality_daily").select("day,value,n,detail").eq("metric", "watch:rollout").eq("scope", "all").order("day", { ascending: false }).limit(1),
    sb.from("rollout_overrides").select("switch_name,stage,updated_at"),
    sb.from("line_watch_turns").select("conversation_id", { count: "exact", head: true }).eq("conversation_id", YUMA_CONVERSATION_ID).gte("customer_turn_at", new Date(nowMs - 7 * D).toISOString()),
    sb.from("quality_daily").select("day,value").eq("metric", "core:off_backlog").eq("scope", "all").order("day", { ascending: false }).limit(14),
    // 実際に回った時刻（ran_at）で並べる（created_at は取り込みの時刻＝12/23 の入れ直しで全部新しくなる）
    sb.from("exam_runs").select("label,ran_at,created_at").not("label", "ilike", "%tsc%").not("ran_at", "is", null).order("ran_at", { ascending: false }).limit(1),
    local.fileLabels.length ? sb.from("exam_runs").select("label").in("label", local.fileLabels.slice(0, 300)) : Promise.resolve({ data: [] as Array<{ label: string }>, error: null }),
    // 2026-12-26 W2（#1445）: 頁で全部読む（.limit は 1000行で静かに切れる・統括役 12/26 の決め）
    fetchAllRowsResult<{ cause_key: string; status: string | null; last_seen: string | null; fixed_at: string | null }>((a, b) => sb.from("search_audit_causes").select("cause_key,status,last_seen,fixed_at").order("cause_key").range(a, b), { label: "flow search_audit_causes" }),
    servedNonStationRows(),
  ]);
  const w = ((watchQ.data ?? []) as Array<{ day: string; value: number | null; n: number | null; detail: { mode?: string } | null }>)[0];
  const over = (overQ.data ?? []) as Array<{ switch_name: string; stage: string; updated_at: string | null }>;
  const age = (r: { updated_at: string | null }) => (r.updated_at ? nowMs - Date.parse(r.updated_at) : 0);
  const backlog = (backlogQ.data ?? []) as Array<{ day: string; value: number | null }>;
  const latest = backlog[0];
  const weekAgo = latest ? backlog.find((r) => Date.parse(`${latest.day}T00:00:00Z`) - Date.parse(`${r.day}T00:00:00Z`) >= 7 * D) : undefined;
  const brain = ((brainQ.data ?? []) as Array<{ label: string; ran_at: string | null; created_at: string }>)[0];
  const src = switchStageSource();
  // 表を読めなかった時（overQ.error）は、表に行がある物まで「off のまま」に見えるので？にする
  const recordOnlyOff = src && !overQ.error ? recordOnlyOffFromSource(src, new Set(over.map((r) => r.switch_name))) : null;
  const lineSilence = await lineSilenceFacts(sb).catch(() => null);
  const [talking, ownerQuestions, ownerPointers, ledgerOpen, threads, metrics, cronJobs, dropped, selfImprove, examNightCost, metricFamilies] = await Promise.all([
    talkingWhileSkipped(sb, nowMs).catch(() => null),
    ownerQuestionFacts(sb, nowMs).catch(() => null),
    ownerPointerFacts(sb, nowMs).catch(() => null),
    ledgerOpenFacts(sb).catch(() => null),
    threadFacts(sb).catch(() => null),
    metricFacts(sb, nowMs).catch(() => null),
    cronFacts(sb, nowMs).catch(() => null),
    droppedFacts(sb, nowMs).catch(() => null),
    selfImproveFacts(sb).catch(() => null),
    examNightCostFacts(sb, nowMs).catch(() => null),
    metricFamilyFacts(sb, nowMs).catch(() => null),
  ]);
  const returnRows = await returnRowsFacts(sb).catch(() => null); // 2026-12-29 統括役（#2063）
  const workers = await workerFacts(sb, nowMs, ledgerOpen).catch(() => null);
  const threadLedger = await threadLedgerFacts(sb, threads, nowMs).catch(() => null); // 2027-01-02 統括役（work_log_unclosed）
  const secondTakeuchi = await secondTakeuchiFacts(sb, nowMs).catch(() => null);
  const ownerTurnN = await ownerTurnNFacts(sb, nowMs).catch(() => null);
  const forecastHealth = await forecastHealthFacts(sb, nowMs).catch(() => null);
  const examThinking = await examThinkingFacts(sb, nowMs).catch(() => null);
  const selfImproveSections = await selfImproveSectionFacts(sb).catch(() => null);
  const nightDbReads = await nightDbReadsFacts(sb).catch(() => null);
  const ruleVsBrain = await ruleVsBrainFacts(sb).catch(() => null);
  const matMissLegs = await matMissLegFacts(sb, nowMs).catch(() => null); // 2026-12-27 作業員W2（#1698 頼み5）: results の一覧は読まない（係が書いた DB の行だけ）
  const backdata = await backdataFacts(sb, nowMs).catch(() => null); // 2026-12-26 作業員W2（#1764 ②）
  const brainClocks = await brainClockFacts(sb, nowMs).catch(() => null); // 2026-12-26 作業員W2（#1834）: ブレインの道の時計の物差し（読み1回・頁）
  const ownerWindow = await ownerWindowFacts(sb, nowMs).catch(() => null); // 2026-12-26 作業員W2（#1835 ③）: 竹内さんとの一致の窓の見込み（読み1回）と全部の記録の物差しの要約
  const strategyBuiltOff = await strategyBuiltOffFacts(sb).catch(() => null); // 2026-12-25 統括役（#1681 段1）
  const reflection = await reflectionFacts(sb).catch(() => null); // 2026-12-25 作業員W1（#1700）
  // 2026-12-25 作業員W1（#1719）: 朝の quality-chain-health を晩ごとに当て直す（7晩を1回の読み・quality_daily の該当の metric と台帳の2つの頭だけ・読めない所があれば null＝？）
  const qualityChain = await qualityChainFacts(sb, nowMs).catch(() => null);
  const kbDigest = await kbDigestFacts(sb).catch(() => null); // 2026-12-25 作業員W1（#1701 ③）: まとめの作った日と、まだ週のまとめに入っていない P0/P1
  const decisionLedger = await decisionLedgerFacts(sb, nowMs).catch(() => null); // 2026-12-26 統括役（#1767 ②）: 直近3日の竹内さんの決めと台帳の kb_ids
  const pillarLedger = await pillarLedgerFacts(sb, nowMs).catch(() => null); // 2026-12-26 統括役（#1837・#1838）
  const weakLink = await weakLinkFacts(sb, nowMs).catch(() => null); // 2026-12-26 統括役（#1837 ③）
  const pillarRank = await rankFacts(sb, nowMs).catch(() => null); // 2026-12-26 統括役（#1837 ④・#1881 ①）: 台帳と設計知見の P0/P1（id・段・題）の読み
  const decisionFloating = await decisionFloatingFacts(sb).catch(() => null); // 2026-12-26 統括役（#1881 ②④）: quality_daily の1行
  const headRules = await headRulesFacts(sb, nowMs).catch(() => null); // 2026-12-26 統括役（#1881 ③）: 台帳を読むだけ（RAG はしない）
  const ownerRequest = await ownerRequestFacts(sb, nowMs).catch(() => null); // 2026-12-25 作業員W1（#1701 (4)・#1723）: 開いた竹内さんの頼み・48時間の actor・開いた問い
  const coreRows = await coreRowFacts(sb, nowMs).catch(() => null); // 2026-12-25 作業員W2（#473）: 芯の物差しの行が毎日入ったか（頭の数8つと名前の読み2つ）
  const mergeWait = await mergeWaitFacts(sb, nowMs).catch(() => null); // 2026-12-25 作業員W2（KB 4a34cb19）: 報告した sha が main に入ったか（work_log の読み1〜2つと git 4回）
  const mustDo = await mustDoPillarFacts(sb).catch(() => null); // 2026-12-27 統括役（#1949）: 絶対リストの止まり（hook だけが見ていた赤をこの点検でも見る）
  const examGuards = examGuardFacts();
  const settingsReach = await settingsReachFacts(overQ.error ? null : over).catch(() => null);
  const cronUnlogged0 = cronJobs ? cronUnloggedFacts(cronJobs.map((j) => j.name)) : null;
  const cronUnlogged = cronUnlogged0?.length ? await recheckUnloggedCrons(sb, cronUnlogged0).catch(() => cronUnlogged0) : cronUnlogged0;
  const cronFixNotes = await cronFixNoteFacts(sb, nowMs).catch(() => null); // 2026-12-26 統括役（#1888）: 直し済みの cron の次の回待ち
  const ownerAnswers = await ownerAnswerFacts(sb, nowMs).catch(() => null); // 2026-12-26 統括役（#1888）: 答えたのに動かない台帳の行
  const questionBlockers = await questionBlockerFacts(sb, nowMs).catch(() => null); // 2027-01-02 統括役（#2026 の続き）: 答えの出た問いを待ったままの blocker
  // 2026-12-26 統括役（#1838・#1770・部品⑦）: 4つの数（own:_reach:summary）の一番新しい1行
  const fourCountsQ = await sb.from("quality_daily").select("day, value, n, detail").eq("metric", FOUR_COUNTS_METRIC).eq("scope", "all").order("day", { ascending: false }).range(0, 0);
  const fourCounts = fourCountsQ.error ? null : { row: fourCountsFactOf(((fourCountsQ.data ?? []) as Array<{ day: string; value: unknown; n: unknown; detail: unknown }>)[0] ?? null) };
  const reachGaps = await reachGapFacts(sb, nowMs).catch(() => null);
  const rankHits = await rankHitsFacts(sb, nowMs).catch(() => null); // 2026-12-26 統括役（#1837 ③・部品④）: 並べの写しの新しさと7日の当たり（quality_daily の2つの metric）
  return {
    nowMs,
    watch: { day: w?.day ?? null, mode: w?.detail?.mode ?? null, names: w?.n ?? null, judged: w?.value ?? null },
    tablePct: over.filter((r) => /^pct:\d+$/.test(String(r.stage).trim())).length,
    exam: { fileLabels: local.fileLabels, dbLabels: ((dbLabelsQ.data ?? []) as Array<{ label: string }>).map((r) => r.label), noKeyLines: local.noKeyLines },
    yuma: { names: over.filter((r) => String(r.stage).trim() === "yuma").map((r) => r.switch_name).sort(), turns7d: yumaQ.count ?? 0 },
    pctLong: {
      pct10: over.filter((r) => String(r.stage).trim() === "pct:10" && age(r) > 10 * D).map((r) => r.switch_name).sort(),
      pct50: over.filter((r) => String(r.stage).trim() === "pct:50" && age(r) > 7 * D).map((r) => r.switch_name).sort(),
    },
    runners: local.runners,
    offBacklog: { now: latest?.value ?? null, weekAgo: weekAgo?.value ?? null },
    lastBrainExamAt: brain ? brain.ran_at ?? brain.created_at : null,
    recordOnlyOff,
    morningRuns: morningRunDays(),
    talkingWhileSkipped: talking,
    lineSilence,
    ownerQuestions,
    ownerPointers,
    nightJobs: nightJobFacts(),
    nightChainTimes: (() => { try { return readChainTimes(join(examCacheRoot(), "conductor-marks")); } catch { return null; } })(), // 2027-01-02 作業員W2: 晩の鎖の試験を待たせる部分の分
    envKeys: envKeyFacts(),
    stationLearn: causesQ.error ? null : { servedBad, ...stationLearnFromCauses(causesQ.data ?? [], nowMs), apply: stationLearnApplyFacts(nowMs) },
    ledgerOpen,
    returnRows,
    droppedNoReason: dropped?.noReason ?? null,
    ownerDroppedUnconfirmed: dropped?.ownerUnconfirmed ?? null,
    pillarOutside: pillarLedger?.outside ?? null,
    closedNoMeasure: pillarLedger?.closedNoMeasure ?? null,
    ledgerBalance: pillarLedger?.balance ?? null, // 2027-01-01 統括役（#2233 S1）
    untouchedTodo: pillarLedger?.untouched ?? null,
    loopAutonomy: await loopAutonomyFacts(sb, nowMs).catch(() => null), // 2027-01-01 統括役（#2236）: 証拠の物差しの一番新しい行（直近10日・数十行）
    backlogMap: await backlogMapFacts(sb, nowMs).catch(() => null), // 2027-01-01 統括役（#2234）: quality_daily の直近10日
    closedWaiting: pillarLedger?.closedWaiting ?? null,
    weakLink,
    pillarRank,
    kbReach: await kbReachFacts(sb, nowMs).catch(() => null), // 2027-01-01 統括役（#2243）: quality_daily の1つの物差しの直近10日
    exitChain: await exitChainFacts(sb, nowMs).catch(() => null), // 2027-01-02 統括役（#2253・KB 180ef0ef）: 出口の数（控えのファイル＋quality_daily 14日・数十行）
    missLearn: await missLearnFacts(sb, nowMs).catch(() => null), // 2027-01-02 作業員W1（#2293・KB 599027c6）: 外れの層の行 直近4日・段と影の名簿・影の行 7日（数百行）
    importanceFloor: await floorFacts(sb, nowMs).catch(() => null), // 2027-01-01 統括役（#2242・KB 47a264e1）: 台帳（id・題・段・親・並び・持ち主・進み）と答えの付いた問い（45日・3列）
    decisionFloating,
    switchOrphan: await switchOrphanFacts(sb).catch(() => null), // 2026-12-31 統括役（#1608 ①）: quality_daily の1行
    metricFloating: await metricFloatingFacts(sb).catch(() => null), // 2026-12-31 統括役（#1608 の部品の2つ目）: quality_daily の1行
    switchMarkPlace: await switchMarkPlaceFacts(sb).catch(() => null), // 2026-12-29 作業員W1（#1677 ③）: 段が on なのに印が2日続けて0のスイッチの数（晩の鎖が書く）
    headRules,
    closedBeforeLine: pillarLedger?.closedBeforeLine ?? null,
    gapFourPoints: pillarLedger?.gapFourPoints ?? null, // 2026-12-28 統括役（#1601 ②）: 見つけた穴を閉じる時の4点
    closeLine: pillarLedger?.closeLine ?? null, // 2026-12-30 統括役（#2093）: 線に届くまで閉じない門
    reviewTypeLinks: pillarLedger ? pillarLedger.reviewTypes : null, // 2026-12-30 統括役（#2079 の線③）: 振り返りの同じ型が台帳の行になったか
    mapPillar: pillarLedger ? pillarLedger.mapPillar : null, // 2026-12-30 統括役（#2006 の ⑤）: 柱4 の子の止まりと浮いた地図の案
    conductorOkWait: pillarLedger ? pillarLedger.conductorOkWait : null, // 2027-01-01 統括役（#2190 ②・KB 0145d1dc）: 統括役の OK 待ちで12時間を越えた行
    threads,
    threadLedger,
    workers,
    metrics,
    secondTakeuchi,
    writerLabels: writerLabelFacts(),
    ownerTurnN,
    forecastHealth,
    metricFamilies,
    cronJobs,
    cronUnlogged,
    cronUnloggedSplit: cronUnlogged?.length ? cronUnloggedSplitFacts(cronUnlogged) : null,
    cronFixNotes,
    cronLimits: cronRouteLimits(), // 2026-12-31 統括役（#2165・cron_near_limit）: route の上限の秒
    ownerAnswers,
    questionBlockers,
    fourCounts,
    reachGaps,
    rankHits,
    gateTests: gateTestsFacts(),
    settingsReach,
    examBrainNull: localBrainNullFacts(nowMs),
    examNullNamed: examNullNamedFactOf(join(examCacheRoot(), "exam-queue", "results"), nowMs), // 2026-12-29 作業員W2（#2036 ③）: 名前の無い試験の null（ファイルだけ）
    examThinking,
    fullRecord: withRouteTurnsFacts(fullRecordFacts()), // 2026-12-25 作業員W2（#1682 段1・2時 決め1: 切り替えの状態と2つの数の並べ）
    backdata, // 2026-12-26 作業員W2（#1764 ②）: 近い過去の番の表のバックデータの毎朝の点検
    brainClocks, // 2026-12-26 作業員W2（#1834）: ブレインの道の時計の時間切れ（brain_clock_timeout）
    ownerWindow, // 2026-12-26 作業員W2（#1835 ③）: 窓が細る前に全部の記録の物差し（owner_window_ahead）
    problemFields: problemFieldFacts(), // 2026-12-26 作業員W2（#1887）: 問題集の欄の届き（problem_fields_reach・ファイル1つ）
    goldCiteForms: goldCiteFormsFacts(), // 2026-12-31 作業員W2（#2061）: 決めを引く形のうちどの持ち方にも当たらない形（gold_cite_forms_held・ファイル1つ）
    examLessons: examLessonsFacts(), // 2027-01-02 作業員W2（#1661）: 試験の外れが学びの下書きに返っているか（exam_lessons_back・ファイル1つ）
    strategyBuiltOff,
    examSpare: examSpareFacts(), // 2026-12-25 作業員W2（#1680）
    strategyReadout: strategyReadoutFacts(), // 2026-12-25 作業員W1（#1681）: 作戦の表の読み出しの新しさと朝の1行
    reflection, // 2026-12-25 作業員W1（#1700）: 週の振り返りの竹内さんへの問いの届き
    allTests: allTestsFacts(), // 2026-12-25 作業員W1（#1709 ②）: 全部の試験の晩の回し（main で落ちている数）
    shadowIntake: shadowIntakeFacts(), // 2026-12-31 統括役（#1922）: 影で割れた番→試験の問題（回の記録）
    // 2027-01-01 統括役（#2183）: 影の関所（採点済みの影の行は全期間で数百行・頁で読む）。読めない時は null＝「不明」に出す
    shadowGate: await (async () => { const hits = await loadShadowHitRows(sb).catch(() => null); if (!hits) return null; const g = shadowGateOf(over, hits, nowMs); return { rows: hits.length, onLost: g.onLost, blocked: g.blocks.size }; })(),
    examLoop: examLoopFacts(), // 2026-12-26 作業員W1（#1786 ⑤）: 試験の輪（見つけたのに柱へ入らない・反映が出ないのに済み）
    changedTests: changedTestsFacts(), // 2026-12-25 作業員W1（#1709 の記録）: main の頭に changed-tests の記録があり NG 0
    qualityChain, // 2026-12-25 作業員W1（#1719）: 質の仕組みの晩の数えと台帳の赤が3晩続いたか
    kbDigest, // 2026-12-25 作業員W1（#1701 ③）: 分野の今の決まりのまとめの古さ
    ownerRequest, // 2026-12-25 作業員W1（#1701 (4)・#1723）: 竹内さんの頼みの持ち主と答え待ちの問い
    decisionLedger, // 2026-12-26 統括役（#1767 ②）: 竹内さんの決めに台帳の行が付いているか
    realmissNights: realmissNightFacts(examCacheRoot(), nowMs), // 2026-12-25 作業員W2（#1707）: 毎晩の本物の外れの表が積まれて流れたか
    switchEffect: switchEffectFacts(examCacheRoot()), // 2026-12-25 作業員W2（#1704）: 全部 on の組からスイッチごとの効きを確かめた本数
    fitLoop: fitLoopFacts(examCacheRoot()), // 2026-12-25 作業員W2（#1721）: 当てはめの輪が毎晩回って晩ごとの1行が残ったか
    coreRows, // 2026-12-25 作業員W2（#473）: 毎朝の自己改善の芯の物差しの行
    mergeWait, // 2026-12-25 作業員W2（KB 4a34cb19）: 作業員が sha で報告した直しの合流待ち
    mustDo, // 2026-12-27 統括役（#1949・柱8）: 絶対リストの今やる1つの進み・1人1つ・柱の子でない作りかけ・今と違う行の作り中
    examNightCost,
    selfImprove,
    selfImproveSections,
    nightDbReads,
    examGuards,
    ruleVsBrain,
    matMissLegs, // 2026-12-27 作業員W2（#1698 頼み5）: 前の晩の組の試験で片方の脚だけ欠けた問題（exam_matmiss_one_leg）
    examReviewGaps: examReviewGapsFacts(nowMs), // 2026-12-30 統括役（#2079 の線）: 係が終えた対で振り返りの1枚が無い対（exam_review_every_pair）
    examWorktreeMoves: localExamWorktreeMoveFacts(), // 2026-12-27 統括役（#1939）: 試験の最中に exam-night が動いた回
    nightBaseOnce: localNightBaseOnceFacts(), // 2026-12-27 統括役（#1951）: 夜の基準と2つ目の目の二重
    queueHeadOrder: localQueueHeadOrderFacts(), // 2027-01-01 作業員W2（#2196）: 列の頭の追い越し・対の後ろの版・長く待つ依頼（queue_head_order）
    dsBalance: localDsBalanceFacts(nowMs), // 2027-01-01 作業員W2（#2199）: DeepSeek の残高の線（deepseek_balance・読むだけ）
    tscDaily: localTscDailyFacts(),
  };
}

/** 赤い行を台帳に入れ、緑に戻った行の台帳を閉じる（--ledger）。書いた行の id を返す */
export async function syncFlowLedger(sb: SupabaseClient, results: FlowResult[], nowMs = Date.now()): Promise<{ created: Array<{ id: number; flowId: string }>; closed: Array<{ id: number; flowId: string }>; linked: Array<{ id: number; flowId: string }>; gate?: string } | null> {
  const { data, error } = await sb.from("work_items").select("id, title, stage").like("title", `${FLOW_LEDGER_PREFIX}%`).limit(2000);
  if (error) return null;
  // 2026-12-24 作業員W2（#1648）: 赤い行が数を作る作業の行（ledgerItem）を持つ時は、その行の段も読む（開いていれば作らずに結ぶ・読めなければ何も書かない）
  const linkIds = [...new Set(results.filter((r) => r.state === "bad" && r.ledgerItem != null).map((r) => r.ledgerItem!))];
  const items = linkIds.length ? await sb.from("work_items").select("id, title, stage").in("id", linkIds) : { data: [], error: null };
  if (items.error) return null;
  const mustOf = (id: string) => IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === id)?.must ?? "点検のこの行が緑になる";
  const plan = planFlowLedger(results, [...((data ?? []) as Array<{ id: number; title: string; stage: string }>), ...((items.data ?? []) as Array<{ id: number; title: string; stage: string }>)], mustOf);
  const iso = new Date(nowMs).toISOString();
  const created: Array<{ id: number; flowId: string }> = [], closed: Array<{ id: number; flowId: string }> = [];
  const ownerOf = (id: string) => IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === id)?.owner ?? "統括役";
  // 2026-12-24 作業員W2（#1628）: 行が設計知見の頭8字を持つ時はそれを入れる（試験の考え方の原則の行＝e6d3fb79・fb274b38 ほか）
  const kbOf = (id: string) => IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === id)?.kb ?? ["9e0ef8e5", "ec8cb2ad", "c6a9eb08"];
  // 2026-12-26 統括役（#1837・KB e237c114）: 赤から作る行は柱8（やり切る仕組み）の子にする＝柱の外に作らない（読めない時は今まで通り親なし）
  const p8 = plan.create.length ? await sb.from("work_items").select("id").like("title", "【絶対・柱8】%").order("id").range(0, 0) : { data: [], error: null };
  const pillar8 = !p8.error && p8.data?.length ? Number((p8.data[0] as { id: number }).id) : null;
  // 2027-01-01 作業員W1（#2235・統括役の選択 ア「6本に redetectGuardOf を通す」・22時前の選択 イ）: 作る前に入口を通す。同じ題の開いた行があれば足さずに重ね、
  //   済んだ同じ題（点検が緑で自動で済み→また赤）は作り直さずに済んだ行を開き直す（段 todo・done_at 空・頭に再発の1行・1晩に1回まで）。
  //   開き直した行は次の回から planFlowLedger の開いた行＝緑に戻れば今まで通り閉じる
  const gate = gateCtxOf("check-improve-flow");
  for (const c of plan.close) gate.skip.add(c.ledgerId); // 同じ回で閉じる行には重ねない（重ねると赤が消える）
  for (const c of plan.create) {
    if (!(await gateAllowsInsert(sb, gate, { title: c.title, origin: "found_gap", why: c.why }))) continue;
    const { data: row, error: e } = await sb.from("work_items").insert({
      parent_id: pillar8,
      title: c.title, area: "改善の流れ", origin: "found_gap", requested_at: iso, // #1886 ②: 分野は辞書の正式の名前（「土台」は種類の名前で分野でない）
      stage: "todo", priority: 0, owner: ownerOf(c.flowId),
      done_definition: `改善の流れの点検（scripts/check-improve-flow.ts）のこの行が緑になる: ${c.must}`.slice(0, 2000),
      next_step: `${c.next}（見つけた時: ${c.why}）`.slice(0, 2000),
      kb_ids: kbOf(c.flowId),
    }).select("id").single();
    if (!e && row) created.push({ id: Number((row as { id: number }).id), flowId: c.flowId });
  }
  // 2026-12-31 統括役（W2 の #1874 の見つけと同じ型）: 閉じる時に前の next_step（調べた事・直した事・直し済みの印・頭の【線】）を消さない。
  //   閉じた印の1行を足すだけ（closeNextStep）。前の字を読めない時は next_step に触らず段だけ閉じる（置き換えて消すより、印が無い方がまし）
  const prevNext = new Map<number, string | null>();
  let prevRead = false;
  if (plan.close.length) {
    const { data: pv, error: pe } = await sb.from("work_items").select("id, next_step").in("id", plan.close.map((c) => c.ledgerId));
    if (!pe) { prevRead = true; for (const r of (pv ?? []) as Array<{ id: number; next_step: string | null }>) prevNext.set(Number(r.id), r.next_step); }
  }
  for (const c of plan.close) {
    const stampText = c.stage === "done" ? `点検で緑に戻った（${iso.slice(0, 16)}Z）: ${c.why}` : `閉じた理由: ${c.why}`;
    const { error: e } = await sb.from("work_items").update({ stage: c.stage, done_at: iso, ...(prevRead ? { next_step: closeNextStep(prevNext.get(c.ledgerId), stampText) } : {}) }).eq("id", c.ledgerId);
    if (!e) closed.push({ id: c.ledgerId, flowId: c.flowId ?? "（古い題）" });
  }
  return { created, closed, linked: plan.linked.map((x) => ({ id: x.ledgerId, flowId: x.flowId })), gate: gateTail(gate) };
}

export async function checkImproveFlow(sb: SupabaseClient, nowMs = Date.now()): Promise<{ facts: FlowFacts; results: FlowResult[] }> {
  const facts = await collectFlowFacts(sb, nowMs);
  return { facts, results: judgeFlow(facts) };
}

if (process.argv[1]?.endsWith("check-improve-flow.ts")) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  // 2026-12-26 統括役（#1837 ①・竹内さん 12/26「必ず完了までできるように」）: 点検の前に、見つける道具が柱の外に作った行を柱の列へ入れる
  //   （--ledger か --intake の時だけ・書くのは柱の外の開いた行の親と並びと next_step の1行・--dry で書かない）
  const intake = process.argv.includes("--ledger") || process.argv.includes("--intake")
    ? intakeFloating(sb, { dry: process.argv.includes("--dry") }).then((r) => console.log(intakeLine(r))).catch((e) => console.log(`- 柱の自動の入口: 落ちた（${e instanceof Error ? e.message : String(e)}）`))
    : Promise.resolve();
  // 2026-12-26 統括役（#1837 ④・#1881 ①・KB 931ffc7f）: 入口の後に柱の列の自動の帯を点（第2の竹内の仕事の重み＋決めの重さ）の順に並べ直す（書くのは pillar_order だけ・--dry で書かない）
  const ranked = intake.then(() => (process.argv.includes("--ledger") || process.argv.includes("--intake")
    ? rankPillars(sb, { dry: process.argv.includes("--dry") }).then((r) => console.log(rankLine(r))).catch((e) => console.log(`- 柱の列の並べ: 落ちた（${e instanceof Error ? e.message : String(e)}）`))
    : undefined));
  // 2026-12-26 統括役（#1888・12/26 20:55 の本番の誤った赤）: 並べ直し・手の並びの入れ替えで柱の「今」が昼に替わると、作業の前に読む決まりが朝まで付かず
  //   流れの点検 pillar_head_rules（部品④）が赤になった（#1491 を柱6 の先頭に動かした直後）。--ledger の3時間ごとにも、並べの後に付ける（7日以内に付けた行は引かない・埋め込みは足りない行だけ）
  const ruled = ranked.then(() => (process.argv.includes("--ledger") || process.argv.includes("--intake")
    ? import("./lib/pillar-rules-run").then(({ markPillarHeads, rulesLine }) => markPillarHeads(sb, { dry: process.argv.includes("--dry") }).then((r) => console.log(rulesLine(r)))).catch((e) => console.log(`- 作業の前に読む決まり: 落ちた（${e instanceof Error ? e.message : String(e)}）`))
    : undefined));
  // 2026-12-26 統括役（#1837 ③・KB e237c114・4b0a6d3c ④「当たりを数える」）: 並べと決まりの後に、まだ数えていない竹内さんの頼みを前の回の写しで数え、今の並びを写す
  //   （--ledger か --intake の時だけ・書くのは quality_daily の pillar_rank:front と pillar_rank:hits だけ・--dry で書かない・決まりは scripts/lib/pillar-rank-hits.ts）
  const hits = ruled.then(() => (process.argv.includes("--ledger") || process.argv.includes("--intake")
    ? runRankHits(sb, { dry: process.argv.includes("--dry") }).then((r) => console.log(rankHitsLine(r))).catch((e) => console.log(`- 並べの当たり（④）: 落ちた（${e instanceof Error ? e.message : String(e)}）`))
    : undefined));
  hits.then(() => checkImproveFlow(sb)).then(async ({ facts, results }) => {
    if (process.argv.includes("--json")) console.log(JSON.stringify({ facts, results }, null, 2));
    else console.log(flowMorningLines(results).join("\n"));
    if (process.argv.includes("--ledger")) {
      // 2027-01-02 統括役（竹内さん 01/02 10時台「絶対見るものは絶対見るようにして」・KB b180ea8a）: 絶対に見る物の控えを quality_daily に1行（must_see:red・scope all）。
      //   セッションの始めの表示（~/.claude/hooks/sync-sumora-memory.js の printMustSee）が一番上に出す。--dry で書かない
      if (process.argv.includes("--dry")) console.log("- 絶対に見る物の控え（quality_daily must_see:red）: --dry なので書いていない");
      else {
        const msRow = mustSeeQdRow(mustSeeSnapshot(results, Date.now()), Date.now());
        const { error: me } = await sb.from("quality_daily").upsert(msRow as never, { onConflict: "day,metric,scope" });
        console.log(me ? `- 絶対に見る物の控え: 書けなかった（${me.message.slice(0, 120)}）` : `- 絶対に見る物の控え: 書いた（${msRow.day}・赤 ${msRow.value}/${msRow.n}）`);
      }
      const r = await syncFlowLedger(sb, results);
      // 2026-12-30 統括役（#2006 の ⑥・竹内さん 12/28 KB 44dcf315）: 柱4 の子の済みの数と7日動かない数を毎日 quality_daily に2行
      //   （Windows の予定の3時間ごとの --ledger の回が同じ日の行を上書き＝毎朝の数になる・--dry で書かない・detail は id だけ）
      const mp = facts.mapPillar;
      if (!mp) console.log("- 柱4 の子の数（quality_daily）: 台帳を読めなかったので書いていない");
      else if (process.argv.includes("--dry")) console.log(`- 柱4 の子の数（quality_daily）: --dry なので書いていない（済み ${mp.children.closed}/${mp.children.all}・7日動かない ${mp.children.stale.length}）`);
      else {
        const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
        const { error: qe } = await sb.from("quality_daily").upsert(mapPillarDailyRows(mp.children, day) as never, { onConflict: "day,metric,scope" });
        console.log(qe ? `- 柱4 の子の数（quality_daily）: 書けなかった（${qe.message.slice(0, 120)}）` : `- 柱4 の子の数（quality_daily）: 書いた 2行（${day}・済み ${mp.children.closed}/${mp.children.all}・7日動かない ${mp.children.stale.length}）`);
      }
      if (!r) console.log("- 台帳: 読めなかったので入れていない");
      else if (r.gate) console.log(`- 台帳の入口${r.gate.replace(/^・入口/, "")}`);
      // 2027-01-02 作業員W1（#2235 ア・統括役「3回目からは「前に閉じた訳」を並べて、柱の子として一段上の根の行にまとめる候補として出す（自動で段は変えない）」）:
      //   開いた行のうち同じ題がまた出た回数が 3 以上の物を1行に出す（読むだけ・書かない）
      if (r) {
        const rc = await loadRecurCandidates(sb, FLOW_LEDGER_PREFIX).catch((e) => ({ list: null, error: e instanceof Error ? e.message : String(e) }));
        console.log(recurLine(rc.list, rc.error));
      }
      if (r) console.log(`- 台帳: 赤を新しく ${r.created.length}行${r.created.length ? `（${r.created.map((x) => `#${x.id} ${x.flowId}`).join("・")}）` : ""}・緑に戻って閉じた ${r.closed.length}行${r.closed.length ? `（${r.closed.map((x) => `#${x.id} ${x.flowId}`).join("・")}）` : ""}${r.linked.length ? `・数を作る作業の行に結んだ ${r.linked.length}行（${r.linked.map((x) => `#${x.id} ← ${x.flowId}`).join("・")}）` : ""}`);
    }
  }).catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
