// scripts/phrase-source-count.ts — 竹内さんの全部の送信（7/11〜）と AI の下書きの対で、句の出所（どの決め・どの出口・書き手）を数える（#1833 ②・LLM 0）
//
// 2026-12-26 作業員W1（台帳 #1833・竹内さん 12/26 15時台「かしこまりましたとか、なんか昔の入ってるルールとか…途中で変なもの入ってきたりとか、
//   そういうところの根本的なところを見つけて、根本的に改善」・統括役の頼み ②「竹内さんの全部の送信（7/11〜）と AI の下書きの対で、
//   AI だけが書いた句・竹内さんだけが書いた句を集め、出所ごとに数えて quality_daily へ」）
//   句の出所の決め方は scripts/lib/phrase-source.ts（純関数・試験 scripts/lib/__tests__/phrase-source.test.ts）。
//   ここは読むだけ: ai_reply_examples（返信の欄の番・AIX を除く・直さずに送った番も分母に入れる）と messages.staff_writer（±15分の一番近い送り手）。
//   手がかり（hints）はセルの手本の文（reply-context PAIR_MATRIX の example・今のコードの版＝その番の時の文と違うことがある）だけ。
//   書き手に見せた手本 id・ナレッジ id は控えに無い＝数えられない（控えに載せるのが先・台帳の子へ）。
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
import { PAIR_MATRIX } from "../app/lib/reply-context";
import { aggregatePhraseReports, phraseMetricRows, phraseSourceOf, selfCheckAggregate, selfCheckPhraseReport, type ExitEditIn, type GateEditIn, type PhraseTurnIn, type TurnPhraseReport } from "./lib/phrase-source";
import { nightKeyOf } from "./lib/exam-night-jobs";
import { fetchAllRowsResult, type PageResult } from "./lib/fetch-all-rows";

const args = process.argv.slice(2);
const arg = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => args.includes(`--${k}`);
const FROM = arg("from") ?? "2026-07-11";
const DAYS = Number(arg("days") ?? 0);
const ALL_STAFF = has("all-staff");
const SAMPLE = Number(arg("sample") ?? 0);
const WRITE = has("write");
const SOURCE = "phrase-source-count";
const OUT_DIR = arg("out-dir") ?? join(process.cwd(), "..", "..", "exam-cache", "phrase-source");
const REPLY_SOURCES = ["line_reply", "rag_excluded", "pii_excluded"];

type Row = {
  id: string; conversation_id: string | null; created_at: string; ai_draft: string | null; sent_reply: string | null; aix_action: string | null;
  g: PhraseTurnIn["greeting"]; c: PhraseTurnIn["closer"]; pp: Record<string, unknown> | null; cell: string | null;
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
      .select("id, conversation_id, created_at, ai_draft, sent_reply, aix_action, g:reply_context_snapshot->greeting, c:reply_context_snapshot->closer, pp:reply_context_snapshot->postprocess, cell:reply_context_snapshot->turnPair->>ruleId")
      .gte("created_at", from).lt("created_at", to).in("entry_source", REPLY_SOURCES).not("ai_draft", "is", null).not("sent_reply", "is", null)
      .order("created_at", { ascending: true }).range(off, off + 199);
    if (error) { console.error("読めない:", error.message); process.exit(1); }
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < 200) break;
  }
  const turns = rows.filter((r) => r.conversation_id && !isTestConversation(r.conversation_id) && !(r.aix_action ?? "").trim() && String(r.ai_draft).trim() && String(r.sent_reply).trim());

  // 送り手（±15分の一番近いスタッフの送信の staff_writer）
  const writerOf = new Map<string, Array<{ at: number; w: string }>>();
  if (!ALL_STAFF) {
    const convs = [...new Set(turns.map((r) => r.conversation_id as string))];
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
  if (problems.size) console.log(`\n入力と報告の点検: ${JSON.stringify(Object.fromEntries(problems))}`);
  for (const s of samples) console.log(`\n[例] ${s.id8} ${s.at} ${JSON.stringify({ trace: s.report.trace, lineage: s.report.lineage, edit: s.report.edit, opener: s.report.opener, diffs: s.report.diffs })}`);

  const scope = ALL_STAFF ? "all" : "takeuchi";
  mkdirSync(OUT_DIR, { recursive: true });
  const outF = join(OUT_DIR, `${day}-${scope}${DAYS > 0 ? `-d${DAYS}` : ""}.json`);
  writeFileSync(outF, JSON.stringify({ day, scope, from, to, turns: agg.turns, problems: Object.fromEntries(problems), aggregate: agg }, null, 1));
  console.log(`\n書いた: ${outF}`);

  if (!WRITE) { console.log("（quality_daily には書かない: --write で・22〜8時だけ）"); return; }
  const metricRows = phraseMetricRows(agg).map((m) => ({ day, metric: m.metric, scope, value: m.value, n: m.n, source: SOURCE, detail: { ...m.detail, from: from.slice(0, 10), days: DAYS || null } }));
  for (let i = 0; i < metricRows.length; i += 200) {
    const { error } = await sb.from("quality_daily").upsert(metricRows.slice(i, i + 200), { onConflict: "day,metric,scope" });
    if (error) { console.error("書けない:", error.message); process.exit(1); }
  }
  console.log(`quality_daily へ ${metricRows.length}行（day ${day}・scope ${scope}）`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
