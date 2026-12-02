// scripts/lib/exam-answer-changed.ts — 正解が変わった問題と、その時刻（作業員L 2代目・2026-12-02・統括役の頼み・純関数）
//   竹内さんの決めで試験の正解（spec の accept）が変わった問題は、変わる前に採点した答え（前の取り置き・前の組の悪化）と比べない。
//   12/02 昼の決め「資料に無い事は返信を挟まず、すぐ AIX【物件確認した】」ほか（作業員C の 7a6128612・2026-12-02T10:19:08+09:00）。
//   q415 の前の外れは「ブレインが直接 物件確認した に行った」もので、決めの上では正しい側だった。
//   足し方: 正解を変えたコミットの時刻で1行足す（同じ問題がまた変わったら新しい時刻に上書き）
export const ANSWER_CHANGED_AT: Readonly<Record<string, string>> = Object.fromEntries(
  ["q415", "q428", "q439", "q520", "q530", "q038", "q039", "q466"].map((id) => [id, "2026-12-02T10:19:08+09:00"]),
);
/** その答え（時刻 at）が、問題の正解が変わる前に採点された物か（時刻が無い答えは前とみる） */
export function scoredBeforeAnswerChange(id: string, at: string | null | undefined, table: Readonly<Record<string, string>> = ANSWER_CHANGED_AT): boolean {
  const c = table[id];
  if (!c) return false;
  const t = Date.parse(String(at ?? ""));
  return !Number.isFinite(t) || t < Date.parse(c);
}
