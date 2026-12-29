// scripts/lib/switch-mark-place-facts.ts — 流れの点検の「印の置き場の見張り」の行の読み（quality_daily の1行だけ・LLM 0・台帳 #1677 ③・2026-12-29 作業員W1）
//
// 統括役 12/29 9時台「両方にしてください」（晩の鎖に1行＋流れの点検にその数を読む1行・書く人と読む人をそろえる）:
//   書き手は晩の鎖の scripts/audit-switch-mark-places.ts --write（scripts/lib/exam-night-jobs.ts の nightZeroCostSteps）。
//   読むのは check-improve-flow の collectFlowFacts（この関数を1回呼ぶ）。形の読みと判定は improve-flow-bottlenecks の switchMarkPlaceFactOf・switchMarkPlaceVerdict。
//   書き手と読む頭の名簿は scripts/lib/flow-read-writers.ts（FLOW_READ_WRITERS）・止まりの見張りは scripts/lib/quality-chain-health.ts（NIGHT_JOBS）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { switchMarkPlaceFactOf, type SwitchMarkPlaceFact } from "./improve-flow-bottlenecks";

/** 一番新しい晩の1行（scope all）。行が無い・読めなければ null（判定は ？） */
export async function switchMarkPlaceFacts(sb: Pick<SupabaseClient, "from">): Promise<SwitchMarkPlaceFact | null> {
  const { data, error } = await sb.from("quality_daily").select("day,value,n,detail").eq("metric", "switch_mark_place_red").eq("scope", "all").order("day", { ascending: false }).range(0, 0);
  if (error) return null;
  return switchMarkPlaceFactOf((data ?? [])[0] ?? null);
}
