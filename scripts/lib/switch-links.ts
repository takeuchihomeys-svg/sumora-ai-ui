// scripts/lib/switch-links.ts — スイッチのつながりの表（純関数・LLM なし・作業員L・2026-11-29）
// 竹内さん 11/29「ちゃんとスイッチも連携できる部分はちゃんと連携していくかたちで・ブレインは実際の人間の脳のように質高く強化されていくように」（統括役の頼み）。
//   連携の地図（app/lib/linkage-map.ts）の行ごとに、作る側のスイッチ（row.switches）→ 作る物（row.key）→ 読む側（row.readers の地図の行の作る側のスイッチ＋row.readerSwitches）を並べ、
//   穴を2種類出す:
//     ① 作る側が on なのに読む側が off（作っても使われていない）
//     ② 読む側が on なのに作る側が off（読んでも届かない）
//   状態はコードの既定（LINKAGE_SWITCH_DEFAULTS・本番の env の控えがあれば上書き）。shadow は作る側・読む側とも on（統括の指示書 CONDUCTOR_BRIEF のように shadow が「集めて使う」最大の段の部品がある）。
//   log・record だけは読む側で off（記録だけで読んで使わない）
//   試験の土台（scripts/lib/exam-foundation.ts の autoQueuePicks）は、SWITCH_LINK_COMBO=on の時、選んだスイッチの読む側・作る側で off の物を同じ組に入れる（作る側だけ on にして読む側が off のままにしない）。
import type { LinkageRow } from "../../app/lib/linkage-map";

export type SwState = { value: string; on: boolean };
export type SwitchEdge = { row: string; key: string; producers: string[]; readers: string[]; readerRows: string[] };
export type LinkHole = { kind: "unused" | "unreached"; row: string; key: string; on: string[]; off: string[] };
const lower = (v: string) => v.trim().toLowerCase();
export const producerOn = (v: string): boolean => !["off", "0", "false", "なし", "", "?"].includes(lower(v));
export const readerOn = (v: string): boolean => producerOn(v) && !["log", "record"].includes(lower(v));

/** 地図の行 → 作る側→読む側の辺（読む側のスイッチ＝readerSwitches ∪ 読む行の作る側のスイッチ） */
export function switchEdgesOf(rows: ReadonlyArray<LinkageRow>): SwitchEdge[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return rows.map((r) => {
    const readerRows = r.readers.filter((x) => byId.has(x));
    const readers = [...new Set([...r.readerSwitches, ...readerRows.flatMap((x) => byId.get(x)!.switches)])].filter((s) => !r.switches.includes(s));
    return { row: r.id, key: r.key, producers: [...r.switches], readers, readerRows };
  }).filter((e) => e.producers.length || e.readers.length);
}

/** 穴の2種類（純関数）。値は name → 今の値（コードの既定か本番の値） */
export function linkHolesOf(edges: ReadonlyArray<SwitchEdge>, valueOf: (name: string) => string): LinkHole[] {
  const out: LinkHole[] = [];
  for (const e of edges) {
    if (!e.producers.length || !e.readers.length) continue;
    const pOn = e.producers.every((s) => producerOn(valueOf(s)));
    const rOff = e.readers.filter((s) => !readerOn(valueOf(s)));
    const rOn = e.readers.filter((s) => readerOn(valueOf(s)));
    if (pOn && rOff.length) out.push({ kind: "unused", row: e.row, key: e.key, on: e.producers, off: rOff });
    const pOff = e.producers.filter((s) => !producerOn(valueOf(s)));
    if (pOff.length && rOn.length) out.push({ kind: "unreached", row: e.row, key: e.key, on: rOn, off: pOff });
  }
  return out;
}

/** あるスイッチと組で試すべき相手（作る側なら読む側・読む側なら作る側）のうち今 off の物 */
export function linkedOffPartners(sw: string, edges: ReadonlyArray<SwitchEdge>, valueOf: (name: string) => string): string[] {
  const out = new Set<string>();
  for (const e of edges) {
    if (e.producers.includes(sw)) for (const r of e.readers) if (!readerOn(valueOf(r))) out.add(r);
    if (e.readers.includes(sw)) for (const p of e.producers) if (!producerOn(valueOf(p))) out.add(p);
  }
  out.delete(sw);
  return [...out].sort();
}
export const switchLinkComboOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => lower(env.SWITCH_LINK_COMBO ?? "") === "on";

/** 朝の1枚の1行（①・② の数と上位3） */
export function linkHolesMorningLine(holes: ReadonlyArray<LinkHole>): string {
  const u = holes.filter((h) => h.kind === "unused"), r = holes.filter((h) => h.kind === "unreached");
  const top = (xs: ReadonlyArray<LinkHole>) => xs.slice(0, 3).map((h) => `${h.row}（${h.off.join("・")} が off）`).join("・") || "なし";
  return `- スイッチのつながりの穴: ①作っても使われない ${u.length}（${top(u)}）・②読んでも届かない ${r.length}（${top(r)}）（scripts/build-switch-links.ts・コードの既定で見た）`;
}
