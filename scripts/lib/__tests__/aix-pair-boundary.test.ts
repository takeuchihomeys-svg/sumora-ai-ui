// 実行: npx tsx scripts/lib/__tests__/aix-pair-boundary.test.ts（#688 隣り合う AIX の境目）
import assert from "node:assert/strict";
import { AIX_PAIRS, pairSideOf, pairTurns } from "../aix-pair-boundary";

const ev = AIX_PAIRS.find((p) => p.id === "estimate_vs_check")!;
assert.equal(pairSideOf("aix:estimate_sheet", ev), "見積書送る");
assert.equal(pairSideOf("AIX:property_check_result", ev), "物件確認した");
assert.equal(pairSideOf("2段:check", ev), null);
assert.equal(pairSideOf("AIX:viewing_invite", ev), null);
const ts = pairTurns([
  { conv: "a", act: "AIX:estimate_sheet", axes: { cust: "費用" } },
  { conv: "b", act: "返信", axes: {} },
  { conv: "c", act: "aix:property_check_result/available", axes: { cust: "お礼・了承" } },
], ev);
assert.deepEqual(ts.map((t) => t.act), ["見積書送る", "物件確認した"]);
assert.equal(AIX_PAIRS.length, 3);
console.log("aix-pair-boundary: PASS");
