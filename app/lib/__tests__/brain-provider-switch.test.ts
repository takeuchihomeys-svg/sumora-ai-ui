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

// 2026-12-10 作業員F: Claude の特典の線に届いたらブレインを自動で OpenAI へ（BRAIN_BUDGET_AUTO_OPENAI・既定 off）
{
  const m = require("../brain-provider-switch") as typeof import("../brain-provider-switch");
  const a = { routeName: "brain_full", on: true, claudeSpendUsd: 195, lineUsd: 190 };
  assert.equal(m.brainBudgetAutoPick(a).go, true, "線を超えたら回す");
  assert.equal(m.brainBudgetAutoPick({ ...a, claudeSpendUsd: 189.99 }).go, false, "線の手前は Claude");
  assert.equal(m.brainBudgetAutoPick({ ...a, claudeSpendUsd: null }).go, false, "使用額が読めない時は Claude");
  assert.equal(m.brainBudgetAutoPick({ ...a, on: false }).go, false, "スイッチ off は Claude");
  assert.equal(m.brainBudgetAutoPick({ ...a, routeName: "reply_generate" }).go, false, "書き手は回さない");
  assert.equal(m.brainBudgetAutoPick({ ...a, scene: "見積", scenes: ["物件確認"] }).go, false, "場面を絞った時は外の場面は Claude");
  assert.equal(m.brainBudgetAutoPick({ ...a, scene: "物件確認", scenes: ["物件確認"] }).go, true);
  assert.equal(m.brainBudgetLineUsd({}), 190); assert.equal(m.brainBudgetLineUsd({ BRAIN_BUDGET_CLAUDE_LINE_USD: "150" }), 150); assert.equal(m.brainBudgetLineUsd({ BRAIN_BUDGET_CLAUDE_LINE_USD: "x" }), 190);
  assert.deepEqual(m.brainBudgetScenes({ BRAIN_BUDGET_AUTO_SCENES: " 物件確認, 見積 ," }), ["物件確認", "見積"]);
  // 枠×0.95 は自動の時も brainProviderPick が止める（on=true で渡しても）
  assert.equal(brainProviderPick({ ...base, openaiUsd: 476, allowanceUsd: 500 }).openai, false);
  // 朝の1枚
  const start = Date.parse("2026-12-09T15:00:00Z");
  const l = m.claudeLineMorning({ spendUsd: 40, periodStartMs: start, nowMs: start + 4 * 86_400_000, lineUsd: 190, creditUsd: 200 });
  assert.equal(l.avgPerDay, 10); assert.equal(l.reachDate, "2026-12-29"); assert.match(l.line, /2026-12-10〜.*\$40\.00.*1日 \$10\.00.*届く見込み 2026-12-29.*off/);
  assert.match(m.claudeLineMorning({ spendUsd: 191, periodStartMs: start, nowMs: start + 86_400_000, lineUsd: 190, creditUsd: 200, autoOn: true }).line, /に届いた.*on/);
  const o = m.openaiPaceMorning({ spendUsd: 25, allowanceUsd: 500, stopShare: 0.95, periodEndMs: start + 31 * 86_400_000, nowMs: start + 1 * 86_400_000, recentPerDay: 3 });
  assert.equal(o.leftUsd, 450); assert.equal(o.daysLeft, 30); assert.equal(o.allowedPerDay, 15); assert.match(o.line, /\$12\.00 余る向き/);
  // 配線: 手のスイッチが off の番だけ自動を見る・段の口で読む
  assert.ok(/!manualOn && await stageOnNow\("BRAIN_BUDGET_AUTO_OPENAI", convForGate\)/.test(src), "自動は段の口で読み手のスイッチが off の時だけ");
  assert.ok(/brainBudgetAutoPick\(/.test(src));
}

console.log("brain-provider-switch: ok");
