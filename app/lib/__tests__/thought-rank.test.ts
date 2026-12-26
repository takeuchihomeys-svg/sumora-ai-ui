// app/lib/__tests__/thought-rank.test.ts — 第2の竹内の考えを状況の埋め込みで引く（台帳 #1832 ②・2026-12-26 作業員W1）
// 実行: npx tsx app/lib/__tests__/thought-rank.test.ts（リポジトリの根から）・値は全部作り物（埋め込みは小さな作り物の向き）
import assert from "node:assert/strict";
import { THOUGHT_NORM_MIN_N, THOUGHT_TOP_K, THOUGHT_Z_MIN, cosine, rankThoughts, thoughtNormOf, type ThoughtNorm, type ThoughtVec } from "../thought-rank";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const near = (a: number | null, b: number, e = 1e-9) => a !== null && Math.abs(a - b) < e;

// ① 近さ（cos）と悪い入力
ok(near(cosine([1, 0, 0], [2, 0, 0]), 1) && near(cosine([1, 0], [0, 3]), 0) && near(cosine([1, 1], [-1, -1]), -1), "同じ向き 1・直角 0・逆 −1");
for (const [a, b, why] of [[[1, 0], [1, 0, 0], "長さが違う"], [[0, 0], [1, 0], "0 の向き"], [[NaN, 1], [1, 1], "数でない"], [[], [], "空"], [null, [1], "無い"]] as Array<[number[] | null, number[], string]>) {
  ok(cosine(a, b) === null, `悪い入力は null（${why}）`);
}

// ② 作り物のハブ: 状況はどれも共通の向き e0 を持ち、10 の場面の向き e1〜e10 のどれか1つを持つ。
//    考え H＝e0 だけ（どの番にも近い＝ハブ）・考え A1〜A10＝e0 を少し＋場面の向き（その場面の番だけに特に近い）
const D = 11;
const unit = (v: number[]) => { const s = Math.sqrt(v.reduce((x, y) => x + y * y, 0)); return v.map((x) => x / s); };
const vec = (w0: number, j: number, wj: number) => unit(Array.from({ length: D }, (_, i) => (i === 0 ? w0 : i === j ? wj : 0)));
const H: ThoughtVec = { id: "ax:hub", emb: vec(1, 1, 0) };
const A: ThoughtVec[] = Array.from({ length: 10 }, (_, k) => ({ id: `pr:scene_${String(k + 1).padStart(2, "0")}`, emb: vec(0.6, k + 1, 1) }));
const thoughts = [H, ...A];
const queries = Array.from({ length: 200 }, (_, i) => ({ scene: (i % 10) + 1, emb: vec(0.95 + 0.1 * ((i * 37) % 100) / 100, (i % 10) + 1, 0.5) }));
const rawTop = queries.map((q) => thoughts.map((t) => ({ id: t.id, s: cosine(q.emb, t.emb) ?? -2 })).sort((a, b) => b.s - a.s)[0].id);
ok(rawTop.every((id) => id === "ax:hub"), "そのままの近さの1位はどの番もハブ（本番の 193/300番と同じ形）");

const norms = thoughtNormOf(thoughts, queries.map((q) => q.emb));
ok(norms.length === 11 && norms.every((x) => x.n === 200), "考えごとに 200番で数える");
const hubN = norms.find((x) => x.id === "ax:hub")!;
ok(hubN.mu > 0.85 && hubN.sd < 0.01, `ハブは平均が高く、ばらつきが小さい（平均 ${hubN.mu.toFixed(3)}・ばらつき ${hubN.sd.toFixed(4)}）`);

// ③ 考えごとに直す（z）: その場面の考えが1位・ハブは渡らない・上位の数は k まで
let sceneHit = 0, hubShown = 0, over = 0;
for (const q of queries) {
  const r = rankThoughts(q.emb, thoughts, norms);
  if (r[0]?.id === A[q.scene - 1].id) sceneHit++;
  if (r.some((x) => x.id === "ax:hub")) hubShown++;
  if (r.length > THOUGHT_TOP_K) over++;
  if (r.some((x) => !(x.z >= THOUGHT_Z_MIN))) over++;
}
ok(sceneHit === 200, `z で引くと、どの番もその場面の考えが1位（${sceneHit}/200）`);
ok(hubShown === 0, `ハブは z の線を越えない＝渡らない（${hubShown}）`);
ok(over === 0, "上位の数は k まで・どれも z の線以上");
ok(THOUGHT_Z_MIN === 2.5 && THOUGHT_TOP_K === 2 && THOUGHT_NORM_MIN_N === 50, "既定は z 2.5・上位2つ・直すのに 50番（線は試験で決め直す）");

// ④ 線・許し・数の足りない考え・悪い入力
const q0 = queries[0].emb;
ok(rankThoughts(q0, thoughts, norms, { zMin: 99 }).length === 0, "線が高ければ何も渡さない");
ok(rankThoughts(q0, thoughts, norms, { allow: new Set(["pr:scene_05"]) }).length === 0, "許していない考えは渡さない（本番は確かな物だけ）");
ok(rankThoughts(q0, thoughts, norms, { allow: new Set([A[0].id]) })[0]?.id === A[0].id, "許した考えは渡る");
const few: ThoughtNorm[] = norms.map((x) => ({ ...x, n: 10 }));
ok(rankThoughts(q0, thoughts, few).length === 0, "数えた番が足りない考えは直せない＝渡さない");
const flat: ThoughtNorm[] = norms.map((x) => (x.id === A[0].id ? { ...x, sd: 0 } : x));
ok(!rankThoughts(q0, thoughts, flat).some((x) => x.id === A[0].id), "悪い入力: ばらつき 0 の考えは渡さない（割り算で無限にしない）");
ok(!rankThoughts(q0, thoughts, norms.filter((x) => x.id !== A[0].id)).some((x) => x.id === A[0].id), "平均とばらつきの無い考えは渡さない");
for (const bad of [null, undefined, [], [NaN, 1], [1, 2, 3]]) ok(rankThoughts(bad, thoughts, norms).length === 0, `悪い入力の問いは何も渡さない（${JSON.stringify(bad)}）`);
ok(rankThoughts(q0, thoughts, norms, { k: 0 }).length === 0, "k 0 は何も渡さない");
const badEmb: ThoughtVec[] = [{ id: "pr:bad", emb: [1, 2] }, ...thoughts];
ok(!rankThoughts(q0, badEmb, [...norms, { id: "pr:bad", mu: 0, sd: 1, n: 200 }], { zMin: -99, k: 20 }).some((x) => x.id === "pr:bad"), "長さの違う考えの埋め込みは渡さない");
// 同じ z は id の順（並びが毎回同じ）
const twin: ThoughtVec[] = [{ id: "pr:b", emb: A[0].emb }, { id: "pr:a", emb: A[0].emb }];
const tn = thoughtNormOf(twin, queries.map((q) => q.emb));
const tr = rankThoughts(queries[0].emb, twin, tn);
ok(tr.length === 2 && tr[0].id === "pr:a" && tr[1].id === "pr:b", "同じ z は id の順");
// 読めない埋め込みの番は数えない
const nm2 = thoughtNormOf([A[0]], [queries[0].emb, null, [NaN], [1, 2]]);
ok(nm2[0].n === 1, "平均とばらつきは読める番だけで数える");
ok(thoughtNormOf([A[0]], [])[0].n === 0 && thoughtNormOf([A[0]], [])[0].sd === 0, "番が無ければ n 0・ばらつき 0（＝渡さない側）");

console.log(`thought-rank: ${n} ok`);
