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
