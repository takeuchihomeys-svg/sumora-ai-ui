// app/lib/promise-read-mark-server.ts — 約束の読みの印の器（#152・作業員A・2026-11-30・サーバーだけ）
//   2026-12-01: 書き手の印の一般の器（writer-mark-server）に寄せた。ここは前の名前で読む口だけ
import { withWriterMarks, writerMarksNow } from "./writer-mark-server";
import type { PromiseReadSite } from "./promise-read-mark";

export type PromiseReadMarks = Partial<Record<PromiseReadSite, number>>;
export function withPromiseReadMarks<T>(fn: () => T): T { return withWriterMarks(fn); }
/** 今の器の約束の読みの数（器が無い・0件なら null） */
export function promiseReadMarksNow(): { total: number; sites: PromiseReadMarks } | null {
  const m = writerMarksNow();
  const total = m?.promise_read_unified ?? 0;
  if (!m || !total) return null;
  const sites: PromiseReadMarks = {};
  for (const [k, v] of Object.entries(m)) if (k.startsWith("promise_read:")) sites[k.slice(13) as PromiseReadSite] = v;
  return { total, sites };
}
