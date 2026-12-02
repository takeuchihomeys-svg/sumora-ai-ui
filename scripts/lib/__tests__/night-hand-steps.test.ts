// 2026-12-02 作業員D: 晩の仕事に入れた輪の表の手の段の台本は、DB に書かない・LLM を呼ばない（統括役の決め: DB に書く台本は入れない）
// 実行: npx tsx scripts/lib/__tests__/night-hand-steps.test.ts
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { nightZeroCostSteps } from "../exam-night-jobs";

const steps = nightZeroCostSteps("x.json").filter((s) => s.name.startsWith("輪の表の手の段"));
assert.equal(steps.length, 13);
for (const s of steps) {
  const f = join(__dirname, "..", "..", "..", s.args[0]);
  assert.ok(existsSync(f), s.args[0]);
  const src = readFileSync(f, "utf8");
  assert.ok(!/\.upsert\(|\.insert\(|\.update\(|\.delete\(/.test(src), `DB に書く: ${s.args[0]}`);
  assert.ok(!/messages\.create|chat\.completions|api\.anthropic\.com|api\.deepseek\.com|api\.openai\.com/.test(src), `LLM を呼ぶ: ${s.args[0]}`);
}
console.log("night-hand-steps: ok");
