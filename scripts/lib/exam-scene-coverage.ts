// scripts/lib/exam-scene-coverage.ts — 試験の問題を地図の場面（駅・分かれ道・細かい状態）で数え、本番の竹内さん本人の番の多さと比べる純関数（2026-11-29 作業員A・竹内さん 11/29「試験の弱い部分強化する・土台もつくって細分化して連携」）
//   問題の場面: problems.json の問題（会話 id・番の時刻）を照らしの json（audit-route-progress-takeuchi --json・番ごとの node／branch／sub1）の同じ会話で一番近い番（30分の内）に当てる。
//   照らしに無い問題（照らしの窓の外・会話が照らしに無い）は「照らしの外」に数える＝場面が分からない（数えない理由として出す）。
//   本番の多さ: 照らしの番のうち竹内さん本人（writer=takeuchi）の番を場面ごとに数える。
//   弱い所＝本番の割合に比べて問題の割合が低い場面（不足＝本番の割合−問題の割合・大きい順）。問題が0の場面は不足が同じなら先。
export type CovProblem = { id: string; conv: string; at: string };
export type CovRoute = { conv: string; at: string; node: string | null; branch: string | null; sub1?: string | null; writer?: string | null };
export type SceneCov = { scene: string; prod: number; problems: number; ids: string[]; prodShare: number; probShare: number; deficit: number };

const MATCH_MS = 30 * 60_000;
const t = (s: string) => Date.parse(s);
export const sceneOfRoute = (r: Pick<CovRoute, "node" | "branch" | "sub1">, o: { sub?: boolean } = {}): string => {
  const base = r.branch ? `分:${r.branch}` : r.node ?? "場面なし";
  return o.sub && r.sub1 ? `${base}›${r.sub1}` : base;
};

/** 問題を照らしの番に当てる（同じ会話で一番近い番・30分の内）。当たらなければ null */
export function matchProblem(p: CovProblem, byConv: ReadonlyMap<string, readonly CovRoute[]>): CovRoute | null {
  const rs = byConv.get(p.conv.slice(0, 8)) ?? [];
  let best: CovRoute | null = null, bestD = Infinity;
  for (const r of rs) { const d = Math.abs(t(r.at) - t(p.at)); if (Number.isFinite(d) && d < bestD) { best = r; bestD = d; } }
  return best && bestD <= MATCH_MS ? best : null;
}

export function sceneCoverage(problems: readonly CovProblem[], route: readonly CovRoute[], o: { sub?: boolean } = {}): { scenes: SceneCov[]; outside: string[]; prodTotal: number; probMatched: number } {
  const byConv = new Map<string, CovRoute[]>();
  for (const r of route) (byConv.get(r.conv.slice(0, 8)) ?? byConv.set(r.conv.slice(0, 8), []).get(r.conv.slice(0, 8))!).push(r);
  const prod = new Map<string, number>();
  for (const r of route) if (r.writer === "takeuchi") { const s = sceneOfRoute(r, o); prod.set(s, (prod.get(s) ?? 0) + 1); }
  const prob = new Map<string, string[]>();
  const outside: string[] = [];
  for (const p of problems) {
    const r = matchProblem(p, byConv);
    if (!r) { outside.push(p.id); continue; }
    const s = sceneOfRoute(r, o); (prob.get(s) ?? prob.set(s, []).get(s)!).push(p.id);
  }
  const prodTotal = [...prod.values()].reduce((a, b) => a + b, 0);
  const probMatched = problems.length - outside.length;
  const scenes = [...new Set([...prod.keys(), ...prob.keys()])].map((scene) => {
    const pr = prod.get(scene) ?? 0, ids = prob.get(scene) ?? [];
    const prodShare = prodTotal ? pr / prodTotal : 0, probShare = probMatched ? ids.length / probMatched : 0;
    return { scene, prod: pr, problems: ids.length, ids, prodShare, probShare, deficit: prodShare - probShare };
  }).sort((a, b) => b.deficit - a.deficit || a.problems - b.problems || b.prod - a.prod);
  return { scenes, outside, prodTotal, probMatched };
}
