// app/lib/exam-spare-problem.ts — 試験だけ: OpenAI の余りの送り先を「問題ごと」に決めた名簿を読む（純関数＋process の中の数え・DB なし・LLM なし・import なし）
//
// 2026-12-25 作業員W2（台帳 #1680 ③・統括役 12/25 4時「審査の事情で止まる問題は問題ごとに決まった送り先（main と on で同じ）で OpenAI へ」・竹内さんの決め 12/24 KB 061d883d）:
//   前（fe603023c）は網に当たった呼び出しを1回ずつ数えて OpenAI に回した。数えは process ごと＝本物の外れの表で main の組が先に余りを使うと、全部 on の組の回数が減り、
//   同じ問題が main では OpenAI・on では止まる（比べに使えない）。また網に当たる名札は組で違う（12/24 の rt-main-1224r／rt-on-1224r: 網に当たった 27問のうち 7問で、
//   当たった名札の集合が main と全部 on で違う）＝呼び出しごとに決めると、同じ問題の同じ番が main は DeepSeek・on は OpenAI になる（直りと悪化に相手の差が入る）。
//   → 組の頭で1回、網に当たる問題から余りの回数の内で選んだ名簿（scripts/lib/exam-openai-spare.ts の assignSpareProblems）を子の env（EXAM_OPENAI_SPARE_PROBLEMS）に置き、
//     試験（brain-exam）は回ごとにその回の印（EXAM_OPENAI_SPARE_NOW＝<問題>#<回>・レーンの env）を置く。名簿の問題の回は、DeepSeek に行く呼び出しも網に当たる呼び出しも
//     OpenAI の余りへ（app/lib/llm-alt-provider.ts）。名簿の外の問題は網に当たれば今まで通り止まる（main と on で同じ）。
//     1回の答えの上限（EXAM_OPENAI_SPARE_PER_REP_MAX・既定 30）を超えた呼び出しは回さない（網に当たる物は止まる）・数える（流れの点検 exam_openai_spare）。
//   名簿が "-" ＝問題ごとに決めた上で、OpenAI に回す問題が無い（余りが無い晩・前（main）との比べの回）＝回数の数えの道には戻らない。
//   本番（Vercel）では読まれない（呼ぶ側 llm-alt-provider が試験の切り替え cfg.testMode の時だけ見る・examSpareTarget も本番の env では null）
type EnvLike = Record<string, string | undefined>;

export const SPARE_PROBLEMS_ENV = "EXAM_OPENAI_SPARE_PROBLEMS";
export const SPARE_NOW_ENV = "EXAM_OPENAI_SPARE_NOW";
export const SPARE_PER_REP_MAX_ENV = "EXAM_OPENAI_SPARE_PER_REP_MAX";
/** 1回の答えで OpenAI の余りに回す呼び出しの上限（歯止め）。12/24 の rt-main-1224r-m は1回の答え 約 4.6回（下書きの段は 約 10回）＝その3倍ほど */
export const SPARE_PER_REP_MAX_DEFAULT = 30;
/** 名簿が空の時の値（問題ごとに決めた・回す問題なし） */
export const SPARE_NONE = "-";

/** 送り先を問題ごとに決めた回か（名簿が "-" の時も true＝回数の数えには戻らない） */
export function spareAssignMode(env: EnvLike): boolean {
  return (env[SPARE_PROBLEMS_ENV] ?? "").trim() !== "";
}
/** 名簿の問題（"-"・空は除く） */
export function assignedSpareProblems(env: EnvLike): Set<string> {
  return new Set((env[SPARE_PROBLEMS_ENV] ?? "").split(",").map((x) => x.trim()).filter((x) => x && x !== SPARE_NONE));
}
/** 名簿を env の値に（重なりは1つ・空なら "-"） */
export function spareProblemsEnvValue(ids: readonly string[]): string {
  const u = [...new Set(ids.map((x) => String(x).trim()).filter((x) => x && x !== SPARE_NONE && !x.includes(",") && !x.includes("#")))];
  return u.length ? u.join(",") : SPARE_NONE;
}
/** 回の印の値（<問題>#<回>） */
export function spareNowValue(id: string, rep: number): string {
  return `${id}#${Math.max(1, Math.floor(rep) || 1)}`;
}
/** 今の回が名簿の問題の回なら、その回の印（名簿が無い・印が無い・名簿の外は null） */
export function spareNowKeyOf(env: EnvLike): string | null {
  if (!spareAssignMode(env)) return null;
  const k = (env[SPARE_NOW_ENV] ?? "").trim();
  if (!k) return null;
  return assignedSpareProblems(env).has(k.split("#")[0]) ? k : null;
}
/** 1回の答えの上限 */
export function sparePerRepMax(env: EnvLike): number {
  const n = Math.floor(Number((env[SPARE_PER_REP_MAX_ENV] ?? "").trim()));
  return Number.isFinite(n) && n > 0 ? n : SPARE_PER_REP_MAX_DEFAULT;
}

// ─── この process の中の数え（試験の終わりの1行 exam-cache/openai-spare/runs.jsonl・流れの点検） ───────────────
const takenByKey = new Map<string, number>();
let capped = 0;
let blockedAssigned = 0;
/** 名簿の問題の回で OpenAI の余りを1回使ってよいか（使う時は数える）。名簿の外・上限に届いた時は false（上限で断った回は数える） */
export function takeSpareProblemCall(env: EnvLike): boolean {
  const k = spareNowKeyOf(env);
  if (!k) return false;
  const n = takenByKey.get(k) ?? 0;
  if (n >= sparePerRepMax(env)) { capped++; return false; }
  takenByKey.set(k, n + 1);
  return true;
}
/** 名簿の問題の回なのに審査の事情の網で止めた（上限を超えた・余りの道の前で止まった）呼び出しを数える。名簿の外は数えない（その問題は main と on で同じく止まる） */
export function noteSpareProblemBlocked(env: EnvLike): void {
  if (spareNowKeyOf(env)) blockedAssigned++;
}
export type SpareProblemStats = { calls: number; reps: number; problems: number; capped: number; blockedAssigned: number };
export function spareProblemStats(): SpareProblemStats {
  let calls = 0;
  const ps = new Set<string>();
  for (const [k, n] of takenByKey) { calls += n; ps.add(k.split("#")[0]); }
  return { calls, reps: takenByKey.size, problems: ps.size, capped, blockedAssigned };
}
/** 試験用: 数えを 0 に戻す */
export function resetSpareProblemStatsForTest(): void {
  takenByKey.clear(); capped = 0; blockedAssigned = 0;
}
