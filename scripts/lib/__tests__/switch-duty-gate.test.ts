// scripts/lib/__tests__/switch-duty-gate.test.ts — 段上げの前の関所（受け持ち表に行があるか・2026-12-07 作業員L 2代目）
// 実行: npx tsx scripts/lib/__tests__/switch-duty-gate.test.ts
import assert from "node:assert/strict";
import { switchDutyOf, switchDutyGate, switchDutyLine, autoOnDutyGateOn } from "../switch-duty-gate";
import { SWITCH_TARGET_MARK } from "../exam-snapshot-need";
import { OWN_ROWS } from "../../../app/lib/conductor-ownership";
import { CONDUCTOR_DUTY } from "../conductor-duty";

const own = [
  { key: "route_backplan", name: "逆算の計画（APPLY_ROUTE_BACKPLAN）", mark: "route_backplan" },
  { key: "ack_confirm", name: "ACK_FORM_BRAIN・ACK_CONFIRM_AIX_PATH", mark: "ack_confirm" },
  { key: "lonely", name: "どこにも無い部品（LONELY_SW）", mark: "lonely" },
];
const duty = [{ id: "route.path", partKeys: ["route_backplan"] }, { id: "n.promise", partKeys: ["ack_confirm"] }];
const o = { targetMark: { APPLY_ROUTE_BACKPLAN: "route_backplan" }, ownRows: own, duty, exempt: { TSUNAGI_VIEWING_LINE: "返信の方向の文に1行足すだけ" } };

// 印 → 部品 → 土台
assert.deepEqual(switchDutyOf("APPLY_ROUTE_BACKPLAN", o), { sw: "APPLY_ROUTE_BACKPLAN", ok: true, mark: "route_backplan", part: "route_backplan", duty: "route.path", why: "受け持ち表 route.path › route_backplan" });
// 印の表に無くても部品の表の名前に書いたスイッチで当たる（・で並べた名前も）
assert.equal(switchDutyOf("ACK_CONFIRM_AIX_PATH", o).duty, "n.promise");
assert.equal(switchDutyOf("ACK_FORM_BRAIN", o).duty, "n.promise");
// 名前の一部だけの一致は当てない（ACK_FORM は ACK_FORM_BRAIN ではない）
assert.equal(switchDutyOf("ACK_FORM", o).ok, false);
// 土台の下に無い部品は止まる
assert.match(switchDutyOf("LONELY_SW", o).why, /部品 lonely がどの土台の下にも無い/);
// 何も無い
assert.match(switchDutyOf("NOPE_SW", o).why, /材料の印も部品の表の行も無い/);
// 印はあるが部品の表に無い
assert.match(switchDutyOf("X_SW", { ...o, targetMark: { X_SW: "x_mark" } }).why, /部品の表に印 x_mark の行が無い/);
// ブレインの材料ではない部品は関所の外
assert.equal(switchDutyOf("TSUNAGI_VIEWING_LINE", o).ok, true);

const g = switchDutyGate(["APPLY_ROUTE_BACKPLAN", "NOPE_SW", "NOPE_SW"], o);
assert.equal(g.pass.length, 1); assert.equal(g.stop.length, 1);
assert.match(switchDutyLine(g), /受け持ち表の関所: 通る 1・止まる 1（NOPE_SW: 材料の印も部品の表の行も無い）/);
assert.equal(autoOnDutyGateOn({}), true);
assert.equal(autoOnDutyGateOn({ AUTO_ON_DUTY_GATE: "off" }), false);

// 本物の表: 12/07 に載せた13の印のスイッチは関所を通る（統括役の頼み 1）
const real = { targetMark: SWITCH_TARGET_MARK, ownRows: OWN_ROWS, duty: CONDUCTOR_DUTY };
for (const sw of ["BRAIN_GUARANTOR_WORDING", "LEDGER_ESTIMATE_DECL_WIDE", "BRAIN_FRESH_STABLE_ORDER", "BRAIN_PRIORITY_KB_SITUATION", "PROMISE_DUE_BUSINESS_DAYS", "PROMISE_DUE_WEEK_WORDS", "REACTION_PASS_WIDE", "COMPANY_FACT_PAYMENT_TRANSFER_FIRST", "BRAIN_RAG_EXAMPLES", "SENT_CONFIRMED_NOTE", "BRAIN_SEVEN_FIELDS", "SITUATION_TIMELINE_WIDE", "VIEWING_CONFIRMED_ACK_WAIT"]) {
  assert.equal(switchDutyOf(sw, real).ok, true, `${sw}: ${switchDutyOf(sw, real).why}`);
}
console.log("switch-duty-gate ok");
