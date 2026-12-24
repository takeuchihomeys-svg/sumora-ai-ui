// app/lib/knowledge-usage.ts — ナレッジの使用回数（used_count・last_used_at）の数え方（既定 off＝今まで通り ai_reply_knowledge を直に +1）
//
// 2026-11-20 作業員H（統括役の頼み・DB の再起動から1時間半で ai_reply_knowledge が 654回更新・11:47〜11:51 の checkpoint 58秒・150秒）:
//   ai_reply_knowledge の行は embedding（TOAST）と embedding_h（行の中・halfvec 3KB）を持つ大きな行で、索引が9本（HNSW を含む）ある。
//   生成のたびに increment_knowledge_used_count が使ったナレッジの行（数件〜数十件）の used_count・last_used_at を +1 する
//   （generate-reply・aix/action×2・aix-template-generate・analyze-diffs）。PostgreSQL の更新は行を丸ごと新しく書き、
//   同じページに空きが無いと（fillfactor 100）全部の索引（HNSW も）に新しい行を足す＝WAL と checkpoint が重くなる。
//   KNOWLEDGE_USAGE_TABLE=on の時: 数えは小さな表 knowledge_usage（knowledge_id・used_delta・last_used_at）に足し、
//   毎晩の update-knowledge の cron の最初に fold_knowledge_usage() で ai_reply_knowledge に1回だけ書き戻す（読む側は今のまま used_count を読む）。
//   ⚠ update-knowledge の cron は used_count=0 の行を消す → 書き戻しはその前（cron の最初）。書き戻しは on・off に関係なく毎晩回す（off にした後の残りも戻す）
//   新しい表・関数が無い（migrate の前）・失敗した時は今まで通りの RPC に戻す（数えを落とさない）。11/20 既定 on・止める: KNOWLEDGE_USAGE_TABLE=off
type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string; code?: string } | null }>;

export function knowledgeUsageTableOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-11-20 既定 on（統括役の決め: 文と判断に触れない数えの移し替え・本番の BEGIN…ROLLBACK で確かめ済み）。止める KNOWLEDGE_USAGE_TABLE=off
  return (env.KNOWLEDGE_USAGE_TABLE ?? "").trim().toLowerCase() !== "off";
}

/** 使ったナレッジの id を数える（重複は1つ・空は何もしない）。返り値はどちらで数えたか */
export async function recordKnowledgeUsage(rpc: Rpc, ids: ReadonlyArray<string | null | undefined>, env?: Record<string, string | undefined>): Promise<"table" | "legacy" | "none" | "failed"> {
  const uniq = [...new Set(ids.filter((x): x is string => typeof x === "string" && x.trim().length > 0))];
  if (!uniq.length) return "none";
  if (knowledgeUsageTableOn(env)) {
    try {
      const r = await rpc("increment_knowledge_usage", { p_ids: uniq });
      if (!r.error) return "table";
      console.warn("[knowledge-usage] knowledge_usage に書けない → 今まで通り:", r.error.message);
    } catch (e) {
      console.warn("[knowledge-usage] knowledge_usage に書けない → 今まで通り:", e instanceof Error ? e.message : e);
    }
  }
  try {
    const r = await rpc("increment_knowledge_used_count", { p_ids: uniq });
    return r.error ? "failed" : "legacy";
  } catch {
    return "failed";
  }
}

const FN_MISSING_RE = /does not exist|Could not find the function|schema cache/i;

export type FoldOpts = { limit?: number; maxRounds?: number; budgetMs?: number; nowMs?: () => number };

/**
 * 書き戻しの割り振り（2026-12-24 統括役・本番 DB を読んで決めた数）
 *   - 1回の呼び出しの上限: PostgREST の接続の役（authenticator）の statement_timeout=8s（pg_roles・service_role は設定なし＝8秒が効く）
 *   - 1行の重さ: 9〜50ms（12/21 02:30 は 682行を6秒未満・12/24 22時の ROLLBACK の測りは 100行で 5.04秒）→ 50行なら1回 2.5秒以内
 *   - 毎晩の仕事（/api/cron/update-knowledge）は maxDuration 60秒で、ほかの仕事だけで 50秒前後かかり、60秒で切れる晩もある（12/18・12/19・12/23）
 *     → そこでの書き戻しは 5秒まで（最悪でも今までの 8秒で落ちていた1回と同じくらい）。残りは書き戻しだけの回（/api/cron/fold-knowledge-usage・
 *       02:15）が 45秒まで回す（最悪 18回×50行＝900行・1日に増えるのは約280行）
 *   - 12/17〜12/24 の8晩で書き戻しが通ったのは 12/21（682行）と 12/22（283行）の2晩だけ（cron_run_logs）
 */
export const FOLD_PLAN = {
  /** 毎晩の仕事の中（使っていない行の片付けの前の安全網） */
  inNightly: { limit: 50, maxRounds: 4, budgetMs: 5_000 },
  /** 書き戻しだけの回（maxDuration 60秒の中） */
  own: { limit: 50, maxRounds: 80, budgetMs: 45_000 },
} as const;

/**
 * 毎晩の書き戻し（knowledge_usage → ai_reply_knowledge・1行1回）。関数が無ければ 0（migrate の前）
 *
 * 2026-12-24 統括役（竹内さんの決め KB b072a32c・owner_questions 5780f8a0「はい」）: 8晩のうち6晩、02:30 に statement timeout で落ちていた。
 *   ai_reply_knowledge の更新は HOT が 9%（47,389 中 4,126）で、毎回 HNSW を含む10本の索引に書く（100行で約5秒・12/24 22時に ROLLBACK で測った）。
 *   落ちるたびに knowledge_usage が積もり（12/22 から 705行）、次の回はもっと重い＝落ち続ける輪だった。
 *   DB の関数に「1回に回す件数」（p_limit）と FOR UPDATE SKIP LOCKED を足し（DDL は 12/24 22:50 に入れた）、ここで区切って繰り返す。
 *   1回で畳んだ数が p_limit より小さければ残り無し。回数（maxRounds）か時間（budgetMs）を超えたら、残りは次の回へ。
 *   既定は FOLD_PLAN.inNightly（呼ぶ側が何も渡さなくても 8秒の上限と毎晩の仕事の 60秒を超えない）。
 *   引数つきの関数が無い DB（DDL の前）では、引数なしの呼び出しに1回だけ戻す（今まで通り）。
 */
export async function foldKnowledgeUsage(
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  opts: FoldOpts = {},
): Promise<{ folded: number; error: string | null; rounds: number }> {
  const limit = Math.max(1, Math.floor(opts.limit ?? FOLD_PLAN.inNightly.limit));
  const maxRounds = Math.max(1, Math.floor(opts.maxRounds ?? FOLD_PLAN.inNightly.maxRounds));
  const budgetMs = opts.budgetMs ?? FOLD_PLAN.inNightly.budgetMs;
  const now = opts.nowMs ?? (() => Date.now());
  const t0 = now();
  let folded = 0, rounds = 0;
  try {
    while (rounds < maxRounds) {
      rounds++;
      const r = await rpc("fold_knowledge_usage", { p_limit: limit });
      if (r.error) {
        if (!FN_MISSING_RE.test(r.error.message)) return { folded, error: r.error.message, rounds };
        if (rounds > 1) return { folded, error: r.error.message, rounds };
        // 引数つきの関数がまだ無い（DDL の前）→ 今まで通りの引数なしを1回だけ
        const old = await rpc("fold_knowledge_usage");
        if (old.error) return { folded: 0, error: FN_MISSING_RE.test(old.error.message) ? null : old.error.message, rounds };
        return { folded: Number(old.data) || 0, error: null, rounds };
      }
      const n = Number(r.data) || 0;
      folded += n;
      if (n < limit) break;
      if (now() - t0 >= budgetMs) break;
    }
    return { folded, error: null, rounds };
  } catch (e) {
    return { folded, error: e instanceof Error ? e.message : String(e), rounds };
  }
}
