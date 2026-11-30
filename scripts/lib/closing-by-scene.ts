// scripts/lib/closing-by-scene.ts — 土台「決めに行く」の物差し（竹内さんが決めに行った番とブレインの一手の当たり外れ）を場面（申込までの地図の駅・分かれ道）で分ける純関数（台帳 #766・2026-11-29 作業員A）
//   元は2つの json を突き合わせる（DB なし）: ①scripts/audit-closing-takeuchi.ts --json（番ごとの決めに行った／ブレイン／verdict・会話の頭8字・お客様の番の時刻）
//   ②scripts/audit-route-progress-takeuchi.ts --json の照らし（番ごとの駅 node・分かれ道 branch）。同じ会話で時刻が一番近い照らしの番（30分の内）の場面を使う。無ければ「場面なし」。
//   verdict は app/lib/closing-chance.ts のまま（both＝両方決めに行った・missed＝竹内さんだけ＝ブレインの見逃し・early＝ブレインだけ＝早すぎ・neither）
export type ClosingIn = { conv: string; at: string; takeuchiClose: boolean; brainClose: boolean; verdict: "both" | "missed" | "early" | "neither"; applied14: boolean | null };
export type RouteIn = { conv: string; at: string; node: string | null; branch: string | null };
export type ClosingScene = { scene: string; n: number; takeuchiClose: number; brainClose: number; both: number; missed: number; early: number; applied14: number; applied14N: number };

const MATCH_MS = 30 * 60_000;
const t = (s: string) => Date.parse(s.length === 16 ? `${s}:00Z` : s);

export function sceneOfTurn(c: Pick<ClosingIn, "conv" | "at">, byConv: ReadonlyMap<string, readonly RouteIn[]>): string {
  const rs = byConv.get(c.conv.slice(0, 8)) ?? [];
  const at = t(c.at);
  let best: RouteIn | null = null, bestD = Infinity;
  for (const r of rs) { const d = Math.abs(t(r.at) - at); if (Number.isFinite(d) && d < bestD) { best = r; bestD = d; } }
  if (!best || bestD > MATCH_MS) return "場面なし";
  return best.branch ? `分:${best.branch}` : best.node ?? "場面なし";
}

/** 決めに行く番を場面ごとに数える（純関数）。決めに行く話の無い番（neither）は数えない＝場面の n は決めに行った／行くべきだった番 */
export function closingByScene(closing: readonly ClosingIn[], route: readonly RouteIn[]): ClosingScene[] {
  const byConv = new Map<string, RouteIn[]>();
  for (const r of route) (byConv.get(r.conv.slice(0, 8)) ?? byConv.set(r.conv.slice(0, 8), []).get(r.conv.slice(0, 8))!).push(r);
  const by = new Map<string, ClosingScene>();
  for (const c of closing) {
    if (c.verdict === "neither") continue;
    const scene = sceneOfTurn(c, byConv);
    const s = by.get(scene) ?? { scene, n: 0, takeuchiClose: 0, brainClose: 0, both: 0, missed: 0, early: 0, applied14: 0, applied14N: 0 };
    s.n++;
    if (c.takeuchiClose) s.takeuchiClose++;
    if (c.brainClose) s.brainClose++;
    s[c.verdict]++;
    if (c.takeuchiClose && c.applied14 != null) { s.applied14N++; if (c.applied14) s.applied14++; }
    by.set(scene, s);
  }
  return [...by.values()].sort((a, b) => b.n - a.n);
}
