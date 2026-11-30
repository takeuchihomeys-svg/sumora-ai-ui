// npx tsx scripts/lib/__tests__/completeness.test.ts — 完成度の1行（2026-11-30 作業員L・純関数）
import assert from "node:assert/strict";
import { completenessLine, appendCompleteness, stalledStageGaps, domainReached, rate01, type StageVal, type CompletenessHistory } from "../completeness";

const st = (v: number, extra?: Partial<StageVal>): StageVal[] => [
  { id: "loop_auto", ja: "輪の自動", value: v, total: 60, better: "up", goal: "60/60", ...extra },
  { id: "scene_rule_gap", ja: "場面の決まりの空き", value: 83, total: null, better: "down", goal: "0" },
];
// 差: 前の日・前の週
const hist: CompletenessHistory = [{ day: "2026-11-23", vals: { loop_auto: 50, scene_rule_gap: 90 } }, { day: "2026-11-29", vals: { loop_auto: 56, scene_rule_gap: 83 } }];
assert.equal(completenessLine(st(57), hist, "2026-11-30"), "- ★完成度（2026-11-30・費用0）: 輪の自動 57/60（前日 +1・前週 +7）｜場面の決まりの空き 83（前日 ±0・前週 -7）");
assert.equal(completenessLine(st(57), [], "2026-11-30"), "- ★完成度（2026-11-30・費用0）: 輪の自動 57/60｜場面の決まりの空き 83");
// 履歴: 同じ日は上書き
assert.deepEqual(appendCompleteness(hist, st(57), "2026-11-29").find((x) => x.day === "2026-11-29")?.vals.loop_auto, 57);
// 7日止まった段だけ穴に（目標に着いた段・記録が7晩そろわない時は言わない）
const flat: CompletenessHistory = Array.from({ length: 6 }, (_, i) => ({ day: `2026-11-${String(24 + i).padStart(2, "0")}`, vals: { loop_auto: 57, scene_rule_gap: 83 - i } }));
const g = stalledStageGaps(st(57), flat, "2026-11-30");
assert.deepEqual(g.map((x) => x.what), ["完成度の段が7日止まった: 輪の自動"], "場面の決まりは動いている＝穴にしない");
assert.equal(stalledStageGaps(st(57), flat.slice(1), "2026-11-30").length, 0, "記録が7晩そろうまでは言わない");
assert.equal(stalledStageGaps(st(60), flat.map((x) => ({ ...x, vals: { loop_auto: 60 } })), "2026-11-30").length, 0, "目標に着いた段は止まっても穴にしない");
// 分野の目標（仮の線）: 率は 0〜1 か %・費用は下がると良い・値が無い分野は数えない
assert.equal(rate01(82), 0.82);
const d = domainReached({ 返信: 82, AIX: 0.5, 費用: 230, 統括: null }, { 返信: { goal: 0.8, better: "up" }, AIX: { goal: 0.8, better: "up" }, 費用: { goal: 200, better: "down" }, 統括: { goal: 0.8, better: "up" } });
assert.deepEqual(d.reached, ["返信"]);
assert.deepEqual(d.notReached.map((x) => x.domain), ["AIX", "費用"], "遠い順");
assert.deepEqual(d.noValue, ["統括"]);
console.log("completeness ok 9");
