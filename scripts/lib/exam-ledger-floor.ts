// scripts/lib/exam-ledger-floor.ts — 試験の問題の写しの関所: 行動台帳（sent_facts）を材料に写すのは 9/14 以降の番だけ（純関数・作業員L・11/29）
// 2026-11-29 統括役の決め（竹内さん「竹内さん本人の番は過去の LINE を見たら良い」の続き）: sent_facts は 9/14 から本番で書き始め、それより前の行は後から埋めた物
//   （その番の時点で本番のブレインが読めなかった）＝前の番に写すと試験だけ材料が多くなり、本番と違う答えを正解と比べる。9/14 より前の番は sent_facts を写さない。
//   戻す EXAM_SENT_FACTS_FLOOR=off（今までどおり写す）
export const SENT_FACTS_FLOOR_AT = "2026-09-14T00:00:00+09:00";
/** 写しの関所が効くか（既定 on） */
export function sentFactsFloorOn(env: Record<string, string | undefined> = process.env): boolean { return String(env.EXAM_SENT_FACTS_FLOOR ?? "").trim().toLowerCase() !== "off"; }
/** この表をこの番の写しに入れるか（sent_facts は 9/14 より前の番なら入れない） */
export function ledgerTableAllowed(table: string, at: string, env: Record<string, string | undefined> = process.env): boolean {
  if (table !== "sent_facts" || !sentFactsFloorOn(env)) return true;
  const t = Date.parse(at);
  return Number.isFinite(t) && t >= Date.parse(SENT_FACTS_FLOOR_AT);
}
