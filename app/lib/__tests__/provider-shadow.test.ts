// 2026-11-29 作業員L（#670）: 本番の影の比べの関所（純関数）
// 実行: npx tsx app/lib/__tests__/provider-shadow.test.ts
import assert from "node:assert/strict";
import { shadowStopWhy, shadowPicked, providerShadowOn, shadowActionOf, shadowDailyCap } from "../provider-shadow";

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
assert.equal(shadowDailyCap(auto, {}, now), 18.75, "(475−400)/4日");
assert.equal(shadowDailyCap({ ...auto, monthOpenaiUsd: 100 }, {}, now), 20, "上限 $20");
assert.equal(shadowDailyCap({ ...auto, monthOpenaiUsd: 470 }, {}, now), 3, "残りが少なければ $3 を下回らない");
assert.equal(shadowDailyCap({ ...auto, periodEndMs: now - DAY }, {}, now), 3, "期が過ぎたら $3");
assert.equal(shadowStopWhy(base, { ...auto, todayUsd: 10 }, ON, now), null, "寄せた上限なら $10 でも投げる");
assert.equal(shadowStopWhy(base, { ...auto, todayUsd: 10, autoCapOn: false }, ON, now), "daily_cap");
assert.equal(shadowStopWhy(base, { todayUsd: 0, monthOpenaiUsd: 300, allowanceUsd: 500 }, ON, now), null, "余地は期の枠 $500 で数える");
assert.equal(shadowStopWhy(base, { todayUsd: 0, monthOpenaiUsd: 481, allowanceUsd: 500 }, ON, now), "month_left");
console.log("provider-shadow ok 23");
