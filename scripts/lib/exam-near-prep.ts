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
import { dbSnapshotOn, snapshotDay } from "./exam-frozen-input";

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
/**
 * 1つの env の長さの上限（分）。EXAM_NEAR_PREP_MAX_MIN があればそれ。無ければ 45 分か「問題の数＋5 分」の長い方（120 分まで）。
 *   2026-12-27 作業員W2（#1698 頼み3）: 12/25・12/26 の晩の表は 93問を 45分で切られ、main の env で 53・57問しか流れなかった（1問 約49秒・LLM なしでもブレインの読みに 約28秒）。
 *   切られた問題が main の組の欠けの大半（12/26 の -m 22問のうち 19問）＝問題の数に合わせて延ばす（count を渡さない時は今まで通り 45分）
 */
export function nearPrepMaxMin(env: Env = process.env, count?: number): number {
  const n = Number(String(env.EXAM_NEAR_PREP_MAX_MIN ?? "").trim());
  if (Number.isFinite(n) && n > 0) return n;
  const c = Number(count);
  return Number.isFinite(c) && c > 0 ? Math.min(120, Math.max(45, Math.ceil(c) + 5)) : 45;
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

/**
 * 下ごしらえの回の env（純関数）: LLM を呼ばない（probe・録らない）・入力の比べなし・費用の歯止め・止めるファイル
 *   2026-12-27 作業員W2（#1698 (a)・統括役 12/27 10:4x の決め「下ごしらえで埋め込みだけ本当に呼ぶ」）: 埋め込みだけは録音が無ければ本当に呼ぶ（LLM_CASSETTE_EMBED_LIVE=on）。
 *   止めていた時は generateEmbedding が null＝近い番の意見が end=emb で終わり、鍵が要る読みの頼みが作られなかった（embedding_cache に無い文の問題だけ・tml-off-1227 の6問）。
 *   守り（宛先は /v1/embeddings だけ・1問の上限・伏せた文だけ・数と額を控えに）は scripts/lib/llm-cassette.ts の EMBED_LIVE。ほかの LLM は今まで通り呼ばない
 */
export function nearPrepEnv(base: Env, o: { stopFile: string }): Env {
  // 録らないは消すのでなく "off" を入れる（子は --env-file=.env.local で読み直し、node は env に無い鍵だけをファイルから足す＝消すとファイルの値が戻りうる）
  return { ...base, LLM_CASSETTE: "probe", LLM_CASSETTE_PROBE_RECORD: "off", LLM_CASSETTE_EMBED_LIVE: "on", EXAM_INPUT_DIFF: "off", EXAM_MAX_USD: NEAR_PREP_SAFETY_USD.toFixed(2), EXAM_STOP_FILE: o.stopFile, EXAM_NEAR_PREP_CHILD: "1" };
}
/** 下ごしらえの回の brain-exam の引数（純関数）。段は表の回と同じ（全部ブレイン・下書きの問題だけ --draft-ids）・1回・判定なし */
export function nearPrepArgv(o: { label: string; ids: readonly string[]; draftIds: readonly string[] }): string[] {
  const d = o.draftIds.filter((id) => o.ids.includes(id));
  return ["scripts/brain-exam.ts", `--label=${o.label}`, `--only=${o.ids.join(",")}`, "--stage=brain", ...(d.length ? [`--draft-ids=${d.join(",")}`] : []), "--no-judge", "--repeat=1", "--conv=auto", "--input-diff=off"];
}

/** 2026-12-27 W2（#1698 (a)）: 下ごしらえで埋め込みだけ本当に呼んだ数・額・呼ばなかった数（1問の上限・伏せていない文）。結果の行の llmCalls から数える */
export type PrepEmbedLive = { calls: number; usd: number; capped: number; unmasked: number };
export type PrepOutcome = { rows: number; errors: number; problems: number; keyed: Record<string, number>; keyedProblems: number; realUsd: number | null; embed?: PrepEmbedLive };
/** 控え（結果の行の llmCalls・JSON から読んだ物）から埋め込みの数を足す（純関数・llm-cassette の CallRef の live／usd／liveSkip） */
export function addEmbedLive(acc: PrepEmbedLive, calls: unknown): PrepEmbedLive {
  if (!Array.isArray(calls)) return acc;
  for (const c of calls as Array<{ live?: unknown; usd?: unknown; liveSkip?: unknown } | null>) {
    if (!c || typeof c !== "object") continue;
    if (c.live === "embed") { acc.calls++; const u = Number(c.usd); if (Number.isFinite(u) && u > 0) acc.usd += u; }
    if (c.liveSkip === "cap") acc.capped++;
    else if (c.liveSkip === "unmasked") acc.unmasked++;
  }
  return acc;
}
/** 下ごしらえの行に足す埋め込みの数（純関数）: 無ければ空（今までの行のまま） */
export function embedLiveText(e: PrepEmbedLive | undefined): string {
  if (!e || !(e.calls || e.capped || e.unmasked)) return "";
  return `・埋め込みだけ本当に呼んだ ${e.calls}回 $${e.usd.toFixed(4)}${e.capped ? `・1問の上限で呼ばなかった ${e.capped}回` : ""}${e.unmasked ? `・伏せる関数を通っていない文で呼ばなかった ${e.unmasked}回` : ""}`;
}
/** 下ごしらえの回の結果（数だけ・本文は読まない）: 結果の行・失敗の行・鍵が要る読みの頼み（名前ごと）・費用 */
export function readPrepOutcome(resultsDir: string, label: string): PrepOutcome {
  const out: PrepOutcome = { rows: 0, errors: 0, problems: 0, keyed: {}, keyedProblems: 0, realUsd: null };
  const ids = new Set<string>();
  const emb: PrepEmbedLive = { calls: 0, usd: 0, capped: 0, unmasked: 0 };
  try {
    for (const l of readFileSync(join(resultsDir, `${label}.jsonl`), "utf8").split(/\r?\n/)) {
      if (!l.trim()) continue;
      try { const r = JSON.parse(l) as { id?: string; error?: unknown; llmCalls?: unknown }; out.rows++; if (r.error) out.errors++; if (r.id) ids.add(r.id); addEmbedLive(emb, r.llmCalls); } catch { /* 途中の行 */ }
    }
  } catch { /* 結果が無い */ }
  out.problems = ids.size;
  if (emb.calls || emb.capped || emb.unmasked) out.embed = emb;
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
    + `・控えが無かった鍵が要る読み ${k}回 ${r.keyedProblems}問（＝頼みにした・${countsText(r.keyed)}）・費用 ${r.realUsd == null ? "読めない" : `$${r.realUsd.toFixed(3)}`}${embedLiveText(r.embed)}`;
}

/* ───── 2026-12-27 作業員W2（#1698 頼み2・統括役 12/27 6時台）: 係の brain-exam の依頼の下ごしらえ ─────
 * なぜ: 下ごしらえは本物の外れの表（realmiss-table-run）の中にしか無かった＝ほかの組の試験（影の比べ・第二希望・公平な比べの3脚・昼の OpenAI の組）は
 *   最初に流れた脚だけ鍵が要る読みが欠けた（shd1226-off 45回/5問・spco-off-1227 42回/7問・後に流れた脚は 0）。
 * 直し: 係が brain-exam の依頼を流す前に、依頼の問題のうちその写しの日に一度も流れていない問題だけ、依頼の env で LLM を呼ばない回を流して頼みを作る
 *   （解くのは係の exam-near-resolve・$0・時間だけ）。道（いつ流して何を残すか）は scripts/exam-conductor.ts の nearPrepInRun。ここは決め（純関数）だけ。
 * 止める: EXAM_NEAR_PREP_JOBS=off（しない）／shadow（数えて出すだけ）／night（JST 22〜9時だけ流す）。EXAM_NEAR_PREP=off も止める。
 * 数えない依頼: tsc・読むだけ・表の台本（自分で下ごしらえする）・brain-exam 以外の台本・並べるだけ（--report）・判定の比べ・前だけ作る（--baseline-only）・
 *   問題の決まっていない呼び出し（--only なし＝--select=rag・--types だけ）・写しを使わない依頼（EXAM_DB_SNAPSHOT=off＝頼みが出来ない）。
 * 「流れたか」は env に依らない（その日の印と表の控え）: 12/24〜12/27 の組の試験 25本で、後に流れた脚（全部 on・on の側）の欠けは全部 0＝on のスイッチだけが足す鍵の読みは
 *   今は無い。もし出たら後の脚だけの欠けになり、見張り（片方の脚だけ欠けた問題）で見える。
 * 夜だけの依頼（--night）は、下ごしらえで LLM の回を JST 9時の後へ押さない（長さの上限を9時までの分に縮め、5分より少なければしない）。
 */
export type JobNearPrepMode = "on" | "night" | "shadow" | "off";
/** EXAM_NEAR_PREP=off は表と依頼の両方を止める。EXAM_NEAR_PREP_JOBS が無ければ表の shadow に合わせる（依頼だけの決めは EXAM_NEAR_PREP_JOBS が先） */
export function jobNearPrepMode(env: Env = process.env): JobNearPrepMode {
  const top = nearPrepMode(env);
  if (top === "off") return "off";
  const v = String(env.EXAM_NEAR_PREP_JOBS ?? "").trim().toLowerCase();
  const modes: readonly JobNearPrepMode[] = ["off", "shadow", "night", "on"];
  const hit = modes.find((m) => m === v);
  if (hit) return hit;
  return top === "shadow" ? "shadow" : "on";
}
/** JST の時（0〜23） */
export const jstHourOf = (ms: number): number => new Date(ms + 9 * 3600_000).getUTCHours();
/** 夜（JST 22〜9時）の間なら JST 9:00 までの分（切り捨て）。昼（9〜22時）は 0 */
export function minutesToJst9(ms: number): number {
  const h = jstHourOf(ms);
  if (h >= 9 && h < 22) return 0;
  const j = new Date(ms + 9 * 3600_000);
  const nine = Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate() + (h >= 22 ? 1 : 0), 9) - 9 * 3600_000;
  return Math.max(0, Math.floor((nine - ms) / 60_000));
}
/** 夜だけの依頼の下ごしらえに要る残りの分（これより少なければしない） */
export const NIGHT_PREP_MIN_LEFT = 5;

/** 下ごしらえの1つの組（同じ問題の置き場・同じ持っていく引数の呼び出しをまとめた物） */
export type JobPrepGroup = { problems: string | null; ids: string[]; draftIds: string[]; stage: string; extra: string[] };
export type JobExamCalls = { groups: JobPrepGroup[]; skip: string | null; skipped: string[] };

const BRAIN_EXAM_RE = /(?:^|[\\/])brain-exam\.ts$/;
const TABLE_RE = /(?:^|[\\/])realmiss-table-run\.ts$/;
/** 下ごしらえへ持っていく引数（ブレインの入力の作り方を変えうる物だけ: テスト用の会話・決まりの段・つなぐ設計知見・探し尽くしの決まり・固定のヒント） */
export const JOB_PREP_CARRY_ARGS: readonly string[] = ["conv", "kb-rules", "link-kb", "exhausted-rule", "reply-hint-file"];
const argOf = (argv: readonly string[], k: string): string | null => {
  for (const a of argv) { if (a === `--${k}`) return ""; if (a.startsWith(`--${k}=`)) return a.slice(k.length + 3); }
  return null;
};
const idsOf = (v: string | null | undefined): string[] => String(v ?? "").split(",").map((x) => x.trim()).filter((x) => PID_RE.test(x));
const carryOf = (argv: readonly string[]): string[] => JOB_PREP_CARRY_ARGS.map((k) => { const v = argOf(argv, k); return v ? `--${k}=${v}` : null; }).filter((x): x is string => !!x);
/**
 * 依頼の brain-exam の呼び出し（純関数）。cmds は係の splitCmdArgs で分けた引数の列（runner=cmd の時）。既定の runner（brain-exam）は only・stage・draftIds・replyHintFile。
 *   同じ問題の置き場（--problems）で持っていく引数も同じ呼び出しは1つの組にまとめる（問題は和・段がそろわない時は下の決め・段が draft の呼び出しの問題は下書きまで）
 */
export function jobExamCallsOf(j: { runner?: string; readOnly?: boolean; only?: string; stage?: string; draftIds?: string; selectRag?: boolean; replyHintFile?: string; cmds?: ReadonlyArray<ReadonlyArray<string>> }): JobExamCalls {
  if (j.runner === "tsc" || j.runner === "tsc-remote") return { groups: [], skip: "tsc の依頼", skipped: [] };
  if (j.runner === "cmd" && j.readOnly) return { groups: [], skip: "読むだけの依頼", skipped: [] };
  type Call = { problems: string | null; ids: string[]; draftIds: string[]; stage: string; extra: string[] };
  const calls: Call[] = [];
  const skipped: string[] = [];
  if (j.runner === "cmd") {
    for (const argv of j.cmds ?? []) {
      const s = String(argv?.[0] ?? "");
      if (TABLE_RE.test(s)) { skipped.push("表の台本（自分で下ごしらえする）"); continue; }
      if (!BRAIN_EXAM_RE.test(s)) { skipped.push(`brain-exam 以外（${s.split(/[\\/]/).pop() || "?"}）`); continue; }
      if (argOf(argv, "report") !== null) { skipped.push("並べるだけ（--report）"); continue; }
      if (argOf(argv, "judge-compare") !== null) { skipped.push("判定の比べ"); continue; }
      if (argOf(argv, "baseline-only") !== null) { skipped.push("前だけ作る（--baseline-only）"); continue; }
      const ids = idsOf(argOf(argv, "only"));
      if (!ids.length) { skipped.push("問題が決まっていない（--only なし）"); continue; }
      const st = String(argOf(argv, "stage") ?? (argOf(argv, "draft") !== null ? "draft" : "auto")) || "auto";
      calls.push({ problems: argOf(argv, "problems") || null, ids, draftIds: idsOf(argOf(argv, "draft-ids")), stage: st, extra: carryOf(argv) });
    }
  } else {
    const ids = j.selectRag ? [] : idsOf(j.only);
    if (!ids.length) return { groups: [], skip: "問題が決まっていない依頼（only なし・RAG の選び）", skipped: [] };
    calls.push({ problems: null, ids, draftIds: idsOf(j.draftIds), stage: String(j.stage ?? "").trim() || "auto", extra: j.replyHintFile ? [`--reply-hint-file=${j.replyHintFile}`] : [] });
  }
  if (!calls.length) return { groups: [], skip: skipped.length ? `brain-exam の呼び出しが無い（${[...new Set(skipped)].join("・")}）` : "brain-exam の呼び出しが無い", skipped };
  const by = new Map<string, Call[]>();
  for (const c of calls) { const k = [c.problems ?? "", ...c.extra].join("\n"); by.set(k, [...(by.get(k) ?? []), c]); }
  const groups: JobPrepGroup[] = [...by.values()].map((cs) => {
    const ids = [...new Set(cs.flatMap((c) => c.ids))];
    const stages = [...new Set(cs.map((c) => c.stage))];
    // 段がそろわない時: brain と draft だけなら brain で、draft の呼び出しの問題を下書きまで。auto・diff が混じる時は auto（問題ごとに brain-exam が決める）
    const stage = stages.length === 1 ? stages[0] : stages.every((s) => s === "brain" || s === "draft") ? "brain" : "auto";
    const draft = new Set(cs.flatMap((c) => [...c.draftIds, ...(stages.length > 1 && c.stage === "draft" ? c.ids : [])]));
    return { problems: cs[0].problems, ids, draftIds: ids.filter((id) => draft.has(id)), stage, extra: [...cs[0].extra] };
  });
  return { groups, skip: null, skipped };
}

export type JobNearPrepDecision = { run: boolean; mode: JobNearPrepMode; day: string; total: number; unran: string[]; capMin: number; line: string };
/**
 * 依頼の下ごしらえをするか（純関数）。その写しの日に一度も流れていない問題を数え、EXAM_NEAR_PREP_MIN 問以上なら依頼の env で流す。
 *   nightOnly（--night の依頼）: 夜の間は長さの上限を JST 9時までの分に縮める（NIGHT_PREP_MIN_LEFT 分より少なければしない）・昼に入っていればしない
 */
export function decideJobNearPrep(o: { ids: readonly string[]; ran: ReadonlySet<string>; day: string; env?: Env; nowMs?: number; nightOnly?: boolean }): JobNearPrepDecision {
  const env = o.env ?? {};
  const nowMs = o.nowMs ?? Date.now();
  const mode = jobNearPrepMode(env), min = nearPrepMin(env);
  const ids = [...new Set(o.ids.filter((x) => typeof x === "string" && x))];
  const unran = ids.filter((id) => !o.ran.has(id));
  const full = nearPrepMaxMin(env, unran.length);
  const left = o.nightOnly ? minutesToJst9(nowMs) : Infinity;
  const capMin = Math.min(full, left);
  const head = `近い番の頼みの下ごしらえ（#1698・依頼の env）: 写しの日 ${o.day} に一度も流れていない問題 ${unran.length}/${ids.length}`;
  const base = { mode, day: o.day, total: ids.length, unran, capMin };
  if (mode === "off") return { ...base, run: false, line: `${head} → 下ごしらえしない（EXAM_NEAR_PREP_JOBS=off か EXAM_NEAR_PREP=off）` };
  if (!dbSnapshotOn(env)) return { ...base, run: false, line: `${head} → 要らない（EXAM_DB_SNAPSHOT=off の依頼＝写しを使わず鍵が要る読みの頼みが出来ない）` };
  if (!unran.length) return { ...base, run: false, line: `${head} → 要らない（全部の問題がこの日に流れて頼みが出来ている）` };
  if (unran.length < min) return { ...base, run: false, line: `${head} → 流さない（EXAM_NEAR_PREP_MIN=${min} 問より少ない）` };
  if (mode === "shadow") return { ...base, run: false, line: `${head} → 数えるだけ（EXAM_NEAR_PREP_JOBS=shadow）` };
  const h = jstHourOf(nowMs);
  if (mode === "night" && h >= 9 && h < 22) return { ...base, run: false, line: `${head} → 昼は流さない（EXAM_NEAR_PREP_JOBS=night・JST ${h}時）` };
  if (o.nightOnly && left < NIGHT_PREP_MIN_LEFT) return { ...base, run: false, line: `${head} → しない（夜だけの依頼で JST 9時まで ${left}分＝下ごしらえで LLM の回を昼へ押さない）` };
  return { ...base, run: true, line: `${head} → 先に LLM を呼ばない回で頼みを作る（依頼の env・$0・長さの上限 ${capMin}分${capMin < full ? `＝夜だけの依頼なので JST 9時まで（本来 ${full}分）` : ""}）` };
}
/** 依頼の下ごしらえの label（組が2つ以上の時は番号を付ける） */
export const jobPrepLabelOf = (label: string, k = 0): string => `${label}-prep${k > 0 ? k + 1 : ""}`;
/** 依頼の下ごしらえの brain-exam の引数（純関数）。段は依頼と同じ・問題の置き場も同じ・持っていく引数も同じ（無ければ --conv=auto）・1回・判定なし */
export function jobNearPrepArgv(o: { label: string; ids: readonly string[]; stage: string; draftIds: readonly string[]; problems: string | null; extra?: readonly string[] }): string[] {
  const d = o.draftIds.filter((id) => o.ids.includes(id));
  const carry = (o.extra ?? []).filter((a) => JOB_PREP_CARRY_ARGS.some((k) => a.startsWith(`--${k}=`)));
  const conv = carry.find((a) => a.startsWith("--conv=")) ?? "--conv=auto";
  return ["scripts/brain-exam.ts", `--label=${o.label}`, `--only=${o.ids.join(",")}`, `--stage=${o.stage || "auto"}`, ...(d.length ? [`--draft-ids=${d.join(",")}`] : []),
    ...(o.problems ? [`--problems=${o.problems}`] : []), ...carry.filter((a) => !a.startsWith("--conv=")), "--no-judge", "--repeat=1", conv, "--input-diff=off"];
}
/** 依頼の下ごしらえの env（純関数）: 表と同じ LLM を呼ばない形（nearPrepEnv）＋最後の Claude の確かめを外す（係が deepseek-all を付ける＝Claude に行かない） */
export function jobNearPrepEnv(base: Env, o: { stopFile: string }): Env {
  return { ...nearPrepEnv(base, o), LLM_TEST_FINAL_CLAUDE: "0" };
}
/** 依頼の下ごしらえの1行（純関数） */
export function jobPrepLine(r: PrepOutcome, o: { secs: number; code: number | null; timedOut: boolean; asked: number; label: string }): string {
  const k = Object.values(r.keyed).reduce((a, b) => a + b, 0);
  return `下ごしらえ（依頼の env・${o.label}）: ${o.asked}問を頼んで ${r.problems}問が流れた・結果の行 ${r.rows}（失敗 ${r.errors}＝LLM を呼ばない回は答えが無いので失敗で正しい）・${o.secs}秒${o.timedOut ? "（長さの上限で途中で止めた）" : ""}・終わりの番号 ${o.code}`
    + `・控えが無かった鍵が要る読み ${k}回 ${r.keyedProblems}問（＝頼みにした・${countsText(r.keyed)}）・費用 ${r.realUsd == null ? "読めない" : `$${r.realUsd.toFixed(3)}`}${embedLiveText(r.embed)}`;
}
/** 表の控え（<results>/*.realmiss.json）を読む（数えに要る所だけ・読めなければ空） */
export function readTableNotesIn(resultsDir: string): TableNoteLite[] {
  try {
    return readdirSync(resultsDir).filter((f) => f.endsWith(".realmiss.json")).map((f) => { try { return JSON.parse(readFileSync(join(resultsDir, f), "utf8")) as TableNoteLite; } catch { return null; } }).filter((x): x is TableNoteLite => !!x);
  } catch { return []; }
}
