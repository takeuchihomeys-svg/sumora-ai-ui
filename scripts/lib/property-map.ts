// scripts/lib/property-map.ts — 物件の地図（お客様ごとの物件の葉と段・純関数・LLM/DB なし）
//
// 2026-12-01 作業員C（統括役の頼み・竹内さん「初めて良い・細分化して細かくつくってちゃんと連携できていくように」）:
//   お客様ごとに、こちらが送った物件・お客様が送ってきた物件を葉にし、どの物件が今どの段にあるか（送った→反応→確認の結果→見積→内覧の誘い→内覧決まり／見送り／募集終了）を持つ。
//   土台は今ある物件ごとの記録（app/lib/property-thread の resolvePropertyThreads＝送った資料の読み・オススメ・AIX の物件名・見積の記録・お客様の文）。決まった計算だけ。
//   葉ごとに数える物: 同じ物件の出し直し（送った・オススメが時間を空けて2回以上）・見送った物件の出し直し（見送りの後にこちらが送った・オススメした）。
//   物件の取り違え（ブレインが今の番の物件を違う物件にした）は試験の答案の current_property と正解（spec.property）の照らしから（scripts/audit-property-map.ts）。
import type { PropertyThreadState, PtRoom } from "../../app/lib/property-thread";

/** 段（前→後）。見送り・募集終了は途中で止まった段 */
export const PROPERTY_STAGES = ["sent", "reacted", "checked", "estimate", "viewing_offered", "viewing_set"] as const;
export type PropertyStage = typeof PROPERTY_STAGES[number] | "passed" | "ended";
export const PROPERTY_STAGE_JA: Record<PropertyStage, string> = {
  sent: "送った／持ち込み", reacted: "反応あり", checked: "空きの確認の結果", estimate: "見積を送った", viewing_offered: "内覧の誘い", viewing_set: "内覧が決まった", passed: "見送り", ended: "募集終了",
};
export type PropertyLeaf = {
  key: string; display: string; origin: "ours" | "customer" | null; stage: PropertyStage;
  /** こちらが送った・オススメした回数（1時間以内は1回） */
  sendCount: number;
  /** 同じ物件の出し直し（sendCount が2以上） */
  resent: boolean;
  /** 見送りの後にこちらが送った・オススメした */
  resentAfterPass: boolean;
};

const ORDER: Record<string, number> = { sent: 0, customer_shared: 0, recommended: 0, customer_ask: 1, photo_sent: 1, check_available: 2, check_vacating: 2, check_alternative: 2, staff_checking: 2, staff_result: 2, staff_negotiating: 2, estimate: 3, viewing_offered: 4, viewing_set: 5 };
const SEND_KINDS = new Set(["sent", "recommended"]);

/** 1つの物件の葉（events は時刻の順でなくてもよい） */
export function leafOf(r: PtRoom): PropertyLeaf {
  const ev = [...r.events].sort((a, b) => a.at.localeCompare(b.at));
  let best = 0;
  for (const e of ev) best = Math.max(best, ORDER[e.kind] ?? 0);
  const passAt = ev.find((e) => e.kind === "customer_ask" && e.topic === "ng")?.at ?? null;
  const endedAt = ev.find((e) => e.kind === "check_ended")?.at ?? null;
  // 送った回数: 1時間より近い送り（同じ AIX の画像と文など）は1回
  const sends = ev.filter((e) => SEND_KINDS.has(e.kind)).map((e) => Date.parse(e.at)).filter(Number.isFinite);
  let sendCount = 0, last = -Infinity;
  for (const t of sends) { if (t - last > 3600_000) sendCount++; last = t; }
  const resentAfterPass = !!passAt && ev.some((e) => SEND_KINDS.has(e.kind) && e.at > passAt && Date.parse(e.at) - Date.parse(passAt) > 0);
  const lastEv = ev[ev.length - 1];
  let stage: PropertyStage = PROPERTY_STAGES[best];
  if (endedAt && (!lastEv || lastEv.at <= endedAt || (ORDER[lastEv.kind] ?? 0) <= 2)) stage = "ended";
  else if (passAt && !ev.some((e) => e.at > passAt && (ORDER[e.kind] ?? 0) >= 4)) stage = "passed";
  return { key: r.key, display: r.names[0] ?? r.key, origin: r.origin ?? (r.sentByUs ? "ours" : null), stage, sendCount, resent: sendCount >= 2, resentAfterPass };
}

export type PropertyMap = { leaves: PropertyLeaf[]; byStage: Partial<Record<PropertyStage, number>>; resent: number; resentAfterPass: number };
/** お客様1人の物件の地図 */
export function propertyMapOf(s: PropertyThreadState): PropertyMap {
  const leaves = s.rooms.map(leafOf);
  const byStage: Partial<Record<PropertyStage, number>> = {};
  for (const l of leaves) byStage[l.stage] = (byStage[l.stage] ?? 0) + 1;
  return { leaves, byStage, resent: leaves.filter((l) => l.resent).length, resentAfterPass: leaves.filter((l) => l.resentAfterPass).length };
}

/** 取り違えの葉: 正解の物件の葉の段（無ければ "none"）ごとに数える */
export function mixupStageOf(leaves: ReadonlyArray<PropertyLeaf>, expected: string, same: (a: string, b: string) => boolean): PropertyStage | "none" {
  const l = leaves.find((x) => same(expected, x.display) || same(expected, x.key));
  return l ? l.stage : "none";
}
