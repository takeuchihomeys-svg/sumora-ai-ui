// npx tsx scripts/lib/__tests__/tool-route-map.test.ts
import assert from "node:assert/strict";
import { toolPlaceOf, toolMapMorningLine, toolMapQualityRows, ledgerStageOf, ledgerStageMismatch, TOOL_STATIONS, type ToolPart } from "../tool-route-map";

const now = Date.parse("2026-11-29T12:00:00Z");
const P = (x: Partial<ToolPart>): ToolPart => ({ sw: "X", inCode: true, recordOnly: false, codeDefault: "off", mark: "m", linkOff: [], effN: 4, guardN: 1, noBaseN: 0, lastExam: null, staged: true, prod: "off", updatedAt: "2026-11-20T00:00:00Z", ledgerId: 1, owner: "作業員L", ...x });
const at = (x: Partial<ToolPart>) => { const r = toolPlaceOf(P(x), now); return `${r.station}.${r.state}`; };
assert.equal(at({ ledgerStage: "dropped" }), "tool:settled.retired");
assert.equal(at({ inCode: false }), "tool:built.missing");
assert.equal(at({ mark: null }), "tool:marked.no_mark");
assert.equal(at({ linkOff: ["R"] }), "tool:linked.partner_off");
assert.equal(at({ effN: 0 }), "tool:eff.eff0");
assert.equal(at({ effN: 2 }), "tool:eff.eff1_2");
assert.equal(at({ guardN: 0 }), "tool:eff.no_guard");
assert.equal(at({ noBaseN: 2 }), "tool:eff.no_base");
assert.equal(at({}), "tool:exam.not_run");
assert.equal(at({ queued: true }), "tool:exam.queued");
assert.equal(at({ lastExam: "悪化あり" }), "tool:exam.worse");
assert.equal(at({ lastExam: "比べた問題が少ない" }), "tool:exam.few");
assert.equal(at({ lastExam: "決まった", staged: false }), "tool:staged.not_listed");
assert.equal(at({ lastExam: "決まった" }), "tool:prod.off");
assert.equal(at({ prod: "pct" }), "tool:prod.pct");
assert.equal(at({ prod: "rolled_back" }), "tool:prod.rolled_back");
assert.equal(at({ prod: "all", onAfter: "worse" }), "tool:watch.worse");
assert.equal(at({ prod: "all" }), "tool:watch.few");
assert.equal(at({ prod: "all", onAfter: "ok" }), "tool:settled.on");
assert.equal(at({ codeDefault: "on", onAfter: "ok" }), "tool:settled.on", "コードの既定 on は本番で on");
assert.equal(at({ recordOnly: true, mark: null, effN: 0, codeDefault: "on" }), "tool:settled.on", "記録だけは印・試験の駅を通らない");
assert.equal(at({ recordOnly: true, mark: null, effN: 0, staged: false }), "tool:staged.not_listed");
assert.equal(at({ codeDefault: "shadow", mark: null }), "tool:marked.no_mark", "shadow は本番で on と数えない");
// 戻り道
assert.equal(toolPlaceOf(P({ lastExam: "悪化あり" }), now).back, "tool:eff");
assert.equal(toolPlaceOf(P({}), now).days, 9);
// 朝の1枚・数・台帳の段
const places = [P({}), P({ sw: "Y", ledgerStage: "dropped" }), P({ sw: "Z", mark: null })].map((x) => toolPlaceOf(x, now));
assert.match(toolMapMorningLine(places), /部品 3.*試験 1.*決まった 1.*ゴール 1/);
assert.equal(toolMapQualityRows(places, "2026-11-30", "t").length, TOOL_STATIONS.length * 2);
assert.equal(ledgerStageOf(places[1]), "dropped");
assert.equal(ledgerStageOf(places[0]), "built_off");
assert.equal(at({ recordOnly: true, codeDefault: "staged" }), "tool:prod.off", "段階で読む記録だけは all にするまで本番 off");
assert.equal(at({ inCode: false, ledgerStage: "on", codeDefault: null, recordOnly: true }), "tool:settled.on", "台帳で on の物は読み方の拾いが外れても missing にしない");
assert.equal(at({ ledgerStage: "blocked" }), "tool:settled.blocked");
assert.equal(at({ inCode: false, ledgerStage: "building" }), "tool:marked.no_mark".replace("marked.no_mark", "exam.not_run"), "作っている台帳の物は missing にしない");
assert.equal(ledgerStageMismatch(toolPlaceOf(P({ prod: "all", onAfter: "ok" }), now), "done"), false, "done は on より先");
console.log("tool-route-map ok 35");
