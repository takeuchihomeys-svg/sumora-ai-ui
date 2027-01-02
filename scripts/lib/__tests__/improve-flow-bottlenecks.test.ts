// scripts/lib/__tests__/improve-flow-bottlenecks.test.ts — 改善の流れの詰まりの判定（KB 9e0ef8e5・12/23 の実物の4つが赤になるか）
//   実行: npx tsx scripts/lib/__tests__/improve-flow-bottlenecks.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { selfImproveMarkOf, localExamFacts, EXAM_RESULT_IN_FLIGHT_MIN, isStaleMarkFile, STALE_MARK_MAX_BYTES, localTscDailyFacts, cronRunsOf, examGuardFacts, fullRecordFacts, examSpareFacts, examNightCostFromRows } from "../../check-improve-flow";
import { cronCadence } from "../stall-detectors";
import { cronRouteLimits } from "../../check-improve-flow"; // 2026-12-31 統括役（#2165・cron_near_limit）: cron の上限の秒・別の1行
import { localDsBalanceFacts } from "../../check-improve-flow"; // 2027-01-01 作業員W2（#2199）: DeepSeek の残高の線の事実（控えを読むだけ）・別の1行
import { dsBalanceVerdict } from "../improve-flow-bottlenecks"; // 2027-01-01 作業員W2（#2199）
import { LOOP_JUNCTIONS } from "../loop-autonomy"; // 2027-01-01 統括役（#2236）: 自律の輪
import { BACKLOG_QUEUES, type BacklogQueue, type QueueSnapshot } from "../backlog-queues"; // 2027-01-01 統括役（#2234）: 放置の地図
import { parseCronFixNotes } from "../stall-types"; // 2026-12-26 統括役（#1888）: 直し済みの cron の印
import { stallTypeOf } from "../stall-types"; // 2026-12-27 W2（#1698 頼み5）: 片方の脚だけ欠けた赤の型
import { strategyBuiltOffVerdict } from "../improve-flow-bottlenecks"; // 12/25 統括役（#1681 段1）
import { nightChainFactOf, NIGHT_CHAIN_STALL_MIN } from "../improve-flow-bottlenecks"; // 12/28 統括役: 晩の鎖が途中で止まった晩
import { NIGHT_MUST_PASS, NIGHT_MUST_PASS_FROM, isMustPassName, mustPassOf, mustPassBreaks } from "../improve-flow-bottlenecks"; // 01/02 作業員W2（統括役の決め ア）: 晩の鎖の必ず通る段
import { strategyReadoutVerdict, strategyReadoutFactOf, STRATEGY_READOUT_STALE_HOURS } from "../improve-flow-bottlenecks"; // 12/25 W1（#1681）: 作戦の表の読み出し
import { strategyReadoutFacts } from "../../check-improve-flow"; // 12/25 W1（#1681）
import { reflectionQuestionVerdict, reflectionRunFactOf, REFLECTION_QUESTION_DAYS, type ReflectionRunFact } from "../improve-flow-bottlenecks"; // 12/25 W1（#1700）: 週の振り返りの問いの届き
import { reflectionFacts } from "../../check-improve-flow"; // 12/25 W1（#1700）
import { workerFacts } from "../../check-improve-flow"; // 12/25 W1（#1701 (ii)）
import { coreRowFacts } from "../../check-improve-flow"; // 12/25 W2（#473）: 芯の物差しの行の読み
import { backdataFacts } from "../../check-improve-flow"; // 12/26 W2（#1764 ②）: バックデータの毎朝の点検の行の読み
import { coreRowsVerdict, CORE_ROWS_LOST_LINE } from "../improve-flow-bottlenecks"; // 12/25 W2（#473）
import { shadowIntakeVerdict, SHADOW_INTAKE_STALE_HOURS, shadowGateVerdict } from "../improve-flow-bottlenecks"; // 12/31 統括役（#1922）: 影で割れた番→試験の問題
import { intakeFactOf, type IntakeRun } from "../shadow-exam-intake";
import { allTestsVerdict, allTestsFactOf, ALL_TESTS_STALE_HOURS } from "../improve-flow-bottlenecks"; // 12/25 W1（#1709 ②）: 全部の試験の晩の回し
import { changedTestsVerdict, changedTestsFactOf, type ChangedTestsFact } from "../improve-flow-bottlenecks"; // 12/25 W1（#1709 の記録）: changed-tests の回の記録
import { gateBeforeMergeVerdict } from "../improve-flow-bottlenecks"; // 12/30 統括役（#2113）: 合流の前に関所を回したか
import { mapChildrenStaleVerdict, mapIdeasFloatingVerdict, reviewTypeLinksVerdict, reviewTypeTriedVerdict } from "../improve-flow-bottlenecks"; // 12/30 統括役（#2079 の線③④）: 振り返りの同じ型が台帳の行になったか・その行の案が比べられたか
import { REVIEW_TYPE_DAYS, REVIEW_TYPE_MIN_N, REVIEW_TYPE_SELF_ITEM } from "../exam-review";
import { examReviewGapsVerdict, EXAM_REVIEW_GAP_GRACE_MIN } from "../improve-flow-bottlenecks"; // 12/30 統括役（#2079 の線）: 試験が終わるたびに振り返りの1枚
import { GATE_TESTS } from "../changed-tests"; // 12/30 統括役（#2113）
import { changedTestsFacts } from "../../check-improve-flow"; // 12/25 W1（#1709 の記録）
import { CHAIN_RED_NIGHTS, type QualityChainFact, type ChainRedKind } from "../quality-chain-health"; // 12/25 W1（#1719）: 質の仕組みの朝の点検の赤の続き
import { KB_DIGEST_STALE_DAYS } from "../kb-digest-plan"; // 12/25 W1（#1701 ③）: 分野の今の決まりのまとめの古さ
import { ownerRequestFactOf } from "../owner-request-managed"; // 12/25 W1（#1701 (4)・#1723）: 竹内さんの頼みの管理
import { allTestsFacts } from "../../check-improve-flow"; // 12/25 W1（#1709 ②）
import { ALL_TESTS_SUMMARY_FILE } from "../all-tests-night"; // 12/25 W1（#1709 ②）: 書く側と同じ名前
import { examLoopFactOf, EXAM_LOOP_STALE_HOURS } from "../improve-flow-bottlenecks"; // 12/26 W1（#1786 ⑤）: 試験の輪
import { examLoopFacts } from "../../check-improve-flow"; // 12/26 W1（#1786 ⑤）
import { loopFlowCheck, loopMorningLine, loopMetrics } from "../exam-fix-loop"; // 12/26 W1（#1786 ⑤）: 書く側の形
import { brainClockFacts } from "../../check-improve-flow"; // 12/26 W2（#1834 ③）: ブレインの道の時計の物差しの読み
import { brainClockMetrics, brainClockHoles, clockTimeoutVerdict, CLOCK_RED_PCT, CLOCK_METER_STALE_DAYS } from "../../../app/lib/brain-clocks"; // 12/26 W2（#1834 ③）: 時計の正本
import { ownerWindowFacts } from "../../check-improve-flow"; // 12/26 W2（#1835 ③）: 竹内さんとの一致の窓の見込みの元と全部の記録の物差しの要約の読み
import { ownerWindowAheadVerdict, WINDOW_AHEAD_DAYS, type OwnerWindowFact } from "../owner-window-ahead"; // 12/26 W2（#1835 ③）: 判定の細かい試験は owner-window-ahead.test.ts
import { SOLVE_MEASURE_PROVIDER, SOLVE_SUMMARY_FILE } from "../full-record-solve"; // 12/26 W2（#1835 ③）: 要約の置き場は書く側と同じ名前（21:5x の B: 物差しの送り先の置き場）
import { STRATEGY_KEYS, type FieldCounts } from "../problem-field-reach"; // 12/26 W2（#1887）: 問題集の欄の届き（細かい試験は problem-field-reach.test.ts）
import { switchMarkPlaceVerdict, switchMarkPlaceFactOf, SWITCH_MARK_PLACE_METRIC, SWITCH_MARK_PLACE_STALE_DAYS } from "../improve-flow-bottlenecks"; // 12/29 W1（#1677 ③）: 印の置き場の見張りの行
import { switchMarkPlaceFacts } from "../switch-mark-place-facts"; // 12/29 W1（#1677 ③）: 読み（quality_daily の新しい1行）
import { NIGHT_JOBS } from "../quality-chain-health"; // 12/29 W1（#1677 ③）: 朝の見張りの名と同じか
import type { SupabaseClient } from "@supabase/supabase-js"; // 12/25 W1（#1700）: 読みの試験の偽の DB
import { judgeFlow, flowMorningLines, flowLedgerTitle, recordOnlyOffFromSource, unreadSkippedTalking, nightOutTally, stationLearnFromCauses, brainNullTally, examPairLabel, selfImproveSuccessVerdict, selfImproveSectionsVerdict, SELF_IMPROVE_OK_MAX_HOURS, IMPROVE_FLOW_BOTTLENECKS, fullRecordVerdict, FULL_RECORD_STALE_DAYS, type FlowFacts, type ExamNullGroup, examNightKeyOf, examNightCostVerdict } from "../improve-flow-bottlenecks";

// 2026-12-24 作業員W2（#1628）: 試験の考え方の7つの原則の行（正本 exam-thinking-canon.ts）も、事実がそろえば緑。数の元がまだ無い原則（⑦ 型の帳面 #1601）だけは赤のまま＝わざと
// 12/24 19時 W2（#1628 PDCA）: A の段の点検（EXAM_PDCA_CHECKS）も事実がそろえば緑・段の行（exam_pdca_P〜A）は点検が動けば緑
import { EXAM_THINKING_PRINCIPLES, EXAM_PDCA_CHECKS, examThinkingFlowId, type ExamThinkingFacts } from "../exam-thinking-canon";
import { RESEARCH_CHECKS, researchFlowId } from "../research-checks-canon"; // 12/24 W2（#1648）
import type { FloorHit } from "../importance-floor"; // 2027-01-01 統括役（#2242）
import { CITE_FORMS, CITE_FORMS_STALE_H, citeFormsVerdict } from "../exam-problem-decisions"; // 12/31 W2（#2061）: 決めを引く形の数え
import { goldCiteFormsFacts } from "../../check-improve-flow"; // 12/31 W2（#2061）: 退役の見張りの記録の読み
function greenExamThinking(nowMs: number): ExamThinkingFacts {
  const at = new Date(nowMs - 3 * 3_600_000).toISOString();
  const out: ExamThinkingFacts = {};
  for (const p of [...EXAM_THINKING_PRINCIPLES, ...EXAM_PDCA_CHECKS]) {
    const v = p.check.dir === "up" ? (p.check.unit === "%" ? Math.min(1, p.check.line + 0.1) : p.check.line + 1) : p.check.line;
    out[p.key] = { value: v, n: 600, scope: { seen: 656, total: 656 }, sources: p.sources.map((src) => (src.kind === "file" ? { at } : src.kind === "night" ? { night: "2026-12-22", code: 0, at } : {})) };
  }
  return out;
}
// 12/24 W2（#1648）: 研究の型の点検表で数の元がまだ無い点検（数を作る作業が出来るまで赤＝わざと）も同じ扱い
const NO_SOURCE_YET = new Set([...EXAM_THINKING_PRINCIPLES.filter((p) => p.sources.some((x) => x.kind === "none")).map(examThinkingFlowId), ...RESEARCH_CHECKS.filter((c) => c.sources.some((x) => x.kind === "none")).map(researchFlowId)]);
let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const NOW = Date.parse("2026-12-23T02:00:00Z"); // JST 12/23 11:00
// 2027-01-01 統括役（#2234）: 緑の放置の地図＝どの行列にもやめる道があり（道の無い行列は道ができた形にする）、今日の数で閉じる速さが追いついている
const GREEN_BACKLOG_QUEUES: BacklogQueue[] = BACKLOG_QUEUES.map((q) => (q.drop.tool ? q : { ...q, drop: { ...q.drop, tool: "scripts/work-items.ts" } }));
const greenSnap = (id: string): QueueSnapshot => ({ id, kind: "rows", open: 5, stalled: 0, created: 2, reflected: 2, dropped: 1, overRun: 0, oldestStalledDays: null });
// 12/25 W2（#473）: 芯の物差しの日ごとの行（start の日から1日ずつ古く）
const coreDays = (start: string, rows: number[]) => rows.map((n, i) => ({ day: new Date(Date.parse(`${start}T00:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10), rows: n }));
// 12/26 W2（#1887）: 問題集の欄の数（写す欄 6つと考え・gap は試す決めの足りない数）
const pfCounts = (gap: number): FieldCounts => ({ problems: 623, spec: 669, both: 623, specOnlyIds: 46, noBuiltAt: 0, fields: [
  { field: "decisions", want: 118, has: 118 - gap, same: 118 - gap, missing: gap, differ: 0, extra: 0 },
  ...STRATEGY_KEYS.map((k) => ({ field: k, want: 420, has: 420, same: 420, missing: 0, differ: 0, extra: 0 })),
  { field: "thoughts", want: 68, has: 68, same: 68, missing: 0, differ: 0, extra: 0 },
] });
// 2027-01-02 作業員W1（#2293）: 外れから学ぶ輪の手が全部動いた晩（外れの層の2組が5時間前・持ち主あり2朝・段の途中1本が影で測れた・OpenAI の対の行あり）
const GREEN_MISS_LEARN: NonNullable<FlowFacts["missLearn"]> = {
  qd: [
    { metric: "miss_layer:coverage", scope: "takeuchi", day: "2026-12-22", value: 92, n: 50, atMs: NOW - 5 * 3_600_000, detail: null },
    { metric: "miss_layer:exam:coverage", scope: "all", day: "2026-12-22", value: 91, n: 77, atMs: NOW - 5 * 3_600_000, detail: null },
    { metric: "miss_layer:top_owned", scope: "all", day: "2026-12-22", value: 1, n: 1, atMs: NOW - 5 * 3_600_000, detail: { takeuchi: 1, exam: 2 } },
    { metric: "miss_layer:top_owned", scope: "all", day: "2026-12-21", value: 1, n: 1, atMs: NOW - 29 * 3_600_000, detail: { takeuchi: 1, exam: 2 } },
    { metric: "miss_layer:top", scope: "takeuchi", day: "2026-12-22", value: 9, n: 50, atMs: NOW - 5 * 3_600_000, detail: { key: "tree|reach", layerJa: "木", brk: "届く", item: { id: 1 } } },
    { metric: "miss_layer:exam:top", scope: "all", day: "2026-12-22", value: 12, n: 77, atMs: NOW - 5 * 3_600_000, detail: { key: "thought|use", layerJa: "考え方", brk: "使う", item: { id: 2 } } },
  ],
  shadow: { midStage: [{ name: "PREF_MAP_BRAIN", stage: "pct:50" }], shadowOn: [{ name: "PREF_MAP_BRAIN", targetMark: "pref_map_material" }], scored7d: { PREF_MAP_BRAIN: 3 }, oaStage: "all", rows2d: 20, oaRows2d: 2, candMarks: [{ name: "PREF_MAP_BRAIN", mark: "pref_map_material", onBucket: 1, offBucket: 2 }] },
};
// 2027-01-02 統括役（#2253・KB 180ef0ef）: 出口の鎖が前の晩に動いた形（計画3回・4本積んで4本の結果を朝の判定が読み・自動で on が1本）
const GREEN_EXIT_CHAIN: NonNullable<FlowFacts["exitChain"]> = {
  from: "2026-12-20",
  plan: { night: "2026-12-22", atMs: NOW - 5 * 3_600_000, runs: 3, mainReady: true, queued: 4, capRefused: 0, refused: [], counts: { live: 16, stack: 100 }, total: 385 },
  offWeekAgo: null, hold: null, ones: { last36h: 4, waiting: 0 }, judge: { day: "2026-12-23", read: 4, dropped: 0 }, autoOn: [{ day: "2026-12-23", sw: "A_SW" }],
  // 2027-01-02 作業員W2（#2233）: 試験のブレインが前の晩に外れを読んで控えを書いた形（仲間の行 exam_brain_used も緑）
  brainFrom: "2026-12-20", brain: { nights: [{ night: "2026-12-22", mode: "on", misses: 30, carried: 0, failed: 0, rank: ["A_SW"], headChars: 100 }], broken: [], blocked: [], score: null },
  // 2027-01-02 統括役（KB b3532808）: 外れの問題集が前の晩に控えを書いた形（仲間の行 miss_cover も緑）
  coverFrom: "2026-12-20", cover: [{ night: "2026-12-22", n: 18, fixed: 2, trying: 9, idle: [], asks: 1, reopened: 0 }],
};
const green: FlowFacts = {
  nowMs: NOW,
  watch: { day: "2026-12-23", mode: "on", names: 32, judged: 9 },
  tablePct: 32,
  exam: { fileLabels: ["a", "b"], dbLabels: ["a", "b"], noKeyLines: 0 },
  yuma: { names: [], turns7d: 0 },
  pctLong: { pct10: [], pct50: [] },
  runners: [{ name: "run.lock", exists: true, beatAgeMin: 0 }, { name: "run-remote-1.lock", exists: true, beatAgeMin: 1 }, { name: "run-remote-2.lock", exists: true, beatAgeMin: 1 }],
  offBacklog: { now: 140, weekAgo: 159 },
  lastBrainExamAt: "2026-12-22T14:00:00Z",
  recordOnlyOff: [],
  morningRuns: ["2026-12-23", "2026-12-22", "2026-12-21", "2026-12-20", "2026-12-19", "2026-12-18", "2026-12-17"],
  talkingWhileSkipped: [],
  lineSilence: { lastAt: new Date(NOW - 3600_000).toISOString() },
  ownerQuestions: { open: [{ id8: "q1", touchedAt: "2026-12-22T03:00:00Z", aiVerdict: "予想: A｜軸: B｜原則: 〔KB: なし〕｜自信: 低" }], lastCreatedAt: "2026-12-22T03:00:00Z", waitingOwner3d: 5, pending: { rows: 0, at: "2026-12-22T13:00:00Z" } },
  ownerAnswers: [], // 2026-12-26 統括役（#1888）: 答えた問いの台帳の行（無ければ緑）
  questionBlockers: { rows: [] }, // 2027-01-02 統括役（#2026 の続き）: 答えの出た問いを待ったままの blocker（無ければ緑）
  fourCounts: { row: { day: "2026-12-23", parts: 152, held: 61, usedCounted: 27, gapUsed: 34, reflectCounted: 22, reflectLiftOnly: 39, liftJudged: 18, liftUp: 7, liftDown: 4 } }, // 2026-12-26 統括役（#1838・#1770）: 4つの数の行（その日の行があれば緑）
  // 2026-12-27 統括役（#1879）: 連携の切れの輪が2晩分を台帳へ写し終えた形（作る・書き直す・閉じるが残っていない＝緑）
  reachGaps: { plan: { nights: ["2026-12-23", "2026-12-22"], latest: { deliver: [], measure: [], use: [], reflect: [] }, persistent: { deliver: [], measure: [], use: [], reflect: [] }, create: [], update: [], close: [], linked: [], waiting: false } },
  rankHits: { snapAt: new Date(NOW - 2 * 3_600_000).toISOString(), items: [] }, // 2026-12-26 統括役（#1837 ③）: 並べの写しが2時間前（数えた頼み 0 でも写しが動いていれば緑）
  ownerPointers: { receivedOld: 0, oldestReceivedAt: null, created7d: 4, kbDecisions7d: 4 },
  nightJobs: { night: "2026-12-22", total: 116, failed: 1, keyFailed: 0, chainFailed: 0, otherFailed: ["audit-x"] },
  envKeys: [{ where: "exam-night（係・晩の台本）", exists: true, hasKey: true }, { where: "元の場所（手で回す台本）", exists: true, hasKey: true }],
  stationLearn: { servedBad: 0, openRecent: 4, closed14d: 2 },
  ledgerOpen: [{ id: 1, stage: "building", priority: 0, owner: "W2", updatedAt: "2026-12-22T10:00:00Z", title: "動いている作業" }],
  returnRows: [], // 2026-12-29 統括役（#2063）: 戻り先の付いた行が無い＝緑
  pillarOutside: { open: 0, req: 0, oldestDays: null }, // 2026-12-26 統括役（#1837）
  closedNoMeasure: [], // 2026-12-26 統括役（#1838）
  ledgerBalance: { days: 7, created: 3, closed: 4, done: 3, dropped: 1, open: 10, reopened: 0, redone: 0, perDay: [], overRun: 0 }, // 2027-01-01 統括役（#2233 S1）・01/02 W1: 型の reopened・redone（#2235）を足す
  untouchedTodo: [],
  loopAutonomy: { junctions: LOOP_JUNCTIONS.filter((j) => j.id === "rollback"), latest: new Map([["watch:rollout", { day: "2026-12-23", detail: { mode: "on" } }]]) },
  importanceFloor: [], // 2027-01-01 統括役（#2242）: 緑＝竹内さんが答えた問いが指す開いた行なし
  kbReach: { latest: { day: "2026-12-23", value: 59, n: 1061, detail: { code: 982, situation: 20, none: 59, sitStage: "pct:10" } }, weekAgo: { day: "2026-12-16", value: 60, n: 1040, detail: { none: 60 } } }, // 2027-01-01 統括役（#2243）: 緑＝状況で引く道が開き道なしが増えていない // 2027-01-01 統括役（#2236）: 緑＝自動のつなぎ目が今夜 on
  missLearn: GREEN_MISS_LEARN,
  exitChain: GREEN_EXIT_CHAIN,
  backlogMap: { queues: GREEN_BACKLOG_QUEUES, latest: new Map(GREEN_BACKLOG_QUEUES.map((q) => [q.id, { day: "2026-12-23", snap: greenSnap(q.id) }])), weekAgo: new Map() }, // 2027-01-01 統括役（#2234）
  gapFourPoints: { bad: [], ok: 1, viaType: 0, auto: 0, before: 0 }, // 2026-12-28 統括役（#1601 ②）: 見つけた穴を閉じる時の4点がどれもある形
  closeLine: { made: 3, missing: [], deferredMissing: 1, readable: 1, textOnly: 2, closed: 1, unmet: [], noData: [], openMet: [], openUnmet: 1 }, // 2026-12-30 統括役（#2093）: 線なし 0・線に届かない閉じ 0 の形
  weakLink: { active: 53, areas: 6, gaps: [] }, // 2026-12-26 統括役（#1837 ③）
  pillarRank: { candidates: [], unsorted: 0, decisionBehind: 0 }, // 2026-12-26 統括役（#1837 ④・#1881 ①）
  decisionFloating: { value: 0, n: 1850, day: "2026-12-23" }, // 2026-12-26 統括役（#1881 ②④）
  switchOrphan: { value: 0, n: 266, day: "2026-12-23" }, // 2026-12-31 統括役（#1608 ①）
  metricFloating: { value: 0, n: 112, day: "2026-12-23" }, // 2026-12-31 統括役（#1608 の部品の2つ目）
  switchMarkPlace: { day: "2026-12-22", red: 0, n: 1, redNames: [], noneN: 163 }, // 12/29 W1（#1677 ③）: 昨夜（鍵 12/22）の印の置き場の見張りで赤 0
  headRules: { heads: 9, missing: [] }, // 2026-12-26 統括役（#1881 ③）
  threads: [{ task: "動いている作業", status: "progress", at: "2026-12-22T10:00:00Z", actor: "W2" }, { task: "終えた作業", status: "done", at: "2026-11-01T00:00:00Z", actor: "W2" }],
  workers: [{ name: "W2", building: 1, lastMoveAt: "2026-12-23T00:30:00Z" }],
  metrics: { days: Array.from({ length: 15 }, (_, i) => ({ day: `2026-12-${String(22 - i).padStart(2, "0")}`, rows: 1500 - i })), lastFamilies: ["core", "watch"], baseFamilies: ["core", "watch"] },
  secondTakeuchi: { lastImportOkAt: "2026-12-22T20:20:00Z", lastImportError: null, records: 9000, records7d: 300, unscored3d: 0, coverage: [{ at: "2026-12-22T20:20:00Z", coverage: { from: "2026-12-14T20:20:00Z", to: "2026-12-21T20:20:00Z", complete: true, why: [], built: 120, inTable: 120, missing: {}, missing8: {}, noTarget: 0, identityGaps: {}, unknownWriter: null, ms: 900 } }] },
  writerLabels: { builtAt: "2026-12-22T13:00:00Z", problems: 595, counts: { "writer:takeuchi": 162, "writer:employee": 103, "writer:unknown": 330, "rebuild:pending": 433 }, unlabeled: [], problemsMtime: null },
  ownerTurnN: [22, 21, 20].map((d) => ({ day: `2026-12-${d}`, n: { reply_match: 2, aix_first_match: 0, "growth:combo:本当の一致": 23, "owner_model:takeuchi_turn:text": 37, "owner_model:takeuchi_turn:move": 23, "owner_model:takeuchi_turn": 18 } })),
  forecastHealth: { metric: "watch:match_7d", minN: 5, past: 14, pendingPast: 2, thin: 185, nDays: [22, 21, 20, 19, 18, 17, 16].map((d) => ({ day: `2026-12-${d}`, n: 126 })) },
  metricFamilies: { refDay: "2026-12-22", days: { core: Array.from({ length: 14 }, (_, i) => `2026-12-${String(22 - i).padStart(2, "0")}`), watch: ["2026-12-21", "2026-12-22"] }, writers: {} },
  cronJobs: [{ name: "brain-sweep", runs: Array.from({ length: 60 }, (_, i) => ({ at: new Date(NOW - 60_000 - i * 5 * 60_000).toISOString(), ok: true })) }],
  cronLimits: { "brain-sweep": 120 }, // 2026-12-31 統括役（#2165・cron_near_limit）: route の上限の秒
  cronUnlogged: [],
  gateTests: { state: "ok", sha: "a".repeat(40), mainSha: "a".repeat(40), mainAt: "2026-12-22T12:00:00Z", lines: ["ok app/lib/__tests__/switch-stage.test.ts", "ok scripts/lib/__tests__/stage-coverage.test.ts", "ok scripts/lib/__tests__/switch-mark-coverage.test.ts"] },
  settingsReach: { regionMiss: [], regionOk: 25, regionUnknown: [], noCtx: [] },
  examBrainNull: [{ label: "rt-main-1220-m", problems: 48, nullProblems: 1, pair: "rt-on-1220-m" }, { label: "rt-on-1220-m", problems: 48, nullProblems: 2, pair: "rt-main-1220-m" }],
  // 12/29 W2（#2036 ③）: 直近2晩の試験の null 3回に全部、理由の名前が付いている形（細かい試験は exam-null-named.test.ts）
  examNullNamed: { nights: ["2026-12-22", "2026-12-21"], runs: 2, nulls: 3, unnamed: 0, reasons: { "ブレインの通が0（誤り none）": 3 }, unnamedLabels: [] },
  selfImprove: { lastOkAt: "2026-12-22T22:00:00Z", failsSinceOk: 0, mark: { day: "2026-12-23", ok: true, tries: 1, status: 0 } },
  tscDaily: { day: "2026-12-23", n: 12, notifiedDay: null },
  examWorktreeMoves: { moves: [], spans: 12, days: 7 }, // 2026-12-27 統括役（#1939）
  selfImproveSections: [{ at: "2026-12-22T22:00:00Z", fails: [] }, { at: "2026-12-21T21:30:00Z", fails: ["晩の空き枠を出せない"] }],
  examThinking: greenExamThinking(NOW),
  nightDbReads: { night: "2026-12-22", maxHourN: 18_000, maxHour: "2026-12-22T23", total: 90_000, line: 22_000, processes: 40 },
  examGuards: { at: "2026-12-22T19:00:00Z", typedGuards: true, counts: { aix_wrong: 233, pii: 2, promise_drop: 134 }, eff2: 69, complete: 69 },
  ruleVsBrain: { night: "2026-12-22", cands: 1, clash: 120, decisions: 30_000, problems: [] },
  fullRecord: { at: new Date(NOW - 86_400_000).toISOString(), turns: 1000, notInGuide: 20, aixFirst: 15, afterOther: 5, followup: 80, dedup: true },
  // 12/26 W2（#1764 ②）: バックデータの毎朝の点検（12/26 の実物の形: 表の行 1226・埋まり 100%・竹内さんの番 2179 のうち表に 56%・表の後の番 0・結末の食い違い 0）
  backdata: { today: "2026-12-23", latest: [
    { day: "2026-12-23", metric: "backdata:rows", value: 1226, n: 1226 },
    { day: "2026-12-23", metric: "backdata:filled", value: 100, n: 1226 },
    { day: "2026-12-23", metric: "backdata:coverage", value: 56, n: 2179 },
    { day: "2026-12-23", metric: "backdata:missing_turns", value: 959, n: 2179, detail: { before: 426, after: 0, inside: 533 } },
    { day: "2026-12-23", metric: "backdata:mismatch:outcome_drift", value: 0, n: 1226 },
    // 12/26 03時台 W2（#1736 の見張り）: AIX の番のピッカー（本番 12/26: 分母 391・鍵 372・つながらない 6）
    { day: "2026-12-23", metric: "backdata:aix_pickers:keyed", value: 95.1, n: 391, detail: { unjoined: 6, empty: 13 } },
    // 12/28 W2（#1966 ⓪-0）: 地図の枝とステータスの物差し（線の内の形。12/28 03時の本番は赤 6つ＝map-check.test の実物の形）
    { day: "2026-12-23", metric: "backdata:map:no_node", value: 1.5, n: 1290, detail: { no_node: 19 } },
    { day: "2026-12-23", metric: "backdata:map:no_sub", value: 18, n: 1178, detail: { no_sub: 212 } },
    { day: "2026-12-23", metric: "backdata:map:sub_mismatch", value: 8, n: 808, detail: { mismatch: 65 } },
    { day: "2026-12-23", metric: "backdata:map:nodes_no_sub", value: 0, n: 12, detail: { todo: [] } },
    { day: "2026-12-23", metric: "backdata:map:next1", value: 40.7, n: 939, detail: { naive: 36.2, value_level: "駅×場面", read: "駅×場面", naive_level: "駅だけ" } }, // 12/29 W2（#1966 ⑤）: map-check@2 の形（読む段の印）
    { day: "2026-12-23", metric: "backdata:map:next2", value: 31.5, n: 595, detail: { naive: 30.1, value_level: "駅だけ", read: "駅だけ", naive_level: "駅だけ" } },
    { day: "2026-12-23", metric: "backdata:map:unmatched", value: 18, n: 1578 },
  ], prev: [{ day: "2026-12-22", metric: "backdata:coverage", value: 56 }, { day: "2026-12-22", metric: "backdata:aix_pickers:keyed", value: 95.1 }] },
  strategyBuiltOff: { hit: 30, assigned: 22, excluded: 8, unassigned: [], stale: [] }, // 12/25 統括役（#1681 段1）: W1 の見張りの 12/25 の実物（30行＝葉 22・地図でない 8）
  strategyReadout: { generatedAt: new Date(NOW - 3 * 3_600_000).toISOString(), sourceMtime: new Date(NOW - 3.5 * 3_600_000).toISOString(), turnsIn: 2179, morningLine: "作戦の表: 竹内さんの一手が葉に入る 98.2%" }, // 12/25 W1（#1681）
  allTests: { at: new Date(NOW - 3 * 3_600_000).toISOString(), failing: [], guarded: [], notRun7d: 0, neverRun: 0, ranNow: 812, considered: 2390 }, // 12/25 W1（#1709 ②）
  changedTests: { mainHead: "a".repeat(40), records: 3, exact: true, sinceFiles: [], rec: { head: "a".repeat(40), at: new Date(NOW - 3_600_000).toISOString(), ran: 80, ok: 80, ng: 0, to: 0, knownRed: 0, skipped: 0, gate: GATE_TESTS.length, gateNg: 0 } }, // 12/25 W1（#1709 の記録）・12/30 統括役（#2113）: 関所の欄（01/02 W2: 本数は名簿の長さ）
  qualityChain: { nights: Array.from({ length: 7 }, (_, i) => ({ night: new Date(Date.parse("2026-12-22T00:00:00Z") - i * 86_400_000).toISOString().slice(0, 10), items: [] })), maxNights: 7 }, // 12/25 W1（#1719）
  reflection: { lastQuestionAt: new Date(NOW - 2 * 86_400_000).toISOString(), runs: [{ at: new Date(NOW - 2 * 86_400_000).toISOString(), ok: true, skipped: false, write: true, weak: 2, asked: 2, qError: null }] }, // 12/25 W1（#1700）
  examSpare: { runs: [{ at: new Date(NOW - 3_600_000).toISOString(), route: "script:brain-exam-rt-on-1225", blockedScreening: 0, openaiCalls: 2, openaiUsd: 0.1, spareOn: true, spareTaken: 0, spareMax: 40 }], gates: [] },
  // 12/25 W2（#1707）: 前の晩（12/22）の本物の外れの表の2組が流れた形
  realmissNights: { since: "2026-12-20", runs: [{ key: "2026-12-22", mark: null, main: { label: "rt-main-1222", codes: [0], verdict: "流し終えた（採点は依頼者）", at: "2026-12-22T15:00:00Z" }, on: { label: "rt-on-1222", codes: [0], verdict: "流し終えた（採点は依頼者）", at: "2026-12-22T18:00:00Z" }, queued: [], running: [], held: [], compare: null }] },
  // 12/25 W2（#1704）: 朝の判定の控え（2時間前・2晩・候補 10本のうち 6本を確かめた）
  switchEffect: { at: new Date(NOW - 2 * 3_600_000).toISOString(), nights: 2, latestNight: "2026-12-22", onN: 10, checked: 6, counts: { 効きあり: 4, 効きの外れ: 2, どちらとも: 1, まだ少ない: 1, 寄せられない: 1, 届いていない: 1, 測れない: 0, 印なし: 0 }, line: "全部 on の組の効き（#1704・2晩）: 確かめた 6/10本" },
  // 12/25 W1（#1701 ③・(i)）: まとめは4日前・まだ週のまとめに入っていない P0/P1 5本（一番古いのは2日前・うち横断の P1 2本）・英語の古い行 8
  kbDigest: { files: [{ file: "rules_digest_aix.md", area: "AIX", generatedAt: new Date(NOW - 4 * 86_400_000).toISOString() }], ignored: 8, missingAreas: [], badGeneratedAt: [], pending: 5, pendingP0: 0, crossP1: 2, oldestPendingAt: new Date(NOW - 2 * 86_400_000).toISOString(), truncated: false },
  // 12/25 W1（#1701 (4)・#1723）: 開いた竹内さんの頼み 3行（答え待ち 2行はどちらも開いた問いが指す・持ち主は今いる人）
  ownerRequest: ownerRequestFactOf([
    { id: 11, stage: "todo", owner: "W2", next_step: null },
    { id: 12, stage: "waiting_owner", owner: "統括役", next_step: "問い 1a2b3c4d の答え待ち" },
    { id: 13, stage: "waiting_owner", owner: "作業員W1", next_step: null },
  ], ["作業員W1", "作業員W2"], [{ id: "1a2b3c4d-0000-0000-0000-000000000000", source_ref: null }, { id: "5e6f7a8b-0000-0000-0000-000000000000", source_ref: "#13 の決め" }]),
  // 12/26 統括役（#1767 ②）: 直近3日の決め 3本（行あり 2・決まりだけ 1）＝行の無い決めは無い。数え方の試験は decision-ledger-row.test.ts
  decisionLedger: { windowDays: 3, graceHours: 12, decisions: 3, ruleOnly: 1, linked: 2, fresh: [], noTask: [] },
  // 12/25 W2（#1721）: 当てはめの輪の晩ごとの1行（5時間前・120番×2段・返信の型の1つ目 P0 30% → P4 41%・読めない答え 2）
  fitLoop: { last: { at: new Date(NOW - 5 * 3_600_000).toISOString(), night: "2026-12-22", v: "fit-v1", sys: "sys-v1", model: "gpt-6.2-sol", steps: ["P0", "P4"], turns: 120, calls: 240, usd: 3.1, parseFail: 2, head: { P0: { kind1: 30, kind3: 60, button1: 50, bp1: 20, path1: 60 }, P4: { kind1: 41, kind3: 70, button1: 60, bp1: 30, path1: 70 } } }, runs: 1 },
  // 12/25 W2（#473）: 芯の物差しの行（今日 63・昨日 60・同じ名前）
  coreRows: { days: coreDays("2026-12-23", [63, 60, 58, 61, 0, 0, 0, 0]), latestNames: ["core:a", "core:b"], prevNames: ["core:a", "core:b"] },
  // 12/25 W2（KB 4a34cb19）: 報告した sha 3 のうち main に2・待ち1（2時間前＝線の内）。行の試験は merge-wait.test.ts
  mergeWait: { mainHead: "6ca1fb62f", reports: 3, inMain: 2, sameSubject: 0, absorbed: 0, wip: 0, missing: 0, declined: [], waiting: [{ sha: "e463e61b0", actor: "作業員W2", at: new Date(NOW - 2 * 3_600_000).toISOString() }] },
  examNightCost: { cap: 10, nights: [{ night: "2026-12-21", main: 0.63, own: 0, other: 0, total: 0.63, openaiEyeUsd: 0.5 }, { night: "2026-12-22", main: 0, own: 0, other: 0.05, total: 0.05, openaiEyeUsd: 0 }] },
  // 12/26 W1（#1786 ⑤）: 試験の輪の計画（4時間前・点検が緑・台帳を読めた回）
  examLoop: { at: new Date(NOW - 4 * 3_600_000).toISOString(), ok: true, line: "試験の輪: 見つけた型は全部柱へ・済みの行は全部反映まで出た", morning: "試験の輪（#1786）: 見つけた型 14（質 5・土台 0・整理 2・連携 7）", ledgerRead: true },
  // 12/26 W2（#1834 ③）: ブレインの道の時計の物差し 3本がどれも線（10%）以下（近い番の意見 5%・期日の約束 3%・入口の間に合い 95%＝時間切れ 5%）
  // 12/29 W1（#1964 ①）: 駅の想定の表の読みの物差し（gate STATION_EXPECT_LINE）を足して4本＝スイッチが本番で効いている形（gateLive true・2%）
  brainClocks: { today: "2026-12-23", rows: [
    { day: "2026-12-23", metric: "brain:material_timeout:near_opinion", value: 5, n: 27 },
    { day: "2026-12-23", metric: "brain:material_timeout:station_expect", value: 2, n: 27 },
    { day: "2026-12-23", metric: "brain:material_timeout:overdue", value: 3, n: 27 },
    { day: "2026-12-23", metric: "core:intake_reach:in_time", value: 95, n: 24 },
  ], gateLive: { STATION_EXPECT_LINE: true } },
  // 12/26 W2（#1835 ③）: 竹内さんとの一致の窓（主の日 12/22 に 45番）と、替わりの全部の記録の物差しがそろった形（文 150番・5時間前・最後の晩 12/22）
  ownerWindow: { today: "2026-12-23", daily: [{ day: "2026-12-22", n: 0 }, { day: "2026-12-20", n: 5 }, { day: "2026-12-19", n: 7 }, { day: "2026-12-10", n: 13 }, { day: "2026-12-01", n: 20 }], w28: { day: "2026-12-22", value: 70, n: 45 },
    solve: { at: new Date(NOW - 5 * 3_600_000).toISOString(), solved: 240, rows: 260, lastNight: "2026-12-22", textN: 150, textPct: 61.3, routeN: 230, missKeys: 40, worseKeys: 3 } },
  // 12/26 W2（#1887）: 問題集の欄が毎晩の写しで全部届いた形（11時間前・両方にある 623問）
  problemFields: { dir: "exam-night", error: null, problemsMtimeMs: Date.parse("2026-12-22T15:00:00Z"), file: { version: 1, builtAt: "2026-12-22T15:00:00.000Z", problemsFile: "x", mirrorOn: true, wrote: true,
    before: pfCounts(111), after: pfCounts(0), thoughts: { off: false, read: true, why: null, rows: 77, notInProblems: [] }, other: [] } },
  // 12/27 W2（#1698 頼み5）: 前の晩（12/22・判定する晩）の組の試験の2つの脚がどちらも欠け 0（片方の脚だけ欠けた問題 0）
  matMissLegs: { nights: ["2026-12-22"], legs: [
    { night: "2026-12-22", label: "rt-main-1222-m", job: "rt-main-1222", snapDay: "2026-12-22", ranIds: ["q1", "q2"], miss: {}, missNames: {} },
    { night: "2026-12-22", label: "rt-on-1222-m", job: "rt-on-1222", snapDay: "2026-12-22", ranIds: ["q1", "q2"], miss: {}, missNames: {} },
  ] },
  // 12/27 統括役（#1949）: 絶対リストの柱の今が進んでいて（試験中・1時間前）、作りかけが全部柱の子にある形
  mustDo: { pillars: [{ id: 1783, title: "【絶対・柱8】やり切る仕組み: 決め", owner: "統括役" }],
    kids: [{ id: 1888, title: "子", stage: "testing", owner: "統括役", created_at: new Date(NOW - 5 * 3_600_000).toISOString(), progress_at: new Date(NOW - 3_600_000).toISOString(), parent_id: 1783, pillar_order: 0 }],
    wip: [{ id: 1888, title: "子", stage: "testing", owner: "統括役", parent_id: 1783 }] },
  // 12/27 夜 統括役（#1951）: 夜の基準と2つ目の目が1晩1本ずつ積まれて流れた形
  nightBaseOnce: { nights: [{ day: "2026-12-26", baseQueued: 1, oaQueued: 1, baseRan: 1, oaRan: 1 }], days: 3 },
  // 12/30 統括役（#2079 の線）: 2日の対 12 の1枚が全部ある形（12/30 15時台の追いつきの後の本物）
  examReviewGaps: { at: new Date(NOW - 3_600_000).toISOString(), days: 2, pairs: 12, running: 0, lone: 0, gaps: [], autoOff: false },
  // 12/30 統括役（#2079 の線③）: 7日の2回以上の型が全部、台帳の行か入れない決めにある形
  reviewTypeLinks: {
    at: new Date(NOW - 3_600_000).toISOString(), days: 7, pairs: 12, sheets: 12, types: 2,
    linked: [{ type: "土台が足りない:判断", reason: "土台が足りない", n: 18, pairs: 8, ids: ["q701"], lastAt: new Date(NOW - 7_200_000).toISOString(), rows: [1649] }],
    decided: [{ type: "物差しの誤り:揺れ", reason: "物差しの誤り", n: 3, pairs: 2, ids: ["q580"], lastAt: new Date(NOW - 7_200_000).toISOString(), rows: [2079] }],
    unlinked: [],
    // 線④: 型の行と子の行 3 のうち 1 本の案が 7日の内に比べられた形
    tried: { rows: 3, tried: [{ id: 1649, label: "rt-on-1229", at: new Date(NOW - 20 * 3_600_000).toISOString() }] },
  },
  // 12/30 統括役（#2006 の ⑤）: 浮いた地図の案 0・柱4 の子で7日動かない子 0 の形
  mapPillar: { ideas: { floating: [], ideas: 2, bundles: 3 }, children: { all: 59, closed: 5, done: 4, open: 54, waitingOwner: 0, stale: [] } },
  // 12/31 W2（#2061）: 決めを引く形の数えで、どの持ち方にも当たらない問題 0 の形（1時間前の晩・日付だけの 64問は全部ほかの持ち方が持つ）
  goldCiteForms: { at: new Date(NOW - 3_600_000).toISOString(), error: null, citeForms: { problems: 669, citing: 196, places: 349,
    byForm: { id: 135, "日付＋言葉": 28, "日付＋段": 0, "日付だけ": 64, "言葉だけ": 3 }, unheldByForm: { id: 0, "日付＋言葉": 0, "日付＋段": 0, "日付だけ": 0, "言葉だけ": 0 }, unheld: [], unreadForms: [] } },
  // 12/31 統括役（#1922）: 影の取り込みの晩の回（見るだけ）が1時間前・足す番は残っていない形
  shadowIntake: { runs: 1, last: { at: new Date(NOW - 3_600_000).toISOString(), mode: "see", days: 7, groups: 5, add: 0, have: 1, doubt: 1, drop: 3, wrote: null, error: null }, lastApplyAt: null, pendingSince: null, pendingAdd: 0 },
  // 2027-01-01 統括役（#2183）: 採点済みの影の行 160・on のまま負け 0（段上げで上げない 3本）の形
  shadowGate: { rows: 160, onLost: [], blocked: 3 },
  // 2027-01-01 統括役（#2190 ②）: 統括役の OK 待ちで12時間を越えた行は無い形
  conductorOkWait: [],
  // 2027-01-01 作業員W2（#2196）: 直近3日の対 1（続けて同じ版）・「追い越し:」の行 0・長く待つ依頼 0 の形
  queueHeadOrder: { days: 3, overtakeLines: [], longWaits: [], cases: [{ first: "rt-main-1230", second: "rt-on-1230", cwd: "C:/w/exam-night", firstRunAt: new Date(NOW - 20 * 3_600_000).toISOString(), firstDoneAt: new Date(NOW - 19 * 3_600_000).toISOString(), secondRunAt: new Date(NOW - 19 * 3_600_000 + 60_000).toISOString(), by: [], ffBetween: [], warned: false, versionLost: false, gone: false, reason: null, pending: false }] },
  // 2027-01-01 作業員W2（#2199）: DeepSeek の残高 $20（1時間前の係の読み）≥ 線 $10 の形
  dsBalance: { usd: 20, at: new Date(NOW - 3_600_000).toISOString(), lineUsd: 10, source: "ds-balance-last.json", ask: null },
  // 2027-01-02 作業員W2（#1661）: 学びの下書きの控えが1時間前・本物の外れ 2 → 下書き 1（係と対の悪化 0）の形
  examLessons: { file: { at: new Date(NOW - 3_600_000).toISOString(), days: 7, results: 0, worse: 0, skipped: {}, drafts: [{}], realmiss: { drafts: 1, added: 1, leftover: 0, skipped: {}, window: { nights: 3, entries: 2, worse: 1, bothFail: 1, waiting: 1 }, ledger: { entries: 2, drafted: 1, waiting: 1, gateReady: 0 } } } },
};
const st = (f: FlowFacts, id: string) => judgeFlow(f).find((r) => r.id === id)!;

t("全部そろえば全部緑（数の元がまだ無い試験の考え方の原則だけは赤）", () => assert.deepEqual(judgeFlow(green).filter((r) => r.state !== "ok" && !NO_SOURCE_YET.has(r.id)).map((r) => r.id), []));
t("数の元がまだ無い原則は事実がそろっても赤（点検が無い＝見られていない）", () => { for (const id of NO_SOURCE_YET) { const r = st(green, id); assert.equal(r.state, "bad"); assert.ok(r.why.includes("点検の元がまだ無い")); } });
// 12/24 19時半 W2（#1628）: 別の行に任せた原則（sameAs＝W1 の forecast_judgeable）は、その行が正本にあれば結果に出ない＝ここでは見ない
const DEFERRED = new Set(EXAM_THINKING_PRINCIPLES.filter((p) => p.sameAs && IMPROVE_FLOW_BOTTLENECKS.some((r) => r.id === p.sameAs)).map(examThinkingFlowId));
t("試験の考え方の原則の事実を集めていない時は ？（赤にしない）", () => { const f = { ...green, examThinking: undefined }; for (const p of EXAM_THINKING_PRINCIPLES) if (!NO_SOURCE_YET.has(examThinkingFlowId(p)) && !DEFERRED.has(examThinkingFlowId(p))) assert.equal(st(f, examThinkingFlowId(p)).state, "unknown"); });
t("id は重ならない（朝の1枚と台帳の題の鍵）", () => assert.equal(new Set(IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id)).size, IMPROVE_FLOW_BOTTLENECKS.length));
// 12/23 の実物 ①: ROLLOUT_WATCH が env に無く、見張りが一度も判断していなかった（表の pct は32本）
t("実物①: 見張りの記録が無く表に pct がある＝赤", () => assert.equal(st({ ...green, watch: { day: null, mode: null, names: null, judged: null } }, "watch_running").state, "bad"));
t("見張りの記録が2日前＝赤", () => assert.equal(st({ ...green, watch: { ...green.watch, day: "2026-12-21" } }, "watch_running").state, "bad"));
t("見張りが表の pct を見ていない（見た0本）＝赤", () => assert.equal(st({ ...green, watch: { ...green.watch, names: 0 } }, "watch_running").state, "bad"));
t("見張りの形が off＝赤", () => assert.equal(st({ ...green, watch: { ...green.watch, mode: "off" } }, "watch_running").state, "bad"));
t("昨日の夜の記録（JST の前の日）は緑", () => assert.equal(st({ ...green, watch: { ...green.watch, day: "2026-12-22" } }, "watch_running").state, "ok"));
// 2027-01-01 統括役（#2236・KB ea6e70ef）: 実物＝12/24〜01/01 の8晩 dry のまま戻し 0 で緑だった
t("実物②: 見張りが dry（見るだけ）＝赤・竹内さんの決めが届いていない", () => { const r = st({ ...green, watch: { ...green.watch, mode: "dry" } }, "watch_running"); assert.equal(r.state, "bad"); assert.match(r.why, /ea6e70ef/); });
// 12/23 の実物 ②: 鍵の無い係が流した結果が DB に残らなかった
t("実物②: DB に無い結果がある＝赤", () => { const r = st({ ...green, exam: { fileLabels: ["a", "w1-holdnew-tsc1"], dbLabels: ["a"], noKeyLines: 0 } }, "exam_results_in_db"); assert.equal(r.state, "bad"); assert.ok(r.why.includes("w1-holdnew-tsc1")); });
t("係の記録に「DBには残せません」＝赤", () => assert.equal(st({ ...green, exam: { ...green.exam, noKeyLines: 3 } }, "exam_results_in_db").state, "bad"));
// 12/23 の実物 ③: YUMA の会話が 11/10 から0番なのに段 yuma が残っていた
t("実物③: YUMA の会話0で段 yuma がある＝赤", () => assert.equal(st({ ...green, yuma: { names: ["PREF_MAP_BRAIN"], turns7d: 0 } }, "yuma_gate_dead").state, "bad"));
t("YUMA の会話があれば段 yuma は緑", () => assert.equal(st({ ...green, yuma: { names: ["PREF_MAP_BRAIN"], turns7d: 3 } }, "yuma_gate_dead").state, "ok"));
// 12/23 の実物 ④: レーン2の鍵の鼓動が9123分前
t("実物④: 係の鼓動が古い・鍵が無い＝赤", () => {
  const r = st({ ...green, runners: [{ name: "run.lock", exists: true, beatAgeMin: 0 }, { name: "run-remote-1.lock", exists: true, beatAgeMin: 0 }, { name: "run-remote-2.lock", exists: true, beatAgeMin: 9123 }] }, "runners_alive");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("9123"));
  assert.equal(st({ ...green, runners: [{ name: "run.lock", exists: false, beatAgeMin: null }] }, "runners_alive").state, "bad");
});
// 12/24 の実物: 本線の係が朝の1枚（self-improve --write）の最中で鼓動13分前・blockingUntil まで残り12分＝止まりではない
t("実物⑤: 鼓動が古くても blockingUntil の内は緑・過ぎた／無い時は赤", () => {
  const lanes = [{ name: "run-remote-1.lock", exists: true, beatAgeMin: 0 }, { name: "run-remote-2.lock", exists: true, beatAgeMin: 1 }];
  const r = st({ ...green, runners: [{ name: "run.lock", exists: true, beatAgeMin: 13, blockingLeftMin: 12 }, ...lanes] }, "runners_alive");
  assert.equal(r.state, "ok"); assert.ok(r.why.includes("長い仕事の最中"));
  assert.equal(st({ ...green, runners: [{ name: "run.lock", exists: true, beatAgeMin: 40, blockingLeftMin: -14 }, ...lanes] }, "runners_alive").state, "bad");
  assert.equal(st({ ...green, runners: [{ name: "run.lock", exists: true, beatAgeMin: 13, blockingLeftMin: null }, ...lanes] }, "runners_alive").state, "bad");
});
// 12/24 の実物: 型の点検の上限 50 に JST 07:40 で当たり（tsc-daily.json {day:2026-12-24,n:50,notifiedDay:2026-12-24}）、合流が JST 0時まで止まった
t("実物⑥: 型の点検の上限に今日当たった＝赤・前の日に当たった物・上限の手前・ファイルが無い日は緑・読めないは？", () => {
  const at740 = Date.parse("2026-12-23T22:40:00Z"); // JST 12/24 07:40
  const r = st({ ...green, nowMs: at740, tscDaily: { day: "2026-12-24", n: 50, notifiedDay: "2026-12-24" } }, "tsc_cap_left");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("50回") && r.why.includes("JST 0時"));
  assert.equal(st({ ...green, nowMs: at740, tscDaily: { day: "2026-12-23", n: 50, notifiedDay: "2026-12-23" } }, "tsc_cap_left").state, "ok"); // 日が変わった＝0回から
  assert.equal(st({ ...green, nowMs: at740, tscDaily: { day: "2026-12-24", n: 31, notifiedDay: "2026-12-23" } }, "tsc_cap_left").state, "ok");
  assert.equal(st({ ...green, nowMs: at740, tscDaily: { day: null, n: null, notifiedDay: null } }, "tsc_cap_left").state, "ok");
  assert.equal(st({ ...green, nowMs: at740, tscDaily: null }, "tsc_cap_left").state, "unknown");
});
t("型の点検の回数の読み（localTscDailyFacts）: ファイルの値・無い時は day なし・壊れた時は null", () => {
  const dir = mkdtempSync(join(tmpdir(), "exam-queue-"));
  try {
    assert.deepEqual(localTscDailyFacts(dir), { day: null, n: null, notifiedDay: null });
    writeFileSync(join(dir, "tsc-daily.json"), JSON.stringify({ day: "2026-12-24", n: 50, byRunner: { gh: 50 }, notifiedDay: "2026-12-24" }));
    assert.deepEqual(localTscDailyFacts(dir), { day: "2026-12-24", n: 50, notifiedDay: "2026-12-24" });
    writeFileSync(join(dir, "tsc-daily.json"), "{壊れ");
    assert.equal(localTscDailyFacts(dir), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.equal(localTscDailyFacts(join(tmpdir(), "no-such-exam-queue-1224")), null);
});
t("係の鍵を読めない（このPCでない）は？", () => assert.equal(st({ ...green, runners: [] }, "runners_alive").state, "unknown"));
t("作ったまま off が減っていない＝赤（12/23 は 155→159）", () => assert.equal(st({ ...green, offBacklog: { now: 159, weekAgo: 155 } }, "off_backlog_shrinking").state, "bad"));
t("山の数が無いと？", () => assert.equal(st({ ...green, offBacklog: { now: 159, weekAgo: null } }, "off_backlog_shrinking").state, "unknown"));
t("pct:10・pct:50 の長居＝赤", () => { assert.equal(st({ ...green, pctLong: { pct10: ["X"], pct50: [] } }, "pct10_long").state, "bad"); assert.equal(st({ ...green, pctLong: { pct10: [], pct50: ["Y"] } }, "pct50_long").state, "bad"); });
t("ブレインの試験が36時間より前＝赤", () => assert.equal(st({ ...green, lastBrainExamAt: "2026-12-21T13:00:00Z" }, "brain_exam_nightly").state, "bad"));
t("朝の1枚: 赤の数と次の一手が出る", () => {
  const lines = flowMorningLines(judgeFlow({ ...green, yuma: { names: ["A"], turns7d: 0 } }));
  // 2027-01-02 統括役（KB b180ea8a）: 一番上は「絶対に見る物」になった＝芯の見出しは名前で探す（must-see.test.ts が一番上を見る）
  assert.match(lines[0], /^### 絶対に見る物（赤 /);
  const core = lines.find((l) => l.startsWith("### 芯: 改善の流れの詰まり")) ?? "";
  assert.ok(core.includes(`赤 ${1 + NO_SOURCE_YET.size}/`)); // 数の元がまだ無い試験の考え方の原則（⑦）は赤のまま
  assert.ok(lines.some((l) => l.startsWith("- 赤｜段 yuma") && l.includes("→ 4704e294")));
});
t("台帳の題は毎朝同じ（理由の数で変わらない）", () => { const r = st({ ...green, offBacklog: { now: 159, weekAgo: 155 } }, "off_backlog_shrinking"); assert.equal(flowLedgerTitle(r), "改善の流れの詰まり: 作ったまま off の山が1週間で減っている"); });
// 12/23 昼の実物 ⑤: 記録だけなのに既定 off・表に行なしのスイッチ（名簿の実物の行の形）
const SRC = [
  `  { name: "COND_UNREAD_DAILY", defaultStage: { kind: "off" } }, // 2026-12-11 作業員F（竹内さん 12/11 昼）: 毎朝の self-improve に条件の読み残しの言い方 上位10と人数（記録だけ・quality_daily cond_unread_top）`,
  `  { name: "REPLY_MATCH_AIX_BY_TEXT", defaultStage: { kind: "off" } }, // 2026-12-21 W2（統括役の頼み・型E）: 返信の一致の物差しで…（見張りの aix_by_text_staff_fact と揃える・記録だけ・aix-by-text-turn.ts）`,
  `  { name: "EXAM_GATE_ACTUAL_RATIO", defaultStage: { kind: "off" } }, // 費用の④つなぎ 試験の係の晩の上限の関所に 前の3晩の 実際÷見込み の比を掛ける（試験の係の側だけ・off は記録だけ）`,
  `  { name: "SHADOW_REACH", defaultStage: { kind: "off" } }, // #823 影の届き（記録だけ）`,
  `  { name: "WATCH_FIRST_MOVE", defaultStage: { kind: "off" } }, // 2026-12-16 見張りの最初の一手（記録だけ）`,
  `  { name: "BRAIN_X", defaultStage: { kind: "off" } }, // 2026-12-01 ブレインの判断を変える（記録だけでなく本文も変える）`,
  `  { name: "ON_ONE", defaultStage: { kind: "all" } }, // 2026-12-01 記録だけ`,
].join("\n");
t("名簿の読み: 記録だけ・既定 off・表に行なしだけ拾い、日付も取る", () => {
  const got = recordOnlyOffFromSource(SRC, new Set(["WATCH_FIRST_MOVE"]));
  assert.deepEqual(got, [{ name: "COND_UNREAD_DAILY", since: "2026-12-11" }, { name: "REPLY_MATCH_AIX_BY_TEXT", since: "2026-12-21" }, { name: "SHADOW_REACH", since: null }]);
});
t("名簿の読み: Windows の CRLF でも同じ数を拾う（12/23 本番の1回目は0本に見えた）", () => assert.equal(recordOnlyOffFromSource(SRC.replace(/\n/g, "\r\n"), new Set(["WATCH_FIRST_MOVE"])).length, 3));
t("実物⑤: 竹内さんの頼みの朝の1行が12日 off＝赤・日付なしも赤・2日前は緑", () => {
  const r = st({ ...green, recordOnlyOff: recordOnlyOffFromSource(SRC, new Set()) }, "record_only_off_long");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("COND_UNREAD_DAILY（12-11〜）") && r.why.includes("SHADOW_REACH（日付なし）") && !r.why.includes("REPLY_MATCH_AIX_BY_TEXT"));
  assert.equal(st({ ...green, recordOnlyOff: [{ name: "REPLY_MATCH_AIX_BY_TEXT", since: "2026-12-21" }] }, "record_only_off_long").state, "ok");
  assert.equal(st({ ...green, recordOnlyOff: null }, "record_only_off_long").state, "unknown");
});
// 12/23 昼の実物 ⑥: 朝の自己改善が 12/14〜12/22 の9日1回も走っていなかった（書いた時刻: 12/13 06:52 の次が 12/23 09:08）
t("実物⑥: 朝の自己改善の9日の抜け＝赤（抜けた日が出る）", () => {
  const r = st({ ...green, morningRuns: ["2026-12-23", "2026-12-13", "2026-12-11"] }, "morning_report_daily");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("走ったのは 1日") && r.why.includes("12-22・12-21"));
});
// 12/23 昼の実物 ⑦: フォロー解除の取り違えでブレインが見送ったまま、お客様は話していた（ed7695c5 イエヤス）。a27f2d0a は話した後のブロック（正しい）
t("実物⑦: ブレインが読んでいない発言だけ残す（話した後のブロックは外す）", () => {
  const rows = [
    { id: "ed7695c5-0000-0000-0000-000000000000", status: "unfollowed", brainFullAt: "2026-09-06T09:31:00Z" }, // 全体の読みが 09/06 で止まっている
    { id: "a27f2d0a-0000-0000-0000-000000000000", status: "unfollowed", brainFullAt: "2026-12-23T03:16:00Z" }, // 12:15 の発言を 12:16 に読んだ後にブロック
  ];
  const last = new Map([["ed7695c5-0000-0000-0000-000000000000", "2026-12-21T06:50:00Z"], ["a27f2d0a-0000-0000-0000-000000000000", "2026-12-23T03:15:00Z"]]);
  assert.deepEqual(unreadSkippedTalking(rows, last), [{ id8: "ed7695c5", status: "unfollowed", lastAt: "2026-12-21T06:50:00Z" }]);
  assert.deepEqual(unreadSkippedTalking([{ ...rows[1], brainFullAt: null }], last).map((x) => x.id8), ["a27f2d0a"]); // 一度も読んでいなければ残す
});
t("実物⑦: 読んでいない発言がある会話＝赤（id 頭8字と最後の発言の JST が出る）・読めないと？", () => {
  const r = st({ ...green, talkingWhileSkipped: [{ id8: "ed7695c5", status: "unfollowed", lastAt: "2026-12-21T06:50:00Z" }] }, "talking_while_skipped");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("会話 1") && r.why.includes("ed7695c5 unfollowed・最後 12-21 15:50"));
  assert.equal(st({ ...green, talkingWhileSkipped: null }, "talking_while_skipped").state, "unknown");
});
t("お客様の LINE の途切れ（2027-01-02 の実物）: 元日 17:42 から昼の時間だけで 15.7時間＝赤・読めないと？・夜をまたいだだけなら緑", () => {
  const jst = (s: string) => Date.parse(`${s}+09:00`);
  const at = (last: string, now: string) => st({ ...green, nowMs: jst(now), lineSilence: { lastAt: new Date(jst(last)).toISOString() } }, "line_silence");
  const r = at("2027-01-01T17:42:38", "2027-01-02T20:25:00");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("01-01 17:42") && r.why.includes("昼の時間だけで 15.7時間") && r.why.includes("全部では 26.7時間"), r.why);
  assert.equal(at("2026-11-06T22:57:00", "2026-11-07T14:20:00").state, "ok"); // 170日で一番長い空き（15.4時間・夜をまたぐ・昼だけ 5.3時間）
  assert.equal(at("2027-01-01T00:32:00", "2027-01-01T15:42:00").state, "ok"); // 昼だけの一番長い空き（6.7時間）
  assert.equal(at("2027-01-01T17:42:38", "2027-01-02T12:30:00").state, "ok"); assert.equal(at("2027-01-01T17:42:38", "2027-01-02T12:45:00").state, "bad"); // 線を越える時刻（翌日の昼 12:42）
  assert.equal(st({ ...green, lineSilence: null }, "line_silence").state, "unknown"); assert.equal(st({ ...green, lineSilence: { lastAt: null } }, "line_silence").state, "unknown");
});
t("直った後は3日で緑に戻る（古い9日の抜けで1週間赤が残らない）", () => {
  assert.equal(st({ ...green, morningRuns: ["2026-12-23", "2026-12-22", "2026-12-21", "2026-12-13"] }, "morning_report_daily").state, "ok");
  // 一日おきに抜ける（揺れる）時は直近3日に抜けが入るので赤
  assert.equal(st({ ...green, morningRuns: ["2026-12-23", "2026-12-21", "2026-12-19", "2026-12-17"] }, "morning_report_daily").state, "bad");
});
t("9時を過ぎて今日の分が無い＝赤・9時前は昨日までの7日で見る", () => {
  const noToday = green.morningRuns!.filter((d) => d !== "2026-12-23").concat("2026-12-16");
  const r = st({ ...green, morningRuns: noToday }, "morning_report_daily");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("今日の分がまだ無い"));
  const before9 = Date.parse("2026-12-23T22:30:00Z"); // JST 12/24 07:30
  assert.equal(st({ ...green, nowMs: before9 }, "morning_report_daily").state, "ok");
  assert.equal(st({ ...green, morningRuns: null }, "morning_report_daily").state, "unknown");
});
// 12/23 昼の実物 ⑧: 台帳は 12/05 から足されず未回答17（10/23〜・一度も見せていない）・晩の口の控え15問（12/12）が台帳の外・答え待ちの作業は3日で47行
const q1223 = { open: Array.from({ length: 17 }, (_, i) => ({ id8: `q${i}`, touchedAt: i === 0 ? "2026-10-23T01:00:00Z" : "2026-12-05T01:00:00Z" })), lastCreatedAt: "2026-12-05T01:00:00Z", waitingOwner3d: 47, pending: { rows: 15, at: "2026-12-12T13:38:58Z" } };
t("実物⑧: 確認事項が台帳に入らず見せてもいない＝赤（3つの理由が全部出る）", () => {
  const r = st({ ...green, ownerQuestions: q1223 }, "owner_questions_stock");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("答え待ちの作業が3日で 47行") && r.why.includes("最後に足したのは 12-05"));
  assert.ok(r.why.includes("控えに 15問") && r.why.includes("12-12 から"));
  assert.ok(r.why.includes("見せていない未回答 17問") && r.why.includes("一番古いのは 10-23"));
});
t("問いを足して見せ直し・控えを入れれば緑（答え待ちの作業が多くても、台帳の問いと一緒に動いていれば赤にしない）", () => {
  const fixed = { open: [{ id8: "a", touchedAt: "2026-12-23T01:30:00Z" }, { id8: "b", touchedAt: "2026-12-23T01:30:00Z" }], lastCreatedAt: "2026-12-23T01:00:00Z", waitingOwner3d: 47, pending: { rows: 0, at: "2026-12-12T13:38:58Z" } };
  assert.equal(st({ ...green, ownerQuestions: fixed }, "owner_questions_stock").state, "ok");
  // 古い問いでも、見せ直した（updated_at を今にした）なら新しく足していなくても緑
  assert.equal(st({ ...green, ownerQuestions: { ...fixed, lastCreatedAt: "2026-12-05T01:00:00Z" } }, "owner_questions_stock").state, "ok");
  // 答え待ちが無く未回答も無ければ緑・控えの日付が2日以内なら残っていても待つ
  assert.equal(st({ ...green, ownerQuestions: { open: [], lastCreatedAt: null, waitingOwner3d: 0, pending: { rows: 3, at: "2026-12-22T13:00:00Z" } } }, "owner_questions_stock").state, "ok");
  assert.equal(st({ ...green, ownerQuestions: null }, "owner_questions_stock").state, "unknown");
});
// 2027-01-01 統括役（#2005 (5'')）: 12/31 の 69749c06 は決めを引かずに作られ、予想の行も読めない形だった
t("聞く前に決めを引いた印: 印が無い・読めない予想の行は赤・予想の無い問いは数えない・古い読みは unknown", () => {
  const base = green.ownerQuestions!;
  const mk = (open: Array<{ id8: string; touchedAt: string; aiVerdict?: string | null }>) => ({ ...green, ownerQuestions: { ...base, open } });
  const at = "2026-12-22T03:00:00Z";
  const marked = "予想: 約束の返信が先｜軸: 入居日の聞かれ方｜原則: 〔KB: 3b053f2f P1 退去予定〕退去予定と同じ扱い｜自信: 中";
  assert.equal(st(mk([{ id8: "a", touchedAt: at, aiVerdict: marked }, { id8: "b", touchedAt: at, aiVerdict: null }]), "owner_question_kb_mark").state, "ok");
  const r = st(mk([{ id8: "a", touchedAt: at, aiVerdict: "予想: A｜軸: B｜原則: 退去予定と同じ扱い｜自信: 中" }, { id8: "c", touchedAt: at, aiVerdict: "予想: A｜軸: B｜原則の候補が2つ: X・Y｜自信: 中" }]), "owner_question_kb_mark");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("印の無い未回答 1問（a）") && r.why.includes("読めない未回答 1問（c）"), r.why);
  assert.equal(st(mk([{ id8: "a", touchedAt: at }]), "owner_question_kb_mark").state, "unknown");
  assert.equal(st({ ...green, ownerQuestions: null }, "owner_question_kb_mark").state, "unknown");
  assert.equal(st(mk([]), "owner_question_kb_mark").state, "ok");
});
// 12/23 昼の実物 ⑨: 指摘の帳面 396行のうち301行が受けたまま（11/10〜）・7日で帳面に入った行は0・同じ7日で竹内さんの決定は設計知見に入っていた
t("実物⑨: 決定を設計知見に入れたのに帳面は0・受けたままが3日を超える＝赤（両方の理由）", () => {
  const r = st({ ...green, ownerPointers: { receivedOld: 301, oldestReceivedAt: "2026-11-10T03:00:00Z", created7d: 0, kbDecisions7d: 9 } }, "owner_pointers_flow");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("設計知見に 9行入れたのに、指摘の帳面に入った行は0") && r.why.includes("受けたまま3日を超える指摘 301") && r.why.includes("2026-11-10"));
  // 決定が7日で0なら、帳面が0でも「入っていない」の赤にはしない（受けたままだけを見る）
  assert.equal(st({ ...green, ownerPointers: { receivedOld: 0, oldestReceivedAt: null, created7d: 0, kbDecisions7d: 0 } }, "owner_pointers_flow").state, "ok");
  assert.equal(st({ ...green, ownerPointers: null }, "owner_pointers_flow").state, "unknown");
});
// 12/23 昼の実物 ⑩: 晩の費用0の仕事の出力（night-out/2026-12-22）の先頭の誤りをそのまま使う
const out = (name: string, status: string, body: string) => ({ name, body: `# ${name}\n# 引数: scripts/${name}.ts\n# 終わりの番号: ${status}・2秒・2026-12-22T13:00:25.014Z\n\n${body}` });
t("実物⑩の数え: 鍵が無い・公開の鍵の拒否・鍵の未設定は鍵、ENOENT と「の JSON が要る」は前の段の連鎖、それ以外はその他（頭の無いファイルは数えない）", () => {
  const n = nightOutTally([
    out("audit-route-progress-takeuchi", "1", "# stderr\n[supabase-server] SUPABASE_SERVICE_ROLE_KEY が無いので公開キーで動かします\nError: supabaseKey is required."),
    out("audit-aix-miss-causes", "1", "  message: 'permission denied for table quality_daily'"),
    out("find-aix-gaps", "2", "# stderr\nNEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が未設定（--env-file=.env.local）"),
    out("audit-route-next-stone", "1", "Error: ENOENT: no such file or directory, open 'C:\\Users\\x\\.claude\\exam-cache\\conductor-marks\\route-progress-60d-2026-12-22.json'"),
    out("audit-promise-lifecycle", "1", "# stderr\n--kinds と --b1 の JSON が要る"),
    out("audit-route-station-daily", "1", "# stderr\n--from=<audit-route-progress-takeuchi の json> が要る"),
    out("mechanism-candidates", "0", "書いた: mechanism-candidates.json"),
    out("audit-new-thing", "1", "TypeError: x is not a function"),
    { name: "README", body: "メモ" },
  ]);
  assert.deepEqual(n, { total: 8, failed: 7, keyFailed: 3, chainFailed: 3, otherFailed: ["audit-new-thing"], writeRefused: [], mustPass: NIGHT_MUST_PASS.map((p) => ({ ...p, name: null, code: null })) });
});
// 2027-01-02 作業員W1（#2282・統括役の頼み ③）: 01/01 の晩の実物の形（178本中 落ち 3本＝4本以下で緑だった・2本は quality_daily_scope_chk の断り）
t("実物（01/01 の晩）: 表の決まりの断りは writeRefused に分ける（鍵より後・連鎖より前・その他に入れない）", () => {
  const n = nightOutTally([
    out("audit-miss-layer", "1", "外れの層（…）\nquality_daily: new row for relation \"quality_daily\" violates check constraint \"quality_daily_scope_chk\""),
    out("audit-exam-writer-match", "1", "quality_daily（試験・2027-01-02）: 39行を書かない（quality_daily の scope の決まりの外: scope exam・quality_daily_scope_chk は takeuchi・all・draft・employee だけ）"),
    out("audit-col", "1", "Could not find the 'shadow_x' column of 'quality_daily' in the schema cache"),
    out("audit-dup", "1", "ON CONFLICT DO UPDATE command cannot affect row a second time"),
    out("audit-brain-openai-forecast", "1", "# stderr\ncanceling statement due to statement timeout"),
    out("audit-key-and-check", "1", "permission denied for table quality_daily\nviolates check constraint"),
    out("audit-ok", "0", "quality_daily: 12行"),
  ]);
  assert.deepEqual(n.writeRefused, ["audit-miss-layer", "audit-exam-writer-match", "audit-col", "audit-dup"]);
  assert.equal(n.keyFailed, 1);
  assert.deepEqual(n.otherFailed, ["audit-brain-openai-forecast"]);
  assert.equal(n.failed, 6);
});
t("表の決まりの断りは1本でも赤（01/01 の晩 178本中 落ち 3本＝前は緑）・断りの無い落ち 3本は今まで通り緑", () => {
  const base = { night: "2026-12-22", total: 178, failed: 3, keyFailed: 0, chainFailed: 0 };
  const r = st({ ...green, nightJobs: { ...base, otherFailed: ["audit-brain-openai-forecast"], writeRefused: ["audit-miss-layer", "audit-exam-writer-match"] } }, "night_zero_cost_jobs");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("表の決まりに書き込みを断られた台本 2本") && r.why.includes("audit-miss-layer") && r.why.includes("178本中 落ち 3本"), r.why);
  assert.equal(st({ ...green, nightJobs: { ...base, otherFailed: ["a", "b", "c"], writeRefused: [] } }, "night_zero_cost_jobs").state, "ok");
  assert.equal(st({ ...green, nightJobs: { ...base, otherFailed: ["a", "b", "c"] } }, "night_zero_cost_jobs").state, "ok"); // 前の形の事実（writeRefused 無し）
  const many = st({ ...green, nightJobs: { ...base, failed: 6, otherFailed: ["a", "b", "c", "d"], writeRefused: ["audit-miss-layer", "audit-col"] } }, "night_zero_cost_jobs");
  assert.equal(many.state, "bad");
  assert.ok(many.why.includes("表の決まりの断り 2: audit-miss-layer・audit-col"), many.why);
});
t("実物⑩: 12/22 の晩 116本中73本落ち（鍵 56）＝赤・型の内訳を出す", () => {
  const r = st({ ...green, nightJobs: { night: "2026-12-22", total: 116, failed: 73, keyFailed: 56, chainFailed: 17, otherFailed: [] } }, "night_zero_cost_jobs");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("116本中 73本落ちた") && r.why.includes("DB の鍵 56") && r.why.includes("前の段の連鎖 17"));
});
t("晩に流れていない（12/13・14・17・18 の形）＝赤・23時を過ぎたら今晩の分を待つ", () => {
  const r = st({ ...green, nightJobs: { ...green.nightJobs!, night: "2026-12-21" } }, "night_zero_cost_jobs");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("12-22 の晩に流れていない") && r.why.includes("12-21 の晩"));
  assert.equal(st({ ...green, nowMs: Date.parse("2026-12-23T14:30:00Z") }, "night_zero_cost_jobs").state, "bad"); // JST 23:30・今晩 12/23 の分が無い
  assert.equal(st({ ...green, nowMs: Date.parse("2026-12-23T13:30:00Z") }, "night_zero_cost_jobs").state, "ok"); // JST 22:30・まだ流している途中
  assert.equal(st({ ...green, nightJobs: { night: null, total: 0, failed: 0, keyFailed: 0, chainFailed: 0, otherFailed: [] } }, "night_zero_cost_jobs").state, "bad");
});
t("鍵でない落ちが4本までは緑（12/12 までのいつもの晩は1本前後）・5本で赤・鍵で1本でも赤・置き場が無ければ？", () => {
  const four = { night: "2026-12-22", total: 116, failed: 4, keyFailed: 0, chainFailed: 0, otherFailed: ["a", "b", "c", "d"] };
  assert.equal(st({ ...green, nightJobs: four }, "night_zero_cost_jobs").state, "ok");
  assert.equal(st({ ...green, nightJobs: { ...four, failed: 5, otherFailed: ["a", "b", "c", "d", "e"] } }, "night_zero_cost_jobs").state, "bad");
  assert.equal(st({ ...green, nightJobs: { ...four, failed: 1, keyFailed: 1, otherFailed: [] } }, "night_zero_cost_jobs").state, "bad");
  assert.equal(st({ ...green, nightJobs: null }, "night_zero_cost_jobs").state, "unknown");
});
// 12/28 朝の実物 ⑫: 12/27 の晩の鎖が 23:18（14:18Z）の「約束の種類の数え」の後で止まった（23:28 に係を起動し直した）。出力 68本・名簿 141本・落ち 1本＝今までは緑
t("実物⑫: 鎖の名簿と並べ、最後の出力から 90分を過ぎて足りなければ赤（何本中何本・最後の時刻・流れていない台本を出す）", () => {
  const chain = { expected: 141, have: 68, missing: ["audit-promise-kept", "list-done-at-backfill", "audit-promise-reminders", "dump-decision-odp", "audit-promise-lifecycle"], lastAtMs: Date.parse("2026-12-27T14:18:06Z") };
  const f = { ...green, nowMs: Date.parse("2026-12-27T22:39:00Z"), nightJobs: { night: "2026-12-27", total: 72, failed: 1, keyFailed: 0, chainFailed: 0, otherFailed: ["audit-viewing-sync"], chain } };
  const r = st(f, "night_zero_cost_jobs");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("鎖が途中で止まった") && r.why.includes("名簿 141本中 68本") && r.why.includes("最後の出力 23:18") && r.why.includes("audit-promise-kept"), r.why);
  // 流している途中（最後の出力から 20分）は緑のまま・途中の数を出す
  const mid = st({ ...f, nowMs: Date.parse("2026-12-27T14:38:06Z") }, "night_zero_cost_jobs");
  assert.equal(mid.state, "ok");
  assert.ok(mid.why.includes("流している途中") && mid.why.includes("20分前"), mid.why);
  // ちょうど 90分で赤（線の上）
  assert.equal(st({ ...f, nowMs: Date.parse("2026-12-27T14:18:06Z") + NIGHT_CHAIN_STALL_MIN * 60_000 }, "night_zero_cost_jobs").state, "bad");
  // 全部流れた晩・名簿の無い事実（今までの形）は今まで通り
  assert.equal(st({ ...f, nightJobs: { ...f.nightJobs, chain: { ...chain, have: 141, missing: [] } } }, "night_zero_cost_jobs").state, "ok");
  assert.equal(st({ ...f, nightJobs: { ...f.nightJobs, chain: null } }, "night_zero_cost_jobs").state, "ok");
  // 出力に時刻の行が1つも無いのに足りない＝赤（黙って止まった）
  assert.equal(st({ ...f, nightJobs: { ...f.nightJobs, chain: { ...chain, lastAtMs: null } } }, "night_zero_cost_jobs").state, "bad");
  // 落ちが5本の晩は今まで通り落ちの赤が先
  assert.ok(st({ ...f, nightJobs: { ...f.nightJobs, failed: 5, otherFailed: ["a", "b", "c", "d", "e"] } }, "night_zero_cost_jobs").why.includes("5本落ちた"));
});
t("実物⑫の数え: 名簿の順で無い物を並べ、名簿に無いファイル（朝の回の -morning・頭の無い物）は数えない・時刻は名簿の台本の一番新しい物", () => {
  const files = [out("audit-a", "0", "済み"), out("audit-c", "1", "x"), { name: "audit-night-results-morning", body: "# x\n# 終わりの番号: 0・3秒・2026-12-27T19:01:00.000Z\n" }, { name: "README", body: "メモ" }];
  files[1] = { name: "audit-c", body: files[1].body.replace("2026-12-22T13:00:25.014Z", "2026-12-22T13:05:00.000Z") };
  const c = nightChainFactOf(["audit-a", "audit-b", "audit-c", "audit-d"], files);
  // tail＝最後に出力のある台本（audit-c）より後ろだけ。audit-b は途中の抜け（後ろの audit-c は流れた）
  assert.deepEqual(c, { expected: 4, have: 2, missing: ["audit-b", "audit-d"], lastAtMs: Date.parse("2026-12-22T13:05:00.000Z"), tail: ["audit-d"] });
  assert.deepEqual(nightChainFactOf([], files), { expected: 0, have: 0, missing: [], lastAtMs: null, tail: [] });
  // 1本も出力が無い晩は全部が tail（鎖の頭で止まった）
  assert.deepEqual(nightChainFactOf(["x-1", "x-2"], files).tail, ["x-1", "x-2"]);
  // 頭だけ抜けた（後ろは全部流れた）＝tail 0
  assert.deepEqual(nightChainFactOf(["audit-b", "audit-a", "audit-c"], files).tail, []);
});
// 12/29 13時の見回りの実物 ⑬: 12/28 の晩「名簿 150本中 148本・流れていない audit-switch-mark-places・phrase-source-count」で赤になった。
//   2本は 12/29 の朝に名簿へ足した物で、鎖の順で後ろの exam-problem-candidates・exam-lessons-shadow・all-tests-night は流れていた＝止まっていない
t("実物⑬: 途中の抜けだけ（後ろの台本は流れた＝晩の後に名簿へ足した）は緑で名前を出す・後ろが止まっていれば今まで通り赤", () => {
  const chain = { expected: 150, have: 148, missing: ["audit-switch-mark-places", "phrase-source-count"], lastAtMs: Date.parse("2026-12-28T15:30:45Z"), tail: [] as string[] };
  const f = { ...green, nowMs: Date.parse("2026-12-29T03:38:00Z"), nightJobs: { night: "2026-12-28", total: 154, failed: 1, keyFailed: 0, chainFailed: 0, otherFailed: ["audit-x"], chain } };
  const r = st(f, "night_zero_cost_jobs");
  assert.equal(r.state, "ok", r.why);
  assert.ok(r.why.includes("鎖は最後まで流れた") && r.why.includes("名簿 150本中 148本") && r.why.includes("途中で出力の無い 2本") && r.why.includes("audit-switch-mark-places") && r.why.includes("phrase-source-count"), r.why);
  // 後ろも止まっていた（tail あり）＝赤・流れていないは tail の数・途中の抜けも添える
  const stop = st({ ...f, nightJobs: { ...f.nightJobs, chain: { ...chain, have: 140, missing: [...chain.missing, "z-1", "z-2"], tail: ["z-1", "z-2"] } } }, "night_zero_cost_jobs");
  assert.equal(stop.state, "bad");
  assert.ok(stop.why.includes("鎖が途中で止まった") && stop.why.includes("流れていない 2本: z-1・z-2") && stop.why.includes("途中で出力の無い 2本"), stop.why);
  // 後ろが止まって 90分たたない＝流している途中（緑）
  assert.equal(st({ ...f, nowMs: Date.parse("2026-12-28T15:50:45Z"), nightJobs: { ...f.nightJobs, chain: { ...chain, tail: ["z-1"], missing: [...chain.missing, "z-1"] } } }, "night_zero_cost_jobs").state, "ok");
  // tail の無い前の形の事実は、無い物を全部止まりとみなす（今まで通り赤）
  const old = { expected: chain.expected, have: chain.have, missing: chain.missing, lastAtMs: chain.lastAtMs };
  assert.equal(st({ ...f, nightJobs: { ...f.nightJobs, chain: old } }, "night_zero_cost_jobs").state, "bad");
});
// 2027-01-02 作業員W2（統括役 01/02 18時台の決め ア・NIGHT_MUST_PASS）: 必ず通る段（試験の問題の目録とつなぎ・外れの層・試験のブレインの読み）は1本でも通っていなければ赤。
//   前は exam-rag の終わり 3（表に書けない）が落ち 1本＝緑の行の文の中だけだった（絶対に見る物は緑の行を畳む＝朝に見えない）
t("必ず通る段の数え: 出力の名と終わりの番号（同じ台本の2回目は -2・朝の回の -morning は入れない・出力が無ければ null・2回流れたら落ちた方）・今までの数えは変えない", () => {
  assert.deepEqual(NIGHT_MUST_PASS.map((p) => p.base), ["exam-rag", "audit-miss-layer", "exam-pick"]);
  assert.equal(NIGHT_MUST_PASS_FROM, "2027-01-02", "試験のブレインを始めた晩（exit-chain-watch の EXAM_BRAIN_FROM_NIGHT）が読めていない＝必ず通る段を1晩も見ない");
  assert.deepEqual(
    [isMustPassName("exam-rag", "exam-rag"), isMustPassName("exam-rag", "exam-rag-2"), isMustPassName("exam-rag", "exam-rag-morning"), isMustPassName("exam-pick", "exam-pick-score"), isMustPassName("audit-miss-layer", "audit-miss")],
    [true, true, false, false, false],
  );
  const n = nightOutTally([out("exam-rag", "3", "目録の抜け: 表に書けない 2"), out("audit-miss-layer", "0", "quality_daily: 60行"), out("exam-pick-morning", "1", "x"), out("audit-ok", "0", "ok")]);
  assert.deepEqual(n.mustPass, [
    { base: "exam-rag", ja: "試験の問題の目録とつなぎ", name: "exam-rag", code: "3" },
    { base: "audit-miss-layer", ja: "外れの層と連携の切れ目", name: "audit-miss-layer", code: "0" },
    { base: "exam-pick", ja: "試験のブレインの読み", name: null, code: null },
  ]);
  assert.deepEqual([n.failed, n.otherFailed], [2, ["exam-rag", "exam-pick-morning"]], "今までの数え（落ち・その他）は変えない");
  assert.deepEqual(mustPassOf(new Map([["exam-rag", "0"], ["exam-rag-2", "1"]]))[0], { base: "exam-rag", ja: "試験の問題の目録とつなぎ", name: "exam-rag-2", code: "1" }, "2回流れたら落ちた方");
  assert.deepEqual(mustPassBreaks({}), [], "前の形の事実（mustPass 無し）は数えない");
});
t("必ず通る段の赤: 1本でも落ちたら赤（落ち 1本でも）・後ろは流れたのに出力が無い・名簿に無いも赤・まだ流れていない所は止まりの判定に任せる・止まりと落ちの赤の文に添える・01/02 より前の晩は今まで通り", () => {
  const NOW2 = Date.parse("2027-01-03T00:30:00Z"); // JST 01/03 09:30＝01/02 の晩の後
  const pass = [out("exam-rag", "0", "ok"), out("audit-miss-layer", "0", "ok"), out("exam-pick", "0", "ok"), out("audit-x", "0", "ok")];
  const names = pass.map((x) => x.name);
  const facts = (files: Array<{ name: string; body: string }>, chain?: NonNullable<FlowFacts["nightJobs"]>["chain"]): FlowFacts => ({ ...green, nowMs: NOW2, nightJobs: { night: "2027-01-02", chain, ...nightOutTally(files) } });
  assert.equal(st(facts(pass), "night_zero_cost_jobs").state, "ok");
  assert.equal(st(facts(pass, nightChainFactOf(names, pass)), "night_zero_cost_jobs").state, "ok");
  // exam-rag の終わり 3（表に書けない）＝落ち 1本でも赤・名と番号を出す
  const ragFail = [out("exam-rag", "3", "目録の抜け"), ...pass.slice(1)];
  const rag = st(facts(ragFail), "night_zero_cost_jobs");
  assert.equal(rag.state, "bad");
  assert.ok(rag.why.includes("必ず通る段が通っていない 1本") && rag.why.includes("試験の問題の目録とつなぎ〔exam-rag・終わりの番号 3〕") && rag.why.includes("4本中 落ち 1本"), rag.why);
  // 01/01 の晩の事実（始める前）は今まで通り緑
  assert.equal(st({ ...green, nowMs: Date.parse("2027-01-02T00:30:00Z"), nightJobs: { night: "2027-01-01", ...nightOutTally(ragFail) } }, "night_zero_cost_jobs").state, "ok");
  // 後ろの段は流れたのに出力が無い（途中の抜け）＝赤・名簿に無い（スイッチで外した）＝赤・名簿の無い事実は出力の無い物を数えない
  const noPick = pass.filter((f) => f.name !== "exam-pick");
  const gap = st(facts(noPick, nightChainFactOf(names, noPick)), "night_zero_cost_jobs");
  assert.equal(gap.state, "bad");
  assert.ok(gap.why.includes("試験のブレインの読み〔exam-pick・後ろの段は流れたのに出力が無い〕"), gap.why);
  const absent = st(facts(noPick, nightChainFactOf(names.filter((x) => x !== "exam-pick"), noPick)), "night_zero_cost_jobs");
  assert.equal(absent.state, "bad");
  assert.ok(absent.why.includes("試験のブレインの読み〔exam-pick・晩の名簿に無い"), absent.why);
  assert.equal(st(facts(noPick), "night_zero_cost_jobs").state, "ok");
  // まだ流れていない（tail）・最後の出力から 20分＝流している途中（緑）・もう落ちた必ず通る段は流している途中でも赤
  const mid = { expected: 4, have: 2, missing: ["exam-pick", "audit-x"], lastAtMs: NOW2 - 20 * 60_000, tail: ["exam-pick", "audit-x"] };
  assert.equal(st(facts(pass.slice(0, 2), mid), "night_zero_cost_jobs").state, "ok", "まだ流れていない試験のブレインの読みは止まりの判定に任せる");
  const midBad = st(facts([ragFail[0], pass[1]], mid), "night_zero_cost_jobs");
  assert.equal(midBad.state, "bad");
  assert.ok(midBad.why.includes("必ず通る段が通っていない 1本"), midBad.why);
  // 鎖が止まった晩は止まりの赤の文に添える（止まりの訳を消さない）
  const stop = st(facts([ragFail[0], pass[1]], { ...mid, lastAtMs: NOW2 - NIGHT_CHAIN_STALL_MIN * 60_000 }), "night_zero_cost_jobs");
  assert.equal(stop.state, "bad");
  assert.ok(stop.why.includes("鎖が途中で止まった") && stop.why.includes("必ず通る段が通っていない 1本: 試験の問題の目録とつなぎ〔exam-rag・終わりの番号 3〕"), stop.why);
  // 落ちが5本の晩も落ちの赤の文に添える
  const many = st(facts([...ragFail, ...["a", "b", "c", "d"].map((x) => out(x, "1", "TypeError: x"))]), "night_zero_cost_jobs");
  assert.equal(many.state, "bad");
  assert.ok(many.why.includes("5本落ちた") && many.why.includes("必ず通る段が通っていない 1本"), many.why);
});
// 12/23 昼の実物 ⑪: 12/16 17:13 に .env.local が Vercel CLI で作り直され、鍵の行が消えた（12/23 08:54 まで7日）
t("実物⑪: exam-night の .env.local に鍵の行が無い＝赤（どこに無いかを出す）・.env.local が無いのも赤", () => {
  const r = st({ ...green, envKeys: [{ where: "exam-night（係・晩の台本）", exists: true, hasKey: false }, { where: "元の場所（手で回す台本）", exists: true, hasKey: true }] }, "service_key_files");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("exam-night") && !r.why.includes("元の場所"));
  const gone = st({ ...green, envKeys: [{ where: "exam-night（係・晩の台本）", exists: false, hasKey: false }, green.envKeys![1]] }, "service_key_files");
  assert.equal(gone.state, "bad");
  assert.ok(gone.why.includes(".env.local が無い"));
  assert.equal(st({ ...green, envKeys: null }, "service_key_files").state, "unknown");
  assert.equal(st({ ...green, envKeys: [] }, "service_key_files").state, "unknown");
});
// 12/23 昼の実物 ⑦（W2・KB 1c8fe0f8）: 押せなかった駅・言葉の原因の行 162種が全部 open・閉じた行0、配る口が駅でない行 113行を配っていた
t("実物⑦: 配る口が駅でない行を配っている＝赤（数が出る）", () => {
  const r = st({ ...green, stationLearn: { servedBad: 113, openRecent: 4, closed14d: 2 } }, "station_learn_closing");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("113行"));
});
t("実物⑦: 7日に開いた行があるのに14日で1行も閉じていない＝赤・開いた行が無ければ閉じなくても緑", () => {
  const r = st({ ...green, stationLearn: { servedBad: 0, openRecent: 18, closed14d: 0 } }, "station_learn_closing");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("18種") && r.why.includes("閉じていない"));
  assert.equal(st({ ...green, stationLearn: { servedBad: 0, openRecent: 0, closed14d: 0 } }, "station_learn_closing").state, "ok");
});
t("原因の表を読めない・事実が無い＝？・配る口だけ読めない時は輪が回っていても？（赤は先に出す）", () => {
  assert.equal(st({ ...green, stationLearn: null }, "station_learn_closing").state, "unknown");
  const { stationLearn: _drop, ...noFact } = green; void _drop;
  assert.equal(st(noFact as FlowFacts, "station_learn_closing").state, "unknown");
  assert.equal(st({ ...green, stationLearn: { servedBad: null, openRecent: 4, closed14d: 2 } }, "station_learn_closing").state, "unknown");
  assert.equal(st({ ...green, stationLearn: { servedBad: null, openRecent: 4, closed14d: 0 } }, "station_learn_closing").state, "bad");
});
t("原因の行の数え: 3つの形だけ・7日の open・14日の閉じ（状態が空は open）", () => {
  const d = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
  const got = stationLearnFromCauses([
    { cause_key: "station_missing:realpro:-:小路", status: "open", last_seen: d(30), fixed_at: null },
    { cause_key: "route_missing:itandi:阪神本線", status: null, last_seen: d(100), fixed_at: null },
    { cause_key: "area_unresolved:realpro:all", status: "open", last_seen: d(24 * 8), fixed_at: null },
    { cause_key: "station_missing:realpro:-:谷町4丁目", status: "fixed", last_seen: d(24 * 20), fixed_at: d(5) },
    { cause_key: "station_missing:realpro:-:難波", status: "fixed", last_seen: d(24 * 30), fixed_at: d(24 * 15) },
    { cause_key: "fill_timeout:realpro", status: "open", last_seen: d(1), fixed_at: null },
  ], NOW);
  assert.deepEqual(got, { openRecent: 2, closed14d: 1, recurred: 0 });
});
// 2026-12-26 W2（#1445・KB b7a0c71e）: 閉じた後にまた出た行（bumpCauses は開き直さない）・毎朝の「確かな物だけ当てる」の要約
t("#1445: 閉じた後にまた出た行を数える（閉じた時刻より後の last_seen・1分のずれは見ない・ignored は数えない）", () => {
  const d = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
  const got = stationLearnFromCauses([
    { cause_key: "station_missing:realpro:-:柏里", status: "fixed", last_seen: d(1), fixed_at: d(5) },
    { cause_key: "area_unresolved:itandi:柏里", status: "fixed", last_seen: d(5), fixed_at: d(5) },
    { cause_key: "area_unresolved:itandi:野里", status: "ignored", last_seen: d(1), fixed_at: d(5) },
    { cause_key: "station_missing:realpro:-:花川", status: "fixed", last_seen: null, fixed_at: d(5) },
  ], NOW);
  assert.equal(got.recurred, 1);
  assert.equal(got.closed14d, 4, "閉じた（ignored も閉じの数には入る）");
  const r = st({ ...green, stationLearn: { servedBad: 0, openRecent: 4, closed14d: 2, recurred: 1 } }, "station_learn_closing");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("また出た") && r.why.includes("再発 1"));
});
const applyFact = (o: Partial<NonNullable<NonNullable<FlowFacts["stationLearn"]>["apply"]>> = {}) => ({
  lastApplyAt: new Date(NOW - 20 * 3_600_000).toISOString(), lastOver: false, runs14d: 3, fixed14d: 6, line14d: 0, typo14d: 0, town14d: 6, closedByApply14d: 6, ignored14d: 0, reverted14d: 0, reverted7d: 0, codeStale: 2, ...o,
});
t("#1445: 毎朝の当て＝緑は 閉じた・直した・戻した を出す／止まり・上限超え・7日の戻し＝赤／要約が無い＝まだ回っていない（赤にしない）", () => {
  const ok = st({ ...green, stationLearn: { servedBad: 0, openRecent: 4, closed14d: 6, recurred: 0, apply: applyFact() } }, "station_learn_closing");
  assert.equal(ok.state, "ok");
  assert.ok(ok.why.includes("14日で閉じた 6行（当てで 6）") && ok.why.includes("直した 6（路線 0・誤字 0・町→所在地 6）") && ok.why.includes("外した（大阪の外）0") && ok.why.includes("戻した 0"), ok.why);
  // 12/26 竹内さんの決め a56c86d6: 大阪の外を外した数は直した数と分けて出す（外しは赤にしない・閉じの数にも入れない＝画面の「無視」と同じく閉じた時刻は空）
  const ign = st({ ...green, stationLearn: { servedBad: 0, openRecent: 4, closed14d: 6, recurred: 0, apply: applyFact({ ignored14d: 15 }) } }, "station_learn_closing");
  assert.equal(ign.state, "ok"); assert.ok(ign.why.includes("外した（大阪の外）15") && ign.why.includes("直した 6（"), ign.why);
  const stale = st({ ...green, stationLearn: { servedBad: 0, openRecent: 4, closed14d: 6, apply: applyFact({ lastApplyAt: new Date(NOW - 60 * 3_600_000).toISOString() }) } }, "station_learn_closing");
  assert.equal(stale.state, "bad"); assert.ok(stale.why.includes("60時間") && stale.why.includes("50時間"), stale.why);
  const never = st({ ...green, stationLearn: { servedBad: 0, openRecent: 4, closed14d: 6, apply: applyFact({ lastApplyAt: null }) } }, "station_learn_closing");
  assert.equal(never.state, "bad"); assert.ok(never.why.includes("1度も"));
  const over = st({ ...green, stationLearn: { servedBad: 0, openRecent: 4, closed14d: 6, apply: applyFact({ lastOver: true }) } }, "station_learn_closing");
  assert.equal(over.state, "bad"); assert.ok(over.why.includes("上限"));
  const rev = st({ ...green, stationLearn: { servedBad: 0, openRecent: 4, closed14d: 6, apply: applyFact({ reverted7d: 2, reverted14d: 2 }) } }, "station_learn_closing");
  assert.equal(rev.state, "bad"); assert.ok(rev.why.includes("7日で戻した 2") && rev.why.includes("戻した 2"));
  const none = st({ ...green, stationLearn: { servedBad: 0, openRecent: 4, closed14d: 2, apply: null } }, "station_learn_closing");
  assert.equal(none.state, "ok"); assert.ok(none.why.includes("まだ回っていない"));
});
// 12/23 14時の実物 ⑫〜⑯（竹内さん「作業が止まったこと分かってない・投げ出したやつも後で分かるように」KB ec8cb2ad・c6a9eb08）
t("実物⑫: 持ち主のいない building が3日超え＝赤（持ち主ごとの数と優先0〜2 の行を出す）", () => {
  const ledgerOpen = [
    { id: 744, stage: "building", priority: 0, owner: "作業員A", updatedAt: "2026-12-01T00:00:00Z", title: "【決定】同じ場面で竹内さんの一手が割れる番" },
    { id: 658, stage: "testing", priority: 1, owner: "作業員L", updatedAt: "2026-12-05T00:00:00Z", title: "統括の把握能力" },
    { id: 900, stage: "blocked", priority: 5, owner: "作業員L", updatedAt: "2026-12-20T00:00:00Z", title: "7日以内の blocked" },
  ];
  const r = st({ ...green, ledgerOpen }, "abandoned_work_items");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("投げ出しの候補 2行") && r.why.includes("作業員A 1") && r.why.includes("#744"));
  assert.equal(st({ ...green, ledgerOpen: null }, "abandoned_work_items").state, "unknown");
});
t("実物⑬: 途中のまま3日を超えた work_log の作業＝赤・待ち（waiting_owner）は数えない", () => {
  const threads = [{ task: "夜の試験の前倒し（10/24 run-queue）", status: "progress", at: "2026-10-24T00:00:00Z", actor: "session" }, { task: "竹内さん待ち", status: "waiting_owner", at: "2026-12-01T00:00:00Z", actor: "統括役" }];
  const r = st({ ...green, threads }, "work_log_unclosed");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("閉じていない作業 1") && r.why.includes("30日超 1"));
});
// 2027-01-02 統括役（01/02 00:38 の赤 576）: 作業名の #番号で台帳に結ぶ。開いた行が持つ作業は台帳の側で見張る＝ここでは赤にしない
t("実物⑬b: 途中の作業のうち台帳の開いた行が持つ物は数えず、結び先の無い物と台帳が閉じた物だけ赤・段が読めなければ前の数え方", () => {
  const at = "2026-12-20T00:00:00Z";
  const threads = [
    { task: "#2253 の1歩目（W2）", status: "progress", at, actor: "W2" },
    { task: "#1487 の続き（W2）", status: "progress", at, actor: "W2" },
    { task: "夜の試験の前倒し（10/24 run-queue）", status: "progress", at: "2026-10-24T00:00:00Z", actor: "session" },
  ];
  const r = st({ ...green, threads, threadLedger: { "2253": "todo", "1487": "done" } }, "work_log_unclosed");
  assert.equal(r.state, "bad");
  assert.ok(r.why.startsWith("途中（progress・started）のまま3日を超えて閉じていない作業 2（"), r.why);
  assert.ok(r.why.includes("台帳の開いた行が持つ作業 1") && r.why.includes("台帳が閉じたのに途中 1"), r.why);
  const held = st({ ...green, threads: threads.slice(0, 1), threadLedger: { "2253": "testing" } }, "work_log_unclosed");
  assert.equal(held.state, "ok", "台帳の開いた行が持つだけなら緑");
  assert.ok(held.why.includes("台帳の開いた行が持っている"), held.why);
  const none = st({ ...green, threads, threadLedger: null }, "work_log_unclosed");
  assert.ok(none.state === "bad" && none.why.includes("閉じていない作業 3"), "段が読めなければ前の数え方（全部赤）");
});
t("実物⑭: building を持つ作業員の最後の動きが6時間より前＝赤", () => {
  const r = st({ ...green, workers: [{ name: "W1", building: 3, lastMoveAt: "2026-12-22T17:00:00Z" }] }, "workers_moving");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("W1") && r.why.includes("9時間前"));
  assert.equal(st({ ...green, workers: [] }, "workers_moving").state, "ok");
});
t("実物⑮: 物差しが 12/08 1,521行 → 12/22 134行＝赤・消えた種類を出す", () => {
  const rows = [134, 39, 39, 39, 39, 39, 39, 39, 579, 1172, 1598, 1521, 1500, 1400, 1450];
  const metrics = { days: rows.map((n, i) => ({ day: `2026-12-${String(22 - i).padStart(2, "0")}`, rows: n })), lastFamilies: ["core", "watch"], baseFamilies: ["aix_miss", "core", "watch", "chain"] };
  const r = st({ ...green, metrics }, "metrics_flowing");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("134") && r.why.includes("消えた種類 2") && r.why.includes("aix_miss"));
});
// 12/24 W1: 第2の竹内の取り込み（表が無い＝？・成功が26時間を超える／まだ無い＝赤・採点待ち4件＝赤）
t("第2の竹内: 表が無い（DDL の前）＝？", () => assert.equal(st({ ...green, secondTakeuchi: null }, "second_takeuchi_import").state, "unknown"));
// 12/24 夜 W1（#1649）: 試験の問題の書き手の札。表が無い＝？・最後の晩が50時間より前＝赤・2晩続けて札の付かない問題＝赤
t("書き手の札: 表が無い＝？", () => assert.equal(st({ ...green, writerLabels: null }, "exam_writer_labels").state, "unknown"));
t("書き手の札: 最後の晩が50時間より前＝赤", () => assert.equal(st({ ...green, writerLabels: { ...green.writerLabels!, builtAt: "2026-12-20T20:00:00Z" } }, "exam_writer_labels").state, "bad"));
t("書き手の札: 2晩続けて札の付かない問題＝赤", () => { const r = st({ ...green, writerLabels: { ...green.writerLabels!, unlabeled: [{ id: "q512", since: "2026-12-21T13:00:00Z" }] } }, "exam_writer_labels"); assert.equal(r.state, "bad"); assert.match(r.why, /q512/); });
t("書き手の札: 札の付かない問題が1晩だけ＝緑（数を出す）", () => { const r = st({ ...green, writerLabels: { ...green.writerLabels!, unlabeled: [{ id: "q512", since: "2026-12-22T13:00:00Z" }] } }, "exam_writer_labels"); assert.equal(r.state, "ok"); assert.match(r.why, /札の無い問題 1/); });
// 12/24 夜 W1（#1635）: 種類ごとの数え。2回続けて同じ所が抜けたら赤・1回は待つ・数えた回が無ければ？
{
  const cov = (missing: Record<string, number>, complete = true) => ({ from: "2026-12-14T20:20:00Z", to: "2026-12-21T20:20:00Z", complete, why: complete ? [] : ["時間切れ"], built: 120, inTable: 119, missing, missing8: { sent_line: ["msg:00000001"] }, noTarget: 0, identityGaps: {}, unknownWriter: null, ms: 900 });
  const withCov = (runs: Array<{ at: string; coverage: unknown }>) => ({ ...green, secondTakeuchi: { ...green.secondTakeuchi!, coverage: runs } });
  t("第2の竹内の数え: 表が無い＝？", () => assert.equal(st({ ...green, secondTakeuchi: null }, "second_takeuchi_coverage").state, "unknown"));
  t("第2の竹内の数え: 数えた回がまだ無い（前の版の回だけ）＝？", () => assert.equal(st(withCov([{ at: "2026-12-22T20:20:00Z", coverage: null }]), "second_takeuchi_coverage").state, "unknown"));
  t("第2の竹内の数え: 抜け1回目は待つ", () => assert.equal(st(withCov([{ at: "2026-12-23T20:20:00Z", coverage: cov({ sent_line: 1 }) }, { at: "2026-12-22T20:20:00Z", coverage: cov({}) }]), "second_takeuchi_coverage").state, "ok"));
  t("第2の竹内の数え: 2回続けて同じ所が抜けた＝赤（月曜の回は飛ばす）", () => { const r = st(withCov([{ at: "2026-12-23T20:20:00Z", coverage: cov({ sent_line: 1 }) }, { at: "2026-12-22T20:20:00Z", coverage: { skipped: "weekly" } }, { at: "2026-12-21T20:20:00Z", coverage: cov({ sent_line: 2 }) }]), "second_takeuchi_coverage"); assert.equal(r.state, "bad"); assert.match(r.why, /sent_line 1.*msg:00000001/); });
  t("第2の竹内の数え: 2回続けて数え切れない＝赤", () => assert.equal(st(withCov([{ at: "2026-12-23T20:20:00Z", coverage: cov({}, false) }, { at: "2026-12-22T20:20:00Z", coverage: cov({}, false) }]), "second_takeuchi_coverage").state, "bad"));
}
t("第2の竹内: 取り込みの成功がまだ無い・最後の回の誤りを出す＝赤", () => {
  const r = st({ ...green, secondTakeuchi: { lastImportOkAt: null, lastImportError: "takeuchi_records: relation does not exist", records: 0, records7d: 0, unscored3d: 0 } }, "second_takeuchi_import");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("まだ無い") && r.why.includes("relation"));
});
t("第2の竹内: 成功が30時間前＝赤・25時間前＝緑", () => {
  assert.equal(st({ ...green, secondTakeuchi: { ...green.secondTakeuchi!, lastImportOkAt: new Date(NOW - 30 * 3_600_000).toISOString() } }, "second_takeuchi_import").state, "bad");
  assert.equal(st({ ...green, secondTakeuchi: { ...green.secondTakeuchi!, lastImportOkAt: new Date(NOW - 25 * 3_600_000).toISOString() } }, "second_takeuchi_import").state, "ok");
});
t("第2の竹内: 答えの後3日を過ぎた採点待ち4件＝赤・3件＝緑", () => {
  assert.equal(st({ ...green, secondTakeuchi: { ...green.secondTakeuchi!, unscored3d: 4 } }, "second_takeuchi_import").state, "bad");
  assert.equal(st({ ...green, secondTakeuchi: { ...green.secondTakeuchi!, unscored3d: 3 } }, "second_takeuchi_import").state, "ok");
});
// 2026-12-28 統括役（#2009）: 12/27 23時台〜12/28 0時台の竹内さんの答え17行が owner_verdict に入ったまま answer・answered_at が空＝取り込まれず採点待ちも 0 で緑だった型
t("第2の竹内: 答え済みなのに答えか答えの時刻が空の問い＝赤（採点待ち 0 でも）・0＝緑・読めない（null）＝今まで通り", () => {
  const r = st({ ...green, secondTakeuchi: { ...green.secondTakeuchi!, unscored3d: 0, brokenAnswered: 17 } }, "second_takeuchi_import");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("17件") && r.why.includes("owner-questions.ts --answer"), r.why);
  assert.equal(st({ ...green, secondTakeuchi: { ...green.secondTakeuchi!, brokenAnswered: 0 } }, "second_takeuchi_import").state, "ok");
  assert.equal(st({ ...green, secondTakeuchi: { ...green.secondTakeuchi!, brokenAnswered: null } }, "second_takeuchi_import").state, "ok");
});
t("第2の竹内: 判定の欄が5つの名前以外（説明つきの「外れ:軸（…）」等）＝赤・任せたは名前の内", () => {
  const r = st({ ...green, secondTakeuchi: { ...green.secondTakeuchi!, oddVerdict: 2 } }, "second_takeuchi_import");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("2件") && r.why.includes("任せた"), r.why);
  assert.equal(st({ ...green, secondTakeuchi: { ...green.secondTakeuchi!, oddVerdict: 0 } }, "second_takeuchi_import").state, "ok");
});
// 12/24 W1（#1600）: 朝の報告の竹内さんの番の物差し（組ごとに n<10 が3日続いたら赤）
t("竹内さんの番の物差し: 12/21〜23 の実物（文 0・0・0・両方の行なし）＝赤・読めない組と数を出す", () => {
  const ownerTurnN = ["2026-12-23", "2026-12-22", "2026-12-21"].map((day) => ({ day, n: { reply_match: 0, aix_first_match: 0, "growth:combo:本当の一致": day === "2026-12-21" ? null : 23 } }));
  const r = st({ ...green, ownerTurnN }, "owner_turn_metric_readable");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("12-23・12-22・12-21") && r.why.includes("文（0・0・0）") && r.why.includes("両方（0・0・0）") && !r.why.includes("一手（"), r.why);
});
t("竹内さんの番の物差し: 読めない・物差しのある日が3日に足りない＝？", () => {
  assert.equal(st({ ...green, ownerTurnN: null }, "owner_turn_metric_readable").state, "unknown");
  assert.equal(st({ ...green, ownerTurnN: green.ownerTurnN!.slice(0, 2) }, "owner_turn_metric_readable").state, "unknown");
});
t("竹内さんの番の物差し: 14日の窓が書かれれば1日の値が少なくても緑・一番多い n を出す", () => {
  const r = st(green, "owner_turn_metric_readable");
  assert.equal(r.state, "ok");
  assert.ok(r.why.includes("文 37・37・37") && r.why.includes("両方 18・18・18"), r.why);
});
// 12/24 W1（#1591・統括役の決め 2・C 確かめ）: 見込みの突き合わせが判定できているか
t("見込み: 12/24 の実物（窓を過ぎた 174 のうち pending 162）＝赤・細い物の数も出す", () => {
  const r = st({ ...green, forecastHealth: { ...green.forecastHealth!, metric: "core:conductor_aix", past: 174, pendingPast: 162, thin: 0 } }, "forecast_judgeable");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("窓を過ぎた見込み 174 のうち pending 162（半分を超える）") && r.why.includes("細い（n<MIN_N）で別に数えた 0"), r.why);
});
t("見込み: ちょうど半分は緑・半分を超えたら赤・窓を過ぎた物が0は緑", () => {
  assert.equal(st({ ...green, forecastHealth: { ...green.forecastHealth!, past: 10, pendingPast: 5 } }, "forecast_judgeable").state, "ok");
  assert.equal(st({ ...green, forecastHealth: { ...green.forecastHealth!, past: 10, pendingPast: 6 } }, "forecast_judgeable").state, "bad");
  assert.equal(st({ ...green, forecastHealth: { ...green.forecastHealth!, past: 0, pendingPast: 0 } }, "forecast_judgeable").state, "ok");
});
t("見込み: 物差しの n が7日続けて MIN_N 未満＝赤（core:conductor_aix の n 2〜4 の形）・日が飛べば続けてにしない", () => {
  const nDays = [24, 23, 22, 21, 20, 19, 18].map((d, i) => ({ day: `2026-12-${d}`, n: [4, 4, 3, 2, 4, 3, 4][i] }));
  const r = st({ ...green, forecastHealth: { ...green.forecastHealth!, metric: "core:conductor_aix", nDays } }, "forecast_judgeable");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("物差し core:conductor_aix の n が7日続けて MIN_N 5 未満（12-24・12-23・12-22・12-21・12-20・12-19・12-18: 4・4・3・2・4・3・4）"), r.why);
  assert.equal(st({ ...green, forecastHealth: { ...green.forecastHealth!, nDays: nDays.filter((d) => d.day !== "2026-12-21") } }, "forecast_judgeable").state, "ok");
});
t("見込み: 読めない＝？・緑は数と物差しの最新の n を出す・行がまだ無い時も緑", () => {
  assert.equal(st({ ...green, forecastHealth: null }, "forecast_judgeable").state, "unknown");
  const r = st(green, "forecast_judgeable");
  assert.equal(r.state, "ok"); assert.ok(r.why.includes("窓を過ぎた見込み 14 のうち pending 2・細い（n<MIN_N）で別に数えた 185・物差し watch:match_7d の n 126（12-22）"), r.why);
  assert.ok(st({ ...green, forecastHealth: { ...green.forecastHealth!, nDays: [] } }, "forecast_judgeable").why.includes("の行はまだ無い"));
});
// 2026-12-24 W2（KB 9e0ef8e5）: 物差しの族ごとの黙った止まり。日の並びは 12/24 朝の本番の形（refDay＝JST の昨日 12/23）
t("実物⑰: 毎朝の cost:* が 12/11 で止まった・brain_dir_loss が 12/10 の1回だけで書き手が晩の一覧に無い＝赤（族・最後の日・書き手を出す）", () => {
  const span = (a: string, b: string) => { const o: string[] = []; for (let d = Date.parse(`${a}T00:00:00Z`); d <= Date.parse(`${b}T00:00:00Z`); d += 86_400_000) o.push(new Date(d).toISOString().slice(0, 10)); return o; };
  const days = { cost: [...span("2026-11-25", "2026-12-07"), "2026-12-11"], brain_dir_loss: ["2026-12-10"], route: ["2026-12-10", "2026-12-11", "2026-12-23"], image_mismatch: ["2026-12-08", "2026-12-10"] };
  const writers = { cost: { source: "scripts/self-improve.ts", where: "runner" as const }, brain_dir_loss: { source: "scripts/audit-brain-direction-loss.ts", where: "none" as const }, image_mismatch: { source: "scripts/image-field-fill-daily.ts", where: "runner" as const } };
  const r = st({ ...green, metricFamilies: { refDay: "2026-12-23", days, writers } }, "metric_families_flowing");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("止まった 1（cost 最後 12-11・いつもは毎日・self-improve〔朝の自己改善・係〕）"), r.why);
  assert.ok(r.why.includes("書き手がどこからも流れない 1（brain_dir_loss 12-10・audit-brain-direction-loss）"), r.why);
  assert.ok(r.why.includes("参考: 1〜2日だけ 1（image_mismatch 12-10）"), r.why);
  // 晩の一覧に足し、cost も書き直せば緑（一度きりの族は参考のまま）
  const fixed = st({ ...green, metricFamilies: { refDay: "2026-12-23", days: { ...days, cost: [...days.cost, "2026-12-23"] }, writers: { ...writers, brain_dir_loss: { source: writers.brain_dir_loss.source, where: "night" as const } } } }, "metric_families_flowing");
  assert.equal(fixed.state, "ok", fixed.why);
  assert.equal(st({ ...green, metricFamilies: null }, "metric_families_flowing").state, "unknown");
  assert.equal(st({ ...green, metricFamilies: { refDay: "2026-12-23", days: {}, writers: {} } }, "metric_families_flowing").state, "unknown");
  // 一度きりで流れ先の無い族だけでも赤（12/24 の brain_dir_loss の形そのもの）
  const only = st({ ...green, metricFamilies: { refDay: "2026-12-23", days: { route: days.route, brain_dir_loss: days.brain_dir_loss }, writers: { brain_dir_loss: writers.brain_dir_loss } } }, "metric_families_flowing");
  assert.equal(only.state, "bad", only.why);
  assert.ok(!only.why.includes("止まった "), only.why);
});
t("実物⑯: 繰り返す仕事の落ち続け（401 が32回）・止まり（situation-grasp 11日）・記録の無い cron＝赤", () => {
  const daily = (n: number, lastIso: string, ok: boolean) => Array.from({ length: n }, (_, i) => ({ at: new Date(Date.parse(lastIso) - i * 86_400_000).toISOString(), ok }));
  const cronJobs = [
    ...green.cronJobs!,
    { name: "learn-design-thinking", runs: daily(32, "2026-12-22T20:30:00Z", false) },
    { name: "situation-grasp", runs: daily(12, "2026-12-12T13:17:00Z", true) },
  ];
  const r = st({ ...green, cronJobs, cronUnlogged: ["/api/send-scheduled-messages"] }, "recurring_jobs_running");
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("learn-design-thinking 32回続けて") && r.why.includes("situation-grasp") && r.why.includes("記録の無い vercel.json の cron 1"));
  assert.equal(st({ ...green, cronUnlogged: ["/api/x"] }, "recurring_jobs_running").state, "bad");
});
t("実物（12/26 #1888）: 直し済みの印がある落ち続けは次の回待ち（？）・後の回も落ちたら「直しが効かなかった」・見る回が来なければ赤・包んだだけの cron も同じ", () => {
  const NOWX = Date.UTC(2026, 11, 26, 11, 5); // 12/26 20:05 JST
  const sweep = (at: number) => ({ name: "brain-sweep", runs: Array.from({ length: 60 }, (_, i) => ({ at: new Date(at - 60_000 - i * 5 * 60_000).toISOString(), ok: true })) });
  const daily = (n: number, lastIso: string, ok: boolean) => Array.from({ length: n }, (_, i) => ({ at: new Date(Date.parse(lastIso) - i * 86_400_000).toISOString(), ok }));
  const ldt = { name: "learn-design-thinking", runs: daily(5, "2026-12-25T20:30:33Z", false) };
  const notes = parseCronFixNotes("直し済み: learn-design-thinking b33aef013 12/26 08:55（12/27 05:30 の回で見る）", NOWX, 1458);
  const wait = st({ ...green, nowMs: NOWX, cronJobs: [sweep(NOWX), ldt], cronUnlogged: [], cronFixNotes: notes }, "recurring_jobs_running");
  assert.equal(wait.state, "unknown", wait.why);
  assert.ok(wait.why.includes("直し済み・次の回待ち 1（learn-design-thinking（b33aef013・12/27 05:30 の回で見る・#1458））"), wait.why);
  // 印が無ければ今まで通り赤
  const red = st({ ...green, nowMs: NOWX, cronJobs: [sweep(NOWX), ldt], cronUnlogged: [] }, "recurring_jobs_running");
  assert.equal(red.state, "bad"); assert.ok(red.why.includes("落ち続けている 1（learn-design-thinking 5回続けて）"), red.why);
  assert.equal(red.stall, "owner_stalled");
  // 後の回も落ちた＝直しが効かなかった（赤）
  const after = Date.UTC(2026, 11, 26, 21, 0);
  const ldt2 = { name: "learn-design-thinking", runs: [{ at: "2026-12-26T20:30:20Z", ok: false }, ...ldt.runs] };
  const bad = st({ ...green, nowMs: after, cronJobs: [sweep(after), ldt2], cronUnlogged: [], cronFixNotes: notes }, "recurring_jobs_running");
  assert.equal(bad.state, "bad"); assert.ok(bad.why.includes("直しが効かなかった 1（learn-design-thinking（b33aef013 の後の回も落ちた））"), bad.why);
  // 後の回が成功＝落ち続けでなくなる（緑）
  const ldt3 = { name: "learn-design-thinking", runs: [{ at: "2026-12-26T20:30:20Z", ok: true }, ...ldt.runs] };
  assert.equal(st({ ...green, nowMs: after, cronJobs: [sweep(after), ldt3], cronUnlogged: [], cronFixNotes: notes }, "recurring_jobs_running").state, "ok");
  // 見る回の時刻＋6時間を過ぎても回が無い＝直した後の回が来ない（赤）
  const late = Date.UTC(2026, 11, 27, 3, 0); // 12/27 12:00 JST
  const over = st({ ...green, nowMs: late, cronJobs: [sweep(late), ldt], cronUnlogged: [], cronFixNotes: notes }, "recurring_jobs_running");
  assert.equal(over.state, "bad"); assert.ok(over.why.includes("直した後の回が来ない 1（learn-design-thinking（12/27 05:30 の回が来ない））"), over.why);
  // 包んだがまだ回っていない記録の無い cron: 印があれば待ち・無ければ赤（型は次の回待ち）・包んでいない物は赤（型は作っていない）
  const split = { notWrapped: [] as string[], noGet: [] as string[], wrappedNotRun: ["/api/admin/bulk-judge-knowledge"], unread: [] as string[] };
  const unl = parseCronFixNotes("直し済み: /api/admin/bulk-judge-knowledge 1a2b3c4d5 12/23 14:00（12/27 05:30 の回で見る）", NOWX, 1458);
  assert.equal(st({ ...green, nowMs: NOWX, cronJobs: [sweep(NOWX)], cronUnlogged: ["/api/admin/bulk-judge-knowledge"], cronUnloggedSplit: split, cronFixNotes: unl }, "recurring_jobs_running").state, "unknown");
  const r2 = st({ ...green, nowMs: NOWX, cronJobs: [sweep(NOWX)], cronUnlogged: ["/api/admin/bulk-judge-knowledge"], cronUnloggedSplit: split }, "recurring_jobs_running");
  assert.equal(r2.state, "bad"); assert.equal(r2.stall, "wait_next_run");
  const r3 = st({ ...green, nowMs: NOWX, cronJobs: [sweep(NOWX)], cronUnlogged: ["/api/x"], cronUnloggedSplit: { notWrapped: ["/api/x"], noGet: [], wrappedNotRun: [], unread: [] } }, "recurring_jobs_running");
  assert.equal(r3.state, "bad"); assert.equal(r3.stall, "not_built");
});
t("実物（12/31 #2165）: 上限の手前で走る cron・7日に止められた回＝赤（cron_near_limit）・印を書いただけでは緑にしない・上限の分からない名前は見ない", () => {
  const NOWX = Date.parse("2026-12-31T04:40:00Z"); // 12/31 13:40 JST
  const sweep = { name: "brain-sweep", runs: Array.from({ length: 60 }, (_, i) => ({ at: new Date(NOWX - 60_000 - i * 5 * 60_000).toISOString(), ok: true, sec: 48.3 })) };
  // 物件の自動検索の便（上限 60）: 成功した回は 51〜57秒・12/30 16:00 と 12/31 10:00 は止められた（cronRunsOf が終わりの無い30分超えを ok=false・sec=null にした形）
  const aps = { name: "auto-property-search", runs: [
    { at: "2026-12-31T01:00:06Z", ok: false, sec: null },
    { at: "2026-12-30T07:00:05Z", ok: false, sec: null },
    { at: "2026-12-30T01:00:04Z", ok: true, sec: 57.3 },
    { at: "2026-12-29T07:00:04Z", ok: true, sec: 51.4 },
  ] };
  const selfImprove = { name: "self-improve", runs: [{ at: "2026-12-30T20:00:00Z", ok: true, sec: 1417.6 }] }; // 手元の台本＝route の上限が無い
  const base: FlowFacts = { ...green, nowMs: NOWX, cronJobs: [sweep, aps, selfImprove], cronLimits: { "brain-sweep": 120, "auto-property-search": 60 }, cronFixNotes: [] };
  const red = st(base, "cron_near_limit");
  assert.equal(red.state, "bad", red.why);
  assert.ok(red.why.includes("上限の手前・止められた cron 1本（auto-property-search 57.3秒／上限 60秒（96%）・7日に止められた 2回）・上限の読めた cron 2本"), red.why);
  assert.equal(red.stall, "below_line");
  assert.equal(st({ ...base, cronLimits: null }, "cron_near_limit").state, "unknown");
  assert.equal(st({ ...base, cronJobs: null }, "cron_near_limit").state, "unknown");
  // 上限を 300 に上げて印を書いた: 割合は今の route の数で 19%・印より前に止められた回は数えず、後の回が来るまでは次の回待ち（緑にしない＝台帳の行を閉じない）
  const notes = parseCronFixNotes("直し済み: auto-property-search b1ee67573 12/31 21:45（01/01 10:00 の回で見る）", NOWX, 2165);
  const raised = { "brain-sweep": 120, "auto-property-search": 300 };
  const wait = st({ ...base, cronLimits: raised, cronFixNotes: notes }, "cron_near_limit");
  assert.equal(wait.state, "unknown", wait.why);
  assert.ok(wait.why.startsWith("直し済み・次の回待ち 1（auto-property-search（b1ee67573・01/01 10:00 の回で見る・#2165））"), wait.why);
  assert.equal(wait.stall, "wait_next_run");
  // 印だけ書いて上限を上げていない（route は 60 のまま）＝割合 96% で赤のまま
  const noRaise = st({ ...base, cronFixNotes: notes }, "cron_near_limit");
  assert.equal(noRaise.state, "bad", noRaise.why); assert.ok(noRaise.why.includes("（96%）") && !noRaise.why.includes("7日に止められた"), noRaise.why);
  // 直しの後の回（1/1 10:00）が上限の中で終わった＝緑
  const AFTER = Date.parse("2027-01-01T01:05:00Z");
  const sweepA = { ...sweep, runs: sweep.runs.map((r, i) => ({ ...r, at: new Date(AFTER - 60_000 - i * 5 * 60_000).toISOString() })) };
  const okRun = { ...aps, runs: [{ at: "2027-01-01T01:00:05Z", ok: true, sec: 52.0 }, ...aps.runs] };
  const fixed = st({ ...base, nowMs: AFTER, cronJobs: [sweepA, okRun], cronLimits: raised, cronFixNotes: notes }, "cron_near_limit");
  assert.equal(fixed.state, "ok", fixed.why);
  // 直しの後の回も止められた＝赤（印の後の止められた回は数える）
  const killedRun = { ...aps, runs: [{ at: "2027-01-01T01:00:05Z", ok: false, sec: null }, ...aps.runs] };
  const again = st({ ...base, nowMs: AFTER + 40 * 60_000, cronJobs: [sweepA, killedRun], cronLimits: raised, cronFixNotes: notes }, "cron_near_limit");
  assert.equal(again.state, "bad", again.why); assert.ok(again.why.includes("auto-property-search 57.3秒／上限 300秒（19%）・7日に止められた 1回"), again.why);
  // 見る回の時刻＋6時間を過ぎても後の回が無い＝直した後の回が来ない（赤・持ち主が止まっている型）
  const LATE = Date.parse("2027-01-01T08:00:00Z");
  const over = st({ ...base, nowMs: LATE, cronJobs: [{ ...sweep, runs: sweep.runs.map((r, i) => ({ ...r, at: new Date(LATE - 60_000 - i * 5 * 60_000).toISOString() })) }, aps], cronLimits: raised, cronFixNotes: notes }, "cron_near_limit");
  assert.equal(over.state, "bad", over.why); assert.ok(over.why.includes("直した後の回が来ない 1（auto-property-search（01/01 10:00 の回が来ない））"), over.why);
  assert.equal(over.stall, "owner_stalled");
  // 月曜の朝の週の仕事（12/28 の実物）: 上限 300 の 96%＝赤・600 に上げれば緑（止められた回が無いので印は要らない）
  const psk = { name: "property-search-knowledge", runs: [{ at: "2026-12-27T19:20:00Z", ok: true, sec: 287.5 }, { at: "2026-12-20T19:20:00Z", ok: true, sec: 225.8 }] };
  assert.equal(st({ ...base, cronJobs: [sweep, psk], cronLimits: { "brain-sweep": 120, "property-search-knowledge": 300 } }, "cron_near_limit").state, "bad");
  assert.equal(st({ ...base, cronJobs: [sweep, psk], cronLimits: { "brain-sweep": 120, "property-search-knowledge": 600 } }, "cron_near_limit").state, "ok");
  // 止まりの型の表（stall-types）にも1行ある（判定が型を付けなかった時も「線に届かない」）
  assert.equal(stallTypeOf({ id: "cron_near_limit", state: "bad", why: "x" }), "below_line");
});
t("実物⑰: 理由の無い dropped（#1433 外れの型17番の直し）だけでも赤・理由のある物しか無ければ緑", () => {
  const r = st({ ...green, droppedNoReason: [{ id: 1433, title: "AIX と返信の分け: 本物の外れ17番", owner: "作業員W1" }] }, "abandoned_work_items");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("理由の無い dropped（14日）1行") && r.why.includes("#1433"));
  assert.equal(st({ ...green, droppedNoReason: [] }, "abandoned_work_items").state, "ok");
});
t("実物⑱: 竹内さんの頼みを確認なしで閉じた行（#1446 の17行）だけでも赤＝waiting_owner に戻して確認事項へ", () => {
  const r = st({ ...green, ownerDroppedUnconfirmed: [{ id: 19, title: "試験の効率・質・費用（11/05 竹内さん）", owner: "作業員W1" }] }, "abandoned_work_items");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("竹内さんの確認なしで閉じた竹内さんの頼み（14日）1行") && r.why.includes("e5927f92"));
  assert.equal(st({ ...green, ownerDroppedUnconfirmed: [] }, "abandoned_work_items").state, "ok");
});
// ⑲ 関所の試験（12/23 統括役・12/11〜12/23 に main で3本が赤のままだった実物: switch-stage の KB_REACH_GAP_MORNING・stage-coverage の AIX_PICKER_MOVE_1219・switch-mark-coverage の10本）
t("⑲ 関所の試験: 今の main で緑・前の main で緑（流れている途中）は緑", () => {
  assert.equal(st(green, "gate_tests_green").state, "ok");
  const r = st({ ...green, gateTests: { ...green.gateTests!, sha: "b".repeat(40), mainAt: new Date(NOW - 10 * 60_000).toISOString() } }, "gate_tests_green");
  assert.equal(r.state, "ok"); assert.ok(r.why.includes("流れている途中"));
});
t("⑲ 関所の試験: ng は落ちた試験の名前つきで赤（実物 12/23 の3本）", () => {
  const r = st({ ...green, gateTests: { state: "ng", sha: "a".repeat(40), mainSha: "a".repeat(40), mainAt: "2026-12-22T12:00:00Z", lines: ["ng app/lib/__tests__/switch-stage.test.ts", "  NG  名簿: 移した2本（既定 all）＋足した物は全部既定 off", "ng scripts/lib/__tests__/stage-coverage.test.ts", "ok scripts/lib/__tests__/switch-mark-coverage.test.ts"] } }, "gate_tests_green");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("switch-stage") && r.why.includes("stage-coverage") && !r.why.includes("switch-mark-coverage"), r.why);
});
t("⑲ 関所の試験: 結果が今の main より古いまま1時間を超えたら赤・枝がまだ無い／読めないは不明", () => {
  const r = st({ ...green, gateTests: { ...green.gateTests!, sha: "b".repeat(40), mainAt: new Date(NOW - 2 * 3_600_000).toISOString() } }, "gate_tests_green");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("動いていない"));
  assert.equal(st({ ...green, gateTests: { state: "missing", sha: null, mainSha: "a".repeat(40), mainAt: null, lines: [] } }, "gate_tests_green").state, "unknown");
  assert.equal(st({ ...green, gateTests: null }, "gate_tests_green").state, "unknown");
});
// 2026-12-23 W2（#1481）: 書いた設定が本番で効いているか（12/23 の本番の実測の2つの形）
t("書いた設定: preferredRegion が効かず iad1・段の表の pct が入れ物の外だけ → 赤／読めない → ？", () => {
  const r1 = st({ ...green, settingsReach: { regionMiss: [{ route: "/api/property-pickups", want: ["sin1"], got: "iad1", via: "preferredRegion" }], regionOk: 24, regionUnknown: [], noCtx: [] } }, "settings_reach");
  assert.equal(r1.state, "bad"); assert.ok(r1.why.includes("/api/property-pickups") && r1.why.includes("iad1"), r1.why);
  const r2 = st({ ...green, settingsReach: { regionMiss: [], regionOk: 25, regionUnknown: [], noCtx: [{ name: "JUDGE_PARALLEL_LOAD", stage: "pct:10", how: "outside_only" }, { name: "CUSTOMER_ID_CONV_NARROW", stage: "pct:10", how: "gated_entry" }] } }, "settings_reach");
  assert.equal(r2.state, "bad"); assert.ok(r2.why.includes("JUDGE_PARALLEL_LOAD=pct:10（入れ物の外だけ）") && r2.why.includes("API_SWITCH_STAGE_ENTRY"), r2.why);
  assert.equal(st({ ...green, settingsReach: null }, "settings_reach").state, "unknown");
  assert.equal(st({ ...green, settingsReach: { regionMiss: [], regionOk: 0, regionUnknown: ["/api/a"], noCtx: null } }, "settings_reach").state, "unknown", "場所も段も読めない");
  assert.equal(st({ ...green, settingsReach: { regionMiss: [], regionOk: 3, regionUnknown: ["/api/a"], noCtx: [] } }, "settings_reach").state, "ok");
});
// 2026-12-23 統括役の頼み②: 口だけ（gated_entry）は本番ログの印で分ける（env の値は見ない）
t("書いた設定: 口だけの名は本番ログの印0で緑・印ありで赤・数えていなければ要確認（？）・入れ物の外だけは印0でも赤", () => {
  const gated = [{ name: "CUSTOMER_ID_CONV_NARROW", stage: "pct:10", how: "gated_entry" }, { name: "NG_POINTS_GROUNDED", stage: "pct:10", how: "gated_entry" }];
  const seen = (counts: Record<string, number>) => ({ at: "2026-12-23T19:55:00+09:00", hours: 12, counts });
  const base = { regionMiss: [], regionOk: 25, regionUnknown: [] };
  const u = st({ ...green, settingsReach: { ...base, noCtx: gated } }, "settings_reach");
  assert.equal(u.state, "unknown"); assert.ok(u.why.includes("要確認 2") && u.why.includes("段は上げない"), u.why);
  const g = st({ ...green, settingsReach: { ...base, noCtx: gated, noCtxSeen: seen({ CUSTOMER_ID_CONV_NARROW: 0, NG_POINTS_GROUNDED: 0 }) } }, "settings_reach");
  assert.equal(g.state, "ok"); assert.ok(g.why.includes("口の中で読まれている見込み 2") && g.why.includes("12時間に印0"), g.why);
  const b = st({ ...green, settingsReach: { ...base, noCtx: gated, noCtxSeen: seen({ CUSTOMER_ID_CONV_NARROW: 3, NG_POINTS_GROUNDED: 0 }) } }, "settings_reach");
  assert.equal(b.state, "bad"); assert.ok(b.why.includes("CUSTOMER_ID_CONV_NARROW=pct:10（本番ログ 12時間に入れ物の外の印 3）") && b.why.includes("口の中で読まれている見込み 1"), b.why);
  const half = st({ ...green, settingsReach: { ...base, noCtx: gated, noCtxSeen: seen({ CUSTOMER_ID_CONV_NARROW: 0 }) } }, "settings_reach");
  assert.equal(half.state, "unknown", "数えた名だけ緑・数えていない名は要確認"); assert.ok(half.why.includes("要確認 1（NG_POINTS_GROUNDED=pct:10"), half.why);
  const o = st({ ...green, settingsReach: { ...base, noCtx: [{ name: "JUDGE_PARALLEL_LOAD", stage: "pct:10", how: "outside_only" }], noCtxSeen: seen({ JUDGE_PARALLEL_LOAD: 0 }) } }, "settings_reach");
  assert.equal(o.state, "bad"); assert.ok(o.why.includes("呼ばれていない見込み"), o.why);
});
// 2026-12-24 W1（統括役の頼み）: 12/23 晩 rt-main-1223 の main の組だけブレインが null（試験が終わるまで誰も気づかなかった）
const G = (label: string, problems: number, nullProblems: number, pair: string | null = null): ExamNullGroup => ({ label, problems, nullProblems, pair });
t("実物 12/23: rt-main-1223 の main の組だけ null（m 25/48・a 7/22・g 16/62）＝赤・片方の組だけ高いを先に出す", () => {
  const examBrainNull = [
    G("rt-main-1223-m", 48, 25, "rt-on-1223-m"), G("rt-on-1223-m", 48, 9, "rt-main-1223-m"),
    G("rt-main-1223-a", 22, 7, "rt-on-1223-a"), G("rt-on-1223-a", 22, 4, "rt-main-1223-a"),
    G("rt-main-1223-g", 62, 16, "rt-on-1223-g"), G("rt-on-1223-g", 62, 7, "rt-main-1223-g"),
    G("voa-on-1223b", 4, 0, "voa-on-1223b（前）"), G("voa-on-1223b（前）", 4, 0, "voa-on-1223b"),
  ];
  const r = st({ ...green, examBrainNull }, "exam_brain_null");
  assert.equal(r.state, "bad");
  assert.ok(r.why.startsWith("片方の組だけ高い 2（rt-main-1223-m 25/48（52%） ↔ rt-on-1223-m 9/48（19%）（+33点）・rt-main-1223-g 16/62（26%） ↔ rt-on-1223-g 7/62（11%）（+15点）"), r.why);
  assert.ok(r.why.includes("null の割合が 15% 以上 5回（rt-main-1223-m 25/48（52%）・rt-main-1223-a 7/22（32%）"), r.why);
  assert.ok(!r.why.includes("rt-main-1223-a 7/22（32%） ↔"), "a は問題の差が3＝差の線（4）に届かない（割合の線では赤）");
});
t("試験の null: 両方とも割合の線の下でも、片方だけ10点以上・6問多い＝赤／小さな回（4問）は数えない／読めない＝？", () => {
  const r = st({ ...green, examBrainNull: [G("x-main-1", 60, 6, "x-on-1"), G("x-on-1", 60, 0, "x-main-1")] }, "exam_brain_null");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("片方の組だけ高い 1（x-main-1 6/60（10%） ↔ x-on-1 0/60（0%）（+10点）") && !r.why.includes("割合が"), r.why);
  const small = st({ ...green, examBrainNull: [G("voa-on-1", 4, 3, null)] }, "exam_brain_null");
  assert.equal(small.state, "ok"); assert.ok(small.why.includes("数える回なし"), small.why);
  assert.equal(st({ ...green, examBrainNull: [G("x-main-1", 60, 5, "x-on-1"), G("x-on-1", 60, 2, "x-main-1")] }, "exam_brain_null").state, "ok", "差 3問・5点＝緑");
  assert.equal(st({ ...green, examBrainNull: null }, "exam_brain_null").state, "unknown");
  const { examBrainNull: _drop, ...noFact } = green; void _drop;
  assert.equal(st(noFact as FlowFacts, "exam_brain_null").state, "unknown");
});
// 2026-12-30 統括役（点検 03:38 の赤 cat1943e-on-prep 10/10）: 下ごしらえ（#1698）と入力の下見は LLM を呼ばない回＝null は仕組みどおり。数えず、外した数を文に出す
t("実物 12/30: 下ごしらえ（cat1943e-on-prep 10/10）と下見の回は数えない＝緑・外した数を出す／本物の回の赤は残る／名の続く別の回は数える", () => {
  const only = st({ ...green, examBrainNull: [G("cat1943e-on-prep", 10, 10, null), G("rt-main-1229-prep-main", 75, 72, "rt-on-1229-prep-main"), G("x-1229-probe-off", 12, 12, null)] }, "exam_brain_null");
  assert.equal(only.state, "ok", only.why);
  assert.ok(only.why.includes("数える回なし") && only.why.includes("下ごしらえと下見の回 3（"), only.why);
  const mixed = st({ ...green, examBrainNull: [G("cat1943e-on-prep", 10, 10, null), G("rt-main-1229-m", 40, 10, "rt-on-1229-m"), G("rt-on-1229-m", 40, 1, "rt-main-1229-m")] }, "exam_brain_null");
  assert.equal(mixed.state, "bad");
  assert.ok(mixed.why.includes("rt-main-1229-m 10/40（25%）") && !mixed.why.includes("cat1943e-on-prep 10/10"), mixed.why);
  assert.ok(mixed.why.includes("下ごしらえと下見の回 1（cat1943e-on-prep）は数えない"), mixed.why);
  // 名の続く別の回（-prepare-…）は下ごしらえではない＝本物の試験を隠さない
  assert.equal(st({ ...green, examBrainNull: [G("w2-prepare-1230", 20, 10, null)] }, "exam_brain_null").state, "bad");
});
// 2026-12-29 W2（#2036 ③）: 12/28 rs1893 の null 12回は全部「理由の行なし」に隠れていた（直しの後は名前が付く）。1回でも名前が無ければ赤
t("実物 12/28: 名前の無い null が残る朝＝赤（組の名と数）・全部名前があれば緑・読めない＝？", () => {
  const r = st({ ...green, examNullNamed: { nights: ["2026-12-28", "2026-12-27"], runs: 1, nulls: 12, unnamed: 12, reasons: { "理由の行なし": 12 }, unnamedLabels: [{ label: "rs1893-1228", unnamed: 12, nulls: 12 }] } }, "exam_null_named");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("rs1893-1228 12/12"), r.why);
  assert.equal(st(green, "exam_null_named").state, "ok");
  assert.equal(st({ ...green, examNullNamed: null }, "exam_null_named").state, "unknown");
});
t("試験の null の数え: 全部の回が「ブレインが null」の問題だけ・写しのずれは数えない・回の1つでも答えがあれば数えない", () => {
  const got = brainNullTally([
    { id: "q1", brain: null, error: "ブレインが null" }, { id: "q1", brain: null, error: "ブレインが null" },
    { id: "q2", brain: null, error: "ブレインが null" }, { id: "q2", brain: { reply_mode: "auto_reply" } },
    { id: "q3", brain: null, error: "写しのずれ: sent_properties: 写し 18件・入った 0件" },
    { id: "q4", brain: { reply_mode: "aix" } }, null, { brain: null, error: "ブレインが null" },
  ]);
  assert.deepEqual(got, { problems: 4, nullProblems: 1, nullIds: ["q1"] });
});
t("比べる組の名: 前（base-snap）があればそれ・無ければ main ⇔ on・相手が無ければ null", () => {
  const names = new Set(["rt-main-1223-m", "rt-on-1223-m", "voa-on-1223b", "voa-on-1223b（前）", "solo-main-9"]);
  assert.equal(examPairLabel("rt-main-1223-m", names), "rt-on-1223-m");
  assert.equal(examPairLabel("rt-on-1223-m", names), "rt-main-1223-m");
  assert.equal(examPairLabel("voa-on-1223b", names), "voa-on-1223b（前）");
  assert.equal(examPairLabel("solo-main-9", names), null);
  assert.equal(examPairLabel("domain-x", new Set(["domain-x", "doon-x"])), null, "語の中の main は替えない");
});
// 12/24 W1: 毎朝の自己改善の成功（26時間）。12/13 06:31 JST（12/12 21:31Z）の後 12/23 08:55 まで成功が無かった実物
t("自己改善: 26時間以内の成功は緑・係の印は理由に出る", () => {
  const r = st(green, "self_improve_success_26h");
  assert.equal(r.state, "ok"); assert.ok(r.why.includes("12-23 07:00") && r.why.includes("4時間前") && r.why.includes("係の印 12-23 済み"), r.why);
});
t("実物: 最後の成功が 12/13 06:31 JST で 12/20 は赤（古い形の印・落ちた記録の数も出す）", () => {
  const r = st({ ...green, nowMs: Date.parse("2026-12-20T00:00:00Z"), selfImprove: { lastOkAt: "2026-12-12T21:31:58Z", failsSinceOk: 0, mark: { day: "2026-12-20", ok: null, tries: null, status: null } } }, "self_improve_success_26h");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("12-13 06:31") && r.why.includes("170時間前") && r.why.includes("古い形"), r.why);
});
t("自己改善: 26時間ちょうどまでは緑・超えたら赤（12/14 08:31 JST から赤）", () => {
  const ok0 = Date.parse("2026-12-12T21:31:00Z");
  const at = (h: number) => st({ ...green, nowMs: ok0 + h * 3_600_000, selfImprove: { lastOkAt: "2026-12-12T21:31:00Z", failsSinceOk: 0, mark: null } }, "self_improve_success_26h").state;
  assert.equal(SELF_IMPROVE_OK_MAX_HOURS, 26);
  assert.equal(at(25.9), "ok"); assert.equal(at(26), "ok"); assert.equal(at(26.1), "bad"); assert.equal(at(27), "bad");
});
t("自己改善: 成功の記録が無い＝赤・読めない＝？", () => {
  assert.equal(st({ ...green, selfImprove: { lastOkAt: null, failsSinceOk: 3, mark: null } }, "self_improve_success_26h").state, "bad");
  assert.ok(st({ ...green, selfImprove: { lastOkAt: null, failsSinceOk: 3, mark: null } }, "self_improve_success_26h").why.includes("落ちた記録 3回"));
  assert.equal(st({ ...green, selfImprove: null }, "self_improve_success_26h").state, "unknown");
  assert.equal(st({ ...green, selfImprove: undefined }, "self_improve_success_26h").state, "unknown");
  assert.equal(selfImproveSuccessVerdict({ lastOkAt: "壊れた時刻", failsSinceOk: 0, mark: null }, NOW).state, "bad");
});
t("自己改善: 係の印の形ごとの書き方（2回落ちた＝もう流さない・途中）", () => {
  const old = { lastOkAt: "2026-12-20T22:00:00Z", failsSinceOk: 0 };
  const w2 = selfImproveSuccessVerdict({ ...old, mark: { day: "2026-12-23", ok: false, tries: 2, status: 1 } }, NOW).why;
  assert.ok(w2.includes("2回目 落ちた（exit 1）＝今日は係はもう流さない"), w2);
  const w1 = selfImproveSuccessVerdict({ ...old, mark: { day: "2026-12-23", ok: false, tries: 1, status: 1 } }, NOW).why;
  assert.ok(w1.includes("1回目 落ちた（exit 1）") && !w1.includes("もう流さない"), w1);
  assert.ok(selfImproveSuccessVerdict({ ...old, mark: { day: "2026-12-23", ok: null, tries: 1, status: null } }, NOW).why.includes("途中"));
});
t("係の印の読み: 古い形（day と at だけ）・新しい形・壊れた・無い", () => {
  const dir = mkdtempSync(join(tmpdir(), "si-mark-"));
  try {
    const p = join(dir, "self-improve-last.json");
    writeFileSync(p, JSON.stringify({ day: "2026-12-23", at: "2026-12-22T21:30:28.310Z" }));
    assert.deepEqual(selfImproveMarkOf(p), { day: "2026-12-23", ok: null, tries: null, status: null });
    writeFileSync(p, JSON.stringify({ day: "2026-12-24", at: "x", ok: false, tries: 1, lastTryAt: "x", status: 1, endedAt: "x" }));
    assert.deepEqual(selfImproveMarkOf(p), { day: "2026-12-24", ok: false, tries: 1, status: 1 });
    writeFileSync(p, "{壊れた");
    assert.equal(selfImproveMarkOf(p), null);
    assert.equal(selfImproveMarkOf(join(dir, "無い.json")), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
t("点検の台本が自己改善の事実を集めて渡している（集めないと毎朝？のまま）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(src.includes("selfImproveFacts(sb).catch(() => null)"));
  assert.ok(/\n\s*tscDaily: localTscDailyFacts\(\),\r?\n\s*\};/.test(src), "collectFlowFacts の返す物に tscDaily が無い（12/24 統括役・集めないと tsc_cap_left が毎回？）");
  assert.ok(/\n\s*selfImprove,\r?\n/.test(src), "collectFlowFacts の返す物に selfImprove が無い");
  // 12/24 W2（#1625）: 節の落ちも集めて渡す（集めないと self_improve_sections は毎朝？のまま）
  assert.ok(src.includes("selfImproveSectionFacts(sb).catch(() => null)"));
  assert.ok(/\n\s*selfImproveSections,\r?\n/.test(src), "collectFlowFacts の返す物に selfImproveSections が無い");
  // 12/24 W2（#1631）: 夜の DB の読みも集めて渡す（集めないと night_db_reads は毎回？のまま）
  assert.ok(src.includes("nightDbReadsFacts(sb).catch(() => null)") && src.includes('.eq("metric", "db_reads:night")'));
  assert.ok(/\n\s*nightDbReads,\r?\n/.test(src), "collectFlowFacts の返す物に nightDbReads が無い");
  assert.ok(src.includes('.is("result_json->>only", null)'), "全部の回（--only でない）だけを成功に数える");
});
// 12/24 4:00 の偽の赤 ①: .reps を「DB に無い結果」に数えた（入れ直し exam-runs-sync の isQueueResultFile と食い違い）
t("試験の結果の名: .reps・.underlay・.leak-note と48時間より前は数えない（入れ直しと同じ選び方）", () => {
  const dir = mkdtempSync(join(tmpdir(), "exam-queue-"));
  try {
    mkdirSync(join(dir, "results"));
    for (const n of ["rt-a.json", "srdc-on-1223b.reps.json", "night-base.underlay.json", "x.leak-note.json", "old-run.json", "notes.txt", "fresh-run.json"]) writeFileSync(join(dir, "results", n), "{}");
    const old = (Date.now() - 72 * 3_600_000) / 1000; utimesSync(join(dir, "results", "old-run.json"), old, old);
    // 2026-12-27 統括役（#1888）: 書いて5分の内（係が exam_runs に書く前）は数えない＝fresh-run は今書いたまま・rt-a は10分前に書いた物
    const tenMin = (Date.now() - 10 * 60_000) / 1000; utimesSync(join(dir, "results", "rt-a.json"), tenMin, tenMin);
    const facts = localExamFacts(Date.now(), dir);
    assert.deepEqual(facts.fileLabels, ["rt-a"]);
    assert.equal(EXAM_RESULT_IN_FLIGHT_MIN, 5);
    assert.equal(st({ ...green, exam: { fileLabels: facts.fileLabels, dbLabels: ["rt-a"], noKeyLines: 0 } }, "exam_results_in_db").state, "ok");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
// 2026-12-27 統括役（#1888）: 12/27 09:38 の偽の赤＝係の起動し直しで固まりに移した night-oa-2026-12-26 の印（stale: true・260バイト）を「DB に無い結果」に数えた。
//   入れ直し（exam-runs-sync --queue-results）は resyncSkipReason で同じ印を飛ばす＝点検も同じ決まりで外す。大きい物・読めない物は今まで通り数える
t("試験の結果の名: 固まりの印（stale: true）は数えない・本物の結果と読めない物は数える（入れ直しの resyncSkipReason と同じ）", () => {
  const dir = mkdtempSync(join(tmpdir(), "exam-queue-"));
  try {
    mkdirSync(join(dir, "results"));
    const stale = { label: "night-oa-2026-12-26", verdict: "固まり: 取った印から 672分（上限の2倍を越えた）→ 係が済みに移して枠を空けた・結果は無い（積み直すなら手で）", stale: true, at: "2026-12-26T23:12:49.749Z" };
    writeFileSync(join(dir, "results", "night-oa-2026-12-26.json"), JSON.stringify(stale, null, 1));
    writeFileSync(join(dir, "results", "rt-b.json"), JSON.stringify({ label: "rt-b", verdict: "流し終えた", pad: "x".repeat(5000) }));
    writeFileSync(join(dir, "results", "broken.json"), "{ not json");
    writeFileSync(join(dir, "results", "big-stale.json"), JSON.stringify({ stale: true, pad: "x".repeat(5000) }));
    const tenMin = (Date.now() - 10 * 60_000) / 1000;
    for (const n of ["night-oa-2026-12-26.json", "rt-b.json", "broken.json", "big-stale.json"]) utimesSync(join(dir, "results", n), tenMin, tenMin);
    const facts = localExamFacts(Date.now(), dir);
    assert.deepEqual([...facts.fileLabels].sort(), ["big-stale", "broken", "rt-b"], "固まりの小さな印だけ外す（4KB を越える物は中を読まずに数える）");
    assert.equal(isStaleMarkFile(join(dir, "results", "night-oa-2026-12-26.json"), 260), true);
    assert.equal(isStaleMarkFile(join(dir, "results", "broken.json"), 10), false, "読めない物は印にしない＝数える");
    assert.equal(isStaleMarkFile(join(dir, "results", "rt-b.json"), 6000), false, "大きい物は読まない");
    assert.ok(STALE_MARK_MAX_BYTES >= 1024);
    assert.equal(st({ ...green, exam: { fileLabels: facts.fileLabels, dbLabels: ["rt-b", "broken", "big-stale"], noKeyLines: 0 } }, "exam_results_in_db").state, "ok");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
t("点検の台本の結果の名の選び方は exam-runs-resync の isQueueResultFile（もう1つの選び方を作らない）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  // 12/27 統括役（#1888）: 固まりの印を外す決まりも入れ直しと同じ resyncSkipReason（同じ import の中）
  assert.ok(/import \{ isQueueResultFile, resyncSkipReason \} from "\.\/lib\/exam-runs-resync"/.test(src) && src.includes("filter((f) => isQueueResultFile(f))"));
  assert.ok(!/f\.endsWith\("\.json"\) && !f\.includes\("\.underlay"\)/.test(src), "古い選び方が残っている");
});
// 12/24 4:00 の偽の赤 ②: 12/23 に手で回した --only=policy の回で self-improve の間隔が「2時間ごと」に縮んだ（本番の行の時刻と only だけ・会話の中身は無い）
const SI_ROWS = "12-23T09:01@policy 12-23T07:12@policy 12-23T04:57@policy 12-23T04:51@policy 12-23T04:36@policy 12-22T23:55 12-12T21:31 12-12T08:15@policy 12-10T22:53 12-10T21:31 12-09T22:53 12-09T21:31 12-08T22:53 12-08T21:31 12-08T13:41 12-06T22:53 12-06T21:31 12-04T23:26 12-04T21:33 12-04T16:10@policy 12-04T16:09@policy 12-04T13:50 12-03T23:08 12-02T22:55 12-02T21:49 12-01T21:31 11-30T21:30 11-29T21:32 11-28T23:17 11-28T21:32 11-28T07:43@candidates 11-28T07:43@policy 11-28T05:43@candidates 11-28T05:43@policy 11-28T01:58@candidates 11-28T01:57@policy 11-28T01:57x 11-27T23:48 11-27T21:31 11-27T11:44@candidates 11-27T11:43@policy 11-27T09:44@candidates 11-27T09:43@policy 11-27T07:43@candidates 11-27T07:43@policy 11-27T05:43@candidates 11-27T05:43@policy 11-27T03:43@candidates 11-27T03:43@policy 11-27T01:44@candidates 11-27T01:43@policy 11-27T01:43x 11-27T01:43x 11-26T23:17 11-26T21:30 11-26T17:24@policy 11-26T11:43@candidates 11-26T11:43@policy 11-26T09:43@candidates 11-26T09:43@policy"
  .split(" ").map((x) => { const m = /^(\d\d-\d\dT\d\d:\d\d)(x?)(?:@(\w+))?$/.exec(x)!; return { started_at: `2026-${m[1]}:00Z`, finished_at: `2026-${m[1]}:30Z`, ok: m[2] !== "x", only: m[3] ?? null }; });
t("cron の回: --only の回（部分の回）は数えない・終わりの無い30分超えは落ちた扱い", () => {
  const now = Date.parse("2026-12-24T04:40:00Z");
  const runs = cronRunsOf(SI_ROWS, now);
  assert.equal(runs.length, SI_ROWS.filter((r) => !r.only).length);
  assert.deepEqual(runs.map((r) => r.at), SI_ROWS.filter((r) => !r.only).map((r) => r.started_at));
  const tmo = cronRunsOf([{ started_at: "2026-12-24T03:00:00Z", finished_at: null, ok: null }, { started_at: "2026-12-24T04:30:00Z", finished_at: null, ok: null }], now);
  assert.deepEqual(tmo.map((r) => r.ok), [false, true]);
});
t("実物: --only の回を入れると self-improve は「2時間ごと」で止まり（偽の赤）・外すと毎日で緑", () => {
  const now = Date.parse("2026-12-23T18:13:00Z"); // JST 12/24 3:13 の流れの点検（本番の60行の時刻・only・ok だけ。11/26 2:24 の手の回で「いつもの時間帯」になり、9時間空いて止まった扱い）
  const withOnly = cronCadence(cronRunsOf(SI_ROWS.map((r) => ({ ...r, only: null })), now), now); // 前の読み＝only を見ない
  const fullOnly = cronCadence(cronRunsOf(SI_ROWS, now), now);
  assert.equal(withOnly.everyText, "2時間ごと"); assert.equal(withOnly.state, "stale");
  assert.equal(fullOnly.everyText, "毎日"); assert.equal(fullOnly.state, "ok");
});
t("cron の回: trigger のある仕事は schedule だけ数える（手で呼んだ回で間隔が縮まない）・trigger の無い前の行は今まで通り", () => {
  const now = Date.parse("2026-12-24T04:40:00Z");
  const rows = [
    { started_at: "2026-12-24T03:00:00Z", finished_at: "2026-12-24T03:00:30Z", ok: true, only: null, trigger: "manual" },
    { started_at: "2026-12-24T02:00:00Z", finished_at: "2026-12-24T02:00:30Z", ok: true, only: null, trigger: "manual" },
    { started_at: "2026-12-23T17:30:00Z", finished_at: "2026-12-23T17:31:00Z", ok: true, only: null, trigger: "schedule" },
    { started_at: "2026-12-22T17:30:00Z", finished_at: "2026-12-22T17:31:00Z", ok: true, only: null, trigger: null },
  ];
  assert.deepEqual(cronRunsOf(rows, now).map((r) => r.at), ["2026-12-23T17:30:00Z", "2026-12-22T17:30:00Z"]);
  // schedule の回が1つも無い（見分けが効いていない・手でだけ呼ぶ仕事）なら manual も外さない＝全部を落として「止まった」にしない
  const noSched = rows.filter((r) => r.trigger !== "schedule");
  assert.equal(cronRunsOf(noSched, now).length, 3);
});
t("点検の台本の cron の読みは trigger も読む（result_json->>trigger）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(src.includes('only:result_json->>only, trigger:result_json->>trigger'));
});
t("cron の回（12/31 #2165）: 終わった回はかかった秒・終わりの無い回は秒が null（30分までは走っている扱い・超えたら止められた回）", () => {
  const now = Date.parse("2026-12-31T04:40:00Z");
  const rs = cronRunsOf([
    { started_at: "2026-12-31T04:30:00Z", finished_at: null, ok: null }, // 10分前・まだ走っている
    { started_at: "2026-12-31T01:00:06Z", finished_at: null, ok: null }, // 12/31 10:00 の止められた回
    { started_at: "2026-12-30T01:00:04Z", finished_at: "2026-12-30T01:01:01.300Z", ok: true }, // 57.3秒
    { started_at: "2026-12-29T07:00:00Z", finished_at: "2026-12-29T07:00:20Z", ok: false }, // 落ちたが終わりはある＝止められた回ではない
  ], now);
  assert.deepEqual(rs.map((r) => [r.ok, r.sec]), [[true, null], [false, null], [true, 57.3], [false, 20]]);
});
t("cron の上限の秒（12/31 #2165）: cron の置き場の route・vercel.json の道の route を読む・書いていない route は 300・読めなければ null", () => {
  const dir = mkdtempSync(join(tmpdir(), "cron-limits-"));
  try {
    const put = (rel: string, body: string) => { mkdirSync(join(dir, ...rel.split("/").slice(0, -1)), { recursive: true }); writeFileSync(join(dir, ...rel.split("/")), body); };
    put("app/api/cron/auto-property-search/route.ts", "export const maxDuration = 300;\nexport const GET = 1;\n");
    put("app/api/cron/no-limit/route.ts", "export const GET = 1;\n");
    put("app/api/cron/commented/route.ts", "// export const maxDuration = 60;\nexport const maxDuration = 120;\n");
    mkdirSync(join(dir, "app", "api", "cron", "no-route"), { recursive: true }); // route.ts の無い置き場は見ない
    put("app/api/cleanup-images/route.ts", "﻿import x from 'y';\nexport const maxDuration = 60;\n");
    put("app/api/admin/bulk-judge-knowledge/route.ts", "export const maxDuration = 300;\n");
    writeFileSync(join(dir, "vercel.json"), JSON.stringify({ crons: [{ path: "/api/cleanup-images" }, { path: "/api/admin/bulk-judge-knowledge?x=1" }, { path: "/api/cron/no-limit" }, { path: "/not-api/x" }, { path: "/api/missing" }] }));
    assert.deepEqual(cronRouteLimits(dir), { "auto-property-search": 300, "no-limit": 300, commented: 120, "cleanup-images": 60, "bulk-judge-knowledge": 300 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.equal(cronRouteLimits(join(tmpdir(), "no-such-root-2165")), null);
  // 本物の置き場（この枝の route の数）: 12/31 に上げた物
  const real = cronRouteLimits(join(__dirname, "..", "..", ".."))!;
  assert.equal(real["auto-property-search"], 300); assert.equal(real["cleanup-images"], 300); assert.equal(real["update-knowledge"], 120);
  assert.equal(real["fold-knowledge-usage"], 60); // 上げていない物はそのまま
});
t("点検の台本の cron の読みは --only の回を読む所で外す（cronRunsOf でも外す）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(src.includes('.is("result_json->>only", null).order("started_at", { ascending: false }).limit(60)') && src.includes("const runs = cronRunsOf("));
});
// ── 2026-12-24 W2: 晩の試験の実費が晩の上限を越えていない（exam_night_cost_cap・KB 9e0ef8e5）──
t("晩の鍵は JST の12時で切る（11:59 は前の日の晩・12:00 から今日の晩）", () => { assert.equal(examNightKeyOf(Date.parse("2026-12-24T02:59:59Z")), "2026-12-23"); assert.equal(examNightKeyOf(Date.parse("2026-12-24T03:00:00Z")), "2026-12-24"); });
t("前の晩が $13.58（12/23 の晩の形・作り物の値）＝赤", () => { const r = st({ ...green, examNightCost: { cap: 10, nights: [{ night: "2026-12-21", main: 1.08, own: 12.47, other: 0.03, total: 13.58, openaiEyeUsd: 0 }] } }, "exam_night_cost_cap"); assert.equal(r.state, "bad"); assert.ok(r.why.includes("12-21 の晩 $13.58") && r.why.includes("手元 $12.47") && r.why.includes("$10.00"), r.why); });
t("今晩が途中で越えた＝赤（朝まで待たない）", () => assert.equal(st({ ...green, examNightCost: { cap: 10, nights: [{ night: "2026-12-22", main: 10.5, own: 0, other: 0, total: 10.5, openaiEyeUsd: 0 }] } }, "exam_night_cost_cap").state, "bad"));
t("OpenAI の夜の2つ目の目は引く（12/10 の決め・別に数える）", () => { const n = { night: "2026-12-21", main: 10.4, own: 0, other: 0, total: 10.4, openaiEyeUsd: 0.6 }; assert.equal(st({ ...green, examNightCost: { cap: 10, nights: [n] } }, "exam_night_cost_cap").state, "ok"); assert.equal(st({ ...green, examNightCost: { cap: 10, nights: [{ ...n, openaiEyeUsd: 0 }] } }, "exam_night_cost_cap").state, "bad"); });
t("実物 12/25 の晩: 計 $11.83 のうち試験の OpenAI の余り $2.72 は引く（実の支払いが増えない・竹内さん 12/26 a92080dd）＝$9.11 で緑", () => {
  const n = { night: "2026-12-21", main: 0, own: 9.12, other: 2.71, total: 11.83, openaiEyeUsd: 0, openaiUsd: 2.72 };
  const r = st({ ...green, examNightCost: { cap: 10, nights: [n] } }, "exam_night_cost_cap");
  assert.equal(r.state, "ok", r.why); assert.ok(r.why.includes("$9.11") && r.why.includes("OpenAI $2.72 を除く"), r.why);
  assert.equal(st({ ...green, examNightCost: { cap: 10, nights: [{ ...n, openaiUsd: undefined }] } }, "exam_night_cost_cap").state, "bad"); // 数えていない時は今まで通り
  assert.equal(st({ ...green, examNightCost: { cap: 10, nights: [{ ...n, openaiUsd: null }] } }, "exam_night_cost_cap").state, "bad"); // 読めない時は引かない側
  assert.equal(st({ ...green, examNightCost: { cap: 10, nights: [{ ...n, own: 12, total: 14.71 }] } }, "exam_night_cost_cap").state, "bad"); // 実の支払いが $11.99＝赤のまま
  // 夜の目は OpenAI の全部に入っている＝二重に引かない（大きい方だけ）
  assert.equal(st({ ...green, examNightCost: { cap: 10, nights: [{ night: "2026-12-21", main: 10.5, own: 0, other: 0, total: 10.5, openaiEyeUsd: 0.4, openaiUsd: 0.4 }] } }, "exam_night_cost_cap").state, "bad");
});
t("集計に OpenAI の欄（渡した時だけ・読めなければ null）・読む所は llm_usage_logs の手元の gpt- の行", () => {
  const rows = [{ night: "2026-12-23", cat: "own", usd: 3 }];
  assert.equal(examNightCostFromRows(rows, ["2026-12-23"], {}, 10, { "2026-12-23": 1.234 }).nights[0].openaiUsd, 1.23);
  assert.equal(examNightCostFromRows(rows, ["2026-12-23"], {}, 10, null).nights[0].openaiUsd, null);
  assert.equal("openaiUsd" in examNightCostFromRows(rows, ["2026-12-23"], {}, 10).nights[0], false);
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(src.includes('.like("env", "local%").like("model", "gpt-%")') && src.includes("openaiByNightOf(oaRows.data, (r) => altUsageUsd(r))"));
});
t("上限ちょうどは緑・2晩より前の晩は見ない", () => { assert.equal(st({ ...green, examNightCost: { cap: 10, nights: [{ night: "2026-12-21", main: 10, own: 0, other: 0, total: 10, openaiEyeUsd: 0 }] } }, "exam_night_cost_cap").state, "ok"); assert.equal(st({ ...green, examNightCost: { cap: 10, nights: [{ night: "2026-12-20", main: 30, own: 0, other: 0, total: 30, openaiEyeUsd: 0 }] } }, "exam_night_cost_cap").state, "ok"); });
t("読めない＝？・上限 off＝緑", () => { assert.equal(examNightCostVerdict(null, NOW).state, "unknown"); assert.equal(examNightCostVerdict({ cap: null, nights: [{ night: "2026-12-21", main: 99, own: 0, other: 0, total: 99, openaiEyeUsd: 0 }] }, NOW).state, "ok"); });
t("集計の行を晩ごとに足す（分けの無い行は「ほか」・行の無い晩は0）", () => {
  const c = examNightCostFromRows([{ night: "2026-12-23", cat: "main", usd: 1.076 }, { night: "2026-12-23", cat: "own", usd: "1.854" }, { night: "2026-12-23", cat: "own", usd: 1.834 }, { night: "2026-12-23", cat: "other", usd: 0.032 }, { night: "2026-12-23T00:00:00", cat: null, usd: 0.01 }], ["2026-12-22", "2026-12-23"], { "2026-12-23": 0.428 }, 10);
  assert.deepEqual(c.nights[0], { night: "2026-12-22", main: 0, own: 0, other: 0, total: 0, openaiEyeUsd: 0 });
  assert.deepEqual(c.nights[1], { night: "2026-12-23", main: 1.08, own: 3.69, other: 0.04, total: 4.81, openaiEyeUsd: 0.43 });
  assert.equal(c.cap, 10);
});
t("点検の台本は exam_cost_by_night を前の晩と今晩で1本だけ読む", () => { const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8"); assert.ok(src.includes('sb.rpc("exam_cost_by_night", { p_from: prev, p_to: cur })') && src.includes("examNightCostFacts(sb, nowMs).catch(() => null)") && src.includes("    examNightCost,")); });
// 12/24 W2（#1625・統括役「W2 の行は最後に」）: 節が黙って落ち続ける（12/12・12/22・12/23 の1枚は「### API の使用額」の節が無かった）
t("毎朝の自己改善の節: 新しい2回とも落ちた節があれば赤・1回だけなら緑・残した回が足りなければ ？", () => {
  const two = [{ at: "2026-12-23T21:30:00Z", fails: ["API の使用額を読めない"] }, { at: "2026-12-22T21:30:00Z", fails: ["API の使用額を読めない", "晩の空き枠を出せない"] }];
  const r = st({ ...green, selfImproveSections: two }, "self_improve_sections");
  assert.equal(r.state, "bad"); assert.ok(r.why.includes("API の使用額を読めない"), r.why);
  assert.equal(st(green, "self_improve_sections").state, "ok");
  assert.equal(selfImproveSectionsVerdict([{ at: "2026-12-23T21:30:00Z", fails: ["x"] }, { at: "2026-12-22T21:30:00Z", fails: null }]).state, "unknown");
  assert.equal(selfImproveSectionsVerdict(null).state, "unknown");
  assert.equal(st({ ...green, selfImproveSections: undefined }, "self_improve_sections").state, "unknown");
});
// 12/24 W2（#1631・統括役「正本の配列の最後に」）: 夜の手元の DB の読みが1時間 22,000本を超えない
t("夜の DB の読み: 線の内は緑・越えたら赤（12/23 の形）・数えが無い・2日より古いは ？・配列の最後の行", () => {
  assert.equal(st(green, "night_db_reads").state, "ok");
  const bad = st({ ...green, nightDbReads: { night: "2026-12-22", maxHourN: 51_966, maxHour: "2026-12-22T23", total: 200_000, line: 22_000 } }, "night_db_reads");
  assert.equal(bad.state, "bad"); assert.ok(bad.why.includes("51,966"), bad.why);
  assert.equal(st({ ...green, nightDbReads: null }, "night_db_reads").state, "unknown");
  assert.equal(st({ ...green, nightDbReads: undefined }, "night_db_reads").state, "unknown");
  assert.equal(st({ ...green, nightDbReads: { ...green.nightDbReads!, night: "2026-12-19" } }, "night_db_reads").state, "unknown");
  assert.ok(judgeFlow(green).findIndex((r) => r.id === "night_db_reads") > judgeFlow(green).findIndex((r) => r.id === "self_improve_sections"), "W2 の行は配列の最後の方");
});
// 12/24 W2（#1644・統括役「W2 の行は配列の最後に」）: 古い決め打ちとブレインの毎晩の表
t("古い決め打ちとブレイン: 新しく読めて自己点検が空なら緑・2晩より古い／判断0行／判断が多いのにぶつかった番0／自己点検ありは赤・無いは ？・配列の最後の行・台本が集めて渡す", () => {
  const ok0 = st(green, "rule_vs_brain");
  assert.equal(ok0.state, "ok"); assert.ok(ok0.why.includes("下げの候補 1"), ok0.why);
  const old = st({ ...green, ruleVsBrain: { ...green.ruleVsBrain!, night: "2026-12-19" } }, "rule_vs_brain");
  assert.equal(old.state, "bad"); assert.ok(old.why.includes("止まっている"), old.why);
  assert.equal(st({ ...green, ruleVsBrain: { ...green.ruleVsBrain!, night: "2026-12-20" } }, "rule_vs_brain").state, "ok", "2晩前までは緑");
  assert.equal(st({ ...green, ruleVsBrain: { ...green.ruleVsBrain!, decisions: 0 } }, "rule_vs_brain").state, "bad");
  assert.equal(st({ ...green, ruleVsBrain: { ...green.ruleVsBrain!, clash: 0 } }, "rule_vs_brain").state, "bad");
  assert.equal(st({ ...green, ruleVsBrain: { ...green.ruleVsBrain!, clash: 0, decisions: 400 } }, "rule_vs_brain").state, "ok", "判断が少ない時の 0 は赤にしない");
  const p = st({ ...green, ruleVsBrain: { ...green.ruleVsBrain!, problems: ["rule:x: 内訳の合計が ぶつかった番 と合わない"] } }, "rule_vs_brain");
  assert.equal(p.state, "bad"); assert.ok(p.why.includes("自己点検"), p.why);
  assert.equal(st({ ...green, ruleVsBrain: null }, "rule_vs_brain").state, "unknown");
  assert.equal(st({ ...green, ruleVsBrain: undefined }, "rule_vs_brain").state, "unknown");
  { const ids = judgeFlow(green).map((r) => r.id); assert.equal(ids.indexOf("rule_vs_brain"), ids.indexOf("night_db_reads") + 1, "W2 の行は配列の最後の方（夜の DB の読みのすぐ後）"); }
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(src.includes("ruleVsBrainFacts(sb).catch(() => null)") && src.includes('.eq("metric", "rule_vs_brain")'));
  // 2026-12-25 統括役（合流）: 返す物の最後は tscDaily（統括役 12/24）になったので、ruleVsBrain は「返す物に入っている」だけを見る
  assert.ok(/\n\s*ruleVsBrain,\r?\n/.test(src), "collectFlowFacts の返す物に ruleVsBrain が無い");
});
// 12/24 W2（#1587 の足し・統括役 12/24 20時「守りの問題（間違った AIX・個人情報・約束の取りこぼし）を試験の土台に付け、一致が上がっても守りが悪くなったら上げない」）
t("守りの種類: 0問の種類・古い土台・止めた・そろわないスイッチは赤（#1587 に結ぶ）・数が無ければ ？・研究の型の行の前", () => {
  const ok0 = st(green, "exam_guard_kinds");
  assert.equal(ok0.state, "ok", ok0.why); assert.match(ok0.why, /間違った AIX 233・個人情報 2・約束の取りこぼし 134/);
  const pii0 = st({ ...green, examGuards: { ...green.examGuards!, counts: { aix_wrong: 233, pii: 0, promise_drop: 134 } } }, "exam_guard_kinds");
  assert.equal(pii0.state, "bad"); assert.match(pii0.why, /個人情報 の守りの問題が0問/); assert.match(pii0.why, /守り:個人情報/); assert.equal(pii0.ledgerItem, 1587);
  assert.equal(st({ ...green, examGuards: { ...green.examGuards!, at: "2026-12-20T19:00:00Z" } }, "exam_guard_kinds").state, "bad", "48時間より古い土台");
  assert.equal(st({ ...green, examGuards: { ...green.examGuards!, at: null } }, "exam_guard_kinds").state, "bad");
  assert.equal(st({ ...green, examGuards: { ...green.examGuards!, typedGuards: false } }, "exam_guard_kinds").state, "bad");
  assert.match(st({ ...green, examGuards: { ...green.examGuards!, complete: 60 } }, "exam_guard_kinds").why, /そろわない 9/);
  assert.equal(st({ ...green, examGuards: null }, "exam_guard_kinds").state, "unknown");
  assert.equal(st({ ...green, examGuards: undefined }, "exam_guard_kinds").state, "unknown");
  // 土台の読み: 種類の数が無い前の版は null・効く問題が2問以上の行で そろった数（どこでも選べない種類は除いて数える）
  { const d = mkdtempSync(join(tmpdir(), "w2-guard-"));
    try {
      writeFileSync(join(d, "exam-foundation.json"), JSON.stringify({ at: "2026-12-22T19:00:00Z", rows: [] }));
      assert.equal(examGuardFacts(d), null, "前の版の土台（guardKindCounts なし）");
      const rows = [{ effN: 3, guardKinds: { aix_wrong: "a", promise_drop: "p" }, guardKindLack: ["pii"] }, { effN: 2, guardKinds: { aix_wrong: "a" }, guardKindLack: ["pii", "promise_drop"] }, { effN: 1 }, { effN: 5, notExam: "cron" }];
      writeFileSync(join(d, "exam-foundation.json"), JSON.stringify({ at: "2026-12-22T19:00:00Z", typedGuards: true, guardKindCounts: { aix_wrong: 233, pii: 0, promise_drop: 134 }, rows }));
      assert.deepEqual(examGuardFacts(d), { at: "2026-12-22T19:00:00Z", typedGuards: true, counts: { aix_wrong: 233, pii: 0, promise_drop: 134 }, eff2: 2, complete: 1 });
      assert.equal(examGuardFacts(join(d, "無い")), null);
    } finally { rmSync(d, { recursive: true, force: true }); } }
  const ids = judgeFlow(green).map((r) => r.id);
  assert.equal(ids.indexOf("exam_guard_kinds"), ids.indexOf("rule_vs_brain") + 1, "W2 の行は rule_vs_brain の後・研究の型の行（配列の最後）の前");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(src.includes("const examGuards = examGuardFacts();") && /\n\s*examGuards,\r?\n/.test(src), "collectFlowFacts の返す物に examGuards が無い");
});
// 12/24 W2（#1648・竹内さん 12/24 20時の研究の見方 KB eeccf8e4）: 研究の型の点検表の6行（正本 research-checks-canon.ts）
t("研究の型: 行は配列の最後・数の元がまだ無い点検は赤で数を作る作業の行に結ぶ・⑥は原則1 の事実で判定し W1 の行があれば出さない", () => {
  const rs = judgeFlow(green);
  const visible = RESEARCH_CHECKS.map(researchFlowId).filter((id) => rs.some((r) => r.id === id));
  assert.ok(visible.length >= 5, String(visible.length));
  assert.deepEqual(rs.slice(-visible.length).map((r) => r.id), visible, "研究の型の行は配列の最後");
  for (const c of RESEARCH_CHECKS.filter((x) => x.sources.some((s) => s.kind === "none"))) {
    const r = rs.find((x) => x.id === researchFlowId(c))!;
    assert.equal(r.state, "bad"); assert.equal(r.ledgerItem, c.ledgerItem); assert.ok(r.next.includes(`#${c.ledgerItem}`), r.next);
  }
  const six = RESEARCH_CHECKS.find((c) => c.no === 6)!;
  const w1Row = { id: "forecast_judgeable", label: "x", must: "x", owner: "x", next: "x", judge: () => ({ state: "ok" as const, why: "x" }) };
  assert.equal(judgeFlow(green, [...IMPROVE_FLOW_BOTTLENECKS, w1Row]).some((r) => r.id === researchFlowId(six)), false, "W1 の行があれば ⑥ は出さない（同じ数を2回赤にしない）");
  const alone = IMPROVE_FLOW_BOTTLENECKS.filter((r) => r.id !== "forecast_judgeable");
  const six0 = (f: FlowFacts) => judgeFlow(f, alone).find((r) => r.id === researchFlowId(six))!;
  assert.equal(six0(green).state, "ok");
  assert.equal(six0({ ...green, examThinking: { ...green.examThinking!, purpose_production: { ...green.examThinking!.purpose_production!, value: 0.05 } } }).state, "bad");
  assert.equal(six0({ ...green, examThinking: undefined }).state, "unknown");
  assert.equal(six0({ ...green, examThinking: { ...green.examThinking!, purpose_production: null } }).state, "unknown");
});
// 2026-12-25 作業員W2（#1682 段1）: 全部の記録の番の表の見張り（地図の監査が数えない竹内さんの番・表の古さ）
t("全部の記録の番の表: 無い＝赤・読んでいない＝？・古い＝赤・地図の監査が数えない番が1割を超える＝赤・そろえば緑", () => {
  const now = Date.parse("2026-12-25T00:00:00Z");
  assert.equal(fullRecordVerdict(undefined, now).state, "unknown");
  assert.equal(fullRecordVerdict(null, now).state, "bad");
  const f = { at: "2026-12-24T16:00:00Z", turns: 45, notInGuide: 22, aixFirst: 22, afterOther: 5 };
  const v = fullRecordVerdict(f, now);
  assert.equal(v.state, "bad"); assert.match(v.why, /数えない番 22（49%/);
  assert.equal(fullRecordVerdict({ ...f, notInGuide: 2 }, now).state, "ok");
  // 2026-12-25 1時 W2（統括役の点検 1）: 押した AIX の二重を落とす前の古い形は赤・追客の番の数は文に出す
  { const old = fullRecordVerdict({ ...f, notInGuide: 2, dedup: false }, now); assert.equal(old.state, "bad"); assert.match(old.why, /二重/); }
  assert.match(fullRecordVerdict({ ...f, notInGuide: 2, followup: 9, dedup: true }, now).why, /追客 9/);
  assert.equal(fullRecordVerdict({ ...f, notInGuide: 2, at: new Date(now - (FULL_RECORD_STALE_DAYS + 1) * 86_400_000).toISOString() }, now).state, "bad");
  { const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id); assert.equal(ids.indexOf("full_record_turns"), ids.indexOf("exam_guard_kinds") + 1, "W2 の行は守りの種類の行の後・研究の型の行（配列の最後）の前（12/25 統括役の合流）"); }
  const dir = mkdtempSync(join(tmpdir(), "fr-"));
  try {
    assert.equal(fullRecordFacts(dir), null, "表が無ければ null");
    writeFileSync(join(dir, "summary.json"), JSON.stringify({ at: f.at, turns: 45, notInGuide: 22, aixFirst: 22, afterOther: 5, status: {} }));
    assert.deepEqual(fullRecordFacts(dir), { ...f, dedup: false }, "二重を落とす前の古い形は dedup: false");
    writeFileSync(join(dir, "summary.json"), JSON.stringify({ at: f.at, turns: 45, notInGuide: 22, aixFirst: 22, afterOther: 5, followup: 7, dedup: { dupTyped: 3 }, status: {} }));
    assert.deepEqual(fullRecordFacts(dir), { ...f, followup: 7, dedup: true });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
// 2026-12-25 統括役（#1681 段1・W1 の頼み）: 地図まわりの作ったまま off が作戦の表の葉に割り当てられているか
t("作ったまま off の割り当て: 割り当て無しが1行でも赤（id が出る）・built_off でなくなった割り当ては知らせだけ・読めない／読んでいないは ？・行は全部の記録の表の後で研究の型の行の前・台帳 #1681 に結ぶ", () => {
  assert.equal(st(green, "strategy_builtoff_assigned").state, "ok");
  const bad = strategyBuiltOffVerdict({ hit: 31, assigned: 22, excluded: 8, unassigned: [1700], stale: [] });
  assert.equal(bad.state, "bad"); assert.match(bad.why, /割り当て無し 1（#1700）/);
  const stale = strategyBuiltOffVerdict({ hit: 29, assigned: 21, excluded: 8, unassigned: [], stale: [1153] });
  assert.equal(stale.state, "ok", "on にした・退役した割り当ては赤にしない"); assert.match(stale.why, /built_off でなくなった割り当て 1（#1153/);
  assert.equal(strategyBuiltOffVerdict(null).state, "unknown");
  assert.equal(st({ ...green, strategyBuiltOff: undefined }, "strategy_builtoff_assigned").state, "unknown");
  const many = strategyBuiltOffVerdict({ hit: 40, assigned: 22, excluded: 8, unassigned: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], stale: [] });
  assert.match(many.why, /#8 ほか/, "多い時は8つまで出して ほか");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf("strategy_builtoff_assigned"), ids.indexOf("full_record_turns") + 1, "全部の記録の表の行の後（研究の型の行は配列の最後のまま）");
  assert.equal(IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "strategy_builtoff_assigned")?.ledgerItem, 1681, "赤は作戦の表の台帳の行に結ぶ（新しい行を作らない）");
});
// 2026-12-25 作業員W2（#1680・KB 061d883d）: 審査の事情の網で止まる試験の呼び出しが OpenAI の余りで測れているか
t("OpenAI の余り（試験）: 止まったのに道が off＝赤・上限の内で止まった＝赤・止まりが 0＝緑・記録が無い＝？・行は全部の記録の表の後", () => {
  const runAt = new Date(NOW - 3_600_000).toISOString();
  const run = { at: runAt, route: "script:brain-exam-rt-main-1225", blockedScreening: 44, openaiCalls: 0, openaiUsd: 0, spareOn: false, spareTaken: null, spareMax: null };
  assert.equal(st(green, "exam_openai_spare").state, "ok");
  const off = st({ ...green, examSpare: { runs: [run], gates: [] } }, "exam_openai_spare");
  assert.equal(off.state, "bad"); assert.match(off.why, /余りの道が off/); assert.equal(off.ledgerItem, 1680);
  assert.equal(st({ ...green, examSpare: { runs: [{ ...run, spareOn: true, spareTaken: 3, spareMax: 50 }], gates: [] } }, "exam_openai_spare").state, "bad");
  assert.equal(st({ ...green, examSpare: null }, "exam_openai_spare").state, "unknown");
  assert.equal(st({ ...green, examSpare: undefined }, "exam_openai_spare").state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf("exam_openai_spare"), ids.indexOf("strategy_builtoff_assigned") + 1, "全部の記録の表の行・作戦の表の行の後・研究の型の行（配列の最後）の前");
  const dir = mkdtempSync(join(tmpdir(), "spare-"));
  try {
    assert.equal(examSpareFacts(dir), null, "runs.jsonl が無ければ null");
    writeFileSync(join(dir, "runs.jsonl"), JSON.stringify(run) + "\n壊れた行\n");
    writeFileSync(join(dir, "gate.jsonl"), JSON.stringify({ at: runAt, label: "x", mode: "on", hold: true, why: "余りの見込みが無い", spareUsd: -1, nightCapUsd: 0, maxCalls: 0 }) + "\n");
    const f = examSpareFacts(dir)!;
    assert.equal(f.runs.length, 1, "壊れた行は飛ばす"); assert.equal(f.gates.length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/examSpare: examSpareFacts\(\)/.test(src), "collectFlowFacts の返す物に examSpare が無い");
});
// 2026-12-25 作業員W1（#1681・統括役 12/25 03:43）: 作戦の表の読み出しが新しく、朝の1行が出ているか（材料の全部の記録の表も同じ晩の物）
t("作戦の表の読み出し: 無い＝赤・読んでいない＝？・古い＝赤・材料の表だけ古い＝赤・朝の1行が空＝赤・そろえば緑で why は朝の1行そのまま・台帳 #1681・行は OpenAI の余りの後", () => {
  const LINE = "作戦の表: 竹内さんの一手が葉に入る 98.2%（確かな番 98.1%・1602/1632番）・地図と違う一手が半分を超える駅 3";
  const f = { generatedAt: new Date(NOW - 2 * 3_600_000).toISOString(), sourceMtime: new Date(NOW - 2.5 * 3_600_000).toISOString(), turnsIn: 2179, morningLine: LINE };
  const okv = strategyReadoutVerdict(f, NOW);
  assert.equal(okv.state, "ok"); assert.equal(okv.why, LINE, "緑の時の why は朝の1行そのまま");
  assert.equal(strategyReadoutVerdict(undefined, NOW).state, "unknown");
  assert.equal(strategyReadoutVerdict(null, NOW).state, "bad");
  const old = strategyReadoutVerdict({ ...f, generatedAt: new Date(NOW - (STRATEGY_READOUT_STALE_HOURS + 1) * 3_600_000).toISOString() }, NOW);
  assert.equal(old.state, "bad"); assert.ok(old.why.includes("古い") && old.why.endsWith(LINE), "赤でも朝の1行はそのまま出す");
  assert.equal(strategyReadoutVerdict({ ...f, generatedAt: new Date(NOW - (STRATEGY_READOUT_STALE_HOURS - 1) * 3_600_000).toISOString(), sourceMtime: new Date(NOW - (STRATEGY_READOUT_STALE_HOURS - 1) * 3_600_000).toISOString() }, NOW).state, "ok", "線の内側は緑");
  const srcOld = strategyReadoutVerdict({ ...f, sourceMtime: new Date(NOW - 50 * 3_600_000).toISOString() }, NOW);
  assert.equal(srcOld.state, "bad"); assert.match(srcOld.why, /材料の全部の記録の表が古い/); assert.ok(srcOld.why.endsWith(LINE));
  assert.equal(strategyReadoutVerdict({ ...f, sourceMtime: null }, NOW).state, "bad", "材料の時刻が無い＝確かめられない＝赤");
  assert.equal(strategyReadoutVerdict({ ...f, morningLine: "  " }, NOW).state, "bad");
  assert.equal(strategyReadoutVerdict({ ...f, generatedAt: "壊れた時刻" }, NOW).state, "bad", "時刻が読めない＝赤（NaN を新しいと読まない）");
  // 形から事実を作る（summary.json の実物の形: generatedAt・source.file／mtime／turns・turnsIn・morningLine）
  assert.deepEqual(strategyReadoutFactOf({ generatedAt: f.generatedAt, source: { file: "full-record/turns.jsonl", mtime: f.sourceMtime, turns: 2179 }, turnsIn: 2179, morningLine: LINE }), f);
  assert.equal(strategyReadoutFactOf({ source: {} }), null, "generatedAt が無ければ null");
  assert.equal(strategyReadoutFactOf("x"), null);
  assert.equal(strategyReadoutFactOf({ generatedAt: f.generatedAt })?.morningLine, "", "朝の1行が無い形は空＝判定で赤");
  assert.equal(strategyReadoutFactOf({ generatedAt: f.generatedAt, source: { turns: 9 } })?.turnsIn, 9, "turnsIn が無い時は source.turns");
  // 流れの点検の行: 緑の事実で緑・読んでいなければ ？・台帳 #1681・持ち主 作業員W1・並び
  assert.equal(st(green, "strategy_readout_fresh").state, "ok");
  assert.equal(st({ ...green, strategyReadout: undefined }, "strategy_readout_fresh").state, "unknown");
  assert.equal(st({ ...green, strategyReadout: null }, "strategy_readout_fresh").state, "bad");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "strategy_readout_fresh");
  assert.equal(row?.ledgerItem, 1681); assert.equal(row?.owner, "作業員W1");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf("strategy_readout_fresh"), ids.indexOf("exam_openai_spare") + 1, "OpenAI の余りの行の後・研究の型の行（配列の最後）の前");
  // 置き場の読み（一時の置き場・本物の exam-cache は読まない）
  const dir = mkdtempSync(join(tmpdir(), "srd-"));
  try {
    assert.equal(strategyReadoutFacts(dir), null, "読み出しが無ければ null");
    writeFileSync(join(dir, "summary.json"), "{壊れた");
    assert.equal(strategyReadoutFacts(dir), null, "壊れた json は null");
    writeFileSync(join(dir, "summary.json"), JSON.stringify({ generatedAt: f.generatedAt, source: { mtime: f.sourceMtime, turns: 2179 }, turnsIn: 2179, morningLine: LINE }));
    assert.deepEqual(strategyReadoutFacts(dir), f);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/strategyReadout: strategyReadoutFacts\(\)/.test(src), "collectFlowFacts の返す物に strategyReadout が無い");
});
// 2026-12-25 作業員W1（#1700・統括役 12/25 4時・KB 8b4e8c53「書いた件数0のまま ok」）: 週の振り返りの竹内さんへの問いが8日以内に入ったか
t("週の振り返りの問い: 8日以内に入った＝緑・弱い場面0の週＝緑・回っていない／落ちた／書かない形／数が無い（直す前の route）／弱い場面があるのに問い無し＝赤・台帳 #1700", () => {
  const D1 = 86_400_000;
  const run = (o: Partial<ReflectionRunFact> = {}): ReflectionRunFact => ({ at: new Date(NOW - 2 * D1).toISOString(), ok: true, skipped: false, write: true, weak: 2, asked: 2, qError: null, ...o });
  // 緑
  assert.equal(reflectionQuestionVerdict({ lastQuestionAt: new Date(NOW - 3 * D1).toISOString(), runs: [run()] }, NOW).state, "ok");
  assert.equal(reflectionQuestionVerdict({ lastQuestionAt: null, runs: [run({ weak: 0, asked: 0 })] }, NOW).state, "ok", "弱い場面0の週は問いが要らない");
  // 境目: 8日ちょうどは緑・8日と1時間は（回の記録も無ければ）赤
  assert.equal(reflectionQuestionVerdict({ lastQuestionAt: new Date(NOW - REFLECTION_QUESTION_DAYS * D1).toISOString(), runs: [] }, NOW).state, "ok");
  const old = reflectionQuestionVerdict({ lastQuestionAt: new Date(NOW - REFLECTION_QUESTION_DAYS * D1 - 3_600_000).toISOString(), runs: [] }, NOW);
  assert.equal(old.state, "bad"); assert.match(old.why, /回っていない/);
  // 12/25 の本番の形: 問いは1行も無い・最後の回は ok だが数が無い（直す前の route）
  const prod = reflectionQuestionVerdict({ lastQuestionAt: null, runs: [run({ weak: null, asked: null, write: null })] }, NOW);
  assert.equal(prod.state, "bad"); assert.match(prod.why, /問いは1行も無い/); assert.match(prod.why, /直す前の route/);
  // 落ちた・書かない形・弱い場面があるのに問いが無い
  const fail = reflectionQuestionVerdict({ lastQuestionAt: null, runs: [run({ ok: false, asked: 0, qError: 'violates check constraint "owner_questions_kind_chk"' })] }, NOW);
  assert.equal(fail.state, "bad"); assert.match(fail.why, /落ちた/); assert.match(fail.why, /owner_questions_kind_chk/);
  const dry = reflectionQuestionVerdict({ lastQuestionAt: null, runs: [run({ write: false, asked: 0 })] }, NOW);
  assert.equal(dry.state, "bad"); assert.match(dry.why, /書かない形/);
  const noQ = reflectionQuestionVerdict({ lastQuestionAt: null, runs: [run({ asked: 2 })] }, NOW);
  assert.equal(noQ.state, "bad"); assert.match(noQ.why, /弱い場面 2 なのに問いが入っていない/);
  // 営業時間に動かなかった回・鍵なしの呼びは回に数えない（その前の回で判定）
  assert.equal(reflectionQuestionVerdict({ lastQuestionAt: null, runs: [run({ skipped: true, at: new Date(NOW - 3_600_000).toISOString(), weak: null }), run({ weak: 0, asked: 0 })] }, NOW).state, "ok");
  assert.equal(reflectionQuestionVerdict({ lastQuestionAt: null, runs: [run({ skipped: true })] }, NOW).state, "bad", "動かなかった回だけ＝回っていない");
  // 読んでいない＝？・読めない＝赤・時刻が壊れていれば新しいと読まない
  assert.equal(reflectionQuestionVerdict(undefined, NOW).state, "unknown");
  assert.equal(reflectionQuestionVerdict(null, NOW).state, "bad");
  assert.equal(reflectionQuestionVerdict({ lastQuestionAt: "壊れた時刻", runs: [run({ at: "壊れた時刻" })] }, NOW).state, "bad");
  // 回の事実の作り方（cron_run_logs の1行）
  assert.deepEqual(reflectionRunFactOf({ started_at: "2026-12-27T19:10:43Z", ok: true, result_json: { status: 200, via: "withCronLog", write: true, weak: 3, asked: 3, qError: null, trigger: "schedule" } }),
    { at: "2026-12-27T19:10:43Z", ok: true, skipped: false, write: true, weak: 3, asked: 3, qError: null });
  assert.deepEqual(reflectionRunFactOf({ started_at: "2026-12-20T19:10:43Z", ok: true, result_json: { status: 200, via: "withCronLog" } }),
    { at: "2026-12-20T19:10:43Z", ok: true, skipped: false, write: null, weak: null, asked: null, qError: null }, "直す前の route の記録＝数が無い");
  assert.equal(reflectionRunFactOf({ started_at: "x", ok: true, result_json: { status: 200, skipped: "営業時間（JST 9〜22）は動かない" } })?.skipped, true);
  assert.equal(reflectionRunFactOf({ started_at: "x", ok: false, result_json: { status: 401 } })?.skipped, true, "鍵なしの呼びは回に数えない");
  assert.equal(reflectionRunFactOf({ started_at: "x", ok: false, result_json: { status: 500, weak: 1, asked: 0 } })?.skipped, false, "落ちた回は数える");
  assert.equal(reflectionRunFactOf({ ok: true }), null); assert.equal(reflectionRunFactOf("x"), null);
  // 流れの点検の行: 緑の事実で緑・読んでいなければ ？・台帳 #1700・持ち主 作業員W1・並び
  assert.equal(st(green, "reflection_questions_week").state, "ok");
  assert.equal(st({ ...green, reflection: undefined }, "reflection_questions_week").state, "unknown");
  assert.equal(st({ ...green, reflection: null }, "reflection_questions_week").state, "bad");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "reflection_questions_week");
  assert.equal(row?.ledgerItem, 1700); assert.equal(row?.owner, "作業員W1"); assert.deepEqual(row?.kb, ["8b4e8c53"]);
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf("reflection_questions_week"), ids.indexOf("strategy_readout_fresh") + 1, "作戦の表の読み出しの行の後・研究の型の行（配列の最後）の前");
});
// 2026-12-25 作業員W1（#1700）: 読み（check-improve-flow の reflectionFacts）は偽の DB で確かめる＝非同期なので最後に回してから数を出す
// 2026-12-25 作業員W2（#1707・KB dcf0dfa4 ④）: 毎晩の本物の外れの表が係の手で積まれて流れたか
t("毎晩の本物の外れの表: 前の晩が流れた＝緑・壊れた／積まれなかった＝赤（台帳 #1707）・読めない＝？・行は OpenAI の余りの行の後", () => {
  assert.equal(st(green, "realmiss_nightly").state, "ok");
  const run0 = green.realmissNights!.runs[0];
  const b = st({ ...green, realmissNights: { since: "2026-12-20", runs: [{ ...run0, on: null }] } }, "realmiss_nightly");
  assert.equal(b.state, "bad"); assert.match(b.why, /12\/22 の晩: 壊れた（全部 on の組が流れていない/); assert.equal(b.ledgerItem, 1707);
  const none = st({ ...green, realmissNights: { since: "2026-12-20", runs: [{ ...run0, main: null, on: null }] } }, "realmiss_nightly");
  assert.equal(none.state, "bad"); assert.match(none.why, /積まれなかった（係の印も結果も無い/);
  assert.equal(st({ ...green, realmissNights: null }, "realmiss_nightly").state, "unknown");
  assert.equal(st({ ...green, realmissNights: undefined }, "realmiss_nightly").state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  // 2026-12-25 統括役（合流: W1 の作戦の表の読み出し・週の振り返りの2行が先に入った）: 週の振り返りの行の後
  assert.equal(ids.indexOf("realmiss_nightly"), ids.indexOf("reflection_questions_week") + 1, "週の振り返りの行の後・研究の型の行（配列の最後）の前");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/realmissNights: realmissNightFacts\(examCacheRoot\(\), nowMs\)/.test(src), "collectFlowFacts の返す物に realmissNights が無い");
});
// 2026-12-25 作業員W2（#1704・統括役 12/25 06:52 ⑤）: 輪の効き（全部 on の組で効きを確かめた本数／候補の本数・50% 未満で赤）
t("輪の効き: 確かめた本数が候補の半分以上＝緑・半分未満／控えが古い／寄せられる晩が無い＝赤（台帳 #1704）・控えが無い＝？・行は本物の外れの表の行の後", () => {
  assert.equal(st(green, "switch_effect_loop").state, "ok");
  const se = green.switchEffect!;
  const b = st({ ...green, switchEffect: { ...se, checked: 2 } }, "switch_effect_loop");
  assert.equal(b.state, "bad"); assert.match(b.why, /20%・線 50%/); assert.equal(b.ledgerItem, 1704);
  assert.equal(st({ ...green, switchEffect: { ...se, at: new Date(NOW - 40 * 3_600_000).toISOString() } }, "switch_effect_loop").state, "bad");
  assert.equal(st({ ...green, switchEffect: { ...se, nights: 0 } }, "switch_effect_loop").state, "bad");
  assert.equal(st({ ...green, switchEffect: null }, "switch_effect_loop").state, "unknown");
  assert.equal(st({ ...green, switchEffect: undefined }, "switch_effect_loop").state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  // 2026-12-25 統括役（合流 W1 #1719 × W2 #1704）: 変えたファイルの試験の行 → 質の仕組みの晩の数えの2行（W1）→ 輪の効き（W2）→ 研究の型の行（配列の最後）
  //   2026-12-30 統括役（#2113）: 変えたファイルの試験の行は2行（記録の行 changed_tests_main_head → 合流の前の関所 gate_tests_before_merge）
  assert.equal(ids.indexOf("gate_tests_before_merge"), ids.indexOf("changed_tests_main_head") + 1, "合流の前の関所の行は記録の行の後");
  assert.equal(ids.indexOf("quality_chain_jobs_3nights"), ids.indexOf("gate_tests_before_merge") + 1, "質の仕組みの晩の数えの行は変えたファイルの試験の2行の後");
  assert.equal(ids.indexOf("quality_chain_ledger_3nights"), ids.indexOf("quality_chain_jobs_3nights") + 1, "台帳の口の行は晩の数えの行の後");
  assert.equal(ids.indexOf("switch_effect_loop"), ids.indexOf("quality_chain_ledger_3nights") + 1, "輪の効きの行は質の仕組みの2行の後・研究の型の行（配列の最後）の前");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/switchEffect: switchEffectFacts\(examCacheRoot\(\)\)/.test(src), "collectFlowFacts の返す物に switchEffect が無い");
});
async function reflectionReaderTest(): Promise<void> {
  const fake = (o: { q?: Array<{ created_at: string }>; runs?: unknown[]; err?: "q" | "runs" }) => {
    const calls: Array<{ table: string; eq: Array<[string, unknown]> }> = [];
    const sb = {
      from(table: string) {
        const c = { table, eq: [] as Array<[string, unknown]> };
        calls.push(c);
        const q = {
          select: () => q, order: () => q,
          eq: (k: string, v: unknown) => { c.eq.push([k, v]); return q; },
          limit: async () => (table === "owner_questions" ? (o.err === "q" ? { data: null, error: { message: "x" } } : { data: o.q ?? [], error: null })
            : o.err === "runs" ? { data: null, error: { message: "x" } } : { data: o.runs ?? [], error: null }),
        };
        return q;
      },
    };
    return { sb: sb as unknown as SupabaseClient, calls };
  };
  const f = fake({ q: [{ created_at: "2026-12-27T19:10:44Z" }], runs: [{ started_at: "2026-12-27T19:10:43Z", ok: true, result_json: { status: 200, write: true, weak: 2, asked: 2 } }, null] });
  assert.deepEqual(await reflectionFacts(f.sb), { lastQuestionAt: "2026-12-27T19:10:44Z", runs: [{ at: "2026-12-27T19:10:43Z", ok: true, skipped: false, write: true, weak: 2, asked: 2, qError: null }] });
  assert.deepEqual(f.calls.map((c) => [c.table, c.eq]), [["owner_questions", [["source_kind", "conductor_reflection"]]], ["cron_run_logs", [["cron_name", "conductor-reflection"]]]], "書く側の出所の印と記録の名で読む");
  assert.equal(await reflectionFacts(fake({ err: "q" }).sb), null, "問いが読めなければ null");
  assert.equal(await reflectionFacts(fake({ err: "runs" }).sb), null, "回の記録が読めなければ null");
  assert.deepEqual(await reflectionFacts(fake({}).sb), { lastQuestionAt: null, runs: [] });
  // 書く側の記録の名（route の withCronLog）と読む側の名が同じ・collectFlowFacts の返す物に入っている
  const route = readFileSync(join(__dirname, "..", "..", "..", "app", "api", "cron", "conductor-reflection", "route.ts"), "utf8");
  assert.ok(/withCronLog\("conductor-reflection",/.test(route), "route の記録の名が読む側と違う");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(/const reflection = await reflectionFacts\(sb\)/.test(src) && /\n\s+reflection, \/\//.test(src), "collectFlowFacts の返す物に reflection が無い");
  ok++;
}
// 2026-12-25 作業員W1（#1709 ②・統括役 12/25 05:05「main で落ちている数＝0 が緑・赤は #1709 に結ぶ」）: 全部の試験の晩の回し
t("全部の試験の晩の回し: 無い＝赤・読んでいない＝？・古い＝赤・落ちている／門で止めた／7日で回っていない＝赤（名前と落ちた日）・そろえば緑・台帳 #1709・行は週の振り返りの後", () => {
  const f = { at: new Date(NOW - 2 * 3_600_000).toISOString(), failing: [], guarded: [], notRun7d: 0, neverRun: 3, ranNow: 812, considered: 2390 };
  const okv = allTestsVerdict(f, NOW);
  assert.equal(okv.state, "ok"); assert.equal(okv.why, "main で落ちている 0・門で止めた 0｜この晩 812本・候補 2390・まだ回していない 3");
  assert.equal(allTestsVerdict(undefined, NOW).state, "unknown");
  assert.equal(allTestsVerdict(null, NOW).state, "bad");
  assert.equal(allTestsVerdict({ ...f, at: new Date(NOW - (ALL_TESTS_STALE_HOURS + 1) * 3_600_000).toISOString() }, NOW).state, "bad");
  assert.equal(allTestsVerdict({ ...f, at: new Date(NOW - (ALL_TESTS_STALE_HOURS - 1) * 3_600_000).toISOString() }, NOW).state, "ok", "線の内は緑");
  assert.equal(allTestsVerdict({ ...f, at: "壊れた時刻" }, NOW).state, "bad", "時刻が読めない＝赤（NaN を新しいと読まない）");
  const ng = allTestsVerdict({ ...f, failing: [{ test: "scripts/lib/__tests__/exam-env-check.test.ts", since: "2026-12-15", mark: "NG" }, { test: "scripts/lib/__tests__/exam-service-key-refresh.test.ts", since: "2026-12-24", mark: "TO" }] }, NOW);
  assert.equal(ng.state, "bad"); assert.match(ng.why, /^main で落ちている 2（exam-env-check 12\/15 から・exam-service-key-refresh 12\/24 から・時間切れ）｜この晩 812本/);
  const gd = allTestsVerdict({ ...f, guarded: [{ test: "app/lib/__tests__/rls-off.test.ts", reason: "db" }] }, NOW);
  assert.equal(gd.state, "bad"); assert.match(gd.why, /^門で止めた 1（rls-off＝db＝外す名簿に理由つきで足す）｜/);
  assert.equal(allTestsVerdict({ ...f, notRun7d: 4 }, NOW).state, "bad");
  // 既知の赤（持ち主と台帳つき）は名を数えて出すが赤にしない・既知の赤と新しい落ちが並べば新しい落ちだけ名を出して赤
  const kr = allTestsVerdict({ ...f, failing: [{ test: "app/lib/__tests__/customer-sim.test.ts", since: "2026-12-24", mark: "NG", knownRed: true }] }, NOW);
  assert.equal(kr.state, "ok"); assert.equal(kr.why, "main で落ちている 0・門で止めた 0・既知の赤 1（赤にしない）｜この晩 812本・候補 2390・まだ回していない 3");
  const mix = allTestsVerdict({ ...f, failing: [{ test: "app/lib/__tests__/customer-sim.test.ts", since: "2026-12-01", mark: "NG", knownRed: true }, { test: "app/lib/__tests__/writer-mark.test.ts", since: "2026-12-24", mark: "NG" }] }, NOW);
  assert.equal(mix.state, "bad"); assert.match(mix.why, /^main で落ちている 1（writer-mark 12\/24 から）・既知の赤 1（赤にしない）｜/);
  // 形から事実を作る（all-tests-night.json の実物の形・余分な欄は捨てる・既知の赤の印は true の時だけ残す）
  assert.deepEqual(allTestsFactOf({ at: f.at, failing: [{ test: "a.test.ts", since: "2026-12-24", mark: "NG", okAt: null, knownRed: false }, { test: "k.test.ts", since: null, mark: "TO", knownRed: true }], guarded: [{ test: "b.test.ts", reason: null, guard: [] }], notRun7d: 1, neverRun: 2, ranNow: 3, considered: 4, morning: "- x" }),
    { at: f.at, failing: [{ test: "a.test.ts", since: "2026-12-24", mark: "NG" }, { test: "k.test.ts", since: null, mark: "TO", knownRed: true }], guarded: [{ test: "b.test.ts", reason: null }], notRun7d: 1, neverRun: 2, ranNow: 3, considered: 4 });
  assert.equal(allTestsFactOf({}), null); assert.equal(allTestsFactOf("x"), null);
  // 流れの点検の行: 緑の事実で緑・読んでいなければ ？・台帳 #1709・持ち主 作業員W1・並び
  assert.equal(st(green, "all_tests_main_green").state, "ok");
  assert.equal(st({ ...green, allTests: undefined }, "all_tests_main_green").state, "unknown");
  assert.equal(st({ ...green, allTests: null }, "all_tests_main_green").state, "bad");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "all_tests_main_green");
  assert.equal(row?.ledgerItem, 1709); assert.equal(row?.owner, "作業員W1");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf("all_tests_main_green"), ids.indexOf("realmiss_nightly") + 1, "毎晩の本物の外れの表の行（週の振り返りの行の後）の後");
  // 置き場の読み（一時の置き場・本物の exam-cache は読まない）・書く側と同じ名前・collectFlowFacts の返す物に入っている
  const dir = mkdtempSync(join(tmpdir(), "atn-"));
  try {
    assert.equal(allTestsFacts(dir), null, "要約が無ければ null");
    writeFileSync(join(dir, ALL_TESTS_SUMMARY_FILE), "{壊れた"); assert.equal(allTestsFacts(dir), null, "壊れた要約は null");
    writeFileSync(join(dir, ALL_TESTS_SUMMARY_FILE), JSON.stringify({ at: f.at, failing: [], guarded: [], notRun7d: 0, neverRun: 0, ranNow: 1, considered: 1 }));
    assert.equal(allTestsFacts(dir)?.ranNow, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/allTests: allTestsFacts\(\)/.test(src), "collectFlowFacts の返す物に allTests が無い");
});
// 2026-12-25 作業員W1（#1709 の記録・統括役 12/25 05:36「main の頭の sha（または合流の sha）に changed-tests の記録があり NG 0」）
t("changed-tests の回の記録: 無い＝赤・main の頭か祖先の記録で NG 0＝緑・NG／時間切れ＝赤・祖先の記録の後にコードが変わった＝赤（--base の案）・作業中の記録は数えない・台帳 #1709・行は全部の試験の後", () => {
  const H = "a".repeat(40), P = "p".repeat(40), Q = "q".repeat(40), X = "x".repeat(40);
  const rec = (head: string, at: string, extra: Record<string, unknown> = {}) => JSON.stringify({ at, base: "b", head, dirty: false, label: "l", changed: 3, picks: 4, ran: 4, ok: 4, ng: 0, to: 0, knownRed: 0, skipped: 0, untested: 0, sec: 9, ...extra });
  const anc = (set: string[]) => (a: string) => set.includes(a);
  const files = (m: Record<string, string[]>) => (a: string) => m[a] ?? [];
  // 選び方: main の頭と同じ sha が一番（作業中は数えない）→ 無ければ新しい順の祖先（10の sha まで）
  const text = [rec(P, "2026-12-25T01:00:00Z"), rec(H, "2026-12-25T02:00:00Z", { dirty: true }), "壊れた行", rec(Q, "2026-12-25T03:00:00Z"), JSON.stringify({ head: 1 })].join("\n");
  const viaAnc = changedTestsFactOf(text, H, anc([P, Q]), files({ [Q]: ["app/lib/x.ts"], [P]: [] }));
  assert.equal(viaAnc?.exact, false); assert.equal(viaAnc?.rec?.head, Q, "新しい祖先（作業中の H は数えない）"); assert.deepEqual(viaAnc?.sinceFiles, ["app/lib/x.ts"]); assert.equal(viaAnc?.records, 3);
  const ex = changedTestsFactOf(text + "\n" + rec(H, "2026-12-25T00:30:00Z"), H, anc([]), files({}));
  assert.equal(ex?.exact, true); assert.equal(ex?.rec?.head, H, "同じ sha の記録が古くても一番");
  assert.equal(changedTestsFactOf("", H, anc([]), files({})), null, "記録が無い＝null");
  assert.equal(changedTestsFactOf(rec(P, "t"), null, anc([P]), files({}))?.rec, null, "main の頭が読めない");
  assert.equal(changedTestsFactOf(rec(X, "t"), H, anc([]), files({}))?.rec, null, "祖先でない記録だけ");
  const many = Array.from({ length: 12 }, (_, i) => rec(String(i).padStart(40, "0"), `2026-12-25T${String(10 + i).padStart(2, "0")}:00:00Z`)).join("\n");
  assert.equal(changedTestsFactOf(many, H, anc(["0".repeat(40)]), files({}))?.rec, null, "見る祖先は新しい10の sha まで（一番古い記録は見ない）");
  // 判定
  const f: ChangedTestsFact = { mainHead: H, records: 3, exact: true, sinceFiles: [], rec: { head: H, at: "2026-12-25T02:00:00Z", ran: 80, ok: 79, ng: 0, to: 0, knownRed: 1, skipped: 5 } };
  const okv = changedTestsVerdict(f);
  assert.equal(okv.state, "ok"); assert.equal(okv.why, "main の頭の changed-tests の記録あり・NG 0・時間切れ 0｜記録 aaaaaaaaa＝main の頭・12-25 11:00・回した 80・OK 79・既知の赤 1・上限で回していない 5");
  assert.equal(changedTestsVerdict(undefined).state, "unknown"); assert.equal(changedTestsVerdict(null).state, "bad");
  assert.equal(changedTestsVerdict({ ...f, mainHead: null }).state, "unknown");
  assert.match(changedTestsVerdict({ ...f, rec: null, exact: false }).why, /^main の頭 aaaaaaaaa とその祖先に changed-tests の記録が無い（記録 3 行）/);
  assert.match(changedTestsVerdict({ ...f, rec: { ...f.rec!, ng: 2 } }).why, /^main の頭の changed-tests で NG 2・時間切れ 0｜/);
  assert.equal(changedTestsVerdict({ ...f, rec: { ...f.rec!, to: 1 } }).state, "bad");
  const later = changedTestsVerdict({ ...f, exact: false, rec: { ...f.rec!, head: Q }, sinceFiles: ["app/lib/a.ts", "app/lib/b.ts", "scripts/c.ts", "scripts/d.ts"] });
  assert.equal(later.state, "bad"); assert.match(later.why, /^記録の後に main でコードと試験が 4 ファイル変わった（app\/lib\/a\.ts・app\/lib\/b\.ts・scripts\/c\.ts・ほか）＝その後に回していない（--base=qqqqqqqqq で回すと足りる）｜記録 qqqqqqqqq（main の頭 aaaaaaaaa の祖先）/);
  assert.equal(changedTestsVerdict({ ...f, exact: false, rec: { ...f.rec!, head: Q }, sinceFiles: [] }).state, "ok", "祖先の記録の後にコードの変更が無い（文書だけ）＝緑");
  // 流れの点検の行
  assert.equal(st(green, "changed_tests_main_head").state, "ok");
  assert.equal(st({ ...green, changedTests: undefined }, "changed_tests_main_head").state, "unknown");
  assert.equal(st({ ...green, changedTests: null }, "changed_tests_main_head").state, "bad");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "changed_tests_main_head");
  assert.equal(row?.ledgerItem, 1709); assert.equal(row?.owner, "統括役");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf("changed_tests_main_head"), ids.indexOf("all_tests_main_green") + 1, "全部の試験の行の後");
  // 読み手: 記録の置き場が無ければ null（git は読まない）・collectFlowFacts の返す物に入っている
  const dir = mkdtempSync(join(tmpdir(), "ctr-"));
  try { assert.equal(changedTestsFacts(dir), null); } finally { rmSync(dir, { recursive: true, force: true }); }
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/changedTests: changedTestsFacts\(\)/.test(src), "collectFlowFacts の返す物に changedTests が無い");
});
// 2026-12-30 統括役（流れの点検 9:38・台帳 #2113）: 関所は GitHub で push の後にしか回らない＝合流の前の changed-tests の記録の関所の欄で見る
t("#2113 合流の前の関所: 関所 5/5 緑＝緑・関所の赤＝赤（main_failing）・本数不足＝赤（owner_stalled）・欄なし・試験 0 本・祖先の後に変わった・記録なし＝未・行は changed_tests_main_head の後", () => {
  const H = "a".repeat(40), Q = "q".repeat(40);
  const base: ChangedTestsFact = { mainHead: H, records: 3, exact: true, sinceFiles: [], rec: { head: H, at: "2026-12-30T00:00:00Z", ran: 80, ok: 80, ng: 0, to: 0, knownRed: 0, skipped: 0, gate: 6, gateNg: 0 } };
  const v = (f: ChangedTestsFact | null | undefined) => gateBeforeMergeVerdict(f);
  assert.equal(GATE_TESTS.length, 6, "関所の本数（名簿が変わったらこの試験の数も直す・01/02 に exam-brain-wiring で6本）");
  assert.deepEqual(v(base), { state: "ok", why: "main の頭の記録 aaaaaaaaa で関所 6/6 本とも緑（合流の前に回した）" });
  // 12/30 の実物の形: W2 の (s?key) が regex-lost-backslash で落ちたまま main に入った
  const ng = v({ ...base, rec: { ...base.rec!, gateNg: 1, ng: 1, ok: 79 } });
  assert.equal(ng.state, "bad"); assert.equal(ng.stall, "main_failing"); assert.match(ng.why, /関所の赤 1\/6（NG・時間切れ・既知の赤/);
  const few = v({ ...base, rec: { ...base.rec!, gate: 3 } });
  assert.equal(few.state, "bad"); assert.equal(few.stall, "owner_stalled"); assert.match(few.why, /関所を 3\/6 本しか回していない/);
  assert.equal(gateBeforeMergeVerdict({ ...base, rec: { ...base.rec!, gate: 3 } }, 3).state, "ok", "本数の線は名簿の長さ（引数で渡せる）");
  // 未（赤にしない）の4つ
  assert.equal(v(undefined).state, "unknown"); assert.equal(v(null).state, "unknown"); assert.equal(v({ ...base, rec: null }).state, "unknown");
  const old = v({ ...base, rec: { ...base.rec!, gate: null } });
  assert.equal(old.state, "unknown"); assert.ok(old.why.includes("関所の欄が無い"), old.why);
  const { gate: _g, gateNg: _n, ...noField } = base.rec!; void _g; void _n;
  assert.equal(v({ ...base, rec: noField }).state, "unknown", "欄そのものが無い（undefined）も未");
  assert.equal(v({ ...base, rec: { ...base.rec!, ran: 0, ok: 0, gate: 0 } }).state, "unknown", "試験 0 本の回（変えたファイル 0）で関所を責めない");
  const since = v({ ...base, exact: false, rec: { ...base.rec!, head: Q, gateNg: 1 }, sinceFiles: ["app/lib/a.ts"] });
  assert.equal(since.state, "unknown", "祖先の記録の後に変わった＝changed_tests_main_head が赤で出す（同じ原因で赤を2つ出さない・古い関所の赤も出さない）");
  assert.equal(v({ ...base, exact: false, rec: { ...base.rec!, head: Q }, sinceFiles: [] }).state, "ok", "祖先の記録の後が文書だけ＝その記録で見る");
  // 読み手: 関所の欄を読む・欄の無い前の記録は null（0 と取らない）
  const line = (extra: Record<string, unknown>) => JSON.stringify({ at: "2026-12-30T01:00:00Z", base: "b", head: H, dirty: false, label: "l", changed: 3, picks: 9, ran: 9, ok: 9, ng: 0, to: 0, knownRed: 0, skipped: 0, untested: 0, sec: 9, ...extra });
  assert.deepEqual([changedTestsFactOf(line({ gate: 5, gateNg: 1 }), H, () => false, () => [])?.rec?.gate, changedTestsFactOf(line({ gate: 5, gateNg: 1 }), H, () => false, () => [])?.rec?.gateNg], [5, 1]);
  assert.equal(changedTestsFactOf(line({}), H, () => false, () => [])?.rec?.gate, null, "12/30 より前の記録は欄なし＝null");
  assert.equal(changedTestsFactOf(line({ gate: "5" }), H, () => false, () => [])?.rec?.gate, null, "数でない欄は null");
  // 流れの点検の行: 緑の事実で緑・関所の赤で赤（型つき）・位置は changed_tests_main_head のすぐ後・持ち主と知見
  assert.equal(st(green, "gate_tests_before_merge").state, "ok");
  const red = st({ ...green, changedTests: { ...green.changedTests!, rec: { ...green.changedTests!.rec!, gateNg: 2 } } }, "gate_tests_before_merge");
  assert.equal(red.state, "bad"); assert.equal(red.stall, "main_failing");
  assert.equal(st({ ...green, changedTests: null }, "gate_tests_before_merge").state, "unknown", "記録なしの赤は changed_tests_main_head の物");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf("gate_tests_before_merge"), ids.indexOf("changed_tests_main_head") + 1, "changed-tests の記録の行のすぐ後");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "gate_tests_before_merge");
  assert.equal(row?.owner, "統括役"); assert.deepEqual(row?.kb, ["9e0ef8e5", "02bcc683"]); assert.ok(row?.must.includes(`関所 ${GATE_TESTS.length}本`), row?.must);
  // 関所の試験の行（gate_tests_green）も判定が型を持つ（9:38 の「型なし 1」）
  const g = st({ ...green, gateTests: { state: "ng", sha: H, mainSha: H, mainAt: "2026-12-30T00:00:00Z", lines: ["ng app/lib/__tests__/regex-lost-backslash.test.ts"] } }, "gate_tests_green");
  assert.equal(g.state, "bad"); assert.equal(g.stall, "main_failing");
  const stale = st({ ...green, gateTests: { ...green.gateTests!, sha: "b".repeat(40), mainAt: new Date(NOW - 2 * 3_600_000).toISOString() } }, "gate_tests_green");
  assert.equal(stale.state, "bad"); assert.equal(stale.stall, "owner_stalled");
});
// 2026-12-25 作業員W1（台帳 #1719・統括役 12/25 08:05「quality-chain-health の赤を流れの点検の行にする（3日続いたら台帳に1行・同じ題は1行）」）
t("#1719: 質の仕組みの朝の点検の赤が3晩続いたら流れの点検の赤（晩の数え・台帳の2行に分ける）", () => {
  const q = (ks: ChainRedKind[][]): QualityChainFact => ({ nights: ks.map((k, i) => ({ night: new Date(Date.parse("2026-12-24T00:00:00Z") - i * 86_400_000).toISOString().slice(0, 10), items: k.map((x) => ({ kind: x, text: `🔴 ${x} の赤` })) })), maxNights: 7 });
  const J = "quality_chain_jobs_3nights", L = "quality_chain_ledger_3nights";
  const j3 = q([["job"], ["back"], ["job", "ledger"], [], [], [], []]);
  assert.equal(st({ ...green, qualityChain: j3 }, J).state, "bad");
  assert.match(st({ ...green, qualityChain: j3 }, J).why, /^2026-12-24 の晩まで 3晩続いた赤 1: job の赤$/);
  assert.equal(st({ ...green, qualityChain: j3 }, L).state, "ok", "晩の数えの赤（書いていない・遡り）は台帳の行に数えない");
  const j2 = q([["job"], ["job"], [], ["job"], ["job"], ["job"], []]);
  assert.equal(st({ ...green, qualityChain: j2 }, J).state, "ok", "2晩までは緑・続きは新しい晩から数える（間が空けば数え直し）");
  assert.match(st({ ...green, qualityChain: j2 }, J).why, /（2晩目・3晩続いたら赤）/);
  const l3 = q([["ledger"], ["effect"], ["ledger"], [], [], [], []]);
  assert.equal(st({ ...green, qualityChain: l3 }, L).state, "bad");
  assert.equal(st({ ...green, qualityChain: l3 }, J).state, "ok");
  assert.match(st({ ...green, qualityChain: q(Array.from({ length: 7 }, () => ["back"] as ChainRedKind[])) }, J).why, /7晩以上続いた赤/);
  assert.equal(st({ ...green, qualityChain: undefined }, J).state, "unknown");
  assert.equal(st({ ...green, qualityChain: null }, L).state, "unknown", "読めない＝？（読めずに赤と取り違えない）");
  assert.equal(st({ ...green, qualityChain: { nights: [], maxNights: 7 } }, J).state, "unknown");
  assert.equal(st(green, J).state, "ok"); assert.equal(st(green, L).state, "ok");
  assert.equal(CHAIN_RED_NIGHTS, 3, "統括役の決め: 3晩続いたら");
  const rows = [J, L].map((id) => IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === id));
  assert.equal(rows[0]?.owner, "作業員W1"); assert.equal(rows[1]?.owner, "統括役");
  assert.equal(rows[0]?.ledgerItem, 1719, "晩の数えの赤は数えを晩に入れる作業 #1719 に結ぶ（開いている間は新しい行を作らない）");
  assert.equal(rows[1]?.ledgerItem, undefined, "台帳の赤は流れの点検の台帳の同期が1行作る（結ぶ行を持たない）");
  const titles = judgeFlow({ ...green, qualityChain: q([["job", "ledger"], ["job", "ledger"], ["job", "ledger"]]) }).filter((r) => r.id === J || r.id === L).map(flowLedgerTitle);
  assert.equal(new Set(titles).size, 2, "2行の台帳の題は別（同じ題は1行の決まりで、晩の数えと台帳の赤が1行に潰れない）");
  // 読み手: collectFlowFacts の返す物に入っている（読めない時は null）
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/const qualityChain = await qualityChainFacts\(sb, nowMs\)\.catch\(\(\) => null\)/.test(src) && /\n\s+qualityChain, \/\//.test(src), "collectFlowFacts の返す物に qualityChain が無い");
});
// 2026-12-25 作業員W1（#1701 ③・統括役 12/25 09:30）: 分野の今の決まりのまとめの古さ（赤の線は kbDigestVerdict の注）
t("#1701: まだ週のまとめに入っていない P0/P1 の一番古い行が8日を超えたら赤・分野の行が無い／作った日が無い＝赤・本数と横断の数では赤にしない・読めない＝？", () => {
  const K = "kb_digest_fresh";
  const g = green.kbDigest!;
  assert.equal(st(green, K).state, "ok");
  assert.match(st(green, K).why, /週のまとめに入っていない P0\/P1 5本（P0 0・横断 2）・一番古い \d\d\/\d\d（2\.0日）/);
  const stale = st({ ...green, kbDigest: { ...g, oldestPendingAt: new Date(NOW - 8.5 * 86_400_000).toISOString() } }, K);
  assert.equal(stale.state, "bad"); assert.match(stale.why, /8日を超えた＝月曜 04:40 の週の整理/);
  assert.equal(st({ ...green, kbDigest: { ...g, oldestPendingAt: new Date(NOW - 7.5 * 86_400_000).toISOString() } }, K).state, "ok", "8日までは緑（週1回の整理の間）");
  assert.equal(st({ ...green, kbDigest: { ...g, pending: 300, crossP1: 80 } }, K).state, "ok", "本数・横断の数では赤にしない");
  assert.equal(st({ ...green, kbDigest: { ...g, missingAreas: ["費用"] } }, K).state, "bad");
  assert.equal(st({ ...green, kbDigest: { ...g, badGeneratedAt: ["内覧"] } }, K).state, "bad");
  assert.equal(st({ ...green, kbDigest: null }, K).state, "unknown"); assert.equal(st({ ...green, kbDigest: undefined }, K).state, "unknown");
  assert.equal(KB_DIGEST_STALE_DAYS, 8, "週1回の整理＋1日の遅れ");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf(K), ids.indexOf("switch_effect_loop") + 1, "輪の効きの行の後・研究の型の行（配列の最後）の前");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === K)!;
  assert.equal(row.owner, "作業員W1"); assert.equal(row.ledgerItem, undefined, "赤は流れの点検の台帳の同期が1行作る（結ぶ行を持たない）");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/const kbDigest = await kbDigestFacts\(sb\)\.catch\(\(\) => null\)/.test(src) && /\n\s+kbDigest, \/\//.test(src), "collectFlowFacts の返す物に kbDigest が無い");
});
// 2026-12-25 作業員W1（#1701 の束の (4)・台帳 #1723・統括役 12/25 09:26）: 竹内さんの頼みの管理（赤の線は ownerRequestVerdict の注）
t("#1723: 持ち主が今いない竹内さんの頼み・問いのない答え待ちは1行から赤（数と例の id）・閉じた段は見ない・読めない＝？", () => {
  const K = "owner_request_managed";
  assert.equal(st(green, K).state, "ok", st(green, K).why);
  assert.match(st(green, K).why, /^持ち主なし 0・答え待ちは全部開いた問いを指す（開いた竹内さんの頼み 3行・答え待ち 2行・開いた問い 2/);
  const gone = st({ ...green, ownerRequest: ownerRequestFactOf([{ id: 21, stage: "testing", owner: "作業員D", next_step: null }, { id: 22, stage: "done", owner: "作業員D", next_step: null }], ["作業員W1"], []) }, K);
  assert.equal(gone.state, "bad"); assert.match(gone.why, /① 持ち主が今いない 1行（#21・持ち主: 作業員D 1）/);
  const noQ = st({ ...green, ownerRequest: ownerRequestFactOf([{ id: 31, stage: "waiting_owner", owner: "統括役", next_step: "#688 に合流" }], [], [{ id: "9c9c9c9c-0000-0000-0000-000000000000", source_ref: "#3100 の決め" }]) }, K);
  assert.equal(noQ.state, "bad"); assert.match(noQ.why, /② 答え待ち（waiting_owner）なのに開いた問いが指していない 1行（#31）/);
  assert.equal(st({ ...green, ownerRequest: null }, K).state, "unknown"); assert.equal(st({ ...green, ownerRequest: undefined }, K).state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf(K), ids.indexOf("kb_digest_fresh") + 1, "まとめの古さの行の後・研究の型の行（配列の最後）の前");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === K)!;
  assert.equal(row.owner, "統括役"); assert.equal(row.ledgerItem, 1723, "赤は台帳 #1723（竹内さんの頼みの振り直し）に結ぶ");
  assert.match(row.must, /直近48時間に work_log に出た人＋統括役/);
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/const ownerRequest = await ownerRequestFacts\(sb, nowMs\)\.catch\(\(\) => null\)/.test(src) && /\n\s+ownerRequest, \/\//.test(src), "collectFlowFacts の返す物に ownerRequest が無い");
});
// 2026-12-25 作業員W2（#1721・P0 当てはめの輪・KB 52a707ff）: 晩ごとの1行が古い・番が少ない・読めない答えが多い＝赤・まだ回っていない＝？・位置と結ぶ台帳・collectFlowFacts の読み
t("#1721: 当てはめの輪の晩ごとの1行（36時間より古い・30番未満・読めない答え2割超＝赤・まだ回っていない＝？）・頼みの管理の行の後・台帳 #1721 に結ぶ", () => {
  const K = "fit_loop_nightly";
  assert.equal(st(green, K).state, "ok", st(green, K).why);
  // 2026-12-25 W2（地図の版・統括役 12時台）: 1行の終わりに表の地図の版（欄の無い古い行は —）
  assert.match(st(green, K).why, /^2026-12-22 の晩 120番・240回 \$3\.1・返信の型の1つ目 P4 41%（P0 30%）・読めない答え 2・地図の版 —$/);
  const last = green.fitLoop!.last!;
  assert.match(st({ ...green, fitLoop: { last: { ...last, mapV: "m22fcdda4" }, runs: 1 } }, K).why, /・地図の版 m22fcdda4$/);
  const old = st({ ...green, fitLoop: { last: { ...last, at: new Date(NOW - 37 * 3_600_000).toISOString() }, runs: 1 } }, K);
  assert.equal(old.state, "bad"); assert.match(old.why, /当てはめの輪が 37時間 回っていない（線 36時間）/);
  assert.equal(st({ ...green, fitLoop: { last: { ...last, turns: 12 }, runs: 1 } }, K).state, "bad", "途中で止まった回");
  assert.equal(st({ ...green, fitLoop: { last: { ...last, parseFail: 60 }, runs: 1 } }, K).state, "bad", "読めない答え 60/240");
  assert.equal(st({ ...green, fitLoop: null }, K).state, "unknown"); assert.equal(st({ ...green, fitLoop: undefined }, K).state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf(K), ids.indexOf("owner_request_managed") + 1, "頼みの管理の行の後・研究の型の行（配列の最後）の前");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === K)!;
  assert.equal(row.owner, "作業員W2"); assert.equal(row.ledgerItem, 1721, "赤は台帳 #1721（当てはめの輪）に結ぶ"); assert.deepEqual(row.kb, ["52a707ff", "f5a47e76"]);
  assert.match(row.must, /36時間以内・数えた番が 30番以上・読めない答えが 20% 以下/);
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/\n\s+fitLoop: fitLoopFacts\(examCacheRoot\(\)\), \/\//.test(src), "collectFlowFacts の返す物に fitLoop が無い");
});
// 2026-12-25 作業員W2（台帳 #1754・統括役 12/25 23時台）: ③ todo のまま動いていない竹内さんの頼みも1行から赤（#1585 の形＝持ち主は今いる人・答え待ちでもない＝①②では緑だった）・線は must に
t("#1754: todo のまま P0/P1 は24時間・P2 以下は72時間を超えて動いていない竹内さんの頼みは①②が緑でも赤・追記の印で動いた扱い", () => {
  const K = "owner_request_managed";
  const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
  const row = { id: 1585, stage: "todo", owner: "作業員W2", next_step: "W2 の今の仕事の後: 突き合わせの台本", priority: 1, created_at: ago(34), updated_at: ago(33.5) };
  const stale = st({ ...green, ownerRequest: ownerRequestFactOf([row], ["作業員W2"], [], NOW) }, K);
  assert.equal(stale.state, "bad", stale.why);
  assert.match(stale.why, /^③ todo のまま動いていない 1行（.*#1585・P0\/P1 1・P2 以下 0・いちばん長い #1585 33時間）/, "①② は当たらず ③ だけ");
  // 統括役の追記の印（JST 12/23 10:30＝NOW の30分前）が付けば動いた扱い
  assert.equal(st({ ...green, ownerRequest: ownerRequestFactOf([{ ...row, next_step: `${row.next_step}\n[12/23 10:30 統括役] 順番を組み直した` }], ["作業員W2"], [], NOW) }, K).state, "ok");
  assert.equal(st({ ...green, ownerRequest: ownerRequestFactOf([{ ...row, priority: 2 }], ["作業員W2"], [], NOW) }, K).state, "ok", "P2 以下は72時間まで緑");
  const def = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === K)!;
  assert.match(def.must, /todo の行は作った時か最後の更新・追記から P0\/P1 は24時間・P2 以下は72時間の内に動く/);
  assert.match(def.next, /③ todo のまま止まった行/);
});
// 2026-12-25 作業員W1（#1701 (ii)・統括役 12/25 10:07）: 作業員の読み（workerFacts）は 1,000行で切れず・並び付きの頁読み・名は normalizeActor（偽の DB で）
async function workerReaderTest(): Promise<void> {
  const fake = (rows: Array<{ actor: string; created_at: string }>, o: { err?: boolean } = {}) => {
    const calls: Array<{ table: string; select?: string; gte?: [string, unknown]; not?: unknown[]; order?: string; range?: [number, number] }> = [];
    const sb = {
      from(table: string) {
        const c: (typeof calls)[number] = { table };
        calls.push(c);
        const q = {
          select: (s: string) => { c.select = s; return q; },
          gte: (k: string, v: unknown) => { c.gte = [k, v]; return q; },
          not: (...a: unknown[]) => { c.not = a; return q; },
          order: (k: string) => { c.order = k; return q; },
          range: async (a: number, b: number) => { c.range = [a, b]; return o.err ? { data: null, error: { message: "x" } } : { data: rows.slice(a, b + 1), error: null }; },
          limit: async () => ({ data: rows.slice(0, 1000), error: null }), // 前の書き方（.limit(5000)）は 1,000行で切れる（PostgREST の max-rows と同じ）
          eq: () => q,
        };
        return q;
      },
    };
    return { sb: sb as unknown as SupabaseClient, calls };
  };
  const at = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
  // 3日で 1,500行・作業員W2 の 1,200行の後に「W1」の 300行（前の1回読みでは落ちる所）
  const rows = [...Array.from({ length: 1200 }, (_, i) => ({ actor: "作業員W2", created_at: at(10 + i / 100) })), ...Array.from({ length: 300 }, (_, i) => ({ actor: "W1", created_at: at(2 + i / 100) }))];
  const ledger = [
    { id: 1, stage: "building", priority: 1, owner: "作業員W1", updatedAt: at(20), title: "作り物 1" },
    { id: 2, stage: "building", priority: 1, owner: "作業員W2", updatedAt: at(5), title: "作り物 2" },
  ];
  const f = fake(rows);
  const w = await workerFacts(f.sb, NOW, ledger);
  assert.deepEqual(w, [{ name: "作業員W1", building: 1, lastMoveAt: at(2) }, { name: "作業員W2", building: 1, lastMoveAt: at(5) }], "1,000行の後の「W1」も読み・台帳の「作業員W1」と同じ人");
  assert.deepEqual(f.calls.map((c) => c.range), [[0, 999], [1000, 1999]], "1,000行ずつの頁（2頁目で終わり）");
  assert.ok(f.calls.every((c) => c.table === "work_log" && c.select === "actor, created_at" && c.order === "id" && c.gte?.[0] === "created_at" && c.gte?.[1] === new Date(NOW - 3 * 86_400_000).toISOString() && JSON.stringify(c.not) === JSON.stringify(["actor", "is", null])), "並び（id）付き・3日・actor の無い行は読まない");
  assert.equal(await workerFacts(fake(rows, { err: true }).sb, NOW, ledger), null, "読めなければ null（？）");
  assert.equal(await workerFacts(fake(rows).sb, NOW, null), null, "台帳が読めなければ null");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8").replace(/\r\n/g, "\n");
  const body = src.slice(src.indexOf("export async function workerFacts"), src.indexOf("\n}\n", src.indexOf("export async function workerFacts")));
  assert.ok(!/\.limit\(/.test(body) && /fetchAllRowsResult\(/.test(body) && /\.order\("id"\)\.range\(from, to\)/.test(body), "workerFacts に1回読みの .limit が戻っていない・頁読み");
  assert.ok(/const workers = await workerFacts\(sb, nowMs, ledgerOpen\)/.test(src), "collectFlowFacts が workerFacts を読む");
  ok++;
}
// 2026-12-25 作業員W2（台帳 #473「自己改善の統括」の完了の条件: 芯の行が毎日入る事を流れの点検で確かめる）
t("芯の物差しの行: 読んでいない／読めない＝？・8日0行／今日も昨日も無い／半分より少ない／前の日の物差しが3つ欠けた＝赤・朝の前は昨日まで緑・1〜2の欠けは緑で理由に出す・台帳 #473", () => {
  const K = "core_rows_daily";
  assert.equal(st(green, K).state, "ok");
  assert.equal(st({ ...green, coreRows: undefined }, K).state, "unknown");
  assert.equal(st({ ...green, coreRows: null }, K).state, "unknown");
  // 12/14〜12/22 の形（朝の自己改善が走っていなかった）: 8日 0行
  const none = st({ ...green, coreRows: { days: coreDays("2026-12-23", [0, 0, 0, 0, 0, 0, 0, 0]), latestNames: null, prevNames: null } }, K);
  assert.equal(none.state, "bad"); assert.match(none.why, /8日 1行も無い/);
  const old = st({ ...green, coreRows: { days: coreDays("2026-12-23", [0, 0, 63, 60, 0, 0, 0, 0]), latestNames: null, prevNames: null } }, K);
  assert.equal(old.state, "bad", "一番新しい日が一昨日"); assert.match(old.why, /12-21（63行）＝今日も昨日も入っていない/);
  assert.equal(st({ ...green, coreRows: { days: coreDays("2026-12-23", [0, 63, 60, 0, 0, 0, 0, 0]), latestNames: ["core:a"], prevNames: ["core:a"] } }, K).state, "ok", "朝の前（今日まだ）で昨日まで");
  const few = st({ ...green, coreRows: { ...green.coreRows!, days: coreDays("2026-12-23", [20, 65, 63, 0, 0, 0, 0, 0]) } }, K);
  assert.equal(few.state, "bad"); assert.match(few.why, /行 20＝前の7日の多い日 65行の半分より少ない/);
  assert.equal(st({ ...green, coreRows: { ...green.coreRows!, days: coreDays("2026-12-23", [33, 65, 0, 0, 0, 0, 0, 0]) } }, K).state, "ok", "半分ちょうど以上は緑");
  assert.equal(st({ ...green, coreRows: { days: coreDays("2026-12-23", [63, 0, 0, 0, 0, 0, 0, 0]), latestNames: ["core:a"], prevNames: null } }, K).state, "ok", "止まりの後の1日目（前の7日が0行）は比べない");
  const names = ["core:a", "core:b", "core:c", "core:d"];
  const lost3 = st({ ...green, coreRows: { ...green.coreRows!, latestNames: ["core:d"], prevNames: names } }, K);
  assert.equal(lost3.state, "bad"); assert.match(lost3.why, /前の日の芯の物差しが 3つ無い（core:a・core:b・core:c）/);
  const lost2 = st({ ...green, coreRows: { ...green.coreRows!, latestNames: ["core:a", "core:b"], prevNames: names } }, K);
  assert.equal(lost2.state, "ok"); assert.match(lost2.why, /前の日から無くなった 2（core:c・core:d）/);
  assert.match(st({ ...green, coreRows: { ...green.coreRows!, latestNames: null } }, K).why, /名前は読めなかった/);
  assert.equal(st({ ...green, coreRows: { ...green.coreRows!, latestNames: [...names, "core:e"], prevNames: names } }, K).state, "ok", "増えただけは緑");
  // 12/25 の実物（12/19〜22 は 0・12/23 63・12/24 65・12/25 72）
  const real = coreRowsVerdict({ days: coreDays("2026-12-25", [72, 65, 63, 0, 0, 0, 0, 0]), latestNames: [...names, "core:e"], prevNames: names }, Date.parse("2026-12-25T03:00:00Z"));
  assert.equal(real.state, "ok"); assert.equal(real.why, "12-25 の芯の物差し 72行（前の7日の多い日 65行）");
  assert.equal(CORE_ROWS_LOST_LINE, 3);
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === K)!;
  assert.equal(row.ledgerItem, 473, "赤は台帳 #473 に結ぶ"); assert.ok(row.must.includes(`${CORE_ROWS_LOST_LINE}つ以上`));
});
async function coreRowReaderTest(): Promise<void> {
  const fake = (o: { counts: Record<string, number>; names?: Record<string, string[]>; err?: "count" | "names" }) => {
    const calls: Array<{ table: string; head: boolean; eq: Array<[string, unknown]>; like: Array<[string, unknown]>; limit: number | null }> = [];
    const sb = {
      from(table: string) {
        const c = { table, head: false, eq: [] as Array<[string, unknown]>, like: [] as Array<[string, unknown]>, limit: null as number | null };
        calls.push(c);
        const dayOf = () => String(c.eq.find(([k]) => k === "day")?.[1] ?? "");
        const q = {
          select: (_cols: string, opts?: { head?: boolean }) => { c.head = !!opts?.head; return q; },
          eq: (k: string, v: unknown) => { c.eq.push([k, v]); return q; },
          like: (k: string, v: unknown) => { c.like.push([k, v]); return q; },
          limit: async (n: number) => { c.limit = n; return o.err === "names" ? { data: null, error: { message: "x" } } : { data: (o.names?.[dayOf()] ?? []).map((metric) => ({ metric })), error: null }; },
          then: (res: (v: unknown) => unknown) => res(o.err === "count" ? { count: null, error: { message: "x" } } : { count: o.counts[dayOf()] ?? 0, error: null }),
        };
        return q;
      },
    };
    return { sb: sb as unknown as SupabaseClient, calls };
  };
  const at = Date.parse("2026-12-25T03:00:00Z"); // JST 12/25 12:00
  const f = fake({ counts: { "2026-12-25": 72, "2026-12-24": 65, "2026-12-23": 63 }, names: { "2026-12-25": ["core:b", "core:a", "core:a"], "2026-12-24": ["core:a"] } });
  const got = await coreRowFacts(f.sb, at);
  assert.deepEqual(got, { days: coreDays("2026-12-25", [72, 65, 63, 0, 0, 0, 0, 0]), latestNames: ["core:a", "core:b"], prevNames: ["core:a"] });
  const heads = f.calls.filter((c) => c.head);
  assert.equal(heads.length, 8, "JST の今日から8日の頭の数");
  assert.ok(f.calls.every((c) => c.table === "quality_daily" && c.like.length === 1 && c.like[0][0] === "metric" && c.like[0][1] === "core:%"), "core: の物差しだけを読む");
  assert.deepEqual(f.calls.filter((c) => !c.head).map((c) => [c.eq, c.limit]), [[[["day", "2026-12-25"]], 500], [[["day", "2026-12-24"]], 500]], "名前は行のある新しい2日だけ・上限つき");
  assert.equal(await coreRowFacts(fake({ counts: {}, err: "count" }).sb, at), null, "頭の数が読めなければ null");
  assert.deepEqual(await coreRowFacts(fake({ counts: { "2026-12-25": 72 }, err: "names" }).sb, at), { days: coreDays("2026-12-25", [72, 0, 0, 0, 0, 0, 0, 0]), latestNames: null, prevNames: null }, "名前が読めなければ名前だけ null");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(/const coreRows = await coreRowFacts\(sb, nowMs\)/.test(src) && /\n\s+coreRows, \/\//.test(src), "collectFlowFacts の返す物に coreRows が無い");
  ok++;
}
// 2026-12-26 作業員W2（#1764 ②・統括役 12/26 0時台の頼み 2「落ちたら流れの点検で赤」）: 近い過去の番の表のバックデータの毎朝の点検の行
t("バックデータの行: 集めていない／読めない＝？・行が無い／2日前／埋まり 95% より下／番の割合が5点落ちた／表の後の番／結末の食い違い 5% 超＝赤・12/26 の実物の形は緑・台帳 #1764・並びは晩の実費の行の後で研究の型の行の前", () => {
  const K = "backdata_turns";
  const bd = green.backdata!;
  assert.equal(st(green, K).state, "ok");
  assert.equal(st(green, K).why, "2026-12-23: 表の行 1226・埋まり 100%・竹内さんの番のうち表にある 56%・AIX の番のピッカー 95.1%");
  // 12/26 03時台 W2（#1736 の見張り）: ピッカーにつながらない番が 5% 超（鎖が止まった）・鍵の割合が5点落ちた（押した記録に値が残らない）＝赤
  const pkStale = st({ ...green, backdata: { ...bd, latest: bd.latest.map((r) => (r.metric === "backdata:aix_pickers:keyed" ? { ...r, value: 88.4, n: 421, detail: { unjoined: 36 } } : r)) } }, K);
  assert.equal(pkStale.state, "bad"); assert.match(pkStale.why, /つながらない番 36\/421/);
  const pkDrop = st({ ...green, backdata: { ...bd, latest: bd.latest.map((r) => (r.metric === "backdata:aix_pickers:keyed" ? { ...r, value: 90 } : r)) } }, K);
  assert.equal(pkDrop.state, "bad"); assert.match(pkDrop.why, /90%（前の7日の高い時 95\.1% から 5点以上下がった/);
  assert.equal(st({ ...green, backdata: { ...bd, latest: bd.latest.map((r) => (r.metric === "backdata:aix_pickers:keyed" ? { ...r, value: 90.2 } : r)) } }, K).state, "ok", "鍵の割合の下がりが5点より少なければ緑");
  assert.equal(st({ ...green, backdata: undefined }, K).state, "unknown");
  assert.equal(st({ ...green, backdata: null }, K).state, "unknown");
  const none = st({ ...green, backdata: { ...bd, latest: [], prev: [] } }, K);
  assert.equal(none.state, "bad"); assert.match(none.why, /1行も無い/);
  const old = st({ ...green, backdata: { ...bd, latest: bd.latest.map((r) => ({ ...r, day: "2026-12-20" })) } }, K);
  assert.equal(old.state, "bad"); assert.match(old.why, /2026-12-20（3日前/);
  // 2026-12-28 作業員W2（#1960・統括役 12/28「線を1日に」）: 朝の鎖（BACKDATA_DAILY_MORNING_STEP）が毎朝書く＝1日前（朝の鎖の前の 0〜4時の点検）は緑・2日前は赤。
  //   前は 2日前まで緑＝どの鎖にも書き手が無かった 12/27・12/28 の朝を、12/26 に手で書いた数で緑のままにした
  assert.equal(st({ ...green, backdata: { ...bd, latest: bd.latest.map((r) => ({ ...r, day: "2026-12-22" })) } }, K).state, "ok", "1日前は緑（朝の鎖の前の点検）");
  const lag2 = st({ ...green, backdata: { ...bd, latest: bd.latest.map((r) => ({ ...r, day: "2026-12-21" })) } }, K);
  assert.equal(lag2.state, "bad", "2日前は赤（12/28 の朝の形）"); assert.match(lag2.why, /2026-12-21（2日前・点検が止まった/);
  const low = st({ ...green, backdata: { ...bd, latest: bd.latest.map((r) => (r.metric === "backdata:filled" ? { ...r, value: 94 } : r)) } }, K);
  assert.equal(low.state, "bad"); assert.match(low.why, /埋まりが 94%/);
  const drop = st({ ...green, backdata: { ...bd, prev: [{ day: "2026-12-20", metric: "backdata:coverage", value: 61 }] } }, K);
  assert.equal(drop.state, "bad"); assert.match(drop.why, /61% から 5点以上/);
  assert.equal(st({ ...green, backdata: { ...bd, prev: [{ day: "2026-12-20", metric: "backdata:coverage", value: 60.9 }] } }, K).state, "ok", "5点より少ない下がりは緑");
  const after = st({ ...green, backdata: { ...bd, latest: bd.latest.map((r) => (r.metric === "backdata:missing_turns" ? { ...r, detail: { ...r.detail, after: 3 } } : r)) } }, K);
  assert.equal(after.state, "bad"); assert.match(after.why, /表に無い番 3/);
  const drift = st({ ...green, backdata: { ...bd, latest: bd.latest.map((r) => (r.metric === "backdata:mismatch:outcome_drift" ? { ...r, value: 62 } : r)) } }, K);
  assert.equal(drift.state, "bad"); assert.match(drift.why, /62\/1226/);
  assert.equal(st({ ...green, backdata: { ...bd, latest: bd.latest.map((r) => (r.metric === "backdata:mismatch:outcome_drift" ? { ...r, value: 61 } : r)) } }, K).state, "ok", "5% 以下は緑");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf(K), ids.indexOf("exam_night_cost_cap") + 1, "晩の試験の実費の行の後・研究の型の行（配列の最後）の前");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === K)!;
  assert.equal(row.owner, "作業員W2"); assert.equal(row.ledgerItem, 1764, "赤は台帳 #1764 に結ぶ"); assert.deepEqual(row.kb, ["4c9a9e9a", "8a553342"]);
});
// 2026-12-26 統括役（#1767 ②・柱8・KB 5b0ed51c）: 竹内さんの決めに台帳の行が無い物を赤に（数え方の試験は decision-ledger-row.test.ts）
t("#1767 ②: 行の無い決めが12時間を超えて1本でもあれば赤（id と題）・12時間以内はまだ緑・読めない＝？・バックデータの行の後・台帳 #1767 に結ぶ・check-improve-flow が集める", () => {
  const K = "decision_ledger_row";
  assert.equal(st(green, K).state, "ok", st(green, K).why);
  assert.match(st(green, K).why, /^行の無い決めは無い／直近3日の決め 3本（行あり 2・札「決まりだけ」1・作って12時間以内でまだ行の無い 0）/);
  const red = st({ ...green, decisionLedger: { windowDays: 3, graceHours: 12, decisions: 4, ruleOnly: 1, linked: 2, fresh: [], noTask: [{ id8: "5b0ed51c", title: "【決定】決めたその日に台帳の行と最上位へ", at: new Date(NOW - 20 * 3_600_000).toISOString(), priority: 1 }] } }, K);
  assert.equal(red.state, "bad"); assert.match(red.why, /^台帳の行が無い竹内さんの決め 1本（作って12時間を超えた・5b0ed51c 【決定】決めたその日に台帳の行と最上位へ）/);
  const freshOnly = st({ ...green, decisionLedger: { windowDays: 3, graceHours: 12, decisions: 1, ruleOnly: 0, linked: 0, fresh: [{ id8: "abcd1234", title: "【決定】今朝の決め", at: new Date(NOW - 2 * 3_600_000).toISOString(), priority: 1 }], noTask: [] } }, K);
  assert.equal(freshOnly.state, "ok", "作って12時間以内の決めはまだ赤にしない（その日のうちに行にする間）");
  assert.equal(st({ ...green, decisionLedger: null }, K).state, "unknown"); assert.equal(st({ ...green, decisionLedger: undefined }, K).state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf(K), ids.indexOf("backdata_turns") + 1, "バックデータの行の後・研究の型の行（配列の最後）の前");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === K)!;
  assert.equal(row.owner, "統括役"); assert.equal(row.ledgerItem, 1767, "赤は台帳 #1767（決め → やること → 着手 の連携）に結ぶ"); assert.deepEqual(row.kb, ["5b0ed51c", "9e0ef8e5"]);
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/const decisionLedger = await decisionLedgerFacts\(sb, nowMs\)\.catch\(\(\) => null\)/.test(src) && /\n\s+decisionLedger, \/\//.test(src), "collectFlowFacts の返す物に decisionLedger が無い");
});
// 2026-12-26 作業員W2（#1764 ②）: バックデータの行の読み（quality_daily backdata:*・scope all・JST の今日から9日・新しい順・上限つき）
async function backdataReaderTest(): Promise<void> {
  type Row = { day: string; metric: string; value: number | null; n: number | null; detail?: Record<string, unknown> | null };
  const fake = (o: { rows?: Row[]; err?: boolean }) => {
    const calls: Array<{ table: string; cols: string; like: Array<[string, unknown]>; eq: Array<[string, unknown]>; gte: Array<[string, unknown]>; order: Array<[string, unknown]>; limit: number | null; range: Array<[number, number]> }> = [];
    const sb = {
      from(table: string) {
        const c = { table, cols: "", like: [] as Array<[string, unknown]>, eq: [] as Array<[string, unknown]>, gte: [] as Array<[string, unknown]>, order: [] as Array<[string, unknown]>, limit: null as number | null, range: [] as Array<[number, number]> };
        calls.push(c);
        const res = (a: number, b: number) => (o.err ? { data: null, error: { message: "x" } } : { data: (o.rows ?? []).slice(a, b + 1), error: null });
        const q = {
          select: (cols: string) => { c.cols = cols; return q; },
          like: (k: string, v: unknown) => { c.like.push([k, v]); return q; },
          eq: (k: string, v: unknown) => { c.eq.push([k, v]); return q; },
          gte: (k: string, v: unknown) => { c.gte.push([k, v]); return q; },
          order: (k: string, v: unknown) => { c.order.push([k, v]); return q; },
          limit: async (n: number) => { c.limit = n; return res(0, n - 1); },
          // 2026-12-26 統括役: backdataFacts は .limit(1000)（1回で黙って切れる）から頁の読み（.order("id").range）に直した
          range: async (a: number, b: number) => { c.range.push([a, b]); return res(a, b); },
        };
        return q;
      },
    };
    return { sb: sb as unknown as SupabaseClient, calls };
  };
  const at = Date.parse("2026-12-25T22:00:00Z"); // JST 12/26 07:00
  const rows: Row[] = [
    { day: "2026-12-26", metric: "backdata:rows", value: 1226, n: 1226, detail: null },
    { day: "2026-12-26", metric: "backdata:coverage", value: 56, n: 2179, detail: { before: 426 } },
    { day: "2026-12-25", metric: "backdata:coverage", value: 55, n: 2170, detail: null },
    { day: "2026-12-18", metric: "backdata:coverage", value: 70, n: 2000, detail: null },
  ];
  const f = fake({ rows });
  const got = await backdataFacts(f.sb, at);
  assert.equal(got?.today, "2026-12-26");
  assert.deepEqual(got?.latest.map((r) => [r.day, r.metric, r.value, r.n]), [["2026-12-26", "backdata:rows", 1226, 1226], ["2026-12-26", "backdata:coverage", 56, 2179]], "一番新しい日の行だけ");
  assert.deepEqual(got?.prev, [{ day: "2026-12-25", metric: "backdata:coverage", value: 55 }], "前の7日（12/19〜12/25）の行だけ・8日前は入れない");
  assert.equal(f.calls.length, 1);
  const c = f.calls[0];
  assert.equal(c.table, "quality_daily"); assert.deepEqual(c.like, [["metric", "backdata:%"]]); assert.deepEqual(c.eq, [["scope", "all"]]); assert.deepEqual(c.gte, [["day", "2026-12-17"]]);
  assert.equal(c.limit, null, "1回で切れる .limit は使わない"); assert.deepEqual(c.range, [[0, 999]], "1000行ずつの頁（行が足りなければ1頁で終わる）");
  assert.deepEqual(c.order, [["day", { ascending: false }], ["id", undefined]], "新しい順（先頭が一番新しい日）・頁の並びは id で固める");
  assert.equal(await backdataFacts(fake({ err: true }).sb, at), null, "読めなければ null（？）");
  assert.deepEqual(await backdataFacts(fake({ rows: [] }).sb, at), { today: "2026-12-26", latest: [], prev: [] }, "行が無ければ空（赤＝1行も無い）");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(/const backdata = await backdataFacts\(sb, nowMs\)/.test(src) && /\n\s+backdata, \/\//.test(src), "collectFlowFacts の返す物に backdata が無い");
  ok++;
}
// 2026-12-26 作業員W1（#1786 ⑤・統括役 12/26 の OK ②）: 試験の輪が閉じているか（計画の flow をそのまま読む・書く側の形と同じか・古い・赤・台帳を読めない回）
t("#1786 ⑤: 試験の輪の計画が新しく点検が緑なら緑・無い／古い／点検が赤は赤・台帳を読めない回は ？・書く側の形をそのまま読める・決めの行の後・台帳 #1786", () => {
  const K = "exam_loop_closed";
  assert.equal(st(green, K).state, "ok", st(green, K).why);
  assert.match(st(green, K).why, /^試験の輪: 見つけた型は全部柱へ・済みの行は全部反映まで出た｜試験の輪（#1786）/);
  assert.equal(st({ ...green, examLoop: undefined }, K).state, "unknown");
  assert.equal(st({ ...green, examLoop: null }, K).state, "bad", "計画が無い＝晩の鎖で流れていない");
  const old = st({ ...green, examLoop: { ...green.examLoop!, at: new Date(NOW - (EXAM_LOOP_STALE_HOURS + 1) * 3_600_000).toISOString() } }, K);
  assert.equal(old.state, "bad"); assert.match(old.why, /^計画が古い（/);
  const red = st({ ...green, examLoop: { ...green.examLoop!, ok: false, line: "試験の輪: 柱へ入らない 2・反映が出ないのに済み 1" } }, K);
  assert.equal(red.state, "bad"); assert.match(red.why, /^試験の輪: 柱へ入らない 2・反映が出ないのに済み 1｜/);
  assert.equal(st({ ...green, examLoop: { ...green.examLoop!, ledgerRead: false } }, K).state, "unknown", "台帳を読めない回は済みの関所を確かめられない");
  assert.equal(st({ ...green, examLoop: { ...green.examLoop!, ok: false, ledgerRead: false } }, K).state, "bad", "台帳を読めなくても柱へ入らない型は赤");
  // 書く側の形をそのまま読める（数え方の正本は scripts/lib/exam-fix-loop.ts・形がずれたら止める）
  const m0 = loopMetrics([], [], []);
  const plan = { at: new Date(NOW - 3_600_000).toISOString(), ledgerRead: true, flow: loopFlowCheck(m0), morning: loopMorningLine(m0, {}) };
  const f = examLoopFactOf(plan);
  assert.ok(f && f.ok && f.morning.startsWith("試験の輪（#1786）"), "計画の flow と朝の1行（頭の - を外す）");
  const m1 = loopMetrics([], [{ source: "exam_miss", why: "x", n: 1, ids: ["q1"] }], []);
  assert.equal(examLoopFactOf({ ...plan, flow: loopFlowCheck(m1) })?.ok, false, "4つに入らない外れがあれば計画の点検が赤");
  // 悪い入力
  assert.equal(examLoopFactOf({ ...plan, at: "" }), null, "時刻が無い");
  assert.equal(examLoopFactOf({ ...plan, flow: { ...plan.flow, key: "other" } }), null, "点検の鍵が違う");
  assert.equal(examLoopFactOf({ ...plan, flow: { key: "exam_loop_closed", ok: "yes" } }), null, "ok が真偽でない");
  assert.equal(examLoopFactOf("x"), null);
  assert.equal(examLoopFactOf({ ...plan, ledgerRead: undefined })?.ledgerRead, null);
  // 並び・持ち主・台帳・集め口
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf(K), ids.indexOf("decision_ledger_row") + 1, "決めの行の後・研究の型の行（配列の最後）の前");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === K)!;
  assert.equal(row.owner, "作業員W1"); assert.equal(row.ledgerItem, 1786, "赤は台帳 #1786 に結ぶ（新しい行を作らない）"); assert.deepEqual(row.kb, ["75e7121d", "9e0ef8e5"]);
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(/\n\s+examLoop: examLoopFacts\(\), \/\//.test(src), "collectFlowFacts の返す物に examLoop が無い");
  // 置き場の読み（一時の置き場・本物の exam-cache は読まない）
  const dir = mkdtempSync(join(tmpdir(), "efl-"));
  try {
    assert.equal(examLoopFacts(dir), null, "計画が無ければ null");
    writeFileSync(join(dir, "latest.json"), JSON.stringify(plan));
    assert.equal(examLoopFacts(dir)?.ok, true);
    writeFileSync(join(dir, "latest.json"), "{");
    assert.equal(examLoopFacts(dir), null, "読めない形は null");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
// 2026-12-26 作業員W2（#1834 ③・竹内さん「時間切れのままそのまま OK にしてるんか」・KB 194847ce）: ブレインの道の時計の時間切れが線（10%）を超えたら赤＝台帳に自動で priority 0 の1行
//   判定の細かい試験は app/lib/__tests__/brain-clocks.test.ts。ここは流れの点検の行としての形（緑・赤・？・並び・台帳・集め口）
t("#1834 ③: 時計の物差しがどれも線以下なら緑・12/25 の本番の数（近い番の意見 88.9%・期日の約束 11.1%）は赤・in_time 0 は赤・物差しが止まると赤・集めていない／読めない＝？・試験の輪の行の後・台帳は自動の新しい行", () => {
  const K = "brain_clock_timeout";
  const g = st(green, K);
  assert.equal(g.state, "ok", g.why);
  assert.match(g.why, new RegExp(`^物差しのある時計 4 がどれも ${CLOCK_RED_PCT}% 以下（近い番の意見（竹内さんの似た番の RAG） 5%・駅の想定の表の読み（[^＝]*） 2%・期日を過ぎた約束の読み（入口の統括） 3%・材料を組み終えた時に入口の答えがあったか（待たない 0秒） 5%）・物差しの無い時計 ${brainClockHoles().length}（`));
  // 12/29 W1（#1964 ①）: スイッチが本番で効く前（gateLive false・行なし）は数えない＝ほかの3本が線以下なら緑・効いているのに行が無いと赤
  const offRows = green.brainClocks!.rows.filter((r) => r.metric !== "brain:material_timeout:station_expect");
  const gOff = st({ ...green, brainClocks: { ...green.brainClocks!, rows: offRows, gateLive: { STATION_EXPECT_LINE: false } } }, K);
  assert.equal(gOff.state, "ok", gOff.why); assert.match(gOff.why, /^物差しのある時計 3 がどれも 10% 以下（/); assert.match(gOff.why, /・スイッチが効く前で数えない物差し 1（駅の想定の表の読み（[^＝]*）＝STATION_EXPECT_LINE）・物差しの無い時計 /);
  const gNone = st({ ...green, brainClocks: { ...green.brainClocks!, rows: offRows, gateLive: { STATION_EXPECT_LINE: true } } }, K);
  assert.equal(gNone.state, "bad"); assert.match(gNone.why, /^物差しが止まった・無い 1: 駅の想定の表の読み（[^＝]*）（brain:material_timeout:station_expect・最後 なし）/);
  // 12/25 の本番の数（quality_daily 12/25: near_opinion 88.9%・overdue 11.1%・n27）＝今まで物差しがあったのに赤にも台帳にもならなかった形
  const prod = st({ ...green, brainClocks: { today: "2026-12-23", rows: [
    { day: "2026-12-22", metric: "brain:material_timeout:near_opinion", value: 88.9, n: 27 },
    { day: "2026-12-22", metric: "brain:material_timeout:overdue", value: 11.1, n: 27 },
    { day: "2026-12-23", metric: "core:intake_reach:in_time", value: 100, n: 24 },
  ] } }, K);
  assert.equal(prod.state, "bad");
  assert.match(prod.why, /^時間切れ 10% 超え 2: 近い番の意見（竹内さんの似た番の RAG） 88\.9%（27番・2026-12-22）／期日を過ぎた約束の読み（入口の統括） 11\.1%（27番・2026-12-22）・スイッチが効く前で数えない物差し 1（駅の想定の表の読み（[^＝]*）＝STATION_EXPECT_LINE）・物差しの無い時計 /);
  // 12/26 の数え直し（111cb4e3c・in_time を itm の ready で）: 間に合い 0% ＝時間切れ 100%
  const itm = st({ ...green, brainClocks: { ...green.brainClocks!, rows: green.brainClocks!.rows.map((r) => (r.metric === "core:intake_reach:in_time" ? { ...r, value: 0, n: 211 } : r)) } }, K);
  assert.equal(itm.state, "bad"); assert.match(itm.why, /^時間切れ 10% 超え 1: 材料を組み終えた時に入口の答えがあったか（待たない 0秒） 100%（211番・2026-12-23）/);
  // 線ちょうどは緑・越えたら赤
  const at10 = (v: number) => st({ ...green, brainClocks: { ...green.brainClocks!, rows: green.brainClocks!.rows.map((r) => (r.metric === "brain:material_timeout:overdue" ? { ...r, value: v } : r)) } }, K).state;
  assert.equal(at10(CLOCK_RED_PCT), "ok"); assert.equal(at10(CLOCK_RED_PCT + 0.1), "bad");
  // 物差しが止まった（一番新しい日が線より古い）＝赤（見張りの 0 を信じない KB 9e0ef8e5）
  const oldDay = new Date(Date.parse("2026-12-23T00:00:00Z") - (CLOCK_METER_STALE_DAYS + 1) * 86_400_000).toISOString().slice(0, 10);
  const stale = st({ ...green, brainClocks: { ...green.brainClocks!, rows: green.brainClocks!.rows.map((r) => ({ ...r, day: oldDay })) } }, K);
  assert.equal(stale.state, "bad"); assert.match(stale.why, /^物差しが止まった・無い 4: /, "効いている gate の物差しも止まれば赤");
  assert.equal(st({ ...green, brainClocks: { today: "2026-12-23", rows: [] } }, K).state, "bad", "行が1本も無い＝物差しが流れていない＝赤");
  assert.equal(st({ ...green, brainClocks: undefined }, K).state, "unknown");
  assert.equal(st({ ...green, brainClocks: null }, K).state, "unknown");
  assert.equal(clockTimeoutVerdict(green.brainClocks).state, "ok", "流れの点検の判定は正本の関数そのまま");
  // 並び・持ち主・台帳・決まりの文
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf(K), ids.indexOf("exam_loop_closed") + 1, "試験の輪の行の後・研究の型の行（配列の最後）の前");
  const researchIdx = ids.findIndex((id) => RESEARCH_CHECKS.some((c) => researchFlowId(c) === id));
  assert.ok(researchIdx < 0 || ids.indexOf(K) < researchIdx, "研究の型の行より前");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === K)!;
  assert.equal(row.owner, "作業員W2"); assert.equal(row.ledgerItem, undefined, "赤は自動で台帳に新しい priority 0 の1行（今ある行に結ばない）"); assert.deepEqual(row.kb, ["194847ce", "9e0ef8e5"]);
  for (const m of brainClockMetrics()) assert.ok(row.must.includes(m), `決まりの文に物差しの名 ${m}`);
  assert.equal(flowLedgerTitle(prod), "改善の流れの詰まり: ブレインの道の時計（材料・入口の待ち）の時間切れが線以下で、物差しが毎朝流れている", "台帳の題は毎朝同じ（数で変わらない）");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(/const brainClocks = await brainClockFacts\(sb, nowMs\)\.catch\(\(\) => null\)/.test(src) && /\n\s+brainClocks, \/\//.test(src), "collectFlowFacts の返す物に brainClocks が無い");
});
// 2026-12-26 作業員W2（#1835 ③・KB 2c377b1d）: 竹内さんとの一致の窓が細る前に、替わりの全部の記録の物差しが流れているか。判定の細かい試験は owner-window-ahead.test.ts。ここは流れの点検の行としての形
t("#1835 ③: 替わりの物差しがそろえば緑・12/26 の本番（窓は主の日 2027-01-07 に切れる・夜の回はまだ0回）は赤・集めていない／読めない＝？・時計の行の後・赤は台帳 #1835 に結ぶ", () => {
  const K = "owner_window_ahead";
  const g = st(green, K);
  assert.equal(g.state, "ok", g.why);
  assert.match(g.why, /替わりの全部の記録の物差し: 文 61\.3%（150番）・解いた番 240・最後の晩 2026-12-22/);
  // 12/26 の本番（quality_daily reply_match・takeuchi の日ごとの n・12/21 から竹内さんの番0）と、夜の回がまだ一度も回っていない形
  const prodDaily = ([["2026-12-20", 5], ["2026-12-19", 7], ["2026-12-17", 4], ["2026-12-16", 1], ["2026-12-12", 2], ["2026-12-11", 1], ["2026-12-10", 13], ["2026-12-09", 1], ["2026-12-08", 2],
    ["2026-12-07", 4], ["2026-12-06", 2], ["2026-12-05", 1], ["2026-12-04", 1], ["2026-12-02", 1], ["2026-12-01", 2], ["2026-11-29", 4]] as Array<[string, number]>).map(([day, n]) => ({ day, n }));
  const prodNow = Date.parse("2026-12-26T08:50:00Z");
  const prod: OwnerWindowFact = { today: "2026-12-26", daily: prodDaily, w28: { day: "2026-12-25", value: 72.5, n: 51 }, solve: null };
  const r = st({ ...green, nowMs: prodNow, ownerWindow: prod }, K);
  assert.equal(r.state, "bad");
  assert.match(r.why, /主の日 2026-12-25 51番.*主の日 2027-01-07 に 20番＝30番を切る（あと12日）｜替わりの全部の記録の物差し: 夜の回（#1835 ①）がまだ一度も回っていない/);
  assert.equal(r.ledgerItem, 1835, "赤は台帳 #1835 に結ぶ（開いている間は新しい行を作らない）");
  assert.equal(ownerWindowAheadVerdict(prod, prodNow).state, "bad", "流れの点検の判定は正本の関数そのまま");
  assert.equal(st({ ...green, ownerWindow: undefined }, K).state, "unknown");
  assert.equal(st({ ...green, ownerWindow: null }, K).state, "unknown");
  assert.equal(st({ ...green, ownerWindow: { ...green.ownerWindow!, daily: null } }, K).state, "unknown");
  // 並び・持ち主・台帳・決まりの文
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((x) => x.id);
  assert.equal(ids.indexOf(K), ids.indexOf("brain_clock_timeout") + 1, "時計の行の後・研究の型の行（配列の最後）の前");
  const researchIdx = ids.findIndex((id) => RESEARCH_CHECKS.some((c) => researchFlowId(c) === id));
  assert.ok(researchIdx < 0 || ids.indexOf(K) < researchIdx, "研究の型の行より前");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === K)!;
  assert.equal(row.owner, "作業員W2"); assert.equal(row.ledgerItem, 1835); assert.deepEqual(row.kb, ["2c377b1d", "9e0ef8e5"]);
  assert.ok(row.must.includes(`${WINDOW_AHEAD_DAYS}日以内`) && row.must.includes("brain_clock_timeout"), "決まりの文に見込みの線と時間切れの行の名");
  assert.equal(flowLedgerTitle(r), "改善の流れの詰まり: 竹内さんとの一致の物差しが窓の細りで止まる前に、全部の記録の物差しが毎晩流れている", "台帳の題は毎朝同じ（数で変わらない）");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(/const ownerWindow = await ownerWindowFacts\(sb, nowMs\)\.catch\(\(\) => null\)/.test(src) && /\n\s+ownerWindow, \/\//.test(src), "collectFlowFacts の返す物に ownerWindow が無い");
});
// 2026-12-26 作業員W2（#1887・柱1）: 問題集の欄（試す決め・作戦の欄・考え）が毎晩の写しで届いているか。判定の細かい試験は problem-field-reach.test.ts
t("#1887: 写した後に全部届けば緑・足りない欄・止まり＝赤・まだ数えていない＝？・窓の見込みの行の後・赤は台帳 #1887", () => {
  const K = "problem_fields_reach";
  const g = st(green, K);
  assert.equal(g.state, "ok", g.why);
  assert.match(g.why, /試す決め 118\/118・作戦 420\/420/);
  const gap = st({ ...green, problemFields: { ...green.problemFields!, file: { ...green.problemFields!.file!, after: pfCounts(111) } } }, K);
  assert.equal(gap.state, "bad"); assert.match(gap.why, /写した後も届いていない欄: 試す決め 7\/118/);
  assert.equal(gap.ledgerItem, 1887, "赤は台帳 #1887 に結ぶ");
  assert.equal(st({ ...green, problemFields: { ...green.problemFields!, file: { ...green.problemFields!.file!, builtAt: "2026-12-20T20:00:00.000Z" } } }, K).state, "bad", "50時間より前＝止まり");
  assert.equal(st({ ...green, problemFields: null }, K).state, "unknown");
  assert.equal(st({ ...green, problemFields: undefined }, K).state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((x) => x.id);
  assert.equal(ids.indexOf(K), ids.indexOf("owner_window_ahead") + 1, "窓の見込みの行の後・研究の型の行（配列の最後）の前");
  const researchIdx = ids.findIndex((id) => RESEARCH_CHECKS.some((c) => researchFlowId(c) === id));
  assert.ok(researchIdx < 0 || ids.indexOf(K) < researchIdx, "研究の型の行より前");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === K)!;
  assert.equal(row.owner, "作業員W2"); assert.deepEqual(row.kb, ["70417c22", "9e0ef8e5"]);
});
// 2026-12-27 作業員W2（#1698 頼み5）: 前の晩の組の試験で片方の脚だけ鍵が要る読みが欠けた問題（判定と読みの細かい試験は exam-matmiss-legs.test.ts）
t("#1698 頼み5: 片方の脚だけ欠けた問題 0＝緑・最初の脚だけ欠けた＝赤（台帳 #1698・止まりの型は出せていない）・読めない／読んでいない＝？・全部の記録の物差しの行の後", () => {
  const K = "exam_matmiss_one_leg";
  const g = st(green, K);
  assert.equal(g.state, "ok", g.why);
  assert.match(g.why, /^12\/22 の晩（途中・JST 12時まで増える）: 片方の脚だけ欠けた問題 0・脚 2本（依頼 2）・欠けた脚 0/, "NOW は JST 12/23 11:00＝晩の鍵の切れ目（12時）の前");
  const leg = (label: string, miss: Record<string, number>) => ({ night: "2026-12-22", label, job: label.replace(/-m$/, ""), snapDay: "2026-12-22", ranIds: ["q1", "q2"], miss, missNames: {} });
  const b = st({ ...green, matMissLegs: { nights: ["2026-12-22"], legs: [leg("rt-main-1222-m", { q1: 2 }), leg("rt-on-1222-m", {})] } }, K);
  assert.equal(b.state, "bad");
  assert.match(b.why, /片方の脚だけ欠けた問題 1（線 0・q1（欠け rt-main-1222-m／あり rt-on-1222-m・写し 12\/22））＝先に流れた脚だけ材料が無い/);
  assert.equal(b.ledgerItem, 1698, "赤は台帳 #1698 に結ぶ");
  assert.equal(stallTypeOf({ id: b.id, state: b.state, why: b.why }), "not_shipped", "作った下ごしらえが先に流れた脚に届いていない");
  // 前の晩の行が無い＝？（係の版が古い・写しを使う試験が無かった）・読めない＝？・読んでいない＝？
  const none = st({ ...green, matMissLegs: { nights: ["2026-12-20"], legs: [{ ...leg("x-m", { q1: 1 }), night: "2026-12-20" }] } }, K);
  assert.equal(none.state, "unknown"); assert.match(none.why, /行のある一番新しい晩 12\/20/);
  assert.equal(st({ ...green, matMissLegs: null }, K).state, "unknown");
  assert.equal(st({ ...green, matMissLegs: undefined }, K).state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((x) => x.id);
  assert.equal(ids.indexOf(K), ids.indexOf("exam_from_all_records") + 1, "全部の記録の物差しの行の後");
  const researchIdx = ids.findIndex((id) => RESEARCH_CHECKS.some((c) => researchFlowId(c) === id));
  assert.ok(researchIdx < 0 || ids.indexOf(K) < researchIdx, "研究の型の行より前");
  assert.equal(ids.filter((id) => id === K).length, 1);
  const row = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === K)!;
  assert.equal(row.owner, "作業員W2"); assert.deepEqual(row.kb, ["a42e7458", "9e0ef8e5"]); assert.equal(row.ledgerItem, 1698);
  assert.ok(row.must.includes("exam_matmiss:leg") && row.must.includes("書き方の例"), "決まりの文に読む所と作れない物");
  // 流れの点検は results の一覧を読まない（DB の1回の読み）
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/const matMissLegs = await matMissLegFacts\(sb, nowMs\)\.catch\(\(\) => null\)/.test(src) && /\n\s+matMissLegs, \/\//.test(src), "collectFlowFacts の返す物に matMissLegs が無い");
});
// 2026-12-28 作業員W2（#1966 ⓪-0・統括役 12/28 2時台「赤なら check-improve-flow が台帳に自動で行を立てる（#1959 と同じ形）」）: 地図の枝とステータスの行
// 12/28 3時台 統括役「結び先を2つに分けてください」: 地図の作りの赤＝map_branches（#1966）・先読みの赤＝map_foresight（#1964 指標の作り手）
t("地図の枝とステータス: 線の内は緑・12/28 の本番の形は赤（作り→#1966・先読み→#1964・型は数が線に届かない）・map の行が無い日／読めない／集めていないは ？・当たらない行の増え・片方の脚の行の後に2行", () => {
  const K = "map_branches", KF = "map_foresight";
  const bd = green.backdata!;
  const g = st(green, K);
  assert.equal(g.state, "ok", g.why);
  assert.equal(g.why, "2026-12-23: 駅なし 1.5%・細かい状態なし 18%・置けない状態 8%・状態の無い駅 0・記録に当たらない行 18");
  const gf = st(green, KF);
  assert.equal(gf.state, "ok", gf.why);
  assert.equal(gf.why, "2026-12-23: 1手先 40.7%（駅×場面・素朴 36.2%・939番）・2手先 31.5%（駅だけ・素朴 30.1%・595番）");
  const live = (metric: string, value: number, n: number, detail: Record<string, unknown>) => ({ day: "2026-12-23", metric, value, n, detail });
  const redFact = { ...green, backdata: { ...bd, latest: [...bd.latest.filter((r) => !r.metric.startsWith("backdata:map:")),
    live("backdata:map:no_node", 8.7, 1290, { no_node: 112, record_has_station: 89 }), live("backdata:map:next1", 35.1, 939, { naive: 36.2, value_level: "駅×場面", read: "駅×場面", naive_level: "駅だけ" })] } };
  const red = st(redFact, K);
  assert.equal(red.state, "bad");
  assert.equal(red.why, "対象の番のうち駅の無い番 8.7%（112/1290・線 2%・記録には駅がある番 89）", "作りの行に先読みの赤を混ぜない");
  assert.equal(red.ledgerItem, 1966, "作りの赤は台帳 #1966 に結ぶ（開いている間は行を新しく作らない）");
  assert.equal(stallTypeOf({ id: red.id, state: red.state, why: red.why }), "below_line");
  const fr = st(redFact, KF);
  assert.equal(fr.state, "bad");
  assert.equal(fr.why, "1手先の次の駅の当たり: 読む段 駅×場面 35.1% が素朴な基準（駅だけ）36.2% を下回る（939番・その会話を除いて数える）");
  assert.equal(fr.ledgerItem, 1964, "先読みの赤は台帳 #1964（指標の作り手）に結ぶ");
  assert.equal(stallTypeOf({ id: fr.id, state: fr.state, why: fr.why }), "below_line");
  // 12/29 W2（#1966 ⑤・統括役の決め「赤は読む段が駅でなく、素朴を下回る時だけ」）: 2手先は駅で読む＝下回っても赤にしない・前の版の行（value_level なし・12/28 の形）は ？
  const withMap = (xs: ReturnType<typeof live>[]) => ({ ...green, backdata: { ...bd, latest: [...bd.latest.filter((r) => !r.metric.startsWith("backdata:map:next")), ...xs] } });
  assert.equal(st(withMap([live("backdata:map:next2", 28.1, 595, { naive: 30.1, value_level: "駅だけ", read: "駅だけ", naive_level: "駅だけ" })]), KF).state, "ok", "2手先は駅で読む＝素朴な基準そのもの");
  const old = st(withMap([live("backdata:map:next2", 28.1, 595, { naive: 30.1 })]), KF);
  assert.deepEqual([old.state, /前の版/.test(old.why)], ["unknown", true], old.why);
  // 記録の番に当たらない行: 前の日より増えたら作りの赤（先読みは緑のまま）
  const upFact = { ...green, backdata: { ...bd, prev: [...bd.prev, { day: "2026-12-22", metric: "backdata:map:unmatched", value: 17 }] } };
  const up = st(upFact, K);
  assert.equal(up.state, "bad"); assert.match(up.why, /記録の番に当たらない行 18（前の日 2026-12-22 の 17 より増えた）/);
  assert.equal(st(upFact, KF).state, "ok");
  // map の行が無い日（⓪-0 の版の点検がまだ回っていない）は ？＝止まりの赤は backdata_turns の行だけが出す
  const noneFact = { ...green, backdata: { ...bd, latest: bd.latest.filter((r) => !r.metric.startsWith("backdata:map:")) } };
  for (const k of [K, KF]) {
    const none = st(noneFact, k);
    assert.equal(none.state, "unknown", k); assert.match(none.why, /backdata:map:\* が無い/);
    assert.equal(st({ ...green, backdata: null }, k).state, "unknown", k);
    assert.equal(st({ ...green, backdata: undefined }, k).state, "unknown", k);
  }
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((x) => x.id);
  assert.equal(ids.indexOf(K), ids.indexOf("exam_matmiss_one_leg") + 1, "片方の脚の行の後");
  assert.equal(ids.indexOf(KF), ids.indexOf(K) + 1, "先読みの行は作りの行のすぐ後");
  const researchIdx = ids.findIndex((id) => RESEARCH_CHECKS.some((c) => researchFlowId(c) === id));
  assert.ok(researchIdx < 0 || ids.indexOf(KF) < researchIdx, "研究の型の行より前");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === K)!;
  assert.equal(row.owner, "作業員W2"); assert.deepEqual(row.kb, ["45d76c58", "87b038bd"]); assert.equal(row.ledgerItem, 1966);
  assert.ok(row.must.includes("backdata:map:") && row.must.includes("駅なし 2% 以下") && row.must.includes("map_foresight"), "決まりの文に読む所と先読みの行");
  const rowF = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === KF)!;
  assert.equal(rowF.owner, "作業員W2"); assert.deepEqual(rowF.kb, ["b1092e9e", "8fb3a5e7"]); assert.equal(rowF.ledgerItem, 1964);
  // #2098 ⑧（map-check@3・KB b1092e9e が b10cab56 を置き換える）: 決まりの文は時刻そろえ・古い数えの字（会話ごと除く）は残さない
  assert.ok(rowF.must.includes("backdata:map:next1") && rowF.must.includes("素朴な基準") && rowF.must.includes("時刻をそろえて数える") && !/会話を除いて数える|会話ごと除く/.test(rowF.must), "決まりの文に読む所と比べ方");
});
// 2026-12-29 作業員W1（#1677 ③・統括役 12/29 9時台「両方にしてください」）: 印の置き場の見張りの行（書く人＝晩の鎖の audit-switch-mark-places --write・読む人＝この行）
t("印の置き場の見張り: 赤0＝緑・赤のスイッチ＝赤（名前と数）・古い行＝赤（止まった）・行が無い／読んでいない＝？・置き場は地図の先読みの行の後", () => {
  const K = "switch_mark_place";
  const g = st(green, K);
  assert.equal(g.state, "ok", g.why);
  assert.ok(g.why.includes("1本") && g.why.includes("2026-12-22 の晩") && g.why.includes("163本は数だけ"), g.why);
  // 12/10〜24 の PROVIDER_SHADOW の形（影は動いたのに費用と名札が0のまま）＝赤・名前を出す
  const red = st({ ...green, switchMarkPlace: { day: "2026-12-22", red: 1, n: 1, redNames: ["PROVIDER_SHADOW"], noneN: 163 } }, K);
  assert.equal(red.state, "bad"); assert.ok(red.why.includes("1本") && red.why.includes("PROVIDER_SHADOW"), red.why);
  assert.equal(red.ledgerItem, 1677, "赤は台帳 #1677 に結ぶ");
  // 名前が detail に無い古い形でも数で赤
  const redNoName = st({ ...green, switchMarkPlace: { day: "2026-12-22", red: 2, n: 3, redNames: [], noneN: null } }, K);
  assert.equal(redNoName.state, "bad"); assert.ok(redNoName.why.includes("2本") && redNoName.why.includes("名前は detail に無い"), redNoName.why);
  // 古さ: 鍵 D の行は D+2 の 12時 JST まで緑（夜の0時から鎖がこの台本に届くまでの間に赤を出さない）・それより後は止まった
  const day = "2026-12-20";
  const edge = Date.parse(`${day}T00:00:00+09:00`) + SWITCH_MARK_PLACE_STALE_DAYS * 86_400_000;
  assert.equal(new Date(edge + 9 * 3_600_000).toISOString().slice(0, 16), "2026-12-22T12:00", "線＝鍵の2日後の12時 JST");
  assert.equal(switchMarkPlaceVerdict({ day, red: 0, n: 1, redNames: [], noneN: 0 }, edge).state, "ok", "線のちょうどは緑");
  // 2026-12-31 統括役（#1677 ③ の続き）: 前提が少なく休みにしたスイッチは緑の文に名を出す（赤にはしない）・無ければ文に出さない
  const restOk = switchMarkPlaceVerdict({ day, red: 0, n: 1, redNames: [], noneN: 0, restNames: ["PROVIDER_SHADOW"] }, edge);
  assert.equal(restOk.state, "ok"); assert.ok(restOk.why.includes("休み") && restOk.why.includes("PROVIDER_SHADOW"), restOk.why);
  assert.ok(!switchMarkPlaceVerdict({ day, red: 0, n: 1, redNames: [], noneN: 0 }, edge).why.includes("休み"));
  const stale = switchMarkPlaceVerdict({ day, red: 0, n: 1, redNames: [], noneN: 0 }, edge + 60_000);
  assert.equal(stale.state, "bad"); assert.ok(stale.why.includes("2026-12-20 の晩から止まっている"), stale.why);
  assert.equal(switchMarkPlaceVerdict({ day: "2026-12-22", red: 0, n: 1, redNames: [], noneN: 0 }, Date.parse("2026-12-24T03:00:00+09:00")).state, "ok", "12/23 の晩の鎖がまだ届かない 12/24 の 3時は緑");
  assert.equal(switchMarkPlaceVerdict({ day: "2026-12-22", red: 0, n: 1, redNames: [], noneN: 0 }, Date.parse("2026-12-24T13:00:00+09:00")).state, "bad", "1晩抜けた次の昼は赤");
  assert.ok(switchMarkPlaceVerdict({ day, red: 3, n: 3, redNames: ["A"], noneN: 0 }, edge + 60_000).why.includes("止まっている"), "止まった時は赤のスイッチより先に止まりを出す");
  assert.equal(st({ ...green, switchMarkPlace: null }, K).state, "unknown");
  const { switchMarkPlace: _drop, ...noFact } = green; void _drop;
  assert.equal(st(noFact as FlowFacts, K).state, "unknown");
  // 置き場: 地図の先読みの行のすぐ後・研究の型の行（配列の最後）の前
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids[ids.indexOf(K) - 1], "map_foresight");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === K)!;
  assert.equal(row.owner, "作業員W1"); assert.deepEqual(row.kb, ["9e0ef8e5"]); assert.equal(row.ledgerItem, 1677);
  assert.ok(row.must.includes(SWITCH_MARK_PLACE_METRIC) && row.must.includes("audit-switch-mark-places"), "決まりの文に書く人と読む所");
});
t("印の置き場の見張りの1行の読み: 書く側（audit-switch-mark-places --write）の形をそのまま読む・悪い入力は null・書く人／読む人／朝の見張りの名が同じ", () => {
  const row = { day: "2026-12-29", value: 1, n: 2, detail: { v: 1, days: ["2026-12-26", "2026-12-27", "2026-12-28"], detail: {}, onCount: 40, redNames: ["PROVIDER_SHADOW"], noPlace: { material: 20, exempt: [], none: ["X"], exemptN: 12, noneN: 8 } } };
  assert.deepEqual(switchMarkPlaceFactOf(row), { day: "2026-12-29", red: 1, n: 2, redNames: ["PROVIDER_SHADOW"], noneN: 8 });
  assert.deepEqual(switchMarkPlaceFactOf({ day: "2026-12-29", value: "0", n: "2", detail: { v: 1 } }), { day: "2026-12-29", red: 0, n: 2, redNames: [], noneN: null }, "数が文字でも読む・redNames の無い行は []・noPlace の無い行は null");
  assert.deepEqual(switchMarkPlaceFactOf({ ...row, value: 0, detail: { ...row.detail, redNames: [], restNames: ["PROVIDER_SHADOW", 3] } }), { day: "2026-12-29", red: 0, n: 2, redNames: [], noneN: 8, restNames: ["PROVIDER_SHADOW"] }, "休みの名（#1677 ③ の続き）は文字だけ・ある時だけ欄");
  assert.equal("restNames" in (switchMarkPlaceFactOf({ ...row, detail: { ...row.detail, restNames: [] } }) ?? {}), false, "空の休みは欄を付けない");
  assert.ok(readFileSync(join(__dirname, "..", "..", "..", "scripts/audit-switch-mark-places.ts"), "utf8").includes("restNames: verdicts.filter((v) => v.rest)"), "書く側が休みの名を detail.restNames に書く");
  for (const bad of [null, undefined, "x", 1, {}, { day: "2026-12-29" }, { day: "12/29", value: 0 }, { day: "2026-12-29", value: null }, { day: "2026-12-29", value: "x" }]) assert.equal(switchMarkPlaceFactOf(bad), null, JSON.stringify(bad));
  const root = join(__dirname, "..", "..", "..");
  const writer = readFileSync(join(root, "scripts/audit-switch-mark-places.ts"), "utf8");
  const reader = readFileSync(join(root, "scripts/lib/switch-mark-place-facts.ts"), "utf8");
  assert.ok(writer.includes(`metric: "${SWITCH_MARK_PLACE_METRIC}"`) && writer.includes(`scope: "all"`) && writer.includes("redNames: verdicts.filter"), "書く側の名・scope・赤の名");
  assert.ok(reader.includes(`.eq("metric", "${SWITCH_MARK_PLACE_METRIC}")`) && reader.includes(`.eq("scope", "all")`), "読む側の名と scope");
  const job = NIGHT_JOBS.find((j) => j.re.test(SWITCH_MARK_PLACE_METRIC));
  assert.ok(job && job.owner === "W1" && !job.re.test(`${SWITCH_MARK_PLACE_METRIC}:x`), "朝の見張り（quality-chain-health の NIGHT_JOBS）にも同じ名");
  const src = readFileSync(join(root, "scripts/check-improve-flow.ts"), "utf8");
  assert.ok(/switchMarkPlace: await switchMarkPlaceFacts\(sb\)\.catch\(\(\) => null\)/.test(src), "collectFlowFacts の返す物に switchMarkPlace が無い");
});
// 2026-12-29 作業員W1（#1677 ③）: 印の置き場の見張りの読み（quality_daily・metric と scope all・新しい日の1行だけ・読めない／無い＝null）
async function switchMarkPlaceReaderTest(): Promise<void> {
  const calls: Array<{ table: string; cols: string; eq: Array<[string, unknown]>; order: Array<[string, unknown]>; range: Array<[number, number]> }> = [];
  const fake = (o: { rows?: unknown[]; err?: boolean }) => ({
    from(table: string) {
      const c = { table, cols: "", eq: [] as Array<[string, unknown]>, order: [] as Array<[string, unknown]>, range: [] as Array<[number, number]> };
      calls.push(c);
      const q = {
        select: (cols: string) => { c.cols = cols; return q; },
        eq: (k: string, v: unknown) => { c.eq.push([k, v]); return q; },
        order: (k: string, v: unknown) => { c.order.push([k, v]); return q; },
        range: async (a: number, b: number) => { c.range.push([a, b]); return o.err ? { data: null, error: { message: "x" } } : { data: (o.rows ?? []).slice(a, b + 1), error: null }; },
      };
      return q;
    },
  }) as unknown as SupabaseClient;
  const got = await switchMarkPlaceFacts(fake({ rows: [{ day: "2026-12-29", value: 0, n: 1, detail: { redNames: [], noPlace: { noneN: 5 } } }, { day: "2026-12-28", value: 3, n: 1, detail: {} }] }));
  assert.deepEqual(got, { day: "2026-12-29", red: 0, n: 1, redNames: [], noneN: 5 }, "新しい日の1行だけ");
  const c = calls[calls.length - 1];
  assert.equal(c.table, "quality_daily"); assert.equal(c.cols, "day,value,n,detail");
  assert.deepEqual(c.eq, [["metric", SWITCH_MARK_PLACE_METRIC], ["scope", "all"]]);
  assert.deepEqual(c.order, [["day", { ascending: false }]]);
  assert.deepEqual(c.range, [[0, 0]], "1行だけ読む");
  assert.equal(await switchMarkPlaceFacts(fake({ rows: [] })), null, "行がまだ無い＝null（？）");
  assert.equal(await switchMarkPlaceFacts(fake({ err: true })), null, "読めない＝null（？）");
  ok++;
}
// 2026-12-26 作業員W2（#1834 ③）: 時計の物差しの読み（quality_daily・正本の物差しの名だけ・scope all・JST の今日から9日・新しい順・頁）
async function brainClockReaderTest(): Promise<void> {
  type Row = { day: string; metric: string; value: unknown; n: unknown };
  const fake = (o: { rows?: Row[]; err?: boolean; ro?: Array<{ switch_name: string; stage: string }> }) => {
    const calls: Array<{ table: string; cols: string; in: Array<[string, unknown]>; eq: Array<[string, unknown]>; gte: Array<[string, unknown]>; order: Array<[string, unknown]>; limit: number | null; range: Array<[number, number]> }> = [];
    const sb = {
      from(table: string) {
        const c = { table, cols: "", in: [] as Array<[string, unknown]>, eq: [] as Array<[string, unknown]>, gte: [] as Array<[string, unknown]>, order: [] as Array<[string, unknown]>, limit: null as number | null, range: [] as Array<[number, number]> };
        calls.push(c);
        // 12/29 W1（#1964 ①）: 段の表（rollout_overrides）は ro の行（gate の段の読み）
        const res = (a: number, b: number) => (o.err ? { data: null, error: { message: "x" } } : { data: ((table === "rollout_overrides" ? o.ro ?? [] : o.rows ?? []) as unknown[]).slice(a, b + 1), error: null });
        const q = {
          select: (cols: string) => { c.cols = cols; return q; },
          in: (k: string, v: unknown) => { c.in.push([k, v]); return q; },
          eq: (k: string, v: unknown) => { c.eq.push([k, v]); return q; },
          gte: (k: string, v: unknown) => { c.gte.push([k, v]); return q; },
          order: (k: string, v: unknown) => { c.order.push([k, v]); return q; },
          limit: async (n: number) => { c.limit = n; return res(0, n - 1); },
          range: async (a: number, b: number) => { c.range.push([a, b]); return res(a, b); },
        };
        return q;
      },
    };
    return { sb: sb as unknown as SupabaseClient, calls };
  };
  const at = Date.parse("2026-12-25T22:00:00Z"); // JST 12/26 07:00
  const rows: Row[] = [
    { day: "2026-12-25", metric: "brain:material_timeout:near_opinion", value: "88.9", n: "27" }, // numeric の列が文字で来ても数にする
    { day: "2026-12-25", metric: "brain:material_timeout:overdue", value: 11.1, n: 27 },
    { day: "2026-12-26", metric: "core:intake_reach:in_time", value: null, n: null },
  ];
  const f = fake({ rows });
  const got = await brainClockFacts(f.sb, at);
  assert.equal(got?.today, "2026-12-26");
  assert.deepEqual(got?.rows, [
    { day: "2026-12-25", metric: "brain:material_timeout:near_opinion", value: 88.9, n: 27 },
    { day: "2026-12-25", metric: "brain:material_timeout:overdue", value: 11.1, n: 27 },
    { day: "2026-12-26", metric: "core:intake_reach:in_time", value: null, n: null },
  ], "数の形にそろえる・値の無い行は null のまま（止まった＝赤の元）");
  assert.equal(f.calls.length, 2, "物差しの読み1回＋gate の段の読み1回（12/29 W1 #1964 ①）");
  const g = f.calls[1];
  assert.equal(g.table, "rollout_overrides"); assert.equal(g.cols, "switch_name, stage"); assert.deepEqual(g.in, [["switch_name", ["STATION_EXPECT_LINE"]]], "gate の名だけ"); assert.deepEqual(g.range, [[0, 999]]);
  assert.deepEqual(got?.gateLive, { STATION_EXPECT_LINE: false }, "段の表に行が無い＝名簿の既定 off＝効いていない");
  assert.deepEqual((await brainClockFacts(fake({ rows, ro: [{ switch_name: "STATION_EXPECT_LINE", stage: "pct:10" }] }).sb, at))?.gateLive, { STATION_EXPECT_LINE: true }, "段の表で pct:10＝効いている");
  const c = f.calls[0];
  assert.equal(c.table, "quality_daily"); assert.equal(c.cols, "day, metric, value, n", "JSON の欄（->）は選ばない");
  assert.deepEqual(c.in, [["metric", brainClockMetrics()]], "正本の物差しの名だけ"); assert.deepEqual(c.eq, [["scope", "all"]]); assert.deepEqual(c.gte, [["day", "2026-12-17"]]);
  assert.equal(c.limit, null, "1回で切れる .limit は使わない"); assert.deepEqual(c.range, [[0, 999]], "1000行ずつの頁");
  assert.deepEqual(c.order, [["day", { ascending: false }], ["id", undefined]], "新しい順・頁の並びは id で固める");
  const v = clockTimeoutVerdict(got);
  assert.equal(v.state, "bad", "12/25 の本番の数は赤"); assert.match(v.why, /時間切れ 10% 超え 2: /); assert.match(v.why, /物差しが止まった・無い 1: 材料を組み終えた時に入口の答えがあったか（待たない 0秒）（core:intake_reach:in_time・最後 2026-12-26）/, "値の無い行＝止まった");
  assert.equal(await brainClockFacts(fake({ err: true }).sb, at), null, "読めなければ null（？）");
  assert.deepEqual(await brainClockFacts(fake({ rows: [] }).sb, at), { today: "2026-12-26", rows: [], gateLive: { STATION_EXPECT_LINE: false } }, "行が無ければ空（赤＝物差しが流れていない）");
  ok++;
}
// 2026-12-26 作業員W2（#1835 ③）: 窓の見込みの元の読み（quality_daily・reply_match と reply_match_28d・scope takeuchi・JST の今日から31日・新しい順・頁）と要約のファイル（書く側と同じ置き場）
async function ownerWindowReaderTest(): Promise<void> {
  type Row = { day: string; metric: string; value: unknown; n: unknown };
  const fake = (o: { rows?: Row[]; err?: boolean }) => {
    const calls: Array<{ table: string; cols: string; in: Array<[string, unknown]>; eq: Array<[string, unknown]>; gte: Array<[string, unknown]>; order: Array<[string, unknown]>; limit: number | null; range: Array<[number, number]> }> = [];
    const sb = {
      from(table: string) {
        const c = { table, cols: "", in: [] as Array<[string, unknown]>, eq: [] as Array<[string, unknown]>, gte: [] as Array<[string, unknown]>, order: [] as Array<[string, unknown]>, limit: null as number | null, range: [] as Array<[number, number]> };
        calls.push(c);
        const res = (a: number, b: number) => (o.err ? { data: null, error: { message: "x" } } : { data: (o.rows ?? []).slice(a, b + 1), error: null });
        const q = {
          select: (cols: string) => { c.cols = cols; return q; },
          in: (k: string, v: unknown) => { c.in.push([k, v]); return q; },
          eq: (k: string, v: unknown) => { c.eq.push([k, v]); return q; },
          gte: (k: string, v: unknown) => { c.gte.push([k, v]); return q; },
          order: (k: string, v: unknown) => { c.order.push([k, v]); return q; },
          limit: async (n: number) => { c.limit = n; return res(0, n - 1); },
          range: async (a: number, b: number) => { c.range.push([a, b]); return res(a, b); },
        };
        return q;
      },
    };
    return { sb: sb as unknown as SupabaseClient, calls };
  };
  const at = Date.parse("2026-12-26T08:50:00Z"); // JST 12/26 17:50
  const rows: Row[] = [
    { day: "2026-12-25", metric: "reply_match", value: null, n: 0 },
    { day: "2026-12-25", metric: "reply_match_28d", value: "72.5", n: "51" }, // numeric の列が文字で来ても数にする
    { day: "2026-12-24", metric: "reply_match_28d", value: 71.1, n: 52 },
    { day: "2026-12-20", metric: "reply_match", value: 80, n: "5" },
    { day: "2026-12-10", metric: "reply_match", value: 53.8, n: 13 },
  ];
  const dir = mkdtempSync(join(tmpdir(), "owner-window-"));
  try {
    const f = fake({ rows });
    const none = await ownerWindowFacts(f.sb, at, dir);
    assert.deepEqual(none, { today: "2026-12-26", daily: [{ day: "2026-12-25", n: 0 }, { day: "2026-12-20", n: 5 }, { day: "2026-12-10", n: 13 }], w28: { day: "2026-12-25", value: 72.5, n: 51 }, solve: null },
      "日ごとの n は reply_match の行だけ・28日は一番新しい1行・要約が無ければ solve null");
    assert.equal(f.calls.length, 1, "DB の読みは1回");
    const c = f.calls[0];
    assert.equal(c.table, "quality_daily"); assert.equal(c.cols, "day, metric, value, n", "JSON の欄（->）は選ばない");
    assert.deepEqual(c.eq, [["scope", "takeuchi"]]); assert.deepEqual(c.in, [["metric", ["reply_match", "reply_match_28d"]]]); assert.deepEqual(c.gte, [["day", "2026-11-25"]], "窓の28日＋3日");
    assert.equal(c.limit, null, "1回で切れる .limit は使わない"); assert.deepEqual(c.range, [[0, 999]]);
    assert.deepEqual(c.order, [["day", { ascending: false }], ["id", undefined]], "新しい順・並びは id で固める");
    // 要約を書く側と同じ置き場（物差しの送り先＝OpenAI の置き場）に置くと読む（数だけ）
    assert.equal(SOLVE_SUMMARY_FILE(dir), join(dir, "full-record-solve", "summary.json"));
    assert.equal(SOLVE_SUMMARY_FILE(dir, SOLVE_MEASURE_PROVIDER), join(dir, "full-record-solve-openai", "summary.json"));
    const sum = { at: "2026-12-26T00:00:00Z", solved: 120, rows: 130, nights: { last: "2026-12-25" }, items: { text: { n: 79, pct: 62 }, route: { n: 118 } }, missKeys: ["a"], worseKeys: [] };
    // 悪い入力: DeepSeek の置き場の要約（比べ）だけがある＝物差しは読まない（混ぜない）
    mkdirSync(join(dir, "full-record-solve"), { recursive: true });
    writeFileSync(SOLVE_SUMMARY_FILE(dir), JSON.stringify({ ...sum, provider: "deepseek" }));
    assert.equal((await ownerWindowFacts(fake({ rows }).sb, at, dir))?.solve, null, "DeepSeek の要約を物差しとして読まない");
    mkdirSync(join(dir, "full-record-solve-openai"), { recursive: true });
    writeFileSync(SOLVE_SUMMARY_FILE(dir, SOLVE_MEASURE_PROVIDER), JSON.stringify({ ...sum, provider: "deepseek" }));
    assert.equal((await ownerWindowFacts(fake({ rows }).sb, at, dir))?.solve, null, "物差しの置き場でも札が DeepSeek の要約は読まない");
    writeFileSync(SOLVE_SUMMARY_FILE(dir, SOLVE_MEASURE_PROVIDER), JSON.stringify({ ...sum, provider: SOLVE_MEASURE_PROVIDER }));
    const got = await ownerWindowFacts(fake({ rows }).sb, at, dir);
    assert.deepEqual(got?.solve, { at: "2026-12-26T00:00:00Z", solved: 120, rows: 130, lastNight: "2026-12-25", textN: 79, textPct: 62, routeN: 118, missKeys: 1, worseKeys: 0 });
    assert.equal(ownerWindowAheadVerdict(got, at).state, "ok", "窓はもう切れた形でも、文 79番・新しい＝替わりがそろった＝緑");
    // 読めない時は daily null（？）・要約は読む
    const e = await ownerWindowFacts(fake({ err: true }).sb, at, dir);
    assert.equal(e?.daily, null); assert.equal(e?.solve?.solved, 120); assert.equal(ownerWindowAheadVerdict(e, at).state, "unknown");
    writeFileSync(SOLVE_SUMMARY_FILE(dir, SOLVE_MEASURE_PROVIDER), "{");
    assert.equal((await ownerWindowFacts(fake({ rows }).sb, at, dir))?.solve, null, "読めない要約は無いと同じ（まだ回っていない扱い）");
  } finally { rmSync(dir, { recursive: true, force: true }); }
  ok++;
}
void (async () => {
  await reflectionReaderTest();
  await workerReaderTest();
  await coreRowReaderTest();
  await backdataReaderTest();
  await brainClockReaderTest();
  await ownerWindowReaderTest();
  await switchMarkPlaceReaderTest(); // 12/29 W1（#1677 ③）
  console.log(`improve-flow-bottlenecks ok ${ok}`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
// 2026-12-29 統括役（台帳 #2063・KB 303df21a）: 割り込みの仕事が済んだ後、戻り先へ戻ったか
t("#2063: 戻り先の付いた行が済んで12時間を越えても戻り先が動いていない＝赤（誰の何から何へ・何時間）・戻った／待ち／閉じた／途中は緑・読めない＝？", () => {
  const P = (stage: string, progressAt: string | null) => ({ id: 1964, stage, owner: "作業員W1", title: "地図の駅の想定", progressAt });
  const S = (stage: string, progressAt: string | null, to: ReturnType<typeof P> | null) => ({ id: 2064, stage, owner: "作業員W1", title: "入口と順番", progressAt, returnTo: 1964, to });
  const nowMs = Date.parse("2026-12-31T03:00:00Z");
  const bad = st({ ...green, nowMs, returnRows: [S("built_off", "2026-12-30T10:00:00Z", P("todo", "2026-12-29T03:00:00Z"))] }, "return_to_returned");
  assert.equal(bad.state, "bad");
  assert.ok(bad.why.includes("戻っていない 1") && bad.why.includes("#2064→#1964") && bad.why.includes("作業員W1") && bad.why.includes("17時間"), bad.why);
  assert.equal(st({ ...green, nowMs, returnRows: [S("built_off", "2026-12-30T10:00:00Z", P("building", "2026-12-30T11:00:00Z"))] }, "return_to_returned").state, "ok", "戻った");
  assert.equal(st({ ...green, nowMs, returnRows: [S("done", "2026-12-30T10:00:00Z", P("testing", null))] }, "return_to_returned").state, "ok", "戻り先は夜待ち");
  assert.equal(st({ ...green, nowMs, returnRows: [S("done", "2026-12-30T10:00:00Z", P("on", null))] }, "return_to_returned").state, "ok", "戻り先は閉じた");
  assert.equal(st({ ...green, nowMs, returnRows: [S("building", "2026-12-30T10:00:00Z", P("todo", null))] }, "return_to_returned").state, "ok", "割り込みの途中");
  assert.equal(st({ ...green, nowMs, returnRows: [S("done", "2026-12-31T00:00:00Z", P("todo", null))] }, "return_to_returned").state, "ok", "猶予の内");
  assert.equal(st({ ...green, nowMs, returnRows: null }, "return_to_returned").state, "unknown");
  assert.equal(st({ ...green, nowMs, returnRows: [] }, "return_to_returned").state, "ok", "戻り先の付いた行が無い");
  const r = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === "return_to_returned")!;
  assert.equal(r.ledgerItem, 2063); assert.ok(r.kb?.includes("303df21a"));
  // 12/29 13時台: 戻り先が testing で試験の結果が全部来たのに 24時間を越えて動かない＝割り込みの途中でも赤（結果が来たと出す）
  const landedLate = st({ ...green, nowMs, returnRows: [S("building", "2026-12-29T10:00:00Z", { ...P("testing", "2026-12-30T01:00:00Z"), labelsLandedAt: "2026-12-30T01:00:00Z" } as never)] }, "return_to_returned");
  assert.equal(landedLate.state, "bad"); assert.ok(landedLate.why.includes("結果が来て26時間") && landedLate.why.includes("うち試験の結果が来た 1"), landedLate.why);
  assert.equal(st({ ...green, nowMs, returnRows: [S("building", "2026-12-29T10:00:00Z", { ...P("testing", "2026-12-30T20:00:00Z"), labelsLandedAt: "2026-12-30T20:00:00Z" } as never)] }, "return_to_returned").state, "ok", "結果が来て猶予の内");
  assert.ok(r.must.includes("割り込みの途中でも"), r.must);
});
// 2026-12-30 統括役（#2079 の線「試験が終わるたびに1枚が出る（出ない試験 0）」）: 振り返りの1枚の無い対の行（書く人＝係の reviewAfterExam・読む人＝この行）
t("振り返りの1枚: 終わった対の1枚が全部＝緑・終わって線を越えて1枚が無い／古い対＝赤（名札と古い1枚）・線の内は数だけ・時刻の読めない対は赤・置き場を読めない＝赤・読んでいない＝？・止める札は訳に出す・置き場は印の置き場の行の後", () => {
  const K = "exam_review_every_pair";
  const g = st(green, K);
  assert.equal(g.state, "ok", g.why); assert.ok(g.why.includes("2日の対 12") && g.why.includes("相手の無い名札 0 は数だけ"), g.why);
  const gap = (on: string, minsAgo: number | null, sheetAt: string | null = null) => ({ on, newestAt: minsAgo === null ? null : new Date(NOW - minsAgo * 60_000).toISOString(), sheetAt });
  const base = green.examReviewGaps!;
  const late = st({ ...green, examReviewGaps: { ...base, gaps: [gap("rt-on-1230-m", EXAM_REVIEW_GAP_GRACE_MIN + 1), gap("nmk1890s-on-1230", 120, new Date(NOW - 200 * 60_000).toISOString())] } }, K);
  assert.equal(late.state, "bad"); assert.ok(late.why.includes("1枚の無い対 2") && late.why.includes("rt-on-1230-m") && late.why.includes("nmk1890s-on-1230（古い1枚）"), late.why);
  assert.equal(late.ledgerItem, 2079, "赤は台帳 #2079 に結ぶ");
  assert.equal(stallTypeOf({ id: late.id, state: late.state, why: late.why }), "not_shipped", "作った係の手が係に届いていない");
  const fresh = st({ ...green, examReviewGaps: { ...base, gaps: [gap("rt-on-1230-m", EXAM_REVIEW_GAP_GRACE_MIN - 1)] } }, K);
  assert.equal(fresh.state, "ok", fresh.why); assert.ok(fresh.why.includes(`終わって${EXAM_REVIEW_GAP_GRACE_MIN}分の内 1`), fresh.why);
  assert.equal(examReviewGapsVerdict({ ...base, gaps: [gap("x-on-1230", EXAM_REVIEW_GAP_GRACE_MIN)] }, NOW).state, "ok", "線のちょうどは数えない（越えたら赤）");
  assert.equal(st({ ...green, examReviewGaps: { ...base, gaps: [gap("x-on-1230", null)] } }, K).state, "bad", "時刻の読めない対は古いと読む");
  const off = st({ ...green, examReviewGaps: { ...base, autoOff: true, gaps: [gap("x-on-1230", 90)] } }, K);
  assert.equal(off.state, "bad"); assert.ok(off.why.includes("EXAM_REVIEW_AUTO=off"), off.why);
  assert.ok(st({ ...green, examReviewGaps: { ...base, autoOff: true } }, K).why.includes("EXAM_REVIEW_AUTO=off"), "止める札は緑でも出す");
  assert.equal(st({ ...green, examReviewGaps: null }, K).state, "bad");
  assert.equal(st({ ...green, examReviewGaps: undefined }, K).state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((x) => x.id);
  assert.equal(ids.indexOf(K), ids.indexOf("switch_mark_place") + 1, "印の置き場の行の後");
  const researchIdx = ids.findIndex((id) => RESEARCH_CHECKS.some((c) => researchFlowId(c) === id));
  assert.ok(researchIdx < 0 || ids.indexOf(K) < researchIdx, "研究の型の行より前");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === K)!;
  assert.ok(row.kb?.includes("8c118a18") && row.owner === "統括役" && row.next.includes("conductor.log") && row.next.includes("EXAM_REVIEW_AUTO=off"), "決まりの元・持ち主・次の一手");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/examReviewGaps: examReviewGapsFacts\(nowMs\)/.test(src), "collectFlowFacts の返す物に examReviewGaps が無い");
  assert.ok(/reviewGapsOf\(d, examCacheRoot\(\), EXAM_REVIEW_GAP_DAYS, nowMs\)/.test(src) && /dirs = brainExamResultDirs\(\)/.test(src), "読み手は追いつきと同じ組み方（reviewGapsOf）で全部の答案の置き場を読む");
});
// 2026-12-30 統括役（#2079 の線③「同じ型が2回以上の物は柱の子の台帳の行になる」）: 行の無い型の行（書く人＝統括役が台帳に・読む人＝この行）
t("振り返りの同じ型: 全部が行か入れない決めにある＝緑・行の無い型が1つでも＝赤（型と数）・1枚が無い＝分からない・読めない＝赤・読んでいない＝分からない・置き場所と結び先", () => {
  const K = "exam_review_types_ledger";
  const g = st(green, K);
  assert.equal(g.state, "ok", g.why);
  assert.ok(g.why.includes(`${REVIEW_TYPE_MIN_N}回以上の型が全部`) && g.why.includes("7日の対 12・1枚 12") && g.why.includes("行あり 1・入れない 1"), g.why);
  const base = green.reviewTypeLinks!;
  const un = (type: string, n: number) => ({ type, reason: "順番" as const, n, pairs: 2, ids: ["q592"], lastAt: null, rows: [] });
  const bad = st({ ...green, reviewTypeLinks: { ...base, types: 4, unlinked: [un("順番:上書き:rule:two_stage_promise(pickup_unless_ack)", 5), un("順番:統括", 5)] } }, K);
  assert.equal(bad.state, "bad");
  assert.ok(bad.why.includes("行の無い同じ型 2") && bad.why.includes("順番:上書き:rule:two_stage_promise(pickup_unless_ack) 5") && bad.why.includes("順番:統括 5") && bad.why.includes("記憶頼み"), bad.why);
  assert.equal(bad.ledgerItem, REVIEW_TYPE_SELF_ITEM, "赤は台帳 #2079 に結ぶ");
  assert.equal(st({ ...green, reviewTypeLinks: { ...base, sheets: 0 } }, K).state, "unknown", "1枚が無い＝数えられない（1枚の無い対は exam_review_every_pair の赤）");
  assert.equal(st({ ...green, reviewTypeLinks: null }, K).state, "bad");
  assert.equal(st({ ...green, reviewTypeLinks: undefined }, K).state, "unknown");
  assert.equal(reviewTypeLinksVerdict({ ...base, unlinked: [un("x:y", 2)] }).state, "bad", "判定だけでも同じ");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((x) => x.id);
  assert.equal(ids.indexOf(K), ids.indexOf("exam_review_every_pair") + 1, "1枚の行の後");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === K)!;
  assert.ok(row.kb?.includes("8c118a18") && row.owner === "統括役" && row.next.includes("振り返りの型:") && row.next.includes("入れない") && row.must.includes("crossTypesOf") && row.label.includes(`${REVIEW_TYPE_DAYS}日で${REVIEW_TYPE_MIN_N}回以上`), "決まりの元・持ち主・次の一手・束ね方");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/reviewTypeLinks: pillarLedger \? pillarLedger\.reviewTypes : null/.test(src), "collectFlowFacts の返す物に reviewTypeLinks が無い");
  assert.ok(/reviewTypes: reviewTypeLinkFacts\(data, nowMs\)/.test(src), "台帳は柱の読みの1回（data）を使い回す");
  assert.ok(/reviewSheetsOf\(d, examCacheRoot\(\), REVIEW_TYPE_DAYS, nowMs\)/.test(src) && /reviewTypeLinksOf\(reviewTypesSeenOf\(sheets\), rows\)/.test(src), "1枚は追いつきと同じ組み方・束ね方で読む");
});
// 2026-12-30 統括役（#2079 の線④「その行から既定 off の案が次の試験で比べられる（7日で1本以上）」）
t("振り返りの型の行から出た案: 1本以上比べられた＝緑（行と名札）・0＝赤・型の行が無い／1枚が無い＝分からない・数えていない古い事実＝分からない・読めない＝赤・置き場所と結び先", () => {
  const K = "exam_review_types_tried";
  const g = st(green, K);
  assert.equal(g.state, "ok", g.why);
  assert.ok(g.why.includes("型が初めて出た試験の後に比べられた案 1") && g.why.includes("#1649 rt-on-1229") && g.why.includes("型の行と子の行 3"), g.why);
  const base = green.reviewTypeLinks!;
  const zero = st({ ...green, reviewTypeLinks: { ...base, tried: { rows: 3, tried: [] } } }, K);
  assert.equal(zero.state, "bad"); assert.ok(zero.why.includes("比べられた案 0") && zero.why.includes("行にしただけで止まっている"), zero.why);
  assert.equal(zero.ledgerItem, REVIEW_TYPE_SELF_ITEM, "赤は台帳 #2079 に結ぶ");
  assert.equal(st({ ...green, reviewTypeLinks: { ...base, linked: [], tried: { rows: 0, tried: [] } } }, K).state, "unknown", "型の行が無い＝数えられない（行の無い型は exam_review_types_ledger の赤）");
  assert.equal(st({ ...green, reviewTypeLinks: { ...base, sheets: 0 } }, K).state, "unknown", "1枚が無い");
  assert.equal(st({ ...green, reviewTypeLinks: { ...base, tried: undefined } }, K).state, "unknown", "古い事実（数えていない）");
  assert.equal(st({ ...green, reviewTypeLinks: { ...base, tried: null } }, K).state, "bad", "名札の終わりを読めない");
  assert.equal(st({ ...green, reviewTypeLinks: null }, K).state, "bad");
  assert.equal(st({ ...green, reviewTypeLinks: undefined }, K).state, "unknown");
  assert.equal(reviewTypeTriedVerdict({ ...base, tried: { rows: 1, tried: [] } }).state, "bad", "判定だけでも同じ");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((x) => x.id);
  assert.equal(ids.indexOf(K), ids.indexOf("exam_review_types_ledger") + 1, "型の行の後");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === K)!;
  assert.ok(row.kb?.includes("8c118a18") && row.owner === "統括役" && row.next.includes("work-items.ts --exam") && row.must.includes("parent_id") && row.must.includes("tsc") && row.must.includes("型が初めて出た対より後"), "決まりの元・持ち主・次の一手・数え方（次の試験＝型が出た後）");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/tried = reviewTypeTriedOf\(links, rows, finished, nowMs\)/.test(src) && /"exam-queue", "results"/.test(src), "名札の終わりは係の済みの結果で読む");
  assert.ok(/measured_after,next_step,exam_labels"\)/.test(src), "台帳の全部の読みに exam_labels がある（無いと名札が読めず全部 0 の赤）");
});
// 2026-12-30 統括役（#2006 の ⑤・竹内さん 12/28 KB 44dcf315「浮いた案と止まった子を流れの点検で赤にしてやり切る」）
t("地図の案と柱4 の子: 浮いた案 0・7日動かない子 0＝緑・浮いた案と止まった子＝赤（#2006 に結ぶ）・#2006 が無い＝赤・子が無い＝分からない・読めない＝赤・置き場所と結び先", () => {
  const I = "map_ideas_floating", C = "map_children_stale";
  const gi = st(green, I), gc = st(green, C);
  assert.equal(gi.state, "ok", gi.why); assert.equal(gc.state, "ok", gc.why);
  assert.ok(gi.why.includes("浮いた案 0") && gi.why.includes("束ねの行 3"), gi.why);
  assert.ok(gc.why.includes("7日動かない柱4 の子 0") && gc.why.includes("済み 5/59"), gc.why);
  const base = green.mapPillar!;
  const fl = st({ ...green, mapPillar: { ...base, ideas: { floating: ["[12/31 01:10 作業員W1] 地図の案: 駅ごとの当たりを木の節に付ける"], ideas: 3, bundles: 3 } } }, I);
  assert.equal(fl.state, "bad"); assert.ok(fl.why.includes("束ねていない地図の案 1") && fl.why.includes("作業員W1"), fl.why);
  assert.equal(fl.ledgerItem, 2006, "赤は #2006 に結ぶ（新しい行を作らない）");
  assert.equal(st({ ...green, mapPillar: { ...base, ideas: null } }, I).state, "bad", "#2006 の行が無い");
  const stale = { ...base.children, stale: [{ id: 658, owner: "作業員W2", stage: "todo", days: 40 }, { id: 1762, owner: null, stage: "todo", days: null }] };
  const sc = st({ ...green, mapPillar: { ...base, children: stale } }, C);
  assert.equal(sc.state, "bad"); assert.ok(sc.why.includes("7日動かない柱4 の子 2") && sc.why.includes("#658 作業員W2 40日") && sc.why.includes("#1762 時刻なし"), sc.why);
  assert.equal(sc.ledgerItem, 2006);
  assert.equal(st({ ...green, mapPillar: { ...base, children: { ...base.children, all: 0, open: 0, closed: 0, done: 0 } } }, C).state, "unknown", "子が無い");
  // 2027-01-02 作業員W1（#2235）: 動いていない地図の穴の行は、段を変えず訳の後ろに日数付きで出す（穴のまま・行だけ・新しい行は作らない）
  const idle = [{ id: 701, owner: "作業員W1", days: 38 }, { id: 704, owner: null, days: 38 }, { id: 642, owner: null, days: null }, { id: 708, owner: null, days: 30 }, { id: 709, owner: null, days: 30 }];
  const gi2 = st({ ...green, mapPillar: { ...base, idleHoles: idle } }, C);
  assert.equal(gi2.state, "ok", "柱4 の子が動いていれば緑のまま（段は変えない）");
  assert.ok(gi2.why.includes("地図の穴の行で動いていない todo 5（#701 38日・#704 38日・#642 時刻なし・#708 30日 ほか1本）＝穴のまま・行だけ") && gi2.why.includes("新しい行は作らない"), gi2.why);
  const sc2 = st({ ...green, mapPillar: { ...base, children: stale, idleHoles: idle.slice(0, 1) } }, C);
  assert.equal(sc2.state, "bad"); assert.ok(sc2.why.includes("#658 作業員W2 40日") && sc2.why.includes("動いていない todo 1（#701 38日）"), sc2.why);
  assert.ok(!st({ ...green, mapPillar: { ...base, idleHoles: [] } }, C).why.includes("地図の穴の行"), "0本なら出さない");
  for (const k of [I, C]) {
    assert.equal(st({ ...green, mapPillar: null }, k).state, "bad", `${k}: 台帳が読めない`);
    assert.equal(st({ ...green, mapPillar: undefined }, k).state, "unknown", `${k}: 読んでいない`);
  }
  assert.equal(mapIdeasFloatingVerdict(undefined).state, "unknown"); assert.equal(mapChildrenStaleVerdict(null).state, "bad");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((x) => x.id);
  assert.equal(ids.indexOf(I), ids.indexOf("exam_review_types_tried") + 1, "線④の後"); assert.equal(ids.indexOf(C), ids.indexOf(I) + 1);
  for (const k of [I, C]) {
    const row = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === k)!;
    assert.ok(row.kb?.includes("44dcf315") && row.owner.startsWith("統括役") && row.ledgerItem === 2006, `${k}: 決まりの元・持ち主・結び先`);
  }
  assert.ok(IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === C)!.must.includes("progress_at") && IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === I)!.must.includes("束ねの行"), "数え方");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/mapPillar: mapPillarFacts\(data, nowMs\)/.test(src) && /mapPillar: pillarLedger \? pillarLedger\.mapPillar : null/.test(src), "柱の読みの1回（data）を使い回して事実へ渡す");
  assert.ok(/upsert\(mapPillarDailyRows\(mp\.children, day\) as never, \{ onConflict: "day,metric,scope" \}\)/.test(src) && /process\.argv\.includes\("--dry"\)\) console\.log\(`- 柱4 の子の数/.test(src), "⑥: --ledger の回で毎日2行・--dry で書かない");
});

// 2026-12-31 統括役（台帳 #1608 ①）: 宙に浮いたスイッチ（作ったまま off・誰の開いた行にもつながっていない）の数
t("宙に浮いたスイッチ: 0＝緑・1以上＝赤（数と表に行なしの数）・3日前の数＝止まっている＝赤・数が無い＝分からない・#1608 に結ぶ", () => {
  const R = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === "switch_off_orphan")!;
  assert.ok(R && R.ledgerItem === 1608 && R.kb?.includes("67bee165"), "行と結び先");
  assert.equal(R.judge(green).state, "ok");
  const bad = R.judge({ ...green, switchOrphan: { value: 31, n: 266, day: "2026-12-23" } });
  assert.ok(bad.state === "bad" && /31本/.test(bad.why) && /266/.test(bad.why), bad.why);
  const stale = R.judge({ ...green, switchOrphan: { value: 0, n: 266, day: "2026-12-19" } });
  assert.ok(stale.state === "bad" && /止まっている/.test(stale.why), stale.why);
  assert.equal(R.judge({ ...green, switchOrphan: null }).state, "unknown");
  assert.equal(R.judge({ ...green, switchOrphan: undefined }).state, "unknown");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/switchOrphan: await switchOrphanFacts\(sb\)/.test(src) && /eq\("metric", "core:switch_off_orphan"\)/.test(src), "点検が quality_daily の数を読んで事実へ渡す");
  const si = readFileSync(join(__dirname, "..", "..", "self-improve.ts"), "utf8");
  assert.ok(/metric: "core:switch_off_orphan", value: so\.orphans\.length, n: so\.offNoTable/.test(si), "朝の self-improve が同じ名前で書く");
});

// 2026-12-31 統括役（台帳 #1608 の部品の2つ目）: 宙に浮いた物差し（書かれるのに書き手の外のコードが読まず、開いた台帳の行にも出ない族）の数
t("宙に浮いた物差し: 0＝緑・1以上＝赤（族の数と直近7日の族の数）・3日前の数＝止まっている＝赤・数が無い＝分からない・#1608 に結ぶ・訳に族の名を書かない", () => {
  const R = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === "metric_floating")!;
  assert.ok(R && R.ledgerItem === 1608 && R.kb?.includes("d746ec63") && R.kb?.includes("5b0ed51c"), "行と結び先");
  assert.equal(IMPROVE_FLOW_BOTTLENECKS.findIndex((x) => x.id === "metric_floating"), IMPROVE_FLOW_BOTTLENECKS.findIndex((x) => x.id === "switch_off_orphan") + 1, "宙に浮いたスイッチの次（#1608 の部品の順）");
  assert.equal(R.judge(green).state, "ok");
  const bad = R.judge({ ...green, metricFloating: { value: 8, n: 112, day: "2026-12-23" } });
  assert.ok(bad.state === "bad" && /8族/.test(bad.why) && /112/.test(bad.why), bad.why);
  const stale = R.judge({ ...green, metricFloating: { value: 0, n: 112, day: "2026-12-19" } });
  assert.ok(stale.state === "bad" && /止まっている/.test(stale.why), stale.why);
  assert.equal(R.judge({ ...green, metricFloating: null }).state, "unknown");
  assert.equal(R.judge({ ...green, metricFloating: undefined }).state, "unknown");
  // 訳・must・next に族の名を書かない＝台帳の自動の行の文が数えのつながり（「族:」・「族」の語）になって赤が揺れない
  for (const s of [bad.why, stale.why, R.judge(green).why, R.must, R.next, R.label]) assert.ok(!/(?<![A-Za-z0-9_])[a-z][a-z0-9_]*:[a-z*]/.test(s), s);
  for (const s of [bad.why, stale.why, R.judge(green).why]) assert.ok(!/(?<![A-Za-z0-9_])[a-z][a-z0-9]*_[a-z0-9_]+/.test(s), s);
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/metricFloating: await metricFloatingFacts\(sb\)/.test(src) && /eq\("metric", "core:metric_floating"\)/.test(src), "点検が quality_daily の数を読んで事実へ渡す");
  const si = readFileSync(join(__dirname, "..", "..", "self-improve.ts"), "utf8");
  assert.ok(/metric: "core:metric_floating", value: mo\.floating\.length, n: mo\.written/.test(si), "朝の self-improve が同じ名前で書く");
});
// 2026-12-31 作業員W2（#2061・統括役 12/31「日付だけは5つ目の形として数え、赤に入れてください」・KB e6d3fb79）
t("決めを引く形: どの持ち方にも当たらない問題 0＝緑・当たらない形がある＝赤（形の名前と問題の数・作っていない）・記録が無い／古い／読めない／時刻が無い＝赤（持ち主の止まり）・前の版＝？・読んでいない＝？・置き場所・結び先・読み", () => {
  const K = "gold_cite_forms_held";
  const g = st(green, K);
  assert.equal(g.state, "ok", g.why);
  assert.ok(g.why.includes("どの持ち方にも当たらない 0問") && g.why.includes("id 135・日付＋言葉 28・日付＋段 0・日付だけ 64・言葉だけ 3") && g.why.includes("1時間前の晩"), g.why);
  const base = green.goldCiteForms!, cf = base.citeForms!;
  const unheld = Array.from({ length: 48 }, (_, i) => `q${String(i + 1).padStart(3, "0")}`);
  const red = st({ ...green, goldCiteForms: { ...base, citeForms: { ...cf, unheldByForm: { ...cf.unheldByForm, "日付だけ": 46, "言葉だけ": 2 }, unheld, unreadForms: ["日付だけ", "言葉だけ"] } } }, K);
  assert.equal(red.state, "bad");
  assert.ok(red.why.includes("どの持ち方にも当たらない 48問（日付だけ 46・言葉だけ 2・q001,q002,q003,q004,q005,q006,q007,q008 ほか）") && red.why.includes("決めの頭8字"), red.why);
  assert.equal(red.ledgerItem, 2061, "赤は #2061 に結ぶ（新しい行を作らない）");
  assert.equal(stallTypeOf(red), "not_built", "当たらない形＝持ち方か頭8字をまだ作っていない");
  // 日付だけが1問でも当たらなければ赤（読む持ち方の無い形は数で隠さない）
  const one = st({ ...green, goldCiteForms: { ...base, citeForms: { ...cf, unheldByForm: { ...cf.unheldByForm, "日付だけ": 1 }, unheld: ["q900"], unreadForms: ["日付だけ"] } } }, K);
  assert.equal(one.state, "bad"); assert.ok(one.why.includes("どの持ち方にも当たらない 1問（日付だけ 1・q900）"), one.why);
  // 止まり（記録が無い・古い・読めない・時刻が無い）＝持ち主の止まり
  const stops: Array<[string, FlowFacts["goldCiteForms"], string]> = [
    ["記録が無い", null, "problem-decisions-retired.json"],
    ["古い", { ...base, at: new Date(NOW - 37 * 3_600_000).toISOString() }, "37時間前"],
    ["読めない", { at: null, citeForms: null, error: "problem-decisions-retired.json を読めない（壊れた）" }, "読めない"],
    ["時刻が無い", { ...base, at: null }, "時刻が無い"],
  ];
  for (const [name, fact, word] of stops) {
    const r = st({ ...green, goldCiteForms: fact }, K);
    assert.equal(r.state, "bad", name); assert.ok(r.why.includes(word), `${name}: ${r.why}`); assert.equal(stallTypeOf(r), "owner_stalled", name);
  }
  assert.equal(st({ ...green, goldCiteForms: { ...base, at: new Date(NOW - CITE_FORMS_STALE_H * 3_600_000).toISOString() } }, K).state, "ok", "ちょうど36時間は緑（越えたら赤）");
  assert.equal(st({ ...green, goldCiteForms: { ...base, citeForms: null } }, K).state, "unknown", "前の版の記録（citeForms なし）＝次の晩待ち");
  assert.equal(st({ ...green, goldCiteForms: undefined }, K).state, "unknown", "読んでいない");
  assert.equal(citeFormsVerdict(undefined, NOW).stall, undefined, "？に型を付けない");
  // 置き場所・結び先・決まりの元・数え方
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((x) => x.id);
  assert.equal(ids.indexOf(K), ids.indexOf("map_children_stale") + 1, "柱4 の子の後");
  assert.ok(ids.indexOf(K) < ids.indexOf(researchFlowId(RESEARCH_CHECKS[0])), "研究の型の行の前");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === K)!;
  assert.ok(row.kb?.includes("e6d3fb79") && row.owner === "作業員W2" && row.ledgerItem === 2061, "決まりの元・持ち主・結び先");
  for (const f of CITE_FORMS) assert.ok(row.must.includes(f), `must に形 ${f}`);
  assert.ok(row.must.includes(`${CITE_FORMS_STALE_H}時間`) && row.must.includes("problem-decisions-retired.json"), row.must);
  // 読み: ファイル1つ（無い＝null・壊れた＝error・中身＝at と citeForms）
  const dir = mkdtempSync(join(tmpdir(), "gold-cite-"));
  try {
    assert.equal(goldCiteFormsFacts(dir), null, "無い");
    writeFileSync(join(dir, "problem-decisions-retired.json"), "{壊れた");
    const broken = goldCiteFormsFacts(dir);
    assert.ok(broken && broken.error && broken.error.includes("読めない") && broken.citeForms === null, JSON.stringify(broken));
    writeFileSync(join(dir, "problem-decisions-retired.json"), JSON.stringify({ at: base.at, counts: {}, morning: "", reviews: [], datedCandidates: [], citeForms: cf, citeLine: "" }));
    const okFact = goldCiteFormsFacts(dir);
    assert.ok(okFact && okFact.at === base.at && okFact.error === null && okFact.citeForms?.citing === 196, JSON.stringify(okFact));
    writeFileSync(join(dir, "problem-decisions-retired.json"), JSON.stringify({ at: base.at, counts: {}, reviews: [] }));
    assert.equal(goldCiteFormsFacts(dir)?.citeForms, null, "前の版の記録は citeForms なし");
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/goldCiteForms: goldCiteFormsFacts\(\)/.test(src) && /readCacheJson\(cache, "problem-decisions-retired\.json"\)/.test(src), "collectFlowFacts で読む（ファイル1つ）");
});

// ── 2026-12-31 統括役（#1922）: 影で割れた番→試験の問題（shadow_split_to_exam） ──
t("影の取り込み: 記録が無い＝赤（出せていない）・古い／失敗／足す番が48時間残る＝赤（止まっている）・それ以外は緑で数を出す", () => {
  const NOWI = Date.parse("2026-12-31T03:00:00.000Z"); // JST 12/31 12:00
  const run = (at: string, o: Partial<IntakeRun> = {}): IntakeRun => ({ at, mode: "see", days: 7, groups: 15, add: 1, have: 2, doubt: 1, drop: 11, wrote: null, error: null, ...o });
  assert.equal(shadowIntakeVerdict(undefined, NOWI).state, "unknown");
  const none = shadowIntakeVerdict(null, NOWI);
  assert.equal(none.state, "bad"); assert.equal(none.stall, "not_shipped"); assert.ok(/回の記録が無い/.test(none.why));
  assert.equal(shadowIntakeVerdict(intakeFactOf([]), NOWI).state, "bad", "空の記録も赤");
  const old = shadowIntakeVerdict(intakeFactOf([run("2026-12-28T13:30:00.000Z", { add: 0 })]), NOWI);
  assert.equal(old.state, "bad"); assert.equal(old.stall, "owner_stalled"); assert.ok(/止まった/.test(old.why), old.why);
  const err = shadowIntakeVerdict(intakeFactOf([run("2026-12-31T00:10:00.000Z", { mode: "apply", error: "brain-exam-add --add-batch が失敗（1）" })]), NOWI);
  assert.equal(err.state, "bad"); assert.ok(/失敗/.test(err.why) && /足す/.test(err.why), err.why);
  // 足す番が 12/28 22:30 から続く（足す回なし）＝赤・12/30 22:30 からなら待つ（緑）
  const pend = shadowIntakeVerdict(intakeFactOf([run("2026-12-28T13:30:00.000Z"), run("2026-12-29T13:30:00.000Z"), run("2026-12-30T13:30:00.000Z", { add: 3 })]), NOWI);
  assert.equal(pend.state, "bad"); assert.ok(/足す番 3/.test(pend.why) && /--apply が無い/.test(pend.why), pend.why);
  const wait = shadowIntakeVerdict(intakeFactOf([run("2026-12-29T13:30:00.000Z", { add: 0 }), run("2026-12-30T13:30:00.000Z", { add: 1 })]), NOWI);
  assert.equal(wait.state, "ok"); assert.ok(/48時間まで待つ/.test(wait.why) && /違った番 15・足す 1・もう問題がある 2・迷う 1・落とす 11/.test(wait.why), wait.why);
  // 朝に足した後は残りなし（緑）
  const done = shadowIntakeVerdict(intakeFactOf([run("2026-12-29T13:30:00.000Z", { add: 2 }), run("2026-12-30T00:10:00.000Z", { mode: "apply", add: 2, wrote: 2 }), run("2026-12-30T13:30:00.000Z", { add: 0 })]), NOWI);
  assert.equal(done.state, "ok"); assert.ok(/足す番は残っていない/.test(done.why) && /最後に足した 12\/30 09:10/.test(done.why), done.why);
  assert.equal(SHADOW_INTAKE_STALE_HOURS, 48);
  // 2026-12-31 統括役（#1922）: 試す決めの欄の門で止まる番は 足す 0 でも残る＝48時間で赤・次の一手は --decision
  const gated = shadowIntakeVerdict(intakeFactOf([run("2026-12-28T13:30:00.000Z", { add: 0, gate: 1 }), run("2026-12-30T13:30:00.000Z", { add: 0, gate: 1 })]), NOWI);
  assert.equal(gated.state, "bad"); assert.ok(/足す番 1/.test(gated.why) && /試す決めの欄の門で止まる番 1/.test(gated.why) && /--decision=/.test(gated.why) && /門で止まる 1/.test(gated.why), gated.why);
  // 12/31 夕の型: 欄の無い古い足す回で 足す 1・書き戻し 0＝足した事にしない（前の見る回から数えて48時間で赤・足せなかった番 1）
  const zero = shadowIntakeVerdict(intakeFactOf([run("2026-12-28T13:30:00.000Z", { add: 1 }), run("2026-12-31T00:10:00.000Z", { mode: "apply", add: 1, wrote: 0 })]), NOWI);
  assert.equal(zero.state, "bad"); assert.ok(/足せなかった番 1/.test(zero.why) && /まだ足した回が無い/.test(zero.why), zero.why);
  // 門で止まる番が48時間以内なら待つ（緑）が、数は出す
  const gwait = shadowIntakeVerdict(intakeFactOf([run("2026-12-30T13:30:00.000Z", { add: 0, gate: 2 })]), NOWI);
  assert.equal(gwait.state, "ok"); assert.ok(/足す番 2 は/.test(gwait.why) && /門で止まる 2/.test(gwait.why), gwait.why);
  // 行が名簿にあり、台帳の #1922 に結ぶ・台本が事実を集める
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "shadow_split_to_exam");
  assert.ok(row && row.ledgerItem === 1922 && row.owner === "統括役");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/shadowIntake: shadowIntakeFacts\(\)/.test(src) && /readFileSync\(join\(dir, INTAKE_RUNS_FILE\), "utf8"\)/.test(src), "collectFlowFacts で回の記録を読む");
});

// ── 2027-01-01 統括役（#2183・KB ef2faeff）: 本番の影で負けたのに on（shadow_lost_but_on） ──
t("影の関所: 材料なし＝不明・on のまま負け（block）＝赤・負け気味だけ＝緑で名前を出す・自動の on も止める", () => {
  const tally = (lost: number, gained: number, n: number) => ({ n, gained, lost, offHits: lost, onHits: gained, firstAt: null, lastAt: null });
  assert.equal(shadowGateVerdict(undefined).state, "unknown");
  assert.equal(shadowGateVerdict(null).state, "unknown");
  assert.equal(shadowGateVerdict({ rows: 0, onLost: [], blocked: 0 }).state, "unknown", "影の行が0は関所が働かない＝不明（緑にしない）");
  const bad = shadowGateVerdict({ rows: 160, blocked: 3, onLost: [
    { name: "CONDITION_TIERS_BARE_UNITS", stage: "all", state: "block", tally: tally(2, 0, 6), why: "" },
    { name: "PREF_MAP_BRAIN", stage: "pct:50", state: "block", tally: tally(2, 0, 13), why: "" },
    { name: "CHECK_ORDER_GUIDE", stage: "all", state: "watch", tally: tally(1, 0, 2), why: "" },
  ] });
  assert.equal(bad.state, "bad"); assert.ok(/on のまま本番の影で負け 2本/.test(bad.why) && /PREF_MAP_BRAIN（pct:50・減 2・増 0）/.test(bad.why) && /負け気味 1本/.test(bad.why), bad.why);
  const ok = shadowGateVerdict({ rows: 160, blocked: 3, onLost: [{ name: "CHECK_ORDER_GUIDE", stage: "all", state: "watch", tally: tally(1, 0, 2), why: "" }] });
  assert.equal(ok.state, "ok"); assert.ok(/on のまま負けで手が要る物 0/.test(ok.why) && /負け気味 1本: CHECK_ORDER_GUIDE/.test(ok.why) && /段上げで上げない 3本/.test(ok.why), ok.why);
  // 2027-01-01 10時台 統括役（#2183 の決め ①②③）: 一部 on で本番と違うモデルの行も含めた負けは測り直し中（赤にしない）・all の mixed と prod の負けは赤・印が広い物は名前に出す
  const measuring = shadowGateVerdict({ rows: 160, blocked: 2, onLost: [
    { name: "PREF_MAP_BRAIN", stage: "pct:50", state: "block", tally: tally(2, 0, 13), why: "", basis: "mixed" },
    { name: "CONDITION_TIERS_BARE_UNITS", stage: "all", state: "watch", tally: tally(2, 0, 6), why: "", basis: "mixed", broadMark: "condition_tiers" },
  ] });
  assert.equal(measuring.state, "ok", measuring.why);
  assert.ok(/測り直し中 1本: PREF_MAP_BRAIN（pct:50・減 2・増 0・違うモデルも含む）/.test(measuring.why) && /負け気味 1本: CONDITION_TIERS_BARE_UNITS（all・減 2・増 0・違うモデルも含む・印が広い condition_tiers）/.test(measuring.why), measuring.why);
  const allMixed = shadowGateVerdict({ rows: 160, blocked: 1, onLost: [{ name: "SENT_X", stage: "all", state: "block", tally: tally(6, 0, 12), why: "", basis: "mixed" }] });
  assert.equal(allMixed.state, "bad", "all の mixed の負け＝影の新しい行が出ない＝測り直しの道が無い＝赤");
  const prodLost = shadowGateVerdict({ rows: 160, blocked: 1, onLost: [{ name: "P_X", stage: "pct:10", state: "block", tally: tally(3, 0, 5), why: "", basis: "prod" }] });
  assert.ok(prodLost.state === "bad" && /本番の provider/.test(prodLost.why), "本番の provider の行で負けは一部 on でも赤");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "shadow_lost_but_on");
  assert.ok(row && row.ledgerItem === 2183 && row.owner === "統括役" && (row.kb ?? []).includes("ef2faeff"));
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/shadowGate: await/.test(src) && /loadShadowHitRows\(sb\)/.test(src), "collectFlowFacts で影の行を読む");
  const night = readFileSync(join(__dirname, "..", "..", "audit-night-results.ts"), "utf8");
  assert.ok(/shadowBlocks\.get\(d\.switch\)/.test(night) && /applySkip\.shadow\.push/.test(night), "試験からの自動の on も影で負けた名を書かない");
  const load = readFileSync(join(__dirname, "..", "stage-up-candidates-load.ts"), "utf8");
  assert.ok(/stageUpCandidates\(rows, nowMs, rb, stageUpHold\(rows, process\.cwd\(\), nowMs\), gate\.blocks\)/.test(load) && /out\.shadowOnLost = gate\.onLost/.test(load), "段上げの候補に影の関所を渡す");
  assert.ok(/shadowGateOptsOf\(rows\)/.test(load) && /from\("shadow_targets"\)\.select\("switch_name,target_mark"\)/.test(load) && /created_at,provider/.test(load), "読み手が provider と対象の印を読み、関所に本番の送り先を渡す（#2183 ①②）");
  {
    const { attachShadowMarks, shadowGateOptsOf } = require("../stage-up-candidates-load") as typeof import("../stage-up-candidates-load");
    const marked = attachShadowMarks([{ switch_name: "A", off_hit: true, on_hit: false }, { switch_name: "B", off_hit: true, on_hit: true }, { switch_name: "C", off_hit: false, on_hit: false }],
      new Map([["A", "condition_tiers"], ["B", "condition_tiers"], ["D", "condition_tiers"], ["C", "own_mark"]]));
    assert.deepEqual(marked.map((r) => [r.switch_name, r.target_mark ?? null, r.mark_shared_n ?? null]), [["A", "condition_tiers", 3], ["B", "condition_tiers", 3], ["C", "own_mark", 1]], "印の共有の数は対象の表で数える（行に無い D も入る）");
    assert.equal(shadowGateOptsOf([{ switch_name: "BRAIN_PROVIDER_OPENAI", stage: "all" }]).prodProvider, "openai");
    assert.equal(shadowGateOptsOf([]).prodProvider, null, "表を渡さない呼び方（試験からの自動の on）は分けない＝今まで通り");
  }
});
// 2027-01-01 統括役（#2190 ②・KB 0145d1dc）: 作業員が統括役の OK・答えを待って12時間を越えた行（01/01 の本番の台帳の #1839・#1652 の形）
t("統括役の OK 待ち: 12時間を越えた行があれば赤（行・待った人・時間）・無ければ緑・読めなければ ？・型は持ち主の止まり", () => {
  const I = "conductor_ok_wait";
  const w = (id: number, waitBy: string, hours: number) => ({ id, owner: waitBy, stage: "todo", title: `行 ${id}`, waitAt: "2026-12-28T00:00:00Z", waitBy, hours, text: "統括役の OK 待ち" });
  const r = st({ ...green, conductorOkWait: [w(1839, "W1", 124), w(1652, "作業員W2", 97)] }, I);
  assert.equal(r.state, "bad");
  assert.ok(r.why.includes("2行") && r.why.includes("#1839（W1・124時間）") && r.why.includes("#1652（作業員W2・97時間）"), r.why);
  assert.equal(st({ ...green, conductorOkWait: [] }, I).state, "ok");
  assert.equal(st({ ...green, conductorOkWait: null }, I).state, "unknown");
  assert.equal(st({ ...green, conductorOkWait: undefined }, I).state, "unknown");
  assert.equal(stallTypeOf({ id: I, state: "bad", why: r.why }), "owner_stalled");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((x) => x.id === I)!;
  assert.equal(row.owner, "統括役");
  assert.ok(row.must.includes("12時間") && row.label.includes("12時間"), "線の時間は正本の数（CONDUCTOR_WAIT_HOURS）から");
});
t("統括役の OK 待ち: 読み口が台帳の全部の読み（pillarLedgerFacts の1回）を使い回して facts に渡す（DB を2回読まない・つなぎ忘れで ？ のままにしない）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/conductorOkWait: conductorWaits\(data, nowMs\)/.test(src), "pillarLedgerFacts の返り値");
  assert.ok(/conductorOkWait: pillarLedger \? pillarLedger\.conductorOkWait : null/.test(src), "facts に渡す");
  assert.ok(/select\("id,parent_id,stage,origin,title,owner,[^"]*next_step/.test(src), "台帳の全部の読みに next_step がある");
});
// 2027-01-01 作業員W2（#2199・統括役 01/01 7時台「残高の線（既定 $10）の🔴は、cost-record-watch と流れの点検に出す」）:
//   点検の台本が渡す残高の事実（<exam-cache>/cost-watch の控えを読むだけ・残高の口を叩かない・DB を読まない）
t("残高の線の事実: 係の関所の控えと費用の見張りの控えの新しい方・線は env・30時間より古い要約の答えは使わない・置き場が無ければ null", () => {
  const root = mkdtempSync(join(tmpdir(), "ds-bal-facts-"));
  try {
    const NOW = Date.parse("2027-01-01T08:00:00Z");
    assert.equal(localDsBalanceFacts(NOW, root, {}), null, "置き場（cost-watch）が無い＝null（行は ？）");
    const dir = join(root, "cost-watch");
    mkdirSync(dir);
    assert.deepEqual(localDsBalanceFacts(NOW, root, {}), { usd: null, at: null, lineUsd: 10, source: "読めた控えが無い", ask: null }, "控えが無い＝額も時刻も null・線は既定 $10");
    // 費用の見張りの控え（今朝の本物の3行の形）: 読めた最後の行。後ろの読めない行（status 0・壊れた行）は飛ばす
    writeFileSync(join(dir, "ds-balance.jsonl"), [
      '{"at":"2026-12-31T15:28:19.658Z","status":200,"usd":4.02}',
      '{"at":"2026-12-31T21:43:08.265Z","status":200,"usd":0}',
      '{"at":"2026-12-31T22:06:22.453Z","status":200,"usd":0}',
      '{"at":"2026-12-31T22:30:00.000Z","status":0,"usd":null}',
      "{壊れた行",
    ].join("\n") + "\n");
    const j = localDsBalanceFacts(NOW, root, { COST_WATCH_BALANCE_LOW_USD: "5" })!;
    assert.equal(j.usd, 0);
    assert.equal(j.at, "2026-12-31T22:06:22.453Z");
    assert.equal(j.lineUsd, 5, "線は env（COST_WATCH_BALANCE_LOW_USD）");
    assert.ok(j.source.includes("ds-balance.jsonl"), j.source);
    // 係の関所の控え（ds-balance-last.json）の読めた答えが新しければそちら（入金の後の読み・最後に叩いた回が読めなくても読めた答えを使う）
    writeFileSync(join(dir, "ds-balance-last.json"), JSON.stringify({ attempt: { at: "2027-01-01T07:50:00.000Z", status: 0, usd: null }, readable: { at: "2027-01-01T07:40:00.000Z", status: 200, usd: 25.5 } }));
    const l = localDsBalanceFacts(NOW, root, {})!;
    assert.equal(l.usd, 25.5);
    assert.equal(l.at, "2027-01-01T07:40:00.000Z");
    assert.ok(l.source.includes("ds-balance-last.json"), l.source);
    assert.equal(dsBalanceVerdict(l, NOW).state, "ok", "入金の後の読み（$25.50 ≥ 線 $10）は緑");
    // 関所の控えの方が古ければ見張りの控え（新しい方を選ぶ・置き場の順でない）
    writeFileSync(join(dir, "ds-balance-last.json"), JSON.stringify({ attempt: { at: "2026-12-31T20:00:00.000Z", status: 200, usd: 3 }, readable: { at: "2026-12-31T20:00:00.000Z", status: 200, usd: 3 } }));
    const o = localDsBalanceFacts(NOW, root, {})!;
    assert.equal(o.usd, 0);
    assert.equal(o.at, "2026-12-31T22:06:22.453Z");
    // 要約の答え（その日の確認事項の1行）: 30時間の内だけ・壊れていても止まらない
    writeFileSync(join(dir, "summary.json"), JSON.stringify({ at: "2027-01-01T06:45:00.000Z", ask: "足した（ds-topup-2027-01-01）" }));
    assert.equal(localDsBalanceFacts(NOW, root, {})!.ask, "足した（ds-topup-2027-01-01）");
    writeFileSync(join(dir, "summary.json"), JSON.stringify({ at: "2026-12-30T00:00:00.000Z", ask: "足した（古い）" }));
    assert.equal(localDsBalanceFacts(NOW, root, {})!.ask, null, "30時間より古い要約の答えは使わない");
    writeFileSync(join(dir, "summary.json"), "{壊れた");
    assert.equal(localDsBalanceFacts(NOW, root, {})!.ask, null, "要約が壊れていても止まらない");
    // 判定まで: 今朝の形（$0 ＜ 線 $10）は赤
    const r = dsBalanceVerdict(localDsBalanceFacts(NOW, root, {}), NOW);
    assert.equal(r.state, "bad");
    assert.ok(r.why.includes("$0.00") && r.why.includes("線 $10"), r.why);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
t("残高の線の事実: 点検の台本が facts に渡す（つなぎ忘れで ？ のままにしない）・口を叩かない", () => {
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/dsBalance: localDsBalanceFacts\(nowMs\)/.test(src), "collectFlowFacts の facts に dsBalance");
  assert.ok(!/api\.deepseek\.com|readDsBalance\(|fetchDsBalanceOnce\(/.test(src), "点検の台本は残高の口を叩かない（控えを読むだけ）");
});
// 2027-01-01 統括役（#2233 S1・KB 5e943e64・4ef50198）: 台帳の流入と流出・一度も進まない未着手
t("流入と流出・未着手: 作る > 閉じる＝赤・一度も進まない14日越え＝赤・読めない＝？・赤は #2233 に結ぶ・投げ出しの行のすぐ後", () => {
  const bal = { days: 7, created: 259, closed: 84, done: 60, dropped: 24, open: 1356, reopened: 0, redone: 0, perDay: [], overRun: 7 };
  const b = st({ ...green, ledgerBalance: bal }, "ledger_flow_balance");
  assert.equal(b.state, "bad"); assert.match(b.why, /3\.1倍/); assert.equal(b.ledgerItem, 2233);
  assert.equal(st(green, "ledger_flow_balance").state, "ok");
  assert.equal(st({ ...green, ledgerBalance: null }, "ledger_flow_balance").state, "unknown");
  const u = st({ ...green, untouchedTodo: [{ id: 1450, title: "作ったまま off の山", owner: "統括役", origin: "found_gap", ageDays: 9 }] }, "untouched_todo");
  assert.equal(u.state, "bad"); assert.match(u.why, /統括役 1/); assert.equal(u.ledgerItem, 2233);
  assert.equal(st(green, "untouched_todo").state, "ok");
  assert.equal(st({ ...green, untouchedTodo: undefined }, "untouched_todo").state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf("ledger_flow_balance"), ids.indexOf("abandoned_work_items") + 1, "投げ出しの行のすぐ後");
  assert.equal(ids.indexOf("untouched_todo"), ids.indexOf("ledger_flow_balance") + 1);
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/balance: ledgerFlowBalance\(data, nowMs\), untouched: untouchedTodos\(data, nowMs\)/.test(src), "台帳の頁の読み（pillarLedgerFacts）と同じ読みで数える＝新しい読みを足さない");
  assert.ok(/ledgerBalance: pillarLedger\?\.balance/.test(src) && /untouchedTodo: pillarLedger\?\.untouched/.test(src), "collectFlowFacts の facts に2つ");
});

t("放置の地図（#2234）: 数が新しく閉じる速さが追いつく＝緑・本番の名簿は指摘のやめる道が無い＝赤・入る＞閉じるが続く行列＝赤・読めない＝？・未着手の行のすぐ後・facts は本番の名簿で集める", () => {
  assert.equal(st(green, "backlog_map").state, "ok", st(green, "backlog_map").why);
  const real = st({ ...green, backlogMap: { ...green.backlogMap!, queues: BACKLOG_QUEUES } }, "backlog_map");
  assert.equal(real.state, "bad");
  assert.match(real.why, /竹内さんの指摘の帳面（owner_pointers）＝やめる・閉じる道が無い（#2237 で作る）/);
  const grow = new Map(green.backlogMap!.latest);
  grow.set("aix_suggestions", { day: "2026-12-23", snap: { ...greenSnap("aix_suggestions"), created: 15, reflected: 0, dropped: 0, overRun: 3 } });
  const g = st({ ...green, backlogMap: { ...green.backlogMap!, latest: grow } }, "backlog_map");
  assert.equal(g.state, "bad");
  assert.match(g.why, /AIX の提案（AI提案タブ）＝7日で入った 15・閉じた 0/);
  assert.match(g.why, /→#2238/, "赤は道を作る台帳の行に結ぶ");
  assert.equal(st({ ...green, backlogMap: undefined }, "backlog_map").state, "unknown");
  assert.equal(st({ ...green, backlogMap: null }, "backlog_map").state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf("backlog_map"), ids.indexOf("untouched_todo") + 1, "未着手の行のすぐ後");
  assert.equal(IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "backlog_map")!.ledgerItem, 2234);
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/backlogMap: await backlogMapFacts\(sb, nowMs\)/.test(src) && /queues: BACKLOG_QUEUES/.test(src), "facts は本番の名簿で集める");
});

t("自律の輪（#2236）: 自動のつなぎ目が今夜 on＝緑・本番の名簿で見張りが dry＝赤（門が閉じた物が先頭・ea6e70ef）・読めない＝？・放置の地図のすぐ後・facts は本番の名簿", () => {
  assert.equal(st(green, "loop_autonomy").state, "ok", st(green, "loop_autonomy").why);
  const latest = new Map([["watch:rollout", { day: "2026-12-23", detail: { mode: "dry" } }], ["auto_stage_refusals", { day: "2026-12-23" }], ["forecast:checked", { day: "2026-12-23" }], ["auto_final_check_queue", { day: "2026-12-23" }], ["miss_layer:coverage", { day: "2026-12-23" }]]);
  const real = st({ ...green, loopAutonomy: { junctions: LOOP_JUNCTIONS, latest } }, "loop_autonomy");
  assert.equal(real.state, "bad");
  assert.match(real.why, /^自律 2\/8・本番で悪化したら1段戻す: 門が閉じている（watch:rollout の mode=dry・要る on・竹内さんの決め ea6e70ef が届いていない）/);
  assert.match(real.why, /本番の数で pct:10→50→all に上げる: 証拠 auto_stage_up が一度も無い/); // 2027-01-02 W2: 段上げは竹内さんの決め a172936d で自動の形（決め待ちでない）
  assert.ok(!/竹内さんの決め待ち/.test(real.why), real.why);
  assert.equal(st({ ...green, loopAutonomy: undefined }, "loop_autonomy").state, "unknown");
  assert.equal(st({ ...green, loopAutonomy: null }, "loop_autonomy").state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf("loop_autonomy"), ids.indexOf("backlog_map") + 1, "放置の地図のすぐ後");
  assert.equal(IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "loop_autonomy")!.ledgerItem, 2236);
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/loopAutonomy: await loopAutonomyFacts\(sb, nowMs\)/.test(src) && /junctions: LOOP_JUNCTIONS/.test(src), "facts は本番の名簿で集める");
});

t("重要度の床（#2242）: 答えた行なし＝緑・実物（#996 型が並び 135＝帯の外・答えが来たのに竹内さん待ち・柱の外）＝赤・読めない＝？・柱の並べのすぐ後・facts は floorFacts", () => {
  assert.equal(st(green, "important_sunk").state, "ok", st(green, "important_sunk").why);
  const hit = (o: Partial<FloorHit>): FloorHit => ({ id: 996, place: "kid", pillar: 1783, via: null, qid: "57602ba9", answeredAt: "2026-12-28T03:00:00Z", stage: "todo", owner: "統括役", order: 135, idleDays: 4, inBand: false, later: false, ...o });
  const real = st({ ...green, importanceFloor: [hit({}), hit({ id: 666, stage: "waiting_owner", order: -40, inBand: true, idleDays: 5 }), hit({ id: 30, place: "off_pillar", pillar: null, order: null })] }, "important_sunk");
  assert.equal(real.state, "bad");
  assert.match(real.why, /竹内さんが答えた問いが指す開いた行 3本（柱の子 2・柱の子の下 0・柱の外 1）のうち沈み 3本/);
  assert.match(real.why, /#666（waiting_owner・統括役・答え 57602ba9 から 5日・答えが来たのに竹内さん待ち）/);
  assert.match(real.why, /#996（todo・統括役・答え 57602ba9 から 4日・並び 135＝床の帯の外）/);
  const inBand = st({ ...green, importanceFloor: [hit({ order: -40, inBand: true, idleDays: 1 }), hit({ id: 997, order: -39, inBand: true, idleDays: 9 })] }, "important_sunk");
  assert.equal(inBand.state, "ok", inBand.why);
  assert.equal(st({ ...green, importanceFloor: undefined }, "important_sunk").state, "unknown");
  assert.equal(st({ ...green, importanceFloor: null }, "important_sunk").state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf("important_sunk"), ids.indexOf("pillar_next_ranked") + 1, "柱の並べのすぐ後");
  assert.equal(IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "important_sunk")!.ledgerItem, 2242);
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/importanceFloor: await floorFacts\(sb, nowMs\)/.test(src), "facts は floorFacts");
});

t("決めがブレインに届く道（#2243）: 道が開き増えていない＝緑・実物（状況の表だけ 20行が off）＝赤・記録が無い＝赤・道なしが増えた＝赤・読めない＝？・床のすぐ後・facts は kbReachFacts", () => {
  assert.equal(st(green, "brain_decisions_reach").state, "ok", st(green, "brain_decisions_reach").why);
  const off = st({ ...green, kbReach: { ...green.kbReach!, latest: { ...green.kbReach!.latest!, detail: { ...green.kbReach!.latest!.detail, sitStage: "off" } } } }, "brain_decisions_reach");
  assert.equal(off.state, "bad");
  assert.match(off.why, /^状況の表だけで届く決め 20行が、BRAIN_PRIORITY_KB_SITUATION=off でブレインに届いていない/);
  assert.match(off.why, /道なし 59（7日前 60）/);
  const none = st({ ...green, kbReach: { latest: null, weekAgo: null } }, "brain_decisions_reach");
  assert.equal(none.state, "bad");
  assert.match(none.why, /core:kb_reach_gap が直近10日に無い/);
  const up = st({ ...green, kbReach: { ...green.kbReach!, weekAgo: { day: "2026-12-16", value: 40, n: 1000, detail: { none: 40 } } } }, "brain_decisions_reach");
  assert.equal(up.state, "bad");
  assert.match(up.why, /道なしが7日で 40→59 に増えた/);
  assert.equal(st({ ...green, kbReach: undefined }, "brain_decisions_reach").state, "unknown");
  assert.equal(st({ ...green, kbReach: null }, "brain_decisions_reach").state, "unknown");
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
  assert.equal(ids.indexOf("brain_decisions_reach"), ids.indexOf("important_sunk") + 1, "床のすぐ後");
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(/kbReach: await kbReachFacts\(sb, nowMs\)/.test(src), "facts は kbReachFacts");
  const si = readFileSync(join(__dirname, "..", "..", "self-improve.ts"), "utf8");
  assert.ok(/writeKbReachGap\(sb as never, kg\.summary, jstDay\(now\)\)/.test(si), "朝の --write が数を残す");
});
