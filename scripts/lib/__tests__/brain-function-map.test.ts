// scripts/lib/brain-function-map.ts（ブレインの働きの表）
// 実行: npx tsx scripts/lib/__tests__/brain-function-map.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BRAIN_PARTS, BRAIN_GAPS, brainFunctionSummary, partState } from "../brain-function-map";

const ids = new Set([...readFileSync(join(__dirname, "..", "..", "..", "app", "lib", "linkage-map.ts"), "utf8").matchAll(/\{ id: "([a-z_.0-9]+)"/g)].map((m) => m[1]));
for (const p of BRAIN_PARTS) if (p.linkage) assert.ok(ids.has(p.linkage), `${p.name} の地図の行 ${p.linkage} が linkage-map に無い`);
const s = brainFunctionSummary({});
assert.equal(s.byFn.length, 6, "6つの働き");
assert.equal(s.byFn.reduce((a, x) => a + x.n, 0), BRAIN_PARTS.length);
assert.ok(/①覚える on \d+\/\d+.*⑥学ぶ on \d+\/\d+・切れ目 \d+/.test(s.line), s.line);
assert.equal(s.gaps, BRAIN_GAPS.length);
// shadow／log は on に数えない・env が先
const ms = BRAIN_PARTS.find((p) => p.switch === "MATERIAL_PRIORITY")!;
assert.equal(partState(ms, {}), "shadow");
assert.equal(partState(ms, { MATERIAL_PRIORITY: "on" }), "on");
assert.ok(brainFunctionSummary({ MATERIAL_PRIORITY: "on" }).byFn.find((x) => x.fn === "notice")!.on > s.byFn.find((x) => x.fn === "notice")!.on);
console.log(`brain-function-map: PASS（${s.line}）`);
