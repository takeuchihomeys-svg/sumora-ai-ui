// app/lib/foundation-gap.ts — 外れの根から見つけた「土台の穴」（土台が無い・連携の切れ）を型ごとに数える（台帳 #2221・#2217・#1879 の輪へ渡す・純関数・DB/LLM なし）
//
// 2027-01-01 作業員W1（竹内さん 01/01 13時台「これでどこまで質上がっていくか」「足りていない土台みつかればいれるようにする」・KB 99b8b6b5・統括役 01/01 問3＝ア）:
//   外れの根を探して足りない土台（記録する所・届く道）が見つかったら、型ごとに台帳の行を作り、本番の数が出るまで入れ切る。
//   型を出す所は2つ（どちらも晩の台本が quality_daily に書く・台帳に写すのは #1879 の晩の仕事 scripts/reach-gap-ledger.ts）:
//     事実の根（app/lib/fact-root）… 土台が無い（会話にも記録にも無い）・取り切れていない（窓より前の会話にだけある）・材料に載らない（DB の記録にだけある）× 種類
//       鍵 fact_root/<根>/<種類>（fact-root.factFoundationKeyOf）
//     外れの層（app/lib/miss-layer）… 木・駅・部品の届きの層で、切れ目の段が 持つ（has＝土台が無い）か 届く（delivered＝連携の切れ）の外れ
//       鍵 miss_layer/<層>/<部品>:<段>（miss-layer.missBreakKeyOf）
//   使う（used）・反映（reflected）の切れ目は考え方・書き手の仕事（土台の穴ではない）ので入れない。
//   数は番の数（n）と会話 id の頭8字（ids・多くて10）だけ。値・本文は持たない。
import { FACT_FOUNDATION_ROOTS, FACT_KIND_JA, FACT_ROOT_JA, factFoundationKeyOf, factRootFlagOf, type FactRootItem } from "./fact-root";
import { MISS_LAYER_JA, missBreakJaOf, missBreakKeyOf, type MissLayerId, type MissLayerMark } from "./miss-layer";

export type FoundationGapSource = "fact_root" | "miss_layer";
export type FoundationGapType = { key: string; ja: string; source: FoundationGapSource; layer: MissLayerId; n: number; ids: string[] };
/** quality_daily の行の名（出す所ごと・scope all・value＝型の数・detail.types） */
export const FOUNDATION_GAP_METRIC: Readonly<Record<FoundationGapSource, string>> = { fact_root: "foundation_gap:fact_root", miss_layer: "foundation_gap:miss_layer" };
/** 朝の1枚の行（型の数・台帳の行がある型・動いている行・止まった行）。書くのは scripts/reach-gap-ledger.ts */
export const FOUNDATION_GAP_SUMMARY_METRIC = "foundation_gap:summary";
export const FOUNDATION_GAP_IDS_MAX = 10;
/** 土台の穴の行の日＝晩の鍵（JST の今から12時間前の日・晩の鎖が0時をまたいでも同じ晩は同じ日・2晩が同じ日に重ならない） */
export const foundationGapNightOf = (nowMs: number): string => new Date(nowMs + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10);
/** 土台の穴になる外れの層と段 */
const GAP_LAYERS: ReadonlySet<MissLayerId> = new Set(["tree", "station", "parts"]);
const GAP_STAGES: ReadonlySet<string> = new Set(["has", "delivered"]);

const shortRoot = (r: FactRootItem["root"]) => FACT_ROOT_JA[r].replace(/（.*$/, "");
const addTo = (m: Map<string, FoundationGapType>, t: Omit<FoundationGapType, "n" | "ids">, id: string) => {
  const x = m.get(t.key) ?? { ...t, n: 0, ids: [] };
  x.n++;
  if (id && !x.ids.includes(id) && x.ids.length < FOUNDATION_GAP_IDS_MAX) x.ids.push(id);
  m.set(t.key, x);
};
const sortTypes = (xs: Iterable<FoundationGapType>) => [...xs].sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));

/** 事実の根 → 土台の穴の型（番ごとに同じ鍵は1回だけ数える） */
export function factRootGapTypesOf(turns: ReadonlyArray<{ conv8: string; items: readonly FactRootItem[] }>): FoundationGapType[] {
  const m = new Map<string, FoundationGapType>();
  for (const t of turns) {
    const seen = new Set<string>();
    for (const it of t.items) {
      const key = factFoundationKeyOf(it);
      if (!key || !FACT_FOUNDATION_ROOTS.has(it.root) || seen.has(key)) continue;
      seen.add(key);
      addTo(m, { key, ja: `${shortRoot(it.root)}×${FACT_KIND_JA[it.kind]}`, source: "fact_root", layer: factRootFlagOf(it).layer }, String(t.conv8 ?? "").slice(0, 8));
    }
  }
  return sortTypes(m.values());
}

/** 外れの層の印 → 土台の穴の型（外れの番の主の切れ目だけ・木・駅・部品 × 持つ／届く） */
export function missLayerGapTypesOf(marks: ReadonlyArray<{ conv: string; mark: MissLayerMark }>): FoundationGapType[] {
  const m = new Map<string, FoundationGapType>();
  for (const x of marks) {
    const mk = x.mark;
    if (mk.ok || !mk.layer || !GAP_LAYERS.has(mk.layer) || !mk.brk || !GAP_STAGES.has(String(mk.brk.stage ?? ""))) continue;
    const brkJa = missBreakJaOf(mk.brk);
    // 層と部品が同じ名（木×木×届く）の時は1つにする（木×届く）
    const ja = brkJa.startsWith(`${MISS_LAYER_JA[mk.layer]}×`) ? brkJa : `${MISS_LAYER_JA[mk.layer]}×${brkJa}`;
    addTo(m, { key: missBreakKeyOf(mk.layer, mk.brk), ja, source: "miss_layer", layer: mk.layer }, String(x.conv ?? "").slice(0, 8));
  }
  return sortTypes(m.values());
}

export type FoundationGapQdRow = { day: string; metric: string; scope: string; value: number; n: number; source: string; detail: Record<string, unknown> };
/** 出す所ごとの1行（scope all） */
export function foundationGapQdRow(o: { day: string; source: FoundationGapSource; types: readonly FoundationGapType[]; script: string; extra?: Record<string, unknown> }): FoundationGapQdRow {
  return { day: o.day, metric: FOUNDATION_GAP_METRIC[o.source], scope: "all", value: o.types.length, n: o.types.reduce((a, t) => a + t.n, 0), source: o.script, detail: { types: o.types, ...(o.extra ?? {}) } };
}

/** 朝の1枚の行（値なし・型ごとに鍵と番の数） */
export function foundationGapLinesOf(types: readonly FoundationGapType[], o: { label: string; max?: number }): string[] {
  if (!types.length) return [`- ${o.label}: 土台の穴の型 0`];
  return [`- ${o.label}: 土台の穴の型 ${types.length}（番 ${types.reduce((a, t) => a + t.n, 0)}）`, `    ${types.slice(0, o.max ?? 8).map((t) => `${t.ja} ${t.n}`).join("／")}`];
}
