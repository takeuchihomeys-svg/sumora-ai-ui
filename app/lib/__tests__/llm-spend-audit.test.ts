// app/lib/__tests__/llm-spend-audit.test.ts — 週の LLM の使用額の見張り（reading-audit-weekly の llmSpend）を毎時の控えの日の差で（#1625）
//   12/07・14・21 の週の点検は llm_usage_logs の2週分の読みで statement timeout が3回続いた。印は額だけで決まる＝控えの差で同じ形を作る。
//   数は 12/24 に quality_daily の budget:month_sums から写した実物（23時 JST の控え）
//   実行: npx tsx app/lib/__tests__/llm-spend-audit.test.ts
import assert from "node:assert/strict";
import { summarizeSnapshotSpend, summarizeLlmSpend, spendAlertsOf } from "../llm-spend-audit";
import { weeklyFromSnapshots, examSpendOfDays, type SnapRow } from "../spend-daily";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const K_OLD = "2026-11-24T01:19:00.000Z|2026-12-03T15:00:00.000Z";
const K = "2026-12-09T15:00:00.000Z|2026-12-09T15:00:00.000Z";
const row = (day: string, key: string, c: number, o: number, d: number, pc: number, po: number, pd: number): SnapRow =>
  ({ day, detail: { key, claudeUsd: c, openaiUsd: o, deepseekUsd: d, prod: { claudeUsd: pc, openaiUsd: po, deepseekUsd: pd }, at: Date.parse(`${day}T14:00:20Z`) } });
const REAL: SnapRow[] = [
  row("2026-12-08", K_OLD, 152.31, 15.25, 67.90, 138.22, 11.56, 10.87), row("2026-12-09", K_OLD, 169.65, 17.91, 82.67, 155.56, 14.18, 11.68),
  row("2026-12-10", K, 17.30, 8.22, 11.89, 16.88, 2.47, 2.18), row("2026-12-11", K, 31.85, 12.23, 22.81, 29.73, 5.16, 8.30),
  row("2026-12-12", K, 43.76, 15.11, 34.76, 41.64, 7.04, 10.57), row("2026-12-13", K, 46.38, 19.57, 44.72, 44.26, 7.93, 11.13),
  row("2026-12-14", K, 56.74, 21.40, 45.78, 54.62, 9.76, 12.19), row("2026-12-15", K, 68.47, 22.66, 48.27, 66.36, 10.99, 13.74),
  row("2026-12-16", K, 82.39, 25.46, 55.80, 80.28, 12.57, 17.62), row("2026-12-17", K, 93.48, 27.07, 57.90, 91.37, 14.18, 19.04),
  row("2026-12-18", K, 106.24, 29.09, 60.26, 104.12, 16.20, 21.41), row("2026-12-19", K, 117.34, 32.11, 61.69, 115.22, 19.23, 22.84),
  row("2026-12-20", K, 123.77, 42.90, 64.92, 120.04, 19.85, 23.66), row("2026-12-21", K, 135.15, 44.92, 70.25, 131.43, 21.37, 26.29),
  row("2026-12-22", K, 149.58, 47.36, 73.93, 145.85, 23.81, 29.97), row("2026-12-23", K, 161.45, 50.62, 76.79, 157.72, 27.06, 32.46),
  row("2026-12-24", K, 167.55, 52.69, 85.48, 163.82, 28.72, 34.06), // 今日（途中）＝数えない
];
const NOW = Date.parse("2026-12-24T08:00:00Z"); // 12/24 17:00 JST

t("実物: 締まった14日（12/10〜12/23）で週と前の週・今日の途中の行は数えない", () => {
  const w = weeklyFromSnapshots(REAL, { days: 7, nowMs: NOW })!;
  assert.ok(w);
  assert.deepEqual(w.week.map((d) => d.day), ["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"]);
  assert.deepEqual(w.prev.map((d) => d.day), ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16"]);
  const r = summarizeSnapshotSpend(w, { days: 7 });
  assert.equal(r.source, "budget:month_sums");
  assert.equal(r.week.byFamily.claude, 79.06); // 161.45 − 82.39
  assert.equal(r.prevWeek.byFamily.claude, 82.39); // 区切りの日 12/10 はその日の値から
  assert.equal(r.week.byFamily.other, 25.16); // OpenAI 50.62 − 25.46
  assert.equal(r.week.usd, 125.21);
  assert.equal(r.prevWeek.usd, 163.65);
  assert.equal(r.daily.length, 7);
  assert.equal(r.daily.find((d) => d.day === "2026-12-22")!.claude, 14.43);
  assert.deepEqual(r.alerts, []); // 前の週より少ない・1日の跳ねも無い
  assert.equal(r.week.byEnv.production + r.week.byEnv.local, r.week.usd);
});
t("控えが続いていない時は null（呼ぶ側が llm_usage_logs を読む）: 抜けた日・昨日の分が無い・日が足りない", () => {
  assert.equal(weeklyFromSnapshots(REAL.filter((r) => r.day !== "2026-12-19"), { days: 7, nowMs: NOW }), null);
  assert.equal(weeklyFromSnapshots(REAL.filter((r) => r.day !== "2026-12-23" && r.day !== "2026-12-24"), { days: 7, nowMs: NOW }), null);
  assert.equal(weeklyFromSnapshots(REAL.slice(-8), { days: 7, nowMs: NOW }), null);
});
t("跳ねた日・増えた週は今までと同じ線で印（線は spendAlertsOf の1か所）", () => {
  const up = REAL.map((r) => (r.day >= "2026-12-22" && r.detail ? { ...r, detail: { ...r.detail, claudeUsd: Number(r.detail.claudeUsd) + 150, prod: { ...r.detail.prod!, claudeUsd: Number(r.detail.prod!.claudeUsd) + 150 } } } : r));
  const r = summarizeSnapshotSpend(weeklyFromSnapshots(up, { days: 7, nowMs: NOW })!, { days: 7 });
  assert.ok(r.alerts.some((a) => a.startsWith("LLM の使用額が前の週の")), r.alerts.join("／"));
  assert.ok(r.alerts.some((a) => a.startsWith("Claude の使用額が前の週の")), r.alerts.join("／"));
  assert.ok(r.alerts.some((a) => a.startsWith("2026-12-22 の LLM 使用額")), r.alerts.join("／"));
});
t("llm_usage_logs を読む形も同じ線（source は llm_usage_logs）", () => {
  const now = Date.parse("2026-12-24T00:00:00Z");
  const rows = [
    ...Array.from({ length: 7 }, (_, i) => ({ created_at: new Date(now - (8 + i) * 86400_000).toISOString(), model: "deepseek-chat", env: "production", input_uncached: 1_000_000, output_tokens: 0 })),
    { created_at: new Date(now - 2 * 86400_000).toISOString(), model: "deepseek-chat", env: "local:x", input_uncached: 200_000_000, output_tokens: 0 },
  ];
  const r = summarizeLlmSpend(rows, { days: 7, now });
  assert.equal(r.source, "llm_usage_logs");
  assert.deepEqual(r.alerts, spendAlertsOf(r.week, r.prevWeek, r.daily, 7, r.diff.ratio));
  assert.ok(r.alerts.length >= 1);
});
t("試験の考え方の原則5の正の額: 直近14の締まった日（12/10〜12/23）の試験の分＝区切りからの全体−本番（288.86−217.24）とほぼ同じ", () => {
  const x = examSpendOfDays(REAL, { nowMs: NOW, days: 14 })!;
  assert.equal(x.days, 14); assert.equal(x.from, "2026-12-10"); assert.equal(x.to, "2026-12-23");
  assert.ok(Math.abs(x.examUsd - 71.62) <= 0.05, String(x.examUsd)); // 日ごとに負の差を 0 にする分だけずれる（12/15 の Claude −$0.01 ほか）
  assert.equal(examSpendOfDays(REAL.slice(-1), { nowMs: NOW }), null);
});

console.log(`llm-spend-audit ok ${ok}`);
