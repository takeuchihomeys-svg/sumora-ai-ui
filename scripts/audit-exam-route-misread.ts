// scripts/audit-exam-route-misread.ts — 試験の問題で「今どこ」の読み違いの多い組を数える（台帳 #657・手元の写しだけ・DB を読まない・LLM なし・費用0）
// 2026-11-30 作業員A（統括役の頼み）: 問題の写し（problems.json の ledger.aix_usage_logs・正解 accept）と、結果のブレインの読んだ駅（brain.conductor_brief.route）を
//   scripts/lib/exam-route-misread.ts（本番と同じ純関数）で照らす。問題ごとに一番新しい結果の行を使う。
// 実行: npx tsx scripts/audit-exam-route-misread.ts [--cwd=<exam-night>] [--days=14] [--top=12] [--json=<file>]
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examRouteMisreadOf, examMisreadPairs, examMisreadSummary, type ExamRouteOut } from "./lib/exam-route-misread";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

type Prob = { id: string; at: string; accept?: string[]; ledger?: { aix_usage_logs?: Array<{ row?: { aix_type?: string | null; created_at?: string } }> } };
type ResRow = { id?: string; at?: string; error?: unknown; brain?: { conductor_brief?: { route?: { node?: string | null; branch?: string | null } | null } | null } | null };

export function latestRoutes(dir: string, sinceMs: number): Map<string, { at: string; node: string | null; branch: string | null }> {
  const out = new Map<string, { at: string; node: string | null; branch: string | null }>();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".jsonl") || f.includes(".base-merged")) continue;
    const p = join(dir, f);
    try { if (statSync(p).mtimeMs < sinceMs) continue; } catch { continue; }
    for (const l of readFileSync(p, "utf8").split("\n")) {
      if (!l.includes('"route"')) continue;
      let r: ResRow; try { r = JSON.parse(l); } catch { continue; }
      const rt = r.brain?.conductor_brief?.route;
      if (!r.id || r.error || !rt || (!rt.node && !rt.branch)) continue;
      const at = r.at ?? "";
      const cur = out.get(r.id);
      if (!cur || cur.at < at) out.set(r.id, { at, node: rt.node ?? null, branch: rt.branch ?? null });
    }
  }
  return out;
}

if (require.main === module) {
  const cwd = arg("cwd", process.cwd());
  const days = Number(arg("days", "14")) || 14, top = Number(arg("top", "12")) || 12;
  const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
  const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Prob[];
  const routes = latestRoutes(join(cwd, "scripts", "brain-exam", "results"), Date.now() - days * 864e5);
  const rows: ExamRouteOut[] = [];
  for (const p of probs) {
    const r = routes.get(p.id); if (!r) continue;
    const aix = (p.ledger?.aix_usage_logs ?? []).map((x) => ({ aix_type: x.row?.aix_type ?? null, created_at: x.row?.created_at ?? "" })).filter((x) => x.created_at);
    const o = examRouteMisreadOf({ id: p.id, at: p.at, node: r.node, branch: r.branch, aix, accept: p.accept ?? [] });
    if (o) rows.push(o);
  }
  const s = examMisreadSummary(rows), pairs = examMisreadPairs(rows);
  console.log(`試験の問題の「今どこ」（#657・前の${days}日の結果・問題ごとに新しい1行）: 照らせた ${s.n}問・正解の一手で決められた ${s.moveJudged}問のうち合う ${s.moveMatch}（${s.moveJudged ? Math.round((s.moveMatch / s.moveJudged) * 100) : 0}%）・送付の床の読み違い ${s.floorMiss}問`);
  console.log("読み違いの多い組（読んだ駅｜型）:");
  for (const x of pairs.slice(0, top)) console.log(`- ${x.pair}: ${x.n}（${x.ids.slice(0, 6).join(",")}${x.ids.length > 6 ? " ほか" : ""}）`);
  const json = arg("json");
  if (json) { writeFileSync(json, JSON.stringify({ builtAt: new Date().toISOString(), days, summary: s, pairs })); console.log(`書いた: ${json}`); }
}
