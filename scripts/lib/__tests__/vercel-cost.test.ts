// Vercel の1日の費用の見張り（scripts/lib/vercel-cost.ts）の純な部品の試験（CLI も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/vercel-cost.test.ts（全 PASS で exit 0）
import { parseVercelUsage, vercelCostRows, vercelMorningLine, laDayOf, yesterdayLa, addDays, vercelDailyCap, vercelMonthCap, vercelMonthlyCapBase, vercelMonthlyView, vercelMonthlyLine, daysInMonth, MONTH_BASELINES } from "../vercel-cost";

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

// ─── 月の上限（2026-12-12 作業員R4・竹内さん 12/12 晩「今月は今から１００ドルで来月から毎月１００ドル」）
ok("月の上限: 既定 $100・env で変わる", vercelMonthlyCapBase({}) === 100 && vercelMonthlyCapBase({ VERCEL_MONTHLY_CAP_USD: "150" }) === 150 && vercelMonthlyCapBase({ VERCEL_MONTHLY_CAP_USD: "x" }) === 100);
ok("12月の上限＝12/12 晩の合計＋$100（約 $281）", vercelMonthCap("2026-12", {}) === 281.12, String(vercelMonthCap("2026-12", {})));
ok("1月は $100・env の $150 なら $150", vercelMonthCap("2027-01", {}) === 100 && vercelMonthCap("2027-01", { VERCEL_MONTHLY_CAP_USD: "150" }) === 150);
ok("月の日数", daysInMonth("2026-12") === 31 && daysInMonth("2027-02") === 28 && daysInMonth("2028-02") === 29);
{
  const b = MONTH_BASELINES["2026-12"];
  const v0 = vercelMonthlyView({ throughDay: "2026-12-12", total: 181.12, cap: 281.12, baseline: b });
  ok("決めた日の当日: 見込みはまだ・決める前の使い方で赤にしない", v0.projected === null && v0.mark === "", JSON.stringify(v0));
  ok("決めた日の当日の行", vercelMonthlyLine(v0).includes("月末の見込みはまだ") && vercelMonthlyLine(v0).includes("残り $100.00"), vercelMonthlyLine(v0));
  const v1 = vercelMonthlyView({ throughDay: "2026-12-14", total: 191.12, cap: 281.12, baseline: b }); // 2日で $10 → 1日 $5・残り17日 → 191.12+85=276.12（98%）
  ok("決めた日から後のペース・8割以上で 🟡", v1.pace === 5 && v1.projected === 276.12 && v1.mark === "🟡", JSON.stringify(v1));
  const v2 = vercelMonthlyView({ throughDay: "2026-12-14", total: 201.12, cap: 281.12, baseline: b }); // 1日 $10 → 201.12+170 > 上限
  ok("見込みが上限を超えたら 🔴", v2.mark === "🔴" && vercelMonthlyLine(v2).startsWith("- 🔴 Vercel の今月"), vercelMonthlyLine(v2));
  const v3 = vercelMonthlyView({ throughDay: "2026-12-14", total: 182.12, cap: 281.12, baseline: b }); // 1日 $0.5 → 190.62（68%）
  ok("8割未満は印なし", v3.mark === "", JSON.stringify(v3));
  const j1 = vercelMonthlyView({ throughDay: "2027-01-10", total: 20, cap: 100 }); // 1日 $2 → 62
  ok("決めた時点の無い月は1日からの日割り", j1.pace === 2 && j1.projected === 62 && j1.mark === "" && j1.paceFrom === "2027-01-01", JSON.stringify(j1));
  const j2 = vercelMonthlyView({ throughDay: "2027-01-31", total: 105, cap: 100 });
  ok("合計が上限を超えたら 🔴・超えた額", j2.mark === "🔴" && vercelMonthlyLine(j2).includes("$5.00 超えた"), vercelMonthlyLine(j2));
}

console.log(`vercel-cost: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
