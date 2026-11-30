// 実行: npx tsx scripts/lib/__tests__/budget-forecast-advice.test.ts
import assert from "node:assert/strict";
import { budgetForecastAdvice } from "../budget-forecast-advice";

assert.deepEqual(budgetForecastAdvice({ provider: "Claude", spendUsd: 100, forecastUsd: 180, creditUsd: 200, lineUsd: 150 }), { over: false, proposedLineUsd: null, line: null });
const a = budgetForecastAdvice({ provider: "Claude", spendUsd: 120, forecastUsd: 240, creditUsd: 200, lineUsd: 180 });
assert.equal(a.proposedLineUsd, 140);
assert.ok(a.line!.includes("180 → 140") && a.line!.includes("案だけ") && a.line!.includes("動かすかは人が決める"), a.line!);
// 今の使用額より前には出さない
assert.equal(budgetForecastAdvice({ provider: "Claude", spendUsd: 170, forecastUsd: 300, creditUsd: 200, lineUsd: 180 }).proposedLineUsd, 170);
assert.ok(budgetForecastAdvice({ provider: "Claude", spendUsd: 100, forecastUsd: 300, creditUsd: 200, lineUsd: null }).line!.includes("線が未設定"));
assert.equal(budgetForecastAdvice({ provider: "DeepSeek", spendUsd: 5, forecastUsd: 50, creditUsd: 0, lineUsd: 10 }).line, null);
console.log("budget-forecast-advice: PASS");
