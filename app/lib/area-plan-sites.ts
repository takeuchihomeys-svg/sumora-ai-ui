// app/lib/area-plan-sites.ts — GET /api/property-customers?id= の area_plan（駅ごとのサイトの路線・2026-12-08 作業員D・統括役の頼み）
//
// desired_area を駅の表（station_map）の token の列挙で書くようにした（desired-area-stations.ts）。拡張（Cursor）が駅ごとに
//   リアプロの路線（realpro_lines）・ITANDI の路線（itandi_lines）・REINS の路線（reins_line）を自分で引き直さなくて済むよう、サーバーで付ける。
// 決まり:
//   - desired_area が駅の列挙（「・」区切りで全部が station_map の路線のある token）の時だけ作る。生の言い方・区・町は作らない（null）
//   - 値は station_map のまま（変換しない・推測しない）。サイトの路線が空の駅は空のまま返し、missing に名前を出す
//   - 今のキーは変えない（新しい area_plan を足すだけ＝古い拡張は読まないだけ）
// スイッチ AREA_PLAN_SITES_API（段で読む・既定 off）
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const areaPlanSitesOn = (env?: Env) => stagedOnGlobal("AREA_PLAN_SITES_API", env);

export type AreaPlanSiteRow = { token: string; realpro_lines?: unknown; itandi_lines?: unknown; reins_line?: string | null };
export type AreaPlanSites = {
  mode: "station";
  stations: Array<{ station: string; realpro_lines: string[]; itandi_lines: string[]; reins_line: string | null }>;
  /** 駅を全部まとめた各サイトの路線（重なりは1つ・駅の順） */
  realpro_lines: string[];
  itandi_lines: string[];
  reins_lines: string[];
  /** サイトの路線が空の駅（拡張は今まで通り自分で直す） */
  missing: { itandi: string[]; reins: string[] };
};

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
const add = (xs: string[], v: string) => { if (v && !xs.includes(v)) xs.push(v); };

/** desired_area の駅の名前（駅の列挙でない時は null） */
export function areaPlanStationNames(desiredArea: string | null | undefined): string[] | null {
  const a = String(desiredArea ?? "").trim();
  if (!a || /[、,（）()\s]/.test(a)) return null;
  const xs = a.split("・").map((s) => s.trim()).filter(Boolean);
  return xs.length ? xs : null;
}

export function areaPlanSitesOf(desiredArea: string | null | undefined, rows: readonly AreaPlanSiteRow[]): AreaPlanSites | null {
  const names = areaPlanStationNames(desiredArea);
  if (!names) return null;
  const by = new Map(rows.map((r) => [r.token, r]));
  const out: AreaPlanSites = { mode: "station", stations: [], realpro_lines: [], itandi_lines: [], reins_lines: [], missing: { itandi: [], reins: [] } };
  for (const n of names) {
    const r = by.get(n);
    const rp = arr(r?.realpro_lines);
    if (!r || !rp.length) return null; // 1つでも表の確かな駅でなければ作らない（区・町・生の言い方）
    const it = arr(r.itandi_lines), re = String(r.reins_line ?? "").trim() || null;
    out.stations.push({ station: n, realpro_lines: rp, itandi_lines: it, reins_line: re });
    rp.forEach((l) => add(out.realpro_lines, l)); it.forEach((l) => add(out.itandi_lines, l)); if (re) add(out.reins_lines, re);
    if (!it.length) out.missing.itandi.push(n);
    if (!re) out.missing.reins.push(n);
  }
  return out;
}
