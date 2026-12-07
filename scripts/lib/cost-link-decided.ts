// scripts/lib/cost-link-decided.ts — 費用の④つなぎ（scripts/cost-link-plan.ts の COST_LINKS）のうち「作らない」と決め済みの物（作業員D・2026-12-01・統括役の頼み・純データ）
//   ここにある id は、届かなくても穴に数えない（作らないと決めた物を毎晩穴に出さない）。COST_LINKS の中身（A の台本）は変えない。
//   決めが変わったら行を消す（消せばまた穴に出る）。
export type CostLinkDecision = { decision: "作らない"; reason: string; decidedAt: string; by: string };
export const COST_LINK_DECIDED: Readonly<Record<string, CostLinkDecision>> = {
  spend_to_conductor: { decision: "作らない", reason: "統括は費用を見ない＝質を先にする（枠に近い日に2層目のブレインを絞る等の、質を落とす向きは作らない）", decidedAt: "2026-11-30", by: "統括役" },
};
/** 届いていないが決め済みで穴に数えない物か */
export const costLinkDecidedOf = (id: string): CostLinkDecision | null => COST_LINK_DECIDED[id] ?? null;
