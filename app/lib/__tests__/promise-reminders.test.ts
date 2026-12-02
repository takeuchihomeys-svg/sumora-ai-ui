// 2026-11-30 作業員L（#664 ⑤ 約束の知らせ2つ・既定 off）
// 実行: npx tsx app/lib/__tests__/promise-reminders.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dueSoonPromisesOf, weekendPromisesOf, dueSoonLine, weekendLine, promiseDueSoonOn, promiseWeekendOn, openPromisesOfCalendar, reminderSectionLines, type OpenPromise } from "../promise-reminders";

// JST の時刻 → ISO
const J = (y: number, mo: number, d: number, h = 0) => new Date(Date.UTC(y, mo - 1, d, h) - 9 * 3_600_000).toISOString();
assert.equal(promiseDueSoonOn({}), false); assert.equal(promiseWeekendOn({}), false);

const ps: OpenPromise[] = [
  { conv: "a", at: J(2026, 11, 27, 10), kind: "pickup", dueAt: J(2026, 11, 30, 10), fulfilledAt: null },        // 期限 30日10時・まだ
  { conv: "b", at: J(2026, 11, 27, 10), kind: "check", dueAt: J(2026, 11, 30, 8), fulfilledAt: J(2026, 11, 28) }, // 果たした
  { conv: "c", at: J(2026, 11, 28, 15), kind: "pickup", dueAt: J(2026, 12, 1, 15), fulfilledAt: null },          // 期限が24時間より先
  { conv: "d", at: J(2026, 11, 29, 11), kind: "estimate", dueAt: null, fulfilledAt: null },                       // 日曜の約束・期限なし
  { conv: "e", at: J(2026, 11, 28, 19), kind: "pickup", dueAt: J(2026, 12, 1, 19), fulfilledAt: J(2026, 11, 30, 8) }, // 土曜の約束・月曜 8時に果たした
];
// ① 11/30（月）9時: 期限がこれから24時間の内＝a だけ（b は果たした・c は先）
const now = Date.parse(J(2026, 11, 30, 9));
assert.deepEqual(dueSoonPromisesOf(ps, now).map((p) => p.conv), ["a"]);
// ② 月曜 9時: 土日の約束でまだ＝c（土 15時）・d（日 11時）。e は 8時に果たした
assert.deepEqual(weekendPromisesOf(ps, now).map((p) => p.conv), ["c", "d"]);
// 月曜でなければ出さない
assert.deepEqual(weekendPromisesOf(ps, Date.parse(J(2026, 12, 1, 9))), []);
// 行（事実だけ）
assert.equal(dueSoonLine(ps[0]), "⏰ 11/30 10:00 が期限のピックアップ（11/27にお約束・まだ）");
assert.equal(weekendLine(ps[3]), "📅 週末（11/29）にした見積のお約束・まだ");
// カレンダーの約束の行から（果たした・済みは外す）
const cal = openPromisesOfCalendar([
  { conversation_id: "x", customer_name: "A", event_type: "property_send", start_at: J(2026, 11, 30, 18), created_at: J(2026, 11, 29, 12), is_done: false, doneAt: null },
  { conversation_id: "y", customer_name: "B", event_type: "estimate_sheet", start_at: J(2026, 11, 30, 18), created_at: J(2026, 11, 28, 12), is_done: true },
  { conversation_id: null, customer_name: "C", event_type: "property_send", start_at: J(2026, 11, 30, 18), created_at: J(2026, 11, 28, 12), is_done: false },
]);
assert.deepEqual(cal.map((p) => [p.conv, p.kind]), [["x", "pickup"]]);
const lines = reminderSectionLines(dueSoonPromisesOf(cal, now), weekendPromisesOf(cal, now));
assert.deepEqual(lines, ["", "【期限が近い約束（これから24時間・1件）】", "・Aさん ⏰ 11/30 18:00 が期限のピックアップ（11/29にお約束・まだ）", "", "【週末にした約束（まだ・1件）】", "・Aさん 📅 週末（11/29）にしたピックアップのお約束・まだ"]);
assert.deepEqual(reminderSectionLines([], []), []);
// 一覧の配線: 段はスイッチが on の時だけ・数は off の間も記録
const srv = readFileSync(join(__dirname, "../staff-todo-list-server.ts"), "utf8");
assert.ok(srv.includes("reminderSectionLines(onD ? ds : [], onW ? wk : [])"));
assert.ok(srv.includes('tag: "staff-todo:promise-reminders"'));
console.log("promise-reminders ok 6");
