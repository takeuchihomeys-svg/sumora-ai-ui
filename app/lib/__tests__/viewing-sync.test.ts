// 実行: npx tsx app/lib/__tests__/viewing-sync.test.ts（台帳 #883・実物の形）
import assert from "node:assert/strict";
import { hhmm, planViewingSync, countViewingSync, greetingWritePlan, type ViewingRow } from "../viewing-sync";

assert.equal(hhmm("17:00:00"), "17:00"); assert.equal(hhmm("9:5"), "09:05"); assert.equal(hhmm(null), null); assert.equal(hhmm("25:00"), null);
const today = "2026-11-08";
const row = (id: string, d: string, t: string | null, created: string, status = "scheduled"): ViewingRow => ({ id, viewing_date: d, viewing_time: t, status, created_at: created });

// ③ 2d7548d5: 挨拶で 17:00 を作った後、会話で 16:30 に変わった → 時刻を直す
assert.deepEqual(planViewingSync({ conv: { ymd: "2026-11-08", time: "16:30", source: "customer_accepted" }, rows: [row("v1", "2026-11-08", "17:00:00", "2026-11-08T05:22:00Z")], postApply: false, todayYmd: today }),
  [{ kind: "update_time", id: "v1", ymd: "2026-11-08", from: "17:00", to: "16:30", source: "customer_accepted" }]);
// ②ac34b364／fd241181: 会話で決まったのに記録が無い → 作る
assert.deepEqual(planViewingSync({ conv: { ymd: "2026-11-26", time: "13:00", source: "meeting_place" }, rows: [], postApply: false, todayYmd: "2026-11-19" }),
  [{ kind: "insert", ymd: "2026-11-26", time: "13:00", source: "meeting_place" }]);
// 時刻が同じなら何もしない
assert.deepEqual(planViewingSync({ conv: { ymd: "2026-11-08", time: "17:00", source: "meeting_place" }, rows: [row("v1", "2026-11-08", "17:00:00", "x")], postApply: false, todayYmd: today }), []);
// 会話の時刻が読めない（候補2つへの了承）→ 行があれば触らない・無ければ日だけで作る
assert.deepEqual(planViewingSync({ conv: { ymd: "2026-11-08", time: null, source: "staff_meeting_text" }, rows: [row("v1", "2026-11-08", "17:00:00", "x")], postApply: false, todayYmd: today }), []);
// ④ 重なり: 同じ日の予定の行が2つ → 会話の時刻に合う行を残す
{ const p = planViewingSync({ conv: { ymd: "2026-11-08", time: "16:30", source: "customer_accepted" }, rows: [row("a", "2026-11-08", "17:00:00", "2026-11-08T05:00:00Z"), row("b", "2026-11-08", "16:30:00", "2026-11-08T04:00:00Z")], postApply: false, todayYmd: today });
  assert.deepEqual(p, [{ kind: "dedupe", ymd: "2026-11-08", keep: "b", drop: ["a"] }]); }
// 会話の内覧が無い時は重なりだけ（新しい行を残す）
assert.deepEqual(planViewingSync({ conv: null, rows: [row("a", "2026-11-10", null, "2026-11-01T00:00:00Z"), row("b", "2026-11-10", null, "2026-11-02T00:00:00Z")], postApply: false, todayYmd: today }),
  [{ kind: "dedupe", ymd: "2026-11-10", keep: "b", drop: ["a"] }]);
// 済み（done）の行は重なりに数えない
assert.deepEqual(planViewingSync({ conv: null, rows: [row("a", "2026-11-10", null, "1", "done"), row("b", "2026-11-10", null, "2")], postApply: false, todayYmd: today }), []);
// viewing_history 由来・過去の日・申込以降は書かない
assert.deepEqual(planViewingSync({ conv: { ymd: "2026-11-26", time: "13:00", source: "viewing_history" }, rows: [], postApply: false, todayYmd: today }), []);
assert.deepEqual(planViewingSync({ conv: { ymd: "2026-11-01", time: "13:00", source: "meeting_place" }, rows: [], postApply: false, todayYmd: today }), []);
assert.deepEqual(planViewingSync({ conv: { ymd: "2026-11-26", time: "13:00", source: "meeting_place" }, rows: [row("a", "2026-11-26", null, "1"), row("b", "2026-11-26", null, "2")], postApply: true, todayYmd: today }), []);
// 数え
const c = countViewingSync([[{ kind: "insert", ymd: "x", time: null, source: "meeting_place" }], [], [{ kind: "dedupe", ymd: "y", keep: "a", drop: ["b", "c"] }, { kind: "update_time", id: "a", ymd: "y", from: "17:00", to: "16:30", source: "customer_accepted" }]]);
assert.deepEqual(c, { conversations: 2, insert: 1, update_time: 1, dedupe_rows: 2, bySource: { meeting_place: 1, customer_accepted: 1 } });
// 挨拶のボタン: 同じ日の予定の行があれば直す（重ならない）
assert.deepEqual(greetingWritePlan({ rows: [row("a", "2026-11-08", "17:00:00", "1")], ymd: "2026-11-08", time: "16:30" }), { kind: "update", id: "a" });
assert.deepEqual(greetingWritePlan({ rows: [row("a", "2026-11-07", "17:00:00", "1")], ymd: "2026-11-08", time: "16:30" }), { kind: "insert" });
console.log("viewing-sync: PASS");
