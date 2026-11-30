// scripts/gap-subdivide-branches.ts — 台帳 #752 申込までの地図の分かれ道（相見積もり・交渉・すぐ来られない 等）を1つずつ gap-subdivide の案にする
//   （手元の写しだけ・DB を読まない・LLM なし・記録だけ・2026-11-30 作業員A・統括役の頼み）
//   分かれ道ごとに: 本番の60日の番の一手（route-next-stone.BRANCH_STONES・11/26 の照らし）＋ 試験の写しでブレインがその分かれ道を読んだ問題の竹内さんの正解の一手 を並べ、
//   gap-subdivide.subdivideGap で 分ける軸・7割で決まる組・竹内さんの決めが要るか（番が足りない時は「数を集める」＝質問は出さない）を出す。
//   決めが要る分かれ道は質問の下書きを --questions=<file> に書く（設計知見には書かない）
// 実行: npx tsx scripts/gap-subdivide-branches.ts [--cwd=<exam-night>] [--days=30] [--json=<file>] [--questions=<file>]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { latestRoutes } from "./audit-exam-route-misread";
import { gapTurnOfProblem } from "./gap-subdivide-stations";
import { gapKeyOf, type Gap } from "./lib/gap-types";
import { subdivideGap, examBundleOf, handoffDraftOf, type GapTurn } from "./lib/gap-subdivide";
import { BRANCH_STONES } from "../app/lib/route-next-stone";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

if (require.main === module) {
  const cwd = arg("cwd", process.cwd()); const days = Number(arg("days", "30")) || 30;
  const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
  const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<Parameters<typeof gapTurnOfProblem>[0]>;
  const routes = latestRoutes(join(cwd, "scripts", "brain-exam", "results"), Date.now() - days * 864e5);
  const byBranch = new Map<string, GapTurn[]>();
  for (const p of probs) { const r = routes.get(p.id); if (!r?.branch) continue; const t = gapTurnOfProblem(p); if (t) byBranch.set(r.branch, [...(byBranch.get(r.branch) ?? []), t]); }
  const now = new Date().toISOString();
  const out: unknown[] = []; const questions: string[] = [];
  console.log(`#752 分かれ道の細分化の案（試験の写し・前の${days}日の結果＋本番の60日の番 BRANCH_STONES）`);
  for (const b of BRANCH_STONES) {
    const turns = byBranch.get(b.branch) ?? [];
    const g0 = { source: "scene_grid" as const, foundation: "route.path", scene: null, station: `分:${b.branch}`, cause: "unknown" as const, what: `分かれ道「${b.name}」の材料の細分化`, count: turns.length, convs: turns.map((t) => t.conv), examIds: turns.map((t) => t.examId).filter((x): x is string => !!x), firstSeen: now, lastSeen: now };
    const g: Gap = { ...g0, key: gapKeyOf(g0) };
    const plan0 = subdivideGap(g, turns);
    // 本番の60日の番がまだ少ない（BRANCH_STONES の 数を集める・n<10）分かれ道は、試験の写しの番が多くても竹内さんには聞かない（推して決まりを作らない・先に数を集める）
    const plan = b.status === "数を集める" && plan0.needsOwner ? { ...plan0, needsOwner: false, question: null, needsData: true } : plan0;
    const bundle = examBundleOf(plan, turns, []);
    const prod = `本番の60日の番 ${b.n}（${b.status}）: ${b.moves.join("・") || "番が無い"}`;
    console.log(`\n${handoffDraftOf(plan, "作業員A", bundle)}\n- ${prod}`);
    if (plan.needsOwner) questions.push(`## ${b.name}（分:${b.branch}）\n${plan.question}\n（${prod}）`);
    out.push({ branch: b.branch, name: b.name, prodN: b.n, prodMoves: b.moves, examN: turns.length, plan, bundle });
  }
  const sum = out as Array<{ plan: { needsOwner: boolean; needsData: boolean; decidedGroups: unknown[] } }>;
  console.log(`\n計 ${out.length}: 決まる組あり ${sum.filter((x) => x.plan.decidedGroups.length).length}・竹内さんの決めが要る ${sum.filter((x) => x.plan.needsOwner).length}・数を集める ${sum.filter((x) => x.plan.needsData).length}`);
  const json = arg("json"); if (json) { writeFileSync(json, JSON.stringify({ builtAt: now, days, branches: out })); console.log(`書いた: ${json}`); }
  const qf = arg("questions"); if (qf) { writeFileSync(qf, `# 竹内さんへの確認の下書き（#752 分かれ道・作業員A・${now.slice(0, 10)}・統括役が出すか決める）\n\n${questions.join("\n\n") || "（決めが要る分かれ道は無い）"}\n`); console.log(`書いた: ${qf}`); }
}
