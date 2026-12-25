// scripts/lib/root-cause-ruler.ts — 差の根本の層の物差しの比べ（今 now ↔ 次 next）と rawGen の版の読み（純関数・DB なし・LLM なし）
//
// 2026-12-25 作業員W1（台帳 #1722・統括役「final:unknown_exit（直近30日 18・一番多い）の出口を分ける」）:
//   scripts/root-cause-diff.ts が使う。次の物差しの中身は app/lib/root-cause-diff.ts（①出口の控えを1文ずつも当てる ②final:unknown_exit を版の跡で3つ）。
//   どちらの物差しで書いても、もう一方も同じ番に当て、層の数・鍵の移り・unknown_exit の分けを並べる（竹内さんに新旧の数を見せる元）。
//   注: 2026-12-24 の写し（exam-cache/root-cause/recent-2026-12-24.json）は W2 の #1665 の直し（12/24 22:50）より前の物差しで数えた物。
//       「18」はその物差しの数で、今の物差しの数は 12/25 の晩に出る（同じ番 abd833f0 は今の物差しでは unknown_exit に入らない）
import { ROOT_LAYERS, type RootRuler, type Verdict } from "../../app/lib/root-cause-diff";

/** rawGen は版の配列の文字列のことがある（[gen1, gen2…]）→ 最初の版＝最終チェックの前（前から scripts/root-cause-diff.ts にあった読みをそのまま移した） */
export function firstRaw(raw: string | null): string | null {
  const t = String(raw ?? "").trim();
  if (!t) return null;
  if (t.startsWith("[")) { try { const a = JSON.parse(t); if (Array.isArray(a) && typeof a[0] === "string") return a[0]; } catch { /* そのまま */ } }
  return t;
}
/** rawGen の最後の版と版の数（全部が文の配列でなければ firstRaw と同じ1つ）＝次の物差しの final:unknown_exit の分け */
export function lastRawOf(raw: string | null): { last: string | null; n: number } {
  const t = String(raw ?? "").trim();
  if (t.startsWith("[")) { try { const a = JSON.parse(t); if (Array.isArray(a) && a.length && a.every((x) => typeof x === "string")) return { last: a[a.length - 1] as string, n: a.length }; } catch { /* そのまま */ } }
  const f = firstRaw(raw);
  return { last: f, n: f ? 1 : 0 };
}

export const otherRuler = (r: RootRuler): RootRuler => (r === "now" ? "next" : "now");
type Lab = Pick<Verdict, "layer" | "key">;
/** 写しの番（書いた物差しの層 verdicts と、違う時だけ もう一方の層 cmp） */
export type CmpTurn = { verdicts: ReadonlyArray<Lab>; cmp?: { ruler: RootRuler; verdicts: ReadonlyArray<Lab> } };
export type RulerCompare = { main: RootRuler; other: RootRuler; layerMain: Map<string, number>; layerOther: Map<string, number>; moves: Map<string, number>; unknownSplit: Map<string, number>; changedTurns: number };

/** 比べの数（番の数＝その層が1つでもあった番・鍵の移り＝同じ差の鍵が物差しで違う数・unknown_exit の分け＝次の物差しの差の数） */
export function rulerCompare(out: ReadonlyArray<CmpTurn>, main: RootRuler): RulerCompare {
  const other = otherRuler(main);
  const layerMain = new Map<string, number>(), layerOther = new Map<string, number>(), moves = new Map<string, number>(), unknownSplit = new Map<string, number>();
  let changedTurns = 0;
  for (const o of out) {
    const alt = o.cmp ? o.cmp.verdicts : o.verdicts;
    for (const l of new Set(o.verdicts.map((v) => v.layer))) layerMain.set(l, (layerMain.get(l) ?? 0) + 1);
    for (const l of new Set(alt.map((v) => v.layer))) layerOther.set(l, (layerOther.get(l) ?? 0) + 1);
    for (const v of main === "next" ? o.verdicts : alt) if (v.key.startsWith("final:unknown_exit:")) unknownSplit.set(v.key.slice("final:unknown_exit:".length), (unknownSplit.get(v.key.slice("final:unknown_exit:".length)) ?? 0) + 1);
    if (!o.cmp) continue;
    changedTurns++;
    o.verdicts.forEach((v, i) => {
      const w = o.cmp!.verdicts[i];
      if (w && (w.key !== v.key || w.layer !== v.layer)) { const k = `${v.layer}:${v.key} → ${w.layer}:${w.key}`; moves.set(k, (moves.get(k) ?? 0) + 1); }
    });
  }
  return { main, other, layerMain, layerOther, moves, unknownSplit, changedTurns };
}

/** 比べの行（朝の頁ではなく夜の出力・写しの説明に使う） */
export function rulerCompareLines(out: ReadonlyArray<CmpTurn>, main: RootRuler, top = 12): string[] {
  const c = rulerCompare(out, main);
  const layers = [...new Set<string>([...ROOT_LAYERS, ...c.layerMain.keys(), ...c.layerOther.keys()])];
  const moved = [...c.moves.values()].reduce((x, y) => x + y, 0);
  const sorted = (m: Map<string, number>) => [...m].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
  return [
    `■ 物差しの比べ（書いた物差し ${c.main} → もう一方 ${c.other}・番の数・差の向きと部分は同じで層と鍵だけが違いうる・違った番 ${c.changedTurns}）`,
    ...layers.map((l) => `  ${l.padEnd(9)} ${String(c.layerMain.get(l) ?? 0).padStart(4)} → ${String(c.layerOther.get(l) ?? 0).padStart(4)}`),
    `  鍵が移った差 ${moved}${moved ? `: ${sorted(c.moves).slice(0, top).map(([k, n]) => `${k} ${n}`).join("・")}` : ""}`,
    `  次の物差しの final:unknown_exit の分け（差の数）: ${c.unknownSplit.size ? sorted(c.unknownSplit).map(([k, n]) => `${k} ${n}`).join("・") : "なし"}`,
  ];
}
