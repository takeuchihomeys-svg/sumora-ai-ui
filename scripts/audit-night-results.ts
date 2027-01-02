// scripts/audit-night-results.ts — 前の晩の試験の結果を組ごとに読み、自動で on にしてよいスイッチと、原因を分ける組の候補を出す（2026-11-29 作業員A・竹内さんの決め 11/29「自動で on にしてよい」・統括役の頼み）
//   読む物（ファイルだけ・LLM なし）: 係の結果 <exam-queue>/results/<label>.json（verdict・worseSure）と依頼 <exam-queue>/done/*-<label>.json（env・only・cwd・runner）、
//     on の側の答え <cwd>/scripts/brain-exam/results/<label>.jsonl（score.pass・brain.material_marks）、前の側の答え＝out.log に出た main の基準の label の jsonl（brain-exam-main の作業ツリー・無ければ cwd）。
//   決め方は純関数 scripts/lib/night-results.ts（組の分け・効いた問題・守り・自動で on の3つの条件・原因を分ける組の案）。
//   --write-candidates: 悪化した組で on にしたスイッチが2つ以上なら、1つずつの組の案を memory/night_bundle_candidates.md に足す（--md で替える）
//   --apply: AUTO_STAGE_ON_FROM_EXAM=on の時だけ（既定 off）、3つがそろったスイッチを rollout_overrides に最初の段（AUTO_STAGE_ON_FIRST・既定 pct:10）で書く。
//     表に行がもうあるスイッチ（rollout-watch が戻した・人が決めた）は書かない。書いた物は quality_daily の auto_stage_on:<スイッチ> にも（朝の1枚が「自動で on にした物」に出す）
//   実行: npx tsx --env-file=.env.local scripts/audit-night-results.ts [--hours=24] [--write-candidates] [--apply] [--json=<出力>]
import { existsSync, readFileSync, readdirSync, appendFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
// 2026-12-29 統括役（台帳 #2059 (b)）: no_claude のスイッチに最後の確かめを積む
import { planFinalChecks, finalCheckAddArgv, finalCheckQueueMode, readFinalCheckJobs, finalCheckWhenOf, finalCheckPerDayMax, trimFinalCheckPlans, finalCheckBrainRouteOf, FINAL_CHECK_LIMITS, type FinalCheckBrainRoute, type FinalCheckPlan, type FinalCheckSkip } from "./lib/final-check-auto";
// 2027-01-02 作業員W2（出口の鎖の後ろ半分）: 断りを消さない控え・後の関所・待ちの長さ・作業ツリーを揃える・比べられなかった物の積み直し・最後の確かめの結果を 7日読む
import { finalCheckAddOutcomeOf, finalCheckAddTimeoutMs, mergeFinalCheckOutcomes, stuckFinalChecks, finalCheckStuckLine, finalCheckLedgerPath, readFinalCheckLedger, finalCheckLabelSeen, refusalForLabelSince,
  finalCheckRerunOf, finalCheckHoldWhy, finalCheckAlignDecision, finalCheckResultUsable, prependLedgerLines, finalCheckLabelOf,
  FINAL_CHECK_ADD_TIMEOUT, FINAL_CHECK_FRAME_SEC_DEFAULT, FINAL_CHECK_LEDGER_ITEM, FINAL_CHECK_KIND_JA, FINAL_CHECK_RESULT_DAYS, FINAL_CHECK_RETRY_KINDS,
  type FinalCheckAddOutcome, type FinalCheckRefusalRow } from "./lib/final-check-auto";
import { syncExamWorktree, queuePairPin, sameVersionPartners, headOfCwd, type PairPartnerRun } from "./lib/exam-worktree-sync";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { readGroup, autoOnCandidates, splitPlanLines, refusalRowOf, autoOnWriteBlock, codeDefaultOnable, type NightGroup, type ProbRow } from "./lib/night-results";
import { readProdEnvCache } from "./lib/exam-prod-env"; // 12/31 #2059 (a) の守り: 今の段（本番の env の控え）
// 2026-12-31 統括役（台帳 #2059 (a)）: 作業員の対の試験（runner=cmd の X-off と X-on）を1つの組に束ねて読む
import { cmdPairsOf, pairVerdictOf, cmdPairsOn, cmdPairSkipCounts, pairKeyOf, CMD_PAIRS_SWITCH, type CmdPairJob } from "./lib/night-cmd-pairs";
import { cmdPairLessonOf, cmdPairLessonsOn } from "./lib/cmd-pair-lessons"; // 2027-01-02 W2（#1661 ア A）: 作業員の対の確かな悪化も統括の学びの入口へ
import { parseLogTags, type MissRowLite } from "./lib/exam-miss-stage";
import { NO_LINE_TEST_CONVERSATIONS } from "../app/lib/test-conversations";
import type { RowLite } from "./lib/exam-conductor-core";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { switchDutyOf, dutyGateMode, dutyGateDecision, loadDutyBaseline, DUTY_BASELINE_FILE } from "./lib/switch-duty-gate";
import { SWITCH_TARGET_MARK, rowMarksOf } from "./lib/exam-snapshot-need";
import { OWN_ROWS } from "../app/lib/conductor-ownership";
import { CONDUCTOR_DUTY } from "./lib/conductor-duty";
import { MARK_EXEMPT } from "./audit-switch-marks";
// 2027-01-02 統括役（台帳 #2253・出口の鎖・KB 180ef0ef）: 出口の計画（scripts/exit-plan.ts＝試す側）とこの判定（決める側）が同じ部品で見る＝揺れる問題・竹内さん待ち・1本だけ on の組の控え・自分のコードが変わったか
import { nightFlakyOf } from "./lib/night-problem-marks";
import { loadOwnerPending } from "./lib/owner-pending";
import { oneGroupsOf } from "./lib/one-only";
import { readOneResults, usableOneResults } from "./lib/one-only-files";
import { gitReader, ownCodeChangedSince } from "./lib/switch-own-code";
import { shadowMorningSection } from "./lib/shadow-morning"; // 2026-12-06 作業員L 2代目（影の比べの朝の1行）
import type { ShadowRunLite } from "../app/lib/brain-shadow";
import { stageUpHold, loadShadowHitRows, shadowGateOf, runStageUpCandidates } from "./lib/stage-up-candidates-load"; // 2026-12-23 作業員W2（統括役の頼み⑤）: 効き目が比べられない名は自動で on にしない／2027-01-01 統括役（#2183）: 本番の影で負けた名も
import { guardKindIndex, requiredGuardKinds, guardGateMode, GUARD_KINDS, GUARD_KIND_JA, type GuardKindIndex, type GuardProblemLite } from "./lib/exam-guard-kinds";
import { ownerStandardIndex, ownerStandardOn, ownerStandardLine, type OwnerStdIndex } from "./lib/exam-owner-standard";
// 2026-12-25 作業員W2（台帳 #1704）: 全部 on の組からスイッチごとの効き（効きあり→段上げの判定の組・効きの外れ＋本番の影の止める候補→台帳）
import { aggregateSwitchEffect, effectMissGapsOf, switchEffectFactOf, switchEffectGroups, switchEffectLine, switchEffectQualityRows, type SwitchEffectAgg } from "./lib/switch-effect";
import { buildMissingNights, readNightEffects, writeVerdictFile } from "./lib/switch-effect-files";
import { addFoundGaps } from "./lib/found-gap-ledger";
import { shadowVerdictOf } from "../app/lib/brain-shadow";
import { stageOf, stageText, type RolloutOverride } from "../app/lib/rollout";
import { stageUpAutoMode, planAutoStageUp, stageUpAutoQualityRow, stageUpAutoReason, STAGE_UP_AUTO_SET_BY } from "./lib/stage-up-auto"; // 2027-01-02 作業員W2（竹内さんの決め a172936d・統括役 01/02 の続き③）: 自動の段上げの一覧（今は dry）
import type { OverrideRow } from "../app/lib/stage-up-candidates";

/** 2026-11-29 作業員A（統括役の決め）: 揺れる問題＝比べる元が当てにならない問題（base-distrust.json）・今夜の試験の土台の印（exam-foundation.json・20時間まで・NIGHT_RESULTS_FOUNDATION_FLAGS=off で止まる）・
 *  係の揺れの記録で同じコードで答えが割れた問題（exam-flake・30日）。この問題の悪化は判断に使わない（既定 on・NIGHT_RESULTS_FLAKY=off で今まで通り）。見分けの中身は scripts/lib/night-problem-marks.ts（2027-01-02 に外へ出した・中身は同じ） */
const { isFlaky, distrust: DISTRUST, foundation: FOUNDATION } = nightFlakyOf({ cacheRoot: examCacheRoot() });
const flakyOn = () => String(process.env.NIGHT_RESULTS_FLAKY ?? "on").trim().toLowerCase() !== "off";
/** 2026-12-24 作業員W2（台帳 #1587 の足し・統括役 12/24 20時「一致が上がっても守りが悪くなったら上げない」）: 守りの種類（間違った AIX・約束の取りこぼし・個人情報）を問題の札から。
 *  読めない時は null（守りの関所は働かない＝下の「守りの関所」の行に出す）。AUTO_STAGE_GUARD_GATE=off|worse|on（既定 on） */
const PROBLEM_ROWS: Array<{ id: string } & Record<string, unknown>> | null = (() => { try { const x = JSON.parse(readFileSync(join("scripts", "brain-exam", "problems.json"), "utf8")) as unknown; return Array.isArray(x) ? (x as Array<{ id: string } & Record<string, unknown>>) : null; } catch { return null; } })();
const GUARD_IX: GuardKindIndex | null = PROBLEM_ROWS ? guardKindIndex(PROBLEM_ROWS as unknown as GuardProblemLite[]) : null;
/** 2026-12-24 作業員W2（台帳 #1640・竹内さんの決め c6366918「止める理由にしない（おすすめ）」・KB 2cea51db）: 第2の竹内で正解を作り直すまで、
 *  正解の元が従業員の送信・分からない問題は、良くなった・悪くなったの数に入れない（参考として並べて出す）。止めるかは竹内さん本人の番の問題と本番の見張りで決める。
 *  正解が竹内さんの決めに合わせて直された問題（W1 の札の answerFrom=owner_decision・例 q777）は数える。札の無い問題・中身の印が合わない問題は今まで通り数える。
 *  読む物: W1 の scripts/brain-exam/writer-labels.json（版 2・毎晩）。AUTO_STAGE_OWNER_STANDARD=off で止める（既定 on） */
const OWNER_ON = ownerStandardOn();
const OWNER_IX: OwnerStdIndex | null = (() => {
  if (!OWNER_ON || !PROBLEM_ROWS) return null;
  const f = join("scripts", "brain-exam", "writer-labels.json");
  try { return ownerStandardIndex(existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null, PROBLEM_ROWS); } catch { return ownerStandardIndex(null, PROBLEM_ROWS); }
})();
const GUARD_GATE = guardGateMode();

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const Q = join(examCacheRoot(), "exam-queue");
const RES = join(Q, "results"), DONE = join(Q, "done");
const MAIN_RESULTS = join(examCacheRoot(), "..", "worktrees", "brain-exam-main", "scripts", "brain-exam", "results");

type MissStage = { id: string; stage?: string; line?: string; perRep?: string[]; essence?: string; markers?: string[]; /** 2027-01-02 W2（#1661 B）: 最終の道・道が正解か（summarizeMisses・前の版の結果には無い） */ to?: string | null; pathOk?: boolean | null };
type ResultJson = { label?: string; switch?: string; verdict?: string; at?: string; worseSure?: Array<string | { id?: string; why?: string }>; missStages?: MissStage[] };
/** 2026-11-29 作業員A（L と分担・統括役の決め）: 統括の学び（L の CONDUCTOR_LESSONS_FROM_EXAM・scripts/lib/exam-lessons-shadow.ts の ExamResultLite）に渡す組ごとの読み。本文・名前は入れない（id・道・場面の鍵だけ） */
type ExamResultLite = { label: string; switches: string[]; at: string; verdict: string; worseSure: Array<{ id: string; why?: string }>; missStages: Array<{ id: string; stage?: string; line?: string; perRep?: string[]; essence?: string; to?: string | null; pathOk?: boolean | null; scene?: string; guardFail?: boolean }> };
const lessonsOut: ExamResultLite[] = [];
/** 2027-01-02 W2（#1661 A）: 係の out.log の回ごとの印を答えの行に付ける時の会話の名（exam-conductor の missStages と同じ読み） */
const TEST_CONV_NAMES = new Map(NO_LINE_TEST_CONVERSATIONS.map((c) => [c.id, c.name]));
/** 本文（「…」の引用）を伏せる・長さを切る（学びの入口に本文・名前を渡さない） */
const noBody = (s: string | undefined, n = 240) => (s == null ? s : s.replace(/「[^」]*」/g, "「…」").slice(0, n));
type Job = { label: string; env?: Record<string, string>; only?: string; cwd?: string; runner?: string; cmds?: string[]; switch?: string };
const readJson = <T>(p: string): T | null => { try { return JSON.parse(readFileSync(p, "utf8")) as T; } catch { return null; } };
/** 答えの行を係と同じ形（RowLite）で読む（対の判定の文を係の部品で作る・exam-conductor の readRows と同じ読み） */
const readLiteRows = (p: string): RowLite[] => {
  if (!existsSync(p)) return [];
  const out: RowLite[] = [];
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) { if (!line.trim()) continue; try { out.push(JSON.parse(line) as RowLite); } catch { /* 書きかけ */ } }
  return out;
};
const readRows = (p: string): ProbRow[] => {
  if (!existsSync(p)) return [];
  const out: ProbRow[] = [];
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    // 2027-01-02 作業員W2（#2253 Q4）: 印はブレインの段・下書き・書き手の印を合わせて読む（rowMarksOf・旧は brain.material_marks だけ＝書き手の部品の印が届かなかった）
    try { const x = JSON.parse(line) as { id: string; score?: { pass?: boolean }; brain?: { material_marks?: Record<string, unknown> }; draft?: { marks?: Record<string, unknown> | null } | null; writerMarks?: Record<string, unknown> | null; error?: unknown }; out.push({ id: x.id, pass: !!x.score?.pass, marks: rowMarksOf(x), ...(x.error ? { err: true } : {}) }); } catch { /* 壊れた行は飛ばす */ }
  }
  return out;
};

// ─── 2027-01-02 作業員W2（出口の鎖の後ろ半分・統括役 01/02）: 最後の確かめを積む所の副作用の部品（決め方は scripts/lib/final-check-auto.ts の純関数） ───
/** DB の口（この台本の createClient の物・型は読む所だけ） */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SbAny = { from: (table: string) => any };
/** この回を始めた時刻（--add の待ちを回の枠 --frame-sec の残りから決める） */
const T0 = Date.now();
/** 列・済み・結果のファイルの名（その名の依頼が入ったかを見る） */
const queueNamesNow = (): string[] => { const ls = (d: string) => { try { return readdirSync(d); } catch { return [] as string[]; } }; return [...ls(Q), ...ls(DONE), ...ls(RES)]; };
/** 断りの控え（exam-refusals.jsonl・--add が「積まない」で断った時に書く）のその名の行で、始めた後の物 */
const refusalSince = (label: string, sinceMs: number): { why: string; at: string } | null => {
  try { return refusalForLabelSince(readFileSync(join(examCacheRoot(), "exam-refusals.jsonl"), "utf8"), label, sinceMs); } catch { return null; }
};
const sleepMs = (ms: number) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* 待てなければ待たない */ } };
/** 後の関所（段の表・今の段・段が効かない・影で負け・受け持ち表）を名前をまとめて1回で見る（stageUpHold は1回だけ呼ぶ・統括役 01/02） */
async function finalCheckHoldsOf(sb: SbAny, names: string[], dutyFn: ((sw: string) => { ok: boolean; why: string }) | null): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!names.length) return out;
  const first = String(process.env.AUTO_STAGE_ON_FIRST ?? "pct:10").trim();
  const { data: ex, error } = await sb.from("rollout_overrides").select("switch_name, stage").in("switch_name", names);
  if (error) { console.log(`  後の関所: 段の表が読めない（${error.message}）＝表の関所は見ない`); }
  const have = new Map(((ex ?? []) as Array<{ switch_name: string; stage: string | null }>).map((x) => [x.switch_name, String(x.stage ?? "")]));
  const prodEnv = readProdEnvCache(join(Q, "prod-env.json"))?.env ?? null;
  const defOf = new Map(STAGED_SWITCHES.map((s) => [s.name, s.defaultStage]));
  const holdMap = stageUpHold(names.map((n) => ({ switch_name: n, stage: first })));
  let shadow = new Map<string, string>();
  try { shadow = shadowGateOf([], await loadShadowHitRows(sb as never), Date.now()).blocks; } catch { /* 影が読めない時は関所なし＝今まで通り */ }
  for (const sw of names) {
    const why = finalCheckHoldWhy({ hasRow: have.has(sw) ? have.get(sw)! : null, writeBlock: autoOnWriteBlock(sw, { first, defaultStage: defOf.get(sw), prodEnv }),
      stageHold: holdMap.get(sw) ?? null, shadow: shadow.get(sw) ?? null, duty: dutyFn ? dutyFn(sw) : null });
    if (why) out.set(sw, why);
  }
  return out;
}
/** ④ 積む前に作業ツリーを揃える（係の試験の作業ツリーだけ・早送りだけ＝exam-worktree-sync.syncExamWorktree）。流し中・対の後ろが待つ時は揃えない */
function alignBeforeFinalChecks(cwd: string): string {
  const jobsIn = (re: RegExp) => { try { return readdirSync(Q).filter((f) => re.test(f)).map((f) => readJson<{ label?: string; cwd?: string; hold?: unknown }>(join(Q, f))).filter((j): j is { label: string; cwd?: string; hold?: unknown } => !!j && typeof j.label === "string"); } catch { return []; } };
  const same = (a?: string) => !!a && a.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() === cwd.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const claimedHere = jobsIn(/\.json\.claimed$/).some((j) => same(j.cwd));
  // 01/02 統括役: 同じ版の相手は sameVersionPartners（対に加えて、1本だけ on の組 one-… → その晩の main の組）＝one-… が待つ時も揃えない
  const partnersOf = (label: string): PairPartnerRun[] => sameVersionPartners(label).flatMap((l) => { const r = readJson<{ at?: string; runHead?: string }>(join(RES, `${l}.json`)); return r ? [{ label: l, at: r.at ?? null, runHead: r.runHead ?? null }] : []; });
  const pin = queuePairPin({ waiting: jobsIn(/\.json$/), cwd, partnersOf, head: headOfCwd(cwd), nowMs: Date.now(), enabled: String(process.env.EXAM_PAIR_PIN ?? "").trim().toLowerCase() !== "off" });
  const d = finalCheckAlignDecision({ env: process.env, claimedHere, pairPin: pin });
  if (!d.go) return `積む前に作業ツリーを揃えない（${d.why}）`;
  const r = syncExamWorktree(cwd);
  return r.line ? `積む前に: ${r.line}` : "";
}
/** 3回続けて積めない最後の確かめを台帳（#2059）の次の手の2行目に1行ずつ（1行目は今の一手のまま・日付だけ・時刻は書かない）。書けた名を返す */
async function writeFinalCheckStuckLines(sb: SbAny, rows: FinalCheckRefusalRow[], day: string): Promise<string[]> {
  try {
    const { data, error } = await sb.from("work_items").select("id, next_step").eq("id", FINAL_CHECK_LEDGER_ITEM).maybeSingle();
    if (error || !data) { console.log(`  台帳 #${FINAL_CHECK_LEDGER_ITEM} が読めない（${error?.message ?? "行が無い"}）＝控えにだけ残す`); return []; }
    const lines = rows.map((r) => `${day.slice(5, 7)}/${day.slice(8, 10)} ${finalCheckStuckLine(r)}`);
    const next = prependLedgerLines((data as { next_step?: string | null }).next_step, lines);
    const { error: ue } = await sb.from("work_items").update({ next_step: next, updated_at: new Date().toISOString() }).eq("id", FINAL_CHECK_LEDGER_ITEM);
    if (ue) { console.log(`  台帳 #${FINAL_CHECK_LEDGER_ITEM} に書けない（${ue.message}）`); return []; }
    for (const l of lines) console.log(`  📒 台帳 #${FINAL_CHECK_LEDGER_ITEM} に1行: ${l.slice(0, 200)}`);
    return rows.map((r) => r.switch);
  } catch (e) { console.log(`  台帳に書けない（${e instanceof Error ? e.message.slice(0, 80) : String(e)}）`); return []; }
}
/** (c②)・1本だけ on の組: 流した版から今（作業ツリーの HEAD）までに、そのスイッチの自分のコードが変わったか（数えられない時は null）。
 *  2027-01-02 統括役: 名を読むファイルが1つでも変われば「変わった」にしていた＝brain-core のような大きな入れ物は毎日変わるので、最後の確かめの 7日読みが1日で切れる形だった。入れ物はその名の行だけを見る（scripts/lib/switch-own-code.ts） */
const KNOWN_SWITCHES = new Set(STAGED_SWITCHES.map((s) => s.name)), gitHere = gitReader(process.cwd());
const ownChanged = (sw: string, from: string | null) => (sw ? ownCodeChangedSince({ cwd: process.cwd(), sw, from, known: KNOWN_SWITCHES, git: gitHere }) : null);

(async () => {
  const hours = Number(arg("hours", "24")) || 24;
  const since = Date.now() - hours * 3_600_000;
  // 2027-01-02 作業員W2（統括役 01/02 (c②)）: 最後の確かめ（LLM_TEST_FINAL_CLAUDE=1）の結果は 7日まで読む（通った翌日に窓から出て no_claude に戻っていた）。
  //   その間にそのスイッチの本番のコード（app/ の名を読むファイル）が変わっていれば使わない（final-check-auto.finalCheckResultUsable）。ほかの組は今まで通り 24時間
  const sinceFin = Math.min(since, Date.now() - FINAL_CHECK_RESULT_DAYS * 86_400_000);
  const finOld: string[] = [];
  const doneFiles = existsSync(DONE) ? readdirSync(DONE).filter((f) => f.endsWith(".json")) : [];
  const jobOf = (label: string): Job | null => { const f = doneFiles.filter((x) => x.endsWith(`-${label}.json`)).sort().pop(); return f ? readJson<Job>(join(DONE, f)) : null; };
  const results = readdirSync(RES).filter((f) => f.endsWith(".json") && !/\.(reps|underlay)\.json$|-cf\.reps\.json$/.test(f))
    .map((f) => readJson<ResultJson>(join(RES, f))).filter((r): r is ResultJson => !!r && !!r.label && !!r.verdict && !!r.at && Date.parse(r.at) >= sinceFin);
  const groups: Array<NightGroup & { only: string[] }> = [];
  const skipped: string[] = [];
  const cmdJobs: CmdPairJob[] = [];
  for (const r of results) {
    const job = jobOf(r.label!);
    const old = Date.parse(r.at!) < since;
    if (old) {
      // 24時間より前は最後の確かめの結果だけ（ほかは今まで通り読まない・読まない組にも数えない）
      if (!job || job.runner !== "brain-exam" || String(job.env?.LLM_TEST_FINAL_CLAUDE ?? "").trim() !== "1") continue;
      const sw = r.switch || job.switch || "", runHead = (r as { runHead?: string }).runHead ?? null;
      const ch = ownChanged(sw, runHead);
      const u = finalCheckResultUsable({ ageMs: Date.now() - Date.parse(r.at!), runHead, changedFiles: ch ? (ch.changed ? [ch.why] : []) : null });
      finOld.push(`${r.label}（${u.use ? "使う" : "使わない"}: ${u.why}）`);
      if (!u.use) continue;
    }
    if (job && job.runner === "cmd" && cmdPairsOn()) { cmdJobs.push({ label: r.label!, runner: "cmd", cwd: job.cwd, cmds: job.cmds, env: job.env, switch: r.switch || job.switch || undefined, at: r.at! }); continue; }
    if (!job || job.runner !== "brain-exam" || !job.cwd) { skipped.push(`${r.label}（${job ? `runner=${job.runner ?? "?"}` : "依頼の控えが無い"}）`); continue; }
    const only = String(job.only ?? "").split(",").filter(Boolean);
    const nowRows = readRows(join(job.cwd, "scripts", "brain-exam", "results", `${r.label}.jsonl`));
    // 前の側: out.log に出た main の基準の label（出た順・後の方＝今の main で回し直した物を優先）
    const log = existsSync(join(RES, `${r.label}.out.log`)) ? readFileSync(join(RES, `${r.label}.out.log`), "utf8") : "";
    const baseLabels = [...new Set([...log.matchAll(/--label=(main-[0-9a-f]+-[0-9a-f]+(?:-[a-z0-9]+)?)/g)].map((m) => m[1]))];
    const baseRows: ProbRow[] = [];
    const seen = new Set<string>();
    for (const bl of [...baseLabels].reverse()) {
      const rows = [...readRows(join(MAIN_RESULTS, `${bl}.jsonl`)), ...readRows(join(job.cwd, "scripts", "brain-exam", "results", `${bl}.jsonl`))];
      const ids = new Set(rows.map((x) => x.id).filter((id) => !seen.has(id)));
      baseRows.push(...rows.filter((x) => ids.has(x.id)));
      for (const id of ids) seen.add(id);
    }
    const worse = (r.worseSure ?? []).map((w) => (typeof w === "string" ? w : w?.id ?? "")).filter(Boolean);
    const flaky = flakyOn() ? new Set([...only, ...worse].filter(isFlaky)) : new Set<string>();
    const g = readGroup({ label: r.label!, switch: r.switch ?? "", env: job.env ?? {}, at: r.at!, verdict: r.verdict!, worseSure: worse, only, nowRows, baseRows, flaky, unmeasurable: (r as { unmeasurable?: string[] }).unmeasurable, ...(GUARD_IX ? { kindsOf: (id: string) => GUARD_IX!.byId[id] ?? [] } : {}), ...(OWNER_IX?.readable ? { ownerOf: (id: string) => OWNER_IX!.of(id) } : {}) }); // 12/24 #1606: 試行で測れない問題
    groups.push({ ...g, only });
    // 24時間より前の最後の確かめは判定の組にだけ入れる（統括の学びには足さない＝その晩の学びで読んだ・同じ外れを毎晩足さない）
    if (!old) lessonsOut.push({ label: r.label!, switches: g.onSwitches.length ? g.onSwitches : [r.switch ?? ""].filter(Boolean), at: r.at!, verdict: noBody(r.verdict!, 300)!,
      worseSure: (r.worseSure ?? []).map((w) => (typeof w === "string" ? { id: w } : { id: w?.id ?? "", ...(w?.why ? { why: w.why } : {}) })).filter((w) => w.id),
      missStages: (r.missStages ?? []).map((m) => ({ id: m.id, stage: m.stage, line: noBody(m.line), perRep: m.perRep?.map((x) => noBody(x)!), essence: m.essence, ...(m.to !== undefined ? { to: m.to } : {}), ...(m.pathOk !== undefined ? { pathOk: m.pathOk } : {}), scene: (m.markers ?? []).find((k) => k.startsWith("scene_net:"))?.slice(10), guardFail: g.guardsFail.includes(m.id) || undefined })) });
  }
  // 2026-12-31 統括役（台帳 #2059 (a)・竹内さんの決め 11/29 は変えない）: 作業員が自分で積む対（X-off と X-on の cmd の依頼）は今まで「読まない組」で、
  //   12/21〜12/30 の10日で対 18・main の写しでスイッチの差が1つの対 9 が自動の段上げの関所に1度も届かなかった（12/25〜12/30 の毎晩の読みは 0組）。
  //   束ねて1つの組にする（前＝off の行・今＝on の行・判定の文は係と同じ部品と文の頭）。束ね方と読まない訳は scripts/lib/night-cmd-pairs.ts。
  //   main の写し（この台本の作業ツリー＝係の作業ツリー）で回した対だけ読む（未合流のコードの効きで本番の段を上げない）。統括の学び（lessonsOut）には足さない（外れの段の記録が無い）。
  //   2027-01-02 W2（#1661 ア A・統括役 01/02 12時前「12/31 の『足さない』を改める」）: 足す。外れの段は on の答えの行から係と同じ部品（summarizeMisses）で作る
  //     （scripts/lib/cmd-pair-lessons.ts・止める NIGHT_LESSONS_CMD_PAIRS=off）。下書きは shadow（is_current=false）で3晩見てから #2253 の関所
  //   見張り: 読んだ対と読まない対の訳の数を auto_stage_refusals の detail.cmdPairs に（毎晩）。止める: NIGHT_RESULTS_CMD_PAIRS=off（今まで通り読まない）
  const cmdPairStat = cmdPairsOn() ? { read: 0, names: [] as string[], skipped: {} as Record<string, number>, lessons: 0 } : null;
  if (cmdPairStat && cmdJobs.length) {
    const cp = cmdPairsOf(cmdJobs, { root: process.cwd(), sinceMs: since });
    const paired = new Set(cp.pairs.flatMap((p) => [p.off.job, p.on.job]));
    const inPairs = new Set(cp.skipped.map((s) => s.base));
    for (const p of cp.pairs) {
      const dir = join(p.cwd, "scripts", "brain-exam", "results");
      const onF = join(dir, `${p.on.rowsLabel}.jsonl`), offF = join(dir, `${p.off.rowsLabel}.jsonl`);
      const flaky = flakyOn() ? new Set(p.only.filter(isFlaky)) : new Set<string>();
      const v = pairVerdictOf(p.only, readLiteRows(onF), readLiteRows(offF), flaky);
      const g = readGroup({ label: `${p.base}-pair`, switch: p.switch, env: p.env, at: p.on.at, verdict: v.verdict, worseSure: v.worseSure, only: p.only, nowRows: readRows(onF), baseRows: readRows(offF), flaky,
        ...(GUARD_IX ? { kindsOf: (id: string) => GUARD_IX!.byId[id] ?? [] } : {}), ...(OWNER_IX?.readable ? { ownerOf: (id: string) => OWNER_IX!.of(id) } : {}) });
      groups.push({ ...g, only: p.only });
      cmdPairStat.read++; if (cmdPairStat.names.length < 30) cmdPairStat.names.push(p.base);
      if (v.worseSure.length && cmdPairLessonsOn()) {
        const onLog = join(RES, `${p.on.job}.out.log`);
        const tags = existsSync(onLog) ? parseLogTags(readFileSync(onLog, "utf8"), (id) => TEST_CONV_NAMES.get(id) ?? null, { label: p.on.rowsLabel }) : null;
        const l = cmdPairLessonOf({ label: `${p.base}-pair`, switches: g.onSwitches.length ? g.onSwitches : [p.switch ?? ""], at: p.on.at, verdict: v.verdict, worseSure: v.worseSure,
          onRows: readLiteRows(onF) as unknown as MissRowLite[], tagsOf: tags ? (id, rep) => tags.get(`${id}#${rep}`) ?? null : null, guardsFail: g.guardsFail, mask: (x) => noBody(x) });
        if (l) { lessonsOut.push(l); cmdPairStat.lessons++; }
      }
    }
    for (const s of cp.skipped) skipped.push(`${s.base}（runner=cmd の対・${s.why}）`);
    for (const j of cmdJobs) { const b = pairKeyOf(j.label)?.key; if (!paired.has(j.label) && !(b && inPairs.has(b))) skipped.push(`${j.label}（runner=cmd${b ? `・対 ${b} の古い方` : ""}）`); }
    cmdPairStat.skipped = cmdPairSkipCounts(cp.skipped);
  }
  groups.sort((a, b) => a.at.localeCompare(b.at));
  console.log(`### 前の ${hours}時間の試験の組（${groups.length}組・ブレインの試験だけ${cmdPairStat ? `・うち作業員の対 ${cmdPairStat.read}組` : `・作業員の対は読まない（${CMD_PAIRS_SWITCH}=off）`}）`);
  for (const g of groups) console.log(`${g.offMarked?.length ? "  ⚠ on の時だけ立つ印が off の側に立った " + g.offMarked.slice(0, 8).join(",") + "（次の行の組・印の作りの外れ＝効いた問題は当てにならない・#2253 Q4）\n" : ""}${g.guardWorse?.length ? "  ⚠ 守りが悪くなった " + g.guardWorse.join(",") + "（次の行の組）\n" : ""}- ${g.label}［${g.switch}${g.onSwitches.length > 1 ? `＋${g.onSwitches.length - 1}` : ""}${g.claude ? "・Claude" : ""}］${g.kind}・効いた ${g.effect.join(",") || "—"}・印の届いた ${g.reached.length}問・守り 合格 ${g.guardsPass.length}／不合格 ${g.guardsFail.join(",") || "0"}${g.worse.length ? `・悪化 ${g.worse.join(",")}` : ""}${g.worseFlaky.length ? `・揺れ（判断に使わない） ${g.worseFlaky.join(",")}` : ""}`);
  if (skipped.length) console.log(`  （読まない組 ${skipped.length}: ${skipped.slice(0, 8).join("・")}）`);
  if (finOld.length) console.log(`  （24時間より前の最後の確かめ ${finOld.length}本・${FINAL_CHECK_RESULT_DAYS}日まで読む（#2059 (c②)）: ${finOld.slice(0, 6).join("・")}）`);
  // 2026-12-24 #1640（KB 2cea51db）: 竹内さんの基準の1行と、参考に回した問題（組ごと・id だけ）
  const refG = groups.filter((g) => (g.worseRef?.length ?? 0) + (g.effectRef?.length ?? 0) + (g.guardWorseRef?.length ?? 0) > 0);
  console.log(ownerStandardLine(OWNER_IX, OWNER_ON, { worse: refG.reduce((a, g) => a + (g.worseRef?.length ?? 0), 0), effect: refG.reduce((a, g) => a + (g.effectRef?.length ?? 0), 0), guardWorse: refG.reduce((a, g) => a + (g.guardWorseRef?.length ?? 0), 0), groups: refG.length }));
  for (const g of refG) console.log(`    参考（2cea51db・数えない）${g.label}: ${[g.worseRef?.length ? `悪化 ${g.worseRef.join(",")}` : "", g.effectRef?.length ? `効き ${g.effectRef.join(",")}` : "", g.guardWorseRef?.length ? `守りの悪化 ${g.guardWorseRef.join(",")}` : ""].filter(Boolean).join("・")}`);
  if (flakyOn()) console.log(`  （揺れの元: 比べる元が当てにならない ${DISTRUST.size}問・試験の土台の印 ${FOUNDATION.fresh ? `${FOUNDATION.ids.size}問（${FOUNDATION.at}）` : `使わない（${FOUNDATION.at ? `古い表 ${FOUNDATION.at}` : "表が無い・読めない"}）`}・係の揺れの記録）`);

  // 2026-12-25 作業員W2（台帳 #1704・統括役 12/25 06:50「全部 on の組は1本ずつのスイッチに分けられないので、自動の段上げの判定に1度も入らない」・06:52 ①〜③）:
  //   全部 on の組（本物の外れの表）の晩の控え（exam-cache/switch-effect/・無い組は結果から作る）を足し上げ、スイッチごとの効きを決める（決まりは scripts/lib/switch-effect.ts）。
  //   揺れる問題（この台本の揺れの元 isFlaky）と参考の問題（#1640）は数えない。効きありは合成の組（on は1本・DeepSeek）として段上げの判定に入れる＝Claude の確かめは今まで通り別の組が要る。
  //   判定の控え exam-cache/switch-effect-verdict.json は流れの点検（switch_effect_loop）が読む。止める: EXAM_SWITCH_EFFECT=off（判定に入れない・控えも台帳も書かない）
  const effectOn = String(process.env.EXAM_SWITCH_EFFECT ?? "").trim().toLowerCase() !== "off";
  let effectAgg: SwitchEffectAgg | null = null;
  if (effectOn) {
    try {
      const built = buildMissingNights(join("scripts", "brain-exam", "results"), examCacheRoot());
      effectAgg = aggregateSwitchEffect(readNightEffects(examCacheRoot(), Date.now()), { ...(flakyOn() ? { flaky: isFlaky } : {}), ...(OWNER_IX?.readable ? { ref: (id: string) => OWNER_IX!.of(id) === "ref" } : {}) });
      const ea = effectAgg;
      console.log(`\n### 全部 on の組からスイッチごとの効き（#1704・on の側にだけ立った印で寄せる・揺れる問題と参考の問題は数えない）`);
      console.log(`  ${switchEffectLine(ea)}${built.built.length ? `（晩の控えを作った ${built.built.join(",")}）` : ""}`);
      for (const r of ea.rows.filter((x) => x.verdict === "効きあり" || x.verdict === "効きの外れ")) console.log(`  - ${r.verdict === "効きあり" ? "◎" : "✕"} ${r.verdict} ${r.sw}: ${r.why}${r.verdict === "効きあり" ? " → 段上げの判定の組へ（Claude の確かめは今まで通り）" : " → 台帳（効きの外れの入口・--apply の時）"}`);
      const names = (v: string, k = 12) => { const xs = ea.rows.filter((x) => x.verdict === v).map((x) => x.sw); return xs.length ? `${xs.slice(0, k).join(",")}${xs.length > k ? ` ほか${xs.length - k}` : ""}` : "なし"; };
      console.log(`  寄せられない（1本ずつの組・半分ずつで分ける）: ${names("寄せられない")}`);
      console.log(`  届いていない（#1695 の届きの点検へ）: ${names("届いていない")}`);
      console.log(`  測れない（効きなしに数えない・親が off 等＝測れる形にするのが先・#2267）: ${names("測れない")}`);
      for (const n of ea.nights) if (n.unexplained.better.length + n.unexplained.worse.length) console.log(`  印の立たない動き（${n.night.slice(5)}・印の無い候補か揺れ）: 良 ${n.unexplained.better.join(",") || "0"}／悪 ${n.unexplained.worse.join(",") || "0"}`);
      for (const s of ea.skipped.slice(0, 4)) console.log(`  寄せない晩: ${s.on}（${s.why}）`);
      writeVerdictFile(examCacheRoot(), { ...switchEffectFactOf(ea, new Date().toISOString()), rows: ea.rows.filter((r) => r.touched > 0 || r.verdict === "寄せられない").map((r) => ({ sw: r.sw, verdict: r.verdict, why: r.why, touched: r.touched, better: r.better.length, worse: r.worse.length, betterW: r.betterW, worseW: r.worseW })), skipped: ea.skipped });
    } catch (e) { console.log(`全部 on の組の効き（#1704）: 読めない（${e instanceof Error ? e.message : String(e)}）`); effectAgg = null; }
  }
  const effectGroups = effectAgg ? switchEffectGroups(effectAgg, { at: new Date().toISOString(), ...(GUARD_IX ? { kindsOf: (id: string) => GUARD_IX!.byId[id] ?? [] } : {}) }) : [];

  // 2027-01-02 統括役（台帳 #2253・出口の鎖）: 1本だけ on の組（係が夜に積む one-…・計画は scripts/exit-plan.ts・作りは scripts/lib/one-only.ts）の控えを 7日足し上げ、スイッチごとに1つの組にして
  //   ここで判定の組に合流させる＝段上げの判定・最後の確かめの積み・断った訳の数・--json の groups（on-ready の ①）が全部同じ組を見る。
  //   使わない控え: 判定に使わない印（版か DROP が main と違う）・試した版の後に自分のコードが変わった・変わったか数えられない（訳を出す）。止める: EXIT_ONE_GROUPS=off（控えは残る）
  const ones = String(process.env.EXIT_ONE_GROUPS ?? "").trim().toLowerCase() !== "off" ? usableOneResults(readOneResults(examCacheRoot(), Date.now()), ownChanged) : { use: [], dropped: [] };
  const oneGroups = oneGroupsOf(ones.use, { ...(flakyOn() ? { flaky: isFlaky } : {}), ...(OWNER_IX?.readable ? { ownerOf: (id: string) => OWNER_IX!.of(id) } : {}), ...(GUARD_IX ? { kindsOf: (id: string) => GUARD_IX!.byId[id] ?? [] } : {}) });
  if (ones.use.length + ones.dropped.length) {
    console.log(`\n### 1本だけ on の組（#2253・7日の控え ${ones.use.length + ones.dropped.length}・使う ${ones.use.length}・スイッチ ${oneGroups.length}本を判定の組へ）`);
    for (const g of oneGroups) console.log(`- ${g.switch}: ${g.kind}・${g.verdict}${g.effect.length ? `・効いた ${g.effect.join(",")}` : ""}${g.worse.length ? `・悪化 ${g.worse.join(",")}` : ""}${g.guardWorse?.length ? `・守りが悪くなった ${g.guardWorse.join(",")}` : ""}`);
    for (const d of ones.dropped.slice(0, 10)) console.log(`  使わない控え ${d.label}: ${d.why}`);
  }
  groups.push(...oneGroups);

  // 自動で on の候補
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", { auth: { persistSession: false } }); // 12/06 作業員L 2代目: 手元の .env.local に service の鍵が無く落ちていた＝他の台本と同じく公開の鍵へ
  // 2027-01-02 統括役（#2253）: 竹内さん待ち＝台帳の段が答え待ちか、結んだ問いがまだ open の物だけ（前は問いの id があるだけで待ちとみて、答え済みの3本が自動の on からずっと外れていた・scripts/lib/owner-pending.ts）。
  //   読めない時はこの回の自動の on を全部止める（答え待ちを越えて上げない）
  const ownerWait = await loadOwnerPending(sb);
  if (!ownerWait) console.log("\n⚠ 竹内さん待ちの問いが読めない＝この回は自動で on を全部止める（判定は「竹内さんの確認待ち」と出る）");
  const pending: ReadonlySet<string> = ownerWait ? new Set(ownerWait.keys()) : new Set([...groups, ...effectGroups].map((g) => g.switch));
  // 2026-12-07 作業員L 2代目（統括役の頼み 2・決め: 既定は警告＋12/08 以降の新しいスイッチだけ止める）: 段上げの前の関所＝受け持ち表に行があること（AUTO_ON_DUTY_GATE=off|warn|block）
  const dutyOpt = { targetMark: SWITCH_TARGET_MARK, ownRows: OWN_ROWS, duty: CONDUCTOR_DUTY, exempt: MARK_EXEMPT };
  const gateMode = dutyGateMode(), dutyBase = loadDutyBaseline(() => readFileSync(join(__dirname, "..", DUTY_BASELINE_FILE), "utf8"));
  const guardReq = GUARD_IX ? requiredGuardKinds(GUARD_IX) : [];
  const decisions = autoOnCandidates([...groups, ...effectGroups], { staged: new Set(STAGED_SWITCHES.map((s) => s.name)), pending, ...(gateMode !== "off" ? { dutyOf: (sw: string) => dutyGateDecision(switchDutyOf(sw, dutyOpt), gateMode, dutyBase) } : {}),
    ...(GUARD_IX ? { guardGate: GUARD_GATE, guardKindsRequired: guardReq } : {}) });
  console.log(`\n### 自動で on にしてよいか（3つ: 悪化0・効いた問題・Claude の確かめ）`);
  // 2026-12-24 #1587 の足し: 守りの関所の1行（種類ごとの問題の数・求める種類・守りが悪くなった組の数）
  console.log(GUARD_IX
    ? `  守りの関所（AUTO_STAGE_GUARD_GATE=${GUARD_GATE}）: 問題の数 ${GUARD_KINDS.map((k) => `${GUARD_KIND_JA[k]} ${GUARD_IX!.counts[k]}`).join("・")}／求める種類 ${guardReq.map((k) => GUARD_KIND_JA[k]).join("・") || "なし"}${GUARD_KINDS.some((k) => !GUARD_IX!.counts[k]) ? `（0問の種類 ${GUARD_KINDS.filter((k) => !GUARD_IX!.counts[k]).map((k) => GUARD_KIND_JA[k]).join("・")}＝求めようがない・問題を作るのは統括役）` : ""}・守りが悪くなった組 ${groups.filter((g) => g.guardWorse?.length).length}`
    : "  守りの関所: 問題の札（scripts/brain-exam/problems.json）が読めない＝働いていない");
  for (const d of decisions) console.log(`- ${d.ok ? "◎" : "・"} ${d.switch}: ${d.why}（組 ${d.groups.join(",")}${d.effect.length ? `・効いた ${d.effect.join(",")}` : ""}）`);

  // 原因を分ける組
  const plan = groups.flatMap((g) => splitPlanLines(g, g.only));
  if (plan.length) {
    console.log(`\n### 原因を分ける組の案（悪化した組・スイッチを1つずつ）`); for (const l of plan) console.log(l);
    if (process.argv.includes("--write-candidates")) {
      const md = arg("md", join(examCacheRoot(), "..", "..", "memory", "night_bundle_candidates.md"));
      appendFileSync(md, `\n## ${new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)} 自動: 悪化した組の原因を分ける組（scripts/audit-night-results.ts・作業員A）\n${plan.join("\n")}\n`);
      console.log(`  → ${md} に足した`);
    }
  }

  // 2026-12-06 作業員L 2代目（統括役の決め）: 影の比べ（本番の会話・直近7日）の判定を1行ずつ。cron は呼ばない・読むだけ・文は A の shadowMorningLine（cron の lines と同じ）
  console.log(`\n### 影の比べ（本番の会話・直近7日・段上げの材料）`);
  let shadowRows: ShadowRunLite[] | null = null; // 2026-12-25 作業員W2（#1704 ④）: 止める候補を効きの外れの入口へ（--apply）
  try {
    const sinceShadow = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const { data: sr, error: se } = await sb.from("shadow_brain_runs").select("switch_name, differs, outcome, created_at, provider").gte("created_at", sinceShadow).eq("marked", true).is("error", null).limit(5000);
    const { data: st } = await sb.from("shadow_targets").select("switch_name, claude_check");
    if (se) console.log(`影の比べ: 読めない（${se.message}）`);
    else { shadowRows = (sr ?? []) as ShadowRunLite[]; for (const l of shadowMorningSection(shadowRows, new Map(((st ?? []) as Array<{ switch_name: string; claude_check: string | null }>).map((t) => [t.switch_name, t.claude_check])))) console.log(l); }
  } catch (e) { console.log(`影の比べ: 読めない（${e instanceof Error ? e.message : String(e)}）`); }

  // 自動で on（既定 off）
  if (process.argv.includes("--apply")) {
    const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const autoOn = String(process.env.AUTO_STAGE_ON_FROM_EXAM ?? "").trim().toLowerCase() === "on";
    const applied: string[] = [], applySkip: { have: string[]; already: string[]; hold: string[]; codeDefault: string[]; shadow: string[]; error: string[] } = { have: [], already: [], hold: [], codeDefault: [], shadow: [], error: [] };
    if (!autoOn) console.log("\n--apply: AUTO_STAGE_ON_FROM_EXAM が on でない＝書かない（既定 off）");
    else {
      const first = String(process.env.AUTO_STAGE_ON_FIRST ?? "pct:10").trim();
      const { data: ex } = await sb.from("rollout_overrides").select("switch_name");
      const have = new Set(((ex ?? []) as Array<{ switch_name: string }>).map((x) => x.switch_name));
      // 2026-12-31 統括役（#2059 (a) の守り・決めは scripts/lib/night-results.ts の autoOnWriteBlock）: 今の段（本番の env → コードの既定）が最初の段と同じか上なら書かない（下げない）
      const prodEnv = readProdEnvCache(join(Q, "prod-env.json"))?.env ?? null;
      const defOf = new Map(STAGED_SWITCHES.map((s) => [s.name, s.defaultStage]));
      // 2027-01-01 統括役（#2183・KB ef2faeff）: 試験で決めがそろっても、本番の影の比べで負けた（減 ≧2 かつ 減 > 増・直近30日）名は書かない
      //   （12/08〜12/29 の影で on の当たりが 増 1・減 29 なのに、試験の悪化0だけで上げていた）。影が読めない時は関所なし＝今まで通り
      const shadowBlocks = shadowGateOf([], await loadShadowHitRows(sb), Date.now()).blocks;
      for (const d of decisions.filter((x) => x.ok)) {
        if (have.has(d.switch)) { applySkip.have.push(d.switch); console.log(`  ${d.switch}: 表に行がもうある＝書かない（rollout-watch か人の決め）`); continue; }
        { const why = autoOnWriteBlock(d.switch, { first, defaultStage: defOf.get(d.switch), prodEnv }); if (why) { applySkip.already.push(d.switch); console.log(`  ${d.switch}: ${why}`); continue; } }
        // 2026-12-23 作業員W2（統括役の頼み⑤・#1481）: 最初の段（pct・yuma）が効かない名（入れ物の外だけで読む等＝settings_reach の赤・要確認）は書かない＝効き目の比べにならない
        const holdWhy = stageUpHold([{ switch_name: d.switch, stage: first }]).get(d.switch) ?? null, viaCode = codeDefaultOnable(holdWhy);
        if (holdWhy && !viaCode) { applySkip.hold.push(d.switch); console.log(`  ${d.switch}: ${first} は効き目が比べられない＝書かない（${holdWhy}）`); continue; }
        { const why = shadowBlocks.get(d.switch); if (why) { applySkip.shadow.push(d.switch); console.log(`  ${d.switch}: 試験はそろったが ${why}＝書かない（#2183）`); continue; } }
        // 2027-01-02 統括役（#2253・KB 180ef0ef）: 3つがそろい、表では効かないがコードの既定で on にできる物＝統括役が既定を all に直す待ち（流れの点検の出口の数が赤で出す＝忘れない）
        if (viaCode) { applySkip.codeDefault.push(d.switch); console.log(`  ${d.switch}: 試験の3つがそろった＝コードの既定で on にする待ち（app/lib/switch-stage.ts の段を all に・${holdWhy}）`); continue; }
        const reason = `試験で自動（悪化0・効いた ${d.effect.join(",")}・Claude の確かめ・組 ${d.groups.join(",")}）`;
        const { error } = await sb.from("rollout_overrides").upsert({ switch_name: d.switch, stage: first, reason, set_by: "auto-stage-on", updated_at: new Date().toISOString() }, { onConflict: "switch_name" });
        if (error) { applySkip.error.push(d.switch); console.log(`  ${d.switch}: 書けない（${error.message}）`); continue; }
        await sb.from("quality_daily").upsert({ day, metric: `auto_stage_on:${d.switch}`, scope: "all", value: 1, n: d.effect.length, detail: { stage: first, groups: d.groups, effect: d.effect }, source: "scripts/audit-night-results.ts（作業員A）" }, { onConflict: "day,metric,scope" });
        applied.push(d.switch);
        console.log(`  ${d.switch}: ${first} で on にした`);
      }
    }
    // 2026-12-29 統括役（台帳 #2059 (b)）: 最後の確かめだけが足りない（no_claude）スイッチに、最後の確かめを1本ずつ人と同じ --add で積む（今晩 JST 22時から・1朝2本まで）。
    //   12/20 から最後の確かめが0本で、効きありのスイッチが毎朝 no_claude で止まっていた。決め方は scripts/lib/final-check-auto.ts（理解の書面もそこ）。止める AUTO_FINAL_CHECK_QUEUE=off（shadow＝案だけ）
    // 2027-01-02 作業員W2（出口の鎖の後ろ半分・統括役 01/02。決め方と理解の書面は scripts/lib/final-check-auto.ts の 2027-01-02 の塊）:
    //   ① 積む前に後の関所（表に行がある・今の段・段が効かない・影で負け・受け持ち表）を見て、止まる物は積まない（お金を使う前に見る）
    //   ② 控え conductor-marks/final-check-refusals.json に 名前・日・回数・訳・次に積み直す日 を残し、次の回に先に積み直す・3回続けば台帳 #2059 に1行
    //   ③ --add の待ちは回の枠（--frame-sec・既定 300＝晩の初め・朝の回は 600）の残りから（最大 240秒）・かかった秒を結果の行に・打ち切りの後は列と断りの控えを見て分ける
    //   ④ 作業ツリーが古ければ積む前に早送り（試験の最中・対の後ろが待つ時はしない）・⑤ 比べられなかった最後の確かめは同じスイッチで2本まで積み直す
    //   止める: AUTO_FINAL_CHECK_QUEUE=off（全部）・FINAL_CHECK_ALIGN=off（④）・FINAL_CHECK_STUCK_LEDGER=off（台帳の行）
    const finMode = finalCheckQueueMode(process.env);
    const finQueued: string[] = [], finRefused: string[] = [];
    const finOut: FinalCheckAddOutcome[] = [];
    let finLedgerLine = "";
    if (finMode !== "off") {
      try {
        const ledgerPath = finalCheckLedgerPath(examCacheRoot());
        const ledger0 = readFinalCheckLedger(ledgerPath);
        const finGroups = [...groups, ...effectGroups];
        const rerun = finalCheckRerunOf(decisions, finGroups);
        const candNames = [...new Set(decisions.filter((d) => (d.code === "no_claude" || rerun.has(d.switch)) && d.effect.length > 0).map((d) => d.switch))];
        const hold = await finalCheckHoldsOf(sb, candNames, gateMode !== "off" ? (sw: string) => dutyGateDecision(switchDutyOf(sw, dutyOpt), gateMode, dutyBase) : null);
        // 1回に積む本数（統括役 01/02 の足し）: まず昼の上限（FINAL_CHECK_DAY_MAX・既定 4）で案を作り、送り先と時刻が決まった後で晩は 2本に切る（越えた案は後回し＝控えへ）
        const fin0 = planFinalChecks({ decisions, groups: finGroups, jobs: readFinalCheckJobs(Q, Date.now() - (FINAL_CHECK_LIMITS.recentDays + 1) * 86_400_000), nowMs: Date.now(), dayJst: day,
          limits: { perMorning: Math.max(FINAL_CHECK_LIMITS.perMorning, finalCheckPerDayMax(process.env, false)) },
          ledger: ledger0, hold: (sw) => hold.get(sw) ?? null, rerun });
        // 本番のブレインの送り先（最後の確かめの入口 llm-test-harness と同じ読み・積む案がある時だけ DB を読む）。OpenAI なら依頼に OpenAI の印＝積む時の関所が
        //   試験の OpenAI の晩の上限（$10・竹内さんの決め d2c52b34）に入れて数える。読めない時は積まない（理由は final-check-auto.finalCheckBrainRouteOf）
        let brain: FinalCheckBrainRoute = "unknown", brainLine = "積む案なし（読まない）";
        if (fin0.plans.length) {
          try {
            const [rd, osp] = await Promise.all([import("./lib/exam-openai-spare-read"), import("./lib/exam-openai-spare")]);
            const bp = osp.planFinalClaudeBrain({ mode: "shadow", ...(await rd.loadFinalBrainFacts(sb as never, process.env, Date.now(), { warm: false })) });
            brain = finalCheckBrainRouteOf(bp.prodOpenai); brainLine = bp.line;
          } catch (e) { brainLine = `読めない（${e instanceof Error ? e.message.slice(0, 80) : String(e)}）`; }
        }
        // 流す時刻（統括役 01/02 の続き②・KB 612ac823）: 送り先が OpenAI の朝の回は今日の昼 12時から1本ずつ（その日の晩の上限に数える）・ほかは今晩 22時から
        const when = brain === "unknown" ? null : finalCheckWhenOf({ nowMs: Date.now(), brain, env: process.env });
        const perRun = finalCheckPerDayMax(process.env, when ? when.night : true);
        const fin: { plans: FinalCheckPlan[]; skips: FinalCheckSkip[] } = brain === "unknown" && fin0.plans.length
          ? { plans: [], skips: [...fin0.skips, ...fin0.plans.map((p) => ({ switch: p.switch, why: `本番のブレインの送り先が読めない＝試験の OpenAI の晩の上限（d2c52b34）に数えられない（${p.label}・${brainLine.slice(0, 80)}）`, defer: true }))] }
          : trimFinalCheckPlans(fin0, perRun);
        if (fin.plans.length || fin.skips.length) console.log(`\n### 最後の確かめを積む（#2059・no_claude のスイッチ・${finMode === "on" ? "積む" : "案だけ"}）`);
        if (fin0.plans.length) console.log(`  本番のブレインの送り先: ${brain === "openai" ? "OpenAI＝依頼に EXAM_BRAIN_PROVIDER=openai（関所が試験の OpenAI の晩の上限 $10 に入れて数える）" : brain === "claude" ? "Claude＝印なし（Claude と DeepSeek の晩の上限で数える）" : "読めない＝積まない"}｜${brainLine.slice(0, 160)}`);
        if (rerun.size) console.log(`  比べられなかった最後の確かめ（積み直しの候補・2本まで）: ${[...rerun].map(([sw, v]) => `${sw}（${v}）`).join("・")}`);
        for (const s of fin.skips) console.log(`  ・ ${s.switch}: 積まない（${s.why}）`);
        if (when && fin.plans.length) console.log(`  流す時刻: ${when.why}・1回に ${perRun}本まで${when.night ? "" : "（昼・FINAL_CHECK_DAY_MAX・越える物は係の晩の上限の関所が断る＝控えに残る）"}`);
        const qa = (x: string) => (/[\s"]/.test(x) ? `"${x.replace(/"/g, '\\"')}"` : x);
        const frameSec = Number(arg("frame-sec", String(FINAL_CHECK_FRAME_SEC_DEFAULT))) || FINAL_CHECK_FRAME_SEC_DEFAULT;
        // ④ 積む前に作業ツリーを揃える（--add の関所「作業ツリーが origin/main より古い」で断られないように・試験の最中と対の後ろが待つ時はしない）
        if (finMode === "on" && fin.plans.length && brain !== "unknown") { const al = alignBeforeFinalChecks(process.cwd()); if (al) console.log(`  ${al}`); }
        for (const p of fin.plans) {
          if (brain === "unknown" || !when) break; // 上で積む案を外している（型のための守り）
          const argv = finalCheckAddArgv(p, { cwd: process.cwd(), notBeforeIso: when.notBeforeIso, night: when.night, brain });
          if (finMode === "shadow") { console.log(`  ◇ ${p.switch}: 積む案 ${p.label}（${p.why}）`); continue; }
          const to = finalCheckAddTimeoutMs({ frameSec, startedMs: T0, nowMs: Date.now() });
          if (to == null) { finOut.push({ switch: p.switch, label: p.label, kind: "deferred", why: `この回の時間の枠（${frameSec}秒）の残りが足りない＝次の回へ`, sec: null }); console.log(`  ⚠ ${p.switch}: 後回し ${p.label}（この回の時間の枠 ${frameSec}秒の残りが足りない＝次の回へ）`); continue; }
          const t1 = Date.now();
          const ra = spawnSync("npx", ["tsx", "--env-file=.env.local", ...argv.map(qa)], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: to });
          const sec = Math.round((Date.now() - t1) / 1000);
          const timedOut = ra.status == null || !!ra.signal || (ra.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
          let seen = finalCheckLabelSeen(queueNamesNow(), p.label), refusal = refusalSince(p.label, t1);
          // 打ち切りの後も --add が生きて依頼か断りを書く事がある（Windows の shell の下の node・12/31 と 01/01 の朝）＝少し待って列と断りの控えを見る
          for (let k = 0; timedOut && !seen && !refusal && k < FINAL_CHECK_ADD_TIMEOUT.waitAfterSec / 2; k++) { sleepMs(2000); seen = finalCheckLabelSeen(queueNamesNow(), p.label); refusal = refusalSince(p.label, t1); }
          const out = finalCheckAddOutcomeOf({ plan: p, status: ra.status, timedOut, stdout: String(ra.stdout ?? ""), stderr: String(ra.stderr ?? ""), sec, queuedFile: seen, refusal });
          finOut.push(out);
          if (out.kind === "queued") finQueued.push(p.label); else finRefused.push(p.label);
          console.log(`  ${out.kind === "queued" ? "◎" : "⚠"} ${p.switch}: ${FINAL_CHECK_KIND_JA[out.kind]} ${p.label}（${out.why}・--add ${sec}秒${timedOut ? `・待ち ${Math.round(to / 1000)}秒で打ち切り` : ""}${out.kind === "queued" ? `・${p.only.length}問・${when.night ? "今晩 22時から" : "今日の昼 12時から1本ずつ"}・${p.why}` : ""}）`);
        }
        // 控え（名前・日・回数・訳・次に積み直す日）: 積んだ物と列・済みにある物は消す・後回しと止めた物は残す・判定から外れた物は閉じる（積む回だけ書く）
        if (finMode === "on") {
          for (const s of fin.skips) {
            if (s.queued) finOut.push({ switch: s.switch, label: finalCheckLabelOf(s.switch, day), kind: "queued", why: s.why, sec: null });
            else if (s.defer) finOut.push({ switch: s.switch, label: finalCheckLabelOf(s.switch, day), kind: "deferred", why: s.why, sec: null });
            else if (s.hold) finOut.push({ switch: s.switch, label: finalCheckLabelOf(s.switch, day), kind: "held", why: s.why, sec: null, ...(s.alert ? { alert: true } : {}) });
          }
          const cand = new Set(candNames);
          const close = Object.values(ledger0.rows).filter((r) => r.state === "open" && !cand.has(r.switch)).map((r) => {
            const d = decisions.find((x) => x.switch === r.switch);
            return { switch: r.switch, why: d ? `判定が ${d.code}（${d.why.slice(0, 80)}）` : "判定に出ない（前の24時間の組に無い）" };
          });
          const ledger1 = mergeFinalCheckOutcomes(ledger0, finOut, { day, nowMs: Date.now(), close });
          const stuck = stuckFinalChecks(ledger1);
          let wrote: string[] = [];
          if (stuck.length && String(process.env.FINAL_CHECK_STUCK_LEDGER ?? "").trim().toLowerCase() !== "off") wrote = await writeFinalCheckStuckLines(sb, stuck, day);
          for (const sw of wrote) ledger1.rows[sw] = { ...ledger1.rows[sw], reported: ledger1.rows[sw].count };
          mkdirSync(dirname(ledgerPath), { recursive: true }); writeFileSync(ledgerPath, JSON.stringify(ledger1, null, 1));
          const rows = Object.values(ledger1.rows);
          finLedgerLine = `控え: 積み直す ${rows.filter((r) => r.state === "open" && FINAL_CHECK_RETRY_KINDS.has(r.kind)).length}・止めた ${rows.filter((r) => r.state === "open" && r.kind === "held").length}・閉じた ${rows.filter((r) => r.state === "closed").length}・台帳へ ${wrote.length}/${stuck.length}`;
          console.log(`  ${finLedgerLine}（conductor-marks/final-check-refusals.json）`);
          for (const r of rows.filter((x) => x.state === "open")) console.log(`    - ${r.switch}: ${FINAL_CHECK_KIND_JA[r.kind]} ${r.count}回（${r.firstDay}〜${r.lastDay}・次に積み直す日 ${FINAL_CHECK_RETRY_KINDS.has(r.kind) ? r.nextDay : "止めた"}）: ${r.why.slice(0, 120)}`);
        }
        // 見張りの1行（記録だけ）: 積んだ・断られた・積まない訳の数と、1本ずつの結果（種類・訳・--add の秒）と控えの数（流れの点検と朝の1枚が同じ行を読める）
        const { error: fe } = await sb.from("quality_daily").upsert({ day, metric: "auto_final_check_queue", scope: "all", value: finQueued.length, n: fin.plans.length + fin.skips.length,
          detail: { mode: finMode, brain, frameSec, when: when ? { night: when.night, notBefore: when.notBeforeIso } : null, queued: finQueued, refused: finRefused, outcomes: finOut.map((x) => ({ switch: x.switch, label: x.label, kind: x.kind, why: x.why.slice(0, 160), sec: x.sec })),
            ledger: finLedgerLine, plans: fin.plans.map((p) => ({ switch: p.switch, label: p.label, only: p.only, ...(p.retry ? { retry: p.retry } : {}), ...(p.rerun ? { rerun: p.rerun } : {}) })), skips: fin.skips }, source: "scripts/audit-night-results.ts（統括役・#2059／作業員W2 01/02）" }, { onConflict: "day,metric,scope" });
        if (fe) console.log(`  最後の確かめの1行を書けない（${fe.message}）`);
      } catch (e) { console.log(`  最後の確かめを積めない（#2059: ${e instanceof Error ? e.message : String(e)}）`); }
    }
    // 2026-12-24 作業員W2（台帳 #1640 ③・統括役「断った訳を毎晩 quality_daily に数で」）: 段上げの on/off と別に、判定の訳の数を毎晩1行（記録だけ・止める AUTO_STAGE_REFUSALS=off）。
    //   14日で判定61本・上がった0本の時に、どこで止まっているか（束だけ・効いた問題0・Claude の確かめがまだ…）を朝の流れの点検（試験の PDCA の A の段）が同じ行で出す
    if (String(process.env.AUTO_STAGE_REFUSALS ?? "").trim().toLowerCase() !== "off") {
      const row = refusalRowOf(day, decisions, { hours, groups: groups.length + effectGroups.length, autoOn, applied, applySkip, ...(cmdPairStat ? { cmdPairs: cmdPairStat } : {}), oneOnly: { read: ones.use.length, switches: oneGroups.map((g) => g.switch), dropped: ones.dropped.map((d) => ({ label: d.label, why: d.why.slice(0, 120) })) } }); // 12/31 #2059 (a): 読んだ対と読まない訳の数／01/02 #2253: 1本だけ on の組
      const { error: re } = await sb.from("quality_daily").upsert(row, { onConflict: "day,metric,scope" });
      console.log(re ? `  断った訳の数を書けない（${re.message}）` : `  断った訳の数（quality_daily ${row.metric}）: 判定 ${row.n}・断った ${row.value}（${row.detail.top}）`);
    }
    // 2027-01-02 作業員W2（竹内さんの決め a172936d・統括役 01/02 の続き③「今日は dry の一覧まで」）: 一部に出したスイッチを本番の数で1段ずつ自動で上げる（pct:10→pct:50→all）一覧。
    //   決め方と理解の書面は scripts/lib/stage-up-auto.ts。候補は毎朝の段上げの候補と同じ読み（runStageUpCandidates）・手で上げた行も同じに見る（今の段の書き手 set_by を残す）。
    //   書くのは朝の回だけ: quality_daily auto_stage_up に毎朝1行（上げる一覧・上げない訳の数・前提）。段の表は 形 on（AUTO_STAGE_UP=on）・見張りが on・朝の回 の3つがそろった時だけ書く（既定 dry＝書かない）
    {
      const suMode = stageUpAutoMode(process.env);
      if (suMode !== "off") {
        try {
          const su = await runStageUpCandidates(sb as never, Date.now());
          const { data: suRows, error: suErr } = await sb.from("rollout_overrides").select("switch_name, stage, set_by");
          if (suErr) throw new Error(`段の表: ${suErr.message}`);
          const { data: wr } = await sb.from("quality_daily").select("day, detail").eq("metric", "watch:rollout").eq("scope", "all").order("day", { ascending: false }).limit(1);
          const w0 = ((wr ?? []) as Array<{ day: string; detail: Record<string, unknown> | null }>)[0];
          const plan = planAutoStageUp(su, { rows: (suRows ?? []) as OverrideRow[], watch: w0 ? { day: String(w0.day).slice(0, 10), detail: w0.detail && typeof w0.detail === "object" ? w0.detail : null } : null, nowMs: Date.now(), mode: suMode });
          console.log(`\n### ${plan.line}`);
          for (const m of plan.moves.slice(0, 20)) console.log(`  - ${m.name}: ${m.from}→${m.to}（${m.hours}時間・今の段の書き手 ${m.by}）`);
          for (const s of plan.skips.filter((x) => x.kind === "worse" || x.kind === "yuma")) console.log(`  ・ ${s.name}: 上げない（${s.why}）`);
          const wrote: string[] = [];
          for (const m of plan.writes) {
            const { error } = await sb.from("rollout_overrides").upsert({ switch_name: m.name, stage: m.to, reason: stageUpAutoReason(m), set_by: STAGE_UP_AUTO_SET_BY, updated_at: new Date().toISOString() }, { onConflict: "switch_name" });
            if (error) console.log(`  ${m.name}: 書けない（${error.message}）`); else { wrote.push(m.name); console.log(`  ${m.name}: ${m.from}→${m.to} に上げた`); }
          }
          if (plan.morning) {
            const { error: qe } = await sb.from("quality_daily").upsert(stageUpAutoQualityRow(day, plan, wrote, "scripts/audit-night-results.ts（作業員W2・a172936d）"), { onConflict: "day,metric,scope" });
            console.log(qe ? `  自動の段上げの1行を書けない（${qe.message}）` : `  自動の段上げ（quality_daily auto_stage_up）: 上げる一覧 ${plan.moves.length}・書いた ${wrote.length}`);
          }
        } catch (e) { console.log(`  自動の段上げの一覧を作れない（${e instanceof Error ? e.message : String(e)}）`); }
      }
    }
    // 2026-12-25 作業員W2（#1704 ②③④）: スイッチごとの効きを quality_daily に（触れた物ごとの switch_effect:<名>・まとめの switch_effect）と、
    //   効きの外れの入口（全部 on の組の効きの外れ・本番の影の比べの止める候補＝遠のいた＞近づいた）を台帳に（題の頭「効きの外れ: 名」で重ねない＝同じ行は次の一手だけ更新）
    if (effectOn && effectAgg) {
      const qRows = switchEffectQualityRows(day, effectAgg, "scripts/audit-night-results.ts（作業員W2・#1704）");
      let qErr = "";
      for (let i = 0; i < qRows.length && !qErr; i += 100) { const { error } = await sb.from("quality_daily").upsert(qRows.slice(i, i + 100), { onConflict: "day,metric,scope" }); if (error) qErr = error.message; }
      console.log(qErr ? `  スイッチごとの効きを書けない（${qErr}）` : `  スイッチごとの効き（quality_daily switch_effect）: ${qRows.length}行`);
    }
    if (effectOn) {
      const stops = shadowRows ? shadowVerdictOf(shadowRows).filter((v) => v.verdict === "stop") : [];
      const exam = effectAgg?.rows ?? [];
      if (stops.length || exam.some((r) => r.verdict === "効きの外れ")) {
        try {
          const { data: ov } = await sb.from("rollout_overrides").select("switch_name, stage");
          const ovs = (ov ?? []) as RolloutOverride[];
          const stageOfName = (sw: string) => stageText(stageOf(sw, {}, ovs, STAGED_SWITCHES.find((s) => s.name === sw)?.defaultStage ?? { kind: "off" }));
          const gaps = effectMissGapsOf({ exam, shadow: stops, stageOf: stageOfName });
          const added = await addFoundGaps(sb, gaps, "audit-night-results（#1704）");
          console.log(`  効きの外れの入口（#1704）: ${gaps.length}本（全部 on の組 ${exam.filter((r) => r.verdict === "効きの外れ").length}・本番の影の止める候補 ${stops.length}）・台帳に新しく ${added.length}行${added.length ? `（#${added.join(",#")}）` : ""}（同じ題の開いた行は次の一手だけ更新）`);
        } catch (e) { console.log(`  効きの外れの入口（#1704）を書けない（${e instanceof Error ? e.message : String(e)}）`); }
      }
    }
  }
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ hours, groups, decisions, plan, skipped, cmdPairs: cmdPairStat, switchEffect: effectAgg ? { line: switchEffectLine(effectAgg), counts: effectAgg.counts, nights: effectAgg.nights, groups: effectGroups.map((g) => g.switch) } : null }, null, 1));
  // L の学びの入口（--from）が読む形: { v: 1, night, results: ExamResultLite[] }（--lessons-out=<ファイル>）
  if (arg("lessons-out")) { writeFileSync(arg("lessons-out"), JSON.stringify({ v: 1, night: new Date(Date.now() + 9 * 3600_000 - 12 * 3600_000).toISOString().slice(0, 10), results: lessonsOut }, null, 1)); console.log(`学びの入口へ: ${arg("lessons-out")}（${lessonsOut.length}組${cmdPairStat ? `・うち作業員の対 ${cmdPairStat.lessons}組（#1661）` : ""}）`); }
  process.exitCode = 0; // process.exit は使わない（Windows の 0xC0000409 の落ち・13330ed0b と同じ）
})().catch((e) => { console.error(e); process.exitCode = 1; });
