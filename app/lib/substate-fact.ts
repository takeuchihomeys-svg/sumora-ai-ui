// app/lib/substate-fact.ts — 駅の中の状態を「事実の1行」だけでブレインに渡す／状態の狙いを AIX の番でも統括の狙いに渡す（#687 の連携の穴・2026-11-30 作業員A・統括役の決め）
//
// 受け持ち表の 道筋（申込までの地図）は「持つ read.route_substate」「使う conductor.aims」が欠けていた。
//   持つが欠けなのは、作り手の APPLY_ROUTE_SUBSTATE を 11/12 にわざと止めたから（駅の中の状態の目的・狙い・誘導先を材料に入れると、ブレインが次の一手を先へ進める側に寄った:
//   q065 off 4/4→on 0/4・q425 返信→AIX:viewing_invite・q406）。
//   (a) SUBSTATE_FACT_LINE: 状態の名前（例「費用が予算を超える」）だけを事実の1行で渡す。目的・狙い・誘導先・仕込みは書かない＝寄る元を入れない。印 substate_fact
//       APPLY_ROUTE_SUBSTATE が on の時は出さない（同じ状態を2回渡さない）
//   (b) AIMS_AFTER_AIX_TOO: 道が決まった後の状態の狙い（turn-aims-after）を AIX の番でも作り、meta.turn_aims_after に残す（統括の指示書の aim が読む）。道は変えない。印 aims_after_aix
//   どちらも段階で読む・既定 off。サーバーだけで読む（switch-stage）
import { stagedOn, STAGE_OFF } from "./switch-stage";
import type { Substate } from "./apply-route-substate";

type Env = Record<string, string | undefined>;
export const substateFactLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("SUBSTATE_FACT_LINE", env, STAGE_OFF);
export const aimsAfterAixTooOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIMS_AFTER_AIX_TOO", env, STAGE_OFF);

/** 事実の1行（状態の名前と、今のお客様の通から読んだ事だけ）。状態が無ければ空 */
export function substateFactLine(s: Pick<Substate, "label"> | null | undefined): string {
  if (!s?.label) return "";
  return `\n【駅の中の状態（事実だけ）】お客様の今の通からは「${s.label}」の番と読める（どう返すか・次の一手はあなたが会話を読んで決める）。`;
}
