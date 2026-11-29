// scripts/lib/exam-scene-coverage.ts（試験の問題の場面と本番の番の比べ）
// 実行: npx tsx scripts/lib/__tests__/exam-scene-coverage.test.ts
import assert from "node:assert/strict";
import { sceneCoverage } from "../exam-scene-coverage";

const route = [
  { conv: "aaaaaaaa", at: "2026-11-10T03:00:00Z", node: "estimate", branch: null, sub1: "cost_over_budget", writer: "takeuchi" },
  { conv: "aaaaaaaa", at: "2026-11-11T03:00:00Z", node: "estimate", branch: null, sub1: null, writer: "takeuchi" },
  { conv: "bbbbbbbb", at: "2026-11-11T05:00:00Z", node: "viewed", branch: null, writer: "takeuchi" },
  { conv: "bbbbbbbb", at: "2026-11-12T05:00:00Z", node: "viewed", branch: "screening_concern", writer: "employee" },
];
const probs = [
  { id: "q1", conv: "bbbbbbbb-0000", at: "2026-11-11T05:10:00Z" },
  { id: "q2", conv: "bbbbbbbb-0000", at: "2026-11-12T05:00:00Z" },
  { id: "q3", conv: "cccccccc-0000", at: "2026-11-12T05:00:00Z" },
];
const r = sceneCoverage(probs, route);
assert.equal(r.prodTotal, 3, "本番は竹内さん本人の番だけ");
assert.deepEqual(r.outside, ["q3"], "照らしに無い会話は照らしの外");
assert.equal(r.scenes[0].scene, "estimate", "本番で多いのに問題0の場面が一番上");
assert.equal(r.scenes[0].problems, 0);
assert.equal(r.scenes.find((s) => s.scene === "分:screening_concern")!.problems, 1, "分かれ道は分かれ道で数える（本番は竹内さん本人でなくても問題は数える）");
const rs = sceneCoverage(probs, route, { sub: true });
assert.ok(rs.scenes.some((s) => s.scene === "estimate›cost_over_budget"), "--sub で細かい状態まで");
console.log("exam-scene-coverage: PASS");
