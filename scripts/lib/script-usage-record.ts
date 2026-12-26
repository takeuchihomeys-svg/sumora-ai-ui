// scripts/lib/script-usage-record.ts — 台本の LLM の費用の記録の決まり（純関数だけ・import なし）
//   ① 直の DeepSeek の答え → 今ある記録の口（app/lib/llm-usage-recorder.recordAltUsage）に渡す1行の形・名札（action）
//   ② 判定の費用は DB と手元（local-llm-spend.jsonl）のどちらか1つに書き、読む所は1対1の対がある手元の行だけ外す
// テスト: scripts/lib/__tests__/script-usage-record.test.ts（見張り: scripts/lib/__tests__/deepseek-direct-record.test.ts）
//
// 2026-12-27 作業員W2（台帳 #600・柱1 の費用の記録の穴・統括役 12/27 3時台「今ある記録の関数を通す・新しい列は足さない・二重に数えないか確かめる」）
// ① 共通の deepseekJson（scripts/lib/aix-eval-common）は直の fetch で cost に足すだけで、llm_usage_logs に1行も残らなかった
//    （12/26 夜の now-button-label 493回 $0.2303 が包みの終わり・test-llm-usage・晩の関所（route が script: の行）のどれにも 0行）。
// ② 試験の判定（brain-exam の DeepSeek 直）は 11/29 から llm_usage_logs にも書かれる（名札 exam_judge／exam_judge_draft・route script:brain-exam-<名前>）。
//    手元の記録（tool brain-exam-judge）にも書き続けたので、両方を足す所は判定を2回数えていた:
//      1日の上限（scripts/lib/exam-brain-io.readDailySpend）・晩の関所と朝の費用（scripts/audit-night-cost.ts の ds＋dsJudge）。
//    12/27 の数え（1対1の突き合わせ・30日）: DB の判定の行 7,945・手元の判定 9,191回 $17.27 のうち対がある 7,894回 $15.22（JST の日の窓）／
//      7,896回 $15.22（関所の晩 8時〜翌8時）。一番多い日 12/09 1,090回 $2.48・関所の晩 12/09 1,374回 $3.07。3日分は 手元 131・DB 131・対 131。
//    統括役 12/27 4時台の4つ:「① DB に書けた時は手元に足さない ② 書けなかった時は手元に足す（数え落ちが無い）
//      ③ 手元の行を外すのは DB に対になる行が実際にある時だけ（時間の近さで外さない） ④ 内訳を1行で」
//    → 書く所: makeDbElseLocal（DB に書けたかを待つ・書けた時だけ手元に足さない）。1回の印（judgeCallId）を DB の request_id と手元の reqId に入れる。
//      読む所: judgePairer（印のある手元の行は同じ request_id の DB の行がある時だけ外す。印の無い古い行は、request_id の無い DB の判定の行と
//      route｜モデル｜入力｜キャッシュ｜出力 が同じ物を、同じ鍵の DB の行の数までだけ外す＝古い書く所は両方に必ず書いたので数え落ちない）。

// ─── ① 直の DeepSeek の答えを記録の1行に ──────────────────────────────────────
/** 台本の名前（process.argv[1] のファイル名・拡張子なし・英数と - _ だけ・60字まで。読めない時は unknown） */
export function scriptNameOf(argv1: string | null | undefined): string {
  const base = String(argv1 ?? "").split(/[\\/]/).pop() ?? "";
  return base.replace(/\.(c|m)?[jt]s$/i, "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60) || "unknown";
}
/** 共通の deepseekJson の名札（action）: aix_eval:<台本の名前> */
export function aixEvalActionOf(argv1: string | null | undefined): string {
  return `aix_eval:${scriptNameOf(argv1)}`;
}
export type DeepseekUsage = { prompt_cache_hit_tokens?: number; prompt_cache_miss_tokens?: number; completion_tokens?: number };
/** recordAltUsage に渡す1行（DeepSeek の usage → Anthropic の形: 当たらなかった入力＝input_tokens・当たった入力＝cache_read）。
 *  答えが返らない回（2xx でない）・録った答えの再生（x-llm-cassette: replay・払っていない）は null＝書かない */
export function deepseekUsageInput(o: { model: string; action: string; status: number; replay: boolean; usage?: DeepseekUsage | null; durationMs: number; sys: string; maxTokens: number | null }) {
  if (o.replay || !(o.status >= 200 && o.status < 300)) return null;
  const u = o.usage ?? {};
  return {
    model: o.model, action: o.action, conversationId: null,
    usage: { input_tokens: Math.max(0, u.prompt_cache_miss_tokens ?? 0), cache_read_input_tokens: Math.max(0, u.prompt_cache_hit_tokens ?? 0), output_tokens: Math.max(0, u.completion_tokens ?? 0) },
    status: o.status, errorType: null, durationMs: Math.max(0, Math.round(o.durationMs)), sysHead: o.sys.slice(0, 80), sysKeyFull: null, maxTokens: o.maxTokens,
  };
}

// ─── ② 判定の費用: DB と手元のどちらか1つに・読む所は1対1 ─────────────────────────
/** 手元の記録で判定を書く道具の名前（brain-exam の appendLocalSpend の tool） */
export const JUDGE_LOCAL_TOOL = "brain-exam-judge";
/** DB の判定の名札（brain-exam の記録の action） */
export const JUDGE_ACTION_RE = /^exam_judge(_draft)?$/;

/** DeepSeek の行の request_id の頭（統括役 12/27 5時台: Claude の "batch:"・"batchfb:"・request-id と取り違えない・見た人が送り先を分かる） */
export const DEEPSEEK_REQUEST_ID_PREFIX = "ds:";
/** 判定の1回の印（DB の request_id と手元の reqId に同じ値を入れる）: "ds:<DeepSeek の答えの id>"。id が無い時は "ds:local-<make()>"。120字まで */
export function judgeCallId(respId: unknown, make: () => string): string {
  const s = typeof respId === "string" ? respId.trim() : "";
  return `${DEEPSEEK_REQUEST_ID_PREFIX}${s || `local-${make()}`}`.slice(0, 120);
}

/**
 * ①② 書く所: DB に書けた時（writeDb が true を返した）は手元に足さない。書けなかった時（dbOn が false＝DB に書くのを止めている・
 *   writeDb が false＝口が無い／断られた／待ちが切れた・例外・true 以外）は手元に足す。
 *   続けて maxFails 回書けなかったら、その台本の残りは DB を待たずに手元へ（DB が落ちている晩に1回ごとの待ちで試験が延びない）。返り値は書いた先
 */
export function makeDbElseLocal(o: { maxFails?: number } = {}) {
  const maxFails = Math.max(1, Math.floor(o.maxFails ?? 3));
  let fails = 0;
  return async (x: { dbOn: boolean; writeDb: () => Promise<boolean>; appendLocal: () => void }): Promise<"db" | "local"> => {
    let ok = false;
    if (x.dbOn && fails < maxFails) {
      try { ok = (await x.writeDb()) === true; } catch { ok = false; }
      fails = ok ? 0 : fails + 1;
    }
    if (ok) return "db";
    x.appendLocal();
    return "local";
  };
}

export type JudgeDbRow = { route?: string | null; action?: string | null; model?: string | null; input_uncached?: number | null; cache_read?: number | null; output_tokens?: number | null; request_id?: string | null };
export type LocalJudgeRow = { tool?: string | null; label?: string | null; model?: string | null; cacheMiss?: number | null; cacheHit?: number | null; out?: number | null; reqId?: string | null };
const countOf = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

/** brain-exam が判定の回に置く route の候補（setupLlmTest に渡す名前と同じ形・60字で切る）: 本の回・判定の比べ（jc）・選び（sel） */
export function judgeRouteCandidates(label: string): string[] {
  return [...new Set([`brain-exam-${label}`, `brain-exam-jc-${label || "judge-compare"}`, `brain-exam-sel-${label}`].map((n) => `script:${n.slice(0, 60)}`))];
}
/** DB の判定の行の鍵（route｜モデル｜当たらなかった入力｜当たった入力｜出力）。判定の行でない・brain-exam の route でない・モデルや数が欠けている行は null */
export function judgeDbKey(r: JudgeDbRow): string | null {
  const route = String(r.route ?? ""), model = String(r.model ?? "").trim();
  if (!JUDGE_ACTION_RE.test(String(r.action ?? "")) || !route.startsWith("script:brain-exam") || !model) return null;
  const a = countOf(r.input_uncached), b = countOf(r.cache_read), c = countOf(r.output_tokens);
  if (a === null || b === null || c === null) return null;
  return `${route}|${model}|${a}|${b}|${c}`;
}
/** 手元の判定の行が対になりうる DB の鍵（route の候補 × 同じモデルと数）。判定の道具でない・名前やモデルや数が欠けている行は []（外さない） */
export function localJudgeKeys(s: LocalJudgeRow): string[] {
  const model = String(s.model ?? "").trim();
  if (s.tool !== JUDGE_LOCAL_TOOL || !s.label || !model) return [];
  const a = countOf(s.cacheMiss), b = countOf(s.cacheHit), c = countOf(s.out);
  if (a === null || b === null || c === null) return [];
  return judgeRouteCandidates(s.label).map((r) => `${r}|${model}|${a}|${b}|${c}`);
}
/**
 * ③ 読む所: 手元の判定の行を DB の判定の行と1対1で突き合わせ、対がある行だけ外す（時刻の近さは使わない・読む窓＝その日／その晩は呼ぶ側が絞る）。
 *   ・印（reqId）のある手元の行（12/27 からの書く所＝DB に書けなかった時だけ手元に足す）: 同じ request_id の DB の行がある時だけ外す（待ちが切れた後に DB に入った回）
 *   ・印の無い手元の行（12/27 より前の書く所・版を固定した古い作業ツリー＝DB と手元の両方に書いた）: request_id の無い DB の判定の行のうち鍵が同じ物と、
 *     同じ鍵の DB の行の数までだけ外す（印のある DB の行は印の無い手元の行の対にしない＝新しい書く所の DB だけの行で古い行を消さない）
 *   skip は手元の行ごとに1回だけ呼ぶ（使った DB の行は2回使わない）
 */
export function judgePairer(dbRows: Iterable<JudgeDbRow>): { skip: (s: LocalJudgeRow) => boolean; paired: () => number } {
  const ids = new Set<string>();
  const left = new Map<string, number>();
  for (const r of dbRows) {
    if (!JUDGE_ACTION_RE.test(String(r.action ?? ""))) continue;
    const id = String(r.request_id ?? "").trim();
    if (id) { ids.add(id); continue; }
    const k = judgeDbKey(r);
    if (k) left.set(k, (left.get(k) ?? 0) + 1);
  }
  let paired = 0;
  const skip = (s: LocalJudgeRow): boolean => {
    if (s.tool !== JUDGE_LOCAL_TOOL) return false;
    const id = String(s.reqId ?? "").trim();
    if (id) { if (!ids.has(id)) return false; ids.delete(id); paired++; return true; }
    for (const k of localJudgeKeys(s)) {
      const c = left.get(k) ?? 0;
      if (c > 0) { left.set(k, c - 1); paired++; return true; }
    }
    return false;
  };
  return { skip, paired: () => paired };
}
