// scripts/lib/exam-matmiss-legs.ts — 依頼ごと・脚ごとの鍵が要る読みの欠けを DB（quality_daily exam_matmiss:leg）に残し、
//   流れの点検が「前の晩に片方の脚だけ欠けた問題」を数える（台帳 #1698 頼み5・LLM なし）
//
// 2026-12-27 作業員W2（台帳 #1698 頼み5・統括役 12/27 6時台の頼み「見張りの1行: 依頼ごとの鍵が要る読みの欠け（matmiss の skip と問題の数）を、
//   係が exam_runs か quality_daily に残してください。流れの点検（正本 scripts/lib/improve-flow-bottlenecks.ts）には、「前の晩の組の試験で、
//   片方の脚だけ欠けた問題が 0」を1行で足してください。results のフォルダを流れの点検から一覧で読むのは遅いです。DB に置いて読む形にしてください。
//   赤の型は stall-types.ts の表にも1行足してください。」）:
//   ①形: 書く側＝依頼の終わり（係の finish）に1回・脚ごとに1行（順に行う手）。読む側＝流れの点検の1行（判定する晩ごとに 緑／赤／？ の分かれ道）。
//   ②前提: 鍵が要る読み（近い竹内さんの番 match_conductor_focus・番の形 conductor_turn_vectors・書き方の例 takeuchi_compose_examples）の頼みは、
//      その写しの日にその問題が初めて流れた時にでき、依頼の後に解く（係の nearResolveHook）＝同じ写しの日の後の脚だけ材料が揃う。
//      12/24〜12/27 の exam-night の matmiss.json 25本のうち欠けのある10本は全部最初の脚（後の脚は全部 0）。
//      入口: brain-exam の <label>.matmiss.json（写しを使う回は欠け 0 でも書く）と <label>.jsonl（流れた問題＝error の無い行）。
//      出口: quality_daily（day＝晩の鍵＝依頼を始めた時の JST 日付を12時で切った日・metric exam_matmiss:leg:<係の通り道>・scope all・
//      1晩1通り道1行の detail.legs に脚を label で足す・同じ脚は上書き）。
//      例外: 写しを使わない回（matmiss.json が無い）は書かない・下ごしらえ（-prep…）と入力の下見（-probe-off/on）は比べる脚でないので書かない・
//      依頼を始めるより前に書かれた matmiss.json（前の回の残り）は書かない。
//   ③入れ物: quality_daily の1行（value＝欠けた脚・n＝脚・detail.legs＝脚ごとの依頼・写しの日・流れた問題・問題ごとの欠けと読みの名）。新しい列は足さない（DDL なし）。
//      流れの点検は DB の1回の読み（4晩・頁で全部）だけ＝results の一覧は読まない。
//   2026-12-27 作業員W2（統括役 12/27 10:15「scope＝脚の label で書いているので毎回断られる」・係のログ 09:58「quality_daily_scope_chk」）:
//      前の形は scope に脚の label を入れていた＝DB の CHECK（scope は takeuchi・all・draft・employee の4つだけ・quality-daily-scope.ts）に毎回弾かれた。
//      今の形: scope は all の1つ・metric は係の通り道ごとの固定の名（main＝run.lock・remote-<n>＝run-remote-<n>.lock・runner-lock.lockNameOf と同じ読み）・
//      脚は detail.legs に label で足す（読んで足して書く＝1本の通り道は依頼を1本ずつ流すので取り合わない・同じ係の中の書きは順に並べる）。
//      脚ごとに metric の名を作らない（整理の点検「7日書かれていない物差しの名前」が毎晩増える）。書く前に qualityDailyRowProblems で照らす（外れたら書かない）。
//   ④片方の脚だけ: 同じ晩・同じ写しの日に同じ問題を流した脚のうち、欠けた脚と欠けずに流れた脚の両方がある問題（先に流れた脚だけ材料が無い＝比べが不公平）。
//      どの脚でも欠けた問題・1本だけ流れて欠けた問題は数だけ出す（赤にしない＝下ごしらえで作れない物の候補）。
//      片方の脚だけでも、欠けた読みが書き方の例だけの問題は「作れない物」（下書きの道で決まる＝LLM を呼ばない下ごしらえでは作れない）として別に数え、赤にしない。
//      読みの名の無い古い行（12/27 より前の brain-exam）は作れない物に分けない（赤に数える）。
//   ⑤スイッチ: EXAM_MATMISS_LEGS=off で係が書かない（流れの点検の行は ？ になる）。
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { nightKeyOf } from "./exam-night-jobs";
import { qualityDailyRowProblems } from "./quality-daily-scope";

type Env = Record<string, string | undefined>;
const H = 3_600_000, D = 24 * H;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 物差しの名の頭（1行の metric は `${MATMISS_LEG_METRIC}:<係の通り道>`） */
export const MATMISS_LEG_METRIC = "exam_matmiss:leg";
/** scope は quality_daily_scope_chk の通す all だけ（脚や通り道の名は metric と detail に入れる） */
export const MATMISS_LEG_SCOPE = "all";
export const MATMISS_LEG_SOURCE = "scripts/exam-conductor.ts（#1698 頼み5・係が依頼の終わりに脚ごとの鍵が要る読みの欠けを書く）";
/** 係の通り道（純関数・runner-lock.lockNameOf と同じ読み）: --remote でない係＝main（run.lock）・--remote＝remote-<lane>（1〜9・それ以外は 1） */
export function matMissLaneOf(remote: boolean, lane?: string | null): string {
  if (!remote) return "main";
  const n = String(lane ?? "1").trim();
  return `remote-${/^[1-9]$/.test(n) ? n : "1"}`;
}
/** 通り道の名簿（固定・読む側はこの名の行だけ読む） */
export const MATMISS_LEG_LANES: ReadonlyArray<string> = ["main", ...Array.from({ length: 9 }, (_, i) => `remote-${i + 1}`)];
export function matMissLegMetricOf(lane: string): string { return `${MATMISS_LEG_METRIC}:${lane}`; }
export const MATMISS_LEG_METRICS: ReadonlyArray<string> = MATMISS_LEG_LANES.map(matMissLegMetricOf);
/** 下ごしらえ（LLM を呼ばない回）では作れない読み: 書き方の例は下書きの道で決まる（exam-near-prep の pendingByName の注と同じ） */
export const PREP_UNMAKEABLE_READS: ReadonlySet<string> = new Set(["takeuchi_compose_examples"]);
/** 判定する晩: その晩の始まり（JST 22時）からこの時間を過ぎたら、その晩を「前の晩」として見る（JST 4時・朝の流れの点検はその晩を見る） */
export const MATMISS_JUDGE_AFTER_H = 6;
/** 流れの点検が読む晩の数（判定する晩とその前） */
export const MATMISS_READ_NIGHTS = 4;

export function matMissLegsOn(env: Env = process.env): boolean {
  return String(env.EXAM_MATMISS_LEGS ?? "").trim().toLowerCase() !== "off";
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const num = (x: unknown) => { const v = Number(x); return Number.isFinite(v) && v > 0 ? v : 0; };
const posCounts = (x: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (!isObj(x)) return out;
  for (const [k, n] of Object.entries(x)) { const v = Number(n); if (k && Number.isFinite(v) && v > 0) out[k] = v; }
  return out;
};
const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * D).toISOString().slice(0, 10);
const md = (day: string) => `${day.slice(5, 7)}/${day.slice(8, 10)}`;

/** 比べる脚でない label: 依頼の下ごしらえ（exam-near-prep の jobPrepLabelOf: -prep・-prep2…）・表の下ごしらえ（-prep-main・-prep-on）・入力の下見（-probe-off・-probe-on） */
export function isAuxLegLabel(label: string): boolean {
  return /-prep\d*$/.test(label) || /-prep-[a-z]+$/.test(label) || /-probe-(?:off|on)$/.test(label);
}

/** cmd の引数（splitCmdArgs の後）から --label の値（純関数・重ねない・空は外す） */
export function cmdLabelsOf(argvs: ReadonlyArray<ReadonlyArray<string>>): string[] {
  const out = new Set<string>();
  for (const a of Array.isArray(argvs) ? argvs : []) {
    if (!Array.isArray(a)) continue;
    for (let i = 0; i < a.length; i++) {
      const x = String(a[i] ?? "");
      if (x.startsWith("--label=")) { const v = x.slice(8).trim(); if (v) out.add(v); }
      else if (x === "--label") { const v = String(a[i + 1] ?? "").trim(); if (v && !v.startsWith("--")) out.add(v); }
    }
  }
  return [...out];
}

/**
 * 依頼の脚（純関数）。names＝結果の置き場のファイルの名前（<label>.matmiss.json だけ見る）。
 *   依頼の label・cmd の --label の値と、その後に「-」で続く label（表の -m・-a・-g・-x・確かめ直しの -cf）。比べる脚でない物（isAuxLegLabel）は外す
 */
export function jobLegLabelsOf(o: { jobLabel: string; cmdLabels: ReadonlyArray<string>; names: ReadonlyArray<string> }): string[] {
  const bases = [...new Set([o.jobLabel, ...(o.cmdLabels ?? [])].map((x) => String(x ?? "").trim()).filter(Boolean))];
  const out = new Set<string>();
  for (const n of o.names ?? []) {
    const m = /^(.+)\.matmiss\.json$/.exec(String(n ?? ""));
    if (!m) continue;
    const lb = m[1];
    if (isAuxLegLabel(lb)) continue;
    if (bases.some((b) => lb === b || lb.startsWith(`${b}-`))) out.add(lb);
  }
  return [...out].sort();
}

/** 結果の行（<label>.jsonl の文）から流れた問題（error の無い行の id・最初に出た順・重ねない）。読めない行は飛ばす */
export function ranIdsOfJsonl(text: string): string[] {
  const out = new Set<string>();
  for (const l of String(text ?? "").split(/\r?\n/)) {
    const s = l.trim();
    if (!s) continue;
    let r: unknown;
    try { r = JSON.parse(s); } catch { continue; }
    if (!isObj(r) || typeof r.id !== "string" || !r.id || r.error) continue;
    out.add(r.id);
  }
  return [...out];
}

export type MatMissLegDetail = {
  job: string; snapDay: string | null; at: string | null; ran: number; ranIds: string[];
  /** 問題ごとの欠けた回（"?"＝問題の分からない欠けは unknown へ） */ miss: Record<string, number>;
  /** 問題ごとの欠けた読みの名（12/27 からの brain-exam だけ・古い回は空） */ missNames: Record<string, Record<string, number>>;
  unknown: number; keyed: Record<string, number>;
};
/** 1つの脚（1晩1通り道の行の detail.legs の1つになる・skip＝欠けた回・problems＝欠けた問題の数） */
export type MatMissLegRec = { night: string; label: string; skip: number; problems: number; detail: MatMissLegDetail };
/** 1晩1通り道の行の detail（legs は脚の label ごと・同じ label は上書き） */
export type MatMissLaneLeg = MatMissLegDetail & { skip: number; problems: number };
export type MatMissLaneDetail = { lane: string; at: string; legs: Record<string, MatMissLaneLeg> };
export type MatMissLaneQualityRow = { day: string; metric: string; scope: string; value: number; n: number; source: string; detail: MatMissLaneDetail };

/** 1つの脚（純関数）。file は <label>.matmiss.json を JSON で読んだ物（形が違う・無い＝null）。写しの日は file.day（12/27 から）か依頼の env の日 */
export function matMissLegRowOf(o: { label: string; job: string; night: string; file: unknown; ranIds: ReadonlyArray<string>; snapDayFallback?: string | null }): MatMissLegRec | null {
  if (!isObj(o.file) || !o.label || !DAY_RE.test(o.night ?? "")) return null;
  const f = o.file;
  const miss: Record<string, number> = {};
  let unknown = 0;
  for (const [k, v] of Object.entries(posCounts(f.byProblem))) { if (k === "?") unknown += v; else miss[k] = v; }
  const missNames: Record<string, Record<string, number>> = {};
  if (isObj(f.byProblemName)) for (const [pid, m] of Object.entries(f.byProblemName)) { if (pid === "?") continue; const c = posCounts(m); if (Object.keys(c).length) missNames[pid] = c; }
  const snapDay = typeof f.day === "string" && DAY_RE.test(f.day) ? f.day : o.snapDayFallback && DAY_RE.test(o.snapDayFallback) ? o.snapDayFallback : null;
  const ranIds = [...new Set((o.ranIds ?? []).filter((x): x is string => typeof x === "string" && !!x))];
  return {
    night: o.night, label: o.label, skip: num(f.skip), problems: Object.keys(miss).length,
    detail: { job: o.job, snapDay, at: typeof f.at === "string" ? f.at : null, ran: ranIds.length, ranIds, miss, missNames, unknown, keyed: posCounts(f.keyed) },
  };
}

/**
 * 依頼の終わりに脚を集める（結果の置き場の一覧1回・脚ごとに matmiss.json と jsonl を読む）。
 *   t0（依頼を始めた時）より前に書かれた matmiss.json は前の回の残り＝書かない（stale に名前だけ）
 */
export function collectJobMatMissLegs(o: { resultsDir: string; jobLabel: string; cmdLabels: ReadonlyArray<string>; t0: number; snapDayFallback: string | null }): { rows: MatMissLegRec[]; stale: string[] } {
  let names: string[] = [];
  try { names = readdirSync(o.resultsDir).filter((n) => n.endsWith(".matmiss.json")); } catch { return { rows: [], stale: [] }; }
  const rows: MatMissLegRec[] = [], stale: string[] = [];
  const night = nightKeyOf(o.t0);
  for (const lb of jobLegLabelsOf({ jobLabel: o.jobLabel, cmdLabels: o.cmdLabels, names })) {
    const f = join(o.resultsDir, `${lb}.matmiss.json`);
    try { if (statSync(f).mtimeMs < o.t0) { stale.push(lb); continue; } } catch { continue; }
    let file: unknown = null;
    try { file = JSON.parse(readFileSync(f, "utf8")); } catch { continue; }
    let ranIds: string[] = [];
    try { const jl = join(o.resultsDir, `${lb}.jsonl`); if (existsSync(jl)) ranIds = ranIdsOfJsonl(readFileSync(jl, "utf8")); } catch { /* 流れた問題が分からない＝空（欠けは数える） */ }
    const r = matMissLegRowOf({ label: lb, job: o.jobLabel, night, file, ranIds, snapDayFallback: o.snapDayFallback });
    if (r) rows.push(r);
  }
  return { rows, stale };
}

/**
 * 1晩1通り道の行（純関数）: 前の行の detail（無い・形の違う物は空）の legs に脚を label で足す（同じ label は上書き・ほかの脚は残す）。
 *   value＝欠けた脚・n＝脚。scope は all だけ（quality_daily_scope_chk）
 */
export function matMissLaneRowOf(o: { lane: string; night: string; prev: unknown; legs: ReadonlyArray<MatMissLegRec>; nowIso: string }): MatMissLaneQualityRow {
  const legs: Record<string, MatMissLaneLeg> = {};
  const prev = o.prev;
  const pl: Record<string, unknown> = isObj(prev) && isObj(prev.legs) ? prev.legs : {};
  for (const [lb, d] of Object.entries(pl)) if (lb && isObj(d)) legs[lb] = d as unknown as MatMissLaneLeg;
  for (const l of o.legs) if (l.night === o.night && l.label) legs[l.label] = { ...l.detail, skip: l.skip, problems: l.problems };
  const all = Object.values(legs);
  return {
    day: o.night, metric: matMissLegMetricOf(o.lane), scope: MATMISS_LEG_SCOPE, value: all.filter((d) => num(d.problems) > 0).length, n: all.length, source: MATMISS_LEG_SOURCE,
    detail: { lane: o.lane, at: o.nowIso, legs },
  };
}

/** 同じ係（1つの流す役）の中の書きを順に並べる（読んで足して書くの間に、同じ通り道の次の書きが入らない） */
let laneWriteChain: Promise<unknown> = Promise.resolve();
/**
 * 書く（1晩1通り道1行: 前の行を読む → 脚を label で足す → 書く前の照らし → upsert）。脚が無ければ DB を呼ばない。
 *   前の行を読めない時は上書きしない（ok=false・先に書いた脚を消さない）。照らしで外れた行は書かない（ok=false）
 */
export function writeMatMissLegs(sb: SupabaseClient, legs: ReadonlyArray<MatMissLegRec>, lane: string, o: { nowIso?: string } = {}): Promise<{ ok: boolean; n: number; error?: string }> {
  const run = async (): Promise<{ ok: boolean; n: number; error?: string }> => {
    if (!legs.length) return { ok: true, n: 0 };
    if (!MATMISS_LEG_LANES.includes(lane)) return { ok: false, n: 0, error: `知らない係の通り道（${lane}）` };
    const metric = matMissLegMetricOf(lane);
    let n = 0;
    for (const night of [...new Set(legs.map((l) => l.night))].sort()) {
      const mine = legs.filter((l) => l.night === night);
      const { data, error } = await sb.from("quality_daily").select("detail").eq("day", night).eq("metric", metric).eq("scope", MATMISS_LEG_SCOPE).maybeSingle();
      if (error) return { ok: false, n, error: `前の行を読めない（${error.message}）＝上書きしない` };
      const row = matMissLaneRowOf({ lane, night, prev: (data as { detail?: unknown } | null)?.detail ?? null, legs: mine, nowIso: o.nowIso ?? new Date().toISOString() });
      const pr = qualityDailyRowProblems([row]);
      if (pr.badScope.length || pr.dupKeys.length) return { ok: false, n, error: `書く前の照らしで止めた（scope の外 ${pr.badScope.join("・") || "なし"}・重なり ${pr.dupKeys.length}）` };
      const { error: we } = await sb.from("quality_daily").upsert([{ ...row }], { onConflict: "day,metric,scope" });
      if (we) return { ok: false, n, error: we.message };
      n += mine.length;
    }
    return { ok: true, n };
  };
  const p = laneWriteChain.then(run, run);
  laneWriteChain = p.catch(() => undefined);
  return p;
}

/** 係のログの1行（純関数） */
export function matMissLegsLogLine(rows: ReadonlyArray<MatMissLegRec>, stale: ReadonlyArray<string>): string {
  const miss = rows.filter((r) => r.problems > 0);
  const body = rows.length ? `${rows.length}脚（欠けた脚 ${miss.length}${miss.length ? `: ${miss.slice(0, 4).map((r) => `${r.label} ${r.skip}回/${r.problems}問`).join("・")}${miss.length > 4 ? ` ほか${miss.length - 4}` : ""}` : ""}）` : "脚なし";
  return `脚ごとの鍵が要る読みの欠け（#1698 頼み5・quality_daily ${MATMISS_LEG_METRIC}）: ${body}${stale.length ? `・前の回の残りで書かない ${stale.length}（${stale.slice(0, 3).join("・")}）` : ""}`;
}

// ── 流れの点検の側（DB の1回の読み・判定は純関数） ──

export type MatMissLeg = { night: string; label: string; job: string | null; snapDay: string | null; ranIds: string[]; miss: Record<string, number>; missNames: Record<string, Record<string, number>> };
/** nights＝行のある晩（新しい順） */
export type MatMissLegsFact = { nights: string[]; legs: MatMissLeg[] };

/**
 * DB の行（1晩1通り道・detail.legs に脚）を流れの点検の形に（純関数・形の違う行と脚は飛ばす）。
 *   同じ晩の同じ脚が2つの通り道の行にある時（係を替えて流し直した等）は、脚の at が新しい方を使う
 */
export function matMissLegsFactOf(rows: ReadonlyArray<unknown>): MatMissLegsFact {
  const byKey = new Map<string, { leg: MatMissLeg; at: string }>();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!isObj(r) || typeof r.day !== "string" || !DAY_RE.test(r.day)) continue;
    const det = r.detail;
    const ls: Record<string, unknown> | null = isObj(det) && isObj(det.legs) ? det.legs : null;
    if (!ls) continue;
    for (const [label, dv] of Object.entries(ls)) {
      if (!label || !isObj(dv)) continue;
      const d = dv;
      const ranIds = Array.isArray(d.ranIds) ? d.ranIds.filter((x): x is string => typeof x === "string" && !!x) : [];
      const missNames: Record<string, Record<string, number>> = {};
      if (isObj(d.missNames)) for (const [pid, m] of Object.entries(d.missNames)) { const c = posCounts(m); if (Object.keys(c).length) missNames[pid] = c; }
      const miss = posCounts(d.miss);
      delete miss["?"];
      const leg: MatMissLeg = { night: r.day, label, job: typeof d.job === "string" ? d.job : null, snapDay: typeof d.snapDay === "string" && DAY_RE.test(d.snapDay) ? d.snapDay : null, ranIds, miss, missNames };
      const at = typeof d.at === "string" ? d.at : "";
      const k = `${r.day}|${label}`;
      const cur = byKey.get(k);
      if (!cur || at > cur.at) byKey.set(k, { leg, at });
    }
  }
  const legs = [...byKey.values()].map((x) => x.leg);
  return { nights: [...new Set(legs.map((l) => l.night))].sort().reverse(), legs };
}

/** 判定する晩（純関数）: 今の晩の鍵（JST 12時切り）の晩が始まって MATMISS_JUDGE_AFTER_H 時間を過ぎていればその晩、まだならその前の晩 */
export function judgedMatMissNight(nowMs: number): string {
  const k = nightKeyOf(nowMs);
  return nowMs >= Date.parse(`${k}T13:00:00Z`) + MATMISS_JUDGE_AFTER_H * H ? k : shiftDay(k, -1);
}

/** DB から読む（quality_daily の通り道の名簿の名・scope all・判定する晩とその前の晩・頁で全部）。読めなければ null（＝？） */
export async function matMissLegFacts(sb: SupabaseClient, nowMs: number): Promise<MatMissLegsFact | null> {
  const from = shiftDay(judgedMatMissNight(nowMs), -(MATMISS_READ_NIGHTS - 1));
  const { data, error } = await fetchAllRowsResult<{ day: string; metric: string; detail: unknown }>((a, b) => sb.from("quality_daily").select("day, metric, detail").in("metric", [...MATMISS_LEG_METRICS]).eq("scope", MATMISS_LEG_SCOPE).gte("day", from).order("day", { ascending: false }).order("id").range(a, b), { label: "flow exam_matmiss:leg", enabled: true });
  if (error) return null;
  return matMissLegsFactOf(data ?? []);
}

export type OneLegProblem = { snapDay: string | null; id: string; missed: string[]; clean: string[] };
export type MatMissNightTally = {
  night: string; legs: number; jobs: number; missLegs: number;
  /** 片方の脚だけ欠けた（赤に数える） */ oneLeg: OneLegProblem[];
  /** 片方の脚だけ欠けたが、欠けた読みが書き方の例だけ（作れない物・赤にしない） */ unmakeable: OneLegProblem[];
  /** どの脚でも欠けた（2本以上流れて全部欠けた） */ allLegs: number;
  /** 1本だけ流れて欠けた（比べる相手が無い） */ single: number;
};

/** 晩の数え（純関数）。同じ晩・同じ写しの日（不明は「?」で1つ）に同じ問題を流した脚で、欠けた脚と欠けずに流れた脚を分ける */
export function matMissNightTally(f: MatMissLegsFact, night: string): MatMissNightTally {
  const legs = f.legs.filter((l) => l.night === night);
  const t: MatMissNightTally = { night, legs: legs.length, jobs: new Set(legs.map((l) => l.job ?? l.label)).size, missLegs: legs.filter((l) => Object.keys(l.miss).length > 0).length, oneLeg: [], unmakeable: [], allLegs: 0, single: 0 };
  const bySnap = new Map<string, MatMissLeg[]>();
  for (const l of legs) { const k = l.snapDay ?? "?"; bySnap.set(k, [...(bySnap.get(k) ?? []), l]); }
  for (const [snap, group] of [...bySnap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const ids = new Set<string>();
    for (const l of group) { for (const id of l.ranIds) ids.add(id); for (const id of Object.keys(l.miss)) ids.add(id); }
    for (const id of [...ids].sort()) {
      const missed = group.filter((l) => (l.miss[id] ?? 0) > 0);
      if (!missed.length) continue;
      const clean = group.filter((l) => !((l.miss[id] ?? 0) > 0) && l.ranIds.includes(id));
      if (clean.length) {
        const p: OneLegProblem = { snapDay: snap === "?" ? null : snap, id, missed: missed.map((l) => l.label).sort(), clean: clean.map((l) => l.label).sort() };
        // 欠けた脚のどれもが読みの名を持ち、その名が作れない物だけ＝作れない物（名の無い古い行は赤に数える）
        const onlyUnmakeable = missed.every((l) => { const ns = Object.keys(l.missNames[id] ?? {}); return ns.length > 0 && ns.every((n) => PREP_UNMAKEABLE_READS.has(n)); });
        (onlyUnmakeable ? t.unmakeable : t.oneLeg).push(p);
      } else if (missed.length >= 2) t.allLegs++;
      else t.single++;
    }
  }
  return t;
}

/** 流れの点検の判定（純関数）。赤＝判定する晩に片方の脚だけ欠けた問題がある（線 0）。行の無い晩は ？ */
export function matMissOneLegVerdict(f: MatMissLegsFact | null | undefined, nowMs: number): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "unknown", why: `quality_daily（${MATMISS_LEG_METRIC}）を読めない` };
  const night = judgedMatMissNight(nowMs);
  const t = matMissNightTally(f, night);
  // 晩の鍵は JST 12時切り（nightKeyOf）＝次の日の朝 9〜12時に始めた昼の OpenAI の組もこの晩に入る。行が増えるのは次の日の JST 12時まで
  const open = nowMs < Date.parse(`${night}T03:00:00Z`) + D ? "（途中・JST 12時まで増える）" : "";
  if (!t.legs) {
    const last = f.nights[0];
    return { state: "unknown", why: `${md(night)} の晩: 脚ごとの欠けの行（${MATMISS_LEG_METRIC}）が無い（係が #1698 頼み5 の版で回っていない・写しを使う試験が無かった・EXAM_MATMISS_LEGS=off）${last ? `・行のある一番新しい晩 ${md(last)}` : "・行はまだ1本も無い"}` };
  }
  const tail = `脚 ${t.legs}本（依頼 ${t.jobs}）・欠けた脚 ${t.missLegs}・どの脚でも欠けた ${t.allLegs}問（下ごしらえで作れない物の候補）・1本だけ流れて欠けた ${t.single}問${t.unmakeable.length ? `・片方だけでも欠けた読みが書き方の例だけ ${t.unmakeable.length}問（作れない物・数えない）` : ""}`;
  if (!t.oneLeg.length) return { state: "ok", why: `${md(night)} の晩${open}: 片方の脚だけ欠けた問題 0・${tail}` };
  const ex = t.oneLeg.slice(0, 4).map((p) => `${p.id}（欠け ${p.missed.join("・")}／あり ${p.clean.join("・")}${p.snapDay ? `・写し ${md(p.snapDay)}` : ""}）`).join("・");
  return { state: "bad", why: `${md(night)} の晩${open}: 片方の脚だけ欠けた問題 ${t.oneLeg.length}（線 0・${ex}${t.oneLeg.length > 4 ? ` ほか${t.oneLeg.length - 4}` : ""}）＝先に流れた脚だけ材料が無い・${tail}` };
}
