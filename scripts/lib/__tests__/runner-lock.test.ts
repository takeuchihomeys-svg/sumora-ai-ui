// scripts/lib/__tests__/runner-lock.test.ts — 係の鍵の生き死に（12/07 夜〜12/08 11:27 の16時間止まりの再発防止）
import assert from "node:assert/strict";
import { holderState, mayTakeLock, alertsToSend, lockNameOf, cwdBusyName, stateWhy, selfStartedAtIso } from "../runner-lock";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const NOW = Date.parse("2026-12-08T05:00:00Z");
const base = { nowMs: NOW, staleMs: 5 * 60_000 };

t("鍵が無い", () => assert.equal(holderState(null, { ...base, isAlive: () => true, startOf: () => null }), "none"));
t("pid がいない", () => assert.equal(holderState({ pid: 1, at: "2026-12-08T04:00:00Z" }, { ...base, isAlive: () => false, startOf: () => null }), "dead"));
t("実物: pid が使い回された（古い形の鍵・起動が鍵より後）", () => {
  // 12/07 夜の鍵（at）のまま、同じ pid の別のプロセスが 12/08 朝に起きていた
  const st = holderState({ pid: 22536, at: "2026-12-07T13:00:00Z" }, { ...base, isAlive: () => true, startOf: () => Date.parse("2026-12-08T01:10:00Z") });
  assert.equal(st, "reused"); assert.equal(mayTakeLock(st), true);
});
t("新しい形: 起動時刻が合わない＝使い回し", () => {
  assert.equal(holderState({ pid: 5, at: "2026-12-08T04:59:00Z", startedAt: "2026-12-08T04:00:00Z", beatAt: "2026-12-08T04:59:30Z" }, { ...base, isAlive: () => true, startOf: () => Date.parse("2026-12-08T04:30:00Z") }), "reused");
});
t("動いている（起動時刻が合い鼓動が新しい）", () => {
  const st = holderState({ pid: 5, at: "2026-12-08T04:00:01Z", startedAt: "2026-12-08T04:00:00Z", beatAt: "2026-12-08T04:58:00Z" }, { ...base, isAlive: () => true, startOf: () => Date.parse("2026-12-08T04:00:02Z") });
  assert.equal(st, "alive"); assert.equal(mayTakeLock(st), false);
});
t("鼓動が5分より古い＝止まり（取らない・知らせる）", () => {
  const st = holderState({ pid: 5, startedAt: "2026-12-08T04:00:00Z", beatAt: "2026-12-08T04:50:00Z" }, { ...base, isAlive: () => true, startOf: () => Date.parse("2026-12-08T04:00:00Z") });
  assert.equal(st, "stale"); assert.equal(mayTakeLock(st), false);
});
t("同期の呼び出しの間（blockingUntil まで）は止まり扱いにしない", () => {
  assert.equal(holderState({ pid: 5, startedAt: "2026-12-08T04:00:00Z", beatAt: "2026-12-08T04:40:00Z", blockingUntil: "2026-12-08T05:06:00Z" }, { ...base, isAlive: () => true, startOf: () => Date.parse("2026-12-08T04:00:00Z") }), "alive");
});
t("起動時刻が見られない時は pid と鼓動で見る", () => {
  assert.equal(holderState({ pid: 5, at: "2026-12-08T04:59:00Z" }, { ...base, isAlive: () => true, startOf: () => null }), "alive");
});
t("知らせは同じ状態・同じ pid で1回だけ・戻ったら控えを消す", () => {
  const a = alertsToSend([{ name: "run.lock", state: "reused", pid: 7 }, { name: "run-remote-1.lock", state: "alive", pid: 8 }], {});
  assert.equal(a.send.length, 1);
  const b = alertsToSend([{ name: "run.lock", state: "reused", pid: 7 }], a.next);
  assert.equal(b.send.length, 0);
  const c = alertsToSend([{ name: "run.lock", state: "alive", pid: 9 }], b.next);
  assert.deepEqual(c.next, {});
  const d = alertsToSend([{ name: "run.lock", state: "stale", pid: 9 }], c.next);
  assert.equal(d.send.length, 1);
});
t("鍵の名前（レーン）", () => {
  assert.equal(lockNameOf(false, "2"), "run.lock");
  assert.equal(lockNameOf(true, undefined), "run-remote-1.lock");
  assert.equal(lockNameOf(true, "2"), "run-remote-2.lock");
  assert.equal(lockNameOf(true, "x"), "run-remote-1.lock");
});
t("作業ツリーの印は大文字小文字と区切りで同じ", () => {
  assert.equal(cwdBusyName("C:\\Users\\a\\wt\\"), cwdBusyName("c:/users/a/wt"));
  assert.notEqual(cwdBusyName("c:/users/a/wt1"), cwdBusyName("c:/users/a/wt2"));
});
t("言い方", () => {
  assert.ok(stateWhy("run.lock", "reused", { pid: 7 }, NOW).includes("使い回"));
  assert.ok(stateWhy("run.lock", "stale", { pid: 7, beatAt: "2026-12-08T04:50:00Z" }, NOW).includes("10分"));
  assert.equal(selfStartedAtIso(NOW, 60), "2026-12-08T04:59:00.000Z");
});
// 2026-12-23 統括役（KB 9e0ef8e5）: 12/16 に止まったレーン2の鍵（pid 19988・鼓動 9123分前）を Windows の EPERM で「生きている」と読み、1週間引き継げなかった
t("実物: 鼓動が24時間より古い鍵は pid が生きていると出ても dead（引き継ぐ）", () => {
  const lock = { pid: 19988, at: "2026-12-01T12:59:05Z", startedAt: "2026-12-01T12:59:02Z", beatAt: "2026-12-01T17:43:32Z" };
  const st = holderState(lock, { ...base, isAlive: () => true, startOf: () => null });
  assert.equal(st, "dead"); assert.equal(mayTakeLock(st), true);
  assert.ok(stateWhy("run-remote-2.lock", st, lock, NOW).includes("時間止まっている"));
});
t("鼓動が23時間前なら今まで通り止まり（取らない）", () => {
  const st = holderState({ pid: 5, startedAt: "2026-12-07T05:00:00Z", beatAt: "2026-12-07T06:00:00Z" }, { ...base, isAlive: () => true, startOf: () => Date.parse("2026-12-07T05:00:00Z") });
  assert.equal(st, "stale"); assert.equal(mayTakeLock(st), false);
});
t("長い待ち（blockingUntil が先）の間は24時間を超えても dead にしない", () => {
  const st = holderState({ pid: 5, startedAt: "2026-12-06T05:00:00Z", beatAt: "2026-12-06T05:00:00Z", blockingUntil: "2026-12-08T06:00:00Z" }, { ...base, isAlive: () => true, startOf: () => Date.parse("2026-12-06T05:00:00Z") });
  assert.equal(st, "alive");
});
console.log(`runner-lock ok ${ok}`);
