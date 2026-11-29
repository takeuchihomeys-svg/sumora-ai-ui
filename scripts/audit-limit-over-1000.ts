// scripts/audit-limit-over-1000.ts — 1,000行の上限で静かに切れうる読みの数を毎晩数える（ファイルだけ・LLM なし・作業員L・統括役の頼み 11/29）
//   数える物: scripts/ と app/ の .ts で、.limit(1000 を超える数) を書いていて、同じ読みに readRowsUpTo・fetchAllRows・.range( が無い所（設計知見「Supabase の読みは1回 1,000行まで」）。
//   --write で quality_daily に code:limit_over_1000:app・:scripts（scope all・detail に上位の場所）。朝の1枚が前の日との増減を出す
// 実行: npx tsx --env-file=.env.local scripts/audit-limit-over-1000.ts [--write]
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { limitOverSites } from "./lib/limit-over-1000";

const argv = process.argv.slice(2);
(async () => {
  const files = execFileSync("git", ["ls-files", "app/*.ts", "app/*.tsx", "scripts/*.ts"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter((f) => f && !/__tests__/.test(f));
  const sites = files.flatMap((f) => { try { return limitOverSites(f, readFileSync(f, "utf8")); } catch { return []; } });
  const app = sites.filter((s) => s.file.startsWith("app/")), scr = sites.filter((s) => s.file.startsWith("scripts/"));
  console.log(`1,000行を超える limit で包みの無い読み: app ${app.length}・scripts ${scr.length}`);
  if (!argv.includes("--write")) return;
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const src = "scripts/audit-limit-over-1000.ts（作業員L）";
  const { error } = await sb.from("quality_daily").upsert([
    { day, scope: "all", metric: "code:limit_over_1000:app", value: app.length, n: files.filter((f) => f.startsWith("app/")).length, source: src, detail: { sites: app.slice(0, 60).map((s) => `${s.file}:${s.line}`) } },
    { day, scope: "all", metric: "code:limit_over_1000:scripts", value: scr.length, n: files.filter((f) => f.startsWith("scripts/")).length, source: src, detail: { sites: scr.slice(0, 60).map((s) => `${s.file}:${s.line}`) } },
  ], { onConflict: "day,metric,scope" });
  console.log(error ? `quality_daily に書けない: ${error.message}` : "quality_daily に2行");
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
