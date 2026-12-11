// Vercel の1日の費用の見張り（scripts/lib/vercel-cost.ts）の純な部品の試験（CLI も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/vercel-cost.test.ts（全 PASS で exit 0）
import { parseVercelUsage, vercelCostRows, vercelMorningLine, laDayOf, yesterdayLa, addDays, vercelDailyCap } from "../vercel-cost";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

// 2026-12-09（LA）の実物の形（数は丸めた）
const sample = `Vercel CLI 55.0.0\n{
  "period": { "from": "2026-12-09T08:00:00.000Z", "to": "2026-12-10T08:00:00.000Z" },
  "context": "team",
  "pricingUnit": "USD",
  "services": [
    { "name": "Build CPU Minutes", "pricingQuantity": 30.744, "effectiveCost": 30.744, "billedCost": 30.7439299153 },
    { "name": "Pro", "effectiveCost": 0.6666666666666666, "billedCost": 0.6666666666666666 },
    { "name": "Observability Events", "effectiveCost": 0.4022304, "billedCost": 0.4022304 },
    { "name": "Blob Storage Size", "effectiveCost": -0.00007, "billedCost": 0 },
    { "name": "Fast Data Transfer", "effectiveCost": 0, "billedCost": 0 }
  ]
}`;
const u = parseVercelUsage(sample, "2026-12-09");
ok("合計は billedCost の和", !!u && u.total === 31.81, String(u?.total));
ok("0 の物は外し、高い順", !!u && u.services.length === 3 && u.services[0].name === "Build CPU Minutes");
ok("期間を持つ", u?.from === "2026-12-09T08:00:00.000Z");
ok("JSON でない・services が無いは null", parseVercelUsage("Error: not logged in", "d") === null && parseVercelUsage('{"a":1}', "d") === null && parseVercelUsage("{", "d") === null);

const rows = vercelCostRows(u!, 5);
ok("行は total と build（scope all）", rows.length === 2 && rows[0].metric === "vercel_cost:total" && rows[1].metric === "vercel_cost:build" && rows.every((r) => r.scope === "all" && r.day === "2026-12-09"));
ok("組み立ての額", rows[1].value === 30.74);
ok("上限を超えた印", (rows[0].detail as { over: boolean }).over === true);

ok("上限を超えた日は 🔴", vercelMorningLine({ day: "2026-12-09", value: 31.81 }, 5, "2026-12-09", 30.74).startsWith("- 🔴 Vercel の昨日の費用 $31.81（上限 $5・超えた"));
const fine = vercelMorningLine({ day: "2026-12-09", value: 1.2 }, 5, "2026-12-09");
ok("上限の内は赤にしない・文の形", fine === "- Vercel の昨日の費用 $1.20（上限 $5・2026-12-09 LA）", fine);
ok("ちょうど $5 は超えていない", !vercelMorningLine({ day: "d", value: 5 }, 5, "d").includes("🔴"));
ok("読めない時は 🔴", vercelMorningLine(null, 5, "2026-12-09").includes("🔴") && vercelMorningLine({ day: "d", value: null }, 5, "d").includes("読めない"));
ok("古い数は ⚠", vercelMorningLine({ day: "2026-12-07", value: 1 }, 5, "2026-12-09").includes("⚠ 数が古い"));

// LA の日付（JST の朝 7時＝LA の前の日の 14時）
const jst7 = Date.parse("2026-12-12T07:00:00+09:00");
ok("LA の今日", laDayOf(jst7) === "2026-12-11");
ok("LA の昨日＝終わった日", yesterdayLa(jst7) === "2026-12-10");
ok("月をまたぐ", addDays("2026-12-01", -1) === "2026-11-30");
ok("上限の env", vercelDailyCap({}) === 5 && vercelDailyCap({ VERCEL_DAILY_CAP_USD: "8" }) === 8 && vercelDailyCap({ VERCEL_DAILY_CAP_USD: "x" }) === 5);

console.log(`vercel-cost: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
