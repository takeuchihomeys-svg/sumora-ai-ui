// scripts/lib/promise-overdue-reach.ts — 約束の一生の ④統括: 期限を過ぎた約束が、その間のブレインの番に渡ったか（台帳 #664・作業員L・2026-11-30・純関数・LLM なし・DB なし）
//   段ごとの表の ④ は「渡った数の物差しが無い」だった（読む所はあるが、番ごとに渡ったかを数えていない）。
//   元: B1（audit-promise-kept の約束の行・遅れ／期日超え・dueAt）と、ブレインの判断の記録（brain_decision_logs の digest.odp＝期限を過ぎた約束を材料に渡した数）。
//   窓＝期限から、果たした時刻（まだなら数えた時刻）まで。窓の中にブレインの番が1つでもあり、その番のどれかに odp があれば「渡った」。
import { parseOverduePromisesDigest } from "../../app/lib/conductor-overdue-promises";

export type ReachPromise = { conv: string; at: string; kind: string; state: string; dueAt?: string | null; fulfilledAt?: string | null };
export type ReachLog = { conv: string; at: string; odp?: string | null };
export type OverdueReach = {
  /** 期限を過ぎた（遅れ・期日超え）約束で、期限の時刻が分かる物 */ windows: number;
  /** 窓の中にブレインの番があった約束 */ withTurn: number;
  /** そのうち、窓の中の番のどれかに期限を過ぎた約束が渡っていた */ reached: number;
  /** 渡っていない約束（会話の頭8字・種類・期限）先頭10 */ missed: Array<{ conv: string; kind: string; dueAt: string }>;
};

export function overdueReachOf(promises: readonly ReachPromise[], logs: readonly ReachLog[], nowMs: number): OverdueReach {
  const byConv = new Map<string, ReachLog[]>();
  for (const l of logs) { const k = l.conv.slice(0, 8); byConv.set(k, [...(byConv.get(k) ?? []), l]); }
  const out: OverdueReach = { windows: 0, withTurn: 0, reached: 0, missed: [] };
  for (const p of promises) {
    if (p.state !== "late" && p.state !== "overdue") continue;
    const due = Date.parse(String(p.dueAt ?? ""));
    if (!Number.isFinite(due)) continue;
    const end = p.fulfilledAt ? Date.parse(p.fulfilledAt) : nowMs;
    if (!(end > due)) continue;
    out.windows++;
    const inWin = (byConv.get(p.conv.slice(0, 8)) ?? []).filter((l) => { const t = Date.parse(l.at); return t > due && t <= end; });
    if (!inWin.length) continue;
    out.withTurn++;
    if (inWin.some((l) => (parseOverduePromisesDigest(l.odp)?.n ?? 0) > 0)) out.reached++;
    else if (out.missed.length < 10) out.missed.push({ conv: p.conv.slice(0, 8), kind: p.kind, dueAt: new Date(due).toISOString().slice(0, 16) });
  }
  return out;
}
