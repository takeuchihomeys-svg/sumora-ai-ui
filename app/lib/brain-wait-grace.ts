// app/lib/brain-wait-grace.ts — 画面で押した生成の前のブレインの待ち（打ち切りの後の猶予）
//
// 2026-12-10 作業員D（竹内さん 12/10 01:33・effba46a turn 22003）: 夜はバックの下書き・ブレインを後回しにする（brain:night-defer）ので、
//   スタッフが押した時にブレインを一から回す。25秒で打ち切り（ran:false・25001ms）→ brainMeta が空のまま（T3）書いて材料が落ちた。
//   ブレインの答えは打ち切りの約1秒後に出ていた。30日: 画面で押した番の T3 は 10/38（✨ 7/18）・自動の経路は 0/102。
//   BRAIN_BEFORE_GENERATE_GRACE（既定 off）: 打ち切りの後も同じブレインの答えを最大 graceMs だけ待つ（スタッフが押して待っている道だけ）。
import { stagedOn, STAGE_OFF } from "./switch-stage";

export const brainBeforeGenerateGraceOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) =>
  stagedOn("BRAIN_BEFORE_GENERATE_GRACE", env, STAGE_OFF);

export type BrainWaitResult = { ran: boolean; phase: "first" | "grace" | "timeout" };

/** p を firstMs 待ち、間に合わなければ（graceMs>0 の時だけ）同じ p をさらに graceMs 待つ。p が失敗した時は ran:false */
export async function raceBrainWithGrace(p: Promise<boolean>, firstMs: number, graceMs: number): Promise<BrainWaitResult> {
  const timer = (ms: number) => new Promise<"t">((r) => { const h = setTimeout(() => r("t"), ms); (h as { unref?: () => void }).unref?.(); });
  const safe = p.then((v) => v, () => false);
  const a = await Promise.race([safe, timer(firstMs)]);
  if (a !== "t") return { ran: a, phase: "first" };
  if (graceMs <= 0) return { ran: false, phase: "timeout" };
  const b = await Promise.race([safe, timer(graceMs)]);
  if (b !== "t") return { ran: b, phase: "grace" };
  return { ran: false, phase: "timeout" };
}
