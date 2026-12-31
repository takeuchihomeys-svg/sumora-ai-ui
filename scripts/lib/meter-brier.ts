// scripts/lib/meter-brier.ts — 5つのメーターを足すと、駅だけより後の会話の結末をよく当てられるか（台帳 #878 ③ の次・純関数・LLM 0・DB 0）
//
// 2026-12-26 作業員W2（#878・統括役 12/26 00:27「5つのメーター…はバックデータの direction_detail と grasp の中身にする」・
//   #878 の決まり「③重みは人の勘で決めず、deal_outcomes で申込に届いた合図を照らす（in-sample と out-of-sample を分ける）」）:
//   理解の書面 ① 形: 順に行う手（会話ごとに前と後に分ける → 前だけで学ぶ → 後で当てる → Brier を比べる → メーターを1つずつ抜いて比べる）。分かれ道なし。
//   ② 前提: 前と後は会話で分ける（同じ会話の番が両方に入ると、同じ結末を覚えて当たって見える）。会話の最初の番の時刻の順に、前が番の半分になるまで入れる。
//      学ぶのは前だけ（強さ λ も前の中の古い7割で学び新しい3割で選ぶ）。後に前に無い札が出たら重み 0。結末が分からない番は呼ぶ側で入れない。
//   ③ 入れ物: 数だけ（埋める台本 fill-turn-backdata の --brier の出力）。重みは書かない・ブレインには渡さない。
//   ④ 言い直し: 「駅だけで当てた時（M1）とメーターも足した時（M2）で、後の会話の結末の当たり（Brier）が良くなるかを、前の会話だけで学んで確かめる。
//      どのメーターが効いたかは1つずつ抜いて見る」。
//   モデル: M0＝前の割合（定数）・M1＝駅（route_node）だけ・M2＝駅＋メーターの札（meterFactsOf）。M1 と M2 は L2 つきのロジスティック回帰
//   （切片は罰しない・ニュートン法で決まった答え・ずれが減らない時は歩みを半分に）。M2 − M1 の差は会話で束ねたブートストラップで 95% の幅。
//   12/26 04時台: Brier は前と後の割合のずれ（較正）でも悪くなるので、並びの当たり（AUC）も同じ引き方で出す（Brier が悪く AUC が良い＝札は並びに効くが割合がずれた）。
import { seededRandom } from "./rag-map-compare";

export type BrierSample = { conv: string; at: number; node: string; facts: Readonly<Record<string, string>>; y: boolean };
export type MeterModel = "M1" | "M2";
export const METER_GROUPS = ["①", "②", "③", "④", "⑤"] as const;
/** 強さの候補（大きいほど重みを0に寄せる）。前の中の古い7割で学び、新しい3割の Brier で選ぶ（12/26 04時: 30 が一番上で選ばれた結末があり 100・300 を足した） */
export const METER_LAMBDAS = [1, 3, 10, 30, 100, 300] as const;

/** 会話で前と後に分ける: 会話の最初の番の時刻の順に、前の番の数が share（既定 半分）に届くまで前へ。返すのは後の会話 */
export function convSplitOf(samples: ReadonlyArray<{ conv: string; at: number }>, share = 0.5): Set<string> {
  const first = new Map<string, { at: number; n: number }>();
  for (const s of samples) {
    const f = first.get(s.conv);
    if (!f) first.set(s.conv, { at: s.at, n: 1 });
    else { f.n++; if (s.at < f.at) f.at = s.at; }
  }
  const order = [...first].sort((a, b) => a[1].at - b[1].at || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const cut = samples.length * share;
  let cum = 0;
  const late = new Set<string>();
  for (const [c, f] of order) { if (cum >= cut) late.add(c); cum += f.n; }
  return late;
}

/** 札の鍵（駅・メーターの札）。drop の印（①〜⑤）で始まる札は抜く */
export function featureKeysOf(s: BrierSample, model: MeterModel, drop: string | null = null): string[] {
  const out = [`駅=${s.node}`];
  if (model === "M2") for (const [k, v] of Object.entries(s.facts)) if (!drop || !k.startsWith(drop)) out.push(`${k}=${v}`);
  return out;
}

export type LogitFit = { b: number; w: Map<string, number> };
const sig = (z: number) => 1 / (1 + Math.exp(-z));

/** 対称で正の行列の連立方程式（コレスキー）。解けない時は null */
function solveSpd(A: ReadonlyArray<Float64Array>, rhs: Float64Array): Float64Array | null {
  const n = rhs.length;
  const L = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) { if (!(s > 0)) return null; L[i][i] = Math.sqrt(s); } else L[i][j] = s / L[j][j];
    }
  }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = rhs[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
  return x;
}

/** L2 つきロジスティック回帰（札は 0/1・切片は罰しない＝ごく小さい 1e-6 だけ）。ニュートン法・ずれ（罰つきの対数損失）が減らない歩みは半分に */
export function fitLogit(xs: ReadonlyArray<{ f: ReadonlyArray<string>; y: boolean }>, lambda: number, maxIter = 30): LogitFit {
  const keys = [...new Set(xs.flatMap((x) => x.f))].sort();
  const K = keys.length + 1; // 0 は切片
  const ix = new Map(keys.map((k, i) => [k, i + 1] as const));
  const rows = xs.map((x) => [0, ...[...new Set(x.f)].map((k) => ix.get(k)!)]);
  const ys = xs.map((x) => (x.y ? 1 : 0));
  const pos = ys.reduce<number>((a, b) => a + b, 0); // 12/26 統括役: ys は 0|1 の配列＝<number> が無いと tsc が重ね読みの誤り（TS2769）
  let w = new Float64Array(K);
  w[0] = Math.log((pos + 0.5) / (xs.length - pos + 0.5));
  const lossOf = (v: Float64Array) => {
    let L = 0;
    for (let i = 0; i < rows.length; i++) { let z = 0; for (const j of rows[i]) z += v[j]; L += Math.log(1 + Math.exp(-Math.abs(z))) + Math.max(z, 0) - ys[i] * z; }
    for (let j = 1; j < K; j++) L += 0.5 * lambda * v[j] * v[j];
    return L + 0.5 * 1e-6 * v[0] * v[0];
  };
  let loss = lossOf(w);
  for (let it = 0; it < maxIter; it++) {
    const g = new Float64Array(K);
    const H = Array.from({ length: K }, () => new Float64Array(K));
    for (let i = 0; i < rows.length; i++) {
      let z = 0; for (const j of rows[i]) z += w[j];
      const p = sig(z), e = p - ys[i], s = p * (1 - p);
      for (const a of rows[i]) { g[a] += e; for (const c of rows[i]) H[a][c] += s; }
    }
    for (let j = 1; j < K; j++) { g[j] += lambda * w[j]; H[j][j] += lambda; }
    g[0] += 1e-6 * w[0]; H[0][0] += 1e-6;
    const step = solveSpd(H, g);
    if (!step) break;
    let t = 1, next = w, nl = loss;
    for (let h = 0; h < 12; h++) {
      const cand = new Float64Array(K);
      for (let j = 0; j < K; j++) cand[j] = w[j] - t * step[j];
      next = cand; nl = lossOf(cand);
      if (nl <= loss + 1e-12) break;
      t /= 2;
    }
    if (!(nl <= loss + 1e-12)) break;
    let moved = 0;
    for (let j = 0; j < K; j++) moved = Math.max(moved, Math.abs(t * step[j]));
    w = next; loss = nl;
    if (moved < 1e-7) break;
  }
  return { b: w[0], w: new Map(keys.map((k, i) => [k, w[i + 1]] as const)) };
}
export function predictLogit(m: LogitFit, f: ReadonlyArray<string>): number {
  let z = m.b;
  for (const k of new Set(f)) z += m.w.get(k) ?? 0;
  return sig(z);
}

const yOf = (s: { y: boolean }) => (s.y ? 1 : 0);
const meanOf = (xs: ReadonlyArray<number>) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Number.NaN);
const r4 = (x: number) => Math.round(x * 10000) / 10000;

/** 前の中の古い7割で学び、新しい3割の Brier が一番小さい λ（同じなら小さい方）。分けられない時は 10 */
function chooseLambda(train: ReadonlyArray<BrierSample>, keysOf: (s: BrierSample) => string[]): number {
  const inLate = convSplitOf(train, 0.7);
  const a = train.filter((s) => !inLate.has(s.conv)), v = train.filter((s) => inLate.has(s.conv));
  if (!a.length || !v.length) return 10;
  let best: number = METER_LAMBDAS[0], bestB = Number.POSITIVE_INFINITY;
  for (const lam of METER_LAMBDAS) {
    const m = fitLogit(a.map((s) => ({ f: keysOf(s), y: s.y })), lam);
    const b = meanOf(v.map((s) => (predictLogit(m, keysOf(s)) - yOf(s)) ** 2));
    if (b < bestB - 1e-12) { bestB = b; best = lam; }
  }
  return best;
}

/** 並びの当たり（AUC・0.5＝当てずっぽう・1＝全部当たり）。同じ値は順位を平均。陽性か陰性が無い時は null */
export function aucOf(ps: ReadonlyArray<number>, ys: ReadonlyArray<boolean>): number | null {
  const n = ps.length, nPos = ys.filter((y) => y).length, nNeg = n - nPos;
  if (!nPos || !nNeg) return null;
  const idx = ps.map((_, i) => i).sort((a, b) => ps[a] - ps[b]);
  const rank = new Array<number>(n);
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && ps[idx[j + 1]] === ps[idx[i]]) j++;
    for (let k = i; k <= j; k++) rank[idx[k]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  let sumPos = 0;
  for (let i = 0; i < n; i++) if (ys[i]) sumPos += rank[i];
  return (sumPos - (nPos * (nPos + 1)) / 2) / (nPos * nNeg);
}

type Ci = { d: number | null; lo: number | null; hi: number | null };
export type MeterBrier = {
  inN: number; outN: number; inConv: number; outConv: number; inRate: number | null; outRate: number | null;
  /** 後の会話の Brier（小さいほど良い）: M0 定数・M1 駅だけ・M2 駅＋メーター */
  m0: number | null; m1: number | null; m2: number | null;
  lambda1: number | null; lambda2: number | null;
  /** M0 からの良くなり（%・正が良い） */ skill1: number | null; skill2: number | null;
  /** M2 − M1 の Brier の差（負が良い）と会話で束ねた 95% の幅 */ diff21: Ci;
  /** 後の会話の並びの当たり（AUC）。Brier は前と後の割合のずれ（較正）でも悪くなる＝並びの当たりと分けて見る */ auc1: number | null; auc2: number | null;
  /** M2 − M1 の AUC の差（正が良い）と会話で束ねた 95% の幅 */ aucDiff21: Ci;
  /** M2 からメーターを1つ抜いた時の Brier・抜くと悪くなる量（正＝効いている）・AUC が下がる量（正＝並びに効いている） */
  drop: Array<{ g: string; brier: number | null; worse: number | null; aucWorse: number | null }>;
};

/** 会話で前と後に分け、前だけで学んで後の会話の Brier と AUC を比べる（数だけ） */
export function meterBrierOf(samples: ReadonlyArray<BrierSample>, o: { B?: number; seed?: number } = {}): MeterBrier {
  const late = convSplitOf(samples);
  const tr = samples.filter((s) => !late.has(s.conv)), te = samples.filter((s) => late.has(s.conv));
  const rate = (xs: ReadonlyArray<BrierSample>) => (xs.length ? Math.round((1000 * xs.filter((s) => s.y).length) / xs.length) / 10 : null);
  const base = { inN: tr.length, outN: te.length, inConv: new Set(tr.map((s) => s.conv)).size, outConv: late.size, inRate: rate(tr), outRate: rate(te) };
  const none: Ci = { d: null, lo: null, hi: null };
  if (!tr.length || !te.length) {
    return { ...base, m0: null, m1: null, m2: null, lambda1: null, lambda2: null, skill1: null, skill2: null, diff21: none, auc1: null, auc2: null, aucDiff21: none, drop: METER_GROUPS.map((g) => ({ g, brier: null, worse: null, aucWorse: null })) };
  }
  const p0 = (tr.filter((s) => s.y).length + 0.5) / (tr.length + 1);
  const ys = te.map((s) => s.y);
  const run = (keysOf: (s: BrierSample) => string[]) => {
    const lam = chooseLambda(tr, keysOf);
    const m = fitLogit(tr.map((s) => ({ f: keysOf(s), y: s.y })), lam);
    const p = te.map((s) => predictLogit(m, keysOf(s)));
    return { lam, p, err: p.map((x, i) => (x - (ys[i] ? 1 : 0)) ** 2) };
  };
  const e0 = te.map((s) => (p0 - yOf(s)) ** 2);
  const r1 = run((s) => featureKeysOf(s, "M1")), r2 = run((s) => featureKeysOf(s, "M2"));
  const m0 = meanOf(e0), m1 = meanOf(r1.err), m2 = meanOf(r2.err);
  const auc1 = aucOf(r1.p, ys), auc2 = aucOf(r2.p, ys);
  // M2 − M1 の差の幅（後の会話を戻して引く・決まった種・Brier と AUC は同じ引き方）
  const byC = new Map<string, number[]>();
  te.forEach((s, i) => { const g = byC.get(s.conv) ?? []; g.push(i); byC.set(s.conv, g); });
  const groups = [...byC.values()], B = o.B ?? 1000, rnd = seededRandom(o.seed ?? 1226), ds: number[] = [], da: number[] = [];
  for (let b = 0; b < B; b++) {
    const ix: number[] = [];
    for (let k = 0; k < groups.length; k++) ix.push(...groups[Math.floor(rnd() * groups.length)]);
    ds.push(ix.length ? ix.reduce((s, i) => s + r2.err[i] - r1.err[i], 0) / ix.length : 0);
    const a1 = aucOf(ix.map((i) => r1.p[i]), ix.map((i) => ys[i])), a2 = aucOf(ix.map((i) => r2.p[i]), ix.map((i) => ys[i]));
    if (a1 !== null && a2 !== null) da.push(a2 - a1);
  }
  ds.sort((a, b) => a - b); da.sort((a, b) => a - b);
  const q = (xs: number[], p: number) => (xs.length ? r4(xs[Math.min(xs.length - 1, Math.floor(p * xs.length))]) : null);
  const drop = METER_GROUPS.map((g) => {
    const r = run((s) => featureKeysOf(s, "M2", g));
    const b = meanOf(r.err), a = aucOf(r.p, ys);
    return { g, brier: r4(b), worse: r4(b - m2), aucWorse: a === null || auc2 === null ? null : r4(auc2 - a) };
  });
  const skill = (m: number) => (m0 > 0 ? Math.round((1 - m / m0) * 1000) / 10 : null);
  return {
    ...base, m0: r4(m0), m1: r4(m1), m2: r4(m2), lambda1: r1.lam, lambda2: r2.lam, skill1: skill(m1), skill2: skill(m2),
    diff21: { d: r4(m2 - m1), lo: q(ds, 0.025), hi: q(ds, 0.975) },
    auc1: auc1 === null ? null : r4(auc1), auc2: auc2 === null ? null : r4(auc2),
    aucDiff21: { d: auc1 === null || auc2 === null ? null : r4(auc2 - auc1), lo: q(da, 0.025), hi: q(da, 0.975) },
    drop,
  };
}

/** 学ばない点（設計の向き）の並びの当たり（AUC）と会話で束ねた 95% の幅（点の無い番は除く・決まった種） */
export function scoreAucOf(xs: ReadonlyArray<{ conv: string; score: number | null; y: boolean }>, o: { B?: number; seed?: number } = {}): { n: number; auc: number | null; lo: number | null; hi: number | null } {
  const ok = xs.filter((x): x is { conv: string; score: number; y: boolean } => x.score !== null && Number.isFinite(x.score));
  const auc = aucOf(ok.map((x) => x.score), ok.map((x) => x.y));
  if (auc === null) return { n: ok.length, auc: null, lo: null, hi: null };
  const by = new Map<string, number[]>();
  ok.forEach((x, i) => { const g = by.get(x.conv) ?? []; g.push(i); by.set(x.conv, g); });
  const groups = [...by.values()], B = o.B ?? 500, rnd = seededRandom(o.seed ?? 1226), aucs: number[] = [];
  for (let b = 0; b < B; b++) {
    const ix: number[] = [];
    for (let k = 0; k < groups.length; k++) ix.push(...groups[Math.floor(rnd() * groups.length)]);
    const a = aucOf(ix.map((i) => ok[i].score), ix.map((i) => ok[i].y));
    if (a !== null) aucs.push(a);
  }
  aucs.sort((a, b) => a - b);
  const q = (p: number) => (aucs.length ? r4(aucs[Math.min(aucs.length - 1, Math.floor(p * aucs.length))]) : null);
  return { n: ok.length, auc: r4(auc), lo: q(0.025), hi: q(0.975) };
}
