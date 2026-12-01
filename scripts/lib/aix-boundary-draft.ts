// scripts/lib/aix-boundary-draft.ts — 今夜の audit-aix-pair-boundary の json から、7割で決まった組を aix-boundary の表に足す下書き（作業員A・2026-12-01・統括役の頼み）
//   純関数・LLM なし・DB なし。出す物: ①表の差分（Boundary の行の案・TS の形）②当てる条件（今の BoundaryCtx に無い欄＝足す欄の案）
//   ③効く問題（試験の写しで、同じ組の同じ軸の値で正解が決まった側の問題）④守りの問題（同じ組で軸の値が違う問題＝反対側に寄らないか）
//   入れるのは統括役の決めの後（明日の朝）。竹内さんの決めの行（今の表）と食い違う案は「食い違い」に出し、足さない
import type { GapTurn, SplitAxis } from "./gap-subdivide";
import { AXIS_JA } from "./gap-subdivide";
import { AIX_PAIRS, pairTurns, type AixPair } from "./aix-pair-boundary";

export type PairJson = { pair: string; n: number; nA: number; plan: { axis: { axis: SplitAxis } | null; decidedGroups: Array<{ value: string; n: number; top: string; share: number }>; needsData?: boolean; needsOwner?: boolean } };
export type ExistingBoundary = { id: string; aix: string; vs: string; when: string };
export type BoundaryDraft = {
  pair: string; id: string; axis: SplitAxis; value: string; top: string; share: number; n: number;
  /** 表の行の案（aix は押す側・vs は反対側） */
  row: { id: string; aix: string; vs: string; when: string; take: string; source: string };
  /** 当てる条件の欄（BoundaryCtx に足す欄の案） */
  ctxField: string;
  eff: string[]; guard: string[];
  /** 今の表の行と同じ組の左右が逆（竹内さんの決めの行と食い違う）＝足さずに統括役へ */
  conflictWith: string | null;
};

const slug = (s: string) => s.normalize("NFKC").replace(/[^a-zA-Z0-9぀-ヿ一-鿿]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "x";
const keyOfJa = (p: AixPair, ja: string) => (ja === p.aJa ? p.a : ja === p.bJa ? p.b : ja);

/** 下書き（7割以上・5番以上の組だけ・純関数） */
export function boundaryDraftsOf(pairs: readonly PairJson[], examTurns: readonly GapTurn[], existing: readonly ExistingBoundary[], o: { maxEff?: number; maxGuard?: number; src?: string } = {}): BoundaryDraft[] {
  const maxEff = o.maxEff ?? 6, maxGuard = o.maxGuard ?? 4;
  const out: BoundaryDraft[] = [];
  for (const pj of pairs) {
    const p = AIX_PAIRS.find((x) => x.id === pj.pair);
    const ax = pj.plan.axis?.axis;
    if (!p || !ax) continue;
    const pt = pairTurns(examTurns, p).filter((t) => t.examId);
    for (const g of pj.plan.decidedGroups) {
      const top = keyOfJa(p, g.top), other = top === p.a ? p.b : p.a;
      const id = `${p.id}_${ax}_${slug(g.value)}`;
      const same = pt.filter((t) => t.axes[ax] === g.value);
      const eff = same.filter((t) => t.act === g.top).map((t) => t.examId!).slice(0, maxEff);
      const guard = [...pt.filter((t) => t.axes[ax] !== g.value && t.act !== g.top), ...same.filter((t) => t.act !== g.top)].map((t) => t.examId!).filter((x, i, a) => a.indexOf(x) === i).slice(0, maxGuard);
      const conflict = existing.find((b) => (b.aix === other && b.vs === top) && b.when.includes(g.value)) ?? null;
      out.push({
        pair: p.id, id, axis: ax, value: g.value, top: g.top, share: g.share, n: g.n,
        row: { id, aix: top, vs: other, when: `${AXIS_JA[ax]}が「${g.value}」の番`, take: `${g.top}（竹内さん本人の番で ${Math.round(g.share * 100)}%・${g.n}番）`, source: o.src ?? "竹内さん本人の番（audit-aix-pair-boundary）" },
        ctxField: `${ax}（${AXIS_JA[ax]}）: 今の番の値が「${g.value}」の時に ${id} を当てる＝boundariesFor の BoundaryCtx に ${ax} の欄を足す`,
        eff, guard, conflictWith: conflict ? conflict.id : null,
      });
    }
  }
  return out;
}

/** 統括役へ渡す md（表の差分の TS・当てる条件・効く／守りの問題・食い違い） */
export function boundaryDraftMd(ds: readonly BoundaryDraft[], meta: { builtAt: string; src: string }): string {
  const ok = ds.filter((d) => !d.conflictWith), ng = ds.filter((d) => d.conflictWith);
  const L = [`# aix-boundary の表に足す下書き（#688・作業員A・${meta.builtAt.slice(0, 10)}・入れるのは統括役の決めの後）`, `元: ${meta.src}`, ""];
  if (!ds.length) return [...L, "（7割以上・5番以上で決まった組は無し）"].join("\n");
  L.push("## 表の差分（app/lib/aix-boundary.ts の AIX_BOUNDARIES に足す行の案）", "```ts");
  for (const d of ok) L.push(`  { id: "${d.row.id}", aix: "${d.row.aix}", vs: "${d.row.vs}", when: "${d.row.when}", take: "${d.row.take}", source: "${d.row.source}" },`);
  L.push("```", "", "## 当てる条件（今の boundariesFor は確認・探す約束の場面しか見ない＝足す欄）");
  for (const d of ok) L.push(`- ${d.ctxField}`);
  L.push("", "## 試験の組（効く／守り）");
  for (const d of ok) L.push(`- ${d.id}: 効く ${d.eff.join(",") || "（写しに無い＝数を集める）"}／守り ${d.guard.join(",") || "（無し）"}`);
  if (ng.length) {
    L.push("", "## 食い違い（今の表の竹内さんの決めの行と左右が逆＝足さない・統括役へ）");
    for (const d of ng) L.push(`- ${d.id}（${d.value}→${d.top}・${Math.round(d.share * 100)}%）と ${d.conflictWith}`);
  }
  return L.join("\n");
}
