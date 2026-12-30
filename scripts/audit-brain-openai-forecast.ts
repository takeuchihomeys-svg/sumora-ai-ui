// scripts/audit-brain-openai-forecast.ts — ブレインを全部 OpenAI にした時の月の見込み（作業員L・2026-12-01・LLM 0・読むだけ）
//   竹内さん 12/01「ブレインのところをオープンAIにスイッチできるように」「とりあえず月 $200 で」（#670）。統括役の頼み: 朝の1枚に
//   「ブレインを全部 OpenAI にした時の月の見込み（本番の回数×gpt-6.2-sol の値段）と、今の統括・最終チェック・学び等の OpenAI の分を合わせて $200 に収まるか」を1行。
//   読む: llm_usage_logs の本番（env=production）の直近 N 日（既定 7）の brain_fresh／brain_full（Claude の行）の回数と平均の大きさ・同じ日数の OpenAI（gpt-）の使用額。
//   トークンの混ざり（読み直し＝キャッシュの割合）は Claude の今の割合をそのまま当てる（OpenAI の自動の先頭キャッシュが同じ程度に効く仮定・見込みの注に書く）。
//   書く: exam-cache/brain-openai-forecast.json（at・morning の1行）。DB の全件読みなので 22〜8時だけ（晩の係で回す）。
//   実行: npx tsx --env-file=.env.local scripts/audit-brain-openai-forecast.ts [--days=7] [--write]
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brainOpenaiForecastLine, BRAIN_OPENAI_MODEL_DEFAULT, claudeLineMorning, openaiPaceMorning, brainBudgetLineUsd } from "../app/lib/brain-provider-switch";
import { altUsageUsd, ALT_PRICES } from "../app/lib/llm-price";
import { readBudgetConfig, creditPeriodStartMs, claudeMonthSpendUsd, spendWindowStart } from "../app/lib/llm-budget-route";
import { monthSums, BUDGET_SNAPSHOT_METRIC } from "../app/lib/llm-budget-route-server";
import { openaiAllowanceOf, type SnapDetail } from "../app/lib/spend-daily";
import { examCacheRoot } from "./lib/llm-cassette";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const DAYS = Math.max(1, Number(arg("days") ?? 7));
const WRITE = process.argv.includes("--write");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !key) { console.error("Supabase の接続先が無い（--env-file）"); process.exit(1); }
const sb = createClient(url, key);

type Row = { id: number; model: string | null; action: string | null; created_at: string; input_uncached: number | null; cache_read: number | null; cache_write: number | null; cache_write_5m: number | null; cache_write_1h: number | null; output_tokens: number | null; status: number | null };

(async () => {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const rows: Row[] = [];
  let lastId = 0;
  for (let page = 0; page < 200; page++) {
    const { data, error } = await sb.from("llm_usage_logs").select("id, model, action, created_at, input_uncached, cache_read, cache_write, cache_write_5m, cache_write_1h, output_tokens, status")
      .gte("created_at", since).eq("env", "production").gt("id", lastId).order("id", { ascending: true }).limit(1000);
    if (error) throw new Error(error.message);
    const r = (data ?? []) as Row[];
    rows.push(...r.filter((x) => (x.action === "brain_fresh" || x.action === "brain_full") || /^gpt-/.test(String(x.model ?? ""))));
    if (r.length < 1000) break;
    lastId = r[r.length - 1].id;
    await new Promise((res) => setTimeout(res, 200));
  }
  const ok = (x: Row) => x.status == null || (x.status >= 1 && x.status < 400);
  const brain = rows.filter((x) => (x.action === "brain_fresh" || x.action === "brain_full") && /claude/.test(String(x.model ?? "")) && ok(x));
  const n = brain.length;
  const sum = (f: (x: Row) => number) => brain.reduce((s, x) => s + f(x), 0);
  const avgIn = n ? sum((x) => (x.input_uncached ?? 0) + (x.cache_write ?? 0) + (x.cache_write_5m ?? 0) + (x.cache_write_1h ?? 0)) / n : 0;
  const avgCacheRead = n ? sum((x) => x.cache_read ?? 0) / n : 0;
  const avgOut = n ? sum((x) => x.output_tokens ?? 0) / n : 0;
  const openaiRows = rows.filter((x) => /^gpt-/.test(String(x.model ?? "")));
  const openaiUsdDays = openaiRows.reduce((s, x) => s + altUsageUsd(x), 0);
  const otherOpenaiMonthUsd = Math.round(openaiUsdDays / DAYS * 30 * 100) / 100;
  const byAction = new Map<string, number>();
  for (const x of openaiRows) byAction.set(String(x.action ?? "?"), (byAction.get(String(x.action ?? "?")) ?? 0) + altUsageUsd(x));
  const model = (process.env.BRAIN_OPENAI_MODEL ?? "").trim() || BRAIN_OPENAI_MODEL_DEFAULT;
  const price = ALT_PRICES.find((p) => p.re.test(model))?.price ?? { in: 2, read: 0.1, out: 10 };
  // 2026-12-02 竹内さんの決め「12/4 から $200」: 本番の env（OPENAI_ALLOWANCE_FROM=2026-12-04）は手元の .env.local に無い＝手元の今の読みは $100。
  //   見込みは月の枠に収まるかを見る物なので、決まった月の枠（--allowance・無ければ OPENAI_ALLOWANCE_FROM_USD・既定 200）と比べる。今の読みの枠は allowanceNowUsd に残す
  // 2026-12-31 作業員W2（#1625 ③ と同じ型 T7「手元の env の既定に頼らない」・統括役 12/31）: 今の枠は控えの行（本番が毎時書く budget:month_sums の openaiAllowanceUsd）で読む
  //   （app/lib/spend-daily.ts の openaiAllowanceOf・朝の1枚と同じ読み・1行だけ）。行が読めない・枠が無い時だけ手元の既定（前の読み）に落ち、allowanceNowFrom に「手元の既定」と残す（表示だけ）
  const localCfg = readBudgetConfig(process.env);
  let allowanceNowUsd = localCfg.openaiAllowanceUsd, allowanceNowFrom = "手元の既定";
  try {
    const { data: snapRows } = await sb.from("quality_daily").select("detail").eq("scope", "all").eq("metric", BUDGET_SNAPSHOT_METRIC).order("day", { ascending: false }).limit(1);
    const al = openaiAllowanceOf(((snapRows ?? [])[0] as { detail?: SnapDetail | null } | undefined)?.detail ?? null, { creditUsd: localCfg.openaiAllowanceUsd, resetDay: localCfg.openaiResetDay });
    allowanceNowUsd = al.creditUsd; allowanceNowFrom = al.localDefault.includes("枠") ? "手元の既定" : "控えの行";
  } catch { /* 読めなければ手元の既定のまま（表示だけ） */ }
  const allowanceUsd = Number(arg("allowance")) > 0 ? Number(arg("allowance")) : Number(process.env.OPENAI_ALLOWANCE_FROM_USD) > 0 ? Number(process.env.OPENAI_ALLOWANCE_FROM_USD) : 500; // 2026-12-10 竹内さんの決め（OpenAI の枠 $500・区切り 10日）
  const f = brainOpenaiForecastLine({ brainCallsPerDay: n / DAYS, avgIn, avgCacheRead, avgOut, price, otherOpenaiMonthUsd, allowanceUsd });
  const morning0 = `${f.line}（直近${DAYS}日の本番から・${model}・読み直しの割合は今の Claude と同じと仮定）`;
  // 2026-12-10 作業員F（竹内さん 12/10「特典で毎月おさえれるように」「10日で500ドル使うのが理想」）: Claude の区切りの線と、OpenAI の区切りの残り・1日あたり使ってよい額
  //   本番の env（OPENAI_ALLOWANCE_FROM=2026-12-10・枠 $500）は手元の .env.local に無い＝手元に無い時は統括役の 12/10 の値（--openai-from / --openai-usd で替える）
  const envB: Record<string, string | undefined> = { ...process.env, OPENAI_ALLOWANCE_FROM: process.env.OPENAI_ALLOWANCE_FROM || arg("openai-from") || "2026-12-10", OPENAI_ALLOWANCE_FROM_USD: process.env.OPENAI_ALLOWANCE_FROM_USD || arg("openai-usd") || "500" };
  const nowMs = Date.now(); const bcfg = readBudgetConfig(envB, nowMs);
  const lines: string[] = [morning0]; let claudeLine: ReturnType<typeof claudeLineMorning> | null = null; let openaiLine: ReturnType<typeof openaiPaceMorning> | null = null;
  try {
    const ms = await monthSums(sb, nowMs, envB, { maxPages: 300 });
    const { data: ov } = await sb.from("rollout_overrides").select("stage").eq("switch_name", "BRAIN_BUDGET_AUTO_OPENAI").maybeSingle();
    const autoStage = String((ov as { stage?: string } | null)?.stage ?? "off");
    if (ms) {
      const cs = claudeMonthSpendUsd(bcfg, { useBase: spendWindowStart(bcfg, nowMs).useBase, sinceUsd: ms.claudeUsd });
      claudeLine = claudeLineMorning({ spendUsd: cs, periodStartMs: creditPeriodStartMs(bcfg.resetDay, nowMs), nowMs, lineUsd: brainBudgetLineUsd(envB), creditUsd: bcfg.claudeCreditUsd, autoOn: autoStage !== "off" });
      const oStart = creditPeriodStartMs(bcfg.openaiResetDay, nowMs), oEnd = creditPeriodStartMs(bcfg.openaiResetDay, oStart + 35 * 86_400_000);
      openaiLine = openaiPaceMorning({ spendUsd: ms.openaiUsd, allowanceUsd: bcfg.openaiAllowanceUsd, stopShare: bcfg.openaiStopShare, periodEndMs: oEnd, nowMs, recentPerDay: openaiUsdDays / DAYS });
      lines.push(claudeLine.line + (autoStage !== "off" ? `（段 ${autoStage}）` : "") + (ms.partial ? "（読み切れていない＝下限）" : ""), openaiLine.line + `（ペースは直近${DAYS}日の本番）`);
    }
  } catch (e) { lines.push(`- Claude／OpenAI の区切りの使用額を読めなかった: ${e instanceof Error ? e.message : String(e)}`); }
  const morning = lines.join("\n");
  const out = { at: new Date().toISOString(), days: DAYS, model, brainCalls: n, brainCallsPerDay: Math.round(n / DAYS * 10) / 10, avgIn: Math.round(avgIn), avgCacheRead: Math.round(avgCacheRead), avgOut: Math.round(avgOut), price,
    openaiUsdDays: Math.round(openaiUsdDays * 100) / 100, otherOpenaiMonthUsd, openaiByAction: Object.fromEntries([...byAction].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => [k, Math.round(v * 100) / 100])),
    allowanceUsd, allowanceNowUsd, allowanceNowFrom, ...f, claudeLine, openaiLine, morning };
  console.log(JSON.stringify(out, null, 2));
  if (WRITE) {
    const dir = examCacheRoot();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "brain-openai-forecast.json"), JSON.stringify(out, null, 2));
    console.log("書いた: exam-cache/brain-openai-forecast.json");
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
