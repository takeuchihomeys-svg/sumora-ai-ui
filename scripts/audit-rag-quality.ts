// scripts/audit-rag-quality.ts — RAG ごとの質の晩の読み（台帳 #1889・柱2・読むだけ・LLM の生成なし・埋め込みだけ OpenAI）
//
// 2026-12-28 作業員W1（竹内さん 12/26 19時台「RAGのところちゃんとAIX-METAと連携して質の高いRAGできるようになっているのか／RAGおこなう全般のところ」・KB 2571310c）。
//   設計は scripts/lib/rag-quality.ts の頭（統括役 12/28 18:55 の OK と足し3つ㋐㋑㋒・19時台の pool の変え方と足し2つ）。
//   何をするか: 竹内さんの番（conductor_turn_vectors・writer=takeuchi）ごとに、本番と同じ問いの作りでナレッジ・返信の手本・AIX の文の手本の RPC を引き、
//     竹内さんが実際に送った文に一番近い行（正解）が本番の使う上位に入ったかを数える。AIX-META（判断の記録 grasp）あり／なしを同じ期間の中で比べる。
//     ナレッジ＝竹内さんの文で同じ RPC を引いた1位（表の全部の中）。手本2つ＝本番の問いの上位50の中で送った文が一番近い行（上位50の中の並びの当たり）。
//   主の数は「今の表・今の本番の段」。並べて出す物: その時にあった行だけ（行を作った時刻が送信より前）・ナレッジの段階の絞り（BRAIN_RAG_STATE_FILTER）の逆・
//     本番の写しの当たり（見張りの番だけ・本番が材料に入れたナレッジの id と写しの上位12の重なり＝写しが本番と同じかの確かめ）。
//   12/29 W1（統括役 9時台「どの段の絞りで落ちたかを段ごとの数で／竹内さんの次の一手に効くナレッジだった数も」）: 正解が段階の絞りで落ちた番を
//     「今の段→落ちた行の段」の組ごとに数え、効き（絞りが無ければ上位12に入った・一手の後に会話がその行の段へ進んだ＝次の見張りの番の conv_status・
//     竹内さんの文への近さ）と竹内さんの一手を並べる（ragFilterDropOf）。落ちたかは漏れの守りの後の正解の1位で見る（同じ会話の行が1位の番は数えない）。
//   12/30 W1（統括役 12/30 0時台・竹内さんの決め 03c47434「強化の前に効きの数を出す」）: 引けた番と引けなかった番の竹内さんとの返信の一致（見張りの判定・
//     reply_match_28d と同じ線）を RAG ごとに・場面（近い番の表の scene）ごとに並べ、外れを3つ（引けていない／段階の絞りで落ちた／引いたが線より下の順位）と
//     文書の側の欄の型に分ける（意味は scripts/lib/rag-quality.ts の 12/30 の段）。返信の手本は全部の段でも1回引いて段階の絞りで落ちた正解を見る。
//     番ごとの結果（番の id と当たりの印・一致の印だけ・本文なし）を exam-cache/rag-quality/<日>/turns.jsonl に残す。
//   守り:
//     - JST 9〜22時は回さない（--force で手元の確かめだけ）。既定は書かない（--write の時だけ quality_daily に書く・書く前に scope を照らす・照らしは毎回出す）。
//     - お客様の文・竹内さんの文・手本とナレッジの文はメモリの中だけ（ファイル・出力に出さない）。埋め込みに送る前に本番と同じ伏せ字（maskForEmbedding→2000字）。
//     - 漏れの守り: 同じ会話から作られた手本・ナレッジ（source_example_id の手本の会話）は引いた物からも正解の候補からも外す。
//     - 埋め込みの費用の上限 --cap-usd（既定 0.3 ドル・超える前に止めて途中までを出す・途中までの数は書かない）。手本の行の送った文の埋め込みは行の id で控えて1回だけ。
//     - DB の要求は db-throttle で数える（1本ごと 既定 5／秒＝EXAM_DB_REQ_RPS・区切りで手元の全部の直近5分と1時間を見て待つ）。1時間ごとの数を夜の読みの線
//       （db-reads-night の DB_READS_HOUR_LINE＝22,000本）と並べて出す。
//   写しきれない所（数だけ出す）: 段階が表に無い番（line_watch_turns より前）は本番の未知の守りと同じ段階で読む（stateAssumed）・
//     前回の一手（meta.action）は判断の記録に無い（ragTpoOf の actionMatters）・書き手の並べ直しの加点と AIX のスタッフの言葉は写さない（RAG_QUALITY_SPECS の note）・
//     本番の Vercel の env は読まない（段階の絞りは表 rollout_overrides → 本番のスイッチの記録 brain_switch_versions の最新の行 → コードの既定 all の順で決める・
//     --state-filter=on|off で決め打ち）。
//   12/30 W1（統括役 12/30 の決め・晩の鎖 scripts/lib/exam-night-jobs.ts の ragQualityNightSteps・止める RAG_QUALITY_NIGHT=off）: 鎖の終わり（費用の記録の見張りと
//     全部の試験の前）で --write。埋め込みの1回ごと（やり直しの回も）に llm_usage_logs へ1行（recordAltUsageChecked・route script:audit-rag-quality）・終わりに
//     「書けた N/M 回・$x」（書けない回があれば書いたうえで終わりの番号 1）。空きメモリの関所（線 --min-free＝既定 500MB・--wait-min の分だけ待つ＝同じ埋め込みの段
//     exam-problem-rag と同じ・案A）で流さない晩は終わりの1行「飛ばした: メモリ…」・終わりの番号 3。本番との重なり（detail.extra.mirror.rate）は前の晩と比べ、
//     線 75% の下か 5点以上の下がりで ⚠（detail.extra.mirror_watch）。stdout の最後の1行は ragNightTailOf（係が晩の鎖の記録に 160字で出す）。
// 実行: node --env-file=<鍵のある env> <tsx> scripts/audit-rag-quality.ts [--limit=40] [--cap-usd=0.3] [--batch=16] [--state-filter=auto|on|off] [--write] [--day=YYYY-MM-DD] [--force]
//        [--min-free=500] [--wait-min=0]
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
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
import { stageOn, type RolloutOverride, type Stage } from "../app/lib/rollout";
import { TURN_ROW_SELECT, a3CountsOf, a3NoteOf, splitTurnRows, withoutTurn } from "./lib/turn-row-kind";
import { recordAltUsageChecked, setScriptRouteLabel } from "../app/lib/llm-usage-recorder";
import { requireFreeMemMb } from "./lib/free-mem-guard";
import { parseSwitchText } from "./lib/exam-prod-env";
import {
  RAG_NAMES, RAG_QUALITY_SPECS, aixExamplesQueryOf, brainKnowledgeQueryOf, lastStaffTextOfDesc, ragAggLine, ragAggOf, ragAtTimeOf, ragCallsHourOf, ragDot,
  ragFallLinesOf, ragFilterDropLines, ragFilterDropOf, ragFilterDropSplitOf, ragKnowledgeListsOf, ragMetaSplitOf, ragMirrorOverlapOf, ragNextStatusOf, ragPoolGoldOf,
  ragPrevDecisionOf, ragQualityMetricOf, ragQualityRowsOf, ragRateOf,
  ragTpoOf, ragTurnInputsOf, ragTurnScoreOf, ragUndecided, ragWatchBucketOf, ragWatchKnOf, writerCustomerMessageOfDesc, writerExamplesQueryOf, writerSearchStateOf,
  ragLeakFree, ragMatchLines, ragMatchSplitOf, ragMissKindOf, ragMissLines, ragMissSplitOf, ragPoolFilterDropOf, ragShapeKindOf, ragTopOracleOf, ragTurnFileRowsOf, ragWatchMatchOf,
  RAG_MIRROR_DROP_PT, RAG_MIRROR_MIN_RATE, ragEmbedStatusOf, ragEmbedUsageOf, ragMirrorDropOf, ragNightSkipLineOf, ragNightTailOf,
  ragFetch60LineOf, ragFetch60SrcOf, ragKnowledgeMirrorFetchOf, ragStateFilterDetailOf, ragWatchRowsOf,
  type RagAgg, type RagConvMsg, type RagDecision, type RagFilterDrop, type RagItem, type RagMissKind, type RagName, type RagShapeKind, type RagTurnScore,
} from "./lib/rag-quality";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const FORCE = argv.includes("--force");
const WRITE = argv.includes("--write");
const LIMIT = Math.max(0, Math.floor(Number(arg("limit", "0")) || 0));
const CAP_USD = Math.max(0, Number(arg("cap-usd", "0.3")) || 0);
const BATCH = Math.min(64, Math.max(1, Math.floor(Number(arg("batch", "16")) || 16)));
const STATE_FILTER_ARG = arg("state-filter", "auto");
// #1889（統括役 12/30 の決め・案A）: 空きメモリの線と待ち（線は同じ埋め込みの段 exam-problem-rag と同じ 500MB・晩の一覧の引数だけで変える）
const MIN_FREE_MB = Math.max(0, Number(arg("min-free", "")) || 500);
const WAIT_MIN = Math.max(0, Number(arg("wait-min", "0")) || 0);
const jstNow = () => new Date(Date.now() + 9 * 3_600_000);
const DAY = arg("day", jstNow().toISOString().slice(0, 10));
if (!/^\d{4}-\d{2}-\d{2}$/.test(DAY)) { console.error(`--day は YYYY-MM-DD（${DAY}）`); process.exit(1); }
if (!["auto", "on", "off"].includes(STATE_FILTER_ARG)) { console.error(`--state-filter は auto|on|off（${STATE_FILTER_ARG}）`); process.exit(1); }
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
setScriptRouteLabel("script:audit-rag-quality"); // 費用の記録（llm_usage_logs）の route
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const EMBED_PRICE_PER_M = 0.02; // text-embedding-3-small（design-knowledge-rag-server と同じ）
const STATE_FILTER_SWITCH = "BRAIN_RAG_STATE_FILTER";
const STATE_FILTER_DEFAULT: Stage = { kind: "all" }; // brain-rag-state-filter の stagedOn の既定（源の試験で止める）
// 2026-12-31 7時台 W1（台帳 #2092 ②）: ナレッジの引く数のスイッチ（brain-rag-state-filter の stagedOn の既定 off・源の試験で止める）。on の会話の絞り on の番だけ写しも頭60本から絞る
const FETCH60_SWITCH = "BRAIN_RAG_KNOWLEDGE_FETCH60";
const FETCH60_DEFAULT: Stage = { kind: "off" };
const t0Run = Date.now();
const msOf = (s: string | null | undefined): number | null => { const v = s ? Date.parse(s) : Number.NaN; return Number.isFinite(v) ? v : null; };

// ─── 埋め込み（伏せ字→2000字＝knowledge-utils.generateEmbedding と同じ入力・控えはメモリの中だけ） ─────────────
const emb = { calls: 0, texts: 0, tokens: 0, failed: 0, maskTwice: 0 };
// 費用の記録（#1889・統括役 12/30 の決め: 埋め込みの1回ごとに llm_usage_logs へ1行・終わりに「書けた N/M 回・$x」）。書けたかは recordAltUsageChecked が返す
//   （15秒で待ちを切る＝最初の1回は記録の口を作る分だけ遅い・切れた後に入った回は書けない回に数える＝少なめに出る側）
const usageRec = { calls: 0, ok: 0, okTokens: 0 };
async function recordEmbed(tokens: number, st: { status: number; errorType: string | null }, durationMs: number): Promise<void> {
  usageRec.calls++;
  if (await recordAltUsageChecked(ragEmbedUsageOf({ tokens, ...st, durationMs }), 15_000)) { usageRec.ok++; usageRec.okTokens += Math.max(0, Math.round(tokens || 0)); }
}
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
    if (costUsd() >= CAP_USD) throw new CapReached(`埋め込みの費用が上限 $${CAP_USD} に届いた`);
    const chunk = keys.slice(i, i + 64);
    let res: { vectors: Array<number[] | null>; tokens: number } | null = null;
    for (let attempt = 0; attempt < 2 && !res; attempt++) {
      const ta = Date.now();
      let err: unknown = null;
      try { res = await embedTexts(chunk); } catch (e) { err = e; }
      // #1889: 1回ごとに1行（やり直しの回も・待ちの5秒は入れない）
      await recordEmbed(res ? res.tokens : 0, ragEmbedStatusOf(res ? { ok: true, vectors: res.vectors } : { ok: false, error: err }), Date.now() - ta);
      if (!res) { if (attempt === 0) await sleep(5000); else console.warn(`[埋め込み] 失敗: ${err instanceof Error ? err.message.slice(0, 120) : String(err).slice(0, 120)}`); }
    }
    emb.calls++;
    if (!res) { emb.failed += chunk.length; continue; }
    const got = res;
    emb.tokens += got.tokens;
    emb.texts += chunk.length;
    chunk.forEach((k, j) => {
      const v = got.vectors[j];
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
type PoolRow = { id: string; similarity: number; sent_reply: string | null; conversation_state?: string | null };
type KnRow = { id: string; similarity: number; conversation_state: string | null; created_at: string | null };

// ─── 行の控え（行の id ごとに1回だけ: 手本の会話の id と作った時刻・送った文の埋め込み・ナレッジの作った元の手本） ─────────────
const exConv = new Map<string, string | null>();
const exAt = new Map<string, number | null>();
const exEmb = new Map<string, Float32Array | null>();
const knSrc = new Map<string, string | null>();
async function loadExampleConvs(ids: ReadonlyArray<string>): Promise<void> {
  const need = [...new Set(ids)].filter((id) => id && !exConv.has(id));
  for (let i = 0; i < need.length; i += 200) {
    const chunk = need.slice(i, i + 200);
    const { data, error } = await sb.from("ai_reply_examples").select("id, conversation_id, created_at").in("id", chunk).range(0, chunk.length - 1);
    if (error) { console.warn(`[手本の会話] 読めない: ${error.message.slice(0, 120)}`); continue; }
    for (const r of (data ?? []) as Array<{ id: string; conversation_id: string | null; created_at: string | null }>) { exConv.set(String(r.id), r.conversation_id ?? null); exAt.set(String(r.id), msOf(r.created_at)); }
    for (const id of chunk) if (!exConv.has(id)) { exConv.set(id, null); exAt.set(id, null); }
  }
}
async function loadKnowledgeSources(ids: ReadonlyArray<string>): Promise<void> {
  const need = [...new Set(ids)].filter((id) => id && !knSrc.has(id));
  for (let i = 0; i < need.length; i += 200) {
    const chunk = need.slice(i, i + 200);
    const { data, error } = await sb.from("ai_reply_knowledge").select("id, source_example_id").in("id", chunk).range(0, chunk.length - 1);
    if (error) { console.warn(`[ナレッジの元] 読めない: ${error.message.slice(0, 120)}`); continue; }
    for (const r of (data ?? []) as Array<{ id: string; source_example_id: string | null }>) knSrc.set(String(r.id), r.source_example_id ? String(r.source_example_id) : null);
    for (const id of chunk) if (!knSrc.has(id)) knSrc.set(id, null);
  }
  await loadExampleConvs([...new Set(need.map((id) => knSrc.get(id)).filter((x): x is string => !!x))]);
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
const knConvOf = (id: string): string | null => { const src = knSrc.get(id); return src ? exConv.get(src) ?? null : null; };

// ─── 番の入れ物 ─────────────
type TurnRow = {
  source_key: string; conversation_id: string; turn_at: string; stage: string | null; act_kind: string | null; aix_type: string | null; gid: string | null; gat: string | null;
  /** 場面（一致の比べを場面でそろえる）と駅（AIX-META の状況＝文書の側の欄の型・12/30） */ scene: string | null; route_node: string | null;
};
type WatchRow = { customer_turn_at: string; kn: unknown; rn: unknown; ly: string | null; cs: string | null; vd: string | null; sw: string | null };
type Job = {
  at: string; sendAtMs: number; meta: boolean; conv: string; stateKnown: boolean; filterOn: boolean; brainStatus: string;
  /** 引く数のスイッチ（会話ごと・#2092 ②・効くのは絞り on の番だけ） */ fetch60: boolean;
  watchIds: string[] | null; watchN: number | null; watchLayer: string | null;
  /** 送信より後の最初のお客様の番の段（見張りの conv_status・後の番が無い＝undefined）と竹内さんの一手（段階の絞りで落ちた正解の分け・12/29） */
  nextStatus: string | null | undefined; actKind: string | null; aixType: string | null;
  /** 番の id（近い番の表の source_key）・場面・駅があるか・見張りの一致の印（数えない番は null・12/30） */
  key: string; scene: string | null; station: boolean; match: boolean | null;
  kn: { query: string; gold: string; boost: string | null } | null; knWhy: RagTurnScore | null;
  re: { query: string; gold: string; states: string[]; state: string } | null; reWhy: RagTurnScore | null;
  ax: { query: string; gold: string; action: string | null } | null; axWhy: RagTurnScore | null;
};
type MissX = { kind?: RagMissKind | null; shape?: RagShapeKind | null; reach?: boolean | null };
type Kept = RagItem & { known: boolean; key: string; scene: string | null; match: boolean | null; kind: RagMissKind | null; shape: RagShapeKind | null; reach: boolean | null };
const items: Record<RagName, Kept[]> = { knowledge: [], reply_examples: [], aix_examples: [] };
const itemsAt: Record<RagName, Kept[]> = { knowledge: [], reply_examples: [], aix_examples: [] };
const itemsAlt: Kept[] = [];
const side = {
  turnsRead: 0, testSkipped: 0, noSend: 0, convs: 0, stateAssumed: 0, prevMeta: 0, tpoActionMatters: 0, convReadErr: 0, oracleStateFiltered: 0,
  poolNoEmbed: { reply_examples: 0, aix_examples: 0 } as Record<"reply_examples" | "aix_examples", number>,
  filterOnTurns: 0, filterOffTurns: 0, fetch60Turns: 0, knLinked: 0, knRows: 0,
  applicable: { knowledge: 0, reply_examples: 0, aix_examples: 0 } as Record<RagName, number>,
  watch: { turns: 0, withIds: 0, used: 0, overlap: 0, n12: 0, n30: 0, nOther: 0, filterDiff: 0, recentTurns: 0, recentFilterDiff: 0 },
  /** 見張りで読んだ本番の引き方の組ごと（fresh-off・fresh-on・combined-off・combined-on・unknown）: 番・写せた番・本番が入れた本数・写しの中にある本数 */
  watchBy: {} as Record<string, { turns: number; recent: number; mirrored: number; used: number; overlap: number }>,
  /** 正解が段階の絞りで落ちた番の分け（主＝今の表・今の本番の段の数え・統括役 12/29 9時台） */
  drops: [] as RagFilterDrop[],
  /** 見張りの番の一致の印の数え（12/30）と、返信の手本を全部の段で引いた RPC の失敗 */
  verdict: { watchTurns: 0, counted: 0, na: 0, empty: 0, otherWriter: 0 },
  poolAllErr: 0,
};
const push = (list: Kept[], j: Job, score: RagTurnScore, x: MissX = {}) =>
  list.push({ at: j.at, meta: j.meta, score, known: j.stateKnown, key: j.key, scene: j.scene, match: j.match, kind: x.kind ?? null, shape: x.shape ?? null, reach: x.reach ?? null });
/** 返信の手本を段階の絞りなしで引く時の段（本番の言い換えの表の全部＝表の段 first_reply・hearing・proposing を含む） */
const WRITER_ALL_STATES: string[] = [...new Set(Object.entries(STATE_SEARCH_ALIASES as Record<string, string[]>).flatMap(([k, v]) => [k, ...v]))];
/** 行の段（文書の側の欄の型を見る・ナレッジと手本は別の表） */
const knState = new Map<string, string | null>();
const exState = new Map<string, string | null>();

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
  type Pend = { j: Job; kp: KnRow[] | null; kg: KnRow[] | null; r: PoolRow[] | null; rAll: PoolRow[] | null; a: PoolRow[] | null; rg: Float32Array | null; ag: Float32Array | null };
  const spK = RAG_QUALITY_SPECS.knowledge, spR = RAG_QUALITY_SPECS.reply_examples, spA = RAG_QUALITY_SPECS.aix_examples;
  const pend: Pend[] = [];
  for (let n = 0; n < jobs.length; n++) {
    const j = jobs[n], ix = idx[n];
    const p: Pend = { j, kp: null, kg: null, r: null, rAll: null, a: null, rg: V(ix.rg), ag: V(ix.ag) };
    if (j.kn) {
      const q = V(ix.kq), g = V(ix.kg);
      if (q && g) {
        // 引く数は本番の今の発言の層と同じ（#2092 ②・引く数のスイッチ off の間は 30 のまま＝RPC は番ごとに同じ1回）
        p.kp = await rpc<KnRow>(spK.rpc, { query_embedding: Array.from(q), match_count: ragKnowledgeMirrorFetchOf(spK.fetch, j.filterOn, j.fetch60), min_importance: 8, boost_state: j.kn.boost });
        p.kg = await rpc<KnRow>(spK.rpc, { query_embedding: Array.from(g), match_count: spK.goldFetch, min_importance: 8, boost_state: null });
      }
    }
    if (j.re) {
      const q = V(ix.rq);
      if (q) {
        p.r = await rpc<PoolRow>(spR.rpc, { query_embedding: Array.from(q), match_count: spR.goldFetch, filter_states: j.re.states });
        // 段階の絞りで落ちた正解を見るため、同じ問いで全部の段でも引く（12/30・外れの番の分けだけに使う）
        p.rAll = await rpc<PoolRow>(spR.rpc, { query_embedding: Array.from(q), match_count: spR.goldFetch, filter_states: WRITER_ALL_STATES });
      }
    }
    if (j.ax) { const q = V(ix.aq); if (q) p.a = await rpc<PoolRow>(spA.rpc, { query_embedding: Array.from(q), match_count: spA.goldFetch, filter_action: j.ax.action }); }
    pend.push(p);
  }
  // 3) 行の控え（手本の会話・作った時刻・送った文の埋め込み・ナレッジの元の手本＝行の id ごとに1回）
  const poolRows = pend.flatMap((p) => [...(p.r ?? []), ...(p.rAll ?? []), ...(p.a ?? [])]).map((r) => ({ id: String(r.id), text: r.sent_reply }));
  await loadExampleConvs(poolRows.map((r) => r.id));
  await loadExampleEmbeds(poolRows);
  await loadKnowledgeSources(pend.flatMap((p) => [...(p.kp ?? []), ...(p.kg ?? [])]).map((r) => String(r.id)));
  for (const p of pend) {
    for (const r of [...(p.r ?? []), ...(p.rAll ?? []), ...(p.a ?? [])]) exState.set(String(r.id), r.conversation_state ?? null);
    for (const r of [...(p.kp ?? []), ...(p.kg ?? [])]) knState.set(String(r.id), r.conversation_state ?? null);
  }
  // 4) 採点（主＝今の表・今の本番の段／その時にあった行だけ／ナレッジの段階の絞りの逆）
  const knRowsOf = (rows: KnRow[]) => rows.map((r) => {
    const id = String(r.id), conv = knConvOf(id);
    side.knRows++; if (knSrc.get(id)) side.knLinked++;
    return { id, sim: Number(r.similarity), conv, atMs: msOf(r.created_at), conversation_state: r.conversation_state ?? null };
  });
  // 外れの番の文書の側の欄の型（12/30）: 正解の行と上位 k の行の段（行の表ごとの控え）
  const shapeOf = (kind: RagMissKind | null, j: Job, turnStage: string | null, st: ReadonlyMap<string, string | null>, sc: Parameters<typeof ragTopOracleOf>[0]): RagShapeKind | null => {
    if (!kind || kind === "filter_drop") return null;
    const to = ragTopOracleOf(sc);
    return ragShapeKindOf({ kind, station: j.station, turnStage, oracleStage: to.oracleId ? st.get(to.oracleId) : null, topStages: to.topIds.map((id) => st.get(id)), norm: normalizeStatus });
  };
  const poolEval = (name: "reply_examples" | "aix_examples", j: Job, rows: PoolRow[] | null, rowsAll: PoolRow[] | null, g: Float32Array | null, atTime: boolean): { s: RagTurnScore; x: MissX } => {
    const sp = RAG_QUALITY_SPECS[name];
    if (!rows || !g) return { s: ragUndecided("rpc_error"), x: {} };
    const rowOf = (r: PoolRow) => {
      const id = String(r.id), e = exEmb.get(id) ?? null;
      return { id, sim: Number(r.similarity), conv: exConv.get(id) ?? null, atMs: exAt.get(id) ?? null, gold: e ? ragDot(e, g) : null, state: r.conversation_state ?? null };
    };
    let pool = rows.map((r) => { const x = rowOf(r); if (x.gold === null && !atTime) side.poolNoEmbed[name]++; return x; });
    if (atTime) pool = ragAtTimeOf(pool, j.sendAtMs);
    const prod = pool.slice(0, sp.fetch).map(({ id, sim, conv }) => ({ id, sim, conv }));
    const gold = ragPoolGoldOf(pool);
    const s = ragTurnScoreOf({ prod, gold, convId: j.conv, k: sp.k, line: sp.line, leak: sp.leak });
    // 段階の絞り（返信の手本の filter_states）で落ちた正解: 外れの番だけ、全部の段で引いた並びと比べる（AIX の文の手本は絞りが無い）
    let drop: ReturnType<typeof ragPoolFilterDropOf> = null;
    if (name === "reply_examples" && j.re && s.state === "decided" && !s.hit) {
      if (!rowsAll) { if (!atTime) side.poolAllErr++; }
      else {
        let all = rowsAll.map(rowOf);
        if (atTime) all = ragAtTimeOf(all, j.sendAtMs);
        drop = ragPoolFilterDropOf({ pool: all, allowed: j.re.states, convId: j.conv, line: sp.line, oracleSim: s.oracleSim, k: sp.k, fetch: sp.fetch });
      }
    }
    const kind = ragMissKindOf(s, !!drop);
    const turnStage = name === "reply_examples" ? j.re?.state ?? null : normalizeStatus(j.brainStatus);
    return { s, x: { kind, shape: shapeOf(kind, j, turnStage, exState, { prod, gold, convId: j.conv, k: sp.k, line: sp.line, leak: sp.leak }), reach: drop ? drop.reach : null } };
  };
  for (const p of pend) {
    const j = p.j;
    if (j.knWhy) { push(items.knowledge, j, j.knWhy); push(itemsAt.knowledge, j, j.knWhy); push(itemsAlt, j, j.knWhy); }
    else if (j.kn) {
      if (!p.kp || !p.kg) { const e = ragUndecided("rpc_error"); push(items.knowledge, j, e); push(itemsAt.knowledge, j, e); push(itemsAlt, j, e); }
      else {
        const kp = knRowsOf(p.kp), kg = knRowsOf(p.kg);
        const sc = (filterOn: boolean, atTime: boolean) => {
          const prodRows = atTime ? ragAtTimeOf(kp, j.sendAtMs) : kp;
          const l = ragKnowledgeListsOf({ prodRows, goldRows: atTime ? ragAtTimeOf(kg, j.sendAtMs) : kg, convStatus: j.brainStatus, filterOn, convId: j.conv });
          const s = ragTurnScoreOf({ prod: l.prod, gold: l.gold, convId: j.conv, k: spK.k, line: spK.line, leak: spK.leak });
          // 外れの分け（12/30）: 絞りで落ちた正解の1位（dropped）を先に・reach＝絞りが無ければ本番の上位12（漏れの守りの後の並び）
          const kind = ragMissKindOf(s, !!l.dropped);
          const dropId = l.dropped?.id ?? null;
          const dropAt = dropId === null ? -1 : ragLeakFree(prodRows, j.conv).findIndex((r) => r.id === dropId);
          const reach = dropId === null ? null : dropAt >= 0 && dropAt < spK.k;
          const x: MissX = { kind, shape: shapeOf(kind, j, j.brainStatus, knState, { prod: l.prod, gold: l.gold, convId: j.conv, k: spK.k, line: spK.line, leak: spK.leak }), reach };
          return { l, s, x };
        };
        const main = sc(j.filterOn, false), atT = sc(j.filterOn, true);
        if (main.l.oracleFiltered) side.oracleStateFiltered++;
        if (main.l.dropped) side.drops.push(ragFilterDropOf({ now: j.brainStatus, known: j.stateKnown, dropped: main.l.dropped, prodUnfiltered: kp, convId: j.conv, k: spK.k, nextStatus: j.nextStatus, actKind: j.actKind, aixType: j.aixType }));
        push(items.knowledge, j, main.s, main.x);
        push(itemsAt.knowledge, j, atT.s, atT.x);
        push(itemsAlt, j, sc(!j.filterOn, false).s);
        // 本番の写しの当たり（漏れの守りの前・その時にあった行だけの写しの上位12 と、本番が材料に入れた id）。
        //   本番は材料に入れる前に 0.55 の線・AIX の段の行を先に・上位8 に絞る＝入れた id は本番の上位の中の物＝写しが本番と同じなら重なりは 100% に近い
        if (j.watchIds) {
          const m = ragMirrorOverlapOf(atT.l.prod.map((r) => r.id), j.watchIds, spK.k);
          if (m) {
            side.watch.withIds++; side.watch.used += m.used; side.watch.overlap += m.overlap;
            // 見張りの材料（層・RPC の行数）で本番のその番の引き方を読み、同じ引き方の写しで重なりを数え直す（段階の絞りが写しの前提と違う番も数える）
            const wk = ragWatchKnOf(j.watchLayer, j.watchN, ragKnowledgeMirrorFetchOf(spK.fetch, j.filterOn, j.fetch60));
            const key = ragWatchBucketOf(wk);
            const b = side.watchBy[key] ?? (side.watchBy[key] = { turns: 0, recent: 0, mirrored: 0, used: 0, overlap: 0 });
            const recent = j.sendAtMs >= t0Run - 7 * 86_400_000;
            b.turns++; if (recent) { b.recent++; side.watch.recentTurns++; }
            if (wk && wk.filterOn !== j.filterOn) { side.watch.filterDiff++; if (recent) side.watch.recentFilterDiff++; }
            if (wk && wk.mirrorable) {
              const l2 = ragKnowledgeListsOf({ prodRows: ragWatchRowsOf(ragAtTimeOf(kp, j.sendAtMs), j.watchN), goldRows: [], convStatus: j.brainStatus, filterOn: wk.filterOn });
              const m2 = ragMirrorOverlapOf(l2.prod.map((r) => r.id), j.watchIds, wk.keep);
              if (m2) { b.mirrored++; b.used += m2.used; b.overlap += m2.overlap; }
            }
          }
        }
      }
    }
    if (j.reWhy) { push(items.reply_examples, j, j.reWhy); push(itemsAt.reply_examples, j, j.reWhy); }
    else if (j.re) {
      const a = poolEval("reply_examples", j, p.r, p.rAll, p.rg, false), b = poolEval("reply_examples", j, p.r, p.rAll, p.rg, true);
      push(items.reply_examples, j, a.s, a.x); push(itemsAt.reply_examples, j, b.s, b.x);
    }
    if (j.axWhy) { push(items.aix_examples, j, j.axWhy); push(itemsAt.aix_examples, j, j.axWhy); }
    else if (j.ax) {
      const a = poolEval("aix_examples", j, p.a, null, p.ag, false), b = poolEval("aix_examples", j, p.a, null, p.ag, true);
      push(items.aix_examples, j, a.s, a.x); push(itemsAt.aix_examples, j, b.s, b.x);
    }
  }
}

/** 1つの会話の番を作る（会話の通・判断の記録・見張りの材料を読む＝メモリの中だけ） */
async function jobsOfConv(conv: string, turns: TurnRow[], filterOnOf: (conv: string) => boolean, fetch60Of: (conv: string) => boolean): Promise<Job[]> {
  let msgs: RagConvMsg[];
  try {
    const rows = await fetchAllRows<{ id: string | number; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null }>(
      (a, b) => sb.from("messages").select("id, sender, text, created_at, is_aix_generated").eq("conversation_id", conv).order("created_at").order("id").range(a, b),
      { label: "messages" },
    );
    msgs = rows.map((m) => ({ id: String(m.id), sender: m.sender, text: m.text, atMs: Date.parse(m.created_at), aix: m.is_aix_generated === true }));
  } catch (e) { side.convReadErr++; console.warn(`[会話の通] 読めない: ${e instanceof Error ? e.message.slice(0, 120) : ""}`); return []; }
  const maxAnchor = Math.max(...turns.map((t) => Math.max(Date.parse(t.turn_at), msOf(t.gat) ?? 0)));
  let decs: RagDecision[] = [];
  try {
    const rows = await fetchAllRows<{ id: string; created_at: string; gi: string | null; ge: string | null }>(
      (a, b) => sb.from("brain_decision_logs").select("id, created_at, gi:digest->>intent, ge:digest->>emo").eq("conversation_id", conv).not("digest", "is", null)
        .lte("created_at", new Date(maxAnchor + 60_000).toISOString()).order("created_at").order("id").range(a, b),
      { label: "brain_decision_logs" },
    );
    decs = rows.map((d) => ({ id: String(d.id), atMs: Date.parse(d.created_at), intent: d.gi ?? null, emo: d.ge ?? null })).filter((d) => Number.isFinite(d.atMs)).sort((x, y) => x.atMs - y.atMs);
  } catch { /* 判断の記録が読めない会話は前回の AIX-META なしで読む（数は prevMeta に出る） */ }
  let watch: Array<{ atMs: number; ids: string[] | null; n: number | null; layer: string | null; status: string | null; verdict: string | null; writer: string | null }> = [];
  try {
    const rows = await fetchAllRows<WatchRow>(
      (a, b) => sb.from("line_watch_turns").select("customer_turn_at, kn:materials->brain->knIds->ids, rn:materials->brain->rag->knowledge->n, ly:materials->brain->blocks->>layer, cs:conv_status, vd:verdict, sw:verdict_detail->>staff_writer").eq("conversation_id", conv)
        .order("customer_turn_at").range(a, b),
      { label: "line_watch_turns" },
    );
    watch = rows.map((w) => ({
      atMs: Date.parse(w.customer_turn_at), ids: Array.isArray(w.kn) ? (w.kn as unknown[]).map((x) => String(x)) : null, n: typeof w.rn === "number" ? w.rn : null, layer: typeof w.ly === "string" ? w.ly : null, status: typeof w.cs === "string" ? w.cs : null,
      verdict: typeof w.vd === "string" ? w.vd : null, writer: typeof w.sw === "string" ? w.sw : null,
    }))
      .filter((w) => Number.isFinite(w.atMs)).sort((x, y) => x.atMs - y.atMs);
  } catch { /* 見張りの材料が読めない会話は写しの当たりを数えない */ }
  const out: Job[] = [];
  const filterOn = filterOnOf(conv), fetch60 = fetch60Of(conv);
  for (const t of turns) {
    const inp = ragTurnInputsOf({ msgs, srcId: t.source_key.slice(4), actKind: t.act_kind });
    if (!inp) { side.noSend++; continue; }
    const known = !!(t.stage ?? "").trim();
    if (!known) side.stateAssumed++;
    const brainStatus = known ? (t.stage as string) : inp.hasStaffBefore ? "proposing" : "first_reply";
    const anchor = msOf(t.gat) ?? Date.parse(t.turn_at);
    const prev = ragPrevDecisionOf(decs, anchor, t.gid);
    if (prev) side.prevMeta++;
    const tpo = ragTpoOf({ msgsDesc: inp.msgsDesc, convStatus: brainStatus, prev });
    if (tpo.actionMatters) side.tpoActionMatters++;
    const aliases = STATE_SEARCH_ALIASES as Record<string, string[]>;
    const ws = writerSearchStateOf(t.stage, inp.hasStaffBefore, aliases);
    const wMsg = writerCustomerMessageOfDesc(inp.msgsDesc, MSG_SEP);
    const wq = writerExamplesQueryOf({ state: ws.state, customerMessage: wMsg || null, lastStaff: inp.isFollowUp ? lastStaffTextOfDesc(inp.msgsDesc) : undefined });
    const aq = aixExamplesQueryOf({ state: normalizeStatus(brainStatus), msgsAsc: inp.msgsAsc });
    const replyApplies = t.act_kind === null || t.act_kind === "reply" || t.act_kind === "both";
    const aixApplies = t.act_kind === null || t.act_kind === "aix" || t.act_kind === "both";
    // 見張りの番（この番の頭の2分前〜送信）の一番新しい物
    const tAt = Date.parse(t.turn_at);
    const w = [...watch].reverse().find((x) => x.atMs >= tAt - 120_000 && x.atMs <= inp.sendAtMs) ?? null;
    if (w) { side.watch.turns++; if (w.n === 12) side.watch.n12++; else if (w.n === 30) side.watch.n30++; else if (w.n !== null) side.watch.nOther++; }
    // 一致の印（12/30・reply_match_28d と同じ線）: 同じ見張りの番の判定
    const match = w ? ragWatchMatchOf(w.verdict, w.writer) : null;
    if (w) {
      side.verdict.watchTurns++;
      if (match !== null) side.verdict.counted++;
      else if (w.writer !== "takeuchi") side.verdict.otherWriter++;
      else if ((w.verdict ?? "").trim() === "na") side.verdict.na++;
      else side.verdict.empty++;
    }
    const j: Job = {
      at: t.turn_at, sendAtMs: inp.sendAtMs, meta: !!t.gid, conv, stateKnown: known, filterOn, fetch60, brainStatus, watchIds: w?.ids ?? null, watchN: w?.n ?? null, watchLayer: w?.layer ?? null,
      nextStatus: ragNextStatusOf(watch, inp.sendAtMs), actKind: t.act_kind, aixType: t.aix_type,
      key: t.source_key, scene: t.scene ?? null, station: !!(t.route_node ?? "").trim(), match,
      kn: null, knWhy: null, re: null, reWhy: null, ax: null, axWhy: null,
    };
    if (replyApplies) {
      side.applicable.knowledge++; side.applicable.reply_examples++;
      if (filterOn) { side.filterOnTurns++; if (fetch60) side.fetch60Turns++; } else side.filterOffTurns++;
      if (!inp.replyGold) { j.knWhy = ragUndecided("no_gold"); j.reWhy = ragUndecided("no_gold"); }
      else {
        j.kn = { query: brainKnowledgeQueryOf({ tpoHint: tpo.hint, convStatus: brainStatus, msgsDesc: inp.msgsDesc }), gold: inp.replyGold, boost: tpo.hint ?? null };
        if (wq) j.re = { query: wq, gold: inp.replyGold, states: [...(aliases[ws.state] || [ws.state])], state: ws.state };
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

const pcOf = (a: Pick<RagAgg, "decided" | "hit">) => { const r = ragRateOf(a); return r === null ? "-" : `${Math.round(r * 100)}%`; };
const rate3 = (a: Pick<RagAgg, "decided" | "hit">) => { const r = ragRateOf(a); return r === null ? null : Math.round(r * 1000) / 1000; };

(async () => {
  // #1889（統括役 12/30 の決め・案A）: 空きメモリの関所。流さない晩は終わりの1行「飛ばした: メモリ…」・終わりの番号 3（黙って書かない形にしない）
  try { await requireFreeMemMb(MIN_FREE_MB, { waitMin: WAIT_MIN, label: "#1889 RAG の効きの数" }); }
  catch (e) { console.log(ragNightSkipLineOf(DAY, e instanceof Error ? e.message : String(e), { minFree: MIN_FREE_MB, waitMin: WAIT_MIN })); process.exitCode = 3; return; }
  const t0 = Date.now();
  await THR?.pace();
  // ナレッジの段階の絞り（本番の段）: 表 rollout_overrides の行 → 本番のスイッチの記録（brain_switch_versions）→ コードの既定 all（Vercel の env は読まない）
  let overrides: RolloutOverride[] = [];
  let filterSrc = STATE_FILTER_ARG === "auto" ? "コードの既定 all" : `--state-filter=${STATE_FILTER_ARG}`;
  if (STATE_FILTER_ARG === "auto") {
    // 2026-12-31 7時台 W1（#2092 ②）: 引く数のスイッチの行も同じ1回で読む（読む本数は1本のまま・表の主キーは switch_name＝名ごとに1行）。絞りの訳は絞りの行だけで作る（引く数の行が無い間は今と1字も同じ）
    const { data, error } = await sb.from("rollout_overrides").select("switch_name, stage, bucket_key, updated_at").in("switch_name", [STATE_FILTER_SWITCH, FETCH60_SWITCH]).limit(10);
    const sf = ((data ?? []) as RolloutOverride[]).filter((o) => o.switch_name === STATE_FILTER_SWITCH);
    if (error) filterSrc = `表が読めない（${error.message.slice(0, 60)}）→コードの既定 all`;
    else if (data && data.length) { overrides = data as RolloutOverride[]; if (sf.length) filterSrc = `表の段 ${sf.map((o) => o.stage).join("・")}`; }
  }
  // #1889（統括役 12/30）: 段階の絞りは本番のスイッチの記録（brain_switch_versions の最新の行）の値で決める（Vercel の env は読まない・表の行が先）
  const prodSw: Record<string, string> = {};
  if (STATE_FILTER_ARG === "auto") {
    const { data: bsv, error: eb } = await sb.from("brain_switch_versions").select("hash, switches, last_seen_at").order("last_seen_at", { ascending: false }).limit(1);
    const row = (bsv ?? [])[0] as { hash?: string | null; switches?: string | null; last_seen_at?: string | null } | undefined;
    if (eb || !row) filterSrc = `${filterSrc}・本番のスイッチの記録が読めない${eb ? `（${eb.message.slice(0, 60)}）` : ""}`;
    else {
      const sw = parseSwitchText(String(row.switches ?? ""));
      for (const k of [STATE_FILTER_SWITCH, `${STATE_FILTER_SWITCH}_STAGE`]) if (sw[k] !== undefined) prodSw[k] = sw[k];
      for (const k of [FETCH60_SWITCH, `${FETCH60_SWITCH}_STAGE`]) if (sw[k] !== undefined) prodSw[k] = sw[k]; // #2092 ②: 引く数のスイッチの2つの名だけ足す（同じ1行の記録から）
      const stv = prodSw[`${STATE_FILTER_SWITCH}_STAGE`], v = prodSw[STATE_FILTER_SWITCH];
      const eff = overrides.some((o) => o.switch_name === STATE_FILTER_SWITCH) ? null : stv ? `本番の ${STATE_FILTER_SWITCH}_STAGE=${stv}` : v ? `本番の ${STATE_FILTER_SWITCH}=${v}` : null;
      const seen = Date.parse(String(row.last_seen_at ?? "")), ageH = Number.isFinite(seen) ? Math.round((Date.now() - seen) / 3_600_000) : null;
      filterSrc = `${eff ?? filterSrc}（本番のスイッチの記録 ${String(row.hash ?? "").slice(0, 8)}・最後に見た ${Number.isFinite(seen) ? new Date(seen + 9 * 3_600_000).toISOString().slice(0, 16).replace("T", " ") : "-"} JST${ageH !== null && ageH > 6 ? `・⚠ ${ageH}時間前＝記録が古い` : ""}）`;
    }
  }
  const filterOnOf = (conv: string) => (STATE_FILTER_ARG === "on" ? true : STATE_FILTER_ARG === "off" ? false : stageOn(STATE_FILTER_SWITCH, conv, prodSw, overrides, STATE_FILTER_DEFAULT));
  // #2092 ②: 引く数のスイッチも本番と同じ順（表の行 → 本番のスイッチの記録 → コードの既定 off）。--state-filter=on|off の手の数えは表も記録も読まない＝off（今と同じ）
  const fetch60Of = (conv: string) => STATE_FILTER_ARG === "auto" && stageOn(FETCH60_SWITCH, conv, prodSw, overrides, FETCH60_DEFAULT);
  const fetch60Src = ragFetch60SrcOf(overrides.filter((o) => o.switch_name === FETCH60_SWITCH).map((o) => o.stage), prodSw[`${FETCH60_SWITCH}_STAGE`], prodSw[FETCH60_SWITCH]);
  // #1963 A3（番の型の正本 turn-row-kind・12/29 W1）: 本線（お客様の発言への一手）の行だけを数える。追客・ほかの後の行は数だけ頭の行に出す（無ければ今と1字も同じ）
  const read = await fetchAllRows<TurnRow & { turn?: unknown }>(
    (a, b) => sb.from("conductor_turn_vectors").select(`source_key, conversation_id, turn_at, stage, act_kind, aix_type, scene, route_node, gid:grasp->>id, gat:grasp->>at, ${TURN_ROW_SELECT}`)
      .eq("writer", "takeuchi").like("source_key", "msg:%").order("turn_at").order("source_key").range(a, b),
    { label: "conductor_turn_vectors" },
  );
  const turnSplit = splitTurnRows(read, (r) => r.turn);
  const a3 = a3CountsOf(turnSplit);
  const all: TurnRow[] = turnSplit.main.map(withoutTurn);
  side.turnsRead = all.length;
  let turns = all.filter((t) => { const test = isTestConversation(t.conversation_id); if (test) side.testSkipped++; return !test; });
  if (LIMIT) turns = turns.slice(-LIMIT);
  const byConv = new Map<string, TurnRow[]>();
  for (const t of turns) { const a = byConv.get(t.conversation_id); if (a) a.push(t); else byConv.set(t.conversation_id, [t]); }
  side.convs = byConv.size;
  console.log(`RAG の質（#1889・${WRITE ? "書く" : "書かない"}・${DAY}）: 竹内さんの番 ${side.turnsRead}（試験の会話を除く ${side.testSkipped}${LIMIT ? `・新しい ${LIMIT} 番だけ` : ""}）→ 読む番 ${turns.length}・会話 ${side.convs}${a3NoteOf(a3)}`);
  console.log(`  ナレッジの段階の絞り（${STATE_FILTER_SWITCH}）: ${filterSrc}`);
  let queue: Job[] = [];
  let done = 0, stopped: string | null = null;
  try {
    for (const [conv, ts] of byConv) {
      queue.push(...(await jobsOfConv(conv, ts, filterOnOf, fetch60Of)));
      while (queue.length >= BATCH) {
        await runBatch(queue.splice(0, BATCH));
        done += BATCH;
        await THR?.pace();
      }
    }
    if (queue.length) { const n = queue.length; await runBatch(queue); done += n; queue = []; }
  } catch (e) {
    if (e instanceof CapReached) stopped = e.message;
    else throw e;
  }
  const secs = Math.round((Date.now() - t0) / 1000);
  console.log(`読んだ番 ${done}${stopped ? `（${stopped}＝ここで止めた・途中まで）` : ""}・${secs}秒`);
  console.log(`  送信の通が無い ${side.noSend}・段階を本番の守りで読んだ番 ${side.stateAssumed}・前回の判断が読めた番 ${side.prevMeta}・TPO が前回の一手で変わりうる番 ${side.tpoActionMatters}・会話の通が読めない ${side.convReadErr}`);
  // まとめ（RAG ごと・AIX-META あり／なし・同じ期間・その時にあった行だけ・段階の分かる番だけ）
  const per: Array<{ name: RagName; all: RagAgg; split: ReturnType<typeof ragMetaSplitOf>; extra: Record<string, unknown> }> = [];
  for (const name of RAG_NAMES) {
    const its = items[name];
    const a = ragAggOf(its), sp = ragMetaSplitOf(its), kn = ragAggOf(its.filter((i) => i.known)), at = ragAggOf(itemsAt[name]), atSp = ragMetaSplitOf(itemsAt[name]);
    const extra: Record<string, unknown> = {
      applicable: side.applicable[name], state_known: { decided: kn.decided, hit: kn.hit, rate: rate3(kn) }, state_assumed_turns: its.filter((i) => !i.known).length,
      at_time: { decided: at.decided, hit: at.hit, rate: rate3(at), on_in: atSp.window ? { decided: atSp.onIn.decided, hit: atSp.onIn.hit, rate: rate3(atSp.onIn) } : null, off_in: atSp.window ? { decided: atSp.offIn.decided, hit: atSp.offIn.hit, rate: rate3(atSp.offIn) } : null },
      ...(stopped ? { stopped_at_cap: true } : {}),
    };
    if (name === "knowledge") {
      const alt = ragAggOf(itemsAlt);
      Object.assign(extra, {
        state_filter: ragStateFilterDetailOf({ src: filterSrc, onTurns: side.filterOnTurns, offTurns: side.filterOffTurns, oracleFiltered: side.oracleStateFiltered, flipped: { decided: alt.decided, hit: alt.hit, rate: rate3(alt) }, drops: ragFilterDropSplitOf(side.drops), fetch60: { turns: side.fetch60Turns, src: fetch60Src } }),
        tpo_action_matters: side.tpoActionMatters, prev_meta_turns: side.prevMeta, leak_linked_rows: side.knRows ? Math.round((side.knLinked / side.knRows) * 1000) / 1000 : null,
        mirror: { watch_turns: side.watch.turns, with_ids: side.watch.withIds, used: side.watch.used, overlap: side.watch.overlap, rate: side.watch.used ? Math.round((side.watch.overlap / side.watch.used) * 1000) / 1000 : null, n12: side.watch.n12, n30: side.watch.n30, n_other: side.watch.nOther,
          filter_diff: side.watch.filterDiff, recent7d: { turns: side.watch.recentTurns, filter_diff: side.watch.recentFilterDiff },
          by_watch: Object.fromEntries(Object.entries(side.watchBy).map(([k, b]) => [k, { ...b, rate: b.used ? Math.round((b.overlap / b.used) * 1000) / 1000 : null }])) },
      });
    } else extra.pool_rows_no_embed = side.poolNoEmbed[name];
    per.push({ name, all: a, split: sp, extra });
    for (const l of ragAggLine(name, a, sp)) console.log(l);
    console.log(`  その時にあった行だけ: ${at.hit}/${at.decided}（${pcOf(at)}）${atSp.window ? `・同じ期間の中 あり ${pcOf(atSp.onIn)}／なし ${pcOf(atSp.offIn)}` : ""}`);
    console.log(`  段階が表にある番だけ: ${kn.hit}/${kn.decided}（${pcOf(kn)}）・本番の守りで読んだ番 ${extra.state_assumed_turns}・当てはまる番 ${side.applicable[name]}`);
    if (name === "knowledge") {
      const alt = ragAggOf(itemsAlt);
      console.log(`  段階の絞り: 主 on ${side.filterOnTurns}番・off ${side.filterOffTurns}番・逆にした時 ${alt.hit}/${alt.decided}（${pcOf(alt)}）・正解が絞りで落ちた番 ${side.oracleStateFiltered}・漏れの守りで元の手本に結べた行 ${side.knLinked}/${side.knRows}`);
      const f60 = ragFetch60LineOf(side.fetch60Turns, fetch60Src); if (f60) console.log(f60);
      for (const l of ragFilterDropLines(ragFilterDropSplitOf(side.drops), RAG_QUALITY_SPECS.knowledge.k)) console.log(l);
      const w = side.watch;
      console.log(`  本番の写しの当たり（見張りの番 ${w.turns}・id の記録あり ${w.withIds}・写しの前提の段・その時にあった行）: 本番が入れたナレッジ ${w.used}本のうち写しの上位12にある ${w.overlap}本（${w.used ? Math.round((w.overlap / w.used) * 100) : "-"}%）・本番の RPC の行数 12本 ${w.n12}・30本 ${w.n30}・ほか ${w.nOther}`);
      console.log(`  見張りで読んだ本番の引き方（層・RPC の行数）: ${Object.entries(side.watchBy).sort((x, y) => y[1].turns - x[1].turns).map(([k, b]) => `${k} ${b.turns}番（直近7日 ${b.recent}）・重なり ${b.mirrored ? `${b.overlap}/${b.used}（${b.used ? Math.round((b.overlap / b.used) * 100) : "-"}%）` : "写せない"}`).join("／") || "なし"}`);
      console.log(`  段階の絞りが写しの前提（${filterSrc}）と違った番: ${w.filterDiff}（直近7日 ${w.recentFilterDiff}/${w.recentTurns}）`);
    }
  }
  // 返信の一致との比べ・外れの3つの分け・文書の側の欄の型（12/30 W1・主＝その時にあった行だけ＝その時の本番が引けた行・LLM 0）
  {
    const vd = side.verdict;
    console.log(`返信の一致との比べ（#1889・一致＝見張りの判定 same／same_meaning・reply_match_28d と同じ線）: 見張りの番 ${vd.watchTurns}・一致の印あり ${vd.counted}・na ${vd.na}・判定なし ${vd.empty}・書き手が竹内さんでない ${vd.otherWriter}${side.poolAllErr ? `・返信の手本を全部の段で引く RPC の失敗 ${side.poolAllErr}` : ""}`);
    for (const name of RAG_NAMES) {
      const sp = RAG_QUALITY_SPECS[name];
      console.log(`■ ${sp.label}（一致・外れの分け）`);
      const lists: ReadonlyArray<readonly [string, Kept[]]> = [["その時にあった行だけ", itemsAt[name]], ["今の表", items[name]]];
      for (const [head, list] of lists) {
        const ms = ragMatchSplitOf(list.flatMap((i) => (i.score.state === "decided" && i.match !== null ? [{ hit: i.score.hit, match: i.match, scene: i.scene }] : [])));
        for (const l of ragMatchLines(`一致（${head}）`, ms)) console.log(l);
        for (const l of ragMissLines(`外れの分け（${head}）`, ragMissSplitOf(list), sp.k, name === "aix_examples" ? "AIX の文の手本は段階の絞りが無い（種類は近さに +0.05 を足すだけ）" : null)) console.log(l);
      }
    }
    // 番ごとの結果（番の id と当たりの印・一致の印だけ・本文なし）: 朝の数え直しに使う
    const fileRows = ragTurnFileRowsOf(itemsAt, items);
    try {
      const dir = join(examCacheRoot(), "rag-quality", DAY);
      mkdirSync(dir, { recursive: true });
      const file = join(dir, LIMIT ? `turns-limit${LIMIT}.jsonl` : "turns.jsonl");
      writeFileSync(file, fileRows.map((m) => JSON.stringify(m)).join("\n") + (fileRows.length ? "\n" : ""));
      console.log(`番ごとの結果（番の id と当たりの印・一致の印だけ・本文なし）: ${fileRows.length}番 → ${file}`);
    } catch (e) { console.warn(`[番ごとの結果] 書けない: ${e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120)}`); }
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
  // 前の晩の値（台帳の行の案の下がり・本番との重なりの下がり）: 行を作る前に読む（重なりの見張りを行の detail に入れるため）
  const metrics = RAG_NAMES.map(ragQualityMetricOf);
  const prev = new Map<string, number>();
  let prevMirror: { day: string; rate: number } | null = null;
  {
    const { data } = await sb.from("quality_daily").select("day, metric, value, mr:detail->extra->mirror->>rate").in("metric", metrics).eq("scope", "takeuchi").lt("day", DAY).order("day", { ascending: false }).limit(60);
    for (const r of (data ?? []) as Array<{ day: string; metric: string; value: number | string | null; mr: string | number | null }>) {
      if (!prev.has(r.metric) && r.value !== null) prev.set(r.metric, Number(r.value));
      if (!prevMirror && r.metric === ragQualityMetricOf("knowledge") && r.mr !== null && Number.isFinite(Number(r.mr))) prevMirror = { day: r.day, rate: Number(r.mr) };
    }
  }
  // #1889（統括役 12/30）: 本番との重なりは行の detail に毎晩残し、下がったら見える形（線 75% の下か前の晩より 5点以上の下がりで ⚠）
  const md = ragMirrorDropOf(side.watch.used ? Math.round((side.watch.overlap / side.watch.used) * 1000) / 1000 : null, prevMirror);
  { const kn = per.find((p) => p.name === "knowledge"); if (kn) kn.extra.mirror_watch = { prev: md.prev, prev_day: md.prevDay, drop: md.drop, min_rate: RAG_MIRROR_MIN_RATE, drop_pt: RAG_MIRROR_DROP_PT, warn: md.warn !== null }; }
  console.log(md.warn ?? `  本番との重なりの見張り: ${md.now !== null ? `${Math.round(md.now * 100)}%` : "-"}（前の晩 ${md.prev !== null ? `${md.prevDay} ${Math.round(md.prev * 100)}%` : "なし"}・線 ${Math.round(RAG_MIRROR_MIN_RATE * 100)}%・下がり ${Math.round(RAG_MIRROR_DROP_PT * 100)}点で ⚠）`);
  // quality_daily の行（㋑ value の分母は決められた番だけ）・scope の照らしは毎回
  const rows = ragQualityRowsOf(DAY, per);
  const pr = qualityDailyRowProblems(rows);
  console.log(`quality_daily の行（${WRITE ? "書く" : "書かない"}）: ${rows.map((r) => `${r.metric}=${r.value}（n ${r.n}）`).join("・") || "なし"}`);
  console.log(`  scope の照らし: 外れた scope ${pr.badScope.length}${pr.badScope.length ? `（${pr.badScope.join("・")}）` : ""}・鍵の重なり ${pr.dupKeys.length}`);
  for (const l of ragFallLinesOf(rows, prev)) console.log(l);
  // 書く（#1889 晩の鎖: 書かない訳も終わりの1行に出す・終わりは process.exitCode＝通信の口が閉じてから自然に終わる）
  let why: string | null = null, wrote = 0;
  if (WRITE) {
    if (pr.badScope.length || pr.dupKeys.length) why = "scope の照らしで止めた";
    else if (stopped) why = "費用の上限で途中までの数";
    else if (LIMIT) why = "--limit の数は書かない";
    else if (rows.length) { const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" }); if (error) why = `quality_daily: ${error.message}`; else wrote = rows.length; }
    if (why) console.error(`${why}（書かない）`);
    else console.log(`quality_daily に ${rows.length}行 書いた`);
  }
  const usd = (usageRec.okTokens * EMBED_PRICE_PER_M) / 1_000_000;
  console.log(`費用の記録 llm_usage_logs: 書けた ${usageRec.ok}/${usageRec.calls} 回・$${usd.toFixed(4)}（この回の埋め込み ${emb.calls}回・$${costUsd().toFixed(4)}・route script:audit-rag-quality）`);
  console.log(ragNightTailOf({ day: DAY, write: WRITE, wrote, why, rates: Object.fromEntries(per.map((p) => [p.name, ragRateOf(p.all)])), mirror: md, usage: { ok: usageRec.ok, calls: usageRec.calls, usd } }));
  process.exitCode = why || usageRec.ok < usageRec.calls ? 1 : 0;
})().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
