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
export const sentPropertiesLinkFillOn = (env?: Env) => stagedOnGlobal(SENT_PROPERTIES_LINK_FILL, env);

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
