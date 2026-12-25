// scripts/lib/backplan-hit.ts — 逆算の計画の この先 の当たりを、材料が実際に出す太い道（route-backplan.aheadOf）で数える（純関数・DB 0・LLM 0・台帳 #745）
//
// 2026-12-25 作業員W2（台帳 #745「申込から逆算した計画の土台 … ＋2手先の当たりの物差し」・12/25 08:30 統括役 #1723 で作業員A→W2）:
//   毎晩の route:backplan_hit2（9.9%＝9/91・12/24）は audit-route-backplan-hit が本線の固定の2駅（MAIN_ROUTE.slice(k+1, k+3)）で数えた物で、
//   材料（APPLY_ROUTE_BACKPLAN の route_backplan.ahead）が 11/26 の直し①から出している太い道（THICK_PATH）の2手先ではなかった＝材料の2手先の物差しが無かった
//   （太い道は1手先 route:backplan_thick_hit1 だけ）。12/24 の照らしの json で数えると 太い道の2手先 18.0%（16/89）・2つ目の変わり目が この先3駅のどれか 50.6%（45/89）。
//   数え方は audit-route-backplan-miss の outs と同じ（その番より後の本線の番で、駅が変わった1つ目・2つ目）:
//     1手先＝1つ目の変わり目がある番が分母（今の route:backplan_thick_hit1 と同じ）／2手先＝2つ目の変わり目があり、太い道に2手先がある番が分母
export type HitOut = { node: string; thick: readonly string[]; changes: readonly string[] };
export type ThickHits = { n1: number; h1: number; n2: number; h2: number; in3: number };

export function thickHitsOf(outs: readonly HitOut[]): ThickHits {
  const r: ThickHits = { n1: 0, h1: 0, n2: 0, h2: 0, in3: 0 };
  for (const o of outs) {
    if (o.changes[0]) { r.n1++; if (o.thick[0] === o.changes[0]) r.h1++; }
    if (o.changes[1] && o.thick[1]) { r.n2++; if (o.thick[1] === o.changes[1]) r.h2++; if (o.thick.includes(o.changes[1])) r.in3++; }
  }
  return r;
}
export const pctOf = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);

/** quality_daily の行（2手先・detail に3駅のどれか・本線の2手先と並べる値）。2手先の分母が0の晩は value null（0% と読ませない） */
export function thickHit2Row(day: string, h: ThickHits, source: string, mainHit2: number | null = null): { day: string; metric: string; scope: string; value: number | null; n: number; detail: Record<string, unknown>; source: string } {
  return { day, metric: "route:backplan_thick_hit2", scope: "takeuchi", value: pctOf(h.h2, h.n2), n: h.n2, detail: { in3: pctOf(h.in3, h.n2), hit: h.h2, in3_hit: h.in3, ...(mainHit2 != null ? { main_hit2: mainHit2 } : {}) }, source };
}
