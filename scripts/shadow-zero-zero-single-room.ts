// scripts/shadow-zero-zero-single-room.ts — ZERO_ZERO_SINGLE_ROOM（1K/1R だけの方の敷礼0 +8 → +14）の影の比べ（読むだけ・DB に書かない・LLM なし）
//   2026-12-10 作業員F（統括役の頼み ②「試験ではなく影で・過去90日の 1K/1R だけのお客様のピックアップの並びを off/on で作り直し、🌟の順位が上がるか下がるかを数える」）
//   材料: scoring-learning-server.loadEpisodes（🌟の時点の候補 snapshot・売上サポの回 pickup・拡張の回 pool。選んだ物＝スタッフが実際に送った物）
//   off: 札そのまま／on: お客様の希望の間取りが 1R/1K だけの時、ZERO_ZERO を ZERO_ZERO_SINGLE_ROOM に置き換える（書いた方 MATCH・推した方 INFERRED は置き換えない＝本番と同じ）
//   点 = 50 + Σ reasonPoints（同点は平均の順位）。選んだ物の一番良い順位を off/on で比べる
//   お客様は物件顧客 id の頭8字だけ出す
//   npx tsx --env-file=.env.local scripts/shadow-zero-zero-single-room.ts [--days=90] [--show=10]
import { createClient } from "@supabase/supabase-js";
import { loadEpisodes } from "../app/lib/scoring-learning-server";
import type { Episode } from "../app/lib/scoring-learning";
import { reasonPoints, normalizeFloorPlanWant, BASE_SCORE } from "../app/lib/property-brain";
import { singleRoomOnly } from "../app/lib/zero-zero-single-room";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const days = Number(arg("days", "90"));
const show = Number(arg("show", "10"));
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");

/** 選んだ物の一番良い順位（1始まり・同点は平均） */
export function bestChosenRank(cands: Array<{ chosen: boolean; codes: string[] }>, swap: boolean): number | null {
  const score = (codes: string[]) => BASE_SCORE + codes.reduce((a, c) => a + reasonPoints(swap && c === "ZERO_ZERO" ? "ZERO_ZERO_SINGLE_ROOM" : c), 0);
  const s = cands.map((c) => ({ chosen: c.chosen, v: score(c.codes) }));
  let best: number | null = null;
  for (const x of s.filter((y) => y.chosen)) {
    const higher = s.filter((y) => y.v > x.v).length, same = s.filter((y) => y.v === x.v).length;
    const r = higher + (same + 1) / 2;
    if (best == null || r < best) best = r;
  }
  return best;
}

async function main() {
  const { episodes, counts } = await loadEpisodes(sb, { until: new Date().toISOString(), days });
  const ids = [...new Set(episodes.map((e) => e.customerId).filter((x): x is string => !!x))];
  const plan = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await sb.from("property_customers").select("id, floor_plan").in("id", ids.slice(i, i + 200));
    for (const r of (data ?? []) as Array<{ id: string; floor_plan: string | null }>) plan.set(r.id, r.floor_plan);
  }
  const single = episodes.filter((e) => e.customerId && singleRoomOnly(normalizeFloorPlanWant(plan.get(e.customerId) ?? "")));
  const res = { up: 0, down: 0, same: 0, noZZ: 0, top1Off: 0, top1On: 0, top3Off: 0, top3On: 0, n: 0 };
  const bySrc: Record<string, { up: number; down: number; same: number }> = {};
  const moved: Array<{ ep: Episode; off: number; on: number; chosenZZ: boolean }> = [];
  for (const e of single) {
    const off = bestChosenRank(e.cands, false), on = bestChosenRank(e.cands, true);
    if (off == null || on == null) continue;
    res.n++;
    if (!e.cands.some((c) => c.codes.includes("ZERO_ZERO"))) res.noZZ++;
    if (off <= 1) res.top1Off++; if (on <= 1) res.top1On++; if (off <= 3) res.top3Off++; if (on <= 3) res.top3On++;
    const k = on < off ? "up" : on > off ? "down" : "same";
    res[k]++;
    (bySrc[e.source] ??= { up: 0, down: 0, same: 0 })[k]++;
    if (k !== "same") moved.push({ ep: e, off, on, chosenZZ: e.cands.some((c) => c.chosen && c.codes.includes("ZERO_ZERO")) });
  }
  console.log(`期間 ${days}日・回 ${episodes.length}（${JSON.stringify(counts)}）`);
  console.log(`1K/1R だけのお客様の回: ${single.length}（順位が出せた ${res.n}・候補に書いていない敷礼0 ZERO_ZERO が無い回 ${res.noZZ}）`);
  console.log(`選んだ物（🌟）の順位: 上がった ${res.up}・下がった ${res.down}・同じ ${res.same}`);
  console.log(`1位: off ${res.top1Off} → on ${res.top1On}・3位以内: off ${res.top3Off} → on ${res.top3On}`);
  console.log(`材料ごと: ${JSON.stringify(bySrc)}`);
  for (const m of moved.slice(0, show)) {
    console.log(`  ${m.ep.source} ${String(m.ep.customerId).slice(0, 8)} ${m.ep.at.slice(0, 10)} 候補${m.ep.cands.length} 順位 ${m.off} → ${m.on}${m.chosenZZ ? "（選んだ物が敷礼0）" : "（選んでいない敷礼0が上がった）"}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
