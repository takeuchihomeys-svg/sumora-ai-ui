// scripts/lib/exam-near-prep.ts — 本物の外れの表の「近い番の頼みの下ごしらえ」（LLM を呼ばない回で、鍵が要る読みの頼みを先に作って解く）
//
// 2026-12-25 作業員W2（台帳 #1698・KB c0d680dc・統括役 12/25 03時の頼み）:
//   ・なぜ: 鍵が要る読み（近い竹内さんの番 match_conductor_focus・番の形 conductor_turn_vectors・書き方の例 takeuchi_compose_examples）の頼みは、
//     その写しの日にその問題が初めて流れた時にできる（scripts/lib/exam-frozen-input.ts installDbSnapshot）。解き（scripts/exam-near-resolve.ts）は係が
//     依頼の前と後にしか回さない＝表の先に流れる main の組は控えが無いまま回り、後の全部 on の組だけ控えが揃う。比べの道具（realmiss-compare.matMissWhyOf）は
//     片方でも欠けた問題を外す＝比べが空になる（12/24 の晩 rt-main-1224: 外れ 51問・足した 23問の全部・-m 120回・-a 68回）。
//     積む前の関所（EXAM_MATERIAL_GATE）は今ある頼みしか数えない＝まだ作られていない頼みは見えない（同じ晩 14→0 で通った）。
//   ・直し: 表の main の組の回の前に、その写しの日に一度も流れていない問題だけ、LLM を呼ばない回（LLM_CASSETTE=probe・録らない・判定なし）で流して頼みを作る。
//     main の env と全部 on の env の両方で作る（全部 on の候補のスイッチが足す読みもある）→ 解く → それから main と全部 on を流す（$0・時間だけ）。
//     流れたかは「その写しの日の印」（db-snapshot/<日>/near-ran/<問題>.json・brain-exam が結果の行を書くたびに置く）と表の控え（results/*.realmiss.json）で数える。
//   ・止める: EXAM_NEAR_PREP=off（shadow＝数えて出すだけ）。EXAM_NEAR_PREP_MIN（既定 1）問以上の時だけ流す。EXAM_NEAR_PREP_SIDES=main＝main の env だけ。
//     1つの env の長さの上限 EXAM_NEAR_PREP_MAX_MIN（既定 45分・過ぎたら次の問題の前で止める＝片付けはいつも通り）。
//   ・道（いつ流して何を残すか）は scripts/realmiss-table-run.ts runGroup。ここは決め（純関数）と印・結果のファイルの読み書きだけ。
//   ・書き方の例（takeuchi_compose_examples）は下書きの道で決まる（LLM の答え次第）＝LLM を呼ばない回では作り切れないことがある。残った数は出す（隠さない）。
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { snapshotDay } from "./exam-frozen-input";

type Env = Record<string, string | undefined>;
export const NEAR_RAN_DIR = "near-ran";
/** 下ごしらえの回の結果のファイルを移す先（results の下・ほかの数え（results/*.jsonl を全部読む監査）に混ぜない） */
export const NEAR_PREP_RESULTS_SUBDIR = "near-prep";
/** 下ごしらえの回の費用の上限（LLM を呼ばない回なので本来 $0。間違って呼んだ時だけ次の問題の前で止める歯止め） */
export const NEAR_PREP_SAFETY_USD = 0.05;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const PID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export type NearPrepMode = "on" | "shadow" | "off";
export type NearPrepSide = "main" | "on";

export function nearPrepMode(env: Env = process.env): NearPrepMode {
  const v = String(env.EXAM_NEAR_PREP ?? "").trim().toLowerCase();
  return v === "off" ? "off" : v === "shadow" ? "shadow" : "on";
}
export function nearPrepMin(env: Env = process.env): number {
  const n = Number(String(env.EXAM_NEAR_PREP_MIN ?? "").trim());
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}
/** main の組の下ごしらえで作る env（既定 main→全部 on・EXAM_NEAR_PREP_SIDES=main で main だけ） */
export function nearPrepSides(env: Env = process.env): NearPrepSide[] {
  return String(env.EXAM_NEAR_PREP_SIDES ?? "").trim().toLowerCase() === "main" ? ["main"] : ["main", "on"];
}
export function nearPrepMaxMin(env: Env = process.env): number {
  const n = Number(String(env.EXAM_NEAR_PREP_MAX_MIN ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : 45;
}
/** 写しの日（installDbSnapshot の鍵が要る読みと同じ決め方: EXAM_DB_SNAPSHOT_DAY か JST 4:00 区切りの今日） */
export function snapDayOf(env: Env = process.env, nowMs = Date.now()): string {
  return String(env.EXAM_DB_SNAPSHOT_DAY ?? "").trim() || snapshotDay(nowMs);
}
export const prepLabelOf = (label: string, side: NearPrepSide): string => `${label}-prep-${side}`;

/** その写しの日にこの問題が流れた印（brain-exam が結果の行を書いた時・失敗の行は置かない）。書けなくても試験は止めない */
export function markNearRan(snapRoot: string, day: string, pid: string, m: { label: string; keyedMiss: number; at?: string }): boolean {
  if (!DAY_RE.test(day) || !PID_RE.test(pid)) return false;
  try {
    const d = join(snapRoot, day, NEAR_RAN_DIR);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, `${pid}.json`), JSON.stringify({ label: m.label, at: m.at ?? new Date().toISOString(), keyedMiss: Math.max(0, m.keyedMiss || 0) }));
    return true;
  } catch { return false; }
}
/** その写しの日に流れた問題（印のファイルの名前だけ読む） */
export function readNearRan(snapRoot: string, day: string, list: (d: string) => string[] = (d) => readdirSync(d)): Set<string> {
  const out = new Set<string>();
  if (!DAY_RE.test(day)) return out;
  try { for (const f of list(join(snapRoot, day, NEAR_RAN_DIR))) { const m = /^([A-Za-z0-9_-]{1,64})\.json$/.exec(f); if (m) out.add(m[1]); } } catch { /* 印の置き場が無い */ }
  return out;
}

/** 表の控え（<label>.realmiss.json）のうち数えに使う所 */
export type TableNoteLite = { snapDay?: string; parts?: Array<{ ids?: string[]; skipped?: string; completed?: boolean; exit?: number | null }> };
/**
 * 表の控えから、その写しの日に流れ切った回の問題（純関数）。印（near-ran）を置く前の晩の回も数える。
 *   途中で止まった回（completed=false）はどの問題まで流れたか分からない＝数えない（下ごしらえをもう一度するだけ・害は時間だけ）
 */
export function ranFromNotes(notes: ReadonlyArray<TableNoteLite | null | undefined>, day: string): Set<string> {
  const out = new Set<string>();
  for (const n of notes) {
    if (!n || n.snapDay !== day) continue;
    for (const p of n.parts ?? []) {
      if (!p || p.skipped || !Array.isArray(p.ids)) continue;
      const done = p.completed === true || (p.completed === undefined && p.exit === 0);
      if (done) for (const id of p.ids) out.add(id);
    }
  }
  return out;
}

export type NearPrepDecision = { run: boolean; mode: NearPrepMode; day: string; total: number; unran: string[]; sides: NearPrepSide[]; line: string };
/**
 * 下ごしらえをするか（純関数）。表の問題のうち、その写しの日に一度も流れていない問題を数え、EXAM_NEAR_PREP_MIN 問以上なら流す。
 *   main の組: main の env と全部 on の env の両方で作る（nearPrepSides）。全部 on の組: main の組が流れていれば 0 問＝流さない。0 でなければ自分の env で作る
 */
export function decideNearPrep(o: { ids: readonly string[]; ran: ReadonlySet<string>; day: string; group: "main" | "on"; env?: Env }): NearPrepDecision {
  const env = o.env ?? {};
  const mode = nearPrepMode(env), min = nearPrepMin(env);
  const ids = [...new Set(o.ids)];
  const unran = ids.filter((id) => !o.ran.has(id));
  const sides: NearPrepSide[] = o.group === "main" ? nearPrepSides(env) : ["on"];
  const head = `近い番の頼みの下ごしらえ（#1698）: 写しの日 ${o.day} に一度も流れていない問題 ${unran.length}/${ids.length}`;
  const base = { mode, day: o.day, total: ids.length, unran, sides };
  if (mode === "off") return { ...base, run: false, line: `${head} → 下ごしらえしない（EXAM_NEAR_PREP=off）` };
  if (!unran.length) return { ...base, run: false, line: `${head} → 要らない（全部の問題がこの日に流れて頼みが出来ている）` };
  if (unran.length < min) return { ...base, run: false, line: `${head} → 流さない（EXAM_NEAR_PREP_MIN=${min} 問より少ない）` };
  if (mode === "shadow") return { ...base, run: false, line: `${head} → 数えるだけ（EXAM_NEAR_PREP=shadow）` };
  const what = sides.map((s) => (s === "main" ? "main の env" : "全部 on の env")).join("→");
  return { ...base, run: true, line: `${head} → 先に LLM を呼ばない回で頼みを作って解く（${what}・$0）` };
}

/** 下ごしらえの回の env（純関数）: LLM を呼ばない（probe・録らない）・入力の比べなし・費用の歯止め・止めるファイル */
export function nearPrepEnv(base: Env, o: { stopFile: string }): Env {
  // 録らないは消すのでなく "off" を入れる（子は --env-file=.env.local で読み直し、node は env に無い鍵だけをファイルから足す＝消すとファイルの値が戻りうる）
  return { ...base, LLM_CASSETTE: "probe", LLM_CASSETTE_PROBE_RECORD: "off", EXAM_INPUT_DIFF: "off", EXAM_MAX_USD: NEAR_PREP_SAFETY_USD.toFixed(2), EXAM_STOP_FILE: o.stopFile, EXAM_NEAR_PREP_CHILD: "1" };
}
/** 下ごしらえの回の brain-exam の引数（純関数）。段は表の回と同じ（全部ブレイン・下書きの問題だけ --draft-ids）・1回・判定なし */
export function nearPrepArgv(o: { label: string; ids: readonly string[]; draftIds: readonly string[] }): string[] {
  const d = o.draftIds.filter((id) => o.ids.includes(id));
  return ["scripts/brain-exam.ts", `--label=${o.label}`, `--only=${o.ids.join(",")}`, "--stage=brain", ...(d.length ? [`--draft-ids=${d.join(",")}`] : []), "--no-judge", "--repeat=1", "--conv=auto", "--input-diff=off"];
}

export type PrepOutcome = { rows: number; errors: number; problems: number; keyed: Record<string, number>; keyedProblems: number; realUsd: number | null };
/** 下ごしらえの回の結果（数だけ・本文は読まない）: 結果の行・失敗の行・鍵が要る読みの頼み（名前ごと）・費用 */
export function readPrepOutcome(resultsDir: string, label: string): PrepOutcome {
  const out: PrepOutcome = { rows: 0, errors: 0, problems: 0, keyed: {}, keyedProblems: 0, realUsd: null };
  const ids = new Set<string>();
  try {
    for (const l of readFileSync(join(resultsDir, `${label}.jsonl`), "utf8").split(/\r?\n/)) {
      if (!l.trim()) continue;
      try { const r = JSON.parse(l) as { id?: string; error?: unknown }; out.rows++; if (r.error) out.errors++; if (r.id) ids.add(r.id); } catch { /* 途中の行 */ }
    }
  } catch { /* 結果が無い */ }
  out.problems = ids.size;
  try {
    const j = JSON.parse(readFileSync(join(resultsDir, `${label}.matmiss.json`), "utf8")) as { keyed?: Record<string, number>; byProblem?: Record<string, number> };
    out.keyed = { ...(j.keyed ?? {}) };
    out.keyedProblems = Object.entries(j.byProblem ?? {}).filter(([id, n]) => id !== "?" && n > 0).length;
  } catch { /* 写しを使わない回 */ }
  try {
    const c = JSON.parse(readFileSync(join(resultsDir, `${label}.cost.json`), "utf8")) as { total?: { realUsd?: number } };
    out.realUsd = Number(c.total?.realUsd) || 0;
  } catch { /* 費用の控えが無い */ }
  return out;
}
/**
 * 下ごしらえの回の結果のファイル（<label>.*）を results/near-prep/ へ移す（消さない）。
 *   LLM を呼ばない回の答え（stub）を、results/*.jsonl を全部読む監査（揺れ・語の辞書・型の数え）に混ぜない。
 *   本当に呼んだ額がある時（realUsd > 0）は費用の控え（.cost.json）を results に残す＝晩の費用の数えから隠さない
 */
export function movePrepResults(resultsDir: string, label: string, o: { keepCost: boolean }): { moved: string[]; kept: string[] } {
  const moved: string[] = [], kept: string[] = [];
  let files: string[] = [];
  try { files = readdirSync(resultsDir).filter((f) => f.startsWith(`${label}.`)); } catch { return { moved, kept }; }
  const to = join(resultsDir, NEAR_PREP_RESULTS_SUBDIR);
  try { mkdirSync(to, { recursive: true }); } catch { return { moved, kept: files }; }
  for (const f of files) {
    if (o.keepCost && f === `${label}.cost.json`) { kept.push(f); continue; }
    try { renameSync(join(resultsDir, f), join(to, f)); moved.push(f); } catch { kept.push(f); }
  }
  return { moved, kept };
}
/** その日の残った頼み（名前ごと・解いた後に数える。書き方の例は下書きの道で決まり、LLM を呼ばない回では作り切れないことがある） */
export function pendingByName(snapRoot: string, day: string): Record<string, number> {
  const out: Record<string, number> = {};
  if (!DAY_RE.test(day)) return out;
  const p = join(snapRoot, day, "pending");
  if (!existsSync(p)) return out;
  let files: string[] = [];
  try { files = readdirSync(p).filter((f) => f.endsWith(".json")); } catch { return out; }
  for (const f of files) {
    let name = "?";
    try { name = String((JSON.parse(readFileSync(join(p, f), "utf8")) as { name?: string }).name || "?"); } catch { /* 書きかけ */ }
    out[name] = (out[name] ?? 0) + 1;
  }
  return out;
}
/** 名前ごとの数の短い形（純関数）: 「match_conductor_focus 3・takeuchi_compose_examples 1」／無ければ「0」 */
export function countsText(m: Readonly<Record<string, number>>): string {
  const xs = Object.entries(m).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  return xs.length ? xs.map(([k, n]) => `${k} ${n}`).join("・") : "0";
}
/** 下ごしらえの1つの env の1行（純関数） */
export function prepSideLine(side: NearPrepSide, r: PrepOutcome, o: { secs: number; code: number | null; timedOut: boolean; asked: number }): string {
  const k = Object.values(r.keyed).reduce((a, b) => a + b, 0);
  return `下ごしらえ（${side === "main" ? "main の env" : "全部 on の env"}）: ${o.asked}問を頼んで ${r.problems}問が流れた・結果の行 ${r.rows}（失敗 ${r.errors}）・${o.secs}秒${o.timedOut ? "（長さの上限で途中で止めた）" : ""}・終わりの番号 ${o.code}`
    + `・控えが無かった鍵が要る読み ${k}回 ${r.keyedProblems}問（＝頼みにした・${countsText(r.keyed)}）・費用 ${r.realUsd == null ? "読めない" : `$${r.realUsd.toFixed(3)}`}`;
}
