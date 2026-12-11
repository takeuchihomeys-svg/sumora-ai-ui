// app/lib/h4-cell-strip.ts — 往復の型（PAIR_MATRIX）がブレインの方向を上書きした番で、ブレインの本質に無い確認の約束（H4）を出口で消す（純関数・DB/LLM なし）
//
// 2026-12-10 作業員F（統括役の決め・はたけ 54f412ce の型・read-to-use ⑧ の30日の数え）:
//   送った番 850 のうち H4 が下書きに残った番 11: スタッフは確認を送らなかった 7・スタッフも確認を送った 4（型なし2・PD_QUESTION1・PS_POSITIVE1）。
//   全体で消すと誤り4＝全体の線は引けない。型が方向の先頭に立った番で、型が CR_ANY・ANY_QUESTION・PS_QUESTION・ANY_FAREWELL の時だけ 5/5 正しい（誤り0・n=5 と少ない）。
//   出口の書き換えは誤削除0の線だけ入れる決まり（おかしな文を1通見つけた時の 5）。この4型だけ・既定 off・C の4型×2問（消すのが正しい番／スタッフも確認を送った番の守り）で段を決める。
//   消すのは「確認の約束」の1文がその行のすべての時だけ（行の途中の一部は消さない＝誤削除を避ける）。消した後に本文が残らない時は消さない。
//   スイッチ H4_CELL_STRIP（段階で読む・既定 off）
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { auditDraftAgainstContract, type TurnContract } from "./turn-contract";
import { findConfirmPromiseSentence } from "./final-check-brain-align";
import { cellFirst } from "./root-cause-diff";

type Env = Record<string, string | undefined>;
export const h4CellStripOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("H4_CELL_STRIP", env, STAGE_OFF);
/** 30日で誤り0だった型（read-to-use-1210 ⑧） */
export const H4_STRIP_CELLS: ReadonlySet<string> = new Set(["CR_ANY", "ANY_QUESTION", "PS_QUESTION", "ANY_FAREWELL"]);

const tailOf = (s: string) => s.normalize("NFKC").replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}！!。\s]+$/gu, "").trim();

export function h4CellStrip(i: {
  draft: string; contract: TurnContract | null | undefined; cellId: string | null | undefined; effectiveDir: string | null | undefined;
  lastStaffTexts: ReadonlyArray<string>; env?: Env;
}): { text: string; removed: string } | null {
  if (!h4CellStripOn(i.env) || !i.contract || !i.cellId || !H4_STRIP_CELLS.has(i.cellId) || !cellFirst(i.effectiveDir ?? null)) return null;
  if (!auditDraftAgainstContract(i.draft, i.contract, i.lastStaffTexts).some((m) => m.startsWith("H4"))) return null;
  const hit = findConfirmPromiseSentence(i.draft, i.env);
  if (!hit) return null;
  const want = tailOf(hit);
  const lines = String(i.draft).split("\n");
  const idx = lines.findIndex((l) => tailOf(l) === want);
  if (idx < 0) return null; // 行の一部だけの約束は消さない
  const rest = lines.filter((_, k) => k !== idx);
  const text = rest.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text.replace(/\s/g, "")) return null;
  return { text, removed: lines[idx].trim().slice(0, 80) };
}
