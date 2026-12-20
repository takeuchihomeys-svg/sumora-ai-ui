// app/lib/estimate-second-appeal-count.ts — 見積書の2通目の推す点の数の出口（純関数・LLM なし・DB なし）
//
// 2026-12-12 作業員R3（台帳 #120・竹内さん 12/12 の答え「推す点は1〜2点まで」「見積書の2通目にも数を守る仕組みを作ってよい」・統括役の頼み 案A）:
//   物件オススメの2通目は AIX_SECOND_APPEAL_JUDGE（既定 on）がブレインに 1〜2点を決めさせ、出口で countAppeals が count+1 を超えたら1回だけ作り直す
//   （aix-template-generate の second-appeal-count-retry）。見積書の2通目（isEstimateSecond）はその道を通らず、数の仕組みが無かった。
//   ここは物件オススメと同じ数え方（second-appeal-judge.countAppeals）と同じ許し（上限＋1）を見積書の2通目に当てる。
//   上限: 2点。竹内さんの 11/18 の例外（設備が揃った部屋は3〜5点・SECOND_APPEAL_COUNT_BY_SCENE）は残す（12/12 の答え）＝そのスイッチが on で
//         1通目の設備が揃っている（equipmentRichOf）時だけ 5点。
//   出口の型: 本文は書き換えない。作り直しを1回だけ頼み、数が減った時だけ採る（物件オススメと同じ）。
//   スイッチ: ESTIMATE_SECOND_APPEAL_COUNT（段・既定 off）。線（誤って作り直させる通が0になる線）は 30日の実送信で 22時以降に当てて決める（案B はその後）。
import { countAppeals, equipmentRichOf, secondAppealCountBySceneOn } from "./second-appeal-judge";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;

export function estimateSecondAppealCountOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("ESTIMATE_SECOND_APPEAL_COUNT", env);
}

/** 推す点の上限（竹内さん 12/12: 1〜2点・11/18 の例外: 設備が揃った部屋は 5点まで） */
export function estimateSecondAppealLimit(first: string | null | undefined, env: Env = typeof process !== "undefined" ? process.env : {}): number {
  return secondAppealCountBySceneOn(env) && equipmentRichOf(first) ? 5 : 2;
}

export type EstimateSecondAppealCheck = { over: boolean; n: number; limit: number };

/** 見積書の2通目が推す点を並べすぎたか（物件オススメと同じ許し: 上限＋1 を超えた時だけ） */
export function checkEstimateSecondAppealCount(text: string | null | undefined, first: string | null | undefined, env: Env = typeof process !== "undefined" ? process.env : {}): EstimateSecondAppealCheck {
  const n = countAppeals(String(text ?? ""));
  const limit = estimateSecondAppealLimit(first, env);
  return { over: n > limit + 1, n, limit };
}

/** 作り直しの頼み（本文は書き換えない・数を減らす事だけ頼む） */
export function estimateSecondAppealRetryNote(text: string, c: EstimateSecondAppealCheck): string {
  return [
    "",
    "",
    "━━━━━━━━━━━━━━━━━━━━",
    "【🚨 作り直し（推す点を並べすぎた）】",
    "━━━━━━━━━━━━━━━━━━━━",
    `前回の出力:\n${text}`,
    "",
    `前回は ${c.n} 個の要素（費用・駅・築年・広さ・設備など）を並べている。竹内さんの決まりは、お客様に一番刺さる物を ${c.limit === 2 ? "1〜2個" : `${c.limit}個まで`}だけ強く言う事。`,
    "・御見積書の一文と締めは今のまま。お客様に一番刺さる物だけを残し、他の事実を足して並べない。金額は言い直さない。",
    "出力は本文のみ。",
  ].join("\n");
}
