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
// 2026-12-27 作業員W2（#1698 の2つ目の事例・統括役 12/27 19時台「「今日もう流れた」の判定に HEAD（rev）と脚の env（on/off のスイッチ）も入れる」）:
//   ・なぜ: 「流れたか」を問題×写しの日だけで数えていた＝同じ日でも版が変わると、鍵が要る読みの鍵（問題・引数・呼ぶかどうか。埋め込みと p_before は鍵から外す＝exam-frozen-input keyedKey）が変わりうる。
//     12/27 は時計の直し 2bd770123 の後、前の版で流れた問題を「流れた」と数えて下ごしらえを飛ばし、最初の脚だけ欠けた（nlc1227-p1-off の q742・p2-off の q764＝どちらも前に流れたのは
//     e05e51799 の nfe1227-off/on。env の指紋は4本とも同じ c3bc65700c で、違うのは版だけ。どの引数が変わったかは確かめていない＝版で数えれば型ごと止まる）。
//   ・直し: 印に流した時の版（git の短い HEAD）と env の指紋（exam-env-fp の examEnvFingerprintVsBase の hash）を残し（版×env ごとの回を runs に）、
//     数える時は今の版で流れた回だけ数える（readNearRanAt・表の控えも同じ版だけ ranFromNotes(notes, day, head)）。版の無い古い印は流れていない側（下ごしらえをもう一度するだけ・害は時間だけ）。
//     env は数えて1行に出すだけ（同じ版で env が違う問題）＝12/24〜12/27 の組の試験 25本で後の脚の欠けは 0（jobNearPrepMode の上の注）。EXAM_NEAR_PREP_ENV=on で env も合わせる。
//     今の版が読めない時（git が無い）は今まで通り（印があれば流れた）。
// 2026-12-29 作業員W2（台帳 #2072 の B・統括役 12/29 14:55「直し A と B は1組で」）: 依頼の下ごしらえは既定で env も合わせる（nearPrepEnvStrict・EXAM_NEAR_PREP_ENV=off で数えるだけ）。
//   ・なぜ: 「後の脚の欠けは 0」は 12/28 に崩れていた。night-oa-2026-12-28（スイッチを付けない夜の OpenAI の回）は、同じ版 c2d220905 を全部 on の env（rt-on-1228-m・指紋 5c02e80b59）で
//     先に流した 15問を「流れた」と数えて飛ばし、16問で鍵が要る読みが欠けた（15問がその形・見張り quality_daily exam_matmiss:leg が拾った）。12/29 の nmk1890-on は指紋の穴（A）で
//     off と同じ指紋になり 25問全部が欠けた。env が違えば鍵が要る読みの引数が変わりうる＝env が違う回は流れていない側（その env で頼みを作る）。
//   ・「スイッチを付けた依頼だけ合わせる」形は採らない: night-oa のようにスイッチの無い脚が後に流れると同じ欠けが残る（片方の脚だけ守る形）。
//   ・費用: LLM を呼ばない回＝$0・時間だけ（12/27〜28 に env が違うと数えた問題 7本で 57問・night-oa の下ごしらえは 9問 201秒＝1問 約22秒）。表の台本は両方の env で先に作る（env を渡さない）＝変わらない。
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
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

/** 印の1回分（2026-12-27 作業員W2・#1698 の2つ目: 流した時の版 head と env の指紋 envFp を足した。古い形の印は head・envFp が無い＝null） */
export type NearRanRun = { label: string; at: string; keyedMiss: number; head: string | null; envFp: string | null };
/** 印のファイル（上は最後の回・runs は版×env ごとの回を古い順に NEAR_RAN_RUNS_MAX まで） */
export type NearRanMarker = NearRanRun & { runs: NearRanRun[] };
export const NEAR_RAN_RUNS_MAX = 20;
const HEAD_RE = /^[0-9a-f]{7,40}$/;
/** 版の形（git の 16進 7〜40字・小文字にする）。形でなければ null（"?"・空・短い物） */
export const headOf = (v: unknown): string | null => { const s = typeof v === "string" ? v.trim().toLowerCase() : ""; return HEAD_RE.test(s) ? s : null; };
/** 同じ版か（純関数）。長さが違っても短い方が長い方の頭なら同じ（brain-exam は --short・表の台本と係は --short=9・完全な sha も）。形でない版は同じとしない */
export function sameHead(a: unknown, b: unknown): boolean {
  const x = headOf(a), y = headOf(b);
  if (!x || !y) return false;
  return x.length <= y.length ? y.startsWith(x) : x.startsWith(y);
}
const runOf = (v: unknown): NearRanRun | null => {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.label !== "string") return null;
  const k = typeof o.keyedMiss === "number" && Number.isFinite(o.keyedMiss) ? Math.max(0, o.keyedMiss) : 0;
  return { label: o.label, at: typeof o.at === "string" ? o.at : "", keyedMiss: k, head: headOf(o.head), envFp: typeof o.envFp === "string" ? o.envFp : null };
};
/** 印の中の回（純関数）。runs が無い古い形は上の1回だけ（版が無い＝head null）・読めない物は空 */
export function nearRanRunsOf(m: unknown): NearRanRun[] {
  if (!m || typeof m !== "object") return [];
  const rs = (m as { runs?: unknown }).runs;
  const list = Array.isArray(rs) ? rs.map(runOf).filter((x): x is NearRanRun => !!x) : [];
  if (list.length) return list;
  const top = runOf(m);
  return top ? [top] : [];
}
/** 印に1回を足す（純関数）。同じ版・同じ env の前の回は置き換え（版が無い回は置き換えない）、古い順に max 回まで残す。上は足した回 */
export function mergeNearRan(prev: unknown, run: { label: string; at: string; keyedMiss: number; head?: string | null; envFp?: string | null }, max = NEAR_RAN_RUNS_MAX): NearRanMarker {
  const r: NearRanRun = { label: run.label, at: run.at, keyedMiss: Math.max(0, Number(run.keyedMiss) || 0), head: headOf(run.head), envFp: typeof run.envFp === "string" ? run.envFp : null };
  const keep = nearRanRunsOf(prev).filter((p) => !(r.head && sameHead(p.head, r.head) && p.envFp === r.envFp));
  return { ...r, runs: [...keep, r].slice(-Math.max(1, Math.floor(max))) };
}
/**
 * その写しの日にこの問題が流れた印（brain-exam が結果の行を書いた時・失敗の行は置かない）。書けなくても試験は止めない。
 *   2026-12-27（#1698 の2つ目）: 流した時の版 head と env の指紋 envFp も残す（前の回は runs に残す）。別の名前に書いてから移す（読みかけの印を壊さない・移せない時はそのまま書く）
 */
export function markNearRan(snapRoot: string, day: string, pid: string, m: { label: string; keyedMiss: number; at?: string; head?: string | null; envFp?: string | null }): boolean {
  if (!DAY_RE.test(day) || !PID_RE.test(pid)) return false;
  try {
    const d = join(snapRoot, day, NEAR_RAN_DIR);
    mkdirSync(d, { recursive: true });
    const f = join(d, `${pid}.json`);
    let prev: unknown = null;
    try { prev = JSON.parse(readFileSync(f, "utf8")); } catch { /* 無い・読めない＝前の回なし */ }
    const text = JSON.stringify(mergeNearRan(prev, { label: m.label, at: m.at ?? new Date().toISOString(), keyedMiss: m.keyedMiss, head: m.head ?? null, envFp: m.envFp ?? null }));
    const tmp = `${f}.${process.pid}.tmp`;
    try { writeFileSync(tmp, text); renameSync(tmp, f); } catch { try { unlinkSync(tmp); } catch { /* 無い */ } writeFileSync(f, text); }
    return true;
  } catch { return false; }
}
/** その写しの日に流れた問題（印のファイルの名前だけ読む・版を見ない＝今は試験だけが使う。下ごしらえの数えは readNearRanAt） */
export function readNearRan(snapRoot: string, day: string, list: (d: string) => string[] = (d) => readdirSync(d)): Set<string> {
  const out = new Set<string>();
  if (!DAY_RE.test(day)) return out;
  try { for (const f of list(join(snapRoot, day, NEAR_RAN_DIR))) { const m = /^([A-Za-z0-9_-]{1,64})\.json$/.exec(f); if (m) out.add(m[1]); } } catch { /* 印の置き場が無い */ }
  return out;
}

/** 今の版で数える時に渡す物: head＝今の版（形でなければ今まで通り）・envFp＝今の env の指紋（null＝見ない）・envStrict＝env も合わせる（係は nearPrepEnvStrict＝既定 合わせる） */
export type NearRanWant = { head: string | null; envFp?: string | null; envStrict?: boolean };
/** 版で数えた結果: ran＝今の版で流れた問題・otherHead＝前の版でだけ流れた・legacy＝版の無い古い印だけ・envDiff＝同じ版で env が違う回だけ（envStrict でなければ ran にも入る＝数えるだけ） */
export type NearRanAt = { ran: Set<string>; otherHead: string[]; legacy: string[]; envDiff: string[]; head: string | null; envStrict: boolean };
export type NearRanClass = "ran" | "envDiff" | "otherHead" | "legacy" | "none";
/** env も合わせるか。2026-12-29 作業員W2（#2072 の B）: 既定で合わせる（同じ版で env が違う回は流れていない側）・EXAM_NEAR_PREP_ENV=off で数えるだけ（12/27〜12/29 の形） */
export const nearPrepEnvStrict = (env: Env = process.env): boolean => String(env.EXAM_NEAR_PREP_ENV ?? "").trim().toLowerCase() !== "off";
/**
 * 1つの印の分け（純関数）。exists＝印のファイルがある（中身が読めなくても）。
 *   今の版が読めない（want.head が形でない）時は今まで通り: 印があれば "ran"。今の版がある時: 同じ版の回があれば "ran"（env を見る時に同じ env の回が無ければ "envDiff"）・
 *   版の書かれた回が全部ほかの版なら "otherHead"・版の書かれた回が無い（古い形・読めない）なら "legacy"
 */
export function nearRanClassOf(marker: unknown, exists: boolean, want: NearRanWant): NearRanClass {
  if (!exists) return "none";
  const head = headOf(want.head);
  if (!head) return "ran";
  const runs = nearRanRunsOf(marker);
  const same = runs.filter((r) => sameHead(r.head, head));
  if (same.length) {
    const fp = typeof want.envFp === "string" ? want.envFp : null;
    return fp === null || same.some((r) => r.envFp === fp) ? "ran" : "envDiff";
  }
  return runs.some((r) => r.head) ? "otherHead" : "legacy";
}
const readOrNull = (f: string): string | null => { try { return readFileSync(f, "utf8"); } catch { return null; } };
/** その写しの日に、今の版で流れた問題（問題ごとに印の中身を読む・ids の外は読まない）。read はテスト用 */
export function readNearRanAt(snapRoot: string, day: string, ids: readonly string[], want: NearRanWant, read: (f: string) => string | null = readOrNull): NearRanAt {
  const envStrict = !!want.envStrict;
  const out: NearRanAt = { ran: new Set(), otherHead: [], legacy: [], envDiff: [], head: headOf(want.head), envStrict };
  if (!DAY_RE.test(day)) return out;
  for (const id of new Set(ids)) {
    if (typeof id !== "string" || !PID_RE.test(id)) continue;
    const text = read(join(snapRoot, day, NEAR_RAN_DIR, `${id}.json`));
    let m: unknown = null;
    if (text != null) { try { m = JSON.parse(text); } catch { m = null; } }
    const c = nearRanClassOf(m, text != null, want);
    if (c === "ran") out.ran.add(id);
    else if (c === "envDiff") { out.envDiff.push(id); if (!envStrict) out.ran.add(id); }
    else if (c === "otherHead") out.otherHead.push(id);
    else if (c === "legacy") out.legacy.push(id);
  }
  return out;
}
/** 印と表の控え（ranFromNotes）を合わせる（純関数）。控えで流れた問題は「前の版」「古い印」（と env を合わせる時の「env が違う」）から外す */
export function withNotesRan(at: NearRanAt, fromNotes: ReadonlySet<string>): NearRanAt {
  const ran = new Set([...at.ran, ...fromNotes]);
  const left = (xs: readonly string[]) => xs.filter((x) => !ran.has(x));
  return { ...at, ran, otherHead: left(at.otherHead), legacy: left(at.legacy), envDiff: at.envStrict ? left(at.envDiff) : [...at.envDiff] };
}
/** 版で数えた数（純関数）。ids を渡すとその問題だけ */
export function nearRanCountsOf(at: NearRanAt, ids?: readonly string[]): { otherHead: number; legacy: number; envDiff: number } {
  const inIds = ids ? new Set(ids) : null;
  const n = (xs: readonly string[]) => (inIds ? xs.filter((x) => inIds.has(x)) : xs).length;
  return { otherHead: n(at.otherHead), legacy: n(at.legacy), envDiff: n(at.envDiff) };
}
/** 版で数えた中身（純関数・決めの1行の括弧に入れる）。ids を渡すとその問題だけ数える */
export function nearRanVerText(at: NearRanAt, ids?: readonly string[]): string {
  if (!at.head) return "版を読めない＝印があれば流れたと数える（今まで通り）";
  const c = nearRanCountsOf(at, ids);
  const parts = [`版 ${at.head.slice(0, 9)} で流れた回だけ数えた`];
  if (c.otherHead) parts.push(`前の版でだけ流れた ${c.otherHead}問`);
  if (c.legacy) parts.push(`版の無い古い印 ${c.legacy}問`);
  if (c.envDiff) parts.push(at.envStrict ? `同じ版で env が違う ${c.envDiff}問（流れていない側）` : `同じ版で env が違う ${c.envDiff}問（数えるだけ・EXAM_NEAR_PREP_ENV=off）`);
  return parts.join("・");
}

/** 表の控え（<label>.realmiss.json）のうち数えに使う所 */
export type TableNoteLite = { snapDay?: string; head?: string; parts?: Array<{ ids?: string[]; skipped?: string; completed?: boolean; exit?: number | null }> };
/**
 * 表の控えから、その写しの日に流れ切った回の問題（純関数）。印（near-ran）を置く前の晩の回も数える。
 *   途中で止まった回（completed=false）はどの問題まで流れたか分からない＝数えない（下ごしらえをもう一度するだけ・害は時間だけ）
 *   2026-12-27（#1698 の2つ目）: head（今の版）を渡すと同じ版の控えだけ数える（版の無い控えも数えない）。渡さない・形でない時は今まで通り
 */
export function ranFromNotes(notes: ReadonlyArray<TableNoteLite | null | undefined>, day: string, head?: string | null): Set<string> {
  const out = new Set<string>();
  const h = headOf(head);
  for (const n of notes) {
    if (!n || n.snapDay !== day) continue;
    if (h && !sameHead(n.head, h)) continue;
    for (const p of n.parts ?? []) {
      if (!p || p.skipped || !Array.isArray(p.ids)) continue;
      const done = p.completed === true || (p.completed === undefined && p.exit === 0);
      if (done) for (const id of p.ids) out.add(id);
    }
  }
  return out;
}

export type NearPrepDecision = { run: boolean; mode: NearPrepMode; day: string; total: number; unran: string[]; sides: NearPrepSide[]; line: string; unranBySide?: Partial<Record<NearPrepSide, string[]>> };
/** env の呼び名（決めの1行と下ごしらえの1行で同じ字） */
export const nearPrepSideName = (side: NearPrepSide): string => (side === "main" ? "main の env" : "全部 on の env");
/**
 * 下ごしらえをするか（純関数）。表の問題のうち、その写しの日に一度も流れていない問題を数え、EXAM_NEAR_PREP_MIN 問以上なら流す。
 *   main の組: main の env と全部 on の env の両方で作る（nearPrepSides）。全部 on の組: main の組が流れていれば 0 問＝流さない。0 でなければ自分の env で作る
 *   2026-12-31 統括役（#1698・#1983・流れの点検 exam_matmiss_one_leg）: ranBySide を渡すと env ごとに数える（印の env の指紋が合う回だけ「流れた」）。
 *     流れていない問題が EXAM_NEAR_PREP_MIN 問以上の env だけ流し、env ごとの問題を unranBySide に返す（unran は和）。渡さない時は今まで通り（ran を全部の env に使う）。
 *     なぜ: 表の下ごしらえは版だけで数えていた＝12/30 の晩、同じ日に別のスイッチの組（rf1771 の off／on）で流れた 15問を「流れた」として飛ばし、
 *     表の env の鍵が要る読みが欠けた（rt-main-1230-m 2問・rt-on-1230-m 14問・rt-on-1230-a 1問＝片方の脚だけ欠けた 27問のうち 15）。
 *     係の依頼の下ごしらえは 12/29 から env も合わせている（#2072 の B・nearPrepEnvStrict）＝表の台本だけ取り残されていた
 */
export function decideNearPrep(o: { ids: readonly string[]; ran: ReadonlySet<string>; day: string; group: "main" | "on"; env?: Env; ver?: string; ranBySide?: Partial<Record<NearPrepSide, ReadonlySet<string>>> }): NearPrepDecision {
  const env = o.env ?? {};
  const mode = nearPrepMode(env), min = nearPrepMin(env);
  const ids = [...new Set(o.ids)];
  const want: NearPrepSide[] = o.group === "main" ? nearPrepSides(env) : ["on"];
  // env ごと（ranBySide を渡した時）: env ごとに流れていない問題を数え、unran はその和（渡し忘れた env は ran で数える）
  const by: Partial<Record<NearPrepSide, string[]>> | null = o.ranBySide ? (Object.fromEntries(want.map((sd) => [sd, ids.filter((id) => !(o.ranBySide?.[sd] ?? o.ran).has(id))])) as Partial<Record<NearPrepSide, string[]>>) : null;
  const unran = by ? ids.filter((id) => want.some((sd) => (by?.[sd] ?? []).includes(id))) : ids.filter((id) => !o.ran.has(id));
  // env ごとの時は、流れていない問題が EXAM_NEAR_PREP_MIN 問以上の env だけ流す
  const sides: NearPrepSide[] = by ? want.filter((sd) => (by?.[sd]?.length ?? 0) >= min) : want;
  const per = by ? `（${want.map((sd) => `${nearPrepSideName(sd)} ${(by?.[sd] ?? []).length}`).join("・")}）` : "";
  const head = `近い番の頼みの下ごしらえ（#1698）: 写しの日 ${o.day} に一度も流れていない問題 ${unran.length}/${ids.length}${per}${o.ver ? `（${o.ver}）` : ""}`;
  const base = { mode, day: o.day, total: ids.length, unran, sides, ...(by ? { unranBySide: by } : {}) };
  if (mode === "off") return { ...base, run: false, line: `${head} → 下ごしらえしない（EXAM_NEAR_PREP=off）` };
  if (!unran.length) return { ...base, run: false, line: `${head} → 要らない（全部の問題がこの日に流れて頼みが出来ている）` };
  if (by ? !sides.length : unran.length < min) return { ...base, run: false, line: `${head} → 流さない（EXAM_NEAR_PREP_MIN=${min} 問より少ない）` };
  if (mode === "shadow") return { ...base, run: false, line: `${head} → 数えるだけ（EXAM_NEAR_PREP=shadow）` };
  const what = sides.map((sd) => (by ? `${nearPrepSideName(sd)} ${(by[sd] ?? []).length}問` : nearPrepSideName(sd))).join("→");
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
 * 2026-12-31 統括役（#1698）: 下ごしらえの回で結果の行があった問題と、問題ごとの頼みの数（鍵が要る読みの控えが無かった回・matmiss の byProblem）。読めない物は空。
 *   下ごしらえの行は LLM を呼ばない回なので失敗の行になり、brain-exam は印（near-ran）を置かない＝表の台本がこの問題に env の指紋で印を置く（置かないと全部 on の組が同じ問題をもう一度下ごしらえする）
 */
export function readPrepRan(resultsDir: string, label: string): { ids: string[]; keyedBy: Record<string, number> } {
  const ids = new Set<string>();
  try {
    for (const l of readFileSync(join(resultsDir, `${label}.jsonl`), "utf8").split(/\r?\n/)) {
      if (!l.trim()) continue;
      try { const r = JSON.parse(l) as { id?: unknown }; if (typeof r.id === "string" && PID_RE.test(r.id)) ids.add(r.id); } catch { /* 途中の行 */ }
    }
  } catch { /* 結果が無い */ }
  const keyedBy: Record<string, number> = {};
  try {
    const j = JSON.parse(readFileSync(join(resultsDir, `${label}.matmiss.json`), "utf8")) as { byProblem?: Record<string, unknown> };
    for (const [id, v] of Object.entries(j.byProblem ?? {})) { const k = Number(v); if (id !== "?" && PID_RE.test(id) && Number.isFinite(k) && k > 0) keyedBy[id] = k; }
  } catch { /* 写しを使わない回 */ }
  return { ids: [...ids], keyedBy };
}
/** 2026-12-31 統括役（#1698）: 下ごしらえで流れた問題＝頼んだ問題のうち結果の行がある物（純関数・頼んだ順・重なりは1つ）。この問題にだけ env の指紋で印を置く */
export function prepRanIdsOf(asked: readonly string[], ranIds: readonly string[] | undefined): string[] {
  const r = new Set(ranIds ?? []);
  return [...new Set(asked)].filter((id) => r.has(id));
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
 *   → 2026-12-29 作業員W2（#2072 の B）: 出た（12/28 night-oa 16問・12/29 nmk1890-on 25問・見張り exam_matmiss:leg が拾った）＝係は既定で env も合わせる（nearPrepEnvStrict・ファイルの頭の注）。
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
export function decideJobNearPrep(o: { ids: readonly string[]; ran: ReadonlySet<string>; day: string; env?: Env; nowMs?: number; nightOnly?: boolean; ver?: string }): JobNearPrepDecision {
  const env = o.env ?? {};
  const nowMs = o.nowMs ?? Date.now();
  const mode = jobNearPrepMode(env), min = nearPrepMin(env);
  const ids = [...new Set(o.ids.filter((x) => typeof x === "string" && x))];
  const unran = ids.filter((id) => !o.ran.has(id));
  const full = nearPrepMaxMin(env, unran.length);
  const left = o.nightOnly ? minutesToJst9(nowMs) : Infinity;
  const capMin = Math.min(full, left);
  const head = `近い番の頼みの下ごしらえ（#1698・依頼の env）: 写しの日 ${o.day} に一度も流れていない問題 ${unran.length}/${ids.length}${o.ver ? `（${o.ver}）` : ""}`;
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
