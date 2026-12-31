// scripts/lib/route-first-compare.ts — A8 道を先に決めてから、その道の中で地図の位置ごとに竹内さんの過去の一手を引く（台帳 #1726 A8・純関数・LLM 0・DB 0・本文なし・会話 id は頭8字）
//
// 2026-12-25 作業員W2（統括役 12/25 19:30・竹内さんの新しい決め「状況を把握→道（返信か AIX か）を決める→その道の中で地図の駅・分かれ道・場面ごとに
//   竹内さんの過去の一手を引く（AIX はボタン＋ピッカーまで）・決め打ちにしない・狭い鍵から広げる・直った数と壊れた数を両方数える」）:
//   理解の書面 ① 形＝分かれ道（道を決めてから、その道の枝の中だけで引く）。A1 は道を分けずに混ぜて引く。道の決め方3つは横に並べて比べる（順に行う手ではない）。
//   ② 前提: A1 と同じ番・同じ時間の分け（候補はその番より前・ほかの会話の番・行き先は窓が閉じた番）・同じ段（L3→L2→L1→L0→全体）・同じ最少（5）。
//      道の決め方 (a) 正しい道＝竹内さんの一手の道（上限）(b) 地図の駅の多さの道＝A1 の道の1つ目 (c) ブレインの実際の道＝見張りの番の brain_action（09/06〜・見張りの番だけ）。
//      ボタン＋ピッカーの粒は #1736 の turn-pickers.jsonl（ピッカーが分かる AIX の番だけ正解にする・記録なし／記録が空の番は分母から外す＝外れにしない・候補にも使わない）。
//   ③ 入れ物: rag-map-compare の EvalRec は粒が3つ・A0/A1 だけ→ここは RfRec（粒4つ・A1 と A8a/A8b/A8c）。A1 の道・ボタン・型の候補と行き先は compareRecords の物をそのまま使う（同じ物を2回作らない）。
//   ④ 言い直し: 先に「返信か AIX か」を決め、その道の中だけで同じ位置の竹内さんの一手を多い順に出す。道の当たり・返信の番の返信の型・AIX の番のボタン・ボタン＋ピッカーの
//      上位1〜4・行き先の Brier を A1 と同じ番で比べ、A1 で外れて A8 で当たった数（直った）と A1 で当たって A8 で外れた数（壊れた）を両方出す。
import { BACKOFF, DEFAULT_OPTS, GRAIN_OF, MAP_LEVELS, compareRecords, seededRandom, type CmpTurn, type CompareOpts, type MapLevel } from "./rag-map-compare";
import { OUTCOME_LABELS, OUTCOME_WINDOW_H, turnOutcomeOf, type Milestones, type OutcomeLabel, type TurnOutcome } from "./turn-outcomes";

export type RGrain = "path" | "button" | "kind" | "pick";
export const R_GRAINS: readonly RGrain[] = ["path", "button", "kind", "pick"];
export const R_GRAIN_NOTE: Readonly<Record<RGrain, string>> = { path: "道（返信か AIX）", button: "ボタン", kind: "返信の型と AIX の鍵", pick: "ボタン＋ピッカー" };
export type Decider = "a" | "b" | "c";
export const DECIDERS: readonly Decider[] = ["a", "b", "c"];
export type RMethod = "A1" | "A8a" | "A8b" | "A8c";
export const R_METHODS: readonly RMethod[] = ["A1", "A8a", "A8b", "A8c"];
export const R_METHOD_NOTE: Readonly<Record<RMethod, string>> = {
  A1: "地図の位置（道を分けずに混ぜて引く・#1726 の A1）",
  A8a: "道を先に（正しい道＝竹内さんの一手の道・上限）→その道の中で地図の位置",
  A8b: "道を先に（地図の駅の多さの道＝A1 の道の1つ目）→その道の中で地図の位置",
  A8c: "道を先に（ブレインの実際の道＝見張りの番だけ）→その道の中で地図の位置",
};
export type Path = "aix" | "reply";
export const pathOf = (act: string): Path => (String(act).startsWith("aix:") ? "aix" : "reply");
const other = (p: Path): Path => (p === "aix" ? "reply" : "aix");
/** ボタン＋ピッカーの粒: AIX の番は #1736 の鍵（分からなければ null）・返信の番は "reply" */
export const pickOf = (act: string, key: string | null | undefined): string | null => (String(act).startsWith("aix:") ? (key ? `aix:${key}` : null) : "reply");
export const turnKeyOf = (conv: string, at: string) => `${conv}|${at}`;

export type RfRec = {
  conv: string; at: string; station: string; scene: string;
  truth: Record<RGrain, string | null>;
  route: Partial<Record<Decider, Path>>;
  cand: Partial<Record<RMethod, Record<RGrain, string[]>>>;
  pred: Partial<Record<RMethod | "A0", Partial<Record<OutcomeLabel, number>>>>;
  y: TurnOutcome;
  /** A1・A8 が最初に使った段（無ければ G＝全体） */ level: Partial<Record<RMethod, MapLevel | "G">>;
};

const rankCounts = (xs: ReadonlyArray<string>): string[] => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([k]) => k);
};

/**
 * 番ごとの比べの行（純関数）。turns は竹内さんの番（scope=in だけ）。ext.pick＝番の鍵（会話の頭8字|at）→ #1736 のボタン＋ピッカーの鍵（分からなければ null）、
 * ext.brain＝番の鍵 → ブレインの実際の一手（"reply" か "aix:<種類>"）。数える番は A1（compareRecords）と同じ
 */
export function routeFirstRecords(turns: ReadonlyArray<CmpTurn>, ms: ReadonlyMap<string, Milestones>, snapshotMs: number, ext: { pick?: ReadonlyMap<string, string | null>; brain?: ReadonlyMap<string, string> } = {}, o: CompareOpts = DEFAULT_OPTS): RfRec[] {
  const H = 3_600_000;
  const base = new Map(compareRecords(turns, ms, snapshotMs, o).map((r) => [turnKeyOf(r.conv, r.at), r]));
  const xs = turns.filter((t) => t.act && Number.isFinite(Date.parse(t.at))).slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.n ?? 0) - (b.n ?? 0));
  const atMs = xs.map((t) => Date.parse(t.at));
  const keys = xs.map((t) => Object.fromEntries(BACKOFF.map((L) => [L, MAP_LEVELS[L](t)])) as Record<MapLevel, string>);
  const ys = xs.map((t) => turnOutcomeOf(t, ms.get(t.conv), snapshotMs));
  const acts = xs.map((t) => String(t.act));
  const paths = acts.map(pathOf);
  const picks = xs.map((t, i) => pickOf(acts[i], ext.pick?.get(turnKeyOf(t.conv, t.at)) ?? null));
  const grainOf = (g: RGrain, j: number): string | null => (g === "pick" ? picks[j] : GRAIN_OF[g](acts[j]));
  const out: RfRec[] = [];
  for (let i = 0; i < xs.length; i++) {
    const t = xs[i], tMs = atMs[i];
    const b = base.get(turnKeyOf(t.conv, t.at));
    if (!b) continue;
    const pastIdx: number[] = [];
    for (let j = 0; j < i; j++) if (atMs[j] < tMs && (!o.otherConvOnly || xs[j].conv !== t.conv)) pastIdx.push(j);
    const truth: Record<RGrain, string | null> = { path: GRAIN_OF.path(acts[i]), button: GRAIN_OF.button(acts[i]), kind: acts[i], pick: picks[i] };
    // ── A1 のボタン＋ピッカー（道を分けずに・A1 と同じ段の決め方＝その段の事例の数で決め、分かる鍵だけ並べる） ──
    const a1pick: string[] = [];
    for (const L of BACKOFF) {
      const m = pastIdx.filter((j) => keys[j][L] === keys[i][L]);
      if (m.length < o.minPast) continue;
      for (const c of rankCounts(m.map((j) => picks[j]).filter((x): x is string => !!x))) if (!a1pick.includes(c) && a1pick.length < 4) a1pick.push(c);
      if (a1pick.length >= 4) break;
    }
    for (const c of rankCounts(pastIdx.map((j) => picks[j]).filter((x): x is string => !!x))) if (!a1pick.includes(c) && a1pick.length < 4) a1pick.push(c);
    const cand: RfRec["cand"] = { A1: { path: b.cand.A1.path, button: b.cand.A1.button, kind: b.cand.A1.kind, pick: a1pick } };
    const pred: RfRec["pred"] = { A0: b.pred.A0, A1: b.pred.A1 };
    const level: RfRec["level"] = { A1: b.level };
    // ── 道の決め方 ──
    const route: RfRec["route"] = { a: pathOf(acts[i]), b: (b.cand.A1.path[0] as Path | undefined) ?? "reply" };
    const br = ext.brain?.get(turnKeyOf(t.conv, t.at));
    if (br) route.c = pathOf(br);
    for (const d of DECIDERS) {
      const R = route[d];
      if (!R) continue;
      const m8 = `A8${d}` as RMethod;
      const inR = pastIdx.filter((j) => paths[j] === R);
      const c8: Record<RGrain, string[]> = { path: [R, other(R)], button: [], kind: [], pick: [] };
      let lv: MapLevel | "G" = "G";
      const gs: RGrain[] = ["button", "kind", "pick"];
      for (const L of BACKOFF) {
        const m = inR.filter((j) => keys[j][L] === keys[i][L]);
        if (m.length < o.minPast) continue;
        if (lv === "G") lv = L;
        for (const g of gs) for (const c of rankCounts(m.map((j) => grainOf(g, j)).filter((x): x is string => !!x))) if (!c8[g].includes(c) && c8[g].length < 4) c8[g].push(c);
        if (gs.every((g) => c8[g].length >= 4)) break;
      }
      for (const g of gs) for (const c of rankCounts(inR.map((j) => grainOf(g, j)).filter((x): x is string => !!x))) if (!c8[g].includes(c) && c8[g].length < 4) c8[g].push(c);
      cand[m8] = c8;
      level[m8] = lv;
      // 行き先: その道の窓が閉じた番の割合へ縮める（道の中の事例が足りなければ全体の割合）
      const p8: Partial<Record<OutcomeLabel, number>> = {};
      for (const lab of OUTCOME_LABELS) {
        const W = OUTCOME_WINDOW_H[lab] * H;
        const res = pastIdx.filter((j) => atMs[j] + W <= tMs && ys[j][lab] !== null);
        if (res.length < o.minResolved) continue;
        const rate = (idx: number[]) => idx.reduce((s, j) => s + (ys[j][lab] ? 1 : 0), 0);
        const resR = res.filter((j) => paths[j] === R);
        const baseR = resR.length >= o.minResolved ? rate(resR) / resR.length : rate(res) / res.length;
        let p = baseR;
        for (const L of BACKOFF) {
          const m = resR.filter((j) => keys[j][L] === keys[i][L]);
          if (m.length < o.minPast) continue;
          p = (rate(m) + o.shrink * baseR) / (m.length + o.shrink);
          break;
        }
        p8[lab] = p;
      }
      pred[m8] = p8;
    }
    out.push({ conv: t.conv, at: t.at, station: t.station ?? "(駅なし)", scene: t.scene ?? "(場面なし)", truth, route, cand, pred, y: ys[i], level });
  }
  return out;
}

const pct1 = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
/** 番の切り分け（返信の番・AIX の番・ピッカーの分かる AIX の番） */
export const SUBSETS = {
  all: (r: RfRec) => true,
  reply: (r: RfRec) => r.truth.path === "reply",
  aix: (r: RfRec) => r.truth.path === "aix",
  aixPick: (r: RfRec) => r.truth.path === "aix" && !!r.truth.pick,
} as const;
export type Subset = keyof typeof SUBSETS;
/** 上位 k に入る割合（%）。正解が分からない粒・候補の無い引き方の番は数えない */
export function rfHitAt(recs: ReadonlyArray<RfRec>, m: RMethod, g: RGrain, k: number): number | null {
  const xs = recs.filter((r) => r.truth[g] && r.cand[m]);
  return pct1(xs.filter((r) => r.cand[m]![g].slice(0, k).includes(r.truth[g]!)).length, xs.length);
}
export function rfHitRow(recs: ReadonlyArray<RfRec>, m: RMethod, g: RGrain): Array<number | null> { return [1, 2, 3, 4].map((k) => rfHitAt(recs, m, g, k)); }
/** 道の当たり（決めた道が竹内さんの一手の道と同じ割合・決めた番だけ） */
export function routeHit(recs: ReadonlyArray<RfRec>, d: Decider): { n: number; pct: number | null } {
  const xs = recs.filter((r) => r.route[d]);
  return { n: xs.length, pct: pct1(xs.filter((r) => r.route[d] === r.truth.path).length, xs.length) };
}
/** A と B の直った（A で外れて B で当たった）と壊れた（A で当たって B で外れた） */
export function fixedBroken(recs: ReadonlyArray<RfRec>, mA: RMethod, mB: RMethod, g: RGrain, k: number): { n: number; fixed: number; broken: number } {
  const xs = recs.filter((r) => r.truth[g] && r.cand[mA] && r.cand[mB]);
  let fixed = 0, broken = 0;
  for (const r of xs) {
    const a = r.cand[mA]![g].slice(0, k).includes(r.truth[g]!), b = r.cand[mB]![g].slice(0, k).includes(r.truth[g]!);
    if (!a && b) fixed++;
    if (a && !b) broken++;
  }
  return { n: xs.length, fixed, broken };
}
/** 行き先の Brier（小さいほど良い）。全部の引き方の予測がそろう番だけ */
export function rfBrier(recs: ReadonlyArray<RfRec>, methods: ReadonlyArray<RMethod | "A0">): Record<OutcomeLabel, { n: number; base: number | null; by: Partial<Record<RMethod | "A0", number>> }> {
  const out = {} as Record<OutcomeLabel, { n: number; base: number | null; by: Partial<Record<RMethod | "A0", number>> }>;
  for (const lab of OUTCOME_LABELS) {
    const xs = recs.filter((r) => r.y[lab] !== null && methods.every((m) => r.pred[m]?.[lab] !== undefined));
    const by: Partial<Record<RMethod | "A0", number>> = {};
    for (const m of methods) if (xs.length) by[m] = Math.round((xs.reduce((s, r) => s + (r.pred[m]![lab]! - (r.y[lab] ? 1 : 0)) ** 2, 0) / xs.length) * 10000) / 10000;
    out[lab] = { n: xs.length, base: pct1(xs.filter((r) => r.y[lab]).length, xs.length), by };
  }
  return out;
}
/** 会話で束ねたブートストラップの 95%（B と A の差・点） */
export function rfDiffCI(recs: ReadonlyArray<RfRec>, mA: RMethod, mB: RMethod, g: RGrain, k: number, B = 1000, seed = 1225): { n: number; diff: number | null; lo: number | null; hi: number | null } {
  const xs = recs.filter((r) => r.truth[g] && r.cand[mA] && r.cand[mB]);
  const stat = (ys: ReadonlyArray<RfRec>) => { const a = rfHitAt(ys, mA, g, k), b = rfHitAt(ys, mB, g, k); return a === null || b === null ? null : b - a; };
  const d0 = stat(xs);
  const by = new Map<string, RfRec[]>();
  for (const r of xs) { if (!by.has(r.conv)) by.set(r.conv, []); by.get(r.conv)!.push(r); }
  const groups = [...by.values()];
  if (!groups.length) return { n: 0, diff: null, lo: null, hi: null };
  const rnd = seededRandom(seed);
  const vals: number[] = [];
  for (let b = 0; b < B; b++) {
    const ys: RfRec[] = [];
    for (let i = 0; i < groups.length; i++) ys.push(...groups[Math.floor(rnd() * groups.length)]);
    const v = stat(ys);
    if (v !== null && Number.isFinite(v)) vals.push(v);
  }
  vals.sort((a, b) => a - b);
  const q = (p: number) => (vals.length ? Math.round(vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * vals.length)))] * 10) / 10 : null);
  return { n: xs.length, diff: d0 === null ? null : Math.round(d0 * 10) / 10, lo: q(0.025), hi: q(0.975) };
}
