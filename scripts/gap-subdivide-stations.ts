// scripts/gap-subdivide-stations.ts — 駅の穴の細分化の案（#687 をこの仕組みの中で閉じる・手元の写しだけ・DB を読まない・LLM なし・記録だけ）
// 2026-11-30 作業員A（統括役の決め）: 試験の問題の写し（正解＝竹内さんの一手・会話の前の通・写しの AIX の記録）と、結果のブレインの読んだ駅で、
//   駅ごとに「駅と正解の一手が合わない」穴（gap-types の Gap・source=route_misread）を作り、gap-subdivide.subdivideGap で案を出す。
//   本番の番での同じ案は今夜 22時以降（--from=prod は今は作らない・まず試験の写しで形を確かめる）
// 実行: npx tsx scripts/gap-subdivide-stations.ts [--cwd=<exam-night>] [--days=30] [--min=5] [--json=<file>]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { latestRoutes } from "./audit-exam-route-misread";
import { examRouteMisreadOf, type ExamRouteOut } from "./lib/exam-route-misread";
import { mergeGaps, type Gap } from "./lib/gap-types";
import { subdivideGap, examBundleOf, handoffDraftOf, dutyDraftOf, type GapTurn } from "./lib/gap-subdivide";
import { oursKindOf, contextOf } from "../app/lib/aix-usage-context";
import { matchSubstateOf } from "../app/lib/turn-aims-after";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type Prob = { id: string; at: string; conv?: string; customer?: string; accept?: string[]; context?: Array<{ s: string; t: string }>; ledger?: { aix_usage_logs?: Array<{ row?: { aix_type?: string | null; created_at?: string } }> } };

/** 試験の問題1つ → 穴の番の実物（正解の最初の一手と軸の値） */
export function gapTurnOfProblem(p: Prob): GapTurn | null {
  const act = (p.accept ?? [])[0]; if (!act) return null;
  const ctx = p.context ?? []; let i = ctx.length - 1; while (i >= 0 && ctx[i].s === "customer") i--;
  const prevOurs = [...ctx.slice(0, i + 1)].reverse().find((m) => m.s !== "customer" && !String(m.t).startsWith("[画像]"))?.t ?? null;
  const at = Date.parse(p.at);
  const prevAix = (p.ledger?.aix_usage_logs ?? []).map((x) => x.row).filter((r): r is { aix_type: string; created_at: string } => !!r?.aix_type && !!r.created_at && Date.parse(r.created_at) < at).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.aix_type ?? null;
  const c = contextOf({ customerText: String(p.customer ?? ""), prevOursText: prevOurs, prevAix });
  return { conv: String(p.conv ?? p.id).slice(0, 8), act, examId: p.id, axes: { substate: matchSubstateOf(String(p.customer ?? ""))?.id ?? null, cust: c.cust, ours: oursKindOf(prevOurs), prevAix: prevAix ?? "なし" } };
}

if (require.main === module) {
  const cwd = arg("cwd", process.cwd()); const days = Number(arg("days", "30")) || 30; const min = Number(arg("min", "5")) || 5;
  const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
  const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Prob[];
  const routes = latestRoutes(join(cwd, "scripts", "brain-exam", "results"), Date.now() - days * 864e5);
  const rows: Array<{ o: ExamRouteOut; t: GapTurn }> = [];
  for (const p of probs) {
    const r = routes.get(p.id); if (!r) continue;
    const o = examRouteMisreadOf({ id: p.id, at: p.at, node: r.node, branch: r.branch, aix: (p.ledger?.aix_usage_logs ?? []).map((x) => ({ aix_type: x.row?.aix_type ?? null, created_at: x.row?.created_at ?? "" })).filter((x) => x.created_at), accept: p.accept ?? [] });
    const t = gapTurnOfProblem(p); if (o && t) rows.push({ o, t });
  }
  const byStation = new Map<string, typeof rows>();
  for (const r of rows) { const st = r.o.branch ? `分:${r.o.branch}` : r.o.node; byStation.set(st, [...(byStation.get(st) ?? []), r]); }
  const now = new Date().toISOString();
  const gaps: Gap[] = mergeGaps([...byStation].flatMap(([station, rs]) => {
    const judged = rs.filter((r) => r.o.move !== "unknown" && r.o.move !== "timed");
    const bad = judged.filter((r) => r.o.move !== "match");
    if (rs.length < min || !judged.length || bad.length / judged.length < 0.3) return [];
    const causes = new Map<string, number>(); for (const r of bad) { const c = r.o.cause ?? "unknown"; causes.set(c, (causes.get(c) ?? 0) + 1); }
    const cause = ([...causes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "unknown") as Gap["cause"];
    return [{ source: "route_misread" as const, foundation: "route.now", scene: null, station, cause, what: "駅と竹内さんの一手が合わない", count: bad.length, convs: bad.map((r) => r.t.conv), examIds: bad.map((r) => r.o.id), firstSeen: now, lastSeen: now }];
  }));
  const out = [];
  console.log(`駅の穴の細分化の案（試験の写し・前の${days}日の結果・照らせた ${rows.length}問）: 穴 ${gaps.length}`);
  for (const g of gaps) {
    const rs = byStation.get(g.station!) ?? [];
    const plan = subdivideGap(g, rs.map((r) => r.t));
    const bundle = examBundleOf(plan, rs.filter((r) => r.o.move !== "match").map((r) => r.t), rs.filter((r) => r.o.move === "match").map((r) => r.o.id));
    const draft = handoffDraftOf(plan, "作業員A", bundle);
    console.log(`\n${draft}\n  （部品の表の下書き: ${dutyDraftOf(plan, "作業員A").ownRow}）`);
    out.push({ gap: g, plan, bundle, draft });
  }
  const json = arg("json"); if (json) { writeFileSync(json, JSON.stringify({ builtAt: now, days, plans: out })); console.log(`書いた: ${json}`); }
}
