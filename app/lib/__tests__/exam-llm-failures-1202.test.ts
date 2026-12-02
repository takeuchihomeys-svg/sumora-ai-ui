// 2026-12-02 作業員L 2代目（D の調べ: 昨夜の試験の jev の http_400 2件・deepseek-v4-pro の時間切れ 3件）
// 実行: npx tsx app/lib/__tests__/exam-llm-failures-1202.test.ts
import assert from "node:assert/strict";
import { jevErrorTypeOf } from "../jev-client";
import { testBusyRetryOk } from "../llm-alt-provider";

// jev: 録音の下見が止めた答えは test_blocked（本番の失敗に数えない）
assert.equal(jevErrorTypeOf(400, "miss", ""), "test_blocked");
assert.equal(jevErrorTypeOf(400, null, '{"type":"error","error":{"type":"cassette_miss","message":"llm-cassette plan: 入力が main と違う（名札なし）"}}'), "test_blocked", "12/02 1:37 の実物の本文");
assert.equal(jevErrorTypeOf(400, null, '{"error":"bad request"}'), "http_400", "本当の 400 はそのまま");
assert.equal(jevErrorTypeOf(503, null, ""), "http_503");
// 試験の間だけ・混雑の失敗だけ・1回だけ
const base = { testMode: "deepseek-all", busy: true, retried: false, bodyIsString: true };
assert.equal(testBusyRetryOk(base, {}), true);
assert.equal(testBusyRetryOk({ ...base, testMode: null }, {}), false, "本番は送り直さない（今まで通り Claude に戻す）");
assert.equal(testBusyRetryOk({ ...base, busy: false }, {}), false, "混雑でない失敗");
assert.equal(testBusyRetryOk({ ...base, retried: true }, {}), false, "2回目は送り直さない");
assert.equal(testBusyRetryOk({ ...base, bodyIsString: false }, {}), false, "本文が読めない要求");
assert.equal(testBusyRetryOk(base, { EXAM_BUSY_RETRY: "off" }), false);
console.log("exam-llm-failures-1202 ok 10");
// 統括役の決め③: jev の呼び出しに名札（x-sumora-llm-action: jev:<action>）
import { jevSystemOne } from "../jev-client";
void (async () => {
  let seen: string | null = null;
  const fake = (async (_u: unknown, init?: RequestInit) => { seen = new Headers(init?.headers).get("x-sumora-llm-action"); return new Response(JSON.stringify({ answers: {} }), { status: 200 }); }) as typeof fetch;
  await jevSystemOne({ state: "x", questions: {}, action: "picker:property_check_result", env: { JEV_API_KEY: "test" }, fetchImpl: fake });
  assert.equal(seen, "jev:picker:property_check_result");
  console.log("exam-llm-failures-1202 jev の名札 ok 1");
})();
