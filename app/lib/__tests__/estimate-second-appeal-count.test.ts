// 実行: npx tsx app/lib/__tests__/estimate-second-appeal-count.test.ts
// 2026-12-12 作業員R3（台帳 #120・竹内さん 12/12「推す点は1〜2点まで」）: 見積書の2通目の推す点の数の出口。
//   スタッフが自分で書いて送った2通目（ESTIMATE_SECOND_EXAMPLES・名前は {{NAME}}）は1通も作り直させない事を先に確かめる。
import { estimateSecondAppealCountOn, estimateSecondAppealLimit, checkEstimateSecondAppealCount, estimateSecondAppealRetryNote } from "../estimate-second-appeal-count";
import { ESTIMATE_SECOND_EXAMPLES } from "../estimate-second-message";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

const CARD1 = "【エステムコート大阪WEST 805号室】\n\n初期費用さらに\n🌟124,050円割引させて頂き\n初期費用：137,980円\n\nスモラなら一般的な不動産業者より269,570円節約出来ます！！\n\n※ご入居日によって日割家賃が発生致します。";
const RICH_FIRST = "🌟グランパシフィック 502号室\n・オートロック\n・宅配ボックス\n・浴室乾燥機\n・独立洗面台\n・バストイレ別\n・追い焚き";
const OVER = "{{NAME}}さんこちら最大限割引しました初期費用の御見積書となります！！\n敷金礼金なしで初期費用かなり抑えられ、駅徒歩5分・築浅・8帖の広めのお部屋で、オートロックも付いております！！\nお手隙の際にご査収ください😌！！";

console.log("スイッチ");
t("ESTIMATE_SECOND_APPEAL_COUNT は既定 off", estimateSecondAppealCountOn({}) === false);
t("=on で入る（段の口が無い所）", estimateSecondAppealCountOn({ ESTIMATE_SECOND_APPEAL_COUNT: "on" }) === true);

console.log("上限（竹内さん 12/12: 1〜2点・11/18 の例外は残す）");
t("ふつうは 2", estimateSecondAppealLimit(CARD1, {}) === 2);
t("設備が揃った1通目でも SECOND_APPEAL_COUNT_BY_SCENE が off なら 2", estimateSecondAppealLimit(RICH_FIRST, {}) === 2);
t("SECOND_APPEAL_COUNT_BY_SCENE=on かつ設備が揃った1通目は 5", estimateSecondAppealLimit(RICH_FIRST, { SECOND_APPEAL_COUNT_BY_SCENE: "on" }) === 5);
t("SECOND_APPEAL_COUNT_BY_SCENE=on でも見積カードだけ（設備なし）は 2", estimateSecondAppealLimit(CARD1, { SECOND_APPEAL_COUNT_BY_SCENE: "on" }) === 2);

console.log("スタッフの実送信は作り直させない（誤った作り直し 0）");
for (const [i, ex] of ESTIMATE_SECOND_EXAMPLES.entries()) {
  const c = checkEstimateSecondAppealCount(ex.text, CARD1, {});
  t(`手本 ${i + 1}（${ex.closing}）: ${c.n} 個・作り直さない`, !c.over, JSON.stringify(c));
}

console.log("並べすぎ");
const c1 = checkEstimateSecondAppealCount(OVER, CARD1, {});
t(`費用・駅・築・広さ・設備を並べた通は作り直す（${c1.n} 個 > 2+1）`, c1.over && c1.n >= 4, JSON.stringify(c1));
t("同じ通でも上限 5（例外）なら作り直さない", !checkEstimateSecondAppealCount(OVER, RICH_FIRST, { SECOND_APPEAL_COUNT_BY_SCENE: "on" }).over);
const THREE = "{{NAME}}さんこちら最大限割引しました初期費用の御見積書となります！！\n敷金礼金なし・駅徒歩5分・築浅のお部屋となります！！\nお手隙の際にご査収ください😌！！";
const c3 = checkEstimateSecondAppealCount(THREE, CARD1, {});
t(`3個までは物件オススメと同じ許しで通す（${c3.n} 個）`, !c3.over && c3.n === 3, JSON.stringify(c3));
t("ご査収・お気軽の行は数えない", checkEstimateSecondAppealCount("お手隙の際にご査収ください😌！！\nお気軽に駐車場もお申し付けください！！", CARD1, {}).n === 0);
t("空の本文は 0 個", checkEstimateSecondAppealCount("", CARD1, {}).n === 0 && !checkEstimateSecondAppealCount(null, null, {}).over);

console.log("作り直しの頼み");
const note = estimateSecondAppealRetryNote(OVER, c1);
t("前回の出力・数・1〜2個・金額を言い直さないが入る", note.includes(OVER) && note.includes(`${c1.n} 個`) && note.includes("1〜2個") && note.includes("金額は言い直さない"));
t("上限 5 の時は 5個まで", estimateSecondAppealRetryNote(OVER, { over: true, n: 6, limit: 5 }).includes("5個まで"));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
