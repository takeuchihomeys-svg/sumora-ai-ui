// scripts/audit-exam-writer-match.ts — 試験の下書きの段の結果を、竹内さんの実送信（problems.json の staffText）と見張りと同じ読みで並べる（読むだけ・LLM なし・費用0・記録だけ）
//   計算は scripts/lib/exam-writer-match.ts（as_is／same_meaning／miss／na・作業員A の自動返信の地図と同じ名前）
// 実行: npx tsx scripts/audit-exam-writer-match.ts --labels=<印,…> [--results=<scripts/brain-exam/results>] [--problems=<problems.json>] [--json=<file>]
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { matchDraft, writerMatchTable, type WriterMatch } from "./lib/exam-writer-match";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const RES = arg("results", join(process.cwd(), "scripts/brain-exam/results"));
const probs = JSON.parse(readFileSync(arg("problems", join(process.cwd(), "scripts/brain-exam/problems.json")), "utf8")) as Array<{ id: string; staffText?: string; scene?: string; type?: string }> | Record<string, { id: string; staffText?: string; type?: string }>;
const byId = new Map((Array.isArray(probs) ? probs : Object.values(probs)).map((p) => [p.id, p]));
let sceneOf = (id: string) => byId.get(id)?.type ?? "?";
try { const d = JSON.parse(readFileSync(join(process.cwd(), "..", "..", "exam-cache", "exam-dictionary.json"), "utf8")) as { problems: Record<string, { scene?: string }> }; sceneOf = (id) => d.problems[id]?.scene ?? byId.get(id)?.type ?? "?"; } catch { /* 種類で代える */ }
const rows: Array<{ label: string; id: string; rep: number; scene: string; match: WriterMatch; reason: string | null }> = [];
// 2026-11-30 作業員L（輪の表・統括役の頼み）: --recent-hours=N で、前の N 時間に書かれた結果の中から下書きの行がある組を全部読む（晩の仕事用・--labels と併せてもよい）
const recentH = Number(arg("recent-hours", "0")) || 0;
const recentLabels = recentH && existsSync(RES) ? readdirSync(RES).filter((f) => f.endsWith(".jsonl") && Date.now() - statSync(join(RES, f)).mtimeMs <= recentH * 3_600_000).filter((f) => readFileSync(join(RES, f), "utf8").includes('"draft":{')).map((f) => f.replace(/.jsonl$/, "")) : [];
for (const label of [...new Set([...arg("labels").split(",").filter(Boolean), ...recentLabels])]) {
  const f = join(RES, `${label}.jsonl`);
  if (!existsSync(f)) { console.log(`無い: ${f}`); continue; }
  for (const l of readFileSync(f, "utf8").split("\n").filter(Boolean)) {
    let r: { id: string; rep: number; draft?: { text?: string | null } | null; draftSkippedNote?: string; path?: { code?: string } };
    try { r = JSON.parse(l); } catch { continue; }
    const staff = (byId.get(r.id)?.staffText ?? "").split(/\n―\n/).map((s) => s.replace(/^【AIX】/, "").trim()).filter(Boolean);
    const m = r.draftSkippedNote ? { match: "na" as const, reason: "draft_skipped" } : matchDraft(r.draft?.text ?? null, staff);
    rows.push({ label, id: r.id, rep: r.rep, scene: sceneOf(r.id), match: m.match, reason: m.reason });
  }
}
const tb = writerMatchTable(rows);
console.log(`下書き × 竹内さんの実送信（見張りと同じ読み・${rows.length}回）`);
for (const t of tb) console.log(`  ${t.scene}: ${t.n}回・そのまま ${t.as_is}・意味が同じ ${t.same_meaning}・外れ ${t.miss}・比べられない ${t.na}`);
if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ at: new Date().toISOString(), rows, table: tb }, null, 1));
