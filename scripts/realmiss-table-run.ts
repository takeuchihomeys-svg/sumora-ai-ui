// scripts/realmiss-table-run.ts — 本物の外れの表を毎晩流す（main の組・作った直しを全部 on の組・比べ・半分ずつ）
//
// 2026-12-23 W2（統括役の頼み・竹内さんの決め 12/23 KB a42e7458「試験の物差しは本物の外れの表1つ・毎晩 main と作った直しを全部 on を比べる」・台帳 #1428）:
//   候補の決まりは scripts/lib/realmiss-candidates.ts・比べの決まりは scripts/lib/realmiss-compare.ts（どちらも純関数＋試験）。表は scripts/brain-exam/realmiss-table.json
//   候補はその夜に1回だけ決めてファイルに置き、main の組と全部 on の組で同じ物を使う（<exam-cache>/realmiss-candidates/<JSTの日>.json・--fresh で作り直す）
//   流し方は brain-exam（--stage=auto＝問題の stage（表は draft）・--no-judge＝道だけ・--conv=auto）。道は realmiss-compare が本番の物差しと同じ線で読み直す
//
// 実行（どれも npx tsx --env-file=.env.local の後ろ）:
//   scripts/realmiss-table-run.ts --list [--fresh] [--with-shadow] [--with-provider] [--with-tool] [--also-on=A,B]   候補の一覧（外す物は理由つき）
//     --also-on=A,B: 統括役が決めた名前を全部 on の組に足す（スイッチの一生と段の表に無い上書きの口など・main は =off）。--group・--add-lines にも同じ引数
//   scripts/realmiss-table-run.ts --plan [--write] [--fresh] [--plan-cap-usd=10] [--groups=2] [--repeat-miss=1] [--repeat-added=1] [--repeat-guard=1] [--defer-added]   1晩の組み方（段・順・減らした守り・見込み）
//     --defer-added（2026-12-27 #1707・既定 off）: 足した問題の部（足した問題＋減らさない守り＝組の a の回）を今夜は流さず次の晩へ回す（組み方のファイルの addedDeferred・args にも残り、積む2行にも同じ引数が付く）
//   scripts/realmiss-table-run.ts --group=main [--label=rt-main-MMDD] [組み方の引数] [--kind=miss|guard|added --only=q1,q2|@file --repeat=1] [--dry]
//   scripts/realmiss-table-run.ts --group=on [--label=rt-on-MMDD] [--main=rt-main-MMDD] [--half=ab] …   （main の結果があれば終わりに比べる）
//   scripts/realmiss-table-run.ts --compare --main=<label> --on=<label>
//   scripts/realmiss-table-run.ts --bisect=<on の label> [--levels=9]   悪くなった問題だけで候補を半分ずつ on（他の半分は =off）・1つまで降りる
//   scripts/realmiss-table-run.ts --add-lines [--cwd=<作業ツリー>] [組み方の引数] [--follow-main] [--owner=W2]   今夜の係への積み方（exam-conductor --add の2行・頭に組み方）を出す（既定は積む時の版で2つの組を流す）
//   scripts/realmiss-table-run.ts --auto-gate --json=<file> [--owner=係] [--concurrency=2] [組み方の引数]   係が毎晩自分で積む前の関所（#1707・費用0・LLM なし）。今夜の候補と組み方を書き、
//     測れない問題（審査の事情の網・材料が欠ける見込み）を brain-exam の積む前の関所と同じ関数（exam-net-gate.decideNetGate）で数えて --json= に1つ。終わりの番号 0＝積む・3＝積まない・1＝読めない
// 2026-12-23 夕 W2（統括役の頼み「1晩の上限 $10・上限は上げない」）: 組み方は scripts/lib/realmiss-plan.ts（段は問題ごと・外れ→足した問題→守り・守りは場面ごとに同じ割合で減らし明晩に回す）。
//   組の中は3回の brain-exam（label-m／-a／-g）を順に流し、回ごとに「この組の上限−使った額」を EXAM_MAX_USD に渡す（brain-exam の --only は spec の順に絞るだけ＝1回では順を守れない）
import { createClient } from "@supabase/supabase-js";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { snapshotDay } from "./lib/exam-frozen-input";
import { countsText, decideNearPrep, markNearRan, movePrepResults, nearPrepArgv, nearPrepEnv, nearPrepEnvStrict, nearPrepMaxMin, nearPrepSideName, nearPrepSides, pendingByName, prepLabelOf, prepRanIdsOf, prepSideLine, nearRanVerText, ranFromNotes, readNearRanAt, readPrepOutcome, readPrepRan, withNotesRan, type NearPrepSide, type PrepOutcome, type TableNoteLite } from "./lib/exam-near-prep";
import { examEnvFingerprintVsBase } from "./lib/exam-env-fp"; // 2026-12-31 統括役（#1698）: 表の下ごしらえの env の指紋（子の brain-exam の ENV_FP と同じ関数）
import { decideNearResolve, LEAK_STOP_FILE, pendingCounts } from "./lib/exam-near-hook";
import { examGraph, reach, workingFiles } from "./lib/exam-scope";
import { AIX_TEXT_ENTRIES, assertNoExamTools, candidatesOf, testGatedNear, candTally, dropFingerprint, groupEnv, nameRe, pinStageEnv, readsName, tableStageCheck, withAlsoOn, withParentOffMarks, withTableStages, type CandFacts, type CandIn, type CandOpts, type CandSet, type CandRow, type OverrideRow } from "./lib/realmiss-candidates";
import { decideNetGate, materialNetHits, mergeNetStops, netStopRecsOf, readNetStops, NET_STOPS_FILE, type NetProblem } from "./lib/exam-net-gate";
import { nullGroupsOf, nullGroupsSourceLine, type NullGroup, type NullRow } from "./lib/exam-null-watch";
import { maskProblemScreening } from "./lib/exam-screening-mask";
import { assignSpareProblems, spareModeOf, spareOn as examSpareOn } from "./lib/exam-openai-spare";
import { SPARE_PROBLEMS_ENV, spareProblemsEnvValue } from "../app/lib/exam-spare-problem";
import { nightLabelsOf, REALMISS_GATE_HOLD_CODE, tablePriorityArg, type RealmissGateCounts } from "./lib/realmiss-auto";
import { carryOf, carryOn, carryOutcomeLines, carryOutcomeOf, type CarryOutcome, type CarryPair, type CarryRec } from "./lib/realmiss-carry"; // 2027-01-02 W2（#2297）: 前の晩に消えた問の持ち越し
import { autoAddedPath, mergeAdded } from "./lib/miss-cover-run"; // 2027-01-02 統括役（外れの問題集・KB b3532808）: 自動で結んだ番の名簿
import { fillProblemsFromShared } from "./lib/exam-problems-store"; // 2027-01-02 統括役: 手元に無い問題を共有の置き場から足す
import { partStopOf } from "./lib/realmiss-night"; // 2027-01-02 W2（#2297）: 持ち越しの上限の訳（統括役の 52fe61558 と同じ import の行を触らない）
import { compareGroups, DECISION_TAG_RE, groupMismatchNotes, judgeWorseOf, nightStdOf, reportLines, stdStatusLine, UNCOMPARABLE_FILE, uncomparableLine, uncomparableOf, type ExamRowLite, type SpecLite, type TableRowLite } from "./lib/realmiss-compare";
import { ownerStandardIndex, ownerStandardOn, type OwnerStdIndex } from "./lib/exam-owner-standard"; // 2026-12-30 W2（#1649）
import { FIXED_TAG } from "./lib/realmiss-table"; // 2027-01-01 W2（#2225）: 直した印の外れは回さず先に流す
import { groupCapOfPlan, lastIncludedOf, planFitOn, missCycleText, onCostRatioOf, PLAN_UNIT, planHeadLine, planLines, planNight, prevAddedDeferredOf, queueCapArgsOf, ratioNightsOf, resolvePlanFile, stageWhyOf, type NightPlan, type PlanPart, type PlanProblem, type PlanReplaced, type RatioNightIn } from "./lib/realmiss-plan";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { stageText } from "../app/lib/rollout";
import { SWITCH_PREREQ } from "./lib/exam-env-check"; // 2027-01-02 作業員W1（#2267）: 組の中で効かない子の印（前提の表は1つ）
import { onSwitchesInDir, stagedAllNames } from "./lib/switch-mark-coverage"; // 既定 on の読みの正本
import { buildNightFromResults, nightEffectLine, writeNightEffect } from "./lib/switch-effect-files"; // 2026-12-25 作業員W2（#1704）
import { nightCarryOf, type NightCarry } from "./lib/realmiss-night"; // 2027-01-02 W2（#2297）: 持ち越しの結果の控え
import { halfPathOf } from "./lib/realmiss-candidates"; // 2027-01-02 統括役（#2253・出口の鎖 b）: 半分分けを1本まで深く降ろす道
import { oneLabelOf, oneLineOf, oneProblemsOf, ONE_ONLY_DIR, ONE_RECHECK, recheckIdsOf, type OneProblem, type OneResult } from "./lib/one-only"; // 2027-01-02 統括役（#2253）: 1本だけ on の組
import { hasCompareLine, nightKeyOfLabel, nightLostOf, nightMissRotOf, partMarksOfLog, planNightOf, readRealmissNight, realmissNightLine, realmissNightRecordOf, rebuildFirstLine, rebuildFirstOf, REALMISS_REBUILD_NIGHTS, stdCounted, writeRealmissNight, writeRebuildFirst, type NightRowIn, type NightStd, type RealmissNightRecord } from "./lib/realmiss-night"; // 2026-12-30 W2（#1918 (c)・#1649）

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
/** 統括役が全部 on の組に足す名前（--also-on=A,B・2つの組に同じ引数で渡す＝DROP の指紋がそろう） */
const alsoOnNames = () => arg("also-on").split(",").map((x) => x.trim()).filter(Boolean);
const ALSO_ON_WHY = "統括役が足した（--also-on）";
const TABLE_FILE = "scripts/brain-exam/realmiss-table.json";
const SPEC_FILE = "scripts/brain-exam/spec.json";
/** 手で外す名簿（竹内さん待ちのうち台帳・質問の欄に出ない物）{ 名前: 理由 }。統括役・持ち主が足す */
const HOLD_FILE = "scripts/brain-exam/realmiss-hold.json";
/** 測れない（measured=false）ままなら全部 on の組に入れない名簿 { 名前: 訳 }（2027-01-02 W1・統括役の決め #2267）。測れるようになった名前は候補に戻る */
const UNMEASURED_HOLD_FILE = "scripts/brain-exam/realmiss-unmeasured-hold.json";
/** 表に無い1本ずつの試験の問題（比べに足す・統括役 12/23）{ ids: { id: どの試験か } } */
const ADDED_FILE = "scripts/brain-exam/realmiss-added.json";
/** 足した問題の名簿（git）＋外れの番を自動で結んだ控え（git の外・exam-cache/realmiss-added-auto.json・scripts/lib/miss-cover-run.ts が晩に書く）。2027-01-02 統括役: 外れた番が人の手を待たずに次の晩の組に入る */
const addedFile = (): AddedFile => { const specs = specMap(); return mergeAdded(readJson<AddedFile>(ADDED_FILE), readJson<AddedFile>(autoAddedPath(examCacheRoot())), (id) => specs.has(id)) as AddedFile; };
const RESULTS_DIR = join("scripts", "brain-exam", "results");

const jstDay = (d = new Date()) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
/** 夜の日（JST の正午で区切る＝23時の main と0時過ぎの全部 on が同じ夜・同じ候補・同じ label の日） */
const nightDay = (d = new Date()) => jstDay(new Date(d.getTime() - 12 * 3600_000));
const mmdd = () => nightDay().slice(5).replace("-", "");
const readJson = <T,>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const head = () => { try { return execFileSync("git", ["rev-parse", "--short=9", "HEAD"], { encoding: "utf8" }).trim(); } catch { return "?"; } };
const candFile = () => join(examCacheRoot(), "realmiss-candidates", `${nightDay().replace(/-/g, "")}.json`);

// ─── 候補を集める ──────────────────────────────────────────────────────────
type LifeJson = { at?: string; rows: CandIn[] };
function lifeRows(): { rows: CandIn[]; from: string; at: string | null } {
  const given = arg("life");
  const def = join(examCacheRoot(), "switch-life.json");
  const fresh = (f: string) => { try { return Date.now() - statSync(f).mtimeMs < 20 * 3600_000; } catch { return false; } };
  let f = given || (fresh(def) ? def : "");
  if (!f) {
    f = join(examCacheRoot(), "realmiss-candidates", `switch-life-${Date.now()}.json`);
    mkdirSync(join(examCacheRoot(), "realmiss-candidates"), { recursive: true });
    console.log(`スイッチの一生を作る（scripts/switch-life.ts --json --no-born）…`);
    const r = spawnSyncTsx(["scripts/switch-life.ts", `--json=${f}`, "--no-born"]);
    if (r !== 0 || !existsSync(f)) throw new Error(`スイッチの一生を作れない（終わりの番号 ${r}）`);
  }
  const j = readJson<LifeJson>(f);
  if (!j?.rows?.length) throw new Error(`スイッチの一生が読めない: ${f}`);
  return { rows: j.rows, from: f, at: j.at ?? null };
}
const sbClient = () => { const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null; };
/** 段の表（rollout_overrides）。読めない時は止める（yuma・pct の名前が抜けたまま main を流さない） */
async function overridesOf(): Promise<OverrideRow[]> {
  const sb = sbClient(); if (!sb) throw new Error("段の表を読めない（DB の env が無い）");
  const { data, error } = await sb.from("rollout_overrides").select("switch_name, stage");
  if (error) throw new Error(`段の表を読めない: ${error.message}`);
  return ((data ?? []) as OverrideRow[]).map((r) => ({ switch_name: String(r.switch_name), stage: String(r.stage) }));
}
/**
 * 段階で読む名簿（switch-stage.STAGED_SWITCHES）のうちスイッチの一生に無い物を足す。
 * 2026-12-23 W2: スイッチの一生はコードの既定を stagedOn("NAME", env, 既定) の形で読めず（HOLD_NEW_ARRIVAL_PIERCE・REPLY_NO_UNASKED_PROMISE_DIRECTION 等 41本）、
 *   台帳に名前の無い物は一覧に出ない＝全部 on から抜けていた。名簿の既定で数え、本番で on の物（表の all・本番の env の =on・名簿の既定 all）は足さない
 */
async function registryExtras(lifeNames: ReadonlySet<string>, ovr: ReadonlyArray<OverrideRow>): Promise<{ rows: CandIn[]; note: string }> {
  const prodEnv = readJson<{ env?: Record<string, string> }>(join(examCacheRoot(), "exam-queue", "prod-env.json"))?.env ?? {};
  const table = new Map(ovr.map((o) => [o.switch_name, String(o.stage).trim().toLowerCase()]));
  // 本番の段（rollout.stageOf と同じ順: 表 → <NAME>_STAGE → NAME=on/off → 名簿の既定）
  const prodStage = (x: (typeof STAGED_SWITCHES)[number]): string => {
    const t = table.get(x.name); if (t) return t;
    const st = String(prodEnv[`${x.name}_STAGE`] ?? "").trim().toLowerCase(); if (st) return st;
    const v = String(prodEnv[x.name] ?? "").trim().toLowerCase();
    return v === "on" ? "all" : v === "off" ? "off" : stageText(x.defaultStage);
  };
  const picks = STAGED_SWITCHES.filter((x) => !lifeNames.has(x.name)).map((x) => ({ name: x.name, st: prodStage(x) }))
    .filter((x) => x.st !== "all");
  const led = new Map<string, CandIn["ledger"]>();
  const sb = sbClient();
  if (sb && picks.length) {
    const { data } = await sb.from("work_items").select("id, title, stage, switch_name, exam_result, blocker, next_step").in("switch_name", picks.map((x) => x.name)).limit(1000);
    for (const r of (data ?? []) as Array<NonNullable<CandIn["ledger"]> & { switch_name: string }>) { const p = led.get(r.switch_name); if (!p || r.id > p.id) led.set(r.switch_name, r); }
  }
  const rows: CandIn[] = picks.map((x) => ({ sw: x.name, state: x.st === "off" ? "off" : "段階", staged: x.st, prod: prodEnv[x.name] ?? null, code: "staged", ledger: led.get(x.name) ?? null }));
  return { rows, note: `段階で読む名簿からスイッチの一生に無い ${rows.length}本を足した（本番で on の物は足さない）` };
}
/** 2026-12-24 W1: 試験の係の設定（exam-queue/config.json）の examEnv で入れる名前（スイッチの形の物）＝試験の道具。読めなければ空 */
function examEnvNamesOf(): Set<string> {
  const c = readJson<{ examEnv?: Record<string, string> }>(join(examCacheRoot(), "exam-queue", "config.json"));
  return new Set(Object.keys(c?.examEnv ?? {}).filter((k) => /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(k)));
}
async function ownerAsksOf(names: ReadonlyArray<string>): Promise<{ m: Map<string, string>; note: string }> {
  const m = new Map<string, string>();
  const sb = sbClient();
  if (!sb) return { m, note: "竹内さんへの質問を読めない（DB の env が無い）" };
  const { data, error } = await sb.from("owner_questions").select("id, topic, question, why, source_ref").eq("status", "open").limit(2000);
  if (error) return { m, note: `竹内さんへの質問を読めない（${error.message}）` };
  const qs = (data ?? []) as Array<{ id: string; topic: string | null; question: string | null; why: string | null; source_ref: string | null }>;
  for (const n of names) { const re = nameRe(n); const q = qs.find((x) => re.test(`${x.question ?? ""} ${x.why ?? ""} ${x.source_ref ?? ""} ${x.topic ?? ""}`)); if (q) m.set(n, `${q.id.slice(0, 8)}（${clip(String(q.topic ?? ""), 20)}）`); }
  return { m, note: `竹内さんへの開いた質問 ${qs.length}件を見た` };
}
type CandFile = { at: string; day: string; head: string; life: { from: string; at: string | null }; opts: CandOpts; notes: string[]; tally: Record<string, number>; on: string[]; keepOff: string[]; rows: CandRow[]; table: ReturnType<typeof tableStageCheck>; dropFp: string };
async function gatherCandidates(save: boolean): Promise<CandFile> {
  const opts: CandOpts = { withShadow: flag("with-shadow"), withProvider: flag("with-provider"), withTool: flag("with-tool") };
  const life = lifeRows();
  const ovr = await overridesOf();
  const extra = await registryExtras(new Set(life.rows.map((r) => r.sw)), ovr);
  const ins = withTableStages([...life.rows, ...extra.rows], ovr);
  const names = new Set(ins.filter((r) => r.state === "off" || r.state === "段階" || r.state === "記録だけ").map((r) => r.sw));
  const files = workingFiles(".");
  const g = examGraph(files);
  const examFiles = new Set([...g.brain, ...g.draft]);
  const aixTextFiles = reach(AIX_TEXT_ENTRIES, files);
  const readFiles = new Map<string, string[]>();
  for (const [p, src] of files) {
    if (!(p.startsWith("app/") || p.startsWith("lib/")) || p.includes("__tests__")) continue;
    for (const t of new Set(src.match(/[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+/g) ?? [])) if (names.has(t) && readsName(src, t)) readFiles.set(t, [...(readFiles.get(t) ?? []), p]);
  }
  const subjects = (() => { try { return execFileSync("git", ["log", "-n", "6000", "--format=%h%x09%s"], { encoding: "utf8", maxBuffer: 1 << 26 }).split(/\r?\n/).filter(Boolean).map((l) => { const i = l.indexOf("\t"); return { sha: l.slice(0, i), subject: l.slice(i + 1) }; }); } catch { return []; } })();
  const latestCommit = new Map<string, { sha: string; subject: string }>();
  for (const n of names) { const re = nameRe(n); const c = subjects.find((x) => re.test(x.subject)); if (c) latestCommit.set(n, c); }
  const asks = await ownerAsksOf([...names]);
  const hold = readJson<Record<string, string>>(HOLD_FILE) ?? {};
  for (const [k, v] of Object.entries(hold)) if (!k.startsWith("_") && !asks.m.has(k)) asks.m.set(k, `手で外す名簿（${HOLD_FILE}）: ${v}`);
  // 2026-12-24 W1: 試験の道具の見分け（examEnv の名前・読むファイルで名前の近くに試験の門がある物。名簿 switch-stage.ts は名前が並ぶだけなので見ない）
  const examEnvNames = examEnvNamesOf();
  const testGated = new Map<string, string>();
  for (const [n, ps] of readFiles) for (const p of ps) { if (p === "app/lib/switch-stage.ts") continue; const src = files.get(p); if (src && testGatedNear(src, n)) { testGated.set(n, p); break; } }
  const unmeasuredHold = new Map(Object.entries(readJson<Record<string, string>>(UNMEASURED_HOLD_FILE) ?? {}).filter(([k, v]) => !k.startsWith("_") && String(v ?? "").trim()));
  const facts: CandFacts = { readFiles, examFiles, aixTextFiles, latestCommit, ownerAsks: asks.m, examEnvNames, testGated, unmeasuredHold };
  // 2027-01-02 作業員W1（統括役の決め #2267）: 前提の親が組にも本番の on（一生の on・既定 on）にも無い子に「測れない（親 X が off）」の印だけ（on・keepOff は変えない）
  const insOf = new Map(ins.map((r) => [r.sw, r]));
  const defaultOn = new Set([...onSwitchesInDir("app/lib"), ...stagedAllNames(STAGED_SWITCHES)]);
  const marked = withParentOffMarks(withAlsoOn(candidatesOf(ins, facts, opts), alsoOnNames(), ALSO_ON_WHY), SWITCH_PREREQ, (n) => insOf.get(n)?.state === "on" || defaultOn.has(n));
  const set: CandSet = { rows: marked.rows, on: marked.on, keepOff: marked.keepOff };
  const table = tableStageCheck(ovr, set);
  const parentOffNote = `組の中で効かない子 ${marked.parentOff.length}${marked.parentOff.length ? `（${marked.parentOff.map((d) => `${d.child}←${d.parent}`).join("・")}＝測れないの印だけ）` : ""}`;
  const out: CandFile = { at: new Date().toISOString(), day: nightDay(), head: head(), life: { from: life.from, at: life.at }, opts, notes: [extra.note, asks.note, `コミットの題 ${subjects.length}件を見た`, parentOffNote], tally: candTally(set.rows), on: set.on, keepOff: set.keepOff, rows: set.rows, table, dropFp: dropFingerprint([...set.on, ...set.keepOff]) };
  if (save) { const p = arg("candidates") || candFile(); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(out, null, 1)); }
  return out;
}
async function loadCandidates(): Promise<CandFile> {
  const f = arg("candidates") || candFile();
  if (!flag("fresh") && existsSync(f)) { const j = readJson<CandFile>(f); if (j?.on) { console.log(`候補: ${f}（${j.at.slice(0, 16)} に決めた物・同じ夜は同じ候補）`); return withAlsoOnFile(j); } }
  const j = await gatherCandidates(true); console.log(`候補を決めた: ${arg("candidates") || candFile()}`); return j;
}
/** 候補のファイルに --also-on の名前を足す（足した名前は notes に1行・足す物が無ければそのまま） */
function withAlsoOnFile(j: CandFile): CandFile {
  const add = alsoOnNames().filter((n) => !j.on.includes(n));
  if (!add.length) return j;
  const set = withAlsoOn({ rows: j.rows, on: j.on, keepOff: j.keepOff }, add, ALSO_ON_WHY);
  console.log(`  --also-on: ${add.join(",")} を全部 on の組に足した（main の組は =off）`);
  return { ...j, ...set, tally: candTally(set.rows), notes: [...j.notes, `--also-on で足した: ${add.join(",")}`], dropFp: dropFingerprint([...set.on, ...set.keepOff]) };
}
function printCandidates(c: CandFile) {
  console.log(`■ 候補（${c.day}・HEAD ${c.head}・スイッチの一生 ${c.life.at?.slice(0, 16) ?? "?"}）: ${Object.entries(c.tally).map(([k, v]) => `${k} ${v}`).join("・")}`);
  for (const n of c.notes) console.log(`  ${n}`);
  console.log(`  段の表: yuma ${c.table.yuma.length}・pct ${c.table.pct.length} → 全部 on に ${c.table.inOn.length}・外した ${c.table.excluded.length}・DROP に無い ${c.table.missingFromDrop.length}（DROP ${c.on.length + c.keepOff.length}名・指紋 ${c.dropFp}）`);
  for (const x of c.table.excluded) console.log(`    外した（表の段）: ${x.sw}（${x.cls}）: ${x.why}`);
  const groups = new Map<string, CandRow[]>();
  for (const r of c.rows) { const k = r.include ? (r.measured ? "入れる（測れる）" : "入れる（測れない＝朝の段上げに使わない）") : `外す: ${r.cls}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  for (const [k, rs] of [...groups].sort((a, b) => (a[0].startsWith("外す") ? 0 : 1) - (b[0].startsWith("外す") ? 0 : 1))) {
    console.log(`\n── ${k} ${rs.length} ──`);
    const full = k.startsWith("外す") || flag("all");
    for (const r of full ? rs : rs.slice(0, 40)) console.log(`  ${r.sw}（${r.stage}）: ${r.why}`);
    if (!full && rs.length > 40) console.log(`  …ほか ${rs.length - 40}（--all で全部）`);
  }
}

// ─── 流す ─────────────────────────────────────────────────────────────────
type TableRaw = TableRowLite & { kind: "miss" | "guard"; ai?: string[]; staff?: string[] };
type TableFile = { windows: Record<string, { rows: TableRaw[] }> };
function tableRaw(): TableRaw[] {
  const t = readJson<TableFile>(TABLE_FILE);
  if (!t?.windows) throw new Error(`表が読めない: ${TABLE_FILE}`);
  const byId = new Map<string, TableRaw>();
  // 竹内さんの決めの札（決め:<KB>）は spec の札からも足す（表を作り直す前に spec に付けた札も比べで分けて見る）
  const dec = decisionTagsOf();
  for (const w of Object.keys(t.windows).sort()) for (const r of t.windows[w].rows ?? []) byId.set(r.id, { id: r.id, kind: r.kind, watch: r.watch, scene: r.scene, tags: [...new Set([...(r.tags ?? []), ...(dec.get(r.id) ?? [])])], ai: r.ai ?? [], staff: r.staff ?? [] });
  return [...byId.values()].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "miss" ? -1 : 1));
}
/** spec の札のうち 決め:<KB>（id → 札） */
function decisionTagsOf(): Map<string, string[]> {
  const s = readJson<Array<{ id: string; tags?: string[] }>>(SPEC_FILE) ?? [];
  return new Map(s.map((x) => [x.id, (x.tags ?? []).filter((t) => DECISION_TAG_RE.test(t))] as const).filter(([, t]) => t.length));
}
/** 足す問題の名簿（ids＝id → 足した訳・meta＝表の外の見張りの番の符号: 段の決め（本番の AI の道）と比べの場面に使う） */
type AddedMeta = { watch?: number; scene?: string; ai?: string[]; staff?: string[] };
type AddedFile = { ids?: Record<string, string>; meta?: Record<string, AddedMeta> };
function tableRows(): TableRowLite[] { return tableRaw().map(({ id, kind, watch, scene, tags }) => ({ id, kind, watch, scene, tags })); }
function specMap(): Map<string, SpecLite & { stage?: string; type?: string }> {
  const s = readJson<Array<SpecLite & { stage?: string; type?: string }>>(SPEC_FILE) ?? [];
  return new Map(s.map((x) => [x.id, x]));
}
/** 表に無い1本ずつの試験の問題（kind added・場面は「足す:<型>」） */
function addedRows(): TableRowLite[] {
  const f = addedFile();
  const inTable = new Set(tableRaw().map((r) => r.id)), specs = specMap(), dec = decisionTagsOf();
  const ids = Object.keys(f?.ids ?? {}).filter((id) => !inTable.has(id));
  const missing = ids.filter((id) => !specs.has(id));
  if (missing.length) throw new Error(`足す問題が spec に無い: ${missing.join(",")}`);
  return ids.map((id) => { const m = f?.meta?.[id]; return { id, kind: "added" as const, watch: m?.watch ?? 0, scene: `足す:${m?.scene ?? specs.get(id)?.type ?? "?"}`, tags: ["足した問題", ...(dec.get(id) ?? [])] }; });
}
function onlyIds(): Set<string> | null {
  const v = arg("only"); if (!v) return null;
  const raw = v.startsWith("@") ? readFileSync(v.slice(1), "utf8") : v;
  return new Set(raw.split(/[\s,]+/).filter(Boolean));
}

// ─── 1晩の組み方（realmiss-plan・統括役 12/23「上限 $10 の中に・守りは場面ごとに同じ割合で減らす・減らした守りは明晩に」） ───
type PlanFile = NightPlan & { night: string; at: string; head: string; args: string; /** 2026-12-27 W2（#1707）: main の組が引数の違うファイルを作り直した時の前の引数と時刻 */ replaced?: PlanReplaced };
const planDir = () => join(examCacheRoot(), "realmiss-candidates");
const planFile = (day = nightDay()) => join(planDir(), `${day.replace(/-/g, "")}-plan.json`);
const planArgs = () => ({ capUsd: Number(arg("plan-cap-usd", "10")) || 10, groups: Math.max(1, Number(arg("groups", "2")) || 2), reps: { miss: Math.max(1, Number(arg("repeat-miss", "1")) || 1), added: Math.max(1, Number(arg("repeat-added", "1")) || 1), guard: Math.max(1, Number(arg("repeat-guard", "1")) || 1) }, deferAdded: flag("defer-added") });
/** 組み方の引数の文字列（組み方のファイルの args＝積む2行の cmd に付く組み方の引数・--defer-added は付けた時だけ＝付けない晩は前の版と同じ文字列） */
const planArgsText = (a = planArgs()) => `--plan-cap-usd=${a.capUsd} --groups=${a.groups} --repeat-miss=${a.reps.miss} --repeat-added=${a.reps.added} --repeat-guard=${a.reps.guard}${a.deferAdded ? " --defer-added" : ""}`;
function planProblems(): PlanProblem[] {
  const specs = specMap();
  const rows: PlanProblem[] = [];
  const listed = new Set(Object.keys(addedFile().ids ?? {}));
  for (const r of tableRaw()) { const s = specs.get(r.id); if (!s) throw new Error(`spec に無い問題: ${r.id}`); const w = stageWhyOf({ accept: s.accept, mustNot: s.mustNot ?? [] }, { ai: r.ai, staff: r.staff }); rows.push({ id: r.id, part: r.kind, scene: r.scene, draft: w.draft, why: w.why, ...(r.kind === "guard" && listed.has(r.id) ? { keep: true } : {}), ...(r.kind === "miss" && (r.tags ?? []).includes(FIXED_TAG) ? { fixed: true } : {}) }); }
  // 表の外の見張りの番は名簿の meta に本番の AI とスタッフの符号がある＝表の行と同じに段を決める（無い問題は本番の道が分からない＝null）
  const meta = addedFile().meta ?? {};
  for (const r of addedRows()) { const s = specs.get(r.id)!; const m = meta[r.id]; const w = stageWhyOf({ accept: s.accept, mustNot: s.mustNot ?? [] }, m?.ai || m?.staff ? { ai: m.ai, staff: m.staff } : null); rows.push({ id: r.id, part: "added", scene: r.scene, draft: w.draft, why: w.why }); }
  return rows;
}
function earlierPlans(day = nightDay()): Array<{ night: string; parts?: { guard?: string[]; miss?: string[]; added?: string[] }; addedDeferred?: Array<{ id: string }>; carry?: CarryRec; capDeferred?: Array<{ id: string }> }> {
  if (!existsSync(planDir())) return [];
  const me = `${day.replace(/-/g, "")}-plan.json`;
  return readdirSync(planDir()).filter((f) => /^\d{8}-plan\.json$/.test(f) && f < me).map((f) => readJson<PlanFile>(join(planDir(), f))).filter((p): p is PlanFile => !!p?.night);
}
/**
 * 2026-12-30 W2（#1918 (b)）: 前の晩の2組の外れの回（使った額・結果の行のある問題の数）。控え results/rt-main|on-MMDD[a-z].realmiss.json から（半分ずつの組は数えない）。
 *   晩は控えの組み方のファイルの名前（YYYYMMDD-plan.json）・無ければ控えの時刻の晩。同じ晩に2つの全部 on（rt-on-1224r 等）は新しい控えを先に置く（onCostRatioOf は先の物を使う）
 */
function ratioNights(dir = RESULTS_DIR): RatioNightIn[] {
  const notes: RunNote[] = [];
  try {
    for (const f of readdirSync(dir)) {
      if (!/^rt-(?:main|on)-\d{4}[a-z]?\.realmiss\.json$/.test(f)) continue;
      const n = readJson<RunNote>(join(dir, f));
      if (n) notes.push(n);
    }
  } catch { return []; }
  return ratioNightsOf(notes, (label) => partDoneCount(label, dir), (ms) => nightDay(new Date(ms)));
}
/**
 * 2027-01-02 W2（#2297・親 #2296・KB a8d62af4・統括役 01/02 11時台）: 前の晩に消えた問の持ち越し（決まりは scripts/lib/realmiss-carry.ts）。
 *   前の晩＝一番新しい前の組み方の晩。比べ＝その晩の全部 on の組の比べのファイル（results/<on>.realmiss-compare.json・問ごとの訳）。無い時は
 *   exam-cache/realmiss-uncomparable.json（全部 on の組の名が同じ時だけ・ids だけ＝訳なし・段の違いは数だけ）。どちらも無い＝比べていない＝丸ごと。
 *   晩の控え（realmiss-night/<晩>.json）の lost は訳ごとの数だけ（id が無い）＝問を決めるのには使わない（どちらも uncomparableOf の同じ pairs から）。
 *   組の名は晩の控え（realmiss-night/<晩>.json の labels）・無ければ rt-main|on-MMDD。上限＝その晩の組の控え（<label>.realmiss.json）の回のうち
 *   上限で止まった／流さなかった回の問（組ごと）。その晩の組み方が上限に入らず回した問（capDeferred・#2298 ③）も持ち越す。残高切れの印＝組の口（係の out.log）の「Insufficient Balance」の行の数（並べて残すだけ）。止める: EXAM_REALMISS_CARRY=off
 */
/** 上限で流れなかった問（組の控えの回のうち、止まりが上限の回の問・持ち越しと持ち越しの結果で同じ決め） */
function capIdsOfLabel(label: string): Set<string> {
  const note = readJson<RunNote>(noteFile(label)); const log = queueLogOf(label); const out = new Set<string>();
  for (const p of note?.parts ?? []) if (partStopOf(p, log ? partMarksOfLog(log, p.label) : null) === "cap") for (const id of p.ids ?? []) out.add(id);
  return out;
}
function carryFromPrev(before: ReturnType<typeof earlierPlans>, tonight: ReadonlySet<string>): CarryRec | null {
  if (!carryOn()) return null;
  const prev = [...before].sort((x, y) => x.night.localeCompare(y.night)).pop();
  if (!prev) return null;
  let labels = nightLabelsOf(prev.night) as { main: string; on: string };
  try { const r = readRealmissNight(examCacheRoot(), prev.night); if (r?.labels?.main && r.labels.on) labels = r.labels; } catch { /* 控えが読めない＝名の既定 */ }
  const cmp = readJson<{ pairs?: CarryPair[] }>(compareFile(labels.on));
  const unc = readJson<{ on?: string; ids?: string[]; stage?: number }>(join(examCacheRoot(), UNCOMPARABLE_FILE));
  const balanceOf = (label: string): number | null => { const log = queueLogOf(label); return log === null ? null : (log.match(/Insufficient Balance/g) ?? []).length; };
  const mark = readJson<{ status?: string }>(join(examCacheRoot(), "realmiss-auto", `${prev.night}.json`));
  return carryOf({
    night: prev.night, planned: [...(prev.parts?.miss ?? []), ...(prev.parts?.added ?? []), ...(prev.parts?.guard ?? [])],
    pairs: cmp?.pairs?.length ? cmp.pairs : null,
    uncomparable: unc?.on === labels.on && Array.isArray(unc.ids) ? { ids: unc.ids, stage: Number(unc.stage) || 0 } : null,
    wholeWhy: `比べのファイルが無い（関所で止めた・列から外した・流れていない）${mark?.status ? `・係の印 ${mark.status}` : ""}`,
    prev: prev.carry ?? null, capDeferred: (prev.capDeferred ?? []).map((x) => x.id), tonight, capIds: { main: capIdsOfLabel(labels.main), on: capIdsOfLabel(labels.on) }, balance: { main: balanceOf(labels.main), on: balanceOf(labels.on) },
  });
}
function buildPlan(): PlanFile {
  const a = planArgs();
  const before = earlierPlans();
  const problems = planProblems();
  const carry = carryFromPrev(before, new Set(problems.map((x) => x.id)));
  // 2026-12-30 W2（#1918 (b)）: 上限は main 1 : 全部 on 比（前の3晩の外れの回の1問あたりの額の比の中ほど・無ければ 1.3）で分ける
  const onRatio = onCostRatioOf(ratioNights(), nightDay());
  // 2027-01-01 W2（#2225・統括役 01/01 18時台 ア）: 外れも場面ごとに回す（前の晩の外れの部で「入った最後の晩」・直した印と新しい外れは先に流す）
  const p = planNight({ problems, carry, fitCap: planFitOn(), capUsd: a.capUsd, groups: a.groups, reps: a.reps, lastIncluded: lastIncludedOf(before), deferAdded: a.deferAdded, prevAddedDeferred: prevAddedDeferredOf(before), onRatio, lastMissIncluded: lastIncludedOf(before, "miss"), night: nightDay() });
  return { ...p, night: nightDay(), at: new Date().toISOString(), head: head(), args: planArgsText(a) };
}
/**
 * 今夜の組み方（ファイルが有り引数が同じならそれ＝見てから積んだ物・無ければ同じ引数で作る）
 * 2026-12-27 W2（#1707・統括役 12/27 6時台 ②）: ファイルの引数が今の引数と違う時は黙って使わない（realmiss-plan.choosePlanFile）。
 *   rebuild（main の組）は今の引数で作り直し、書く時は上書きして replaced に前の引数と時刻を残す。ほか（全部 on の組・--plan・--add-lines・--auto-gate）は
 *   ファイルに従う。どちらも ⚠ の1行を note で返す（main・全部 on の組は控え <label>.realmiss.json の planNote にも残す）
 */
function loadPlan(write: boolean, o: { rebuild?: boolean } = {}): { plan: PlanFile; path: string; made: boolean; note: string | null } {
  const f = planFile();
  const have = !flag("fresh") ? readJson<PlanFile>(f) : null;
  const r = resolvePlanFile<PlanFile>(have, planArgsText(), buildPlan, o);
  if (r.made && write) { mkdirSync(planDir(), { recursive: true }); writeFileSync(f, JSON.stringify(r.plan, null, 1)); }
  return { plan: r.plan, path: f, made: r.made, note: r.note };
}
function printPlan(p: PlanFile, path: string, written: boolean) {
  for (const l of planLines(p)) console.log(l);
  const per = (k: PlanPart) => p.est.byPart[k].draftRuns / Math.max(1, p.reps[k]);
  console.log(`  下書きの問題 ${p.draftIds.length}（外れ ${per("miss")}・足した ${per("added")}・守り ${per("guard")}）`);
  if (p.guards.deferred.length) console.log(`  明晩に回す守り: ${p.guards.deferred.map((x) => x.id).join(",")}`);
  if (p.missRot?.deferred.length) console.log(`  次の晩に回す外れ（#2225）: ${p.missRot.deferred.map((x) => x.id).join(",")}`);
  if (p.addedDeferred?.length) console.log(`  次の晩に回す足した問題（--defer-added）: ${p.addedDeferred.map((x) => x.id).join(",")}`);
  console.log(`  組み方のファイル: ${path}${written ? "（今夜の物）" : "（書いていない＝--write で今夜の物にする）"}・${p.args}`);
}

function quoteWin(a: string) { return process.platform === "win32" && /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a; }
function tsxArgv(argv: string[]): string[] { return ["tsx", ...(existsSync(".env.local") ? ["--env-file=.env.local"] : []), ...argv]; }
function spawnTsx(argv: string[], env: NodeJS.ProcessEnv): Promise<number | null> {
  const child = spawn(process.platform === "win32" ? "npx.cmd" : "npx", tsxArgv(argv).map(quoteWin), { cwd: process.cwd(), shell: process.platform === "win32", env, stdio: "inherit" });
  return new Promise((res) => child.on("close", (c) => res(c)));
}
function spawnSyncTsx(argv: string[]): number | null {
  try { execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", tsxArgv(argv).map(quoteWin), { cwd: process.cwd(), shell: process.platform === "win32", stdio: "inherit" }); return 0; } catch (e) { return (e as { status?: number }).status ?? 1; }
}
/** 1回の brain-exam で使った額（<label>.cost.json の呼んだ分＋判定）。読めなければ null */
function spentOf(label: string): number | null {
  const c = readJson<{ total?: { realUsd?: number }; judge?: { usd?: number } }>(join(RESULTS_DIR, `${label}.cost.json`));
  if (!c) return null;
  return (Number(c.total?.realUsd) || 0) + (Number(c.judge?.usd) || 0);
}
type PartKey = "m" | "a" | "g" | "x";
type PartRun = { key: PartKey; label: string; ids: string[]; draftIds: string[]; exit: number | null; spentUsd: number | null; estUsd: number; capUsd: number | null; skipped?: string; /** 2026-12-24 W2（#1669）: 全部の問題に結果の行がある */ completed?: boolean; /** 2026-12-30 W2（#1918 (b)）: 結果の行のある問題の数（前の版の控えには無い＝読む時は結果の行から数える） */ done?: number | null; /** 2026-12-30 W2（#1918 (c)）: 止まりの訳（realmiss-night.partStopOf） */ stop?: string };
type RunNote = { label: string; root: string; group: "main" | "on"; half: string | null; main: string | null; ids: string[]; on: string[]; offN: number; dropFp: string; stageOverridden: string[]; candidates: string; plan: string | null; parts: PartRun[]; head: string; at: string; repeat: number; endedAt?: string; exit?: number | null; /** 2026-12-24 W2（#1669）: 全部の回が完走（終わりの番号 1 がテストの歯止めだけ） */ completed?: boolean; /** 2026-12-24 W2（#1669 ②）: 写しの日（main と全部 on で揃える） */ snapDay?: string; /** 2026-12-25 W2（#1698）: 近い番の頼みの下ごしらえ */ prep?: PrepNote; /** 2026-12-25 W2（#1680 ③）: OpenAI の余りの名簿 */ spare?: SpareNote; /** 2026-12-27 W2（#1707）: 組み方のファイルの引数が積んだ引数と違った時の ⚠ の1行（main は作り直し・全部 on はファイルに従う） */ planNote?: string };
/** 2026-12-25 W2（#1698）: 下ごしらえの控え（env ごとの回・解き・解いた後に残った頼み）。朝の1行（realmiss-uncomparable.json）にも出す */
/** 2026-12-25 W2（#1680 ③）: OpenAI の余りの送り先の名簿（問題ごと・main の組の頭で1回決め、全部 on の組は main の控えの名簿をそのまま使う） */
type SpareNote = { ids: string[]; skipped: string[]; netN: number; estCalls: number; maxCalls: number; groups: number; line: string; gate: string | null; at: string; from: "main" | "main の控え" | "無し" };
type PrepNote = { day: string; mode: string; total: number; unran: number; run: boolean; sides: Array<{ side: NearPrepSide; label: string; asked: number; secs: number; code: number | null; timedOut: boolean; envFp?: string; marked?: number } & PrepOutcome>; envStrict?: boolean; unranBySide?: Partial<Record<NearPrepSide, number>>; resolve?: string; leftover?: Record<string, number>; stopped?: string };
const noteFile = (label: string) => join(RESULTS_DIR, `${label}.realmiss.json`);
const compareFile = (label: string) => join(RESULTS_DIR, `${label}.realmiss-compare.json`);
const PART_NAME: Record<PartKey, string> = { m: "外れ", a: "足した問題", g: "守り", x: "選んだ問題" };

/** 2026-12-25 W2（#1698 ③）: 表の控え（results/*.realmiss.json）を全部（数えに要る所だけ） */
function readTableNotes(): TableNoteLite[] {
  try { return readdirSync(RESULTS_DIR).filter((f) => f.endsWith(".realmiss.json")).map((f) => readJson<TableNoteLite>(join(RESULTS_DIR, f))).filter((x): x is TableNoteLite => !!x); } catch { return []; }
}
/** 漏れの番人が立っているか（係と同じ置き場・EXAM_NEAR_LEAK_GUARD=off で越える） */
const leakStopped = () => existsSync(join(examCacheRoot(), "exam-queue", LEAK_STOP_FILE)) && String(process.env.EXAM_NEAR_LEAK_GUARD ?? "").trim().toLowerCase() !== "off";
/** 2026-12-25 W2（#1698 ①）: 鍵が要る読みの頼みを今解く（係の nearResolveHook と同じ決め・同じ台本・同じ鍵のある env） */
function resolveNearNow(): string {
  const snap = join(examCacheRoot(), "db-snapshot");
  const cfgEnv = readJson<{ nearResolveEnv?: string }>(join(examCacheRoot(), "exam-queue", "config.json"))?.nearResolveEnv ?? null;
  const d = decideNearResolve({ job: { runner: "brain-exam" }, counts: pendingCounts(snap), configEnv: cfgEnv, env: process.env, envExists: (p) => existsSync(p) });
  if (!d.run) return `解かない（${d.why}）`;
  const t0 = Date.now();
  // shell: true は引数を空白でつなぐ＝パスの空白（竹内 悠馬）を引用符で包む（係と同じ）
  const r = spawnSync("npx", ["tsx", `"--env-file=${d.envPath}"`, "scripts/exam-near-resolve.ts"], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: 10 * 60_000, env: process.env });
  const out = String(r.stdout ?? "");
  const errTail = r.status !== 0 ? (String(r.stderr ?? "").trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] ?? "").slice(0, 160) : "";
  const last = out.trim().split(/\r?\n/).filter((l) => l.startsWith("鍵が要る読みの控え")).pop() ?? `終わりの番号 ${r.status}${r.error ? `・${r.error.message}` : ""}${errTail ? `・${errTail}` : ""}`;
  return `頼み ${d.total}・日 ${d.days.join(",")}・${Math.round((Date.now() - t0) / 1000)}秒: ${last.slice(0, 200)}`;
}
/** 下ごしらえの1回を流す（長さの上限・係の止めるファイルは「次の問題の前で止める」ファイルに移す＝片付けはいつも通り） */
async function spawnPrep(argv: string[], env: NodeJS.ProcessEnv, capMs: number): Promise<{ code: number | null; timedOut: boolean; outerStop: boolean }> {
  const stopFile = join(tmpdir(), `near-prep-stop-${process.pid}-${Date.now()}`);
  const outer = String(env.EXAM_STOP_FILE ?? "").trim();
  const t0 = Date.now();
  let timedOut = false, outerStop = false;
  const tick = setInterval(() => {
    try {
      if (existsSync(stopFile)) return;
      if (outer && existsSync(outer)) { outerStop = true; writeFileSync(stopFile, "outer"); return; }
      if (Date.now() - t0 > capMs) { timedOut = true; writeFileSync(stopFile, "cap"); }
    } catch { /* 次の拍で */ }
  }, 15_000);
  try { return { code: await spawnTsx(argv, nearPrepEnv(env, { stopFile }) as NodeJS.ProcessEnv), timedOut, outerStop }; }
  finally { clearInterval(tick); try { unlinkSync(stopFile); } catch { /* 作っていない */ } }
}
/** 下ごしらえの1つの env（組の env と同じ作り＝groupEnv＋段の固定＋写しの日）。side が組と同じなら組の子の env の写し。2026-12-31 統括役（#1698）: 指紋もこれで計る（流す env と数える env を1つに） */
function prepSideEnvOf(o: { group: "main" | "on"; side: NearPrepSide; cand: CandFile; childEnv: NodeJS.ProcessEnv; snapDay: string }): NodeJS.ProcessEnv {
  if (o.side === o.group) return { ...o.childEnv };
  const g = groupEnv({ group: o.side, set: o.cand });
  const env: NodeJS.ProcessEnv = { ...process.env, ...g.env };
  pinStageEnv(env as Record<string, string | undefined>, g.on, g.off);
  env.EXAM_DB_SNAPSHOT_DAY = o.snapDay;
  return env;
}
/**
 * 2026-12-31 統括役（#1698）: env の指紋。子の brain-exam が印に書く ENV_FP と同じ関数（examEnvFingerprintVsBase・試験の道具 EXAM_*／LLM_* は指紋に入らない＝下ごしらえの回と本番の脚で同じ）。
 *   12/30 の候補（20261230.json）と下敷きで組み直すと main 26c197be1b・全部 on 5a660071e1 で、脚と下ごしらえの meta の指紋と同じだった。計れない時は null（版だけで数える今まで通り）
 */
function prepSideFpOf(env: NodeJS.ProcessEnv): string | null {
  try { return examEnvFingerprintVsBase(env as Record<string, string | undefined>).hash; } catch { return null; }
}
/** 2026-12-31 統括役（#1698）: 下ごしらえで流れた問題に、その env の指紋と版で印を置く（brain-exam の印と同じ形・書けなかった問題は数えない）。置けた数 */
function markPrepRan(snapRoot: string, day: string, ids: readonly string[], m: { label: string; head: string | null; envFp: string; keyedBy?: Readonly<Record<string, number>> }): number {
  let n = 0;
  for (const id of ids) if (markNearRan(snapRoot, day, id, { label: m.label, keyedMiss: Math.max(0, Number(m.keyedBy?.[id]) || 0), head: m.head, envFp: m.envFp })) n++;
  return n;
}
/**
 * 2026-12-25 作業員W2（#1698 ①・KB c0d680dc）: 近い番の頼みの下ごしらえ。env ごとに LLM を呼ばない回（brain-exam・probe・録らない）で、その日に流れていない問題を流して頼みを作り、
 *   結果のファイルを results/near-prep/ へ移し（results/*.jsonl を全部読む監査に stub の答えを混ぜない）、最後に1回解く。
 *   main の組は main の env → 全部 on の env（全部 on の候補が足す読みもある・2つの組と同じ groupEnv）。全部 on の組（main の後でも流れていない問題がある時だけ）は自分の env。
 *   漏れの番人が立ったら組を止める（係と同じ）。返り: 止めた訳（無ければ null）
 *   2026-12-31 統括役（#1698）: env ごとに数えた時（unranBySide）はその env で流れていない問題だけ流し、結果の行がある問題に env の指紋で印を置く（fpBySide・下ごしらえの行は失敗の行＝brain-exam は印を置かない）
 */
async function runNearPrep(o: { group: "main" | "on"; label: string; cand: CandFile; childEnv: NodeJS.ProcessEnv; snapDay: string; snapRoot: string; unran: string[]; sides: NearPrepSide[]; draftIds: ReadonlySet<string>; prep: PrepNote; save: () => void; unranBySide?: Partial<Record<NearPrepSide, string[]>>; fpBySide?: Partial<Record<NearPrepSide, string>>; head?: string | null }): Promise<string | null> {
  o.prep.run = true;
  const envOf = (side: NearPrepSide): NodeJS.ProcessEnv => prepSideEnvOf({ group: o.group, side, cand: o.cand, childEnv: o.childEnv, snapDay: o.snapDay });
  for (const side of o.sides) {
    const ids = o.unranBySide?.[side] ?? o.unran; // 2026-12-31 統括役（#1698）: env ごとに数えた時はその env で流れていない問題だけ
    if (!ids.length) continue;
    const label = prepLabelOf(o.label, side);
    const t0 = Date.now();
    const r = await spawnPrep(nearPrepArgv({ label, ids, draftIds: ids.filter((id) => o.draftIds.has(id)) }), envOf(side), nearPrepMaxMin(process.env, ids.length) * 60_000); // 2026-12-27 W2（#1698 頼み3）: 長さの上限を問題の数に合わせる（12/25・12/26 は 93問を 45分で切られ main の env で 53・57問だけ）
    const secs = Math.round((Date.now() - t0) / 1000);
    const out = readPrepOutcome(RESULTS_DIR, label);
    // 2026-12-31 統括役（#1698）: 結果の行がある問題に印（この env の指紋・版）。結果のファイルを移す前に読む
    const fp = o.fpBySide?.[side];
    const ran = typeof fp === "string" ? readPrepRan(RESULTS_DIR, label) : null;
    const marked = ran && typeof fp === "string" ? markPrepRan(o.snapRoot, o.snapDay, prepRanIdsOf(ids, ran.ids), { label, head: o.head ?? null, envFp: fp, keyedBy: ran.keyedBy }) : null;
    const mv = movePrepResults(RESULTS_DIR, label, { keepCost: (out.realUsd ?? 0) > 0 });
    console.log(`  ${prepSideLine(side, out, { secs, code: r.code, timedOut: r.timedOut, asked: ids.length })}${mv.moved.length ? `・結果のファイル ${mv.moved.length}本を results/near-prep/ へ` : ""}${mv.kept.length ? `・results に残した ${mv.kept.join(",")}` : ""}${marked !== null ? `・流れた印 ${marked}問（env の指紋 ${fp || "なし"}）` : ""}`);
    o.prep.sides.push({ side, label, asked: ids.length, secs, code: r.code, timedOut: r.timedOut, ...out, ...(typeof fp === "string" ? { envFp: fp } : {}), ...(marked !== null ? { marked } : {}) });
    o.save();
    if (r.outerStop) { o.prep.stopped = "止めるファイル"; o.save(); return "係の止めるファイル（EXAM_STOP_FILE）"; }
  }
  o.prep.resolve = resolveNearNow();
  o.prep.leftover = pendingByName(o.snapRoot, o.snapDay);
  console.log(`  下ごしらえの後の解き: ${o.prep.resolve}・解いた後に残った頼み（この日）: ${countsText(o.prep.leftover)}`);
  o.save();
  if (leakStopped()) { o.prep.stopped = "漏れの番人"; o.save(); return `漏れの番人（exam-cache/exam-queue/${LEAK_STOP_FILE} を確かめて消す・係と同じ・EXAM_NEAR_LEAK_GUARD=off で越える）`; }
  return null;
}

/**
 * 2026-12-25 作業員W2（#1680 ③）: OpenAI の余りの送り先の名簿。main の組＝関所（exam-openai-spare-read.runExamSpareGate・DB は使用額の集計だけ）→ 網に当たる問題（積む前の関所と同じ
 *   materialNetHits＝場面の文・条件の欄〈伏せの表の後〉・前の回の網の止まり）を組み方の順に → assignSpareProblems（2組分）。全部 on の組＝main の控えの名簿（無ければ空＝main と同じく回さない）。
 *   EXAM_OPENAI_SPARE が on でなければ null（子に名簿を渡さない＝今まで通り）
 */
async function spareAssignFor(o: { group: "main" | "on"; ids: string[]; repsOf: (id: string) => number; draftIds: ReadonlySet<string>; childEnv: NodeJS.ProcessEnv; mainNote: RunNote | null; label: string; dry: boolean }): Promise<SpareNote | null> {
  const env = o.childEnv as Record<string, string | undefined>;
  if (!examSpareOn(env)) return null;
  const at = new Date().toISOString();
  const none = (line: string): SpareNote => ({ ids: [], skipped: [], netN: 0, estCalls: 0, maxCalls: 0, groups: 2, line, gate: null, at, from: "無し" });
  if (o.group === "on") {
    if (!o.mainNote) return o.dry ? null : none("OpenAI の余り（問題ごとの送り先）: main の組の控えが読めない＝全部 on の組も OpenAI に回さない（網に当たれば止まる）");
    const m = o.mainNote.spare;
    if (!m) return none(`OpenAI の余り（問題ごとの送り先）: main の組（${o.mainNote.label}）は名簿なしで流れた＝全部 on の組も OpenAI に回さない（main と同じ）`);
    const list = m.ids.length ? `（${m.ids.slice(0, 12).join(",")}${m.ids.length > 12 ? ` ほか ${m.ids.length - 12}` : ""}）` : "";
    return { ...m, at, from: "main の控え", line: `OpenAI の余り（問題ごとに決まった送り先・main の組 ${o.mainNote.label} と同じ名簿）: ${m.ids.length}問${list}・関所は main の組の頭で1回（回数 ${m.maxCalls}・2組分の見込み ${m.estCalls}）` };
  }
  let maxCalls = 0, gate: string;
  if (spareModeOf(env) === "off") { maxCalls = Math.max(0, Math.floor(Number(env.EXAM_OPENAI_SPARE_MAX_CALLS ?? "0")) || 0); gate = `関所なし（EXAM_OPENAI_SPARE_GATE=off・人が書いた回数 ${maxCalls}）`; }
  else if (o.dry) gate = "（--dry: 関所の使用額を読まない＝回数 0 で数える）";
  else {
    const sb = sbClient();
    if (!sb) gate = "関所を読めない（DB の env が無い）＝回数 0";
    else { const { runExamSpareGate } = await import("./lib/exam-openai-spare-read"); const g = await runExamSpareGate(sb as never, env, Date.now(), o.label); gate = g.line; maxCalls = g.apply ? g.maxCalls : 0; }
  }
  const np = readNetProblems(new Set(o.ids));
  const hit = new Set(materialNetHits(np.probs, { history: readNetStops(join(examCacheRoot(), NET_STOPS_FILE)) }).map((h) => h.id));
  const a = assignSpareProblems({ netIds: o.ids.filter((id) => hit.has(id)), repsOf: o.repsOf, draftIds: o.draftIds, maxCalls, groups: 2 });
  return { ids: a.ids, skipped: a.skipped, netN: a.netN, estCalls: a.estCalls, maxCalls: a.maxCalls, groups: a.groups, gate, at, from: "main",
    line: `${a.line}${np.error ? `（⚠ problems.json を読めない: ${np.error.slice(0, 80)}＝網を数えられない）` : ""}\n  関所: ${gate}` };
}

async function runGroup(o: { group: "main" | "on"; label: string; root?: string; half?: string; parts: Array<{ key: PartKey; ids: string[] }>; draftIds: ReadonlySet<string>; repsOf: Readonly<Record<string, number>>; capUsd: number; mainLabel: string | null; cand: CandFile; candPath: string; planPath: string | null; planNote?: string | null; /** 2026-12-30 W2（#1918 (b)）: 見込みの倍率（全部 on の組＝組み方の比・既定 1） */ estScale?: number; /** 2027-01-02 統括役（#2253）: 比べる元の答案の名＝要求が同じ段はその答えを使う（brain-exam の --baseline・入力の差）。1本だけ on の組 */ baseline?: string; /** 控えを別の名に書く（確かめ直しの回が初めの回の控えを消さない） */ noteLabel?: string }): Promise<number | null> {
  // 2026-12-24 W1: 前の晩の候補のファイルを読み直す時も、試験の道具が組に入っていたら止める（rt-main-1223 で main だけブレインが null になった形）
  assertNoExamTools(o.cand, { examEnvNames: examEnvNamesOf() });
  if (o.cand.table?.missingFromDrop?.length) throw new Error(`段の表の yuma・pct の名前が DROP に無い（main で表の段のまま on になる）: ${o.cand.table.missingFromDrop.join(",")}`);
  const { env, on, off } = groupEnv({ group: o.group, set: o.cand, half: o.half });
  const fp = dropFingerprint(env.EXAM_STAGE_TABLE_DROP.split(","));
  const childEnv: NodeJS.ProcessEnv = { ...process.env, ...env };
  const stageOverridden = pinStageEnv(childEnv as Record<string, string | undefined>, on, off);
  const specs = specMap();
  const ids = o.parts.flatMap((p) => p.ids);
  const missing = ids.filter((id) => !specs.has(id));
  if (missing.length) throw new Error(`spec に無い問題: ${missing.join(",")}`);
  const repOf = (id: string) => Math.max(1, o.repsOf[id] ?? 1);
  const scale = typeof o.estScale === "number" && Number.isFinite(o.estScale) && o.estScale > 0 ? o.estScale : 1;
  const estOf = (xs: string[]) => scale * xs.reduce((s, id) => s + repOf(id) * (o.draftIds.has(id) ? PLAN_UNIT.draft : PLAN_UNIT.brain), 0);
  const envCap = Number(process.env.EXAM_MAX_USD);
  const groupCap = Number.isFinite(envCap) && envCap > 0 ? Math.min(envCap, o.capUsd) : o.capUsd;
  console.log(`■ 本物の外れの表 ${o.group === "main" ? "main の組（候補も外した物も全部 =off）" : `全部 on の組${o.half ? `（半分 ${o.half}）` : ""}`}: ${o.label}`);
  console.log(`  問題 ${ids.length}（${o.parts.filter((p) => p.ids.length).map((p) => `${PART_NAME[p.key]} ${p.ids.length}`).join("→")}・下書き ${ids.filter((id) => o.draftIds.has(id)).length}）・on ${on.length}・off ${off.length}（どれも EXAM_STAGE_TABLE_DROP・${on.length + off.length}名・指紋 ${fp}＝main と全部 on で同じ）${stageOverridden.length ? `・上書きした _STAGE ${stageOverridden.length}（${clip(stageOverridden.join(","), 80)}）` : ""}`);
  if (o.cand.table) console.log(`  段の表: yuma ${o.cand.table.yuma.length}・pct ${o.cand.table.pct.length}（全部 on の候補に ${o.cand.table.inOn.length}・外した ${o.cand.table.excluded.length}${o.cand.table.excluded.length ? `＝${o.cand.table.excluded.map((x) => `${x.sw}（${x.cls}）`).join("・")}` : ""}）`);
  console.log(`  見込み $${estOf(ids).toFixed(2)}（exam-brain.UNIT_USD: ブレイン $${PLAN_UNIT.brain.toFixed(3)}・下書き $${PLAN_UNIT.draft.toFixed(3)}${scale !== 1 ? `×比 ${scale}` : ""}）・この組の上限 $${groupCap.toFixed(2)}（回ごとに残りを EXAM_MAX_USD に渡す）${o.planPath ? `・組み方 ${o.planPath}` : ""}`);
  if (o.half && on.length <= 12) console.log(`  on の名前: ${on.join(",")}`);
  // 2026-12-24 作業員W2（#1669 ②・積む前の関所）: 全部 on の組は main の組が終わって結果がある時だけ流す（main が材料の関所で止まった・落ちた晩に on だけ約 $4.5 を使わない）
  let mainNote: RunNote | null = null;
  if (o.group === "on" && o.mainLabel && !flag("dry")) {
    const w = await mainGroupReady(o.mainLabel);
    if (!w.ok) { console.log(`  全部 on の組（${o.label}）: 流さない（$0・${w.why}）`); return 3; }
    mainNote = w.note;
  }
  // 写しの日を main と全部 on で揃える（写しの日は JST 4:00 で区切る＝main が 4:00 前・on が 4:00 後だと on は鍵が要る読みの控えが全部無い日を読む）
  const snapDay = (childEnv.EXAM_DB_SNAPSHOT_DAY ?? "").trim() || mainNote?.snapDay || (mainNote?.at ? snapshotDay(Date.parse(mainNote.at)) : snapshotDay(Date.now()));
  childEnv.EXAM_DB_SNAPSHOT_DAY = snapDay;
  console.log(`  写しの日: ${snapDay}（${o.group === "on" ? "main の組と同じ" : "全部 on の組もこの日を読む"}）`);
  // 2026-12-25 作業員W2（#1680 ③・統括役 12/25 4時「審査の事情で止まる問題は問題ごとに決まった送り先（main と on で同じ）で OpenAI へ」）:
  //   OpenAI の余りの送り先の名簿は main の組の頭で1回決め（余りの関所＋網に当たる問題を組み方の順に・2組分の見込み）、全部 on の組は main の控えの名簿をそのまま使う。
  //   子（brain-exam）は名簿の問題の回の全部の呼び出しを OpenAI の余りで答える（app/lib/exam-spare-problem.ts）。EXAM_OPENAI_SPARE=on の時だけ（既定 off＝網に当たれば両方で止まる）
  const spare = await spareAssignFor({ group: o.group, ids, repsOf: repOf, draftIds: o.draftIds, childEnv, mainNote, label: o.label, dry: flag("dry") });
  if (spare) { childEnv[SPARE_PROBLEMS_ENV] = spareProblemsEnvValue(spare.ids); console.log(`  ${spare.line}`); }
  // 2026-12-25 作業員W2（#1698 ①③・KB c0d680dc）: 表の問題のうち、この写しの日に一度も流れていない問題を数える（印 near-ran ＋表の控え）。
  //   多ければ（EXAM_NEAR_PREP_MIN 問以上）main と全部 on の回の前に LLM を呼ばない回で頼みを作って解く（scripts/lib/exam-near-prep.ts）。--dry でも数えて出す
  const snapRoot = join(examCacheRoot(), "db-snapshot");
  const headNow = head(); // #1698 の2つ目（12/27）: 今の版で流れた回だけ数える（前の版の印・控えで下ごしらえを飛ばさない・版が読めない時は今まで通り）
  const nearAt = withNotesRan(readNearRanAt(snapRoot, snapDay, ids, { head: headNow }), ranFromNotes(readTableNotes(), snapDay, headNow));
  // 2026-12-31 統括役（#1698・#1983・流れの点検 exam_matmiss_one_leg 12/30 の晩 27問）: env ごとに数える（係の依頼の下ごしらえと同じ nearPrepEnvStrict・既定 合わせる）。
  //   印の env の指紋が合う回だけ「流れた」（表の控えは env を持たないので数えない）。指紋が計れない env がある時と EXAM_NEAR_PREP_ENV=off の時は今まで通り（版だけ・表の控えも）。
  //   12/30 の晩: 同じ日に rf1771 の off／on で流れた 15問を版だけで「流れた」とし、表の env の鍵が要る読みが欠けた（rt-main-1230-m 2問・rt-on-1230-m 14問・-a 1問）
  const wantSides: NearPrepSide[] = o.group === "main" ? nearPrepSides(process.env) : ["on"];
  const fpBySide: Partial<Record<NearPrepSide, string>> = {};
  for (const s of wantSides) { const v = prepSideFpOf(prepSideEnvOf({ group: o.group, side: s, cand: o.cand, childEnv, snapDay })); if (v !== null) fpBySide[s] = v; }
  const envStrict = nearPrepEnvStrict(process.env) && wantSides.every((s) => typeof fpBySide[s] === "string");
  const atBySide = envStrict ? wantSides.map((s) => ({ s, at: readNearRanAt(snapRoot, snapDay, ids, { head: headNow, envFp: fpBySide[s] ?? null, envStrict: true }) })) : [];
  const prepVer = envStrict ? atBySide.map((x) => `${nearPrepSideName(x.s)}: ${nearRanVerText(x.at, ids)}`).join("／") : nearRanVerText(nearAt, ids);
  const prepD = decideNearPrep({ ids, ran: nearAt.ran, day: snapDay, group: o.group, env: process.env, ver: prepVer, ...(envStrict ? { ranBySide: Object.fromEntries(atBySide.map((x) => [x.s, x.at.ran])) as Partial<Record<NearPrepSide, ReadonlySet<string>>> } : {}) });
  console.log(`  ${prepD.line}`);
  const note: RunNote = { snapDay, label: o.label, root: o.root ?? o.label, group: o.group, half: o.half ?? null, main: o.mainLabel, ids, on, offN: off.length, dropFp: fp, stageOverridden, candidates: o.candPath, plan: o.planPath, parts: [], head: head(), at: new Date().toISOString(), repeat: Math.max(1, ...ids.map(repOf)), ...(o.planNote ? { planNote: o.planNote } : {}), ...(spare ? { spare } : {}) };
  const prepNote: PrepNote = { day: snapDay, mode: prepD.mode, total: prepD.total, unran: prepD.unran.length, run: false, sides: [], envStrict, ...(prepD.unranBySide ? { unranBySide: Object.fromEntries(Object.entries(prepD.unranBySide).map(([k, xs]) => [k, (xs ?? []).length])) as Partial<Record<NearPrepSide, number>> } : {}) };
  note.prep = prepNote; // 同じ物（runNearPrep が足した分も控えに書かれる）
  mkdirSync(RESULTS_DIR, { recursive: true });
  const save = (extra: Partial<RunNote> = {}) => writeFileSync(noteFile(o.noteLabel ?? o.label), JSON.stringify({ ...note, ...extra }, null, 1));
  save();
  if (flag("dry")) { console.log("  （--dry: 流さない）"); return 0; }
  if (prepD.run) {
    const stop = await runNearPrep({ group: o.group, label: o.label, cand: o.cand, childEnv, snapDay, snapRoot, unran: prepD.unran, sides: prepD.sides, draftIds: o.draftIds, prep: prepNote, save, unranBySide: prepD.unranBySide, fpBySide, head: headNow });
    if (stop) { save({ endedAt: new Date().toISOString(), exit: 5, completed: false }); console.log(`  この組は流さない（${stop}）`); return 5; }
  }
  let spent = 0, worst: number | null = 0;
  for (const p of o.parts) {
    if (!p.ids.length) continue;
    const sub = `${o.label}-${p.key}`;
    const dIds = p.ids.filter((id) => o.draftIds.has(id));
    const est = estOf(p.ids);
    const left = groupCap - spent;
    const run: PartRun = { key: p.key, label: sub, ids: p.ids, draftIds: dIds, exit: null, spentUsd: null, estUsd: Math.round(est * 1e4) / 1e4, capUsd: Math.round(left * 1e4) / 1e4 };
    if (left <= 0.001) { run.skipped = `この組の上限 $${groupCap.toFixed(2)} に届いた（使った額 $${spent.toFixed(3)}）`; note.parts.push(run); save(); console.log(`  ${PART_NAME[p.key]}（${sub}）: 流さない（${run.skipped}）`); continue; }
    const rf = join(process.cwd(), RESULTS_DIR, `${sub}.reps.json`);
    writeFileSync(rf, JSON.stringify(Object.fromEntries(p.ids.map((id) => [id, repOf(id)]))));
    // 段は問題ごと: 全部ブレイン（--stage=brain）＋下書きの問題だけ --draft-ids（realmiss-plan.stageWhyOf）
    const argv = ["scripts/brain-exam.ts", `--label=${sub}`, `--only=${p.ids.join(",")}`, "--stage=brain", ...(dIds.length ? [`--draft-ids=${dIds.join(",")}`] : []), "--no-judge", `--repeat=${Math.max(1, ...p.ids.map(repOf))}`, `--reps-file=${rf}`, "--conv=auto", ...(o.baseline ? [`--baseline=${o.baseline}`] : [])];
    console.log(`  ${PART_NAME[p.key]}（${sub}）: ${p.ids.length}問・下書き ${dIds.length}・見込み $${est.toFixed(2)}・上限 $${left.toFixed(2)}`);
    const code = await spawnTsx(argv, { ...childEnv, EXAM_MAX_USD: left.toFixed(4) });
    const got = spentOf(sub);
    spent += got ?? est;
    run.exit = code; run.spentUsd = got;
    // 2026-12-24 作業員W2（#1669）: 終わりの番号 1 は「テストの歯止めで止めた呼び出しがあった」でも出る（llm-test-harness）＝結果の行が全部の問題にあれば完走
    run.completed = partCompleted(sub, p.ids);
    run.done = partDoneCount(sub); // 2026-12-30 W2（#1918 (b)）: 結果の行のある問題の数（次の晩の比の分母・無ければ null）
    note.parts.push(run); save();
    console.log(`  ${PART_NAME[p.key]} の終わり: ${code}・使った額 ${got == null ? `読めない（見込み $${est.toFixed(2)} で数える）` : `$${got.toFixed(3)}`}・この組の合計 $${spent.toFixed(3)}`);
    if (code !== 0 && worst === 0) worst = code;
    if (code !== 0 && run.completed) console.log(`  ${PART_NAME[p.key]}: 完走（終わりの番号 ${code}＝テストの歯止めで止めた呼び出しあり・全部の問題に結果の行がある＝比べに使う・止まった回は失敗として数えない）`);
  }
  // 終わった印（比べる側が「main がまだ途中」「途中で止まった」を見分ける・groupMismatchNotes）
  const ran = note.parts.filter((x) => !x.skipped);
  const completed = ran.length > 0 && ran.length === note.parts.length && ran.every((x) => x.completed);
  save({ endedAt: new Date().toISOString(), exit: worst, completed });
  // 完走した組は 0 を返す（係の「失敗あり」にしない・各回の番号は控えの parts に残る）
  return completed ? 0 : worst;
}
/**
 * 2026-12-24 W2（#1669 ②）: main の組が終わって結果があるか。控えが無い＝流れていない（止める）・終わりの印が無い＝途中（流す役が2本の時）→ 終わるまで待つ
 *   （REALMISS_MAIN_WAIT_MIN 既定 300分）。控えが REALMISS_MAIN_STALE_MIN（既定 180分）書かれていなければ落ちたとみて止める（回の境目ごとに書く）
 */
async function mainGroupReady(mainLabel: string): Promise<{ ok: true; note: RunNote } | { ok: false; why: string }> {
  const maxMin = Math.max(0, Number(process.env.REALMISS_MAIN_WAIT_MIN ?? "300") || 0);
  const staleMin = Math.max(1, Number(process.env.REALMISS_MAIN_STALE_MIN ?? "180") || 180);
  const t0 = Date.now();
  let noted = false;
  for (;;) {
    const f = noteFile(mainLabel);
    const n = readJson<RunNote>(f);
    if (!n) return { ok: false, why: `main の組 ${mainLabel} の控え（${f}）が無い＝main が流れていない（材料の関所で止まった・積まれていない）` };
    if (n.endedAt) return readResults(mainLabel).length ? { ok: true, note: n } : { ok: false, why: `main の組 ${mainLabel} の結果の行が0＝比べられない` };
    let ageMin = 0;
    try { ageMin = (Date.now() - statSync(f).mtimeMs) / 60_000; } catch { /* 読めない時は待つ */ }
    if (ageMin >= staleMin) return { ok: false, why: `main の組 ${mainLabel} に終わりの印が無く、控えが ${Math.round(ageMin)}分 書かれていない＝落ちたとみる` };
    if ((Date.now() - t0) / 60_000 >= maxMin) return { ok: false, why: `main の組 ${mainLabel} が ${maxMin}分待っても終わらない` };
    if (!noted) { noted = true; console.log(`  main の組 ${mainLabel} がまだ途中＝終わるまで待つ（最大 ${maxMin}分・控えが ${staleMin}分書かれなければ落ちたとみる）`); }
    await new Promise((r) => setTimeout(r, 60_000));
  }
}
/** 2026-12-24 W2（#1669）: 回の全部の問題に結果の行があるか（brain-exam は失敗の問題も error 付きで1行残す・途中で落ちた回は行が足りない） */
/** 回の結果の行のある問題（ファイルが無い・読めない＝null） */
function partDoneIds(label: string, dir = RESULTS_DIR): Set<string> | null {
  const f = join(dir, `${label}.jsonl`);
  if (!existsSync(f)) return null;
  const got = new Set<string>();
  try { for (const l of readFileSync(f, "utf8").split(/\r?\n/)) { if (!l.trim()) continue; try { const r = JSON.parse(l) as { id?: string }; if (r.id) got.add(r.id); } catch { /* 途中の行 */ } } } catch { return null; }
  return got;
}
function partCompleted(label: string, ids: readonly string[]): boolean {
  const got = partDoneIds(label);
  if (!ids.length || !got) return false;
  return ids.every((id) => got.has(id));
}
/** 2026-12-30 W2（#1918 (b)）: 回の結果の行のある問題の数（結果のファイルが無い＝0・読めない＝null） */
function partDoneCount(label: string, dir = RESULTS_DIR): number | null {
  if (!existsSync(join(dir, `${label}.jsonl`))) return 0;
  return partDoneIds(label, dir)?.size ?? null;
}
/** 2026-12-24 W2（#1669）: 組（label と回ごとの label-m/-a/-g/-x）で鍵が要る読みが欠けた問題（brain-exam の <label>.matmiss.json・無ければ空） */
function readMatMiss(label: string): Set<string> {
  const out = new Set<string>();
  for (const lb of [label, ...(["m", "a", "g", "x"] as const).map((k) => `${label}-${k}`)]) {
    const j = readJson<{ byProblem?: Record<string, number> }>(join(RESULTS_DIR, `${lb}.matmiss.json`));
    for (const [id, n] of Object.entries(j?.byProblem ?? {})) if (id !== "?" && n > 0) out.add(id);
  }
  return out;
}
/** 結果（組の label と回ごとの label-m/-a/-g/-x を合わせる） */
function readResults(label: string): ExamRowLite[] {
  const out: ExamRowLite[] = [];
  for (const lb of [label, ...(["m", "a", "g", "x"] as const).map((k) => `${label}-${k}`)]) {
    const f = join(RESULTS_DIR, `${lb}.jsonl`);
    if (!existsSync(f)) continue;
    for (const l of readFileSync(f, "utf8").split(/\r?\n/)) { if (!l.trim()) continue; try { out.push(JSON.parse(l) as ExamRowLite); } catch { /* 途中の行 */ } }
  }
  return out;
}
/** 2026-12-25 W2（#1698 ⑤）: 組（label と回ごとの label-m/-a/-g/-x）の鍵が要る読みの欠けの回（名前ごと・<label>.matmiss.json の keyed） */
function readMatMissKeyed(label: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const lb of [label, ...(["m", "a", "g", "x"] as const).map((k) => `${label}-${k}`)]) {
    const j = readJson<{ keyed?: Record<string, number> }>(join(RESULTS_DIR, `${lb}.matmiss.json`));
    for (const [k, n] of Object.entries(j?.keyed ?? {})) if (n > 0) out[k] = (out[k] ?? 0) + n;
  }
  return out;
}
/** 係の置き場（exam-cache/exam-queue/results・係が組の口 <label>.out.log を書く所）。道はここの1か所（queueLogOf と readNullGroups が同じ道を読む） */
const queueResultsDir = () => join(examCacheRoot(), "exam-queue", "results");
/**
 * 2026-12-25 作業員W2（#1669 ②）: 組の口（<label>.out.log・無ければ回ごとの label-m/-a/-g/-x）の行を exam-null-watch.parseNullRows で読む（網の止まり・区分だけ・語と本文は残さない）。
 *   係は組ごとに1つの口に書く（回ごとの口は無い）＝組の口があればそれだけ読む（重ねて数えない）
 * 2026-12-30 作業員W2（台帳 #2122）: 置き場は結果の置き場（RESULTS_DIR）→係の置き場の順（exam-null-watch.nullGroupsOf）。係は口を係の置き場にだけ書くので、
 *   結果の置き場だけを読んでいた比べは係で流した rt-* の 13脚（12/23〜12/29）で網の止まりを全部読めていなかった（読んだ置き場は比べの頭の1行に出す）
 */
function readNullGroups(label: string): NullGroup[] {
  return nullGroupsOf(label, (dir, lb) => { const f = join(dir === "results" ? RESULTS_DIR : queueResultsDir(), `${lb}.out.log`); return existsSync(f) ? readFileSync(f, "utf8") : null; });
}
const netStopIdsOf = (gs: ReadonlyArray<{ rows: ReadonlyArray<NullRow> }>) => new Set(gs.flatMap((g) => g.rows.filter((r) => r.screenStop).map((r) => r.id)));
/** 手元の problems.json から問題を読み、伏せの表を当てる（網の数え用・無い問題は数に出す）。係の関所と網の止まりの控えが同じ読み方をする */
function readNetProblems(ids: ReadonlySet<string>): { probs: NetProblem[]; error: string | null } {
  try {
    // 手元に無い問題（ほかの作業の場所で足した物・01/02 は spec 741問のうち107問）は共有の置き場から足して読む＝「問題が無い」を測れない数に入れない。書き足しは試験の本体（brain-exam の loadProblems）がする
    const local = JSON.parse(readFileSync(join("scripts", "brain-exam", "problems.json"), "utf8")) as Array<NetProblem & { id: string }>, specs = readJson<Array<{ id: string }>>(SPEC_FILE) ?? [];
    const all = fillProblemsFromShared(specs as unknown as Array<Record<string, unknown>>, local as unknown as Array<Record<string, unknown>>, { addMissing: (id) => ids.has(id) }).problems as unknown as Array<NetProblem & { id: string }>;
    return { probs: all.filter((p) => ids.has(p.id)).map((p) => maskProblemScreening(p)), error: null };
  } catch (e) { return { probs: [], error: e instanceof Error ? e.message : String(e) }; }
}
/** 比べの1問（比べの結果の pairs・比べのファイルの pairs）から晩の控えの1問 */
const nightRowsOfPairs = (pairs: ReadonlyArray<{ id: string; scene?: string; kind?: string; main?: unknown; on?: unknown; move?: string }>): NightRowIn[] =>
  pairs.map((p) => ({ id: p.id, scene: p.scene ?? "（場面なし）", kind: p.kind ?? "?", main: !!p.main, on: !!p.on, comparable: p.move !== "比べられない" }));
/** 係の out.log（exam-cache/exam-queue/results/<label>.out.log・係で流した組だけある） */
const queueLogOf = (label: string): string | null => { try { return readFileSync(join(queueResultsDir(), `${label}.out.log`), "utf8"); } catch { return null; } };
/** 片方の組に結果が無い時の比べの1問（今夜流した問題・その組の結果の行の有る無し・比べに使えない） */
function rowsWithoutCompare(mn: RunNote | null, got: { main: ReadonlySet<string>; on: ReadonlySet<string> }): NightRowIn[] {
  const ran = new Set(mn?.ids ?? []);
  let table: TableRowLite[] = [];
  try { table = [...tableRows(), ...addedRows()]; } catch { /* 表が読めない＝場面なし */ }
  const byId = new Map(table.map((t) => [t.id, t]));
  const ids = ran.size ? [...ran] : table.map((t) => t.id);
  return ids.map((id) => ({ id, scene: byId.get(id)?.scene ?? "（場面なし）", kind: byId.get(id)?.kind ?? "?", main: got.main.has(id), on: got.on.has(id), comparable: false }));
}
/**
 * 2026-12-30 W2（#1918 (c)・統括役 12/30 13時台）: 晩ごとの控え（exam-cache/realmiss-night/<晩>.json）を書く。表の全部を比べた時だけ（--only の一部・半分ずつは書かない）。
 *   晩は main の控えの組み方のファイルの名前・無ければ組の名前の月日。比べたは両脚がそろい比べに使えた問題だけ（realmiss-night.realmissNightRecordOf）。書けなくても比べは止めない
 */
// 2027-01-02 統括役（#2296・KB a8d62af4）: lost＝比べられなかった問題の訳ごとの数（比べの口の uncomparableOf）を控えに残す＝朝の見張りが晩ごとに消えた訳を読む
function writeNightRecord(mainLabel: string, onLabel: string, rows: NightRowIn[], mn: RunNote | null, on2: RunNote | null, from: "run" | "compare" = "run", std: NightStd | null = null, lost: ReturnType<typeof nightLostOf> = null, carry: NightCarry | null = null): RealmissNightRecord | null {
  try {
    const key = planNightOf(mn?.plan) ?? nightKeyOfLabel(mainLabel, nightDay());
    if (!key) { console.log(`  （晩の控えを書けない: 晩が分からない ${mainLabel}）`); return null; }
    const logs = { main: queueLogOf(mainLabel), on: queueLogOf(onLabel) };
    const rec = realmissNightRecordOf({
      key, at: new Date().toISOString(), from, labels: { main: mainLabel, on: onLabel }, rows,
      parts: { main: mn?.parts ?? [], on: on2?.parts ?? [] },
      marksOf: (g, label) => { const t = logs[g]; return t ? partMarksOfLog(t, label) : null; },
      doneOf: (label) => partDoneCount(label), unitBrainUsd: PLAN_UNIT.brain, std,
      lost, // 2027-01-02 統括役（#2296）: 比べられなかった問題の訳ごとの数
      carry, // 2027-01-02 W2（#2297）: 持ち越しの結果（流れの点検の why に要）
      // 2027-01-01 W2（#2225）: 組み方の回す外れと一回り（流れの点検の1行に出す・前の版の組み方は無い）
      missRot: nightMissRotOf((mn?.plan ? readJson<PlanFile>(mn.plan) : null)?.missRot),
    });
    console.log(`  晩の控え（#1918）: ${realmissNightLine(rec)} → ${writeRealmissNight(examCacheRoot(), rec)}`);
    return rec;
  } catch (e) { console.log(`  （晩の控えを書けない: ${String(e).slice(0, 120)}）`); return null; }
}
/**
 * 2026-12-30 W2（#1649・統括役 12/30 16時台「同じ守りで参考の悪化が3晩続いたら、作り直しの先頭に上げる」）: 今の晩とその前の晩の控えから作り直しの先頭を決めて
 *   exam-cache/realmiss-night/rebuild-first.json に書く（晩ごとに上書き・空でも書く）。竹内さんの基準で数えた晩だけ（止めた・札が読めない晩は書かない）。書けなくても比べは止めない
 */
function rebuildFirstAfter(rec: RealmissNightRecord): { ids: string[]; nights: string[]; why: string | null } | null {
  if (!stdCounted(rec.std)) return null;
  try {
    const keys = [rec.key];
    for (let i = 1; i < REALMISS_REBUILD_NIGHTS; i++) { const t = Date.parse(`${keys[i - 1]}T00:00:00Z`) - 86_400_000; keys.push(new Date(t).toISOString().slice(0, 10)); }
    const r = rebuildFirstOf([rec, ...keys.slice(1).map((k) => readRealmissNight(examCacheRoot(), k))]);
    console.log(`  ${rebuildFirstLine(r)} → ${writeRebuildFirst(examCacheRoot(), r, new Date().toISOString())}`);
    return r;
  } catch (e) { console.log(`  （作り直しの先頭を書けない: ${String(e).slice(0, 120)}）`); return null; }
}
/**
 * 2026-12-30 W2（#1649）: 竹内さんの基準の読み口（W1 の札の表 writer-labels.json と今の problems.json を1回だけ読む・段上げの門 audit-night-results と同じ ownerStandardIndex）。
 *   止めた（AUTO_STAGE_OWNER_STANDARD=off）・表が無い・読めない時は ix なし＝全部の問題で判定する（比べの頭の1行に訳）
 */
let ownerIxMemo: { on: boolean; readable: boolean; builtAt: string | null; ix: OwnerStdIndex | null } | null = null;
function ownerIx(): { on: boolean; readable: boolean; builtAt: string | null; ix: OwnerStdIndex | null } {
  if (ownerIxMemo) return ownerIxMemo;
  const on = ownerStandardOn();
  if (!on) return (ownerIxMemo = { on, readable: false, builtAt: null, ix: null });
  try {
    const lf = join("scripts", "brain-exam", "writer-labels.json");
    const labels: unknown = existsSync(lf) ? JSON.parse(readFileSync(lf, "utf8")) : null;
    const probs = labels ? (JSON.parse(readFileSync(join("scripts", "brain-exam", "problems.json"), "utf8")) as Array<{ id: string } & Record<string, unknown>>) : [];
    const ix = ownerStandardIndex(labels, probs);
    return (ownerIxMemo = { on, readable: ix.readable, builtAt: ix.builtAt, ix: ix.readable ? ix : null });
  } catch { return (ownerIxMemo = { on, readable: false, builtAt: null, ix: null }); }
}
/**
 * 2026-12-30 W2（#1918 (c)）: 前の晩の控えを作る（--night-backfill=MMDD,…・既定は書かない＝--write で書く・LLM 0・DB 0）。
 *   その晩の全部 on の組の out.log に比べの行が無い晩（比べを別の時に回した）は読めない（12/23 は 15427行目に比べの行がある＝緑）。比べのファイルがあればその pairs・
 *   片方の組に結果が無い晩（12/29）は結果の行から。--results=<dir> で控えと結果の置き場（既定 scripts/brain-exam/results）
 */
function nightBackfill(list: string, write: boolean) {
  const dir = arg("results") || RESULTS_DIR;
  const rd = <T,>(f: string) => readJson<T>(join(dir, f));
  const idsOf = (label: string) => { const s = new Set<string>(); for (const lb of [label, ...["m", "a", "g", "x"].map((k) => `${label}-${k}`)]) for (const id of partDoneIds(lb, dir) ?? []) s.add(id); return s; };
  for (const d of list.split(",").map((x) => x.trim()).filter(Boolean)) {
    const mainLabel = `rt-main-${d}`, onLabel = `rt-on-${d}`;
    const mn = rd<RunNote>(`${mainLabel}.realmiss.json`), on2 = rd<RunNote>(`${onLabel}.realmiss.json`);
    const key = planNightOf(mn?.plan) ?? nightKeyOfLabel(mainLabel, nightDay());
    if (!key) { console.log(`${d}: 晩が分からない`); continue; }
    const onLog = queueLogOf(onLabel), mainLog = queueLogOf(mainLabel);
    const cmp = rd<{ pairs?: Array<{ id: string; scene?: string; kind?: string; main?: unknown; on?: unknown; move?: string }>; at?: string }>(`${onLabel}.realmiss-compare.json`);
    const unreadable = !mn || !on2 ? `控え（${!mn ? mainLabel : onLabel}.realmiss.json）が無い`
      : !onLog ? `${onLabel}.out.log が無い（係で流していない）`
      : !hasCompareLine(onLog) ? `比べの行が ${onLabel}.out.log に無い（比べは別の時に回した＝その晩の流れの数ではない）` : null;
    const rows = unreadable ? [] : cmp?.pairs?.length ? nightRowsOfPairs(cmp.pairs) : rowsWithoutCompare(mn, { main: idsOf(mainLabel), on: idsOf(onLabel) });
    const rec = realmissNightRecordOf({
      key, at: cmp?.at ?? on2?.endedAt ?? on2?.at ?? new Date().toISOString(), from: "backfill", labels: { main: mainLabel, on: onLabel }, rows,
      parts: { main: mn?.parts ?? [], on: on2?.parts ?? [] },
      marksOf: (g, label) => { const t = g === "main" ? mainLog : onLog; return t ? partMarksOfLog(t, label) : null; },
      doneOf: (label) => partDoneCount(label, dir), unitBrainUsd: PLAN_UNIT.brain, unreadable,
    });
    console.log(`${realmissNightLine(rec)}${write ? ` → ${writeRealmissNight(examCacheRoot(), rec)}` : "（--write が無い＝書かない）"}`);
  }
}
function compareAndPrint(mainLabel: string, onLabel: string, only?: Set<string> | null, opts: { morning?: boolean; recordFrom?: "run" | "compare" } = {}) {
  const main = readResults(mainLabel), on = readResults(onLabel);
  if (!main.length || !on.length) {
    console.log(`比べられない（結果が無い: main ${main.length}行・on ${on.length}行）`);
    // 2026-12-30 W2（#1918 (c)）: 片方の組に結果が無い晩（12/29 の全部 on 0行）も控えを書く＝比べた 0（赤）
    if (opts.morning) { const mn0 = readJson<RunNote>(noteFile(mainLabel)); writeNightRecord(mainLabel, onLabel, rowsWithoutCompare(mn0, { main: new Set(main.map((r) => r.id)), on: new Set(on.map((r) => r.id)) }), mn0, readJson<RunNote>(noteFile(onLabel)), opts.recordFrom); }
    return null;
  }
  const mn = readJson<RunNote>(noteFile(mainLabel)), on2 = readJson<RunNote>(noteFile(onLabel));
  // 2026-12-27 W2（#1707）: 組み方のファイルの引数が積んだ引数と違った組（main は作り直した・全部 on はファイルに従った）を比べの頭に出す
  for (const [g, n] of [["main", mn], ["全部 on", on2]] as const) if (n?.planNote) console.log(`  ${g} の組: ${n.planNote}`);
  // 比べるのは今夜流した問題だけ（組み方で明晩に回した守りは「流れなかった」に数えない）
  const ran = new Set(mn?.ids ?? []);
  const table = [...tableRows(), ...addedRows()].filter((t) => (!only || only.has(t.id)) && (!ran.size || ran.has(t.id)));
  const mm = groupMismatchNotes(mn, on2);
  for (const l of mm.notes) console.log(l);
  // 2026-12-25 作業員W2（#1680 ③）: OpenAI の余りで測った問題（main と全部 on で同じ送り先＝その問題の全部の呼び出しを OpenAI）
  const spareIds = mn?.spare?.ids ?? [];
  if (mn?.spare) console.log(`  OpenAI の余りで測った問題（main と全部 on で同じ送り先）: ${spareIds.length}${spareIds.length ? `（${spareIds.slice(0, 20).join(",")}${spareIds.length > 20 ? " ほか" : ""}）` : ""}${mn.spare.skipped.length ? `・回数の外 ${mn.spare.skipped.length}（両方で網に当たれば止まる）` : ""}`);
  const nullMain = readNullGroups(mainLabel), nullOn = readNullGroups(onLabel);
  console.log(nullGroupsSourceLine({ main: nullMain, on: nullOn }));
  // 2026-12-30 W2（#1649・竹内さんの決め c6366918・統括役 12/30 16時台の OK）: 判定は竹内さんの基準（参考＝従業員の送信・分からない問題は判定に入れない・全部の問題は7晩並べる）
  const os = ownerIx();
  console.log(stdStatusLine({ on: os.on, readable: os.readable, builtAt: os.builtAt, stale: os.ix?.counts.stale, noLabel: os.ix?.counts.noLabel }));
  const rep = compareGroups({ table, specs: specMap(), main, on, matMiss: { main: readMatMiss(mainLabel), on: readMatMiss(onLabel) }, netStop: { main: netStopIdsOf(nullMain), on: netStopIdsOf(nullOn) }, ownerOf: os.ix ? os.ix.of : null });
  const nstd = nightStdOf(rep, { on: os.on, readable: os.readable, labelsAt: os.builtAt });
  for (const l of reportLines(rep, { main: mainLabel, on: onLabel })) console.log(l);
  // 2026-12-25 作業員W2（#1669 ②）: 網の止まりの控え（exam-cache/${NET_STOPS_FILE}）を両方の組の口から書く＝次の晩の積む前の関所（brain-exam・係）が DB の文で止まる問題を前の回の止まりで数える。
  //   今の材料の欄（場面の文・条件の欄・伏せた後）で当たる問題は field 付き＝前の回の止まりでは数えない（伏せの表に足せば外れる）。表の全部を比べた時だけ。
  //   欄の印は今の版の伏せの表で付ける＝2つの組が今の版で流れた時だけ書く（版が違う口を後から比べ直すと、新しく伏せた問題の止まりを DB の文と取り違える）
  const curHead = head();
  const sameHead = !!mn?.head && !!on2?.head && mn.head === curHead && on2.head === curHead;
  if (opts.morning && !sameHead) console.log(`  網の止まりの控えは書かない（組の版 main ${mn?.head ?? "?"}・全部 on ${on2?.head ?? "?"}・今の版 ${curHead}＝伏せの表が違うかもしれない）`);
  if (opts.morning && sameHead) {
    try {
      const np = readNetProblems(new Set(table.map((t) => t.id)));
      const fieldIds = new Set(materialNetHits(np.probs).map((h) => h.id));
      const nowIso = new Date().toISOString();
      const recs = netStopRecsOf([...nullMain, ...nullOn], fieldIds, nowIso);
      const file = join(examCacheRoot(), NET_STOPS_FILE);
      writeFileSync(file, JSON.stringify(mergeNetStops(readNetStops(file), recs, nowIso), null, 1));
      const stopped = Object.entries(recs).filter(([, r]) => r.net > 0);
      console.log(`  網の止まりの控え: 止まった ${stopped.length}問（材料の欄で当たる ${stopped.filter(([, r]) => r.field).length}・欄に当たらない＝DB の文 ${stopped.filter(([, r]) => !r.field).length}: ${stopped.filter(([, r]) => !r.field).map(([id]) => id).slice(0, 20).join(",") || "なし"}）→ ${file}${np.error ? `（⚠ problems.json を読めない: ${np.error.slice(0, 80)}＝欄の印は付けない）` : ""}`);
    } catch (e) { console.log(`  （網の止まりの控えを書けない: ${String(e).slice(0, 120)}）`); }
  }
  const plan = mn?.plan ? readJson<PlanFile>(mn.plan) : null;
  if (plan?.guards.deferred.length) console.log(`  明晩に回した守り ${plan.guards.deferred.length}（${plan.guards.byScene.filter((s) => s.deferred).map((s) => `${s.scene} ${s.deferred}/${s.total}`).join("・")}）`);
  // 2027-01-01 W2（#2225）: 次の晩へ回した外れ（今夜は流していない＝比べに入らない・「流れなかった」に数えない）と一回りの晩数
  if (plan?.missRot?.total) console.log(`  次の晩へ回した外れ ${plan.missRot.deferred.length}/${plan.missRot.total}（${plan.missRot.byScene.filter((s) => s.deferred).map((s) => `${s.scene} ${s.deferred}/${s.total}`).join("・") || "なし"}）・${missCycleText(plan.missRot)}`);
  // 2026-12-27 W2（#1707）: --defer-added で次の晩に回した足した問題（今夜は流していない＝比べに入らない。続けて回した物は ⚠）
  if (plan?.addedDeferred?.length) console.log(`  次の晩に回した足した問題（--defer-added）${plan.addedDeferred.length}${plan.addedDeferredAgain?.ids.length ? `（⚠ 前の組み方の晩 ${plan.addedDeferredAgain.night} にも回した ${plan.addedDeferredAgain.ids.length}）` : ""}`);
  // 2027-01-02 W2（#2297・統括役 01/02 12時台）: 持ち越しの結果（持ち越した問のうち今夜比べた数・前の晩の訳ごと・今夜も消えた問の id と訳）。表の全部を比べた時だけ
  //   （--only の一部は数が欠ける）。決めは realmiss-carry.carryOutcomeOf（今夜の消えた訳は次の晩の持ち越しと同じ lostWhyOf・上限は capIdsOfLabel）。書けなくても比べは止めない
  let carryOut: CarryOutcome | null = null;
  if (!only) {
    try { carryOut = carryOutcomeOf({ carry: plan?.carry ?? null, planned: ran.size ? [...ran] : table.map((t) => t.id), pairs: rep.pairs, capIds: { main: capIdsOfLabel(mainLabel), on: capIdsOfLabel(onLabel) }, capDeferred: (plan?.capDeferred ?? []).map((x) => x.id) }); }
    catch (e) { console.log(`  （持ち越しの結果を数えられない: ${String(e).slice(0, 120)}）`); }
    for (const l of carryOutcomeLines(carryOut)) console.log(`  ${l}`);
  }
  writeFileSync(compareFile(onLabel), JSON.stringify({ main: mainLabel, on: onLabel, at: new Date().toISOString(), ...(carryOut ? { carryOutcome: carryOut } : {}), groupsOk: mm.ok, groupNotes: mm.notes, deferredGuards: plan?.guards.deferred ?? [], deferredAdded: plan?.addedDeferred ?? [], deferredMisses: plan?.missRot?.deferred ?? [], planNotes: { main: mn?.planNote ?? null, on: on2?.planNote ?? null }, spare: mn?.spare ? { ids: spareIds, skipped: mn.spare.skipped } : null, ...rep }, null, 1));
  // 2026-12-25 作業員W2（#1698 ⑤・KB c0d680dc）: 比べられない数と訳（材料の欠け・段の違い・結果が無い）を朝の1枚の一番上の段へ（exam-cache/${UNCOMPARABLE_FILE}・
  //   scripts/lib/morning-cache-lines.ts が読む）。表の全部を比べた時だけ（--only の一部・半分ずつは書かない＝夜の1行を一部の比べで上書きしない）
  // 2026-12-30 W2（#1918 (c)）: 晩ごとの控え（比べの1問ごとに両脚の結果の行の有る無し・比べに使えたか）
  // 2026-12-30 W2（#1649）: 控えに竹内さんの基準の数（std）・同じ守りで参考の悪化が3晩続いた問題を作り直しの先頭へ
  let lostRec: ReturnType<typeof nightLostOf> = null;
  try { lostRec = nightLostOf(uncomparableOf(rep)); } catch { /* 数えられない＝控えに書かない（前の版と同じ） */ }
  const nightRec = opts.morning ? writeNightRecord(mainLabel, onLabel, nightRowsOfPairs(rep.pairs), mn, on2, opts.recordFrom, nstd, lostRec, nightCarryOf(carryOut)) : null;
  const rebuildFirst = nightRec ? rebuildFirstAfter(nightRec) : null;
  if (opts.morning) {
    try {
      const u = uncomparableOf(rep);
      const keyed = { main: readMatMissKeyed(mainLabel), on: readMatMissKeyed(onLabel) };
      const morning = uncomparableLine(u, { main: mainLabel, on: onLabel, keyed, prep: mn?.prep ?? null, spare: mn?.spare ? { n: spareIds.length, skipped: mn.spare.skipped.length } : null, std: nstd, rebuildFirst: rebuildFirst?.ids.length ?? null });
      console.log(morning);
      writeFileSync(join(examCacheRoot(), UNCOMPARABLE_FILE), JSON.stringify({ at: new Date().toISOString(), main: mainLabel, on: onLabel, ...u, keyed, prep: mn?.prep ?? null, morning }, null, 1));
    } catch (e) { console.log(`  （朝の1行を書けない: ${String(e).slice(0, 120)}）`); }
  }
  // 2026-12-25 作業員W2（#1704・統括役 12/25 06:52 ①）: スイッチごとの効きの晩の控え（問題ごとの動き × on の側にだけ立った候補の印・exam-cache/switch-effect/<on label>.json）。
  //   表の全部を比べた時だけ（半分ずつ・--only の一部は書かない）。足し上げと判定は朝の audit-night-results（揺れの元と参考の問題で除く）。書けなくても比べは止めない
  if (opts.morning) {
    try { const r = buildNightFromResults(RESULTS_DIR, onLabel); console.log("skip" in r ? `  スイッチごとの効きの晩の控え（#1704）: 作れない（${r.skip}）` : `  スイッチごとの効きの晩の控え（#1704）: ${nightEffectLine(r.ne)} → ${writeNightEffect(examCacheRoot(), r.ne)}`); }
    catch (e) { console.log(`  （スイッチごとの効きの晩の控えを書けない: ${String(e).slice(0, 120)}）`); }
  }
  // 2026-12-30 W2（#1649）: 半分ずつの合図は判定の悪化（竹内さんの基準・参考の問題は入れない）だけ
  const worse = judgeWorseOf(rep);
  if (worse.length) console.log(`\n  半分ずつ（1行）: npx tsx --env-file=.env.local scripts/realmiss-table-run.ts --bisect=${onLabel}`);
  return rep;
}

// ─── 半分ずつ ─────────────────────────────────────────────────────────────
/** 組の控え（回ごと）の使った額の合計（読めない回は見込みで数える） */
const spentOfNote = (noteLabel: string): number => (readJson<RunNote>(noteFile(noteLabel))?.parts ?? []).reduce((s, p) => s + (p.skipped ? 0 : p.spentUsd ?? p.estUsd), 0);
/** 1本だけ on の組の「比べる元」の名（その晩の全部のスイッチで1つ＝main の確かめ直しの回を使い回す）。答案は <名>-x.jsonl */
const oneBaseLabel = (md: string) => `one-base-${md}`;
/** 比べる元の答案に、今夜の main の組の行をそのまま写す（もうある問題は写さない・純粋に足すだけ）。写した問題の数を返す */
function seedOneBase(mainLabel: string, baseSub: string, ids: readonly string[]): number {
  const f = join(RESULTS_DIR, `${baseSub}.jsonl`);
  const have = partDoneIds(baseSub) ?? new Set<string>();
  const need = new Set(ids.filter((id) => !have.has(id)));
  if (!need.size) return 0;
  const lines = readResults(mainLabel).filter((r) => need.has(r.id)).map((r) => JSON.stringify(r));
  if (lines.length) appendFileSync(f, lines.map((l) => `${l}\n`).join(""));
  return new Set(readResults(mainLabel).filter((r) => need.has(r.id)).map((r) => r.id)).size;
}
/**
 * 2027-01-02 統括役（台帳 #2253・出口の鎖 b・竹内さん 01/02「オフをオンにするところのちゃんとやり方」「できる限り自動で自立して」）: 1本だけ on の組（理解の書面は scripts/lib/one-only.ts の頭）。
 *   --group=on --just=<スイッチ> --only=<問題,…> [--main=rt-main-MMDD] [--recheck=2] [--cap-usd=0.6] [--near-prep] [--any-head（試し・判定に使わない）]
 *   ① 今夜の main の答えを off の側に写す → ② そのスイッチだけ on で1回（要求が main と同じ段は main の答え＝$0・揺れなし）→
 *   ③ 動いた問題だけ、main をもう2回（答案はその晩の全部のスイッチで使い回す）→ それでも動いている問題だけ on をもう2回（main の同じ回の答えに重ねる）→ ④ 過半数で決めて <exam-cache>/one-only/<label>.json に1つ
 */
async function runJust(sw: string): Promise<number> {
  const md = arg("main").match(/^rt-main-(\d{4})/)?.[1] ?? mmdd();
  const mainLabel = arg("main", `rt-main-${md}`), label = arg("label", oneLabelOf(sw, md)), baseLabel = oneBaseLabel(md), baseSub = `${baseLabel}-x`;
  const capUsd = Number(arg("cap-usd", "0.6")) || 0.6, recheck = Math.max(0, Math.min(4, Number(arg("recheck", String(ONE_RECHECK))) || 0)), dry = flag("dry");
  const out = join(examCacheRoot(), ONE_ONLY_DIR, `${label}.json`);
  const put = (r: Pick<OneResult, "ok" | "why" | "problems" | "usd" | "recheckSkipped"> & { head?: string | null }): number => {
    const res: OneResult = { v: 1, label, switch: sw, night: nightDay(), at: new Date().toISOString(), main: mainLabel, head: r.head ?? head(), capUsd, ok: r.ok, why: r.why, problems: r.problems, usd: r.usd, recheckSkipped: r.recheckSkipped };
    console.log(oneLineOf(res));
    if (!dry) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(res, null, 1)); console.log(`  控え: ${out}`); }
    return r.ok ? 0 : 3;
  };
  const stop = (why: string): number => put({ ok: false, why, problems: [], usd: 0, recheckSkipped: [] });
  // 前の晩の依頼（--night のまま朝までに流れず次の晩に残った物）は流さない: 比べる main が前の晩の版・材料＝スイッチでない差が混ざる。今夜の計画が今夜の main で選び直す
  if (md !== mmdd() && !flag("any-head")) return stop(`前の晩の依頼（比べる main ${mainLabel}・今夜は rt-main-${mmdd()}）＝流さない（今夜の main で選び直す）`);
  const w = dry ? ((n) => (n ? { ok: true as const, note: n } : { ok: false as const, why: `main の組 ${mainLabel} の控えが無い` }))(readJson<RunNote>(noteFile(mainLabel))) : await mainGroupReady(mainLabel);
  if (!w.ok) return stop(w.why);
  const mn = w.note, cand0 = readJson<CandFile>(arg("candidates") || mn.candidates);
  if (!cand0?.on) return stop(`main の組の候補のファイルが読めない（${mn.candidates}）`);
  const cand = withAlsoOnFile(cand0);
  // 版と DROP が main の組と同じ時だけ比べられる（違えばスイッチでない差が混ざる）
  const headNow = head(), sameHead = mn.head === headNow, fpMain = dropFingerprint(groupEnv({ group: "main", set: cand }).env.EXAM_STAGE_TABLE_DROP.split(","));
  if (!sameHead && !flag("any-head")) return stop(`版が main の組と違う（main ${mn.head}・今 ${headNow}）＝スイッチでない差が混ざる`);
  if (fpMain !== mn.dropFp) return stop(`DROP の指紋が main の組と違う（main ${mn.dropFp}・今 ${fpMain}）`);
  const half = halfPathOf(cand.on, sw);
  if (half === null) return stop("今夜の候補の名簿（on）に無い＝main の組と同じ土台で比べられない（外した訳は realmiss-table-run.ts --list）");
  const specs = specMap(), asked = onlyIds();
  if (!asked?.size) return stop("--only の問題が無い");
  const mainIds = new Set(readResults(mainLabel).filter((r) => !r.error).map((r) => r.id));
  const ids = [...asked].filter((id) => specs.has(id) && mainIds.has(id)), lost = [...asked].filter((id) => !ids.includes(id));
  if (lost.length) console.log(`  今夜の main の答えが無い（か spec に無い）問題は外す: ${lost.join(",")}`);
  if (!ids.length) return stop("今夜の main の答えがある問題が0");
  const draftIds = new Set(mn.parts.flatMap((p) => p.draftIds).filter((id) => ids.includes(id)));
  // 近い番の下ごしらえ: この env だけの頼みは今夜の main か全部 on の env の頼みとほぼ同じ＝版だけで数える（材料の欠けは比べで外れ、多ければ次の晩に --near-prep で流す）
  if (!flag("near-prep") && !(process.env.EXAM_NEAR_PREP_ENV ?? "").trim()) process.env.EXAM_NEAR_PREP_ENV = "off";
  process.env.EXAM_PIN_TIME_TOLERANT = "on"; // 「N分前」の小さなずれだけ違う要求は main の答えを使う
  process.env.EXAM_SKIP_NO_REGRESSION = "off"; // main が✕の問題も重ねて確かめる（良くなった物を確かめ直す）
  if (!dry) { mkdirSync(RESULTS_DIR, { recursive: true }); const n = seedOneBase(mainLabel, baseSub, ids); console.log(`  比べる元 ${baseSub}: 今夜の main の行を ${n}問 写した（もうある ${ids.length - n}問）`); }
  const common = { draftIds, cand, candPath: mn.candidates, planPath: null, mainLabel };
  const reps = (xs: readonly string[], n: number) => Object.fromEntries(xs.map((id) => [id, n]));
  const c1 = await runGroup({ ...common, group: "on", label, half: half || undefined, parts: [{ key: "x", ids }], repsOf: reps(ids, 1), capUsd: Math.round(capUsd * (recheck ? 0.65 : 1) * 1e4) / 1e4, baseline: baseSub });
  if (dry) return 0;
  let usd = spentOfNote(label);
  if (c1 === 5) return put({ ok: false, why: "漏れの番人か係の止め＝流していない", problems: [], usd, recheckSkipped: [] });
  const read = (): OneProblem[] => oneProblemsOf({
    ids, sw, specs, mainRows: readResults(baseLabel).filter((r) => ids.includes(r.id)), onRows: readResults(label),
    matMiss: { main: new Set([...readMatMiss(mainLabel), ...readMatMiss(baseLabel)]), on: readMatMiss(label) },
    netStop: { main: netStopIdsOf(readNullGroups(mainLabel)), on: netStopIdsOf(readNullGroups(label)) },
  });
  let ps = read();
  const unitOf = (id: string) => (draftIds.has(id) ? PLAN_UNIT.draft : PLAN_UNIT.brain);
  const recheckSkipped: string[] = [];
  if (recheck) {
    // 確かめ直し: 悪くなった方から、残りのお金に入る分だけ（main と on で合わせて1問 2×recheck 回の見込み）
    const pick: string[] = []; let left = capUsd - usd;
    for (const id of recheckIdsOf(ps)) { const c = unitOf(id) * recheck * 2; if (c <= left + 1e-9) { pick.push(id); left -= c; } else recheckSkipped.push(id); }
    const baseN = new Map<string, number>(); for (const r of readResults(baseLabel)) if (!r.error) baseN.set(r.id, (baseN.get(r.id) ?? 0) + 1);
    const needMain = pick.filter((id) => (baseN.get(id) ?? 0) < 2);
    if (needMain.length) { await runGroup({ ...common, mainLabel: null, group: "main", label: baseLabel, parts: [{ key: "x", ids: needMain }], repsOf: reps(needMain, 1 + recheck), capUsd: Math.max(0.01, capUsd - usd), noteLabel: `${label}-rm` }); usd += spentOfNote(`${label}-rm`); }
    // main の過半数が on の1回目と同じになった問題は、もう動いていない（main の1回目の揺れ）＝on を重ねない
    const still = new Set(read().filter((p) => p.move === "良くなった" || p.move === "悪くなった").map((p) => p.id));
    const needOn = pick.filter((id) => still.has(id));
    if (needOn.length && capUsd - usd > 0.005) { await runGroup({ ...common, group: "on", label, half: half || undefined, parts: [{ key: "x", ids: needOn }], repsOf: reps(needOn, 1 + recheck), capUsd: Math.max(0.01, capUsd - usd), baseline: baseSub, noteLabel: `${label}-ro` }); usd += spentOfNote(`${label}-ro`); }
    ps = read();
  }
  return put({ ok: sameHead, why: sameHead ? null : `版が main の組と違う（--any-head の試し・main ${mn.head}・今 ${headNow}）`, problems: ps, usd: Math.round(usd * 1e4) / 1e4, recheckSkipped: [...recheckSkipped, ...ps.filter((p) => !p.sure && !recheckSkipped.includes(p.id)).map((p) => p.id)] });
}

async function bisect(onLabel: string, levels: number) {
  let label = onLabel;
  for (let lv = 0; lv < levels; lv++) {
    const note = readJson<RunNote>(noteFile(label));
    const cmp = readJson<{ main: string; guard: { worse: string[] }; added?: { worse: string[] }; all: { sureWorse: string[] }; std?: { guard?: { worse?: string[] }; added?: { worse?: string[] }; all?: { sureWorse?: string[] } } | null }>(compareFile(label));
    if (!note || !cmp) throw new Error(`${label} の控え（${noteFile(label)}）か比べ（${compareFile(label)}）が無い`);
    // 2026-12-30 W2（#1649）: 絞るのは判定の悪化（竹内さんの基準がある比べはそちら・この版の前の比べは今まで通り全部）
    const worse = judgeWorseOf(cmp);
    if (!worse.length) { console.log(`${label}: 悪くなった問題が無い＝絞る物なし`); return; }
    const cand = readJson<CandFile>(note.candidates);
    if (!cand) throw new Error(`候補のファイルが無い: ${note.candidates}`);
    const plan = note.plan ? readJson<PlanFile>(note.plan) : null;
    const draftIds = new Set(plan?.draftIds ?? note.parts.flatMap((p) => p.draftIds));
    const repsOf = plan?.repsOf ?? Object.fromEntries(worse.map((id) => [id, note.repeat]));
    const prefix = note.half ?? "";
    const results: Array<{ half: string; label: string; worse: string[]; on: string[] }> = [];
    for (const h of ["a", "b"]) {
      const half = prefix + h;
      const lb = `${note.root}-${half}`;
      const code = await runGroup({ group: "on", label: lb, root: note.root, half, parts: [{ key: "x", ids: worse }], draftIds, repsOf, capUsd: Number(arg("cap-usd", "5")) || 5, mainLabel: cmp.main, cand, candPath: note.candidates, planPath: note.plan });
      if (code !== 0 && !flag("dry")) console.log(`  ${lb}: brain-exam が ${code} で終わった`);
      const rep = flag("dry") ? null : compareAndPrint(cmp.main, lb, new Set(worse));
      results.push({ half, label: lb, worse: rep ? judgeWorseOf(rep) : [], on: readJson<RunNote>(noteFile(lb))?.on ?? [] });
    }
    if (flag("dry")) { console.log("（--dry: 半分の組の控えだけ書いた）"); return; }
    const hit = results.filter((r) => r.worse.length);
    if (hit.length !== 1) { console.log(`\n■ 半分ずつ ${prefix || "（全部）"}: ${hit.length === 0 ? "どちらの半分でも悪くならない＝2つの半分の組み合わせで起きる（または揺れ）" : "両方の半分で悪くなる＝2つ以上の名前が別々に効く（または揺れ）"}。ここで止める`); for (const r of results) console.log(`  ${r.label}: 悪くなった ${r.worse.join(",") || "なし"}・on ${r.on.length}`); return; }
    const h = hit[0];
    console.log(`\n■ 半分ずつ: 悪くなるのは ${h.label}（on ${h.on.length}）`);
    if (h.on.length === 1) { console.log(`  見つかった: ${h.on[0]}（悪くなった ${h.worse.join(",")}）`); return; }
    if (h.on.length <= 12) console.log(`  名前: ${h.on.join(",")}`);
    label = h.label;
  }
  console.log(`  続き: npx tsx --env-file=.env.local scripts/realmiss-table-run.ts --bisect=${label}`);
}

/** 今夜の2組を係に積む exam-conductor --add の引数（--add-lines の表示と係の自動の積み〔--auto-gate〕が同じ物を使う・#1707） */
/** 2026-12-30 W2（#1918 (b)）: 積む2行の組ごとの上限は realmiss-plan.queueCapArgsOf（比のある組み方は main 1 : 全部 on 比・前の版と --cap-usd の手の上書きは2組同じ） */
function tableAddArgv(o: { cwd: string; owner: string; cap: { main: string; on: string }; planArgs: string; alsoArg: string; followMain: boolean; env?: string[]; notify?: string }): Array<{ group: "main" | "on"; label: string; argv: string[] }> {
  const d = mmdd();
  // 2027-01-02 作業員W2（#2253・#1649・統括役の決め）: 2組とも同じ priority（realmiss-auto.REALMISS_TABLE_PRIORITY＝0・既定の 5 は毎晩負けて流れなかった）
  const base = (cap: string) => ["scripts/exam-conductor.ts", "--add", "--runner=cmd", `--owner=${o.owner}`, ...(o.notify ? [`--notify=${o.notify}`] : []), "--night", tablePriorityArg(), ...(o.followMain ? ["--follow-main"] : []), `--cwd=${o.cwd}`, `--cap-usd=${cap}`, ...(o.env?.length ? [`--env=${o.env.join(",")}`] : [])];
  return [
    { group: "main", label: `rt-main-${d}`, argv: [...base(o.cap.main), `--label=rt-main-${d}`, `--cmd=scripts/realmiss-table-run.ts --group=main --label=rt-main-${d} ${o.planArgs}${o.alsoArg}`] },
    { group: "on", label: `rt-on-${d}`, argv: [...base(o.cap.on), `--label=rt-on-${d}`, `--cmd=scripts/realmiss-table-run.ts --group=on --label=rt-on-${d} --main=rt-main-${d} ${o.planArgs}${o.alsoArg}`] },
  ];
}
/** 表示用（--add-lines の今までの形: --cwd と --cmd の値を "" で包む） */
const showArg = (x: string) => { const m = x.match(/^(--(?:cwd|cmd)=)(.*)$/); return m ? `${m[1]}"${m[2]}"` : x; };

/**
 * 2026-12-25 作業員W2（台帳 #1707・KB dcf0dfa4 ④・竹内さんの決め 12/23 a42e7458）: 係が毎晩自分で積む前の関所（費用0・LLM なし）。
 *   ①今夜の候補と組み方を書く（2つの組が同じ物を読む＝人が積む時と同じ）②組の問題の測れない問題を数える＝審査の事情の網（brain-exam の積む前の関所と同じ関数・下の 12/25 の追記・
 *   伏せの表を当てた後）と材料が欠ける見込み（この写しの日に一度も流れておらず、下ごしらえ #1698 もしない問題）③線は exam-net-gate.decideNetGate と同じ（測れる問題が 0、
 *   または 10問以上で半分に届かない）。線より下・候補の点検で組が止まる時は積まない（終わりの番号 3）。読めない時は 1。結果は --json= に1つ（係が読む）
 *   2026-12-25 作業員W2（#1669 ②）: 網の数えは「ブレインが受け取る材料の全部の文」（exam-net-gate.materialNetHits＝場面の文＋条件の欄＋前の回の網の止まり）に替えた。
 *   brain-exam の積む前の関所も同じ関数（同じ数え）。前の回の止まりの控えは表の比べ（compareAndPrint）が書く
 */
async function autoGate(): Promise<number> {
  const out = arg("json");
  if (!out) throw new Error("--auto-gate は --json= が要る");
  const a = planArgs();
  const d = mmdd();
  const labels = { main: `rt-main-${d}`, on: `rt-on-${d}` };
  const write = (j: Record<string, unknown>) => { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), key: nightDay(), labels, head: head(), ...j }, null, 1)); };
  const cand = await loadCandidates();
  const { plan, path, made, note: planNote } = loadPlan(true);
  if (made) console.log(`組み方を作った（${path}）`);
  if (planNote) console.log(planNote); // 係の関所はファイルに従う（人が見て書いた組み方を積む・#1707）
  const ids = [...new Set([...plan.parts.miss, ...plan.parts.added, ...plan.parts.guard])];
  // 組が流れ始めてすぐ止まる形（runGroup の頭と同じ点検）は積まない
  try {
    assertNoExamTools(cand, { examEnvNames: examEnvNamesOf() });
    if (cand.table?.missingFromDrop?.length) throw new Error(`段の表の yuma・pct の名前が DROP に無い（main で表の段のまま on になる）: ${cand.table.missingFromDrop.join(",")}`);
    const specs = specMap(); const missing = ids.filter((id) => !specs.has(id));
    if (missing.length) throw new Error(`spec に無い問題: ${missing.join(",")}`);
  } catch (e) {
    const line = `候補の点検で組が止まる（${e instanceof Error ? e.message : String(e)}）＝積まない`;
    write({ hold: true, line, counts: null, add: null });
    console.log(line);
    return REALMISS_GATE_HOLD_CODE;
  }
  // 審査の事情の網（伏せの表を当てた後・brain-exam の積む前の関所と同じ関数）。手元の problems.json に無い問題は数えられない（数に出す）
  const np = readNetProblems(new Set(ids));
  if (np.error) console.log(`⚠ 手元の problems.json を読めない（${np.error}）＝網は数えない`);
  const probs = np.probs;
  const unknown = ids.length - new Set(probs.map((p) => p.id)).size;
  const hits = materialNetHits(probs, { history: readNetStops(join(examCacheRoot(), NET_STOPS_FILE)) });
  // 材料が欠ける見込み（#1698 と同じ数え・下ごしらえが流れる時は欠けない）
  const snapDay = (process.env.EXAM_DB_SNAPSHOT_DAY ?? "").trim() || snapshotDay(Date.now());
  const snapRoot = join(examCacheRoot(), "db-snapshot");
  const headNow = head(); // #1698 の2つ目（12/27）: 今の版で流れた回だけ（下ごしらえの数えと同じ）
  const nearAt = withNotesRan(readNearRanAt(snapRoot, snapDay, ids, { head: headNow }), ranFromNotes(readTableNotes(), snapDay, headNow));
  const prepD = decideNearPrep({ ids, ran: nearAt.ran, day: snapDay, group: "main", env: process.env, ver: nearRanVerText(nearAt, ids) });
  const materialGap = prepD.run ? [] : prepD.unran;
  const ng = decideNetGate({ total: ids.length, hits, finalClaude: false, env: process.env, force: (process.env.EXAM_NET_GATE_FORCE ?? "").trim() === "1", materialGap });
  const netWhere = { scene: hits.filter((h) => h.where === "scene").length, pc: hits.filter((h) => h.where === "pc").length, history: hits.filter((h) => h.where === "history").length };
  const counts: RealmissGateCounts = { total: ids.length, net: new Set(hits.map((h) => h.id)).size, material: materialGap.length, measurable: ng.measurable, prepUnran: prepD.unran.length, prepMode: prepD.mode, netWhere };
  const caps = queueCapArgsOf(plan, a); // 2026-12-30 W2（#1918 (b)）: 組ごとの上限（main 1 : 全部 on 比）
  const alsoArg = alsoOnNames().length ? ` --also-on=${alsoOnNames().join(",")}` : "";
  const conc = arg("concurrency", "2").trim();
  // 知らせ（流し終えた・関所で止めた 等）は統括役へ（owner=係 には exam-queue/config.json の notify が無く、誰にも届かない）
  const add = tableAddArgv({ cwd: process.cwd(), owner: arg("owner", "係"), notify: arg("notify", "main"), cap: caps, planArgs: plan.args, alsoArg, followMain: false, env: conc ? [`EXAM_CONCURRENCY=${conc}`] : [] });
  const line = `${ng.line || `測れない問題の関所: ${ids.length}問・測れる ${ng.measurable}`}${unknown ? `・手元の problems.json に無く網を数えられない ${unknown}` : ""}`;
  for (const l of planLines(plan)) console.log(l);
  console.log(`  ${prepD.line}`);
  console.log(`  ${line}`);
  console.log(ng.hold ? "→ 積まない（測れる問題が線より下）" : `→ 積む: ${add.map((x) => x.label).join("・")}（上限 main $${caps.main}・全部 on $${caps.on}・${plan.args}）`);
  write({ hold: ng.hold, line, prepLine: prepD.line, counts, unknown, plan: { path, args: plan.args, perGroupCapUsd: caps.main, caps, onRatio: plan.onRatio ?? null, ids: ids.length, over: plan.over ?? null, note: planNote }, add: Object.fromEntries(add.map((x) => [x.group, x.argv])) });
  return ng.hold ? REALMISS_GATE_HOLD_CODE : 0;
}

async function main() {
  // --list は既定で夜のファイルに書かない（昼に見ても今夜の候補を先に決めない）。--write で書く
  if (flag("list")) { const c = flag("fresh") || flag("write") || !existsSync(candFile()) ? await gatherCandidates(flag("write")) : (readJson<CandFile>(candFile()) as CandFile); printCandidates(c); if (!flag("write")) console.log("\n（--list は今夜の候補のファイルに書かない・--write で書く）"); return; }
  // --plan は今夜の組み方を見せる（--write で今夜の物として書く＝統括役が見てから積む物と夜に流す物を同じにする）
  if (flag("plan")) { const { plan, path, made, note } = loadPlan(flag("write")); if (note) console.log(note); printPlan(plan, path, flag("write") || !made); return; }
  if (flag("compare")) { const m = arg("main"), o = arg("on"); if (!m || !o) throw new Error("--compare は --main= と --on= が要る"); compareAndPrint(m, o, onlyIds(), { morning: !onlyIds(), recordFrom: "compare" }); return; }
  if (arg("night-backfill")) { nightBackfill(arg("night-backfill"), flag("write")); return; }
  if (arg("bisect")) { await bisect(arg("bisect"), Math.max(1, Number(arg("levels", "1")) || 1)); return; }
  if (flag("add-lines")) {
    const a = planArgs();
    const { plan, path, note } = loadPlan(false);
    // 2026-12-30 W2（#1918 (b)）: 組ごとの上限（--cap-usd を付けた時だけ2組とも同じ額）
    const cap = queueCapArgsOf(plan, a, arg("cap-usd") || undefined);
    if (note) console.log(`# ${note}`);
    // --follow-main は既定で付けない: 付けると係が組ごとに流す前に origin/main へ早送りし、2つの組の間に main が進むと版が違う組を比べる（版の差が直りと悪化に入る）。
    //   積む前に作業ツリーを合わせておけば（git merge --ff-only origin/main）2つの組は同じ版。付けたい時だけ --follow-main（比べは版の違いを ⚠ で出す）
    //   2026-12-29 統括役: exam-night は係が依頼ごとに早送りするので、12/28 の晩は2組の間に main が進み違う版になった（rt-main 3dd8a9ea2・rt-on c2d220905）。
    //   係は対の後ろの組を前の組と同じ版のまま流す（exam-worktree-sync.ts の decidePairPin・結果の runHead・止める EXAM_PAIR_PIN=off）
    const alsoArg = alsoOnNames().length ? ` --also-on=${alsoOnNames().join(",")}` : "";
    for (const l of planLines(plan)) console.log(`# ${l}`);
    if (alsoArg) console.log(`# 統括役が全部 on の組に足す名前（2つの組に同じ引数）:${alsoArg}`);
    console.log(`# 組み方のファイル: ${path}（先に --plan --write で書いておけば2つの組は同じ組み方を読む・無ければ最初の組が同じ引数で作る）`);
    for (const g of tableAddArgv({ cwd: arg("cwd", process.cwd()), owner: arg("owner", "W2"), cap, planArgs: plan.args, alsoArg, followMain: flag("follow-main") })) console.log(`npx tsx --env-file=.env.local ${g.argv.map(showArg).join(" ")}`);
    return;
  }
  if (flag("auto-gate")) process.exit(await autoGate());
  const group = arg("group") as "main" | "on";
  if (group !== "main" && group !== "on") { console.log("使い方: 頭の説明（--list ／ --plan ／ --group=main|on ／ --compare ／ --bisect= ／ --add-lines）"); process.exit(2); }
  if (arg("just")) { if (group !== "on") throw new Error("--just は --group=on と一緒に"); const c = await runJust(arg("just")); if (c) process.exit(c); return; } // 2027-01-02 統括役（#2253）: 1本だけ on の組
  const cand = await loadCandidates();
  const label = arg("label", `rt-${group}-${mmdd()}${arg("half") ? `-${arg("half")}` : ""}`);
  const mainLabel = group === "on" ? arg("main", `rt-main-${mmdd()}`) : null;
  const only = onlyIds(), kind = arg("kind");
  let code: number | null;
  if (only || kind) {
    // 手で選んだ問題（1回の部・段は組み方と同じ決め方）
    const probs = planProblems().filter((p) => (!kind || p.part === kind) && (!only || only.has(p.id)));
    const reps = Math.max(1, Number(arg("repeat", "1")) || 1);
    code = await runGroup({ group, label, half: arg("half") || undefined, parts: [{ key: "x", ids: probs.map((p) => p.id) }], draftIds: new Set(probs.filter((p) => p.draft).map((p) => p.id)), repsOf: Object.fromEntries(probs.map((p) => [p.id, reps])), capUsd: Number(arg("cap-usd", "5")) || 5, mainLabel, cand, candPath: arg("candidates") || candFile(), planPath: null });
  } else {
    // 2026-12-27 W2（#1707 ②）: main の組は積んだ引数と違うファイルを作り直す（12/26 の晩の形）・全部 on の組は main のファイルに従う（同じ問題を比べる）
    const { plan, path, made, note: planNote } = loadPlan(!flag("dry"), { rebuild: group === "main" });
    // 2026-12-30 W2（#1918 (b)・統括役 12/30 13時台「組み方の結果（組ごとの問題の数・見込みの費用・使った比）を out.log の頭に1行」）: 組の口の頭の1行
    console.log(planHeadLine(plan, group));
    if (made) console.log(`組み方を作った（${path}${flag("dry") ? "・--dry で書かない" : ""}）`);
    if (planNote) console.log(planNote);
    if (plan.over) console.log(`⚠ ${plan.over}`);
    // 上限は組ごと（比のある組み方は main 1 : 全部 on 比・前の版のファイルは 2組とも perGroupCapUsd）
    code = await runGroup({ group, label, half: arg("half") || undefined, parts: [{ key: "m", ids: plan.parts.miss }, { key: "a", ids: plan.parts.added }, { key: "g", ids: plan.parts.guard }], draftIds: new Set(plan.draftIds), repsOf: plan.repsOf, capUsd: groupCapOfPlan(plan, group), mainLabel, cand, candPath: arg("candidates") || candFile(), planPath: path, planNote, estScale: group === "on" && plan.caps && plan.onRatio ? plan.onRatio.value : 1 });
  }
  if (group === "on" && mainLabel && !flag("dry")) compareAndPrint(mainLabel, label, only, { morning: !only });
  if (code !== 0 && !flag("dry")) process.exit(code ?? 1);
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
