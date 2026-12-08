// app/lib/desired-area-stations-server.ts — desired_area を書く口から呼ぶ（駅の表 station_map を読んで、純関数 storeDesiredAreaStations に渡す・2026-12-08 作業員D）
//   駅の表は10分だけ手元に置く（書く口ごとに読まない）。読めない時は書き換えない（拡張に推測の名前を渡さない）
import type { SupabaseClient } from "@supabase/supabase-js";
import { storeDesiredAreaStations, desiredAreaStationsOn, areaStoreLog, type AreaStoreResult } from "./desired-area-stations";
import { buildStationTokenIndex, type StationMapRow, type StationTokenIndex } from "./station-token-index";

const TTL_MS = 10 * 60_000;
let cache: { at: number; idx: StationTokenIndex } | null = null;

export async function loadStationTokenIndex(db: SupabaseClient): Promise<StationTokenIndex | null> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.idx;
  try {
    const rows: StationMapRow[] = [];
    for (let p = 0; p < 5; p++) {
      const { data, error } = await db.from("station_map").select("token, confidence, source, realpro_lines").range(p * 1000, p * 1000 + 999);
      if (error) { console.warn("[desired-area-stations] station_map:", error.message); return cache?.idx ?? null; }
      rows.push(...((data ?? []) as StationMapRow[]));
      if ((data ?? []).length < 1000) break;
    }
    const idx = buildStationTokenIndex(rows);
    if (!idx.size) return null;
    cache = { at: Date.now(), idx };
    return idx;
  } catch (e) {
    console.warn("[desired-area-stations] station_map:", e instanceof Error ? e.message : e);
    return cache?.idx ?? null;
  }
}

/** 書く直前に当てる（スイッチ off・desired_area が無い時は表を読まない）。直したらログを1行 */
export async function storeDesiredAreaStationsFor<T extends Record<string, unknown>>(db: SupabaseClient, writer: string, updates: T, current?: { other_requests?: unknown } | null): Promise<AreaStoreResult<T>> {
  const same: AreaStoreResult<T> = { updates, changed: false, from: null, to: null, unread: [], kind: null };
  if (!updates || typeof updates.desired_area !== "string" || !updates.desired_area.trim() || !desiredAreaStationsOn()) return same;
  const idx = await loadStationTokenIndex(db);
  const r = storeDesiredAreaStations(updates, current ?? null, idx);
  if (r.changed) console.log(areaStoreLog(writer, r as AreaStoreResult<Record<string, unknown>>));
  return r;
}
