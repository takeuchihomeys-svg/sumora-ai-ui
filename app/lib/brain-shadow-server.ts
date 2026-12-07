// app/lib/brain-shadow-server.ts — 本番の会話の「影の比べ」の回し（サーバー専用・決まりは brain-shadow.ts・2026-12-06 作業員A）
//
// 本番の番でブレインの判断（off＝お客様に出る方）が出た後ろで、shadow_targets の直し1つを on にした判断を裏で作り、記録だけ残す。
//   ・スイッチ BRAIN_SHADOW_COMPARE（段階で読む・既定 off）。テストの会話・YUMA・申込以降は回さない
//   ・本番を待たせない: 本番の判断の後ろ（after）で動かす・全体の時間切れ 150秒・失敗は記録の error だけ
//   ・本番を汚さない: 影の流れは switch-stage の入れ物に shadow.readOnly を付け、DB の書き込みを送らない（supabase-server の包み・読みと費用の記録だけ通す）。
//     影の判断は会話の meta・判断の記録・下書きのどこにも書かない（shadow_brain_runs の1行だけ・入れ物の外で書く）
//   ・費用を抑える: ①まず「下見」（on にしてブレインを呼ぶ前の材料の印だけ取って止める）→ target_mark が付いた番だけ ②ブレインまで回す。
//     1日の上限 BRAIN_SHADOW_DAILY_USD（既定 $3）・直しごとの1日の上限 shadow_targets.max_per_day
//   ・比べの公平: off は本番の analyzeConversation の答え（その後の本番の処理の前）、on は同じ入口に同じ引数（並列の2本目・温めは外す）
//     ⚠ LLM の揺れは残る（同じ入力でも答えが割れることがある）＝1番では決めず、直近7日の数で判定（shadowVerdictOf）
import { after } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import { stagedOn, STAGE_OFF, loadSwitchStageCtx, runWithSwitchStage, BrainShadowPreflightStop, type SwitchStageCtx, type BrainShadowCtx } from "@/app/lib/switch-stage";
import { isTestOnlyConversation, YUMA_CONVERSATION_ID } from "@/app/lib/test-conversations";
import { isPostApplyStatus } from "@/app/lib/llm-alt-provider";
import { claudeUsageUsd, altUsageUsd } from "@/app/lib/llm-price";
import { actionCodeOf, pickShadowTarget, shadowBudgetStop, type ShadowTarget, type ShadowMetaLite } from "@/app/lib/brain-shadow";

export const brainShadowCompareOn = () => stagedOn("BRAIN_SHADOW_COMPARE", process.env, STAGE_OFF);
const TOTAL_TIMEOUT_MS = 150_000;

type AnalyzeArgs = [string, boolean, string | null, string | null, string, Record<string, unknown> | undefined];
const jstDayStartIso = () => { const j = new Date(Date.now() + 9 * 3600e3); return new Date(Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate()) - 9 * 3600e3).toISOString(); };

/** 本番の判断の後ろで1行: 影の比べを後ろに積む（待たない・失敗しても本番は変わらない） */
export function scheduleBrainShadow(o: { conversationId: string; convStatus: string | null; offMeta: unknown; args: AnalyzeArgs }): void {
  try {
    if (!brainShadowCompareOn()) return;
    if (!o.offMeta || isTestOnlyConversation(o.conversationId) || o.conversationId === YUMA_CONVERSATION_ID || isPostApplyStatus(o.convStatus)) return;
    const job = () => runBrainShadow(o).catch((e) => console.warn(JSON.stringify({ tag: "brain-shadow:failed", conv: o.conversationId.slice(0, 8), error: e instanceof Error ? e.message : String(e) })));
    try { after(job); } catch { void job(); }
  } catch { /* 影は本番を止めない */ }
}

async function todayState(): Promise<{ usd: number; count: Map<string, number> }> {
  const { data } = await supabase.from("shadow_brain_runs").select("switch_name, usd").gte("created_at", jstDayStartIso()).limit(2000);
  const count = new Map<string, number>(); let usd = 0;
  for (const r of (data ?? []) as Array<{ switch_name: string; usd: number | string | null }>) { usd += Number(r.usd ?? 0); count.set(r.switch_name, (count.get(r.switch_name) ?? 0) + 1); }
  return { usd, count };
}

/** その会話で、時刻の窓の中の LLM の費用（影の流れの分・llm_usage_logs は影でも書く） */
async function usdBetween(conversationId: string, fromIso: string, toIso: string): Promise<number> {
  const { data } = await supabase.from("llm_usage_logs").select("model, input_uncached, cache_read, cache_write, cache_write_5m, cache_write_1h, output_tokens, created_at")
    .eq("conversation_id", conversationId).gte("created_at", fromIso).lte("created_at", toIso).limit(200);
  return ((data ?? []) as Array<Record<string, unknown>>).reduce((a, r) => a + claudeUsageUsd(r as never) + altUsageUsd(r as never), 0);
}

async function runBrainShadow(o: { conversationId: string; convStatus: string | null; offMeta: unknown; args: AnalyzeArgs }): Promise<void> {
  const t0 = Date.now();
  const { data: tg } = await supabase.from("shadow_targets").select("switch_name, stage, priority, max_per_day, target_mark");
  const targets = (tg ?? []) as ShadowTarget[];
  if (!targets.length) return;
  const st = await todayState();
  if (shadowBudgetStop(st.usd)) { console.log(JSON.stringify({ tag: "brain-shadow:skip", why: "daily_cap", usd: st.usd })); return; }
  const base = await loadSwitchStageCtx(o.conversationId);
  // 段階で読むスイッチだけ（本番で既に on の直しは影にしない＝比べにならない）
  const target = pickShadowTarget(targets, st.count, (name) => !runWithSwitchStage(base, () => stagedOn(name)));
  if (!target) return;
  const off = o.offMeta as ShadowMetaLite & { analyzed_msg_ts?: string | null };
  const ctxOf = (shadow: BrainShadowCtx): SwitchStageCtx => ({ ...base, overrides: [...base.overrides.filter((r) => r.switch_name !== target.switch_name), { switch_name: target.switch_name, stage: "all", reason: "brain-shadow" }], shadow } as SwitchStageCtx);
  const { analyzeConversation } = await import("@/app/lib/brain-core");
  const [conv, urgent, status, pcId, source, opts] = o.args;
  // 並列の2本目・温めは外す（影で余計な呼び出しを作らない）
  const shadowOpts = { ...(opts ?? {}), cacheWarm: null, parallelSecond: undefined } as Parameters<typeof analyzeConversation>[5];
  const startedIso = new Date().toISOString();
  const row: Record<string, unknown> = { conversation_id: o.conversationId, analyzed_msg_ts: off?.analyzed_msg_ts ?? null, switch_name: target.switch_name,
    off_action: String(off?.action ?? "") || null, off_reply_mode: String(off?.reply_mode ?? "") || null, off_check_pattern: String((off as { check_pattern?: unknown })?.check_pattern ?? "") || null };
  const deadline = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), Math.max(1000, TOTAL_TIMEOUT_MS - (Date.now() - t0))))]);
  try {
    // ① 下見: on にしてブレインを呼ぶ前の材料の印だけ取る
    let marks: string[] = [];
    const pre: BrainShadowCtx = { readOnly: true, preflight: true };
    try {
      await deadline(runWithSwitchStage(ctxOf(pre), () => analyzeConversation(conv, urgent, status, pcId, source, shadowOpts)));
    } catch (e) {
      if (e instanceof BrainShadowPreflightStop) marks = e.marks; else if (!pre.marks) throw e;
    }
    // 途中で止めの例外が握られた時も、入れ物に残った印を読む。印の所まで来なかった（marks 無し）＝下見で分からない＝回さない
    if (!marks.length && pre.marks) marks = pre.marks;
    if (!pre.marks) { row.error = "preflight_not_reached"; return; }
    row.on_marks = marks;
    row.marked = target.target_mark ? marks.includes(target.target_mark) : marks.length > 0;
    if (!row.marked) { row.ms = Date.now() - t0; return; }
    // ② 材料が変わる番だけブレインまで（書き込みは送らない）
    const onMeta = await deadline(runWithSwitchStage(ctxOf({ readOnly: true, preflight: false }), () => analyzeConversation(conv, urgent, status, pcId, source, shadowOpts))) as ShadowMetaLite;
    row.on_action = String(onMeta?.action ?? "") || null;
    row.on_reply_mode = String(onMeta?.reply_mode ?? "") || null;
    row.on_check_pattern = String((onMeta as { check_pattern?: unknown })?.check_pattern ?? "") || null;
    row.differs = actionCodeOf(off) !== actionCodeOf(onMeta);
  } catch (e) {
    row.error = (e instanceof Error ? e.message : String(e)).slice(0, 200);
  } finally {
    row.ms = Date.now() - t0;
    try { row.usd = Math.round((await usdBetween(o.conversationId, startedIso, new Date().toISOString())) * 1e5) / 1e5; } catch { row.usd = 0; }
    const { error } = await supabase.from("shadow_brain_runs").insert(row);
    if (error) console.warn("[brain-shadow] 記録に失敗:", error.message);
    console.log(JSON.stringify({ tag: "brain-shadow", conv: o.conversationId.slice(0, 8), sw: target.switch_name, marked: row.marked ?? false, differs: row.differs ?? null, usd: row.usd, ms: row.ms, error: row.error ?? null }));
  }
}
