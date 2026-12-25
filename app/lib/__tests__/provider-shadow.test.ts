// 2026-11-29 作業員L（#670）: 本番の影の比べの関所（純関数）
// 実行: npx tsx app/lib/__tests__/provider-shadow.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { shadowStopWhy, shadowPicked, providerShadowOn, shadowActionOf, shadowDailyCap, shadowUsageOf, shadowUsdOf, SHADOW_ZERO_USAGE, shadowOpenaiStopAtUsd } from "../provider-shadow";
import { addRow } from "../llm-budget-route-server";
import { brainProviderPick } from "../brain-provider-switch";
import { fromOpenAIResponse } from "../llm-alt-provider";
import { altPriceOf } from "../llm-price";

const ON = { PROVIDER_SHADOW: "on", PROVIDER_SHADOW_EVERY: "1" };
const base = { routeName: "brain_full", conversationId: "c1", testMode: false, autoSend: false, on: true };
const ok = { todayUsd: 0, monthOpenaiUsd: 22 };
assert.equal(providerShadowOn({}), false, "既定 off");
assert.equal(shadowStopWhy({ ...base, on: false }, ok, {}), "off", "段階で off");
assert.equal(shadowStopWhy(base, ok, ON), null, "on・選んだ番・余地あり＝投げる");
assert.equal(shadowStopWhy({ ...base, testMode: true }, ok, ON), "test_mode");
assert.equal(shadowStopWhy({ ...base, routeName: "conductor_intake" }, ok, ON), "route");
assert.equal(shadowStopWhy(base, null, ON), "budget_unknown", "数えられない時は投げない");
assert.equal(shadowStopWhy(base, { todayUsd: 3.1, monthOpenaiUsd: 22 }, ON), "daily_cap", "1日 $3");
assert.equal(shadowStopWhy(base, { todayUsd: 0, monthOpenaiUsd: 81 }, ON), "month_left", "余地が $20 を切ったら止める（100−81=19）");
assert.equal(shadowStopWhy(base, { todayUsd: 0, monthOpenaiUsd: 79 }, ON), null);
// 1/N は会話ごとに決まる
const picked = Array.from({ length: 200 }, (_, i) => shadowPicked(`conv-${i}`, 5)).filter(Boolean).length;
assert.ok(picked > 20 && picked < 70, `5番に1番くらい（${picked}/200）`);
assert.equal(shadowPicked("x", 5), shadowPicked("x", 5));
assert.equal(shadowPicked(null, 5), false);
assert.equal(shadowActionOf("reply_generate"), "reply_generate:shadow");

// 2026-12-10 作業員F: 期の残り5日から影の1日の上限を寄せる（PROVIDER_SHADOW_AUTO_CAP・最大 $20・本番の判断は動かさない）
const DAY = 86_400_000;
const now = Date.UTC(2027, 0, 6, 3);
const end = Date.UTC(2027, 0, 10, 3); // 残り4日
const auto = { todayUsd: 0, monthOpenaiUsd: 400, periodEndMs: end, allowanceUsd: 500, stopShare: 0.95, autoCapOn: true };
assert.equal(shadowDailyCap({ ...auto, autoCapOn: false }, {}, now), 3, "段が off なら $3 のまま");
assert.equal(shadowDailyCap({ ...auto, periodEndMs: now + 10 * DAY }, {}, now), 3, "残り5日より前は $3");
assert.equal(shadowDailyCap(auto, {}, now), 6.25, "(影の線 425−400)/4日（12/25 W1: 本番の線 475 まで使う計画にしない）");
assert.equal(shadowDailyCap({ ...auto, monthOpenaiUsd: 100 }, {}, now), 20, "上限 $20");
assert.equal(shadowDailyCap({ ...auto, monthOpenaiUsd: 470 }, {}, now), 3, "残りが少なければ $3 を下回らない");
assert.equal(shadowDailyCap({ ...auto, periodEndMs: now - DAY }, {}, now), 3, "期が過ぎたら $3");
assert.equal(shadowStopWhy(base, { ...auto, todayUsd: 5 }, ON, now), null, "寄せた上限（6.25）なら $5 でも投げる");
assert.equal(shadowStopWhy(base, { ...auto, todayUsd: 5, autoCapOn: false }, ON, now), "daily_cap");
assert.equal(shadowStopWhy(base, { todayUsd: 0, monthOpenaiUsd: 300, allowanceUsd: 500 }, ON, now), null, "余地は期の枠 $500 で数える");
// 2026-12-25 W1（#1677 ②）: 止める順＝裏の比べ（影）→試験→本番。影は本番の線（500×0.95＝475）の 0.10 手前（425）で止まる
assert.equal(shadowStopWhy(base, { todayUsd: 0, monthOpenaiUsd: 481, allowanceUsd: 500 }, ON, now), "openai_line", "前は month_left（480）＝本番より後まで残っていた");
assert.equal(shadowStopWhy(base, { todayUsd: 0, monthOpenaiUsd: 424.99, allowanceUsd: 500, stopShare: 0.95 }, ON, now), null);
assert.equal(shadowStopWhy(base, { todayUsd: 0, monthOpenaiUsd: 425, allowanceUsd: 500, stopShare: 0.95 }, ON, now), "openai_line");
assert.equal(shadowStopWhy(base, { todayUsd: 0, monthOpenaiUsd: 449, allowanceUsd: 500, stopShare: 0.95 }, { ...ON, PROVIDER_SHADOW_STOP_GAP: "0.05" }, now), null, "env で間を 0.05 に");
assert.equal(shadowOpenaiStopAtUsd({ allowanceUsd: 500, stopShare: 0.95 }, { PROVIDER_SHADOW_STOP_GAP: "x" }), 425, "字は既定");
assert.equal(shadowOpenaiStopAtUsd({ allowanceUsd: undefined }, {}), null, "枠の無い古い返しは線なし（month_left だけ）");
{
  // 影の線は本番の線（brainProviderPick と budgetDecision の 枠×止める割合）より必ず手前
  const prodLine = 500 * 0.95;
  assert.ok((shadowOpenaiStopAtUsd({ allowanceUsd: 500, stopShare: 0.95 }, {}) ?? Infinity) < prodLine, "影は本番より先に止まる");
  for (const g of ["0", "0.5", "0.2"]) assert.ok((shadowOpenaiStopAtUsd({ allowanceUsd: 500, stopShare: 0.95 }, { PROVIDER_SHADOW_STOP_GAP: g }) ?? Infinity) <= prodLine, `間 ${g} でも本番の線を越えない`);
}
// 2026-12-25 W1（#1677 ②）: 影の費用（読み切りの形の usage から・12/10〜24 は1行も残らなかった）
{
  const j = fromOpenAIResponse({ choices: [{ message: { content: "{}" } }], usage: { prompt_tokens: 1000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 600 } } }, "gpt-6.2-sol");
  const u = shadowUsageOf(j);
  assert.deepEqual(u, { input_tokens: 400, output_tokens: 50, cache_read_input_tokens: 600 }, "OpenAI の応答（Anthropic の形に直した物）の usage＝当たらない入力・当たった入力・出力");
  const usd = shadowUsdOf(u, altPriceOf("gpt-6.2-sol"));
  assert.ok(Math.abs(usd - (400 * 2 + 600 * 0.1 + 50 * 10) / 1e6) < 1e-12 && usd > 0, `gpt-6.2-sol の単価で $ が出る（0 にならない）: ${usd}`);
  assert.equal(shadowUsdOf(u, null), 0, "単価の無い型は 0");
  assert.deepEqual(shadowUsageOf(null), SHADOW_ZERO_USAGE, "読めない応答は 0");
  assert.deepEqual(shadowUsageOf({ usage: { input_tokens: -3, output_tokens: Number.NaN, cache_read_input_tokens: "9" } }), SHADOW_ZERO_USAGE, "負・NaN・字は 0");
  // 構造: 影の道（shadowToOpenAI）は、応答を読んだ後・記録（recordShadow）の前に onUsage を呼ぶ。時間切れ・失敗の道も recordShadow の前に onUsage（0円の1行）
  const src = readFileSync(join(__dirname, "..", "llm-alt-provider.ts"), "utf8").replace(/\r\n/g, "\n");
  const head = src.indexOf("async function shadowToOpenAI(");
  const body = src.slice(head, src.indexOf("\nexport function installAltProvider", head));
  assert.ok(head > 0 && body.length > 200, "shadowToOpenAI の本体が読める");
  const rec = [...body.matchAll(/srv\.recordShadow\(/g)].map((m) => m.index ?? 0);
  assert.equal(rec.length, 3, "記録の道は3つ（時間切れ・答え・失敗）");
  for (const at of rec) {
    const lineStart = body.lastIndexOf("\n", at);
    const before = body.slice(Math.max(0, lineStart - 400), at);
    assert.ok(/onUsage\(/.test(before), `recordShadow の前に onUsage がある: ${body.slice(Math.max(0, at - 120), at + 40).replace(/\n/g, " ")}`);
  }
  const jsonAt = body.indexOf("await res.json()"), useAt = body.indexOf("onUsage(ps.shadowUsageOf(j)");
  assert.ok(jsonAt > 0 && useAt > jsonAt && useAt < rec[1], "答えの道: 応答を読む → usage を書く → 記録する の順");
  assert.ok(/if \(reported\) return;/.test(body), "費用の行は1回だけ（二重に数えない）");
  // OpenAI 側の歯止め（枠×0.95）が影を数える: 影の行は model＝OpenAI の型・action＝<名札>:shadow で llm_usage_logs に書く（recordAltUsage）→ 月の数え（addRow）が OpenAI に足す
  assert.ok(/recordAltUsage\(\{ model: oa\.model, action: ps\.shadowActionOf\(routeName\)/.test(body), "影の行の型は OpenAI の型のまま（月の数えが gpt- で拾う）");
  const sums = { claudeUsd: 0, openaiUsd: 0, deepseekUsd: 0 };
  addRow(sums, { id: 1, model: "gpt-6.2-sol", created_at: "2026-12-25T00:00:00Z", input_uncached: u.input_tokens, cache_read: u.cache_read_input_tokens, cache_write: 0, cache_write_5m: 0, cache_write_1h: 0, output_tokens: u.output_tokens });
  assert.ok(Math.abs(sums.openaiUsd - usd) < 1e-12 && sums.claudeUsd === 0, `月の数えが影の1回を OpenAI に足す: ${sums.openaiUsd}`);
  const pick = (oa: number) => brainProviderPick({ routeName: "brain_full", on: true, autoSend: false, autoSendOn: false, openaiUsd: oa, allowanceUsd: 500, stopShare: 0.95 }).openai;
  assert.equal(pick(475 - usd / 2), true, "影の分を足す前は線の下");
  assert.equal(pick(475 - usd / 2 + sums.openaiUsd), false, "影の分を足すと枠×0.95 に届いて本番も止まる＝歯止めが影を数える");
}
console.log("provider-shadow ok 31");
