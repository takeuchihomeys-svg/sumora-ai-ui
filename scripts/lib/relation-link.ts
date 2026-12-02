// scripts/lib/relation-link.ts — 関係の地図の ④つなぎ と ⑤閉じる の数（作業員D・2026-12-01・統括役の頼み・純関数・LLM/DB なし）
//   ④ 届き: 関係の数の欄（relation-wire.ts の印 relation_*）が、ブレインの記録（brain_decision_logs.digest.mtk＝material_marks の鍵）に何番出たか。
//   ⑤ 効き: 竹内さんの番（line_watch_turns・判定あり）で、送る直前の判断の道（返信か AIX か・AIX の種類）が竹内さんと合った割合を、
//      関係の欄が届いた番 と 届かなかった番 で並べる（同じ数え方は check-conductor の core:conductor）。スイッチが off の間は届いた番が0＝比べない。
import { RELATION_SWITCHES, RELATION_PARTS } from "../../app/lib/relation-wire";

export const RELATION_MARKS: readonly string[] = RELATION_PARTS.map((p) => RELATION_SWITCHES[p].mark);
export const marksOfDigest = (mtk: unknown): string[] => (typeof mtk === "string" && mtk ? mtk.split(",").filter((k) => RELATION_MARKS.includes(k)) : []);
const fam = (t: string | null | undefined) => (t === "property_send" || t === "property_recommendation" ? "property" : String(t ?? ""));

export type LinkTurn = { marks: readonly string[]; decMode: string | null; decAction: string | null; staffAix: readonly string[] };
/** 道が竹内さんと合ったか（check-conductor の数え方と同じ: AIX の番は種類まで・返信の番は判断も返信なら合う） */
export function pathOk(t: LinkTurn): boolean {
  const dec = t.decMode === "aix" ? fam(t.decAction) : "";
  const st = t.staffAix.filter(Boolean).map(fam);
  return st.length ? !!dec && dec === st[0] : !dec;
}
export type LinkRow = { mark: string; held: number; heldTurns: number; heldOk: number };
export type LinkSummary = { decisions: number; rows: LinkRow[]; anyHeld: { n: number; ok: number }; notHeld: { n: number; ok: number } };
/** decisions＝期間のブレインの記録の digest.mtk の並び・turns＝竹内さんの番（直前の判断つき） */
export function relationLinkOf(decisions: readonly unknown[], turns: readonly LinkTurn[]): LinkSummary {
  const rows: LinkRow[] = RELATION_MARKS.map((mark) => ({ mark, held: 0, heldTurns: 0, heldOk: 0 }));
  for (const d of decisions) for (const m of marksOfDigest(d)) rows.find((r) => r.mark === m)!.held++;
  const anyHeld = { n: 0, ok: 0 }, notHeld = { n: 0, ok: 0 };
  for (const t of turns) {
    const ok = pathOk(t);
    const ms = t.marks.filter((m) => RELATION_MARKS.includes(m));
    for (const m of ms) { const r = rows.find((x) => x.mark === m)!; r.heldTurns++; if (ok) r.heldOk++; }
    const b = ms.length ? anyHeld : notHeld; b.n++; if (ok) b.ok++;
  }
  return { decisions: decisions.length, rows, anyHeld, notHeld };
}
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
export function relationLinkLines(s: LinkSummary): string[] {
  return [
    `関係の地図の届きと効き（ブレインの記録 ${s.decisions}・竹内さんの番 ${s.anyHeld.n + s.notHeld.n}）`,
    ...s.rows.map((r) => `- ${r.mark}: 届いた記録 ${r.held}・竹内さんの番 ${r.heldTurns} で道の一致 ${pct(r.heldOk, r.heldTurns) ?? "—"}%`),
    `- 関係の欄が届いた番 ${s.anyHeld.n} で道の一致 ${pct(s.anyHeld.ok, s.anyHeld.n) ?? "—"}%／届かなかった番 ${s.notHeld.n} で ${pct(s.notHeld.ok, s.notHeld.n) ?? "—"}%${s.anyHeld.n ? "" : "（スイッチが off＝比べない）"}`,
  ];
}
/** quality_daily の行（day は JST の日） */
export function relationLinkQuality(s: LinkSummary, day: string, source: string) {
  return [
    ...s.rows.map((r) => ({ day, metric: `relation:held:${r.mark}`, scope: "all", value: r.held, n: s.decisions, detail: { heldTurns: r.heldTurns, heldOk: r.heldOk }, source })),
    { day, metric: "relation:path_match_held", scope: "takeuchi", value: pct(s.anyHeld.ok, s.anyHeld.n), n: s.anyHeld.n, source },
    { day, metric: "relation:path_match_not_held", scope: "takeuchi", value: pct(s.notHeld.ok, s.notHeld.n), n: s.notHeld.n, source },
  ];
}
