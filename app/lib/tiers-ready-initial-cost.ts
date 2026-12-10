// app/lib/tiers-ready-initial-cost.ts（純関数＋スイッチ・DB/ネット/LLM に触れない）
// 2026-12-10 作業員L2（統括役の頼み・竹内さんの決め 12/10「エリアと間取りと初期費用で揃っている扱いにする。家賃が無いことは止める理由にしない」）
//   実物 516631e4（KAWASAKI）: 自由文の入口で作った行（46067a35）は エリア「浪速区・天王寺区」・間取り「1LDK」・preferences「敷金礼金なし（初期費用ゼロ）」で家賃が無い。
//   condition-tiers.tiersSearchReady は家賃（rent の第一）を要るので ready=false（missing: rent）＝BRAIN_TIERS_KEEP_PICKUP_AIX が効かず、
//   探す約束への了承だけの番でもブレインの【物件ピックアップした】が最後の書き換え（aix_follows_contract）で返信に変わる。
//   ここ: エリアと間取りが揃い、初期費用の条件（初期費用の欄・敷礼なし・初期費用ゼロ 等）がある時は、家賃が無い・要確認でも「探せる」に数える。
//   tiersSearchReady 自体は変えない（拡張・画面・他の使い先はそのまま）。使うのは brain-pickup-tiers.tiersKeepPropertyAix だけ。
//   スイッチ TIERS_READY_INITIAL_COST_NO_RENT（既定 off・initial-cost-no-rent.ts）。off は tiersSearchReady と同じ答え
import { tiersSearchReady, type ConditionTiers } from "./condition-tiers";
import { tiersReadyInitialCostNoRentOn, initialCostCondText } from "./initial-cost-no-rent";

type Env = Record<string, string | undefined>;

/** 段に初期費用の条件があるか（第一・必須の札だけ。NG・要確認は数えない。preferences の「敷金礼金なし」は readOther で equipment の札になるので文で見る） */
export function tiersHaveInitialCost(t: ConditionTiers | null): boolean {
  if (!t) return false;
  return t.parts.some((p) => (p.strength === "first" || p.strength === "must") && (p.item === "initial_cost" || initialCostCondText(p.text)));
}

/** 探せるか（tiersSearchReady＋竹内さんの決め 12/10 の例外）。by は例外で ready にした時だけ */
export function tiersReadyForPickup(t: ConditionTiers | null, env?: Env): { ready: boolean; missing: Array<"area" | "rent" | "plan">; by?: "initial_cost_no_rent" } {
  const r = tiersSearchReady(t);
  if (r.ready || !tiersReadyInitialCostNoRentOn(env)) return r;
  if (r.missing.length === 1 && r.missing[0] === "rent" && tiersHaveInitialCost(t)) return { ready: true, missing: [], by: "initial_cost_no_rent" };
  return r;
}
