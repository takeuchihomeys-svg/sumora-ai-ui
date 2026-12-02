// app/lib/tier-fit-judge-server.ts — 物件の判定に条件の段の札を足す所（サーバー・呼ぶ所は1行・塊はここ）
//   2026-12-02 作業員C（統括役の決め・竹内さんの決め 38・D の condition-tiers）: PROPERTY_CONDITION_TIERS（段階で読む・既定 off）が on の時だけ、
//   お客様の段（loadConditionTiers＝行1つ＋会話の発言）を読み、判定ごとに tierFitOf の札（TIER_1/TIER_2/TIER_NONE/JO_UNKNOWN）と点を足す。
//   読めない・段が無い・off の時は今まで通り（同じ物を返す）。帖の数字は記録の1行にも出さない（決め38③）。
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Judgment } from "./property-brain";
import { applyTierFit, tierFitCounts } from "./tier-fit-judge";

const TIER_COLS = "id, parent_customer_id, desired_area, floor_plan, rent_max, rent_min, building_age, walk_minutes, initial_cost_limit, move_in_time, preferences, ng_points, floor_area_min";

async function tiersOf(sb: SupabaseClient, customerId: string | null | undefined) {
  if (!customerId) return null;
  const cts = await import("./condition-tiers-server");
  if (!cts.conditionTiersOn()) return null;
  try {
    const { data } = await sb.from("property_customers").select(TIER_COLS).eq("id", customerId).maybeSingle();
    if (!data) return null;
    const t = await cts.loadConditionTiers(sb, data as Parameters<typeof cts.loadConditionTiers>[1]);
    return t?.tiers?.length ? t.tiers : null;
  } catch (e) {
    console.warn("[tier-fit-judge] 段を読めなかった（札なしで続ける）:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** judge の判定の並びに段の札を足す（off・段なしは同じ並び） */
export async function applyTierFitToJudgments(sb: SupabaseClient, customerId: string | null | undefined, judgments: Judgment[], prefWeight?: ((code: string) => number) | null, where = "judge"): Promise<Judgment[]> {
  const tiers = await tiersOf(sb, customerId);
  if (!tiers) return judgments;
  const out = judgments.map((j) => applyTierFit(j, tiers, prefWeight));
  console.log(JSON.stringify({ tag: "property-brain:tier-fit", where, customer: String(customerId).slice(0, 8), n: out.length, tiers: tiers.length, counts: tierFitCounts(out) }));
  return out;
}

/** 売上サポの記録（recordPickupBatch）の items の judgment に段の札を足す（その場で書き換える） */
export async function applyTierFitToItems(sb: SupabaseClient, customerId: string | null | undefined, items: Array<{ judgment?: Judgment | null }>, prefWeight?: ((code: string) => number) | null): Promise<void> {
  const tiers = await tiersOf(sb, customerId);
  if (!tiers) return;
  for (const it of items) if (it.judgment) it.judgment = applyTierFit(it.judgment, tiers, prefWeight);
  console.log(JSON.stringify({ tag: "property-brain:tier-fit", where: "pickup-batch", customer: String(customerId).slice(0, 8), n: items.length, tiers: tiers.length, counts: tierFitCounts(items.flatMap((it) => (it.judgment ? [it.judgment] : []))) }));
}
