// scripts/lib/exam-spent-usd.ts — 試験の回の「使った額」の数え（回の上限 EXAM_MAX_USD・この依頼の費用・前を作った子の額）
//
// 2026-12-29 作業員W2（#2037・統括役 12/28「危ないのは 12/27 の少なめ（上限が効かない）の向き。どちらの数えが正しいかは DeepSeek 側の数で決めて」）:
//   道具の数え（録音の「新しく呼んだ $」＋判定）と記録（llm_usage_logs）がずれていた。正は記録（DeepSeek の残高の減りと合う・12/29 10:11 の4回で残高 −$0.07・
//   記録の混雑2倍ありが $0.0732）。ずれの訳のうち、ここで直すのは2つ:
//   (A) 判定（DeepSeek 直）の混雑2倍を試験の時計（元の番の曜日・時刻の仮の今）で決めていた → judgeCallUsd に本当の今を渡す
//   (C) 判定を2回数えていた: 判定の fetch も録音（llm-cassette・一番外の包み）を通るので「新しく呼んだ」にもう入っている（12/28 rs1893 の子 1: 録音の (名札なし) $0.1127・
//       判定 $0.1126）のに、回の上限・この依頼の費用・前を作った子の額は両方を足していた → 録音がある回は録音だけ・録音が無い回（LLM_CASSETTE=off）だけ判定を足す
import { altPriceOf, isDeepseekPeakAt } from "../../app/lib/llm-price";

/** 判定の答えの usage（DeepSeek の形） */
export type JudgeUsage = { prompt_cache_hit_tokens?: number; prompt_cache_miss_tokens?: number; completion_tokens?: number };

/** 判定の1回の額（$）。atMs は本当の今（exam-clock の realNow）を渡す。知らないモデル・usage 無しは 0 */
export function judgeCallUsd(model: string, usage: JudgeUsage | null | undefined, atMs: number): number {
  const pr = altPriceOf(model);
  if (!pr || !usage) return 0;
  const base = ((usage.prompt_cache_miss_tokens ?? 0) * pr.in + (usage.prompt_cache_hit_tokens ?? 0) * pr.read + (usage.completion_tokens ?? 0) * pr.out) / 1e6;
  return base * (pr.peakDouble && isDeepseekPeakAt(atMs) ? 2 : 1);
}

/** この回の使った額: 録音がある回は録音の「新しく呼んだ」（判定も入っている）・無い回は判定の数え。前を作った子の額を足す */
export function examSpentUsd(o: { cassetteRealUsd: number | null | undefined; judgeUsd: number; childUsd?: number | null }): number {
  const own = typeof o.cassetteRealUsd === "number" && Number.isFinite(o.cassetteRealUsd) ? o.cassetteRealUsd : o.judgeUsd;
  return own + (o.childUsd ?? 0);
}

/** 前を作った子の額（子の cost.json）: 録音の数え（total）があればそれだけ（判定も入っている）・無ければ判定の数え */
export function childSpentUsd(cost: { total?: { realUsd?: number } | null; judge?: { usd?: number } | null } | null | undefined): number {
  if (!cost) return 0;
  if (cost.total) return typeof cost.total.realUsd === "number" && Number.isFinite(cost.total.realUsd) ? cost.total.realUsd : 0;
  return typeof cost.judge?.usd === "number" && Number.isFinite(cost.judge.usd) ? cost.judge.usd : 0;
}
