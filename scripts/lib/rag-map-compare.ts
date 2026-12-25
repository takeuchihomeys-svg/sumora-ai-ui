// scripts/lib/rag-map-compare.ts — 統括の判断の引き方の比べ（台帳 #1726・純関数・LLM 0・DB 0・本文なし・会話 id は出さない）
//
// 2026-12-25 作業員W2（統括役 12/25 10時すぎ・竹内さん「統括の判断のところちゃんとRAGだけというか ちゃんと地図もたせてRAGするとどうなる
//   ここ細部にこだわって 一番質上がる最善の方法を徹底的にみつける AIXブレインによるれんけいしたRAGと地図の連携」）:
//   引き方 A0 引かない（その番より前の竹内さんの番の全体の多さ）／A1 地図の位置（駅＋分かれ道＋場面＋合図→少なければ上の段へ戻す）。
//   A2〜A7（文の近さ・手元の材料・AIX の辞書・点数を混ぜる・決定の版）は埋め込みが要る＝夜に別の口で足す（ここは同じ物差しの器）。
//   物差し: (1) 次の一手が上位1〜4に入る割合（粒＝道・ボタン・返信の型。ボタン＋ピッカーは表に無い＝作り直しで足す）
//           (2) 行き先の予測の Brier（turn-outcomes の印・引いた事例の「その後」の割合を予測に・A0＝いつも同じ割合と比べる）
//           (3) 駅・場面・書き手の確かさ・印の揺れごと／会話で束ねたブートストラップの幅 (4) 外れの型
//   時間で分ける: 候補はその番より前の番だけ。行き先の割合は、その番の時刻までに窓が閉じた番だけ（先の結末を覗かない）
import { OUTCOME_LABELS, OUTCOME_WINDOW_H, labelNoiseOf, nearActsOf, turnOutcomeOf, type LabelNoise, type Milestones, type OutcomeLabel, type OutcomeTurn, type TurnOutcome } from "./turn-outcomes";

export type CmpTurn = OutcomeTurn & { station?: string | null; branch?: string | null; scene?: string | null; signal?: string[] | null; aim?: string[] | null; scope?: string | null };
export type Grain = "path" | "button" | "kind";
export const GRAINS: readonly Grain[] = ["path", "button", "kind"];
export const GRAIN_OF: Readonly<Record<Grain, (act: string) => string>> = {
  path: (a) => (a.startsWith("aix:") ? "aix" : "reply"),
  button: (a) => (a.startsWith("aix:") ? a : "reply"),
  kind: (a) => a,
};
export const GRAIN_NOTE: Readonly<Record<Grain, string>> = { path: "道（返信か AIX）", button: "ボタン（AIX の鍵・返信は1つ）", kind: "返信の型（約束・答え・誘い…）と AIX の鍵" };
export type Method = "A0" | "A1";
export const METHODS: readonly Method[] = ["A0", "A1"];

const sigKey = (t: CmpTurn) => (t.signal ?? []).filter((s) => s !== "その他").slice().sort().join("+") || "-";
/** 地図の位置の段（細かい→粗い）。足りなければ上の段へ戻す */
export const MAP_LEVELS = {
  L3: (t: CmpTurn) => `${t.station ?? "-"}|${t.branch ?? "-"}|${t.scene ?? "-"}|${sigKey(t)}`,
  L2: (t: CmpTurn) => `${t.station ?? "-"}|${t.branch ?? "-"}|${t.scene ?? "-"}`,
  L1: (t: CmpTurn) => `${t.station ?? "-"}|${t.scene ?? "-"}`,
  L0: (t: CmpTurn) => `${t.station ?? "-"}`,
} as const;
export type MapLevel = keyof typeof MAP_LEVELS;
export const BACKOFF: readonly MapLevel[] = ["L3", "L2", "L1", "L0"];

export type CompareOpts = {
  /** 同じ会話の前の番を引かない（流れは別に渡る＝他の会話の事例の効きを測る） */ otherConvOnly: boolean;
  /** 段を使う最少の事例の数 */ minPast: number;
  /** 行き先の割合の縮め（全体の割合へ m 件ぶん寄せる） */ shrink: number;
  /** 前に何番あれば数え始めるか（最初の番は事例が無い） */ warmup: number;
  /** 行き先の割合を出す最少の「窓が閉じた番」の数 */ minResolved: number;
};
export const DEFAULT_OPTS: CompareOpts = { otherConvOnly: true, minPast: 5, shrink: 5, warmup: 100, minResolved: 30 };

export type EvalRec = {
  conv: string; at: string; station: string; scene: string; writerSrc: string; noise: LabelNoise[]; aim: string[];
  level: MapLevel | "G";
  truth: Record<Grain, string>;
  cand: Record<Method, Record<Grain, string[]>>;
  pred: Record<Method, Partial<Record<OutcomeLabel, number>>>;
  y: TurnOutcome;
  near: { next: string[]; prev: string[] };
  /** 2026-12-25 W2（#1721 当てはめの輪の P2 の材料）: A1 が最初に使った段の事例の数と、竹内さんの一手（返信の型の粒）の割合の上位5つ（無い段は全体の事例） */
  cases?: { level: MapLevel | "G"; n: number; top: Array<{ act: string; share: number }> };
};

const countSorted = (xs: ReadonlyArray<string>): Array<[string, number]> => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
};
const rankCounts = (xs: ReadonlyArray<string>): string[] => countSorted(xs).map(([k]) => k);
/** 割合の上位 k（小数3桁） */
export const shareTop = (xs: ReadonlyArray<string>, k = 5): Array<{ act: string; share: number }> => countSorted(xs).slice(0, k).map(([act, c]) => ({ act, share: Math.round((c / Math.max(1, xs.length)) * 1000) / 1000 }));

/** 番ごとの比べの行（純関数）。turns は竹内さんの番（scope=in だけを渡す）・ms は会話ごとの節目・snapshotMs は表を作った時刻 */
export function compareRecords(turns: ReadonlyArray<CmpTurn>, ms: ReadonlyMap<string, Milestones>, snapshotMs: number, o: CompareOpts = DEFAULT_OPTS): EvalRec[] {
  const H = 3_600_000;
  const xs = turns.filter((t) => t.act && Number.isFinite(Date.parse(t.at))).slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.n ?? 0) - (b.n ?? 0));
  const atMs = xs.map((t) => Date.parse(t.at));
  const keys = xs.map((t) => Object.fromEntries(BACKOFF.map((L) => [L, MAP_LEVELS[L](t)])) as Record<MapLevel, string>);
  const ys = xs.map((t) => turnOutcomeOf(t, ms.get(t.conv), snapshotMs));
  const byConv = new Map<string, CmpTurn[]>();
  for (const t of xs) { if (!byConv.has(t.conv)) byConv.set(t.conv, []); byConv.get(t.conv)!.push(t); }
  const out: EvalRec[] = [];
  for (let i = 0; i < xs.length; i++) {
    const t = xs[i], tMs = atMs[i];
    const pastIdx: number[] = [];
    for (let j = 0; j < i; j++) if (atMs[j] < tMs && (!o.otherConvOnly || xs[j].conv !== t.conv)) pastIdx.push(j);
    let allPast = 0; for (let j = 0; j < i; j++) if (atMs[j] < tMs) allPast++;
    if (allPast < o.warmup || !pastIdx.length) continue;
    const act = String(t.act);
    const truth = Object.fromEntries(GRAINS.map((g) => [g, GRAIN_OF[g](act)])) as Record<Grain, string>;
    // ── 候補 ──
    const globalRank = Object.fromEntries(GRAINS.map((g) => [g, rankCounts(pastIdx.map((j) => GRAIN_OF[g](String(xs[j].act))))])) as Record<Grain, string[]>;
    let level: MapLevel | "G" = "G";
    let cases: NonNullable<EvalRec["cases"]> | null = null;
    const a1 = Object.fromEntries(GRAINS.map((g) => [g, [] as string[]])) as Record<Grain, string[]>;
    for (const L of BACKOFF) {
      const m = pastIdx.filter((j) => keys[j][L] === keys[i][L]);
      if (m.length < o.minPast) continue;
      if (level === "G") { level = L; cases = { level: L, n: m.length, top: shareTop(m.map((j) => String(xs[j].act)), 5) }; }
      for (const g of GRAINS) for (const c of rankCounts(m.map((j) => GRAIN_OF[g](String(xs[j].act))))) if (!a1[g].includes(c) && a1[g].length < 4) a1[g].push(c);
      if (GRAINS.every((g) => a1[g].length >= 4)) break;
    }
    for (const g of GRAINS) for (const c of globalRank[g]) if (!a1[g].includes(c) && a1[g].length < 4) a1[g].push(c);
    // ── 行き先（その番の時刻までに窓が閉じた番だけ） ──
    const p0: Partial<Record<OutcomeLabel, number>> = {}, p1: Partial<Record<OutcomeLabel, number>> = {};
    for (const lab of OUTCOME_LABELS) {
      const W = OUTCOME_WINDOW_H[lab] * H;
      const res = pastIdx.filter((j) => atMs[j] + W <= tMs && ys[j][lab] !== null);
      if (res.length < o.minResolved) continue;
      const rate = (idx: number[]) => idx.reduce((s, j) => s + (ys[j][lab] ? 1 : 0), 0);
      const base = rate(res) / res.length;
      p0[lab] = base;
      let p = base;
      for (const L of BACKOFF) {
        const m = res.filter((j) => keys[j][L] === keys[i][L]);
        if (m.length < o.minPast) continue;
        p = (rate(m) + o.shrink * base) / (m.length + o.shrink);
        break;
      }
      p1[lab] = p;
    }
    const near = nearActsOf(t, byConv.get(t.conv) ?? [], 72);
    out.push({
      conv: t.conv, at: t.at, station: t.station ?? "(駅なし)", scene: t.scene ?? "(場面なし)", writerSrc: t.writerSrc ?? "-", noise: labelNoiseOf(t), aim: t.aim ?? [],
      level, truth,
      cand: { A0: Object.fromEntries(GRAINS.map((g) => [g, globalRank[g].slice(0, 4)])) as Record<Grain, string[]>, A1: a1 },
      pred: { A0: p0, A1: p1 }, y: ys[i],
      near: { next: near.next.map((x) => x.act), prev: near.prev.map((x) => x.act) },
      cases: cases ?? { level: "G", n: pastIdx.length, top: shareTop(pastIdx.map((j) => String(xs[j].act)), 5) },
    });
  }
  return out;
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
export type HitTable = Record<Method, Record<Grain, Array<number | null>>>;
/** 上位1〜4に入る割合（%） */
export function hitTable(recs: ReadonlyArray<EvalRec>): HitTable {
  const t = {} as HitTable;
  for (const m of METHODS) {
    t[m] = {} as Record<Grain, Array<number | null>>;
    for (const g of GRAINS) t[m][g] = [1, 2, 3, 4].map((k) => pct(recs.filter((r) => r.cand[m][g].slice(0, k).includes(r.truth[g])).length, recs.length));
  }
  return t;
}
/** 行き先の Brier（小さいほど良い）と A0 に対する技量（1−B1/B0） */
export function brierTable(recs: ReadonlyArray<EvalRec>): Record<OutcomeLabel, { n: number; base: number | null; A0: number | null; A1: number | null; skill: number | null }> {
  const out = {} as Record<OutcomeLabel, { n: number; base: number | null; A0: number | null; A1: number | null; skill: number | null }>;
  const r4 = (x: number) => Math.round(x * 10000) / 10000;
  for (const lab of OUTCOME_LABELS) {
    const xs = recs.filter((r) => r.y[lab] !== null && r.pred.A0[lab] !== undefined && r.pred.A1[lab] !== undefined);
    const b = (m: Method) => xs.reduce((s, r) => s + (r.pred[m][lab]! - (r.y[lab] ? 1 : 0)) ** 2, 0) / xs.length;
    const b0 = xs.length ? b("A0") : null, b1 = xs.length ? b("A1") : null;
    out[lab] = { n: xs.length, base: xs.length ? pct(xs.filter((r) => r.y[lab]).length, xs.length) : null, A0: b0 === null ? null : r4(b0), A1: b1 === null ? null : r4(b1), skill: b0 && b1 !== null ? Math.round((1 - b1 / b0) * 1000) / 10 : null };
  }
  return out;
}

/** 決まった乱数（ブートストラップを毎回同じにする） */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** 会話で束ねたブートストラップ（会話を戻して引く）。stat は束の行から1つの数。95% の幅 */
export function convBootstrap(recs: ReadonlyArray<EvalRec>, stat: (xs: ReadonlyArray<EvalRec>) => number | null, B = 1000, seed = 1225): { lo: number | null; hi: number | null } {
  const by = new Map<string, EvalRec[]>();
  for (const r of recs) { if (!by.has(r.conv)) by.set(r.conv, []); by.get(r.conv)!.push(r); }
  const groups = [...by.values()];
  if (!groups.length) return { lo: null, hi: null };
  const rnd = seededRandom(seed);
  const vals: number[] = [];
  for (let b = 0; b < B; b++) {
    const xs: EvalRec[] = [];
    for (let i = 0; i < groups.length; i++) xs.push(...groups[Math.floor(rnd() * groups.length)]);
    const v = stat(xs);
    if (v !== null && Number.isFinite(v)) vals.push(v);
  }
  vals.sort((a, b) => a - b);
  const q = (p: number) => (vals.length ? vals[Math.min(vals.length - 1, Math.max(0, Math.floor(p * vals.length)))] : null);
  return { lo: q(0.025), hi: q(0.975) };
}
export const hitAt = (m: Method, g: Grain, k: number) => (xs: ReadonlyArray<EvalRec>) => (xs.length ? (xs.filter((r) => r.cand[m][g].slice(0, k).includes(r.truth[g])).length / xs.length) * 100 : null);
export const hitDiff = (g: Grain, k: number) => (xs: ReadonlyArray<EvalRec>) => { const a = hitAt("A1", g, k)(xs), b = hitAt("A0", g, k)(xs); return a === null || b === null ? null : a - b; };

/** 外れの型（A1 の1番目・返信の型の粒） */
export type MissType = "promise_but_onhand" | "early" | "done" | "reply_vs_aix" | "other_aix" | "reply_kind";
export const MISS_NOTE: Readonly<Record<MissType, string>> = {
  promise_but_onhand: "確かめる約束と出たが、竹内さんは手元の材料で送った・答えた（確かめた結果・物件・見積・答え）",
  early: "一手が早い（勧めた手を竹内さんが 72時間の内に後で押した＝行き先は合う）",
  done: "もう済んだ一手（勧めた手を竹内さんが 72時間の内に前に押していた）",
  reply_vs_aix: "返信と AIX の取り違え",
  other_aix: "別の AIX",
  reply_kind: "返信の型の違い",
};
const ONHAND_ACTS = new Set(["aix:property_check_result", "aix:property_send", "aix:property_recommendation", "aix:estimate_sheet", "reply:answer"]);
/** 外れの型の芯（勧めた1つ目の手 p・竹内さんの手 y・めがけた所・前後 72時間の竹内さんの手）。2026-12-25 W2: 当てはめの輪（#1721・scripts/lib/fit-loop.ts）も同じ芯を読む */
export function missTypeCore(p: string | null | undefined, y: string, aim: ReadonlyArray<string>, near: { next: ReadonlyArray<string>; prev: ReadonlyArray<string> }): MissType | null {
  if (!p || p === y) return null;
  if (p === "reply:promise" && (ONHAND_ACTS.has(y) || aim.includes("確かめた結果"))) return "promise_but_onhand";
  if (near.next.includes(p)) return "early";
  if (near.prev.includes(p)) return "done";
  if (GRAIN_OF.path(p) !== GRAIN_OF.path(y)) return "reply_vs_aix";
  return p.startsWith("aix:") ? "other_aix" : "reply_kind";
}
export function missTypeOf(r: EvalRec, m: Method = "A1"): MissType | null {
  return missTypeCore(r.cand[m].kind[0], r.truth.kind, r.aim, r.near);
}
export function missTable(recs: ReadonlyArray<EvalRec>, m: Method = "A1"): Array<{ type: MissType; n: number; pctOfMiss: number | null }> {
  const ms = recs.map((r) => missTypeOf(r, m)).filter((x): x is MissType => !!x);
  const c = new Map<MissType, number>();
  for (const x of ms) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1]).map(([type, n]) => ({ type, n, pctOfMiss: pct(n, ms.length) }));
}

/** 切り口ごとの上位2の割合（返信の型の粒とボタンの粒・A0／A1） */
export function sliceTable(recs: ReadonlyArray<EvalRec>, keyOf: (r: EvalRec) => string, top = 8): Array<{ key: string; n: number; kind2: [number | null, number | null]; button2: [number | null, number | null] }> {
  const by = new Map<string, EvalRec[]>();
  for (const r of recs) { const k = keyOf(r); if (!by.has(k)) by.set(k, []); by.get(k)!.push(r); }
  return [...by.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, top).map(([key, xs]) => ({
    key, n: xs.length,
    kind2: [hitAt("A0", "kind", 2)(xs), hitAt("A1", "kind", 2)(xs)].map((v) => (v === null ? null : Math.round(v * 10) / 10)) as [number | null, number | null],
    button2: [hitAt("A0", "button", 2)(xs), hitAt("A1", "button", 2)(xs)].map((v) => (v === null ? null : Math.round(v * 10) / 10)) as [number | null, number | null],
  }));
}
