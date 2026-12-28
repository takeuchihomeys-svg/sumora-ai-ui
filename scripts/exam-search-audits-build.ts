// scripts/exam-search-audits-build.ts — 試験の横のファイル「問題ごとの元のお客様の前回の検索（search_audits）の写し」を作る（作業員W1・2026-12-28・#1759 ②）
//
// 使い方（鍵のある env で・LLM 0・本番の DB は読むだけ）:
//   npx tsx --env-file=<鍵のある env> scripts/exam-search-audits-build.ts [--problems=scripts/brain-exam/problems.json] [--out=<置き場>] [--dry]
//   既定の置き場は試験の置き場（exam-cache）の search-audits/problem-search-audits.json（scripts/brain-exam.ts がある時だけ EXAM_SEARCH_AUDITS_FILE に置く）。
// DB の読み（統括役「id で引く軽い物だけ・全件読みはしない」）: 会話の id で property_customer_id（40件ずつ）→ 問題ごとに search_audits を
//   property_customer_id と元の番より前の14日の窓で 12行まで（索引 idx_search_audits_customer）。書き込みは無い。
// 横のファイルに入れる物は scripts/lib/exam-search-audits.ts の名簿の欄だけ（会話の id・お客様の id・名前・電話・メモは入れない）。画面に出すのは数と欄の名前だけ。
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { sideEntriesOf, sideFileJson, sideFileOf, sideKeysUsed } from "./lib/exam-search-audits";
import { conditionCutsOf, examSideAudits, type ExamSideAudit } from "../app/lib/condition-map-brain";
import type { AuditLike } from "../app/lib/condition-map-measure";
import { maskPII } from "../app/lib/pii-mask";

const arg = (k: string, d = "") => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").slice(k.length + 3) || d;
const flag = (k: string) => process.argv.includes(`--${k}`);
type Problem = { id: string; conv: string; at: string; pc?: Record<string, unknown> | null };

async function main() {
  const problemsPath = arg("problems", "scripts/brain-exam/problems.json"), out = arg("out", sideFileOf(examCacheRoot())), dry = flag("dry");
  if (!existsSync(problemsPath)) throw new Error(`問題集が無い（--problems=${problemsPath}）`);
  const rawText = readFileSync(problemsPath, "utf8");
  const raw = JSON.parse(rawText) as Problem[] | { problems: Problem[] };
  const probs = Array.isArray(raw) ? raw : raw.problems;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file で渡す・値は出さない）");
  const sb = createClient(url, key, { auth: { persistSession: false } });

  // ① 会話の id → お客様の行の id（40件ずつ・id で引くだけ）。お客様の id は手元の読みにだけ使い、ファイルには入れない
  const convs = [...new Set(probs.map((p) => p.conv).filter(Boolean))];
  const pcOf = new Map<string, string | null>();
  let reads = 0;
  for (let i = 0; i < convs.length; i += 40) {
    const { data, error } = await sb.from("conversations").select("id, property_customer_id").in("id", convs.slice(i, i + 40));
    reads++;
    if (error) throw new Error(`会話の読み: ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: string; property_customer_id: string | null }>) pcOf.set(r.id, r.property_customer_id);
  }
  // 表の最初の行の時刻（索引で1行）: それより前の番の問題は読まない
  const first = await sb.from("search_audits").select("created_at").order("created_at", { ascending: true }).limit(1);
  reads++;
  if (first.error) throw new Error(`表の最初の行: ${first.error.message}`);
  const firstMs = Date.parse(String((first.data?.[0] as { created_at?: string } | undefined)?.created_at ?? "")) || 0;

  // ② 問題ごとに前回の検索（元の番より前の14日・12行まで）
  const D14 = 14 * 86_400_000;
  const problems: Record<string, ExamSideAudit[]> = {};
  const c = { problems: probs.length, noCustomer: 0, beforeTable: 0, read: 0, withRows: 0, rows: 0, maskedStrings: 0, withCut: 0 };
  const cutIds: string[] = [];
  const mask = (s: string) => { const m = maskPII(s, [], { keepDates: true }); if (m !== s) c.maskedStrings++; return m; };
  for (const p of probs) {
    const pc = pcOf.get(p.conv) ?? null, at = Date.parse(p.at);
    if (!pc || !Number.isFinite(at)) { c.noCustomer++; continue; }
    if (at <= firstMs) { c.beforeTable++; continue; }
    const { data, error } = await sb.from("search_audits").select("site, area_mode, created_at, customer_snapshot, intended")
      .eq("property_customer_id", pc).gte("created_at", new Date(at - D14).toISOString()).lt("created_at", new Date(at).toISOString())
      .order("created_at", { ascending: false }).limit(12);
    reads++; c.read++;
    if (error) throw new Error(`検索の記録の読み（${p.id}）: ${error.message}`);
    const rows = sideEntriesOf((data ?? []) as AuditLike[], at, mask);
    if (!rows.length) continue;
    problems[p.id] = rows; c.withRows++; c.rows += rows.length;
    // 試験の回と同じ読み（場面の今を元の番にして・今の行は問題の条件の行）で切れている葉があるか
    if (conditionCutsOf(examSideAudits({ problems }, p.id, at), null, p.pc ?? null).length) { c.withCut++; cutIds.push(p.id); }
  }
  const f = sideFileJson(problems, { builtAt: new Date().toISOString(), problemsSha8: createHash("sha256").update(rawText).digest("hex").slice(0, 8) });
  console.log(`DB の読み ${reads}回（id で引く軽い読みだけ・書き込み 0）`);
  console.log(JSON.stringify(c));
  console.log(`切れている葉のある問題: ${cutIds.join(" ") || "なし"}`);
  console.log(`入れた欄の名前（値は出さない）: ${JSON.stringify(sideKeysUsed(f))}`);
  if (dry) { console.log("--dry: 書かない"); return; }
  mkdirSync(dirname(out), { recursive: true });
  const tmp = `${out}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(f));
  renameSync(tmp, out);
  console.log(`書いた: 試験の置き場の ${out.split(/[\\/]/).slice(-2).join("/")}（問題 ${Object.keys(f.problems).length}）`);
}
main().catch((e) => { console.error("ERR", e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300)); process.exit(1); });
