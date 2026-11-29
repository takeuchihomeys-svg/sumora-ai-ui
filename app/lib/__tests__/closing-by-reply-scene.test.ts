// 2026-11-30 作業員L（#505 土台×場面の表）: 決めに行くの物差しを場面ごとに（closingByReplySceneOf・純関数）
// 実行: npx tsx app/lib/__tests__/closing-by-reply-scene.test.ts
import assert from "node:assert/strict";
import { closingByReplySceneOf, closingVerdictOf, type ClosingRow } from "../closing-chance";

const row = (scene: string | null, tk: boolean, br: boolean): ClosingRow => ({ id: 1, conv: "c", at: "t", takeuchiClose: tk, closeHow: null, brainClose: br, brainAct: null, readiness: null, level: null, verdict: closingVerdictOf(tk, br), applied14: null, gaps: [], scene });
const out = closingByReplySceneOf([row("viewing", true, true), row("viewing", true, false), row("viewing", false, true), row("cost", true, true), row(null, false, false)]);
assert.deepEqual(out.map((x) => [x.scene, x.n, x.takeuchiClose, x.both, x.missed, x.early, x.closeRate]), [
  ["viewing", 3, 2, 1, 1, 1, 50],
  ["(場面なし)", 1, 0, 0, 0, 0, null],
  ["cost", 1, 1, 1, 0, 0, 100],
]);
console.log("closing-by-reply-scene ok 1");
