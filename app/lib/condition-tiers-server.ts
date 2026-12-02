// app/lib/condition-tiers-server.ts — 物件出しの条件の段（condition-tiers）を、お客様の会話のヒアリングの答えから作る（サーバー側・軽い読みだけ）
//
// 2026-12-02 作業員D（竹内さん 12/02 昼・統括役の頼み）: 列（desired_area・floor_plan）は LLM が要約した文で「なども」「1k5」が落ちる。
//   紐付いた会話の、お客様が送った一番新しい「埋まったフォーム」（condition-format.analyzeSumoraForm）を元の言葉のまま読む。
//   無ければ列から作る。スイッチ PROPERTY_CONDITION_TIERS（既定 off）。off の間は null（API は condition_tiers を返さない）。
//   読み: 会話1つ（property_customer_id）＋その会話のお客様の発言 最新40通（列は text と created_at だけ）。一覧（?view=list）では呼ばない。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { analyzeSumoraForm } from "./condition-format";
import { buildConditionTiers, type ConditionTiers, type TierInput } from "./condition-tiers";

type Env = Record<string, string | undefined>;
export const conditionTiersOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("PROPERTY_CONDITION_TIERS", env, STAGE_OFF);

export const FORM_LOOKBACK_MESSAGES = 40;

/** お客様の一番新しい埋まったフォームの答え（項目ごと）。無ければ null */
export async function latestFormValues(sb: SupabaseClient, customerId: string, parentId?: string | null): Promise<Record<string, string> | null> {
  const ids = [customerId, parentId].filter((x): x is string => !!x);
  const { data: convs } = await sb.from("conversations").select("id").in("property_customer_id", ids).limit(3);
  const convIds = ((convs ?? []) as Array<{ id: string }>).map((c) => c.id);
  if (!convIds.length) return null;
  const { data: msgs } = await sb.from("messages").select("text, created_at").in("conversation_id", convIds).eq("sender", "customer")
    .not("text", "is", null).order("created_at", { ascending: false }).limit(FORM_LOOKBACK_MESSAGES);
  for (const m of (msgs ?? []) as Array<{ text: string | null }>) {
    const v = analyzeSumoraForm(m.text);
    if (v.isFilledForm && Object.keys(v.values).length) return v.values;
  }
  return null;
}

/** 1人のお客様の段（スイッチ off・失敗は null） */
export async function loadConditionTiers(sb: SupabaseClient, row: { id: string; parent_customer_id?: string | null } & NonNullable<TierInput["columns"]>, env?: Env): Promise<ConditionTiers | null> {
  if (!conditionTiersOn(env)) return null;
  try {
    const form = await latestFormValues(sb, row.id, row.parent_customer_id ?? null);
    return buildConditionTiers({ form, columns: row, env });
  } catch (e) {
    console.warn("[condition-tiers] 読めなかった（段なしで続ける）:", e instanceof Error ? e.message : e);
    return null;
  }
}
