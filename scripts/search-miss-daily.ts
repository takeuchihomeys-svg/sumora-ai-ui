// scripts/search-miss-daily.ts — 物件検索の外れ（0件・条件違い・こだわりの地図との食い違い）を1日分数え、一番弱い所を出す
// （作業員L2・2026-12-09・統括役の頼み・台帳 #474 の最初の一歩・LLM なし・数え方は app/lib/search-miss-daily.ts）
//
// 読む物: その日（JST）の search_audits（run_id・site・status・error_kind・property_customer_id・checks・intended・result・steps）と、
//         その回のお客様の condition_tiers（地図 pref_map を readPrefMap で読む）。1日分＝数十回なので軽い読み。
// 既定は記録だけ（画面に出す＋<exam-cache>/search-miss-daily/<日>.json・お客様の名前は持たない・run は頭8字）。
// quality_daily に書くのは --write かつ SEARCH_MISS_DAILY=on の時だけ（既定 off・metric は pro_search_miss:<型>:<site>・pro_search_miss_weakest:<site>・scope=all。頭を search_ にしないのは、毎朝の1枚が search_% を統括Pro の1行として読むため）。
// 重なり: 0件は作業員D の scripts/search-morning-counts.ts（morning_search:*・result の件数だけ）も数える。ここは札・手順の印も読み、条件違いと地図との食い違いと並べて「一番弱い所」を1つ出すのが役目。
// 使い方: npx tsx --env-file=.env.local scripts/search-miss-daily.ts [--date=2026-12-08]（既定は JST の昨日）[--line] [--write]
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildMissDaily, missDailyLine, missDailyRows, type MissRun } from "../app/lib/search-miss-daily";
import { examCacheRoot } from "./lib/llm-cassette";

const argv = process.argv.slice(2);
const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const DATE = /^\d{4}-\d{2}-\d{2}$/.test(arg("date")) ? arg("date") : jstDay(Date.now() - 86400e3);
const WRITE = argv.includes("--write") && (process.env.SEARCH_MISS_DAILY ?? "").trim().toLowerCase() === "on";

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const from = new Date(`${DATE}T00:00:00+09:00`).toISOString();
  const to = new Date(Date.parse(from) + 86400e3).toISOString();
  const runs: MissRun[] = [];
  for (let i = 0; i < 5000; i += 500) {
    const { data, error } = await sb.from("search_audits")
      .select("run_id, created_at, site, status, error_kind, property_customer_id, checks, intended, result, steps")
      .gte("created_at", from).lt("created_at", to).order("created_at").range(i, i + 499);
    if (error) throw new Error(`search_audits: ${error.message}`);
    runs.push(...((data ?? []) as MissRun[]));
    if (!data || data.length < 500) break;
  }
  const ids = [...new Set(runs.map((r) => r.property_customer_id).filter((x): x is string => !!x))];
  const customers = new Map<string, { condition_tiers?: unknown }>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb.from("property_customers").select("id, condition_tiers").in("id", ids.slice(i, i + 200));
    if (error) throw new Error(`property_customers: ${error.message}`);
    for (const c of (data ?? []) as Array<{ id: string; condition_tiers: unknown }>) customers.set(c.id, c);
  }
  const days = buildMissDaily(runs, customers);
  console.log(`物件検索の外れ ${DATE}（JST）: 検索 ${runs.length}回・お客様 ${ids.length}人`);
  for (const d of days) console.log(missDailyLine(d));
  if (!argv.includes("--line")) {
    for (const d of days) {
      if (!d.cells.length) continue;
      console.log(`■ ${d.site} の外れ（型×項目・多い順）`);
      for (const c of d.cells.slice(0, 10)) console.log(`  ${c.kind}・${c.item}: ${c.n}回（例 ${c.runs.join(",")}）`);
      const nj = Object.entries(d.not_judged).map(([k, v]) => `${k} ${v}`).join("・");
      if (nj) console.log(`  数えなかった回: ${nj}`);
    }
  }
  const dir = join(examCacheRoot(), "search-miss-daily");
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `${DATE}.json`);
  writeFileSync(out, JSON.stringify({ date: DATE, at: new Date().toISOString(), runs: runs.length, days }, null, 1));
  console.log(`控え: ${out}`);
  if (WRITE) {
    const payload = days.flatMap((d) => missDailyRows(d)).map((r) => ({ day: DATE, metric: r.metric, scope: "all", value: r.value, n: r.n, source: "scripts/search-miss-daily", detail: r.detail }));
    const { error } = await sb.from("quality_daily").upsert(payload, { onConflict: "day,metric,scope" });
    if (error) throw new Error(`quality_daily: ${error.message}`);
    console.log(`quality_daily に ${payload.length}行を書いた`);
  } else if (argv.includes("--write")) {
    console.log("--write は SEARCH_MISS_DAILY=on の時だけ書く（既定 off・書いていない）");
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
