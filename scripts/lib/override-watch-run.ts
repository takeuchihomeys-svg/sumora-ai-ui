// scripts/lib/override-watch-run.ts — 上書きの検出の読み取り（watch-brain-override.ts と毎朝の self-improve が共有・読むだけ）
//   2026-12-12 作業員C2: watch-brain-override.ts の本体をここへ移した（朝の1行から呼ぶため）。1日分（JST）だけ日付で絞って読む。
import type { SupabaseClient } from "@supabase/supabase-js";
import { detectOverrides, type WatchTurn, type Override, type ExitDriftInput } from "../../app/lib/override-watch";

export async function collectOverrides(sb: SupabaseClient, day: string): Promise<{ turns: number; all: Override[]; exits: ExitDriftInput[] }> {
  const from = new Date(`${day}T00:00:00+09:00`).toISOString();
  const to = new Date(Date.parse(from) + 864e5).toISOString();
  const { data: rows, error } = await sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, draft_last, draft_last_at, final_check, materials, staff_texts")
    .gte("customer_turn_at", from).lt("customer_turn_at", to).not("draft_last", "is", null).order("id");
  if (error) throw new Error(error.message);
  const all: Override[] = [];
  const exits: ExitDriftInput[] = [];
  for (const r of rows ?? []) {
    const cid = r.conversation_id as string;
    const until = (r.draft_last_at as string | null) ?? to;
    const [{ data: staff }, { data: logs }] = await Promise.all([
      sb.from("messages").select("text, created_at").eq("conversation_id", cid).eq("sender", "staff").lt("created_at", r.customer_turn_at).order("created_at", { ascending: false }).limit(2),
      sb.from("brain_decision_logs").select("decision_source, digest, created_at").eq("conversation_id", cid).gte("created_at", r.customer_turn_at).lte("created_at", until).order("created_at", { ascending: false }).limit(1),
    ]);
    const lg = logs?.[0] as { decision_source: string | null; digest: Record<string, unknown> | null } | undefined;
    const fc = (r.final_check ?? {}) as { revision_count?: number; confidence?: { fc_removed?: { e?: Array<{ x: string; w?: string[]; r: string[] }> } } };
    const mat = (r.materials ?? {}) as { reply?: { generated?: { caller?: string }; spec?: { tier?: string } } };
    const t: WatchTurn = {
      id: r.id as number, c8: cid.slice(0, 8),
      caller: mat.reply?.generated?.caller ?? null, tier: mat.reply?.spec?.tier ?? null,
      draft: String(r.draft_last ?? ""),
      prevStaff: (staff ?? []).map((m) => String(m.text ?? "")).reverse(),
      fcRevisions: Number(fc.revision_count ?? 0),
      fcRemoved: fc.confidence?.fc_removed?.e ?? [],
      brain: lg ? { ds: lg.decision_source, rw: (lg.digest?.rw as string | undefined) ?? null, rc: (lg.digest?.rc as string | undefined) ?? null } : null,
    };
    all.push(...detectOverrides(t));
    // 2026-12-12 作業員C2（竹内さん 12/12 ①）: 出口が実送信から離れたかを数える材料（その番の実送信＝連投の印つき・無ければ最初の1通）
    if (t.fcRemoved.some((e) => e.r.length)) {
      const st = (Array.isArray(r.staff_texts) ? r.staff_texts : []) as Array<{ text?: string; burst?: boolean }>;
      const pick = st.filter((x) => x.burst === true);
      exits.push({ id: t.id, draft: t.draft, staff: (pick.length ? pick : st.slice(0, 1)).map((x) => String(x.text ?? "")), entries: t.fcRemoved.map((e) => ({ x: e.x, r: e.r })) });
    }
  }
  return { turns: rows?.length ?? 0, all, exits };
}
