// scripts/lib/backplan-draft.ts — #745 逆算の計画の弱い所から、7割で決まる組をスイッチ（既定 off）の表の案にする下書き（作業員A・2026-12-01・統括役の頼み）
//   境目の下書き（aix-boundary-draft）と同じ形。純関数・LLM なし・DB なし。
//   元: 今夜の audit-backplan-gap の json（駅ごとの 効きの弱い所＝外れが7割以上の組・分ける軸）と、同じ元の番の実物（竹内さん本人の一手）。
//   弱い組ごとに、竹内さんが実際に打った一手（AIX の種類・返信）を数え、7割以上・5番以上で決まれば表の行の案:
//     { node, axis, value, move, share, n } ＝「この駅でこの値の番は、計画の この先 1手 ではなく 竹内さんの一手 を候補に出す」
//   スイッチの名前の案 BACKPLAN_GROUP_MOVE（既定 off・段階の名簿・印 backplan_group_move）。決まらない組は竹内さんへの質問の下書き。
//   効く問題（試験の写しで同じ駅・同じ値・正解が その一手）と守りの問題（同じ駅で値が違う・計画どおりで合う番）も選ぶ
import type { GapTurn, SplitAxis } from "./gap-subdivide";
import { AXIS_JA } from "./gap-subdivide";
import { moveAixOf } from "./backplan-gap";

export type BackplanNodeJson = { node: string; n: number; counts: Record<string, number>; weak: Array<{ value: string; n: number; top: string; share: number }>; plan: { axis: { axis: SplitAxis } | null } };
export type NodeTurn = GapTurn & { node?: string | null };
export type BackplanDraft = {
  node: string; axis: SplitAxis; value: string; weakShare: number;
  /** 竹内さんの一手の多数（AIX の種類か「返信」）・割合・番 */
  move: string | null; share: number; n: number;
  decided: boolean;
  row: { node: string; axis: SplitAxis; value: string; move: string; why: string } | null;
  question: string | null;
  eff: string[]; guard: string[];
};

/** 一手の名前（AIX の種類・返信・その他） */
export function moveNameOf(act: string | null | undefined): string {
  const a = moveAixOf(act);
  if (a) return a;
  return /^(?:返信|reply)/.test(String(act ?? "")) ? "返信" : "その他";
}

export function backplanDraftsOf(nodes: readonly BackplanNodeJson[], turns: readonly NodeTurn[], examTurns: readonly NodeTurn[], o: { minN?: number; decided?: number; maxEff?: number; maxGuard?: number } = {}): BackplanDraft[] {
  const minN = o.minN ?? 5, dec = o.decided ?? 0.7, maxEff = o.maxEff ?? 6, maxGuard = o.maxGuard ?? 4;
  const nodeOf = (t: NodeTurn) => t.node ?? (t.axes.station as string | null | undefined) ?? null;
  const out: BackplanDraft[] = [];
  for (const j of nodes) {
    const ax = j.plan.axis?.axis;
    if (!ax) continue;
    for (const w of j.weak) {
      const grp = turns.filter((t) => nodeOf(t) === j.node && t.axes[ax] === w.value);
      const c = new Map<string, number>(); for (const t of grp) { const m = moveNameOf(t.act); c.set(m, (c.get(m) ?? 0) + 1); }
      const [move, mn] = [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [null, 0];
      const share = grp.length ? Math.round((mn / grp.length) * 100) / 100 : 0;
      const decided = !!move && move !== "その他" && grp.length >= minN && share >= dec;
      const ex = examTurns.filter((t) => t.examId && nodeOf(t) === j.node);
      const eff = decided ? ex.filter((t) => t.axes[ax] === w.value && moveNameOf(t.act) === move).map((t) => t.examId!).slice(0, maxEff) : [];
      const guard = decided ? ex.filter((t) => t.axes[ax] !== w.value).map((t) => t.examId!).slice(0, maxGuard) : [];
      out.push({
        node: j.node, axis: ax, value: w.value, weakShare: w.share, move: move ?? null, share, n: grp.length, decided,
        row: decided ? { node: j.node, axis: ax, value: w.value, move: move!, why: `竹内さん本人の番で ${Math.round(share * 100)}%・${grp.length}番（計画の この先 は外れ ${Math.round(w.share * 100)}%）` } : null,
        question: decided ? null : grp.length < minN ? null : `駅「${j.node}」で${AXIS_JA[ax]}が「${w.value}」の番（${grp.length}番）は、逆算の計画の この先 1手 と合いません（外れ ${Math.round(w.share * 100)}%）。竹内さんの一手は ${[...c].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")} と割れています。この番で次に何を打つか決まりはありますか`,
        eff, guard,
      });
    }
  }
  return out;
}

export function backplanDraftMd(ds: readonly BackplanDraft[], meta: { builtAt: string; src: string }): string {
  const ok = ds.filter((d) => d.decided), qs = ds.filter((d) => d.question), few = ds.filter((d) => !d.decided && !d.question);
  const L = [`# 逆算の計画の表の下書き（#745・作業員A・${meta.builtAt.slice(0, 10)}・入れるのは統括役の決めの後）`, `元: ${meta.src}`,
    "スイッチの名前の案: BACKPLAN_GROUP_MOVE（既定 off・段階の名簿・印 backplan_group_move）＝この駅でこの値の番は、計画の この先 1手 の代わりに竹内さんの一手を候補に出す（材料の1行・決めるのはブレイン）", ""];
  if (!ds.length) return [...L, "（効きの弱い所（外れが7割以上）の組は無し）"].join("\n");
  L.push("## 表の案（7割以上・5番以上で竹内さんの一手が決まった組）", "```ts", "export const BACKPLAN_GROUP_MOVES = [");
  for (const d of ok) L.push(`  { node: "${d.row!.node}", axis: "${d.row!.axis}", value: "${d.row!.value}", move: "${d.row!.move}", why: "${d.row!.why}" },`);
  L.push("] as const;", "```", "", "## 試験の組（効く／守り）");
  for (const d of ok) L.push(`- ${d.node}×${AXIS_JA[d.axis]}「${d.value}」→ ${d.move}: 効く ${d.eff.join(",") || "（写しに無い）"}／守り ${d.guard.join(",") || "（無し）"}`);
  if (qs.length) { L.push("", "## 竹内さんへの質問の下書き（一手が割れる組・統括役が出すか決める）"); for (const d of qs) L.push(`- ${d.question}`); }
  if (few.length) { L.push("", "## 数が足りない組（5番未満・数を集める）"); for (const d of few) L.push(`- ${d.node}×${AXIS_JA[d.axis]}「${d.value}」（${d.n}番）`); }
  return L.join("\n");
}
