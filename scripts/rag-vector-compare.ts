// scripts/rag-vector-compare.ts — 統括の判断の引き方の比べ A2〜A7（台帳 #1726・P0・LLM 0・本文なし・会話 id は頭8字だけ）
//
// 2026-12-25 作業員W2（統括役 12/25 の順 ④「#1726 A2〜A7（埋め込み）」・竹内さん「ちゃんと地図もたせてRAGするとどうなる　ここ細部にこだわって
//   一番質上がる最善の方法を徹底的にみつける AIXブレインによるれんけいしたRAGと地図の連携」・KB ccd50d9a）:
//   --plan  手元の物だけ（DB 0）: 比べる番・手元の埋め込みの有無と日付
//   --fetch 夜だけ（JST 22時〜翌8時半・重い読み）: 近い過去の番の表 conductor_turn_vectors の埋め込み（v1・v2）と進み（その番の時点の見張りの status）、
//           見張りの番 line_watch_turns の brain_action を <exam-cache>/rag-compare/ に置く（会話 id は頭8字・時刻・数だけ＝本文は読まない・埋め込みは呼ばない）
//   --run   LLM 0・DB 0: A0〜A6 を同じ番で比べる（純関数は scripts/lib/rag-vector-compare.ts・A6 の重みは当てはめる組で決めて取っておいた組で測る）
//           [--k=30 --tau=0.05 --beta=0.5 --min-past=5 --min-share=0.02] [--sweep＝近さの数と温度・ブレインの重みを当てはめる組で選んで取っておいた組で測る]
//   A7（統括の判断書 v1）は 12/25 からの記録だけ＝昔の番に無い＝測れない（行に出す）
// 実行: npx tsx --env-file=.env.local scripts/rag-vector-compare.ts --fetch ／ npx tsx scripts/rag-vector-compare.ts --run [--sweep]
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_OPTS, GRAINS, GRAIN_NOTE, MISS_NOTE, compareRecords, type CmpTurn, type EvalRec, type Grain } from "./lib/rag-map-compare";
import { OUTCOME_LABELS, type Milestones } from "./lib/turn-outcomes";
import { fitNightOk } from "./lib/fit-loop";
import {
  VEC_DEFAULT, VEC_METHOD_NOTE, applyMix, brainActOf, fitMixWeights, matchRowsToTurns, unitize, vecBrierTable, vecDiffCI, vecHitTable, vecMissTable, vecStationTable, vectorRecords,
  type MixWeights, type VMethod, type VecCompareOpts, type VecInput, type VecRec, type VecRunStats,
} from "./lib/rag-vector-compare";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const num = (k: string, d: number) => { const v = Number(arg(k, "")); return arg(k, "") !== "" && Number.isFinite(v) ? v : d; };
/** scripts/lib/llm-cassette.examCacheRoot と同じ決まり（LLM の口を読み込まないために写した・scripts/rag-map-compare.ts と同じ） */
function cacheRoot(): string {
  const e = String(process.env.EXAM_CACHE_DIR ?? "").trim();
  if (e) return resolve(e);
  try { return join(dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()), ".claude", "exam-cache"); }
  catch { return resolve("scripts/.exam-cache"); }
}
const dir = arg("dir") || join(cacheRoot(), "full-record");
const rcDir = join(cacheRoot(), "rag-compare");
const VEC_BIN = join(rcDir, "turn-vectors.f32");
const VEC_IDX = join(rcDir, "turn-vectors-index.json");
const BRAIN_FILE = join(rcDir, "brain-moves.json");
const DIMS = 1536;
const readJsonl = <T>(f: string): T[] => readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

type IndexRow = { conv: string; atMs: number; stage: string | null; v1: boolean; v2: boolean };
type VecIndex = { at: string; dims: number; rows: IndexRow[]; badDim: number; source: string };
type BrainFile = { at: string; rows: Array<{ conv: string; sec: number; a: string | null }> };

// ─── 読み（夜だけ）─────────────────────────────────────────────────────────
const sbOf = (): SupabaseClient => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const parseVec = (x: unknown): number[] | null => {
  if (Array.isArray(x)) return x.map(Number);
  if (typeof x === "string" && x.trim().startsWith("[")) { try { return (JSON.parse(x) as unknown[]).map(Number); } catch { return null; } }
  return null;
};
async function fetchAll(): Promise<void> {
  if (!fitNightOk(Date.now())) { console.error("⛔ 埋め込みの読みは重い＝夜だけ（JST 22時〜翌8時半）。昼は --plan か --run（手元の物だけ）"); process.exitCode = 1; return; }
  const sb = sbOf();
  const t0 = Date.now();
  const PAGE = 100;
  const rows: IndexRow[] = [];
  const chunks: Float32Array[] = [];
  let badDim = 0;
  for (let i = 0; ; i += PAGE) {
    const { data, error } = await sb.from("conductor_turn_vectors").select("conversation_id, turn_at, stage, embedding, embedding_v2").order("source_key", { ascending: true }).range(i, i + PAGE - 1);
    if (error) throw new Error(`conductor_turn_vectors: ${error.message}`);
    const xs = (data ?? []) as Array<{ conversation_id: string | null; turn_at: string | null; stage: string | null; embedding: unknown; embedding_v2: unknown }>;
    for (const x of xs) {
      const atMs = Date.parse(String(x.turn_at ?? ""));
      if (!x.conversation_id || !Number.isFinite(atMs)) continue;
      const v1 = parseVec(x.embedding), v2 = parseVec(x.embedding_v2);
      const ok1 = !!v1 && v1.length === DIMS && v1.every(Number.isFinite), ok2 = !!v2 && v2.length === DIMS && v2.every(Number.isFinite);
      if ((v1 && !ok1) || (v2 && !ok2)) badDim++;
      if (!ok1 && !ok2) continue;
      const buf = new Float32Array(2 * DIMS);
      if (ok1) buf.set(v1!, 0);
      if (ok2) buf.set(v2!, DIMS);
      chunks.push(buf);
      rows.push({ conv: String(x.conversation_id).slice(0, 8), atMs, stage: x.stage ?? null, v1: ok1, v2: ok2 });
    }
    if (xs.length < PAGE) break;
  }
  const all = new Float32Array(rows.length * 2 * DIMS);
  chunks.forEach((c, k) => all.set(c, k * 2 * DIMS));
  mkdirSync(rcDir, { recursive: true });
  writeFileSync(VEC_BIN, Buffer.from(all.buffer, all.byteOffset, all.byteLength));
  const at = new Date().toISOString();
  writeFileSync(VEC_IDX, JSON.stringify({ at, dims: DIMS, rows, badDim, source: "conductor_turn_vectors" } satisfies VecIndex));
  const brain: BrainFile["rows"] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, brain_action").order("id", { ascending: true }).range(i, i + 999);
    if (error) throw new Error(`line_watch_turns: ${error.message}`);
    const xs = (data ?? []) as Array<{ conversation_id: string | null; customer_turn_at: string | null; brain_action: string | null }>;
    for (const x of xs) {
      const ms = Date.parse(String(x.customer_turn_at ?? ""));
      if (!x.conversation_id || !Number.isFinite(ms)) continue;
      brain.push({ conv: String(x.conversation_id).slice(0, 8), sec: Math.floor(ms / 1000), a: x.brain_action ?? null });
    }
    if (xs.length < 1000) break;
  }
  writeFileSync(BRAIN_FILE, JSON.stringify({ at, rows: brain } satisfies BrainFile));
  const kinds = { reply: 0, aix: 0, none: 0 };
  for (const b of brain) { const k = brainActOf(b.a); if (!k) kinds.none++; else if (k === "reply") kinds.reply++; else kinds.aix++; }
  console.log([
    `# 読み（${Math.round((Date.now() - t0) / 100) / 10}秒・本文なし・会話 id は頭8字）`,
    `近い過去の番の表: ${rows.length}行（v1 ${rows.filter((r) => r.v1).length}・v2 ${rows.filter((r) => r.v2).length}・次元の合わない埋め込み ${badDim}）→ ${VEC_BIN}（${Math.round(all.byteLength / 1e5) / 10} MB）`,
    `見張りの番の brain_action: ${brain.length}行（返信 ${kinds.reply}・AIX ${kinds.aix}・回っていない ${kinds.none}）→ ${BRAIN_FILE}`,
  ].join("\n"));
}

// ─── 手元の物を読む ─────────────────────────────────────────────────────────
function loadTable() {
  const turnsAll = readJsonl<CmpTurn>(join(dir, "turns.jsonl"));
  const convs = readJsonl<{ conv: string; milestones?: Milestones }>(join(dir, "convs.jsonl"));
  const summary = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")) as { at?: string };
  const snapshotMs = Date.parse(summary.at ?? "");
  if (!Number.isFinite(snapshotMs)) throw new Error("summary.json の at が読めない（表を作った時刻）");
  const ms = new Map(convs.map((c) => [c.conv, c.milestones ?? {}]));
  const turns = turnsAll.filter((t) => t.scope === "in");
  return { turns, ms, snapshotMs, tableAt: summary.at ?? "" };
}
function loadVectors(turns: ReadonlyArray<CmpTurn>) {
  const idx = JSON.parse(readFileSync(VEC_IDX, "utf8")) as VecIndex;
  const raw = readFileSync(VEC_BIN);
  const f32 = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  if (f32.length !== idx.rows.length * 2 * idx.dims) throw new Error(`埋め込みの数が索引と合わない（${f32.length} ≠ ${idx.rows.length}×2×${idx.dims}）＝ --fetch をやり直す`);
  const match = matchRowsToTurns(idx.rows, turns);
  const vec = new Map<string, VecInput>();
  for (const [key, ri] of match.byTurn) {
    const r = idx.rows[ri], o = ri * 2 * idx.dims;
    vec.set(key, { stage: r.stage, v1: r.v1 ? unitize(f32.subarray(o, o + idx.dims)) : null, v2: r.v2 ? unitize(f32.subarray(o + idx.dims, o + 2 * idx.dims)) : null });
  }
  // ブレインの一手は 表の行の塊の時刻 で引く（作る側 conductor-turn-vectors-server も見張りの番を同じ鍵で引く）
  const brain = new Map<string, string>();
  const bc = { file: existsSync(BRAIN_FILE), rows: 0, found: 0, none: 0 };
  if (bc.file) {
    const bf = JSON.parse(readFileSync(BRAIN_FILE, "utf8")) as BrainFile;
    bc.rows = bf.rows.length;
    const bySec = new Map<string, string | null>();
    for (const b of bf.rows) bySec.set(`${b.conv}|${b.sec}`, b.a);
    for (const [key, ri] of match.byTurn) {
      const r = idx.rows[ri], s = Math.floor(r.atMs / 1000);
      const k = [s, s - 1, s + 1].map((x) => `${r.conv}|${x}`).find((x) => bySec.has(x));
      if (!k) continue;
      bc.found++;
      const a = brainActOf(bySec.get(k));
      if (!a) { bc.none++; continue; }
      brain.set(key, a);
    }
  }
  return { idx, match, vec, brain, bc };
}

// ─── 表の書き方 ─────────────────────────────────────────────────────────────
const L: string[] = [];
function showHits(name: string, recs: ReadonlyArray<VecRec>, methods: VMethod[]) {
  const h = vecHitTable(recs, methods);
  L.push(`\n## ${name}（同じ番 ${h.n}・会話 ${new Set(recs.filter((r) => methods.every((m) => r.cand[m])).map((r) => r.conv)).size}）`);
  for (const g of GRAINS) L.push(`  ${GRAIN_NOTE[g]}: ${methods.map((m) => `${m} ${g === "path" ? `1つ目 ${h.hit[m]![g][0]}%` : `${h.hit[m]![g].join("/")}%`}`).join("　")}`);
  return h;
}
function showCI(recs: ReadonlyArray<VecRec>, pairs: Array<[VMethod, VMethod]>) {
  const cell = (a: VMethod, b: VMethod, g: Grain, k: number) => { const c = vecDiffCI(recs, a, b, g, k); return c.diff === null ? "—" : `${c.diff > 0 ? "+" : ""}${c.diff}（${c.lo}〜${c.hi}）`; };
  for (const [a, b] of pairs) L.push(`  ${a}−${b}（点・会話で束ねた 1000回の95%）: 返信の型1つ目 ${cell(a, b, "kind", 1)}・2つ目まで ${cell(a, b, "kind", 2)}・ボタン2つ目まで ${cell(a, b, "button", 2)}・道1つ目 ${cell(a, b, "path", 1)}`);
}
const score12 = (recs: ReadonlyArray<VecRec>, m: VMethod) => { const h = vecHitTable(recs, [m]); return (h.hit[m]!.kind[0] ?? 0) + (h.hit[m]!.kind[1] ?? 0); };

function runCompare(): void {
  const { turns, ms, snapshotMs, tableAt } = loadTable();
  if (!existsSync(VEC_IDX) || !existsSync(VEC_BIN)) { console.error(`⛔ 手元に埋め込みが無い（${VEC_IDX}）＝夜に --fetch`); process.exitCode = 1; return; }
  const { idx, match, vec, brain, bc } = loadVectors(turns);
  const o: VecCompareOpts = { ...VEC_DEFAULT, k: num("k", VEC_DEFAULT.k), tau: num("tau", VEC_DEFAULT.tau), betaBrain: num("beta", VEC_DEFAULT.betaBrain), minPast: num("min-past", VEC_DEFAULT.minPast), minShare: num("min-share", VEC_DEFAULT.minShare) };
  const recs: EvalRec[] = compareRecords(turns, ms, snapshotMs, DEFAULT_OPTS);
  const run = (oo: VecCompareOpts) => vectorRecords({ turns, recs, vec, brain, ms, snapshotMs }, oo);
  const { recs: vr, stats } = run(o);
  const mix = fitMixWeights(vr.filter((r) => r.group === "fit"));
  applyMix(vr, mix.w);
  const fit = vr.filter((r) => r.group === "fit"), hold = vr.filter((r) => r.group === "hold");
  const withB = vr.filter((r) => !!r.brain);

  L.push(`# 統括の判断の引き方の比べ A2〜A6（#1726・LLM 0・DB 0）表 ${tableAt}・埋め込み ${idx.at}・近さ k=${o.k}・温度 ${o.tau}・段の最少 ${o.minPast}・縮め ${o.shrink}・材料の足し 進み ${o.alphaStage}／前の一手 ${o.alphaPrev}・ブレイン ${o.betaBrain}・絞った点数の切り ${o.minShare}`);
  L.push(`届き: 比べの行（A0/A1）${stats.evalRecs}番のうち 埋め込みのある番 ${stats.withVec}（${Math.round((stats.withVec / Math.max(1, stats.evalRecs)) * 1000) / 10}%）・作れた ${stats.built}・前の事例が少ない ${stats.fewPast}`
    + `｜表の行 ${idx.rows.length} のうち 番に結べない ${match.noConv + match.outside}（会話が表に無い ${match.noConv}・7日の内に竹内さんの番が無い ${match.outside}）・次元の合わない埋め込み ${idx.badDim}`);
  L.push(`ブレインの一手: 見張りの番 ${bc.rows}行・結べた番 ${bc.found}（回っていない ${bc.none}）・比べに使えた ${stats.withBrain}（道とボタンまで＝返信の型は記録に無い）`);
  L.push(`方法: ${(["A2v1", "A2", "A3", "A4", "A5", "B", "A6"] as VMethod[]).map((m) => `${m}＝${VEC_METHOD_NOTE[m]}`).join("／")}`);
  L.push(`A7（統括の判断書 v1）: 測れない（12/25 からの記録だけ＝昔の番に無い）`);

  const main: VMethod[] = ["A0", "A1", "A2v1", "A2", "A3", "A4"];
  const hMain = showHits("全部（埋め込みのある番・A6 は当てはめる組が混ざるのでここには出さない）", vr, main);
  showCI(vr, [["A2", "A1"], ["A3", "A1"], ["A4", "A1"], ["A4", "A3"], ["A2", "A2v1"]]);
  const lv = new Map<string, number>(); for (const r of vr) lv.set(r.level3, (lv.get(r.level3) ?? 0) + 1);
  L.push(`  A3 が使った段: ${["L3", "L2", "L1", "L0", "A2"].map((k) => `${k} ${lv.get(k) ?? 0}`).join("・")}`);
  const bt = vecBrierTable(vr, main);
  L.push(`  行き先の Brier（小さいほど良い）と A0 に対する技量: ${OUTCOME_LABELS.map((lab) => `${lab} n${bt[lab].n} 陽${bt[lab].base}% ${main.filter((m) => bt[lab].by[m] !== undefined).map((m) => `${m} ${bt[lab].by[m]}${m === "A0" ? "" : `（${bt[lab].skillVsA0[m]}%）`}`).join(" ")}`).join("｜")}`);
  const best = (["A2v1", "A2", "A3", "A4"] as VMethod[]).slice().sort((a, b) => score12(vr, b) - score12(vr, a))[0];
  for (const m of ["A1", best] as VMethod[]) {
    const mt = vecMissTable(vr, m);
    L.push(`  ${m} の1つ目の外れの型（外れ ${mt.reduce((s, x) => s + x.n, 0)}）: ${mt.map((x) => `${MISS_NOTE[x.type].split("（")[0]} ${x.n}（${x.pct}%）`).join("・")}`);
  }
  L.push(`  駅ごと（返信の型 2つ目まで ${["A1", "A2", "A3", "A4"].join("→")}）: ${vecStationTable(vr, ["A1", "A2", "A3", "A4"]).map((x) => `${x.station} n${x.n} ${(["A1", "A2", "A3", "A4"] as VMethod[]).map((m) => x.kind2[m]).join("→")}`).join("・")}`);

  const hBrain = showHits("ブレインの一手がある番（09/06〜・道とボタンまで）", withB, ["A0", "A1", "A4", "A5", "B"]);
  showCI(withB, [["A5", "A4"], ["B", "A4"], ["A5", "A1"]]);

  L.push(`\n## A6 混ぜの重み（当てはめる組 ${fit.length}番で決めた・${mix.tried}組を試した）: A1 ${mix.w.A1}・A2 ${mix.w.A2}・A4 ${mix.w.A4}・ブレイン ${mix.w.brain}（当てはめる組の返信の型 1つ目 ${mix.kind1}%・2つ目まで ${mix.kind2}%）`);
  const hHold = showHits("取っておいた組（会話の5分の1・A6 の重みを決めていない組）", hold, ["A0", "A1", "A2", "A3", "A4", "A6"]);
  showCI(hold, [["A6", "A1"], ["A6", "A4"], ["A4", "A1"]]);
  const holdB = hold.filter((r) => !!r.brain);
  if (holdB.length) showHits("取っておいた組のうちブレインの一手がある番", holdB, ["A1", "A4", "A5", "B", "A6"]);

  let sweep: Record<string, unknown> | null = null;
  if (argv.includes("--sweep")) {
    L.push(`\n## 感度（近さの数 k と温度・ブレインの重みを当てはめる組の 返信の型 1つ目＋2つ目まで で選び、取っておいた組で測る）`);
    const grid: Array<{ k: number; tau: number; fitA3: number; fitA4: number }> = [];
    let bestA3 = { k: o.k, tau: o.tau, v: -1 }, bestA4 = { k: o.k, tau: o.tau, v: -1 };
    for (const k of [10, 30, 60]) for (const tau of [0.02, 0.05, 0.1, 1]) {
      const xs = run({ ...o, k, tau }).recs.filter((r) => r.group === "fit");
      const a3 = score12(xs, "A3"), a4 = score12(xs, "A4");
      grid.push({ k, tau, fitA3: a3, fitA4: a4 });
      if (a3 > bestA3.v) bestA3 = { k, tau, v: a3 };
      if (a4 > bestA4.v) bestA4 = { k, tau, v: a4 };
    }
    L.push(`  当てはめる組（1つ目＋2つ目まで の和）: ${grid.map((g) => `k${g.k}/τ${g.tau} A3 ${Math.round(g.fitA3 * 10) / 10}・A4 ${Math.round(g.fitA4 * 10) / 10}`).join("｜")}`);
    const holdOf = (oo: VecCompareOpts) => run(oo).recs.filter((r) => r.group === "hold");
    const h3 = vecHitTable(holdOf({ ...o, k: bestA3.k, tau: bestA3.tau }), ["A1", "A3"]), h4 = vecHitTable(holdOf({ ...o, k: bestA4.k, tau: bestA4.tau }), ["A1", "A4"]);
    L.push(`  選んだ A3 k${bestA3.k}/τ${bestA3.tau} → 取っておいた組 返信の型 ${h3.hit.A3!.kind.join("/")}%（A1 ${h3.hit.A1!.kind.join("/")}%・n${h3.n}）`);
    L.push(`  選んだ A4 k${bestA4.k}/τ${bestA4.tau} → 取っておいた組 返信の型 ${h4.hit.A4!.kind.join("/")}%（A1 ${h4.hit.A1!.kind.join("/")}%・n${h4.n}）`);
    const betas: Array<{ beta: number; fitA5: number }> = [];
    let bestB = { beta: o.betaBrain, v: -1 };
    for (const beta of [0.25, 0.5, 1, 2]) {
      const xs = run({ ...o, k: bestA4.k, tau: bestA4.tau, betaBrain: beta }).recs.filter((r) => r.group === "fit" && !!r.brain);
      const v = score12(xs, "A5");
      betas.push({ beta, fitA5: v });
      if (v > bestB.v) bestB = { beta, v };
    }
    const h5 = vecHitTable(holdOf({ ...o, k: bestA4.k, tau: bestA4.tau, betaBrain: bestB.beta }).filter((r) => !!r.brain), ["A4", "A5"]);
    L.push(`  ブレインの重み（当てはめる組・ブレインのある番）: ${betas.map((b) => `β${b.beta} ${Math.round(b.fitA5 * 10) / 10}`).join("・")} → 選んだ β${bestB.beta} → 取っておいた組 A5 ${h5.hit.A5?.kind.join("/")}%（A4 ${h5.hit.A4?.kind.join("/")}%・n${h5.n}）`);
    sweep = { grid, bestA3, bestA4, holdA3: h3, holdA4: h4, betas, bestBeta: bestB, holdA5: h5 };
  }

  const out = arg("out") || join(rcDir, `A2A6-${jstDay(snapshotMs)}.json`);
  mkdirSync(dirname(out), { recursive: true });
  const summaryOut: { at: string; table: string; vectors: string; opts: VecCompareOpts; stats: VecRunStats; match: { noConv: number; outside: number; rows: number }; brain: typeof bc; mix: { w: MixWeights; kind1: number | null; kind2: number | null }; hit: { main: typeof hMain; brain: typeof hBrain; hold: typeof hHold }; brier: typeof bt; best: VMethod; sweep: typeof sweep } = {
    at: new Date().toISOString(), table: tableAt, vectors: idx.at, opts: o, stats, match: { noConv: match.noConv, outside: match.outside, rows: idx.rows.length }, brain: bc,
    mix: { w: mix.w, kind1: mix.kind1, kind2: mix.kind2 }, hit: { main: hMain, brain: hBrain, hold: hHold }, brier: bt, best, sweep,
  };
  writeFileSync(out, JSON.stringify(summaryOut, null, 1));
  L.push(`\n結果: ${out}`);
  console.log(L.join("\n"));
}

function plan(): void {
  const { turns, ms, snapshotMs, tableAt } = loadTable();
  const recs = compareRecords(turns, ms, snapshotMs, DEFAULT_OPTS);
  const has = existsSync(VEC_IDX) && existsSync(VEC_BIN);
  const idx = has ? (JSON.parse(readFileSync(VEC_IDX, "utf8")) as VecIndex) : null;
  console.log([
    `# 段取り（DB 0・LLM 0）表 ${tableAt}・竹内さんの番（申込より前）${turns.length}・比べの行（A0/A1）${recs.length}・会話 ${new Set(recs.map((r) => r.conv)).size}`,
    has && idx ? `手元の埋め込み: ${idx.rows.length}行（${idx.at}・${Math.round(statSync(VEC_BIN).size / 1e5) / 10} MB）・ブレインの一手 ${existsSync(BRAIN_FILE) ? "あり" : "無し"}` : `手元の埋め込み: 無し＝夜に --fetch（近い過去の番の表の埋め込み v1/v2 と見張りの番の brain_action・本文は読まない）`,
    `次: ${has ? "npx tsx scripts/rag-vector-compare.ts --run [--sweep]" : `npx tsx --env-file=.env.local scripts/rag-vector-compare.ts --fetch（JST 22時〜翌8時半）→ --run --sweep`}`,
  ].join("\n"));
}

async function main() {
  if (argv.includes("--fetch")) return fetchAll();
  if (argv.includes("--run")) return runCompare();
  return plan();
}
main().catch((e) => { console.error(`⛔ ${(e as Error).message}`); process.exitCode = 1; });
