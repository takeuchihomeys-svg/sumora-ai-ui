// scripts/lib/aix-pair-boundary.ts — #688 隣り合う AIX の境目: 竹内さん本人がどちらを押したかを、gap-subdivide の軸で分ける（純関数・作業員A・2026-11-30）
//   組: 物件ピックアップした⇄物件オススメ／見積書⇄物件確認した／内覧調整⇄待ち合わせ場所（統括役の頼み・今日の v4・closing-when と同じ形）
import type { GapTurn } from "./gap-subdivide";

export type AixPair = { id: string; a: string; b: string; aJa: string; bJa: string };
export const AIX_PAIRS: readonly AixPair[] = [
  { id: "send_vs_recommend", a: "property_send", b: "property_recommendation", aJa: "物件ピックアップした", bJa: "物件オススメ" },
  { id: "estimate_vs_check", a: "estimate_sheet", b: "property_check_result", aJa: "見積書送る", bJa: "物件確認した" },
  { id: "invite_vs_meeting", a: "viewing_invite", b: "meeting_place", aJa: "内覧調整", bJa: "待ち合わせ場所" },
];
/** 一手（照らしの "aix:xxx"・試験の正解の "AIX:xxx"・"2段:xxx" は数えない）が組のどちらか */
export function pairSideOf(act: string | null | undefined, p: AixPair): string | null {
  const m = String(act ?? "").match(/^(?:aix|AIX):([a-z_]+)/);
  if (!m) return null;
  return m[1] === p.a ? p.aJa : m[1] === p.b ? p.bJa : null;
}
/** 組のどちらかを押した番だけ、一手を組の名前に置き換える */
export function pairTurns(turns: readonly GapTurn[], p: AixPair): GapTurn[] {
  const out: GapTurn[] = [];
  for (const t of turns) { const s = pairSideOf(t.act, p); if (s) out.push({ ...t, act: s }); }
  return out;
}
