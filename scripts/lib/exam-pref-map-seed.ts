// scripts/lib/exam-pref-map-seed.ts — 試験の時に、こだわりの地図を埋め戻しと同じ作りで入れる（純関数・作業員C・2026-12-09・統括役の頼み）
//
// 見つけた事（memory/pref_map_consumers_plan_1209.md）: 試験の材料（problems.json の pc）にも、試験用の会話の条件の行にも地図が無い＝
//   地図を使う側のスイッチを on にしても材料が空のまま（悪化0 は出るが効き目は測れない）。
// 旗 EXAM_PREF_MAP_SEED=columns（EXAM_ 始まり＝スイッチではない・既定 off）:
//   - brain-exam が問題の pc を試験用の会話の行に写す時に、埋め戻し（scripts/pref-map-backfill.ts）と同じ純関数 backfillOf で地図を作り、
//     condition_tiers.pref_map に入れる（登録の列だけから・src=columns）。
//   - 前（main）の子にも同じ旗が渡る（EXAM_ は指紋の外＝defaultEnvOf が残す）・構成の鍵に prefMapSeed を足す（種なしの前の答えと比べない）
//   - condition_tiers を控えて戻す。戻せなかった時のために、種の地図には印（conv=examseed）を付け、次の回の始めに必ず外す
//   - 入れた番は印 material_marks.pref_map_seed＝項目の数
import { backfillOf } from "./pref-map-backfill-core";
import type { PrefMap } from "../../app/lib/pref-map";

export const EXAM_PREF_MAP_SEED_ENV = "EXAM_PREF_MAP_SEED";
/** 種の地図の印（PrefMap.conv は8字に切られる） */
export const EXAM_SEED_CONV = "examseed";

export function prefMapSeedMode(env: Record<string, string | undefined> = process.env): "columns" | null {
  return String(env[EXAM_PREF_MAP_SEED_ENV] ?? "").trim().toLowerCase() === "columns" ? "columns" : null;
}

/** 見出しの1行（スイッチの指紋の隣に出す） */
export function seedFpText(env: Record<string, string | undefined> = process.env): string {
  return prefMapSeedMode(env) ? "地図の種: columns（EXAM_PREF_MAP_SEED・埋め戻しと同じ作り）" : "地図の種: なし";
}

/** 種の地図か（印 conv=examseed） */
export function isExamSeeded(ct: unknown): boolean {
  if (!ct || typeof ct !== "object") return false;
  const pm = (ct as Record<string, unknown>).pref_map;
  return !!pm && typeof pm === "object" && (pm as Record<string, unknown>).conv === EXAM_SEED_CONV;
}

/** 種の地図を外した condition_tiers（種でなければそのまま・外して空になれば null） */
export function stripExamSeed(ct: unknown): unknown {
  if (!isExamSeeded(ct)) return ct ?? null;
  const rest = { ...(ct as Record<string, unknown>) };
  delete rest.pref_map;
  return Object.keys(rest).length ? rest : null;
}

/**
 * 問題の pc から種の condition_tiers を作る（埋め戻しと同じ backfillOf・前の地図は見ない＝問題ごとに作り直す）。
 *   base は試験用の会話の行の今の condition_tiers（種を外した物）。段 tiers・search_mode 等はそのまま残し、pref_map だけ入れる。
 *   作れない（条件の列が空・読める項目が0）時は base のまま・n=0
 */
export function seedConditionTiers(pc: Record<string, unknown> | null | undefined, at: string, base: unknown): { tiers: unknown; n: number; why: string } {
  const b = stripExamSeed(base);
  if (!pc) return { tiers: b, n: 0, why: "pc なし" };
  const r = backfillOf({ ...pc, id: "exam-seed", status: null, condition_tiers: null }, at);
  if (!r.next) return { tiers: b, n: 0, why: r.why };
  const map: PrefMap = { ...r.next, conv: EXAM_SEED_CONV };
  const bo = b && typeof b === "object" ? (b as Record<string, unknown>) : {};
  return { tiers: { ...bo, pref_map: map }, n: map.items.length, why: r.why };
}
