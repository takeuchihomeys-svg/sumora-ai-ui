// scripts/audit-backplan-gap.ts — #745 逆算の計画が竹内さん本人の一手と合わない番を 駅×前の通 v4 ほかで分け、効きの弱い所を出す（作業員A・2026-11-30）
//   ファイルだけ読む（DB を読まない・LLM なし・記録だけ）。元: --from=<今夜の audit-route-progress-takeuchi の json>（60日・6/1 以降・重ねない）か --exam（試験の写し）。
//   駅ごと（本線だけ・分かれ道の番は計画の外）に 合う／内覧なしの道／同じ駅／外れ を数え、gap-subdivide で「外れ」が7割以上の組＝効きの弱い所（BACKPLAN_NEXT_STONE の材料の当て先）
// 実行: npx tsx scripts/audit-backplan-gap.ts --from=<json>[,<json>] | --exam [--cwd=<exam-night>] [--min=8] [--json=<file>]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gapKeyOf, type Gap } from "./lib/gap-types";
import { subdivideGap, AXIS_JA, type GapTurn, type SplitAxis } from "./lib/gap-subdivide";
import { toBackplanTurns } from "./lib/backplan-gap";
import { gapTurnOfRow, type RpRow } from "./audit-branch-wide";
import { latestRoutes } from "./audit-exam-route-misread";
import { gapTurnOfProblem } from "./gap-subdivide-stations";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const AXES: SplitAxis[] = ["ours", "cust", "substate", "prevAix"];

if (require.main === module) {
  const min = Number(arg("min", "8")) || 8;
  const byNode = new Map<string, Array<GapTurn & { node: string }>>(); let src = "";
  const add = (node: string | null, branch: string | null, t: GapTurn) => { if (!node || branch) return; byNode.set(node, [...(byNode.get(node) ?? []), { ...t, node }]); };
  if (process.argv.includes("--exam")) {
    const cwd = arg("cwd", process.cwd());
    const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
    const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<Parameters<typeof gapTurnOfProblem>[0]>;
    const routes = latestRoutes(join(cwd, "scripts", "brain-exam", "results"), Date.now() - 30 * 864e5);
    for (const p of probs) { const r = routes.get(p.id); const t = gapTurnOfProblem(p); if (r && t) add(r.node, r.branch, t); }
    src = "試験の写し（ブレインの読んだ駅・正解の最初の一手）";
  } else {
    const files = arg("from").split(",").filter(Boolean); const seen = new Set<string>();
    for (const f of files) {
      if (!existsSync(f)) { console.log(`無い: ${f}`); continue; }
      for (const r of JSON.parse(readFileSync(f, "utf8")) as RpRow[]) { const k = `${r.conv}|${r.at}`; if (seen.has(k)) continue; seen.add(k); add(r.node, r.branch, gapTurnOfRow(r)); }
    }
    src = `本番の照らし（${files.length}本・重ねない・番の時点の地図の駅）`;
  }
  const now = new Date().toISOString(); const out: unknown[] = [];
  console.log(`#745 逆算の計画と竹内さんの一手（${src}）`);
  for (const [node, ts0] of [...byNode].sort((a, b) => b[1].length - a[1].length)) {
    const ts = toBackplanTurns(ts0);
    if (ts.length < min) continue;
    const c = new Map<string, number>(); for (const t of ts) c.set(t.act, (c.get(t.act) ?? 0) + 1);
    const g0 = { source: "found_gap" as const, foundation: "route.path", scene: null, station: node, cause: "unknown" as const, what: "逆算の計画が竹内さんの一手と合わない", count: c.get("外れ") ?? 0, convs: ts.filter((t) => t.act === "外れ").map((t) => t.conv), examIds: ts.filter((t) => t.act === "外れ").map((t) => t.examId).filter((x): x is string => !!x), firstSeen: now, lastSeen: now };
    const plan = subdivideGap({ ...g0, key: gapKeyOf(g0) } as Gap, ts, { axes: AXES });
    const weak = plan.decidedGroups.filter((g) => g.top === "外れ");
    console.log(`\n■ ${node}（${ts.length}番）: ${[...c].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}（${Math.round((n / ts.length) * 100)}%）`).join("・")}`);
    if (plan.axis) console.log(`- 分ける軸: ${AXIS_JA[plan.axis.axis]}（${Math.round(plan.axis.base * 100)}%→${Math.round(plan.axis.split * 100)}%）`);
    console.log(weak.length ? `- 効きの弱い所（外れが7割以上・5番以上）: ${weak.map((g) => `${g.value}（${Math.round(g.share * 100)}%・${g.n}番）`).join("／")}` : "- 効きの弱い所: なし");
    out.push({ node, n: ts.length, counts: Object.fromEntries(c), weak, plan });
  }
  const json = arg("json"); if (json) { writeFileSync(json, JSON.stringify({ builtAt: now, src, nodes: out })); console.log(`書いた: ${json}`); }
}
