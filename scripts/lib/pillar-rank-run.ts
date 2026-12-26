// scripts/lib/pillar-rank-run.ts — 柱の列の自動の帯（pillar_order 100 から）を並べ直す（台帳 #1837 ④・#1881 ①・KB 4b0a6d3c・931ffc7f）
//   決まりは scripts/lib/pillar-rank.ts（純関数・試験あり）。ここは読む→書くだけ。書くのは自動の帯の開いた行の pillar_order だけ（題・段・next_step は触らない）。
//   読む物: 台帳（id・題・段・親・並び・kb_ids など）と、設計知見の現行の P0/P1（id・段・題の3列だけ・決めの重さの点に使う）。LLM なし・埋め込みなし。
//   呼ぶ所: scripts/check-improve-flow.ts --ledger（3時間ごと・柱の自動の入口の後）・scripts/self-improve.ts --write（朝）・手は scripts/pillar-intake.ts --rank [--dry]。
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { promoteCandidates, rankAutoZone, rankCtxOf, rankFactsOf, type RankCtx, type RankFacts, type RankRow } from "./pillar-rank";

export type RankRun = { moved: number; candidates: Array<{ id: number; pillar: number; score: number; title: string; decision?: boolean; over?: number | null }>; error?: string; note?: string; dry?: boolean };

type KbRow = { id: string; priority: number | null; title: string | null };

/** 台帳の全部の行と、決めの重さの材料（設計知見を読めない時は ctx なし＝決めの点を足さずに並べる） */
export async function loadRankInputs(sb: SupabaseClient): Promise<{ rows: RankRow[]; ctx?: RankCtx; kbError?: string } | { error: string }> {
  const { data, error } = await fetchAllRowsResult<RankRow>((a, b) => sb.from("work_items").select("id,title,origin,stage,parent_id,pillar_order,created_at,next_step,kb_ids").order("id").range(a, b), { label: "pillar-rank" });
  if (error || !data) return { error: `台帳を読めなかった（${error?.message ?? "?"}）` };
  const { data: kb, error: ke } = await fetchAllRowsResult<KbRow>((a, b) => sb.from("system_design_thinking").select("id,priority,title").eq("is_current", true).lte("priority", 1).order("id").range(a, b), { label: "pillar-rank（設計知見 P0/P1）" });
  if (ke || !kb) return { rows: data, kbError: `設計知見を読めなかった（${ke?.message ?? "?"}）・決めの点なしで並べた` };
  return { rows: data, ctx: rankCtxOf(data, kb) };
}

export async function rankPillars(sb: SupabaseClient, opts: { dry?: boolean } = {}): Promise<RankRun> {
  const inp = await loadRankInputs(sb);
  if ("error" in inp) return { moved: 0, candidates: [], error: inp.error };
  const now = Date.now();
  const moves = rankAutoZone(inp.rows, now, inp.ctx);
  const candidates = promoteCandidates(inp.rows, now, { ctx: inp.ctx });
  if (opts.dry) return { moved: moves.length, candidates, dry: true, note: inp.kbError };
  let moved = 0;
  for (const m of moves) {
    // 読んだ時のまま（自動の帯・開いた行）の物だけ動かす
    let q = sb.from("work_items").update({ pillar_order: m.to } as never).eq("id", m.id).eq("parent_id", m.pillar).not("stage", "in", "(on,done,dropped)");
    q = m.from == null ? q.is("pillar_order", null) : q.eq("pillar_order", m.from);
    const { error: ue } = await q;
    if (!ue) moved++;
  }
  return { moved, candidates, note: inp.kbError };
}

/** 流れの点検（pillar_next_ranked）の材料。読めなければ null */
export async function rankFacts(sb: SupabaseClient, nowMs: number): Promise<RankFacts | null> {
  const inp = await loadRankInputs(sb);
  if ("error" in inp || !inp.ctx) return null;
  return rankFactsOf(inp.rows, nowMs, inp.ctx);
}

export function rankLine(r: RankRun): string {
  if (r.error) return `- 柱の列の並べ: 動かなかった（${r.error}）`;
  const top = r.candidates.slice(0, 3).map((c) => `#${c.id}（柱 #${c.pillar}・点 ${c.score}${c.decision ? "・決め" : ""}）`).join("・");
  const dec = r.candidates.filter((c) => c.decision).length;
  return `- 柱の列の並べ（第2の竹内の仕事の重み＋決めの重さ）: 自動の帯で並びを変えた ${r.moved}本${r.dry ? "（試し・書いていない）" : ""}・前に出す候補 ${r.candidates.length}本（うち竹内さんの決めにつながる ${dec}本）${top ? `（${top}）` : ""}${r.note ? `｜${r.note}` : ""}`;
}
