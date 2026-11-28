// scripts/lib/closing-by-scene.ts（#766 決めに行くを場面で分ける）
// 実行: npx tsx scripts/lib/__tests__/closing-by-scene.test.ts
import assert from "node:assert/strict";
import { closingByScene } from "../closing-by-scene";

const route = [
  { conv: "aaaaaaaa", at: "2026-11-10T03:00:00.000+00:00", node: "viewed", branch: null },
  { conv: "aaaaaaaa", at: "2026-11-12T03:00:00.000+00:00", node: "estimate", branch: "screening_concern" },
  { conv: "bbbbbbbb", at: "2026-11-11T05:00:00.000+00:00", node: "estimate", branch: null },
];
const out = closingByScene([
  { conv: "aaaaaaaa", at: "2026-11-10T03:10", takeuchiClose: true, brainClose: true, verdict: "both", applied14: true },
  { conv: "aaaaaaaa", at: "2026-11-12T03:05", takeuchiClose: true, brainClose: false, verdict: "missed", applied14: false },
  { conv: "bbbbbbbb", at: "2026-11-11T05:00", takeuchiClose: false, brainClose: true, verdict: "early", applied14: null },
  { conv: "bbbbbbbb", at: "2026-11-11T05:00", takeuchiClose: false, brainClose: false, verdict: "neither", applied14: null },
  { conv: "cccccccc", at: "2026-11-11T05:00", takeuchiClose: true, brainClose: false, verdict: "missed", applied14: null },
], route);
const by = Object.fromEntries(out.map((s) => [s.scene, s]));
assert.equal(by["viewed"].both, 1, "30分の内の照らしの番の駅");
assert.equal(by["viewed"].applied14, 1);
assert.equal(by["分:screening_concern"].missed, 1, "分かれ道があれば分かれ道");
assert.equal(by["estimate"].early, 1);
assert.equal(by["場面なし"].n, 1, "照らしに無い会話は場面なし");
assert.equal(out.reduce((a, s) => a + s.n, 0), 4, "neither は数えない");
console.log("closing-by-scene: PASS");
