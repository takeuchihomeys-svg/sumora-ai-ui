// scripts/exam-conductor.ts — 試験の統括（試験の依頼を1つの順番待ちにし、安い時間・本数・本番の調子・空きメモリを見て順に流す）
//
// 2026-11-03 竹内さん「試験のブレインのところにも統括がいるのか」（KB P1「試験にも統括を置く」・P0 4c91ffd9）・作業員1:
//   今は作業員どうしが SendMessage で枠を譲り合い、安い時間や本番の時間切れを手で見ていた → この道具1つに寄せる。
//   ・順番待ち: <倉庫の根>/.claude/exam-cache/exam-queue/*.json（1つの依頼＝1ファイル・--add で足す・流した物は done/ へ）
//   ・関所（全部満たした時だけ1本始める）:
//       DeepSeek の安い時間（平日 JST 13〜15・19〜翌10・土日）／本数の上限（JST 9〜22 は PC 全体で1本・それ以外は2本）／
//       本番の調子（直近10分の llm_usage_logs の失敗・cron の失敗が多くない）／空きメモリ（既定 1000MB 以上）／tsc の鍵が無い
//   ・止める: 流している間も2分ごとに本番の調子を見て、悪ければ止めて片付け、依頼を順番待ちに戻す
//   ・結果: 試験の出力の最後（合格 前→今・悪くなった・良くなった・費用）を読み、results/ に JSON と1行を残す
// 2026-11-03 指揮役の順で足した4つ:
//   ① 早めの打ち切り: 30秒ごとに結果の行を前（main）と比べ、前に合格していた問題が残りの回でも合格に届かない（悪化の確定）か、
//      全部の問題の合否が決まったら止める → 片付け → --report で集計し直す（EXAM_STOP_EARLY=off で止める）
//   ② 入れる順番の表への書き戻し: --release-order=<md>（一度渡せば exam-queue/config.json に覚える）のスイッチの行の「状態」を結果に置き換える
//   ③ 問題ごとの揺れ: 揺れの記録（exam-flake）で答えが割れた問題は 4回（EXAM_FLAKY_REPS・3〜6）・それ以外は repeat（既定2）→ --reps-file で渡す
//   ④ 問題の選び: --pick=types:型@N ／ gold（正解の組）／ map（exam-queue/scene-map.json の場面の地図）／ rag（brain-exam --select=rag）
//   ＋ 終わったら依頼した人に知らせる: --notify=<エージェントの id>（無ければ exam-queue/config.json の notify[owner]）→ results/notify.jsonl と conductor.log の「📣 知らせる」の行。--run を見張る作業員がその行を SendMessage で届ける
//   ＋ tsc の依頼: --runner=tsc --cwd=<作業ツリー>（試験と同時に流さない・1本ずつ・空きメモリ 4500MB 以上（試験も裏の重い作業も動いていない時・空かなければ夜まで待つ）・%TEMP%/tsc.lock を取る・heap は EXAM_TSC_HEAP_MB 既定 8192（4096 では 134 で落ちる）・60分を超えて待つ tsc は指揮役に知らせる）→ 0 か落ちた理由を知らせる
//   ＋ --night: 夜だけ流す依頼（JST 22〜9・営業時間に大きな表を全部読まない決まり）
//   ＋ tsc-remote: --runner=tsc-remote --cwd=<作業ツリー>（Vercel のお試しの場所で next build＝型の確かめ・--prod は付けない・PC のメモリを使わない・11/03 竹内さん了承の案A）
//     → 2026-12-11 作業員G: 既定は GitHub Actions で tsc --noEmit だけ（tsc-gh・scripts/lib/tsc-gh.ts）。Vercel の組み立て代が月 $337 になったため。
//       コミットされた HEAD だけを点検する（未コミットの変更があれば止める）。戻す: EXAM_TSC_RUNNER=vercel。1日（JST）の上限 EXAM_TSC_DAILY_CAP（既定30）
//   ＋ brain-exam 以外の試験の口: --runner=cmd --cmd="scripts/x.ts --a=1" [--cmd=...]（順に流す・関所と本番の見張りは同じ・採点は依頼者）
//   ＋ 掘り（2026-11-06）: --dig を付けると回数は --repeat のまま（揺れる問題も増やさない）・外れた問題の確かめ直しもしない＝同じ問題を何本も流して原因を掘る時の安い口（既定 on の判断には使わない）
// 実行:
//   足す:  npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --label=ms-on1 --owner=作業員1 --switch=BRAIN_MATERIAL_SELF_REPORT --cwd=<作業ツリー> --only=q015,q042 --stage=brain [--repeat=2] [--env=K=V,K=V（--switch の名は必ず --env にも・わざと off だけは --env-off-ok）] [--flaky=q091] [--pick=...]
//          （brain-exam 以外）--add --label=sbp --owner=作業員6 --switch=AIX_SECOND_BLUEPRINT --cwd=<作業ツリー> --runner=cmd --cmd="scripts/exam-aix-text.ts --label=sbp-off --qfile=second-appeal.json --kinds=second" --cmd="..."
//   流す:  npx tsx --env-file=.env.local scripts/exam-conductor.ts --run [--once] [--release-order=<md>]
//   見る:  npx tsx --env-file=.env.local scripts/exam-conductor.ts --list
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { rmdirSync, unlinkSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync, appendFileSync, openSync, closeSync, statSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { pickJob, pickLogLines, onePassMeasure, finalClaudeDayHoldOn, finalClaudeDayHoldWhy, smokeStoppedByClaudeCap, smokeEnvOf } from "./lib/exam-queue-flow";
import { usesDeepSeekJob, dsBalanceGateOn, dsStateOf, dsBalanceHoldWhy, dsStateLine, type DsRow, type DsRun, type DsState } from "./lib/exam-queue-flow"; // 2027-01-01 作業員W2（#2199）: DeepSeek の残高切れ
import { readDsBalance } from "./lib/ds-balance-read"; // 2027-01-01 作業員W2（#2199）: 残高の口は lib の1つだけ（10分に1回まで・係の本体に口の宛先を書かない）
import { COST_WATCH_DIR } from "./lib/cost-record-watch";
import { finalClaudeDailyMax, jstDayStartIso } from "../app/lib/llm-test-mode";
import { examCacheRoot, layer1NoteOf } from "./lib/llm-cassette";
import { preloadEnvOf, paceMachine, rpsOf as dbRpsOf, hourCapOf as dbHourCapOf, expectedReadsOf, paceWhyOf, type PaceResult } from "./lib/db-throttle.cjs";
import { nightOutNameOf, nightOutBodyOf, nightOutDirOf, saveNightOut, pruneNightOut } from "./lib/night-out"; // 2026-12-02 作業員L 2代目: 晩の段の出力を残す
import { notOnMorningDue } from "./lib/not-on-subdivide"; // 2026-12-02 作業員L 2代目
import { pendingCounts, decideNearResolve, LEAK_STOP_FILE, isExamJob, ownerBaseDue, selfImproveRunDue, selfImproveTryMark, selfImproveDoneMark, SELF_IMPROVE_MAX_TRIES, SELF_IMPROVE_RETRY_GAP_MIN, SELF_IMPROVE_TIMEOUT_MIN, type SelfImproveMark } from "./lib/exam-near-hook";
import { listPending, decideMaterialGate } from "./lib/exam-near-pending"; // 2026-12-24 作業員W2（#1669 ②）: 流す直前の材料の関所
import { decideJobNearPrep, jobExamCallsOf, jobNearPrepArgv, jobNearPrepEnv, jobPrepLabelOf, jobPrepLine, movePrepResults, NEAR_PREP_RESULTS_SUBDIR, nearPrepEnvStrict, nearRanCountsOf, nearRanVerText, ranFromNotes, readNearRanAt, readPrepOutcome, readTableNotesIn, snapDayOf, withNotesRan } from "./lib/exam-near-prep"; // 2026-12-27 作業員W2（#1698 頼み2）: 依頼の下ごしらえ
import { cmdLabelsOf, collectJobMatMissLegs, matMissLaneOf, matMissLegsLogLine, matMissLegsOn, writeMatMissLegs } from "./lib/exam-matmiss-legs"; // 2026-12-27 作業員W2（#1698 頼み5）: 依頼の終わりに脚ごとの鍵が要る読みの欠けを quality_daily へ
import { realPartUsd } from "./lib/exam-openai-spare"; // 2026-12-25 作業員W2（#1680）: 晩の上限は OpenAI の余りの分を引いて数える
import { missingJobEnvNames, envGateStopLine, envGateAnomalyRow, writeEnvGateAnomaly, resolveEnvGateAnomalies } from "./lib/runner-env-gate"; // 2026-12-24 作業員W1: 晩と朝の仕事の前の鍵の関所（名前だけ）
import { pathCheck, composePlanMarkers } from "./lib/exam-path-check";
import { markersOf } from "./lib/exam-miss-stage";
import { CONDUCTOR_LINKS } from "../app/lib/conductor-linkage";
import { readObs } from "./lib/exam-flake";
import { preflightAdd, preflightOn, unsolvableFromObs, stoppedForBaseIds, skipEmployeeOn, employeeIdsOf, cmdEmployeeSkipOf, cmdWithOnly, cmdZeroProblemRuns, cmdVerdictWithZero } from "./lib/exam-preflight";
import { materialGapsOf, type GapRow, type GapProblem } from "./lib/exam-material-gaps";
import { readGateExcluded } from "./lib/exam-application-gate";
import { prodEnvWanted, readProdEnvCache, refreshProdEnv, prodEnvCacheAgeMs } from "./lib/exam-prod-env";
import { problemHash } from "./lib/brain-exam-baseline";
/** 2026-11-05 作業員1（作業員4の気付き・問題の id のぶつかり）: 依頼の作業ツリーの手元の problems.json の中身の hash の候補（揺れの記録を id だけで引かない） */
const hashCache = new Map<string, Map<string, string[]>>();
function problemHashesOf(cwd: string): (id: string) => string[] | null {
  const f = join(cwd, "scripts", "brain-exam", "problems.json");
  const key = `${cwd}|${existsSync(f) ? statSync(f).mtimeMs : 0}`; // 作り直したら読み直す
  let m = hashCache.get(key);
  if (!m) {
    m = new Map();
    try {
      for (const p of JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8")) as Array<Record<string, unknown> & { id: string; acceptWhen?: { searchExhaustedAsks?: unknown[] } }>) {
        const hs = [problemHash(p)];
        if (p.acceptWhen?.searchExhaustedAsks?.length) hs.push(problemHash({ ...p, asks: p.acceptWhen.searchExhaustedAsks }));
        m.set(p.id, hs);
      }
    } catch { /* 読めなければ前の形 */ }
    hashCache.set(key, m);
  }
  const mm = m;
  return (id) => (mm.size ? mm.get(id) ?? [] : null);
}
import { pcState } from "./lib/exam-pc-state";
import { serviceKeyRefresh, runnerNameOf, serviceKeyMissingLine } from "./lib/exam-conductor-core"; // 2026-12-23 W2: 係の .env.local から鍵を読み直す
import { prodWatchMs, prodHealthCap, prodHealthVerdict, serviceKeyFrom, parseAfterAixDraft, afterAixDraftArgv, examDayHoldWhy, parseNotBefore, switchEnvMissing, switchEnvMissingLine, isFinalClaudeEnv, finalClaudeRunPlan, FINAL_CLAUDE_MAX_CALLS } from "./lib/exam-conductor-core";
import { hazardAuditDue, splitWorse, cheapNow, maxExamsNow, earlyVerdict, repsPlan, pickProblems, updateReleaseOrder, compareJobs, createdAtIso, effectivePriority, longWaiting, splitIds, splitAfterTimeout, splitByTime, cleanupTargets, remoteDeployState, inspectOutputText, estimateJobMin, remainingIds, comparedIds, staleExamGuard, type RowLite, type SceneMap } from "./lib/exam-conductor-core";
import { ensureLedger, idClashes } from "./lib/exam-id-ledger";
import { nightBaseJobDue, nightBaseAlready, isExamJobShape, pinConfirmIds, mergePinnedBase, NIGHT_BASE_REPEAT, nightBaseIds, nightBaseSkip, followNightBase, nightBaseFollowOn } from "./lib/exam-base-pin";
import { findOverlaps, overlapBlocks, overlapLine, weakFor, type OverlapJob, type WeakRow } from "./lib/exam-overlap";
import { chooseGuards, trimGuardsToReusable, fitGuardsToCap, guardLine } from "./lib/exam-guards";
import { reflectionLine, replanLine, type ReflRow } from "./lib/exam-reflection";
import { reflectAndReplan } from "./lib/exam-reflection-io";
import { focusOf, focusPool, pickByFocus, focusLine, parseFocusTypes, type Focus, type FocusSpec, type FocusSceneMap } from "./lib/exam-focus";
import { diffMaterial, callConductorLlm, newTally, FLASH_MODEL, loadPlan } from "./lib/exam-conductor-io";
import { bizLanes } from "./lib/exam-plan";
import { seqRegressions, examSeqScoreOn, wantSeqOf as wantSeqOfProblem } from "./lib/send-seq-score"; // 11/13 作業員7b: 並びの悪化（EXAM_SEQ_SCORE・既定 off）
import { planExam, kindSuggest, readExamResult, splitCmdArgs, needsBaseIds, specMissingIds, runBaseCheck, BRAIN_USD_PER_REP, DRAFT_USD_PER_REP, pathRegressions, type CmpLite, type PathRowLite } from "./lib/exam-plan";
import { fillProblemsFromShared, sharedProblemsEnabled } from "./lib/exam-problems-store";
import { bisectPlan } from "./lib/exam-bisect";
import { checkEnvNames, formatUnread, missingPrereqs, prereqBlockLine, PREREQ_PASS_FLAG, sameAsDefault } from "./lib/exam-env-check";
import { acquireAddLock, baseLabelOf as dupBaseLabelOf, findDuplicateJob, duplicateJobLine, isQueuedJobFile, type QueuedJobLite } from "./lib/exam-dup-guard";
import { syncExamWorktree, followMainAllowed, decidePairPin, queuePairPin, sameVersionPartners, headOfCwd, type PairPartnerRun } from "./lib/exam-worktree-sync";
import * as rl from "./lib/runner-lock"; // 2026-12-08 作業員C: 係の鍵（起動時刻・鼓動・レーン）
import * as tg from "./lib/tsc-gh"; // 2026-12-11 作業員G: 型の点検を GitHub Actions へ（Vercel の組み立て代 $337/月の止め）・1日の上限
import * as cl from "./lib/exam-claim-lock"; // 2026-12-09 作業員L2代目: 依頼の取り合いを排他に・済みへ移す時に元が無くても落ちない
import { preflightReachOf, preflightLines, readPriorLedger, preflightGate, preflightGateMode } from "./lib/exam-preflight-reach";
import { examNarrowOn, narrowProblems, baseMajorityOf } from "./lib/exam-narrow";
import { roomOfWindows, roomGateMode, ROOM_MIN_OK, roomEffSceneOn, effScenesOf, ROOM_WINDOW_DAYS } from "./lib/exam-room";
import { appReaders, examEnvFingerprintVsBase, readDotenvLocal } from "./lib/exam-env-fp";
import { examRefusalOf, examOutUsdOf, resultHasOpenaiSplit, nightBudgetGate, nightAtMs, nightCapUsd, budgetUsdOf, partPlanUsd, actualRatioOf, nightBudgetGateRatio, nightActualGate, nightStartMs, nightJobOf, nightCapCmdOn, brainExamAllOpenai, cmdCapMissing, cmdJobPlanUsd, CMD_LINE_DEFAULT_USD, type NightJob, isOpenaiNightJob, openaiNightJobOf, openaiCapMissing, examOpenaiNightCapUsd, type QueueJobLite, doneZeroReadFor, zeroReadNightJob } from "./lib/exam-cost-gate";
import { stagedOn, STAGE_OFF } from "../app/lib/switch-stage";
import { aixFieldVerdictMode, aixFieldVerdict, compareAixFields, aixResultFilesOf, aixQfileOf, pickOffOn, type AixResultMeta, type AixResultRow } from "./lib/exam-aix-text-verdict"; // 2026-12-15 作業員W4（#868・既定 off）
import type { AixQuestion } from "./lib/exam-aix-text";
import { summarizeMisses, ownerOf, parseLogTags, weaknessHitsFromMisses, type MissRowLite } from "./lib/exam-miss-stage";
import { recordExamWeaknesses } from "../app/lib/brain-weaknesses-server";
import { NO_LINE_TEST_CONVERSATIONS } from "../app/lib/test-conversations";
import { worthGate, loadOffPass } from "./lib/exam-worth";
import { shadowGate, shadowGateOn, jobSwitchesOf } from "./lib/exam-shadow-gate";
import { shadowVerdictOf, SHADOW_LINES, type ShadowVerdict, type ShadowRunLite } from "../app/lib/brain-shadow";
import { nightZeroCostDue, nightZeroCostSteps, nightResultsMorningDue, nightResultsMorningArgs, nightResultsMorningSteps } from "./lib/exam-night-jobs";
import { splitNightSteps, nightSideOn, nightSideLaneOnce, chainTimesRowOf, appendChainTimes, osFreeMb, pidAlive, nodeSideSpawn } from "./lib/night-side-lane"; // 2027-01-02 作業員W2: 晩の鎖の後ろの2段を試験と並べて流す
import { setSyncHold, clearSyncHold } from "./lib/exam-worktree-sync"; // 2027-01-02 作業員W2: 並べる段が流れている間は作業ツリーを早送りしない印
import { finalCheckReserveFor } from "./lib/final-check-auto"; // 2027-01-02 作業員W2（出口の鎖④・統括役 01/02）: 試験の OpenAI の晩の上限の中の最後の確かめの取り分（openaiAddGateOf の1か所で引く）
import type { RealmissAutoMark, RealmissGateCounts, RealmissLeftPart } from "./lib/realmiss-auto"; // 2026-12-25 作業員W2（#1707）・12/31 #1918 ①
import { smokeDue, smokeProblemOf, smokeVerdictOf, smokeHoldWhy, SMOKE_MARK_FILE, type SmokeMark } from "./lib/exam-night-smoke";
import { runReachSplit, runReachOn } from "./lib/exam-preflight-reach";
import { dictSelect, examDictionaryMode } from "./lib/exam-dictionary";
import { createPendingWrites, settleLogLine } from "./lib/pending-writes"; // 2026-12-27 統括役（#1888）: 依頼の終わりの書き込みを同期の長い仕事の前に待つ
import { examLearnNotifyTail } from "./lib/exam-learn-block"; // 2027-01-02 作業員W1（#2283 の子・KB 599027c6）: 失敗ありの知らせに外れから学ぶ手を1語
export { cheapNow, maxExamsNow } from "./lib/exam-conductor-core";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const argsOf = (k: string) => args.filter((a) => a.startsWith(`--${k}=`)).map((a) => a.slice(k.length + 3));
const flag = (k: string) => args.includes(`--${k}`);
const ROOT = join(examCacheRoot(), "exam-queue");
const DONE = join(ROOT, "done"), RES = join(ROOT, "results");
// 2026-11-05 作業員8（21:49 に流す係が落ちた・点検表 18）: 係の印（夜の基準・見張りの「今日はもう回した」）は列のフォルダの外に置く。列の .json は依頼として読まれる
const MARKS = join(examCacheRoot(), "conductor-marks");
const CONFIG = join(ROOT, "config.json"), SCENE_MAP = join(ROOT, "scene-map.json");
/**
 * 2026-11-13 作業員8b（統括役: 録音の鍵が変わるスイッチを夜の基準と昼の依頼に同じに乗せる）: 係の設定（config.json）の examEnv を、全部の試験の依頼の env の下敷きにする
 *   （依頼の env が上書きする）。examEnvFrom（ISO）があればその時刻から。夜の基準と昼の依頼で鍵がずれない＝下見が当たる
 */
function configExamEnv(nowMs = Date.now()): Record<string, string> {
  const c = readJson<{ examEnv?: Record<string, string>; examEnvFrom?: string }>(CONFIG, {});
  if (!c.examEnv || (c.examEnvFrom && !(nowMs >= Date.parse(c.examEnvFrom)))) return {};
  return c.examEnv;
}
/**
 * 2026-11-15 作業員I（統括役の見つけ: 本番は Vercel の環境変数で 61個のスイッチを上書き・試験はコードの既定で流れていた）: 本番のスイッチの組（brain_switch_versions の最新の行の控え prod-env.json）を
 *   依頼の env の一番下に敷く（本番の組 → 係の examEnv → 依頼の env）。入れる時: 依頼の --prod-env／係の設定 "prodEnv": "on"（"prodEnvFrom" の時刻から）／EXAM_PROD_ENV=on。止める EXAM_PROD_ENV=off
 */
const PROD_ENV_FILE = join(ROOT, "prod-env.json");
function prodExamEnv(j?: { prodEnv?: boolean; env?: Record<string, string> }, nowMs = Date.now()): Record<string, string> {
  const c = readJson<{ prodEnv?: string; prodEnvFrom?: string }>(CONFIG, {});
  if (!prodEnvWanted({ env: { ...process.env, ...(j?.env ?? {}) }, jobProdEnv: !!j?.prodEnv, config: c, nowMs })) return {};
  return readProdEnvCache(PROD_ENV_FILE)?.env ?? {};
}
/** 依頼の env の下敷き（本番の組＋係の examEnv） */
const jobBaseEnv = (j?: { prodEnv?: boolean; env?: Record<string, string>; label?: string }) => {
  const pe = prodExamEnv(j);
  // 2026-11-21 作業員H（#475 試験の前と今の構成の一致）: 下敷きを依頼ごとのファイルに書き、brain-exam が前の既定にも入れる（EXAM_UNDERLAY_FILE）。
  //   依頼の途中で本番の組を読み直しても同じ依頼は同じ下敷き（ファイルがあれば書き直さない）。止める: EXAM_UNDERLAY_BASE=off（brain-exam の側）
  let uf: Record<string, string> = {};
  if (Object.keys(pe).length && j?.label) {
    try { ensureDirs(); const p = join(RES, `${j.label}.underlay.json`); if (!existsSync(p)) writeFileSync(p, JSON.stringify({ at: new Date().toISOString(), env: pe })); uf = { EXAM_UNDERLAY_FILE: p }; } catch { /* 書けなければ今まで通り */ }
  }
  return { ...pe, ...configExamEnv(), ...uf };
};
/** 控えが無いか3時間より古ければ読み直す（読めなければ前の控えのまま） */
async function ensureProdEnv(maxAgeMs = 3 * 3600_000): Promise<void> {
  const age = prodEnvCacheAgeMs(PROD_ENV_FILE);
  if (age !== null && age < maxAgeMs) return;
  try { const c = await refreshProdEnv(db() as never, PROD_ENV_FILE); if (c) log(`本番のスイッチの組を読んだ: hash ${c.hash}・${Object.keys(c.env).length}個（commit ${String(c.commit ?? "?").slice(0, 7)}・最後に見た ${c.lastSeenAt ?? "?"}）`); } catch (e) { log(`本番のスイッチの組を読めない（前の控えのまま）: ${String(e instanceof Error ? e.message : e).slice(0, 120)}`); }
}
const LOG = join(ROOT, "conductor.log");
const ensureDirs = () => { for (const d of [ROOT, DONE, RES]) mkdirSync(d, { recursive: true }); };
const log = (s: string) => { ensureDirs(); const line = `${new Date().toISOString()} ${s}`; console.log(line); appendFileSync(LOG, line + "\n"); };
let _sb: ReturnType<typeof createClient> | null = null;
// 2026-11-15 作業員I（統括役の穴5）: 流す役の .env.local にサービスの鍵が無いと公開キーに落ち、exam_runs の書き込みが RLS で拒まれていた（runner-main.log「new row violates row-level security policy」）。
//   本番の調子を見る healthDb と同じ道（serviceKeyFrom: 環境のサービスの鍵 → .env.prod）で鍵を取る。どちらも無い時だけ公開キー（今まで通り）
const db = () => (_sb ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", serviceKeyFrom(process.env, () => { try { return readFileSync(".env.prod", "utf8"); } catch { return null; } }) || (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "")));
const readJson = <T>(f: string, d: T): T => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return d; } };
// 2026-12-24 作業員W2（台帳 #1588・#1606）: 空振りで確かめて既定 on にした関所と判定（EXAM_ADD_SKIP_EMPLOYEE・EXAM_SPLIT_ZERO_STOP・EXAM_VERDICT_UNMEASURABLE・scripts/lib/exam-queue-usable.ts）は、
//   傘 EXAM_QUEUE_USABLE=off で全部止まる。係の設定（config.json）の "queueUsable": "off" でも止まる（--add はどの作業ツリーの .env.local からも呼ばれる＝係と同じ置き場の1行で全部に効かせる）。env の名指しが先
{ const q = readJson<{ queueUsable?: string }>(CONFIG, {}).queueUsable; if (q && (process.env.EXAM_QUEUE_USABLE ?? "").trim() === "") process.env.EXAM_QUEUE_USABLE = String(q); }

export type ExamJob = {
  /** 2026-11-28 作業員L（#684）: --add の時の本番の余地の関所の答え（EXAM_ROOM_GATE・warn でも残す） */
  room?: { decision: string; why: string; mode: string };
  id: string; label: string; owner: string; switch: string; cwd: string; only: string; stage: string; repeat: number; env: Record<string, string>; createdAt: string; tries: number; /** 立ち上がりの失敗が続いた回数（2026-11-04） */ crashes?: number;
  /** 依頼で名指しした揺れる問題（③） */ flaky?: string[];
  /** 2026-11-07 統括役（弱い所 418・試験の統括ブレインの第1段）: 係が自動で足した守りの問題（1回だけ回す）・狙いの無い依頼の RAG の選びの数 */ guards?: string[]; selectN?: number;
  /** 2026-11-06 統括役（依頼そのものを削る）: 掘りの依頼（--dig）。回数は --repeat のまま（揺れる問題も増やさない）・外れた問題の確かめ直しもしない＝既定 on の判断に使わない */ dig?: boolean;
  /** 2026-11-15 作業員I: 本番のスイッチの組を env の下敷きに入れる（--prod-env） */ prodEnv?: boolean;
  /** 2026-12-12 作業員C（--follow-main）: 積んだ時に作業ツリーが origin/main そのもの＝流す前に origin/main へ早送りしてよい（exam-worktree-sync） */ followMain?: boolean;
  /** --pick=rag の時 brain-exam --select=rag に任せる（④） */ selectRag?: boolean;
  /** 2026-11-20: brain-exam の --after-aix-draft（none／hint・AIX の後の返信の下書き・前と今の両方に付く） */ afterAixDraft?: "none" | "hint";
  /** 2026-12-10 作業員C: brain-exam の --reply-hint-file（✨ の固定のヒント・問題id→文の json の絶対パス・前と今の両方に付く） */ replyHintFile?: string;
  /** 2026-11-21 作業員H（1晩1本）: 下書きまで回す問題（他はブレインまで）＝文の組の問題もブレインの答えを同じ回で使い回す */ draftIds?: string;
  /** brain-exam 以外の試験（"cmd"）。cmds はそれぞれ npx tsx --env-file=.env.local の後ろに付ける */ runner?: "brain-exam" | "cmd" | "tsc" | "tsc-remote"; /** tsc-gh: 作業ツリーの HEAD でなくこのコミットを点検（--rev・2026-12-11 作業員G） */ rev?: string; cmds?: string[];
  /** 2026-11-04 指揮役: AI を呼ばない読むだけの依頼（cmd だけ・--read-only）。2つ目の流す役（--remote）が試験と同時に流す */ readOnly?: boolean;
  /** 2026-11-04 (a)(b): 小さいほど先（既定 5）・1本の時間の上限（分・既定 EXAM_JOB_MAX_MIN=40） */ priority?: number; maxMin?: number;
  /** 夜だけ流す（JST 22〜9・重い全件の読み等・--night） */ nightOnly?: boolean;
  /** 2026-12-09 作業員L2代目: 狙いの問題（--eff・比べた問題の線 EXAM_COMPARE_LINE_EFF で使う） */ eff?: string[];
  /** 2026-12-07 作業員D: --force で積んだ依頼（係が流す直前の影の関所も越える） */ shadowForce?: boolean;
  /** 2026-12-24 作業員W2（#1669 ②）: --force で積んだ依頼（流す直前の材料の関所で止めない・行は書く） */ materialForce?: boolean;
  /** 2026-11-26: 昼（JST 8〜22時）でも流す DeepSeek の試験（--day-ok・統括役が付ける・examDayHoldWhy） */ dayOk?: boolean;
  /** 保留の理由（あれば流さない・手で外す） */ hold?: string;
  /** この時刻（ISO）より前は流さない（--not-before=2026-11-10T22:00+09:00） */ notBefore?: string;
  /** 急ぎ（--urgent）: 混雑の時間（平日 JST 10〜13・15〜19）でも流す（2026-11-06） */ urgent?: boolean;
  /** 2026-12-09 作業員L2: --probe=force＝probe の自動の飛ばし（EXAM_PROBE_AUTO_SKIP）を越えて必ず probe する */ probe?: "force";
  /** 費用の上限（--cap-usd・2026-11-06）: 流す時に EXAM_MAX_USD として渡す＝届いたら次の問題の前で止まる */ capUsd?: number;
  /** 終わったら知らせる相手（エージェントの id・--notify=）。無ければ exam-queue/config.json の notify[owner] */ notify?: string;
};

// ─── 関所 ───────────────────────────────────────────────────────────────
/** 本番の調子を読む鍵（2026-11-14 作業員F）: --env-file=.env.local には service_role が無く anon（3秒の上限・RLS）に落ちていた。
 *  見張りだけ .env.prod の service_role を使う（中身は表示しない）。db()（台帳の書き込み）は今のまま＝鍵が無い時は weakness-pending.jsonl に残す動きを変えない */
// 2026-12-24 W1: 型は SupabaseClient（app/lib/ops-anomaly-server.ts の opsAdminClient と同じ）。ReturnType<typeof createClient> だと表の型が never になり、ops_anomalies に書けない
let _healthSb: SupabaseClient | null = null;
const healthDb = () => (_healthSb ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  serviceKeyFrom(process.env, () => { try { return readFileSync(".env.prod", "utf8"); } catch { return null; } }) || (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ""),
  { auth: { persistSession: false } }));
/**
 * 2026-12-23 W2（統括役の頼み・exam_runs が 12/15〜12/22 に0行）: 係は立ち上げた時の env しか読まない＝後から .env.local に鍵を入れても、
 *   長く動く係（12/16 からの run-remote-1）は鍵なしのまま試験の結果を書けなかった（exam-conductor-core.serviceKeyRefresh の注）。
 *   鍵が env に無い時だけ、係の .env.local（process.cwd()）を読み直して env に入れ、公開の鍵で作り置いた DB の口を捨てる（次に呼ぶ時に鍵で作り直す）。
 *   鍵の中身はログに出さない。読み直した時は true
 */
let serviceKeyNoted = false;
/** 鍵が無くて晩の費用0の仕事を待たせている晩の鍵（同じ晩に何度も書かない・2026-12-23 統括役） */
let nightKeyWaitNoted: string | null = null;
function refreshServiceKey(where: string): boolean {
  const r = serviceKeyRefresh(process.env, () => { try { return readFileSync(".env.local", "utf8"); } catch { return null; } });
  if (!r.refreshed) return false;
  process.env.SUPABASE_SERVICE_ROLE_KEY = r.key;
  _sb = null; _healthSb = null;
  serviceKeyNoted = false;
  log(`  サービスの鍵を .env.local から読み直した（${where}・係 ${runnerNameOf(process.argv)}・pid ${process.pid}＝係を立ち上げた後に鍵が入った）`);
  return true;
}
/** 鍵が env にも .env.local にも無ければ、係ごとに1回だけ知らせる（ログ＋notify.jsonl の to=main）。鍵があれば true */
function serviceKeyPresentOrNotify(startedAt: string | null): boolean {
  refreshServiceKey("係の見回り");
  if (String(process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim() && process.env.SUPABASE_SERVICE_ROLE_KEY !== "invalid") return true;
  if (serviceKeyNoted) return false;
  serviceKeyNoted = true;
  const msg = serviceKeyMissingLine(runnerNameOf(process.argv), process.pid, startedAt, process.cwd());
  log(`  ⚠ ${msg}`);
  try { appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date().toISOString(), to: "main", owner: "係", label: `service-key-${runnerNameOf(process.argv)}`, msg }) + "\n"); } catch { /* 知らせを書けなくても止めない */ }
  return false;
}
/**
 * 2026-12-24 作業員W1（統括役の頼み・KB 9e0ef8e5）: 晩の費用0の仕事と毎朝の1枚を流す前の鍵の関所。
 *   仕事が使う名前（RUNNER_JOB_ENV_NAMES）が係の env か .env.local の行にあるかを名前だけで見る（値は取り出さない・表示も記録もしない）。
 *   無ければ流さず、印も付けず、同じ窓に1回だけ「鍵が無いので止めた（無い名前: …）」を係の記録・notify.jsonl・ops_anomalies（kind runner_env_missing）に残す
 *   （ops_anomalies は見張りの口 healthDb＝.env.prod の鍵で書く。書けなければ係の記録と notify.jsonl だけ）。名前が戻ったら開いている行を閉じる
 */
const envGateNoted = new Set<string>();
let envGateOpen: boolean | null = null; // null＝この係ではまだ見ていない（開いている行があれば閉じる）
function jobEnvGate(where: string, windowKey: string): boolean {
  const missing = missingJobEnvNames((() => { try { return readFileSync(".env.local", "utf8"); } catch { return null; } })(), process.env);
  if (!missing.length) {
    if (envGateOpen !== false) {
      envGateOpen = false;
      void resolveEnvGateAnomalies(healthDb()).catch(() => undefined);
    }
    return true;
  }
  envGateOpen = true;
  const k = `${where}|${windowKey}`;
  if (envGateNoted.has(k)) return false;
  envGateNoted.add(k);
  const line = envGateStopLine(where, missing);
  log(`  ⚠ ${line}`);
  try { appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date().toISOString(), to: "main", owner: "係", label: `env-gate-${runnerNameOf(process.argv)}`, msg: line }) + "\n"); } catch { /* 知らせを書けなくても止めない */ }
  const row = envGateAnomalyRow(where, runnerNameOf(process.argv), missing);
  void writeEnvGateAnomaly(healthDb(), row).catch((e: unknown) => log(`  鍵の関所: ops_anomalies に書けない（${String(e instanceof Error ? e.message : e).slice(0, 60)}）＝係の記録と notify.jsonl だけ`));
  return false;
}
/** 本番の調子: 直近10分の LLM の失敗（テストの行は除く）と cron の失敗。
 *  2026-11-14 作業員F: count exact をやめ、各々「上限＋1行」までの id だけ読む（判断は同じ・prodHealthVerdict） */
async function prodHealthy(): Promise<{ ok: boolean; why: string }> {
  const since = new Date(Date.now() - 10 * 60_000).toISOString();
  try {
    const max = Number(process.env.EXAM_PROD_FAIL_MAX ?? "5");
    const cap = prodHealthCap(max);
    const [llm, cron] = await Promise.all([
    // 12/11: 手元の実行（env local・local:*）が Claude を止めた記録（model test-blocked・status 0）は本番の失敗ではない。数えると試験が自分を止める（12/11 03:29〜 392件で係が止まった）
      healthDb().from("llm_usage_logs").select("id").gte("created_at", since).not("env", "like", "%test%").not("env", "like", "local%").not("route", "like", "script:%").or("status.gte.500,status.eq.0").limit(cap),
      healthDb().from("cron_run_logs").select("id").gte("started_at", since).eq("ok", false).limit(cap),
    ]);
    // 読めない時の扱いは前と同じ（どちらも 0 として数える）
    const nl = llm.error ? 0 : (llm.data ?? []).length, nc = cron.error ? 0 : (cron.data ?? []).length;
    return prodHealthVerdict(nl, nc, max);
  } catch (e) { return { ok: false, why: `本番の調子を読めない: ${String(e).slice(0, 80)}` }; }
}
// 2027-01-01 作業員W2（台帳 #2199・統括役 01/01 7時台「#2199 の印の出所は「ウ」」）: DeepSeek の残高の印（一番新しい印で決める・決め方は exam-queue-flow の dsStateOf）。
//   残高の口は lib（scripts/lib/ds-balance-read）だけが持つ（10分に1回まで・費用の見張りと同じ控え）＝係の本体に口の宛先を書かない。
//   llm_usage_logs の DeepSeek の 200／402 の一番新しい1行（6時間の窓・created_at と status だけ・status 0 の失敗は印にしない）は2分覚える。読めない時は印なし（止めない）
let dsRowMemo: { at: number; row: DsRow | null } | null = null;
let dsStateMemo: { at: number; p: Promise<DsState> } | null = null;
/** 係が流した DeepSeek を使う依頼の回（残高の読みに入っていない分の上限を次の関所で引く・係の中だけ・20本まで） */
const dsRuns: DsRun[] = [];
let dsOutNoted = false;
async function dsLastRowCached(nowMs = Date.now()): Promise<DsRow | null> {
  if (dsRowMemo && nowMs - dsRowMemo.at < 2 * 60_000) return dsRowMemo.row;
  let row: DsRow | null = null;
  try {
    const r = await healthDb().from("llm_usage_logs").select("created_at, status").ilike("model", "deepseek%").in("status", [200, 402])
      .gte("created_at", new Date(nowMs - 6 * 3_600_000).toISOString()).order("created_at", { ascending: false }).limit(1);
    const d = r.error ? undefined : ((r.data ?? [])[0] as { created_at?: unknown; status?: unknown } | undefined);
    row = d && typeof d.created_at === "string" ? { at: d.created_at, status: Number(d.status) } : null;
  } catch { row = null; }
  dsRowMemo = { at: nowMs, row };
  return row;
}
/** 1回りの中は同じ印（60秒覚える＝同じ回りの DeepSeek の依頼は同じ答え・残高の口は lib が10分に1回まで） */
function dsStateNow(nowMs = Date.now()): Promise<DsState> {
  if (dsStateMemo && nowMs - dsStateMemo.at < 60_000) return dsStateMemo.p;
  const p = (async () => {
    const [b, row] = await Promise.all([readDsBalance({ dir: join(examCacheRoot(), COST_WATCH_DIR), env: process.env }).catch(() => null), dsLastRowCached(nowMs)]);
    return dsStateOf(b?.readable ?? null, row);
  })();
  dsStateMemo = { at: nowMs, p };
  return p;
}
/** 係の関所の DeepSeek の残高切れ（止めない時 null）。初めて止めた時に1行と統括役への知らせ・開いた時に1行 */
async function dsBalanceHoldWhyNow(j: ExamJob): Promise<string | null> {
  const s = await dsStateNow();
  const why = dsBalanceHoldWhy(j, s, { runs: dsRuns, env: process.env });
  if (why && !dsOutNoted) {
    dsOutNoted = true;
    log(`  ⚠ ${why}`);
    try { appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date().toISOString(), to: "main", owner: j.owner, label: j.label, msg: `係の関所: ${why}` }) + "\n"); } catch { /* 知らせを書けなくても止めない */ }
  } else if (!why && dsOutNoted && s.kind !== "none") { dsOutNoted = false; log(`  DeepSeek の残高の印が開いた（${dsStateLine(s)}）＝DeepSeek を使う依頼を流す`); }
  return why;
}
/** tsc の依頼の関所: 試験と同時に流さない・tsc は1本ずつ・空きメモリが十分（既定 4500MB・EXAM_TSC_MIN_FREE_MB・11/03 指揮役: heap 8192 で流すため）。安い時間・本番の調子は見ない（LLM を呼ばない） */
function gateTsc(): { ok: boolean; why: string } {
  const pc = pcState();
  if (pc.tsc) return { ok: false, why: "tsc が動いている（1本ずつ）" };
  if (pc.exams > 0) return { ok: false, why: `試験が ${pc.exams}本動いている（tsc と同時に流さない）` };
  const minFree = Number(process.env.EXAM_TSC_MIN_FREE_MB ?? "4500");
  if (pc.free < minFree) return { ok: false, why: `空きメモリ ${pc.free}MB（tsc は ${minFree} 以上）` };
  return { ok: true, why: `空き ${pc.free}MB` };
}
/** 2026-12-06 作業員D: 今日（JST）の最後の Claude の回数（llm_usage_logs の env=local:final-claude・5分覚える・読めない時は null＝止めない） */
let fcUsed: { day: string; at: number; n: number | null } | null = null;
/**
 * 2026-12-24 作業員W2（台帳 #1625）: 晩の始め（JST 12時）からの試験の実際の呼び出しの額（llm_usage_logs の route が script: の行・llm-price の単価）。
 *   10分覚える。昼（JST 9〜22時）は読まない（重い読みをしない・昼の DeepSeek の試験は examDayHoldWhy で止まる）。読めない時は null＝止めない。
 *   created_at の窓を id の順に読むと表の頭から読み進めて statement timeout になる（12/23 reading-audit-weekly）＝先に created_at の索引で窓の最初の id を引く
 */
// 2026-12-25 作業員W2（#1680・竹内さんの決め 12/24 KB 061d883d）: usd は実の払い（Claude と DeepSeek）だけ。OpenAI の分は枠の余りの内（実の支払いが増えない・
//   月の線は W1 #1679 の試験の線）＝晩の上限には数えず、openaiUsd に別に持って記録に出す
// 2026-12-26 統括役（W1 #1790 の続き・W1 が触らずに残した1語）: 読む欄に request_id を足す＝バッチ（batch:<id>）の Claude を llm-price の
//   claudeUsageUsd が半額で数える（晩の上限は実の払い。バッチに出して直に戻った batchfb: と印なしは今まで通りの単価）
let nightActual: { start: number; at: number; usd: number | null; openaiUsd: number | null } | null = null;
async function nightActualUsdCached(nowMs = Date.now()): Promise<number | null> {
  const h = new Date(nowMs + 9 * 3600_000).getUTCHours();
  if (h >= 9 && h < 22) return null;
  const start = nightStartMs(nowMs);
  if (nightActual && nightActual.start === start && nowMs - nightActual.at < 10 * 60_000) return nightActual.usd;
  let usd: number | null = null, openaiUsd: number | null = null;
  try {
    const { addRow } = await import("../app/lib/llm-budget-route-server");
    const first = await db().from("llm_usage_logs").select("id").gte("created_at", new Date(start).toISOString()).order("created_at", { ascending: true }).limit(1);
    if (first.error) throw new Error(first.error.message);
    const firstId = Number(((first.data ?? []) as Array<{ id: number | string }>)[0]?.id ?? NaN);
    const acc = { claudeUsd: 0, openaiUsd: 0, deepseekUsd: 0 };
    let lastId = Number.isFinite(firstId) ? firstId - 1 : NaN, done = !Number.isFinite(firstId);
    for (let p = 0; p < 40 && !done; p++) {
      const { data, error } = await db().from("llm_usage_logs").select("id, created_at, model, input_uncached, cache_read, cache_write, cache_write_5m, cache_write_1h, output_tokens, request_id").gt("id", lastId).like("route", "script:%").order("id", { ascending: true }).limit(1000);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as Array<Parameters<typeof addRow>[1]>;
      for (const r of rows) { addRow(acc, r); lastId = Math.max(lastId, Number(r.id)); }
      if (rows.length < 1000) done = true;
    }
    usd = done ? Math.round((acc.claudeUsd + acc.deepseekUsd) * 100) / 100 : null; // 読み切れなければ止めない
    openaiUsd = done ? Math.round(acc.openaiUsd * 100) / 100 : null;
  } catch { usd = null; openaiUsd = null; }
  nightActual = { start, at: nowMs, usd, openaiUsd };
  return usd;
}
const nightActualNoted = new Set<string>();
/** 流す前の晩の実際の額の関所（EXAM_NIGHT_CAP_ACTUAL・段階で読む・既定 off＝記録だけ: exam-cache/gate-night-actual.jsonl に晩×依頼で1行）。on で越える時だけ理由を返す */
async function nightActualHoldWhy(j: ExamJob): Promise<string | null> {
  try {
    const actual = await nightActualUsdCached();
    if (actual == null) return null;
    // 見込みは晩の上限の数え（nightJobsForBudget）と同じ: planUsd → cap → 問題×回×1回の単価（問題の名指しが無ければ8問）
    const newUsd = budgetUsdOf({ state: "queued", planUsd: (j as ExamJob & { planUsd?: number | null }).planUsd ?? null, capUsd: j.capUsd ?? null, problems: String(j.only ?? "").split(",").filter(Boolean).length || 8, repeat: j.repeat, unitUsd: j.stage === "draft" ? DRAFT_USD_PER_REP : BRAIN_USD_PER_REP });
    const g = nightActualGate({ actualUsd: actual, newUsd, cap: nightCapUsd(), nowMs: Date.now() });
    const on = stagedOn("EXAM_NIGHT_CAP_ACTUAL", process.env, STAGE_OFF);
    const key = `${nightStartMs(Date.now())}|${j.label}`;
    if (!nightActualNoted.has(key)) {
      nightActualNoted.add(key);
      appendFileSync(join(examCacheRoot(), "gate-night-actual.jsonl"), JSON.stringify({ at: new Date().toISOString(), label: j.label, actualUsd: actual, openaiUsd: nightActual?.openaiUsd ?? null, newUsd: Number(newUsd.toFixed(4)), cap: nightCapUsd(), go: g.go, on }) + "\n");
      if (!g.go) log(`  晩の実際の額の関所（${on ? "on" : "記録だけ"}）: ${g.why}`);
    }
    return on && !g.go ? g.why : null;
  } catch { return null; }
}
/** 2026-12-07 作業員D: 影の比べの判定（直近7日・marked・error なし・その直しの行だけ）。読めなければ null（関所は止めない） */
async function loadShadowVerdicts(switches: string[]): Promise<ShadowVerdict[] | null> {
  // shadow_brain_runs は RLS が有効＝サービスの鍵が無い（公開キーの）時は 0行に見える → 「影の行なし」と言わずに読めないとして止めない
  if (!serviceKeyFrom(process.env, () => { try { return readFileSync(".env.prod", "utf8"); } catch { return null; } })) { log("  影の関所: サービスの鍵が無く影の行を読めない（止めない）"); return null; }
  try {
    const since = new Date(Date.now() - SHADOW_LINES.windowDays * 86_400_000).toISOString();
    const { data, error } = await healthDb().from("shadow_brain_runs").select("switch_name, provider, differs, outcome, created_at")
      .in("switch_name", switches).gte("created_at", since).eq("marked", true).is("error", null).limit(5000);
    if (error) return null;
    return shadowVerdictOf((data ?? []) as ShadowRunLite[]);
  } catch { return null; }
}
async function finalClaudeUsedTodayCached(): Promise<number | null> {
  const day = jstDayStartIso();
  if (fcUsed && fcUsed.day === day && Date.now() - fcUsed.at < 5 * 60_000) return fcUsed.n;
  let n: number | null = null;
  try {
    const { count, error } = await db().from("llm_usage_logs").select("id", { count: "exact", head: true })
      .eq("env", "local:final-claude").gte("created_at", day).ilike("model", "claude%").gt("status", 0).lt("status", 400);
    n = error ? null : (count ?? 0);
  } catch { n = null; }
  fcUsed = { day, at: Date.now(), n };
  return n;
}
/** 2027-01-01 作業員W2（台帳 #2196・#2117 の子）: 1回りの PC の測り（取りの輪が onePassMeasure で作って渡す・渡さなければ前の形の依頼ごとの測り） */
type GatePassMeasure = { pc: () => ReturnType<typeof pcState>; prod: () => Promise<{ ok: boolean; why: string }> };
async function gate(j?: ExamJob, m?: GatePassMeasure): Promise<{ ok: boolean; why: string }> {
  if (j?.hold) return { ok: false, why: `保留（${j.hold}）` };
  if (j?.notBefore && Date.now() < Date.parse(j.notBefore)) return { ok: false, why: `${j.notBefore} から` };
  if (j?.runner === "tsc" && process.env.EXAM_TSC_LOCAL === "on") return gateTsc();
  // tsc-remote: PC のメモリは使わない（GitHub Actions か Vercel のお試しの場所）＝門は「流す役が1本ずつ」と1日の上限だけ（2026-12-11 作業員G）
  if (j?.runner === "tsc-remote" || j?.runner === "tsc") return tscDailyGate(j);
  // 2026-11-04 指揮役: AI を呼ばない読むだけの依頼は試験の本数の門に入れない（夜だけの印は守る・DB の窓と上限は依頼の引数のまま）
  if (j?.runner === "cmd" && j.readOnly) { if (j.nightOnly) { const h = new Date(Date.now() + 9 * 3600_000).getUTCHours(); if (h >= 9 && h < 22) return { ok: false, why: "夜だけの依頼（JST 22〜9）" }; } return { ok: true, why: "読むだけ（AI を呼ばない・試験の門の外）" }; }
  if (j?.nightOnly) { const h = new Date(Date.now() + 9 * 3600_000).getUTCHours(); if (h >= 9 && h < 22) return { ok: false, why: "夜だけの依頼（JST 22〜9）" }; }
  // 2026-11-26 作業員L（統括役の決め・昼の試験が晩の関所の外で $161）: DeepSeek の試験は昼は流さない（tsc・読むだけ・OpenAI の試験・--day-ok は流す）
  { const dh = examDayHoldWhy(j, new Date(), process.env); if (dh) return { ok: false, why: dh }; }
  // 2026-11-26 作業員L（台帳 #799 ①）: この晩の煙の1問でブレインの呼び出しが届かなかった印があれば、試験の依頼を流さない（tsc・読むだけは流す）
  { const sh = smokeHoldWhy(j, readJson<SmokeMark | null>(join(MARKS, SMOKE_MARK_FILE), null), Date.now(), process.env); if (sh) return { ok: false, why: sh }; }
  // 2026-12-06 作業員D（統括役の頼み・12/05 の晩は先頭の Claude の組が上限で止まり晩が流れなかった）: 最後の Claude の組は、今日（JST）の回数＋この組の回数が
  //   上限を超えるなら JST の日付が変わるまで後ろに回す（依頼だけの理由＝後ろの依頼は流す）。止める EXAM_FINAL_CLAUDE_DAY_HOLD=off
  if (j && j.runner === "brain-exam" && isFinalClaudeEnv(j.env) && finalClaudeDayHoldOn(process.env)) {
    const ids0 = String(j.only ?? "").split(",").filter(Boolean);
    const planned = ids0.length ? finalClaudeRunPlan(ids0, j.repeat).calls : 0;
    const why = finalClaudeDayHoldWhy({ used: await finalClaudeUsedTodayCached(), planned, max: finalClaudeDailyMax({ ...process.env, ...j.env }), nowMs: Date.now() });
    if (why) return { ok: false, why };
  }
  // 2026-11-10 作業員8（D3 漏れの番人）: 近い番の答えの漏れの印があれば試験を止める（exam-near-resolve が置く・確かめて消すまで）
  if (existsSync(join(ROOT, LEAK_STOP_FILE)) && (process.env.EXAM_NEAR_LEAK_GUARD ?? "").trim().toLowerCase() !== "off") {
    if (!leakNoted) { leakNoted = true; appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date().toISOString(), to: "main", owner: j?.owner ?? "?", label: j?.label ?? "", msg: `漏れの番人: exam-queue/${LEAK_STOP_FILE} がある＝試験を止めた（近い番の答えに元の番）` }) + "\n"); log(`  📣 知らせる: to=main 漏れの番人で試験を止めた（exam-queue/${LEAK_STOP_FILE}）`); }
    return { ok: false, why: `漏れの番人（exam-queue/${LEAK_STOP_FILE} を確かめて消す）` };
  }
  // 2026-11-06 作業員8（統括役の了承）: 急ぎの依頼（--urgent）だけ混雑の時間でも流す（倍の時間の費用は 11/05 に $23・試験の 30%）
  if (!cheapNow() && !(j as { urgent?: boolean } | null)?.urgent) return { ok: false, why: "DeepSeek の混雑の時間（平日 10〜13・15〜19・急ぎなら --urgent）" };
  // 2027-01-01 作業員W2（台帳 #2199・統括役 01/01 7時台「402（残高切れ）は PC 全体の理由の1つにする（DeepSeek を使う依頼は止め、OpenAI だけの依頼は流す）」）:
  //   DeepSeek を使う依頼は 残高 ＜ max($1, この依頼の上限) なら流さない（途中で切れる回を始めない・01/01 06:28 JST の rt-on-1231 は32分すべて失敗）。PC の測りより先に見る。
  //   理由の頭は「DeepSeek の残高切れ」＝取りの輪の dsBlocked が後ろの DeepSeek の依頼を止める（OpenAI だけの依頼・tsc・読むだけは流す）。止める EXAM_DS_BALANCE_GATE=off
  if (j && dsBalanceGateOn(process.env) && usesDeepSeekJob(j)) { const dw = await dsBalanceHoldWhyNow(j); if (dw) return { ok: false, why: dw }; }
  const pc = m ? m.pc() : pcState(); // 2027-01-01 作業員W2（#2196 ②）: 同じ回りの依頼は同じ値で決める（12/31 16:09Z の「待つ」は 972／937／923MB を1回りで別々に読んだ）
  if (pc.tsc) return { ok: false, why: "tsc が動いている" };
  if (pc.exams >= maxExamsNow()) return { ok: false, why: `試験が ${pc.exams}本（上限 ${maxExamsNow()}）` };
  const minFree = Number(process.env.EXAM_MIN_FREE_MB ?? "1000");
  if (pc.free < minFree) return { ok: false, why: `空きメモリ ${pc.free}MB（${minFree} 未満）` };
  // 2026-12-24 作業員W2（#1625・統括役「1晩 $10 の上限は、その日の実際の呼び出しの合計で見る」）: 流す前に晩の実際の額＋この依頼の見込み（既定 off＝記録だけ）
  if (j && (!j.runner || j.runner === "brain-exam")) { const na = await nightActualHoldWhy(j); if (na) return { ok: false, why: na }; }
  const h = await (m ? m.prod() : prodHealthy());
  return h.ok ? { ok: true, why: `${h.why}・空き ${pc.free}MB` } : h;
}

// ─── 順番待ち ───────────────────────────────────────────────────────────
const skippedNonJobs = new Set<string>();
/** 営業時間（JST 9〜22時）は試験のレーンを1本に（止める EXAM_BIZ_ONE_LANE=off・弱い所 357） */
/** 営業時間のレーンの数（平日 1・土日 2・営業時間の外 null）。exam-plan.bizLanes */
function businessHoursLane(now = new Date()): number | null { return bizLanes(now, process.env); }
function readJobs(): Array<ExamJob & { file: string }> {
  ensureDirs();
  // 2026-11-05 作業員8: 依頼の形でない .json（印・壊れたファイル）は拾わずに飛ばす（落ちない・1回だけ知らせる）
  const out: Array<ExamJob & { file: string }> = [];
  for (const f of readdirSync(ROOT).filter((x) => x.endsWith(".json") && x !== "config.json" && x !== "scene-map.json")) {
    let j: unknown = null; try { j = JSON.parse(readFileSync(join(ROOT, f), "utf8")); } catch { /* 壊れた・書きかけ */ }
    if (!isExamJobShape(j)) { if (!skippedNonJobs.has(f)) { skippedNonJobs.add(f); log(`  ⚠ 依頼の形でないファイルを飛ばす: ${f}（係の列のフォルダに印を置かない・点検表 18）`); } continue; }
    // 2026-11-18 作業員H: createdAt が数の依頼（手で書いた等）も ISO の文字に直して読む（並べ替えで係が落ちない・exam-conductor-core.createdAtIso）
    out.push({ ...(j as ExamJob), createdAt: createdAtIso((j as { createdAt?: unknown }).createdAt), file: join(ROOT, f) });
  }
  // 2026-11-21 作業員H: 24時間以上待っている依頼は1回だけ知らせる（積んだ人と統括役へ・notify.jsonl）。順番は待った時間で priority が下がる（compareJobs・EXAM_JOB_AGING）
  const now = Date.now();
  for (const j of out) {
    if (j.file.endsWith(".claimed") || !longWaiting(j, now) || longWaitNoted.has(j.label)) continue;
    longWaitNoted.add(j.label);
    const h = Math.round((now - Date.parse(j.createdAt)) / 3600_000);
    const msg = `${j.label} が ${h}時間 待ち（priority ${j.priority ?? 5} → 待った分で ${effectivePriority(j, now)}）。急ぎなら --priority を下げて積み直すか、要らなければ withdrawn へ`;
    for (const to of [...new Set([j.notify ?? cfg().notify?.[j.owner] ?? "", "main"])].filter(Boolean)) appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date().toISOString(), to, owner: j.owner, label: j.label, msg }) + "\n");
    log(`  ⏳ 長い待ち: ${msg}`);
  }
  return out.sort((a, b) => compareJobs(a, b));
}
const longWaitNoted = new Set<string>();
/** 2026-12-26 統括役（台帳 #1829）: 積む依頼の晩の上限は、その依頼が流れる晩で見る（exam-cost-gate.nightAtMs・読めない時は今まで通り今の時刻） */
function gateNowMsOf(job: { createdAt: string; nightOnly?: boolean; notBefore?: string }): number {
  const t = nightAtMs(job);
  return Number.isFinite(t) ? t : Date.now();
}
/** 2026-12-26 統括役（#1707・竹内さんの決め a42e7458）: 積む前の関所の「本物の外れの表の取り分」（realmiss-auto.realmissReserveUsd・読めない時は 0＝今まで通り） */
const NO_RESERVE = { usd: 0, why: "", note: "" } as const;
async function realmissReserveFor(job: { label: string; createdAt: string; nightOnly?: boolean; notBefore?: string }): Promise<{ usd: number; why: string; note: string }> {
  try {
    const RA = await import("./lib/realmiss-auto");
    const { nightKeyOf } = await import("./lib/exam-night-jobs");
    const key = nightKeyOf(gateNowMsOf(job));
    const names = (d: string) => { try { return readdirSync(d); } catch { return [] as string[]; } };
    const r = RA.realmissReserveUsd({ label: job.label, nightKey: key, nowMs: Date.now(), env: process.env, names: [...names(ROOT), ...names(DONE), ...names(RES), ...names(join(ROOT, "withdrawn"))], mark: RA.readRealmissMark(examCacheRoot(), key) });
    return { ...r, note: r.usd > 0 ? `（本物の外れの表の取り分 $${r.usd.toFixed(2)} を先に引いた上限・${r.why}・竹内さんの決め a42e7458・止める EXAM_REALMISS_RESERVE=off）` : "" };
  } catch (e) { return { usd: 0, why: `数えられない（${e instanceof Error ? e.message.slice(0, 60) : String(e)}）`, note: "" }; }
}
const capAfterReserve = (rr: { usd: number }): number | null => { const c = nightCapUsd(); return c == null ? null : Math.max(0, c - rr.usd); };
/** 流す晩の時刻（gateNowMsOf と同じ・null の欄を持つ QueueJobLite のまま読む） */
const liteNightMs = (j: QueueJobLite): number => { const t = nightAtMs(j); return Number.isFinite(t) ? t : Date.now(); };
/**
 * 2026-12-31 作業員W2（台帳 #1918 ①）: 表の2組を積む前に晩の残りを数える上限（--add の関所と同じ数え・表の依頼そのものは表の取り分 0）。
 *   晩の上限（cmd を数える時・数える額のある組だけ）と、OpenAI を使う組なら試験の OpenAI の晩（#1953）。小さい方を選ぶのは realmiss-auto.pairLeftOf（数える上限が無ければ null＝今まで通り）
 */
function tablePairLeftParts(jobs: ReadonlyArray<QueueJobLite>): Array<RealmissLeftPart | null> {
  const t = jobs.length ? liteNightMs(jobs[0]) : Date.now();
  const cap = nightCapUsd(), oaCap = examOpenaiNightCapUsd();
  const night = cap != null && nightCapCmdOn() && jobs.some((j) => cmdJobPlanUsd(j, { unitUsd: BRAIN_USD_PER_REP, draftUnitUsd: DRAFT_USD_PER_REP }).usd > 0)
    ? { name: "晩の上限", capUsd: cap, usedUsd: nightBudgetGate(nightJobsForBudget(), 0, t, cap).usedUsd } : null;
  const oa = oaCap != null && jobs.some((j) => isOpenaiNightJob(j))
    ? { name: "試験の OpenAI の晩", capUsd: oaCap, usedUsd: nightBudgetGate(openaiJobsForBudget(), 0, t, oaCap).usedUsd } : null;
  return [night, oa];
}
/**
 * 2026-12-31 作業員W2（台帳 #1918 ②・統括役 12/31 03:42「係が直接書く夜の基準も、同じ関所（表の取り分を先に引いた上限）を通す」）:
 *   夜の基準（night-base-<日>・--add を通らない）を --add の cmd の関所と同じ数え（cmdJobPlanUsd・流す晩・表の取り分）で晩の残りに収める。
 *   入る＝そのまま・入らない＝上限を残りに縮める・縮めても小さすぎる＝積まない（自動で積む物は越えて積まない＝#1953 の OpenAI の目と同じ）。
 *   12/30 の晩は 21時の夜の基準 $1.64（上限 $12）が関所を通らずに入り、表の2組の残りを削った。数えられない時は今まで通り積む（止めない）
 */
async function nightBaseFitOf(job: Record<string, unknown>): Promise<{ go: boolean; job: Record<string, unknown>; why: string }> {
  try {
    if (!nightCapCmdOn()) return { go: true, job, why: "" };
    const RA = await import("./lib/realmiss-auto");
    const lite: QueueJobLite = {
      label: String(job.label ?? ""), createdAt: createdAtIso(job.createdAt as unknown), runner: "cmd",
      cmds: Array.isArray(job.cmds) ? (job.cmds as unknown[]).map(String) : [], capUsd: typeof job.capUsd === "number" ? job.capUsd : null,
      env: (job.env ?? null) as Record<string, string> | null, readOnly: job.readOnly === true, nightOnly: job.nightOnly === true, notBefore: typeof job.notBefore === "string" ? job.notBefore : null,
    };
    const p = cmdJobPlanUsd(lite, { unitUsd: BRAIN_USD_PER_REP, draftUnitUsd: DRAFT_USD_PER_REP });
    if (!(p.usd > 0)) return { go: true, job, why: "" };
    const rr = await realmissReserveFor({ label: lite.label, createdAt: lite.createdAt, ...(lite.nightOnly ? { nightOnly: true } : {}), ...(lite.notBefore ? { notBefore: lite.notBefore } : {}) });
    const capR = capAfterReserve(rr);
    const used = capR == null ? 0 : nightBudgetGate(nightJobsForBudget(), 0, liteNightMs(lite), capR).usedUsd;
    const fit = RA.autoJobFitOf({ countUsd: p.usd, capUsd: lite.capUsd, leftUsd: capR == null ? null : capR - used });
    const why = `夜の基準の晩の上限（#1918 ②）: ${fit.why}${capR != null ? `（上限 $${capR.toFixed(2)}${rr.usd > 0 ? `＝本物の外れの表の取り分 $${rr.usd.toFixed(2)} を先に引いた` : ""}−この晩に数えた依頼 $${used.toFixed(2)}）` : ""}`;
    if (!fit.go) return { go: false, job, why };
    return { go: true, job: fit.shrunk ? { ...job, capUsd: fit.capUsd } : job, why };
  } catch (e) { return { go: true, job, why: `夜の基準の晩の上限を数えられない（${e instanceof Error ? e.message.slice(0, 60) : String(e)}・今まで通り積む）` }; }
}
/** 晩の上限を数える依頼: 列の待ち（.json・.claimed）と済み（done）。tsc は数えない。cmd は 2026-12-24 W2 から数える（exam-cost-gate.nightJobOf・止める EXAM_NIGHT_CAP_CMD=off）。
 *  2026-11-21 作業員H: 済んだ依頼は結果の実際の費用（results/<label>.json の usd）・流れている／待っている依頼は見込み（planUsd → cap → 問題×回×$0.03）。
 *  旧は cap の合計で数え、実際 約 $2 の晩が $19.80 と数えられた（exam-cost-gate.budgetUsdOf） */
function nightJobsForBudget(): NightJob[] {
  const out: NightJob[] = [];
  const cmdOn = nightCapCmdOn();
  const read = (dir: string, done: boolean) => {
    let fs: string[] = []; try { fs = readdirSync(dir); } catch { return; }
    for (const f of fs) {
      if (!/\.json(\.claimed)?$/.test(f) || f === "config.json" || f === "scene-map.json" || f === "prod-env.json") continue;
      let j: (ExamJob & { planUsd?: number }) | null = null; try { j = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { continue; }
      if (!j || (j.runner && j.runner !== "brain-exam" && j.runner !== "cmd")) continue;
      const res: { usd?: string | number; usdOpenai?: string | number | null } = done ? readJson<{ usd?: string | number; usdOpenai?: string | number | null }>(join(RES, `${j.label}.json`), {}) : {};
      // 2026-12-25 作業員W2（#1680・KB 061d883d）: 済んだ依頼の費用から OpenAI の分（余りの内）を引いて晩の上限（Claude と DeepSeek）で数える。
      //   見込みと実際の比（actualRatioOf）の実際も同じ実の払い（見込みの単価は Claude と DeepSeek で作った物＝OpenAI の分を入れると比が上がり実の上限が狭まる）
      const realRes = done ? realPartUsd(res.usd, res.usdOpenai) : null;
      const st = done ? "done" as const : f.endsWith(".claimed") ? "running" as const : "queued" as const;
      // 2026-12-31 作業員W2（#2037）: 結果に OpenAI の分の欄がある（cmd は 12/31 から書く）時だけ、OpenAI の目の cmd も実の払いを数える（realSplit）。欄の無い前の結果は今まで通り
      const nj = nightJobOf({ ...j, createdAt: createdAtIso(j.createdAt as unknown) }, st, realRes, { unitUsd: BRAIN_USD_PER_REP, draftUnitUsd: DRAFT_USD_PER_REP, cmdOn, realSplit: done && resultHasOpenaiSplit(res) });
      // 2027-01-01 作業員W1（台帳 #2192）: 済んで額が読めない依頼は、係の out.log で 0 と読めた時だけ 0（読めない時は今まで通り見込み・上限）
      const njz = zeroReadNightJob(nj, done && realRes == null && doneZeroReadAt(j.label, res, j));
      if (njz) out.push(njz);
    }
  };
  read(ROOT, false); read(DONE, true);
  return out;
}
/** 2027-01-01 作業員W1（台帳 #2192・統括役 01/01 03:4x）: 済んだ依頼が「0 と読めた」か（exam-cost-gate.doneZeroReadFor）。
 *  係の out.log（results/<label>.out.log）を読むのは、結果の json の額が両方読めず・終わりの番号が全部 0・流す晩が前の晩の始まり以降の物だけ。読めない時は false */
function doneZeroReadAt(label: string, res: { usd?: unknown; usdOpenai?: unknown; codes?: unknown; code?: unknown } | null, job: { createdAt: unknown; notBefore?: string; nightOnly?: boolean }): boolean {
  const nightAt = nightAtMs({ createdAt: createdAtIso(job.createdAt), notBefore: job.notBefore ?? null, nightOnly: job.nightOnly ?? null });
  return doneZeroReadFor(res, nightAt, Date.now(), () => { try { return readFileSync(join(RES, `${label}.out.log`), "utf8"); } catch { return null; } });
}
/**
 * 2026-12-28 統括役（台帳 #1953・竹内さんの決め d2c52b34「試験のopenai１日１０ドルまで」・正本 exam-budget-canon）:
 *   OpenAI の晩の上限を数える依頼（列の待ち・流れている・済み）。OpenAI を使う依頼は上限（済みは結果の OpenAI の額）・
 *   使わない依頼も済んだ物の OpenAI の分（余りの道）を数える（exam-cost-gate.openaiNightJobOf）
 */
function openaiJobsForBudget(): NightJob[] {
  const out: NightJob[] = [];
  const read = (dir: string, done: boolean) => {
    let fs: string[] = []; try { fs = readdirSync(dir); } catch { return; }
    for (const f of fs) {
      if (!/\.json(\.claimed)?$/.test(f) || f === "config.json" || f === "scene-map.json" || f === "prod-env.json") continue;
      let j: ExamJob | null = null; try { j = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { continue; }
      if (!j || (j.runner && j.runner !== "brain-exam" && j.runner !== "cmd")) continue;
      const res = done ? readJson<{ usd?: string | number; usdOpenai?: string | number | null }>(join(RES, `${j.label}.json`), {}) : null;
      const st = done ? "done" as const : f.endsWith(".claimed") ? "running" as const : "queued" as const;
      // 2027-01-01 作業員W1（台帳 #2192）: 済んで結果の json の額が両方読めない依頼は、係の out.log で 0 と読めた時だけ 0（読めない時は今まで通り上限）
      const nj = openaiNightJobOf({ ...(j as unknown as QueueJobLite), createdAt: createdAtIso(j.createdAt as unknown) }, st, res, done && doneZeroReadAt(j.label, res, j));
      if (nj) out.push(nj);
    }
  };
  read(ROOT, false); read(DONE, true);
  return out;
}
/** OpenAI を使う依頼を積む時の関所の決め（純に近い・列を読むだけ）。go＝積める・why＝1行。OpenAI を使わない依頼は null */
function openaiAddGateOf(job: ExamJob, newCapUsd?: number): { go: boolean; why: string; leftUsd: number | null } | null {
  const lite = { ...(job as unknown as QueueJobLite), createdAt: createdAtIso(job.createdAt as unknown) };
  if (!isOpenaiNightJob(lite)) return null;
  const cap = examOpenaiNightCapUsd();
  const mine = newCapUsd ?? job.capUsd ?? CMD_LINE_DEFAULT_USD;
  if (cap == null) return { go: true, why: "試験の OpenAI の晩の上限なし（EXAM_OPENAI_NIGHT_CAP_USD=off）", leftUsd: null };
  // 2027-01-02 作業員W2（出口の鎖④・統括役 01/02「realmissReserveFor と同じ形・1か所で呼ぶ」）: まだ列に無い最後の確かめ（控えの積み直す物）の取り分を先に引いた上限で数える
  //   （12/31 の晩は最後の確かめ2本が $9.61＋$0.60 ＞ $10 で断られた）。fin- の依頼そのものは取り分 0・読めない時は 0・止める FINAL_CHECK_RESERVE=off
  const ls = (d: string) => { try { return readdirSync(d); } catch { return [] as string[]; } };
  const fr = finalCheckReserveFor({ label: job.label, nightMs: gateNowMsOf(job), env: process.env, names: [...ls(ROOT), ...ls(DONE), ...ls(RES)], cacheRoot: examCacheRoot() });
  const capR = Math.max(0, cap - fr.usd);
  const g = nightBudgetGate(openaiJobsForBudget(), mine, gateNowMsOf(job), capR);
  return { go: g.go, why: `試験の OpenAI の晩（d2c52b34）: ${g.why}${fr.note}`, leftUsd: Math.max(0, capR - g.usedUsd - mine) };
}
/** 積む時: OpenAI を使う依頼に上限が無ければ積まない・今夜の OpenAI の依頼の上限の合計＋この依頼の上限が晩の上限を越えたら積まない（--force で越える） */
function openaiAddGate(job: ExamJob): void {
  const miss = openaiCapMissing({ ...(job as unknown as QueueJobLite), createdAt: createdAtIso(job.createdAt as unknown) });
  if (miss && !flag("force")) throw new Error(`積まない（OpenAI の上限なし）: ${miss}（それでも積む時は --force＝1行 ${CMD_LINE_DEFAULT_USD} で数える）`);
  const g = openaiAddGateOf(job);
  if (!g) return;
  if (!g.go && !flag("force")) throw new Error(`積まない（${g.why}）。上限を小さくするか次の晩へ。統括役に知らせる・急ぎなら --force`);
  log(`  ${g.why}${g.leftUsd != null ? `・積んだ後の残り ${g.leftUsd.toFixed(2)}` : ""}${!g.go ? "（--force で越えて積む）" : ""}`);
}
/**
 * 回数の計画（実際に流す時と、積む時の見込みの1行で同じ物を使う）。2026-11-06 統括役（P0 8805bd74・作業員9 の EXAM_FLAKY_REPS=1 の依頼が見込み3回分 $0.18 のまま出た）:
 *   EXAM_FLAKY_REPS・EXAM_STABLE_REPS は依頼の --env を先に、無ければ係の env を読む。普通の問題は依頼の --repeat、揺れる問題は揺れの回数、安定は安定の回数
 */
export function jobRepsPlan(j: Pick<ExamJob, "cwd" | "repeat" | "flaky" | "env" | "dig" | "guards">, ids: string[]): ReturnType<typeof repsPlan> {
  // 2026-12-05 作業員L 2代目: 最後の Claude の確かめ（LLM_TEST_FINAL_CLAUDE=1）は揺れ・安定で回数を変えず依頼の repeat のまま（12/04 の4組が ×4 で20回の止めに当たった）
  if (isFinalClaudeEnv(j.env)) return { reps: finalClaudeRunPlan(ids, j.repeat).reps, flaky: [], stable: [] };
  if (j.dig) return { reps: Object.fromEntries(ids.map((id) => [id, Math.max(1, j.repeat)])), flaky: [], stable: [] };
  // 守りの問題は1回（11/07 統括役）
  if (j.guards?.length) { const g = new Set(j.guards); const rest = jobRepsPlanCore(j, ids.filter((id) => !g.has(id))); return { ...rest, reps: { ...rest.reps, ...Object.fromEntries(ids.filter((id) => g.has(id)).map((id) => [id, 1])) } }; }
  return jobRepsPlanCore(j, ids);
}
function jobRepsPlanCore(j: Pick<ExamJob, "cwd" | "repeat" | "flaky" | "env">, ids: string[]): ReturnType<typeof repsPlan> {
  const ev = (k: string) => (j.env?.[k] ?? process.env[k]);
  const sr = ev("EXAM_STABLE_REPS");
  return repsPlan(ids, (id) => readObs(id), { hashesOf: problemHashesOf(j.cwd), normal: j.repeat, flakyReps: Number(ev("EXAM_FLAKY_REPS") ?? "4"), forced: j.flaky, model: "deepseek", stableReps: sr === "off" ? undefined : Number(sr ?? "1") });
}

/**
 * 前（main の答え）を作り直す問題の見込み。2026-11-06 統括役（sce-on2・on2-brainask）: 積む時と流す時の両方で使う（流す時は main が進んでいる事がある）。
 *   夜の基準（30時間以内）があれば夜の基準に無い問題だけ、無ければ今の origin/main の版の置き場に前の答えが無い問題
 */
export function predictNeedsBase(cwd: string, ids: string[], o: { fetch?: boolean } = {}): string[] {
  try {
    if (o.fetch) { try { execFileSync("git", ["-C", cwd, "fetch", "-q", "origin", "main"], { stdio: "ignore", timeout: 30_000 }); } catch { /* 取れなければ手元の origin/main で見込む */ } }
    const B = join(examCacheRoot(), "brain-exam-baseline");
    const head = execFileSync("git", ["-C", cwd, "rev-parse", "origin/main"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    // 夜の基準（30時間以内）があれば、昼の依頼の前はそれを使う（外れた問題だけ確かめ直す）＝前を作るのは夜の基準に無い問題だけと見込む
    const nights = readdirSync(B).filter((f) => /^nightly-base-.*\.json$/.test(f)).map((f) => readJson<{ at?: string; problems?: string[]; commit?: string } | null>(join(B, f), null)).filter((x): x is { at: string; problems: string[]; commit?: string } => !!x?.at && Array.isArray(x.problems) && Date.now() - Date.parse(x.at) < 30 * 3_600_000)
      // 依頼の作業ツリーが夜の基準の commit を含まない時は、brain-exam も夜の基準を使わない（decideBasePin）
      .filter((x) => { if (!x.commit) return true; try { execFileSync("git", ["-C", cwd, "merge-base", "--is-ancestor", x.commit, "HEAD"], { stdio: "ignore" }); return true; } catch { return false; } });
    if (nights.length) { const have = new Set(nights.flatMap((x) => x.problems)); return ids.filter((id) => !have.has(id)); }
    return needsBaseIds(ids, { mainCommit: head || null, versionKeys: readJson<Record<string, string>>(join(B, "version-keys.json"), {}),
      dirsByKey: (key) => readdirSync(B).filter((d) => d.startsWith(`v-${key}-`)).map((d) => readdirSync(join(B, d)).filter((f) => f.endsWith(".json") && f !== "config.json").map((f) => f.replace(/\.json$/, ""))) });
  } catch { return [] as string[]; }
}

/** 重なりを見る依頼: 列の待ち（.json・.claimed）と、直近 hours 時間に済んだ依頼（done の更新時刻） */
function overlapJobs(hours: number): OverlapJob[] {
  const out: OverlapJob[] = [], since = Date.now() - hours * 3_600_000;
  for (const [d, state] of [[ROOT, "待ち"], [DONE, "済み"]] as const) {
    let fs: string[] = []; try { fs = readdirSync(d); } catch { continue; }
    for (const f of fs) {
      if (!/\.json(\.claimed)?$/.test(f) || f === "config.json") continue;
      const p = join(d, f);
      if (state === "済み") { try { if (statSync(p).mtimeMs < since) continue; } catch { continue; } }
      const j = readJson<Record<string, unknown> | null>(p, null);
      if (j && isExamJobShape(j)) out.push({ ...(j as OverlapJob), state });
    }
  }
  return out;
}
/** 弱い所の行（読むだけ・195行ほど・5秒で諦める＝積むのは止めない） */
async function weakRows(): Promise<WeakRow[]> {
  try {
    const q = db().from("brain_weaknesses").select("id, status, title, symptom, root_cause, evidence").neq("status", "fixed").limit(1000);
    const r = await Promise.race([q, new Promise<null>((res) => setTimeout(() => res(null), 5000))]);
    return ((r as { data?: WeakRow[] } | null)?.data ?? []) as WeakRow[];
  } catch { return []; }
}

/** 依頼の作業ツリーの重点（差分 → 場面と段）。決められず差分が試験に効く時だけ DeepSeek（flash）で1回読む。読めなければ null（今まで通り） */
async function focusOfJob(cwd: string, spec: FocusSpec[], switchName: string): Promise<Focus | null> {
  try {
    const d = await diffMaterial(null, cwd, { maxChars: 8000 });
    const sceneMap = { ...readJson<FocusSceneMap>(join(cwd, "scripts/brain-exam/scene-map.json"), {}), ...readJson<FocusSceneMap>(SCENE_MAP, {}) };
    const stage = d.cls === "brain" || d.cls === "none" ? "brain" as const : "draft" as const;
    const f = focusOf({ diffText: d.diffText, sceneMap, spec, stage, switchName });
    if (f.types.length || f.ids.length || d.cls === "none" || !d.diffText.trim() || (process.env.EXAM_FOCUS_LLM ?? "").trim().toLowerCase() === "off") return f;
    const known = new Set(spec.map((p) => p.type));
    const tally = newTally();
    const txt = await callConductorLlm("diff-reader", FLASH_MODEL, "あなたは試験の係。コードの差分を読んで、壊れうる場面（下の型の一覧から最大3つ）を JSON {\"types\":[...]} だけで答える。", `型の一覧: ${[...known].join("、")}

差分（足した行・消した行）:
${d.diffText}`, tally, { maxTokens: 200 });
    const types = parseFocusTypes(txt, known);
    if (types.length) return { ...f, types, why: `DeepSeek が差分を読んだ（$${tally.usd.toFixed(4)}）` };
    return f;
  } catch { return null; }
}

/** 2026-12-09 作業員C: 書く直前に、順番待ち・流れている依頼と二重でないかを見る（同じラベルの元／同じスイッチ・env・問題・作業ツリー）。わざとは --dup-ok */
function dupGuardBeforeWrite(job: ExamJob): void {
  if (flag("dup-ok")) return;
  const queued = readdirSync(ROOT).filter(isQueuedJobFile).map((file) => ({ file, job: readJson<QueuedJobLite>(join(ROOT, file), {}) }));
  const hit = findDuplicateJob({ label: job.label, switch: job.switch, env: job.env, only: job.only, cwd: job.cwd, runner: job.runner ?? null }, queued);
  if (hit) throw new Error(duplicateJobLine(hit));
}

async function addJob(): Promise<void> {
  ensureDirs();
  if (flag("prod-env")) await ensureProdEnv();
  const env = Object.fromEntries(arg("env").split(",").filter(Boolean).map((kv) => { const i = kv.indexOf("="); return [kv.slice(0, i), kv.slice(i + 1)]; }));
  const cwd = arg("cwd", process.cwd());
  const label = arg("label") || `job-${Date.now()}`;
  // 2026-12-09 作業員C（統括役の頼み・12/09 03:02Z に on3d が2つの予約から同時に積まれ2組できた）: 同じラベルの元を今ほかの --add が積んでいれば断る
  //   （scripts/lib/exam-dup-guard.ts・印は exam-queue/adding/・プロセスの終わりに消す）。書く直前にも順番待ち・流れている依頼と突き合わせる（下の dupGuardBeforeWrite）
  if (!flag("dup-ok")) {
    const release = acquireAddLock(ROOT, dupBaseLabelOf(label));
    if (!release) throw new Error(`積まない（二重）: 同じラベルの元「${dupBaseLabelOf(label)}」を今ほかの --add が積んでいる（exam-queue/adding/ の印・20分で古いとみなす）。わざとなら --dup-ok`);
    process.on("exit", release);
  }
  // 2026-11-21 作業員H（統括役）: env の名前の突き合わせ（コードが読まない名前なら積まない・scripts/lib/exam-env-check.ts）。
  //   runner=cmd の --cmd の中の --switch=NAME=値（exam-aix-text 等）も同じに見る
  const cmdSwitches = Object.fromEntries(argsOf("cmd").flatMap((c) => [...c.matchAll(/--switch=([A-Za-z_][A-Za-z0-9_]*)=(\S*)/g)].map((m) => [m[1], m[2]])));
  if (Object.keys(env).length || Object.keys(cmdSwitches).length) {
    const c = checkEnvNames({ ...env, ...cmdSwitches }, appReaders(cwd));
    if (c.unread.length) {
      if (!flag("allow-unread-env")) throw new Error(formatUnread(c, cwd));
      console.warn(`⚠ ${formatUnread(c, cwd)}（--allow-unread-env で積む）`);
    }
    // 前提のスイッチ（K2 の突き合わせの表 11/21）が欠けていれば積まない・本番の既定と同じ値は差が出ない（知らせるだけ）
    const all = { ...env, ...cmdSwitches }, dot = readDotenvLocal(cwd);
    // 2026-12-09 作業員C（統括役の頼み）: 前提の関所は --parent-off-ok だけで通す（--allow-unread-env は読まれていない名前を通す働きだけ）・本番の組の親も数える・断る文に足すべき --env
    const miss = missingPrereqs(all, dot, readProdEnvCache(PROD_ENV_FILE)?.env ?? {});
    if (miss.length && !flag(PREREQ_PASS_FLAG)) throw new Error(prereqBlockLine(all, miss));
    if (miss.length) console.warn(`⚠ ${prereqBlockLine(all, miss)}（--${PREREQ_PASS_FLAG} で積む）`);
    const same = sameAsDefault(all, appReaders(cwd), dot);
    if (same.length) console.warn(`⚠ 本番の既定と同じ値＝差が出ない名前: ${same.join(",")}（外すか、off にして確かめる）`);
  }
  // 2026-12-09 作業員C（統括役の頼み）: --switch の名が --env に無ければ積まない（off 同士の比べを防ぐ・わざと off は --env-off-ok）
  { const miss = switchEnvMissing(arg("switch", ""), { ...env, ...cmdSwitches }, arg("runner") || null); if (miss.length && !flag("env-off-ok")) throw new Error(switchEnvMissingLine(miss)); }
  // 2026-12-16 作業員W3（統括役の決め・#1393）: --switch に段の表の行があれば、試験の時だけ表の行を外す口（EXAM_STAGE_TABLE_DROP）を依頼の env に足す。
  //   付けないと試験の会話は前・今とも表の段で動く（on 同士の比べ）。わざと付けない時は --keep-stage-table（警告を出す）。表が読めない時は警告だけ
  if (arg("switch", "")) {
    try {
      const st = await import("./lib/exam-stage-table");
      const names = st.switchNamesOf(arg("switch", ""));
      if (names.length) {
        const { data, error } = await db().from("rollout_overrides").select("switch_name,stage").in("switch_name", names);
        if (error) throw new Error(error.message);
        const plan = st.stageTablePlan(names, (data ?? []) as Array<{ switch_name: string; stage: string }>, env, flag("keep-stage-table"));
        if (plan.drop) env.EXAM_STAGE_TABLE_DROP = plan.drop;
        if (plan.line) (plan.warn ? console.warn : log)(plan.line);
      }
    } catch (e) { console.warn(`⚠ 段の表を読めず、表の行の口を確かめられない（${e instanceof Error ? e.message : String(e)}）＝表に行のあるスイッチなら比べにならない恐れ`); }
  }
  // 2026-11-05 作業員8（統括役の了承「段を最小に: --stage=diff を既定にし、文の組だけ draft」）: 前の子の費用の約15%が下書きの段（final_check・aix_desk 等）。
  //   --stage を書かない依頼は diff（直したファイルが下書きに届かなければブレインだけ）・文の組（grp-reply・grp-aix）は draft。書いた時はそのまま
  const stageDefault = /^(?:grp-reply|grp-aix)/.test(label) ? "draft" : "diff";
  // 2026-12-04 作業員L 2代目（統括役の頼み）: --not-before が読めない時は黙って捨てずに積むのを断る・短い書き方（2026-12-04T22）は JST として読む（exam-conductor-core.parseNotBefore）
  const nbArg = arg("not-before"); let notBeforeIso: string | null = null;
  if (nbArg) { const nb = parseNotBefore(nbArg); if ("error" in nb) throw new Error(nb.error); notBeforeIso = nb.iso; }
  // 2026-12-12 作業員C（統括役: 12/11 晩の依頼が積んだ後に main が進み、流す時に17〜21個古いまま・外れた問題の前だけ今の main で比べられた）:
  //   --follow-main＝積んだ時に作業ツリーが origin/main そのもの（main の版を env だけ変えて試す依頼）なら、流す前に origin/main へ早送りする（前と今の版を揃える）。枝の直しには付けない
  const followMainJob = flag("follow-main") ? (() => { const rp = (r: string) => { try { return execFileSync("git", ["-C", cwd, "rev-parse", r], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return null; } }; const fm = followMainAllowed(rp("HEAD"), rp("origin/main")); log(`  --follow-main: ${fm.ok ? "流す前に origin/main へ早送りする" : `付けない（${fm.why}）`}`); return fm.ok; })() : false;
  const base = { owner: arg("owner", "?"), switch: arg("switch", ""), cwd, stage: arg("stage") || stageDefault, env, createdAt: new Date().toISOString(), tries: 0, ...(arg("notify") ? { notify: arg("notify") } : {}), ...(flag("night") ? { nightOnly: true } : {}), ...(flag("prod-env") ? { prodEnv: true } : {}), ...(flag("urgent") ? { urgent: true } : {}), ...(flag("day-ok") ? { dayOk: true } : {}), ...(Number(arg("cap-usd")) > 0 ? { capUsd: Number(arg("cap-usd")) } : {}), ...(notBeforeIso ? { notBefore: notBeforeIso } : {}), ...(followMainJob ? { followMain: true } : {}) };
  // 2026-11-04 (a)(b): --priority=<小さいほど先・既定 5>・--max-min=<1本の時間の上限（分）>
  if (arg("priority")) (base as Record<string, unknown>).priority = Number(arg("priority"));
  // 2026-12-09 作業員L2（統括役の決め）: --probe=force＝probe の自動の飛ばしを越えて必ず probe する（違う値は積まない）
  if (arg("probe")) { if (arg("probe") !== "force") throw new Error(`--probe は force だけ（${arg("probe")}）`); (base as Record<string, unknown>).probe = "force"; }
  // 2026-11-20 作業員H（作業員M の頼み）: --after-aix-draft=<none|hint> を brain-exam に渡す（AIX の2通目の系統の前と今を比べる）。違う値は積まない
  if (arg("reply-hint-file")) { if (!existsSync(arg("reply-hint-file"))) throw new Error(`--reply-hint-file が無い（${arg("reply-hint-file")}）`); (base as Record<string, unknown>).replyHintFile = arg("reply-hint-file"); } // 2026-12-10 作業員C
  { const ad = parseAfterAixDraft(arg("after-aix-draft")); if ("error" in ad) throw new Error(ad.error); if (ad.value) (base as Record<string, unknown>).afterAixDraft = ad.value; }
  // 2026-11-21 作業員H（1晩1本）: --draft-ids=<id,…> 下書きまで回す問題（--only の中・他はブレインまで）
  if (arg("draft-ids")) (base as Record<string, unknown>).draftIds = arg("draft-ids").split(",").map((x) => x.trim()).filter(Boolean).join(",");
  if (arg("max-min")) (base as Record<string, unknown>).maxMin = Number(arg("max-min"));
  let job: ExamJob;
  // 11/03 指揮役: 手元の tsc は使わない＝--runner=tsc も tsc-remote として足す（手元の tsc は --runner=tsc-local の時だけ）
  if (arg("runner") === "tsc-remote" || arg("runner") === "tsc") {
    job = { ...base, id: `${Date.now()}`, label, only: "", repeat: 1, runner: "tsc-remote", ...(arg("rev") ? { rev: arg("rev") } : {}) }; // --rev=<sha>: 作業ツリーでなくそのコミットを点検（tsc-gh だけ・2026-12-11 作業員G）
  } else if (arg("runner") === "tsc-local") {
    job = { ...base, id: `${Date.now()}`, label, only: "", repeat: 1, runner: "tsc" };
  } else if (arg("runner") === "cmd") {
    const cmds = argsOf("cmd").filter(Boolean);
    if (!cmds.length) throw new Error("--runner=cmd は --cmd=\"scripts/x.ts --a=1\" が要る（何度でも・順に流す）");
    if (cmds.some((c) => !/^scripts\/[\w./-]+\.ts(\s|$)/.test(c))) throw new Error("--cmd は scripts/ の .ts から始める（npx tsx --env-file=.env.local の後ろに付ける）");
    job = { ...base, id: `${Date.now()}`, label, only: "", repeat: 1, runner: "cmd", cmds, ...(flag("read-only") ? { readOnly: true } : {}) };
    // 2026-11-06 作業員8（作業員7の cmd の依頼が見積もり違いで $0.43）: cmd の依頼にも見込みの1行を出す。brain-exam は --only・--repeat・--stage から試験の統括の計画で、
    //   他の台本は LLM を呼ぶかを名前と --read-only で見て「見込みが出せない」と出す（--cap-usd を書けば上限として残す）
    for (const [ci, c] of cmds.entries()) {
      const a = splitCmdArgs(c), get = (k: string) => a.find((x) => x.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
      if (a[0] === "scripts/brain-exam.ts") {
        const spec = readJson<Array<{ id: string; writer?: string | null }>>(join(cwd, "scripts/brain-exam/spec.json"), []);
        const specIds = spec.map((x) => x.id);
        const ids = get("only") ? get("only").split(",").filter(Boolean) : specIds;
        // 2026-12-31 統括役（台帳 #2173）: 積む前の関所（正解が従業員の番の問題を外す）は runner=brain-exam の時だけ効き、cmd の brain-exam を素通りしていた
        //   （12/31 の4本が --only の全部が従業員の番＝0問のまま「流し終えた」）。--only が全部その番なら積まない・一部なら知らせる（止める EXAM_ADD_SKIP_EMPLOYEE=off）
        if (get("only") && skipEmployeeOn(process.env)) {
          const sk = cmdEmployeeSkipOf(a, ids, employeeIdsOf(spec));
          if (sk.all) throw new Error(`積まない: --only の ${sk.hit.length}問（${sk.hit.join(",")}）が全部、正解が従業員の番（brain-exam が回さない＝0問で終わる）。回す時は --cmd に --include-employee を付ける（止める EXAM_ADD_SKIP_EMPLOYEE=off）`);
          if (sk.hit.length) {
            // 一部なら --only から外して積む（依頼の字に回らない問題を残さない・見込みも残りの問題で出す）。書き換えられない形（引用符つき等）は知らせだけ
            const kept = ids.filter((id) => !sk.hit.includes(id)), next = cmdWithOnly(c, kept);
            if (next) { cmds[ci] = next; ids.splice(0, ids.length, ...kept); }
            log(`  積む前の関所（cmd）: 正解が従業員の番の問題 ${sk.hit.join(",")} ${next ? "を --only から外した" : "は brain-exam が回さない（--only は書き換えられない形のまま）"}（残り ${kept.length}問・回す時は --include-employee）`);
          }
        }
        const st = get("stage");
        const pl = planExam({ label: get("label") || label, ids, diffStage: st === "brain" || st === "draft" ? st : null, capUsd: Number(arg("cap-usd", "2")) || 2 });
        const rep = Math.max(1, Number(get("repeat") || "1") || 1);
        const usd = pl.cost.usd * rep / 3; // planExam は分からない問題を3回で見積もる＝cmd の --repeat に合わせ直す
        log(`  見込み（cmd）: ${a.slice(0, 2).join(" ")}… ${ids.length}問×${rep}回・段 ${pl.stage}・約 $${usd.toFixed(2)}${get("baseline").startsWith("main") ? "（前を作る子が要れば同じくらい足す）" : ""}`);
      } else {
        log(`  見込み（cmd）: ${a[0]} は見込みを出せない${job.readOnly ? "（--read-only＝LLM を呼ばない）" : "（LLM を呼ぶなら依頼に --cap-usd を書く・終わったら係の費用の行で確かめる）"}`);
      }
    }
    // 2026-12-24 W2（統括役の頼み・KB 9e0ef8e5）: cmd の依頼も晩の上限の関所に通す（12/23 の晩は rt-main-1223・rt-on-1223 の上限 $5 ずつが数えに入らなかった）。
    //   LLM を呼ぶ cmd（--read-only でない）に --cap-usd が無ければ積まない（見込みは数えるだけで止めない＝上限が数える額と止める額の1つ）。止める EXAM_NIGHT_CAP_CMD=off
    if (nightCapCmdOn()) {
      const miss = cmdCapMissing(job);
      if (miss && !flag("force")) throw new Error(`積まない（上限なし）: ${miss}（それでも積む時は --force＝1本 $${CMD_LINE_DEFAULT_USD} で数える・止める EXAM_NIGHT_CAP_CMD=off）`);
      const p = cmdJobPlanUsd(job, { unitUsd: BRAIN_USD_PER_REP, draftUnitUsd: DRAFT_USD_PER_REP });
      // 2026-12-26 統括役（#1829）: この依頼が流れる晩で数える（昼より前に積む --night・--not-before の依頼を前の晩に数えない）
      // 2026-12-26 統括役（#1707・竹内さんの決め a42e7458）: 費用のある依頼は、その晩の本物の外れの表の取り分を先に引いた上限で数える（$0 の依頼は今まで通り）
      const rr = p.usd > 0 ? await realmissReserveFor(job) : NO_RESERVE;
      const nb = nightBudgetGate(nightJobsForBudget(), p.usd, gateNowMsOf(job), capAfterReserve(rr));
      const how = { read_only: "--read-only＝$0", openai: "OpenAI の目＝別に数える", plan: "見込み", cap: "上限で数えた行あり", default: `上限の無い行は1本 $${CMD_LINE_DEFAULT_USD}` }[p.how];
      if (!nb.go && !flag("force")) throw new Error(`積まない（晩の上限）: ${nb.why}${rr.note}（cmd・${how}）。統括役に知らせる・急ぎなら --force`);
      log(`  晩の上限（cmd・この依頼 ${p.usd.toFixed(2)}・${how}）: ${nb.why}${rr.note}${!nb.go ? "（--force で越えて積む）" : ""}`);
    }
    openaiAddGate(job); // 2026-12-28 統括役（#1953・d2c52b34）: cmd の OpenAI の目も OpenAI の晩の上限で数える
  } else {
    const spec = readJson<Array<{ id: string; type: string }>>(join(cwd, "scripts/brain-exam/spec.json"), []);
    const golds = readJson<{ golds?: Array<{ id: string }> }>(join(cwd, "scripts/parts-eval/gold-20.json"), {}).golds?.map((g) => g.id) ?? [];
    const p = pickProblems(arg("pick"), spec, { golds, map: { ...readJson<SceneMap>(join(cwd, "scripts/brain-exam/scene-map.json"), {}), ...readJson<SceneMap>(SCENE_MAP, {}) }, switchName: base.switch, only: arg("only").split(",").filter(Boolean) });
    const flaky = arg("flaky").split(",").filter(Boolean);
    const ids = [...new Set([...p.ids, ...flaky])];
    // 2026-11-07 統括役: 狙いの無い依頼は RAG（brain-exam --select=rag・差分の言葉と知見・8問）で選ぶのを既定にする（EXAM_AUTO_GUARDS=off で旧の止め方）
    const autoGuards = (process.env.EXAM_AUTO_GUARDS ?? "").trim().toLowerCase() !== "off";
    if (!ids.length && !p.selectRag && !autoGuards) throw new Error("問題が無い（--only か --pick を付ける）");
    // 2026-11-10 作業員8b（統括役・試験の統括ブレインの②「重点を先に決める」）: 依頼の作業ツリーの差分から壊れうる場面と段（exam-focus）を決め、
    //   狙いの無い依頼は RAG の前に重点の場面から選び、守りは重点の場面の中から選ぶ。決められない時だけ DeepSeek（flash）で1回読む。止める EXAM_FOCUS=off（DeepSeek だけ EXAM_FOCUS_LLM=off）
    const focusOn = (process.env.EXAM_FOCUS ?? "").trim().toLowerCase() !== "off" && !flag("dig");
    const focus = focusOn ? await focusOfJob(cwd, spec as unknown as FocusSpec[], base.switch) : null;
    const nightlyIdsF = (() => { try { const B = join(examCacheRoot(), "brain-exam-baseline"); return new Set(readdirSync(B).filter((f) => /^nightly-base-.*\.json$/.test(f)).flatMap((f) => readJson<{ problems?: string[] } | null>(join(B, f), null)?.problems ?? [])); } catch { return new Set<string>(); } })();
    if (focus) log(`  ${focusLine(focus, focusPool(focus, spec as unknown as FocusSpec[], ids).length)}`);
    let focusPicked = false;
    if (focus && !ids.length && !p.selectRag && autoGuards) {
      const stableF = new Set(jobRepsPlan({ ...base, id: "x", label, only: "", repeat: 1, runner: "brain-exam" } as ExamJob, spec.map((x) => x.id)).stable ?? []);
      const picks = pickByFocus(focus, spec as unknown as FocusSpec[], { n: Number(arg("select-n", "8")) || 8, nightlyIds: nightlyIdsF, stableIds: stableF });
      if (picks.length) { ids.push(...picks); focusPicked = true; log(`  狙いの問題が無い → 重点の場面から ${picks.length}問（${picks.join(",")}・名指し＞夜の基準あり＞安定・RAG は使わない）`); }
    }
    const ragDefault = !ids.length && !p.selectRag && autoGuards;
    job = { ...base, id: `${Date.now()}`, label, only: ids.join(","), repeat: Number(arg("repeat", String(p.repeat ?? 2))), flaky, selectRag: p.selectRag || ragDefault, ...(ragDefault || p.selectRag ? { selectN: Number(arg("select-n", "8")) || 8 } : {}), runner: "brain-exam", ...(flag("dig") ? { dig: true } : {}) };
    if (ragDefault) log("  狙いの問題が無い → RAG で8問を選ぶ（brain-exam --select=rag --select-n=8・差分の言葉と知見・exam-scope の段）");
    if (arg("pick")) log(`  選び: ${p.why} → ${ids.length}問`);
    // 2026-11-05 作業員8（KB P0 4c91ffd9「試験のブレインが何を・何回・どこまで・いつ」・統括役「1か所が順に決めて1行の計画を出す」）: 試験の統括の計画（scripts/lib/exam-plan.ts）
    //   --kind=record|prod（記録だけ・本番で動いている直し）は試験を積まず、毎晩の本番の物差し（cron prod-yardstick）で見る。計画は exam-cache/exam-plans.jsonl に残す
    // 2026-11-06 作業員8（弱い所 348・作業員9の気付き: spec.json の正解を変えても手元の problems.json が古いまま使われ、night-brain-on-p1 で q136・q099・q137 が古い正解で ○ に数えられた）:
    //   積む前に、依頼の作業ツリーの problems.json が今の spec と違う（共有の置き場にも新しい物が無い）問題を見つけたら積まずに返す（作り直すコマンド付き）。--allow-stale で今まで通り積む
    // 2026-11-07 統括役（P0 8805bd74・作業員1の sorry-read-dig-1107 が「問題 0」で流れて終わった）: 指定した問題が依頼の作業ツリーの spec.json に無い（古い作業ツリー）なら積まない
    let retiredSpecIds: string[] = []; // 2026-12-12 作業員C: main の spec から外された問題（--eff からも外す）
    {
      let notInSpec = specMissingIds(ids, spec.map((x) => x.id));
      // 2026-12-12 作業員C（12/11 晩 q435・q147 が「作業ツリーが古い」で断られたが、本当は main の spec から外された問題）: origin/main の spec にも無い問題は依頼から外して残りで積む
      if (notInSpec.length) {
        const mainSpec = (() => { try { return new Set((JSON.parse(execFileSync("git", ["-C", cwd, "show", "origin/main:scripts/brain-exam/spec.json"], { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024 }).toString()) as Array<{ id: string }>).map((x) => x.id)); } catch { return null; } })();
        // main の spec の歴史に一度でも有った問題だけ「退いた」（git log -S・1問 数秒）。一度も無い問題は「まだ main に入っていない」
        const everInMain = (id: string) => { try { return !!execFileSync("git", ["-C", cwd, "log", "-1", "--format=%h", `-S"${id}"`, "origin/main", "--", "scripts/brain-exam/spec.json"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return false; } };
        const sp = (await import("./lib/exam-add-gates")).splitSpecMissing(notInSpec, mainSpec, everInMain);
        if (sp.notMerged.length) throw new Error(`積まない: 問題 ${sp.notMerged.join(",")} は main の spec.json にまだ入っていない（足した作業ツリーの spec.json が未コミット・未合流）。足した人が spec.json をコミットして main に合流→依頼の作業ツリーを origin/main に早送り→brain-exam-add --rebuild --only=${sp.notMerged.join(",")} で problems.json を載せてから積む`);
        if (sp.retired.length) {
          retiredSpecIds = sp.retired;
          for (let i = ids.length - 1; i >= 0; i--) if (sp.retired.includes(ids[i])) ids.splice(i, 1);
          job.only = ids.join(",");
          log(`  積む前の関所: 問題 ${sp.retired.join(",")} は main の spec からも外された（退いた問題）＝依頼から外した（残り ${ids.length}問）`);
          if (!ids.length) throw new Error(`積まない: 問題 ${sp.retired.join(",")} は全部 main の spec から外された（退いた問題）。依頼の問題を選び直す`);
        }
        notInSpec = sp.stale;
      }
      if (notInSpec.length) throw new Error(`積まない: 問題 ${notInSpec.join(",")}（${notInSpec.length}/${ids.length}問）が依頼の作業ツリーの spec.json に無い（作業ツリーが古い）。作業ツリーを最新の main に合わせる: cd ${cwd} && git fetch origin && git merge origin/main（その後に積み直す）`);
      // 2026-11-07 統括役: 一度 spec に出た id を別の番に使い回していないか（使った id の控え・exam-id-ledger）。使い回しなら積まない
      try {
        const led = ensureLedger(examCacheRoot(), cwd, spec as unknown as Array<{ id: string; conv?: string; at?: string }>);
        const clash = idClashes((spec as unknown as Array<{ id: string; conv?: string; at?: string }>).filter((x) => ids.includes(x.id)), led);
        if (clash.length) throw new Error(`積まない: 問題 ${clash.join(",")} は前に別の番で使った id（使い回し）。新しい番は brain-exam-add で新しい番号を取る（spec-ids-used.json の maxN＋1）`);
      } catch (e) { if (String(e).includes("積まない")) throw e; }
    }
    // 2026-12-05 作業員D（竹内さん「試験の仕組みを直して無駄な費用を削る」・scripts/lib/exam-add-gates.ts）: 積む前の関所（費用0・既定 on）
    //   ① 作業ツリーが origin/main より古ければ断る（--allow-behind で越える・EXAM_ADD_BEHIND=off で止める）
    //   ③ 前（main）の基準の作業ツリー（brain-exam-main）に写しが無い・今と違う問題は外す（前が作れず「比べられない」になる・EXAM_ADD_BASE_COPY=off）
    if (ids.length && !flag("force")) {
      const ag = await import("./lib/exam-add-gates");
      if (!flag("allow-behind")) {
        const behind = (() => { try { return Number(execFileSync("git", ["-C", cwd, "rev-list", "--count", "HEAD..origin/main"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()); } catch { return null; } })();
        const bg = ag.behindGate(Number.isFinite(behind as number) ? behind : null);
        if (!bg.go) throw new Error(`積まない: ${bg.why}`);
      }
      const mainProblems = (() => { try { return ag.problemKeys(JSON.parse(readFileSync(join(cwd, "..", "brain-exam-main", "scripts", "brain-exam", "problems.json"), "utf8"))); } catch { return null; } })();
      const cwdProblems = (() => { try { return ag.problemKeys(JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"))); } catch { return new Map<string, string>(); } })();
      const noBase = ag.missingBaseCopies(ids, cwdProblems, mainProblems);
      if (noBase.length) {
        for (let i = ids.length - 1; i >= 0; i--) if (noBase.includes(ids[i])) ids.splice(i, 1);
        job.only = ids.join(",");
        log(`  積む前の関所: 前（main）の基準の作業ツリーに写しが無い・今と違う問題 ${noBase.join(",")} を外した（前が作れない＝比べられない・残り ${ids.length}問）`);
        if (!ids.length) throw new Error(`積まない: 問題 ${noBase.join(",")} は前（main）の基準の作業ツリーに写しが無い・今と違う（前の写しが無い・前が作れない）。brain-exam-main を載せ直してから積む`);
      }
      // 2026-12-09 作業員D（統括役の頼み・作業員C の 12/09 昼の件）: ⑥ 問題の置き場の食い違い。--only・--eff の番号を作業ツリーの problems.json と
      //   共有の置き場（brain-exam-problems/<id>/*.json）で突き合わせ、作業ツリーに無い番号・同じ番号で会話か時刻が違う番号（取り違え）があれば断る（EXAM_ADD_STORE_CHECK=off で止める）
      {
        const storeDir = join(examCacheRoot(), "brain-exam-problems");
        const storeOf = (id: string): Array<{ conv: string | null; at: string | null }> | null => {
          const d = join(storeDir, id);
          if (!/^[\w-]+$/.test(id) || !existsSync(d)) return null;
          const out: Array<{ conv: string | null; at: string | null }> = [];
          for (const f of readdirSync(d).filter((x) => x.endsWith(".json"))) { try { const p = JSON.parse(readFileSync(join(d, f), "utf8")) as { conv?: string; at?: string }; out.push({ conv: p.conv ?? null, at: p.at ?? null }); } catch { /* 壊れた写しは比べない */ } }
          return out;
        };
        const effIds = String(arg("eff") ?? "").split(",").map((x) => x.trim()).filter((x) => x && !retiredSpecIds.includes(x));
        const sm = ag.storeMismatch([...ids, ...effIds], cwdProblems, storeOf);
        if (sm.missing.length || sm.clash.length) {
          const parts = [
            sm.missing.length ? `作業ツリーの problems.json に無い ${sm.missing.join(",")}${sm.inStoreOnly.length ? `（置き場にだけ有る ${sm.inStoreOnly.join(",")}＝作業ツリーが古い）` : ""}` : "",
            sm.clash.length ? `同じ番号で会話か時刻が置き場と違う ${sm.clash.join(",")}（取り違え）` : "",
          ].filter(Boolean).join("・");
          throw new Error(`積まない: 問題の置き場の食い違い: ${parts}。作業ツリーで brain-exam.ts（置き場からの書き直し）か brain-exam-add --rebuild --only= で載せてから積む`);
        }
      }
    }
    // 2026-11-10 作業員8b（統括役・試験の統括ブレインの①）: 重なりの知らせ。同じ問題が他の依頼（待ち）・直近24時間に済んだ依頼にあれば1行に出し、
    //   同じスイッチ・同じ問題なら積まない（--force で積む）。弱い所にその問題があれば id と原因も出す。止める EXAM_OVERLAP=off
    if (ids.length && (process.env.EXAM_OVERLAP ?? "").trim().toLowerCase() !== "off") {
      // 2026-12-05 作業員D: 依頼の作業ツリーの commit と時刻（コードを直した後の積み直しは重なりと見ない・exam-overlap.codeChangedSince）
      const head = (() => { try { const o = execFileSync("git", ["-C", cwd, "log", "-1", "--format=%H %ct"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim().split(" "); return { sha: o[0] || null, atMs: Number(o[1]) * 1000 || null }; } catch { return { sha: null, atMs: null }; } })();
      if (head.sha) (job as ExamJob & { headCommit?: string }).headCommit = head.sha;
      const hits = findOverlaps(ids, { label, switch: base.switch, headCommit: head.sha, headCommitAtMs: head.atMs }, overlapJobs(24));
      const changedHits = hits.filter((h) => h.sameSwitch && h.codeChanged);
      if (changedHits.length) log(`  重なり: 同じスイッチ・同じ問題 ${[...new Set(changedHits.map((h) => h.id))].join(",")} は済んだ依頼（${[...new Set(changedHits.map((h) => h.label))].join("・")}）の後にコードが変わった＝積み直しとして通す`);
      const weak = weakFor(ids, await weakRows());
      const line = overlapLine(hits, weak);
      if (line) log(`  ${line}`);
      const blk = overlapBlocks(hits);
      if (blk.length && !flag("force")) throw new Error(`積まない: 同じスイッチ（${base.switch}）・同じ問題 ${[...new Set(blk.map((h) => h.id))].join(",")} の依頼がある（${[...new Set(blk.map((h) => `${h.owner} ${h.label}・${h.state}`))].join("／")}）。結果を待つか、それでも積む時は --force`);
    }
    // 2026-11-23 作業員N2（台帳 #462・作業員A の #648 を積む前に）: on にするスイッチの要る材料が、積む問題の前の回の写しで0行なら警告（既定は警告だけ・止める EXAM_PREFLIGHT_REACH=off）
    if ((process.env.EXAM_PREFLIGHT_REACH ?? "").trim().toLowerCase() !== "off") {
      try {
        const onSw = Object.entries(env as Record<string, string>).filter(([, v]) => String(v).trim().toLowerCase() === "on").map(([k]) => k);
        const pr = preflightReachOf(onSw, ids, readPriorLedger(join(cwd, "scripts", "brain-exam", "results"), new Set(ids)));
        for (const l of preflightLines(pr, { repeat: Number(arg("repeat", "2")) || 2 })) log(`  ${l}`);
        // 2026-11-24 作業員L（統括役の頼み）: 関所（既定）。全部の問題で材料0のスイッチがあれば積まない・一部だけ0なら、その問題を外して積む（--force で越える・EXAM_PREFLIGHT_REACH=warn で今まで通り）
        // 2026-12-05 作業員D: ② 届く問題（材料のある問題・前の回が無く分からない問題）が min(3, 問題の数) 未満のスイッチは断る（EXAM_ADD_REACH_MIN=off で止める・--force で越える）
        if (!flag("force")) {
          const ag = await import("./lib/exam-add-gates");
          const rc = ag.reachCountGate(pr, ids);
          if (rc.block.length) throw new Error(`積まない: ${rc.block.map((b) => `${b.sw}（届く問題 ${b.reached}/${b.need}）`).join("・")}＝届く問題が3問未満（印が立たず比べられない・費用だけ使う）。材料のある問題を足すか、--force で積む`);
        }
        const gate = preflightGate(pr, ids, preflightGateMode());
        if (gate.block.length && !flag("force")) throw new Error(`積まない: ${gate.block.join(",")} の要る材料が、積む問題の前の回の写しで全部0行（確かめられない＝費用だけ使う）。材料のある問題を選ぶか、--force で積む`);
        if (gate.drop.length && !flag("force")) {
          for (let i = ids.length - 1; i >= 0; i--) if (gate.drop.includes(ids[i])) ids.splice(i, 1);
          job.only = ids.join(",");
          log(`  積む前の関所: 材料0の問題 ${gate.drop.join(",")} を外した（残り ${ids.length}問・--force で外さない）`);
        }
        // 2026-11-27 作業員L（台帳 #803 試験の辞書・竹内さん 11/27）: 辞書（<exam-cache>/exam-dictionary.json・scripts/build-exam-dictionary.ts）で、
        //   材料が写しに無い問題・前に効かなかった問題・揺れの大きい問題・試験できない（先に写し）スイッチを出す。EXAM_DICTIONARY: 既定 shadow＝1行だけ・on＝外す（--force で外さない）・off
        { const dm = examDictionaryMode(); if (dm !== "off" && ids.length) { try { const { loadExamDictionary } = await import("./build-exam-dictionary"); const dict = loadExamDictionary(); if (dict) { const ds = dictSelect(dict, onSw, ids, job.guards ?? []); log(`  ${ds.line}（${dm === "on" ? "外す" : "記録だけ"}）`); if (dm === "on" && !flag("force")) { const drop = new Set([...ds.dropNoMaterial, ...ds.dropNone]); if (drop.size && drop.size < ids.length) { for (let k = ids.length - 1; k >= 0; k--) if (drop.has(ids[k])) ids.splice(k, 1); job.only = ids.join(","); } /* 統括役の決め①: 前の on で届かなかった問題は守り（1回）に */ if (ds.dropNoReach.length) job.guards = [...new Set([...(job.guards ?? []), ...ds.dropNoReach.filter((x) => ids.includes(x))])]; } } } catch (e) { log(`  試験の辞書を読めない（止めない）: ${String(e instanceof Error ? e.message : e).slice(0, 100)}`); } } }
        // 2026-11-24 作業員L（竹内さん「試験にお金がもったいない」・統括役の頼み）: 問題を自動で絞る（scripts/lib/exam-narrow.ts・既定 on・EXAM_NARROW=off／--no-narrow で止める）。
        //   残すのは 材料が入る問題・前の回が無い問題・今の off で外れている問題（守りはこの後に足す）。材料の対応表に無いスイッチが on の時は絞らない
        if (examNarrowOn() && !flag("no-narrow") && !flag("force") && ids.length) {
          const R2 = join(cwd, "scripts", "brain-exam", "results");
          const mains = existsSync(R2) ? readdirSync(R2).filter((f) => /^main-.*\.jsonl$/.test(f)).map((f) => ({ f, t: statSync(join(R2, f)).mtimeMs })).sort((x, y) => y.t - x.t).slice(0, 8) : [];
          const seen = new Set<string>(); const baseRows: Array<{ id: string; error?: unknown; path?: { ok?: boolean } | null; score?: { pass?: boolean } | null }> = [];
          for (const m of mains) { const got = new Set<string>(); for (const line of readFileSync(join(R2, m.f), "utf8").split("\n")) { if (!line) continue; try { const r = JSON.parse(line) as { id: string }; if (!ids.includes(r.id) || seen.has(r.id)) continue; baseRows.push(r as never); got.add(r.id); } catch { /* */ } } for (const g of got) seen.add(g); }
          const nr = narrowProblems({ ids, onSwitches: onSw, prior: readPriorLedger(R2, new Set(ids)), base: baseMajorityOf(baseRows) });
          if (nr.applied) {
            for (let i = ids.length - 1; i >= 0; i--) if (nr.drop.includes(ids[i])) ids.splice(i, 1);
            job.only = ids.join(",");
            log(`  問題の絞り: ${nr.drop.length}問を外した（材料0・off で当たり）・残り ${ids.length}問（--no-narrow で外さない）`);
          } else log(`  問題の絞り: しない（${nr.reason}）`);
        }
        // 2026-11-25 作業員L（台帳 #684・統括役の了承の設計）: 本番の照らし（直近14日）で、このスイッチが効く番に食い違い（余地）があるか。
        //   EXAM_ROOM_GATE=warn（既定・記録だけ）／on（余地0なら積まない）／off。--force で越える
        const roomMode = roomGateMode();
        if (roomMode !== "off" && onSw.length) {
          const { readRoomTurns } = await import("./lib/exam-room-db");
          // 表は1本（exam-reach-rows の rowOf＝exam-select と同じ行・統括役の決め）
          const { rowOfWith, tableOf } = await import("./lib/exam-reach-rows");
          // 2026-11-30 作業員L（#684）: EXAM_ROOM_EFF_SCENE=on（既定 off）の時、表に無いスイッチは試験の土台の効く問題の場面で効く番を見る
          const effScenes = roomEffSceneOn() ? (() => { try { return effScenesOf((JSON.parse(readFileSync(join(examCacheRoot(), "exam-foundation.json"), "utf8")) as { rows?: Array<{ sw: string; effN?: number; scene?: string | null }> }).rows ?? []); } catch { return undefined; } })() : undefined;
          // 2026-11-30 作業員L（#684・統括役の決め）: 窓は28日・新しい14日と並べ、割合が20点より離れたら決めない（roomOfWindows）
          const rr = roomOfWindows({ onSwitches: onSw, table: tableOf(onSw, rowOfWith({ cacheRoot: examCacheRoot() })), effScenes, turns: await readRoomTurns(db() as never, new Date(Date.now() - ROOM_WINDOW_DAYS * 86_400_000).toISOString()) }, Date.now());
          // 2026-11-28 作業員L（#684 の③）: 関所の答えを試験の行に残す（--add の画面にしか出ず、晩ごとに何本止められたか数えられなかった）
          job.room = { decision: rr.decision, why: String(rr.why).slice(0, 200), mode: roomMode };
          if (rr.decision === "unknown") log(`  （#684）本番の余地: 決めない（${rr.why}）`);
          else if (rr.decision === "block" && roomMode === "on" && !flag("force")) { log(`  （#684）積まない: ${label}（${rr.why}）`); throw new Error(`積まない（#684）: 本番の直近14日で、このスイッチが効く番に食い違いが無い（${rr.why}）＝試験で良くなる余地が無い。--force で積む`); }
          else log(`  （#684）本番の余地: ${rr.why}${rr.decision === "block" ? "・余地0（on なら止める）" : rr.decision === "defer" ? `・余地が小さい（${ROOM_MIN_OK} 未満）` : ""}（EXAM_ROOM_GATE=${roomMode}）`);
        }
      } catch (e) { if (String(e).includes("積まない")) throw e; /* 点検の失敗で積むのは止めない */ }
    }
    // 2026-11-28 作業員L（台帳 #803 ③・統括役の決め）: 前の 36時間に同じ組（on のスイッチの組×問題の組）が差なしで、その後に答えに効くコミットも材料の元の更新も無ければ
    //   止める（つもり）。EXAM_SAME_NO_DIFF_GATE=shadow（既定・記録だけ＝止めない）／on（止める・--force で越える）／off。記録は conductor-marks/same-nodiff-gate.jsonl（朝の1枚が読む）
    try {
      const sg = await import("./lib/exam-same-nodiff");
      const sameMode = sg.sameNoDiffMode(process.env);
      if (sameMode !== "off" && job.runner === "brain-exam" && sg.sameKeyOf(job)) {
        const nowMs = Date.now();
        const cut = new Date(nowMs - sg.SAME_WINDOW_H * 3_600_000).toISOString().replace(/:/g, "-").slice(0, 19);
        const prevRows: Array<{ job: import("./lib/exam-same-nodiff").GateJob; result: import("./lib/exam-same-nodiff").GateResult | null }> = [];
        for (const f of readdirSync(DONE)) {
          if (!f.endsWith(".json") || f.slice(0, 19) < cut) continue;
          try { const pj = JSON.parse(readFileSync(join(DONE, f), "utf8")) as import("./lib/exam-same-nodiff").GateJob; const rf = join(RES, `${pj.label}.json`); prevRows.push({ job: pj, result: existsSync(rf) ? JSON.parse(readFileSync(rf, "utf8")) : null }); } catch { /* 読めない依頼は飛ばす */ }
        }
        const prev = sg.prevSameOf(job, prevRows, nowMs);
        let codeCommits: number | null = null, materialChanged: string[] | null = null;
        if (prev?.job.createdAt && prev.result) {
          try { codeCommits = execFileSync("git", ["-C", cwd, "log", `--since=${prev.job.createdAt}`, "--format=%h", "--", "app", "scripts/brain-exam"], { encoding: "utf8" }).split("\n").filter(Boolean).length; } catch { codeCommits = null; }
          try {
            const SRC: Array<[string, string, string]> = [["設計知見", "system_design_thinking", "updated_at"], ["手本", "ai_reply_examples", "created_at"], ["ナレッジ", "ai_reply_knowledge", "created_at"], ["竹内さんの手本の倉庫", "takeuchi_compose_examples", "built_at"], ["勝ちの型", "winning_patterns", "updated_at"], ["統括の学び", "conductor_lessons", "updated_at"]];
            const changed: string[] = [];
            for (const [ja, t, c] of SRC) { const { count, error } = await db().from(t).select("*", { count: "exact", head: true }).gt(c, prev.job.createdAt); if (error) throw new Error(`${t}: ${error.message}`); if ((count ?? 0) > 0) changed.push(`${ja} ${count}`); }
            materialChanged = changed;
          } catch { materialChanged = null; }
        }
        const v = sg.sameNoDiffVerdict(prev, codeCommits, materialChanged);
        mkdirSync(MARKS, { recursive: true });
        appendFileSync(join(MARKS, "same-nodiff-gate.jsonl"), JSON.stringify({ at: new Date().toISOString(), label, prevLabel: v.prevLabel, wouldSkip: v.wouldSkip, mode: sameMode, planUsd: (() => { const u = Number(String((prev?.result as { usd?: unknown } | null)?.usd ?? "").replace(/[^0-9.]/g, "")); return Number.isFinite(u) && u > 0 ? u : null; })() /* 前の同じ組の実際の $＝止めた時の見込み */, why: v.why }) + "\n");
        if (v.wouldSkip && sameMode === "on" && !flag("force")) { log(`  （#803 ③）積まない: ${label}（${v.why}）`); throw new Error(`積まない（#803 ③）: ${v.why}（--force で越える・EXAM_SAME_NO_DIFF_GATE=off で止める）`); }
        log(`  （#803 ③）差なしの組の関所: ${v.why}${v.wouldSkip ? "・止めたつもり（shadow）" : ""}（EXAM_SAME_NO_DIFF_GATE=${sameMode}）`);
      }
    } catch (e) { if (String(e).includes("積まない（#803")) throw e; /* 関所の失敗で積むのは止めない */ }
    // 2026-11-24 作業員L（台帳 #670 の子・竹内さん「GPT の性質に合わせるのを徹底する仕組み」）: ブレイン・書き手を OpenAI で流す依頼は、
    //   依頼の作業ツリーに使い方の表（app/lib/provider-profile.ts）があり、版が決まる時だけ積む（--force で越える）。決まった版はログと依頼に残す
    {
      const je = (job.env ?? {}) as Record<string, string>;
      if (["EXAM_BRAIN_PROVIDER", "EXAM_WRITER_PROVIDER"].some((k) => String(je[k] ?? "").trim().toLowerCase() === "openai")) {
        const pf = join(cwd, "app", "lib", "provider-profile.ts");
        if (!existsSync(pf)) { if (!flag("force")) throw new Error("積まない: OpenAI で流す依頼だが、作業ツリーに使い方の表（app/lib/provider-profile.ts）が無い（--force で積む）"); }
        else {
          const { pathToFileURL } = await import("node:url");
          const mod = (await import(pathToFileURL(pf).href)) as { examProfileVersions: (env: Record<string, string>) => { brain: string | null; writer: string | null; unknown: string[] } };
          const v = mod.examProfileVersions(je);
          if (v.unknown.length && !flag("force")) throw new Error(`積まない: 使い方の表に無い版を名指ししている（${v.unknown.join(",")}）`);
          if ((String(je.EXAM_BRAIN_PROVIDER ?? "").toLowerCase() === "openai" && !v.brain) || (String(je.EXAM_WRITER_PROVIDER ?? "").toLowerCase() === "openai" && !v.writer)) { if (!flag("force")) throw new Error("積まない: OpenAI の係の版が決まらない（使い方の表を見直す）"); }
          (job as unknown as Record<string, unknown>).providerProfiles = v;
          log(`  使い方の表の版: ブレイン ${v.brain ?? "-"}・書き手 ${v.writer ?? "-"}`);
        }
      }
    }
    // 2026-11-24 夜 作業員A（竹内さん 11/24「試験の改善を優先する」・統括役の決め）: 積む前の値打ちの関所。効く問題（--eff=… があればそれ・無ければ積む問題の全部）が
    //   今の off（off の基準の置き場の一番新しい答え）で全部過半数合格＝余地0（良くなりようがない）なら積まない。余地不明（off の答えが無い問題がある）は積む。
    //   前の7晩: 余地0 の組 32組・$5.25・そこで見つかった確かな悪化 0（scripts/audit-exam-worth.ts）。越える: --force／止める: EXAM_WORTH_GATE=off
    if (job.runner === "brain-exam" && ids.length && !job.dig && (process.env.EXAM_WORTH_GATE ?? "").trim().toLowerCase() !== "off") {
      try {
        const effArg = arg("eff").split(",").map((x) => x.trim()).filter(Boolean);
        const eff = effArg.length ? effArg.filter((x) => ids.includes(x)) : ids.slice();
        if (effArg.length && eff.length) job.eff = eff; // 12/09 比べた問題の線（EXAM_COMPARE_LINE_EFF）で狙いとして使う
        const wg = worthGate(eff, loadOffPass(join(examCacheRoot(), "brain-exam-baseline")));
        log(`  値打ちの関所: ${wg.line}`);
        if (wg.block && !flag("force")) throw new Error(`積まない（値打ち）: ${wg.line}。効く問題を --eff=q…（守りは外す）で示すか、悪化だけを見る組なら --force（止める EXAM_WORTH_GATE=off）`);
      } catch (e) { if (String(e).includes("積まない")) throw e; /* 読めない時は止めない */ }
    }
    // 2026-12-07 作業員D（竹内さん 12/06 夕「影の比べと協力したら試験を回す速度が上がる」・統括役の決め）: 積む前の影の関所。
    //   本番の影の比べ（shadowVerdictOf・(switch_name, provider) の組ごと）で promote／stop と決まった直しは重ねて試験しない。
    //   DeepSeek の影の promote は Claude の確かめ（LLM_TEST_FINAL_CLAUDE=1）だけ通す。split・few・影の行なしは今までどおり積む（scripts/lib/exam-shadow-gate.ts）。
    //   越える: --force／止める: EXAM_SHADOW_GATE=off。読めない時は止めない
    if (job.runner === "brain-exam" && flag("force")) job.shadowForce = true;
    if (flag("force")) job.materialForce = true; // 2026-12-24 作業員W2（#1669 ②）: 材料の関所も越える（cmd の rt-main/rt-on も）
    if (job.runner === "brain-exam" && ids.length && !job.dig && shadowGateOn(process.env)) {
      try {
        const sws = jobSwitchesOf(base.switch, job.env as Record<string, string>);
        if (sws.length) {
          const verdicts = await loadShadowVerdicts(sws);
          if (verdicts) {
            const sg = shadowGate({ switches: sws, verdicts, finalClaude: isFinalClaudeEnv(job.env as Record<string, string>) });
            log(`  ${sg.line}`);
            if (sg.block && !flag("force")) throw new Error(`積まない（影の比べ）: ${sg.line}。それでも回す時は --force（止める EXAM_SHADOW_GATE=off）`);
          }
        }
      } catch (e) { if (String(e).includes("積まない")) throw e; /* 読めない時は止めない */ }
    }
    // 2026-11-25 作業員A（台帳 #683・竹内さん「問題の部分を限定する能力」・L の 1本の表 exam-reach-rows と同じ行を使う）: 回す問題の最小の組（scripts/lib/exam-select.ts）。
    //   EXAM_SELECT_MINIMAL: 既定 shadow＝係の記録に「回す問題の最小の組」の1行を出すだけ（問題は外さない）／on＝選ばなかった問題を外す（--force で外さない）／off。
    //   on にするのは、前の7晩の物差し（scripts/audit-exam-select.ts）で見落とし0を統括役に見せてから（統括役の決め）
    {
      const selMode = (process.env.EXAM_SELECT_MINIMAL ?? "shadow").trim().toLowerCase();
      if (job.runner === "brain-exam" && ids.length && !job.dig && selMode !== "off") {
        try {
          const onSel = Object.entries((job.env ?? {}) as Record<string, string>).filter(([, v]) => String(v).trim().toLowerCase() === "on").map(([k]) => k);
          const { selectMinimal } = await import("./lib/exam-select");
          const { rowOfWith, tableOf, learnedForSelect, markZeroForSelect, selectByMarkOn, selectByMarkMinOff } = await import("./lib/exam-reach-rows");
          const rowOf = rowOfWith({ cacheRoot: examCacheRoot() });
          // 2026-12-09 作業員L2（#683）: EXAM_SELECT_BY_MARK=on（既定 off）の時、前の on の回で印が0・off で安定して合格の問題を選ばない（外すのは EXAM_SELECT_MINIMAL=on の時だけ）
          const markZero = selectByMarkOn() ? markZeroForSelect(onSel, { cacheRoot: examCacheRoot() }) : undefined;
          const sel = selectMinimal({ ids, onSwitches: onSel, prior: readPriorLedger(join(cwd, "scripts", "brain-exam", "results"), new Set(ids)), off: loadOffPass(join(examCacheRoot(), "brain-exam-baseline")),
            table: tableOf(onSel, rowOf), stage: job.stage === "draft" ? "draft" : "brain", learned: learnedForSelect(onSel, rowOf), ...(markZero ? { markZero, markZeroMinOff: selectByMarkMinOff() } : {}) });
          const dropN = sel.drop.length;
          log(`  回す問題の最小の組（#683・${selMode}）: ${sel.narrowed ? `${ids.length}→${sel.keep.length}問（外す ${sel.drop.map((d) => `${d.id}＝${d.why}`).join("・")}）・見込み $${sel.usdAll}→$${sel.usdKeep}` : `絞らない（${sel.reason}）`}`);
          if (selMode === "on" && dropN && sel.keep.length && !flag("force")) {
            const keep = new Set(sel.keep.map((k) => k.id));
            for (let k = ids.length - 1; k >= 0; k--) if (!keep.has(ids[k])) ids.splice(k, 1);
            job.only = ids.join(",");
          }
        } catch (e) { log(`  回す問題の最小の組（#683）: 読めない（${String(e).slice(0, 80)}・積むのは止めない）`); }
      }
    }
    {
      const local = readJson<Array<Record<string, unknown>>>(join(cwd, "scripts/brain-exam/problems.json"), []);
      const fr = fillProblemsFromShared(spec as unknown as Array<Record<string, unknown>>, local, { addMissing: (id) => ids.includes(id) });
      const stale = fr.staleKept.filter((id) => ids.includes(id)), miss = fr.missing.filter((id) => ids.includes(id));
      if (sharedProblemsEnabled() && (stale.length || miss.length) && !flag("allow-stale")) {
        const need = [...stale, ...miss];
        throw new Error(`積まない: 問題 ${need.join(",")} は手元の problems.json が今の正解（spec.json）と違うか無い。作り直す: cd ${cwd} && npx tsx --env-file=.env.local scripts/brain-exam-add.ts --rebuild --only=${need.join(",")}（古いまま流す時だけ --allow-stale）`);
      }
    }
    const kind = (["record", "prod", "exam"].includes(arg("kind")) ? arg("kind") : undefined) as "record" | "prod" | "exam" | undefined;
    const group = /^grp-reply/.test(label) ? "reply" as const : /^grp-aix/.test(label) ? "aix" as const : /^grp-brain/.test(label) ? "brain" as const : null;
    // 2026-11-06 統括役（sce-on2 の見込み $0.24・実際 $0.35＝前を作った子 $0.17 が見込みに入っていなかった）: 今の main の版に前の答えが無い問題は「前を作る分」を見込む
    // 2026-11-07 統括役（弱い所 418・竹内さん「使い回して必要な試験を RAG で」・試験の統括ブレインの第1段）: 狙いの問題に近い守りを2問・1回だけ自動で足す。
    //   使い回せる（夜の基準あり・安定）を最優先・上限に入らなければ減らす。掘り（--dig）・狙いの無い依頼（RAG で選ぶ）には足さない。止める EXAM_AUTO_GUARDS=off
    // 2026-12-09 作業員L2代目（統括役 14:27・EXAM_ADD_SKIP_EMPLOYEE）: 正解が従業員の番の問題（brain-exam が回さない）は狙いと守りの候補から外す（12/24 #1606 から既定 on・=off で止める）
    const empSkip = (await import("./lib/exam-preflight")).skipEmployeeOn(process.env) && !flag("include-employee")
      ? (await import("./lib/exam-preflight")).employeeIdsOf(spec as unknown as Array<{ id: string; writer?: string | null }>) : new Set<string>();
    if (empSkip.size && job.runner === "brain-exam") {
      const emp = ids.filter((id) => empSkip.has(id));
      if (emp.length) { for (let k = ids.length - 1; k >= 0; k--) if (empSkip.has(ids[k])) ids.splice(k, 1); job.only = ids.join(","); log(`  積む前の関所: 正解が従業員の番の問題 ${emp.join(",")} を外した（brain-exam が回さない＝両方で解いた数の分母にだけ入る・残り ${ids.length}問）`); }
      if (!ids.length) throw new Error("積まない: 問題が全部、正解が従業員の番（brain-exam が回さない）");
    }
    if (job.runner === "brain-exam" && ids.length && !job.dig && autoGuards && !focusPicked) {
      try {
        const cardsRaw = readJson<{ cards?: Record<string, { id: string; stage: "brain" | "draft"; embedding?: number[] | null }> }>(join(examCacheRoot(), "brain-exam-rag", "cards.json"), {}).cards ?? {};
        const specIds = new Set(spec.map((x) => x.id).filter((id) => !empSkip.has(id)));
        const cards = Object.values(cardsRaw).filter((c) => specIds.has(c.id));
        const B = join(examCacheRoot(), "brain-exam-baseline");
        const nightlyIds = new Set(readdirSync(B).filter((f) => /^nightly-base-.*\.json$/.test(f)).flatMap((f) => readJson<{ at?: string; problems?: string[] } | null>(join(B, f), null)?.problems ?? []));
        const stableIds = new Set(jobRepsPlan({ ...job, guards: [] }, cards.map((c) => c.id)).stable ?? []);
        const fIds = focus ? new Set(focusPool(focus, spec as unknown as FocusSpec[], ids)) : undefined;
        const g0 = chooseGuards({ targets: ids, cards, nightlyIds, stableIds, max: 2, stage: job.stage === "draft" ? "draft" : null, ...(fIds?.size ? { focusIds: fIds } : {}) });
        const unit = job.stage === "draft" ? DRAFT_USD_PER_REP : BRAIN_USD_PER_REP;
        const tr = jobRepsPlan(job, ids).reps, nbT = predictNeedsBase(cwd, ids);
        const baseUsd = ids.reduce((s, id) => s + (tr[id] ?? 1) * unit * (nbT.includes(id) ? 2 : 1), 0);
        // 2026-11-24 作業員L（竹内さん「試験にお金がもったいない」）: 守りは使い回せる基準のある物だけ・1問まで（EXAM_GUARDS_REUSE_ONLY=off で今まで通り）
        const g = fitGuardsToCap(trimGuardsToReusable(g0), { capUsd: job.capUsd ?? null, baseUsd, unitUsd: unit });
        if (g.length) { job.guards = g.map((x) => x.id); ids.push(...job.guards); job.only = ids.join(","); }
        // 2026-11-27 作業員L（統括役の決め・q203 は17回とも不合格＝守りの意味がない）: 試験の辞書で「一度も合格していない」守りを出す（既定は記録だけ・EXAM_GUARD_SKIP_NEVER_PASSED=on で外す）
        try { const ed = await import("./lib/exam-dictionary"); const { loadExamDictionary } = await import("./build-exam-dictionary"); const np = ed.guardSkipNeverPassed(loadExamDictionary(), g.map((x) => x.id)); if (np.length) { log(`  守りに一度も合格していない問題: ${np.join(",")}（${ed.guardSkipNeverPassedOn() ? "外した" : "記録だけ"}）`); if (ed.guardSkipNeverPassedOn()) { for (let k = g.length - 1; k >= 0; k--) if (np.includes(g[k].id)) g.splice(k, 1); } } } catch { /* 辞書が無ければ見ない */ }
        log(`  ${guardLine(g, unit)}${g.length < g0.length ? `（上限 $${job.capUsd} に合わせて ${g0.length}→${g.length}問）` : ""}${!cards.length ? "（問題の札が無い＝守りを選べない・exam-near-resolve が夜に札を写す）" : ""}`);
      } catch (e) { log(`  守りを選べない: ${String(e instanceof Error ? e.message : e).slice(0, 120)}`); }
    }
    const needsBase = predictNeedsBase(cwd, ids);
    const plan = planExam({ label, kind, switchName: base.switch, ids, group, needsBase, repsOverride: job.runner === "brain-exam" ? (() => { try { return jobRepsPlan(job, ids).reps; } catch { return undefined; } })() : undefined, diffStage: base.stage === "brain" || base.stage === "draft" ? base.stage : null, brainText: flag("brain-text"), defaultOn: flag("default-on"), capUsd: Number(arg("cap-usd", "2")) || 2 });
    log(`  ${plan.line}`);
    // 2026-11-15 作業員I（統括役の穴 2・3）: 積む時点の点検。鍵が無い・前も今も解けない問題・比べる問題が少ない・上限を超える は積まずに理由と直し方の案を出す。
    //   守りが無いのは積んで知らせる。止める EXAM_ADD_PREFLIGHT=off・1本だけ通す --force（scripts/lib/exam-preflight.ts）
    if (job.runner === "brain-exam" && ids.length && preflightOn()) {
      const rp = (() => { try { return jobRepsPlan(job, ids).reps; } catch { return {} as Record<string, number>; } })();
      const unsolvable: Record<string, string> = {};
      try { for (const [id, why] of readGateExcluded(cwd)) if (ids.includes(id)) unsolvable[id] = `申込の門で外れた${why ? `・${String(why).slice(0, 40)}` : ""}`; } catch { /* 一覧が無ければ見ない */ }
      const neverPassed: Record<string, string> = {};
      for (const id of ids) { if (unsolvable[id]) continue; try { const u = unsolvableFromObs(readObs(id)); if (u) neverPassed[id] = u; } catch { /* 記録が無ければ見ない */ } }
      // 2026-12-09 作業員L2代目（統括役 13:12 ③・EXAM_ADD_SKIP_BRAIN_NULL=on・既定 off）: 直近7日の結果の口で「ブレインが null で一度も解けていない」問題も外す
      try {
        const pfm = await import("./lib/exam-preflight");
        if (pfm.skipBrainNullOn(process.env) && !flag("force")) {
          const since = Date.now() - 7 * 86_400_000, want = new Set(ids), marks: import("./lib/exam-preflight").RowMark[] = [];
          for (const f of readdirSync(RES).filter((x) => x.endsWith(".out.log") && !/-probe-(off|on)\.out\.log$/.test(x))) {
            let st: ReturnType<typeof statSync>; try { st = statSync(join(RES, f)); } catch { continue; }
            if (st.mtimeMs < since) continue;
            let txt = ""; try { txt = readFileSync(join(RES, f), "utf8"); } catch { continue; }
            for (const r of pfm.parseRowMarksText(txt)) if (want.has(r.id)) marks.push({ ...r, label: f.replace(/\.out\.log$/, ""), atMs: st.mtimeMs }); // 網で止まった null は印を付けて数えない
          }
          const bn = pfm.brainNullNeverSolved(marks, ids.filter((id) => !unsolvable[id]));
          for (const [id, why] of Object.entries(bn)) unsolvable[id] = why;
          if (Object.keys(bn).length) log(`  積む前の関所: ブレインが null（網で止まった null は除く）で一度も解けていない問題 ${Object.keys(bn).join(",")}（EXAM_ADD_SKIP_BRAIN_NULL=on・--force で越える）`);
        }
      } catch { /* 読めなければ外さない */ }
      const examNight = join(cwd, "..", "exam-night");
      const pf = preflightAdd({
        runner: job.runner, cwd, hasEnvFile: existsSync(join(cwd, ".env.local")), fallbackCwd: existsSync(join(examNight, ".env.local")) && examNight !== cwd ? examNight : null,
        ids, guards: job.guards ?? [], planUsd: plan.cost.usd, capUsd: job.capUsd ?? null, reps: rp, unitUsd: job.stage === "draft" ? DRAFT_USD_PER_REP : BRAIN_USD_PER_REP,
        unsolvable, neverPassed, dig: !!job.dig,
      });
      for (const w of pf.warns) log(`  ⚠ ${w}`);
      if (pf.go && pf.drop.length) { for (let k = ids.length - 1; k >= 0; k--) if (pf.drop.includes(ids[k])) ids.splice(k, 1); job.only = ids.join(","); if (job.guards) job.guards = job.guards.filter((g) => !pf.drop.includes(g)); log(`  外した: ${pf.drop.join(",")}（残り ${ids.length}問）`); }
      if (!pf.go && !flag("force")) throw new Error(`積まない（点検）: ${pf.blocks.join("／")}${pf.hints.length ? `。案: ${pf.hints.join("／")}` : ""}（それでも積む時は --force・点検を止める EXAM_ADD_PREFLIGHT=off）`);
      if (!pf.go) log(`  --force で点検を越えて積む: ${pf.blocks.join("／")}`);
    }
    // 2026-11-21 作業員H（1晩の上限は全員で $10・竹内さんの決め）: その晩に積んだ依頼の上限の合計で超えるなら積まない（EXAM_NIGHT_CAP_USD・既定 10・=off で止める）
    (job as ExamJob & { planUsd?: number }).planUsd = Number(plan.cost.usd.toFixed(4));
    if (job.runner === "brain-exam") {
      // 2026-12-26 統括役（W1 の指摘・12/10 の決め・07d4d82a）: 係がすべて OpenAI の依頼は晩の上限に $0 で数える（cmd の OpenAI の目と同じ・OpenAI は余りの関所が見る）
      const oaOnly = brainExamAllOpenai({ env: (job.env ?? null) as Record<string, string> | null, stage: job.stage === "draft" || plan.stage === "draft" ? "draft" : "brain" });
      const nightUsd = oaOnly ? 0 : plan.cost.usd;
      const rr = nightUsd > 0 ? await realmissReserveFor(job) : NO_RESERVE; // 2026-12-26 統括役（#1707・a42e7458）: 本物の外れの表の取り分を先に引く
      const nb0 = nightBudgetGate(nightJobsForBudget(), nightUsd, gateNowMsOf(job), capAfterReserve(rr)); // 2026-11-21: この依頼も見込みで数える（cap ではない）・12/26 #1829: この依頼が流れる晩で
      // 2026-11-30 作業員A（EXAM_GATE_ACTUAL_RATIO・既定 off・段階で読む・統括役の決め）: 前の3晩の 実際÷見込み の比を掛けた関所を並べて記録。
      //   off の間は記録だけ（exam-cache/gate-actual-ratio.jsonl・「実際の比なら入った組」を数晩数えてから on を決める）。on の時だけ比を掛けた方で決める
      let nb = nb0;
      try {
        const nj = nightJobsForBudget(); const ar = actualRatioOf(nj, Date.now());
        if (ar.ratio != null) {
          const nb2 = nightBudgetGateRatio(nj, nightUsd, gateNowMsOf(job), capAfterReserve(rr), ar.ratio);
          const ratioOn = stagedOn("EXAM_GATE_ACTUAL_RATIO", process.env, STAGE_OFF);
          log(`  晩の上限（実際の比 ${ar.ratio}・前の3晩 ${ar.n}本 実際 $${ar.actualUsd}／見込み $${ar.planUsd}・${ratioOn ? "on" : "記録だけ"}）: ${nb2.go ? "入る" : "入らない"}${!nb0.go && nb2.go ? "（gate:actual_ratio 実際の比なら入った）" : ""}`);
          appendFileSync(join(examCacheRoot(), "gate-actual-ratio.jsonl"), JSON.stringify({ at: new Date().toISOString(), label, ratio: ar.ratio, n: ar.n, goNow: nb0.go, goRatio: nb2.go, on: ratioOn, planUsd: Number(plan.cost.usd.toFixed(4)) }) + "\n");
          if (ratioOn) nb = nb2;
        }
      } catch (e) { log(`  晩の上限（実際の比）: 数えられない（${e instanceof Error ? e.message.slice(0, 60) : e}）`); }
      if (!nb.go && !flag("force")) throw new Error(`積まない（晩の上限）: ${nb.why}${rr.note}。統括役に知らせる・急ぎなら --force`);
      log(`  晩の上限: ${nb.why}${rr.note}${oaOnly ? "（係がすべて OpenAI＝この依頼は $0 で数える・OpenAI は下の OpenAI の晩で数える）" : ""}${!nb.go ? "（--force で越えて積む）" : ""}`);
      openaiAddGate(job); // 2026-12-28 統括役（#1953・d2c52b34）
    }
    const sug = kindSuggest({ kind, switchName: base.switch, label }); if (sug) log(`  （${sug}）`);
    try { appendFileSync(join(examCacheRoot(), "exam-plans.jsonl"), JSON.stringify({ at: new Date().toISOString(), label, route: plan.route, ids: plan.ids, usd: Number(plan.cost.usd.toFixed(4)), stage: plan.stage, claude: plan.claude.ids, gate: plan.gate }) + "\n"); } catch { /* 記録できなくても積む */ }
    if (plan.route === "yardstick") {
      ensureDirs();
      writeFileSync(join(RES, `${label}.json`), JSON.stringify({ label, owner: base.owner, switch: base.switch, runner: "yardstick", verdict: plan.line, at: new Date().toISOString() }, null, 1));
      log(`積まない: ${label}（${plan.gate.go ? "" : plan.gate.why}）`);
      return;
    }
  }
  // 2026-11-04 (c): 12問を超える試験の依頼は、足す時に12問ずつに分ける（揺れる問題は入っている側に付ける）
  // 2026-11-05 作業員1（統括役の指示）: 12問に加えて、見積もりの時間（回数×前と今×レーン・古い作業ツリーは1レーン）が上限に収まらない依頼も分ける（EXAM_ADD_SPLIT_BY_TIME=off で12問だけ）
  const parts = (() => {
    if (job.runner !== "brain-exam" || !job.only) return [] as string[][];
    const ids0 = job.only.split(",").filter(Boolean);
    if (process.env.EXAM_ADD_SPLIT_BY_TIME === "off") return splitIds(ids0);
    const rp0 = jobRepsPlan(job, ids0);
    const src = (() => { try { return readFileSync(join(job.cwd, "scripts", "brain-exam.ts"), "utf8"); } catch { return ""; } })();
    const g = staleExamGuard(src, null, job.maxMin ?? Number(process.env.EXAM_JOB_MAX_MIN ?? "40"), Number(process.env.EXAM_JOB_OLD_MAX_MIN ?? "120"));
    const lanes = g.laneOld ? 1 : Math.max(1, Math.round(Number(process.env.EXAM_CONCURRENCY ?? "4") * 0.75));
    const est = estimateJobMin(ids0, rp0.reps, { lanes });
    const ps = splitByTime(ids0, rp0.reps, { lanes, maxMin: g.maxMin });
    log(`  見積もり: ${ids0.length}問・回 ${Object.values(rp0.reps).reduce((a, b) => a + b, 0)}×前と今・${lanes}レーン${g.laneOld ? "（古い作業ツリー）" : ""} → 約${est}分（上限 ${g.maxMin}分）${ps.length > 1 ? ` → ${ps.length}本に分ける（1本 約${ps.map((x) => estimateJobMin(x, rp0.reps, { lanes })).join("・")}分）` : ""}`);
    return ps;
  })();
  // 2026-12-12 晩 作業員R4（統括役 (E) 優先1）: 分けた後の依頼ごとに「全部の問題が両方で解けても比べた問題の線に届かない」物を出す
  //   （問題 1〜2問・分けた側に狙い --eff が0）。既定は記録だけ（EXAM_ADD_COMPARE_GATE=on で断る・--force で越える・=off で止める）。scripts/lib/exam-compare-gate.ts
  if (job.runner === "brain-exam" && job.only) {
    try {
      const G = await import("./lib/exam-compare-gate");
      const mode = G.compareGateMode(process.env);
      if (mode !== "off") {
        const L = await import("./lib/exam-compare-line");
        const fileOn = (() => { try { return /^\s*EXAM_COMPARE_LINE_EFF\s*=\s*["']?on["']?\s*$/im.test(readFileSync(join(job.cwd, ".env.local"), "utf8")); } catch { return false; } })();
        const ps = parts.length > 1 ? parts.map((ids, k) => ({ label: `${job.label}-p${k + 1}`, ids })) : [{ label: job.label, ids: job.only.split(",").filter(Boolean) }];
        const g = G.compareGate(ps, { eff: job.eff, guards: job.guards, compareLineOn: L.compareLineEffOn(process.env) || fileOn, dig: !!job.dig });
        if (g.hits.length) {
          const block = mode === "on" && !flag("force");
          try { appendFileSync(join(examCacheRoot(), "compare-gate.jsonl"), JSON.stringify({ at: new Date().toISOString(), label: job.label, mode, blocked: block, planUsd: (job as ExamJob & { planUsd?: number }).planUsd ?? null, hits: g.hits }) + "\n"); } catch { /* 記録できなくても積むのは止めない */ }
          if (block) throw new Error(`積まない（比べた問題の線）: ${g.line}。問題を3問以上にまとめる・分けた側に狙いを入れる（--eff）か、--force（止める EXAM_ADD_COMPARE_GATE=off）`);
          log(`  ⚠ 比べた問題の線（${mode === "on" ? "--force で越えて積む" : "記録だけ・EXAM_ADD_COMPARE_GATE=on で断る"}）: ${g.line}`);
        }
      }
    } catch (e) { if (String(e).includes("積まない")) throw e; /* 読めない時は止めない */ }
  }
  dupGuardBeforeWrite(job);
  if (parts.length > 1) {
    parts.forEach((ids, k) => {
      const pj: ExamJob = { ...job, ...(partPlanUsd((job as ExamJob & { planUsd?: number }).planUsd, ids.length, parts.flat().length) != null ? { planUsd: partPlanUsd((job as ExamJob & { planUsd?: number }).planUsd, ids.length, parts.flat().length) } : {}), id: `${job.id}-${k + 1}`, label: `${job.label}-p${k + 1}`, only: ids.join(","), flaky: (job.flaky ?? []).filter((x) => ids.includes(x)), createdAt: new Date(Date.parse(job.createdAt) + k).toISOString() };
      writeFileSync(join(ROOT, `${pj.createdAt.replace(/[:.]/g, "-")}-${pj.label}.json`), JSON.stringify(pj, null, 1));
    });
    log(`足した: ${job.label} を ${parts.length}本に分けた（12問まで・時間の見積もりで: ${parts.map((x, k) => `${job.label}-p${k + 1}=${x.length}問`).join("・")}）`);
    return;
  }
  const f = join(ROOT, `${job.createdAt.replace(/[:.]/g, "-")}-${job.label}.json`);
  writeFileSync(f, JSON.stringify(job, null, 1));
  log(`足した: ${job.label}（${job.owner}・${job.switch}・${job.runner === "tsc" ? `tsc（${job.cwd}）` : job.runner === "cmd" ? `${job.cmds!.length}本の試験` : `${job.only || "rag"}・${job.repeat}回${job.flaky?.length ? `・揺れる ${job.flaky.join(",")}` : ""}`}）`);
}

/**
 * 2026-11-21 作業員H（KB d57f27eb「組が悪化した時だけスイッチごとに分けて流し直す」・統括役の頼み）: --bisect=<済んだ依頼の label>
 *   その依頼の env のスイッチを半分ずつ2本（<label>-bA・-bB）にし、悪化した問題（確かな悪化＋道の悪化）だけを同じ作業ツリー・段・回数で積む。
 *   悪化が出た方にもう一度 --bisect をかければスイッチ1つまで絞れる。--priority・--cap-usd は付ければ上書き（無ければ元の依頼の物）
 */
function bisectJob(label: string): void {
  ensureDirs();
  const file = readdirSync(DONE).filter((f) => f.endsWith(`-${label}.json`)).sort().pop();
  if (!file) throw new Error(`--bisect: 済んだ依頼 ${label} が done に無い`);
  const job = JSON.parse(readFileSync(join(DONE, file), "utf8")) as ExamJob;
  const res = readJson<{ worseSure?: Array<string | { id: string }>; pathWorse?: Array<string | { id: string }> }>(join(RES, `${label}.json`), {});
  const idOf = (x: string | { id: string }) => (typeof x === "string" ? x.split(/[\s（(]/)[0] : x.id);
  const worse = [...(res.worseSure ?? []), ...(res.pathWorse ?? [])].map(idOf).filter(Boolean);
  const plan = bisectPlan({ label: job.label, env: job.env ?? {}, only: job.only }, worse);
  if ("error" in plan) { log(`--bisect ${label}: 積まない（${plan.error}）`); return; }
  const now = Date.now();
  plan.children.forEach((c, k) => {
    const nj: ExamJob = { ...job, id: `${job.id}-b${c.half}`, label: c.label, env: c.env, only: c.only, switch: `${job.switch}（${c.half}: ${c.switches.join(",")}）`, flaky: (job.flaky ?? []).filter((x) => c.only.split(",").includes(x)), guards: [], createdAt: new Date(now + k).toISOString(), tries: 0 };
    if (arg("priority")) (nj as unknown as Record<string, unknown>).priority = Number(arg("priority"));
    if (Number(arg("cap-usd")) > 0) nj.capUsd = Number(arg("cap-usd"));
    delete (nj as { file?: string }).file;
    writeFileSync(join(ROOT, `${nj.createdAt.replace(/[:.]/g, "-")}-${nj.label}.json`), JSON.stringify(nj, null, 1));
    log(`足した（二分）: ${nj.label}・${c.switches.length}スイッチ（${c.switches.join(",")}）・悪化した ${c.only.split(",").length}問（${c.only}）`);
  });
}

// ─── 流す・結果を読む ─────────────────────────────────────────────────────
function summarize(out: string): { worse: number | null; better: number | null; pass: string | null; usd: string | null; usdOpenai: string | null } {
  const last = (re: RegExp) => { const ms = [...out.matchAll(re)]; return ms.length ? ms[ms.length - 1] : null; };
  const w = last(/悪くなった (\d+)/g), b = last(/良くなった (\d+)/g), p = last(/合格 前 (\d+) → 今 (\d+)/g);
  // 2026-12-25 作業員W2（#1680・竹内さんの決め 12/24 KB 061d883d）: 「DeepSeek・Jev 等」のうち OpenAI（llm-test-harness の「うち OpenAI N回 $Y」）。OpenAI の余りの内＝晩の上限（Claude と DeepSeek）とは別に数える
  // 2026-12-31 作業員W2（台帳 #2037）: 費用の2つの読み（usd・usdOpenai）は exam-cost-gate.examOutUsdOf へ移した（前の2行と1字も同じ読み・試験 exam-cmd-usd-openai が前の形と比べる）＝cmd の係も同じ読みで結果に usdOpenai を書く
  const cost = examOutUsdOf(out);
  return { worse: w ? Number(w[1]) : null, better: b ? Number(b[1]) : null, pass: p ? `${p[1]}→${p[2]}` : null, usd: cost.usd, usdOpenai: cost.usdOpenai };
}
const resultsDirOf = (cwd: string) => join(cwd, "scripts", "brain-exam", "results");
function readRows(f: string): RowLite[] {
  if (!existsSync(f)) return [];
  const out: RowLite[] = [];
  for (const l of readFileSync(f, "utf8").split("\n")) { if (!l.trim()) continue; try { out.push(JSON.parse(l) as RowLite); } catch { /* 書きかけ */ } }
  return out;
}
/** 止めた試験の書きかけの最後の行を落とす（--report が読めるように） */
function dropPartialLines(f: string): void {
  if (!existsSync(f)) return;
  const ok = readFileSync(f, "utf8").split("\n").filter((l) => { if (!l.trim()) return false; try { JSON.parse(l); return true; } catch { return false; } });
  writeFileSync(f, ok.join("\n") + (ok.length ? "\n" : ""));
}
const baseLabelOf = (cwd: string, label: string): string | null => {
  const j = readJson<{ commit?: string; cfg?: string } | null>(join(resultsDirOf(cwd), `${label}.baseline.json`), null);
  return j?.commit && j.cfg ? `main-${j.commit.slice(0, 7)}-${j.cfg}` : null;
};
function killTree(pid?: number): void { try { if (pid) execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* 終わった */ } }
/** npx tsx を子で動かす（出力は outFile に足す）。終わりを待つ */
function runTsx(cwd: string, argv: string[], env: Record<string, string>, outFile: string): { child: ReturnType<typeof spawn>; done: Promise<number | null> } {
  // 2026-11-29 作業員L（#670・Claude との差を見る組）: 依頼の env に LLM_TEST_FINAL_CLAUDE=1 がある時だけ、最後の Claude の確かめで流す（LLM_TEST_MODE を付けない＝
  //   llm-test-harness は両方付くと止まる）。それ以外は今まで通り deepseek-all
  const finalClaude = String(env.LLM_TEST_FINAL_CLAUDE ?? "").trim() === "1";
  return runNpx(cwd, ["tsx", "--env-file=.env.local", ...argv], { ...env, ...(finalClaude ? {} : { LLM_TEST_MODE: "deepseek-all" }), EXAM_DAILY_CAP_USD: process.env.EXAM_DAILY_CAP_USD ?? "30" }, outFile);
}
/**
 * 2026-12-24 作業員W2（台帳 #1631）: 晩の費用0の仕事の間で、手元の全部の DB の要求が直近5分で 上限×300本 以上なら下がるまで待つ（最長10分）。
 *   仕事の中は待たせない＝各仕事の上限時間（2〜40分）で切られない・中の時間は変わらない（1本ごとに 6／秒で待たせると、晩の117本は 50分→75分の見込み・毎朝の1枚は 20分→47分で25分の上限に当たる）。
 *   上限は係の env か config.json の examEnv の EXAM_DB_RPS（既定 6・0 で待たない）。数えの置き場は係が子に渡す EXAM_DB_THROTTLE_DIR
 */
async function paceNightDb(script?: string): Promise<PaceResult> {
  const env = { ...process.env, ...configExamEnv() };
  const c = dbRpsOf(env), dir = String(process.env.EXAM_DB_THROTTLE_DIR ?? "").trim();
  if (!c || !(c.rps > 0) || !dir) return { waitedMs: 0, before: 0, cap: 0, capped: false };
  // 2026-12-26 統括役（台帳 #1821）: 直近1時間も見る（5分の窓だけでは大きく読む仕事が続くと1時間の線を越えた・12/25 の晩 22時台 25,592本）。
  //   次の仕事の見込み＝前の晩までの同じ台本の一番多い読み（全部の記録の表 8,662本など）を足して上限以上なら待つ。止める: EXAM_DB_HOUR_PACE=off
  try {
    const hourCap = dbHourCapOf(env, c.rps);
    const hourReserve = hourCap > 0 && script ? expectedReadsOf(dir, script, Date.now()) : 0;
    return await paceMachine({ dir, rps: c.rps, hourCap, hourReserve });
  } catch { return { waitedMs: 0, before: 0, cap: 0, capped: false }; }
}
function runNpx(cwd: string, argv: string[], env: Record<string, string>, outFile: string): { child: ReturnType<typeof spawn>; done: Promise<number | null> } {
  const fd = openSync(outFile, "a");
  // Windows は shell 経由で動かす＝空白・日本語のあるパス（C:\Users\竹内 悠馬\…）は引用符で包む
  const q = (a: string) => (process.platform === "win32" && /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
  // 2026-11-29 作業員L: 最後の Claude の確かめ（LLM_TEST_FINAL_CLAUDE=1）の依頼は、係の親の env の LLM_TEST_MODE も外す（両方付くと llm-test-harness が止める）
  const merged: Record<string, string | undefined> = { ...process.env, ...env };
  if (String(env.LLM_TEST_FINAL_CLAUDE ?? "").trim() === "1" && !env.LLM_TEST_MODE) delete merged.LLM_TEST_MODE;
  const child = spawn(process.platform === "win32" ? "npx.cmd" : "npx", argv.map(q), { cwd, shell: process.platform === "win32", env: merged as NodeJS.ProcessEnv, stdio: ["ignore", fd, fd] });
  const done = new Promise<number | null>((res) => child.on("close", (c) => { try { closeSync(fd); } catch { /* */ } res(c); }));
  return { child, done };
}
/** 止めた試験の片付け（テストの会話の行を id で消す・exam-brain.ts --cleanup の手順） */
/**
 * 2026-12-09 作業員L2（統括役の頼み・on3d-p1 の probe で片付けが片側約40秒＝YUMA2〜5 を1つずつ約10秒）: opts.parallel の時は会話ごとの片付けを同時に回す。
 *   会話は別々（同じ会話を2回片付けない）なので順番は要らない。止めずに片付けを飛ばす形（probe の子が DB に書かない段）は、
 *   brain-exam が問題の会話を DB に入れてからブレインに読ませる作り＝書かない段が無いので取らない。係の EXAM_PROBE_CLEANUP_PARALLEL=on の時の probe の子だけ（既定 off・本番の回は今のまま1つずつ）
 */
async function cleanupRun(cwd: string, label: string, outFile: string, startSize = 0, opts: { parallel?: boolean } = {}): Promise<void> {
  // 2026-11-05 作業員1（弱い所 id 293）: この回の出力（startSize から）のレーン・main の子の会話を全部、その label で片付ける
  const all = existsSync(outFile) ? readFileSync(outFile) : Buffer.alloc(0);
  const out = all.subarray(Math.min(startSize, all.length)).toString("utf8");
  const targets = cleanupTargets(out, label);
  if (!targets.length) { log(`  片付け: テストの会話が読めない → 手で exam-brain.ts --cleanup --conv=YUMA2〜7 --label=${label} --from=${cwd} --apply`); return; }
  const mainWt = join(cwd, "..", "brain-exam-main");
  const one = async (t: (typeof targets)[number]) => {
    const from = t.child ? mainWt : cwd;
    const r = runTsx(cwd, ["scripts/exam-brain.ts", "--cleanup", `--conv=${t.conv}`, `--label=${t.label}`, `--from=${from}`, "--apply"], {}, outFile);
    const c = await r.done;
    log(`  片付け: ${t.conv}・label ${t.label}${t.child ? "（main の子）" : ""} → ${c === 0 ? "済み" : `失敗（終わりの番号 ${c}）→ 手で同じ片付けを`}${opts.parallel ? "（同時）" : ""}`);
  };
  if (opts.parallel && (await import("./lib/exam-input-probe")).cleanupParallelOk(targets)) { await Promise.all(targets.map(one)); return; }
  for (const t of targets) await one(t);
}
function cfg(): { releaseOrder?: string; notify?: Record<string, string> } { const c = readJson<{ releaseOrder?: string; notify?: Record<string, string> }>(CONFIG, {}); const a = arg("release-order"); if (a && a !== c.releaseOrder) { c.releaseOrder = a; writeFileSync(CONFIG, JSON.stringify(c, null, 1)); } return c; }
function writeBack(j: ExamJob, status: string): void {
  const f = cfg().releaseOrder;
  if (!f || !j.switch) return;
  try {
    const r = updateReleaseOrder(readFileSync(f, "utf8"), j.switch, status);
    if (r.changed) { writeFileSync(f, r.md); log(`  入れる順番の表に書いた: ${j.switch} → ${status}`); } else log(`  入れる順番の表にスイッチ ${j.switch} の行が無い（書かない）`);
  } catch (e) { log(`  入れる順番の表に書けない: ${String(e).slice(0, 120)}`); }
}
/**
 * 2026-12-07 作業員D（統括役の決め）: 係が流す直前の影の関所。作業員は鍵の無い作業ツリーから --add する＝積む時の関所は「読めない」で積む。
 *   係（exam-night の env・鍵あり）が流す直前に見直し、影で上げる・止めると決まった直しは流さず、理由を結果に残して済みへ（入れる順番の表には書かない）。
 *   DeepSeek の上げる候補は Claude の確かめ（LLM_TEST_FINAL_CLAUDE=1）だけ流す・--force で積んだ依頼・掘り（--dig）は通す。読めない時は流す。止める EXAM_SHADOW_GATE=off
 */
async function shadowSkipAtRun(j: ExamJob & { file: string }): Promise<boolean> {
  if (j.runner !== "brain-exam" || j.dig || j.shadowForce || !shadowGateOn(process.env)) return false;
  try {
    const sws = jobSwitchesOf(j.switch, j.env);
    if (!sws.length) return false;
    const verdicts = await loadShadowVerdicts(sws);
    if (!verdicts) return false;
    const sg = shadowGate({ switches: sws, verdicts, finalClaude: isFinalClaudeEnv(j.env) });
    log(`  流す前の${sg.line}`);
    if (!sg.block) return false;
    const at = new Date().toISOString();
    const verdict = `流さない（影の比べで決まった）: ${sg.line}`;
    writeFileSync(join(RES, `${j.label}.json`), JSON.stringify({ label: j.label, owner: j.owner, switch: j.switch, verdict, skippedBy: "shadow-gate", at }, null, 1));
    appendFileSync(join(RES, "results.md"), `| ${at.slice(0, 16)} | ${j.switch} | ${j.owner} | ${j.label} | ${verdict.replace(/\|/g, "／")} | - | - | 影 |\n`);
    moveJobToDone(j.file, j.label);
    log(`  ⏭ ${j.label}: ${verdict}（越える時は --force で積み直す）`);
    return true;
  } catch { return false; }
}
// 2026-12-27 統括役（#1888・流れの点検 exam_results_in_db の偽の赤）: 依頼の終わりの DB の書き込み（exam_runs・脚ごとの欠け）を覚え、見回りの頭で待つ
//   （待たずに流すと、直後の同期の長い仕事＝朝の1枚 22分の間ずっと書き込みが止まる・scripts/lib/pending-writes.ts の注）
const PENDING_DB = createPendingWrites();
// 2026-12-08 作業員C（統括役・係が16時間止まっていた）: 係の鍵の鼓動と、他の係の止まりの見張り（scripts/lib/runner-lock.ts）
let RUN_LOCK_PATH: string | null = null;
/** 鍵の鼓動を書く。blockMs＝これから同期で止まる長さ（その間は止まり扱いにしない） */
function beatLock(blockMs = 0): void {
  if (!RUN_LOCK_PATH) return;
  try {
    const cur = readJson<rl.RunnerLock | null>(RUN_LOCK_PATH, null);
    if (cur?.pid !== process.pid) return;
    const now = Date.now();
    writeFileSync(RUN_LOCK_PATH, JSON.stringify({ ...cur, beatAt: new Date(now).toISOString(), ...(blockMs > 0 ? { blockingUntil: new Date(now + blockMs + 60_000).toISOString() } : { blockingUntil: undefined }) }));
  } catch { /* 鼓動が書けなくても続ける */ }
}
/** 長く止まる同期の呼び出しの前に鼓動を書いてから呼ぶ（timeout の間は止まり扱いにしない） */
// 2026-12-28 統括役（#1997・流れの点検 night_zero_cost_jobs）: 子の出力の受け取りの上限。spawnSync の既定 1MB を超えた台本は ENOBUFS で殺され（終わりの番号 null）、
//   晩の費用0の仕事の audit-pickup-scores が 12/12 ごろから20晩落ちていた（資料の文を多く出す）。呼ぶ側が maxBuffer を渡した時はその値
const SPAWN_MAX_BUFFER = 32 * 1024 * 1024;
function spawnSyncBeat(cmd: string, argv: string[], opts: import("node:child_process").SpawnSyncOptionsWithStringEncoding): import("node:child_process").SpawnSyncReturns<string> {
  beatLock(opts?.timeout ?? 30 * 60_000);
  try { return spawnSync(cmd, argv, { maxBuffer: SPAWN_MAX_BUFFER, ...opts }); } finally { beatLock(); }
}
/** 係の鍵を全部見て、止まった・いない・使い回しの係を統括役へ知らせる（notify.jsonl・同じ状態は1回だけ）。返り値は知らせた行 */
function watchRunners(o: { print?: boolean } = {}): string[] {
  const out: string[] = [];
  try {
    const now = Date.now();
    const names = [...rl.WATCHED_LOCKS, "run-remote.lock"].filter((n) => (n !== "run-remote-2.lock" && n !== "run-remote.lock") || existsSync(join(ROOT, n)));
    // 前の形の係（run-remote.lock）が動いている間は run-remote-1.lock の「いない」を知らせない
    if (existsSync(join(ROOT, "run-remote.lock")) && !existsSync(join(ROOT, "run-remote-1.lock"))) names.splice(names.indexOf("run-remote-1.lock"), 1);
    const states = names.map((name) => {
      const lock = readJson<rl.RunnerLock | null>(join(ROOT, name), null);
      const state = lock?.pid === process.pid ? "alive" as const : rl.holderState(lock, { nowMs: now, isAlive: rl.pidAlive, startOf: rl.processStartMs, staleMs: rl.staleMs() });
      if (o.print) console.log(rl.stateWhy(name, state, lock, now));
      return { name, state, pid: lock?.pid, lock };
    });
    const seenFile = join(ROOT, "runner-watch.json");
    const { send, next } = rl.alertsToSend(states, readJson<Record<string, string>>(seenFile, {}));
    for (const s of send) {
      const st = states.find((x) => x.name === s.name)!;
      const msg = `係の見張り: ${rl.stateWhy(s.name, s.state, st.lock, now)}。起こし直す: npx tsx --env-file=.env.local scripts/exam-conductor.ts --run${s.name.startsWith("run-remote") ? ` --remote --lane=${s.name.match(/run-remote-(\d)/)?.[1] ?? "1"}` : ""}`;
      appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date(now).toISOString(), to: "main", owner: "係の見張り", label: `runner-watch-${s.name}`, msg }) + "\n");
      log(`  📣 知らせる: to=main ${msg}`);
      out.push(msg);
    }
    writeFileSync(seenFile, JSON.stringify(next, null, 1));
  } catch (e) { log(`  係の見張り: 見られない（${String(e instanceof Error ? e.message : e).slice(0, 120)}）`); }
  return out;
}
/** tsc-remote の同じ作業ツリーを2つのレーンが同時に上げない（印は exam-queue/remote-busy/）。取れたら true */
function takeCwdBusy(cwd: string): boolean {
  const dir = join(ROOT, "remote-busy"); mkdirSync(dir, { recursive: true });
  const f = join(dir, rl.cwdBusyName(cwd));
  const cur = readJson<rl.RunnerLock | null>(f, null);
  if (cur?.pid && cur.pid !== process.pid) {
    const st = rl.holderState(cur, { nowMs: Date.now(), isAlive: rl.pidAlive, startOf: rl.processStartMs, staleMs: 120 * 60_000 });
    if (!rl.mayTakeLock(st)) return false;
  }
  writeFileSync(f, JSON.stringify({ pid: process.pid, at: new Date().toISOString(), startedAt: rl.selfStartedAtIso(), cwd }));
  return true;
}
function dropCwdBusy(cwd: string): void { try { const f = join(ROOT, "remote-busy", rl.cwdBusyName(cwd)); if (readJson<{ pid?: number } | null>(f, null)?.pid === process.pid) unlinkSync(f); } catch { /* */ } }
/** 2026-11-04 依頼の取り合いを防ぐ（流す役が2つ＝試験の列と tsc-remote の列）: 依頼のファイルを .claimed に付け替えられた方だけが流す */
function claimJob(j: ExamJob & { file: string }): boolean {
  if (j.file.endsWith(".claimed")) return true;
  // 2026-12-09 作業員L2代目（統括役・リモートのレーン1と2が d-turn-age-size-1209 を 1ms 差で二重に取り、後のレーンが finish の ENOENT で落ちた）:
  //   依頼ごと（id・tries）の鍵を O_EXCL で作れたレーンだけが取る（scripts/lib/exam-claim-lock.ts）。止める: EXAM_CLAIM_LOCK=off
  const lockOn = cl.claimLockOn();
  if (lockOn && !cl.acquireClaimLock(ROOT, j, `${flag("remote") ? "remote" : "exam"}-${arg("lane") || "1"}`)) { log(`  ⏭ ${j.label}: 別のレーンが先に取った（取りの鍵）→ 飛ばす`); return false; }
  // 2026-12-27 統括役（#1888）: 付け替えた .claimed の時刻を取った時にする（付け替えは積んだ時の時刻のまま＝固まりの見張りが「取った印から 672分」と読んだ・renameClaimed の注）
  try { j.file = cl.renameClaimed(j.file); return true; } catch { if (lockOn) cl.releaseClaimLock(ROOT, j); return false; }
}
/** 2026-12-09 作業員L2代目: 済みへ移す。元が無い（別のレーンが先に移した）時は落ちずに記録だけ */
function moveJobToDone(file: string, label?: string): void {
  if (!cl.moveToDoneSafe(file, join(DONE, file.split(/[\\/]/).pop()!.replace(/\.claimed$/, "")))) log(`  ⚠ ${label ?? file}: 済みへ移す元が無い（別のレーンが先に移した）→ 記録だけ・落ちない`);
}
/** 順番待ちに戻す（取った印を外して元の名前で書く） */
/** 2026-11-04 作業員6（統括役の指示）: 立ち上がりの失敗（モジュールが無い等＝試験が流れていない）を見分ける。11/04 00:30Z の grp-reply-tag は node_modules が空で落ちたのに「確かな悪化0」で済みになった */
export const START_CRASH_RE = /MODULE_NOT_FOUND|Cannot find (?:module|package) ['"@]|ERR_MODULE_NOT_FOUND|\.env\.local: not found/;   // 11/04 02:39Z: 作業ツリーに .env.local が無く全部の本が 9 で落ちた
export const CRASH_STOP_AFTER = 3;
/** 立ち上がりで落ちた時: 済みにせず待ちに戻す。同じ依頼が3回続けて落ちたら止めて知らせる（true＝片付けた） */
function handleStartCrash(j: ExamJob & { file: string }, text: string, outFile: string): boolean {
  const m = text.match(START_CRASH_RE);
  if (!m) return false;
  const n = (j.crashes ?? 0) + 1;
  if (n >= CRASH_STOP_AFTER) {
    const verdict = `立ち上がりで ${n}回続けて落ちた（${m[0]}）→ 止めた・手で直してから足し直す`;
    finish({ ...j, crashes: n }, { label: j.label, owner: j.owner, switch: j.switch, verdict, crashes: n, at: new Date().toISOString() },
      `| ${new Date().toISOString().slice(0, 16)} | ${j.switch} | ${j.owner} | ${j.label} | ${verdict} | - | - | ? |`, `試験 ${j.label}: ${verdict}`);
    log(`  ⛔ ${j.label}: ${verdict}（${outFile}）`);
    return true;
  }
  requeueJob({ ...j, crashes: n, notBefore: new Date(Date.now() + 10 * 60_000).toISOString() });
  log(`  立ち上がりで落ちた（${m[0]}・${n}回目）→ 済みにせず順番待ちに戻した（${j.label}・10分後から）`);
  return true;
}
function requeueJob(j: ExamJob & { file: string }): void {
  const orig = j.file.replace(/\.claimed$/, "");
  writeFileSync(orig, JSON.stringify({ ...j, tries: j.tries + 1, file: undefined }, null, 1));
  if (orig !== j.file) { try { unlinkSync(j.file); } catch { /* */ } }
}
/** 2026-12-15 作業員W4（台帳 #868）: runner=cmd の exam-aix-text の組を欄の有る無しで判定（off なら null・読めなければ理由の文） */
function aixFieldVerdictOfRun(j: ExamJob, logPart: string): string | null {
  if (aixFieldVerdictMode() === "off" || !(j.cmds ?? []).some((c) => /exam-aix-text\.ts/.test(c))) return null;
  try {
    const files = aixResultFilesOf(logPart).filter((f) => existsSync(f));
    type Run = { meta?: AixResultMeta; rows: AixResultRow[] };
    const runs = files.map((f) => JSON.parse(readFileSync(f, "utf8")) as Run);
    const pair = String(j.switch ?? "").split(/[,+\s]+/).filter(Boolean).map((sw) => pickOffOn(runs, sw)).find(Boolean) ?? null;
    if (!pair) return `読めない（off と on の結果の組が決まらない・結果 ${files.length}本）`;
    const qfile = aixQfileOf((j.cmds ?? []).find((c) => /exam-aix-text\.ts/.test(c)) ?? "");
    const qpath = /^[A-Za-z]:|^\//.test(qfile) ? qfile : join(examCacheRoot(), "aix-text-exam", qfile);
    const qs = new Map((JSON.parse(readFileSync(qpath, "utf8")) as { questions: AixQuestion[] }).questions.map((q) => [q.id, q]));
    return aixFieldVerdict(compareAixFields(qs, pair.off.rows, pair.on.rows).diffs).line;
  } catch (e) { return `読めない（${e instanceof Error ? e.message : String(e)}）`; }
}
/** 2026-12-27 作業員W2（#1698 頼み5）: 依頼を始めた時（runJob が作業ツリーを合わせた直後に置き、finish が脚ごとの欠けを集める時に前の回の残りのファイルを外す） */
const runStartMs = new Map<string, number>();
/** 2026-12-29 統括役: 依頼を流した作業ツリーの版（runJob が合わせた直後に置き、finish が結果の JSON に runHead として残す＝対の後ろの組が同じ版で流すかを決める元） */
const runHeadOf = new Map<string, string>();
/** 対の相手（on／off／main を入れ替えた名）の結果から、流れた時刻と版を読む（無い・読めない相手は外す） */
function pairPartnerRunsOf(label: string): PairPartnerRun[] {
  const out: PairPartnerRun[] = [];
  for (const l of sameVersionPartners(label)) { // 2027-01-02 統括役（#2253）: 1本だけ on の組（one-…）は今夜の main の組と同じ版で
    try {
      const r = JSON.parse(readFileSync(join(RES, `${l}.json`), "utf8")) as Record<string, unknown>;
      out.push({ label: l, at: typeof r.at === "string" ? r.at : null, runHead: typeof r.runHead === "string" ? r.runHead : null });
    } catch { /* 相手の結果が無い＝この組が前の半分 */ }
  }
  return out;
}
/** 2027-01-01 作業員W2（台帳 #2196・統括役 01/01 5時台「穴ア」）: 依頼でない早送り（毎朝の1枚・本物の外れの表の関所の前）の守り。並びに対の後ろが待っていて、
 *  相手が流れた版が今の HEAD と同じなら早送りしない（exam-worktree-sync.ts の queuePairPin＝decidePairPin と同じ判定・止める EXAM_PAIR_PIN=off） */
function queuePairPinNow(): { pin: boolean; line: string } {
  return queuePairPin({ waiting: readJobs(), cwd: process.cwd(), partnersOf: pairPartnerRunsOf, head: headOfCwd(process.cwd()), nowMs: Date.now(), enabled: String(process.env.EXAM_PAIR_PIN ?? "").trim().toLowerCase() !== "off" });
}
function finish(j: ExamJob & { file: string }, result: Record<string, unknown>, line: string, status: string): void {
  const runHead = runHeadOf.get(j.label);
  runHeadOf.delete(j.label);
  writeFileSync(join(RES, `${j.label}.json`), JSON.stringify(runHead && result.runHead == null ? { ...result, runHead } : result, null, 1));
  appendFileSync(join(RES, "results.md"), line + "\n");
  moveJobToDone(j.file, j.label);
  writeBack(j, status);
  /**
   * 2026-11-13 竹内さん「統括の部分もちゃんと強化されているのか」:
   *   ⚠ 統括（`scripts/exam-conductor.ts --run`）が結果を書くのは**手元のファイルだけ**だった
   *     （`exam-brain.ts --conduct` の方は DB に書いていたが、統括を通る経路は書いていなかった）。
   *   → 統括の1本が終わるたびに **exam_runs にも1行**入れる（同じ label は上書き）。
   *   ⚠ 失敗しても統括は止めない（今まで通りファイルで動く）。
   */
  try {
    void PENDING_DB.track((async () => {
      const { toExamRunFromConductor, upsertExamRun } = await import("../app/lib/exam-runs");
      const plan = loadPlan(j.label);
      const row = toExamRunFromConductor(
        { ...result, label: j.label },
        plan ? { candidates: plan.candidates, material: plan.material, label: plan.label } : null,
      );
      if (!row) return;
      refreshServiceKey("結果を DB に残す前"); // 2026-12-23 W2: 立ち上げた後に .env.local へ鍵が入った係も書ける
      const w = await upsertExamRun(db() as never, row);
      log(w.ok ? `  DBにも残しました（exam_runs・${row.label}）` : `  DBには残せません（${w.error}・係 ${runnerNameOf(process.argv)}・pid ${process.pid}）※ファイルには残っています`);
      // 2026-12-24 作業員W2（台帳 #1589 p0・統括役「係が回ごとに、試したスイッチと結果を exam_runs と台帳に自分で書く。依頼者の採点に任せない」）:
      //   試したスイッチの名を exam_runs.switch_names（DDL の後）に、台帳の行に 印（label）と結果の1行を（scripts/lib/exam-ledger-attach.ts）。止める EXAM_LEDGER_ATTACH=off
      if (w.ok) {
        const la = await import("./lib/exam-ledger-attach");
        if (la.ledgerAttachOn()) {
          const rj = <T,>(f: string): T | null => { try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) as T : null; } catch { return null; } };
          const on = la.isRealmissOnCmd(j.cmds) && j.cwd;
          const a = la.runAttachOf({ job: { ...j, label: j.label }, result: { ...result, label: j.label }, note: on ? rj(la.realmissNotePath(j.cwd!, j.label)) : null, compare: on ? rj(la.realmissComparePath(j.cwd!, j.label)) : null });
          if (a.line) log(`  台帳に結果の印: ${(await la.attachRunToDb(db() as never, a)).line}`);
        }
      }
    })().catch((e) => log(`  DBへの保存を飛ばしました（${e instanceof Error ? e.message : String(e)}）`)));
  } catch (e) {
    log(`  DBへの保存を飛ばしました（${e instanceof Error ? e.message : String(e)}）`);
  }
  // 2026-12-27 作業員W2（#1698 頼み5・統括役 12/27 6時台「依頼ごとの鍵が要る読みの欠け（matmiss の skip と問題の数）を、係が exam_runs か quality_daily に残してください」）:
  //   脚ごとの <label>.matmiss.json（写しの日・問題ごとの欠けと読みの名）と <label>.jsonl（流れた問題）を、依頼の終わりに quality_daily exam_matmiss:leg:<係の通り道> の
  //   1晩1行（scope all・detail.legs に脚を label で足す）へ（流れの点検の exam_matmiss_one_leg が DB だけ読んで「前の晩に片方の脚だけ欠けた問題」を数える・
  //   scripts/lib/exam-matmiss-legs.ts）。exam_runs が書けなくても書く・止める EXAM_MATMISS_LEGS=off
  //   2026-12-27 作業員W2（統括役 12/27 10:15）: 前は scope＝脚の label で quality_daily_scope_chk に毎回弾かれた（係のログ 09:58）＝通り道は係の起動の --remote と --lane から
  const t0 = runStartMs.get(j.label);
  runStartMs.delete(j.label);
  if (t0 != null && j.cwd && matMissLegsOn(process.env)) {
    try {
      const env = { ...process.env, ...jobBaseEnv(j), ...(j.env ?? {}) } as Record<string, string | undefined>;
      const legs = collectJobMatMissLegs({ resultsDir: resultsDirOf(j.cwd), jobLabel: j.label, cmdLabels: cmdLabelsOf((j.cmds ?? []).map((c) => splitCmdArgs(c))), t0, snapDayFallback: snapDayOf(env, t0) });
      if (legs.rows.length || legs.stale.length) log(`  ${matMissLegsLogLine(legs.rows, legs.stale)}`);
      if (legs.rows.length) {
        void PENDING_DB.track((async () => {
          refreshServiceKey("脚ごとの欠けを DB に残す前");
          const lane = matMissLaneOf(flag("remote"), arg("lane") || undefined);
          const w = await writeMatMissLegs(db() as never, legs.rows, lane);
          log(w.ok ? `  DBにも残しました（quality_daily exam_matmiss:leg・${w.n}脚）` : `  脚ごとの欠けを DB に残せません（${w.error}）※ファイルには残っています`);
        })().catch((e) => log(`  脚ごとの欠けの保存を飛ばしました（${e instanceof Error ? e.message : String(e)}）`)));
      }
    } catch (e) {
      log(`  脚ごとの欠けの保存を飛ばしました（${e instanceof Error ? e.message : String(e)}）`);
    }
  }
  // 終わったら依頼した人に知らせる: 統括（--run）は SendMessage を持たない → 知らせの行を notify.jsonl と conductor.log に出し、--run を見張る作業員が SendMessage で届ける
  const to = j.notify ?? cfg().notify?.[j.owner] ?? "";
  const msg = `${j.label} 終わり・${status}・結果は exam-queue/results/${j.label}.out.log（${j.label}.json）${examLearnNotifyTail(status)}`;
  appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date().toISOString(), to, owner: j.owner, label: j.label, msg }) + "\n");
  log(`  📣 知らせる: to=${to || `(相手なし・owner ${j.owner})`} ${msg}`);
}

/** tsc の依頼: %TEMP%/tsc.lock を取り（手で回す tsc と同じ鍵）、npx tsc --noEmit を1本流す。結果（0 か落ちた理由）を知らせる */
/** 2026-11-03 案A（竹内さん了承・指揮役）: 型の確かめを Vercel のお試しの場所（preview・--prod は付けない＝本番には出ない）で行う。
 *  作業ツリーから `vercel deploy --yes` を流し、next build（tsconfig のとおり scripts も入る）が READY なら「tsc 0（リモート）」、ERROR なら
 *  ビルドのログから型エラーの先頭3つを知らせる。コミットは要らない（手元のファイルをそのまま送る）。
 *  送らない物: .vercelignore が無い作業ツリーには、流す間だけ置く（.env* と試験の控え・exam-cache・node_modules を送らない）。お試しの場所は消さない */
export const REMOTE_IGNORE = [".env*", "!.env.example", ".claude", "node_modules", ".next", ".git", "scratchpad", "**/exam-cache", "scripts/.replay-out", "scripts/brain-exam/results", "*.log", "tsconfig.tsbuildinfo"];
/** 上げてはいけない物（.env 系・.claude・scratchpad・exam-cache・node_modules） */
export const REMOTE_FORBIDDEN = (rel: string) => { const p = rel.replace(/\\/g, "/"); const base = p.split("/").pop() ?? ""; return (/^\.env/.test(base) && base !== ".env.example") || /(^|\/)(\.claude|scratchpad|exam-cache|node_modules|\.git)(\/|$)/.test(p); };
/** 上がるファイルの一覧（.vercelignore と CLI の既定の外し方を gitignore の決まりで当てる）を作り、上げてはいけない物が無いか確かめる */
export async function remoteUploadCheck(cwd: string): Promise<{ ok: boolean; files: number; bytes: number; bad: string[]; why: string }> {
  const ig = (await import("ignore")).default();
  const vi = join(cwd, ".vercelignore");
  if (!existsSync(vi)) return { ok: false, files: 0, bytes: 0, bad: [], why: ".vercelignore が無い" };
  const text = readFileSync(vi, "utf8");
  if (!/^\.env\*\s*$/m.test(text) || !/^\.claude\s*$/m.test(text)) return { ok: false, files: 0, bytes: 0, bad: [], why: ".vercelignore に .env* か .claude が無い" };
  ig.add(text).add([".git", ".vercel", "node_modules"]);
  const { readdirSync: rd, statSync: st } = await import("node:fs");
  const files: string[] = []; let bytes = 0;
  const walk = (dir: string) => {
    for (const e of rd(join(cwd, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (ig.ignores(e.isDirectory() ? `${rel}/` : rel)) continue;
      if (e.isDirectory()) walk(rel); else if (e.isFile()) { files.push(rel); try { bytes += st(join(cwd, rel)).size; } catch { /* */ } }
    }
  };
  walk("");
  const bad = files.filter(REMOTE_FORBIDDEN);
  const why = bad.length ? `上げてはいけない物が残る: ${bad.slice(0, 5).join("・")}` : files.length > 20000 || bytes > 300 * 1024 * 1024 ? `多すぎる（${files.length}件・${Math.round(bytes / 1048576)}MB）` : `上がる ${files.length}件・${Math.round(bytes / 1048576)}MB・.env 系 0`;
  return { ok: !bad.length && files.length <= 20000 && bytes <= 300 * 1024 * 1024, files: files.length, bytes, bad, why };
}
export function remoteTypeErrors(out: string): string[] {
  const lines = out.split(/\r?\n/);
  const errs: string[] = [];
  for (let i = 0; i < lines.length && errs.length < 3; i++) {
    const l = lines[i];
    if (/Type error:|error TS\d+/.test(l)) { const prev = /^\S.*\.(ts|tsx):\d+:\d+/.test(lines[i - 1] ?? "") ? `${lines[i - 1].trim()} ` : ""; errs.push((prev + l.trim()).replace(/\s+/g, " ").slice(0, 200)); }
  }
  return errs;
}
function finishStop(j: ExamJob & { file: string }, verdict: string): void {
  const at = new Date().toISOString();
  finish(j, { label: j.label, owner: j.owner, runner: j.runner, cwd: j.cwd, verdict, at, only: j.only }, `| ${at.slice(0, 16)} | ${j.runner} | ${j.owner} | ${j.label} | ${verdict.slice(0, 80)} | - | - | $0 |`, verdict);
}
/** 2026-12-11 作業員G: 型の点検（Vercel でも GitHub でも）の1日（JST）の回数の上限（EXAM_TSC_DAILY_CAP・既定30）。数は exam-queue/tsc-daily.json */
const TSC_DAILY_FILE = () => join(ROOT, "tsc-daily.json");
function tscDailyGate(j: ExamJob): { ok: boolean; why: string } {
  const where = tg.tscRunnerChoice(process.env) === "gh" ? "GitHub Actions" : "Vercel のお試しの場所";
  const st = readJson<tg.TscDailyState | null>(TSC_DAILY_FILE(), null);
  const c = tg.tscCapCheck(st, Date.now(), tg.tscDailyCap(process.env));
  if (c.ok) return { ok: true, why: `リモート（${where}・${c.why}）` };
  if (st?.notifiedDay !== c.day) {
    const msg = `${c.why}。${j.label} ほかの型の点検は流さずに待っている（上げる時は EXAM_TSC_DAILY_CAP）`;
    appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date().toISOString(), to: "main", owner: "型の点検の上限", label: `tsc-daily-cap-${c.day}`, msg }) + "\n");
    log(`  📣 知らせる: to=main ${msg}`);
    writeFileSync(TSC_DAILY_FILE(), JSON.stringify({ ...(st ?? { day: c.day, n: c.n }), notifiedDay: c.day }, null, 1));
  }
  return { ok: false, why: c.why };
}
function tscDailyBump(runner: string): void {
  try { writeFileSync(TSC_DAILY_FILE(), JSON.stringify(tg.tscCapBump(readJson<tg.TscDailyState | null>(TSC_DAILY_FILE(), null), Date.now(), runner), null, 1)); } catch (e) { log(`  型の点検の回数を数えられない（${String(e).slice(0, 80)}）`); }
}
/** 2026-12-11 作業員G: 型の点検を GitHub Actions で（scripts/lib/tsc-gh.ts の頭の説明）。HEAD の上の点検用の1コミットを tsc/<key> に push → tsc-result/<key> を待って読む → 2つの枝を消す */
async function runTscGhJob(j: ExamJob & { file: string }): Promise<void> {
  const outFile = join(RES, `${j.label}.out.log`);
  const at = () => new Date().toISOString();
  const key = tg.tscKeyOf(j.label, j.id);
  const note = (s: string) => appendFileSync(outFile, s + "\n");
  log(`流す: ${j.label}（${j.owner}・tsc-gh・${j.cwd}・枝 tsc/${key}）`);
  writeFileSync(outFile, `=== ${at()} tsc-gh（GitHub Actions・${j.cwd}）===\n`);
  const rev = j.rev || "HEAD"; // --rev=<sha> の時は作業ツリーでなくそのコミット（未コミットの変更は関係ない）
  let dirty: { tracked: string[]; untrackedTs: string[] } = { tracked: [], untrackedTs: [] };
  if (rev === "HEAD") try { dirty = tg.worktreeDirty(j.cwd); } catch (e) { finishStop(j, `点検していない（git status が読めない: ${String(e).slice(0, 100)}）`); return; }
  if (dirty.tracked.length || dirty.untrackedTs.length) {
    const what = [...dirty.tracked.map((p) => `変更 ${p}`), ...dirty.untrackedTs.map((p) => `未追跡 ${p}`)];
    note(`未コミットの変更: ${what.join("・")}`);
    log(`  ⛔ 点検しない: 未コミットの変更がある（${what.slice(0, 5).join("・")}${what.length > 5 ? ` ほか${what.length - 5}件` : ""}）`);
    finishStop(j, `点検していない（未コミットの変更がある: ${what.slice(0, 3).join("・")}${what.length > 3 ? ` ほか${what.length - 3}件` : ""}）→ コミットしてから足し直す`);
    return;
  }
  // 2026-12-11 作業員G（統括役の案(b)・竹内さん承認）: main には tsc --noEmit の型エラーが元から76件ある → main（merge-base）の一覧と比べ、増えた分だけで判定する。
  //   main の一覧は exam-queue/tsc-base/<sha>.txt に覚える（無ければ同じ時に main も GitHub で点検する）。止める（今まで通りの全部で判定）: EXAM_TSC_BASELINE=off
  const waitMin = tg.ghWaitMinutes(process.env);
  const useBase = (process.env.EXAM_TSC_BASELINE ?? "").trim().toLowerCase() !== "off";
  const baseSha = useBase ? tg.mainBaseOf(j.cwd, rev) : null;
  const baseDir = join(ROOT, "tsc-base");
  let baseList = baseSha ? tg.readBaseList(baseDir, baseSha) : null;
  note(`比べる main: ${baseSha ?? "なし（比べない）"}${baseSha ? (baseList ? `（覚えている一覧 ${baseList.length}件）` : "（一覧が無い→同じ時に点検）") : ""}`);
  let target: Awaited<ReturnType<typeof tg.ghCheckOnce>>;
  try {
    const headSha = tg.revSha(j.cwd, rev);
    const needBase = !!baseSha && !baseList && baseSha !== headSha; // main そのものを点検する時は1回で済ませる（その結果を main の一覧として覚える）
    const [t0, b0] = await Promise.all([
      tg.ghCheckOnce(j.cwd, rev, j.label, key, waitMin, note),
      needBase ? (async () => { await new Promise((r) => setTimeout(r, 15_000)); return tg.ghCheckOnce(j.cwd, baseSha!, `main-${baseSha!.slice(0, 9)}`, `main-${baseSha!.slice(0, 9)}-${key.slice(-6)}`, waitMin, (s) => note(`[main] ${s}`)); })() : Promise.resolve(null),
    ]);
    target = t0;
    tscDailyBump("gh"); if (needBase) tscDailyBump("gh");
    if (!baseList && baseSha && baseSha === headSha) { const bl = tg.listOfResult(t0.res); if (bl) { tg.writeBaseList(baseDir, baseSha, bl); baseList = bl; note(`main の一覧を覚えた（${bl.length}件・点検した物が main そのもの）`); } }
    if (b0) { const bl = tg.listOfResult(b0.res); if (bl) { tg.writeBaseList(baseDir, baseSha!, bl); baseList = bl; note(`main の一覧を覚えた（${bl.length}件）`); } else note("main の点検が読めない→比べずに判定"); }
    if (tg.rememberCheckedList(baseDir, headSha, t0.res)) note(`点検した物の一覧を ${headSha!.slice(0, 9)} の一覧として覚えた（main に上げた後の点検で main 側を点検し直さない・12/24）`);
  } catch (e) { finishStop(j, `点検していない（点検用のコミットが作れない・push できない: ${String(e).slice(0, 120)}）`); return; }
  const { sha, head, res } = target;
  if (target.pushErr) { finishStop(j, `点検していない（push できない: ${target.pushErr}）`); return; }
  let verdict: string, errors: string[] = [], added: string[] | null = null;
  if (!res) verdict = `GitHub の結果が ${waitMin}分で来ない（Actions の tsc-check を確かめて・EXAM_TSC_GH_WAIT_MIN）`;
  else {
    note(`result.txt:\n${res.text}`);
    const pr = tg.parseTscResult(res.text); errors = pr.errors; verdict = tg.tscGhVerdict(pr);
    const tl = tg.listOfResult(res);
    if (pr.kind === "type" && tl && baseList && baseSha) { const bv = tg.tscBaselineVerdict(tl, baseList, baseSha); added = bv.added; verdict = bv.verdict; errors = bv.added.slice(0, 20); note(`main より増えた ${bv.added.length}件:\n${bv.added.join("\n")}`); }
  }
  finish(j, { label: j.label, owner: j.owner, runner: "tsc-gh", cwd: j.cwd, rev, head, sha, base: baseSha, added, branch: `tsc/${key}`, errors, verdict, at: at() },
    `| ${at().slice(0, 16)} | tsc-gh | ${j.owner} | ${j.label} | ${verdict.slice(0, 80)} | - | - | $0 |`, `${verdict}（HEAD ${head.slice(0, 9)}）`);
  log(`  済み: ${j.label} → ${verdict}`);
}
async function runTscRemoteJob(j: ExamJob & { file: string }): Promise<void> {
  tscDailyBump("vercel");
  const outFile = join(RES, `${j.label}.out.log`);
  const at = () => new Date().toISOString();
  log(`流す: ${j.label}（${j.owner}・tsc-remote・${j.cwd}）`);
  writeFileSync(outFile, `=== ${at()} vercel deploy --yes（お試しの場所・本番ではない・${j.cwd}）===\n`);
  // プロジェクトの紐付け（.vercel/project.json の projectId・orgId は鍵ではない）が無ければ倉庫の根から写す
  const linkDir = join(j.cwd, ".vercel"), rootLink = join(examCacheRoot(), "..", "..", ".vercel", "project.json");
  if (!existsSync(join(linkDir, "project.json"))) {
    // 新しいプロジェクトを作らない: 倉庫の根（main の作業ツリー）の紐付け（sumora-ai-ui）だけを写す。無ければ上げずに止める
    const link = existsSync(rootLink) ? (JSON.parse(readFileSync(rootLink, "utf8")) as { projectName?: string; projectId?: string }) : null;
    if (!link?.projectId || link.projectName !== "sumora-ai-ui") { log(`  ⛔ 上げない: 紐付け（.vercel/project.json の sumora-ai-ui）が見つからない`); finishStop(j, "紐付けが無い・上げていない"); return; }
    mkdirSync(linkDir, { recursive: true }); writeFileSync(join(linkDir, "project.json"), readFileSync(rootLink));
  }
  const ignoreFile = join(j.cwd, ".vercelignore");
  const placedIgnore = !existsSync(ignoreFile);
  if (placedIgnore) writeFileSync(ignoreFile, REMOTE_IGNORE.join("\n") + "\n");
  // 上げる前の確かめ: 上がる一覧に .env 系・.claude・scratchpad・exam-cache が無いこと。確かめられない時は上げない
  let chk: Awaited<ReturnType<typeof remoteUploadCheck>>;
  try { chk = await remoteUploadCheck(j.cwd); } catch (e) { chk = { ok: false, files: 0, bytes: 0, bad: [], why: `確かめられない: ${String(e).slice(0, 100)}` }; }
  appendFileSync(outFile, `上げる前の確かめ: ${chk.why}\n`);
  if (!chk.ok) { if (placedIgnore) { try { unlinkSync(ignoreFile); } catch { /* */ } } log(`  ⛔ 上げない: ${chk.why}`); finishStop(j, `上げていない（${chk.why}）`); return; }
  log(`  上げる前の確かめ: ${chk.why}`);
  let code: number | null = null;
  try {
    const fd = openSync(outFile, "a");
    const child = spawn(process.platform === "win32" ? "vercel.cmd" : "vercel", ["deploy", "--yes"], { cwd: j.cwd, shell: process.platform === "win32", env: { ...process.env }, stdio: ["ignore", fd, fd] });
    code = await new Promise<number | null>((res) => child.on("close", (c) => { try { closeSync(fd); } catch { /* */ } res(c); }));
  } finally { if (placedIgnore) { try { unlinkSync(ignoreFile); } catch { /* */ } } }
  let out = readFileSync(outFile, "utf8");
  const url = [...out.matchAll(/https:\/\/[\w.-]+\.vercel\.app/g)].map((m) => m[0]).pop() ?? null;
  // ビルドのログが deploy の出力に無い時は inspect --logs で取る
  if (code !== 0 && url && !remoteTypeErrors(out).length) {
    appendFileSync(outFile, `\n=== ${at()} vercel inspect ${url} --logs ===\n`);
    const fd = openSync(outFile, "a");
    const child = spawn(process.platform === "win32" ? "vercel.cmd" : "vercel", ["inspect", url, "--logs"], { cwd: j.cwd, shell: process.platform === "win32", stdio: ["ignore", fd, fd] });
    await new Promise((res) => child.on("close", () => { try { closeSync(fd); } catch { /* */ } res(null); }));
    out = readFileSync(outFile, "utf8");
  }
  // 2026-11-05 作業員1（作業員3の気付き・op2-on-tsc）: vercel deploy が組み立ての途中で「Not authorized」等で終わっても、組み立ては続いて READY になる事がある。
  //   型の誤りが出ていないのに失敗で終わった時は、inspect で組み立ての状態を最大15分見て、READY なら tsc 0・ERROR なら失敗にする（EXAM_TSC_REMOTE_WAIT_MIN）
  let waitedState: string | null = null;
  if (code !== 0 && url && !remoteTypeErrors(out).length) {
    const until = Date.now() + Number(process.env.EXAM_TSC_REMOTE_WAIT_MIN ?? "15") * 60_000;
    while (Date.now() < until) {
      // 2026-11-06 作業員1（統括役・作業員7/9 でも出た「Not authorized」の止まり方）: vercel inspect は表を全部 stderr に出す（stdout は空）。
      //   旧は stdout だけを読んでいた＝READY でも状態が読めず、待ちの上限で「ビルド失敗」になっていた（tsc-ocr-on2: 12:57 に READY・13:11 に失敗）。両方を読む
      const ir = spawnSync(process.platform === "win32" ? "vercel.cmd" : "vercel", ["inspect", url], { cwd: j.cwd, shell: process.platform === "win32", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });
      const txt = inspectOutputText(ir);
      const st = remoteDeployState(txt);
      if (st === "READY" || st === "ERROR" || st === "CANCELED") { waitedState = st; break; }
      await new Promise((r) => setTimeout(r, 30_000));
    }
    appendFileSync(outFile, `
=== ${at()} 組み立ての状態（inspect）: ${waitedState ?? "分からない（待ちの上限）"} ===
`);
    if (waitedState === "READY") code = 0;
  }
  const errs = remoteTypeErrors(out);
  const verdict = code === 0 ? "tsc 0（リモート）" : errs.length ? `tsc 型エラー（リモート）: ${errs.join(" ／ ")}` : `ビルド失敗（リモート・型以外の可能性・終わりの番号 ${code}）`;
  finish(j, { label: j.label, owner: j.owner, runner: "tsc-remote", cwd: j.cwd, code, url, errors: errs, verdict, at: at() },
    `| ${at().slice(0, 16)} | tsc-remote | ${j.owner} | ${j.label} | ${verdict.slice(0, 80)} | - | - | $0 |`, `${verdict}${url ? `（${url}）` : ""}`);
  log(`  済み: ${j.label} → ${verdict}`);
}
async function runTscJob(j: ExamJob & { file: string }): Promise<void> {
  const outFile = join(RES, `${j.label}.out.log`);
  const at = () => new Date().toISOString();
  const lock = join(process.env.TEMP ?? process.env.TMP ?? ".", "tsc.lock");
  try { mkdirSync(lock); } catch { log(`  tsc の鍵が取れない（${lock} がある）→ 待つ`); return; }
  const heap = process.env.EXAM_TSC_HEAP_MB ?? "8192";
  log(`流す: ${j.label}（${j.owner}・tsc・heap ${heap}MB・${j.cwd}）`);
  writeFileSync(outFile, `=== ${at()} npx tsc --noEmit（${j.cwd}）===\n`);
  let code: number | null = null;
  try { code = await runNpx(j.cwd, ["tsc", "--noEmit"], { NODE_OPTIONS: `--max-old-space-size=${heap}` }, outFile).done; }
  finally { try { rmdirSync(lock); } catch { /* */ } }
  const out = readFileSync(outFile, "utf8");
  const errs = out.split(/\r?\n/).filter((l) => /error TS\d+/.test(l));
  const verdict = code === 0 ? "tsc 0" : code === 134 || /heap out of memory|JavaScript heap/i.test(out) ? `tsc 落ちた（${code}・メモリ不足）` : errs.length ? `tsc 型エラー ${errs.length}件: ${errs.slice(0, 3).map((l) => l.trim().slice(0, 140)).join(" ／ ")}` : `tsc 落ちた（終わりの番号 ${code}）`;
  finish(j, { label: j.label, owner: j.owner, runner: "tsc", cwd: j.cwd, code, errors: errs.length, verdict, at: at() },
    `| ${at().slice(0, 16)} | tsc | ${j.owner} | ${j.label} | ${verdict.slice(0, 80)} | - | - | $0 |`, verdict);
  log(`  済み: ${j.label} → ${verdict}`);
}

let nearNoEnvNoted = false;
let leakNoted = false;
/** 試験の前（同じ日に固定した次の依頼の前）と後（新しい頼みができた直後）に exam-near-resolve を回す。読めなければ試験は止めない */
type NearHookResult = { ran: boolean; why: string | null; status: number | null };
function nearResolveHook(j: ExamJob, stage: "before" | "after" | "probe"): NearHookResult {
  const snap = join(examCacheRoot(), "db-snapshot");
  const d = decideNearResolve({ job: j, counts: pendingCounts(snap), configEnv: readJson<{ nearResolveEnv?: string }>(CONFIG, {}).nearResolveEnv ?? null, env: process.env, envExists: (p) => existsSync(p) });
  if (!d.run) {
    if ((d.why === "no_env" || d.why === "env_missing") && !nearNoEnvNoted) { nearNoEnvNoted = true; log(`  鍵が要る読みの頼みが残っている（解かない: ${d.why}・config.json の nearResolveEnv か EXAM_NEAR_RESOLVE_ENV に鍵のある env のパス）`); }
    return { ran: false, why: d.why, status: null };
  }
  const t0 = Date.now();
  // shell: true は引数を空白でつなぐ＝パスの空白（竹内 悠馬）を引用符で包む
  // 2026-11-13 作業員8b: 係の設定の examEnv（EXAM_NEAR_ORIGIN_VECTOR 等）も近い番の読みに乗せる（試験の依頼と同じ下敷き）
  const r = spawnSync("npx", ["tsx", `"--env-file=${d.envPath}"`, "scripts/exam-near-resolve.ts"], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: 10 * 60_000, env: { ...process.env, ...jobBaseEnv() } });
  const out = String(r.stdout ?? "");
  // 2026-12-09 作業員L2（統括役の頼み・on3d-p1 の after が「終わりの番号 1」だけで訳が読めなかった）: 失敗の時は stderr の最後の行も出す
  const errTail = r.status !== 0 ? (String(r.stderr ?? "").trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] ?? "").slice(0, 160) : "";
  const last = out.trim().split(/\r?\n/).filter((l) => l.startsWith("鍵が要る読みの控え")).pop() ?? `終わりの番号 ${r.status}${r.error ? `・${r.error.message}` : ""}${errTail ? `・${errTail}` : ""}`;
  log(`  鍵が要る読みを解いた（${stage}・${j.label}・頼み ${d.total}・日 ${d.days.join(",")}・${Math.round((Date.now() - t0) / 1000)}秒）: ${last.slice(0, 200)}`);
  return { ran: true, why: null, status: r.status };
}
/** 作業ツリーの今の版（git の短い HEAD・9字）。読めなければ null（#1698 の2つ目・下ごしらえの「流れた」を版で数える） */
const gitShortHead = (cwd: string): string | null => { try { return execFileSync("git", ["-C", cwd, "rev-parse", "--short=9", "HEAD"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || null; } catch { return null; } };
/**
 * 2026-12-27 作業員W2（#1698 頼み2・統括役 12/27 6時台「下ごしらえを全部の brain-exam の依頼に広げる」）: 依頼の brain-exam の問題のうち、その写しの日に一度も流れていない問題だけ、
 *   依頼の env（jobBaseEnv＋依頼の env）で LLM を呼ばない回（probe・録らない・判定なし・$0.05 の歯止め）を流して鍵が要る読みの頼みを作る（解くのは呼んだ所）。
 *   結果のファイルは results/near-prep/ へ移す（stub の答えを監査に混ぜない）。記録は係の口と exam-queue/results/near-prep/<label>.json・子の口は同じ所の <label>.log
 *   （results の直下に置かない＝<label>.json を結果として読む所（exam-runs-sync・夜の費用の監査など）と .out.log を読む所に混ぜない）。
 *   表の台本の依頼は自分で下ごしらえする＝数えない（scripts/lib/exam-near-prep.ts jobExamCallsOf）。読めない・失敗しても依頼は流す。
 *   o.setChild: 本番の見張り（runJob の watch）が止められるように子を渡す。o.stopped: 見張りが止めたら次の組を流さない。返り: 流したか
 */
async function nearPrepInRun(j: ExamJob & { file: string }, o: { setChild?: (c: ReturnType<typeof spawn> | null) => void; stopped?: () => boolean } = {}): Promise<boolean> {
  try {
    const calls = jobExamCallsOf({ runner: j.runner, readOnly: j.readOnly, only: j.only, stage: j.stage, draftIds: j.draftIds, selectRag: j.selectRag, replyHintFile: j.replyHintFile, cmds: j.runner === "cmd" ? (j.cmds ?? []).map((c) => splitCmdArgs(c)) : undefined });
    if (calls.skip) return false;
    const env: Record<string, string> = { ...jobBaseEnv(j), ...(j.env ?? {}) };
    const all: Record<string, string | undefined> = { ...process.env, ...env };
    const day = snapDayOf(all);
    const resDir = resultsDirOf(j.cwd);
    const recDir = join(RES, NEAR_PREP_RESULTS_SUBDIR);
    mkdirSync(recDir, { recursive: true });
    // 2026-12-27 作業員W2（#1698 の2つ目・統括役 12/27 19時台）: 「流れた」は今の版（依頼の作業ツリーの HEAD）で流れた回だけ数える（前の版の印で下ごしらえを飛ばすと最初の脚だけ欠ける・12/27 の q742・q764）。
    //   env は数えて1行に出すだけ（EXAM_NEAR_PREP_ENV=on で合わせる）。版が読めない時は今まで通り（印があれば流れた）
    //   2026-12-29 作業員W2（#2072 の B）: env も既定で合わせる（同じ版で env が違う回は流れていない側・EXAM_NEAR_PREP_ENV=off で数えるだけ）。指紋は段の名前も入る（A・exam-env-fp）
    const head = gitShortHead(j.cwd);
    let envFp: string | null = null;
    try { envFp = examEnvFingerprintVsBase(all, j.cwd).hash; } catch { envFp = null; }
    const at = withNotesRan(readNearRanAt(join(examCacheRoot(), "db-snapshot"), day, calls.groups.flatMap((g) => g.ids), { head, envFp, envStrict: nearPrepEnvStrict(all) }), ranFromNotes(readTableNotesIn(resDir), day, head));
    const ran = at.ran;
    const groups: Array<Record<string, unknown>> = [];
    let any = false;
    for (const [k, g] of calls.groups.entries()) {
      if (o.stopped?.()) break;
      const d = decideJobNearPrep({ ids: g.ids, ran, day, env: all, nightOnly: !!j.nightOnly, ver: nearRanVerText(at, g.ids) });
      log(`  ${d.line}${calls.groups.length > 1 ? `（組 ${k + 1}/${calls.groups.length}${g.problems ? `・問題の置き場 ${g.problems}` : ""}）` : ""}`);
      const rec: Record<string, unknown> = { group: k + 1, problems: g.problems, extra: g.extra, mode: d.mode, total: d.total, unran: d.unran.length, run: d.run, capMin: d.capMin, head: at.head, envFp, ...nearRanCountsOf(at, g.ids) };
      groups.push(rec);
      if (!d.run) continue;
      const label = jobPrepLabelOf(j.label, k);
      movePrepResults(resDir, label, { keepCost: false }); // 前の回の書きかけ（係が落ちた等）を続きにしない
      const stopFile = join(recDir, `${label}.stop`);
      try { unlinkSync(stopFile); } catch { /* 無い */ }
      const prepOut = join(recDir, `${j.label}.log`);
      appendFileSync(prepOut, `\n=== ${new Date().toISOString()} 下ごしらえ ${label}（${d.unran.length}問・上限 ${d.capMin}分）===\n`);
      const startSize = statSync(prepOut).size;
      const t0 = Date.now();
      let timedOut = false;
      const lane = businessHoursLane();
      const r = runTsx(j.cwd, jobNearPrepArgv({ label, ids: d.unran, stage: g.stage, draftIds: g.draftIds, problems: g.problems, extra: g.extra }),
        { ...(jobNearPrepEnv(env, { stopFile }) as Record<string, string>), ...(lane ? { EXAM_CONCURRENCY: String(lane) } : {}) }, prepOut);
      o.setChild?.(r.child);
      const capMs = d.capMin * 60_000;
      // 長さの上限では止める印を置く（問題の区切りで止まる・片付けはいつも通り）。15分たっても終わらない時だけ止める
      const tick = setInterval(() => {
        const el = Date.now() - t0;
        if (!timedOut && el > capMs) { timedOut = true; try { writeFileSync(stopFile, "cap"); } catch { /* 次の拍で */ } }
        if (el > capMs + 15 * 60_000) killTree(r.child.pid);
      }, 15_000);
      let code: number | null = null;
      try { code = await r.done; } finally { clearInterval(tick); o.setChild?.(null); try { unlinkSync(stopFile); } catch { /* 無い */ } } // 終わった子の番号を見張りに残さない（番号が使い回された別の処理を止めない）
      const secs = Math.round((Date.now() - t0) / 1000);
      await cleanupRun(j.cwd, label, prepOut, startSize); // 煙の1問・入力の比べの子と同じ片付け（止めた・落ちた時のテストの会話の残りを消す）
      const out = readPrepOutcome(resDir, label);
      const mv = movePrepResults(resDir, label, { keepCost: (out.realUsd ?? 0) > 0 });
      log(`  ${jobPrepLine(out, { secs, code, timedOut, asked: d.unran.length, label })}${mv.moved.length ? `・結果のファイル ${mv.moved.length}本を results/near-prep/ へ` : ""}${mv.kept.length ? `・results に残した ${mv.kept.join(",")}` : ""}`);
      Object.assign(rec, { label, secs, code, timedOut, rows: out.rows, errors: out.errors, ran: out.problems, keyed: out.keyed, keyedProblems: out.keyedProblems, realUsd: out.realUsd });
      any = true;
    }
    try { writeFileSync(join(recDir, `${j.label}.json`), JSON.stringify({ at: new Date().toISOString(), label: j.label, day, groups, skipped: calls.skipped }, null, 1)); } catch { /* 書けなくても流す */ }
    return any;
  } catch (e) { log(`  下ごしらえ（#1698）の失敗（依頼はそのまま流す）: ${String(e instanceof Error ? e.message : e).slice(0, 160)}`); return false; }
}
/**
 * 2026-12-24 作業員W2（台帳 #1669 ②・統括役「材料が読めるか…お金を使う前に数えて、足りなければ $0 で止める形に」）: 流す直前の材料の関所。
 *   流す前の解き（before）の後も解けない頼みが多い時は もう一度だけ解き、まだ多ければ流さずに済みへ移して知らせる（$0）。
 *   12/23 の晩は解きの台本が ENOENT で落ち、頼み 589 の大半が残ったまま rt-main/rt-on が流れた（$6.79・比べが空）。
 *   決め: scripts/lib/exam-near-pending.ts decideMaterialGate（数個だけ残る頼みは止めない）。EXAM_MATERIAL_GATE=off／shadow・--force の依頼は越える。読めない時は止めない
 */
function materialSkipAtRun(j: ExamJob & { file: string }, pre: readonly string[], h1: NearHookResult): boolean {
  try {
    const snap = join(examCacheRoot(), "db-snapshot");
    const exam = isExamJob(j);
    let g = decideMaterialGate({ env: process.env, exam, force: !!j.materialForce, before: pre, after: listPending(snap), resolverWhy: h1.ran ? null : h1.why });
    if (g.line) log(`  ${g.line}`);
    if (g.retry) {
      const h2 = nearResolveHook(j, "before");
      g = decideMaterialGate({ env: process.env, exam, force: !!j.materialForce, before: pre, after: listPending(snap), resolverWhy: h2.ran ? null : h2.why, retried: true });
      if (g.line) log(`  ${g.line}`);
    }
    if (!g.hold) return false;
    const at = new Date().toISOString();
    const verdict = `流さない（材料が読めない）: ${g.line}`;
    writeFileSync(join(RES, `${j.label}.json`), JSON.stringify({ label: j.label, owner: j.owner, switch: j.switch, verdict, skippedBy: "material-gate", stuck: g.stuck, at }, null, 1));
    appendFileSync(join(RES, "results.md"), `| ${at.slice(0, 16)} | ${j.switch} | ${j.owner} | ${j.label} | ${verdict.replace(/\|/g, "／")} | - | - | 材料 |\n`);
    appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at, to: "main", owner: j.owner, label: j.label, msg: verdict.slice(0, 300) }) + "\n");
    moveJobToDone(j.file, j.label);
    log(`  ⏭ ${j.label}: ${verdict}（頼みの置き場 db-snapshot/<日>/pending を確かめてから積み直す・越える時は --force）`);
    return true;
  } catch { return false; }
}

/**
 * 2026-11-10 作業員8（D2）: 流す前に、問題が直した所（連携の表の行）の道を通るかを前の答えの印で確かめる（LLM なし・止めない・知らせるだけ）。
 *   止める: EXAM_PATH_CHECK=off
 */
function pathCheckHook(j: ExamJob): void {
  if ((process.env.EXAM_PATH_CHECK ?? "").trim().toLowerCase() === "off" || !isExamJob(j)) return;
  const ids = String(j.only ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!ids.length) return;
  try {
    const base = spawnSync("git", ["merge-base", "origin/main", "HEAD"], { cwd: j.cwd, encoding: "utf8" }).stdout?.trim();
    if (!base) return;
    const changed = [
      ...String(spawnSync("git", ["diff", "--name-only", base, "HEAD"], { cwd: j.cwd, encoding: "utf8" }).stdout ?? "").split(/\r?\n/),
      ...String(spawnSync("git", ["diff", "--name-only"], { cwd: j.cwd, encoding: "utf8" }).stdout ?? "").split(/\r?\n/),
    ].map((s) => s.trim()).filter(Boolean);
    const B = join(examCacheRoot(), "brain-exam-baseline");
    const dirs = readdirSync(B).filter((n) => n.startsWith("v-")).map((n) => ({ n, t: statSync(join(B, n)).mtimeMs })).sort((a, b) => b.t - a.t).map((x) => x.n);
    const markersById: Record<string, string[] | null> = {};
    for (const id of ids) {
      markersById[id] = null;
      for (const n of dirs) {
        const f = join(B, n, `${id}.json`);
        if (!existsSync(f)) continue;
        const b = readJson<{ rows?: Array<Record<string, unknown>> } | null>(f, null);
        if (b?.rows?.length) { markersById[id] = [...new Set(b.rows.flatMap((r) => [...markersOf({ id, ...(r as object) } as never), ...composePlanMarkers((r as { brain?: unknown }).brain)]))]; break; }
      }
    }
    const pc = pathCheck({ changed, links: CONDUCTOR_LINKS, markersById });
    if (pc.verdict === "unknown") return;
    log(`  道の確かめ（${j.label}）: 直した所 ${pc.links.join("・")}・通る ${pc.passing.length}問${pc.passing.length ? `（${pc.passing.join(",")}）` : ""}・通らない ${pc.notPassing.length}問${pc.noAnswer.length ? `・前の答え無し ${pc.noAnswer.length}問` : ""}`);
    if (pc.verdict === "none") {
      const msg = `道の確かめ: ${j.label} の問題 ${pc.notPassing.join(",")} はどれも直した所（${pc.links.join("・")}）の道を通っていない（前の答えの印）＝効き目を測れない。本番の記録から通る問題を足すか確かめて`;
      appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date().toISOString(), to: j.notify ?? cfg().notify?.[j.owner] ?? j.owner, owner: j.owner, label: j.label, msg }) + "\n");
      log(`  📣 知らせる: to=${j.owner} ${msg}`);
    }
  } catch (e) { log(`  道の確かめを飛ばす（${String(e instanceof Error ? e.message : e).slice(0, 120)}）`); }
}

/**
 * 2026-12-25 作業員W2（台帳 #1707・統括役 12/25 4時・KB dcf0dfa4 ④・竹内さんの決め 12/23 a42e7458「試験の物差しは本物の外れの表1つ・毎晩 main と作った直しを全部 on を比べる」）:
 *   毎晩の本物の外れの表（main・全部 on）を係が自分で積む。12/25 までの14晩で試験0回の晩が5・人が積んだ晩だけ流れた（流れなかった事も朝に出なかった）。
 *   晩の窓（JST 22時〜翌2時・合流の push は 21:45 まで）に1回。関所の前に、流す前と同じ早送り〔syncExamWorktree〕で合流の後の版にそろえて数える
 *   （合わせられない晩＝未コミットの変更が残る等は今の版で数えて積み、印の理由に残す。流す時は runJob の早送りがもう一度見る）:
 *   ①人が積んだ（列・済み・結果・取り下げにその晩の rt-main|on-MMDD）→ 積まない ②印 skip-<晩> → 積まない ③札（2つの係で1回）
 *   ④関所 realmiss-table-run --auto-gate（費用0・LLM なし・今夜の候補と組み方を書き、測れない問題を brain-exam の積む前の関所と同じ関数で数える）→ 線より下なら積まない
 *   ⑤2組を人と同じ exam-conductor --add で積む（積む前の関所・二重の歯止めもそのまま通る）。印は exam-cache/realmiss-auto/<晩>.json（朝の報告の一番上と流れの点検 realmiss_nightly）。
 *   止める: EXAM_REALMISS_AUTO=off（shadow＝数えて印だけ）・その晩だけ exam-cache/realmiss-auto/skip-<晩>。上限は EXAM_REALMISS_AUTO_CAP_USD（既定 $7＝2組で・1晩の上限 $10 の内）。失敗しても試験の列は止めない
 */
let realmissAutoNoted = "";
async function realmissAutoHook(): Promise<void> {
  try {
    const RA = await import("./lib/realmiss-auto");
    const cache = examCacheRoot();
    const now = Date.now();
    const { nightKeyOf } = await import("./lib/exam-night-jobs");
    const mark = RA.readRealmissMark(cache, nightKeyOf(now));
    const due = RA.realmissAutoDue(mark, now, process.env);
    if (!due.due) return;
    const lab = RA.nightLabelsOf(due.key);
    const base = { key: due.key, labels: { main: lab.main, on: lab.on } };
    const put = (m: Omit<RealmissAutoMark, "key" | "at" | "labels">) => RA.writeRealmissMark(cache, { ...base, at: new Date().toISOString(), ...m });
    const names = (d: string) => { try { return readdirSync(d); } catch { return [] as string[]; } };
    const human = RA.humanStackedLabels([...names(ROOT), ...names(DONE), ...names(RES), ...names(join(ROOT, "withdrawn"))], lab.mmdd);
    if (human.length) { put({ status: "human", why: `人が積んだ: ${human.join("・")}` }); log(`本物の外れの表（#1707）: 積まない（人が積んだ ${human.join("・")}）`); return; }
    const skip = RA.realmissSkipFile(cache, due.key);
    if (existsSync(skip)) { put({ status: "held", why: `手で止めた（${skip}）` }); log(`本物の外れの表（#1707）: 積まない（手で止めた印 ${skip}）`); return; }
    // 鍵が無い晩は印を書かずに待つ（鍵が戻れば同じ窓のうちに積む・晩の費用0の仕事と同じ扱い）
    if (!jobEnvGate("本物の外れの表を積む（#1707）", due.key) || !serviceKeyPresentOrNotify(null)) return;
    const tryNo = (mark?.key === due.key ? mark.tries ?? 0 : 0) + 1;
    if (!RA.claimRealmissAuto(join(ROOT, "claim-locks"), due.key, tryNo, `pid ${process.pid}`)) {
      const k = `${due.key}:${tryNo}`; if (realmissAutoNoted !== k) { realmissAutoNoted = k; log(`本物の外れの表（#1707）: 別の係が積む（札 ${due.key} の ${tryNo}回目は取られている）`); }
      return;
    }
    const gateFile = RA.realmissGateFile(cache, due.key);
    try { unlinkSync(gateFile); } catch { /* 無い */ }
    const capEnv = Number(process.env.EXAM_REALMISS_AUTO_CAP_USD ?? "");
    const capUsd = Number.isFinite(capEnv) && capEnv > 0 ? capEnv : 7;
    const gateArgs = ["scripts/realmiss-table-run.ts", "--auto-gate", `--json=${gateFile}`, "--owner=係", `--plan-cap-usd=${capUsd}`, "--groups=2", "--repeat-miss=1", "--repeat-added=1", "--repeat-guard=1"];
    const q = (x: string) => (/\s/.test(x) ? `"${x}"` : x);
    // 2026-12-26 統括役: 理由の1行は RA.addRefusalLineOf（前の「終わりの2行」だと at … と Node.js v… になり、12/26 の晩に晩の上限で断られたのが印に出なかった）
    log(`本物の外れの表（#1707）: ${due.key} の晩の関所を流す（${tryNo}回目・2組の上限 $${capUsd}）`);
    const qp = queuePairPinNow(); if (qp.line) log(`  ${qp.line}`); // 2027-01-01 作業員W2（#2196・穴ア と同じ型）: 対の後ろが並びで待つ間は関所の前でも早送りしない
    const sy = syncExamWorktree(process.cwd(), process.env, false, qp.pin);
    if (sy.line) log(`  ${sy.line}`);
    const verNote = sy.ok ? "" : `・版を合わせられない（${sy.line.slice(0, 120)}）`;
    const t0 = Date.now();
    const r = spawnSyncBeat("npx", ["tsx", "--env-file=.env.local", ...gateArgs.map(q)], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: 25 * 60_000 });
    try { writeFileSync(join(cache, RA.REALMISS_AUTO_DIR, `${due.key}-gate.out.txt`), `${String(r.stdout ?? "")}\n--- stderr ---\n${String(r.stderr ?? "")}`.slice(-20_000)); } catch { /* 書けなくても止めない */ }
    const g = readJson<{ hold?: boolean; line?: string; counts?: RealmissGateCounts | null; head?: string; add?: { main?: string[]; on?: string[] } | null } | null>(gateFile, null);
    const sec = Math.round((Date.now() - t0) / 1000);
    if (r.status === RA.REALMISS_GATE_HOLD_CODE && g) { put({ status: "held", why: `${g.line ?? "線より下"}${verNote}`, gate: g.counts ?? null, head: g.head ?? null, tries: tryNo }); log(`本物の外れの表（#1707）: 積まない（${sec}秒・${String(g.line ?? "").slice(0, 300)}）`); return; }
    if (r.status !== 0 || !g?.add?.main || !g.add.on) {
      const why = `関所が読めない（終わりの番号 ${r.status}${r.error ? `・${r.error.message}` : ""}・${RA.addRefusalLineOf(String(r.stderr || r.stdout || ""))}）`;
      put({ status: "failed", why, tries: tryNo }); log(`  ⚠ 本物の外れの表（#1707）: ${why}${tryNo < RA.REALMISS_AUTO_MAX_TRIES ? `・${RA.REALMISS_AUTO_RETRY_MIN}分後にもう一度` : "・この晩は試さない"}`); return;
    }
    // 2026-12-31 作業員W2（台帳 #1918 ①・統括役 12/31 03:42「表の2組は両方積むか両方積まない」）: main を積む前に晩の残り（--add の関所と同じ数え）を見る。
    //   2組の上限の合計が入ればそのまま・入らなければ2組とも同じ比で縮めて両方積む（--cap-usd を書き換える＝組の中の上限は EXAM_MAX_USD との小さい方）・
    //   縮めても小さすぎる晩は両方 held。12/29・12/30 は main を積んだ後に全部 on だけ晩の上限で断られ、main の額が比べに使えなかった
    const nowIso = new Date().toISOString();
    const liteMain = RA.tableJobLiteOfArgv(g.add.main, nowIso), liteOn = RA.tableJobLiteOfArgv(g.add.on, nowIso);
    const left = RA.pairLeftOf(tablePairLeftParts([liteMain, liteOn]));
    const fit = RA.realmissPairCapsOf({ mainUsd: liteMain.capUsd, onUsd: liteOn.capUsd, leftUsd: left.usd });
    const planned = { main: liteMain.capUsd ?? 0, on: liteOn.capUsd ?? 0 };
    const fitWhy = `${fit.why}${left.why ? `（${left.why}）` : ""}（#1918 ①）`;
    if (!fit.go) {
      put({ status: "held", why: `${fitWhy}${verNote}`, gate: g.counts ?? null, head: g.head ?? null, tries: tryNo, caps: { planned, main: 0, on: 0, scale: 0, leftUsd: left.usd } });
      log(`本物の外れの表（#1707）: 両方積まない（${sec}秒・${fitWhy}）`); return;
    }
    const caps = { planned, main: fit.main, on: fit.on, scale: fit.scale, leftUsd: left.usd };
    const shrunk = fit.scale < 1;
    const argvMain = shrunk ? RA.withCapArgv(g.add.main, fit.main) : g.add.main, argvOn = shrunk ? RA.withCapArgv(g.add.on, fit.on) : g.add.on;
    const fitNote = shrunk ? `・${fitWhy}` : "";
    if (shrunk) log(`  本物の外れの表（#1918 ①）: ${fitWhy}`);
    if (RA.realmissAutoMode(process.env) === "shadow") { put({ status: "shadow", why: `積むはずだった（${g.line ?? ""}）${fitNote}${verNote}`, gate: g.counts ?? null, head: g.head ?? null, tries: tryNo, caps }); log(`本物の外れの表（#1707・shadow）: 積むはずだった（${sec}秒・${String(g.line ?? "").slice(0, 200)}${fitNote}）`); return; }
    const added: Array<{ label: string; code: number | null }> = [];
    let err = "";
    for (const [label, argv] of [[lab.main, argvMain], [lab.on, argvOn]] as const) {
      const ra = spawnSyncBeat("npx", ["tsx", "--env-file=.env.local", ...argv.map(q)], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: 5 * 60_000 });
      added.push({ label, code: ra.status });
      if (ra.status !== 0) { err = RA.addRefusalLineOf(String(ra.stderr || ra.stdout || "")); break; }
    }
    if (added[0]?.code === 0) {
      const onOk = added.length === 2 && added[1].code === 0;
      if (!onOk) {
        // 2026-12-31 W2（#1918 ①）: 両方積むか両方積まない＝数えた後に別の依頼が入る等で全部 on が断られた時は、まだ流れていない main を列から戻す
        //   （withdrawn/<名>.pair-undo・人が積んだ印と表の取り分には数えない）。印は failed＝間を空けて関所からもう一度（3回まで）
        const f = RA.queuedFileOfLabel(readdirSync(ROOT), lab.main);
        let undone: string | null = null;
        if (f) { try { mkdirSync(join(ROOT, "withdrawn"), { recursive: true }); renameSync(join(ROOT, f), join(ROOT, "withdrawn", `${f}${RA.PAIR_UNDO_SUFFIX}`)); undone = `${f}${RA.PAIR_UNDO_SUFFIX}`; } catch { /* 係がもう取った（.claimed）＝戻せない */ } }
        if (undone) {
          const why = `全部 on を積めなかった（${err}）＝main も列から戻した（両方積むか両方積まない・#1918 ①）${fitNote}${verNote}`;
          put({ status: "failed", why, gate: g.counts ?? null, head: g.head ?? null, tries: tryNo, added, caps, undone });
          log(`  ⚠ 本物の外れの表（#1707）: ${why}${tryNo < RA.REALMISS_AUTO_MAX_TRIES ? `・${RA.REALMISS_AUTO_RETRY_MIN}分後にもう一度` : "・この晩は試さない"}`); return;
        }
      }
      const part = onOk ? "" : `・全部 on を積めなかった（${err}）・main はもう流れ始めて列から戻せない`;
      put({ status: "stacked", why: `${g.line ?? ""}${fitNote}${part}${verNote}`, gate: g.counts ?? null, head: g.head ?? null, tries: tryNo, added, caps });
      log(`本物の外れの表を積んだ（#1707）: ${added.filter((x) => x.code === 0).map((x) => x.label).join("・")}（${sec}秒・${String(g.line ?? "").slice(0, 200)}${fitNote}${part}）`);
    } else {
      const why = `--add が断った（${err}）${fitNote}`;
      put({ status: "failed", why, gate: g.counts ?? null, head: g.head ?? null, tries: tryNo, added, caps }); log(`  ⚠ 本物の外れの表（#1707）: ${why}`);
    }
  } catch (e) { log(`本物の外れの表（#1707）を飛ばした: ${e instanceof Error ? e.message : String(e)}`); }
}

/**
 * 2026-12-30 作業員W2（台帳 #1721 (3)・P0「当てはめの輪」・竹内さんの決め KB 52a707ff「毎晩回して当たりの線を残す」・統括役 12/30 15時台の決め「毎晩の仕事に入れる」）:
 *   人が積んだ晩だけ回っていた当てはめの輪を、係が晩の初め（本物の外れの表の次）に自分で積む（形と前提は scripts/lib/fit-loop-auto.ts の頭）。
 *   順: その晩の印 → 名がもうある（人・係）→ 手の止め → 鍵 → 札 → お金の数え（試験の OpenAI の晩の残り＝--add の関所と同じ数え →
 *   ①輪の最低の分 30番 → ②余りの道の取り分 → ③上乗せ）→ shadow → 人と同じ exam-conductor --add で積む（関所はそのまま・--force なし）。
 *   止める: EXAM_FIT_LOOP_AUTO=off（shadow＝数えて印だけ）・その晩だけ <exam-cache>/fit-loop/auto/skip-<晩>。落ちても試験の列は止めない
 */
let fitAutoNoted = "";
async function fitLoopAutoHook(): Promise<void> {
  try {
    const FA = await import("./lib/fit-loop-auto");
    const cache = examCacheRoot();
    const now = Date.now();
    const { nightKeyOf } = await import("./lib/exam-night-jobs");
    const mark = FA.readFitAutoMark(cache, nightKeyOf(now));
    const due = FA.fitAutoDue(mark, now, process.env);
    if (!due.due) return;
    const label = FA.fitAutoLabelOf(due.key);
    const put = (m: Omit<import("./lib/fit-loop-auto").FitAutoMark, "key" | "at" | "label">) => FA.writeFitAutoMark(cache, { key: due.key, at: new Date().toISOString(), label, ...m });
    const names = (d: string) => { try { return readdirSync(d); } catch { return [] as string[]; } };
    const got = FA.fitNightLabels([...names(ROOT), ...names(DONE), ...names(RES), ...names(join(ROOT, "withdrawn"))], due.key);
    if (got.length) { put({ status: got.some((l) => l !== label) ? "human" : "stacked", why: `その晩の当てはめの輪がもうある: ${got.join("・")}` }); log(`当てはめの輪（#1721）: 積まない（もうある ${got.join("・")}）`); return; }
    const skip = FA.fitAutoSkipFile(cache, due.key);
    if (existsSync(skip)) { put({ status: "held", why: `手で止めた（${skip}）` }); log(`当てはめの輪（#1721）: 積まない（手で止めた印 ${skip}）`); return; }
    if (!jobEnvGate("当てはめの輪を積む（#1721）", due.key) || !serviceKeyPresentOrNotify(null)) return;
    const tryNo = (mark?.key === due.key ? mark.tries ?? 0 : 0) + 1;
    if (!FA.claimFitAuto(join(ROOT, "claim-locks"), due.key, tryNo, `pid ${process.pid}`)) {
      const k = `${due.key}:${tryNo}`; if (fitAutoNoted !== k) { fitAutoNoted = k; log(`当てはめの輪（#1721）: 別の係が積む（札 ${due.key} の ${tryNo}回目は取られている）`); }
      return;
    }
    // お金の順（統括役 12/30 15時台）: 試験の OpenAI の晩の残り（--add の関所 openaiAddGateOf と同じ一覧・同じ晩）→ ①輪の最低の分 → ②余りの道の取り分 → ③上乗せ
    const { fitLoopFacts } = await import("./lib/fit-loop-files");
    const tu = FA.fitTurnUsdOf(fitLoopFacts(cache)?.last ?? null);
    const oaCap = examOpenaiNightCapUsd();
    const leftUsd = oaCap == null ? null : Math.max(0, oaCap - nightBudgetGate(openaiJobsForBudget(), 0, now, oaCap).usedUsd);
    const plan = FA.fitAutoPlanOf({ leftUsd, turnUsd: tu.usd, turnFrom: tu.from, env: process.env });
    if (plan.hold) { put({ status: "held", why: plan.why, plan, tries: tryNo }); log(`当てはめの輪（#1721）: 積まない（${plan.why}）`); return; }
    if (FA.fitAutoMode(process.env) === "shadow") { put({ status: "shadow", why: `積むはずだった（${plan.why}）`, plan, tries: tryNo }); log(`当てはめの輪（#1721・shadow）: 積むはずだった（${plan.why}）`); return; }
    const argv = FA.fitAutoAddArgv({ label, cwd: process.cwd(), capUsd: plan.jobCapUsd, turns: plan.turns });
    const q = (x: string) => (/\s/.test(x) ? `"${x}"` : x);
    const ra = spawnSyncBeat("npx", ["tsx", "--env-file=.env.local", ...argv.map(q)], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: 5 * 60_000 });
    if (ra.status === 0) { put({ status: "stacked", why: plan.why, plan, tries: tryNo, turns: plan.turns, capUsd: plan.jobCapUsd }); log(`当てはめの輪を積んだ（#1721）: ${label}（${plan.why}）`); return; }
    const { addRefusalLineOf } = await import("./lib/realmiss-auto");
    const why = `--add が断った（${addRefusalLineOf(String(ra.stderr || ra.stdout || ""))}）`;
    put({ status: "failed", why, plan, tries: tryNo });
    log(`  ⚠ 当てはめの輪（#1721）: ${why}${tryNo < FA.FIT_AUTO_MAX_TRIES ? `・${FA.FIT_AUTO_RETRY_MIN}分後にもう一度` : "・この晩は試さない"}`);
  } catch (e) { log(`当てはめの輪（#1721）を飛ばした: ${e instanceof Error ? e.message : String(e)}`); }
}
/**
 * 2027-01-02 統括役（台帳 #2253・KB 180ef0ef・竹内さん 01/02「オフをオンにするところのちゃんとやり方」「できる限り自動で自立してできるように」）: 出口の計画を係が夜に自分で流す。
 *   今夜の main の組が終わったら計画の台本（scripts/exit-plan.ts --queue・LLM 0・1本積むのに約7秒）を1回流し、作ったまま off を効きそうな順に1本だけ on の組で積む。
 *   列の1本だけの組が1本以下になるたびに、前の組の結果を見て次を選ぶ（1回4本・1晩10本・12回まで。晩の上限と取り分は --add の関所がそのまま見る・--force は使わない）。
 *   朝に残った組（前の晩の main の答えを使う）は withdrawn/ へ片付ける。落ちても試験の列は止めない。決まりと理解の書面は scripts/lib/exit-plan-auto.ts・止める EXAM_EXIT_PLAN=off
 */
let exitAutoNoted = "";
async function exitPlanHook(): Promise<void> {
  try {
    const XA = await import("./lib/exit-plan-auto");
    const cache = examCacheRoot(), now = Date.now(), inQ = readdirSync(ROOT);
    for (const f of XA.exitStaleOnes(inQ, now)) {
      try { mkdirSync(join(ROOT, "withdrawn"), { recursive: true }); renameSync(join(ROOT, f), join(ROOT, "withdrawn", `${f}${XA.EXIT_STALE_SUFFIX}`)); log(`出口の計画（#2253）: 前の晩の1本だけの組が残っていたので列から外した（${f}・次の晩に選び直す）`); } catch { /* 係がもう取った（.claimed） */ }
    }
    const { nightKeyOf } = await import("./lib/exam-night-jobs");
    const key = nightKeyOf(now), mmdd = XA.mmddOfKey(key), mark = XA.readExitAutoMark(cache, key);
    const facts = { mainLabel: "?" as string | null, mainHold: null as string | null, pending: XA.exitPendingOnes(inQ, mmdd), skip: existsSync(XA.exitAutoSkipFile(cache, key)) };
    // 先に main の組を見ずに決まる所（窓の外・間・列の残り）だけで返す＝毎回の輪で控えを読まない
    const pre = XA.exitAutoDue(mark, facts, now, process.env);
    if (!pre.due && !pre.hold) return;
    const { exitMainLabelOf } = await import("./lib/exit-plan");
    const RA = await import("./lib/realmiss-auto");
    const ended = (l: string) => !!readJson<{ endedAt?: string } | null>(join(process.cwd(), "scripts", "brain-exam", "results", `${l}.realmiss.json`), null)?.endedAt;
    const due = XA.exitAutoDue(mark, { ...facts, mainLabel: exitMainLabelOf(mmdd, ended), mainHold: XA.exitMainHoldOf(RA.readRealmissMark(cache, key), RA.REALMISS_AUTO_MAX_TRIES) }, now, process.env);
    if (!due.due) {
      if (due.hold && mark?.hold !== due.hold) { XA.writeExitAutoMark(cache, { key, runs: mark?.runs ?? [], hold: due.hold }); log(`出口の計画（#2253）: この晩は積まない（${due.hold}）`); }
      return;
    }
    if (!jobEnvGate("出口の計画を積む（#2253）", key) || !serviceKeyPresentOrNotify(null)) return;
    if (!XA.claimExitAuto(join(ROOT, "claim-locks"), key, due.runNo, `pid ${process.pid}`)) {
      const k = `${key}:${due.runNo}`; if (exitAutoNoted !== k) { exitAutoNoted = k; log(`出口の計画（#2253）: 別の係が流す（札 ${key} の ${due.runNo}回目は取られている）`); }
      return;
    }
    const mode = XA.exitAutoMode(process.env), t0 = Date.now(), runs = mark?.runs ?? [];
    const put = (r: Omit<import("./lib/exit-plan-auto").ExitAutoRun, "at">) => XA.writeExitAutoMark(cache, { key, runs: [...runs, { at: new Date().toISOString(), ...r }] });
    put({ rc: null, queued: 0, refused: 0, why: due.why }); // 先に印＝途中で落ちても同じ回を続けて流さない
    const r = spawnSyncBeat("npx", ["tsx", "--env-file=.env.local", ...XA.exitAutoArgv(mode)], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: 12 * 60_000 });
    const res = XA.exitAutoResultOf(String(r.stdout ?? ""));
    const err = r.status === 0 ? "" : `落ちた（終わりの番号 ${r.status}${r.error ? "・" + r.error.message : ""}・${String(r.stderr ?? "").split(/\r?\n/).find((x) => /rror|読めない|required/.test(x))?.trim().slice(0, 120) ?? ""}）`;
    put({ rc: r.status, queued: res.queued, refused: res.refused, why: (err || res.note || due.why).slice(0, 200) });
    log(`出口の計画（#2253${mode === "shadow" ? "・shadow" : ""}・${due.why}）: ${err || `積んだ ${res.queued}・断られた ${res.refused}`}・${Math.round((Date.now() - t0) / 1000)}秒・${res.line.slice(0, 200)}${res.note ? `・${res.note.slice(0, 160)}` : ""}`);
  } catch (e) { log(`出口の計画（#2253）を飛ばした: ${e instanceof Error ? e.message : String(e)}`); }
}

/**
 * 2026-12-30 統括役（台帳 #2079・竹内さん 12/29「試験のたびの振り返りを作ってよいで」・KB 8c118a18）: 試験の頼みを1本流し終えるたびに、
 *   振り返りの追いつき（scripts/exam-review.ts --catch-up=2・読むだけ・LLM 0・DB 0・5秒ほど・scripts/lib/exam-review-auto.ts）を1回。
 *   答案は頼みの cwd の置き場から読み、台本は係の場所の物を使う。落ちても・時間切れ（3分）でも係は止めない。止める EXAM_REVIEW_AUTO=off
 */
async function reviewAfterExam(j: ExamJob & { file: string }): Promise<void> {
  try {
    const ra = await import("./lib/exam-review-auto");
    if (!ra.reviewAutoOn(process.env)) return;
    const t0 = Date.now();
    const r = spawnSyncBeat("npx", ra.reviewAutoArgv(resultsDirOf(j.cwd), ra.reviewAutoDays(process.env)), { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: ra.REVIEW_AUTO_TIMEOUT_MS });
    log(`  ${ra.reviewAutoLineOf({ status: r.status, stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? ""), sec: Math.round((Date.now() - t0) / 1000), error: r.error?.message ?? null })}`);
  } catch (e) { log(`  振り返りの1枚: 流せなかった（${e instanceof Error ? e.message : String(e)}）・係は続ける`); }
}

/**
 * 2027-01-02 作業員W1（台帳 #1915・統括役 01/02「係が両方の脚の後に採点の dry を自分で回す口も作ってください（人の手で止まらないように）」）:
 *   第2の竹内の考えの試験の脚（thx<計画>-off／-r<n>）が済むたびに、off と on の組がそろったら採点と予想の行を dry で1回ずつ回す
 *   （scripts/lib/thought-exam-auto.ts・読むだけ・LLM 0・--write なし）。台本と答案は脚の作業ツリーの物（同じ sha の写し）・控えは results/<on>.thought-score.dry.txt。
 *   落ちても・時間切れでも係は止めない。止める EXAM_THOUGHT_SCORE_AUTO=off
 */
async function thoughtScoreAfterExam(j: ExamJob & { file: string }): Promise<void> {
  try {
    const ta = await import("./lib/thought-exam-auto");
    const leg = ta.thoughtLegOf(j.label);
    if (!leg || !ta.thoughtAutoOn(process.env)) return;
    const planDir = join(examCacheRoot(), "thought-exam", leg.plan);
    const runs = existsSync(planDir) ? readdirSync(planDir).map((f) => /^run-(\d+)\.manifest\.json$/.exec(f)).filter((m): m is RegExpExecArray => !!m).map((m) => Number(m[1])) : [];
    if (!runs.length) { log(`  考えの試験の採点（#1915）: 計画の控えが無い（thought-exam/${leg.plan}）・回さない`); return; }
    const doneOk = (l: string) => ta.legDoneOk(readJson<{ codes?: Array<number | null> }>(join(RES, `${l}.json`), {}));
    const pairs = ta.thoughtPairsReady(j.label, doneOk, runs, (on) => existsSync(join(RES, ta.thoughtScoreDryFile(on))));
    for (const p of pairs) {
      const t0 = Date.now();
      const run = (argv: string[]) => spawnSyncBeat("npx", argv, { cwd: j.cwd, encoding: "utf8", shell: true, timeout: ta.THOUGHT_AUTO_TIMEOUT_MS });
      const s = run(ta.thoughtScoreArgv(p, planDir));
      writeFileSync(join(RES, ta.thoughtScoreDryFile(p.on)), `${String(s.stdout ?? "")}\n${String(s.stderr ?? "")}`);
      const pr = run(ta.thoughtPredictArgv(p, planDir));
      writeFileSync(join(RES, ta.thoughtPredictDryFile(p.on)), `${String(pr.stdout ?? "")}\n${String(pr.stderr ?? "")}`);
      const line = ta.thoughtAutoLineOf(p, { score: s.status, predict: pr.status, sec: Math.round((Date.now() - t0) / 1000) });
      log(`  ${line}`);
      try { appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date().toISOString(), to: j.notify ?? "main", owner: j.owner, label: j.label, msg: line }) + "\n"); } catch { /* 知らせを書けなくても止めない */ }
    }
  } catch (e) { log(`  考えの試験の採点（#1915）: 流せなかった（${e instanceof Error ? e.message : String(e)}）・係は続ける`); }
}

async function runJob(j: ExamJob & { file: string }): Promise<void> {
  if (j.runner === "tsc" && process.env.EXAM_TSC_LOCAL === "on") return runTscJob(j);
  if (j.runner === "tsc-remote" || j.runner === "tsc") { // 古い依頼の tsc も手元でなくリモートで（EXAM_TSC_LOCAL=on の時だけ手元） // 2026-12-08 作業員C: 2つのレーンが同じ作業ツリーを同時に上げない（.vercelignore を置いて消すので重なると壊れる）
    if (!takeCwdBusy(j.cwd)) { requeueJob({ ...j, notBefore: new Date(Date.now() + 2 * 60_000).toISOString() }); log(`  待つ: ${j.label}（同じ作業ツリーをもう一方のレーンが上げている）`); return; }
    // 2026-12-11 作業員G: 既定は GitHub Actions（tsc-gh）。戻す: EXAM_TSC_RUNNER=vercel
    try { return await (tg.tscRunnerChoice(process.env) === "gh" ? runTscGhJob(j) : runTscRemoteJob(j)); } finally { dropCwdBusy(j.cwd); }
  }
  // 2026-11-22 作業員H（統括役・前と今のコードの版の一致）: 試験の依頼を流す前に係の試験の作業ツリーを origin/main に合わせる（scripts/lib/exam-worktree-sync.ts）。
  //   未コミットの変更があって合わせられない時は流さずに止めて知らせる（30分後に見直す）
  // 2026-12-29 統括役（12/28 の晩 rt-main-1228 が 3dd8a9ea2・rt-on-1228 が直前の早送りで c2d220905＝違う版で比べた）: 対の後ろの組は、
  //   前の組が流れた版（結果の runHead）が今の HEAD と同じなら早送りしない（scripts/lib/exam-worktree-sync.ts の decidePairPin・止める EXAM_PAIR_PIN=off）
  const pairPin = decidePairPin({ partners: pairPartnerRunsOf(j.label), head: headOfCwd(j.cwd), nowMs: Date.now(), enabled: String(process.env.EXAM_PAIR_PIN ?? "").trim().toLowerCase() !== "off" });
  if (pairPin.line) log(`  ${pairPin.line}`);
  {
    const sy = syncExamWorktree(j.cwd, process.env, !!j.followMain, pairPin.pin); // 2026-12-12 作業員C: --follow-main の依頼は作業員の作業ツリーでも早送り
    if (sy.line) log(`  ${sy.line}`);
    if (!sy.ok) { requeueJob({ ...j, notBefore: new Date(Date.now() + 30 * 60_000).toISOString() }); const msg = `${j.label} を流す前に止めた: ${sy.line}`; appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date().toISOString(), to: "main", owner: j.owner, label: j.label, msg }) + "\n"); log(`  📣 知らせる: to=main ${msg}`); return; }
  }
  runStartMs.set(j.label, Date.now()); // 2026-12-27 作業員W2（#1698 頼み5）: 依頼を始めた時（下ごしらえの前・finish の脚ごとの欠けの集めが前の回の残りを外す）
  { const h = headOfCwd(j.cwd); if (h) runHeadOf.set(j.label, h); } // 2026-12-29 統括役: 流した版を結果の runHead に（対の後ろの組が同じ版か見る）
  const outFile = join(RES, `${j.label}.out.log`);
  const at = () => new Date().toISOString();
  // 本番の見張り（5分ごと・2026-11-14 作業員F が2分から延ばした・EXAM_PROD_WATCH_MS）: 悪ければ止めて片付け・順番待ちに戻す
  let stopped: string | null = null;
  let cur: ReturnType<typeof spawn> | null = null;
  const watch = setInterval(async () => { const h = await prodHealthy(); if (!h.ok && !stopped) { stopped = h.why; log(`  ⏹ 本番の調子が悪い → 止める（${h.why}）`); killTree(cur?.pid); } }, prodWatchMs());
  try {
    // 2026-12-27 作業員W2（#1698 頼み2）: brain-exam の依頼は、その写しの日に一度も流れていない問題の頼みを依頼の env で先に作り（LLM なし・$0）、ここで解いて材料の関所をもう一度見る
    //   （係の before の解きと関所は作業ツリーを合わせる前＝下ごしらえで作った頼みはここで解く）。下ごしらえの子も本番の見張りが止める。止める EXAM_NEAR_PREP_JOBS=off（scripts/lib/exam-near-prep.ts）
    const prepped = await nearPrepInRun(j, { setChild: (c) => { cur = c; }, stopped: () => !!stopped });
    if (stopped) { requeueJob(j); log(`  順番待ちに戻した（${j.label}・下ごしらえの間に本番の調子が悪くなった）`); return; }
    if (prepped) {
      const pre = listPending(join(examCacheRoot(), "db-snapshot"));
      if (materialSkipAtRun(j, pre, nearResolveHook(j, "before"))) return;
    }
    if (j.runner === "cmd") {
      log(`流す: ${j.label}（${j.owner}・${j.switch}・${j.cmds!.length}本・${j.cwd}）`);
      const codes: Array<number | null> = [];
      // 2026-11-04 作業員6: 組の中の1本でも空きメモリで断られたら（試験は流れていない）「済み」にせず待ちに戻す（11/03 22:27Z の grp-aix-first が断られたまま済みになった）
      let refused: string | null = null;
      let crashText: string | null = null;
      const runStart = existsSync(outFile) ? statSync(outFile).size : 0; // 2026-12-15 作業員W4（#868）: 今回の分だけ読む（欄の有る無しの判定）
      for (const c of j.cmds!) {
        if (stopped || refused) break;
        appendFileSync(outFile, `\n=== ${at()} npx tsx --env-file=.env.local ${c} ===\n`);
        const before = statSync(outFile).size;
        // 2026-11-05 作業員4の頼み: --qfile="C:/Users/竹内 悠馬/…" が空白で切れていた（ci-v1L・ci-v3L）＝引用符を含む塊は1つの引数に（exam-plan.splitCmdArgs）
        const r = runTsx(j.cwd, splitCmdArgs(c), { ...jobBaseEnv(j), ...j.env, ...(j.capUsd ? { EXAM_MAX_USD: String(j.capUsd), EXAM_RUN_CAP_USD: String(j.capUsd) } : {}), ...(businessHoursLane() ? { EXAM_CONCURRENCY: String(businessHoursLane()) } : {}) }, outFile); cur = r.child;
        codes.push(await r.done);
        const tail = readFileSync(outFile).subarray(before).toString("utf8");
        const m = tail.match(/空きメモリ\s*\d+MB\s*<\s*\d+MB（--force で流す）/);
        if (m) refused = m[0];
        if (!m && START_CRASH_RE.test(tail)) { crashText = tail; break; }
      }
      if (crashText && !stopped && handleStartCrash(j, crashText, outFile)) return;
      // 断られた時は10分後から（同じ空きメモリですぐ取り直して断られ続けないように）
      if (refused && !stopped) { requeueJob({ ...j, notBefore: new Date(Date.now() + 10 * 60_000).toISOString() }); log(`  断られた（${refused}）→ 済みにせず順番待ちに戻した（${j.label}・10分後から）`); return; }
      if (stopped) { requeueJob(j); log(`  順番待ちに戻した（${j.label}・片付けは依頼者の手順で）`); return; }
      const s = summarize(readFileSync(outFile, "utf8"));
      let verdict = codes.every((c) => c === 0) ? "流し終えた（採点は依頼者）" : `失敗あり（終わりの番号 ${codes.join(",")}）`;
      // 2026-12-15 作業員W4（台帳 #868・既定 off）: exam-aix-text の off と on を欄の有る無し（決まった計算・LLM なし）で比べる。shadow＝記録だけ・on＝判定の文に使う
      const runText = codes.every((c) => c === 0) ? readFileSync(outFile).subarray(runStart).toString("utf8") : null; // 今回の分（欄の判定と 0問の数えで1回だけ読む）
      const aixField = runText !== null ? aixFieldVerdictOfRun(j, runText) : null;
      if (aixField) { log(`  AIX の文の欄（${aixFieldVerdictMode()}）: ${aixField}`); if (aixFieldVerdictMode() === "on") verdict = `${aixField}（AIX の文・決まった計算）`; }
      // 2026-12-31 統括役（台帳 #2173）: brain-exam が 0問で終わった回（口の「回す前の確かめ: 0問・」）を「流し終えた」にしない。
      //   全部が 0問なら「0問（…）」＝使えない試験（exam-unusable の no_result）・一部なら判定の後ろに数を足す
      if (runText !== null) verdict = cmdVerdictWithZero(verdict, cmdZeroProblemRuns(runText));
      // 2026-12-31 作業員W2（台帳 #2037・統括役 12/31 08:44）: usd と同じ出所（summarize＝out.log の llm-test-harness の行・前の回の分も足す）から OpenAI の分（usdOpenai・使っていなければ null）も書く。
      //   晩の上限（nightJobsForBudget の realPartUsd）は実の払いだけ・OpenAI の晩（openaiNightJobOf）は OpenAI の分だけを数える。欄の無い前の結果は今まで通り（試験 exam-cmd-usd-openai）
      finish(j, { label: j.label, owner: j.owner, switch: j.switch, runner: "cmd", cmds: j.cmds, codes, usd: s.usd, usdOpenai: s.usdOpenai, verdict, ...(aixField ? { aixFieldVerdict: aixField } : {}), at: at() },
        `| ${at().slice(0, 16)} | ${j.switch} | ${j.owner} | ${j.label} | ${verdict} | - | - | ${s.usd ?? "?"} |`, `試験 ${j.label}: ${verdict}（${at().slice(5, 16).replace("T", " ")}Z）`);
      log(`  済み: ${j.label} → ${verdict}`);
      return;
    }
    // brain-exam: ③ 問題ごとの回数（揺れる問題は増やす）
    const ids = j.only.split(",").filter(Boolean);
    // 2026-11-26 作業員L（台帳 #799 ②・統括役の頼み）: 流す時の関所。効く問題ごとに on のスイッチの要る材料が前の回の写しに入るかを決まった計算で見て、
    //   入らない問題は守り（1回）に回す・効く問題が全部入らない時は流さない（費用0・scripts/lib/exam-preflight-reach.runReachSplit・止める EXAM_RUN_REACH=off）
    if (ids.length && !j.dig && runReachOn(process.env)) {
      try {
        const onSw = Object.entries((j.env ?? {}) as Record<string, string>).filter(([, v]) => String(v).trim().toLowerCase() === "on").map(([k]) => k);
        const sp = runReachSplit(preflightReachOf(onSw, ids, readPriorLedger(resultsDirOf(j.cwd), new Set(ids))), ids, j.guards ?? []);
        if (sp.line) log(`  ${sp.line}`);
        if (sp.stop) { finishStop(j, `流す前に止めた（費用0）: ${sp.line}。材料の入る問題で積み直す（止める EXAM_RUN_REACH=off）`); return; }
        if (sp.toGuard.length) j.guards = [...(j.guards ?? []), ...sp.toGuard];
      } catch (e) { log(`  流す時の関所を見られない（止めない）: ${String(e instanceof Error ? e.message : e).slice(0, 120)}`); }
    }
    // 2026-11-26 作業員L（台帳 #799 ①・統括役の頼み・11/25 の晩は場面の網が brain_full を全部止めたまま晩の組が流れた）: 晩の最初の試験の依頼の前に、
    //   その依頼の1問を1回だけ（判定なし・前と比べない）流し、ブレインの呼び出しが1回も届かなければこの晩の試験を止めて印を置く（毎朝の1枚に ⚠・止める EXAM_NIGHT_SMOKE=off）
    {
      const smFile = join(MARKS, SMOKE_MARK_FILE);
      const sd = smokeDue(j, readJson<SmokeMark | null>(smFile, null), Date.now(), process.env);
      const pid = sd.due && !j.dig ? smokeProblemOf(ids, j.guards ?? []) : null;
      if (pid) {
        const sl = `smoke-${sd.key}-${pid}`;
        const so = join(RES, `${sl}.out.log`);
        log(`  晩の煙の1問: ${pid}（${j.label} の env・1回・判定なし・前と比べない）`);
        const sr = runTsx(j.cwd, ["scripts/brain-exam.ts", `--label=${sl}`, "--conv=auto", "--repeat=1", `--stage=${j.stage}`, `--only=${pid}`, "--no-judge"], smokeEnvOf({ ...jobBaseEnv(j), ...j.env, ...(businessHoursLane() ? { EXAM_CONCURRENCY: "1" } : {}) }), so); cur = sr.child; // 2026-12-06 作業員D: 煙の1問は DeepSeek で（最後の Claude の上限を使わない）
        const kt = setTimeout(() => killTree(sr.child.pid), 15 * 60_000);
        const sc = await sr.done; clearTimeout(kt);
        const sOut = existsSync(so) ? readFileSync(so, "utf8") : "";
        const v0 = smokeVerdictOf(sOut);
        // 2026-12-06 作業員D: 最後の Claude の1日の上限で止まったのは「届かない」ではない＝分からない（晩の試験を止めない）
        const v = v0.ok === false && smokeStoppedByClaudeCap(sOut) ? { ...v0, ok: null, why: `最後の Claude の1日の上限で止まった＝ブレインの届きは分からない（晩の試験は止めない）・${v0.why}` } : v0;
        const mk: SmokeMark = { key: sd.key, at: at(), ok: v.ok, why: v.why + (sc !== 0 && v.ok !== false ? `・終わりの番号 ${sc}` : ""), brainCalls: v.brainCalls, blocked: v.blocked, label: sl, job: j.label, problem: pid };
        try { mkdirSync(MARKS, { recursive: true }); writeFileSync(smFile, JSON.stringify(mk, null, 1)); } catch { /* 印を置けなくても続ける */ }
        await cleanupRun(j.cwd, sl, so);
        log(`  晩の煙の1問: ${v.ok === false ? "⛔ 止める" : v.ok ? "通った" : "⚠ 分からない（止めない）"}・${mk.why}`);
        if (v.ok === false) {
          requeueJob(j);
          const msg = `晩の煙の1問（${pid}・${j.label} の env）でブレインの呼び出しが届かない＝この晩の試験を止めた: ${v.why}。直して conductor-marks/${SMOKE_MARK_FILE} を消すと流れる`;
          appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: at(), to: "main", owner: j.owner, label: j.label, msg }) + "\n");
          log(`  📣 知らせる: to=main ${msg}`);
          return;
        }
      }
    }
    // 2026-12-09 作業員L2（台帳 #683・統括役の決め）: 同じ作業ツリー・同じコミットで、off と on の両方を LLM を呼ばずに流し（LLM_CASSETTE=probe・判定なし）、
    //   要求の並びも答えの行も同じ問題を「届かない」として外す候補にする（scripts/lib/exam-input-probe.ts・3つ全部がそろった時だけ・stub は入力だけのスイッチの時だけ）。
    //   EXAM_SELECT_INPUT_DIFF: off（既定）／shadow＝記録だけ／on＝外す。守りの問題は外さない。子は1本10分まで（超えたら全部残す）
    {
      const { inputDiffMode, probeEnvs, compareProbe, probeLine, probeGiveUp, probeRecordOffOn, probeAutoSkipOn, probeSkipDecision, readProbeHistory, PROBE_HISTORY_FILE } = await import("./lib/exam-input-probe");
      const pm = inputDiffMode(process.env);
      const onSwP = Object.entries((j.env ?? {}) as Record<string, string>).filter(([k, v]) => !k.startsWith("EXAM_") && String(v).trim().toLowerCase() === "on").map(([k]) => k);
      const guardSet = new Set(j.guards ?? []);
      const targets = ids.filter((id) => !guardSet.has(id));
      // 2026-12-09 作業員L2（統括役の決め・試験が自分で賢くなる仕組み）: 同じスイッチの組の過去の probe の記録（外せた数／probe した数・秒）を見て、
      //   外せた割合が低い組は probe を飛ばす（EXAM_PROBE_AUTO_SKIP=on の時だけ・既定 off）。依頼の --probe=force は必ず probe する
      const histFile = join(RES, PROBE_HISTORY_FILE);
      let skipProbe = false;
      if (pm !== "off" && targets.length && onSwP.length && !j.dig && (!j.runner || j.runner === "brain-exam") && probeAutoSkipOn(process.env)) {
        if (j.probe === "force") log(`  probe の自動の飛ばし: 依頼が --probe=force → 必ず probe する`);
        else { const d = probeSkipDecision(readProbeHistory(histFile), onSwP); if (d.skip) skipProbe = true; log(`  probe の自動の飛ばし: ${d.why}`); } // 12/09 13:12 ①: 飛ばさない時も判断の行を出す（流れた訳が分かるように）
      }
      if (pm !== "off" && targets.length && onSwP.length && !j.dig && (!j.runner || j.runner === "brain-exam") && !skipProbe) {
        const probeT0 = Date.now();
        const saveHist = (drop: number, gaveUp: boolean) => { try { appendFileSync(histFile, JSON.stringify({ at: new Date().toISOString(), label: j.label, switches: onSwP, n: targets.length, drop, secs: Math.round((Date.now() - probeT0) / 1000), ...(gaveUp ? { gaveUp: true } : {}) }) + "\n"); } catch { /* 記録できなくても続ける */ } };
        try {
          const envs = probeEnvs((j.env ?? {}) as Record<string, string>, onSwP, { recordOff: probeRecordOffOn(process.env) });
          const rowsOf = async (side: "off" | "on") => {
            const pl = `${j.label}-probe-${side}`;
            const po = join(RES, `${pl}.out.log`);
            const pr = runTsx(j.cwd, ["scripts/brain-exam.ts", `--label=${pl}`, "--conv=auto", "--repeat=1", `--stage=${j.stage}`, `--only=${targets.join(",")}`, "--no-judge", "--input-diff=off"], { ...jobBaseEnv(j), ...envs[side] }, po); cur = pr.child;
            const kt = setTimeout(() => killTree(pr.child.pid), 10 * 60_000);
            await pr.done; clearTimeout(kt);
            const f = join(resultsDirOf(j.cwd), `${pl}.jsonl`);
            const rows = existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
            await cleanupRun(j.cwd, pl, po, 0, { parallel: (await import("./lib/exam-input-probe")).probeCleanupParallelOn(process.env) });
            return rows;
          };
          // 2026-12-09 作業員L2（統括役の頼み）: off の側で半分以上が使えない（録音が引けない等）なら on の側を流さず、絞らずに本番へ（probe の時間を無駄にしない）
          const offRows = await rowsOf("off");
          const gu = probeGiveUp(targets, offRows);
          if (gu.giveUp) {
            log(`  同じコミットの on/off の入力の比べ（EXAM_SELECT_INPUT_DIFF=${pm}）: off の側で ${gu.unusable}/${gu.n}問が使えない（録音が引けない・止まった）→ 絞らずに本番へ（on の側は流さない）`);
            (j as unknown as Record<string, unknown>).inputProbe = { mode: pm, drop: [], counts: { 諦めた: 1, 使えない: gu.unusable, 問題: gu.n } };
            saveHist(0, true);
            throw new Error("__probe_give_up__");
          }
          const r = compareProbe({ ids: targets, off: offRows, on: await rowsOf("on"), onSwitches: onSwP });
          log(`  ${probeLine(r, pm, targets.length)}`);
          saveHist(r.drop.length, false);
          (j as unknown as Record<string, unknown>).inputProbe = { mode: pm, drop: r.drop, counts: r.counts }; // 後で結果と突き合わせる（shadow の見落とし0の確かめ）
          if (pm === "on" && r.drop.length && r.drop.length < targets.length && !process.argv.includes("--force")) {
            const dropSet = new Set(r.drop);
            for (let k = ids.length - 1; k >= 0; k--) if (dropSet.has(ids[k])) ids.splice(k, 1);
            j.only = ids.join(",");
          }
        } catch (e) { if (e instanceof Error && e.message === "__probe_give_up__") { /* 上で記録した・外さない */ } else log(`  同じコミットの on/off の入力の比べ: できない（${String(e instanceof Error ? e.message : e).slice(0, 100)}・外さない）`); }
      }
    }
    // 2026-12-09 作業員L2（統括役の頼み・作業員C の報告 on3d-p1 で q476・q565 の材料が欠けた）: 鍵が要る読み（match_conductor_focus・conductor_turn_vectors）は
    //   流す前（before）に解き、試験の中では頼みを残すだけ。probe の子が新しく残した頼み（同じ問題・同じ鍵＝本番の回も同じ読みをする）は
    //   本番の回の後（after）まで解かれず、本番の回で欠けた（03:09 の頼みが 03:12〜03:27 の本番で控え無し）。
    //   EXAM_PROBE_NEAR_RESOLVE=on の時は、probe を流した後・本番の前にもう一度解く（既定 off）
    if ((await import("./lib/exam-input-probe")).needProbeNearResolve((j as unknown as Record<string, unknown>).inputProbe, process.env)) nearResolveHook(j, "probe");
    const rp = jobRepsPlan(j, ids);
    const maxRep = Math.max(j.repeat, ...Object.values(rp.reps));
    const repsFile = join(RES, `${j.label}.reps.json`);
    writeFileSync(repsFile, JSON.stringify(rp.reps, null, 1));
    log(`流す: ${j.label}（${j.owner}・${j.switch}・${ids.length ? ids.length + "問" : "rag"}・${j.repeat}回${rp.flaky.length ? `・揺れる ${rp.flaky.map((x) => `${x.id}×${rp.reps[x.id]}`).join(",")}` : ""}・${j.cwd}）`);
    for (const f of rp.flaky) log(`  揺れる ${f.id}: ${f.why}`);
    { const pe = prodExamEnv(j); if (Object.keys(pe).length) log(`  本番のスイッチの組を下敷きに: ${Object.keys(pe).length}個（hash ${readProdEnvCache(PROD_ENV_FILE)?.hash ?? "?"}・依頼の env が上書き）`); }
    if (rp.stable?.length) log(`  安定（揺れの記録で独立に3回以上同じ答え）→ 1回: ${rp.stable.join(",")}`);
    // 2026-11-07 作業員8: --repeat は構成（前の答えの置き場・夜の基準の控え）の鍵に入る＝問題ごとの回は --reps-file が決め、--repeat は夜の基準と同じ上限（NIGHT_BASE_REPEAT）にそろえる（回が少ない依頼も同じ置き場の前を使い回す）
    // 2026-12-05 作業員L 2代目: 最後の Claude の確かめは --repeat も依頼の repeat（夜の基準の回数にそろえない＝Claude の前は DeepSeek の夜の基準を使い回せない・20回の止めに当たる）
    const fcPlan = isFinalClaudeEnv(j.env) && ids.length ? finalClaudeRunPlan(ids, j.repeat) : null;
    if (fcPlan) log(`  最後の Claude の確かめ: ${ids.length}問×${fcPlan.repeatArg}回×ブレイン2回＝${fcPlan.calls}回${fcPlan.over ? `（${FINAL_CLAUDE_MAX_CALLS}回を超える＝brain-exam が止める・問題を絞って積み直す）` : ""}`);
    const argv = ["scripts/brain-exam.ts", `--label=${j.label}`, "--conv=auto", "--baseline=main", `--repeat=${fcPlan ? fcPlan.repeatArg : ids.length ? Math.max(maxRep, NIGHT_BASE_REPEAT) : maxRep}`, `--stage=${j.stage}`];
    if (ids.length) argv.push(`--only=${j.only}`, `--reps-file=${repsFile}`);
    if (j.selectRag) argv.push("--select=rag", ...(j.selectN ? [`--select-n=${j.selectN}`] : []));
    argv.push(...afterAixDraftArgv(j));
    if (j.replyHintFile) argv.push(`--reply-hint-file=${j.replyHintFile}`); // 2026-12-10 作業員C（✨ の固定のヒント）
    // 2026-12-02 作業員L 2代目（統括役の決め (d) 案B）: 係の env の EXAM_JUDGE_LAZY_SAFE=on の時だけ、安全な lazy（前でも全部の回で外れた問題の、道が外れた回は判定を呼ばない）。既定 off
    if ((process.env.EXAM_JUDGE_LAZY_SAFE ?? "").trim().toLowerCase() === "on") argv.push("--judge=lazy-safe");
    if (j.draftIds) { const mine = new Set(String(j.only || "").split(",").filter(Boolean)); const ids = j.draftIds.split(",").filter((x) => !mine.size || mine.has(x)); if (ids.length) argv.push(`--draft-ids=${ids.join(",")}`); }
    // 2026-11-04 (b): 依頼の作業ツリーの brain-exam.ts が止める印を見ない（origin/main より古い）時は上限を延ばす（EXAM_JOB_OLD_MAX_MIN・既定 120分）。依頼の行と結果にも出す
    const behind = (() => { try { return Number(execFileSync("git", ["-C", j.cwd, "rev-list", "--count", "HEAD..origin/main"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()); } catch { return null; } })();
    const guard = staleExamGuard((() => { try { return readFileSync(join(j.cwd, "scripts", "brain-exam.ts"), "utf8"); } catch { return ""; } })(), Number.isFinite(behind as number) ? behind : null,
      j.maxMin ?? Number(process.env.EXAM_JOB_MAX_MIN ?? "40"), Number(process.env.EXAM_JOB_OLD_MAX_MIN ?? "120"));
    if (guard.note) log(`  ⚠ ${guard.note}（${j.label}・${j.cwd}）`);
    const startSize = existsSync(outFile) ? statSync(outFile).size : 0;
    // 2026-11-04 作業員1（統括役の了承 (c)）: 時間の上限では殺さず止める印を置く＝brain-exam が問題の区切りで止まり、
    //   取れた「今」の行と回の揃った「前」（main）を取り置いてから終わる（-r が前を作り直さない）。猶予（EXAM_JOB_STOP_GRACE_MIN・既定 15分）を過ぎたら殺す
    const stopFile = join(ROOT, `.stop-${j.label}`);
    try { unlinkSync(stopFile); } catch { /* 無ければよい */ }
    // 2026-11-06 作業員8（弱い所 357・11/05 の本番の時間切れ20回が昼の試験の呼び出しの山＝10分で 205〜220回・レーン3〜4本と重なった）: 営業時間（JST 9〜22時）はレーン1本（--urgent でも）
    const bizLane = businessHoursLane();
    if (bizLane) log(`  営業時間（JST 9〜22時）なのでレーン${bizLane}本（${bizLane > 1 ? "土日" : "平日"}・弱い所 357・feedback_no_heavy_db_business_hours）`);
    if (j.capUsd) log(`  費用の上限 ${j.capUsd.toFixed(2)}（EXAM_MAX_USD・届いたら次の問題の前で止まる）`);
    // 2026-11-07 統括役（on2-brainask-p1/p2: 積んだ時は「前を作る分 $0.00」・流す時に main が 8f62950b に進み前を作り直して上限 $0.2 を使い切り、今の回 0問・$0.61 の無駄）:
    //   流す時の main と夜の基準で前の分を見込み直し、上限に入らなければ流す前に止めて知らせる（今の回が0問のまま費用だけ使う事を無くす）。止める: EXAM_RUN_BASE_CHECK=off
    if (ids.length && process.env.EXAM_RUN_BASE_CHECK !== "off") {
      const nb = predictNeedsBase(j.cwd, ids, { fetch: true });
      const unit = j.stage === "draft" ? DRAFT_USD_PER_REP : BRAIN_USD_PER_REP;
      const chk = runBaseCheck({ reps: rp.reps, needsBase: nb, unitUsd: unit, capUsd: j.capUsd ?? null, dig: !!j.dig });
      log(`  流す時の見込み: ${chk.line}`);
      if (!chk.go) { finishStop(j, `流す前に止めた: ${chk.line}。夜の基準ができた後に流すか、--cap-usd を上げて積み直す`); return; }
    }
    const r = runTsx(j.cwd, argv, { ...jobBaseEnv(j), ...j.env, EXAM_STOP_FILE: stopFile, ...(j.capUsd ? { EXAM_MAX_USD: String(j.capUsd) } : {}), ...(guard.laneOld ? { EXAM_CONCURRENCY: "1" } : bizLane ? { EXAM_CONCURRENCY: String(bizLane) } : {}) }, outFile); cur = r.child;
    // ① 早めの打ち切り（30秒ごと）
    let early: { stop: string; why: string; base: string } | null = null;
    const rowsFile = join(resultsDirOf(j.cwd), `${j.label}.jsonl`);
    // 2026-11-22 作業員H（統括役）: 依頼の env の EXAM_STOP_EARLY=off も読む（今までは係の env だけ＝依頼に付けても係の打ち切りが止まらなかった・ess-1122-*）
    const earlyOn = (j.env?.EXAM_STOP_EARLY ?? process.env.EXAM_STOP_EARLY) !== "off" && ids.length > 0;
    const ew = earlyOn ? setInterval(() => {
      if (early || stopped) return;
      const bl = baseLabelOf(j.cwd, j.label); if (!bl) return;
      const v = earlyVerdict(readRows(rowsFile), readRows(join(resultsDirOf(j.cwd), `${bl}.jsonl`)), rp.reps, new Set(rp.flaky.map((x) => x.id)));
      if (v.stop) { early = { stop: v.stop, why: v.why, base: bl }; log(`  ⏩ 早めの打ち切り: ${v.why}`); killTree(cur?.pid); }
    }, 30_000) : null;
    // 2026-11-04 (b): 1本の時間の上限（既定 40分・依頼の maxMin・EXAM_JOB_MAX_MIN）。超えたら止めて途中までを集計し、残りの問題を分けた依頼にして後ろへ
    let timedOut = false as boolean;
    const maxMin = guard.maxMin;
    const graceMin = Number(process.env.EXAM_JOB_STOP_GRACE_MIN ?? "15");
    let graceT: ReturnType<typeof setTimeout> | null = null;
    const tl = maxMin > 0 ? setTimeout(() => {
      if (early || stopped) return;
      timedOut = true;
      try { writeFileSync(stopFile, at()); } catch { /* 置けなければ下の猶予で殺す */ }
      log(`  ⏱ 1本の時間の上限 ${maxMin}分 → 止める印を置いた（問題の区切りで止まり、取れた行と前を取り置く・最大 ${graceMin}分待つ）（${j.label}）`);
      graceT = setTimeout(() => { log(`  ⏱ 止める印から ${graceMin}分で止まらない → 止める（${j.label}）`); killTree(cur?.pid); }, Math.max(0, graceMin) * 60_000);
    }, maxMin * 60_000) : null;
    const code = await r.done;
    if (tl) clearTimeout(tl);
    if (graceT) clearTimeout(graceT);
    try { unlinkSync(stopFile); } catch { /* */ }
    if (ew) clearInterval(ew);
    if (timedOut && !(early as unknown) && !stopped) {
      const bl = baseLabelOf(j.cwd, j.label);
      const tEarly = { stop: "time", why: `1本の時間の上限 ${maxMin}分`, base: bl ?? "" };
      early = tEarly;
      const rest = remainingIds(rp.reps, readRows(rowsFile));
      // 2026-12-03 作業員A（EXAM_SPLIT_ZERO_STOP 既定 off）: 1問も解けずに切れた回が続けて2回なら積み直さず知らせる（a-acksearch-1202-p2 の8回の空回り）
      const sz = splitAfterTimeout({ only: String(j.only ?? "").split(","), rest, zeroSplits: (j as { zeroSplits?: number }).zeroSplits ?? 0 });
      if (rest.length && !sz.requeue) {
        log(`  ⛔ 分けた依頼にしない: ${sz.why}（${j.label}）`);
        tEarly.why += `・${sz.why}`;
        try { appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date().toISOString(), to: "main", owner: j.owner, label: j.label, msg: `試験 ${j.label}: ${sz.why}` }) + "\n"); } catch { /* 知らせられなくても止める */ }
      }
      if (rest.length && sz.requeue) {
        const nj: ExamJob & { zeroSplits?: number } = { ...j, id: `${j.id}-r`, label: `${j.label}-r`, only: rest.join(","), flaky: (j.flaky ?? []).filter((x) => rest.includes(x)), createdAt: new Date().toISOString(), tries: 0, zeroSplits: sz.zeroSplits };
        delete (nj as { file?: string }).file;
        writeFileSync(join(ROOT, `${nj.createdAt.replace(/[:.]/g, "-")}-${nj.label}.json`), JSON.stringify(nj, null, 1));
        log(`  残り ${rest.length}問を分けた依頼にした: ${nj.label}`);
        tEarly.why += `・残り ${rest.length}問は ${nj.label}`;
      }
    }
    if (stopped) { await cleanupRun(j.cwd, j.label, outFile, startSize); requeueJob(j); log(`  順番待ちに戻した（${j.label}）`); return; }
    if (!early) {
      const runText = existsSync(outFile) ? readFileSync(outFile).subarray(startSize).toString("utf8") : "";
      // 前（main）の実行だけが落ちて自分の回は流れた時は済みにしてよい＝合格の数が読めない時だけ落ちとみなす
      if (summarize(runText).pass == null && handleStartCrash(j, runText, outFile)) { await cleanupRun(j.cwd, j.label, outFile, startSize); return; }
      // 2026-11-19 作業員H（統括役の頼み・11/19 夜 M の4本 $6.29）: brain-exam が始める前に「回さない（費用0）」と返した回
      //   （--select=rag の選びの失敗・前と今が上限に収まらない）は、足し直さずに理由で済ませる（同じ依頼をもう一度流しても同じ所で止まる）
      const refused = examRefusalOf(runText);
      if (refused) {
        await cleanupRun(j.cwd, j.label, outFile, startSize);
        const verdict = `回さなかった（費用0）: ${refused}`;
        finish(j, { label: j.label, owner: j.owner, switch: j.switch, verdict, at: new Date().toISOString() },
          `| ${new Date().toISOString().slice(0, 16)} | ${j.switch} | ${j.owner} | ${j.label} | ${verdict} | - | - | ? |`, `試験 ${j.label}: ${verdict}`);
        log(`  ⛔ ${j.label}: ${verdict}`);
        return;
      }
    }
    if (early) {
      const e = early as { stop: string; why: string; base: string };
      await cleanupRun(j.cwd, j.label, outFile, startSize);
      dropPartialLines(rowsFile);
      appendFileSync(outFile, `\n=== ${at()} 早めの打ち切り（${e.why}）→ 集計し直す ===\n`);
      await runTsx(j.cwd, ["scripts/brain-exam.ts", `--report=${j.label}`, ...(e.base ? [`--baseline=${e.base}`] : [])], {}, outFile).done;
    }
    const s = summarize(existsSync(outFile) ? readFileSync(outFile, "utf8") : "");
    const tag = early ? ((early as { stop: string }).stop === "time" ? `（${(early as { why: string }).why}）` : "（早めの打ち切り）") : "";
    // 11/04 竹内さんの決定（使い回せる物は使い回す）: 録音（前の答え）と入力が main と同じだった回の数を結果に出す
    const reuse = (() => { try { const c = readJson<{ byTag?: Record<string, { real?: number; replayed?: number }>; total?: { layer1Same?: number } }>(join(resultsDirOf(j.cwd), `${j.label}.cost.json`), {}); const d = readJson<{ items?: Record<string, { same?: boolean }> }>(join(resultsDirOf(j.cwd), `${j.label}.inputdiff.json`), {}); let real = 0, rep = 0; for (const v of Object.values(c.byTag ?? {})) { real += v?.real ?? 0; rep += v?.replayed ?? 0; } const it = Object.values(d.items ?? {}); return `・使い回し: LLM ${rep}/${real + rep}回は録音・入力が main と同じ回 ${it.filter((x) => x.same).length}/${it.length}${rp.stable?.length ? `・安定で1回 ${rp.stable.length}問` : ""}${layer1NoteOf(c) /* 2026-12-09 作業員L2代目: 戦略の層の1つ目に固定した要求の数（EXAM_LAYER1_SAME_ANSWER・後で brain_full の揺れの割合を見る時に） */}`; } catch { return ""; } })();
    // 11/03 指揮役: 悪化を「確かな悪化」と「揺れの範囲の差」（揺れる問題・合格の差が main の割合で2回未満）に分けて書く
    // 2026-11-06 統括役（前を作る子が試験の費用の半分）: 前を夜の基準に固定した回（brain-exam が <label>.pin.json を書く）は、この回で外れた問題だけ今の main で前を作り直し、
    //   その問題は今の main の前と比べる（他は夜の基準のまま）。結果の行に「前は夜の基準（版 xxx）」と出す。止める: EXAM_BASELINE_PIN_CONFIRM=off（brain-exam が固定しない）
    const pin = readJson<{ pinned?: string; current?: string; confirm?: boolean; snapDay?: string | null } | null>(join(resultsDirOf(j.cwd), `${j.label}.pin.json`), null);
    let blMerged: string | null = null, pinNote = "";
    if (pin?.pinned) {
      pinNote = `・前は夜の基準（版 ${pin.pinned.slice(0, 7)}${pin.current && pin.current !== pin.pinned ? `・今の main ${pin.current.slice(0, 7)}` : ""}）`;
      const fails = pin.confirm && !j.dig ? pinConfirmIds(readRows(rowsFile) as unknown as Array<{ id: string; score?: { pass?: boolean } }>) : [];
      if (fails.length) {
        const cfl = `${j.label}-cf`, cfReps = join(RES, `${cfl}.reps.json`);
        writeFileSync(cfReps, JSON.stringify(Object.fromEntries(fails.map((id) => [id, rp.reps[id] ?? j.repeat])), null, 1));
        log(`  確かめ直し: 外れた ${fails.length}問（${fails.join(",")}）だけ今の main で前を作る（${cfl}）`);
        appendFileSync(outFile, `\n=== ${at()} 確かめ直し: 外れた問題だけ今の main で前を作る（${fails.join(",")}）===\n`);
        await runTsx(j.cwd, ["scripts/brain-exam.ts", `--label=${cfl}`, "--conv=auto", "--baseline=main", "--baseline-only", `--repeat=${maxRep}`, `--stage=${j.stage}`, `--only=${fails.join(",")}`, `--reps-file=${cfReps}`],
          { ...jobBaseEnv(j), ...j.env, EXAM_BASELINE_NIGHTLY: "off", ...(pin.snapDay ? { EXAM_DB_SNAPSHOT_DAY: pin.snapDay } : {}), ...(guard.laneOld ? { EXAM_CONCURRENCY: "1" } : bizLane ? { EXAM_CONCURRENCY: String(bizLane) } : {}) }, outFile).done;
        const blCf = baseLabelOf(j.cwd, cfl), blN = baseLabelOf(j.cwd, j.label);
        if (blCf && blN) {
          const merged = mergePinnedBase(readRows(join(resultsDirOf(j.cwd), `${blN}.jsonl`)) as unknown as Array<{ id: string }>, readRows(join(resultsDirOf(j.cwd), `${blCf}.jsonl`)) as unknown as Array<{ id: string }>, fails);
          blMerged = `${j.label}.base-merged`;
          writeFileSync(join(resultsDirOf(j.cwd), `${blMerged}.jsonl`), merged.map((r) => JSON.stringify(r)).join("\n") + "\n");
          pinNote += `・外れた ${fails.length}問は今の main（${blCf.slice(5, 12)}）の前と比べた`;
        } else pinNote += "・今の main の前を作れなかった（外れた問題も夜の基準と比べた）";
      }
    }
    const blFinal = blMerged ?? baseLabelOf(j.cwd, j.label);
    const sw0 = blFinal ? splitWorse(readRows(rowsFile), readRows(join(resultsDirOf(j.cwd), `${blFinal}.jsonl`)), new Set(rp.flaky.map((x) => x.id))) : null;
    // 2026-12-09 作業員L2代目（統括役の頼み・EXAM_SAME_INPUT_IS_WOBBLE=on・既定 off）: スイッチの出力の印が一度も立たず材料の差も無い問題の違いは「揺れ（入力同じ）」＝悪化に数えない
    const sameIn = await (async () => {
      try {
        const si = await import("./lib/exam-same-input");
        if (!si.sameInputWobbleOn(process.env) || !blFinal) return { ids: new Set<string>(), si: null };
        const cur = readRows(rowsFile) as unknown as Parameters<typeof si.sameInputIds>[1], base = readRows(join(resultsDirOf(j.cwd), `${blFinal}.jsonl`)) as unknown as Parameters<typeof si.sameInputIds>[2];
        const mk = si.effectMarksOf(j.switch, j.env ?? {});
        return { ids: si.sameInputIds(ids, cur, base, mk), si, reached: si.effectReachedIds(ids, cur, mk) };
      } catch { return { ids: new Set<string>(), si: null }; }
    })();
    const wobbleSure = sameIn.si && sw0 ? sameIn.si.splitOutSame(sw0.sure, sameIn.ids) : null, wobbleFlake = sameIn.si && sw0 ? sameIn.si.splitOutSame(sw0.flake, sameIn.ids) : null;
    const sw = sw0 && wobbleSure && wobbleFlake ? { ...sw0, sure: wobbleSure.keep, flake: wobbleFlake.keep } : sw0;
    const materialNote = sw?.material?.length ? `・材料の差 ${sw.material.length}（${sw.material.map((x) => `${x.id} ${x.why}`).join("／")}・悪化と言わない）` : ""; // 2026-12-02 作業員L 2代目（統括役の決め②）
    const flakeNote = sw?.flake.length ? `・揺れの範囲の差 ${sw.flake.length}（${sw.flake.map((x) => `${x.id} ${x.why}`).join("／")}）` : "";
    const sureN = sw ? sw.sure.length : s.worse;
    // 2026-11-04 つなぎの芯の頼み: 両方で解いた問題が0（基準の回が書かれていない・時間の上限で止まった等）は「確かな悪化0」と書かない
    const cmpN = blFinal ? comparedIds(readRows(rowsFile), readRows(join(resultsDirOf(j.cwd), `${blFinal}.jsonl`))).length : 0;
    const noCompare = ids.length > 0 && cmpN === 0;
    // 2026-12-09 作業員L2代目（統括役の頼み・既定 on・EXAM_BASE_SNAP=off）: 使った前の行を <label>.base-snap.jsonl に写す（main-<commit>-<cfg>.jsonl は次の回が上書きする）・14日より古い写しは片付ける
    try { const bs = await import("./lib/exam-base-snap"); if (bs.baseSnapOn(process.env) && blFinal) { const r = bs.snapshotBaseRows(resultsDirOf(j.cwd), j.label, blFinal); if (r.wrote || r.removed) log(`  前の行を残した: ${r.wrote ?? "-"}${r.removed ? `・古い写し ${r.removed}個を片付けた` : ""}`); } } catch { /* 残せなくても止めない */ }
    // 2026-12-09 作業員L2代目（統括役の決め・EXAM_COMPARE_LINE_EFF=on・既定 off）: 狙いが全部比べられ・比べた ≥ max(3, 8割) なら判断に使う。欠けは名前と理由を出す
    const cl = await (async () => {
      try {
        const L = await import("./lib/exam-compare-line");
        if (!L.compareLineEffOn(process.env) || !blFinal || noCompare) return null;
        const curR = readRows(rowsFile), baseR = readRows(join(resultsDirOf(j.cwd), `${blFinal}.jsonl`));
        const compared = comparedIds(curR, baseR);
        const pf = await import("./lib/exam-preflight");
        let screen = new Set<string>();
        try { screen = new Set(pf.parseRowMarksText(readFileSync(outFile, "utf8")).filter((r) => r.screenStop).map((r) => r.id)); } catch { /* 口が読めなければ網は分からない */ }
        const emp = pf.employeeIdsOf(readJson<Array<{ id: string; writer?: string | null }>>(join(j.cwd, "scripts/brain-exam/spec.json"), []));
        const st = (rows: RowLite[], id: string): "ok" | "null" | "網" | "err" | "なし" => {
          const mine = rows.filter((r) => r.id === id);
          if (!mine.length) return "なし";
          if (mine.some((r) => !r.error)) return "ok";
          return mine.some((r) => /ブレインが null/.test(String(r.error))) ? (screen.has(id) ? "網" : "null") : "err";
        };
        const reasons: Record<string, string> = {};
        for (const id of ids) if (!compared.includes(id)) reasons[id] = L.missReasonOf({ cur: st(curR, id), base: st(baseR, id), employee: emp.has(id) });
        return L.compareLine({ ids, compared, eff: j.eff, guards: j.guards, reasons });
      } catch { return null; }
    })();
    // 2026-12-24 作業員W2（台帳 #1606・既定 on・止める EXAM_VERDICT_UNMEASURABLE=off）: 試行の回で測れない問題（前も今も網の null・従業員の番）は分母から外す。
    //   測れる問題が全部比べられ・測れる狙いが1問以上・測れない問題が2割まで の時だけ「確かな悪化0（試行で測れない n問…）」。悪化の数えは今まで通り比べた問題だけ。
    //   外した問題は result の unmeasurable に残す＝自動の段上げ（night-results.autoOnCandidates）は同じスイッチの Claude の確かめで回るまで上げない
    const um = await (async () => {
      try {
        const L = await import("./lib/exam-compare-line");
        if (!L.verdictUnmeasurableOn(process.env) || !blFinal || noCompare || sureN !== 0 || cmpN >= ids.length) return null;
        const curR = readRows(rowsFile), baseR = readRows(join(resultsDirOf(j.cwd), `${blFinal}.jsonl`));
        const pf = await import("./lib/exam-preflight");
        let screen = new Set<string>();
        try { screen = new Set(pf.parseRowMarksText(readFileSync(outFile, "utf8")).filter((r) => r.screenStop).map((r) => r.id)); } catch { /* 口が読めなければ網は分からない＝外さない */ }
        const emp = pf.employeeIdsOf(readJson<Array<{ id: string; writer?: string | null }>>(join(j.cwd, "scripts/brain-exam/spec.json"), []));
        const r = L.unmeasurableRule({ ids, compared: comparedIds(curR, baseR), eff: j.eff, guards: j.guards, employee: emp, state: (id) => ({ cur: L.rowStateOf(curR as unknown as Array<{ id: string; error?: unknown }>, id, screen), base: L.rowStateOf(baseR as unknown as Array<{ id: string; error?: unknown }>, id, screen) }) });
        if (r.unmeasurable.length) log(`  判定: ${r.line}${r.usable ? "（分母から外した・EXAM_VERDICT_UNMEASURABLE）" : "（使えるにしない）"}`);
        return r;
      } catch { return null; }
    })();
    // 2026-11-04 作業員2（基準を merge-base にした時に読み違えない）: 比べた「前」の main の commit を結果の行に出す
    const baseCommit = readJson<{ commit?: string } | null>(join(resultsDirOf(j.cwd), `${j.label}.baseline.json`), null)?.commit;
    const baseNote = (baseCommit ? `・基準 ${baseCommit.slice(0, 7)}` : "") + (guard.note ? `・${guard.note}` : "");
    // 2026-11-05 作業員8（試験の統括の結果の読み方・KB P0 2e164f41「限りなく竹内さんに近づける」）: 悪化なら、その問題の竹内さんの送信と答案の差（前→今の道）を添える
    const digNote = (() => {
      if (!sw || (!sw.sure.length && !sw.flake.length)) return "";
      try {
        const probs = readJson<Array<{ id: string; staffText?: string | null; staffAix?: string | null }>>(join(j.cwd, "scripts", "brain-exam", "problems.json"), []);
        const cur = readRows(rowsFile), base = blFinal ? readRows(join(resultsDirOf(j.cwd), `${blFinal}.jsonl`)) : [];
        const pathOf = (rows: RowLite[], id: string) => (rows.find((r) => r.id === id) as { path?: { code?: string } } | undefined)?.path?.code ?? null;
        const cmps: CmpLite[] = [...sw.sure.map((x) => ({ id: x.id, cmp: "worse" as const, sure: true })), ...sw.flake.map((x) => ({ id: x.id, cmp: "worse" as const, sure: false }))];
        const mats = cmps.map((c) => { const pr = probs.find((x) => x.id === c.id); return { id: c.id, staffText: pr?.staffText ?? null, staffAix: pr?.staffAix ?? null, brainPath: pathOf(cur, c.id), basePath: pathOf(base, c.id) }; });
        const r = readExamResult(cmps, mats);
        const i = r.line.indexOf("・掘りの材料");
        return i >= 0 ? r.line.slice(i) : "";
      } catch { return ""; }
    })();
    const verdictBase = (noCompare ? `比べられない（基準の回が無い・両方で解いた 0/${ids.length}問・既定 on の判断に使わない${blFinal ? `・基準 ${blFinal}` : ""}）` : sureN == null ? "結果を読めない" : sureN === 0 ? (um?.usable ? `確かな悪化0（${um.line}）` : cl ? (cl.usable ? `確かな悪化0（${cl.line}${cl.missNote ? `・${cl.missNote}` : ""}）` : `比べた問題が少ない（${cl.line}${cl.missNote ? `・${cl.missNote}` : ""}・悪化0とは言わない・既定 on の判断に使わない）`) : cmpN < ids.length ? `比べた問題が少ない（両方で解いた ${cmpN}/${ids.length}問・悪化0とは言わない・既定 on の判断に使わない）` : `確かな悪化0（比べた ${cmpN}/${ids.length}問）`) : `確かな悪化 ${sureN}${sw ? `（${sw.sure.map((x) => `${x.id} ${x.why}`).join("／")}）` : ""}`) + (cl && sureN && cl.missNote ? `・${cl.missNote}` : "") + flakeNote + materialNote + tag + reuse + baseNote + pinNote + (j.dig ? "・掘り（--dig: 回数は --repeat のまま・揺れの切り分けと確かめ直し無し＝既定 on の判断に使わない）" : "");
    // 2026-11-06 作業員8（竹内さんの決定「試験から改善の仕方も強化・統括同士連携」・外れの自動の切り分け）: 外れた問題ごとに、どの段で道が変わったか（ブレインの生の答え→2段→場面の網→決まった書き換え→書き手→最終チェック）を記録から出す。
    //   悪化の問題は verdict に、外れの問題は全部 result の missStages に残す（持ち主の統括は連携の表・仮の表で引く）。LLM なし。止める: EXAM_MISS_STAGE=off
    const missStages = (() => {
      if ((process.env.EXAM_MISS_STAGE ?? "").trim().toLowerCase() === "off") return [] as Array<ReturnType<typeof summarizeMisses> & { owner: string | null }>;
      try {
        // 回ごとの記録の印（係の出力の {"tag":"brain:answerable-direct"…}・[mgmt-*]）を、同じテスト用の会話の次の結果の行に付ける
        const names = new Map(NO_LINE_TEST_CONVERSATIONS.map((c) => [c.id, c.name]));
        const tags = parseLogTags(existsSync(outFile) ? readFileSync(outFile, "utf8") : "", (id) => names.get(id) ?? null, { label: j.label }); // 11/13 作業員7b: EXAM_MISS_STAGE_V2=on の時だけ label の回に絞る
        const cur = (readRows(rowsFile) as unknown as MissRowLite[]).map((r) => ({ ...r, logTags: tags.get(`${r.id}#${r.rep}`) ?? null }));
        return ids.map((id) => summarizeMisses(cur.filter((r) => r.id === id))).filter((x): x is NonNullable<typeof x> => !!x).map((x) => ({ ...x, owner: ownerOf(x.markers)?.id ?? null }));
      } catch { return []; }
    })();
    const worseIds = new Set([...(sw?.sure ?? []), ...(sw?.flake ?? [])].map((x) => x.id));
    const stageNote = missStages.filter((m) => m && worseIds.has(m.id)).map((m) => `${m!.line}${m!.owner ? `・持ち主 ${m!.owner}` : ""}`).join("／");
    // 2026-11-06 作業員4の相談（tk1106: 最終の道 9/9・本質 3/9＝決まった計算が判断を肩代わりしても見えない）: 本質の道（決まった計算の前のブレインの最初の答え）の当たりを毎回出す。問題×回で数える（brain-exam の「3段: 本質の道」と同じ数え方）
    const essence = (() => { try { const want = new Set(ids); const cnt = (rows: RowLite[]) => { const e = (rows as unknown as Array<{ id: string; essence?: { ok?: boolean } | null }>).filter((r) => want.has(r.id) && r.essence); return { ok: e.filter((r) => r.essence!.ok).length, n: e.length }; }; return { base: blFinal ? cnt(readRows(join(resultsDirOf(j.cwd), `${blFinal}.jsonl`))) : null, cur: cnt(readRows(rowsFile)) }; } catch { return null; } })();
    const essNote = essence && essence.cur.n ? `・本質 ${essence.base?.n ? `前${essence.base.ok}/${essence.base.n} → ` : ""}今${essence.cur.ok}/${essence.cur.n}` : "";
    // 2026-11-07 統括役（proc-line-dig3-1107: 守りの q092 が 2段:check（道は正解）→ 返信（道が外れた）でも合格が ✕→✕ で同じ＝「確かな悪化0」）:
    //   道（最終の道）と本質の悪化を問題ごとに出し、道の悪化があれば「確かな悪化0」とは言わない（既定 on の判断にこの欄も使う）。止める: EXAM_PATH_WORSE=off
    const pw = (() => {
      if ((process.env.EXAM_PATH_WORSE ?? "").trim().toLowerCase() === "off" || !blFinal) return { path: [] as ReturnType<typeof pathRegressions>, ess: [] as ReturnType<typeof pathRegressions> };
      try {
        const cur = readRows(rowsFile) as unknown as PathRowLite[], base = readRows(join(resultsDirOf(j.cwd), `${blFinal}.jsonl`)) as unknown as PathRowLite[];
        // 12/09 EXAM_SAME_INPUT_IS_WOBBLE: 入力同じの問題の道・本質の違いも悪化に数えない（下の wobbleNote に出す）
        return { path: pathRegressions(cur, base, ids, "path").filter((x) => !sameIn.ids.has(x.id)), ess: pathRegressions(cur, base, ids, "essence").filter((x) => !sameIn.ids.has(x.id)), pathW: pathRegressions(cur, base, ids, "path").filter((x) => sameIn.ids.has(x.id)), essW: pathRegressions(cur, base, ids, "essence").filter((x) => sameIn.ids.has(x.id)) };
      } catch { return { path: [] as ReturnType<typeof pathRegressions>, ess: [] as ReturnType<typeof pathRegressions> }; }
    })();
    const pwLine = (xs: ReturnType<typeof pathRegressions>) => xs.map((x) => `${x.id} ${x.from}→${x.to}（${x.why}）`).join("／");
    // 2026-11-13 作業員7b（竹内さん 11/13「返信と AIX の組み合わせも」）: 送る物の並び（札「並び:XX」か staffText の実送信）の悪化を問題ごとに出す（EXAM_SEQ_SCORE=on の時だけ・既定 off）
    const seqWorse = (() => {
      if (!examSeqScoreOn() || !blFinal) return [] as ReturnType<typeof seqRegressions>;
      try {
        const spec = readJson<Array<{ id: string; tags?: string[]; staffText?: string | null }>>(join(j.cwd, "scripts/brain-exam/spec.json"), []);
        const byId = new Map(spec.map((x) => [x.id, x]));
        const cur = readRows(rowsFile) as unknown as Parameters<typeof seqRegressions>[0], base = readRows(join(resultsDirOf(j.cwd), `${blFinal}.jsonl`)) as unknown as Parameters<typeof seqRegressions>[1];
        return seqRegressions(cur, base, ids, (id) => { const p = byId.get(id); return p ? wantSeqOfProblem(p)?.seq ?? null : null; });
      } catch { return [] as ReturnType<typeof seqRegressions>; }
    })();
    const seqNote = seqWorse.length ? `・並びの悪化 ${seqWorse.length}（${seqWorse.map((x) => `${x.id} ${x.from}→${x.to}（正解 ${x.want}・${x.why}）`).join("／")}）` : "";
    const pathNote = (pw.path.length ? `・道の悪化 ${pw.path.length}（${pwLine(pw.path)}・既定 on の判断に使わない）` : "") + (pw.ess.length ? `・本質の悪化 ${pw.ess.length}（${pwLine(pw.ess)}）` : "");
    const verdictHead = pw.path.length ? verdictBase.replace(/^確かな悪化0（/, "合格の確かな悪化0・道の悪化あり（") : verdictBase;
    const wobbleIds = [...new Set([...(wobbleSure?.wobble ?? []), ...(wobbleFlake?.wobble ?? []), ...((pw as { pathW?: Array<{ id: string }> }).pathW ?? []), ...((pw as { essW?: Array<{ id: string }> }).essW ?? [])].map((x) => x.id))];
    const reachedIds = (sameIn as { reached?: string[] | null }).reached ?? null;
    const wobbleNote = wobbleIds.length ? `・揺れ（入力同じ）${wobbleIds.length}（${wobbleIds.join(",")}・スイッチの出力の印が一度も立たず材料の差も無い＝悪化に数えない・守りなら揺れ）` : "";
    // 12/09 統括役: 効いた問題 0 の回は先頭から「判断に使わない」（「確かな悪化0」から始めると上げてよいと読み違える）。悪化の数えは後ろに残す
    const noEffectHead = sameIn.si && reachedIds && reachedIds.length === 0 && ids.length ? sameIn.si.noEffectHead(ids.length, verdictHead) : verdictHead;
    const verdict0 = noEffectHead + pathNote + wobbleNote + seqNote + essNote + digNote + (stageNote ? `・切り分け: ${stageNote}` : "");
    // 2026-11-10 作業員8c（KB 7b5ef932 ⑥決め直す・⑦振り返る）: 選んだ問題が何を見つけたか（外れ・合格／道／本質の悪化・揺れ）を result.reflection に、
    //   狙いが効かず（狙いの合格・本質が前と同じ）悪化0の時は同じ重点（スイッチ・狙いの場面）で足すとよい問題 1〜3問を result.replan に（流さない・積むのは依頼者）。
    //   週の集計は scripts/exam-reflection-weekly.ts。止める: EXAM_REFLECTION=off
    const rf = (() => {
      try {
        return reflectAndReplan({ label: j.label, owner: j.owner, switchName: j.switch, cwd: j.cwd, stage: j.stage, ids, guards: j.guards ?? [],
          cur: readRows(rowsFile) as unknown as ReflRow[], base: blFinal && !noCompare ? readRows(join(resultsDirOf(j.cwd), `${blFinal}.jsonl`)) as unknown as ReflRow[] : null,
          result: { reps: rp.reps, worseSure: sw?.sure ?? null, worseFlake: sw?.flake ?? null, pathWorse: pw.path, essenceWorse: pw.ess, ...(seqWorse.length ? { seqWorse } : {}), missStages },
          worseN: sureN, resDir: RES, dig: !!j.dig, stableOf: (xs) => jobRepsPlan({ ...j, guards: [] }, xs).stable ?? [] });
      } catch (e) { log(`  振り返り: ${String(e instanceof Error ? e.message : e).slice(0, 120)}`); return null; }
    })();
    const verdict = verdict0 + (rf ? reflectionLine(rf.reflection) + replanLine(rf.replan) : "");
    if (rf?.replan?.cmd) log(`  決め直しの案（流さない・積むなら）: ${rf.replan.cmd}`);
    // 2026-11-06 統括役（作業員8）: 外れの切り分けを弱い所の台帳（brain_weaknesses）へ。key＝段＋印の頭・同じ key の行があれば evidence に足す（upsertWeaknessHits）・持ち主・試験の名前・問題・回を evidence に・1回の試験で5行まで。
    //   台帳は RLS（ポリシーなし）＝サーバーの鍵が無い手元では書けない → 足す物を results/weakness-pending.jsonl に残し、鍵のある所で brain-weaknesses.ts --collect-miss-stages が足す（同じ回は二重に足さない）。止める: EXAM_MISS_WEAKNESS=off
    if ((process.env.EXAM_MISS_WEAKNESS ?? "").trim().toLowerCase() !== "off" && missStages.length) {
      try {
        // ブレインの段の key は「本質の道→正解の道」（正解は問題の accept の1つ目）
        const probAccept = (() => { try { return new Map(readJson<Array<{ id: string; accept?: string[] }>>(join(j.cwd, "scripts", "brain-exam", "problems.json"), []).map((p) => [p.id, p.accept?.[0] ?? null])); } catch { return new Map<string, string | null>(); } })();
        // 2026-11-15 作業員I: 外れの番ごとに材料の欄の穴（台帳の写しの不足・答えの出所なし・最初に入力が違った呼び出し）を札で付ける（exam-material-gaps・止める EXAM_MISS_GAPS=off）
        const gapsOf = (() => {
          if ((process.env.EXAM_MISS_GAPS ?? "").trim().toLowerCase() === "off") return undefined;
          const probs = new Map(readJson<Array<GapProblem>>(join(j.cwd, "scripts", "brain-exam", "problems.json"), []).map((p) => [p.id, p]));
          const rowsAll = readRows(rowsFile) as unknown as GapRow[];
          return (id: string) => materialGapsOf(rowsAll.filter((r) => r.id === id), probs.get(id));
        })();
        const hits = weaknessHitsFromMisses(j.label, missStages, { max: 5, acceptOf: (id) => probAccept.get(id) ?? null, gapsOf });
        if (hits.length) {
          appendFileSync(join(RES, "weakness-pending.jsonl"), JSON.stringify({ label: j.label, at: at(), hits }) + "\n");
          refreshServiceKey("弱い所を台帳に入れる前"); // 2026-12-23 W2
          log(`  弱い所: ${process.env.SUPABASE_SERVICE_ROLE_KEY ? await recordExamWeaknesses(db() as never, j.label, hits) : `台帳の鍵が無い＝${hits.length}行を weakness-pending.jsonl に残した（${hits.map((h) => h.key).join("・")}）`}`);
        }
      } catch (e) { log(`  弱い所の台帳: ${String(e instanceof Error ? e.message : e).slice(0, 160)}`); }
    }
    finish(j, { label: j.label, owner: j.owner, switch: j.switch, only: j.only, repeat: j.repeat, reps: rp.reps, code, early, ...s, worseSure: sw?.sure ?? null, worseFlake: sw?.flake ?? null, materialDiff: sw?.material ?? null, missStages, essence, pathWorse: pw.path, essenceWorse: pw.ess, ...(wobbleIds.length ? { sameInputWobble: wobbleIds } : {}), ...(seqWorse.length ? { seqWorse } : {}), ...(um?.usable ? { unmeasurable: um.unmeasurable } : {}), guards: j.guards ?? [], reflection: rf?.reflection ?? null, replan: rf?.replan ?? null, verdict, at: at() },
      `| ${at().slice(0, 16)} | ${j.switch} | ${j.owner} | ${j.label} | ${verdict} | 合格 ${s.pass ?? "?"} | 良くなった ${s.better ?? "?"} | ${s.usd ?? "?"} |`,
      `試験 ${j.label}: ${verdict}・合格 ${s.pass ?? "?"}・良くなった ${s.better ?? "?"}・${s.usd ?? "?"}（${at().slice(5, 16).replace("T", " ")}Z）`);
    log(`  済み: ${j.label} → ${verdict}・合格 ${s.pass ?? "?"}・良くなった ${s.better ?? "?"}・費用 ${s.usd ?? "?"}`);
  } finally { clearInterval(watch); }
}

// 直に流された時だけ動く（テストが関所の関数だけ読む時は動かない）
if (/exam-conductor.ts$/.test(process.argv[1] ?? "")) (async () => {
  if (flag("add")) {
    try { await addJob(); } catch (e) {
      // 2026-12-05 作業員D（積む前の関所・⑤）: 断った理由と浮いた見込みの費用を控える（<exam-cache>/exam-refusals.jsonl・晩の終わりに1行で数える）
      const why = e instanceof Error ? e.message : String(e);
      if (/積まない/.test(why)) {
        try {
          const ag = await import("./lib/exam-add-gates");
          const n = arg("only").split(",").filter(Boolean).length, rep = Math.max(1, Number(arg("repeat", "2")) || 2);
          const usd = n ? Number((n * rep * 2 * (arg("stage") === "draft" ? DRAFT_USD_PER_REP : BRAIN_USD_PER_REP)).toFixed(3)) : null; // 前と今の2回分の見込み
          appendFileSync(join(examCacheRoot(), "exam-refusals.jsonl"), JSON.stringify({ at: new Date().toISOString(), label: arg("label"), kind: ag.refusalKindOf(why), why: why.slice(0, 300), usd }) + "\n");
        } catch { /* 控えられなくても断る */ }
      }
      throw e;
    }
    return;
  }
  // 2026-12-05 作業員D: この晩に断った依頼と浮いた見込みの費用の1行
  if (flag("refusals")) {
    const ag = await import("./lib/exam-add-gates");
    const f = join(examCacheRoot(), "exam-refusals.jsonl");
    const rows = existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
    console.log(ag.refusalLine(rows, Date.now()));
    return;
  }
  if (arg("bisect")) { bisectJob(arg("bisect")); return; }
  // 11/03 指揮役: 知らせの未配達の見張り。流す役は notify.jsonl に書くだけ（SendMessage を持たない）＝届けた人が --delivered で印を付ける。
  //   未配達＝results/notify.jsonl の行のうち、id（`${at}|${label}`）が results/delivered.jsonl に無い物。作業員1の再開時と指揮役の見回りで全部届ける
  if (flag("undelivered") || arg("delivered")) {
    const nf = join(RES, "notify.jsonl"), df = join(RES, "delivered.jsonl");
    const done = new Set(existsSync(df) ? readFileSync(df, "utf8").split("\n").filter(Boolean).map((l) => { try { return String((JSON.parse(l) as { id: string }).id); } catch { return ""; } }) : []);
    if (arg("delivered")) { for (const id of arg("delivered").split(",").filter(Boolean)) appendFileSync(df, JSON.stringify({ id, by: arg("by", "?"), at: new Date().toISOString() }) + "\n"); console.log("印を付けた"); return; }
    const rows = existsSync(nf) ? readFileSync(nf, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l) as { at: string; to: string; owner: string; label: string; msg: string }; } catch { return null; } }).filter((x): x is { at: string; to: string; owner: string; label: string; msg: string } => !!x) : [];
    for (const r of rows.filter((x) => !done.has(`${x.at}|${x.label}`))) console.log(JSON.stringify({ id: `${r.at}|${r.label}`, to: r.to, owner: r.owner, msg: r.msg }));
    return;
  }
  if (flag("watch-runners")) { const sent = watchRunners({ print: true }); console.log(sent.length ? `知らせた ${sent.length}件` : "知らせる物なし"); return; } // 2026-12-08 作業員C: 係の見張り（見回り・cron から）
  if (flag("list")) { for (const j of readJobs()) console.log(`- ${j.createdAt.slice(0, 16)} ${j.label}（${j.owner}・${j.switch}・${j.runner === "tsc-remote" ? "tsc-remote" : j.runner === "tsc" ? "tsc" : j.runner === "cmd" ? `${j.cmds?.length}本` : `${j.only || "rag"}・${j.repeat}回`}・試み ${j.tries}）`); return; }
  if (flag("run")) {
    // 流す役は PC で1つだけ（夜の予定のタスクと手で起こした物が重ならない）: run.lock に pid・生きていれば何もしない
    //   2026-11-04: --remote は tsc-remote だけを流す2つ目の流す役（鍵は run-remote.lock・試験が長く流れている間も型の確かめを待たせない）
    //   2026-12-08 作業員C（統括役・12/07 夜〜12/08 11:27 の16時間止まり）: 鍵に起動時刻と鼓動を入れ、pid が使い回されていたら死んだ扱いで取る（scripts/lib/runner-lock.ts）。
    //     --remote は --lane=1|2 で2本並べられる（鍵 run-remote-1.lock／run-remote-2.lock・同じ作業ツリーは同時に上げない）
    const REMOTE_ONLY = flag("remote");
    const RUN_LOCK = join(ROOT, rl.lockNameOf(REMOTE_ONLY, arg("lane") || undefined));
    const held = readJson<rl.RunnerLock | null>(RUN_LOCK, null);
    if (held?.pid && held.pid !== process.pid) {
      const st = rl.holderState(held, { nowMs: Date.now(), isAlive: rl.pidAlive, startOf: rl.processStartMs, staleMs: rl.staleMs() });
      if (!rl.mayTakeLock(st)) { log(`別の流す役が動いている（${rl.stateWhy(RUN_LOCK.split(/[\\/]/).pop()!, st, held, Date.now())}）→ 足した依頼はそちらが流す`); return; }
      log(`前の鍵を取り直す: ${rl.stateWhy(RUN_LOCK.split(/[\\/]/).pop()!, st, held, Date.now())}`);
    }
    // 12/08 より前の形の2つ目の係（run-remote.lock）が動いている間は、1本目のレーンを起こさない（同じ作業ツリーの印を持たない古い係と重ねない）
    if (REMOTE_ONLY && (arg("lane") || "1") === "1") {
      const legacy = readJson<rl.RunnerLock | null>(join(ROOT, "run-remote.lock"), null);
      if (legacy?.pid && legacy.pid !== process.pid && !rl.mayTakeLock(rl.holderState(legacy, { nowMs: Date.now(), isAlive: rl.pidAlive, startOf: rl.processStartMs, staleMs: rl.staleMs() }))) { log(`前の形の2つ目の係が動いている（run-remote.lock・pid ${legacy.pid}）→ それを止めてから --lane=1 を起こす`); return; }
    }
    ensureDirs();
    // 2026-12-24 作業員W2（台帳 #1631・12/23 23時台に手元の DB の要求 51,966本/時で本番の 5xx 122本）: 子の台本を db-throttle.cjs で包む（NODE_OPTIONS=--require）。
    //   数え: <exam-cache>/db-reads/<晩>.jsonl（毎朝の1枚と流れの点検の「夜の DB の読み」）。待ち: 晩の仕事の間（下の paceNightDb）と brain-exam の回の頭だけ（既定 6／秒・EXAM_DB_RPS）。
    //   係そのものは包まない（何日も動く係の数えを1つの晩に混ぜない）。止める: EXAM_DB_THROTTLE=off（係の起動し直しで効く）
    {
      const pre = preloadEnvOf(process.env, join(process.cwd(), "scripts", "lib", "db-throttle.cjs"), join(examCacheRoot(), "db-reads"));
      Object.assign(process.env, pre);
      const c = dbRpsOf(process.env);
      log(pre.EXAM_DB_THROTTLE_AUTO ? `子の DB の読みを数える（${pre.EXAM_DB_THROTTLE_DIR}）・区切りの待ち ${c?.rps ? `手元の全部で ${c.rps}／秒（直近5分 ${Math.round(c.rps * 300)}本）` : "なし（EXAM_DB_RPS=0）"}${c?.reqRps ? `・1本ごと ${c.reqRps}／秒` : ""}` : `子の DB の読みを数えない（${String(process.env.EXAM_DB_THROTTLE ?? "").trim().toLowerCase() === "off" ? "EXAM_DB_THROTTLE=off" : "scripts/lib/db-throttle.cjs が無い"}）`);
    }
    RUN_LOCK_PATH = RUN_LOCK;
    try { cl.sweepClaimLocks(ROOT); } catch { /* 取りの鍵の古い物の片付け（7日より古い） */ }
    const startedAt = rl.selfStartedAtIso();
    writeFileSync(RUN_LOCK, JSON.stringify({ pid: process.pid, at: new Date().toISOString(), startedAt, beatAt: new Date().toISOString(), lane: REMOTE_ONLY ? (arg("lane") || "1") : "exam" }));
    setInterval(() => { beatLock(); }, 60_000).unref();
    setInterval(() => { watchRunners(); }, 5 * 60_000).unref();
    serviceKeyPresentOrNotify(startedAt); // 2026-12-23 W2: 鍵の無い係を黙って動かさない（無ければ知らせる・後から入れたら読み直す）
    process.on("exit", () => { try { if (readJson<{ pid?: number } | null>(RUN_LOCK, null)?.pid === process.pid) unlinkSync(RUN_LOCK); } catch { /* */ } });
    cfg();
    const tscAlerted = new Set<string>();
    let emptyNoted = false; let nightSkipNoted = "";
    // 2026-12-31 W2（#1918 ②）: 夜の基準を晩の残りが無くて積まなかった日と時刻・訳（数え直しは NB_FIT_RECHECK_MS ごと・同じ訳は1回だけ書く）
    let nbFitHeld: { day: string; at: number; why: string } | null = null;
    const NB_FIT_RECHECK_MS = 10 * 60_000;
    for (;;) {
      // 2026-12-27 統括役（#1888・流れの点検 exam_results_in_db の偽の赤）: 前の依頼の終わりの DB の書き込みを、この見回りの同期の長い仕事
      //   （晩の費用0の仕事・朝の回・朝の1枚）より前に待つ（最大60秒・scripts/lib/pending-writes.ts の注）
      { const s = await PENDING_DB.settle(); const l = settleLogLine(s); if (l) log(l); }
      serviceKeyPresentOrNotify(startedAt); // 2026-12-23 W2: 見回りごと（鍵がある時はファイルを読まない）
      // 2026-12-05 作業員D（積む前の関所・④ 固まりの見張り・EXAM_STALE_CLAIM_SWEEP=off で止める）: 取った印（.claimed）のまま上限時間の2倍（最低80分）を越えた
      //   試験の依頼は、この係が今流している物ではない（流すのは1本ずつ・ここは1本の合間）＝固まり。済みに移して枠と晩の上限の数えを空ける
      if (!REMOTE_ONLY) {
        try {
          const ag = await import("./lib/exam-add-gates");
          const files = readdirSync(ROOT).filter((f) => f.endsWith(".json.claimed")).map((f) => {
            const j = readJson<Partial<ExamJob> | null>(join(ROOT, f), null);
            return { file: join(ROOT, f), label: String(j?.label ?? f), runner: j?.runner ?? null, claimedAtMs: statSync(join(ROOT, f)).mtimeMs, maxMin: Number(j?.maxMin ?? process.env.EXAM_JOB_MAX_MIN ?? "40") };
          });
          for (const s of ag.staleClaimsOf(files, Date.now(), new Set<string>())) {
            const mins = Math.round((Date.now() - s.claimedAtMs) / 60_000);
            const verdict = `固まり: 取った印から ${mins}分（上限の2倍を越えた）→ 係が済みに移して枠を空けた・結果は無い（積み直すなら手で）`;
            writeFileSync(join(RES, `${s.label}.json`), JSON.stringify({ label: s.label, verdict, stale: true, at: new Date().toISOString() }, null, 1));
            moveJobToDone(s.file);
            log(`  ⏹ ${s.label}: ${verdict}`);
          }
        } catch (e) { log(`  固まりの見張り: 見られない（${String(e instanceof Error ? e.message : e).slice(0, 120)}）`); }
      }
      // 2026-12-01 作業員L（統括役の頼み・EXAM_NIGHT_PLAN=on の時だけ・既定 off）: その晩の積み計画（<exam-cache>/night-plan-<晩の日>.json）を 22:00 を過ぎたら自分で積む。
      //   積み方は手と同じ --add（上限・夜だけ・env の名前の点検はそのまま）。needsCommit が係の作業ツリーの HEAD に無い組は積まずに飛ばして記録（scripts/lib/night-plan.ts）
      if (!REMOTE_ONLY && (process.env.EXAM_NIGHT_PLAN ?? "").trim().toLowerCase() === "on") {
        try {
          const np = await import("./lib/night-plan");
          const day = np.nightDayOf(Date.now());
          const planF = day ? join(examCacheRoot(), np.nightPlanFileOf(day)) : "";
          if (day && existsSync(planF)) {
            const doneF = join(ROOT, np.nightPlanDoneFileOf(day));
            const done = readJson<Record<string, string>>(doneF, {});
            const queued = new Set<string>([...readJobs().map((x) => x.label), ...(() => { try { return readdirSync(RES).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")); } catch { return [] as string[]; } })()]);
            const hasCommit = (c: string) => spawnSync("git", ["merge-base", "--is-ancestor", c, "HEAD"], { cwd: process.cwd(), encoding: "utf8" }).status === 0;
            const pick = np.nightPlanPick(readJson<import("./lib/night-plan").NightPlan>(planF, { day: "", items: [] }), { day, done: new Set(Object.keys(done)), queued, hasCommit });
            for (const sk of pick.skip) { if (!done[sk.label]) { done[sk.label] = `飛ばした: ${sk.why}`; log(`積み計画（${day}）: ${sk.label} を飛ばした・${sk.why}`); } }
            for (const it of pick.add) {
              const r = spawnSyncBeat("npx", ["tsx", "--env-file=.env.local", "scripts/exam-conductor.ts", ...np.nightPlanAddArgs(it).map((x) => (/[\s"&|<>^]/.test(x) ? `"${x.replace(/"/g, '\\"')}"` : x))], { /* shell で渡す＝空白のある引数は包む */ cwd: process.cwd(), encoding: "utf8", shell: true, timeout: 5 * 60_000 });
              done[it.label] = r.status === 0 ? `積んだ ${new Date().toISOString()}` : `積めなかった（終わりの番号 ${r.status}）: ${String(r.stderr ?? "").trim().split(/\r?\n/).pop()?.slice(0, 160) ?? ""}`;
              log(`積み計画（${day}）: ${it.label} を${r.status === 0 ? "積んだ" : `積めなかった（${done[it.label]}）`}`);
            }
            if (pick.add.length || pick.skip.length) writeFileSync(doneF, JSON.stringify(done, null, 1));
          }
        } catch (e) { log(`積み計画を読めない: ${String(e instanceof Error ? e.message : e).slice(0, 160)}`); }
      }
      // 2026-11-15 作業員I: 本番のスイッチの組の控えを3時間ごとに読み直す（入れる設定の時だけ）
      if (prodEnvWanted({ env: process.env, config: readJson<{ prodEnv?: string; prodEnvFrom?: string }>(CONFIG, {}) }) || readJobs().some((x) => x.prodEnv)) await ensureProdEnv();
      // 2026-11-05 作業員4（竹内さん KB 95f492fc ⑤）: 危ない所の見張りの手元の分を夜1回（2つ目の流す役だけ・止める EXAM_HAZARD_AUDIT=off）。本番の分は Vercel の cron hazard-audit-db
      if (REMOTE_ONLY && (process.env.EXAM_HAZARD_AUDIT ?? "").trim().toLowerCase() !== "off") {
        mkdirSync(MARKS, { recursive: true });
        const lastFile = join(MARKS, "hazard-audit-last.json");
        const ha = hazardAuditDue(readJson<{ day?: string } | null>(lastFile, null)?.day ?? null);
        if (ha.due) {
          writeFileSync(lastFile, JSON.stringify({ day: ha.day, at: new Date().toISOString() }));
          const out = join(RES, `hazard-audit-${ha.day}.log`);
          log(`危ない所の見張り（手元の分）を回す → ${out}`);
          const code = await runNpx(process.cwd(), ["tsx", "--env-file=.env.local", "scripts/hazard-audit.ts", "--save"], {}, out).done;
          const head = (() => { try { return readFileSync(out, "utf8").split(/\r?\n/).find((l) => l.startsWith("危ない所の見張り")) ?? ""; } catch { return ""; } })();
          log(`  見張り 終わり（${code}）: ${head.slice(0, 300)}`);
        }
      }
      // 2026-11-05 作業員8（統括役の了承の 1「前の答えを本番の commit ごとに1回だけ作って使い回す（夜に1回）」）: 夜の基準を作る依頼を、JST 21時以降に1日1つ積む
      //   （2つ目の流す役だけ・積むだけで流すのは試験の列＝夜だけ・止める EXAM_NIGHT_BASE=off）。終わると brain-exam が nightly-base-<構成>.json を書く
      if (REMOTE_ONLY && (process.env.EXAM_NIGHT_BASE ?? "").trim().toLowerCase() !== "off") {
        mkdirSync(MARKS, { recursive: true });
        const nbFile = join(MARKS, "night-base-last.json");
        // 2026-11-07 統括役: 控えが一度書かれた後は、直近2日の昼の依頼で使った問題＋積まれている依頼の問題だけ作る（EXAM_NIGHT_BASE_NARROW=off で全問）
        // 2026-11-10 作業員8b（統括役の②）: 絞った問題が空（流れる依頼が無い）・控えの commit が今の main と同じで全部控えにある夜は積まない（nightBaseSkip・止める EXAM_NIGHT_BASE_SKIP=off）。
        //   印（night-base-last.json）は書かない＝後から依頼が積まれたら、その夜のうちに積む
        let nightSkip: ReturnType<typeof nightBaseSkip> = null;
        const nightOnly = (() => {
          if ((process.env.EXAM_NIGHT_BASE_NARROW ?? "").trim().toLowerCase() === "off") return [] as string[];
          try {
            const B = join(examCacheRoot(), "brain-exam-baseline");
            const nightFiles = readdirSync(B).filter((f) => /^nightly-base-.*\.json$/.test(f));
            const hasNightly = nightFiles.length > 0;
            const jobs: Array<{ label?: string; createdAt?: string; only?: string; cmds?: string[] }> = [];
            // 2026-11-10 作業員8（D1③）: 11/10 の夜の基準は直近2日の依頼（済みを含む）から 56問を作り、その夜の依頼が使ったのは 22問（39%）。
            //   昼に済んだ依頼の問題は昼の前の答えがもうある。列に積まれている（まだ流れていない）依頼の問題だけにする＝空なら積まず（no-jobs）、
            //   夜に依頼が積まれた時にその依頼の問題で積む（印は書かないので同じ夜のうちに積める）。止める: EXAM_NIGHT_BASE_QUEUED_ONLY=off
            const queuedOnly = (process.env.EXAM_NIGHT_BASE_QUEUED_ONLY ?? "").trim().toLowerCase() !== "off";
            for (const d of queuedOnly ? [ROOT] : [ROOT, DONE]) for (const f of readdirSync(d)) { if (!/\.json(\.claimed)?$/.test(f)) continue; const j = readJson<Record<string, unknown> | null>(join(d, f), null); if (j && isExamJobShape(j)) jobs.push(j as never); }
            // 2026-11-15 作業員I（統括役の穴1）: 前を作る分で流す前に止まった依頼（直近2日）の問題も夜の基準に入れる＝積み直した時に前の答えが夜の基準にある。止める EXAM_NIGHT_BASE_STOPPED=off
            const stopped = (process.env.EXAM_NIGHT_BASE_STOPPED ?? "").trim().toLowerCase() === "off" ? [] : stoppedForBaseIds(readdirSync(RES).filter((f) => f.endsWith(".json")).map((f) => readJson<{ label?: string; verdict?: string; at?: string; only?: string } | null>(join(RES, f), null) ?? {}), { nowMs: Date.now() });
            const ids = [...new Set([...nightBaseIds(jobs, { nowMs: Date.now(), hasNightly }), ...(hasNightly ? stopped : [])])].sort();
            if ((process.env.EXAM_NIGHT_BASE_SKIP ?? "").trim().toLowerCase() !== "off") {
              const rev = (r: string) => { try { return execFileSync("git", ["rev-parse", "--verify", `${r}^{commit}`], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return null; } };
              // brain-exam の resolveMainRef と同じ: origin/main が main に含まれれば main・でなければ origin/main
              const om = rev("origin/main"), lm = rev("main");
              const mainCommit = om && lm ? (spawnSync("git", ["merge-base", "--is-ancestor", "origin/main", "main"], { stdio: "ignore" }).status === 0 ? lm : om) : (lm ?? om);
              nightSkip = nightBaseSkip({ hasNightly, ids, mainCommit, nightlies: nightFiles.map((f) => readJson<{ commit?: string; problems?: string[] } | null>(join(B, f), null) ?? {}) });
            }
            return ids;
          } catch { return [] as string[]; }
        })();
        const nb = nightSkip ? { due: false, day: "", job: null } : nightBaseJobDue(readJson<{ day?: string } | null>(nbFile, null)?.day ?? null, new Date(), { cwd: process.cwd(), only: nightOnly });
        if (nightSkip) { const k = `${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10)}:${nightSkip}`; if (nightSkipNoted !== k) { nightSkipNoted = k; log(`夜の基準は積まない（${nightSkip === "no-jobs" ? "流れる依頼が無い" : "控えの commit が今の main と同じで問題が全部ある"}・EXAM_NIGHT_BASE_SKIP=off で今まで通り）`); } }
        // 印が無くても、その日の依頼が列・済み・結果にあれば積まない（印を移した日の二重を防ぐ）
        const names = (d: string) => { try { return readdirSync(d); } catch { return [] as string[]; } };
        const nbAlready = !!(nb.due && nb.job) && nightBaseAlready(nb.day, [...names(ROOT), ...names(DONE), ...names(RES), ...names(join(ROOT, "withdrawn"))]);
        // 2026-12-31 作業員W2（台帳 #1918 ②・統括役 12/31 03:42）: 札を取る前に、--add の cmd の関所と同じ数え（表の取り分を先に引いた上限）で晩の残りに収める。
        //   入らなければ上限を縮めて積む・縮めても小さすぎれば積まない（印も札も書かない＝依頼が済んで残りが空けば、その晩のうちに積む・数え直しは10分ごと）
        let nbFit: { go: boolean; job: Record<string, unknown>; why: string } | null = null;
        let nbFitWait = false;
        if (nb.due && nb.job && !nbAlready) {
          if (nbFitHeld && nbFitHeld.day === nb.day && Date.now() - nbFitHeld.at < NB_FIT_RECHECK_MS) nbFitWait = true;
          else {
            nbFit = await nightBaseFitOf(nb.job);
            if (!nbFit.go) {
              if (!nbFitHeld || nbFitHeld.day !== nb.day || nbFitHeld.why !== nbFit.why) log(`夜の基準は積まない: ${nbFit.why}（印も札も書かない＝残りが空けばこの晩のうちに積む・止める EXAM_NIGHT_CAP_CMD=off）`);
              nbFitHeld = { day: nb.day, at: Date.now(), why: nbFit.why }; nbFitWait = true;
            } else nbFitHeld = null;
          }
        }
        if (nb.due && nb.job && nbAlready) {
          writeFileSync(nbFile, JSON.stringify({ day: nb.day, at: new Date().toISOString(), note: "already" }));
        } else if (nb.due && nb.job && !nbFitWait && await (async () => {
          // 2026-12-12 晩 作業員R4（統括役 (E) 優先2）: 係が2つ同じ秒に積んでいた（12/09・12/11・12/12 に2本ずつ・2回流れた晩あり）。その日の札を wx で取る。
          //   2026-12-27 夜 統括役（#1951）: 既定を on（札が取れない係は積まない）にした・=warn で記録だけ（今まで通り積む）・=off で札を見ない。scripts/lib/exam-night-base-claim.ts
          try {
            const C = await import("./lib/exam-night-base-claim");
            const mode = C.nightBaseClaimMode(process.env);
            if (mode === "off") return true;
            const claimed = C.claimNightBase(join(ROOT, "claim-locks"), nb.day, `pid ${process.pid}`);
            if (!claimed) {
              const go = C.nightBaseShouldEnqueue(mode, claimed);
              log(`  ⚠ 夜の基準の札はもう取られている（${nb.day}・別の係が積んだ）: ${go ? "記録だけ・今まで通り積む（EXAM_NIGHT_BASE_CLAIM=warn／off）" : "積まない（札は1晩1本・#1951）"}`);
              try { appendFileSync(join(examCacheRoot(), "night-base-claim.jsonl"), JSON.stringify({ at: new Date().toISOString(), day: nb.day, pid: process.pid, mode, enqueued: go }) + "\n"); } catch { /* 記録できなくても止めない */ }
              if (!go) writeFileSync(nbFile, JSON.stringify({ day: nb.day, at: new Date().toISOString(), note: "claimed-by-other" }));
              return go;
            }
            return true;
          } catch { return true; }
        })()) {
          writeFileSync(nbFile, JSON.stringify({ day: nb.day, at: new Date().toISOString() }));
          // 2026-12-31 W2（#1918 ②）: 晩の残りに合わせた依頼（上限を縮めた時はその額＝数える額と止める額が同じ1つ）
          let nbJobOut: Record<string, unknown> = nbFit?.job ?? nb.job;
          try { const C = await import("./lib/exam-night-base-claim"); if (C.nightBaseFirstOn(process.env)) { nbJobOut = C.nightBasePriority(nbJobOut, true); log("  夜の基準を先に流す（priority 0・EXAM_NIGHT_BASE_FIRST=on）"); } } catch { /* 読めなければ今のまま */ }
          writeFileSync(join(ROOT, `${String(nb.job.createdAt).replace(/[:.]/g, "-")}-${nb.job.label}.json`), JSON.stringify(nbJobOut, null, 1));
          log(`夜の基準の依頼を積んだ: ${nb.job.label}（夜だけ流す）${nbFit?.why ? `・${nbFit.why}` : ""}`);
          // 2026-12-10 作業員F（竹内さん 12/10「オープンAIのAPI月５００ドル」・統括役の決め (c)）: 同じ問題をブレインだけ OpenAI で1回流す2つ目の目（基準の控えは書かない・止める EXAM_NIGHT_OPENAI_EYE=off）
          try {
            const { nightOpenaiEyeJob } = await import("./lib/exam-night-openai-eye");
            const oa = nightOpenaiEyeJob(nb.job, nb.day, nightOnly, process.env);
            // 2026-12-28 統括役（#1953・d2c52b34）: 試験の OpenAI の晩の上限に収まる時だけ積む（自動で積む物＝越えて積まない）
            const fit = oa.job ? openaiAddGateOf(oa.job as unknown as ExamJob) : null;
            if (oa.job && fit && !fit.go) log(`夜の2つ目の目（OpenAI）は積まない: ${fit.why}`);
            else if (oa.job) { writeFileSync(join(ROOT, `${String(nb.job.createdAt).replace(/[:.]/g, "-")}-${String(oa.job.label)}.json`), JSON.stringify(oa.job, null, 1)); log(`夜の2つ目の目（OpenAI）を積んだ: ${String(oa.job.label)}（${oa.why}・上限 ${Number(oa.job.capUsd ?? 0).toFixed(2)}${fit ? `・${fit.why}` : ""}）`); }
            else log(`夜の2つ目の目（OpenAI）は積まない: ${oa.why}`);
          } catch (e) { log(`夜の2つ目の目（OpenAI）を飛ばした: ${e instanceof Error ? e.message : e}`); }
        }
        // 2026-12-02 作業員D（EXAM_NIGHT_BASE_FOLLOW=on の時だけ・既定 off）: まだ流れていない今夜の夜の基準に、後から積まれた依頼の問題を足し、依頼より先に流す（exam-base-pin.followNightBase）
        if (nightBaseFollowOn() && nightOnly.length) {
          try {
            const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
            const f = readdirSync(ROOT).find((x) => x.endsWith(`-night-base-${day}.json`));
            if (f) {
              const job = readJson<Record<string, unknown> | null>(join(ROOT, f), null);
              const reps = readdirSync(ROOT).filter((x) => x.endsWith(".json") && !x.includes("night-base")).map((x) => Number(readJson<{ repeat?: number } | null>(join(ROOT, x), null)?.repeat ?? 1));
              const fl = job ? followNightBase(job as { cmds?: string[]; priority?: number }, nightOnly, reps) : null;
              if (job && fl) { writeFileSync(join(ROOT, f), JSON.stringify({ ...job, cmds: fl.cmds, priority: fl.priority }, null, 1)); log(`夜の基準の追い: ${fl.added.length}問を足した・先に流す（priority ${fl.priority}）`); }
            }
          } catch (e) { log(`夜の基準の追いを飛ばした: ${e instanceof Error ? e.message : e}`); }
        }
      }
      // 2026-11-11 作業員8（統括役の頼み）: 作業員9 の毎晩の取りこぼしの網（owner-base-nightly・LLM なし・数十秒）を JST 1:30 以降に1日1回。失敗しても試験は止めない
      if (!REMOTE_ONLY) {
        const obFile = join(MARKS, "owner-base-last.json");
        const ob = ownerBaseDue(readJson<{ day?: string } | null>(obFile, null)?.day ?? null, Date.now(), process.env);
        if (ob.due) {
          mkdirSync(MARKS, { recursive: true });
          writeFileSync(obFile, JSON.stringify({ day: ob.day, at: new Date().toISOString() })); // 先に印＝失敗しても同じ日に繰り返さない
          const t0 = Date.now();
          const r = spawnSyncBeat("npx", ["tsx", "--env-file=.env.local", "scripts/owner-base-nightly.ts"], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: 10 * 60_000 });
          const tail = String(r.stdout ?? "").trim().split(/\r?\n/).filter(Boolean).pop() ?? "";
          log(`取りこぼしの網（owner-base-nightly）: ${r.status === 0 ? "済み" : `落ちた（終わりの番号 ${r.status}${r.error ? "・" + r.error.message : ""}）`}・${Math.round((Date.now() - t0) / 1000)}秒・${tail.slice(0, 160)}`);
        }
        // 2026-12-25 作業員W2（台帳 #1707・KB dcf0dfa4 ④）: 毎晩の本物の外れの表を係が自分で積む（晩の費用0の仕事より先＝22時に列に入れる・流すのは列の順）
        await realmissAutoHook();
        // 2026-12-30 作業員W2（台帳 #1721 (3)・統括役 12/30 15時台の決め）: 当てはめの輪も係が自分で積む（本物の外れの表の次・晩の費用0の仕事より先）
        await fitLoopAutoHook();
        // 2027-01-02 統括役（台帳 #2253・KB 180ef0ef）: 出口の計画＝今夜の main の組が終わった後、作ったまま off を効きそうな順に1本だけ on の組で積む（前の晩の残りの片付けも）
        await exitPlanHook();
        // 2026-11-25 作業員A（統括役の決め・新しい cron は足さない）: 晩の初めに1回、費用0の仕事（駅ごとの元の数・駅ごとの物差し・AIX の外れの数）を流す。
        //   順に流し、前が落ちても次は流す。失敗しても試験は止めない（scripts/lib/exam-night-jobs.ts・止める EXAM_NIGHT_ZERO_COST=off）
        const nzFile = join(MARKS, "night-zero-cost-last.json");
        const nz = nightZeroCostDue(readJson<{ key?: string } | null>(nzFile, null)?.key ?? null, Date.now(), process.env);
        // 2026-12-23 統括役（改善の流れの詰まり night_zero_cost_jobs・KB 9e0ef8e5）: 12/16 17:13 に .env.local が Vercel CLI で作り直されて DB の鍵が消え、
        //   12/16〜12/22 の晩は116本中73本が鍵で落ちたのに晩の印は付いた＝鍵を戻しても、その晩は流し直されなかった。
        //   子の台本は係の env を受け継ぐ（--env-file は env にある物を上書きしない）ので、係の env に鍵が無い晩は流さず印も付けない＝鍵が戻れば同じ晩に流す
        //   （serviceKeyPresentOrNotify が .env.local を読み直し、無ければ係ごとに1回知らせる）
        // 2026-12-24 作業員W1: 先に名前の関所（無ければ「鍵が無いので止めた」を1行・ops_anomalies へ・全部を「落ちた」にしない）
        const nzGate = !nz.due || jobEnvGate("晩の費用0の仕事", nz.key);
        const nzKeyOk = nzGate && (!nz.due || serviceKeyPresentOrNotify(null));
        if (nz.due && nzGate && !nzKeyOk && nightKeyWaitNoted !== nz.key) { nightKeyWaitNoted = nz.key; log(`  ⚠ 晩の費用0の仕事: DB の鍵が無いので流さずに待つ（${nz.key} の晩・.env.local に SUPABASE_SERVICE_ROLE_KEY を戻せば同じ晩のうちに流す）`); }
        // 2027-01-02 作業員W2（統括役 01/02 15時台の頼み）: 鎖の後ろの2段（RAG の効きの数・全部の試験）は試験の材料を作らない＝試験と並べて流す
        //   （scripts/lib/night-side-lane.ts・止める NIGHT_SIDE_LANE=off＝係の env か config.json の examEnv・起動し直さずに晩ごとに読む）。係に1つだけ作り、輪ごとに時計を見る
        //   （起動し直しの後も控え night-out/<晩>/side-lane.json から続ける）
        const sideLane = nightSideLaneOnce(() => ({ cacheRoot: examCacheRoot(), cwd: process.cwd(), env: { ...process.env, ...configExamEnv() }, pid: process.pid, log, now: () => Date.now(), freeMb: osFreeMb,
          pace: async (script: string) => { const w = await paceNightDb(script); return { waitedMs: w.waitedMs, why: paceWhyOf(w) }; },
          spawn: nodeSideSpawn, killTree, alive: pidAlive, saveOut: (dir: string, name: string, body: string) => { saveNightOut(dir, name, body); }, bodyOf: nightOutBodyOf,
          hold: (on: boolean, h: { pid: number; untilMs: number; why: string }) => { if (on) setSyncHold(process.cwd(), h); else clearSyncHold(process.cwd(), h.pid); } }));
        if (nz.due && nzKeyOk) {
          mkdirSync(MARKS, { recursive: true });
          // 2026-11-29 作業員L: 起動の失敗で鍵を戻した晩は、その回数（tries）を持ち越す（3回で止める）
          const nzPrev = readJson<{ released?: string; tries?: number } | null>(nzFile, null);
          const nzTries = nzPrev?.released === nz.key ? Number(nzPrev.tries ?? 0) : 0;
          writeFileSync(nzFile, JSON.stringify({ key: nz.key, at: new Date().toISOString(), ...(nzTries ? { tries: nzTries } : {}) })); // 先に印＝失敗しても同じ晩に繰り返さない
          // 2026-11-29 作業員L（統括役の見込みの確かめ）: 11/28 の晩は 22:02 に古い係が晩の鍵を使い、22:03 の係の起動し直しで2本目から全部
          //   「起動に失敗」（終わりの番号 3221225794＝0xC0000142・0秒）で落ちた＝新しい係はその晩を流さなかった。起動の失敗が3本以上なら晩の鍵を戻し、次の回で流し直す
          let spawnFails = 0;
          // 2026-12-02 作業員L 2代目（統括役の頼み・D の報告「手の段の台本12本は画面に出すだけで残らない」）: 各段の stdout・stderr を <exam-cache>/night-out/<晩の日>/<段>.txt に（長い物は先頭と末尾・7日で消す）
          const outDir = nightOutDirOf(examCacheRoot(), nz.key), outUsed = new Set<string>();
          { const gone = pruneNightOut(examCacheRoot(), nz.key); if (gone.length) log(`  晩の段の出力: 7日より古い ${gone.length}晩を消した`); }
          const nzEnv = { ...process.env, ...configExamEnv() };
          const nzSplit = splitNightSteps(nightZeroCostSteps(join(MARKS, `route-progress-60d-${nz.key}.json`)), nzEnv), nzT0 = Date.now();
          for (const st of nzSplit.chain) {
            { const w = await paceNightDb(st.args[0]); if (w.waitedMs) log(`  DB の読みの区切り待ち ${Math.round(w.waitedMs / 1000)}秒（${paceWhyOf(w)}）→ ${st.name}`); }
            const t0 = Date.now();
            // 2026-11-25 作業員A: shell: true は空白の入った引数（置き場の道筋「竹内 悠馬」）を2つに割る＝--json= の書き先が壊れて落ちた（11/25 22:03 の2つ）。空白のある引数は引用符で包む
            const r = spawnSyncBeat("npx", ["tsx", "--env-file=.env.local", ...st.args.map((x) => (/\s/.test(x) ? `"${x}"` : x))], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: st.timeoutMin * 60_000 });
            const tail = String(r.stdout ?? "").trim().split(/\r?\n/).filter(Boolean).pop() ?? "";
            saveNightOut(outDir, nightOutNameOf(st.args, outUsed), nightOutBodyOf({ name: st.name, args: st.args, status: r.status, sec: Math.round((Date.now() - t0) / 1000), stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? ""), at: new Date().toISOString() }));
            if (r.status === 3221225794) spawnFails++; // 0xC0000142＝子の起動に失敗（係の起動し直し・資源の不足）
            log(`晩の費用0の仕事・${st.name}: ${r.status === 0 ? "済み" : `落ちた（終わりの番号 ${r.status}${r.error ? "・" + r.error.message : ""}）`}・${Math.round((Date.now() - t0) / 1000)}秒・${tail.slice(0, 160)}`);
          }
          if (spawnFails >= 3) {
            const prevTries = Number((readJson<{ tries?: number; released?: string } | null>(nzFile, null) as { tries?: number } | null)?.tries ?? 0);
            const tries = prevTries + 1;
            if (tries < 3) { writeFileSync(nzFile, JSON.stringify({ key: null, released: nz.key, tries, at: new Date().toISOString(), why: `起動に失敗 ${spawnFails}本` })); log(`  晩の費用0の仕事: 起動に失敗 ${spawnFails}本＝晩の鍵 ${nz.key} を戻した（次の回で流し直す・${tries}回目）`); }
            else log(`  ⚠ 晩の費用0の仕事: 起動に失敗 ${spawnFails}本が ${tries} 回続いた＝この晩は流さない（統括役へ）`);
          }
          // 2027-01-02 作業員W2: 鎖の同期の部分（試験を待たせる部分）の分を毎晩1行（流れの点検 night_chain_minutes・線 150分）→ 並べる段を始める
          //   （起動の失敗で晩の鍵を戻した回は始めない＝流し直しの回の後で始める）
          appendChainTimes(MARKS, chainTimesRowOf({ key: nz.key, startMs: nzT0, endMs: Date.now(), steps: nzSplit.chain.length, side: nzSplit.side.map((x) => x.name), on: nightSideOn(nzEnv) }));
          if (readJson<{ key?: string | null } | null>(nzFile, null)?.key === nz.key) await sideLane.begin(nz.key, nzSplit.side, outUsed, nzSplit.missing);
        }
        void sideLane.tick();
        // 2026-11-21 作業員N（統括役の確かめ: quality_daily に growth:*・core:*・found:* が1行も無かった＝毎朝の1枚を流す所が無かった）:
        //   self-improve --write（全部・LLM なし）を JST 6:30〜8:59 に1日1回（流せなかった日は 22時以降）。失敗しても試験は止めない
        const siFile = join(MARKS, "self-improve-last.json");
        // 2026-12-24 作業員W1（統括役の頼み・KB 9e0ef8e5）: 「この日は済み」は成功（exit 0）の後だけ・落ちた日は同じ日の窓でもう1回だけ（selfImproveRunDue の注）
        const si = selfImproveRunDue(readJson<SelfImproveMark | null>(siFile, null), Date.now(), process.env);
        // 2026-12-02 作業員L 2代目（統括役の決め）: on にならなかったスイッチの細分化を、晩の組が全部終わった後（列が空・7時台・self-improve の直前）にもう1回（晩の始めの回は前の晩の分）
        { const nmFile = join(MARKS, "not-on-morning-last.json");
          const qEmpty = !readJobs().some((x) => x.runner !== "tsc-remote" && x.runner !== "tsc" && !(x.runner === "cmd" && x.readOnly));
          const nm = notOnMorningDue(readJson<{ key?: string; complete?: boolean } | null>(nmFile, null), Date.now(), { queueEmpty: qEmpty, selfImproveDue: si.due }, process.env);
          if (nm.due) {
            mkdirSync(MARKS, { recursive: true }); writeFileSync(nmFile, JSON.stringify({ key: nm.key, complete: qEmpty, at: new Date().toISOString() }));
            const r = spawnSyncBeat("npx", ["tsx", "--env-file=.env.local", "scripts/audit-not-on-subdivide.ts", `--night=${nm.key}`, "--db", "--write"], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: 5 * 60_000 });
            log(`on にならなかったスイッチの細分化（朝の回・晩 ${nm.key}・列が${qEmpty ? "空" : "まだ残る"}）: ${r.status === 0 ? "済み" : `落ちた（終わりの番号 ${r.status}）`}`);
          } }
        // 2026-12-24 作業員W2（台帳 #1599 ②・統括役 12/24 20時「結果を次の晩 22:05 でなく、回が終わった朝に読む」）: 前の晩の結果の読み（自動で on の候補・--apply）を、
        //   晩の組が全部終わった朝（4〜8時台・列が空・7時台・self-improve の直前のどれか）にも1回流す＝結果から段上げの判断まで 14〜21時間 → 同じ朝（self-improve の前＝朝の1枚に載る）。
        //   晩の初めの回（22:05・--hours=24）は今まで通り（同じ組をもう一度読むが、表に行がある名は書かない＝二重に上げない）。止める EXAM_NIGHT_RESULTS_MORNING=off
        { const nrFile = join(MARKS, "night-results-morning-last.json");
          const qEmptyNr = !readJobs().some((x) => x.runner !== "tsc-remote" && x.runner !== "tsc" && !(x.runner === "cmd" && x.readOnly));
          const nr = nightResultsMorningDue(readJson<{ key?: string; complete?: boolean } | null>(nrFile, null), Date.now(), { queueEmpty: qEmptyNr, selfImproveDue: si.due }, process.env);
          if (nr.due && jobEnvGate("前の晩の結果の読み（朝の回）", nr.key) && serviceKeyPresentOrNotify(null)) {
            mkdirSync(MARKS, { recursive: true }); writeFileSync(nrFile, JSON.stringify({ key: nr.key, complete: nr.complete, at: new Date().toISOString() }));
            const nrArgs = nightResultsMorningArgs(join(MARKS, `route-progress-60d-${nr.key}-night-results-morning.json`));
            const t0 = Date.now();
            const r = spawnSyncBeat("npx", ["tsx", "--env-file=.env.local", ...nrArgs.map((x) => (/\s/.test(x) ? `"${x}"` : x))], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: 10 * 60_000 });
            saveNightOut(nightOutDirOf(examCacheRoot(), nr.key), "audit-night-results-morning", nightOutBodyOf({ name: "前の晩の結果の読み（朝の回・#1599）", args: nrArgs, status: r.status, sec: Math.round((Date.now() - t0) / 1000), stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? ""), at: new Date().toISOString() }));
            const ups = String(r.stdout ?? "").split(/\r?\n/).filter((l) => /で on にした$/.test(l.trim())).length;
            log(`前の晩の結果の読み（朝の回・晩 ${nr.key}・列が${qEmptyNr ? "空" : nr.complete ? "残るが8時を過ぎた＝この晩の結果はそろった" : "まだ残る"}）: ${r.status === 0 ? "済み" : `落ちた（終わりの番号 ${r.status}${r.error ? "・" + r.error.message : ""}）`}・段上げ ${ups}・${Math.round((Date.now() - t0) / 1000)}秒`);
            // 2026-12-26 作業員W1（台帳 #1786・統括役 12/26「exam-conductor の朝の鎖（nightResultsMorningArgs の並び）に同じ1行を足すのも OK（LLM 0・約3秒・合流の時に私が見ます）」）:
            //   連携の4つ（晩の初めと同じ1行 EXAM_PART_REACH_STEP）を朝の回にも流す＝その晩の実際の外れの対を同じ朝に数える（晩の初めだけだと朝の報告が1晩遅れる）。
            //   出力は night-out/<晩>/<台本>-morning.txt（晩の初めの出力を上書きしない）。落ちても次へ進む
            for (const st of nightResultsMorningSteps()) {
              const t1 = Date.now();
              // 2026-12-31 作業員W2（#1961）: 段が env を持つ時だけ子の env に足す（BACKDATA_FILL_MORNING_STEP の BACKDATA_SUBSTATE_KEEP=on・持たない段は今まで通り係の env のまま）。
              //   .env.local（--env-file）は前からある env を上書きしない＝段の env が勝つ
              const r2 = spawnSyncBeat("npx", ["tsx", "--env-file=.env.local", ...st.args.map((x) => (/\s/.test(x) ? `"${x}"` : x))], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: st.timeoutMin * 60_000, ...(st.env ? { env: { ...process.env, ...st.env } } : {}) });
              saveNightOut(nightOutDirOf(examCacheRoot(), nr.key), `${nightOutNameOf(st.args, new Set())}-morning`, nightOutBodyOf({ name: `${st.name}（朝の回）`, args: st.args, status: r2.status, sec: Math.round((Date.now() - t1) / 1000), stdout: String(r2.stdout ?? ""), stderr: String(r2.stderr ?? ""), at: new Date().toISOString() }));
              const last2 = String(r2.stdout ?? "").trim().split(/\r?\n/).pop() ?? "";
              log(`${st.name}（朝の回・晩 ${nr.key}）: ${r2.status === 0 ? "済み" : `落ちた（終わりの番号 ${r2.status}${r2.error ? "・" + r2.error.message : ""}）`}・${Math.round((Date.now() - t1) / 1000)}秒${last2 ? `・${last2.slice(0, 160)}` : ""}`);
            }
          } }
        if (si.due && jobEnvGate("毎朝の1枚（self-improve --write）", si.day)) {
          mkdirSync(MARKS, { recursive: true });
          // 流す前は「流している途中・n回目」の印（係が途中で落ちても1回と数える）。「済み」は流した後に exit 0 の時だけ
          const siTry = selfImproveTryMark(si.day, si.tryNo, Date.now());
          writeFileSync(siFile, JSON.stringify(siTry));
          // 2026-11-23 作業員N2（統括役の確かめ）: 毎朝の1枚も試験の依頼と同じく、流す前に係の作業ツリーを origin/main に合わせる（今までは試験の依頼の前だけ＝
          //   夜の SumoraExamNight の checkout の後に main へ入った台本は、次の夜まで毎朝の1枚に届かなかった）。合わせられなくても毎朝の1枚は今のまま流す（止めない）
          // 2027-01-01 作業員W2（台帳 #2196・統括役 01/01 5時台「穴ア」）: 並びに対の後ろが待っていて相手の版が今の HEAD と同じなら早送りしない
          //   （rt-main の後・rt-on の前に毎朝の1枚が入ると、対の守りを見ずに早送りしていた＝依頼の前の decidePairPin と同じ判定を queuePairPin で使う・止める EXAM_PAIR_PIN=off）
          { const qp = queuePairPinNow(); if (qp.line) log(`  毎朝の1枚の前: ${qp.line}`); const sy = syncExamWorktree(process.cwd(), process.env, false, qp.pin); if (sy.line) log(`  毎朝の1枚の前: ${sy.line}`); }
          const t0 = Date.now();
          // 2026-12-28 統括役（台帳 #1985・竹内さん「時間切れならじかんぎれにならないようにする」）: 長さが 1,202→1,335秒（12/24〜12/27）と伸び、12/28 の1回目が
          //   25分で切られた（出力は途中まで）→ 上限 40分。段ごとの秒を出して遅い段を削るのは #1985 の続き（上限を延ばすだけで終わらせない）
          const r = spawnSyncBeat("npx", ["tsx", "--env-file=.env.local", "scripts/self-improve.ts", "--write"], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: SELF_IMPROVE_TIMEOUT_MIN * 60_000 });
          writeFileSync(siFile, JSON.stringify(selfImproveDoneMark(siTry, r.status, Date.now())));
          // 2026-12-24 夜 作業員W1（#1642）: 落ちた訳を残す。12/15〜12/23 は「終わりの番号 1・4秒」だけで、訳（鍵が無い・supabaseKey is required）がどこにも無かった
          //   （起動の時の落ちは self-improve の catch より前＝cron_run_logs にも出ない）。出力は前の晩の置き場 night-out/<晩>/self-improve.txt（流れの点検の
          //   「晩の費用0の仕事の出力」が同じ所を数える）。晩の鍵は exam-night-jobs.nightKeyOf と同じ式（JST を12時で切った日）
          saveNightOut(nightOutDirOf(examCacheRoot(), new Date(Date.now() + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10)), "self-improve", nightOutBodyOf({ name: "毎朝の1枚（self-improve --write）", args: ["scripts/self-improve.ts", "--write"], status: r.status, sec: Math.round((Date.now() - t0) / 1000), stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? ""), at: new Date().toISOString() }));
          const errLine = r.status === 0 ? "" : (String(r.stderr ?? "").split(/\r?\n/).map((x) => x.trim()).find((x) => /Error|error|required|ENOENT|Cannot|not found/.test(x)) ?? "");
          const first = String(r.stdout ?? "").trim().split(/\r?\n/).find((x) => x.startsWith("書いた:")) ?? "";
          log(`毎朝の1枚（self-improve --write・${si.tryNo}回目）: ${r.status === 0 ? "済み" : `落ちた（終わりの番号 ${r.status}${r.error ? "・" + r.error.message : ""}）${si.tryNo < SELF_IMPROVE_MAX_TRIES ? `・${SELF_IMPROVE_RETRY_GAP_MIN}分後に同じ日の窓でもう1回流す` : "・今日は2回落ちた＝もう流さない（統括役へ）"}`}・${Math.round((Date.now() - t0) / 1000)}秒・${first.slice(0, 160)}${errLine ? `・訳: ${errLine.slice(0, 120)}` : ""}`);
        }
        // 2027-01-02 作業員W2（晩の並べる段）: 頭の段が空きメモリ待ちで「試験を止めて待つ」の間は新しい試験を取らない（最長30分・輪の合間は下限で始める・止めない NIGHT_SIDE_HOLD=off）
        if (await sideLane.beforePick()) { await new Promise((r) => setTimeout(r, 60_000)); continue; }
      }
      const isRemoteJob = (x: ExamJob) => x.runner === "tsc-remote" || (x.runner === "tsc" && process.env.EXAM_TSC_LOCAL !== "on") || (x.runner === "cmd" && !!x.readOnly);
      // 読むだけの依頼は2つ目の流す役だけが流す（試験の列を止めない・試験の列の先頭の扱いにもしない）
      const jobs = readJobs().filter((x) => (REMOTE_ONLY ? isRemoteJob(x) && ((arg("lane") || "1") === "1" || x.runner === "tsc-remote" || x.runner === "tsc") : !(x.runner === "cmd" && x.readOnly))); // 2026-12-08 作業員C: 2本目のレーンは型の確かめだけ（読むだけの依頼は1本目）
      // 2026-11-06 作業員8（P0 8805bd74・11/05 17:16Z に「順番待ちは空」で終わり、後から積まれた依頼が 02:55 JST まで流れなかった）:
      //   列が空でも終わらず待つ（--remote と同じ形）。空になった時に1回だけ知らせる。--once の時だけ今まで通り終わる
      if (!jobs.length) {
        if (flag("once")) { log("順番待ちは空（--once）"); return; }
        if (!emptyNoted) {
          log(`順番待ちは空 → 待ち続ける（${REMOTE_ONLY ? 60 : 120}秒ごとに見る）`); emptyNoted = true;
          // 2026-12-05 作業員D（積む前の関所・⑤）: 列が空になった時に、この晩に断った依頼と浮いた見込みの費用を1行
          if (!REMOTE_ONLY) { try { const ag = await import("./lib/exam-add-gates"); const f = join(examCacheRoot(), "exam-refusals.jsonl"); const rows = existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : []; log(`  ${ag.refusalLine(rows, Date.now())}`); } catch { /* 数えられなくても続ける */ } }
        }
        await new Promise((r) => setTimeout(r, (REMOTE_ONLY ? 60 : 120) * 1000)); continue;
      }
      if (emptyNoted) { log(`列に依頼が来た（${jobs.length}本）`); emptyNoted = false; }
      // 先頭から順に関所を見て、通った最初の依頼を流す（試験が安い時間を待つ間も tsc は先に流せる）
      // 2027-01-01 作業員W2（台帳 #2196・#2117 の子・統括役 01/01 5時台の決め）: 取りの輪は scripts/lib/exam-queue-flow.ts の pickJob（正本）。
      //   01/01 04:28 に並びの頭の rsn2-probe-on-1231（夜だけ・notBefore）が PC 全体の理由で落ち、印の形のせいで後ろを止めず、測り直した値で rt-main-1231 が越えた。
      //   ① 後ろを止めるかは落ちた理由で決める ② PC の測りは1回りに1回 ③ 飛ばした依頼の理由を捨てない（流す時に1行）。止める EXAM_HEAD_BLOCK_BY_REASON=off・EXAM_GATE_ONE_MEASURE=off
      const passMeasure = onePassMeasure(pcState, prodHealthy, process.env);
      const pk = await pickJob(jobs, (x) => gate(x, passMeasure), process.env);
      const picked = pk.picked; const whys = pk.whys;
      // tsc の順番待ちが長い（既定 60分・EXAM_TSC_WAIT_ALERT_MIN）時は指揮役に知らせる（依頼ごとに1回）
      for (const j of jobs.filter((x) => x.runner === "tsc" && !tscAlerted.has(x.id))) { const min = (Date.now() - Date.parse(j.createdAt)) / 60_000; if (min >= Number(process.env.EXAM_TSC_WAIT_ALERT_MIN ?? "60")) { tscAlerted.add(j.id); const why = whys.find((w) => w.startsWith(j.label + ":")) ?? ""; appendFileSync(join(RES, "notify.jsonl"), JSON.stringify({ at: new Date().toISOString(), to: "main", owner: j.owner, label: j.label, msg: `tsc の順番待ちが ${Math.round(min)}分（${why}）` }) + "\n"); log(`  📣 知らせる: to=main tsc の順番待ちが ${Math.round(min)}分（${j.label}・${j.owner}・${why}）`); } }
      if (!picked) { log(`待つ: ${whys.slice(0, 3).join("／")}（${jobs.length}本待ち）`); if (flag("once")) return; await new Promise((r) => setTimeout(r, (jobs.some((x) => x.runner === "tsc" || x.runner === "tsc-remote") ? 1 : 5) * 60_000)); continue; }
      if (!claimJob(picked)) continue; // もう一方の流す役が先に取った
      if (!REMOTE_ONLY) for (const l of pickLogLines(picked, pk.skipped)) log(`  ${l}`); // 2027-01-01 作業員W2（#2196 ③）: 前に並んで落ちた試験の依頼の名と理由を捨てない（120秒の係だけ）
      beatLock();
      if (await shadowSkipAtRun(picked)) continue; // 2026-12-07 作業員D: 流す直前の影の関所（鍵のある係の中で見直す）
      // 2026-11-10 作業員8（統括役の頼み）: 試験の前と後に「鍵が要る読み」の頼みを解く（scripts/lib/exam-near-hook.ts・EXAM_NEAR_RESOLVE_HOOK=off で止める）
      const prePending = listPending(join(examCacheRoot(), "db-snapshot")); // 2026-12-24 作業員W2（#1669 ②）: 材料の関所が「解く前」と比べる
      const nearBefore = nearResolveHook(picked, "before");
      if (materialSkipAtRun(picked, prePending, nearBefore)) continue;
      pathCheckHook(picked);
      // 2027-01-01 作業員W2（#2199）: DeepSeek を使う依頼の回を覚える（残高の読みに入っていない分の上限を次の関所で引く＝10分の古さと反映の遅れの間に続けて切れない）
      const dsRun: DsRun | null = usesDeepSeekJob(picked) ? { label: picked.label, startMs: Date.now(), endMs: null, capUsd: typeof picked.capUsd === "number" ? picked.capUsd : null } : null;
      if (dsRun) { dsRuns.push(dsRun); if (dsRuns.length > 20) dsRuns.shift(); }
      await runJob(picked);
      if (dsRun) dsRun.endMs = Date.now();
      nearResolveHook(picked, "after");
      if (!REMOTE_ONLY) await thoughtScoreAfterExam(picked); // 2027-01-02 作業員W1（#1915）: 振り返りの前（振り返りの行と --once は隣り合わせの決まり・exam-review-auto の試験）。 考えの試験の両方の脚の後に採点と予想の行を dry（読むだけ・止める EXAM_THOUGHT_SCORE_AUTO=off）
      if (!REMOTE_ONLY && isExamJob(picked)) await reviewAfterExam(picked); // 2026-12-30 統括役（#2079）: 試験の後に振り返りの1枚（読むだけ・止める EXAM_REVIEW_AUTO=off）
      if (flag("once")) return;
    }
  }
  console.log("使い方: --add ... ／ --run [--once] [--release-order=<md>] ／ --list");
})();
