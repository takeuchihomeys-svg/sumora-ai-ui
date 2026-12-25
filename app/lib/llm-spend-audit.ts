// app/lib/llm-spend-audit.ts — LLM の使った額の週の見張り（llm_usage_logs を読むだけ・LLM なし・$0）
//
// 2026-10-15 竹内さん（小さな直し 10/15）: 週1の見張り（/api/cron/reading-audit-weekly）に、直近7日の1日ごとの LLM の使用額
//   （模型ごと: Claude・DeepSeek・Jev）と前の週との差を足す。急に増えた時に印（alerts）を出す。
//   費用の計算は app/lib/llm-price.ts（Claude は公式の単価・DeepSeek は混雑時間の2倍込み）に合わせる＝scripts/audit-llm-unnamed.ts と同じ数え方。
//   env（production／local:*）を問わず全部数える（手元の試しも同じ口座の費用）。内訳に本番と手元を分けて出す。
//   線（実データ 9/24〜10/14 の揺れを見て決めた・memory/dept_line_reply.md 10/15）:
//     週の合計が前の週の LLM_SPEND_ALERT_RATIO 倍（既定 1.5）を超え、かつ差が LLM_SPEND_ALERT_MIN_USD（既定 $10）以上
//     1日の額が前の週の1日平均の LLM_SPEND_DAY_RATIO 倍（既定 3）を超え、かつ $LLM_SPEND_ALERT_MIN_USD 以上
//   LLM_SPEND_AUDIT=off で見張りから外す（戻す時は消すだけ）
import { claudeUsageUsd, claudePriceOf, altUsageUsd, altPriceOf } from "@/app/lib/llm-price";
import { weeklyFromSnapshots, sumProv, type DaySpend, type SnapRow } from "@/app/lib/spend-daily";

export type SpendRow = {
  id?: number; created_at: string; model: string | null; env?: string | null;
  input_uncached?: number | null; cache_read?: number | null; cache_write?: number | null;
  cache_write_5m?: number | null; cache_write_1h?: number | null; output_tokens?: number | null;
};
export type Family = "claude" | "deepseek" | "jev" | "other";
export type FamilyUsd = Record<Family, number>;
export type LlmSpendReport = {
  days: number; since: string; prevSince: string;
  /** 直近の日ごと（JST・古い順） */
  daily: Array<{ day: string; calls: number; usd: number } & FamilyUsd>;
  week: { usd: number; calls: number; byFamily: FamilyUsd; byEnv: { production: number; local: number } };
  prevWeek: { usd: number; calls: number; byFamily: FamilyUsd; byEnv: { production: number; local: number } };
  diff: { usd: number; ratio: number | null; byFamily: FamilyUsd };
  /** 単価の無いモデル（0 で数えた・回数） */
  unpriced: Record<string, number>;
  alerts: string[];
  /** 2026-12-24 作業員W2（#1625）: 数えた元。budget:month_sums＝毎時の控えの日の差（回数・単価の無い模型は控えに無い＝calls 0・unpriced 空・
   *  byEnv は production＝本番（route が script: でない・手元の道具を含む）／local＝試験（route が script:）で読み替え・jev は 0） */
  source?: "llm_usage_logs" | "budget:month_sums";
};

const zero = (): FamilyUsd => ({ claude: 0, deepseek: 0, jev: 0, other: 0 });
export const familyOf = (model: string | null | undefined): Family => {
  const m = String(model ?? "");
  if (/claude/.test(m)) return "claude";
  if (/deepseek/.test(m)) return "deepseek";
  if (/^jev:|jev-/.test(m)) return "jev";
  return "other";
};
/** 1行 → $（Claude は llm-price の公式単価・DeepSeek は混雑時間の2倍込み・知らない模型は 0） */
export function rowUsd(r: SpendRow): number {
  return claudePriceOf(r.model) ? claudeUsageUsd(r) : altUsageUsd(r);
}
export const jstDay = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString().slice(0, 10);
const r2 = (v: number) => Math.round(v * 100) / 100;
const envNum = (k: string, d: number) => { const v = Number(process.env[k]); return Number.isFinite(v) && v > 0 ? v : d; };

/** 純関数: 直近 days 日と、その前の days 日を比べる（rows は 2×days 日分） */
export function summarizeLlmSpend(rows: SpendRow[], opts: { days?: number; now?: number } = {}): LlmSpendReport {
  const days = opts.days ?? 7;
  const now = opts.now ?? Date.now();
  const sinceMs = now - days * 86400_000, prevMs = now - 2 * days * 86400_000;
  const mk = () => ({ usd: 0, calls: 0, byFamily: zero(), byEnv: { production: 0, local: 0 } });
  const week = mk(), prevWeek = mk();
  const dayMap = new Map<string, { calls: number; usd: number } & FamilyUsd>();
  const unpriced: Record<string, number> = {};
  for (const r of rows) {
    const t = new Date(r.created_at).getTime();
    if (!Number.isFinite(t) || t < prevMs || t > now) continue;
    const fam = familyOf(r.model);
    const priced = !!(claudePriceOf(r.model) || altPriceOf(r.model));
    if (!priced) unpriced[String(r.model)] = (unpriced[String(r.model)] ?? 0) + 1;
    const usd = priced ? rowUsd(r) : 0;
    const b = t >= sinceMs ? week : prevWeek;
    b.usd += usd; b.calls++; b.byFamily[fam] += usd;
    b.byEnv[r.env === "production" ? "production" : "local"] += usd;
    if (t >= sinceMs) {
      const d = jstDay(r.created_at);
      const x = dayMap.get(d) ?? { calls: 0, usd: 0, ...zero() };
      x.calls++; x.usd += usd; x[fam] += usd; dayMap.set(d, x);
    }
  }
  const round = (b: ReturnType<typeof mk>) => ({ usd: r2(b.usd), calls: b.calls, byFamily: { claude: r2(b.byFamily.claude), deepseek: r2(b.byFamily.deepseek), jev: r2(b.byFamily.jev), other: r2(b.byFamily.other) }, byEnv: { production: r2(b.byEnv.production), local: r2(b.byEnv.local) } });
  const W = round(week), P = round(prevWeek);
  const daily = [...dayMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, x]) => ({ day, calls: x.calls, usd: r2(x.usd), claude: r2(x.claude), deepseek: r2(x.deepseek), jev: r2(x.jev), other: r2(x.other) }));
  const diff = { usd: r2(W.usd - P.usd), ratio: P.usd > 0 ? Math.round((W.usd / P.usd) * 100) / 100 : null, byFamily: zero() };
  for (const k of Object.keys(diff.byFamily) as Family[]) diff.byFamily[k] = r2(W.byFamily[k] - P.byFamily[k]);

  const alerts = spendAlertsOf(W, P, daily, days, diff.ratio);
  return { days, since: new Date(sinceMs).toISOString(), prevSince: new Date(prevMs).toISOString(), daily, week: W, prevWeek: P, diff, unpriced, alerts, source: "llm_usage_logs" };
}

/** 印（純関数・線は上の決め）: 週の合計・Claude・DeepSeek が前の週の ratio 倍かつ $minUsd 以上増えた／1日が前の週の1日平均の dayRatio 倍かつ $minUsd 以上 */
export function spendAlertsOf(W: { usd: number; byFamily: FamilyUsd }, P: { usd: number; byFamily: FamilyUsd }, daily: ReadonlyArray<{ day: string; usd: number }>, days: number, wRatio: number | null): string[] {
  const alerts: string[] = [];
  const ratio = envNum("LLM_SPEND_ALERT_RATIO", 1.5), minUsd = envNum("LLM_SPEND_ALERT_MIN_USD", 10), dayRatio = envNum("LLM_SPEND_DAY_RATIO", 3);
  if (W.usd - P.usd >= minUsd && (P.usd === 0 || W.usd / P.usd > ratio)) alerts.push(`LLM の使用額が前の週の ${wRatio ?? "∞"}倍（$${P.usd}→$${W.usd}）`);
  for (const k of ["claude", "deepseek"] as const) {
    const a = W.byFamily[k], p = P.byFamily[k];
    if (a - p >= minUsd && (p === 0 || a / p > ratio)) alerts.push(`${k === "claude" ? "Claude" : "DeepSeek"} の使用額が前の週の ${p ? Math.round((a / p) * 100) / 100 : "∞"}倍（$${p}→$${a}）`);
  }
  const prevDayAvg = P.usd / days;
  for (const d of daily) if (d.usd >= minUsd && prevDayAvg > 0 && d.usd > prevDayAvg * dayRatio) alerts.push(`${d.day} の LLM 使用額 $${d.usd}（前の週の1日平均 $${r2(prevDayAvg)} の ${Math.round((d.usd / prevDayAvg) * 10) / 10}倍）`);
  return alerts;
}

/**
 * 2026-12-24 作業員W2（台帳 #1625・統括役 12/24「reading-audit-weekly が3回続けて llmSpend: llm_usage_logs: statement timeout」「費用の合計だけで足りるなら同じ控えの差で」）:
 *   印は額だけで決まる＝毎時の控え（quality_daily の budget:month_sums）の日の差で同じ形を作る（純関数・読む行は 2×days＋数日の数十行）。
 *   会社の分け: claude＝Claude・deepseek＝DeepSeek・other＝OpenAI（控えは gpt-／text-embedding を OpenAI に数える）・jev は控えに無い（0）
 */
export function summarizeSnapshotSpend(w: { week: ReadonlyArray<DaySpend>; prev: ReadonlyArray<DaySpend> }, opts: { days: number }): LlmSpendReport {
  const fam = (d: DaySpend): FamilyUsd => ({ claude: d.total.claude, deepseek: d.total.deepseek, jev: 0, other: d.total.openai });
  const sum = (xs: ReadonlyArray<DaySpend>) => {
    const byFamily = zero(); let usd = 0, production = 0, local = 0;
    for (const d of xs) { const f = fam(d); for (const k of Object.keys(byFamily) as Family[]) byFamily[k] += f[k]; usd += sumProv(d.total); production += sumProv(d.prod); local += sumProv(d.exam); }
    return { usd: r2(usd), calls: 0, byFamily: { claude: r2(byFamily.claude), deepseek: r2(byFamily.deepseek), jev: 0, other: r2(byFamily.other) }, byEnv: { production: r2(production), local: r2(local) } };
  };
  const W = sum(w.week), P = sum(w.prev);
  const daily = w.week.map((d) => ({ day: d.day, calls: 0, usd: sumProv(d.total), ...fam(d) }));
  const diff = { usd: r2(W.usd - P.usd), ratio: P.usd > 0 ? Math.round((W.usd / P.usd) * 100) / 100 : null, byFamily: zero() };
  for (const k of Object.keys(diff.byFamily) as Family[]) diff.byFamily[k] = r2(W.byFamily[k] - P.byFamily[k]);
  const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : "");
  return { days: opts.days, since: iso(w.week[0]?.fromMs), prevSince: iso(w.prev[0]?.fromMs), daily, week: W, prevWeek: P, diff, unpriced: {}, alerts: spendAlertsOf(W, P, daily, opts.days, diff.ratio), source: "budget:month_sums" };
}

/** サーバー: llm_usage_logs の 2×days 日分を id の順にページで読む（必要な列だけ） */
export async function fetchLlmSpend(opts: { days?: number; now?: number } = {}): Promise<LlmSpendReport> {
  const { supabase } = await import("@/app/lib/supabase-server");
  const days = opts.days ?? 7;
  const now = opts.now ?? Date.now();
  // 2026-12-24 作業員W2（#1625）: 先に毎時の控えの日の差（数十行）。控えが続いていない時だけ下の llm_usage_logs の読み（2×days 日・数十万行）。戻す LLM_SPEND_AUDIT_SOURCE=raw
  if ((process.env.LLM_SPEND_AUDIT_SOURCE ?? "").trim().toLowerCase() !== "raw") {
    try {
      const { BUDGET_SNAPSHOT_METRIC } = await import("@/app/lib/llm-budget-route-server");
      const fromDay = jstDay(new Date(now - (2 * days + 3) * 86400_000).toISOString());
      const { data, error } = await supabase.from("quality_daily").select("day, detail").eq("scope", "all").eq("metric", BUDGET_SNAPSHOT_METRIC).gte("day", fromDay).order("day", { ascending: true }).limit(80);
      const w = error ? null : weeklyFromSnapshots((data ?? []) as SnapRow[], { days, nowMs: now });
      if (w) return summarizeSnapshotSpend(w, { days });
    } catch { /* 控えが読めなければ今まで通り llm_usage_logs */ }
  }
  const prevIso = new Date(now - 2 * days * 86400_000).toISOString();
  const rows: SpendRow[] = [];
  // 2026-12-23 統括役: 最初のページを「created_at >= 〜 を id の順に」で読むと、Postgres が主キーの順に表の頭（30万行・334MB）から
  //   読み進めて created_at で捨て続け、statement timeout で落ちていた（週の読みの点検 reading-audit-weekly が 12/07・14・21 と3回続けて落ちた・
  //   改善の流れの点検の20行目が見つけた）。先に created_at の索引で窓の最初の id を1つ引き、その手前から id の順に読む（id は書いた順）
  const first = await supabase.from("llm_usage_logs").select("id").gte("created_at", prevIso).order("created_at", { ascending: true }).limit(1);
  if (first.error) throw new Error(`llm_usage_logs: ${first.error.message}`);
  const firstId = Number(((first.data ?? []) as Array<{ id: number | string }>)[0]?.id ?? NaN);
  if (!Number.isFinite(firstId)) return summarizeLlmSpend(rows, { days, now }); // 窓に行が無い
  let lastId = firstId - 1;
  for (let p = 0; p < 400; p++) {
    const q = supabase.from("llm_usage_logs")
      .select("id, created_at, model, env, input_uncached, cache_read, cache_write, cache_write_5m, cache_write_1h, output_tokens")
      .order("id", { ascending: true }).limit(1000).gt("id", lastId);
    const { data, error } = await q;
    if (error) throw new Error(`llm_usage_logs: ${error.message}`);
    const d = (data ?? []) as unknown as SpendRow[];
    // id の順＝書いた順（BIGSERIAL）。最初のページだけ日付で始め、以降は id で続ける（途中の古い行は summarize で落とす）
    rows.push(...d);
    if (d.length < 1000) break;
    lastId = Number(d[d.length - 1].id);
  }
  return summarizeLlmSpend(rows, { days, now });
}
