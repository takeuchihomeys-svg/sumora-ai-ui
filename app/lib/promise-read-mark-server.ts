// app/lib/promise-read-mark-server.ts — 約束の読みの印を1回の下書きごとに数える器（#152・作業員A・2026-11-30・サーバーだけ）
//   withPromiseReadMarks の中で動いた書き手の読み（promise-read-mark.notePromiseRead）だけを数える。器が既にあれば同じ器を使う
//   （試験が generate-reply を包んだ時は試験の側の器で数える＝入れ子にしない）。数は記録だけで、文の中身は変えない
import { AsyncLocalStorage } from "node:async_hooks";
import { setPromiseReadMarkHook, type PromiseReadSite } from "./promise-read-mark";

export type PromiseReadMarks = Partial<Record<PromiseReadSite, number>>;
const als = new AsyncLocalStorage<PromiseReadMarks>();
setPromiseReadMarkHook((site) => { const st = als.getStore(); if (st) st[site] = (st[site] ?? 0) + 1; });

export function withPromiseReadMarks<T>(fn: () => T): T {
  return als.getStore() ? fn() : als.run({}, fn);
}
/** 今の器の数（器が無い・0件なら null） */
export function promiseReadMarksNow(): { total: number; sites: PromiseReadMarks } | null {
  const st = als.getStore();
  if (!st) return null;
  const total = Object.values(st).reduce((a, b) => a + (b ?? 0), 0);
  return total ? { total, sites: { ...st } } : null;
}
