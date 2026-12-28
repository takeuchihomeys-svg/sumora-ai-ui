// app/lib/__tests__/near-sub-read.test.ts — 今の番の細かい状態の速い読み手（台帳 #1890 B・記録だけ・既定 off・2026-12-28 作業員W2）
//   実行: npx tsx app/lib/__tests__/near-sub-read.test.ts（DB・LLM には繋がない・作り物の部品だけ・値は作り物だけ）
//   統括役の条件 (a)〜(e) を構造で止める:
//     (a) gpt-6-luna が使い方の表（版付き）と予算の表に載る・呼び出しは夜の 2b と同じ口（Anthropic 宛ての fetch＝包み・名札 classify_*＋Haiku の型＝light 係）
//     (b) 後ろで走らせる形は他の影の記録と同じ（waitUntil・待たない・失敗しても本番は止めない）
//     (c) 1日の上限（既定 $0.1・上は $1）・llm_usage_logs の名札（sumoraLlmMarks）
//     (d) 渡すのは maskExamText で伏せた situation_v2 だけ・申込の書類と審査の事情の番は送らない（2b と同じ門＋影の網）
//     (e) DeepSeek には送らない（試験・影の入れ物・DeepSeek に回る設定・gpt-6-luna でない答えは止める／使わない）
//   ほか: 止めの順（安い確かめが先・止めた時は読みも呼びもしない）・答えの欄（#2003 が後で読む形・本文なし）・同じ番は1回
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon";
delete process.env.NEAR_SUB_READ;
delete process.env.NEAR_SUB_READ_DAILY_USD;
delete process.env.LLM_TEST_MODE;
delete process.env.REPLAY_FLOOR_FILE;

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  NEAR_SUB_ACTION, NEAR_SUB_MODEL, NEAR_SUB_CLAUDE_MODEL, NEAR_SUB_MAX_TOKENS, NEAR_SUB_DAILY_USD_DEFAULT, NEAR_SUB_DAILY_USD_MAX, NEAR_SUB_LOG_TAG, NEAR_SUB_IDS, NEAR_SUB_PROGRESS,
  nearSubReadOn, nearSubDailyCapUsd, jstDayStartIso, nearSubSystem, nearSubUserOf, nearSubInputOf, parseNearSubAnswer, nearSubSituationOf, nearSubOutputOf, nearSubStopWhy, type NearSubGate,
} from "../near-sub-read";
import { runNearSubRead, type NearSubDeps, type NearSubShadowRow } from "../near-sub-read-server";
import { budgetRoleOf, BUDGET_ROLE_TABLE } from "../llm-budget-route";
import { profileFor } from "../provider-profile";
import { altPriceOf } from "../llm-price";
import { BATCH_ALT_DEFAULT_ACTIONS, NO_CLAUDE_FALLBACK_ACTIONS, DESK_DEEPSEEK_ACTIONS } from "../llm-alt-provider";
import { stageAt } from "../conductor-focus";
import { REPLY_SCENE_JA } from "../reply-scene";
import { SUBSTATES } from "../apply-route-substate";
import { matchSubstateOf } from "../turn-aims-after";
import { STAGED_SWITCHES } from "../switch-stage";

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n}${info === undefined ? "" : ` → ${JSON.stringify(info).slice(0, 600)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n"); // CRLF の写しでも同じ形で読む

const SCENE = Object.keys(REPLY_SCENE_JA)[0];
const sit = (cust: string, progress = "物件を送った後") => `場面: ${SCENE}\n進み: ${progress}\n直前のこちら: 作り物の送信\nお客様: ${cust}`;

(async () => {
  // ── 段・定数 ──
  t("既定 off・NEAR_SUB_READ=on で on", !nearSubReadOn({}) && nearSubReadOn({ NEAR_SUB_READ: "on" }) && !nearSubReadOn({ NEAR_SUB_READ: "off" }));
  { const s = STAGED_SWITCHES.find((x) => x.name === "NEAR_SUB_READ"); t("名簿に NEAR_SUB_READ（既定 off）", !!s && s.defaultStage.kind === "off" && !s.loadTimeOnly); }
  t("名札は classify_*・Claude の本文のモデルは Haiku の型・答えは 80 トークンまで", NEAR_SUB_ACTION === "classify_near_substate" && /haiku/.test(NEAR_SUB_CLAUDE_MODEL) && NEAR_SUB_MAX_TOKENS === 80 && NEAR_SUB_LOG_TAG === "brain:near-sub");

  // ── (a) 表 ──
  t("(a) 予算の表: この名札＋Haiku の型は light 係", budgetRoleOf(NEAR_SUB_ACTION, { claudeModel: NEAR_SUB_CLAUDE_MODEL }) === "light");
  t("(a) 予算の表の light 係は gpt-6-luna（Claude に戻せる）", BUDGET_ROLE_TABLE.light.model === NEAR_SUB_MODEL && NEAR_SUB_MODEL === "gpt-6-luna" && BUDGET_ROLE_TABLE.light.fallbackToClaude === true);
  t("(a) 使い方の表（版付き）: OpenAI のこの名札は openai-light-v1", profileFor("openai", NEAR_SUB_ACTION, {})?.version === "openai-light-v1");
  t("(a) 値段の表に gpt-6-luna がある（1日の上限を数えられる）", !!altPriceOf(NEAR_SUB_MODEL));
  t("(a) Haiku の型でない時は light 係にならない（呼ぶ時の型を変えると表から外れる）", budgetRoleOf(NEAR_SUB_ACTION, { claudeModel: "claude-sonnet-4-5" }) !== "light");
  t("(e) DeepSeek の名簿（夜の一括・Claude に戻さない・机）に入っていない", !BATCH_ALT_DEFAULT_ACTIONS.includes(NEAR_SUB_ACTION) && !NO_CLAUDE_FALLBACK_ACTIONS.has(NEAR_SUB_ACTION) && !DESK_DEEPSEEK_ACTIONS.has(NEAR_SUB_ACTION));

  // ── 上限・日 ──
  t("(c) 1日の上限: 既定 $0.1・env で下げられる・上は $1・壊れた値は既定", nearSubDailyCapUsd({}) === NEAR_SUB_DAILY_USD_DEFAULT && NEAR_SUB_DAILY_USD_DEFAULT === 0.1 && nearSubDailyCapUsd({ NEAR_SUB_READ_DAILY_USD: "0.05" }) === 0.05
    && nearSubDailyCapUsd({ NEAR_SUB_READ_DAILY_USD: "5" }) === NEAR_SUB_DAILY_USD_MAX && NEAR_SUB_DAILY_USD_MAX === 1 && nearSubDailyCapUsd({ NEAR_SUB_READ_DAILY_USD: "-1" }) === 0.1
    && nearSubDailyCapUsd({ NEAR_SUB_READ_DAILY_USD: "abc" }) === 0.1 && nearSubDailyCapUsd({ NEAR_SUB_READ_DAILY_USD: "0" }) === 0);
  t("JST の日の始まり（UTC 15時の境）", jstDayStartIso(Date.parse("2026-12-28T02:00:00Z")) === "2026-12-27T15:00:00.000Z" && jstDayStartIso(Date.parse("2026-12-28T16:00:00Z")) === "2026-12-28T15:00:00.000Z" && jstDayStartIso(Date.parse("2026-12-28T15:00:00Z")) === "2026-12-28T15:00:00.000Z");

  // ── 一覧の文（夜の 2b と同じ作り） ──
  {
    const sys = nearSubSystem();
    const lines = sys.split("\n").filter((l) => l.startsWith("- "));
    t("一覧の文: 細かい状態の一覧の全部が1行ずつ（順も同じ）", lines.length === SUBSTATES.length && SUBSTATES.every((s, i) => lines[i].startsWith(`- ${s.id}: ${s.label}［`)), { lines: lines.length, subs: SUBSTATES.length });
    t("答えてよい札＝一覧＋none＋new", NEAR_SUB_IDS.size === SUBSTATES.length + 2 && NEAR_SUB_IDS.has("none") && NEAR_SUB_IDS.has("new") && SUBSTATES.every((s) => NEAR_SUB_IDS.has(s.id)));
    t("一覧の文に答えの形（JSON 1行）と none／new の決まり", sys.includes("{\"id\":") && sys.includes("none") && sys.includes("new"));
    t("(d) 今の駅の行は渡さない（先読みの時に駅が無い）・状況の文だけ", nearSubUserOf("x") === "状況:\nx" && !nearSubUserOf("x").includes("今の駅"));
  }

  // ── (d) 送る物と門 ──
  {
    const okIn = nearSubInputOf(sit("分割で払えますか（作り物）"));
    t("(d) ふつうの番は送る（一覧の文と伏せた状況の文）", okIn.stop === null && okIn.system === nearSubSystem() && okIn.user.startsWith("状況:\n場面: ") && okIn.user.includes("分割で払えますか"), okIn.stop);
    const acct = nearSubInputOf(sit("口座番号 1234567 です（作り物）"));
    t("(d) 送る前に伏せる（maskExamText・数字の値は残らない）", acct.stop === null && !acct.user.includes("1234567"), acct.stop === null ? acct.user.slice(-40) : acct.stop);
    t("(d) 空は送らない", nearSubInputOf("").stop === "empty" && nearSubInputOf("   ").stop === "empty" && nearSubInputOf(null).stop === "empty");
    for (const [why, text] of [["申込書", "申込書を送ります（作り物）"], ["本人確認書類", "本人確認書類はどれですか（作り物）"], ["携帯の番号", "090-1234-5678 に電話ください（作り物）"], ["メール", "test@example.com に送ってください（作り物）"], ["生年月日", "生年月日 1990年1月2日（作り物）"]] as const) {
      t(`(d) 申込の書類・個人の値の番は送らない（${why}）`, nearSubInputOf(sit(text)).stop === "application");
    }
    for (const [why, text] of [["借金・破産", "自己破産したことがあります（作り物）"], ["保証人", "保証人がいないです（作り物）"]] as const) {
      t(`(d) 審査の事情の番は送らない（${why}）`, nearSubInputOf(sit(text)).stop === "screening");
    }
    const s = src("app/lib/near-sub-read.ts");
    const body = s.slice(s.indexOf("export function nearSubInputOf"), s.indexOf("/** 答えの1行を読む"));
    const order = ["APPLY_DOCS_RE.test(raw)", "maskExamText(raw, null)", "APPLY_DOCS_RE.test(text)", "screeningSensitiveSignal(", "shadowDsMaskBody(", "if (net.stop) return { stop: \"pii\" }"].map((k) => body.indexOf(k));
    t("(d) 門の順: 申込の書類（生）→伏せ→申込の書類（伏せた後）→審査の事情→影の網（pii）", order.every((i) => i >= 0) && order.every((v, i) => i === 0 || v > order[i - 1]), order);
  }

  // ── 答えの読み・欄 ──
  t("答え: 一覧の id", JSON.stringify(parseNearSubAnswer("{\"id\":\"cost_installment\"}")) === JSON.stringify({ id: "cost_installment", isNew: false }));
  t("答え: new（名前は持たない＝本文を残さない）", JSON.stringify(parseNearSubAnswer("答え {\"id\":\"new\",\"new\":\"作り物の型\"} です")) === JSON.stringify({ id: "new", isNew: true }));
  t("答え: 一覧に無い id・JSON でない・壊れた JSON は null", parseNearSubAnswer("{\"id\":\"zzz\"}") === null && parseNearSubAnswer("わかりません") === null && parseNearSubAnswer("{\"id\":") === null && parseNearSubAnswer(null) === null && parseNearSubAnswer("{\"id\":5}") === null);
  {
    const H = (aixType: string | null, sender = "staff") => ({ sender, text: "作り物", created_at: "2026-12-01T00:00:00Z", aixType });
    const got = new Set([stageAt([H("application_push")]), stageAt([H("meeting_place")]), stageAt([H("viewing_invite")]), stageAt([H("estimate_sheet")]), stageAt([H("property_send")]), stageAt([H(null)]), stageAt([H(null, "customer")])]);
    t("進みの言葉は conductor-focus.stageAt の答えの全部と同じ（7つ）", got.size === NEAR_SUB_PROGRESS.length && NEAR_SUB_PROGRESS.every((p) => got.has(p)), [...got]);
    const f = src("app/lib/conductor-focus.ts");
    const fn = f.slice(f.indexOf("export function stageAt"), f.indexOf("}\n", f.indexOf("export function stageAt")) + 1);
    const lits = new Set([...fn.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((x) => /[぀-ヿ一-鿿]/.test(x)));
    t("（自己点検）stageAt の日本語の言葉の数＝7（増えたらこの試験が止める）", lits.size === 7 && NEAR_SUB_PROGRESS.every((p) => lits.has(p)), [...lits]);
    t("状況の読み: 場面と進み（決まった言葉だけ）", JSON.stringify(nearSubSituationOf(sit("x", "見積書の後"))) === JSON.stringify({ scene: SCENE, progress: "見積書の後" })
      && JSON.stringify(nearSubSituationOf("場面: 作り物\n進み: 作り物")) === JSON.stringify({ scene: null, progress: null }) && JSON.stringify(nearSubSituationOf(null)) === JSON.stringify({ scene: null, progress: null }));
    const out = nearSubOutputOf({ answer: { id: "cost_installment", isNew: false }, customerTurn: "分割で払えますか（作り物）", situationV2: sit("分割で払えますか（作り物）"), sinceStartMs: 1234.4, callMs: -3 });
    t("欄: 形は v・substate（id・new・網 v1 の札）・situation（場面・進み）・ms（since_start・call）", JSON.stringify(Object.keys(out)) === JSON.stringify(["v", "substate", "situation", "ms"]) && out.v === 1 && out.substate.id === "cost_installment" && out.substate.new === false
      && out.substate.net === (matchSubstateOf("分割で払えますか（作り物）", {})?.id ?? null) && out.situation.progress === "物件を送った後" && out.ms.since_start === 1234 && out.ms.call === null, out);
    t("欄に本文を写さない（お客様の言葉・状況の文）", !JSON.stringify(out).includes("作り物") && !JSON.stringify(out).includes("お客様"));
    const outNull = nearSubOutputOf({ answer: null, customerTurn: null, situationV2: null, sinceStartMs: null, callMs: Number.NaN });
    t("欄: 答えなし・空は null", outNull.substate.id === null && outNull.substate.new === false && outNull.substate.net === null && outNull.ms.since_start === null && outNull.ms.call === null);
  }

  // ── 止めの順 ──
  {
    const G: NearSubGate = { on: true, env: {}, inShadow: false, hasKeys: true, altProvider: null, budget: { monthOpenaiUsd: 10, allowanceUsd: 500, stopShare: 0.95 }, mineTodayUsd: 0.01, capUsd: 0.1, decision: { route: "openai", model: "gpt-6-luna", shadow: false } };
    t("止め: 全部そろえば呼んでよい（null）", nearSubStopWhy(G) === null);
    const cases: Array<[string, Partial<NearSubGate>]> = [
      ["off", { on: false }], ["test_mode", { env: { LLM_TEST_MODE: "deepseek-all" } }], ["test_mode", { env: { REPLAY_FLOOR_FILE: "x.json" } }], ["shadow_ctx", { inShadow: true }], ["no_key", { hasKeys: false }],
      ["alt_route", { altProvider: "deepseek" }], ["budget_unread", { budget: null }], ["openai_stop", { budget: { monthOpenaiUsd: 499, allowanceUsd: 500, stopShare: 0.95 } }],
      ["daily_unread", { mineTodayUsd: null }], ["daily_cap", { mineTodayUsd: 0.1 }], ["not_luna", { decision: null }], ["not_luna", { decision: { route: "claude", model: null, shadow: false } }],
      ["not_luna", { decision: { route: "openai", model: "gpt-6.1-terra", shadow: false } }], ["not_luna", { decision: { route: "openai", model: "gpt-6-luna", shadow: true } }],
    ];
    for (const [want, flip] of cases) t(`止め: ${want}（${Object.keys(flip).join(",")}）`, nearSubStopWhy({ ...G, ...flip }) === want, nearSubStopWhy({ ...G, ...flip }));
    t("止め: OpenAI の振り分けに当たる名札（altProvider=openai）は呼んでよい", nearSubStopWhy({ ...G, altProvider: "openai" }) === null);
    t("止め: 上限を env で上げた時（$0.5）は $0.2 でも呼んでよい", nearSubStopWhy({ ...G, mineTodayUsd: 0.2, capUsd: nearSubDailyCapUsd({ NEAR_SUB_READ_DAILY_USD: "0.5" }) }) === null);
    t("止めの順: off が一番先・試験が影の入れ物より先・鍵が振り分けより先", nearSubStopWhy({ ...G, on: false, inShadow: true, hasKeys: false }) === "off" && nearSubStopWhy({ ...G, env: { LLM_TEST_MODE: "x" }, inShadow: true }) === "test_mode" && nearSubStopWhy({ ...G, hasKeys: false, altProvider: "deepseek" }) === "no_key");
  }

  // ── 1回の読み（作り物の部品） ──
  {
    type Rsp = { status?: number; body?: unknown; throws?: Error };
    let turnN = 0;
    const start = (cust = "分割で払えますか（作り物）", s?: string) => {
      turnN++;
      return { conversationId: `00000000-0000-4000-8000-${String(1890 + turnN).padStart(12, "0")}`, turnAt: new Date(Date.parse("2026-12-20T10:00:00Z") + turnN * 60_000).toISOString(), situationV2: s ?? sit(cust), customerTurn: cust, startedAtMs: 1_000 };
    };
    const okBody = (text = "{\"id\":\"cost_installment\"}", model = "gpt-6-luna-2026-01-01") => ({ model, content: [{ type: "text", text }], usage: { input_tokens: 900, output_tokens: 12 } });
    const mk = (rsp: Rsp = { body: okBody() }, o: Partial<NearSubDeps> = {}) => {
      const calls = { fetch: [] as Array<{ url: string; init: RequestInit }>, record: [] as NearSubShadowRow[], spend: [] as number[], logs: [] as string[], budget: 0, mine: 0, decision: 0 };
      let now = 5_000;
      const d: NearSubDeps = {
        env: { ANTHROPIC_API_KEY: "test-key-not-real" },
        now: () => (now += 100),
        fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
          calls.fetch.push({ url: String(url), init: init ?? {} });
          if (rsp.throws) throw rsp.throws;
          return new Response(JSON.stringify(rsp.body ?? null), { status: rsp.status ?? 200, headers: { "content-type": "application/json" } });
        }) as typeof fetch,
        log: (s) => { calls.logs.push(s); },
        on: () => true, inShadow: () => false, hasKeys: () => true, altProvider: () => null,
        budget: async () => { calls.budget++; return { monthOpenaiUsd: 10, allowanceUsd: 500, stopShare: 0.95 }; },
        mineTodayUsd: async () => { calls.mine++; return 0.01; },
        decision: async () => { calls.decision++; return { route: "openai", model: "gpt-6-luna", shadow: false }; },
        marks: (a, c) => ({ "x-test-action": a, "x-test-conversation": c }),
        usdOf: () => 0.0002,
        record: async (row) => { calls.record.push(row); },
        noteSpend: (u) => { calls.spend.push(u); },
        ...o,
      };
      return { d, calls };
    };

    // 呼べた
    {
      const o = start();
      const { d, calls } = mk();
      const r = await runNearSubRead(o, d);
      const f = calls.fetch[0];
      const req = JSON.parse(String(f?.init.body ?? "{}"));
      const hd = (f?.init.headers ?? {}) as Record<string, string>;
      t("呼べた: 答えは called・呼んだのは1回", r === "called" && calls.fetch.length === 1);
      t("(a) 呼び出しは Anthropic 宛ての fetch（包みの口）・名札の印つき・鍵は env", f?.url === "https://api.anthropic.com/v1/messages" && f.init.method === "POST" && hd["x-api-key"] === "test-key-not-real" && hd["x-test-action"] === NEAR_SUB_ACTION && hd["x-test-conversation"] === o.conversationId && hd["anthropic-version"] === "2023-06-01" && !!f.init.signal);
      t("(a) 本文: Haiku の型・80 トークン・一覧の文・伏せた状況の文だけ（1通）", req.model === NEAR_SUB_CLAUDE_MODEL && req.max_tokens === 80 && req.system === nearSubSystem() && Array.isArray(req.messages) && req.messages.length === 1 && req.messages[0].content === nearSubInputOf(o.situationV2).user);
      const row = calls.record[0];
      const out = JSON.parse(row?.output ?? "{}");
      t("記録: provider_shadow_logs の1行（名札・答えのモデル・ok・費用・時間・お客様の通の時刻）", calls.record.length === 1 && row.action === NEAR_SUB_ACTION && row.model.startsWith("gpt-6-luna") && row.ok === true && row.error === null && row.usd === 0.0002 && row.ms === 100 && row.sentAtMs === Date.parse(o.turnAt) && row.conversation_id === o.conversationId, row);
      t("記録の欄: 細かい状態・網の札・状況の読み・時間（#2003 が後で読む形）", out.v === 1 && out.substate.id === "cost_installment" && out.substate.new === false && out.situation.scene === SCENE && out.ms.call === 100 && out.ms.since_start === 4_300, out); // 時計は 100 ずつ: 始め 5,100・呼ぶ前 5,200・答え 5,300（since_start＝5,300−1,000）
      t("(d) 記録に本文を写さない", !row.output.includes("作り物") && !row.output.includes("分割"));
      t("(c) 費用を控えに足す（1日の上限の数え）", calls.spend.length === 1 && calls.spend[0] === 0.0002);
      const lg = JSON.parse(calls.logs[calls.logs.length - 1] ?? "{}");
      t("ログは数と id だけ", lg.tag === NEAR_SUB_LOG_TAG && lg.id === "cost_installment" && lg.err === null && !calls.logs.join("\n").includes("作り物"), lg);
      const again = await runNearSubRead(o, mk().d);
      t("同じ番は2回読まない（dup）", again === "dup");
    }
    // (e) gpt-6-luna でない答え（Claude に戻った）・誤り
    {
      const { d, calls } = mk({ body: okBody("{\"id\":\"cost_installment\"}", "claude-haiku-4-5-20251001") });
      t("(e) 答えのモデルが gpt-6-luna でない時は使わない（err=model・札なし・記録は残す）", await runNearSubRead(start(), d) === "called" && calls.record[0]?.error === "model" && calls.record[0]?.ok === false && JSON.parse(calls.record[0].output).substate.id === null && calls.record[0].model.startsWith("claude"));
    }
    {
      const { d, calls } = mk({ status: 429, body: { error: { type: "rate_limit" } } });
      t("誤り: 状態 429 は status_429（model 無し→none）", await runNearSubRead(start(), d) === "called" && calls.record[0]?.error === "status_429" && calls.record[0].model === "none" && calls.record[0].ok === false);
    }
    {
      const { d, calls } = mk({ body: okBody("わかりません") });
      t("誤り: 一覧の形でない答えは parse", await runNearSubRead(start(), d) === "called" && calls.record[0]?.error === "parse" && calls.record[0].ok === false);
    }
    {
      const te = new Error("timed out"); te.name = "TimeoutError";
      const { d, calls } = mk({ throws: te });
      t("誤り: 時間切れは timeout", await runNearSubRead(start(), d) === "called" && calls.record[0]?.error === "timeout");
      const { d: d2, calls: c2 } = mk({ throws: new Error("net down") });
      t("誤り: 繋がらない時は fetch", await runNearSubRead(start(), d2) === "called" && c2.record[0]?.error === "fetch" && c2.record[0].usd === 0);
    }
    // 止め: 呼ばない・記録しない・読みの要る確かめは安い確かめの後
    {
      const cases: Array<[string, Partial<NearSubDeps>, string | undefined, number]> = [
        ["off", { on: () => false }, undefined, 0],
        ["test_mode", { env: { ANTHROPIC_API_KEY: "k", LLM_TEST_MODE: "deepseek-all" } }, undefined, 0],
        ["shadow_ctx", { inShadow: () => true }, undefined, 0],
        ["no_key", { hasKeys: () => false }, undefined, 0],
        ["alt_route", { altProvider: () => "deepseek" }, undefined, 0],
        ["budget_unread", { budget: async () => null }, undefined, 1],
        ["daily_cap", { mineTodayUsd: async () => 0.5 }, undefined, 1],
        ["daily_unread", { mineTodayUsd: async () => null }, undefined, 1],
        ["not_luna", { decision: async () => ({ route: "claude", model: null, shadow: false }) }, undefined, 1],
        ["application", {}, sit("申込書を送ります（作り物）"), 0],
        ["screening", {}, sit("自己破産したことがあります（作り物）"), 0],
        ["empty", {}, "  ", 0],
      ];
      for (const [want, o, s, reads] of cases) {
        const { d, calls } = mk(undefined, o);
        const got = await runNearSubRead(start(undefined, s), d);
        const readN = calls.budget + calls.mine + calls.decision;
        t(`止め ${want}: 呼ばない・記録しない・読みは ${reads ? "安い確かめの後だけ" : "しない"}`, got === want && calls.fetch.length === 0 && calls.record.length === 0 && calls.spend.length === 0 && (reads ? readN >= 1 : readN === 0) && JSON.parse(calls.logs[0] ?? "{}").skip === want, { got, readN, fetch: calls.fetch.length });
      }
    }
  }

  // ── (b)(c)(e) 作りの点検（文言でなく作りの位置） ──
  {
    const s = src("app/lib/near-sub-read-server.ts");
    const p = src("app/lib/near-sub-read.ts");
    const urls = [...(s + p).matchAll(/https?:\/\/[^\s"'`)]+/g)].map((m) => m[0]);
    t("(a)(e) 呼ぶ宛先は api.anthropic.com/v1/messages の1つだけ（OpenAI・DeepSeek に直に呼ばない）", urls.length === 1 && urls[0] === "https://api.anthropic.com/v1/messages", urls);
    t("(b) 後ろで走らせる形: waitUntil(job) を try で包む（他の影の記録と同じ）", /import \{ waitUntil \} from "@vercel\/functions";/.test(s) && /try \{ waitUntil\(job\); \} catch/.test(s));
    t("(b) 始める所は待たない（startNearSubRead は void を返す・中の失敗はログだけ）", /export function startNearSubRead\(o: NearSubStart\): void \{/.test(s) && /\.catch\(\(e\) => \{ console\.warn/.test(s));
    t("(c) 本番の名札の印は sumoraLlmMarks（llm_usage_logs の名札）・記録は recordShadow", /marks: sumoraLlmMarks/.test(s) && /record: \(row\) => ps\.recordShadow\(row\)/.test(s));
    t("(c) 今日の $ はこの名札の影の行だけを JST の日で数える", /\.eq\("action", NEAR_SUB_ACTION\)\.gte\("created_at", day\)/.test(s));
    t("(e) 影の入れ物（brainShadowNow）と予算の振り分け（budgetDecisionFor）を本番の部品で読む", /inShadow: \(\) => !!brainShadowNow\(\)/.test(s) && /budgetDecisionFor\(supabase, NEAR_SUB_ACTION/.test(s) && /claudeModel: NEAR_SUB_CLAUDE_MODEL/.test(s));
    const srv = src("app/lib/conductor-near-opinion-server.ts");
    const at = srv.indexOf("nearSubReadOn()");
    t("呼ぶ所は入口の意見の先読みの1か所だけ（段が on の時だけ・状況の文の後・埋め込みの前・try の中・待たない）", (srv.match(/startNearSubRead\(/g) ?? []).length === 1 && at > srv.indexOf("if (!situationV2)") && at < srv.indexOf("generateEmbedding(situationV2)") && /try \{ if \(nearSubReadOn\(\)\) void import\("@\/app\/lib\/near-sub-read-server"\)/.test(srv));
  }

  console.log(`near-sub-read: ${pass} ok / ${fail} ng`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
