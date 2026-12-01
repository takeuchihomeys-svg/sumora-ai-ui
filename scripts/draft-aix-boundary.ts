// scripts/draft-aix-boundary.ts — 今夜の audit-aix-pair-boundary の json から aix-boundary の表に足す下書きを作る（作業員A・2026-12-01・統括役の頼み）
//   ファイルだけ読む（DB なし・LLM なし）。試験の写し（problems.json）で効く問題・守りの問題を選ぶ。入れるのは統括役の決めの後
// 実行: npx tsx scripts/draft-aix-boundary.ts --from=<aix-pair-boundary の json> [--cwd=<exam-night>] [--out=<md>] [--json=<file>]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { GapTurn } from "./lib/gap-subdivide";
import { boundaryDraftsOf, boundaryDraftMd, type PairJson } from "./lib/aix-boundary-draft";
import { AIX_BOUNDARIES } from "../app/lib/aix-boundary";
import { gapTurnOfProblem } from "./gap-subdivide-stations";
import { latestRoutes } from "./audit-exam-route-misread";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

if (require.main === module) {
  const from = arg("from");
  if (!from || !existsSync(from)) { console.log(`--from の json が無い: ${from || "（指定なし）"}`); process.exit(0); }
  const pj = JSON.parse(readFileSync(from, "utf8")) as { builtAt?: string; src?: string; pairs: PairJson[] };
  const cwd = arg("cwd", process.cwd());
  const turns: GapTurn[] = [];
  const pf = join(cwd, "scripts", "brain-exam", "problems.json");
  if (existsSync(pf)) {
    const raw = JSON.parse(readFileSync(pf, "utf8"));
    const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<Parameters<typeof gapTurnOfProblem>[0]>;
    const routes = latestRoutes(join(cwd, "scripts", "brain-exam", "results"), Date.now() - 30 * 864e5);
    for (const p of probs) { const t = gapTurnOfProblem(p); if (!t) continue; const r = routes.get((p as { id: string }).id); turns.push({ ...t, axes: { ...t.axes, station: r ? (r.branch ? `分:${r.branch}` : r.node ?? null) : null } }); }
  } else console.log(`試験の写しが無い（効く・守りの問題は空になる）: ${pf}`);
  const now = new Date().toISOString();
  const ds = boundaryDraftsOf(pj.pairs, turns, AIX_BOUNDARIES, { src: `竹内さん本人の番（${pj.src ?? "audit-aix-pair-boundary"}・${String(pj.builtAt ?? "").slice(0, 10)}）` });
  const md = boundaryDraftMd(ds, { builtAt: now, src: `${from}（${pj.src ?? ""}）` });
  console.log(md);
  const out = arg("out"); if (out) { writeFileSync(out, md); console.log(`書いた: ${out}`); }
  const js = arg("json"); if (js) { writeFileSync(js, JSON.stringify({ builtAt: now, drafts: ds })); console.log(`書いた: ${js}`); }
}
