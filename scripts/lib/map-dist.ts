// scripts/lib/map-dist.ts — 地図の次の駅の当て方の部品（#1966 ④・純関数・LLM 0・DB 0）
//
// 2026-12-28 作業員W2（台帳 #1966 ④・統括役 12/28 5時台「下がる駅は外さない。代わりに毎朝の数に駅ごとの差（1つの段−駅だけ）を並べて見張る。
//   strict も朝の数に並べる（#1964 の材料）」）: 朝の数（map-check）が形の比べ（map-shape-compare）を読むようになったので、両方が使う部品をここへ移した。
//   map-check ⇄ map-shape-compare の輪（互いに読み合う）を作らないため。中身は map-check にあった物と同じ（数え方を2つに分けない・名と値も同じ）。
//   読む側: map-check.nextHitOf（朝の次の駅の当たり）と map-shape-compare（段の形の比べ・朝の1つの段）。ほかに数えの部品を書かない。

/** 細い枝の線（この番より少ない枝は細い）。次の駅の当たりで細かい段から戻す線も同じ（細い枝は戻す）。map-check も同じ名で出す */
export const MAP_THIN_N = 5;

/** 答えの数え（次の駅 → 番の数） */
export type MapDist = Map<string, number>;

/** 鍵 k の数えに答え y を1つ足す */
export function mapDistAdd(m: Map<string, MapDist>, k: string, y: string): void {
  const d = m.get(k) ?? new Map<string, number>();
  d.set(y, (d.get(y) ?? 0) + 1);
  m.set(k, d);
}

/** 一番多い答え（同じ数は名の順で先＝毎朝同じ）。minus（その会話の分）と minusOne（その番）を引いてから選ぶ。n＝引いた後の番の数 */
export function mapDistTop(d: MapDist | undefined, minus?: MapDist | null, minusOne?: string): { top: string | null; n: number } {
  if (!d) return { top: null, n: 0 };
  let best: string | null = null, bv = 0, n = 0;
  for (const k of [...d.keys()].sort()) {
    const v = (d.get(k) ?? 0) - (minus?.get(k) ?? 0) - (k === minusOne ? 1 : 0);
    if (v <= 0) continue;
    n += v;
    if (v > bv) { bv = v; best = k; }
  }
  return { top: best, n };
}
