// scripts/lib/exam-budget-canon.ts — 試験の費用の上限と OpenAI の月の枠の正本（1か所・純・DB も LLM も使わない）
//
// 2026-12-28 統括役（台帳 #1953・柱8）:
//   竹内さんの決め d2c52b34（12/27 23時台「試験のopenai１日１０ドルまで　deepsheekも１日１０ドルまで試験」・07d4d82a「毎晩さらに $20」を置き換え）と
//   OpenAI の月の枠 7d725218（$500）・985dda05（毎月10日に区切る）を、ここだけに置く。
//   今までの止まり: 枠（500・10日）は scripts/ops/exam-runner.ps1 の main の係の env にだけあり、作業員の shell と remote の係では
//     余りの関所が「OpenAI の枠が分からない」で残り $0（frs の作る台本が積む1行を出さない・#1835 の赤の元）。
//     1晩の上限も、余りの関所は 1晩 $20＋足し $20（07d4d82a）のまま・係の晩の上限は OpenAI の依頼を $0 で数えていた（12/27 の試験の OpenAI は $68）。
//   理解の書面: ①形＝順に行う手の1つ（上限を読む手）。分かれ道ではない。
//     ②前提＝前: 依頼を積む・流す・余りを数える手が上限を読む。後: 積む／積まない・回数。例外＝env の上書き（数）・止める（off）・読めない値（既定へ）。
//     ③入れ物＝定数と読む関数。どの道（係・作業員の shell・積む前の見込み）もここを読む（今まで3か所に別の数があった）。
//     ④言い直し: 試験に使う額は、OpenAI と DeepSeek でそれぞれ1日 $10 まで。
//   「1日」の切り方: 試験の晩（JST 12時〜翌12時・exam-cost-gate.nightStartMs と余りの関所の nightStartMsOf と同じ）。
//     夜の試験（22〜8時）が0時で2日に割れて1晩に $20 使えてしまわないため（私の見立て・竹内さんに報告する）。
type Env = Record<string, string | undefined>;

/** 竹内さんの決め（試験の1日の上限）の KB */
export const EXAM_BUDGET_KB = "d2c52b34";
/** 試験の OpenAI の1日（試験の晩）の上限 $ */
export const EXAM_OPENAI_DAILY_CAP_USD = 10;
/** 試験の DeepSeek（と Claude）の1日（試験の晩）の上限 $（係の EXAM_NIGHT_CAP_USD・試験のブレインの EXAM_DAILY_CAP_USD の既定） */
export const EXAM_DEEPSEEK_DAILY_CAP_USD = 10;
/** OpenAI の月の枠 $（KB 7d725218） */
export const OPENAI_MONTH_ALLOWANCE_USD = 500;
/** OpenAI の枠の区切りの日（毎月10日・KB 985dda05） */
export const OPENAI_MONTH_RESET_DAY = 10;
export const OPENAI_ALLOWANCE_KB = "7d725218・985dda05";
/** 試験の OpenAI の1晩の上限の env（off／0＝上限なし・数＝その額・空や読めない値＝既定） */
export const OPENAI_NIGHT_CAP_ENV = "EXAM_OPENAI_NIGHT_CAP_USD";

/** 試験の OpenAI の1晩の上限（$）。off／0／none＝null（上限なし）・正の数＝その額・空や読めない値＝既定 $10 */
export function examOpenaiNightCapUsd(env: Env = typeof process !== "undefined" ? process.env : {}): number | null {
  const v = String(env[OPENAI_NIGHT_CAP_ENV] ?? "").trim().toLowerCase();
  if (v === "off" || v === "0" || v === "none") return null;
  const n = Number(v);
  return v && Number.isFinite(n) && n > 0 ? n : EXAM_OPENAI_DAILY_CAP_USD;
}
