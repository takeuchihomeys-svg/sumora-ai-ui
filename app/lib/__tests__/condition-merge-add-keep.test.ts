// app/lib/__tests__/condition-merge-add-keep.test.ts
// 2026-12-09 作業員E (a)（COND_MERGE_ADD_KEEP 既定 off）。文と値は本番の実物（a2e259eb・3d2e8f99・c5622599・cc6f0f3f・名前なし）。
// 実行: npx tsx app/lib/__tests__/condition-merge-add-keep.test.ts（全 PASS で exit 0）
import { mergeConditions, addFloorPlanKeep } from "../condition-merge";
import { classifyByKeywords, widenQuestionCue } from "../condition-intent";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  OK  ${name}`); }
  else { fail++; console.log(`  NG  ${name}${extra ? ` -- ${extra}` : ""}`); }
}
const eq = (name: string, a: unknown, b: unknown) => t(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

const A2 = "ほか、西宮市の下辺りで1LDKから家賃80000円くらいで初期費用50000円くらいの物件あったりしますか";
const D3 = "ちなみに、1LDKを望むと家賃はどれぐらいあがりますか？";
const C5 = "なるほど、広めのワンルームや1kとかならどうですか？";
const CC = "かしこまりました🥲\n2番手での申し込みって可能性低いですよね、、、、\n八戸ノ里まで広げると他にも広さとか似た物件何件か出ますかね、、、、";

console.log("■ off は今まで通り");
delete process.env.COND_MERGE_ADD_KEEP;
{
  const r = mergeConditions({ floor_plan: "1LDK〜", desired_area: "東灘区・灘区" }, { floor_plan: "1LDK", desired_area: "西宮市の下辺り" }, "ADD");
  eq("off: 1LDK〜 → 1LDK（旧の狭め）", r.floor_plan, "1LDK");
  t("off: 広げる問いは分けない", classifyByKeywords(D3) === null);
}

console.log("■ on");
process.env.COND_MERGE_ADD_KEEP = "on";
{
  const r = mergeConditions({ floor_plan: "1LDK〜", desired_area: "東灘区・灘区" }, { floor_plan: "1LDK", desired_area: "西宮市の下辺り" }, "ADD");
  eq("a2e259eb: 1LDK〜 のまま", r.floor_plan, "1LDK〜");
  eq("a2e259eb: エリアは足す", r.desired_area, "東灘区・灘区・西宮市の下辺り");
  eq("1K以上 に 1LDK は含まれる", addFloorPlanKeep("1K以上", "1LDK"), "1K以上");
  eq("1DK〜1LDK に 1DK は含まれる", addFloorPlanKeep("1DK〜1LDK", "1DK"), "1DK〜1LDK");
  eq("含まれない物は足す", addFloorPlanKeep("1DK希望（1Kでも8畳あれば可）", "ワンルーム・1K"), "1DK希望（1Kでも8畳あれば可）・ワンルーム・1K");
  eq("空なら書く値", addFloorPlanKeep(null, "1K"), "1K");
  for (const [name, txt] of [["a2e259eb", A2], ["3d2e8f99", D3], ["c5622599", C5], ["cc6f0f3f", CC]] as const) {
    eq(`${name}: 広げる問い→ADD`, classifyByKeywords(txt)?.intent, "ADD");
  }
  eq("差し替えの語が先", classifyByKeywords("東大阪ではなく、阪急京都線付近ならどうですか")?.intent, "REPLACE");
  t("ただの問いは当たらない", widenQuestionCue("この物件はないですか？") === null && widenQuestionCue("初期費用はいくらですか") === null);
  t("曜日の問いも当たる（ADD でも抜き出した条件の欄が無ければ何も足さない）", widenQuestionCue("土曜日ならどうですか") !== null);
}
delete process.env.COND_MERGE_ADD_KEEP;

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
