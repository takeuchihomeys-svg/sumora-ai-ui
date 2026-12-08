// app/lib/__tests__/area-plan-line.test.ts — ブレインのエリアの1行（作業員D・2026-12-08）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { areaPlanLine, areaPlanLineOn, areaPlanForBrain } from "../area-plan-line";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";
import { STAGED_SWITCHES } from "../switch-stage";
import { OWN_ROWS } from "../conductor-ownership";

const EX = "大阪駅、御堂筋線（梅田乗り換えなし）の駅（15分前後まで）";
const LIST = "梅田・大阪・西梅田・北新地・中津・淀屋橋・本町・西中島南方・新大阪・心斎橋・難波・東三国・大国町・江坂・動物園前・緑地公園・天王寺";
let n = 0;

// 駅の列挙で書いた後（元の言い方の行がある）
{ const ln = areaPlanLine(LIST, `エリアの元の言い方: ${EX}\n新築・築浅`);
  assert.equal(ln, `エリア: ${EX} → 探す駅 17（梅田・大阪・西梅田・北新地・中津・淀屋橋・本町・西中島南方…）`); n++; }
// 読めなかった駅
{ const ln = areaPlanLine("本町・心斎橋", "エリアの元の言い方: 本町、心斎橋、谷町四丁目\n読めなかった駅: 谷町四丁目");
  assert.equal(ln, "エリア: 本町、心斎橋、谷町四丁目 → 探す駅 2（本町・心斎橋）／読めなかった駅: 谷町四丁目（お客様に確かめる）"); n++; }
// 生の言い方のまま（スイッチ off で書いた行）→ 通勤型なら探す駅の案
{ const ln = areaPlanLine(EX, null);
  assert.ok(ln?.startsWith(`エリア: ${EX} → 探す駅の案 17（梅田・大阪`), String(ln)); n++; }
// 町の決め待ち
{ const ln = areaPlanLine("堀江周辺・大国町・桜川", "2階以上\nエリア要確認（所在地か駅か決め待ち）: 堀江");
  assert.equal(ln, "エリア: 堀江周辺・大国町・桜川／所在地か駅か決め待ち: 堀江（探し方は竹内さんの決め待ち）"); n++; }
// 足す事が無い時は出さない
assert.equal(areaPlanLine("東淀川区", null), null); n++;
assert.equal(areaPlanLine("弁天町", null), null); n++;
assert.equal(areaPlanLine("", "エリアの元の言い方: x"), null); n++;
// スイッチ・印・持ち主・ブレインの差し込み
assert.equal(areaPlanLineOn({}), false); assert.equal(areaPlanLineOn({ AREA_PLAN_LINE: "on" }), true); n++;
assert.equal(SWITCH_TARGET_MARK.AREA_PLAN_LINE, "area_plan_line"); n++;
assert.ok(STAGED_SWITCHES.some((s) => s.name === "AREA_PLAN_LINE" && s.defaultStage.kind === "off"), "段の表に既定 off"); n++;
assert.ok(OWN_ROWS.some((r) => r.mark === "area_plan_line" && r.owner === "作業員D"), "持ち主の表"); n++;
const core = readFileSync(join(__dirname, "../brain-core.ts"), "utf8");
assert.ok(core.includes("areaPlanForBrain(pc, isPostApplyStatus(convStatus)") && core.includes("Object.assign(materialMarks, areaPlanRes.marks)"), "brain-core の差し込みと印"); n++;
console.log(`area-plan-line ok ${n}`);
// ブレインから1文で呼ぶ形（スイッチ off・申込以降は同じ text）
{
  const blocks: Array<{ key: string; text: string; from: "cs" | "route" | "intake" }> = [];
  const pc = { desired_area: "本町・心斎橋", other_requests: "エリアの元の言い方: 本町、心斎橋、谷町四丁目\n読めなかった駅: 谷町四丁目" };
  assert.deepEqual(areaPlanForBrain(pc, false, "前", blocks, {}), { text: "前", marks: {} });
  assert.deepEqual(areaPlanForBrain(pc, true, "前", blocks, { AREA_PLAN_LINE: "on" }), { text: "前", marks: {} });
  const r = areaPlanForBrain(pc, false, "前", blocks, { AREA_PLAN_LINE: "on" });
  assert.ok(r.text.startsWith("前\n\nエリア: 本町、心斎橋、谷町四丁目") && r.marks.area_plan_line > 0 && blocks.length === 1 && blocks[0].key === "area_plan_line");
  console.log("area-plan-line brain ok"); }
