// app/lib/scope-add-repair-server.ts — scope-add-repair.ts の DB の口（作業員E (b)②・2026-12-09）
// スイッチ SCOPE_ADD_REPAIR（段階で読む・既定 off）。off の時は DB を読まずに何もしない。
// brain-core のブレインの後（条件の言い直しが permanent と決まった番）から fire-and-forget で呼ぶ。失敗は warn だけ（本処理を止めない）。
import { supabase } from "@/app/lib/supabase-server";
import { recordConditionHistory } from "@/app/lib/condition-history";
import { stagedOn, STAGE_OFF } from "@/app/lib/switch-stage";
import { planScopeAddRepair, SCOPE_ADD_SOURCE } from "@/app/lib/scope-add-repair";
import type { HistoryRowLite } from "@/app/lib/condition-change-scope";
import type { CondScopeItem } from "@/app/lib/cond-scope-brain";

export const scopeAddRepairOn = (env: Record<string, string | undefined> = process.env) => stagedOn("SCOPE_ADD_REPAIR", env, STAGE_OFF);

export async function applyScopeAddRepair(input: {
  conversationId: string;
  sinceIso: string | null | undefined;
  scope: string | null | undefined;
  items: ReadonlyArray<CondScopeItem> | null | undefined;
}): Promise<{ updates: Record<string, string>; notes: string[] } | null> {
  if (!scopeAddRepairOn() || input.scope !== "permanent" || !input.sinceIso || !input.items?.some((i) => i.op === "add")) return null;
  try {
    const { data: conv } = await supabase.from("conversations").select("property_customer_id").eq("id", input.conversationId).maybeSingle();
    const pcId = (conv?.property_customer_id as string | null | undefined) ?? null;
    if (!pcId) return null;
    const { data: pc } = await supabase.from("property_customers").select("floor_plan, desired_area").eq("id", pcId).maybeSingle();
    if (!pc) return null;
    const since = new Date(Date.parse(input.sinceIso) - 10_000).toISOString();
    const { data: hist } = await supabase.from("property_condition_history")
      .select("changed_field, old_value, new_value, created_at, source_message_id")
      .eq("property_customer_id", pcId).in("changed_field", ["floor_plan", "desired_area"]).gte("created_at", since)
      .order("created_at", { ascending: true }).limit(50);
    const plan = planScopeAddRepair((hist ?? []) as Array<HistoryRowLite & { source_message_id?: string | null }>, pc as Record<string, unknown>, input.sinceIso, input.items);
    if (!Object.keys(plan.updates).length) {
      if (plan.notes.length) console.log(JSON.stringify({ tag: "condition-scope:add-repair-skip", conversationId: input.conversationId, pcId, notes: plan.notes }));
      return plan;
    }
    const { error } = await supabase.from("property_customers").update({ ...plan.updates, updated_at: new Date().toISOString() }).eq("id", pcId);
    if (error) { console.warn("[scope-add-repair]", error.message); return null; }
    void recordConditionHistory(supabase, pcId, pc as Record<string, unknown>, plan.updates, SCOPE_ADD_SOURCE).catch(() => {});
    console.log(JSON.stringify({ tag: "condition-scope:add-repair", conversationId: input.conversationId, pcId, fields: Object.keys(plan.updates), notes: plan.notes }));
    return plan;
  } catch (e) {
    console.warn("[scope-add-repair] failed:", e instanceof Error ? e.message : e);
    return null;
  }
}
