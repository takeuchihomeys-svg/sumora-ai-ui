// scripts/lib/pref-map-backfill-core.ts — こだわりの地図の埋め戻しの1人分の決め（純関数・scripts/pref-map-backfill.ts が使う・作業員L2・2026-12-09）
import { buildConditionTiers } from "../../app/lib/condition-tiers";
import { readPrefMap, mergePrefMap, prefMapRuleItems, type PrefItem, type PrefMap } from "../../app/lib/pref-map";

export type BackfillRow = { id: string; status: string | null; condition_tiers: unknown } & Record<string, unknown>;

/** 1人の足す項目（純関数）: merged は外す・地図にある項目は触らない・無い項目だけ足す */
export function backfillOf(row: BackfillRow, at: string): { why: string; add: PrefItem[]; next: PrefMap | null; prev: PrefMap | null } {
  const prev = readPrefMap(row as { condition_tiers?: unknown });
  if (String(row.status ?? "") === "merged") return { why: "merged（外す）", add: [], next: null, prev };
  const columns = {
    desired_area: (row.desired_area as string | null) ?? null, floor_plan: (row.floor_plan as string | null) ?? null,
    rent_max: (row.rent_max as number | null) ?? null, rent_min: (row.rent_min as number | null) ?? null,
    building_age: (row.building_age as number | null) ?? null, walk_minutes: (row.walk_minutes as number | null) ?? null,
    initial_cost_limit: (row.initial_cost_limit as number | null) ?? null, move_in_time: (row.move_in_time as string | null) ?? null,
    preferences: (row.preferences as string | null) ?? null, ng_points: (row.ng_points as string | null) ?? null, floor_area_min: (row.floor_area_min as number | null) ?? null,
  };
  if (!Object.values(columns).some((v) => v != null && String(v).trim() !== "")) return { why: "条件の列が空", add: [], next: null, prev };
  let t: ReturnType<typeof buildConditionTiers> = null;
  try { t = buildConditionTiers({ columns }); } catch (e) { return { why: `読めない（${String(e instanceof Error ? e.message : e).slice(0, 40)}）`, add: [], next: null, prev }; }
  const rule = prefMapRuleItems(t?.parts ?? []);
  if (!rule.length) return { why: "決定論で読める項目が0", add: [], next: null, prev };
  const have = new Set((prev?.items ?? []).map((x) => x.item));
  const add: PrefItem[] = rule.filter((r) => !have.has(r.item)).map((r) => ({
    item: r.item, strength: r.strength, emphasis: false, relax_rank: null, quote: (r.texts[0] ?? "").slice(0, 30), src: "columns", at,
  }));
  if (!add.length) return { why: "地図あり・足す項目なし", add: [], next: null, prev };
  return { why: prev ? "地図あり・足りない項目を足す" : "地図なし・新しく作る", add, next: mergePrefMap(prev, add, { at, conv: "backfill", full: false }), prev };
}

