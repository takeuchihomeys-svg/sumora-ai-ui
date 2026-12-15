// scripts/lib/staff-added-phrases-load.ts — スタッフが足した一言の型の材料を本番から読む（台帳 #815・読むだけ・LLM なし）
// 2026-12-16 作業員W1: scripts/audit-staff-added-phrases.ts の読みを切り出した（毎朝の self-improve の1行と同じ読み）。
//   line_watch_turns（番ごとの AI の下書き draft_last と実送信 staff_texts）を日付で絞り、書き手は実送信の時刻の messages.staff_writer（会話ごと・期間の中だけ）。申込以降の番は数えない
import type { SupabaseClient } from "@supabase/supabase-js";
import { isPostApplyStatus } from "../../app/lib/llm-alt-provider";
import { editedPhraseRates, draftKeptRatio, staffAddedMorningLine, type TurnIn } from "./staff-added-phrases";

type Row = { conversation_id: string; customer_turn_at: string; conv_status: string | null; draft_last: string | null; staff_texts: Array<{ at?: string; text?: string }> | null; scene_key: string | null; tpo_label: string | null };

export async function loadAddedTurns(sb: SupabaseClient, days: number): Promise<TurnIn[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const rows: Row[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("conversation_id, customer_turn_at, conv_status, draft_last, staff_texts, scene_key, tpo_label").gte("customer_turn_at", since).not("draft_last", "is", null).order("customer_turn_at", { ascending: true }).range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) break;
  }
  const use = rows.filter((r) => !isPostApplyStatus(r.conv_status) && (r.staff_texts ?? []).some((x) => String(x.text ?? "").trim()));
  const writerAt = new Map<string, string>();
  const convs = [...new Set(use.map((r) => r.conversation_id))];
  for (let i = 0; i < convs.length; i += 50) {
    const { data, error } = await sb.from("messages").select("conversation_id, created_at, staff_writer").in("conversation_id", convs.slice(i, i + 50)).neq("sender", "customer").gte("created_at", since).limit(20_000);
    if (error) throw new Error(error.message);
    for (const m of (data ?? []) as Array<{ conversation_id: string; created_at: string; staff_writer: string | null }>) writerAt.set(`${m.conversation_id}|${Math.round(Date.parse(m.created_at) / 1000)}`, m.staff_writer ?? "");
  }
  const writerOf = (conv: string, at?: string) => { if (!at) return ""; const s = Math.round(Date.parse(at) / 1000); for (const d of [0, -1, 1, -2, 2]) { const w = writerAt.get(`${conv}|${s + d}`); if (w !== undefined) return w; } return ""; };
  return use.map((r) => {
    const st = (r.staff_texts ?? []).filter((x) => String(x.text ?? "").trim());
    return { scene: r.scene_key || r.tpo_label || "(場面なし)", writer: writerOf(r.conversation_id, st[0]?.at) === "takeuchi" ? "takeuchi" : "staff", draft: String(r.draft_last ?? ""), sent: st.map((x) => x.text).join("\n") };
  });
}

/** 毎朝の1行（self-improve・STAFF_ADDED_PHRASES_MORNING）: 読み→書き直しを除いた割合→1行 */
export async function runStaffAddedMorning(sb: SupabaseClient, days = 30): Promise<string> {
  const turns = await loadAddedTurns(sb, days);
  const kept = turns.filter((t) => !t.scene.startsWith("対象外") && draftKeptRatio(t.draft, t.sent) >= 0.5).length;
  return staffAddedMorningLine(editedPhraseRates(turns, { minKept: 0.5, minLack: 8 }), kept, days);
}
