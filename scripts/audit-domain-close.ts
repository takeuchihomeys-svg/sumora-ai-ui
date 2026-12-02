// scripts/audit-domain-close.ts — 分野ごとの「⑤閉じる」を数える（作業員L・2026-11-30・読むだけ・LLM なし・晩の仕事）
//   読む物（夜だけ）: work_item_events（前の30日の to_stage=on）・work_items の area・quality_daily の分野の物差し（前の45日・物差しごとの scope・n の少ない晩は数えない）。
//   書く物: <exam-cache>/domain-close.json（朝の1枚の1行・gap-intake が読む「直っていない」の穴）
//   実行: npx tsx --env-file=.env.local scripts/audit-domain-close.ts [--write]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { DOMAIN_CLOSE_METRICS, DOMAIN_CLOSE_EXTRA, DOMAIN_CLOSE_METRICS_NEW, domainMetricGaps, domainCloseOf, domainCloseGaps, domainCloseMorningLine, type OnEvent } from "./lib/domain-close";

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const since30 = new Date(Date.now() - 30 * 86_400_000).toISOString(), since45 = new Date(Date.now() - 45 * 86_400_000).toISOString().slice(0, 10);
  const { data: ev } = await sb.from("work_item_events").select("item_id, at, to_stage").eq("to_stage", "on").gte("at", since30).limit(2000);
  const evs = (ev ?? []) as Array<{ item_id: number; at: string }>;
  const ids = [...new Set(evs.map((e) => e.item_id))];
  const items = new Map<number, { area: string | null; switch_name: string | null }>();
  for (let k = 0; k < ids.length; k += 200) {
    const { data } = await sb.from("work_items").select("id, area, switch_name").in("id", ids.slice(k, k + 200));
    for (const r of (data ?? []) as Array<{ id: number; area: string | null; switch_name: string | null }>) items.set(r.id, r);
  }
  const events: OnEvent[] = evs.map((e) => ({ itemId: e.item_id, at: e.at, area: items.get(e.item_id)?.area ?? null, switchName: items.get(e.item_id)?.switch_name ?? null }));
  // 2026-12-01: 分野ごとに複数の物差し（DOMAIN_CLOSE_EXTRA）と、差で見る相手（minus・同じ scope）も読む
  const allM = [...Object.values(DOMAIN_CLOSE_METRICS), ...Object.values(DOMAIN_CLOSE_EXTRA).flat(), ...Object.values(DOMAIN_CLOSE_METRICS_NEW)];
  const metrics = [...new Set(allM.flatMap((m) => [m.metric, ...(m.minus ? [m.minus] : [])]))];
  const { data: q } = await sb.from("quality_daily").select("day, metric, scope, value, n").in("metric", metrics).gte("day", since45).limit(10000);
  const scopeOf = new Map(allM.flatMap((m) => [[m.metric, m.scope] as [string, string], ...(m.minus ? [[m.minus, m.scope] as [string, string]] : [])]));
  const series = new Map<string, Array<{ day: string; value: number; n: number | null }>>();
  for (const r of (q ?? []) as Array<{ day: string; metric: string; scope: string; value: number | string; n: number | null }>) { if (r.scope !== scopeOf.get(r.metric)) continue; series.set(r.metric, [...(series.get(r.metric) ?? []), { day: String(r.day).slice(0, 10), value: Number(r.value), n: r.n }]); }
  const rows = domainCloseOf(events, series);
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const line = domainCloseMorningLine(rows);
  console.log(line);
  for (const r of rows.filter((x) => x.verdict !== "wait")) console.log(`  #${r.itemId} ${r.domain}（${r.metric}）: ${r.verdict}・前 ${r.before.join(",")}・後 ${r.after.join(",")}`);
  if (process.argv.includes("--write")) writeFileSync(join(examCacheRoot(), "domain-close.json"), JSON.stringify({ at: new Date().toISOString(), rows, gaps: [...domainCloseGaps(rows, day), ...domainMetricGaps(new Set(series.keys()), day)], morning: line }, null, 1));
  process.exitCode = 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
