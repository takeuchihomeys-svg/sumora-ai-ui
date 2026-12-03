// app/lib/counter-kitchen-image-judge.ts — カウンターキッチンの画像の読み（property_pickups.image_facts.counter_kitchen）を物件の判定の設備の照合に受ける（純関数・既定 off）
//
// 2026-11-21 作業員K2（統括役の頼み・作業員G の画像の読み COUNTER_KITCHEN_IMAGE_READ・2案目 78ba49509 の目の監査 22件・誤り0）。
//   資料の文字でカウンターキッチンが「記載なし（unlisted）」の候補に、G が画像を読んで image_facts.counter_kitchen を入れる（true＝有る・false＝無い・null＝分からない）。
//   判定は資料の文字だけで作られた後なので、その値を設備の照合の行（want.key=counter_kitchen・result=unlisted）に当て、
//   既存の property-brain.applyEquipmentMatch で点・判定・理由を付け直す（true は ok・false は ng・null は今まで通り unlisted）。
//   当てるのは送る前の候補（pickup-rejudge-equipment と同じ道・お客様がカウンターキッチンを希望している行だけ＝照合の行がある行）。
// ■ スイッチ COUNTER_KITCHEN_IMAGE_JUDGE: 既定 off／on
// テスト: app/lib/__tests__/counter-kitchen-image-judge.test.ts
import type { EquipmentMatch } from "./listing-equipment";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export function counterKitchenImageJudgeOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return String(env.COUNTER_KITCHEN_IMAGE_JUDGE ?? "").trim().toLowerCase() === "on";
}

/** 画像の読みの値（true／false／それ以外は null） */
export function counterKitchenImageValue(imageFacts: unknown): boolean | null {
  const v = imageFacts && typeof imageFacts === "object" ? (imageFacts as Record<string, unknown>).counter_kitchen : null;
  return v === true ? true : v === false ? false : null;
}

/**
 * 2026-12-04 作業員A（台帳 #476 の続き・朝の1枚「カウンターキッチンの有無が届いていない」・統括役 08:16）:
 *   物件の画像の分析（/api/property-pickups/analyze・pickup-auto-analyze → property_pickups.image_analysis.kitchen の字「壁付け・ガス・2口」「対面・システムキッチン」）には
 *   キッチンの向きが有るのに、AIX の欄（equipment.facts.counter_kitchen・image_facts.counter_kitchen）にも判定にも届いていなかった。
 *   30日の行 629 のうち、資料・画像には有るのに欄が空の 64行は全部この分析の字が元（壁付け 58・対面 6・資料の字が元は 0）。
 *   COUNTER_KITCHEN_FROM_ANALYSIS（既定 off）の時だけ、image_facts.counter_kitchen が決まっていない行で分析の字の向きを使う。
 *   言い換えは竹内さんの決め 11/30（設備の言い換えは「あり」）: 対面・カウンター・アイランド・ペニンシュラ＝有る／壁付け＝無い／どちらも無い・両方ある・「非対面」は分からない
 */
export const counterKitchenFromAnalysisOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => stagedOn("COUNTER_KITCHEN_FROM_ANALYSIS", env, STAGE_OFF);
/**
 * 画像の分析の kitchen（字か {type}）→ false（壁付け）／null（分からない）。「有る（true）」は返さない。
 * 2026-12-04 作業員A（目の監査・統括役の決め）: 保存の資料の画像 16件で、壁付け 15件は全部正しく、対面 1件は誤り（間取り図・写真とも壁付けのキッチン）。
 *   有ると言い過ぎる向きで外れたので、分析の字は「壁付け＝無い」だけに使い、対面・カウンター等は分からない扱い。
 *   有るは画像の読み（image_facts.counter_kitchen）か資料の字（equipment.facts）がある時だけ
 */
export function counterKitchenOfAnalysis(imageAnalysis: unknown): boolean | null {
  const k = imageAnalysis && typeof imageAnalysis === "object" ? (imageAnalysis as Record<string, unknown>).kitchen : null;
  const s = typeof k === "string" ? k : k && typeof k === "object" ? String((k as Record<string, unknown>).type ?? "") : "";
  const t = s.normalize("NFKC");
  const yes = /(?<!非)対面|カウンター|アイランド|ペニンシュラ/.test(t);
  const no = /壁付|壁向き|壁面/.test(t);
  return no && !yes ? false : null;
}
/** 画像の読み（image_facts）が先・決まっていなければ分析の字（スイッチ on の時だけ） */
export function counterKitchenValueWith(imageFacts: unknown, imageAnalysis: unknown, env?: Env): boolean | null {
  const v = counterKitchenImageValue(imageFacts);
  if (v != null) return v;
  return counterKitchenFromAnalysisOn(env) ? counterKitchenOfAnalysis(imageAnalysis) : null;
}

/** 照合のカウンターキッチンの行が unlisted で、画像の読みが決まっている時だけ、その行を ok／ng にした照合を返す（変わらない時は null） */
export function applyCounterKitchenImage(m: EquipmentMatch, imageVal: boolean | null): EquipmentMatch | null {
  if (imageVal == null) return null;
  let changed = false;
  const rows = m.rows.map((r) => {
    if (r.want.key !== "counter_kitchen" || r.result !== "unlisted") return r;
    changed = true;
    const ok = r.want.mode === "ng" ? !imageVal : imageVal;
    return { ...r, result: (ok ? "ok" : "ng") as "ok" | "ng", mark: ok ? "○" : "×", why: imageVal ? "画像（間取り図・資料の画像）でカウンターキッチンと読めた" : "画像（間取り図・資料の画像）で壁付けと読めた" };
  });
  if (!changed) return null;
  return {
    rows,
    ok: rows.filter((r) => r.result === "ok").length,
    ng: rows.filter((r) => r.result === "ng").length,
    unlisted: rows.filter((r) => r.result === "unlisted").length,
    strongNg: rows.some((r) => r.result === "ng" && r.want.strong),
  };
}
