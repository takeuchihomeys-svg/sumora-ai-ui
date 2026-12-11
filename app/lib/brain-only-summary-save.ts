// ブレインの戦略の層（と全体の分析）がお客様の要約を保存する1か所（2026-10-13・純関数は brain-only-summary.ts）
//   前の JSON の our_actions・inspection・estimate を残す／予測の記録（next_action_logs・winning_pattern_logs）を書く（旧は /api/customer-summary が書いていた）
//   BRAIN_ONLY_SUMMARY=off の時は旧と同じ（JSON をそのまま上書き・予測の記録は書かない＝要約の route が書く）
import { supabase } from "@/app/lib/supabase-server";
import { isTestConversation } from "@/app/lib/test-conversations";
import { brainOnlySummaryEnabled, mergeStrategySummaryJson, summaryPredictionRows } from "@/app/lib/brain-only-summary";
import { annotateSummaryText, applyGroundedRequirements } from "@/app/lib/summary-requirements-ground";
import { stagedOn } from "@/app/lib/switch-stage";

/** この会話のお客様の発言（新しい順に最大300通・文だけ）。読めない時は空（＝要約は変えない） */
export async function loadCustomerTextsForGround(conversationId: string | null): Promise<string[]> {
  if (!conversationId) return [];
  const { data, error } = await supabase.from("messages").select("text")
    .eq("conversation_id", conversationId).eq("sender", "customer").not("text", "is", null)
    .order("created_at", { ascending: false }).limit(300);
  if (error || !data) return [];
  return (data as Array<{ text: string | null }>).map((m) => String(m.text ?? "")).filter((t) => t && t !== "[画像]" && t !== "[動画]");
}

/**
 * 2026-12-11 SUMMARY_REQ_GROUNDED（既定 off）: 要約の requirements をお客様の発言の根で分ける（物件への質問は property_questions へ・根の無い条件は落とす）。
 * 文（ai_summary）は書き換えず、末尾に点検の行を付けてブレインに伝える（brain-core は文を【顧客の会話ストーリー】として読む）
 */
export async function groundSummaryForSave(
  conversationId: string | null, summaryText: string | null, json: Record<string, unknown> | null,
  loadTexts: (c: string | null) => Promise<string[]> = loadCustomerTextsForGround,
): Promise<{ summaryText: string | null; json: Record<string, unknown> | null }> {
  if (!json || !Array.isArray(json.requirements) || !conversationId) return { summaryText, json };
  const texts = await loadTexts(conversationId).catch(() => [] as string[]);
  const g = applyGroundedRequirements(json, texts);
  if (g.result?.changed) {
    console.log(JSON.stringify({ tag: "summary:req-grounded", conversationId, questions: g.result.propertyQuestions, dropped: g.result.dropped }));
  }
  return { summaryText: annotateSummaryText(summaryText, g.result), json: g.json };
}

export async function saveBrainSummary(i: {
  propertyCustomerId: string;
  conversationId: string | null;
  summaryText: string | null;
  summaryJson: unknown;
  nowIso?: string;
}): Promise<void> {
  const on = brainOnlySummaryEnabled();
  let json: Record<string, unknown> | null = i.summaryJson && typeof i.summaryJson === "object" ? (i.summaryJson as Record<string, unknown>) : null;
  let summaryText = i.summaryText;
  if (!summaryText && !json) return;
  if (stagedOn("SUMMARY_REQ_GROUNDED")) ({ summaryText, json } = await groundSummaryForSave(i.conversationId, summaryText, json));
  if (on && json) {
    const { data: cur } = await supabase.from("property_customers").select("ai_summary_json").eq("id", i.propertyCustomerId).maybeSingle();
    json = mergeStrategySummaryJson((cur as { ai_summary_json?: unknown } | null)?.ai_summary_json ?? null, json);
  }
  const { error } = await supabase.from("property_customers").update({
    ...(summaryText ? { ai_summary: summaryText } : {}),
    ...(json ? { ai_summary_json: json } : {}),
    ai_summary_at: i.nowIso ?? new Date().toISOString(),
  }).eq("id", i.propertyCustomerId);
  if (error) { console.warn("[brain-summary] save failed:", i.propertyCustomerId, error.message); return; }
  if (!on) return;
  const rows = summaryPredictionRows({
    customerId: i.propertyCustomerId, conversationId: i.conversationId, summaryJson: json,
    isTest: isTestConversation(i.conversationId),
  });
  await Promise.all([
    rows.nextAction ? supabase.from("next_action_logs").insert(rows.nextAction).then(() => {}, () => {}) : null,
    rows.winningPattern ? supabase.from("winning_pattern_logs").insert(rows.winningPattern).then(() => {}, () => {}) : null,
  ]);
}
