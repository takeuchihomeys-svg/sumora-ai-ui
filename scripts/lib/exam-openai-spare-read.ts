// scripts/lib/exam-openai-spare-read.ts — 試験に回せる OpenAI の余りの関所の読み（DB は集計の rpc と試験の OpenAI の行だけ・LLM なし）。決めは exam-openai-spare.ts
//
// 2026-12-25 作業員W2（台帳 #1680・竹内さんの決め 12/24 KB 061d883d）。読む物:
//   ① OpenAI の枠・止める割合・区切りの日＝本番の env の控え（exam-queue/prod-env.json・self-improve の「API の使用額」と同じ budgetEnvFrom）。手元の .env.local には無い
//   ② 区切りの初め（または管理画面の額の時刻）からと前の7日の OpenAI の記録＝rpc llm_usage_tokens_by_model（gpt-%・text-embedding%・影の止まりと同じ読み）
//   ③ 前の7日と今夜の試験の OpenAI（llm_usage_logs の env local%・gpt-%・学び learn_* は外す・1日 数百行）
//   ④ 記録の無い影の見積もり（W1 の loadShadowCostEstimate を区切りと前の7日で2回）
//   昼（JST 9〜22時）は読まない（④ が数十回の読みになる・営業時間の重い読みはしない）＝回さない
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { loadShadowCostEstimate } from "./shadow-cost-estimate";
import { budgetEnvFrom, readBudgetProdEnv } from "./budget-prod-env";
import { examCacheRoot } from "./llm-cassette";
import { decideExamSpare, nightStartMsOf, spareModeOf, type ShadowEst, type SpareDecision, type SpareFacts, type SpareGateLine } from "./exam-openai-spare";
import { creditPeriodStartMs, readBudgetConfig } from "../../app/lib/llm-budget-route";
import { OPENAI_MONTH_ALLOWANCE_USD, OPENAI_MONTH_RESET_DAY } from "./exam-budget-canon";
import { openaiNightJobOf, openaiQueuedTonightUsd, type NightJob } from "./exam-cost-gate";
import { altPriceOf, altUsageUsd } from "../../app/lib/llm-price";

type Env = Record<string, string | undefined>;
const DAY = 86_400_000;
export const SPARE_DIR = () => join(examCacheRoot(), "openai-spare");

/** JST の 9〜22時か（営業時間の重い読みをしない） */
export function isJstDaytime(nowMs: number): boolean { const h = new Date(nowMs + 9 * 3_600_000).getUTCHours(); return h >= 9 && h < 22; }

async function rpcUsd(sb: SupabaseClient, sinceIso: string): Promise<number | null> {
  let usd = 0;
  for (const like of ["gpt-%", "text-embedding%"]) {
    const { data, error } = await sb.rpc("llm_usage_tokens_by_model", { p_since: sinceIso, p_model_like: like });
    if (error) return null;
    for (const r of (data ?? []) as Array<{ model: string | null; input_uncached: number | string | null; cache_read: number | string | null; output_tokens: number | string | null }>) {
      usd += altUsageUsd({ model: r.model, input_uncached: Number(r.input_uncached ?? 0), cache_read: Number(r.cache_read ?? 0), output_tokens: Number(r.output_tokens ?? 0) });
    }
  }
  return usd;
}
// 2026-12-26 W2（#1680 ②）: 記録の1回あたりで数えた額（recUsd）も渡す（関所の既定はこちら）
const estOf = (e: { unrecordedN: number; lowUsd: number; highUsd: number; recUsd?: number | null } | null): ShadowEst | null => (e ? { n: e.unrecordedN, lowUsd: e.lowUsd, highUsd: e.highUsd, recUsd: e.recUsd ?? null } : null);

/** 関所の事実を読む。昼・枠が分からない時は skipped／null を入れて返す（決めの側で止める） */
/**
 * OpenAI の枠と区切りの日。本番の枠の名（OPENAI_ALLOWANCE_FROM／_USD）は本番の env の控え（brain_switch_versions の写し）にも手元の .env.local にも無い
 *   （12/25 の控え 67個に無い・audit-brain-openai-forecast.ts の注と同じ）＝コードの既定（$100・暦の月初）で数えると区切りも額も違う。
 *   試験の係の env に EXAM_OPENAI_SPARE_ALLOWANCE_USD（竹内さんの決めの枠・今は 500）と EXAM_OPENAI_SPARE_RESET_DAY（今は 10）を書く。
 *   2026-12-28 統括役（#1953）: どちらも無く、控えにも枠の名が無い時は正本（exam-budget-canon・竹内さんの決めの枠 $500・10日区切り）で数える。
 *     旧は枠 0＝回さない（「推測の枠で数えない」）だったが、枠は推測ではなく竹内さんの決め（7d725218・985dda05）。
 *     env の写しが main の係にしか無く、作業員の shell と remote の係では関所が「OpenAI の枠が分からない」で止まっていた（#1835 の赤の元）。
 *     枠で数えたくない時は EXAM_OPENAI_SPARE_ALLOWANCE_USD=off（今まで通り回さない）
 */
export function spareAllowanceOf(env: Env, budgetEnv: Env, nowMs: number): { allowanceUsd: number; resetDay: number; stopShare: number; from: "exam_env" | "budget_env" | "canon" | "none" } {
  const bc = readBudgetConfig(budgetEnv, nowMs);
  const raw = (env.EXAM_OPENAI_SPARE_ALLOWANCE_USD ?? "").trim();
  const a = Number(raw);
  const rd = Math.round(Number((env.EXAM_OPENAI_SPARE_RESET_DAY ?? "").trim()));
  const named = ["OPENAI_ALLOWANCE_FROM", "OPENAI_ALLOWANCE_USD", "OPENAI_MONTH_CREDIT_USD"].some((k) => (budgetEnv[k] ?? "").trim());
  // 区切りの日: 試験の env → 本番の枠の名がある時はその読み → 正本（10日）。コードの既定（暦の月初）では数えない
  const resetDay = rd >= 1 && rd <= 28 ? rd : named ? bc.openaiResetDay : OPENAI_MONTH_RESET_DAY;
  if (raw.toLowerCase() === "off") return { allowanceUsd: 0, resetDay, stopShare: bc.openaiStopShare, from: "none" };
  if (Number.isFinite(a) && a > 0) return { allowanceUsd: a, resetDay, stopShare: bc.openaiStopShare, from: "exam_env" };
  if (named) return { allowanceUsd: bc.openaiAllowanceUsd, resetDay: bc.openaiResetDay, stopShare: bc.openaiStopShare, from: "budget_env" };
  return { allowanceUsd: OPENAI_MONTH_ALLOWANCE_USD, resetDay, stopShare: bc.openaiStopShare, from: "canon" };
}

/**
 * 2026-12-28 統括役（#1953・d2c52b34）: 係の列（exam-queue の .json＝まだ流れていない依頼）の OpenAI の依頼の上限の合計（今夜の分）。
 *   余りの関所が今夜の残りから先に取っておく＝係の依頼（積む時に上限の合計で $10 まで）と余りの道を合わせて1日の上限に収める。
 *   流れている依頼（.claimed）は今夜の実際の額に入る＝数えない（回の頭で自分の上限を引かない）。読めない時は null（取っておかない＝今まで通り）
 */
export function openaiQueuedUsdNow(nowMs: number, dir: string = join(examCacheRoot(), "exam-queue")): number | null {
  try {
    const jobs: NightJob[] = [];
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".json") || f === "config.json" || f === "scene-map.json" || f === "prod-env.json") continue;
      let j: Record<string, unknown> | null = null;
      try { j = JSON.parse(readFileSync(join(dir, f), "utf8")) as Record<string, unknown>; } catch { continue; }
      if (!j || typeof j.label !== "string") continue;
      const c = j.createdAt;
      const createdAt = typeof c === "string" ? c : new Date(Number(c) || nowMs).toISOString();
      const nj = openaiNightJobOf({ ...(j as Record<string, never>), label: j.label, createdAt }, "queued", null);
      if (nj) jobs.push(nj);
    }
    return openaiQueuedTonightUsd(jobs, nowMs);
  } catch { return null; }
}

// 2026-12-26 作業員W2（#1680 ③）: 同じ process の中で2回読まない（余りの名簿の関所と送り先の決め planExamProvider が同じ事実を読む）。
//   2分の控え・鍵は数えに効く env だけ。控えを返す時は時刻だけ今に替える（区切り・今夜の始めは今の時刻から読み直さない＝2分の内は同じ）
export const SPARE_FACTS_MEMO_MS = 120_000;
let factsMemo: { at: number; key: string; facts: SpareFacts } | null = null;
const factsMemoKey = (env: Env) => ["EXAM_OPENAI_SPARE_ALLOWANCE_USD", "EXAM_OPENAI_SPARE_RESET_DAY", "EXAM_OPENAI_SPARE_USED_USD", "EXAM_OPENAI_SPARE_USED_AT", "EXAM_OPENAI_SPARE_DAYTIME", "PROVIDER_SHADOW_MODEL_FOR_ESTIMATE"].map((k) => (env[k] ?? "").trim()).join("|");
export async function loadExamSpareFacts(sb: SupabaseClient, env: Env, nowMs: number): Promise<SpareFacts> {
  const key = factsMemoKey(env);
  if (factsMemo && factsMemo.key === key && nowMs >= factsMemo.at && nowMs - factsMemo.at < SPARE_FACTS_MEMO_MS) return { ...factsMemo.facts, nowMs };
  const facts = await loadExamSpareFactsOnce(sb, env, nowMs);
  // 読めた時だけ控える（昼・枠が分からない等の skipped も控える＝2分の内に同じ訳を返す）。読めなかった欄（null）がある時は控えない
  if (facts.recordedUsd != null || facts.skipped) factsMemo = { at: nowMs, key, facts };
  return facts;
}
async function loadExamSpareFactsOnce(sb: SupabaseClient, env: Env, nowMs: number): Promise<SpareFacts> {
  const pe = readBudgetProdEnv();
  const be = budgetEnvFrom(env, pe?.env ?? null);
  const al = spareAllowanceOf(env, be.env, nowMs);
  const periodStartMs = creditPeriodStartMs(al.resetDay, nowMs);
  const periodEndMs = creditPeriodStartMs(al.resetDay, periodStartMs + 35 * DAY);
  const baseRaw = Number((env.EXAM_OPENAI_SPARE_USED_USD ?? "").trim());
  const baseAtRaw = Date.parse((env.EXAM_OPENAI_SPARE_USED_AT ?? "").trim());
  const baseOk = Number.isFinite(baseRaw) && baseRaw > 0 && Number.isFinite(baseAtRaw) && baseAtRaw >= periodStartMs && baseAtRaw <= nowMs;
  if ((env.EXAM_OPENAI_SPARE_USED_USD ?? "").trim() && !baseOk) console.warn("[exam-openai-spare] EXAM_OPENAI_SPARE_USED_USD は EXAM_OPENAI_SPARE_USED_AT（区切りの中の時刻）と一緒の時だけ使う＝今回は記録で数える");
  const facts: SpareFacts = {
    nowMs, periodStartMs, periodEndMs, allowanceUsd: al.allowanceUsd, stopShare: al.stopShare,
    baseUsd: baseOk ? baseRaw : 0, baseAtMs: baseOk ? baseAtRaw : periodStartMs,
    recordedUsd: null, shadowUnrecorded: null, recorded7dUsd: null, shadowUnrecorded7d: null, examCalls7d: null, examTonightUsd: null,
    skipped: al.from === "none" ? "OpenAI の枠で数えない（EXAM_OPENAI_SPARE_ALLOWANCE_USD=off）" : null,
  };
  if (facts.skipped) return facts;
  if (isJstDaytime(nowMs) && (env.EXAM_OPENAI_SPARE_DAYTIME ?? "").trim() !== "1") return { ...facts, skipped: "昼（JST 9〜22時）は余りを数えない（影の見積もりの読みが重い）" };
  const sinceIso = new Date(facts.baseAtMs).toISOString(), d7Iso = new Date(nowMs - 7 * DAY).toISOString();
  const nightMs = nightStartMsOf(nowMs);
  const fromMs = Math.min(nowMs - 7 * DAY, nightMs);
  const price = altPriceOf((env.PROVIDER_SHADOW_MODEL_FOR_ESTIMATE ?? "").trim() || "gpt-6.2-sol");
  const [recordedUsd, recorded7dUsd, rows, sh, sh7] = await Promise.all([
    rpcUsd(sb, sinceIso),
    rpcUsd(sb, d7Iso),
    fetchAllRowsResult<{ created_at: string; model: string | null; action: string | null; input_uncached: number | null; cache_read: number | null; output_tokens: number | null }>((a, b) =>
      sb.from("llm_usage_logs").select("created_at, model, action, input_uncached, cache_read, output_tokens").like("env", "local%").like("model", "gpt-%").gte("created_at", new Date(fromMs).toISOString()).order("id").range(a, b),
    { label: "exam-openai-spare llm_usage_logs", max: 20_000 }),
    loadShadowCostEstimate(sb, sinceIso, price),
    loadShadowCostEstimate(sb, d7Iso, price),
  ]);
  const exam = rows.error || !rows.data ? null : rows.data.filter((r) => !/^learn_/.test(String(r.action ?? ""))).map((r) => ({ atMs: Date.parse(r.created_at), usd: altUsageUsd(r) }));
  return {
    ...facts, recordedUsd, recorded7dUsd, shadowUnrecorded: estOf(sh), shadowUnrecorded7d: estOf(sh7), openaiQueuedUsd: openaiQueuedUsdNow(nowMs),
    examCalls7d: exam ? exam.filter((x) => x.atMs >= nowMs - 7 * DAY) : null,
    examTonightUsd: exam ? exam.filter((x) => x.atMs >= nightMs).reduce((a, x) => a + x.usd, 0) : null,
  };
}

/** 関所を通す（読む→決める→ exam-cache/openai-spare/gate.jsonl に1行）。読めない時も止める側の決めを返す */
export async function runExamSpareGate(sb: SupabaseClient, env: Env, nowMs: number, label: string | null = null): Promise<SpareDecision> {
  let d: SpareDecision;
  try { d = decideExamSpare(await loadExamSpareFacts(sb, env, nowMs), env); } catch (e) {
    d = decideExamSpare({ nowMs, periodStartMs: nowMs, periodEndMs: nowMs, allowanceUsd: 0, stopShare: 0.95, baseUsd: 0, baseAtMs: nowMs, recordedUsd: null, shadowUnrecorded: null, recorded7dUsd: null, shadowUnrecorded7d: null, examCalls7d: null, examTonightUsd: null, skipped: `読めない（${e instanceof Error ? e.message.slice(0, 120) : String(e)}）` }, env);
  }
  try {
    mkdirSync(SPARE_DIR(), { recursive: true });
    const g: SpareGateLine = { at: new Date(nowMs).toISOString(), label, mode: spareModeOf(env), hold: d.hold, why: d.why, spareUsd: d.spareUsd == null ? null : Math.round(d.spareUsd * 100) / 100, nightCapUsd: Math.round(d.nightCapUsd * 100) / 100, maxCalls: d.apply ? d.maxCalls : 0,
      // 2026-12-26 作業員W2（KB 07d4d82a）: 今夜の上限の内訳（余りの分・竹内さんの足し・今夜すでに使った足し）＝費用の行で分けて出す元。
      //   数えた回だけ（昼・読めない・枠が分からない回は内訳が 0 のまま＝費用の行の分けに使わない）
      ...(d.spareUsd != null ? { baseCapUsd: Math.round(d.baseCapUsd * 100) / 100, extraCapUsd: Math.round(d.extraCapUsd * 100) / 100, extraUsedUsd: Math.round(d.extraUsedUsd * 100) / 100 } : {}) };
    appendFileSync(join(SPARE_DIR(), "gate.jsonl"), JSON.stringify(g) + "\n");
  } catch { /* 記録だけ */ }
  return d;
}

// ─── 2026-12-26 作業員W2（台帳 #1680 ④・統括役 12/26 02時 (c)）: 最後の確かめのブレインを本番にそろえる（決めは exam-openai-spare.ts の planFinalClaudeBrain） ───
/** 最後の確かめの入口で、この process の本番の道（llm-alt-provider の「!cfg.testMode」の段）が読む物を同じ形で読む（LLM なし）。
 *  段は表（rollout_overrides・1分の控え）と env。使用額は自動の段の時だけ: 数えるだけ（o.warm なし）は毎時の控えの1行だけ（軽い・裏の読み直しを始めない）、
 *  温める時は温まった控え→毎時の控え（budgetSpendNow＝本番の包みが最初の番で始める月の読み直しを先に始める） */
export async function loadFinalBrainFacts(sb: SupabaseClient, env: Env, nowMs: number, o: { warm?: boolean } = {}): Promise<{ manualStage: string; autoStage: string; claudeSpendUsd: number | null; lineUsd: number; spendFrom: string | null }> {
  const ro = await import("../../app/lib/rollout");
  const rows = await ro.loadRolloutOverrides(nowMs);
  const manualStage = ro.stageText(ro.stageOf("BRAIN_PROVIDER_OPENAI", env, rows));
  const autoStage = ro.stageText(ro.stageOf("BRAIN_BUDGET_AUTO_OPENAI", env, rows));
  const { brainBudgetLineUsd } = await import("../../app/lib/brain-provider-switch");
  const lineUsd = brainBudgetLineUsd(env);
  if (manualStage !== "off" || autoStage === "off") return { manualStage, autoStage, claudeSpendUsd: null, lineUsd, spendFrom: null };
  const srv = await import("../../app/lib/llm-budget-route-server");
  if (o.warm) {
    const s = await srv.budgetSpendNow(sb, nowMs, env);
    return { manualStage, autoStage, claudeSpendUsd: s.claudeUsd, lineUsd, spendFrom: s.from === "sums" ? "温まった控え" : s.from === "snapshot" ? "毎時の控え" : "読めない" };
  }
  const br = await import("../../app/lib/llm-budget-route");
  const seed = await srv.budgetSnapshotSeedNow(sb, nowMs, env);
  const cfg = br.readBudgetConfig(env, nowMs);
  return { manualStage, autoStage, claudeSpendUsd: seed ? br.claudeMonthSpendUsd(cfg, { useBase: br.spendWindowStart(cfg, nowMs).useBase, sinceUsd: seed.claudeUsd }) : null, lineUsd, spendFrom: seed ? "毎時の控え" : "読めない" };
}
/** on で温める時: 月の合計を待つ（本番の包みの budgetSumsNoWait が最初の番から控えを使う）。読めた時 true */
export async function warmFinalBrainSpend(sb: SupabaseClient, env: Env, nowMs: number): Promise<boolean> {
  const { monthSums } = await import("../../app/lib/llm-budget-route-server");
  return !!(await monthSums(sb, nowMs, env));
}
