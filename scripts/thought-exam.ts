// scripts/thought-exam.ts — 第2の竹内の考えを試験の時だけ1本ずつ渡す計画（①）・off/on の採点（②③）・回×問の予想の行（④）（台帳 #1624）
//
// 2026-12-27 作業員W2（台帳 #1624・受けた範囲は台帳の 12/26 19:04 W1 の行・理解の書面は scripts/lib/thought-exam.ts の頭）
//   既定は dry（読んで数えて出すだけ）。DB に書くのは --write の時だけ:
//     ② takeuchi_thoughts の hit_n・miss_n・outside_n・last_scored_at（status・confirmed_by は書かない＝confirmed は竹内さんか統括役だけ）
//     ④ takeuchi_predictions（target_kind send・predicted_by exam:<回の名>・人の当たり外れは上書きしない・同じ回の2度書きは --replace の時だけ）
//   LLM は呼ばない（試験の回は係が流す。この台本は計画と採点と書き戻しだけ）。読みは全部頁で読む
// 実行（exam-night で・問題集 problems.json・正解 spec.json・結果 results/<label>.jsonl はそこにある）:
//   ① npx tsx --env-file=.env.local scripts/thought-exam.ts --plan [--reps=3] [--harm=2] [--min=5] [--only=q001,q002] [--usd-per-rep=0.08] [--save]
//        --save で <exam-cache>/thought-exam/<計画の名>/run-<n>.inject.json と run-<n>.manifest.json を置く（DB には書かない）・積む口を出す（積むのは統括役の確認の後）
//   ②③ npx tsx --env-file=.env.local scripts/thought-exam.ts --score --on=<考えを渡した回の名> --off=<渡さない回の名> --manifest=<run-n.manifest.json> [--write]
//        控え <exam-cache>/thought-exam/scores.json は on の回の名ごとに置き換え（2度数えない）・表の列は控えの合計
//   ④ npx tsx --env-file=.env.local scripts/thought-exam.ts --predict --label=<回の名> --side=on|off [--manifest=<on の時>] [--write] [--replace]
// 試験: scripts/lib/__tests__/thought-exam.test.ts
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { readRowsUpTo } from "../app/lib/read-all-rows";
import { ownerTextNames } from "../app/lib/second-takeuchi-records";
import { isTestConversation } from "../app/lib/test-conversations";
import { examCacheRoot } from "./lib/llm-cassette";
import { readThoughtLinks } from "./lib/exam-problem-thoughts";
import { ST2_NOT_WORK_CS } from "./lib/second-takeuchi-thoughts";
import {
  examPredictionRows, injectFileOf, keepHumanVerdicts, manifestOf, planThoughtRuns, scorePairOf, sureListOf, thoughtColumnsToWrite, totalScoresOf, withPairScores,
  EXAM_PROBLEM_RE, THOUGHT_EXAM_PREDICTED_BY_PREFIX, type ExamLine, type ExamProblemLite, type ExistingPrediction, type RunManifest, type ScoreLedger, type ThoughtRow,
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
  const only = new Set(arg("only").split(",").filter(Boolean));
  const ids = (JSON.parse(readFileSync(probF, "utf8")) as Array<{ id?: unknown }>).map((p) => String(p?.id ?? "")).filter((id) => EXAM_PROBLEM_RE.test(id) && (!only.size || only.has(id)));
  const lk = await readThoughtLinks(sb);
  if (!lk.links) fail(`考え⇔問題の結びを読めない: ${lk.why}`);
  const thoughts = await readThoughts();
  const p = planThoughtRuns({ problems: ids, links: lk.links!.links, thoughts, reps, minShows, harmPerThought: harm });
  const planId = `thx${jstStamp()}`;
  const nPairs = p.runs.reduce((s, r) => s + r.pairs.length, 0);
  console.log(`計画 ${planId}: 考え ${Object.keys(p.perThought).length}本・回 ${p.runs.length}・問題×考え ${nPairs}・問題×回 ${nPairs * p.reps}（on の回だけ・off は同じ問題の main の結果）・見込み $${(nPairs * p.reps * usd).toFixed(2)}（1問1回 $${usd}）`);
  for (const r of p.runs) console.log(`  回${r.n}: 問題 ${r.pairs.length}（結び ${r.pairs.filter((x) => x.side === "linked").length}・当てすぎを見る ${r.pairs.filter((x) => x.side === "harm").length}）`);
  for (const [id, t] of Object.entries(p.perThought)) console.log(`  ${id}: 結んだ問題 ${t.linked}/${t.linkedAvail}・当てすぎを見る ${t.harm}${t.short ? `・5回に届かない（${t.linked}問×${p.reps}回）` : ""}`);
  console.log(`  外した: 知らない考えの結び ${p.skipped.unknownThought}・試験の外の結び ${p.skipped.notInExam}・当てすぎを見る問題が無い考え ${p.skipped.noHarmPool}`);
  if (!has("save")) { console.log("\n（置かない: --save で渡す文と控えを exam-cache に置く・DB には書かない）"); return; }
  const names = await readNames();
  const byId = new Map(thoughts.map((t) => [t.id, t]));
  const dir = join(LEDGER_DIR, planId);
  mkdirSync(dir, { recursive: true });
  const madeAt = new Date().toISOString();
  console.log(`\n置いた: ${dir}`);
  for (const r of p.runs) {
    const injF = join(dir, `run-${r.n}.inject.json`), manF = join(dir, `run-${r.n}.manifest.json`);
    writeFileSync(injF, JSON.stringify(injectFileOf(r, byId, names), null, 1));
    writeFileSync(manF, JSON.stringify(manifestOf(planId, r, p, byId, madeAt), null, 1));
    console.log(`  回${r.n} の積み方（費用あり・積む前に統括役の確認）:\n    npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --label=${planId}-r${r.n} --owner=作業員W2 --switch=BRAIN_EXAM_INJECT_FILE --env=BRAIN_EXAM_INJECT_FILE=${injF.replace(/\\/g, "/")},EXAM_BRAIN_PROVIDER=openai --cwd=${process.cwd().replace(/\\/g, "/")} --only=${r.pairs.map((x) => x.problem).join(",")} --stage=brain --repeat=${p.reps}`);
    console.log(`    採点: npx tsx --env-file=.env.local scripts/thought-exam.ts --score --on=${planId}-r${r.n} --off=<同じ問題の main の回> --manifest=${manF.replace(/\\/g, "/")}`);
  }
}

async function score() {
  const on = arg("on"), off = arg("off");
  if (!on || !off) fail("--on= と --off= が要る");
  if (on === off) fail("on と off が同じ回");
  const man = readManifest(arg("manifest"));
  const a = readJsonl(join(RESULTS, `${on}.jsonl`)), b = readJsonl(join(RESULTS, `${off}.jsonl`));
  const r = scorePairOf(a.rows, b.rows, man);
  const ledF = join(LEDGER_DIR, "scores.json");
  const led: ScoreLedger = existsSync(ledF) ? (JSON.parse(readFileSync(ledF, "utf8")) as ScoreLedger) : { pairs: {} };
  const replaced = !!led.pairs?.[on];
  const next = withPairScores(led, on, { off, plan: man.plan ?? null, run: man.run ?? null, at: new Date().toISOString(), scores: r.scores });
  const totals = totalScoresOf(next);
  console.log(`採点 on ${on}・off ${off}（読めない行 on ${a.bad}・off ${b.bad}・数えない行 on ${r.skippedOn}・off ${r.skippedOff}）${replaced ? "・控えの同じ回を置き換える" : ""}`);
  for (const x of r.scores) console.log(`  ${x.id}: 渡した ${x.shown}・当たり ${x.hit}（直った ${x.gain}）・外れ ${x.miss}・当てすぎ ${x.harm}・害なし ${x.neutral}・off なし ${x.noOff}`);
  const sure = sureListOf(totals);
  console.log(`合計（控えの回 ${Object.keys(next.pairs).length}）: ${totals.map((x) => `${x.id} ${x.hit}/${x.hit + x.miss}・当てすぎ ${x.harm}`).join("／") || "なし"}`);
  console.log(`確かな物（5回以上・7割・当てすぎ0）: ${sure.map((x) => x.id).join("・") || "なし"}`);
  if (!WRITE) { console.log("\n（書かない: --write で takeuchi_thoughts の3つの数と last_scored_at・控え scores.json へ）"); return; }
  const known = new Set((await readThoughts()).map((t) => t.id));
  const cols = thoughtColumnsToWrite(totals, known);
  const now = new Date().toISOString();
  let wrote = 0;
  for (const c of cols.rows) {
    const { error } = await sb.from("takeuchi_thoughts").update({ hit_n: c.hit_n, miss_n: c.miss_n, outside_n: c.outside_n, last_scored_at: now }).eq("id", c.id);
    if (error) fail(`takeuchi_thoughts に書けない（${c.id}）: ${error.message}`);
    wrote++;
  }
  mkdirSync(LEDGER_DIR, { recursive: true });
  writeFileSync(ledF, JSON.stringify(next, null, 1));
  console.log(`\ntakeuchi_thoughts ${wrote}行（3つの数と last_scored_at だけ）${cols.unknown.length ? `・表に無い考え ${cols.unknown.join(",")} は書かない` : ""}・控え ${ledF}`);
}

async function predict() {
  const label = arg("label"), sideArg = arg("side");
  if (!label) fail("--label= が要る");
  if (sideArg !== "on" && sideArg !== "off") fail("--side は on か off");
  const side: "on" | "off" = sideArg === "on" ? "on" : "off";
  const man = side === "on" ? readManifest(arg("manifest")) : null;
  const lines = readJsonl(join(RESULTS, `${label}.jsonl`));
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
  const built = examPredictionRows({ label, side, lines: lines.rows, problems, manifest: man, thoughts: new Map(thoughts.map((t) => [t.id, t])), names, problemsVersion: version, nowIso: new Date().toISOString() });
  const by = `${THOUGHT_EXAM_PREDICTED_BY_PREFIX}${label}`;
  const existing = await readAll<ExistingPrediction>("takeuchi_predictions", (a, b) => sb.from("takeuchi_predictions").select("target_ref, predicted_by, verdict, verdict_by, verdict_at, miss_layer, miss_thought_id, new_axis, note").eq("target_kind", "send").eq("predicted_by", by).order("id").range(a, b));
  const out = keepHumanVerdicts(built.rows, existing);
  const vc = new Map<string, number>(), lc = new Map<string, number>();
  for (const x of out.rows) { vc.set(String(x.verdict), (vc.get(String(x.verdict)) ?? 0) + 1); if (x.miss_layer) lc.set(x.miss_layer, (lc.get(x.miss_layer) ?? 0) + 1); }
  const s = built.skipped;
  console.log(`予想の行 ${by}（${side}）: ${out.rows.length}行・${[...vc].map(([k, n]) => `${k} ${n}`).join("・")}・外れの層 ${[...lc].map(([k, n]) => `${k} ${n}`).join("・") || "なし"}・人の当たり外れを残す ${out.kept}`);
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
