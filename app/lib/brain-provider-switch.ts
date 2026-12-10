// app/lib/brain-provider-switch.ts — 本番のブレイン（brain_fresh／brain_full）を OpenAI に切り替えるスイッチ（作業員L・2026-12-01・純関数・既定 off）
//   竹内さん 12/01 22:50「（返信じゃなくて）ブレインのところをオープンAIにスイッチできるように」・22:55「とりあえず月 $200 で」＝11/25 の案A（本番のブレインは Claude のまま）を上書き。
//   今すぐ on にはしない。切り替えは rollout_overrides の行だけ（出し直しなし）:
//     BRAIN_PROVIDER_OPENAI（全体・off|pct:N|all・pct は会話 id で固定＝同じ会話の中で替わらない＝rollout.stageOnNow）
//     PROVIDER_SCENE:brain:<場面>（場面ごと・前からの provider-scene-route＝PROVIDER_SCENE_TABLE が on の時）
//   歯止め:
//     ・OpenAI の使用額が枠（OPENAI_ALLOWANCE_FROM_USD・今は $200）×止める割合（0.95）に届いたら Claude に戻す（今の split の決まりと同じ）。使用額が読めない時も Claude
//     ・失敗・時間切れは Claude に戻す（fallbackToClaude）・DeepSeek には決して回さない（相手は OpenAI の宛先だけ）
//     ・自動返信の番は別の名前 BRAIN_PROVIDER_OPENAI_AUTO_SEND（既定 off＝Claude のまま）が on の時だけ
//     ・モデルは表の gpt-6.2-sol（替えは env BRAIN_OPENAI_MODEL）
//     ・使用量の記録は名札（brain_fresh／brain_full）とモデル（gpt-…）で見分けられる（llm_usage_logs）
export const BRAIN_PROVIDER_OPENAI = "BRAIN_PROVIDER_OPENAI";
export const BRAIN_PROVIDER_OPENAI_AUTO_SEND = "BRAIN_PROVIDER_OPENAI_AUTO_SEND";
export const BRAIN_OPENAI_MODEL_DEFAULT = "gpt-6.2-sol";
export const isBrainRouteName = (r: string | null | undefined) => r === "brain_fresh" || r === "brain_full";

export type BrainProviderPick = { openai: boolean; model: string | null; why: string };
/** 振り分け（純関数）。on＝全体のスイッチか場面の行のどちらかが on（呼ぶ側が段階で読む） */
export function brainProviderPick(i: {
  routeName: string | null | undefined; on: boolean; autoSend: boolean; autoSendOn: boolean;
  openaiUsd: number | null; allowanceUsd: number; stopShare: number; model?: string | null;
}): BrainProviderPick {
  const claude = (why: string): BrainProviderPick => ({ openai: false, model: null, why });
  if (!isBrainRouteName(i.routeName)) return claude("ブレインの名札でない");
  if (!i.on) return claude("スイッチが off（この会話は段の外）");
  if (i.autoSend && !i.autoSendOn) return claude("自動返信の番（BRAIN_PROVIDER_OPENAI_AUTO_SEND=off）");
  if (i.openaiUsd == null || !Number.isFinite(i.openaiUsd)) return claude("OpenAI の使用額が読めない");
  const stopAt = i.allowanceUsd * i.stopShare;
  if (i.openaiUsd >= stopAt) return claude(`OpenAI の使用額 ${i.openaiUsd.toFixed(2)} ≥ 枠 ${i.allowanceUsd}×${i.stopShare}（Claude に戻す）`);
  return { openai: true, model: (i.model ?? "").trim() || BRAIN_OPENAI_MODEL_DEFAULT, why: `OpenAI ${i.openaiUsd.toFixed(2)}／${i.allowanceUsd}` };
}

/** 朝の1枚: ブレインを全部 OpenAI にした時の月の見込み（本番の回数×値段）と、今の他の係の OpenAI の分を合わせて枠に収まるか（純関数） */
export function brainOpenaiForecastLine(i: {
  brainCallsPerDay: number; avgIn: number; avgCacheRead: number; avgOut: number;
  price: { in: number; read: number; out: number }; otherOpenaiMonthUsd: number; allowanceUsd: number; days?: number;
}): { brainMonthUsd: number; totalUsd: number; fits: boolean; line: string } {
  const days = i.days ?? 30;
  const perCall = (i.avgIn * i.price.in + i.avgCacheRead * i.price.read + i.avgOut * i.price.out) / 1e6;
  const brainMonthUsd = Math.round(perCall * i.brainCallsPerDay * days * 100) / 100;
  const totalUsd = Math.round((brainMonthUsd + i.otherOpenaiMonthUsd) * 100) / 100;
  const fits = totalUsd <= i.allowanceUsd;
  const line = `- ブレインを全部 OpenAI にした時の月の見込み: ブレイン $${brainMonthUsd.toFixed(2)}（1日 ${Math.round(i.brainCallsPerDay)}回×1回 $${perCall.toFixed(3)}）＋今の統括・最終チェック・学び等 $${i.otherOpenaiMonthUsd.toFixed(2)}＝$${totalUsd.toFixed(2)}／枠 $${i.allowanceUsd}（${fits ? "収まる" : "⚠ 越える"}・BRAIN_PROVIDER_OPENAI は既定 off）`;
  return { brainMonthUsd, totalUsd, fits, line };
}

// ── 2026-12-10 作業員F（竹内さん 12/10「ブレインのところちゃんとスイッチの機能はあるのか。アンソロピックのAPIつかったらスイッチできるように。特典で毎月おさえれるように」・統括役の頼み）──
//   BRAIN_BUDGET_AUTO_OPENAI（段の口・既定 off）: Claude の区切り（毎月10日 JST〜・特典の入る日）の使用額が線（BRAIN_BUDGET_CLAUDE_LINE_USD・既定 190＝特典 $200 の手前）に
//   届いたら、本番のブレイン（brain_fresh／brain_full）も OpenAI へ。BRAIN_PROVIDER_OPENAI（手で段を上げる）とは別の歯止め＝特典を使い切った後の行き先。
//   ・場面を絞る: BRAIN_BUDGET_AUTO_SCENES（場面の名前の並び・空＝全部の場面）。影の比べ（PROVIDER_SHADOW）で質の良かった場面だけを入れる想定
//   ・OpenAI の枠×0.95 で Claude に戻す・失敗は Claude に戻す・DeepSeek に回さない・自動返信の番は BRAIN_PROVIDER_OPENAI_AUTO_SEND のまま（brainProviderPick が見る）
//   ・Claude の使用額が読めない時は Claude のまま（回さない）
export const BRAIN_BUDGET_CLAUDE_LINE_DEFAULT = 190;
export function brainBudgetLineUsd(env: Record<string, string | undefined>): number {
  const n = Number(String(env.BRAIN_BUDGET_CLAUDE_LINE_USD ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : BRAIN_BUDGET_CLAUDE_LINE_DEFAULT;
}
export function brainBudgetScenes(env: Record<string, string | undefined>): string[] {
  return String(env.BRAIN_BUDGET_AUTO_SCENES ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}
/** 線を超えたので OpenAI に回してよいか（純関数・スイッチと線と場面だけ。枠・自動返信は brainProviderPick が見る） */
export function brainBudgetAutoPick(i: { routeName: string | null | undefined; on: boolean; claudeSpendUsd: number | null; lineUsd: number; scene?: string | null; scenes?: readonly string[] }): { go: boolean; why: string } {
  if (!isBrainRouteName(i.routeName)) return { go: false, why: "ブレインの名札でない" };
  if (!i.on) return { go: false, why: "BRAIN_BUDGET_AUTO_OPENAI が off（段の外）" };
  if (i.claudeSpendUsd == null || !Number.isFinite(i.claudeSpendUsd)) return { go: false, why: "Claude の使用額が読めない（Claude のまま）" };
  if (i.claudeSpendUsd < i.lineUsd) return { go: false, why: `Claude ${i.claudeSpendUsd.toFixed(2)} < 線 ${i.lineUsd}` };
  const scenes = i.scenes ?? [];
  if (scenes.length && !scenes.includes(String(i.scene ?? ""))) return { go: false, why: `場面 ${i.scene ?? "（無し）"} は回す場面の外` };
  return { go: true, why: `Claude ${i.claudeSpendUsd.toFixed(2)} ≥ 線 ${i.lineUsd}${scenes.length ? `・場面 ${i.scene}` : ""}` };
}
/** 朝の1枚: Claude の区切りの使用額・1日の平均・線に届く見込みの日（純関数・JST の日付） */
export function claudeLineMorning(i: { spendUsd: number; periodStartMs: number; nowMs: number; lineUsd: number; creditUsd: number; autoOn?: boolean }): { avgPerDay: number; reachDate: string | null; line: string } {
  const days = Math.max((i.nowMs - i.periodStartMs) / 86_400_000, 1 / 24);
  const avg = i.spendUsd / days;
  const jst = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
  const reachMs = i.spendUsd >= i.lineUsd ? i.nowMs : avg > 0 ? i.nowMs + ((i.lineUsd - i.spendUsd) / avg) * 86_400_000 : null;
  const reachDate = reachMs == null ? null : jst(reachMs);
  const line = `- Claude の区切り（${jst(i.periodStartMs)}〜）: $${i.spendUsd.toFixed(2)}／特典 $${i.creditUsd}・1日 $${avg.toFixed(2)}・線 $${i.lineUsd} ${i.spendUsd >= i.lineUsd ? "に届いた" : reachDate ? `に届く見込み ${reachDate}` : "に届く見込みなし"}（ブレインの自動の切り替え BRAIN_BUDGET_AUTO_OPENAI ${i.autoOn ? "on" : "off"}）`;
  return { avgPerDay: Math.round(avg * 100) / 100, reachDate, line };
}
/** 朝の1枚: OpenAI の区切りの残り・残り日数・1日あたり使ってよい額（枠×止める割合まで）と今のペース（純関数） */
export function openaiPaceMorning(i: { spendUsd: number; allowanceUsd: number; stopShare: number; periodEndMs: number; nowMs: number; recentPerDay: number }): { leftUsd: number; daysLeft: number; allowedPerDay: number; line: string } {
  const leftUsd = Math.max(0, i.allowanceUsd * i.stopShare - i.spendUsd);
  const daysLeft = Math.max((i.periodEndMs - i.nowMs) / 86_400_000, 1 / 24);
  const allowed = leftUsd / daysLeft;
  const line = `- OpenAI の区切りの残り $${leftUsd.toFixed(2)}（枠 $${i.allowanceUsd}×${i.stopShare}−使用 $${i.spendUsd.toFixed(2)}）・残り ${daysLeft.toFixed(1)}日・1日 $${allowed.toFixed(2)} 使ってよい／直近のペース 1日 $${i.recentPerDay.toFixed(2)}（${i.recentPerDay < allowed ? `$${(allowed - i.recentPerDay).toFixed(2)} 余る向き` : "使い切る向き"}）`;
  return { leftUsd: Math.round(leftUsd * 100) / 100, daysLeft: Math.round(daysLeft * 10) / 10, allowedPerDay: Math.round(allowed * 100) / 100, line };
}
