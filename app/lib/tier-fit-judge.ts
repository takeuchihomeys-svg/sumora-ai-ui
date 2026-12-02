// app/lib/tier-fit-judge.ts — 物件の判定に「条件の第何の段に合うか」の札と点を足す（純関数・LLM/DB なし）
//   2026-12-02 作業員C（統括役の決め・竹内さんの決め 38・D の condition-tiers.tierFitOf）:
//     TIER_1＝第一の段に合う（点はそのまま）／TIER_2＝第二の段（少し下げる）／TIER_NONE＝どの段にも合わない（大きく下げる）／
//     JO_UNKNOWN＝間取りは段に合うが帖数が読めない（合う段の扱いでほんの少し下げる・札「帖数は確認」＝決め38②）。
//   点は property-brain の REASON_POINTS（TIER_1 0・TIER_2 −5・TIER_NONE −25・JO_UNKNOWN −2）。判定（pass／hold／drop）は変えない（並びと点だけ）。
//   帖の数字は札・理由の文に出さない（決め38③）。スイッチは呼ぶ側（tier-fit-judge-server）が PROPERTY_CONDITION_TIERS で見る。
import { tierFitOf, TIER_FIT_CODES, type ConditionTier, type PropertyFitFacts } from "./condition-tiers";
import { scoreFromCodes, reasonJa, SCORE_MAX, type Judgment } from "./property-brain";

const TIER_SET = new Set<string>(TIER_FIT_CODES);

/** 判定の事実から段の照らしの事実を作る（居室の帖は roomJo だけ・読めなければ rooms なし＝帖数は確認） */
export function fitFactsOfJudgment(j: Pick<Judgment, "facts">): PropertyFitFacts {
  const f = j.facts as { floorPlan?: string | null; areaSqm?: number | null; roomJo?: number | null };
  return { plan: f.floorPlan ?? null, sqm: f.areaSqm ?? null, rooms: f.roomJo != null ? [{ name: "洋室", jo: f.roomJo }] : null };
}

/** 1件の判定に段の札を足し、点を付け直す。段が無い時は何もしない（同じ物を返す） */
export function applyTierFit(j: Judgment, tiers: ReadonlyArray<ConditionTier> | null | undefined, prefWeight?: ((code: string) => number) | null): Judgment {
  if (!tiers || !tiers.length) return j;
  const fit = tierFitOf(tiers, fitFactsOfJudgment(j));
  if (!fit.codes.length) return j;
  const old = j.reasonCodes;
  const codes = [...old.filter((c) => !TIER_SET.has(c)), ...fit.codes];
  const delta = scoreFromCodes(codes, prefWeight) - scoreFromCodes(old, prefWeight);
  const score = Math.max(0, Math.min(SCORE_MAX, j.score + delta));
  const tierJa = fit.codes.map((c) => reasonJa(c));
  const reasonsJa = [...j.reasonsJa.filter((r) => !tierJa.includes(r)), ...tierJa];
  return { ...j, reasonCodes: codes, score, reasonsJa };
}

/** 並びの数え（記録の1行用） */
export function tierFitCounts(js: ReadonlyArray<Pick<Judgment, "reasonCodes">>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const j of js) for (const c of j.reasonCodes) if (TIER_SET.has(c)) out[c] = (out[c] ?? 0) + 1;
  return out;
}
