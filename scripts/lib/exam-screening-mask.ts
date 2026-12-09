// scripts/lib/exam-screening-mask.ts — 試験の写しの審査の事情の伏せ（純関数・作業員L・2026-11-29・台帳 #885）
//   写しの材料（会話・条件の行・台帳）に審査の事情があると、DeepSeek には出さない網で Claude に戻され、試験の歯止めで止まって「ブレインが null」になる（q005）。
//   答えに審査の事情が関わらない問題だけ、ここに名前を書いて伏せる（伏せた語は「［事情・伏せ］」）。竹内さんの実送信（staffText）は伏せない＝比べの正解は変えない
//   止める EXAM_SCREENING_MASK=off
import { maskScreeningSensitive } from "../../app/lib/screening-sensitive";

/** 伏せて回す問題（答えに審査の事情が関わらないと読んで確かめた物だけ） */
export const SCREENING_MASK_PROBLEMS: ReadonlyMap<string, string> = new Map([
  ["q005", "出し切りの番（新着の退去予定2件を送った後の見送り）。お客様の職業の話は答えに関わらない"],
  // 2026-12-09 作業員D（統括役の頼み・deepseek-all でブレインが null の8問の仕分け）: 当たりは条件の行・スタッフの通の「借入・滞納」「シングルマザー」だけ。
  //   伏せた後の文を問題ごとに目で読み、答え（accept・asks）に関わらない事を確かめた。q116 は問いそのものが審査の不安なので伏せずに外す（gate-excluded）
  ["q072", "内覧の日の都合（〇日以降）と埋まる見込みの問い。条件の行の借入・滞納の話は答えに関わらない"],
  ["q097", "内覧の日の変更（AIX 待ち合わせ）。条件の行の借入・滞納の話は答えに関わらない"],
  ["q113", "待ち合わせの後の了承＝閉じる。条件の行の借入・滞納の話は答えに関わらない"],
  ["q137", "連投の依頼（物件の画像・洗濯置き場）を確認の約束で。家族の形の語は答えに関わらない（子どもの人数は残る）"],
  ["q150", "子どもの入居の可否を管理会社に確かめる AIX。家族の形の語だけ伏せ、子どもの人数は残るので答えは変わらない"],
]);
export const screeningMaskOn = (env: Record<string, string | undefined> = process.env) => (env.EXAM_SCREENING_MASK ?? "").trim().toLowerCase() !== "off";

const deepMask = (v: unknown, skip: ReadonlySet<string>, key: string | null = null): unknown => {
  if (key && skip.has(key)) return v;
  if (typeof v === "string") return maskScreeningSensitive(v);
  if (Array.isArray(v)) return v.map((x) => deepMask(x, skip));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, deepMask(x, skip, k)]));
  return v;
};
/** 問題の写しを伏せる（名前の無い問題・off の時はそのまま） */
export function maskProblemScreening<T extends { id: string }>(p: T, env: Record<string, string | undefined> = process.env): T {
  if (!screeningMaskOn(env) || !SCREENING_MASK_PROBLEMS.has(p.id)) return p;
  const o = p as unknown as Record<string, unknown>;
  const SKIP = new Set(["id", "conv", "at", "accept", "mustNot", "asks", "ng", "why", "staffText", "type", "tags", "source", "addedAt", "addedBy", "builtAt", "acceptWhen", "prodBrain"]);
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, SKIP.has(k) ? v : deepMask(v, SKIP, null)])) as unknown as T;
}
