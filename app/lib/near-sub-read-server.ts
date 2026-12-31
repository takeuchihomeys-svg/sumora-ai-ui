// app/lib/near-sub-read-server.ts — #1890 B（今の番の細かい状態の速い読み手・NEAR_SUB_READ・既定 off・記録だけ）の裏の1本。決まりは near-sub-read.ts
//   呼ぶ所は conductor-near-opinion-server（入口の意見の先読みの中・伏せた状況の文ができた所）だけ。待たない（waitUntil＝影の記録と同じ形）。
//   呼び出しは夜の 2b と同じ口（Anthropic 宛ての fetch＝llm-alt-provider の包み→予算の表の light 係＝gpt-6-luna）。新しく直には呼ばない。
//   書くのは provider_shadow_logs の1行（action=classify_near_substate・欄の JSON・本文なし）。llm_usage_logs の行は包みが付ける。
import { waitUntil } from "@vercel/functions";
import {
  NEAR_SUB_ACTION, NEAR_SUB_CLAUDE_MODEL, NEAR_SUB_MAX_TOKENS, NEAR_SUB_MODEL, NEAR_SUB_TIMEOUT_MS, NEAR_SUB_LOG_TAG,
  nearSubReadOn, nearSubDailyCapUsd, nearSubInputOf, nearSubStopWhy, parseNearSubAnswer, nearSubOutputOf, jstDayStartIso, type NearSubGate,
} from "./near-sub-read";

/** 同じ番を2回読まない（ブレインが同じ番で何度か回る・実体ごと10分） */
const DUP_MS = 10 * 60_000;
const seen = new Map<string, number>();
/** この名札の今日の $ の控え（5分・控えの後に使った分は足す） */
const MINE_CACHE_MS = 5 * 60_000;
let mine: { at: number; day: string; usd: number } | null = null;
let mineAdd = 0;

export type NearSubStart = { conversationId: string; turnAt: string; situationV2: string; customerTurn: string; startedAtMs: number };
export type NearSubShadowRow = { conversation_id: string | null; action: string; model: string; output: string; usd: number; ms: number; ok: boolean; error: string | null; sentAtMs?: number };
/** 外の物（試験で作り物に替える）。既定は本番の部品（nearSubDeps） */
export type NearSubDeps = {
  env: Record<string, string | undefined>;
  now: () => number;
  fetch: typeof fetch;
  log: (line: string) => void;
  /** 段（ALS の入れ物の中で読む） */
  on: () => boolean;
  inShadow: () => boolean;
  hasKeys: () => boolean;
  altProvider: () => string | null;
  budget: () => Promise<NearSubGate["budget"]>;
  mineTodayUsd: (nowMs: number) => Promise<number | null>;
  decision: () => Promise<NearSubGate["decision"]>;
  marks: (action: string, conversationId: string) => Record<string, string>;
  usdOf: (body: unknown, model: string) => number;
  record: (row: NearSubShadowRow) => Promise<void>;
  noteSpend: (usd: number) => void;
};

async function mineTodayUsdDb(nowMs: number): Promise<number | null> {
  const day = jstDayStartIso(nowMs);
  if (mine && mine.day === day && nowMs - mine.at < MINE_CACHE_MS) return mine.usd + mineAdd;
  try {
    const [{ supabase }, { readRowsUpTo }] = await Promise.all([import("./supabase-server"), import("./read-all-rows")]);
    // 2026-12-28 統括役（晩の束の上限の見張り）: .limit(5000) は PostgREST の 1000行で黙って切れる＝1000行ずつ読む（readRowsUpTo・並びは時刻と id で固定）
    const { data, error } = await readRowsUpTo<{ usd: number | string | null }>((a, b, paged) => {
      const q = supabase.from("provider_shadow_logs").select("usd").eq("action", NEAR_SUB_ACTION).gte("created_at", day);
      return (paged ? q.order("created_at", { ascending: true }).order("id", { ascending: true }) : q).range(a, b);
    }, 5000);
    if (error) return null;
    const usd = (data ?? []).reduce((a, r) => a + Number(r.usd ?? 0), 0);
    mine = { at: nowMs, day, usd }; mineAdd = 0;
    return usd;
  } catch { return null; }
}

/** 本番の部品（import は呼んだ時だけ） */
export async function nearSubDeps(): Promise<NearSubDeps> {
  const [{ brainShadowNow }, alt, { budgetDecisionFor, httpRouteNow }, { supabase }, ps, { shadowUsageOf, shadowUsdOf }, { altPriceOf }, { sumoraLlmMarks }] = await Promise.all([
    import("./switch-stage"), import("./llm-alt-provider"), import("./llm-budget-route-server"), import("./supabase-server"), import("./provider-shadow-server"),
    import("./provider-shadow"), import("./llm-price"), import("./llm-usage-recorder"),
  ]);
  const env = process.env;
  return {
    env, now: () => Date.now(), fetch: (input, init) => fetch(input, init), log: (s) => console.log(s),
    on: () => nearSubReadOn(env),
    inShadow: () => !!brainShadowNow(),
    hasKeys: () => !!String(env.ANTHROPIC_API_KEY ?? "").trim() && !!alt.readProviderTarget(env, "openai"),
    altProvider: () => { const cfg = alt.readAltConfig(env); return cfg && alt.shouldRouteAlt(cfg, NEAR_SUB_ACTION) ? String(alt.targetConfigFor(cfg, NEAR_SUB_ACTION).provider) : null; },
    budget: () => ps.shadowBudgetNow(),
    mineTodayUsd: mineTodayUsdDb,
    decision: async () => { try { return await budgetDecisionFor(supabase, NEAR_SUB_ACTION, Date.now(), env, { httpRoute: await httpRouteNow(), claudeModel: NEAR_SUB_CLAUDE_MODEL }); } catch { return null; } },
    marks: sumoraLlmMarks,
    usdOf: (body, model) => shadowUsdOf(shadowUsageOf(body), altPriceOf(model)),
    record: (row) => ps.recordShadow(row),
    noteSpend: (usd) => { mineAdd += Math.max(0, usd); ps.noteShadowSpend(usd); },
  };
}

/** 裏で始める（待たない・失敗しても本番は止めない） */
export function startNearSubRead(o: NearSubStart): void {
  const job = nearSubDeps().then((d) => runNearSubRead(o, d)).catch((e) => { console.warn(JSON.stringify({ tag: NEAR_SUB_LOG_TAG, conversationId: o.conversationId, skip: "error", why: e instanceof Error ? e.message.slice(0, 80) : "?" })); });
  try { waitUntil(job); } catch { /* Vercel の外 */ }
}

/** 1回の読み（止めの門→呼ぶ→記録）。答えは "called"（呼んだ）か止めた理由 */
export async function runNearSubRead(o: NearSubStart, d: NearSubDeps): Promise<string> {
  const t0 = d.now();
  const skip = (why: string) => { d.log(JSON.stringify({ tag: NEAR_SUB_LOG_TAG, conversationId: o.conversationId, skip: why })); return why; };
  for (const [k, at] of seen) if (t0 - at > DUP_MS) seen.delete(k);
  const dupKey = `${o.conversationId}|${o.turnAt}`;
  if (seen.has(dupKey)) return skip("dup");
  seen.set(dupKey, t0);
  const input = nearSubInputOf(o.situationV2);
  if (input.stop !== null) return skip(input.stop);
  // 安い確かめを先に（段・試験・影の入れ物・鍵・振り分け）。読みの要る確かめ（費用の控え・今日の $・予算の振り分け）はその後
  const pre: NearSubGate = { on: d.on(), env: d.env, inShadow: d.inShadow(), hasKeys: d.hasKeys(), altProvider: d.altProvider(), budget: { monthOpenaiUsd: 0 }, mineTodayUsd: 0, capUsd: 1, decision: { route: "openai", model: NEAR_SUB_MODEL, shadow: false } };
  const why0 = nearSubStopWhy(pre);
  if (why0) return skip(why0);
  const [budget, mineUsd, decision] = await Promise.all([d.budget(), d.mineTodayUsd(t0), d.decision()]);
  const why = nearSubStopWhy({ ...pre, budget, mineTodayUsd: mineUsd, capUsd: nearSubDailyCapUsd(d.env), decision });
  if (why) return skip(why);
  const tCall = d.now();
  let answer: { id: string; isNew: boolean } | null = null, err: string | null = null, gotModel: string | null = null, usd = 0;
  try {
    const res = await d.fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: AbortSignal.timeout(NEAR_SUB_TIMEOUT_MS),
      headers: { "Content-Type": "application/json", "x-api-key": d.env.ANTHROPIC_API_KEY ?? "", "anthropic-version": "2023-06-01", ...d.marks(NEAR_SUB_ACTION, o.conversationId) },
      body: JSON.stringify({ model: NEAR_SUB_CLAUDE_MODEL, max_tokens: NEAR_SUB_MAX_TOKENS, system: input.system, messages: [{ role: "user", content: input.user }] }),
    });
    const body = (await res.json().catch(() => null)) as { model?: unknown; content?: Array<{ type?: string; text?: string }> } | null;
    gotModel = typeof body?.model === "string" ? body.model : null;
    if (gotModel) usd = d.usdOf(body, gotModel);
    if (!res.ok) err = `status_${res.status}`;
    else if (!gotModel || !gotModel.startsWith(NEAR_SUB_MODEL)) err = "model"; // gpt-6-luna 以外（Claude に戻った等）は答えを使わない
    else {
      answer = parseNearSubAnswer((body?.content ?? []).filter((b) => b?.type === "text").map((b) => String(b.text ?? "")).join(""));
      if (!answer) err = "parse";
    }
  } catch (e) { err = e instanceof Error && e.name === "TimeoutError" ? "timeout" : "fetch"; }
  const tEnd = d.now();
  d.noteSpend(usd);
  const out = nearSubOutputOf({ answer, customerTurn: o.customerTurn, situationV2: o.situationV2, sinceStartMs: tEnd - o.startedAtMs, callMs: tEnd - tCall });
  d.log(JSON.stringify({ tag: NEAR_SUB_LOG_TAG, conversationId: o.conversationId, id: out.substate.id, net: out.substate.net, err, ms: out.ms, usd: Math.round(usd * 1e6) / 1e6 }));
  const turnMs = Date.parse(o.turnAt);
  // sentAtMs＝今の番のお客様の通の時刻（recordShadow が turn_at をその時刻までの一番新しいお客様の通で埋める＝夜の札の番と結ぶ鍵）
  await d.record({ conversation_id: o.conversationId, action: NEAR_SUB_ACTION, model: gotModel ?? "none", output: JSON.stringify(out), usd, ms: tEnd - tCall, ok: !err && !!answer, error: err, ...(Number.isFinite(turnMs) ? { sentAtMs: turnMs } : {}) });
  return "called";
}
