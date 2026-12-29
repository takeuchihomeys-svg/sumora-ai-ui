// scripts/near-key-replay.ts — ⓪ の鍵の当てはめ（#2064）の台本。決まりと数え方は scripts/lib/near-key-replay.ts（純関数・試験あり）
//
// 2026-12-29 作業員W1（統括役 12/29 14時台「今夜は LLM なしの当てはめ」・KB 804474b2・b3d3abd6）:
//   --fetch 夜だけ（JST 22時〜翌8時半・読むだけ）: 近い番の表 conductor_turn_vectors（札・時刻・embedding_v2）と、その会話の判断の digest（段の点検・買う気・気持ち・意図の札だけ）、
//           返信の行の竹内さんの文が約束の形か（真偽だけ・文は持たない）を読み、<exam-cache>/near-key-replay/<晩>/ に置く。本番には書かない。
//           --b2 --cap-usd=0.1: 状況の文 v2（伏せ済み）と「v2＋前の番の読みの1行」を OpenAI の埋め込みで作る（直に呼ぶ＝embedding_cache に書かない・文は手元に残さない・ベクトルだけ）
//           --limit=40: 昼の小さな確かめ（表の頭 40行だけ・置き場は <晩>-sample）
//   --run   LLM 0・DB 0: 置き場の物と全部の記録の番（full-record/turns.jsonl）を結び（送信 ±2分・tableTurnLinksOf）、方法ごとの表を出す（朝の表の材料）
//           [--dir=<置き場>] [--turns=<turns.jsonl>] [--lag=nightly|none] [--boot=1000]
//   出す物は数と方法の名前・札だけ（会話 id・お客様の名前・本文は出さない・置き場の行は会話の頭8字）。台本の終わりは process.exitCode
// 実行: npx tsx --env-file=.env.local scripts/near-key-replay.ts --fetch [--b2 --cap-usd=0.1] ／ npx tsx scripts/near-key-replay.ts --run
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { fitNightKeyOf, fitNightOk } from "./lib/fit-loop";
import { turnKeyMs, unitize } from "./lib/rag-vector-compare";
import { tableTurnLinksOf } from "./lib/turn-backdata";
import { turnRowKindOfActual } from "./lib/turn-row-kind";
import {
  FAMILIES, NEAR_KEY_REPLAY_VERSION, REPLAY_DEFAULT, TABLE_ORDER, b2TextOf, chosenMd, graspLiteOfNames, inBandFidelityOf, prevGraspOf, prodInBandOf, replayAll, statsOf, tableMd,
  type DigestEvent, type GraspLite, type Lag, type ReplayRow, type ReplayTurn, type TurnScore,
} from "./lib/near-key-replay";
import { isPromiseText } from "../app/lib/conductor-near-opinion";
import { DIGEST_SINCE, graspFieldsOf } from "../app/lib/grasp-dictionary";
import { maskForEmbedding } from "../app/lib/pii-mask";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const num = (k: string, d: number) => { const v = Number(arg(k, "")); return arg(k, "") !== "" && Number.isFinite(v) ? v : d; };
/** scripts/lib/llm-cassette.examCacheRoot と同じ決まり（LLM の口を読み込まないために写した・scripts/rag-vector-compare.ts と同じ） */
function cacheRoot(): string {
  const e = String(process.env.EXAM_CACHE_DIR ?? "").trim();
  if (e) return resolve(e);
  try { return join(dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()), ".claude", "exam-cache"); }
  catch { return resolve("scripts/.exam-cache"); }
}
const ROOT = join(cacheRoot(), "near-key-replay");
const DIMS = 1536;
const EMB_USD_PER_MTOK = 0.02; // text-embedding-3-small
type Meta = {
  version: string; at: string; mode: "night" | "sample"; n: number; dims: number;
  has: { v2: string; re: string; b2: string };
  counts: Record<string, number>;
  embed: { texts: number; tokens: number; usd: number; model: string; stopped: boolean } | null;
};
const readJsonl = <T>(f: string): T[] => readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);
const parseVec = (x: unknown): number[] | null => {
  if (Array.isArray(x)) return x.map(Number);
  if (typeof x === "string" && x.trim().startsWith("[")) { try { return (JSON.parse(x) as unknown[]).map(Number); } catch { return null; } }
  return null;
};
const okVec = (v: number[] | null): v is number[] => !!v && v.length === DIMS && v.every(Number.isFinite);
const sbOf = (): SupabaseClient => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const short = (s: string | null | undefined) => (s ? String(s).slice(0, 8) : null);

// ─── 読み（夜だけ・読むだけ）─────────────────────────────────────────
type CtvRow = {
  source_key: string; conversation_id: string | null; property_customer_id: string | null; turn_at: string | null; writer: string | null; focus: string | null;
  route_node: string | null; route_substate: string | null; actual: { route?: string; aix?: string | null; picker?: string | null; shape?: string | null } | null; out_at: string | null;
  g_cp: string | null; g_sig: string | null; g_emo: string | null; g_intent: string | null; g_nop: string | null; embedding_v2: unknown; situation_v2?: string | null;
};
const CTV_SELECT = "source_key, conversation_id, property_customer_id, turn_at, writer, focus, route_node, route_substate, actual, out_at:outcome->>at, "
  + "g_cp:grasp->f->>checkpoint_stage, g_sig:grasp->f->>purchase_signal, g_emo:grasp->f->>emotion, g_intent:grasp->f->>customer_intent, g_nop:grasp->f->>near_opinion, embedding_v2";
const BDL_SELECT = "conversation_id, created_at, analyzed_msg_ts, g_cp:digest->>cp, g_sig:digest->>sig, g_emo:digest->>emo, g_intent:digest->>intent";

/** 判断の digest の札 → 表の grasp と同じ形（graspFieldsOf の整え方を通す） */
function graspOfDigest(x: { g_cp: string | null; g_sig: string | null; g_emo: string | null; g_intent: string | null }): GraspLite | null {
  const dg: Record<string, unknown> = {};
  if (x.g_cp) dg.cp = x.g_cp;
  if (x.g_sig) dg.sig = x.g_sig;
  if (x.g_emo) dg.emo = x.g_emo;
  if (x.g_intent) dg.intent = x.g_intent;
  return graspLiteOfNames(graspFieldsOf(dg));
}

async function embedBatch(texts: string[], key: string): Promise<{ vecs: Array<number[] | null>; tokens: number }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "text-embedding-3-small", input: texts.map((t) => maskForEmbedding(t).slice(0, 2000)) }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!r.ok) { if (attempt === 0) continue; return { vecs: texts.map(() => null), tokens: 0 }; }
      const j = (await r.json()) as { data: Array<{ index: number; embedding: number[] }>; usage?: { total_tokens?: number } };
      const vecs: Array<number[] | null> = texts.map(() => null);
      for (const d of j.data ?? []) vecs[d.index] = d.embedding;
      return { vecs, tokens: j.usage?.total_tokens ?? 0 };
    } catch { if (attempt === 1) return { vecs: texts.map(() => null), tokens: 0 }; }
  }
  return { vecs: texts.map(() => null), tokens: 0 };
}

async function fetchAll(): Promise<void> {
  const limit = num("limit", 0);
  if (!limit && !fitNightOk(Date.now())) { console.error("⛔ 表の全部の読みは夜だけ（JST 22時〜翌8時半）。昼は --limit=40 の小さな確かめか --run（手元の物だけ）"); process.exitCode = 1; return; }
  if (limit > 60) { console.error("⛔ --limit は 60 まで（昼の小さな確かめ）"); process.exitCode = 1; return; }
  const wantB2 = argv.includes("--b2");
  const capUsd = num("cap-usd", 0);
  if (wantB2 && !(capUsd > 0)) { console.error("⛔ --b2 には --cap-usd=<ドル> が要る（OpenAI の埋め込み・例 0.1）"); process.exitCode = 1; return; }
  const sb = sbOf();
  const t0 = Date.now();
  const outDir = join(ROOT, `${fitNightKeyOf(Date.now())}${limit ? "-sample" : ""}`);
  // 1) 表（本線と A3 の行・札と時刻と埋め込み v2）。文は B2 の時だけ手元の記憶に（ファイルに置かない）
  const rows: ReplayRow[] = [], fullConv: string[] = [], msgId: Array<string | null> = [], sit: Array<string | null> = [];
  const v2: Array<Float32Array | null> = [];
  let badDim = 0;
  const PAGE = 100;
  for (let i = 0; ; i += PAGE) {
    const size = limit ? Math.min(PAGE, limit - i) : PAGE;
    if (size <= 0) break;
    const { data, error } = await sb.from("conductor_turn_vectors").select(CTV_SELECT + (wantB2 ? ", situation_v2" : "")).order("source_key", { ascending: true }).range(i, i + size - 1);
    if (error) throw new Error(`conductor_turn_vectors: ${error.message}`);
    const xs = (data ?? []) as unknown as CtvRow[];
    for (const x of xs) {
      const atMs = Date.parse(String(x.turn_at ?? ""));
      if (!x.conversation_id || !Number.isFinite(atMs) || x.writer !== "takeuchi") continue;
      const a: NonNullable<CtvRow["actual"]> = x.actual ?? {};
      const route = a.route === "aix" || a.route === "reply" ? a.route : null;
      const vec = parseVec(x.embedding_v2);
      if (vec && !okVec(vec)) badDim++;
      rows.push({
        conv: String(x.conversation_id).slice(0, 8), pc: short(x.property_customer_id), atMs, sendMs: Date.parse(String(x.out_at ?? "")),
        focus: x.focus ?? null, promise: false, route, aix: a.aix ?? null, picker: a.picker ?? null, shape: a.shape ?? null, turn: turnRowKindOfActual(x.actual),
        node: x.route_node ?? null, sub: x.route_substate ?? null,
        gNow: graspLiteOfNames({ checkpoint_stage: x.g_cp, purchase_signal: x.g_sig, emotion: x.g_emo, customer_intent: x.g_intent }), gPrev: null, gPrevAgeH: null, prodNop: x.g_nop ?? null,
      });
      fullConv.push(String(x.conversation_id));
      msgId.push(String(x.source_key ?? "").startsWith("msg:") ? String(x.source_key).slice(4) : null);
      sit.push(wantB2 && typeof x.situation_v2 === "string" && x.situation_v2.trim() ? x.situation_v2 : null);
      v2.push(okVec(vec) ? unitize(vec) : null);
    }
    if (xs.length < size) break;
  }
  // 2) 返信の行の竹内さんの文が約束の形か（本番の入口の意見と同じ isPromiseText・真偽だけ）
  const replyIdx = rows.map((r, i) => (r.route === "reply" && msgId[i] ? i : -1)).filter((i) => i >= 0);
  let promiseN = 0;
  for (let k = 0; k < replyIdx.length; k += 100) {
    const chunk = replyIdx.slice(k, k + 100);
    const { data, error } = await sb.from("messages").select("id, text").in("id", chunk.map((i) => msgId[i]!));
    if (error) throw new Error(`messages: ${error.message}`);
    const isP = new Map(((data ?? []) as Array<{ id: string; text: string | null }>).map((m) => [m.id, isPromiseText(m.text ?? "")] as const));
    for (const i of chunk) if (isP.get(msgId[i]!)) { rows[i].promise = true; promiseN++; }
  }
  // 3) 前の番の読み（その会話の判断の digest・札だけ）
  const convs = [...new Set(fullConv)];
  const byConv = new Map<string, DigestEvent[]>();
  let bdlN = 0;
  for (let k = 0; k < convs.length; k += 20) {
    const chunk = convs.slice(k, k + 20);
    for (let p = 0; ; p += 1000) {
      const { data, error } = await sb.from("brain_decision_logs").select(BDL_SELECT).in("conversation_id", chunk).not("digest", "is", null).gte("created_at", DIGEST_SINCE)
        .order("created_at", { ascending: true }).range(p, p + 999);
      if (error) throw new Error(`brain_decision_logs: ${error.message}`);
      const xs = (data ?? []) as unknown as Array<{ conversation_id: string; created_at: string; analyzed_msg_ts: string | null; g_cp: string | null; g_sig: string | null; g_emo: string | null; g_intent: string | null }>;
      for (const x of xs) {
        bdlN++;
        const ev: DigestEvent = { createdMs: Date.parse(x.created_at), msgMs: x.analyzed_msg_ts ? Date.parse(x.analyzed_msg_ts) : null, g: graspOfDigest(x) };
        const l = byConv.get(x.conversation_id); if (l) l.push(ev); else byConv.set(x.conversation_id, [ev]);
      }
      if (xs.length < 1000) break;
    }
  }
  let prevN = 0;
  rows.forEach((r, i) => { const p = prevGraspOf(byConv.get(fullConv[i]) ?? [], r.atMs); if (p) { r.gPrev = p.g; r.gPrevAgeH = p.ageH; prevN++; } });
  // 4) B2・Are の埋め込み（同じ文は1回・上限を越えそうなら止める）
  const re: Array<Float32Array | null> = rows.map(() => null), b2: Array<Float32Array | null> = rows.map(() => null);
  let embed: Meta["embed"] = null;
  if (wantB2) {
    const key = (process.env.OPENAI_API_KEY ?? "").replace(/^﻿/, "");
    if (!key) { console.error("⛔ OPENAI_API_KEY が無い（--env-file を確かめる）"); process.exitCode = 1; return; }
    const uniq = new Map<string, number>(), texts: string[] = [];
    const idxRe: number[] = [], idxB2: number[] = [];
    rows.forEach((r, i) => {
      const s = sit[i];
      if (!s) { idxRe.push(-1); idxB2.push(-1); return; }
      for (const [t, to] of [[s, idxRe], [b2TextOf(s, r.gPrev), idxB2]] as const) { let u = uniq.get(t); if (u === undefined) { u = texts.length; uniq.set(t, u); texts.push(t); } to.push(u); }
    });
    const estUsd = (texts.reduce((a, t) => a + Math.min(2000, t.length), 0) * 1.5 / 1e6) * EMB_USD_PER_MTOK;
    console.log(`埋め込み: 文 ${texts.length}本（同じ文は1回）・見込み 約 $${estUsd.toFixed(4)}（上限 $${capUsd}）`);
    if (estUsd > capUsd) { console.error(`⛔ 見込みが上限を越える（$${estUsd.toFixed(4)} > $${capUsd}）`); process.exitCode = 1; return; }
    const out: Array<number[] | null> = texts.map(() => null);
    let tokens = 0, stopped = false;
    for (let k = 0; k < texts.length; k += 100) {
      if ((tokens / 1e6) * EMB_USD_PER_MTOK > capUsd) { stopped = true; break; }
      const r = await embedBatch(texts.slice(k, k + 100), key);
      tokens += r.tokens;
      r.vecs.forEach((v, d) => { out[k + d] = v; });
    }
    rows.forEach((_, i) => {
      const a = idxRe[i] >= 0 ? out[idxRe[i]] : null, b = idxB2[i] >= 0 ? out[idxB2[i]] : null;
      re[i] = okVec(a) ? unitize(a) : null;
      b2[i] = okVec(b) ? unitize(b) : null;
    });
    embed = { texts: texts.length, tokens, usd: Math.round((tokens / 1e6) * EMB_USD_PER_MTOK * 1e5) / 1e5, model: "text-embedding-3-small", stopped };
  }
  // 5) 置く（札・時刻・頭8字・ベクトルだけ）
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "rows.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const writeVec = (name: string, xs: ReadonlyArray<Float32Array | null>) => {
    const all = new Float32Array(xs.length * DIMS);
    xs.forEach((v, i) => { if (v) all.set(v, i * DIMS); });
    writeFileSync(join(outDir, name), Buffer.from(all.buffer, all.byteOffset, all.byteLength));
    return xs.map((v) => (v ? "1" : "0")).join("");
  };
  const has = { v2: writeVec("vec-v2.f32", v2), re: wantB2 ? writeVec("vec-re.f32", re) : "", b2: wantB2 ? writeVec("vec-b2.f32", b2) : "" };
  const meta: Meta = {
    version: NEAR_KEY_REPLAY_VERSION, at: new Date().toISOString(), mode: limit ? "sample" : "night", n: rows.length, dims: DIMS, has,
    counts: { rows: rows.length, v2: v2.filter(Boolean).length, badDim, promise: promiseN, replyRows: replyIdx.length, convs: convs.length, digests: bdlN, gPrev: prevN, gNow: rows.filter((r) => r.gNow).length },
    embed,
  };
  writeFileSync(join(outDir, "meta.json"), JSON.stringify(meta));
  console.log([
    `# 読み（${Math.round((Date.now() - t0) / 100) / 10}秒・本文なし・会話 id は頭8字）→ ${outDir}`,
    `表の行 ${rows.length}（v2 ${meta.counts.v2}・次元の合わない ${badDim}）・返信の行 ${replyIdx.length}（約束の形 ${promiseN}）`,
    `判断の digest ${bdlN}行（${convs.length}会話）・前の番の読みのある行 ${prevN}・今の番の読み（表の grasp）${meta.counts.gNow}`,
    embed ? `埋め込み ${embed.texts}本・${embed.tokens} tokens・$${embed.usd}${embed.stopped ? "（上限で止めた）" : ""}・作り直し ${re.filter(Boolean).length}・B2 ${b2.filter(Boolean).length}` : "埋め込み: 作らない（--b2 なし＝B2・Are は出さない）",
  ].join("\n"));
}

// ─── 当てはめ（LLM 0・DB 0）─────────────────────────────────────────
type FrTurn = { conv: string; at: string; act?: string | null; scope?: string | null; writerLabel?: string | null };
function latestDir(): string | null {
  if (!existsSync(ROOT)) return null;
  const ds = readdirSync(ROOT).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && existsSync(join(ROOT, d, "meta.json"))).sort();
  return ds.length ? join(ROOT, ds[ds.length - 1]) : null;
}
function readVec(dir: string, name: string, has: string): Array<Float32Array | null> | null {
  if (!has || !existsSync(join(dir, name))) return null;
  const raw = readFileSync(join(dir, name));
  const f32 = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  if (f32.length !== has.length * DIMS) throw new Error(`${name} の数が行と合わない（${f32.length} ≠ ${has.length}×${DIMS}）＝ --fetch をやり直す`);
  return [...has].map((c, i) => (c === "1" ? unitize(f32.subarray(i * DIMS, (i + 1) * DIMS)) : null));
}
function runReplay(): void {
  const dir = arg("dir") || latestDir();
  if (!dir || !existsSync(join(dir, "meta.json"))) { console.error(`⛔ 置き場が無い（${ROOT}）＝夜に --fetch`); process.exitCode = 1; return; }
  const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as Meta;
  const rows0 = readJsonl<ReplayRow>(join(dir, "rows.jsonl"));
  const v2 = readVec(dir, "vec-v2.f32", meta.has.v2);
  if (!v2) { console.error("⛔ vec-v2.f32 が無い"); process.exitCode = 1; return; }
  const re = readVec(dir, "vec-re.f32", meta.has.re), b2 = readVec(dir, "vec-b2.f32", meta.has.b2);
  const turnsFile = arg("turns") || join(cacheRoot(), "full-record", "turns.jsonl");
  const fr = readJsonl<FrTurn>(turnsFile);
  // 表の行と記録の番の結び（正本 tableTurnLinksOf・送信 ±2分）
  const links = tableTurnLinksOf(rows0.map((r) => ({ conversation_id: r.conv, turn_at: new Date(r.atMs).toISOString(), outcome: Number.isFinite(r.sendMs) ? { at: new Date(r.sendMs).toISOString() } : null })), fr.map((t) => ({ conv: t.conv, at: t.at })));
  const frByKey = new Map(fr.map((t) => [turnKeyMs(t.conv, Date.parse(t.at)), t] as const));
  const rows: ReplayTurn[] = rows0.map((r) => ({ ...r, gPrev: r.gPrev ?? null, gNow: r.gNow ?? null, frAct: null, frScope: null, frWriter: null }));
  for (const [k, ri] of links.byTurn) { const t = frByKey.get(k); if (!t) continue; rows[ri].frAct = t.act ?? null; rows[ri].frScope = t.scope ?? null; rows[ri].frWriter = t.writerLabel ?? null; }
  const lag = (arg("lag", REPLAY_DEFAULT.lag) === "none" ? "none" : "nightly") as Lag;
  const t0 = Date.now();
  const r = replayAll(rows, { v2, re, b2 }, { ...REPLAY_DEFAULT, lag, boot: num("boot", REPLAY_DEFAULT.boot) });
  const secs = Math.round((Date.now() - t0) / 100) / 10;
  // 確かめの数（本番の表の一手と記録の一手のボタンが同じか・前の番の読みの届き）
  const rowOf = new Map(rows.map((x, i) => [`${x.conv}|${x.atMs}`, i] as const));
  let same = 0, both = 0, gPrevE = 0, gNowE = 0, nodeE = 0;
  const inBandPairs: Array<{ prod: number; replay: number }> = [];
  for (const s of r.scores) {
    const x = rows[rowOf.get(`${s.conv}|${s.atMs}`) ?? -1];
    if (!x) continue;
    const ctvButton = x.route === "aix" ? `aix:${x.aix}` : x.route === "reply" ? "reply" : null;
    if (ctvButton) { both++; if (ctvButton === s.truth.button) same++; }
    if (x.gPrev) gPrevE++;
    if (x.gNow) gNowE++;
    if (x.node) nodeE++;
    const pIn = prodInBandOf(x.prodNop);
    if (pIn !== null && s.aIn !== undefined) inBandPairs.push({ prod: pIn, replay: s.aIn });
  }
  const fid = inBandFidelityOf(inBandPairs);
  const n = r.scores.length;
  const pc = (a: number) => (n ? `${Math.round((a / n) * 1000) / 10}%` : "—");
  const hold = r.scores.filter((s) => s.group === "hold");
  const head = [
    `# ⓪ の鍵の当てはめ（${NEAR_KEY_REPLAY_VERSION}・LLM 0・DB 0・${secs}秒・lag ${lag}）`,
    `置き場: ${dir}（${meta.mode}・読んだ ${meta.at}）・記録の番: ${turnsFile}（${fr.length}番）`,
    `表の行 ${rows.length} → 記録の番に結んだ ${links.linked.send + links.linked.fallback}（送信 ±2分 ${links.linked.send}・送信の時刻なし ${links.linked.fallback}）・結べない ${JSON.stringify(links.unmatched)}`,
    `比べる番 ${r.pick.n}（外した: ${JSON.stringify(r.pick.skipped)}）・当てはめる組 ${n - hold.length}・取っておいた組 ${hold.length}`,
    `比べる番の材料: 前の番の読み ${pc(gPrevE)}・今の番の読み ${pc(gNowE)}・駅 ${pc(nodeE)}・表の一手と記録の一手のボタンが同じ ${both ? Math.round((same / both) * 1000) / 10 : "—"}%（${both}番）`,
    `本番の入口の意見の束の数（その番の digest の |数）と当てはめの A の束の数: ${fid.n}番で 同じ ${fid.same}・当てはめが多い ${fid.more}・少ない ${fid.less}・差の中央 ${fid.medianDiff ?? "—"}（本番の時の表に無かった行・その後の作り直しで差が出る）`,
    meta.embed ? `B2・Are の埋め込み: ${meta.embed.texts}本・$${meta.embed.usd}${meta.embed.stopped ? "（上限で止めた＝B2 は一部だけ）" : ""}` : "B2・Are: 埋め込みが無い晩（--fetch --b2 で作る）",
  ];
  const famIds = Object.values(FAMILIES).flat();
  const body = [
    tableMd(r.scores, TABLE_ORDER, { title: "全部の番（既定のパラメータ）・Δ は A との差（会話で束ねた 95%）", boot: num("boot", 1000) }),
    tableMd(r.scores, ["A", ...famIds], { title: "パラメータの全部（全部の番）", boot: num("boot", 1000) }),
    tableMd(hold, TABLE_ORDER, { title: "取っておいた組（hold）だけ・既定のパラメータ", boot: num("boot", 1000) }),
    chosenMd(r.scores),
  ];
  console.log([head.join("\n"), ...body].join("\n\n"));
  // 置く（方法ごとの数と番ごとの予測・会話の頭8字だけ）
  const stats = Object.fromEntries(r.methods.map((id) => [id, { all: statsOf(r.scores, id), hold: statsOf(hold, id), fit: statsOf(r.scores.filter((s) => s.group === "fit"), id) }]));
  const stamp = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
  writeFileSync(join(dir, `result-${lag}-${stamp}.json`), JSON.stringify({ version: NEAR_KEY_REPLAY_VERSION, at: new Date().toISOString(), dir, lag, pick: r.pick, link: { linked: links.linked, unmatched: links.unmatched }, stats, head }));
  writeFileSync(join(dir, `scores-${lag}-${stamp}.jsonl`), r.scores.map((s: TurnScore) => JSON.stringify(s)).join("\n") + "\n");
  console.log(`\n置いた: ${join(dir, `result-${lag}-${stamp}.json`)}`);
}

(async () => {
  try {
    if (argv.includes("--fetch")) { await fetchAll(); return; }
    if (argv.includes("--run")) { runReplay(); return; }
    console.log("使い方: --fetch [--b2 --cap-usd=0.1] [--limit=40] ／ --run [--dir=] [--turns=] [--lag=nightly|none]");
  } catch (e) {
    console.error(`⛔ ${(e as Error).message}`);
    process.exitCode = 1;
  }
})();
