// app/lib/llm-usage-recorder.ts
// Anthropic への全リクエストの使用量（キャッシュの読み・書き・割引なし・出力・思考）を出口（fetch）で1行ずつ DB に残す
//
// 2026-09-14 竹内（API の漏れ調査）: 使用量は console の llm:usage だけで、
//   ①約30の経路はそもそも出していない（customer-summary・suggest-next-action・save-reply-example・cron の多く）
//   ②返信生成はストリーミングのため出力トークンが常に0
//   ③Vercel ログの全文検索は広い範囲だと時間切れで、1日分のキャッシュの効き・費用を集計できない
//   → 呼び出し箇所（77ファイル）を1つずつ直すのではなく、全経路が通る出口で応答の usage を読む（設計知見「LLM 呼び出しの出口の型」）。
//   SDK の再試行・429/529/5xx もそれぞれ1行になるので「エラーで漏れ続けていないか」も数えられる。
//   どの呼び出しかは route（Next のリクエストの経路）と sys_head（system プロンプトの先頭80字）で見分ける（同じ route に複数の呼び出しがあるため）。
//   集計は llm_usage_daily ビュー（migrate-schema）。
// 2026-09-17 竹内（AIX キャッシュ点検）: sys_key は system 先頭400字のハッシュなので、AIX の共通 prefix を最初のブロックに分けると
//   「会話を合わせる」系 11 経路が1つの sys_key に潰れ、AIX の種類ごと・会話ごとの費用が読めない。
//   → 呼び出し側がリクエストの headers に x-sumora-llm-action / x-sumora-llm-conversation を付け、出口で読んで action / conversation_id に残す。
//   この2つは Anthropic に送らない（送る前に取り除く）。sys_key_full は system 全ブロックを "\n\n" で結合した全文のハッシュ（プロンプト変更の検出用）。
// 2026-12-26 作業員W1（#1790）: 試験の Claude のバッチ（scripts/lib/llm-claude-batch.ts・この包みの内側）の答えは request_id を "batch:<バッチの id>"、
//   バッチから直に戻った答えは "batchfb:<request-id>" にする（app/lib/llm-batch-mark.ts）。本番はバッチの頭が無い＝今まで通り request-id のまま

import { serverSupabaseKey } from "@/app/lib/supabase-server-key";
import { usageRequestIdOf } from "./llm-batch-mark";
import { claudeUsageUsd, altUsageUsd } from "./llm-price"; // 2027-01-01 作業員W1（#2185）: 影の OpenAI の対の額（llm-price は llm-batch-mark だけを読む純な部品）
import { usageEnvLabel, readTestRun, testConversationRefusal, strictClaudeBlockReason, noteTestBlocked, finalClaudeDailyCapReason, jstDayStartIso, outsideHarnessRefusal, isScriptProcess, underLlmTestHarness, testClaudeAllowedBy, usageEnvAllowLabel } from "./llm-test-mode";
import { sendWithClaudeModelMap, effectiveActionName, type ClaudeModelEnv } from "./claude-model-map";
import { testPiiRefusal } from "./test-pii-guard";

/** 呼び出し側が付ける印（Anthropic には送らない）。AIX の種類・LINE の会話 ID */
export const LLM_ACTION_HEADER = "x-sumora-llm-action";
export const LLM_CONVERSATION_HEADER = "x-sumora-llm-conversation";
/**
 * 2026-09-19 竹内「自動返信モードのお客さんの返信はクロードのAPI使う形でいく」:
 * 自動返信オンの会話の下書きに付ける印。**この印がある呼び出しは別のクラウドに回さない**
 * （人の目を通さずに送るので、モデルを替えて品質を賭けない）。llm-alt-provider が読む。
 */
export const LLM_AUTO_SEND_HEADER = "x-sumora-llm-auto-send";

/**
 * 2026-09-19 竹内「申込以降は渡さなくて大丈夫、申込までのツールなので」:
 * 申込フェーズ以降の会話に付ける印。**この印がある呼び出しは別のクラウドに回さない**
 * （個人情報が集中するうえ、このツールの仕事は申込まで）。llm-alt-provider が読む。
 */
export const LLM_POST_APPLY_HEADER = "x-sumora-llm-post-apply";

/**
 * 2026-09-26 竹内「申込の間の部分は DeepSeek に渡さず、切り替えたところ以降渡せば個人情報防げる」:
 * 「DeepSeek に渡す時刻の線」の判定を通った印（app/lib/post-apply.ts formatCutoffMark: all / cut:<ISO> / blocked）。
 * 会話の呼び出しでこの印が無い物は llm-alt-provider が DeepSeek に回さない（二重の鍵）。Anthropic には送らない。
 */
export const LLM_CUTOFF_HEADER = "x-sumora-llm-deepseek-cutoff";

/**
 * 2026-09-29 竹内「昨日かなり DeepSeek で API 費用を使った。更に節約できないか調査」:
 *   llm_usage_logs の名前なし（action=null）の Claude が本番7日で Sonnet 1,556回 $43・Haiku 2,705回 $10 あり、
 *   どの処理かは route × system の先頭80字でしか読めなかった（final-check の3パス・customer-summary・resolve-area・
 *   suggest-next-action・学習の cron 等）。呼び出し側はこの1関数で印を作り、fetch の headers／SDK の defaultHeaders に足す。
 *   出口（extractSumoraMarks）が読んで記録し、Anthropic には送らない。
 *   ⚠ 動きは変えない: llm-alt-provider が別クラウドに回すのは LLM_ALT_ACTIONS に書いた名前だけ（ここで付ける名前は書かれていない＝今までどおり）。
 *   ⚠ 名前は "brain" で始めない（llm-test-mode.isBrainCall がブレインと見なして、テスト用の切り替えから外してしまう）。
 *   非 ASCII は encodeURIComponent（extractSumoraMarks が戻す。aix-system-blocks.llmMetaHeaderValue と同じ）
 */
/**
 * 2026-11-03 作業員6（返信の Sonnet のキャッシュの調べ・「静かに壊れる」）: 名札の無い呼び出しに、記録の上だけの名札を付ける。
 *   返信の書き手が Claude で書いた呼び出し（自動返信・申込以降など）は名札が無く、llm_usage_logs で数えにくかった（7日 77回・書き込みの大半）。
 *   **記録の列だけ**（送る要求の印・別クラウドへの振り分けの名前は変えない＝ここで名札を足すと reply_generate の振り分けが外れるため、要求の側には足さない）。
 *   止める: LLM_USAGE_FALLBACK_LABEL=off
 */
export function fallbackActionLabel(route: string | null, sysHead: string | null | undefined, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string | null {
  if ((env.LLM_USAGE_FALLBACK_LABEL ?? "").trim().toLowerCase() === "off") return null;
  if (route === "/api/generate-reply" && /^【指示の優先順位/.test(String(sysHead ?? ""))) return "reply_generate_claude_writer";
  return null;
}

export function sumoraLlmMarks(action: string, conversationId?: string | null): Record<string, string> {
  const enc = (v: string) => (/^[\x20-\x7e]*$/.test(v) ? v : encodeURIComponent(v));
  const a = (action ?? "").trim();
  if (!a) return {};
  const out: Record<string, string> = { [LLM_ACTION_HEADER]: enc(a) };
  const c = (conversationId ?? "").trim();
  if (c) out[LLM_CONVERSATION_HEADER] = enc(c);
  return out;
}

export type LlmUsageRow = {
  route: string | null;
  model: string | null;
  status: number;
  error_type: string | null;
  stream: boolean;
  stop_reason: string | null;
  input_uncached: number;
  cache_read: number;
  cache_write: number;
  cache_write_5m: number;
  cache_write_1h: number;
  output_tokens: number;
  thinking_tokens: number;
  max_tokens: number | null;
  thinking_mode: string | null;
  cache_breakpoints: number;
  sys_key: string | null;
  sys_head: string | null;
  duration_ms: number;
  request_id: string | null;
  env: string | null;
  action: string | null;
  conversation_id: string | null;
  sys_key_full: string | null;
};

type ReqInfo = Pick<LlmUsageRow, "model" | "stream" | "max_tokens" | "thinking_mode" | "cache_breakpoints" | "sys_key" | "sys_head" | "sys_key_full">;
type UsageInfo = Pick<LlmUsageRow, "error_type" | "stop_reason" | "input_uncached" | "cache_read" | "cache_write" | "cache_write_5m" | "cache_write_1h" | "output_tokens" | "thinking_tokens"> & { model: string | null };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** 同じ system プロンプトの呼び出しを同じ値にまとめる短いハッシュ（FNV-1a 32bit） */
export function shortHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function systemText(system: unknown): string | null {
  if (typeof system === "string") return system;
  if (Array.isArray(system)) {
    const first = system.find((b) => b && typeof b === "object" && typeof (b as { text?: unknown }).text === "string") as { text: string } | undefined;
    return first?.text ?? null;
  }
  return null;
}

/** system の全ブロックを "\n\n" で結合した全文（ブロックの区切り位置を変えても、文面が同じなら同じ値になる） */
function systemFullText(system: unknown): string | null {
  if (typeof system === "string") return system;
  if (Array.isArray(system)) {
    const texts = system
      .filter((b) => b && typeof b === "object" && typeof (b as { text?: unknown }).text === "string")
      .map((b) => (b as { text: string }).text);
    return texts.length > 0 ? texts.join("\n\n") : null;
  }
  return null;
}

/**
 * sys_key_full の値（system 全ブロックの全文のハッシュ）。Anthropic 宛ての行（parseAnthropicRequest）と同じ計算。
 * 2026-09-26: 別クラウドに回した行（recordAltUsage）は全文そのもの（返信生成で 75,016字）を入れていた＝行が太る・Anthropic の行と比べられない
 *   → 回した行もこれで同じハッシュにする
 */
export function systemFullKey(system: unknown): string | null {
  const full = systemFullText(system);
  return full ? shortHash(full) : null;
}

/** リクエスト本文から、どの呼び出しか・どう呼んだかを読む（お客様の発言は保存しない＝system の先頭だけ） */
export function parseAnthropicRequest(body: string): ReqInfo {
  const info: ReqInfo = { model: null, stream: false, max_tokens: null, thinking_mode: null, cache_breakpoints: 0, sys_key: null, sys_head: null, sys_key_full: null };
  info.cache_breakpoints = (body.match(/"cache_control"/g) ?? []).length;
  try {
    const j = JSON.parse(body) as { model?: unknown; stream?: unknown; max_tokens?: unknown; thinking?: { type?: unknown } | null; system?: unknown };
    info.model = typeof j.model === "string" ? j.model : null;
    info.stream = j.stream === true;
    info.max_tokens = typeof j.max_tokens === "number" ? j.max_tokens : null;
    info.thinking_mode = j.thinking && typeof j.thinking.type === "string" ? j.thinking.type : "unset";
    const sys = systemText(j.system);
    if (sys) {
      const flat = sys.replace(/\s+/g, " ").trim();
      info.sys_head = flat.slice(0, 80);
      info.sys_key = shortHash(flat.slice(0, 400));
    }
    // 2026-09-17 竹内（AIX キャッシュ点検）: 先頭400字だけでは経路を見分けられなくなるので、全文のハッシュも残す
    const full = systemFullText(j.system);
    if (full) info.sys_key_full = shortHash(full);
  } catch { /* JSON でない本文は数だけ */ }
  return info;
}

type SumoraMarks = { action: string | null; conversationId: string | null; init: RequestInit | undefined };

/**
 * 2026-09-17 竹内（AIX キャッシュ点検）: 呼び出し側が付けた印（x-sumora-llm-action / x-sumora-llm-conversation）を headers から読み、
 * Anthropic に送る前に取り除く。headers は Headers / 配列 / Record のどの形でも動く。元の init は壊さず、印がある時だけ新しい headers を作る
 */
export function extractSumoraMarks(init: RequestInit | undefined): SumoraMarks {
  const none: SumoraMarks = { action: null, conversationId: null, init };
  const h = init?.headers;
  if (!h) return none;
  // 2026-09-19 竹内: 自動返信の印（x-sumora-llm-auto-send）も Anthropic に送らずここで取り除く
  const isMark = (k: string) => { const l = k.toLowerCase(); return l === LLM_ACTION_HEADER || l === LLM_CONVERSATION_HEADER || l === LLM_AUTO_SEND_HEADER || l === LLM_POST_APPLY_HEADER || l === LLM_CUTOFF_HEADER; };
  const pick = (k: string, v: unknown, out: SumoraMarks) => {
    let s = typeof v === "string" ? v.trim() : "";
    if (!s) return;
    // 2026-09-17 竹内（AIX キャッシュ点検）: 付ける側（aix-system-blocks の llmMetaHeaderValue）は非 ASCII を encodeURIComponent 済みで送るので戻す（失敗したらそのまま）
    if (s.includes("%")) { try { s = decodeURIComponent(s); } catch { /* 素の値 */ } }
    const l = k.toLowerCase();
    if (l === LLM_ACTION_HEADER) out.action = s;
    else if (l === LLM_AUTO_SEND_HEADER || l === LLM_POST_APPLY_HEADER || l === LLM_CUTOFF_HEADER) { /* 記録には使わない（llm-alt-provider が読む） */ }
    else out.conversationId = s;
  };
  const out: SumoraMarks = { action: null, conversationId: null, init };
  if (typeof Headers !== "undefined" && h instanceof Headers) {
    let found = false;
    h.forEach((v, k) => { if (isMark(k)) { found = true; pick(k, v, out); } });
    if (!found) return none;
    const copy = new Headers(h);
    copy.delete(LLM_ACTION_HEADER);
    copy.delete(LLM_CONVERSATION_HEADER);
    copy.delete(LLM_AUTO_SEND_HEADER);
    copy.delete(LLM_POST_APPLY_HEADER);
    copy.delete(LLM_CUTOFF_HEADER);
    out.init = { ...init, headers: copy };
    return out;
  }
  if (Array.isArray(h)) {
    const rest: [string, string][] = [];
    for (const pair of h as [string, string][]) {
      if (Array.isArray(pair) && typeof pair[0] === "string" && isMark(pair[0])) pick(pair[0], pair[1], out);
      else rest.push(pair);
    }
    if (rest.length === h.length) return none;
    out.init = { ...init, headers: rest };
    return out;
  }
  if (typeof h === "object") {
    const rec = h as Record<string, unknown>;
    const rest: Record<string, string> = {};
    let found = false;
    for (const k of Object.keys(rec)) {
      if (isMark(k)) { found = true; pick(k, rec[k], out); }
      else rest[k] = rec[k] as string;
    }
    if (!found) return none;
    out.init = { ...init, headers: rest };
    return out;
  }
  return none;
}

function emptyUsage(): UsageInfo {
  return { model: null, error_type: null, stop_reason: null, input_uncached: 0, cache_read: 0, cache_write: 0, cache_write_5m: 0, cache_write_1h: 0, output_tokens: 0, thinking_tokens: 0 };
}

function applyUsage(u: UsageInfo, usage: Record<string, unknown> | null | undefined): void {
  if (!usage) return;
  // message_delta の usage は累計。0 や欠けている項目で上書きしない
  if (usage.input_tokens != null) u.input_uncached = Math.max(u.input_uncached, num(usage.input_tokens));
  if (usage.cache_read_input_tokens != null) u.cache_read = Math.max(u.cache_read, num(usage.cache_read_input_tokens));
  if (usage.cache_creation_input_tokens != null) u.cache_write = Math.max(u.cache_write, num(usage.cache_creation_input_tokens));
  const cc = usage.cache_creation as Record<string, unknown> | undefined;
  if (cc) {
    u.cache_write_5m = Math.max(u.cache_write_5m, num(cc.ephemeral_5m_input_tokens));
    u.cache_write_1h = Math.max(u.cache_write_1h, num(cc.ephemeral_1h_input_tokens));
  }
  if (usage.output_tokens != null) u.output_tokens = Math.max(u.output_tokens, num(usage.output_tokens));
  const od = usage.output_tokens_details as Record<string, unknown> | undefined;
  if (od?.thinking_tokens != null) u.thinking_tokens = Math.max(u.thinking_tokens, num(od.thinking_tokens));
}

/** 通常の JSON 応答（成功・エラー）から usage を読む */
export function parseUsageFromJson(text: string): UsageInfo {
  const u = emptyUsage();
  try {
    const j = JSON.parse(text) as { model?: unknown; usage?: Record<string, unknown>; stop_reason?: unknown; type?: unknown; error?: { type?: unknown } };
    if (j.type === "error") { u.error_type = typeof j.error?.type === "string" ? j.error.type : "error"; return u; }
    u.model = typeof j.model === "string" ? j.model : null;
    u.stop_reason = typeof j.stop_reason === "string" ? j.stop_reason : null;
    applyUsage(u, j.usage);
  } catch { u.error_type = "unparsable_response"; }
  return u;
}

/** ストリーミング（SSE）の応答から usage を読む（message_start に入力、message_delta に出力の累計） */
export function parseUsageFromSse(text: string): UsageInfo {
  const u = emptyUsage();
  for (const line of text.split("\n")) {
    if (!line.startsWith("data:")) continue;
    let ev: { type?: unknown; message?: { model?: unknown; usage?: Record<string, unknown> }; usage?: Record<string, unknown>; delta?: { stop_reason?: unknown }; error?: { type?: unknown } };
    try { ev = JSON.parse(line.slice(5).trim()); } catch { continue; }
    if (ev.type === "message_start") {
      u.model = typeof ev.message?.model === "string" ? ev.message.model : u.model;
      applyUsage(u, ev.message?.usage);
    } else if (ev.type === "message_delta") {
      applyUsage(u, ev.usage);
      if (typeof ev.delta?.stop_reason === "string") u.stop_reason = ev.delta.stop_reason;
    } else if (ev.type === "error") {
      u.error_type = typeof ev.error?.type === "string" ? ev.error.type : "stream_error";
    }
  }
  return u;
}

function requestUrl(input: unknown): URL | null {
  try {
    if (typeof input === "string") return new URL(input);
    if (input instanceof URL) return input;
    if (input && typeof input === "object" && "url" in input && typeof (input as { url: unknown }).url === "string") return new URL((input as { url: string }).url);
  } catch { /* 相対 URL */ }
  return null;
}

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

// ── 開発サーバで包みが外れた時の探り（2026-09-27）────────────────────────────────
// 9/27 02:19 のお客様役の往復（手元の開発サーバ）で、ブレイン（Claude）の呼び出しが llm_usage_logs に1行も残らなかった
//   （同じ往復の DeepSeek の2回は残った）。Next の開発サーバは router-server の resetFetch で globalThis.fetch を
//   **起動時の素の fetch**（instrumentation より前に取った物）に戻すことがある（HMR 等）。別クラウドの包み（llm-alt-provider）は
//   willRouteAlt の中で包み直すが、この記録の包み（と絵文字の片割れ除去）は戻らない → Claude 宛てだけ記録が落ちる。
//   Next の包み（patch-fetch・dedupe）は中を覗けないので、印でなく**探りの1回**で「記録の包みが通り道にいるか」を確かめる。
//   探りの URL はこの包みが答える（外に出ない）。包みが無ければ .invalid で素早く失敗する
export const LLM_CHAIN_PROBE_HOST = "sumora-llm-chain-probe.invalid";
export const LLM_CHAIN_PROBE_HEADER = "x-sumora-llm-chain";
const CHAIN_INSTALLED_FLAG = Symbol.for("sumora.llmChainInstalledByInstrumentation");
function probeResponse(url: URL | null): Response | null {
  return url && url.hostname === LLM_CHAIN_PROBE_HOST ? new Response(null, { status: 204, headers: { [LLM_CHAIN_PROBE_HEADER]: "recorder" } }) : null;
}

// ── 2027-01-01 作業員W1（台帳 #2185・竹内さんの決め 1986c79e・統括役 01/01 1時台）: 影の比べの OpenAI の対（BRAIN_SHADOW_OPENAI_STAGE_UP 既定 off）──
//   入れ物（switch-stage.brainShadowOpenaiNow）は globalThis 越しに読む（この部品から switch-stage を import しない）。影でない時は null＝下の2つは行も道も1字も変えない。
//   どちらも同期（DB の読み・待ち・書き込みを足さない）:
//   ① Claude の出口（wrapFetchWithLlmUsageRecorder）: その流れで Claude に出る呼び出しは送らずに止める（統括役「本番の振り分けが Claude に回す番では、影は Claude を呼ばない」＝その対は見送り）。
//      最初の名札を入れ物の claudeSkip に残す（brain-shadow-server が行の error に「見送り:」で残し、朝の1行で数える）
//   ② 別クラウドの行（altUsageRow）: 名札に ":bshadow"（DeepSeek の影と同じ名札・予算の数えは model で読むので変わらない）＋額を入れ物の usd に足す（その対の行の usd と 1日 $2 の上限）
export type ShadowOaUsageNote = { usd: number; calls: number; claudeSkip: string | null };
/** 影の費用の名札（llm-alt-provider の BRAIN_SHADOW_ACTION_SUFFIX と同じ字・import の輪を作らないよう写す＝試験で同じ字か見る） */
export const SHADOW_OA_ACTION_SUFFIX = ":bshadow";
export function shadowOaUsageNote(): ShadowOaUsageNote | null {
  try { return (globalThis as { __brainShadowOpenai?: () => ShadowOaUsageNote | null }).__brainShadowOpenai?.() ?? null; } catch { return null; }
}
/** ①: 影の OpenAI の対の流れなら、Claude に送らない理由（例外の文）。影でない時は null */
export function shadowOaClaudeStop(action: string | null, note: ShadowOaUsageNote | null = shadowOaUsageNote()): string | null {
  if (!note) return null;
  note.claudeSkip ??= `本番の振り分けが Claude（${action ?? "名札なし"}）`;
  return `[brain-shadow] OpenAI の影は Claude を呼ばない（見送り）: ${note.claudeSkip}`;
}
/** ②: 影の OpenAI の対の流れなら、名札に ":bshadow" を付けて額を入れ物に足す。影でない時は同じ行（同じ物）を返す */
export function shadowOaTapRow(row: LlmUsageRow, note: ShadowOaUsageNote | null = shadowOaUsageNote()): LlmUsageRow {
  if (!note) return row;
  note.calls++;
  note.usd += claudeUsageUsd(row) + altUsageUsd({ ...row, created_at: new Date().toISOString() });
  const a = row.action ?? "unknown";
  // 名札がもう影の物（:bshadow・本番の影の比べ #670 の <名札>:shadow）はそのまま（#670 の上限の数えを崩さない・二重に付けない）・額は足す
  return /:b?shadow$/.test(a) ? row : { ...row, action: `${a}${SHADOW_OA_ACTION_SUFFIX}` };
}

export type RecorderDeps = {
  insert: (row: LlmUsageRow) => Promise<void>;
  keepAlive: (p: Promise<unknown>) => void;
  route: () => string | null;
  now?: () => number;
  env?: string | null;
  /** Sonnet 5.5 の置き換えの環境変数（テスト用。既定は呼んだ時点の process.env） */
  modelEnv?: () => ClaudeModelEnv;
};

/** Anthropic の /v1/messages だけを記録する。記録の失敗・遅れで本来の応答を止めない（応答は元の Response をそのまま返す） */
export function wrapFetchWithLlmUsageRecorder(original: FetchLike, deps: RecorderDeps): FetchLike {
  const now = deps.now ?? Date.now;
  return async (input, initArg) => {
    const url = requestUrl(input);
    const probed = probeResponse(url);
    if (probed) return probed;
    const isAnthropic = !!url && url.hostname === "api.anthropic.com";
    // 2026-09-17 竹内（AIX キャッシュ点検）: 印のヘッダは Anthropic 宛の全リクエストから取り除く（count_tokens 等に SDK の既定ヘッダで付いても漏らさない）
    const marks = isAnthropic ? extractSumoraMarks(initArg) : { action: null, conversationId: null, init: initArg };
    const init = marks.init;
    const isMessages = isAnthropic && url.pathname === "/v1/messages" && (init?.method ?? "POST").toUpperCase() === "POST";
    if (!isMessages) return original(input, init);
    // 2027-01-01 作業員W1（#2185）: 影の OpenAI の対の流れは Claude を呼ばない（上の ①・影でない時は null＝ここは素通り）
    const oaStop = shadowOaClaudeStop(marks.action);
    if (oaStop) throw new Error(oaStop);
    // 2026-10-01 竹内「1～4すべて改善する」: テストの歯止めの最後の網（Claude に出る直前）。別クラウドの包みが無い・外れた時もここで止める。
    //   本番・普段の手元は testClaudeExitBlock が null（readTestRun が null）＝今までどおり
    const blocked = testClaudeExitBlock(init, marks);
    if (blocked) {
      let route: string | null = null;
      try { route = deps.route(); } catch { route = null; }
      const req = typeof init?.body === "string" ? parseAnthropicRequest(init.body) : parseAnthropicRequest("");
      deps.keepAlive(deps.insert({ ...buildRow(route, req, emptyUsage(), 0, "test_blocked", 0, null, deps.env ?? null), action: marks.action, conversation_id: marks.conversationId }).catch(() => {}));
      throw noteTestBlocked(blocked);
    }
    if (readTestRun(process.env) === "final-claude") noteFinalClaudeSent(); // 2026-10-15 (a) 今日の回数に足す
    // 2026-12-26 作業員W1（#1800）: deepseek-all で網を越えた Claude は許し（LLM_TEST_ALLOW_CLAUDE の名札）で通った物だけ＝その行の env に ":allow"（漏れと分ける・本番は付かない）
    const rowEnv = testClaudeAllowedBy(process.env, exitActionName(init, marks.action)) ? usageEnvAllowLabel(deps.env ?? null) : (deps.env ?? null);
    const sendInit = restoreTestApiKey(init);
    // 2026-09-29 竹内「Sonnet を Sonnet 5.5 に置き換え」: 名札で選んだ呼び出しだけ Sonnet 5 → 5.5 に写す（claude-model-map・既定は何もしない）。
    //   写しは記録の内側＝下の sendAndRecord が「実際に送った本文」（model・thinking_mode）を記録する。断り／400 の時の Sonnet 5 への送り直しも1行ずつ残る
    return sendWithClaudeModelMap((inp, initX) => sendAndRecord(inp, initX, marks, rowEnv), input, sendInit, marks.action, deps.modelEnv?.() ?? (process.env as ClaudeModelEnv));
  };

  async function sendAndRecord(input: RequestInfo | URL, init: RequestInit | undefined, marks: { action: string | null; conversationId: string | null }, rowEnv: string | null): Promise<Response> {
    const started = now();
    let route: string | null = null;
    try { route = deps.route(); } catch { route = null; }
    const req = typeof init?.body === "string" ? parseAnthropicRequest(init.body) : parseAnthropicRequest("");
    const withMarks = (row: LlmUsageRow): LlmUsageRow => ({ ...row, action: marks.action ?? fallbackActionLabel(route, row.sys_head), conversation_id: marks.conversationId });
    let res: Response;
    try {
      res = await original(input, init);
    } catch (e) {
      // 通信の失敗・中断（タイムアウトで abort 等）も1行にする（SDK の再試行の数が分かる）
      const name = e instanceof Error ? e.name : "fetch_error";
      deps.keepAlive(deps.insert(withMarks(buildRow(route, req, emptyUsage(), 0, name === "AbortError" ? "aborted" : "fetch_error", now() - started, null, rowEnv))).catch(() => {}));
      throw e;
    }
    try {
      const clone = res.clone();
      const isSse = (res.headers.get("content-type") ?? "").includes("text/event-stream");
      const requestId = usageRequestIdOf(res.headers); // #1790: バッチの答えは batch:<id>・直に戻った答えは batchfb:<request-id>・ほかは request-id のまま
      const status = res.status;
      deps.keepAlive(
        clone.text()
          .then((text) => {
            const usage = isSse ? parseUsageFromSse(text) : parseUsageFromJson(text);
            return deps.insert(withMarks(buildRow(route, req, usage, status, usage.error_type ?? (status >= 400 ? `http_${status}` : null), now() - started, requestId, rowEnv)));
          })
          .catch(() => deps.insert(withMarks(buildRow(route, req, emptyUsage(), status, "stream_aborted", now() - started, requestId, rowEnv))).catch(() => {})),
      );
    } catch { /* clone できない応答は記録しない */ }
    return res;
  }
}

function buildRow(route: string | null, req: ReqInfo, u: UsageInfo, status: number, errorType: string | null, durationMs: number, requestId: string | null, env: string | null): LlmUsageRow {
  return {
    route, model: u.model ?? req.model, status, error_type: errorType, stream: req.stream, stop_reason: u.stop_reason,
    input_uncached: u.input_uncached, cache_read: u.cache_read, cache_write: u.cache_write, cache_write_5m: u.cache_write_5m, cache_write_1h: u.cache_write_1h,
    output_tokens: u.output_tokens, thinking_tokens: u.thinking_tokens,
    max_tokens: req.max_tokens, thinking_mode: req.thinking_mode, cache_breakpoints: req.cache_breakpoints, sys_key: req.sys_key, sys_head: req.sys_head,
    duration_ms: Math.max(0, Math.round(durationMs)), request_id: requestId, env,
    action: null, conversation_id: null, sys_key_full: req.sys_key_full,
  };
}

const INSTALLED = Symbol.for("sumora.llmUsageRecorder");

/**
 * 2026-09-17 竹内（AIX キャッシュ点検）: 記録を止めている時（LLM_USAGE_RECORD=off・Supabase の env なし）でも、
 * 印のヘッダ（x-sumora-llm-*）だけは Anthropic 宛のリクエストから取り除く（呼び出し側は recorder の有無を知らずに付けるため）
 */
export function wrapFetchStripSumoraMarks(original: FetchLike): FetchLike {
  return (input, init) => {
    const url = requestUrl(input);
    const probed = probeResponse(url);
    if (probed) return Promise.resolve(probed);
    if (!url || url.hostname !== "api.anthropic.com") return original(input, init);
    const marks = extractSumoraMarks(init);
    // 2026-09-29: 記録を止めている時も Sonnet 5.5 の置き換え（名札で選ぶ）は同じ手順で行う（記録の有無で送るモデルが変わらない）
    const isMessages = url.pathname === "/v1/messages" && (marks.init?.method ?? "POST").toUpperCase() === "POST";
    if (!isMessages) return original(input, marks.init);
    // 2026-10-01: 記録を止めている時もテストの歯止めは同じ（本番は null）
    const blocked = testClaudeExitBlock(marks.init, marks);
    if (blocked) return Promise.reject(noteTestBlocked(blocked));
    if (readTestRun(process.env) === "final-claude") noteFinalClaudeSent();
    return sendWithClaudeModelMap(original, input, restoreTestApiKey(marks.init), marks.action);
  };
}

// ── 2026-10-01 テストの歯止め（Claude に出る直前の網）────────────────────────────────────────────
// 竹内「テスト行う際必ずこのやりかた（ブレインのぶぶん）読むようにしたらいける。1～4すべて改善する」（手順書 memory/test_protocol_brain.md）
//   別クラウドの包み（llm-alt-provider）が理由ごとに止めるのが本線。ここは包みが無い・外れた・LLM_ALT_* が欠けた時の最後の網。
//   本番（Vercel・NODE_ENV=production）では readTestRun が null なので常に null。

/** 名札が無い時の名前（返信生成だけ system の先頭で見分ける・他は "(名札なし)"） */
function exitActionName(init: RequestInit | undefined, action: string | null): string | null {
  if (action) return action;
  try {
    const sys = typeof init?.body === "string" ? systemText((JSON.parse(init.body) as { system?: unknown }).system) : null;
    // 名札なしは llm-alt-provider.resolveRouteName と同じく "classify"（LLM_TEST_ALLOW_CLAUDE の名前を2か所で揃える）
    return effectiveActionName(null, sys) ?? "classify";
  } catch { return null; }
}

/** テストの間に Claude へ出してはいけない呼び出しなら、止める理由（日本語）。出してよい時・テストでない時は null */
export function testClaudeExitBlock(init: RequestInit | undefined, marks: { action: string | null; conversationId: string | null }, env: Record<string, string | undefined> = process.env): string | null {
  if (!readTestRun(env)) return null;
  const refusal = testConversationRefusal(env, marks.conversationId);
  if (refusal) return refusal;
  const pii = testPiiRefusal(env, typeof init?.body === "string" ? init.body : "", "Claude");
  if (pii) return pii;
  const action = exitActionName(init, marks.action);
  return strictClaudeBlockReason(env, { action, why: "Claude の出口まで来た（DeepSeek に回されなかった）" })
    // 2026-10-15 (a): 最後の Claude の1日の上限（開発サーバ /api/* もスクリプトも同じ出口で数える・本番は readTestRun が null）
    ?? (readTestRun(env) === "final-claude" ? finalClaudeDailyCapReason(env, finalClaudeUsedToday(), action) : null);
}

// ── 2026-10-15 (a) 最後の Claude の今日の回数（竹内「テストの時 API 使いすぎてる」）────────────────────────────────
//   今日（JST）の env=local:final-claude の Claude の行を llm_usage_logs から数え（2分ごとに読み直す）、この process で出した分を足す。
//   開発サーバとスクリプトが同時に走っても、読み直しの間（2分）の分しかずれない。本番では使わない（readTestRun が null）
type FinalBudget = { day: string; db: number; dbAt: number; local: number; refreshing: Promise<void> | null };
const FINAL_BUDGET_SLOT = Symbol.for("sumora.finalClaudeBudget");
let finalClaudeCounter: ((sinceIso: string) => Promise<number | null>) | null = null;
function finalBudget(): FinalBudget {
  const g = globalThis as unknown as Record<symbol, FinalBudget | undefined>;
  const day = jstDayStartIso();
  let b = g[FINAL_BUDGET_SLOT];
  if (!b || b.day !== day) { b = { day, db: 0, dbAt: 0, local: 0, refreshing: null }; g[FINAL_BUDGET_SLOT] = b; }
  return b;
}
function refreshFinalBudget(b: FinalBudget, force = false): Promise<void> {
  if (!finalClaudeCounter) return Promise.resolve();
  if (b.refreshing) return b.refreshing;
  if (!force && Date.now() - b.dbAt < 120_000) return Promise.resolve();
  const counter = finalClaudeCounter;
  b.refreshing = counter(b.day).then((n) => { if (n !== null) { b.db = n; b.local = 0; } b.dbAt = Date.now(); }).catch(() => { b.dbAt = Date.now(); }).finally(() => { b.refreshing = null; });
  return b.refreshing;
}
/** 今日すでに出した最後の Claude の回数（DB の数＋この process の分） */
export function finalClaudeUsedToday(): number { const b = finalBudget(); void refreshFinalBudget(b); return b.db + b.local; }
function noteFinalClaudeSent(): void { finalBudget().local++; }

// ── 2026-10-15 (d) 共通の入口を通らないテストの LLM 呼び出しを止める網（スクリプトの process だけ・本番と開発サーバは入れない）────────
const LLM_GUARD_HOSTS = [/(^|\.)api\.anthropic\.com$/, /(^|\.)api\.deepseek\.com$/, /(^|\.)api\.typesafe\.ai$/, /(^|\.)api\.openai\.com$/, /^dashscope[\w-]*\.aliyuncs\.com$/, /\.services\.ai\.azure\.com$/];
const OUTSIDE_GUARD_FLAG = Symbol.for("sumora.outsideHarnessGuard");
/** 単体テスト（__tests__ の中のファイル）は外す。テストは自分で fetch を差し替えて歯止めそのものを試すため */
function isUnitTestProcess(): boolean { try { return /[\\/]__tests__[\\/]/.test(String(process.argv?.[1] ?? "")); } catch { return false; } }
export function installOutsideHarnessGuard(env: Record<string, string | undefined> = process.env): boolean {
  if (typeof window !== "undefined" || typeof process === "undefined" || !Array.isArray(process.argv)) return false; // ブラウザ・Edge では入れない
  if (!isScriptProcess(env) || isUnitTestProcess()) return false;
  const g = globalThis as unknown as { fetch?: FetchLike & Record<PropertyKey, unknown> } & Record<symbol, unknown>;
  if (typeof g.fetch !== "function" || g[OUTSIDE_GUARD_FLAG]) return false;
  g[OUTSIDE_GUARD_FLAG] = true;
  const inner = g.fetch.bind(globalThis);
  const guarded: FetchLike = (input, init) => {
    if (!underLlmTestHarness()) {
      const url = requestUrl(input);
      if (url && LLM_GUARD_HOSTS.some((re) => re.test(url.hostname))) {
        let conv: string | null = null;
        try { const raw = new Headers(init?.headers).get(LLM_CONVERSATION_HEADER); conv = raw ? decodeURIComponent(raw) : null; } catch { conv = null; }
        const refusal = outsideHarnessRefusal(process.env, conv);
        if (refusal) return Promise.reject(noteTestBlocked(refusal));
      }
    }
    return inner(input, init);
  };
  for (const k of [...Object.getOwnPropertyNames(g.fetch), ...Object.getOwnPropertySymbols(g.fetch)]) {
    if (k === "length" || k === "name" || k === "prototype") continue;
    try { (guarded as unknown as Record<PropertyKey, unknown>)[k] = g.fetch[k]; } catch { /* */ }
  }
  g.fetch = guarded as FetchLike & Record<PropertyKey, unknown>;
  return true;
}
// 読まれた時に入れる（LLM を呼ぶ道はほぼ全部この記録のモジュールを読む）。入口（setupLlmTest）は先に印を付けるので素通し
installOutsideHarnessGuard();

/**
 * スクリプトの共通の入口（scripts/lib/llm-test-harness.ts）が deepseek-all の間だけ ANTHROPIC_API_KEY を偽の値に差し替える。
 * 包みを通らずに Claude を呼ぶ物（包む前に作った SDK 等）は 401 で必ず落ち、黙って払う事が無くなる。
 * 包みを通って LLM_TEST_ALLOW_CLAUDE で許した呼び出しだけ、ここで本物の鍵に戻して送る。差し替えていなければ何もしない（本番も）
 */
export const TEST_API_KEY_SENTINEL = "sumora-test-mode-claude-blocked";
const REAL_KEY_SLOT = Symbol.for("sumora.testRealAnthropicKey");
export function stashRealAnthropicKeyForTest(realKey: string): void {
  (globalThis as unknown as Record<symbol, string>)[REAL_KEY_SLOT] = realKey;
}
function restoreTestApiKey(init: RequestInit | undefined): RequestInit | undefined {
  const real = (globalThis as unknown as Record<symbol, string | undefined>)[REAL_KEY_SLOT];
  const h = init?.headers;
  if (!real || !h) return init;
  const fix = (k: string, v: unknown) => (k.toLowerCase() === "x-api-key" && v === TEST_API_KEY_SENTINEL ? real : v) as string;
  if (typeof Headers !== "undefined" && h instanceof Headers) {
    if (h.get("x-api-key") !== TEST_API_KEY_SENTINEL) return init;
    const copy = new Headers(h); copy.set("x-api-key", real); return { ...init, headers: copy };
  }
  if (Array.isArray(h)) return { ...init, headers: (h as [string, string][]).map(([k, v]) => [k, fix(k, v)] as [string, string]) };
  if (typeof h === "object") {
    const rec = h as Record<string, unknown>; const out: Record<string, string> = {};
    for (const k of Object.keys(rec)) out[k] = fix(k, rec[k]);
    return { ...init, headers: out };
  }
  return init;
}

// スクリプトの行を見分ける route（"script:yuma-aix-scene-brain-test" 等）。共通の入口だけが置く（本番・開発サーバは置かない＝今までどおり）
const SCRIPT_ROUTE_SLOT = Symbol.for("sumora.llmScriptRoute");
export function setScriptRouteLabel(label: string): void {
  (globalThis as unknown as Record<symbol, string>)[SCRIPT_ROUTE_SLOT] = label;
}
function scriptRouteLabel(): string | null {
  return (globalThis as unknown as Record<symbol, string | undefined>)[SCRIPT_ROUTE_SLOT] ?? null;
}

// 書き込みの待ち（スクリプトは終わる前に flushLlmUsage を待つ。process.exit で記録が落ちないように）。本番（NODE_ENV=production）では数えない
const PENDING_SLOT = Symbol.for("sumora.llmUsagePending");
function trackPending(p: Promise<unknown>): void {
  if (process.env.NODE_ENV === "production") return;
  const g = globalThis as unknown as Record<symbol, Set<Promise<unknown>> | undefined>;
  const set = (g[PENDING_SLOT] ??= new Set());
  set.add(p);
  p.finally(() => set.delete(p)).catch(() => {});
}
/** 記録の書き込みを待つ（スクリプト用・最大 timeoutMs） */
export async function flushLlmUsage(timeoutMs = 8000): Promise<number> {
  const set = (globalThis as unknown as Record<symbol, Set<Promise<unknown>> | undefined>)[PENDING_SLOT];
  if (!set || set.size === 0) return 0;
  const n = set.size;
  await Promise.race([Promise.allSettled([...set]), new Promise((r) => setTimeout(r, timeoutMs))]);
  return n;
}

function installWrapped(g: { fetch: FetchLike & Record<PropertyKey, unknown> }, original: FetchLike & Record<PropertyKey, unknown>, wrapped: FetchLike): void {
  const w = wrapped as FetchLike & Record<PropertyKey, unknown>;
  Object.assign(w, original);
  w[INSTALLED] = true;
  g.fetch = w;
}

// ── 別クラウド（DeepSeek 等）の記録 ──────────────────────────────────────────
// 2026-09-19 本番の検証で見つけた穴:
//   fetch の出口の記録は **api.anthropic.com 宛てだけ**を見ている。
//   llm-alt-provider は Anthropic 宛てを横取りして DeepSeek の URL を叩くので、
//   切り替わった呼び出しは1行も残らなかった（費用も質も後から追えない＝静かに壊れる）。
//   記録の仕組みを2か所に分けないため、書き込みの口はここに置き、alt-provider から呼ぶ。
// 2026-12-27 作業員W2（台帳 #600・統括役 12/27「DB に書けた時は手元に足さない／書けなかった時は手元に足す」）: insertChecked＝同じ書き方で書けたか（true）を返す口。
//   今までの insert はそれを呼ぶだけ（書く行・警告・例外の伝わり方は今まで通り）
type AltRecorder = { insert: (row: LlmUsageRow) => Promise<void>; insertChecked: (row: LlmUsageRow) => Promise<boolean>; keepAlive: (p: Promise<unknown>) => void; route: () => string | null; env: string | null };
let altRecorder: AltRecorder | null = null;

function lazyAltRecorder(): AltRecorder | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = serverSupabaseKey();
  if (process.env.LLM_USAGE_RECORD === "off" || !url || !key) return null;
  let warned = false;
  const insertChecked = async (row: LlmUsageRow): Promise<boolean> => {
    const { createClient } = await import("@supabase/supabase-js");
    const { error } = await createClient(url, key, { auth: { persistSession: false } }).from("llm_usage_logs").insert(row);
    if (error && !warned) { warned = true; console.warn("[llm-usage-recorder] insert failed (lazy):", error.message); }
    return !error;
  };
  return {
    insert: async (row: LlmUsageRow) => { await insertChecked(row); },
    insertChecked,
    keepAlive: (p: Promise<unknown>) => { trackPending(p); import("@vercel/functions").then((m) => m.waitUntil(p)).catch(() => { /* Vercel 以外 */ }); },
    route: () => scriptRouteLabel(),
    // 2026-09-26 テスト用の切り替え（llm-test-mode）が効いている時だけ "local:deepseek-all"。本番は VERCEL_ENV のまま
    env: usageEnvLabel(process.env),
  };
}

/** 別クラウドの呼び出しを llm_usage_logs に1行残す（記録が使えない時は何もしない） */
export type AltUsageInput = {
  model: string;
  action: string | null;
  conversationId: string | null;
  usage: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number };
  status: number;
  errorType: string | null;
  durationMs: number;
  sysHead: string | null;
  sysKeyFull: string | null;
  maxTokens: number | null;
  stream?: boolean;
  /** 1回の呼び出しの印（llm_usage_logs.request_id・無ければ null＝今まで通り）。2026-12-27 #600: 試験の判定は "ds:<DeepSeek の答えの id>" を入れ、手元の記録の reqId と1対1で突き合わせる。
   *  ※ request_id はもう Claude だけではない（DeepSeek の行にも "ds:…" が入る）。読む時は先に model で絞る（統括役 12/27 5時台） */
  requestId?: string | null;
};

// ── 2026-11-23 作業員N2（統括役の決め・台帳 #601）: vision-alt-provider.callDeepSeek の中の記録（既定 on・止める DEEPSEEK_AUTO_USAGE=off）──
//   callDeepSeek は usage を返すだけで、呼ぶ側が recordAltUsage しないと llm_usage_logs に残らなかった（記録しない呼ぶ側が app に4か所・台本に数本）。
//   中で記録すると、もう記録している呼ぶ側（約26か所）と二重になる → 中の記録は少し待って（AUTO_USAGE_HOLD_MS）から書き、その間に呼ぶ側が同じ番の
//   recordAltUsage（出力の数・キャッシュに当たった数が同じ）を呼んだら中の記録は捨てる＝呼ぶ側の名札（action・会話）の行が1行だけ残る。
//   呼ぶ側の記録が先に来た時のために、呼ぶ側の鍵も同じ時間だけ覚えておく（来ていれば中の記録は書かない）。
//   照合に入力の数を使わないのは、呼ぶ側ごとに input_tokens の入れ方が違う（cacheMiss・input−cacheHit・input）ため。出力とキャッシュに当たった数は全部同じ入れ方
export const AUTO_USAGE_HOLD_MS = 3000;
export const deepseekAutoUsageOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.DEEPSEEK_AUTO_USAGE ?? "on").trim().toLowerCase() !== "off";
/** 中の記録と呼ぶ側の記録を照らす鍵（純関数）: 出力の数｜キャッシュに当たった数 */
export function autoUsageKey(u: { output_tokens?: number; cache_read_input_tokens?: number }): string {
  return `${Math.round(Number(u.output_tokens) || 0)}|${Math.round(Number(u.cache_read_input_tokens) || 0)}`;
}
type PendingAuto = { key: string; timer: ReturnType<typeof setTimeout>; done: () => void };
const pendingAuto: PendingAuto[] = [];
const recentManual: Array<{ key: string; at: number }> = [];
/** 呼ぶ側の記録が来たら、同じ鍵の中の記録を1つ取り消す（取り消したら true）。取り消す物が無ければ鍵を覚えておく */
export function cancelPendingAutoUsage(u: { output_tokens?: number; cache_read_input_tokens?: number }, nowMs = Date.now()): boolean {
  const k = autoUsageKey(u);
  const i = pendingAuto.findIndex((e) => e.key === k);
  if (i < 0) {
    while (recentManual.length && nowMs - recentManual[0].at > AUTO_USAGE_HOLD_MS) recentManual.shift();
    recentManual.push({ key: k, at: nowMs });
    return false;
  }
  const [e] = pendingAuto.splice(i, 1);
  clearTimeout(e.timer);
  e.done();
  return true;
}
/** callDeepSeek の中の記録（少し待ってから書く・呼ぶ側が同じ番を記録したら書かない）。書き込みの口は引数で差し替えられる（テスト） */
export function recordAltUsageAuto(input: AltUsageInput, o: { holdMs?: number; write?: (x: AltUsageInput) => void; nowMs?: number } = {}): void {
  if (!deepseekAutoUsageOn()) return;
  const holdMs = o.holdMs ?? AUTO_USAGE_HOLD_MS, write = o.write ?? writeAltUsage, nowMs = o.nowMs ?? Date.now();
  const key = autoUsageKey(input.usage);
  const j = recentManual.findIndex((m) => m.key === key && nowMs - m.at <= holdMs);
  if (j >= 0) { recentManual.splice(j, 1); return; } // 呼ぶ側がもう書いた
  let done = () => {};
  const p = new Promise<void>((resolve) => { done = resolve; });
  const entry: PendingAuto = { key, done: () => done(), timer: setTimeout(() => {
    const i = pendingAuto.indexOf(entry);
    if (i >= 0) pendingAuto.splice(i, 1);
    write(input);
    done();
  }, holdMs) };
  pendingAuto.push(entry);
  if (!o.write) { try { (altRecorder ?? (altRecorder = lazyAltRecorder()))?.keepAlive(p); } catch { /* 記録の失敗で本来の応答を止めない */ } }
}
/** 呼ぶ側の記録（今までの口）。同じ番の中の記録が待っていれば、それを取り消してからこちらを書く */
export function recordAltUsage(input: AltUsageInput): void {
  cancelPendingAutoUsage(input.usage);
  writeAltUsage(input);
}
/**
 * 2026-12-27 作業員W2（台帳 #600・統括役 12/27 の①②）: recordAltUsage と同じ1行を書き、書けたかを返す（台本で「DB に書けた時だけ手元に足さない」ため）。
 *   false＝記録の口が無い（LLM_USAGE_RECORD=off・DB の鍵なし）／DB が断った／例外／timeoutMs の内に返らない。
 *   待ちが切れた後に DB に入った回は、呼ぶ側が手元にも足すので、読む所が requestId（request_id）で1対1に外す
 */
export async function recordAltUsageChecked(input: AltUsageInput, timeoutMs = 5000): Promise<boolean> {
  cancelPendingAutoUsage(input.usage);
  const r = altRecorder ?? (altRecorder = lazyAltRecorder());
  if (!r) return false;
  let p: Promise<boolean>;
  try { p = r.insertChecked(altUsageRow(r, input)).catch(() => false); } catch { return false; }
  try { r.keepAlive(p); } catch { /* 待ちの登録の失敗で止めない */ }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), Math.max(1, timeoutMs)); });
  try { return await Promise.race([p, timedOut]); } finally { if (timer) clearTimeout(timer); }
}

function writeAltUsage(input: AltUsageInput): void {
  // 2026-09-24: 開発サーバの HMR で llm-alt-provider が包み直した時（willRouteAlt）は、この module が instrumentation の物と別になり
  //   altRecorder が null のまま＝DeepSeek に回った呼び出しが1行も残らなかった（テストで model を確かめられない）→ その場で書き込みの口を作る
  const r = altRecorder ?? (altRecorder = lazyAltRecorder());
  if (!r) return;
  const row = altUsageRow(r, input);
  try { r.keepAlive(r.insert(row).catch(() => {})); } catch { /* 記録の失敗で本来の応答を止めない */ }
}
/** 別クラウドの1回 → llm_usage_logs の1行（writeAltUsage と recordAltUsageChecked で同じ行を作る）。
 *  input.usage は Anthropic の形に変換済み・sysHead は元の system の先頭（どの経路かを後から読むため）・stream は 2026-09-23 から記録（旧は常に false） */
function altUsageRow(r: AltRecorder, input: AltUsageInput): LlmUsageRow {
  // 2026-09-25: 呼んだ場面ごとの action の読み替え（llm-action-scope.ts の runWithActionRename。器は globalThis に置き、ここでは node の部品を import しない）
  const scope = (globalThis as { __sumoraLlmActionScope?: { getStore(): { rename?: Record<string, string> } | undefined } }).__sumoraLlmActionScope?.getStore();
  const action = input.action && scope?.rename?.[input.action] ? scope.rename[input.action] : input.action;
  // 2027-01-01 作業員W1（#2185）: 影の OpenAI の対の流れだけ名札に ":bshadow"・額を入れ物に（上の ②・影でない時は同じ行）
  return shadowOaTapRow({
    route: r.route(), model: input.model, status: input.status, error_type: input.errorType,
    stream: input.stream ?? false, stop_reason: null,
    input_uncached: num(input.usage.input_tokens), cache_read: num(input.usage.cache_read_input_tokens),
    cache_write: 0, cache_write_5m: 0, cache_write_1h: 0,
    output_tokens: num(input.usage.output_tokens), thinking_tokens: 0,
    max_tokens: input.maxTokens, thinking_mode: null, cache_breakpoints: 0,
    sys_key: input.sysHead ? shortHash(input.sysHead.slice(0, 400)) : null,
    sys_head: input.sysHead ? input.sysHead.slice(0, 200) : null,
    duration_ms: Math.max(0, Math.round(input.durationMs)), request_id: input.requestId ?? null, env: r.env,
    action, conversation_id: input.conversationId, sys_key_full: input.sysKeyFull,
  });
}

/** 記録の書き込み口を作る（記録を止めている時は null） */
async function buildRecorderDeps(): Promise<AltRecorder | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = serverSupabaseKey();
  if (process.env.LLM_USAGE_RECORD === "off" || !url || !key) return null;
  const { createClient } = await import("@supabase/supabase-js");
  const { waitUntil } = await import("@vercel/functions");
  const db = createClient(url, key, { auth: { persistSession: false } });
  type WorkStore = { getStore(): { route?: string } | undefined };
  let workStore: WorkStore | null = null;
  try {
    // Next がリクエストごとに持つ作業情報（route = "/api/generate-reply" 等）。after() の中でも同じリクエストの物が見える
    const mod = await import("next/dist/server/app-render/work-async-storage.external");
    workStore = (mod as unknown as { workAsyncStorage?: WorkStore }).workAsyncStorage ?? null;
  } catch { workStore = null; }
  let warned = false;
  // 2026-10-15 (a): 最後の Claude の今日の回数を DB から数える口（final-claude の時だけ・本番は readTestRun が null）
  if (readTestRun(process.env) === "final-claude") {
    const envLabel = usageEnvLabel(process.env);
    finalClaudeCounter = async (sinceIso: string) => {
      const { count, error } = await db.from("llm_usage_logs").select("id", { count: "exact", head: true })
        .eq("env", envLabel).gte("created_at", sinceIso).ilike("model", "claude%").gt("status", 0).lt("status", 400);
      return error ? null : (count ?? 0);
    };
  }
  // 2026-12-27 作業員W2（#600）: 書けたかを返す口（insertChecked）。今までの insert はそれを呼ぶだけ
  const insertChecked = async (row: LlmUsageRow): Promise<boolean> => {
    const { error } = await db.from("llm_usage_logs").insert(row);
    if (error && !warned) { warned = true; console.warn("[llm-usage-recorder] insert failed:", error.message); }
    return !error;
  };
  return {
    insert: async (row: LlmUsageRow) => { await insertChecked(row); },
    insertChecked,
    keepAlive: (p: Promise<unknown>) => { trackPending(p); try { waitUntil(p); } catch { /* Vercel 以外 */ } },
    // 2026-10-01: スクリプト（共通の入口）の行は route に "script:<名前>"（開発サーバ・本番は今までどおり Next の route／null）
    route: () => workStore?.getStore()?.route ?? scriptRouteLabel(),
    // 2026-09-26 テスト用の切り替え（llm-test-mode）が効いている時だけ "local:deepseek-all"。本番は VERCEL_ENV のまま
    env: usageEnvLabel(process.env),
  };
}

/** globalThis.fetch を1回だけ包む（instrumentation.ts から。Vercel ではレスポンス後も waitUntil で記録を書き終える） */
export async function installLlmUsageRecorder(): Promise<boolean> {
  const g = globalThis as unknown as { fetch: FetchLike & Record<PropertyKey, unknown> };
  if (typeof g.fetch !== "function" || g.fetch[INSTALLED]) return false;
  (globalThis as unknown as Record<symbol, unknown>)[CHAIN_INSTALLED_FLAG] = true;
  const deps = await buildRecorderDeps();
  if (!deps) {
    installWrapped(g, g.fetch, wrapFetchStripSumoraMarks(g.fetch.bind(globalThis)));
    return false;
  }
  // 2026-10-15 (a): 最初の呼び出しの前に今日の回数を読んでおく（最大3秒・読めなければ0から）
  if (finalClaudeCounter) await Promise.race([refreshFinalBudget(finalBudget(), true), new Promise((r) => setTimeout(r, 3000))]);
  const original = g.fetch;
  // 別クラウド（DeepSeek）に回った呼び出しも同じ口から書く（llm-alt-provider が recordAltUsage を呼ぶ）
  altRecorder = deps;
  cachedDeps = deps;
  const wrapped = wrapFetchWithLlmUsageRecorder(original.bind(globalThis), deps);
  installWrapped(g, original, wrapped);
  return true;
}

// ── 2026-10-01 開発サーバの包みの外れを「外れた瞬間」に直す（Next の resetFetch）────────────────────────────
// 竹内「1～4すべて改善する」の②（テストの LLM 呼び出しは全部記録する）: 10/01 の未記録の Claude（コンソールとの差 約$1.8）の大きい方は、
//   開発サーバで Next が HMR のたびに globalThis.fetch を起動時の素の fetch に戻し（router-server の resetFetch）、
//   包みの付け直し（ensureLlmFetchChainInDev）を持たない入口（aix-template-generate 等・Claude を呼ぶ 86 ファイルのうち付け直しは 4 か所）が
//   素の fetch で Claude を呼んで記録0になった物（テンプレート生成 約27回）。入口ごとに足すのは追いつかないので、
//   開発サーバだけ globalThis.fetch を「素の fetch に戻された時に同じ順で包み直す」形にする（instrumentation.ts が入れる）。
//   本番（NODE_ENV=production・Vercel）では入れない＝今までどおり。止める時は LLM_DEV_FETCH_GUARD=off。
let cachedDeps: AltRecorder | null = null;

/** 記録の包みを同期で付け直す（開発サーバの見張り用・installLlmUsageRecorder の後だけ使える） */
export function reinstallLlmUsageRecorderSync(): boolean {
  const g = globalThis as unknown as { fetch: FetchLike & Record<PropertyKey, unknown> };
  if (typeof g.fetch !== "function" || g.fetch[INSTALLED]) return false;
  const original = g.fetch;
  if (!cachedDeps) { installWrapped(g, original, wrapFetchStripSumoraMarks(original.bind(globalThis))); return false; }
  altRecorder = cachedDeps;
  installWrapped(g, original, wrapFetchWithLlmUsageRecorder(original.bind(globalThis), cachedDeps));
  return true;
}

const DEV_GUARD_FLAG = Symbol.for("sumora.devFetchGuard");
/**
 * 開発サーバだけ: globalThis.fetch に「素の fetch（nativeFetch）を入れられたら rebuild で包み直す」見張りを付ける。
 * 包み直しは rebuild の中で globalThis.fetch に代入する（見張りは素の fetch 以外の代入はそのまま受ける＝Next の patch-fetch 等も今までどおり）。
 */
export function installDevFetchGuard(nativeFetch: FetchLike, rebuild: () => void, env: Record<string, string | undefined> = process.env): boolean {
  if (env.NODE_ENV === "production" || env.VERCEL || env.VERCEL_ENV || env.VERCEL_URL || env.AWS_LAMBDA_FUNCTION_NAME) return false;
  if ((env.LLM_DEV_FETCH_GUARD ?? "").trim().toLowerCase() === "off") return false;
  const g = globalThis as unknown as Record<symbol, unknown>;
  if (g[DEV_GUARD_FLAG]) return true;
  const desc = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  if (desc && desc.configurable === false) return false;
  let current = (globalThis as unknown as { fetch: FetchLike }).fetch;
  let rebuilding = false;
  Object.defineProperty(globalThis, "fetch", {
    configurable: true, enumerable: desc?.enumerable ?? true,
    get: () => current,
    set: (v: FetchLike) => {
      current = v;
      if (v === nativeFetch && !rebuilding) {
        rebuilding = true;
        try {
          rebuild();
          console.warn("[llm-usage-recorder] 開発サーバで fetch が素の fetch に戻されたので、その場で包み直しました（使用量の記録・絵文字の片割れ除去・別クラウド）");
        } catch (e) {
          console.warn("[llm-usage-recorder] 包み直しに失敗:", e instanceof Error ? e.message : e);
        } finally { rebuilding = false; }
      }
    },
  });
  g[DEV_GUARD_FLAG] = true;
  return true;
}

/**
 * 開発サーバだけ: 記録の包みが通り道から外れていたら（Next の resetFetch）、instrumentation と同じ順（絵文字の片割れ除去→記録→別クラウド）で包み直す。
 * 本番（NODE_ENV=production）・instrumentation を通っていない手元のスクリプト（tsx）では何もしない。探りは10秒に1回まで。
 * Claude を呼ぶ入口（ブレイン・返信生成・AIX）の最初で await する
 */
let lastChainCheck = 0;
export async function ensureLlmFetchChainInDev(): Promise<"ok" | "reinstalled" | "skipped"> {
  if (process.env.NODE_ENV === "production") return "skipped";
  if (!(globalThis as unknown as Record<symbol, unknown>)[CHAIN_INSTALLED_FLAG]) return "skipped";
  const t = Date.now();
  if (t - lastChainCheck < 10_000) return "skipped";
  lastChainCheck = t;
  let ok = false;
  try {
    const r = await globalThis.fetch(`http://${LLM_CHAIN_PROBE_HOST}/`, { cache: "no-store", signal: AbortSignal.timeout(1500) });
    ok = r.headers.get(LLM_CHAIN_PROBE_HEADER) === "recorder";
  } catch { ok = false; }
  if (ok) return "ok";
  console.warn("[llm-usage-recorder] 開発サーバで fetch の包みが外れていたので包み直します（使用量の記録・絵文字の片割れ除去・別クラウド）");
  try {
    const [{ installLlmFetchSanitizer, wrapFetchWithLlmSanitizer }, { installAltProvider, ALT_INNER_BOX }] = await Promise.all([import("./llm-request-sanitize"), import("./llm-alt-provider")]);
    const box = (globalThis.fetch as unknown as Record<symbol, unknown>)[ALT_INNER_BOX] as { fn: FetchLike } | undefined;
    if (box && typeof box.fn === "function") {
      // 別クラウドの包みが一番外にいる（その包みは willRouteAlt で自分だけ包み直した）→ 本番と同じ順になるよう、その**内側**に差し込む
      //   （外側に足すと、別クラウドに回った呼び出しを記録の包みと別クラウドの記録で2行にしてしまう）
      const inner = wrapFetchWithLlmSanitizer(box.fn);
      const deps = await buildRecorderDeps();
      if (deps) altRecorder = deps;
      box.fn = deps ? wrapFetchWithLlmUsageRecorder(inner, deps) : wrapFetchStripSumoraMarks(inner);
    } else {
      installLlmFetchSanitizer();
      await installLlmUsageRecorder();
      installAltProvider();
    }
  } catch (e) {
    console.warn("[llm-usage-recorder] 包み直しに失敗:", e instanceof Error ? e.message : e);
  }
  return "reinstalled";
}
