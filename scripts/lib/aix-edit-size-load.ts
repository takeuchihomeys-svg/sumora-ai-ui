// scripts/lib/aix-edit-size-load.ts — AIX の直しの大きさ（app/lib/aix-edit-size.ts）の材料を集める口（読むだけ・LLM なし・台帳 #1085）
//   aix_usage_logs（押下・送った文）→ aix_generate_log（押下の前60分の生成）→ messages.staff_writer（竹内さんの送信だけ）。テストの会話は外す。
import type { SupabaseClient } from "@supabase/supabase-js";
import { isTestConversation } from "../../app/lib/test-conversations";
import { editRowOf, pickGenFor, summarizeEditSize, type EditGen, type EditPress, type EditRow, type EditSummary } from "../../app/lib/aix-edit-size";

type Press = EditPress & { line_message_id: string | null };

async function readAll<T>(q: (f: number, t: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, cap = 20_000): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < cap; i += 1000) { const r = await q(i, i + 999); if (r.error) throw new Error(r.error.message); const d = (r.data ?? []) as T[]; out.push(...d); if (d.length < 1000) break; }
  return out;
}

export async function runAixEditSize(sb: SupabaseClient, opts: { days?: number; writer?: string } = {}): Promise<EditSummary & { days: number }> {
  const days = opts.days ?? 14, writer = opts.writer ?? "takeuchi";
  const since = new Date(Date.now() - days * 86400e3).toISOString();
  const [presses, gens] = await Promise.all([
    readAll<Press>((f, t) => sb.from("aix_usage_logs").select("conversation_id, aix_type, check_pattern, send_mode, app_sub_mode, created_at, sent_at, generated_text, was_edited, line_message_id, picker_choices").gte("created_at", since).not("generated_text", "is", null).order("created_at").range(f, t)),
    readAll<EditGen>((f, t) => sb.from("aix_generate_log").select("conversation_id, action_type, generated_text, generated_at, conditions_snapshot").gte("generated_at", new Date(Date.parse(since) - 3600e3).toISOString()).not("generated_text", "is", null).order("generated_at").range(f, t)),
  ]);
  const ps = presses.filter((p) => !!p.conversation_id && !isTestConversation(p.conversation_id) && !!String(p.generated_text ?? "").trim());
  const writerByLine = new Map<string, string>();
  if (writer !== "all") {
    const ids = [...new Set(ps.map((p) => p.line_message_id).filter(Boolean))] as string[];
    for (let i = 0; i < ids.length; i += 300) {
      const { data, error } = await sb.from("messages").select("line_message_id, staff_writer").in("line_message_id", ids.slice(i, i + 300));
      if (error) throw new Error(error.message);
      for (const m of (data ?? []) as Array<{ line_message_id: string; staff_writer: string | null }>) writerByLine.set(m.line_message_id, m.staff_writer ?? "不明");
    }
  }
  const gensBy = new Map<string, EditGen[]>();
  for (const g of gens) { const k = `${g.conversation_id}|${g.action_type}`; if (!gensBy.has(k)) gensBy.set(k, []); gensBy.get(k)!.push(g); }
  const rows: EditRow[] = []; let skippedNoGen = 0;
  for (const p of ps) {
    if (writer !== "all" && (p.line_message_id ? writerByLine.get(p.line_message_id) : undefined) !== writer) continue;
    const g = pickGenFor(p, gensBy.get(`${p.conversation_id}|${p.aix_type}`) ?? []);
    if (!g) { skippedNoGen++; continue; }
    rows.push(editRowOf(p, g));
  }
  return { ...summarizeEditSize(rows, skippedNoGen), days };
}
