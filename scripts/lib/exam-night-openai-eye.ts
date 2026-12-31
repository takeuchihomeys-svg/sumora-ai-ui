// scripts/lib/exam-night-openai-eye.ts — 夜の試験の2つ目の目（OpenAI のブレイン）の依頼を作る（純関数・DB なし）
//
// 2026-12-10 作業員F（竹内さん 12/10「オープンAIのAPI月５００ドル使えるから有効的に使うようにする」・統括役の決め (c)）:
//   夜の基準（night-base・DeepSeek）と同じ問題を、ブレインだけ OpenAI（既定 gpt-6.2-sol）で1回流す依頼を、夜の基準を積んだ時に一緒に積む。
//   ・Claude の確かめの置き換えではない（本番のブレインは Claude＝最後の確かめは Claude のまま・test_protocol_brain 4章）。DeepSeek と並ぶ2つ目の目
//   ・夜の基準の控え（nightly-base）は書かない（--baseline-only を付けない＝DeepSeek の基準を上書きしない）
//   ・問題が絞れていない夜（only が空＝全問）は積まない・問題は上限（既定 30）まで
//   ・OpenAI の額は試験の $5〜10 とは別に数える（統括役の決め 12/10・消える特典を使うため）
//   止める: EXAM_NIGHT_OPENAI_EYE=off／モデル: EXAM_NIGHT_OPENAI_EYE_MODEL／上限: EXAM_NIGHT_OPENAI_EYE_MAX
//   2026-12-28 統括役（#1953・竹内さんの決め d2c52b34「試験のopenai１日１０ドルまで」）: 費用の上限を夜の基準（$12）から引き継がず、自分の上限を持つ
//     （EXAM_NIGHT_OPENAI_EYE_CAP_USD・既定 $3＝12/18〜23 の実際 $0.43〜1.85 の上）。係は試験の OpenAI の晩の上限（$10）に収まる時だけ積む（exam-conductor）
type Env = Record<string, string | undefined>;
export const NIGHT_OPENAI_EYE_MAX_DEFAULT = 30;
export const NIGHT_OPENAI_EYE_CAP_USD_DEFAULT = 3;
/** 夜の2つ目の目の費用の上限（$）。正の数＝その額・空や読めない値＝既定 $3 */
export function nightOpenaiEyeCapUsd(env: Env): number {
  const n = Number(String(env.EXAM_NIGHT_OPENAI_EYE_CAP_USD ?? "").trim());
  return String(env.EXAM_NIGHT_OPENAI_EYE_CAP_USD ?? "").trim() && Number.isFinite(n) && n > 0 ? n : NIGHT_OPENAI_EYE_CAP_USD_DEFAULT;
}
export const NIGHT_OPENAI_EYE_MODEL_DEFAULT = "gpt-6.2-sol";
export const nightOpenaiEyeOn = (env: Env) => String(env.EXAM_NIGHT_OPENAI_EYE ?? "").trim().toLowerCase() !== "off";

export function nightOpenaiEyeJob(baseJob: Record<string, unknown> | null, day: string, only: readonly string[], env: Env): { job: Record<string, unknown> | null; why: string } {
  if (!nightOpenaiEyeOn(env)) return { job: null, why: "EXAM_NIGHT_OPENAI_EYE=off" };
  if (!baseJob) return { job: null, why: "夜の基準の依頼が無い" };
  if (!only.length) return { job: null, why: "問題が絞れていない（全問は積まない）" };
  const maxN = Number(String(env.EXAM_NIGHT_OPENAI_EYE_MAX ?? "").trim());
  const ids = [...new Set(only)].sort().slice(0, Number.isFinite(maxN) && maxN > 0 ? Math.floor(maxN) : NIGHT_OPENAI_EYE_MAX_DEFAULT);
  const model = String(env.EXAM_NIGHT_OPENAI_EYE_MODEL ?? "").trim() || NIGHT_OPENAI_EYE_MODEL_DEFAULT;
  const label = `night-oa-${day}`;
  const baseEnv = (baseJob.env ?? {}) as Record<string, string>;
  return {
    why: `${ids.length}問・${model}`,
    job: {
      ...baseJob,
      id: `${String(baseJob.id ?? Date.now())}-oa`, label, owner: "夜の2つ目の目（OpenAI）", switch: "（OpenAI のブレイン）", only: "", repeat: 1, priority: 8, capUsd: nightOpenaiEyeCapUsd(env),
      env: { ...baseEnv, EXAM_BRAIN_PROVIDER: "openai", EXAM_BRAIN_MODEL: model },
      cmds: [`scripts/brain-exam.ts --label=${label} --conv=auto --stage=brain --repeat=1 --only=${ids.join(",")}`],
    },
  };
}
