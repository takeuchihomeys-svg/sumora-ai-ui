// 2026-11-30 作業員L（#664 ④統括の物差し）
// 実行: npx tsx scripts/lib/__tests__/promise-overdue-reach.test.ts
import assert from "node:assert/strict";
import { overdueReachOf, type ReachPromise, type ReachLog } from "../promise-overdue-reach";

const T = (d: number, h = 0) => new Date(Date.UTC(2026, 10, d, h)).toISOString();
const ps: ReachPromise[] = [
  { conv: "aaaaaaaa-1", at: T(1), kind: "check", state: "late", dueAt: T(4), fulfilledAt: T(6) },     // 窓 4〜6・番 5（odp あり）＝渡った
  { conv: "bbbbbbbb-1", at: T(1), kind: "pickup", state: "overdue", dueAt: T(4), fulfilledAt: null }, // 窓 4〜今・番 8（odp なし）＝渡っていない
  { conv: "cccccccc-1", at: T(1), kind: "estimate", state: "overdue", dueAt: T(4), fulfilledAt: null },// 窓に番なし
  { conv: "dddddddd-1", at: T(1), kind: "check", state: "in_time", dueAt: T(4), fulfilledAt: T(2) },   // 期限内＝数えない
  { conv: "eeeeeeee-1", at: T(1), kind: "pickup", state: "overdue", dueAt: null, fulfilledAt: null },  // 期限の時刻なし＝数えない
];
const logs: ReachLog[] = [
  { conv: "aaaaaaaa", at: T(3), odp: "1|check|0" }, // 期限より前＝窓の外
  { conv: "aaaaaaaa", at: T(5), odp: "1|check|1" },
  { conv: "bbbbbbbb", at: T(8), odp: null },
  { conv: "bbbbbbbb", at: T(2), odp: "1|pickup|0" }, // 窓の外
  { conv: "cccccccc", at: T(3), odp: null },
];
const r = overdueReachOf(ps, logs, Date.parse(T(10)));
assert.deepEqual({ windows: r.windows, withTurn: r.withTurn, reached: r.reached }, { windows: 3, withTurn: 2, reached: 1 });
assert.deepEqual(r.missed, [{ conv: "bbbbbbbb", kind: "pickup", dueAt: T(4).slice(0, 16) }]);
// 形の違う odp は渡ったに数えない
assert.equal(overdueReachOf([ps[0]], [{ conv: "aaaaaaaa", at: T(5), odp: "壊れた" }], Date.parse(T(10))).reached, 0);
console.log("promise-overdue-reach ok 3");
