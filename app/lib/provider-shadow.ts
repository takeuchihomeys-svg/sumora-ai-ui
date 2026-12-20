// app/lib/provider-shadow.ts — 本番の影の比べ: Claude に行くブレイン・書き手の呼び出しの一部を、裏で OpenAI にも投げて答えを記録だけ（送らない）
// 2026-11-29 作業員L（台帳 #670・竹内さん 11/29「本番のブレインと書き手もちゃんと分析して切り替えれるように・質高いまま切り替えれるように」
//   「これ今から優先してできないのか」・統括役の仕様）。替える前に測る（入口の統括の前例: 5番に1番を並べて本番の記録で比べ、一致 53% で替えなかった）。
//   ・既定 off。入り切りは段階で読む（rollout.stageOnNow("PROVIDER_SHADOW", 会話の id)＝本番の env を書けなくても rollout_overrides で yuma／pct／all に・
//     2026-11-29 統括役: Vercel の env は権限が無く書けない）。会話の入れ物の外（書き手の generate-reply）でも同じ答え＝表を1分の控えで読む口。本番の答え・下書き・お客様への送信は1字も変えない（裏で投げて結果を表 provider_shadow_logs に残すだけ）
//   ・選ぶ番: 会話の id の決まった計算で 1/N（PROVIDER_SHADOW_EVERY・既定 5）・名札はブレイン（brain_full／brain_fresh）と書き手（reply_generate）
//   ・費用の関所: 1日の上限（PROVIDER_SHADOW_DAILY_USD・既定 3）・今月の OpenAI の余地（OPENAI_MONTH_CREDIT_USD − 今月の使用）が
//     PROVIDER_SHADOW_MIN_LEFT_USD（既定 20）を切ったら止める。数えは5分の控え（毎回 DB を数えない）
//   ・お客様を待たせない: 本番の呼び出しの後ろで投げる（await しない）・時間切れ（60秒）は捨てる
//   ・使い方の表（provider-profile）を通る（callOpenAICompatible の中）。学習の共有は無効のまま（API の既定）
type Env = Record<string, string | undefined>;
const lower = (v: string | undefined) => (v ?? "").trim().toLowerCase();
/** 段階の答え（rollout.stageOnNow・env の PROVIDER_SHADOW も読む・既定 off） */
export async function providerShadowOnNow(conversationId: string | null): Promise<boolean> {
  try { return await (await import("./rollout")).stageOnNow("PROVIDER_SHADOW", conversationId); } catch { return false; }
}
/** env だけの答え（画面・試験の確かめ用） */
export const providerShadowOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => lower(env.PROVIDER_SHADOW) === "on";
// 2026-11-30 作業員L（統括役の決め）: 書き手の Claude の2回目の道（generate-reply の名札 reply_generate_claude）も測る
export const SHADOW_ROUTES: ReadonlySet<string> = new Set(["brain_full", "brain_fresh", "reply_generate", "reply_generate_claude"]);
/** 書き手の名札か（場面の表で書き手として数える） */
export const isWriterShadowAction = (a: string) => a === "reply_generate" || a === "reply_generate_claude";
/** 会話の id から 1/N を決まった計算で選ぶ（同じ会話はいつも同じ答え） */
export function shadowPicked(conversationId: string | null | undefined, every: number): boolean {
  if (!conversationId || every < 1) return false;
  let h = 0; for (const c of conversationId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % every === 0;
}
/** 2026-12-10 作業員F: 区切り（OPENAI_ALLOWANCE_FROM の日・毎月10日）の終わりと枠（readBudgetConfig）を持つ。無い古い返しは今まで通り（暦の月・OPENAI_MONTH_CREDIT_USD） */
export type ShadowBudget = { todayUsd: number; monthOpenaiUsd: number; periodEndMs?: number; allowanceUsd?: number; stopShare?: number; autoCapOn?: boolean };
/**
 * 2026-12-10 作業員F（竹内さん 12/10「10日で500ドル使うのが理想」・統括役の決め 3）: 影の1日の上限。区切りの終わりの5日前からは、
 *   残り（枠×止める割合−使用）÷残り日数 まで上げる（下限は PROVIDER_SHADOW_DAILY_USD・上限 $20）。PROVIDER_SHADOW_AUTO_CAP（段の口・既定 off）が on の時だけ。
 *   影だけの額＝本番の判断・お客様の文は動かない。枠×0.95 の歯止めと MIN_LEFT は別にそのまま効く
 */
export const SHADOW_AUTO_CAP_MAX_USD = 20;
export const SHADOW_AUTO_CAP_DAYS = 5;
export function shadowDailyCap(budget: ShadowBudget, env: Env, nowMs: number): number {
  const base = Number(env.PROVIDER_SHADOW_DAILY_USD ?? "") || 3;
  if (!budget.autoCapOn || !budget.periodEndMs || !budget.allowanceUsd) return base;
  const daysLeft = (budget.periodEndMs - nowMs) / 86_400_000;
  if (!(daysLeft > 0) || daysLeft > SHADOW_AUTO_CAP_DAYS) return base;
  const left = budget.allowanceUsd * (budget.stopShare ?? 0.95) - budget.monthOpenaiUsd;
  return Math.min(SHADOW_AUTO_CAP_MAX_USD, Math.max(base, left / Math.max(daysLeft, 1)));
}
/** 投げてよいか（純関数）。理由が返れば投げない */
export function shadowStopWhy(o: { routeName: string | null; conversationId: string | null; testMode: boolean; autoSend: boolean; on: boolean }, budget: ShadowBudget | null, env: Env = typeof process !== "undefined" ? process.env : {}, nowMs: number = Date.now()): string | null {
  if (!o.on) return "off";
  if (o.testMode) return "test_mode";
  if (!o.routeName || !SHADOW_ROUTES.has(o.routeName)) return "route";
  if (!shadowPicked(o.conversationId, Number(env.PROVIDER_SHADOW_EVERY ?? "") || 5)) return "not_picked";
  if (!budget) return "budget_unknown";
  const cap = shadowDailyCap(budget, env, nowMs);
  if (budget.todayUsd >= cap) return "daily_cap";
  const credit = budget.allowanceUsd ?? (Number(env.OPENAI_MONTH_CREDIT_USD ?? "") || 100);
  const minLeft = Number(env.PROVIDER_SHADOW_MIN_LEFT_USD ?? "") || 20;
  if (credit - budget.monthOpenaiUsd < minLeft) return "month_left";
  return null;
}
/** 影の名札（llm_usage_logs の action）＝元の名札＋":shadow" */
export const shadowActionOf = (routeName: string) => `${routeName}:shadow`;
