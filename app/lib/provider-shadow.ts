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
/**
 * 2026-12-25 W1（#1677 ②・統括役 12/24 夜「OpenAI が線に近づいた時に止める順は、裏の比べ→試験→本番（本番は最後まで残す）」）:
 *   本番の OpenAI は 枠×止める割合（既定 0.95＝枠 $500 で $475）で Claude に戻る。前の影は「余地が $20 を切ったら」（$480）で止まり、本番より後まで残っていた。
 *   影は本番の線から SHADOW_STOP_GAP_SHARE（既定 0.10＝$50）手前で止める（$425）。試験の線はその間（#1679 の設計・OPENAI_STOP_ORDER_GAPS）。
 *   変える: env PROVIDER_SHADOW_STOP_GAP（0〜0.5 の割合）。枠を持たない古い返し（allowanceUsd なし）は今まで通り month_left だけ
 */
export const SHADOW_STOP_GAP_SHARE = 0.10;
export function shadowOpenaiStopAtUsd(budget: Pick<ShadowBudget, "allowanceUsd" | "stopShare">, env: Env = typeof process !== "undefined" ? process.env : {}): number | null {
  if (!budget.allowanceUsd || !(budget.allowanceUsd > 0)) return null;
  const raw = (env.PROVIDER_SHADOW_STOP_GAP ?? "").trim();
  const g = raw && Number.isFinite(Number(raw)) && Number(raw) >= 0 && Number(raw) <= 0.5 ? Number(raw) : SHADOW_STOP_GAP_SHARE;
  return budget.allowanceUsd * Math.max(0, (budget.stopShare ?? 0.95) - g);
}
export function shadowDailyCap(budget: ShadowBudget, env: Env, nowMs: number): number {
  const base = Number(env.PROVIDER_SHADOW_DAILY_USD ?? "") || 3;
  if (!budget.autoCapOn || !budget.periodEndMs || !budget.allowanceUsd) return base;
  const daysLeft = (budget.periodEndMs - nowMs) / 86_400_000;
  if (!(daysLeft > 0) || daysLeft > SHADOW_AUTO_CAP_DAYS) return base;
  // 2026-12-25 W1（#1677 ②）: 寄せる額は影の止まる線まで（本番の線まで使う計画にしない＝止める順を守る）
  const left = (shadowOpenaiStopAtUsd(budget, env) ?? budget.allowanceUsd * (budget.stopShare ?? 0.95)) - budget.monthOpenaiUsd;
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
  const stopAt = shadowOpenaiStopAtUsd(budget, env);
  if (stopAt != null && budget.monthOpenaiUsd >= stopAt) return "openai_line"; // 2026-12-25 W1: 本番より先に止める（止める順 裏の比べ→試験→本番）
  const credit = budget.allowanceUsd ?? (Number(env.OPENAI_MONTH_CREDIT_USD ?? "") || 100);
  const minLeft = Number(env.PROVIDER_SHADOW_MIN_LEFT_USD ?? "") || 20;
  if (credit - budget.monthOpenaiUsd < minLeft) return "month_left";
  return null;
}
/**
 * 2026-12-25 W1（台帳 #1677 ②・統括役 12/24 夜）: 影の1回の usage と $（純関数）。
 *   影は読み切りの形（stream:false）で OpenAI に投げるが、callOpenAICompatible は onUsage を1文字ずつの形の時だけ呼ぶ。
 *   12/10〜24 は影 1,028回（provider_shadow_logs）の費用が1行も残らず（llm_usage_logs の :shadow 0・usd 全部 0）、
 *   1日の上限（daily_cap＝provider_shadow_logs.usd の合計）と今月の OpenAI の数えが影を1円も数えていなかった。影の道はここで応答の usage を読む
 *   j＝fromOpenAIResponse の形（Anthropic の形: input_tokens＝キャッシュに当たらない入力・cache_read_input_tokens＝当たった入力・output_tokens）
 */
export type ShadowUsage = { input_tokens: number; output_tokens: number; cache_read_input_tokens: number };
export const SHADOW_ZERO_USAGE: ShadowUsage = Object.freeze({ input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 });
export function shadowUsageOf(j: unknown): ShadowUsage {
  const u = (j && typeof j === "object" ? (j as { usage?: unknown }).usage : null) as Record<string, unknown> | null | undefined;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
  return { input_tokens: n(u?.input_tokens), output_tokens: n(u?.output_tokens), cache_read_input_tokens: n(u?.cache_read_input_tokens) };
}
/** 影の1回の $。単価（llm-price.altPriceOf の答え）を受け取る＝純関数のまま。単価が無い型は 0 */
export function shadowUsdOf(u: ShadowUsage, price: { in: number; read: number; out: number } | null | undefined): number {
  if (!price) return 0;
  return (u.input_tokens * price.in + u.cache_read_input_tokens * price.read + u.output_tokens * price.out) / 1e6;
}
/** 影の名札（llm_usage_logs の action）＝元の名札＋":shadow" */
export const shadowActionOf = (routeName: string) => `${routeName}:shadow`;
