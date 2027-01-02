// scripts/second-takeuchi-import.ts — 第2の竹内の表を元の表から埋める（手元の台本・LLM なし・費用 0。--thoughts の --write だけ空の考えの埋め込みで約 $0.0001）
//
// ★ 竹内さんの答えの数え方（統括役の決め 12/24・固定）: owner_questions の status='answered' かつ answer が空でない かつ answered_at がある行だけを「竹内さんの答え」に数える。
//   obsolete の行と、答えの無い answered の行は入れない（12/24 夕方で 133行）。正本は app/lib/second-takeuchi-records.ts の isOwnerAnswered。
//
// 2026-12-24 作業員W1（竹内さんの決め KB 20a19fea・6241d4b1・台帳 #1613／#1624・統括役の決め 12/24 15:42〜15:53）:
//   ①記録（takeuchi_records）・②考え（takeuchi_thoughts）・③予想（takeuchi_predictions）を埋める。毎日の分は /api/cron/second-takeuchi-data（JST 5:20）が同じ関数で回す。
//   この台本だけがすること: 記憶のファイル（このPCの feedback_*.md・fact_*.md）の取り込み・初回の全部の埋め（--all）・考えの種（--thoughts）・目読み（--peek）。
//   既定は dry（数えるだけ・書かない）。書くのは --write の時だけ。重い読みは夜だけ（22〜8時 JST・--force-day は統括役の許しがある時だけ）。
//   画面に出すのは数だけ（--peek の時だけ伏せた文を種類ごとに n 行・ファイルに残さない）。お客様の名前は伏せてから表に入れる（伏せ方は second-takeuchi-records.ts）
//
// 実行:
//   npx tsx --env-file=.env.local scripts/second-takeuchi-import.ts [--days=3 | --since=<ISO> | --all] [--until=<ISO>] [--sources=kb,op,oq,msg,turn,ex,mem]
//       [--write] [--thoughts] [--predictions] [--thoughts-only] [--predictions-only] [--memory-dir=<道>] [--no-memory] [--peek=<n>] [--json=<道>（数だけ）] [--force-day] [--coverage]
//   初回の埋め（表の DDL の後・この順＝考えは記録の id を根拠に持つ・予想の外れの考えは考えの表を引く）:
//     --all --write → --thoughts-only --write → --predictions-only --all --write
//   種類ごとの「元の数＝入った数」（12/24 夜 W1・#1635）: --coverage（--write と一緒なら書いた後に数える）。例: 埋めの後に --all --coverage
//     11種類ごとに 元（取り込みが作った行）＝入った（takeuchi_records にある行）・二重の印（op:・tc:・tx:・st2:）・元ごとの読んだ数＝作った＋印＋入れない・書き手の分からない送信（30日）。数と8字の id だけ
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  importSecondTakeuchi, importQuestionPredictions, recordIdsByOrigin, fullIdsOf, st2UnknownWriter, st2ThoughtTableState, ST2_SOURCES, type St2Source,
} from "../app/lib/second-takeuchi-import-server";
import { st2CoverageLines, st2ThoughtCoverageOf, st2ThoughtText, type St2ThoughtCoverage } from "../app/lib/second-takeuchi-coverage";
import type { MemoryFileIn } from "../app/lib/second-takeuchi-records";
import { seedThoughts, workThoughts, thoughtRows, thoughtEmbedText, isWorkThought } from "./lib/second-takeuchi-thoughts";
import { embedTexts } from "../app/lib/design-knowledge-rag-server";
import { thoughtKbHeirLine } from "../app/lib/kb-heir";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => process.argv.includes(`--${k}`);
const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
if (jstHour >= 8 && jstHour < 22 && !has("force-day")) {
  console.error(`今は JST ${jstHour}時。重い読みは 22〜8時だけ（--force-day は統括役の許しがある時だけ）`);
  process.exit(2);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
const sb = createClient(url, key, { auth: { persistSession: false } });

const write = has("write");
const sinceIso = has("all") ? "2000-01-01T00:00:00Z" : arg("since") ?? new Date(Date.now() - (Number(arg("days") ?? 3) || 3) * 86_400_000).toISOString();
if (!Number.isFinite(Date.parse(sinceIso))) { console.error(`--since が読めない: ${sinceIso}`); process.exit(1); }
const untilIso = arg("until") ?? null;
const sources = (arg("sources") ?? "").split(",").map((s) => s.trim()).filter(Boolean) as St2Source[];
const badSource = sources.filter((s) => !ST2_SOURCES.includes(s));
if (badSource.length) { console.error(`--sources に知らない物: ${badSource.join(",")}（使える物: ${ST2_SOURCES.join(",")}）`); process.exit(1); }
const peek = Number(arg("peek") ?? 0) || 0;
/** この PC の記憶の置き場（既定: ~/.claude/projects/c--Users-------sumora-ai-ui/memory） */
const memoryDir = arg("memory-dir") ?? join(homedir(), ".claude", "projects", "c--Users-------sumora-ai-ui", "memory");

/** 記憶のファイル（feedback_*.md・fact_*.md・窓の中で変わった物だけ） */
function readMemory(sinceMs: number): { files: MemoryFileIn[]; dirFound: boolean } {
  if (has("no-memory") || !existsSync(memoryDir)) return { files: [], dirFound: existsSync(memoryDir) };
  const files: MemoryFileIn[] = [];
  for (const name of readdirSync(memoryDir)) {
    if (!/^(?:feedback|fact)_.+\.md$/.test(name)) continue;
    const p = join(memoryDir, name);
    const st = statSync(p);
    if (!st.isFile() || st.mtimeMs < sinceMs) continue;
    files.push({ file: name, text: readFileSync(p, "utf8"), mtimeMs: st.mtimeMs });
  }
  return { files, dirFound: true };
}

// 2026-12-26 統括役（台帳 #1827・KB f0245bdf）: 考えの表の29本は埋め込み（embedding）が全部空だった＝ask-second-takeuchi の②が近さで並べられず、並びが表の順のままだった。
//   --write の時、埋め込みの空いている考えを埋める（名前・言い分・当たる時・当たらない時＝thoughtEmbedText・text-embedding-3-small・41本で約 $0.0001・伏せ字を通す）。
//   一度入った考えの文は書き換えない（ignoreDuplicates）ので、埋めるのは空の行だけ。
async function fillThoughtEmbeddings(): Promise<{ missing: number; filled: number; error: string | null }> {
  const { data, error } = await sb.from("takeuchi_thoughts").select("id, name, statement, when_yes, when_no").is("embedding", null).is("retired_by", null).order("id").range(0, 499);
  if (error) return { missing: 0, filled: 0, error: error.message };
  const rows = (data ?? []) as Array<{ id: string; name: string; statement: string; when_yes: string | null; when_no: string | null }>;
  if (!rows.length || !write) return { missing: rows.length, filled: 0, error: null };
  let filled = 0;
  for (let i = 0; i < rows.length; i += 50) {
    const chunk = rows.slice(i, i + 50);
    const { vectors } = await embedTexts(chunk.map((r) => thoughtEmbedText(r)));
    for (let k = 0; k < chunk.length; k++) {
      const v = vectors[k];
      if (!v) continue;
      const up = await sb.from("takeuchi_thoughts").update({ embedding: v }).eq("id", chunk[k].id).is("embedding", null);
      if (up.error) return { missing: rows.length, filled, error: up.error.message };
      filled++;
    }
  }
  return { missing: rows.length, filled, error: null };
}

async function seedThoughtsToTable(): Promise<Record<string, unknown>> {
  // お客様の番の29本＋仕事の進め方（場面 work・#1827）。workThoughts は seedThoughts に混ぜない（試験・作戦の表の写しはお客様の番だけを読む）
  const seeds = [...seedThoughts(), ...workThoughts()];
  const kb8 = [...new Set(seeds.flatMap((s) => s.kb8))], q8 = [...new Set(seeds.flatMap((s) => s.q8))];
  const [kbFull, qFull] = await Promise.all([fullIdsOf(sb, "system_design_thinking", kb8), fullIdsOf(sb, "owner_questions", q8)]);
  const recId = await recordIdsByOrigin(sb, [...[...kbFull.values()].map((u) => `kb:${u}`), ...[...qFull.values()].map((u) => `oq:${u}`)]);
  const { rows, noEvidence, badId } = thoughtRows(seeds, { kbFull, qFull, recId });
  let written = 0;
  if (write && rows.length) {
    const { data, error } = await sb.from("takeuchi_thoughts").upsert(rows, { onConflict: "id", ignoreDuplicates: true }).select("id");
    if (error) throw new Error(`takeuchi_thoughts: ${error.message}`);
    written = (data ?? []).length;
  }
  const emb = await fillThoughtEmbeddings();
  // 2026-12-26 作業員W1（#1763 (d)）: 種の数＝表に入った数（お客様の番・仕事の進め方）。毎日の回（/api/cron/second-takeuchi-data の coverage.thoughts）と同じ数え
  const table = await st2ThoughtTableState(sb);
  const coverage = st2ThoughtCoverageOf({ customer: seedThoughts().map((s) => s.id), work: workThoughts().map((s) => s.id), noEvidence, badId, table });
  return {
    seeds: seeds.length, work: seeds.filter((s) => isWorkThought(s)).length, kb8: kb8.length, kbResolved: kbFull.size, q8: q8.length, qResolved: qFull.size, evidenceRecords: recId.size,
    rows: rows.length, written, already: write ? rows.length - written : null, noEvidence, badId, embeddings: emb, coverage,
  };
}

async function main() {
  const out: Record<string, unknown> = { dry: !write, since: sinceIso, until: untilIso };
  const wantRecords = !has("thoughts-only") && !has("predictions-only");
  if (wantRecords) {
    const mem = sources.length && !sources.includes("mem") ? { files: [], dirFound: true } : readMemory(Date.parse(sinceIso));
    if (!mem.dirFound) console.warn(`記憶の置き場が無い（${memoryDir}）＝記憶は入れない`);
    const r = await importSecondTakeuchi(sb, { sinceIso, untilIso, sources: sources.length ? sources : undefined, write, memory: mem.files, budgetMs: 50 * 60_000, peek, coverage: has("coverage") });
    const { peeks, ...counts } = r;
    out.records = counts;
    console.log(`①記録: ${write ? "書いた" : "dry（書かない）"} 作った ${Object.values(r.built).reduce((a, b) => a + (b ?? 0), 0)}行（${Object.entries(r.built).map(([k, v]) => `${k} ${v}`).join("・")}）` +
      `${write ? `・新しく ${r.written}・既に ${r.already}・退役の書き足し ${r.retiredMarked}` : ""}・二重の印 ${r.merges.applied}/${r.merges.built}（表の行へ ${r.merges.unresolved}・足した ${r.merges.existingUpdated}・行が無い ${r.merges.missing}・2通目以降を1回の押しへ ${r.merges.pressOnce ?? 0}）・${Math.round(r.ms / 1000)}秒${r.timeBudgetHit ? "・時間切れ" : ""}`);
    console.log(`   読んだ数: ${Object.entries(r.read).map(([k, v]) => `${k} ${v}`).join("・")}`);
    console.log(`   入れなかった数: ${Object.entries(r.skipped).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
    const gaps = Object.entries(r.identity ?? {}).filter(([, v]) => v.gap !== 0);
    console.log(`   元ごとの読んだ数＝行き先の和: ${gaps.length ? `合わない ${gaps.map(([k, v]) => `${k} 差${v.gap > 0 ? "+" : ""}${v.gap}`).join("・")}（途中で止まったか読みの誤り）` : `全部合う（${Object.keys(r.identity ?? {}).join("・")}）`}`);
    if (r.errors.length) console.log(`   誤り: ${r.errors.join(" ／ ")}`);
    if (r.coverage) {
      const uw = await st2UnknownWriter(sb).catch((e) => { console.log(`   書き手の分からない送信: 読めない（${e instanceof Error ? e.message : e}）`); return null; });
      out.unknownWriter = uw;
      for (const l of st2CoverageLines(r.coverage, r.identity ?? {}, uw)) console.log(`   ${l}`);
    }
    if (peeks?.length) {
      console.log("   目読み（伏せた文・ファイルに残さない）:");
      for (const p of peeks) console.log(`   - [${p.kind}] ${p.ref8} ${p.quote.replace(/\n/g, " ⏎ ").slice(0, 160)}${p.context ? `  ｜ ${p.context.replace(/\n/g, " ⏎ ").slice(0, 100)}` : ""}`);
    }
  }
  if (has("thoughts") || has("thoughts-only")) {
    const th = await seedThoughtsToTable();
    out.thoughts = th;
    console.log(`②考え: 種 ${th.seeds}（うち仕事の進め方 ${th.work}）・根拠のある ${th.rows}${write ? `・新しく ${th.written}・既に ${th.already}` : "（dry）"}・根拠の記録が無い ${(th.noEvidence as string[]).length}（${(th.noEvidence as string[]).join("・") || "なし"}）${(th.badId as string[]).length ? `・id の形が違う ${(th.badId as string[]).join("・")}` : ""}`);
    const emb = th.embeddings as { missing: number; filled: number; error: string | null };
    console.log(`   埋め込み: 空 ${emb.missing}${write ? `・埋めた ${emb.filled}` : "（dry＝埋めない）"}${emb.error ? `・誤り ${emb.error}` : ""}`);
    const tc = th.coverage as St2ThoughtCoverage;
    const tm = [...tc.customer.missing8, ...tc.work.missing8];
    console.log(`   ${st2ThoughtText(tc)}${tm.length ? `・表に無い種 ${tm.join(" ")}${write ? "" : "（dry＝入れていない）"}` : ""}`);
  }
  if (has("predictions") || has("predictions-only")) {
    const p = await importQuestionPredictions(sb, { sinceIso, write });
    out.predictions = p;
    console.log(`③予想: 問い ${p.questions}・予想の行 ${p.built}${write ? `・書いた ${p.written}` : "（dry）"}・人の採点を残した ${p.keptHumanVerdict}・考えの表 ${p.knownThoughts}本（無い考えの id を外した ${p.missThoughtDropped}）・${Object.entries(p.verdicts).map(([k, v]) => `${k} ${v}`).join("・")}${p.errors.length ? `・誤り ${p.errors.join(" ／ ")}` : ""}`);
    console.log(`   ${thoughtKbHeirLine(p.kbHeir ?? null, p.kbHeirError)}`);
  }
  const j = arg("json");
  if (j) writeFileSync(j, JSON.stringify(out, null, 2));
  const failed = [out.records, out.predictions].some((x) => x && (x as { ok?: boolean }).ok === false);
  if (failed) process.exit(1);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
