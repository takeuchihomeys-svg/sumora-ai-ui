// app/lib/__tests__/commute-mode-brain.test.ts
// 2026-12-11 作業員C（竹内さんの答え Q1・commute_mode の列・AREA_MODE_DIST 既定 off）: 通勤の手段を読む・書く・読む側の口
// 実行: npx tsx app/lib/__tests__/commute-mode-brain.test.ts（DB・LLM なし）
import { commuteModeOf, applyCommuteMode, commuteCondLine, commuteBrainField, commuteColumnIsTrain, commuteModeExtraColumns } from "../commute-mode-brain";
import { columnPhrase } from "../commute-reach-core";
import { parseCommuteWants } from "../area-want";

let passed = 0, failed = 0;
function t(name: string, ok: boolean, info?: unknown) {
  if (ok) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (info !== undefined ? "  " + JSON.stringify(info).slice(0, 300) : "")); }
}
const ON = { AREA_MODE_DIST: "on" };

console.log("■ 手段の読み（commuteModeOf）");
const cases: Array<[string, string | null, string | null]> = [
  ["梅田まで20分以内", null, "train"],
  ["梅田から20分以内", null, "train"],
  ["梅田まで電車で30分", null, "train"],
  ["大阪駅まで20分ぐらい、自転車で", null, "bike"],
  ["大阪駅まで20分ぐらいで自転車で行ける距離", null, "bike"],
  ["自転車で大阪駅まで20分", null, "bike"],
  ["梅田まで20分(徒歩)", null, "walk"],
  ["梅田まで徒歩20分", null, "walk"],
  ["梅田まで30分くらい、車で", null, "car"],
  ["梅田まで30分、バスで通勤", null, "bus"],
  ["梅田まで30分、バイク通勤", null, "motorbike"],
  ["梅田まで20分、自転車置き場あり", null, "train"],
  ["梅田まで20分、駅徒歩10分以内", null, "train"],
  ["梅田まで20分、バス・トイレ別", null, "train"],
  ["天王寺周辺", null, null],
  ["", null, null],
];
for (const [s, st, want] of cases) { const got = commuteModeOf(s, st); t(`「${s}」→ ${want}`, got === want, got); }
t("食い違い（梅田は電車・天満橋は自転車）で通勤の駅が梅田 → train", commuteModeOf("梅田まで20分、天満橋から自転車で10分", "梅田") === "train");
t("食い違いで通勤の駅が天満橋 → bike", commuteModeOf("梅田まで20分、天満橋から自転車で10分", "天満橋") === "bike");
t("食い違いで通勤の駅が無い → null（決めない）", commuteModeOf("梅田まで20分、天満橋から自転車で10分", null) === null);

console.log("■ 書く口（applyCommuteMode）");
{
  const u1: Record<string, unknown> = { desired_area: "大阪駅まで20分ぐらい、自転車で", commute_station: null };
  t("on: 電車の欄を出口が消しても手段 bike は残す", applyCommuteMode(u1, ON) === "bike" && u1.commute_mode === "bike");
  const u2: Record<string, unknown> = { desired_area: "大阪駅まで20分ぐらい、自転車で" };
  t("off: 書かない（列に触らない）", applyCommuteMode(u2, {}) === null && !("commute_mode" in u2));
  const u3: Record<string, unknown> = { desired_area: "天王寺周辺" };
  t("on: 読めない時は書かない", applyCommuteMode(u3, ON) === null && !("commute_mode" in u3));
  const u4: Record<string, unknown> = { desired_area: "梅田まで20分", commute_mode: "walk" };
  const u5: Record<string, unknown> = { desired_area: "大阪・梅田・中津・福島", desired_area_note: "大阪駅まで20分ぐらいで自転車で行ける距離（約4km）" };
  t("on: 駅の並びに置き換わった行は desired_area_note の言い方から読む（38ca976f の形）", applyCommuteMode(u5, ON) === "bike");
  t("on: 呼ぶ側が手段を入れた時は上書きしない", applyCommuteMode(u4, ON) === null && u4.commute_mode === "walk");
}

console.log("■ 読む側（off は今と1字も同じ）");
{
  const pcT = { commute_station: "梅田", commute_minutes: 20, commute_mode: "train" };
  const pcB = { commute_station: "大阪", commute_minutes: 20, commute_mode: "bike" };
  const pcB0 = { commute_station: null, commute_minutes: null, commute_mode: "bike" };
  t("off: ブレインの1行は今と同じ", commuteCondLine(pcB, {}) === "通勤先: 大阪（20分以内）");
  t("off: 表の欄は今と同じ", commuteBrainField(pcB, {}) === "大阪（20分以内）" && commuteBrainField(null, {}) === "未設定");
  t("on: train は今と同じ文", commuteCondLine(pcT, ON) === "通勤先: 梅田（20分以内）" && commuteBrainField(pcT, ON) === "梅田（20分以内）");
  t("on: bike は手段を書き電車の通勤にしない", /自転車/.test(commuteCondLine(pcB, ON) ?? "") && /電車の通勤ではない/.test(commuteCondLine(pcB, ON) ?? ""));
  t("on: 駅が消えていても手段だけの1行", commuteCondLine(pcB0, ON) === "移動の手段: 自転車（希望エリアの「N分」は自転車の分・電車の分ではない）", commuteCondLine(pcB0, ON));
  t("off: 駅が無ければ1行なし（今と同じ）", commuteCondLine(pcB0, {}) === null);
  t("列: on だけ commute_mode を読む", commuteModeExtraColumns(ON) === ", commute_mode" && commuteModeExtraColumns({}) === "");
  t("物件検索: off は電車の到達に使う・on の bike は使わない", commuteColumnIsTrain(pcB, {}) && !commuteColumnIsTrain(pcB, ON) && commuteColumnIsTrain(pcT, ON));
  process.env.AREA_MODE_DIST = "on";
  const reachB = columnPhrase(pcB), reachT = columnPhrase(pcT), wantB = parseCommuteWants(pcB).length;
  process.env.AREA_MODE_DIST = "";
  t("物件検索の到達（columnPhrase）: on の bike は空・train は今と同じ", reachB === "" && reachT === "梅田まで20分");
  t("物件検索の到達（columnPhrase）: off の bike は今と同じ", columnPhrase(pcB) === "大阪まで20分");
  t("物件の採点の通勤（parseCommuteWants の列）: on の bike は目的にしない・off は今と同じ", wantB === 0 && parseCommuteWants(pcB).length === 1);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
