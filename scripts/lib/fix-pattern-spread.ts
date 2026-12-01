// scripts/lib/fix-pattern-spread.ts — 効いた直しの型を、まだ使っていない所へ広げる案（作業員D・2026-12-01・統括役の頼み・純関数・LLM/DB なし）
//   竹内さん 12/01「今ある土台やブレイン、仕組から更に強化できるように徹底的に強化していく仕組みを見つけて行っていく」。
//   11/23 の竹内さんの決定（KB 0f38f47f: 地図で行ったやり方＝土台→細分化→物差し→弱い所を自動で→統括につなぐ を他の分野でも）の実装。
//   ① 型の記録: 閉じた直し（domain-close の closed）ごとに、どの層（ブレインの材料／統括の入口／書き手）・どの分け方の軸（gap-subdivide の SplitAxis）・
//      どの土台（受け持ち表）・どんな渡し方（事実の1行／決まり）で、物差しがいくつからいくつに上がったか。台帳の行の題・スイッチ名から決まった語で当てる。
//   ② 広げる先: 地図の葉（試験の写しの駅ごと）のうち、その軸をまだ使っていない所（スイッチ名 <駅>_SPLIT_<軸> や手の表で使用済みを外す）
//   ③ 効きの見込み: その駅で同じ軸で分けると竹内さんの一手の一致がどれだけ上がるか（scoreAxes の gain・n）。見込みのある所だけ案に。
import { scoreAxes, AXIS_JA, type GapTurn, type SplitAxis } from "./gap-subdivide";
import { gapKeyOf, type Gap } from "./gap-types";

export type FixLayer = "ブレインの材料" | "統括の入口" | "書き手" | "不明";
export type FixPattern = {
  id: string; source: string; switchName: string | null; title: string;
  layer: FixLayer; axis: SplitAxis | null; foundation: string | null; delivery: "事実の1行" | "決まり" | "不明";
  gain: { metric: string; before: number | null; after: number | null } | null;
};
const AXIS_WORDS: ReadonlyArray<[SplitAxis, RegExp]> = [
  ["ours", /前の通|こちらの前|PREV_OURS|BRANCH_SPLIT|_OURS\b/i],
  ["prevAix", /直前の\s*AIX|PREV_AIX|_PREVAIX\b/i],
  ["cust", /お客様の通の種類|_CUST\b/i],
  ["substate", /駅の中の状態|SUBSTATE/i],
  ["gap", /返すまでの時間|_GAP\b/i],
  ["cands", /送れる候補|_CANDS\b/i],
  ["chase", /催促|_CHASE\b/i],
  ["deep", /深い質問|_DEEP\b/i],
];
export const axisOfText = (s: string): SplitAxis | null => AXIS_WORDS.find(([, re]) => re.test(s))?.[0] ?? null;
export function layerOfText(s: string, hasMark: boolean): FixLayer {
  if (/CONDUCTOR|INTAKE|入口|統括/.test(s)) return "統括の入口";
  if (/WRITER|書き手|COMPOSE/.test(s)) return "書き手";
  return hasMark ? "ブレインの材料" : "不明";
}
/** ① 閉じた直し → 型（純関数）。ownRows・duty は部品の表と受け持ち表（土台を当てる） */
export function patternOfClosed(o: { itemId: number; metric: string; before: number[]; after: number[]; switchName: string | null; title: string },
  ownRows: ReadonlyArray<{ key: string; name: string; mark: string | null }>, duty: ReadonlyArray<{ id: string; partKeys?: string[] }>): FixPattern {
  const s = `${o.switchName ?? ""} ${o.title}`;
  const own = o.switchName ? ownRows.find((r) => r.name.includes(o.switchName!)) : undefined;
  const foundation = own ? duty.find((d) => (d.partKeys ?? []).includes(own.key))?.id ?? null : null;
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  return { id: `#${o.itemId}`, source: "domain-close", switchName: o.switchName, title: o.title.slice(0, 80), layer: layerOfText(s, !!own?.mark), axis: axisOfText(s), foundation,
    delivery: /LINE|事実の1行/.test(s) ? "事実の1行" : /決まり|RULE/.test(s) ? "決まり" : "不明", gain: { metric: o.metric, before: avg(o.before), after: avg(o.after) } };
}
/** 手で足す型（閉じた記録がまだ無い時の種・出どころを必ず書く） */
export const SEED_PATTERNS: readonly FixPattern[] = [
  { id: "seed:ours-v4", source: "統括役の例（12/01）: こちらの前の通の種類 v4 で分けて 53→82%", switchName: "BRANCH_SPLIT_LINE", title: "分かれ道×こちらの前の通の種類で決まる組を事実の1行", layer: "ブレインの材料", axis: "ours", foundation: "route.path", delivery: "事実の1行", gain: { metric: "試験の写しの一手の一致（駅の中）", before: 53, after: 82 } },
];
/** 使用済みの「駅|軸」（スイッチ名 <駅>_SPLIT_<軸> と手の表） */
export const USED_BY_HAND: readonly string[] = ["分:brought_property|ours"]; // BRANCH_SPLIT_LINE（#752）
const AXIS_SLUG: Record<string, SplitAxis> = { OURS: "ours", PREVAIX: "prevAix", PREV_AIX: "prevAix", CUST: "cust", SUBSTATE: "substate", GAP: "gap", CANDS: "cands", CHASE: "chase", DEEP: "deep" };
export function usedStationAxes(switchNames: readonly string[], hand: readonly string[] = USED_BY_HAND): Set<string> {
  const out = new Set(hand);
  for (const n of switchNames) { const m = /^(.+)_SPLIT_([A-Z_]+)$/.exec(n); if (!m || !AXIS_SLUG[m[2]]) continue; out.add(`${m[1].toLowerCase()}|${AXIS_SLUG[m[2]]}`); }
  return out;
}
export type SpreadCandidate = { pattern: string; axis: SplitAxis; station: string; n: number; base: number; split: number; gain: number; topGroups: string };
/** ②③ 広げる先と効きの見込み（純関数）。minN 問以上・gain が minGain 以上の駅だけ */
export function spreadCandidates(ps: readonly FixPattern[], byStation: ReadonlyMap<string, readonly GapTurn[]>, used: ReadonlySet<string>, o: { minN?: number; minGain?: number } = {}): SpreadCandidate[] {
  const minN = o.minN ?? 8, minGain = o.minGain ?? 0.1, out: SpreadCandidate[] = [];
  for (const p of ps) {
    if (!p.axis) continue;
    for (const [st, ts] of byStation) {
      if (ts.length < minN) continue;
      const key = `${st.toLowerCase().replace(/^分:/, "分:")}|${p.axis}`, key2 = `${st.replace(/^分:/, "").toLowerCase()}|${p.axis}`;
      if (used.has(key) || used.has(key2) || used.has(`${st}|${p.axis}`)) continue;
      const sc = scoreAxes(ts, [p.axis])[0]; if (!sc || sc.gain < minGain) continue;
      out.push({ pattern: p.id, axis: p.axis, station: st, n: ts.length, base: sc.base, split: sc.split, gain: sc.gain, topGroups: sc.groups.filter((g) => g.share >= 0.7 && g.n >= 3).map((g) => `${g.value}→${g.top}（${Math.round(g.share * 100)}%・${g.n}）`).join("・") });
    }
  }
  return out.sort((a, b) => b.gain * Math.sqrt(b.n) - a.gain * Math.sqrt(a.n));
}
export function spreadGaps(cs: readonly SpreadCandidate[], day: string, max = 10): Gap[] {
  return cs.slice(0, max).map((c) => {
    const g = { source: "found_gap" as const, foundation: null, scene: null, station: c.station, cause: "unknown" as const, what: `効いた型を広げる: ${AXIS_JA[c.axis]}で分ける`, count: c.n, convs: [], examIds: [], firstSeen: day, lastSeen: day };
    return { ...g, key: gapKeyOf(g) };
  });
}
export function spreadMorningLine(ps: readonly FixPattern[], cs: readonly SpreadCandidate[]): string {
  const pct = (x: number) => Math.round(x * 100);
  return `- 効いた型を広げる案（型 ${ps.length}・案 ${cs.length}）${cs.length ? `: ${cs.slice(0, 3).map((c) => `${c.station}に「${AXIS_JA[c.axis]}」（${pct(c.base)}→${pct(c.split)}%・${c.n}問・型 ${c.pattern}）`).join("／")}` : ""}`;
}
