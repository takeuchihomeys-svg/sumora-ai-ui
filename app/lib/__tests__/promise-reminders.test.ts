// 2026-11-30 作業員L（#664 ⑤ 約束の知らせ2つ・既定 off）
// 実行: npx tsx app/lib/__tests__/promise-reminders.test.ts
import assert from "node:assert/strict";
import { dueSoonPromisesOf, weekendPromisesOf, dueSoonLine, weekendLine, promiseDueSoonMode, promiseWeekendMode, type OpenPromise } from "../promise-reminders";

// JST の時刻 → ISO
const J = (y: number, mo: number, d: number, h = 0) => new Date(Date.UTC(y, mo - 1, d, h) - 9 * 3_600_000).toISOString();
assert.equal(promiseDueSoonMode({}), "off"); assert.equal(promiseWeekendMode({}), "off");
assert.equal(promiseDueSoonMode({ PROMISE_DUE_SOON_TODO: "shadow" }), "shadow");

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
console.log("promise-reminders ok 4");
