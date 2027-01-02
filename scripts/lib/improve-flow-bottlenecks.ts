// scripts/lib/improve-flow-bottlenecks.ts — 改善を回す流れの詰まりの正本（1行＝守られているべき事・壊れている時の見え方・直す人）と判定（純関数・LLM なし）
//
// 2026-12-23 統括役（竹内さんの決め KB 9e0ef8e5【決定】P1）:
//   竹内さん「今改善する中で、ボトルネックとか問題があれば、それちゃんと見つけて自己改善するように土台も作っといてほしい。組んで。
//     …そこでボトルネックになるような部分は、まずそのボトルネックを自己改善を埋めたりせえへんと、そこで止まってしまうから、ちゃんとずっと改善できていくようにやって」
//   返信の外れの中身（self-improve の芯①〜⑤）とは別に、改善を回す流れそのもの（見張り・試験の記録・段・係・作ったまま off）の詰まりを毎朝決定論で見る。
//   最初の行は 12/23 に見つかった4つ（見張りが env 無しで空回り＋表の pct を見ていなかった／試験の結果が 12/14〜22 DB に残らなかった／
//   YUMA の段が会話0で進まない／止まった係の古い鍵でレーン2が1週間起動できない）。
//   ★ 抜けが見つかったら、ここに1行足す（足さないと次の朝から見ない）。赤は台帳に priority 0 で足し、その日の作業員の仕事の一番上に置く（質の直しより先）。
//   事実を集めるのは scripts/check-improve-flow.ts（DB と手元の係のファイル）。ここは集めた事実を受け取って判定するだけ。
//   12/23 昼に足した2行（同じ日の点検の続きで見つけた実物）:
//     record_only_off_long … 記録だけ（試験の要らない物）なのに既定 off・段の表に行なしのスイッチが4本（竹内さんの頼みで作った朝の1行 COND_UNREAD_DAILY 12/11・
//       ROUTE_WEAK_LOOP_MORNING 12/16 を含む）。作ったのに誰も on にせず、台帳 #687 も todo のまま＝決めたのに届いていない形
//     morning_report_daily … 毎朝の自己改善（芯の点検・朝の1枚）が 12/14〜12/22 の9日1回も走っていなかった（朝の cron はセッションの中だけで生きる）
//   12/23 昼 W2 が足した1行（竹内さん 12/23「駅とかを拡張ツール側が押せへんかったところ…自己学習できる方法にしたい」・KB 1c8fe0f8）:
//     station_learn_closing … 押せなかった駅・直せなかった言葉の原因の行（search_audit_causes）162種が全部 open のまま・閉じた行0（学びの輪が回っていない）。
//       しかも配る口（GET /api/station-map）が否定の控え・町・誤字の 113行を「学んだ駅」として配り、拡張が「入居時期」「急ぎ」を駅として押しに行っていた
// 2026-12-24 作業員W1（#1600）: 朝の報告の竹内さんの番の物差しが読める数か（owner_turn_metric_readable）。下の import の行は W2 も足すので別の1行にした
import { dayHoursBetween, LINE_SILENCE_LONGEST_H, LINE_SILENCE_WARN_H } from "../../app/lib/ops-anomaly";
import { lowNStreak, OWNER_TURN_MEASURES, type NightBaseOnceNight } from "./stall-detectors";
import { threadHoldOf } from "./stall-detectors"; // 2027-01-02 統括役（work_log_unclosed・作業名の #番号で台帳に結ぶ）
import { thinStreakOf } from "./forecast-watch-turns"; // 2026-12-24 作業員W1（#1591・統括役の決め 2）: 見込みの突き合わせが判定できているか（forecast_judgeable）

import { CONDUCTOR_WAIT_HOURS, type ConductorWait } from "./stall-detectors"; // 2027-01-01 統括役（#2190 ②・KB 0145d1dc）: 統括役の OK 待ちの止まり・別の1行
import { abandonedLedger, silentThreads, metricsFlow, cronCadence, cronNearLimit, CRON_NEAR_LIMIT_PCT, countByOwner, sectionFailStreak, familyStalls, FAMILY_STALL_MIN_GAP, type LedgerRow, type ThreadLast, type CronRun, type FamilyDays, type FamilyWriter, type FamilyStall } from "./stall-detectors";
import { QUEUE_WAIT_RED_HOURS, type QueuePairCase, type QueueLongWait } from "./stall-detectors"; // 2027-01-01 作業員W2（#2196）: 列の頭の追い越し
import { COST_WATCH_STALE_HOURS } from "./cost-record-watch"; // 2027-01-01 作業員W2（#2199）: DeepSeek の残高の控えの古さ（費用の見張りの朝の1行と同じ線）
import { noCtxVerdicts, type NoCtxSeen } from "./settings-reach";
import { stallTypeLines, latestFixNote, cronFixState, jstMd as fixMd, type StallType, type CronFixNote } from "./stall-types";
import { fourCountsVerdict, type FourCountsFact } from "./four-counts-flow";
import { SHADOW_GATE_MIN_LOST, SHADOW_GATE_PROD_MIN, shadowOnLostNeedsAction, type ShadowOnLost } from "../../app/lib/shadow-stage-gate"; // 2027-01-01 統括役（#2183・KB ef2faeff）: 本番の影で負けたのに on のスイッチ
import { hasKbMark, kbMarkTally } from "./owner-question-principles"; // 2027-01-01 統括役（#2005 (5'')）: 聞く前に設計知見の決めを引いた印
import { intakeSkipOf, type IntakeFact } from "./shadow-exam-intake"; // 2026-12-31 統括役（#1922）: 影で割れた番→試験の問題の取り込みの回の記録（足せなかった番の数え方も同じ1か所）
import { reachGapVerdict, type ReachGapPlan } from "./reach-gap-rows"; // 2026-12-27 統括役（#1879・KB 1bb0fcab）: 連携の切れを台帳へ入れて数で閉じる輪 // 2026-12-26 統括役（#1838・#1770・KB 4b0a6d3c ⑦）: 4つの数が毎晩出ているか
import { rankHitsVerdict, type RankHitsFacts } from "./pillar-rank-hits"; // 2026-12-26 統括役（#1837 ③・KB e237c114・4b0a6d3c ④）: 柱の並べの当たり
import { answerMoveVerdict, staleBlockerVerdict, type AnswerItemFact, type StaleBlockerRow } from "./owner-answer-flow"; // 2026-12-26 統括役（#1888・KB 79dca53b）: 答えたのに動かない台帳の行 // 2026-12-26 統括役（#1888・KB ec2da13e）: 赤の止まりの型・直し済みの cron の次の回待ち
import { st2CoverageVerdict } from "../../app/lib/second-takeuchi-coverage"; // 2026-12-24 夜 作業員W1（#1635）: 第2の竹内の種類ごとの「元の数＝入った数」
import { writerLabelVerdict, type WriterLabelFacts } from "./exam-writer-labels"; // 2026-12-24 夜 作業員W1（#1649）: 試験の問題の書き手の札
// 2026-12-24 作業員W2（#1628・竹内さんの決め KB e6d3fb79・統括役の案 fb274b38）: 試験のブレインの考え方の7つの原則の行は正本 exam-thinking-canon.ts から作る（ここに手で書かない）
import { examThinkingFlowRows, type ExamThinkingFacts } from "./exam-thinking-canon";
import { researchFlowRows, type ResearchFacts } from "./research-checks-canon"; // 2026-12-24 W2（#1648）
import { exitChainFlowRows, EXAM_BRAIN_FROM_NIGHT, type ExitChainFacts } from "./exit-chain-watch"; // 2027-01-02 統括役（#2253・KB 180ef0ef）: 出口の数（作ったまま off → 試験 → 自動で on）
import { missLearnFlowRows, type MissLearnFacts } from "./miss-learn-loop"; // 2027-01-02 作業員W1（#2293・KB 599027c6）: 外れから学ぶ輪の手ごとに前の晩に動いたか
import { nightDbReadsVerdict, lastNightKeyOf, DB_READS_HOUR_LINE } from "./db-reads-night";
import { nightChainVerdict, NIGHT_CHAIN_LINE_MIN, type ChainTimesRow } from "./night-chain-times"; // 2027-01-02 作業員W2: 晩の鎖の試験を待たせる部分の分
import { ruleVsBrainVerdict, type RuleVsBrainFact } from "./rule-vs-brain"; // 2026-12-24 W2（#1644）
import { examGuardVerdict, type ExamGuardFact } from "./exam-guard-kinds"; // 2026-12-24 W2（#1587 の足し）
import { examSpareVerdict, SPARE_WATCH_HOURS, type ExamSpareFact } from "./exam-openai-spare"; // 2026-12-25 W2（#1680・KB 061d883d）
import { realmissFlowVerdict, type RealmissNightsFact } from "./realmiss-auto"; // 2026-12-25 W2（#1707・KB dcf0dfa4 ④）
import { closeLineVerdict, type CloseLineFacts } from "./close-line"; // 2026-12-30 統括役（#2093・KB e1b48e32）: 線に届くまで閉じない門
import { matMissOneLegVerdict, MATMISS_LEG_METRIC, isAuxLegLabel, type MatMissLegsFact } from "./exam-matmiss-legs"; // 2026-12-27 W2（#1698 頼み5）・12/30 統括役: isAuxLegLabel は試験の null の点検でも使う
import { qualityChainVerdict, CHAIN_RED_NIGHTS, QUALITY_CHAIN_LEDGER_MAX, QUALITY_CHAIN_LEDGER_OWNER, type QualityChainFact } from "./quality-chain-health"; // 2026-12-25 W1（#1719）: 質の仕組みの朝の点検の赤の続き
import { switchEffectFlowVerdict, type SwitchEffectFact } from "./switch-effect"; // 2026-12-25 W2（#1704）
import { joinPartRecords } from "./changed-tests"; // 2027-01-02 統括役: 分けて回した回（--part）は全部の組がそろった時だけ1回分
import { kbDigestVerdict, KB_DIGEST_STALE_DAYS, type KbDigestFact } from "./kb-digest-plan"; // 2026-12-25 W1（#1701 ③）: 分野の今の決まりのまとめの古さ
import { decisionLedgerVerdict, DECISION_WINDOW_DAYS, DECISION_GRACE_HOURS, type DecisionLedgerFact } from "./decision-ledger-row";
import { PROMOTE_MIN_SCORE } from "./pillar-rank"; // 2026-12-26 統括役（#1837 ④・#1881 ①）: 柱の列の並べの線 // 2026-12-26 統括役（#1767 ②）: 決めに台帳の行
import { ownerRequestVerdict, PEOPLE_WINDOW_HOURS, STALE_TODO_HOURS_P01, STALE_TODO_HOURS_P2, type OwnerRequestFact } from "./owner-request-managed"; // 2026-12-25 W1（#1701 (4)・#1723）: 竹内さんの頼みの管理（③ todo の止まりの線は W2 #1754）
import { fitLoopVerdict, FIT_LOOP_MIN_TURNS, FIT_LOOP_PARSE_FAIL_LINE, FIT_LOOP_STALE_HOURS, type FitLoopFact } from "./fit-loop-files"; // 2026-12-25 W2（#1721・KB 52a707ff）: 当てはめの輪の晩ごとの1行（ファイルだけ・輪の部品は読まない）
import { mergeWaitVerdict, MERGE_WAIT_HOURS, type MergeWaitFact } from "./merge-wait"; // 2026-12-25 W2（KB 4a34cb19・c6a9eb08）: 作業員が sha で報告した直しの合流待ち
import { backdataFlowVerdict, type BackdataFlowFact } from "./backdata-red"; // 2026-12-26 W2（#1764 ②・KB 4c9a9e9a・8a553342）: 近い過去の番の表のバックデータの毎朝の点検
import { mapFlowVerdict, MAP_RED_LEDGER } from "./map-red"; // 2026-12-28 W2（#1966 ⓪-0・KB 45d76c58・87b038bd）: 地図の枝とステータスの毎朝の物差し（赤は作り→#1966・先読み→#1964）
import { STATION_LEARN_STALE_HOURS, type StationLearnApplyFact } from "../../app/lib/station-learn-apply"; // 2026-12-26 W2（#1445・KB b7a0c71e）: 確かな物だけ当てる毎朝の要約
import { clockTimeoutVerdict, brainClockMetrics, CLOCK_RED_PCT, CLOCK_MIN_N, CLOCK_METER_STALE_DAYS, type BrainClockFacts } from "../../app/lib/brain-clocks"; // 2026-12-26 W2（#1834・KB 194847ce）: ブレインの道の時計の時間切れ
import { problemFieldsVerdict, PROBLEM_FIELDS_FILE, PROBLEM_FIELDS_STALE_H, type ProblemFieldsFact } from "./problem-field-reach"; // 2026-12-26 W2（#1887）: 問題集の欄の届き
import { ownerWindowAheadVerdict, WINDOW_SPAN_DAYS, WINDOW_MIN_N, WINDOW_AHEAD_DAYS, SOLVE_FRESH_H, SOLVE_NIGHT_GAP_DAYS, type OwnerWindowFact } from "./owner-window-ahead"; // 2026-12-26 W2（#1835 ③・KB 2c377b1d）: 窓が細る前に全部の記録の物差し
import { examFromAllRecordsVerdict, EXAM_ALL_RECORDS_MIN_N } from "./exam-all-records-flow"; // 2026-12-26 W2（#1835・部品⑤・統括役 21時台）: 全部の記録の物差しが新しく番の数も足りる
import type { GapFourPointsFacts } from "./pattern-book"; // 2026-12-28 統括役（#1601 ②・KB c172733e）: 見つけた穴を閉じる時の4点の門
import { mustDoPillarVerdict, MUST_DO_ACTIVE_STALE_HOURS, MUST_DO_MADE_STALE_HOURS, MUST_DO_WAIT_GRACE_HOURS, MUST_DO_WAIT_MAX_AHEAD_HOURS, type MustDoFact } from "./must-do-pillars"; // 2026-12-27 統括役（#1949・柱8・KB 8a553342）: 絶対リストの止まり
import { examNullNamedVerdict, type ExamNullNamedFact } from "./exam-null-named"; // 2026-12-29 作業員W2（#2036 ③）: 名前の無い試験の null を赤に
import { returnsOf, RETURN_GRACE_H, RESULTS_GRACE_H, type ReturnRow } from "./next-work"; // 2026-12-29 統括役（#2063・KB 303df21a）: 割り込みの後に戻り先へ戻ったか
import { GATE_TESTS } from "./changed-tests"; // 2026-12-30 統括役（#2113）: 合流の前に関所を回したか（gate_tests_before_merge）
import { REVIEW_TYPE_DAYS, REVIEW_TYPE_MIN_N, REVIEW_TYPE_SELF_ITEM, type ReviewTypeLinks, type ReviewTypeTried } from "./exam-review"; // 2026-12-30 統括役（#2079 の線③）: 振り返りの同じ型が台帳の行になったか
import { MAP_CHILD_STALE_DAYS, MAP_IDEAS_ITEM, MAP_PILLAR_ROOT, type MapChildren, type MapIdeaFloat } from "./map-pillar-watch"; // 2026-12-30 統括役（#2006 の ⑤）: 柱4 の子の止まりと浮いた地図の案
import type { IdleHoleRow } from "./weak-leaf-ledger"; // 2027-01-02 作業員W1（#2235）: 動いていない地図の穴の行（型だけ）
import { floorVerdict, type FloorHit } from "./importance-floor";
import { kbReachVerdict, type KbReachDay, type KbSitWatch } from "../../app/lib/kb-reach-gap"; // 2027-01-01 統括役（#2243・KB 47a264e1）: 決めがブレインに届く道 // 2027-01-01 統括役（#2242・KB 47a264e1）: 重要度の床
import { loopAutonomyVerdict, type JunctionRow, type LoopJunction } from "./loop-autonomy"; // 2027-01-01 統括役（#2236・KB b034e57b・ea6e70ef）: 自律の輪のつなぎ目
import { backlogMapVerdict, type BacklogDay, type BacklogQueue, type QueueSnapshot } from "./backlog-queues"; // 2027-01-01 統括役（#2234・KB 2fc83c3a・09fb006e・77a90990）: 放置の地図
import { flowBalanceVerdict, untouchedVerdict, type FlowBalance, type UntouchedTodo } from "./ledger-flow-balance"; // 2027-01-01 統括役（#2233 S1・KB 5e943e64・4ef50198）: 台帳の流入と流出・一度も進まない未着手
import { citeFormsVerdict, CITE_FORMS, CITE_FORM_READERS, CITE_FORMS_STALE_H, type CiteFormsFact } from "./exam-problem-decisions"; // 2026-12-31 W2（#2061）: 決めを引く形のうちどの持ち方にも当たらない形
import { mustSeeLines } from "./must-see"; // 2027-01-02 統括役（竹内さん 01/02 10時台「絶対見るものは絶対見るようにして」・KB b180ea8a・CLAUDE.md 絶対ルール 10）: 絶対に見る物を芯の一番上に
import { QD_SCOPE_REFUSED_MARK } from "./quality-daily-write";
import { examLessonsBackVerdict, EXAM_LESSONS_FILE, EXAM_LESSONS_STALE_H, type ExamLessonsFact } from "./exam-lessons-back"; // 2027-01-02 作業員W2（#1661）: 試験の外れが学びの下書きに返っているか // 2027-01-02 作業員W1（#2282）: 表の決まりの断りの目印（晩の費用0の仕事の落ちの型）

export type FlowState = "ok" | "bad" | "unknown";
/** blockingLeftMin＝鍵の blockingUntil までの残り分（長く止まる同期の呼び出しの最中・朝の1枚など）。無い・過ぎた時は null か負 */
export type FlowRunner = { name: string; exists: boolean; beatAgeMin: number | null; blockingLeftMin?: number | null };
export type FlowFacts = {
  nowMs: number;
  /** 見張り（rollout-watch）が quality_daily に残した最後の1行（watch:rollout）。無ければ day は null */
  watch: { day: string | null; mode: string | null; names: number | null; judged: number | null };
  /** 段の表で pct の行の数（見張るべき数） */
  tablePct: number;
  /** 試験の結果: 手元の results の名前（48時間）・exam_runs の名前（48時間）・係の記録の「DBには残せません」の行（24時間） */
  exam: { fileLabels: string[]; dbLabels: string[]; noKeyLines: number };
  /** 段 yuma の名前と、YUMA の会話の直近7日の番の数 */
  yuma: { names: string[]; turns7d: number };
  /** pct:10 に10日を超えて置いたままの名前・pct:50 に7日を超えて置いたままの名前 */
  pctLong: { pct10: string[]; pct50: string[] };
  runners: FlowRunner[];
  /** quality_daily core:off_backlog の今と7日前（作ったまま off の山） */
  offBacklog: { now: number | null; weekAgo: number | null };
  /** exam_runs で tsc でない最後の試験の時刻（ISO） */
  lastBrainExamAt: string | null;
  /** 記録だけ（試験の要らない物）なのに既定 off で、段の表に行も無いスイッチ（since はコメントの日付・無ければ null）。名簿を読めなければ null */
  recordOnlyOff: Array<{ name: string; since: string | null }> | null;
  /** 毎朝の自己改善の報告（memory/self_improve_daily/*.md）を書いた日（JST・書いた時刻で数える）。置き場を読めなければ null */
  morningRuns: string[] | null;
  /** ブレインが見送る状態（line_status が unfollowed／blocked）なのに、7日以内にお客様が話している会話（id 頭8字・状態・最後の発言 ISO）。読めなければ null */
  talkingWhileSkipped: Array<{ id8: string; status: string; lastAt: string }> | null;
  /** 最後のお客様の通の時刻（YUMA も数える＝LINE の受け口が生きている印）。読めなければ null（2027-01-02 統括役） */
  lineSilence?: { lastAt: string | null } | null;
  /** 竹内さんへの確認事項の台帳（owner_questions）: 未回答の問いの最後に見せた・触った時刻（updated_at）・最後に足した時刻・
   *  答え待ちの作業の記録（work_log の waiting_owner・3日）・晩の口の控え（owner-questions-pending.json のうち台帳に無い行）。読めなければ null */
  ownerQuestions: { open: Array<{ id8: string; touchedAt: string; aiVerdict?: string | null }>; lastCreatedAt: string | null; waitingOwner3d: number; pending: { rows: number; at: string | null } | null } | null;
  /** 7日に答えた確認事項 × source_ref の台帳の行（2026-12-26 統括役 #1888）。読めなければ null */
  ownerAnswers?: AnswerItemFact[] | null;
  /** 2027-01-02 統括役（#2026 の続き）: 閉じていない行の blocker が答えの出た（か閉じた）問いだけを待ったままの行。読めなければ null */
  questionBlockers?: { rows: StaleBlockerRow[] } | null;
  /** 2026-12-26 統括役（#1838・#1770）: quality_daily の own:_reach:summary の一番新しい行（null＝読めなかった・row: null＝行が無い） */
  fourCounts?: { row: FourCountsFact | null } | null;
  /** 2026-12-27 統括役（#1879）: 連携の切れの輪の計画（scripts/lib/reach-gap-run.ts の reachGapFacts・読めない時は null） */
  reachGaps?: { plan: ReachGapPlan; foundation?: import("./foundation-gap-rows").FoundationGapPlan | null } | null;
  rankHits?: RankHitsFacts | null;
  /** 竹内さんの指摘の帳面（owner_pointers）: 受けたまま3日を超える行の数と一番古い時刻・7日で足した行・7日で設計知見に入れた竹内さんの決定の行。読めなければ null */
  ownerPointers: { receivedOld: number; oldestReceivedAt: string | null; created7d: number; kbDecisions7d: number } | null;
  /** 係が晩の初めに流す費用0の仕事の、最後の晩の出力（exam-cache/night-out/<晩>/<台本>.txt）の数え（nightOutTally）。night は晩の鍵（晩の始まりの JST の日）。置き場を読めなければ null */
  nightJobs: ({ night: string | null; chain?: NightChainFact | null } & NightOutTally) | null;
  /** 2027-01-02 作業員W2: 係が晩ごとに書く鎖の同期の部分の分（conductor-marks/night-chain-times.jsonl）。undefined＝集めていない前の形・null＝読めなかった */
  nightChainTimes?: ChainTimesRow[] | null;
  /** 係と台本が読む .env.local に DB の鍵（SUPABASE_SERVICE_ROLE_KEY）の行があるか（中身は読み出さない）。読めなければ null */
  envKeys: Array<{ where: string; exists: boolean; hasKey: boolean }> | null;
  /** 拡張が押せなかった駅・言葉の学び（KB 1c8fe0f8）: servedBad＝本番の配る口（GET /api/station-map）が今配っている駅でない行の数（読めなければ null）・
   *  openRecent＝7日以内に出て open のままの原因の行（station_missing・route_missing・area_unresolved）の種類・closed14d＝14日以内に閉じた行。原因の表を読めなければ null */
  //   2026-12-26 W2（#1445・KB b7a0c71e）: recurred＝閉じた後にまた出た行（search-audit-server の bumpCauses は閉じた行を開き直さない＝数えないと隠れる）・
  //   apply＝毎朝の「確かな物だけ当てる」の要約（station-miss-learn --apply-sure・無ければ null＝まだ回っていない）
  stationLearn?: { servedBad: number | null; openRecent: number; closed14d: number; recurred?: number; apply?: StationLearnApplyFact | null } | null;
  /** 台帳の building・testing・blocked の行（投げ出しの候補を数える元）。読めなければ null */
  ledgerOpen?: LedgerRow[] | null;
  /** 2026-12-29 統括役（#2063）: return_to の付いた行（割り込みの仕事）と戻り先。読めなければ null */
  returnRows?: ReturnRow[] | null;
  /** 14日以内に dropped にした行のうち理由の無い物（blocker が空・next_step にやらない理由も置き換え先も無い）。読めなければ null */
  droppedNoReason?: Array<{ id: number; title: string; owner: string | null }> | null;
  /** 14日以内に、竹内さんの頼みの行を竹内さんの確認なしで dropped にした行（KB e5927f92） */
  ownerDroppedUnconfirmed?: Array<{ id: number; title: string; owner: string | null }> | null;
  /** 2026-12-26 統括役（#1837・KB e237c114）: 柱の外の開いた行（親の木が柱に届かない・on／done／dropped 以外・柱の行は除く）の数・竹内さんの頼みの数・一番古い日数。読めなければ null */
  /** open は作って 6時間を過ぎた柱の外の開いた行・fresh は自動の入口（3時間ごと）を待つ行（#1837 ①） */
  pillarOutside?: { open: number; fresh?: number; req: number; oldestDays: number | null } | null;
  /** 2026-12-26 統括役（#1838・KB f06c2a00）: 7日以内に on／done にした行のうち本番の数（持つ→届く→使う→反映・measured_*）の無い物。読めなければ null */
  closedNoMeasure?: Array<{ id: number; title: string; owner: string | null; origin: string | null; why?: string }> | null;
  /** 2027-01-01 統括役（#2233 S1）: 昨日までの7日の作った・閉じた（台帳の頁の読み pillarLedgerFacts と同じ読み） */
  ledgerBalance?: FlowBalance | null;
  /** 2027-01-01 統括役（#2233 S1）: 一度も進まないまま14日を越えた未着手 */
  untouchedTodo?: UntouchedTodo[] | null;
  /** 2027-01-01 統括役（#2234）: 放置の地図（quality_daily backlog:* の行列ごとの一番新しい日と7日前の数）。読めなければ null・読んでいなければ undefined */
  backlogMap?: { queues: ReadonlyArray<BacklogQueue>; latest: ReadonlyMap<string, BacklogDay>; weekAgo: ReadonlyMap<string, QueueSnapshot> } | null;
  /** 2027-01-01 統括役（#2236）: 自律の輪のつなぎ目（名簿 scripts/lib/loop-autonomy.ts）と、証拠の物差しの一番新しい行（quality_daily・直近10日）。undefined＝読んでいない・null＝読めなかった */
  loopAutonomy?: { junctions: ReadonlyArray<LoopJunction>; latest: ReadonlyMap<string, JunctionRow> } | null;
  /** 2027-01-01 統括役（#2242・KB 47a264e1）: 竹内さんが答えた問い（45日）の source_ref が指す開いた行。undefined＝読んでいない・null＝読めなかった */
  importanceFloor?: ReadonlyArray<FloorHit> | null;
  /** 2027-01-01 統括役（#2243）: 決めがブレインに届く道の朝の数（一番新しい日と7日前）。undefined＝読んでいない・null＝読めなかった */
  kbReach?: { latest: KbReachDay | null; weekAgo: KbReachDay | null; /** 2027-01-02（#2304）夜の札付けの数（まだ無ければ null） */ sit?: KbSitWatch | null } | null;
  /** 2027-01-02 作業員W1（#2293・KB 599027c6）: 外れから学ぶ輪の手の事実（外れの層の行 直近4日・段の途中・影の名簿・影の行 7日）。undefined＝読んでいない・中の null＝読めなかった */
  missLearn?: MissLearnFacts | null;
  /** 2027-01-02 統括役（#2253・KB 180ef0ef）: 出口の数の事実（計画の控え・係の印・1本だけの組の控え・朝の判定が読んだ数・自動で on の14日）。undefined＝読んでいない・中の null＝読めなかった */
  exitChain?: ExitChainFacts | null;
  /** 弱い所の表の結び（#1837 ③）: 直近14日に出た弱い所のある分野の数と、開いた束が無い・36時間更新されていない分野 */
  weakLink?: { active: number; areas: number; gaps: Array<{ area: string; why: string }> } | null;
  /** 柱の列の並べ（#1837 ④・#1881 ①・KB 931ffc7f）: 前に出す候補（自動の帯で点が線を越え、手の帯の一番軽い行より重い）・点の順でない行の数・候補のうち竹内さんの決めにつながる数。読めなければ null */
  pillarRank?: { candidates: Array<{ id: number; pillar: number; score: number; title: string; decision: boolean }>; unsorted: number; decisionBehind: number } | null;
  /** 柱の「今」の行のうち、作業の前に読む決まり（RAG・#1881 ③）の印が無い・7日より古い物。読めなければ null */
  headRules?: { heads: number; missing: Array<{ pillar: number; id: number }> } | null;
  /** 夜の決めの数えの、台帳の行の無い決めの数（quality_daily core:decision_floating の一番新しい日・#1881 ②④）。読めなければ null */
  decisionFloating?: { value: number; n: number | null; day: string } | null;
  /** 2026-12-31 統括役（#1608 ①）: 宙に浮いたスイッチ（作ったまま off・誰の開いた行にもつながっていない）の数（quality_daily core:switch_off_orphan の一番新しい日・n＝名簿の既定 off で段の表に行の無い数）。読めなければ null */
  switchOrphan?: { value: number; n: number | null; day: string } | null;
  /** 2026-12-31 統括役（#1608 の部品の2つ目）: 宙に浮いた物差し（書かれるのに書き手の外のコードが読まず、開いた台帳の行にも出ない族）の数（quality_daily core:metric_floating の一番新しい日・
   *  n＝直近7日に書かれた族の数）。読めなければ null */
  metricFloating?: { value: number; n: number | null; day: string } | null;
  /** 2026-12-29 作業員W1（#1677 ③）: 印の置き場の見張りの一番新しい1行（quality_daily switch_mark_place_red・晩の鎖の scripts/audit-switch-mark-places.ts --write・
   *  読みは scripts/lib/switch-mark-place-facts.ts）。行が無い・読めなければ null・読んでいなければ undefined */
  switchMarkPlace?: SwitchMarkPlaceFact | null;
  /** 数待ち（期限の中）の閉じの数と、済みの線（12/26 16時）の前に根拠なしで閉じた数（#1838） */
  closedWaiting?: number | null;
  closedBeforeLine?: number | null;
  /** 見つけた穴（found_gap）を閉じる時の4点の門（#1601 ②・pattern-book の closedGapsWithoutFourPoints）。読めなければ null */
  gapFourPoints?: GapFourPointsFacts | null;
  /** 2026-12-30 統括役（#2093・KB e1b48e32）: 頼みの行と弱い所の行の線（【線】）の門（scripts/lib/close-line.ts の closeLineFacts）。読めなければ null */
  closeLine?: CloseLineFacts | null;
  /** work_log の作業ごとの最後の行（途中のまま閉じていない作業を数える元）。読めなければ null */
  threads?: ThreadLast[] | null;
  /** 2027-01-02 統括役（work_log_unclosed）: 途中のまま3日を超えた作業の作業名の「#番号」の行の段（id→段・読めた行だけ）。読めなければ null（前の数え方＝全部赤） */
  threadLedger?: Record<string, string> | null;
  /** 今の作業員（3日以内に動いた building・testing の持ち主・統括役は除く）ごとの building の数と最後の動き（work_log の行・台帳の更新）。読めなければ null */
  workers?: Array<{ name: string; building: number; lastMoveAt: string | null }> | null;
  /** quality_daily の日ごとの行の数（JST の昨日から新しい順に15日）と、昨日・多い日の種類（metric の「:」の前）。読めなければ null */
  metrics?: { days: Array<{ day: string; rows: number }>; lastFamilies: string[] | null; baseFamilies: string[] | null } | null;
  /** 第2の竹内の取り込み（12/24 W1・台帳 #1613）: 毎日の回の最後の成功（cron_run_logs second-takeuchi-data の result_json.import.ok）・最後の回の誤り・記録の数・
   *  答えが来て3日を過ぎても当たり外れの無い予想（ai_verdict の予想・14日以内・任せた問い＝verdict_by owner_verdict は採点済みで数えない #2177）。表が無い（DDL の前）・読めなければ null */
  secondTakeuchi?: {
    lastImportOkAt: string | null; lastImportError: string | null; records: number; records7d: number | null; unscored3d: number;
    /** 毎日の回の種類ごとの数え（result_json.coverage・新しい順・12/24 夜 W1 #1635）。読めなければ null・前の版の回は coverage が null */
    coverage?: Array<{ at: string; coverage: unknown }> | null;
    /** 2026-12-28 統括役（#2009・柱7）: 答え済み（status=answered）なのに答え（answer）か答えの時刻（answered_at）が空の問い（30日・更新の時刻で）。
     *  12/27 23時台〜12/28 0時台の竹内さんの答え17行が、答えを owner_verdict に入れたまま answer・answered_at が空だった＝
     *  answerRecord が not_owner で飛ばし、第2の竹内の記録にも予想の当たりの数にも入らず、採点待ち（unscored3d）も 0 のまま緑に見えた。読めなければ null */
    brokenAnswered?: number | null;
    /** 判定の欄（owner_verdict）が5つの名前（当たり／外れ:軸／外れ:原則／はみ出し／任せた）以外の問い（14日・ai_verdict に予想のある物）。読めなければ null */
    oddVerdict?: number | null;
  } | null;
  /** 試験の問題の書き手の札（12/24 夜 W1・#1649・writer-labels.json の数・札の付かない問題と最初の時刻・problems.json の更新の時刻）。札の表が無ければ null */
  writerLabels?: WriterLabelFacts;
  /** 朝の報告の竹内さんの番の物差しの n（12/24 W1・#1600）: quality_daily の scope=takeuchi・OWNER_TURN_MEASURES の metric を日（主の日）ごとに・新しい順に10日まで。読めなければ null */
  ownerTurnN?: Array<{ day: string; n: Record<string, number | null> }> | null;
  /** 見込みの突き合わせが判定できているか（12/24 W1・#1591・統括役の決め 2・C 確かめ）: 窓を過ぎた見込み（細い物を除く）・そのうち pending・細い（n<MIN_N）で外した物・
   *  今の見込みの物差し（FORECAST_WATCH_TURNS が on＝watch:match_7d・off＝core:conductor_aix）とその quality_daily の n（8日）。読めなければ null */
  forecastHealth?: { metric: string; minN: number; past: number; pendingPast: number; thin: number; nDays: Array<{ day: string; n: number | null }> } | null;
  /** quality_daily の物差しの族（metric の「:」の前）ごとの書かれた日（今日＋前の14日の読み＋控え exam-cache/metric-family-days.json・45日まで）と、
   *  止まりの候補の族の書き手（最後の日の行の source とどこから流れるか）。refDay＝JST の昨日（12/24 W2・KB 9e0ef8e5）。読めなければ null */
  metricFamilies?: { refDay: string; days: FamilyDays; /** 2027-01-02 作業員W2（#2255）: 材料の足りない日の行（<族>:_thin）の日（無ければ今まで通り） */ thin?: FamilyDays; writers: Record<string, FamilyWriter> } | null;
  /** 繰り返す仕事（cron_run_logs の名前ごとの新しい回）。読めなければ null */
  cronJobs?: Array<{ name: string; runs: CronRun[]; /** 前の3日の同じ時刻（±1時間）に回っていた日の数（60回が20時間に収まる仕事だけ数える・読めなければ null）12/25 */ sameHourDays?: number | null }> | null;
  /** vercel.json の cron のうち cron_run_logs に名前が無い物（止まっても見えない仕事）。読めなければ null */
  cronUnlogged?: string[] | null;
  /** 記録の無い cron を route の文で分けた物（包んでいない／GET が無い＝405／包んだがまだ回っていない・2026-12-23 作業員W1 #1458）。無ければ分けずに出す */
  cronUnloggedSplit?: { notWrapped: string[]; noGet: string[]; wrappedNotRun: string[]; unread: string[] } | null;
  /** 台帳の next_step の「直し済み: <名前> <sha> MM/DD HH:MM（MM/DD HH:MM の回で見る）」（閉じていない行・2026-12-26 統括役 #1888）。読めなければ null＝印なしと同じ扱い */
  cronFixNotes?: CronFixNote[] | null;
  /** 2026-12-31 統括役（#2165・cron_near_limit）: cron の route の上限の秒（名前→秒・書いていない route は 300）。読めなければ null */
  cronLimits?: Record<string, number> | null;
  /** 関所の試験の結果（gate-result/main の枝・GitHub Actions の gate-tests が main への push ごとに置く）。読めなければ null・まだ枝が無ければ state=missing */
  gateTests?: { state: "ok" | "ng" | "missing"; sha: string | null; mainSha: string | null; mainAt: string | null; lines: string[] } | null;
  /** 書いた設定が本番で効いているか（scripts/lib/settings-reach.ts・#1481 W2 12/23）: 関数の場所（preferredRegion・vercel.json の functions.regions と本番の X-Vercel-Id の2つ目）と、
   *  段の表で pct・yuma なのに入れ物の外でしか読まれない名前（how: outside_only／gated_entry＝API_SWITCH_STAGE_ENTRY の口だけ／ctx_no_id＝入れ物の中だが会話 id が無い口だけ・12/23 W1／load_time＝読み込み時の定数）。読めなければ null */
  settingsReach?: { regionMiss: Array<{ route: string; want: string[]; got: string | null; via: string }>; regionOk: number; regionUnknown: string[]; noCtx: Array<{ name: string; stage: string; how: string }> | null; noCtxSeen?: NoCtxSeen | null;
    /** 拡張が呼ぶ口の場所（scripts/lib/extension-api-regions.ts・#1633 W2 12/24）。sin1 にも残す名簿にも無い口・名簿の食い違い。読めなければ null・集めていなければ無し */
    extPlacement?: { total: number; sin1: number; stay: number; unplaced: Array<{ route: string; files: string[] }>; stayButSin1: string[] } | null } | null;
  /** 直近48時間の試験の回ごとの、全部の回でブレインが null（ふるい・審査の網で止まった）の問題の数（scripts/check-improve-flow.ts の localBrainNullFacts・12/24 W1）。
   *  pair は比べる相手の組の名（「-main-」⇔「-on-」・前＝base-snap は「<名>（前）」）。結果の置き場を読めなければ null */
  examBrainNull?: ExamNullGroup[] | null;
  /** 2026-12-29 作業員W2（#2036 ③）: 直近2晩の試験の null のうち理由の名前の無い回（exam-queue/results/*.out.log を exam-null-watch で読む・scripts/lib/exam-null-named）。読めなければ null */
  examNullNamed?: ExamNullNamedFact | null;
  /** 毎朝の自己改善の最後の成功（cron_run_logs の self-improve・--only でない回）・その後に落ちた記録の数・係の印（12/24 W1・KB 9e0ef8e5）。読めなければ null */
  selfImprove?: SelfImproveFacts | null;
  /** 型の点検の1日（JST）の回数（exam-queue/tsc-daily.json・係の tscDailyGate が上限に当たった日に notifiedDay を書く・12/24 統括役）。読めなければ null */
  tscDaily?: { day: string | null; n: number | null; notifiedDay: string | null } | null;
  /** 2026-12-27 統括役（#1939）: 試験の作業ツリー（exam-night）が、そこで試験を流している最中に動いた回（直近 days 日・reflog と conductor.log・stall-detectors の movesDuringRuns）。読めなければ null */
  examWorktreeMoves?: { moves: Array<{ atMs: number; what: string; label: string }>; spans: number; days: number } | null;
  /** 2026-12-27 統括役（#1951）: 直近 days 晩の夜の基準と2つ目の目（OpenAI）の「積んだ」「流す:」の回数（係の conductor.log・stall-detectors の nightBaseOnceOf）。読めなければ null */
  nightBaseOnce?: { nights: NightBaseOnceNight[]; days: number } | null;
  /** 2027-01-01 作業員W2（#2196）: 列の頭の追い越し（係の conductor.log の直近 days 日の対＝stall-detectors の queueHeadOrderOf・列の長く待つ依頼＝queueLongWaitsOf）。読めなければ null */
  queueHeadOrder?: { cases: QueuePairCase[]; overtakeLines: string[]; longWaits: QueueLongWait[]; days: number } | null;
  /** 2027-01-01 作業員W2（#2199）: DeepSeek の残高の一番新しい読み（<exam-cache>/cost-watch の ds-balance-last.json〔係の関所・10分に1回まで〕と ds-balance.jsonl〔費用の見張り〕の新しい方）・
   *  残高の線（COST_WATCH_BALANCE_LOW_USD・既定 $10）・その日の竹内さんへの確認事項の答え（cost-watch の summary.json の ask）。読めなければ null */
  dsBalance?: { usd: number | null; at: string | null; lineUsd: number; source: string; ask: string | null } | null;
  /** 毎朝の自己改善の新しい回（--only でない成功の回・新しい順）の落ちた節の名前（cron_run_logs の result_json.sectionFails・12/24 W2 #1625）。
   *  fails が null の回は残していない古い回。読めなければ null・集めていなければ無し＝？ */
  selfImproveSections?: Array<{ at: string; fails: string[] | null }> | null;
  /** 試験の考え方の7つの原則の事実（scripts/lib/exam-thinking-canon.ts の数の元・check-improve-flow の examThinkingFacts・12/24 W2 #1628）。集めていなければ無し＝？ */
  examThinking?: ExamThinkingFacts | null;
  /** 研究の型の点検表の事実（scripts/lib/research-checks-canon.ts・数を作る作業が出来た点検から check-improve-flow の researchFacts が集める・12/24 W2 #1648）。集めていなければ無し＝？ */
  research?: ResearchFacts | null;
  /** 夜の手元の DB の要求の数（quality_daily の db_reads:night の新しい1行・毎朝の1枚が db-throttle の数えの行を晩で合わせて書く・12/24 W2 #1631）。
   *  読めない・行が無ければ null・集めていなければ無し＝？ */
  nightDbReads?: { night: string; maxHourN: number; maxHour: string | null; total: number; line: number; processes?: number } | null;
  /** 試験の守りの種類（exam-foundation.json の guardKindCounts・typedGuards・効く問題が2問以上のスイッチで種類がそろった数・12/24 W2 #1587 の足し）。読めない・数が無ければ null・集めていなければ無し＝？ */
  examGuards?: ExamGuardFact | null;
  /** 古い決め打ちとブレインの毎晩の表（quality_daily rule_vs_brain の新しい1行・晩の費用0の仕事 scripts/audit-rule-vs-brain.ts が書く・12/24 W2 #1644）。
   *  読めない・行が無ければ null・集めていなければ無し＝？ */
  ruleVsBrain?: RuleVsBrainFact | null;
  /** 2026-12-25 作業員W2（#1682 段1）: 全部の記録の番の表の要約（exam-cache/full-record/summary.json）。表が無ければ null・読んでいなければ undefined */
  fullRecord?: FullRecordFact | null;
  /** 2026-12-26 作業員W2（#1764 ②）: quality_daily の backdata:*（一番新しい日の行と前の7日の行）。読めなければ null・集めていなければ undefined */
  backdata?: BackdataFlowFact | null;
  /** 2026-12-26 作業員W2（#1834・KB 194847ce）: ブレインの道の時計の物差し（quality_daily・正本 app/lib/brain-clocks.ts の物差しの名・JST の今日から9日）。読めなければ null・集めていなければ undefined */
  brainClocks?: BrainClockFacts | null;
  /** 2026-12-26 作業員W2（#1835 ③・KB 2c377b1d）: 竹内さんとの一致の窓（quality_daily reply_match・scope takeuchi の日ごとの n と reply_match_28d の新しい1行）と
   *  全部の記録の物差しの要約（exam-cache/full-record-solve/summary.json の数だけ・scripts/lib/owner-window-ahead.ts）。日ごとの行が読めなければ daily null・集めていなければ undefined */
  ownerWindow?: OwnerWindowFact | null;
  /** 2026-12-26 作業員W2（#1887）: 問題集の欄の届き（係の作業ツリーの scripts/brain-exam/problem-fields.json・毎晩 scripts/exam-problem-fields.ts が書く）。無ければ null・集めていなければ undefined */
  problemFields?: ProblemFieldsFact | null;
  /** 2026-12-27 作業員W2（#1698 頼み5）: 脚ごとの鍵が要る読みの欠け（quality_daily exam_matmiss:leg・判定する晩とその前の3晩・係が依頼の終わりに書く・scripts/lib/exam-matmiss-legs.matMissLegFacts）。読めなければ null・読んでいなければ undefined */
  matMissLegs?: MatMissLegsFact | null;
  /** 2026-12-30 統括役（#2079 の線）: 係が終えた対のうち振り返りの1枚が無い・答案より古い対（scripts/exam-review.ts の reviewGapsOf・答案の置き場は今いる場所の scripts/brain-exam/results）。読めなければ null・読んでいなければ undefined */
  examReviewGaps?: ExamReviewGapsFact | null;
  /** 2026-12-30 統括役（#2079 の線③）: 7日の振り返りの同じ型（2回以上）ごとに、型の字のある台帳の行（scripts/lib/exam-review.ts の reviewTypeLinksOf・台帳は柱の読みと同じ全部の読み）。読めなければ null・読んでいなければ undefined */
  reviewTypeLinks?: ReviewTypeLinksFact | null;
  /** 2026-12-30 統括役（#2006 の ⑤・竹内さん 12/28 KB 44dcf315）: #2006 の浮いた地図の案（null＝#2006 の行が読めない）と柱4 の直の子の済み・7日動かない（scripts/lib/map-pillar-watch.ts）。台帳が読めなければ null */
  mapPillar?: MapPillarFact | null;
  /** 2026-12-31 作業員W2（#2061）: 退役の見張りの記録（exam-cache/problem-decisions-retired.json）の at と決めを引く形の数え citeForms（scripts/lib/exam-problem-decisions.ts の citeFormsFactOf）。ファイルが無ければ null・読んでいなければ undefined */
  goldCiteForms?: CiteFormsFact | null;
  /** 2027-01-02 作業員W2（#1661）: 学びの下書きの控え（exam-cache/exam-lessons-shadow.json）。null＝控えが無い・読んでいなければ undefined */
  examLessons?: ExamLessonsFact;
  /** 2026-12-25 統括役（#1681 段1・W1 の頼み）: 地図まわりの「作ったまま off」の作戦の表への割り当て（scripts/strategy-builtoff-check.ts と同じ条件）。読めなければ null・読んでいなければ undefined */
  strategyBuiltOff?: StrategyBuiltOffFact | null;
  /** 2026-12-25 作業員W2（#1680）: 試験の OpenAI の余りの記録（exam-cache/openai-spare の runs.jsonl・gate.jsonl）。runs.jsonl が無ければ null・読んでいなければ undefined */
  examSpare?: ExamSpareFact | null;
  /** 2026-12-25 作業員W1（#1681・統括役 12/25 03:43）: 作戦の表の読み出しの要約（exam-cache/strategy-table/summary.json の時刻・材料の表の時刻・朝の1行）。表が無ければ null・読んでいなければ undefined */
  strategyReadout?: StrategyReadoutFact | null;
  /** 2026-12-25 作業員W1（#1700・統括役 12/25 4時）: 週の振り返りの竹内さんへの問いの一番新しい時刻（owner_questions の source_kind）と回の記録の新しい5回（cron_run_logs の conductor-reflection）。読めなければ null・読んでいなければ undefined */
  reflection?: ReflectionFlowFact | null;
  /** 2026-12-25 作業員W1（#1709 ②・統括役 12/25 05:05）: 全部の試験の晩の回しの要約（exam-cache/all-tests-night.json）。無ければ null・読んでいなければ undefined */
  allTests?: AllTestsFact | null;
  /** 2026-12-31 統括役（#1922）: 影で割れた番→試験の問題の取り込みの回の記録（scripts/shadow-exam-intake.ts が書く exam-cache/shadow-intake/runs.jsonl）。読めない時は null */
  shadowIntake?: IntakeFact | null;
  /** 2027-01-01 統括役（#2183）: 本番の影の比べの関所（採点済みの行の数・on のまま負け・段上げで上げない本数）。null＝読めない */
  shadowGate?: ShadowGateFact | null;
  /** 2026-12-25 作業員W2（#1707）: 晩ごとの本物の外れの表の2組の結果と係の印（scripts/lib/realmiss-auto.realmissNightFacts）。係の置き場が無ければ null・読んでいなければ undefined */
  realmissNights?: RealmissNightsFact | null;
  /** 2026-12-25 作業員W1（#1709 の記録・統括役 12/25 05:36）: main の頭と changed-tests の回の記録（exam-cache/changed-tests/runs.jsonl）。記録が無ければ null */
  changedTests?: ChangedTestsFact | null;
  /** 2026-12-25 作業員W1（#1719・統括役 12/25 08:05「quality-chain-health の赤を流れの点検の行にする（3日続いたら台帳に1行・同じ題は1行）」）: 朝の質の仕組みの点検を晩ごとに当て直した赤（新しい晩が先頭・quality-chain-health の qualityChainFacts）。読めなければ null・読んでいなければ undefined */
  qualityChain?: QualityChainFact | null;
  /** 2026-12-25 作業員W2（#1704）: 朝の audit-night-results のスイッチごとの効きの判定の控えの頭（scripts/lib/switch-effect-files.switchEffectFacts）。控えが無ければ null・読んでいなければ undefined */
  switchEffect?: SwitchEffectFact | null;
  /** 2026-12-25 作業員W1（#1701 ③・統括役 12/25 09:30「古さが見える1行…赤の線も理由と一緒に」）: 分野の今の決まりのまとめ（design_rules_digest）の作った日と、
   *  まだ週のまとめに入っていない P0/P1 の本数・一番古い日（scripts/lib/kb-digest-plan.kbDigestFacts・読み2回）。読めなければ null・読んでいなければ undefined */
  kbDigest?: KbDigestFact | null;
  /** 2026-12-25 作業員W1（#1701 の束の (4)・台帳 #1723・統括役 12/25 09:26）: 閉じていない竹内さんの頼み（work_items の origin=owner_request）の持ち主が今いる人か・
   *  答え待ちの行を開いた問いが指しているか（scripts/lib/owner-request-managed.ownerRequestFacts・読み3回）。読めなければ null・読んでいなければ undefined */
  ownerRequest?: OwnerRequestFact | null;
  /** 2026-12-26 統括役（台帳 #1767 ②・柱8・KB 5b0ed51c）: 直近3日の竹内さんの決め（【決定】【絶対・最優先】・P0/P1）に台帳の行（kb_ids）が付いているか
   *  （scripts/lib/decision-ledger-row.decisionLedgerFacts・読み2回・始めの表示の ② と同じ数え方）。読めなければ null・読んでいなければ undefined */
  decisionLedger?: DecisionLedgerFact | null;
  /** 2026-12-25 作業員W2（台帳 #1721・P0「当てはめの輪」・KB 52a707ff ⑤）: 当てはめの輪の晩ごとの1行の一番新しい物と回の数（scripts/lib/fit-loop-files.fitLoopFacts・ファイルだけ）。
   *  置き場が無ければ null・読んでいなければ undefined */
  fitLoop?: FitLoopFact | null;
  /** 2026-12-25 作業員W2（台帳 #473・統括役 #1723）: 毎朝の自己改善の芯の物差し（quality_daily の metric が core:）の JST の日ごとの行の数（今日から8日・頭の数）と、
   *  行のある新しい2日の物差しの名前（check-improve-flow の coreRowFacts）。読めなければ null・読んでいなければ undefined */
  coreRows?: CoreRowFacts | null;
  /** 2026-12-25 作業員W2（竹内さん 12/24 KB 4a34cb19「本番に反映されるつなぐ部分」）: 作業員が work_log に sha で報告した直しが origin/main に入ったか・統括役が入れないと書いたか
   *  （scripts/lib/merge-wait.mergeWaitFacts・work_log の14日の commit_ref と手元の git）。読めなければ null・読んでいなければ undefined */
  mergeWait?: MergeWaitFact | null;
  /** 晩ごとの試験の実費（DB の関数 exam_cost_by_night の集計＝quality_daily exam_cost:* と同じ数え・前の晩と今晩）と晩の上限（EXAM_NIGHT_CAP_USD・既定 10・off は null）。
   *  openaiEyeUsd＝その晩の夜の2つ目の目（results/night-oa-<晩>.json の usd・統括役の決め 12/10 で別に数える）。読めなければ null（12/24 W2・KB 9e0ef8e5）
   *  openaiUsd＝その晩の手元の OpenAI の全部（llm_usage_logs env local%・gpt-%・audit-exam-cost-daily と同じ数え・夜の目も含む）。試験の OpenAI の余りは実の支払いが増えない＝
   *  晩の上限 $10（Claude と DeepSeek）とは別に数える（竹内さん 12/26 a92080dd・exam-openai-spare の注）。読めなければ null・無い時は今まで通り（12/26 統括役） */
  examNightCost?: ExamNightCostFacts | null;
  /** 2026-12-26 作業員W1（台帳 #1786 ⑤）: 試験の輪の計画（exam-cache/exam-fix-loop/latest.json の時刻・点検・朝の1行・台帳を読めたか）。無い・読めない形は null・読んでいなければ undefined */
  examLoop?: ExamLoopFact | null;
  /** 2026-12-27 統括役（台帳 #1949・柱8・KB 8a553342）: 絶対リストの柱・柱の済みでない子・柱でない作りかけ（scripts/lib/must-do-pillars.mustDoPillarFacts・work_items の軽い読み3つ）。
   *  読めない・上限に届いた時は null・読んでいなければ undefined */
  mustDo?: MustDoFact | null;
  /** 2027-01-01 統括役（台帳 #2190 ②・KB 0145d1dc）: 開いた行で、作業員が統括役の OK・答え・判断を待つと書いた時刻付きの行が一番新しく、12時間を越えて統括役の答えが無い物
   *  （scripts/lib/stall-detectors.conductorWaits・台帳の全部の読み pillarLedgerFacts の1回を使い回す）。読めなければ null・読んでいなければ undefined */
  conductorOkWait?: ConductorWait[] | null;
};
/** 芯の物差しの日ごとの行（days は新しい順・今日から）。latestNames／prevNames は行のある新しい日とその前の日の名前（読めなければ null） */
export type CoreRowFacts = { days: Array<{ day: string; rows: number }>; latestNames: string[] | null; prevNames: string[] | null };
export type ExamNightCostFacts = { cap: number | null; nights: Array<{ night: string; main: number; own: number; other: number; total: number; openaiEyeUsd: number; openaiUsd?: number | null }> };
export type ExamNullGroup = { label: string; problems: number; nullProblems: number; pair: string | null };
export type NightOutTally = { total: number; failed: number; keyFailed: number; chainFailed: number; otherFailed: string[]; writeRefused?: string[]; mustPass?: MustPassOut[] };
// writeRefused（任意・2027-01-02 作業員W1 #2282）: DB の表の決まり（CHECK・NOT NULL・列が無い 等）に書き込みを断られて落ちた台本の名。failed に入り、otherFailed には入れない
// mustPass（任意・2027-01-02 作業員W2・統括役の決め ア）: 必ず通る段（NIGHT_MUST_PASS）ごとの出力の名と終わりの番号（出力が無ければ name・code が null・mustPassOf）
/**
 * 表の決まりに断られた書き込みの文（純関数の材料）。2027-01-02 作業員W1（#2282・統括役の頼み ③「晩の費用0の仕事が落ちた時に朝の流れの点検で赤になるか」）:
 *   01/01 の晩、audit-miss-layer と audit-exam-writer-match が quality_daily_scope_chk に断られて落ちたが、落ち 3本（4本以下）で緑のままだった。
 *   12/15〜12/28 の audit-material-priority-hit（scope all_staff）も同じ型で2週間黙っていた。DB の形の断りは次の晩も同じ所で落ち、
 *   その台本の物差しの行は1行も増えない（物差しの族の見張りも、1行も無い族は見えない）＝本数が少なくても赤にする。
 *   拾う文: Postgres の制約の断り・PostgREST の列が無い・型の合わない値・1回の upsert に同じ鍵が2つ・組ごとに書く所の断り（QD_SCOPE_REFUSED_MARK）
 */
export const NIGHT_WRITE_REFUSED_RE = new RegExp([
  "violates (?:check|not-null|foreign key|unique) constraint",
  "Could not find the '[^']+' column",
  "column \"[^\"]+\" (?:of relation \"[^\"]+\" )?does not exist",
  "invalid input syntax for type",
  "ON CONFLICT DO UPDATE command cannot affect row a second time",
  QD_SCOPE_REFUSED_MARK,
].join("|"));
/** 2026-12-28 統括役（見回り・12/27 の晩 141本中 68本で止まった）: 晩の鎖の名簿（nightZeroCostSteps の出力の名）と並べた数。
 *  expected＝名簿の本数・have＝出力のある名簿の台本・missing＝出力の無い名簿の台本（鎖の順）・lastAtMs＝名簿の台本の出力の一番新しい時刻（頭の行の ISO） */
export type NightChainFact = { expected: number; have: number; missing: string[]; lastAtMs: number | null; tail?: string[] };
// tail（任意・2026-12-29 統括役）: missing のうち、鎖の順で最後に出力のある台本より後ろの物（鎖が止まった所から先）。途中の抜けは入れない
/** 晩の鎖が途中で止まったと見る、最後の出力からの間（1本の上限は最長 48分＋DB の区切り待ち 10分＝これより長く黙る鎖は止まっている） */
export const NIGHT_CHAIN_STALL_MIN = 90;
/** 2027-01-02 作業員W2（統括役 01/02 18時台の決め ア・台帳 #2233・KB cb9a0410・56470b45「試験用のブレインをちゃんと使うのは絶対」）: 晩の鎖の必ず通る段（出力の名の頭・鎖の順）。
 *  試験のブレインの入力（問題の目録とつなぎ・外れの層）と読み（控え exam-brain/pick-<晩>.json）。前は落ち 4本までは緑で、落ちた名は緑の行の文の中だけ
 *  （絶対に見る物は緑の行を「- 緑 N: ids」に畳む＝朝に見えない。exam-rag の「表に書けない」の終わり 3 は otherFailed に入るだけ）。
 *  1本でも通っていなければ night_zero_cost_jobs が赤: 出力の終わりの番号が 0 でない／鎖の後ろの段は流れたのに出力が無い（途中の抜け）／晩の名簿に無い（スイッチで外したか名を変えた）。
 *  鎖の後ろがまだ流れていない物（tail）は今までの止まりの判定に任せる（流している途中は緑）。名を変えたら exam-brain-wiring の試験（関所）が止める */
export const NIGHT_MUST_PASS: ReadonlyArray<{ base: string; ja: string }> = [
  { base: "exam-rag", ja: "試験の問題の目録とつなぎ" },
  { base: "audit-miss-layer", ja: "外れの層と連携の切れ目" },
  { base: "exam-pick", ja: "試験のブレインの読み" },
];
/** この晩から見る（前の晩の事実は今まで通り）＝試験のブレインを始めた晩（exit-chain-watch の EXAM_BRAIN_FROM_NIGHT・束がずれたらそこを1行ずらす） */
export const NIGHT_MUST_PASS_FROM = EXAM_BRAIN_FROM_NIGHT;
export type MustPassOut = { base: string; ja: string; name: string | null; code: string | null };
/** 出力の名が必ず通る段の物か（同じ台本の2回目は -2・朝の回の -morning は入れない）。純関数 */
export const isMustPassName = (base: string, name: string): boolean => name === base || (name.startsWith(`${base}-`) && /^\d+$/.test(name.slice(base.length + 1)));
/** 必ず通る段ごとの出力の名と終わりの番号（純関数・codes は出力の名→終わりの番号）。同じ台本が2回あれば落ちた方を出す */
export function mustPassOf(codes: ReadonlyMap<string, string>): MustPassOut[] {
  return NIGHT_MUST_PASS.map((p) => {
    const hits = [...codes.entries()].filter(([name]) => isMustPassName(p.base, name));
    const one = hits.find(([, c]) => c !== "0") ?? hits[0];
    return { base: p.base, ja: p.ja, name: one ? one[0] : null, code: one ? one[1] : null };
  });
}
/** 必ず通る段のうち通っていない物の短い文（純関数）。名簿（chain）の無い事実は、出力の無い物を数えない（流している途中と見分けられない）。
 *  鎖の後ろがまだ流れていない物（tail・前の形で tail が無ければ無い物の全部）は止まりの判定に任せる */
export function mustPassBreaks(n: { mustPass?: MustPassOut[]; chain?: NightChainFact | null }): string[] {
  const out: string[] = [];
  for (const p of n.mustPass ?? []) {
    if (p.name != null) { if (p.code !== "0") out.push(`${p.ja}〔${p.name}・終わりの番号 ${p.code}〕`); continue; }
    const c = n.chain;
    if (!c || c.expected <= 0) continue;
    const missing = c.missing.filter((x) => isMustPassName(p.base, x)), tail = c.tail ?? c.missing;
    if (!missing.length) out.push(`${p.ja}〔${p.base}・晩の名簿に無い（スイッチで外したか名を変えた）〕`);
    else if (missing.some((x) => !tail.includes(x))) out.push(`${p.ja}〔${missing[0]}・後ろの段は流れたのに出力が無い〕`);
  }
  return out;
}
/** 係の朝の1枚の印（conductor-marks/self-improve-last.json）。ok・tries が null＝12/23 までの古い形（流す前に付けた印・成否は分からない） */
export type SelfImproveMarkFact = { day: string | null; ok: boolean | null; tries: number | null; status: number | null };
export type SelfImproveFacts = { lastOkAt: string | null; failsSinceOk: number | null; mark: SelfImproveMarkFact | null };
/** kb＝台帳に入れる時の設計知見の頭8字（無ければ流れの点検の決め 9e0ef8e5 ほか・check-improve-flow の syncFlowLedger） */
/** 判定。stopped（任意）＝点検が動いていない（数の元が無い・止まった・直近の出力が0）＝段の行（members）が使う・この行の赤緑は変えない（12/24 W2 #1628 PDCA） */
/** stall（任意・2026-12-26 統括役 #1888）: 判定が自分で決めた止まりの型（無ければ stall-types の id の表と理由の文で決める） */
export type FlowJudgement = { state: FlowState; why: string; stopped?: boolean; stall?: StallType };
/** members と judgeMembers（任意・12/24 W2 #1628 PDCA）: 他の行の判定から決める行（試験の PDCA の段の行）。judgeFlow の2回目に、1回目の結果を id で引いて決める（無い id は undefined）。
 *  deferTo（任意）: 同じ数を見る別の行の id。その行が正本（rows）にあれば、この行は結果に出さない（同じ数を2回赤にしない・台帳もその行の1本）。無ければこの行が自分で判定する（合流の順に強い） */
export type FlowRow = {
  id: string; label: string; must: string; owner: string; next: string; kb?: string[]; judge: (f: FlowFacts) => FlowJudgement;
  members?: ReadonlyArray<string>; judgeMembers?: (get: (id: string) => FlowResult | undefined, f: FlowFacts) => FlowJudgement;
  deferTo?: string;
  /** ledgerItem（任意・12/24 W2 #1648）: 赤の時に結ぶ台帳の行（その数を作る作業）。開いていれば流れの点検の台帳の行を新しく作らない（同じ作業を2行にしない・flow-ledger-sync の linked） */
  ledgerItem?: number;
};
export type FlowResult = { id: string; label: string; state: FlowState; why: string; owner: string; next: string; stopped?: boolean; ledgerItem?: number; stall?: StallType };

const H = 3_600_000;
const jstDayOf = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / (24 * H));
const head = (xs: string[], n = 6) => (xs.length > n ? `${xs.slice(0, n).join("・")} ほか${xs.length - n}本` : xs.join("・"));

const FAMILY_STALL_GAP_TEXT = `${FAMILY_STALL_MIN_GAP}日`;
const WHERE_JA: Record<FamilyWriter["where"], string> = { night: "晩の一覧", runner: "朝の自己改善・係", cron: "cron", none: "どこからも流れない", unknown: "流れ先が分からない" };
/** 書き手の短い名（scripts/ と .ts と（説明）を外す） */
const writerShort = (w: FamilyWriter | null) => (w?.source ? w.source.replace(/（.*$/, "").replace(/^scripts\//, "").replace(/\.ts$/, "").replace(/^app\/api\//, "") : "書き手 ?");
/** 物差しの族の止まりの判定（12/24 W2）。赤＝続けて書かれていたのに止まった族・1〜2日だけで書き手がどこからも流れない族 */
export function metricFamiliesVerdict(m: FlowFacts["metricFamilies"]): { state: FlowState; why: string } {
  if (!m) return { state: "unknown", why: "物差しの族の書かれた日を読めなかった" };
  const xs: FamilyStall[] = familyStalls(m.days, m.refDay, { writers: m.writers, thin: m.thin ?? null });
  if (!xs.length) return { state: "unknown", why: "物差しの族が1つも読めなかった" };
  const md = (d: string) => d.slice(5);
  const every = (x: FamilyStall) => (x.everyDays == null ? "?" : x.everyDays <= 1 ? "毎日" : `${x.everyDays}日ごと`);
  const wr = (x: FamilyStall) => `${writerShort(x.writer)}〔${x.writer ? WHERE_JA[x.writer.where] : "流れ先が分からない"}〕`;
  const stalled = xs.filter((x) => x.state === "stalled"), onceNone = xs.filter((x) => x.state === "once_unscheduled"), once = xs.filter((x) => x.state === "once");
  const live = xs.filter((x) => x.state !== "retired").length, retired = xs.filter((x) => x.state === "retired").length;
  const thinWait = xs.filter((x) => x.state === "ok" && (x.thinDays ?? 0) > 0);
  const tail = `／見ている ${live}族${retired ? `・退いた ${retired}族` : ""}${thinWait.length ? `・材料の足りない日で待つ ${thinWait.length}（${head(thinWait.map((x) => `${x.family} ${x.thinDays}日`), 4)}）` : ""}${once.length ? `・参考: 1〜2日だけ ${once.length}（${head(once.map((x) => `${x.family} ${md(x.lastDay)}`), 4)}）` : ""}`;
  if (stalled.length || onceNone.length) {
    return { state: "bad", why: [
      stalled.length ? `止まった ${stalled.length}（${head(stalled.map((x) => `${x.family} 最後 ${md(x.lastDay)}・${x.stallKind === "material" ? `材料の足りない日が ${x.thinDays ?? 0}日続く（書き手は ${md(x.lastRan ?? x.lastDay)} まで動いた＝材料の元を確かめる）` : x.stallKind === "writer" ? `材料の足りない日の行も ${md(x.lastRan ?? x.lastDay)} で止まった` : `いつもは${every(x)}`}・${wr(x)}`), 5)}）` : "",
      onceNone.length ? `1〜2日だけ書かれて止まり書き手がどこからも流れない ${onceNone.length}（${head(onceNone.map((x) => `${x.family} ${md(x.lastDay)}・${writerShort(x.writer)}`), 5)}）` : "",
    ].filter(Boolean).join("・") + tail };
  }
  return { state: "ok", why: `族はいつもの間隔で書かれている${tail}` };
}

/** 見送る状態（unfollowed／blocked）の会話のうち、7日以内のお客様の最後の発言をブレインが読んでいない物だけ残す
 *  （brain_full_analyzed_at が発言より前か無い。話した後にブロックした正しい会話は、ブレインが読んだ後なので外れる） */
export function unreadSkippedTalking(rows: ReadonlyArray<{ id: string; status: string; brainFullAt: string | null }>, lastCustomerAt: ReadonlyMap<string, string>): Array<{ id8: string; status: string; lastAt: string }> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return [...lastCustomerAt.entries()]
    .filter(([id, lastAt]) => { const r = byId.get(id); return !!r && (r.brainFullAt ? Date.parse(r.brainFullAt) : 0) < Date.parse(lastAt); })
    .sort((a, b) => b[1].localeCompare(a[1]))
    .map(([id, lastAt]) => ({ id8: id.slice(0, 8), status: byId.get(id)!.status, lastAt }));
}

// 2026-12-27 統括役（#1880）: 名簿の読みは小さな部品へ移した（輪のつなぎ目の表が流れの点検の全部を読み込まずに使う・晩の費用0の点検が LLM の印に届かない）。今までの import はここから読める
export { recordOnlyOffFromSource } from "./record-only-switches";

/** 晩の費用0の仕事の出力（台本ごとの .txt・先頭に「# 終わりの番号: N・…」）を数える。
 *  鍵で落ちた＝鍵が無い（supabaseKey is required・鍵の未設定の知らせ）か、公開の鍵に落ちて permission denied。
 *  前の段の書き物が無い（ENOENT・「の JSON が要る」・「--from=… が要る」）は前が落ちた連鎖として別に数える（12/22 の晩: 116本中73本＝鍵 56・連鎖と公開の鍵の拒否が残り） */
export function nightOutTally(files: ReadonlyArray<{ name: string; body: string }>): NightOutTally {
  const out: NightOutTally = { total: 0, failed: 0, keyFailed: 0, chainFailed: 0, otherFailed: [], writeRefused: [] };
  const codes = new Map<string, string>();
  for (const f of files) {
    const m = f.body.match(/^# 終わりの番号: ([^・\r\n]*)・/m);
    if (!m) continue;
    out.total++;
    codes.set(f.name, m[1].trim());
    if (m[1].trim() === "0") continue;
    out.failed++;
    if (/supabaseKey is required|SUPABASE_SERVICE_ROLE_KEY が(?:無い|未設定)|permission denied for (?:table|schema|relation)/.test(f.body)) out.keyFailed++;
    else if (NIGHT_WRITE_REFUSED_RE.test(f.body)) out.writeRefused!.push(f.name);
    else if (/ENOENT: no such file or directory|の JSON が要る|--from=.*が要る/.test(f.body)) out.chainFailed++;
    else out.otherFailed.push(f.name);
  }
  out.mustPass = mustPassOf(codes);
  return out;
}

/** 2026-12-28 統括役: 晩の鎖の名簿（出力の名・鎖の順）と出力のファイルを並べる。名簿に無いファイル（朝の回の -morning・README）は数えない。純関数 */
export function nightChainFactOf(stepNames: ReadonlyArray<string>, files: ReadonlyArray<{ name: string; body: string }>): NightChainFact {
  const byName = new Map(files.map((f) => [f.name, f.body] as const));
  let have = 0, lastAtMs: number | null = null, lastHaveIdx = -1;
  const missing: string[] = [];
  const missingIdx: number[] = [];
  stepNames.forEach((n, i) => {
    const body = byName.get(n);
    if (body == null) { missing.push(n); missingIdx.push(i); return; }
    have++;
    lastHaveIdx = i;
    const m = body.match(/^# 終わりの番号: [^\r\n]*・(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\s*$/m);
    const t = m ? Date.parse(m[1]) : NaN;
    if (Number.isFinite(t) && (lastAtMs == null || t > lastAtMs)) lastAtMs = t;
  });
  // 2026-12-29 統括役: 止まりは最後に出力のある台本より後ろだけ（途中の抜け＝晩の後に名簿へ足した・飛ばした物は入れない）
  const tail = missing.filter((_, k) => missingIdx[k] > lastHaveIdx);
  return { expected: stepNames.length, have, missing, lastAtMs, tail };
}

/** 押せなかった駅・言葉の原因の行（search_audit_causes の station_missing・route_missing・area_unresolved）から、7日以内に出て open の種類と14日以内に閉じた行を数える */
export function stationLearnFromCauses(rows: ReadonlyArray<{ cause_key: string; status: string | null; last_seen: string | null; fixed_at: string | null }>, nowMs: number): { openRecent: number; closed14d: number; recurred: number } {
  const mine = rows.filter((r) => /^(station_missing|route_missing|area_unresolved):/.test(String(r.cause_key ?? "")));
  const within = (iso: string | null, ms: number) => !!iso && Number.isFinite(Date.parse(iso)) && nowMs - Date.parse(iso) <= ms;
  return {
    openRecent: mine.filter((r) => (r.status ?? "open") === "open" && within(r.last_seen, 7 * 24 * H)).length,
    closed14d: mine.filter((r) => (r.status ?? "open") !== "open" && within(r.fixed_at, 14 * 24 * H)).length,
    // 閉じた後にまた出た（閉じた時刻より後に last_seen が動いた・時計のずれ 1分は見ない）
    recurred: mine.filter((r) => (r.status ?? "open") === "fixed" && !!r.fixed_at && !!r.last_seen && Date.parse(r.last_seen) - Date.parse(r.fixed_at) > 60_000).length,
  };
}

// ── 晩の試験の実費が上限を越えていない（12/24 W2・統括役の頼み・KB 9e0ef8e5）────────────────────
//   12/23 の晩: 係の晩の上限の関所が runner=cmd の依頼（rt-main-1223・rt-on-1223 の上限 $5 ずつ）を数えておらず、関所は「入る」と言い続けた
//   （exam-cost-gate.nightJobOf で直した）。係を通らない手元の試験（名札 own）は関所では止められない＝実費を見る所がここ。
//   quality_daily の exam_cost:* は晩の初めに書く（--nights=3）ので、朝の点検の時に前の晩はまだ半分の値＝そのまま読むと赤にならない。だから集計の関数を直に読む。
/** 晩の鍵（JST の 12時で切る日＝exam_cost_by_night・exam-cost-gate.nightStartMs と同じ） */
export const examNightKeyOf = (ms: number) => new Date(ms + 9 * H - 12 * H).toISOString().slice(0, 10);
/** 判定（純）: 前の晩（終わった晩）と今晩（途中）の実費から OpenAI の目を引いた額が上限を越えたら赤。読めなければ ？・上限なし（off）は緑 */
export function examNightCostVerdict(c: ExamNightCostFacts | null | undefined, nowMs: number): { state: FlowState; why: string } {
  if (!c) return { state: "unknown", why: "晩の試験の費用（exam_cost_by_night）を読めなかった" };
  if (c.cap == null) return { state: "ok", why: "晩の上限なし（EXAM_NIGHT_CAP_USD=off）" };
  const cur = examNightKeyOf(nowMs), prev = examNightKeyOf(nowMs - 24 * H);
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const of = (night: string) => { const n = c.nights.find((x) => x.night === night); const oa = n ? Math.max(n.openaiEyeUsd, n.openaiUsd ?? 0) : 0; const net = n ? Math.max(0, n.total - oa) : 0; return { night, n, net: r2(net), oa: r2(oa) }; }; // 12/26 統括役: 試験の OpenAI の余り（夜の目を含む）も引く＝実の支払いだけを晩の上限と比べる（a92080dd）
  const xs = [of(prev), of(cur)];
  const line = (x: ReturnType<typeof of>) => `${x.night.slice(5)} の晩 $${x.net.toFixed(2)}${x.n ? `（係 $${x.n.main.toFixed(2)}・手元 $${x.n.own.toFixed(2)}・ほか $${x.n.other.toFixed(2)}${x.n.openaiUsd != null && x.oa > 0 ? `・OpenAI $${x.oa.toFixed(2)} を除く（試験の余り・夜の目・実の支払いが増えない）` : x.n.openaiEyeUsd > 0 ? `・OpenAI の目 $${x.n.openaiEyeUsd.toFixed(2)} を除く` : ""}）` : ""}`;
  const over = xs.filter((x) => x.net > (c.cap as number));
  if (over.length) return { state: "bad", why: `${over.map(line).join("／")} ＞ 晩の上限 $${c.cap.toFixed(2)}` };
  return { state: "ok", why: `${xs.map((x, i) => (i ? `今晩（途中）${line(x).replace(/^\S+ の晩 /, "")}` : line(x))).join("・")}（上限 $${c.cap.toFixed(2)}）` };
}

// ── 試験の回でブレインが null の問題（12/24 W1・統括役の頼み）────────────────────────────
//   12/23 晩の rt-main-1223（m・a・g）は main の組だけ 48問でブレインが null（SCREENING_STATIC_TEXTS_EXTRA=off で網が決まりの文に当たった・59e124d5b で直した）。
//   流れの点検に見る行が無く、試験が全部終わって比べるまで誰も気づかず、晩の試験 $13.58 の半分近くが比べられない形になった。
//   on の組（11〜19%）は両方の組で null の問題（本物の会話の文が網に当たる）＝これも比べられない分なので、割合の線は 15% にした。
/** 数える回の問題の数の下限（4問の小さな回の1問で赤にしない） */
export const EXAM_NULL_MIN_PROBLEMS = 8;
/** 1つの組の null の割合がこれ以上で赤 */
export const EXAM_NULL_RATE_BAD = 0.15;
/** 比べる組の割合の差がこれ以上（かつ問題の数の差が EXAM_NULL_GAP_MIN 以上）で赤＝片方の組だけ高い（組の env の違いを先に疑う） */
export const EXAM_NULL_GAP_BAD = 0.1;
export const EXAM_NULL_GAP_MIN = 4;

/** 結果の行（jsonl の1行ずつ）から、全部の回でブレインが null の問題を数える。
 *  数えるのは error が「ブレインが null」の行だけ（写しのずれ・申込フォームの欄の止めは試験の写しの誤りで、ブレインの null ではない） */
export function brainNullTally(rows: ReadonlyArray<{ id?: unknown; brain?: unknown; error?: unknown } | null | undefined>): { problems: number; nullProblems: number; nullIds: string[] } {
  const byId = new Map<string, boolean>();
  for (const r of rows) {
    if (!r || typeof r.id !== "string" || !r.id) continue;
    const isNull = !r.brain && /ブレインが\s*null/.test(String(r.error ?? ""));
    byId.set(r.id, (byId.get(r.id) ?? true) && isNull);
  }
  const nullIds = [...byId.entries()].filter(([, v]) => v).map(([k]) => k).sort();
  return { problems: byId.size, nullProblems: nullIds.length, nullIds };
}

/** 比べる相手の組の名: 「<名>（前）」（base-snap）があればそれ・無ければ「-main-」⇔「-on-」（rt-main-1223-m ⇔ rt-on-1223-m）。相手が無ければ null */
export function examPairLabel(label: string, labels: ReadonlySet<string>): string | null {
  if (labels.has(`${label}（前）`)) return `${label}（前）`;
  const swapped = /(^|-)main(-|$)/.test(label) ? label.replace(/(^|-)main(-|$)/, "$1on$2") : /(^|-)on(-|$)/.test(label) ? label.replace(/(^|-)on(-|$)/, "$1main$2") : null;
  return swapped && swapped !== label && labels.has(swapped) ? swapped : null;
}

const pctOf = (g: ExamNullGroup) => (g.problems ? g.nullProblems / g.problems : 0);
const nullText = (g: ExamNullGroup) => `${g.label} ${g.nullProblems}/${g.problems}（${Math.round(pctOf(g) * 100)}%）`;

/** 判定（純）: 問題が EXAM_NULL_MIN_PROBLEMS 以上の回だけ見る。赤＝null の割合が EXAM_NULL_RATE_BAD 以上の組がある、
 *  または比べる組の割合の差が EXAM_NULL_GAP_BAD 以上で問題の差が EXAM_NULL_GAP_MIN 以上（片方の組だけ高い）。読めなければ ？ */
/**
 * 2026-12-25 作業員W2（台帳 #1682 段1・KB b8746c44・竹内さん「ここ4週間っていう縛りが毎回出てくるんかな。ここがボトルネックやん」）:
 *   全部の記録の番の表（scripts/full-record-turns.ts）を作ると、guideTurnsOf（申込までの地図の監査・route:progress の元）が竹内さんの番のうち
 *   「最初の通が AIX」「従業員が先に返し、同じ並びで竹内さんが続けた」番を数えていなかった（2会話の試しで 45番中 22）。
 *   赤＝表が無い・FULL_RECORD_STALE_DAYS 日より古い・地図の監査が数えない番の割合が FULL_RECORD_GUIDE_GAP_BAD を超える（直すまで赤のまま見せる）
 */
/** 2026-12-25 1時 W2（統括役の点検）: followup＝追客の番の数・dedup＝押した AIX の二重を落とした後の表か（false＝落とす前の古い形＝作り直す） */
export type FullRecordFact = { at: string; turns: number; notInGuide: number; aixFirst: number; afterOther: number; followup?: number; dedup?: boolean;
  /** 2026-12-25 2時 W2（統括役の決め1「guideTurnsOf を fullTurnsOf に揃える」）: 揃えた後の地図の監査（guideTurnsOf の fullTurns）が数えない番（表がこの欄を持つ時だけ） */ notInGuideFull?: number;
  /** 地図の監査の番の数え方の切り替え ROUTE_PROGRESS_FULL_TURNS が今 on か（点検の時に読む・記録だけ・既定 off） */ guideFullOn?: boolean;
  /** 旧と新の2つの数の並べ（exam-cache/route-progress-full-turns/compare.jsonl・地図の木の回 days=60 を先に）。並べが無ければ null */ compare?: { label: string; nights: number; first: string; line: string } | null };
export const FULL_RECORD_STALE_DAYS = 8;
export const FULL_RECORD_GUIDE_GAP_BAD = 0.10;
export function fullRecordVerdict(f: FullRecordFact | null | undefined, nowMs: number): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "bad", why: "全部の記録の番の表が無い（exam-cache/full-record/summary.json）" };
  const ageD = (nowMs - Date.parse(f.at)) / 86_400_000;
  const oldShare = f.turns ? f.notInGuide / f.turns : 0;
  // 2026-12-25 2時 W2（統括役の決め1）: 切り替え（ROUTE_PROGRESS_FULL_TURNS）が on なら揃えた後の地図の監査が数えない番で見る。off の間は旧の番のまま＝赤のまま見せる（3日並べて on）
  const on = !!f.guideFullOn;
  const share = on && f.notInGuideFull != null ? (f.turns ? f.notInGuideFull / f.turns : 0) : oldShare;
  const base = `${f.at.slice(0, 10)} の表: 竹内さんの番 ${f.turns}・地図の監査（guideTurnsOf）が数えない番 ${f.notInGuide}（${Math.round(oldShare * 100)}%・最初の通が AIX ${f.aixFirst}・従業員の後に続けた ${f.afterOther}${f.followup != null ? `・追客 ${f.followup}` : ""}）`
    + (f.notInGuideFull != null ? `・揃えた後（fullTurns）が数えない番 ${f.notInGuideFull}` : "");
  const sw = f.guideFullOn === undefined ? "" : `・切り替え ROUTE_PROGRESS_FULL_TURNS ${on ? "on" : "off（記録だけ・旧と新の数を並べて3日以内に on）"}`
    + (f.compare ? `・並べた晩 ${f.compare.nights}（${f.compare.first.slice(5)}〜・${f.compare.line}）` : f.compare === null ? "・並べはまだ無い（次の晩の地図の監査から）" : "");
  if (f.dedup === false) return { state: "bad", why: `${base}${sw}・押した AIX の二重（AIX の送信の2通目以降）を落とす前の古い形＝full-record-turns.ts で作り直す` };
  if (!(ageD <= FULL_RECORD_STALE_DAYS)) return { state: "bad", why: `${base}${sw}・${Number.isFinite(ageD) ? Math.floor(ageD) : "?"}日前で古い` };
  if (on && f.notInGuideFull == null) return { state: "bad", why: `${base}${sw}＝表が切り替えの前の形（揃えた後の数が無い）＝full-record-turns.ts を晩に流し直す` };
  if (share > FULL_RECORD_GUIDE_GAP_BAD) return { state: "bad", why: on ? `${base}${sw}＝揃えた後も地図の監査が数えない番が多い（申込の駅の番の外し方を見る）` : `${base}${sw}＝申込までの地図の一致（route:progress）はこの番を見ていない` };
  return { state: "ok", why: `${base}${sw}` };
}

/**
 * 2026-12-25 統括役（台帳 #1681 段1・W1 の頼み「strategy-builtoff-check を流れの点検に1行」・竹内さん 12/25「作戦の表を…めちゃくちゃ優先」KB 0769f158）:
 *   地図まわりの「作ったまま off」（work_items の stage=built_off で ROUTE／地図／駅・次の一手・逆算・分かれ道）が、作戦の表（app/lib/strategy-table.ts）の
 *   葉に割り当ててあるか（地図でない物は外す訳）。割り当ての無い直しは、表がその番の一手として選べない＝作ったまま眠る。
 *   赤＝割り当て無しが1行でもある。built_off でなくなった割り当て（on にした・退役した）は知らせだけ（赤にしない・W1 の見張りと同じ）
 */
export type StrategyBuiltOffFact = { hit: number; assigned: number; excluded: number; unassigned: number[]; stale: number[] };
export function strategyBuiltOffVerdict(f: StrategyBuiltOffFact | null | undefined): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "unknown", why: "台帳（work_items の built_off）を読めなかった" };
  const ids = (xs: number[]) => xs.slice(0, 8).map((x) => `#${x}`).join("・") + (xs.length > 8 ? " ほか" : "");
  const base = `地図まわりの作ったまま off ${f.hit}行・葉に割り当て ${f.assigned}・地図でない物 ${f.excluded}${f.stale.length ? `・built_off でなくなった割り当て ${f.stale.length}（${ids(f.stale)}＝表の割り当てを外すか段の印を見直す）` : ""}`;
  if (f.unassigned.length) return { state: "bad", why: `${base}・割り当て無し ${f.unassigned.length}（${ids(f.unassigned)}）＝作戦の表がその直しを番の一手として選べない` };
  return { state: "ok", why: base };
}

/**
 * 2026-12-25 作業員W1（台帳 #1681・統括役 12/25 03:43 の流れの点検「全部の記録の表も作戦の表の読み出しも毎晩の鎖に入っていない」）:
 *   作戦の表の読み出し（scripts/strategy-table-readout.ts・晩の費用0の仕事で全部の記録の表のすぐ後）が新しく、朝の1行（summary.json の morningLine）が出ているか。
 *   赤＝読み出しが無い・STRATEGY_READOUT_STALE_HOURS 時間より古い・材料の全部の記録の表（source.mtime）が古い（表が落ちて前の表を読み直しただけ）・朝の1行が空。
 *   why には朝の1行をそのまま出す（統括役の頼み・赤の時は前に訳を付ける）。時刻が読めない時は新しいと読まない（赤）
 */
export type StrategyReadoutFact = { generatedAt: string; sourceMtime: string | null; turnsIn: number | null; morningLine: string };
export const STRATEGY_READOUT_STALE_HOURS = 30;
/** summary.json の中身から事実を作る（generatedAt が無い・読めない形は null）。純関数 */
export function strategyReadoutFactOf(s: unknown): StrategyReadoutFact | null {
  if (!s || typeof s !== "object") return null;
  const o = s as { generatedAt?: unknown; source?: { mtime?: unknown; turns?: unknown } | null; turnsIn?: unknown; morningLine?: unknown };
  if (typeof o.generatedAt !== "string" || !o.generatedAt) return null;
  const mt = o.source && typeof o.source.mtime === "string" && o.source.mtime ? o.source.mtime : null;
  const n = typeof o.turnsIn === "number" ? o.turnsIn : o.source && typeof o.source.turns === "number" ? o.source.turns : null;
  return { generatedAt: o.generatedAt, sourceMtime: mt, turnsIn: n, morningLine: typeof o.morningLine === "string" ? o.morningLine : "" };
}
export function strategyReadoutVerdict(f: StrategyReadoutFact | null | undefined, nowMs: number): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "bad", why: "作戦の表の読み出しが無い（exam-cache/strategy-table/summary.json）＝晩の費用0の仕事で流れていない" };
  const hoursOf = (iso: string | null) => (iso ? (nowMs - Date.parse(iso)) / 3_600_000 : NaN);
  const jst = (iso: string) => { const ms = Date.parse(iso); return Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ") : "時刻が読めない"; };
  const line = f.morningLine.trim();
  const h = hoursOf(f.generatedAt), hs = hoursOf(f.sourceMtime);
  if (!(h <= STRATEGY_READOUT_STALE_HOURS)) return { state: "bad", why: `読み出しが古い（${jst(f.generatedAt)}${Number.isFinite(h) ? `・${Math.floor(h)}時間前` : ""}）｜${line || "朝の1行なし"}` };
  if (!(hs <= STRATEGY_READOUT_STALE_HOURS)) return { state: "bad", why: `読み出しは新しいが材料の全部の記録の表が古い（${f.sourceMtime ? `${jst(f.sourceMtime)}${Number.isFinite(hs) ? `・${Math.floor(hs)}時間前` : ""}` : "時刻なし"}）＝表が落ちて前の表を読み直しただけ｜${line || "朝の1行なし"}` };
  if (!line) return { state: "bad", why: `読み出し（${jst(f.generatedAt)}）に朝の1行（morningLine）が無い` };
  return { state: "ok", why: line };
}

/**
 * 2026-12-25 作業員W1（台帳 #1700・統括役 12/25 4時・KB 8b4e8c53「書いた件数0のまま ok」）:
 *   週の振り返り（/api/cron/conductor-reflection・月曜 JST 4:10）の竹内さんへの問い（owner_questions の source_kind='conductor_reflection'）が REFLECTION_QUESTION_DAYS 日以内に入ったか。
 *   11/09〜12/21 の7回は kind が制約の外で毎週落ち、cron_run_logs は ok のまま＝問い 16行が1行も届かなかった（見張りは「回った」だけを見ていた）。
 *   緑＝日数の内に問いが入った・または日数の内の回が書く形で弱い場面0（問いの要らない週）。
 *   赤＝回っていない・落ちた（ok=false）・書かない形で回った（CONDUCTOR_REFLECTION=off か ?dry=1）・弱い場面があるのに問いが無い・回の記録に数が無い（直す前の route＝本番に届いていない）。
 *   営業時間に呼ばれて動かなかった回（skipped）と、鍵なしの呼び（status 401）は回に数えない
 */
export type ReflectionRunFact = { at: string; ok: boolean | null; skipped: boolean; write: boolean | null; weak: number | null; asked: number | null; qError: string | null };
export type ReflectionFlowFact = { lastQuestionAt: string | null; runs: ReflectionRunFact[] };
export const REFLECTION_QUESTION_DAYS = 8;
/** cron_run_logs の1行（started_at・ok・result_json）から回の事実を作る（started_at が無い形は null）。純関数 */
export function reflectionRunFactOf(r: unknown): ReflectionRunFact | null {
  if (!r || typeof r !== "object") return null;
  const o = r as { started_at?: unknown; ok?: unknown; result_json?: unknown };
  if (typeof o.started_at !== "string" || !o.started_at) return null;
  const j = o.result_json && typeof o.result_json === "object" ? (o.result_json as Record<string, unknown>) : {};
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const skipped = (typeof j.skipped === "string" && j.skipped !== "") || j.status === 401;
  return { at: o.started_at, ok: typeof o.ok === "boolean" ? o.ok : null, skipped, write: typeof j.write === "boolean" ? j.write : null, weak: num(j.weak), asked: num(j.asked), qError: typeof j.qError === "string" && j.qError ? j.qError : null };
}
export function reflectionQuestionVerdict(f: ReflectionFlowFact | null | undefined, nowMs: number): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "bad", why: "週の振り返りの問い（owner_questions）か回の記録（cron_run_logs）を読めなかった" };
  const lim = REFLECTION_QUESTION_DAYS * 86_400_000;
  const jst = (iso: string) => { const ms = Date.parse(iso); return Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ") : "時刻が読めない"; };
  const qMs = f.lastQuestionAt ? Date.parse(f.lastQuestionAt) : NaN;
  if (f.lastQuestionAt && Number.isFinite(qMs) && nowMs - qMs <= lim) return { state: "ok", why: `週の振り返りの問いが入った（${jst(f.lastQuestionAt)}）` };
  const q = f.lastQuestionAt ? `最後の問い ${jst(f.lastQuestionAt)}` : "問いは1行も無い";
  const last = f.runs.find((r) => !r.skipped);
  const lastMs = last ? Date.parse(last.at) : NaN;
  const err = (r: ReflectionRunFact) => (r.qError ? `・${r.qError.slice(0, 120)}` : "");
  if (!last || !Number.isFinite(lastMs) || nowMs - lastMs > lim) return { state: "bad", why: `週の振り返りが${REFLECTION_QUESTION_DAYS}日回っていない（最後の回 ${last ? jst(last.at) : "記録なし"}・${q}）` };
  if (last.ok === false) return { state: "bad", why: `週の振り返りが落ちた（${jst(last.at)}・弱い場面 ${last.weak ?? "?"}・問い ${last.asked ?? "?"}${err(last)}・${q}）` };
  if (last.write === false) return { state: "bad", why: `週の振り返りが書かない形で回った（${jst(last.at)}・CONDUCTOR_REFLECTION=off か ?dry=1・${q}）` };
  if (last.weak === 0) return { state: "ok", why: `${jst(last.at)} の回は弱い場面なし＝問いの要らない週（${q}）` };
  if (last.weak == null) return { state: "bad", why: `${q}・回の記録（${jst(last.at)}）に弱い場面の数が無い＝直す前の route のまま（本番に届いていない）` };
  return { state: "bad", why: `弱い場面 ${last.weak} なのに問いが入っていない（${jst(last.at)}・問い ${last.asked ?? "?"}${err(last)}・${q}）` };
}

/**
 * 2026-12-25 作業員W1（台帳 #1709 ②・統括役 12/25 05:05「main で落ちている数＝0 が緑・赤は #1709 に結ぶ」・KB 02bcc683）:
 *   全部の試験の晩の回し（scripts/all-tests-night.ts・晩の費用0の仕事の一番後）の要約 exam-cache/all-tests-night.json。
 *   赤＝要約が無い・ALL_TESTS_STALE_HOURS 時間より古い・main で落ちている試験がある（名前と落ちた日）・門で止めた試験がある（外す名簿に理由つきで足す）・7日で回っていない試験がある。
 *   12/25 に合流で見つかった2本（exam-env-check は 12/15 から・exam-service-key-refresh は 12/24 から）は、全部を回す仕事が無く10日と1日気づかれなかった。時刻が読めない時は新しいと読まない（赤）
 */
/** failing の knownRed＝既知の赤（拡張の _known-red.json・前の pre-commit の knownFail・持ち主と台帳つき）＝名と数は出すが赤にしない */
export type AllTestsFact = { at: string; failing: Array<{ test: string; since: string | null; mark: string; knownRed?: boolean }>; guarded: Array<{ test: string; reason: string | null }>; notRun7d: number; neverRun: number; ranNow: number; considered: number };
export const ALL_TESTS_STALE_HOURS = 30;
/** all-tests-night.json の中身から事実を作る（at が無い・読めない形は null）。純関数 */
export function allTestsFactOf(j: unknown): AllTestsFact | null {
  if (!j || typeof j !== "object") return null;
  const o = j as Record<string, unknown>;
  if (typeof o.at !== "string" || !o.at) return null;
  const arr = (x: unknown) => (Array.isArray(x) ? x : []) as Array<Record<string, unknown>>;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  return {
    at: o.at,
    failing: arr(o.failing).map((r) => ({ test: String(r.test ?? ""), since: typeof r.since === "string" ? r.since : null, mark: String(r.mark ?? "NG"), ...(r.knownRed === true ? { knownRed: true } : {}) })).filter((r) => r.test),
    guarded: arr(o.guarded).map((r) => ({ test: String(r.test ?? ""), reason: typeof r.reason === "string" ? r.reason : null })).filter((r) => r.test),
    notRun7d: n(o.notRun7d), neverRun: n(o.neverRun), ranNow: n(o.ranNow), considered: n(o.considered),
  };
}
export function allTestsVerdict(f: AllTestsFact | null | undefined, nowMs: number): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "bad", why: "全部の試験の晩の回しの要約が無い（exam-cache/all-tests-night.json）＝晩の費用0の仕事で流れていない（ALL_TESTS_NIGHT=off か段が落ちた）" };
  const jst = (iso: string) => { const ms = Date.parse(iso); return Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ") : "時刻が読めない"; };
  const name = (t: string) => t.slice(t.lastIndexOf("/") + 1).replace(/\.test\.(tsx?|jsx?|mjs|cjs)$/, "");
  const md = (d: string | null) => (d ? `${d.slice(5, 7)}/${d.slice(8, 10)}` : "?");
  const head = `この晩 ${f.ranNow}本・候補 ${f.considered}・まだ回していない ${f.neverRun}`;
  const h = (nowMs - Date.parse(f.at)) / 3_600_000;
  if (!(h <= ALL_TESTS_STALE_HOURS)) return { state: "bad", why: `要約が古い（${jst(f.at)}${Number.isFinite(h) ? `・${Math.floor(h)}時間前` : ""}）｜${head}` };
  const bits: string[] = [];
  const fresh = f.failing.filter((x) => !x.knownRed), known = f.failing.length - fresh.length;
  const kr = known ? `・既知の赤 ${known}（赤にしない）` : "";
  if (fresh.length) bits.push(`main で落ちている ${fresh.length}（${fresh.slice(0, 3).map((x) => `${name(x.test)} ${md(x.since)} から${x.mark === "TO" ? "・時間切れ" : ""}`).join("・")}${fresh.length > 3 ? `・ほか ${fresh.length - 3}` : ""}）`);
  if (f.guarded.length) bits.push(`門で止めた ${f.guarded.length}（${f.guarded.slice(0, 2).map((x) => `${name(x.test)}＝${x.reason ?? "?"}`).join("・")}＝外す名簿に理由つきで足す）`);
  if (f.notRun7d) bits.push(`7日で回っていない ${f.notRun7d}`);
  if (bits.length) return { state: "bad", why: `${bits.join("・")}${kr}｜${head}` };
  return { state: "ok", why: `main で落ちている 0・門で止めた 0${kr}｜${head}` };
}

/**
 * 2026-12-25 作業員W1（台帳 #1709・統括役 12/25 05:36「流れの点検に「main の頭の sha（または合流の sha）に changed-tests の記録があり NG 0」の行（赤は #1709 に結ぶ）」）:
 *   rec＝main の頭と同じ sha の記録（exact）か、無ければ頭の祖先で一番新しい記録（作業中でない物）。sinceFiles＝その記録の後に main で変わったコードと試験のファイル。
 *   赤＝記録が無い・main の頭（または祖先）の記録が無い・記録で NG か時間切れ・祖先の記録の後にコードか試験が変わった（合流の後に回していない）。
 *   古い pre-commit（#822）は 11/28 から動いていなかったのに誰も気づかなかった（回したかが見えなかった）＝回したかを見える形にする
 */
export type ChangedTestsFact = {
  mainHead: string | null; records: number; exact: boolean; sinceFiles: string[];
  /** gate＝回した関所の数（12/30 より前の記録は欄が無い＝null）・gateNg＝そのうち NG・時間切れ */
  rec: { head: string; at: string; ran: number; ok: number; ng: number; to: number; knownRed: number; skipped: number; gate?: number | null; gateNg?: number } | null;
};
/** 合流の前に関所を回したか（main の頭の changed-tests の記録の関所の欄）。2026-12-30 統括役（台帳 #2113・KB 9e0ef8e5）:
 *  GitHub の関所（gate-tests.yml）は main への push の後にしか回らない＝合流の前に見る所は changed-tests だけ（GATE_TESTS を毎回先に回す）。
 *  記録が無い・main の頭の記録が無いは changed_tests_main_head が赤で出す（ここは「未」）。欄の無い記録（12/30 より前の版で回した）も「未」＝次の合流の記録から見る。
 *  祖先の記録の後に main のコードが変わった（changed_tests_main_head が赤）と、試験 0 本の回（変えたファイル 0）も「未」＝同じ原因で赤を2つ出さない・何も回していない回で関所を責めない */
export function gateBeforeMergeVerdict(f: ChangedTestsFact | null | undefined, gateCount: number = GATE_TESTS.length): FlowJudgement {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null || !f.rec) return { state: "unknown", why: "main の頭の changed-tests の記録が無い（changed_tests_main_head が赤で出す）" };
  const r = f.rec, s9 = (x: string) => x.slice(0, 9);
  if (!f.exact && f.sinceFiles.length) return { state: "unknown", why: `記録 ${s9(r.head)} の後に main のコードと試験が ${f.sinceFiles.length} ファイル変わった（changed_tests_main_head が赤で出す）＝回し直した記録で見る` };
  if (r.gate == null) return { state: "unknown", why: `main の頭の記録 ${s9(r.head)} に関所の欄が無い（12/30 より前の changed-tests で回した記録）＝次の合流の記録から見る` };
  if (r.ran === 0) return { state: "unknown", why: `main の頭の記録 ${s9(r.head)} は試験 0 本の回（変えたファイル 0）＝関所はこの回では見ていない` };
  if (r.gateNg) return { state: "bad", why: `main の頭の記録 ${s9(r.head)} で関所の赤 ${r.gateNg}/${r.gate}（NG・時間切れ・既知の赤＝合流の前に見えていたのに main へ入った）`, stall: "main_failing" };
  if (r.gate < gateCount) return { state: "bad", why: `main の頭の記録 ${s9(r.head)} で関所を ${r.gate}/${gateCount} 本しか回していない（--no-gate か関所の試験が置き場に無い）`, stall: "owner_stalled" };
  return { state: "ok", why: `main の頭の記録 ${s9(r.head)} で関所 ${r.gate}/${gateCount} 本とも緑（合流の前に回した）` };
}
export function changedTestsVerdict(f: ChangedTestsFact | null | undefined): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "bad", why: "changed-tests の回の記録が無い（exam-cache/changed-tests/runs.jsonl）＝合流の後に回していない（または CHANGED_TESTS_RECORD=off）" };
  if (!f.mainHead) return { state: "unknown", why: "origin/main の頭を読めない" };
  const s8 = (x: string) => x.slice(0, 9);
  if (!f.rec) return { state: "bad", why: `main の頭 ${s8(f.mainHead)} とその祖先に changed-tests の記録が無い（記録 ${f.records} 行）＝合流の後に回していない` };
  const jst = (iso: string) => { const ms = Date.parse(iso); return Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ") : "時刻が読めない"; };
  const r = f.rec;
  const tail = `｜記録 ${s8(r.head)}${f.exact ? "＝main の頭" : `（main の頭 ${s8(f.mainHead)} の祖先）`}・${jst(r.at)}・回した ${r.ran}・OK ${r.ok}${r.knownRed ? `・既知の赤 ${r.knownRed}` : ""}${r.skipped ? `・上限で回していない ${r.skipped}` : ""}`;
  if (r.ng || r.to) return { state: "bad", why: `main の頭の changed-tests で NG ${r.ng}・時間切れ ${r.to}${tail}` };
  if (!f.exact && f.sinceFiles.length) return { state: "bad", why: `記録の後に main でコードと試験が ${f.sinceFiles.length} ファイル変わった（${f.sinceFiles.slice(0, 3).join("・")}${f.sinceFiles.length > 3 ? "・ほか" : ""}）＝その後に回していない（--base=${s8(r.head)} で回すと足りる）${tail}` };
  return { state: "ok", why: `main の頭の changed-tests の記録あり・NG 0・時間切れ 0${tail}` };
}
/** runs.jsonl の行から、main の頭の記録を選ぶ（作業中の記録は数えない・新しい順）。祖先かとその後の変わったファイルは git で（引数で渡す）。純関数に近い */
export function changedTestsFactOf(text: string, mainHead: string | null, isAncestor: (a: string, b: string) => boolean, changedSince: (a: string, b: string) => string[]): ChangedTestsFact | null {
  const rows = text.split(/\r?\n/).filter((l) => l.trim()).slice(-300).map((l) => { try { return JSON.parse(l) as Record<string, unknown>; } catch { return null; } })
    .filter((x): x is Record<string, unknown> => !!x && typeof x.head === "string" && typeof x.at === "string");
  if (!rows.length) return null;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  const recOf = (x: Record<string, unknown>) => ({ head: String(x.head), at: String(x.at), ran: n(x.ran), ok: n(x.ok), ng: n(x.ng), to: n(x.to), knownRed: n(x.knownRed), skipped: n(x.skipped),
    gate: typeof x.gate === "number" && Number.isFinite(x.gate) ? x.gate : null, gateNg: n(x.gateNg) }); // 2026-12-30 統括役（#2113）: 関所の欄（無い記録は null）
  const clean = (joinPartRecords(rows as Array<Record<string, unknown> & { head: string; at: string }>) as Array<Record<string, unknown>>).filter((x) => x.dirty !== true).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  if (!mainHead) return { mainHead: null, records: rows.length, exact: false, sinceFiles: [], rec: null };
  const exact = clean.find((x) => x.head === mainHead);
  if (exact) return { mainHead, records: rows.length, exact: true, sinceFiles: [], rec: recOf(exact) };
  const seen = new Set<string>();
  for (const x of clean) {
    const h = String(x.head);
    if (seen.has(h)) continue;
    seen.add(h);
    if (seen.size > 10) break;
    if (!isAncestor(h, mainHead)) continue;
    return { mainHead, records: rows.length, exact: false, sinceFiles: changedSince(h, mainHead), rec: recOf(x) };
  }
  return { mainHead, records: rows.length, exact: false, sinceFiles: [], rec: null };
}

/** 比べる脚でない回（下ごしらえ -prep・-prep-main/on・入力の下見 -probe-off/on）か。「（前）」の付いた写しの名も元の名で見る */
export const isAuxNullGroup = (g: Pick<ExamNullGroup, "label">): boolean => isAuxLegLabel(g.label.replace(/（前）$/, ""));

export function examBrainNullVerdict(groups: ReadonlyArray<ExamNullGroup> | null | undefined): { state: FlowState; why: string } {
  if (!groups) return { state: "unknown", why: "試験の結果の置き場を読めなかった" };
  // 2026-12-30 統括役（改善の流れの点検 03:38 で cat1943e-on-prep 10/10（100%）が赤）: 下ごしらえ（#1698）と入力の下見は、わざと LLM を呼ばない回で、
  //   ブレインが null なのは仕組みどおり。走っている間だけ results/ に .jsonl があり、終わると near-prep/ へ移る（movePrepResults）ので、
  //   点検がその間に回ると普通の試験と同じに数えて赤にしていた。比べる脚でない回（exam-matmiss-legs の isAuxLegLabel）は数えず、外した数は文に出す（黙って外さない）
  const aux = groups.filter(isAuxNullGroup);
  const auxNote = aux.length ? `・下ごしらえと下見の回 ${aux.length}（${head(aux.map((g) => g.label), 2)}）は数えない（LLM を呼ばない回）` : "";
  const real = groups.filter((g) => !isAuxNullGroup(g));
  const big = real.filter((g) => g.problems >= EXAM_NULL_MIN_PROBLEMS);
  if (!big.length) return { state: "ok", why: `48時間に数える回なし（問題 ${EXAM_NULL_MIN_PROBLEMS} 以上の回が無い）${auxNote}` };
  const byLabel = new Map(real.map((g) => [g.label, g]));
  const high = big.filter((g) => pctOf(g) >= EXAM_NULL_RATE_BAD).sort((a, b) => pctOf(b) - pctOf(a));
  const gaps: string[] = [];
  const seenPair = new Set<string>();
  for (const g of big) {
    const o = g.pair ? byLabel.get(g.pair) : undefined;
    if (!o || o.problems < EXAM_NULL_MIN_PROBLEMS) continue;
    const key = [g.label, o.label].sort().join("|");
    if (seenPair.has(key)) continue;
    seenPair.add(key);
    const [hi, lo] = pctOf(g) >= pctOf(o) ? [g, o] : [o, g];
    const gap = pctOf(hi) - pctOf(lo);
    if (gap >= EXAM_NULL_GAP_BAD && hi.nullProblems - lo.nullProblems >= EXAM_NULL_GAP_MIN) gaps.push(`${nullText(hi)} ↔ ${nullText(lo)}（+${Math.round(gap * 100)}点）`);
  }
  if (high.length || gaps.length) {
    return { state: "bad", why: [gaps.length ? `片方の組だけ高い ${gaps.length}（${head(gaps, 3)}）＝組の env の違いを先に見る` : "", high.length ? `null の割合が ${Math.round(EXAM_NULL_RATE_BAD * 100)}% 以上 ${high.length}回（${head(high.map(nullText), 4)}）` : ""].filter(Boolean).join("・") + auxNote };
  }
  const worst = [...big].sort((a, b) => pctOf(b) - pctOf(a))[0];
  return { state: "ok", why: `数えた回 ${big.length}・一番多い回 ${nullText(worst)}${auxNote}` };
}

// ── 毎朝の自己改善の成功（12/24 W1・統括役の頼み・KB 9e0ef8e5）────────────────────────────
//   12/13 06:31 JST の成功の後、全部の回の成功は 12/23 08:55 まで10日無かった。係の朝の1枚は 12/15〜12/23 の毎朝 exit 1・4秒
//   （12/16 に .env.local の SUPABASE_SERVICE_ROLE_KEY が消え、createClient が読み込みで投げる＝cron_run_logs に落ちた行も残らない）。
//   しかも済みの印を流す前に付けていたので、落ちてもその日はもう流さなかった（12/24 から印は成功の後・落ちたら同じ窓で1回だけ流し直す）。
/** 最後の成功がこれより前なら赤（毎朝 6:30〜9:00 に成功していれば、翌朝の窓の終わり＋1時間まで緑） */
export const SELF_IMPROVE_OK_MAX_HOURS = 26;
const jstMd = (iso: string) => new Date(Date.parse(iso) + 9 * H).toISOString().slice(5, 16).replace("T", " ");
function selfImproveMarkText(m: SelfImproveMarkFact | null): string {
  if (!m || !m.day) return "";
  const d = m.day.slice(5);
  if (m.ok === null && m.tries === null) return `・係の印 ${d}（古い形＝流す前に付けた印・成否は分からない）`;
  if (m.ok === true) return `・係の印 ${d} 済み`;
  if (m.ok === false) return `・係の印 ${d} ${m.tries ?? "?"}回目 落ちた（exit ${m.status ?? "?"}）${(m.tries ?? 0) >= 2 ? "＝今日は係はもう流さない" : ""}`;
  return `・係の印 ${d} ${m.tries ?? "?"}回目 流している途中か途中で止まった`;
}
/** お客様の LINE の途切れ（純・2027-01-02 統括役）: 昼の時間（JST 9〜22時）だけの長さで見る。読めなければ ？ */
export function lineSilenceVerdict(s: { lastAt: string | null } | null | undefined, nowMs: number): { state: FlowState; why: string } {
  const last = s?.lastAt ? Date.parse(s.lastAt) : NaN;
  if (!Number.isFinite(last)) return { state: "unknown", why: "最後のお客様の通の時刻を読めなかった" };
  const h = dayHoursBetween(last, nowMs), all = (nowMs - last) / 3600_000;
  const when = new Date(last + 9 * 3600_000).toISOString().slice(5, 16).replace("T", " ");
  if (h >= LINE_SILENCE_WARN_H) return { state: "bad", why: `最後のお客様の通は ${when}・昼の時間だけで ${h.toFixed(1)}時間（全部では ${all.toFixed(1)}時間）来ていない（これまでの一番長い空きは昼だけで ${LINE_SILENCE_LONGEST_H}時間）` };
  return { state: "ok", why: `最後のお客様の通は ${when}・昼の時間だけで ${h.toFixed(1)}時間` };
}
/** 判定（純）: 読めなければ ？・成功の記録が無いか最後の成功が SELF_IMPROVE_OK_MAX_HOURS より前なら赤 */
export function selfImproveSuccessVerdict(s: SelfImproveFacts | null | undefined, nowMs: number): { state: FlowState; why: string } {
  if (!s) return { state: "unknown", why: "自己改善の記録（cron_run_logs の self-improve）を読めなかった" };
  const fails = s.failsSinceOk ? `・その後に落ちた記録 ${s.failsSinceOk}回` : "";
  const mark = selfImproveMarkText(s.mark);
  if (!s.lastOkAt || !Number.isFinite(Date.parse(s.lastOkAt))) return { state: "bad", why: `全部の回の成功の記録が無い${fails}${mark}` };
  const age = Math.floor((nowMs - Date.parse(s.lastOkAt)) / H);
  if (nowMs - Date.parse(s.lastOkAt) > SELF_IMPROVE_OK_MAX_HOURS * H) return { state: "bad", why: `最後の成功 ${jstMd(s.lastOkAt)} JST（${age}時間前・${SELF_IMPROVE_OK_MAX_HOURS}時間を超えた）${fails}${mark}` };
  return { state: "ok", why: `最後の成功 ${jstMd(s.lastOkAt)} JST（${age}時間前）${mark}` };
}

/**
 * 2026-12-24 統括役（KB 9e0ef8e5「ボトルネックは見つけ次第埋める」）: 型の点検の1日の上限（EXAM_TSC_DAILY_CAP・50 は竹内さんの承認）に JST 07:40 で当たり、
 *   その日の合流・晩の本番の出しが JST 0時まで止まった。作業員の枝の点検＋統括役の合流の点検＋main 側の点検で重ねて数えていた。
 *   係は上限に当たった日に notifiedDay を書く＝その日の notifiedDay があれば赤（上げるのは竹内さんの許可だけ・点検を減らす側で埋める）
 */
export function tscCapVerdict(t: FlowFacts["tscDaily"], nowMs: number): { state: FlowState; why: string } {
  if (!t) return { state: "unknown", why: "型の点検の回数（exam-queue/tsc-daily.json）を読めなかった（このPCでない？）" };
  const today = jstDayOf(nowMs);
  if (t.day !== today) return { state: "ok", why: `今日（JST ${today}）はまだ0回` };
  if (t.notifiedDay === today) return { state: "bad", why: `型の点検の1日の上限に今日（JST ${today}）当たった（${t.n ?? "?"}回）→ JST 0時まで合流と晩の本番の出しが止まる` };
  return { state: "ok", why: `今日 ${t.n ?? "?"}回（上限の手前）` };
}

/** 2026-12-27 統括役（#1939・作業員W2 の見つけ）: 試験を流している最中に exam-night が動いたら赤（1回の試験の中で前と今のコードの版が混ざる）。直し方は竹内さんが選ぶ（run.cmd・タスク） */
export function examWorktreeMovesVerdict(f: FlowFacts["examWorktreeMoves"]): { state: FlowState; why: string } {
  if (!f) return { state: "unknown", why: "exam-night の reflog か係の conductor.log を読めなかった（このPCでない？）" };
  if (!f.moves.length) return { state: "ok", why: `直近${f.days}日・exam-night で流した ${f.spans}本の間に作業ツリーの動きは無い` };
  const ex = f.moves.slice(-3).map((m) => `${fixMd(m.atMs)} ${m.what.replace(/\b([0-9a-f]{9})[0-9a-f]{31}\b/g, "$1").slice(0, 44)}（${m.label}）`).join("・");
  return { state: "bad", why: `直近${f.days}日・exam-night で試験を流している最中に作業ツリーが ${f.moves.length}回動いた（${ex}）＝1回の試験の中で前と今のコードの版が混ざる` };
}

/** 2026-12-27 統括役（#1951）: 夜の基準と2つ目の目（OpenAI）が1晩に1本だけ積まれ・流れている（2本ずつだと同じ試験に2回費用がかかる・12/09 の夜の基準は2回流れた） */
export function nightBaseOnceVerdict(f: FlowFacts["nightBaseOnce"]): { state: FlowState; why: string } {
  if (!f) return { state: "unknown", why: "係の conductor.log を読めなかった（このPCでない？）" };
  const md = (d: string) => d.slice(5).replace("-", "/");
  const bad = f.nights.filter((n) => n.baseQueued > 1 || n.oaQueued > 1 || n.baseRan > 1 || n.oaRan > 1);
  if (!bad.length) return { state: "ok", why: `直近${f.days}晩: 夜の基準と2つ目の目は1晩1本（${f.nights.length ? f.nights.map((n) => `${md(n.day)} 積んだ ${n.baseQueued}・${n.oaQueued}`).join("／") : "積んだ晩なし"}）` };
  return { state: "bad", why: `直近${f.days}晩で2本ずつの晩 ${bad.length}（${bad.map((n) => `${md(n.day)} 夜の基準 積んだ ${n.baseQueued}・流れた ${n.baseRan}／2つ目の目 積んだ ${n.oaQueued}・流れた ${n.oaRan}`).join("・")}）＝同じ試験に2回費用がかかる` };
}

/** 2027-01-01 作業員W2（台帳 #2196＝#2117 の子・統括役 01/01 5時台「列の頭の追い越し」）: 赤は3つ＝対の後ろが追い越された（前の組の後に別の試験が先に流れた）・
 *  対の後ろが版を失った（間に exam-night の早送りか ⚠）・tries 0 のまま時刻の関所が開いて QUEUE_WAIT_RED_HOURS を越えた依頼。「追い越し:」の行は理由に出すだけ */
export function queueHeadOrderVerdict(f: FlowFacts["queueHeadOrder"]): { state: FlowState; why: string } {
  if (!f) return { state: "unknown", why: "係の conductor.log か exam-queue の列を読めなかった（このPCでない？）" };
  // 2027-01-01 作業員W2（#2199）: DeepSeek の残高切れで待つ後ろの組の前に OpenAI だけの依頼が流れた（統括役「OpenAI だけの依頼は流す」）は、版が同じなら赤にしない
  const dsWait = (c: QueuePairCase) => c.by.length > 0 && c.reason === "ds" && !c.versionLost;
  const over = f.cases.filter((c) => c.by.length > 0 && !dsWait(c));
  const dsN = f.cases.filter(dsWait).length;
  const lost = f.cases.filter((c) => c.versionLost && !c.by.length);
  const same = f.cases.filter((c) => !c.pending && !c.by.length && !c.versionLost).length;
  const pend = f.cases.filter((c) => c.pending).length;
  const ffs = (c: QueuePairCase) => c.ffBetween.map((x) => `${x.path}${x.label ? `（${x.label}）` : ""}→${x.to.slice(0, 9)}`).join("・") || (c.warned ? "⚠ の行" : "");
  const why = (c: QueuePairCase) => (c.reason === "pc" ? "PC 全体の理由" : c.reason === "ds" ? "DeepSeek の残高切れで待つ" : c.reason === "job" ? "依頼だけの理由" : "理由の行なし");
  const parts: string[] = [];
  if (over.length) parts.push(`追い越された対の後ろ ${over.length}（${over.slice(-3).map((c) => `${c.second}（前の組 ${c.first}・先に流れた ${c.by.slice(0, 3).join("・")}${c.by.length > 3 ? ` ほか${c.by.length - 3}` : ""}・${why(c)}${c.versionLost ? `・版を失った ${ffs(c)}` : ""}${c.gone ? "・列から消えた" : ""}）`).join("／")}）`);
  if (lost.length) parts.push(`版を失った対の後ろ ${lost.length}（${lost.slice(-3).map((c) => `${c.second}（前の組 ${c.first}・${ffs(c)}）`).join("／")}）`);
  if (f.longWaits.length) parts.push(`tries 0 のまま時刻の関所が開いて ${QUEUE_WAIT_RED_HOURS}時間を越えた依頼 ${f.longWaits.length}（${f.longWaits.slice(0, 3).map((w) => `${w.label} ${w.openHours}時間`).join("・")}）`);
  const info = `直近${f.days}日の対 ${f.cases.length}（続けて同じ版 ${same}・まだ待つ ${pend}）${f.overtakeLines.length ? `・「追い越し:」の行 ${f.overtakeLines.length}` : ""}${dsN ? `・残高切れで待つ間に OpenAI だけの依頼が先に流れた対の後ろ ${dsN}（版は同じ・赤にしない）` : ""}`;
  if (parts.length) return { state: "bad", why: `${parts.join("・")}／${info}` };
  return { state: "ok", why: `${info}・長く待つ依頼 0` };
}

/**
 * 判定（純・2027-01-01 作業員W2・#2199）: DeepSeek の残高が線の下なら赤（入金が要る＝持ち主の手・費用の見張りがその日に竹内さんへの確認事項へ1行）。
 *   読めた控えが無い・COST_WATCH_STALE_HOURS より古い＝？（晩の鎖の cost-record-watch が流れていない・係の env に鍵が無い）
 */
export function dsBalanceVerdict(f: FlowFacts["dsBalance"], nowMs: number): { state: FlowState; why: string } {
  if (!f) return { state: "unknown", why: "cost-watch の残高の控え（ds-balance-last.json・ds-balance.jsonl）を読めなかった（このPCでない？）" };
  const jst = (iso: string) => new Date(Date.parse(iso) + 9 * H).toISOString().slice(5, 16).replace("T", " ");
  if (f.usd == null || !f.at || !Number.isFinite(Date.parse(f.at))) return { state: "unknown", why: `残高の読めた控えが無い（${f.source}）` };
  const ageH = (nowMs - Date.parse(f.at)) / H;
  if (ageH > COST_WATCH_STALE_HOURS) return { state: "unknown", why: `残高の控えが古い（${jst(f.at)}・${Math.floor(ageH)}時間前・${f.source}）＝晩の鎖の cost-record-watch が流れたか・係の env に DEEPSEEK_API_KEY があるか` };
  if (f.usd < f.lineUsd) return { state: "bad", why: `DeepSeek の残高 $${f.usd.toFixed(2)} ＜ 線 $${f.lineUsd}（${jst(f.at)} の読み・${f.source}）＝入金が要る。係は DeepSeek を使う依頼を 残高 ＜ max($1, 上限) で止める（OpenAI だけの依頼は流す）${f.ask ? `・竹内さんへの確認事項: ${f.ask}` : ""}` };
  return { state: "ok", why: `DeepSeek の残高 $${f.usd.toFixed(2)} ≥ 線 $${f.lineUsd}（${jst(f.at)} の読み・${f.source}）` };
}

/** 判定（純）: 新しい2回の両方で落ちた節があれば赤。残した回が2回に足りなければ ？（12/24 から残す） */
export function selfImproveSectionsVerdict(runs: FlowFacts["selfImproveSections"]): { state: FlowState; why: string } {
  if (!runs) return { state: "unknown", why: "自己改善の回の記録（cron_run_logs の self-improve）を読めなかった" };
  const s = sectionFailStreak(runs, 2);
  if (s.measured < 2) return { state: "unknown", why: `落ちた節を残した回がまだ ${s.measured}回（2回そろってから判定・12/24 の版から残す）` };
  if (s.names.length) return { state: "bad", why: `新しい2回とも落ちた節 ${s.names.length}（${head(s.names, 4)}）` };
  return { state: "ok", why: `新しい2回で続けて落ちた節は無い（最新の回 ${jstMd(s.lastAt!)} JST の落ち ${s.lastFails ?? 0}）` };
}

/** 芯の物差しの欠けを赤にする数（前の日にあって次の日に無い core: の物差しの数・12/23〜25 は 0＝増えただけ。1〜2 は理由に出すだけ） */
export const CORE_ROWS_LOST_LINE = 3;
/**
 * 判定（純・12/25 W2 #473）: 毎朝の自己改善の芯の物差しが quality_daily に入ったか（回が成功したか＝self_improve_success_26h・節が落ちたか＝self_improve_sections とは別に、書いた行そのものを見る）。
 *   赤: 8日 core の行が無い／一番新しい日が JST の昨日より古い（朝の前は昨日で緑）／その日の行が前の7日の多い日の半分より少ない／前の日の物差しが CORE_ROWS_LOST_LINE 以上欠けた。
 *   12/14〜12/22 は芯の行が毎日 0（朝の自己改善が走っていなかった）＝この行なら毎朝赤だった形
 */
export function coreRowsVerdict(f: CoreRowFacts | null | undefined, nowMs: number): FlowJudgement {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (!f) return { state: "unknown", why: "芯の物差しの行の数（quality_daily の core:）を読めなかった" };
  const md = (d: string) => d.slice(5);
  const days = [...f.days].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.day)).sort((a, b) => (a.day < b.day ? 1 : -1));
  const latest = days.find((d) => d.rows > 0);
  if (!latest) return { state: "bad", why: `芯の物差しの行が ${days.length}日 1行も無い（朝の自己改善が走っていないか、書く所が落ちた）` };
  const yesterday = jstDayOf(nowMs - 24 * H);
  if (latest.day < yesterday) return { state: "bad", why: `芯の物差しの一番新しい日が ${md(latest.day)}（${latest.rows}行）＝今日も昨日も入っていない` };
  const base = Math.max(0, ...days.filter((d) => d.day !== latest.day).slice(0, 7).map((d) => d.rows));
  if (base > 0 && latest.rows < base / 2) return { state: "bad", why: `${md(latest.day)} の芯の物差しの行 ${latest.rows}＝前の7日の多い日 ${base}行の半分より少ない（節が落ちたか、書きが途中で切れた）` };
  const lost = f.latestNames && f.prevNames ? f.prevNames.filter((x) => !f.latestNames!.includes(x)) : null;
  if (lost && lost.length >= CORE_ROWS_LOST_LINE) return { state: "bad", why: `${md(latest.day)} に前の日の芯の物差しが ${lost.length}つ無い（${head(lost, 6)}）` };
  return { state: "ok", why: `${md(latest.day)} の芯の物差し ${latest.rows}行（前の7日の多い日 ${base}行）${lost == null ? "・名前は読めなかった" : lost.length ? `・前の日から無くなった ${lost.length}（${head(lost, 3)}）` : ""}` };
}

/** 正本の表（足す時は1行。id は朝の1枚と台帳の題の鍵になるので変えない） */
/** 記録の無い cron の書き方。分けた物があれば「包んでいない／GET が無い＝405／包んだがまだ回っていない」で出す（何をすればよいかが分かる・#1458 で包み済みの6本をもう一度頼んだ） */
export function unloggedText(unlogged: string[], split: FlowFacts["cronUnloggedSplit"]): string {
  if (!split) return head(unlogged, 4);
  const part = (label: string, xs: string[]) => (xs.length ? `${label} ${xs.length}（${head(xs, 4)}）` : "");
  return [part("包んでいない", split.notWrapped), part("GET が無い＝cron は 405・動かすか外すかを竹内さんに", split.noGet), part("包んだがまだ回っていない（次の回で消える）", split.wrappedNotRun), part("route を読めない", split.unread)].filter(Boolean).join("・");
}

/**
 * 2026-12-26 作業員W1（台帳 #1786 ⑤・統括役 12/26 の OK「② check-improve-flow に exam_loop_closed の1行。improve-flow-bottlenecks の正本と試験も一緒に」）:
 *   試験の輪（scripts/exam-fix-loop.ts・晩の費用0の仕事で decision-exam-align の後）の計画（exam-cache/exam-fix-loop/latest.json）が新しく、
 *   見つけた型が全部柱へ入り（4つに入らない・柱の食い違い 0）、済みの行が全部反映まで出たか（反映が出ないのに済み 0）。数えは計画の flow（scripts/lib/exam-fix-loop.loopFlowCheck）をそのまま読む。
 *   赤＝計画が無い・読めない形・EXAM_LOOP_STALE_HOURS 時間より古い・計画の点検が赤。？＝台帳を読めなかった回（済みの関所を確かめられない）。why の後ろに朝の1行
 */
export type ExamLoopFact = { at: string; ok: boolean; line: string; morning: string; ledgerRead: boolean | null };
export const EXAM_LOOP_STALE_HOURS = 30;
/** 計画の json から事実を作る（at が無い・点検の鍵が exam_loop_closed でない・ok が真偽でない形は null）。純関数 */
export function examLoopFactOf(s: unknown): ExamLoopFact | null {
  if (!s || typeof s !== "object") return null;
  const o = s as { at?: unknown; flow?: { key?: unknown; ok?: unknown; line?: unknown } | null; morning?: unknown; ledgerRead?: unknown };
  if (typeof o.at !== "string" || !o.at || !o.flow || typeof o.flow !== "object" || o.flow.key !== "exam_loop_closed" || typeof o.flow.ok !== "boolean") return null;
  return {
    at: o.at, ok: o.flow.ok,
    line: typeof o.flow.line === "string" ? o.flow.line : "",
    morning: typeof o.morning === "string" ? o.morning.replace(/^-\s*/, "") : "",
    ledgerRead: typeof o.ledgerRead === "boolean" ? o.ledgerRead : null,
  };
}
export function examLoopVerdict(f: ExamLoopFact | null | undefined, nowMs: number): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "bad", why: "試験の輪の計画が無い・読めない形（exam-cache/exam-fix-loop/latest.json）＝晩の費用0の仕事で流れていない" };
  const ms = Date.parse(f.at), h = (nowMs - ms) / 3_600_000;
  const jst = Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ") : "時刻が読めない";
  const tail = f.morning || "朝の1行なし";
  if (!(h <= EXAM_LOOP_STALE_HOURS)) return { state: "bad", why: `計画が古い（${jst}${Number.isFinite(h) ? `・${Math.floor(h)}時間前` : ""}）｜${tail}` };
  if (!f.ok) return { state: "bad", why: `${f.line || "計画の点検が赤"}｜${tail}` };
  if (f.ledgerRead === false) return { state: "unknown", why: `台帳を読めなかった回（${jst}・済みの関所を確かめられない）｜${tail}` };
  return { state: "ok", why: `${f.line}｜${tail}` };
}

/**
 * 2026-12-29 作業員W1（台帳 #1677 ③・統括役 12/29 9時台「両方にしてください」＝晩の鎖に1行＋流れの点検にその数を読む1行・書く人と読む人をそろえる）:
 *   印の置き場の見張り（scripts/audit-switch-mark-places.ts --write・quality_daily switch_mark_place_red・day＝晩の鍵）の1行。
 *   red＝段が pct/all なのに印の置き場（app/lib/switch-mark-places.ts）のどれかが2日続けて0のスイッチの数・n＝表のスイッチの数・
 *   redNames＝赤のスイッチの名（detail.redNames）・noneN＝段が on なのに印の置き場も材料の印も無いスイッチの数（赤にしない・数だけ）
 */
export type SwitchMarkPlaceFact = { day: string; red: number; n: number | null; redNames: string[]; noneN: number | null;
  /** 2026-12-31 統括役（#1677 ③ の続き）: 前提（app/lib/switch-mark-places.ts の SWITCH_MARK_PREMISES）が下限より少なく、印が0でも休みにしたスイッチの名（detail.restNames・ある時だけ） */
  restNames?: string[] };
export const SWITCH_MARK_PLACE_METRIC = "switch_mark_place_red";
/** 行がこの日数より古ければ止まった＝赤（晩の鍵の日の0時 JST から数える）。day は晩の鍵（nightKeyOf＝夕方の日付）なので、鍵 D の行は D の 22時〜D+1 の朝に書かれ、
 *  次の鍵 D+1 は D+2 の朝までに書かれる。2日（decision_floating の線）だと、毎晩 0時から鎖がこの台本に届くまでの間に見回りが赤を出す。
 *  2.5日＝D+2 の 12時 JST: 夜の間は赤にせず、1晩抜けたら次の昼の見回りで赤（朝の self-improve では quality-chain-health の NIGHT_JOBS が「昨夜書いていない」を先に出す） */
export const SWITCH_MARK_PLACE_STALE_DAYS = 2.5;
/** quality_daily の1行 → 事実（day・value が読めない形は null）。純関数 */
export function switchMarkPlaceFactOf(row: unknown): SwitchMarkPlaceFact | null {
  if (!row || typeof row !== "object") return null;
  const r = row as { day?: unknown; value?: unknown; n?: unknown; detail?: unknown };
  const day = typeof r.day === "string" ? r.day.slice(0, 10) : "";
  const red = r.value == null || r.value === "" ? Number.NaN : Number(r.value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(red)) return null;
  const d = (r.detail && typeof r.detail === "object" ? r.detail : {}) as { redNames?: unknown; restNames?: unknown; noPlace?: { noneN?: unknown } | null };
  const noneN = d.noPlace && typeof d.noPlace === "object" && d.noPlace.noneN != null && Number.isFinite(Number(d.noPlace.noneN)) ? Number(d.noPlace.noneN) : null;
  const restNames = Array.isArray(d.restNames) ? d.restNames.filter((x): x is string => typeof x === "string") : [];
  return {
    day, red,
    n: r.n == null || !Number.isFinite(Number(r.n)) ? null : Number(r.n),
    redNames: Array.isArray(d.redNames) ? d.redNames.filter((x): x is string => typeof x === "string") : [],
    noneN,
    ...(restNames.length ? { restNames } : {}),
  };
}
/** 判定（純関数）: 行がまだ無い＝？（晩の鎖に入る前・次の晩待ち）・古い＝赤（止まった）・赤のスイッチが1本でも＝赤・0＝緑 */
export function switchMarkPlaceVerdict(f: SwitchMarkPlaceFact | null | undefined, nowMs: number): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "印の置き場の見張りの行を読んでいない" };
  if (f === null) return { state: "unknown", why: `印の置き場の見張りの行（quality_daily ${SWITCH_MARK_PLACE_METRIC}）がまだ無い・読めない（晩の鎖に入る前は次の晩待ち）` };
  const age = (nowMs - Date.parse(`${f.day}T00:00:00+09:00`)) / 86_400_000;
  const none = f.noneN != null ? `・段が on で印の置き場も材料の印も無い ${f.noneN}本は数だけ` : "";
  if (!(age <= SWITCH_MARK_PLACE_STALE_DAYS)) return { state: "bad", why: `印の置き場の見張りが ${f.day} の晩から止まっている（晩の鎖の audit-switch-mark-places --write）` };
  if (f.red > 0) return { state: "bad", why: `段が on なのに印が2日続けて0のスイッチ ${f.red}本（${f.redNames.length ? f.redNames.join("・") : "名前は detail に無い"}・表の ${f.n ?? "?"}本のうち・${f.day} の晩${none}）` };
  const rest = f.restNames?.length ? `・休み（動く前提の呼び出しが少なく印が0でも赤にしない・#1677）: ${f.restNames.join("・")}` : "";
  return { state: "ok", why: `印の置き場の表のスイッチ ${f.n ?? "?"}本に、段が on なのに印が2日続けて0の物は無い（${f.day} の晩${none}${rest}）` };
}

/**
 * 2026-12-30 統括役（#2079 の線・竹内さん 12/29「試験のたびの振り返りを作ってよいで」KB 8c118a18）: 試験が終わるたびに振り返りの1枚が出る（出ない試験 0）。
 *   理解の書面4点: ①形＝順に行う手（係が試験を終える→係が振り返りの追いつきを流す・exam-conductor の reviewAfterExam）の後の確かめ（分かれ道ではない）
 *   ②前提＝入口は係が対の両方の頼みを終えた（exam-queue/results/<頼み>.json）答案・出口は exam-review/<on>.json が答案と頼みの結果より新しい。
 *     例外: 流れ中の対と相手の無い名札は数だけ・終わって EXAM_REVIEW_GAP_GRACE_MIN 分の内は係の手の途中（数えない）・EXAM_REVIEW_AUTO=off は赤のまま訳を出す・
 *     EXAM_REVIEW_GAP_DAYS 日より前の対は見ない（係の手の --catch-up=2 と同じ窓）・時刻の読めない対は古いと読む（赤）
 *   ③入れ物＝この1行（事実→判定・台帳 #2079 に結ぶ）。対の組み方は振り返りの追いつきと同じ関数（scripts/exam-review.ts の scanReviewPairs）＝2つ目の組み方を作らない
 *   ④竹内さんの言葉の言い直し＝終わった対のうち、1枚が無い・答案より古い対が 0
 */
export type ExamReviewGapsFact = { at: string; days: number; pairs: number; running: number; lone: number; gaps: Array<{ on: string; newestAt: string | null; sheetAt: string | null }>; autoOff: boolean };
export const EXAM_REVIEW_GAP_DAYS = 2;
export const EXAM_REVIEW_GAP_GRACE_MIN = 30;
export function examReviewGapsVerdict(f: ExamReviewGapsFact | null | undefined, nowMs: number): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "bad", why: "答案の置き場か振り返りの置き場を読めない（scripts/brain-exam/results・exam-cache/exam-review）" };
  const graceMs = EXAM_REVIEW_GAP_GRACE_MIN * 60_000;
  const late = f.gaps.filter((g) => { const t = g.newestAt ? Date.parse(g.newestAt) : NaN; return !Number.isFinite(t) || nowMs - t > graceMs; });
  const fresh = f.gaps.length - late.length;
  const off = f.autoOff ? "（EXAM_REVIEW_AUTO=off）" : "";
  const tail = `｜${f.days}日の対 ${f.pairs}（流れ中 ${f.running}${fresh ? `・終わって${EXAM_REVIEW_GAP_GRACE_MIN}分の内 ${fresh}` : ""}・相手の無い名札 ${f.lone} は数だけ）`;
  if (late.length) return { state: "bad", why: `1枚の無い対 ${late.length}（${head(late.map((g) => `${g.on}${g.sheetAt ? "（古い1枚）" : ""}`))}）＝試験の後の振り返りの手が動いていない${off}${tail}` };
  return { state: "ok", why: `終わった対の1枚が全部ある${off}${tail}` };
}

/** 2026-12-30 統括役（#2079 の線③「同じ型が2回以上の物は柱の子の台帳の行になる」）: 理解の書面は scripts/lib/exam-review.ts の reviewTypeLinksOf の頭。
 *  赤＝行の無い型が1つでもある（数の多い順に名前と数）・1枚が7日に1枚も無い＝分からない（1枚の無い対は exam_review_every_pair が赤にする） */
export type ReviewTypeLinksFact = ReviewTypeLinks & { at: string; days: number; pairs: number; sheets: number; tried?: ReviewTypeTried | null };
export function reviewTypeLinksVerdict(f: ReviewTypeLinksFact | null | undefined): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "bad", why: "振り返りの1枚の置き場か台帳を読めない（exam-cache/exam-review・work_items）" };
  const tail = `｜${f.days}日の対 ${f.pairs}・1枚 ${f.sheets}・${REVIEW_TYPE_MIN_N}回以上の型 ${f.types}（行あり ${f.linked.length}・入れない ${f.decided.length}）`;
  if (!f.sheets) return { state: "unknown", why: `${f.days}日の振り返りの1枚が無い（数えられない）${tail}` };
  if (f.unlinked.length) return { state: "bad", why: `行の無い同じ型 ${f.unlinked.length}（${head(f.unlinked.map((t) => `${t.type} ${t.n}`))}）＝線③が記憶頼み${tail}` };
  return { state: "ok", why: `${REVIEW_TYPE_MIN_N}回以上の型が全部、台帳の行か入れない決めにある${tail}` };
}
/** 2026-12-30 統括役（#2079 の線④「その行から既定 off の案が次の試験で比べられる（7日で1本以上）」）: 理解の書面は scripts/lib/exam-review.ts の reviewTypeTriedOf の頭。
 *  赤＝型の行と子の行のどれにも、窓の内に終わった比べの試験の名札が無い・型の行が無い／1枚が無い＝分からない */
export function reviewTypeTriedVerdict(f: ReviewTypeLinksFact | null | undefined): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null || f.tried === null) return { state: "bad", why: "振り返りの1枚の置き場か台帳か係の済みの結果を読めない（exam-cache/exam-review・work_items・exam-queue/results）" };
  if (f.tried === undefined) return { state: "unknown", why: "試した案を数えていない（古い事実）" };
  if (!f.sheets || !f.linked.length) return { state: "unknown", why: `型の行が無い（${f.days}日の1枚 ${f.sheets}・行のある型 ${f.linked.length}）＝数えられない` };
  const tail = `｜${f.days}日・型の行と子の行 ${f.tried.rows}（行のある型 ${f.linked.length}）`;
  if (!f.tried.tried.length) return { state: "bad", why: `${f.days}日で、型が初めて出た試験の後に比べられた案 0＝型を行にしただけで止まっている（行と子の行のどれにも、型が出た後・窓の内に終わった比べの試験の名札が無い）${tail}` };
  return { state: "ok", why: `${f.days}日で、型が初めて出た試験の後に比べられた案 ${f.tried.tried.length}（${head(f.tried.tried.map((x) => `#${x.id} ${x.label}`))}）${tail}` };
}

/** 2026-12-30 統括役（#2006 の ⑤）: 柱4 の見張りの事実（理解の書面は scripts/lib/map-pillar-watch.ts の頭） */
export type MapPillarFact = {
  ideas: MapIdeaFloat | null; children: MapChildren;
  /** 2027-01-02 作業員W1（#2235）: 動いていない地図の穴の行（todo・progress_at が空か14日より古い＝地図の点検が「穴のまま・行だけ」と出す物）。古い事実には無い */
  idleHoles?: ReadonlyArray<IdleHoleRow>;
};
/** ⑤ の1つ目「地図の案が台帳に無い」: #2006 の一番上の束ねの行より上に、作業員の地図の案の行が残っていれば赤 */
export function mapIdeasFloatingVerdict(f: MapPillarFact | null | undefined): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "bad", why: "台帳（work_items）を読めない" };
  if (!f.ideas) return { state: "bad", why: `#${MAP_IDEAS_ITEM} の行が台帳に無い（入口の行が消えた・読めない）` };
  const tail = `｜#${MAP_IDEAS_ITEM} の案の行 ${f.ideas.ideas}・束ねの行 ${f.ideas.bundles}`;
  if (f.ideas.floating.length) {
    return { state: "bad", why: `#${MAP_IDEAS_ITEM} に束ねていない地図の案 ${f.ideas.floating.length}（${head(f.ideas.floating.map((l) => l.slice(0, 40)), 3)}）＝受けた日に柱4 の子の行へ${tail}` };
  }
  return { state: "ok", why: `浮いた案 0（一番新しい束ねの行より新しい案の行が無い）${tail}` };
}
/** ⑤ の2つ目「柱4 の子が7日動かない」: 直の子の開いた行（竹内さん待ちを除く）の最後の動きが7日より前なら赤 */
export function mapChildrenStaleVerdict(f: MapPillarFact | null | undefined): { state: FlowState; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "bad", why: "台帳（work_items）を読めない" };
  const c = f.children;
  // 2027-01-02 作業員W1（#2235）: 地図の穴の行で動いていない物は、行があっても穴のまま＝段は変えず訳の後ろに日数付きで出す（新しい行は作らない）
  const ih = f.idleHoles ?? [];
  const idle = ih.length
    ? `・地図の穴の行で動いていない todo ${ih.length}（${head(ih.map((x) => `#${x.id}${x.days != null ? ` ${x.days}日` : " 時刻なし"}`), 4)}）＝穴のまま・行だけ→ 持ち主が動かすか根の行へまとめる（新しい行は作らない）`
    : "";
  const tail = `｜開いた子 ${c.open}（竹内さん待ち ${c.waitingOwner}）・済み ${c.closed}/${c.all}${idle}`;
  if (!c.all) return { state: "unknown", why: `柱4（#${MAP_PILLAR_ROOT}）の子が台帳に無い＝数えられない` };
  if (c.stale.length) {
    const who = head(c.stale.map((s) => `#${s.id}${s.owner ? ` ${s.owner}` : ""}${s.days != null ? ` ${s.days}日` : " 時刻なし"}`), 5);
    return { state: "bad", why: `${MAP_CHILD_STALE_DAYS}日動かない柱4 の子 ${c.stale.length}（${who}）${tail}` };
  }
  return { state: "ok", why: `${MAP_CHILD_STALE_DAYS}日動かない柱4 の子 0${tail}` };
}

/** 2026-12-31 統括役（台帳 #1922）: 影で割れた番→試験の問題の取り込みの判断（決まりは scripts/lib/shadow-exam-intake.ts の「回の記録」）。
 *  回の記録が無い＝晩の鎖の手が回っていない（12/10 の手の .sh だけだった型）・最後の回が古い＝鎖が止まった・最後の回の失敗（12/31 朝の --apply の ENOENT の型）・
 *  足す番が残ったまま（朝の段上げの手順5の --apply が無い）で赤。時間の線は SHADOW_INTAKE_STALE_HOURS（48時間＝晩の回の間＋朝の段上げの余り） */
export const SHADOW_INTAKE_STALE_HOURS = 48;
/** 2027-01-01 統括役（#2183・KB ef2faeff）: 影の関所の材料（scripts/check-improve-flow.ts collectFlowFacts が scripts/lib/stage-up-candidates-load.ts shadowGateOf で作る） */
export type ShadowGateFact = { rows: number; onLost: ReadonlyArray<ShadowOnLost>; blocked: number };
/**
 * on のまま本番の影で負けているスイッチ（減 ≧ SHADOW_GATE_MIN_LOST かつ 減 > 増・全期間）が1本でもあれば赤。
 *   全期間にする訳: 影は「この会話で段が off」の対象だけ回す＝全部 on の物は新しい行が出ない（30日で区切ると見せかけの0）
 */
export function shadowGateVerdict(f: ShadowGateFact | null | undefined): FlowJudgement {
  if (f === undefined) return { state: "unknown", why: "影の関所の材料を集めていない（collectFlowFacts の shadowGate）" };
  if (f === null) return { state: "unknown", why: "本番の影の比べの行（shadow_brain_runs の off_hit・on_hit）が読めない" };
  if (f.rows === 0) return { state: "unknown", why: "採点済みの影の行が0（影が回っていない・関所が働かない）" };
  // 2027-01-01 10時台 統括役（#2183 ③）: 赤は手が要る物だけ（本番と同じ provider の行で負け・provider を分けていない・段が all で測り直しの道が無い）。
  //   一部 on で本番と違うモデルの行も含めた負けは「測り直し中」（#2185 の OpenAI の対でたまる）・印が広い物は watch（shadow-stage-gate の決め ②）
  const block = f.onLost.filter((x) => x.state === "block"), watch = f.onLost.filter((x) => x.state === "watch");
  const act = block.filter((x) => shadowOnLostNeedsAction(x)), measuring = block.filter((x) => !shadowOnLostNeedsAction(x));
  const basisJa = (x: ShadowOnLost) => (x.basis === "prod" ? "本番の provider" : x.basis === "mixed" ? "違うモデルも含む" : "");
  const names = (xs: ReadonlyArray<ShadowOnLost>) => xs.slice(0, 6).map((x) => `${x.name}（${x.stage}・減 ${x.tally.lost}・増 ${x.tally.gained}${basisJa(x) ? `・${basisJa(x)}` : ""}${x.broadMark ? `・印が広い ${x.broadMark}` : ""}）`).join("・") + (xs.length > 6 ? `ほか ${xs.length - 6}` : "");
  const tail = `${measuring.length ? `｜測り直し中 ${measuring.length}本: ${names(measuring)}` : ""}${watch.length ? `｜負け気味 ${watch.length}本: ${names(watch)}` : ""}`;
  if (act.length) return { state: "bad", why: `on のまま本番の影で負け ${act.length}本: ${names(act)}${tail}（採点済み ${f.rows}行・線 減 ≧${SHADOW_GATE_MIN_LOST} かつ 減 > 増・本番の provider の行が ${SHADOW_GATE_PROD_MIN}番以上ならその行だけ）` };
  return { state: "ok", why: `on のまま負けで手が要る物 0${tail}・採点済み ${f.rows}行・段上げで上げない ${f.blocked}本` };
}

export function shadowIntakeVerdict(f: IntakeFact | null | undefined, nowMs: number): FlowJudgement {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  const hm = (iso: string) => new Date(Date.parse(iso) + 9 * H).toISOString().slice(5, 16).replace("-", "/").replace("T", " ");
  const ago = (iso: string) => Math.round((nowMs - Date.parse(iso)) / H);
  if (f === null || !f.runs || !f.last) return { state: "bad", why: "影の取り込みの回の記録が無い（exam-cache/shadow-intake/runs.jsonl）＝晩の鎖の手（影で割れた番→試験の問題）が回っていない", stall: "not_shipped" };
  const L = f.last;
  if (ago(L.at) > SHADOW_INTAKE_STALE_HOURS) return { state: "bad", why: `影の取り込みの最後の回が ${hm(L.at)}（${ago(L.at)}時間前）＝晩の鎖の手が止まった`, stall: "owner_stalled" };
  if (L.error) return { state: "bad", why: `影の取り込みの最後の回（${L.mode === "apply" ? "足す" : "見る"}・${hm(L.at)}）が失敗: ${L.error.slice(0, 80)}`, stall: "owner_stalled" };
  // 2026-12-31 統括役（#1922）: 試す決めの欄の門で止まる番（gate）と、足す回で足せなかった番（skip）も出す＝「足した 0」の足す回を足した事にしない
  const gate = L.gate ?? 0, skip = L.mode === "apply" ? intakeSkipOf(L) : 0;
  const tail = `｜最後の回 ${hm(L.at)}（${L.mode === "apply" ? "足す" : "見る"}）・違った番 ${L.groups}・足す ${L.add}・もう問題がある ${L.have}・迷う ${L.doubt}・落とす ${L.drop}${gate ? `・門で止まる ${gate}` : ""}${skip ? `・足せなかった ${skip}` : ""}${f.lastApplyAt ? `・最後に足した ${hm(f.lastApplyAt)}` : "・まだ足した回が無い"}`;
  if (f.pendingSince && ago(f.pendingSince) > SHADOW_INTAKE_STALE_HOURS) {
    const why = gate ? `試す決めの欄の門で止まる番 ${gate}＝決めを本文で確かめて --decision=<番の鍵>=<決めの頭8字>|<一手>|allow|forbid|<決めの言葉> を付けて --apply` : skip ? `足す回で足せなかった番 ${skip}＝brain-exam-add の飛ばした理由を見る` : "朝の段上げの手順5の --apply が無い";
    return { state: "bad", why: `足す番 ${f.pendingAdd} が ${hm(f.pendingSince)} から ${ago(f.pendingSince)}時間 試験の問題になっていない（${why}）${tail}`, stall: "owner_stalled" };
  }
  return { state: "ok", why: `${f.pendingSince ? `足す番 ${f.pendingAdd} は ${ago(f.pendingSince)}時間（${SHADOW_INTAKE_STALE_HOURS}時間まで待つ）` : "足す番は残っていない"}${tail}` };
}

export const IMPROVE_FLOW_BOTTLENECKS: ReadonlyArray<FlowRow> = [
  {
    id: "watch_running",
    label: "見張り（rollout-watch）が毎晩判断している",
    // 2027-01-01 統括役（台帳 #2236・KB ea6e70ef＝竹内さん 11/27「本番で悪化したら自動で1段戻す（env は書き換えない）」）: 前は dry（見るだけ）も緑にしていて、
    //   12/24〜01/01 の8晩 dry のまま戻しが一度も書かれなかった事が見えなかった（「12/26 朝に統括役が on を決める」が抜けた・KB 4579727a が 12/24 に「見張り dry」と書いたまま）。
    //   dry は竹内さんの決めが本番に届いていない形＝赤。門は段の表 ROLLOUT_WATCH_APPLY（既定 all・app/lib/rollout-watch.ts rolloutWatchEffectiveMode）
    must: "見張りの形が on（悪化したら段の表に1段下を書く）で、毎晩 quality_daily に watch:rollout が1行あり、表の pct の物を見ている",
    owner: "統括役",
    next: "形が dry: 段の表 rollout_overrides の ROLLOUT_WATCH_APPLY が off になっていないか・出し直しに #2236 の直しが入っているかを見る（env は書き換えない）。記録が無い: cron の記録を見る。見た本数が0なら watchedSwitches が表を読んでいるか確かめる（12/23 の直し）",
    kb: ["ea6e70ef"],
    judge: (f) => {
      if (!f.watch.day) return f.tablePct > 0 ? { state: "bad", why: `見張りの記録が一度も無い（表の pct ${f.tablePct}本が誰にも見られていない）` } : { state: "unknown", why: "表に pct の物が無く、見張りの記録も無い" };
      const age = daysBetween(f.watch.day, jstDayOf(f.nowMs));
      if (age > 1) return { state: "bad", why: `見張りの最後の記録が ${f.watch.day}（${age}日前）＝止まっている` };
      if (f.watch.mode === "dry") return { state: "bad", why: `見張りの形が dry（見るだけ）＝本番で悪化しても戻さない・竹内さんの決め ea6e70ef「悪化したら自動で1段戻す」が届いていない（${f.watch.day}・判断できた ${f.watch.judged ?? 0}本）`, stall: "owner_stalled" };
      if (f.watch.mode !== "on") return { state: "bad", why: `見張りの形が ${f.watch.mode ?? "不明"}（on でない）` };
      if (f.tablePct > 0 && !f.watch.names) return { state: "bad", why: `表に pct が ${f.tablePct}本あるのに見張った本数が0` };
      return { state: "ok", why: `${f.watch.day}・${f.watch.mode}・見た ${f.watch.names ?? 0}本・判断できた ${f.watch.judged ?? 0}本` };
    },
  },
  {
    // 2026-12-31 統括役（台帳 #1922・流れの点検の新しい形の詰まり）: 影の比べで割れた番を試験の問題にする入口が 12/10 から回っておらず、12/11〜12/26 の割れた番 113 の
    //   question_id が 0・12/31 朝の --apply は道の空白で ENOENT（5d3908052）。誰も回していない事が見えなかった＝回の記録とこの行で見える所にする（上の shadowIntakeVerdict の注）
    id: "shadow_split_to_exam",
    label: "影の比べで割れた番が2日以内に試験の問題になる（晩の鎖が見て記録・朝の段上げで足す）",
    must: `exam-cache/shadow-intake/runs.jsonl の最後の回が ${SHADOW_INTAKE_STALE_HOURS}時間以内・失敗なし・足す番が残ったまま ${SHADOW_INTAKE_STALE_HOURS}時間を越えない`,
    owner: "統括役",
    next: "足す番が残る: exam-night で npx tsx --env-file=.env.local scripts/shadow-exam-intake.ts --days=7 --apply（spec.json の変更は次の束でコミット）。門で止まる番（試す決めの欄が無い・#1622）は、見る回の「門で止まる:」の鍵に --decision=<番の鍵>=<決めの頭8字>|<一手>|allow|forbid|<決めの言葉> を付けて足す（決めは本文で確かめる・12/31 #1922）。記録が無い・古い: 晩の鎖の手（exam-night-jobs の影の取り込み）と係の記録を見る。失敗: 記録の error と brain-exam-add の飛ばした理由を見る",
    kb: ["8b3214af", "d314089a"],
    ledgerItem: 1922,
    judge: (f) => shadowIntakeVerdict(f.shadowIntake, f.nowMs),
  },
  {
    // 2027-01-01 統括役（台帳 #2183・#2182 の子・KB ef2faeff）: 竹内さん 01/01 0時台「試験はちゃんと質上がるように試験されているのか」。
    //   影の比べ（12/08〜12/29・160番）で on の当たりが 増 1・減 29 なのに、段上げと自動の on は試験の悪化0だけで上げ、影で負けた4本が本番で on だった。
    //   段上げ・自動の on の前の関所は app/lib/shadow-stage-gate.ts（stage-up-candidates・audit-night-results --apply）。この行は on のまま負けを見張る
    id: "shadow_lost_but_on",
    label: "本番の影の比べで負けたスイッチを on のままにしない（段上げ・自動の on の前に影の当たりを見る）",
    must: `影で負け（減 ≧${SHADOW_GATE_MIN_LOST} かつ 減 > 増・全期間・本番の provider の行が ${SHADOW_GATE_PROD_MIN}番以上ならその行だけ・印を2本以上で共有する物は数えない）のスイッチが、本番の段（表 → コードの既定）で off 以外に無い（一部 on で本番と違うモデルの行も含めた負けは測り直し中＝赤にしない）`,
    owner: "統括役",
    next: "朝の段上げの1枚の「on のまま本番の影で負け」を読み、負けの番を本番の DB（shadow_brain_runs の off／on の一手・provider・対象の印 shadow_targets.target_mark）で確かめてから、戻す（一部 on に下げると影が本番の provider で回り直す）か、全部 on のままにする訳（印が広い・作り比べで材料が変わらない等）を台帳 #2183 に書く。竹内さんの決めの部品のスイッチは戻す前に竹内さんに聞く。印が広い物は、そのスイッチが材料を変えた時だけ出る印に細かくする（影の費用も減る）",
    kb: ["ef2faeff"],
    ledgerItem: 2183,
    judge: (f) => shadowGateVerdict(f.shadowGate),
  },
  {
    id: "exam_results_in_db",
    label: "試験の結果が DB（exam_runs）に残っている",
    must: "48時間の手元の結果（results/*.json）が全部 exam_runs にあり、係の記録に「DBには残せません」が無い",
    owner: "統括役",
    next: "係の鍵（SUPABASE_SERVICE_ROLE_KEY）を読み直せているか・係を起動し直したか。残らなかった分は scripts/exam-runs-sync.ts で入れ直す",
    judge: (f) => {
      const db = new Set(f.exam.dbLabels);
      const miss = f.exam.fileLabels.filter((l) => !db.has(l));
      if (f.exam.noKeyLines > 0 || miss.length) return { state: "bad", why: `${miss.length ? `DB に無い結果 ${miss.length}本（${head(miss, 4)}）` : ""}${miss.length && f.exam.noKeyLines ? "・" : ""}${f.exam.noKeyLines ? `係の記録に「DBには残せません」${f.exam.noKeyLines}行` : ""}` };
      return { state: "ok", why: `48時間の結果 ${f.exam.fileLabels.length}本が全部 DB にある` };
    },
  },
  {
    id: "yuma_gate_dead",
    label: "段 yuma の物が、YUMA の会話0のまま止まっていない（KB 4704e294）",
    must: "YUMA の会話が7日0番の時は、段 yuma の物が無い（pct:10 で本番に入れて見張りで確かめる）",
    owner: "統括役",
    next: "4704e294 の通り pct:10 へ。画面の置き場所を全員で変える物（会話なしの段を読む）は pct にせず、竹内さんに all か聞く",
    judge: (f) => {
      if (!f.yuma.names.length) return { state: "ok", why: "段 yuma の物は無い" };
      if (f.yuma.turns7d > 0) return { state: "ok", why: `YUMA の会話は7日で ${f.yuma.turns7d}番（段 yuma ${f.yuma.names.length}本は確かめが進む）` };
      return { state: "bad", why: `YUMA の会話が7日0番なのに段 yuma が ${f.yuma.names.length}本（${head(f.yuma.names)}）＝誰にも効かず確かめも進まない` };
    },
  },
  {
    id: "pct10_long",
    label: "pct:10 に10日を超えて置いたままの物が無い",
    must: "pct:10 の物は10日以内に、外れの表で悪化0なら pct:50 へ、悪化なら戻す",
    owner: "統括役",
    next: "毎晩の外れの表（a42e7458）で悪化0を確かめ、毎朝の段上げで pct:50 へ（pct:10 は見張りの数が足りない事が多い）",
    judge: (f) => (f.pctLong.pct10.length ? { state: "bad", why: `pct:10 のまま10日超え ${f.pctLong.pct10.length}本（${head(f.pctLong.pct10)}）` } : { state: "ok", why: "pct:10 の長居なし" }),
  },
  {
    id: "pct50_long",
    label: "pct:50 に7日を超えて置いたままの物が無い",
    must: "pct:50 の物は7日以内に、見張りで戻しが無く外れの表で悪化0なら all へ",
    owner: "統括役",
    next: "見張りの判断（watch:rollout）で down が無い物を、毎朝の段上げで all へ",
    judge: (f) => (f.pctLong.pct50.length ? { state: "bad", why: `pct:50 のまま7日超え ${f.pctLong.pct50.length}本（${head(f.pctLong.pct50)}）` } : { state: "ok", why: "pct:50 の長居なし" }),
  },
  {
    id: "runners_alive",
    label: "試験の係3つ（本線・レーン1・レーン2）が動いている",
    must: "run.lock・run-remote-1.lock・run-remote-2.lock があり、鼓動が10分以内",
    owner: "統括役",
    next: "止まった係を起動し直す（npx tsx --env-file=.env.local scripts/exam-conductor.ts --run [--remote --lane=1|2]）。鼓動が24時間より古い鍵は 12/23 から自動で引き継ぐ",
    judge: (f) => {
      // 2026-12-24 統括役（12/24 06:43 の偽の赤）: 係は長く止まる同期の呼び出し（朝の1枚 self-improve --write 等）の間、鍵に blockingUntil を書いて鼓動を止める。
      //   runner-lock.holderState と同じく、blockingUntil の内は鼓動が古くても止まりに数えない（実物: run.lock 鼓動13分前・blockingUntil まで残り12分＝朝の1枚の最中）
      const blocking = (r: FlowRunner) => typeof r.blockingLeftMin === "number" && r.blockingLeftMin >= 0;
      const bad = f.runners.filter((r) => !r.exists || r.beatAgeMin === null || (r.beatAgeMin > 10 && !blocking(r)));
      if (!f.runners.length) return { state: "unknown", why: "係の鍵を読めなかった（このPCでない？）" };
      if (bad.length) return { state: "bad", why: bad.map((r) => (!r.exists ? `${r.name} が無い` : `${r.name} の鼓動が ${r.beatAgeMin ?? "?"}分前`)).join("・") };
      return { state: "ok", why: f.runners.map((r) => `${r.name} ${r.beatAgeMin}分前${blocking(r) && (r.beatAgeMin ?? 0) > 10 ? `（長い仕事の最中・あと${r.blockingLeftMin}分）` : ""}`).join("・") };
    },
  },
  {
    id: "off_backlog_shrinking",
    label: "作ったまま off の山が1週間で減っている",
    must: "quality_daily core:off_backlog が7日前より少ない",
    owner: "統括役",
    next: "外れの表の『全部 on』に山の物を入れて毎晩比べ、悪化0の物を段で上げる（a42e7458）",
    judge: (f) => {
      if (f.offBacklog.now === null || f.offBacklog.weekAgo === null) return { state: "unknown", why: `山の数が足りない（今 ${f.offBacklog.now ?? "—"}・7日前 ${f.offBacklog.weekAgo ?? "—"}）` };
      if (f.offBacklog.now >= f.offBacklog.weekAgo) return { state: "bad", why: `作ったまま off が減っていない（7日前 ${f.offBacklog.weekAgo} → 今 ${f.offBacklog.now}）` };
      return { state: "ok", why: `7日前 ${f.offBacklog.weekAgo} → 今 ${f.offBacklog.now}` };
    },
  },
  {
    id: "brain_exam_nightly",
    label: "ブレインの試験（外れの表）が毎晩回っている（a42e7458）",
    must: "tsc でない試験の結果が36時間以内に exam_runs にある",
    owner: "統括役",
    next: "夜の積み（21:45 までの係の起動し直し・費用の関所・積む前の関所）を確かめる",
    judge: (f) => {
      if (!f.lastBrainExamAt) return { state: "bad", why: "ブレインの試験の記録が無い" };
      const age = Math.round((f.nowMs - Date.parse(f.lastBrainExamAt)) / H);
      return age > 36 ? { state: "bad", why: `最後のブレインの試験が ${age}時間前` } : { state: "ok", why: `最後のブレインの試験 ${age}時間前` };
    },
  },
  {
    id: "record_only_off_long",
    label: "記録だけのスイッチが、作ってから3日を超えて off のままになっていない",
    must: "記録だけ（ブレインの判断・文を変えない・試験の要らない物）は、作ってから3日以内に段の表で all にする（記録だけは試験しない決まり）",
    owner: "統括役",
    next: "記録の中身を1回見て（数が出るか・9〜22時に重い読みをしないか）段の表で all に。物差しの数え方を変える物は、古い数と新しい数を並べて竹内さんに見せてから。わざと止める物は段の表に off の行と理由を置く",
    judge: (f) => {
      if (!f.recordOnlyOff) return { state: "unknown", why: "名簿（app/lib/switch-stage.ts）を読めなかった" };
      const today = jstDayOf(f.nowMs);
      const long = f.recordOnlyOff.filter((s) => !s.since || daysBetween(s.since, today) > 3);
      if (long.length) return { state: "bad", why: `記録だけなのに off のまま3日超え ${long.length}本（${head(long.map((s) => `${s.name}${s.since ? `（${s.since.slice(5)}〜）` : "（日付なし）"}`))}）` };
      return { state: "ok", why: f.recordOnlyOff.length ? `記録だけの off は作って3日以内の ${f.recordOnlyOff.length}本だけ` : "記録だけの off は無い" };
    },
  },
  {
    id: "morning_report_daily",
    label: "毎朝の自己改善（芯の点検と朝の1枚）が毎日走っている",
    must: "memory/self_improve_daily に毎朝の報告を書いている（9時を過ぎたら今日の分があり、直近3日に抜けが無い）",
    owner: "統括役",
    // 芯の節（--only=core）も brain_decision_logs の全件読みを含む＝昼に回してはいけない（12/23 に確かめた）
    next: "9〜22時は重い読みをしない（芯の節も全件読みを含む）ので、昼に気づいたら22時以降に self-improve.ts を回して埋める。続けて抜けるなら、朝の cron（1d74ef91・セッションの中だけで生きる）とセッションが止まっていないかを確かめる",
    judge: (f) => {
      if (!f.morningRuns) return { state: "unknown", why: "朝の報告の置き場を読めなかった（このPCでない？）" };
      const runs = new Set(f.morningRuns);
      const today = jstDayOf(f.nowMs);
      const afterNine = new Date(f.nowMs + 9 * H).getUTCHours() >= 9;
      // 9時より前は今朝の分をまだ数えない（昨日までの7日で見る）
      const window = Array.from({ length: 7 }, (_, i) => jstDayOf(f.nowMs - (i + (afterNine ? 0 : 1)) * 24 * H));
      const ran = window.filter((d) => runs.has(d)).length;
      // 赤は直近3日の抜けで決める（7日の数で決めると、直った後も古い抜けで1週間赤が残り、赤に慣れてしまう・12/23 昼に気づいた）。7日の数は理由に出すだけ
      const recentMissing = window.slice(0, 3).filter((d) => !runs.has(d));
      const missedToday = afterNine && !runs.has(today);
      if (recentMissing.length) return { state: "bad", why: `直近3日の抜け ${recentMissing.map((d) => d.slice(5)).join("・")}（7日で走ったのは ${ran}日）${missedToday ? "・今日の分がまだ無い" : ""}` };
      return { state: "ok", why: `直近3日は毎日走った（7日で ${ran}日・今日は${runs.has(today) ? "済み" : "9時前"}）` };
    },
  },
  {
    // 12/24 W1（統括役の頼み・KB 9e0ef8e5）: 上の morning_report_daily はこの PC の memory の .md の日で見る。こちらは DB の成功の記録（全部の回）で見る
    //   （.md だけ書けて後で落ちた回・別の PC の回も分かる・読み込みで落ちて行を残さない回は係の印を並べて出す）。12/14 08:31〜12/23 08:55 JST はずっと赤だった形
    id: "self_improve_success_26h",
    label: "毎朝の自己改善（self-improve の全部の回）が26時間以内に成功している",
    must: "cron_run_logs の self-improve（ok=true・--only でない回）の最後が26時間以内",
    owner: "統括役",
    next: "係の記録（exam-cache/exam-queue/conductor.log の「毎朝の1枚」）と印（conductor-marks/self-improve-last.json）を見る。「鍵が無いので止めた」なら .env.local に鍵の行を戻して係を起動し直す（値は画面に出さない）。落ちた（exit が0でない）なら、22時以降に self-improve.ts --write を手で流して誤りを読む（9〜22時は重い読みをしない）",
    judge: (f) => selfImproveSuccessVerdict(f.selfImprove, f.nowMs),
  },
  {
    // 12/23 昼の実物: 同じ LINE の人がスモラとイエヤスに会話を持ち、スモラのフォロー解除が webhook でイエヤスの会話まで unfollowed にした（アカウントで絞っていない）。
    //   ブレインは unfollowed を見送るので、09/06 から30日で10番、ブレインの全体の読みが1つも無かった（23303・ed7695c5）。原因が何でも「見送る状態で、
    //   ブレインが読んでいない発言がある」で毎回つかまえる。話した後にブロックした正しい会話（a27f2d0a: 12:15 に話し 12:16 にブレイン・その後ブロック）は数えない
    id: "talking_while_skipped",
    label: "ブレインが見送る状態（フォロー解除・ブロック）なのに、ブレインが読んでいないお客様の発言が無い",
    must: "line_status が unfollowed／blocked の会話に、ブレインが読んでいない7日以内のお客様の発言が無い（話した後のブロックは、ブレインが読んだ後なので数えない）",
    owner: "統括役",
    next: "その会話の状態を確かめる（同じ人の別アカウントのフォロー解除が混ざっていないか・フォローし直しの知らせが落ちていないか）。話しているなら active に戻す（動くのはスタッフ向けの物だけ・自動送信はこの列を見ない）。新しい原因の形なら直す",
    judge: (f) => {
      if (!f.talkingWhileSkipped) return { state: "unknown", why: "会話の状態とお客様の発言を読めなかった" };
      if (!f.talkingWhileSkipped.length) return { state: "ok", why: "見送る状態の会話で、ブレインが読んでいない7日以内の発言は無い" };
      return { state: "bad", why: `見送る状態で、ブレインが読んでいない7日以内のお客様の発言がある会話 ${f.talkingWhileSkipped.length}（${head(f.talkingWhileSkipped.map((c) => `${c.id8} ${c.status}・最後 ${new Date(Date.parse(c.lastAt) + 9 * H).toISOString().slice(5, 16).replace("T", " ")}`), 5)}）＝ブレインの下書きが出ていない` };
    },
  },
  {
    // 2027-01-02 統括役（作業員W2 が数えの途中で気づいた実物）: 元日 17:42 を最後にお客様の通が 26時間0件のまま、誰にも知らせが出ていなかった。受け口は「来ない」事を
    //   記録しない＝止まったのか静かなだけなのかを見に行く物が無かった。夜の空きは普通（一番長い 15.4時間は夜をまたぐ）なので昼（JST 9〜22時）の時間だけで数える
    //   （昼だけの一番長い空き 6.8時間・線 8時間は 7/11〜12/31 の記録で誤りの知らせ 0）。本番の5分ごとの見張り（ops-anomaly の line_silence）と同じ部品・同じ線
    id: "line_silence",
    label: "お客様の LINE が、昼の時間（9〜22時）だけで数えて 8時間途切れていない（受け口が止まっていない）",
    must: `最後のお客様の通から今までの、昼の時間（JST 9〜22時）だけの長さが ${LINE_SILENCE_WARN_H}時間より短い（7/11 からの一番長い空きは ${LINE_SILENCE_LONGEST_H}時間）`,
    owner: "統括役",
    next: "受け口を順に確かめる: ①スクリーニング側の本番の記録に「LINE webhook 受信」が今日あるか（友だち追加・ブロックの知らせも生きている印・お客様の文は本文 493字以上） ②転送口 /api/line-webhook-relay に JSON でない本文を1回送り、200 と「受信」の記録が出るか（保存は0） ③LINE の障害の知らせ（api.line-status.info） ④どれも正常なら竹内さんの LINE から1通送ってもらい、ツールに出るかを見る。連休で静かなだけの時もある",
    judge: (f) => lineSilenceVerdict(f.lineSilence, f.nowMs),
  },
  {
    // 12/23 昼 竹内さん「確認事項…何個もあったら、それ全部、貯めて聞いてくれて、で、その間も、他の作業をちゃんとするようになってるのかな」で本番DBを読むと、
    //   owner_questions は 12/05 から1行も足されず（未回答17・10/23〜・一度も見せていない＝updated_at が作った時のまま）、会話で聞いた問い（12/23 の3つ）も、
    //   晩の口の控え（owner-questions-pending.json・12/12 の15問）も台帳に入っていなかった。答え待ちの作業（work_log の waiting_owner）は3日で47行（KB e7d32d21）
    id: "owner_questions_stock",
    label: "竹内さんへの確認事項が台帳に貯まり、まとめて見せている（聞いた問いが流れて埋もれていない）",
    must: "答え待ちの作業があれば、台帳（owner_questions）にも3日以内に足した・見せた問いがある／晩の口の控えが2日を超えて台帳の外に残らない／未回答の問いを7日以内に見せている（見せた時に updated_at を今にする）",
    owner: "統括役",
    next: "答え待ちの問いを owner_questions に推奨つきで足す（dedupe_key で重ねない）・控えは owner-question-intake --db --write で入れる・古い問いは今の決まりと突き合わせて要らない物を owner-questions --obsolete・残りは owner-questions-page --mark-shown で1つの表にして昼に竹内さんへまとめて出す（番号と推奨で答えられる形・夜は窓を使わない・答え待ちの間も他を進める）",
    judge: (f) => {
      const q = f.ownerQuestions;
      if (!q) return { state: "unknown", why: "確認事項の台帳を読めなかった" };
      const md = (iso: string) => new Date(Date.parse(iso) + 9 * H).toISOString().slice(5, 10);
      const ms = (iso: string | null) => (iso ? Date.parse(iso) : NaN);
      const bad: string[] = [];
      // 足した・見せたの一番新しい時刻（答え待ちの問いが、もう台帳にあって見せ直しているなら赤にしない）
      const lastTouch = Math.max(ms(q.lastCreatedAt) || 0, ...q.open.map((o) => ms(o.touchedAt) || 0));
      if (q.waitingOwner3d > 0 && f.nowMs - lastTouch > 3 * 24 * H) bad.push(`答え待ちの作業が3日で ${q.waitingOwner3d}行あるのに、台帳に足した・見せた問いが3日無い（最後に足したのは ${q.lastCreatedAt ? md(q.lastCreatedAt) : "無し"}）`);
      if (q.pending && q.pending.rows > 0 && (!q.pending.at || f.nowMs - ms(q.pending.at) > 2 * 24 * H)) bad.push(`晩の口の控えに ${q.pending.rows}問が台帳の外に残っている（${q.pending.at ? `${md(q.pending.at)} から` : "日付なし"}）`);
      const stale = q.open.filter((o) => f.nowMs - ms(o.touchedAt) > 7 * 24 * H).map((o) => o.touchedAt).sort();
      if (stale.length) bad.push(`7日を超えて見せていない未回答 ${stale.length}問（一番古いのは ${md(stale[0])}）`);
      if (bad.length) return { state: "bad", why: bad.join("／") };
      return { state: "ok", why: `未回答 ${q.open.length}問はどれも7日以内に見せた・控えの残り無し${q.waitingOwner3d ? `・答え待ちの作業 ${q.waitingOwner3d}行は台帳の問いと一緒に動いている` : ""}` };
    },
  },
  {
    // 2027-01-01 統括役（#2005 (5'')）: 12/31 の確認事項 69749c06 は、設計知見の決め（退去予定の扱い 3b053f2f ほか近い3本）を引かずに予想と問いが作られ、
    //   決めで答えが出る所まで竹内さんに聞きかけた。聞く前に原則の欄へ〔KB: id8 P段 題〕（近い決め・raw 0.40 以上・近い順に3つまで）か〔KB: なし〕を付ける。
    //   予想の行が無い問い（ai_verdict が空）はこの行では数えない（予想の有無は別の決まり）。読めない予想の行は赤（12/31 に手で書いた形が読めなかった）
    id: "owner_question_kb_mark",
    label: "竹内さんへの未回答の確認事項が、聞く前に設計知見の決めを引いた印を持っている（決めで答えが出る問いを聞いていない）",
    must: "未回答の確認事項のうち予想の行（ai_verdict）がある物は、読める形で、原則の欄に〔KB: id8 P段 題〕か〔KB: なし〕の印がある",
    owner: "統括役",
    next: "scripts/owner-question-principles.ts で近い決めの候補を見る→--fix で原則の欄に印を書く（予想・軸・自信は変えない）→決めで答えが出る問いは竹内さんに聞かずに閉じる（答えに決めの id を書く）。読めない予想の行は「予想: …｜軸: …｜原則: …｜自信: 高|中|低」の形に直してから --fix",
    judge: (f) => {
      const q = f.ownerQuestions;
      if (!q) return { state: "unknown", why: "確認事項の台帳を読めなかった" };
      if (q.open.some((o) => o.aiVerdict === undefined)) return { state: "unknown", why: "確認事項の予想の行を読めなかった（古い読み）" };
      const withPred = q.open.filter((o) => o.aiVerdict != null && String(o.aiVerdict).trim() !== "");
      const unreadable = withPred.filter((o) => kbMarkTally([{ ai_verdict: o.aiVerdict }]).noVerdict === 1);
      const unmarked = withPred.filter((o) => kbMarkTally([{ ai_verdict: o.aiVerdict }]).unmarked === 1);
      const bad: string[] = [];
      if (unmarked.length) bad.push(`決めを引いた印の無い未回答 ${unmarked.length}問（${head(unmarked.map((o) => o.id8), 5)}）`);
      if (unreadable.length) bad.push(`予想の行が読めない未回答 ${unreadable.length}問（${head(unreadable.map((o) => o.id8), 5)}）`);
      if (bad.length) return { state: "bad", why: bad.join("／") };
      const marked = withPred.filter((o) => hasKbMark(o.aiVerdict)).length;
      return { state: "ok", why: `予想のある未回答 ${withPred.length}問はどれも決めを引いた印がある（印 ${marked}・予想の無い問い ${q.open.length - withPred.length}）` };
    },
  },
  {
    // 2026-12-26 統括役（竹内さん 12/26 20時前「抜けないないようにちゃんと実行と反映していくように／これループで強化」・20時台「最優先で整える／かんりょうするまでちゃんとおこなう」・
    //   KB 79dca53b（輪の P0）・4b0a6d3c ③・台帳 #1888）: 答えは確認事項の表に入るが、行を動かす人に届く道が無かった（12/26 20:20 の本番で5本・うち2本は答えが出たのに答え待ちのまま）
    id: "owner_answer_moves",
    label: "竹内さんが答えた問いの台帳の行が、答えから24時間以内に動いている（答えたのに止まっている行が無い）",
    must: "7日に答えた確認事項（owner_questions の answered・source_ref に台帳の #id・答え待ちの行の blocker に問いの頭8字）の行が、答えから24時間以内に動いた（段が on・done・dropped・passed になった／答えの後に progress_at か next_step の [MM/DD HH:MM] の書き込みがある）。柱の入れ物は見ない",
    owner: "統括役",
    kb: ["79dca53b", "4b0a6d3c"],
    next: "止まっている行の持ち主に答え（answer・owner_verdict）を渡し（作業員は SendMessage）、台帳の next_step に「[MM/DD HH:MM 統括役] 竹内さんの答え（問いの id）→ 次の一手」を1行。答えが出たのに答え待ち（waiting_owner）の行は todo か building に戻す。答えで閉じる行は竹内さんの答えを書いて閉じる（KB e5927f92）",
    judge: (f) => answerMoveVerdict(f.ownerAnswers, f.nowMs),
  },
  {
    // 2027-01-02 統括役（#2026 の続き・作業員W1 の #2264 の下見・KB 79dca53b・9e0ef8e5）: 答えが出たのに blocker が古い待ちのまま（段を問わず）。
    //   01/02 04時台の本番で14本（e78ef770 の8本・#1445 の5問・#1464・#1640・#1771・#1899・#2131）。owner_answer_moves は source_ref の行が動けば緑で、
    //   blocker の字は見ない＝古い blocker が残ると「竹内さん待ち」に数えられ（#2264）全部 on の組から外れる・人も待ちと読み違える
    id: "blocker_question_closed",
    label: "台帳の行の blocker が、答えの出た（か閉じた）問いだけを待ったまま残っていない（段を問わず）",
    must: "閉じていない行の blocker に書いた問いの頭8字が全部 answered／obsolete で、答えから24時間を過ぎた行が 0（開いた問いも書いていれば待ちは続いているので数えない）",
    owner: "統括役",
    kb: ["79dca53b", "9e0ef8e5"],
    next: "行ごとに問いの答えを読み、blocker を外すか今の待ち（時刻つきの「待ち: MM/DD HH:MM …」）に替える。進みではないので時刻の印・progress_at・updated_at は動かさず、〔MM/DD 統括役・blocker の整理（進みではない）〕の注で next_step に1行。答えで次の一手が決まる行は持ち主に渡す",
    judge: (f) => staleBlockerVerdict(f.questionBlockers),
  },
  {
    // 12/23 昼 竹内さん「俺から指摘あったことが結果となったら、結構その理由わかると思うから、そこから頻発してるミスの根本的な原因を探して、
    //   でそれをまたもし自信ないんだったら俺に聞いてもらったら…それを繰り返したら絶対にめっちゃ質高くなる」で本番DBを読むと、指摘の帳面（owner_pointers）
    //   396行のうち301行が受けたまま（同じ型を全分野で探す点検が一度も回っていない）、12/12 から新しい行が無かった。帳面に入る口が
    //   work-items --origin=owner_request だけで、竹内さんの決定を設計知見に入れても帳面に入らなかった（KB 6b99087e）
    id: "owner_pointers_flow",
    label: "竹内さんの指摘が帳面に入り、同じ型の点検に回っている",
    must: "7日で竹内さんの決定を設計知見に入れたなら、指摘の帳面（owner_pointers）にも7日以内の行がある／受けたまま（received）で3日を超える指摘が無い",
    owner: "統括役（入口の直しは W1）",
    next: "竹内さんの決定を設計知見に入れた時に帳面にも1行入れ、owner-feedback-check --from で同じ型の穴を全分野で探す（kb-insert の口）。受けたままの行は型ごとに owner-feedback-check を回して状態を進める（重い所は夜）。根が決まらない・自信が無い物は owner_questions に推奨つきで貯めて竹内さんにまとめて聞く",
    judge: (f) => {
      const p = f.ownerPointers;
      if (!p) return { state: "unknown", why: "指摘の帳面か設計知見を読めなかった" };
      const bad: string[] = [];
      if (p.kbDecisions7d > 0 && p.created7d === 0) bad.push(`7日で竹内さんの決定を設計知見に ${p.kbDecisions7d}行入れたのに、指摘の帳面に入った行は0（同じ型の点検に回っていない）`);
      if (p.receivedOld > 0) bad.push(`受けたまま3日を超える指摘 ${p.receivedOld}（一番古いのは ${p.oldestReceivedAt ? new Date(Date.parse(p.oldestReceivedAt) + 9 * H).toISOString().slice(0, 10) : "日付なし"}）`);
      if (bad.length) return { state: "bad", why: bad.join("／") };
      return { state: "ok", why: `7日で帳面に ${p.created7d}行・受けたまま3日を超える指摘は無い` };
    },
  },
  {
    // 12/23 昼の実物: 係が晩の初めに流す費用0の仕事（116本・駅ごとの物差し・連鎖・場面の木・約束の一生 等）が、12/16〜12/22 の毎晩 116本中73本落ちていた
    //   （12/12 までは1本前後）。12/13・14・17・18 の晩は1本も流れていない。quality_daily の route:*・chain:* は 12/12〜13 で止まり、situation-grasp の記録も 12/12 が最後。
    //   落ちても試験は止めない作りなので、係の記録（conductor.log）の「落ちた」を誰も数えていなかった。原因の型は出力の先頭の誤りで分ける（nightOutTally）
    id: "night_zero_cost_jobs",
    label: "晩の費用0の仕事（係が晩の初めに流す台本）が毎晩流れて、落ちていない",
    must: "最後の晩の出力（exam-cache/night-out/<晩>）があり、落ちた台本が4本以下で、DB の鍵で落ちた台本が0・表の決まり（CHECK・列）に書き込みを断られた台本が0・必ず通る段（NIGHT_MUST_PASS＝試験の問題の目録とつなぎ exam-rag・外れの層 audit-miss-layer・試験のブレインの読み exam-pick・01/02 の晩から）は1本も落ちず抜けていない。鎖の名簿の台本が全部流れた（途中で止まっていない）",
    owner: "統括役",
    next: "落ちた台本の出力（night-out/<晩>/<台本>.txt）を型で読む。鍵の型なら下の行（.env.local の鍵）を直して係を起動し直す（12/23 から鍵が無い晩は流さずに待ち、鍵が戻れば同じ晩に流す）。表の決まりの断りの型（violates check constraint 等）は書く行の形（scope は app/lib/quality-daily-scope の QD_SCOPES だけ・列）を決まりに合わせ、本番の行と試験の行は別の組で書く（scripts/lib/quality-daily-write・01/02 #2282）。流れていない晩は係の鼓動と conductor-marks/night-zero-cost-last.json を見る。その他の型は台本ごとに直す（重い読みを含む台本は22〜6時だけ）。鎖が途中で止まった晩（係の起動し直し・係の落ち＝同じ晩は流し直さない作り）は、残りの台本だけを同じ引数・同じ出力の置き場で流し直す（9時まで・DB の読みの区切り待ちあり・12/28 朝の実物）。係の起動し直しは晩の鎖の途中でしない（conductor.log の「晩の費用0の仕事・」の最後の行と、名簿の残りを先に見る）。必ず通る段が通っていない: その段の出力（night-out/<晩>/<名>.txt）を型で読んで直す（目録とつなぎ・外れの層は費用0・試験のブレインの読みは費用ありで晩だけ＝出口の計画はその晩の控えで並べる）。名簿に無い: スイッチ（EXAM_NIGHT_RAG_INDEX=off 等）か名の変更を見る（名の変更は exam-brain-wiring の試験が止める）",
    judge: (f) => {
      const n = f.nightJobs;
      if (!n) return { state: "unknown", why: "晩の出力の置き場を読めなかった（このPCでない？）" };
      const jh = new Date(f.nowMs + 9 * H).getUTCHours();
      // 晩の鍵＝晩の始まりの日。23時を過ぎたら今晩の分、それより前は前の晩の分があるはず
      const expected = jh >= 23 ? jstDayOf(f.nowMs) : jstDayOf(f.nowMs - 24 * H);
      if (!n.night || n.night < expected) return { state: "bad", why: `${expected.slice(5)} の晩に流れていない（最後に流れたのは ${n.night ? n.night.slice(5) : "無し"} の晩）` };
      const wr = n.writeRefused ?? [];
      // 2027-01-02 作業員W2（統括役 01/02 18時台の決め ア・NIGHT_MUST_PASS）: 必ず通る段（試験のブレインの入力と読み）は1本でも通っていなければ赤。
      //   落ちの本数の線（4本）と鎖の止まりの赤の文にも添える。鎖の後ろがまだ流れていない物は止まりの判定に任せる（mustPassBreaks）
      const mp = n.night >= NIGHT_MUST_PASS_FROM ? mustPassBreaks(n) : [];
      const mpNote = mp.length ? `・必ず通る段が通っていない ${mp.length}本: ${head(mp, 3)}` : "";
      const mpWhy = `${n.night.slice(5)} の晩 必ず通る段が通っていない ${mp.length}本（${head(mp, 3)}）＝その晩は試験のブレインの入力か読みが新しくならない（${n.total}本中 落ち ${n.failed}本）`;
      if (n.keyFailed > 0 || n.failed > 4) return { state: "bad", why: `${n.night.slice(5)} の晩 ${n.total}本中 ${n.failed}本落ちた（DB の鍵 ${n.keyFailed}・表の決まりの断り ${wr.length}${wr.length ? `: ${head(wr, 3)}` : ""}・前の段の連鎖 ${n.chainFailed}・その他 ${n.otherFailed.length}${n.otherFailed.length ? `: ${head(n.otherFailed, 4)}` : ""}）${mpNote}` };
      // 2027-01-02 作業員W1（#2282）: 表の決まりの断りは1本でも赤（次の晩も同じ所で落ち、その台本の物差しの行は増えない＝NIGHT_WRITE_REFUSED_RE の注）
      if (wr.length) return { state: "bad", why: `${n.night.slice(5)} の晩 表の決まりに書き込みを断られた台本 ${wr.length}本（${head(wr, 4)}）＝直すまで毎晩同じ所で落ち、物差しの行は1行も増えない（${n.total}本中 落ち ${n.failed}本）${mpNote}` };
      // 2026-12-28 統括役（12/27 の晩の実物）: 出力のある台本だけ数えると、鎖が途中で止まった晩も「落ち 1本＝緑」になる。名簿と並べ、最後の出力から 90分を過ぎて足りなければ赤
      const c = n.chain;
      if (c && c.expected > 0 && c.have < c.expected) {
        // 2026-12-29 統括役（12/29 13時の見回り・12/28 の晩「150本中 148本」の赤の実物）: 足りない2本（audit-switch-mark-places・phrase-source-count）は
        //   12/29 の朝に名簿へ足した物で、鎖の順で後ろの台本（exam-problem-candidates・exam-lessons-shadow・all-tests-night）は流れていた＝止まっていない。
        //   止まりは「最後に出力のある台本より後ろ」（tail）だけで見る。途中の抜け（後の台本は流れた＝晩の後に足したか飛ばした）は緑のまま名前を出す。
        //   tail が無い前の形の事実は、無い物を全部 tail とみなす（今まで通り）
        const tail = c.tail ?? c.missing;
        const gap = c.missing.filter((m) => !tail.includes(m));
        const gapNote = gap.length ? `・途中で出力の無い ${gap.length}本（後ろの台本は流れた＝晩の後に名簿へ足したか飛ばした: ${head(gap, 3)}）` : "";
        const quietMin = c.lastAtMs == null ? null : Math.round((f.nowMs - c.lastAtMs) / 60_000);
        const lastAt = c.lastAtMs == null ? "無し" : new Date(c.lastAtMs + 9 * H).toISOString().slice(11, 16);
        if (tail.length > 0) {
          if (quietMin == null || quietMin >= NIGHT_CHAIN_STALL_MIN) return { state: "bad", why: `${n.night.slice(5)} の晩の鎖が途中で止まった（名簿 ${c.expected}本中 ${c.have}本・最後の出力 ${lastAt}・流れていない ${tail.length}本: ${head(tail, 4)}${gapNote}）＝同じ晩は流し直さない作り（係の起動し直し・係の落ちで切れる）${mpNote}` };
          if (mp.length) return { state: "bad", why: mpWhy };
          return { state: "ok", why: `${n.night.slice(5)} の晩の鎖を流している途中（名簿 ${c.expected}本中 ${c.have}本・最後の出力 ${lastAt}・${quietMin}分前）・落ち ${n.failed}本${gapNote}` };
        }
        if (mp.length) return { state: "bad", why: mpWhy };
        return { state: "ok", why: `${n.night.slice(5)} の晩 ${n.total}本中 落ち ${n.failed}本・鎖は最後まで流れた（名簿 ${c.expected}本中 ${c.have}本${gapNote}）${n.otherFailed.length ? `（落ち: ${head(n.otherFailed, 3)}）` : ""}` };
      }
      if (mp.length) return { state: "bad", why: mpWhy };
      return { state: "ok", why: `${n.night.slice(5)} の晩 ${n.total}本中 落ち ${n.failed}本${n.otherFailed.length ? `（${head(n.otherFailed, 3)}）` : ""}` };
    },
  },
  {
    // 2027-01-02 作業員W2（統括役 01/02 15時台の頼み「晩の試験の1本目が始まった時刻か鎖の合計の分を毎日の数にして、線を越えたら赤」）: 鎖は試験と同じ係の輪で
    //   1本ずつ流れ、その間は試験が1本も始まらない（01/01 は 22:12〜01:24 の192分・試験の1本目 01:45）。後ろの2段を試験と並べた後の「試験を待たせる部分」を
    //   係が毎晩1行書く（scripts/lib/night-chain-times.ts の線の訳: 12/28〜01/01 は 99〜123分・段は毎晩 1〜3本ずつ増える）
    id: "night_chain_minutes",
    label: "晩の費用0の仕事の鎖の試験を待たせる部分が線の分より短い（晩の試験の1本目が遅れない）",
    must: `一番新しい晩の鎖の同期の部分（始まりから係が試験を流せるようになるまで・conductor-marks/night-chain-times.jsonl）が ${NIGHT_CHAIN_LINE_MIN}分未満`,
    owner: "統括役",
    next: "night-out/<晩>/*.txt の「終わりの番号: N・N秒」で長い段を見る。試験の材料を作らない段なら scripts/lib/night-side-lane.ts の NIGHT_SIDE_SPECS に足して試験と並べる（並べる段の出力を読む段が後ろに無いことを sideAfterChain の試験で確かめる）。材料を作る段は段の中を速くする。控えの mode が chain なら NIGHT_SIDE_LANE=off になっていないかを見る",
    judge: (f) => {
      if (f.nightChainTimes === undefined) return { state: "ok", why: "鎖の時間の控えを集めていない（前の形の事実）" };
      if (f.nightChainTimes === null) return { state: "unknown", why: "鎖の時間の控えを読めなかった（このPCでない？）" };
      return nightChainVerdict(f.nightChainTimes);
    },
  },
  {
    // 12/23 昼の実物: 12/16 17:13 に .env.local（元の場所と exam-night）が Vercel CLI で作り直され（先頭に「Created by Vercel CLI」）、SUPABASE_SERVICE_ROLE_KEY の行が消えた。
    //   12/23 08:54 に戻すまでの7日、係が書く試験の結果（exam_runs 0行）・晩の台本73本・台帳の書き込みが、公開の鍵に落ちるか落ちて黙って止まった。
    //   鍵の中身は読み出さない（行の頭に「SUPABASE_SERVICE_ROLE_KEY=」と値があるかだけ見る）
    id: "service_key_files",
    label: "係と台本が読む .env.local に DB の鍵（SUPABASE_SERVICE_ROLE_KEY）がある",
    must: "exam-night（係・晩の台本）と元の場所（手で回す台本）の .env.local の両方に SUPABASE_SERVICE_ROLE_KEY の行がある",
    owner: "統括役",
    next: "作り直す前の写し（.env.local.bak-* か .env.prod）から SUPABASE_SERVICE_ROLE_KEY の1行だけ戻す（値は画面に出さない・直す前の .env.local を .env.local.bak-<日> に残す）→ 係3つを起動し直す。vercel env pull は .env.local に直に出さず、別名に出して足りない行だけ足す",
    judge: (f) => {
      const e = f.envKeys;
      if (!e || !e.length) return { state: "unknown", why: ".env.local を読めなかった（このPCでない？）" };
      const bad = e.filter((x) => !x.exists || !x.hasKey);
      if (bad.length) return { state: "bad", why: `DB の鍵の行が無い: ${bad.map((x) => `${x.where}${x.exists ? "" : "（.env.local が無い）"}`).join("・")}＝係の試験の記録・晩の台本・台帳の書き込みが公開の鍵に落ちるか落ちる（12/16〜12/23 の7日の実物）` };
      return { state: "ok", why: `鍵の行あり: ${e.map((x) => x.where).join("・")}` };
    },
  },
  {
    id: "station_learn_closing",
    label: "拡張が押せなかった駅・直せなかった言葉が学ばれて閉じている（KB 1c8fe0f8）",
    must: "配る口（GET /api/station-map）が駅でない行（否定の控え unknown・町 town:・誤字 typo:・not_station）を配らず、7日以内に出た押せなかった駅・言葉があるなら14日以内に1行以上閉じている。" +
      "閉じた行がまた出ていない（再発 0）。毎朝の「確かな物だけ当てる」（#1445・KB b7a0c71e・大阪の外は外す KB a56c86d6）が50時間以内に回り、上限超えが無く、7日で戻した数が 0",
    owner: "統括役",
    next: "配っている時は STATION_MAP_SERVE_STATIONS_ONLY を all に（サーバーの口だけ・拡張は変えない）。閉じていない時は scripts/station-miss-learn.ts で根の分け・確かな物の案（⑥）を見て --apply-sure（毎朝の鎖が回す）。" +
      "再発は原因の行を open に戻して根を見直す。戻した時は --revert=<当ての id> の控え（exam-cache/station-learn/）で何を戻したか読み、分けの誤りを直してから当て直す",
    judge: (f) => {
      const s = f.stationLearn;
      if (!s) return { state: "unknown", why: "原因の表（search_audit_causes）を読めなかった" };
      const bad: string[] = [];
      if (s.servedBad !== null && s.servedBad > 0) bad.push(`配る口が駅でない行を ${s.servedBad}行配っている（拡張が「入居時期」「急ぎ」や町の名前を駅として押しに行く）`);
      if (s.openRecent > 0 && s.closed14d === 0) bad.push(`7日以内に押せなかった駅・言葉が ${s.openRecent}種あるのに14日で1行も閉じていない（学びの輪が回っていない）`);
      if ((s.recurred ?? 0) > 0) bad.push(`閉じた後にまた出た原因の行が ${s.recurred}（閉じた行は開き直らない＝隠れる・open に戻して根を見直す）`);
      const a = s.apply;
      if (a) {
        const ageH = a.lastApplyAt ? (f.nowMs - Date.parse(a.lastApplyAt)) / H : Infinity;
        if (!(ageH <= STATION_LEARN_STALE_HOURS)) bad.push(`毎朝の「確かな物だけ当てる」が ${Number.isFinite(ageH) ? `${Math.round(ageH)}時間` : "1度も"}回っていない（線 ${STATION_LEARN_STALE_HOURS}時間）`);
        if (a.lastOver) bad.push("最後の当てが上限を超えて1つも当てていない（分けの誤りの恐れ・案を読む）");
        if (a.reverted7d > 0) bad.push(`7日で戻した ${a.reverted7d}（当てた物が誤っていた＝分けを直してから当て直す）`);
      }
      const counts = `14日で閉じた ${s.closed14d}行${a ? `（当てで ${a.closedByApply14d}）・直した ${a.fixed14d}（路線 ${a.line14d}・誤字 ${a.typo14d}・町→所在地 ${a.town14d}）・外した（大阪の外）${a.ignored14d ?? 0}・戻した ${a.reverted14d}` : ""}・再発 ${s.recurred ?? 0}`;
      if (bad.length) return { state: "bad", why: `${bad.join("・")}（${counts}）` };
      if (s.servedBad === null) return { state: "unknown", why: `配る口を読めなかった（7日の開いた行 ${s.openRecent}種・${counts}）` };
      return { state: "ok", why: `配る口の駅でない行 0・7日の開いた行 ${s.openRecent}種・${counts}${a ? "" : "・毎朝の当てはまだ回っていない"}` };
    },
  },
  // ── 12/23 14時 竹内さんの決め（KB ec8cb2ad 止まりを見逃さない・c6a9eb08 作業の完了はマスト）: 型で数える止まりの見張り（scripts/lib/stall-detectors.ts）──
  {
    // 2026-12-29 統括役（台帳 #2063・竹内さん 12/29 12時台「ちゃんと別の仕事やっていても完了したら優先して仕事していたことに戻れるように仕組と土台ちゃん整えるようにする」・KB 303df21a・8067c23b）:
    //   12/29 昼、作業員の手は試験の土台の直しに使われ、柱4 は済み 0/49・#1966 は27時間進まなかった（戻る印・表示・点検が無かった）。割り込みの行に return_to を付け、手が空いたら戻ったかを数える
    id: "return_to_returned",
    label: "割り込みの仕事が済んだ・夜待ちになった後、戻り先（return_to）の仕事に戻っている",
    must: `return_to の付いた行が手の空く段（done・on・dropped・built_off・testing・passed・waiting_owner）になってから ${RETURN_GRACE_H}時間以内に、戻り先の行が動いている。戻り先が閉じた・待ち（testing・waiting_owner）の時は柱の並びの次へ（赤にしない）。ただし戻り先が testing で試験の印が全部結果を持ったら、割り込みの途中でも ${RESULTS_GRACE_H}時間以内に戻り先を動かす（読んで on・段上げ・やり直しの印・やらない）`,
    owner: "統括役（持ち主ごとの次は scripts/next-work.ts）",
    next: "戻っていない持ち主に scripts/next-work.ts --owner=<名> の「戻る」を渡す（割り込みの次を自分で選ばない）。戻り先が要らなくなったら、理由を next_step に書いて戻り先の行を閉じるか return_to を外す",
    kb: ["303df21a", "8067c23b", "ba65b366"],
    ledgerItem: 2063,
    judge: (f) => {
      if (!f.returnRows) return { state: "unknown", why: "台帳の return_to を読めなかった" };
      const vs = returnsOf(f.returnRows, f.nowMs);
      const c = (st: string) => vs.filter((v) => v.state === st).length;
      const late = vs.filter((v) => v.state === "late");
      const tally = `戻り先の付いた行 ${vs.length}（途中 ${c("on_side")}・戻った ${c("returned")}・猶予の内 ${c("due")}・待ち ${c("waiting")}・戻り先が閉じた ${c("closed_target")}・うち試験の結果が来た ${vs.filter((v) => v.kind === "results").length}）`;
      if (!late.length) return { state: "ok", why: tally };
      return { state: "bad", why: `戻っていない ${late.length}（${head(late.map((v) => `#${v.from}→#${v.to}${v.owner ? `（${v.owner}・${v.kind === "results" ? "結果が来て" : ""}${v.hours ?? "?"}時間）` : ""}`), 4)}）・${tally}` };
    },
  },
  {
    // 12/23 の実物: building・testing・blocked 102行のうち96行が3日以上動かず、95行の持ち主（作業員A 50・作業員L 41 等）はもういない。
    //   竹内さん自身の頼み（11/26〜27 の最優先・承認）を含む優先0〜2 の30行が投げ出されたまま、誰も拾い直さなかった
    id: "abandoned_work_items",
    label: "台帳の作業が投げ出されたままになっていない（building・testing は3日・blocked は7日以内に動いている・dropped には理由がある・竹内さんの頼みは竹内さんの確認なしで閉じない）",
    must: "building・testing の行は3日以内（blocked は7日以内）に動いているか、理由と次の一手を付けて todo（拾い直し・中断）・waiting_owner・dropped に移してある。dropped は blocker か next_step に、やらない理由か置き換えた先（#id・KB）を書く（黙って残さない・黙って捨てない・c6a9eb08）。竹内さんの頼みの行（owner_request・meeting・題に竹内さん）は、作業員も統括役も決めずに waiting_owner にして確認事項（owner_questions）に案と根拠を付けて聞き、答えの印（竹内さんの答え・確認事項の id）を書いてから閉じる（e5927f92）",
    owner: "統括役（棚卸しは W1 #1446）",
    next: "質への効き目（一致の外れの型の番の数・物件検索）の順に1行ずつ決める: 終わった（on・done＋証拠）／拾い直す（todo＋効く型と番・完了の条件→手の空いた作業員へ）／中断（todo＋理由・次の一手・拾い直す条件）／竹内さん待ち（waiting_owner＋確認事項の台帳）／やらない（dropped＋置き換えた行か KB）",
    judge: (f) => {
      if (!f.ledgerOpen) return { state: "unknown", why: "台帳を読めなかった" };
      const ab = abandonedLedger(f.ledgerOpen, f.nowMs);
      const nr = f.droppedNoReason ?? [];
      const ow = f.ownerDroppedUnconfirmed ?? [];
      const nrText = [
        nr.length ? `理由の無い dropped（14日）${nr.length}行（${head(nr.map((r) => `#${r.id} ${r.title.replace(/^【[^】]*】/, "").slice(0, 22)}`), 4)}）` : "",
        ow.length ? `竹内さんの確認なしで閉じた竹内さんの頼み（14日）${ow.length}行（${head(ow.map((r) => `#${r.id} ${r.title.replace(/^【[^】]*】/, "").slice(0, 22)}`), 4)}）＝waiting_owner に戻して確認事項へ（e5927f92）` : "",
      ].filter(Boolean).join("・");
      if (!ab.length && !nrText) return { state: "ok", why: `building・testing・blocked ${f.ledgerOpen.length}行はどれも動いている・14日の dropped には理由があり、竹内さんの頼みは確認の上で閉じている` };
      if (!ab.length) return { state: "bad", why: nrText };
      const hi = ab.filter((r) => r.priority !== null && r.priority <= 2);
      return { state: "bad", why: `投げ出しの候補 ${ab.length}行（${countByOwner(ab)}）・優先0〜2 ${hi.length}行${hi.length ? `（${head(hi.map((r) => `#${r.id} ${r.title.replace(/^【[^】]*】/, "").slice(0, 22)}`), 4)}）` : ""}${nrText ? `・${nrText}` : ""}` };
    },
  },
  {
    // 2027-01-01 統括役（台帳 #2233 S1・竹内さん 01/01 18〜19時台「途中で放棄したら何も改善できひん…未着手とかじゃなくてちゃんと改善するまで」・KB 5e943e64・4ef50198）:
    //   実物（01/01 19時）: 30日で作った 1,101 に対し閉じた約 360＝作る速さが閉じる速さの約3倍。行を作る所は 27か所で、同じ根でも1件ごとに作る（題の頭だけで 27組 85本の重なり）。
    //   数え方と試験は scripts/lib/ledger-flow-balance.ts・scripts/lib/__tests__/ledger-flow-balance.test.ts。赤は #2233 に結ぶ（新しい行を作らない）
    id: "ledger_flow_balance",
    label: "台帳の行を作る速さが閉じる速さを上回り続けていない（昨日までの7日で 閉じた ≥ 作った＝開いた行が増えない）",
    must: "根の読み手と流れの点検が作る行は、同じ根の開いた行があれば新しく作らずその行に数と証拠を足す（束ねる）。閉じる側（直す→試験→本番反映→本番の数）を回し、7日の閉じた数が作った数以上",
    owner: "統括役（#2233）",
    next: "束ね係（#2233 S2）で同じ根の開いた行を1本に寄せる（竹内さんの頼みの行は触らない）・1件ごとに行を作っている読み手を根ごとに作る形へ直す・閉じる側は自動の段上げ・最後の確かめ・本番の測りを人の手なしで回す",
    kb: ["5e943e64", "4ef50198", "8a553342"],
    ledgerItem: 2233,
    judge: (f) => flowBalanceVerdict(f.ledgerBalance),
  },
  {
    // 2027-01-01 統括役（台帳 #2233 S1・同じ頼み）: 投げ出しの見張り（abandoned_work_items）は building・testing・blocked だけを見て、未着手を数えていなかった。
    //   実物（01/01 19時）: 未着手 648 のうち一度も進んでいない 491・14日を越えた 218。流れの点検の赤の行は統括役 17本のうち 10本が一度も進んでいない
    id: "untouched_todo",
    label: "台帳の未着手が一度も進まないまま14日を越えて残っていない（始める・束ねる・理由と次の一手・理由つき dropped のどれかに入っている）",
    must: "未着手の行は14日以内に一度は進める（作り始める・同じ根の行に束ねる・止める理由と次の一手を書く・dropped＋置き換え先）。竹内さんの頼みの行は竹内さんの確認の後に閉じる（e5927f92）",
    owner: "統括役（#2233・各行の持ち主）",
    next: "持ち主ごとの数の多い順に、1行ずつ 束ねる／始める／理由つき dropped を決める（竹内さんの頼みの行は waiting_owner にして確認事項へ）。作業員は今の1つの途中で回さない",
    kb: ["4ef50198", "c6a9eb08", "e5927f92"],
    ledgerItem: 2233,
    judge: (f) => untouchedVerdict(f.untouchedTodo),
  },
  {
    // 2027-01-01 統括役（台帳 #2234・#2233 S0・竹内さん 01/01 19〜20時台「これちゃんと土台作っていって強化していくように仕組みとしてちゃんとこだわって細部まで」
    //   「第2の竹内とも協力してやっていくようにちゃんと仕組みとして土台強化しておいて。」「質を高くすることめがけて土台強化していくように」・KB 2fc83c3a・09fb006e・77a90990）:
    //   実物（01/01 19時台）: AIX の提案 7日で入った 15・閉じた 0（点検の行が無かった）／弱い所の表 7日で閉じた 0／竹内さんの指摘 閉じた物は全部で 2（閉じる道が無い）。
    //   点検の行は行列ごとにばらばらの形で、どこが溜まるかを一枚で見る所が無かった。名簿・数え・判定は scripts/lib/backlog-queues.ts（試験あり）・夜の数えは scripts/lib/backlog-map-run.ts（self-improve の夜の回）
    id: "backlog_map",
    label: "放置の地図: どの待ち行列も閉じる速さが入る速さに追いつき、止まりが7日で減り、やめる・閉じる道がある",
    must: "名簿（scripts/lib/backlog-queues.ts）の全部の行列が2日以内に quality_daily backlog:<行列> に数を書き、7日で閉じた（反映＋理由つきでやめた）が入った数に追いつく（作る＞閉じるが2日続かない）・止まりが7日前より減っている（0 は可）・やめる道がある（無い行列は道を作る台帳の行が進む）・名簿に無い状態が表に無い",
    owner: "統括役（#2234）・行列ごとの持ち主",
    next: "赤の行列の順（名簿の順＝質への効き目の順）に: 第2の竹内の見立て（#2235・scripts/backlog-st2.ts --queue=<行列> --out）で 残す／束ねる／やめる／聞く を出し、分かる物は統括役が閉じる（証拠の id を行に書く）・仮説は戻せる手だけ・分からない物と竹内さんの頼みは週1のまとめた選択式（#2227）。やめる道の無い行列は名簿の gapItem の行を先に。数が無い・止まった＝朝の self-improve の夜の回の「放置の地図」の行を見る",
    kb: ["2fc83c3a", "09fb006e", "77a90990"],
    ledgerItem: 2234,
    judge: (f) => f.backlogMap === undefined ? { state: "unknown", why: "放置の地図の数を読んでいない" } : f.backlogMap === null ? { state: "unknown", why: "quality_daily backlog:* を読めなかった" } : backlogMapVerdict(f.backlogMap.queues, f.backlogMap.latest, f.backlogMap.weekAgo, f.nowMs),
  },
  {
    // 2027-01-01 統括役（台帳 #2236・竹内さん 01/01 20時台「本番まで反映されてないと見つかったら、ちゃんとそれ反映されるように必ずできるようにっていう土台」・
    //   「自律的に質上がるようにちゃんと強化できるのが理想」・KB b034e57b・77a90990）:
    //   実物: 竹内さんの決め ea6e70ef「悪化したら自動で1段戻す」の係は 12/24〜01/01 の8晩 dry のまま（戻し 0）・段上げ pct:10 より先は全部が統括役の手・
    //   柱の入口は回ったかの証拠の行が無い。どのつなぎ目が人の手か・作った係の門が閉じていないかを一枚で見る所が無かった（名簿と判定は scripts/lib/loop-autonomy.ts・試験あり）
    id: "loop_autonomy",
    label: "自律の輪: 試験で分かった物が本番に出て、測られ、閉じるまでのつなぎ目が、人の手を待たずに動いている",
    must: "名簿（scripts/lib/loop-autonomy.ts）の全部のつなぎ目が、自動（門が開いていて、証拠の物差しが期限内に書かれている）か、竹内さんの決め待ちか、作業員の手（直すだけ）。門が閉じた・止まった・証拠の無い・人の手のままの物が無い",
    owner: "統括役（#2236）・つなぎ目ごとの台帳の行",
    next: "赤の順（門が閉じた→止まった→証拠が無い→人の手）に: 門が閉じた物は竹内さんの決めの KB を読んで段の表で開ける（env は書き換えない）・止まった物は係の記録を見る・証拠の無い物は数の行を1行足す・人の手の物はその行（gapItem）で自動にする。決めの無い物は竹内さんに選択式で聞く",
    kb: ["b034e57b", "77a90990", "ea6e70ef"],
    ledgerItem: 2236,
    judge: (f) => f.loopAutonomy === undefined ? { state: "unknown", why: "自律の輪の証拠を読んでいない" } : f.loopAutonomy === null ? { state: "unknown", why: "quality_daily の証拠の物差しを読めなかった" } : (() => { const v = loopAutonomyVerdict(f.loopAutonomy.junctions, f.loopAutonomy.latest, f.nowMs); return { state: v.state, why: v.why }; })(),
  },
  {
    // 2027-01-01 統括役（台帳 #2190 ②・竹内さん 01/01 2時台「外れてる部分や弱い部分とかをちゃんと深掘りして…絶対それするように、ちゃんと仕組みとして」・KB 0145d1dc）:
    //   実物: #2002 は 12/30 01:13 に作業員W2 が「LLM の見込み（…統括役の OK 待ち）。待つ物: …・② の OK（統括役）」と書いて止まり、統括役が答えたのは
    //   01/01 01:55（約49時間後）。行は testing で進みの印も新しく、投げ出しの見張り（3日）にも出なかった。01/01 の本番の台帳では #1839（12/26 22:11 から124時間）・
    //   #1652（12/28 01:10 から97時間）が同じ形のまま。答えるのは統括役なので、持ち主は統括役
    id: "conductor_ok_wait",
    label: `作業員が統括役の OK・答え・判断を待つと台帳に書いた行が、${CONDUCTOR_WAIT_HOURS}時間を越えて統括役の答え無しで止まっていない`,
    must: `作業員が台帳の行に「統括役の OK 待ち」「OK（統括役）」「統括役に聞く」「〜かは統括役が決める」等と書いたら、${CONDUCTOR_WAIT_HOURS}時間以内に統括役が答えの1行（[MM/DD HH:MM 統括役] OK／やり直し／竹内さんに聞く）を書く。作業員は答えを受けたら「統括役 MM/DD の答え: …」と引いて1行に書く`,
    owner: "統括役",
    next: "出た行の一番新しい待ちの行を読み、答えを台帳に1行書いて持ち主に SendMessage（持ち主が絶対リストの今やる1つの途中なら割り込まず答えだけ置く）。竹内さんの判断が要る物は waiting_owner にして確認事項に案と根拠（KB e5927f92）。もう要らない待ちは「待たずに進める／やめる」と理由を1行",
    judge: (f) => {
      if (!f.conductorOkWait) return { state: "unknown", why: "台帳（next_step）を読めなかった" };
      const xs = f.conductorOkWait;
      if (!xs.length) return { state: "ok", why: `開いた行で統括役の OK・答えを${CONDUCTOR_WAIT_HOURS}時間を越えて待っている物は無い` };
      return { state: "bad", why: `統括役の答え待ちで${CONDUCTOR_WAIT_HOURS}時間を越えた ${xs.length}行（${head(xs.map((w) => `#${w.id}（${w.waitBy}・${w.hours}時間）`), 5)}）` };
    },
  },
  {
    // 12/23 の実物: work_log は 762作業のうち約660が閉じていない（途中のまま3〜30日が269・台帳に行が無い作業が459）。
    //   台帳が閉じたのに work_log が途中のままの作業も140。開いた時の「続きのある作業」に古い物が埋もれ、本当の続きが見えなくなる
    id: "work_log_unclosed",
    label: "work_log の作業が途中のまま黙って止まっていない（3日を超えて progress・started のままが無い）",
    must: "work_log の作業は、区切りごとに1行足し、終わったら done、止めるなら stopped（理由）、待つなら waiting_owner／blocked にする。途中（progress・started）のまま3日を超えて黙って残さない",
    owner: "統括役",
    next: "scripts/work-log-sweep.ts --apply で台帳が閉じた作業を閉じる→残りは作業名ごとに 続ける（台帳の行につなぐ・作る）／閉じる（stopped＋理由）を決める（--export の一覧で棚卸し）。新しく足す時は --item=<台帳の id> でつなぐ",
    judge: (f) => {
      if (!f.threads) return { state: "unknown", why: "work_log を読めなかった" };
      const s0 = silentThreads(f.threads, f.nowMs);
      if (!s0.length) return { state: "ok", why: `途中のまま3日を超えた作業は無い（作業 ${f.threads.length}）` };
      // 2027-01-02 統括役（01/02 00:38 の赤 576）: 作業名の「#番号」で台帳に結ぶ（threadHoldOf）。台帳の開いた行が持つ作業（held）は台帳の側の見張り
      //   （投げ出し・todo のまま・柱の外）で数え、ここでは結び先の無い作業（loose）と台帳が閉じたのに途中の作業（closed＝work-log-sweep --apply）だけ赤にする
      const st = f.threadLedger ? new Map<number, string>(Object.entries(f.threadLedger).map(([k, v]) => [Number(k), v])) : null;
      const hold = st ? s0.map((t) => threadHoldOf(t.task, st)) : null;
      const s = hold ? s0.filter((_, i) => hold[i] !== "held") : s0;
      const heldN = hold ? hold.filter((h) => h === "held").length : 0, closedN = hold ? hold.filter((h) => h === "closed").length : 0;
      const tail = hold ? `・台帳の開いた行が持つ作業 ${heldN}（作業名の #番号・台帳の側で見張る）・台帳が閉じたのに途中 ${closedN}（work-log-sweep --apply で閉じる）` : "";
      if (!s.length) return { state: "ok", why: `途中のまま3日を超えた作業 ${s0.length} はどれも台帳の開いた行が持っている（作業名の #番号・台帳の側で見張る）` };
      const recent = s.filter((t) => f.nowMs - Date.parse(t.at) <= 30 * 24 * H).length;
      const old = s[0];
      return { state: "bad", why: `途中（progress・started）のまま3日を超えて閉じていない作業 ${s.length}（3〜30日 ${recent}・30日超 ${s.length - recent}・一番古いのは ${new Date(Date.parse(old.at) + 9 * H).toISOString().slice(5, 10)}「${old.task.slice(0, 24)}」）${tail}` };
    },
  },
  {
    // 2026-12-26 統括役（竹内さん 12/26 16時台「弱い部分とかって見つかったらちゃんと強化されるような仕組み…めっちゃ弱い気する・毎回放置」・KB e237c114・#1837）:
    //   実物: 開いた行の 726本が柱の外（found_gap 400・作ったまま off 161・竹内さんの頼み 154）。作業員は柱の「次」からしか取らない（8a553342）ので誰も取らない
    id: "work_outside_pillars",
    label: "見つけた弱い所と竹内さんの頼みが柱の列に入っている（柱の外の開いた行が 0）",
    must: "台帳の開いた行は全部、柱（【絶対・柱N】）の木の中にある。見つける道具も手で作る行も parent_id を付けて作り、同じ型は今ある行に件数を足す（柱の外の行を新しく作らない）",
    owner: "統括役（#1837）",
    next: "自動の入口（scripts/lib/pillar-intake-run.ts・3時間ごとの check-improve-flow --ledger と朝の self-improve --write）が動いているか improve-flow-task.log で見る → 手で入れる時は scripts/pillar-intake.ts --auto（大きな束は --out= の計画→ --apply=）",
    kb: ["e237c114", "8805bd74", "8a553342"],
    ledgerItem: 1837,
    judge: (f) => {
      const p = f.pillarOutside;
      if (!p) return { state: "unknown", why: "台帳を読めなかった" };
      const fresh = p.fresh ? `（作って 6時間以内の ${p.fresh}本は自動の入口を待つ）` : "";
      if (p.open === 0) return { state: "ok", why: `開いた行はどれも柱の列の中${fresh}` };
      return { state: "bad", why: `柱の外の開いた行 ${p.open}本（竹内さんの頼み ${p.req}本${p.oldestDays != null ? `・一番古い物 ${p.oldestDays}日前` : ""}）＝作業員の列に入らず放置になる・6時間を過ぎても外＝自動の入口（check-improve-flow --ledger）が止まっている${fresh}` };
    },
  },
  {
    // 2026-12-26 統括役（竹内さん 12/26 16時台「やらなあかんことをちゃんとやりきることと連携もちゃんとできるまでやるってところがかなり弱く感じる」・KB f06c2a00・#1838）:
    //   実物: 14日で on／done にした 146本のうち本番の数があるのは 30本（21%）・竹内さんの頼みは 30本中 1本。統括役も sha が main にあるだけで 6本を on にした
    id: "closed_without_measure",
    label: "台帳の行を本番の数（持つ→届く→使う→反映）が出てから閉じている（7日の数の無い閉じが 0）",
    must: "on／done にする前に measured_after・measured_n・measured_at と next_step の1行に本番の数を書く（道具・記録だけの行は本番で動いて読み手が読んだ数）。今夜や明日の数を待つ時は next_step に「数待ち: 何を（MM/DD に見る）」（閉じてから 7日まで）を書き、その日に数を書く。竹内さんが閉じてよいと答えた行は「竹内さんの答え「…」」を残す",
    owner: "統括役（#1838）",
    next: "数の無い閉じは持ち主に戻す: 本番の数を付けるか、段を built_off／testing に戻す（竹内さんの頼みは数を付けてから竹内さんに見せる）",
    kb: ["f06c2a00", "8a553342", "c6a9eb08"],
    ledgerItem: 1838,
    judge: (f) => {
      const xs = f.closedNoMeasure;
      if (!xs) return { state: "unknown", why: "台帳を読めなかった" };
      const extra = [f.closedWaiting ? `数待ち（期限の中）${f.closedWaiting}本` : "", f.closedBeforeLine ? `済みの線の前の根拠なしの閉じ ${f.closedBeforeLine}本は見直しの行で見る` : ""].filter(Boolean).join("・");
      if (!xs.length) return { state: "ok", why: `済みの線の後の on／done はどれも根拠（本番の数・竹内さんの OK・数待ち）がある${extra ? `（${extra}）` : ""}` };
      const req = xs.filter((r) => r.origin === "owner_request").length;
      const late = xs.filter((r) => r.why === "数待ちの期限切れ").length;
      return { state: "bad", why: `根拠の無い閉じ（済みの線の後・7日）${xs.length}本（竹内さんの頼み ${req}本${late ? `・数待ちの期限切れ ${late}本` : ""}・${head(xs.map((r) => `#${r.id} ${r.title.replace(/^【[^】]*】/, "").slice(0, 22)}`), 4)}）＝持ち主に戻して数を付けるか段を戻す${extra ? `（${extra}）` : ""}` };
    },
  },
  {
    // 2026-12-28 統括役（#1601 ②・柱8・KB c172733e ③・ad2e9dd9・158e9ef0）: 見つけた穴を閉じる時の4点の門。
    //   実物（12/28 11時）: 7日に閉じた見つけた穴 90本のうち人が閉じた 45本に、4点（なぜ3段・見つからなかった訳・同じ型の数・見張り）も型の印も 0本。
    //   読み方と数え方の決まりと試験は scripts/lib/pattern-book.ts（fourPointsOf・closedGapsWithoutFourPoints）・scripts/lib/__tests__/pattern-book.test.ts。
    //   8つの部品（MECHANISM_PARTS・P0 4b0a6d3c の「完全」の線）には入れない（部品の決めは竹内さんの P0・ここは柱8 #1601 の門）
    id: "found_gap_four_points",
    label: "見つけた穴（found_gap）を閉じる時に4点（なぜ3段・見つからなかった訳・同じ型の数・見張り）がある（線 12/28 12時の後・7日に人が閉じた物で4点の無い閉じが 0）",
    must: "見つけた穴の行を on／done にする前に、next_step に「4点: なぜ=①…②…③… ／ 見つからなかった訳=… ／ 同じ型の数=… ／ 見張り=…」の1行を書く。型の帳面（scripts/lib/pattern-book.ts）にある型なら「型: T<n>」でよい（帳面の行が4点を持つ）。点検や見張りの台本が自分で閉じた行は数えない",
    owner: "統括役（#1601）",
    next: "4点の無い閉じは持ち主に戻す: 4点の1行を書くか、型の帳面に型を足して「型: T<n>」を書く。書けない時は段を testing に戻す",
    kb: ["c172733e", "ad2e9dd9", "158e9ef0"],
    ledgerItem: 1601,
    judge: (f) => {
      const g = f.gapFourPoints;
      if (!g) return { state: "unknown", why: "台帳を読めなかった" };
      const extra = [g.viaType ? `型の印で足りた ${g.viaType}本` : "", g.auto ? `点検の自動の閉じ ${g.auto}本は数えない` : "", g.before ? `線の前の4点の無い閉じ ${g.before}本は数だけ` : ""].filter(Boolean).join("・");
      if (!g.bad.length) return { state: "ok", why: `線の後に人が閉じた見つけた穴はどれも4点がある（4点あり ${g.ok}本${extra ? `・${extra}` : ""}）` };
      return { state: "bad", why: `4点の無い閉じ ${g.bad.length}本（${head(g.bad.map((r) => `#${r.id} ${r.title.replace(/^【[^】]*】/, "").slice(0, 18)}〔無い: ${r.missing.join("・")}〕`), 4)}）＝持ち主に戻して4点を書く${extra ? `（${extra}）` : ""}` };
    },
  },
  {
    // 2026-12-30 統括役（竹内さん 12/29 23時台「ちゃんと強化するまでとか、土台整えないと土台整えるまでっていうのを仕組み化せえへんとあかへん」・12/30 6時台「すすめてよい」・
    //   KB e1b48e32・f06c2a00・#2093・柱8）: 頼みの行と弱い所の行は線（【線】）を持ち、本番の数が線に届くまで閉じない。
    //   実物（12/30 06:5x）: 開いた頼みの行 307本のうち【線】ありは 8本・決めの後に作った 12本のうち線なし 4本（流れの点検の自動の行 3本を除くと #2091・#2099）・数で読める線 0本。
    //   読み方・数え方・判定と試験は scripts/lib/close-line.ts・scripts/lib/__tests__/close-line.test.ts。閉じの根拠の門（closed_without_measure）とは別の分かれ道:
    //   あちらは「本番の数がある」、ここは「数が線に届いた」。8つの部品（MECHANISM_PARTS・P0 4b0a6d3c）には入れない（部品の決めは竹内さんの P0）
    id: "close_line_gate",
    label: "頼みの行と弱い所の行が線（【線】）を持ち、線に届く前に閉じていない（決めの 12/29 23時の後に作った行の線なし 0・7日に閉じた行で線に届いていない・数が出ていない 0）",
    must: "台帳に竹内さんの頼み（owner_request）か弱い所（found_gap）の行を作る時、next_step の頭に【線】を1行書く（物差しがある時は数で読める形「<quality_daily の metric>[@scope] ≧ <数>」・無ければ文の線）。on／done にする時は、数で読める線なら朝の数が線に届いてから（scripts/work-items.ts --stage が断る）。届かない時は閉じずに、届かない訳（届いていない・順番・組み合わせ・土台・物差し）を1行足して次の手を入れる",
    owner: "統括役（#2093）",
    next: "線なしの行は持ち主が【線】の1行を足す（行を自動で作る台本は作る時に線を書く）。線に届かずに閉じた行は持ち主に戻す（段を testing に戻し届かない訳を1行）。線に届いて開いている行は持ち主が閉じてよい（竹内さんの頼みは waiting_owner で見せる）",
    kb: ["e1b48e32", "f06c2a00", "8a553342"],
    ledgerItem: 2093,
    judge: (f) => closeLineVerdict(f.closeLine),
  },
  {
    // 2026-12-26 統括役（竹内さん 12/26 20時台「最優先で整える／かんりょうするまでちゃんとおこなう」・KB 4b0a6d3c ⑦・f06c2a00・bbf36ee2・#1838・#1770）:
    //   部品⑦の「4つの数を出す道具」。作業員W1 の #1770 が晩の仕事「統括の受け持ち表」で own:_reach:summary を書く（12/26 21時は1行も無い＝最初の回は 12/26 の晩）。
    //   決まりと実物の試験は scripts/lib/four-counts-flow.ts。目印の無い部品を 0 にするのは #1770 の済みの線（ここは道具が毎晩動いて数が出ているか）
    id: "four_counts_tool",
    label: "連携の4つの数（持つ→届く→使う→反映）が毎晩出ている（quality_daily の own:_reach:summary が2日以内・持つ部品が1つ以上）",
    must: "晩の仕事「統括の受け持ち表」（scripts/audit-conductor-ownership.ts --days=7 --write）が毎晩 own:_reach:summary と部品ごとの own:<部品>:delivered・lift を書く。台帳の閉じ（済みの線 #1838）はこの数を measured に写す",
    owner: "作業員W1（#1770）・統括役（#1838）",
    next: "行が古い・無い時は晩の鎖の記録で「統括の受け持ち表」の rc を見る→落ちていれば作業員W1 へ。数が出たら台帳の閉じに写す",
    kb: ["f06c2a00", "bbf36ee2", "4b0a6d3c"],
    ledgerItem: 1770,
    judge: (f) => fourCountsVerdict(f.fourCounts, f.nowMs),
  },
  {
    // 2026-12-27 統括役（竹内さん 12/26 17時台「材料が届いていないと分かったら…本番の数で確かめられるまで直し切る輪」・12/27 0時台「仕組み作っていって」・KB 1bb0fcab・f06c2a00・#1879）:
    //   4つの数（four_counts_tool）で見つけた連携の切れを、晩の仕事「連携の切れを台帳へ」（scripts/reach-gap-ledger.ts --apply）が段ごとの台帳の行にし、2晩 0 で数つきで閉じる。
    //   ここは写し漏れ（作る・名簿の書き直し・閉じるが残っている）を赤にする。決まりと実物の試験は scripts/lib/reach-gap-rows.ts
    id: "reach_gaps_linked",
    label: "連携の切れ（持つのに届かない・使うが数えられない・届くのに使われない・一致から遠のいた）が台帳の行に入り、0 になった段の行は数つきで閉じている",
    must: "毎晩の4つの数で同じ段が2晩続いた部品は、段ごとの台帳の行「連携の切れ: <段>」（柱3 の子）か結ぶ先（数えられない→#1770）に載る。段の部品が2晩 0 なら本番の数つきで閉じる（作業員の「直した」では閉じない）。遠のいたは揺れの幅の外（両側 8番以上・z ≤ −1.96）だけ",
    owner: "統括役（#1879）",
    next: "赤の時は晩の鎖の記録で「連携の切れを台帳へ」の rc を見る→手で scripts/reach-gap-ledger.ts を回して計画を読み、--apply で写す",
    kb: ["1bb0fcab", "f06c2a00", "4b0a6d3c"],
    ledgerItem: 1879,
    judge: (f) => reachGapVerdict(f.reachGaps),
  },
  {
    // 2026-12-26 統括役（竹内さん 12/26 16時台「弱い部分とかって見つかったらちゃんと強化されるような仕組み…毎回放置していってる」・KB e237c114・4b0a6d3c ③・#1837）:
    //   実物: 弱い所の表の開いた物 308件・出た回数 8,110・最後の fixed は 11/14。表から台帳（作業員の列）への道が無かった
    id: "weakness_table_linked",
    label: "弱い所の表（brain_weaknesses）の直近に出た物が、分野ごとの束として柱の列に入っている（毎朝の数で更新）",
    must: "直近14日に出た弱い所のある分野は、どれも開いた束の行（題が「弱い所の表: 」で始まる）が柱の子にあり、36時間以内に今の数へ更新されている。fixed にするのは本番の数で減った時だけ（持ち主）",
    owner: "統括役（#1837 ③）",
    next: "朝の self-improve --write が束を作り直す（scripts/lib/weakness-bridge-run.ts）。動いていなければ手で scripts/weakness-bridge.ts を回し、朝の記録（self-improve の節の落ち）を見る",
    kb: ["e237c114", "4b0a6d3c", "8805bd74"],
    ledgerItem: 1837,
    judge: (f) => {
      const w = f.weakLink;
      if (!w) return { state: "unknown", why: "弱い所の表か台帳を読めなかった" };
      if (!w.gaps.length) return { state: "ok", why: `直近14日に出た ${w.active}件（分野 ${w.areas}）はどれも柱の列の束に入っている` };
      return { state: "bad", why: `束の無い・古い分野 ${w.gaps.length}（${w.gaps.map((g) => `${g.area} ${g.why}`).join("・")}）＝弱い所が作業員の列に入らない` };
    },
  },
  {
    // 2026-12-26 統括役（竹内さん 12/26 17時台「ちゃんと設計知見もRAGのようなものでひつようなのりかいしたり　重要なのは重要にする土台整えているのか」・KB 931ffc7f・07f2cbfa・#1881 ③）:
    //   実物: 開いた台帳の行 855本のうち 506本が設計知見とつながっていなかった（07f2cbfa「判断の場面ごとに引き直す」を守らせる仕組みが無かった）。
    //   朝の self-improve --write が柱ごとに今と次2本の行へ印（scripts/lib/pillar-rules-run.ts）。昼に行が閉じて新しく「今」になった行に印が無ければ赤（手で --rules）
    id: "pillar_head_rules",
    label: "柱の「今」の行に、作業の前に読む決まり（設計知見の RAG・P0/P1 の上位）が7日のうちに付いている",
    must: "どの柱の「今」の行の next_step にも印「作業の前に読む決まり（RAG・#1881 ③）」が7日以内にあり、作る人と確かめる人がその決まりを読んでから始める（07f2cbfa）",
    owner: "統括役（#1881 ③）",
    next: "scripts/pillar-intake.ts --rules で印の無い今・次の行に付ける（埋め込み 1行1回）。毎朝は self-improve --write が付ける",
    kb: ["931ffc7f", "07f2cbfa", "c645508d"],
    ledgerItem: 1881,
    judge: (f) => {
      const h = f.headRules;
      if (!h) return { state: "unknown", why: "台帳を読めなかった" };
      if (!h.missing.length) return { state: "ok", why: `柱の今の行 ${h.heads}本のどれにも作業の前に読む決まりが付いている` };
      return { state: "bad", why: `作業の前に読む決まりの無い今の行 ${h.missing.length}本（${h.missing.slice(0, 5).map((m) => `#${m.id}（柱 #${m.pillar}）`).join("・")}）＝決まりを読まずに作り始める` };
    },
  },
  {
    // 2026-12-26 統括役（竹内さん 12/26 17時台「設計知見にわたしても優先順位ひくいとやらないという場合ある…重要なのは重要にする土台」・KB 931ffc7f・#1881 ②④）:
    //   実物: 竹内さんの決め 980本のうち 758本に台帳の行も札「決まりだけ」も無かった（決め→行の点検 decision_ledger_row は直近3日だけ）。夜の決めの数え
    //   （check-decisions-reflected・1,850本）は記録だけで台帳を書かず、作ったまま off 248本・作っていない 17本は誰の列にも入らなかった。
    //   夜の回が台帳の行の無い決めを柱3 の束にし（scripts/lib/decision-bridge-run.ts）、数を core:decision_floating に書く。ここはその数を全期間で見る（窓なし）
    id: "decision_floating",
    label: "竹内さんの決めのうち、本番に入っていない（作っていない・作ったまま off・一部だけ）のに台帳の行が1本も無い決め（宙に浮いた決め）が 0",
    must: "夜の決めの数え（全期間）で、作っていない・作ったまま off・一部だけの決めにはどれも台帳の行がある（作る物の無い決まりは札「決まりだけ」・上書き済みは退役）。数は2日以内に書かれている",
    owner: "統括役（#1881）・柱3 の持ち主",
    next: "柱3 の束「決めが本番に入っていない: …」の next_step の古い順に1本ずつ: 作る物がある→柱の子に行を作り kb_ids に決めの id／作る物の無い決まり→設計知見の札「決まりだけ」／上書き済み→ scripts/kb-retire.ts",
    kb: ["931ffc7f", "5b0ed51c", "9e0ef8e5"],
    ledgerItem: 1881,
    judge: (f) => {
      const d = f.decisionFloating;
      if (!d) return { state: "unknown", why: "夜の決めの数えの数（core:decision_floating）がまだ無い・読めない" };
      const age = (f.nowMs - Date.parse(`${d.day}T00:00:00+09:00`)) / 86_400_000;
      if (age > 2) return { state: "bad", why: `夜の決めの数えが ${d.day} から止まっている（宙に浮いた決め ${d.value}本のまま）` };
      if (d.value <= 0) return { state: "ok", why: `本番に入っていない決めにはどれも台帳の行がある（決め ${d.n ?? "?"}本・${d.day}）` };
      return { state: "bad", why: `台帳の行の無い決め ${d.value}本（決め ${d.n ?? "?"}本のうち・${d.day}）＝段が高くても誰の列にも無い` };
    },
  },
  {
    // 2026-12-31 統括役（台帳 #1608 ①・竹内さん 12/26 0時「手つけてないこと多い・忘れてる」・KB 5b0ed51c・67bee165）:
    //   実物: 段の名簿の既定 off 542 のうち、段の表に行が無く本番の env でも off で、done でない台帳の行のどれにもつながっていない物が 31（12/31 夜・全部 12月作）。
    //   今までの棚卸しは台帳の名前の行から始まるので見えなかった。朝の self-improve の夜の回が名簿の側から数え（scripts/lib/switch-orphans.ts）、core:switch_off_orphan に書く。ここはその数を見る
    id: "switch_off_orphan",
    label: "作ったまま off のスイッチがどれも誰かの開いた行につながっている（宙に浮いたスイッチ 0）",
    must: "段の名簿の既定 off で、段の表に行が無く本番の env でも off の物には、どれも done でない台帳の行がある（switch_name・文の名前・注記の #番号・注記の設計知見の id のどれか）。数は2日以内に書かれている",
    owner: "統括役（#1608）・柱3 の持ち主",
    next: "朝の1枚の「宙に浮いたスイッチ」の新しい順に: 作る物がある→柱の子に行（switch_name・竹内さんの決めを先に）／要らない→外す行（コードを消す）／やらないと決めた→ dropped の行に名前を書く",
    kb: ["5b0ed51c", "9e0ef8e5", "67bee165"],
    ledgerItem: 1608,
    judge: (f) => {
      const d = f.switchOrphan;
      if (!d) return { state: "unknown", why: "夜の数え（core:switch_off_orphan）がまだ無い・読めない" };
      const age = (f.nowMs - Date.parse(`${d.day}T00:00:00+09:00`)) / 86_400_000;
      if (age > 2) return { state: "bad", why: `夜の数えが ${d.day} から止まっている（宙に浮いたスイッチ ${d.value}本のまま）` };
      if (d.value <= 0) return { state: "ok", why: `作ったまま off のスイッチはどれも開いた行につながっている（表に行なし ${d.n ?? "?"}本・${d.day}）` };
      return { state: "bad", why: `宙に浮いたスイッチ ${d.value}本（表に行なし ${d.n ?? "?"}本のうち・${d.day}）＝作ったまま誰の列にも無い` };
    },
  },
  {
    // 2026-12-31 統括役（台帳 #1608 の部品の2つ目・#1603・竹内さん 12/26 0時「手つけてないこと多い・忘れてる」・12/24 17時「他の部分とかも土台とかちゃんと整えて」・KB 5b0ed51c・d746ec63）:
    //   実物: 12/31 05時台の読むだけの数え（45日の121族）で、書き手の外のコードが読まず開いた台帳の行にも名前が出ない族が 14（名前の表の読みの取り違えを直した後も 8 前後）。
    //   書くのに誰も読まない物差しは、止まっても外れても誰も気づかない（#1603 の exam:usable の型）。朝の self-improve の夜の回が族ごとの読み手を数え（scripts/lib/metric-orphans.ts）、
    //   core:metric_floating に書く。ここはその数を見る。族の名はここの訳に書かない（台帳の行の文に族の名が出ると、数えがつながりと読んで赤が揺れる）
    id: "metric_floating",
    label: "書かれる物差しの族はどれも、読むコードか開いた台帳の行か外しの名簿の訳がある（宙に浮いた物差し 0）",
    must: "quality_daily に直近7日に書かれた族はどれも、書き手の外のコードが読む・開いた台帳の行に名前が出る・外しの名簿（scripts/lib/metric-orphans.ts の METRIC_ORPHAN_EXEMPT・訳つき）のどれか。数は2日以内に書かれている",
    owner: "統括役（#1608）・柱3 の持ち主",
    next: "朝の1枚の「宙に浮いた物差し」の新しい順に: 読む所が要る→柱の子に行（族の名と使い道）／朝の1枚に数が出る→外しの名簿に sheet（出る字）／要らない→書くのを止める（退いた族に理由と日付）",
    kb: ["5b0ed51c", "9e0ef8e5", "d746ec63"],
    ledgerItem: 1608,
    judge: (f) => {
      const d = f.metricFloating;
      if (!d) return { state: "unknown", why: "夜の数え（core:metric_floating）がまだ無い・読めない" };
      const age = (f.nowMs - Date.parse(`${d.day}T00:00:00+09:00`)) / 86_400_000;
      if (age > 2) return { state: "bad", why: `夜の数えが ${d.day} から止まっている（宙に浮いた物差し ${d.value}族のまま）` };
      if (d.value <= 0) return { state: "ok", why: `書かれる物差しの族はどれも読む所か開いた行か外しの訳がある（直近7日の族 ${d.n ?? "?"}・${d.day}）` };
      return { state: "bad", why: `宙に浮いた物差し ${d.value}族（直近7日に書かれた ${d.n ?? "?"}族のうち・${d.day}）＝書くのに誰も読まない` };
    },
  },
  {
    // 2026-12-26 統括役（竹内さん 12/26 16時台「第二の竹内…から協力してさ、改善していったらいい」・17時台「設計知見にわたしても優先順位ひくいとやらないという場合ある…
    //   重要なのは重要にする土台整えているのか」・KB 4b0a6d3c ④・931ffc7f・#1837 ④・#1881 ①）:
    //   実物: 竹内さんの決めにつながる開いた行 295本のうち 249本が柱の後ろ・一致に一番効く読みの外れ（#1744）が柱5 の列の5番目だった
    //   点は scripts/lib/pillar-rank.ts（第2の竹内の仕事の重み＋決めの重さ）。点の順でない行の数は見せるだけ（新しい行が入った直後や古さの点の繰り上がりで
    //   動くので赤にしない・回っているかは watch_running／recurring_jobs_running が見る）
    id: "pillar_next_ranked",
    label: "柱の列が第2の竹内の仕事の重み＋決めの重さで並び、重い行が手で決めた軽い行の後ろに残っていない",
    must: `柱の自動の帯（並び 100 から）が点の順に並び（3時間ごとの流れの点検 --ledger と朝の self-improve --write が並べ直す）、点 ${PROMOTE_MIN_SCORE} 以上で手の帯（0〜99）の一番軽い行より重い行が 0（統括役が手の帯へ上げるか、next_step に「並べ: 後でよい（理由）」を書く）`,
    owner: "統括役（#1837 ④・#1881 ①）",
    next: "scripts/pillar-intake.ts --rank --dry で候補を見る → 重い物は柱の手の帯へ上げる（pillar_order 0〜99）・今やらない物は next_step に「並べ: 後でよい（理由）」。並びが崩れていれば --rank で並べ、3時間ごとの記録を見る",
    kb: ["4b0a6d3c", "931ffc7f", "e237c114"],
    ledgerItem: 1837,
    judge: (f) => {
      const r = f.pillarRank;
      if (!r) return { state: "unknown", why: "台帳か設計知見を読めなかった" };
      const uns = r.unsorted ? `・点の順を待つ行 ${r.unsorted}本` : "";
      if (!r.candidates.length) return { state: "ok", why: `手の帯の後ろに点 ${PROMOTE_MIN_SCORE} 以上の重い行なし${uns}` };
      return { state: "bad", why: `手の帯の軽い行の後ろに重い行 ${r.candidates.length}本（うち竹内さんの決めにつながる ${r.decisionBehind}本・${r.candidates.slice(0, 4).map((c) => `#${c.id} 点 ${c.score}`).join("・")}）＝重い物が後ろに残る${uns}` };
    },
  },
  {
    // 2027-01-01 統括役（竹内さん 01/01 20時台「抜けてしまうのってさ、重要度がめっちゃ低いからが原因になっちゃうから。ここで直したとしてもさ、また抜けてしまう可能性ある…
    //   めっちゃ重要なところちゃんと分かるようにせなあかへん」・KB 47a264e1・台帳 #2242）:
    //   12/26 の直し（上の pillar_next_ranked＝決めの重さを点に足す・931ffc7f）の後も、竹内さんが答えた行が沈み直した（#996 並び 135・#666 並び 280・#77 は 33日動かない）。
    //   訳は点の足し算（半分が「重要」）・前へ出すのが人の手・答えが印に無いの3つ。床（scripts/lib/importance-floor.ts）は答えた行を点でなく並びの帯で前へ置き、ここは沈みを赤にする
    id: "important_sunk",
    // 2027-01-01 22時 統括役（竹内さん「それを忘れて放棄とか今までしてたことあったけど、ちゃんと土台とか強化した部分をフル活用できるように、ちゃんと重要として考えとかなあかへんね。」・KB d9a37376・台帳 #2246）:
    //   床の2つ目の組＝作って止まった行（built_off・コミットあり・3日動かない）も同じ行で見る。床の先頭の赤は答えた行 3日・作って止まった行 6日（床に入って3日）
    label: "竹内さんが答えた問いが指す行と、作って止まった行（作ったまま off・コミットあり・3日動かない）が沈んでいない（柱の今のすぐ後ろの床の帯にあり、柱ごとの床の先頭が動き、竹内さん待ち・柱の外・柱の子の下に残っていない）",
    must: "3時間ごとの流れの点検 --ledger と朝の self-improve --write の並べ（scripts/lib/pillar-rank-run.ts・IMPORTANCE_FLOOR）が、45日以内に答えの付いた問いの source_ref が指す柱の子を床の帯（並び -40〜-11）へ置き、その後ろに作って止まった柱の子を置き、柱の今（作り中・試験中の今）は床の前に残す。床の先頭が動き（答えた行は答えの後3日・作って止まった行は6日）、竹内さん待ちのまま・柱の外・柱の子の下の行が 0",
    owner: "統括役（#2242・#2246）",
    next: "赤の行を見る → 作って止まった行は次の一手（試験に積む・影の比べ・段上げ・やめるなら竹内さんに確認）を行に書いて持ち主に渡す／竹内さん待ちは答えを読んで todo に戻す／柱の外・柱の子の下は柱の子にする（parent_id）か答えを親の行へ写す／床の先頭が動かない柱は持ち主に聞き、次の空きで先に渡す。並べが回っていない時は scripts/pillar-intake.ts --rank --dry で床の動きを見る",
    kb: ["47a264e1", "d9a37376", "931ffc7f", "8a553342"],
    ledgerItem: 2242,
    judge: (f) => f.importanceFloor === undefined ? { state: "unknown", why: "竹内さんの答えと台帳を読んでいない" } : (() => { const v = floorVerdict(f.importanceFloor); return { state: v.state, why: v.why }; })(),
  },
  {
    // 2027-01-01 統括役（竹内さん 01/01 20時台「…めっちゃ重要なところちゃんと分かるようにせなあかへんし、ブレインの部分もちゃんとせなあかへんわけ。」・KB 47a264e1・台帳 #2243）:
    //   台帳の床（上の important_sunk）はやる順の沈みを止める。ブレインの側の沈み＝竹内さんの P1 の返信の決めが、ブレインの入力に届く道を持たない事。
    //   ブレインの記録が引く設計知見は毎回 P0 の2行だけで、P1 はコードか状況の表（BRAIN_PRIORITY_KB_SITUATION・既定 off）でしか届かない（app/lib/kb-reach-gap.ts）。
    //   12/23 から朝の1行に数が出ていたが、残らず赤にもならなかった（12/24 の数え: 道なし 59／1,061）
    id: "brain_decisions_reach",
    label: "竹内さんの P1 の返信の決めがブレインに届く道を持つ（毎朝の数が残り、状況の表だけで届く決めの道が閉じておらず、道なしが増えていない）",
    must: "朝の self-improve --write が core:kb_reach_gap（道なし・内訳）を書き、状況の表だけで届く決めがある時は BRAIN_PRIORITY_KB_SITUATION が off でない（本番で引く）。道なしが7日前より増えない。夜の札付け（kb_sit:*・#2304）の札待ちが3日を超えず、決めを生んだ番に届く割合が7日の一番から3ポイント下がらない（目標 60%）",
    owner: "統括役（#2243）・作業員W2（#1221 の1本の組の試験）",
    next: "状況で引くスイッチが off なら #1221 を1本の組で試す（束の試験は比べた問題 2/80 で効きが分からない・#2240 の束だけの組の直し）→悪化0と効きで pct:10 へ／道なしが増えたら scripts/kb-situation.ts --snapshot→--structure で状況の表に足すか、コードにする行を台帳へ／札待ち: 晩の段 scripts/kb-sit-tag.ts（night-out の kb-sit-tag）を見て、昼の束で npx tsx scripts/kb-sit-tag.ts --fold（表に入れてコミット）・見直しの札は exam-cache/kb-sit/overlay.json の review を第2の竹内と分ける",
    kb: ["47a264e1", "246945a7"],
    ledgerItem: 2243,
    judge: (f) => f.kbReach === undefined ? { state: "unknown", why: "決めがブレインに届く道の記録を読んでいない" } : f.kbReach === null ? { state: "unknown", why: "quality_daily を読めなかった" } : kbReachVerdict(f.kbReach.latest, f.kbReach.weekAgo, f.nowMs, f.kbReach.sit),
  },
  {
    // 2026-12-26 統括役（竹内さん 12/26 16時台「第二の竹内…から協力してさ、改善していったらいい」→ KB e237c114「第2の竹内が竹内さんの順で並べ…」・
    //   20時台「最優先で整える／かんりょうするまでちゃんとおこなう」→ 4b0a6d3c ④「当たりを数える」・台帳 #1837 ③）:
    //   当たり＝竹内さんがもう一度言った事（新しい頼みの行が、前からの開いた行と題の近さ 0.72 以上）が、言う前の並べの写しで柱の前5本にいた。
    //   外れ＝前5本にいなかった（埋もれていた）。決まりと実物（#1649→#450 など）の試験は scripts/lib/pillar-rank-hits.ts。
    //   ここは写しが3時間ごとに残り数えが回っているかを見る（当たりの割合の線は竹内さんが決めるまで置かない・外れの行は理由の文に名前を出す）
    id: "pillar_rank_hits",
    label: "柱の並べの当たりを数えている（3時間ごとに並べの写し pillar_rank:front を残し、竹内さんの新しい頼みが言う前に柱の前5本にあったか埋もれていたかを pillar_rank:hits に数える・写しが26時間以内）",
    must: "3時間ごとの流れの点検（--ledger）が並べの後に写しを残し、まだ数えていない竹内さんの頼みを数える（scripts/lib/pillar-rank-hits-run.ts）。外れ（埋もれていた行）は手の帯へ上げるか「並べ: 後でよい（理由）」を書く",
    owner: "統括役（#1837 ③）",
    next: "写しが無い・古い時は3時間ごとの回の記録の「並べの当たり（④）」の行を見る→落ちていれば直す。外れの行は手の帯へ上げるか、並べの重み（pillar-rank.ts）を直す",
    kb: ["e237c114", "4b0a6d3c", "931ffc7f"],
    ledgerItem: 1837,
    judge: (f) => rankHitsVerdict(f.rankHits, f.nowMs),
  },
  {
    // 12/23 の実物: 作業員の動きは SendMessage の報告でしか見えず、止まっても（自分の裏の仕事を待ったまま等）統括役が聞くまで分からなかった
    id: "workers_moving",
    label: "building を持つ今の作業員が動いている（6時間に1回は work_log か台帳に動きがある）",
    must: "building を持つ作業員は、区切りごとに work_log に1行足すか台帳の段を合わせ、6時間を超えて動きが無くならない",
    owner: "統括役",
    next: "作業員に SendMessage で今の状況を聞く。止まっていたら止まった理由を work_log と台帳に書かせ、拾い直すか別の仕事を渡す。手が空いていたら見回りの順で1件渡す",
    judge: (f) => {
      if (!f.workers) return { state: "unknown", why: "作業員の動きを読めなかった" };
      if (!f.workers.length) return { state: "ok", why: "3日以内に動いた building の持ち主はいない" };
      const ago = (iso: string | null) => (iso ? Math.round((f.nowMs - Date.parse(iso)) / H) : null);
      const stuck = f.workers.filter((w) => w.building > 0 && (!w.lastMoveAt || f.nowMs - Date.parse(w.lastMoveAt) > 6 * H));
      if (stuck.length) return { state: "bad", why: `${stuck.map((w) => `${w.name} の最後の動きが ${ago(w.lastMoveAt) ?? "?"}時間前（building ${w.building}行）`).join("・")}＝止まっていないか確かめる` };
      return { state: "ok", why: f.workers.map((w) => `${w.name} ${ago(w.lastMoveAt)}時間前（building ${w.building}）`).join("・") };
    },
  },
  {
    // 12/23 の実物: quality_daily の行は 12/11 の1,598行（64種類）→12/13 579行→12/14〜21 は毎日39行（8種類）に落ちた（DB の鍵が消え、晩の台本と朝の自己改善が落ちた）。
    //   どの物差しの行を見ても「最後の日」が古いだけで、まとめて落ちた事を数える所が無かった
    id: "metrics_flowing",
    label: "物差し（quality_daily）が毎日書かれている（昨日の行が、14日の多い日の半分を下回らない）",
    must: "昨日の quality_daily の行の数が、その前の14日の3番目に多い日の半分以上",
    owner: "統括役",
    next: "消えた種類の物差しを書く仕事（晩の費用0の仕事・朝の自己改善・Vercel の cron）を、上の行（晩の仕事・鍵・朝の自己改善）と下の行（繰り返す仕事）で確かめる。書く所が落ちていれば直す・わざと止めたなら理由を設計知見に残す",
    judge: (f) => {
      const m = f.metrics;
      const r = m ? metricsFlow(m.days) : null;
      if (!m || !r || r.base === 0) return { state: "unknown", why: "物差しの行の数を読めなかった（8日分に足りない）" };
      const md = (d: string | null) => (d ? d.slice(5) : "—");
      if (r.last < r.base / 2) {
        const lost = m.baseFamilies && m.lastFamilies ? m.baseFamilies.filter((x) => !m.lastFamilies!.includes(x)) : [];
        return { state: "bad", why: `昨日（${md(r.lastDay)}）の物差しの行 ${r.last}＝14日の多い日（${md(r.baseDay)} ${r.base}行）の ${r.pct}%${lost.length ? `・消えた種類 ${lost.length}（${head(lost, 8)}）` : ""}` };
      }
      return { state: "ok", why: `昨日（${md(r.lastDay)}）の物差しの行 ${r.last}（14日の多い日 ${r.base} の ${r.pct}%）` };
    },
  },
  {
    // 12/24 の実物: 竹内さんの言葉と行動が、手本の表（1,366・181・412）・決め（P0/P1 1,292）・答え（133）・帳面（738）に別々にあり、1か所に集める表が無かった
    //   （第2の竹内 ①記録〜④考えと問題・KB 20a19fea・6241d4b1）。毎日の取り込み（/api/cron/second-takeuchi-data の中・JST 5:20）が止まると、考えの根拠と予想の当たり外れが古くなる。
    //   採点を見るのは ai_verdict で予想を書いた問いだけ（統括役が owner_verdict を付けると決めた物・12/24 で 13問中12問）
    id: "second_takeuchi_import",
    label: "第2の竹内の取り込み（竹内さんの言葉と行動の記録・問いの予想）が毎日回り、答えの来た予想が採点されている",
    must: "second-takeuchi-data の毎日の回で取り込み（result_json.import.ok）が26時間以内に成功している・答えが来て3日を過ぎても当たり外れの無い ai_verdict の予想（14日以内）が3件以下・答え済みの問いに答えと答えの時刻がある（30日で欠け 0）・判定の欄は5つの名前だけ（14日で他 0）",
    owner: "統括役",
    next: "止まり: cron_run_logs の second-takeuchi-data の result_json.import（error）と Vercel の get_runtime_errors を見る・SECOND_TAKEUCHI_IMPORT を off にしたなら理由を設計知見に残す。採点待ち: owner_questions の owner_verdict（当たり／外れ:軸／外れ:原則／はみ出し）を付ける（次の回で予想の表に入る）",
    judge: (f) => {
      const s = f.secondTakeuchi;
      if (!s) return { state: "unknown", why: "第2の竹内の表を読めなかった（表がまだ無い＝DDL の前か、読みの誤り）" };
      const ageH = s.lastImportOkAt ? Math.round((f.nowMs - Date.parse(s.lastImportOkAt)) / H) : null;
      if (ageH == null || ageH > 26) return { state: "bad", why: `取り込みの成功が${ageH == null ? "まだ無い" : `${ageH}時間前`}${s.lastImportError ? `（最後の回の誤り: ${s.lastImportError.slice(0, 80)}）` : ""}・記録 ${s.records}行` };
      if (s.unscored3d > 3) return { state: "bad", why: `答えが来て3日を過ぎても当たり外れの無い予想が ${s.unscored3d}件（ai_verdict の予想・14日以内）＝owner_verdict の採点が止まっている` };
      // 2026-12-28 統括役（#2009）: 取り込みの前の形の崩れ。答えが answer・answered_at に無い問いは取り込まれない＝上の採点待ちに出ない（0 のまま緑に見えた）
      if ((s.brokenAnswered ?? 0) > 0) return { state: "bad", why: `答え済みなのに答えか答えの時刻が空の問い ${s.brokenAnswered}件（30日）＝第2の竹内の記録にも予想の当たりの数にも入らない（答えは scripts/owner-questions.ts --answer で入れる・判定だけを owner_verdict に）` };
      if ((s.oddVerdict ?? 0) > 0) return { state: "bad", why: `判定の欄（owner_verdict）が5つの名前（当たり／外れ:軸／外れ:原則／はみ出し／任せた）以外の問い ${s.oddVerdict}件（14日・予想のある物）＝当たりの数から落ちる` };
      return { state: "ok", why: `取り込み ${ageH}時間前・記録 ${s.records}行（7日で ${s.records7d ?? "?"}）・採点待ち ${s.unscored3d}件${s.brokenAnswered == null ? "" : `・形の崩れ 0`}` };
    },
  },
  {
    // 12/24 夜 W1（#1635・統括役 12/24 20時「11種類すべて・元の数と takeuchi_records の数・2日続けば赤・書き手の分からない送信は別に数える」）:
    //   取り込みが毎日成功していても、入るはずの行が入らない形があった（数えを作って見つけた・表の前＝本番の行はまだ無い）:
    //   ①既に表にある行（ignoreDuplicates）に窓の中で当てた印が入らない ②書き方の手本を送信の時刻で窓に入れ、週1の作り直しで入る古い送信の手本が毎日の窓に入らない。
    //   毎日の回（月曜を除く）が閉じた窓（8日前〜1日前）で種類ごとに数え、result_json.coverage に残す。1回だけの抜けは待つ（次の回の取り込みが埋める事がある）
    id: "second_takeuchi_coverage",
    label: "第2の竹内の記録が、元の表と同じ数（11種類・二重の印）で入っている",
    must: "毎日の回（second-takeuchi-data・月曜を除く）の result_json.coverage で、数え切れた新しい2回が続けて同じ種類か印で抜けていない・新しい2回が続けて数え切れない事が無い",
    owner: "統括役",
    next: "抜けた所の8字の id を scripts/second-takeuchi-import.ts --since=<窓の頭> --until=<窓の尻> --coverage で確かめ、窓を広げて埋める（--days=8 --write の後にもう一度 --coverage）。数え切れない時は result_json.coverage.why（時間切れ・読みの誤り・読んだ数と行き先の和の差）",
    judge: (f) => (f.secondTakeuchi ? st2CoverageVerdict(f.secondTakeuchi.coverage ?? []) : { state: "unknown", why: "第2の竹内の表を読めなかった（表がまだ無い＝DDL の前か、読みの誤り）" }),
  },
  {
    // 12/24 夜 W1（#1649・竹内さんの決め be7569b1・統括役 12/24 夜）: 試験の595問のうち、W2 の書き手の札は100問・writer の欄は5問だけで、
    //   竹内さんの番か従業員の番か分からないまま、従業員がした事も正解にして判定していた（11/04 の決め 41dadfe6「試験の正解は竹内さん本人の番だけ」）。
    //   札と作り直しの印は scripts/brain-exam/writer-labels.json だけに置き、毎晩の係の仕事で付ける（problems.json は W2 の物＝触らない）
    id: "exam_writer_labels",
    label: "試験の問題に書き手の札（竹内さん・従業員・分からない）と作り直しの印が毎晩付いている",
    must: "writer-labels.json の最後の晩が50時間以内・2晩続けて札の付かない問題が無い（札は問題の中身の印が同じ時だけ使う）",
    owner: "統括役",
    next: "止まり: 係の晩の費用0の仕事の出力（night-out/<晩>/exam-writer-labels.txt）を見る。札の付かない問題: messages の読みの誤りを見てから、係の作業ツリーで npx tsx --env-file=.env.local scripts/exam-writer-labels.ts --write を流し直す",
    judge: (f) => writerLabelVerdict(f.writerLabels ?? undefined, f.nowMs),
  },
  {
    // 12/24 の実物（#1600）: 朝の報告の「返信の一致（竹内さんの番）」は reply_match（takeuchi）の1日の値で、12/21〜23 は3日続けて0番・12/10〜23 の14日のうち7日が0番だった。
    //   「—%（0番）」は赤にならず、読めない数が毎朝並んでも誰も気づかなかった（AIX の最初の一手 aix_first_match も 12/22・23 は0番）。直しは14日の窓（owner_model:takeuchi_turn・self-improve の reply_match の所）。
    //   判定は stall-detectors の lowNStreak（組＝1日の値と14日の窓・どれかが n≥10 ならその日は読める）。統括役の決め 12/24 17時台「n<10 の日が3日続いたら赤」
    id: "owner_turn_metric_readable",
    label: "朝の報告の竹内さんの番の物差し（文・一手・両方）が、読める数（n≥10）で出ている",
    must: `物差しのある新しい3日のうち少なくとも1日、組ごとに n≥10（${Object.entries(OWNER_TURN_MEASURES).map(([k, v]) => `${k}＝${v.join("／")}`).join("・")}）`,
    owner: "統括役",
    next: "窓の物差し（owner_model:takeuchi_turn・:move・:text）が書かれているか確かめる（朝の自己改善の「竹内さんの考えの当たり」の行・読めないの文・SELF_IMPROVE_OWNER_MODEL）。窓でも n<10 なら、竹内さん本人の番が記録に残っていない形を疑う（messages.staff_writer と staff_writer_source=device・line_watch_turns の verdict_detail.staff_writer・見張りの判定の追いつき）",
    judge: (f) => {
      const r = f.ownerTurnN ? lowNStreak(f.ownerTurnN) : null;
      if (!f.ownerTurnN || !r) return { state: "unknown", why: "竹内さんの番の物差しの行を読めなかった（物差しのある日が3日に足りない）" };
      const md = (d: string) => d.slice(5);
      const show = (b: number[]) => b.join("・");
      if (r.low.length) return { state: "bad", why: `${r.days.map(md).join("・")} の3日とも n<10: ${r.low.map((x) => `${x.measure}（${show(x.best)}）`).join("・")}＝朝の報告の竹内さんの番の数が読めない` };
      return { state: "ok", why: `新しい3日（${r.days.map(md).join("・")}）の一番多い n: ${Object.entries(r.best).map(([k, b]) => `${k} ${show(b)}`).join("・")}` };
    },
  },
  {
    // 12/24 の実物（#1591）: 自動の見込みの物差し core:conductor_aix は竹内さんの AIX の番だけ（7日で n 2〜7）で MIN_N 5 に届かず、
    //   見込みの pending が 177・窓（7日）を過ぎた物が 162 積もっていた（判定できたのは in 10・below 2）＝原則1の点検の数（判定できた見込み 16/208）の根。
    //   「判断保留」は赤にならないので、7日・14日の突き合わせが空回りしても誰も気づかなかった。統括役の決め 2（12/24 18:5x）の1行
    //   細い（n<MIN_N）として pending から外した物（統括役の決め 3）は別に数え、分母に入れない（入れると古い細い物の山で、新しい pending の積もりが見えなくなる）
    id: "forecast_judgeable",
    label: "C 確かめ: 見込みの突き合わせが判定できている（窓を過ぎた pending が半分以下・見込みの物差しの n が7日続けて MIN_N 未満でない）",
    must: "窓を過ぎた見込み（細い（n<MIN_N）として外した物は別に数え、分母に入れない）のうち pending が半分以下・今の見込みの物差しの quality_daily の n が7日続けて MIN_N 未満でない",
    owner: "統括役",
    next: "pending が多い: 朝の1枚の「見込みと実測の突き合わせ（C 確かめ）」の行で保留の理由（前の7日に番が無い・幅も前の値も無い・夜に回した）を読む。FORECAST_WATCH_TURNS が off なら細い物も外れない。物差しの n が細い: watch:match_7d の行が毎朝書かれているか（metric-map-server の mapDaily）・見張り line_watch_turns が止まっていないか",
    judge: (f) => {
      const h = f.forecastHealth;
      if (!h) return { state: "unknown", why: "見込みの台帳か物差しの行を読めなかった" };
      const st = thinStreakOf(h.nDays, h.minN);
      const half = h.past > 0 && h.pendingPast * 2 > h.past;
      const md = (d: string) => d.slice(5);
      const thinPart = `細い（n<MIN_N）で別に数えた ${h.thin}`;
      if (half || st.streak) {
        return { state: "bad", why: [half ? `窓を過ぎた見込み ${h.past} のうち pending ${h.pendingPast}（半分を超える）` : "", st.streak ? `物差し ${h.metric} の n が7日続けて MIN_N ${h.minN} 未満（${st.days.map(md).join("・")}: ${st.ns.map((n) => n ?? "—").join("・")}）` : "", thinPart].filter(Boolean).join("・") };
      }
      const last = [...h.nDays].sort((a, b) => b.day.localeCompare(a.day))[0];
      return { state: "ok", why: `窓を過ぎた見込み ${h.past} のうち pending ${h.pendingPast}・${thinPart}・物差し ${h.metric}${last ? ` の n ${last.n ?? "—"}（${md(last.day)}）` : " の行はまだ無い"}` };
    },
  },
  {
    // 2026-12-24 作業員W2（統括役 12/24 10:50・KB 9e0ef8e5）: 12/24 の実物 brain_dir_loss:*（D の夜の数え）は晩の一覧に入れ忘れ、quality_daily には 12/10 の手の1回だけ。
    //   上の行（行の数の合計）では1つの族が黙っても気づかない。族ごとの「いつもの間隔」で止まりを数える（判定は stall-detectors.familyStalls・上の metricFamiliesVerdict）
    id: "metric_families_flowing",
    label: "物差しの族（quality_daily の metric の頭の語）ごとに、続けて書かれていたのに黙って止まった物が無い",
    must: `族ごとに、3日以上書かれていた族が、いつもの間隔（毎日なら${FAMILY_STALL_GAP_TEXT}・g 日ごとなら 2g+1 日）を超えて書かれていない事が無い。1〜2日だけ書かれて止まった族は、書き手の台本が晩の一覧・朝の自己改善・係・cron のどこかから流れる。` +
      "30日より前に止まった族・わざと止めた族（stall-detectors の RETIRED_METRIC_FAMILIES・理由つき）は退いた扱い。書く物が無い日は書かない族（CONDITIONAL_METRIC_FAMILIES）は待つ日数まで待つ。" +
      "材料が線より少ない日に書かない書き手は <族>:_thin の1行を残し（app/lib/quality-thin-day.ts）、書き手が動いた日と材料のあった日を分けて見る（材料の足りない日が族の待つ日数〔既定7日〕を超えたら材料の元の止まり）",
    owner: "統括役",
    next: "止まった族の書き手（quality_daily の source＝台本・cron の route）を探し、晩の一覧（scripts/lib/exam-night-jobs.ts の nightZeroCostSteps）と cron_run_logs（その名前の最後の回・error_message）を確かめる。" +
      "一覧に無ければ足す（12/24 の brain_dir_loss は入れ忘れ）・回っているのに書かないなら書く所の try の中の誤り（朝の1枚の「読めない」の行・night-out の出力）を読む・回っていて材料が線より少ない日だけ書かない書き手なら、CONDITIONAL_METRIC_FAMILIES に手で足す前に、書き手で quality-thin-day の thinDayRowsFor（<族>:_thin）を書き THIN_DAY_FAMILIES に書き手と読み手を足す（01/02 の image_fill・試験の自己点検が読み手の外し忘れを止める）・わざと止めたなら RETIRED_METRIC_FAMILIES に理由と日付を足し設計知見に残す",
    judge: (f) => metricFamiliesVerdict(f.metricFamilies),
  },
  {
    // 12/23 の実物: situation-grasp（係の晩の仕事・毎日）の記録が 12/12 22:17 で止まり、11日誰も気づかなかった。
    //   self-improve は 12/15〜22 の毎朝4秒で落ちていた。名前ごとの「いつもの間隔」で数え、止まり・落ち続けを赤にする（名前は vercel.json の cron と記録から自動で集める）
    id: "recurring_jobs_running",
    label: "繰り返す仕事（cron_run_logs に記録する物）が、いつもの間隔を超えて止まったり落ち続けたりしていない・vercel.json の cron は全部記録を残す",
    must: "名前ごとに、いつもの間隔（回の間が2時間以内の物はその3倍・それより少ない物は回のあった日の間の2倍）を超えて止まらず、新しい方から3回（日で見る物は2回）続けて落ちない。30日より前に止まった物は退いた扱い。vercel.json の cron は withCronLog で包み、記録の無い物を残さない（記録が無いと止まっても見えない）",
    owner: "統括役",
    next: "止まった仕事の出所（Vercel の cron・係の晩の仕事・手元の台本）を確かめる: Vercel なら get_runtime_errors とその route、係なら night-out の出力と鍵、手元なら予約（cron）が生きているか。落ち続けは最後の回の誤り（cron_run_logs の error_message・result_json）を読む（401＝鍵の読み方・405＝GET が無い・statement timeout＝索引の効かない読み）。記録の無い cron は route を withCronLog で包む。わざと止めた物は vercel.json から外し、理由を設計知見に残す",
    judge: (f) => {
      if (!f.cronJobs) return { state: "unknown", why: "繰り返す仕事の記録を読めなかった" };
      const unlogged = f.cronUnlogged ?? [];
      const res = f.cronJobs.map((j) => ({ name: j.name, runs: j.runs, ...cronCadence(j.runs, f.nowMs, { sameHourDays: j.sameHourDays }) }));
      const md = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 9 * H).toISOString().slice(5, 16).replace("T", " ") : "—");
      // 2026-12-26 統括役（#1888・KB ec2da13e「直し済みの古い赤」）: 台帳の「直し済み」の印がある止まり・落ち続けは、直しの後の回で分ける。
      //   後の回がまだ＝次の回待ち（赤にしない・？）／後の回も落ちた＝直しが効かなかった（赤）／見る回の時刻＋6時間を過ぎても回が無い＝直した後の回が来ない（赤）。
      //   12/26 の実物: learn-design-thinking（b33aef013 で直し済み・12/27 05:30 の回待ち）と reading-audit-weekly（775979450・12/28 09:40 の回待ち）が赤のまま残っていた
      const notes = f.cronFixNotes ?? [];
      const fixOf = (name: string) => { const n = latestFixNote(notes, name); return n ? { n, s: cronFixState(res.find((x) => x.name === name)?.runs ?? [], n, f.nowMs) } : null; };
      const stale: typeof res = [], failing: typeof res = [];
      const waiting: string[] = [], failedAfter: string[] = [], overdue: string[] = [];
      for (const x of res) {
        if (x.state !== "stale" && x.state !== "failing") continue;
        const fx = fixOf(x.name);
        if (fx?.s === "waiting") waiting.push(`${x.name}（${fx.n.sha.slice(0, 9)}・${fixMd(fx.n.dueAt)} の回で見る${fx.n.itemId ? `・#${fx.n.itemId}` : ""}）`);
        else if (fx?.s === "failed_after_fix") failedAfter.push(`${x.name}（${fx.n.sha.slice(0, 9)} の後の回も落ちた）`);
        else if (fx?.s === "overdue") overdue.push(`${x.name}（${fixMd(fx.n.dueAt)} の回が来ない）`);
        else if (x.state === "stale") stale.push(x); else failing.push(x);
      }
      // 記録の無い cron: 包んだがまだ回っていない物に直し済みの印があれば同じに分ける（包んでいない・GET が無い・読めない物は今まで通り赤）
      const split = f.cronUnloggedSplit;
      const unloggedBad: string[] = [];
      for (const u of unlogged) {
        const fx = split?.wrappedNotRun.includes(u) ? fixOf(u) : null;
        if (fx?.s === "waiting") waiting.push(`${u}（${fx.n.sha.slice(0, 9)}・${fixMd(fx.n.dueAt)} の回で見る${fx.n.itemId ? `・#${fx.n.itemId}` : ""}）`);
        else if (fx?.s === "overdue") overdue.push(`${u}（${fixMd(fx.n.dueAt)} の回が来ない）`);
        else unloggedBad.push(u);
      }
      const inBad = (xs: string[]) => xs.filter((x) => unloggedBad.includes(x));
      const splitBad = split ? { notWrapped: inBad(split.notWrapped), noGet: inBad(split.noGet), wrappedNotRun: inBad(split.wrappedNotRun), unread: inBad(split.unread) } : split;
      const live = res.filter((x) => x.state === "ok" || x.state === "stale" || x.state === "failing").length;
      const retired = res.filter((x) => x.state === "retired").length;
      const tail = `／見ている ${live}本${retired ? `・30日より前に止まった ${retired}本は退いた扱い` : ""}`;
      const waitText = waiting.length ? `直し済み・次の回待ち ${waiting.length}（${head(waiting, 4)}）` : "";
      if (stale.length || failing.length || unloggedBad.length || failedAfter.length || overdue.length) {
        const why = [
          stale.length ? `止まっている ${stale.length}（${head(stale.map((x) => `${x.name} 最後 ${md(x.lastAt)}・いつもは${x.everyText}`), 5)}）` : "",
          failing.length ? `落ち続けている ${failing.length}（${head(failing.map((x) => `${x.name} ${x.failStreak}回続けて`), 5)}）` : "",
          failedAfter.length ? `直しが効かなかった ${failedAfter.length}（${head(failedAfter, 4)}）` : "",
          overdue.length ? `直した後の回が来ない ${overdue.length}（${head(overdue, 4)}）` : "",
          unloggedBad.length ? `記録の無い vercel.json の cron ${unloggedBad.length}（${unloggedText(unloggedBad, splitBad)}）` : "",
          waitText,
        ].filter(Boolean).join("・") + tail;
        // 止まりの型: 直していない・効かなかった・来ない＝持ち主が止まっている／包む所が無い＝作っていない／包んだがまだ回っていないだけ＝次の回待ち
        const stall: StallType = stale.length || failing.length || failedAfter.length || overdue.length ? "owner_stalled"
          : splitBad && !splitBad.notWrapped.length && !splitBad.noGet.length && !splitBad.unread.length ? "wait_next_run" : "not_built";
        return { state: "bad", why, stall };
      }
      if (waiting.length) return { state: "unknown", why: `${waitText}＝次の回の結果で緑か赤${tail}`, stall: "wait_next_run" };
      return { state: "ok", why: `繰り返す仕事 ${live}本はいつもの間隔で動いている${retired ? `（30日より前に止まった ${retired}本は退いた扱い）` : ""}` };
    },
  },
  {
    // 2026-12-31 統括役（#2165・流れの点検の赤 recurring_jobs_running を追って見つけた同じ型・KB 9e0ef8e5）:
    //   auto-property-search（上限 60）は 14日28回が 45〜57秒で、4回 Vercel に止められた（Task timed out・積む途中で切れて終わりの記録なし）。
    //   月曜の朝の週の仕事は毎週伸び、12/28 に design-knowledge・kb-eval が 300 で止められ、property-search-knowledge 287.5・scoring-pref-learning 288.5 は上限の 96%。
    //   recurring_jobs_running は「新しい方から続けて落ちる」しか見ない＝週1の仕事が1回止められても・上限の 96% でも赤にならなかった
    id: "cron_near_limit",
    label: "繰り返す仕事（cron）が上限の秒（route の maxDuration）の手前で走っていない・止められて終わらない回が無い",
    must: `名前ごとに、直近14日の終わった回の一番長い秒が上限の ${CRON_NEAR_LIMIT_PCT}% より短く、直近7日に止められた回（終わりも ok も無いまま30分を超えた回）が無い。上限は route の maxDuration（書いていない route は Vercel の既定 300 秒）。直し済みの印（台帳の「直し済み: <名前> <sha> …」）より前に止められた回は数えず、直しの後の回が来るまでは次の回待ち（緑にしない）`,
    owner: "統括役",
    next: "伸びている仕事は、上限を成功した一番長い回の2倍以上（止められた回がある時は止められた上限の2倍以上・12/30 の cleanup-images は一番長い 28.3秒の2倍が 60 に収まっていたのに止められた）・800 以下に上げる（app/lib/__tests__/cron-time-budget.test.ts の表に1本）か、時間の枠（app/lib/cron-time-budget.ts の canStartWithin）で途中で切り上げて次の回に回す。1回で終わらない仕事は小分けにする。直したら台帳に「直し済み: <名前> <sha> MM/DD HH:MM（MM/DD HH:MM の回で見る）」",
    kb: ["9e0ef8e5"],
    judge: (f) => {
      if (!f.cronJobs || !f.cronLimits) return { state: "unknown", why: "繰り返す仕事の記録か route の上限を読めなかった" };
      const limits = f.cronLimits;
      // 直し済みの印（recurring_jobs_running と同じ「直し済み: <名前> <sha> …」）がある名前は、印より前に止められた回を数えず、直しの後の回で分ける:
      //   後の回がまだ＝次の回待ち（？・台帳の行は閉じない）／見る回の時刻＋6時間を過ぎても回が無い＝直した後の回が来ない（赤）。
      //   印を書いただけで緑にしない（直しが本番に出て、後の回が上限の中で終わるまで閉じない・KB e1b48e32）。上限の割合は今の route の数で見る
      const notes = f.cronFixNotes ?? [];
      const fixedAt: Record<string, number> = {};
      const waiting: string[] = [], overdue: string[] = [];
      for (const j of f.cronJobs) {
        const n = latestFixNote(notes, j.name);
        if (!n || !((limits[j.name] ?? 0) > 0)) continue;
        fixedAt[j.name] = n.fixAt;
        const killedBefore = j.runs.some((r) => !r.ok && r.sec === null && Date.parse(r.at) < n.fixAt && f.nowMs - Date.parse(r.at) <= 7 * 24 * H);
        if (!killedBefore) continue;
        const s = cronFixState(j.runs, n, f.nowMs);
        if (s === "waiting") waiting.push(`${j.name}（${n.sha.slice(0, 9)}・${fixMd(n.dueAt)} の回で見る${n.itemId ? `・#${n.itemId}` : ""}）`);
        else if (s === "overdue") overdue.push(`${j.name}（${fixMd(n.dueAt)} の回が来ない）`);
      }
      const rows = cronNearLimit(f.cronJobs, limits, f.nowMs, { fixedAt });
      const seen = f.cronJobs.filter((j) => (limits[j.name] ?? 0) > 0).length;
      const waitText = waiting.length ? `直し済み・次の回待ち ${waiting.length}（${head(waiting, 4)}）` : "";
      if (rows.length || overdue.length) {
        const text = rows.map((r) => `${r.name} ${r.longestSec == null ? "—" : Math.round(r.longestSec * 10) / 10}秒／上限 ${r.limitSec}秒${r.pct == null ? "" : `（${r.pct}%）`}${r.killed7d ? `・7日に止められた ${r.killed7d}回` : ""}`);
        const why = [
          rows.length ? `上限の手前・止められた cron ${rows.length}本（${head(text, 4)}）` : "",
          overdue.length ? `直した後の回が来ない ${overdue.length}（${head(overdue, 4)}）` : "",
          waitText,
        ].filter(Boolean).join("・") + `・上限の読めた cron ${seen}本`;
        return { state: "bad", why, stall: rows.length ? "below_line" : "owner_stalled" };
      }
      if (waiting.length) return { state: "unknown", why: `${waitText}＝後の回が上限の中で終われば緑・上限の読めた cron ${seen}本`, stall: "wait_next_run" };
      return { state: "ok", why: `上限の読めた cron ${seen}本は、どれも一番長い回が上限の ${CRON_NEAR_LIMIT_PCT}% より短く、7日に止められた回も無い` };
    },
  },
  {
    // 2026-12-23 統括役（竹内さん 12/23「整ってない部分の土台とかがあれば、見つかったらそこもちゃんと整える」）: 段階の名簿（switch-stage）・段階で読む（stage-coverage）・
    //   材料の印（switch-mark-coverage）の3本の関所の試験が 12/11〜12/23 に main で赤のままだった。合流は型の点検（tsc）だけを見ていて誰も気づかず、
    //   その間に材料の印の無い既定 off のスイッチが10本入り、試験で届きを測れないまま off に溜まった。main への push ごとに GitHub Actions
    //   （.github/workflows/gate-tests.yml）が3本を流して gate-result/main の枝に結果を置き、この行がそれを読む
    id: "gate_tests_green",
    label: `関所の試験（段階の名簿・段階で読む・材料の印・中心の材料の印の書き込み・正規表現の \\ 抜け・試験のブレインのつなぎの${GATE_TESTS.length}本）が今の main で緑（main への push ごとに GitHub Actions で流す）`,
    must: `今の main の版で${GATE_TESTS.length}本とも ok（gate-tests.yml の for の名簿・12/24 に core-material-marks を4本目に・同日 regex-lost-backslash を5本目に・01/02 に exam-brain-wiring を6本目に）。結果の版が今の main より古いまま1時間を超えない（超えたら gate-tests が動いていない）`,
    owner: "統括役",
    next: "ng: 落ちた試験を手元で流して（npx tsx <試験>）直し、tsc-remote 0 の後に合流する。新しいスイッチなら名簿（STAGED_SWITCHES）・段階で読む口（stagedOn／stagedOnGlobal）・材料の印（SWITCH_TARGET_MARK か理由つきの MARK_EXEMPT）を足す／古い・無い: GitHub の Actions で gate-tests が動いたか見る",
    judge: (f) => {
      const g = f.gateTests;
      if (!g) return { state: "unknown", why: "関所の試験の結果の枝（gate-result/main）を読めなかった" };
      if (g.state === "missing") return { state: "unknown", why: "関所の試験の結果がまだ無い（gate-tests は次の main への push で流れる）" };
      const s9 = (x: string | null) => (x ?? "—").slice(0, 9);
      const same = !!g.sha && !!g.mainSha && g.sha === g.mainSha;
      const ngs = g.lines.filter((l) => /^ng\s/.test(l)).map((l) => l.replace(/^ng\s+/, "").replace(/^.*\//, "").replace(/\.test\.ts$/, ""));
      // 2026-12-30 統括役（流れの点検 9:38 の「型なし 1: gate_tests_green」）: 理由の文「main … で落ちた」は型の表の main_failing（「main で落ちている」）に当たらない＝判定が型を持つ
      if (g.state === "ng") return { state: "bad", why: `main ${s9(g.sha)} で落ちた: ${ngs.length ? head(ngs, 3) : head(g.lines, 2)}${same ? "" : `（今の main は ${s9(g.mainSha)}）`}`, stall: "main_failing" };
      const old = !same && !!g.mainAt && f.nowMs - Date.parse(g.mainAt) > H;
      if (old) return { state: "bad", why: `結果の版 ${s9(g.sha)} が今の main ${s9(g.mainSha)} より古いまま1時間を超えた（gate-tests が動いていない）`, stall: "owner_stalled" };
      return { state: "ok", why: same ? `今の main ${s9(g.mainSha)} で全部緑（${g.lines.filter((l) => /^ok\s/.test(l)).length}本）` : `前の main ${s9(g.sha)} で緑（今の main ${s9(g.mainSha)} は流れている途中）` };
    },
  },
  {
    // 2026-12-23 作業員W2（台帳 #1481・竹内さん「他に何か改善できるとこあるんやったら、ちゃんと土台整えて改善する」「質が悪くなったりしたら一番あかん」）:
    //   拡張を開く時の重さを測って、書いたのに本番で効いていない設定が2つ見つかった: ① app/api/property-pickups の preferredRegion = "sin1" が効かず関数は iad1
    //   ② JUDGE_PARALLEL_LOAD・CUSTOMER_ID_CONV_NARROW を段の表で pct:10 にしたが、読む所が入れ物の外＝会話 id が無く pct が効かない（本番ログ [switch-stage:no-ctx] … table=unknown）。
    //   （12/23 晩 統括役: CUSTOMER_ID_CONV_NARROW・NG_POINTS_GROUNDED は API_SWITCH_STAGE_ENTRY の口だけで、本番ログ12時間に no-ctx の印0＝口の中で読まれている見込み。
//    口だけの名は本番ログの印で分ける＝印0は緑・印ありは赤・数えていない時は要確認（？・段上げの候補からも外す）＝ settings-reach.noCtxVerdicts）
//   どちらも「書いた＝効いた」と思い込める。毎朝と3時間ごとに、口の本当の場所（OPTIONS の X-Vercel-Id）と、段の表の pct・yuma の名前の読む所（コードの読み）を照らす
    id: "settings_reach",
    label: "書いた設定が本番で効いている（関数の場所＝書いた場所・段の表の pct／yuma が入れ物の中で読まれる）",
    must: "preferredRegion・vercel.json の functions.<path>.regions を書いた口の本当の場所（本番の X-Vercel-Id の2つ目）が書いた場所と同じ。段の表で pct・yuma の名前が、入れ物の外でしか読まれない物（会話 id が無く効かない）でない",
    owner: "統括役",
    next: "場所が違う: vercel.json の functions.<path>.regions に書く（preferredRegion は効かない形がある）→ 出した後に OPTIONS で X-Vercel-Id を見る。入れ物の外の名前: 段を all か off にする（pct・yuma は効かない）か、読む所を入れ物の中（loadSwitchStageCtx の後）へ移す",
    judge: (f) => {
      const s = f.settingsReach;
      if (!s) return { state: "unknown", why: "口の場所・段の読む所を読めなかった" };
      const miss = s.regionMiss.map((m) => `${m.route} 書いた ${m.want.join("/")}（${m.via === "vercel.json" ? "vercel.json" : "preferredRegion"}）→ 本当 ${m.got ?? "?"}`);
      const v = noCtxVerdicts(s.noCtx ?? [], s.noCtxSeen ?? null);
      const noCtx = v.filter((x) => x.verdict === "bad").map((x) => `${x.name}=${x.stage}（${x.why}）`);
      const chk = v.filter((x) => x.verdict === "check").map((x) => `${x.name}=${x.stage}`);
      const okIn = v.filter((x) => x.verdict === "ok").map((x) => x.name);
      const chkNote = chk.length ? `・要確認 ${chk.length}（${head(chk, 4)}・API_SWITCH_STAGE_ENTRY の口だけ・本番ログの [switch-stage:no-ctx] <名> を数えて memory/switch_no_ctx_seen.json へ・段は上げない）` : "";
      const okNote = okIn.length ? `・口の中で読まれている見込み ${okIn.length}（${head(okIn, 4)}・本番ログ ${s.noCtxSeen?.hours ?? "?"}時間に印0）` : "";
      const tableNote = s.noCtx === null ? "・段の表は読めなかった" : "";
      // 2026-12-24 作業員W2（#1633・KB 14097f34）: 拡張が呼ぶ口のうち sin1（vercel.json）にも iad1 に残す名簿（scripts/lib/extension-api-regions.ts）にも無い口＝場所が決まっていない
      //   （#1481 で名簿を手で並べ、40 の口のうち 17 が iad1 のまま残った）。名簿の食い違い（残すのに sin1 に書いた）も赤
      const ep = s.extPlacement;
      const unplaced = ep ? ep.unplaced.map((u) => `${u.route}（${u.files.join(",")}）`) : [];
      const stayConflict = ep ? ep.stayButSin1 : [];
      const extNote = ep ? `・拡張の口 ${ep.total}（sin1 ${ep.sin1}・iad1 に残す ${ep.stay}）` : ep === null ? "・拡張の口の場所は読めなかった" : "";
      if (miss.length || noCtx.length || unplaced.length || stayConflict.length) {
        return { state: "bad", why: [miss.length ? `場所が違う ${miss.length}（${head(miss, 3)}）` : "", noCtx.length ? `段が効かない ${noCtx.length}（${head(noCtx, 4)}）` : "", unplaced.length ? `拡張が呼ぶ口で場所が決まっていない ${unplaced.length}（${head(unplaced, 4)}・vercel.json に sin1 を書くか extension-api-regions.ts の残す名簿にわけを足す）` : "", stayConflict.length ? `残す名簿にあるのに sin1 に書いた ${stayConflict.length}（${head(stayConflict, 4)}）` : ""].filter(Boolean).join("・") + chkNote + okNote + tableNote + extNote };
      }
      const checked = s.regionOk + s.regionUnknown.length;
      if (checked && !s.regionOk && s.noCtx === null) return { state: "unknown", why: `口の本当の場所が ${s.regionUnknown.length}本とも読めず、段の表も読めなかった` };
      if (chk.length) return { state: "unknown", why: `書いた場所どおり ${s.regionOk}本${chkNote.replace(/^・/, "・段の表の ")}${okNote}${tableNote}` };
      return { state: "ok", why: `書いた場所どおり ${s.regionOk}本${s.regionUnknown.length ? `（読めない ${s.regionUnknown.length}本）` : ""}・段の表の pct／yuma は入れ物の中で読まれる${okNote}${tableNote}${extNote}` };
    },
  },
  {
    // 2026-12-24 W1（統括役の頼み）: 12/23 晩 rt-main-1223 の main の組だけブレインが null 48問・試験が終わるまで誰も気づかなかった（上の examBrainNullVerdict の注）
    id: "exam_brain_null",
    label: "試験の回で、ブレインが null（ふるい・審査の網で止まった）の問題が組ごとに多くない",
    must: `直近48時間の試験の回ごと（問題 ${EXAM_NULL_MIN_PROBLEMS} 以上）に、全部の回でブレインが null の問題が ${Math.round(EXAM_NULL_RATE_BAD * 100)}% 未満で、比べる組（main と on・前と今）の差が ${Math.round(EXAM_NULL_GAP_BAD * 100)}点未満`,
    owner: "統括役",
    next: "片方の組だけ高い時は、組の env の違い（候補で off にした名）を先に見る（12/23 は SCREENING_STATIC_TEXTS_EXTRA=off の組だけ＝59e124d5b）。両方の組で高い時は、null の問題の会話の文が審査の網（screeningSensitiveSignal）に当たっていないかを読む。直すまで同じ組の試験を積まない（費用の半分が比べられない）",
    judge: (f) => examBrainNullVerdict(f.examBrainNull),
  },
  {
    // 2026-12-29 作業員W2（台帳 #2036 ③・統括役 12/28「③ 名前の無い null が出た朝は…赤になる行を1本足して、試験も付ける。次に別の型の null が出ても隠れないようにするためです。」）:
    //   14日で 7回・53回・14問の null が「理由の行なし」に沈んでいた（訳は app/lib/test-replay-floor の線の控えの古さ・0767edbe6）。上の行は null の割合、この行は名前の有無
    id: "exam_null_named",
    label: "試験の null に全部、理由の名前が付いている（名前の無い型が隠れない）",
    must: "直近2晩の晩の結果（exam-queue/results/*.out.log・exam-null-watch の読み）で、網でない null の全部に理由の名前がある（「理由の行なし」が 0回）",
    owner: "統括役",
    next: "名前の無い null の回の口（out.log）で、null の行の前の brain-core の行・⛔ の行・回の「写した通」の行を見て型を決め、exam-null-watch に名前の行を足す（試験も）。訳を追う間は台帳の行に結ぶ",
    ledgerItem: 2036,
    judge: (f) => examNullNamedVerdict(f.examNullNamed),
  },
  {
    id: "tsc_cap_left",
    label: "型の点検の1日の上限に当たっていない（合流が止まらない）",
    must: "その日（JST）の型の点検が上限（EXAM_TSC_DAILY_CAP）に当たっていない",
    owner: "統括役",
    next: "上限は上げない（竹内さんの許可だけ）。作業員は自分の枝の点検を列に足さず sha を報告するだけ・統括役は合流の後に1回だけ点検する。点検した sha の一覧を覚える（tsc-gh.rememberCheckedList）ので、そのまま main に上げた後は main 側を点検し直さない。当たった日の合流は JST 0時の後",
    judge: (f) => tscCapVerdict(f.tscDaily, f.nowMs),
  },
  {
    // 2026-12-27 統括役（台帳 #1939・作業員W2 の見つけ）: タスクスケジューラの run.cmd が30分ごとに exam-night を checkout し、流している試験の最中に版が変わった（14:59:05・15:59:03）
    id: "exam_worktree_still",
    label: "試験の作業ツリー（exam-night）が、試験を流している最中に動いていない",
    must: "直近7日、exam-night で試験を流している間（係の conductor.log の「流す:」から「済み:」まで）に、reflog の checkout・merge・reset が0",
    owner: "統括役",
    next: "動かしたのがタスクスケジューラの run.cmd（毎時 :29／:59 の checkout）なら台帳 #1939（直し方は竹内さんが選ぶ・run.cmd とタスクは統括役が変えない）。それまで main への push は exam-night で試験が流れていない時にし、すぐ exam-night を早送りする（run.cmd の checkout が空振りになる）。統括役の push の後の早送り（merge origin/main）なら、早送りの前に .claimed と「流す:」を見て流れていない時だけにする（12/26 08:12・12/27 10:53 に統括役が2回動かした）。係の早送り（syncExamWorktree）は「流す:」の前なので数えない",
    judge: (f) => examWorktreeMovesVerdict(f.examWorktreeMoves),
  },
  {
    // 2026-12-27 統括役（台帳 #1951）: 12/27 21:00:11 に main の係と remote-1 の係が夜の基準と2つ目の目（OpenAI）を2本ずつ積んだ
    //   （札 EXAM_NIGHT_BASE_CLAIM は記録だけの既定のまま・12/09・12/11・12/12 と同じ形）。後の写し2本は統括役が exam-queue/withdrawn へ移した（消していない）。
    //   直し: 札の既定を on（scripts/lib/exam-night-base-claim.ts）。直した後も2本ずつに戻ったら赤（3晩で消える）
    id: "night_base_once",
    label: "夜の基準と2つ目の目（OpenAI）が1晩に1本だけ積まれ、流れている",
    must: "直近3晩、係の conductor.log で night-base-<日> と night-oa-<日> の「積んだ」と「流す:」がどちらも1晩1回以下",
    owner: "統括役",
    next: "2本ずつ積まれた: 試験の係の env が EXAM_NIGHT_BASE_CLAIM=warn／off になっていないか（既定 on）・claim-locks/night-base-<日>.lock と exam-cache/night-base-claim.jsonl を見る。流れる前なら後の写しを exam-queue/withdrawn へ移す（消さない）。2回流れた: 結果の行と費用を見て片方を外す",
    kb: ["9e0ef8e5"],
    ledgerItem: 1951,
    judge: (f) => nightBaseOnceVerdict(f.nightBaseOnce),
  },
  {
    // 2027-01-01 作業員W2（台帳 #2196＝#2117 の子・統括役 01/01 5時台の決め「列の頭の追い越し（夜だけの印で頭が守られない・対の後ろが版を失う）」の型）:
    //   01/01 04:28 に並びの頭の rsn2-probe-on-1231（夜だけ・notBefore）が PC 全体の理由で1回落ち、印の形のせいで後ろを止めず、測り直した値で rt-main-1231 が越えた
    //   （流す前の早送りで probe の組は版を失った）。直し: 取りの輪は落ちた理由で後ろを止め・PC の測りは1回りに1回（exam-queue-flow.ts の pickJob）、
    //   依頼でない早送りも対の守り（exam-worktree-sync.ts の queuePairPin）。12/28〜01/01 の実物の log で対 16（続けて同じ版 13・追い越し 1・版を失った 1・待つ 1）
    //   同じ型の別の道（統括役 01/01 06:25）: 空きメモリの線の前で頭が待つ間に、測りが割れて線を越えた後ろが先に流れる（06:23 の rt-on-1231 の前の形・同じ数え方で赤）
    id: "queue_head_order",
    label: "列の頭の依頼が後ろに追い越されず、対の後ろの組が前の組と同じ版で続けて流れる",
    must: "直近3日、係の conductor.log で対（on と off／main）の後ろの組より先に別の試験が流れていない・間に exam-night の早送りが無い。列で tries 0 のまま時刻の関所が開いて6時間を越えた依頼が無い",
    owner: "統括役",
    next: "追い越し: log の「追い越し:」「飛ばした前の依頼」の行で前の依頼の落ちた理由を見る（直した後は「追い越し:」は出ない＝出たら EXAM_HEAD_BLOCK_BY_REASON・EXAM_GATE_ONE_MEASURE が off か #2196 が係に届いていない＝束を main に入れ exam-night を早送りし係を起動し直す）。版を失った: どの早送り（依頼の前・毎朝の1枚・表の関所）かを見て、毎朝の1枚・表の関所なら「対の後ろ … が並びで待つ」の行が出ているか。長く待つ: その依頼の「待つ:」の理由を見て、要らなければ exam-queue/withdrawn へ移す（消さない）",
    kb: ["9e0ef8e5"],
    ledgerItem: 2196,
    judge: (f) => queueHeadOrderVerdict(f.queueHeadOrder),
  },
  {
    // 2027-01-01 作業員W2（台帳 #2199・統括役 01/01 7時台「残高の線（既定 $10）の🔴は、cost-record-watch と流れの点検に出す」「🔴 が出た日に、竹内さんへの確認事項
    //   （owner_questions）に「DeepSeek の入金」の1行を作る。1日1行まで・残高と1日の減りを付ける。見張りの赤を持ち主の手につなぐ所までを、1つの型にする」）:
    //   12/31 00:28 の費用の見張りの🔴（減り ÷ 記録 8.93）は誰の手にもつながらず、01/01 06:21 JST に残高が尽きて rt-on-1231 が32分すべて失敗した（null 27/29）。
    //   読みは係の関所（10分に1回まで）と費用の見張り（晩の初めと朝の回）の新しい方。線の下は赤（持ち主＝竹内さんの入金・型は scripts/lib/red-owner-ask.ts）
    id: "deepseek_balance",
    label: "DeepSeek の残高が線（COST_WATCH_BALANCE_LOW_USD・既定 $10）の上にある",
    must: "<exam-cache>/cost-watch の一番新しい残高の読み（係の ds-balance-last.json・費用の見張りの ds-balance.jsonl の新しい方）が線以上で、30時間より新しい",
    owner: "統括役",
    next: "竹内さんへの確認事項の「DeepSeek の入金」の1行（費用の見張り cost-record-watch がその日に1行・dedupe_key ds-topup-<JST の日付>）を竹内さんに見せる。入金の後は係の残高の口の次の読み（10分まで）で DeepSeek を使う依頼が流れる（止めた依頼は列に残る＝積み直さない）。読みが古い・無い: 晩の鎖の cost-record-watch が流れたか・係の env に DEEPSEEK_API_KEY があるか",
    kb: ["9e0ef8e5"],
    ledgerItem: 2199,
    judge: (f) => dsBalanceVerdict(f.dsBalance, f.nowMs),
  },
  // 2026-12-24 作業員W2（#1628）: 試験のブレインの考え方の7つの原則（正本 exam-thinking-canon.ts・原則ごとに点検の数を1つ・赤は --ledger で台帳へ）
  ...examThinkingFlowRows(),
  // 2026-12-24 作業員W2（#1625・統括役 12/24「W2 の行は配列の最後に」＝W1 は metrics_flowing の後に足す）
  {
    // 12/24 W2（台帳 #1625・統括役・KB 9e0ef8e5 の手順4）: 毎朝の1枚は節ごとに catch して続ける＝落ちた節は1行（「- 名前: 失敗（…）」）か console.warn だけで、
    //   全体の成功（上の self_improve_success_26h）は緑のまま。12/12・12/22・12/23 の1枚は「### API の使用額」の節が3回続けて無かった（誰も気づかなかった）
    id: "self_improve_sections",
    label: "毎朝の自己改善の節が、2回続けて落ちていない",
    must: "cron_run_logs の self-improve（ok=true・--only でない回）の result_json.sectionFails を新しい2回で見て、両方に出た節が無い",
    owner: "統括役",
    next: "落ちた節の名前で scripts/self-improve.ts の catch を探し、22時以降に self-improve.ts（--write なし）を流して誤りを読む（9〜22時は重い読みをしない）。読めない元（表・ファイル・鍵）を直す。直せない節は外すか止める（黙って落ち続けさせない）",
    kb: ["9e0ef8e5"],
    judge: (f) => selfImproveSectionsVerdict(f.selfImproveSections),
  },
  // 2026-12-24 作業員W2（#1631・統括役 12/24「流れの点検に『夜の DB の読みが1時間○本を超えない』の行を足す（正本の配列の最後）」）
  {
    // 12/23 23時台に手元の DB の要求 51,966本/時（全体 54,296）で本番の 5xx 122本（rollout_overrides の読みの 522／504）。5xx の無かった重い1時間は全体 31,458・41,404。
    //   線は手元 22,000本/時（全体 25,000＝壊れた1時間の約半分から夜の本番 約3千を引く）。待ち（区切りの既定 6／秒）は 1時間 21,600本＝線の内に収まる設計
    id: "night_db_reads",
    label: `夜の手元の DB の読みが1時間 ${DB_READS_HOUR_LINE.toLocaleString("en-US")}本を超えない（全体 25,000本・12/23 は手元 51,966本で本番の 5xx 122本）`,
    must: "quality_daily の db_reads:night（毎朝の1枚が db-throttle の数えの行を晩で合わせて書く）の新しい行の一番多い1時間が線の内で、2日より古くない",
    owner: "統括役",
    next: "朝の1枚の「夜の DB の読み」の行で多い台本と表を見る。brain-exam なら回の頭の区切り待ちが効いているか（区切りで待った秒が0のまま線を越えた＝係が古い版か EXAM_DB_RPS=0）。区切りは直近5分と直近1時間（12/26 #1821・係の区切りは次の台本の前の晩の読みも足す）を見る＝係の段の出力の「区切り待ち」の行で、どちらの窓で何秒待ったか・最長10分で打ち切りが続いていないかを見る（EXAM_DB_HOUR_PACE=off で1時間を止めていないか）。晩の費用0の仕事なら多い台本の読み方（30秒以内の同じ読み dup）を直す。数えが無い時は係を新しい版で起動し直す（EXAM_DB_THROTTLE=off になっていないか）",
    kb: [],
    judge: (f) => nightDbReadsVerdict(f.nightDbReads, lastNightKeyOf(f.nowMs)),
  },
  // 2026-12-24 作業員W2（#1644・統括役の頼み「古い決め打ちと今のブレインを毎晩並べる」・W2 の行は配列の最後に）
  {
    // 12/23 の試験の外れの層 166番のうち 上書き 27・最終の点検 28。決め打ちの家族ごとに実際の一手（竹内さん・スタッフ）と比べる表は 10/15 の audit-rest-1015 の1回きりで、
    //   12/10 の override-watch は two_stage_promise の細かい型だけだった＝古い決め打ちがブレインより外れていても、誰も数えない。毎晩の表が止まる・読めていない・自己点検に問題 を赤に。
    //   ブレインの方が実際に合う家族（下げの候補）は表が自分で台帳に足す（origin=found_gap・同じ題の開いた行があれば足さない）
    id: "rule_vs_brain",
    label: "古い決め打ちとブレインの毎晩の表（quality_daily rule_vs_brain）が2晩より古くなく、読めていて、表の自己点検に問題が無い",
    must: "quality_daily rule_vs_brain の新しい行が2晩以内・読んだ判断が1行以上（千行以上なら ぶつかった番も1以上）・detail.problems が空",
    owner: "統括役",
    next: "古い: 係の晩の費用0の仕事（exam-night-jobs の「古い決め打ちとブレイン」）が流れたか night-out を見る（昼に流す時は --force）。読めていない: サーバーの鍵と brain_decision_logs の digest.la を確かめる。自己点検: 出た文（内訳の合計・判定の数・安全の決定論）を scripts/lib/rule-vs-brain.ts で直す。候補は台帳の「古い決め打ちの下げの候補」の行で、下げる前に悪化0の試験と竹内さん本人の番を見る",
    kb: ["9eb6aa9c"],
    judge: (f) => ruleVsBrainVerdict(f.ruleVsBrain, lastNightKeyOf(f.nowMs)),
  },
  // 2026-12-24 作業員W2（#1587 の足し・統括役 12/24 20時「研究の見方の足し: 守りの問題（間違った AIX・個人情報・約束の取りこぼし）を試験の土台に付け、一致が上がっても守りが悪くなったら上げない」）
  {
    // 守りは場面と前の依頼だけで選んでいた（6e6f61512）＝種類を持たず、段上げの判定に「守りが悪くなったか」の欄が無かった（18晩 232組で 悪化0かつ効いた問題のある組は 1組・
    //   その組は揺れる悪化 1 を悪化0 に読み替えていた）。12/24 の問題 593 のうち 間違った AIX 233・約束の取りこぼし 134・個人情報 0＝個人情報は段上げで求めようがない。
    //   赤は #1587 の行に結ぶ（新しい行は作らない）。研究の型の行（下）は配列の最後のまま
    id: "exam_guard_kinds",
    label: "試験の守りに種類（間違った AIX・個人情報・約束の取りこぼし）の問題があり、効く問題のあるスイッチの守りに種類ごとに1問入っている（段上げは守りの悪化で止まる）",
    must: "exam-foundation.json の guardKindCounts が3つとも1問以上・typedGuards が on・効く問題が2問以上のスイッチは全部 種類がそろう・48時間以内に作った",
    owner: "統括役",
    next: "0問の種類: 本番の番から守りの問題を作る（何問・どの場面からは統括役が決める・作った問題に札 守り:個人情報 等を付けると数える）。古い: 晩の build-exam-foundation が流れたか night-out を見る。止めている: EXAM_FOUNDATION_TYPED_GUARDS を戻す",
    kb: ["eeccf8e4", "e6103ed5"],
    ledgerItem: 1587,
    judge: (f) => examGuardVerdict(f.examGuards, f.nowMs),
  },
  {
    // 2026-12-25 作業員W2（#1682 段1・統括役 12/25 0時「作戦の表をめちゃくちゃ優先」KB 0769f158）: 全部の記録の番の表が古い・地図の監査が竹内さんの番を数えていない（上の fullRecordVerdict の注）
    id: "full_record_turns",
    // 2026-12-25 統括役（03:43 の流れの点検で、作業の行 #1682 があるのに赤が別の行 #1699 を新しく作った）: 作業の行に結ぶ
    ledgerItem: 1682,
    label: "竹内さんの全部の記録の番の表が新しく、申込までの地図の監査がその番を数えている",
    must: `exam-cache/full-record/summary.json が ${FULL_RECORD_STALE_DAYS}日以内・地図の監査（guideTurnsOf）が数えない竹内さんの番が ${Math.round(FULL_RECORD_GUIDE_GAP_BAD * 100)}% 以下`,
    owner: "作業員W2",
    // 2026-12-25 2時 W2（統括役の決め1「guideTurnsOf を fullTurnsOf に揃える（はい）」）: 揃え方は作った（turn-segments の正本・guideTurnsOf の fullTurns・切り替え ROUTE_PROGRESS_FULL_TURNS 記録だけ）。残りは on にするだけ
    next: "古い時は scripts/full-record-turns.ts を晩に流す（JST 22〜9時）。数えない番が多い時: 切り替え ROUTE_PROGRESS_FULL_TURNS（記録だけ・既定 off）の旧と新の数を scripts/route-full-turns.ts で3晩並べて見て on に（段の表かコードの既定）→ on の日に scripts/route-full-turns.ts --rebase-forecast --apply で台帳の見込み（#608・#617・#650）を新しい数で始め直す",
    judge: (f) => fullRecordVerdict(f.fullRecord, f.nowMs),
  },
  {
    // 2026-12-25 統括役（#1681 段1・W1 の頼み）: 地図まわりの作ったまま off が作戦の表の葉に割り当てられているか（上の strategyBuiltOffVerdict の注）
    id: "strategy_builtoff_assigned",
    label: "地図まわりの「作ったまま off」が全部、作戦の表の葉に割り当てられている（地図でない物は外す訳がある）",
    must: "work_items の stage=built_off で ROUTE／地図／駅・次の一手・逆算・分かれ道に当たる行が全部、app/lib/strategy-table.ts の STRATEGY_BUILT_OFF か STRATEGY_BUILT_OFF_EXCLUDED にある",
    owner: "作業員W1",
    next: "割り当て無しの行: app/lib/strategy-table.ts の STRATEGY_BUILT_OFF に { id, sw, leaves, role } を1行（地図でない物は STRATEGY_BUILT_OFF_EXCLUDED に { id, sw, why }）。確かめ: npx tsx --env-file=.env.local scripts/strategy-builtoff-check.ts",
    kb: ["0769f158"],
    ledgerItem: 1681,
    judge: (f) => strategyBuiltOffVerdict(f.strategyBuiltOff),
  },
  {
    // 2026-12-25 作業員W2（#1680・竹内さんの決め 12/24 KB 061d883d「試験のところとかも、もしあまりそうやったら全然オープン AI の方のやつ使えるんや使ってもいいし」）:
    //   12/23 の晩は審査の事情の網に当たる呼び出し 88回が試験の歯止めで止まり、その問題は比べに使えなかった（#1669 ③）。網に当たる呼び出しは DeepSeek には出さない（竹内さんの決め）
    //   ＝OpenAI の余りの内で測る道（app/lib/llm-alt-provider の examSpareTarget・回数は積む前の関所 exam-openai-spare）。赤＝止まったのに道が off・上限の内なのに止まった（道の抜け）
    id: "exam_openai_spare",
    label: "審査の事情の網で止まる試験の呼び出しが、OpenAI の余りの内で測れている（DeepSeek には出さない・決め 061d883d）",
    must: `${SPARE_WATCH_HOURS}時間の試験で、審査の事情の網で止まった呼び出しが 0・または余りの道が on で上限まで使った（関所が回さないと決めた時は理由つき）`,
    owner: "作業員W2",
    next: "道が off: 試験の係の env に EXAM_OPENAI_SPARE=on と枠（EXAM_OPENAI_SPARE_ALLOWANCE_USD=500・EXAM_OPENAI_SPARE_RESET_DAY=10）を書く（統括役の決め・関所は余りの見込みと試験の線 $450 で回数を決める）。道の抜け: app/lib/llm-alt-provider.ts の examSpareTarget の前で Claude に回る道を探し、app/lib/__tests__/exam-openai-spare-route.test.ts に足す",
    kb: ["061d883d"],
    ledgerItem: 1680,
    judge: (f) => examSpareVerdict(f.examSpare, f.nowMs),
  },
  {
    // 2026-12-25 作業員W1（#1681・統括役 12/25 03:43「全部の記録の表も作戦の表の読み出しも毎晩の鎖に入っていない」）: 作戦の表の読み出しが新しく、朝の1行が出ているか（上の strategyReadoutVerdict の注）
    id: "strategy_readout_fresh",
    label: "作戦の表の読み出しが新しく、朝の1行が出ている（材料の全部の記録の表も同じ晩の物）",
    must: `exam-cache/strategy-table/summary.json と材料の full-record/turns.jsonl が ${STRATEGY_READOUT_STALE_HOURS}時間以内・朝の1行（morningLine）がある`,
    owner: "作業員W1",
    next: "古い: 晩の費用0の仕事（scripts/lib/exam-night-jobs.ts の 全部の記録の表 → 作戦の表の読み出し）が流れたか night-out を見る。手で流すなら JST 22〜9時に npx tsx --env-file=.env.local scripts/full-record-turns.ts → npx tsx scripts/strategy-table-readout.ts。材料だけ古い: 全部の記録の表が落ちた（時間切れ・DB の読み）＝W2 に知らせる",
    kb: ["0769f158"],
    ledgerItem: 1681,
    judge: (f) => strategyReadoutVerdict(f.strategyReadout, f.nowMs),
  },
  {
    // 2026-12-25 作業員W1（#1700・統括役 12/25 4時・KB 8b4e8c53「書いた件数0のまま ok」）: 週の振り返りの竹内さんへの問いが届いているか（上の reflectionQuestionVerdict の注）
    id: "reflection_questions_week",
    label: `週の振り返りの竹内さんへの問いが${REFLECTION_QUESTION_DAYS}日以内に入った（弱い場面0の週は要らない）`,
    must: `owner_questions に source_kind='conductor_reflection' の行が ${REFLECTION_QUESTION_DAYS}日以内に入った・または ${REFLECTION_QUESTION_DAYS}日以内の回（cron_run_logs の conductor-reflection）が書く形で弱い場面0`,
    owner: "作業員W1",
    next: "落ちた: cron_run_logs の conductor-reflection の result_json（qError・wError）を読む。制約: app/lib/conductor-reflection.ts questionRow の kind が app/lib/owner-questions.ts OWNER_QUESTION_KINDS（制約 owner_questions_kind_chk）の中か＝試験 npx tsx app/lib/__tests__/conductor-reflection.test.ts。数が無い: 直した route が本番に届いたか（READY の sha）。手で回すなら JST 22〜9時に CRON_SECRET 付きで GET /api/cron/conductor-reflection（?dry=1 は書かない）",
    kb: ["8b4e8c53"],
    ledgerItem: 1700,
    judge: (f) => reflectionQuestionVerdict(f.reflection, f.nowMs),
  },
  {
    // 2026-12-25 作業員W2（#1707・統括役 12/25 4時・KB dcf0dfa4 ④・竹内さんの決め 12/23 a42e7458「毎晩 main と作った直しを全部 on を比べる」）: 12/25 までの14晩で試験0回の晩が5・
    //   人が積んだ晩だけ流れ、流れなかった事も朝に出なかった。係が晩の窓に自分で積む（exam-conductor の realmissAutoHook）。赤＝判定する晩（一番新しい途中の晩はその前）が
    //   積まれなかった（関所で止めた・積めなかった・係の印も結果も無い）か壊れた（終わりの番号・全部 on が流れない・比べが空）。赤は #1707 の行に結ぶ
    // 2026-12-30 W2（#1918 (c)・統括役 12/30 13時台）: 晩の控え（exam-cache/realmiss-night/<晩>.json）のある晩は3つの状態で見る＝比べた 0（両脚がそろった問題が 0）は赤・
    //   一部落ち（両脚がそろわない問題がある）は黄で7晩で3回以上は赤・流れた（歯止めだけの終わりの番号 1 を含む）は緑・比べの行が on の out.log に無い晩は読めない（？）。控えの無い晩は今まで通り
    id: "realmiss_nightly",
    label: "毎晩の本物の外れの表（main・全部 on）が係の手で積まれ、前の晩は2組とも流れて比べが出来た",
    must: "前の晩の rt-main-MMDD・rt-on-MMDD の2組が流れ、晩の控え（exam-cache/realmiss-night/<晩>.json）で両脚がそろった問題の比べた が 0 でない・一部落ち（両脚がそろわない問題がある晩）は7晩で3回未満（控えの無い晩は2つとも終わりの番号 0・比べが空でない。積まない晩は係の印に関所の訳がある）",
    owner: "作業員W2",
    next: "積まれなかった: 係の印 exam-cache/realmiss-auto/<晩>.json の訳（関所で止めた＝測れない問題が線より下〔<晩>-gate.json〕・積めなかった＝--add の断り〔<晩>-gate.out.txt〕・印が無い＝係が窓 22時〜翌2時に回らなかった）。壊れた: exam-queue/results/rt-*-MMDD.out.log と朝の『比べられない』の行。一部落ち・比べた 0: 晩の控え exam-cache/realmiss-night/<晩>.json の落ちた問題の場面ごとの数と回の止まり（上限・通信の落ち）・main の外れの1問の額（見込みの単価とのずれ）。読めない: 比べの行が rt-on-MMDD.out.log に無い（比べを別の時に回した）。止めている: EXAM_REALMISS_AUTO を戻す。消えた問題が多い（赤・比べられた割合 50% 未満）・比べられない問題が多い（黄・80% 未満）: 晩の控えの lost の一番多い訳の行へ（材料の欠け #1698・審査の事情の網 #2122・結果が無い／数えられる回が無い＝残高 #2199・上限 #1918・列から外す #1707・段の違いはわざと比べない）。消えた問題は次の晩に先に測り直す（#2296・KB a8d62af4）",
    kb: ["dcf0dfa4", "a42e7458"],
    ledgerItem: 1707,
    judge: (f) => realmissFlowVerdict(f.realmissNights, f.nowMs),
  },
  {
    // 2026-12-25 作業員W1（#1709 ②・統括役 12/25 05:05「main で落ちている数＝0 が緑・赤は #1709 に結ぶ」）: 全部の試験の晩の回し（上の allTestsVerdict の注）
    id: "all_tests_main_green",
    label: "全部の試験を晩に回して main で落ちている数が 0（門で止めた 0・7日で全部回る・既知の赤は数えない）",
    must: `exam-cache/all-tests-night.json が ${ALL_TESTS_STALE_HOURS}時間以内・main で落ちている 0（既知の赤＝tests/chrome-extension/_known-red.json と scripts/hooks/lib-tests-known.json の knownFail は名前を出すだけで数えない）・門で止めた 0・7日で回っていない 0`,
    owner: "作業員W1",
    next: "落ちている: exam-cache/all-tests/out/<名>.txt の終わりの80行と朝の1行の「最後の変え」を見て、試験が古いのか（当て方を今の決まりに）コードが壊れたのか（直す）を分ける。門で止めた: scripts/lib/all-tests-excluded.json に訳（db・net・env・llm・child_env・heavy）つきで足す。古い: night-out の「全部の試験を1回」の段を見る（手で: npx tsx scripts/all-tests-night.ts --budget-min=40）",
    kb: ["02bcc683"],
    ledgerItem: 1709,
    judge: (f) => allTestsVerdict(f.allTests, f.nowMs),
  },
  {
    // 2026-12-25 作業員W1（台帳 #1709・統括役 12/25 05:36「changed-tests が回るたびに…1行・流れの点検に main の頭の sha に記録があり NG 0 の行」）: 上の changedTestsVerdict の注
    id: "changed_tests_main_head",
    label: "合流の後に変えたファイルの試験を回し、main の頭で NG 0（changed-tests の記録）",
    must: "exam-cache/changed-tests/runs.jsonl に origin/main の頭（または頭の祖先で、その後にコードと試験の変更が無い sha）の記録があり NG 0・時間切れ 0",
    owner: "統括役",
    next: "合流の後（tsc の直しのコミットの後も）に npx tsx scripts/changed-tests.ts --base=<合流の前の sha か前の記録の sha> を回す（回すと記録が1行増える）・NG は1行ずつ: 試験が古いのか（当て方を今の決まりに）コードが壊れたのかを分けて直す",
    kb: ["02bcc683"],
    ledgerItem: 1709,
    judge: (f) => changedTestsVerdict(f.changedTests),
  },
  {
    // 2026-12-30 統括役（流れの点検 9:38・台帳 #2113・KB 9e0ef8e5「ボトルネックは見つけ次第埋める」）: 関所の5本（gate_tests_green）は GitHub で main への push の後にしか回らず、
    //   changed-tests は木の全部を見る関所を選ばない。12/29 の W2 の試験ファイルの (s?key) が作業員と統括役の合流の前の changed-tests（80本 OK）をすり抜け、
    //   今朝の束 e8f1521f8 で main に入ってから regex-lost-backslash で落ちた（直しは 3280e950b）。changed-tests が GATE_TESTS を毎回先に回し、記録に関所の欄を書く＝ここで見る
    id: "gate_tests_before_merge",
    label: `合流の前に関所の${GATE_TESTS.length}本を回している（changed-tests が毎回関所を先に回し、main の頭の記録で関所 NG 0）`,
    must: `main の頭の changed-tests の記録に関所の欄があり、関所 ${GATE_TESTS.length}本（scripts/lib/changed-tests.ts の GATE_TESTS＝gate-tests.yml の for）を回して NG・時間切れ 0。GitHub の関所は push の後にしか回らない＝合流の前に見る所はここ`,
    owner: "統括役",
    next: "関所 NG: 合流の前に直す（落ちた試験を手元で流す・直してから changed-tests を回し直す）。本数が足りない: --no-gate を外して回し直す・関所の試験の置き場を見る。欄が無い: 12/30 より前の版の記録＝次の合流で今の版の changed-tests を回す。名簿が yml とずれた: GATE_TESTS と gate-tests.yml の for を揃える（changed-tests.test が止める）",
    kb: ["9e0ef8e5", "02bcc683"],
    judge: (f) => gateBeforeMergeVerdict(f.changedTests),
  },
  {
    // 2026-12-25 作業員W1（台帳 #1719・統括役 12/25 08:05・KB b8320f9a「作ったまま止まる形」）: 作業員D の 12/10 の晩の台本5本が晩の予定に無く、朝の quality-chain-health の
    //   「書いていない」の赤が 12/11 から出たまま誰も拾わなかった（朝の1枚の中の1行で、流れの点検にも台帳にも上がらなかった）。朝の点検を晩ごとに当て直し、
    //   ①書いた・②遡りが進んだの赤が CHAIN_RED_NIGHTS 晩続いたら赤（台帳の1行は flow-ledger-sync・同じ題は1行）。2晩までは緑のまま何晩目かを出す
    id: "quality_chain_jobs_3nights",
    label: "質の仕組みの晩の数え（差の根本の層・ブレインの手が文で消える型・AIX のボタン比べ・最終チェックの健康・AIX の文が弱いボタン・下書きの頭）が毎晩書き、遡りが進む",
    must: `朝の quality-chain-health の①（昨夜 quality_daily に書いた）と②（遡りの印が前の晩より進んだ・済みは良し）の赤が ${CHAIN_RED_NIGHTS}晩続かない（晩の費用0の仕事 qualityChainNightSteps の5本＋作業員F の差の根本の層）`,
    owner: "作業員W1",
    next: "書いていない: exam-cache/night-out/<晩>/ のその段（ブレインの手が文で消える型 ほか5本・差の根本の層）の終わりの行＝終わりの番号 1 は読みが途中で落ちて書かなかった（印は進めない）・「昼は数えない」は晩の鎖が8時を過ぎた。遡りが進まない: quality_daily の brain_dir_loss:cursor・aix_root:progress・root_layer:progress の detail（done・oldest）。手で: npx tsx --env-file=.env.local scripts/audit-brain-direction-loss.ts --days=30 --write --backfill（22時以降）。止めている: QUALITY_CHAIN_NIGHT を戻す",
    kb: ["b8320f9a", "9e0ef8e5"],
    // 合流の日は 12/10 から15晩止まったままの赤（今夜の晩の鎖が初めて流す）＝その作業の #1719 に結ぶ（開いている間は流れの点検の台帳の行を新しく作らない・閉じた後の赤は新しい1行）
    ledgerItem: 1719,
    judge: (f) => qualityChainVerdict(f.qualityChain, "jobs"),
  },
  {
    // 2026-12-25 作業員W1（台帳 #1719）: 同じ朝の点検の③（上位の型が台帳の行になったか・行が7日止まらないか）と④（段上げした直しの効き目）。台帳の口は1晩 QUALITY_CHAIN_LEDGER_MAX 行・持ち主は統括役
    id: "quality_chain_ledger_3nights",
    label: "質の仕組みの数えの上位の型が台帳の行になって動き、段上げした直しの効き目が測れる",
    must: `朝の quality-chain-health の③（上位5の型に台帳の行「材料に下げる: <鍵>」「AIX の根本: <鍵>」がある・その行が7日止まらない）と④（段上げから7日で30日の件数が減った）の赤が ${CHAIN_RED_NIGHTS}晩続かない`,
    owner: "統括役",
    next: `行が無い: 晩の --ledger の口（1晩 ${QUALITY_CHAIN_LEDGER_MAX}行まで・持ち主 ${QUALITY_CHAIN_LEDGER_OWNER}・上限の外は次の晩）が回ったかを night-out の段の「台帳: 足した・受け持ち済み・次の晩へ」で見る（①の行が赤ならそちらが先）。7日止まった行: 持ち主に割り振る（作業員D の行は誰も拾わない）。効いていない直し: その鍵の直しを戻すか型を細分化する`,
    kb: ["9e0ef8e5"],
    judge: (f) => qualityChainVerdict(f.qualityChain, "ledger"),
  },
  {
    // 2026-12-25 作業員W2（#1704・統括役 12/25 06:52 ⑤「流れの点検の『輪の効き』の行（確かめた本数／on の本数・50% 未満で赤）」）: 毎晩の全部 on の組を流しても、
    //   1本ずつのスイッチの効きが決まらず段上げにも台帳にもつながらなかった（朝の audit-night-results は「判定 0・断った 0（判定の組が無い）」）。確かめた＝効きあり＋効きの外れ・
    //   on＝一番新しい寄せられる晩の全部 on の候補。赤は #1704 の行に結ぶ（印なし・届いていない・寄せられない・まだ少ないのどれが多いかを訳に出す）
    id: "switch_effect_loop",
    label: "輪の効き: 全部 on の組で効きを確かめたスイッチが候補の半分以上（効きあり・効きの外れ）",
    must: "朝の audit-night-results の判定の控え（exam-cache/switch-effect-verdict.json・36時間以内）で 確かめた本数／全部 on の候補の本数 ≧ 50%",
    owner: "作業員W2",
    next: "印なしが多い: 候補に印（SWITCH_TARGET_MARK・書き手の表・SWITCH_REACH）を足す（audit-switch-marks）。届いていない: #1695 の届きの点検。寄せられない: 1本ずつの組か --bisect。まだ少ない: 晩を重ねる（1晩は揺れか本物か分からない）。測れない（効きなしに数えない・候補の一覧の measured=false の晩だけ）: 親を on にする組か、コードの既定の読み方を直す（#2265・#2267）。控えが無い・古い: 朝の audit-night-results の出力（係の置き場 night-out の audit-night-results-morning）と EXAM_SWITCH_EFFECT",
    kb: ["a42e7458"],
    ledgerItem: 1704,
    judge: (f) => switchEffectFlowVerdict(f.switchEffect, f.nowMs),
  },
  {
    // 2026-12-25 作業員W1（台帳 #1701 ③・統括役 12/25 09:30）: 分野の今の決まりのまとめは週1回（月曜 04:40 JST の /api/cron/design-knowledge）だけ作られ、
    //   英語の分野の古い行（11/13）が同じファイルに勝って4分野のファイルが空の版のまま 11/14 からコミットされていた・12/21 より後の P0/P1 の決めがどのまとめにも
    //   入っていなかった＝作業の前に読む今の決まりに今週の決めが届かない（根本①）。直しは kb-digest --write の「まだ週のまとめに入っていない新しい決まり」の塊。
    //   赤の線（kbDigestVerdict の注）: 入っていない P0/P1 の一番古い行が 8日を超えた＝週の整理が1回抜けた（動いていれば遅くとも7日で入る・1日の遅れは許す）／
    //   分野のまとめの行が無い・作った日が無い。本数は赤にしない（決めの多い週は正しく多い）。横断の P1（どの分野にも当たらない）は #1701 (i) から全部のファイルに出す＝P0 と同じく数える
    id: "kb_digest_fresh",
    label: "分野の今の決まりのまとめ（memory/rules_digest_<分野>.md の元）に、週の整理より後の P0/P1 の決めが長く残らない",
    must: `design_rules_digest の分野（AREAS の8つ）ごとに行があり作った日がある・まだ週のまとめに入っていない P0/P1 の一番古い行が ${KB_DIGEST_STALE_DAYS}日以内（週1回の整理が抜けていない）`,
    owner: "作業員W1",
    next: `${KB_DIGEST_STALE_DAYS}日を超えた: /api/cron/design-knowledge の回の記録（cron_run_logs）と Vercel の記録で月曜 04:40 の回が落ちたかを見る→落ちていれば統括役がその回をもう1回回す（週の整理と同じ退役も入るので手元の kb-curate --apply では代えない）→ scripts/kb-digest.ts --write で memory/ に写してコミット。分野の行が無い: buildDigest の AREAS と cron の分野の並びを見る。どの時も作業の前は scripts/kb-digest.ts --write の後のファイル（終わりの「まだ週のまとめに入っていない新しい決まり」の塊）を読む`,
    kb: ["9e0ef8e5"],
    judge: (f) => kbDigestVerdict(f.kbDigest, f.nowMs),
  },
  {
    // 2026-12-25 作業員W1（台帳 #1723・#1701 の束の (4)・統括役 12/25 09:26）: 今朝 #1723 で開いた竹内さんの頼みを全部見ると 107行が持ち主なし／もういない作業員の物で、
    //   31行が答え待ち（waiting_owner）なのに竹内さんへの問いが1つも無かった（12/23 の棚卸しで済み・置き換えと判定→竹内さんなしで閉じない決まりで止まり、問いを作る人がいなかった）。
    //   赤の線（ownerRequestVerdict）: ① 閉じた段（done・dropped・on・passed）の外で、持ち主が今いる人（直近の work_log の actor＋統括役・「W2」と「作業員W2」は同じに見る）でない
    //   ② waiting_owner なのに、開いた問いが指していない（問いの source_ref の #id・行の next_step の問いの頭8字・行の owner_question_uuid のどれも無い）。どちらも1行から赤（数と例の id を why に）
    // 2026-12-25 作業員W2（台帳 #1754・統括役 12/25 23時台）: ③ todo のまま動いていない頼み。#1585 は W2 の todo のまま34時間止まっていたのに①②に当たらず緑だった。
    //   作った時・最後の更新・next_step の追記の印（[月/日 時:分）のいちばん新しい時から P0/P1 は24時間・P2 以下と段の無い行は72時間を超えた todo の行を1行から赤
    id: "owner_request_managed",
    label: "竹内さんの頼み（台帳の origin=owner_request）が、持ち主のいないまま・問いのない答え待ちのまま・todo のまま止まって残らない",
    must: `閉じていない竹内さんの頼みは全部、今いる人（直近${PEOPLE_WINDOW_HOURS}時間に work_log に出た人＋統括役）が持ち主・waiting_owner の行は全部、開いた竹内さんへの問い（owner_questions の open）が指している・todo の行は作った時か最後の更新・追記から P0/P1 は${STALE_TODO_HOURS_P01}時間・P2 以下は${STALE_TODO_HOURS_P2}時間の内に動く`,
    owner: "統括役",
    next: "① 持ち主が今いない行: 統括役が今いる作業員か統括役に振り直す（竹内さんなしで閉じない）。② 問いのない答え待ち: 竹内さんに聞く事（済みにしてよいか・合流してよいか・決め）が残っていれば問いを作って source_ref に #<id> を書く。竹内さんでなくほかの行の完成を待つだけなら waiting_owner をやめ、待つ先の #id を next_step に書く（どの段にするかは統括役が決める）。③ todo のまま止まった行: 持ち主が始める（段を building に）か、まだ始めない訳と待つ先の #id を「[月/日 時:分 誰]」の印で next_step に追記する（順番を組み直した時も追記する・持ち主が手一杯なら統括役が振り直す）",
    kb: ["9e0ef8e5"],
    ledgerItem: 1723,
    judge: (f) => ownerRequestVerdict(f.ownerRequest),
  },
  {
    // 2026-12-25 作業員W2（台帳 #1721・P0「当てはめの輪」・統括役 12/25 10時台・KB 52a707ff・物差し f5a47e76）: 竹内さんの番に、その番より前の流れだけを渡して
    //   次の一手（上位3つ）と行き先を当て、部品を1つずつ足した段（P0 流れだけ→P1 地図の位置→P2 過去の事例→P3 AIX の辞書→P4 手元の材料）で同じ番に繰り返す輪。
    //   今までは当てはめの試験が表示だけで、回した記録の置き場も見張りも無かった＝どの部品が一致を上げるかが晩ごとに積もらない。
    //   赤の線（fitLoopVerdict）: 一番新しい晩の1行が 36時間より古い／数えた番が 30 未満（途中で止まった回）／読めない答えが 2割を超えた。まだ1回も回っていない間は「？」
    //   2026-12-30 作業員W2（#2107）: P0 と P1 を回した晩なのに駅×竹内さんの一手の表（晩の1行の st）が無い＝古い版のコードで回した晩も赤（P1 を回さない晩は待たない）
    id: "fit_loop_nightly",
    label: "当てはめの輪: 竹内さんの番に段ごとの部品を足して次の一手を当てる回が毎晩回り、晩ごとの1行が残る",
    must: `exam-cache/fit-loop/runs.jsonl の一番新しい行が ${FIT_LOOP_STALE_HOURS}時間以内・数えた番が ${FIT_LOOP_MIN_TURNS}番以上・読めない答えが ${Math.round(FIT_LOOP_PARSE_FAIL_LINE * 100)}% 以下・P0 と P1 を回した晩は駅×一手の表（#2107）が晩の1行にある`,
    owner: "作業員W2",
    // 2026-12-30 作業員W2（#1721 (3)・統括役 12/30 15時台の決め「毎晩の仕事に入れる」）: 係が晩の初めに自分で積む（scripts/lib/fit-loop-auto.ts）・赤の1行に係の印の訳
    next: "古い: 係が晩の初めに自分で積む（#1721 (3)・既定 on・止める EXAM_FIT_LOOP_AUTO=off）＝1行の終わりの「係の印」（exam-cache/fit-loop/auto/<晩>.json）の訳を読む: held＝試験の OpenAI の晩の残りが最低の分（30番）に届かない（2晩続いたら統括役が昼の OpenAI の試験の積みを減らす）・failed＝--add の断り・human＝人が積んだ・印が無い＝係が窓（JST 22〜2時）に動いていない。番が少ない: 1行の「止めた」（上限の手前・夜の窓の終わり・DB が続けて読めない）と「飛ばした番」（db・error・pos・docs・pii・id）を見る。読めない答えが多い: rows.jsonl の err を数え、指示文の版（sys）と答えの読み（parseFitAnswer）の食い違いを直す",
    kb: ["52a707ff", "f5a47e76"],
    ledgerItem: 1721,
    judge: (f) => fitLoopVerdict(f.fitLoop, f.nowMs),
  },
  {
    // 2026-12-25 作業員W2（台帳 #473「自己改善の統括」・統括役 12/25 08:30 #1723 の完了の条件「12/24〜12/30 の7日で朝の自己改善が毎日回り、quality_daily の core の行が毎日入る事を
    //   改善の流れの点検で確かめてから竹内さんに確認して閉じる」）: 走ったか（morning_report_daily・self_improve_success_26h）と落ちた節（self_improve_sections）は見ていたが、
    //   書いた芯の行そのものを見る行が無かった（metrics_flowing は全部の行の数＝芯の 70行ほどが消えても 1,600行の半分を割らない）。12/19〜22 は芯の行 0・12/23 63・12/24 65・12/25 72
    id: "core_rows_daily",
    label: "毎朝の自己改善の芯の物差し（quality_daily の core:）が毎日入り、前の日の物差しが欠けていない",
    must: `core: の行の一番新しい日が JST の今日か昨日・その日の行が前の7日の多い日の半分以上・前の日にあった core: の物差しが ${CORE_ROWS_LOST_LINE}つ以上は欠けていない`,
    owner: "統括役",
    next: "入っていない: 上の self_improve_success_26h と morning_report_daily で朝の自己改善が走ったかを見る（走っていなければそちらを直す）。走ったのに少ない・欠けた: self_improve_sections の落ちた節と、欠けた物差しの名前で scripts/self-improve.ts の書く所を探し、22時以降に self-improve.ts（--write なし）で誤りを読む（9〜22時は重い読みをしない）",
    kb: ["9e0ef8e5"],
    ledgerItem: 473,
    judge: (f) => coreRowsVerdict(f.coreRows, f.nowMs),
  },
  {
    // 2026-12-25 作業員W2（竹内さん 12/24「ちゃんと本番に反映されるっていうつなぐ部分。ここもちょっと重点的に」KB 4a34cb19・作業の完了はマスト KB c6a9eb08）:
    //   作業員が sha で報告した直しが main に入るか、統括役が入れないと書くまでを sha で見る（scripts/lib/merge-wait.ts）。12/25 18時: 12/24 に報告した 15本が 23〜38時間
    //   main に無いのに、見る行が無かった（台帳は作業の段・W1 の本番までの道の地図 #1641 はスイッチの名で見る＝スイッチの無い直しは見ない）
    id: "worker_merge_wait",
    label: "作業員が sha で報告した直しが main に入る（入れない物は統括役が理由と一緒に書く）",
    must: `作業員が work_log に sha で報告してから ${MERGE_WAIT_HOURS}時間を過ぎても origin/main に入っていない sha が 0（統括役の行で sha のすぐ後に 入れない・見送り・保留・取り下げ・代わり と書いた sha は数えない。作り直しは前の版だけ外し、新しい版は待ちに数える＝新しい版の sha を書くまで前の版も外さない。commit_ref が空で本文に「<sha>（枝 w1-…」と書いた報告も数える）`,
    owner: "統括役",
    next: "理由の一覧の sha を 合流／入れない に分ける。「合流の枝で push 待ち」の物は、その合流の枝（tmp-merge-*）の試験と tsc の後に push。ほかの合流する物は夜の合流の列へ（merge → tsc → push → READY）。入れない物は work_log に「<sha> は入れない（理由・代わりの sha）」の形で1行（この行が読んで数えから外す）。作り直しが要る物は作業員に頼み、頼んだ行にも「<sha> は作り直し」と書く",
    kb: ["4a34cb19", "c6a9eb08"],
    judge: (f) => mergeWaitVerdict(f.mergeWait, f.nowMs),
  },
  {
    // 2026-12-27 統括役（台帳 #1949・柱8・竹内さん 12/26 0時台「途中で放棄して別のことやって…めっちゃ絶対やらなあかんことをリストに入れといてほしい」KB 8a553342・KB 9e0ef8e5）:
    //   絶対リストの赤と「1人1つの守り」は記憶の hook（~/.claude/hooks/sync-sumora-memory.js）だけが出していて、この点検（--ledger）が見なかった＝台帳に入らず、手で見ない時は見逃す。
    //   12/27 19時の見回りで手で見つけた: 柱6 の今と違う行の作り中（W1 #1943・柱6 の今は並びの一番前の #1491 作った・off）／柱の子でない試験中（#1944・#1931）／柱8 の今 #1880 の段の書き漏れ
    id: "must_do_pillar_stall",
    label: "絶対リスト（台帳の【絶対・柱N】）の今やる1つが進み、作りかけが全部どれかの柱の子にある",
    must: `柱ごとの今やる1つ（済みでない子のうち pillar_order が一番前）が、作り中・試験中なら ${MUST_DO_ACTIVE_STALE_HOURS}時間以内・作った・off／試験通過なら ${MUST_DO_MADE_STALE_HOURS}時間以内に進んでいる（progress_at・無ければ作った時刻。今の blocker の頭に「待ち: MM/DD HH:MM 何の数」（JST）があれば、その時刻＋${MUST_DO_WAIT_GRACE_HOURS}時間までは待ち＝赤にしない・時刻なし／崩れ／${MUST_DO_WAIT_MAX_AHEAD_HOURS}時間より先は赤のまま・#2083）／未着手の今の持ち主に作り中か試験中が1本ある／柱の持ち主と今の持ち主の作り中（building）が1人1本／その人たちの作りかけ（building・testing）が全部どれかの柱の子／作り中の行と同じ柱の今が置いて行かれていない（未着手・作った・off・試験通過のまま別の子を作る＝並びか段がずれている）`,
    owner: "統括役",
    next: "進まない今: 持ち主に何で止まっているかを聞き、試験に積むか、竹内さん待ち・詰まったに段を直して理由を書く。予定の時刻のある数待ちなら blocker の頭に「待ち: MM/DD HH:MM 何の数」と書く（その時刻＋6時間まで待ちと出る・過ぎたら数を読んで進めるか次の時刻を書き直す）。手が空いている: その人の今やる1つを渡す。1人1つを越えた: 今やる1つ以外に「ここまで済み・続きはここから」を書いて todo に戻す。柱の子でない作りかけ: parent_id と pillar_order を付けて柱の子にする（新しい頼みは柱の子に）。今と違う行の作り中: 置いて行かれた今を試験に積むか段を直す・作っている方が先なら pillar_order を前にする",
    kb: ["8a553342", "9e0ef8e5"],
    judge: (f) => mustDoPillarVerdict(f.mustDo, f.nowMs),
  },
  {
    // 2026-12-24 W2（統括役の頼み）: 12/23 の晩は係の関所が cmd の依頼を数えずに「入る」と言い続けた（上の examNightCostVerdict の注）
    id: "exam_night_cost_cap",
    label: "晩の試験の実費が晩の上限（全員で $10・竹内さんの決め）を越えていない",
    must: "前の晩と今晩の試験の実費（exam_cost_by_night＝係＋手元＋ほか・OpenAI の夜の2つ目の目と試験の OpenAI の余り＝実の支払いが増えない分は除く・12/26 a92080dd）が EXAM_NIGHT_CAP_USD（既定 $10）以下",
    owner: "統括役",
    next: "越えた晩の名札ごとの上位を scripts/audit-exam-cost-daily.ts --nights=2 で見る。係（main）なら関所が数えていない依頼の形（cmd の --cap-usd・夜の基準）を exam-cost-gate.nightJobOf に足す。手元（own）なら係を通さずに流した人に係の列（exam-conductor --add・--cap-usd 付き）で積み直してもらう。今晩が途中で越えたら、まだ流れていない依頼を withdrawn へ",
    judge: (f) => examNightCostVerdict(f.examNightCost, f.nowMs),
  },
  {
    // 2026-12-26 作業員W2（#1764 ②・竹内さん 12/26 0時「根本的な部分をちゃんと磨いて、改善していくっていう仕組みと土台を整える」・KB 4c9a9e9a・8a553342 柱1）:
    //   近い過去の番の表（conductor_turn_vectors）のバックデータの列が埋まり、毎朝数えている（scripts/lib/backdata-red.ts の注）
    //   置き場所: 晩の試験の実費の行の後・研究の型の行（配列の最後）の前（ほかの行の隣り合わせの試験を崩さない）
    id: "backdata_turns",
    ledgerItem: 1764,
    label: "近い過去の番の表のバックデータ（地図の位置・手元の印・一手・次に起きた事・結末・向き）が埋まり、毎朝数えている",
    // 2026-12-26 03時台 W2（#1736 の見張り 2c1527cc4）: must と next に AIX の番のボタン＋ピッカー（backdata:aix_pickers:keyed）の2つを足した
    // 2026-12-26 昼 W2（#745）: must と next に逆算の計画（backdata:plan:filled・赤の線は scripts/lib/backdata-red.ts）を足した
    must: "quality_daily の backdata:* が1日以内（朝の鎖 BACKDATA_DAILY_MORNING_STEP が毎朝書く・#1960）・表の行の埋まり 95% 以上・竹内さんの番のうち表にある割合が前の7日の高い時から5点より下がらない・表の最後より後で表に無い竹内さんの番 0・結末が台帳と食い違う行 5% 以下・AIX の番のうちボタン＋ピッカーにつながらない番 5% 以下・鍵がある割合が前の7日の高い時から5点より下がらない・今の版の行（20行以上）で駅が申込の手前の本線の行のうち逆算の計画がある割合 90% 以上（#745）",
    owner: "作業員W2",
    next: "行が無い・古い: 朝の鎖の scripts/audit-backdata-daily.ts --write（exam-night-jobs の BACKDATA_DAILY_MORNING_STEP）が落ちた＝night-out の audit-backdata-daily-morning の出力と係の log を見る（鎖から外れていないかは scripts/lib/__tests__/flow-read-writers.test.ts が止める）。埋まりが落ちた・結末の食い違い: scripts/fill-turn-backdata.ts --apply を夜に（同じ版は飛ばす・結末は20時間ごとに埋め直す）。表の後の番: 近い過去の番の表の作り（cron conductor-turn-vectors）と書き手の印（messages.staff_writer）を見る。ピッカーにつながらない: 夜に scripts/turn-pickers.ts --fetch → --run の後で fill-turn-backdata --apply（写しの turn-pickers.jsonl を新しくする）。鍵の割合が落ちた: 押した記録 aix_usage_logs.picker_choices に主のピッカーの値が残っているかを見る。逆算の計画が埋まらない（#745）: fill-turn-backdata の出力の「逆算の計画（#745・その番の時点）」の行と「登録の条件のある会話」の数を見る（scripts/lib/turn-backplan.ts の turnBackplanOf が null を返す訳）",
    kb: ["4c9a9e9a", "8a553342"],
    judge: (f) => backdataFlowVerdict(f.backdata),
  },
  {
    // 2026-12-26 統括役（台帳 #1767 ②・柱8・竹内さん 12/26 0時「手つけてないこと多い・忘れてる」・KB 5b0ed51c）: 決めたのに台帳の行が無い物を赤に。
    //   12/25 夜の DB で 30日の決め 433本のうち行の無い物が 306本。始めの表示（hook の ②）は読む人がいないと効かないので、毎朝と3時間ごとの点検でも同じ数え方で数える。
    //   赤の線（decisionLedgerVerdict）: 作って DECISION_GRACE_HOURS 時間を超え、台帳の行（kb_ids）にも札「決まりだけ」にも無い決めが1本でもある
    //   置き場所: バックデータの行の後・研究の型の行（配列の最後）の前（ほかの行の隣り合わせの試験を崩さない）
    id: "decision_ledger_row",
    label: "竹内さんの決め（設計知見の【決定】【絶対・最優先】・P0/P1）に、その日のうちに台帳の行が付いている（作る物の無い決まりは札「決まりだけ」）",
    must: `直近${DECISION_WINDOW_DAYS}日の竹内さんの決めのうち、作って${DECISION_GRACE_HOURS}時間を超えて台帳の行（work_items の kb_ids・dropped 以外）にも札「決まりだけ」にも無い物が 0`,
    owner: "統括役",
    next: "行の無い決めごとに、作る物があれば台帳に行を作る（origin=meeting か owner_request・kb_ids に決めの id・近い柱の子・柱の次にも入れる）。作る物が無い決まりは設計知見の札に「決まりだけ」を足す。同じ型が続く時は、決めを記録する口（kb-insert）で台帳の行も一緒に作る形に直す",
    kb: ["5b0ed51c", "9e0ef8e5"],
    ledgerItem: 1767,
    judge: (f) => decisionLedgerVerdict(f.decisionLedger),
  },
  {
    // 2026-12-26 作業員W1（台帳 #1786 ⑤・統括役 12/26 の OK ②）: 試験の輪が閉じているか（上の examLoopVerdict の注）。赤は #1786 の行に結ぶ（新しい行を作らない）
    id: "exam_loop_closed",
    label: "試験の外れの型が全部柱へ入り、済みにした直しの行が全部反映まで出ている（試験の輪 #1786）",
    must: `exam-cache/exam-fix-loop/latest.json が ${EXAM_LOOP_STALE_HOURS}時間以内・4つに入らない 0・柱の食い違い 0・反映が出ないのに済み 0（台帳を読めた回）`,
    owner: "作業員W1",
    next: "4つに入らない: scripts/lib/exam-fix-loop.ts の loopTypeOfMiss に型を足す（試験 scripts/lib/__tests__/exam-fix-loop.test.ts）。柱の食い違い: LOOP_TYPES の row と台帳の親（KNOWN_CHILD_PARENT）を今の台帳に。反映が出ないのに済み: その行のスイッチの部品を連携の4つ（exam-cache/exam-part-reach/latest.json）で見て、反映が出るまで済みを戻す。古い・無い: 晩の費用0の仕事（scripts/lib/exam-night-jobs.ts の 試験の輪）が流れたか night-out/<晩>/exam-fix-loop.txt を見る。手で流すなら JST 22〜9時に npx tsx --env-file=.env.local scripts/exam-fix-loop.ts --days=7 --db --prod-delay",
    kb: ["75e7121d", "9e0ef8e5"],
    ledgerItem: 1786,
    judge: (f) => examLoopVerdict(f.examLoop, f.nowMs),
  },
  {
    // 2026-12-26 作業員W2（台帳 #1834・KB 194847ce【決定】・竹内さん 12/26 14時台「時間切れのままそのまま OK にしてるんか」）:
    //   ブレインの道の時計（正本 app/lib/brain-clocks.ts）のうち物差しのある時計の時間切れが線を超えたら赤＝台帳に priority 0 の1行（ledgerItem を持たない＝自動で新しい行）。
    //   物差しがあったのに赤と台帳につながっていなかった（近い番の意見 12/25 88.9% を放っておいた）形を止める。物差しが止まった・無いも赤（見張りの0を信じない）
    //   置き場所: 試験の輪の行の後・研究の型の行（配列の最後）の前（ほかの行の隣り合わせの試験を崩さない）
    id: "brain_clock_timeout",
    label: "ブレインの道の時計（材料・入口の待ち）の時間切れが線以下で、物差しが毎朝流れている",
    must: `正本 app/lib/brain-clocks.ts の物差しのある時計（${brainClockMetrics().length}本: ${brainClockMetrics().join("・")}）の一番新しい日が${CLOCK_METER_STALE_DAYS}日以内・どれも時間切れ ${CLOCK_RED_PCT}% 以下（番が ${CLOCK_MIN_N} 未満の日は見ない・in_time は 100−値）`,
    owner: "作業員W2",
    next: "赤の時計の行（brain-clocks.ts の loses・fix）を見る。待ちを延ばす前に遅い元を数える（DB の距離 iad1 358ms・sin1 50ms＝KB 6535a5b5・順番の読み・同じ読みの重なり）。延ばすならスイッチの段で夜に off/on を比べて上げる（例 NEAR_OPINION_WAIT）。物差しが止まった: 毎朝の self-improve（scripts/audit-ext-speed-daily.ts・入口は self-improve の intake_reach）が走ったかを見る。物差しの無い時計（meter: null）は、印（digest か line_watch_turns）を足して scripts/lib/ext-speed-daily.ts に1行足し、正本の meter に名を書く",
    kb: ["194847ce", "9e0ef8e5"],
    judge: (f) => clockTimeoutVerdict(f.brainClocks),
  },
  {
    // 2026-12-26 作業員W2（台帳 #1835 ③「詰まりそうな所（窓・時間切れ・数えるだけで行が無い）を先に見つける見張り」・柱1・竹内さん KB 2c377b1d「ボトルネックになるであろう部分は土台作って」）:
    //   本番の完成の目安（reply_match_28d・28日・30番から判定）は竹内さんの番が 12/21 から0で、新しい番が0のままなら主の日 2027-01-07 に 20番＝「番が少ない」で止まる。
    //   止まる日を前もって数え、その14日前の線までに替わりの全部の記録の物差し（#1835 ① の夜の回の文の番）がそろっていなければ赤＝台帳 #1835 に結ぶ。
    //   一度回した夜の回が止まった・数えるだけで行が無い（要約はあるが解いた番0・文の番0）は窓が遠くても赤。時間切れは上の brain_clock_timeout の行（重ねない）
    //   置き場所: 時計の行の後・研究の型の行（配列の最後）の前（ほかの行の隣り合わせの試験を崩さない）
    id: "owner_window_ahead",
    label: "竹内さんとの一致の物差しが窓の細りで止まる前に、全部の記録の物差しが毎晩流れている",
    must: `竹内さんとの一致の窓（reply_match_28d・${WINDOW_SPAN_DAYS}日・${WINDOW_MIN_N}番から判定）が新しい番0のままの見込みで${WINDOW_AHEAD_DAYS}日以内に${WINDOW_MIN_N}番を切る（もう切れた）なら、全部の記録の物差し（exam-cache/full-record-solve/summary.json）の文の番が${WINDOW_MIN_N}以上・要約が${SOLVE_FRESH_H}時間以内・最後の晩が${SOLVE_NIGHT_GAP_DAYS}日以内。一度回した夜の回は窓が遠くても止めない（解いた番0・文の番0＝数えるだけで行が無い、も赤）。時間切れは brain_clock_timeout の行`,
    owner: "作業員W2",
    next: "夜の回を回す（物差しの送り先 OpenAI・12/26 21:5x の B＝どの手にも --provider=openai）: full-record-solve.ts --plan --write → full-record-solve-build.ts --write → 出た係の1行を積む（余りの関所が断ったら積まずに報告）→ 朝に full-record-solve.ts --collect --write → --summarize --write。止まった時は係の exam_runs の行・results の <label>.jsonl・--collect の数（結果なし・別の晩）を見る。窓は竹内さんの番が増えれば延びる（見込みは新しい番0のまま）",
    kb: ["2c377b1d", "9e0ef8e5"],
    ledgerItem: 1835,
    judge: (f) => ownerWindowAheadVerdict(f.ownerWindow, f.nowMs),
  },
  {
    // 2026-12-26 作業員W2（台帳 #1887・柱1・統括役 12/26 19時20分「問題集の欄 thoughts/decisions/strategy の数を spec.json と比べて流れの点検に出す」・KB 70417c22）:
    //   問題集（problems.json）は共有の置き場と前の問題を正解の欄（SPEC_KEYS）の hash で選ぶ＝後から spec.json に足した欄は届かない（12/26 exam-night: 作戦の欄 spec 420・問題集 6／試す決め 118・7・考えの欄 0/68）。
    //   毎晩の写し（scripts/exam-problem-fields.ts）の後の数を欄ごとに見る。写さない欄（中身の印に入る）と正解の欄の古い問題は知らせるだけ。
    //   置き場所: 窓の見込みの行の後・研究の型の行（配列の最後）の前（ほかの行の隣り合わせの試験を崩さない）
    id: "problem_fields_reach",
    label: "spec.json の試す決め・作戦の欄と表の考えの欄が、毎晩の写しで問題集（problems.json）に届いている",
    must: `係の作業ツリーの ${PROBLEM_FIELDS_FILE} が${PROBLEM_FIELDS_STALE_H}時間以内・写した後に欄ごとの数が spec.json（考えは表 takeuchi_thought_problems の in_exam）と同じ（足りない・違う・余る 0）・考えの表が読めている`,
    owner: "作業員W2",
    next: "止まり: 係の晩の費用0の仕事の出力（night-out/<晩>/ の問題集の欄の行）を見る。届いていない: 係の作業ツリーで npx tsx --env-file=.env.local scripts/exam-problem-fields.ts --dry で前と後の数を見てから --dry を外して流す（EXAM_PROBLEM_FIELDS=off なら写さない）。写さない欄を写すかは中身の印（前の取り置き）を作り直す事になるので統括役が決める",
    kb: ["70417c22", "9e0ef8e5"],
    ledgerItem: 1887,
    judge: (f) => problemFieldsVerdict(f.problemFields, f.nowMs),
  },
  {
    // 2026-12-26 作業員W2（統括役 12/26 21時台「⑤の流れの点検の行 exam_from_all_records を作る…#1835 の全部の記録の物差しの行が新しいか、番の数が足りているかを見る形」・
    //   「④⑦の行と同じく、最初の数が出る前は次の回待ち（？）」・KB 4b0a6d3c ⑤・2c377b1d）: 部品⑤の物差しの行（決まりと試験は scripts/lib/exam-all-records-flow.ts）。
    //   読みは owner_window_ahead と同じ1回（ownerWindow.solve）。窓の見張り（窓が遠ければ数が足りなくても緑）と違い、ここは物差しが今そろっているか（窓に関わらない）。
    //   ⑤の「問題も全部の記録から」（試験の問題の従業員の番が 0 か作り直し済み）はこの行では見ない（#450・be7569b1）。置き場所: 問題集の欄の行の後・研究の型の行（配列の最後）の前
    id: "exam_from_all_records",
    label: `試験の物差しが竹内さんの全部の記録から毎朝出ている（全部の記録の物差しの要約が新しく・文の一致と一手の一致の番がそれぞれ${EXAM_ALL_RECORDS_MIN_N}番以上）`,
    must: `夜の回（full-record-solve・係の順番待ち）が毎晩回り、--collect --write → --summarize --write の要約（exam-cache/full-record-solve*/summary.json）が${SOLVE_FRESH_H}時間以内・最後の晩が${SOLVE_NIGHT_GAP_DAYS}日以内・文の番と一手の番が${EXAM_ALL_RECORDS_MIN_N}番以上。最初の数が出る前（12/27 の正午まで）は次の回待ち`,
    owner: "作業員W2",
    next: "要約が無い・古い・行が増えない: 係の exam_runs の full-record-solve の回の rc と、朝の --collect --write・--summarize --write の rc を見る（落ちていれば作業員W2 へ）。番が足りない: 1晩の上限（FULL_RECORD_SOLVE_CAP・既定 120）で次の晩に足す（その晩の試験の合計の内）",
    kb: ["2c377b1d", "4b0a6d3c"],
    ledgerItem: 1835,
    judge: (f) => examFromAllRecordsVerdict(f.ownerWindow === undefined ? undefined : f.ownerWindow === null ? null : { today: f.ownerWindow.today, solve: f.ownerWindow.solve }, f.nowMs),
  },
  {
    // 2026-12-27 作業員W2（台帳 #1698 頼み5・統括役 12/27 6時台「流れの点検には、前の晩の組の試験で、片方の脚だけ欠けた問題が 0 を1行で足してください。
    //   results のフォルダを流れの点検から一覧で読むのは遅いです。DB に置いて読む形にしてください。赤の型は stall-types.ts の表にも1行」）:
    //   組の試験で最初に流れた脚だけ鍵が要る読み（近い竹内さんの番・番の形・書き方の例）が欠け、後の脚だけ材料が揃う＝比べが不公平（12/24〜12/27 の欠けのある10本は全部最初の脚）。
    //   係が依頼の終わりに脚ごとの欠けを quality_daily exam_matmiss:leg に書き（exam-conductor の finish）、ここは DB の1回の読みで判定する晩（JST 4時からその晩）を数える。
    //   どの脚でも欠けた・1本だけ流れて欠けた・欠けた読みが書き方の例だけ（下ごしらえで作れない物）は数だけ出す。置き場所: 全部の記録の物差しの行の後・研究の型の行（配列の最後）の前
    id: "exam_matmiss_one_leg",
    label: "前の晩の組の試験で、片方の脚だけ鍵が要る読みが欠けた問題が 0（先に流れた脚だけ材料が無い比べが無い）",
    must: `判定する晩（JST 4時からその晩・それまでは前の晩）の quality_daily ${MATMISS_LEG_METRIC}:<係の通り道>（scope all・1晩1行の detail.legs）の脚のうち、同じ写しの日に同じ問題を流した脚で、欠けた脚と欠けずに流れた脚の両方がある問題が 0（欠けた読みが書き方の例だけの問題は作れない物として数えない）`,
    owner: "作業員W2",
    next: "赤: 例に出た脚の依頼（係の conductor.log の「近い番の頼みの下ごしらえ（#1698・依頼の env）」の行）で下ごしらえが流れたか・上限で切れたか・EXAM_NEAR_PREP_JOBS=off かを見る（流れていない＝係の版が古い・起動し直していない）。本物の外れの表（rt-main／rt-on）は表の台本が自分で下ごしらえする＝係の記録には出ない: results/<表の名>.out.log の「近い番の頼みの下ごしらえ（#1698）」の行（2026-12-31 から env ごとの数＝main の env N・全部 on の env N）と、下ごしらえの1行の「流れた印 N問（env の指紋）」を見る（12/30 の晩は版だけで数え、同じ日に別のスイッチの組で流れた 15問を飛ばした・#1698）。下ごしらえが流れたのに欠けた問題は、欠けた読みの名（detail.legs の脚の missNames）で LLM の答え次第の読みかを分け、下ごしらえのログ（results/near-prep/<依頼>.log）で近い番の意見が end=emb（状況の文の埋め込みが録音に無く読みまで届かない・12/27 tml-off-1227 の6問）かを見る。？: 係の版（#1698 頼み5）と EXAM_MATMISS_LEGS を確かめる・写しを使う試験が無かった晩は ？ のまま",
    kb: ["a42e7458", "9e0ef8e5"],
    ledgerItem: 1698,
    judge: (f) => matMissOneLegVerdict(f.matMissLegs, f.nowMs),
  },
  {
    // 2026-12-28 作業員W2（#1966 ⓪-0・竹内さん 12/28 1〜2時台「地図の枝もしっかり整備してそろえていく」「ゴール申込で細かく整えるように／見つかった穴改善していくし土台ちゃんと整えるように／
    //   仕組として強化していく」・KB 45d76c58・11265fa3・87b038bd・統括役 12/28 2時台「赤なら check-improve-flow が台帳に自動で行を立てる（#1959 と同じ形）」）:
    //   地図の枝とステータス（駅＋細かい状態）の毎朝の物差し backdata:map:*（数え方 scripts/lib/map-check.ts・赤の線 scripts/lib/map-red.ts・朝の鎖の audit-backdata-daily --write が書く）。
    //   赤は #1966 に結ぶ（ledgerItem・開いている間は流れの点検の行を新しく作らない＝同じ作業を2行にしない・閉じた後の赤は新しい行）。map の行が無い日は ？（止まりの赤は backdata_turns の行が出す）。
    //   12/28 3時台 統括役「結び先を2つに分けてください」: 地図の作りの赤はこの行（#1966）・先読みの赤（次の駅の当たり 対 素朴な基準）は次の行 map_foresight（#1964 指標の作り手）。
    //   置き場所: 片方の脚の行の後・研究の型の行（配列の最後）の前（ほかの行の隣り合わせの試験を崩さない）
    id: "map_branches",
    ledgerItem: MAP_RED_LEDGER.build, // #1966
    label: "地図の枝とステータス（駅＋細かい状態）が DB でそろい、ゴール（申込）に向けて毎朝数えている",
    must: "quality_daily の backdata:map:* で、対象の番の駅なし 2% 以下・細かい状態なし 20% 以下・その駅にも分かれ道にも置けない状態 10% 以下・細かい状態も「無しでよい訳」も無い駅 0・地図の正本に無い名前 0・細い枝（枝の正本＝駅×場面・5番未満）にいる番 20% 以下・ゴールの手前（内覧後・申込準備）の竹内さんの番が全部表にある・送信から2分より離れた記録の番への結び 0・記録の番に当たらない行が前の日より増えない（次の駅の当たりは map_foresight）",
    owner: "作業員W2",
    next: "駅なし: 写しの pin を今の全部の記録から作り直して fill-turn-backdata（#1961）・遅い返事の番は送信の時刻 ±2分で結ぶ（#1966 ⓪-0 の後）。細かい状態の無い駅: ⓪-1（物件ピックアップ・内覧予定を先に）。置けない状態: ⓪-2 の形の比べ（駅の下に入れ子／駅×話題の2つの軸・網の形）。正本に無い名前: ⓪-3 の名前の辞書。ゴールの手前の抜け: ⓪-4。細い枝: ⓪-5（細かく持ち、引く時は戻す）。送信から離れた結び・記録に当たらない行の増え: 結びの正本 turn-backdata.tableTurnLinksOf（#1996・送信 ±2分・送信の時刻が無い行だけお客様の通から7日）の訳 no_turn_near・collision・no_send_at と全部の記録の作り直しを見る",
    kb: ["45d76c58", "87b038bd"],
    judge: (f) => mapFlowVerdict(f.backdata, "build"),
  },
  {
    // 2026-12-28 作業員W2（#1966 ⓪-0 → #1964・統括役 12/28 3時台「先読みの赤（1手先・2手先 対 素朴・申込に届いた割合）→ #1964（指標の作り手）」
    //   「会話ごと除いて数えた件…#1964 の芯の数え方も、この会話ごと除く形にしてください」・KB b10cab56）: 地図の先読みの赤。数は同じ backdata:map:next1・next2（map-check.nextHitOf）。
    //   比べられる行（分母 50 以上・素朴な基準がある）が無い日は ？。申込に届いた割合（backdata:map:reach）は今は数だけ（赤の線なし・当てはまりは #1964 の Brier で見る）
    id: "map_foresight",
    ledgerItem: MAP_RED_LEDGER.foresight, // #1964
    label: "地図の先読み（駅＋細かい状態からの次の駅の当たり）が素朴な基準（駅だけ）を上回っている",
    // 2026-12-29 作業員W2（#1966 ⑤・統括役 12/29 12時台の決め「赤は「読む段が駅でなく、素朴を下回る時」だけ」・KB 12f57af9）: value は読む段（1手先 駅×場面・2手先 駅）の数（map-check@2）。
    //   読む段と value の段の食い違いも赤（統括役が入れてよいとした W2 の地図の案）。前の版の行（value_level なし）は ？。題（label）は台帳 #2052 の題の鍵なので変えない
    // 2027-01-01 作業員W2（#2098 ⑧・KB b1092e9e が b10cab56 を置き換える・map-check@3）: value は時刻そろえ（その番の時に本番が読めた表だけ・夜の作り直しの遅れ・
    //   同じ会話の前の番は使う）。古い数え（その会話を除く）は行の detail.loo に参考として並べる（赤は当てない）。線と比べ方（読む段・素朴・食い違い）は同じ
    must: "quality_daily の backdata:map:next1・next2 で、次の駅の当たりを読む段（1手先 駅×場面＝分けて測る・2手先 駅だけ）で数え（時刻をそろえて数える＝その番の時に本番が読めた表だけ・数の足りない段は駅→全部へ戻す・分母 50 以上）、読む段が駅でない手先は素朴な基準（駅だけ・同じ表・同じ番）を下回らない・value の段（value_level）が読む段（read）と同じ。申込に届いた割合 backdata:map:reach は数だけ（赤の線なし）",
    owner: "作業員W2",
    next: "素朴な基準を下回る段: #1964 の指標の作り手（枝ごとの次の駅の分かれ方・申込に届く割合・止まりやすさを全部の記録から毎朝作り、数の足りる段まで戻す・芯の数え方は時刻そろえ＝KB b1092e9e）と #1966 ⓪-2 の形の比べ（細かい状態の形が2手先の見込みを悪くしていないか）。読む段と value の段の食い違い: map-shape-compare の SHAPE_READ_LEVEL と、朝の数が数える段（shapeReadHitOf・nextShape の段）をそろえる",
    kb: ["b1092e9e", "8fb3a5e7"],
    judge: (f) => mapFlowVerdict(f.backdata, "foresight"),
  },
  {
    // 2026-12-29 作業員W1（台帳 #1677 ③・統括役 12/29 9時台「両方にしてください」＝晩の鎖に1行（audit-switch-mark-places --write で quality_daily に数を書く）＋
    //   この表にその数を読む1行（書く人と読む人をそろえる・同じ sha に試験も））: 段が pct/all なのに印の置き場（app/lib/switch-mark-places.ts）の印が2日続けて0のスイッチを赤に。
    //   12/10〜24 の PROVIDER_SHADOW（影は1日約72回動いたのに、影の費用と名札が0のまま 1,028回）を2日で見つける型。表に無い on のスイッチは赤にしない（数だけ）。
    //   行がまだ無い朝（晩の鎖に入る前）は ？。置き場所: 地図の先読みの行の後・研究の型の行（配列の最後）の前（ほかの行の隣り合わせの試験を崩さない）
    id: "switch_mark_place",
    label: "段が on（pct/all）のスイッチの印が本番に出ている（印の置き場の表のスイッチで、印が2日続けて0の物が無い）",
    must: `晩の鎖の scripts/audit-switch-mark-places.ts --write が quality_daily ${SWITCH_MARK_PLACE_METRIC} を${SWITCH_MARK_PLACE_STALE_DAYS}日以内に書いていて、値（段が on なのに印の置き場のどれかが2日続けて0のスイッチの数）が0`,
    owner: "作業員W1",
    next: "赤のスイッチは、印の置き場（app/lib/switch-mark-places.ts の表と列・llm_usage_logs の名札）を書く所が本番で動いているかを見る（12/25 の PROVIDER_SHADOW は影の費用の usd と :shadow の名札の書き忘れ）。直すか段を下げる。止まった時は晩の鎖の出力（audit-switch-mark-places の行）と台本の夜の門（JST 8〜22時は書かない）を見る",
    kb: ["9e0ef8e5"],
    ledgerItem: 1677,
    judge: (f) => switchMarkPlaceVerdict(f.switchMarkPlace, f.nowMs),
  },
  {
    // 2026-12-30 統括役（#2079 の線「試験が終わるたびに1枚が出る（出ない試験 0）」）: 上の examReviewGapsVerdict の注。置き場所: 印の置き場の行の後・研究の型の行（配列の最後）の前
    id: "exam_review_every_pair",
    label: "試験が終わるたびに振り返りの1枚が出る（係が両方の頼みを終えた対で、1枚が無い・答案より古い対が 0）",
    must: `scripts/brain-exam/results の答案（${EXAM_REVIEW_GAP_DAYS}日の内）を振り返りの追いつきと同じ組み方で対にし、係が両方の頼みを終えた対の exam-cache/exam-review/<on>.json が答案と頼みの結果より新しい（終わって${EXAM_REVIEW_GAP_GRACE_MIN}分の内は数えない・流れ中と相手の無い名札は数だけ）`,
    owner: "統括役",
    next: "赤: 係の記録（exam-cache/exam-queue/conductor.log）に「振り返りの1枚（試験の後の追いつき）」の行があるかを見る。無い＝係が古い版（束が main に入っていない・exam-night を早送りしていない・係を起動し直していない）か EXAM_REVIEW_AUTO=off。「落ちた」の行がある＝その訳（時間切れ・読めない答案）を直す。手で埋める時は exam-night で npx tsx scripts/exam-review.ts --catch-up=2（読むだけ・LLM 0・DB 0）",
    kb: ["8c118a18"],
    ledgerItem: 2079,
    judge: (f) => examReviewGapsVerdict(f.examReviewGaps, f.nowMs),
  },
  {
    // 2026-12-30 統括役（#2079 の線③「同じ型が2回以上の物は柱の子の台帳の行になる」）: 中身は scripts/lib/exam-review.ts の reviewTypeLinksOf の頭（理解の書面）。置き場所: 1枚の行の後
    id: "exam_review_types_ledger",
    label: `振り返りの同じ型（${REVIEW_TYPE_DAYS}日で${REVIEW_TYPE_MIN_N}回以上）が台帳の行になっている（行の無い型 0）`,
    must: `${REVIEW_TYPE_DAYS}日の対の振り返りの1枚（exam-cache/exam-review/<on>.json）の型を追いつきと同じ crossTypesOf で束ね、${REVIEW_TYPE_MIN_N}回以上の型ごとに、#${REVIEW_TYPE_SELF_ITEM} の外の開いた台帳の行（閉じた行は型が最後に出た後に閉じた物だけ）の題か next_step に型の字（家で書くなら「届いていない:材料:*」の形）がある。直さない型は「振り返りの型: <型> は入れない（訳）」の1行で数だけ`,
    owner: "統括役",
    next: `赤の型ごとに、近い柱の子の行の next_step に「振り返りの型: <型>（数・問題の id）」の1行を足す。同じ型の行が無ければ題の頭「振り返りの1枚の同じ型（${REVIEW_TYPE_DAYS}日）:」で新しい行（origin found_gap・題の終わりに「（#${REVIEW_TYPE_SELF_ITEM} の子）」）。直さない型は「振り返りの型: <型> は入れない（訳）」と書く。閉じた行の型がまた出た＝直しが効いていない（行を開け直すか新しい行）`,
    kb: ["8c118a18"],
    ledgerItem: REVIEW_TYPE_SELF_ITEM,
    judge: (f) => reviewTypeLinksVerdict(f.reviewTypeLinks),
  },
  {
    // 2026-12-30 統括役（#2079 の線④「その行から既定 off の案が次の試験で比べられる（7日で1本以上）」）: 中身は scripts/lib/exam-review.ts の reviewTypeTriedOf の頭。置き場所: 型の行の後
    id: "exam_review_types_tried",
    label: `振り返りの型の行から出た案が${REVIEW_TYPE_DAYS}日で1本以上、型が出た後の試験で比べられた（比べられた案 0 が赤）`,
    must: `線③で型を覆った台帳の行と、その子の行（parent_id）の exam_labels に、${REVIEW_TYPE_DAYS}日の内で型が初めて出た対より後に係が終えた比べの試験（exam-queue/results/<名札>.json・tsc と合流は数えない・型が出る前の試験は次の試験でない）の名札が1本以上ある`,
    owner: "統括役",
    next: "赤: 型の行（流れの点検の exam_review_types_ledger の行あり）の案を既定 off で作って試験に積む（係が試したスイッチの行に名札を付ける）。積んだのに赤なら、案の行が型の行の子になっているか・行の exam_labels に名札があるか（無ければ work-items.ts --exam）を見る",
    kb: ["8c118a18"],
    ledgerItem: REVIEW_TYPE_SELF_ITEM,
    judge: (f) => reviewTypeTriedVerdict(f.reviewTypeLinks),
  },
  // 2026-12-30 統括役（台帳 #2006 の ⑤・竹内さん 12/28 12時台「浮いた案と止まった子を流れの点検で赤にしてやり切る」KB 44dcf315）:
  //   12/30 の昼から統括役が作業員に「#2006 へ」と言い、案を #2006 に積むだけで子の行にしていなかった（7つ・22:57 に束ねた）＝見張りが無く赤にならなかった。
  //   赤は #2006 に結ぶ（#2006 は流れの点検の題の行でないので、緑になっても閉じない＝竹内さんの頼みの行は竹内さんの確認で閉じる）
  {
    id: "map_ideas_floating",
    label: `地図の案が台帳に浮いていない（#${MAP_IDEAS_ITEM} に、一番新しい束ねの行より新しい作業員の地図の案の行が無い）`,
    must: `#${MAP_IDEAS_ITEM} の next_step で、統括役の束ねの行（頭に「統括役」・字に「束ね」）の一番上より上に、作業員の「地図の案」の行が無い（新しい行は【線】のすぐ下に入る＝上ほど新しい）`,
    owner: "統括役",
    next: `赤: 浮いた案を、受けた日に柱4 の子の行へ束ねる（同じ型が無ければ題の頭「地図の案:」・origin found_gap）。束ねたら #${MAP_IDEAS_ITEM} に「[時刻 統括役] 地図の案の束ね: …→#行」の1行。作業員の報告の最後の「地図の案:」の1行も同じ日に束ねる（#${MAP_IDEAS_ITEM} には書かせない）`,
    kb: ["44dcf315"],
    ledgerItem: MAP_IDEAS_ITEM,
    judge: (f) => mapIdeasFloatingVerdict(f.mapPillar),
  },
  {
    id: "map_children_stale",
    label: `柱4（地図の土台）の子が${MAP_CHILD_STALE_DAYS}日動かないまま残っていない`,
    must: `parent_id＝${MAP_PILLAR_ROOT} の開いた子（済み・on・取り下げの外・竹内さん待ちは数だけ別）の最後の動き（progress_at＝段・sha・試験・本番の数で動く・無ければ作った時刻）が${MAP_CHILD_STALE_DAYS}日以内`,
    owner: "統括役（持ち主ごとの次は scripts/next-work.ts）",
    next: "赤: 動かない子ごとに、同じ型は束ねる（#2006 ④・束ねた側は理由を書いて dropped）・要らない物は理由を書いて withdrawn（竹内さんの頼みは竹内さんに確かめてから）・残す物は持ち主の今やる1つの後に pillar_order で並べ、手を付けた日に段を動かす",
    kb: ["44dcf315"],
    ledgerItem: MAP_IDEAS_ITEM,
    judge: (f) => mapChildrenStaleVerdict(f.mapPillar),
  },
  {
    // 2026-12-31 作業員W2（台帳 #2061・#2060 の型「持ち方の抜け」を数で先に見つける・KB e6d3fb79 ⑤）: 中身は scripts/lib/exam-problem-decisions.ts の citeFormCounts の頭。
    //   q195 は退役した決めを日付と言葉で引くのに4つの持ち方のどれにも当たらなかった（#2060 で5つ目を足した）＝同じ抜けを、起きる前に形ごとの数で見る。
    //   赤は #2061 に結ぶ。置き場所: 柱4 の子の行の後・研究の型の行（配列の最後）の前
    id: "gold_cite_forms_held",
    label: "試験の正解の訳が決めを引く形のうち、退役の見張りのどの持ち方にも当たらない形が無い（当たらない問題 0）",
    must: `退役の見張り（exam-problem-decisions.ts --retired-watch の晩の記録 exam-cache/problem-decisions-retired.json の citeForms）が${CITE_FORMS_STALE_H}時間以内で、決めを引く所（${CITE_FORMS.join("・")}）のうち読む持ち方の無い形（${CITE_FORMS.filter((x) => !CITE_FORM_READERS[x].length).join("・")}）を持ち、試す決めの欄・結んだつなぎ・決めの名指しも無い問題が 0`,
    owner: "作業員W2",
    next: "赤の形の問題に決めの頭8字を足す（札「決め:<頭8字>」か exam-problem-decisions.ts --apply で試す決めの欄）。同じ形が多ければ、その形を読む持ち方を退役の見張りに足す（#2060 の日付と言葉と同じく、数えて見せてから見直し待ちに入れる）。止まり: 晩の鎖の「試験の正解の見直し待ち」の手の出力（night-out）を見る",
    kb: ["e6d3fb79"],
    ledgerItem: 2061,
    judge: (f) => citeFormsVerdict(f.goldCiteForms, f.nowMs),
  },
  {
    // 2027-01-02 作業員W2（台帳 #1661・統括役 01/02「exam_lessons_back の行」・CLAUDE.md 絶対ルール 9 外れから学ぶ・KB 599027c6）: 中身は scripts/lib/exam-lessons-back.ts の頭（理解の書面）。
    //   学びの下書きの控えは 12/31 まで 0件のまま毎晩書かれ、誰も気づかなかった。入口ごと（係と作業員の対／本物の外れの表）に「外れがあるのに下書き 0」を赤にする。
    //   置き場所: 決めを引く形の行の後・外れから学ぶ輪の行（missLearnFlowRows）の前
    id: "exam_lessons_back",
    label: "試験の外れが毎晩、統括の学びの下書きに返っている（外れがあるのに下書き 0 の入口が無い）",
    must: `晩の鎖の最後の手（scripts/exam-lessons-shadow.ts）の控え exam-cache/${EXAM_LESSONS_FILE} が${EXAM_LESSONS_STALE_H}時間以内・係と作業員の対の確かな悪化があればその下書きが1本以上・本物の外れの表（#1661 C2）の窓に外れがあればその下書きが1本以上（7日で外れが 0 は黄）`,
    owner: "作業員W2",
    next: "古い・無い: 係の晩の費用0の仕事の出力（night-out/<晩>/ の「試験の外れ→統括の学びの下書き」の行）と exam-night-jobs.ts の行を見る。下書き 0: 行の「書かなかった訳」を見る（正解が分からない＝spec の accept・答えの行が無い＝結果の置き場・比べの物差しで外れた回が無い＝rowVerdictOf と比べの読みのずれ）。表の入口を止めた: NIGHT_LESSONS_REALMISS",
    kb: ["599027c6"],
    ledgerItem: 1661,
    judge: (f) => examLessonsBackVerdict(f.examLessons, f.nowMs),
  },
  // 2027-01-02 作業員W1（#2293・#2283 の子・竹内さん 01/02 10時台「外れから学んで改善していく…絶対事項として」・KB 599027c6）: 外れから学ぶ輪の手（①層・②持ち主・⑦段の途中の効き・OpenAI の対）と、④ realmiss_nightly を含むまとめの1行（正本 miss-learn-loop.ts）
  ...missLearnFlowRows(),
  // 2027-01-02 統括役（#2253・KB 180ef0ef・竹内さん 01/02「そのまま放置して俺が聞かれるまで答えへんようになってるんかな」）: 出口の数。中身と判定は scripts/lib/exit-chain-watch.ts
  ...exitChainFlowRows(),
  // 2026-12-24 作業員W2（#1648・竹内さん 12/24 20時の研究の見方 KB eeccf8e4）: 研究の型の点検表の6行（正本 research-checks-canon.ts・数は各行の作業が作る・赤は数を作る作業の台帳の行に結ぶ）
  ...researchFlowRows(),
];

export function judgeFlow(f: FlowFacts, rows: ReadonlyArray<FlowRow> = IMPROVE_FLOW_BOTTLENECKS): FlowResult[] {
  const resultOf = (r: FlowRow, run: () => FlowJudgement): FlowResult => {
    let j: FlowJudgement;
    try { j = run(); } catch (e) { j = { state: "unknown", why: `判定できない（${e instanceof Error ? e.message : String(e)}）` }; }
    return { id: r.id, label: r.label, state: j.state, why: j.why, owner: r.owner, next: r.next, ...(j.stopped != null ? { stopped: j.stopped } : {}), ...(r.ledgerItem != null ? { ledgerItem: r.ledgerItem } : {}), ...(j.stall ? { stall: j.stall } : {}) };
  };
  // 任せた行（deferTo の行が正本にある）は出さない。1回目: ふつうの行。2回目: 他の行から決める行（judgeMembers・1回目の結果を id で引く・段の行どうしは見ない）
  const present = new Set(rows.map((r) => r.id));
  const live = rows.filter((r) => !(r.deferTo && r.deferTo !== r.id && present.has(r.deferTo)));
  const first = live.map((r) => (r.judgeMembers ? null : resultOf(r, () => r.judge(f))));
  const byId = new Map(first.filter((x): x is FlowResult => !!x).map((x) => [x.id, x] as const));
  return live.map((r, i) => first[i] ?? resultOf(r, () => r.judgeMembers!((id) => byId.get(id), f)));
}

/** 台帳の題（題の頭で重ねない＝毎朝同じ題なら next_step だけ更新される） */
export const flowLedgerTitle = (r: FlowResult) => `改善の流れの詰まり: ${r.label}`;

/** 朝の1枚の行 */
// ── 質を上げる仕組みの8つの部品（KB 4b0a6d3c）──
// 2026-12-26 統括役（竹内さん 12/26 16時台「まず仕組みを完全に整える必要がある」・「これでおねがい！！ちゃんと仕組整えて必ず完了までできるように」）:
//   「完全」＝朝の点検で8つが全部緑。部品ごとに流れの点検の行（id）を結ぶ。結ぶ行がまだ無い部品は「未」（作っていない物を緑にしない）・一部だけある物は「半」。
//   部品を作る人は、ここに書いた id の行を IMPROVE_FLOW_BOTTLENECKS に足し、試験の MECHANISM_NOT_BUILT から外す（試験が両方を見張る）
export type MechanismPart = { no: string; label: string; rows: ReadonlyArray<string>; ledger: ReadonlyArray<number>; owner: string };
export const MECHANISM_PARTS: ReadonlyArray<MechanismPart> = [
  { no: "①", label: "入口（見つけた行を3時間ごとに柱の列へ）", rows: ["work_outside_pillars"], ledger: [1837], owner: "統括役" },
  { no: "②", label: "柱の外 0", rows: ["work_outside_pillars"], ledger: [1837], owner: "統括役" },
  { no: "③", label: "見つけた物（弱い所の表・夜の決めの数え）を台帳に結ぶ", rows: ["weakness_table_linked", "decision_floating", "owner_answer_moves"], ledger: [1837, 1881, 1888], owner: "統括役" },
  { no: "④", label: "柱の次を重い順に並べ、作業の前に読む決まりを付ける（当たりも数える）", rows: ["pillar_next_ranked", "pillar_head_rules", "pillar_rank_hits"], ledger: [1837, 1881], owner: "統括役" },
  // 2026-12-26 統括役（竹内さんの決め KB 70417c22・#1882）: ⑤に試験と第2の竹内の輪のつなぎ目（試験の考え方の正本 exam-thinking-canon の C 採点・A 戻す）を足した
  { no: "⑤", label: "試験の質（問題と物差しは竹内さんの全部の記録から）と第2の竹内との輪（考えの採点・結果を戻す）", rows: ["exam_from_all_records", "exam_pdca_st2_thoughts_scored", "exam_pdca_st2_misses_back"], ledger: [1835, 1882], owner: "作業員W2・作業員W1・統括役" },
  { no: "⑥", label: "試験の結果で自動の on と戻し", rows: ["auto_stage_moves"], ledger: [1640], owner: "作業員W2" },
  // 2026-12-27 統括役（#1879）: ⑦に連携の切れの輪（4つの数→台帳→数で閉じる）の行を足した
  { no: "⑦", label: "済みの線と4つの数（持つ→届く→使う→反映）と切れの輪", rows: ["closed_without_measure", "four_counts_tool", "reach_gaps_linked"], ledger: [1838, 1770, 1879], owner: "統括役・作業員W1" },
  { no: "⑧", label: "見張りが動いている（見張り・繰り返す仕事・朝の自己改善）", rows: ["watch_running", "recurring_jobs_running", "self_improve_success_26h"], ledger: [1783], owner: "統括役" },
];
export type MechanismState = "緑" | "赤" | "？" | "未" | "半";

/** 部品ごとの状態: 結ぶ行が1つも無い＝未・どれか赤＝赤・どれか？＝？・全部緑だが無い行がある＝半・全部緑＝緑 */
export function mechanismParts(results: ReadonlyArray<FlowResult>): Array<MechanismPart & { state: MechanismState; why: string }> {
  const by = new Map(results.map((r) => [r.id, r]));
  return MECHANISM_PARTS.map((p) => {
    const have = p.rows.map((id) => by.get(id)).filter((r): r is FlowResult => !!r);
    const missing = p.rows.filter((id) => !by.has(id));
    const state: MechanismState = !have.length ? "未" : have.some((r) => r.state === "bad") ? "赤" : have.some((r) => r.state === "unknown") ? "？" : missing.length ? "半" : "緑";
    const who = `${p.ledger.map((x) => `#${x}`).join("・")}・${p.owner}`;
    const why = state === "未" ? `作っていない（${who}）`
      : state === "半" ? `${missing.join("・")} がまだ（${who}）`
      : have.filter((r) => r.state !== "ok").map((r) => r.why.slice(0, 70)).join("／");
    return { ...p, state, why };
  });
}

/** 朝の1枚の頭に出す8つの部品（緑の数と、緑でない部品の理由） */
export function mechanismLines(results: ReadonlyArray<FlowResult>): string[] {
  const ps = mechanismParts(results);
  return [
    `- 仕組みの8つの部品: 緑 ${ps.filter((p) => p.state === "緑").length}/${ps.length}（KB 4b0a6d3c・完全＝8つとも緑）｜${ps.map((p) => `${p.no}${p.state}`).join(" ")}`,
    ...ps.filter((p) => p.state !== "緑").map((p) => `  - ${p.no} ${p.label}: ${p.state}｜${p.why}`),
  ];
}

export function flowMorningLines(results: ReadonlyArray<FlowResult>): string[] {
  const bad = results.filter((r) => r.state === "bad");
  return [
    ...mustSeeLines(results), // 2027-01-02 統括役（KB b180ea8a）: 絶対に見る物を一番上（赤の山に埋もれさせない）
    `### 芯: 改善の流れの詰まり（赤 ${bad.length}/${results.length}・KB 9e0ef8e5・赤は質の直しより先に埋める）`,
    ...mechanismLines(results),
    ...stallTypeLines(results), // 2026-12-26 統括役（#1888・KB ec2da13e）: 赤の止まりの型（一番多い型から直す）
    ...results.map((r) => `- ${r.state === "bad" ? "赤" : r.state === "ok" ? "緑" : "？"}｜${r.label}｜${r.why}${r.state === "bad" ? `｜→ ${r.next}` : ""}`),
  ];
}
