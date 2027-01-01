// app/lib/__tests__/brain-shadow-openai.test.ts — 段上げの候補だけ影の比べを本番と同じ OpenAI で（台帳 #2185・竹内さんの決め 1986c79e・2027-01-01 作業員W1）
//   実行: npx tsx app/lib/__tests__/brain-shadow-openai.test.ts（--env-file を付けない＝fetch は全部差し替え・LLM も本番の DB も呼ばない・DB の宛先は偽の http://supabase.test）
//   確かめる事:
//     ① 決まり（純関数）: provider openai の数え・朝の言い方・段上げの候補の段・選び方と分け方・上限 $2・今日の数え（OpenAI の行が無い日は今と同じ）・朝の1行と赤
//     ② 入れ物: provider "openai" の時だけ __brainShadowOpenai が数えを返す（本番・試験・DeepSeek の影・Claude の影は null）
//     ③ 記録の出口の壊す試し: 影でない時は Claude の行が1字も変わらない／OpenAI の対の流れは Claude を呼ばずに止め、見送りを残す／DB の読みと待ちを足さない（同期・静的）
//     ④ 包みの壊す試し: 影の外は今まで通り／OpenAI の対の流れの別クラウドの行は名札 ":bshadow" と額を数える／見送りが決まった後の呼び出しは送らない
//     ⑤ 配線（静的）: 回しの分け方・行の書き方・朝の1行・試験の関所・置き場・印の許し
//   作り文だけ（お客様の文は使わない）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as alt from "../llm-alt-provider";
import { runWithSwitchStage, brainShadowOpenaiNow, brainShadowDeepseekNow, stagedOn, STAGE_OFF, STAGED_SWITCHES, type SwitchStageCtx, type BrainShadowOaNote } from "../switch-stage";
import { parseStage } from "../rollout";
import { wrapFetchWithLlmUsageRecorder, shadowOaTapRow, shadowOaClaudeStop, shadowOaUsageNote, SHADOW_OA_ACTION_SUFFIX, recordAltUsageChecked, LLM_ACTION_HEADER, LLM_CONVERSATION_HEADER, LLM_CUTOFF_HEADER, type LlmUsageRow } from "../llm-usage-recorder";
import {
  providerOfRow, shadowVerdictOf, shadowMorningLine, claudeConfirmStateOf, claudeConfirmPick, shadowStageUpStage, pickShadowOpenaiTarget, shadowSplitOpenai,
  shadowOpenaiDailyCap, shadowOpenaiBudgetStop, shadowTodaySums, shadowOpenaiMorningLine, shadowOpenaiSkipError, SHADOW_OA_SKIP_PREFIX, SHADOW_OPENAI_PAIR_EST_USD,
  SHADOW_OPENAI_SWITCH, SHADOW_OA_RED_DAYS, type ShadowTarget, type ShadowVerdict, type ShadowTodayRow,
} from "../brain-shadow";
import { shadowGate } from "../../../scripts/lib/exam-shadow-gate";
import { FLOW_PLACEMENT } from "../../../scripts/lib/flow-placement";

const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

let passed = 0, failed = 0;
async function it(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function ok(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
const eq = (a: unknown, b: unknown, msg: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

const CONV = "c-oa-test-1";
const ctxOf = (shadow?: Record<string, unknown>): SwitchStageCtx => ({ conversationId: CONV, overrides: [], loadedAt: 0, fellBack: false, ...(shadow ? { shadow } : {}) } as unknown as SwitchStageCtx);
const oaCtx = (note?: BrainShadowOaNote) => ctxOf({ readOnly: true, preflight: false, provider: "openai", ...(note ? { oa: note } : {}) });
const dsCtx = () => ctxOf({ readOnly: true, preflight: false, provider: "deepseek", names: [] });
const claudeShadowCtx = () => ctxOf({ readOnly: true, preflight: false, provider: null });
const newNote = (): BrainShadowOaNote => ({ usd: 0, calls: 0, claudeSkip: null });
const T = (switch_name: string, target_mark: string | null, priority = 2): ShadowTarget => ({ switch_name, stage: "on", priority, max_per_day: 10, target_mark });
const NOW = Date.parse("2027-01-01T03:00:00Z");
const iso = (hoursAgo: number) => new Date(NOW - hoursAgo * 3600e3).toISOString();

// ── 偽の宛先（全部ここで返す・外には出ない）──────────────────────────────
const FAKE_DB = "http://supabase.test";
const seen = { anthropic: 0, deepseek: 0, openai: 0, usage: [] as Array<Record<string, unknown>> };
const stub = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
  if (url.startsWith(FAKE_DB)) {
    if (url.includes("/rest/v1/llm_usage_logs") && String(init?.method ?? "GET").toUpperCase() === "POST") {
      try { const b = JSON.parse(String(init?.body ?? "null")); for (const r of Array.isArray(b) ? b : [b]) seen.usage.push(r); } catch { /* 形の違う物は数えない */ }
      return new Response(null, { status: 201 });
    }
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  }
  if (url.includes("api.deepseek.com")) {
    seen.deepseek++;
    return new Response(JSON.stringify({ id: "ds-1", choices: [{ message: { content: "{\"reply_mode\":\"aix\"}" }, finish_reason: "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 100, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 1000 } }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (url.includes("api.openai.com")) { seen.openai++; return new Response("{}", { status: 500 }); }
  if (url.includes("api.anthropic.com")) {
    seen.anthropic++;
    return new Response(JSON.stringify({ id: "m", model: "claude-sonnet-5-5", content: [{ type: "text", text: "Claude" }], usage: { input_tokens: 10, output_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } });
  }
  return new Response("{}", { status: 200 });
}) as typeof fetch;
const resetSeen = () => { seen.anthropic = 0; seen.deepseek = 0; seen.openai = 0; seen.usage.length = 0; };
const claudeReq = (action: string): [string, RequestInit] => ["https://api.anthropic.com/v1/messages", {
  method: "POST", headers: { "content-type": "application/json", [LLM_ACTION_HEADER]: action, [LLM_CONVERSATION_HEADER]: CONV, [LLM_CUTOFF_HEADER]: "all" }, // 本番の入口と同じく時刻の線の印（all＝全部渡してよい）を付ける
  body: JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 50, system: "あなたはブレインです（作り文）。", messages: [{ role: "user", content: "[お客様] 梅田の1Kで探しています（作り文）" }] }),
}];
async function waitFor(cond: () => boolean, ms = 4000): Promise<boolean> {
  const t0 = Date.now();
  while (!cond() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 20));
  return cond();
}

async function main() {
  const guard = setTimeout(() => { console.log("✗ 全体の時間切れ"); process.exit(1); }, 90_000);
  guard.unref?.();

  // ═══ ① 決まり（純関数）═══════════════════════════════════════════
  await it("① provider: openai は openai（大文字・空白も）・deepseek はそのまま・ほか（null・claude・空）は claude（古い行は今まで通り）", () => {
    ok(providerOfRow("openai") === "openai" && providerOfRow(" OpenAI ") === "openai", "openai");
    ok(providerOfRow("deepseek") === "deepseek" && providerOfRow("DeepSeek") === "deepseek", "deepseek");
    ok(providerOfRow(null) === "claude" && providerOfRow(undefined) === "claude" && providerOfRow("") === "claude" && providerOfRow("claude") === "claude" && providerOfRow("gpt") === "claude", "claude");
  });
  await it("① 判定は直しと provider の組ごと: 同じ直しの openai と deepseek を混ぜない", () => {
    const rows = [
      ...[1, 2, 3].map((h) => ({ switch_name: "X", differs: true, outcome: "closer", created_at: iso(h), provider: "deepseek" })),
      ...[4, 5, 6].map((h) => ({ switch_name: "X", differs: true, outcome: "farther", created_at: iso(h), provider: "openai" })),
      { switch_name: "X", differs: true, outcome: "closer", created_at: iso(7), provider: null },
    ];
    const v = shadowVerdictOf(rows, NOW);
    const ds = v.find((x) => x.provider === "deepseek"), oa = v.find((x) => x.provider === "openai"), cl = v.find((x) => x.provider === "claude");
    ok(v.length === 3 && ds?.verdict === "promote" && oa?.verdict === "stop" && cl?.n === 1, JSON.stringify(v));
  });
  await it("① 朝の言い方: openai は「本番と同じ OpenAI で off と on」・Claude の確かめは要らない（本番のモデル）・DeepSeek と Claude の言い方は今まで通り", () => {
    const base = { switch_name: "X", n: 5, differs: 4, closer: 3, farther: 0, same: 1, verdict: "promote" as const, why: "近づいた 3・遠のいた 0（段上げの候補）" };
    const lo = shadowMorningLine({ ...base, provider: "openai" }, null), ld = shadowMorningLine({ ...base, provider: "deepseek" }, null), lc = shadowMorningLine({ ...base, provider: "claude" }, null);
    ok(lo.includes("本番と同じ OpenAI で off と on") && !lo.includes("Claude の確かめ"), lo);
    ok(ld.includes("DeepSeek で off と on") && ld.includes("Claude の確かめ待ち"), ld);
    ok(lc.includes("本番の Claude の off と比べ") && !lc.includes("Claude の確かめ"), lc);
    ok(claudeConfirmStateOf({ verdict: "promote", provider: "openai" }, null) === "none" && claudeConfirmStateOf({ verdict: "promote", provider: "deepseek" }, null) === "wait", "確かめの状態");
    const picks = claudeConfirmPick([{ switch_name: "X", provider: "openai", differs: true, outcome: "closer", question_id: "q1", created_at: iso(1) }, { switch_name: "X", provider: "deepseek", differs: true, outcome: "closer", question_id: "q2", created_at: iso(2) }], "X");
    eq(picks, ["q2"], "Claude の確かめに使う番は DeepSeek の行だけ");
  });
  await it("① 段上げの候補の段: 一部 on（yuma・pct:N）だけ。off・all（on・pct:100）・読めない段は外す", () => {
    const st = (s: string | undefined) => shadowStageUpStage(parseStage(s));
    ok(st("yuma") && st("pct:10") && st("pct:50") && st("PCT:99"), "一部 on");
    ok(st("pct:0"), "pct:0 は yuma と同じ読み（rollout.parseStage）");
    ok(!st("off") && !st("all") && !st("on") && !st("pct:100") && !st("garbage") && !st(undefined) && !st(""), "外す段");
    ok(!shadowStageUpStage(null) && !shadowStageUpStage(undefined), "null");
  });
  await it("① 選び方: 段上げの候補で印の出た物・印の名前のある候補を先に・候補の並びのまま。無ければ null", () => {
    const cands = [T("A", null, 1), T("B", "m_b"), T("C", "m_c"), T("D", "m_d")];
    const up = new Set(["A", "C", "D"]);
    eq(pickShadowOpenaiTarget(cands, ["m_c", "m_d"], (n) => up.has(n))?.switch_name, "C", "印の名前のある段上げの候補の先頭");
    eq(pickShadowOpenaiTarget(cands, ["m_b"], (n) => up.has(n))?.switch_name, "A", "名前のある候補が当たらない時は印の名前の無い候補（印が1つでもあれば）");
    ok(pickShadowOpenaiTarget(cands, [], (n) => up.has(n)) === null, "印が無い");
    ok(pickShadowOpenaiTarget(cands, ["m_b"], () => false) === null, "段上げの候補が無い");
  });
  await it("① 分け方: off の時・止めた後・上限の時は ds＝候補そのもの（同じ配列）／on で選べた時は その1本を DeepSeek に重ねない", () => {
    const cands = [T("A", "m_a"), T("B", "m_b")];
    const up = (n: string) => n === "B";
    const off = shadowSplitOpenai(cands, ["m_a", "m_b"], { on: false, isStageUp: up, halted: null, budgetStop: false });
    ok(off.oa === null && off.ds === cands && off.why === null, "off は1字も変わらない（同じ配列）");
    const none = shadowSplitOpenai(cands, ["m_a"], { on: true, isStageUp: up, halted: null, budgetStop: false });
    ok(none.oa === null && none.ds === cands && none.why === null, "段上げの候補の印が無い");
    const halted = shadowSplitOpenai(cands, ["m_b"], { on: true, isStageUp: up, halted: "額を数えられない", budgetStop: false });
    ok(halted.oa === null && halted.ds === cands && /^oa_halted: /.test(String(halted.why)), JSON.stringify(halted.why));
    const cap = shadowSplitOpenai(cands, ["m_b"], { on: true, isStageUp: up, halted: null, budgetStop: true });
    ok(cap.oa === null && cap.ds === cands && cap.why === "oa_daily_cap", "上限");
    const go = shadowSplitOpenai(cands, ["m_a", "m_b"], { on: true, isStageUp: up, halted: null, budgetStop: false });
    ok(go.oa?.switch_name === "B" && go.ds.length === 1 && go.ds[0].switch_name === "A" && go.why === null, JSON.stringify(go));
  });
  await it("① 上限: 既定 $2（読めない・0 は既定）・今日の額＋対1つの見積もり（作れた対の平均・無ければ $0.25）で止める", () => {
    ok(shadowOpenaiDailyCap({}) === 2 && shadowOpenaiDailyCap({ BRAIN_SHADOW_OPENAI_DAILY_USD: "1.5" }) === 1.5 && shadowOpenaiDailyCap({ BRAIN_SHADOW_OPENAI_DAILY_USD: "x" }) === 2 && shadowOpenaiDailyCap({ BRAIN_SHADOW_OPENAI_DAILY_USD: "0" }) === 2, "上限の読み");
    ok(SHADOW_OPENAI_PAIR_EST_USD === 0.25, "見積もり");
    ok(!shadowOpenaiBudgetStop({ oaUsd: 0, oaPairs: 0, oaPairUsd: 0 }, {}), "0");
    ok(!shadowOpenaiBudgetStop({ oaUsd: 1.7, oaPairs: 0, oaPairUsd: 0 }, {}), "1.7＋0.25＝1.95");
    ok(shadowOpenaiBudgetStop({ oaUsd: 1.8, oaPairs: 0, oaPairUsd: 0 }, {}), "1.8＋0.25＞2");
    ok(!shadowOpenaiBudgetStop({ oaUsd: 1.8, oaPairs: 9, oaPairUsd: 0.9 }, {}), "平均 0.1 なら 1.9");
    ok(shadowOpenaiBudgetStop({ oaUsd: 1.95, oaPairs: 9, oaPairUsd: 0.9 }, {}), "2.05");
    ok(shadowOpenaiBudgetStop({ oaUsd: 0.6, oaPairs: 2, oaPairUsd: 0.6 }, { BRAIN_SHADOW_OPENAI_DAILY_USD: "0.8" }), "env の上限");
  });
  await it("① 今日の数え: OpenAI の行が無い日は今と同じ数（usd・count）／OpenAI の額は DeepSeek の上限に入れない・数は入れる／作れた対だけ見積もりに", () => {
    const rows: ShadowTodayRow[] = [];
    const provs = ["deepseek", null, "claude", "deepseek"];
    for (let i = 0; i < 40; i++) rows.push({ switch_name: `S${i % 7}`, usd: i % 5 === 0 ? String((i * 0.0137).toFixed(5)) : i % 3 === 0 ? null : i * 0.0011, provider: provs[i % 4], error: i % 6 === 0 ? "ds_skip: x" : null });
    // 前の todayState の数え（そのまま写す）
    const oldCount = new Map<string, number>(); let oldUsd = 0;
    for (const r of rows) { oldUsd += Number(r.usd ?? 0); oldCount.set(r.switch_name, (oldCount.get(r.switch_name) ?? 0) + 1); }
    const s = shadowTodaySums(rows);
    ok(s.usd === oldUsd && JSON.stringify([...s.count]) === JSON.stringify([...oldCount]) && s.oaUsd === 0 && s.oaPairs === 0, `今と同じ ${s.usd} ${oldUsd}`);
    const withOa = shadowTodaySums([...rows,
      { switch_name: "S1", usd: 0.2, provider: "openai", error: null },
      { switch_name: "S1", usd: "0.1", provider: "openai", error: "見送り: 本番の振り分けが Claude（brain_full）" },
      { switch_name: "S2", usd: 0, provider: "openai", error: null },
      { switch_name: "S2", usd: 0.3, provider: "OpenAI", error: null },
    ]);
    ok(withOa.usd === oldUsd, "DeepSeek の額は OpenAI の行で変わらない");
    ok(Math.abs(withOa.oaUsd - 0.6) < 1e-9 && withOa.oaPairs === 2 && Math.abs(withOa.oaPairUsd - 0.5) < 1e-9, JSON.stringify(withOa));
    ok(withOa.count.get("S1") === (oldCount.get("S1") ?? 0) + 2 && withOa.count.get("S2") === (oldCount.get("S2") ?? 0) + 2, "対象ごとの数は provider を問わない（max_per_day は今と同じ意味）");
  });
  await it("① 朝の1行: off で行が無い時は出さない・on で行が無い時は 0 の1行・作った 0 で見送りが続けば 🔴・失敗だけの 0 も赤・2日より前と provider の違う行は数えない", () => {
    ok(shadowOpenaiMorningLine([], NOW, { on: false }) === null, "off・行なし");
    const zero = shadowOpenaiMorningLine([], NOW, { on: true });
    ok(!!zero && zero.includes("作った 0・Claude 回りで見送り 0") && !zero.includes("🔴"), String(zero));
    const skip = (h: number) => ({ created_at: iso(h), error: shadowOpenaiSkipError("本番の振り分けが Claude（brain_full）") });
    const red = shadowOpenaiMorningLine([skip(1), skip(30)], NOW, { on: true });
    ok(!!red && red.startsWith("- 🔴 ") && red.includes("作った 0・Claude 回りで見送り 2") && red.includes("見送りが続いている"), String(red));
    const fine = shadowOpenaiMorningLine([skip(1), { created_at: iso(2), error: null }, { created_at: iso(3), error: "timeout" }], NOW, { on: true });
    ok(!!fine && !fine.includes("🔴") && fine.includes("作った 1・Claude 回りで見送り 1・失敗 1"), String(fine));
    const failOnly = shadowOpenaiMorningLine([{ created_at: iso(2), error: "oa_no_usage" }], NOW, { on: true });
    ok(!!failOnly && failOnly.startsWith("- 🔴 ") && failOnly.includes("失敗が続いている"), String(failOnly));
    const old = shadowOpenaiMorningLine([skip(SHADOW_OA_RED_DAYS * 24 + 1)], NOW, { on: false });
    ok(old === null, "2日より前は数えない（off なら出さない）");
    const mixed = shadowOpenaiMorningLine([{ created_at: iso(1), error: null, provider: "deepseek" }, { created_at: iso(1), error: null, provider: null }], NOW, { on: false });
    ok(mixed === null, "provider のある行は openai だけ（null＝古い Claude の行も入れない）");
    const offRows = shadowOpenaiMorningLine([{ created_at: iso(1), error: null }], NOW, { on: false });
    ok(!!offRows && offRows.includes("（スイッチ off）"), String(offRows));
  });
  await it("① 見送りの error: 頭は「見送り:」・200字まで", () => {
    const e = shadowOpenaiSkipError("本番の振り分けが Claude（brain_fresh）");
    ok(e === "見送り: 本番の振り分けが Claude（brain_fresh）" && e.startsWith(SHADOW_OA_SKIP_PREFIX), e);
    ok(shadowOpenaiSkipError("あ".repeat(500)).length === 200, "200字");
  });

  // ═══ ② 入れ物 ═══════════════════════════════════════════════════
  await it("② 名簿: BRAIN_SHADOW_OPENAI_STAGE_UP は既定 off（段で読む）・表の行で on／off", () => {
    ok(SHADOW_OPENAI_SWITCH === "BRAIN_SHADOW_OPENAI_STAGE_UP", "名前");
    ok(STAGED_SWITCHES.find((s) => s.name === SHADOW_OPENAI_SWITCH)?.defaultStage.kind === "off", "名簿の既定 off");
    ok(runWithSwitchStage(ctxOf(), () => stagedOn(SHADOW_OPENAI_SWITCH, {}, STAGE_OFF)) === false, "表に無い＝off");
    const on = { ...ctxOf(), overrides: [{ switch_name: SHADOW_OPENAI_SWITCH, stage: "all" }] } as SwitchStageCtx;
    ok(runWithSwitchStage(on, () => stagedOn(SHADOW_OPENAI_SWITCH, {}, STAGE_OFF)) === true, "表の all＝on");
  });
  await it("② __brainShadowOpenai: 本番（入れ物の外）・入れ物だけ・DeepSeek の影・Claude の影は null／openai の時だけ数え（渡した物をそのまま）", () => {
    ok(brainShadowOpenaiNow() === null, "入れ物の外");
    ok(runWithSwitchStage(ctxOf(), () => brainShadowOpenaiNow()) === null, "影でない入れ物");
    ok(runWithSwitchStage(dsCtx(), () => brainShadowOpenaiNow()) === null, "DeepSeek の影");
    ok(runWithSwitchStage(claudeShadowCtx(), () => brainShadowOpenaiNow()) === null, "Claude の影");
    const n = newNote();
    ok(runWithSwitchStage(oaCtx(n), () => brainShadowOpenaiNow()) === n, "渡した数えをそのまま（off と on で1つを分け合う）");
    eq(runWithSwitchStage(oaCtx(), () => brainShadowOpenaiNow()), { usd: 0, calls: 0, claudeSkip: null }, "無ければ作る");
    ok((globalThis as { __brainShadowOpenai?: unknown }).__brainShadowOpenai === brainShadowOpenaiNow, "globalThis の口");
    ok(runWithSwitchStage(oaCtx(newNote()), () => brainShadowDeepseekNow()) === null, "OpenAI の対は DeepSeek の影の道を通らない（振り分けは本番のまま）");
    ok(runWithSwitchStage(oaCtx(n), () => shadowOaUsageNote()) === n && shadowOaUsageNote() === null, "記録の出口からも同じ数えが見える");
  });

  // ═══ ③ 記録の出口（llm-usage-recorder）の壊す試し ═════════════════════════
  type FetchLike = Parameters<typeof wrapFetchWithLlmUsageRecorder>[0];
  async function recOnce(ctx: SwitchStageCtx | null, action = "brain_full"): Promise<{ rows: LlmUsageRow[]; inner: number; threw: string }> {
    const rows: LlmUsageRow[] = []; const pending: Promise<unknown>[] = []; let inner = 0; let threw = "";
    const fake: FetchLike = async () => { inner++; return new Response(JSON.stringify({ id: "m", model: "claude-sonnet-5-5", content: [{ type: "text", text: "x" }], usage: { input_tokens: 100, output_tokens: 7, cache_read_input_tokens: 20 } }), { status: 200, headers: { "content-type": "application/json", "request-id": "req_x" } }); };
    const f = wrapFetchWithLlmUsageRecorder(fake, { insert: async (r) => { rows.push(r); }, keepAlive: (p) => { pending.push(p); }, route: () => "/api/x", env: "test", now: () => 1000 });
    const go = async () => { try { const [u, i] = claudeReq(action); const r = await f(u, i); await r.text(); } catch (e) { threw = e instanceof Error ? e.message : String(e); } };
    if (ctx) await runWithSwitchStage(ctx, go); else await go();
    await Promise.all(pending);
    return { rows, inner, threw };
  }
  await it("③ 影でない時は Claude の行が1字も変わらない（入れ物の外・影でない入れ物・DeepSeek の影・Claude の影）", async () => {
    const base = await recOnce(null);
    ok(base.rows.length === 1 && base.inner === 1 && !base.threw, JSON.stringify({ n: base.rows.length, inner: base.inner, threw: base.threw }));
    for (const [name, c] of [["影でない入れ物", ctxOf()], ["DeepSeek の影", dsCtx()], ["Claude の影", claudeShadowCtx()]] as const) {
      const r = await recOnce(c);
      ok(r.inner === 1 && !r.threw && JSON.stringify(r.rows) === JSON.stringify(base.rows), `${name}: ${JSON.stringify(r.rows)} ≠ ${JSON.stringify(base.rows)}`);
    }
    ok(base.rows[0].action === "brain_full", String(base.rows[0].action));
  });
  await it("③ OpenAI の対の流れ: Claude を呼ばない（中の fetch 0・行 0）・見送りの訳（最初の名札）を数えに残す", async () => {
    const n = newNote();
    const r = await recOnce(oaCtx(n), "brain_fresh");
    ok(r.inner === 0 && r.rows.length === 0, `Claude に出た: ${JSON.stringify({ inner: r.inner, rows: r.rows.length })}`);
    ok(/OpenAI の影は Claude を呼ばない（見送り）/.test(r.threw), r.threw);
    ok(n.claudeSkip === "本番の振り分けが Claude（brain_fresh）", String(n.claudeSkip));
    const r2 = await recOnce(oaCtx(n), "brain_full");
    ok(r2.inner === 0 && n.claudeSkip === "本番の振り分けが Claude（brain_fresh）", "2回目も止める・訳は最初の名札のまま");
  });
  await it("③ 名札の付け方（shadowOaTapRow）: 影でない時は同じ物を返す・openai の時だけ \":bshadow\"＋額・二重に付けない・#670 の :shadow はそのまま・名札なしは unknown", () => {
    const row = { model: "gpt-6.2-sol", input_uncached: 10_000, cache_read: 20_000, output_tokens: 1_000, action: "brain_fresh" } as unknown as LlmUsageRow;
    ok(shadowOaTapRow(row) === row, "入れ物の外");
    ok(runWithSwitchStage(dsCtx(), () => shadowOaTapRow(row)) === row && runWithSwitchStage(claudeShadowCtx(), () => shadowOaTapRow(row)) === row, "ほかの影");
    const n = newNote();
    const t = runWithSwitchStage(oaCtx(n), () => shadowOaTapRow(row));
    ok(t !== row && t.action === "brain_fresh:bshadow" && row.action === "brain_fresh", "元の行は変えない・名札だけ");
    ok(n.calls === 1 && Math.abs(n.usd - (10_000 * 2 + 20_000 * 0.1 + 1_000 * 10) / 1e6) < 1e-12, JSON.stringify(n));
    const again = runWithSwitchStage(oaCtx(n), () => shadowOaTapRow(t));
    ok(again === t && again.action === "brain_fresh:bshadow" && n.calls === 2, "二重に付けない（額は足す）");
    const s670 = { ...row, action: "brain_fresh:shadow" } as LlmUsageRow;
    ok(runWithSwitchStage(oaCtx(n), () => shadowOaTapRow(s670)) === s670, "#670 の :shadow はそのまま");
    const nul = runWithSwitchStage(oaCtx(newNote()), () => shadowOaTapRow({ ...row, action: null } as unknown as LlmUsageRow));
    ok(nul.action === "unknown:bshadow", String(nul.action));
    ok(SHADOW_OA_ACTION_SUFFIX === alt.BRAIN_SHADOW_ACTION_SUFFIX, "DeepSeek の影と同じ名札の字");
  });
  await it("③ DB の読みと待ちを足さない: 2つの口は同期（Promise を返さない）・足した部品と2か所の差し込みに await・DB・時計・fetch が無い", () => {
    const n = newNote();
    const a = runWithSwitchStage(oaCtx(n), () => shadowOaClaudeStop("x"));
    const b = runWithSwitchStage(oaCtx(n), () => shadowOaTapRow({ model: "gpt-6-luna", action: "a" } as unknown as LlmUsageRow));
    ok(typeof a === "string" && !(b instanceof Promise) && shadowOaClaudeStop("x") === null, "同期");
    const rec = src("app/lib/llm-usage-recorder.ts");
    const i0 = rec.indexOf("── 2027-01-01 作業員W1（台帳 #2185"), i1 = rec.indexOf("export type RecorderDeps");
    ok(i0 > 0 && i1 > i0, "部品の場所");
    const block = rec.slice(i0, i1);
    ok(!/\bawait\b|\basync\b|\.from\(|setTimeout|setInterval|fetch\(|import\(|new Promise/.test(block.replace(/^\s*\/\/.*$/gm, "")), "足した部品に待ち・DB・fetch が無い");
    ok(/\n {4}const oaStop = shadowOaClaudeStop\(marks\.action\);\r?\n {4}if \(oaStop\) throw new Error\(oaStop\);/.test(rec), "Claude の出口の2行（同期）");
    ok(/\nfunction altUsageRow\(r: AltRecorder, input: AltUsageInput\): LlmUsageRow \{/.test(rec) && /return shadowOaTapRow\(\{/.test(rec), "別クラウドの行は同期のまま");
    ok(!/await shadowOa/.test(rec), "await しない");
    const ap = src("app/lib/llm-alt-provider.ts");
    ok(/\nfunction shadowOaSkipNow\(\): string \| null \{\r?\n {2}try \{ return \(globalThis as/.test(ap) && /const oaSkip = shadowOaSkipNow\(\);\r?\n {4}if \(oaSkip\) throw new Error/.test(ap) && !/await shadowOaSkipNow/.test(ap), "包みの入口の2行（同期）");
  });

  // ═══ ④ 包み（llm-alt-provider）＋記録の出口を本番と同じ順でつないだ壊す試し ═════════════════
  process.env.NEXT_PUBLIC_SUPABASE_URL = FAKE_DB; // 偽の DB の宛先（別クラウドの行の書き込みは stub が受ける）
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon";
  process.env.DEEPSEEK_API_KEY = "dummy";
  const claudeRows: LlmUsageRow[] = [];
  globalThis.fetch = wrapFetchWithLlmUsageRecorder(stub as unknown as FetchLike, { insert: async (r) => { claudeRows.push(r); }, keepAlive: () => { /* 待たない */ }, route: () => null, env: "test" }) as unknown as typeof fetch;
  // 本番と同じ形: 主の相手は DeepSeek・回すのは書き手だけ（ブレインの名札は Claude の道＝影の対では見送りになる番の作り）
  alt.installAltProvider({ LLM_ALT_PROVIDER: "deepseek", LLM_ALT_ACTIONS: "reply_generate", DEEPSEEK_API_KEY: "dummy", LLM_ALT_FALLBACK: "on" });
  ok(alt.altProviderInstalledAnywhere(), "包みの印");
  const send = (action: string) => { const [u, i] = claudeReq(action); return globalThis.fetch(u, i); };

  await it("④ 影の外は今まで通り: ブレインの名札は Claude（行の名札はそのまま）・書き手は DeepSeek（行の名札に :bshadow が付かない）", async () => {
    resetSeen(); claudeRows.length = 0;
    await (await send("brain_full")).text();
    ok(seen.anthropic === 1 && seen.deepseek === 0, JSON.stringify(seen));
    ok(await waitFor(() => claudeRows.length === 1) && claudeRows[0].action === "brain_full", JSON.stringify(claudeRows.map((r) => r.action)));
    await (await send("reply_generate")).text();
    ok(seen.deepseek === 1 && seen.anthropic === 1, JSON.stringify(seen));
    ok(await waitFor(() => seen.usage.some((r) => String(r.action ?? "").startsWith("reply_generate"))), "別クラウドの行が届く");
    const acts = seen.usage.map((r) => String(r.action));
    ok(acts.includes("reply_generate") && !acts.some((a) => a.endsWith(":bshadow")), JSON.stringify(acts));
  });
  await it("④ OpenAI の対の流れ: 本番の振り分け（DeepSeek）はそのまま送り、行は :bshadow・額と数を入れ物に／Claude に出る番は止めて見送り／その後は何も送らない", async () => {
    resetSeen(); claudeRows.length = 0;
    const n = newNote();
    await runWithSwitchStage(oaCtx(n), async () => { await (await send("reply_generate")).text(); });
    ok(seen.deepseek === 1 && seen.anthropic === 0, JSON.stringify(seen));
    ok(await waitFor(() => n.calls >= 1 && seen.usage.length >= 1), `数え ${JSON.stringify(n)} 行 ${seen.usage.length}`);
    ok(seen.usage.every((r) => String(r.action) === "reply_generate:bshadow") && n.usd > 0 && n.claudeSkip === null, `${JSON.stringify(seen.usage.map((r) => r.action))} ${JSON.stringify(n)}`);
    let threw = "";
    await runWithSwitchStage(oaCtx(n), async () => { try { await send("brain_full"); } catch (e) { threw = e instanceof Error ? e.message : String(e); } });
    ok(seen.anthropic === 0 && claudeRows.length === 0 && /見送り/.test(threw) && n.claudeSkip === "本番の振り分けが Claude（brain_full）", `${threw} ${JSON.stringify(seen)} ${JSON.stringify(n)}`);
    const ds0 = seen.deepseek; let threw2 = "";
    await runWithSwitchStage(oaCtx(n), async () => { try { await send("reply_generate"); } catch (e) { threw2 = e instanceof Error ? e.message : String(e); } });
    ok(seen.deepseek === ds0 && /残りの呼び出しは送らない/.test(threw2), `見送りの後に送った: ${threw2} ${JSON.stringify(seen)}`);
    // 別の対（新しい数え）は止まらない＝見送りは対ごと
    const n2 = newNote();
    await runWithSwitchStage(oaCtx(n2), async () => { await (await send("reply_generate")).text(); });
    ok(seen.deepseek === ds0 + 1 && n2.claudeSkip === null, JSON.stringify(seen));
    // 影の外はその後も今まで通り
    await (await send("brain_full")).text();
    ok(seen.anthropic === 1, JSON.stringify(seen));
  });
  await it("④ 記録の口（recordAltUsageChecked）でも同じ1行: 影の外は名札そのまま・OpenAI の対の流れだけ :bshadow", async () => {
    resetSeen();
    const input = { model: "gpt-6.2-sol", action: "aix_desk_consult", conversationId: CONV, usage: { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0 }, status: 200, errorType: null, durationMs: 5, sysHead: null, sysKeyFull: null, maxTokens: 100 };
    const okOut = await recordAltUsageChecked(input);
    const n = newNote();
    const okIn = await runWithSwitchStage(oaCtx(n), () => recordAltUsageChecked(input));
    ok(okOut && okIn, `書けた ${okOut} ${okIn}`);
    const mine = seen.usage.filter((r) => String(r.action ?? "").startsWith("aix_desk_consult")); // 前の試しの遅れて届く行は数えない
    eq(mine.map((r) => String(r.action)), ["aix_desk_consult", "aix_desk_consult:bshadow"], "名札");
    const strip = (r: Record<string, unknown>) => { const { action: _a, ...rest } = r; void _a; return rest; };
    ok(JSON.stringify(strip(mine[0])) === JSON.stringify(strip(mine[1])), "名札のほかは同じ行");
    ok(n.calls === 1 && Math.abs(n.usd - (1000 * 2 + 100 * 10) / 1e6) < 1e-12, JSON.stringify(n));
  });

  // ═══ ⑤ 配線（静的・コードを読む）═════════════════════════════════════
  await it("⑤ 回し（brain-shadow-server）: スイッチの読み・multi と DeepSeek の時だけ・分け方の後の候補で DeepSeek を選ぶ・入れ物・行・今日の数え", () => {
    const s = src("app/lib/brain-shadow-server.ts");
    ok(/export const brainShadowOpenaiStageUpOn = \(\) => stagedOn\("BRAIN_SHADOW_OPENAI_STAGE_UP", process\.env, STAGE_OFF\);/.test(s), "スイッチの読み");
    ok(/const oaOn = !!multi && ds && runWithSwitchStage\(base, \(\) => brainShadowOpenaiStageUpOn\(\)\);/.test(s), "multi と DeepSeek の時だけ");
    ok(/shadowStageUpStage\(parseStage\(base\.overrides\.find\(\(r\) => r\.switch_name === name\)\?\.stage\)\)/.test(s), "段上げの候補は本番の表の段");
    ok(/const oaSplit = shadowSplitOpenai\(candidates, hitMarks, \{ on: oaOn, isStageUp, halted: oaHaltedWhy, budgetStop: oaOn && shadowOpenaiBudgetStop\(st\) \}\);\r?\n\s+const dsCands = oaSplit\.ds;/.test(s), "分け方");
    ok(/pickShadowTargetByMarks\(dsCands, hitMarks\)/.test(s) && /pickShadowTargetsByMarks\(dsCands, hitMarks,/.test(s) && /pickStarvedExtra\(dsCands, hitMarks,/.test(s), "DeepSeek の選び方は分けた後の候補");
    ok(!/pickShadowTargetByMarks\(candidates|pickShadowTargetsByMarks\(candidates|pickStarvedExtra\(candidates/.test(s), "候補そのものを直に選ぶ所が残っていない");
    const ctxLit = /ctxOf\(\{ readOnly: true, preflight: false, provider: "openai", oa: note \}, stage, t\.switch_name\)/;
    ok(ctxLit.test(s), "OpenAI の対の入れ物（readOnly・provider openai・名前の伏せは渡さない）");
    ok(/insert\(\[row, \.\.\.extraOut, \.\.\.\(oaRow \? \[oaRow\] : \[\]\)\]\)/.test(s), "行は1回の insert で一緒に");
    ok(/select\("switch_name, usd, provider, error"\)/.test(s) && /return shadowTodaySums\(/.test(s) && /if \(shadowBudgetStop\(st\.usd\)\)/.test(s), "今日の数え・DeepSeek の上限は OpenAI を除いた額");
    ok(/r\.error = shadowOpenaiSkipError\(note\.claudeSkip\)/.test(s) && /"oa_no_usage"/.test(s) && /"oa_unpriced"/.test(s) && /provider: "openai", marked: true/.test(s), "見送り・止め・行の形");
    ok(/r\.differs = shadowDiffersOf\(actionCodeOf\(off\), actionCodeOf\(on\), false\);/.test(s), "違ったかは今と同じ符号");
  });
  await it("⑤ 朝の1行（採点）: provider=openai の行だけ軽く読む（500行まで）・null の時は足さない・採点の列は今と同じ口", () => {
    const s = src("app/lib/brain-shadow-score-server.ts");
    ok(/\.eq\("provider", "openai"\)/.test(s) && /\.limit\(500\)/.test(s) && /shadowOpenaiMorningLine\(/.test(s) && /if \(oaLine\) lines\.push\(oaLine\);/.test(s), "朝の1行");
    ok(/stagedOn\("BRAIN_SHADOW_OPENAI_STAGE_UP", process\.env, STAGE_OFF\)/.test(s), "スイッチの読み");
    ok(/\.is\("scored_at", null\)\.eq\("marked", true\)/.test(s), "採点は provider を問わない（marked と on_action の口のまま）");
  });
  await it("⑤ 試験の関所: openai の promote は claude と同じ（本番のモデルの効き）・DeepSeek だけの promote は今まで通り Claude の確かめを通す", () => {
    const v = (provider: ShadowVerdict["provider"]): ShadowVerdict => ({ switch_name: "X", provider, n: 5, differs: 4, closer: 3, farther: 0, same: 1, verdict: "promote", why: "近づいた 3・遠のいた 0" });
    const oa = shadowGate({ switches: ["X"], verdicts: [v("openai")], finalClaude: true });
    ok(oa.block && !oa.line.includes("Claude の確かめは通す"), oa.line);
    const ds = shadowGate({ switches: ["X"], verdicts: [v("deepseek")], finalClaude: true });
    ok(!ds.block && ds.line.includes("Claude の確かめは通す"), ds.line);
    const cl = shadowGate({ switches: ["X"], verdicts: [v("claude")], finalClaude: true });
    ok(cl.block, cl.line);
  });
  await it("⑤ 置き場と印の許し: 流れの表は「物差しと試験」・印の許し（MARK_EXEMPT）に訳つき", () => {
    ok(FLOW_PLACEMENT[SHADOW_OPENAI_SWITCH] === "next", String(FLOW_PLACEMENT[SHADOW_OPENAI_SWITCH]));
    ok(/\n {2}BRAIN_SHADOW_OPENAI_STAGE_UP: "影の比べの送り先だけ/.test(src("scripts/audit-switch-marks.ts")), "MARK_EXEMPT");
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}
main().catch((e) => { console.log("✗ 例外:", e instanceof Error ? e.message : String(e)); process.exitCode = 1; });
