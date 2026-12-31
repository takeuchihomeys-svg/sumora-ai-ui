// app/lib/condition-map-measure.ts — 条件の地図の毎朝の物差し（純関数・DB/LLM なし・作業員L 2代目・2026-12-08）
//
// 1回の検索の記録（search_audits の customer_snapshot＝その時の条件の要約・intended＝拡張が検索に使った値・area_mode＝実際の形）から、
//   欄×段の一致の観測（ConditionObs）を作る。数えは condition-map.conditionLeafCounts、書くのは scripts/audit-condition-map.ts。
//   要約→検索（summary→search）の切れ目を「search」の段の葉に付ける（前の段は正しいのにその段で別の値になった所）。
//   検索の形は、ブレインの決定（condition_tiers.search_mode）とスタッフが実際に検索した形（area_mode）を比べる（staff の段）。
//
// 2026-12-27 作業員W1（#1759 柱4・条件の地図の1行をブレインにつなぐ前に本番の search_audits を読んだ・LLM 0）:
//   家賃・間取り・築年数・徒歩の一致を「値が同じか」で数えていたので、拡張がわざと変えた値を外れと数えていた。
//   30日の客×サイトの最新 55回: 家賃の外れ 12 は全部 広げての回（intended.is_wide）の決まった上乗せ（10万以下 +5,000円・それ以上 +10,000円）、
//   築年数の外れ 5 は全部 広げての +5年（chrome-extension/wide-rent.js・resolution-core.js ⑧）、間取りの外れ 13 のうち 11 は要約が文の形
//   （「1LDK以上」「2LDK-3LDK」「1K(7畳)以上」）。夜の物差し condition:match:*:search:realpro（12/23 まで 50〜70%）もこの数え方だった。
//   → 要約→検索の食い違いの正本 search-condition-drift.conditionDrift（9/27〜・広げての幅・リアプロの選択肢の切り上げ・以上の範囲・
//     AIX のメモの上書き _search_override を許す）に寄せる。ここは「比べられたか」だけ決める（食い違いの線を2つ持たない）。
//   narrow＝狭い（欲しい物件が漏れる＝conditionDrift の bad）。外れの時だけ付ける（数えには使わない・ブレインの1行が向きを言う）。
import { type ConditionObs, type ConditionSite, CONDITION_SITES } from "./condition-map";
import { searchModeMatchesStaff } from "./search-mode";
import { conditionDrift, planSet, toYen, REALPRO_AGE_OPTS, REALPRO_RENT_OPTS, type DriftField } from "./search-condition-drift";
import { siteKeyOf } from "./site-key";

export type AuditLike = {
  site: string | null;
  area_mode: string | null;
  created_at: string;
  customer_snapshot: Record<string, unknown> | null;
  intended: Record<string, unknown> | null;
};
export type StoredSearchMode = { place?: string | null; needs_check?: boolean; at?: string } | null | undefined;

/** 正の整数（conditionDrift の toInt と同じ読み: 数はそのまま・文字は最初の数字・-1／空は null） */
const posInt = (v: unknown): number | null => {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? Math.round(v) : null;
  const t = String(v).normalize("NFKC").trim();
  const m = t && t !== "-1" ? t.match(/\d+/) : null;
  return m && Number(m[0]) > 0 ? Number(m[0]) : null;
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

/** 物差しの版（quality_daily の detail.v・数え方を変えたら上げる）。2026-12-27-w1＝要約→検索は conditionDrift に寄せた（広げての上乗せ・選択肢の切り上げ・間取りの文の形・上書きを外れにしない） */
export const CONDITION_MEASURE_V = "2026-12-27-w1";

/** 1回の検索 → 観測（欄×段×サイト）。検索の形は保存した決定がその検索より前の時だけ数える */
export function auditObs(a: AuditLike, storedMode?: StoredSearchMode): ConditionObs[] {
  const snap = a.customer_snapshot ?? {}, it = a.intended ?? {};
  const site = (CONDITION_SITES as readonly string[]).includes(a.site ?? "") ? (a.site as ConditionSite) : null;
  // リアプロは画面の選択肢へ切り上げて入れる（page-script の RENT_OPTS・AGE_OPTS）。conditionDrift は期待の側だけ切り上げるので、
  //   読み戻しの無いこの記録（入れようとした値）をそのまま渡すと 11.5万→12万 を「低い」と言う（30日の家賃の外れ 3 が全部これ）→ 入れようとした値も切り上げてから渡す
  const rp = siteKeyOf(a.site) === "realpro";
  const up = (opts: readonly number[], v: number | null) => (v == null ? null : opts.find((o) => o >= v) ?? opts[opts.length - 1]);
  const itCmp = rp ? { ...it, rent_max: up(REALPRO_RENT_OPTS, toYen(it.rent_max)) ?? it.rent_max, building_age: up(REALPRO_AGE_OPTS, posInt(it.building_age)) ?? it.building_age } : it;
  const drift = conditionDrift({ site: a.site, is_wide: typeof it.is_wide === "boolean" ? it.is_wide : null, customer: snap, intended: itCmp }).items;
  const ov = (snap._search_override && typeof snap._search_override === "object" ? snap._search_override : {}) as Record<string, unknown>;
  const judged = (f: DriftField, col: string, both: boolean): ConditionObs["match"] => (ov[col] != null || !both ? null : !drift.some((x) => x.field === f));
  const narrowOf = (f: DriftField) => drift.some((x) => x.field === f && x.severity === "bad");
  const ob = (field: ConditionObs["field"], f: DriftField, col: string, both: boolean): ConditionObs => {
    const match = judged(f, col, both);
    return { field, stage: "search", site, match, ...(match === false ? { narrow: narrowOf(f) } : {}) };
  };
  const wantPlans = planSet(snap.floor_plan ?? snap.layout).plans.filter((p) => !/SLDK$/.test(p));
  const out: ConditionObs[] = [
    ob("rent", "rent", "rent_max", toYen(snap.rent_max ?? snap.max_rent) != null && toYen(it.rent_max) != null),
    ob("floor_plan", "floor_plan", "floor_plan", wantPlans.length > 0 && !!it.floor_plan && planSet(it.floor_plan).plans.length > 0),
    ob("building_age", "age", "building_age", posInt(snap.building_age) != null && posInt(it.building_age) != null),
    ob("walk", "walk", "walk_minutes", posInt(snap.walk_minutes) != null && posInt(it.walk_minutes) != null),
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
