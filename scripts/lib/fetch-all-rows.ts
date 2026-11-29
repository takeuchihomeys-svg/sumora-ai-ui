// scripts/lib/fetch-all-rows.ts — 台本の側の薄い包み（中身は本番の app/lib/read-all-rows.ts の readRowsUpTo＝実装は1つ・統括役の決め 11/29）
// 2026-11-29 作業員L: supabase-js の select は .limit(5000) でも1回 1,000行で切れ、エラーにならない（設計知見 P2・汎用・静かに壊れる）。
//   使い方: const rows = await fetchAllRows<Row>((from, to) => sb.from("t").select("a").gte("created_at", since).order("id").range(from, to));
//   READ_ALL_ROWS=off（本番と同じ切替）で1回だけの読みに戻る
import { readRowsUpTo, readAllRowsEnabled } from "../../app/lib/read-all-rows";
export type PageResult<T> = { data: T[] | null; error: { message: string } | null };
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  o: { pageSize?: number; max?: number; label?: string; onCap?: (n: number) => void; enabled?: boolean } = {},
): Promise<T[]> {
  const max = o.max ?? 200_000;
  const r = await readRowsUpTo<T>((a, b) => page(a, b), max, o.enabled ?? readAllRowsEnabled());
  if (r.error) throw new Error(`${o.label ?? "fetchAllRows"}: ${r.error.message}`);
  if (r.truncated) (o.onCap ?? ((n) => console.warn(`[fetchAllRows] ${o.label ?? ""} 上限 ${n}行で止めた（残りがある）`)))(max);
  return r.data;
}
/** 今の書き方（const { data, error } = await …）を変えずに差し替える形: 読めない時は error に入れて返す（投げない） */
export async function fetchAllRowsResult<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>, o: { max?: number; label?: string; enabled?: boolean } = {}): Promise<{ data: T[] | null; error: { message: string } | null }> {
  try { return { data: await fetchAllRows<T>(page, o), error: null }; } catch (e) { return { data: null, error: { message: e instanceof Error ? e.message : String(e) } }; }
}
