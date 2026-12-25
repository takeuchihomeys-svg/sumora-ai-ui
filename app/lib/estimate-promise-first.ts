// app/lib/estimate-promise-first.ts — 見積・初期費用は返信の約束が先（ESTIMATE_PROMISE_FIRST・既定 off・読み込み時の定数）（純関数・2026-12-24 作業員W1・台帳 #1491）
//
// ■ 竹内さんの決め（KB P1 ce45f2ac・12/16）「「初期費用はどれくらい？」「見積も見せて」は、返信（作成してお送りします）→あとで AIX【見積書】」
//   見積は数分で済む探す・確かめるとは違い、約束の返信を先に挟む。
// ■ 食い違っていた所（どれも off の時は1字も変えない）
//   ① turn-contract の answerableDirectRule の★（退役した A1 5aa28356 の文「見積・初期費用…約束を挟まず route=aix（費用・見積＝estimate_sheet）」）
//   ② turn-contract の sentCostEstimateRule（11/06「送った物件で御見積書をまだ送っていない番は、約束を挟まず route=aix・estimate_sheet」）
//   ③ two-stage の answerableDirectAix（すぐ AIX の決め打ち・見積の2段の約束 → AIX【見積書送る】。12/11 から下げてあるが、戻した時も揃える）
//   ④ two-choice の narrowPromiseOrNow（見積の約束の側の2択を AIX 見積書で決め切る two_choice_narrow(estimate)）
//   ⑤ estimate-check-first の withFocusedEstimateCheckFirst（主のお部屋の見積の依頼 signal:focused_estimate_request。ブレインが約束にした番＝AIX なしを
//      AIX【見積書送る】に上書きする。on の時は見積書への上書きだけ止める・ESTIMATE_CHECK_FIRST の【物件確認した】が先は今のまま）
//   持ち込みの物件の見積（brought_estimate・#1399 BROUGHT_ESTIMATE_KEEP_PROMISE・#1522）は触らない（持ち物が別）。
// ■ 30日の本番（4本全部の数え）: AI が AIX【見積書送る】・スタッフは返信の約束の外れ 17番（うち llm 11番がこの文の根）。
//   スタッフが見積書の AIX を押した17回は17回とも同じまとまりに約束の文があった（約束なしで押した回 0）。
// ■ 読み込み時の定数: ①② は BRAIN_TURN_CONTRACT_RULES（プロンプトの固定部分）に読み込みの時に1回だけ入る＝名簿の loadTimeOnly。
//   上げる／戻すは env（Vercel）か all だけ（段の yuma・pct は効かない）。③〜⑤ の番ごとの読みも同じ口（env だけ）で揃える。
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const ESTIMATE_PROMISE_FIRST = "ESTIMATE_PROMISE_FIRST";
export function estimatePromiseFirstOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("ESTIMATE_PROMISE_FIRST", env, { kind: "off" });
}

/** 文の一部を差し替える。差し替え元が1か所に無い時は off の文のまま（読み込みで落とさない・記録だけ）＝off の文が変わって on の文が黙って古くなるのは試験（estimate-promise-first.test）が止める */
export function replaceOnce(text: string, from: string, to: string): string {
  const i = text.indexOf(from);
  if (i < 0 || text.indexOf(from, i + from.length) >= 0) {
    try { console.warn(`[estimate-promise-first] 差し替え元が1か所に無い（off の文のまま）: ${from.slice(0, 40)}`); } catch { /* 記録だけ */ }
    return text;
  }
  return text.slice(0, i) + to + text.slice(i + from.length);
}
