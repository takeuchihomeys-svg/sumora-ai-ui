// scripts/vercel-cost-daily.ts — Vercel の昨日（LA の日）の費用を読み、quality_daily に残す（毎朝・self-improve からも呼ぶ）
// 2026-12-11 作業員G（竹内さん承認・Vercel の組み立て代 $337/月に1か月気づかなかった）: 部品は scripts/lib/vercel-cost.ts
// 実行: npx tsx --env-file=.env.local scripts/vercel-cost-daily.ts [--day=YYYY-MM-DD（LA の日）] [--write] [--month（月の上限の照らしも出す）]
//   --write の無い時は読むだけ（DB に書かない）。秘密の値は出さない。
import { createClient } from "@supabase/supabase-js";
import { readVercelUsageCli, readVercelUsageRangeCli, vercelCostRows, vercelDailyCap, vercelMorningLine, yesterdayLa, monthOf, vercelMonthCap, vercelMonthlyView, vercelMonthlyLine, MONTH_BASELINES } from "./lib/vercel-cost";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);

export async function runVercelCostDaily(o: { day?: string; write: boolean; cwd?: string; sb?: ReturnType<typeof createClient> }): Promise<{ line: string; ok: boolean }> {
  const day = o.day ?? yesterdayLa(Date.now());
  const cap = vercelDailyCap(process.env);
  const r = readVercelUsageCli(day, o.cwd ?? process.cwd());
  if (!r.ok || !r.usage) return { ok: false, line: `- 🔴 Vercel の昨日の費用: 読めない（${r.why}）` };
  const rows = vercelCostRows(r.usage, cap);
  if (o.write) {
    const sb = o.sb ?? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
    const { error } = await sb.from("quality_daily").upsert(rows as never, { onConflict: "day,metric,scope" });
    if (error) console.error(`quality_daily に書けない: ${error.message}`);
  }
  return { ok: true, line: vercelMorningLine({ day, value: r.usage.total }, cap, day, rows[1].value) };
}

/** 月の照らし（2026-12-12 作業員R4・竹内さん 12/12 晩「今月は今から１００ドルで来月から毎月１００ドル」）: 月の1日〜昨日（LA）の合計・上限・残り・月末の見込み。DB には書かない */
export function runVercelMonthly(o: { day?: string; cwd?: string } = {}): { line: string; ok: boolean } {
  const day = o.day ?? yesterdayLa(Date.now());
  const month = monthOf(day);
  const r = readVercelUsageRangeCli(`${month}-01`, day, o.cwd ?? process.cwd());
  if (!r.ok || !r.usage) return { ok: false, line: `- 🔴 Vercel の今月: 読めない（${r.why}）` };
  return { ok: true, line: vercelMonthlyLine(vercelMonthlyView({ throughDay: day, total: r.usage.total, cap: vercelMonthCap(month, process.env), baseline: MONTH_BASELINES[month] ?? null })) };
}

if (process.argv[1] && /vercel-cost-daily\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  (async () => {
    const day = arg("day");
    const write = process.argv.includes("--write");
    const r = await runVercelCostDaily({ day, write });
    console.log(r.line);
    if (process.argv.includes("--month")) console.log(runVercelMonthly({ day }).line); // 月の照らし（DB には書かない）
    if (!write) console.log("（読むだけ・DB には書いていない。書く時は --write）");
    process.exit(r.ok ? 0 : 1);
  })();
}
