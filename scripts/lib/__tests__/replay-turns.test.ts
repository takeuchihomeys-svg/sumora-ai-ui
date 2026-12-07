// 実行: npx tsx scripts/lib/__tests__/replay-turns.test.ts
import assert from "node:assert/strict";
import { replayAcceptOf, replaySpecsOf, replayCompare, type WatchTurn } from "../replay-turns";

assert.deepEqual(replayAcceptOf({ path: "返信" }), ["返信", "2段"]);
assert.deepEqual(replayAcceptOf({ path: "AIX", staff_aix: ["viewing_invite"] }), ["AIX:viewing_invite"]);
assert.deepEqual(replayAcceptOf({ path: "AIX", staff_aix: null }), ["AIX"]);
assert.deepEqual(replayAcceptOf({ path: "AIX", staff_aix: ["x y", "estimate_sheet", "estimate_sheet"] }), ["AIX:estimate_sheet"]);
assert.equal(replayAcceptOf({ path: null }), null, "道の無い番は入れない");
assert.equal(replayAcceptOf(null), null);

const T = (conv: string, at: string, w: string | null, path: string | null, aix?: string[], src = "device"): WatchTurn => ({ conversation_id: conv, customer_turn_at: at, verdict_detail: { path, staff_writer: w, staff_writer_src: src, staff_aix: aix ?? null } });
const rows = [
  T("aaaaaaaa-1", "2026-12-01T02:00:00Z", "takeuchi", "AIX", ["viewing_invite"]),
  T("aaaaaaaa-1", "2026-11-30T02:00:00Z", "takeuchi", "返信"), // 同じ会話の古い番は外す
  T("bbbbbbbb-2", "2026-11-29T02:00:00Z", "employee", "返信"),
  T("cccccccc-3", "2026-11-28T02:00:00Z", "takeuchi", null), // 道なし
  T("dddddddd-4", "2026-11-27T02:00:00Z", null, "返信"), // 書き手不明
  T("yyyyyyyy-5", "2026-11-26T02:00:00Z", "takeuchi", "返信"), // テスト
  T("eeeeeeee-6", "2026-11-25T02:00:00Z", "takeuchi", "返信"),
];
const isTest = (c: string) => c.startsWith("yyyy");
const s = replaySpecsOf(rows, { day: "2026-12-02", writers: ["takeuchi"], n: 10, isTest });
assert.deepEqual(s.map((x) => x.conv), ["aaaaaaaa-1", "eeeeeeee-6"]);
assert.deepEqual(s.map((x) => x.id), ["r261202-01", "r261202-02"]);
assert.deepEqual(s[0].accept, ["AIX:viewing_invite"]);
assert.equal(replaySpecsOf(rows, { day: "2026-12-02", writers: ["takeuchi", "employee"], n: 10, isTest }).length, 3);
assert.equal(replaySpecsOf(rows, { day: "2026-12-02", writers: ["takeuchi"], n: 1, isTest }).length, 1, "n まで");

// 書き手が文の癖だけの番は使わない（styleOk で使う）
{ const st = [T("ffffffff-7", "2026-12-01T05:00:00Z", "takeuchi", "返信", undefined, "style_edit")];
  assert.equal(replaySpecsOf(st, { day: "2026-12-02", writers: ["takeuchi"], n: 10, isTest }).length, 0);
  assert.equal(replaySpecsOf(st, { day: "2026-12-02", writers: ["takeuchi"], n: 10, isTest, styleOk: true }).length, 1); }
const c = replayCompare([
  { id: "r1", conv: "aaaaaaaa-1", off: true, on: true },
  { id: "r2", conv: "bbbbbbbb-2", off: false, on: true },
  { id: "r3", conv: "cccccccc-3", off: true, on: false },
  { id: "r4", conv: "dddddddd-4", off: null, on: true },
]);
assert.equal(c.n, 3); assert.equal(c.offMatch, 2); assert.equal(c.onMatch, 2);
assert.deepEqual(c.better, ["bbbbbbbb"]); assert.deepEqual(c.worse, ["cccccccc"]);
assert.ok(!c.line.includes("-2") && c.line.includes("悪くなった 1"));
console.log("replay-turns ok");
