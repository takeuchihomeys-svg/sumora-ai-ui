// app/lib/provider-shadow-server.ts — 影の比べの費用の控え（5分）と、答えの記録（provider_shadow_logs）。説明は provider-shadow.ts
import type { ShadowBudget } from "./provider-shadow";

let cache: { at: number; b: ShadowBudget } | null = null;
let localAdd = 0; // 控えの後に投げた分（5分の間の見込み）
const CACHE_MS = 5 * 60_000;

/** 今日（JST）の影の費用と今月の OpenAI の費用（llm_usage_logs・5分の控え）。読めなければ null＝投げない */
export async function shadowBudgetNow(): Promise<ShadowBudget | null> {
  if (cache && Date.now() - cache.at < CACHE_MS) return { todayUsd: cache.b.todayUsd + localAdd, monthOpenaiUsd: cache.b.monthOpenaiUsd + localAdd };
  try {
    const [{ supabase }, { altPriceOf }] = await Promise.all([import("./supabase-server"), import("./llm-price")]);
    const now = new Date(); const jst = new Date(now.getTime() + 9 * 3600e3);
    const dayStart = new Date(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate()) - 9 * 3600e3).toISOString();
    const monthStart = new Date(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), 1) - 9 * 3600e3).toISOString();
    const usd = (r: { model: string | null; input_uncached: number | null; cache_read: number | null; output_tokens: number | null }) => {
      const p = altPriceOf(r.model); if (!p) return 0;
      return ((r.input_uncached ?? 0) * p.in + (r.cache_read ?? 0) * p.read + (r.output_tokens ?? 0) * p.out) / 1e6;
    };
    const { readRowsUpTo } = await import("./read-all-rows");
    const sel = "model, input_uncached, cache_read, output_tokens, action, created_at";
    const month = await readRowsUpTo<{ model: string | null; input_uncached: number | null; cache_read: number | null; output_tokens: number | null; action: string | null; created_at: string }>(
      (f, t) => supabase.from("llm_usage_logs").select(sel).like("model", "gpt-%").gte("created_at", monthStart).order("id").range(f, t), 50_000);
    if (month.error) return null;
    const rows = month.data;
    const monthOpenaiUsd = rows.reduce((a, r) => a + usd(r), 0);
    const todayUsd = rows.filter((r) => r.created_at >= dayStart && /:shadow$/.test(r.action ?? "")).reduce((a, r) => a + usd(r), 0);
    cache = { at: Date.now(), b: { todayUsd, monthOpenaiUsd } }; localAdd = 0;
    return cache.b;
  } catch { return null; }
}
/** 投げた分の見込みを控えに足す（次の5分の読みまで） */
export function noteShadowSpend(usd: number): void { localAdd += Math.max(0, usd); }

/** 影の答えを記録する（本文はブレインの JSON・下書きの文・8000字まで）。失敗しても本番は止めない */
export async function recordShadow(row: { conversation_id: string | null; action: string; model: string; output: string; usd: number; ms: number; ok: boolean; error: string | null }): Promise<void> {
  try {
    const { supabase } = await import("./supabase-server");
    await supabase.from("provider_shadow_logs").insert({ ...row, output: row.output.slice(0, 8000) });
  } catch { /* 記録だけ */ }
}
