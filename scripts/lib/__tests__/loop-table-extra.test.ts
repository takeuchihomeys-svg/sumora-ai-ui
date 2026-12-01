// 2026-12-02 作業員D: 輪の表の上書き（今ある台本を段に当てる）と cron の数え・竹内さんへの質問の物差し
// 実行: npx tsx scripts/lib/__tests__/loop-table-extra.test.ts
import assert from "node:assert/strict";
import { withLoopExtra, LOOP_EXTRA } from "../loop-table-extra";
import { cronScriptsOf } from "../loop-table";
import { ownerQuestionMetricsOf } from "../owner-questions-metrics";

const E = { find: [], subdivide: [], foundation: [], link: [], close: [] };
const t = withLoopExtra({ 竹内さんへの質問: { ...E, foundation: ["owner-questions"] }, 返信: { ...E, find: ["a"] } });
assert.deepEqual(t["竹内さんへの質問"].foundation, ["owner-question-intake"]); // 手の道具を貯め口に当て替え
assert.deepEqual(t["竹内さんへの質問"].close, ["audit-owner-questions-metrics"]);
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
console.log("loop-table-extra: ok");
