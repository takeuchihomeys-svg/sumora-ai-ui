// scripts/lib/pref-map-sync-cause.ts — 地図の付け直しで必須・NG が増減した項目が「列が本当に変わった」からか、を分ける（純関数・作業員W3・2026-12-16）
//
// 統括役の頼み（#1391・PREF_MAP_COLUMNS_SYNC の段上げの前の夜の監査 (4)）:
//   付け直しで必須・NG が増える／減るのは、地図を作った時刻（項目の at・無ければ地図の at）より後に、その項目の列が書き変わった客だけであるべき。
//   列が変わっていないのに強さが変わる＝列の読み（buildConditionTiers）が 12/09 から変わった分（読みの変わり）。段上げの前に目で読む物。
// 分け方（項目ごと）:
//   new_map … 地図が無かった客（作る）＝新しい客。列の変わりは問わない
//   direct  … その項目の列（下の表）が地図の時刻より後に変わった
//   text    … 直接の列は変わらず、自由文の列（こだわり・NG・その他）だけ変わった（設備・階・ペット等はここから読む）
//   none    … 関係する列の変わりが無い＝読みの変わり
export type StrongChange = { item: string; dir: "up" | "down"; kind: string; from?: string; to?: string };
export type HistRow = { changed_field: string; created_at: string };
export type CauseClass = "new_map" | "direct" | "text" | "none";

/** 項目 → その項目を直接作る列 */
export const ITEM_COLUMNS: Record<string, ReadonlyArray<string>> = {
  area: ["desired_area"], rent: ["rent_max", "rent_min"], floor_plan: ["floor_plan"], floor_area: ["floor_area_min"],
  building_age: ["building_age"], walk: ["walk_minutes"], move_in: ["move_in_time"], initial_cost: ["initial_cost_limit"],
};
/** 自由文の列（どの項目にも効き得る） */
export const TEXT_COLUMNS: ReadonlyArray<string> = ["preferences", "ng_points", "other_requests"];

export const isStrong = (s?: string) => s === "must" || s === "ng";

/** 付け直しの変わり → 必須・NG の増減だけ */
export function strongChangesOf(changes: ReadonlyArray<{ item: string; kind: string; from?: string; to?: string }>): StrongChange[] {
  const out: StrongChange[] = [];
  for (const c of changes) {
    if ((c.kind === "add" || c.kind === "strength") && isStrong(c.to) && !isStrong(c.from)) out.push({ item: c.item, dir: "up", kind: c.kind, from: c.from, to: c.to });
    else if ((c.kind === "remove" || c.kind === "strength") && isStrong(c.from) && !isStrong(c.to)) out.push({ item: c.item, dir: "down", kind: c.kind, from: c.from, to: c.to });
  }
  return out;
}

/** 1項目の分け（since＝地図の時刻。hasMap=false は new_map） */
export function causeOf(item: string, since: string | null, hist: ReadonlyArray<HistRow>, hasMap: boolean): CauseClass {
  if (!hasMap) return "new_map";
  const t0 = since ? Date.parse(since) : NaN;
  const after = hist.filter((h) => !Number.isFinite(t0) || Date.parse(h.created_at) >= t0).map((h) => h.changed_field);
  if ((ITEM_COLUMNS[item] ?? []).some((c) => after.includes(c))) return "direct";
  if (TEXT_COLUMNS.some((c) => after.includes(c))) return "text";
  return "none";
}
