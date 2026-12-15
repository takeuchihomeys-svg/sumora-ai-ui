// 2026-12-09 作業員D（統括役の頼み (B)・竹内さんの決め 12/09「自動で作って良い」）:
//   書式の無い会話でスタッフが物件を送った時（sent_properties に行ができた時）、その会話にお客様の行（property_customers）が無ければ、
//   会話のお客様の発言の読み（hearing-form.hearingKnownFromCustomerTexts・AIX の画面が使っている今ある読み）から最小のお客様の行を作り、
//   会話と送った物件をその行に結ぶ。
//   なぜ: 書式の無い会話で送った物件（30日で 7会話・37行）が誰にも結ばれず、送った物件の数え・好みの学び・物件出しから抜けていた。
//   守り:
//   - 既定 off（AUTO_CUSTOMER_FROM_SENT）・YUMA で確かめてから上げる
//   - 同じ LINE の人の行が既にあれば作らずにそれに結ぶ（重複を作らない）。ただしその行が別のアカウントの会話に結ばれている・
//     別のアカウントの行の時は結ばない＝(C) アカウントまたぎは竹内さんの決め待ち（実物 3ec3e8a4: ieyasu の会話・同じ LINE の行は sumora の会話に結ばれていた）
//   - 会話の結びは空きだけの条件付き（.is(null)）・消さない・列は足さない
//   - あとで書式が届いたら、line-webhook-text も sync-from-screening も結ばれた行を使う（新しく作らない）。
//     sync-from-screening は、この行（format_received=false）の空欄を書式の読みで埋める（route 側）
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOnGlobal } from "./staged-global";
import { NOT_MERGED_OR } from "./customer-merged";
import { hearingKnownFromCustomerTexts } from "./hearing-form";
import { normalizeRentUnits } from "./rent-units";
import { fillSentPropertiesCustomer } from "./sent-properties-link";
import { storeDesiredAreaStationsFor } from "./desired-area-stations-server";

type Env = Record<string, string | undefined>;
export const AUTO_CUSTOMER_FROM_SENT = "AUTO_CUSTOMER_FROM_SENT";
export const autoCustomerFromSentOn = (env?: Env) => stagedOnGlobal("AUTO_CUSTOMER_FROM_SENT", env); // 名前は文字列で直書き（stage-coverage の点検が読める形・12/10 作業員F）
/** 作った行の印（property_condition_history.source_message_id） */
export const AUTO_CUSTOMER_SOURCE = "auto_customer_from_sent";

/** お客様の発言から最小の条件（読めた欄だけ・推測で埋めない） */
export function minimalCustomerFields(customerTexts: ReadonlyArray<string | null | undefined>): Record<string, unknown> {
  const k = hearingKnownFromCustomerTexts(customerTexts);
  const out: Record<string, unknown> = {};
  if (k.desired_area) out.desired_area = k.desired_area;
  if (k.floor_plan) out.floor_plan = k.floor_plan;
  if (typeof k.rent_max === "number" && k.rent_max > 0) out.rent_max = k.rent_max;
  if (k.move_in_time) out.move_in_time = k.move_in_time;
  if (typeof k.occupants === "number" && k.occupants > 0) out.occupants = k.occupants;
  return Object.keys(out).length ? (normalizeRentUnits(out as never) as Record<string, unknown>) : out;
}

/** 自動で作った行に書式が届いた時に埋める欄（行の空欄だけ・書式で読めた欄だけ・上書きしない） */
export const AUTO_ROW_FILL_FIELDS = ["desired_area", "floor_plan", "rent_min", "rent_max", "move_in_time", "walk_minutes", "initial_cost_limit", "building_age"] as const;
export function autoRowFormatFill(row: Record<string, unknown> | null | undefined, parsed: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!parsed) return out;
  for (const k of AUTO_ROW_FILL_FIELDS) {
    const cur = row?.[k];
    const v = parsed[k];
    if ((cur == null || cur === "") && v != null && v !== "") out[k] = v;
  }
  return out;
}

export type SameLineCandidate = { id: string; account: string | null; created_at: string | null; linkedAccounts: Array<string | null> };
/**
 * 同じ LINE の人の行のうち、結んでよい物を1つ選ぶ（純関数）。
 *   行の account が会話と違う・行に結ばれた会話のアカウントが違う → 結ばない（アカウントまたぎ）。
 *   結んでよい行が無く、またぎの行がある → "cross_account"（作らない・竹内さんの決め待ち）。どれも無ければ null（作る）。
 */
export function pickSameLineCustomer(cands: ReadonlyArray<SameLineCandidate>, convAccount: string | null): { id: string } | "cross_account" | null {
  const ok = (c: SameLineCandidate) => (c.account == null || c.account === convAccount) && c.linkedAccounts.every((a) => a == null || a === convAccount);
  const good = cands.filter(ok).sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
  if (good.length) return { id: good[0].id };
  return cands.length ? "cross_account" : null;
}

export type EnsureResult = { action: "none" | "linked_existing" | "created"; customerId?: string; reason?: string; fields?: Record<string, unknown>; filled?: number };

/**
 * 会話 conversationId に物件を送った後に呼ぶ。会話にお客様の行が無ければ、同じ LINE の行に結ぶか、最小の行を作って結ぶ。
 *   スイッチが off なら何もしない（force で一回きりの台本からも呼べる）。dryRun は読むだけ。失敗しても投げない（送った記録の本体を止めない）。
 */
export async function ensureCustomerForSent(db: SupabaseClient, conversationId: string | null | undefined, opts: { force?: boolean; dryRun?: boolean; fields?: Record<string, unknown>; source?: string } = {}): Promise<EnsureResult> {
  // 2026-12-10 作業員F: fields・source を渡すと、発言の読みの代わりにその欄で作る（条件の答えから作る customer-from-answer.ts）。渡さなければ今まで通り
  const source = opts.source ?? AUTO_CUSTOMER_SOURCE;
  if (!conversationId) return { action: "none", reason: "no_conversation" };
  if (!opts.force && !autoCustomerFromSentOn()) return { action: "none", reason: "off" };
  try {
    const { data: conv } = await db.from("conversations").select("id, property_customer_id, line_user_id, customer_name, account").eq("id", conversationId).maybeSingle();
    const c = conv as { id: string; property_customer_id: string | null; line_user_id: string | null; customer_name: string | null; account: string | null } | null;
    if (!c) return { action: "none", reason: "no_conversation" };
    if (c.property_customer_id) return { action: "none", reason: "already_linked", customerId: c.property_customer_id };
    if (!c.line_user_id) return { action: "none", reason: "no_line_user" };

    // 同じ LINE の人の行（親の行だけ）
    const { data: same } = await db.from("property_customers").select("id, account, created_at").eq("line_user_id", c.line_user_id).is("parent_customer_id", null).or(NOT_MERGED_OR).limit(10); // 2026-12-09 作業員D（竹内さんの決め 12/09）: 写しの行（status merged・customer-merged.ts）は外す
    const sameRows = (same ?? []) as Array<{ id: string; account: string | null; created_at: string | null }>;
    const cands: SameLineCandidate[] = [];
    for (const r of sameRows) {
      const { data: lc } = await db.from("conversations").select("account").eq("property_customer_id", r.id).limit(20);
      cands.push({ ...r, linkedAccounts: ((lc ?? []) as Array<{ account: string | null }>).map((x) => x.account) });
    }
    const pick = pickSameLineCustomer(cands, c.account);
    if (pick === "cross_account") return { action: "none", reason: "cross_account" };

    if (pick) {
      if (opts.dryRun) return { action: "linked_existing", customerId: pick.id, reason: "dry_run" };
      await db.from("conversations").update({ property_customer_id: pick.id }).eq("id", conversationId).is("property_customer_id", null);
      const f = await fillSentPropertiesCustomer(db, conversationId, pick.id, { force: true });
      console.log(JSON.stringify({ tag: "auto-customer-from-sent:link-existing", conversationId, customerId: pick.id, filled: f.filled }));
      return { action: "linked_existing", customerId: pick.id, filled: f.filled };
    }

    // 最小の行を作る（お客様の発言の読み・読めた欄だけ）
    const { data: msgs } = await db.from("messages").select("text, created_at").eq("conversation_id", conversationId).eq("sender", "customer").order("created_at", { ascending: false }).limit(200);
    const texts = ((msgs ?? []) as Array<{ text: string | null }>).map((m) => m.text).reverse();
    const fields0 = opts.fields && Object.keys(opts.fields).length ? opts.fields : minimalCustomerFields(texts);
    if (opts.dryRun) return { action: "created", reason: "dry_run", fields: fields0 };
    const fields = fields0.desired_area ? (await storeDesiredAreaStationsFor(db, source, fields0, null, { conversationId })).updates : fields0;
    // 作る直前にもう一度（同時に2回届いた時に2行作らない）
    const { data: again } = await db.from("conversations").select("property_customer_id").eq("id", conversationId).maybeSingle();
    if ((again as { property_customer_id?: string | null } | null)?.property_customer_id) return { action: "none", reason: "already_linked" };
    const { data: created, error } = await db.from("property_customers").insert({
      customer_name: c.customer_name || "名前未設定",
      line_user_id: c.line_user_id,
      account: c.account,
      status: "new_inquiry",
      format_received: false,
      ...fields,
    }).select("id").maybeSingle();
    if (error || !created) return { action: "none", reason: `insert_error:${error?.message ?? "no_row"}` };
    const id = (created as { id: string }).id;
    const { data: linked } = await db.from("conversations").update({ property_customer_id: id }).eq("id", conversationId).is("property_customer_id", null).select("id");
    if (!(linked ?? []).length) console.log(JSON.stringify({ tag: "auto-customer-from-sent:link-raced", conversationId, customerId: id }));
    for (const [k, v] of Object.entries(fields)) {
      await db.from("property_condition_history").insert({ property_customer_id: id, changed_field: k, old_value: null, new_value: String(v), source_message_id: source });
    }
    // 2026-12-15 作業員W3（CUSTOMER_CREATED_TIERS・既定 off）: 作った直後に条件の段と地図を作る（書いた後の1か所に合流・履歴は上で書いた分のまま）
    await (await import("./customer-created-tiers")).afterCustomerCreated(db, id, "auto_customer_from_sent");
    const f = await fillSentPropertiesCustomer(db, conversationId, id, { force: true });
    console.log(JSON.stringify({ tag: "auto-customer-from-sent:created", conversationId, customerId: id, fields: Object.keys(fields), filled: f.filled }));
    return { action: "created", customerId: id, fields, filled: f.filled };
  } catch (e) {
    return { action: "none", reason: `error:${e instanceof Error ? e.message : String(e)}` };
  }
}
