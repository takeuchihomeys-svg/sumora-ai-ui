// app/lib/ack-pickup-search-now.ts — 探す約束の後のお礼・了承だけの番で、条件がそろっていれば【物件ピックアップした】と読む（純関数・LLM/DB なし）
//   2026-12-01 作業員A（統括役の頼み・C の調べ exam-cache/night-a-1201/pending-promise-7-c.json）:
//     pendingPromise の7問（q089・q212・q351・q353・q355・q364・q408）は、7問とも竹内さんがその場で探して【物件ピックアップした】を送っていた。
//     番の時点で売上サポの送れる候補は本番でも0件＝「送れる候補の有無」では読めない（今の材料の1行は候補0件なら「まず約束の返信」と言っていた）。
//   竹内さんの決め 11/26（fact_search_promise_thanks）: 探す約束の後のお礼だけ → 揃っていれば【物件ピックアップした】。
//     「揃っている」を候補の有無ではなく、次の3つで読む: ①探す約束が開いている ②お客様の番がお礼か了承だけ ③条件がそろっている。
//     ①②は ackAfterPickupTurn（決定 C の番の網・確認や見積の約束が残っていればそちらが先）、③は hearing-form.pickupConditionsReady（1か所の線）。
//   4-3 の BRAIN_DEMOTE_TWO_STAGE（送れる候補の有無で2段の約束を直接の AIX に下げる）とはぶつからない:
//     同じ下げの口（overrideDemoted("two_stage_promise")）の中で「候補あり」に並ぶ条件として足すだけ。下げ全体を戻す BRAIN_DEMOTE_TWO_STAGE=off なら、これも効かない。
//   スイッチ ACK_PICKUP_SEARCH_NOW（既定 off・段階で読む）・印 material_marks.ack_pickup_search_now。決めるのはブレイン（材料の1行）＋4-3 の下げの条件
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const ackPickupSearchNowOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("ACK_PICKUP_SEARCH_NOW", env, STAGE_OFF);

/** 3つがそろった番か（①②＝ackAfterPickup・③＝condReady）。候補の有無は見ない */
export function ackPickupSearchNow(o: { ackAfterPickup: boolean; condReady: boolean | null | undefined }): boolean {
  return o.ackAfterPickup && o.condReady === true;
}

/**
 * 材料の1行（送れる候補が0件の時の「まず約束の返信」の1行の代わりに入れる）。
 * anyCondition（2027-01-02 統括役・#2307・AIX_SET_ACK_TURN が on の番だけ true）: 竹内さんの決め 12/31（4caa9324）＝条件が揃っていない時も今ある条件で探す → 「そろっている」と書かない
 */
export function ackPickupSearchNowLine(anyCondition = false): string {
  if (anyCondition) return "【今の番（材料・竹内さんの決め 12/31）】探す約束が開いていて、お客様の今の発言はお礼・了承だけ。売上サポに今送れる候補が無くても、条件が全部は揃っていなくても、"
    + "竹内さんは今ある条件でその場で探して【物件ピックアップした】（property_send）を送る（候補の数・条件の揃いでは決めない）。返信の下書きは作らない。";
  return "【今の番（材料・竹内さんの決め 11/26）】探す約束が開いていて、お客様の今の発言はお礼・了承だけ、探す条件もそろっている。"
    + "竹内さんはこの番、売上サポに今送れる候補が無くてもその場で探して【物件ピックアップした】（property_send）を送る（候補の数では決めない）。返信の下書きは作らない。";
}

/** brain-core から呼ぶ1つの口（2026-12-02: brain-core の大きな関数の上限）。候補がある・決定 C の番でない・off・条件がそろっていない時は false */
export function ackPickupSearchNowFor(o: { readyNow: boolean; ackAfterPickup: boolean; condReady: () => boolean }, env?: Env): boolean {
  try { return !o.readyNow && o.ackAfterPickup && ackPickupSearchNowOn(env) && ackPickupSearchNow({ ackAfterPickup: o.ackAfterPickup, condReady: o.condReady() }); } catch { return false; }
}
