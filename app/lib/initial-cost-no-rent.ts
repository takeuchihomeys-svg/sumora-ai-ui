// app/lib/initial-cost-no-rent.ts（純関数＋スイッチ・import は staged-global だけ＝hearing-form からも画面からも読める）
// 2026-12-10 作業員L2（統括役の頼み・竹内さんの決め 12/10「エリアと間取りと初期費用で揃っている扱いにする。家賃が無いことは止める理由にしない」）
//   条件の段の「探せる」（condition-tiers.tiersSearchReady・BRAIN_TIERS_KEEP_PICKUP_AIX が使う）は家賃を要る（tiers-ready-initial-cost.ts で例外を足す）。
//   hearing-form.pickupConditionsReady は既定でエリアだけで揃う（PICKUP_READY_AREA_ONLY）ので触らない（足りない「家賃」は同じ文で聞く項目のまま）。
//   実物 516631e4（KAWASAKI）「浪速区、天王寺区エリアで1LDK初期費用ゼロの物件ありますでしょうか？」は家賃が無いので両方とも「揃っていない」。
//   スイッチ TIERS_READY_INITIAL_COST_NO_RENT（既定 off）が on の時、エリア・間取り・初期費用の条件が揃えば家賃の欠けを止める理由にしない。
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const tiersReadyInitialCostNoRentOn = (env?: Env) => stagedOnGlobal("TIERS_READY_INITIAL_COST_NO_RENT", env); // 名前は文字列で直書き（stage-coverage の点検が読める形）

/** 条件の札・欄の文の初期費用の希望の言い方（「初期費用はいくら？」の問いは網に当たらない＝希望の形だけ） */
export const INITIAL_COST_COND_RE = /初期費用.{0,14}(?:抑え|おさえ|安く|安い|少な|なし|無し|0円|0|ゼロ|かからない|かからず|無料|不要|以内|以下|まで)|敷金.{0,3}礼金.{0,3}(?:なし|無し|0|ゼロ)|敷礼\s*(?:なし|無し|0|ゼロ)|ゼロゼロ|フリーレント/;

export function initialCostCondText(text: unknown): boolean {
  // 「〜の物件ありますでしょうか？」（516631e4）のように希望を問いの形で言うので、問いの形は外さない（希望の言い方の網だけで見る）
  return INITIAL_COST_COND_RE.test(String(text ?? "").normalize("NFKC"));
}
