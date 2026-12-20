// app/lib/condition-map-measure.ts — 条件の地図の毎朝の物差し（純関数・DB/LLM なし・作業員L 2代目・2026-12-08）
//
// 1回の検索の記録（search_audits の customer_snapshot＝その時の条件の要約・intended＝拡張が検索に使った値・area_mode＝実際の形）から、
//   欄×段の一致の観測（ConditionObs）を作る。数えは condition-map.conditionLeafCounts、書くのは scripts/audit-condition-map.ts。
//   要約→検索（summary→search）の切れ目を「search」の段の葉に付ける（前の段は正しいのにその段で別の値になった所）。
//   検索の形は、ブレインの決定（condition_tiers.search_mode）とスタッフが実際に検索した形（area_mode）を比べる（staff の段）。
import { stageMatch, type ConditionObs, type ConditionSite, CONDITION_SITES } from "./condition-map";
import { searchModeMatchesStaff } from "./search-mode";

export type AuditLike = {
  site: string | null;
  area_mode: string | null;
  created_at: string;
  customer_snapshot: Record<string, unknown> | null;
  intended: Record<string, unknown> | null;
};
export type StoredSearchMode = { place?: string | null; needs_check?: boolean; at?: string } | null | undefined;

const num = (v: unknown): string | null => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? String(Number(v)) : null);
const plans = (v: unknown): string[] | null => {
  const xs = (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[、,・\s/]+/) : []).map((x) => String(x).normalize("NFKC").trim().toUpperCase()).filter(Boolean);
  return xs.length ? xs : null;
};
/**
 * 駅で検索した回に、要約のエリアが駅として届いたか（どちらか無ければ null）。
 *   外れ＝①要約にエリアがあるのに駅が1つも渡っていない ②市・区・市内（所在地の言葉）を駅の検索に混ぜた（例「大阪市」→駅「大阪」）。
 *   線→駅の展開（「堺筋線」→10駅）・略称（「天六」→天神橋筋六丁目）・表記（難波／なんば）は正しい展開なので外れにしない
 *   （2026-12-08 直近1日 29回で「駅が全部要約にあるか」と数えたら展開を外れと数えて 41.7% になった→この形に直した）
 */
export function areaStationReached(desiredArea: unknown, stationNames: unknown): boolean | null {
  if (typeof desiredArea !== "string" || !desiredArea.trim() || !Array.isArray(stationNames)) return null;
  if (stationNames.length === 0) return false;
  const toks = desiredArea.normalize("NFKC").replace(/[（(][^）)]*[）)]/g, "").split(/[、,・/\s　]+/).map((t) => t.replace(/(周辺|付近|近辺|あたり|エリア|より)$/, "").trim()).filter(Boolean);
  return !toks.some((t) => /(市|区|郡|府)$|市内|府内|区内/.test(t));
}

/** 1回の検索 → 観測（欄×段×サイト）。検索の形は保存した決定がその検索より前の時だけ数える */
export function auditObs(a: AuditLike, storedMode?: StoredSearchMode): ConditionObs[] {
  const snap = a.customer_snapshot ?? {}, it = a.intended ?? {};
  const site = (CONDITION_SITES as readonly string[]).includes(a.site ?? "") ? (a.site as ConditionSite) : null;
  const out: ConditionObs[] = [
    { field: "rent", stage: "search", site, match: stageMatch(num(snap.rent_max), num(it.rent_max)) },
    { field: "floor_plan", stage: "search", site, match: stageMatch(plans(snap.floor_plan), plans(it.floor_plan)) },
    { field: "building_age", stage: "search", site, match: stageMatch(num(snap.building_age), num(it.building_age)) },
    { field: "walk", stage: "search", site, match: stageMatch(num(snap.walk_minutes), num(it.walk_minutes)) },
  ];
  if (a.area_mode === "station") out.push({ field: "area_station", stage: "search", site, match: areaStationReached(snap.desired_area, it.station_names) });
  if (storedMode && (!storedMode.at || storedMode.at <= a.created_at)) {
    out.push({ field: "search_mode", stage: "staff", site: null, match: searchModeMatchesStaff({ place: (storedMode.place as "location" | "station" | null) ?? null, needs_check: !!storedMode.needs_check }, a.area_mode) });
  }
  return out;
}

/** 弱い葉の線: 観測 10 以上で一致 90% 未満 */
export const CONDITION_WEAK_LINE = { minN: 10, maxRate: 90 } as const;
export function weakConditionLeaves<T extends { n: number; rate: number | null }>(rows: readonly T[]): T[] {
  return rows.filter((r) => r.n >= CONDITION_WEAK_LINE.minN && r.rate != null && r.rate < CONDITION_WEAK_LINE.maxRate);
}

/** 葉の鍵 → quality_daily の metric（condition:match:<欄>:<段>[:<サイト>]） */
export function conditionMetricOf(leafKey: string): string | null {
  const m = leafKey.match(/^condition:match\/field=([a-z_]+)\/stage=([a-z]+)(?:\/site=([a-z]+))?$/);
  return m ? `condition:match:${m[1]}:${m[2]}${m[3] ? `:${m[3]}` : ""}` : null;
}
