// scripts/lib/exam-queue-flow.ts — 係の列の流れ（純関数・2026-12-06 作業員D・統括役の頼み）
//
// 12/05 の晩、列の先頭の Claude の組（LLM_TEST_FINAL_CLAUDE=1）の煙の1問が「最後の Claude の1日の上限（今日 66回／上限 60回）」で止まり、
//   煙の1問の判定が「ブレインの呼び出しが届かない＝晩の試験を止める」になって、後ろの D の地図の11組・A の組も全部流れなかった。
//   上限の数え方は JST の日付で正しかった（22:46 JST の煙の1問・12/05 の昼の Claude の組で 229回）。直す所は3つ:
//   ① 依頼ごとの理由（保留・時刻待ち・夜だけ・昼・最後の Claude の上限）で待つ依頼は、後ろの依頼を止めない（先頭の詰まりを作らない）
//   ② 最後の Claude の組は、今日の回数＋この組の回数が上限を超えるなら、JST の日付が変わるまで後ろに回す（流してから途中で止まらない）
//   ③ 煙の1問が最後の Claude の上限で止まったのは「届かない」ではない＝分からない（晩の試験を止めない）。煙の1問は DeepSeek で流す
//   止める: EXAM_NO_HEAD_BLOCK=off（①）・EXAM_FINAL_CLAUDE_DAY_HOLD=off（②）

type Env = Record<string, string | undefined>;
const off = (env: Env, k: string) => (env[k] ?? "").trim().toLowerCase() === "off";

export function noHeadBlockOn(env: Env = {}): boolean { return !off(env, "EXAM_NO_HEAD_BLOCK"); }
export function finalClaudeDayHoldOn(env: Env = {}): boolean { return !off(env, "EXAM_FINAL_CLAUDE_DAY_HOLD"); }

/** その依頼だけの理由か（後ろの依頼は流してよい）。PC 全体の理由（本数・tsc・メモリ・混雑・本番の調子・漏れの番人・煙の止め）は false */
export function jobSpecificWhy(why: string): boolean {
  const w = String(why ?? "");
  return /^保留（/.test(w)
    || /^\d{4}-\d{2}-\d{2}T[\d:.]+Z? から$/.test(w)
    || /^夜だけの依頼/.test(w)
    || /^最後の Claude の1日の上限/.test(w)
    || /^昼（JST/.test(w)
    || /^晩の実際の額/.test(w); // 2026-12-24 作業員W2（#1625・EXAM_NIGHT_CAP_ACTUAL）: 晩の実際の呼び出し＋この依頼の見込みが上限を越える＝この依頼だけ後ろへ（見込みの小さい依頼は流れる）
}

/** JST の次の日の 0時（ISO） */
export function nextJstDayIso(nowMs: number): string {
  const j = nowMs + 9 * 3_600_000;
  return new Date(j - (j % 86_400_000) + 86_400_000 - 9 * 3_600_000).toISOString();
}

/** 最後の Claude の組を後ろに回す理由（純関数・回せない時 null）。used＝今日（JST）すでに出した回数・planned＝この組の見込みの回数 */
export function finalClaudeDayHoldWhy(o: { used: number | null; planned: number; max: number | null; nowMs: number }): string | null {
  if (o.max == null || o.used == null) return null; // 上限なし・数えられない時は止めない（今と同じ）
  if (o.used + Math.max(0, o.planned) <= o.max) return null;
  const until = new Date(Date.parse(nextJstDayIso(o.nowMs)) + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");
  return `最後の Claude の1日の上限（今日 ${o.used}回＋この組 ${o.planned}回 ＞ 上限 ${o.max}回）＝JST の日付が変わる ${until} まで後ろに回す`;
}

/** 煙の1問の出力が、最後の Claude の1日の上限で止まった物か（届かないのではない＝分からない） */
export const FINAL_CLAUDE_CAP_RE = /最後の Claude（LLM_TEST_FINAL_CLAUDE=1）は今日 \d+回で上限 \d+回に達した/;
export function smokeStoppedByClaudeCap(out: string): boolean { return FINAL_CLAUDE_CAP_RE.test(String(out ?? "")); }

/** 煙の1問の env: 最後の Claude の印を外して DeepSeek で流す（届くかを見るだけ・Claude の1日の上限を使わない） */
export function smokeEnvOf(env: Record<string, string>): Record<string, string> {
  const out = { ...env };
  delete out.LLM_TEST_FINAL_CLAUDE;
  return out;
}
