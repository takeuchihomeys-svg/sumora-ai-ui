// scripts/lib/closing-when.ts — 台帳 #658「決めに行く」（竹内さんの P0 11/23）: 決めに行く時（駅×前の通の種類 v4 ほか）を gap-subdivide で案にする（純関数・作業員A・2026-11-30）
//   L の closingByReplySceneOf（返信の場面ごとの数え）とは見出しを分ける＝ここは「申込までの地図の駅 × こちらの前の通 × お客様の通の種類」で、
//   竹内さん本人の番が 決めに行った（申込へ・内覧の誘い・申込のご案内）か 行かなかったか の2つに分けて、7割で決まる組を出す。
//   決まりの空き（7割に届かない駅）は推して決まりにせず、質問の下書きにする。
import type { GapTurn } from "./gap-subdivide";

/** 決めに行った一手（照らしの act の言葉・試験の正解の言葉の両方を読む） */
//   待ち合わせ場所（日の決まった後の段取り）は決めに行く一手に数えない
const CLOSING_ACTS = [/application_push/, /viewing_invite/, /reply:invite_apply/, /reply:invite_viewing/];
export type ClosingAct = "決めに行った" | "決めに行かない";
export function closingActOf(act: string | null | undefined): ClosingAct {
  const a = String(act ?? "");
  return CLOSING_ACTS.some((re) => re.test(a)) ? "決めに行った" : "決めに行かない";
}
/** 番の実物の一手を 決めに行ったか の2つに置き換える（軸はそのまま） */
export function toClosingTurns(turns: readonly GapTurn[]): GapTurn[] {
  return turns.map((t) => ({ ...t, act: closingActOf(t.act) }));
}
export const CLOSING_TITLE = "決めに行く時（申込までの地図の駅 × こちらの前の通 v4 × お客様の通の種類）";
