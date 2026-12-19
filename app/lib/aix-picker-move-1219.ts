// app/lib/aix-picker-move-1219.ts — AIX ツールの画面のピッカーの置き場所を竹内さんの決めに合わせる（純関数・画面とサーバーの両方から読む）
//
// 2026-12-18 夜 竹内さんの決め（設計知見 8ede0717・187445ce・P1・統括役より）: 「両方変える」
//   ①【確認した（条件・交渉）】→管理会社に確認した→「募集状況について」（mgmt_availability）を画面から外す
//     （12/16 S6「使わない＝空きは 物件確認した→物件あった／なかった」）
//   ②「近隣の月極駐車場を確認した」（nearby_parking）を【確認した（条件・交渉）】の「誰に確認したか」から外し、【物件について】の「その他物件の事」へ移す
//     （12/16 S7・出所＝資料／調べた事。入力欄と送る文の型は今のまま＝check_via は付けない）
//   あわせて【物件確認した】→「入居日確認した」（move_in_date）は「使わない」（S1b の答え）。ブレインの出せる値（BRAIN_CHECK_PATTERN_VALUES）には元から無い。
//
// スイッチ AIX_PICKER_MOVE_1219（段・既定 off）。画面からも読まれるので switch-stage（node:async_hooks）は import しない＝staged-global の口。
//   画面の段は client-stages の名簿に入れた（CLIENT_STAGE_MIRROR が on の時にサーバーの段が画面に届く。届かない時は off＝今の画面のまま）。
// 改善の流れ（memory feedback_aix_improvement_flow.md）: AI 提案タブ aix_feature_suggestions に approved で2行（scripts/aix-suggest-picker-move-1219.ts）。
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const AIX_PICKER_MOVE_SWITCH = "AIX_PICKER_MOVE_1219";
export const aixPickerMove1219On = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal(AIX_PICKER_MOVE_SWITCH, env);

/** ① 管理会社に確認した の中から外すピッカー */
export const HIDDEN_MGMT_PICKERS: ReadonlySet<string> = new Set(["mgmt_availability"]);
/** ② 誰に確認したか から外す物 */
export const HIDDEN_KOSHO_WHO: ReadonlySet<string> = new Set(["nearby_parking"]);
/** ② 物件について→その他物件の事 に足す選び肢 */
export const NEARBY_PARKING_ABOUT_CHOICE = { key: "nearby_parking", label: "近くの月極駐車場" } as const;

export const mgmtMenuVisible = (key: string, on: boolean): boolean => !on || !HIDDEN_MGMT_PICKERS.has(key);
export const koshoWhoVisible = (key: string, on: boolean): boolean => !on || !HIDDEN_KOSHO_WHO.has(key);

/** 物件について→その他物件の事 の選び肢（on の時だけ 近くの月極駐車場 を最後に足す） */
export function aboutOtherChoicesFor<T extends { key: string; label: string }>(base: ReadonlyArray<T>, on: boolean): ReadonlyArray<{ key: string; label: string }> {
  return on && !base.some((c) => c.key === NEARBY_PARKING_ABOUT_CHOICE.key) ? [...base, NEARBY_PARKING_ABOUT_CHOICE] : base;
}
/** 物件について から選べる check_pattern か（on の時は nearby_parking も） */
export function aboutPatternHas(patterns: ReadonlySet<string>, key: string | null | undefined, on: boolean): boolean {
  if (!key) return false;
  return patterns.has(key) || (on && key === NEARBY_PARKING_ABOUT_CHOICE.key);
}

/** 近くの月極駐車場 のボタン→ピッカーの言葉（スタッフの指示・次の一手・出所の表で同じ語） */
export const nearbyParkingPath = (on: boolean): string =>
  on ? "物件確認した→物件について→近くの月極駐車場" : "確認した（条件・交渉）→近隣の月極駐車場を確認した";

/** 確かめた結果の話題「募集状況・空室」から開くピッカー（on は 管理会社に確認した→募集状況 を出さない＝ピッカー無しで開き、物件あった／なかった をスタッフが選ぶ） */
export const vacancyTopicCheckPattern = (on: boolean): string | null => (on ? null : "mgmt_availability");
