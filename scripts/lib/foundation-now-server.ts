// scripts/lib/foundation-now-server.ts — 今強化している土台の一覧を本番の DB から読む所（台帳 #2248 ②・読むだけ・LLM 0）
//
// 2027-01-01 作業員W1: 決まりは scripts/lib/foundation-now.ts（純関数）。ここは読むだけ（軽い: 7日の移り 100行ほど・その行の台帳・段の表・KB の段）。
//   読む物: work_item_events（item_id・at・to_stage）／work_items（題・段・出どころ・段・持ち主・スイッチ・kb_ids・作った時刻）／
//   rollout_overrides（スイッチの本番の段）／system_design_thinking（KB の段だけ）。本文は読まない。
import type { SupabaseClient } from "@supabase/supabase-js";
import { STAGED_SWITCHES } from "../../app/lib/switch-stage";
import type { Stage } from "../../app/lib/rollout";
import { foundationNowLines, foundationNowOf, FOUNDATION_NOW_DAYS, FOUNDATION_NOW_STAGES, type FnEvent, type FnItem, type FnSwitchStage, type FoundationNowRow } from "./foundation-now";
import { fetchAllRowsResult } from "./fetch-all-rows";

const ITEM_COLS = "id,title,stage,origin,priority,owner,switch_name,kb_ids,created_at";
export const stageText = (s: Stage): string => (s.kind === "pct" ? `pct:${s.pct}` : s.kind);

/** KB の頭8字 → 段（P0〜P3・無ければ null）。uuid の範囲で引く（字の前方一致が uuid の列に使えないため） */
export async function kbPriorityOf(sb: SupabaseClient, id8s: readonly string[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  const ks = [...new Set(id8s.map((k) => String(k).slice(0, 8).toLowerCase()).filter((k) => /^[0-9a-f]{8}$/.test(k)))];
  for (let i = 0; i < ks.length; i += 15) {
    const chunk = ks.slice(i, i + 15);
    const or = chunk.map((k) => `and(id.gte.${k}-0000-0000-0000-000000000000,id.lte.${k}-ffff-ffff-ffff-ffffffffffff)`).join(",");
    const { data, error } = await sb.from("system_design_thinking").select("id,priority").or(or).limit(200);
    if (error) throw new Error(`system_design_thinking: ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: string; priority: number | null }>) out.set(String(r.id).slice(0, 8), r.priority ?? null);
  }
  return out;
}

/** スイッチの本番の段: 段の表（全体の行＝bucket_key なし）→ コードの既定 → 見えない */
export async function switchStagesOf(sb: SupabaseClient, names: readonly string[]): Promise<(name: string) => FnSwitchStage> {
  const uniq = [...new Set(names.filter(Boolean))];
  const over = new Map<string, string>();
  if (uniq.length) {
    const { data, error } = await sb.from("rollout_overrides").select("switch_name,stage,bucket_key").in("switch_name", uniq);
    if (error) throw new Error(`rollout_overrides: ${error.message}`);
    for (const r of (data ?? []) as Array<{ switch_name: string; stage: string; bucket_key?: string | null }>) {
      if (r.bucket_key) continue;
      over.set(r.switch_name, String(r.stage));
    }
  }
  const code = new Map(STAGED_SWITCHES.map((s) => [s.name, stageText(s.defaultStage)]));
  return (name: string) => (over.has(name) ? { stage: over.get(name)!, src: "override" } : code.has(name) ? { stage: code.get(name)!, src: "code_default" } : { stage: "?", src: "none" });
}

export async function foundationNowFromDb(sb: SupabaseClient, o: { nowMs?: number; days?: number; max?: number; heading?: string } = {}): Promise<{ rows: FoundationNowRow[]; lines: string[] }> {
  const nowMs = o.nowMs ?? Date.now();
  const days = o.days ?? FOUNDATION_NOW_DAYS;
  const since = new Date(nowMs - days * 86_400_000).toISOString();
  // 2027-01-02 作業員W1: .limit(1000) は 1,000行で黙って切れる（試験 supabase-limit-guard が止めた）→頁で全部読む（7日の移りは 100行ほど・上限 20,000）
  const ev = await fetchAllRowsResult<FnEvent>((a, b) => sb.from("work_item_events").select("item_id,at,to_stage,from_stage,kind").gte("at", since).in("to_stage", [...FOUNDATION_NOW_STAGES]).order("at", { ascending: false }).order("id", { ascending: false }).range(a, b), { max: 20_000, label: "work_item_events" });
  if (ev.error) throw new Error(`work_item_events: ${ev.error.message}`);
  const events = (ev.data ?? []) as FnEvent[];
  const items = new Map<number, FnItem>();
  const ids = [...new Set(events.map((e) => e.item_id))];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb.from("work_items").select(ITEM_COLS).in("id", ids.slice(i, i + 200));
    if (error) throw new Error(`work_items: ${error.message}`);
    for (const r of (data ?? []) as FnItem[]) items.set(r.id, r);
  }
  const made = await fetchAllRowsResult<FnItem>((a, b) => sb.from("work_items").select(ITEM_COLS).gte("created_at", since).in("stage", [...FOUNDATION_NOW_STAGES]).order("id").range(a, b), { max: 20_000, label: "work_items（作った時から）" });
  if (made.error) throw new Error(`work_items（作った時から）: ${made.error.message}`);
  for (const r of (made.data ?? []) as FnItem[]) items.set(r.id, r);
  const all = [...items.values()];
  const kbP = await kbPriorityOf(sb, all.flatMap((r) => r.kb_ids ?? []));
  const switchStageOf = await switchStagesOf(sb, all.map((r) => r.switch_name ?? "").filter(Boolean));
  const rows = foundationNowOf({ events, items: all, kbP, switchStageOf, nowMs, days });
  return { rows, lines: foundationNowLines(rows, { max: o.max, days, heading: o.heading }) };
}
