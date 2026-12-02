// 2026-12-01 作業員L（#670・竹内さん 12/01「ブレインのところをオープンAIにスイッチできるように」「とりあえず月 $200 で」・既定 off）
// 実行: npx tsx app/lib/__tests__/brain-provider-switch.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brainProviderPick, brainOpenaiForecastLine, isBrainRouteName, BRAIN_PROVIDER_OPENAI, BRAIN_PROVIDER_OPENAI_AUTO_SEND, BRAIN_OPENAI_MODEL_DEFAULT } from "../brain-provider-switch";
import { STAGED_SWITCHES } from "../switch-stage";
import { stageOf } from "../rollout";

const base = { routeName: "brain_fresh", on: true, autoSend: false, autoSendOn: false, openaiUsd: 10, allowanceUsd: 200, stopShare: 0.95 };

// 名札
assert.ok(isBrainRouteName("brain_fresh") && isBrainRouteName("brain_full"));
assert.ok(!isBrainRouteName("reply_generate") && !isBrainRouteName("brain_sweep") && !isBrainRouteName(null));

// 振り分け
assert.deepEqual(brainProviderPick(base), { openai: true, model: BRAIN_OPENAI_MODEL_DEFAULT, why: "OpenAI 10.00／200" });
assert.equal(brainProviderPick({ ...base, routeName: "brain_full" }).openai, true);
assert.equal(brainProviderPick({ ...base, routeName: "reply_generate" }).openai, false, "ブレイン以外は回さない");
assert.equal(brainProviderPick({ ...base, on: false }).openai, false, "既定 off");
assert.equal(brainProviderPick({ ...base, autoSend: true }).openai, false, "自動返信の番は別の名前が off なら Claude");
assert.equal(brainProviderPick({ ...base, autoSend: true, autoSendOn: true }).openai, true);
assert.equal(brainProviderPick({ ...base, openaiUsd: null }).openai, false, "使用額が読めない時は Claude");
assert.equal(brainProviderPick({ ...base, openaiUsd: Number.NaN }).openai, false);
assert.equal(brainProviderPick({ ...base, openaiUsd: 189.99 }).openai, true, "枠×0.95 の手前");
assert.equal(brainProviderPick({ ...base, openaiUsd: 190 }).openai, false, "枠×0.95 で Claude に戻す");
assert.equal(brainProviderPick({ ...base, model: "gpt-x" }).model, "gpt-x", "env で替えられる");
assert.equal(brainProviderPick({ ...base, model: "  " }).model, BRAIN_OPENAI_MODEL_DEFAULT);
// Claude 以外の相手を返さない（DeepSeek には決して回さない）
for (const u of [0, 100, 190, 500]) {
  const p = brainProviderPick({ ...base, openaiUsd: u });
  assert.ok(p.openai ? /^gpt-/.test(p.model ?? "") : p.model === null);
}

// 月の見込みの1行
const f = brainOpenaiForecastLine({ brainCallsPerDay: 100, avgIn: 10000, avgCacheRead: 0, avgOut: 1000, price: { in: 1, read: 0.1, out: 4 }, otherOpenaiMonthUsd: 50, allowanceUsd: 200 });
assert.equal(f.brainMonthUsd, 42); // (0.01+0.004)×100×30
assert.equal(f.totalUsd, 92);
assert.ok(f.fits && f.line.includes("収まる") && f.line.includes("既定 off"));
const g = brainOpenaiForecastLine({ brainCallsPerDay: 1000, avgIn: 10000, avgCacheRead: 0, avgOut: 1000, price: { in: 1, read: 0.1, out: 4 }, otherOpenaiMonthUsd: 50, allowanceUsd: 200 });
assert.ok(!g.fits && g.line.includes("越える"));

// 既定 off（rollout_overrides の行が無ければ off）。stageOnNow で読む物は PROVIDER_SHADOW・CONDUCTOR_INTAKE と同じく STAGED_SWITCHES（stagedOn の名簿）には入れない
for (const n of [BRAIN_PROVIDER_OPENAI, BRAIN_PROVIDER_OPENAI_AUTO_SEND]) {
  assert.ok(!STAGED_SWITCHES.some((x) => x.name === n), `stagedOn の名簿に入れない ${n}`);
  assert.equal(stageOf(n, {}, []).kind, "off");
  assert.equal(stageOf(n, {}, [{ switch_name: n, stage: "pct:10" }]).kind, "pct");
}

// 配線: 試験でない番だけ・自動返信の門より前に決め、門は OpenAI に決まった番だけ越える・予算で回っていない番だけ・場面の行にも枠の歯止め
const src = readFileSync(join(__dirname, "..", "llm-alt-provider.ts"), "utf8");
const iPick = src.indexOf(`stageOnNow("${BRAIN_PROVIDER_OPENAI}", convForGate)`);
const iGate = src.indexOf("!cfg.allowAutoSend && !brainProviderTarget");
const iBudget = src.indexOf("let budgetTarget: AltProviderConfig | null = null;");
const iUse = src.indexOf("if (!budgetTarget && brainProviderTarget) { budgetTarget = brainProviderTarget; budgetFallback = true; }");
const iScene = src.indexOf("const { sceneRouteToOpenAI }");
assert.ok(iPick > 0 && iGate > iPick && iBudget > iGate && iUse > iBudget && iScene > iUse, "配線の順");
assert.ok(/let brainProviderTarget[^]*?if \(!cfg\.testMode\)/.test(src), "試験の間は使わない");
assert.ok(src.slice(iScene, iScene + 1500).includes("bp.isBrainRouteName(routeName)"), "場面の行でもブレインは枠で止める");
assert.ok(!/deepseek/i.test(src.slice(iPick - 200, iPick + 1400)), "ブレインのスイッチは DeepSeek を読まない");

console.log("brain-provider-switch: ok");
