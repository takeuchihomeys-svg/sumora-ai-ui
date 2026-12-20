// app/lib/condition-tiers-store.ts — 条件の段（第一・第二）を property_customers.condition_tiers に保存する（作業員L 2代目・2026-12-08）
//
// 竹内さんの依頼 12/08（物件検索＝最優先・竹内さんの OK 済み: 列 condition_tiers jsonb・null 可）:
//   お客様の第一希望・第二希望と条件の読みを、条件の要約と拡張の検索までつなぐ。読みの正本は condition-tiers.ts（buildConditionTiers）。
//   今までは GET /api/property-customers?id= のたびに会話を読んで段を作っていた（時間切れで null になることがあった）。
//   条件を書いた後（condition-history.recordConditionHistory＝「必ず UPDATE 成功後に呼ぶ」決まりの1か所）に段を作り直して列に保存し、
//   GET は保存した段を返す（無い時だけ今まで通りその場で作る）。拡張の condition-tiers-ext.js が読む形（tiers[].rank・floor_plans・
//   floor_area_min・room_jo_min・retry.minResults）に合わせる。エリアの駅は入れない（作業員D の desired_area 側・12/08）。
// スイッチ CONDITION_TIERS_STORE（段階で読む・既定 off）。off の間は保存も読みも今まで通り。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import type { ConditionTiers, CondItem } from "./condition-tiers";

type Env = Record<string, string | undefined>;
export const conditionTiersStoreOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("CONDITION_TIERS_STORE", env, STAGE_OFF);

/** 列に保存する形（版 v・作った時刻 at・元 source）。拡張は tiers と retry だけ読む */
export type StoredTier = { rank: 1 | 2; floor_plans: string[]; floor_area_min: number | null; room_jo_min: number | null; rent_max: number | null; changed: CondItem[]; relax?: boolean; line: string };
export type StoredConditionTiers = { v: 1; at: string; source: "form" | "columns"; tiers: StoredTier[]; retry: { minResults: number }; renovated_first: boolean; unsure: CondItem[] };

/** 段の読み → 保存する形（純関数）。段が1つも無ければ null（保存しない） */
export function storedConditionTiersOf(t: ConditionTiers | null | undefined, atIso: string): StoredConditionTiers | null {
  if (!t || !Array.isArray(t.tiers) || !t.tiers.length) return null;
  return {
    v: 1, at: atIso, source: t.source,
    tiers: t.tiers.map((x) => ({
      rank: x.rank, floor_plans: [...x.floor_plans], floor_area_min: x.floor_area_min ?? null, room_jo_min: x.room_jo_min ?? null, rent_max: x.rent_max ?? null,
      changed: [...(x.changed ?? [])], ...(x.relax ? { relax: true } : {}), line: x.line,
    })),
    retry: { minResults: t.retry?.minResults ?? 5 },
    renovated_first: !!t.renovated_first,
    unsure: [...new Set((t.unsure ?? []).map((u) => u.item))],
  };
}

/** 保存した段が使える形か（純関数・拡張の tiersOf と同じ見方＋版） */
export function isStoredConditionTiers(x: unknown): x is StoredConditionTiers {
  const o = x as StoredConditionTiers | null;
  return !!o && typeof o === "object" && o.v === 1 && Array.isArray(o.tiers) && o.tiers.length > 0 && o.tiers.every((t) => (t.rank === 1 || t.rank === 2) && Array.isArray(t.floor_plans));
}

/** 2026-12-08 作業員L 2代目: 同じ列に置いた検索の形（ブレインの決定・search-mode-brain）を取り出す（純関数） */
export function storedSearchModeOf(x: unknown): Record<string, unknown> | null {
  const sm = (x as { search_mode?: unknown } | null)?.search_mode;
  return sm && typeof sm === "object" && typeof (sm as { mode?: unknown }).mode === "string" ? (sm as Record<string, unknown>) : null;
}

/** 中身が同じなら書かない（at を除いて比べる・純関数） */
export function sameStoredTiers(a: unknown, b: StoredConditionTiers | null): boolean {
  if (!isStoredConditionTiers(a) || !b) return false;
  const strip = (x: StoredConditionTiers) => JSON.stringify({ ...x, at: "", search_mode: undefined }); // 検索の形（search_mode）は段とは別に書く
  return strip(a) === strip(b);
}

/**
 * GET ?id= で返す段を選ぶ（純関数）: スイッチ on で保存した段があれば、その場で作った段（area・parts を持つ）に保存した tiers・retry を重ねる。
 *   その場で作れなかった（時間切れ・off）時は保存した段だけを返す＝拡張は tiers と retry を読めば足りる。off の時は今まで通り（その場の段）。
 */
export function tiersForResponse(live: Record<string, unknown> | null, stored: unknown, on: boolean): Record<string, unknown> | null {
  if (!on || !isStoredConditionTiers(stored)) return live;
  if (!live) return { ...stored, stored: true };
  return { ...live, tiers: stored.tiers, retry: stored.retry, stored_at: stored.at };
}

/** 段に効く列（読み直す列） */
export const TIER_COLUMNS = "id,parent_customer_id,desired_area,floor_plan,rent_max,rent_min,building_age,walk_minutes,initial_cost_limit,move_in_time,preferences,ng_points,floor_area_min,other_requests,condition_tiers";

/**
 * 条件を書いた後に段を作り直して保存する（サーバー・失敗は飛ばす＝条件の書き込みは止めない）。
 *   読み: お客様の行1つ＋会話の発言（loadConditionTiers と同じ・時間切れあり）。書き: 中身が変わった時だけ列1つ。
 */
export async function saveConditionTiersAfterWrite(db: SupabaseClient, pcId: string, env?: Env): Promise<{ saved: boolean; why: string }> {
  try {
    if (!conditionTiersStoreOn(env)) return { saved: false, why: "off" };
    // 2026-12-15 作業員W3（PREF_MAP_COLUMNS_SYNC・既定 off・pref-map-columns-sync.ts）: on の時だけ status も読み、地図の src=columns の項目を今の列で付け直す
    const pms = await import("./pref-map-columns-sync");
    const syncOn = pms.prefMapColumnsSyncOn(env);
    const { data: row } = await db.from("property_customers").select(syncOn ? `${TIER_COLUMNS},status` : TIER_COLUMNS).eq("id", pcId).maybeSingle();
    if (!row) return { saved: false, why: "行が無い" };
    const nowIso = new Date().toISOString();
    const sync = syncOn ? pms.prefMapColumnsSync(row as unknown as import("./pref-map-columns-sync").SyncRow, nowIso) : null;
    if (sync?.next) console.log(JSON.stringify({ tag: "condition-tiers-store:pref-map-columns-sync", pc: pcId.slice(0, 8), why: sync.why, changes: sync.changes.map((c) => `${c.item}:${c.kind}`) }));
    const { loadConditionTiers } = await import("./condition-tiers-server");
    const t = await loadConditionTiers(db, row as never, env);
    const next = storedConditionTiersOf(t, nowIso);
    const cur = (row as { condition_tiers?: unknown }).condition_tiers;
    // 2026-12-08 作業員L 2代目: 同じ入れ物に置いたブレインの検索の形（search_mode）は消さずに残す
    // 2026-12-09 作業員C: こだわりの地図（pref_map・pref-map.ts）も同じく残す（段の作り直しで地図を消さない）
    const { keepExtrasOf } = await import("./pref-map");
    const keep = { ...keepExtrasOf(cur), ...(sync?.next ? { pref_map: sync.next } : {}) };
    if (!next || sameStoredTiers(cur, next)) {
      // 段は今の保存のまま。地図だけ付け直す時は、今の入れ物（段・search_mode）を残して地図だけ書く
      if (!sync?.next) return { saved: false, why: next ? "同じ" : "段が無い（今の保存は残す）" };
      const base = cur && typeof cur === "object" ? (cur as Record<string, unknown>) : {};
      const { error } = await db.from("property_customers").update({ condition_tiers: { ...base, ...keep } }).eq("id", pcId);
      if (error) return { saved: false, why: error.message };
      return { saved: true, why: "地図だけ付け直した" };
    }
    const { error } = await db.from("property_customers").update({ condition_tiers: { ...next, ...keep } }).eq("id", pcId);
    if (error) return { saved: false, why: error.message };
    return { saved: true, why: sync?.next ? "保存した（地図も付け直した）" : "保存した" };
  } catch (e) {
    return { saved: false, why: e instanceof Error ? e.message : String(e) };
  }
}
