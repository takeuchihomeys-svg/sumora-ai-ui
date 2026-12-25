// scripts/lib/provider-scene-reads.ts — 場面ごとの切り替えの表（scripts/build-provider-scene-table.ts）の DB の読み（行の取り方だけ・LLM なし）
// 2026-12-26 作業員W1（統括役の頼み・危ない所の見張り 12/26 03:01 の (b2)・台帳 #356）: PostgREST は1回 1,000行まで（.limit(5000) と書いても切れる・エラーは出ない）。
//   影の行（provider_shadow_logs）は古い順に読むので、1,000 を超えると新しい行から静かに落ちていた（12/26 03時: 14日 909行・16日 1,062行→1,000）。
//   会話100件ずつの読み（brain_decision_logs・line_watch_turns）も、28日で判断の記録が 1,091行（会話 69件＝1つの組）＝1,000で切れ、
//   並びの指定が無いのでどの行が落ちるかも決まらなかった（28日の表で「組めない」91）。
//   直し: app/lib/read-all-rows の readRowsUpTo で 1,000行ずつ・並びを id で決めて最後まで読む（READ_ALL_ROWS=off で1回だけの旧に戻る）。
// テスト: scripts/lib/__tests__/provider-scene-reads.test.ts（作り物の表・DB なし）
import { readRowsUpTo } from "../../app/lib/read-all-rows";

export type SceneRes = { data: unknown[] | null; error: { message: string } | null };
/** 使う問い合わせの形だけ（supabase-js の builder の一部）。呼ぶ側は `sb as unknown as SceneDb` で渡す */
export interface SceneQuery extends PromiseLike<SceneRes> {
  in(col: string, vals: readonly string[]): SceneQuery;
  eq(col: string, v: unknown): SceneQuery;
  gte(col: string, v: string): SceneQuery;
  order(col: string, o: { ascending: boolean }): SceneQuery;
  range(from: number, to: number): SceneQuery;
}
export type SceneDb = { from(table: string): { select(cols: string): SceneQuery } };

const asRows = <T>(q: SceneQuery) => q as unknown as PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** 影の行（ok のもの・古い順）。max までは 1,000行で切れずに読む */
export async function readShadowRows<T>(db: SceneDb, o: { since: string; actions: readonly string[]; cols?: string; max?: number }): Promise<{ rows: T[]; error: string | null; pages: number; truncated: boolean }> {
  const r = await readRowsUpTo<T>((a, b, paged) => {
    const q = db.from("provider_shadow_logs").select(o.cols ?? "conversation_id, action, output, created_at, turn_at")
      .in("action", o.actions).eq("ok", true).gte("created_at", o.since).order("created_at", { ascending: true });
    return asRows<T>((paged ? q.order("id", { ascending: true }) : q).range(a, b));
  }, o.max ?? 5000);
  return { rows: r.data, error: r.error?.message ?? null, pages: r.pages, truncated: r.truncated };
}

/** 会話 chunk 件ずつ（in の長さを抑える）の読み。1つの組が 1,000行を超えても切れない。読めなかった組・max で止めた組は数で返す */
export async function readRowsInConvs<T>(db: SceneDb, o: { table: string; cols: string; timeCol: string; convs: readonly string[]; since: string; chunk?: number; max?: number }): Promise<{ rows: T[]; errors: number; truncated: number }> {
  const out: T[] = [];
  let errors = 0, truncated = 0;
  const chunk = Math.max(1, o.chunk ?? 100);
  for (let k = 0; k < o.convs.length; k += chunk) {
    const part = o.convs.slice(k, k + chunk);
    const r = await readRowsUpTo<T>((a, b, paged) => {
      const q = db.from(o.table).select(o.cols).in("conversation_id", part).gte(o.timeCol, o.since);
      return asRows<T>((paged ? q.order("id", { ascending: true }) : q).range(a, b));
    }, o.max ?? 10000);
    out.push(...r.data);
    if (r.error) errors++;
    if (r.truncated) truncated++;
  }
  return { rows: out, errors, truncated };
}
