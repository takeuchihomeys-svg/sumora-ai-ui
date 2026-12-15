// app/lib/move-in-later-branch-110.ts — 地図の分かれ道「入居時期が先」（move_in_later）を、farMoveIn を持たない読み手（スタッフの画面 customer-hub・統括の連携）でも
//   竹内さんの決め（#737 約110日・9e1690b14 期限と早めでも）の線で開く（純関数・既定 off・MOVE_IN_LATER_BRANCH_110）
//
// 2026-12-16 作業員W3（統括役の頼み・台帳 #737「地図の土台の空き: 入居時期が先・次の一手 0/7」）:
//   先に本番を読んだ（12/16 夜・読むだけ）:
//     ブレイン（brain-core）は farMoveIn（farMoveInTurn＝12/07 から約110日以内・早めでも可・〇月までには null）を地図に渡す
//       → 分かれ道は「約110日より先」の時だけ開く＝地図の次の一手（時期を伝えて約束）と決めが同じ。
//       brain_decision_logs 11/23〜の判断 1,006回のうち分:move_in_later は 1回（4e5daff0・実際は property_send）。
//     スタッフの画面（customer-hub.locateApplyRoute）と統括の連携（link-conductor）は farMoveIn を渡さない
//       → 古い語の読み moveInLaterOf（入居の月が2か月以上先・来年・年明け）で開く。
//       60日のお客様の通 4,177 のうち当たる 37通: 約110日以内 28・日が分からない 8・110日より先 1（早めでも可 0）
//       ＝36/37 で、決め（今から探す）と逆の「申込の時期を逆算して伝え、再開の時期を約束する」を画面に出していた。
//   直し: on の時、farMoveIn が無い読み手の分かれ道を「入居まで約110日より先・早めでも可でない」だけで開く（日が分からない・期限の言い方は開かない＝今から探す）。
//     ブレインの道（farMoveIn が boolean）は変えない＝ブレインの材料は変わらない（LLM の試験は要らない）。
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { resolveConditionMoveIn, moveInEarlyOk, ymdStr } from "./contact-promise";
import { MOVE_IN_SEARCH_NOW_DAYS } from "./time-map";

type Env = Record<string, string | undefined>;
export const moveInLaterBranch110On = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("MOVE_IN_LATER_BRANCH_110", env, STAGE_OFF);

/** お客様の文から入居までの日数（null＝分からない・期限の言い方も null） */
export function moveInDaysOf(text: string, nowMs: number): number | null {
  const nowIso = new Date(nowMs).toISOString();
  const mv = resolveConditionMoveIn(text, { nowIso, setAtIso: nowIso });
  if (mv.kind !== "future") return null;
  return Math.round((Date.parse(`${ymdStr(mv.start.ymd)}T00:00:00+09:00`) - nowMs) / 86_400_000);
}

/** 決めの線で「入居時期が先」か（約110日より先・早めでも可でない）。日が分からない時は false（＝今から探す） */
export function moveInLaterBeyondLine(text: string, nowMs: number): boolean {
  if (moveInEarlyOk(text)) return false;
  const d = moveInDaysOf(text, nowMs);
  return d != null && d > MOVE_IN_SEARCH_NOW_DAYS;
}
