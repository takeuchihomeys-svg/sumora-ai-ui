// scripts/lib/pillar-rules-run.ts — 柱の「今」と「次」の行に、作業の前に読む決まり（設計知見の RAG）を毎朝付ける（台帳 #1881 ③・KB 931ffc7f・07f2cbfa）
//   決まりは scripts/lib/pillar-rules.ts（純関数・試験あり）。ここは読む→引く→書くだけ。
//   呼ぶ所: scripts/self-improve.ts --write（朝・柱の並べ直しの後）・手は scripts/pillar-intake.ts --rules [--dry]。
//   費用: 埋め込み 1行1回（柱 9本×3行＝27回まで・7日のうちに付けた行は引かない）。設計知見の行は1回だけ読んで使い回す。LLM なし。
//   書く物: 行の next_step の末尾に1行（印 RULES_MARK）。題・段・並びは触らない。
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { isPillarTitle } from "./pillar-intake";
import { headsWithoutRules, pillarHeads, rulesFresh, rulesNote, type HeadRow, type RuleHit } from "./pillar-rules";

export type RulesRun = { heads: number; marked: number[]; fresh: number; empty: number; error?: string; dry?: boolean };

const jst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");

async function loadHeads(sb: SupabaseClient): Promise<{ heads: ReturnType<typeof pillarHeads> } | { error: string }> {
  const { data, error } = await fetchAllRowsResult<HeadRow>((a, b) => sb.from("work_items").select("id,title,stage,parent_id,pillar_order,next_step").order("id").range(a, b), { label: "pillar-rules" });
  if (error || !data) return { error: `台帳を読めなかった（${error?.message ?? "?"}）` };
  const pillars = data.filter((r) => isPillarTitle(r.title) && r.stage !== "dropped").map((r) => r.id).sort((a, b) => a - b);
  return { heads: pillarHeads(data, pillars) };
}

export async function markPillarHeads(sb: SupabaseClient, opts: { dry?: boolean } = {}): Promise<RulesRun> {
  const h = await loadHeads(sb);
  if ("error" in h) return { heads: 0, marked: [], fresh: 0, empty: 0, error: h.error };
  const now = Date.now();
  const todo = h.heads.filter((x) => !rulesFresh(x.row.next_step, now));
  const run: RulesRun = { heads: h.heads.length, marked: [], fresh: h.heads.length - todo.length, empty: 0, ...(opts.dry ? { dry: true } : {}) };
  if (opts.dry || !todo.length) return run;
  const { loadRagRows, searchKbPinned } = await import("../../app/lib/design-knowledge-rag-server");
  const kbRows = await loadRagRows(sb);
  const stamp = jst();
  for (const x of todo) {
    const q = String(x.row.title ?? "").slice(0, 300);
    let hits: RuleHit[] = [];
    try {
      const r = await searchKbPinned(sb, q, { k: 8, rows: kbRows });
      hits = [
        ...r.pinned.map((s) => ({ id: s.row.id, title: s.row.title, priority: (s.priority ?? null) as number | null, pinned: true })),
        ...r.hits.map((s) => ({ id: s.row.id, title: s.row.title, priority: (s.priority ?? null) as number | null })),
      ];
    } catch (e) { run.error = `引けなかった（#${x.row.id}: ${e instanceof Error ? e.message.slice(0, 60) : String(e).slice(0, 60)}）`; continue; }
    const note = rulesNote(hits, stamp);
    if (!note) { run.empty++; continue; }
    const { error: ue } = await sb.from("work_items").update({ next_step: `${x.row.next_step ?? ""}\n${note}`.replace(/^\n/, "") } as never)
      .eq("id", x.row.id).not("stage", "in", "(on,done,dropped)");
    if (!ue) run.marked.push(x.row.id);
  }
  return run;
}

/** 流れの点検（pillar_head_rules）の材料: 柱の「今」の行のうち印が無い・古い物（台帳を読むだけ・RAG はしない）。読めなければ null */
export async function headRulesFacts(sb: SupabaseClient, nowMs: number): Promise<{ heads: number; missing: Array<{ pillar: number; id: number }> } | null> {
  const h = await loadHeads(sb);
  if ("error" in h) return null;
  return { heads: h.heads.filter((x) => x.rank === 0).length, missing: headsWithoutRules(h.heads, nowMs) };
}

export function rulesLine(r: RulesRun): string {
  if (r.error && !r.marked.length) return `- 作業の前に読む決まり（#1881 ③）: 動かなかった（${r.error}）`;
  return `- 作業の前に読む決まり（#1881 ③・柱の今と次 ${r.heads}行）: 付けた ${r.marked.length}${r.marked.length ? `（#${r.marked.slice(0, 9).join("・#")}${r.marked.length > 9 ? "…" : ""}）` : ""}・7日以内に付けてある ${r.fresh}・P0/P1 が引けなかった ${r.empty}${r.dry ? "（試し・書いていない）" : ""}${r.error ? `｜${r.error}` : ""}`;
}
