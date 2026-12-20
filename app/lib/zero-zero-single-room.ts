// app/lib/zero-zero-single-room.ts — 1K・ワンルームだけを探す方には、敷礼0の物件の点を高くする（AIX ツールの採点だけ・拡張は今まで通り）
//   2026-12-10 作業員F（竹内さんの決め 12/10「敷金礼金0なら点数（ポイント）を高くする型・点数が上がれば AIX ツールの部分で判断できればよい・拡張ツールは今まで通り」）
//   90日の実物（🌟の送った物件のうち敷礼0の割合・お客様の型ごと）:
//     1K/1R だけの方: 初期費用を書いた 42.1%（159件）・書いていない 50.9%（53件）
//     それ以外の方:   書いた 31.1%（238件）・書いていない 24.6%（391件）
//   → 1K/1R だけの方は書いていなくても、書いた方と同じかそれ以上に敷礼0を選んで送っている。
//     書いていない 1K/1R の方の敷礼0を、送った物件から推した方と同じ +14（ZERO_ZERO_SINGLE_ROOM）にする（+8 → +14）。
//     加点だけ。敷礼0でない物件の減点・保留はしない（書いていない方に「抑えたい」を押し付けない）。
//   スイッチ ZERO_ZERO_SINGLE_ROOM（既定 off）
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const ZERO_ZERO_SINGLE_ROOM = "ZERO_ZERO_SINGLE_ROOM";
export const zeroZeroSingleRoomOn = (env?: Env) => stagedOnGlobal("ZERO_ZERO_SINGLE_ROOM", env); // 名前は文字列で直書き（stage-coverage の点検が読める形・12/10 作業員F）

const SINGLE_ROOM_PLANS = new Set(["1R", "1K"]);

/** 希望の間取り（本命）が 1R・1K だけか（「も可」の型に広い物があれば外す） */
export function singleRoomOnly(want: { any?: boolean; plans?: ReadonlyArray<string>; alt?: ReadonlyArray<string> } | null | undefined): boolean {
  if (!want || want.any) return false;
  const plans = want.plans ?? [];
  if (!plans.length) return false;
  if (!plans.every((p) => SINGLE_ROOM_PLANS.has(String(p).toUpperCase()))) return false;
  return (want.alt ?? []).every((p) => SINGLE_ROOM_PLANS.has(String(p).toUpperCase()));
}

export type ZeroZeroCode = "ZERO_ZERO" | "ZERO_ZERO_INFERRED" | "ZERO_ZERO_MATCH" | "ZERO_ZERO_SINGLE_ROOM";

/** 敷礼0の物件の札（書いた方 MATCH +20・送った物件から推した方 INFERRED +14・1K/1R だけの方 SINGLE_ROOM +14・それ以外 +8） */
export function zeroZeroCodeFor(p: { wantsLowInitialCost: boolean; lowInitialCostSource: "form" | "history" | "none"; floorPlanWant?: Parameters<typeof singleRoomOnly>[0] }, env?: Env): ZeroZeroCode {
  if (p.wantsLowInitialCost) return p.lowInitialCostSource === "history" ? "ZERO_ZERO_INFERRED" : "ZERO_ZERO_MATCH";
  if (zeroZeroSingleRoomOn(env) && singleRoomOnly(p.floorPlanWant)) return "ZERO_ZERO_SINGLE_ROOM";
  return "ZERO_ZERO";
}
