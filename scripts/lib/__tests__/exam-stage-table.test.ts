// npx tsx scripts/lib/__tests__/exam-stage-table.test.ts
// 2026-12-16 作業員W3（#1393）: 積む時の関所（--switch に段の表の行があれば EXAM_STAGE_TABLE_DROP を付ける・わざと付けない時は警告）
import assert from "node:assert/strict";
import { switchNamesOf, stageTablePlan } from "../exam-stage-table";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const rows = [{ switch_name: "AREA_RANGE_LINE_SECOND", stage: "pct:50" }, { switch_name: "PREF_MAP_BRAIN", stage: "yuma" }, { switch_name: "X_OFF", stage: "off" }];

t("--switch の名前だけを取る（説明・括弧・重なりは外す）", () => {
  assert.deepEqual(switchNamesOf("PREF_MAP_BRAIN,AREA_RANGE_LINE_SECOND PREF_MAP_BRAIN"), ["PREF_MAP_BRAIN", "AREA_RANGE_LINE_SECOND"]);
  assert.deepEqual(switchNamesOf("（OpenAI のブレイン）"), []);
  assert.deepEqual(switchNamesOf(""), []);
});

t("表に行がある名前だけ口に入れる（off の行も入れる＝off 同士を防ぐ）", () => {
  const p = stageTablePlan(["PREF_MAP_BRAIN", "NO_ROW", "X_OFF"], rows, {}, false);
  assert.equal(p.drop, "PREF_MAP_BRAIN,X_OFF");
  assert.equal(p.warn, false);
  assert.match(p.line ?? "", /PREF_MAP_BRAIN=yuma・X_OFF=off/);
});

t("表に行が無ければ何もしない（今まで通り）", () => {
  const p = stageTablePlan(["NO_ROW"], rows, {}, false);
  assert.equal(p.drop, null); assert.equal(p.line, null);
});

t("依頼が先に書いた口には足す（重ねない）", () => {
  const p = stageTablePlan(["AREA_RANGE_LINE_SECOND"], rows, { EXAM_STAGE_TABLE_DROP: "PREF_MAP_BRAIN,AREA_RANGE_LINE_SECOND" }, false);
  assert.equal(p.drop, "PREF_MAP_BRAIN,AREA_RANGE_LINE_SECOND");
});

t("--keep-stage-table は口を付けず「比べにならない」と警告", () => {
  const p = stageTablePlan(["AREA_RANGE_LINE_SECOND"], rows, {}, true);
  assert.equal(p.drop, null); assert.equal(p.warn, true);
  assert.match(p.line ?? "", /比べにならない/);
});

console.log(`pass ${n}`);
