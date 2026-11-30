// scripts/lib/backplan-gap.ts — #745 逆算の計画（申込から逆算した この先）が竹内さん本人の一手と合わない番を数える（純関数・作業員A・2026-11-30）
//   照らし方: 駅の この先 1手（route-backplan.aheadOf・内覧あり／内覧なし の2つの道）と、竹内さんの一手が進める先の駅（その一手が「次の一手」になっている駅の1つ先＝route-misread-move.naturalOf）。
//   合う＝内覧ありの道の1手先へ進める一手／内覧なしの道＝内覧なしの道の1手先へ進める一手／同じ駅＝今の駅に入る一手をもう一度／外れ＝どちらの道の1手先でもない駅へ進める一手／一手でない＝返信だけ等（数えない）
//   gap-subdivide で 外れ が7割以上の組＝効きの弱い所（BACKPLAN_NEXT_STONE の材料の当て先を直す所）
import { MAIN_ROUTE, type RouteNodeId } from "../../app/lib/apply-route-map";
import { naturalOf } from "../../app/lib/route-misread-move";
import { aheadOf } from "../../app/lib/route-backplan";
import type { GapTurn } from "./gap-subdivide";

export type BackplanFit = "合う" | "内覧なしの道" | "同じ駅" | "外れ" | "一手でない";
/** 一手の AIX の種類（"aix:xxx"・"AIX:xxx"・"reply:invite_viewing" 等）。返信の働きは近い AIX に寄せる */
export function moveAixOf(act: string | null | undefined): string | null {
  const a = String(act ?? "");
  const m = a.match(/^(?:aix|AIX):([a-z_]+)/); if (m) return m[1];
  if (/invite_viewing/.test(a)) return "viewing_invite";
  if (/invite_apply/.test(a)) return "application_push";
  if (/^2段:check/.test(a)) return "property_check_result";
  if (/^2段:estimate/.test(a)) return "estimate_sheet";
  if (/^2段:pickup/.test(a)) return "property_send";
  return null;
}
export function backplanFitOf(node: string | null | undefined, act: string | null | undefined): BackplanFit {
  const k = node ? MAIN_ROUTE.indexOf(node as RouteNodeId) : -1;
  const aix = moveAixOf(act);
  if (k < 0 || !aix) return "一手でない";
  const targets = naturalOf(aix).mainIdx.map((i) => MAIN_ROUTE[i + 1]).filter(Boolean);
  if (!targets.length) return "一手でない";
  const v = aheadOf(node as RouteNodeId, "内覧あり")[0], nv = aheadOf(node as RouteNodeId, "内覧なし")[0];
  if (v && targets.includes(v)) return "合う";
  if (nv && targets.includes(nv)) return "内覧なしの道";
  // 今の駅へ入る一手を今の駅でもう一度（待ち合わせ場所を内覧予定で・物件を提案中で）＝進まないが外れでもない
  if (targets.includes(node as RouteNodeId)) return "同じ駅";
  return "外れ";
}
/** 番の実物の一手を 計画との合い方 に置き換える（一手でない番は外す） */
export function toBackplanTurns(turns: ReadonlyArray<GapTurn & { node?: string | null }>): GapTurn[] {
  const out: GapTurn[] = [];
  for (const t of turns) { const f = backplanFitOf(t.node ?? (t.axes.station as string | null | undefined) ?? null, t.act); if (f !== "一手でない") out.push({ ...t, act: f }); }
  return out;
}
