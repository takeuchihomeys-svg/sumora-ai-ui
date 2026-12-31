// scripts/phrase-source-count.ts — 竹内さんの全部の送信（7/11〜）と AI の下書きの対で、句の出所（どの決め・どの出口・書き手）を数える（#1833 ②・LLM 0）
//
// 2026-12-26 作業員W1（台帳 #1833・竹内さん 12/26 15時台「かしこまりましたとか、なんか昔の入ってるルールとか…途中で変なもの入ってきたりとか、
//   そういうところの根本的なところを見つけて、根本的に改善」・統括役の頼み ②「竹内さんの全部の送信（7/11〜）と AI の下書きの対で、
//   AI だけが書いた句・竹内さんだけが書いた句を集め、出所ごとに数えて quality_daily へ」）
//   句の出所の決め方は scripts/lib/phrase-source.ts（純関数・試験 scripts/lib/__tests__/phrase-source.test.ts）。
//   ここは読むだけ: ai_reply_examples（返信の欄の番・AIX を除く・直さずに送った番も分母に入れる）と messages.staff_writer（±15分の一番近い送り手）。
//   手がかり（hints）はセルの手本の文（reply-context PAIR_MATRIX の example・今のコードの版＝その番の時の文と違うことがある）だけ。
//   書き手に見せた手本 id・ナレッジ id は控えに無い（控えに載せるのが先・台帳の子 #1836）。ナレッジは knowledge_apply_log の束で近似して数える（下の 12/26 の段）。
// 2026-12-26 作業員W1（統括役の頼み「何卒を ①今の決め（b579ad45 の線）②NANISOTSU_BY_END_ROLE を on にした時の決め の2通りで出し、竹内さんの実際の文と比べる」）:
//   同じ番で何卒の比べも数える（scripts/lib/nanisotsu-compare.ts・試験 scripts/lib/__tests__/nanisotsu-compare.test.ts・quality_daily の phrase_nanisotsu:*）。
//   初回か（出口が触らない番）は送信の記録から決める: その番の1分より前にこちらの送信が無く、読む期間より前にも無い番。
// 2026-12-26 作業員W1（統括役の頼み「同じ型（同じ番の指示どうしが逆を言う）を、何卒以外の句（開口語・締め・絵文字）でも全部の番で数える」）:
//   同じ番で、書き手に渡した指示どうし（⏰ 挨拶・🔚 締め・🙏 何卒の注記・🤝 了承の注記・🔁 セルの型）と、指示と出口が、同じ句で逆を言う番を数える
//   （scripts/lib/instruction-conflict.ts・試験 scripts/lib/__tests__/instruction-conflict.test.ts・quality_daily の phrase_conflict:*）。
//   注記とセルの型は今のコードの文をその番の場面に当てる（コードの既定: TAKEUCHI_FORM_R13 on・NANISOTSU_BY_END_ROLE off）。
//   🔚 が支える一言の行に替わる番（turnNeedsSupport）は 🔚 の言い分にしない。PAIR_BRAIN_FIRST_WIDE（12/26 10:15 から pct:50）の後の番は
//   型を見せたか分からない＝型の言い分にせず数だけ出す。CLOSER_COMMIT_RULE_FIRST_ONLY は env だけで読めない＝外れたかもしれない全力は言い分にしない。
// 2026-12-26 作業員W1（#1833 ①「どのナレッジ id」・竹内さん「昔の入ってるルールとか…変に入ってしまってる」）:
//   書き手の出所を、その番の生成に入ったナレッジで分ける（scripts/lib/knowledge-phrase.ts・試験 scripts/lib/__tests__/knowledge-phrase.test.ts・
//   quality_daily の phrase_knowledge:*）。ナレッジ id は控えに無いが、generate-reply が生成ごとに knowledge_apply_log へ同じ時刻で入れる束
//   （7/07 から全部ある）を、1つ前の返信の控えの行より後・その番の控えの時刻まで（最大24時間＝本番のナレッジの評価と同じ窓）の一番新しい束として時刻で結ぶ（近似・束の無い番と遅れは数で出す）。
//   ナレッジの本文は読むだけ（出力は id の頭8字・分類・数だけ）。手本 id は控えにも記録にも無い＝数えられない（台帳 #1836）。
//   上位のナレッジ（句ごとに10本）には、今の状態（rejected＝今は引かれない＝直し済み）・作った月・出所の例を送った人（takeuchi／staff／unknown／none。
//   ±15分の一番近いこちらの送信の staff_writer・名前は出さない）を付ける（竹内さんの送信から学んだ物か従業員の直しから学んだ物か＝10/08 の決め staff-writer-knowledge-sql と同じ見方）。
//
// 使い方:
//   npx tsx --env-file=.env.local scripts/phrase-source-count.ts [--from=2026-07-11] [--days=N] [--all-staff] [--sample=N] [--write]
//   既定: 7/11 から今まで・竹内さんの番だけ・書かない（数を出すだけ）
//   --days=N     直近 N 日だけ（昼は 14 日までの下見だけ・全部の番の読みは重いので夜）
//   --all-staff  竹内さん以外の番も（scope=all）
//   --sample=N   番ごとの報告を N 件（鍵と数だけ・id は頭8字）
//   --write      quality_daily に phrase_*（scope=takeuchi か all・day＝晩の鍵）。22〜8時だけ（昼は断る）
//   出力: <exam-cache>/phrase-source/<day>-<scope>.json（鍵と数だけ・本文なし）
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { PAIR_MATRIX, normalizeCustomerText } from "../app/lib/reply-context";
import { isAckOnlyAgree, nanisotsuNote } from "../app/lib/takeuchi-reply-form-r13";
import { resolveReplyScene } from "../app/lib/reply-scene";
import { turnNeedsSupport, type TurnContract } from "../app/lib/turn-contract";
import { aggregatePhraseReports, phraseMetricRows, phraseSourceOf, selfCheckAggregate, selfCheckPhraseReport, type ExitEditIn, type GateEditIn, type PhraseTurnIn, type TurnPhraseReport } from "./lib/phrase-source";
import { nightKeyOf } from "./lib/exam-night-jobs";
import { fetchAllRowsResult, type PageResult } from "./lib/fetch-all-rows";
import { aggregateNani, naniCompareOf, naniDecisionMisses, naniFirstEntranceLine, naniMetricRows, naniPsCondLine, naniSummaryLine, selfCheckNani } from "./lib/nanisotsu-compare";
import { aggregateHandEdits, handEditRank, handMetricRows, selfCheckHandEdits } from "./lib/phrase-hand-edit";
import { aggregateConflicts, conflictMetricRows, conflictSummaryLine, instructionConflictOf, nanisotsuNoteLean, selfCheckConflicts, shownCellExample, topConflictKeys } from "./lib/instruction-conflict";
import { K_PHRASE_IDS, aggregateKnowledge, batchWindowOf, knowledgeMetricRows, knowledgePhraseLine, knowledgeSummaryLine, latestBatchOf, selfCheckKnowledge, topKnowledgeIds, topKnowledgeItems, type KnowledgeTurnIn, type PickedBatch } from "./lib/knowledge-phrase";

/** PAIR_BRAIN_FIRST_WIDE を pct:50 にした時刻（rollout_overrides 12/26 10:15 JST）。この後の番は型を見せたか会話ごとに分かれる */
const PAIR_BRAIN_FIRST_WIDE_FROM_MS = Date.parse("2026-12-26T01:15:00.000Z");

const args = process.argv.slice(2);
const arg = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => args.includes(`--${k}`);
const FROM = arg("from") ?? "2026-07-11";
const DAYS = Number(arg("days") ?? 0);
const ALL_STAFF = has("all-staff");
const SAMPLE = Number(arg("sample") ?? 0);
/** 手の直しの「直近」の始まりの月（YYYY-MM・既定は先月） */
const HAND_RECENT_FROM = arg("hand-recent-from");
const WRITE = has("write");
const SOURCE = "phrase-source-count";
const OUT_DIR = arg("out-dir") ?? join(process.cwd(), "..", "..", "exam-cache", "phrase-source");
const REPLY_SOURCES = ["line_reply", "rag_excluded", "pii_excluded"];

type Row = {
  id: string; conversation_id: string | null; created_at: string; ai_draft: string | null; sent_reply: string | null; aix_action: string | null;
  g: PhraseTurnIn["greeting"]; c: PhraseTurnIn["closer"]; pp: Record<string, unknown> | null; cell: string | null;
  /** 食い違いの型の数えに使う（読むだけ・本文は書かない）: お客様の文・送った件数・お客様の返しの種類・ブレインの番の取り決め */
  cm: string | null; psc: unknown; tpc: string | null; tc: unknown;
};

const jstHour = (ms: number) => new Date(ms + 9 * 3_600_000).getUTCHours();
/** 全部の番の読みと書き込みは夜だけ（22〜8時） */
function nightWindow(ms: number): boolean { const h = jstHour(ms); return h >= 22 || h < 8; }

function hintsOf(cell: string | null): Array<{ key: string; text: string }> {
  if (!cell) return [];
  const rule = PAIR_MATRIX.find((r) => r.id === cell);
  if (!rule) return [];
  const out: Array<{ key: string; text: string }> = [];
  if (rule.example) out.push({ key: `cell_example.${cell}`, text: rule.example });
  if (rule.exampleBySent?.none) out.push({ key: `cell_example_none.${cell}`, text: rule.exampleBySent.none });
  if (rule.exampleBySent?.sent) out.push({ key: `cell_example_sent.${cell}`, text: rule.exampleBySent.sent });
  return out;
}

function turnOf(r: Row): PhraseTurnIn {
  const pp = r.pp && typeof r.pp === "object" ? r.pp : null;
  const raw = pp && Array.isArray(pp.rawGen) ? (pp.rawGen as unknown[]).filter((x): x is string => typeof x === "string") : null;
  // 出口の控えの鍵が無い（10/14 より前）＝ undefined・鍵はあるが null（何も変えていない）＝ null
  const ee = pp && "exitEdits" in pp ? (pp.exitEdits as ExitEditIn[] | null) : undefined;
  const ge = pp && Array.isArray(pp.gateEdits) ? (pp.gateEdits as GateEditIn[]) : null;
  return {
    draft: String(r.ai_draft ?? ""), sent: String(r.sent_reply ?? ""),
    rawGen: raw, exitEdits: ee, gateEdits: ge, greeting: r.g ?? null, closer: r.c ?? null, cell: r.cell ?? null, hints: hintsOf(r.cell ?? null),
  };
}

async function main(): Promise<void> {
  const now = Date.now();
  if (WRITE && !nightWindow(now)) { console.error("--write は 22〜8時だけ（昼は全部の番を読まない・書かない）"); process.exit(2); }
  if (!nightWindow(now) && (DAYS <= 0 || DAYS > 14)) { console.error("昼は --days=14 までの下見だけ（全部の番は夜に読む）"); process.exit(2); }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）"); process.exit(2); }
  const sb = createClient(url, key);
  const day = nightKeyOf(now);
  const to = new Date(now).toISOString();
  const from = DAYS > 0 ? new Date(now - DAYS * 86_400_000).toISOString() : new Date(`${FROM}T00:00:00+09:00`).toISOString();
  console.log(`読む期間: ${from.slice(0, 10)} 〜 ${to.slice(0, 10)}・${ALL_STAFF ? "全スタッフ" : "竹内さんの番"}`);

  const rows: Row[] = [];
  for (let off = 0; ; off += 200) {
    const { data, error } = await sb.from("ai_reply_examples")
      .select("id, conversation_id, created_at, ai_draft, sent_reply, aix_action, g:reply_context_snapshot->greeting, c:reply_context_snapshot->closer, pp:reply_context_snapshot->postprocess, cell:reply_context_snapshot->turnPair->>ruleId, cm:customer_message, psc:reply_context_snapshot->ledger->facts->propertiesSentCount, tpc:reply_context_snapshot->turnPair->>customer, tc:reply_context_snapshot->turnContract")
      .gte("created_at", from).lt("created_at", to).in("entry_source", REPLY_SOURCES).not("ai_draft", "is", null).not("sent_reply", "is", null)
      .order("created_at", { ascending: true }).order("id", { ascending: true }).range(off, off + 199); // 同じ時刻の行が頁の境で重なる／抜けないよう id でも並べる
    if (error) { console.error("読めない:", error.message); process.exit(1); }
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < 200) break;
  }
  const turns = rows.filter((r) => r.conversation_id && !isTestConversation(r.conversation_id) && !(r.aix_action ?? "").trim() && String(r.ai_draft).trim() && String(r.sent_reply).trim());

  // 送り手（±15分の一番近いスタッフの送信の staff_writer）と、初回か（何卒の比べ・出口が触らない番）を決めるこちらの送信の時刻
  const writerOf = new Map<string, Array<{ at: number; w: string }>>();
  const convs = [...new Set(turns.map((r) => r.conversation_id as string))];
  {
    const toPad = new Date(now + 3_600_000).toISOString();
    for (let i = 0; i < convs.length; i += 40) {
      const chunk = convs.slice(i, i + 40);
      // 2026-12-26 統括役（読みの上限の見張り）: .limit(20000) は1回 1,000行で黙って切れ、竹内さんの番を数え落とす→頁で全部読む
      const { data, error } = await fetchAllRowsResult<{ conversation_id: string; created_at: string; staff_writer: string | null }>((a, b) => sb.from("messages").select("conversation_id, created_at, staff_writer").in("conversation_id", chunk).neq("sender", "customer").gte("created_at", from).lt("created_at", toPad).order("created_at").order("id").range(a, b) as unknown as PromiseLike<PageResult<{ conversation_id: string; created_at: string; staff_writer: string | null }>>, { label: "messages" });
      if (error) { console.error("送り手が読めない:", error.message); process.exit(1); }
      for (const m of (data ?? []) as Array<{ conversation_id: string; created_at: string; staff_writer: string | null }>) {
        const a = writerOf.get(m.conversation_id) ?? []; a.push({ at: Date.parse(m.created_at), w: String(m.staff_writer ?? "") }); writerOf.set(m.conversation_id, a);
      }
    }
  }
  // 読む期間より前にこちらの送信がある会話（会話ごとに1行だけ読む・8本ずつ）＝その会話の番は初回でない
  const staffBefore = new Set<string>();
  for (let i = 0; i < convs.length; i += 8) {
    const chunk = convs.slice(i, i + 8);
    const res = await Promise.all(chunk.map((cid) => sb.from("messages").select("conversation_id").eq("conversation_id", cid).neq("sender", "customer").lt("created_at", from).limit(1)));
    for (let j = 0; j < res.length; j++) {
      const x = res[j];
      if (x.error) { console.error("前の送信が読めない:", x.error.message); process.exit(1); }
      if ((x.data ?? []).length) staffBefore.add(chunk[j]);
    }
  }
  /** 初回＝その番の1分より前にこちらの送信が無い（番の送信は控えの約3〜7秒前・分けて送る吹き出しも1分に入る）・読む期間より前にも無い */
  const firstContactOf = (conv: string, at: string): boolean => {
    if (staffBefore.has(conv)) return false;
    const t0 = Date.parse(at) - 60_000;
    return !(writerOf.get(conv) ?? []).some((x) => x.at < t0);
  };
  const nearest = (conv: string, at: string) => {
    const t0 = Date.parse(at); let best: { d: number; w: string } | null = null;
    for (const x of writerOf.get(conv) ?? []) { const d = Math.abs(x.at - t0); if (d <= 15 * 60_000 && (!best || d < best.d)) best = { d, w: x.w }; }
    return best?.w ?? "";
  };
  const picked = ALL_STAFF ? turns : turns.filter((r) => nearest(r.conversation_id as string, r.created_at) === "takeuchi");
  console.log(`返信の番 ${turns.length}（テストの会話・AIX を除く）・数える番 ${picked.length}`);

  const reports: TurnPhraseReport[] = [];
  const problems = new Map<string, number>();
  const samples: Array<{ id8: string; at: string; report: TurnPhraseReport }> = [];
  for (const r of picked) {
    const rep = phraseSourceOf(turnOf(r));
    for (const p of [...rep.problems, ...selfCheckPhraseReport(rep)]) problems.set(p, (problems.get(p) ?? 0) + 1);
    reports.push(rep);
    if (samples.length < SAMPLE && rep.ok && rep.diffs.length) samples.push({ id8: r.id.slice(0, 8), at: r.created_at.slice(0, 16), report: rep });
  }
  const agg = aggregatePhraseReports(reports);
  const aggBad = selfCheckAggregate(agg);
  if (aggBad.length) { console.error("束ねの数が揃わない（書かない）:", aggBad.join(", ")); process.exit(1); }
  const leak = [...problems.keys()].filter((p) => p.startsWith("not_ascii_or_long:"));
  if (leak.length) { console.error("報告に ASCII 以外の文字（本文の欠片の恐れ・書かない）:", leak.slice(0, 5).join(", ")); process.exit(1); }
  // 何卒の比べ（今の締めの決め／NANISOTSU_BY_END_ROLE の出口を今の下書きに当てた結果 × 竹内さんの文）
  const nani = aggregateNani(picked.map((r) => naniCompareOf({
    draft: r.ai_draft, sent: r.sent_reply, closerNanisotsu: r.c?.nanisotsu, closerReason: r.c?.reason, closerKind: r.c?.kind,
    isFirstContact: firstContactOf(r.conversation_id as string, r.created_at), cell: r.cell, at: r.created_at,
    // 2026-12-29 作業員W1（#2058）: 本番の出口の控えの名前（PS_CONDITION_CHANGE の足すだけの出口が足した番＝戻しの合図「竹内さんが消して送った」を数える）
    exitNames: Array.isArray(r.pp?.exitEdits) ? (r.pp?.exitEdits as unknown[]).map((e) => (e && typeof e === "object" ? (e as { exit?: unknown }).exit : undefined)) : [],
  })));
  const naniBad = selfCheckNani(nani);
  if (naniBad.length) { console.error("何卒の比べの数が揃わない（書かない）:", naniBad.join(", ")); process.exit(1); }
  // 食い違いの型（同じ番の指示どうし・指示と出口が同じ句で逆を言う）。注記・型は今のコードの文をその番の場面に当てる（呼ぶ所は generate-reply と同じ関数）
  let exampleMaybeHidden = 0, supportCloser = 0;
  const confTurns = picked.map((r) => {
    const first = firstContactOf(r.conversation_id as string, r.created_at);
    const customerText = String(r.cm ?? "");
    const ackOnly = isAckOnlyAgree(customerText);
    const support = turnNeedsSupport(r.tc && typeof r.tc === "object" ? (r.tc as TurnContract) : null);
    if (support) supportCloser++;
    const closer = support ? null : r.c; // 🔚 は支える一言の行に替わる（締めの決めの言い分は書き手に届いていない）
    const note = nanisotsuNote({ scene: resolveReplyScene({ customerText }).scene, isFirstContact: first, ackOnly }, {}); // コードの既定（R13 on・END_ROLE off）
    const rule = r.cell ? (PAIR_MATRIX.find((x) => x.id === r.cell) ?? null) : null;
    const hidden = !!rule && Date.parse(r.created_at) >= PAIR_BRAIN_FIRST_WIDE_FROM_MS;
    if (hidden) exampleMaybeHidden++;
    const example = hidden ? null : shownCellExample(rule, { propertiesSentCount: r.psc, customerNorm: normalizeCustomerText(customerText) });
    return instructionConflictOf({
      draft: r.ai_draft, sent: r.sent_reply, isFirstContact: first,
      noteLean: nanisotsuNoteLean(note, closer?.kind ?? null), ackNote: ackOnly,
      greeting: r.g ?? null, closer: closer ?? null, example,
      exampleCommitMaybeStripped: r.tpc === "condition_change" && !first,
      exitEdits: r.pp && typeof r.pp === "object" ? (r.pp as { exitEdits?: unknown }).exitEdits : undefined,
    });
  });
  const conf = aggregateConflicts(confTurns);
  const confBad = selfCheckConflicts(conf);
  if (confBad.length) { console.error("食い違いの型の数が揃わない（書かない）:", confBad.slice(0, 8).join(", ")); process.exit(1); }
  // 2026-12-26 作業員W1（#1833・統括役の頼み「句の型を竹内さんが下書きを手で直した番の数で並べ直す・全部と11〜12月」）: 句ごと・食い違いの鍵ごとの手の直し
  const handFrom = HAND_RECENT_FROM ?? (() => { const d = new Date(now + 9 * 3_600_000); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
  const hand = aggregateHandEdits(picked.map((r, j) => ({ report: reports[j], hits: confTurns[j].ok ? confTurns[j].hits : null, at: r.created_at })), { recentFrom: handFrom });
  const handBad = selfCheckHandEdits(hand);
  if (handBad.length) { console.error("手の直しの数が揃わない（書かない）:", handBad.slice(0, 8).join(", ")); process.exit(1); }

  // ナレッジ（その番の生成に入った束・knowledge_apply_log source=generate_reply）: 1つ前の返信の控えの行より後・その番の控えの時刻まで（最大24時間）の一番新しい束。
  // 番ごとに1回・新しい順に BATCH_READ_LIMIT 行まで（束は 13〜29行・読めた行が全部1つの束なら切れたかもしれない＝数える）。本文は読むだけ（出さない・書かない）
  const BATCH_READ_LIMIT = 200;
  const rowTimes = new Map<string, number[]>();
  for (const r of turns) { const a = rowTimes.get(r.conversation_id as string) ?? []; a.push(Date.parse(r.created_at)); rowTimes.set(r.conversation_id as string, a); }
  const prevRowAt = (conv: string, at: number): number | null => {
    let best: number | null = null;
    for (const x of rowTimes.get(conv) ?? []) if (x < at - 1000 && (best === null || x > best)) best = x;
    return best;
  };
  const readBatch = async (r: Row): Promise<PickedBatch | null> => {
    const at = Date.parse(r.created_at);
    const w = batchWindowOf(prevRowAt(r.conversation_id as string, at), at);
    if (!w) return null;
    const { data, error } = await sb.from("knowledge_apply_log").select("knowledge_id, applied_at")
      .eq("conversation_id", r.conversation_id as string).eq("source", "generate_reply")
      .gt("applied_at", new Date(w.lo).toISOString()).lte("applied_at", new Date(w.hi).toISOString())
      .order("applied_at", { ascending: false }).limit(BATCH_READ_LIMIT);
    if (error) throw new Error(`ナレッジの束が読めない: ${error.message}`);
    return latestBatchOf((data ?? []) as Array<{ knowledge_id: string; applied_at: string }>, { lo: w.lo, hi: w.hi, limit: BATCH_READ_LIMIT });
  };
  const batches: Array<PickedBatch | null> = [];
  for (let i = 0; i < picked.length; i += 8) {
    const part = await Promise.all(picked.slice(i, i + 8).map((r, j) => (reports[i + j].ok ? readBatch(r) : Promise.resolve(null))));
    batches.push(...part);
  }
  const kIds = [...new Set(batches.flatMap((b) => b?.ids ?? []))];
  const kBody = new Map<string, { category: string | null; content: string | null; status: string | null; createdAt: string | null; exampleId: string | null }>();
  for (let i = 0; i < kIds.length; i += 100) {
    const chunk = kIds.slice(i, i + 100);
    const { data, error } = await sb.from("ai_reply_knowledge").select("id, category, content, hypothesis_status, created_at, source_example_id").in("id", chunk);
    if (error) { console.error("ナレッジの本文が読めない:", error.message); process.exit(1); }
    for (const k of (data ?? []) as Array<{ id: string; category: string | null; content: string | null; hypothesis_status: string | null; created_at: string | null; source_example_id: string | null }>) {
      kBody.set(String(k.id).toLowerCase(), { category: k.category, content: k.content, status: k.hypothesis_status, createdAt: k.created_at, exampleId: k.source_example_id });
    }
  }
  const kTurns: KnowledgeTurnIn[] = picked.map((_, j) => {
    const b = batches[j];
    return { report: reports[j], applied: b && b.ids.length ? b.ids.map((id) => { const k = kBody.get(id); return { id, category: k?.category ?? null, content: k?.content ?? null, status: k?.status ?? null, createdAt: k?.createdAt ?? null }; }) : null };
  });
  const kAgg = aggregateKnowledge(kTurns);
  const kBad = selfCheckKnowledge(kAgg);
  if (kBad.length) { console.error("ナレッジの数が揃わない（書かない）:", kBad.slice(0, 8).join(", ")); process.exit(1); }
  // 上位のナレッジ（句ごとに10本）の出所の例を送った人（±15分の一番近いこちらの送信の staff_writer・出すのは takeuchi／staff／unknown／none だけ・名前は出さない）
  const topIds = topKnowledgeIds(kAgg, 10);
  const exIds = [...new Set(topIds.map((id) => kBody.get(id)?.exampleId).filter((x): x is string => typeof x === "string" && !!x))];
  const exRow = new Map<string, { conv: string; at: number }>();
  for (let i = 0; i < exIds.length; i += 100) {
    const { data, error } = await sb.from("ai_reply_examples").select("id, conversation_id, created_at").in("id", exIds.slice(i, i + 100));
    if (error) { console.error("出所の例が読めない:", error.message); process.exit(1); }
    for (const e of (data ?? []) as Array<{ id: string; conversation_id: string | null; created_at: string }>) if (e.conversation_id) exRow.set(e.id, { conv: e.conversation_id, at: Date.parse(e.created_at) });
  }
  const exWriter = new Map<string, string>();
  const exList = [...exRow.entries()];
  for (let i = 0; i < exList.length; i += 8) {
    await Promise.all(exList.slice(i, i + 8).map(async ([exId, e]) => {
      const { data, error } = await sb.from("messages").select("created_at, staff_writer").eq("conversation_id", e.conv).neq("sender", "customer")
        .gte("created_at", new Date(e.at - 15 * 60_000).toISOString()).lte("created_at", new Date(e.at + 15 * 60_000).toISOString()).order("created_at").limit(200);
      if (error) throw new Error(`出所の例の送り手が読めない: ${error.message}`);
      let best: { d: number; w: string } | null = null;
      for (const m of (data ?? []) as Array<{ created_at: string; staff_writer: string | null }>) { const d = Math.abs(Date.parse(m.created_at) - e.at); if (!best || d < best.d) best = { d, w: String(m.staff_writer ?? "") }; }
      exWriter.set(exId, !best || !best.w ? "unknown" : best.w === "takeuchi" ? "takeuchi" : "staff");
    }));
  }
  const kWriterOf = (id: string): string => { const ex = kBody.get(id)?.exampleId; return !ex ? "none" : exWriter.get(ex) ?? "unknown"; };
  const lags = picked.flatMap((r, j) => { const b = batches[j]; return b && b.ids.length && b.at !== null ? [(Date.parse(r.created_at) - b.at) / 60_000] : []; }).sort((x, y) => x - y);
  const q = (p: number) => (lags.length ? +lags[Math.min(lags.length - 1, Math.floor(p * lags.length))].toFixed(1) : 0);
  const kExtra = {
    lagMedianMin: q(0.5), lagP90Min: q(0.9), lagOver6h: lags.filter((x) => x > 360).length,
    maybeCut: batches.filter((b) => b?.maybeCut).length, badLogRows: batches.reduce((t, b) => t + (b?.bad ?? 0), 0),
    multiStamp: batches.filter((b) => (b?.stamps ?? 0) > 1).length, idsWithoutBody: kIds.filter((id) => !kBody.has(id)).length,
    topIds: topIds.length, topRejected: topIds.filter((id) => kBody.get(id)?.status === "rejected").length,
    topByTakeuchi: topIds.filter((id) => kWriterOf(id) === "takeuchi").length, topByStaff: topIds.filter((id) => kWriterOf(id) === "staff").length,
    topWriterUnknown: topIds.filter((id) => kWriterOf(id) === "unknown").length, topNoExample: topIds.filter((id) => kWriterOf(id) === "none").length,
  };

  // 画面に出す（鍵と数だけ）
  const top = (o: Record<string, number>, n: number) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
  console.log(`\n番 ${agg.turns}・控え ${JSON.stringify(agg.trace)}・直し ${JSON.stringify(agg.edit)}・飛ばした ${JSON.stringify(agg.skipped)}`);
  console.log("\n句（AI だけ／竹内さんだけ／両方）:");
  for (const [id, p] of Object.entries(agg.phrases)) if (p.ai_only + p.tk_only) console.log(`  ${id.padEnd(18)} AI だけ ${String(p.ai_only).padStart(4)}  竹内さんだけ ${String(p.tk_only).padStart(4)}  両方 ${String(p.both).padStart(4)}`);
  console.log("\n句の出所（上位 30）:"); for (const [k, v] of top(agg.src, 30)) console.log(`  ${String(v).padStart(4)}  ${k}`);
  console.log("\n出口の理由（上位 20）:"); for (const [k, v] of top(agg.srcWhy, 20)) console.log(`  ${String(v).padStart(4)}  ${k}`);
  console.log("\n句を決めた決まり（上位 20）:"); for (const [k, v] of top(agg.srcDecision, 20)) console.log(`  ${String(v).padStart(4)}  ${k}`);
  console.log("\n決めと竹内さんの文の当たり（番 5 以上・当たりの低い順）:");
  for (const [k, v] of Object.entries(agg.decisions).filter(([, x]) => x.n >= 5).sort((a, b) => a[1].agree / a[1].n - b[1].agree / b[1].n).slice(0, 20)) console.log(`  ${(100 * v.agree / v.n).toFixed(0).padStart(3)}%  ${String(v.agree).padStart(3)}/${String(v.n).padEnd(4)} ${k}`);
  console.log("\n開口語（決め|AI|竹内さん・上位 15）:"); for (const [k, v] of top(agg.opener, 15)) console.log(`  ${String(v).padStart(4)}  ${k}`);
  console.log("\n中身の文（上位 15）:"); for (const [k, v] of top(agg.sentences, 15)) console.log(`  ${String(v).padStart(4)}  ${k}`);
  console.log("\n手がかり（上位 10）:"); for (const [k, v] of top(agg.hints, 10)) console.log(`  ${String(v).padStart(4)}  ${k}`);
  console.log(`\n${naniSummaryLine(nani)}（決めのある番 ${nani.decided}・初回 ${nani.first}・お手数 ${nani.task}・決めの無い番も入れた全部 ${nani.all.n}: 今の下書き ${nani.all.draftFit}・on ${nani.all.onFit}・悪くなる ${nani.all.worse}）`);
  console.log("何卒の比べ（終わり方の道ごと: 番・竹内さんが付けた・今の決めが当たり・今の下書き・on・良くなる・悪くなる）:");
  for (const [k, f] of Object.entries(nani.roles).sort((a, b) => b[1].n - a[1].n)) console.log(`  ${k.padEnd(16)} ${String(f.n).padStart(4)}  付けた ${String(f.tk).padStart(4)}  今 ${String(f.nowFit).padStart(4)}  下書き ${String(f.draftFit).padStart(4)}  on ${String(f.onFit).padStart(4)}  +${f.better} -${f.worse}`);
  console.log("何卒の比べ（締めの決めの理由ごと・番 5 以上: 番・決めが付けると言った・今の決めが当たり・on）:");
  for (const [k, f] of Object.entries(nani.reasons).filter(([, x]) => x.n >= 5).sort((a, b) => b[1].n - a[1].n)) console.log(`  ${String(f.n).padStart(4)}  付ける ${String(f.nowTrue).padStart(4)}  今 ${String(f.nowFit).padStart(4)}  on ${String(f.onFit).padStart(4)}  ${k}`);
  console.log("今の決めが竹内さんと食い違う型（初回か.締めの決めの理由.セル・外れの多い順 5つ: 外れ/番・決めが付けると言った・竹内さんが付けた・今の下書き・on）:");
  for (const m of naniDecisionMisses(nani, 5)) console.log(`  ${String(m.miss).padStart(4)}/${String(m.n).padEnd(4)} 付ける ${String(m.nowTrue).padStart(3)}  付けた ${String(m.tk).padStart(3)}  下書き ${String(m.draftFit).padStart(3)}  on ${String(m.onFit).padStart(3)}  ${m.key}`);
  if (Object.keys(nani.problems).length) console.log(`何卒の比べの入力の点検: ${JSON.stringify(nani.problems)}`);
  // 2026-12-26 作業員W1（#1833・NANISOTSU_FIRST_ENTRANCE）: 初回の入口を on にした時の決め・下書きの見込み・竹内さんの手の直し（月ごと）
  console.log(naniFirstEntranceLine(nani));
  console.log(naniPsCondLine(nani)); // 2026-12-29 作業員W1（#2058・NANISOTSU_END_ROLE_PS_COND）: 足すだけの出口の見込みと、on の後の戻しの合図
  console.log("  月ごと（番・今の決め→on・今の下書き→見込み・変える番・手で足した・手で外した・付けずに送った）:");
  for (const [k, m] of Object.entries(nani.feMonths).sort((x, y) => (x[0] < y[0] ? -1 : 1))) console.log(`  ${k.padEnd(7)} ${String(m.n).padStart(4)}  決め ${m.baseNowFit}→${m.nowFit}  下書き ${m.baseDraftFit}→${m.draftFit}  変える ${m.changed}  足した ${m.agree}  外した ${m.against}/${m.draftYes}  付けず ${m.notAdded}（そのまま ${m.notAddedSame}）`);
  console.log(`\n${conflictSummaryLine(conf)}`);
  console.log(`  （どれかの句: 指示どうし ${conf.anyInst}・指示と出口 ${conf.anyExit}／🔚 が支える一言に替わった番 ${supportCloser}・型を見せたか分からない番 ${exampleMaybeHidden}${Object.keys(conf.unknown).length ? `・言い分にしなかった ${JSON.stringify(conf.unknown)}` : ""}）`);
  const sideLine = (k: { tkA: number; tkB: number; tkNone: number; draftA: number; draftB: number; draftNone: number }) => `竹内さん 左 ${k.tkA}・右 ${k.tkB}${k.tkNone ? `・どちらでも無い ${k.tkNone}` : ""}／下書き 左 ${k.draftA}・右 ${k.draftB}${k.draftNone ? `・どちらでも無い ${k.draftNone}` : ""}`;
  console.log("食い違いの型（指示どうし・多い順 8つ・鍵は 句.左の出所_値~右の出所_値）:");
  for (const k of topConflictKeys(conf, "inst")) console.log(`  ${String(k.n).padStart(4)}  ${k.key}  ${sideLine(k)}`);
  console.log("食い違いの型（指示と出口・多い順 8つ）:");
  for (const k of topConflictKeys(conf, "exit")) console.log(`  ${String(k.n).padStart(4)}  ${k.key}  ${sideLine(k)}`);
  if (Object.keys(conf.problems).length) console.log(`食い違いの型の入力の点検: ${JSON.stringify(conf.problems)}`);
  const handRow = (r: ReturnType<typeof handEditRank>[number]) => `${String(r.hand).padStart(4)}  直近 ${String(r.recentHand).padStart(3)}  書き直し ${String(r.rewrite).padStart(3)}  ${r.added !== undefined ? `足した ${r.added}・外した ${r.removed}（直近 ${r.recentAdded}・${r.recentRemoved}）` : `向き ${JSON.stringify(r.moves)}`}  ${r.key}`;
  console.log(`\n竹内さんが下書きを手で直した番（light・heavy）${hand.edited}/${hand.turns}（書き直し ${hand.rewritten}）・直近 ${handFrom}〜 ${hand.recentEdited}/${hand.recentTurns}（書き直し ${hand.recentRewritten}）`);
  console.log("句の型を手の直しの数で（全部の多い順・食い違いの鍵も混ぜる 16）:");
  for (const r of handEditRank(hand, "all", { withConflicts: true, top: 16 })) console.log(`  ${handRow(r)}`);
  console.log(`句の型を手の直しの数で（直近 ${handFrom}〜 の多い順 16）:`);
  for (const r of handEditRank(hand, "recent", { withConflicts: true, top: 16 })) console.log(`  ${handRow(r)}`);
  if (Object.keys(hand.problems).length) console.log(`手の直しの入力の点検: ${JSON.stringify(hand.problems)}`);
  console.log(`\n${knowledgeSummaryLine(kAgg)}（遅れ 中央 ${kExtra.lagMedianMin}分・9割 ${kExtra.lagP90Min}分・6時間より前 ${kExtra.lagOver6h}／束が切れたかも ${kExtra.maybeCut}・時刻が2つの束 ${kExtra.multiStamp}・本文の無い id ${kExtra.idsWithoutBody}／上位 ${kExtra.topIds} 本: 今は rejected ${kExtra.topRejected}・出所の例を送った人 竹内さん ${kExtra.topByTakeuchi}・従業員 ${kExtra.topByStaff}・不明 ${kExtra.topWriterUnknown}・例なし ${kExtra.topNoExample}${Object.keys(kAgg.problems).length ? `・入力の点検 ${JSON.stringify(kAgg.problems)}` : ""}）`);
  console.log("句ごと（その句を書いたナレッジが入った番／入っていない番・入った番の AI だけの多い順・id は頭8字）:");
  for (const p of [...K_PHRASE_IDS].sort((x, y) => kAgg.phrases[y].mention.aiOnly - kAgg.phrases[x].mention.aiOnly)) {
    const s = kAgg.phrases[p];
    if (!s.mention.n && !s.noMention.aiOnly && !s.noMention.tkOnly) continue;
    console.log(`  ${knowledgePhraseLine(kAgg, p, 5, kWriterOf)}`);
  }
  if (problems.size) console.log(`\n入力と報告の点検: ${JSON.stringify(Object.fromEntries(problems))}`);
  for (const s of samples) console.log(`\n[例] ${s.id8} ${s.at} ${JSON.stringify({ trace: s.report.trace, lineage: s.report.lineage, edit: s.report.edit, opener: s.report.opener, diffs: s.report.diffs })}`);

  const scope = ALL_STAFF ? "all" : "takeuchi";
  mkdirSync(OUT_DIR, { recursive: true });
  const outF = join(OUT_DIR, `${day}-${scope}${DAYS > 0 ? `-d${DAYS}` : ""}.json`);
  const knowledge = {
    turns: kAgg.turns, withBatch: kAgg.withBatch, noBatch: kAgg.noBatch, appliedRows: kAgg.appliedRows, missingContent: kAgg.missingContent,
    distinctItems: kAgg.distinctItems, mentionItems: kAgg.mentionItems, skipped: kAgg.skipped, problems: kAgg.problems, ...kExtra,
    phrases: Object.fromEntries(K_PHRASE_IDS.map((p) => {
      const s = kAgg.phrases[p];
      return [p, { mention: s.mention, noMention: s.noMention, posTurns: s.posTurns, negTurns: s.negTurns, writerAiOnlyPos: s.writerAiOnlyPos, posActiveTurns: s.posActiveTurns, writerAiOnlyPosActive: s.writerAiOnlyPosActive, aiOnlyNeg: s.aiOnlyNeg, tkOnlyNeg: s.tkOnlyNeg, items: Object.keys(s.items).length, top: topKnowledgeItems(s, 10, kWriterOf) }];
    })),
  };
  writeFileSync(outF, JSON.stringify({ day, scope, from, to, turns: agg.turns, problems: Object.fromEntries(problems), aggregate: agg, nanisotsu: nani, conflicts: { ...conf, supportCloser, exampleMaybeHidden }, knowledge }, null, 1));
  console.log(`\n書いた: ${outF}`);

  if (!WRITE) { console.log("（quality_daily には書かない: --write で・22〜8時だけ）"); return; }
  const confRows = conflictMetricRows(conf).map((m) => (m.metric === "phrase_conflict:turns" ? { ...m, detail: { ...m.detail, supportCloser, exampleMaybeHidden } } : m));
  const metricRows = [...phraseMetricRows(agg), ...naniMetricRows(nani), ...confRows, ...handMetricRows(hand), ...knowledgeMetricRows(kAgg, kExtra, kWriterOf)].map((m) => ({ day, metric: m.metric, scope, value: m.value, n: m.n, source: SOURCE, detail: { ...m.detail, from: from.slice(0, 10), days: DAYS || null } }));
  for (let i = 0; i < metricRows.length; i += 200) {
    const { error } = await sb.from("quality_daily").upsert(metricRows.slice(i, i + 200), { onConflict: "day,metric,scope" });
    if (error) { console.error("書けない:", error.message); process.exit(1); }
  }
  console.log(`quality_daily へ ${metricRows.length}行（day ${day}・scope ${scope}）`);
}

// 2026-12-29 作業員W1（#1833・晩の鎖に入る・統括役 12/29「終わりは process.exitCode に」＝書いた後の 0xC0000409 を避ける）: 止まった時も exitCode で返す
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
