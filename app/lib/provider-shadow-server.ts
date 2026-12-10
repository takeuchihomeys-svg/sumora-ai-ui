// app/lib/provider-shadow-server.ts — 影の比べの費用の控え（5分）と、答えの記録（provider_shadow_logs）。説明は provider-shadow.ts
import type { ShadowBudget } from "./provider-shadow";

let cache: { at: number; b: ShadowBudget } | null = null;
let localAdd = 0; // 控えの後に投げた分（5分の間の見込み）
const CACHE_MS = 5 * 60_000;

/** 今日（JST）の影の費用と今月の OpenAI の費用（llm_usage_logs・5分の控え）。読めなければ null＝投げない */
export async function shadowBudgetNow(): Promise<ShadowBudget | null> {
  if (cache && Date.now() - cache.at < CACHE_MS) return { ...cache.b, todayUsd: cache.b.todayUsd + localAdd, monthOpenaiUsd: cache.b.monthOpenaiUsd + localAdd };
  try {
    const [{ supabase }, { altPriceOf }] = await Promise.all([import("./supabase-server"), import("./llm-price")]);
    const now = new Date(); const jst = new Date(now.getTime() + 9 * 3600e3);
    const dayStart = new Date(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate()) - 9 * 3600e3).toISOString();
    // 2026-12-10 作業員F: 今月＝OpenAI の区切り（OPENAI_ALLOWANCE_FROM の日・毎月10日）。前は暦の月初で、1/1〜1/9 に区切りの使用を少なく数えた
    const { readBudgetConfig, creditPeriodStartMs } = await import("./llm-budget-route");
    const bcfg = readBudgetConfig(process.env, now.getTime());
    const pStart = creditPeriodStartMs(bcfg.openaiResetDay, now.getTime());
    const monthStart = new Date(pStart).toISOString();
    const periodEndMs = creditPeriodStartMs(bcfg.openaiResetDay, pStart + 35 * 86_400_000);
    const usd = (r: { model: string | null; input_uncached: number | null; cache_read: number | null; output_tokens: number | null }) => {
      const p = altPriceOf(r.model); if (!p) return 0;
      return ((r.input_uncached ?? 0) * p.in + (r.cache_read ?? 0) * p.read + (r.output_tokens ?? 0) * p.out) / 1e6;
    };
    // 2026-11-30 作業員L（統括役の決め）: 今月の OpenAI は rpc 1回（型ごとのトークンの合計・llm_usage_tokens_by_model）・今日の影は provider_shadow_logs の usd の合計（1日 数十行）。
    //   rpc がまだ無い・読めない時は null＝投げない（前の5万行の読みは使わない）
    const { data: mt, error: me } = await supabase.rpc("llm_usage_tokens_by_model", { p_since: monthStart, p_model_like: "gpt-%" });
    if (me) return null;
    const monthOpenaiUsd = ((mt ?? []) as Array<{ model: string | null; input_uncached: number | null; cache_read: number | null; output_tokens: number | null }>).reduce((a, r) => a + usd({ model: r.model, input_uncached: Number(r.input_uncached ?? 0), cache_read: Number(r.cache_read ?? 0), output_tokens: Number(r.output_tokens ?? 0) }), 0);
    const { data: td, error: te } = await supabase.from("provider_shadow_logs").select("usd").gte("created_at", dayStart).limit(5000);
    if (te) return null;
    const todayUsd = ((td ?? []) as Array<{ usd: number | string | null }>).reduce((a, r) => a + Number(r.usd ?? 0), 0);
    cache = { at: Date.now(), b: { todayUsd, monthOpenaiUsd, periodEndMs, allowanceUsd: bcfg.openaiAllowanceUsd, stopShare: bcfg.openaiStopShare } }; localAdd = 0;
    return cache.b;
  } catch { return null; }
}
/** 投げた分の見込みを控えに足す（次の5分の読みまで） */
export function noteShadowSpend(usd: number): void { localAdd += Math.max(0, usd); }

/** 影の答えを記録する（本文はブレインの JSON・下書きの文・8000字まで）。失敗しても本番は止めない */
//   2026-11-30 作業員L（統括役の決め）: 組の鍵＝req_key（要求の system のハッシュ・llm_usage_logs.sys_key_full と同じ）と turn_at（投げた時までの一番新しいお客様の通の時刻）
export async function recordShadow(row: { conversation_id: string | null; action: string; model: string; output: string; usd: number; ms: number; ok: boolean; error: string | null; req_key?: string | null; sentAtMs?: number }): Promise<void> {
  try {
    const { supabase } = await import("./supabase-server");
    let turnAt: string | null = null;
    if (row.conversation_id) {
      const until = new Date(row.sentAtMs ?? Date.now()).toISOString();
      const { data } = await supabase.from("messages").select("created_at").eq("conversation_id", row.conversation_id).eq("sender", "customer").lte("created_at", until).order("created_at", { ascending: false }).limit(1);
      turnAt = ((data ?? [])[0] as { created_at?: string } | undefined)?.created_at ?? null;
    }
    const { sentAtMs: _s, ...rest } = row; void _s;
    await supabase.from("provider_shadow_logs").insert({ ...rest, req_key: row.req_key ?? null, turn_at: turnAt, output: row.output.slice(0, 8000) });
  } catch { /* 記録だけ */ }
}
