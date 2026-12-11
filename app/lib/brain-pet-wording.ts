// app/lib/brain-pet-wording.ts — ブレインの材料のペットの書き方（純関数・2026-12-11 作業員D・統括役の頼み・F の調べ）
//
// property_conditions.pet は「ペット可の物件が要るか」の印。false は「ペットの希望なし」の意味（お客様がペットを言っていなくても false の人がいる）。
//   画面は「なし」、AIX の材料は「不要」と書くのに、ブレインの材料（brain-core の「顧客条件」と「検索条件」の2行）だけ
//   「ペット: 不可」と書いていた＝「ペット不可の物件を望む」とも読める字。
// BRAIN_PET_FALSE_WORDING（段・既定 off）が on の時:
//   顧客条件: true →「ペット: 可（必須）」／false・null → 書かない
//   検索条件: true →「可（必須）」／false →「希望なし」／null →「未設定」（今と同じ）
// off の時は今の字のまま（顧客条件 true「可」false「不可」・検索条件 true「可」false「不可」null「未設定」）。
// brain-core は今の2行の書き方だけをこの関数に替える（行は足さない・condition-change-scope から再輸出して既存の import の行で読む）。
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const brainPetFalseWordingOn = (env?: Env) => stagedOnGlobal("BRAIN_PET_FALSE_WORDING", env);

/** 「顧客条件」の1項目（書かない時は null） */
export function petCondPart(pet: boolean | null | undefined, on: boolean = brainPetFalseWordingOn()): string | null {
  if (pet == null) return null;
  if (!on) return `ペット: ${pet ? "可" : "不可"}`;
  return pet ? "ペット: 可（必須）" : null;
}

/** 「検索条件」のペットの値 */
export function petSearchValue(pet: boolean | null | undefined, on: boolean = brainPetFalseWordingOn()): string {
  if (pet == null) return "未設定";
  if (!on) return pet ? "可" : "不可";
  return pet ? "可（必須）" : "希望なし";
}
