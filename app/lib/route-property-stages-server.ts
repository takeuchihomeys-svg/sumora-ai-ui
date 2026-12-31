// app/lib/route-property-stages-server.ts — 物件ごとの段の1行（PROPERTY_STAGE_LINE）の名前に使う、見積の記録と見積の AIX のつながりを読む（on の時だけ）
//
// 2026-12-28 作業員W1（台帳 #1971・統括役 12/28 8時台の答え①「見積の記録に物件の id がある物だけ、その記録の物件名を使う。名前の照らし合わせ（あいまいな一致）はしない。
//   それ以外は今の『（送った一覧に無い物件）』のまま。新しいスイッチは要らない」）:
//   brain-core の AIX の行（aixLogs）は id を読まず、見積の記録の2つの読み（ref-resolve・【送った御見積書】）は aix_usage_log_id を読まない＝つながりが手元に無い。
//   そこで PROPERTY_STAGE_LINE が on の時だけ、この会話の見積の記録（aix_usage_log_id・item_index・物件名）と、つながる見積の AIX（estimate_sheet）の作られた時刻を読む。
//   off の時は読まない（空を返す＝地図の文は1字も変わらない）。読めない・遅い（既定 1.5秒）時も空（名前が付かないだけ・判断は変えない）。
//   brain-core は今の呼び出し（applyRouteBrainTextIfEnabled の引数）に値を入れるだけ（文も分かれ道も足さない）。
import { stagedOnGlobal } from "./staged-global";
import type { LiveEstimateLink } from "./route-property-stages";

type Env = Record<string, string | undefined>;
type Res<T> = { data: T[] | null; error: { message: string } | null };
type Chain<T> = PromiseLike<Res<T>> & {
  select(cols: string): Chain<T>;
  eq(col: string, v: unknown): Chain<T>;
  not(col: string, op: string, v: unknown): Chain<T>;
  in(col: string, v: readonly unknown[]): Chain<T>;
  order(col: string, o: { ascending: boolean }): Chain<T>;
  limit(n: number): Chain<T>;
};
/** 読む口（本番は supabase-server・試験は作り物） */
export type StageEstimateClient = { from<T = Record<string, unknown>>(table: string): Chain<T> };

/** 読む見積の記録の数（brain-core の見積の記録の読みと同じ 50） */
export const STAGE_ESTIMATE_LINKS_LIMIT = 50;
/** 待つ時間（ミリ秒） */
export const STAGE_ESTIMATE_LINKS_TIMEOUT_MS = 1500;

type ErRow = { aix_usage_log_id: string | null; item_index: number | null; property_name: string | null };
type AxRow = { id: string | null; created_at: string | null };

/** 見積の記録の行と、つながる見積の AIX の作られた時刻を組む（純関数・つながる AIX が無い記録は使わない） */
export function stageEstimateLinksFromRows(ers: ReadonlyArray<ErRow>, axs: ReadonlyArray<AxRow>): LiveEstimateLink[] {
  const at = new Map<string, string | null>();
  for (const a of axs) if (a.id) at.set(String(a.id), a.created_at ?? null);
  const out: LiveEstimateLink[] = [];
  for (const r of ers) {
    const id = r.aix_usage_log_id ? String(r.aix_usage_log_id) : "";
    const nm = String(r.property_name ?? "").trim();
    if (!id || !nm || !at.has(id)) continue;
    out.push({ aix_at: at.get(id) ?? null, item_index: typeof r.item_index === "number" ? r.item_index : Number(r.item_index), property_name: nm });
  }
  return out;
}

/** PROPERTY_STAGE_LINE が on の時だけ、この会話の見積の記録のつながりを読む（off・会話なし・失敗・時間切れは空） */
export async function stageEstimateLinksOf(conversationId: string | null | undefined, deps: { client?: StageEstimateClient; env?: Env; timeoutMs?: number } = {}): Promise<LiveEstimateLink[]> {
  if (!conversationId || !stagedOnGlobal("PROPERTY_STAGE_LINE", deps.env)) return [];
  const read = async (): Promise<LiveEstimateLink[]> => {
    const sb = deps.client ?? ((await import("./supabase-server")).supabase as unknown as StageEstimateClient);
    const er = await sb.from<ErRow>("estimate_records").select("aix_usage_log_id, item_index, property_name")
      .eq("conversation_id", conversationId).not("aix_usage_log_id", "is", null)
      .order("created_at", { ascending: false }).limit(STAGE_ESTIMATE_LINKS_LIMIT);
    if (er.error || !er.data?.length) return [];
    const ids = [...new Set(er.data.map((r) => String(r.aix_usage_log_id ?? "")).filter(Boolean))];
    if (!ids.length) return [];
    const ax = await sb.from<AxRow>("aix_usage_logs").select("id, created_at")
      .eq("conversation_id", conversationId).eq("aix_type", "estimate_sheet").in("id", ids);
    if (ax.error) return [];
    return stageEstimateLinksFromRows(er.data, ax.data ?? []);
  };
  const timer: { h: ReturnType<typeof setTimeout> | null } = { h: null };
  try {
    return await Promise.race([
      read(),
      new Promise<LiveEstimateLink[]>((res) => { timer.h = setTimeout(() => res([]), deps.timeoutMs ?? STAGE_ESTIMATE_LINKS_TIMEOUT_MS); }),
    ]);
  } catch (e) {
    console.warn(JSON.stringify({ tag: "route-property-stages:estimate-links-failed", error: String(e).slice(0, 160) }));
    return [];
  } finally {
    if (timer.h) clearTimeout(timer.h);
  }
}
