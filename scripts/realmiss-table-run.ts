// scripts/realmiss-table-run.ts — 本物の外れの表を毎晩流す（main の組・作った直しを全部 on の組・比べ・半分ずつ）
//
// 2026-12-23 W2（統括役の頼み・竹内さんの決め 12/23 KB a42e7458「試験の物差しは本物の外れの表1つ・毎晩 main と作った直しを全部 on を比べる」・台帳 #1428）:
//   候補の決まりは scripts/lib/realmiss-candidates.ts・比べの決まりは scripts/lib/realmiss-compare.ts（どちらも純関数＋試験）。表は scripts/brain-exam/realmiss-table.json
//   候補はその夜に1回だけ決めてファイルに置き、main の組と全部 on の組で同じ物を使う（<exam-cache>/realmiss-candidates/<JSTの日>.json・--fresh で作り直す）
//   流し方は brain-exam（--stage=auto＝問題の stage（表は draft）・--no-judge＝道だけ・--conv=auto）。道は realmiss-compare が本番の物差しと同じ線で読み直す
//
// 実行（どれも npx tsx --env-file=.env.local の後ろ）:
//   scripts/realmiss-table-run.ts --list [--fresh] [--with-shadow] [--with-provider] [--with-tool]   候補の一覧（外す物は理由つき）
//   scripts/realmiss-table-run.ts --group=main [--label=rt-main-MMDD] [--repeat=2] [--kind=miss|guard] [--only=q1,q2|@file] [--dry]
//   scripts/realmiss-table-run.ts --group=on [--label=rt-on-MMDD] [--main=rt-main-MMDD] [--half=ab] …   （main の結果があれば終わりに比べる）
//   scripts/realmiss-table-run.ts --compare --main=<label> --on=<label>
//   scripts/realmiss-table-run.ts --bisect=<on の label> [--levels=9]   悪くなった問題だけで候補を半分ずつ on（他の半分は =off）・1つまで降りる
//   scripts/realmiss-table-run.ts --add-lines [--cwd=<作業ツリー>] [--cap-usd=5] [--guard-repeat=1] [--follow-main]   今夜の係への積み方（exam-conductor --add の2行）を出す（既定は積む時の版で2つの組を流す）
import { createClient } from "@supabase/supabase-js";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { examGraph, reach, workingFiles } from "./lib/exam-scope";
import { AIX_TEXT_ENTRIES, candidatesOf, candTally, dropFingerprint, groupEnv, nameRe, pinStageEnv, readsName, tableStageCheck, withTableStages, type CandFacts, type CandIn, type CandOpts, type CandSet, type CandRow, type OverrideRow } from "./lib/realmiss-candidates";
import { compareGroups, groupMismatchNotes, reportLines, type ExamRowLite, type SpecLite, type TableRowLite } from "./lib/realmiss-compare";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { stageText } from "../app/lib/rollout";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
const TABLE_FILE = "scripts/brain-exam/realmiss-table.json";
const SPEC_FILE = "scripts/brain-exam/spec.json";
/** 手で外す名簿（竹内さん待ちのうち台帳・質問の欄に出ない物）{ 名前: 理由 }。統括役・持ち主が足す */
const HOLD_FILE = "scripts/brain-exam/realmiss-hold.json";
const RESULTS_DIR = join("scripts", "brain-exam", "results");
/** 1問1回の費用の中央値（12/23 W2 の実測: ブレイン $0.0070・下書き $0.0280）＝見込みの表示だけ */
const USD_PER_REP = { brain: 0.007, draft: 0.028 };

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
  const facts: CandFacts = { readFiles, examFiles, aixTextFiles, latestCommit, ownerAsks: asks.m };
  const set: CandSet = candidatesOf(ins, facts, opts);
  const table = tableStageCheck(ovr, set);
  const out: CandFile = { at: new Date().toISOString(), day: nightDay(), head: head(), life: { from: life.from, at: life.at }, opts, notes: [extra.note, asks.note, `コミットの題 ${subjects.length}件を見た`], tally: candTally(set.rows), on: set.on, keepOff: set.keepOff, rows: set.rows, table, dropFp: dropFingerprint([...set.on, ...set.keepOff]) };
  if (save) { const p = arg("candidates") || candFile(); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(out, null, 1)); }
  return out;
}
async function loadCandidates(): Promise<CandFile> {
  const f = arg("candidates") || candFile();
  if (!flag("fresh") && existsSync(f)) { const j = readJson<CandFile>(f); if (j?.on) { console.log(`候補: ${f}（${j.at.slice(0, 16)} に決めた物・同じ夜は同じ候補）`); return j; } }
  const j = await gatherCandidates(true); console.log(`候補を決めた: ${arg("candidates") || candFile()}`); return j;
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
type TableFile = { windows: Record<string, { rows: Array<TableRowLite & { kind: "miss" | "guard" }> }> };
function tableRows(): TableRowLite[] {
  const t = readJson<TableFile>(TABLE_FILE);
  if (!t?.windows) throw new Error(`表が読めない: ${TABLE_FILE}`);
  const byId = new Map<string, TableRowLite>();
  for (const w of Object.keys(t.windows).sort()) for (const r of t.windows[w].rows ?? []) byId.set(r.id, { id: r.id, kind: r.kind, watch: r.watch, scene: r.scene, tags: r.tags ?? [] });
  return [...byId.values()].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "miss" ? -1 : 1));
}
function specMap(): Map<string, SpecLite & { stage?: string }> {
  const s = readJson<Array<SpecLite & { stage?: string }>>(SPEC_FILE) ?? [];
  return new Map(s.map((x) => [x.id, x]));
}
function onlyIds(): Set<string> | null {
  const v = arg("only"); if (!v) return null;
  const raw = v.startsWith("@") ? readFileSync(v.slice(1), "utf8") : v;
  return new Set(raw.split(/[\s,]+/).filter(Boolean));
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
type RunNote = { label: string; root: string; group: "main" | "on"; half: string | null; main: string | null; ids: string[]; on: string[]; offN: number; dropFp: string; guardRepeat?: number; stageOverridden: string[]; candidates: string; head: string; at: string; repeat: number; endedAt?: string; exit?: number | null };
const noteFile = (label: string) => join(RESULTS_DIR, `${label}.realmiss.json`);
const compareFile = (label: string) => join(RESULTS_DIR, `${label}.realmiss-compare.json`);

async function runGroup(o: { group: "main" | "on"; label: string; root?: string; half?: string; ids: string[]; repeat: number; guardRepeat?: number; mainLabel: string | null; cand: CandFile; candPath: string }): Promise<number | null> {
  if (o.cand.table?.missingFromDrop?.length) throw new Error(`段の表の yuma・pct の名前が DROP に無い（main で表の段のまま on になる）: ${o.cand.table.missingFromDrop.join(",")}`);
  const { env, on, off } = groupEnv({ group: o.group, set: o.cand, half: o.half });
  const fp = dropFingerprint(env.EXAM_STAGE_TABLE_DROP.split(","));
  const childEnv: NodeJS.ProcessEnv = { ...process.env, ...env };
  const stageOverridden = pinStageEnv(childEnv as Record<string, string | undefined>, on, off);
  const specs = specMap();
  const kindOf = new Map(tableRows().map((t) => [t.id, t.kind]));
  const gr = Math.max(1, Math.min(o.repeat, o.guardRepeat ?? o.repeat));
  const repsOf = (id: string) => (kindOf.get(id) === "guard" ? gr : o.repeat);
  const est = o.ids.reduce((s, id) => s + (specs.get(id)?.stage === "brain" ? USD_PER_REP.brain : USD_PER_REP.draft) * repsOf(id), 0);
  console.log(`■ 本物の外れの表 ${o.group === "main" ? "main の組（候補も外した物も全部 =off）" : `全部 on の組${o.half ? `（半分 ${o.half}）` : ""}`}: ${o.label}`);
  console.log(`  問題 ${o.ids.length}（外れ×${o.repeat}回・守り×${gr}回）・on ${on.length}・off ${off.length}（どれも EXAM_STAGE_TABLE_DROP・${on.length + off.length}名・指紋 ${fp}＝main と全部 on で同じ）${stageOverridden.length ? `・上書きした _STAGE ${stageOverridden.length}（${clip(stageOverridden.join(","), 80)}）` : ""}`);
  if (o.cand.table) console.log(`  段の表: yuma ${o.cand.table.yuma.length}・pct ${o.cand.table.pct.length}（全部 on の候補に ${o.cand.table.inOn.length}・外した ${o.cand.table.excluded.length}${o.cand.table.excluded.length ? `＝${o.cand.table.excluded.map((x) => `${x.sw}（${x.cls}）`).join("・")}` : ""}）`);
  console.log(`  見込み 約 $${est.toFixed(2)}（下書き $${USD_PER_REP.draft}・ブレイン $${USD_PER_REP.brain} の1回の中央値・AIX の回は下書きを作らない分だけ安い）`);
  if (o.half && on.length <= 12) console.log(`  on の名前: ${on.join(",")}`);
  const note: RunNote = { label: o.label, root: o.root ?? o.label, group: o.group, half: o.half ?? null, main: o.mainLabel, ids: o.ids, on, offN: off.length, dropFp: fp, guardRepeat: gr, stageOverridden, candidates: o.candPath, head: head(), at: new Date().toISOString(), repeat: o.repeat };
  mkdirSync(RESULTS_DIR, { recursive: true });
  writeFileSync(noteFile(o.label), JSON.stringify(note, null, 1));
  if (flag("dry")) { console.log("  （--dry: 流さない）"); return 0; }
  const argv = ["scripts/brain-exam.ts", `--label=${o.label}`, `--only=${o.ids.join(",")}`, "--stage=auto", "--no-judge", `--repeat=${o.repeat}`, "--conv=auto"];
  if (gr !== o.repeat) { const rf = join(process.cwd(), RESULTS_DIR, `${o.label}.reps.json`); writeFileSync(rf, JSON.stringify(Object.fromEntries(o.ids.map((id) => [id, repsOf(id)])))); argv.push(`--reps-file=${rf}`); }
  const code = await spawnTsx(argv, childEnv);
  console.log(`  brain-exam の終わり: ${code}`);
  // 終わった印（比べる側が「main がまだ途中」「途中で止まった」を見分ける・groupMismatchNotes）
  writeFileSync(noteFile(o.label), JSON.stringify({ ...note, endedAt: new Date().toISOString(), exit: code }, null, 1));
  return code;
}
function readResults(label: string): ExamRowLite[] {
  const f = join(RESULTS_DIR, `${label}.jsonl`);
  if (!existsSync(f)) return [];
  return readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l) as ExamRowLite; } catch { return null; } }).filter((x): x is ExamRowLite => !!x);
}
function compareAndPrint(mainLabel: string, onLabel: string, only?: Set<string> | null) {
  const main = readResults(mainLabel), on = readResults(onLabel);
  if (!main.length || !on.length) { console.log(`比べられない（結果が無い: main ${main.length}行・on ${on.length}行）`); return null; }
  const table = tableRows().filter((t) => !only || only.has(t.id));
  const mn = readJson<RunNote>(noteFile(mainLabel)), on2 = readJson<RunNote>(noteFile(onLabel));
  const mm = groupMismatchNotes(mn, on2);
  for (const l of mm.notes) console.log(l);
  const rep = compareGroups({ table, specs: specMap(), main, on });
  for (const l of reportLines(rep, { main: mainLabel, on: onLabel })) console.log(l);
  writeFileSync(compareFile(onLabel), JSON.stringify({ main: mainLabel, on: onLabel, at: new Date().toISOString(), groupsOk: mm.ok, groupNotes: mm.notes, ...rep }, null, 1));
  const worse = [...new Set([...rep.guard.worse, ...rep.all.sureWorse])];
  if (worse.length) console.log(`\n  半分ずつ（1行）: npx tsx --env-file=.env.local scripts/realmiss-table-run.ts --bisect=${onLabel}`);
  return rep;
}

// ─── 半分ずつ ─────────────────────────────────────────────────────────────
async function bisect(onLabel: string, levels: number) {
  let label = onLabel;
  for (let lv = 0; lv < levels; lv++) {
    const note = readJson<RunNote>(noteFile(label));
    const cmp = readJson<{ main: string; guard: { worse: string[] }; all: { sureWorse: string[] } }>(compareFile(label));
    if (!note || !cmp) throw new Error(`${label} の控え（${noteFile(label)}）か比べ（${compareFile(label)}）が無い`);
    const worse = [...new Set([...(cmp.guard?.worse ?? []), ...(cmp.all?.sureWorse ?? [])])];
    if (!worse.length) { console.log(`${label}: 悪くなった問題が無い＝絞る物なし`); return; }
    const cand = readJson<CandFile>(note.candidates);
    if (!cand) throw new Error(`候補のファイルが無い: ${note.candidates}`);
    const prefix = note.half ?? "";
    const results: Array<{ half: string; label: string; worse: string[]; on: string[] }> = [];
    for (const h of ["a", "b"]) {
      const half = prefix + h;
      const lb = `${note.root}-${half}`;
      const code = await runGroup({ group: "on", label: lb, root: note.root, half, ids: worse, repeat: note.repeat, guardRepeat: note.repeat, mainLabel: cmp.main, cand, candPath: note.candidates });
      if (code !== 0 && !flag("dry")) console.log(`  ${lb}: brain-exam が ${code} で終わった`);
      const rep = flag("dry") ? null : compareAndPrint(cmp.main, lb, new Set(worse));
      results.push({ half, label: lb, worse: rep ? [...new Set([...rep.guard.worse, ...rep.all.sureWorse])] : [], on: readJson<RunNote>(noteFile(lb))?.on ?? [] });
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

async function main() {
  // --list は既定で夜のファイルに書かない（昼に見ても今夜の候補を先に決めない）。--write で書く
  if (flag("list")) { const c = flag("fresh") || flag("write") || !existsSync(candFile()) ? await gatherCandidates(flag("write")) : (readJson<CandFile>(candFile()) as CandFile); printCandidates(c); if (!flag("write")) console.log("\n（--list は今夜の候補のファイルに書かない・--write で書く）"); return; }
  if (flag("compare")) { const m = arg("main"), o = arg("on"); if (!m || !o) throw new Error("--compare は --main= と --on= が要る"); compareAndPrint(m, o, onlyIds()); return; }
  if (arg("bisect")) { await bisect(arg("bisect"), Math.max(1, Number(arg("levels", "1")) || 1)); return; }
  if (flag("add-lines")) {
    const cwd = arg("cwd", process.cwd()), cap = arg("cap-usd", "5"), d = mmdd(), gr = arg("guard-repeat", "1");
    // --follow-main は既定で付けない: 付けると係が組ごとに流す前に origin/main へ早送りし、2つの組の間に main が進むと版が違う組を比べる（版の差が直りと悪化に入る）。
    //   積む前に作業ツリーを合わせておけば（git merge --ff-only origin/main）2つの組は同じ版。付けたい時だけ --follow-main（比べは版の違いを ⚠ で出す）
    const base = `npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --runner=cmd --owner=W2 --night${flag("follow-main") ? " --follow-main" : ""} --cwd="${cwd}" --cap-usd=${cap}`;
    console.log(`${base} --label=rt-main-${d} --cmd="scripts/realmiss-table-run.ts --group=main --label=rt-main-${d} --repeat=2 --guard-repeat=${gr}"`);
    console.log(`${base} --label=rt-on-${d} --cmd="scripts/realmiss-table-run.ts --group=on --label=rt-on-${d} --main=rt-main-${d} --repeat=2 --guard-repeat=${gr}"`);
    return;
  }
  const group = arg("group") as "main" | "on";
  if (group !== "main" && group !== "on") { console.log("使い方: 頭の説明（--list ／ --group=main|on ／ --compare ／ --bisect= ／ --add-lines）"); process.exit(2); }
  const cand = await loadCandidates();
  const only = onlyIds(), kind = arg("kind");
  const ids = tableRows().filter((t) => (!kind || t.kind === kind) && (!only || only.has(t.id))).map((t) => t.id);
  const missing = ids.filter((id) => !specMap().has(id));
  if (missing.length) throw new Error(`spec に無い問題: ${missing.join(",")}`);
  const label = arg("label", `rt-${group}-${mmdd()}${arg("half") ? `-${arg("half")}` : ""}`);
  const mainLabel = group === "on" ? arg("main", `rt-main-${mmdd()}`) : null;
  const repeat = Math.max(1, Number(arg("repeat", "2")) || 2);
  const code = await runGroup({ group, label, half: arg("half") || undefined, ids, repeat, guardRepeat: Math.max(1, Number(arg("guard-repeat", String(repeat))) || repeat), mainLabel, cand, candPath: arg("candidates") || candFile() });
  if (group === "on" && mainLabel && !flag("dry")) compareAndPrint(mainLabel, label, only);
  if (code !== 0 && !flag("dry")) process.exit(code ?? 1);
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
