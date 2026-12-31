/**
 * 宙に浮いた物差しの数え（読むだけ・LLM 0・DB は quality_daily の名と書き手・台帳の文）。純関数は ./metric-orphans.ts。
 * 2026-12-31 統括役（台帳 #1608 の部品の2つ目）: 朝の self-improve の夜の回から呼ぶ（quality_daily core:metric_floating・流れの点検 metric_floating が見る）。
 *   quality_daily・台帳・コード（git ls-files）のどれかが読めない日は null（数えない＝流れの点検は「止まっている」で気づく）。
 *   読みの大きさ（12/31）: quality_daily は1日 1,600〜2,900行（7日で約16,000行・metric と source だけ）・台帳の開いた行 約1,400・コード 4,580 ファイル（62MB・1回の通り）
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { familiesWritten, indexCodeFile, metricOrphans, METRIC_ORPHAN_EXEMPT, METRIC_ORPHAN_WINDOW_DAYS, type FileIndex, type MetricOrphanResult, type QdRowLite } from "./metric-orphans";
import { RETIRED_METRIC_FAMILIES } from "./stall-detectors";

const D = 86_400_000;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

export async function metricOrphansNow(sb: SupabaseClient, root: string = process.cwd(), nowMs: number = Date.now(), windowDays: number = METRIC_ORPHAN_WINDOW_DAYS): Promise<MetricOrphanResult | null> {
  const rows: QdRowLite[] = [];
  for (let i = 0; i < windowDays; i++) {
    const day = jstDay(nowMs - i * D);
    for (let from = 0; from < 50_000; from += 1000) {
      const { data, error } = await sb.from("quality_daily").select("metric,source").eq("day", day).order("id").range(from, from + 999);
      if (error) return null;
      const xs = (data ?? []) as Array<{ metric: string; source: string | null }>;
      for (const r of xs) rows.push({ day, metric: r.metric, source: r.source });
      if (xs.length < 1000) break;
    }
  }
  const families = familiesWritten(rows);
  const ledger: Array<{ id: number; text: string }> = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("work_items").select("id,title,done_definition,next_step,exam_result,blocker").not("stage", "in", "(done,dropped)").order("id", { ascending: true }).range(off, off + 999);
    if (error) return null;
    const xs = (data ?? []) as Array<{ id: number; title: string | null; done_definition: string | null; next_step: string | null; exam_result: string | null; blocker: string | null }>;
    for (const w of xs) ledger.push({ id: w.id, text: [w.title, w.done_definition, w.next_step, w.exam_result, w.blocker].filter(Boolean).join("\n") });
    if (xs.length < 1000) break;
  }
  let list: string[];
  try { list = execFileSync("git", ["ls-files", "--", "scripts", "app"], { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 }).split(/\r?\n/); } catch { return null; }
  const famSet = new Set(families.map((f) => f.family));
  const files: FileIndex[] = [];
  for (const p of list) {
    if (!/\.(ts|tsx|mts)$/.test(p) || /__tests__|\.test\./.test(p)) continue;
    const abs = join(root, p);
    if (existsSync(abs)) files.push(indexCodeFile(p, readFileSync(abs, "utf8"), famSet));
  }
  if (!files.length) return null;
  const exemptSrc = new Map<string, string>();
  for (const ex of Object.values(METRIC_ORPHAN_EXEMPT)) {
    if (ex.kind !== "sheet" || exemptSrc.has(ex.file)) continue;
    const abs = join(root, ex.file);
    if (existsSync(abs)) exemptSrc.set(ex.file, readFileSync(abs, "utf8"));
  }
  return metricOrphans({ families, files, ledger, exempt: METRIC_ORPHAN_EXEMPT, exemptSrc, retired: RETIRED_METRIC_FAMILIES, windowDays });
}
