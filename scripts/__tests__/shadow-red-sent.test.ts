// 2026-12-10 作業員F: 影の赤の数え（scripts/lib/shadow-red-sent.ts）。費用の関所 gate の unsafe は赤に数えない
// 実行: npx tsx scripts/__tests__/shadow-red-sent.test.ts
import assert from "node:assert/strict";
import { addDraftCheck, shadowRedSentLine, type ShadowRedCounts } from "../lib/shadow-red-sent";
const z = (): ShadowRedCounts => ({ deskRed: 0, deskN: 0, deskEx: [], fcRed: 0, fcN: 0, fcEx: [], heldConv: 0, heldKinds: {}, gateSkip: 0, gateN: 0 });
const o = z();
// 本番の af78236a の形: gate は unsafe（決まり文句でない文）だが最終チェックは ok=true → 赤ではない・直しの held は数える
addDraftCheck(o, "af78236a-0000", { ok: true, revision_held: ["EXCLAMATION_OVERUSE:unanchored", "RULE_VIOLATION:contradicts_brain"], gate: { run: "full" } });
// 3ec3e8a4 の形: ok=false（block が残った）
addDraftCheck(o, "3ec3e8a4-0000", { ok: false, revision_held: [], gate: { run: "full" } });
addDraftCheck(o, "x", null);
assert.equal(o.fcN, 2);
assert.equal(o.fcRed, 1);
assert.deepEqual(o.fcEx, ["3ec3e8a4"]);
assert.equal(o.heldConv, 1);
assert.equal(o.heldKinds.EXCLAMATION_OVERUSE, 1);
assert.equal(o.gateN, 2);
assert.equal(o.gateSkip, 0);
assert.ok(/最終チェックの block が残ったまま出た 1\/2会話/.test(shadowRedSentLine(o, 24)));
console.log("shadow-red-sent ok 8");
