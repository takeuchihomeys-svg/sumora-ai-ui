// scripts/audit-rag-quality.ts — RAG ごとの質の晩の読み（台帳 #1889・柱2・読むだけ・LLM の生成なし・埋め込みだけ OpenAI）
//
// 2026-12-28 作業員W1（竹内さん 12/26 19時台「RAGのところちゃんとAIX-METAと連携して質の高いRAGできるようになっているのか／RAGおこなう全般のところ」・KB 2571310c）。
//   設計は scripts/lib/rag-quality.ts の頭（統括役 12/28 18:55 の OK と足し3つ㋐㋑㋒・19時台の pool の変え方と足し2つ）。
//   何をするか: 竹内さんの番（conductor_turn_vectors・writer=takeuchi）ごとに、本番と同じ問いの作りでナレッジ・返信の手本・AIX の文の手本の RPC を引き、
//     竹内さんが実際に送った文に一番近い行（正解）が本番の使う上位に入ったかを数える。AIX-META（判断の記録 grasp）あり／なしを同じ期間の中で比べる。
//     ナレッジ＝竹内さんの文で同じ RPC を引いた1位（表の全部の中）。手本2つ＝本番の問いの上位50の中で送った文が一番近い行（上位50の中の並びの当たり）。
//   守り:
//     - JST 9〜22時は回さない（--force で手元の確かめだけ）。既定は書かない（--write の時だけ quality_daily に書く・書く前に scope を照らす・照らしは毎回出す）。
//     - お客様の文・竹内さんの文・手本の文はメモリの中だけ（ファイル・出力に出さない）。埋め込みに送る前に本番と同じ伏せ字（maskForEmbedding→2000字）。
//     - 埋め込みの費用の上限 --cap-usd（既定 0.3 ドル・超える前に止めて途中までを出す）。手本の行の送った文の埋め込みは行の id で控えて1回だけ。
//     - DB の要求は db-throttle で数える（1本ごと 既定 5／秒＝EXAM_DB_REQ_RPS・区切りで手元の全部の直近5分と1時間を見て待つ）。1時間ごとの数を夜の読みの線
//       （db-reads-night の DB_READS_HOUR_LINE＝22,000本）と並べて出す。
//   写しきれない所（数だけ出す）: 段階が表に無い番（line_watch_turns より前）は本番の未知の守りと同じ段階で読む（stateAssumed）・
//     前回の一手（meta.action）は判断の記録に無い（ragTpoOf の actionMatters）・書き手の並べ直しの加点と AIX のスタッフの言葉は写さない（RAG_QUALITY_SPECS の note）。
// 実行: node --env-file=<鍵のある env> <tsx> scripts/audit-rag-quality.ts [--limit=40] [--cap-usd=0.3] [--batch=16] [--write] [--day=YYYY-MM-DD] [--force]
import { createClient } from "@supabase/supabase-js";
import { join } from "node:path";
import { installDbThrottle } from "./lib/db-throttle.cjs";
import { examCacheRoot } from "./lib/llm-cassette";
import { DB_READS_HOUR_LINE } from "./lib/db-reads-night";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { qualityDailyRowProblems } from "./lib/quality-daily-scope";
import { embedTexts } from "../app/lib/design-knowledge-rag-server";
import { maskForEmbedding } from "../app/lib/pii-mask";
import { normalizeStatus } from "../app/lib/status-normalize";
import { STATE_SEARCH_ALIASES } from "../app/lib/line-reply-prompts";
import { MSG_SEP } from "../app/lib/reply-context";
import { isTestConversation } from "../app/lib/test-conversations";
import {
  RAG_NAMES, RAG_QUALITY_SPECS, aixExamplesQueryOf, brainKnowledgeQueryOf, lastStaffTextOfDesc, ragAggLine, ragAggOf, ragCallsHourOf, ragDot, ragFallLinesOf,
  ragMetaSplitOf, ragPoolGoldOf, ragPrevDecisionOf, ragQualityMetricOf, ragQualityRowsOf, ragRateOf, ragTpoOf, ragTurnInputsOf, ragTurnScoreOf, ragUndecided,
  writerCustomerMessageOfDesc, writerExamplesQueryOf, writerSearchStateOf,
  type RagConvMsg, type RagDecision, type RagItem, type RagName, type RagRow, type RagTurnScore,
} from "./lib/rag-quality";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const FORCE = argv.includes("--force");
const WRITE = argv.includes("--write");
const LIMIT = Math.max(0, Math.floor(Number(arg("limit", "0")) || 0));
const CAP_USD = Math.max(0, Number(arg("cap-usd", "0.3")) || 0);
const BATCH = Math.min(64, Math.max(1, Math.floor(Number(arg("batch", "16")) || 16)));
const jstNow = () => new Date(Date.now() + 9 * 3_600_000);
const DAY = arg("day", jstNow().toISOString().slice(0, 10));
if (!/^\d{4}-\d{2}-\d{2}$/.test(DAY)) { console.error(`--day は YYYY-MM-DD（${DAY}）`); process.exit(1); }
const jstHour = jstNow().getUTCHours();
if (jstHour >= 9 && jstHour < 22 && !FORCE) { console.log(`営業時間（JST ${jstHour}時）は回さない（22時以降に・手元の確かめだけ --force）`); process.exit(0); }
if (!(CAP_USD > 0)) { console.error("--cap-usd は 0 より大きく（埋め込みの費用の上限）"); process.exit(1); }

// DB の数えと待ち（㋒）: 1本ごとの待ちは既定 5／秒（EXAM_DB_REQ_RPS で変える）・数えは晩の置き場（exam-cache/db-reads）に残る
const THR = installDbThrottle({
  env: { ...process.env, EXAM_DB_REQ_RPS: process.env.EXAM_DB_REQ_RPS ?? "5" },
  dir: String(process.env.EXAM_DB_THROTTLE_DIR ?? "").trim() || join(examCacheRoot(), "db-reads"),
  label: "audit-rag-quality",
});
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const EMBED_PRICE_PER_M = 0.02; // text-embedding-3-small（design-knowledge-rag-server と同じ）

// ─── 埋め込み（伏せ字→2000字＝knowledge-utils.generateEmbedding と同じ入力・控えはメモリの中だけ） ─────────────
const emb = { calls: 0, texts: 0, tokens: 0, failed: 0, maskTwice: 0, capped: false };
const costUsd = () => (emb.tokens * EMBED_PRICE_PER_M) / 1_000_000;
class CapReached extends Error {}
/** 本番の問いの埋め込みの入力（generateEmbedding: maskForEmbedding(text).slice(0, 2000)）。embedTexts はもう1回伏せる＝変わる文を数える */
const prepOf = (t: string) => { const x = maskForEmbedding(t).slice(0, 2000); if (maskForEmbedding(x) !== x) emb.maskTwice++; return x; };
async function embedMany(texts: ReadonlyArray<string>): Promise<Array<Float32Array | null>> {
  const out: Array<Float32Array | null> = texts.map(() => null);
  const uniq = new Map<string, number[]>();
  texts.forEach((t, i) => { const a = uniq.get(t); if (a) a.push(i); else uniq.set(t, [i]); });
  const keys = [...uniq.keys()];
  for (let i = 0; i < keys.length; i += 64) {
    if (costUsd() >= CAP_USD) { emb.capped = true; throw new CapReached(`埋め込みの費用が上限 $${CAP_USD} に届いた`); }
    const chunk = keys.slice(i, i + 64);
    let res: { vectors: Array<number[] | null>; tokens: number } | null = null;
    for (let attempt = 0; attempt < 2 && !res; attempt++) {
      try { res = await embedTexts(chunk); } catch (e) { if (attempt === 0) await sleep(5000); else console.warn(`[埋め込み] 失敗: ${e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120)}`); }
    }
    emb.calls++;
    if (!res) { emb.failed += chunk.length; continue; }
    emb.tokens += res.tokens;
    emb.texts += chunk.length;
    chunk.forEach((k, j) => {
      const v = res!.vectors[j];
      if (!v) { emb.failed++; return; }
      const f = Float32Array.from(v);
      for (const idx of uniq.get(k) ?? []) out[idx] = f;
    });
  }
  return out;
}

// ─── RPC（失敗は1回だけやり直す・それでも駄目なら null＝決められない番 rpc_error） ─────────────
const rpcErr = new Map<string, number>();
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T[] | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await sb.rpc(name, args);
    if (!error) return (data ?? []) as T[];
    rpcErr.set(name, (rpcErr.get(name) ?? 0) + 1);
    if (attempt === 0) await sleep(2000);
  }
  return null;
}
type PoolRow = { id: string; similarity: number; sent_reply: string | null };
type KnRow = { id: string; similarity: number };

// ─── 手本の行の控え（行の id ごとに1回だけ: 会話の id と送った文の埋め込み） ─────────────
const exConv = new Map<string, string | null>();
const exEmb = new Map<string, Float32Array | null>();
async function loadExampleConvs(ids: ReadonlyArray<string>): Promise<void> {
  const need = [...new Set(ids)].filter((id) => !exConv.has(id));
  for (let i = 0; i < need.length; i += 200) {
    const chunk = need.slice(i, i + 200);
    const { data, error } = await sb.from("ai_reply_examples").select("id, conversation_id").in("id", chunk).range(0, chunk.length - 1);
    if (error) { console.warn(`[手本の会話] 読めない: ${error.message.slice(0, 120)}`); continue; }
    for (const r of (data ?? []) as Array<{ id: string; conversation_id: string | null }>) exConv.set(String(r.id), r.conversation_id ?? null);
    for (const id of chunk) if (!exConv.has(id)) exConv.set(id, null);
  }
}
async function loadExampleEmbeds(rows: ReadonlyArray<{ id: string; text: string | null }>): Promise<void> {
  const need = new Map<string, string>();
  for (const r of rows) {
    if (exEmb.has(r.id) || need.has(r.id)) continue;
    const t = (r.text ?? "").trim();
    if (!t) { exEmb.set(r.id, null); continue; }
    need.set(r.id, prepOf(t));
  }
  if (!need.size) return;
  const ids = [...need.keys()];
  const vecs = await embedMany(ids.map((id) => need.get(id)!));
  ids.forEach((id, i) => exEmb.set(id, vecs[i]));
}

// ─── 番の入れ物 ─────────────
type TurnRow = { source_key: string; conversation_id: string; turn_at: string; stage: string | null; act_kind: string | null; aix_type: string | null; gid: string | null; gat: string | null };
type Job = {
  at: string; meta: boolean; conv: string; stateKnown: boolean;
  kn: { query: string; gold: string; boost: string | null } | null; knWhy: RagTurnScore | null;
  re: { query: string; gold: string; states: string[] } | null; reWhy: RagTurnScore | null;
  ax: { query: string; gold: string; action: string | null } | null; axWhy: RagTurnScore | null;
};
const items: Record<RagName, Array<RagItem & { known: boolean }>> = { knowledge: [], reply_examples: [], aix_examples: [] };
const side = { turnsRead: 0, testSkipped: 0, noSend: 0, convs: 0, stateAssumed: 0, prevMeta: 0, tpoActionMatters: 0, poolNoEmbed: 0, convReadErr: 0, applicable: { knowledge: 0, reply_examples: 0, aix_examples: 0 } as Record<RagName, number> };
const push = (name: RagName, j: Job, score: RagTurnScore) => items[name].push({ at: j.at, meta: j.meta, score, known: j.stateKnown });

async function runBatch(jobs: Job[]): Promise<void> {
  if (!jobs.length) return;
  // 1) 問いと正解の文をまとめて埋め込む（同じ文は1回）
  const texts: string[] = [];
  const slot = (t: string) => { texts.push(t); return texts.length - 1; };
  const idx = jobs.map((j) => ({
    kq: j.kn ? slot(prepOf(j.kn.query)) : -1, kg: j.kn ? slot(prepOf(j.kn.gold)) : -1,
    rq: j.re ? slot(prepOf(j.re.query)) : -1, rg: j.re ? slot(prepOf(j.re.gold)) : -1,
    aq: j.ax ? slot(prepOf(j.ax.query)) : -1, ag: j.ax ? slot(prepOf(j.ax.gold)) : -1,
  }));
  const vecs = await embedMany(texts);
  const V = (i: number) => (i >= 0 ? vecs[i] : null);
  // 2) RPC（本番の問い・ナレッジは正解の文でも）
  type Pend = { j: Job; k: { prod: RagRow[] | null; gold: RagRow[] | null } | null; r: PoolRow[] | null | undefined; a: PoolRow[] | null | undefined; rg: Float32Array | null; ag: Float32Array | null };
  const pend: Pend[] = [];
  for (let n = 0; n < jobs.length; n++) {
    const j = jobs[n], ix = idx[n];
    const p: Pend = { j, k: null, r: undefined, a: undefined, rg: V(ix.rg), ag: V(ix.ag) };
    if (j.kn) {
      const q = V(ix.kq), g = V(ix.kg);
      const spK = RAG_QUALITY_SPECS.knowledge;
      if (q && g) {
        const prod = await rpc<KnRow>(spK.rpc, { query_embedding: Array.from(q), match_count: spK.fetch, min_importance: 8, boost_state: j.kn.boost });
        const gold = await rpc<KnRow>(spK.rpc, { query_embedding: Array.from(g), match_count: spK.goldFetch, min_importance: 8, boost_state: null });
        p.k = { prod: prod ? prod.map((r) => ({ id: String(r.id), sim: Number(r.similarity) })) : null, gold: gold ? gold.map((r) => ({ id: String(r.id), sim: Number(r.similarity) })) : null };
      } else p.k = { prod: null, gold: null };
    }
    if (j.re) { const q = V(ix.rq); p.r = q ? await rpc<PoolRow>(RAG_QUALITY_SPECS.reply_examples.rpc, { query_embedding: Array.from(q), match_count: RAG_QUALITY_SPECS.reply_examples.goldFetch, filter_states: j.re.states }) : null; }
    if (j.ax) { const q = V(ix.aq); p.a = q ? await rpc<PoolRow>(RAG_QUALITY_SPECS.aix_examples.rpc, { query_embedding: Array.from(q), match_count: RAG_QUALITY_SPECS.aix_examples.goldFetch, filter_action: j.ax.action }) : null; }
    pend.push(p);
  }
  // 3) 手本の行の控え（会話の id と送った文の埋め込み・行の id ごとに1回）
  const poolRows = pend.flatMap((p) => [...(p.r ?? []), ...(p.a ?? [])]).map((r) => ({ id: String(r.id), text: r.sent_reply }));
  await loadExampleConvs(poolRows.map((r) => r.id));
  await loadExampleEmbeds(poolRows);
  // 4) 採点
  const poolScore = (name: "reply_examples" | "aix_examples", j: Job, rows: PoolRow[] | null | undefined, g: Float32Array | null): RagTurnScore => {
    const sp = RAG_QUALITY_SPECS[name];
    if (!rows || !g) return ragUndecided("rpc_error");
    const pool = rows.map((r) => {
      const id = String(r.id), e = exEmb.get(id) ?? null;
      if (!e) side.poolNoEmbed++;
      return { id, sim: Number(r.similarity), conv: exConv.get(id) ?? null, gold: e ? ragDot(e, g) : null };
    });
    const prod = pool.slice(0, sp.fetch).map(({ id, sim, conv }) => ({ id, sim, conv }));
    return ragTurnScoreOf({ prod, gold: ragPoolGoldOf(pool), convId: j.conv, k: sp.k, line: sp.line, leak: sp.leak });
  };
  for (const p of pend) {
    const j = p.j;
    if (j.knWhy) push("knowledge", j, j.knWhy);
    else if (p.k) push("knowledge", j, ragTurnScoreOf({ prod: p.k.prod, gold: p.k.gold, convId: j.conv, k: RAG_QUALITY_SPECS.knowledge.k, line: RAG_QUALITY_SPECS.knowledge.line, leak: RAG_QUALITY_SPECS.knowledge.leak }));
    if (j.reWhy) push("reply_examples", j, j.reWhy);
    else if (j.re) push("reply_examples", j, poolScore("reply_examples", j, p.r, p.rg));
    if (j.axWhy) push("aix_examples", j, j.axWhy);
    else if (j.ax) push("aix_examples", j, poolScore("aix_examples", j, p.a, p.ag));
  }
}

/** 1つの会話の番を作る（会話の通・判断の記録を読む＝メモリの中だけ） */
async function jobsOfConv(conv: string, turns: TurnRow[]): Promise<Job[]> {
  let msgs: RagConvMsg[];
  try {
    const rows = await fetchAllRows<{ id: string | number; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null }>(
      (a, b) => sb.from("messages").select("id, sender, text, created_at, is_aix_generated").eq("conversation_id", conv).order("created_at").order("id").range(a, b),
      { label: "messages" },
    );
    msgs = rows.map((m) => ({ id: String(m.id), sender: m.sender, text: m.text, atMs: Date.parse(m.created_at), aix: m.is_aix_generated === true }));
  } catch (e) { side.convReadErr++; console.warn(`[会話の通] 読めない: ${e instanceof Error ? e.message.slice(0, 120) : ""}`); return []; }
  const maxAnchor = Math.max(...turns.map((t) => Math.max(Date.parse(t.turn_at), t.gat ? Date.parse(t.gat) : 0)));
  let decs: RagDecision[] = [];
  try {
    const rows = await fetchAllRows<{ id: string; created_at: string; gi: string | null; ge: string | null }>(
      (a, b) => sb.from("brain_decision_logs").select("id, created_at, gi:digest->>intent, ge:digest->>emo").eq("conversation_id", conv).not("digest", "is", null)
        .lte("created_at", new Date(maxAnchor + 60_000).toISOString()).order("created_at").order("id").range(a, b),
      { label: "brain_decision_logs" },
    );
    decs = rows.map((d) => ({ id: String(d.id), atMs: Date.parse(d.created_at), intent: d.gi ?? null, emo: d.ge ?? null })).filter((d) => Number.isFinite(d.atMs)).sort((x, y) => x.atMs - y.atMs);
  } catch { /* 判断の記録が読めない会話は前回の AIX-META なしで読む（数は prevMeta に出る） */ }
  const out: Job[] = [];
  for (const t of turns) {
    const inp = ragTurnInputsOf({ msgs, srcId: t.source_key.slice(4), actKind: t.act_kind });
    if (!inp) { side.noSend++; continue; }
    const known = !!(t.stage ?? "").trim();
    if (!known) side.stateAssumed++;
    const brainStatus = known ? (t.stage as string) : inp.hasStaffBefore ? "proposing" : "first_reply";
    const anchor = t.gat ? Date.parse(t.gat) : Date.parse(t.turn_at);
    const prev = ragPrevDecisionOf(decs, anchor, t.gid);
    if (prev) side.prevMeta++;
    const tpo = ragTpoOf({ msgsDesc: inp.msgsDesc, convStatus: brainStatus, prev });
    if (tpo.actionMatters) side.tpoActionMatters++;
    const ws = writerSearchStateOf(t.stage, inp.hasStaffBefore, STATE_SEARCH_ALIASES as Record<string, string[]>);
    const wMsg = writerCustomerMessageOfDesc(inp.msgsDesc, MSG_SEP);
    const wq = writerExamplesQueryOf({ state: ws.state, customerMessage: wMsg || null, lastStaff: inp.isFollowUp ? lastStaffTextOfDesc(inp.msgsDesc) : undefined });
    const aq = aixExamplesQueryOf({ state: normalizeStatus(known ? (t.stage as string) : brainStatus), msgsAsc: inp.msgsAsc });
    const replyApplies = t.act_kind === null || t.act_kind === "reply" || t.act_kind === "both";
    const aixApplies = t.act_kind === null || t.act_kind === "aix" || t.act_kind === "both";
    const j: Job = { at: t.turn_at, meta: !!t.gid, conv, stateKnown: known, kn: null, knWhy: null, re: null, reWhy: null, ax: null, axWhy: null };
    if (replyApplies) {
      side.applicable.knowledge++; side.applicable.reply_examples++;
      if (!inp.replyGold) { j.knWhy = ragUndecided("no_gold"); j.reWhy = ragUndecided("no_gold"); }
      else {
        j.kn = { query: brainKnowledgeQueryOf({ tpoHint: tpo.hint, convStatus: brainStatus, msgsDesc: inp.msgsDesc }), gold: inp.replyGold, boost: tpo.hint ?? null };
        if (wq) j.re = { query: wq, gold: inp.replyGold, states: [...((STATE_SEARCH_ALIASES as Record<string, string[]>)[ws.state] || [ws.state])] };
        else j.reWhy = ragUndecided("no_query");
      }
    }
    if (aixApplies) {
      side.applicable.aix_examples++;
      if (!inp.aixGold) j.axWhy = ragUndecided("no_gold");
      else if (aq) j.ax = { query: aq, gold: inp.aixGold, action: t.aix_type ?? null };
      else j.axWhy = ragUndecided("no_query");
    }
    out.push(j);
  }
  return out;
}

(async () => {
  const t0 = Date.now();
  await THR?.pace();
  const all = await fetchAllRows<TurnRow>(
    (a, b) => sb.from("conductor_turn_vectors").select("source_key, conversation_id, turn_at, stage, act_kind, aix_type, gid:grasp->>id, gat:grasp->>at")
      .eq("writer", "takeuchi").like("source_key", "msg:%").order("turn_at").order("source_key").range(a, b),
    { label: "conductor_turn_vectors" },
  );
  side.turnsRead = all.length;
  let turns = all.filter((t) => { const test = isTestConversation(t.conversation_id); if (test) side.testSkipped++; return !test; });
  if (LIMIT) turns = turns.slice(-LIMIT);
  const byConv = new Map<string, TurnRow[]>();
  for (const t of turns) { const a = byConv.get(t.conversation_id); if (a) a.push(t); else byConv.set(t.conversation_id, [t]); }
  side.convs = byConv.size;
  console.log(`RAG の質（#1889・${WRITE ? "書く" : "書かない"}・${DAY}）: 竹内さんの番 ${side.turnsRead}（試験の会話を除く ${side.testSkipped}${LIMIT ? `・新しい ${LIMIT} 番だけ` : ""}）→ 読む番 ${turns.length}・会話 ${side.convs}`);
  let queue: Job[] = [];
  let done = 0, stopped: string | null = null;
  try {
    for (const [conv, ts] of byConv) {
      queue.push(...(await jobsOfConv(conv, ts)));
      while (queue.length >= BATCH) {
        await runBatch(queue.splice(0, BATCH));
        done += BATCH;
        await THR?.pace();
      }
    }
    if (queue.length) { done += queue.length; await runBatch(queue); queue = []; }
  } catch (e) {
    if (e instanceof CapReached) stopped = e.message;
    else throw e;
  }
  const secs = Math.round((Date.now() - t0) / 1000);
  console.log(`読んだ番 ${done}${stopped ? `（${stopped}＝ここで止めた・途中まで）` : ""}・${secs}秒`);
  console.log(`  送信の通が無い ${side.noSend}・段階を本番の守りで読んだ番 ${side.stateAssumed}・前回の判断が読めた番 ${side.prevMeta}・TPO が前回の一手で変わりうる番 ${side.tpoActionMatters}・会話の通が読めない ${side.convReadErr}`);
  // まとめ（RAG ごと・AIX-META あり／なし・同じ期間・段階の分かる番だけ）
  const per: Array<{ name: RagName; all: ReturnType<typeof ragAggOf>; split: ReturnType<typeof ragMetaSplitOf>; extra: Record<string, unknown> }> = [];
  for (const name of RAG_NAMES) {
    const its = items[name];
    const a = ragAggOf(its), sp = ragMetaSplitOf(its), kn = ragAggOf(its.filter((i) => i.known));
    const rate = (x: { decided: number; hit: number }) => { const r = ragRateOf(x); return r === null ? null : Math.round(r * 1000) / 1000; };
    const extra: Record<string, unknown> = {
      applicable: side.applicable[name], state_known: { decided: kn.decided, hit: kn.hit, rate: rate(kn) }, state_assumed_turns: its.filter((i) => !i.known).length,
      ...(name === "knowledge" ? { tpo_action_matters: side.tpoActionMatters, prev_meta_turns: side.prevMeta } : { pool_rows_no_embed: side.poolNoEmbed }),
      ...(stopped ? { stopped_at_cap: true } : {}),
    };
    per.push({ name, all: a, split: sp, extra });
    for (const l of ragAggLine(name, a, sp)) console.log(l);
    const kr = ragRateOf(kn);
    console.log(`  段階が表にある番だけ: ${kn.hit}/${kn.decided}（${kr === null ? "-" : `${Math.round(kr * 100)}%`}）・本番の守りで読んだ番 ${extra.state_assumed_turns}・当てはまる番 ${side.applicable[name]}`);
  }
  console.log(`埋め込み: ${emb.calls}回・${emb.texts}文・${emb.tokens}トークン・$${costUsd().toFixed(4)}（上限 $${CAP_USD}）・取れなかった ${emb.failed}・伏せ字の二度掛けで変わった文 ${emb.maskTwice}・手本の行の控え ${exEmb.size}行`);
  console.log(`RPC の失敗（やり直しの後も含む回数）: ${rpcErr.size ? [...rpcErr].map(([k, v]) => `${k} ${v}`).join("・") : "なし"}`);
  if (THR) {
    const st = THR.stats();
    const rpcN = Object.entries(st.byTable).filter(([k]) => k.startsWith("rpc/")).reduce((s, [, v]) => s + v, 0);
    console.log(`DB の要求: ${st.total}本（RPC ${rpcN}・読み ${st.total - rpcN - st.writes}・書き ${st.writes}）・1本ごとの待ち 合計 ${Math.round(st.waitedMs / 1000)}秒・区切りの待ち ${st.paceWaited}回 ${Math.round(st.paceWaitedMs / 1000)}秒`);
    console.log(`  表ごと: ${Object.entries(st.byTable).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
    const h = ragCallsHourOf(st.byHour, DB_READS_HOUR_LINE);
    console.log(`1時間あたりの DB の要求（この台本・夜の読みの線 ${DB_READS_HOUR_LINE}）: 一番多い ${h.maxHour ? h.maxHour.replace("T", " ") + "時台" : "-"} ${h.maxN}本${h.over ? "（線を超えた）" : ""}`);
    for (const l of h.lines) console.log(l);
  } else console.log("DB の要求: 数えなし（EXAM_DB_THROTTLE=off か Supabase の URL が無い）");
  // quality_daily の行（㋑ value の分母は決められた番だけ）・scope の照らしは毎回
  const rows = ragQualityRowsOf(DAY, per);
  const pr = qualityDailyRowProblems(rows);
  console.log(`quality_daily の行（${WRITE ? "書く" : "書かない"}）: ${rows.map((r) => `${r.metric}=${r.value}（n ${r.n}）`).join("・") || "なし"}`);
  console.log(`  scope の照らし: 外れた scope ${pr.badScope.length}${pr.badScope.length ? `（${pr.badScope.join("・")}）` : ""}・鍵の重なり ${pr.dupKeys.length}`);
  const metrics = RAG_NAMES.map(ragQualityMetricOf);
  const prev = new Map<string, number>();
  {
    const { data } = await sb.from("quality_daily").select("day, metric, value").in("metric", metrics).eq("scope", "takeuchi").lt("day", DAY).order("day", { ascending: false }).limit(60);
    for (const r of (data ?? []) as Array<{ metric: string; value: number | string | null }>) if (!prev.has(r.metric) && r.value !== null) prev.set(r.metric, Number(r.value));
  }
  for (const l of ragFallLinesOf(rows, prev)) console.log(l);
  if (WRITE) {
    if (pr.badScope.length || pr.dupKeys.length) { console.error("scope の照らしで止めた（書かない）"); process.exit(1); }
    if (stopped) { console.error("費用の上限で途中までの数＝書かない"); process.exit(1); }
    if (rows.length) { const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" }); if (error) { console.error(`quality_daily: ${error.message}`); process.exit(1); } }
    console.log(`quality_daily に ${rows.length}行 書いた`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
