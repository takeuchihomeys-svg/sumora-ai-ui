// 2026-12-02 作業員D: 輪の表の上書き（今ある台本を段に当てる）と cron の数え・竹内さんへの質問の物差し
// 実行: npx tsx scripts/lib/__tests__/loop-table-extra.test.ts
import assert from "node:assert/strict";
import { withLoopExtra, LOOP_EXTRA } from "../loop-table-extra";
import { cronScriptsOf } from "../loop-table";
import { ownerQuestionMetricsOf } from "../owner-questions-metrics";

const E = { find: [], subdivide: [], foundation: [], link: [], close: [] };
const t = withLoopExtra({ 竹内さんへの質問: { ...E, foundation: ["owner-questions"] }, 返信: { ...E, find: ["a"] } });
assert.deepEqual(t["竹内さんへの質問"].foundation, ["owner-question-intake"]); // 手の道具を貯め口に当て替え
assert.deepEqual(t["竹内さんへの質問"].close, ["audit-owner-questions-metrics", "audit-domain-close"]);
assert.deepEqual(t["返信"].find, ["a"]); // 上書きの無い行はそのまま
assert.ok(!("AIXの連携の地図" in t)); // 表に無い分野は足さない
assert.ok(Object.keys(LOOP_EXTRA).length >= 3);
// cron: vercel.json の道の route.ts が台本の名を持つ物＋同じ関数を呼ぶ手元の台本
const src: Record<string, string> = { "/api/cron/kb-eval": "import x from \"scripts/kb-eval.ts\"; // scripts/kb-eval-set.ts", "/api/cron/design-knowledge": "scripts/kb-digest.ts" };
assert.deepEqual(cronScriptsOf(["/api/cron/kb-eval?x=1", "/api/cron/design-knowledge"], (p) => src[p] ?? "").sort(), ["kb-curate", "kb-digest", "kb-eval", "kb-eval-set"]);
assert.deepEqual(cronScriptsOf(["/api/cron/kb-eval"], (p) => src[p] ?? ""), ["kb-eval", "kb-eval-set"]); // 整理の cron が無ければ kb-curate は数えない
// 竹内さんへの質問の物差し
const now = Date.parse("2026-12-02T00:00:00Z");
const m = ownerQuestionMetricsOf([
  { status: "open", created_at: "2026-11-20T00:00:00Z", answered_at: null },
  { status: "open", created_at: "2026-12-01T00:00:00Z", answered_at: null },
  { status: "answered", created_at: "2026-11-25T00:00:00Z", answered_at: "2026-11-27T00:00:00Z" },
  { status: "answered", created_at: "2026-11-28T00:00:00Z", answered_at: "2026-11-29T00:00:00Z" },
  { status: "answered", created_at: "2026-09-01T00:00:00Z", answered_at: "2026-09-05T00:00:00Z" },
], now);
assert.deepEqual(m, { open: 2, openOld: 1, answered30: 2, answerDaysMedian: 1.5 });
// 12/02: 分野の閉じるの物差し（L の DOMAIN_CLOSE_METRICS_NEW の名のまま）
import("../domain-close-metrics").then(({ kbEvalMissOf, answeredToKbOf, healthFailuresOf, viewingSyncMatchOf, estimatePropertyMatchOf, pickupChosenRateOf }) => {
  assert.deepEqual(viewingSyncMatchOf({ value: 3, n: 40 }), { value: 92.5, n: 40 });
  assert.equal(viewingSyncMatchOf({ value: 0, n: 0 }), null);
  assert.deepEqual(estimatePropertyMatchOf({ day: "2026-12-02", prodMixups: { estimate_sheet: { match: 19, miss: 5 } } }, "2026-12-02"), { value: 79.2, n: 24 });
  assert.equal(estimatePropertyMatchOf({ day: "2026-12-01", prodMixups: { estimate_sheet: { match: 19, miss: 5 } } }, "2026-12-02"), null); // 古い日の地図は書かない
  assert.deepEqual(pickupChosenRateOf({ sent: 751, estimate: 229, reacted: 14, viewing_set: 27, ended: 9, checked: 19, viewing_offered: 3, passed: 1 }), { value: 2.6, n: 1044 });
  assert.deepEqual(kbEvalMissOf({ n: 40, r10: 0.85 }), { value: 6, n: 40 });
  assert.equal(kbEvalMissOf(null), null);
  assert.deepEqual(answeredToKbOf([{ status: "answered", answered_at: "2026-11-30T00:00:00Z", kb_id: "x" }, { status: "answered", answered_at: "2026-11-29T00:00:00Z", kb_id: null }, { status: "answered", answered_at: "2026-09-01T00:00:00Z", kb_id: "y" }], now), { value: 50, n: 2 });
  assert.deepEqual(healthFailuresOf(2, 5), { value: 7, detail: { cron: 2, llm: 5 } });
  console.log("loop-table-extra: ok");
});
