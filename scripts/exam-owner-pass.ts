// scripts/exam-owner-pass.ts — 試験の竹内さんの問題での通り具合（本物の外れの表の夜の比べ × 書き手の札・LLM なし・費用 0・DB は --write の時に quality_daily へ書くだけ）
//   2026-12-24 夜 作業員W1（台帳 #1649・竹内さんの決め be7569b1・統括役 12/24 夜「別の読む台本（結果＋札 → quality_daily と朝の報告の1行）で出してください」）。決め方は scripts/lib/exam-owner-pass.ts
//   読む物（ファイルだけ・W2 の試験の鎖は読むだけ）: 係の作業ツリー（EXAM_SYNC_WORKTREES・既定 exam-night）→ 今の作業ツリーの scripts/brain-exam/ の
//     results/<on の label>.realmiss-compare.json（いちばん新しい物・--hours=30 の内）・writer-labels.json・problems.json（札の表より後に変わった時だけ読んで中身の印を確かめる）
//   朝の self-improve が runExamOwnerPass を呼ぶ（明けた晩の比べ）。--write の時だけ quality_daily に exam_owner_pass:main／on（scope takeuchi＝主・employee・all＝参考）
//   画面に出すのは数と問題の id だけ（お客様の文・名前は出さない）
// 実行: npx tsx --env-file=.env.local scripts/exam-owner-pass.ts [--write] [--compare=<ファイル>] [--hours=30] [--json]
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { nightKeyOf } from "./lib/exam-night-jobs";
import { validLabelOf, type ExamWriterLabel, type ExamWriterLabelsFile } from "./lib/exam-writer-labels";
import { isNightCompareFile, ownerPassLine, ownerPassOf, ownerPassRows, type OwnerPassCompare, type OwnerPassQdRow, type OwnerPassReport } from "./lib/exam-owner-pass";

const readJson = <T>(p: string): T | null => { try { return JSON.parse(readFileSync(p, "utf8")) as T; } catch { return null; } };
/** 試験の置き場（係の作業ツリー → 今の作業ツリー）。check-improve-flow の brainExamResultDirs と同じ順 */
export function examBrainDirs(cacheRoot = examCacheRoot(), cwd = process.cwd(), env: Record<string, string | undefined> = process.env): string[] {
  const repo = join(cacheRoot, "..", "..");
  const names = String(env.EXAM_SYNC_WORKTREES ?? "exam-night").split(",").map((s) => s.trim()).filter(Boolean);
  return [...new Set([...names.map((n) => join(repo, ".claude", "worktrees", n, "scripts", "brain-exam")), join(cwd, "scripts", "brain-exam")])];
}
/** いちばん新しい夜の比べ（更新の時刻で選ぶ・読むのは1つだけ） */
function newestCompare(dirs: string[]): string | null {
  let best: { f: string; m: number } | null = null;
  for (const d of dirs) {
    const rd = join(d, "results");
    if (!existsSync(rd)) continue;
    for (const f of readdirSync(rd)) {
      if (!isNightCompareFile(f)) continue;
      const m = statSync(join(rd, f)).mtimeMs;
      if (!best || m > best.m) best = { f: join(rd, f), m };
    }
  }
  return best?.f ?? null;
}

export async function runExamOwnerPass(o: { sb?: SupabaseClient; write?: boolean; quiet?: boolean; compareFile?: string; hours?: number; nowMs?: number; dirs?: string[] } = {}): Promise<{ line: string; rows: OwnerPassQdRow[]; wrote: number; report: OwnerPassReport | null }> {
  const now = o.nowMs ?? Date.now();
  const hours = o.hours ?? 30;
  const file = o.compareFile ?? newestCompare(o.dirs ?? examBrainDirs());
  const c = file ? readJson<OwnerPassCompare>(file) : null;
  const atMs = c ? Date.parse(String(c.at ?? "")) : NaN;
  if (!c || !Array.isArray(c.pairs) || !Number.isFinite(atMs) || (!o.compareFile && now - atMs > hours * 3_600_000)) {
    return { line: `- 試験の竹内さんの問題（C 確かめ）: 本物の外れの表の夜の比べが無い（前の${hours}時間・<label>.realmiss-compare.json${c && Number.isFinite(atMs) ? `・いちばん新しい物は ${new Date(atMs + 9 * 3_600_000).toISOString().slice(5, 16)} JST` : ""}）`, rows: [], wrote: 0, report: null };
  }
  // 札の表と問題は比べと同じ作業ツリーの物（<dir>/results/<file> → <dir>）
  const dir = dirname(dirname(file!));
  const labels = readJson<ExamWriterLabelsFile>(join(dir, "writer-labels.json"));
  let labelOf: (id: string) => ExamWriterLabel | null = () => null;
  let checked = "札の表が無い";
  if (labels?.labels) {
    const pPath = join(dir, "problems.json");
    const pm = existsSync(pPath) ? statSync(pPath).mtimeMs : null;
    const built = Date.parse(String(labels.builtAt ?? ""));
    if (pm != null && (!Number.isFinite(built) || pm > built)) {
      // 札の表を作った後に問題が変わった＝今の問題の中身の印で確かめる（違えば札なし・validLabelOf）
      const ps = readJson<Array<{ id: string } & Record<string, unknown>>>(pPath) ?? [];
      const byId = new Map(ps.map((p) => [p.id, p]));
      labelOf = (id) => { const p = byId.get(id); return p ? validLabelOf(labels, p) : null; };
      checked = "問題が札の後に変わった＝中身の印で確かめた";
    } else {
      labelOf = (id) => { const l = labels.labels[id]; return l && l.how !== "lookup_failed" ? l : null; };
      checked = "問題は札の後に変わっていない";
    }
  }
  const report = ownerPassOf(c, labelOf);
  const night = nightKeyOf(atMs);
  const meta = { night, rebuildPending: labels?.counts?.["rebuild:pending"] ?? null, labelsAt: labels?.builtAt ?? null };
  const line = labels?.labels ? ownerPassLine(report, meta) : `${ownerPassLine(report, meta)}｜書き手の札が無い（writer-labels.json・合流の後の晩から）`;
  const rows = ownerPassRows(report, meta);
  if (!o.quiet) console.log(`${line}\n  （比べ: ${file}・札: ${checked}）`);
  let wrote = 0;
  if (o.write && rows.length) {
    const sb = o.sb ?? (createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } }) as SupabaseClient);
    const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
    if (error) return { line: `${line}｜quality_daily に書けず（${error.message.slice(0, 60)}）`, rows, wrote: 0, report };
    wrote = rows.length;
    if (!o.quiet) console.log(`  quality_daily: ${wrote}行（exam_owner_pass:main／on・${night}）`);
  }
  return { line, rows, wrote, report };
}

if (process.argv[1] && /(^|\/)scripts\/exam-owner-pass\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  runExamOwnerPass({ write: process.argv.includes("--write"), compareFile: arg("compare"), hours: Number(arg("hours") ?? 30) || 30 })
    .then((r) => { if (process.argv.includes("--json") && r.report) console.log(JSON.stringify({ by: Object.fromEntries(Object.entries(r.report.by).map(([k, v]) => [k, { n: v.n, ran: v.ran, mainPass: v.mainPass, onPass: v.onPass, better: v.better, worse: v.worse, sureWorse: v.sureWorse }])), all: { n: r.report.all.n, ran: r.report.all.ran } }, null, 1)); process.exitCode = 0; })
    .catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
}
