// app/lib/brain-cond-original.ts — ブレインの顧客条件の列の値の横に「元の言い方」を並べる（純関数＋スイッチ・DB/LLM に触れない）
//
// 2026-12-11 作業員F（統括役・竹内さん 12/11 昼「何でこれ読みとるの弱いのか ブレイン判断できていないのか いろんな角度でりかいできていないのか
//   細部にこだわって強化する」・KB P1）:
//   今日の型（自転車・から・3キロの起点・並べた駅名・間取りの文・築年の言い方）は、決定論の読みが列に書いた値と、お客様の元の言い方が
//   材料の別々の所にあり（エリアは顧客条件の頭・元の言い方は「その他要望」の中の1行）、ブレインが並べて見られなかった。
//   列の値のすぐ横に元の言い方を置き、食い違い（例: 列は電車の駅の列挙・元は「自転車で20分」）にブレインが気づけるようにする。
// 決まり:
//   - 材料は今ある物だけ: other_requests の「エリアの元の言い方: 」「間取りの元の言い方: 」の行と、desired_area_note（書いた後に
//     desired_area が変わっていない時だけ・area-note-fresh）。新しく読まない。
//   - 列の値と同じ言い方なら出さない（材料を増やさない）。長い時は 80 字で切る。
// スイッチ BRAIN_COND_ORIGINAL_SIDE（段で読む・既定 off）。off は "" を返す＝今と同じ。
import { stagedOnGlobal } from "./staged-global";
import { AREA_ORIGINAL_NOTE_HEAD } from "./desired-area-stations";
import { FLOOR_PLAN_ORIGINAL_NOTE_HEAD } from "./floor-plan-column";
import { areaNoteFresh } from "./area-note-fresh";

type Env = Record<string, string | undefined>;
export const brainCondOriginalSideOn = (env?: Env) => stagedOnGlobal("BRAIN_COND_ORIGINAL_SIDE", env);

export type CondOriginalRow = {
  desired_area?: string | null; floor_plan?: string | null; other_requests?: string | null;
  desired_area_note?: string | null; desired_area_note_fp?: string | null;
} | null | undefined;

const MAX = 80;
const clip = (s: string) => (s.length > MAX ? s.slice(0, MAX) + "…" : s);
const same = (a: string, b: string) => a.normalize("NFKC").replace(/\s+/g, "") === b.normalize("NFKC").replace(/\s+/g, "");
export const noteLineOf = (other: string | null | undefined, head: string): string | null => {
  const l = String(other ?? "").split(/\r?\n/).map((x) => x.trim()).find((x) => x.startsWith(head));
  return l ? l.slice(head.length).trim() || null : null;
};

/** 列の値の後ろに付ける「（元の言い方「…」・意味「…」）」。無い・同じ・off は "" */
export function condOriginalSuffix(pc: CondOriginalRow, field: "area" | "floor_plan", on: boolean = brainCondOriginalSideOn()): string {
  if (!on || !pc) return "";
  const parts: string[] = [];
  if (field === "area") {
    const col = String(pc.desired_area ?? "").trim();
    const original = noteLineOf(pc.other_requests, AREA_ORIGINAL_NOTE_HEAD);
    if (original && !same(original, col)) parts.push(`元の言い方「${clip(original)}」`);
    const note = areaNoteFresh(pc) ? String(pc.desired_area_note ?? "").trim() : "";
    if (note && !same(note, col) && !(original && same(note, original))) parts.push(`意味「${clip(note)}」`);
  } else {
    const col = String(pc.floor_plan ?? "").trim();
    const original = noteLineOf(pc.other_requests, FLOOR_PLAN_ORIGINAL_NOTE_HEAD);
    if (original && !same(original, col)) parts.push(`元の言い方「${clip(original)}」`);
  }
  return parts.length ? `（${parts.join("・")}）` : "";
}
