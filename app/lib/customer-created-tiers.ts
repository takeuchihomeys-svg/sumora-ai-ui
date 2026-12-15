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

// ═════════════════════════════════════════════════════════════════════════════
// 2026-12-15 作業員W3（統括役の頼み・案A）: line-webhook-text の新規登録（フォームの本線）は触らない決まり＝作った直後に合流できない。
//   そこで、行ができた後に必ず通る「条件を読む口」（GET /api/property-customers?id=・/api/property-brain/judge）で、
//   地図がまだ無く、今の列から地図が作れる客にだけ、書いた後の1か所（saveConditionTiersAfterWrite）を1回通す。
//   route.ts の handleTextMessage の後に置かない理由: 新規登録の INSERT は autoParseFormat の中で after() に回る＝返った時点で行がまだ無い事がある。
//   スイッチは CUSTOMER_TIERS_ON_READ（別にした）。理由: 読む口は拡張の検索のたびに通る熱い道で、作る口（CUSTOMER_CREATED_TIERS）とは
//     足す重さと戻す時の影響が違う＝別々に段を上げ下げできるようにする。
//   1回だけの線: 「地図が無い」かつ「今の列から地図が作れる（prefMapColumnsSync が next を返す）」かつ PREF_MAP_COLUMNS_SYNC が on の時だけ呼ぶ。
//     呼べば地図を書く＝次に読む時は「地図あり」で呼ばない。地図が作れない客（列が空・merged）は最初から呼ばない＝読むたびに空振りしない。
// ═════════════════════════════════════════════════════════════════════════════
export const customerTiersOnReadOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("CUSTOMER_TIERS_ON_READ", env, STAGE_OFF);

type ReadRow = { status?: string | null; condition_tiers?: unknown } & Record<string, unknown>;
type ReadFn = (db: SupabaseClient, pcId: string) => Promise<ReadRow | null>;

/** 読む口で合流を通すか（純関数・読み書きなし） */
export function needsTiersOnRead(row: ReadRow | null | undefined, o: { syncOn: boolean; nowIso: string; sync: (r: ReadRow, at: string) => { next: unknown } }): { need: boolean; why: string } {
  if (!row) return { need: false, why: "行が無い" };
  if (!o.syncOn) return { need: false, why: "PREF_MAP_COLUMNS_SYNC が off（呼んでも地図ができない）" };
  const ct = row.condition_tiers as { pref_map?: unknown } | null | undefined;
  if (ct && typeof ct === "object" && ct.pref_map && typeof ct.pref_map === "object") return { need: false, why: "地図あり" };
  if (!o.sync(row, o.nowIso).next) return { need: false, why: "列から地図が作れない" };
  return { need: true, why: "地図なし・列から作れる" };
}

/**
 * 読む口から呼ぶ（失敗は飛ばす＝読みは止めない）。合流を通して書いた時は、書いた後の condition_tiers を返す（呼ぶ側がその場で使える）。
 * row を渡せば読まない（GET ?id= は "*" で読んだ行がある）。deps は試験用
 */
export async function ensureTiersOnRead(
  db: SupabaseClient, pcId: string | null | undefined, via: "get_customer" | "judge",
  o: { row?: ReadRow | null; env?: Env; save?: SaveFn; read?: ReadFn; nowIso?: string } = {},
): Promise<{ done: boolean; why: string; conditionTiers?: unknown }> {
  try {
    if (!pcId) return { done: false, why: "行の id が無い" };
    if (!customerTiersOnReadOn(o.env)) return { done: false, why: "off" };
    const pms = await import("./pref-map-columns-sync");
    const readRow: ReadFn = o.read ?? (async (d, id) => {
      const { data } = await d.from("property_customers").select(`status,condition_tiers,${pms.SYNC_COLUMNS.join(",")}`).eq("id", id).maybeSingle();
      return (data ?? null) as unknown as ReadRow | null;
    });
    const row = o.row !== undefined ? o.row : await readRow(db, pcId);
    const n = needsTiersOnRead(row, { syncOn: pms.prefMapColumnsSyncOn(o.env), nowIso: o.nowIso ?? new Date().toISOString(), sync: (r, at) => pms.prefMapColumnsSync(r as never, at) });
    if (!n.need) return { done: false, why: n.why };
    const save = o.save ?? (await import("./condition-tiers-store")).saveConditionTiersAfterWrite;
    const r = await save(db, pcId, o.env);
    console.log(JSON.stringify({ tag: "customer-tiers-on-read", via, pc: pcId.slice(0, 8), saved: r.saved, why: r.why }));
    if (!r.saved) return { done: false, why: r.why };
    const after = await readRow(db, pcId);
    return { done: true, why: r.why, conditionTiers: after?.condition_tiers ?? null };
  } catch (e) {
    console.warn("[customer-tiers-on-read] 飛ばした:", e instanceof Error ? e.message : String(e));
    return { done: false, why: "error" };
  }
}
