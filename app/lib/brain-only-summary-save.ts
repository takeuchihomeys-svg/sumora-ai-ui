// ブレインの戦略の層（と全体の分析）がお客様の要約を保存する1か所（2026-10-13・純関数は brain-only-summary.ts）
//   前の JSON の our_actions・inspection・estimate を残す／予測の記録（next_action_logs・winning_pattern_logs）を書く（旧は /api/customer-summary が書いていた）
//   BRAIN_ONLY_SUMMARY=off の時は旧と同じ（JSON をそのまま上書き・予測の記録は書かない＝要約の route が書く）
import { supabase } from "@/app/lib/supabase-server";
import { isTestConversation } from "@/app/lib/test-conversations";
import { brainOnlySummaryEnabled, mergeStrategySummaryJson, summaryPredictionRows } from "@/app/lib/brain-only-summary";
import { annotateSummaryText, applyGroundedRequirements, GROUND_ROOT_COLS, rootTextsFromCustomerRow } from "@/app/lib/summary-requirements-ground";
import { stagedOn } from "@/app/lib/switch-stage";

/** 根を照らす材料: このお客様の全部の会話のお客様の発言（新しい順に最大 GROUND_MSG_LIMIT 通）と、条件の列・最初の条件の書式 */
export type GroundMaterials = { texts: string[]; windowTruncated: boolean; rootTexts: string[]; staffTexts: string[] };
export const GROUND_MSG_LIMIT = 1000;

/** 読めない時は発言を空（＝要約は変えない） */
export async function loadGroundMaterials(conversationId: string | null, propertyCustomerId: string | null): Promise<GroundMaterials> {
  if (!conversationId) return { texts: [], windowTruncated: false, rootTexts: [], staffTexts: [] };
  // 同じお客様の別の会話（LINE の別アカウント・入り直し）にも発言がある（実物 643060a0: 床の色の希望は別の会話だけ）→ 同じお客様の会話を全部読む
  const convIds = new Set<string>([conversationId]);
  if (propertyCustomerId) {
    const { data: convs, error: ce } = await supabase.from("conversations").select("id").eq("property_customer_id", propertyCustomerId).limit(20);
    if (ce) return { texts: [], windowTruncated: false, rootTexts: [], staffTexts: [] };
    for (const c of (convs ?? []) as Array<{ id: string }>) convIds.add(c.id);
  }
  const [msgs, staff, row] = await Promise.all([
    supabase.from("messages").select("text")
      .in("conversation_id", [...convIds]).eq("sender", "customer").not("text", "is", null)
      .order("created_at", { ascending: false }).limit(GROUND_MSG_LIMIT),
    // スタッフが条件として受けた言い方（電話で決まった条件など）を根に数えるため
    supabase.from("messages").select("text")
      .in("conversation_id", [...convIds]).neq("sender", "customer").not("text", "is", null)
      .order("created_at", { ascending: false }).limit(GROUND_MSG_LIMIT),
    propertyCustomerId
      ? supabase.from("property_customers").select(GROUND_ROOT_COLS).eq("id", propertyCustomerId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (msgs.error || !msgs.data || staff.error || !staff.data) return { texts: [], windowTruncated: false, rootTexts: [], staffTexts: [] };
  const raw = msgs.data as Array<{ text: string | null }>;
  const rawStaff = staff.data as Array<{ text: string | null }>;
  return {
    texts: raw.map((m) => String(m.text ?? "")).filter((t) => t && t !== "[画像]" && t !== "[動画]"),
    windowTruncated: raw.length >= GROUND_MSG_LIMIT || rawStaff.length >= GROUND_MSG_LIMIT,
    staffTexts: rawStaff.map((m) => String(m.text ?? "")).filter(Boolean),
    rootTexts: rootTextsFromCustomerRow((row.data as Record<string, unknown> | null) ?? null),
  };
}

/**
 * 2026-12-11 SUMMARY_REQ_GROUNDED（既定 off）: 要約の requirements をお客様の根で分ける（物件への質問は property_questions へ・根の無い条件は落とす）。
 *   根＝お客様の発言・条件の列（pet・preferences・ng_points 等）・最初の条件の書式（raw_format_text）。発言の窓が切れている時は落とさない（確かめられない＝残す）
 * 文（ai_summary）は書き換えず、末尾に点検の行を付けてブレインに伝える（brain-core は文を【顧客の会話ストーリー】として読む）
 */
export async function groundSummaryForSave(
  conversationId: string | null, propertyCustomerId: string | null, summaryText: string | null, json: Record<string, unknown> | null,
  load: (c: string | null, pc: string | null) => Promise<GroundMaterials> = loadGroundMaterials,
): Promise<{ summaryText: string | null; json: Record<string, unknown> | null }> {
  if (!json || !Array.isArray(json.requirements) || !conversationId) return { summaryText, json };
  const m = await load(conversationId, propertyCustomerId).catch(() => ({ texts: [], windowTruncated: false, rootTexts: [], staffTexts: [] } as GroundMaterials));
  const g = applyGroundedRequirements(json, m.texts, { rootTexts: m.rootTexts, windowTruncated: m.windowTruncated, staffTexts: m.staffTexts });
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
  if (stagedOn("SUMMARY_REQ_GROUNDED")) ({ summaryText, json } = await groundSummaryForSave(i.conversationId, i.propertyCustomerId, summaryText, json));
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
