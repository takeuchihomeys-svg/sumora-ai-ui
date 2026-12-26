// scripts/lib/script-usage-record.ts — 台本の LLM の費用の記録の決まり（純関数だけ・import なし）
//   ① 直の DeepSeek の答え → 今ある記録の口（app/lib/llm-usage-recorder.recordAltUsage）に渡す1行の形・名札（action）
//   ② 手元の費用の記録（local-llm-spend.jsonl）と llm_usage_logs の二重を見分ける
// テスト: scripts/lib/__tests__/script-usage-record.test.ts（見張り: scripts/lib/__tests__/deepseek-direct-record.test.ts）
//
// 2026-12-27 作業員W2（台帳 #600・柱1 の費用の記録の穴・統括役 12/27 3時台「今ある記録の関数を通す・新しい列は足さない・二重に数えないか確かめる」）
// ① 共通の deepseekJson（scripts/lib/aix-eval-common）は直の fetch で cost に足すだけで、llm_usage_logs に1行も残らなかった
//    （12/26 夜の now-button-label 493回 $0.2303 が包みの終わり・test-llm-usage・晩の関所（route が script: の行）のどれにも 0行）。
// ② 試験の判定（brain-exam の DeepSeek 直）は 11/29 から llm_usage_logs にも書かれる（名札 exam_judge／exam_judge_draft・route script:brain-exam-<名前>）。
//    手元の記録（tool brain-exam-judge）にも書き続けたので、両方を足す所は判定を2回数えていた:
//      1日の上限（scripts/lib/exam-brain-io.readDailySpend）・晩の関所と朝の費用（scripts/audit-night-cost.ts の ds＋dsJudge）。
//    12/27 の数え: 30日で手元の判定 9,199回 $17.28 のうち DB と重なる 7,896回 $15.22（1日の上限で一番多い日 12/09 $2.48・関所の晩 12/09 $3.07）。
//    3日分の 131回は DB の行と名前ごとに1対1で同じ（shd1226-off 31＝31 ほか）。
//    → 書く所（brain-exam）は DB に書ける時は手元に足さない（judgeDbLogged）。
//      読む所は「同じ名前の判定の行が DB にある」手元の判定の行を数えない（localJudgeInDb）。
//      版を固定した古い作業ツリーの brain-exam が両方に書き続けても二重にならない。DB に書けなかった回（EXAM_JUDGE_USAGE_LOG=off 等）は手元の分を数える。

type Env = Record<string, string | undefined>;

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

// ─── ② 手元の記録と DB の二重 ───────────────────────────────────────────────
/** 手元の記録で判定を書く道具の名前（brain-exam の appendLocalSpend の tool） */
export const JUDGE_LOCAL_TOOL = "brain-exam-judge";
/** DB の判定の名札（brain-exam の recordAltUsage の action） */
export const JUDGE_ACTION_RE = /^exam_judge(_draft)?$/;
/** 記録の口（app/lib/llm-usage-recorder の lazyAltRecorder と同じ条件）が DB に書ける形か: LLM_USAGE_RECORD が off でない・DB の URL と鍵がある */
export function dbUsageRecordOn(env: Env): boolean {
  return env.LLM_USAGE_RECORD !== "off" && !!(env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim() && !!((env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim() || (env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim());
}
/** 判定の DB の行を書くか（brain-exam の EXAM_JUDGE_USAGE_LOG・既定 on）かつ記録の口が DB に書けるか。true の時だけ手元の記録に足さない */
export function judgeDbLogged(env: Env): boolean {
  return (env.EXAM_JUDGE_USAGE_LOG ?? "").trim().toLowerCase() !== "off" && dbUsageRecordOn(env);
}
/** DB の行から、判定を書いた route の集まり（名札 exam_judge*・route script:brain-exam*） */
export function judgeRoutesInDb(rows: ReadonlyArray<{ route?: string | null; action?: string | null }>): Set<string> {
  const out = new Set<string>();
  for (const r of rows) {
    const rt = String(r.route ?? "");
    if (JUDGE_ACTION_RE.test(String(r.action ?? "")) && rt.startsWith("script:brain-exam")) out.add(rt);
  }
  return out;
}
/** brain-exam が判定の回に置く route の候補（setupLlmTest に渡す名前と同じ形・60字で切る）: 本の回・判定の比べ（jc）・選び（sel） */
export function judgeRouteCandidates(label: string): string[] {
  return [`brain-exam-${label}`, `brain-exam-jc-${label || "judge-compare"}`, `brain-exam-sel-${label}`].map((n) => `script:${n.slice(0, 60)}`);
}
/** 手元の記録の1行が DB と重なるか（判定の道具の行で、同じ名前の判定の行が DB にある） */
export function localJudgeInDb(s: { tool?: string | null; label?: string | null }, dbJudgeRoutes: ReadonlySet<string>): boolean {
  if (s.tool !== JUDGE_LOCAL_TOOL || !s.label || dbJudgeRoutes.size === 0) return false;
  return judgeRouteCandidates(s.label).some((r) => dbJudgeRoutes.has(r));
}
