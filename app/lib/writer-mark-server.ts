// app/lib/writer-mark-server.ts — 書き手の側の印を1回の生成ごとに数える器（作業員A・2026-12-01・サーバーだけ）
//   withWriterMarks の中で動いた noteWriterMark だけを数える。器が既にあれば同じ器を使う（試験が入口を包んだ時は試験の側の器で数える＝入れ子にしない）。
//   enterWriterMarks は今の流れの先に新しい器を置く（試験の1問ごとのはじめに呼ぶ）。数は記録だけで、文の中身は変えない
import { AsyncLocalStorage } from "node:async_hooks";
import { setWriterMarkHook } from "./writer-mark";

export type WriterMarks = Record<string, number>;
const als = new AsyncLocalStorage<WriterMarks>();
setWriterMarkHook((key, n) => { const st = als.getStore(); if (st) st[key] = (st[key] ?? 0) + n; });

export function withWriterMarks<T>(fn: () => T): T {
  return als.getStore() ? fn() : als.run({}, fn);
}
/** 今の流れの先に新しい器を置く（1問ごとに入れ替える時） */
export function enterWriterMarks(): void { als.enterWith({}); }
/** 今の器の印（器が無い・0件なら null） */
export function writerMarksNow(): WriterMarks | null {
  const st = als.getStore();
  return st && Object.keys(st).length ? { ...st } : null;
}
