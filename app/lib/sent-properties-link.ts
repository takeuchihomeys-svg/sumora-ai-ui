// 2026-12-09 作業員D（統括役の頼み (A)）: 会話が物件顧客に結ばれた時、その会話で先に送った物件（sent_properties）の
//   property_customer_id が空の行を同じ顧客で埋める。
//   なぜ: 物件顧客の行ができる前に送った物件（30日で 5会話・29行）が顧客に結ばれず、送った物件の数え・好みの学び・
//   拡張との重なりの数えから抜けていた。
//   守り: 空の行だけ（.is(null) の条件付きの書き換え）・消さない・会話 id で絞る・既定 off（SENT_PROPERTIES_LINK_FILL）。
//   (B) フォーマットの無い会話に顧客の行を作る・(C) アカウントをまたぐ結びは竹内さんの決め待ちなので作らない。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const SENT_PROPERTIES_LINK_FILL = "SENT_PROPERTIES_LINK_FILL";
export const sentPropertiesLinkFillOn = (env?: Env) => stagedOnGlobal("SENT_PROPERTIES_LINK_FILL", env); // 名前は文字列で直書き（stage-coverage の点検が読める形・12/10 作業員F）

export type LinkFillResult = { filled: number; ids: string[]; error?: string };

/** 埋めてよいかの純粋な判定（会話 id・顧客 id が揃い、行が同じ会話で顧客が空の時だけ） */
export function linkFillTargets<T extends { id: string; conversation_id: string | null; property_customer_id: string | null }>(rows: T[], conversationId: string): T[] {
  return rows.filter((r) => r.conversation_id === conversationId && !r.property_customer_id);
}

/**
 * 会話 conversationId の sent_properties で property_customer_id が空の行を customerId で埋める。
 * スイッチが off なら何もしない（force で一回きりの台本からも呼べる）。失敗しても投げない（結びの本体を止めない）。
 */
export async function fillSentPropertiesCustomer(db: SupabaseClient, conversationId: string | null | undefined, customerId: string | null | undefined, opts: { force?: boolean; dryRun?: boolean } = {}): Promise<LinkFillResult> {
  if (!conversationId || !customerId) return { filled: 0, ids: [] };
  if (!opts.force && !sentPropertiesLinkFillOn()) return { filled: 0, ids: [] };
  try {
    const { data, error } = await db.from("sent_properties").select("id, conversation_id, property_customer_id")
      .eq("conversation_id", conversationId).is("property_customer_id", null).limit(1000);
    if (error) return { filled: 0, ids: [], error: error.message };
    const ids = linkFillTargets((data ?? []) as Array<{ id: string; conversation_id: string | null; property_customer_id: string | null }>, conversationId).map((r) => r.id);
    if (!ids.length || opts.dryRun) return { filled: 0, ids };
    const { data: up, error: upErr } = await db.from("sent_properties").update({ property_customer_id: customerId })
      .in("id", ids).eq("conversation_id", conversationId).is("property_customer_id", null).select("id");
    if (upErr) return { filled: 0, ids, error: upErr.message };
    const done = ((up ?? []) as Array<{ id: string }>).map((r) => r.id);
    console.log(JSON.stringify({ tag: "sent-properties-link:fill", conversationId, customerId, filled: done.length }));
    return { filled: done.length, ids: done };
  } catch (e) {
    return { filled: 0, ids: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 2026-12-09 作業員D（統括役の頼み）: 毎晩の空き埋め。line-webhook-text の結び（書式が届いた時）は触らない決まりなので、
 *   結ばれた後に残った空きを毎晩拾う（/api/cron/sent-image-reread の後ろに1手・JST 4:50）。
 *   直近 days 日の「顧客が空き・会話あり」の送った行 → 会話が顧客に結ばれていれば埋める。スイッチ（SENT_PROPERTIES_LINK_FILL）に従う。
 */
export async function sweepSentPropertiesLink(db: SupabaseClient, opts: { days?: number; maxConversations?: number; dry?: boolean } = {}): Promise<{ on: boolean; rows: number; conversations: number; linked: number; filled: number; errors: number }> {
  const out = { on: sentPropertiesLinkFillOn(), rows: 0, conversations: 0, linked: 0, filled: 0, errors: 0 };
  if (!out.on) return out;
  const since = new Date(Date.now() - (opts.days ?? 30) * 86400000).toISOString();
  const { data, error } = await db.from("sent_properties").select("conversation_id")
    .is("property_customer_id", null).not("conversation_id", "is", null).gte("sent_at", since).limit(2000);
  if (error) { out.errors++; return out; }
  const rows = (data ?? []) as Array<{ conversation_id: string }>;
  out.rows = rows.length;
  const convIds = [...new Set(rows.map((r) => r.conversation_id))].slice(0, opts.maxConversations ?? 200);
  out.conversations = convIds.length;
  for (let i = 0; i < convIds.length; i += 25) {
    const { data: cs, error: ce } = await db.from("conversations").select("id, property_customer_id").in("id", convIds.slice(i, i + 25));
    if (ce) { out.errors++; continue; }
    for (const c of (cs ?? []) as Array<{ id: string; property_customer_id: string | null }>) {
      if (!c.property_customer_id) continue;
      out.linked++;
      const r = await fillSentPropertiesCustomer(db, c.id, c.property_customer_id, { dryRun: opts.dry });
      if (r.error) out.errors++;
      out.filled += opts.dry ? r.ids.length : r.filled;
    }
  }
  return out;
}
