// app/lib/estimate-promise-first.ts — 見積・初期費用は返信の約束が先（ESTIMATE_PROMISE_FIRST・既定 all（12/27 から・前は off）・読み込み時の定数）（純関数・2026-12-24 作業員W1・台帳 #1491）
//   2026-12-27 作業員W1: 既定 all（試験 epf1227n 悪化0・良化3）。戻すのは本番 env に ESTIMATE_PROMISE_FIRST=off＋出し直し（表の行は効かない）。=off の文は前と1字も同じ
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
//   ⑥ brain-core の AIX_CAPABILITY_MAP の estimate_sheet【主のお部屋への見積もりの依頼】の行（2026-12-26 追加・下の applyEstimatePromiseFirstMap）
//   持ち込みの物件の見積（brought_estimate・#1399 BROUGHT_ESTIMATE_KEEP_PROMISE・#1522）は触らない（持ち物が別）。
// ■ 30日の本番（4本全部の数え）: AI が AIX【見積書送る】・スタッフは返信の約束の外れ 17番（うち llm 11番がこの文の根）。
//   スタッフが見積書の AIX を押した17回は17回とも同じまとまりに約束の文があった（約束なしで押した回 0）。
// ■ 読み込み時の定数: ①② は BRAIN_TURN_CONTRACT_RULES（プロンプトの固定部分）に読み込みの時に1回だけ入る＝名簿の loadTimeOnly。
//   上げる／戻すは env（Vercel）か all だけ（段の yuma・pct は効かない）。③〜⑤ の番ごとの読みも同じ口（env だけ）で揃える。
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const ESTIMATE_PROMISE_FIRST = "ESTIMATE_PROMISE_FIRST";
export function estimatePromiseFirstOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("ESTIMATE_PROMISE_FIRST", env, { kind: "all" }); // 2026-12-27 作業員W1（#1491）: 既定 all（名簿と同じ）。戻すのは env の =off＋出し直し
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

// ⑥ brain-core の AIX_CAPABILITY_MAP（ブレインの固定部分・読み込み時の定数）の estimate_sheet【主のお部屋への見積もりの依頼】の行（9/27 9de893ed の文）
//   2026-12-26 作業員W1（台帳 #1491 ③・KB a55046e1）: 「→ estimate_sheet。物件確認した（募集状況の確認）を先に挟まない」は、送った物件の見積の依頼に
//   AIX【見積書送る】をすぐ押す、と読める＝on の時に ①② の「約束の返信が先」と同じ固定部分の中で食い違う。
//   a55046e1「9de893ed の区別は残り、変わるのは見積書を送る前に約束の返信を挟む順番だけ」→ on の時だけ「→」の先を約束が先に差し替え、
//   物件確認したを挟まない・持ち込みのお部屋は従来どおり・同じ連投の空き／内覧は判断に任せる、は残す。
//   本番 60日（brain_decision_logs・決め打ち signal:focused_estimate_request の 15番）: その番のスタッフは AIX なし 12・物件確認した 3・見積書送る 0。
//   LLM の最初の AIX（digest の la）が見積書送るだった 2番は、この行の向き（on で上書きを止めても見積書送るのまま）。
//   brain-core は包みの呼び出し1つ（if・try の塊を足さない）: AIX_CAPABILITY_MAP = applyEstimatePromiseFirstMap(applyPromptRules1113(applyPromptRules1112(`…`.trim())))
export const EPF_MAP_FROM = "→ estimate_sheet。物件確認した（募集状況の確認）を先に挟まない（";
export const EPF_MAP_TO = "→ まず返信で約束（「御見積書を作成しお送りします」）・その後で estimate_sheet（2段:estimate・2026-12-24 竹内さん）。物件確認した（募集状況の確認）を先に挟まない（";
/** 地図（AIX_CAPABILITY_MAP）の見積の行。off は text をそのまま返す（1字も変えない）・on の時だけ1か所を差し替える（元が1か所に無ければ off の文のまま） */
export function applyEstimatePromiseFirstMap(text: string, env: Env = typeof process !== "undefined" ? process.env : {}): string {
  return estimatePromiseFirstOn(env) ? replaceOnce(text, EPF_MAP_FROM, EPF_MAP_TO) : text;
}
