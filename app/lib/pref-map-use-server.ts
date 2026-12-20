// app/lib/pref-map-use-server.ts — こだわりの地図を使う側 ⑤⑥⑦ のスイッチと DB の読み（サーバーだけ・作業員L 2代目・2026-12-09）
//   純関数は pref-map-use.ts。地図は readPrefMap だけで読む（作業員C の約束）。どのスイッチも off の時は DB を読まず null／空を返す＝今まで通り。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { readPrefMap, type PrefMap } from "./pref-map";
import { prefMustFitLine } from "./pref-map-use";

type Env = Record<string, string | undefined>;
const envOf = (): Env => (typeof process !== "undefined" ? process.env : {});
/** ⑤ 送る物件の判定 */
export const prefMapJudgeOn = (env: Env = envOf()) => stagedOn("PREF_MAP_JUDGE", env, STAGE_OFF);
/** ⑤' 🌟の並べの DeepSeek に地図の1行 */
export const prefMapRankOn = (env: Env = envOf()) => stagedOn("PREF_MAP_RANK", env, STAGE_OFF);
/** ⑥ 送れる候補の2択の材料 */
export const searchResultPrefLineOn = (env: Env = envOf()) => stagedOn("SEARCH_RESULT_PREF_LINE", env, STAGE_OFF);
/** ⑦ 設備の希望の強さを地図から */
export const prefMapEquipOn = (env: Env = envOf()) => stagedOn("PREF_MAP_EQUIP", env, STAGE_OFF);
/** ⑦' AIX【物件について】→設備について の先入れ */
export const prefMapAixAboutOn = (env: Env = envOf()) => stagedOn("PREF_MAP_AIX_ABOUT", env, STAGE_OFF);

/** 地図を読む（読めない・無い時は null）。on のスイッチがある時だけ呼ぶ */
export async function loadPrefMap(sb: SupabaseClient, propertyCustomerId: string | null | undefined): Promise<PrefMap | null> {
  if (!propertyCustomerId) return null;
  try {
    const { data } = await sb.from("property_customers").select("condition_tiers").eq("id", propertyCustomerId).maybeSingle();
    return readPrefMap((data ?? null) as { condition_tiers?: unknown } | null);
  } catch {
    return null;
  }
}

/** 判定と設備の照合に渡す地図（PREF_MAP_JUDGE・PREF_MAP_EQUIP のどちらも off なら読まない） */
export async function prefMapForJudge(sb: SupabaseClient, propertyCustomerId: string | null | undefined): Promise<{ judge: PrefMap | null; equip: PrefMap | null }> {
  const j = prefMapJudgeOn(), e = prefMapEquipOn();
  if (!j && !e) return { judge: null, equip: null };
  const map = await loadPrefMap(sb, propertyCustomerId);
  if (map) console.log(JSON.stringify({ tag: "pref-map:judge", propertyCustomerId, judge: j, equip: e, items: map.items.length }));
  return { judge: j ? map : null, equip: e ? map : null };
}

/**
 * ⑥ 材料の1行（brain-core は式の中で呼ぶだけ・分かれ道はここ）。off・物件出しの客が無い・地図が無い・候補が無い時は空。
 *   今送れる候補は two-stage.freshPickupReady と同じ線（expired なし・3日以内・最後に物件を送った時刻より後）
 */
export async function prefMustFitMaterial(sb: SupabaseClient, propertyCustomerId: string | null | undefined, conversationId: string, lastPropertiesSentAt: string | null | undefined, marks?: Record<string, number>, postApply = false): Promise<string> {
  if (postApply || !searchResultPrefLineOn() || !propertyCustomerId) return "";
  try {
    const map = await loadPrefMap(sb, propertyCustomerId);
    if (!map) return "";
    const { data } = await sb.from("property_pickups").select("created_at, expired_at, reason_codes, verdict").eq("conversation_id", conversationId).eq("status", "pending").order("created_at", { ascending: false }).limit(50);
    const now = Date.now();
    const sentMs = lastPropertiesSentAt ? Date.parse(lastPropertiesSentAt) : NaN;
    const rows = ((data ?? []) as Array<{ created_at: string; expired_at: string | null; reason_codes: string[] | null; verdict: string | null }>).filter((r) => {
      if (r.expired_at) return false;
      const c = Date.parse(r.created_at);
      return Number.isFinite(c) && now - c <= 3 * 86_400_000 && (!Number.isFinite(sentMs) || c > sentMs);
    });
    const line = prefMustFitLine(rows, map);
    if (line && marks) marks.search_result_pref_line = 1;
    return line ? `\n\n${line}` : "";
  } catch {
    return "";
  }
}
