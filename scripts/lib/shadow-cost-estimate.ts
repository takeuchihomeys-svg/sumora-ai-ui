// scripts/lib/shadow-cost-estimate.ts — 影（PROVIDER_SHADOW・OpenAI の裏の比べ）の費用の見積もり（記録の無い回を同じ要求の Claude の行のトークンから・幅つき）
// 2026-12-25 W1（台帳 #1677 ②・統括役 12/24 夜「過去の影の費用を、同じ要求の Claude の行のトークンから見積もる1行（幅つき）を、毎朝の予算の1行に出す」）
//   12/10〜24 は影 1,028回の費用が1行も残らず（callOpenAICompatible が読み切りの形で onUsage を呼ばない・provider_shadow_logs.usd が全部 0）、
//   区切りの OpenAI の数え（$53.67＝11%）に影が入っていなかった。直した後の回は usd が残る（記録あり）。記録の無い回だけ見積もる
//   組: provider_shadow_logs.req_key＝要求の system のハッシュ＝llm_usage_logs.sys_key_full（Claude の行）。時刻の近い（10分以内）一番近い行
//   幅: 低＝Claude と同じだけキャッシュに当たる・出力は同じ／高＝キャッシュに当たらない・出力は2倍（考える分）。組の無い回は名札ごとの中央値（無ければ全部の中央値）
//   管理画面の額は竹内さんに聞く（ここは記録からの見込みだけ）。読むのは朝の窓（self-improve）だけ。LLM なし・費用 0
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";

export type ShadowLogLite = { created_at: string; action: string | null; req_key: string | null; usd: number | string | null };
export type ClaudeRowLite = { created_at: string; sys_key_full: string | null; input_uncached: number | null; cache_read: number | null; cache_write: number | null; output_tokens: number | null };
export type PriceLite = { in: number; read: number; out: number };
export type ShadowCostEstimate = { recordedN: number; recordedUsd: number; unrecordedN: number; paired: number; lowUsd: number; highUsd: number };
export const SHADOW_PAIR_WINDOW_MS = 10 * 60_000;

const num = (v: unknown) => { const n = Number(v ?? 0); return Number.isFinite(n) && n > 0 ? n : 0; };
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** 1組の幅（純関数）。Claude の行の入力の合計（当たらない＋当たった＋書き込み）を OpenAI の入力と見る */
export function pairRange(c: ClaudeRowLite, p: PriceLite): { low: number; high: number } {
  const total = num(c.input_uncached) + num(c.cache_read) + num(c.cache_write);
  const read = Math.min(total, num(c.cache_read)), out = num(c.output_tokens);
  return { low: ((total - read) * p.in + read * p.read + out * p.out) / 1e6, high: (total * p.in + out * 2 * p.out) / 1e6 };
}

/** 見積もり（純関数）。shadows は区切りの中の影の記録・claude は組になりうる Claude の行 */
export function shadowCostEstimate(shadows: ReadonlyArray<ShadowLogLite>, claude: ReadonlyArray<ClaudeRowLite>, price: PriceLite | null): ShadowCostEstimate {
  const out: ShadowCostEstimate = { recordedN: 0, recordedUsd: 0, unrecordedN: 0, paired: 0, lowUsd: 0, highUsd: 0 };
  const byKey = new Map<string, ClaudeRowLite[]>();
  for (const c of claude) if (c.sys_key_full) { const a = byKey.get(c.sys_key_full) ?? []; a.push(c); byKey.set(c.sys_key_full, a); }
  const pairedBy = new Map<string, Array<{ low: number; high: number }>>();
  const unpaired: string[] = [];
  for (const s of shadows) {
    const usd = num(s.usd);
    if (usd > 0) { out.recordedN++; out.recordedUsd += usd; continue; }
    out.unrecordedN++;
    if (!price) continue;
    const at = Date.parse(s.created_at);
    const cands = (s.req_key ? byKey.get(s.req_key) ?? [] : []).filter((c) => Math.abs(Date.parse(c.created_at) - at) <= SHADOW_PAIR_WINDOW_MS);
    const best = cands.sort((a, b) => Math.abs(Date.parse(a.created_at) - at) - Math.abs(Date.parse(b.created_at) - at))[0];
    if (!best) { unpaired.push(String(s.action ?? "")); continue; }
    const r = pairRange(best, price);
    out.paired++; out.lowUsd += r.low; out.highUsd += r.high;
    const a = pairedBy.get(String(s.action ?? "")) ?? []; a.push(r); pairedBy.set(String(s.action ?? ""), a);
  }
  const all = [...pairedBy.values()].flat();
  for (const act of unpaired) {
    const xs = pairedBy.get(act)?.length ? pairedBy.get(act)! : all;
    out.lowUsd += median(xs.map((x) => x.low)) ?? 0; out.highUsd += median(xs.map((x) => x.high)) ?? 0;
  }
  return out;
}

const $ = (v: number) => `$${v.toFixed(2)}`;
/** 朝の予算の1行（純関数）。openaiUsd＝区切りの OpenAI の記録（影の記録の無い分は入っていない） */
export function shadowCostLine(e: ShadowCostEstimate, o: { openaiUsd: number; allowanceUsd: number }): string {
  if (!e.unrecordedN && !e.recordedN) return "- 影（OpenAI の裏の比べ）の費用: 区切りの中の影の記録なし";
  const pct = (v: number) => (o.allowanceUsd > 0 ? `${Math.round((v / o.allowanceUsd) * 100)}%` : "—");
  const lo = o.openaiUsd + e.lowUsd, hi = o.openaiUsd + e.highUsd;
  return `- 影（OpenAI の裏の比べ）の費用: 記録 ${$(e.recordedUsd)}（${e.recordedN}回）${e.unrecordedN ? `・記録の無い ${e.unrecordedN}回の見積もり ${$(e.lowUsd)}〜${$(e.highUsd)}（同じ要求の Claude の行 ${e.paired}組から・組の無い物は中央値）＝区切りの OpenAI は ${$(lo)}〜${$(hi)}（枠 ${$(o.allowanceUsd)} の ${pct(lo)}〜${pct(hi)}・記録だけなら ${$(o.openaiUsd)}）・管理画面の額は竹内さんに聞く` : "・全部の回に記録あり"}`;
}

/** 区切りの中の影の記録と、組になる Claude の行を読む（朝の窓だけ）。reads＝読みの回数。読めなければ null */
export async function loadShadowCostEstimate(sb: SupabaseClient, sinceIso: string, price: PriceLite | null): Promise<(ShadowCostEstimate & { reads: number }) | null> {
  let reads = 0;
  const { data: sh, error: e1 } = await fetchAllRowsResult<ShadowLogLite>((a, b) => { reads++; return sb.from("provider_shadow_logs").select("created_at, action, req_key, usd").gte("created_at", sinceIso).order("id").range(a, b); }, { label: "shadow-cost provider_shadow_logs", max: 20_000 });
  if (e1 || !sh) return null;
  const keys = [...new Set(sh.filter((s) => !(num(s.usd) > 0) && s.req_key).map((s) => s.req_key as string))];
  const claude: ClaudeRowLite[] = [];
  for (let i = 0; i < keys.length; i += 100) {
    const { data, error } = await fetchAllRowsResult<ClaudeRowLite>((a, b) => { reads++; return sb.from("llm_usage_logs").select("created_at, sys_key_full, input_uncached, cache_read, cache_write, output_tokens").in("sys_key_full", keys.slice(i, i + 100)).ilike("model", "claude%").gte("created_at", sinceIso).order("id").range(a, b); }, { label: "shadow-cost llm_usage_logs", max: 20_000 });
    if (error || !data) return null;
    claude.push(...data);
  }
  return { ...shadowCostEstimate(sh, claude, price), reads };
}
