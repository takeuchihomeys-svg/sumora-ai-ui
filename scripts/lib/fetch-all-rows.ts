// scripts/lib/fetch-all-rows.ts — Supabase の読みを 1,000行ずつ全部読む共通の関数（統括役の頼み 11/29・作業員L）
// 2026-11-29: supabase-js の select は .limit(5000) と書いてもサーバーの上限で1回 1,000行までしか返らず、エラーにならずに黙って切れる
//   （設計知見「Supabase の読みは1回 1,000行まで」・P2・汎用・静かに壊れる）。1,000行を超えうる読みはこれを通す。
//   使い方: const rows = await fetchAllRows<Row>((from, to) => sb.from("t").select("a, b").gte("created_at", since).order("id").range(from, to));
//   ・並びは一意の列（id など）で決める（同じ値の並びが頁ごとに揺れると行が重なる・抜ける）
//   ・短い頁（1,000行より少ない）で終わる。max（既定 200,000行）で止め、止めたことを知らせる
export type PageResult<T> = { data: T[] | null; error: { message: string } | null };
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  o: { pageSize?: number; max?: number; label?: string; onCap?: (n: number) => void } = {},
): Promise<T[]> {
  const size = o.pageSize ?? 1000, max = o.max ?? 200_000;
  const out: T[] = [];
  for (let from = 0; from < max; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw new Error(`${o.label ?? "fetchAllRows"}: ${error.message}`);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < size) return out;
  }
  (o.onCap ?? ((n) => console.warn(`[fetchAllRows] ${o.label ?? ""} 上限 ${n}行で止めた（残りがある）`)))(max);
  return out;
}
/** 今の書き方（const { data, error } = await …）を変えずに差し替える形: 読めない時は error に入れて返す（投げない） */
export async function fetchAllRowsResult<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>, o: { pageSize?: number; max?: number; label?: string } = {}): Promise<{ data: T[] | null; error: { message: string } | null }> {
  try { return { data: await fetchAllRows<T>(page, o), error: null }; } catch (e) { return { data: null, error: { message: e instanceof Error ? e.message : String(e) } }; }
}
