// scripts/thought-exam.ts — 第2の竹内の考えを試験の時だけ1本ずつ渡す計画（①）・off/on の採点（②③）・回×問の予想の行（④）（台帳 #1624）
//
// 2026-12-27 作業員W2（台帳 #1624・受けた範囲は台帳の 12/26 19:04 W1 の行・理解の書面は scripts/lib/thought-exam.ts の頭）
//   既定は dry（読んで数えて出すだけ）。DB に書くのは --write の時だけ:
//     ② takeuchi_thoughts の hit_n・miss_n・outside_n・last_scored_at（status・confirmed_by は書かない＝confirmed は竹内さんか統括役だけ）
//        2027-01-02 作業員W1（#2235 B・統括役の決め ア）: hit_n・miss_n は試験のブレインの予想の採点（st2-loop の 2c・控え exam-brain/thought-score.json）と同じ列
//        ＝その控えの合計を足して書く（どちらが後に書いても同じ和・片方の数を消さない）
//        2027-01-02 W1（#2235 ブレイン v2）: 第2の竹内のブレインの控え（st2-brain/thought-score.json）の合計も足す＝3つの書き手のどれが後に書いても同じ和
//     ④ takeuchi_predictions（target_kind send・predicted_by exam:<回の名>・人の当たり外れは上書きしない・同じ回の2度書きは --replace の時だけ）
//   LLM は呼ばない（試験の回は係が流す。この台本は計画と採点と書き戻しだけ）。読みは全部頁で読む
// 実行（exam-night で・問題集 problems.json・正解 spec.json・結果 results/<label>.jsonl はそこにある）:
//   ① npx tsx --env-file=.env.local scripts/thought-exam.ts --plan [--reps=3] [--harm=2] [--min=5] [--only=q001,q002] [--usd-per-rep=0.08] [--problems=<問題集>] [--save]
//        --save で <exam-cache>/thought-exam/<計画の名>/ に run-<n>.inject.json・run-<n>.manifest.json・problems.json（全部の回の問題の写し）を置く（DB には書かない）・
//        積む口を出す（積むのは統括役の確認の後）: off（渡さない・全部の回の問題の和で1本）と on（回ごと）を runner=cmd で。どちらも --baseline を付けない
//        （係の前（main）は off にならない: 前の子にも BRAIN_EXAM_INJECT_FILE が渡り、EXAM_BRAIN_PROVIDER が消える＝2026-12-27 01時台に統括役へ訂正）。
//        晩を分ける時（統括役 12/27: 12/27 の晩 off・12/28 の晩 on）は同じ版の作業ツリー（--cwd）に固定する
//        統括役 12/27 12時台: off は今の作業ツリー（exam-night）・on は同じ sha に固定した写し＝[--on-cwd=<写しの作業ツリー>]（on の積む行の --cwd・採点と予想の行もそこで）。
//        脚を分ける時は [--snap-day=YYYY-MM-DD] が要る（両方の脚の env に同じ EXAM_DB_SNAPSHOT_DAY を入れる）
//   ②③ npx tsx --env-file=.env.local scripts/thought-exam.ts --score --on=<考えを渡した回の名> --off=<渡さない回の名> --manifest=<run-n.manifest.json> [--off-results=<off の脚の results>] [--write]
//        控え <exam-cache>/thought-exam/scores.json は on の回の名ごとに置き換え（2度数えない）・表の列は控えの合計・当てすぎは問題ごとに off と on の合格の数で比べる
//   ④ npx tsx --env-file=.env.local scripts/thought-exam.ts --predict --label=<回の名> --side=on|off [--manifest= と --off=<渡さない回の名>（on の時）] [--off-results=] [--problems=<写し>] [--write] [--replace]
//   ②③④ の前に脚の照らし（流した時の HEAD・写しの日・考えの渡り＝results/<label>.meta.json と .matmiss.json）。合わない時は --write だけを止める（越える: --allow-legs-diff）
// 試験: scripts/lib/__tests__/thought-exam.test.ts
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { readRowsUpTo } from "../app/lib/read-all-rows";
import { ownerTextNames } from "../app/lib/second-takeuchi-records";
import { isTestConversation } from "../app/lib/test-conversations";
import { examCacheRoot } from "./lib/llm-cassette";
import { readThoughtLinks } from "./lib/exam-problem-thoughts";
import { readGateExcluded } from "./lib/exam-application-gate";
import { ST2_NOT_WORK_CS } from "./lib/second-takeuchi-thoughts";
import { readSideScoreTotals } from "./lib/pick-thought-score-run";
import {
  examPredictionRows, injectFileOf, keepHumanVerdicts, legRecordOf, legsCheckOf, manifestOf, offProblemsOf, planThoughtRuns, scorePairOf, sureListOf, thoughtColumnsToWrite, thoughtExamAddLine, totalScoresOf, withPairScores,
  EXAM_PROBLEM_RE, THOUGHT_EXAM_PREDICTED_BY_PREFIX, THOUGHT_EXAM_SNAP_DAY_RE, type ExamLine, type ExamProblemLite, type ExistingPrediction, type RunManifest, type ScoreLedger, type ThoughtRow,
} from "./lib/thought-exam";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => argv.includes(`--${k}`);
const WRITE = has("write");
function fail(s: string): never { console.error(s); process.exit(1); }
const modes = ["plan", "score", "predict"].filter((m) => has(m));
if (modes.length !== 1) fail("--plan・--score・--predict のどれか1つ");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) fail("SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）");
const sb = createClient(url ?? "", key ?? "", { auth: { persistSession: false } });
const EXAM_DIR = join(process.cwd(), "scripts", "brain-exam");
const RESULTS = arg("results", join(EXAM_DIR, "results"));
/** off の脚の結果の置き場（統括役 12/27 12時台: off は exam-night・on は固定した写し＝脚の results が分かれる。無ければ RESULTS） */
const OFF_RESULTS = arg("off-results", RESULTS);
const LEDGER_DIR = join(examCacheRoot(), "thought-exam");

type Res<T> = { data: T[] | null; error: { message: string } | null };
async function readAll<T>(label: string, mk: (a: number, b: number) => PromiseLike<Res<T>>): Promise<T[]> {
  const r = await readRowsUpTo<T>(mk, 50_000, true);
  if (r.error) throw new Error(`${label}: ${r.error.message}`);
  if (r.truncated) throw new Error(`${label}: 50,000行で切れた（全部読めていない）`);
  return r.data;
}
/** お客様の番の考えだけ（仕事の進め方の場面 work は外す・退役した物は外す） */
const readThoughts = () => readAll<ThoughtRow>("takeuchi_thoughts", (a, b) => sb.from("takeuchi_thoughts").select("id, kind, name, statement, when_yes, when_no, version, status").neq("status", "retired").not("scenes", "cs", ST2_NOT_WORK_CS).order("id").range(a, b));
/** 伏せる名簿（文には出さない・伏せるだけに使う） */
async function readNames(): Promise<string[]> {
  const convs = await readAll<{ id: string; customer_name: string | null; call_name: string | null }>("conversations", (a, b) => sb.from("conversations").select("id, customer_name, call_name").order("id").range(a, b));
  return ownerTextNames(convs.filter((c) => !isTestConversation(c.id)));
}
function readJsonl(f: string): { rows: ExamLine[]; bad: number } {
  if (!existsSync(f)) fail(`結果が無い: ${f}`);
  const rows: ExamLine[] = [];
  let bad = 0;
  for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line) as ExamLine); } catch { bad++; }
  }
  return { rows, bad };
}
function readManifest(f: string): RunManifest {
  if (!f || !existsSync(f)) fail(`控え（manifest）が無い: ${f || "（--manifest= が要る）"}`);
  const m = JSON.parse(readFileSync(f, "utf8")) as RunManifest;
  if (!m || typeof m.give !== "object" || typeof m.links !== "object" || !m.give || !m.links) fail(`控えの形が違う（give・links が要る）: ${f}`);
  return m;
}
/** 無い・読めない JSON は null（脚の記録が無い扱い＝照らしで止まるのは --write だけ） */
function readJsonOrNull(f: string): unknown {
  if (!existsSync(f)) return null;
  try { return JSON.parse(readFileSync(f, "utf8")) as unknown; } catch { return null; }
}
type LegAt = { dir: string; label: string };
const legOf = (x: LegAt) => legRecordOf(readJsonOrNull(join(x.dir, `${x.label}.meta.json`)), readJsonOrNull(join(x.dir, `${x.label}.matmiss.json`)));
/** 統括役 12/27 12時台: 両方の脚の流した時の HEAD・写しの日・考えの渡りを照らす。合わない時に止めるのは --write だけ（確かめて越える時は --allow-legs-diff） */
function legsGate(on: LegAt | null, off: LegAt, man: RunManifest | null): void {
  const c = legsCheckOf(on ? legOf(on) : null, legOf(off), man);
  console.log(c.line);
  if (!c.ok && WRITE && !has("allow-legs-diff")) fail(`止めた（--write）: ${c.problems.join("・")}。確かめた上で越える時だけ --allow-legs-diff`);
}
/** 作業ツリーの HEAD（読めない時は null＝止めずに「読めない」と出す） */
function headOf(dir: string): string | null {
  try { return execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || null; } catch { return null; }
}
const sameDir = (a: string, b: string) => resolve(a).replace(/\\/g, "/").toLowerCase() === resolve(b).replace(/\\/g, "/").toLowerCase();
/** 計画の名に使う JST の月日時分（MMDD-HHmm・置き場の名になるので数字とハイフンだけ） */
const jstStamp = () => {
  const ps = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const g = (k: string) => (ps.find((x) => x.type === k)?.value ?? "00").replace(/\D/g, "").padStart(2, "0").slice(-2);
  return `${g("month")}${g("day")}-${g("hour") === "24" ? "00" : g("hour")}${g("minute")}`;
};

async function plan() {
  const reps = Number(arg("reps", "3")), harm = Number(arg("harm", "2")), minShows = Number(arg("min", "5")), usd = Number(arg("usd-per-rep", "0.08"));
  const probF = arg("problems", join(EXAM_DIR, "problems.json"));
  if (!existsSync(probF)) fail(`問題集が無い: ${probF}`);
  // 統括役 12/27 12時台: 晩を分ける時は off（今の作業ツリー）と on（--on-cwd＝同じ sha に固定した写し）を同じ版で・写しの日は両方の脚に同じ物（--snap-day）。DB を読む前に止める
  const cwd = process.cwd();
  const onCwd = arg("on-cwd") ? resolve(arg("on-cwd")) : cwd;
  const split = !sameDir(onCwd, cwd);
  const snapDay = arg("snap-day") || null;
  if (snapDay && !THOUGHT_EXAM_SNAP_DAY_RE.test(snapDay)) fail(`--snap-day の形が違う（YYYY-MM-DD）: ${snapDay}`);
  if (split && !snapDay) fail("--on-cwd で脚を分ける時は --snap-day=<YYYY-MM-DD> が要る（両方の脚の env に同じ EXAM_DB_SNAPSHOT_DAY・統括役 12/27 12時台）");
  const only = new Set(arg("only").split(",").filter(Boolean));
  // brain-exam は門の外の問題を回す前に外す（readGateExcluded）＝計画も同じ物を外す（回らない問題を計画に入れない）
  const gate = readGateExcluded(process.cwd());
  const allProblems = JSON.parse(readFileSync(probF, "utf8")) as Array<{ id?: unknown }>;
  const ids = allProblems.map((p) => String(p?.id ?? "")).filter((id) => EXAM_PROBLEM_RE.test(id) && !gate.has(id) && (!only.size || only.has(id)));
  const lk = await readThoughtLinks(sb);
  if (!lk.links) fail(`考え⇔問題の結びを読めない: ${lk.why}`);
  const thoughts = await readThoughts();
  const p = planThoughtRuns({ problems: ids, links: lk.links!.links, thoughts, reps, minShows, harmPerThought: harm });
  const planId = `thx${jstStamp()}`;
  const nPairs = p.runs.reduce((s, r) => s + r.pairs.length, 0);
  const offIds = offProblemsOf(p);
  const onUsd = nPairs * p.reps * usd, offUsd = offIds.length * p.reps * usd;
  console.log(`計画 ${planId}: 考え ${Object.keys(p.perThought).length}本・回 ${p.runs.length}・問題×考え ${nPairs}・見込み $${(onUsd + offUsd).toFixed(2)}（1問1回 $${usd}）`);
  console.log(`  on（考えを渡す・回ごとに1本）: 問題×回 ${nPairs * p.reps}・$${onUsd.toFixed(2)}／off（渡さない・全部の回の問題の和で1本）: ${offIds.length}問×${p.reps}回＝${offIds.length * p.reps}・$${offUsd.toFixed(2)}`);
  console.log(`  （係の前（main）は off にならない: 前の子にも BRAIN_EXAM_INJECT_FILE が渡り、EXAM_BRAIN_PROVIDER が消える＝どちらも runner=cmd で --baseline を付けない）`);
  for (const r of p.runs) console.log(`  回${r.n}: 問題 ${r.pairs.length}（結び ${r.pairs.filter((x) => x.side === "linked").length}・当てすぎを見る ${r.pairs.filter((x) => x.side === "harm").length}）`);
  for (const [id, t] of Object.entries(p.perThought)) console.log(`  ${id}: 結んだ問題 ${t.linked}/${t.linkedAvail}・当てすぎを見る ${t.harm}${t.short ? `・5回に届かない（${t.linked}問×${p.reps}回）` : ""}`);
  console.log(`  外した: 知らない考えの結び ${p.skipped.unknownThought}・試験の外の結び ${p.skipped.notInExam}・当てすぎを見る問題が無い考え ${p.skipped.noHarmPool}・門の外の問題 ${gate.size ? allProblems.filter((x) => gate.has(String(x?.id ?? ""))).length : 0}`);
  if (split) {
    const hOff = headOf(cwd), hOn = existsSync(onCwd) ? headOf(onCwd) : null;
    const onSide = !existsSync(onCwd) ? "まだ無い＝作ってから on を積む" : `HEAD ${hOn ?? "読めない"}${hOff && hOn && hOff !== hOn ? "・⚠ off と版が違う＝積む前に揃える" : ""}`;
    console.log(`  脚の作業ツリー: off ${cwd}（HEAD ${hOff ?? "読めない"}）／on ${onCwd}（${onSide}）・写しの日 ${snapDay}（両方の脚）`);
  } else if (snapDay) console.log(`  写しの日 ${snapDay}（両方の脚）`);
  if (!p.runs.length || !offIds.length) { console.log("\n（回が無い＝渡す考えも積む行も無い）"); return; }
  if (!has("save")) { console.log("\n（置かない: --save で渡す文と控えと問題の写しを exam-cache に置く・DB には書かない）"); return; }
  const names = await readNames();
  const byId = new Map(thoughts.map((t) => [t.id, t]));
  const dir = join(LEDGER_DIR, planId);
  mkdirSync(dir, { recursive: true });
  const madeAt = new Date().toISOString();
  // on と off と予想の行が同じ問題を読むよう、和の問題だけ写す（元の問題集が晩の間に替わっても揃う）
  const keep = new Set(offIds);
  const snapF = join(dir, "problems.json");
  writeFileSync(snapF, JSON.stringify(allProblems.filter((x) => keep.has(String(x?.id ?? ""))), null, 1));
  const q = (s: string) => `"${s.replace(/\\/g, "/")}"`;
  const capOf = (n: number) => Math.max(0.5, Math.ceil(n * p.reps * usd * 1.25 * 10) / 10).toFixed(1);
  // 脚ごとの作業ツリー（off＝今の作業ツリー・on＝--on-cwd）・写しの日は両方の脚に同じ物（thoughtExamAddLine）
  const addLine = (label: string, ids: ReadonlyArray<string>, envs: ReadonlyArray<string>, at: string) =>
    thoughtExamAddLine({ label, ids, envs, cwd: at, problemsFile: snapF, reps: p.reps, capUsd: capOf(ids.length), snapDay });
  // 脚を分けた時は採点と予想の行を on の作業ツリーで流し、off の脚の結果は off の作業ツリーから読む
  const offRes = split ? ` --off-results=${q(join(cwd, "scripts", "brain-exam", "results"))}` : "";
  const onWhere = split ? `（${onCwd.replace(/\\/g, "/")} で）` : "";
  console.log(`\n置いた: ${dir}（問題の写し ${offIds.length}問）`);
  console.log(`  積み方（費用あり・積む前に統括役の確認・${split ? "off と on は同じ sha の作業ツリー・同じ写しの日" : "同じ作業ツリーで同じ晩に on と off"}）:`);
  const offLabel = `${planId}-off`;
  console.log(`  off（渡さない）:\n${addLine(offLabel, offIds, [], cwd)}`);
  for (const r of p.runs) {
    const injF = join(dir, `run-${r.n}.inject.json`), manF = join(dir, `run-${r.n}.manifest.json`);
    writeFileSync(injF, JSON.stringify(injectFileOf(r, byId, names), null, 1));
    writeFileSync(manF, JSON.stringify(manifestOf(planId, r, p, byId, madeAt), null, 1));
    console.log(`  回${r.n}（渡す）:\n${addLine(`${planId}-r${r.n}`, r.pairs.map((x) => x.problem), [`BRAIN_EXAM_INJECT_FILE=${injF.replace(/\\/g, "/")}`], onCwd)}`);
    console.log(`    採点${onWhere}: npx tsx --env-file=.env.local scripts/thought-exam.ts --score --on=${planId}-r${r.n} --off=${offLabel} --manifest=${q(manF)}${offRes}`);
    console.log(`    予想の行${onWhere}: npx tsx --env-file=.env.local scripts/thought-exam.ts --predict --label=${planId}-r${r.n} --side=on --off=${offLabel} --manifest=${q(manF)} --problems=${q(snapF)}${offRes}`);
  }
  console.log(`  予想の行（off${split ? `・${cwd.replace(/\\/g, "/")} で` : ""}）: npx tsx --env-file=.env.local scripts/thought-exam.ts --predict --label=${offLabel} --side=off --problems=${q(snapF)}`);
}

async function score() {
  const on = arg("on"), off = arg("off");
  if (!on || !off) fail("--on= と --off= が要る");
  if (on === off) fail("on と off が同じ回");
  const man = readManifest(arg("manifest"));
  const a = readJsonl(join(RESULTS, `${on}.jsonl`)), b = readJsonl(join(OFF_RESULTS, `${off}.jsonl`));
  legsGate({ dir: RESULTS, label: on }, { dir: OFF_RESULTS, label: off }, man);
  const r = scorePairOf(a.rows, b.rows, man);
  const ledF = join(LEDGER_DIR, "scores.json");
  const led: ScoreLedger = existsSync(ledF) ? (JSON.parse(readFileSync(ledF, "utf8")) as ScoreLedger) : { pairs: {} };
  const replaced = !!led.pairs?.[on];
  const next = withPairScores(led, on, { off, plan: man.plan ?? null, run: man.run ?? null, at: new Date().toISOString(), scores: r.scores });
  const totals = totalScoresOf(next);
  console.log(`採点 on ${on}・off ${off}（読めない行 on ${a.bad}・off ${b.bad}・数えない行 on ${r.skippedOn}・off ${r.skippedOff}）${replaced ? "・控えの同じ回を置き換える" : ""}`);
  for (const x of r.scores) console.log(`  ${x.id}: 渡した ${x.shown}回・当たり ${x.hit}（直った ${x.gain}）・外れ ${x.miss}｜当てすぎを見る問題（問題ごと・当たりに混ぜない）: 崩した ${x.harm}・害なし ${x.neutral}・off なし ${x.noOff}`);
  const sure = sureListOf(totals);
  console.log(`合計（控えの回 ${Object.keys(next.pairs).length}）: ${totals.map((x) => `${x.id} ${x.hit}/${x.hit + x.miss}・当てすぎ ${x.harm}`).join("／") || "なし"}`);
  console.log(`確かな物（5回以上・7割・当てすぎ0）: ${sure.map((x) => x.id).join("・") || "なし"}`);
  if (!WRITE) { console.log("\n（書かない: --write で takeuchi_thoughts の3つの数と last_scored_at・控え scores.json へ）"); return; }
  const known = new Set((await readThoughts()).map((t) => t.id));
  // 予想の採点の控え＋第2の竹内のブレインの控え（同じ列のほかの2つ・2027-01-02 W1 #2235 v2）。読めない時は書かない（和が崩れる＝ほかの数を消す）
  const pick = (() => {
    try { return readSideScoreTotals(examCacheRoot()); } catch (e) { return fail(`予想の採点・第2の竹内のブレインの控えが読めない（${e instanceof Error ? e.message : String(e)}）＝hit_n・miss_n の和が作れないので書かない`); }
  })();
  const cols = thoughtColumnsToWrite(totals, known, pick);
  const now = new Date().toISOString();
  let wrote = 0;
  for (const c of cols.rows) {
    const { error } = await sb.from("takeuchi_thoughts").update({ hit_n: c.hit_n, miss_n: c.miss_n, outside_n: c.outside_n, last_scored_at: now }).eq("id", c.id);
    if (error) fail(`takeuchi_thoughts に書けない（${c.id}）: ${error.message}`);
    wrote++;
  }
  mkdirSync(LEDGER_DIR, { recursive: true });
  writeFileSync(ledF, JSON.stringify(next, null, 1));
  console.log(`\ntakeuchi_thoughts ${wrote}行（3つの数と last_scored_at だけ・hit_n・miss_n は予想の採点と第2の竹内のブレインの控え ${pick.size}考えの数を足した値）${cols.unknown.length ? `・表に無い考え ${cols.unknown.join(",")} は書かない` : ""}・控え ${ledF}`);
}

async function predict() {
  const label = arg("label"), sideArg = arg("side");
  if (!label) fail("--label= が要る");
  if (sideArg !== "on" && sideArg !== "off") fail("--side は on か off");
  const side: "on" | "off" = sideArg === "on" ? "on" : "off";
  const man = side === "on" ? readManifest(arg("manifest")) : null;
  // on の回の当てすぎを見る問題は off の回と比べて崩したかを決める（統括役 12/27 ③）＝on には off の回の名が要る
  const offLabel = arg("off");
  if (side === "on" && !offLabel) fail("--side=on は --off=<渡さない回の名> が要る（当てすぎを見る問題は off と比べて崩したかだけを数える）");
  if (side === "on" && offLabel === label) fail("on と off が同じ回");
  const offLines = side === "on" ? readJsonl(join(OFF_RESULTS, `${offLabel}.jsonl`)) : null;
  const lines = readJsonl(join(RESULTS, `${label}.jsonl`));
  // 脚の照らし: on は off の脚と（版・写しの日・考えの渡り）・off は off の脚だけ（考えが渡っていない・記録がある）
  if (side === "on") legsGate({ dir: RESULTS, label }, { dir: OFF_RESULTS, label: offLabel }, man);
  else legsGate(null, { dir: RESULTS, label }, null);
  const specF = arg("spec", join(EXAM_DIR, "spec.json"));
  if (!existsSync(specF)) fail(`正解の表が無い: ${specF}`);
  const spec = JSON.parse(readFileSync(specF, "utf8")) as Array<Record<string, unknown>>;
  const problems = new Map<string, ExamProblemLite>();
  for (const s of spec) {
    const id = String(s?.id ?? "");
    if (!EXAM_PROBLEM_RE.test(id)) continue;
    const at: unknown = s.at, conv: unknown = s.conv, watch: unknown = s.watch, accept: unknown = s.accept, writer: unknown = s.writer;
    problems.set(id, {
      id, at: typeof at === "string" ? at : null, conv: typeof conv === "string" ? conv : null,
      watch: typeof watch === "number" || typeof watch === "string" ? watch : null,
      accept: Array.isArray(accept) ? accept.map((x) => String(x)) : null, writer: typeof writer === "string" ? writer : null,
    });
  }
  const probF = arg("problems", join(EXAM_DIR, "problems.json"));
  const version = existsSync(probF) ? createHash("sha256").update(readFileSync(probF)).digest("hex").slice(0, 12) : "不明";
  const thoughts = await readThoughts();
  const names = await readNames();
  const built = examPredictionRows({ label, side, lines: lines.rows, problems, manifest: man, thoughts: new Map(thoughts.map((t) => [t.id, t])), names, problemsVersion: version, nowIso: new Date().toISOString(), offLines: offLines?.rows ?? null });
  const by = `${THOUGHT_EXAM_PREDICTED_BY_PREFIX}${label}`;
  const existing = await readAll<ExistingPrediction>("takeuchi_predictions", (a, b) => sb.from("takeuchi_predictions").select("target_ref, predicted_by, verdict, verdict_by, verdict_at, miss_layer, miss_thought_id, new_axis, note").eq("target_kind", "send").eq("predicted_by", by).order("id").range(a, b));
  const out = keepHumanVerdicts(built.rows, existing);
  const vc = new Map<string, number>(), lc = new Map<string, number>();
  for (const x of out.rows) { vc.set(String(x.verdict), (vc.get(String(x.verdict)) ?? 0) + 1); if (x.miss_layer) lc.set(x.miss_layer, (lc.get(x.miss_layer) ?? 0) + 1); }
  const s = built.skipped;
  console.log(`予想の行 ${by}（${side}）: ${out.rows.length}行・${[...vc].map(([k, n]) => `${k === "null" ? "当たり外れなし" : k} ${n}`).join("・")}・外れの層 ${[...lc].map(([k, n]) => `${k} ${n}`).join("・") || "なし"}・人の当たり外れを残す ${out.kept}`);
  if (side === "on") console.log(`  当てすぎを見る問題（当たりに混ぜない・off ${offLabel} と道の合った数で比べる）: 崩した＝はみ出し ${built.harm.broke}・害なし ${built.harm.fine}・off なし ${built.harm.noOff}（off の読めない行 ${offLines?.bad ?? 0}）`);
  console.log(`  作らない: 正解の表に無い ${s.noProblem}・番の無い ${s.noTurn}・竹内さん本人でない ${s.notTakeuchi}・失敗の回だけ ${s.errorOnly}・知らない考え ${s.unknownThought}・同じ番の2つ目（q:<問題 id> に） ${s.dupTurn}・読めない行 ${lines.bad}`);
  if (!WRITE) { console.log("\n（書かない: --write で takeuchi_predictions へ）"); return; }
  if (existing.length && !has("replace")) fail(`止めた: 同じ回（${by}）の行が既に ${existing.length}行ある＝2度書き。書き直す時だけ --replace（人の当たり外れは残す）`);
  let wrote = 0;
  for (let i = 0; i < out.rows.length; i += 200) {
    const { data, error } = await sb.from("takeuchi_predictions").upsert(out.rows.slice(i, i + 200), { onConflict: "target_kind,target_ref,predicted_by" }).select("id");
    if (error) fail(`takeuchi_predictions に書けない: ${error.message}`);
    wrote += (data ?? []).length;
  }
  console.log(`\ntakeuchi_predictions ${wrote}行（${by}）`);
}

(modes[0] === "plan" ? plan() : modes[0] === "score" ? score() : predict()).catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
