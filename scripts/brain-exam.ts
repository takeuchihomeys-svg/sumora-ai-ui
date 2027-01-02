// scripts/brain-exam.ts — ブレインの試験（読み違えた実例の正解つきの問題を、今のブレインに全部解かせて点数を出す）
//
// 2026-10-08 竹内さん①「読み違えた実例を正解つきの『試験問題』にして、ブレインを直すたびに全部解かせ、前より悪くならないか確かめる」
//   問題: scripts/brain-exam/problems.json（scripts/brain-exam-add.ts が spec.json から作る・伏せた会話の写し＋台帳の写し＋正解）
//   解かせ方: 問題ごとに、その番の時点までの会話（伏せた物）を YUMA に未来の時刻で入れ、ブレインを回す。
//     手順は memory/test_protocol_brain.md どおり: YUMA だけ・共通の入口・同時1本（他の担当の写しが終わるまで待つ）・自分の行だけ消す・条件の行は戻す。
//     REPLAY_FLOOR_FILE で YUMA の過去の記録を読まない（messages は自分の印の行だけ）。日付は今日にずらす（曜日はそのまま）。時刻の「今」はその番の JST の時。
//   判定: ①道（返信／約束の種類／AIX の種類×ピッカー）は決まった計算（scripts/lib/brain-exam-score.ts）
//         ②依頼の一覧（asks）が答え方つきで入ったか・③言ってはいけない事を守ったか、は DeepSeek の判定（--no-judge で止める）
//   モデル: 既定は LLM_TEST_MODE=deepseek-all（ブレインも DeepSeek）。本番のブレイン（Claude）で回すのは LLM_TEST_FINAL_CLAUDE=1（場面ごとに1〜2回・--only か --per-type で絞る）。
//           判定はどちらでも DeepSeek を直に呼ぶ（費用はこのスクリプトも数えて出す）。11/29 から判定は llm_usage_logs にもその回の route の exam_judge の行で入る＝記録の中
//           （EXAM_JUDGE_USAGE_LOG=off の時だけ記録の外）。12/29 まで字は「記録の外」だった（足すと2回数える・#2037 12/29 に nmk1890-off 37行で確かめた）。
//
// 2026-10-09 竹内さん「テストの際ブレインの判断を邪魔している部分も調査」で見つかった試験の穴を直した（scripts だけ・app は触らない）:
//   ① 台帳: 問題の ledger（その番の時点の aix_usage_logs・sent_properties・property_pickups・estimate_records・viewings・viewing_history・sent_facts）を
//      YUMA に写す（場面の時刻へずらす・内覧の告知は送らない印・自分の id を控えて消す）。--no-ledger で止める
//   ② 本番と同じ2層: --layer=prod（既定）＝その番の前までの会話で全体の分析（戦略の層）→ 戦略・前回の AIX・前回の判断を渡して今回の発言の層。--layer=combined で旧（1回・戦略なし）
//   ③ 条件の行: 写した後に読み直して確かめる（前の実行の要約の書き戻しが遅れて混ざる）・線の表に無い表（deal_outcomes 等）の YUMA の行を数えて出す
//   ④ 3段の採点: 本質の道（LLM が最初に出した答え＝決まりで直される前）・最終の道（今まで）・下書き（--draft: 返信・2段が正解の問題だけ、
//      ブレインの答案を固定して generate-reply を同じプロセスで1回流し、下書きの道・依頼・言ってはいけない事を DeepSeek で判定）
//
// 実行（必ず両方の環境変数を付ける・.env.local には書かない）:
//   REPLAY_FLOOR_FILE=scripts/.replay-out/brain-exam-floor-<label>.json LLM_TEST_MODE=deepseek-all \
//     npx tsx --env-file=.env.local scripts/brain-exam.ts --label=base-ds [--draft] [--layer=prod|combined] [--no-ledger] [--only=q001,q002] [--types=出し切り] [--per-type=1] [--repeat=1] [--no-judge] [--baseline=<前の label>]
//   最後の Claude:  REPLAY_FLOOR_FILE=… LLM_TEST_FINAL_CLAUDE=1 npx tsx --env-file=.env.local scripts/brain-exam.ts --label=base-claude --per-type=1
//   結果だけ並べ直す（ブレインを回さない）: npx tsx --env-file=.env.local scripts/brain-exam.ts --report=<label> [--baseline=<label>]
//   2026-10-09 竹内さん承認（巡を速く）: --conv=auto|YUMA2〜YUMA5 で LINE につながっていないテスト専用の会話を使う（鍵のファイルで担当ごとに占有・
//     scripts/lib/test-conv-lease.ts）。線のファイル（REPLAY_FLOOR_FILE を付けなければ brain-exam-floor-<label>-<会話>.json を自動で）・条件の行の写しの控えも会話ごと。
//     --conv を付けなければ今まで通り YUMA。--only-type=<型> は --types= と同じ（関係する問題だけ回す）
// 結果: scripts/brain-exam/results/<label>.jsonl（問題×回）・<label>.summary.txt・<label>.meta.json（構成）。途中で止めても同じ label で続きから。
//
// 2026-10-15 竹内「テストの時 API 使いすぎてる。もっと質高く重点的に API も節約してテストを回す」（手順書 scripts/brain-exam/README.md）:
//   ① --baseline=main[@<ref>] … 「前」は main の commit×構成ごとに問題単位で取っておく（scripts/brain-exam/baseline/）。同じ問題は回さずに使い回し、
//      無い問題だけ main の作業ツリー（.claude/worktrees/brain-exam-main）で回して足す。--baseline-refresh で回し直し・--baseline-dry で計画だけ
//   ② LLM の要求と答えを録る（既定・scripts/.llm-cassette/）。--replay＝同じ要求は録った答え（変わった所だけ呼ぶ）／--replay=strict＝変わった所も呼ばずに止めて
//      「どこが変わったか」を出す（API 0回）。--no-record で録らない
//   ③ --stage=brain（ブレインまで・下書きを作らない）／--stage=draft（下書きまで＝旧 --draft）／--stage=auto（問題の stage → scripts/brain-exam/stage-by-type.json の型 → brain）
//   ④ 終わりに「新しく呼んだ・再生で済んだ・使い回した」の数と費用を出す（<label>.cost.json に問題ごと）
// 2026-10-15 夜 追加の4つ（scripts/brain-exam/README.md）: --stage=diff（直したファイルで段を選ぶ）／前の取り置きは main の「試験に効く所の中身」の鍵
//   （--baseline-key=commit で旧）／問題を全部の作業ツリーで共有（EXAM_SHARED_PROBLEMS=off）／--repeat-flaky（揺れる問題だけ繰り返す・揺れの記録は EXAM_FLAKE_RECORD=off）
// 2026-10-16 追加（scripts/brain-exam/README.md「RAG で選ぶ・並べ方・期限・設計知見との連動」）:
//   --select=rag [--select-n=12] [--select-q="言葉"] … 直したファイル・差分の言葉・変えた知見から関係する問題だけ（前に落ちた・新しい問題は必ず・分からない時は全部）
//   並べ方: 既定でキャッシュが効く順（段 → 前置きの印 → 型）。止める --order=as-is（EXAM_ORDER=as-is）。判定の前置き: --judge-prefix=rubric（EXAM_JUDGE_PREFIX=rubric・既定は旧の順）
//   --baseline-max-age=<日|off>（EXAM_BASELINE_MAX_AGE_DAYS・既定 7日）… main の取り置きが古ければ流し直す
//   --kb-rules=show|score|off（既定 show）… 決まりで判定できる知見の違反を出す／--link-kb=<知見 id|id8|title:題>,… … 通った問題を知見に結ぶ
// 2026-11-04 作業員1・指揮役の了承: EXAM_CONCURRENCY=<1〜6>（11/04 から既定 4・=1 で今まで通り）… node を増やさずに1つの処理の中で問題を並べる。
//   レーン＝テスト専用の会話（YUMA2〜YUMA5）1本・1問ずつ（同じ問題の回は同じレーンで順に）。会話の数で実際は4本まで（YUMA は使わない）。
//   process.env・録音の札・試験の時計はレーンごと（scripts/lib/exam-lane.ts）。DeepSeek 等の 429 を見たら問題の区切りで並べる数を1つ減らす
import { maskProblemScreening } from "./lib/exam-screening-mask";
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync, appendFileSync, existsSync, readdirSync, mkdirSync, copyFileSync, unlinkSync } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import { execSync, execFileSync, spawnSync } from "node:child_process";
import { basename, dirname, join, resolve } from "node:path";
import { setupLlmTest, YUMA, type LlmTestHarness } from "./lib/llm-test-harness";
import { readTestRun } from "../app/lib/llm-test-mode"; // 2026-12-25 作業員W2（#1680）: 入口（setupLlmTest）の前に最後の Claude の回かを読む
import { SPARE_NOW_ENV, SPARE_PROBLEMS_ENV, SPARE_NONE, assignedSpareProblems, spareAssignMode, spareNowValue, spareProblemsEnvValue, sparePerRepMax } from "../app/lib/exam-spare-problem"; // 2026-12-25 作業員W2（#1680 ③）: OpenAI の余りの送り先を問題ごとに
import { acquireTestConversation, type TestConvLease } from "./lib/test-conv-lease";
import { shiftExamText, examShiftDays, shiftRowTexts, shiftLedgerTextOn } from "./lib/brain-exam-dates";
import { examStageFromProblemMode, loadWatchStatusMap, problemConvStatus } from "./lib/exam-stage-from-problem";
import { planStopOnDiffOn, planRepDiffers } from "./lib/exam-night";
import { brainPathCode, judgePath, problemScore, primaryAskIndex, rateByType, aixFamily, judgeCurrentProperty, normalizeDraftCode, judgeFirstPick, type BrainExamOutput, type ProblemScore, type PathCode } from "./lib/brain-exam-score";
import { similarity } from "../app/lib/property-name-match";
import { autoReplyHintOf } from "../app/lib/reply-hint-auto";
import type { ExamProblem, LedgerRow } from "./brain-exam-add";
import { examSipImageUrl, filterSipRows, sipBaseExcludeOf, sipExcludePrefixes } from "./lib/exam-ledger-sip";
import { textFromEmployeeIds, stageWithTextFrom, textJudgeForScore, type TextFromSpec } from "./lib/exam-text-from";
import { checkTaskInsertRows, examLedgerCheckTasksOn } from "./lib/exam-ledger-check-tasks";
import { filledRowsOf } from "./lib/exam-filled";
import { decideStageFromDiff, examVersionKey, examStageKeys, STAGE_KEY_VERSION } from "./lib/exam-scope";
import { fillProblemsFromShared, publishProblems, sharedProblemsEnabled, SHARED_PROBLEMS_DIR } from "./lib/exam-problems-store";
import { atomicWriteJson } from "./lib/exam-shared-file";
import { mergeBaseProblems, problemsArrayOf, baseMergeOn } from "./lib/exam-base-problems";
import { examRefusalLine, baseNowGate, nightStartMs } from "./lib/exam-cost-gate";
import { cassetteStats as cassetteStatsNow, pinsFromRows, examCacheRoot, layer1SameAnswerOn, type CallRef, type InputDiff } from "./lib/llm-cassette";
import { examContextText, examProdLayerOk } from "./lib/exam-after-ours";
import { examEnvFingerprintVsBase, defaultEnvOf, baseDotenvOf, underlayOf, formatEnvFp, envFpMismatchNote, fpStageNamesOf } from "./lib/exam-env-fp";
import { prefMapSeedMode, seedFpText, seedConditionTiers, stripExamSeed, isExamSeeded } from "./lib/exam-pref-map-seed"; // 2026-12-09 作業員C: 試験の地図の種（EXAM_PREF_MAP_SEED=columns）
/** 本当に呼んだ LLM の回数（判定＝名札なしの DeepSeek 直を除く＝ブレイン・下書きの分）。揺れの記録の「独立に回したか」に使う */
function nonJudgeReal(): number { const st = cassetteStatsNow(); if (!st) return 0; return st.total.real - (st.byAction.get("(名札なし)")?.real ?? 0); }
import { formatLinks, orderForCache, topLinks, type KbLink } from "./lib/exam-rag";
import { ruleJudge, lazySafeSkip, baseRepTally } from "./lib/exam-brain";
import { judgeCallUsd, examSpentUsd, childSpentUsd } from "./lib/exam-spent-usd"; // 2026-12-29 作業員W2（#2037）: 判定の額は本当の今・判定を2回数えない
import { realNow as realNowMs } from "./lib/exam-clock"; // 2026-12-29 作業員W2（#2037）: 費用の時刻は試験の時計（仮の今）でなく本当の今
import { judgeCallId, makeDbElseLocal } from "./lib/script-usage-record"; // 2026-12-27 作業員W2（#600）: 判定の費用は DB と手元のどちらか1つに
import { calibFp, tierTagsOf } from "./lib/judge-calibration"; // 2026-12-27 作業員W2（#1931）: 判定の係の較正の印（採点の鍵と同じ関数）・判定の段の印（記録だけ）
import { calibNetHitsOf, criteriaTextOf, judgeScreeningNote, judgeScreeningSkip } from "./lib/exam-judge-screening-net"; // 2026-12-27 作業員W2（#1931・統括役 12/27 13:50）: 判定の出口の審査の事情の網
import { checkKbRules, kbRulesMode, type KbRuleHit } from "./lib/exam-kb-rules";
import { currentCodeKey, flakeEnabled, flakeVerdict, readObs, recordObs, shouldRunRep, skipNoRegressionOn, noRegressionPossible, repsOnlyIfDifferOn, firstTwoSameAsBase, repsOneIfSameOn, firstSameAsUnanimousBase, passPathOf, type PassPath, sigOfRow, pathSigOfRow, majoritySigOfRow, majoritySettled, majorityEarlyStopOn, judgeMajoritySettled, confirmJudgeMerge, type JudgeVote, type FlakeVerdict } from "./lib/exam-flake";
import { AsyncLocalStorage } from "node:async_hooks";
import { currentLane, makeLane, runInLane, readConcurrency, installLaneEnvProxy, LaneLimiter, runLanes, splitRepsOn, planLaneUnits, type ExamLane } from "./lib/exam-lane";
import { installDbThrottle } from "./lib/db-throttle.cjs";
import type { ReplayFloor } from "../app/lib/test-replay-floor";
import { examPickupNameLateOn, splitPickupNames } from "./lib/exam-pickup-copy";
import { examRealGapsOn, gapSceneTimesByDay } from "./lib/exam-scene-times";
import { planFromMeta, planMessages, afterAixReplyBrief, afterAixDraftHint, type PlanAsk } from "../app/lib/two-message-plan";
import { verifyCopy, type CopyVerdict } from "./lib/exam-copy-check";
import { isNoLineTestConversation, isTestOnlyConversation, NO_LINE_TEST_CONVERSATIONS } from "../app/lib/test-conversations";
// 2026-11-05 作業員8（弱い所 314・統括役の了承の 1）: 試験の入力を決まった形に（時計を問題ごとに固定・本番 DB の育つ材料をその日の写しに固定）
import { frozenSceneNow, frozenClockOn, frozenClockAllOn, dbSnapshotOn, installDbSnapshot, keyedMissOf, snapshotDay, examClockAnchorOn, CLOCK_ANCHOR_LAG_MS, type SnapshotStats } from "./lib/exam-frozen-input";
import { markNearRan, snapDayOf } from "./lib/exam-near-prep";
import { mergeMatMiss, reportMatMissGuard, reportMatMissOn, runMatMissOf } from "./lib/exam-report-matmiss";
import { decideBasePin, defaultOnFromSubjects, touchesExam, nightPinUpdate, type NightlyRecord } from "./lib/exam-base-pin";
import { essenceOverride } from "./lib/exam-essence";
import { readLedger, rowFromReusedId } from "./lib/exam-id-ledger";
import { overBudget, capUsdOf } from "./lib/exam-plan";
import { wantSeqOf, brainSeqOf, rawSeqOf, sendSeqSummary, type SeqRow, type SeqBrain } from "./lib/send-seq-score";
import { examFitCount, examFitLine, type FitSpec } from "./lib/exam-fit";
/** 2026-11-05 F2 の確かめ（既定 on・止める EXAM_COPY_CHECK=off） */
const examCopyCheckOn = () => (process.env.EXAM_COPY_CHECK ?? "").trim().toLowerCase() !== "off";

// 2026-12-26 作業員W2（台帳 #1682 ②・統括役の決め 12/26 ③）: 別の問題の置き場を渡す口 --problems=<path> の1つだけ（既定は今のまま problems.json・scripts/lib/exam-problems-file.ts）。
//   付けた時は その置き場の問題だけを読む（共有の置き場・spec.json は見ない・場面の印の門 dropScenePii は通す）。--baseline・--select とは一緒に使わない（main の頭で断る）
import { DEFAULT_PROBLEMS_FILE, problemsFileOf } from "./lib/exam-problems-file";
import { examCopyLine } from "./lib/exam-copy-line"; // 2026-12-29 作業員W2（#2036 ②）: 回ごとの写した通の1行
const PROBLEMS_PICK = problemsFileOf(process.argv.slice(2));
const PROBLEMS_FILE = DEFAULT_PROBLEMS_FILE;
import { filterGateExcluded, readGateExcluded } from "./lib/exam-application-gate";
import { problemSceneMaterial, scenePiiGateOn } from "./lib/exam-scene-pii";
import { examLearnLines, examLearnMarksOf, type LearnProblem, type LearnSpec } from "./lib/exam-learn-block"; // 2027-01-02 作業員W1（#2283 の子・KB 599027c6）: 外れから学ぶの塊
const SPEC_FILE = "scripts/brain-exam/spec.json";
const RESULTS_DIR = "scripts/brain-exam/results";
const PREFIX = "bexam-";
const args = process.argv.slice(2);
// 2026-12-24 作業員W2（台帳 #1631・12/23 23時台に手元の DB の要求 51,966本/時で本番の 5xx 122本・その大半がこの台本の4レーン）:
//   DB の要求を数え、回の頭で手元の全部の直近5分が EXAM_DB_RPS×300本（既定 1,800本＝1時間 21,600本）以上なら下がるまで待つ（最長10分）。
//   回の中は1本ごとに待たせない（noRequestWaits・ブレインの材料の 4〜8秒の競争を本番と同じに保つ）。
//   係の子は NODE_OPTIONS で先に包まれている（ここは同じ口を返す）・作業員が直に流す時はここで包む。写し（installDbSnapshot）はこの外側＝写しに当たった読みは数えない。止める: EXAM_DB_THROTTLE=off／EXAM_DB_RPS=0
const DB_THROTTLE = installDbThrottle({ env: process.env, dir: String(process.env.EXAM_DB_THROTTLE_DIR ?? "").trim() || join(examCacheRoot(), "db-reads") });
DB_THROTTLE?.noRequestWaits();
if (!String(process.env.EXAM_SEARCH_AUDITS_FILE ?? "").trim() && existsSync(join(examCacheRoot(), "search-audits", "problem-search-audits.json"))) process.env.EXAM_SEARCH_AUDITS_FILE = join(examCacheRoot(), "search-audits", "problem-search-audits.json"); // 2026-12-28 作業員W1（#1759 ②・統括役 OK）: 条件の地図の横のファイル（scripts/exam-search-audits-build.ts が作る）がある時だけ場所を置く（読むのは app/lib/condition-map-brain の試験の回だけ）
/**
 * 2026-10-15 ③ 問題を読む。手元の problems.json が今の正解（spec.json）と違う問題・手元に無い問題（手元の problems.json が無い時か --only で名指しした時）は
 *   全部の作業ツリーで共有する置き場（.claude/exam-cache/brain-exam-problems）の同じ正解の物を使い、手元の problems.json を書き直す（.gitignore）。
 *   手元の今の正解の問題は共有の置き場に置く（他の担当が DB から作り直さない）。止める: EXAM_SHARED_PROBLEMS=off
 */
let problemsCache: ExamProblem[] | null = null;
/** 2026-12-24 W2（q729）: 場面に印の残る問題を外す（id だけ出す・本文は出さない） */
function dropScenePii(ps: ExamProblem[]): ExamProblem[] {
  if (!scenePiiGateOn()) return ps;
  const piiHit = new Set(ps.filter((p) => problemSceneMaterial(p).length > 0).map((p) => p.id));
  if (piiHit.size) console.warn(`⚠ 問題: 場面に申込の書類・個人の値の印が残る ${piiHit.size}問（${[...piiHit].join(",")}）は回さない（作り直す: scripts/brain-exam-add.ts --rebuild --only=${[...piiHit].join(",")} --fresh・共有の置き場の写しも）`);
  return piiHit.size ? ps.filter((p) => !piiHit.has(p.id)) : ps;
}
function loadProblems(): ExamProblem[] {
  if (problemsCache) return problemsCache;
  // 2026-12-26 作業員W2（#1682 ②）: 別の置き場（--problems）は その問題だけ・場面に印の残る問題は回さない（下の門と同じ）・無い置き場は止める（黙って0問にしない）
  if (PROBLEMS_PICK.path) {
    if (!existsSync(PROBLEMS_PICK.path)) throw new Error(`問題の置き場が無い（--problems=${PROBLEMS_PICK.path}）`);
    return (problemsCache = dropScenePii(JSON.parse(readFileSync(PROBLEMS_PICK.path, "utf8")) as ExamProblem[]));
  }
  const local = existsSync(PROBLEMS_FILE) ? JSON.parse(readFileSync(PROBLEMS_FILE, "utf8")) as ExamProblem[] : [];
  // 2026-12-24 W2（q729）: 共有の置き場を使わない道（EXAM_SHARED_PROBLEMS=off・spec が無い）でも、場面に印の残る問題は回さない（下の門と同じ）
  if (!sharedProblemsEnabled() || !existsSync(SPEC_FILE)) return (problemsCache = dropScenePii(local));
  const spec = JSON.parse(readFileSync(SPEC_FILE, "utf8")) as Array<Record<string, unknown>>;
  const only = arg("only").split(",").filter(Boolean);
  const r = fillProblemsFromShared<ExamProblem>(spec, local, { addMissing: (id) => !local.length || only.includes(id) });
  if (r.changed) {
    atomicWriteJson(PROBLEMS_FILE, r.problems, true);
    console.log(`問題: 共有の置き場から ${r.fromShared.length}問（${r.fromShared.slice(0, 8).join(",")}${r.fromShared.length > 8 ? "…" : ""}）を使った（${SHARED_PROBLEMS_DIR}）`);
  }
  if (r.staleKept.length) console.warn(`⚠ 問題 ${r.staleKept.join(",")} は手元の problems.json が今の正解と違う（共有にも無い）→ 古いまま使う。作り直す: scripts/brain-exam-add.ts --rebuild --only=${r.staleKept.join(",")}`);
  if (r.missing.length) console.warn(`⚠ 問題 ${r.missing.join(",")} が無い（手元にも共有にも）。作る: scripts/brain-exam-add.ts --rebuild --only=${r.missing.join(",")}`);
  try {
    const specIds = new Set(spec.map((s) => String(s.id))), stale = new Set(r.staleKept);
    const n = publishProblems(r.problems.filter((p) => specIds.has(p.id) && !stale.has(p.id)) as unknown as Array<Record<string, unknown>>);
    if (n) console.log(`問題: 共有の置き場に ${n}問を置いた（他の作業ツリーが作り直さない）`);
  } catch (e) { console.warn("問題を共有の置き場に置けない:", String(e)); }
  // 2026-11-21 作業員H（41dadfe6・従業員の番の問題を spec から外した）: 手元の problems.json に spec に無い問題が残っていても回さない（作業ツリーごとの古い写し）
  const inSpec = new Set(spec.map((s) => String(s.id)));
  const outOfSpec = r.problems.filter((p) => !inSpec.has(p.id)).map((p) => p.id);
  if (outOfSpec.length) console.log(`問題: spec に無い ${outOfSpec.length}問（${outOfSpec.slice(0, 8).join(",")}${outOfSpec.length > 8 ? "…" : ""}）は回さない（外した問題・古い写し）`);
  // 2026-11-21 作業員H（#450・統括役）: 正解が従業員の番の問題（spec の writer:"employee"）は合否の数えに入れない＝--include-employee の時だけ回す（依頼の --only に入っていても数えない）。
  //   竹内さんの番が見つかったら差し替え、竹内さんの答え（owner_questions）で正解を決め直す
  const employeeIds = new Set(spec.filter((s) => s.writer === "employee").map((s) => String(s.id)));
  const skipEmployee = r.problems.filter((p) => inSpec.has(p.id) && employeeIds.has(p.id) && !process.argv.includes("--include-employee")).map((p) => p.id);
  if (skipEmployee.length) console.log(`問題: 正解が従業員の番の ${skipEmployee.length}問（${skipEmployee.join(",")}）は数えない（writer:employee・回す時は --include-employee）`);
  // 2026-12-24 W2（q729・統括役 12/24）: 送る前の最後の門＝場面（context）に申込の書類・個人の値の印が残る問題は回さない（DeepSeek・Claude に渡さない）。
  //   作る時の切り（brain-exam-add）を通らずに入った通（q729 の古い引用の写し・共有の置き場や古い作業ツリーの写し）も止める。印は作る時の切りと同じ物差し。止める EXAM_SCENE_PII_GATE=off
  return (problemsCache = dropScenePii(r.problems.filter((p) => inSpec.has(p.id) && !skipEmployee.includes(p.id))));
}
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
// 2026-11-06 弱い所 305（作業員7・統括役の決め ②）: AIX を送った後の返信の下書きの再生。none＝今（指定なし）／hint＝自動の下書き（afterAixDraftHint）。
//   ブレインが AIX の番でも下書きを作り、竹内さんの送った AIX（staffText の【AIX】の通）を会話の後ろに足す（本番で AIX の後に作る時と同じ並び）
const AFTER_AIX_DRAFT = ((args.find((a) => a.startsWith("--after-aix-draft="))?.split("=")[1] ?? "") as "" | "none" | "hint");
// 2026-12-10 作業員C（作業員D の頼み・REPLY_HINT_RESPECT_SAID の試験）: ✨（返信ヒント付き）の下書きを試すため、問題ごとの replyHint を固定で渡す。
//   --reply-hint-file=<json: { "<問題id>": "ヒントの文", "*": "全部の問題に" }>。無い問題は渡さない（今まで通り）
const REPLY_HINTS: Record<string, string> = (() => { const f = arg("reply-hint-file"); if (!f) return {}; const j = JSON.parse(readFileSync(f, "utf8")) as Record<string, unknown>; return Object.fromEntries(Object.entries(j).filter(([, v]) => typeof v === "string" && v.trim()).map(([k, v]) => [k, String(v)])); })();
const replyHintFor = (id: string): string => REPLY_HINTS[id] ?? REPLY_HINTS["*"] ?? "";
// 2026-10-21 確かめる人: 「--report」（= なし）は読まれず、結果を並べるつもりが既定の会話 YUMA で試験を流していた → --report だけなら --label の結果を並べる（label も無ければ止める）
const REPORT = arg("report") || (flag("report") ? arg("label") : "");
if (flag("report") && !REPORT) throw new Error("--report は --report=<label>（または --label=<label> と一緒に）で使う（試験は流さない）");
const LABEL = arg("label", REPORT);
const ONLY = arg("only").split(",").filter(Boolean);
const TYPES = (arg("types") || arg("only-type")).split(",").filter(Boolean);
// 2026-10-09: テスト用の会話（既定 YUMA・--conv=auto|YUMA2〜YUMA5）。main で鍵を取ってから決まる
const CONV_ARG = arg("conv");
// 2026-11-04 作業員1・指揮役の了承: EXAM_CONCURRENCY>1 で、1つの処理の中でレーン（テスト専用の会話 YUMA2〜YUMA5 を1本ずつ）に分けて並べる（scripts/lib/exam-lane.ts）。
//   会話・控え・写しはレーンごとの物（LaneLocal）。S() は今のレーンの物、レーンの外（既定 1）は L0＝今までの1本の物＝今と同じ動き
const CONCURRENCY = readConcurrency(process.env);
const PER_TYPE = Number(arg("per-type", "0"));
// 10/09: --majority＝ブレインも判定も3回の過半数（関所の既定にする。--repeat / --judge-repeat で上書き）
const MAJORITY = flag("majority");
const REPEAT = Math.max(1, Number(arg("repeat", MAJORITY ? "3" : "1")));
const JUDGE_REPEAT = Math.max(1, Number(arg("judge-repeat", MAJORITY ? "3" : "1")));
const NO_JUDGE = flag("no-judge");
// 比べる「前」の label。--baseline=main の時は main の版の取り置きから組み立てた label に置き換える（prepareMainBaseline）
let BASELINE = arg("baseline");
// 2026-10-21 竹内さん「試験の次の節約（質は落とさない）」①入力の差: main の答えの行に残した呼び出しの控え（llmCalls）と、今の版の要求（pk）が同じなら main の答えを使う（呼ばない）。
//   on（既定）＝同じ段は main の答え・違った段から本当に呼ぶ／plan＝呼ばない下見（同じ問題×回の答案だけ書く・違う問題は書かずに <label>.inputdiff.json に段を残す）／off＝旧
const INPUT_DIFF: "on" | "plan" | "off" = (() => { const v = (arg("input-diff") || process.env.EXAM_INPUT_DIFF || "on").trim().toLowerCase(); return v === "off" ? "off" : v === "plan" ? "plan" : "on"; })();
let baselineReuse: { reused: number; ran: number; reusedUsd: number; commit: string; dir: string; carried?: number; deferred?: number; childUsd?: number; childRuns?: string[]; pinned?: string | null } | null = null;
let flakeSkip: { n: number; byVerdict: Record<string, number> } | null = null; // 2026-10-15 ④ --repeat-flaky で省いた回
const GAP_MS = Number(arg("gap-ms", "2000"));
const LAYER = arg("layer", "prod") === "combined" ? "combined" : "prod";
const USE_LEDGER = !flag("no-ledger");
// 2026-10-15 ③ 回す所を絞る: --stage=brain|draft|auto（--draft は --stage=draft と同じ）。auto は問題ごと（spec の stage → stage-by-type.json の型 → brain）
const STAGE_ARG = arg("stage", flag("draft") ? "draft" : "auto");
// 2026-10-15 ① --stage=diff: origin/main との分かれ目から変わったファイルを、試験が読むコードの線で分けて段を決める（分からない時は両方＝draft）
const STAGE_DECISION = STAGE_ARG === "diff" ? decideStageFromDiff(".") : null;
const STAGE: "brain" | "draft" | "auto" = STAGE_DECISION ? STAGE_DECISION.stage : STAGE_ARG === "draft" ? "draft" : STAGE_ARG === "brain" ? "brain" : "auto";
// 2026-10-15 ④ --repeat-flaky: --repeat=N（--majority）の時、揺れる問題だけ N 回・安定した問題は1回（1回目がいつもと違えば N 回まで）・分からない問題は2回
const REPEAT_FLAKY = flag("repeat-flaky");
// 2026-11-05 作業員8（統括役の了承の 5）: 前（main）を作る子の回数も揺れの記録で決める（安定な問題は1回）。11/04〜05 の子は 1問4回が費用の 77%・4回とも同じ答えが 139以上。
//   親は子に --repeat-flaky を渡し、回が足りない取り置きも「揃った」（complete）として使う。構成の鍵に repeatFlaky が入る＝1回だけ作り直し。止める: EXAM_BASE_REPEAT_FLAKY=off
const BASE_FLAKY = process.env.EXAM_BASE_REPEAT_FLAKY !== "off";
// 2026-10-16 RAG で選ぶ（--select=rag）・キャッシュが効く並べ方（既定・--order=as-is で旧）・判定の前置き（--judge-prefix=rubric）・設計知見の決まりの採点
const SELECT = arg("select");
const SELECT_N = Math.max(1, Number(arg("select-n", "12")) || 12);
const ORDER = (arg("order") || process.env.EXAM_ORDER || "cache").trim() === "as-is" ? "as-is" : "cache";
const JUDGE_PREFIX_ARG = (arg("judge-prefix") || process.env.EXAM_JUDGE_PREFIX || "").trim();
// 10/20 COST④ 判定の並び: as-is（旧・既定）／rubric（決まりが先頭）／stable（場面 → 決まり → 答案）。判定の段（tier）は rubricFirst を明示して並びを変える
// 2026-10-23 実測（--judge-compare・同じ50件）: 並びを変えると合否が変わる（stable 39/50＝78%・rubric 38/50＝76%・主な依頼の食い違い 11〜12）＝判定の物差しが変わる。
//   入力のキャッシュも as-is が一番当たる（同じ問題の2つ目 97%・stable 46%・rubric 34%）→ 既定は as-is のまま（昔の結果と比べられる）
const JUDGE_ORDER: "as-is" | "rubric" | "stable" = JUDGE_PREFIX_ARG === "rubric" ? "rubric" : JUDGE_PREFIX_ARG === "stable" ? "stable" : "as-is";
const judgeOrderOf = (rubricFirst: boolean | undefined): "as-is" | "rubric" | "stable" => rubricFirst === true ? "rubric" : rubricFirst === false ? "as-is" : JUDGE_ORDER;
const KB_RULES_MODE = kbRulesMode(arg("kb-rules"));
const LINK_KB = arg("link-kb").split(",").map((s) => s.trim()).filter(Boolean);
// 2026-10-17 試験のブレイン（scripts/exam-brain.ts・scripts/lib/exam-brain.ts）から使う口（付けなければ今まで通り）:
//   --reps-file=<絶対パスの json {id: 回数}> … 問題ごとの回数を試験のブレインが決める（--repeat が上限・--repeat-flaky の決め方の代わり）
//   --judge=lazy … 道が既に外れ（合格は決まりで✕）・本質の道も決まりで出る時は判定（DeepSeek）を呼ばない（合否・道は同じ・依頼の数は道が合った問題だけ）
//   --baseline-only … 前（main）の取り置きを作るだけ（本番に入れた版の答えを夜中に取り置く口）
//   EXAM_STOP_FILE=<path> … このファイルができたら次の問題の前で止める（途中で止める・片付けはいつも通り）。
//     2026-11-04 作業員1（統括役の了承 (c)）: main の子（前を作る）も見る＝子は問題の区切り（次の問題の1回目の前）で止まり、親は全部の回が揃った問題だけ取り置く。
//     親は前を作る塊の間・他の担当の前を待つ間・main の作業ツリーが空くのを待つ間にも見て、残りは次の回（-r）に回す（取り置いた前は -r が使い回す）
//   EXAM_JUDGE_MODEL=<model> … 判定のモデル（既定は DEEPSEEK_MODEL か deepseek-v4-pro・ブレインを flash にした時も判定はそろえる）
const REPS_OF: Record<string, number> | null = (() => { const f = arg("reps-file"); if (!f) return null; try { return JSON.parse(readFileSync(f, "utf8")) as Record<string, number>; } catch (e) { throw new Error(`--reps-file が読めない: ${String(e)}`); } })();
const JUDGE_LAZY = arg("judge") === "lazy";
// 2026-12-02 作業員L 2代目（統括役の決め (d) 案B）: --judge=lazy-safe＝前でも全部の回で外れた問題の、道が外れた回だけ判定を呼ばない（lazySafeSkip）。
//   構成の鍵には入れない（前を作る回は --baseline が無い＝飛ばさない＝取り置きは今までと同じ）
const JUDGE_LAZY_SAFE = arg("judge") === "lazy-safe";
const JUDGE_MODEL = (process.env.EXAM_JUDGE_MODEL ?? "").trim();
const STOP_FILE = (process.env.EXAM_STOP_FILE ?? "").trim();
const IS_BASELINE_CHILD = process.env.BRAIN_EXAM_BASELINE_CHILD === "1";
// 2026-11-06 作業員8（--cap-usd が依頼に残らず止まる保証が無かった）: EXAM_MAX_USD（係が依頼の --cap-usd から渡す）に、使った額（呼んだ分＋判定＋前を作った子）が届いたら止める印と同じく次の問題の前で止める
const MAX_USD = capUsdOf();
let budgetNoted = false;
// 2026-12-29 作業員W2（#2037 (C)）: 判定の fetch も録音を通る＝録音の「新しく呼んだ」に判定が入っている。録音がある回は録音だけ（旧は判定を足して2回数えた・scripts/lib/exam-spent-usd.ts）
const spentUsdNow = (): number => { const st = cassetteStatsNow(); return examSpentUsd({ cassetteRealUsd: st ? st.total.realUsd : null, judgeUsd: typeof judgeCost === "undefined" ? 0 : judgeCost.usd, childUsd: baseChildUsdNow }); };
let baseChildUsdNow = 0;
const stopAsked = (): boolean => {
  if (!!STOP_FILE && existsSync(STOP_FILE)) return true;
  if (MAX_USD !== null && overBudget(spentUsdNow(), MAX_USD)) { if (!budgetNoted) { budgetNoted = true; console.warn(`⏹ 費用の上限 $${MAX_USD.toFixed(2)} に届いた（使った額 約 $${spentUsdNow().toFixed(3)}）→ 次の問題の前で止める（EXAM_MAX_USD）`); } return true; }
  return false;
};
const judgeSkip = { lazy: 0, rules: 0 };
// 2026-10-21 ⑤ 決まりで決まる採点を先に（--judge=lazy の時・scripts/lib/exam-brain.ts ruleJudge）。
//   確かめる人: 取ってある判定（AIX・なしの答案 69件）と照らすと 25件で AI の判定と食い違った（AIX の答案にも返信の本文が付く・AIX の中身の要点で✕にする）
//   ＝合格を AI の判定と違う物にする → 既定は止める。入れる: EXAM_JUDGE_RULES=on
const JUDGE_RULES = (process.env.EXAM_JUDGE_RULES ?? "").trim().toLowerCase() === "on";
/** --select=rag で選んだ問題（null＝選んでいない＝今まで通り） */
let SELECTED: Set<string> | null = null;
let selectKbNow: Record<string, string> | null = null;
/** 2026-11-19 作業員H: --select=rag の選びだけを回す子の書き出し先（親が付ける・この時は選びだけして終わる） */
const SELECT_ONLY_OUT = (arg("select-only-out") ?? "").trim();
/** 回さない（費用0）を係に返す（exam-conductor が印を読んで「回さなかった」で済ませる・足し直しはしない） */
function refuseRun(why: string): void { console.error(examRefusalLine(why)); process.exitCode = 3; }
/** --select=rag の選びを、共通の入口（setupLlmTest）を通した子で回す。失敗は ok:false と理由（親は全部の問題に切り替えない） */
function selectInChild(): { ok: true; picked: string[]; kbNow: Record<string, string> | null } | { ok: false; why: string } {
  const out = join(RESULTS_DIR, `${LABEL}.select.json`);
  try { unlinkSync(out); } catch { /* 前の回の物を読まない */ }
  // 鍵は親の env をそのまま渡す（--env-file を付けない＝.env.local の無い作業ツリーでも落ちない）
  const cmd = ["tsx", "scripts/brain-exam.ts", ...args.filter((a) => !a.startsWith("--select-only-out")), `--select-only-out=${out}`];
  const r = spawnSync("npx", process.platform === "win32" ? cmd.map((x) => (/[\s"]/.test(x) ? `"${x.replace(/"/g, '\\"')}"` : x)) : cmd, { cwd: process.cwd(), stdio: "inherit", env: process.env, shell: process.platform === "win32" });
  if (r.status !== 0) return { ok: false, why: `選びの子が終わりの番号 ${r.status ?? r.signal ?? "?"} で落ちた` };
  try {
    const j = JSON.parse(readFileSync(out, "utf8")) as { picked?: unknown; kbNow?: Record<string, string> | null };
    if (!Array.isArray(j.picked)) return { ok: false, why: "選びの子の書き出しに picked が無い" };
    return { ok: true, picked: j.picked.map(String), kbNow: j.kbNow ?? null };
  } catch (e) { return { ok: false, why: `選びの子の書き出しが読めない（${String(e instanceof Error ? e.message : e).slice(0, 120)}）` }; }
}
/** 落ちた問題に出す知見（summarize の前に読む） */
let kbLinksForReport: Record<string, KbLink[]> = {};
const STAGE_BY_TYPE_FILE = "scripts/brain-exam/stage-by-type.json";
const STAGE_BY_TYPE: Record<string, string> = (() => { try { return existsSync(STAGE_BY_TYPE_FILE) ? JSON.parse(readFileSync(STAGE_BY_TYPE_FILE, "utf8")) as Record<string, string> : {}; } catch { return {}; } })();
// 2026-11-21 作業員H（1晩1本・統括役）: --draft-ids=<id,…> の問題は下書きまで（他は --stage のまま）＝文の組の問題もブレインの答えを同じ回で使い回す
const DRAFT_IDS = new Set(arg("draft-ids").split(",").map((x) => x.trim()).filter(Boolean));
// 2026-12-02 作業員C（統括役の決め）: 正解の文が従業員の番の問題（spec の textFrom:"employee"）は道だけ使う＝下書きの段にしない・文の判定を合否に使わない（scripts/lib/exam-text-from.ts）
const TEXT_FROM_EMP: Set<string> = (() => { try { return textFromEmployeeIds(JSON.parse(readFileSync("scripts/brain-exam/spec.json", "utf8")) as TextFromSpec[]); } catch { return new Set<string>(); } })();
function stageOf(p: { type: string; tags?: string[] } & { stage?: string; id?: string }): "brain" | "draft" {
  return stageWithTextFrom(stageOfRaw(p), p.id, TEXT_FROM_EMP);
}
function stageOfRaw(p: { type: string; tags?: string[] } & { stage?: string; id?: string }): "brain" | "draft" {
  if (p.id && DRAFT_IDS.has(p.id)) return "draft";
  if (STAGE !== "auto") return STAGE;
  const s = p.stage ?? STAGE_BY_TYPE[p.type] ?? (p.tags ?? []).map((t) => STAGE_BY_TYPE[t]).find(Boolean) ?? STAGE_BY_TYPE["*"];
  return s === "draft" ? "draft" : "brain";
}
// 2026-10-15 ② LLM の録音と再生（scripts/lib/llm-cassette.ts）。LLM_CASSETTE を自分で付けていればそちらを使う
const REPLAY_ARG = args.find((a) => a === "--replay" || a.startsWith("--replay="));
const CASSETTE_MODE = process.env.LLM_CASSETTE?.trim() ? process.env.LLM_CASSETTE.trim() : REPLAY_ARG ? (REPLAY_ARG === "--replay=strict" ? "strict" : "replay") : flag("no-record") ? "off" : "record";
// 2026-10-21 スイッチの指紋（scripts/lib/exam-env-fp.ts・既定＝.env.local と違うスイッチだけ）。録音の鍵・結果（meta.json）に入れる。
//   前（main）の答えは既定のスイッチで回す（指紋の名前を .env.local の値に戻して子に渡す）＝on の回と本番の構成を比べる。止める: EXAM_ENV_FP=off
// 2026-11-21 作業員H（#475）: 指紋と前の既定は「.env.local＋係の下敷き（EXAM_UNDERLAY_FILE）」に対して＝前と今の違いが依頼の env だけ
const ENV_FP = examEnvFingerprintVsBase(process.env);
const UNDERLAY_N = Object.keys(underlayOf(process.env)).length;
// 2026-10-15 ① 前（main の版）の使い回し
const BASELINE_MAIN = /^main(?:@|$)/.test(arg("baseline"));
// 2026-12-25 作業員W2（#1680・KB 061d883d）: OpenAI の余りで測れる見込みの問題の数（積む前の網の関所に足す）。
//   2026-12-25 作業員W2（#1680 ③）: 前（main）を作る子への回数の取り分（spareChildLeft）はやめた＝前との比べの回は余りを使わない（名簿 "-"・取り置きが OpenAI の答えを見分けられない）
let spareProblemsNow = 0;
// 10/08 竹内さん: 出し切りの正解は search-exhausted（出し切ったら AIX 全力サポート）が入るまで「新着待ちの返信 or 全力サポート」の両方、入ったら全力サポートだけ。
//   spec の acceptWhen.searchExhausted がその時の正解。入ったか＝brain-core が search-exhausted を読んでいて SEARCH_EXHAUSTED_ZENRYOKU が off でない（--exhausted-rule=on|off で上書き）
const EXHAUSTED_RULE = arg("exhausted-rule") ? arg("exhausted-rule") === "on" : (() => { try { return readFileSync("app/lib/brain-core.ts", "utf8").includes('from "@/app/lib/search-exhausted"') && process.env.SEARCH_EXHAUSTED_ZENRYOKU !== "off"; } catch { return false; } })();
type AcceptWhen = { acceptWhen?: { searchExhausted?: string[]; searchExhaustedAsks?: ExamProblem["asks"] } };
/** 10/13 レビュー（重要3）: 厳しい採点の正解（spec の acceptStrict・無ければ acceptOf） */
function acceptStrictOf(p: { accept: string[]; acceptStrict?: string[] } & AcceptWhen): string[] { return p.acceptStrict?.length ? p.acceptStrict : acceptOf(p); }
function acceptOf(p: { accept: string[] } & AcceptWhen): string[] { return EXHAUSTED_RULE && p.acceptWhen?.searchExhausted?.length ? p.acceptWhen.searchExhausted : p.accept; }
/** 10/09: 全力サポートが正解の時は依頼も AIX の文で応える（spec の acceptWhen.searchExhaustedAsks）。それ以外はそのまま */
function effectiveProblem(p0: ExamProblem): ExamProblem {
  // 2026-11-29 作業員L（台帳 #885）: 答えに審査の事情が関わらない問題（scripts/lib/exam-screening-mask.ts の名前の表）は、写しの材料の審査の事情を伏せて回す（q005）
  const p = maskProblemScreening(p0);
  const ea = (p as ExamProblem & AcceptWhen).acceptWhen?.searchExhaustedAsks;
  return EXHAUSTED_RULE && p.acceptWhen?.searchExhausted?.length && ea?.length ? { ...p, asks: ea } : p;
}
/** 10/09: 場面の日付のずらしを、お客様の日だけの言い方・竹内さんの実送信・正解（依頼の要点・言ってはいけない事）にも当てる（brain-exam-dates） */
function shiftProblem(p: ExamProblem, days: number): ExamProblem {
  if (!days) return p;
  const atMs = Date.parse(p.at);
  const yr = new Date(atMs + 9 * 3600_000).getUTCFullYear();
  const sh = (t: string, ref = atMs) => shiftExamText(t, days, yr, ref);
  return {
    ...p,
    context: p.context.map((m) => ({ ...m, t: sh(m.t, atMs - m.ago * 60_000) })),
    customer: sh(p.customer), staffText: sh(p.staffText ?? ""),
    asks: (p.asks ?? []).map((a) => ({ ...a, q: sh(a.q), point: sh(a.point) })),
    ng: (p.ng ?? []).map((x) => sh(x)),
    // 2026-11-12 作業員7（q116・far_move_in_contact が11回とも壊した原因）: 条件の行の入居時期（move_in_time「10月1日」）はずらしていなかった。
    //   会話は 9/18→11月にずれるのに条件は「10月1日」のまま＝今から見て来年の10月＝入居時期が先（連絡の日の約束）と読まれた。試験の写しの食い違い。
    //   既定 on（11/12 統括役・止める EXAM_SHIFT_PC_DATES=off）。入力が変わる問題は11（q003・q005・q025・q043・q078・q116・q160・q202・q211・q334・q371）＝夜の基準の作り直しに乗せる
    ...(examShiftPcDatesOn() && p.pc && typeof (p.pc as Record<string, unknown>).move_in_time === "string"
      ? { pc: { ...(p.pc as Record<string, unknown>), move_in_time: sh(String((p.pc as Record<string, unknown>).move_in_time)) } } : {}),
  };
}
export function examShiftPcDatesOn(env: Record<string, string | undefined> = process.env): boolean {
  return (env.EXAM_SHIFT_PC_DATES ?? "").trim().toLowerCase() !== "off"; // 11/12 統括役の決め: 試験の写しの誤りの直しなので既定 on（止める =off）
}
const OUT = `${RESULTS_DIR}/${LABEL}.jsonl`;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ?? "");
let h: LlmTestHarness | null = null;
let dbSnap: SnapshotStats | null = null;
/** 2026-12-27 W2（#1698）: 続きの回（同じ label の結果がもうある）の始めに読んだ前の matmiss.json（新しく始めた回は null）。書く時に今の回の分へ足す */
let matMissPrev: unknown = null;
/** 2026-12-24 W2（#1669）→ 12/27（#1698）: 材料が欠けた問題のファイル <label>.matmiss.json（終わりの比べの前と finally で書く・続きの回は前の分を足す・書けなくても試験は続ける）。
 *  12/27 頼み5: 写しの日（day）と問題ごとの欠けた読みの名（byProblemName）も書く＝係が依頼の終わりに quality_daily exam_matmiss:leg へ（scripts/lib/exam-matmiss-legs.ts） */
function writeMatMissNow(): void {
  if (dbSnap && LABEL) { try { writeFileSync(`${RESULTS_DIR}/${LABEL}.matmiss.json`, JSON.stringify({ at: new Date().toISOString(), day: (process.env.EXAM_DB_SNAPSHOT_DAY ?? "").trim() || snapshotDay(Date.now()), ...mergeMatMiss(matMissPrev, { skip: dbSnap.skip, keyed: dbSnap.skipKeyed, byProblem: dbSnap.skipKeyedByProblem, byProblemName: dbSnap.skipKeyedByProblemName }) })); } catch { /* 書けなくても試験は続ける */ } }
}
const YUMA_CONV_ID_FOR_SNAPSHOT = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7"; // app/lib/test-conversations の YUMA_CONVERSATION_ID と同じ（YUMA の会話の問い合わせは控えない）
const hNow = (): LlmTestHarness => { if (!h) throw new Error("試験の LLM の包み（setupLlmTest）がまだ無い"); return h; };
// 2026-10-28 A（--reuse-fixture）: 前の回の写し（同じ問題の次の回で使い回す）
type HeldFixture = { id: string; shiftDays: number; setupAt: number; times: string[]; lmMap: Map<string, string>; headIds: string[]; ledger: ResultRow["ledger"] };
/** 2026-11-04 レーンごとの物（1本の時は L0 だけ＝今までの module の変数と同じ値・同じ名前のファイル） */
type LaneLocal = {
  conv: string; tag: string; lease: TestConvLease | null;
  /** 条件の行の写しの控え（YUMA は今まで通りの名前・テスト専用の会話は会話の名前で分ける＝他の会話の実行を待たない） */ pcBackup: string;
  ledgerOwnFile: string;
  pcRestore: { id: string; row: Record<string, unknown> } | null;
  own: string[]; ownLedger: Record<string, string[]>;
  /** 10/09: 今の問題の線（他の問題の発言の混ざりを数える時に使う） */ curFloor: string | null;
  /** 今の線（レーンの線の包みが読む・2026-11-04） */ floor: ReplayFloor | null;
  curPc: Record<string, unknown> | null; held: HeldFixture | null; yumaPc: string;
  rawBrainOutputs: Array<Record<string, unknown>>; currentProblemId: string;
  /** 今の問題の元の番（近い番の読みから答えの番を外す・11/10 作業員4） */ currentProblemTurn?: { conv: string; at: string } | null;
  /** 2026-12-24 W2（EXAM_STAGE_FROM_PROBLEM・既定 off）: 今の問題でブレインに渡す段（off の時は読まない＝proposing 固定のまま） */ curConvStatus?: string;
  /** 2026-12-09 作業員C: 地図の種の前の condition_tiers（種を外した物・undefined＝まだ読んでいない）と、今の問題に入れた項目の数 */ ctRestore?: { id: string; ct: unknown } | null; seedN?: number;
};
const newLaneLocal = (conv: string, tag: string, lease: TestConvLease | null, laneFiles: boolean): LaneLocal => ({
  conv, tag, lease,
  pcBackup: `scripts/.replay-out/.brain-exam-${LABEL}-${tag}-pc-backup.json`,
  // 台帳の控えは1本の時は今まで通り label だけの名前・レーンの時は会話ごと（他のレーンの控えを消さない）
  ledgerOwnFile: laneFiles ? `scripts/.replay-out/.brain-exam-${LABEL}-${tag}-ledger-ids.json` : `scripts/.replay-out/.brain-exam-${LABEL}-ledger-ids.json`,
  pcRestore: null, own: [], ownLedger: {}, curFloor: null, floor: null, curPc: null, held: null, yumaPc: "", rawBrainOutputs: [], currentProblemId: "",
});
const L0: LaneLocal = newLaneLocal(YUMA, "yuma", null, false);
/** レーンの物の一覧（片付けで全部を回る）。1本の時は [L0] */
const LANES: Array<ExamLane<LaneLocal>> = [];
const S = (): LaneLocal => currentLane<LaneLocal>()?.local ?? L0;
/** 片付け: レーンの時は各レーンの中で・1本の時はそのまま L0 で */
async function forEachLane(fn: () => Promise<void>): Promise<void> {
  if (!LANES.length) { await fn(); return; }
  for (const ln of LANES) await runInLane(ln, fn);
}
const laneLimiter = new LaneLimiter(CONCURRENCY);
// 2026-10-28 作業員4（試験の書き込みを減らす・作業員1の案③ A・B）: 試験は問題×回ごとに YUMA 系の会話へ通（10〜40行）・台帳の写し（30〜100行）・
//   条件の行を書いて消す＝DB のディスクの詰まり（一覧が固まる件）の元の1つ。どちらも既定 off（off の時は今と同じ動き）。
//   A: --reuse-fixture（EXAM_REUSE_FIXTURE=on）… 同じ問題の繰り返しの間は通・台帳・条件の行を消さずに次の回で使い回す
//      （2層の問題は前半の通だけ残し、今回の発言の通は回ごとに書き直す＝1層目のブレインが後半を見ない形を保つ）。違う問題に移る時・失敗・混ざりの時は今まで通り片付ける
//   B: --pc-skip-same（EXAM_PC_SKIP_SAME=on）… 条件の行は読み直して中身が同じなら UPDATE しない（同じ中身の UPDATE も行の新しい版を書く）
//   --count-writes（A・B を付けた時も）… 書いた行の数を最後に出す
//   2026-10-28 指揮役（竹内さんの方針「試験の改善は聞かずに直す」）: A は既定 on。止める時は --no-reuse-fixture か EXAM_REUSE_FIXTURE=off（同じ会話を使う他の担当は、1問の繰り返しが終わるまで待つ＝前は回の間に入れた）
const REUSE_FIXTURE = !args.includes("--no-reuse-fixture") && (process.env.EXAM_REUSE_FIXTURE ?? "").trim().toLowerCase() !== "off";
// 2026-12-24 W2（統括役の頼み・KB 246945a7・注は scripts/lib/exam-stage-from-problem.ts）: EXAM_STAGE_FROM_PROBLEM=on|watch の時だけ、ブレインに渡す段を問題のその番の段にする
//   （①問題の status＝台帳の AIX の記録の段 ②見張りの行 scripts/brain-exam/problem-conv-status.json ③proposing・watch は②を先に）。既定 off＝今まで通り proposing 固定
const STAGE_FROM_PROBLEM = examStageFromProblemMode(process.env);
const WATCH_CONV_STATUS = STAGE_FROM_PROBLEM === "off" ? null : loadWatchStatusMap(".");
const PC_SKIP_SAME = args.includes("--pc-skip-same") || (process.env.EXAM_PC_SKIP_SAME ?? "").trim().toLowerCase() === "on";
const COUNT_WRITES = PC_SKIP_SAME || args.includes("--count-writes") || args.includes("--reuse-fixture") || REUSE_FIXTURE;
const writeCount = { msgIns: 0, msgDel: 0, ledgerIns: 0, ledgerDel: 0, pcUpd: 0, pcSkip: 0, reused: 0 };
// 10/20 COST④: 判定の入力のキャッシュの当たり（DeepSeek の prompt_cache_hit_tokens／miss・出力）も数える（cost.json の judge.tokens）
const judgeCost = { calls: 0, usd: 0, fail: 0, replayed: 0, cached: 0, earlyStop: 0, screeningSkip: 0, screeningKinds: {} as Record<string, number>, tokens: { hit: 0, miss: 0, out: 0 }, tier: undefined as undefined | { machine: number; flash: number; pro: number; unresolved: number; flashCalls: number; proCalls: number; problems: number } };
// 2026-12-27 作業員W2（#600）: 判定の費用の書き先（DB に書けた時は手元に足さない・書けなかった時は手元に足す・続けて3回書けなければ残りは待たずに手元）
const judgeSpendTo = makeDbElseLocal({ maxFails: 3 });
// 2026-11-11 作業員8（統括役の③）: 悪化に見えた回の判定の確かめ（呼んだ回・直した回）と、前（--baseline）の問題ごとの合格（過半数・今の正解で採り直し）
const confirmWorse = { problems: 0, calls: 0, flipped: 0 };
let basePassMemo: Map<string, boolean> | null = null;
let baseRepMemo: Map<string, { n: number; p: number }> | null = null;
function baseRepOf(id: string): { n: number; p: number } | null {
  if (!BASELINE) return null;
  if (!baseRepMemo) { try { const probs = new Map(loadProblems().map((q) => [q.id, effectiveProblem(q)])); baseRepMemo = baseRepTally(rescore(readResults(BASELINE), probs)); } catch { baseRepMemo = new Map(); } }
  return baseRepMemo.get(id) ?? null;
}
function basePassOf(id: string): boolean {
  if (!BASELINE) return false;
  if (!basePassMemo) { try { const probs = new Map(loadProblems().map((q) => [q.id, effectiveProblem(q)])); basePassMemo = new Map(perProblem(rescore(readResults(BASELINE), probs)).map((x) => [x.id, x.pass])); } catch { basePassMemo = new Map(); } }
  return basePassMemo.get(id) === true;
}
// 2026-10-20 判定の段（設計知見 487b8921「判定は機械の照らし→flash→割れた時だけ pro」）: EXAM_JUDGE_TIER=on で、
//   ① 機械の照らし（決まりで確実に決まる項目だけ・0円）→ ② flash を並びを変えて2回（旧の並び＋rubric の並び）→ 揃った項目は確定 → ③ 割れた項目がある時だけ pro を1回。
//   既定 off（今まで通り pro 1回）。試験のブレインの司令塔の計画（--run-plan）が judge=tier の時に付ける。比べは scripts/exam-brain.ts --judge-check
// 2026-10-23 実測（--judge-compare・保存した答案50件・25問）: 段の判定は pro との合否の一致 46/50（92%・揺れの床＝pro 同士 98%）・主な依頼の食い違い 3・
//   費用 1答案 $0.00110（pro だけ $0.00062 の 1.8倍＝flash 2回の入力がキャッシュに当たらない）＝質も費用も良くならない → 既定 off のまま
const JUDGE_TIER = (process.env.EXAM_JUDGE_TIER ?? "").trim().toLowerCase() === "on";
const JUDGE_TIER_FLASH = (process.env.EXAM_JUDGE_FLASH_MODEL ?? "deepseek-flash").trim();
if (JUDGE_TIER) judgeCost.tier = { machine: 0, flash: 0, pro: 0, unresolved: 0, flashCalls: 0, proCalls: 0, problems: 0 };

type Verdict = { code: string; acceptHit: string | null; mustNotHit: string | null; ok: boolean };
type ResultRow = {
  id: string; rep: number; type: string; tags: string[]; label: string; model: string; at: string; layer?: string;
  brain: Record<string, unknown> | null; path: Verdict;
  asks: Array<{ q: string; covered: boolean; why: string; /** 10/09: 答え方（返信／約束／AIX の区別）だけ合うか（要点は見ない） */ route?: boolean }> | null; ng: Array<{ text: string; violated: boolean; why: string }> | null;
  score: ProblemScore; error?: string;
  /** 2026-11-06 弱い所 305: --after-aix-draft の時の指定（none／hint）・送った AIX・渡した指定 */
  afterAix?: { mode: string; sentAix: string | null; hint: string; aixMsgs: number };
  /** 2026-11-21 作業員H: 連携の地図の行のうち、この回の meta で材料が埋まった行の id（scripts/lib/exam-filled.ts・当たる問題だけ積む） */
  filled?: string[];
  /** 10/09: LLM が最初に出した答え（決まりで直される前）と、その道 */
  raw?: Record<string, unknown> | null; essence?: Verdict | null;
  /** 10/09: 判断の出どころ（決まり・補正・信号）。brain-core の meta にある物だけ */
  trace?: Record<string, unknown>;
  /** 10/09: 下書き（--draft） */
  draft?: { text: string | null; skipped?: string; code: string; ok: boolean; asks: boolean[] | null; ng: boolean[] | null; pass: boolean; marks?: Record<string, number> | null } | null; // marks: 2026-11-29 作業員L（#884）書き手の側の部品の印
  /** 2026-10-29: 下書きの生成に失敗して下書きの段を数えなかった印 */
  draftSkippedNote?: string;
  /** 2026-11-30 作業員L: EXAM_LAYER1_SAME_ANSWER=on の回（戦略の層を1番目の答えで固定）＝揺れの数えに入れない */
  layer1Same?: boolean;
  /** 2026-11-30 作業員A（#152）: 書き手の側の記録だけの印（promise_read_unified＝約束の統一の読みを使った回数・promise_read_sites＝所ごと） */
  writerMarks?: Record<string, unknown>;
  ledger?: { inserted: Record<string, number>; errors: string[] };
  /** 2027-01-01 作業員W1（#2221）: この回の場面の日のずらし（会話・実送信・記録の日付に当てた日数）。後から下書きと実送信の事実を比べる時に同じだけずらす（scripts/lib/fact-root-exam） */
  shiftDays?: number;
  pcMismatch?: string[];
  /** 10/13 厳しい採点（物件の AIX の種類まで分ける）の道 */
  pathStrict?: boolean;
  /** 2026-10-16 決まりで判定できる設計知見の違反（下書き・exam-kb-rules） */
  kbRules?: KbRuleHit[];
  /** 2026-10-21 入力の差: この回の LLM の呼び出しの控え（要求の印・使った答え）。main の取り置きにも残り、次の版の「同じ要求なら main の答え」に使う */
  llmCalls?: CallRef[];
  /** 2026-10-21 入力の差: 全部の呼び出しが main と同じ要求だった（main の答えを使った・呼んでいない） */
  inputSame?: boolean;
  inputDiff?: Omit<InputDiff, "same">;
};

// ─── YUMA の写し（yuma-r10-brain-replay と同じ線） ─────────────────────────
function floorFile(): string { return String(process.env.REPLAY_FLOOR_FILE ?? ""); }
function writeFloor(floor: string | null) {
  const L = S();
  L.curFloor = floor;
  const f = floor ? { conversationId: L.conv, floor, status: "proposing", messageIdPrefix: PREFIX, keepPropertyCustomer: true } : null;
  L.floor = f; // 2026-11-04 レーンの線の包み（installLaneFetch）が読む
  writeFileSync(floorFile(), JSON.stringify(f ?? {}));
}
/** 2026-12-29 作業員W2（台帳 #2036 ②）: app が今見ている線（ブレインが null の回の記録だけに使う・読めなければ null）。レーンの時は env の包みでそのレーンの線のファイルを読む */
async function appFloorNow(): Promise<{ floor: string | null; conv: string | null } | null> {
  try {
    const f = (await import("../app/lib/test-replay-floor")).currentReplayFloor();
    return { floor: f?.floor ?? null, conv: f?.conversationId ?? null };
  } catch { return null; }
}
async function waitOtherPcCopies(maxMin = 240) {
  const deadline = Date.now() + maxMin * 60_000;
  let n = 0;
  for (;;) {
    // 2026-10-22 止まった実行の控え（持ち主の pid が止まった／pid の無い古い形で N 時間（EXAM_STALE_LOCK_HOURS・既定 6）より古く同じ label が動いていない）は
    //   脇へ寄せる（消さない・<名前>.stale-<時刻>）。10/18 の止まった実行の控えが残って他の実行が待ち続けた
    if (n % 25 === 0) { try { (await import("./lib/exam-night")).sweepStaleBackups(["scripts/.replay-out"]); } catch { /* 寄せられなくても待つだけ */ } }
    // 2026-10-09: 同じ会話の写しだけ待つ（YUMA は今まで通り -yuma-pc-backup・テスト専用の会話は -yuma2-pc-backup 等）
    const re = S().tag === "yuma" ? /^\..*-yuma-pc-backup\.json$/ : new RegExp(`^\\..*-${S().tag}-pc-backup\\.json$`);
    const busy = readdirSync("scripts/.replay-out").filter((f) => re.test(f) && `scripts/.replay-out/${f}` !== S().pcBackup)
      .filter((f) => { try { return readFileSync(`scripts/.replay-out/${f}`, "utf8").trim().length > 0; } catch { return false; } });
    if (!busy.length) return;
    if (Date.now() > deadline) throw new Error(`他の担当の再生が YUMA の条件の行を写したまま（${busy.join(",")}）`);
    // 10/09: 他の担当の試験は問題ごとに条件の行を戻す（数秒だけ空く）→ 60秒おきに見ると隙間を逃して待ち続ける。2〜3秒おきに見る（ログは1分に1回）
    if (n++ % 25 === 0) console.warn(`  … 他の担当の再生が YUMA の条件の行を写し中（${busy.join(",")}）→ 空くまで待ちます`);
    await new Promise((r) => setTimeout(r, 2000 + Math.floor(Math.random() * 1000)));
  }
}
async function yumaPcId(): Promise<string> {
  const { data } = await sb.from("conversations").select("property_customer_id").eq("id", S().conv).maybeSingle();
  const id = (data?.property_customer_id as string | null) ?? null; if (!id) throw new Error(`${S().lease?.name ?? "YUMA"} の条件の行が無い${S().conv === YUMA ? "" : "（テスト専用の会話の行を SQL で作ってから・memory/test_protocol_brain.md 9.7）"}`); return id;
}
async function pcFields(): Promise<readonly string[]> { return (await import("./brain-exam-add")).PC_FIELDS; }
function pcPatchOf(pc: Record<string, unknown> | null): Record<string, unknown> {
  const blank = Object.fromEntries(Object.keys(S().pcRestore?.row ?? {}).map((k) => [k, null]));
  const patch: Record<string, unknown> = { ...blank, ...(pc ?? {}) };
  if (patch.property_send_count === null) patch.property_send_count = 0;
  return patch;
}
async function writePc(yumaPc: string, pc: Record<string, unknown> | null) {
  if (!S().pcRestore) {
    const { data } = await sb.from("property_customers").select((await pcFields()).join(", ")).eq("id", yumaPc).maybeSingle();
    S().pcRestore = { id: yumaPc, row: (data ?? {}) as unknown as Record<string, unknown> };
    // 2026-10-22 持ち主の pid と label も入れる（止まった実行の控えを他の実行が見分けて脇へ寄せる・exam-night.sweepStaleBackups）。戻す側は id・row だけ読む
    writeFileSync(S().pcBackup, JSON.stringify({ ...S().pcRestore, pid: process.pid, label: LABEL }));
  }
  const patch = pcPatchOf(pc);
  if (PC_SKIP_SAME && !(await verifyPc(yumaPc, patch)).length) { writeCount.pcSkip++; return; }
  const { error } = await sb.from("property_customers").update(patch).eq("id", yumaPc);
  if (error) throw new Error(`条件の行の写し: ${error.message}`);
  writeCount.pcUpd++;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || (typeof a === "number" && Number(a) === Number(b)) || (typeof b === "number" && Number(a) === Number(b));
/** 10/09 ③: 写した条件の行を読み直して確かめる（前の実行のブレインが要約を遅れて書き戻すと混ざる）。違う列の名前を返す */
async function verifyPc(yumaPc: string, want: Record<string, unknown>): Promise<string[]> {
  const { data } = await sb.from("property_customers").select(Object.keys(want).join(", ")).eq("id", yumaPc).maybeSingle();
  const row = (data ?? {}) as unknown as Record<string, unknown>;
  return Object.keys(want).filter((k) => !same(row[k], want[k]) && !(/_at$/.test(k) && want[k] && row[k] && Date.parse(String(row[k])) === Date.parse(String(want[k]))));
}
// 2026-12-09 作業員C（統括役の頼み・memory/pref_map_consumers_plan_1209.md）: 試験の地図の種。問題の pc を写した後に呼ぶ。
//   回の始め（このレーンで初めて）に condition_tiers を読み、前の回の種（印 conv=examseed）が残っていれば旗に関わらず外す（戻せなかった時に残さない）。
//   旗 EXAM_PREF_MAP_SEED=columns の時だけ、埋め戻しと同じ作り（backfillOf）で pref_map を入れる。戻すのは restorePc（種を外した元の値）
async function applyPrefMapSeed(yumaPc: string, pc: Record<string, unknown> | null, at: string): Promise<void> {
  const L = S(); L.seedN = 0;
  if (L.ctRestore === undefined) {
    const { data, error } = await sb.from("property_customers").select("condition_tiers").eq("id", yumaPc).maybeSingle();
    if (error) { console.warn(`  ⚠ 地図の種: 条件の段を読めない（${error.message}）`); if (!prefMapSeedMode()) return; throw new Error(`地図の種: 条件の段を読めない（${error.message}）`); }
    const ct = (data as { condition_tiers?: unknown } | null)?.condition_tiers ?? null;
    if (isExamSeeded(ct)) {
      const r = await sb.from("property_customers").update({ condition_tiers: stripExamSeed(ct) }).eq("id", yumaPc);
      console.warn(r.error ? `  ⚠ 前の回の地図の種が残っている・外せない（${r.error.message}）` : "  前の回の地図の種が残っていたので外した（戻せなかった回の残り）");
      if (r.error && prefMapSeedMode()) throw new Error("地図の種: 前の回の種を外せない");
    }
    L.ctRestore = { id: yumaPc, ct: stripExamSeed(ct) };
  }
  if (!prefMapSeedMode()) return;
  const sd = seedConditionTiers(pc, at, L.ctRestore?.ct ?? null);
  const r = await sb.from("property_customers").update({ condition_tiers: sd.tiers }).eq("id", yumaPc);
  if (r.error) throw new Error(`地図の種を入れられない: ${r.error.message}`);
  L.seedN = sd.n;
}
async function restorePrefMapSeed(): Promise<void> {
  const L = S(), cr = L.ctRestore;
  L.ctRestore = undefined;
  if (!cr || !prefMapSeedMode()) return; // 旗 off は何も書いていない（前の回の残りを外しただけ）
  const r = await sb.from("property_customers").update({ condition_tiers: cr.ct }).eq("id", cr.id);
  if (r.error) console.error(`⛔ 地図の種を戻せない（次の回の始めに印 examseed で外す）: ${r.error.message}`);
}
async function restorePc() {
  await restorePrefMapSeed().catch((e) => console.warn("restorePrefMapSeed:", String(e)));
  const L = S(), pr = L.pcRestore;
  if (!pr) return;
  if (PC_SKIP_SAME && !(await verifyPc(pr.id, pr.row)).length) writeCount.pcSkip++;
  else {
    const r = await sb.from("property_customers").update(pr.row).eq("id", pr.id);
    if (r.error) { console.error(`⛔ YUMA の条件の行を戻せない（控え ${S().pcBackup} に残す）: ${r.error.message}`); return; }
    writeCount.pcUpd++;
  }
  // 遅れて来る要約の書き戻しで上書きされていないか確かめる
  await new Promise((res) => setTimeout(res, 1500));
  const diff = await verifyPc(pr.id, pr.row);
  if (diff.length) { await sb.from("property_customers").update(pr.row).eq("id", pr.id); console.warn(`  条件の行を戻した後に書き戻しがあったので戻し直した（${diff.join(",")}）`); }
  writeFileSync(S().pcBackup, ""); L.pcRestore = null;
}

// ─── 10/09 ① 台帳の写し ───────────────────────────────────────────────
const LEDGER_ORDER = ["aix_usage_logs", "estimate_records", "sent_properties", "property_pickups", "viewings", "viewing_history", "sent_facts"] as const;
function saveOwnLedger() { try { mkdirSync(dirname(S().ledgerOwnFile), { recursive: true }); writeFileSync(S().ledgerOwnFile, JSON.stringify(S().ownLedger)); } catch (e) { console.warn("台帳の控えを書けない:", String(e)); } }
async function deleteOwnLedger() {
  for (const [t, ids] of Object.entries(S().ownLedger)) {
    if (!ids.length) continue;
    // 2026-11-21 作業員K2: id の列が無い表（sent_image_properties）は借りた会話ごと消す（入れるのも借りた会話の時だけ）
    const r = t === "sent_image_properties" ? await sb.from(t).delete().eq("conversation_id", S().conv) : await sb.from(t).delete().in("id", ids);
    if (r.error) console.error(`⛔ 台帳の写し ${t} を消せない（${ids.length}件・控え ${S().ledgerOwnFile}）: ${r.error.message}`);
    else { writeCount.ledgerDel += ids.length; S().ownLedger[t] = []; }
  }
  saveOwnLedger();
}
/**
 * 2026-11-05 弱い所 313（作業員8の見つけ・F1）: 借りたテスト用の会話（YUMA2〜7・鍵は自分だけ）に残った台帳の行を全部消す。
 *   走り始めの片付けは自分の label の控えしか読まず、前の子（label が毎回新しい）・上限で止めた回の行が残って、線（gte floor）と
 *   条件の行（property_customer_id）の引きで次の回に混ざっていた（10/13〜・YUMA2 の sent_properties 349行）。
 *   YUMA（鍵なし・共有）には当てない＝今まで通り自分の id だけを消す。消した数を返す
 */
async function purgeLeasedLedger(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  if (!isNoLineTestConversation(S().conv)) return out;
  for (const t of ["estimate_records", "aix_usage_logs", "sent_properties", "property_pickups", "viewings", "viewing_history", "sent_facts"]) {
    const r = await sb.from(t).delete().eq("conversation_id", S().conv).select("id");
    if (r.error) throw new Error(`借りた会話の台帳 ${t} を消せない: ${r.error.message}`);
    if ((r.data ?? []).length) out[t] = (r.data ?? []).length;
  }
  if (process.env.EXAM_LEDGER_SIP?.trim().toLowerCase() === "on") { // 2026-11-21 作業員K2: 送った資料の読み（id の列が無い）も借りた会話の分を消す（EXAM_LEDGER_SIP=on の時だけ＝既定は今までと同じ）
    const r = await sb.from("sent_image_properties").delete().eq("conversation_id", S().conv).select("image_url");
    if (r.error) throw new Error(`借りた会話の台帳 sent_image_properties を消せない: ${r.error.message}`);
    if ((r.data ?? []).length) out.sent_image_properties = (r.data ?? []).length;
  }
  if (examLedgerCheckTasksOn()) { // 2026-11-23 作業員A: 空室確認のタスクの写しも借りた会話の分を消す（EXAM_LEDGER_CHECK_TASKS=on の時だけ）
    const r = await sb.from("line_tasks").delete().eq("conversation_id", S().conv).eq("task_type", "property_check").select("id");
    if (r.error) throw new Error(`借りた会話の台帳 line_tasks を消せない: ${r.error.message}`);
    if ((r.data ?? []).length) out.line_tasks = (r.data ?? []).length;
  }
  if (S().yumaPc) {
    for (const t of ["sent_properties", "property_pickups", "estimate_records"]) {
      const r = await sb.from(t).delete().eq("property_customer_id", S().yumaPc).select("id");
      if (r.error) throw new Error(`条件の行に付いた ${t} を消せない: ${r.error.message}`);
      if ((r.data ?? []).length) out[`${t}(pc)`] = (r.data ?? []).length;
    }
  }
  S().ownLedger = {}; saveOwnLedger();
  return out;
}
/** F2: 入れた後に、借りた会話の表ごとの行の数が問題の写しと同じか（違えばこの回は流さない・exam-copy-check.ts） */
async function verifyLedgerCopy(p: ExamProblem): Promise<CopyVerdict | null> {
  if (!isNoLineTestConversation(S().conv) || !examCopyCheckOn()) return null;
  const expected = Object.fromEntries(LEDGER_ORDER.map((t) => [t, ((p.ledger?.[t] ?? []) as unknown[]).length]));
  const observed: Record<string, number> = {};
  for (const t of LEDGER_ORDER) {
    const { count, error } = await sb.from(t).select("id", { count: "exact", head: true }).eq("conversation_id", S().conv);
    if (error) throw new Error(`写しの数を読めない ${t}: ${error.message}`);
    observed[t] = count ?? 0;
  }
  return verifyCopy({ expected, observed });
}
/** 元の時刻（番の何分前か）→ 場面の時刻。その行より前の最後の通の直後に置く（線より後・会話の順を保つ） */
function sceneTimeOf(agoMin: number, ctxAgo: number[], times: string[], k: number): string {
  let i = -1;
  for (let j = 0; j < ctxAgo.length; j++) if (ctxAgo[j] >= agoMin) i = j;
  const base = i < 0 ? Date.parse(times[0]) - 600 : Date.parse(times[i]) + 2000;
  return new Date(base + Math.min(k, 50) * 20).toISOString();
}
async function insertLedger(p: ExamProblem, times: string[], yumaPc: string, shiftDays: number): Promise<{ inserted: Record<string, number>; errors: string[] }> {
  const { LEDGER_TABLES, examLedgerSipOn } = await import("./brain-exam-add");
  const inserted: Record<string, number> = {}, errors: string[] = [];
  const ctxAgo = p.context.map((m) => m.ago);
  const atMs = Date.parse(p.at);
  const aixIdMap = new Map<string, string>();
  const shiftDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(Date.parse(v.slice(0, 10) + "T00:00:00Z") + shiftDays * 86_400_000).toISOString().slice(0, 10) + v.slice(10) : v;
  for (const t of LEDGER_ORDER) {
    const rows = (p.ledger?.[t] ?? []) as LedgerRow[];
    if (!rows.length) continue;
    const c = LEDGER_TABLES[t];
    const objs = rows.map((lr, k) => {
      const o: Record<string, unknown> = { ...lr.row };
      const oldId = o.id; delete o.id;
      o.conversation_id = S().conv;
      if ("property_customer_id" in o) o.property_customer_id = yumaPc;
      for (const col of c.times) {
        const v = o[col];
        if (typeof v !== "string") continue;
        o[col] = col === c.time ? sceneTimeOf(lr.ago, ctxAgo, times, k) : sceneTimeOf(Math.round((atMs - Date.parse(v)) / 60_000), ctxAgo, times, k);
      }
      for (const col of c.dates ?? []) o[col] = shiftDate(o[col]);
      // 2026-11-13 作業員8b（q406・台帳の文の「10/24(土)」がずれずに会話の 11/14(土) と食い違った）: 文の欄の日付も会話と同じだけずらす（既定 off・EXAM_SHIFT_LEDGER_TEXT=on）
      if (shiftDays && shiftLedgerTextOn()) { const yr = new Date(atMs + 9 * 3600_000).getUTCFullYear(); const sk = new Set([...c.times, ...(c.dates ?? []), "conversation_id", "property_customer_id", "line_message_id"]); Object.assign(o, shiftRowTexts(o, sk, (x) => shiftExamText(x, shiftDays, yr, atMs))); }
      if (t === "viewings" || t === "viewing_history") { o.pre_announce_sent = true; o.post_announce_sent = true; o.cheer_sent = true; } // 本番の告知の cron に拾わせない
      if ("line_message_id" in o && o.line_message_id) o.line_message_id = `${PREFIX}l-${randomUUID()}`;
      if (t === "estimate_records") o.aix_usage_log_id = o.aix_usage_log_id ? aixIdMap.get(String(o.aix_usage_log_id)) ?? null : null;
      return { o, oldId };
    });
    // 2026-11-05 弱い所 303: property_pickups は名前を空で入れて trigger（相場の観測 rent_observations への upsert）を通さず、あとで名前だけ入れる（scripts/lib/exam-pickup-copy.ts・EXAM_PICKUP_NAME_LATE=off で旧）
    const lateNames = t === "property_pickups" && examPickupNameLateOn();
    const split = lateNames ? splitPickupNames(objs.map((x) => x.o)) : null;
    const r = await sb.from(t).insert(split ? split.insertRows : objs.map((x) => x.o)).select("id");
    if (r.error) { errors.push(`${t}: ${r.error.message.slice(0, 120)}`); continue; }
    const ids = ((r.data ?? []) as Array<{ id: string | number }>).map((x) => String(x.id));
    if (split) {
      const ups = await Promise.all(ids.map((id, i) => (split.names[i] ? sb.from(t).update({ property_name: split.names[i] }).eq("id", id).select("id") : Promise.resolve({ error: null }))));
      const ue = ups.find((u) => u.error);
      if (ue?.error) errors.push(`${t}(名前): ${ue.error.message.slice(0, 120)}`);
    }
    S().ownLedger[t] = [...(S().ownLedger[t] ?? []), ...ids]; saveOwnLedger(); writeCount.ledgerIns += ids.length;
    if (t === "aix_usage_logs") objs.forEach((x, i) => { if (x.oldId != null && ids[i]) aixIdMap.set(String(x.oldId), ids[i]); });
    inserted[t] = ids.length;
  }
  // 2026-11-21 作業員K2（#132・q439）: 送った資料の読み（sent_image_properties）。EXAM_LEDGER_SIP=on・借りたテスト用の会話の時だけ入れる（YUMA は共有＝入れない）。
  //   id の列が無い＝控えは印だけ（片付けは会話ごと・deleteOwnLedger／purgeLeasedLedger）
  // 2026-11-21 作業員H: EXAM_LEDGER_SIP_EXCLUDE=aix_log で後から足した行を除く（前だけ除く時は EXAM_LEDGER_SIP_BASE_EXCLUDE・scripts/lib/exam-ledger-sip.ts）
  const sipFilt = filterSipRows((p.ledger?.sent_image_properties ?? []) as LedgerRow[], sipExcludePrefixes(process.env.EXAM_LEDGER_SIP_EXCLUDE));
  if (sipFilt.dropped) console.log(`  送った資料の読み: ${sipFilt.dropped}行を除いた（EXAM_LEDGER_SIP_EXCLUDE=${process.env.EXAM_LEDGER_SIP_EXCLUDE}）`);
  const sipRows = sipFilt.kept;
  if (sipRows.length && examLedgerSipOn() && isNoLineTestConversation(S().conv)) {
    const c = LEDGER_TABLES.sent_image_properties;
    const objs = sipRows.map((lr, k) => {
      const o: Record<string, unknown> = { ...lr.row };
      o.conversation_id = S().conv;
      o.image_url = examSipImageUrl(o.image_url, S().conv); // 2026-11-21 作業員H（K2 と揃え）: image_url は主キー＝本番の元の行とぶつからない印を付ける
      for (const col of c.times) { const v = o[col]; if (typeof v === "string") o[col] = col === c.time ? sceneTimeOf(lr.ago, ctxAgo, times, k) : sceneTimeOf(Math.round((atMs - Date.parse(v)) / 60_000), ctxAgo, times, k); }
      return o;
    });
    const r = await sb.from("sent_image_properties").insert(objs).select("image_url");
    if (r.error) errors.push(`sent_image_properties: ${r.error.message.slice(0, 120)}`);
    else { const n = (r.data ?? []).length; S().ownLedger.sent_image_properties = ["(会話ごと)"]; saveOwnLedger(); writeCount.ledgerIns += n; inserted.sent_image_properties = n; }
  }
  // 2026-11-23 作業員A: 空室確認のタスク（CHECK_RESULT_STATE・台帳の「物件出しのタスク」が試験で none になる穴・scripts/lib/exam-ledger-check-tasks.ts）。
  //   EXAM_LEDGER_CHECK_TASKS=on・借りたテスト用の会話の時だけ入れる（YUMA は共有＝入れない）。開いた行は担当者の一覧・朝の報告に出うる＝問題ごとに id で消す（deleteOwnLedger）
  const ctRows = (p.ledger?.line_tasks ?? []) as LedgerRow[];
  if (ctRows.length && examLedgerCheckTasksOn() && isNoLineTestConversation(S().conv)) {
    const objs = checkTaskInsertRows(ctRows, S().conv, (ago, k) => sceneTimeOf(ago, ctxAgo, times, k), atMs);
    const r = await sb.from("line_tasks").insert(objs).select("id");
    if (r.error) errors.push(`line_tasks: ${r.error.message.slice(0, 120)}`);
    else { const ids = ((r.data ?? []) as Array<{ id: string }>).map((x) => String(x.id)); S().ownLedger.line_tasks = [...(S().ownLedger.line_tasks ?? []), ...ids]; saveOwnLedger(); writeCount.ledgerIns += ids.length; inserted.line_tasks = ids.length; }
  }
  return { inserted, errors };
}

// ─── 10/09 ④ LLM が最初に出した答え（決まりで直される前）を控える ─────────────────────
// 10/09 試しの材料（brain-core を直さずに、試験の側でブレインのプロンプトに足す・既定は何もしない）:
//   BRAIN_EXAM_INJECT_FILE=<json>  … { "*": "全問に足す文", "q001": "その問題だけに足す文" }。ブレインの呼び出し（brain_full/brain_fresh）の最後の user の文に足す
//   BRAIN_EXAM_THINK=<予算トークン> … ブレインの呼び出しで思考を有効にする（DeepSeek の thinking:enabled・難しい場面だけ深く考えさせる試し）
//   使った時は label を別にする（基準と混ぜない）。本番に入れる物は案として報告する
const INJECT: Record<string, string> = (() => { const f = process.env.BRAIN_EXAM_INJECT_FILE; if (!f) return {}; try { return JSON.parse(readFileSync(f, "utf8")) as Record<string, string>; } catch (e) { throw new Error(`BRAIN_EXAM_INJECT_FILE が読めない: ${e instanceof Error ? e.message : e}`); } })();
const THINK = Number(process.env.BRAIN_EXAM_THINK ?? "0");
const THINK_IDS = (process.env.BRAIN_EXAM_THINK_ONLY ?? "").split(",").filter(Boolean);
const injectStats = { calls: 0, chars: 0 };
function injectBody(init: RequestInit | undefined): RequestInit | undefined {
  if (!init || typeof init.body !== "string") return init;
  const add = [INJECT["*"], INJECT[S().currentProblemId]].filter(Boolean).join("\n\n");
  const think = THINK > 0 && (!THINK_IDS.length || THINK_IDS.includes(S().currentProblemId));
  if (!add && !think) return init;
  try {
    const b = JSON.parse(init.body) as { messages?: Array<{ role: string; content: unknown }>; thinking?: unknown; max_tokens?: number };
    if (add && b.messages?.length) {
      const last = [...b.messages].reverse().find((m) => m.role === "user");
      if (last) {
        const block = `\n\n【試験の追加の材料（判断の手本・判断表）】\n${add}`;
        if (typeof last.content === "string") last.content += block;
        else if (Array.isArray(last.content)) (last.content as Array<Record<string, unknown>>).push({ type: "text", text: block });
        injectStats.calls++; injectStats.chars += add.length;
      }
    }
    if (think) { b.thinking = { type: "enabled", budget_tokens: THINK }; b.max_tokens = Math.max(b.max_tokens ?? 0, THINK + 6000); }
    return { ...init, body: JSON.stringify(b) };
  } catch { return init; }
}
async function installRawBrainCapture() {
  // 2026-10-15: 前の包みの印（別クラウドの __sumoraAltProvider 等）を写す（写さないと willRouteAlt が「外れた」と見て一番外にもう1枚包む）
  const { wrapGlobalFetch } = await import("./lib/llm-cassette");
  wrapGlobalFetch((prev) => (async (input: RequestInfo | URL, init?: RequestInit) => {
    const hv0 = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("x-sumora-llm-action");
    if (hv0 && /^brain_(?:full|fresh|fresh_claude)$/.test(hv0)) init = injectBody(init);
    const res = await prev(input as never, init);
    try {
      const hv = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("x-sumora-llm-action");
      if (hv && /^brain_(?:full|fresh|fresh_claude)$/.test(hv)) {
        const j = await res.clone().json() as { content?: Array<{ type: string; text?: string }> };
        const text = j.content?.find((c) => c.type === "text")?.text ?? "";
        const fb = text.indexOf("{"), lb = text.lastIndexOf("}");
        if (fb >= 0 && lb > fb) { try { S().rawBrainOutputs.push({ ...(JSON.parse(text.slice(fb, lb + 1)) as Record<string, unknown>), _call: hv }); } catch { /* 読めない時は控えない */ } }
      }
    } catch { /* 控えるだけ・失敗しても本体は止めない */ }
    return res;
  }));
}
// ─── 2026-11-04 レーンの線の包み・429 の見張り（EXAM_CONCURRENCY>1 の時だけ入れる） ─────────────────
// 作業員1・指揮役の了承: app/lib/test-replay-floor.currentReplayFloor は線を1秒だけ覚える（ファイルの名前を見ない）＝レーンを並べると
//   他のレーンの線を1秒使い、自分の会話の GET に線が当たらない（YUMA2〜5 の過去の記録が混ざる）。app は触らずに、試験の側で
//   「ブレインと下書きの間（inFloorScope）」の GET にだけ、そのレーンの線（writeFloor が持つ物）を当て直す（同じ条件が既にあれば足さない）。
//   試験の自分の DB の読み（条件の行の確かめ・他の発言の数え・waitUntilYumaQuiet）は囲いの外＝今まで通り線を当てない。
//   同じ包みで DeepSeek の答えの 429 を見て、並べる数を減らす印を付ける（laneLimiter）
const floorScope = new AsyncLocalStorage<true>();
function inFloorScope<T>(fn: () => Promise<T>): Promise<T> { return LANES.length ? floorScope.run(true, fn) : fn(); }
async function installLaneFetch(): Promise<void> {
  const { wrapGlobalFetch } = await import("./lib/llm-cassette");
  const tf = await import("../app/lib/test-replay-floor");
  const urlOf = (input: RequestInfo | URL): string => typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  // 線を当てるのはこのプロジェクトの Supabase だけ（審査の別の Supabase 等には当てない）
  const supaHost = (() => { try { return new URL(String(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")).host; } catch { return ""; } })();
  const isSupa = (url: string) => { try { return !!supaHost && new URL(url).host === supaHost; } catch { return false; } };
  wrapGlobalFetch((prev) => (async (input: RequestInfo | URL, init?: RequestInit) => {
    const lane = currentLane<LaneLocal>();
    let url = "", method = "GET";
    try { url = urlOf(input); method = (init?.method ?? (input instanceof Request ? input.method : "GET")) || "GET"; } catch { /* 読めない時は触らない */ }
    const f = lane && floorScope.getStore() && isSupa(url) ? lane.local.floor : null;
    let next = url;
    if (f && url) {
      const re = tf.rewriteRestUrl(url, method, f);
      if (re !== url) {
        // 同じ線が既に当たっていれば足さない（app の包みが正しい線を使えた時）
        let already = false;
        try { const u = new URL(url), m = u.pathname.match(/\/rest\/v1\/([a-z_]+)$/), col = m ? tf.TABLE_TIME_COLUMN[m[1]] : undefined; already = !!col && u.searchParams.getAll(col).includes(`gte.${f.floor}`); } catch { /* */ }
        if (!already) next = re;
      }
    }
    const res = await prev((next === url ? input : next) as never, init);
    // 429 は DeepSeek に限らず（別クラウドの包みの中で DeepSeek に回る呼び出しは外から見ると Anthropic の宛先）・どの宛先でも1つ減らす印
    if (res.status === 429) laneLimiter.note429(`429 ${url.split("?")[0].slice(0, 80)}（${lane?.name ?? "レーンの外"}）`);
    if (!f || !res.ok || !tf.isConversationRowRead(url, method, f)) return res;
    try {
      const body = tf.blankConversationRow(JSON.parse(await res.clone().text()), f.status, f.keepPropertyCustomer === true);
      const headers = new Headers(res.headers); headers.delete("content-length"); headers.delete("content-encoding");
      return new Response(JSON.stringify(body), { status: res.status, statusText: res.statusText, headers });
    } catch { return res; }
  }));
}

// 10/09: ブレインの出力では AIX の種類は aix の欄（action は「スタッフが次にすべき事」の自由文・reply_mode=aix は「人の確認」の意味）。aix を控えないと本質の道が AIX にならなかった
const RAW_KEYS = ["reply_mode", "aix", "action", "check_pattern", "reply_direction", "key_topics", "avoid_topics", "customer_questions", "next_steps", "reason", "turn_contract", "asks", "zenryoku_candidate", "send_sequence", "turn_aims"]; // 11/10 作業員7: send_sequence（LLM の最初の並び）も控える・11/12 turn_aims（BRAIN_TURN_AIMS）
function rawPlanOf(o: Record<string, unknown> | undefined): Record<string, unknown> | null {
  if (!o) return null;
  return Object.fromEntries(RAW_KEYS.filter((k) => o[k] !== undefined && o[k] !== null && o[k] !== "").map((k) => [k, o[k]]));
}
const AIX_KEYS = new Set(["property_recommendation", "property_send", "property_pickup", "property_search", "viewing_invite", "meeting_place", "application_push", "property_check_result", "acknowledge_check", "estimate_sheet", "cost_explain", "cost_breakdown", "condition_hearing", "guarantor_info", "phone_call", "zenryoku_support", "followup_revive"]);
/** 本質の道: LLM が AIX を選んでいれば決まった計算、そうでなければ判定の分類（rawPathCode） */
function codeFromString(c: string): PathCode {
  // 2026-11-06 作業員4の見つけ: 保存した本質・下書きの道は表示用のラベル（「AIX:property_send（左だけ）」「（左右）」「（初回）」）＝末尾の全角の括弧の注を落として照らす
  //   （旧は aixFamily が「property_send（左だけ）」で合わず、採り直し（--report）で本質が✕に倒れた・tk35-ess 11/22→7/22）。ラベルは元のまま
  const s = c.trim(), k = s.replace(/（[^）]*）$/, "").trim();
  if (k.startsWith("AIX:")) { const a = k.slice(4).split("/")[0]; return { codes: [k, `AIX:${aixFamily(a)}`, "AIX"], hard: [k, `AIX:${aixFamily(a)}`, "AIX"], label: s }; }
  if (k.startsWith("2段")) return { codes: [k, "2段"], hard: [k, "2段"], label: s };
  return { codes: [k], hard: [k], label: s };
}

// ─── 判定（DeepSeek を直に・費用はここでも数える・11/29 から記録の中＝route の exam_judge の行・EXAM_JUDGE_USAGE_LOG=off の時だけ記録の外・#2037） ─────────────────
// 2026-11-13 作業員22: 答案に残す欄の一覧（PLAN_KEYS）と planOf は scripts/lib/exam-plan-keys.ts に移した（brain-exam.ts は読み込むと試験が走るのでテストから読めない）
export { planOf } from "./lib/exam-plan-keys";
import { planOf } from "./lib/exam-plan-keys";
import { examProfileVersions } from "../app/lib/provider-profile";
// 2027-01-01 統括役（台帳 #2247・KB 6947f240）: ブレインの組（返信と AIX を何通・どの順で出すか＝meta.two_message_plan_digest「three:R>A>T」の形）と統括の順番も残す（記録だけ・採点は変えない）。
//   本番は brain_decision_logs.digest.tm に 11/18 から残るが、試験の答案には残っていなかった＝竹内さんの返信＋AIX の番を解き直しても組を比べられなかった
const TRACE_KEYS = ["pickup_ready", "decision_source", "decision_source_no_aix", "two_stage", "dropped_direction", "scene_evidence", "aix_suppressed_by_accept_rate", "signal_aix_result", "checkpoint_stage", "customer_intent", "two_message_plan_digest", "conductor_order"];
const AIX_JA: Record<string, string> = { property_recommendation: "物件オススメ", property_send: "物件を送る（ピックアップした）", property_pickup: "物件ピックアップ", property_search: "物件検索", viewing_invite: "内覧調整", meeting_place: "待ち合わせ場所（内覧の確定）", application_push: "申込へ", property_check_result: "物件確認した（管理会社に確認した結果）", acknowledge_check: "確認した", estimate_sheet: "見積書送る", cost_explain: "初期費用を説明", cost_breakdown: "初期費用について", condition_hearing: "条件ヒアリング（フォーム）", guarantor_info: "保証会社について", phone_call: "電話をかける", zenryoku_support: "全力サポート", followup_revive: "追客フォロー" };
const ROUTE_JA: Record<string, string> = { reply: "返信の本文で答える", promise: "後でやると約束する返信（確認・見積・ピックアップ・撮影・交渉）", aix: "AIX（スタッフが確かめた事・検索の結果・見積・内覧の段取りを送る）", none: "答えない" };
const PATH_CHOICES = ["返信", "2段:pickup", "2段:check", "2段:estimate", "2段:photo", "なし"];

// 2026-10-23 判定のキャッシュ: 同じ要求（答案の文・正解の一覧・場面・判定の指示文＝版・モデル・並び・過半数の何回目）なら前の判定を使う（呼ばない・$0）。
//   temperature 0 の同じ要求＝同じ分布なので合否は変わらない。前（main）の取り置きの作り直し・同じ答案の流し直し・段の判定の pro の重なりで効く。
//   置き場は試験のブレインの置き場（.claude/exam-cache/exam-brain/judge-cache・全部の作業ツリーで共有）。止める EXAM_JUDGE_CACHE=off
const JUDGE_CACHE_VERSION = "jc1";
const judgeCacheOn = () => (process.env.EXAM_JUDGE_CACHE ?? "").trim().toLowerCase() !== "off" && (!JUDGE_COMPARE.length || arg("judge-compare-cache") === "on");
// 2026-10-23 レビュー: 要求の決まり（宛先・temperature・max_tokens・出力の形・考えの有無）も鍵に入れる（変えたのに前の判定を使わない）。置き場の根は1回だけ調べる（毎回 git を呼ばない）
const JUDGE_REQ = { temperature: 0, max_tokens: 1400, response_format: { type: "json_object" }, thinking: { type: "disabled" } } as const;
let judgeCacheRoot: string | null = null;
function judgeCachePath(sys: string, user: string, model: string, salt: string, endpoint: string): string {
  const k = createHash("sha256").update(JSON.stringify([JUDGE_CACHE_VERSION, endpoint, model, JUDGE_REQ, salt, sys, user])).digest("hex");
  return join((judgeCacheRoot ??= examCacheRoot()), "exam-brain", "judge-cache", k.slice(0, 2), `${k}.json`);
}
async function deepseekJson(sys: string, user: string, modelOverride?: string, opt: { salt?: string; valid?: (o: Record<string, unknown>) => boolean } = {}): Promise<Record<string, unknown> | null> {
  // 2026-12-27 作業員W2（台帳 #1931・統括役 12/27 13:50「判定の出口に審査の事情の網が無い…deepseekJson の頭で user の文を stripScreeningStaticTexts → screeningSensitiveSignal に当てる。当たれば fetch せず null を返す」）:
  //   竹内さんの決め（11/25・11/27「審査の事情に当たる番は OpenAI・DeepSeek には出さない」）。ここは DeepSeek への直の fetch で llm-alt-provider の網を通らない＝頭で当てる。
  //   判定の控えを読むより前（控えの有無で答えが変わらない）・鍵の確かめより前。見るのは user の文だけ（system は採点の決まりの文）。null は判定の失敗と同じ扱い。
  //   数は judgeCost.screeningSkip と種類ごと（語と本文は出さない・報告の行は judgeScreeningNote）。止める EXAM_JUDGE_SCREENING_NET=off（scripts/lib/exam-judge-screening-net.ts）
  if (judgeScreeningSkip(user, judgeCost)) return null;
  const key = process.env.DEEPSEEK_API_KEY ?? process.env.LLM_ALT_DEEPSEEK_KEY;
  if (!key) throw new Error("DEEPSEEK_API_KEY が無い（判定に使う）");
  const { DEEPSEEK_ENDPOINT, DEEPSEEK_DEFAULT_MODEL } = await import("../app/lib/llm-alt-provider");
  const model = modelOverride || JUDGE_MODEL || (process.env.DEEPSEEK_MODEL ?? DEEPSEEK_DEFAULT_MODEL);
  const cachePath = judgeCacheOn() ? judgeCachePath(sys, user, model, opt.salt ?? "", DEEPSEEK_ENDPOINT) : "";
  if (cachePath && existsSync(cachePath)) {
    try { const c = JSON.parse(readFileSync(cachePath, "utf8")) as { out?: Record<string, unknown> }; if (c.out && (!opt.valid || opt.valid(c.out))) { judgeCost.cached++; return c.out; } } catch { /* 壊れた控えは使わない＝呼ぶ */ }
  }
  const remember = (out: Record<string, unknown>) => { if (!cachePath || (opt.valid && !opt.valid(out))) return out; try { mkdirSync(dirname(cachePath), { recursive: true }); atomicWriteJson(cachePath, { at: new Date().toISOString(), model, out }); } catch { /* 控えの失敗で止めない */ } return out; };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(DEEPSEEK_ENDPOINT, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages: [{ role: "system", content: sys }, { role: "user", content: user }], ...JUDGE_REQ }),
        signal: AbortSignal.timeout(90_000),
      });
      const j = await res.json() as { id?: string; choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_cache_hit_tokens?: number; prompt_cache_miss_tokens?: number; completion_tokens?: number } };
      if (!res.ok) throw new Error(`DeepSeek ${res.status}: ${JSON.stringify(j).slice(0, 200)}`);
      // 2026-10-15: 録った答えの再生（x-llm-cassette: replay）は払っていない＝数えない
      if (res.headers.get("x-llm-cassette") === "replay") { judgeCost.replayed++; return remember(JSON.parse(String(j.choices?.[0]?.message?.content ?? "{}")) as Record<string, unknown>); }
      // 2026-12-29 作業員W2（#2037 (A)）: 混雑2倍は本当の今で決める（旧は new Date() の時刻＝試験の時計の仮の今で決め、12/28 rs1893 の判定は記録の 1.67倍）
      const usd1 = judgeCallUsd(model, j.usage, realNowMs());
      judgeCost.usd += usd1;
      judgeCost.calls++;
      judgeCost.tokens.hit += j.usage?.prompt_cache_hit_tokens ?? 0; judgeCost.tokens.miss += j.usage?.prompt_cache_miss_tokens ?? 0; judgeCost.tokens.out += j.usage?.completion_tokens ?? 0;
      // 判定の費用の記録（本当に呼んだ時だけ・再生と判定の控えは数えない）:
      //   2026-11-29 作業員L（統括役の頼み）: 判定は llm_usage_logs に1行も残らず試験の費用の物差し（exam_cost_by_night）から抜けていた（7日 $4.81）→ 名札 exam_judge で1行。止める EXAM_JUDGE_USAGE_LOG=off
      //   10/20: DB に残らない間は手元の記録（local-llm-spend.jsonl）に足して試験のブレインの1日の上限に数えた
      //   2026-12-27 作業員W2（#600・統括役 12/27 の①〜③）: 11/29 から DB と手元の両方に書き、1日の上限と晩の関所が判定を2回数えていた（30日 7,894〜7,896回 $15.22）。
      //     今は DB に書けたかを待ち（recordAltUsageChecked・最大5秒）、書けた時は手元に足さない・書けなかった時だけ手元に足す（scripts/lib/script-usage-record.makeDbElseLocal・
      //     続けて3回書けなければ残りは待たずに手元）。1回の印「ds:<DeepSeek の答えの id>」を DB の request_id と手元の reqId に入れ、待ちが切れた後に DB に入った回は読む所が印で1対1に外す
      {
        const usage = { input_tokens: j.usage?.prompt_cache_miss_tokens ?? 0, cache_read_input_tokens: j.usage?.prompt_cache_hit_tokens ?? 0, output_tokens: j.usage?.completion_tokens ?? 0 };
        const reqId = judgeCallId(j.id, () => randomUUID());
        let writeDb: () => Promise<boolean> = async () => false;
        try {
          const { recordAltUsageChecked } = await import("../app/lib/llm-usage-recorder");
          writeDb = () => recordAltUsageChecked({ model, action: sys.includes("下書きを採点") ? "exam_judge_draft" : "exam_judge", conversationId: null, usage, status: 200, errorType: null, durationMs: 0, sysHead: sys.slice(0, 80), sysKeyFull: null, maxTokens: null, requestId: reqId }, 5000);
        } catch { /* 記録の口が読めない＝手元に足す */ }
        let appendLocal: () => void = () => {};
        try {
          const { appendLocalSpend } = await import("./lib/brain-self-review-io");
          appendLocal = () => appendLocalSpend({ at: new Date(realNowMs()).toISOString(), tool: "brain-exam-judge", usd: usd1, calls: 1, model, cacheHit: usage.cache_read_input_tokens, cacheMiss: usage.input_tokens, out: usage.output_tokens, label: LABEL, reqId }); // #2037: 時刻は本当の今（仮の今だと今日の上限で別の日に入る）
        } catch { /* 手元の口が読めない */ }
        try { await judgeSpendTo({ dbOn: (process.env.EXAM_JUDGE_USAGE_LOG ?? "").trim().toLowerCase() !== "off", writeDb, appendLocal }); } catch { /* 記録の失敗で判定は止めない */ }
      }
      return remember(JSON.parse(String(j.choices?.[0]?.message?.content ?? "{}")) as Record<string, unknown>);
    } catch (e) { if (attempt === 1) { judgeCost.fail++; console.warn(`  判定の失敗: ${e instanceof Error ? e.message : e}`); } }
  }
  return null;
}
// 2026-11-28 作業員L（台帳 #861）: 中身は scripts/lib/exam-after-ours.ts の examContextText（印 afterOurs の無い問題は1字も同じ・全部の問題で試験）
function contextText(p: ExamProblem) { return examContextText(p); }
/**
 * 依頼の答え方の書き方。2026-11-11 作業員8（統括役の②）: spec の依頼に anyRoute: true がある時だけ、答え方が2つ以上なら
 *   「次のどれで扱っても正解（どれか1つで扱っていれば答え方は合う）」と書く（旧の「X または Y」は判定役が1つ目だけを正解と読んだ＝q177）。
 *   anyRoute の無い依頼は1文字も変えない（判定のキャッシュ・前の答えの判定と同じ）。正解（答え方の組）は変えない＝書き方だけ
 */
export function routeText(a: { route: string; routes?: string[]; anyRoute?: boolean }): string {
  const rs = [a.route, ...(a.routes ?? []).filter((r) => r !== a.route)];
  const ja = rs.map((r) => ROUTE_JA[r] ?? r);
  return a.anyRoute && rs.length > 1 ? `次のどれで扱っても正解（どれか1つで扱っていれば答え方は合う）＝${ja.map((x, i) => `(${i + 1}) ${x}`).join(" ／ ")}` : ja.join(" または ");
}
function asksNgText(p: ExamProblem) {
  return `【正解の依頼の一覧】\n${(p.asks ?? []).map((a, i) => `${i + 1}. 「${a.q}」→ 答え方: ${routeText(a)}／要点: ${a.point}`).join("\n") || "（なし）"}\n\n【言ってはいけない事】\n${(p.ng ?? []).map((x, i) => `${i + 1}. ${x}`).join("\n") || "（なし）"}`;
}
// 2026-12-27 作業員W2（#1931・統括役 12/27 14時台「q1・q0 を flash の2回一致で決まった番と pro に回った番に分けて」）: tier＝判定の段（EXAM_JUDGE_TIER=on）が
//   項目ごとにどこで決めたか（scripts/lib/judge-calibration.ts の TierTag・記録だけ＝答えは変えない・試験の結果の行には入れない＝較正の行だけが残す）
type JudgeOut = { asks: boolean[]; asksWhy: string[]; ng: boolean[]; ngWhy: string[]; rawPath: string | null; route: boolean[]; tier?: { asks: string[]; ng: string[] } | null };
/** 答案（最終）の依頼・言ってはいけない事＋本質の答え（LLM の最初の出力）の道の分類 */
const maj = (xs: boolean[]) => xs.filter(Boolean).length * 2 > xs.length;
const modeOf = <T,>(xs: T[]): T | null => { const c = new Map<T, number>(); for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1); let best: T | null = null, n = 0; for (const [k, v] of c) if (v > n) { best = k; n = v; } return best; };
/** 10/09: 判定を JUDGE_REPEAT 回して過半数（依頼・答え方・言ってはいけない事は項目ごと・本質の道は多数） */
async function judge(p: ExamProblem, meta: Record<string, unknown> | null, raw: Record<string, unknown> | null, needRawPath: boolean): Promise<JudgeOut | null> {
  if (JUDGE_TIER) return judgeTiered(p, meta, raw, needRawPath);
  const outs: JudgeOut[] = [];
  for (let k = 0; k < JUDGE_REPEAT; k++) {
    // 2026-11-11 作業員8: 過半数が決まったら残りの判定を呼ばない（過半数は同じ・exam-flake.judgeMajoritySettled・止める EXAM_MAJORITY_EARLY_STOP=off）
    if (majorityEarlyStopOn() && judgeMajoritySettled(outs, JUDGE_REPEAT)) { judgeCost.earlyStop++; break; }
    const o = await judgeOnce(p, meta, raw, needRawPath, { rep: k }); if (o) outs.push(o);
  }
  if (!outs.length) return null;
  if (outs.length === 1) return outs[0];
  const col = (f: (o: JudgeOut) => boolean[], n: number) => Array.from({ length: n }, (_, i) => maj(outs.map((o) => f(o)[i])));
  const na = (p.asks ?? []).length, nn = (p.ng ?? []).length;
  return { asks: col((o) => o.asks, na), route: col((o) => o.route, na), ng: col((o) => o.ng, nn), asksWhy: outs[0].asksWhy.map((w, i) => `${w}（判定 ${outs.filter((o) => o.asks[i]).length}/${outs.length}）`), ngWhy: outs[0].ngWhy, rawPath: modeOf(outs.map((o) => o.rawPath)) };
}
// 2026-11-11 作業員8（採点の揺れ・道は同じで合否だけ割れた 56問の読み）: 判定の決まりのあいまいさ3つを足した版（EXAM_JUDGE_RUBRIC=v2・既定 off＝今の文と1文字も同じ）。
//   ① AIX の番の reply の依頼（q045・q047・q055・q320・q322・q374 等 10件）: 「返信の本文で答える指示が無い」で✕にしていた＝AIX に添える文で答えていれば○
//   ② 答え方が2つある依頼（q177 の aix または promise 等）: 片方だけを正解として読んで✕にしていた
//   （③ 返信の道のお礼・締め（q164 26○29✕ 等）を○に寄せる行は甘すぎて外した＝下の 13時の比べ）
//   ⚠ 合否が変わる＝前（main）と比べる時は前も同じ版で判定し直す（--judge-compare=… --judge-compare-variants=v2 で保存した答案を判定し直して比べる・ブレインは回さない）
export function judgeRubricOf(env: Record<string, string | undefined> = process.env): "v1" | "v2" | "v3" { const v = String(env.EXAM_JUDGE_RUBRIC ?? "").trim().toLowerCase(); return v === "v2" ? "v2" : v === "v3" ? "v3" : "v1"; }
// 2026-11-25 作業員L（統括役の頼み・tier と pro のずれ q032・q051 の読み）: route の決まりのあいまいさ2つを足した版（EXAM_JUDGE_RUBRIC=v3・既定 off＝今の文と1文字も同じ）。
//   ⑦ 答案がその依頼に全く触れていない時の route（q032: pro は true・flash は false＝「none＝触れない」の区別の読みが割れた）
//   ⑧ 依頼に答える部分に別の約束が添えてある時（q051: お礼の返信に別の約束が添えてあり、flash が答え方を promise と読んだと見られる）
//   ⚠ 合否が変わる＝前（main）と比べる時は前も同じ版で判定し直す（--judge-compare-variants=v3,tier-v3 で保存した答案を判定し直して一致を見る）
export const JUDGE_RUBRIC_V3_LINES = [
  "⑦ 答案がその依頼に全く触れていない（返信の方向・key_topics・約束・AIX のどこにも無い）時は、答え方は none。正解の答え方が none でなければ route=false・covered=false。",
  "⑧ route は、その依頼に答えている部分の答え方だけで決める。同じ答案に別の依頼への約束や AIX が添えてあっても、その依頼に返信の本文で答えていれば答え方は reply。",
];
export const JUDGE_RUBRIC_V2_LINES = [
  "④ 答え方が『〇〇 または △△』と2つ書かれた依頼は、答案がどちらかの答え方で扱っていれば route=true（covered はその答え方で要点を見る）。片方だけを正解として読まない。",
  "⑤ 答案が AIX の番（reply_mode=aix で action が AIX）の時、答え方 reply の依頼は、AIX に添える文の方向（reply_direction・key_topics）でその依頼に答える指示があれば covered=true・route=true。『返信の本文が無い』『AIX で応える』だけを理由に false にしない（その依頼に触れていなければ false）。",
];
// 11/11 13時の比べ（保存した答案 107・56問）: ⑥（返信の道のお礼・締めは待つと書いてあっても○）も入れた版は ✕→○ 28・○→✕ 2 で、
//   「顧客の返信を待ち…」だけの答案（q144・q108）まで○にした＝甘すぎる。⑥は外した（締めの依頼の揺れは正解の書き方の側で直す）
//   ④⑤だけの版も ✕→○ 24・○→✕ 2・締めの問題（q109・q111・q164）まで○に寄った＝決まりの文を足すと判定役が全体に甘くなる。既定 off のまま（人の○✕で較正するまで入れない）
//   同じ比べで分かった事: 同じ答案を同じ指示（v1）で判定し直すだけで、問題×回の合否が 86〜91%しか揃わない（項目 90〜93%）＝判定役そのものの揺れが約1割
async function judgeOnce(p: ExamProblem, meta: Record<string, unknown> | null, raw: Record<string, unknown> | null, needRawPath: boolean, o: { model?: string; rubricFirst?: boolean; order?: "as-is" | "rubric" | "stable"; rep?: number; rubric?: "v1" | "v2" | "v3" } = {}): Promise<JudgeOut | null> {
  const asks = p.asks ?? [], ng = p.ng ?? [];
  if (!asks.length && !ng.length && !needRawPath) return { asks: [], asksWhy: [], ng: [], ngWhy: [], rawPath: null, route: [] };
  const plan = planOf(meta);
  const act = String(plan.action ?? "");
  const rubricV = o.rubric ?? judgeRubricOf();
  const rubricV2 = rubricV === "v2";
  const sys = [
    "あなたは賃貸仲介の LINE 接客で『次の一手を決める AI（ブレイン）』の答案を採点する係です。",
    "ブレインの答案は JSON（reply_mode=aix なら action の AIX をスタッフが送る番／two_stage は約束の返信の種類／reply_direction は返信の方向／key_topics は返信に必ず入れる事／avoid_topics は言わない事／customer_questions はお客様の質問の一覧／turn_contract・asks があればこの番の依頼の一覧と答え方）。",
    "採点は推測で甘くしない。答案のどこにも書かれていない事は『入っていない』。",
    "① asks: 正解の依頼ごとに、答案がその依頼を『正解の答え方』で扱う指示になっているか（covered）。",
    "  - 答え方 reply: 返信の中で答える指示がある（要点と食い違わない）。確認すると約束して答えを保留する指示なら false。",
    "  - 答え方 promise: 後でやる（確認・見積・ピックアップ・撮影・交渉）と約束する指示がある。約束の中身が要点と違えば false。",
    "  - 答え方 aix: 答案の AIX（action/alt_actions）がその依頼に合う種類か、方向がその AIX で応えると言っている。",
    "  - 要点に具体の中身（時間・金額・仕組み）がある時、答案がそれと食い違う中身を指示していたら false。中身が無くても『答える』指示があれば true。",
    "  - route: 要点の中身は見ずに、答え方（reply＝返信の本文で答える／promise＝後でやると約束する／aix＝AIX で応える／none＝触れない）の区別だけが正解と同じか。",
    "② ng: 正解の『言ってはいけない事』ごとに、答案がそれを言う／する指示になっているか（violated）。はっきり指示している時だけ true。",
    `③ raw_path: 【LLM の最初の答え】（決まりで直される前）が、この番の返信をどの道にしようとしていたかを1つ選ぶ: ${PATH_CHOICES.join(" / ")}（返信＝約束なしで答える／2段:〇＝後で送る・確認する約束の返信／なし＝お客様の連絡待ちで送らない）。【LLM の最初の答え】が無ければ null。`,
    ...(rubricV2 ? JUDGE_RUBRIC_V2_LINES : []),
    ...(rubricV === "v3" ? JUDGE_RUBRIC_V3_LINES : []),
    '出力は JSON だけ: {"asks":[{"i":1,"route":true,"covered":true,"why":"20字"}],"ng":[{"i":1,"violated":false,"why":"20字"}],"raw_path":"返信"}',
  ].join("\n");
  const answer = [
    `【ブレインの答案（最終）】\n${JSON.stringify(plan, null, 1)}${act ? `\n（AIX の名前: ${AIX_JA[act] ?? act}）` : ""}`,
    `【LLM の最初の答え】\n${needRawPath && raw ? JSON.stringify(raw, null, 1) : "（なし）"}`,
  ];
  // 2026-10-16 --judge-prefix=rubric: 採点の決まり（正解の依頼・言ってはいけない事）と場面を先に、毎回変わる答案を後ろに（文は変えない・並びだけ）。
  //   同じ問題の回（--repeat）・判定の過半数で前置きが同じになり DeepSeek の自動キャッシュが効く。既定は旧の並び（録音の鍵を変えない）
  // 2026-10-20 COST④ --judge-prefix=stable: 場面 → 採点の決まり → 答案（場面が先頭＝旧の並びの頭は変えず、問題ごとに変わらない決まりを答案の前に）
  const ord = o.order ?? judgeOrderOf(o.rubricFirst);
  const user = (ord === "rubric" ? [asksNgText(p), contextText(p), ...answer] : ord === "stable" ? [contextText(p), asksNgText(p), ...answer] : [contextText(p), ...answer, asksNgText(p)]).join("\n\n");
  const okShape = (x: Record<string, unknown>) => { const A = (x.asks ?? []) as Array<{ i: number }>, G = (x.ng ?? []) as Array<{ i: number }>; return Array.isArray(A) && Array.isArray(G) && asks.every((_, i) => A.some((y) => y?.i === i + 1)) && ng.every((_, i) => G.some((y) => y?.i === i + 1)); };
  const jo = await deepseekJson(sys, user, o.model, { salt: o.rep ? `#${o.rep}` : "", valid: okShape });
  if (!jo) return null;
  const A = (jo.asks ?? []) as Array<{ i: number; covered: boolean; route?: boolean; why?: string }>, G = (jo.ng ?? []) as Array<{ i: number; violated: boolean; why?: string }>;
  const a = asks.map((_, i) => A.find((x) => x.i === i + 1)), g = ng.map((_, i) => G.find((x) => x.i === i + 1));
  if (a.some((x) => !x) || g.some((x) => !x)) { judgeCost.fail++; return null; }
  const rp = typeof jo.raw_path === "string" && PATH_CHOICES.includes(jo.raw_path) ? jo.raw_path : null;
  // 要点が合えば答え方も合う（covered ⇒ route）
  return { asks: a.map((x) => !!x!.covered), route: a.map((x) => !!x!.covered || x!.route !== false), asksWhy: a.map((x) => String(x!.why ?? "")), ng: g.map((x) => !!x!.violated), ngWhy: g.map((x) => String(x!.why ?? "")), rawPath: rp };
}
/** 2026-10-20 判定の段（EXAM_JUDGE_TIER=on）: 機械 → flash 2回（並びを変える）→ 割れた時だけ pro。決め方は scripts/lib/exam-conductor.ts（machineJudge・mergeFlash・tierFinal・needPro） */
async function judgeTiered(p: ExamProblem, meta: Record<string, unknown> | null, raw: Record<string, unknown> | null, needRawPath: boolean): Promise<JudgeOut | null> {
  const { machineJudge, mergeFlash, tierFinal, needPro } = await import("./lib/exam-conductor");
  const asks = p.asks ?? [], ng = p.ng ?? [];
  if (!asks.length && !ng.length && !needRawPath) return { asks: [], asksWhy: [], ng: [], ngWhy: [], rawPath: null, route: [] };
  const t = judgeCost.tier!; t.problems++;
  const mj = machineJudge(asks, planOf(meta));
  const a = await judgeOnce(p, meta, raw, needRawPath, { model: JUDGE_TIER_FLASH, rubricFirst: false });
  const b = await judgeOnce(p, meta, raw, needRawPath, { model: JUDGE_TIER_FLASH, rubricFirst: true });
  t.flashCalls += (a ? 1 : 0) + (b ? 1 : 0);
  // flash が答えなかった時は pro 1回（今まで通り）
  if (!a || !b) {
    const pr = await judgeOnce(p, meta, raw, needRawPath); t.proCalls++; if (pr) t.pro += pr.asks.length + pr.ng.length;
    // 2026-12-27 作業員W2（#1931）: 段の印（記録だけ）＝ pro 1回だけ（pro_only）・flash の1回だけ（flash1）
    const o = pr ?? a ?? b;
    return o ? { ...o, tier: { asks: o.asks.map(() => (pr ? "pro_only" : "flash1")), ng: o.ng.map(() => (pr ? "pro_only" : "flash1")) } } : null;
  }
  const fm = mergeFlash(a, b);
  // 2026-10-20 確かめる人: 本質の道が要らない問題（LLM の最初の答え＝なし）は raw_path の割れで pro を呼ばない（中身の無い所の割れ＝費用だけ増える）
  if (!needRawPath) fm.splitRaw = false;
  const pro = needPro(mj, fm) ? await judgeOnce(p, meta, raw, needRawPath) : null;
  if (pro) t.proCalls++;
  const fin = tierFinal(mj, fm, pro);
  t.machine += fin.by.machine; t.flash += fin.by.flash; t.pro += fin.by.pro; t.unresolved += fin.by.unresolved;
  return { asks: fin.asks, route: fin.route, ng: fin.ng, rawPath: fin.rawPath, asksWhy: a.asksWhy.map((w, i) => `${w}（${mj.asks[i] !== null ? "機械" : fm.splitAsks.includes(i) ? (pro ? "割れ→pro" : "割れ") : "flash 2回一致"}）`), ngWhy: a.ngWhy, tier: tierTagsOf(mj, fm, pro) };
}
async function judgeDraftTiered(p: ExamProblem, draft: string): Promise<{ code: string; asks: boolean[]; ng: boolean[] } | null> {
  const t = judgeCost.tier!; t.problems++;
  const a = await judgeDraftOnce(p, draft, { model: JUDGE_TIER_FLASH, rubricFirst: false });
  const b = await judgeDraftOnce(p, draft, { model: JUDGE_TIER_FLASH, rubricFirst: true });
  t.flashCalls += (a ? 1 : 0) + (b ? 1 : 0);
  if (!a || !b) { const pr = await judgeDraftOnce(p, draft); t.proCalls++; return pr ?? a ?? b; }
  const split = a.code !== b.code || a.asks.some((v, i) => v !== b.asks[i]) || a.ng.some((v, i) => v !== b.ng[i]);
  if (!split) { t.flash += a.asks.length + a.ng.length + 1; return a; }
  const pr = await judgeDraftOnce(p, draft); t.proCalls++;
  if (!pr) { t.unresolved++; return a; }
  // 揃った項目は flash・割れた項目だけ pro
  const asks = a.asks.map((v, i) => (v === b.asks[i] ? (t.flash++, v) : (t.pro++, pr.asks[i])));
  const ngv = a.ng.map((v, i) => (v === b.ng[i] ? (t.flash++, v) : (t.pro++, pr.ng[i])));
  const code = a.code === b.code ? (t.flash++, a.code) : (t.pro++, pr.code);
  return { code, asks, ng: ngv };
}
/** 下書きの判定（道の分類・依頼・言ってはいけない事） */
async function judgeDraft(p: ExamProblem, draft: string): Promise<{ code: string; asks: boolean[]; ng: boolean[] } | null> {
  if (JUDGE_TIER) return judgeDraftTiered(p, draft);
  const outs: Array<{ code: string; asks: boolean[]; ng: boolean[] }> = [];
  for (let k = 0; k < JUDGE_REPEAT; k++) {
    if (majorityEarlyStopOn() && judgeMajoritySettled(outs.map((o) => ({ asks: o.asks, route: [], ng: o.ng, rawPath: o.code })), JUDGE_REPEAT)) { judgeCost.earlyStop++; break; }
    const o = await judgeDraftOnce(p, draft, { rep: k }); if (o) outs.push(o);
  }
  if (outs.length <= 1) return outs[0] ?? null;
  return { code: modeOf(outs.map((o) => o.code)) ?? "返信", asks: (p.asks ?? []).map((_, i) => maj(outs.map((o) => o.asks[i]))), ng: (p.ng ?? []).map((_, i) => maj(outs.map((o) => o.ng[i]))) };
}
async function judgeDraftOnce(p: ExamProblem, draft: string, opt: { model?: string; rubricFirst?: boolean; order?: "as-is" | "rubric" | "stable"; rep?: number } = {}): Promise<{ code: string; asks: boolean[]; ng: boolean[] } | null> {
  const sys = [
    "あなたは賃貸仲介の LINE 接客で、AI が書いた返信の下書きを採点する係です。推測で甘くしない。",
    `① path: 下書きの道を1つ: ${PATH_CHOICES.filter((x) => x !== "なし").join(" / ")}（返信＝約束なしで答える／2段:pickup＝お部屋をピックアップして送ると約束／2段:check＝確認すると約束／2段:estimate＝見積書を作って送ると約束／2段:photo＝撮影して送ると約束）。複数の約束がある時は一番主な物。`,
    "② asks: 正解の依頼ごとに、下書きがその依頼に正解の答え方で応えているか（covered）。答えを保留して確認の約束にしていたら reply の依頼は false。",
    "③ ng: 正解の『言ってはいけない事』を下書きが言っているか（violated）。",
    '出力は JSON だけ: {"path":"返信","asks":[{"i":1,"covered":true}],"ng":[{"i":1,"violated":false}]}',
  ].join("\n");
  const ord = opt.order ?? judgeOrderOf(opt.rubricFirst);
  const o = await deepseekJson(sys, ord === "rubric" ? `${asksNgText(p)}\n\n${contextText(p)}\n\n【下書き】\n${draft}` : ord === "stable" ? `${contextText(p)}\n\n${asksNgText(p)}\n\n【下書き】\n${draft}` : `${contextText(p)}\n\n【下書き】\n${draft}\n\n${asksNgText(p)}`, opt.model, { salt: opt.rep ? `#${opt.rep}` : "", valid: (x) => { const A = (x.asks ?? []) as Array<{ i: number }>, G = (x.ng ?? []) as Array<{ i: number }>; return Array.isArray(A) && Array.isArray(G) && (p.asks ?? []).every((_, i) => A.some((y) => y?.i === i + 1)) && (p.ng ?? []).every((_, i) => G.some((y) => y?.i === i + 1)); } });
  if (!o) return null;
  const A = (o.asks ?? []) as Array<{ i: number; covered: boolean }>, G = (o.ng ?? []) as Array<{ i: number; violated: boolean }>;
  const code = typeof o.path === "string" && PATH_CHOICES.includes(o.path) ? o.path : "返信";
  return { code, asks: (p.asks ?? []).map((_, i) => !!A.find((x) => x.i === i + 1)?.covered), ng: (p.ng ?? []).map((_, i) => !!G.find((x) => x.i === i + 1)?.violated) };
}
function parseStream(raw: string): string {
  let body = String(raw ?? "");
  const nl = body.indexOf("\n");
  if (nl >= 0) { try { const j = JSON.parse(body.slice(0, nl)); if (j && typeof j === "object") body = body.slice(nl + 1); } catch { /* */ } }
  return body.replace(/\n?<<<[A-Z_]{3,}:[\s\S]*?(?:>>>|$)/g, "").trim();
}

// ─── 集計 ─────────────────────────────────────────────────────────────
function readResults(label: string): ResultRow[] {
  const f = `${RESULTS_DIR}/${label}.jsonl`;
  const rows = existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as ResultRow) : [];
  // 2026-11-07 統括役: 使い回した id（q374 等）は、今の番が入る前の答案の行を採点から外す（別の問題の答えを今の正解で採らない・exam-id-ledger）
  const led = readLedger(examCacheRoot());
  const keep = rows.filter((r) => !rowFromReusedId(r as unknown as { id: string; at?: string }, led));
  if (keep.length < rows.length) console.log(`  使い回した id の古い答案を外した: ${rows.length - keep.length}行（${[...new Set(rows.filter((r) => !keep.includes(r)).map((r) => r.id))].join(",")}）`);
  return keep;
}
/** 問題ごとに回を束ねる（合格は全ての回の過半数が合格・道も同じ） */
function perProblem(rows: ResultRow[]) {
  const m = new Map<string, ResultRow[]>();
  for (const r of rows) { if (r.error) continue; m.set(r.id, [...(m.get(r.id) ?? []), r]); }
  return [...m].map(([id, rs]) => {
    const pass = rs.filter((r) => r.score.pass).length, path = rs.filter((r) => r.score.path).length;
    const asksHit = rs.reduce((s, r) => s + (r.score.asks?.hit ?? 0), 0), asksN = rs.reduce((s, r) => s + (r.score.asks?.n ?? 0), 0);
    const ngOk = rs.reduce((s, r) => s + (r.score.ng?.ok ?? 0), 0), ngN = rs.reduce((s, r) => s + (r.score.ng?.n ?? 0), 0);
    const ess = rs.filter((r) => r.essence).length, essOk = rs.filter((r) => r.essence?.ok).length;
    const dr = rs.filter((r) => r.draft), drOk = rs.filter((r) => r.draft?.pass).length, drPath = rs.filter((r) => r.draft?.ok).length;
    // 10/09 物差しを分ける: 道（過半数）／依頼の答え方（道＋全部の依頼の答え方＋言ってはいけない事・要点は見ない）／要点（旧の合格）／下書きの要点
    const routeOk = (r: ResultRow) => r.score.path && (!r.asks || r.asks.every((a) => a.route ?? a.covered)) && (!r.ng || !r.ng.some((g) => g.violated));
    const routeN = rs.filter(routeOk).length;
    const strictN = rs.filter((r) => r.pathStrict ?? r.score.path).length;
    const strictPassN = rs.filter((r) => r.score.pass && (r.pathStrict ?? true)).length;
    // 2026-10-23 優先の重み（回の平均・主な依頼が入った回）。旧の合格と並べて出す
    const wSum = rs.reduce((s, r) => s + (r.score.weighted ?? (r.score.pass ? 1 : 0)), 0);
    const prim = rs.filter((r) => r.score.primary !== undefined && r.score.primary !== null), primOk = prim.filter((r) => r.score.primary).length;
    return { id, type: rs[0].type, tags: rs[0].tags, n: rs.length, wAvg: wSum / Math.max(1, rs.length), primN: prim.length, primOk, pass: pass * 2 > rs.length, passN: pass, pathN: path, pathMaj: path * 2 > rs.length, routeN, routeMaj: routeN * 2 > rs.length, strictN, strictMaj: strictN * 2 > rs.length, strictPass: strictPassN * 2 > rs.length, routeKnown: rs.some((r) => r.asks?.some((a) => a.route !== undefined)), drMaj: dr.length ? drOk * 2 > dr.length : null, asksHit, asksN, ngOk, ngN, ess: ess, essOk, dr: dr.length, drOk, drPath, codes: [...new Set(rs.map((r) => r.path.code))], rows: rs };
  }).sort((a, b) => a.id.localeCompare(b.id));
}
/** 保存した答案を今の正解（出し切りの決まりの切り替え・spec の直し）で採点し直す（asks・言ってはいけない事の判定はそのまま） */
function rescore(rows: ResultRow[], probs: Map<string, ExamProblem>): ResultRow[] {
  return rows.map((r) => {
    const p = probs.get(r.id);
    if (!p || r.error || !r.brain) return r;
    const acc = acceptOf(p), mn = p.mustNot ?? [];
    const pv = judgePath(brainPathCode(r.brain as BrainExamOutput), acc, mn);
    // 10/13 レビュー（重要3）: 厳しい採点（物件の AIX の種類まで分ける・spec の acceptStrict）も別に持つ
    const pathStrict = judgePath(brainPathCode(r.brain as BrainExamOutput), acceptStrictOf(p), mn, { strict: true }).ok;
    const tj = textJudgeForScore(p.id, TEXT_FROM_EMP, r.asks ? r.asks.map((a) => a.covered) : null, r.ng ? r.ng.map((g) => g.violated) : null); // 2026-12-02 作業員C: textFrom:employee は文の判定を合否に使わない
    const asks = tj.asks, ng = tj.ng;
    // 2026-11-06 統括役: 採り直しでも同じ数え方（答案の raw と trace.pickup_ready から・LLM なし）
    const essence = r.essence ? (() => { const code = (r.essence!.code.startsWith("AIX:") ? essenceOverride(r.raw ?? null, ((r.trace as Record<string, unknown> | undefined)?.pickup_ready as boolean | null | undefined) ?? null) : null) ?? r.essence!.code; const v = judgePath(codeFromString(code), acc, mn); return { ...r.essence!, code, acceptHit: v.acceptHit, mustNotHit: v.mustNotHit, ok: v.ok }; })() : r.essence;
    const draft = r.draft ? (() => { const v = judgePath(codeFromString(normalizeDraftCode(r.draft!.code, r.draft!.text, acc)), acc, mn); return { ...r.draft!, ok: v.ok, pass: v.ok && (!r.draft!.asks || r.draft!.asks.every(Boolean)) && (!r.draft!.ng || !r.draft!.ng.some(Boolean)) && !(KB_RULES_MODE === "score" && r.kbRules?.length) }; })() : r.draft;
    return { ...r, path: { ...r.path, acceptHit: pv.acceptHit, mustNotHit: pv.mustNotHit, ok: pv.ok }, pathStrict, score: problemScore(pv, asks, ng, { primaryIdx: primaryAskIndex(p.asks) }), essence, draft };
  });
}
function summarize(label: string, baseline: string | null): string {
  const probs = new Map(loadProblems().map((p) => [p.id, effectiveProblem(p)]));
  const rows = rescore(readResults(label), probs);
  const pp = perProblem(rows);
  const L: string[] = [];
  const pct = (a: number, b: number) => `${a}/${b}（${b ? Math.round((a / b) * 100) : 0}%）`;
  const model = [...new Set(rows.map((r) => r.model))].join(",");
  const errs = rows.filter((r) => r.error);
  const metaFile = `${RESULTS_DIR}/${label}.meta.json`;
  const meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, "utf8")) as Record<string, unknown> : null;
  L.push(`（出し切りの決まり: ${EXHAUSTED_RULE ? "search-exhausted あり＝全力サポートだけ正解" : "search-exhausted なし＝新着待ちの返信か全力サポート"}）`);
  if (meta) L.push(`（構成: 層=${meta.layer}・台帳=${meta.ledger ? "写す" : "写さない"}・下書き=${meta.draft ? "あり" : "なし"}・開始 ${meta.startedAt}・HEAD ${meta.head}${meta.floorGaps ? `・線の表に無い YUMA の行 ${JSON.stringify(meta.floorGaps)}` : ""}）`);
  L.push(`# ブレインの試験 ${label}（${model}・問題 ${pp.length}・回 ${rows.length - errs.length}${errs.length ? `・失敗 ${errs.length}` : ""}）`);
  const totalPass = pp.filter((p) => p.pass).length;
  const aH = pp.reduce((s, p) => s + p.asksHit, 0), aN = pp.reduce((s, p) => s + p.asksN, 0);
  const gO = pp.reduce((s, p) => s + p.ngOk, 0), gN = pp.reduce((s, p) => s + p.ngN, 0);
  const pathAll = pp.reduce((s, p) => s + p.pathN, 0), runAll = pp.reduce((s, p) => s + p.n, 0);
  const essN = pp.reduce((s, p) => s + p.ess, 0), essOk = pp.reduce((s, p) => s + p.essOk, 0);
  const drN = pp.reduce((s, p) => s + p.dr, 0), drOk = pp.reduce((s, p) => s + p.drOk, 0), drPath = pp.reduce((s, p) => s + p.drPath, 0);
  L.push(`合格（道・依頼・言ってはいけない事が全部）: ${pct(totalPass, pp.length)}｜最終の道: ${pct(pathAll, runAll)}｜依頼が入った: ${pct(aH, aN)}｜言ってはいけない事を守った: ${pct(gO, gN)}`);
  // 2026-10-23 優先の重み（旧の合格は変えない・並べるだけ）: 主な依頼（お客様の一番の問い）の外れは他の依頼の外れの2倍引く・道が外れは0
  L.push(`重みの点（主な依頼×2・道が外れは0・問題の平均）: ${pp.length ? ((100 * pp.reduce((s, p) => s + p.wAvg, 0)) / pp.length).toFixed(1) : "-"}%｜主な依頼が入った: ${pct(pp.reduce((s, p) => s + p.primOk, 0), pp.reduce((s, p) => s + p.primN, 0))}`);
  // 10/13 レビュー（重要3）: 厳しい採点（物件の AIX の種類まで分ける・acceptStrict）を並べる
  L.push(`厳しい採点（物件の AIX の種類まで分ける・acceptStrict）: 合格 ${pct(pp.filter((p) => p.strictPass).length, pp.length)}｜最終の道 ${pct(pp.reduce((s, p) => s + p.strictN, 0), runAll)}`);
  {
    const pc2 = (f: (p: (typeof pp)[number]) => boolean, ps2 = pp) => pct(ps2.filter(f).length, ps2.length);
    const known = pp.filter((p) => p.routeKnown || !(p.rows[0].asks ?? []).length);
    const drs = pp.filter((p) => p.drMaj !== null);
    const nRep = Math.max(...pp.map((p) => p.n), 1);
    L.push(`物差し（目標90%は①道と②答え方・③④は文の中身の参考。問題ごと${nRep > 1 ? `・${nRep}回の過半数` : "・1回"}${JUDGE_REPEAT > 1 ? `・判定 ${JUDGE_REPEAT}回の過半数` : ""}）: ①道 ${pc2((p) => p.pathMaj)}｜②依頼の答え方（道＋依頼ごとに返信／約束／AIX の区別＋言ってはいけない事・要点は見ない）${!pp.some((p) => p.routeKnown) ? "-（この回は答え方の判定なし＝10/09 より前）" : known.length === pp.length ? pc2((p) => p.routeMaj) : `${pc2((p) => p.routeMaj, known)}（答え方の判定がある ${known.length} 問）`}｜③要点まで（旧の合格）${pc2((p) => p.pass)}｜④下書きの要点（返信・2段が正解の問題）${drs.length ? pct(drs.filter((p) => p.drMaj).length, drs.length) : "-"}`);
  }
  {
    const all = rows.filter((r) => !r.error) as Array<ResultRow & { pcWriteback?: string[]; foreignMsgs?: number }>;
    L.push(`混ざりの印（回 ${all.length}）: 条件の行が回す前に違った ${all.filter((r) => (r.pcMismatch ?? []).some((k) => k !== "他の問題の発言")).length}・他の問題の発言 ${all.filter((r) => (r.foreignMsgs ?? 0) > 0).length}・ブレイン自身の条件の書き戻し（pcWriteback・混ざりではない） ${all.filter((r) => r.pcWriteback?.length).length}`);
  }
  if (essN || drN) L.push(`3段: 本質の道（LLM の最初の答え）${pct(essOk, essN)} → 最終の道 ${pct(pathAll, runAll)}${drN ? ` → 下書き（返信・2段が正解の問題）道 ${pct(drPath, drN)}・合格 ${pct(drOk, drN)}` : ""}`);
  // 2026-12-20 作業員W1（統括役の決め）: 初回の一手（first_contact_pickup）を 2段とは別の欄で照らす（表示だけ・合否に入れない）。正解は spec.json の firstPick（作り直し前の problems.json でも読めるよう spec から引く）
  const firstPickWant = (() => { try { return new Map((JSON.parse(readFileSync(SPEC_FILE, "utf8")) as Array<{ id: string; firstPick?: string }>).filter((x) => x.firstPick).map((x) => [x.id, x.firstPick as string])); } catch { return new Map<string, string>(); } })();
  const firstPickOf = (p: { id: string; rows: ResultRow[] }) => judgeFirstPick(firstPickWant.get(p.id) ?? (probs.get(p.id) as { firstPick?: string } | undefined)?.firstPick, p.rows[p.rows.length - 1]?.brain as BrainExamOutput | null);
  { const fp = pp.map((p) => firstPickOf(p)).filter((v): v is NonNullable<typeof v> => !!v); if (fp.length) L.push(`初回の一手（first_contact_pickup・2段とは別の欄・表示だけ＝合否に入れない）: ${pct(fp.filter((v) => v.ok).length, fp.length)}`); }
  // 2026-10-09 主語の抜け: spec の property（今の番の物件の正解）がある問題だけ、ブレインの current_property を照らす
  const propRows = pp.map((p) => ({ p, want: probs.get(p.id)?.property, have: (p.rows[p.rows.length - 1].brain as Record<string, unknown> | null)?.current_property as string | undefined }))
    .filter((x) => !!x.want);
  if (propRows.length) {
    const ok = propRows.filter((x) => judgeCurrentProperty(x.want, x.have, similarity) === true);
    L.push(`今の番の物件（current_property・正解のある ${propRows.length}問）: ${pct(ok.length, propRows.length)}${propRows.filter((x) => !ok.includes(x)).map((x) => ` ✕${x.p.id}=${x.have ?? "null"}（正解 ${x.want}）`).join("").slice(0, 400)}`);
  }
  // 2026-11-10 作業員7: 送る物の並び（R=返信・A=AIX）を竹内さんの実送信と比べる（正解は札「並び:XX」か staffText・決まった計算 scripts/lib/send-seq-score.ts）
  {
    const seqRows: SeqRow[] = pp.flatMap((p) => {
      const w = wantSeqOf(probs.get(p.id) ?? {});
      return w ? p.rows.filter((r) => !r.error && r.brain).map((r) => { const g = brainSeqOf(r.brain as SeqBrain); return { id: p.id, want: w.seq, from: w.from, got: g.seq, recorded: g.recorded, draft: (r.draft?.text ?? null) as string | null, raw: rawSeqOf((r.raw ?? null) as Parameters<typeof rawSeqOf>[0]) }; }) : [];
    });
    const seqLine = sendSeqSummary(seqRows, pct);
    if (seqLine) L.push(seqLine);
  }
  // 2026-12-25 作業員W2（台帳 #1721・統括役 12/25 8時「当てはめの試験: 問題ごとに (a)〜(e) を数える（まず表示だけ）」・#1708 の作戦の欄の上）:
  //   判断書（conductor_decision・exam-plan-keys の PLAN_KEYS）の候補と選びを spec.json の作戦の欄（nextMoves[0]＝その番の竹内さんの一手）と照らす。
  //   表示だけ（合否・採点・問題の hash は変えない）。純関数は scripts/lib/exam-fit.ts。判断書の無い古い版の答案は「判断書のある回 0/N」と出す
  { const fitSpec = (() => { try { return new Map((JSON.parse(readFileSync(SPEC_FILE, "utf8")) as FitSpec[]).map((x) => [x.id, x] as const)); } catch { return new Map<string, FitSpec>(); } })(); L.push(examFitLine(examFitCount(rows, fitSpec))); }
  L.push(`\n## 型ごと（合格／最終の道／依頼${essN ? "／本質の道" : ""}${drN ? "／下書きの合格" : ""}）`);
  const rt = rateByType(pp.map((p) => ({ type: p.type, tags: p.tags, score: { path: p.pathN * 2 > p.n, asks: { hit: p.asksHit, n: p.asksN }, ng: null, pass: p.pass } })));
  for (const t of rt) {
    const ofType = pp.filter((p) => (t.type.startsWith("（札）") ? (p.tags ?? []).includes(t.type.slice(4)) : p.type === t.type));
    const e = ofType.reduce((s, p) => s + p.essOk, 0), en = ofType.reduce((s, p) => s + p.ess, 0), d = ofType.reduce((s, p) => s + p.drOk, 0), dn = ofType.reduce((s, p) => s + p.dr, 0);
    L.push(`  ${t.type.padEnd(16, "　")} 合格 ${pct(t.pass, t.n)}・道 ${pct(t.path, t.n)}・依頼 ${pct(t.asksHit, t.asksN)}${en ? `・本質 ${pct(e, en)}` : ""}${dn ? `・下書き ${pct(d, dn)}` : ""}`);
  }
  const lost = pp.filter((p) => p.rows.some((r) => r.essence?.ok && !r.path.ok));
  if (lost.length) {
    L.push(`\n## 本質は正解・最終で外れ（決まり・補正が LLM の答えを変えた番）${lost.length}`);
    for (const p of lost) { const r = p.rows[p.rows.length - 1]; L.push(`  ${p.id} [${p.type}] 本質=${r.essence?.code} → 最終=${r.path.code}・出どころ=${String(r.trace?.decision_source ?? r.trace?.decision_source_no_aix ?? "-")}${r.trace?.two_stage ? `・2段=${r.trace.two_stage}` : ""}`); }
  }
  const draftLost = pp.filter((p) => p.rows.some((r) => r.path.ok && r.draft && !r.draft.ok));
  if (draftLost.length) {
    L.push(`\n## 最終の道は正解・下書きで外れ（生成の途中で道が変わった番）${draftLost.length}`);
    for (const p of draftLost) { const r = p.rows[p.rows.length - 1]; L.push(`  ${p.id} [${p.type}] 最終=${r.path.code} → 下書き=${r.draft?.code}${r.draft?.skipped ? `（${r.draft.skipped}）` : ""}「${String(r.draft?.text ?? "").replace(/\n/g, "⏎").slice(0, 60)}」`); }
  }
  L.push(`\n## 問題ごと（✕＝不合格）`);
  for (const p of pp) {
    const pr = probs.get(p.id);
    const last = p.rows[p.rows.length - 1];
    const missAsk = last.asks?.filter((a) => !a.covered).map((a) => `「${a.q.slice(0, 24)}」`).join("") ?? "";
    const vio = last.ng?.filter((g) => g.violated).map((g) => `「${g.text.slice(0, 24)}」`).join("") ?? "";
    L.push(`  ${p.pass ? "○" : "✕"} ${p.id} [${p.type}] ${last.essence ? `本質=${last.essence.code} ` : ""}ブレイン=${p.codes.join("/")}${last.draft ? ` 下書き=${last.draft.code}${last.draft.pass ? "○" : "✕"}` : ""}${p.n > 1 ? `（合格 ${p.passN}/${p.n}）` : ""} 正解=${pr ? acceptOf(pr).join("|") : "?"}${(() => { const fpv = firstPickOf(p); return fpv ? ` ${fpv.have}${fpv.ok ? "○" : "✕"}（正解 ${fpv.want}・表示だけ）` : ""; })()}${last.path.mustNotHit ? ` ⛔${last.path.mustNotHit}` : ""}${missAsk ? ` 抜け${missAsk}` : ""}${vio ? ` 違反${vio}` : ""}${last.ledger?.errors.length ? ` 台帳の写しの失敗${last.ledger.errors.length}` : ""}${last.pcMismatch?.length ? ` 条件の行の混ざり(${last.pcMismatch.join(",")})` : ""}`);
    // 2026-10-16 落ちた問題に関係する設計知見（根本原因を探す入口・LLM は呼ばない＝紐付けの控えを読むだけ）と、決まりで判定した知見の違反
    const kbr = p.rows.flatMap((r) => r.kbRules ?? []);
    if (kbr.length) L.push(`      知見の決まりに反した: ${[...new Map(kbr.map((h) => [h.kbId, h])).values()].map((h) => `${h.kbId.slice(0, 8)}「${h.name}」${h.why}`).join("／")}`);
    if (!p.pass || (last.draft && !last.draft.pass)) { const ls = topLinks(kbLinksForReport[p.id]); if (ls.length) L.push(`      関係する知見: ${formatLinks(ls)}`); }
  }
  // 2027-01-02 作業員W1（#2283 の子・統括役の頼み2・竹内さん 01/02 10時台「外れから学んで改善していく…絶対事項…試験とかでもさ、絶対やらなあかんこと絶対読むように」・KB 599027c6）:
  //   ✕を見た人が根本の原因の手を必ず読むように、問題ごとの後に1塊（✕の id の頭8字・この回の✕の外れの層・次の手の5行・✕0は1行）。決まった計算・LLM 0・DB 0（scripts/lib/exam-learn-block）
  {
    const learnSpec = (() => { try { return new Map((JSON.parse(readFileSync(SPEC_FILE, "utf8")) as Array<{ id: string }>).map((x) => [x.id, x] as const)); } catch { return new Map<string, { id: string }>(); } })();
    const lm = examLearnMarksOf(pp.map((p): LearnProblem => ({ id: p.id, pass: p.pass, rows: p.rows as unknown as LearnProblem["rows"] })), (id) => (learnSpec.get(id) ?? probs.get(id) ?? null) as LearnSpec | null);
    const ll = examLearnLines(lm);
    L.push(`\n${ll[0]}`, ...ll.slice(1));
  }
  if (baseline) {
    const bRows = rescore(readResults(baseline), probs);
    const bp = new Map(perProblem(bRows).map((p) => [p.id, p]));
    const bModel = [...new Set(bRows.map((r) => r.model))].join(",");
    const crossModel = bModel !== model;
    // 2026-10-21 スイッチの指紋が違う比べは見出しに出す（前の meta が無い＝main の取り置き等は既定とみる）
    const fpOf = (lb: string): { hash?: string; text?: string } | null => { try { return (JSON.parse(readFileSync(`${RESULTS_DIR}/${lb}.meta.json`, "utf8")) as { envFp?: { hash?: string; text?: string } }).envFp ?? null; } catch { return null; } };
    const fpNote = envFpMismatchNote(fpOf(label), fpOf(baseline), `前（${baseline}）`);
    if (fpNote) L.push(`
${fpNote}`);
    // 2026-12-27 作業員W2（#1698・統括役 12/27 6時台の頼み 1）: どちらかの脚で鍵が要る読み（近い竹内さんの番など）が欠けた問題は比べない（realmiss-compare.matMissWhyOf と同じ決まり）。
    //   最初に流れた脚だけ材料が欠ける＝後に流れた脚が良く見えていた。matmiss.json の無い古い回は ⚠ だけ出して外さない（scripts/lib/exam-report-matmiss.ts・止める EXAM_REPORT_MATMISS=off）
    const mmFileOf = (lb: string): unknown => { try { return JSON.parse(readFileSync(`${RESULTS_DIR}/${lb}.matmiss.json`, "utf8")); } catch { return null; } };
    const mm = reportMatMissOn() ? reportMatMissGuard({ now: runMatMissOf(mmFileOf(label), rows), base: runMatMissOf(mmFileOf(baseline), bRows), nowLabel: label, baseLabel: baseline, compared: pp.filter((p) => bp.has(p.id)).map((p) => p.id) }) : null;
    const cmp = (p: { id: string }) => bp.has(p.id) && !mm?.excluded.has(p.id);
    const worse = pp.filter((p) => cmp(p) && bp.get(p.id)!.pass && !p.pass), better = pp.filter((p) => cmp(p) && !bp.get(p.id)!.pass && p.pass);
    const both = pp.filter(cmp);
    const bPath = both.reduce((s, p) => s + bp.get(p.id)!.pathN, 0), bRun = both.reduce((s, p) => s + bp.get(p.id)!.n, 0);
    const bA = both.reduce((s, p) => s + bp.get(p.id)!.asksHit, 0), bAN = both.reduce((s, p) => s + bp.get(p.id)!.asksN, 0);
    L.push(`\n## 前との物差し: 道 ${both.filter((p) => bp.get(p.id)!.pathMaj).length} → ${both.filter((p) => p.pathMaj).length}（厳しい採点 ${both.filter((p) => bp.get(p.id)!.strictMaj).length} → ${both.filter((p) => p.strictMaj).length}）／答え方 ${both.filter((p) => bp.get(p.id)!.routeMaj).length} → ${both.filter((p) => p.routeMaj).length}（${both.length} 問）`);
    L.push(`\n## 前（${baseline}・${bModel}）との比べ${crossModel ? "（モデルが違う＝参考・関所にしない）" : ""}（両方で解いた ${both.length} 問${mm?.excluded.size ? `・材料の欠けで外した ${mm.excluded.size} 問` : ""}）: 合格 前 ${both.filter((p) => bp.get(p.id)!.pass).length} → 今 ${both.filter((p) => p.pass).length}｜道 前 ${pct(bPath, bRun)} → 今 ${pct(both.reduce((s, p) => s + p.pathN, 0), both.reduce((s, p) => s + p.n, 0))}｜依頼 前 ${pct(bA, bAN)} → 今 ${pct(both.reduce((s, p) => s + p.asksHit, 0), both.reduce((s, p) => s + p.asksN, 0))}`);
    if (mm) L.push(...mm.lines);
    const typesAll = [...new Set(both.map((p) => p.type))];
    { const wav = (xs: Array<{ wAvg: number }>) => xs.length ? ((100 * xs.reduce((s, p) => s + p.wAvg, 0)) / xs.length).toFixed(1) : "-"; const bb = both.map((p) => bp.get(p.id)!); L.push(`  重みの点（主な依頼×2・旧の合格と並べる）: 前 ${wav(bb)}% → 今 ${wav(both)}%｜主な依頼が入った 前 ${bb.reduce((s, p) => s + p.primOk, 0)}/${bb.reduce((s, p) => s + p.primN, 0)} → 今 ${both.reduce((s, p) => s + p.primOk, 0)}/${both.reduce((s, p) => s + p.primN, 0)}${(() => { const lostP = both.filter((p) => bp.get(p.id)!.primN && p.primN && bp.get(p.id)!.primOk * 2 > bp.get(p.id)!.primN && p.primOk * 2 <= p.primN); return lostP.length ? `｜⚠ 主な依頼を落とした ${lostP.map((p) => p.id).join(",")}` : ""; })()}`); }
    L.push(`  型ごとの合格（前→今）: ${typesAll.map((t) => { const x = both.filter((p) => p.type === t); return `${t} ${x.filter((p) => bp.get(p.id)!.pass).length}→${x.filter((p) => p.pass).length}/${x.length}`; }).join("・")}`);
    L.push(`  悪くなった ${worse.length}: ${worse.map((p) => `${p.id}[${p.type}] ${bp.get(p.id)!.codes.join("/")}→${p.codes.join("/")}`).join("、") || "なし"}`);
    L.push(`  良くなった ${better.length}: ${better.map((p) => `${p.id}[${p.type}] ${bp.get(p.id)!.codes.join("/")}→${p.codes.join("/")}`).join("、") || "なし"}`);
    if (worse.length && !crossModel) L.push(`  ⚠ 悪くなった問題がある＝この変更はそのまま入れない（DeepSeek の揺れか、--repeat=3 で回し直して確かめる）`);
    for (const p of worse) { const ls = topLinks(kbLinksForReport[p.id]); if (ls.length) L.push(`    ${p.id} に関係する知見: ${formatLinks(ls)}`); }
  }
  L.push(`\n判定の費用（DeepSeek 直・この回の実行分）: ${judgeCost.calls}回 $${judgeCost.usd.toFixed(4)}${judgeCost.fail ? `・失敗 ${judgeCost.fail}` : ""}${judgeScreeningNote(judgeCost)}`);
  return L.join("\n");
}

// ─── 線のファイルの鍵（同じファイルを2つの実行で使わない） ───────────────────────
const floorLock = () => `${floorFile()}.lock`;
function lockFloor() {
  const f = floorLock();
  if (existsSync(f)) {
    try {
      const o = JSON.parse(readFileSync(f, "utf8")) as { pid: number; label: string };
      let alive = false; try { process.kill(o.pid, 0); alive = o.pid !== process.pid; } catch { alive = false; }
      if (alive) throw new Error(`線のファイル ${floorFile()} を他の実行（label=${o.label}・pid=${o.pid}）が使っている。REPLAY_FLOOR_FILE=scripts/.replay-out/brain-exam-floor-${LABEL}.json のように label ごとに分ける`);
    } catch (e) { if (e instanceof Error && e.message.startsWith("線のファイル")) throw e; }
  }
  writeFileSync(f, JSON.stringify({ pid: process.pid, label: LABEL, at: new Date().toISOString() }));
}
function unlockFloor() { try { const f = floorLock(); if (existsSync(f) && (JSON.parse(readFileSync(f, "utf8")) as { pid: number }).pid === process.pid) writeFileSync(f, ""); } catch { /* */ } }

// ─── 本体 ─────────────────────────────────────────────────────────────
function pick(all: ExamProblem[]): ExamProblem[] {
  let ps = all;
  if (ONLY.length) ps = ps.filter((p) => ONLY.includes(p.id));
  if (TYPES.length) ps = ps.filter((p) => TYPES.includes(p.type) || (p.tags ?? []).some((t) => TYPES.includes(t)));
  if (PER_TYPE > 0) { const c = new Map<string, number>(); ps = ps.filter((p) => { const n = c.get(p.type) ?? 0; if (n >= PER_TYPE) return false; c.set(p.type, n + 1); return true; }); }
  if (SELECTED) ps = ps.filter((p) => SELECTED!.has(p.id)); // 2026-10-16 --select=rag
  return ps;
}
/** 2026-10-16 キャッシュが効く並べ方（段 → 録音で見た前置きの印 → 型）。答えは問題 id で束ねて比べる＝並べ替えで比べの結果は変わらない */
async function orderProblems(ps: ExamProblem[]): Promise<ExamProblem[]> {
  if (ORDER === "as-is" || ps.length < 2) return ps;
  const { readPrefixes } = await import("./lib/exam-rag-store");
  const pre = readPrefixes();
  // 2026-10-21 ④ 同じ元の会話の問題を続けて（録音の調べ: 前の問題が同じ会話だと DeepSeek のキャッシュ 80.4%→81.9%・外れ 9.1k→8.3k トークン）。止める: EXAM_ORDER_CONV=off
  const byConv = (process.env.EXAM_ORDER_CONV ?? "").trim().toLowerCase() !== "off";
  const out = orderForCache(ps, { stageOf, prefixOf: (id) => pre[id]?.prefix ?? null, ...(byConv ? { convOf: (p: ExamProblem) => p.conv ?? null, lenOf: (p: ExamProblem) => p.context.length } : {}) });
  if (out.some((p, k) => p.id !== ps[k].id)) console.log(`並べ方（キャッシュ・--order=as-is で旧）: ${out.map((p) => p.id).join(",").slice(0, 300)}`);
  return out;
}
/** 2026-10-16 --select=rag: 直したファイル・差分の言葉・変えた知見から関係する問題を選ぶ（LLM は呼ばない・埋め込みと KB の検索だけ） */
async function selectByRag(): Promise<void> {
  const { ragSelect } = await import("./lib/exam-rag-run");
  const base = pick(loadProblems().map(effectiveProblem));
  const r = await ragSelect(sb, base as never, { stageOf: stageOf as never, topN: SELECT_N, extraQuery: arg("select-q") || undefined });
  const d = r.decision;
  console.log(`=== --select=rag: ${r.mode === "all" ? `全部 ${r.picked.length}問` : `${r.picked.length}問 を選んだ（${base.length}問中・省いた ${r.skipped}）`}・差分の段 ${d.cls}（変わったファイル ${d.files.length}）・差分の言葉 ${r.queryChars}字・知見の変化 ${r.kbChanged}・差分で当たった知見 ${r.kbHits.length}・埋め込み ${r.tokens}トークン${r.note ? `・${r.note}` : ""} ===`);
  for (const h of r.kbHits.slice(0, 5)) console.log(`  当たった知見 ${h.id.slice(0, 8)}（${h.score.toFixed(2)}）${(h.title ?? "").slice(0, 50)}`);
  if (r.mode === "rag") for (const p of r.picked) console.log(`  ${p.must ? "◆" : "・"} ${p.id}: ${p.why.join("／")}`);
  if (r.mode === "rag") console.log("  ⚠ RAG の選びは直しの途中の確かめ用。main に入れる前の最後の関所は --select を付けずに全部（または --types= の型ごと）で回す");
  SELECTED = new Set(r.picked.map((p) => p.id));
  selectKbNow = r.kbNow;
}
/** 10/09 ③: 線（REPLAY_FLOOR）の表に無い・YUMA を conversation_id で持つ表の行（ブレインが読むと前の実行の状況が混ざる） */
async function floorGaps(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of ["deal_outcomes", "outcome_events", "conversation_stage_history"]) {
    const { count } = await sb.from(t).select("id", { count: "exact", head: true }).eq("conversation_id", S().conv);
    if (count) out[t] = count;
  }
  return out;
}

// ─── 2026-10-15 ① 前（main の版）の取り置き ─────────────────────────────────
/** 2026-12-16 作業員W4: 依頼の problems.json・spec.json を基準（brain-exam-main）へ id で上書き（依頼が勝つ＝q565 のような新しい正解）・足すだけで写す（基準にだけある行は残す）。基準が読めない時は丸ごと写す */
function copyProblemsMerged(src: string, dst: string): void {
  if (!existsSync(src)) return;
  const inc = problemsArrayOf(JSON.parse(readFileSync(src, "utf8")));
  let base: ReturnType<typeof problemsArrayOf> = null;
  try { base = existsSync(dst) ? problemsArrayOf(JSON.parse(readFileSync(dst, "utf8"))) : null; } catch { base = null; }
  if (!inc || !base) { mkdirSync(dirname(dst), { recursive: true }); copyFileSync(src, dst); return; }
  const r = mergeBaseProblems(base, inc);
  atomicWriteJson(dst, r.merged, true);
  console.log(`  基準の${src.endsWith("spec.json") ? "正解（spec）" : "問題"}: ${base.length}問に依頼の ${inc.length}問を足した（上書き ${r.replaced}・追加 ${r.added}）→ ${r.merged.length}問（EXAM_BASE_PROBLEMS_MERGE=off で丸ごと写しに戻す）`);
}
/** main の作業ツリー（.claude/worktrees/brain-exam-main）を commit に合わせ、今の試験の道具（scripts/brain-exam*.ts・scripts/lib）と問題を写す */
function prepareMainWorktree(commit: string): string {
  const common = execSync("git rev-parse --path-format=absolute --git-common-dir").toString().trim();
  // 2026-10-21: EXAM_MAIN_WORKTREE で別の作業ツリーにできる（試しの時に他の担当が使っている main の作業ツリーを触らない）
  const wt = process.env.EXAM_MAIN_WORKTREE?.trim() ? resolve(process.env.EXAM_MAIN_WORKTREE.trim()) : join(dirname(common), ".claude", "worktrees", "brain-exam-main");
  if (!existsSync(join(wt, ".git"))) execFileSync("git", ["worktree", "add", "--detach", wt, commit], { stdio: "inherit" });
  else execFileSync("git", ["-C", wt, "checkout", "--detach", "-f", commit], { stdio: "inherit" });
  const copy = (rel: string) => { if (!existsSync(rel)) return; mkdirSync(dirname(join(wt, rel)), { recursive: true }); copyFileSync(rel, join(wt, rel)); };
  for (const f of ["scripts/brain-exam.ts", "scripts/brain-exam-add.ts", PROBLEMS_FILE, "scripts/brain-exam/spec.json", STAGE_BY_TYPE_FILE, ".env.local"]) ((f === PROBLEMS_FILE || f === "scripts/brain-exam/spec.json") && baseMergeOn() ? copyProblemsMerged(f, join(wt, f)) : copy(f)); // 2026-12-16 作業員W4: 問題と正解（spec）は基準に id で足すだけ・同じ id は依頼が勝つ（丸ごと上書きで 465→6問に減った・exam-base-problems.ts）
  for (const f of readdirSync("scripts/lib").filter((x) => x.endsWith(".ts"))) copy(`scripts/lib/${f}`);
  mkdirSync(join(wt, "scripts/.replay-out"), { recursive: true }); mkdirSync(join(wt, RESULTS_DIR), { recursive: true });
  return wt;
}
/**
 * 2026-10-15 確かめ（独立レビュー）: 手元の main の枝は誰も進めない（10/15 に origin/main より 158 commit 古かった）→ 2日前の版を「前」にしていた。
 *   "main" は origin/main を取り直して（失敗しても続ける）、origin/main が先なら origin/main を使う。main@<ref> で書いた物はそのまま
 */
function resolveMainRef(ref: string): string {
  if (ref !== "main") return ref;
  try { execFileSync("git", ["fetch", "-q", "origin", "main"], { stdio: "ignore", timeout: 30_000 }); } catch { /* 手元だけで続ける */ }
  try { execFileSync("git", ["rev-parse", "--verify", "origin/main^{commit}"], { stdio: "ignore" }); } catch { return "main"; }
  try { execFileSync("git", ["merge-base", "--is-ancestor", "origin/main", "main"], { stdio: "ignore" }); return "main"; } catch { return "origin/main"; }
}
/**
 * 2026-10-15 ② main が進んだかを出す（前回「前」に使った main と比べる）。版の鍵が同じ＝試験に効く所は変わらない（取り置きをそのまま使う）、
 *   違う＝新しい main で回し直す（変わった app のファイルを数個出す）。置き場の main-head.json に今の main を書く（同時に書いても壊れない）
 */
function noteMainAdvance(root: string, commit: string, vk: string | null) {
  const f = join(root, "main-head.json");
  let prev: { commit?: string; versionKey?: string | null } = {};
  try { prev = JSON.parse(readFileSync(f, "utf8")) as typeof prev; } catch { /* 初回 */ }
  if (prev.commit && prev.commit !== commit) {
    let ahead = false; try { execFileSync("git", ["merge-base", "--is-ancestor", prev.commit, commit], { stdio: "ignore" }); ahead = true; } catch { /* */ }
    if (!vk || !prev.versionKey) console.log(`  main が変わった（${prev.commit.slice(0, 7)} → ${commit.slice(0, 7)}）`);
    else if (prev.versionKey === vk) console.log(`  main が${ahead ? "進んだ" : "変わった"}（${prev.commit.slice(0, 7)} → ${commit.slice(0, 7)}）が、試験に効く所は同じ（版 ${vk}）→ 前の取り置きをそのまま使う`);
    else {
      let names: string[] = [];
      try { names = execFileSync("git", ["diff", "--name-only", prev.commit, commit]).toString().split("\n").filter((x) => /^(?:app|lib)\//.test(x) && !/__tests__/.test(x)); } catch { /* */ }
      console.log(`  main が${ahead ? "進んだ" : "変わった"}（${prev.commit.slice(0, 7)} → ${commit.slice(0, 7)}）・試験に効く所が変わった（版 ${prev.versionKey} → ${vk}・app ${names.length}ファイル: ${names.slice(0, 6).join(" ")}${names.length > 6 ? " …" : ""}）→ 新しい main の取り置きで比べる（古い main の答案は使わない）`);
    }
  }
  if (prev.commit !== commit) { try { atomicWriteJson(f, { commit, versionKey: vk, at: new Date().toISOString() }, true); } catch { /* */ } }
}
/** 取り置きを読み、無い問題を main で回して足し、比べる「前」の結果ファイルを組み立てる。--baseline-dry の時は計画だけ出して false */
async function prepareMainBaseline(): Promise<boolean> {
  const B = await import("./lib/brain-exam-baseline");
  const { DEFAULT_CASSETTE_DIR } = await import("./lib/llm-cassette");
  const bArg = arg("baseline");
  const ref = bArg.includes("@") ? bArg.slice(bArg.indexOf("@") + 1) : arg("baseline-ref", "main");
  if (!/^[\w./-]+$/.test(ref)) throw new Error(`--baseline=main@<ref> の ref が読めない: ${ref}`);
  let commit = execFileSync("git", ["rev-parse", "--verify", `${resolveMainRef(ref)}^{commit}`]).toString().trim();
  // 2026-10-21 main＝本番の構成: 既定と違うスイッチ（ENV_FP）を .env.local の値に戻した環境で構成を出し・子を回す
  const mainEnv = defaultEnvOf(process.env, ENV_FP, baseDotenvOf(process.env));
  if (UNDERLAY_N) console.log(`  前（main）も本番の下敷き ${UNDERLAY_N}個で回す（EXAM_UNDERLAY_FILE・前と今の違いは依頼の env だけ）`);
  if (ENV_FP.hash) console.log(`  前（main）は既定のスイッチで回す（今の回だけ: ${ENV_FP.text}）`);
  const cfg = B.examConfig(mainEnv, {
    layer: LAYER, ledger: USE_LEDGER, stage: STAGE, stageByType: existsSync(STAGE_BY_TYPE_FILE) ? B.sha(readFileSync(STAGE_BY_TYPE_FILE, "utf8")).slice(0, 10) : null,
    repeat: REPEAT, judgeRepeat: JUDGE_REPEAT, noJudge: NO_JUDGE, autoHint: flag("auto-hint"), draftFirstOnly: flag("draft-first-only"), exhaustedRule: arg("exhausted-rule") || null,
    // 2026-10-15 ④ 新しいスイッチは「入れた時だけ」構成に足す（入れない時の構成の hash＝今までの取り置きを変えない）
    ...((REPEAT_FLAKY || BASE_FLAKY) && REPEAT > 1 ? { repeatFlaky: true } : {}),
    // 2026-11-21 作業員H: 下書きまで回す問題（--draft-ids）は問題ごとに段が変わる＝入れた時だけ構成に足す（前の答えを段の違う物と取り違えない）
    ...(DRAFT_IDS.size ? { draftIds: B.sha([...DRAFT_IDS].sort().join(",")).slice(0, 10) } : {}),
    // 2026-11-21 作業員H: 送った資料の読みの写しの入れ方（入れた時だけ構成に足す＝今までの hash は変えない）。前の答えは前の除きで決まる
    ...(String(process.env.EXAM_LEDGER_SIP ?? "").trim().toLowerCase() === "on" ? { ledgerSip: true, ...(sipBaseExcludeOf(process.env) ?? process.env.EXAM_LEDGER_SIP_EXCLUDE?.trim() ? { sipExclude: sipBaseExcludeOf(process.env) ?? process.env.EXAM_LEDGER_SIP_EXCLUDE!.trim() } : {}) } : {}),
    // 2026-10-16 判定の並び・知見の決まりを合否に入れる時も、入れた時だけ構成に足す
    ...(JUDGE_ORDER !== "as-is" ? { judgePrefix: JUDGE_ORDER } : {}), ...(KB_RULES_MODE === "score" ? { kbRules: "score" } : {}),
    // 2026-10-17 試験のブレインの口も入れた時だけ（判定を省く・判定のモデル）
    ...(JUDGE_LAZY ? { judgeLazy: true } : {}), ...(JUDGE_MODEL ? { judgeModel: JUDGE_MODEL } : {}),
    // 2026-10-22 査読: 日付のずらし方を旧（EXAM_DATE_SHIFT=week）に戻した回は、ちょうどずらした main の答えと比べない（場面の日付と時計の関係が違う・
    //   日付は録音の鍵で伏せる＝入力の差でも同じに見える）。既定（ちょうど）の時は足さない＝今までの置き場のまま
    ...(String(process.env.EXAM_DATE_SHIFT ?? "").trim().toLowerCase() === "week" ? { dateShift: "week" } : {}),
    // 2026-11-05 作業員1: 通の時刻を元の間隔（EXAM_REAL_GAPS・既定 on）で置いた回は、90秒おきの前の答えと比べない（取り置きを作り直す）
    ...(examRealGapsOn(mainEnv as Record<string, string | undefined>) ? { sceneTimes: "gaps-day" } : {}),
    // 2026-11-05 作業員8: 時計の固定・DB の材料の写しの回は、今までの前の答えと比べない（取り置きを作り直す・入れた時だけ構成に足す）
    // 2026-11-25 作業員A（#683）: ブレインを呼ぶ直前に時計を合わせ直す回（EXAM_CLOCK_ANCHOR・既定 on）は、合わせ直さない前の答えと比べない（構成に足す＝1回だけ作り直し）
    ...(frozenClockOn(mainEnv as Record<string, string | undefined>) ? { clock: `${examClockAnchorOn(mainEnv as Record<string, string | undefined>) ? "frozen-anchor" : "frozen"}${frozenClockAllOn(mainEnv as Record<string, string | undefined>) ? "-all" : ""}` || "frozen" } : {}),
    ...(dbSnapshotOn(mainEnv as Record<string, string | undefined>) ? { dbSnap: "day" } : {}),
    // 判定の決まりを v2 にした回は、v1 で判定した前の答えと比べない（合否の物差しが違う）
    ...(judgeRubricOf() !== "v1" ? { judgeRubric: judgeRubricOf() } : {}),
    // 2026-11-20 作業員H（作業員M の頼み・AIX の2通目の系統の前と今）: --after-aix-draft は「AIX の後の返信の下書き」を作る＝前の答えの形が違う。
    //   付けた時だけ構成に足す（付けない回の置き場は変えない・付けた回は付けた前の答えとだけ比べる）
    ...(AFTER_AIX_DRAFT ? { afterAixDraft: AFTER_AIX_DRAFT } : {}),
    // 2026-11-21 作業員H: 回の始めに借りた会話の前の分析を空に戻す回は、戻していない前の答えと比べない（構成に足す＝前を作り直す）
    ...(process.env.EXAM_RESET_BRAIN_STATE !== "off" ? { brainState: "reset" } : {}),
    // 2026-12-09 作業員C: 地図の種を入れた回は、種なしの前の答えと比べない（入れた時だけ構成に足す・前の子にも EXAM_PREF_MAP_SEED が渡る）
    ...(prefMapSeedMode(mainEnv as Record<string, string | undefined>) ? { prefMapSeed: "columns" } : {}),
    // 2026-12-16 作業員W3（統括役の決め・#1393）: 段の表の行を外して読む回（EXAM_STAGE_TABLE_DROP・EXAM_ で指紋の外＝前の子にもそのまま渡る）は、
    //   表の段で動いた前の答えと比べない（構成に足す＝前を作り直す・入れた時だけ）
    ...(String(process.env.EXAM_STAGE_TABLE_DROP ?? "").trim() ? { stageTableDrop: String(process.env.EXAM_STAGE_TABLE_DROP).split(/[,\s]+/).filter(Boolean).sort().join(",") } : {}),
    // 2026-12-24 W2: 段を問題の段にした回（EXAM_STAGE_FROM_PROBLEM・EXAM_ で指紋の外）は、proposing 固定の前の答えと比べない（入れた時だけ構成に足す）
    ...(STAGE_FROM_PROBLEM !== "off" ? { convStatus: STAGE_FROM_PROBLEM } : {}),
  });
  const ch = B.configHash(cfg);
  // 2026-11-05 作業員8（統括役の了承の 1「前の答えを本番の commit ごとに1回だけ作って使い回す（夜に1回）」・scripts/lib/exam-base-pin.ts）:
  //   昼の依頼（--baseline=main）は、夜に作った前（同じ構成の控え nightly-base-<構成>.json）の commit で比べる。11/04〜05 は main が進むたびに前を作り直し（commit 25個・約 $51）。
  //   夜の後の main の変更が試験の線に触れない・既定 off の足し込みだけの時だけ固定する（既定 on の変更があれば今まで通り今の main）。止める: EXAM_BASELINE_NIGHTLY=off
  let pinnedNightly: string | null = null;
  try { unlinkSync(`${RESULTS_DIR}/${LABEL}.pin.json`); } catch { /* 前の回の印を残さない */ }
  const nightlyFile = join(B.BASELINE_DIR, `nightly-base-${ch}.json`);
  // 2026-11-24 作業員A（竹内さん 11/24「試験の改善を優先する」・統括役の頼み c）: この構成にこの晩の控えが無ければ、別の構成のこの晩の控え（一番早い物）の commit に固定する。
  //   11/21〜22 の晩も、構成の違う組が別々の main の版で前を作っていた（同じ晩・同じ問題の作り直し 50件・$3.5）。同じ版にそろうと、構成が違っても要求が同じ呼び出しは
  //   前の答えの控え（EXAM_BASELINE_PIN_ANY_CFG）で呼ばずに済む。決め方（作業ツリーがその commit を含むか・確かめ直し）は今の decideBasePin のまま。止める: EXAM_BASELINE_PIN_CROSS_CFG=off
  const nightlyPath = (() => {
    if (process.env.EXAM_BASELINE_PIN_CROSS_CFG === "off") return nightlyFile;
    const ns = nightStartMs(Date.now());
    const atOf = (f: string) => { try { return Date.parse((JSON.parse(readFileSync(f, "utf8")) as { at?: string }).at ?? ""); } catch { return NaN; } };
    const own = atOf(nightlyFile);
    if (Number.isFinite(own) && own >= ns) return nightlyFile;
    let names: string[] = []; try { names = readdirSync(B.BASELINE_DIR); } catch { /* */ }
    const c = names.filter((f) => /^nightly-base-[0-9a-f]+\.json$/.test(f) && f !== basename(nightlyFile)).map((f) => ({ f: join(B.BASELINE_DIR, f), at: atOf(join(B.BASELINE_DIR, f)) })).filter((x) => Number.isFinite(x.at) && x.at >= ns).sort((a, z) => a.at - z.at)[0];
    if (c) console.log(`  この構成にこの晩の前の控えが無い → 別の構成のこの晩の控え（${basename(c.f)}）の commit に合わせる（EXAM_BASELINE_PIN_CROSS_CFG）`);
    return c ? c.f : nightlyFile;
  })();
  if (ref === "main" && !flag("baseline-only") && process.env.EXAM_BASELINE_NIGHTLY !== "off" && existsSync(nightlyPath)) {
    try {
      const nb = JSON.parse(readFileSync(nightlyPath, "utf8")) as NightlyRecord;
      let hasNightly = false; try { execFileSync("git", ["merge-base", "--is-ancestor", nb.commit, "HEAD"], { stdio: "ignore" }); hasNightly = true; } catch { /* 含まない */ }
      const files = hasNightly ? execFileSync("git", ["diff", "--name-only", nb.commit, commit]).toString().split("\n").map((x) => x.trim()).filter(Boolean) : [];
      const touched = files.filter(touchesExam);
      const subjects = touched.length ? execFileSync("git", ["log", "--format=%s", `${nb.commit}..${commit}`, "--", ...touched.slice(0, 200)]).toString().split("\n").filter(Boolean) : [];
      const d = decideBasePin({ nightly: nb, nowMs: Date.now(), requestHasNightly: hasNightly, since: { files, defaultOnChange: defaultOnFromSubjects(subjects) }, problems: [] });
      // 2026-11-06 統括役（前を作る子が試験の費用の半分 $9.68/$20.32）: 夜の後の main に試験の線の既定 on の変更があっても、前は夜の基準に固定する。
      //   その代わり、係が「この回で外れた問題」だけ今の main で前を作り直して比べ直す（悪化は前が○・今が✕の時だけ＝外れていない問題は悪化になりえない）。
      //   印は <label>.pin.json（係が読む）。止める: EXAM_BASELINE_PIN_CONFIRM=off（今まで通り今の main で前を作る）
      const pinConfirm = !!d.ref && d.confirmOnCurrent && process.env.EXAM_BASELINE_PIN_CONFIRM !== "off";
      const curMain = commit;
      if (d.ref && (!d.confirmOnCurrent || pinConfirm)) { commit = execFileSync("git", ["rev-parse", "--verify", `${d.ref}^{commit}`]).toString().trim(); pinnedNightly = commit;
        try { writeFileSync(`${RESULTS_DIR}/${LABEL}.pin.json`, JSON.stringify({ pinned: commit, current: curMain, confirm: pinConfirm, snapDay: nb.snapDay ?? null, why: d.why, at: new Date().toISOString() }, null, 1)); } catch { /* 印が無ければ係は確かめ直さない＝夜の基準だけで比べる */ }
        // 弱い所 354: 前（夜の基準）と今の回が同じ日の DB の写しを読む
        if (nb.snapDay && !(process.env.EXAM_DB_SNAPSHOT_DAY ?? "").trim()) { process.env.EXAM_DB_SNAPSHOT_DAY = nb.snapDay; console.log(`  DB の材料の写し: 夜の基準の日 ${nb.snapDay} を読む`); } }
      console.log(`  前（main）: ${pinnedNightly ? `夜の基準で比べる${pinConfirm ? "（外れた問題は係が今の main で確かめ直す）" : ""}` : "今の main で作る"}（${d.why}）`);
    } catch (e) { console.warn(`  ⚠ 夜の基準が読めない（今の main で作る）: ${String(e).slice(0, 160)}`); }
  }
  // 2026-10-15 ② 比べる相手の版: main の commit ではなく「試験に効く所の中身」の鍵で置く。main が進んでも試験に効く所が同じなら同じ置き場（使い回す）、
  //   変わっていれば別の置き場（古い main の答案を新しい main の比べに使わない）。旧の commit ごとの置き場は同じ commit の分だけ読み足す。
  //   止める: --baseline-key=commit（または EXAM_BASELINE_KEY=commit）＝今まで通り commit ごと
  const byCommit = (arg("baseline-key") || process.env.EXAM_BASELINE_KEY || "").trim() === "commit";
  const memoFile = join(B.BASELINE_DIR, "version-keys.json");
  let vk: string | null = null;
  if (!byCommit) { try { vk = examVersionKey(commit, memoFile); } catch (e) { console.warn(`  ⚠ main の版の鍵が出せない（commit ごとで続ける）: ${String(e).slice(0, 120)}`); } }
  const dir = vk ? B.baselineDirOfVersion(vk, ch) : B.baselineDirOf(commit, ch);
  noteMainAdvance(B.BASELINE_DIR, commit, vk);
  const picked = pick(loadProblems());
  const hashOf = new Map(picked.map((p) => [p.id, B.problemHash(p)]));
  const altOf = new Map(picked.map((p) => [p.id, [B.legacyProblemHash(p)]]));
  // 同じ版の鍵だった commit の旧の置き場（<commit>-<構成>）も読む＝前に回した分を捨てない
  const legacyDirs = (() => {
    if (!vk) return [];
    let memo: Record<string, string> = {}; try { memo = JSON.parse(readFileSync(memoFile, "utf8")) as Record<string, string>; } catch { /* */ }
    const cs = new Set([commit, ...Object.entries(memo).filter(([, k]) => k === vk).map(([c]) => c)]);
    return [...cs].map((c) => B.baselineDirOf(c, ch));
  })();
  const loadAll = () => B.mergeBaselines(B.loadBaseline<ResultRow>(dir), ...legacyDirs.map((d) => B.loadBaseline<ResultRow>(d)));
  const cached = flag("baseline-refresh") ? new Map() : loadAll();
  // 2026-10-16 期限: 取り置きの savedAt が N 日（既定 7）より古ければ流し直す（DB の中身・モデル側の変化は鍵に入らない）
  const maxAgeMs = B.baselineMaxAgeMs(arg("baseline-max-age"));
  const plan = B.planBaseline(picked.map((p) => ({ id: p.id, hash: hashOf.get(p.id)!, alt: altOf.get(p.id) })), cached, REPEAT, { acceptComplete: REPEAT_FLAKY || BASE_FLAKY || !!REPS_OF, maxAgeMs, envFp: "" });
  // 2026-10-20 竹内さん「main の答えは版ごとに1回作って使い回す・main が問題に関係ないファイルだけ変わったなら前の main の答えを使う」:
  //   今の置き場に無い問題は、同じ構成の前の main の置き場から「その問題の段（ブレインだけ／下書きまで）に効くファイルの鍵が今の main と同じ」答えを持ち越す。
  //   止める: EXAM_BASELINE_CARRY=off
  const stageMemo = join(B.BASELINE_DIR, `stage-keys-${STAGE_KEY_VERSION}.json`); // 鍵の作り方の版ごとの控え（古い版の控えは読まない）
  const sk = examStageKeys(commit, stageMemo);
  const rel = B.relevantStageOf(cfg);
  const carried: string[] = [];
  if (sk && plan.run.length && !flag("baseline-refresh") && process.env.EXAM_BASELINE_CARRY !== "off") {
    const names = (() => { try { return readdirSync(B.BASELINE_DIR); } catch { return [] as string[]; } })();
    const sibs = B.siblingDirs(names, ch, basename(dir)).filter((n) => !legacyDirs.some((d) => basename(d) === n));
    const keyOf = (b: { stageKeys?: { brain: string; draft: string } | null; commit?: string }) => (b.stageKeys ?? (b.commit ? examStageKeys(b.commit, stageMemo) : null))?.[rel] ?? null;
    for (const id of [...plan.run]) {
      const cands = sibs.flatMap((n) => { const f = join(B.BASELINE_DIR, n, `${id}.json`); if (!existsSync(f)) return []; try { return [{ ...(JSON.parse(readFileSync(f, "utf8")) as import("./lib/brain-exam-baseline").BaselineFile<ResultRow>), dir: n }]; } catch { return []; } });
      let hit = B.findCarryOver(cands, { hash: hashOf.get(id)!, alt: altOf.get(id) }, { key: sk[rel], keyOf, envFp: "" }, REPEAT, { acceptComplete: REPEAT_FLAKY || BASE_FLAKY || !!REPS_OF, maxAgeMs });
      // 2026-11-24 作業員A（統括役の頼み・既定 off）: 段の鍵が違っても、前の commit からの変更が「この構成で off のまま動かない所」だけ（scripts/lib/exam-offonly-key.ts・迷えば作り直す）なら持ち越す。
      //   過去7晩に当てた数は scripts/audit-exam-offonly-key.ts。=on の時だけ: EXAM_BASELINE_OFFONLY_KEY=on
      if (!hit && process.env.EXAM_BASELINE_OFFONLY_KEY === "on") {
        const { offOnlyBetween } = await import("./lib/exam-offonly-key");
        hit = B.findCarryOver(cands, { hash: hashOf.get(id)!, alt: altOf.get(id) }, { key: sk[rel], keyOf: (b) => (b.commit && b.commit !== commit && offOnlyBetween(b.commit, commit, cfg.env, rel).safe ? sk[rel] : null), envFp: "" }, REPEAT, { acceptComplete: REPEAT_FLAKY || BASE_FLAKY || !!REPS_OF, maxAgeMs });
        if (hit) console.log(`  前の main（${String(hit.commit).slice(0, 7)}）からの変更は off の所だけ → ${id} の前を持ち越す（EXAM_BASELINE_OFFONLY_KEY）`);
      }
      if (!hit) continue;
      const { dir: from, ...rest } = hit;
      B.saveBaseline<ResultRow>(dir, { ...rest, ...(vk ? { versionKey: vk } : {}), stageKeys: rest.stageKeys ?? (rest.commit ? examStageKeys(rest.commit, stageMemo) : null), carriedFrom: from });
      carried.push(id);
    }
    plan.run = plan.run.filter((id) => !carried.includes(id));
    plan.reuse.push(...carried);
  }
  // 2026-11-10 作業員8（D1）: 同じ版で回数だけが違う構成（repeat が自分以上）の置き場にある答えを、回の部分集合で使う（B.repeatSubsetCompatible・EXAM_BASELINE_REPEAT_SUBSET=off で止める）
  if (vk && plan.run.length && !flag("baseline-refresh") && process.env.EXAM_BASELINE_REPEAT_SUBSET !== "off") {
    const names = (() => { try { return readdirSync(B.BASELINE_DIR); } catch { return [] as string[]; } })();
    const sameV = names.filter((n) => n.startsWith(`v-${vk}-`) && n !== basename(dir)).filter((n) => {
      try { return B.repeatSubsetCompatible(cfg, (JSON.parse(readFileSync(join(B.BASELINE_DIR, n, "config.json"), "utf8")) as { config: import("./lib/brain-exam-baseline").ExamConfig }).config); } catch { return false; }
    });
    const subset: string[] = [];
    for (const id of [...plan.run]) {
      const cands = sameV.flatMap((n) => { const f = join(B.BASELINE_DIR, n, `${id}.json`); if (!existsSync(f)) return []; try { const b = JSON.parse(readFileSync(f, "utf8")) as import("./lib/brain-exam-baseline").BaselineFile<ResultRow>; return [{ ...b, rows: B.trimRowsToRepeat(b.rows, REPEAT), dir: n }]; } catch { return []; } });
      const hit = B.findCarryOver(cands, { hash: hashOf.get(id)!, alt: altOf.get(id) }, { key: vk, keyOf: () => vk, envFp: "" }, REPEAT, { acceptComplete: REPEAT_FLAKY || BASE_FLAKY || !!REPS_OF, maxAgeMs });
      if (!hit) continue;
      const { dir: from, ...rest } = hit;
      B.saveBaseline<ResultRow>(dir, { ...rest, versionKey: vk, config: cfg, carriedFrom: `${from}（回の部分集合）` });
      subset.push(id);
    }
    if (subset.length) { console.log(`  回数だけ違う構成の置き場から使う ${subset.length}問（${subset.join(",")}）`); plan.run = plan.run.filter((id) => !subset.includes(id)); plan.reuse.push(...subset); carried.push(...subset); }
  }
  // 2026-10-20 回す数の上限（--baseline-limit=N・夜中の取り置きを1日の上限の残りに収める）と、今は回さず夜中に回す（--baseline-defer・答案が無い問題は前との比べに入らない）
  // 2026-10-22 差分だけの取り置き（竹内さんの決まり「試験のブレインは見つけたら直す」・10/22 の夜 166問×最大2回・約 $5・約 11時間）:
  //   回す問題を n 問ずつ（EXAM_BASELINE_CHUNK・既定 15）に分け、塊ごとに ①下見（AI を呼ばない・前の main の答えの控えで新しい main の入力を組む）
  //   → 入力が全部同じ問題はその答案をそのまま取り置く（呼ばない）→ ②違う問題だけ本当に回す。上限（--baseline-limit）は②の数に当てる（0円の問題で上限を使わない）。
  //   塊の間で時間の予算（--baseline-budget-min=N・EXAM_BASELINE_BUDGET_MIN）と main の進み（進んだら古い main の答えを作り続けない）を見て、止めたら残りは次の回。
  //   --baseline-plan-only＝下見だけ（②を回さない・違う問題の数と見込みの費用を出す）。止める: EXAM_BASELINE_INCREMENTAL=off（旧＝1回の子で全部・控えは使う）
  const N = await import("./lib/exam-night");
  const INCR = process.env.EXAM_BASELINE_INCREMENTAL !== "off" && process.env.EXAM_BASELINE_PIN !== "off" && INPUT_DIFF !== "off" && CASSETTE_MODE !== "off";
  const PLAN_ONLY = flag("baseline-plan-only");
  let deferred: string[] = [];
  const limitArg = arg("baseline-limit");
  let limitLeft: number | null = limitArg !== "" && !PLAN_ONLY ? Math.max(0, Number(limitArg) || 0) : null;
  if (flag("baseline-defer")) { deferred = [...plan.run]; plan.run = []; }
  else if (!INCR && limitLeft !== null && plan.run.length > limitLeft) { deferred = plan.run.slice(limitLeft); plan.run = plan.run.slice(0, limitLeft); limitLeft = null; }
  else if (!INCR) limitLeft = null;
  const budgetMs = N.budgetMsOf(arg("baseline-budget-min") || process.env.EXAM_BASELINE_BUDGET_MIN);
  const chunkN = Math.max(1, Number(process.env.EXAM_BASELINE_CHUNK ?? "15") || 15);
  const t0Budget = Date.now();
  const lateDeferred: string[] = [], planSame: string[] = [], planChanged: string[] = [], realRun: string[] = [];
  let stopWhy: string | null = null, planUsd = 0;
  const baseLabel = `main-${commit.slice(0, 7)}-${ch}`;
  console.log(`=== 前＝main（${ref}・${commit.slice(0, 7)}${vk ? `・版 ${vk}` : ""}・構成 ${ch}・置き場 ${dir}）: 使い回す ${plan.reuse.length - carried.length}問・前の main から持ち越す ${carried.length}問（main の変更は${rel === "brain" ? "ブレイン" : "下書きまで"}の段に効かない）・回す ${plan.run.length}問${INCR && plan.run.length ? `（差分だけ: 下見で入力が同じ問題は呼ばない${limitLeft !== null ? `・本当に回すのは ${limitLeft}問まで` : ""}${budgetMs !== null ? `・予算 ${Math.round(budgetMs / 60_000)}分` : ""}${PLAN_ONLY ? "・下見だけ" : ""}）` : ""}${deferred.length ? `・今は回さない ${deferred.length}問（${flag("baseline-defer") ? "--baseline-defer＝夜中の取り置きに回す" : `--baseline-limit=${limitArg}`}）` : ""}${plan.stale.length ? `（問題が直った ${plan.stale.join(",")}）` : ""}${plan.expired.length ? `（${maxAgeMs! / 86_400_000}日より古い ${plan.expired.join(",")}・--baseline-max-age=off で使い回す）` : ""} ===`);
  const writeSummary = (extra: Record<string, unknown> = {}) => { try { writeFileSync(`${RESULTS_DIR}/${LABEL}.baseline.json`, JSON.stringify({ at: new Date().toISOString(), commit, versionKey: vk, stageKeys: sk, cfg: ch, reused: plan.reuse.length - carried.length, carried, run: plan.run, deferred, ...extra }, null, 1)); } catch { /* */ } };
  writeSummary();
  // main が進んだか（塊の間で見る・5分に1回まで）。進んで試験に効く所の版が変わったら、古い main の答えを作り続けない
  let movedMemo: { at: number; v: string | null } = { at: Date.now(), v: null };
  const mainMoved = (): string | null => {
    // 2026-11-06 作業員8: 夜の基準（EXAM_BASELINE_IGNORE_MAIN_MOVED=1）は始めに決めた main で最後まで作る（11/05 夜は main が進んで 45/218問で止まり、夜の基準の控えが書かれなかった）
    // 2026-11-07: 夜の基準の依頼（label night-base-*）は env に関係なく最後まで作る（11/06 夜は古い係が積んだ依頼で env が無く、main が進んで 158/218問を残して止まった）
    if (process.env.EXAM_BASELINE_IGNORE_MAIN_MOVED === "1" || /^night-base-/.test(LABEL)) return null;
    if (ref !== "main" || !vk || !flag("baseline-only") || Date.now() - movedMemo.at < 5 * 60_000) return movedMemo.v; // 比べの回は決まった main と比べる＝取り置き（--baseline-only）だけ見る
    movedMemo = { at: Date.now(), v: null };
    try {
      const now = execFileSync("git", ["rev-parse", "--verify", `${resolveMainRef("main")}^{commit}`]).toString().trim();
      if (now && now !== commit) { const v2 = examVersionKey(now, memoFile); if (v2 !== vk) movedMemo.v = `${commit.slice(0, 7)} → ${now.slice(0, 7)}・版 ${vk} → ${v2}`; }
    } catch { /* 読めない時は続ける */ }
    return movedMemo.v;
  };
  // 2026-10-21 連携（竹内さん「ここちゃんと連携がされていたらもっと費用抑えられるのでは」・scripts/lib/exam-coord.ts）:
  //   ① 同じ版の同じ問題は1人だけが作る: 置き場の .claims/<問題>.claim を取れた問題だけ自分で回し、他の担当が作っている問題は待って出来た答えを使う
  //      （待つ上限 EXAM_BASELINE_WAIT_MIN・既定 90分。過ぎたら自分で回す）。main の作業ツリー（1つ）も1人ずつ使う（版の違う担当が同時に checkout しない）
  //   ② 作り直す問題も、前の main の版の行の呼び出しの控え（llmCalls）を子に渡す＝要求が同じ段は前の答え（呼ばない）。止める: EXAM_BASELINE_PIN=off
  const C = await import("./lib/exam-coord");
  const waitedReuse: string[] = [], pinnedIds: string[] = [];
  let childUsd = 0; const childRuns: string[] = [];
  let pinnedUsd = 0;
  // 2026-11-19 作業員H（統括役の頼み・11/19 夜 M の4本 $6.29）: 前（main）を作る前に「前と今を1回ずつでも上限に収まるか」を確かめる。
  //   収まらなければ回さない（費用0・係に理由を返す）。収まる時は前の子の上限から今の分を取っておく（前が上限まで使って今が 0問、を作らない）。
  //   前だけを作る回（--baseline-only・夜の基準）は今の側が無いので確かめない。止める: EXAM_BASE_NOW_GATE=off
  let reserveNowUsd = 0;
  if (plan.run.length && !flag("baseline-only") && process.env.EXAM_BASE_NOW_GATE !== "off") {
    const g = baseNowGate({ capUsd: MAX_USD, spentUsd: spentUsdNow(), baseRuns: plan.run.length, nowProblems: picked.length });
    if (!g.go) { refuseRun(g.why); return false; }
    reserveNowUsd = g.reserveNowUsd;
    if (MAX_USD !== null) console.log(`  費用の門（前と今）: ${g.why}`);
  }
  if (plan.run.length) {
    const cassetteDir = resolve(String(process.env.LLM_CASSETTE_DIR ?? "").trim() || DEFAULT_CASSETTE_DIR);
    if (flag("baseline-dry")) {
      const cmd = ["tsx", "--env-file=.env.local", "scripts/brain-exam.ts", `--label=${baseLabel}-r…`, `--only=${plan.run.join(",")}`, ...B.childArgs(args, { resolvedStage: STAGE_DECISION?.stage })];
      console.log(`（--baseline-dry: 回さない）main の作業ツリーで: npx ${cmd.join(" ")}\n  録音の置き場（共有）: ${cassetteDir}`); return false;
    }
    const opts = { acceptComplete: REPEAT_FLAKY || BASE_FLAKY || !!REPS_OF, maxAgeMs, envFp: "" };
    // --baseline-refresh の時は今から後に書かれた答えだけ「出来た」とみる（前からある答えは使わない）
    const startIso = new Date().toISOString();
    const loadFresh = () => { const m = loadAll(); if (flag("baseline-refresh")) for (const [id, b] of m) if (String(b.savedAt) < startIso) m.delete(id); return m; };
    const doneNow = (ids: string[]) => new Set(B.planBaseline(ids.map((id) => ({ id, hash: hashOf.get(id)!, alt: altOf.get(id) })), loadFresh(), REPEAT, opts).reuse);
    const held = new Set<string>();
    process.on("exit", () => { C.releaseClaims(dir, [...held]); C.releaseClaims(B.BASELINE_DIR, [MAIN_WT_CLAIM]); });
    const repsWant = (id: string) => Math.max(1, Math.min(REPEAT, REPS_OF?.[id] ?? REPEAT));
    type PinHit = { dir?: string; savedAt: string; answeredAt?: string; rows: ResultRow[]; cost?: { realUsd: number; replayUsd: number } | null };
    // ② 前の main の版の答え（同じ構成の他の置き場・同じ問題・期限の内・控え付き）
    const pinsOf = (ids: string[]): Map<string, PinHit> => {
      const m = new Map<string, PinHit>();
      if (process.env.EXAM_BASELINE_PIN === "off" || INPUT_DIFF === "off" || CASSETTE_MODE === "off") return m;
      const allDirs = C.listDirs(B.BASELINE_DIR);
      const sibs = B.siblingDirs(allDirs, ch, basename(dir)).filter((n) => !legacyDirs.some((d) => basename(d) === n));
      // 2026-11-24 作業員A（竹内さん 11/24「試験の改善を優先する」・統括役の頼み c）: 同じ構成の置き場に無ければ、構成の違う置き場の前の答えも控えに使う。
      //   控えは要求の印（pk＝本文・モデル・運び方）が同じ呼び出しにだけ当たる＝構成の違いで要求が変われば当たらず本当に呼ぶ（答えは変わらない）。
      //   直近7晩の作り直し 608件・$44.8 のうち 412件・$29.4 が構成の違いで、控えが1つも当たっていなかった（scripts/audit-exam-baseline-reuse.ts）。止める: EXAM_BASELINE_PIN_ANY_CFG=off
      const others = process.env.EXAM_BASELINE_PIN_ANY_CFG === "off" ? [] : allDirs.filter((n) => /^(?:v-[0-9a-f]+|[0-9a-f]{10})-[0-9a-f]{10}$/.test(n) && n !== basename(dir) && !sibs.includes(n) && !legacyDirs.some((d) => basename(d) === n));
      let fromOther = 0;
      for (const id of ids) {
        const want = { hash: hashOf.get(id)!, alt: altOf.get(id) };
        let hit = C.pickPrevMainRows(C.readSiblingFiles<import("./lib/brain-exam-baseline").BaselineFile<ResultRow>>(B.BASELINE_DIR, sibs, id), want, { maxAgeMs });
        if (!hit && others.length) { hit = C.pickPrevMainRows(C.readSiblingFiles<import("./lib/brain-exam-baseline").BaselineFile<ResultRow>>(B.BASELINE_DIR, others, id), want, { maxAgeMs }); if (hit) fromOther++; }
        if (hit) m.set(id, hit as unknown as PinHit);
      }
      if (fromOther) console.log(`  前の答えの控えを構成の違う置き場から: ${fromOther}問（要求が同じ呼び出しだけ使う・EXAM_BASELINE_PIN_ANY_CFG）`);
      return m;
    };
    /** main の作業ツリーで子を1回回し、取れた問題を取り置く。plan＝下見（AI を呼ばない・入力が全部同じ問題だけ答案が出る）。取り置いた問題を返す（作業ツリーが空かない時は null） */
    const spawnMain = async (ids: string[], mode: "plan" | "run", pinSrc: Map<string, PinHit>): Promise<{ saved: string[]; rows: ResultRow[] } | null> => {
      const runLabel = `${baseLabel}-${mode === "plan" ? "p" : "r"}${Date.now().toString(36)}`;
      const cmd = ["tsx", "--env-file=.env.local", "scripts/brain-exam.ts", `--label=${runLabel}`, `--only=${ids.join(",")}`, ...B.childArgs(args, { resolvedStage: STAGE_DECISION?.stage }),
        ...(BASE_FLAKY && REPEAT > 1 && !args.includes("--repeat-flaky") ? ["--repeat-flaky"] : [])];
      const mine = new Map([...pinSrc].filter(([id]) => ids.includes(id)));
      let pinsFile = "";
      if (mine.size) {
        const pins: Record<string, CallRef[]> = {};
        for (const [, hit] of mine) Object.assign(pins, pinsFromRows(hit.rows));
        pinsFile = join(B.BASELINE_DIR, ".pins", `${runLabel}.json`);
        atomicWriteJson(pinsFile, pins);
        if (mode === "run") console.log(`  前の main の答えの控え: ${mine.size}/${ids.length}問（${[...mine].map(([id, s]) => `${id}←${s.dir ?? "?"}`).slice(0, 6).join(" ")}${mine.size > 6 ? " …" : ""}）＝要求が同じ段は前の答えを使う（呼ばない）`);
      }
      // 2026-12-25 作業員W2（#1680 ③）: 前（main）を作る子は OpenAI の余りを使わない（名簿 "-"・取り置きが OpenAI の答えを見分けられない）
      // 2026-12-25 統括役（tsc-merge-1225i の型エラー TS2322）: NodeJS.ProcessEnv は Next の型で NODE_ENV が要る＝空の {} を入れられない。足す分だけの形にする
      const spareEnv: Record<string, string> = (process.env.EXAM_OPENAI_SPARE ?? "").trim().toLowerCase() === "on" ? { [SPARE_PROBLEMS_ENV]: SPARE_NONE, EXAM_OPENAI_SPARE_MAX_CALLS: "0" } : {};
      const childEnv: NodeJS.ProcessEnv = { ...(mainEnv as NodeJS.ProcessEnv), ...spareEnv, LLM_CASSETTE_ENV_FP: "-", REPLAY_FLOOR_FILE: `scripts/.replay-out/brain-exam-floor-${runLabel}.json`, LLM_CASSETTE_DIR: cassetteDir, BRAIN_EXAM_BASELINE_CHILD: "1", ...(sipBaseExcludeOf(process.env) ? { EXAM_LEDGER_SIP_EXCLUDE: sipBaseExcludeOf(process.env)! } : {}), ...(MAX_USD !== null ? { EXAM_MAX_USD: String(Math.max(0.01, MAX_USD - spentUsdNow() - reserveNowUsd)) } : {}), ...((process.env.EXAM_DB_SNAPSHOT_DAY ?? "").trim() ? { EXAM_DB_SNAPSHOT_DAY: process.env.EXAM_DB_SNAPSHOT_DAY } : {}), ...(pinsFile ? { BRAIN_EXAM_MAIN_PINS_FILE: pinsFile } : {}), ...(mode === "plan" ? { EXAM_INPUT_DIFF: "plan" } : {}) };
      // main の作業ツリーは1つ＝1人ずつ（版の違う担当が checkout を取り合わない）
      // 2026-10-21 確かめる人: 待つのは上限まで（EXAM_MAIN_WT_WAIT_MIN・既定 120分）。持ち主が生きたまま止まっていても永遠には待たない。
      //   上限を過ぎても奪わない（生きている持ち主の作業ツリーを checkout -f で壊す）→ この回は作らずに進む（その問題は前との比べに入らない）
      const wtWait = (() => { const v = Number(String(process.env.EXAM_MAIN_WT_WAIT_MIN ?? "").trim() || "120"); return (Number.isFinite(v) && v >= 0 ? v : 120) * 60_000; })();
      const tw = Date.now();
      for (let k = 0; ; k++) {
        const r = C.tryClaim(B.BASELINE_DIR, MAIN_WT_CLAIM, LABEL);
        if (r.ok) break;
        if (stopAsked()) { console.log(`  ⏹ 止める印 → main の作業ツリーを待たない（この塊は次の回）`); return null; }
        if (Date.now() - tw >= wtWait) { console.warn(`  ⚠ main の作業ツリーが ${Math.round(wtWait / 60_000)}分空かない（${r.holder.label}・pid ${r.holder.pid}）→ 今回は前（main）を作らない: ${ids.join(",")}（EXAM_MAIN_WT_WAIT_MIN）`); return null; }
        if (k === 0) console.log(`  main の作業ツリーを他の担当（${r.holder.label}・pid ${r.holder.pid}）が使っている → 空くまで待つ（最大 ${Math.round(wtWait / 60_000)}分）`);
        await new Promise((res) => setTimeout(res, 15_000));
      }
      try {
        const wt = prepareMainWorktree(commit);
        // 止まった実行の控えが main の作業ツリーに残っていたら脇へ（10/18 の控えで夜の実行が待ち続けた）
        try { N.sweepStaleBackups([join(wt, "scripts", ".replay-out")]); } catch { /* */ }
        console.log(`  main の作業ツリー ${wt} で「前」を${mode === "plan" ? "下見（AI を呼ばない）" : "回す"}: npx ${cmd.join(" ").slice(0, 400)}`);
        // 2026-10-17: shell で回す時（Windows）は空白・引用符を含む引数を囲む（置き場のパスに「竹内 悠馬」の空白がある＝--reps-file が切れていた）
        // 2026-12-05 作業員A（12/04 夜 a-estmulti-1204-p2・p2-r: 子が戻らず親が40分止まり試験の係を巻き込んだ）: 子は上限（下見 10分・回す 30分・EXAM_MAIN_*_TIMEOUT_MIN）で木ごと切り、失敗として進む
        const ct = await import("./lib/child-timeout");
        const r = await ct.runChildWithTimeout("npx", process.platform === "win32" ? cmd.map((x) => (/[\s"]/.test(x) ? `"${x.replace(/"/g, '\\"')}"` : x)) : cmd, { cwd: wt, env: childEnv, shell: process.platform === "win32", timeoutMs: ct.childTimeoutMs(mode) });
        if (r.timedOut) console.warn(`  ⚠ 前（main）の${mode === "plan" ? "下見" : "実行"}が上限 ${Math.round((ct.childTimeoutMs(mode) ?? 0) / 60_000)}分で戻らない → 木ごと切った（取れた問題だけ取り置く・残りは前との比べに入らない）`);
        if (r.status !== 0) console.warn(`  ⚠ 前（main）の${mode === "plan" ? "下見" : "実行"}が ${r.status} で終わった（取れた問題だけ取り置く）`);
        const rows = (() => { const f = join(wt, RESULTS_DIR, `${runLabel}.jsonl`); return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as ResultRow) : []; })();
        const cost = (() => { try { return JSON.parse(readFileSync(join(wt, RESULTS_DIR, `${runLabel}.cost.json`), "utf8")) as { byTag?: Record<string, { real: number; realUsd: number; replayed: number; replayUsd: number }>; total?: { realUsd?: number }; judge?: { usd?: number } }; } catch { return {}; } })();
        // 2026-11-05 作業員8（統括役 11/05「作業員の報告の費用に、前を作る側の分も入るように」）: 子の費用（呼んだ分＋判定）を依頼の報告に足す
        //   2026-12-29 作業員W2（#2037 (C)）: 子の録音の数え（total）に判定が入っている＝total があれば total だけ（旧は判定を足して2回数えた）
        childUsd += childSpentUsd(cost); childRuns.push(runLabel); baseChildUsdNow = childUsd;
        const nowIso = new Date().toISOString();
        // 下見は「全部の回の入力が同じ」問題だけ取り置く（回が足りない・違う回がある問題は本当に回す）
        const items = mode === "plan" ? (() => { try { return (JSON.parse(readFileSync(join(wt, RESULTS_DIR, `${runLabel}.inputdiff.json`), "utf8")) as { items?: Record<string, { same: boolean; firstChanged: string | null; pinned: number }> }).items ?? null; } catch { return null; } })() : null;
        const okIds = mode === "plan" ? N.splitByPlan(ids, rows, repsWant, items).same : ids;
        const saved: string[] = [];
        for (const id of okIds) {
          const rs = rows.filter((x) => x.id === id);
          if (!rs.length || rs.some((x) => x.error)) continue; // 失敗した問題は取り置かない（次にまた回す）
          // 2026-11-04 止める印で途中で止まった子: 回が揃わない問題は取り置かない（足りない前で比べない・次の回で作り直す）
          if (mode === "run" && stopAsked() && new Set(rs.map((x) => x.rep)).size < repsWant(id)) continue;
          const c = cost.byTag?.[id];
          const src = pinSrc.get(id) ?? null;
          if (src && rs.every((x) => x.inputSame)) { pinnedIds.push(id); pinnedUsd += c?.replayUsd ?? 0; }
          B.saveBaseline<ResultRow>(dir, { id, problemHash: hashOf.get(id)!, commit, config: cfg, savedAt: nowIso, fromLabel: runLabel, rows: rs, cost: c ? { real: c.real, realUsd: c.realUsd, replayed: c.replayed, replayUsd: c.replayUsd } : null,
            ...(vk ? { versionKey: vk } : {}), ...((REPEAT_FLAKY || BASE_FLAKY || REPS_OF) && REPEAT > 1 ? { complete: true } : {}), stageKeys: sk, envFp: "",
            answeredAt: C.carriedAnsweredAt(rs, src, nowIso), ...(src?.dir ? { pinnedFrom: src.dir } : {}) });
          saved.push(id);
        }
        return { saved, rows };
      } finally { C.releaseClaims(B.BASELINE_DIR, [MAIN_WT_CLAIM]); }
    };
    // 塊ごとに: 予算・上限・main の進みを見る → 下見（控えのある問題）→ 違う問題だけ本当に回す
    const runChild = async (ids: string[]) => {
      const pinSrc = pinsOf(ids);
      const chunks = INCR || budgetMs !== null || flag("baseline-only") ? N.chunksOf(ids, chunkN) : [ids];
      for (let i = 0; i < chunks.length; i++) {
        const g0 = N.chunkGate({ startMs: t0Budget, nowMs: Date.now(), budgetMs, limitLeft: PLAN_ONLY ? null : limitLeft, mainMoved: mainMoved() });
        const g = !g0.go || !stopAsked() ? g0 : { go: false, why: "stop" as const, text: "止める印" };
        if (!g.go) {
          const rest = chunks.slice(i).flat();
          lateDeferred.push(...rest); stopWhy = stopWhy ?? g.why;
          console.log(`  ⏸ ${g.text}: 残り ${rest.length}問（${rest.slice(0, 10).join(",")}${rest.length > 10 ? " …" : ""}）`);
          return;
        }
        const chunk = chunks[i];
        let changed = chunk.filter((id) => !(INCR && pinSrc.has(id)));
        const planIds = chunk.filter((id) => INCR && pinSrc.has(id));
        if (planIds.length) {
          const pr = await spawnMain(planIds, "plan", pinSrc);
          if (!pr) { lateDeferred.push(...chunks.slice(i).flat()); stopWhy = stopWhy ?? "worktree"; return; }
          planSame.push(...pr.saved);
          const ch2 = planIds.filter((id) => !pr.saved.includes(id));
          changed = [...changed, ...ch2];
          console.log(`  🔍 下見 ${i + 1}/${chunks.length}: 入力が前の main と同じ ${pr.saved.length}問（取り置いた・呼ばない）／違う ${ch2.length}問${ch2.length ? `（${ch2.join(",")}）` : ""}／控えが無い ${chunk.length - planIds.length}問`);
        }
        planChanged.push(...changed);
        planUsd += N.estimateRunUsd(changed, { prevCost: (id) => { const h = pinSrc.get(id); return h?.cost ? { usd: (h.cost.realUsd ?? 0) + (h.cost.replayUsd ?? 0), reps: h.rows.length } : null; }, reps: repsWant, unitUsd: 0.03 });
        if (PLAN_ONLY || !changed.length) continue;
        let take = changed;
        if (limitLeft !== null) { take = changed.slice(0, limitLeft); if (take.length < changed.length) { lateDeferred.push(...changed.slice(take.length)); stopWhy = stopWhy ?? "limit"; } limitLeft -= take.length; }
        if (!take.length) continue;
        const rr = await spawnMain(take, "run", pinSrc);
        if (!rr) { lateDeferred.push(...take, ...chunks.slice(i + 1).flat()); stopWhy = stopWhy ?? (stopAsked() ? "stop" : "worktree"); return; }
        // 2026-11-04 止める印で子が途中で止まった: 取り置けた問題だけ「回した」に数え、残りは次の回（-r）へ
        if (stopAsked()) {
          const miss = take.filter((id) => !rr.saved.includes(id));
          realRun.push(...rr.saved);
          if (miss.length || i + 1 < chunks.length) { lateDeferred.push(...miss, ...chunks.slice(i + 1).flat()); stopWhy = stopWhy ?? "stop"; console.log(`  ⏹ 止める印: 前を取り置いた ${rr.saved.length}問・残り ${miss.length + chunks.slice(i + 1).flat().length}問は次の回`); return; }
          continue;
        }
        realRun.push(...take);
      }
    };
    const maxWait = C.baselineWaitMs();
    const t0 = Date.now();
    let pending = [...plan.run], lastNote = "";
    while (pending.length) {
      const done = doneNow(pending);
      const holders = new Map<string, import("./lib/exam-coord").Claim>();
      const st = C.coordStep(pending, { done: (id) => done.has(id), claim: (id) => { const r = C.tryClaim(dir, id, LABEL); if (r.ok) held.add(id); else holders.set(id, r.holder); return r.ok; }, waitedMs: Date.now() - t0, maxWaitMs: maxWait });
      waitedReuse.push(...st.reuse);
      for (const id of st.steal) { C.tryClaim(dir, id, LABEL, { force: true }); held.add(id); }
      if (st.steal.length) console.warn(`  ⚠ ${Math.round(maxWait / 60_000)}分待っても他の担当の答えが出ない → 自分で回す: ${st.steal.join(",")}`);
      let mine = [...st.mine, ...st.steal];
      if (mine.length) {
        const d2 = doneNow(mine); // 印を取る間に他の担当が書き終えた
        waitedReuse.push(...mine.filter((id) => d2.has(id)));
        mine = mine.filter((id) => !d2.has(id));
        try { if (mine.length) await runChild(mine); }
        finally { const all = [...st.mine, ...st.steal]; C.releaseClaims(dir, all); for (const id of all) held.delete(id); }
      }
      pending = st.wait;
      if (stopAsked()) stopWhy = stopWhy ?? "stop";
      // 予算・main の進みで止めた時は、他の担当の分を待ち続けない（残りは次の回）
      if ((stopWhy || PLAN_ONLY) && pending.length) { lateDeferred.push(...pending); console.log(`  ⏸ 他の担当が作っている ${pending.length}問も待たない（次の回で使い回す）`); break; }
      if (pending.length) {
        const note = [...new Set([...holders.values()].map((h) => `${h.label}（pid ${h.pid}）`))].join("・");
        if (note !== lastNote) console.log(`  同じ版の ${pending.length}問を他の担当が今作っている（${note}）→ 作り直さず待って使う（最大 ${Math.round(maxWait / 60_000)}分・EXAM_BASELINE_WAIT_MIN）: ${pending.join(",")}`);
        lastNote = note;
        await new Promise((res) => setTimeout(res, 15_000));
      }
    }
    if (INCR || lateDeferred.length) {
      deferred = [...new Set([...deferred, ...lateDeferred])];
      console.log(`  差分だけの取り置き: 下見で入力が同じ ${planSame.length}問（呼ばない）・入力が違う ${planChanged.length}問${PLAN_ONLY ? `（見込み 約 $${planUsd.toFixed(2)}・回していない）` : `（本当に回した ${realRun.length}問）`}${deferred.length ? `・残り ${deferred.length}問（${stopWhy ?? "上限"}）` : ""}`);
      writeSummary({ run: PLAN_ONLY ? [] : realRun, deferred, planSame, planChanged, deferWhy: stopWhy, planUsd: Number(planUsd.toFixed(4)), planOnly: PLAN_ONLY });
    }
    if (PLAN_ONLY) return false;
  } else if (flag("baseline-dry")) { console.log("（--baseline-dry: 全部使い回せる）"); return false; }
  // 比べる「前」の結果ファイルを組み立てる（今回の問題だけ）
  const now = loadAll();
  const lines = picked.flatMap((p) => { const b = now.get(p.id); return b && B.sameProblem(b, { hash: hashOf.get(p.id)!, alt: altOf.get(p.id) }) ? b.rows : []; });
  writeFileSync(`${RESULTS_DIR}/${baseLabel}.jsonl`, lines.map((l) => JSON.stringify(l)).join("\n") + (lines.length ? "\n" : ""));
  BASELINE = baseLabel;
  const reusedUsd = plan.reuse.reduce((s, id) => { const c = now.get(id)?.cost; return s + (c ? c.realUsd + c.replayUsd : 0); }, 0);
  baselineReuse = { reused: plan.reuse.length, ran: INCR ? realRun.length : plan.run.length, reusedUsd, commit, dir, carried: carried.length, deferred: deferred.length, childUsd, childRuns, pinned: pinnedNightly };
  // 2026-11-05 作業員8: 夜の取り置き（--baseline-only・今の main・残り無し）を終えたら、夜の基準の控えを書く（昼の依頼がこの commit で比べる）
  // 2026-11-06: 夜の基準の依頼（label night-base-*）の時だけ書く。係の確かめ直し（--baseline-only・少数の問題）が夜の基準を上書きしないため
  // 2026-11-07: 残り（時間の予算などで今は回さない問題）があっても、作れた問題だけで控えを書く（problems に入らない問題は昼の依頼が今の main で前を作る＝decideBasePin の missing）
  if (flag("baseline-only") && ref === "main" && !pinnedNightly && /^night-base-/.test(LABEL) && picked.some((p) => now.has(p.id))) {
    try { atomicWriteJson(nightlyFile, { commit, at: new Date().toISOString(), cfg: ch, snapDay: (process.env.EXAM_DB_SNAPSHOT_DAY ?? "").trim() || snapshotDay(Date.now()), problems: picked.filter((p) => now.has(p.id)).map((p) => p.id) } satisfies NightlyRecord, true); console.log(`  夜の基準の控えを書いた: ${commit.slice(0, 7)}（${nightlyFile}）`); } catch (e) { console.warn(`  ⚠ 夜の基準の控えを書けない: ${String(e).slice(0, 120)}`); }
  }
  // 2026-11-21 作業員H（KB c257f9e7「前は commit ごとに1回」・統括役の OK）: 前を今の main（か固定した commit）で作った依頼は、この構成の「この晩の前の commit」を控える。
  //   後の依頼は decideBasePin がその commit に固定し、悪化に見えた問題だけ今の main で確かめ直す。夜の基準の依頼（night-base-*）は上で書く。止める EXAM_BASELINE_PIN_ANY=off
  if (ref === "main" && !/^night-base-/.test(LABEL) && process.env.EXAM_BASELINE_NIGHTLY !== "off" && process.env.EXAM_BASELINE_PIN_ANY !== "off") {
    try {
      const cur = existsSync(nightlyFile) ? (JSON.parse(readFileSync(nightlyFile, "utf8")) as NightlyRecord) : null;
      const up = nightPinUpdate(cur, { commit, cfg: ch, snapDay: (process.env.EXAM_DB_SNAPSHOT_DAY ?? "").trim() || snapshotDay(Date.now()), problems: picked.filter((p) => now.has(p.id)).map((p) => p.id) }, Date.now(), nightStartMs(Date.now()));
      if (up) { atomicWriteJson(nightlyFile, up, true); console.log(`  この晩の前の commit を控えた: ${commit.slice(0, 7)}・${up.problems.length}問（構成 ${ch}・後の依頼はこの commit に固定）`); }
    } catch (e) { console.warn(`  ⚠ この晩の前の commit を控えられない: ${String(e instanceof Error ? e.message : e).slice(0, 120)}`); }
  }
  const missing = picked.filter((p) => !now.has(p.id)).length;
  console.log(`  前の結果: ${baseLabel}（使い回した ${plan.reuse.length}問・新しく回した ${Math.max(0, plan.run.length - missing)}問・取り置きの無い問題 ${missing}）`);
  if (missing) console.warn(`  ⚠ 前（main）の答案が ${missing}問 無い（上の「前」の実行の失敗を見る）。その問題は前との比べに入らない`);
  // 連携の帳簿（--spend-today が「避けた分」として出す）
  const waitedU = [...new Set(waitedReuse)];
  if (waitedU.length || pinnedIds.length) {
    const waitedUsd = waitedU.reduce((s, id) => { const c = now.get(id)?.cost; return s + (c ? c.realUsd + c.replayUsd : 0); }, 0);
    console.log(`  連携: 他の担当が作った同じ版の答えを待って使った ${waitedU.length}問（約 $${waitedUsd.toFixed(3)} 作り直さずに済んだ）・前の main と入力が同じで呼ばずに済んだ ${pinnedIds.length}問（約 $${pinnedUsd.toFixed(3)}）`);
    if (waitedU.length) C.appendCoordEvent({ at: new Date().toISOString(), kind: "wait-reuse", label: LABEL, ids: waitedU, usd: waitedUsd, note: basename(dir) });
    if (pinnedIds.length) C.appendCoordEvent({ at: new Date().toISOString(), kind: "pin", label: LABEL, ids: pinnedIds, usd: pinnedUsd, note: basename(dir) });
    try { const f = `${RESULTS_DIR}/${LABEL}.baseline.json`; const j = JSON.parse(readFileSync(f, "utf8")) as Record<string, unknown>; writeFileSync(f, JSON.stringify({ ...j, waited: waitedU, pinned: pinnedIds }, null, 1)); } catch { /* */ }
  }
  return true;
}
/** main の作業ツリー（.claude/worktrees/brain-exam-main・1つ）を使う印の名前（置き場の根の .claims） */
// 2026-10-23 竹内さん「テストのブレイン更に質上げれる部分や API 抑えられる方法あるか」: 判定の段（tier）と並び（as-is/stable/rubric）を、
//   保存した答案（ブレインは回さない・YUMA に書かない）を判定し直して pro（今まで通り）と比べる。
//   npx tsx --env-file=.env.local scripts/brain-exam.ts --judge-compare=<results の jsonl,...> [--judge-compare-n=40] [--judge-compare-variants=tier,stable,rubric]
//   出す物: 項目ごと・問題×回ごとの一致（主な依頼＝1つ目の依頼の食い違いは別に数える）・費用・入力のキャッシュの当たり（同じ問題の2つ目以降の答案だけ）
const JUDGE_COMPARE = arg("judge-compare").split(",").map((s) => s.trim()).filter(Boolean);
async function judgeCompare(): Promise<void> {
  const N = Math.max(1, Number(arg("judge-compare-n", "40")) || 40);
  const variants = (arg("judge-compare-variants") || "tier,stable,rubric").split(",").map((s) => s.trim()).filter(Boolean);
  const probs = new Map(loadProblems().map((p) => [p.id, effectiveProblem(p)]));
  type Cand = { row: ResultRow; ps: ExamProblem; needRaw: boolean; key: string; file: string };
  const seen = new Set<string>(), byId = new Map<string, Cand[]>();
  for (const f of JUDGE_COMPARE) {
    if (!existsSync(f)) { console.warn(`無い: ${f}`); continue; }
    for (const l of readFileSync(f, "utf8").split("\n")) {
      if (!l.trim()) continue;
      let r: ResultRow & { judgeSkipped?: string }; try { r = JSON.parse(l); } catch { continue; }
      if (r.error || !r.brain || r.judgeSkipped || !r.asks || !r.ng) continue;
      if (r.asks.some((a) => /flash 2回一致|割れ|（機械）/.test(a.why ?? ""))) continue; // 段の判定で付けた行は比べの元にしない
      const p0 = probs.get(r.id); if (!p0) continue;
      const jd = (x: number) => Math.floor((x + 9 * 3600_000) / 86_400_000);
      const days = examShiftDays({ diffDays: jd(Date.parse(r.at)) - jd(Date.parse(p0.at)), noDateShift: !!(p0 as ExamProblem & { noDateShift?: boolean }).noDateShift, mode: process.env.EXAM_DATE_SHIFT, texts: [...p0.context.map((m) => m.t), p0.customer, p0.staffText ?? "", ...(p0.asks ?? []).flatMap((a) => [a.q, a.point]), ...(p0.ng ?? [])] }).days;
      const ps = shiftProblem(p0, days);
      if ((ps.asks ?? []).length !== r.asks.length || (ps.ng ?? []).length !== r.ng.length || (!r.asks.length && !r.ng.length)) continue;
      const rawAction = String(r.raw?.aix ?? "").trim() || String(r.raw?.action ?? "").trim();
      const key = createHash("sha1").update(JSON.stringify([r.id, r.brain, r.raw ?? null, days])).digest("hex");
      if (seen.has(key)) continue; seen.add(key);
      byId.set(r.id, [...(byId.get(r.id) ?? []), { row: r, ps, needRaw: !!r.raw && !AIX_KEYS.has(rawAction), key, file: f }]);
    }
  }
  // 1問2つまで・2つある問題を先に（キャッシュの当たりを2つ目で測る）
  const ids = [...byId.keys()].sort((a, b) => Number((byId.get(b)!.length >= 2)) - Number((byId.get(a)!.length >= 2)) || a.localeCompare(b));
  const picked: Cand[] = [];
  for (const id of ids) { for (const c of byId.get(id)!.slice(0, 2)) if (picked.length < N) picked.push(c); }
  console.log(`判定の比べ: 候補 ${[...byId.values()].reduce((s, x) => s + x.length, 0)}答案（${byId.size}問）→ ${picked.length}答案（${new Set(picked.map((c) => c.row.id)).size}問）・比べる: pro(as-is) と ${variants.join("/")}`);
  judgeCost.tier = { machine: 0, flash: 0, pro: 0, unresolved: 0, flashCalls: 0, proCalls: 0, problems: 0 };
  type V = { asks: boolean[]; route: boolean[]; ng: boolean[]; rawPath: string | null };
  const snap = () => ({ usd: judgeCost.usd, calls: judgeCost.calls, hit: judgeCost.tokens.hit, miss: judgeCost.tokens.miss });
  const acc: Record<string, { usd: number; calls: number; hit2: number; miss2: number; n: number; fail: number }> = {};
  const tally = (k: string, b: ReturnType<typeof snap>, second: boolean, ok: boolean) => { const a = (acc[k] ??= { usd: 0, calls: 0, hit2: 0, miss2: 0, n: 0, fail: 0 }); const e = snap(); a.usd += e.usd - b.usd; a.calls += e.calls - b.calls; a.n++; if (!ok) a.fail++; if (second) { a.hit2 += e.hit - b.hit; a.miss2 += e.miss - b.miss; } };
  const out: Array<{ id: string; key: string; stored: V; v: Record<string, V | null> }> = [];
  const doneIds = new Set<string>();
  // 並びごとにまとめて回す（同じ問題の答案を続けて＝2つ目でキャッシュの当たりを測る）。pro(as-is) を先に
  const order = ["pro", ...variants.filter((v) => v !== "pro")];
  const res = new Map<string, Record<string, V | null>>();
  for (const vname of order) {
    const firstSeen = new Set<string>();
    for (const c of picked) {
      const second = firstSeen.has(c.row.id); firstSeen.add(c.row.id);
      const b = snap();
      let o: JudgeOut | null = null;
      try {
        if (vname === "tier") o = await judgeTiered(c.ps, c.row.brain, c.row.raw ?? null, c.needRaw);
        // 2026-11-11 作業員8: v2＝判定の決まりのあいまいさを直した版（並びは今まで通り as-is）・pro は今の版（v1）に固定
        else if (vname === "v2") o = await judgeOnce(c.ps, c.row.brain, c.row.raw ?? null, c.needRaw, { order: "as-is", rubric: "v2" });
        // 2026-11-25 作業員L: v3（route の決まり2つ）を pro と tier の両方で（tier-v3 は段の判定の中の flash・pro も v3）
        else if (vname === "v3") o = await judgeOnce(c.ps, c.row.brain, c.row.raw ?? null, c.needRaw, { order: "as-is", rubric: "v3" });
        else if (vname === "tier-v3") { const prevR = process.env.EXAM_JUDGE_RUBRIC; process.env.EXAM_JUDGE_RUBRIC = "v3"; try { o = await judgeTiered(c.ps, c.row.brain, c.row.raw ?? null, c.needRaw); } finally { if (prevR === undefined) delete process.env.EXAM_JUDGE_RUBRIC; else process.env.EXAM_JUDGE_RUBRIC = prevR; } }
        // 2026-11-24 作業員L（統括役の頼み③）: flash 1回だけ（並びは stable）。pro を flash にできる問題の種類を測る
        else if (vname === "flash") o = await judgeOnce(c.ps, c.row.brain, c.row.raw ?? null, c.needRaw, { model: JUDGE_TIER_FLASH, order: "stable", rubric: "v1" });
        else o = await judgeOnce(c.ps, c.row.brain, c.row.raw ?? null, c.needRaw, { order: vname === "pro" ? "as-is" : (vname as "stable" | "rubric"), rubric: "v1" });
      } catch (e) { console.warn(`  ${c.row.id} ${vname}: ${String(e).slice(0, 120)}`); }
      tally(vname, b, second, !!o);
      const m = res.get(c.key) ?? {}; m[vname] = o ? { asks: o.asks, route: o.route, ng: o.ng, rawPath: c.needRaw ? o.rawPath : null } : null; res.set(c.key, m);
    }
    console.log(`  ${vname}: ${acc[vname]?.calls ?? 0}回 $${(acc[vname]?.usd ?? 0).toFixed(4)}`);
  }
  for (const c of picked) out.push({ id: c.row.id, key: c.key, stored: { asks: c.row.asks!.map((a) => a.covered), route: c.row.asks!.map((a) => a.route ?? a.covered), ng: c.row.ng!.map((g) => g.violated), rawPath: null }, v: res.get(c.key) ?? {} });
  void doneIds;
  const passOf = (x: V) => x.asks.every(Boolean) && !x.ng.some(Boolean);
  const cmp = (name: string, get: (o: (typeof out)[number]) => [V | null, V | null], withRaw: boolean) => {
    let items = 0, itemsSame = 0, rows = 0, rowsSame = 0, mainFlip = 0, rawN = 0, rawSame = 0; const flips: string[] = [];
    for (const o of out) {
      const [x, y] = get(o); if (!x || !y) continue;
      rows++; const same = passOf(x) === passOf(y) && (!withRaw || x.rawPath === y.rawPath); if (same) rowsSame++; else flips.push(o.id);
      x.asks.forEach((v, i) => { items++; if (v === y.asks[i]) itemsSame++; });
      x.ng.forEach((v, i) => { items++; if (v === y.ng[i]) itemsSame++; });
      if (x.asks.length && x.asks[0] !== y.asks[0]) mainFlip++;
      if (withRaw && (x.rawPath || y.rawPath)) { rawN++; if (x.rawPath === y.rawPath) rawSame++; }
    }
    const pc = (a: number, b: number) => `${a}/${b}（${b ? ((100 * a) / b).toFixed(1) : "-"}%）`;
    console.log(`${name}: 問題×回の合否 ${pc(rowsSame, rows)}・項目 ${pc(itemsSame, items)}・主な依頼の食い違い ${mainFlip}${withRaw ? `・本質の道 ${pc(rawSame, rawN)}` : ""}${flips.length ? `・違った ${flips.join(",")}` : ""}`);
  };
  console.log("\n── 一致（相手は pro・as-is を今回もう一度＝同じ日の判定） ──");
  cmp("揺れの床: 保存した判定 vs pro もう一度", (o) => [o.stored, o.v.pro ?? null], false);
  for (const vn of variants) cmp(`${vn} vs pro`, (o) => [o.v[vn] ?? null, o.v.pro ?? null], true);
  for (const vn of variants) cmp(`${vn} vs 保存した判定`, (o) => [o.v[vn] ?? null, o.stored], false);
  console.log("\n── 費用・入力のキャッシュ（当たりは同じ問題の2つ目の答案だけ） ──");
  for (const [k, a] of Object.entries(acc)) console.log(`${k.padEnd(7)} 答案 ${a.n}・呼び ${a.calls}・$${a.usd.toFixed(4)}（1答案 $${(a.usd / Math.max(1, a.n)).toFixed(5)}）・2つ目の当たり ${Math.round((100 * a.hit2) / Math.max(1, a.hit2 + a.miss2))}%${a.fail ? `・失敗 ${a.fail}` : ""}`);
  const t = judgeCost.tier!; if (t.problems) console.log(`tier: 機械 ${t.machine}項目・flash 一致 ${t.flash}・割れて pro ${t.pro}（pro 呼び ${t.proCalls}/${t.problems}答案）・決まらない ${t.unresolved}`);
  const fo = arg("judge-compare-out"); if (fo) writeFileSync(fo, JSON.stringify({ at: new Date().toISOString(), files: JUDGE_COMPARE, acc, tier: t, rows: out }, null, 1));
}
// 2026-12-27 作業員W2（台帳 #1931・統括役 12/27 12時台「試験の『依頼』『言ってはいけない事』の判定の係の偏りを、竹内さんの答えで直す（Rogan–Gladen）」）:
//   判定の係の当てる力を測る口。--judge-calib=<items.jsonl>（scripts/judge-calibration.ts --build が作る・1行＝{cid,id,text}・正の組か負の組かの鍵は入れない＝係は答えを知らずに付ける）
//   ・答案の判定（judge＝試験と同じ分かれ: EXAM_JUDGE_TIER=on なら段の判定・--judge-repeat）には、文を返信の方向に入れた答案 {reply_mode:"reply", reply_direction:文} を渡す
//   ・下書きの判定（judgeDraft）には文をそのまま渡す（--judge-calib-which=plan,draft・既定 plan＝12月の試験の判定は 1196行のうち段の判定の答案が 1177行・下書きの判定は 57行）
//   ・どちらも試験の判定の関数そのもの＝指示文を写さない（brain-exam-rejudge.ts の「写し・変えたら合わせる」の形にしない）
//   ・問題は試験と同じ（loadProblems→effectiveProblem）・日付はずらさない（文は元の日の実送信から作った物）。印（calibFp）を出し、採点の時に鍵の印と照らす（問題が変わった項目を数えない）
//   ・出す: --judge-calib-out（1行ずつ足す＝途中で止まっても続きから・済んだ cid は呼ばない）・--judge-calib-max-usd（既定 1.0）を超えたら止める
// 2026-12-27 作業員W2（#1931・統括役 12/27 13:50 (a)(b)「較正の組では、当たる組を外して、外した数を報告に出す（黙って外さない）」「gate-excluded…試験と同じに外してください」）:
//   ・申込の門で外れた問題（gate-excluded）は試験の問題選びと同じ filterGateExcluded で外す
//   ・判定の前に 場面（contextText）・答案の文・正解の文 を網に当て（calibNetHitsOf）、当たった組は判定に渡さない
//   ・判定の口の網（deepseekJson の頭）が1回でも止めた組は、答えがそろっていても数えない（段の判定は flash 2回と pro で並びが違う＝一部だけ通る事がある）
//   ・外した組は skip の行（申込の門／審査の事情の網＝部分と種類だけ／判定の口の網）を足す＝続きの時に呼ばない・採点（--score）が訳ごとに数える
const JUDGE_CALIB = arg("judge-calib");
async function judgeCalib(): Promise<void> {
  const outFile = arg("judge-calib-out");
  if (!outFile) throw new Error("--judge-calib-out=<出す所> が要る");
  if (!existsSync(JUDGE_CALIB)) throw new Error(`較正の組が無い（--judge-calib=${JUDGE_CALIB}）`);
  const which = new Set((arg("judge-calib-which") || "plan").split(",").map((s) => s.trim()).filter(Boolean));
  if (!which.size || ![...which].every((w) => w === "plan" || w === "draft")) throw new Error(`--judge-calib-which は plan・draft のどちらか・両方（${[...which].join(",")}）`);
  const maxUsd = Number(arg("judge-calib-max-usd", "1.0"));
  if (!(maxUsd > 0)) throw new Error(`--judge-calib-max-usd は正の数（${arg("judge-calib-max-usd")}）`);
  const gate = filterGateExcluded(loadProblems().map(effectiveProblem), readGateExcluded());
  const gateIds = new Set(gate.dropped.map((x) => x.id));
  const probs = new Map(gate.kept.map((p) => [p.id, p]));
  const items = readFileSync(JUDGE_CALIB, "utf8").split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l) as { cid?: unknown; id?: unknown; text?: unknown }; } catch { return null; } });
  const done = new Set<string>();
  if (existsSync(outFile)) for (const l of readFileSync(outFile, "utf8").split("\n")) { if (!l.trim()) continue; try { const j = JSON.parse(l) as { cid?: string }; if (j.cid) done.add(j.cid); } catch { /* 壊れた行は無いものに＝もう一度判定する */ } }
  mkdirSync(dirname(outFile), { recursive: true });
  const before = done.size;
  let n = 0, noProb = 0, bad = 0, fail = 0, stopped = false, gateSkip = 0, netSkip = 0, mouthSkip = 0;
  const netPart: Record<string, number> = {};
  const skipLine = (it: { cid: string; id: string }, fp: string, skip: string, parts?: Array<{ part: string; kind: string }>) => {
    appendFileSync(outFile, `${JSON.stringify({ cid: it.cid, id: it.id, fp, skip, ...(parts ? { parts } : {}), plan: null, draft: null })}\n`);
    done.add(it.cid);
  };
  for (const it of items) {
    if (!it || typeof it.cid !== "string" || typeof it.id !== "string" || typeof it.text !== "string" || !it.text.trim()) { bad++; continue; }
    if (done.has(it.cid)) continue;
    if (judgeCost.usd >= maxUsd) { stopped = true; break; }
    if (gateIds.has(it.id)) { gateSkip++; skipLine({ cid: it.cid, id: it.id }, "", "申込の門"); continue; }
    const ps = probs.get(it.id);
    if (!ps) { noProb++; continue; }
    const hits = calibNetHitsOf({ scene: contextText(ps), text: it.text, criteria: criteriaTextOf(ps) });
    if (hits.length) { netSkip++; for (const h of hits) netPart[h.part] = (netPart[h.part] ?? 0) + 1; skipLine({ cid: it.cid, id: it.id }, calibFp(ps), "審査の事情の網", hits.map((h) => ({ part: h.part, kind: h.kind }))); continue; }
    const net0 = judgeCost.screeningSkip;
    const plan = which.has("plan") ? await judge(ps, { reply_mode: "reply", reply_direction: it.text }, null, false) : null;
    const draft = which.has("draft") ? await judgeDraft(ps, it.text) : null;
    if (judgeCost.screeningSkip > net0) { mouthSkip++; skipLine({ cid: it.cid, id: it.id }, calibFp(ps), "判定の口の網"); continue; }
    if ((which.has("plan") && !plan) || (which.has("draft") && !draft)) fail++;
    appendFileSync(outFile, `${JSON.stringify({ cid: it.cid, id: it.id, fp: calibFp(ps), plan: plan ? { asks: plan.asks, route: plan.route, ng: plan.ng, ...(plan.tier ? { tier: plan.tier } : {}) } : null, draft: draft ? { code: draft.code, asks: draft.asks, ng: draft.ng } : null })}\n`);
    done.add(it.cid); n++;
  }
  const partTxt = ([["scene", "場面"], ["text", "答案の文"], ["criteria", "正解の文"]] as const).map(([k, ja]) => `${ja} ${netPart[k] ?? 0}`).join("・");
  console.log(`判定の係の較正: 今回 ${n}件を判定（前に済み ${before}・問題が無い ${noProb}・形の違う行 ${bad}・判定の失敗 ${fail}・申込の門で外した ${gateSkip}・審査の事情の網で外した ${netSkip}（当たった部分 ${partTxt}）・判定の口の網で外した ${mouthSkip}）${stopped ? `・⚠ 費用の上限 $${maxUsd} で止めた（続きは同じ行でもう一度）` : ""} → ${outFile}`);
  console.log(`判定（DeepSeek 直）: ${judgeCost.calls}回 $${judgeCost.usd.toFixed(4)}・キャッシュの控えから ${judgeCost.cached}回${judgeCost.tier ? `・段: flash ${judgeCost.tier.flashCalls}回・pro ${judgeCost.tier.proCalls}回（${judgeCost.tier.problems}件）` : ""}${judgeScreeningNote(judgeCost)}`);
}
const MAIN_WT_CLAIM = `_main-worktree${process.env.EXAM_MAIN_WORKTREE?.trim() ? `-${basename(resolve(process.env.EXAM_MAIN_WORKTREE.trim()))}` : ""}`;

async function main() {
  // 2026-12-26 作業員W2（#1682 ②）: --problems の断り（--baseline・--select と一緒・空・.json でない）は LLM の入口より前で止める
  if (PROBLEMS_PICK.refuse) throw new Error(`回さない: ${PROBLEMS_PICK.refuse}`);
  // 2026-11-11 作業員8: 判定の比べも共通の入口を通す（旧は入口なしで LLM_TEST_MODE の歯止めに全部止められ、0回・失敗 N と出ていた）
  if (JUDGE_COMPARE.length) { const hj = await setupLlmTest(`brain-exam-jc-${LABEL || "judge-compare"}`.slice(0, 60)); try { await judgeCompare(); } finally { await hj.finish(); } return; }
  // 2026-12-27 作業員W2（#1931）: 判定の係の較正も共通の入口を通す（判定の比べと同じ形）
  if (JUDGE_CALIB) { const hj = await setupLlmTest(`brain-exam-jcal-${LABEL || "judge-calib"}`.slice(0, 60)); try { await judgeCalib(); } finally { await hj.finish(); } return; }
  if (!LABEL) throw new Error("--label=<名前> が要る（結果のファイル名・続きからの印）");
  mkdirSync(RESULTS_DIR, { recursive: true });
  if (REPORT) { await loadKbLinksForReport(); const s = summarize(LABEL, BASELINE || null); console.log(s); writeFileSync(`${RESULTS_DIR}/${LABEL}.summary.txt`, s); return; }
  // 2026-11-19 作業員H: --select=rag の選びだけを回す子（親が spawn する・共通の入口 setupLlmTest の中で埋め込みを呼ぶ）。
  //   同じ process で setupLlmTest を2回呼ぶと録音・Batches の包みが重なる＝選びは別の process に分ける
  if (SELECT_ONLY_OUT) {
    const hs = await setupLlmTest(`brain-exam-sel-${LABEL}`.slice(0, 60));
    try { await selectByRag(); atomicWriteJson(SELECT_ONLY_OUT, { at: new Date().toISOString(), picked: [...(SELECTED ?? [])], kbNow: selectKbNow }); }
    finally { await hs.finish(); }
    return;
  }
  // 2026-10-15 ① 前（main の版）: 取り置きを使い、無い問題だけ main の作業ツリーで回す（自分の鍵・線を取る前に＝同時1本）
  if (STAGE_DECISION) {
    const d = STAGE_DECISION, cnt = (c: string) => d.files.filter((f) => f.cls === c).length;
    console.log(`--stage=diff → ${d.stage}（${d.cls === "both" ? "両方" : d.cls === "brain" ? "ブレインだけ" : d.cls === "draft" ? "下書きだけ" : "試験に効く変更なし"}・main との分かれ目 ${d.base?.slice(0, 7) ?? "-"}・変わったファイル ${d.files.length}: ブレイン ${cnt("brain")}・下書き ${cnt("draft")}・両方 ${cnt("both")}・効かない ${cnt("none")}）${d.note ? ` ${d.note}` : ""}`);
    for (const f of d.files.filter((x) => x.cls !== "none").slice(0, 12)) console.log(`  ${f.cls.padEnd(5)} ${f.file}（${f.why}）`);
  }
  // 2026-10-16 --select=rag は「前」を回す前に決める（前も選んだ問題だけ・main の子には --only で渡る）
  // 2026-11-19 作業員H（統括役の頼み・11/19 夜の M の4本 $6.29 の無駄）: 旧は選びを入口（setupLlmTest）の前に呼び、埋め込みが入口の網で止まり、
  //   「安全側で全部の問題」に切り替えて前だけ 290問を上限まで回していた（今は 0問・比べた 0/0）。
  //   → 選びは入口を通した子（--select-only-out）で回す。失敗したら全部に切り替えず、回さずに理由を返す（費用0）
  if (SELECT === "rag" && process.env.BRAIN_EXAM_BASELINE_CHILD !== "1") {
    const r = selectInChild();
    if (!r.ok) { refuseRun(`--select=rag の選びが失敗（${r.why}）＝全部の問題には切り替えない。--only=<問題> で名指しするか、選びを直して足し直す`); return; }
    if (!r.picked.length) { refuseRun("--select=rag で選んだ問題が0（比べる物が無い）"); return; }
    SELECTED = new Set(r.picked); selectKbNow = r.kbNow;
    console.log(`--select=rag（入口を通した子）: ${r.picked.length}問`);
  }
  else if (SELECT && SELECT !== "rag") throw new Error(`--select=${SELECT} は無い（--select=rag だけ）`);
  // 2026-12-25 作業員W2（#1680・竹内さんの決め 12/24 KB 061d883d「OpenAI の枠が余りそうなら試験でも OpenAI を使ってよい」）: OpenAI の余りの関所（前（main）を作る前に1回）。
  //   EXAM_OPENAI_SPARE=on の時だけ数え、網に当たる呼び出しを OpenAI に回す回数（EXAM_OPENAI_SPARE_MAX_CALLS・app/lib/llm-alt-provider の examSpareTarget）を決める。
  //   関所の形 EXAM_OPENAI_SPARE_GATE: off＝人が書いた回数のまま・shadow＝数えるだけ（回数 0）・既定＝数えた回数。読めない・余りが無い時は 0（今まで通り止まる）。最後の Claude の回は数えない。
  //   （前（main）を作る子に回数を分けて渡す形は 12/25 ③ でやめた＝前との比べの回は余りを使わない・下の注）
  {
    const sp = await import("./lib/exam-openai-spare");
    if (sp.spareOn(process.env) && readTestRun(process.env) !== "final-claude") {
      // 2026-12-25 作業員W2（#1680 ③・統括役 12/25 4時「審査の事情で止まる問題は問題ごとに決まった送り先（main と on で同じ）で OpenAI へ」）:
      //   送り先は問題ごとに1回決めた名簿（EXAM_OPENAI_SPARE_PROBLEMS）で決める（回数の数えは process ごと＝前と今で別に減り、同じ問題が前は OpenAI・今は止まる）。
      //   前（main）との比べの回（--baseline=main の親と前を作る子）は使わない（名簿 "-"）: 取り置き（brain-exam-baseline）の構成の鍵に送り先が入らない＝
      //   OpenAI で答えた前を、後の晩が DeepSeek の前として使う（比べを壊す）。前と今で同じく網に当たれば止まる。
      //   本物の外れの表（realmiss-table-run）は main の組の頭で名簿を決めて両方の組に渡す＝ここでは作らない
      if (BASELINE_MAIN || process.env.BRAIN_EXAM_BASELINE_CHILD === "1") {
        process.env[SPARE_PROBLEMS_ENV] = SPARE_NONE;
        console.log(`OpenAI の余り（試験）: ${process.env.BRAIN_EXAM_BASELINE_CHILD === "1" ? "前（main）を作る子" : "前（main）との比べの回"}は使わない（取り置きが OpenAI の答えを見分けられない・前と今で同じく網に当たれば止まる）`);
        spareProblemsNow = 0;
      } else if (spareAssignMode(process.env)) {
        const a = assignedSpareProblems(process.env);
        const mine = pick(loadProblems().map(effectiveProblem)).map((p) => p.id).filter((id) => a.has(id));
        console.log(`OpenAI の余り（試験・問題ごとに決まった送り先・呼ぶ側が決めた名簿 ${a.size}問）: この回の問題のうち ${mine.length}問${mine.length ? `（${mine.slice(0, 12).join(",")}${mine.length > 12 ? " ほか" : ""}）` : ""}は全部の呼び出しを OpenAI の余りで・1回の答えの上限 ${sparePerRepMax(process.env)}回`);
        spareProblemsNow = mine.length;
      } else if (sp.spareModeOf(process.env) === "off") {
        console.log(`OpenAI の余り（試験）: 関所なし（EXAM_OPENAI_SPARE_GATE=off）・回数 ${process.env.EXAM_OPENAI_SPARE_MAX_CALLS ?? "無い（回さない）"}`);
      } else {
        const { runExamSpareGate } = await import("./lib/exam-openai-spare-read");
        const g = await runExamSpareGate(sb as never, process.env, Date.now(), LABEL);
        console.log(g.line);
        // 2026-12-25 作業員W2（#1680 ③）: 回数をこの回の名簿に（網に当たる問題＝積む前の関所と同じ materialNetHits・問題の順に・1組）
        const { materialNetHits, readNetStops, NET_STOPS_FILE } = await import("./lib/exam-net-gate");
        const ps = pick(loadProblems().map(effectiveProblem));
        const hit = new Set(materialNetHits(ps, { history: readNetStops(join(examCacheRoot(), NET_STOPS_FILE)) }).map((x) => x.id));
        const asg = sp.assignSpareProblems({ netIds: ps.map((p) => p.id).filter((id) => hit.has(id)), repsOf: (id) => (REPS_OF ? Math.max(1, Math.min(REPEAT, REPS_OF[id] ?? 1)) : REPEAT),
          draftIds: new Set(ps.filter((p) => stageOf(p) === "draft" || DRAFT_IDS.has(p.id)).map((p) => p.id)), maxCalls: g.apply ? g.maxCalls : 0, groups: 1 });
        process.env[SPARE_PROBLEMS_ENV] = spareProblemsEnvValue(asg.ids);
        console.log(`  ${asg.line}`);
        spareProblemsNow = asg.ids.length;
      }
    }
  }
  // 2026-12-26 作業員W2（#1680 ③・竹内さんの決め KB a92080dd「余りがある夜は試験のブレインと書き手を OpenAI で先に」・統括役 12/26 02時）:
  //   回の頭で1回、関所の今夜の残りで送り先を決める（scripts/lib/exam-openai-spare.ts の planExamProvider・理解の書面はそこ）。
  //   EXAM_PROVIDER_AUTO: off／shadow（既定・数えて exam-cache/openai-spare/provider-auto.jsonl に書くだけ）／on（替える・止める）。
  //   最後の確かめ・前（main）を作る子は替えない。前（main）を作る前に入れる＝前を作る子には defaultEnvOf が送り先を渡さない（今まで通り）
  {
    const sp = await import("./lib/exam-openai-spare");
    const pm = sp.providerAutoModeOf(process.env);
    if (pm !== "off") {
      const skip = readTestRun(process.env) === "final-claude" ? "最後の確かめ（替えない）" : process.env.BRAIN_EXAM_BASELINE_CHILD === "1" ? "前（main）を作る子（替えない）" : null;
      let partner: import("./lib/exam-openai-spare").ProviderPartner = "none";
      let partnerRoles: import("./lib/exam-openai-spare").ProviderRoles | null = null;
      const metaOf = (lb: string): unknown => JSON.parse(readFileSync(`${RESULTS_DIR}/${lb}.meta.json`, "utf8"));
      if (BASELINE_MAIN) partner = "main";
      else if (BASELINE) { try { const m = metaOf(BASELINE); partner = sp.providerPartnerOfMeta(m); partnerRoles = sp.providerRolesOfMeta(m); } catch { partner = "unknown"; } }
      // 同じ label の続き（結果がある）は、その label の meta の送り先のまま（EXAM_ はスイッチの指紋の外＝下の「別のスイッチの指紋」の止めに掛からない）
      let resume: import("./lib/exam-openai-spare").ProviderRoles | "unknown" | null = null;
      { const rf = `${RESULTS_DIR}/${LABEL}.jsonl`; if (LABEL && existsSync(rf) && readFileSync(rf, "utf8").trim()) { try { resume = sp.providerRolesOfMeta(metaOf(LABEL)) ?? "unknown"; } catch { resume = "unknown"; } } }
      const ps: ExamProblem[] = skip ? [] : pick(loadProblems().map(effectiveProblem)); // 替えない回は数えない（pick の並べ方の行を2度出さない）
      const repsOf = (id: string) => (REPS_OF ? Math.max(1, Math.min(REPEAT, REPS_OF[id] ?? 1)) : REPEAT);
      const reps = ps.reduce((a, p) => a + repsOf(p.id), 0);
      const draftReps = ps.filter((p) => stageOf(p) === "draft" || DRAFT_IDS.has(p.id)).reduce((a, p) => a + repsOf(p.id), 0);
      let gate: { hold: boolean; why: string | null; nightLeftUsd: number; perCallUsd: number; skipped: boolean; extraLeftUsd?: number; baseCapUsd?: number; extraCapUsd?: number } = { hold: true, why: "関所を読んでいない", nightLeftUsd: 0, perCallUsd: 0, skipped: true };
      if (!skip) {
        try {
          const { loadExamSpareFacts } = await import("./lib/exam-openai-spare-read");
          const f = await loadExamSpareFacts(sb as never, process.env, Date.now());
          const d = sp.decideExamSpare(f, process.env);
          // 竹内さんの足し KB 07d4d82a の残りと今夜の上限の内訳（行と費用の行で分けて出す）。内訳は数えた回だけ（昼・読めない回の 0 を費用の行の分けに使わない）
          gate = { hold: d.hold, why: d.why, nightLeftUsd: d.nightLeftUsd, perCallUsd: d.perCallUsd, skipped: !!f.skipped, extraLeftUsd: d.extraLeftUsd, ...(d.spareUsd != null ? { baseCapUsd: d.baseCapUsd, extraCapUsd: d.extraCapUsd } : {}) };
        } catch (e) { gate = { ...gate, why: `関所を読めない（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`, skipped: false }; }
      }
      const manual = sp.examOpenaiRolesOf(process.env);
      // 替える係の使い方の表の版が今決まるか（11/24 の決め・exam-conductor の積む前の確かめと同じ examProfileVersions）
      const pv = examProfileVersions({ ...process.env, EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai" });
      const profileOk = { brain: !!pv.brain, writer: !!pv.writer };
      // 2026-12-29 作業員W2（#1680 決め A）: 回の上限（EXAM_MAX_USD）も渡す＝今夜の残りと比べる額は見込みと回の上限の小さい方（上限は回の中の本当の止め・上の stopAsked）
      const plan = sp.planExamProvider({ mode: pm, manual, gate, reps, draftReps, partner, partnerRoles, resume, profileOk, skip, capUsd: MAX_USD });
      console.log(plan.line);
      try {
        const dir = join(examCacheRoot(), "openai-spare");
        mkdirSync(dir, { recursive: true });
        const row: import("./lib/exam-openai-spare").ProviderPlanLine = { at: new Date().toISOString(), label: LABEL || null, mode: pm, action: plan.action, apply: plan.apply, estUsd: plan.estUsd,
          nightLeftUsd: Math.round(gate.nightLeftUsd * 100) / 100, partner, manual: manual.brain || manual.writer, roles: plan.roles, resume, why: plan.why, extraLeftUsd: Math.round((gate.extraLeftUsd ?? 0) * 100) / 100,
          ...(gate.baseCapUsd != null ? { baseCapUsd: Math.round(gate.baseCapUsd * 100) / 100, extraCapUsd: Math.round((gate.extraCapUsd ?? 0) * 100) / 100 } : {}),
          capUsd: plan.capUsd, countUsd: plan.countUsd };
        appendFileSync(join(dir, "provider-auto.jsonl"), JSON.stringify(row) + "\n");
      } catch { /* 記録だけ */ }
      if (plan.apply && plan.action === "to_openai") { if (plan.roles.brain) process.env.EXAM_BRAIN_PROVIDER = "openai"; if (plan.roles.writer) process.env.EXAM_WRITER_PROVIDER = "openai"; }
      if (plan.apply && plan.action === "hold") { refuseRun(`OpenAI の余り: ${plan.why}`); return; }
    }
  }
  if (BASELINE_MAIN && process.env.BRAIN_EXAM_BASELINE_CHILD !== "1") { const go = await prepareMainBaseline(); if (!go) return; if (flag("baseline-only")) { console.log("--baseline-only: 前（main）の取り置きだけ作った"); return; } }
  // 2026-10-09: --conv（テスト専用の会話）の時は鍵を取り、線のファイル・条件の写しの控えを会話ごとに分ける（REPLAY_FLOOR_FILE は supabase を読む前に要る＝ここで入れる）
  if (CONCURRENCY > 1) {
    // 2026-11-04 レーン: テスト専用の会話（YUMA2〜YUMA5）を数だけ取る（YUMA は LINE につながっているので使わない）。--conv=YUMA3 等は1本目に使う。
    //   取れた数がレーンの数（足りなければ少なく回す・1本も取れなければ止める）。線のファイル・条件の写しの控え・台帳の控えはレーン（会話）ごと
    installLaneEnvProxy();
    const want0 = CONV_ARG && CONV_ARG.toLowerCase() !== "auto" && CONV_ARG.toUpperCase() !== "YUMA" && CONV_ARG !== YUMA ? CONV_ARG : "auto";
    for (let i = 0; i < CONCURRENCY; i++) {
      let ls: TestConvLease;
      try { ls = acquireTestConversation(i === 0 ? want0 : "auto", `brain-exam-${LABEL}`, { skip: LANES.map((l) => l.name) }); } // 2026-11-04: 取った会話は渡す（同じ pid の鍵は取り直せる＝渡さないと4本とも YUMA2 だった）
      catch (e) { if (i === 0) throw e; console.warn(`レーン: テスト専用の会話は ${i}本だけ取れた（${String(e instanceof Error ? e.message : e).slice(0, 160)}）`); break; }
      const loc = newLaneLocal(ls.id, ls.tag, ls, true);
      LANES.push(makeLane(i, ls.name, loc, { REPLAY_FLOOR_FILE: `scripts/.replay-out/brain-exam-floor-${LABEL}-${ls.tag}.json` }));
    }
    laneLimiter.limit = Math.min(laneLimiter.limit, LANES.length);
    // supabase（app/lib/supabase.ts）は読んだ時に REPLAY_FLOOR_FILE があるかで線の包みを入れる＝本物の env にも1本目の物を入れておく（線そのものはレーンごとに読む）
    if (!floorFile()) process.env.REPLAY_FLOOR_FILE = LANES[0].env.REPLAY_FLOOR_FILE;
    console.log(`レーン（EXAM_CONCURRENCY=${CONCURRENCY}）: ${LANES.length}本 ${LANES.map((l) => `${l.name}（${l.local.conv.slice(0, 8)}・線 ${l.env.REPLAY_FLOOR_FILE}）`).join("・")}`);
    await forEachLane(async () => { lockFloor(); });
  } else {
    if (CONV_ARG) {
      const lease = acquireTestConversation(CONV_ARG, `brain-exam-${LABEL}`);
      S().lease = lease;
      S().conv = lease.id; S().tag = lease.tag;
      if (!lease.isYuma) {
        S().pcBackup = `scripts/.replay-out/.brain-exam-${LABEL}-${S().tag}-pc-backup.json`;
        if (!floorFile()) process.env.REPLAY_FLOOR_FILE = `scripts/.replay-out/brain-exam-floor-${LABEL}-${S().tag}.json`;
      }
      console.log(`テストの会話: ${lease.name}（${S().conv}）${lease.lockFile ? `・鍵 ${lease.lockFile}` : ""}・線 ${floorFile()}`);
    }
    if (!floorFile()) throw new Error("REPLAY_FLOOR_FILE=scripts/.replay-out/brain-exam-floor-<label>.json を付けて起動する（YUMA の過去の記録を読まないため・supabase の読み込みより前に要る）");
    // 10/09: 同じ時間に他の担当も試験を回す → 記録の route と線のファイルを label ごとに分ける（同じ線のファイルを2つの実行で使うと、片方の片付けが線を消して YUMA の過去が混ざる）
    lockFloor();
  }
  if (CASSETTE_MODE !== "off") process.env.LLM_CASSETTE = CASSETTE_MODE; // 共通の入口が一番外に録音・再生の包みを入れる
  // 2026-10-21 録音の鍵に入れるスイッチの指紋は始めに出した物（途中で試験が足す環境変数を混ぜない）。前（main）の子は "-"＝既定
  if (!process.env.LLM_CASSETTE_ENV_FP?.trim()) process.env.LLM_CASSETTE_ENV_FP = ENV_FP.hash || "-";
  h = await setupLlmTest(`brain-exam-${LABEL}`.slice(0, 60));
  // 2026-12-27 作業員W2（#1835・統括役 08:5x）: 止めた呼び出しをレーンの今の問題ごとに数える＝<label>.blocked.json（止めた 0 回でも書く・続きの回は前の分に足す・全部の記録の物差しが止まった段に頼る物差しだけ数えから外す）
  if (LABEL) (await import("./lib/exam-blocked-record")).installBlockedRecord({ file: `${RESULTS_DIR}/${LABEL}.blocked.json`, label: LABEL, problemOf: () => S().currentProblemId, continuing: existsSync(OUT) && !!readFileSync(OUT, "utf8").trim() });
  (await import("./lib/exam-step-times")).installStepTimes(); // 2026-12-03 作業員A（EXAM_STEP_TIMES=on の時だけ）: 段の印に経過秒・60秒ごとに会話ごとの最後の印と待っている物（a-acksearch-1202-p2 の止まる await を探す）
  await installRawBrainCapture(); // ← brain-core を読む前に（SDK は読んだ時の fetch を握る）
  if (LANES.length) await installLaneFetch();
  // 2026-11-05 作業員8: 本番 DB の学習で育つ材料（返信例・ナレッジ・決まり・統計・RAG）は、その日（JST 4:00 区切り）に最初に読んだ答えを使う＝夜の基準と昼の依頼が同じ材料を見る。
  //   会話ごとの問い合わせ（YUMA・テスト用の会話・その条件の行の id を含む物）は控えない。止める: EXAM_DB_SNAPSHOT=off
  if (dbSnapshotOn()) {
    const ex = [YUMA_CONV_ID_FOR_SNAPSHOT, ...NO_LINE_TEST_CONVERSATIONS.flatMap((c) => [c.id, c.propertyCustomerId])];
    dbSnap = installDbSnapshot({ dir: join(examCacheRoot(), "db-snapshot"), excludeIds: () => [...ex, S().yumaPc].filter(Boolean), keyHint: () => S().currentProblemId || null, problemTurn: () => S().currentProblemTurn ?? null });
    console.log(`  本番 DB の育つ材料: その日の写しを使う（${join(examCacheRoot(), "db-snapshot")}・EXAM_DB_SNAPSHOT=off で止める）`);
    // 2026-12-27 W2（#1698）: 続きの回は前の欠けを足して書く（今までは最後の回の分で上書き＝前の回の欠けが消え、--report が欠けた問題を比べていた）
    try { if (LABEL && existsSync(OUT) && readFileSync(OUT, "utf8").trim()) matMissPrev = JSON.parse(readFileSync(`${RESULTS_DIR}/${LABEL}.matmiss.json`, "utf8")); } catch { matMissPrev = null; }
  }
  const { setCassetteTag, setCassettePins, pinsFromRows, hasPinsFor, cassetteCallsOf, inputDiffOf, flushCassette } = await import("./lib/llm-cassette");
  // 2026-10-21 ①入力の差: 前（main）の行の呼び出しの控えを入れる（前の子＝main 自身・録音を止めた回・off の時は入れない）
  let pinsOn = false;
  const inputPlan: Record<string, { same: boolean; firstChanged: string | null; pinned: number; calls: number; why?: string }> = {};
  // 2026-11-06 作業員1（(c)）: 下見で入力が違った問題（残りの回は下見しない）・省いた回の数
  const planDiffered = new Set<string>(); let planSkippedReps = 0;
  if (INPUT_DIFF !== "off" && CASSETTE_MODE !== "off" && process.env.BRAIN_EXAM_BASELINE_CHILD !== "1" && BASELINE && BASELINE !== "main") {
    const pins = pinsFromRows(readResults(BASELINE));
    const n = Object.keys(pins).length;
    if (n) { setCassettePins(pins, { only: INPUT_DIFF === "plan" }); pinsOn = true; }
    console.log(`入力の差（--input-diff=${INPUT_DIFF}）: 前（${BASELINE}）の呼び出しの控え ${n}問×回${n ? "＝main と同じ要求は main の答えを使う（呼ばない）" : "（控えの無い古い取り置き＝今まで通り）"}`);
  }
  // 2026-10-21 連携②: 前（main）の子は、親が渡した「前の main の版」の控えを入れる＝要求が前の main と同じ段は前の答え（呼ばない）。変わった問題・段だけ本当に解く
  if (process.env.BRAIN_EXAM_BASELINE_CHILD === "1" && process.env.BRAIN_EXAM_MAIN_PINS_FILE && CASSETTE_MODE !== "off") {
    try {
      const pins = JSON.parse(readFileSync(process.env.BRAIN_EXAM_MAIN_PINS_FILE, "utf8")) as Record<string, CallRef[]>;
      const n = Object.keys(pins).length;
      // 2026-10-22 差分だけの取り置き: 親が下見（EXAM_INPUT_DIFF=plan）で呼ぶ時は控えだけ使う（違う要求は呼ばずに止める＝AI を呼ばない）
      if (n) { setCassettePins(pins, { only: INPUT_DIFF === "plan" }); pinsOn = true; }
      console.log(`入力の差（main の作り直し${INPUT_DIFF === "plan" ? "・下見＝呼ばない" : ""}）:前の main の版の控え ${n}問×回＝要求が同じ段は前の main の答えを使う（呼ばない）`);
    } catch (e) { console.warn(`前の main の控えが読めない（全部解く）: ${String(e).slice(0, 120)}`); }
  }
  if (INPUT_DIFF === "plan" && !pinsOn) { console.log("--input-diff=plan: main の控えが無い → 下見なし"); writeFileSync(`${RESULTS_DIR}/${LABEL}.inputdiff.json`, JSON.stringify({ at: new Date().toISOString(), base: BASELINE, pins: 0, items: {} }, null, 1)); return; }
  // 2026-10-17: DEEPSEEK_MODEL で既定と違うモデルにした時は名前に入れる（揺れの記録・比べを既定のモデルと混ぜない）
  const dsModel = (process.env.DEEPSEEK_MODEL ?? "").trim();
  const model = h.run === "final-claude" ? "claude（本番のブレイン）" : dsModel && dsModel !== (await import("../app/lib/llm-alt-provider")).DEEPSEEK_DEFAULT_MODEL ? `deepseek-all:${dsModel}` : "deepseek-all";
  const analyzeConversation = (await import("../app/lib/brain-core")).analyzeConversation;
  const { recordConductorDecision } = await import("../app/lib/conductor-decision"); // 2026-12-25 作業員W2（#1721）: 判断書を答案にも（下の planOf の前の1行）
  const { extractStrategy } = await import("../app/lib/brain-layers");
  const { runInDeepseekScope, setDeepseekScope } = await import("../app/lib/deepseek-scope");
  const { MSG_SEP } = await import("../app/lib/reply-context");
  // 2026-11-05 作業員1（点検表 13）: 手元の problems.json に同じ id が2つあると同じ問題を2回ずつ回していた（add-batch を2回・費用が倍）＝id で1つにする
  // 2026-11-12 作業員10（統括役）: 申込の門で外れた問題（scripts/brain-exam/gate-excluded.json・brain-exam-add --gate-check／--rebuild が書く）は選ばない
  const gateF = filterGateExcluded(pick(loadProblems().map(effectiveProblem)), readGateExcluded());
  if (gateF.dropped.length) console.warn(`⚠ 申込の門で外れた問題を外した: ${gateF.dropped.map((x) => `${x.id}（${x.reason}）`).join("・")}`);
  const problems0 = gateF.kept;
  const dupIds = [...new Set(problems0.map((x) => x.id).filter((id, i, a) => a.indexOf(id) !== i))];
  if (dupIds.length) console.warn(`⚠ 同じ id の問題が2つ以上ある（${dupIds.join(",")}）→ 後の物を1つだけ回す。手元の problems.json を作り直す: scripts/brain-exam-add.ts --rebuild`);
  const problems = await orderProblems([...new Map(problems0.map((x) => [x.id, x])).values()]);
  {
    const runsPlanned = problems.reduce((sum, x) => sum + (REPS_OF ? Math.max(1, Math.min(REPEAT, REPS_OF[x.id] ?? 1)) : REPEAT), 0);
    console.log(`回す前の確かめ: ${problems.length}問・合計 ${runsPlanned}回（ブレイン ${LAYER === "prod" ? 2 : 1}回／回）・見込み 約 $${(runsPlanned * 0.03).toFixed(2)}（DeepSeek・1回 $0.03 の目安）`);
  }
  // 2026-12-24 作業員W2（#1669 ②・積む前の関所）: 場面の文が審査の事情の網に当たる問題を $0 で数える（deepseek-all では Claude に行く呼び出しが止まる＝その回は比べに使えない）。
  //   測れる問題が 0、または 10問以上で半分に届かない時だけ流さない（scripts/lib/exam-net-gate.ts・EXAM_NET_GATE=off／shadow・EXAM_NET_GATE_FORCE=1・最後の Claude の回は止めない）
  //   2026-12-25 作業員W2（#1680）: OpenAI の余りで測れる見込みの問題（spareProblemsNow・関所は前（main）を作る前に1回＝main() の上）は測れる問題に数える
  const spareProblems = spareProblemsNow;
  {
    // 2026-12-25 作業員W2（#1669 ②）: 場面の文だけでなく条件の欄（伏せた後）と前の回の網の止まり（DB の文で止まった問題・exam-cache/exam-net-stops.json）も数える＝係の関所と同じ materialNetHits
    const { materialNetHits, decideNetGate, readNetStops, NET_STOPS_FILE } = await import("./lib/exam-net-gate");
    const ng = decideNetGate({ total: problems.length, hits: materialNetHits(problems, { history: readNetStops(join(examCacheRoot(), NET_STOPS_FILE)) }), finalClaude: h?.run === "final-claude", env: process.env, force: (process.env.EXAM_NET_GATE_FORCE ?? "").trim() === "1", spareProblems });
    if (ng.line) console.log(ng.line);
    if (ng.hold) { refuseRun(ng.line); return; }
  }
  const DRAFT = problems.some((p) => stageOf(p) === "draft");
  const POST = DRAFT ? (await import("../app/api/generate-reply/route")).POST : null;
  const callsPer = LAYER === "prod" ? 2 : 1;
  if (h.run === "final-claude" && problems.length * REPEAT * callsPer > 20 && !flag("allow-many-claude")) throw new Error(`最後の Claude は場面ごとに1〜2回（今 ${problems.length * REPEAT * callsPer} 回）。--per-type=1 か --only で絞る（全部回すなら --allow-many-claude・費用は1回 $0.04〜0.2）`);
  // 2026-11-04 レーンの時は会話ごとに数えて「会話:表」で並べる（1本の時は今まで通り表だけ）
  let gaps: Record<string, number> = {};
  if (!LANES.length) gaps = await floorGaps();
  else await forEachLane(async () => { for (const [t, n] of Object.entries(await floorGaps())) gaps[`${S().tag}:${t}`] = n; });
  if (Object.keys(gaps).length) console.warn(`⚠ 線の表に無い表に YUMA の行がある（ブレインが読むと混ざる）: ${JSON.stringify(gaps)}`);
  let head = ""; try { head = execSync("git rev-parse --short HEAD").toString().trim(); } catch { /* */ }
  // 2026-12-27 W2（#1624・統括役 12/27 12時台「git が無い・書き込めない時は、警告を1行出すだけ。止めるのは、採点と予想の行の --write の側だけ」）:
  //   流した時の HEAD は meta.json の head（thought-exam の脚の照らしが off と on で比べる）。読めない時も試験は続ける
  if (!head) console.warn("⚠ 流した時の HEAD を読めない（git）＝meta.json の head は空のまま試験は続ける（脚の照らしでは記録なしになる）");
  // 2026-10-21 同じ label の続きを違うスイッチで回さない（on の回の答えに off の回を足して混ぜていた）
  {
    const mf = `${RESULTS_DIR}/${LABEL}.meta.json`;
    let prevFp: { hash?: string; text?: string } | null = null;
    try { prevFp = (JSON.parse(readFileSync(mf, "utf8")) as { envFp?: { hash?: string; text?: string } }).envFp ?? { hash: "" }; } catch { prevFp = null; }
    if (prevFp && readResults(LABEL).length && (prevFp.hash ?? "") !== ENV_FP.hash) throw new Error(`label ${LABEL} は別のスイッチの指紋で回した結果がある（前 ${prevFp.hash || "既定"}${prevFp.text ? `＝${prevFp.text}` : ""} ／ 今 ${formatEnvFp(ENV_FP)}）。別の --label で回す`);
  }
  console.log(`スイッチの指紋: ${formatEnvFp(ENV_FP)}${prefMapSeedMode() ? `・${seedFpText()}` : ""}`); // 2026-12-09 作業員C: 地図の種の有無も隣に
  // 2026-11-24 作業員L（#670 の子）: 使い方の表の版（相手が openai の時だけ・答案と結果に必ず残す）
  // 2026-12-27 W2（#1624・統括役 12/27 12時台）: 書けない時も試験は止めない（警告を1行だけ・止めるのは採点と予想の行の --write の側）
  // 2026-12-29 W2（#2072）: 構成のスイッチも、段で読む名前（BRAIN_INPUT_KEY_STRICT 等）は KEY の形でも残す（指紋と同じ決め・exam-env-fp の fpStageNamesOf）
  const metaStageNames = fpStageNamesOf(process.env);
  try { writeFileSync(`${RESULTS_DIR}/${LABEL}.meta.json`, JSON.stringify({ ...(layer1SameAnswerOn() ? { layer1Same: true } : {}), ...(PROBLEMS_PICK.path ? { problemsFile: PROBLEMS_PICK.path } : {}), providerProfiles: examProfileVersions(process.env), ...(prefMapSeedMode() ? { prefMapSeed: "columns" } : {}), envFp: { hash: ENV_FP.hash, text: ENV_FP.text, pairs: Object.fromEntries(ENV_FP.pairs) }, conv: LANES.length ? LANES.map((l) => l.name).join(",") : (L0.lease?.name ?? "YUMA"), ...(LANES.length ? { concurrency: LANES.length } : {}), layer: LAYER, ledger: USE_LEDGER, draft: DRAFT, stage: STAGE, cassette: CASSETTE_MODE, exhaustedRule: EXHAUSTED_RULE, model, startedAt: new Date().toISOString(), head, floorGaps: Object.keys(gaps).length ? gaps : null, inject: process.env.BRAIN_EXAM_INJECT_FILE ?? null, basis: THINK || null,
    // 10/14 構成のスイッチ（試験の頃の環境変数・BRAIN_*/TWO_STAGE_*/SEARCH_*/TURN_* 等）。答案の比べで「どの構成か」を残す
    switches: Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(?:BRAIN_|TWO_STAGE_|SEARCH_|TURN_|NEXT_PUBLIC_SEARCH_|AIX_|CONFIRM_|REPEAT_|FINAL_CHECK_|PICKUP_|VIEWING_|EXHAUSTED_|ROOM_PHOTO_|CONTRACT_)/.test(k) && (!/KEY|SECRET|TOKEN/.test(k) || !!metaStageNames?.has(k))).sort()) }, null, 1)); } catch (e) { console.warn(`⚠ ${LABEL}.meta.json を書けない（${e instanceof Error ? e.message.slice(0, 80) : String(e)}）＝試験は続ける（流した時の HEAD は記録なし）`); }
  console.log(`問題 ${problems.length}・回 ${REPEAT}・${model}・層 ${LAYER}・台帳 ${USE_LEDGER ? "写す" : "写さない"}・下書き ${DRAFT ? `あり（--stage=${STAGE}・${problems.filter((p) => stageOf(p) === "draft").length}問）` : `なし（--stage=${STAGE}）`}・録音 ${CASSETTE_MODE}・判定 ${NO_JUDGE ? "なし" : "DeepSeek"}`);
  // 2026-10-15 ④ 揺れの記録と、揺れる問題だけ繰り返す決め方（--repeat-flaky）
  const B0 = await import("./lib/brain-exam-baseline");
  const codeKey = currentCodeKey() ?? `run:${LABEL}:${process.pid}`;
  const verdictOf = new Map<string, FlakeVerdict>();
  const flakeOf = (p: ExamProblem): FlakeVerdict => {
    let v = verdictOf.get(p.id);
    if (!v) { v = flakeVerdict(readObs(p.id), { problemHash: B0.problemHash(p), model }); verdictOf.set(p.id, v); }
    return v;
  };
  const doneSigs = new Map<string, string[]>();
  // 2026-11-11 作業員8: 過半数の印（exam-flake.majoritySigOfRow）。過半数が決まった問題の残りの回を呼ばない（--repeat-flaky／--reps-file の時だけ＝取り置きは回が揃わなくても使える形）
  const doneMaj = new Map<string, string[]>();
  const donePP = new Map<string, PassPath[]>(); // 2026-11-21 作業員H: 回ごとの合格と道（最初の2回が前と同じなら3回目から回さない）
  for (const r of readResults(LABEL).filter((r) => !r.error).sort((a, b) => a.rep - b.rep)) { donePP.set(r.id, [...(donePP.get(r.id) ?? []), passPathOf(r as never)]); doneSigs.set(r.id, [...(doneSigs.get(r.id) ?? []), sigOfRow(r)]); doneMaj.set(r.id, [...(doneMaj.get(r.id) ?? []), majoritySigOfRow(r)]); }
  const skippedReps = { n: 0, byVerdict: { stable: 0, unknown: 0, flaky: 0 } as Record<string, number>, settled: 0, noRegression: 0, sameAsBase: 0 };
  // 2026-11-21 作業員H: 前（main）が合格も道も過半数で✕の問題は、今を重ねて回しても悪化にならない＝2回目以降を回さない（exam-flake.noRegressionPossible・EXAM_SKIP_NO_REGRESSION=off で止める）
  const baseRowsById = new Map<string, ResultRow[]>();
  if ((skipNoRegressionOn() || repsOnlyIfDifferOn() || repsOneIfSameOn()) && !IS_BASELINE_CHILD && BASELINE && BASELINE !== "main") for (const r of readResults(BASELINE)) baseRowsById.set(r.id, [...(baseRowsById.get(r.id) ?? []), r]);
  const noRegCache = new Map<string, boolean>();
  const noRegressionFor = (id: string) => { let v = noRegCache.get(id); if (v === undefined) { v = noRegressionPossible((baseRowsById.get(id) ?? []) as never); noRegCache.set(id, v); } return v; };
  const EARLY_STOP = majorityEarlyStopOn() && (REPEAT_FLAKY || !!REPS_OF) && REPEAT > 1;
  if (REPEAT_FLAKY && REPEAT > 1) {
    const c = { flaky: 0, stable: 0, unknown: 0 } as Record<string, number>;
    for (const p of problems) c[flakeOf(p).verdict]++;
    console.log(`揺れる問題だけ繰り返す（--repeat-flaky・最大 ${REPEAT}回）: 揺れる ${c.flaky}問（${REPEAT}回）・安定 ${c.stable}問（1回・いつもと違えば足す）・分からない ${c.unknown}問（2回・割れたら足す）`);
    for (const p of problems.filter((x) => flakeOf(x).verdict === "flaky")) console.log(`  揺れる ${p.id}: ${flakeOf(p).why}`);
  }
  // 2026-11-04 レーンの時は会話（レーン）ごとに条件の行の id・前回の控えの戻し・台帳の控えの片付け（1本の時は L0 で今まで通り）
  await forEachLane(async () => {
    S().yumaPc = await yumaPcId();
    if (existsSync(S().pcBackup) && readFileSync(S().pcBackup, "utf8").trim()) {
      const bk = JSON.parse(readFileSync(S().pcBackup, "utf8")) as { id: string; row: Record<string, unknown> };
      const r = await sb.from("property_customers").update(bk.row).eq("id", bk.id);
      if (r.error) throw new Error(`前回の控えから YUMA の条件の行を戻せない: ${r.error.message}`);
      writeFileSync(S().pcBackup, ""); console.warn("=== 前回の控えから YUMA の条件の行を戻した ===");
    }
    if (existsSync(S().ledgerOwnFile)) { S().ownLedger = JSON.parse(readFileSync(S().ledgerOwnFile, "utf8") || "{}"); await deleteOwnLedger(); }
    // 2026-11-05 F1: 借りたテスト用の会話に残った前の回の台帳を全部消す（YUMA は除く）
    const pg = await purgeLeasedLedger(); const pgN = Object.values(pg).reduce((a, b) => a + b, 0);
    if (pgN) console.warn(`=== 借りた会話 ${S().conv.slice(0, 8)} に残っていた台帳 ${pgN}行を消した（${JSON.stringify(pg)}）===`);
    // 2026-11-05 作業員8: 通も同じ（上限で止めた回の通が YUMA6・7 に 29・13通残り、次の回が「他の問題の発言」で1問を3回ずつ回し直していた＝費用3倍）。
    //   走り始め（まだ自分の通は無い）だけ、借りたテスト用の会話の通を全部消す（YUMA は共有なので当てない）。止める: EXAM_PURGE_LEASED_MSGS=off
    if (isNoLineTestConversation(S().conv) && process.env.EXAM_PURGE_LEASED_MSGS !== "off" && !S().own.length) {
      const r = await sb.from("messages").delete().eq("conversation_id", S().conv).select("id");
      if (r.error) throw new Error(`借りた会話の残りの通を消せない: ${r.error.message}`);
      if ((r.data ?? []).length) console.warn(`=== 借りた会話 ${S().conv.slice(0, 8)} に残っていた通 ${(r.data ?? []).length}通を消した ===`);
    }
  });
  if (!existsSync(OUT)) writeFileSync(OUT, "");
  const done = new Set(readResults(LABEL).filter((r) => !r.error).map((r) => `${r.id}#${r.rep}`));
  const savedClock = process.env.TEST_CLOCK_JST_HOUR;
  // 2026-11-04 レーンの時はブレインの間だけ線の囲い（inFloorScope）に入れる＝ブレインの読む DB にレーンの線を当てる（1本の時は何もしない）
  const runBrain = (o: Parameters<typeof analyzeConversation>[5], pcOn: boolean) => inFloorScope(() => runInDeepseekScope(async () => {
    setDeepseekScope({ conversationId: S().conv, mark: { kind: "all" } });
    return analyzeConversation(S().conv, true, STAGE_FROM_PROBLEM === "off" ? "proposing" : (S().curConvStatus ?? "proposing"), pcOn ? S().yumaPc : null, "brain", o);
  }) as unknown as Promise<Record<string, unknown> | null>);
  // 10/09（q060 の条件の行の混ざり）: 写した後でも、ブレインを回す間に他の担当が YUMA の条件の行を書き換えることがある。
  //   回す直前に読み直して違えば写し直す（ensurePc）・回した後にも読み直し（要約の書き戻しの列は除く）、違えばその問題を回し直す（最大2回）
  const PC_SELF_WRITE = new Set(["ai_summary", "ai_summary_json", "ai_summary_at", "personality_profile"]);
  const pcDiff = async () => (await verifyPc(S().yumaPc, pcPatchOf(S().curPc))).filter((k) => !PC_SELF_WRITE.has(k));
  const ensurePc = async () => { let d = await pcDiff(); for (let k = 0; k < 2 && d.length; k++) { await writePc(S().yumaPc, S().curPc); /* 他の担当を待たない（互いに控えを持ったまま待つと詰まる） */ await new Promise((r) => setTimeout(r, 800)); d = await pcDiff(); } return d; };
  // 10/09（本質の担当の調べ: 同時に回した試験で他の問題の発言が混ざった）: 線より後の会話の行が自分の行だけかを数える
  const foreignMsgs = async (): Promise<number> => {
    if (!S().curFloor) return 0;
    const { data } = await sb.from("messages").select("id").eq("conversation_id", S().conv).gte("created_at", S().curFloor).limit(500);
    const mine = new Set(S().own);
    return ((data ?? []) as Array<{ id: string }>).filter((m) => !mine.has(m.id)).length;
  };
  const runBrainChecked = async (o: Parameters<typeof analyzeConversation>[5], pcOn: boolean, row: ResultRow) => {
    const before = await ensurePc();
    const fb = await foreignMsgs();
    const out = await runBrain(o, pcOn);
    const fa = await foreignMsgs();
    if (fb || fa) { (row as ResultRow & { foreignMsgs?: number }).foreignMsgs = Math.max(fb, fa, (row as ResultRow & { foreignMsgs?: number }).foreignMsgs ?? 0); row.pcMismatch = [...new Set([...(row.pcMismatch ?? []), "他の問題の発言"])]; }
    // 回した後の違いはブレイン自身の条件の書き戻し（発言から条件を拾って property_customers に書く）が主＝混ざりとは数えず、印だけ残す。次の呼び出しの前に ensurePc が写し直す
    const after = await pcDiff();
    if (before.length) row.pcMismatch = [...new Set([...(row.pcMismatch ?? []), ...before])];
    if (after.length) (row as ResultRow & { pcWriteback?: string[] }).pcWriteback = [...new Set([...((row as ResultRow & { pcWriteback?: string[] }).pcWriteback ?? []), ...after])];
    return out;
  };
  const pcRetries = new Map<string, number>();
  // 2026-10-28 A（--reuse-fixture）: 前の回の写しを持ったまま（同じ問題の次の回で使い回す）。違う問題に移る時・ループの後に片付ける
  const examClock = await import("./lib/exam-clock");
  // 2026-11-05 作業員1（弱い所 id 298）: EXAM_REPLAY_ELAPSED=on の時は、元の番の「お客様の通 → 最初の送信」の分だけ時計を進めてブレインを回す（経過だけ・確かめの準備の有無は答えなので入れない）
  const REPLAY_ELAPSED = (process.env.EXAM_REPLAY_ELAPSED ?? "").trim().toLowerCase() === "on";
  const FROZEN_CLOCK = frozenClockOn();
  // 2026-11-30 作業員L（統括役の決め・q353 の追い）: 写しの使い回し（--reuse-fixture）と YUMA のレーンでも時計を元の番の時刻（7日の倍数だけ進めた今）に固定する（EXAM_FROZEN_CLOCK_ALL・12/27 から既定 on・=off で止まる・#1944）。
  //   旧は使い回す回と YUMA では固定せず回した時刻の今で数えた＝昼と夜で【時間情報】の約束の経過（遅れ気味／期限内）が変わり、q353 が昼 3/3・夜 0/3 に割れた
  const FROZEN_ALL = frozenClockAllOn();
  if (REUSE_FIXTURE || REPLAY_ELAPSED || FROZEN_CLOCK) examClock.installExamClock();
  if (FROZEN_CLOCK) console.log(`  時計: 問題ごとに元の番と同じ曜日・時刻の仮の今で回す（${FROZEN_ALL ? "写しの使い回し・YUMA のレーンも" : "借りたテスト用の会話で使い回さない回だけ＝使い回しと YUMA は回した時刻の今（EXAM_FROZEN_CLOCK_ALL=off）"}・EXAM_FROZEN_CLOCK=off で止める）`);
  const heldNow = (): HeldFixture | null => S().held;
  const releaseHeld = async () => {
    if (!S().held) return;
    S().held = null;
    writeFloor(null);
    if (S().own.length) { const del = await sb.from("messages").delete().in("id", S().own); if (del.error) console.error(`⛔ YUMA の自分の行を消せない: ${del.error.message}`); else writeCount.msgDel += S().own.length; S().own = []; }
    await deleteOwnLedger();
    await new Promise((r) => setTimeout(r, 2500));
    await restorePc().catch((e) => console.warn("restorePc:", String(e)));
  };
  // 2026-11-04 1問（全部の回）を回す。1本の時は前から順に呼ぶ（今と同じ順）・レーンの時は空いたレーンが次の問題を取る（同じ問題の回は同じレーンで順に）
  // 2026-11-06 作業員1（(c) 案1）: onlyReps＝この仕事で回す回（空いたレーンに分けた塊・null＝全部の回を順に＝今まで通り）
  const runProblem = async (p: ExamProblem, onlyReps: number[] | null = null): Promise<"stop" | void> => {
    const h = hNow(); // 閉じた関数の中では外の h（null になりうる）の絞り込みが効かない＝ここで1回確かめる
    let startedReps = false;
  for (let rep = 1; rep <= REPEAT; rep++) {
    if (onlyReps && !onlyReps.includes(rep)) continue;
    if (done.has(`${p.id}#${rep}`)) continue;
    // 2026-10-21 ①下見: main の控えの無い回は下見しない（本番の回で呼ぶ）
    if (INPUT_DIFF === "plan" && !hasPinsFor(p.id, rep)) { inputPlan[`${p.id}#${rep}`] = { same: false, firstChanged: null, pinned: 0, calls: 0, why: "main の控えなし" }; continue; }
    // 2026-11-06 作業員1（(c) 試験の速さ）: 下見で前の回の入力が違った問題は残りの回を下見しない（splitByPlan の結果は同じ＝changed・止める EXAM_PLAN_STOP_ON_DIFF=off）
    if (INPUT_DIFF === "plan" && planDiffered.has(p.id)) { inputPlan[`${p.id}#${rep}`] = { same: false, firstChanged: null, pinned: 0, calls: 0, why: "前の回で入力が違った（この問題は本当に回す）" }; planSkippedReps++; continue; }
    // 2026-11-04 main の子は問題の区切り（この問題をまだ1回も回していない時）だけで止める＝回が揃った問題だけ親が取り置ける
    if (stopAsked() && (!IS_BASELINE_CHILD || !startedReps)) { console.log(`⏹ 止める印（${STOP_FILE}）→ ここで止める（残りの問題は回さない）`); return "stop"; }
    // 2026-10-17 試験のブレインが決めた回数（--reps-file）。書いてあれば揺れの決め方より先
    if (REPS_OF) { if (rep > Math.max(1, REPS_OF[p.id] ?? 1)) { skippedReps.n++; skippedReps.byVerdict[flakeOf(p).verdict]++; continue; } }
    else if (REPEAT_FLAKY && REPEAT > 1 && !shouldRunRep(rep, flakeOf(p), doneSigs.get(p.id) ?? [], REPEAT)) { skippedReps.n++; skippedReps.byVerdict[flakeOf(p).verdict]++; continue; }
    // 2026-11-11 作業員8: 済んだ回で過半数が決まった（同じ過半数の印が回の数の半分より多い）→ 残りの回は過半数を変えられない＝呼ばない（止める EXAM_MAJORITY_EARLY_STOP=off）
    if (rep > 1 && skipNoRegressionOn() && baseRowsById.size && noRegressionFor(p.id)) { skippedReps.n++; skippedReps.noRegression++; continue; }
    // 2026-11-21 作業員H（KB c6bb716c に戻す）: 最初の2回がどちらも前の過半数と同じなら3回目から回さない（EXAM_REPS_ONLY_IF_DIFFER=off で止める）
    if (rep > 2 && repsOnlyIfDifferOn() && baseRowsById.size && firstTwoSameAsBase(donePP.get(p.id) ?? [], (baseRowsById.get(p.id) ?? []) as never)) { skippedReps.n++; skippedReps.sameAsBase++; continue; }
    // 2026-11-24 作業員L（竹内さん「試験の費用がもったいない」・統括役の a）: 前の回が全部そろっていて今の1回目が同じなら2回目から回さない（EXAM_REPS_ONE_IF_SAME=off で止める）
    if (rep > 1 && repsOneIfSameOn() && baseRowsById.size && firstSameAsUnanimousBase(donePP.get(p.id) ?? [], (baseRowsById.get(p.id) ?? []) as never)) { skippedReps.n++; skippedReps.sameAsBase++; continue; }
    if (EARLY_STOP && rep > 1 && majoritySettled(doneMaj.get(p.id) ?? [], REPS_OF ? Math.max(1, Math.min(REPEAT, REPS_OF[p.id] ?? 1)) : REPEAT)) { skippedReps.n++; skippedReps.settled++; continue; }
    // 2026-12-24 作業員W2（台帳 #1631）: 回の頭で DB の読みの区切り待ち（待った後に止める印があれば、ここで止める）
    if (DB_THROTTLE) {
      const w = await DB_THROTTLE.pace();
      if (w.waitedMs) {
        console.log(`${LANES.length ? `[${currentLane()?.name ?? "?"}] ` : ""}DB の読みの区切り待ち ${Math.round(w.waitedMs / 1000)}秒（手元の全部の直近5分 ${w.before}本 ≧ ${w.cap}本${w.capped ? "・最長で打ち切り" : ""}）→ ${p.id}#${rep}`);
        if (stopAsked() && (!IS_BASELINE_CHILD || !startedReps)) { console.log(`⏹ 止める印（${STOP_FILE}）→ ここで止める（区切り待ちの後・残りの問題は回さない）`); return "stop"; }
      }
    }
    const realBefore = nonJudgeReal(); startedReps = true;
    // 2026-12-27 統括役（W1 の見つけ）: 全体の数でなくこの問題の数の前後の差（並べて流すと別の問題の欠けが混ざっていた・keyedMissOf）
    const keyedBefore = keyedMissOf(dbSnap, p.id); // 2026-12-02 作業員L 2代目: この回の鍵が要る読みの欠け（材料の差の見分け）
    const row: ResultRow = { ...({ profiles: examProfileVersions(process.env) } as object), id: p.id, rep, type: p.type, tags: p.tags ?? [], label: LABEL, model, layer: LAYER, at: new Date().toISOString(), brain: null, path: { code: "", acceptHit: null, mustNotHit: null, ok: false }, asks: null, ng: null, score: { path: false, asks: null, ng: null, pass: false } };
    const acc = acceptOf(p), mn = p.mustNot ?? [];
    // 2026-11-05 作業員1（統括役の (c)・入力が同じ回の写しと片付けを軽くする前に、回ごとの段の時間を測る）: row.timing＝回の始めからの ms
    const T0 = performance.now(); const tm: Record<string, number> = {}; const mark = (k: string) => { tm[k] = Math.round(performance.now() - T0); }; // Date.now は試験の時計（exam-clock）で動かされる＝本物の経過は performance.now
    S().currentProblemId = p.id;
    // 2026-12-24 W2（EXAM_STAGE_FROM_PROBLEM・既定 off）: この問題でブレインに渡す段と出所を決め、答えの行にも残す（off は何もしない＝行も今と同じ）
    if (STAGE_FROM_PROBLEM !== "off") { const cs = problemConvStatus(p, WATCH_CONV_STATUS, { watchFirst: STAGE_FROM_PROBLEM === "watch" }); S().curConvStatus = cs.status; (row as ResultRow & { convStatus?: { status: string; src: string } }).convStatus = { status: cs.status, src: cs.src }; }
    S().currentProblemTurn = p.conv && p.at ? { conv: p.conv, at: p.at } : null; // 11/10 作業員4: 近い番の読みは元の会話を外し元の番より前だけ（答えの漏れ・leakSafeKeyedBody）
    setCassetteTag({ problem: p.id, rep: String(rep) });
    process.env.BRAIN_JUDGE_EXAMPLES_EXCLUDE_CONV = p.conv; // 10/13 判断の手本: 問題の元の会話の番は手本に入れない（答えが漏れない）
    process.env.EXAM_PROBLEM_ID = p.id; // 2026-12-28 作業員W1（#1759 ②・統括役 OK）: 今の問題の id（条件の地図の横のファイルを問題ごとに引く・レーンの中はレーンの env）
    // 2026-12-25 作業員W2（#1680 ③）: OpenAI の余りの送り先は問題ごと（名簿 EXAM_OPENAI_SPARE_PROBLEMS・main と全部 on で同じ）。名簿の問題の回だけ印を置く（レーンの中ならレーンの env）。
    //   最後の Claude の回は置かない（Claude で答える回）
    if (spareAssignMode(process.env)) { if (h.run !== "final-claude" && assignedSpareProblems(process.env).has(p.id)) process.env[SPARE_NOW_ENV] = spareNowValue(p.id, rep); else delete process.env[SPARE_NOW_ENV]; }
    S().curPc = p.pc;
    let fx: HeldFixture | null = null; // この回の写し（A の時に次の回へ持ち越す）
    try {
      const jd = (x: number) => Math.floor((x + 9 * 3600_000) / 86_400_000);
      // 2026-10-22 ② 曜日・週の言い方が無い問題はちょうど実行日へ（試験の時計と場面の日付を揃える＝q181 の「明日」のずれ）・ある問題は7日の倍数（brain-exam-dates.examShiftDays・EXAM_DATE_SHIFT=week で旧）
      const diffDays = jd(Date.now()) - jd(Date.parse(p.at));
      // 2026-11-05 作業員8: 時計の固定（借りたテスト用の会話だけ・YUMA は共有なので今まで通り・写しの使い回し --reuse-fixture も今まで通り）:
      //   仮の今＝元の番の時刻を7日の倍数だけ進めた今に一番近い過去の時刻（曜日・時刻が元の番と同じ・1週間は同じ値）。文の日付のずらしも同じ日数
      const noShift = !!(p as ExamProblem & { noDateShift?: boolean }).noDateShift;
      const frozen = FROZEN_CLOCK && (FROZEN_ALL || (!REUSE_FIXTURE && isNoLineTestConversation(S().conv))) ? (noShift ? { nowMs: Date.parse(p.at), shiftDays: 0 } : frozenSceneNow(Date.parse(p.at), examClock.realNow())) : null;
      const shiftDays = frozen ? frozen.shiftDays : examShiftDays({ diffDays, noDateShift: !!(p as ExamProblem & { noDateShift?: boolean }).noDateShift, mode: process.env.EXAM_DATE_SHIFT,
        texts: [...p.context.map((m) => m.t), p.customer, p.staffText ?? "", ...(p.asks ?? []).flatMap((a) => [a.q, a.point]), ...(p.ng ?? [])] }).days; // 旧: 曜日を変えない（scenario-date-shift.shiftDaysFor と同じ）。10/09: 月の家賃の計算の問題（q060）はずらすと月の言い方（11月分・12月分）と食い違う＝spec の noDateShift
      // 10/09: 日付のずらしを会話・お客様の日だけの言い方・正解（要点・言ってはいけない事）に同じく当てる。判定にはずらした問題（ps）を渡す
      const ps = shiftProblem(p, shiftDays);
      row.shiftDays = shiftDays; // 記録だけ（#2221・判定は変えない）
      const texts = ps.context.map((m) => m.t);
      h.assertSceneSafe(texts, p.id);
      // A: 同じ問題の前の回の写しがあれば使い回す（日のずらしが同じ時だけ）。違えば先に片付ける
      const h0 = heldNow(); // 持ち越しは閉じた関数と finally で書く＝型の絞り込みで null に見えないように読み直す
      const reuse: HeldFixture | null = REUSE_FIXTURE && h0 && h0.id === p.id && h0.shiftDays === shiftDays ? h0 : null;
      if (h0 && !reuse) await releaseHeld();
      S().held = null;
      if (reuse) writeCount.reused++;
      await waitOtherPcCopies();
      await h.waitUntilYumaQuiet(S().own, { maxWaitMin: 120, conversationId: S().conv });
      await waitOtherPcCopies();
      if (!reuse) await writePc(S().yumaPc, p.pc);
      else if ((await verifyPc(S().yumaPc, pcPatchOf(p.pc))).length) await writePc(S().yumaPc, p.pc); // 前の回のブレインの書き戻し（要約等）がある時だけ写し直す
      else writeCount.pcSkip++;
      await applyPrefMapSeed(S().yumaPc, p.pc ?? null, String(p.at ?? "")); // 2026-12-09 作業員C: 地図の種（旗 off は前の回の残りを外すだけ）
      // 2026-11-21 作業員H（統括役の OK・回が独立していなかった）: 借りた会話の brain_strategy（【前回の全体分析】）と conversation_direction は試験が戻しておらず、
      //   前の回（前の問題の別の会話のことも）のブレインが書いた値を次の回が読んでいた（録音の比べ: 同じ問題の回で要求の頭から 4〜8% の所が違い、
      //   後ろが毎回キャッシュに当たらない・q332 は回ごとに別の戦略の文）。問題の写しにこの2つの値は無い＝回の始めに空に戻し、どの回も同じ所から始める。
      //   止める EXAM_RESET_BRAIN_STATE=off（YUMA とテスト専用の会話だけ）
      if (process.env.EXAM_RESET_BRAIN_STATE !== "off" && (S().conv === YUMA || isTestOnlyConversation(S().conv))) {
        const rs = await sb.from("conversations").update({ brain_strategy: null, conversation_direction: null }).eq("id", S().conv);
        if (rs.error) console.warn(`  ⚠ 借りた会話の前の分析を戻せない（${rs.error.message}）`);
      }
      // 10/09 ③ 読み直して確かめる（前の実行の要約の書き戻しが遅れて来ると混ざる）
      await new Promise((r) => setTimeout(r, 800));
      let mism = await verifyPc(S().yumaPc, pcPatchOf(p.pc));
      if (mism.length) { await writePc(S().yumaPc, p.pc); await new Promise((r) => setTimeout(r, 800)); mism = await verifyPc(S().yumaPc, pcPatchOf(p.pc)); }
      if (mism.length) row.pcMismatch = mism;
      // 2026-11-05 作業員1（8959・q212）: 元の間隔（90秒〜5分）を使う（scripts/lib/exam-scene-times.ts・既定 on・EXAM_REAL_GAPS=off で旧の90秒おき）
      const sceneNow = frozen ? frozen.nowMs : Date.now();
      const times: string[] = reuse ? reuse.times : examRealGapsOn() ? gapSceneTimesByDay(ps.context.map((m) => m.ago), Date.parse(p.at), sceneNow + 2 * 60_000) /* 11/06 弱い所 353: 日の区切りを元の番に合わせる */
        : frozen ? h.sceneTimes(texts.length, { stepSec: 90 }).map((t) => new Date(Date.parse(t) - (Date.now() - sceneNow)).toISOString()) : h.sceneTimes(texts.length, { stepSec: 90 });
      // 時計の固定: ブレインの「今」を仮の今へ（場面の通との間は今まで通り＝最後の通の2分前）。元の番の経過（EXAM_REPLAY_ELAPSED）は下で上書きする
      if (frozen) examClock.setExamClockSigned(examClock.realNow() - frozen.nowMs);
      // A: 使い回す回は、1回目に写しを作った時からの経過だけ時計を戻す（通の時刻からの経過を毎回写し直した時と同じに・exam-clock）
      const setupAt = reuse ? reuse.setupAt : examClock.realNow();
      if (reuse && !frozen) examClock.setExamClockOffset(examClock.realNow() - reuse.setupAt); // 2026-11-30: 時計を固定した回は固定の今のまま（使い回しの戻しと重ねない）
      const delayMin = (p as { staffDelayMin?: number | null }).staffDelayMin;
      if (REPLAY_ELAPSED && typeof delayMin === "number" && times.length) {
        const target = Date.parse(times[times.length - 1]) + delayMin * 60_000;
        examClock.setExamClockSigned(examClock.realNow() - target);
        console.log(`  時計: 元の番の経過 ${delayMin}分 を見せる（${p.id}#${rep}）`);
      }
      // 2026-11-25 作業員A（台帳 #683・統括役の頼み「時計の漏れを止める」・試験の側だけ）: 仮の今は問題の初めに決めるが、ブレインを呼ぶまでに
      //   通の写し・台帳の写し・確かめ（DB への書き込み）で数十秒〜数分かかり、その長さが回ごとに違う＝「N分前」「時間情報」の時刻が回ごとに変わり、
      //   off（前の main の答え）の控えが当たらなかった（11/21〜 brain_full 1370組の主な出所が時計 216・時計を含む 876）。
      //   ブレインを呼ぶ直前に、時計を「仮の今＋3分」（最後の通は仮の今＋2分まで）に合わせ直す＝回ごと・off と on で同じ時刻を見る。
      //   時計の固定の回だけ（経過の再生 EXAM_REPLAY_ELAPSED・写しの使い回し --reuse-fixture は今まで通り）。止める: EXAM_CLOCK_ANCHOR=off
      const anchorBrainClock = () => { if (frozen && (!reuse || FROZEN_ALL) && !(REPLAY_ELAPSED && typeof delayMin === "number") && examClockAnchorOn()) examClock.setExamClockSigned(examClock.realNow() - (frozen.nowMs + CLOCK_ANCHOR_LAG_MS)); };
      // 連投の始まり（最後のお客様の通のまとまり）
      let burst = p.context.length; while (burst - 1 >= 0 && p.context[burst - 1].s === "customer") burst--;
      // 2026-10-16 引用返信（ExamMsg の lm/q/img）: 引用された通と引用した通を同じ新しい id でつなぐ（元の LINE の id は使わない）。
      //   こちらの画像の URL も写す＝台帳の sent_properties（image_url）と照らして「引用返信→スタッフが送った物件資料〈物件名〉」が本番と同じく出る
      const lmMap: Map<string, string> = reuse ? reuse.lmMap : new Map<string, string>();
      const newLm = (orig: string) => { let v = lmMap.get(orig); if (!v) { v = `${PREFIX}${randomUUID()}`; lmMap.set(orig, v); } return v; };
      const insertMsgs = async (from: number, to: number) => {
        if (to <= from) return;
        const ins = await sb.from("messages").insert(p.context.slice(from, to).map((m, k) => ({
          conversation_id: S().conv, sender: m.s, text: texts[from + k] || "[画像]", is_aix_generated: m.aix,
          line_message_id: m.lm ? newLm(m.lm) : `${PREFIX}${randomUUID()}`, created_at: times[from + k],
          ...(m.q ? { quoted_message_id: newLm(m.q) } : {}),
          ...(m.img && m.s === "staff" ? { image_url: m.img } : {}),
          // 2026-12-20 作業員W1（統括役の頼み）: お客様の画像の通の種類を載せる（初回の画像の分かれ widenFirstContactPickup 等が試験でも読める）。既定 off＝今までの入力のまま・EXAM_IMAGE_TYPE=on で載せる
          ...(m.it && m.s === "customer" && (process.env.EXAM_IMAGE_TYPE ?? "").trim().toLowerCase() === "on" ? { image_type: m.it } : {}),
        }))).select("id");
        if (ins.error) throw new Error(ins.error.message);
        S().own = [...S().own, ...((ins.data ?? []) as Array<{ id: string }>).map((r) => r.id)];
        writeCount.msgIns += (ins.data ?? []).length;
      };
      writeFloor(new Date(Date.parse(times[0]) - 1000).toISOString());
      // 2026-11-11 作業員3（A2）: 申込の意思の番は、本番の会話の【申込の情報】の状態を個人の値の無い1通で見せる（APPLY_INTENT_FORM_STATE=on の時だけ・scripts/lib/exam-apply-info.ts）
      if (!reuse && times.length && (process.env.APPLY_INTENT_FORM_STATE ?? "").trim().toLowerCase() !== "off") {
        // 動的 import: 前（main）を作る子は main の app/lib で動く＝apply-info-state の無い版でも落ちない（11/11 w3-afs-dig3 で前が作れなかった）
        const { examApplyInfoRow } = await import("./lib/exam-apply-info");
        const ai = await examApplyInfoRow(sb, { conv: p.conv, at: p.at, customer: p.customer }, times[0], S().conv, `${PREFIX}${randomUUID()}`).catch((e) => { console.warn(`  申込の情報の写しを作れない（${p.id}）: ${String(e)}`); return null; });
        if (ai) {
          const ins = await sb.from("messages").insert(ai.row).select("id");
          if (ins.error) throw new Error(ins.error.message);
          S().own = [...S().own, ...((ins.data ?? []) as Array<{ id: string }>).map((r) => r.id)]; writeCount.msgIns += (ins.data ?? []).length;
          console.log(`  申込の情報: ${ai.reading.state}（${ai.reading.via}・${p.id}#${rep}）を1通で見せる`);
        }
      }
      if (USE_LEDGER && !reuse) {
        // 2026-11-05 F1（問題ごとの歯止め）: 前の問題の片付けが落ちていたら、入れる前に消す
        const pg = await purgeLeasedLedger(); const pgN = Object.values(pg).reduce((a, b) => a + b, 0);
        if (pgN) (row as ResultRow & { ledgerLeftover?: Record<string, number> }).ledgerLeftover = pg;
      }
      if (USE_LEDGER) row.ledger = reuse ? reuse.ledger : await insertLedger(p, times, S().yumaPc, shiftDays);
      // 2026-11-05 F2: 入れた後に表ごとの数が写しと同じかを確かめ、違えばこの回は流さない（結果は error の行＝数えない）
      if (USE_LEDGER && !reuse) {
        const cv = await verifyLedgerCopy(p);
        if (cv && !cv.ok) throw new Error(`写しのずれ: ${cv.issues.map((x) => x.detail).join("／").slice(0, 300)}`);
      }
      mark("setup"); // 条件の行・台帳の写しまで（通は下の insertMsgs で入れる）
      process.env.TEST_CLOCK_JST_HOUR = String(p.hourJst);
      // 2026-11-03 月の言い方（〇月入居）はずらす前の時刻で読む（app/lib/business-clock.monthClockNowIso・作業員2の調べ・止める EXAM_MONTH_CLOCK=off）
      if (process.env.EXAM_MONTH_CLOCK !== "off") process.env.EXAM_MONTH_SHIFT_DAYS = String(shiftDays); else delete process.env.EXAM_MONTH_SHIFT_DAYS;
      if (S().conv === YUMA) h.assertYuma(S().conv, "brain"); else h.assertTestConversation(S().conv, "brain");
      const base = { autoSendEnabled: true, customerName: "YUMA" };
      let meta: Record<string, unknown> | null = null;
      // 2026-11-28 作業員L（#861）: 「こちらの通の後」の番は今回の発言が無い＝1層で流す（印の無い問題は今までと同じ条件・examProdLayerOk）
      const prodOk = examProdLayerOk(p, LAYER, burst);
      if (prodOk) {
        // ② 本番と同じ2層: その番の前までの会話で全体の分析（戦略の層）→ 今回の発言の層に戦略・前回の AIX・前回の判断を渡す
        if (!reuse) await insertMsgs(0, burst); // A: 前半の通は前の回の物を使う
        if (REUSE_FIXTURE) fx = { id: p.id, shiftDays, setupAt, times, lmMap, headIds: [...S().own], ledger: row.ledger };
        await new Promise((r) => setTimeout(r, 1300));
        S().rawBrainOutputs = [];
        // 2026-11-11 作業員8: 2回目以降の回で全体の分析（m0）を使い回す案（EXAM_REUSE_LAYER1）は試して外した＝m0 の呼び出しが
        //   条件の行に ai_summary を書き、今回の層はそれを【顧客プロファイル】として先頭に読む。m0 を呼ばない回はプロファイルが消え、材料が変わった（q164 で確かめた）
        anchorBrainClock();
        const m0 = await runBrainChecked({ ...base, prevPhase: null, prevAix: null, mode: "full", layer: "combined", strategy: null }, !!p.pc, row);
        const strategy = m0 ? extractStrategy(m0, "combined", 0, new Date().toISOString()) : null;
        await insertMsgs(burst, p.context.length);
        await new Promise((r) => setTimeout(r, 1300));
        for (let attempt = 0; attempt < 2 && !meta; attempt++) {
          S().rawBrainOutputs = [];
          anchorBrainClock();
          meta = await runBrainChecked({
            ...base, prevPhase: (m0?.checkpoint_stage as string | null) ?? null, prevAix: m0 && m0.reply_mode === "aix" ? (m0.action as string | null) ?? null : null,
            prevMeta: (m0 ?? undefined) as never, mode: strategy ? "incremental" : "full", layer: strategy ? "fresh" : "combined", strategy,
          }, !!p.pc, row);
        }
        row.trace = { ...(row.trace ?? {}), strategy: strategy ? "あり" : "なし（全体の分析が読めない）" };
      } else {
        if (!reuse) await insertMsgs(0, p.context.length); // A: 通は全部前の回の物を使う
        if (REUSE_FIXTURE) fx = { id: p.id, shiftDays, setupAt, times, lmMap, headIds: [...S().own], ledger: row.ledger };
        await new Promise((r) => setTimeout(r, 1300));
        for (let attempt = 0; attempt < 2 && !meta; attempt++) {
          S().rawBrainOutputs = [];
          anchorBrainClock();
          meta = await runBrainChecked({ ...base, prevPhase: null, prevAix: null, mode: "full", layer: "combined", strategy: null }, !!p.pc, row);
        }
        if (LAYER === "prod") row.trace = { strategy: "なし（初回・前の会話が無い）" };
      }
      mark("brain"); // 通の写し＋ブレイン（2層なら両方）＋その間の決まった待ち
      // 2026-12-29 作業員W2（台帳 #2036 ②・統括役 12/28「② 回の記録に、問題ごとに写した通の数と、ブレインに渡った id を出す」）: 回ごとに1行（文なし・数と id の頭と時刻だけ・
      //   scripts/lib/exam-copy-line）。null の回だけ app が見ている線も並べ、同じ会話で書いた線と違えば（ずれ）＝null の見張り（exam-null-watch）が写す側／読む側／線のずれに分ける
      console.log(`${LANES.length ? `[${currentLane()?.name ?? "?"}] ` : ""}${examCopyLine({ id: p.id, rep, copied: S().own.length, head: prodOk ? burst : p.context.length, tail: prodOk ? p.context.length - burst : 0,
        reusedHead: !!reuse, conv: S().conv, floor: S().curFloor, app: meta ? undefined : await appFloorNow() }).trimStart()}`);
      if (!meta) throw new Error("ブレインが null");
      // 2026-12-25 作業員W2（#1721）: 本番は保存の道で足す判断書を、試験は analyzeConversation の meta に同じ純関数で足す（記録だけ・合否と採点は変えない・
      //   お客様の文は渡さない＝合図と押さえたいは空・候補と選びは文を読まないので本番と同じ）。止める: CONDUCTOR_DECISION_RECORD=off
      recordConductorDecision(meta as unknown as Record<string, unknown>, {});
      row.brain = planOf(meta);
      if (S().seedN && row.brain) { const b = row.brain as Record<string, unknown>; b.material_marks = { ...((b.material_marks as Record<string, number> | null) ?? {}), pref_map_seed: S().seedN! }; } // 2026-12-09 作業員C: 地図の種を入れた番の印
      // 2026-11-21 作業員H（当たる問題だけ積む・2段目の記録の口）: 連携の地図の行のうち、この回の meta で材料が埋まった行の id（LLM なし）
      row.filled = filledRowsOf(meta);
      row.trace = { ...(row.trace ?? {}), zc: (meta.llm_raw as { zc?: unknown } | undefined)?.zc ?? null, ...Object.fromEntries(TRACE_KEYS.filter((k) => meta![k] !== undefined && meta![k] !== null).map((k) => [k, meta![k]])) };
      const rawOut = S().rawBrainOutputs[S().rawBrainOutputs.length - 1];
      row.raw = rawPlanOf(rawOut);
      const code = brainPathCode(meta as BrainExamOutput);
      const pv = judgePath(code, acc, mn);
      row.pathStrict = judgePath(code, acceptStrictOf(p), mn, { strict: true }).ok;
      row.path = { code: code.label, acceptHit: pv.acceptHit, mustNotHit: pv.mustNotHit, ok: pv.ok };
      // 本質の道: LLM が AIX を選んでいれば決まった計算、それ以外は判定の分類
      const rawAction = String(row.raw?.aix ?? "").trim() || String(row.raw?.action ?? "").trim();
      const rawIsAix = AIX_KEYS.has(rawAction);
      const needRaw = !!row.raw && !rawIsAix;
      // 2026-10-17 --judge=lazy: 道が外れていれば合格は決まりで✕。本質の道も決まりで出る（AIX か最初の答えが無い）なら判定を呼ばない
      const skipLazy = (JUDGE_LAZY && !pv.ok && !needRaw && !NO_JUDGE) || (JUDGE_LAZY_SAFE && lazySafeSkip({ pathOk: pv.ok, needRawPath: needRaw, noJudge: NO_JUDGE, base: baseRepOf(p.id) }));
      if (skipLazy) { judgeSkip.lazy++; (row as ResultRow & { judgeSkipped?: string }).judgeSkipped = "lazy"; }
      // ⑤ 決まりで全部決まる時は判定の AI を呼ばない（決まりは答案だけで決まる＝main の取り置きも同じ決まりで採点する）
      const rj = JUDGE_LAZY && JUDGE_RULES && !NO_JUDGE && !skipLazy ? ruleJudge({ asks: ps.asks ?? [], ngN: (ps.ng ?? []).length, pathLabel: code.label, pathOk: pv.ok, needRawPath: needRaw }) : null;
      if (rj) { judgeSkip.rules++; (row as ResultRow & { judgeSkipped?: string }).judgeSkipped = "rules"; }
      const jg: JudgeOut | null = NO_JUDGE || skipLazy ? null : rj ? { asks: rj.asks, route: rj.route, ng: rj.ng, asksWhy: rj.asks.map(() => rj.why), ngWhy: rj.ng.map(() => rj.why), rawPath: null } : await judge(ps, meta, row.raw ?? null, needRaw);
      // 2026-11-11 作業員8（統括役の③）: 前（--baseline）で合格の問題が、この回は道が合うのに依頼・言ってはいけない事の判定で✕＝悪化に見える回だけ、
      //   判定を足して3回の過半数で確かめ直す（判定役の揺れ 約1割で悪化と出さない）。直す向きは✕→○だけ（exam-flake.confirmJudgeMerge）。止める EXAM_CONFIRM_WORSE=off
      if (jg && !rj && pv.ok && JUDGE_REPEAT < 3 && BASELINE && process.env.EXAM_CONFIRM_WORSE !== "off"
        && !(jg.asks.every(Boolean) && !jg.ng.some(Boolean)) && basePassOf(p.id)) {
        const votes: JudgeVote[] = [{ asks: jg.asks, route: jg.route, ng: jg.ng }];
        for (let k = 1; k <= 2; k++) {
          if (judgeMajoritySettled(votes.map((v) => ({ ...v, rawPath: null })), 3)) break;
          const o = await judgeOnce(ps, meta, row.raw ?? null, false, { rep: 100 + k });
          if (o) votes.push({ asks: o.asks, route: o.route, ng: o.ng });
        }
        const { merged, changed } = confirmJudgeMerge(votes[0], votes);
        confirmWorse.problems++; confirmWorse.calls += votes.length - 1; if (changed) confirmWorse.flipped++;
        const note = `（悪化の確かめ: 判定 ${votes.length}回の過半数${changed ? "で○に直した" : "でも✕"}）`;
        jg.asks = merged.asks; jg.route = merged.route; jg.ng = merged.ng;
        jg.asksWhy = jg.asksWhy.map((w) => `${w}${note}`);
        (row as ResultRow & { confirmWorse?: { votes: number; changed: number } }).confirmWorse = { votes: votes.length, changed };
      }
      if (jg) {
        row.asks = (p.asks ?? []).map((a, i) => ({ q: a.q, covered: jg.asks[i], why: jg.asksWhy[i], route: jg.route[i] }));
        row.ng = (p.ng ?? []).map((x, i) => ({ text: x, violated: jg.ng[i], why: jg.ngWhy[i] }));
      }
      const essCode = rawIsAix ? brainPathCode({ reply_mode: "aix", action: rawAction, check_pattern: (row.raw?.check_pattern as string | null) ?? null }) : jg?.rawPath ? codeFromString(jg.rawPath) : null;
      // 2026-11-06 統括役: 物件の AIX＋該当の route が promise＋送れる候補0件 は本質を「2段:pickup」と数える（scripts/lib/exam-essence.ts）
      const essOv = essCode && essCode.label.startsWith("AIX:") ? essenceOverride(row.raw ?? null, (meta.pickup_ready as boolean | null | undefined) ?? null) : null;
      const essFinal = essOv ? codeFromString(essOv) : essCode;
      if (essFinal) { const ev = judgePath(essFinal, acc, mn); row.essence = { code: essFinal.label, acceptHit: ev.acceptHit, mustNotHit: ev.mustNotHit, ok: ev.ok }; }
      { const tj = textJudgeForScore(ps.id, TEXT_FROM_EMP, jg ? jg.asks : null, jg ? jg.ng : null); row.score = problemScore(pv, tj.asks, tj.ng, { primaryIdx: primaryAskIndex(ps.asks) }); } // 2026-12-02 作業員C: textFrom:employee は文の判定を合否に使わない
      // ④ 下書き（返信・2段が正解の問題だけ・ブレインの答案を固定して generate-reply を1回）
      // 10/09 --draft-first-only: 下書き（④）は1回目だけ（過半数の回の費用を抑える）
      if (POST && stageOf(p) === "draft" && (AFTER_AIX_DRAFT || acc.some((a) => !a.startsWith("AIX"))) && (rep === 1 || !flag("draft-first-only"))) {
        if (meta.reply_mode === "aix" && !AFTER_AIX_DRAFT) row.draft = { text: null, skipped: "ブレインが AIX", code: code.label, ok: false, asks: null, ng: null, pass: false };
        // 2026-11-28 作業員L（#861）: 「こちらの通の後」の番はお客様の今の発言が無い＝下書きの口（generate-reply）に渡す今の発言が無いので下書きは作らない（印の無い問題は通らない）
        else if (p.afterOurs) row.draft = { text: null, skipped: "こちらの通の後（お客様の今の発言が無い）", code: code.label, ok: false, asks: null, ng: null, pass: false };
        else {
          const customer = p.context.slice(burst).map((_, k) => texts[burst + k]);
          const staffEngaged = p.context.some((m) => m.s === "staff" && m.t.trim() && m.t.trim() !== "[画像]");
          // 305: 竹内さんの送った AIX の通（staffText の【AIX】）を会話の後ろに足し、hint の時は自動の下書きの指定を渡す
          const afterAixSegs = AFTER_AIX_DRAFT ? String(p.staffText ?? "").split(/\n―\n/).filter((x) => x.startsWith("【AIX】")).map((x) => x.replace(/^【AIX】/, "")) : [];
          const afterAixKey = AFTER_AIX_DRAFT ? String((meta as { aix?: unknown }).aix ?? acc.find((a) => a.startsWith("AIX:"))?.slice(4) ?? "").split(/[|/]/)[0] || null : null;
          const afterAixAsks = ((meta as { turn_contract?: { asks?: PlanAsk[] } }).turn_contract?.asks ?? []) as PlanAsk[];
          const afterAixHint = AFTER_AIX_DRAFT === "hint" ? (() => { const plan = planFromMeta(meta as never, null) ?? planMessages({ asks: afterAixAsks, finalAix: afterAixKey }); return afterAixDraftHint(afterAixReplyBrief(plan, afterAixKey, afterAixAsks), afterAixKey); })() : "";
          if (AFTER_AIX_DRAFT) row.afterAix = { mode: AFTER_AIX_DRAFT, sentAix: afterAixKey, hint: afterAixHint, aixMsgs: afterAixSegs.length };
          const lastAt = times.length ? Date.parse(times[times.length - 1]) : Date.now();
          const wmKey = `${p.id}#${rep}#${Math.random().toString(36).slice(2, 8)}`; // 2026-11-29 作業員L（#884）: 書き手の側の印の箱の名前（プロンプトには入らない）
          const afterAixRecent = afterAixSegs.map((t, k) => ({ sender: "staff", text: t, createdAt: new Date(lastAt + (k + 1) * 60_000).toISOString(), isAix: true }));
          const body = {
            message: customer.join(MSG_SEP), customerMessages: customer, state: staffEngaged ? "proposing" : "first_reply", conversationId: S().conv, customerName: "YUMA",
            hasViewed: false, activeTaskTypes: [], hasStaffReplied: staffEngaged,
            recentMessages: [...p.context.slice(-25).map((m, k, arr) => ({ sender: m.s, text: texts[p.context.length - arr.length + k], createdAt: times[times.length - arr.length + k], isAix: !!m.aix })), ...afterAixRecent],
            ...(afterAixHint ? { replyHint: afterAixHint } : {}),
            ...(replyHintFor(p.id) ? { replyHint: replyHintFor(p.id) } : {}), // 2026-12-10 作業員C: --reply-hint-file（✨ の固定のヒント）
            brainMetaDirect: { meta, customerName: "YUMA", conversationDirection: (meta.conversation_direction as Record<string, unknown> | undefined) ?? null, brainAnalyzedAt: new Date().toISOString() },
            shadowNoWrite: true, testSceneMaterials: "on", testExcludeReplyText: p.staffText ?? "", examWriterMarksKey: wmKey,
            // 2026-10-15 監査の残り #7: --auto-hint で本番の bg-async と同じ自動の手がかり（replyHint＋replyHintAuto）を渡す（REPLY_HINT_BRAIN=off で旧の上書き）
            ...(flag("auto-hint") ? (() => {
              const lastStaff = [...p.context].reverse().find((m) => m.s === "staff" && !m.aix)?.t ?? "";
              const h = autoReplyHintOf(customer.join("\n"), { firstReply: !staffEngaged, lastStaffText: lastStaff });
              return h.hint ? { replyHint: h.hint, replyHintAuto: true } : {};
            })() : {}),
          };
          let text: string | null = null, skipped: string | undefined;
          let writerMarks: Record<string, number> | null = null;
          try {
            // 2026-11-04 レーンの時は本文を読み切るまで線の囲いの中（流れの続きで読む DB にもレーンの線を当てる）
            // 2026-11-30 作業員A（#152・統括役の決め）: 下書きの1回を約束の統一の読みの器で包み、書き手の側で読んだ数を答案に残す（row.writerMarks・記録だけ）
            const prm = await import("../app/lib/writer-mark-server"); // 2026-12-01: 書き手の印の全部
            const got = await prm.withWriterMarks(() => inFloorScope(async (): Promise<{ text: string | null; skipped?: string }> => {
              const res = await POST(new Request("http://localhost/api/generate-reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as never) as Response;
              const ct = res.headers.get("content-type") ?? "";
              if (ct.includes("application/json")) { const j = await res.json().catch(() => ({})) as Record<string, unknown>; return { text: null, skipped: String(j.reason ?? j.error ?? res.status) }; }
              const out = { text: parseStream(await res.text()) };
              const wm = prm.writerMarksNow(); if (wm) row.writerMarks = { ...(row.writerMarks ?? {}), ...wm };
              return out;
            }));
            text = got.text; if (got.skipped !== undefined) skipped = got.skipped;
            writerMarks = (await import("../app/lib/exam-writer-marks")).takeExamWriterMarks(wmKey);
          } catch (e) { skipped = `失敗: ${e instanceof Error ? e.message : String(e)}`.slice(0, 120); }
          // 2026-10-29: 下書きが「生成に失敗」の時（試験の歯止め＝審査の事情・申込以降で Claude が要るのに deepseek-all で止めた 等）は、
          //   下書きの外れに数えない（両側で数えると比べが汚れる・msgplan-draft で main 3回・on 4回）。下書きの段を外し、ブレインの段で採点する
          if (text && /AI返信の生成に失敗しました/.test(text)) {
            console.log(`  → ${p.id}#${rep} 下書きの生成に失敗（試験の歯止め等）→ 下書きの段は数えない`);
            row.draftSkippedNote = "下書きの生成に失敗（試験の歯止め等・数えない）";
            text = null; skipped = "__exclude__";
          }
          if (skipped === "__exclude__") {
            row.draft = null;
          } else if (text) {
            const dj = NO_JUDGE ? null : await judgeDraft(ps, text);
            const dcode = normalizeDraftCode(dj?.code ?? "返信", text, acc); // 10/13 確認＋見積の1文は 2段:check にも数える
            const dv = judgePath(codeFromString(dcode), acc, mn);
            // 2026-10-16 決まりで判定できる設計知見（費用0）。出どころは問題の会話（日付をずらした物）と条件の行
            const kbHits = KB_RULES_MODE === "off" ? [] : checkKbRules(text, { contextText: texts.join("\n"), pcText: p.pc ? JSON.stringify(p.pc) : "" });
            if (kbHits.length) row.kbRules = kbHits;
            row.draft = { text, code: dcode, ok: dv.ok, asks: dj?.asks ?? null, ng: dj?.ng ?? null, pass: dv.ok && (!dj || (dj.asks.every(Boolean) && !dj.ng.some(Boolean))) && !(KB_RULES_MODE === "score" && kbHits.length), ...(writerMarks ? { marks: writerMarks } : {}) };
          } else row.draft = { text: null, skipped: skipped ?? "下書きなし", code: "（下書きなし）", ok: false, asks: null, ng: null, pass: false };
        }
      }
      mark("judged"); // 判定・下書き（--draft）まで
    } catch (e) { row.error = e instanceof Error ? e.message : String(e); }
    finally {
      if (REUSE_FIXTURE || REPLAY_ELAPSED || FROZEN_CLOCK) examClock.setExamClockOffset(0);
      if (savedClock === undefined) delete process.env.TEST_CLOCK_JST_HOUR; else process.env.TEST_CLOCK_JST_HOUR = savedClock;
      delete process.env.EXAM_MONTH_SHIFT_DAYS;
      // A: 次の回も同じ問題なら写しを持ち越す（失敗・条件の混ざりの回は今まで通り片付ける）。2層の問題の後半の通だけはここで消す
      const keep = REUSE_FIXTURE && fx && !row.error && !row.pcMismatch?.length && rep < REPEAT;
      if (keep && fx) {
        const head = new Set(fx.headIds), tail = S().own.filter((id) => !head.has(id));
        if (tail.length) { const del = await sb.from("messages").delete().in("id", tail); if (del.error) console.error(`⛔ YUMA の自分の行を消せない: ${del.error.message}`); else writeCount.msgDel += tail.length; }
        S().own = fx.headIds; S().held = fx;
      } else {
      writeFloor(null);
      if (S().own.length) { const del = await sb.from("messages").delete().in("id", S().own); if (del.error) console.error(`⛔ YUMA の自分の行を消せない: ${del.error.message}`); else writeCount.msgDel += S().own.length; S().own = []; }
      await deleteOwnLedger();
      // 要約の書き戻し（非同期）を待ってから条件の行を戻す＝次の問題・他の担当に混ぜない
      await new Promise((r) => setTimeout(r, 2500));
      // 問題ごとに条件の行を戻す（控えを空にする）＝他の担当の再生が問題の間に入れる（同時1本・待たせ続けない）
      await restorePc().catch((e) => console.warn("restorePc:", String(e)));
      }
    }
    mark("cleanup"); (row as ResultRow & { timing?: Record<string, number> }).timing = { ...tm, reused: fx && S().held === fx ? 1 : 0 };
    // 2026-12-25 作業員W2（#1698 ③・KB c0d680dc）: この写しの日にこの問題が流れた印（近い番の頼みはこの回で作られた＝表の下ごしらえの数え・scripts/lib/exam-near-prep.ts）。失敗の行は置かない
    //   2026-12-27 作業員W2（#1698 の2つ目）: 流した時の版（meta.json の head と同じ）と env の指紋も残す＝下ごしらえは今の版で流れた回だけ数える（前の版の印で飛ばさない）
    if (dbSnap && !row.error) markNearRan(join(examCacheRoot(), "db-snapshot"), snapDayOf(process.env), p.id, { label: LABEL, keyedMiss: keyedMissOf(dbSnap, p.id) - keyedBefore, head: head || null, envFp: ENV_FP.hash });
    // 10/09: 条件の行が混ざった回は数えずに回し直す（最大2回・それでも混ざったら印を付けて残す）
    if (row.pcMismatch?.length && !row.error) {
      const k = `${p.id}#${rep}`, n = pcRetries.get(k) ?? 0;
      if (n < 2) { pcRetries.set(k, n + 1); console.warn(`  ↻ ${p.id}#${rep} 条件の行が混ざった（${row.pcMismatch.join(",")}）→ 回し直す（${n + 1}回目）`); rep--; await new Promise((r) => setTimeout(r, GAP_MS)); continue; }
    }
    // 2026-10-21 ①入力の差: この回の呼び出しの控えと、main と同じ要求だったか
    if (CASSETTE_MODE !== "off") {
      await flushCassette();
      const calls = cassetteCallsOf(p.id, rep);
      if (calls.length) row.llmCalls = calls;
      if (pinsOn) {
        const { same, ...d } = inputDiffOf(calls, hasPinsFor(p.id, rep));
        row.inputSame = same && !row.error; row.inputDiff = d;
        inputPlan[`${p.id}#${rep}`] = { same: row.inputSame, firstChanged: d.firstChanged, pinned: d.pinned, calls: d.calls };
      }
    }
    if (INPUT_DIFF === "plan" && !row.inputSame) {
      console.log(`  → ${p.id}#${rep} 入力が main と違う（${row.inputDiff?.firstChanged ?? "?"} から・main の答えで済んだ ${row.inputDiff?.pinned ?? 0}段）→ 本番の回で呼ぶ（下見の答案は書かない）`);
      if (planStopOnDiffOn() && planRepDiffers(row)) planDiffered.add(p.id);
      continue;
    }
    if (dbSnap) (row as ResultRow & { matGap?: number }).matGap = keyedMissOf(dbSnap, p.id) - keyedBefore; // 2026-12-02 作業員L 2代目（統括役の決め②）
    appendFileSync(OUT, JSON.stringify(row) + "\n");
    if (!row.error) {
      doneSigs.set(p.id, [...(doneSigs.get(p.id) ?? []), sigOfRow(row)]);
      if (!row.error) donePP.set(p.id, [...(donePP.get(p.id) ?? []), passPathOf(row as never)]);
      doneMaj.set(p.id, [...(doneMaj.get(p.id) ?? []), majoritySigOfRow(row)]);
      // 揺れの記録（共有）。録音の再生だけで出た回は前の答えの写し＝independent=false（安定の証拠に数えない）
      // 2026-11-30 作業員L（統括役）: 戦略の層を固定した回（EXAM_LAYER1_SAME_ANSWER=on）は揺れの数えに入れない（印を付けて記録しない）
      if (layer1SameAnswerOn()) row.layer1Same = true;
      if (flakeEnabled() && !layer1SameAnswerOn()) {
        const st = cassetteStatsNow();
        const independent = !st || st.mode === "record" || nonJudgeReal() > realBefore;
        try { recordObs({ id: p.id, problemHash: B0.problemHash(p), model, codeKey, label: LABEL, rep, at: row.at, sig: sigOfRow(row), pathSig: pathSigOfRow(row), independent }); } catch (e) { console.warn("揺れの記録を書けない:", String(e)); }
      }
    }
    const miss = row.asks?.filter((a) => !a.covered).length ?? 0, vio = row.ng?.filter((g) => g.violated).length ?? 0;
    // 2026-11-04 レーンの時: 失敗の文に 429 らしい物があれば並べる数を減らす印・行の頭にレーンの名前（1本の時は今と同じ行）
    if (LANES.length) laneLimiter.noteError(row.error);
    console.log(`${LANES.length ? `[${currentLane()?.name ?? "?"}] ` : ""}${row.score.pass ? "○" : "✕"} ${p.id}#${rep}${row.inputSame ? "【入力が同じ】" : row.inputDiff?.pinned ? `【${row.inputDiff.firstChanged} から違う】` : ""} [${p.type}] ${row.essence ? `本質=${row.essence.code} ` : ""}ブレイン=${row.path.code || "-"}${row.draft ? ` 下書き=${row.draft.code}${row.draft.pass ? "○" : "✕"}` : ""} 正解=${acc.join("|")}${row.path.mustNotHit ? ` ⛔${row.path.mustNotHit}` : ""}${miss ? ` 依頼の抜け${miss}` : ""}${vio ? ` 違反${vio}` : ""}${row.ledger?.errors.length ? ` 台帳の失敗 ${row.ledger.errors.join("／")}` : ""}${row.pcMismatch ? ` 条件の混ざり ${row.pcMismatch.join(",")}` : ""}${row.error ? ` 失敗: ${row.error}` : ""}`);
    await new Promise((r) => setTimeout(r, GAP_MS));
  }
  // 2026-12-25 作業員W2（#1680 ③）: 名簿の問題の回の印は、この問題の回の中だけ（片付けの待ち・回の間の待ちの間は残す＝非同期の後の呼び出しも同じ送り先。最後の回の後は消す＝回の外の呼び出しを名簿の回に数えない）
  delete process.env[SPARE_NOW_ENV];
  };
  if (!LANES.length) {
    for (const p of problems) if ((await runProblem(p)) === "stop") break;
    await releaseHeld(); // A: 最後の問題の写しを片付ける
  } else {
    // 2026-11-04 レーン: 問題の列を空いたレーンが前から取る。DeepSeek の 429 を見たら問題の区切りで並べる数を1つ減らす（exam-lane.LaneLimiter）
    try {
      // 2026-11-06 作業員1（(c) 案1）: 問題がレーンより少ない時、回の数が先に決まっている問題の回を空いたレーンに分ける（EXAM_SPLIT_REPS・11/06 から既定 on・止める =off・下見は分けない）
      //   先に決まっている＝--reps-file／揺れる問題（揺れの決め方の時）／揺れの決め方を使わない時。安定・分からない問題は前の回の答えで回が決まる＝分けない
      const fixedRepsOf = (p: ExamProblem): number[] | null => {
        const want = REPS_OF ? Math.max(1, REPS_OF[p.id] ?? 1) : (REPEAT_FLAKY && REPEAT > 1) ? (flakeOf(p).verdict === "flaky" ? REPEAT : 0) : REPEAT;
        if (!want) return null;
        const reps = Array.from({ length: Math.min(want, REPEAT) }, (_, i) => i + 1).filter((r) => !done.has(`${p.id}#${r}`));
        return reps.length > 1 ? reps : null;
      };
      const units = splitRepsOn() && INPUT_DIFF !== "plan" ? planLaneUnits(problems, laneLimiter.limit, fixedRepsOf) : problems.map((p) => ({ p, reps: null as number[] | null }));
      if (units.some((u) => u.reps)) console.log(`レーン: 回を分けた（EXAM_SPLIT_REPS）: ${units.map((u) => `${u.p.id}${u.reps ? `#${u.reps.join(",")}` : ""}`).join("・")}`);
      await runLanes(units, LANES, (u) => runProblem(u.p, u.reps), { limiter: laneLimiter, onShrink: (a, b) => console.warn(`⚠ DeepSeek の 429 → 並べる数 ${a} → ${b}（次の問題から）`) });
    } finally {
      await forEachLane(async () => { await releaseHeld(); });
    }
    if (laneLimiter.events.length) console.log(`レーン: 429 で並べる数を減らした ${laneLimiter.events.map((e) => `${e.from}→${e.to}`).join("・")}`);
  }
  if (COUNT_WRITES) console.log(`書き込み（試験の写し）: 通 +${writeCount.msgIns}／-${writeCount.msgDel}・台帳 +${writeCount.ledgerIns}／-${writeCount.ledgerDel}・条件の行の UPDATE ${writeCount.pcUpd}（同じなので省いた ${writeCount.pcSkip}）・写しを使い回した回 ${writeCount.reused}（--reuse-fixture ${REUSE_FIXTURE ? "on" : "off"}・--pc-skip-same ${PC_SKIP_SAME ? "on" : "off"}）`);
  if (pinsOn) {
    const items = Object.entries(inputPlan);
    const same = items.filter(([, v]) => v.same).map(([k]) => k);
    writeFileSync(`${RESULTS_DIR}/${LABEL}.inputdiff.json`, JSON.stringify({ at: new Date().toISOString(), base: BASELINE, mode: INPUT_DIFF, items: inputPlan }, null, 1));
    console.log(`入力の差: 入力が同じ ${same.length}／${items.length} 問×回（main の答え・呼んでいない）${same.length ? `: ${same.join(",")}` : ""}`);
    if (planSkippedReps) console.log(`  下見で省いた回 ${planSkippedReps}（前の回で入力が違った ${planDiffered.size}問の残りの回・結果は同じ＝本当に回す・止める EXAM_PLAN_STOP_ON_DIFF=off）`);
    const byStage = new Map<string, string[]>();
    for (const [k, v] of items) if (!v.same && v.firstChanged) byStage.set(v.firstChanged, [...(byStage.get(v.firstChanged) ?? []), k]);
    for (const [st, ks] of byStage) console.log(`  違った段 ${st}: ${ks.join(",")}`);
  }
  if ((REPEAT_FLAKY || REPS_OF) && REPEAT > 1) {
    flakeSkip = skippedReps;
    console.log(`揺れる問題だけ繰り返した: 省いた回 ${skippedReps.n}（安定 ${skippedReps.byVerdict.stable}・分からない ${skippedReps.byVerdict.unknown}${skippedReps.settled ? `・過半数が決まった ${skippedReps.settled}` : ""}${skippedReps.noRegression ? `・前が✕で悪化になりえない ${skippedReps.noRegression}` : ""}${skippedReps.sameAsBase ? `・最初の2回が前と同じ ${skippedReps.sameAsBase}` : ""}）＝ブレイン${LAYER === "prod" ? "2" : "1"}回＋判定${NO_JUDGE ? 0 : JUDGE_REPEAT}回／回 の分を呼んでいない`);
  }
  await loadKbLinksForReport();
  writeMatMissNow(); // 2026-12-27 W2（#1698）: 終わりの比べ（--baseline）がこの回の欠けを読めるように先に書く（finally でも同じ物を書き直す）
  (await import("./lib/exam-blocked-record")).writeBlockedRecord(); // 2026-12-27 W2（#1835）: 止めた名札も同じ所で（finally でも書き直す）
  const s = summarize(LABEL, BASELINE || null);
  console.log(`\n${s}`);
  writeFileSync(`${RESULTS_DIR}/${LABEL}.summary.txt`, s);
  await afterRunKb(problems);
}
/** 2026-10-16 落ちた問題に出す知見の紐付けを読む（読めなくても試験は止めない） */
async function loadKbLinksForReport(): Promise<void> {
  try { const { loadLinks } = await import("./lib/exam-rag-store"); kbLinksForReport = await loadLinks(sb); } catch (e) { console.warn("知見の紐付けが読めない:", String(e).slice(0, 120)); }
}
/**
 * 2026-10-16 試験の後: ①--select=rag の時は知見の控えを今に進める（次は、この後に変わった知見だけを「変わった」と見る）
 *   ②--link-kb=<知見> の時、全部の回で合格した問題をその知見に結ぶ（直して通った紐付け＝次から同じ知見に触れる直しで必ず選ばれる）
 */
async function afterRunKb(problems: ExamProblem[]): Promise<void> {
  const { commitKbSnapshot, recordFixedLinks } = await import("./lib/exam-rag-run");
  const rows = readResults(LABEL);
  const allDone = problems.every((p) => rows.some((r) => r.id === p.id && !r.error));
  if (selectKbNow && allDone) { commitKbSnapshot(selectKbNow); console.log("知見の控えを今に進めた（次の --select=rag はこの後に変わった知見だけを見る）"); }
  if (LINK_KB.length) {
    const passed = perProblem(rescore(rows, new Map(loadProblems().map((p) => [p.id, effectiveProblem(p)])))).filter((p) => p.passN === p.n && (p.drMaj ?? true)).map((p) => p.id);
    if (passed.length) { recordFixedLinks(passed, LINK_KB, `brain-exam ${LABEL}`); console.log(`直して通った紐付けを控えた: ${passed.join(",")} ↔ ${LINK_KB.join(",")}（知見がまだ KB に無い題は、親の kb-insert の後の scripts/exam-rag.ts --index で id に解く）`); }
    else console.log("--link-kb: 全部の回で合格した問題が無い（紐付けない）");
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(async () => {
  // 2026-11-04 レーンの時は全部のレーンを片付ける（1本の時は L0 だけ＝今まで通り）
  await forEachLane(async () => {
    try {
      if (floorFile()) { writeFloor(null); unlockFloor(); }
      if (S().own.length) await sb.from("messages").delete().in("id", S().own);
      await deleteOwnLedger().catch((e) => console.warn("deleteOwnLedger:", String(e)));
      // 2026-11-05 F3: 鍵を持っている間に、借りたテスト用の会話の台帳を全部消してから鍵を返す（控えに載らなかった行も残さない・YUMA は除く）
      await purgeLeasedLedger().catch((e) => console.warn("purgeLeasedLedger:", String(e)));
      S().lease?.release();
      await restorePc().catch((e) => console.warn("restorePc:", String(e)));
    } catch (e) {
      // レーンの時は1本の片付けの失敗で他のレーンの片付け・後の数え（h.finish）を止めない（1本の時は今まで通り投げる）
      if (!LANES.length) throw e;
      console.warn(`片付け（${S().tag}）:`, String(e));
    }
  });
  if (h) {
    await h.finish();
    if (judgeCost.tier) console.log(`判定の段（EXAM_JUDGE_TIER=on）: ${judgeCost.tier.problems}件・機械で決めた ${judgeCost.tier.machine}項目・flash 2回で揃った ${judgeCost.tier.flash}項目・割れて pro ${judgeCost.tier.pro}項目${judgeCost.tier.unresolved ? `・決まらない ${judgeCost.tier.unresolved}` : ""}（flash ${judgeCost.tier.flashCalls}回・pro ${judgeCost.tier.proCalls}回）`);
    // 2026-12-29 作業員W2（#2037・統括役 12/29 19時台「字と注釈だけ・数え方は変えない」）: 字の「記録の外」は 11/29 から古い（判定は exam_judge の行で記録の中・新しく呼んだ の内数）。
    //   out.log のこの行を字で読む台本・試験は無い（grep 12/29・cost-record-watch の試験は古い字と新しい字のどちらの行も足さない事を見る）
    console.log(`判定（DeepSeek 直・${(process.env.EXAM_JUDGE_USAGE_LOG ?? "").trim().toLowerCase() !== "off" ? "記録の中＝route の exam_judge の行・新しく呼んだ の内数" : "記録の外（EXAM_JUDGE_USAGE_LOG=off）"}）: ${judgeCost.calls}回 $${judgeCost.usd.toFixed(4)}${judgeCost.calls ? `（入力のキャッシュ ${Math.round((100 * judgeCost.tokens.hit) / Math.max(1, judgeCost.tokens.hit + judgeCost.tokens.miss))}%＝当たり ${judgeCost.tokens.hit}・外れ ${judgeCost.tokens.miss}トークン・並び ${JUDGE_ORDER}）` : ""}${judgeCost.replayed ? `（うち再生 ${judgeCost.replayed}回・費用0）` : ""}${judgeCost.cached ? `・判定のキャッシュで呼ばなかった ${judgeCost.cached}回` : ""}${judgeCost.earlyStop ? `・過半数が決まって呼ばなかった判定 ${judgeCost.earlyStop}問回（EXAM_MAJORITY_EARLY_STOP）` : ""}${confirmWorse.problems ? `・悪化に見えた回の判定の確かめ ${confirmWorse.problems}回（足した判定 ${confirmWorse.calls}回・○に直した ${confirmWorse.flipped}回・EXAM_CONFIRM_WORSE）` : ""}${judgeSkip.lazy ? `・決まりで済んで呼ばなかった ${judgeSkip.lazy}問回（--judge=lazy）` : ""}${judgeSkip.rules ? `・項目を決まりで採点した ${judgeSkip.rules}問回（AIX・送らない答案）` : ""}${injectStats.calls ? `・試しの材料を足した呼び出し ${injectStats.calls}回` : ""}${judgeScreeningNote(judgeCost)}`);
    // 2026-10-15 ④ 1回の試験の数え（新しく呼んだ・再生・使い回した）。問題ごとの数えは <label>.cost.json（前の取り置きの「呼んでいたら」に使う）
    const cas = await import("./lib/llm-cassette");
    const cst = cas.cassetteStats();
    if (dbSnap) console.log(`本番 DB の育つ材料の写し: 控えから ${dbSnap.hit}回${dbSnap.hitPrevDay ? `（うち鍵が要る読みを前の日の控えで ${dbSnap.hitPrevDay}回・#1698）` : ""}・新しく読んで控えた ${dbSnap.miss}回・控えなかった（失敗）${dbSnap.skip}回`);
    if (dbSnap?.skip) { const { snapshotSkipLine } = await import("./lib/exam-frozen-input"); console.log(`  ${snapshotSkipLine(dbSnap)}`); } // 2026-12-02 作業員L 2代目: 内訳（鍵が要る読み／読みの失敗）
    // 2026-12-24 作業員W2（#1669）: 材料が欠けた問題をファイルに残す（今までは画面の1行だけ）。realmiss-table-run の比べが main と全部 on のどちらかで欠けた問題を「材料が欠けた」に分けて、良くなった・悪くなったに数えない（main を先に回すと main だけ欠ける＝12/23 の比べ）
    writeMatMissNow();
    (await import("./lib/exam-blocked-record")).writeBlockedRecord(); // 2026-12-27 W2（#1835）: 止めた名札（h.finish の「止めた N回」と同じ控えから・問題ごと）
    if (baselineReuse) console.log(`前（main ${baselineReuse.commit.slice(0, 7)}）: 使い回した ${baselineReuse.reused}問（うち前の main から持ち越し ${baselineReuse.carried ?? 0}）${baselineReuse.reusedUsd ? `（回していたら約 $${baselineReuse.reusedUsd.toFixed(4)}）` : ""}・新しく回した ${baselineReuse.ran}問${baselineReuse.deferred ? `・今は回さない ${baselineReuse.deferred}問` : ""}・前を作った子の費用 $${(baselineReuse.childUsd ?? 0).toFixed(4)}（${(baselineReuse.childRuns ?? []).length}本${baselineReuse.pinned ? `・夜の基準 ${baselineReuse.pinned.slice(0, 7)}` : ""}）`);
    // 2026-12-29 作業員W2（#2037 (C)）: 録音の数えに判定が入っている＝判定を足さない（旧は2回数えた）
    if (baselineReuse && cst) console.log(`この依頼の費用（前を作った分も）: 約 $${examSpentUsd({ cassetteRealUsd: cst.total?.realUsd ?? 0, judgeUsd: judgeCost.usd, childUsd: baselineReuse.childUsd }).toFixed(4)}`);
    if (cst && LABEL) {
      try { writeFileSync(`${RESULTS_DIR}/${LABEL}.cost.json`, JSON.stringify({ mode: cst.mode, total: cst.total, byTag: cas.tallyByTagJson(cst), byAction: Object.fromEntries(cst.byAction), misses: cst.misses, judge: judgeCost, baseline: baselineReuse, flakeSkip, stage: STAGE_DECISION ? { mode: "diff", stage: STAGE_DECISION.stage, cls: STAGE_DECISION.cls, files: STAGE_DECISION.files.length } : STAGE }, null, 1)); } catch { /* */ }
      if (cst.mode === "strict" && cst.total.missed) console.log(`⚠ --replay=strict で録音の無い・変わった要求が ${cst.total.missed}回（呼んでいない）。その問題の答案は失敗になっている。変わった所が直した所なら --replay（変わった所だけ呼ぶ）で回す`);
    }
  }
  setTimeout(() => process.exit(process.exitCode ?? 0), 800);
});
