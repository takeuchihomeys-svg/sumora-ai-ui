// app/lib/condition-tiers-sites.ts — 条件の段のエリア（condition_tiers.area）に、サイトごとの駅・区の表記（sites）を足す
//
// 2026-12-05 作業員L 2代目（統括役の頼み・竹内さん 12/05「物件検索を優先」・Cursor に渡す文の「リアプロ・ITANDI ごとの駅の表記が要るならサーバーで付ける」）:
//   condition_tiers.area.stations・wards は内部の名前（駅は station_map の token・区は「大阪市住吉区」の形）だけで、拡張がサイトの画面で押す名前は
//   拡張が自分で直していた。resolve-area の area_plan.sites と同じ形（realpro: station_names・route_ids／itandi: line_names・station_names）に、
//   区の表記（realpro.city_codes・itandi.ward_names）を足して、サーバーで付ける。
//   スイッチ CONDITION_TIERS_SITES（段階で読む・既定 off）。API（property-customers ?id=・search-params）に出すだけ＝ブレインの材料・今のキーは変えない。
//   直し方は resolve-area の resolveStationsFromList と同じ（station_map の realpro_lines→line_meta の route id・itandi_lines が空なら line_meta の itandi_names）。
//   違い: station_map に無い駅は足さない（resolve-area の line_stations の補いは書き込みを伴うのでしない・missing に名前を残す）。
//   読み: station_map（駅の数だけ・1回）・line_meta（1時間の控え）。時間切れは条件の段と同じ（withCondTiersTimeout）。失敗は sites を付けない
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { WARD_CODE_MAP } from "./ward-codes";
import type { ConditionTiers } from "./condition-tiers";

type Env = Record<string, string | undefined>;
export const conditionTiersSitesOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("CONDITION_TIERS_SITES", env, STAGE_OFF);

export type TiersSites = {
  realpro: { station_names: string[]; route_ids: string[]; city_codes: string[] };
  itandi: { line_names: string[]; station_names: string[]; ward_names: string[] };
  /** station_map に無く各サイトの名前に直せなかった駅・コードの無い区（拡張は今まで通り自分で直す） */
  missing: { stations: string[]; wards: string[] };
};
export type StationMapRow = { token: string; realpro_lines?: string[] | null; itandi_lines?: string[] | null };
export type SiteLineMaps = { routeMap: Record<string, string>; itandiMap: Record<string, string[]> };

/** 表記揺れ（四天王寺前夕陽ケ丘／ヶ丘）は両方で引く（resolve-area と同じ） */
export function stationVariants(st: string): string[] { return st.includes("ケ") ? [st, st.replace(/ケ/g, "ヶ")] : [st]; }

/** 純関数: 条件の段の駅・区 → サイトごとの名前（駅の並びは条件の段の順・重なりは1つ） */
export function tiersSitesOf(area: { stations: string[]; wards: string[] }, rows: StationMapRow[], maps: SiteLineMaps): TiersSites {
  const out: TiersSites = { realpro: { station_names: [], route_ids: [], city_codes: [] }, itandi: { line_names: [], station_names: [], ward_names: [] }, missing: { stations: [], wards: [] } };
  const add = (xs: string[], x: string) => { if (x && !xs.includes(x)) xs.push(x); };
  const byToken = new Map(rows.map((r) => [r.token, r]));
  for (const st of area.stations) {
    const row = stationVariants(st).map((v) => byToken.get(v)).find((r) => r && (r.realpro_lines?.length ?? 0) > 0);
    if (!row) { add(out.missing.stations, st); continue; }
    add(out.realpro.station_names, row.token);
    add(out.itandi.station_names, row.token);
    for (const line of row.realpro_lines ?? []) { const rid = maps.routeMap[line]; if (rid) add(out.realpro.route_ids, rid); }
    const itandiLines = (row.itandi_lines?.length ?? 0) > 0 ? row.itandi_lines! : (row.realpro_lines ?? []).flatMap((l) => maps.itandiMap[l] ?? []);
    for (const l of itandiLines) add(out.itandi.line_names, l);
  }
  for (const w of area.wards) {
    const code = WARD_CODE_MAP[w];
    if (!code) { add(out.missing.wards, w); continue; }
    add(out.realpro.city_codes, code);
    add(out.itandi.ward_names, w);
  }
  return out;
}

let lineMapsCache: { at: number; p: Promise<SiteLineMaps> } | null = null;
async function siteLineMaps(sb: SupabaseClient): Promise<SiteLineMaps> {
  if (lineMapsCache && Date.now() - lineMapsCache.at < 3_600_000) return lineMapsCache.p;
  const p = (async () => {
    const { data } = await sb.from("line_meta").select("internal_name, realpro_route_id, itandi_names");
    const m: SiteLineMaps = { routeMap: {}, itandiMap: {} };
    for (const r of (data ?? []) as Array<{ internal_name: string; realpro_route_id: string | null; itandi_names: string[] | null }>) {
      if (r.realpro_route_id) m.routeMap[r.internal_name] = r.realpro_route_id;
      if (r.itandi_names?.length) m.itandiMap[r.internal_name] = r.itandi_names;
    }
    return m;
  })();
  lineMapsCache = { at: Date.now(), p };
  p.catch(() => { lineMapsCache = null; });
  return p;
}

/**
 * 2026-12-08 夜 作業員D（AREA_SECOND_TIER）: 段ごとのエリア（tiers[].area）にもサイトごとの表記を付ける。駅の表は全部の段の駅を1回で読む。
 *   読めない・時間切れは null（sites を付けない）
 */
export async function sitesForAreas(sb: SupabaseClient, areas: ReadonlyArray<{ stations: string[]; wards: string[] }>, env?: Env): Promise<TiersSites[] | null> {
  try {
    const cts = await import("./condition-tiers-server");
    const tokens = [...new Set(areas.flatMap((a) => a.stations.flatMap(stationVariants)))];
    const read = (async () => {
      const [maps, rows] = await Promise.all([
        siteLineMaps(sb),
        (async () => tokens.length ? ((await sb.from("station_map").select("token, realpro_lines, itandi_lines").in("token", tokens).neq("source", "unknown")).data ?? []) as StationMapRow[] : [] as StationMapRow[])(),
      ]);
      return areas.map((a) => tiersSitesOf(a, rows, maps));
    })();
    return await cts.withCondTiersTimeout(read, null as TiersSites[] | null, "sitesForAreas", cts.COND_TIERS_TIMEOUT_MS, env);
  } catch (e) {
    console.warn("[condition-tiers-sites] 段ごとのエリアに付けられなかった:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** 条件の段に sites を足して返す（スイッチ off・エリア無し・読めない時は元のまま）。API の出口で呼ぶ */
export async function withTiersSites(sb: SupabaseClient, tiers: ConditionTiers | null, env?: Env): Promise<ConditionTiers | null> {
  if (!tiers?.area || !conditionTiersSitesOn(env)) return tiers;
  const area = tiers.area;
  if (!area.stations.length && !area.wards.length) return tiers;
  try {
    const cts = await import("./condition-tiers-server");
    const tokens = [...new Set(area.stations.flatMap(stationVariants))];
    const read = (async () => {
      const [maps, rows] = await Promise.all([
        siteLineMaps(sb),
        // 中で同期に投げても Promise.all の外に漏らさない（片方の拒否が誰にも待たれない形にしない）
        (async () => tokens.length ? ((await sb.from("station_map").select("token, realpro_lines, itandi_lines").in("token", tokens).neq("source", "unknown")).data ?? []) as StationMapRow[] : [] as StationMapRow[])(),
      ]);
      return tiersSitesOf(area, rows, maps);
    })();
    const sites = await cts.withCondTiersTimeout(read, null as TiersSites | null, "withTiersSites", cts.COND_TIERS_TIMEOUT_MS, env);
    return sites ? { ...tiers, area: { ...area, sites } } : tiers;
  } catch (e) {
    console.warn("[condition-tiers-sites] 付けられなかった（sites なしで続ける）:", e instanceof Error ? e.message : e);
    return tiers;
  }
}
