// scripts/draft-backplan-table.ts — 今夜の audit-backplan-gap の json から、7割で決まる組を BACKPLAN_GROUP_MOVE（既定 off）の表の案にする下書き（#745・作業員A・2026-12-01）
//   ファイルだけ読む（DB なし・LLM なし）。竹内さんの一手は audit-backplan-gap と同じ元（--turns=<audit-route-progress-takeuchi の json>[,…] か --exam）から数える。
//   効く・守りの問題は試験の写し（--cwd の problems.json・ブレインの読んだ駅）から選ぶ。入れるのは統括役の決めの後
// 実行: npx tsx scripts/draft-backplan-table.ts --from=<audit-backplan-gap の json> (--turns=<json>[,<json>] | --exam) [--cwd=<exam-night>] [--out=<md>] [--json=<file>]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { GapTurn } from "./lib/gap-subdivide";
import { backplanDraftsOf, backplanDraftMd, type BackplanNodeJson, type NodeTurn } from "./lib/backplan-draft";
import { gapTurnOfRow, type RpRow } from "./audit-branch-wide";
import { latestRoutes } from "./audit-exam-route-misread";
import { gapTurnOfProblem } from "./gap-subdivide-stations";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

/** 試験の写しの番（ブレインの読んだ駅・分かれ道の番は計画の外＝外す） */
function examTurnsOf(cwd: string): NodeTurn[] {
  const pf = join(cwd, "scripts", "brain-exam", "problems.json");
  if (!existsSync(pf)) { console.log(`試験の写しが無い: ${pf}`); return []; }
  const raw = JSON.parse(readFileSync(pf, "utf8"));
  const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<Parameters<typeof gapTurnOfProblem>[0] & { id: string }>;
  const routes = latestRoutes(join(cwd, "scripts", "brain-exam", "results"), Date.now() - 30 * 864e5);
  const out: NodeTurn[] = [];
  for (const p of probs) { const r = routes.get(p.id); const t = gapTurnOfProblem(p); if (r && t && r.node && !r.branch) out.push({ ...t, node: r.node }); }
  return out;
}

if (require.main === module) {
  const from = arg("from");
  if (!from || !existsSync(from)) { console.log(`--from の json が無い: ${from || "（指定なし）"}`); process.exit(0); }
  const bj = JSON.parse(readFileSync(from, "utf8")) as { builtAt?: string; src?: string; nodes: BackplanNodeJson[] };
  const cwd = arg("cwd", process.cwd());
  const exam = examTurnsOf(cwd);
  let turns: NodeTurn[] = [];
  if (process.argv.includes("--exam")) turns = exam;
  else {
    const seen = new Set<string>();
    for (const f of arg("turns").split(",").filter(Boolean)) {
      if (!existsSync(f)) { console.log(`無い: ${f}`); continue; }
      for (const r of JSON.parse(readFileSync(f, "utf8")) as RpRow[]) { const k = `${r.conv}|${r.at}`; if (seen.has(k) || !r.node || r.branch) continue; seen.add(k); turns.push({ ...(gapTurnOfRow(r) as GapTurn), node: r.node }); }
    }
  }
  const now = new Date().toISOString();
  const ds = backplanDraftsOf(bj.nodes, turns, exam);
  const md = backplanDraftMd(ds, { builtAt: now, src: `${from}（${bj.src ?? ""}）・一手の元 ${process.argv.includes("--exam") ? "試験の写し" : arg("turns")}` });
  console.log(md);
  const out = arg("out"); if (out) { writeFileSync(out, md); console.log(`書いた: ${out}`); }
  const js = arg("json"); if (js) { writeFileSync(js, JSON.stringify({ builtAt: now, drafts: ds })); console.log(`書いた: ${js}`); }
}
