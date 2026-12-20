// scripts/lib/exam-compare-gate.ts — 積む前の関所: 「全部の問題が両方で解けても判断に使えない」依頼を見つける（純関数・LLM なし・DB なし・費用0）
//
// 2026-12-12 晩 作業員R4（統括役の頼み (E) 優先1「判断に使えない試験を積む前の関所で止める」・竹内さん 12/12「質の恐れの無い削りは進めてよい」）:
//   比べた問題の線（exam-compare-line・EXAM_COMPARE_LINE_EFF=on は試験の作業ツリーで on）は「狙いが全部比べられ・比べた ≥ max(3, 8割)」。
//   ところが積む前の点検（exam-preflight の minCompare）は min(2, 問題の数) のままで、線と食い違っていた。12/09 15時〜12/11 の晩に、
//   最もよく行って（全部の問題が両方で解けて）も線に届かない依頼が流れていた:
//     ・問題が 1〜2問（線 3問に届かない）: c-pair-brain-f-1210（2/2問）・f-ack-addon-q572b-1209n（1/1問）
//     ・分けた依頼（-p2 等）に狙い（--eff）が1つも入っていない（分ける時に狙いをそのまま写す）: c-equip-defer-bringin-1209n-p2（5/5問比べたのに使えない）・
//       d-fc-keep-check-1211-p2・c-ref-anchor-1211-p1
//   ここでは compareLine を「全部比べられた」として当て、それでも使えない分（＝流せば必ず判断に使えない）を積む前に出す。
//   網の null（審査の事情で Claude に回る）は前の記録の率で当てても半分は外れる（12/09 15時以降 75本: 率≥0.8 で当たった7本のうち使えた3本）＝ここでは扱わない。
//
// スイッチ EXAM_ADD_COMPARE_GATE: 既定 "warn"＝記録だけ（ログと exam-cache/compare-gate.jsonl・積むのは止めない）／"on"＝断る（--force で越える）／"off"＝何もしない。
import { compareLine } from "./exam-compare-line";

export type CompareGateMode = "off" | "warn" | "on";
export function compareGateMode(env: Record<string, string | undefined> = process.env): CompareGateMode {
  const v = String(env.EXAM_ADD_COMPARE_GATE ?? "").trim().toLowerCase();
  return v === "off" ? "off" : v === "on" ? "on" : "warn";
}

export type ComparePart = { label: string; ids: readonly string[] };
export type CompareGateHit = { label: string; n: number; need: number; why: string };
export type CompareGateResult = { hits: CompareGateHit[]; line: string };

/**
 * 分けた後の依頼ごとに、全部の問題が両方で解けても線に届かない物（純関数）。
 * compareLineOn=false（線を使わない作業ツリー）の時は、1問でも欠ければ使えない今の判断のままなので、ここでは何も出さない。
 */
export function compareGate(parts: readonly ComparePart[], o: { eff?: readonly string[]; guards?: readonly string[]; compareLineOn: boolean; dig?: boolean }): CompareGateResult {
  if (!o.compareLineOn || o.dig) return { hits: [], line: "" };
  const hits: CompareGateHit[] = [];
  for (const p of parts) {
    if (!p.ids.length) continue;
    const best = compareLine({ ids: p.ids, compared: p.ids, eff: o.eff, guards: o.guards });
    if (best.usable) continue;
    const why = !best.targets.length
      ? (o.eff?.length ? `狙い（--eff=${o.eff.join(",")}）が1つも入っていない` : "守りの問題だけ")
      : `問題が ${p.ids.length}問＝線 ${best.need}問に届かない`;
    hits.push({ label: p.label, n: p.ids.length, need: best.need, why });
  }
  const line = hits.length ? `全部解けても判断に使えない依頼 ${hits.length}本: ${hits.map((h) => `${h.label}（${h.why}）`).join("・")}` : "";
  return { hits, line };
}
