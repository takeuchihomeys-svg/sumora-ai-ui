// app/lib/condition-tiers-server.ts — 物件出しの条件の段（condition-tiers）を、お客様の会話のヒアリングの答えから作る（サーバー側・軽い読みだけ）
//
// 2026-12-02 作業員D（竹内さん 12/02 昼・統括役の頼み）: 列（desired_area・floor_plan）は LLM が要約した文で「なども」「1k5」が落ちる。
//   紐付いた会話の、お客様が送った一番新しい「埋まったフォーム」（condition-format.analyzeSumoraForm）を元の言葉のまま読む。
//   無ければ列から作る。スイッチ PROPERTY_CONDITION_TIERS（既定 off）。off の間は null（API は condition_tiers を返さない）。
//   読み: 会話1つ（property_customer_id）＋その会話のお客様の発言 最新40通（列は text と created_at だけ）。一覧（?view=list）では呼ばない。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { analyzeSumoraForm } from "./condition-format";
import { buildConditionTiers, conditionTiersSummary, type ConditionTiers, type TierInput } from "./condition-tiers";

type Env = Record<string, string | undefined>;
export const conditionTiersOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("PROPERTY_CONDITION_TIERS", env, STAGE_OFF);

export const FORM_LOOKBACK_MESSAGES = 40;

/** お客様の一番新しい埋まったフォームの答え（項目ごと）。無ければ null */
export async function latestFormValues(sb: SupabaseClient, customerId: string, parentId?: string | null): Promise<Record<string, string> | null> {
  return (await latestCustomerMaterial(sb, customerId, parentId)).form;
}
/** フォームの答えと、フォームでない最近の発言（はっきりした通勤の言い方を拾う・condition-tiers TEXT_PHRASE_KINDS） */
export async function latestCustomerMaterial(sb: SupabaseClient, customerId: string, parentId?: string | null): Promise<{ form: Record<string, string> | null; texts: string[] }> {
  const ids = [customerId, parentId].filter((x): x is string => !!x);
  const { data: convs } = await sb.from("conversations").select("id").in("property_customer_id", ids).limit(3);
  const convIds = ((convs ?? []) as Array<{ id: string }>).map((c) => c.id);
  if (!convIds.length) return { form: null, texts: [] };
  const { data: msgs } = await sb.from("messages").select("text, created_at").in("conversation_id", convIds).eq("sender", "customer")
    .not("text", "is", null).order("created_at", { ascending: false }).limit(FORM_LOOKBACK_MESSAGES);
  let form: Record<string, string> | null = null;
  const texts: string[] = [];
  for (const m of (msgs ?? []) as Array<{ text: string | null }>) {
    const v = analyzeSumoraForm(m.text);
    if (v.isFilledForm && Object.keys(v.values).length) { if (!form) form = v.values; }
    else if (m.text && texts.length < 20) texts.push(m.text);
  }
  return { form, texts };
}

/** 1人のお客様の段（スイッチ off・失敗は null） */
export async function loadConditionTiers(sb: SupabaseClient, row: { id: string; parent_customer_id?: string | null } & NonNullable<TierInput["columns"]>, env?: Env): Promise<ConditionTiers | null> {
  if (!conditionTiersOn(env)) return null;
  try {
    const { form, texts } = await latestCustomerMaterial(sb, row.id, row.parent_customer_id ?? null);
    return buildConditionTiers({ form, columns: row, env, texts });
  } catch (e) {
    console.warn("[condition-tiers] 読めなかった（段なしで続ける）:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * 2026-12-02 午後 作業員D（統括役の決め＝条件の連携の地図の段3〜5 の届いた印）: 拡張の検索の回（search_audits の started）に、
 *   サーバーが作った条件の段の要約（conditionTiersSummary）を intended.condition_tiers として並べる。DB の列は足さない（intended JSONB の中）。
 *   スイッチ PROPERTY_CONDITION_TIERS（既定 off）。読み: お客様の行1つ＋会話の発言（loadConditionTiers と同じ）・書き: その回の行1つ。失敗は飛ばす。
 */
export async function recordTiersOnAudit(sb: SupabaseClient, runId: string, customerId: string, env?: Env): Promise<{ ok: boolean; skipped?: string; error?: string }> {
  if (!conditionTiersOn(env)) return { ok: true, skipped: "off" };
  try {
    const { data: row } = await sb.from("property_customers")
      .select("id, parent_customer_id, desired_area, floor_plan, rent_max, rent_min, building_age, walk_minutes, initial_cost_limit, move_in_time, preferences, ng_points, floor_area_min")
      .eq("id", customerId).maybeSingle();
    if (!row) return { ok: true, skipped: "no_customer" };
    const summary = conditionTiersSummary(await loadConditionTiers(sb, row as Parameters<typeof loadConditionTiers>[1], env));
    if (!summary) return { ok: true, skipped: "no_tiers" };
    const { data: au } = await sb.from("search_audits").select("intended").eq("run_id", runId).maybeSingle();
    const intended = (au?.intended && typeof au.intended === "object" ? au.intended : {}) as Record<string, unknown>;
    const { error } = await sb.from("search_audits").update({ intended: { ...intended, condition_tiers: summary } }).eq("run_id", runId);
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
