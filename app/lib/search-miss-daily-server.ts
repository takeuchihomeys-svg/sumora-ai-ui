// app/lib/search-miss-daily-server.ts — 物件検索の外れの1日分を DB から読んで数え、quality_daily に書く（作業員L2・2026-12-09・台帳 #474・LLM なし）
//
// 数え方は app/lib/search-miss-daily.ts（純関数）。ここは読む・書くだけ。
//   読む: その日（JST）の search_audits（MAX_RUNS 回まで）と、その回のお客様の condition_tiers（地図）。1日分＝数十回の軽い読み。
//   書く: quality_daily の pro_search_miss:<型>:<site>・pro_search_miss_weakest:<site>（scope=all）。
//   呼ぶ所: /api/cron/search-audit-daily（毎日 JST 19:40・前の日の分・SEARCH_MISS_DAILY が on の時だけ・時間の上限つき・失敗しても cron の他の仕事は止めない）
//           scripts/search-miss-daily.ts（手で・既定は書かない）
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildMissDaily, missDailyRows, type MissDaily, type MissRun } from "./search-miss-daily";
import { thinDayRowsFor, withoutThinDay, THIN_DAY_FAMILIES } from "./quality-thin-day"; // 2027-01-02 作業員W2（#2255 の次）: 検索0回の日は <族>:_thin の1行・読む時は外す

export const SEARCH_MISS_DAILY = "SEARCH_MISS_DAILY";
/** 1日に読む検索の回の上限（本番は1日 20〜60回） */
export const MAX_RUNS = 1000;

const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
/** JST の前の日 */
export const jstYesterday = (now = Date.now()) => jstDay(now - 86400e3);

export async function loadMissDay(sb: SupabaseClient, day: string): Promise<{ runs: Array<MissRun & { id?: number | string | null }>; customers: Map<string, { condition_tiers?: unknown }> }> {
  const from = new Date(`${day}T00:00:00+09:00`).toISOString();
  const to = new Date(Date.parse(from) + 86400e3).toISOString();
  const runs: Array<MissRun & { id?: number | string | null }> = [];
  for (let i = 0; i < MAX_RUNS; i += 250) {
    const { data, error } = await sb.from("search_audits")
      .select("id, run_id, created_at, site, status, error_kind, property_customer_id, checks, intended, result, steps")
      .gte("created_at", from).lt("created_at", to).order("created_at").range(i, Math.min(i + 249, MAX_RUNS - 1));
    if (error) throw new Error(`search_audits: ${error.message}`);
    runs.push(...((data ?? []) as Array<MissRun & { id?: number | string | null }>));
    if (!data || data.length < 250) break;
  }
  const ids = [...new Set(runs.map((r) => r.property_customer_id).filter((x): x is string => !!x))];
  const customers = new Map<string, { condition_tiers?: unknown }>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb.from("property_customers").select("id, condition_tiers").in("id", ids.slice(i, i + 200));
    if (error) throw new Error(`property_customers: ${error.message}`);
    for (const c of (data ?? []) as Array<{ id: string; condition_tiers: unknown }>) customers.set(c.id, c);
  }
  return { runs, customers };
}

export async function writeMissDaily(sb: SupabaseClient, day: string, days: ReadonlyArray<MissDaily>, source: string): Promise<number> {
  const real = days.flatMap((d) => missDailyRows(d)).map((r) => ({ day, metric: r.metric, scope: "all", value: r.value, n: r.n, source, detail: r.detail }));
  // 2027-01-02 作業員W2（#2255 の次）: 前の日の検索が0回（days が空）の日は1行も書かず、流れの点検が止まった書き手と見分けられなかった（条件つきの表に手で足していた）。
  //   書く行の無い族に <族>:_thin の1行（value は null・n＝検索の回・app/lib/quality-thin-day.ts）。本物の行の形は前のまま
  const thin = thinDayRowsFor({ families: ["pro_search_miss", "pro_search_miss_weakest"], rows: real, day, source, inputN: days.find((d) => d.site === "all")?.runs ?? 0, min: 1, why: THIN_DAY_FAMILIES.pro_search_miss.why });
  const payload = [...real, ...thin];
  if (!payload.length) return 0;
  const { error } = await sb.from("quality_daily").upsert(payload, { onConflict: "day,metric,scope" });
  if (error) throw new Error(`quality_daily: ${error.message}`);
  return payload.length;
}

export type MissDailyCronResult = { ok: boolean; day: string; runs?: number; rows?: number; weakest?: Record<string, string | null>; error?: string };

/** cron から: 前の日を数えて書く。上限の時間を過ぎたら諦める（例外は投げない＝cron の他の仕事を止めない） */
export async function runMissDailyForCron(sb: SupabaseClient, opts: { now?: number; timeoutMs?: number; day?: string } = {}): Promise<MissDailyCronResult> {
  const day = opts.day ?? jstYesterday(opts.now);
  const timeoutMs = opts.timeoutMs ?? 20_000;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const work = (async (): Promise<MissDailyCronResult> => {
    const { runs, customers } = await loadMissDay(sb, day);
    const days = buildMissDaily(runs, customers);
    const rows = await writeMissDaily(sb, day, days, "cron/search-audit-daily");
    const weakest: Record<string, string | null> = {};
    for (const d of days) weakest[d.site] = d.cells[0] ? `${d.cells[0].kind}:${d.cells[0].item} ${d.cells[0].n}/${d.judged}` : null;
    return { ok: true, day, runs: runs.length, rows, weakest };
  })();
  const timeout = new Promise<MissDailyCronResult>((resolve) => { timer = setTimeout(() => resolve({ ok: false, day, error: `時間切れ（${timeoutMs}ms）` }), timeoutMs); });
  try {
    return await Promise.race([work.catch((e): MissDailyCronResult => ({ ok: false, day, error: String((e as Error)?.message ?? e).slice(0, 200) })), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ─── 統括Pro の材料（#474 案3）─────────────────────────
export const PRO_SEARCH_MISS_CAUSE = "PRO_SEARCH_MISS_CAUSE";

type EvLike = { label?: string; value?: string; guessed?: boolean };
type AdvLike = { meeting?: unknown };
const evOf = (adv: AdvLike): EvLike[] => ((adv.meeting as { evidence?: EvLike[] } | null | undefined)?.evidence ?? []);

/**
 * PRO_SEARCH_MISS_CAUSE（段の表・既定 off）が on の時だけ、quality_daily の最新の一番弱い外れを統括Pro の根拠の先頭に1行足す。
 *   読みは quality_daily の数行だけ（3秒の上限）。off・行が無い・読めない時は adv をそのまま返す（例外は投げない）。
 *   同じ行が既にあれば足さない。原子にするのは pro-cause-relearn（causeRelearnFromEvidence が行を読み直す）
 */
export async function withSearchMissEvidence<T extends AdvLike>(adv: T, opts: { on?: boolean; load?: () => Promise<Array<{ day: string; metric: string; value: number | null; n: number | null; detail: unknown }>>; timeoutMs?: number } = {}): Promise<T> {
  try {
    const { MISS_EVIDENCE_LABEL, missEvidenceRow, weakestFromQdRows } = await import("./search-miss-daily");
    if (evOf(adv).some((e) => e.label === MISS_EVIDENCE_LABEL)) return adv;
    let on = opts.on;
    if (on == null) {
      const ss = await import("./switch-stage");
      on = ss.runWithSwitchStage(await ss.loadSwitchStageCtx(null), () => ss.stagedOn("PRO_SEARCH_MISS_CAUSE"));
    }
    if (!on) return adv;
    const load = opts.load ?? (async () => {
      const { supabase } = await import("./supabase-server");
      const since = jstDay(Date.now() - 3 * 86400e3);
      const { data, error } = await supabase.from("quality_daily").select("day, metric, value, n, detail").like("metric", "pro_search_miss_weakest:%").eq("scope", "all").gte("day", since).limit(30);
      if (error) throw new Error(error.message);
      return withoutThinDay((data ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null; detail: unknown }>).rows; // 材料の足りない日の行（_thin）は外す（#2255 の次）
    });
    let timer: ReturnType<typeof setTimeout> | null = null;
    const rows = await Promise.race([load(), new Promise<null>((r) => { timer = setTimeout(() => r(null), opts.timeoutMs ?? 3000); })]).finally(() => { if (timer) clearTimeout(timer); });
    const w = rows ? weakestFromQdRows(rows) : null;
    if (!w) return adv;
    const meeting = { ...((adv.meeting as Record<string, unknown> | null | undefined) ?? {}), evidence: [missEvidenceRow(w), ...evOf(adv)] };
    return { ...adv, meeting } as T;
  } catch {
    return adv;
  }
}
