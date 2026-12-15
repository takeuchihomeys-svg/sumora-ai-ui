// app/lib/customer-created-tiers.ts — お客様の行を「作った」直後に、条件を書いた後の1か所（saveConditionTiersAfterWrite）を1回通す（作業員W3・2026-12-15）
//
// 統括役の頼み 12/15（こだわりの地図の残り・竹内さんの決定 f77f229c・P0 3041baaa「作った部品が本番に届いているか」）:
//   本番を読んだ（12/15 昼）: 12/09 以降の新しい客 13人のうち条件のある 11人で、条件の書き込みの合流（recordConditionHistory →
//   saveConditionTiersAfterWrite）を通ったのは 5人だけ。残り 6人は段（condition_tiers）も地図（pref_map）も無いまま。
//   原因: property_customers を INSERT する口は合流を通らない（合流は「UPDATE の後」にしか置かれていない）。
//     auto-customer-from-sent（answer・freetext も同じ関数）／POST /api/property-customers／sync-from-screening／line-webhook-text の新規登録。
//     secondary-profile-server だけは作った直後に recordConditionHistory を呼んでいる。
//   直し（CUSTOMER_CREATED_TIERS・既定 off）: 作った直後に saveConditionTiersAfterWrite を1回呼ぶ＝書いた後の1か所に合流する（段も地図も同じ道で作る）。
//   recordConditionHistory（履歴を書く）にしない理由: 作った時の条件を「変更の履歴」に足すと、フォームより後に変わった項目を列から読む
//     condition-tiers-newer（property_condition_history の created_at > フォームの時刻）が、作った時の値を「後の言い直し」と読みうる。
//     作った時の履歴が無いのは今のまま（変えない）。段と地図を作るだけ。
//   line-webhook-text.ts は触らない決まり（統括役 12/15）。フォームの本線の新規登録の合流は別の口で（統括役に案を出す）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const customerCreatedTiersOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("CUSTOMER_CREATED_TIERS", env, STAGE_OFF);

/** 合流を通した口の名前（ログの印・数え用） */
export type CreatedVia = "auto_customer_from_sent" | "screen_new" | "sync_screening";

type SaveFn = (db: SupabaseClient, pcId: string, env?: Env) => Promise<{ saved: boolean; why: string }>;

/**
 * 作った直後に1回呼ぶ（失敗は飛ばす＝作るのは止めない）。off の時は何も読まない・書かない。
 * deps.save は試験用（既定は condition-tiers-store.saveConditionTiersAfterWrite）
 */
export async function afterCustomerCreated(
  db: SupabaseClient, pcId: string | null | undefined, via: CreatedVia,
  o: { env?: Env; save?: SaveFn } = {},
): Promise<{ done: boolean; why: string }> {
  try {
    if (!pcId) return { done: false, why: "行の id が無い" };
    if (!customerCreatedTiersOn(o.env)) return { done: false, why: "off" };
    const save = o.save ?? (await import("./condition-tiers-store")).saveConditionTiersAfterWrite;
    const r = await save(db, pcId, o.env);
    console.log(JSON.stringify({ tag: "customer-created-tiers", via, pc: pcId.slice(0, 8), saved: r.saved, why: r.why }));
    return { done: r.saved, why: r.why };
  } catch (e) {
    console.warn("[customer-created-tiers] 飛ばした:", e instanceof Error ? e.message : String(e));
    return { done: false, why: "error" };
  }
}
