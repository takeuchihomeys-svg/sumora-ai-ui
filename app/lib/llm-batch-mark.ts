// app/lib/llm-batch-mark.ts — Claude の呼び出しが「直」か「バッチ（Message Batches・半額）」かの印（書く側と読む側を1か所に・純関数・import なし）
//
// 2026-12-26 作業員W1（台帳 #1790・柱3・統括役「記録の係が x-claude-batch を request_id に "batch:<id>" で入れる。試験の費用の関所と報告では
//   バッチを半額で数え、秒の見張りでは直とバッチを混ぜない。DDL なし」）:
//   前は llm-claude-batch が答えに x-claude-batch の頭を付けても記録の係（llm-usage-recorder）が読まず、バッチの行は request_id が空なだけだった
//   （30日の試験の Claude 237行: 空なのは夜の9行だけで中央値 80.0秒／直の Sonnet 5.5 は 215行で 12.0秒＝分けられたのは偶然）。費用は普通の単価で数え（実際は半額）、
//   秒はバッチの待ちが直に混ざって「Claude が遅い」と読み違えた（12/26 未明）。
// 形（分かれ道・試験の Claude の1回はどれか1つ）:
//   direct（直）… request-id そのまま（今まで通り・本番は全部これ）
//   batch（バッチ）… "batch:<バッチの id>"。費用は半額（llm-price の claudeUsageUsd）・秒はバッチの待ちを含む（直と混ぜない）
//   batch_fallback（バッチに出して直に戻った）… "batchfb:<request-id>"。費用は普通の単価・秒はバッチの待ちを含む（直とも混ぜない）
//   unmarked（印なし）… request_id が空（この直しの前のバッチの行・通信の失敗の行）。直とは数えない
// 入れ物: llm_usage_logs.request_id（text・索引なし）＝列は足さない（DDL なし）。
// ※ 2026-12-27（#600・統括役 12/27 5時台）: request_id はもう Claude だけではない（試験の判定の DeepSeek の行に "ds:<答えの id>"）。読む時は先に model で絞る（ここの関数は Claude の行に使う）

/** llm-claude-batch がバッチの答えに付ける頭（値＝バッチの id） */
export const CLAUDE_BATCH_HEADER = "x-claude-batch";
/** llm-claude-batch がバッチに出せず直に呼んだ答えに付ける頭（バッチの待ちの後の直の答え） */
export const CLAUDE_BATCH_FALLBACK_HEADER = "x-claude-batch-fallback";
export const BATCH_REQUEST_ID_PREFIX = "batch:";
export const BATCH_FALLBACK_REQUEST_ID_PREFIX = "batchfb:";
/** Message Batches の単価（普通の単価に掛ける・入力・出力・キャッシュとも半額） */
export const CLAUDE_BATCH_PRICE_FACTOR = 0.5;

export type LlmCallRoute = "direct" | "batch" | "batch_fallback" | "unmarked";
export const LLM_CALL_ROUTES: readonly LlmCallRoute[] = ["direct", "batch", "batch_fallback", "unmarked"];

type HeaderGetter = { get(name: string): string | null };

/** 答えの頭 → llm_usage_logs.request_id（バッチの頭を先に見る・無ければ request-id のまま） */
export function usageRequestIdOf(h: HeaderGetter): string | null {
  const batch = (h.get(CLAUDE_BATCH_HEADER) ?? "").trim();
  if (batch) return `${BATCH_REQUEST_ID_PREFIX}${batch}`;
  const rid = (h.get("request-id") ?? "").trim() || null;
  if ((h.get(CLAUDE_BATCH_FALLBACK_HEADER) ?? "").trim()) return `${BATCH_FALLBACK_REQUEST_ID_PREFIX}${rid ?? "-"}`;
  return rid;
}

/** request_id → どの道の呼び出しか */
export function llmCallRouteOf(requestId: string | null | undefined): LlmCallRoute {
  const s = String(requestId ?? "").trim();
  if (!s) return "unmarked";
  if (s.startsWith(BATCH_REQUEST_ID_PREFIX)) return "batch";
  if (s.startsWith(BATCH_FALLBACK_REQUEST_ID_PREFIX)) return "batch_fallback";
  return "direct";
}

/** バッチ（半額）の行か。直に戻った行（batchfb:）は普通の単価なので false */
export const isBatchRequestId = (requestId: string | null | undefined): boolean => llmCallRouteOf(requestId) === "batch";

export type LlmSecStat = { n: number; p50: number | null; p90: number | null };
export type LlmSecondsByRoute = Record<LlmCallRoute, LlmSecStat>;

/** percentile_cont と同じ（並べて線で補う）。秒は小数1桁 */
function pct(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const pos = (xs.length - 1) * p, lo = Math.floor(pos), hi = Math.ceil(pos);
  const v = xs[lo] + (xs[hi] - xs[lo]) * (pos - lo);
  return Math.round(v / 100) / 10;
}

/** 呼び出しの秒を道ごとに数える（道ごとに別の数・1つに混ぜた数は作らない）。duration_ms が数でない行は数えない */
export function llmSecondsByRoute(rows: ReadonlyArray<{ request_id?: string | null; duration_ms?: number | string | null }>): LlmSecondsByRoute {
  const by: Record<LlmCallRoute, number[]> = { direct: [], batch: [], batch_fallback: [], unmarked: [] };
  for (const r of rows) {
    const ms = r.duration_ms == null || r.duration_ms === "" ? NaN : Number(r.duration_ms);
    if (!Number.isFinite(ms) || ms < 0) continue;
    by[llmCallRouteOf(r.request_id)].push(ms);
  }
  const out = {} as LlmSecondsByRoute;
  for (const k of LLM_CALL_ROUTES) { const xs = by[k].sort((a, b) => a - b); out[k] = { n: xs.length, p50: pct(xs, 0.5), p90: pct(xs, 0.9) }; }
  return out;
}

const ROUTE_LABEL: Record<LlmCallRoute, string> = { direct: "直", batch: "バッチ（待ちを含む）", batch_fallback: "バッチから直に戻った（待ちを含む）", unmarked: "印なし" };

/** 報告の1行（数のある道だけ・道ごとに別の数）。どの道も0なら null */
export function llmSecondsLine(s: LlmSecondsByRoute, label = "Claude の秒"): string | null {
  const parts = LLM_CALL_ROUTES.filter((k) => s[k].n > 0).map((k) => `${ROUTE_LABEL[k]} ${s[k].n}回 中央値 ${s[k].p50}秒・p90 ${s[k].p90}秒`);
  return parts.length ? `${label}（直とバッチを混ぜない）: ${parts.join("／")}` : null;
}
