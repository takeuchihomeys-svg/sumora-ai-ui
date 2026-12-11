// scripts/lib/vercel-cost.ts — Vercel の1日の費用の見張り（`vercel usage --format json` の合計）
//
// 2026-12-11 作業員G（竹内さん「お金ちゃんと使う必要あるからこんなこと起きないようにしなければいけない」）:
//   11/11〜12/11 の Vercel の請求 $393（うち組み立て $337）に1か月気づかなかった → 毎朝、昨日の費用を DB（quality_daily・scope all・vercel_cost:*）に1行残し、
//   self-improve の毎朝の1枚に「Vercel の昨日の費用 $x（上限 $5）」を出す。上限を超えた日は 🔴。
//   ⚠ vercel usage の --from/--to はロサンゼルスの日付（--from は0時・--to はその日の終わり）。「昨日」は LA の昨日（JST の朝なら終わった日）。
//   秘密の値は出さない（CLI のログインのまま・--token は渡さない）。
import { spawnSync } from "node:child_process";

export const VERCEL_DAILY_CAP_USD = 5;
export function vercelDailyCap(env: Record<string, string | undefined>): number {
  const n = Number(env.VERCEL_DAILY_CAP_USD);
  return Number.isFinite(n) && n > 0 ? n : VERCEL_DAILY_CAP_USD;
}
const r2 = (x: number) => Math.round(x * 100) / 100;

/** ロサンゼルスの日付（YYYY-MM-DD） */
export function laDayOf(ms: number): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
/** 昨日（LA）の日付 */
export function yesterdayLa(ms: number): string { return addDays(laDayOf(ms), -1); }

export type VercelUsage = { day: string; total: number; services: Array<{ name: string; usd: number }>; from?: string; to?: string };
/** `vercel usage --format json` の出力を読む（合計は billedCost の和・無ければ effectiveCost） */
export function parseVercelUsage(text: string, day: string): VercelUsage | null {
  const i = text.indexOf("{");
  if (i < 0) return null;
  let j: { period?: { from?: string; to?: string }; services?: Array<{ name?: string; billedCost?: number; effectiveCost?: number }> };
  try { j = JSON.parse(text.slice(i)); } catch { return null; }
  if (!Array.isArray(j.services)) return null;
  const services = j.services.map((s) => ({ name: String(s.name ?? "?"), usd: Number(s.billedCost ?? s.effectiveCost ?? 0) || 0 })).filter((s) => s.usd !== 0).sort((a, b) => b.usd - a.usd);
  const total = r2(services.reduce((a, s) => a + s.usd, 0));
  return { day, total, services: services.map((s) => ({ ...s, usd: r2(s.usd) })), from: j.period?.from, to: j.period?.to };
}
/** quality_daily の行（day＝LA の日・scope all） */
export function vercelCostRows(u: VercelUsage, cap: number, source = "scripts/vercel-cost-daily.ts") {
  const build = u.services.filter((s) => /^Build/i.test(s.name)).reduce((a, s) => a + s.usd, 0);
  return [
    { day: u.day, scope: "all", source, metric: "vercel_cost:total", value: u.total, n: u.services.length, detail: { cap, over: u.total > cap, from: u.from, to: u.to, top: u.services.slice(0, 8) } },
    { day: u.day, scope: "all", source, metric: "vercel_cost:build", value: r2(build), n: null, detail: {} },
  ];
}
/** 毎朝の1枚の行。上限を超えた日は 🔴（赤）。古い・読めない時も分かるように出す */
export function vercelMorningLine(row: { day: string; value: number | null; detail?: unknown } | null, cap: number, expectDay: string, build?: number | null): string {
  if (!row || row.value == null) return `- 🔴 Vercel の昨日の費用: 読めない（vercel_cost:total が無い・scripts/vercel-cost-daily.ts --write）`;
  const v = Number(row.value);
  const old = row.day < expectDay ? `・⚠ 数が古い（${row.day}）` : "";
  const b = build != null && build > 0 ? `・組み立て $${build.toFixed(2)}` : "";
  return v > cap
    ? `- 🔴 Vercel の昨日の費用 $${v.toFixed(2)}（上限 $${cap}・超えた・${row.day} LA${b}）${old}`
    : `- Vercel の昨日の費用 $${v.toFixed(2)}（上限 $${cap}・${row.day} LA${b}）${old}`;
}

/** CLI で1日分を読む（秘密の値は渡さない・出さない） */
export function readVercelUsageCli(day: string, cwd: string): { ok: boolean; usage: VercelUsage | null; why: string } {
  const r = spawnSync(process.platform === "win32" ? "vercel.cmd" : "vercel", ["usage", "--from", day, "--to", day, "--format", "json", "--non-interactive"],
    { cwd, shell: process.platform === "win32", encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 });
  const u = parseVercelUsage(r.stdout ?? "", day);
  if (!u) return { ok: false, usage: null, why: `vercel usage が読めない（終わりの番号 ${r.status}・${String(r.stderr ?? "").replace(/\s+/g, " ").slice(-160)}）` };
  return { ok: true, usage: u, why: "" };
}
