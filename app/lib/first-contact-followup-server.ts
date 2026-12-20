// app/lib/first-contact-followup-server.ts — 初回の【物件確認した】を送った後に2枚目の要対応を置く（FIRST_CONTACT_PAIR・既定 off）
//
// 2026-12-16 作業員W4（竹内さんの決め「初回は 挨拶で返信→AIX【物件確認した】＋2枚目（条件が無ければ条件ヒアリング・あれば物件ピックアップ）」）:
//   本番14日の画像／URL の初回 7会話で、スタッフは【物件確認した】の 0〜6分後に2枚目を送っていた（条件ヒアリング 3・物件ピックアップ＋オススメ 4）。
//   今は【物件確認した】を送ると要対応が済みになるだけで、2枚目は次のお客様の発言までブレインが立てない。
//   置くだけ（売上番長グループへは通知しない・竹内さんの答え② 12/16「画面の上に出すだけ」）。約束の続き（promise-queue）が先に立てていれば置かない（1会話1件の pending）。
//   記録: FIRST_CONTACT_FOLLOWUP_LOG（既定 on）で印 first-contact-followup（at=aix_sent）をログに出す
import { supabase } from "@/app/lib/supabase-server";
import { isNoLineTestConversation } from "@/app/lib/test-conversations";
import { MAIN_AIX_ITEM_OR } from "@/app/lib/viewing-day-greeting";
import { isConditionFormMessage } from "@/app/lib/reply-context";
import { pickupConditionsReady, type HearingKnown } from "@/app/lib/hearing-form";
import { firstContactPairOn, firstContactFollowupLogOn, firstContactPairNext, firstContactPairNote, firstContactFollowupMark } from "@/app/lib/first-contact-followup";

/** 2枚目を置いたら true。log-aix-usage（要対応を済みにした後・約束の続きの後）から呼ぶ */
export async function placeFirstContactPair(conversationId: string, sentAixType: string, sentAtIso: string | null): Promise<boolean> {
  if (!firstContactPairOn() && !firstContactFollowupLogOn()) return false;
  const sent = sentAixType === "property_check" ? "property_check_result" : sentAixType;
  if (sent !== "property_check_result") return false;
  if (isNoLineTestConversation(conversationId)) return false;
  const before = sentAtIso && Number.isFinite(Date.parse(sentAtIso)) ? new Date(Date.parse(sentAtIso) - 60_000).toISOString() : new Date(Date.now() - 60_000).toISOString();
  // それまでに送った AIX（今回の1本は記録済みなので、送った時刻の1分前より前だけを数える）
  const { count: prior } = await supabase.from("aix_usage_logs").select("id", { count: "exact", head: true }).eq("conversation_id", conversationId).lt("created_at", before);
  const priorAixCount = prior ?? 0;
  if (priorAixCount > 0) return false; // 初回の流れではない（記録も出さない）
  const [{ data: conv }, { data: msgs }] = await Promise.all([
    supabase.from("conversations").select("customer_name, is_post_apply, property_customer_id").eq("id", conversationId).maybeSingle(),
    supabase.from("messages").select("sender, text").eq("conversation_id", conversationId).eq("sender", "customer").order("created_at", { ascending: true }).limit(40),
  ]);
  if (!conv || (conv as { is_post_apply?: boolean | null }).is_post_apply) return false;
  const texts = ((msgs ?? []) as Array<{ text: string | null }>).map((m) => m.text ?? "").filter((t) => t.trim() !== "");
  let known: HearingKnown | null = null;
  const pcId = (conv as { property_customer_id?: string | null }).property_customer_id ?? null;
  if (pcId) {
    const { data: pc } = await supabase.from("property_customers").select("desired_area, rent_max, rent_min").eq("id", pcId).maybeSingle();
    known = (pc ?? null) as HearingKnown | null;
  }
  const conditionsKnown = texts.some((t) => isConditionFormMessage(t)) || pickupConditionsReady(known, texts).ready;
  const second = firstContactPairNext({ sentAixType: sent, priorAixCount, conditionsKnown });
  const log = (result: "second_set" | "second_skip" | "none", why: string) => {
    if (firstContactFollowupLogOn()) console.log(JSON.stringify(firstContactFollowupMark({ at: "aix_sent", conversationId, open: null, aixSentCount: priorAixCount, result, why, second: second ?? (conditionsKnown ? "property_send" : "condition_hearing") })));
  };
  if (!second) { log("none", "pair_off"); return false; }
  const { data: open } = await supabase.from("aix_action_items").select("id, action").eq("conversation_id", conversationId).eq("status", "pending").or(MAIN_AIX_ITEM_OR).limit(1);
  if (open && open.length) { log("second_skip", `open:${(open[0] as { action?: string }).action ?? "?"}`); return false; }
  const now = new Date().toISOString();
  const { error } = await supabase.from("aix_action_items").insert({
    conversation_id: conversationId, customer_name: ((conv as { customer_name?: string | null }).customer_name) || null, action: second, check_pattern: null,
    status: "pending", brain_analyzed_msg_ts: null, notified_at: now, resolution_note: firstContactPairNote(second),
  });
  if (error) { if (!/duplicate|unique/i.test(error.message)) console.warn("[first-contact-pair] insert failed:", conversationId, error.message); log("second_skip", "insert"); return false; }
  log("second_set", conditionsKnown ? "conditions_known" : "no_conditions");
  return true;
}
