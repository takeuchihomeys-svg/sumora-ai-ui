// scripts/lib/conductor-decision-load.ts — 統括の判断書 v1 の毎朝の1行の読み（軽い読み2つ・LLM 0・本文と会話 id は出さない）
//
// 2026-12-25 作業員W2（統括役の決め 12/25 (a)「判断書でもこの数を毎日見て、減るかを物差しにしてください」）:
//   ① brain_decision_logs の digest.cdv（判断書の短い形・3日・YUMA は外す）
//   ② quality_daily の物差し route:station_misread_move（竹内さんの手と地図の位置の不一致・遅れ／別の道／先）と route:station_misread（今どこの読み違い）の直近2日
//   1行は app/lib/conductor-decision.conductorDecisionMorningLine（純関数）。止める: CONDUCTOR_DECISION_RECORD=off（出さない）
import type { SupabaseClient } from "@supabase/supabase-js";
import { conductorDecisionMorningLine, conductorDecisionRecordOn, type YardRow } from "../../app/lib/conductor-decision";
import { YUMA_CONVERSATION_ID } from "../../app/lib/test-conversations";

export const DECISION_YARD_METRICS = ["route:station_misread_move", "route:station_misread_move:behind", "route:station_misread_move:other_path", "route:station_misread_move:ahead", "route:station_misread"] as const;
export const on = conductorDecisionRecordOn;

export async function conductorDecisionMorningLineLoad(sb: SupabaseClient, nowMs = Date.now()): Promise<string> {
  const since = new Date(nowMs - 3 * 86_400_000).toISOString();
  const { data, count, error } = await sb.from("brain_decision_logs").select("cdv:digest->cdv", { count: "exact" })
    .gte("created_at", since).eq("source", "brain_core").neq("conversation_id", YUMA_CONVERSATION_ID).limit(3000);
  if (error) return `- 統括の判断書: 判断の記録を読めなかった（${error.message.slice(0, 60)}）`;
  const dayFrom = new Date(nowMs + 9 * 3_600_000 - 4 * 86_400_000).toISOString().slice(0, 10);
  const { data: qd } = await sb.from("quality_daily").select("day, metric, value, n").in("metric", [...DECISION_YARD_METRICS]).gte("day", dayFrom).limit(60);
  return conductorDecisionMorningLine((data ?? []) as Array<{ cdv?: unknown }>, count ?? (data ?? []).length, (qd ?? []) as YardRow[]);
}
