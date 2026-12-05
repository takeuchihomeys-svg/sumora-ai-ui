// app/lib/tiers-area-plan.ts
// 条件の段（condition_tiers.area.plan）の範囲を、search-params の area_plan に届ける（2026-12-05 作業員D・竹内さん「行きやすい等は条件で読んで拡張に渡す」）。
//
// 通しの確かめ（12/05 昼・名前は伏せる）: フォーム「京橋行きやすいエリア、東淀川なども」は段で 京橋へ電車15分・乗り換えなし 52駅＋東淀川区＝61駅に
//   読めていたのに、登録の列の要約が「京橋行きやすいエリア・東淀川」（「なども」が落ちる）になり、resolve-area は列の言葉だけで area_plan を作るため
//   「住む場所が書いてある人は広げない」に当たって null。拡張は area_plan が無いので列の「京橋行きやすい」を1語として読めなかった。
//   → 範囲の読みは段の1つにそろえる（竹内さんの方針 12/05）: 列の言葉で area_plan が作れない時は、段の plan を resolve-area に渡して各サイトの駅の名前に直す。
//   TIERS_AREA_PLAN（段階で読む・既定 off）。off は今まで通り（resolve-area に何も渡さない）
import type { AreaPlan } from "./osaka-area-profile";
import { stagedOn, STAGE_OFF } from "./switch-stage";

export function tiersAreaPlanOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("TIERS_AREA_PLAN", env, STAGE_OFF);
}

/** 渡された物が段の area_plan の形か（壊れた・大きすぎる物は捨てる）。拡張がそのまま使うので形を確かめてから使う */
export function validTiersPlan(x: unknown, maxStations = 400): AreaPlan | null {
  if (!x || typeof x !== "object") return null;
  const p = x as Partial<AreaPlan>;
  if (p.mode !== "stations" && p.mode !== "lines") return null;
  if (!Array.isArray(p.stations) || p.stations.length === 0 || p.stations.length > maxStations) return null;
  if (!p.stations.every((s) => s && typeof s === "object" && typeof (s as { station?: unknown }).station === "string" && (s as { station: string }).station.length <= 30)) return null;
  if (p.mode === "lines" && !(Array.isArray(p.lines) && p.lines.every((l) => typeof l === "string"))) return null;
  if (!Array.isArray(p.anchors)) return null;
  return {
    ...(p as AreaPlan),
    lines: Array.isArray(p.lines) ? p.lines : [],
    wards: Array.isArray(p.wards) ? p.wards : [],
    summary: typeof p.summary === "string" ? p.summary.slice(0, 300) : "",
  };
}

/** search-params が resolve-area に渡す本文の足し分（off・段の plan が無い時は何も足さない＝今まで通り） */
export function tiersPlanBody(tiers: { area?: { raw?: string | null; plan?: AreaPlan | null } | null } | null | undefined, on: boolean): { tiers_plan?: AreaPlan; tiers_area_raw?: string } {
  if (!on) return {};
  const plan = validTiersPlan(tiers?.area?.plan ?? null);
  if (!plan) return {};
  const raw = typeof tiers?.area?.raw === "string" ? tiers.area.raw : "";
  return raw ? { tiers_plan: plan, tiers_area_raw: raw } : { tiers_plan: plan };
}
