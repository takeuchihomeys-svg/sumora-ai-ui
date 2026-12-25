// scripts/lib/exam-scene-pii.ts — 試験の場面に申込の書類・個人の値の通を入れない（作る時の足しの後の切り・送る前の最後の門）
//
// 2026-12-24 W2（q729・統括役 12/24「個人情報に関わるので、#1640 より前に直してください」）:
//   brain-exam-add の buildProblem は、申込の書類の切り（cutBeforeApplicationMaterial）を先に当て、その後で古い引用の写し（EXAM_OLD_QUOTE_COPY）を
//   場面の頭に足していた＝足した通は切りを通っていなかった。q729 は約49日前のこちらの通（申込フォームの欄）が場面の頭に入った（595問中1問）。
//   なぜ3段: ①足す通は「こちらの通だけ（お客様の通は書類の恐れ）」で選び、こちらの通も申込フォームの欄を送る事を見ていなかった
//            ②切りは場面を組む途中の1か所だけで、組み終えた後に当てる所が無かった
//            ③作った問題（problems.json・共有の置き場）と送る前の試験の係に、場面の個人の値を見る門が無かった
//   直し: 足す通にも1通ずつ切りを当てて外す（dropApplicationMaterial）／組み終えた場面にもう一度切りを当てる（lateSceneCutReason）／
//         係が問題を読む時に、場面に印が残る問題は回さない（problemSceneMaterial・EXAM_SCENE_PII_GATE・既定 on）
import { applicationMaterialReason, cutBeforeApplicationMaterial } from "../../app/lib/test-pii-guard";

type Texted = { text?: string | null };

/** 場面に足す通（古い引用の写しなど）から、申込の書類・個人の値の通を外す。外した数と理由（本文は返さない） */
export function dropApplicationMaterial<T extends Texted>(msgs: readonly T[]): { kept: T[]; dropped: number; reasons: string[] } {
  const kept: T[] = [], reasons: string[] = [];
  for (const m of msgs) {
    const r = applicationMaterialReason(m.text ?? "");
    if (r) reasons.push(r); else kept.push(m);
  }
  return { kept, dropped: reasons.length, reasons };
}

/** 場面を組み終えた後の最後の切り（足した通も含めて、もう一度当てる）。当たれば理由・無ければ null */
export function lateSceneCutReason<T extends Texted>(scene: readonly T[]): string | null {
  const c = cutBeforeApplicationMaterial(scene);
  return c.cutAt === null ? null : `申込の書類・個人の値（${c.reason}）が場面に入っている（組み終えた後の切り）`;
}

/** 作った問題の場面（context の t）に申込の書類・個人の値の印が残っていないか。当たった通の位置と理由（本文は返さない） */
export function problemSceneMaterial(p: { context?: ReadonlyArray<{ t?: string | null }> | null }): Array<{ index: number; reason: string }> {
  const out: Array<{ index: number; reason: string }> = [];
  (p.context ?? []).forEach((m, index) => {
    const reason = applicationMaterialReason(m?.t ?? "");
    if (reason) out.push({ index, reason });
  });
  return out;
}

/** EXAM_SCENE_PII_GATE（既定 on・off で止める）: 試験の係が、場面に印が残る問題を回さない */
export function scenePiiGateOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.EXAM_SCENE_PII_GATE ?? "").trim().toLowerCase() !== "off";
}

/**
 * 作った問題から、場面の印の通を外す（データの直し用・q729 の形）。引用の印は作る時（buildProblem）と同じ決まりで付け直す:
 *   q は引用の先（lm）が場面に残る時だけ・lm（と img）は場面の通がそれを引用している時だけ。
 * 返すのは直した問題と、外した通の位置（本文は返さない）
 */
export function stripSceneMaterial<P extends { context?: Array<Record<string, unknown>> | null }>(p: P): { problem: P; removed: number[] } {
  const ctx = p.context ?? [];
  const hits = new Set(problemSceneMaterial({ context: ctx as Array<{ t?: string | null }> }).map((h) => h.index));
  if (!hits.size) return { problem: p, removed: [] };
  const kept = ctx.filter((_, i) => !hits.has(i));
  const str = (x: unknown): string | null => (typeof x === "string" && x ? x : null);
  const keptLm = new Set(kept.map((m) => str(m.lm)).filter((x): x is string => !!x));
  const keptQ = new Set(kept.map((m) => str(m.q)).filter((x): x is string => !!x && keptLm.has(x)));
  const fixed = kept.map((m) => {
    const out: Record<string, unknown> = { ...m };
    const q = str(m.q), lm = str(m.lm);
    if (q && !keptLm.has(q)) delete out.q;
    if (lm && !keptQ.has(lm)) { delete out.lm; delete out.img; }
    return out;
  });
  return { problem: { ...p, context: fixed }, removed: [...hits].sort((a, b) => a - b) };
}
