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

// ─── 月の上限の照らし（2026-12-12 作業員R4・竹内さん 12/12 晩「今月は今から１００ドルで来月から毎月１００ドルにする」）──────
//   月（LA の暦の月）の合計を vercel usage --from <月の1日> --to <昨日> で読み、上限・残り・月末の見込みを出す。
//   上限: 月の上限 VERCEL_MONTHLY_CAP_USD（既定 $100）。決めた時点の合計（MONTH_BASELINES）がある月は「その時点の合計＋月の上限」
//         （12月 = 12/12 晩 JST に読んだ $181.12 ＋ $100 ≒ $281）。
//   見込み: 決めた時点がある月はその日から後のペース（決める前の使い方で見込みを赤にしない）。無い月は月の1日からの日割り。
//   🔴: 見込みか合計が上限を超える／🟡: 見込みか合計が上限の8割以上。止める SELF_IMPROVE_VERCEL_MONTHLY=off
export const VERCEL_MONTHLY_CAP_USD = 100;
export const MONTH_BASELINES: Readonly<Record<string, { day: string; usd: number }>> = {
  "2026-12": { day: "2026-12-12", usd: 181.12 }, // 12/12 晩 JST（LA 12/12 の朝）に読んだ 12/01〜の合計
};
export function vercelMonthlyCapBase(env: Record<string, string | undefined>): number {
  const n = Number(env.VERCEL_MONTHLY_CAP_USD);
  return Number.isFinite(n) && n > 0 ? n : VERCEL_MONTHLY_CAP_USD;
}
export function vercelMonthCap(month: string, env: Record<string, string | undefined>, baselines: Readonly<Record<string, { day: string; usd: number }>> = MONTH_BASELINES): number {
  const b = baselines[month];
  return r2((b ? b.usd : 0) + vercelMonthlyCapBase(env));
}
export const monthOf = (day: string) => day.slice(0, 7);
export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export type MonthlyView = { month: string; throughDay: string; total: number; cap: number; left: number; pace: number | null; projected: number | null; paceFrom: string; mark: "🔴" | "🟡" | "" };
/** 月の照らし（純関数）。throughDay＝合計に入っている最後の日（LA・その日の終わりまで） */
export function vercelMonthlyView(o: { throughDay: string; total: number; cap: number; baseline?: { day: string; usd: number } | null }): MonthlyView {
  const month = monthOf(o.throughDay);
  const last = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
  const rest = dayDiff(o.throughDay, last); // throughDay の後の残りの日数
  let pace: number | null = null, projected: number | null = null, paceFrom = `${month}-01`;
  const b = o.baseline && monthOf(o.baseline.day) === month ? o.baseline : null;
  if (b) {
    paceFrom = b.day;
    const d = dayDiff(b.day, o.throughDay);
    if (d > 0) { pace = Math.max(0, (o.total - b.usd) / d); projected = o.total + pace * rest; }
  } else {
    pace = o.total / Number(o.throughDay.slice(8, 10)); projected = o.total + pace * rest;
  }
  const worst = Math.max(o.total, projected ?? 0);
  const mark = worst > o.cap ? "🔴" : worst >= 0.8 * o.cap ? "🟡" : "";
  return { month, throughDay: o.throughDay, total: r2(o.total), cap: o.cap, left: r2(o.cap - o.total), pace: pace == null ? null : r2(pace), projected: projected == null ? null : r2(projected), paceFrom, mark };
}
export function vercelMonthlyLine(v: MonthlyView): string {
  const proj = v.projected == null ? `月末の見込みはまだ（${v.paceFrom.slice(5).replace("-", "/")} から日が経っていない）` : `月末の見込み $${v.projected.toFixed(2)}（1日 $${(v.pace ?? 0).toFixed(2)} のペース・${v.paceFrom.slice(5).replace("-", "/")} から）`;
  const left = v.left >= 0 ? `残り $${v.left.toFixed(2)}` : `$${(-v.left).toFixed(2)} 超えた`;
  return `- ${v.mark ? v.mark + " " : ""}Vercel の今月（${v.month}・LA ${v.month.slice(5)}/01〜${v.throughDay.slice(5).replace("-", "/")}）$${v.total.toFixed(2)}／上限 $${v.cap.toFixed(2)}（${left}）・${proj}`;
}
/** CLI で期間の合計を読む（秘密の値は渡さない・出さない） */
export function readVercelUsageRangeCli(from: string, to: string, cwd: string): { ok: boolean; usage: VercelUsage | null; why: string } {
  const r = spawnSync(process.platform === "win32" ? "vercel.cmd" : "vercel", ["usage", "--from", from, "--to", to, "--format", "json", "--non-interactive"],
    { cwd, shell: process.platform === "win32", encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 });
  const u = parseVercelUsage(r.stdout ?? "", to);
  if (!u) return { ok: false, usage: null, why: `vercel usage が読めない（終わりの番号 ${r.status}・${String(r.stderr ?? "").replace(/\s+/g, " ").slice(-160)}）` };
  return { ok: true, usage: u, why: "" };
}
