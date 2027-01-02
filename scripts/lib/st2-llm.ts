// scripts/lib/st2-llm.ts — 第2の竹内の台本が LLM を呼ぶ共通の1か所（台帳 #1639・統括役 01/01 02:4x「関所は ③ の中だけでなく、
//   第2の竹内の台本が LLM を呼ぶ共通の1か所に置いてください…どの台本からも、関所を通らずに DeepSeek へ行けない形にしてください」）
//
//   2027-01-01 作業員W2。第2の竹内の番（お客様の会話の番）を送る台本は、LLM をここの st2Send だけで呼ぶ。
//   試験 scripts/lib/__tests__/st2-send-gate.test.ts が、第2の竹内の番を扱う台本（st2-*.ts と st2 の部品を読む台本）に DeepSeek の直の呼び出しが無い事を見る。
//   順（どれも送る前・LLM は最後の1つだけ）:
//     1. 送り先をモデルの名前で決める（分からない名前＝止める）
//     2. 番ごとの関所（st2-send-gate.gateSt2Job: この番が出せない＝呼ばない・手本は出せない物だけ抜く）
//     3. 先を見ない門（st2-move-predict.assertPriorOnly: 手本はこの番より前の記録だけ・#1639 ア の条件1）
//     4. 文を組む（台本の render に、関所を通った手本だけを渡す）
//     5. 送る文の関所（st2-send-gate.st2TextBlockReason: system と user そのものをもう一度見る。render が関所の前の手本を使っても、ここで止まる）
//     6. 送る（送り先の道。DeepSeek＝st2DeepseekCall（callDeepSeekRead）・OpenAI＝st2OpenaiCall（③）・どちらも上限の額は1つ ST2_BUDGET（③b）・道が無い送り先＝止める）
//   --dry の見込みは st2Plan（1〜5 だけ）を使う＝見込みと本番で同じ物を数える
//   2027-01-02 作業員W1（#2235 ブレイン v2・統括役 01/02「考えあり: st2Send の口に effort（任意の1欄）を足す。v1 は渡さない＝1字も変わらない」）:
//     effort を渡した呼び出しだけ、DeepSeek は考えありの道（その深さで1回・読めなければ low でもう1回）。先を見ない門は手本の答えの時刻（knownAt＝v2 の近い番だけが持つ）も見る。
//     使ったトークン（入力・うちキャッシュ・出力）も上限の数えに足す（任意の欄＝前の形の上限も読める）
import { assertPriorOnly } from "./st2-move-predict";
import { gateSt2Job, st2ProviderOf, st2TextBlockReason, type St2GateDrop, type St2GateMask, type St2GateTurn, type St2Provider } from "./st2-send-gate";
import type { OpenAIRequestParts, ProviderProfile } from "../../app/lib/provider-profile";
import type { AltUsageInput } from "../../app/lib/llm-usage-recorder";

export type St2SendReq<T> = { system: string; user: string; model: string; maxTokens: number; timeoutMs: number; action: string; parse: (text: string) => T | null; /** 考えの深さ（任意・v2 だけ渡す。渡さない呼び出し＝v1 は前と同じ道） */ effort?: string };
/** 送り先の道（関所を通った文だけを受け取る） */
export type St2Transport = <T>(r: St2SendReq<T>) => Promise<T | null>;
export type St2Transports = Partial<Record<St2Provider, St2Transport>>;

// ③ OpenAI の道（2027-01-01 作業員W2・統括役 01/01 1時台 案3「1晩目は金420 を flash と Luna で（約$0.42）」・3時台「次の順（--dry の数え → ③ OpenAI の道）」）:
//   使い方は表（app/lib/provider-profile.ts）の係 conductor＝名札 ST2_OPENAI_ROUTE（11/24 竹内さん: GPT は性質に合わせた使い方を表で徹底）。鍵と行き先は readProviderTarget。
//   記録は llm_usage_logs（recordAltUsage・action は台本の名札＝DeepSeek の道と同じ・1回ずつ）。
//   読み直しは1回: つながらない（0）・429・5xx・空や読めない答え（200）。ほかの 4xx は同じ要求では通らない＝読み直さない。
//   上限の額（budget.maxUsd・台本の --max-usd）に届いたら呼ばない＝null（台本の「続けて読めない」で止まり、それまでの答えは残る）。
//   鍵・表・単価の誤りは呼ぶ前に投げる（黙って送らない）
/** OpenAI の道の名札（使い方の表の係 conductor・前置きのキャッシュの鍵は sumora-conductor_st2） */
export const ST2_OPENAI_ROUTE = "conductor_st2";
/** この回の上限の額の既定（$）。台本の --max-usd で替える（0.05〜3）。係が渡す EXAM_MAX_USD があれば小さい方（st2CapUsdOf・③b） */
export const ST2_MAX_USD = 1;
export type St2Budget = { maxUsd: number; spentUsd: number; calls: number; over: number; /** 使ったトークン（入力の全部・うち前置きのキャッシュに当たった物・出力）。任意 */ inTok?: number; cacheTok?: number; outTok?: number };
/** 本物の道の上限と数え（送り先によらず1つ・台本が呼ぶ前に maxUsd を決め、終わりに spentUsd を出す） */
export const ST2_BUDGET: St2Budget = { maxUsd: ST2_MAX_USD, spentUsd: 0, calls: 0, over: 0 };
// ③b（2027-01-01 作業員W2・統括役 01/01 4時台「③b の2つの穴の直し（--cap-usd と --max-usd の小さい方・DeepSeek の道も同じ上限 ST2_BUDGET で数える）も、そのまま作ってください」）:
//   係（exam-conductor の cmd）は依頼の --cap-usd を EXAM_MAX_USD として台本に渡す（晩の上限に数える額）。台本が --max-usd しか見ないと、数える額と止める額が別になる
//   ＝小さい方で止める（scripts/lib/grasp-reread.ts の rereadCapOf と同じ形）。--max-usd の読みは前と1字も同じ（数でない・0 は既定・0.05〜3 に抑える）
/** この回の上限の額: --max-usd（前と同じ読み）と EXAM_MAX_USD（数で 0 より大きい時だけ）の小さい方 */
export function st2CapUsdOf(argRaw: string | undefined, envRaw: string | undefined): number {
  const cap = Math.min(3, Math.max(0.05, Number(argRaw ?? ST2_MAX_USD) || ST2_MAX_USD));
  const e = Number(envRaw); // 無い・数でない（NaN）・空や空白（0）・0 以下は見ない（NaN > 0 は偽・Infinity は cap のまま）
  return e > 0 ? Math.min(cap, e) : cap;
}
type St2FetchRes = { ok: boolean; status: number; json: () => Promise<unknown> };
/** OpenAI の道の部品（試験は差し替える・本物は st2OpenaiRealDeps） */
export type St2OpenaiDeps = {
  target: { endpoint: string; apiKey: string } | null;
  profile: ProviderProfile | null;
  requestOf: (p: ProviderProfile, o: { routeName: string | null; maxTokens?: number | null }) => OpenAIRequestParts;
  priced: (model: string) => boolean;
  usdOf: (model: string, u: { inUncached: number; cached: number; out: number }) => number;
  record: (x: AltUsageInput) => void;
  fetch: (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<St2FetchRes>;
  sleep: (ms: number) => Promise<void>;
};
type St2OpenaiBody = { choices?: Array<{ message?: { content?: string | null } }>; usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } };
const safeParseOf = <T>(parse: (t: string) => T | null, text: string): T | null => { try { return parse(text); } catch { return null; } };

/** OpenAI に1つの番を送る（関所を通った system と user だけを受け取る・st2Send の中から呼ぶ） */
export async function st2OpenaiCall<T>(r: St2SendReq<T>, d: St2OpenaiDeps, budget: St2Budget): Promise<T | null> {
  if (!d.target) throw new Error("OpenAI の鍵（OPENAI_API_KEY）が無い＝第2の竹内の OpenAI の回は回さない");
  if (!d.profile) throw new Error(`使い方の表に無い名札・版: ${ST2_OPENAI_ROUTE}（OPENAI_PROFILE_CONDUCTOR の版を確かめる）`);
  if (!d.priced(r.model)) throw new Error(`単価の分からないモデル: ${r.model}（app/lib/llm-price.ts の表に無い）`);
  const rq = d.requestOf(d.profile, { routeName: ST2_OPENAI_ROUTE, maxTokens: r.maxTokens });
  const body = JSON.stringify({
    model: r.model,
    messages: [{ role: "system", content: r.system }, { role: "user", content: r.user }],
    [rq.maxField]: rq.maxTokens ?? 4096,
    ...(rq.sendTemperature ? { temperature: 0 } : {}),
    ...(rq.reasoningEffort ? { reasoning_effort: rq.reasoningEffort } : {}),
    ...(rq.promptCacheKey ? { prompt_cache_key: rq.promptCacheKey } : {}),
    ...(rq.promptCacheRetention ? { prompt_cache_retention: rq.promptCacheRetention } : {}),
    ...(rq.verbosity ? { verbosity: rq.verbosity } : {}),
    ...(rq.jsonObject ? { response_format: { type: "json_object" } } : {}),
  });
  const key = d.target.apiKey.charCodeAt(0) === 0xfeff ? d.target.apiKey.slice(1) : d.target.apiKey;
  const timeoutMs = rq.totalMs ?? r.timeoutMs;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (budget.spentUsd >= budget.maxUsd) { budget.over++; return null; }
    const t0 = Date.now();
    let status = 0, err: string | null = null, text = "";
    let u = { in: 0, cached: 0, out: 0 };
    try {
      const res = await d.fetch(d.target.endpoint, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(timeoutMs) });
      status = res.status;
      if (!res.ok) err = `http_${res.status}`;
      else {
        const j = ((await res.json()) ?? {}) as St2OpenaiBody;
        text = String(j.choices?.[0]?.message?.content ?? "");
        const us = j.usage ?? {};
        u = { in: us.prompt_tokens ?? 0, cached: us.prompt_tokens_details?.cached_tokens ?? 0, out: us.completion_tokens ?? 0 };
        if (!text.trim()) err = "empty";
      }
    } catch (e) { err = e instanceof Error ? e.name : "error"; }
    const inUncached = Math.max(0, u.in - u.cached);
    budget.calls++;
    budget.spentUsd += d.usdOf(r.model, { inUncached, cached: u.cached, out: u.out });
    budget.inTok = (budget.inTok ?? 0) + u.in; budget.cacheTok = (budget.cacheTok ?? 0) + u.cached; budget.outTok = (budget.outTok ?? 0) + u.out;
    d.record({ model: r.model, action: r.action, conversationId: null, usage: { input_tokens: inUncached, output_tokens: u.out, cache_read_input_tokens: u.cached }, status, errorType: err, durationMs: Date.now() - t0, sysHead: r.system.slice(0, 200), sysKeyFull: null, maxTokens: rq.maxTokens });
    const v = err ? null : safeParseOf(r.parse, text);
    if (v != null) return v;
    const again = status === 0 || status === 429 || status >= 500 || status === 200;
    if (!again) return null;
    if (attempt === 0 && status !== 200) await d.sleep(5000);
  }
  return null;
}

let st2OpenaiDepsOnce: Promise<St2OpenaiDeps> | null = null;
/** 本物の部品（呼ぶ時に1回だけ読み込む＝--dry と試験では読まない） */
function st2OpenaiRealDeps(): Promise<St2OpenaiDeps> {
  if (!st2OpenaiDepsOnce) {
    st2OpenaiDepsOnce = (async (): Promise<St2OpenaiDeps> => {
      const { readProviderTarget } = await import("../../app/lib/llm-alt-provider");
      const { profileFor, openaiRequestOf } = await import("../../app/lib/provider-profile");
      const { recordAltUsage } = await import("../../app/lib/llm-usage-recorder");
      const { altPriceOf, altUsageUsd } = await import("../../app/lib/llm-price");
      const t = readProviderTarget(process.env, "openai");
      return {
        target: t ? { endpoint: t.endpoint, apiKey: t.apiKey } : null,
        profile: profileFor("openai", ST2_OPENAI_ROUTE),
        requestOf: (p, o) => openaiRequestOf(p, o),
        priced: (m) => !!altPriceOf(m),
        usdOf: (m, x) => altUsageUsd({ model: m, input_uncached: x.inUncached, cache_read: x.cached, output_tokens: x.out }),
        record: (x) => recordAltUsage(x),
        fetch: (url, init) => fetch(url, init),
        sleep: (ms) => new Promise<void>((ok) => setTimeout(ok, ms)),
      };
    })();
  }
  return st2OpenaiDepsOnce;
}

/** 本物の道。呼ぶ時に読み込む（--dry と試験では読まない）。上限の額は送り先によらず ST2_BUDGET（台本が決める・③b） */
export const ST2_REAL_TRANSPORTS: St2Transports = {
  deepseek: async <T>(r: St2SendReq<T>): Promise<T | null> => st2DeepseekCall(r, await st2DeepseekRealDeps(), ST2_BUDGET),
  openai: async <T>(r: St2SendReq<T>): Promise<T | null> => st2OpenaiCall(r, await st2OpenaiRealDeps(), ST2_BUDGET),
};

// ③b DeepSeek の道も同じ上限の額で数える（前は呼ぶ数で上が決まるだけ＝係の EXAM_MAX_USD を数えるだけで止めなかった）。
//   額は callDeepSeekRead が返す attempts（1回目と読み直し・中で llm_usage_logs に1行ずつ）の使用量から、記録の行と同じ式（不一致＝cacheMiss か input−cacheHit）で数える。
//   上限は呼ぶ前に見る（読み直しは callDeepSeekRead の中＝上限を越えるのは多くて読み直しの1回分）。app のコード（vision-alt-provider）は触らない。
//   本物の部品はこの下（本物の道の後・st2Plan の前）に置く＝試験 st2-send-gate の「DeepSeek を呼ぶのは本物の道の1か所だけ」の場所の決まりのまま
type St2DeepseekAttempt = { res: { usage: { input: number; output: number; cacheHit: number; cacheMiss: number }; model: string } | null };
type St2DeepseekReadOpts = { model: string; maxTokens: number; timeoutMs: number; action: string; effort?: string };
/** DeepSeek の道の部品（試験は差し替える・本物は st2DeepseekRealDeps）。read の値は台本の parse の値（呼ぶ側で T に戻す） */
export type St2DeepseekDeps = {
  read: (system: string, user: string, o: St2DeepseekReadOpts, parse: (text: string) => unknown) => Promise<{ value: unknown; attempts: ReadonlyArray<St2DeepseekAttempt> }>;
  usdOf: (model: string, u: { inUncached: number; cached: number; out: number }) => number;
};
/** DeepSeek に1つの番を送る（関所を通った system と user だけを受け取る・st2Send の中から呼ぶ） */
export async function st2DeepseekCall<T>(r: St2SendReq<T>, d: St2DeepseekDeps, budget: St2Budget): Promise<T | null> {
  if (budget.spentUsd >= budget.maxUsd) { budget.over++; return null; }
  const out = await d.read(r.system, r.user, { model: r.model, maxTokens: r.maxTokens, timeoutMs: r.timeoutMs, action: r.action, ...(r.effort ? { effort: r.effort } : {}) }, r.parse);
  for (const a of out.attempts) {
    budget.calls++;
    const u = a.res?.usage;
    if (u) {
      budget.spentUsd += d.usdOf(a.res?.model || r.model, { inUncached: u.cacheMiss || Math.max(0, u.input - u.cacheHit), cached: u.cacheHit, out: u.output });
      budget.inTok = (budget.inTok ?? 0) + u.input; budget.cacheTok = (budget.cacheTok ?? 0) + u.cacheHit; budget.outTok = (budget.outTok ?? 0) + u.output;
    }
  }
  return (out.value ?? null) as T | null;
}
/** 中の記録の1行のうち、上限の数えに使う所（callDeepSeek の onAutoUsage の形） */
export type St2AutoUsage = { model: string; usage: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } };
/** 考えありの道の1回（本物は callDeepSeek・試験は差し替え）。空の返事（考えだけで上限まで使った）は null だが、払った数は onUsage に来る */
export type St2EffortCall = (effort: string, onUsage: (x: St2AutoUsage) => void) => Promise<(NonNullable<St2DeepseekAttempt["res"]> & { text: string }) | null>;
/**
 * 2027-01-02 W1（#2235 ブレイン v2・統括役「effort high・maxTokens 4000 前後・切れたら low でもう1回」）: 考えありの道の読み（effort を渡した呼び出しだけ）。
 *   その深さで1回 → 読めない（長くて切れた・空・形の崩れ）なら浅く（low）してもう1回（low を渡した時は1回だけ）。
 *   本文が空の返事も払っている＝onUsage の数を attempts に残す（st2DeepseekCall が上限の額に数える・前は null の回を数えなかった）
 */
export async function st2EffortRead(call: St2EffortCall, effort: string, parse: (text: string) => unknown): Promise<{ value: unknown; attempts: St2DeepseekAttempt[] }> {
  const attempts: St2DeepseekAttempt[] = [];
  for (const e of effort === "low" ? ["low"] : [effort, "low"]) {
    const held: St2AutoUsage[] = [];
    const res = await call(e, (x) => { held.push(x); });
    const u = held[0]?.usage;
    attempts.push({ res: res ?? (u ? { usage: { input: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), output: u.output_tokens ?? 0, cacheHit: u.cache_read_input_tokens ?? 0, cacheMiss: u.input_tokens ?? 0 }, model: held[0].model } : null) });
    const value = res ? safeParseOf(parse, res.text) : null;
    if (value != null) return { value, attempts };
  }
  return { value: null, attempts };
}
let st2DeepseekDepsOnce: Promise<St2DeepseekDeps> | null = null;
/** 本物の部品（呼ぶ時に1回だけ読み込む＝--dry と試験では読まない） */
function st2DeepseekRealDeps(): Promise<St2DeepseekDeps> {
  if (!st2DeepseekDepsOnce) {
    st2DeepseekDepsOnce = (async (): Promise<St2DeepseekDeps> => {
      const { callDeepSeekRead, callDeepSeek } = await import("../../app/lib/vision-alt-provider");
      const { altUsageUsd } = await import("../../app/lib/llm-price");
      const { recordAltUsageAuto } = await import("../../app/lib/llm-usage-recorder");
      return {
        // 2027-01-02 W1（#2235 ブレイン v2）: 考えの深さ（effort）を渡した時だけ考えありの道（callDeepSeek・温度は送らない・読みと読み直しは st2EffortRead）。
        //   渡さない呼び出し（v1）は前と同じ callDeepSeekRead。中の記録は onAutoUsage で受けてここで1回ずつ残す（onAutoUsage を渡すと callDeepSeek は自分では残さない）
        read: (system, user, o, parse) => {
          if (!o.effort) return callDeepSeekRead(system, user, o, parse);
          return st2EffortRead((effort, onUsage) => callDeepSeek(system, user, { model: o.model, maxTokens: o.maxTokens, timeoutMs: o.timeoutMs, effort, action: o.action,
            onAutoUsage: (x) => { onUsage(x); try { recordAltUsageAuto(x); } catch { /* 記録の失敗で止めない */ } } }), o.effort, parse);
        },
        // 額は記録の行と同じ今の時刻で数える（DeepSeek は混雑の時間は2倍・llm-price.isDeepseekPeakAt）
        usdOf: (m, x) => altUsageUsd({ model: m, input_uncached: x.inUncached, cache_read: x.cached, output_tokens: x.out, created_at: new Date().toISOString() }),
      };
    })();
  }
  return st2DeepseekDepsOnce;
}

/** 手本の答えの時刻（v2 の近い番＝竹内さんの送信の時刻だけが持つ。問題の手本（v1）は持たない＝前と同じ見方） */
const knownAtOf = (e: unknown): string | null => { const k = (e as { knownAt?: unknown } | null)?.knownAt; return typeof k === "string" ? k : null; };

export type St2PlanIn<P> = { model: string; system: string; render: (p: P, ex: ReadonlyArray<P>) => string; mask: St2GateMask };
export type St2Plan<P> =
  | { status: "ready"; to: St2Provider; user: string; ex: P[]; dropped: St2GateDrop[] }
  | { status: "blocked"; to: St2Provider; why: string; dropped: St2GateDrop[] };

/** 送る前の全部（送り先・番の関所・先を見ない門・文を組む・送る文の関所）。LLM は呼ばない */
export function st2Plan<P extends St2GateTurn & { at: string }>(job: { p: P; ex: ReadonlyArray<P> }, o: St2PlanIn<P>): St2Plan<P> {
  const to = st2ProviderOf(o.model);
  if (!to) throw new Error(`送り先の分からないモデル: ${o.model}（第2の竹内の関所は deepseek-* と gpt-* だけを通す）`);
  const g = gateSt2Job(job, to, o.mask);
  if (!g.send) return { status: "blocked", to, why: g.why, dropped: g.dropped };
  assertPriorOnly(g.p, g.ex.map((e) => ({ at: e.at, id: e.id, knownAt: knownAtOf(e) })));
  const user = o.render(g.p, g.ex);
  const tw = st2TextBlockReason(o.system, to) ?? st2TextBlockReason(user, to);
  if (tw) return { status: "blocked", to, why: tw, dropped: [...g.dropped, { id: g.p.id, role: "この番", why: tw }] };
  return { status: "ready", to, user, ex: g.ex, dropped: g.dropped };
}

export type St2SendOut<T, P> =
  | { status: "sent"; to: St2Provider; value: T | null; ex: P[]; dropped: St2GateDrop[] }
  | { status: "blocked"; to: St2Provider; why: string; dropped: St2GateDrop[] };

/** 第2の竹内の番を LLM に送る唯一の口。関所で止まった時は送らずに訳を返す */
export async function st2Send<P extends St2GateTurn & { at: string }, T>(
  job: { p: P; ex: ReadonlyArray<P> },
  o: St2PlanIn<P> & { parse: (text: string) => T | null; maxTokens: number; timeoutMs: number; action: string; effort?: string },
  transports: St2Transports = ST2_REAL_TRANSPORTS,
): Promise<St2SendOut<T, P>> {
  const plan = st2Plan(job, o);
  if (plan.status === "blocked") return plan;
  const tr = transports[plan.to];
  if (!tr) throw new Error(`第2の竹内の ${plan.to} の道が無い（渡された道の表に ${plan.to} が無い）`);
  const value = await tr<T>({ system: o.system, user: plan.user, model: o.model, maxTokens: o.maxTokens, timeoutMs: o.timeoutMs, action: o.action, parse: o.parse, ...(o.effort ? { effort: o.effort } : {}) });
  return { status: "sent", to: plan.to, value, ex: plan.ex, dropped: plan.dropped };
}
