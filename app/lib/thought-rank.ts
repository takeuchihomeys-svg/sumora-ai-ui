// app/lib/thought-rank.ts — 第2の竹内の考え（takeuchi_thoughts）を、今の番の状況の埋め込みで引く（純関数・DB/LLM なし・まだどこにもつないでいない）
//
// 2026-12-26 作業員W1（台帳 #1832 ②・竹内さんの頼み KB 150fa259「第2の竹内に相談する時は RAG で引いて質を高くする」）:
//   ① 形: 順に行う手（近さを出す → 考えごとに直す → 線を越えた上位だけ）。分かれ道は「直せない考え（数の足りない・ばらつき 0）は渡さない」の1つ。
//   ② 前提: 状況の埋め込み（conductor_turn_vectors.embedding_v2・近い番の意見と同じ text-embedding-3-small）と考えの埋め込み（同じ型）。
//      本番の DB で確かめた事（12/26 14時台・読むだけ）: そのままの近さの上位1つは 300番中 193番が同じ1本・1位になるのは 30本中 12本・1位と2位の差の中央 0.034
//      ＝言い分の広い考え（ハブ）がどの番にも近い。考えごとに近さの平均とばらつきで直す（z）と、1位は 29本・一番多い考えでも 26/300番・z 2.5 以上は 30番（10%）。
//      だから「そのままの近さで上位2つ」は使わない（毎番同じ考えが渡る＝当てすぎ）。
//   ③ 入れ物: 考えごとの平均とばらつき（ThoughtNorm）は直近の番の埋め込みから数える（thoughtNormOf・晩の台本が数えて持つ想定）。
//      線（zMin）と上位の数（k）は試験で決める（既定は z 2.5・上位2つ）。本番で渡すのは「確か」の考えだけ（allow）＝採点は scripts/lib/thought-score.ts。
//   ④ 言い直し: 「どの番にも近い考えを毎回渡さないよう、考えごとの普段の近さより特に近い時だけ、その考えを渡す」。
// テスト: app/lib/__tests__/thought-rank.test.ts

export type ThoughtVec = { id: string; emb: ReadonlyArray<number> };
/** 考えごとの近さの平均（mu）・ばらつき（sd・母標準偏差）・数えた番の数（n） */
export type ThoughtNorm = { id: string; mu: number; sd: number; n: number };
export type RankedThought = { id: string; sim: number; z: number };

/** 既定: z の線・上位の数・直すのに要る番の数・ばらつきの下限 */
export const THOUGHT_Z_MIN = 2.5;
export const THOUGHT_TOP_K = 2;
export const THOUGHT_NORM_MIN_N = 50;
const SD_FLOOR = 1e-6;

const finiteVec = (v: ReadonlyArray<number> | null | undefined): v is ReadonlyArray<number> => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "number" && Number.isFinite(x));

/** 近さ（cos）。長さが違う・0 の向き・数でない値は null */
export function cosine(a: ReadonlyArray<number> | null | undefined, b: ReadonlyArray<number> | null | undefined): number | null {
  if (!finiteVec(a) || !finiteVec(b) || a.length !== b.length) return null;
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na <= 0 || nb <= 0) return null;
  return d / Math.sqrt(na * nb);
}

/** 考えごとの近さの平均とばらつき（sample＝直近の番の状況の埋め込み・読めない埋め込みは数えない） */
export function thoughtNormOf(thoughts: ReadonlyArray<ThoughtVec>, sample: ReadonlyArray<ReadonlyArray<number> | null | undefined>): ThoughtNorm[] {
  return thoughts.map((t) => {
    let n = 0, s = 0, s2 = 0;
    for (const q of sample) {
      const c = cosine(q, t.emb);
      if (c === null) continue;
      n++; s += c; s2 += c * c;
    }
    const mu = n ? s / n : 0;
    const sd = n ? Math.sqrt(Math.max(0, s2 / n - mu * mu)) : 0;
    return { id: t.id, mu, sd, n };
  });
}

/**
 * 今の番の埋め込みで考えを引く。z＝(近さ − その考えの平均) ÷ ばらつき。z が線以上の物を z の高い順に k まで（同じ z は id の順）。
 *   直せない考え（norm が無い・n が minN 未満・ばらつきが下限以下）は渡さない＝ハブを止められない物は出さない。
 *   allow を渡した時はその id だけ（本番は「確か」の考えだけ）
 */
export function rankThoughts(query: ReadonlyArray<number> | null | undefined, thoughts: ReadonlyArray<ThoughtVec>, norms: ReadonlyArray<ThoughtNorm>,
  opts: { k?: number; zMin?: number; minN?: number; allow?: ReadonlySet<string> | null } = {}): RankedThought[] {
  const k = Math.max(0, Math.floor(opts.k ?? THOUGHT_TOP_K));
  const zMin = opts.zMin ?? THOUGHT_Z_MIN, minN = opts.minN ?? THOUGHT_NORM_MIN_N;
  if (!k || !finiteVec(query)) return [];
  const byId = new Map(norms.map((x) => [x.id, x] as const));
  const out: RankedThought[] = [];
  for (const t of thoughts) {
    if (opts.allow && !opts.allow.has(t.id)) continue;
    const nm = byId.get(t.id);
    if (!nm || !(nm.n >= minN) || !(nm.sd > SD_FLOOR) || !Number.isFinite(nm.mu)) continue;
    const sim = cosine(query, t.emb);
    if (sim === null) continue;
    const z = (sim - nm.mu) / nm.sd;
    if (z >= zMin) out.push({ id: t.id, sim, z });
  }
  out.sort((a, b) => b.z - a.z || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out.slice(0, k);
}
