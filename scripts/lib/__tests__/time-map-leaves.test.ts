// 2026-12-02 作業員L 2代目（時間の地図の葉）
// 実行: npx tsx scripts/lib/__tests__/time-map-leaves.test.ts
import assert from "node:assert/strict";
import { timeLeavesOf, timeTallyOf, timeGapsOf, timeMorningLine, TIME_LEAF_JA, type TimeTurn } from "../time-map-leaves";

const unknown = { kind: "unknown" as const, startYmd: null, endYmd: null, source: null };
// 2026-12-02 は水曜（営業日）・2026-12-05 は土曜
let l = timeLeavesOf({ todayYmd: "2026-12-02", moveIn: { kind: "date", startYmd: "2026-12-10", source: "registered" }, promises: [{ overdue: true }], viewings: [{ ymd: "2026-12-04" }] });
assert.deepEqual(l, { move_in: "move_in.registered", remain: "remain.past_apply", promise: "promise.overdue", viewing: "viewing.upcoming", mgmt: "mgmt.open" });
l = timeLeavesOf({ todayYmd: "2026-12-05", moveIn: { kind: "date", startYmd: "2027-01-01", source: "conversation" }, promises: [{ overdue: false }], viewings: [{ ymd: "2026-12-01" }] });
assert.deepEqual(l, { move_in: "move_in.conversation", remain: "remain.apply_window", promise: "promise.upcoming", viewing: "viewing.none", mgmt: "mgmt.closed" }, "27日＝申込の目安の中・過ぎた内覧は数えない・土曜は休み");
assert.equal(timeLeavesOf({ todayYmd: "2026-12-02", moveIn: { kind: "date", startYmd: "2027-02-01", source: "registered" }, promises: [], viewings: [] }).remain, "remain.search_now", "61日＝今から探す");
assert.equal(timeLeavesOf({ todayYmd: "2026-12-02", moveIn: { kind: "date", startYmd: "2027-04-01", source: "registered" }, promises: [], viewings: [] }).remain, "remain.later", "120日＝時期を約束（110日の線）");
l = timeLeavesOf({ todayYmd: "2026-12-02", moveIn: unknown, promises: [], viewings: [] });
assert.equal(l.move_in, "move_in.unknown"); assert.equal(l.remain, "remain.none"); assert.equal(l.promise, "promise.none");
for (const v of Object.values(l)) assert.ok(TIME_LEAF_JA[v], `日本語の名前 ${v}`);
console.log("time-map-leaves 葉 ok 6");

const turns: TimeTurn[] = [
  { id: "q1", conv: "aaaaaaaa-1", leaves: { move_in: "move_in.unknown", remain: "remain.none", promise: "promise.overdue", viewing: "viewing.none", mgmt: "mgmt.open" } },
  { id: "q2", conv: "aaaaaaaa-1", leaves: { move_in: "move_in.unknown", remain: "remain.none", promise: "promise.overdue", viewing: "viewing.none", mgmt: "mgmt.open" } },
  { id: "q3", conv: "bbbbbbbb-2", leaves: { move_in: "move_in.registered", remain: "remain.past_apply", promise: "promise.overdue", viewing: "viewing.none", mgmt: "mgmt.closed" } },
];
const t = timeTallyOf(turns);
assert.equal(t.turns, 3); assert.equal(t.convs, 2);
assert.equal(t.byLeaf["promise.overdue"], 3);
assert.deepEqual(t.weak.overdue_promise, { n: 3, ids: ["q1", "q2", "q3"], convs: ["aaaaaaaa", "bbbbbbbb"] }, "会話は頭8字・重ねない");
assert.equal(t.weak.move_in_unknown.n, 2); assert.equal(t.weak.past_apply.n, 1);
const g = timeGapsOf(t, "2026-12-02");
assert.deepEqual(g.map((x) => x.what), ["時間の地図: 期限を過ぎた約束がある番"], "3番より少ない弱い所は穴にしない");
assert.equal(g[0].cause, "material"); assert.equal(g[0].foundation, "n.chrono"); assert.equal(g[0].count, 3);
assert.equal(timeGapsOf(t, "2026-12-02", { min: 1 }).length, 3);
assert.ok(timeMorningLine(t).includes("期限を過ぎた約束がある 3（100%）"));
console.log("time-map-leaves 数え ok 8");
import { timeQualityRows } from "../time-map-leaves";
{
  const q = timeQualityRows(t, "2026-12-02");
  assert.equal(q.length, 6);
  assert.deepEqual(q.find((x) => x.metric === "time_map:overdue_promise"), { day: "2026-12-02", metric: "time_map:overdue_promise", scope: "all", value: 3, n: 3, detail: { convs: 2 }, source: "audit-time-map:exam" }, "物差し time_map:overdue_promise（domain-close の名前と同じ）");
  assert.equal(q.find((x) => x.metric === "time_map:move_in_unknown_rate")?.value, 66.7);
  console.log("time-map-leaves 物差し ok 3");
}
